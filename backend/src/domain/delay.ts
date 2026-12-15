import type { DelayClass, StopStatus } from './types.js';

export interface DelayThresholds {
  /** Delays strictly below this many seconds count as on time. */
  onTimeBelowSec: number;
  /** Delays at or above this many seconds are "major". */
  majorFromSec: number;
}
export const DEFAULT_THRESHOLDS: DelayThresholds = { onTimeBelowSec: 60, majorFromSec: 300 };

/** predicted - scheduled in whole seconds; undefined when there is no realtime value (never 0-filled). */
export function delaySeconds(scheduled?: string, predicted?: string): number | undefined {
  if (!scheduled || !predicted) return undefined;
  const s = Date.parse(scheduled), p = Date.parse(predicted);
  if (Number.isNaN(s) || Number.isNaN(p)) return undefined;
  return Math.round((p - s) / 1000);
}

export function classifyDelay(
  status: StopStatus, delaySec: number | undefined, t: DelayThresholds = DEFAULT_THRESHOLDS,
): DelayClass {
  if (status === 'cancelled' || status === 'skipped') return 'cancelled';
  if (delaySec === undefined) return 'unknown';
  if (delaySec < t.onTimeBelowSec) return 'onTime';   // includes early running
  if (delaySec < t.majorFromSec) return 'minor';
  return 'major';
}

/** "+3 min", "On time", "Early 2 min" are UI strings and live in the app's string catalogs; this is the numeric part. */
export function delayMinutes(delaySec: number): number {
  return Math.round(delaySec / 60);
}
