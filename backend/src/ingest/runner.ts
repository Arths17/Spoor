import type { Db } from '../db/db.js';
import type { Registry } from '../adapters/registry.js';
import { addDays, localDate } from '../domain/time.js';
import { isStale } from '../domain/normalize.js';
import { applyRetention, finalizeOld, rollupDay, sampleRegion } from './sampler.js';

export interface Alerter { send(event: { kind: 'feed_stale' | 'feed_recovered' | 'ingest_error'; region: string; detail: string }): Promise<void> }
export interface Log { info(o: object, m: string): void; warn(o: object, m: string): void; error(o: object, m: string): void }

/** One pass for every enabled region. Failures are isolated per region and recorded, never thrown. */
export async function runCycle(db: Db, registry: Registry, now: Date, log: Log, alerter: Alerter): Promise<void> {
  for (const [id, { adapter, config }] of registry) {
    await db.query(`insert into feed_status (region) values ($1) on conflict do nothing`, [id]);
    try {
      const asOf = await adapter.feedAsOf();
      const written = await sampleRegion(db, adapter, now);
      await db.query(`update feed_status set last_attempt = $2, last_success = $2, feed_as_of = $3, consecutive_failures = 0, last_error = null where region = $1`, [id, now, asOf ?? null]);
      log.info({ region: id, written, feedAsOf: asOf?.toISOString() }, 'ingest ok');
      const stale = isStale(asOf, now, config.maxFeedAgeSec);
      const { rows } = await db.query<{ stale_alerted: boolean }>('select stale_alerted from feed_status where region = $1', [id]);
      const wasAlerted = rows[0]?.stale_alerted ?? false;
      if (stale && !wasAlerted) {
        await db.query('update feed_status set stale_alerted = true where region = $1', [id]);
        log.error({ region: id, feedAsOf: asOf?.toISOString() }, 'feed stale');
        await alerter.send({ kind: 'feed_stale', region: id, detail: `no fresh data since ${asOf?.toISOString() ?? 'unknown'}` });
      } else if (!stale && wasAlerted) {
        await db.query('update feed_status set stale_alerted = false where region = $1', [id]);
        await alerter.send({ kind: 'feed_recovered', region: id, detail: 'feed is fresh again' });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const { rows } = await db.query<{ n: number }>(
        `update feed_status set last_attempt = $2, consecutive_failures = consecutive_failures + 1, last_error = $3
         where region = $1 returning consecutive_failures::int as n`, [id, now, msg]);
      const n = rows[0]?.n ?? 1;
      log.error({ region: id, err: msg, consecutiveFailures: n }, 'ingest failed');
      if (n === 3) await alerter.send({ kind: 'ingest_error', region: id, detail: `3 consecutive failures: ${msg}` });
    }
  }
  const finalized = await finalizeOld(db, now);
  if (finalized) log.info({ finalized }, 'finalized observations');
}

/** Nightly: recompute yesterday's and the day before's rollups (late finalization) and apply retention. */
export async function runNightly(db: Db, now: Date, log: Log): Promise<void> {
  const today = localDate(now, 'UTC');
  for (const day of [addDays(today, -2), addDays(today, -1)]) await rollupDay(db, day);
  const r = await applyRetention(db, now);
  log.info(r, 'nightly rollup + retention done');
}

export function webhookAlerter(url: string | undefined, log: Log): Alerter {
  return {
    async send(event) {
      log.warn(event, 'alert');
      if (!url) return;
      try {
        await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: `[spoor] ${event.kind} ${event.region}: ${event.detail}` }) });
      } catch (e) { log.error({ err: String(e) }, 'alert webhook failed'); }
    },
  };
}
