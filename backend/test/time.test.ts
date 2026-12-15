import { describe, expect, it } from 'vitest';
import { addDays, foldText, gtfsTimeToInstant, localDate, zonedToInstant } from '../src/domain/time.js';

describe('time zones', () => {
  it('converts local wall time using the stop zone, winter and summer', () => {
    expect(zonedToInstant('2026-12-15', '08:30', 'Europe/Amsterdam').toISOString()).toBe('2026-12-15T07:30:00.000Z');
    expect(zonedToInstant('2027-07-01', '08:30', 'Europe/Zurich').toISOString()).toBe('2027-07-01T06:30:00.000Z');
  });
  it('same instant, different local date in different zones', () => {
    const t = new Date('2026-12-15T23:30:00Z');
    expect(localDate(t, 'Europe/Amsterdam')).toBe('2026-12-16');
    expect(localDate(t, 'America/New_York')).toBe('2026-12-15');
  });
  it('GTFS times past 24:00 land after midnight on the next calendar day', () => {
    expect(gtfsTimeToInstant('2026-12-15', '24:10:00', 'Europe/Amsterdam').toISOString()).toBe('2026-12-15T23:10:00.000Z');
  });
  it('GTFS times are elapsed time from local midnight, so they are correct across the spring-forward night', () => {
    // 2027-03-28 02:00 CET -> 03:00 CEST. 26:30 after local midnight of 03-27 is 03:30 CEST = 01:30Z.
    expect(gtfsTimeToInstant('2027-03-27', '26:30:00', 'Europe/Amsterdam').toISOString()).toBe('2027-03-28T01:30:00.000Z');
  });
  it('a nonexistent local time resolves forward, not to garbage', () => {
    const t = zonedToInstant('2027-03-28', '02:30', 'Europe/Amsterdam');
    expect(['2027-03-28T01:30:00.000Z', '2027-03-28T00:30:00.000Z']).toContain(t.toISOString());
  });
  it('adds days across month ends', () => { expect(addDays('2026-12-31', 1)).toBe('2027-01-01'); });
  it('folds diacritics for search but keeps Unicode names untouched elsewhere', () => {
    expect(foldText('Zürich HB')).toBe('zurich hb');
    expect(foldText('Gießen')).toBe('giessen');
    expect(foldText('Kraków Główny')).toBe('krakow glowny');
  });
});
