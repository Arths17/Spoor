# Spoor backend

TypeScript (Node 22, Fastify) + Postgres. Two processes from one image:

- `api`: the only thing the app talks to. Stateless, rate-limited, caches adapter calls for seconds.
- `ingest`: small always-on worker. Samples each enabled region's realtime feed, writes delay history, finalizes runs, rolls up daily stats, applies retention, and alerts when a feed goes stale or fails repeatedly.

## Run it (no keys needed: the `demo` region is synthetic)
```bash
cd backend && npm ci
npm test                 # 77 tests; uses PGlite (real Postgres engine in WASM), no database needed
docker compose up        # db + api + ingest   (or: set DATABASE_URL, then npm run dev:api and npm run dev:ingest)
curl 'localhost:8080/v1/stops/search?q=zurich'
curl 'localhost:8080/v1/stops/demo:nl-asd/board?limit=5'
```

## Layout
`src/domain` model, delay logic, time zone handling, data normalisation · `src/adapters` interface, mock, registry · `src/ingest` sampler/finalizer/rollup/retention/worker · `src/reliability` reliability stats and connection risk · `src/api` routes · `config/regions.yaml` server-side region and mode switches · `openapi/openapi.yaml` contract for the generated Swift client.

## Add a region
1. Add an entry to `config/regions.yaml` (`enabled: false` until cleared).
2. GTFS + GTFS-Realtime source: use the generic GTFS adapter (planned; not written yet). Custom API: write a `RegionAdapter` (see `src/adapters/types.ts`), declare **only** the capabilities the source really supplies, register it in `src/adapters/registry.ts`.
3. Record the licence review in `docs/LICENSING.md`, then set `licence.cleared: true` with a note. The config loader refuses to enable a live region otherwise.
4. Put keys in environment variables only. Add tests with recorded fixtures of the real feed.

## Add a mode
Modes are data: add the value to the `Mode` type in `src/domain/types.ts` (and the OpenAPI enum), list it in the region's `modes:` in config. The core, API and delay logic do not branch on mode. The mock already ships a tram line.

## Data honesty rules enforced in code
Optional fields stay absent when the feed lacks them (no zero-filling). Reliability returns `insufficient` until 30 measured runs over 14 days (30-day window) or 60 runs over 45 days (90-day). Connection risk gives a probability only with a sourced transfer time and enough history. `meta.stale` is set when a feed is older than the region's limit.
