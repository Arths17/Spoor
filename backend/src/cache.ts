/** Tiny TTL + size-bounded cache for adapter calls; coalesces concurrent identical requests. */
export class TtlCache {
  private m = new Map<string, { at: number; v: Promise<unknown> }>();
  constructor(private max = 500, private clock: () => number = Date.now) {}
  async get<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
    const hit = this.m.get(key);
    const now = this.clock();
    if (hit && now - hit.at < ttlMs) return hit.v as Promise<T>;
    const v = load();
    this.m.set(key, { at: now, v });
    v.catch(() => { if (this.m.get(key)?.v === v) this.m.delete(key); });   // never cache failures
    if (this.m.size > this.max) this.m.delete(this.m.keys().next().value as string);
    return v;
  }
}
