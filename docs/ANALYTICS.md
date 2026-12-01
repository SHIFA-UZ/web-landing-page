# Analytics on shifa.uz

The site uses two analytics services:

| Service | When | Cookies | Consent |
|---|---|---|---|
| **Umami Cloud** | always | none | not needed (anonymous, cookieless); unchanged |
| **Google Analytics for Firebase** (GA4) | only after the visitor opts in | `_ga`, `_ga_<ID>`, plus Firebase IndexedDB | **required**, opt-in only |

This document covers the Firebase part. The code lives in:

- `js/firebase-config.js`: the Firebase web config (public identifiers; project `shifa-doctor-staging`,
  web app "Shifa Landing")
- `js/analytics.js`: consent handling, SDK loading, the event catalogue, `window.ShifaAnalytics`
- `tests/analytics.test.mjs`: dependency-free tests (`node tests/analytics.test.mjs`)
- `js/translations.js`, `js/lang/*.js`: banner text (`cookie.*`) and Privacy Policy text (`privacy.*`)
- `.htaccess`: Content-Security-Policy sources for the SDK

## What is collected, and when

Nothing is loaded and nothing leaves the browser until **both** are true:

1. the visitor chose "Allow analytics" (`setConsent(true)`), and
2. `js/firebase-config.js` holds a complete config (`apiKey`, `projectId`, `appId`, `measurementId`).

Then the browser loads the Firebase SDK from `www.gstatic.com`, which loads `gtag.js` from
`www.googletagmanager.com` and sends events to `*.google-analytics.com`. Google receives a
pseudonymous browser ID (`_ga` cookie, Firebase installation ID), the events below, and what GA4
always collects: page URL and title, referrer, browser, device, OS, screen size, language,
approximate location derived from the IP (GA4 does not store the IP), and timestamps. The page URL
and referrer are sanitised first (see [URLs sent to Google](#urls-sent-to-google)).

Settings applied in code (`js/analytics.js`):

- Google Consent Mode: `ad_storage`, `ad_user_data`, `ad_personalization`, `functionality_storage`,
  `personalization_storage`, `security_storage` are always `denied`. `analytics_storage` is
  `granted` only after opt-in. The default is set with `setConsent()` before `initializeAnalytics()`,
  so it is in place before the first hit. Verified in Chrome: hits carry `gcs=G101` (analytics
  granted, ads denied) and `npa=1` (no ad personalisation).
- `allow_google_signals: false`, `allow_ad_personalization_signals: false`.
- `send_page_view: false`: routing is hash-based, so `page_view` is sent manually.
- `page_location` and `page_referrer`: sanitised values instead of the raw URL and referrer (next
  section).
- `cookie_expires: 34128000` (395 days, about 13 months) instead of GA's default of 2 years.

## URLs sent to Google

First line of defence: `js/theme-init.js` runs before every other script and removes all query
parameters except an allow-list (`lang`, `theme`, `debug_analytics`, `utm_source`, `utm_medium`,
`utm_campaign`) from the address bar, so neither Umami nor Google Analytics can see anything else.

By default GA4 reads `location.href` (including any query string, which can carry an email address
from a link such as `/?email=alice@example.com#contact`) and `document.referrer` (another site's
full URL). The SDK never gets either:

- `js/analytics.js` passes `page_location` = origin + path + `#<page id>` (no query string; the page
  id comes from the last `page_view` and must match `^[a-z][a-z0-9-]{0,39}$`, otherwise the
  fragment is left out) and `page_referrer` = the referrer's origin only (empty when there is none)
  in the config of `initializeAnalytics()`. Config parameters apply to every event sent to that
  measurement ID and take precedence over the defaults and over `set`
  (<https://developers.google.com/tag-platform/gtagjs/reference>), so they cover the hits gtag sends
  by itself (for example `user_engagement`). With `send_page_view: false` the config sends no page
  view of its own.
- Every event carries the same kind of `page_location`: a `page_view` for its own page (`#contact`
  reports `page_id=about` and `…/#about`), every other event for the page last viewed. A `page_location` passed by a caller is stripped.
- Verified in Chrome with a dummy config in a scratch copy, after opening
  `/index.html?email=alice@example.com#download` from a URL that also carried an address: the hits
  had `dl=http://localhost:…/index.html#home` and `dr=http://localhost:…` (origin only); no request
  to a Google host contained the address. Covered by `tests/analytics.test.mjs`.

**Required stream setting: Enhanced measurement off.** Enhanced measurement cannot be switched off
from the JS config, and some of its events read the URL themselves: page views on browser history
changes (they fire on every `pushState` of the router, even with `send_page_view: false`, and
duplicate the manual `page_view`), and site search (reads the `q`, `s`, `search`, `query`,
`keyword` query parameters). Scrolls, outbound clicks, form interactions, video engagement and file
downloads add nothing this site needs. In GA4: Admin → Data collection and modification → Data
streams → the site's web stream (Firebase web app "Shifa Landing") → Enhanced measurement: switch it **off** (the master
switch). If the owner wants to keep some of it, at least these must be off (gear icon): "Page
views" → Show advanced settings → "Page changes based on browser history events", and "Site
search". Sources: <https://support.google.com/analytics/answer/9216061>,
<https://developers.google.com/analytics/devguides/collection/ga4/page-view>.

## Consent flow and stored values

The decision lives in `localStorage['shifa-cookies']` (the key the old banner already used).

| Stored value | Written by | Meaning |
|---|---|---|
| `granted` | `setConsent(true)` | opted in: SDK loads on every visit |
| `denied` | `setConsent(false)` | declined: nothing loads; stale `_ga*` cookies are removed on load |
| `declined` | old banner (legacy) | read as `denied` |
| `accepted` | old banner (legacy) | read as **no decision**: the old "Got it" acknowledged a notice that said there was no tracking, so it is not consent. The new banner shows again. |
| missing / anything else | | no decision: show the banner |

- **Do Not Track / Global Privacy Control:** if `navigator.doNotTrack === '1'`,
  `window.doNotTrack === '1'` or `navigator.globalPrivacyControl === true` and nothing is stored,
  the visitor is treated as **declined**: `hasDecision()` returns `true` (no banner), nothing loads,
  and nothing is written. An explicit `setConsent(true)` (from "Cookie settings") overrides the
  signal and is stored; a stored choice always wins over the signal. We chose this because the
  signal is a clear, standardised "no", and showing a banner to people who already said no is noise.
- **Storage blocked** (private mode, strict settings): the choice is kept in memory for the page
  and the banner shows again on the next visit. Nothing throws.
- **Opt-out after opt-in** (`setConsent(false)`): consent update `analytics_storage: denied`,
  `setAnalyticsCollectionEnabled(false)` (sets `window['ga-disable-<measurementId>']`), queued events
  dropped, `_ga`, `_ga_*`, `_gid`, `_gat*` cookies deleted on this host and every parent domain,
  and the IndexedDB databases `firebase-installations-database` and `firebase-heartbeat-database`
  deleted (a database the SDK still holds open goes away when the page closes). Verified in Chrome:
  cookies gone, no further requests to Google.
- **Opt-in again on the same page:** consent update `granted` + `setAnalyticsCollectionEnabled(true)`.
- **Decline while the SDK is loading:** the loader re-checks the decision after each `await` (the
  module imports, `isSupported()`) and stops before `initializeApp()` / `initializeAnalytics()`,
  which make the first requests to Google (config, installation ID, `gtag.js`). Only the two module
  files from `www.gstatic.com` may already have been fetched. A later opt-in on the same page loads
  again.

## Public interface (`window.ShifaAnalytics`)

```js
ShifaAnalytics.init()              // idempotent; loads Firebase only if consent is stored and config is complete
ShifaAnalytics.setConsent(granted) // boolean; persists; true → load + enable; false → disable, delete cookies
ShifaAnalytics.hasDecision()       // true when the banner need not be shown
ShifaAnalytics.track(name, params) // safe any time; no-op without consent
```

All four never throw. The object is frozen.

Integration notes for `js/main.js`:

- Script order: `js/firebase-config.js`, `js/analytics.js`, `js/translations.js`, `js/main.js`,
  all `defer`. Call `ShifaAnalytics.init()` once at start-up.
- Show the banner when `!ShifaAnalytics.hasDecision()`. "Allow analytics" calls `setConsent(true)`,
  "Decline" calls `setConsent(false)`. The footer link "Cookie settings" (`cookie.settings`) reopens
  the banner at any time. Both buttons need equal visual weight (no pre-selected or highlighted
  "accept" only): regulators treat a nudged choice as invalid consent.
- **Decline must not wipe other storage.** The old `main.js` removed every other `localStorage` key
  and cleared `sessionStorage` on decline. Do not copy that: language and theme are essential and
  stay. `setConsent(false)` already removes everything analytics wrote.
- Send `page_view` on every route change (including the first). Before consent it is not sent, but
  the last one is remembered in memory; when the visitor opts in, it is sent once, so you do not need
  to re-send the current page after `setConsent(true)`.
- Events sent while the SDK is still loading are queued (at most 50, oldest kept) and flushed in order.
- Pass only the parameters listed below, with short codes as values (`'download'`, `'doctor'`), not
  translated text or user input. Values containing `@` or 7+ digits are dropped as a safety net.
- Debug output: open the site with `?debug_analytics=1` (before the `#hash`).

## Event catalogue

Only these events and parameters are sent; unknown events are dropped and unknown parameters
stripped. String values are trimmed and cut to 100 characters (the GA4 limit); numbers and booleans
pass; anything else is dropped.

| Event | Parameters | When |
|---|---|---|
| `page_view` | `page_id`, `page_title`, `language` | every route change (manual; automatic page views are off) |
| `language_change` | `language` (`en`, `de`, `ru`, `uz`) | visitor switches language |
| `theme_change` | `theme` (`light`, `dark`) | visitor toggles the theme |
| `cta_click` | `cta`, `page_id` | a main call-to-action button is clicked (`cta` = a fixed id) |
| `feature_select` | `audience`, `feature` | a showcase tab is chosen (`audience`: `patients`, `doctors`; `feature`: the tab id from `SHOWCASES` in `main.js`), or a tab of the two-phone block on Home (`audience`: `both`; `feature`: the id from `PAIR_FEATURES`) |
| `twin_proposal` | `action` (`accept`, `change`, `reject`) | a button on the digital-twin proposal is clicked |
| `contact_form_submit` | `result` (`sent`, `error`, `invalid`) | after the contact form request returns, or when validation fails before sending; never form content |

Custom parameters show up in GA4 reports only after they are registered as **custom dimensions**
(GA4 → Admin → Custom definitions → Create custom dimension, scope "Event"): `page_id`, `language`,
`theme`, `cta`, `audience`, `feature`, `visit_type`, `action`, `result`. `page_title` is built in.

### Adding a new event

1. Add it to `EVENTS` in `js/analytics.js`: `my_event: ['param_a', 'param_b']`.
   Event names: lowercase snake case, at most 40 characters, not a GA reserved name.
   Never add parameters that can carry free text or personal data (names, emails, messages, phone
   numbers, IDs of people).
2. Add a row to the table above, and register new parameters as custom dimensions.
3. If the new event changes what the Privacy Policy says is collected, update the policy text.
4. Run `node tests/analytics.test.mjs`.

## Setting the config

1. Firebase console → create or open the project → Project settings → General → Your apps →
   add a **Web** app with Google Analytics enabled (link it to a GA4 property).
2. Copy `apiKey`, `authDomain`, `projectId`, `appId`, `measurementId` from "SDK setup and
   configuration → Config" into `js/firebase-config.js`. They are public identifiers, not secrets.
3. Restrict the API key to HTTP referrers `https://shifa.uz/*` and `https://www.shifa.uz/*`
   (Google Cloud console → APIs & Services → Credentials).
4. In GA4 (Admin), before launch:
   - Data collection and modification → Data streams → the web stream → **Enhanced measurement
     off** (required, see [URLs sent to Google](#urls-sent-to-google)).
   - Data collection and modification → **Data retention**: check the current value. The property
     is shared with the mobile and doctor apps, so changing it affects their data too. The Privacy
     Policy says "at most 14 months", which holds for either option.
   - Data collection → **Google signals off**; ads personalisation off for all regions.
   - Data collection → granular location and device data: consider turning it off for EU regions.
   - Account settings → **Data sharing settings**: turn all off (Google products & services,
     modelling contributions, technical support, recommendations) unless the lawyer agrees otherwise.
   - Accept the **Google Ads Data Processing Terms / Measurement Controller-Controller terms** as
     the lawyer decides (see legal items).

## Verifying (Firebase DebugView)

1. With the config in `js/firebase-config.js`, deploy to a test location (or serve locally:
   `python3 -m http.server`).
2. Open `https://<host>/?debug_analytics=1#home`. The flag turns on `console.debug` output
   (`[analytics] ...`, one line per accepted event) and passes `debug_mode: true` to GA, which routes
   the events to **Firebase console → Analytics → DebugView** (also GA4 → Admin → DebugView).
   The Google Analytics Debugger browser extension works as well.
3. Allow analytics in the banner. Within a few seconds DebugView shows `page_view` and the events
   you trigger. In DevTools → Network you should see `firebase-app.js`, `firebase-analytics.js`,
   `gtag/js`, `webConfig`, `installations`, and `g/collect` requests with `gcs=G101`.
4. Decline via "Cookie settings": the `_ga*` cookies disappear (DevTools → Application → Cookies)
   and no further `g/collect` requests are made.
5. Without consent, or with an empty config: zero requests to Google hosts.
6. In the `g/collect` requests, `dl` is `https://shifa.uz/#<page>` (no `?…`) and `dr` is an origin
   or empty, also when the page was opened with a query string.

## Content-Security-Policy

Sources added to the CSP in `.htaccess`. They are only contacted after opt-in, but the CSP is
static, so they are always allowed.

| Directive | Source | Why |
|---|---|---|
| `script-src` | `https://www.gstatic.com/firebasejs/` | Firebase SDK modules loaded with `import()` (path-restricted to the Firebase folder) |
| `script-src` | `https://www.googletagmanager.com` | `gtag.js`, injected by the Analytics SDK |
| `connect-src` | `https://firebase.googleapis.com` | Analytics dynamic config (`/v1alpha/projects/-/apps/<appId>/webConfig`) |
| `connect-src` | `https://firebaseinstallations.googleapis.com` | Firebase Installations ID (used as `firebase_id`) |
| `connect-src` | `https://www.googletagmanager.com` | Google's documented GA4 connect source |
| `connect-src` | `https://*.google-analytics.com` | measurement hits (`region1.google-analytics.com/g/collect`) |
| `connect-src` | `https://*.analytics.google.com` | alternative GA4 collection host used by `gtag.js` |
| `img-src` | `https://www.googletagmanager.com`, `https://*.google-analytics.com` | image-pixel fallback for hits |

Sources: Google's tag CSP guide (<https://developers.google.com/tag-platform/security/guides/csp>,
section "Google Analytics without Ads features") lists `script-src-elem www.googletagmanager.com`,
`img-src www.googletagmanager.com *.google-analytics.com`, `connect-src www.googletagmanager.com
*.google-analytics.com *.google.com`. We allow `*.analytics.google.com` instead of the much wider
`*.google.com` (a subset of it): with Google signals and ads off, the hits observed in Chrome went
only to `region1.google-analytics.com`. If DebugView ever shows CSP violations for another
`google.com` host, add that exact host. Firebase does not publish a CSP list; the two
`googleapis.com` hosts are the only endpoints in the pinned SDK build (checked in the source of
`firebase-analytics.js` 13.2.0) and were confirmed in Chrome under the CSP with no violations.
No `unsafe-inline` or `unsafe-eval` is needed: the SDK injects `gtag.js` with a `src` attribute.

## Updating the SDK

`SDK_BASE` in `js/analytics.js` pins the version (now **13.2.0**, released 2026-10-30). To bump:
read the release notes (<https://firebase.google.com/support/release-notes/js>) for Analytics,
App and Installations changes; check both URLs return 200 (`curl -sI
https://www.gstatic.com/firebasejs/<v>/firebase-analytics.js`); grep the new `firebase-analytics.js`
for new hosts (`grep -oE 'https://[a-z0-9.-]+' firebase-analytics.js | sort -u`); update the test's
version assertion; verify in DebugView. Note: 13.4.0 loads `gtag.js` through a Trusted Types policy
named `firebase-js-sdk-policy`; this matters only if the CSP ever adds `trusted-types`.

## Turning analytics off

- **For everyone, quickly:** empty `measurementId` in `js/firebase-config.js` and deploy. The code
  stays inert (no requests), the banner can still record choices. If the banner should disappear
  too, `main.js` must stop showing it, and the Privacy Policy text must be reverted.
- **For good:** remove the two script tags, `js/analytics.js`, `js/firebase-config.js`, the CSP
  sources above, the banner, and restore the old policy text. Delete the Firebase web app / GA4
  property data if no longer needed.
- **For one visitor:** "Cookie settings" → Decline.

## Privacy Policy and banner text (DRAFT)

> **DRAFT: the Privacy Policy and banner text in the translation tables must be reviewed and
> approved by the company's lawyer before launch.** It was written by a developer, not a lawyer.

The text lives in `js/translations.js` (English) and `js/lang/de.js`, `ru.js`, `uz.js`, under these keys:

- Banner: `cookie.title`, `cookie.body`, `cookie.accept`, `cookie.decline`, `cookie.link`, and the new
  `cookie.settings` (footer link "Cookie settings").
- Policy keys that become untrue once Firebase ships: `privacy.effective`, `privacy.s2.body` (2.1 and
  2.2 unchanged; 2.3 analytics rewritten, new 2.4 Google Analytics for Firebase, local storage moves
  to 2.5; 2.6 describes the `api.country.is` language lookup), `privacy.s3.items`,
  `privacy.s4.items`, `privacy.s5.body`, `privacy.s6.items`, `privacy.s6.outro`, `privacy.s8.items`.
- `privacy.s5.body` contains `<p>`/`<ul>` blocks; `initLegal()` in `main.js` inserts a body with block
  tags as is, so it renders correctly. `privacy.s6.outro` stays inline text.
- `privacy.effective` says "December 1, 2026" as a placeholder: set it to the real go-live date in
  all four languages.

## Legal items to settle before launch

Status as checked on 2026-11-29. The policy and banner text in the translation tables (`cookie.*`,
`privacy.*`) is still a **draft for the company's lawyer**.

**Already reflected in the text**

- **TDDDG.** The German telemedia privacy act was renamed from TTDSG to TDDDG on 14 May 2024; § 25
  (consent for storing or reading information on the device) is unchanged. All policy sections now
  cite the TDDDG.
- **Transfer to the USA.** The policy relies on the EU–US Data Privacy Framework (adequacy decision,
  Art. 45 GDPR) plus Google's Standard Contractual Clauses. The General Court upheld the framework
  on 3 September 2025 (Latombe v Commission, T-553/23). An appeal is pending at the Court of Justice
  (C-703/25 P) with no hearing date announced. **If the framework is annulled, section 6 must be
  rewritten the same day** (SCCs alone, or switch analytics off). The banner also says plainly that
  Google may process the data outside the visitor's country, including in the USA, so the opt-in
  covers the transfer.
- **Uzbekistan.** The Law "On Personal Data" (ZRU-547) was amended by Law ZRU-1125 of 26 March 2026:
  mandatory storage in Uzbekistan now applies only to biometric data, genetic data and data of
  telecom subscribers. Other personal data may be transferred abroad to a country on the Cabinet's
  adequacy list (49 countries, resolution of 29 July 2026) or with the person's consent. This site
  processes none of the localised categories, and analytics runs only on consent, which the policy
  now states for visitors from Uzbekistan. The summary above comes from law-firm and news reports,
  not from the Lex.uz text: have counsel confirm it, and whether the USA is on the adequacy list.
- **Controller.** Sections 1 and 13 now name the legal entity (SHIFA TELEMEDICINE TECHNOLOGIES), the
  registered address in Andijan and the Berlin office as a contact address.
- **Retention.** The landing page's stream lives in the same Google Analytics property
  (`shifa-doctor-staging`, ID 521221038) as the patient and doctor apps, and the retention setting is
  property-wide: GA4 offers 2 or 14 months on standard properties. The policy therefore says "at
  most 14 months", which is true for either setting. The current setting could not be read on
  2026-11-29 (Google asked the account owner to sign in again). Setting it to 2 months would also
  shorten event-level data for the apps, so it is a product decision, not part of this change. If
  the property is set to 2 months, the policy may be tightened to say so. Cookies: 13 months
  (`COOKIE_MAX_AGE` in `js/analytics.js`, 395 days).
- **Old banner choices.** A stored `accepted` from the old banner is not treated as consent; those
  visitors are asked again.

**Still open, for the lawyer**

1. Review of the wording in all four languages; the German version is the one a Berlin regulator
   would read.
   - Including the new section 2.6 (default language through `api.country.is`, legitimate
     interest), its entries in sections 4 and 6, and whether section 6's "we do not transfer
     personal data outside the EEA" still holds: where country.is runs is not published (its site
     says only that it does not log requests).
2. **EU representative.** If the Uzbek company is the controller and has no establishment in the EU
   in the legal sense, Art. 27 GDPR requires a named EU representative. The text lists the Berlin
   office as a contact address only; it does not call it a representative or an establishment.
3. **Role of Google.** Confirm which Google data processing terms are accepted in the Analytics
   account and that "processes it on our behalf" matches them.
4. Add Firebase / Google Analytics to the record of processing activities (Art. 30 GDPR).
5. Confirm treating Do Not Track / Global Privacy Control as a decline.
6. Consent is stored only in the visitor's browser (`granted` / `denied`), with no server-side log.
   Confirm this is acceptable, or add a policy version to the stored value so a policy change can
   trigger a new prompt.
7. Confirm that the current host keeps hosting and email in the EU, as section 6 says.
8. Set `privacy.effective` to the real go-live date (the draft says 1 December 2026).

## References used

- Firebase JS SDK release notes: <https://firebase.google.com/support/release-notes/js>
- Firebase CDN / modular imports: <https://firebase.google.com/docs/web/learn-more#libraries-cdn>
- Analytics API reference (`initializeAnalytics`, `getAnalytics`, `isSupported`, `logEvent`,
  `setConsent`, `setAnalyticsCollectionEnabled`): <https://firebase.google.com/docs/reference/js/analytics>
- `GtagConfigParams`: <https://firebase.google.com/docs/reference/js/analytics.gtagconfigparams>
- `ConsentSettings`: <https://firebase.google.com/docs/reference/js/analytics.consentsettings>
- `AnalyticsSettings`: <https://firebase.google.com/docs/reference/js/analytics.analyticssettings>
- CSP for Google tags: <https://developers.google.com/tag-platform/security/guides/csp>
  and <https://developers.google.com/tag-platform/tag-manager/csp>
