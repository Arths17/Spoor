import type { Db } from '../db/db.js';

export interface ConnectionInput {
  /** Incoming arrival and outgoing departure at the interchange stop (UTC ISO). */
  inScheduledArr: string; inPredictedArr?: string;
  outScheduledDep: string; outPredictedDep?: string;
  /** Only supply this if the data source provides it (e.g. GTFS transfers.txt). Never a guess. */
  minTransferSec?: number;
  inCancelled?: boolean; outCancelled?: boolean;
}

export type Band = 'comfortable' | 'tight' | 'unlikely' | 'missed' | 'unknown';

export interface Tier1 {
  band: Band;
  /** Seconds between expected arrival and expected departure, after the minimum transfer time if known. */
  marginSec?: number;
  /** Seconds between expected arrival and expected departure, before any transfer time. */
  gapSec?: number;
  usedMinTransfer: boolean;
  explanation: { code: string; params: Record<string, number | string> };
}

const COMFORTABLE_MARGIN = 5 * 60;
const TIGHT_MARGIN = 0;

/** Deterministic tier: uses only what the feeds say right now. Never produces a percentage. */
export function connectionTier1(i: ConnectionInput): Tier1 {
  if (i.inCancelled) return { band: 'missed', usedMinTransfer: false, explanation: { code: 'incoming_cancelled', params: {} } };
  if (i.outCancelled) return { band: 'missed', usedMinTransfer: false, explanation: { code: 'outgoing_cancelled', params: {} } };
  const arr = Date.parse(i.inPredictedArr ?? i.inScheduledArr);
  const dep = Date.parse(i.outPredictedDep ?? i.outScheduledDep);
  if (Number.isNaN(arr) || Number.isNaN(dep)) return { band: 'unknown', usedMinTransfer: false, explanation: { code: 'bad_times', params: {} } };
  const gap = Math.round((dep - arr) / 1000);
  const min = i.minTransferSec;
  const margin = min === undefined ? undefined : gap - min;
  const basis = margin ?? gap;
  let band: Band;
  if (gap <= 0) band = 'missed';
  else if (basis < TIGHT_MARGIN) band = 'unlikely';
  else if (basis < COMFORTABLE_MARGIN) band = 'tight';
  else band = 'comfortable';
  return {
    band, gapSec: gap, marginSec: margin, usedMinTransfer: min !== undefined,
    explanation: {
      code: min === undefined ? 'gap_only' : 'gap_and_margin',
      params: { gapMin: Math.round(gap / 60), ...(min === undefined ? {} : { minTransferMin: Math.round(min / 60), marginMin: Math.round((margin as number) / 60) }),
        inDelayMin: Math.round((arr - Date.parse(i.inScheduledArr)) / 60000), outDelayMin: Math.round((dep - Date.parse(i.outScheduledDep)) / 60000) },
    },
  };
}

// ---- tier 2: only with enough measured history ----------------------------------------------

export interface Tier2Config { minSamples: number; maxSamples: number }
export const DEFAULT_TIER2: Tier2Config = { minSamples: 30, maxSamples: 400 };

/**
 * Empirical forecast errors (actual delay minus the delay we were predicting `horizonMin` minutes before the event),
 * in seconds, for finalized arrivals at `stopId` on `routeId` over the last `days`.
 */
export async function arrivalForecastErrors(
  db: Db, region: string, routeId: string, stopId: string, horizonMin: number, days: number, now: Date, limit = DEFAULT_TIER2.maxSamples,
): Promise<number[]> {
  const { rows } = await db.query<{ err: number }>(`
    select (extract(epoch from (o.actual_arr - o.sched_arr)) - p.pred_arr_delay_s)::float8 as err
    from observation o
    join lateral (
      select pred_arr_delay_s from prediction_log l
      where l.region = o.region and l.service_date = o.service_date and l.trip_id = o.trip_id and l.seq = o.seq
        and l.sampled_at <= o.sched_arr - make_interval(mins => $4)
      order by l.sampled_at desc limit 1) p on true
    where o.finalized and o.region = $1 and o.route_id = $2 and o.stop_id = $3
      and o.actual_arr is not null and o.status <> 'cancelled'
      and o.sched_arr >= $5::timestamptz - make_interval(days => $6)
    order by o.sched_arr desc limit $7`, [region, routeId, stopId, horizonMin, now, days, limit]);
  return rows.map(r => Number(r.err));
}

/** Late-departure samples for the outgoing service: seconds the train left after schedule (never negative: trains don't leave early). */
export async function departureLateness(
  db: Db, region: string, routeId: string, stopId: string, days: number, now: Date, limit = DEFAULT_TIER2.maxSamples,
): Promise<number[]> {
  const { rows } = await db.query<{ late: number }>(`
    select greatest(0, extract(epoch from (actual_dep - sched_dep)))::float8 as late
    from observation
    where finalized and region = $1 and route_id = $2 and stop_id = $3 and actual_dep is not null and status <> 'cancelled'
      and sched_dep >= $4::timestamptz - make_interval(days => $5)
    order by sched_dep desc limit $6`, [region, routeId, stopId, now, days, limit]);
  return rows.map(r => Number(r.late));
}

export type Tier2 =
  | { status: 'ok'; probability: number; band: Band; samplesIn: number; samplesOut: number; independence: true }
  | { status: 'insufficient'; samplesIn: number; samplesOut: number; needed: number };

/**
 * P(arrival_actual + minTransfer <= departure_actual), using the empirical error distribution of the incoming
 * service and the empirical lateness of the outgoing one. Assumes the two are independent (stated in the API).
 * Requires minTransferSec: without a sourced transfer time we do not publish a probability.
 */
export function connectionTier2(
  i: ConnectionInput & { minTransferSec: number }, errorsIn: number[], latenessOut: number[], cfg = DEFAULT_TIER2,
): Tier2 {
  if (errorsIn.length < cfg.minSamples || latenessOut.length < cfg.minSamples) {
    return { status: 'insufficient', samplesIn: errorsIn.length, samplesOut: latenessOut.length, needed: cfg.minSamples };
  }
  const arr = Date.parse(i.inPredictedArr ?? i.inScheduledArr) / 1000;
  const depSched = Date.parse(i.outScheduledDep) / 1000;
  const depPred = Date.parse(i.outPredictedDep ?? i.outScheduledDep) / 1000;
  const outBase = Math.max(depPred, depSched);
  let ok = 0, total = 0;
  const outs = latenessOut.map(l => Math.max(l, outBase - depSched));   // can't leave earlier than the current prediction
  for (const e of errorsIn) for (const l of outs) { total++; if (arr + e + i.minTransferSec <= depSched + l) ok++; }
  const p = ok / total;
  return { status: 'ok', probability: p, band: p >= 0.85 ? 'comfortable' : p >= 0.5 ? 'tight' : 'unlikely', samplesIn: errorsIn.length, samplesOut: latenessOut.length, independence: true };
}
