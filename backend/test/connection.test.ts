import { describe, expect, it } from 'vitest';
import { makeDb } from './helpers.js';
import { arrivalForecastErrors, connectionTier1, connectionTier2 } from '../src/reliability/connectionRisk.js';

const base = { inScheduledArr: '2026-12-15T10:00:00Z', outScheduledDep: '2026-12-15T10:08:00Z' };

describe('connection tier 1 (deterministic, no percentages)', () => {
  it('comfortable when the margin after the transfer time is >= 5 min', () => {
    const r = connectionTier1({ ...base, outScheduledDep: '2026-12-15T10:12:00Z', minTransferSec: 240 });
    expect(r.band).toBe('comfortable'); expect(r.marginSec).toBe(480);
  });
  it('a delay on the incoming train eats the margin', () => {
    const r = connectionTier1({ ...base, inPredictedArr: '2026-12-15T10:06:00Z', minTransferSec: 120 });
    expect(r.gapSec).toBe(120); expect(r.marginSec).toBe(0); expect(r.band).toBe('tight');
    expect(r.explanation.params.inDelayMin).toBe(6);
  });
  it('unlikely when the gap is shorter than the transfer time, missed when it is negative', () => {
    expect(connectionTier1({ ...base, inPredictedArr: '2026-12-15T10:07:00Z', minTransferSec: 240 }).band).toBe('unlikely');
    expect(connectionTier1({ ...base, inPredictedArr: '2026-12-15T10:09:00Z', minTransferSec: 240 }).band).toBe('missed');
  });
  it('without a sourced transfer time it uses the gap only and says so', () => {
    const r = connectionTier1(base);
    expect(r.usedMinTransfer).toBe(false); expect(r.marginSec).toBeUndefined(); expect(r.explanation.code).toBe('gap_only');
  });
  it('a later outgoing departure helps', () => {
    expect(connectionTier1({ ...base, inPredictedArr: '2026-12-15T10:06:00Z', outPredictedDep: '2026-12-15T10:15:00Z', minTransferSec: 120 }).band).toBe('comfortable');
  });
  it('cancellations are missed connections regardless of times', () => {
    expect(connectionTier1({ ...base, inCancelled: true }).band).toBe('missed');
    expect(connectionTier1({ ...base, outCancelled: true }).explanation.code).toBe('outgoing_cancelled');
  });
  it('garbage times are unknown, not a guess', () => { expect(connectionTier1({ ...base, inScheduledArr: 'x' }).band).toBe('unknown'); });
});

describe('connection tier 2 (needs real evidence)', () => {
  const inp = { ...base, minTransferSec: 120 };
  it('refuses without enough samples', () => {
    const r = connectionTier2(inp, [0, 60], Array(100).fill(0));
    expect(r.status).toBe('insufficient');
  });
  it('is near-certain when errors are small relative to the slack', () => {
    const r = connectionTier2({ ...inp, outScheduledDep: '2026-12-15T10:10:00Z' }, Array(50).fill(30), Array(50).fill(0));
    expect(r.status === 'ok' && r.probability).toBe(1);
  });
  it('is near-zero when errors always exceed the slack', () => {
    const r = connectionTier2(inp, Array(50).fill(600), Array(50).fill(0));
    expect(r.status === 'ok' && r.probability).toBe(0);
  });
  it('a half-and-half history gives about 50%', () => {
    const errs = [...Array(40).fill(0), ...Array(40).fill(900)];
    const r = connectionTier2({ ...inp, outScheduledDep: '2026-12-15T10:10:00Z' }, errs, Array(40).fill(0));
    expect(r.status === 'ok' && r.probability).toBeCloseTo(0.5);
  });
  it('a late outgoing train raises the chance', () => {
    const errs = Array(40).fill(400);
    const a = connectionTier2({ ...inp, outScheduledDep: '2026-12-15T10:05:00Z' }, errs, Array(40).fill(0));
    const b = connectionTier2({ ...inp, outScheduledDep: '2026-12-15T10:05:00Z' }, errs, Array(40).fill(600));
    expect(a.status === 'ok' && a.probability).toBe(0); expect(b.status === 'ok' && b.probability).toBe(1);
  });
});

describe('forecast-error query', () => {
  it('compares actual delay with the prediction made at least `horizon` minutes before', async () => {
    const d = await makeDb();
    const now = new Date('2027-01-10T00:00:00Z');
    for (let i = 0; i < 3; i++) {
      const sched = new Date(Date.UTC(2027, 0, 5 + i, 10, 0)).toISOString();
      const actual = new Date(Date.parse(sched) + 600_000).toISOString();                   // ended up 10 min late
      await d.query(`insert into observation (region, service_date, trip_id, seq, route_id, stop_id, sched_arr, actual_arr, finalized, first_seen, last_seen)
        values ('x', $1::timestamptz::date, $2, 2, 'x:r', 'x:s', $1, $3, true, now(), now())`, [sched, `t${i}`, actual]);
      // at T-30 min we predicted +2 min; at T-5 min we predicted +9 min
      await d.query(`insert into prediction_log values ('x', $1::timestamptz::date, $2, 2, $3::timestamptz - interval '30 minutes', 120), ('x', $1::timestamptz::date, $2, 2, $3::timestamptz - interval '5 minutes', 540)`, [sched, `t${i}`, sched]);
    }
    expect(await arrivalForecastErrors(d, 'x', 'x:r', 'x:s', 20, 90, now)).toEqual([480, 480, 480]);   // uses the T-30 prediction
    expect(await arrivalForecastErrors(d, 'x', 'x:r', 'x:s', 3, 90, now)).toEqual([60, 60, 60]);       // uses the T-5 prediction
    expect(await arrivalForecastErrors(d, 'x', 'x:r', 'x:s', 60, 90, now)).toEqual([]);                // nothing logged that early
    await d.close();
  });
});
