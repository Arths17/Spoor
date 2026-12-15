import { describe, expect, it } from 'vitest';
import { classifyDelay, delaySeconds } from '../src/domain/delay.js';

const T0 = '2026-12-15T10:00:00Z';
describe('delay logic', () => {
  it('is undefined (not 0) without a realtime value', () => { expect(delaySeconds(T0, undefined)).toBeUndefined(); });
  it('computes signed seconds', () => {
    expect(delaySeconds(T0, '2026-12-15T10:03:00Z')).toBe(180);
    expect(delaySeconds(T0, '2026-12-15T09:59:00Z')).toBe(-60);
  });
  it.each([
    [0, 'onTime'], [59, 'onTime'], [60, 'minor'], [299, 'minor'], [300, 'major'], [3600, 'major'], [-120, 'onTime'],
  ])('classifies %i s as %s', (s, c) => { expect(classifyDelay('scheduled', s)).toBe(c); });
  it('cancelled and skipped win over any delay', () => {
    expect(classifyDelay('cancelled', 0)).toBe('cancelled');
    expect(classifyDelay('skipped', 900)).toBe('cancelled');
  });
  it('unknown when no realtime', () => { expect(classifyDelay('scheduled', undefined)).toBe('unknown'); });
  it('honours custom thresholds', () => {
    expect(classifyDelay('scheduled', 150, { onTimeBelowSec: 180, majorFromSec: 600 })).toBe('onTime');
  });
});
