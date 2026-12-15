# Milestone 1: backend + mock adapter (2026-12-15)

## Done (verified here)
- Domain model, delay classes, time zone / DST / past-midnight handling, data normalisation (duplicates, empty/duplicate/backwards stop times, stale feed detection).
- `RegionAdapter` interface with capabilities; **mock adapter** (rail + tram, NL + CH stations, cancellations, platform changes, a missing platform, a post-midnight train, deterministic delays); `unconfigured` adapter for CH/NL that fails loudly.
- Postgres schema: `observation` (partial indexes for per-line and per-stop reliability), `prediction_log`, `line_daily_stats`, `feed_status`; migrations; sampler, finalizer, daily rollup, retention (raw 400 d, predictions 90 d, rollups ~3 y).
- Reliability stats with minimum-evidence rules and Wilson intervals; connection risk tier 1 (always) and tier 2 (only with sourced transfer time + history).
- Feature-availability resolver; server-side region/mode config with a licence gate; REST API (`/v1/...`, problem+json, rate limit, TTL cache, stale flag); OpenAPI spec kept in sync by a test.
- Ingest worker with per-region failure isolation and stale-feed / repeated-failure alerts via webhook; structured logs (pino).
- **77 tests passing**, `tsc` clean. API and ingest were also run as real processes against a real Postgres 16 with the `pg` driver (health, search, board; 290 observations written per pass, feed status recorded).

## Mocked
Everything the API returns is synthetic (`provenance: "mock"`). `ch` and `nl` regions exist in config but are **disabled**, adapter `unconfigured`. Connection-risk transfer times (4 min rail, 2 min tram) are demo values. Vehicle positions are interpolated and labelled so.

## Not tested / not done
- No live feed has ever been called. No GTFS/GTFS-RT parser or CH/NL adapter exists yet (next milestone, once keys exist).
- Tier-2 connection risk and reliability over real, long histories are tested with synthetic rows only.
- The OpenAPI spec is checked against the route list, **not** against response bodies; Swift generation has not been run (needs a Mac).
- `Dockerfile` and `docker-compose.yml` were not built (no Docker daemon here). CI workflow has never run on GitHub.
- No load testing; the sampler uses one multi-row upsert per trip, fine for demo scale and to be revisited for national feeds.
- APNs/push, iOS app, widgets, watch: not started.

## What I need from you
1. **opentransportdata.swiss:** register, keep the key out of chat and git: put it in `OPENTRANSPORTDATA_API_KEY` on the server. (Your last message ended with two long strings that look like an API key and an ID. I did not use or store them. If that was a real key, treat it as exposed in this chat and rotate it; I can wire a proper credential prompt when the CH adapter starts.) Then send me: its request limit, and the dataset pages for GTFS static, GTFS-RT trip updates, service alerts, and formations.
2. **SBB questions** in `docs/LICENSING.md` (storing and publicly showing derived delay history; attribution wording).
3. **NS:** read the terms on apiportal.ns.nl after registering; tell me whether a commercial app may use them. Until then NL stays blocked.
4. **Apple (later):** Developer account, bundle ID, App Group, APNs key (.p8), CloudKit container.
5. **Hosting:** where the API, ingest worker and Postgres will run (any host with a managed Postgres and one always-on worker).
6. **Mac question:** still open. With a Mac, iOS compile errors come back to me quickly; without one, the iOS code stays simple.
7. Trademark and name check for "Spoor"; entity details for the privacy policy.
