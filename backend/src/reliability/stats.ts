import type { Db } from '../db/db.js';

export interface Evidence { runs: number; days: number }
export interface ReliabilityConfig {
  /** Minimum evidence before a number is shown at all. Defaults from docs/FEATURES.md. */
  minimum: Record<30 | 90, Evidence>;
}
export const DEFAULT_RELIABILITY: ReliabilityConfig = { minimum: { 30: { runs: 30, days: 14 }, 90: { runs: 60, days: 45 } } };

export type ReliabilityResult =
  | {
      status: 'ok'; windowDays: 30 | 90; runsMeasured: number; runsTotal: number; coverage: number;
      late5Rate: number; late1Rate: number; cancelledRate: number; late5Interval: [number, number]; collectedDays: number;
    }
  | { status: 'insufficient'; windowDays: 30 | 90; runsMeasured: number; collectedDays: number; needed: Evidence };

/** 95% Wilson score interval for k successes in n trials. */
export function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (n === 0) return [0, 1];
  const p = k / n, z2 = z * z, denom = 1 + z2 / n;
  const centre = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

export function evaluate(
  c: { runsTotal: number; runsMeasured: number; cancelled: number; late1: number; late5: number; collectedDays: number },
  windowDays: 30 | 90, cfg: ReliabilityConfig = DEFAULT_RELIABILITY,
): ReliabilityResult {
  const need = cfg.minimum[windowDays];
  if (c.runsMeasured < need.runs || c.collectedDays < need.days) {
    return { status: 'insufficient', windowDays, runsMeasured: c.runsMeasured, collectedDays: c.collectedDays, needed: need };
  }
  return {
    status: 'ok', windowDays, runsMeasured: c.runsMeasured, runsTotal: c.runsTotal,
    coverage: c.runsTotal ? c.runsMeasured / c.runsTotal : 0,
    late5Rate: c.late5 / c.runsMeasured, late1Rate: c.late1 / c.runsMeasured, cancelledRate: c.cancelled / c.runsMeasured,
    late5Interval: wilson(c.late5, c.runsMeasured), collectedDays: c.collectedDays,
  };
}

/** Per-line reliability from the daily rollups. "Collected days" counts days with any finalized data for the line. */
export async function lineReliability(
  db: Db, region: string, routeId: string, windowDays: 30 | 90, now: Date, cfg = DEFAULT_RELIABILITY,
): Promise<ReliabilityResult> {
  const { rows } = await db.query<Record<string, number>>(`
    select coalesce(sum(runs_total),0)::int as "runsTotal", coalesce(sum(runs_measured),0)::int as "runsMeasured",
           coalesce(sum(cancelled),0)::int as cancelled, coalesce(sum(late1),0)::int as late1,
           coalesce(sum(late5),0)::int as late5, count(*)::int as "collectedDays"
    from line_daily_stats
    where region = $1 and route_id = $2
      and day >= ($3::timestamptz - make_interval(days => $4))::date and day < $3::timestamptz::date`,
    [region, routeId, now, windowDays]);
  const r = rows[0]!;
  return evaluate({ runsTotal: r.runsTotal!, runsMeasured: r.runsMeasured!, cancelled: r.cancelled!, late1: r.late1!, late5: r.late5!, collectedDays: r.collectedDays! }, windowDays, cfg);
}

/** Per-stop departure reliability straight from observations (uses the partial stop index). */
export async function stopReliability(
  db: Db, region: string, stopId: string, windowDays: 30 | 90, now: Date, cfg = DEFAULT_RELIABILITY,
): Promise<ReliabilityResult> {
  const { rows } = await db.query<Record<string, number>>(`
    select count(*)::int as "runsTotal",
      (count(*) filter (where status = 'cancelled' or realtime_seen))::int as "runsMeasured",
      (count(*) filter (where status = 'cancelled'))::int as cancelled,
      (count(*) filter (where status <> 'cancelled' and realtime_seen and extract(epoch from (coalesce(actual_dep, pred_dep) - sched_dep)) >= 60))::int as late1,
      (count(*) filter (where status <> 'cancelled' and realtime_seen and extract(epoch from (coalesce(actual_dep, pred_dep) - sched_dep)) >= 300))::int as late5,
      count(distinct service_date)::int as "collectedDays"
    from observation
    where finalized and region = $1 and stop_id = $2 and sched_dep is not null
      and sched_dep >= $3::timestamptz - make_interval(days => $4) and sched_dep < $3::timestamptz`,
    [region, stopId, now, windowDays]);
  const r = rows[0]!;
  return evaluate({ runsTotal: r.runsTotal!, runsMeasured: r.runsMeasured!, cancelled: r.cancelled!, late1: r.late1!, late5: r.late5!, collectedDays: r.collectedDays! }, windowDays, cfg);
}
