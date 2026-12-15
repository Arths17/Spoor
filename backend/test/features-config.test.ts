import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { MockAdapter } from '../src/adapters/mock/mockAdapter.js';
import { UnconfiguredAdapter } from '../src/adapters/unconfigured.js';
import { buildRegistry } from '../src/adapters/registry.js';
import { parseConfig } from '../src/config/config.js';
import { resolveFeatures } from '../src/features.js';

const cfg = parseConfig(readFileSync('config/regions.yaml', 'utf8'));
const get = (fs: ReturnType<typeof resolveFeatures>, id: string) => fs.find(f => f.id === id)!;

describe('feature availability', () => {
  const demo = cfg.regions.find(r => r.id === 'demo')!;
  it('stand-here is unavailable unless the adapter declares formation data', () => {
    const f = resolveFeatures(new MockAdapter(), demo);
    expect(get(f, 'standHere').status).toBe('unavailable');
    expect(get(f, 'vehiclePosition').status).toBe('partial');     // interpolated, not reported
  });
  it('a region without realtime has no reliability or connection risk', () => {
    const f = resolveFeatures(new UnconfiguredAdapter({ id: 'x', name: 'x', countries: [], modes: ['rail'], provenance: 'live', attribution: [] }), demo);
    expect(get(f, 'reliability').status).toBe('unavailable');
    expect(get(f, 'connectionRisk').status).toBe('unavailable');
  });
  it('config can only narrow', () => {
    const f = resolveFeatures(new MockAdapter(), { ...demo, disabledFeatures: ['reliability'] });
    expect(get(f, 'reliability')).toMatchObject({ status: 'unavailable', basis: 'config' });
    const g = resolveFeatures(new MockAdapter(), { ...demo, disabledFeatures: [] });
    expect(get(g, 'standHere').status).toBe('unavailable');       // nothing in config can switch it on
  });
});

describe('region config', () => {
  it('ships with only the demo region enabled; ch and nl are disabled and uncleared', () => {
    expect(cfg.regions.filter(r => r.enabled).map(r => r.id)).toEqual(['demo']);
    expect(cfg.regions.find(r => r.id === 'nl')!.licence.cleared).toBe(false);
    expect([...buildRegistry(cfg).keys()]).toEqual(['demo']);
  });
  it('refuses to enable a live region whose licence is not cleared', () => {
    expect(() => parseConfig('regions:\n - id: ch\n   enabled: true\n   adapter: unconfigured\n')).toThrow(/licence/);
  });
  it('rejects bad ids, unknown modes, duplicates', () => {
    expect(() => parseConfig('regions:\n - id: "Bad Id"\n')).toThrow();
    expect(() => parseConfig('regions:\n - id: a\n   modes: [hovercraft]\n')).toThrow(/mode/);
    expect(() => parseConfig('regions:\n - id: a\n - id: a\n')).toThrow(/duplicate/);
  });
  it('an unknown adapter fails at startup, not at first request', () => {
    expect(() => buildRegistry(parseConfig('regions:\n - id: z\n   enabled: true\n   adapter: mock\n'), {})).toThrow(/unknown adapter/);
  });
});
