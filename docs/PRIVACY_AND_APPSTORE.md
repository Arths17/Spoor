# Privacy, App Store review and listing (drafts)

Everything here describes the **planned** app. The iOS app does not exist yet, so each statement must be re-verified against the real build before submission. Guideline numbers are from memory: check them against the current App Review Guidelines.

## 1. Privacy design
- No account, no email, no sign-in. Favorites, passport, settings: on device (SwiftData). iCloud sync is optional and uses the user's own private CloudKit database (we cannot read it).
- Location: "While Using" only, asked at the moment the user taps "Nearby stations". Works fully without it. The coordinate is sent to our API to find stations; the API does not log or store it (rounded to 3 decimals, ~100 m, before sending; access logs strip query strings for this route). No background location, ever.
- Notifications: asked when the user first turns on an alert or tracks a train, with a reason. The server stores an APNs token plus the trips/stations watched, with no name or account, deleted when the watch ends, the token goes invalid, or after 30 days idle.
- Crash and usage data: Firebase Crashlytics (and optionally Analytics), no advertising ID, no cross-app tracking, no ATT prompt. A settings switch turns analytics off.
- Purchases: StoreKit 2 directly. No third-party purchase SDK, so no purchase data reaches us.
- Booking links open the partner's site; we add our affiliate tag only. Nothing about the user is sent.

## 2. Privacy policy (draft text)
> **Spoor does not need an account and does not sell or share your data for advertising.** Your favourite stations, trips, journey passport and settings stay on your device (and in your private iCloud if you turn sync on).
> **What our servers receive.** Requests for timetable data (a station or train you look at). If you use "Nearby", an approximate location (about 100 m) to find stations; we do not store it. If you turn on alerts, a push token and the trips or stations you chose, so we can notify you; this is not linked to your identity and is deleted when you stop or after 30 days of inactivity.
> **Diagnostics.** We use Google Firebase to receive crash reports and, unless you switch it off in Settings, anonymous usage statistics. These do not include your name or location and are not used for tracking or ads.
> **Delay history.** We keep our own record of scheduled and actual train times to compute reliability. It contains no personal data.
> **Booking.** Book buttons open Trainline or Omio. We may earn a commission; they have their own privacy terms.
> **Your rights (GDPR).** Controller details, contact address, deletion and access requests: *[to be completed by you: legal entity, address, DPO if any]*.
> Spoor is independent and not affiliated with any railway company or transport authority.

## 3. App Store "App Privacy" answers (to verify against the final build)
| Data type | Collected? | Linked to user | Tracking | Purpose |
|---|---|---|---|---|
| Precise/Coarse location | Only if "Nearby" used; not stored | No | No | App functionality |
| Device ID (APNs token) | Yes, if alerts on | No (no account) | No | App functionality |
| Crash data, performance data | Yes | No | No | App functionality / diagnostics |
| Product interaction (analytics) | Yes unless opted out | No | No | Analytics |
| Purchases | Handled by Apple | n/a | No | n/a |
Firebase may add identifiers (e.g. app-instance ID): reconcile with Firebase's published iOS data-collection disclosure and its privacy manifest before answering. Add a `PrivacyInfo.xcprivacy` listing required-reason API use (UserDefaults etc.).

## 4. Attribution and disclaimer screens (app)
"Sources" screen lists every active region's `attribution` (opentransportdata.swiss citation, etc.) and the Apple Maps note. Disclaimer in About and onboarding: "Spoor is an independent app and is not affiliated with, endorsed by or operated by any railway company. Times come from public data and may be late, wrong or missing; check the station display."

## 5. App Store review risk checklist
| Risk | Why reviewers care | How we address it |
|---|---|---|
| Location | Guideline 5.1.1 data minimisation; purpose strings | "When In Use" only; contextual prompt; full function without it; accurate `NSLocationWhenInUseUsageDescription`; no background location |
| Push notifications | 4.5.4: push must not be required, no marketing pushes | Alerts are opt-in and transactional (delay/platform changes); no promotional pushes; in-app switch and per-rule settings |
| Background modes | Only for features that need them | Declare only `remote-notification` if silent updates are needed; Live Activities updated via APNs push, no location/audio/fetch backgrounding unless justified in review notes |
| Live Activities | Must show timely, user-initiated info | Started by the user tracking a train; no ads or promotion |
| Third-party data terms | 5.2.x: rights to third-party content | `docs/LICENSING.md` gate: no region ships live until cleared; attributions shown |
| Misleading data | 1.x/accuracy; people may miss trains | Honest-data rules (no invented values, "not enough data", stale banner, disclaimer) |
| Impersonation / copycat | 4.1, 5.2.5 | Distinct name, icon and palette; operator accents are original colours, no logos; disclaimer of non-affiliation |
| Affiliate links | 3.1.1 / 3.1.3: external purchase of real-world services is allowed; links must be honest | Labelled "Book" with a commission note; open in Safari/SFSafariViewController; no ticketing in-app; partner terms checked before enabling |
| Subscriptions (Pro) | 3.1.2: clear price/term, restore purchase, free core works | Paywall states price, period, renewal and cancellation; Restore button; core stays useful free; no dark patterns |
| Account/data deletion | 5.1.1(v) applies to accounts | No accounts; document how to clear on-device data and server watches |
| iCloud | Entitlement and schema deployment | CloudKit container created in your account; schema deployed to production before release |
| Privacy manifest, SDKs | Required since 2024 | `PrivacyInfo.xcprivacy` for app and check Firebase's manifest |
| Export compliance | Encryption questions | HTTPS only: `ITSAppUsesNonExemptEncryption = NO` (confirm) |
| Minimum functionality | 4.2 | Native, rich features; not a web wrapper |
| Name/trademark | 5.2 | "Spoor" is a common Dutch/Afrikaans word (track): search trademark registries and the App Store before committing |

## 6. Listing draft (working name)
- **Name (≤30):** `Spoor: Live Train Times`
- **Subtitle (≤30):** `Boards, delays, honest stats`
- **Keywords (≤100 chars):** `train,rail,departures,delay,platform,timetable,station,commute,Netherlands,Switzerland,tracker`
- **Promotional text:** Live departure boards, a timetable-style line diagram for every train, and delay stats we measure ourselves. No account, no ads.
- **Description:**
  Spoor shows trains the way a station does, with a modern twist.
  • Live boards: platform, scheduled vs actual time, delays and cancellations, with split-flap-style updates.
  • Train page: every stop on a printed-timetable line diagram, with per-stop delays and the train's position on the map.
  • Honest reliability: how often a line is late, measured by us, with the sample size. "Not enough data yet" until it is.
  • Tight change? See the margin between trains, and a probability once there is enough history.
  • Journey passport, Home and Lock Screen widgets, Live Activities and Apple Watch (Pro).
  • Private by design: no account, no ads, your data stays on your device.
  Netherlands and Switzerland first, more of Europe to follow. Spoor is independent and not affiliated with any railway. Times come from public data and can be wrong.
  *(Region claims must match what is actually live at submission.)*
- **Screenshot plan (6.9" required size, others as needed):** 1 Station board mid-flip with delay colours; 2 Train page line diagram + map; 3 Tight connection meter with plain explanation; 4 Reliability card with sample size and "not enough data" state; 5 Lock Screen + Dynamic Island tracked train; 6 Journey-complete summary and passport stamps; 7 Watch + widgets; 8 Dark mode board. Captions localized EN/NL/DE/FR. Use real-looking but clearly demo data; no operator logos.
