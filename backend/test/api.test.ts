import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { readFileSync } from 'node:fs';
import { makeDb } from './helpers.js';
import { buildServer } from '../src/api/server.js';
import { buildRegistry } from '../src/adapters/registry.js';
import { parseConfig } from '../src/config/config.js';
import { MockAdapter } from '../src/adapters/mock/mockAdapter.js';

const NOW = new Date('2026-12-15T07:50:00Z');
let app: FastifyInstance, stale: FastifyInstance, db: Awaited<ReturnType<typeof makeDb>>;
beforeAll(async () => {
  db = await makeDb();
  const cfg = parseConfig(readFileSync('config/regions.yaml', 'utf8'));
  const mk = (frozen?: Date) => buildRegistry(cfg, { mock: () => new MockAdapter({ clock: () => NOW, frozenFeedAt: frozen }) });
  app = await buildServer({ db, registry: mk(), now: () => NOW });
  stale = await buildServer({ db, registry: mk(new Date('2026-12-15T06:00:00Z')), now: () => NOW });
});
afterAll(async () => { await app.close(); await stale.close(); await db.close(); });

const get = async (a: FastifyInstance, url: string) => { const r = await a.inject({ url }); return { status: r.statusCode, type: r.headers['content-type'], body: r.json() }; };

describe('API', () => {
  it('lists regions with feature availability and provenance', async () => {
    const { body } = await get(app, '/v1/regions');
    expect(body.data).toHaveLength(1);
    expect(body.data[0].provenance).toBe('mock');
    expect(body.data[0].features.find((f: { id: string }) => f.id === 'standHere').status).toBe('unavailable');
  });
  it('searches stops (diacritic-insensitive) with meta, attribution and freshness', async () => {
    const { body } = await get(app, '/v1/stops/search?q=zurich');
    expect(body.data[0].name).toBe('Zürich HB');
    expect(body.meta).toMatchObject({ region: 'demo', provenance: 'mock', stale: false });
    expect(body.meta.attribution.length).toBeGreaterThan(0);
  });
  it('serves a board with delay classes', async () => {
    const { body } = await get(app, `/v1/stops/${encodeURIComponent('demo:nl-asd')}/board?at=${NOW.toISOString()}&limit=5`);
    expect(body.data.length).toBeGreaterThan(0);
    for (const e of body.data) expect(['onTime', 'minor', 'major', 'cancelled', 'unknown']).toContain(e.delayClass);
  });
  it('serves a trip and its vehicle (or a clean 404 when none)', async () => {
    const t = await get(app, '/v1/trips/demo:ic1-0830~2026-12-15');
    expect(t.status).toBe(200); expect(t.body.data.stopTimes).toHaveLength(4);
    const v = await get(app, '/v1/trips/demo:ic1-0830~2026-12-15/vehicle');
    expect([200, 404]).toContain(v.status);
  });
  it('errors are RFC 9457 problem+json and never leak internals', async () => {
    const r = await get(app, '/v1/trips/nope:x');
    expect(r.status).toBe(404); expect(r.type).toContain('application/problem+json'); expect(r.body.status).toBe(404);
    expect((await get(app, '/v1/stops/search')).status).toBe(400);
    expect((await get(app, '/v1/stops/demo:nope/board')).status).toBe(404);
    expect((await get(app, `/v1/stops/demo:nl-asd/board?at=garbage`)).status).toBe(400);
  });
  it('flags stale feeds in meta instead of silently serving old times', async () => {
    const { body } = await get(stale, '/v1/stops/search?q=bern');
    expect(body.meta.stale).toBe(true); expect(body.meta.feedAsOf).toBe('2026-12-15T06:00:00.000Z');
  });
  it('reliability says "insufficient" with what is needed and never invents a number', async () => {
    const { body } = await get(app, '/v1/reliability?region=demo&route=demo:ic1&window=30');
    expect(body.data.result.status).toBe('insufficient');
    expect(body.data.result.needed).toEqual({ runs: 30, days: 14 });
    expect((await get(app, '/v1/reliability?region=demo')).status).toBe(400);
  });
  it('connection risk returns tier 1 and withholds a probability without history', async () => {
    const { status, body } = await get(app, `/v1/connections/risk?inTrip=${encodeURIComponent('demo:ic6-0902~2026-12-15')}&outTrip=${encodeURIComponent('demo:ic8-0910~2026-12-15')}&stop=${encodeURIComponent('demo:ch-ol')}`);
    expect(status).toBe(200);
    expect(['comfortable', 'tight', 'unlikely', 'missed']).toContain(body.data.tier1.band);
    expect(body.data.tier2.status).toBe('insufficient');
    expect(body.data.minTransferSource).toBe('demo');
  });
  it('healthz reports db ok', async () => { expect((await get(app, '/healthz')).body.ok).toBe(true); });
  it('rate-limits abusive clients', async () => {
    const small = await buildServer({ db, registry: buildRegistry(parseConfig(readFileSync('config/regions.yaml', 'utf8'))), rateLimitPerMin: 3 });
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) codes.push((await small.inject({ url: '/v1/regions' })).statusCode);
    expect(codes.slice(0, 3)).toEqual([200, 200, 200]); expect(codes[4]).toBe(429);
    await small.close();
  });
});
