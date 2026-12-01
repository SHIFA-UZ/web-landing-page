# Design

The design decisions behind shifa.uz and the rules to keep when you extend it. Token values live in
`css/base/tokens.css`; this file explains their roles. How the CSS is organised is in
[`ARCHITECTURE.md`](ARCHITECTURE.md#css-structure).

## Decisions (approved by the owner)

1. Brand colours only: canvas grey, white, one teal (`#00BBB0`) and charcoal ink. White labels on
   teal, as in the apps, with an accepted contrast gap (see [Accepted gap](#accepted-gap-white-on-teal)).
2. Real app screenshots at native resolution inside a CSS phone frame.
3. Real founder photos, unfiltered.
4. Separate pages instead of one long page, with an animated hand-over: the old page sinks back, the
   new page opens as a circle from the click point, the nav pill slides.
5. A Future page presenting the roadmap product Shifa Twin.
6. Light and dark themes. The apps' design system is light-only; the dark palette exists only on
   this site.
7. Four languages: en, de, ru, uz.
8. A scroll-pinned feature showcase on Patients and Doctors (desktop, tall enough windows).
9. A "next page" band at the bottom of each main page.
10. Offices as cards with a "Get Directions" button to Google Maps; no embedded map.

## Palette and tokens

Never write a colour in a component file; add or reuse a token.

| Token | Light | Dark | Role |
|---|---|---|---|
| `--teal` | `#00bbb0` | same | brand: hero stage, `.dl`, `.next`, buttons, active pills, icons, focus of inputs |
| `--teal-70` | `#007a72` | same | button hover; teal label on white buttons |
| `--on-teal` | `#fff` | same | text and icons on teal |
| `--teal-text` | `#007a72` | `#4fd8cf` | teal used as text on `--surface` / `--tint`; focus outline |
| `--canvas` | `#f2f3f2` | `#101212` | page background; inner panels inside sheets (`.ui`, `.quote`, `form`, `.role`) |
| `--surface` | `#fff` | `#1b1d1d` | sheets, cards, inputs, chips |
| `--ink` | `#272727` | `#f2f3f2` | body text, headings |
| `--ink2` | `#494d4c` | `#b4bfbd` | secondary text (`.soft`) |
| `--line` | `#e8e8e8` | `#313636` | borders, inactive ring track |
| `--tint` | `#e5f8f7` | `#0f302d` | selected states, `.tag` background, icon circles |
| `--glass`, `--glass-rim` | white 92 %, white | `#1b1d1d` 93 %, white 12 % | floating nav pill |
| `--well` | black 7 % | white 8 % | language switch and theme button background |
| `--bub` | black 5 % | white 8 % | user chat bubble |
| `--teal-25`, `--white-25`, `--white-15` | translucent | same | assistant bubble, disc behind the home phone, ghost hover on teal |
| `--error` | `#c42828` | `#ff7a73` | form error message, invalid field border, failed submit button (its text is `--surface`: white in light, dark in dark) |
| `--paper`, `--paper-ink`, `--paper-ink2`, `--paper-muted`, `--paper-canvas`, `--paper-tint` | light values | same | panels that stay light in both themes: white buttons on teal, QR, phone screen, twin panel and teaser |
| `--prop-label`, `--prop-status` | light teal tints | same | text on the dark proposal card |
| `--metal-*`, `--bezel`, `--island`, `--status-ink` | | same | phone frame only |

Shadows: `--sh-card` (sheets, cards), `--sh-float` (phone, consent sheet, new page during a
transition), `--sh-nav` (nav pill), `--sh-dot` (twin hotspots). Dark mode darkens `--sh-card` and
`--sh-float`.

When you add a theme colour, add it to the light block and to **both** dark blocks in `tokens.css`.

## Type

One family: Manrope (variable, weights 400–800), self-hosted from `assets/fonts/` (`css/base/fonts.css`, licence in `assets/fonts/OFL.txt`), fallback `system-ui`. Manrope has no glyphs for the Uzbek `ʻ` / `ʼ` (U+02BB, U+02BC), so those two characters render in the fallback font. Body is weight 500,
`--t-body` (17 px), line height 1.55. Headings are weight 800 with negative tracking and
`text-wrap: balance`; German headings get `hyphens: auto`.

| Token | Size | Used for |
|---|---|---|
| `--t-display` | `clamp(2rem, 8.4vw, 4.1rem)` | page `h1` |
| `--t-h2` | `clamp(1.5rem, 4.2vw, 3.25rem)` | section `h2`, plan names |
| `--t-h3` | `clamp(1.35rem, 2.2vw, 1.9rem)` | `h3`, legal `h2` |
| `--t-lede` | `clamp(1.15rem, 1.6vw, 1.4rem)` | `.lede`, quotes, addresses |
| `--t-next`, `--t-marquee`, `--t-price`, `--t-mail` | fluid | next band, clinic band, prices, mail card address |
| `--t-2xl` … `--t-2xs` | 1.5rem … 0.8125rem | fixed UI sizes (KPIs, buttons, tags, chips) |

Numbers that change or line up (slots, times, KPIs, prices) use `font-variant-numeric: tabular-nums`.

## Spacing, layout, radii

- `.wrap`: max width 1280 px, side padding 20 px (40 px from 900 px), respecting safe-area insets.
- `--gap` (`clamp(64px, 11vh, 136px)`) separates page blocks (`.blk`); `.blk.alt` adds the same below.
- Sheet padding `clamp(22px, 4vw, 56px)`.
- Breakpoints in use: 900 px and 1000 px (multi-column layouts), 1100 px (nav wraps to two rows),
  560 / 520 / 480 / 420 px (small phones), 1101 × 700 px (pinned showcase).
- Radii: `--r` 24 px (sheets, cards), `--r-stage` `clamp(32px, 6vw, 88px)` (hero bottom, next band
  top), `--r-pill` (buttons, tags), `--r-lg` 16, `--r-md` 14, `--r-sm` 10, `--r-xs` 4 px.

## Components

| Component | Class | Use it for |
|---|---|---|
| Primary button | `.btn` | the main action; teal with a white label |
| Secondary button | `.btn.ghost` | the second action next to a primary one |
| White button | `.btn.white` | any button on teal (`.dl`, `.mailcard`); every `.btn` inside `.hero` and `.ticket.pro` is white automatically |
| Text button | `.linkish` | a button that reads as a footer link ("Cookie settings") |
| Inline link | `.link` | a standalone teal text link with an arrow (LinkedIn) |
| Tag | `.tag` | short status or label ("Shifa AI", roadmap dates, skills) |
| Pill | `.pill` | the badge on a plan name |
| Page header | `.hero` (home), `.hero.sub` (other pages) | the teal stage at the top of every page, with the `.wm` watermark |
| Block and sheet | `.blk` > `.wrap` > `.sheet` | one section of a page; `.blk.alt` adds space below; `.sheet.two` is a two-column sheet (`.two.top` aligns to the top) |
| Section heading | `.head` | centred `h2` + `.lede.soft` above a sheet's content |
| Phone | `.phone` (`.is-doc` for doctor screens) | an app screenshot; built by `main.js`, never as a plain `<img>` |
| Notification chip | `.chip` (`.c1`–`.c3`) | floating app notifications around the home phone |
| Download card | `.dl` | teal call to action at the end of a page (stores, QR, or a single button) |
| Facts | `.facts` | three icon + heading + text items |
| Icon list | `.ns` | short statements with a round icon |
| Quote | `.quote` in `.quotes` | testimonials |
| Showcase | `.show` (`.flip` mirrors it) | tabbed feature tour with a phone |
| Cycle | `.cycle` | a numbered loop of steps |
| Roadmap | `.path` | dated cards in sequence |
| Ticket | `.ticket` (`.pro` for the highlighted plan) | pricing plans |
| Team | `.team` | founder photos with bios |
| Office card | `.office` | an address with a directions button |
| Role card | `.role` | an open job |
| Form | `form`, `label`, `input`, `textarea` | the contact form (styled by element) |
| Long text | `.ldoc` (with `.legal-grid` and `.toc`) | legal pages |
| Mail card | `.mailcard` | a teal card with an email address and a mailto button |
| Next band | `.next` | added by `main.js`; do not write it by hand |
| Consent sheet | `.consent` | the analytics consent; one per page |

Icons are inline SVG symbols defined once at the top of `index.html` (`#arrow`, `#arrow-ur`,
`#check`, `#cal`, `#file`, `#msg`, `#lock`, `#shield`, `#pulse`, `#user`, `#home`, `#box`, `#sun`,
`#moon`, `#s-mark`), used with `<svg><use href="#id"/></svg>`. Stroke 2 px, round caps, `currentColor`.
`#arrow` means "go to another page or section", `#arrow-ur` means "leaves the site".

## Motion

What animates:

- Page hand-over (view transition), hero entrance on every page visit, block entrances when they
  scroll into view, scroll-linked hero and progress bar, state changes inside widgets.
- Only `transform`, `opacity`, `filter`, `clip-path`, colours and `scale`/`translate`/`rotate`.
  Two exceptions: the cycle's step text expands with `grid-template-rows`, and the ring fill
  animates the registered property `--p`.

Easings: `--ease-out` `cubic-bezier(.23, 1, .32, 1)` for things arriving or responding;
`--ease-in-out` `cubic-bezier(.77, 0, .175, 1)` for the page hand-over, the nav pill and the ring;
plain `ease` for colour and opacity fades; `linear` for scroll-linked and looping motion.

| Motion | Duration |
|---|---|
| Button press (`scale(.97)`), slot press | 140–160 ms |
| Hover colour changes | 180–200 ms |
| Showcase copy swap | 180 ms fade, 220 ms move |
| View-transition groups | 420 ms |
| Nav pill slide | 520 ms |
| Old page sinks back | 760 ms |
| New page circle / rise | 820 / 900 ms |
| Block entrance | 700 ms fade, 900 ms move, 80 ms stagger |
| Hero lines / lede / phone | 900 / 800 / 1100 ms |
| Phone screen cross-fade | 500 ms |
| Autoplay intervals | hero phone 3.2 s, twin 2.4 s, cycle 3.6 s, showcase 5 s, chat 9 s |
| Loops | chips 9 s, marquee 40 s, ring icon 9 s |

Rules:

- Everything must work and read correctly with motion off. With `prefers-reduced-motion: reduce`
  nothing moves (CSS and `reduceMotion` in `main.js`); new motion must honour both.
- Motion never carries information on its own: autoplaying widgets show the same content to someone
  who does not wait for it, and the visitor can pick a step or tab directly.
- Autoplay yields to the visitor: the showcase stops after a pick, the cycle holds a picked step for
  12 s, timers skip work while their page is hidden.
- Autoplay never moves the page: a widget whose states differ in height keeps the height of its
  tallest state (the chat and the cycle through `reserveTallest()` in `main.js`, the showcase copy
  by stacking every tab's copy in one grid cell). Late images fade in rather than pop in.
- Nothing on the page may cost GPU work every frame without a visible effect (for example a
  `backdrop-filter` inside an element with a `view-transition-name`, which makes it a backdrop root
  and leaves the filter nothing to blur).
- Do not animate layout properties (`width`, `height`, `top`, `margin`) or add new scroll listeners
  for effects that a scroll timeline can do.
- Do not animate the legal pages' text, form fields, error messages or the consent choice buttons.
- Hover effects only under `@media (hover: hover) and (pointer: fine)`.

## Imagery

- **Screenshots** come from the app repositories' screenshot folders:
  patient app `apps-flutter-patient/composeApp/screenshots`, doctor app
  `web-kmp-doctor-app/composeApp/screenshots`. They are WebP at native width: 786 px for the patient
  app, 804 px for the doctor app (cropped to 804 × 1743). Files: `assets/images/screens/p-*.webp`
  and `d-*.webp`.
- To replace a screen, export the new PNG to WebP with the same file name. No code change is needed.
  To add a screen, see [`CLAUDE.md`](../CLAUDE.md#add-a-feature-tab-patients-or-doctors).
- Screens are always shown inside `.phone`; `phone.css` draws the frame, island, a `9:41` status
  bar with signal, Wi-Fi and battery icons, and a home bar, and places the screenshot between the two
  bars (`object-fit: cover`, top-aligned). Screenshots should start under the app's own status bar
  area and be 786 x 1704 (patient app) or 804 x 1743 (doctor app): that fills the frame without
  cropping. A taller capture loses its bottom, as `p-book.webp` (786 x 2000) does.
- **Founder photos** (`assets/images/team/*.webp`) are real photos, shown unfiltered, cropped 4:5
  by CSS. No filters, overlays or duotones.
- The twin figure (`assets/images/twin.webp`) is an illustration; it is labelled as such
  (`a11y.twin`) and the panel carries "Example with invented data" (`future.sample`).
- Clinic logos (`assets/images/clinics/*.webp`) are 200 × 200, shown round.

## Copy and voice

- Plain and calm. Say what the product does; no hype.
- No emoji, no exclamation marks.
- English buttons in Title Case ("Get Directions", "See Features").
- Wherever Shifa AI is shown answering or advising, show the disclaimer `ai.disclaimer`: Shifa AI
  gives general information only and does not replace professional medical advice, diagnosis or
  treatment. The Home chat has it (`.fine` under `#chat`); the Patients showcase tabs `chat` and
  `aireports` do not yet.
- Invented demo data is marked as such (`future.sample`).
- Roadmap content says it is a plan and dates can change (`future.note`).

Strings that break these rules today are listed in [`LAUNCH-CHECKLIST.md`](LAUNCH-CHECKLIST.md#content).

## Accessibility

What the code does, and what new work must keep:

- Skip link (`.skip`) to the current page heading; focus moves to the page heading after every
  navigation; `document.title` changes per page; `aria-current="page"` on the active nav link.
- `<html lang>` follows the language; translated `aria-label` and `alt` through `data-i18n-aria`
  and `data-i18n-alt`.
- Toggle buttons use `aria-pressed` (language, visit type, slots); tabs follow the ARIA tabs pattern
  with arrow keys; live updates use `role="status"` (proposal status, form message).
- Only the visible screenshot in a phone is exposed to screen readers; decorative SVG and the
  clinic band track are `aria-hidden`; the band has one `aria-label` listing the clinics.
- Form fields have labels; invalid fields get `aria-invalid` and focus moves to the first one.
- Visible focus: 3 px `--teal-text` outline on `:focus-visible`.
- Reduced motion is honoured everywhere (see [Motion](#motion)).
- Body text contrast is above 4.5:1 in both themes (for example `--ink2` on `--surface` 8.6:1 light,
  9.0:1 dark). Error text: `--error` 5.1:1 on the light canvas, 7.4:1 / 6.7:1 on the dark canvas
  and surface.

## Accepted gap: white on teal

White (`--on-teal`) on `--teal` is 2.4:1, below the WCAG AA 4.5:1 for normal text. The brand uses
it in the apps and the owner accepted it for the site: buttons, active pills, the hero stage, `.dl`,
`.next`, `.mailcard`. Keep text on teal large or bold, and do not use teal behind long body text.
Where a white panel sits on teal, the label is `--teal-70` (5.2:1). Teal text on light surfaces
uses `--teal-text`, never `--teal`.
