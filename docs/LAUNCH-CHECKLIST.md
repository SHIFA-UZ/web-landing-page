# Launch checklist

Open items before the redesigned site goes live on shifa.uz, grouped by who has to act, and a smoke
test to run after every deploy. Tick an item only when its "done" condition holds.

## Legal

- [ ] **Lawyer review of the Privacy Policy and the consent banner** (`privacy.*`, `cookie.*` in all
  four tables). The open questions are listed in
  [`ANALYTICS.md`](ANALYTICS.md#legal-items-to-settle-before-launch).
  Done: the lawyer has approved the text in en, de, ru and uz, and the open questions there are
  answered.
- [ ] **Real effective date of the policy.** `privacy.effective` says 1 December 2026 as a
  placeholder. Done: the go-live date is set in all four tables.
- [ ] **Language lookup through `api.country.is` (draft text).** On a first visit without a saved
  language the browser sends the visitor's IP address to `api.country.is` to pick the default
  language. The policy now describes it as section 2.6 (legitimate interest, Art. 6(1)(f) GDPR) and
  lists country.is in sections 4 and 6, in all four languages. Where country.is runs is not
  published, so section 6's "we do not transfer personal data outside the EEA" may not hold for it.
  Done: the lawyer has approved the text (or chosen to ask first or drop the lookup) and settled the
  transfer question.

## Product

- [ ] **Analytics retention setting.** The site's stream is in the same Google Analytics property
  (ID 521221038) as the patient and doctor apps; retention is property-wide (2 or 14 months).
  Done: the owner has chosen the value, it is set in GA4, and the policy wording ("at most 14
  months") still holds or is tightened.
- [ ] **Roadmap dates on the Future page** (`future.s1.w`…`future.s5.w`, Q1 2027 … beyond 2028,
  from an internal roadmap). Done: the owner has decided to keep them public, or the keys are
  replaced with undated wording in all four tables.
- [ ] **AI claims on the Patients page.** The showcase tabs `chat` and `aireports` promise
  "symptom checking" and "assistance in diagnosing certain symptoms" without the `ai.disclaimer`
  shown on Home. Done: the wording is approved, and the disclaimer is shown there or the claims are
  softened.
- Dropped by design, no action: the old site's "Every device" section and the embedded map (offices
  now link to Google Maps).

## Engineering

- [ ] **Switch off Enhanced measurement in the Analytics stream** (required). Some enhanced
  measurement events read the raw URL themselves (page views on history changes, site search), and
  the history page views also duplicate the manual `page_view`. GA4 → Admin → Data collection and
  modification → Data streams → the site's web stream → Enhanced measurement → off (details in
  [`ANALYTICS.md`](ANALYTICS.md#urls-sent-to-google)). Done: the switch is off and DebugView shows
  only the events in the catalogue.
- [ ] **Restrict the Firebase API key** (`js/firebase-config.js`) to the referrers
  `https://shifa.uz/*` and `https://www.shifa.uz/*` in Google Cloud console → APIs & Services →
  Credentials. Done: a request from another origin is rejected and the site still reports to
  DebugView.
- [ ] **Social preview image.** `og:image` and `twitter:image` in `index.html` point to the
  430 × 430 logo (`assets/images/logo.png`), marked with a TODO. Done: a 1200 × 630 image is in
  `assets/images/`, both tags and `og:image:width` / `og:image:height` point to it, and a share
  preview (for example in a messenger) shows it.
- [ ] **Real contact form submission on the server.** Done: a message sent from shifa.uz arrives at
  contact@shifa.uz and the sender gets the confirmation email in the page language.
- [ ] **Safari, iOS and Firefox.** Done: every page checked in each. Expected fallbacks, from the
  code:
  - no `document.startViewTransition`: pages swap instantly, no circle or sinking page, the nav
    pill jumps; the booking demo row appears without the pop;
  - no `animation-timeline` (`@supports (animation-timeline: view())`): no scroll progress bar,
    sheets do not settle on scroll, the home hero does not fade or drift on scroll;
  - no `@property`: the cycle ring jumps between steps instead of filling;
  - the pinned showcase uses `position: sticky` and a scroll listener, so it should work everywhere
    (window at least 1101 × 700);
  - everything else (entrances, tabs, demos, forms) must look and work the same.
- [ ] **`send-mail.php` leftovers** (pre-existing): `$allowed_origins` contains
  `http://localhost:8000`, and a hard-coded address skips the rate limit and resets it for that IP
  (`$rate_exempt`). Done: the owner has decided, and both are removed or kept on purpose.
- [ ] **Subresource Integrity.** Missing for the Umami script, which is unversioned. Done: a decision
  is recorded (accept the gap or pin Umami), and `CLAUDE.md` is updated.

## Content

- [ ] **Native Uzbek proofreading** of `js/lang/uz.js`, including the apostrophe characters listed in
  [`I18N.md`](I18N.md#per-language-notes). Done: a native speaker has read every value and the
  corrections are in.
- [ ] **Long-standing wording issues** from the old live tables (details in
  [`I18N.md`](I18N.md#keys-that-need-a-native-review)). Done: each is fixed or kept on purpose.
  - German: "Pflege" for "care"; mixed *du* / *Sie*.
  - Russian and Uzbek `infra.body`: "kept under control".
  - English `infra.card1.heading` "End-to-End Encryption" and `infra.card2.heading` "GDPR
    Compliant" say more than the body text.
  - Several Uzbek misspellings.
- [ ] **Copy rules** ([`DESIGN.md`](DESIGN.md#copy-and-voice)). Done: these are fixed or accepted:
  `contact.form.heading` "Let’s Chat!" (exclamation mark); English buttons not in Title Case:
  `cookie.accept` "Allow analytics", `cookie.settings` "Cookie settings", `deletion.card.cta`
  "Write an email" (the `cookie.*` text is under legal review, change it together with that).

## Smoke test after deploy

Use a private window (empty storage) and open DevTools (Console, Network, Application).

1. **Routes.** Open each and check the page and the tab title:
   `https://shifa.uz/#home`, `#patients`, `#doctors`, `#future`, `#pricing`, `#about`, `#privacy`,
   `#delete-account`.
   - Legacy hashes: `#product` shows Home, `#features` shows Patients, `#contact` shows About
     scrolled to the contact form, `#download` shows Home scrolled to the download card.
   - `https://shifa.uz/delete-account.html` ends on `/#delete-account`.
   - `#nothing` and `#constructor` are replaced with `#home`.
   - "Download" in the nav pushes `#download`, "Get Started" on Pricing pushes `#contact`; reload,
     Back and Forward return to that block.
   - Click through the nav and the "next page" bands; Back and Forward walk the history; Cmd/Ctrl+click
     opens a new tab.
2. **Language.** Switch EN, DE, UZ, RU: all text changes, `js/lang/<code>.js` loads once per
   language, the choice survives a reload. `?lang=ru#pricing` shows Russian without saving it and
   prices in сум.
3. **Theme.** Toggle: colours change and survive a reload. `?theme=dark` and `?theme=light` force a
   theme without saving it.
4. **Consent.**
   - First visit: the sheet appears after about half a second. Before any choice, Network shows no
     requests to `www.gstatic.com/firebasejs`, `www.googletagmanager.com` or `google-analytics.com`.
     Umami (`cloud.umami.is`, events to `gateway.umami.is`) loads regardless. No request goes to
     `fonts.googleapis.com` or `fonts.gstatic.com`; Manrope comes from `/assets/fonts/`.
   - Decline: the sheet closes, `localStorage['shifa-cookies']` is `denied`, still no Google requests,
     no `_ga` cookies.
   - Footer "Cookie settings" → Allow analytics: `firebase-app.js`, `firebase-analytics.js` (13.2.0),
     `gtag/js`, `webConfig`, `installations` and `g/collect` requests with `gcs=G101` appear;
     `_ga` cookies are set. Open the site with a query string (`/?x=test#home`) before allowing:
     the `g/collect` requests carry `dl=https://shifa.uz/#home` without `?x=test`.
   - "Cookie settings" → Decline: `_ga` cookies are gone and no further `g/collect` requests.
   - With `?debug_analytics=1` the console logs `[analytics]` lines and events appear in Firebase
     DebugView.
   - No CSP violations in the console at any step.
5. **Contact form** (About page). Wait at least 3 seconds after loading (faster submissions are
   silently dropped), send a real message: the button shows "Sent ✓", the email arrives, the
   confirmation arrives. An empty form shows the error message and marks the fields.
6. **Not found.** `https://shifa.uz/nothing.php` shows `404.html`. Any other unknown path (for example
   `/nothing`) is redirected to Home by the `.htaccess` fallback; this is expected.
7. **Motion and layout.** On a desktop window of at least 1101 × 700, scrolling through the Patients
   and Doctors showcases switches tabs. With the OS "reduce motion" setting on, nothing animates and
   all content is visible. At phone width there is no horizontal scrolling.
