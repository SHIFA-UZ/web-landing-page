# CLAUDE.md

Guidance for AI coding agents and new developers working in this repository. Read it top to bottom
once; the linked documents go deeper.

## What this is

The marketing site for Shifa (shifa.uz), a healthcare platform in Uzbekistan with a patient app
(Shifa Bemor) and a doctor app (Shifa Doc). Vanilla HTML, CSS and JavaScript with no build step, no
framework and no package manager. Apache on cPanel serves it; the only server code is
`send-mail.php` for the contact form. External services: Umami (cookieless analytics, always on),
Google Analytics for Firebase (only after opt-in), `api.country.is` (default language guess). The
Manrope font is self-hosted (`assets/fonts/`).

| Document | Covers |
|---|---|
| [`README.md`](README.md) | file map, run, check, deploy |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | router, i18n pipeline, CSS structure, motion, widgets, performance |
| [`docs/DESIGN.md`](docs/DESIGN.md) | tokens, type, components, motion and copy rules, accessibility |
| [`docs/I18N.md`](docs/I18N.md) | translation tables, key naming, HTML in strings, prices |
| [`docs/ANALYTICS.md`](docs/ANALYTICS.md) | consent flow, Firebase, event catalogue, CSP sources, legal status |
| [`docs/LAUNCH-CHECKLIST.md`](docs/LAUNCH-CHECKLIST.md) | open items before launch, smoke test |

## Commands

```bash
python3 -m http.server 8000      # serve locally, open http://localhost:8000
node tools/check-i18n.mjs         # all four translation tables have the same keys
node tests/analytics.test.mjs     # js/analytics.js tests (no dependencies)
```

QA query parameters (put them before the `#hash`): `?lang=en|de|ru|uz`, `?theme=light|dark` (both
not saved), `?debug_analytics=1` (console output and GA DebugView). The Python server cannot run
PHP, so the contact form shows its error message locally.

There are no browser tests; check changes in a browser, in both themes, in more than one language,
and with reduced motion on.

## Architecture in brief

- **Pages and router.** `index.html` holds every page as `<section class="page" id="p-<id>">`; one is
  `.is-active`. `initRouter()` in `js/main.js` maps `#<id>` to a page (`PAGES`), keeps the old site's
  hashes working (`LEGACY_HASHES`: `#product`, `#features`, `#contact`, `#download`), pushes history,
  sets the title, moves focus to the page heading and runs a view transition. A link to a block
  inside a page pushes the legacy hash for it (`#contact`, `#download`), so Back and reload return
  to the block. Hash lookups use own properties only and fall back to home.
  `#delete-account` is registered with Google Play; never rename it.
- **i18n.** `js/translations.js` holds English (`TRANSLATIONS.en`); `js/lang/{de,ru,uz}.js` are
  loaded on demand. Default: `?lang=` → saved `shifa-lang` → country lookup → English. Elements are
  filled through `data-i18n*` attributes; widgets re-render on `shifa:langchange`.
- **Theme.** `js/theme-init.js` sets `data-theme` on `<html>` before first paint (from `?theme=` or
  `shifa-theme`); without it the OS setting applies through `prefers-color-scheme`. Dark values are
  in `css/base/tokens.css`.
- **Query strings.** `js/theme-init.js` also rewrites the address bar before any other script runs,
  keeping only the parameters the site knows (`lang`, `theme`, `debug_analytics`, `utm_source`,
  `utm_medium`, `utm_campaign`, each checked against a pattern). Anything else is dropped, so a link
  such as `/?email=…` cannot reach Umami or Google Analytics through the page URL. To accept a new
  parameter, add it to `ALLOWED` there.
- **Components rendered from tables.** The showcase, pricing tickets, testimonials, chat, privacy page and "next page" bands are built in `main.js` from constants
  (`SHOWCASES`, `PLANS`, `CLINIC_LOGOS`, `PAIR_FEATURES`, `PAGE_SEQUENCE`) plus translation keys.
- **Motion.** `css/motion.css`: hero entrances on every page visit, `[data-r]` block entrances,
  page view transitions, scroll-driven effects inside `@supports (animation-timeline: view())`,
  and a reduced-motion override. `main.js` also checks `reduceMotion` for every timer.
- **Consent and analytics.** `#consent` bottom sheet → `window.ShifaAnalytics` (`js/analytics.js`).
  Firebase loads only after opt-in. `main.js` sends `page_view` on page changes and `cta_click` for
  `[data-track]` clicks. See [`docs/ANALYTICS.md`](docs/ANALYTICS.md).

## Conventions

### JavaScript (`js/main.js`)

- One IIFE in strict mode, no modules. Six numbered parts: helpers, i18n, features, consent and
  analytics, router, entry point. Keep new code in the matching part.
- One `init<Feature>()` per widget, called from `main()`. Shape: find its elements and
  `return` early if they are missing; render markup; attach listeners; subscribe to
  `shifa:langchange` (re-render text) and `shifa:pagechange` (start or stop). Features never call
  each other.
- Custom events on `document`, sent with `emit()` and received with `on()`:
  `shifa:langchange { lang }`, `shifa:pagechange { page, previous }`.
- Delegated listeners on `document` for site-wide hooks (`[data-go]`, `button[data-lang]`,
  `[data-track]`, `[data-consent-open]`); direct listeners inside a widget.
- Helpers: `$` / `$$` (query), `store.get/set` (localStorage that never throws), `t` / `flat` /
  `has` / `lines` (translations), `setText(el, key)` (translated text that stays translated),
  `track(name, params)` (analytics that never throws), `screenImg()` and `showOnly()` (phone screens).
- Constants in `UPPER_SNAKE_CASE` at the top of their feature (`AUTOPLAY_MS`, `FORM_LIMITS`, ...).
- Timers check `el.offsetParent` and skip work while their page is hidden. Anything that moves
  checks `reduceMotion` first.
- localStorage keys start with `shifa-`: `shifa-lang`, `shifa-theme`, `shifa-cookies`. Wrap any new
  storage access in `try` (use `store`).
- Every `<img>` inside a page gets `loading="lazy"` (and `width` / `height`), whether in
  `index.html` or rendered by `main.js`: hidden pages then fetch nothing, and `initPageImages()`
  switches all images of a page to eager when it opens. Only the home hero's first screen is eager
  (and preloaded).
- Strings go into the DOM with `innerHTML` only when they come from the translation tables or from
  constants in code. Anything else uses `textContent`.

### HTML hooks (`data-*`)

| Attribute | Meaning |
|---|---|
| `data-i18n="key"` | element `innerHTML` from the table; with `data-part="n"`, line `n` of a `<br>`-separated string |
| `data-i18n-lines="key"` | page `h1`: each line wrapped in `.ln > span` for the line-up entrance |
| `data-i18n-ph`, `data-i18n-aria`, `data-i18n-alt` | translated `placeholder`, `aria-label`, `alt` |
| `data-lang="xx"` | language button (in `.lang`) |
| `data-go="<page>"` | link to a page; always also give a real `href="#<page>"` |
| `data-scroll="<id>"` | with `data-go`: scroll to this element after the page opens; the `href` is then the legacy hash for that block (`href="#contact" data-go="about" data-scroll="contact"`, `href="#download" data-go="home" data-scroll="download"`), which is also what the router pushes |
| `data-page="<page>"` | same as `data-go`, for links inside translation strings |
| `data-track="<id>"` | sends `cta_click` with `cta=<id>` and the current `page_id` |
| `data-r` (`""`, `l`, `r`, `s`) | entrance animation when the block scrolls in (rise, from left, from right, scale) |
| `data-cycle="a,b,c"` | phone that cycles these screenshots (`assets/images/screens/<name>.webp`) |
| `data-alt-key="key"` | alt text key for the screens of a `data-cycle` phone |
| `data-consent="granted"` / `"denied"` | the two consent buttons |
| `data-consent-open` | reopens the consent sheet (footer "Cookie settings") |
| `data-s="key"` | twin proposal button: status text to show |
| `data-anchor="pv-<n>"` | privacy contents link (rendered by `initLegal()`) |

On `<html>`: `.js` (set by `theme-init.js`), `data-theme`,
and the inline `--cx` / `--cy` (view transition origin).

### CSS

- `css/site.css` imports `base/fonts.css` (self-hosted Manrope), `base/tokens.css`, `base/base.css`, one file per component in
  `components/`, and `motion.css` last. Each file opens with a one-line comment saying what it
  styles. A new component gets its own file and an `@import` line in `site.css` before `motion.css`.
- Tokens only: no raw colours, font sizes or radii in component files. New theme colours go into the
  light block and both dark blocks of `tokens.css`.
- Class names are short, flat and lowercase (`.blk`, `.sheet`, `.dl`, `.hot`, `.prop`); modifiers are
  extra classes (`.btn.ghost`, `.hero.sub`, `.show.flip`, `.ticket.pro`, `.phone.is-doc`).
- State: classes `.is-active` (page), `.on` (current item), `.in` (entered), `.run` (autoplay bar),
  `.swap`, `.new`, `.done`, `.scrolly`, `.is-error`; and ARIA attributes styled
  directly (`[aria-pressed=true]`, `[aria-selected=true]`, `[aria-current=page]`,
  `[aria-invalid=true]`).
- Hover styles only inside `@media (hover: hover) and (pointer: fine)`.
- Page structure: `.blk` > `.wrap` > `.sheet` (or `.dl`, `.tickets`); `.blk.alt` for extra space.
- Design rules (palette roles, motion durations, copy voice) are in [`docs/DESIGN.md`](docs/DESIGN.md).

## How to

### Add a page

1. In `index.html`, add `<section class="page" id="p-<id>">` inside `<main>`, starting with the
   page header used by the other pages: `.hero.sub` with the `.wm` watermark and
   `<h1 tabindex="-1" data-i18n-lines="<key>">`. Put content in `.blk` blocks.
2. In `js/main.js`, add `<id>` to `PAGES`, and a title key to `NAV_LABEL_KEYS` (pages in the nav) or
   `TITLE_KEYS`. A page without a title key gets the home title.
3. For a nav page: add `<a href="#<id>" data-go="<id>" data-i18n="…">` to `<nav class="links">` and to the
   footer list; add `<id>` to `PAGE_SEQUENCE` if it should get, and be the target of, a "next page"
   band.
4. Add the keys to all four tables; run `node tools/check-i18n.mjs`.
5. `page_view` is sent automatically with `page_id=<id>`.

### Add a language

1. Create `js/lang/<code>.js` assigning `TRANSLATIONS.<code> = { … }` with every English key.
2. `js/main.js`: add the code to `LANGS`; check the price format in `initPricing()`; optionally map
   countries to it in `detectCountryLang()`.
3. `index.html`: add `<button type="button" id="lang-<code>" data-lang="<code>">CODE<span>Native name</span></button>`
   to `.lang` (the name shows in the small-screen list), and an
   `og:locale:alternate` tag.
4. `tools/check-i18n.mjs`: add the file to `files` and the code to the checked list.
5. `send-mail.php`: add a `$confirmations` entry and the code to the `in_array($lang, …)` list.
6. `js/404.js`: add the code to its `t` table.

### Add or change a translation key

See [`docs/I18N.md`](docs/I18N.md): same key in all four tables, run the check.

### Add a feature tab (Patients or Doctors)

1. Export the screenshot as `assets/images/screens/<p|d>-<name>.webp` (recipe in
   [`docs/DESIGN.md`](docs/DESIGN.md#imagery)).
2. Add `['<feature>', '<p|d>-<name>']` to `items` of `SHOWCASES.p` or `SHOWCASES.d`.
3. Add `<audience>.<feature>.label`, `.heading` and `.b1` to `.b3` (`b3` optional) to all four tables.
4. `feature_select` is sent automatically with `feature=<feature>`. The pinned block is a fixed
   420vh tall (`showcase.css`), so more tabs means less scroll per tab.

### Add a tracked button

Add `data-track="<snake_case_id>"` to the link or button. One delegated listener sends `cta_click`
with that id and the page. The id is a fixed code: never text, names or anything containing `@` or
long digit runs (`analytics.js` drops those). A new event type (not `cta_click`) needs an entry in
`EVENTS` in `js/analytics.js`, a row in [`docs/ANALYTICS.md`](docs/ANALYTICS.md#event-catalogue),
and `node tests/analytics.test.mjs`.

## Contact form backend

`initContactForm()` validates and posts the form to `send-mail.php` with `fetch` (urlencoded):
exactly `name`, `email`, `message`, `company_url` (honeypot), `_t` (load time in seconds) and
`_lang`. It reads `{ success: true }` from the JSON response and shows `contact.form.sent` or
`contact.form.error`.

`send-mail.php` sends to `contact@shifa.uz` over **raw SMTP via `fsockopen`** (not PHP's `mail()`),
then sends the visitor a confirmation email in their language.

**Why raw SMTP:** the hosting provider (cPanel with Engintron/nginx) has `mail()` disabled at server
level, and it cannot be enabled from cPanel. The server runs a local SMTP server (Exim) on port 25,
so the script connects to `localhost:25` and speaks SMTP itself.

**How it works:**

1. Opens a TCP socket to `localhost:25` (falls back to 587).
2. SMTP handshake: `EHLO` → `MAIL FROM` → `RCPT TO` → `DATA`.
3. Sends headers and body, then `QUIT`.
4. `smtp_read()` handles multi-line SMTP responses (a `-` after the code means more lines follow).

**Critical constraints:**

- Do NOT replace it with `mail()`: it causes a 500 error (fatal crash, no output).
- Do NOT use `require_once 'Mail.php'` (PEAR): it also crashes on this server.
- The `fsockopen` approach is the only working method on this host.
- If you move to a new host, test `mail()` there first; if it works, it is simpler.

## Security (DO NOT remove or weaken)

These protections are critical. Do not remove, bypass or weaken them without the owner's approval.

- **`.htaccess`**: blocks dot files and dot directories except `.well-known/` (403), sets HSTS,
  `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` and the CSP.
  Do not delete or simplify it.
- **CSP** (`Content-Security-Policy` in `.htaccess`): `default-src 'self'`; scripts from `'self'`,
  Umami (`cloud.umami.is`) and the Firebase/GA hosts (`www.gstatic.com/firebasejs/`,
  `www.googletagmanager.com`); styles from `'self'` and `'unsafe-inline'` (inline `style`
  attributes in `index.html` and `main.js`); fonts from `'self'` only; images from `'self'` and the
  GA pixel hosts; `connect-src` for Umami (`cloud.umami.is`, `api-gateway.umami.dev`,
  `gateway.umami.is`, where the current script posts events), `api.country.is` and the Firebase/GA
  endpoints; `form-action 'self'`;
  `frame-ancestors 'self'`. Each Firebase/GA source is explained in
  [`docs/ANALYTICS.md`](docs/ANALYTICS.md#content-security-policy). When you add an external
  resource, allow exactly that host (and path, if possible). Never add `'unsafe-eval'`,
  `'unsafe-inline'` for scripts, or a wildcard `*`.
- **Rate limiting** (`send-mail.php`): file-based in `.rate_limits/`, 5 requests per IP per hour,
  counting all attempts, not just successful ones. Do not raise the limit above 10 without approval.
- **Honeypot and timing check:** silent bot rejection. Keep the hidden `company_url` field (class
  `.hp`) and the `_t` timestamp; submissions under 3 seconds are dropped.
- **Origin / Referer check:** do not remove. New allowed origins (for example a staging domain) go
  into `$allowed_origins` only.
- **Input validation on three layers**, kept in sync: `maxlength` in `index.html`, `FORM_LIMITS` and
  `EMAIL_PATTERN` in `main.js`, the checks in `send-mail.php`. Limits: name 100, email 254,
  message 5000. Change all three together.
- **Field allowlist:** the PHP rejects any POST field not in `$allowed_fields`. A new form field goes
  there too.
- **Header injection:** newlines and tabs are stripped from name and email; payloads over 10 KB are
  rejected before parsing.
- **Confirmation emails:** localized via `_lang`; a new language needs a `$confirmations` entry.
- **Consent rules** (see [`docs/ANALYTICS.md`](docs/ANALYTICS.md)):
  - nothing is sent to Google before the visitor chooses "Allow analytics";
  - both consent buttons have equal visual weight (both plain `.btn`); never pre-select or highlight
    "allow";
  - "Cookie settings" in the footer must always reopen the sheet;
  - declining never clears language, theme or other site storage; `setConsent(false)` removes only
    what analytics wrote;
  - Do Not Track and Global Privacy Control count as a decline; a stored legacy `accepted` is not
    consent;
  - only events and parameters in `EVENTS` are sent, with fixed codes as values; never names,
    emails, messages or other free text;
  - if what is collected changes, the Privacy Policy text (`privacy.*`) changes in the same change.
- **Translation strings are trusted HTML.** Never route user input, URL parameters or server data
  into them or into `innerHTML`.
- **SRI:** not present. Umami's script is unversioned; the Firebase SDK is loaded with `import()`, which takes no
  integrity attribute, so it is pinned to `13.2.0` and the CSP allows only `/firebasejs/`. The CSP is
  the mitigation. Regenerate any hash you add whenever a CDN version changes.
- **Firebase config** (`js/firebase-config.js`) holds public identifiers, not secrets; the API key
  must stay restricted to the shifa.uz referrers.

## Deployment

`.github/workflows/deploy.yml` FTP-deploys the repository to cPanel on every push to `main`
(`SamKirkland/FTP-Deploy-Action`). Secrets: `FTP_HOST`, `FTP_USERNAME`, `FTP_PASSWORD`,
`FTP_SERVER_DIR`. Excluded from upload: `**/.git*` (covers `.github/` and `.gitignore`),
`CLAUDE.md`, `README.md`, `shifa_v7.html`, `docs/**`, `tests/**`, `tools/**`, `.rate_limits/**`,
`.claude/**`.
After a deploy, run the smoke test in [`docs/LAUNCH-CHECKLIST.md`](docs/LAUNCH-CHECKLIST.md#smoke-test-after-deploy).

## Git workflow

- **Never commit directly to `main`.** When the user is on `main` and wants to push changes, create a
  branch first:
  ```bash
  git checkout -b <type>/<short-description>
  ```
  Branch types: `feat/`, `fix/`, `style/`, `refactor/`, `docs/`, `chore/`, followed by a kebab-case
  description (for example `feat/add-faq-page`, `fix/consent-focus`, `style/mobile-nav-spacing`).
- **Commit message format:**
  ```
  <type>(<scope>): <short summary>
  ```
  - `type`: feat, fix, style, refactor, docs, chore, perf, a11y
  - `scope`: optional, the area affected (nav, hero, i18n, pricing, contact, analytics, css, deploy)
  - `summary`: imperative mood, lowercase, no period, at most 72 characters
  - Examples: `feat(i18n): add turkish language support`, `fix(router): keep legacy hash on reload`,
    `chore(deploy): update ftp action to v5`.
- **One logical change per commit.** Don't bundle unrelated changes.
- Commit with the repository's configured git identity. No AI or agent attribution in commit
  messages, branch names or pull requests.
- After committing and pushing the branch, offer to create a pull request targeting `main`.

## Known issues / tech debt

Verified in the code, not yet fixed:

- **Uzbek apostrophes:** Manrope has no glyphs for `ʻ` (U+02BB) and `ʼ` (U+02BC), so they render in
  the fallback font.
- **Dead code:** the hover lift on `.quote` and `.ticket`
  never applies because the entrance rule `.js [data-r].in { transform: none }` wins (noted in
  their CSS); `<span class="dl-accent">` in `download.heading` has no styles.
- **Caching:** the live server (nginx in front of Apache) caches CSS and JS for 30 days and images
  for 60, whatever `.htaccess` says. The deploy workflow replaces every `?v=…` in `index.html`,
  `404.html`, `css/site.css` and `js/main.js` with the commit id, so CSS and JS always get new
  URLs. Keep the `?v=` on any new script, stylesheet or `@import`. A changed image needs a new
  file name.
- **404 handling:** the `.htaccess` fallback redirects every unknown non-PHP path to `/index.html`
  (302), so `404.html` is only reached for missing `.php` URLs. `404.html` still uses the old
  palette.
- **`send-mail.php`:** `http://localhost:8000` is an allowed origin, and a hard-coded email address
  skips and resets the rate limit for its sender's IP.
- **No SRI** on external resources (see Security).
- **Inline `style` attributes** in `index.html` (14) and in `main.js` templates, which keep
  `'unsafe-inline'` in `style-src`.
- **Timers** (`setInterval` in the hero phone, chat, twin, cycle) are never cleared; they skip work
  while their page is hidden.
- **Checks are thin:** `tools/check-i18n.mjs` compares key sets only; there are no browser tests.
- **FTP deploy is unencrypted;** SFTP or FTPS would be safer.
- **`sitemap.xml`** lists only the root URL (hash routes cannot be listed separately).

## General

- `shifa_v7.html` is a legacy reference file (about 5 MB, excluded from the deploy). Don't modify or
  serve it.
- No build step: CSS uses native `@import`, JS is plain scripts loaded with `defer`.
- `.gitignore` ignores `*.md` except `README.md`, `CLAUDE.md` and `docs/**/*.md`.
