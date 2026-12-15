import { describe, expect, it } from 'vitest';
import { dedupeTrips, isStale, sanitizeStopTimes } from '../src/domain/normalize.js';
import type { StopTime, Trip } from '../src/domain/types.js';

const st = (seq: number, dep?: string, arr?: string): StopTime => ({ stopId: `x:${seq}`, sequence: seq, scheduledDeparture: dep, scheduledArrival: arr, status: 'scheduled' });
const trip = (id: string, realtime: boolean, dep = '2026-12-15T10:00:00Z'): Trip => ({
  id, routeId: 'r', route: { id: 'r', mode: 'rail', shortName: 'IC', operatorId: 'o' }, headsign: 'H', serviceDate: '2026-12-15', cancelled: false, realtime, stopTimes: [st(1, dep)],
});

describe('bad data handling', () => {
  it('sorts, drops empty and duplicate stop times, and flags a backwards time', () => {
    const r = sanitizeStopTimes([st(3, '2026-12-15T10:30:00Z'), st(1, '2026-12-15T10:00:00Z'), st(2), st(2, '2026-12-15T10:10:00Z', '2026-12-15T10:09:00Z'), st(4, '2026-12-15T10:20:00Z')]);
    expect(r.stopTimes.map(s => s.sequence)).toEqual([1, 2, 3, 4]);
    expect(r.issues.some(i => i.includes('backwards'))).toBe(true);
  });
  it('is fine across midnight', () => {
    const r = sanitizeStopTimes([st(1, '2026-12-15T22:50:00Z'), st(2, undefined, '2026-12-15T23:30:00Z'), st(3, '2026-12-16T00:40:00Z')]);
    expect(r.issues).toEqual([]);
  });
  it('dedupes by id and by signature, preferring the copy with realtime', () => {
    const r = dedupeTrips([trip('a', false), trip('a', true), trip('b', false), trip('c', true, '2026-12-15T11:00:00Z')]);
    expect(r.removed).toBe(2);               // second "a", and "b" (same signature as "a")
    expect(r.trips.find(t => t.id === 'a')!.realtime).toBe(true);
  });
  it('treats unknown feed age as stale', () => {
    const now = new Date('2026-12-15T10:00:00Z');
    expect(isStale(undefined, now, 180)).toBe(true);
    expect(isStale(new Date('2026-12-15T09:58:00Z'), now, 180)).toBe(false);
    expect(isStale(new Date('2026-12-15T09:56:00Z'), now, 180)).toBe(true);
  });
});
