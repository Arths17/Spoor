# Signature features: spec, data needs, honesty rules

Applies to all eight features. These rules are enforced in code, not just in copy:

1. **No invented data.** Every displayed value carries a `source` (feed field or our own measurement). If the field is absent for a service, the UI element is not rendered, not zero-filled and not estimated.
2. **Availability is data.** The API returns, per region and per service, a `features` map: `{ id, status: available | partial | unavailable, reason, basis }`. `basis` is `feed` (the source provides it), `derived` (computed by us from verified data) or `config` (switched off server-side). The app hides anything not `available`/`partial`.
3. **Server config can only narrow, never widen.** `regions.yaml` can disable a feature; it cannot enable one the adapter's capabilities don't support.

## Availability matrix (today, honestly)

| # | Feature | Backend needed? | CH | NL | Mock | Notes |
|---|---|---|---|---|---|---|
| 1 | Reliability scores | **Yes** (history store) | partial: from day one of collection | partial: same, once an NL feed is licensed and wired | available (seeded demo data, labelled DEMO) | Shows "not enough data yet" until thresholds below are met. No third-party history is imported. |
| 2 | Connection risk | **Yes** (needs #1 history + live) | partial | partial | available (demo) | Falls back to a deterministic margin, no percentage, until history is sufficient. |
| 3 | Passport | No (on device) | available | available | available | Optional iCloud via SwiftData + CloudKit (needs your Apple account/entitlement). |
| 4 | Stand-here view | **Yes** (formation proxy) | **unverified**: formation datasets exist (vehicle-based, stop-based, full) but I could not confirm sector-level data | **unverified**: nothing found | mock only | **Default: unavailable.** Only switched to available per region after the API schema is read and sector fields are confirmed. |
| 5 | Delay colour + reason | Reason: feed | colour: available; reason: partial (GTFS-SA cause/effect, text where provided) | colour: available; reason: unverified until NS docs read | demo | Reason shown only if the feed carries it. Never inferred from the delay size. |
| 6 | Sound/haptics | No | available | available | available | Device feature; settings toggles. |
| 7 | Journey complete | No (uses #3, trip data) | partial: no live vehicle position, so completion is by schedule/user confirm | partial | available | |
| 8 | Cross-border mode | No (curated content) | available | available | available | Content is ours and needs native-speaker + legal review before launch. |

## 1. Reliability scores
**Collection (starts with the first backend run, before any user exists):** a poller samples realtime for every in-scope trip and writes `observation` rows.
```
observation { region, serviceDate, tripId, routeId, stopId, seq,
              scheduledArr, scheduledDep, actualArr?, actualDep?,
              status: ran|cancelled|skipped, finalized bool, sampledAt }
```
- "Actual" = the last realtime value seen at or after the scheduled time, written once the trip is finalized (all stops passed + grace period). Realtime predictions are *not* counted as actuals. Stored separately as `lastPredicted`.
- Cancelled and skipped stops are counted, not dropped. Trips with no realtime coverage are `unmeasured` and excluded from the denominator (shown as coverage, e.g. "measured on 93% of runs") so poor coverage can't flatter a line.
- Aggregates (`line_stats`, `stop_stats`, by time-of-day band and weekday/weekend) rebuilt nightly for rolling 30 and 90 days.
- Definition of "late" is configurable and **shown with the number**: default `≥ 5 min` (major), also `≥ 1 min`. Display: "Late 40% of the time (≥5 min) · 30 days · 212 runs".
- **Minimum evidence (configurable defaults):** ≥ 30 measured runs *and* ≥ 14 days of collection for the 30-day figure; ≥ 60 runs and ≥ 45 days for 90. Below that: "Not enough data yet (12 of 30 runs)". Also show uncertainty when n is small (Wilson interval).
- Sample size is always visible next to the number.
- **Legal/ethical:** storing derived history from CH/NL feeds must be checked against each licence (CH terms mention authorship of processed data and keeping data current). Listed in the legal checklist.
- Known bias: realtime feeds often only predict once a train is near; trains without realtime look "on time". Handled by the coverage metric above.

## 2. Connection risk meter
Inputs: incoming arrival (scheduled, predicted), outgoing departure (scheduled, predicted), minimum transfer time, history of both services.
- **Minimum transfer time:** use it only if the source supplies it (GTFS `transfers.txt`, or a station value from the operator). If not supplied, we show times but **no walking-time claim**.
- **Tier 1, always available (deterministic):** `margin = predictedOutDep − (predictedInArr + minTransfer)`. Shown as: "Comfortable / Tight / Will likely be missed" with the plain sum: "Arrives 14:52 (+3), leaves 14:58, 6 min to change, margin 3 min."
- **Tier 2, only with enough history (#1 thresholds met for both lines):** probability = P(arrival delay at the end ≤ margin_slack), using the *empirical* distribution of (actual − predicted) for the incoming service at that stop, conditioned on how far out we are, plus the outgoing train's own lateness (a late departure helps). Output "~72% to make it", with n and the window shown. Meter is a 3-band bar, not a fake-precise gauge.
- Updates live from the trip feeds and from push (Live Activity).
- Never a percentage without Tier 2 evidence. Mock mode labels it DEMO.

## 3. Rail journey passport (on device)
SwiftData: `Journey { id, tripRefs, boardStop, alightStop, date, distanceMeters, distanceBasis, countries[], durationOnRails }`, `Stamp { kind: station|country, key, firstVisited }`.
- Stop records carry `country` (ISO 3166-1) so countries are derived from data, not guessed from coordinates.
- Distance: along the trip's `shape` if the feed has one, else the sum of straight lines between stops, **labelled "approx."** with `distanceBasis`.
- A journey is logged on explicit confirm or when a tracked trip completes (see 7). No location tracking required.
- iCloud sync is optional: SwiftData with a CloudKit container. It needs your Apple developer account, a container ID and CloudKit schema deployment. SwiftData+CloudKit also forbids unique constraints, so dedupe by our own key.
- Export (JSON) so the user owns the data.

## 4. Platform-edge "stand here"
Needs: where the user's carriage stops against platform sectors. That needs (a) a formation: ordered vehicles with class/facilities, (b) the platform's sector layout, and (c) the stop position of the train's end, per source.
- Found: SBB publishes train-formation data on opentransportdata.swiss (vehicle-based, stop-based and full endpoints; key required; only operators who send formations through SBB and agreed to open data). **I did not find any statement that sector assignments are included.**
- NL: nothing found. NS API docs sit behind login.
- Therefore: capability `formation` is **off for every region**. The adapter interface already has an optional `formation(tripId, stopId)`, returning `{ vehicles: [{ index, sectors[] , class?, facilities[] }], source, asOf }`. Turn-on procedure per region: read the schema, confirm sector fields with sample data, then flip config. Until then the UI shows nothing, not an apology.
- The UI would render the platform as a strip with the train's coaches, and "Stand in sector C".

## 5. Delay readable at a glance
- Colour classes (tokens): onTime, minor, major, cancelled, plus **changed** (platform/time just changed). Colour is never the only signal: a +N min label and icon/shape accompany it, for colour-blind users and VoiceOver ("delayed 7 minutes").
- A subtle pulse runs only when a value *just changed* (for ~2 s, once), and is replaced by a static highlight when Reduce Motion is on.
- Reason text: shown only when the feed gives one, in the user's language if localized, otherwise original text, always attributed ("Reason: …, source: NS"). GTFS-RT alerts carry a `cause` enum, and free-text `cause_detail` was added to the spec in 2022; per-country usage unverified. No reason → nothing is shown.

## 6. Sound and haptics
- Haptic tick when a tracked departure's time/platform/status updates while the app is foregrounded; Live Activity updates in the background cannot trigger custom haptics (iOS limits this). Settings: Haptics on/off.
- Chime: optional, **off by default**, plays through an audio session category that respects the silent switch (`.ambient`), never over other audio. Sound is an original chime I synthesise; it deliberately does not imitate any operator's jingle (trademark risk).
- Settings: haptics, chime, both independent; honour system "Reduce Motion" for visuals only.

## 7. Journey complete
Triggered when a tracked trip's alighting stop is reached by schedule/realtime or the user taps "I'm here". Summary: route on MapKit, distance (with "approx." if so), countries crossed, time on rails (scheduled vs actual both shown), and an add-to-passport stamp animation (static if Reduce Motion). Without a live vehicle feed (CH) we say "based on timetable".

## 8. Cross-border mode
- Trigger: a trip or search spanning countries (from stop `country`), or, only if the user opts in to location, crossing a border. Location is opt-in and not required.
- Content, per country, in `content/countries/<cc>.json`: network and operator names, currency (ISO 4217), ticketing tips, ~8 phrases with locale tags. Each file has `reviewedBy`, `reviewedOn`, and the UI hides any country whose file lacks a review stamp. I will draft, but **a native-speaker and legal review is required before shipping**.
- Booking deep links (Trainline/Omio) stay out-links only. Their URL formats are unverified and will be a config entry, not code.

## Backend work this adds
| Component | Needed by |
|---|---|
| Realtime poller + finalizer writing `observation` | 1, 2, 5 (from day one) |
| Aggregation job + `/v1/reliability` | 1, 2 |
| `/v1/connections/risk` | 2 |
| Feature-availability resolver (capabilities ∩ config ∩ per-service field presence) | all |
| Formation proxy (off until verified) | 4 |
| Alert/reason pass-through with source attribution | 5 |
| Push (APNs) watchers + Live Activity updates | 2, 5, 7 (phase 2) |
| Country content service/static files | 8 |
