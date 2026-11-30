# Architecture

How the shifa.uz site works, in more depth than [`CLAUDE.md`](../CLAUDE.md). Read this before
changing the router, the i18n pipeline, the CSS structure or the motion system. Design rules are in
[`DESIGN.md`](DESIGN.md), translation work in [`I18N.md`](I18N.md), analytics in
[`ANALYTICS.md`](ANALYTICS.md).

## Overview

- One HTML document (`index.html`) holds every page as a `<section class="page" id="p-<id>">`.
  Only the active one is displayed (`.page { display: none }`, `.page.is-active { display: block }`
  in `css/base/base.css`).
- All behaviour is in `js/main.js`, one IIFE, no modules, no build step. It is organised in six
  numbered parts (helpers, i18n, features, consent and analytics, router, entry point); the comment
  at the top of the file lists them.
- Widgets are rendered by JavaScript from constants in `main.js` plus strings from the translation
  tables. The HTML holds empty containers (`#show-p`, `#tickets`, `#quotes`, `#rows`, `#slots`,
  `#legal-doc`, ...).
- The only server code is `send-mail.php` (contact form). Apache serves everything else as static
  files; `.htaccess` adds headers and a fallback to `index.html`.

## Load order and start-up

`index.html` `<head>`, in order:

1. `<link rel="preload">` for `assets/fonts/manrope-v23-latin.woff2` (self-hosted Manrope, see
   [CSS structure](#css-structure)).
2. `<link rel="preload">` for `assets/images/screens/p-home.webp` (the first hero screen).
3. `js/theme-init.js` (classic, blocking, about 1 KB): adds `.js` to `<html>` and sets
   `data-theme` from `?theme=` or `localStorage['shifa-theme']` before first paint, cleans the
   query string, and on a first visit without `?lang=` or a saved language starts the
   `api.country.is` lookup (`window.shifaCountry`), so it runs while CSS and scripts load.
4. `css/site.css` (imports every partial, see [CSS structure](#css-structure)).
5. Umami (`async`, cookieless, always on).
6. `defer`: `js/firebase-config.js`, `js/analytics.js`, `js/translations.js` (English), `js/main.js`.

`main()` runs on `DOMContentLoaded`:

1. `ShifaAnalytics.init()` (loads Firebase only if consent is already stored).
2. Every `init*()` feature function. Each returns early when its markup is missing, renders its
   markup and subscribes to `shifa:langchange` / `shifa:pagechange`. `initNextBands()` runs before
   the first language render so the bands get translated.
3. `initConsent()`, then `initTracking()` (before the router, so the first `page_view` is caught).
4. `await initLanguage()`: the first `shifa:langchange` fires here.
5. `initRouter()`: shows the first page and fires the first `shifa:pagechange`.

So the first `shifa:langchange` always fires before the first `shifa:pagechange`.

Until step 5 shows a page, `base.css` keeps `<body>` at `visibility: hidden`
(`.js body:not(:has(.page.is-active))`): the visitor sees the empty canvas in the right theme, not a
nav with empty links and the footer at the top that jump once the page arrives.

## Events

Dispatched on `document` by `emit()` in `main.js`:

| Event | `detail` | When |
|---|---|---|
| `shifa:langchange` | `{ lang }` | after `applyLang()` has rendered a language |
| `shifa:pagechange` | `{ page, previous }` | after `show()` has displayed a page (`previous` is `null` on load) |

Features never call each other; they react to these events.

## Pages and routing

`initRouter()` in `main.js`.

- **Pages:** `PAGES = ['home', 'patients', 'doctors', 'future', 'pricing', 'about', 'privacy', 'delete-account']`.
  Page `x` is `#p-x` and its URL is `/#x`.
- **Legacy hashes** of the old single-page site (`LEGACY_HASHES`):

  | Old hash | Shows | Then scrolls to |
  |---|---|---|
  | `#product` | home | top |
  | `#features` | patients | top |
  | `#contact` | about | `#contact` |
  | `#download` | home | `#download` |

  Lookups use own properties only (`Object.hasOwn`), and a route must end on a page in `PAGES`, so
  `#constructor` or `#__proto__` count as unknown hashes.
  `#delete-account` is registered as the Google Play "Delete account URL" and must keep working.
  `delete-account.html` is a meta-refresh short link to `/#delete-account`.
- **Links:** a click on any `[data-go]` (or `a[data-page]`, used by links inside translation
  strings) is handled by one delegated listener. `data-scroll="<id>"` names an element to scroll to
  after the page is shown. Clicks with Cmd, Ctrl, Shift or Alt are not intercepted, so the real
  `href` opens in a new tab: `#page`, or for a block the legacy hash that names it (`#contact`,
  `#download`).
- **History:** a click pushes `hashFor(page, anchor)`: the legacy hash whose page and anchor match
  (`#contact` for About + `contact`, `#download` for Home + `download`), otherwise `#page`. A bare
  hash keeps the path and the query string (`?lang=`, `?theme=`, `?debug_analytics=1`). So Back,
  Forward, reload and a new tab return to the block, while `aria-current`, the title and
  `page_view` still use the page id (`about`, `home`). Nothing is pushed when the hash would not
  change. `popstate` and `hashchange` both call `fromLocation()`; the router remembers the hash it
  last handled and ignores the second event of a step. Back or Forward between two hashes of one
  page (for example `#download` → `#home`) scrolls to the anchor or the top.
- **First load:** `history.scrollRestoration = 'manual'`. An empty or unknown hash is replaced with
  `#home` (`replaceState`), on first load and on a later `hashchange`; a legacy hash stays in the
  address bar. The first page is shown without
  a view transition and without moving focus.
- **Clicking the current page:** no page change; it scrolls to the anchor, or to the top.
- **`show()`** toggles `.is-active`, sets `aria-current="page"` on the matching `.links a`, jumps to
  the anchor or the top, sets `document.title`, moves focus, and emits `shifa:pagechange`.
- **Nav row on narrow screens:** when the links scroll sideways, `centrePill()` scrolls the current
  page's pill to the middle once the view transition has finished (or at once without one). Doing it
  inside the transition captured the row mid-scroll: the old and new nav cross-faded into a double
  image of the links.
- **Titles:** `pageTitle()` returns `meta.title.home` for home and `"<label> – SHIFA"` for the other
  pages, from `TITLE_KEYS` (`NAV_LABEL_KEYS` plus `privacy` and `delete-account`); a page without a
  title key gets the home title. Analytics gets
  the English title (`flatEnglish`), the tab gets the current language (`flat`).
- **Focus:** after navigation focus goes to the first `h1`/`h2` of the anchor target or the page
  (`focusHeading`, with `preventScroll`). Page `h1`s carry `tabindex="-1"`; the skip link
  (`.skip`, `a11y.skip`) focuses the current page heading without changing the route.
- **Transition:** see [View transitions](#view-transitions).
- **Server side:** `.htaccess` redirects (302) every path that is not a file, a directory or a
  `.php` URL to `/index.html`, so deep paths land on home. `404.html` is served only for missing
  `.php` URLs.

## i18n pipeline

Details for editors are in [`I18N.md`](I18N.md).

- **Tables:** `js/translations.js` declares the global `TRANSLATIONS` with English only
  (`TRANSLATIONS.en`). `js/lang/de.js`, `ru.js`, `uz.js` each assign `TRANSLATIONS.<code>`. Every table
  has the same keys (checked by `tools/check-i18n.mjs`).
- **Lazy loading:** `loadLang(code)` injects `js/lang/<code>.js` once and resolves `true` when the
  table exists, `false` on error or after 5 s. `setLanguage()` falls back to English on `false`.
  Only the latest request is applied (`langRequest` ticket), so a slow German load cannot override a
  later click on Russian.
- **Default language order** (`initLanguage()`):
  1. `?lang=en|de|ru|uz` (QA hook, not saved);
  2. `localStorage['shifa-lang']`;
  3. otherwise the country lookup that `theme-init.js` started (`https://api.country.is`, 3 s
     timeout) decides, through `detectCountryLang()`: DE, AT, CH → `de`; UZ → `ru`; anything else →
     `en`. The first page waits up to `FIRST_LANG_WAIT_MS` (1 s) for the answer and that language's
     table, so it renders in the visitor's language from the start; if that takes longer, English is
     rendered and the detected language replaces it when it arrives (as before). The result is
     saved, unless the visitor picked a language in the meantime. On failure nothing is saved and
     English stays, so the next visit tries again.
  A click on `button[data-lang]` saves the choice and sends `language_change`.
- **Lookup:** `t(key)` returns the current language, then English, then the key itself. `has(key)`
  tells whether a key exists (used for optional bullets and privacy fields). `flat(key)` replaces
  `<br>` with a space (for `aria-label`, `alt`, titles, tab labels). `lines(key)` splits on `<br>`.
- **`applyLang(code)`** sets `<html lang>`, then renders:

  | Attribute | Effect |
  |---|---|
  | `data-i18n="key"` | `innerHTML = t(key)` |
  | `data-i18n="key" data-part="n"` | only line `n` of the `<br>`-separated string |
  | `data-i18n-lines="key"` | each line wrapped in `<span class="ln"><span>…</span></span>` for the heading line-up; with `data-part`, only that line |
  | `data-i18n-ph="key"` | `placeholder` |
  | `data-i18n-aria="key"` | `aria-label` (flattened) |
  | `data-i18n-alt="key"` | `alt` (flattened) |

  It also sets `aria-pressed` on the language buttons and emits `shifa:langchange`; widgets that
  build their own markup re-render on that event.
- **`setText(el, key)`** writes a translated string and sets `data-i18n` on the element, so later
  language changes keep it translated (used for the form message, the submit button and the
  proposal status).
- **HTML in strings:** values are inserted with `innerHTML`. That is safe only because the tables are
  part of the repository and reviewed like code. Never put user input, URL parameters or server
  responses into a table value or into a string passed to `innerHTML`. `?lang=` is checked against
  `LANGS` before use; the booking demo writes the confirmation sentence with `textContent`.

## CSS structure

`css/site.css` is the only stylesheet linked from `index.html`. It `@import`s, in cascade order:

| File | Contents |
|---|---|
| `base/fonts.css` | `@font-face` for self-hosted Manrope (variable 400–800): four WOFF2 subsets in `assets/fonts/` (latin, latin-ext, cyrillic, cyrillic-ext) with Google Fonts' `unicode-range`s, `font-display: swap`; `404.html` links it by absolute URL |
| `base/tokens.css` | all custom properties: colours (light, then dark), type scale, radii, shadows, easings, `--gap` |
| `base/base.css` | reset, headings, `.lede`, `.soft`, `.tag`, `.link`, `.wrap`, `.page`, `.blk`, `.sheet`, `.head`, `.two`, `.stack`, `.cta`, `.btn` and variants, `.skip`, `.noscript`, `.linkish` |
| `components/nav.css` | sticky glass nav, `.brand`, `.mark`, `.links`, `.lang`, `.theme` |
| `components/hero.css` | teal `.hero` stage, `.wm` watermark, `.hero-art`, `.chip` notifications |
| `components/phone.css` | `.phone > .frame > .scr > img` mock-up (container units), `.disc` |
| `components/marquee.css` | `.band` / `.track` clinic names |
| `components/booking-demo.css` | `.demo`, `.ui`, `.seg`, `.slots`, `.note`, `.kpis`, `.rows`, `.row` |
| `components/chat.css` | `.chat`, `.bub`, `.dots`, `.chat-in`, `.fine` |
| `components/facts.css` | `.facts` three-up icon grid, `.ns` list |
| `components/quotes.css` | `.quotes`, `.quote` |
| `components/twin.css` | `.twin`, `.dot`, `.hot`, `.prop`, `.sample`, `.teaser-art` |
| `components/download.css` | `.dl` teal call-to-action card, `.stores`, `.qr` |
| `components/showcase.css` | `.show`, `.tabs`, `.show-stage`, `.show-copy`, pinned `.blk.scrolly` |
| `components/cycle.css` | `.cycle`, `.ring`, `.node`, `.steps` |
| `components/timeline.css` | `.path` roadmap cards |
| `components/tickets.css` | `.tickets`, `.ticket`, `.stub`, `.price`, `.pill` |
| `components/team.css` | `.team` founder figures |
| `components/offices.css` | `.offices`, `.office` |
| `components/contact.css` | `.role`, `.copyable`, form fields, `.hp` honeypot, form states |
| `components/legal.css` | `.legal-grid`, `.toc`, `.ldoc`, `.del`, `.mailcard` |
| `components/next.css` | `.next` band |
| `components/footer.css` | `footer`, `.foot`, `.foot-cols`, `.legal` |
| `components/consent.css` | `.consent` bottom sheet |
| `motion.css` | entrances, view transitions, `.progress`, scroll-driven effects, reduced motion (last, so it wins) |

Each file starts with a one-line comment saying what it styles. The import chain is one level deep:
the browser fetches `site.css`, then all partials in parallel.

### Tokens and theming

- Components use tokens only (`var(--…)`); the only raw colours outside `tokens.css` are `#000` in
  mask gradients. Token roles are in [`DESIGN.md`](DESIGN.md#palette-and-tokens).
- **How the theme is resolved:**
  1. `?theme=light|dark` (QA hook, not saved), else `localStorage['shifa-theme']`: `theme-init.js`
     writes `data-theme` on `<html>` before CSS applies.
  2. With no `data-theme`, the OS setting decides: dark values sit in
     `@media (prefers-color-scheme: dark) { :root:not([data-theme=light]) { … } }`.
  3. `:root[data-theme=dark]` repeats the same dark values for an explicit choice.
  The two dark blocks in `tokens.css` must stay identical. The sun/moon icon in `nav.css` follows
  the same two selectors.
- `initTheme()` toggles between the resolved theme and its opposite, saves `shifa-theme`, and sends
  `theme_change`. The two `<meta name="theme-color">` tags (light and dark, by `media`) follow the
  OS setting; when a theme is forced (toggle, saved choice or `?theme=`), `initTheme()` sets both to
  the forced theme's `--canvas`.
- `--paper*` tokens are always light; they paint panels that stay light in dark mode (white
  buttons on teal, QR code, phone screen, the twin panel and teaser).

## Motion system

All in `css/motion.css` unless noted. Durations and easings are listed in
[`DESIGN.md`](DESIGN.md#motion).

### Entrances

- **Hero:** `.js .is-active .hero …` animations replay whenever a page becomes active: each heading
  line slides up out of its `.ln` mask (`line-up`), the lede and CTA rise (`rise`), the home phone
  rises and straightens (`phone-in`).
- **Blocks:** any element with `data-r` starts hidden (opacity 0, offset, 6 px blur) while `<html>`
  has `.js`. `initEntrances()` observes every `.blk` of the page on each `shifa:pagechange` and adds
  `.in` when the block scrolls into view (`IntersectionObserver`, `rootMargin: 0px 0px -10% 0px`).
  Children are staggered by `--i` (index within the block, capped at 6, 80 ms each). Values of
  `data-r`: empty (rise), `l` (from the left), `r` (from the right), `s` (scale up). The animation
  replays on every visit to a page. Widgets that render `[data-r]` elements themselves add `.in`
  directly (`.ticket`, `.quote`).
- Without `IntersectionObserver`, or with reduced motion, `.in` is added at once.

### View transitions

- `go()` wraps `show()` in `document.startViewTransition()` when the browser supports it and the
  visitor does not prefer reduced motion. It stores the click point as `--cx` / `--cy` on `<html>`.
- Root: the old page scales to 0.9, blurs and fades (`vt-back`); the new page opens as a circle from
  the click point (`vt-circle`) while rising 60 px (`vt-rise`). Without a click (back button) the
  circle starts from the last click point, or from the top centre.
- Named elements keep their place across the swap: `nav` and `navpill` (the active nav link, so the
  teal pill slides to the new link), `progress`, and the booking demo rows.
- In-page transition: the booking demo sets `data-vt="inpage"` on `<html>`, which switches the root
  animations off so only the rows move; `go()` and the theme toggle remove it again.
- **Fallback:** without `startViewTransition` (or with reduced motion) the page swaps instantly;
  everything else works the same.

### Scroll-driven effects

Inside `@supports (animation-timeline: view())`:

- `.progress` (fixed 4 px bar) fills with `scroll(root)`.
- Sheets, `.dl` and `.tickets` settle as they enter (`sheet-in`, `view()`), except the first block
  under a hero.
- Home hero: copy fades out, disc grows, watermark and phone drift over the first 480–800 px.

**Fallback:** browsers without scroll timelines skip all of this. The progress bar stays at
`scaleX(0)` (invisible), sheets are simply static, the hero does not react to scroll.

### Pinned showcase

Not a scroll timeline: it is JavaScript plus `position: sticky`, so it works in every browser.
See [Feature showcase](#feature-showcase-patients-and-doctors).

### Reduced motion

- CSS: `prefers-reduced-motion: reduce` turns off every animation and view transition, shortens
  transitions to 1 ms, and forces `[data-r]`, `.chip` and chat words visible. The cycle's step text is
  always expanded and the roadmap bars are always full.
- JS: `reduceMotion` (read once at start) disables the hero phone cycle, showcase autoplay and
  pinning, chat typing, twin hotspot rotation, cycle autoplay, pointer tilt, view transitions and
  smooth scrolling.

## Interactive pieces

| Piece | Function | Markup | Behaviour |
|---|---|---|---|
| Hero phone | `initPhones()` | `.phone[data-cycle="p-home,…"]` | builds the frame; cross-fades the listed screens every 3.2 s while visible |
| Pointer tilt | `initTilt()` | `.hero-art`, `.show-stage` | tilts `.frame` with the pointer; fine pointers only |
| Booking demo | `initBookingDemo()` | `#slots`, `#rows`, `#patient-note`, `#kpi-visits`, `#type-clinic`, `#type-video` | picking a slot adds a "requested" row for a sample patient to the doctor's list (view transition), confirms it after 1.4 s, updates the visit count; the visit type toggle changes the row. Sends `booking_demo_slot`. All names are sample data in `BOOKED_ROWS` |
| Shifa AI chat | `initChat()` | `#chat`, `#chat-q`, `#chat-a` | starts when its block is in view: typing dots for 0.9 s, then the answer word by word (40 ms); next example every 9 s (`ai.widget.msg1..3`); the box keeps the height of the longest example (`reserveTallest()`), so the page below does not move. Reduced motion: first example, static |
| Twin hotspots | `initTwinHotspots()` | `#twin .dot`, `.hot` | moves `.on` across the three dots and cards every 2.4 s; not interactive |
| Twin proposal | `initProposal()` | `#prop-accept`, `#prop-change`, `#prop-reject` | writes the `data-s` key (`future.accepted` / `changed` / `rejected`) into `#prop-status`; sends `twin_proposal` with `accept` / `change` / `reject` |
| Cycle diagram | `initCycle()` | `#ring`, `#loop li` | five steps; autoplay every 3.6 s; a click on a step or ring node holds that step for 12 s; ring fill via `--p` (registered with `@property`); the step list keeps its height with the longest step open (`reserveTallest()`), so autoplay does not move the blocks below |
| Pricing | `initPricing()` | `#tickets` | renders `PLANS` on each language change; price format per language, see [`I18N.md`](I18N.md#prices) |
| Testimonials | `initQuotes()` | `#quotes` | renders four quotes with logos from `CLINIC_LOGOS` |
| Privacy page | `initLegal()` | `#legal-doc`, `#legal-toc` | renders `privacy.s1`…`s20` and a contents list; contents links scroll in the page (`data-anchor`) instead of routing |
| Next bands | `initNextBands()` | appended to each page in `PAGE_SEQUENCE` | big link to the next page; About links back to Home |
| Contact form | `initContactForm()` | `#contact-form` | see [`CLAUDE.md`](../CLAUDE.md#contact-form-backend) |

`reserveTallest(el, count, apply)` (part 1 of `main.js`) gives a widget whose autoplay changes its
height a `min-height` equal to its tallest state. It measures the states on a hidden copy next to the
widget, and measures again only after a language change, a width change or a web font load (at
once when the widget is visible, else when its page opens). The widget's CSS packs its rows at the top (`align-content: start`).

### Feature showcase (Patients and Doctors)

`initShowcase()` builds `#show-p` and `#show-d` from `SHOWCASES`: a tablist, a phone with all six
screenshots stacked, and a tabpanel with the heading and up to three bullets
(`<audience>.<feature>.heading|b1|b2|b3`). The panel holds the copy of every tab in one grid cell and
shows only the current one (`.on`), so it is as tall as the longest copy and a tab change (autoplay
every 5 s on phones) never moves the blocks below. Tabs follow the ARIA tabs pattern: roving `tabindex`,
arrow keys, Home and End, automatic activation.

Two modes, chosen by `PINNED_QUERY` = `(min-width:1101px) and (min-height:700px)` (the same query
is in `showcase.css`), and never with reduced motion:

- **Autoplay** (smaller windows): the active tab shows a filling bar (5 s, `.run`), then the next tab
  opens. It stops for good once the visitor picks a tab, and pauses while the page is hidden.
- **Pinned** (large windows): `main.js` adds `.scrolly` to the block, which becomes 420vh tall with a
  sticky 100vh inner `.wrap`. Scroll progress through the block picks the tab
  (`requestAnimationFrame`-throttled scroll listener). A click on a tab scrolls to that tab's part of
  the block. Autoplay is off.

The mode is re-evaluated when the media query changes. Every pick by the visitor sends
`feature_select` (`audience`: `patients` / `doctors`, `feature`: the item id).

## Consent and analytics

Full description: [`ANALYTICS.md`](ANALYTICS.md). In short:

- `#consent` is a non-modal bottom sheet. `initConsent()` opens it 600 ms after start when
  `ShifaAnalytics.hasDecision()` is false; the footer button `[data-consent-open]` (`cookie.settings`)
  reopens it and moves focus into it. Escape closes it only when a decision exists.
- Buttons `[data-consent="granted"]` and `[data-consent="denied"]` call
  `ShifaAnalytics.setConsent(true|false)`. If `analytics.js` is missing, `main.js` writes the same
  values to `localStorage['shifa-cookies']` itself.
- `track()` in `main.js` wraps `ShifaAnalytics.track()` in `try`; analytics can never break the page.
- `initTracking()` sends `page_view` (`page_id`, English `page_title`, `language`) on every
  `shifa:pagechange`, and `cta_click` (`cta` = the element's `data-track`, `page_id`) for any click on
  a `[data-track]` element.
- Firebase loads only after opt-in and only with a complete `js/firebase-config.js`. Umami runs
  always and sets no cookies.

## Performance notes

What loads when:

| When | What |
|---|---|
| First request | `index.html` (all pages, about 35 KB), the Manrope latin file (25 KB, preloaded; latin-ext 15 KB, cyrillic 14 KB and cyrillic-ext 3 KB only when text needs them), `site.css` + 25 partials (about 55 KB uncompressed), `theme-init.js`, `firebase-config.js`, `analytics.js` (13 KB), `translations.js` (English, 41 KB), `main.js` (40 KB), Umami script, and the home hero's first screen (preloaded) |
| When a page opens | the images of that page only. Every `<img>` inside a page has `loading="lazy"` (in `index.html` and in `screenImg()`), so hidden pages (`display: none`) fetch nothing; on `shifa:pagechange`, `initPageImages()` switches every image of the opened page to eager, so a showcase has all six screenshots before the visitor switches tabs (checked under a 2 Mbit/s throttle: all complete within 3 s, no blank screen). The home hero's first screen is always eager. A phone screenshot that is still loading stays transparent and fades in (500 ms) when its `load` event adds `.ld`, instead of popping in |
| On demand | `js/lang/de.js` (44 KB), `ru.js` (65 KB) or `uz.js` (45 KB) when that language is used |
| First visit without a saved or `?lang` language | one `fetch` to `api.country.is`, started by `theme-init.js` in the `<head>` |
| After opt-in only | Firebase SDK 13.2.0 from `www.gstatic.com`, then `gtag.js` and GA hits |

- `.htaccess` enables gzip for HTML, CSS, JS, JSON, SVG and XML, and sets `Expires` for PNG, SVG,
  ICO, WebP (1 month), WOFF2 (1 year), and HTML, CSS and JS (0: revalidated on every visit). It declares the WebP and
  WOFF2 types for Apache builds that lack them.
- File names are not fingerprinted, except the fonts (`manrope-v23-…`: a new font version gets a
  new name). The live server (nginx in front of Apache) ignores the `Expires` rules and caches CSS
  and JS for 30 days and images for 60. The deploy workflow therefore replaces every `?v=…` in
  `index.html`, `404.html`, `css/site.css` and `js/main.js` with the commit id. A changed image
  needs a new file name.
- Timers (phone cycle, chat, hotspots, cycle) keep running for the life of the tab but skip work
  while their page is hidden (`offsetParent` check).
