# Monetization (suggestion)

**Model:** free core, optional **Spoor Pro** subscription, no ads, no sale of user data. Affiliate booking links as a small secondary income, clearly labelled.

| | Free | Pro |
|---|---|---|
| Boards, search, nearby, trip page, map, journey search, favorites | ✓ | ✓ |
| Reliability scores, connection meter | ✓ (core trust feature) | ✓ |
| Widgets | one small widget | all sizes and Lock Screen/StandBy |
| Delay/platform alerts, Live Activities, Watch tracked-train | — | ✓ |
| Journey passport (stamps, stats, iCloud sync) | read-only view of last 3 journeys | full |
| Data export | always free | ✓ |

**Suggested prices to test (not validated):** €2.99 per month, €19.99 per year with a 7-day trial; consider a one-time lifetime option later. Alerts are Pro partly because they are the only feature with ongoing server cost (APNs itself is free; polling, storage and workers are not).

**Pros:** aligns revenue with the costly feature; keeps the core free, shareable and trustworthy; no ads or data sales fits the privacy promise; predictable income.
**Cons:** delay alerts are what commuters want most, so gating them risks bad reviews and competitors giving them free; subscription fatigue; small markets (NL/CH at first) limit volume; Apple takes a commission (commonly 15% under the Small Business Program, otherwise 30%, and lower after year one for subscriptions: verify current terms); EU consumer rules on subscriptions and cancellation apply.
**Safeguards:** a lapsed subscriber never loses data (passport stays viewable and exportable); price and terms stated clearly before purchase; Restore Purchases; paywall only at the moment a Pro feature is used.
**Affiliate:** disclose "Booking links may earn us a commission" next to every Book button; do not rank or hide trains based on partner payouts; enable only after partner terms are read.
**Break-even sketch to do later:** hosting is small at first (one Postgres, two light processes); the real costs are your time, Apple fees (€99/year), and any paid data tier if a source's request limit is exceeded.
