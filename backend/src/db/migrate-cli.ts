import { createPool } from './pool.js';
import { migrate } from './migrations.js';
const db = createPool();
console.log(`applied ${await migrate(db)} migration(s)`);
await db.end();
