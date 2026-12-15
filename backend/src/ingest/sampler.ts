import type { Db } from '../db/db.js';
import type { RegionAdapter } from '../adapters/types.js';
import type { StopTime, Trip } from '../domain/types.js';
import { delaySeconds } from '../domain/delay.js';

const toTs = (s?: string) => (s ? new Date(s) : null);

interface Row {
  seq: number; stopId: string; isTerminal: boolean;
  schedArr: Date | null; schedDep: Date | null;
  predArr: Date | null; predDep: Date | null; actualArr: Date | null; actualDep: Date | null;
  status: string; realtime: boolean;
}

/** A realtime value for an event already in the past is stored as "actual" (last feed value); in the future, as a prediction. */
export function classifyEvent(realtime: string | undefined, now: Date): { pred: Date | null; actual: Date | null } {
  if (!realtime) return { pred: null, actual: null };
  const t = new Date(realtime);
  return t.getTime() <= now.getTime() ? { pred: null, actual: t } : { pred: t, actual: null };
}

function rowsFor(trip: Trip, now: Date): Row[] {
  const lastSeq = Math.max(...trip.stopTimes.map(s => s.sequence));
  return trip.stopTimes.map((st: StopTime): Row => {
    const a = classifyEvent(st.predictedArrival, now), d = classifyEvent(st.predictedDeparture, now);
    return {
      seq: st.sequence, stopId: st.stopId, isTerminal: st.sequence === lastSeq,
      schedArr: toTs(st.scheduledArrival), schedDep: toTs(st.scheduledDeparture),
      predArr: a.pred, actualArr: a.actual, predDep: d.pred, actualDep: d.actual,
      status: st.status, realtime: !!(st.predictedArrival || st.predictedDeparture) || st.status === 'cancelled',
    };
  });
}

/** One sampling pass. Idempotent; finalized rows are never touched again. Returns rows written. */
export async function sampleRegion(db: Db, adapter: RegionAdapter, now: Date): Promise<number> {
  const trips = await adapter.activeTrips(now);
  let written = 0;
  for (const trip of trips) {
    const rows = rowsFor(trip, now);
    if (!rows.length) continue;
    const params: unknown[] = [];
    const values = rows.map(r => {
      const base = params.length;
      params.push(adapter.region.id, trip.serviceDate, trip.id, r.seq, trip.routeId, r.stopId, r.isTerminal,
        r.schedArr, r.schedDep, r.predArr, r.predDep, r.actualArr, r.actualDep, r.status, r.realtime, now);
      return `(${Array.from({ length: 16 }, (_, i) => `$${base + i + 1}`).join(',')},$${base + 16})`;   // last_seen = same instant
    });
    await db.query(`
      insert into observation (region, service_date, trip_id, seq, route_id, stop_id, is_terminal,
        sched_arr, sched_dep, pred_arr, pred_dep, actual_arr, actual_dep, status, realtime_seen, first_seen, last_seen)
      values ${values.join(',')}
      on conflict (region, service_date, trip_id, seq) do update set
        sched_arr = excluded.sched_arr, sched_dep = excluded.sched_dep,
        pred_arr = coalesce(excluded.pred_arr, observation.pred_arr),
        pred_dep = coalesce(excluded.pred_dep, observation.pred_dep),
        actual_arr = coalesce(excluded.actual_arr, observation.actual_arr),
        actual_dep = coalesce(excluded.actual_dep, observation.actual_dep),
        status = excluded.status,
        realtime_seen = observation.realtime_seen or excluded.realtime_seen,
        last_seen = excluded.last_seen
      where not observation.finalized`, params);
    written += rows.length;

    // Log the predicted arrival delay when it first appears or moves by >= 30 s (feeds connection-risk error stats).
    const preds = trip.stopTimes.flatMap(st => {
      const dl = delaySeconds(st.scheduledArrival, st.predictedArrival);
      return dl === undefined || Date.parse(st.predictedArrival!) <= now.getTime() ? [] : [{ seq: st.sequence, dl }];
    });
    if (preds.length) {
      const p: unknown[] = [adapter.region.id, trip.serviceDate, trip.id, now];
      const vals = preds.map(x => { p.push(x.seq, x.dl); return `($${p.length - 1}::int, $${p.length}::int)`; });
      await db.query(`
        insert into prediction_log (region, service_date, trip_id, seq, sampled_at, pred_arr_delay_s)
        select $1, $2::date, $3, n.seq, $4::timestamptz, n.d from (values ${vals.join(',')}) as n(seq, d)
        where not exists (
          select 1 from prediction_log l
          where l.region = $1 and l.service_date = $2::date and l.trip_id = $3 and l.seq = n.seq
            and l.sampled_at = (select max(sampled_at) from prediction_log
                                where region = $1 and service_date = $2::date and trip_id = $3 and seq = n.seq)
            and abs(l.pred_arr_delay_s - n.d) < 30)
        on conflict do nothing`, p);
    }
  }
  return written;
}

/** Mark rows whose events ended more than `graceMin` ago as final. Returns rows finalized. */
export async function finalizeOld(db: Db, now: Date, graceMin = 30): Promise<number> {
  const r = await db.query<{ n: number }>(`
    with f as (
      update observation set finalized = true
      where not finalized and greatest(coalesce(sched_arr, sched_dep), coalesce(sched_dep, sched_arr)) < $1::timestamptz - make_interval(mins => $2)
      returning 1)
    select count(*)::int as n from f`, [now, graceMin]);
  return r.rows[0]?.n ?? 0;
}

/** Recompute one service day of per-line rollups (idempotent). Late = terminus arrival vs schedule, from feed values. */
export async function rollupDay(db: Db, day: string): Promise<void> {
  await db.query(`
    insert into line_daily_stats (region, route_id, day, runs_total, runs_measured, cancelled, late1, late5)
    select region, route_id, service_date,
      count(*)::int,
      (count(*) filter (where status = 'cancelled' or realtime_seen))::int,
      (count(*) filter (where status = 'cancelled'))::int,
      (count(*) filter (where status <> 'cancelled' and realtime_seen
          and extract(epoch from (coalesce(actual_arr, pred_arr) - sched_arr)) >= 60))::int,
      (count(*) filter (where status <> 'cancelled' and realtime_seen
          and extract(epoch from (coalesce(actual_arr, pred_arr) - sched_arr)) >= 300))::int
    from observation
    where is_terminal and finalized and service_date = $1::date and sched_arr is not null
    group by region, route_id, service_date
    on conflict (region, route_id, day) do update set
      runs_total = excluded.runs_total, runs_measured = excluded.runs_measured, cancelled = excluded.cancelled,
      late1 = excluded.late1, late5 = excluded.late5`, [day]);
}

export interface Retention { observationDays: number; predictionLogDays: number; rollupDays: number }
export const DEFAULT_RETENTION: Retention = { observationDays: 400, predictionLogDays: 90, rollupDays: 1100 };

/** Raw rows are dropped first; the daily rollups outlive them so long-run line stats survive. */
export async function applyRetention(db: Db, now: Date, r: Retention = DEFAULT_RETENTION) {
  const del = async (sql: string, days: number) =>
    (await db.query<{ n: number }>(`with d as (${sql} returning 1) select count(*)::int as n from d`, [now, days])).rows[0]?.n ?? 0;
  return {
    observations: await del(`delete from observation where finalized and service_date < ($1::timestamptz - make_interval(days => $2))::date`, r.observationDays),
    predictions: await del(`delete from prediction_log where service_date < ($1::timestamptz - make_interval(days => $2))::date`, r.predictionLogDays),
    rollups: await del(`delete from line_daily_stats where day < ($1::timestamptz - make_interval(days => $2))::date`, r.rollupDays),
  };
}
