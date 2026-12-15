import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import rateLimit from '@fastify/rate-limit';
import type { Db } from '../db/db.js';
import type { Registry, RegionEntry } from '../adapters/registry.js';
import { NotConfiguredError } from '../adapters/types.js';
import type { Meta, BoardEntry } from '../domain/types.js';
import { isStale } from '../domain/normalize.js';
import { classifyDelay } from '../domain/delay.js';
import { resolveFeatures } from '../features.js';
import { TtlCache } from '../cache.js';
import { lineReliability, stopReliability } from '../reliability/stats.js';
import { arrivalForecastErrors, connectionTier1, connectionTier2, departureLateness } from '../reliability/connectionRisk.js';

export interface AppDeps { db: Db; registry: Registry; now?: () => Date; logger?: boolean; rateLimitPerMin?: number }

class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
const bad = (m: string) => new HttpError(400, m);
const notFound = (m: string) => new HttpError(404, m);

declare module 'fastify' { interface FastifyInstance { routeList: string[] } }

export function regionOf(id: string): string { return id.split(':')[0] ?? ''; }

export async function buildServer(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: deps.logger ?? false });
  const routeList: string[] = [];
  app.addHook('onRoute', r => { if (r.method !== 'HEAD' && r.method !== 'OPTIONS') routeList.push(`${String(r.method)} ${r.url.replace(/:(\w+)/g, '{$1}')}`); });
  app.decorate('routeList', routeList);
  const now = deps.now ?? (() => new Date());
  const cache = new TtlCache();
  await app.register(rateLimit, { max: deps.rateLimitPerMin ?? 120, timeWindow: '1 minute' });

  app.setErrorHandler((err: Error & { statusCode?: number }, req, reply) => {
    const status = err instanceof HttpError ? err.status : err instanceof NotConfiguredError ? 503 : (err.statusCode ?? 500);
    if (status >= 500) req.log.error({ err }, 'request failed');
    reply.code(status).type('application/problem+json').send({
      type: 'about:blank', title: status >= 500 ? 'Server error' : 'Request error', status,
      detail: status >= 500 && !(err instanceof NotConfiguredError) ? 'Internal error' : err.message,
    });
  });

  const entry = (region: string): RegionEntry => {
    const e = deps.registry.get(region);
    if (!e) throw notFound(`unknown or disabled region "${region}"`);
    return e;
  };
  const metaFor = async (e: RegionEntry): Promise<Meta> => {
    const asOf = await e.adapter.feedAsOf();
    return {
      region: e.config.id, provenance: e.adapter.region.provenance, attribution: e.adapter.region.attribution,
      feedAsOf: asOf?.toISOString(), stale: isStale(asOf, now(), e.config.maxFeedAgeSec), generatedAt: now().toISOString(),
    };
  };
  const send = async (reply: FastifyReply, e: RegionEntry, data: unknown, maxAge: number) => {
    reply.header('Cache-Control', `public, max-age=${maxAge}`);
    return { data, meta: await metaFor(e) };
  };
  const q = (req: { query: unknown }) => req.query as Record<string, string | undefined>;
  const num = (v: string | undefined, name: string, d?: number) => {
    if (v === undefined) { if (d === undefined) throw bad(`missing ${name}`); return d; }
    const n = Number(v); if (!Number.isFinite(n)) throw bad(`invalid ${name}`); return n;
  };
  const when = (v: string | undefined) => { if (!v) return now(); const d = new Date(v); if (Number.isNaN(d.getTime())) throw bad('invalid "at" (use ISO-8601)'); return d; };

  app.get('/healthz', async (_req, reply) => {
    try {
      await deps.db.query('select 1');
      const { rows } = await deps.db.query<{ region: string; last_success: Date | null; stale_alerted: boolean }>('select region, last_success, stale_alerted from feed_status');
      return { ok: true, feeds: rows.map(r => ({ region: r.region, lastSuccess: r.last_success?.toISOString() ?? null, stale: r.stale_alerted })) };
    } catch { return reply.code(503).send({ ok: false }); }
  });

  app.get('/v1/regions', async () => ({
    data: await Promise.all([...deps.registry.values()].map(async e => ({
      id: e.config.id, name: e.adapter.region.name, countries: e.adapter.region.countries,
      modes: e.config.modes.filter(m => e.adapter.region.modes.includes(m)),
      provenance: e.adapter.region.provenance, features: resolveFeatures(e.adapter, e.config), meta: await metaFor(e),
    }))),
  }));

  app.get('/v1/stops/search', async (req, reply) => {
    const p = q(req); const text = p.q?.trim();
    if (!text) throw bad('missing q');
    const region = p.region ?? [...deps.registry.keys()][0]!;
    const e = entry(region);
    const near = p.lat && p.lon ? { lat: num(p.lat, 'lat'), lon: num(p.lon, 'lon') } : undefined;
    const stops = await cache.get(`s:${region}:${text}:${near?.lat}:${near?.lon}`, 60_000, () => e.adapter.searchStops(text, { near, limit: 10 }));
    return send(reply, e, stops.filter(s => s.modes.some(m => e.config.modes.includes(m))), 60);
  });

  app.get('/v1/stops/nearby', async (req, reply) => {
    const p = q(req); const region = p.region ?? [...deps.registry.keys()][0]!; const e = entry(region);
    const stops = await e.adapter.nearbyStops({ lat: num(p.lat, 'lat'), lon: num(p.lon, 'lon') }, Math.min(num(p.r, 'r', 1000), 5000), 20);
    return send(reply, e, stops, 30);
  });

  app.get<{ Params: { id: string } }>('/v1/stops/:id/board', async (req, reply) => {
    const e = entry(regionOf(req.params.id)); const p = q(req);
    const kind = p.kind === 'arrivals' ? 'arrivals' : 'departures';
    const limit = Math.min(Math.max(num(p.limit, 'limit', 20), 1), 100);
    const at = when(p.at);
    if (!(await e.adapter.getStop(req.params.id))) throw notFound('unknown stop');
    const entries = await cache.get(`b:${req.params.id}:${kind}:${Math.floor(at.getTime() / 10_000)}:${limit}`, 10_000,
      () => e.adapter.board({ stopId: req.params.id, kind, at, limit }));
    const th = e.config.thresholds;
    const out: BoardEntry[] = entries.filter(b => e.config.modes.includes(b.route.mode))
      .map(b => ({ ...b, delayClass: classifyDelay(b.status, b.delaySeconds, th) }));
    return send(reply, e, out, 10);
  });

  app.get<{ Params: { id: string } }>('/v1/trips/:id', async (req, reply) => {
    const e = entry(regionOf(req.params.id));
    const t = await cache.get(`t:${req.params.id}`, 10_000, () => e.adapter.trip(req.params.id));
    if (!t) throw notFound('unknown trip');
    return send(reply, e, t, 10);
  });

  app.get<{ Params: { id: string } }>('/v1/trips/:id/vehicle', async (req, reply) => {
    const e = entry(regionOf(req.params.id));
    if (!e.adapter.vehicle) throw notFound('this region has no vehicle positions');
    const v = await e.adapter.vehicle(req.params.id);
    if (!v) throw notFound('no position available for this trip right now');
    return send(reply, e, v, 5);
  });

  app.get('/v1/reliability', async (req, reply) => {
    const p = q(req); const e = entry(p.region ?? '');
    const window = p.window === '90' ? 90 : 30;
    if (Boolean(p.route) === Boolean(p.stop)) throw bad('give exactly one of route or stop');
    const res = p.route ? await lineReliability(deps.db, e.config.id, p.route, window, now())
      : await stopReliability(deps.db, e.config.id, p.stop!, window, now());
    return send(reply, e, { subject: p.route ? { route: p.route } : { stop: p.stop }, window, definition: { late: '>= 5 min (late5) and >= 1 min (late1) vs schedule; line = terminus arrival, stop = departure' }, result: res }, 300);
  });

  app.get('/v1/connections/risk', async (req, reply) => {
    const p = q(req); const e = entry(regionOf(p.inTrip ?? ''));
    if (regionOf(p.outTrip ?? '') !== e.config.id) throw bad('both trips must be in the same region');
    if (!p.stop) throw bad('missing stop');
    const [tin, tout] = await Promise.all([e.adapter.trip(p.inTrip!), e.adapter.trip(p.outTrip!)]);
    if (!tin || !tout) throw notFound('unknown trip');
    const sin = tin.stopTimes.find(s => s.stopId === p.stop && s.scheduledArrival);
    const sout = tout.stopTimes.find(s => s.stopId === p.stop && s.scheduledDeparture);
    if (!sin || !sout) throw bad('stop is not an arrival of inTrip and a departure of outTrip');
    const minTransferSec = await e.adapter.minTransferSec?.(p.stop);
    const input = {
      inScheduledArr: sin.scheduledArrival!, inPredictedArr: sin.predictedArrival, outScheduledDep: sout.scheduledDeparture!,
      outPredictedDep: sout.predictedDeparture, minTransferSec, inCancelled: sin.status === 'cancelled', outCancelled: sout.status === 'cancelled',
    };
    const tier1 = connectionTier1(input);
    let tier2: unknown = { status: 'unavailable', reason: 'No sourced minimum transfer time for this stop, so no probability is given.' };
    if (minTransferSec !== undefined && !input.inCancelled && !input.outCancelled) {
      const horizon = Math.max(0, Math.round((Date.parse(sin.scheduledArrival!) - now().getTime()) / 60000));
      const [errs, late] = await Promise.all([
        arrivalForecastErrors(deps.db, e.config.id, tin.routeId, p.stop, horizon, 90, now()),
        departureLateness(deps.db, e.config.id, tout.routeId, p.stop, 90, now()),
      ]);
      tier2 = connectionTier2({ ...input, minTransferSec }, errs, late);
    }
    return send(reply, e, { tier1, tier2, minTransferSource: minTransferSec === undefined ? null : e.adapter.region.provenance === 'mock' ? 'demo' : 'feed' }, 5);
  });

  return app;
}
