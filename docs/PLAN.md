# Spoor: plan (v0.1, 2026-12-15)

Status: planning only. No app or backend code exists yet. Nothing here has been compiled or run against live feeds.

## 0. Constraints of this environment
- This is a Linux container with Node 22. There is **no Xcode, Swift toolchain or simulator**. I can write the SwiftUI code but **cannot compile it, run it or screenshot it**. The backend (TypeScript) can be built, run and tested here.
- Things only you can do: Apple Developer account, bundle IDs, App Groups, push (APNs) keys, signing, TestFlight and App Store Connect, registering for the NS and opentransportdata.swiss API keys, and legal review.
- The `.xcodeproj` is generated from `project.yml` (XcodeGen) so it can be maintained from Linux. On a Mac: `brew install xcodegen && xcodegen`.

## 1. Data sources (what I could and could not verify)

| Region | Source | Verified | Not verified / risk |
|---|---|---|---|
| CH | opentransportdata.swiss (ODMCH, run by SBB for the FOT). Static GTFS, GTFS-RT trip updates, GTFS-SA service alerts. | Terms page read: open data may be processed, analysed and published, including in applications. Registration and an access code are required for service-based data (APIs). Free below a request limit; heavy use needs a paid contract. Source citation required. SBB may amend or block keys. | The limit number is "regulated separately": unknown. **GTFS-RT vehicle positions are not published** (stated on the platform), so Swiss live map position must be interpolated from stop times and delays. The Swiss GTFS-RT feed covers a 3-hour preview window only. Exact endpoint URLs and the per-dataset licence tags need checking when you have a key. |
| NL | NS API Portal (apiportal.ns.nl): Reisinformatie API. Departures, trips, disruptions, stations. | Portal exists, uses subscription keys per product, login required to see product pages. | **Terms of use and rate limits are behind login: I could not read them.** Commercial App Store use is unconfirmed. I will not guess endpoint fields: NS adapter starts as a documented stub until you give me the product docs or a key. |
| NL (fallback/aggregate) | OVapi/OpenGeo `gtfs.ovapi.nl` and `gtfs.openov.nl`: static GTFS for the whole of NL plus GTFS-RT. | README read: "free to use", best effort, no SLA, must not impersonate agencies. Requires a User-Agent that identifies us, If-Modified-Since / ETag, gzip. | Rail realtime coverage and quality unverified. Folder layout visible (`nl/` holds the RT feeds); I have not downloaded or parsed them. |
| DE | DB API Marketplace (developers.deutschebahn.com): the catalogue now lists **OpenBoards** (departure/arrival boards, trip refs, disruptions) and OpenStation. DELFI for GTFS. | Catalogue entries exist. | Licence and rate limits for OpenBoards not read. A secondary source says the older Timetables API was CC BY 4.0: unconfirmed. DELFI realtime: not found. Phase 2. |
| FR | SNCF on transport.data.gouv.fr: GTFS-RT trip updates, alerts, SIRI Lite. | Feeds exist. | Licence conflicts between sources (ODbL vs SNCF's own licence). Data quality flagged as uneven. Phase 2. |
| Aggregator | **Transitous / MOTIS** | Official policy page read. | **Commercial use is not allowed**, projects must be open source and light, "best-effort, may stop at any time". It cannot be our production source for an App Store app. Use only for local experiments, or self-host MOTIS on our own infrastructure using feeds whose licences permit it. |

Decision: the backend never exposes a source directly. Every region is an adapter; anything unverified is a `mock` or `stub` adapter behind the same interface and the API response carries `provenance: "mock" | "live"`.

## 2. Repo structure
```
Spoor/
  docs/            PLAN.md, DESIGN_DIRECTIONS.md, LICENSING.md (later)
  backend/         TypeScript API (Fastify), adapters, tests
    src/domain/    model types, delay logic
    src/adapters/  mock/, nl/, ch/, gtfs/ (generic GTFS+RT adapter)
    src/api/       routes, OpenAPI, cache, rate limit
    config/        regions.yaml, modes, feature flags (no secrets)
  ios/
    project.yml    XcodeGen spec
    Packages/SpoorKit/   domain models, API client, delay logic, tokens (pure Swift, testable)
    Spoor/         app target (SwiftUI)
    SpoorWidgets/  WidgetKit + ActivityKit
    Config/        *.xcconfig (API base URL; no keys)
  design/          tokens.json, icon concept
```

## 3. Domain model (GTFS-shaped, mode-agnostic)
`Mode = rail | bus | tram | metro | ferry` (extensible string enum, unknown values decode to `other`).
- **Operator** { id, name, country, accent }
- **Stop** { id (`nl:8400058`), name (full Unicode), lat, lon, timezone (IANA), parentId?, platformCode?, modes[] }
- **Route** { id, mode, shortName, longName, operatorId, color, textColor, category? (IC, ICE, S, R…) }
- **Trip** { id, routeId, headsign, serviceDate, direction, cancelled, stopTimes[] }
- **StopTime** { stopId, sequence, scheduledArrival/Departure (ISO-8601 with offset), predictedArrival/Departure?, scheduledPlatform?, predictedPlatform?, status: scheduled|cancelled|skipped|added, delaySeconds? (derived) }
- **Vehicle** { tripId, position?, bearing?, source: reported|interpolated, updatedAt }
- **Alert** { id, effect, cause, header, body (localized map), affected{stops,routes,trips}, activePeriods }
- **Region** { id, name, countries, modes enabled, tz default, attribution[], provenance }

Times are carried as instants plus the stop's IANA zone, so display is always in the *station's* time zone. IDs are namespaced by region so regions never collide.

## 4. Adapter interface (TypeScript)
```ts
interface RegionAdapter {
  readonly region: RegionInfo;                    // id, modes, attribution, provenance
  searchStops(q: string, o?: {near?: LatLon; limit?: number}): Promise<Stop[]>;
  nearbyStops(p: LatLon, radiusM: number): Promise<Stop[]>;
  board(stopId: string, kind: 'departures'|'arrivals', at: Date, limit: number): Promise<BoardEntry[]>;
  trip(tripId: string): Promise<Trip>;
  vehicle?(tripId: string): Promise<Vehicle | null>;
  journeys?(from: string, to: string, at: Date): Promise<Journey[]>; // optional capability
  alerts?(scope: AlertScope): Promise<Alert[]>;
  capabilities: Set<'vehiclePositions'|'journeys'|'alerts'|'platformChanges'>;
}
```
A generic **GTFS + GTFS-RT adapter** is driven purely by config (feed URLs, auth header name, key env var, id prefix, mode mapping, tz). CH and the NL fallback are config entries; NS and DB are custom adapters. Capabilities let the UI hide what a region cannot supply (e.g. CH live position).

## 5. API shape (`/v1`, only thing the app talks to)
- `GET /regions` enabled regions + modes (server-side switches, from `config/regions.yaml`)
- `GET /stops/search?q=&lat=&lon=` · `GET /stops/nearby?lat=&lon=&r=`
- `GET /stops/{id}/board?kind=departures|arrivals&at=&limit=`
- `GET /trips/{id}` full line with per-stop times and delays · `GET /trips/{id}/vehicle`
- `GET /journeys?from=&to=&at=&arriveBy=`
- `GET /alerts?stop=&route=` · phase 2: `POST /devices`, `PUT /watches/{tripId}`
- Conventions: ETag + `Cache-Control`, `Accept-Language`, errors as RFC 9457 problem JSON, `provenance` + `attribution[]` in every response (needed for CH citation).

## 6. Backend stack: TypeScript on Node (Fastify)
Why: mature GTFS-RT protobuf and GTFS parsing libraries; JSON-heavy normalisation is quick to write and test; OpenAPI from schemas lets me generate the Swift client types; cheap to host; I can run and test it here. Vapor would share Swift types with the app, but the feed ecosystem is thin and I could not run it in this environment. Cache: in-memory LRU first, Redis when it needs to scale. Static GTFS is imported to SQLite (later Postgres). Push alerts (phase 2) come from a poller diffing trip updates against watched trips, sent via APNs.

## 7. Delay logic (to unit-test)
`delaySeconds = predicted - scheduled`. Classes: **onTime** < 60 s, **minor** 60 s to under 5 min, **major** ≥ 5 min, **cancelled**. Thresholds live in config because operators differ. Platform changes are a separate flag, not a delay class.

## 8. Risks
1. **Licensing** is the biggest one: NS terms unread; Transitous excluded for commercial use; CH needs attribution and has an undisclosed request limit; FR licence conflict.
2. **No Swift compiler here:** the iOS code will be written carefully but unverified until you build it on a Mac. Expect a round of compile fixes.
3. **Swiss vehicle positions** do not exist as a feed: the map uses interpolation and must say so.
4. Feed quality: trip-ID mismatches between static and realtime (seen in the French feeds) need a defensive matcher.
5. Live Activities updated while the app is closed require APNs push-to-start/update tokens: needs your Apple account and the phase-2 backend.
6. Scope: the brief is several months of work; I'll deliver it in the stated order and mark each step verified/mocked.

## 9. Order of work
1. Backend + mock adapter + tests → 2. app: board + train page on the mock → 3. NL adapter → 4. CH adapter → 5. favorites, search, widgets, Live Activities → 6. tests and previews → README and a verified/mocked/legal list.

## 10. Amendments (signature features, 2026-12-15)
See `docs/FEATURES.md`. Changes to this plan:
- **Model additions:** `Stop.country`; `Observation` (scheduled vs actual per trip/stop, finalized flag, coverage); `Formation` (optional); `FeatureAvailability {id, status, basis, reason}` on region and per service; `Alert.cause/cause_detail`; `Route/Trip.shape?`.
- **API additions:** `GET /reliability?route|stop|trip&window=30|90`, `GET /connections/risk`, `GET /trips/{id}/formation?stop=` (off until verified), `features` map on regions and trips.
- **Order of work changes:** the realtime poller and the observation store move to the **very start of the backend work**, so history accumulates while the app is built. It cannot be back-filled.
- **Storage:** SQLite is not enough for observations; Postgres from the start (SQLite only for local dev).
- **Risks added:** licence of stored derived history (CH/NL), coverage bias in reliability, formation sector data unverified, CloudKit needs your Apple setup, cross-border content needs native review.

## 11. Decisions (from the owner, 2026-12-15)
- Visual direction: **A "Tafel"** (departure board, split-flap motion, country-flavoured accents) with **B's printed line-diagram style on the train page**.
- Commercial: free core + Pro (widgets, alerts, passport), no ads, no data sales. NS blocked until terms are read; OVapi/DE/FR not relied on until licences are confirmed; **Switzerland first**. NL and CH stay mocks/stubs until keys exist.
- Stack: TypeScript + Fastify, **Postgres** for timetables/delay history/reliability, small always-on ingest worker, **APNs directly** for alerts and Live Activities, Firebase only for crash/analytics. Swift client types generated from OpenAPI. No Firestore.
- Mac availability was left unanswered: assume **no Mac in the loop**: simple Swift, logic in the backend and a pure-Swift package.
- Per-source licence checklist: `docs/LICENSING.md`. Privacy, App Store and listing drafts: `docs/PRIVACY_AND_APPSTORE.md`. Pricing: `docs/MONETIZATION.md`.

## 12. How the follow-up requirements map to work
| Requirement | Where | Status |
|---|---|---|
| Postgres, history from day one, retention, indexes | `backend/src/db`, `ingest/sampler.ts` | Built, tested |
| Keys server-side only | env vars, `.env.example`, no key in repo | Built |
| Stale feeds, duplicates, missing platform, cancellations, DST, past-midnight | `domain/*`, mock adapter | Built, tested (on mock) |
| Retry, backoff, visible last-updated | server: `meta.feedAsOf/stale`; app: iOS milestone | Server half done |
| Offline cache of boards and saved trips | iOS (SwiftData cache keyed by request, shows "last updated") | Not started |
| Structured logging, feed-stale alerts | pino + `ingest/runner.ts` webhook | Built, tested; webhook target is yours |
| Watch, widgets, StandBy, App Intents, Dynamic Island | iOS milestones 5-6 | Not started |
| Onboarding, settings, localization EN/NL/DE/FR, accessibility | iOS milestones | Not started |
| Unit tests for adapters/delay/reliability; CI | backend: 77 tests + `.github/workflows/ci.yml`; iOS snapshot tests later | Backend done |
| APNs push + Live Activity updates | backend phase 2 module | Not started (needs your Apple key) |
