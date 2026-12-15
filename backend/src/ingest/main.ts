import pino from 'pino';
import { createPool } from '../db/pool.js';
import { migrate } from '../db/migrations.js';
import { loadConfig } from '../config/config.js';
import { buildRegistry } from '../adapters/registry.js';
import { runCycle, runNightly, webhookAlerter } from './runner.js';

const log = pino({ level: process.env.LOG_LEVEL ?? 'info', base: { svc: 'spoor-ingest' } });
const db = createPool();
await migrate(db);
const registry = buildRegistry(loadConfig(process.env.REGIONS_CONFIG ?? 'config/regions.yaml'));
const alerter = webhookAlerter(process.env.ALERT_WEBHOOK_URL, log);
const everyMs = Number(process.env.INGEST_INTERVAL_SEC ?? 30) * 1000;

let busy = false, lastNightly = '';
const tick = async () => {
  if (busy) return;              // never overlap passes
  busy = true;
  try {
    const now = new Date();
    await runCycle(db, registry, now, log, alerter);
    const day = now.toISOString().slice(0, 10);
    if (now.getUTCHours() === 2 && lastNightly !== day) { lastNightly = day; await runNightly(db, now, log); }
  } catch (err) { log.error({ err: String(err) }, 'tick crashed'); }
  finally { busy = false; }
};
const timer = setInterval(tick, everyMs);
void tick();
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { clearInterval(timer); void db.end().then(() => process.exit(0)); });
log.info({ regions: [...registry.keys()], everyMs }, 'ingest started');
