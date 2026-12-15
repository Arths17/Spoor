/** Minimal DB surface satisfied by both `pg.Pool` (production) and PGlite (tests). */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<unknown>;
}
