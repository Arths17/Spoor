import type { Db } from './db.js';

// Rules for every query on these tables: cast `date` and `bigint/count` columns in SQL
// (`::text`, `::int`), because node-postgres and PGlite return different JS types for them.
export const MIGRATIONS: { id: number; sql: string }[] = [
  {
    id: 1,
    sql: `
create table observation (
  region        text not null,
  service_date  date not null,
  trip_id       text not null,
  seq           int  not null,
  route_id      text not null,
  stop_id       text not null,
  is_terminal   boolean not null default false,
  sched_arr     timestamptz,
  sched_dep     timestamptz,
  pred_arr      timestamptz,          -- last realtime value seen while the event was still in the future
  pred_dep      timestamptz,
  actual_arr    timestamptz,          -- last realtime value seen once the event time had passed (a feed value, not a sensor reading)
  actual_dep    timestamptz,
  status        text not null default 'scheduled',
  realtime_seen boolean not null default false,
  finalized     boolean not null default false,
  first_seen    timestamptz not null,
  last_seen     timestamptz not null,
  primary key (region, service_date, trip_id, seq)
);
-- Per-line and per-stop reliability queries only read finalized rows, so the indexes are partial.
create index observation_route_time on observation (region, route_id, sched_dep) where finalized;
create index observation_stop_time  on observation (region, stop_id, sched_dep)  where finalized;
create index observation_open       on observation (last_seen) where not finalized;
create index observation_terminal   on observation (region, service_date, route_id) where is_terminal and finalized;

-- Forecast-error source for the connection-risk model: how the predicted arrival delay evolved.
create table prediction_log (
  region text not null, service_date date not null, trip_id text not null, seq int not null,
  sampled_at timestamptz not null,
  pred_arr_delay_s int not null,
  primary key (region, service_date, trip_id, seq, sampled_at)
);

-- One row per line per day; this is what 30/90-day reliability reads (cheap), and it outlives raw rows.
create table line_daily_stats (
  region text not null, route_id text not null, day date not null,
  runs_total int not null,       -- finalized runs seen
  runs_measured int not null,    -- runs with realtime for the terminus, or cancelled (a known outcome)
  cancelled int not null,
  late1 int not null,            -- measured, not cancelled, terminus arrival >= 1 min late
  late5 int not null,            -- ... >= 5 min late
  primary key (region, route_id, day)
);

create table feed_status (
  region text primary key,
  last_attempt timestamptz,
  last_success timestamptz,
  feed_as_of timestamptz,
  consecutive_failures int not null default 0,
  last_error text,
  stale_alerted boolean not null default false
);
`,
  },
];

export async function migrate(db: Db): Promise<number> {
  await db.exec('create table if not exists schema_migrations (id int primary key, applied_at timestamptz not null default now())');
  const done = new Set((await db.query<{ id: number }>('select id::int as id from schema_migrations')).rows.map(r => r.id));
  let n = 0;
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue;
    await db.exec(m.sql);
    await db.query('insert into schema_migrations (id) values ($1)', [m.id]);
    n++;
  }
  return n;
}
