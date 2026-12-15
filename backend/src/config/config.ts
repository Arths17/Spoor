import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { ALL_MODES, type FeatureId, type Mode } from '../domain/types.js';
import { DEFAULT_THRESHOLDS, type DelayThresholds } from '../domain/delay.js';

export interface RegionConfig {
  id: string;
  enabled: boolean;
  adapter: string;                    // 'mock' | 'unconfigured' | (later) 'gtfs' | 'ns'
  modes: Mode[];                      // server-side mode switch
  maxFeedAgeSec: number;              // older than this => stale
  disabledFeatures: FeatureId[];      // config can only narrow
  thresholds: DelayThresholds;
  /** Licence state: the API refuses to enable a live region whose licence isn't recorded as cleared. */
  licence: { cleared: boolean; note: string };
}
export interface AppConfig { regions: RegionConfig[] }

export function parseConfig(text: string): AppConfig {
  const raw = parse(text) as { regions?: Record<string, unknown>[] };
  if (!raw?.regions?.length) throw new Error('config: no regions');
  const seen = new Set<string>();
  const regions = raw.regions.map((r): RegionConfig => {
    const id = String(r.id ?? '');
    if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new Error(`config: bad region id "${id}"`);
    if (seen.has(id)) throw new Error(`config: duplicate region "${id}"`);
    seen.add(id);
    const modes = ((r.modes as string[] | undefined) ?? ['rail']).map(m => {
      if (!(ALL_MODES as readonly string[]).includes(m)) throw new Error(`config: region ${id}: unknown mode "${m}"`);
      return m as Mode;
    });
    const th = (r.thresholds as Partial<DelayThresholds> | undefined) ?? {};
    const lic = (r.licence as { cleared?: boolean; note?: string } | undefined) ?? {};
    const cfg: RegionConfig = {
      id, enabled: r.enabled === true, adapter: String(r.adapter ?? 'unconfigured'), modes,
      maxFeedAgeSec: Number(r.maxFeedAgeSec ?? 180),
      disabledFeatures: (r.disabledFeatures as FeatureId[] | undefined) ?? [],
      thresholds: { ...DEFAULT_THRESHOLDS, ...th },
      licence: { cleared: lic.cleared === true, note: String(lic.note ?? 'not reviewed') },
    };
    if (cfg.enabled && cfg.adapter !== 'mock' && !cfg.licence.cleared) {
      throw new Error(`config: region ${id} is enabled with a live adapter but its licence is not marked cleared`);
    }
    return cfg;
  });
  return { regions };
}
export const loadConfig = (path: string) => parseConfig(readFileSync(path, 'utf8'));
