import pg from 'pg';
import type { Db } from './db.js';

export function createPool(url = process.env.DATABASE_URL): Db & { end(): Promise<void> } {
  if (!url) throw new Error('DATABASE_URL is not set');
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  return {
    query: (sql, params) => pool.query(sql, params as unknown[]) as never,
    exec: sql => pool.query(sql),
    end: () => pool.end(),
  };
}
