import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeDb } from './helpers.js';
import { MockAdapter } from '../src/adapters/mock/mockAdapter.js';
import { applyRetention, classifyEvent, finalizeOld, rollupDay, sampleRegion } from '../src/ingest/sampler.js';
import { evaluate, lineReliability, stopReliability, wilson } from '../src/reliability/stats.js';
import type { Db } from '../src/db/db.js';

let db: Db & { close(): Promise<void> };
beforeAll(async () => { db = await makeDb(); });
afterAll(async () => { await db.close(); });

const count = async (sql: string) => (await db.query<{ n: number }>(sql)).rows[0]!.n;

describe('sampler + finalizer + rollup (real Postgres engine)', () => {
  it('classifies past realtime as actual and future realtime as prediction', () => {
    const now = new Date('2026-12-15T10:00:00Z');
    expect(classifyEvent('2026-12-15T09:59:00Z', now).actual).not.toBeNull();
    expect(classifyEvent('2026-12-15T10:05:00Z', now).pred).not.toBeNull();
    expect(classifyEvent(undefined, now)).toEqual({ pred: null, actual: null });
  });

  it('collects a day, finalizes, rolls up, and the writes are idempotent', { timeout: 60_000 }, async () => {
    let clock = new Date('2026-12-15T04:00:00Z');
    const adapter = new MockAdapter({ clock: () => clock });
    for (let i = 0; i < 18 * 4; i++) {                       // every 15 min from 05:00 to 23:00 local
      clock = new Date(clock.getTime() + 15 * 60_000);
      await sampleRegion(db, adapter, clock);
    }
    const rows1 = await count('select count(*)::int as n from observation');
    expect(rows1).toBeGreaterThan(200);
    await sampleRegion(db, adapter, clock);                  // same instant again
    expect(await count('select count(*)::int as n from observation')).toBe(rows1);

    expect(await count('select count(*)::int as n from observation where finalized')).toBe(0);
    const fin = await finalizeOld(db, new Date('2026-12-16T06:00:00Z'));
    expect(fin).toBeGreaterThan(0);
    // finalized rows are frozen
    const before = await db.query('select * from observation where finalized order by trip_id, seq limit 5');
    await sampleRegion(db, adapter, new Date('2026-12-16T06:05:00Z'));
    const after = await db.query('select * from observation where finalized order by trip_id, seq limit 5');
    expect(after.rows).toEqual(before.rows);

    await rollupDay(db, '2026-12-15');
    const stats = (await db.query<{ route_id: string; runs_total: number; runs_measured: number; late5: number; late1: number; cancelled: number }>(
      `select route_id, runs_total::int, runs_measured::int, late5::int, late1::int, cancelled::int from line_daily_stats where day = '2026-12-15' order by route_id`)).rows;
    expect(stats.length).toBe(5);                            // five demo lines
    for (const s of stats) {
      expect(s.runs_measured).toBeLessThanOrEqual(s.runs_total);
      expect(s.late5).toBeLessThanOrEqual(s.late1);
      expect(s.late1 + s.cancelled).toBeLessThanOrEqual(s.runs_measured);
    }
    await rollupDay(db, '2026-12-15');                       // idempotent
    expect(await count('select count(*)::int as n from line_daily_stats')).toBe(5);

    // Only 1 day collected: honest "not enough data", no numbers
    const r = await lineReliability(db, 'demo', 'demo:ic1', 30, new Date('2026-12-16T12:00:00Z'));
    expect(r.status).toBe('insufficient');
    expect(r).not.toHaveProperty('late5Rate');
  });

  it('logs prediction changes for connection-risk without logging every sample', async () => {
    const n = await count('select count(*)::int as n from prediction_log');
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(await count('select count(*)::int as n from observation') * 6);
  });
});

describe('reliability evaluation', () => {
  const c = { runsTotal: 100, runsMeasured: 90, cancelled: 3, late1: 40, late5: 36, collectedDays: 30 };
  it('shows numbers with sample size and an interval when evidence is sufficient', () => {
    const r = evaluate(c, 30);
    expect(r.status).toBe('ok');
    if (r.status === 'ok') {
      expect(r.late5Rate).toBeCloseTo(0.4);
      expect(r.coverage).toBeCloseTo(0.9);
      expect(r.late5Interval[0]).toBeLessThan(0.4); expect(r.late5Interval[1]).toBeGreaterThan(0.4);
      expect(r.runsMeasured).toBe(90);
    }
  });
  it.each([
    ['too few runs', { ...c, runsMeasured: 29 }],
    ['too few days', { ...c, collectedDays: 13 }],
  ])('refuses to show a number: %s', (_n, x) => { expect(evaluate(x, 30).status).toBe('insufficient'); });
  it('90 day window demands more evidence than 30', () => {
    expect(evaluate({ ...c, runsMeasured: 59 }, 90).status).toBe('insufficient');
    expect(evaluate({ ...c, collectedDays: 44, runsMeasured: 80 }, 90).status).toBe('insufficient');
    expect(evaluate({ ...c, collectedDays: 45, runsMeasured: 80 }, 90).status).toBe('ok');
  });
  it('wilson interval sanity', () => {
    const [lo, hi] = wilson(0, 10); expect(lo).toBe(0); expect(hi).toBeLessThan(0.35);
    expect(wilson(0, 0)).toEqual([0, 1]);
  });
});

describe('rollup-backed queries over a long history', () => {
  it('reads 30 and 90 day windows and excludes today', async () => {
    const d = await makeDb();
    const now = new Date('2027-03-01T12:00:00Z');
    for (let i = 1; i <= 60; i++) {
      await d.query(`insert into line_daily_stats values ('x','x:r1', ($1::date - $2::int), 10, 9, 1, 3, 2)`, ['2027-03-01', i]);
    }
    await d.query(`insert into line_daily_stats values ('x','x:r1', '2027-03-01', 10, 10, 0, 10, 10)`);   // today: excluded
    const r30 = await lineReliability(d, 'x', 'x:r1', 30, now);
    expect(r30.status).toBe('ok');
    if (r30.status === 'ok') { expect(r30.runsMeasured).toBe(30 * 9); expect(r30.late5Rate).toBeCloseTo(2 / 9); expect(r30.collectedDays).toBe(30); }
    expect((await lineReliability(d, 'x', 'x:r1', 90, now)).status).toBe('ok');   // 60 days of data, 540 runs >= 60, 60 days >= 45
    expect((await lineReliability(d, 'x', 'x:nope', 30, now)).status).toBe('insufficient');
    await d.close();
  });

  it('per-stop reliability uses observations and counts cancelled separately', async () => {
    const d = await makeDb();
    const now = new Date('2027-03-01T12:00:00Z');
    let seq = 0;
    for (let day = 1; day <= 20; day++) {
      for (let k = 0; k < 3; k++) {
        const sched = new Date(Date.UTC(2027, 1, 28 - day, 10 + k, 0)).toISOString();
        const late = k === 0 ? 400 : 0; const cancelled = k === 2 && day % 5 === 0;
        await d.query(`insert into observation (region, service_date, trip_id, seq, route_id, stop_id, sched_dep, actual_dep, status, realtime_seen, finalized, first_seen, last_seen)
          values ('x', $1::timestamptz::date, $2, 1, 'x:r', 'x:s', $1, $3, $4, true, true, now(), now())`,
          [sched, `t${seq++}`, new Date(Date.parse(sched) + late * 1000).toISOString(), cancelled ? 'cancelled' : 'scheduled']);
      }
    }
    const r = await stopReliability(d, 'x', 'x:s', 30, now);
    expect(r.status).toBe('ok');
    if (r.status === 'ok') { expect(r.runsMeasured).toBe(60); expect(r.cancelledRate).toBeCloseTo(4 / 60); expect(r.late5Rate).toBeCloseTo(20 / 60); }
    await d.close();
  });
});

describe('retention', () => {
  it('drops old raw rows but keeps recent rows and long-lived rollups', async () => {
    const d = await makeDb();
    const now = new Date('2027-06-01T00:00:00Z');
    const ins = (date: string, id: string) => d.query(`insert into observation (region, service_date, trip_id, seq, route_id, stop_id, finalized, first_seen, last_seen) values ('x', $1, $2, 1, 'r', 's', true, now(), now())`, [date, id]);
    await ins('2026-01-01', 'old'); await ins('2027-05-20', 'new');
    await d.query(`insert into line_daily_stats values ('x','r','2026-01-01',1,1,0,0,0), ('x','r','2024-01-01',1,1,0,0,0)`);
    const res = await applyRetention(d, now);
    expect(res.observations).toBe(1);
    expect((await d.query<{ n: number }>('select count(*)::int as n from observation')).rows[0]!.n).toBe(1);
    expect(res.rollups).toBe(1);                              // only the 2024 row is past 1100 days
    await d.close();
  });
});
