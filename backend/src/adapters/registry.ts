import type { RegionConfig, AppConfig } from '../config/config.js';
import type { RegionAdapter } from './types.js';
import { MockAdapter } from './mock/mockAdapter.js';
import { UnconfiguredAdapter } from './unconfigured.js';

export interface RegionEntry { config: RegionConfig; adapter: RegionAdapter }
export type Registry = Map<string, RegionEntry>;
export type AdapterFactory = (c: RegionConfig) => RegionAdapter;

/** Adding a region = a config entry + (for non-GTFS sources) one entry here. */
export const DEFAULT_FACTORIES: Record<string, AdapterFactory> = {
  mock: () => new MockAdapter(),
  unconfigured: c => new UnconfiguredAdapter({
    id: c.id, name: c.id, countries: [], modes: c.modes, provenance: 'live', attribution: [],
  }),
};

export function buildRegistry(cfg: AppConfig, factories: Record<string, AdapterFactory> = DEFAULT_FACTORIES): Registry {
  const reg: Registry = new Map();
  for (const c of cfg.regions) {
    if (!c.enabled) continue;
    const f = factories[c.adapter];
    if (!f) throw new Error(`region ${c.id}: unknown adapter "${c.adapter}"`);
    reg.set(c.id, { config: c, adapter: f(c) });
  }
  return reg;
}
