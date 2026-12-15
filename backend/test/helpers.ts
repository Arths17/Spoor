import { PGlite } from '@electric-sql/pglite';
import type { Db } from '../src/db/db.js';
import { migrate } from '../src/db/migrations.js';

export async function makeDb(): Promise<Db & { close(): Promise<void> }> {
  const pg = new PGlite();
  const db: Db & { close(): Promise<void> } = {
    query: (sql, params) => pg.query(sql, params as unknown[]) as never,
    exec: sql => pg.exec(sql),
    close: () => pg.close(),
  };
  await migrate(db);
  return db;
}
export const silent = { info() {}, warn() {}, error() {} };
