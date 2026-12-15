import { describe, expect, it } from 'vitest';
import { makeDb, silent } from './helpers.js';
import { runCycle, type Alerter } from '../src/ingest/runner.js';
import { MockAdapter } from '../src/adapters/mock/mockAdapter.js';
import type { Registry } from '../src/adapters/registry.js';
import { parseConfig } from '../src/config/config.js';
import type { RegionAdapter } from '../src/adapters/types.js';

const cfg = parseConfig('regions:\n - id: demo\n   enabled: true\n   adapter: mock\n   maxFeedAgeSec: 180\n').regions[0]!;
const reg = (adapter: RegionAdapter): Registry => new Map([['demo', { config: cfg, adapter }]]);
const recorder = () => { const events: string[] = []; const a: Alerter = { async send(e) { events.push(e.kind); } }; return { events, a }; };

describe('ingest worker monitoring', () => {
  it('alerts once when a feed goes stale and once when it recovers', async () => {
    const db = await makeDb(); const { events, a } = recorder();
    let feed = new Date('2026-12-15T06:00:00Z');
    const adapter = new MockAdapter({ clock: () => new Date('2026-12-15T07:00:00Z') });
    adapter.feedAsOf = async () => feed;
    const r = reg(adapter);
    await runCycle(db, r, new Date('2026-12-15T07:00:00Z'), silent, a);
    await runCycle(db, r, new Date('2026-12-15T07:01:00Z'), silent, a);     // still stale: no second alert
    expect(events).toEqual(['feed_stale']);
    feed = new Date('2026-12-15T07:01:30Z');
    await runCycle(db, r, new Date('2026-12-15T07:02:00Z'), silent, a);
    expect(events).toEqual(['feed_stale', 'feed_recovered']);
    await db.close();
  });
  it('isolates failures, records them, and alerts after 3 in a row', async () => {
    const db = await makeDb(); const { events, a } = recorder();
    const adapter = new MockAdapter();
    adapter.activeTrips = async () => { throw new Error('upstream 503'); };
    const r = reg(adapter);
    for (let i = 0; i < 4; i++) await runCycle(db, r, new Date(Date.UTC(2026, 11, 15, 7, i)), silent, a);
    expect(events).toEqual(['ingest_error']);
    const s = (await db.query<{ n: number; e: string }>('select consecutive_failures::int as n, last_error as e from feed_status')).rows[0]!;
    expect(s).toEqual({ n: 4, e: 'upstream 503' });
    await db.close();
  });
});
