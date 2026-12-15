import { createPool } from './db/pool.js';
import { migrate } from './db/migrations.js';
import { loadConfig } from './config/config.js';
import { buildRegistry } from './adapters/registry.js';
import { buildServer } from './api/server.js';

const db = createPool();
await migrate(db);
const registry = buildRegistry(loadConfig(process.env.REGIONS_CONFIG ?? 'config/regions.yaml'));
const app = await buildServer({ db, registry, logger: true });
await app.listen({ host: '0.0.0.0', port: Number(process.env.PORT ?? 8080) });
