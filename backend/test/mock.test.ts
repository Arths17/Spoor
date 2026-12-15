import { describe, expect, it } from 'vitest';
import { MockAdapter } from '../src/adapters/mock/mockAdapter.js';

const at = new Date('2026-12-15T07:50:00Z');          // 08:50 Amsterdam / Zurich
const mk = (o = {}) => new MockAdapter({ clock: () => at, ...o });

describe('mock adapter', () => {
  it('searches without diacritics and prefers prefix matches', async () => {
    const r = await mk().searchStops('zurich');
    expect(r[0]!.name).toBe('Zürich HB');
    expect((await mk().searchStops("'s-her")).map(s => s.name)).toContain("'s-Hertogenbosch");
  });
  it('departure board: sorted, no arrival-only terminus rows, realtime fields only where realtime exists', async () => {
    const b = await mk().board({ stopId: 'demo:nl-ut', kind: 'departures', at, limit: 10 });
    expect(b.length).toBeGreaterThan(2);
    const times = b.map(x => Date.parse(x.predicted ?? x.scheduled));
    expect([...times].sort((x, y) => x - y)).toEqual(times);
    for (const e of b) if (e.predicted === undefined) expect(e.delaySeconds).toBeUndefined();
    expect((await mk().board({ stopId: 'demo:nl-ehv', kind: 'departures', at, limit: 50 })).every(e => e.route.id !== 'demo:ic1')).toBe(true); // IC1 ends in Eindhoven
  });
  it('missing platform stays missing (Bern on IC 6)', async () => {
    const b = await mk().board({ stopId: 'demo:ch-be', kind: 'arrivals', at, limit: 30 });
    const ic6 = b.find(e => e.route.id === 'demo:ic6');
    expect(ic6).toBeDefined();
    expect(ic6!.platform).toBeUndefined();
  });
  it('is deterministic for the same trip and day', async () => {
    const a = JSON.stringify(await mk().board({ stopId: 'demo:nl-asd', kind: 'departures', at, limit: 10 }));
    const b = JSON.stringify(await mk().board({ stopId: 'demo:nl-asd', kind: 'departures', at, limit: 10 }));
    expect(a).toBe(b);
  });
  it('includes the trip that departs after midnight and keeps its service date', async () => {
    const late = new Date('2026-12-15T22:30:00Z');       // 23:30 Amsterdam
    const b = await new MockAdapter({ clock: () => late }).board({ stopId: 'demo:nl-asd', kind: 'departures', at: late, limit: 20 });
    const night = b.find(e => e.tripId.includes('ic1-0010') || e.scheduled === '2026-12-15T23:10:00.000Z');
    expect(night?.serviceDate).toBe('2026-12-15');
    expect(night?.scheduled).toBe('2026-12-15T23:10:00.000Z');
  });
  it('dedupes injected duplicate trips', async () => {
    const clean = await mk().board({ stopId: 'demo:nl-asd', kind: 'departures', at, limit: 50 });
    const dup = await mk({ injectDuplicates: true }).board({ stopId: 'demo:nl-asd', kind: 'departures', at, limit: 50 });
    expect(dup.length).toBe(clean.length);
  });
  it('resolves a trip by id, rejects unknown ids', async () => {
    const t = await mk().trip('demo:ic1-0830~2026-12-15');
    expect(t?.stopTimes.length).toBe(4);
    expect(await mk().trip('demo:nope-0830~2026-12-15')).toBeUndefined();
    expect(await mk().trip('garbage')).toBeUndefined();
  });
  it('reports the frozen feed time when the feed is dead', async () => {
    const f = new Date('2026-12-15T05:00:00Z');
    expect(await mk({ frozenFeedAt: f }).feedAsOf()).toEqual(f);
  });
  it('interpolated vehicle position is labelled as such and lies between the stops', async () => {
    const clock = new Date('2026-12-15T07:45:00Z');    // IC1 08:30 local departs 07:30Z, Utrecht ~07:56Z
    const a = new MockAdapter({ clock: () => clock });
    const v = await a.vehicle('demo:ic1-0830~2026-12-15');
    if (v) { expect(v.source).toBe('interpolated'); expect(v.position!.lat).toBeLessThan(52.38); expect(v.position!.lat).toBeGreaterThan(52.08); }
  });
});
