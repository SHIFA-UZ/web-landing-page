# SHIFA website

The marketing site at [shifa.uz](https://shifa.uz) for Shifa, a healthcare platform in Uzbekistan
with a patient app and a doctor app. Pages: Home, Patients, Doctors, Future (the Shifa Twin roadmap),
Pricing, About (team, offices, careers, contact form), Privacy and Delete account. Four languages
(en, de, ru, uz), light and dark themes.

Vanilla HTML, CSS and JavaScript. No framework, no build step, no package manager. The only server
code is `send-mail.php` (contact form).

## Files

```
index.html               every page, as <section class="page" id="p-<id>">
404.html                 standalone not-found page
delete-account.html      short link to /#delete-account (Google Play "Delete account URL")
send-mail.php            contact form endpoint (raw SMTP to the local Exim)
.htaccess                security headers, CSP, fallback to index.html, caching
css/site.css             entry stylesheet; imports the files below in order
css/base/                fonts.css (self-hosted Manrope), tokens.css (colours, type, radii, motion),
                         base.css (reset, layout, buttons)
css/components/          one file per component (nav, hero, phone, showcase, tickets, consent, ...)
css/motion.css           entrances, view transitions, scroll-driven effects, reduced motion
js/theme-init.js         applies the saved theme before first paint
js/main.js               router, i18n, all widgets, consent sheet
js/analytics.js          consent-gated Google Analytics for Firebase (window.ShifaAnalytics)
js/firebase-config.js    Firebase web config (public identifiers)
js/translations.js       English strings (TRANSLATIONS.en)
js/lang/{de,ru,uz}.js    other languages, loaded on demand
assets/images/           screens/ (app screenshots), team/, clinics/, twin.webp, logo, QR
assets/fonts/            Manrope WOFF2 subsets (latin, latin-ext, cyrillic, cyrillic-ext), OFL.txt
tools/check-i18n.mjs     checks that all translation tables have the same keys
tests/analytics.test.mjs tests for js/analytics.js
docs/                    developer documentation (below)
shifa_v7.html            legacy reference, not deployed
```

## Run locally

```bash
python3 -m http.server 8000
```

Open <http://localhost:8000>. The contact form needs PHP and the server's mail setup, so it shows
its error message locally. QA parameters: `?lang=en|de|ru|uz`, `?theme=light|dark`,
`?debug_analytics=1` (for example `http://localhost:8000/?lang=de&theme=dark#pricing`).

## Check

```bash
node tools/check-i18n.mjs
node tests/analytics.test.mjs
```

Then check the change in a browser: both themes, more than one language, a phone-width window, and
with reduced motion on.

## Deploy

Every push to `main` runs `.github/workflows/deploy.yml`, which uploads the repository to cPanel over
FTP (secrets `FTP_HOST`, `FTP_USERNAME`, `FTP_PASSWORD`, `FTP_SERVER_DIR`). `docs/`, `tests/`,
`tools/`, `.claude/`, the Markdown files and `shifa_v7.html` are not uploaded. Changes reach `main` through pull
requests. After a deploy, run the smoke test in
[`docs/LAUNCH-CHECKLIST.md`](docs/LAUNCH-CHECKLIST.md#smoke-test-after-deploy).

## Documentation

| Document | For |
|---|---|
| [`CLAUDE.md`](CLAUDE.md) | conventions, how-tos, security rules, git workflow, known issues |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | how routing, i18n, CSS, motion and the widgets work |
| [`docs/DESIGN.md`](docs/DESIGN.md) | design decisions, tokens, components, motion and copy rules |
| [`docs/I18N.md`](docs/I18N.md) | editing translations |
| [`docs/ANALYTICS.md`](docs/ANALYTICS.md) | consent, Firebase Analytics, events, legal status |
| [`docs/LAUNCH-CHECKLIST.md`](docs/LAUNCH-CHECKLIST.md) | open items before launch, post-deploy smoke test |

## License

All rights reserved. Private repository.
