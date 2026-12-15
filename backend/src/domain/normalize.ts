import type { StopTime, Trip } from './types.js';

export interface QualityReport { issues: string[] }

/** Sort, drop empty stop times, and flag (not silently "fix") time going backwards. Works across midnight because times are instants. */
export function sanitizeStopTimes(input: StopTime[]): { stopTimes: StopTime[]; issues: string[] } {
  const issues: string[] = [];
  const sorted = [...input].sort((a, b) => a.sequence - b.sequence);
  const seen = new Set<number>();
  const out: StopTime[] = [];
  for (const st of sorted) {
    if (!st.scheduledArrival && !st.scheduledDeparture) { issues.push(`stop ${st.stopId} has no scheduled time`); continue; }
    if (seen.has(st.sequence)) { issues.push(`duplicate sequence ${st.sequence}`); continue; }
    seen.add(st.sequence);
    out.push(st);
  }
  let prev = -Infinity;
  for (const st of out) {
    for (const iso of [st.scheduledArrival, st.scheduledDeparture]) {
      if (!iso) continue;
      const t = Date.parse(iso);
      if (Number.isNaN(t)) { issues.push(`unparseable time at ${st.stopId}`); continue; }
      if (t < prev) issues.push(`time goes backwards at ${st.stopId}`);
      prev = Math.max(prev, t);
    }
  }
  return { stopTimes: out, issues };
}

/** Remove duplicate trips: same id, or same route+headsign+first departure. Prefers the copy that carries realtime. */
export function dedupeTrips(trips: Trip[]): { trips: Trip[]; removed: number } {
  const sig = (t: Trip) =>
    `${t.routeId}|${t.headsign}|${t.stopTimes[0]?.scheduledDeparture ?? t.stopTimes[0]?.scheduledArrival ?? ''}`;
  const out: Trip[] = [];
  const index = new Map<string, number>();            // key -> position in out
  for (const t of trips) {
    const keys = [`id:${t.id}`, `sig:${sig(t)}`];
    const hit = keys.map(k => index.get(k)).find(i => i !== undefined);
    if (hit === undefined) {
      out.push(t);
      for (const k of keys) index.set(k, out.length - 1);
    } else if (t.realtime && !out[hit]!.realtime) {
      out[hit] = t;                                    // replace the copy without realtime
      for (const k of keys) index.set(k, hit);
    }
  }
  return { trips: out, removed: trips.length - out.length };
}

export function isStale(feedAsOf: Date | undefined, now: Date, maxAgeSec: number): boolean {
  if (!feedAsOf) return true;   // unknown age is treated as stale, never as fresh
  return (now.getTime() - feedAsOf.getTime()) / 1000 > maxAgeSec;
}
