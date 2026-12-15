import type { BoardQuery, Capability, RegionAdapter, RegionInfo } from './types.js';
import { NotConfiguredError } from './types.js';

/** Placeholder for a region whose source is unverified or unlicensed. Every call fails loudly; nothing is invented. */
export class UnconfiguredAdapter implements RegionAdapter {
  readonly capabilities: ReadonlySet<Capability> = new Set();
  constructor(readonly region: RegionInfo) {}
  private fail(): never { throw new NotConfiguredError(`region ${this.region.id}`); }
  async feedAsOf(): Promise<Date | undefined> { return undefined; }
  async searchStops(): Promise<never[]> { return this.fail(); }
  async nearbyStops(): Promise<never[]> { return this.fail(); }
  async getStop(): Promise<undefined> { return this.fail(); }
  async board(_q: BoardQuery): Promise<never[]> { return this.fail(); }
  async trip(): Promise<undefined> { return this.fail(); }
  async activeTrips(): Promise<never[]> { return this.fail(); }
}
