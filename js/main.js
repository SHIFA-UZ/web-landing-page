/*
 * Shifa marketing site: all page behaviour. Vanilla JS, no build step, no modules.
 *
 * Load order (index.html, all `defer`): firebase-config.js, analytics.js (optional; exposes
 * window.ShifaAnalytics), translations.js (English, the global TRANSLATIONS), main.js.
 * German, Russian and Uzbek (js/lang/<code>.js) are injected on demand by loadLang().
 * js/theme-init.js runs before paint and applies the saved theme (and ?theme=).
 *
 * Layout of this file:
 *   1. Helpers ........ $, $$, store, emit/on, track(), small HTML builders
 *   2. i18n ........... t(), loadLang(), setLanguage(), applyLang(), initLanguage()
 *   3. Features ....... one init*() per widget. Each returns early when its markup is missing
 *                       and reacts to the events below instead of being called by others.
 *   4. Consent + analytics ... initConsent(), initTracking()
 *   5. Router ......... initRouter(): hash routes, legacy hashes, history, focus, title
 *   6. Entry point .... main() on DOMContentLoaded
 *
 * Events, dispatched on document:
 *   shifa:langchange  { lang }            after a language has been rendered
 *   shifa:pagechange  { page, previous }  after a page is shown (previous is null on load)
 *
 * QA hooks: ?lang=en|de|ru|uz and ?theme=light|dark (not saved).
 */
(() => {
  'use strict';

  /* ======================= 1. Helpers ======================= */

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const root = document.documentElement;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const query = new URLSearchParams(location.search);

  // localStorage can throw (private mode, blocked storage): never let that break the page.
  const store = {
    get: key => { try { return localStorage.getItem(key); } catch (_) { return null; } },
    set: (key, value) => { try { localStorage.setItem(key, value); } catch (_) {} },
  };

  const emit = (name, detail) => document.dispatchEvent(new CustomEvent(name, { detail }));
  const on = (name, fn) => document.addEventListener(name, fn);

  // For widgets whose autoplay changes their height: el keeps (min-height) the height of its tallest
  // state, so the page below never moves. The states are measured on a hidden copy next to el:
  // apply(copy, k) puts the copy into state k (0 to count - 1); the live element is not touched.
  // Measured again after a language change, a width change or a web font load (at once when el is
  // visible, else when its page opens), not on every page visit; never with reduced motion (no
  // autoplay then).
  function reserveTallest(el, count, apply) {
    let stale = true;
    const measure = () => {
      if (reduceMotion || !stale || !el.offsetParent) return;
      stale = false;
      const probe = el.cloneNode(true);
      [probe, ...$$('[id]', probe)].forEach(x => x.removeAttribute('id'));
      probe.setAttribute('aria-hidden', 'true');
      probe.style.cssText = `position:absolute;visibility:hidden;min-height:0;width:${el.offsetWidth}px`;
      el.after(probe);
      let tallest = 0;
      for (let k = 0; k < count; k++) { apply(probe, k); tallest = Math.max(tallest, probe.offsetHeight); }
      probe.remove();
      el.style.minHeight = tallest + 'px';
    };
    const invalidate = () => { stale = true; measure(); };
    let width = innerWidth;
    addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; invalidate(); } });
    document.fonts?.addEventListener?.('loadingdone', invalidate);
    on('shifa:langchange', invalidate);
    on('shifa:pagechange', measure);
  }

  // Analytics is optional (blocked, not deployed yet, or broken): every call is guarded.
  // Only ids and enums go in here, never names, emails or other free text.
  function track(name, params = {}) {
    try { window.ShifaAnalytics?.track?.(name, params); } catch (_) {}
  }

  const CHECK_ICON = '<svg width="20" height="20"><use href="#check"/></svg>';

  // App screenshot inside a phone frame. Only the visible one is exposed to screen readers.
  // Lazy unless `eager`: initPageImages() loads them when their page opens.
  const screenImg = (name, visible, altKey, eager = false) =>
    `<img src="assets/images/screens/${name}.webp" class="${visible ? 'on' : ''}" alt=""` +
    `${altKey ? ` data-i18n-alt="${altKey}"` : ''}${visible ? '' : ' aria-hidden="true"'}${eager ? '' : ' loading="lazy"'} decoding="async">`;

  // Marks phone screenshots as loaded (.ld): phone.css keeps a screen hidden until then, so one that
  // arrives late fades in instead of popping in. Capture phase: load events do not bubble.
  document.addEventListener('load', e => { if (e.target.matches?.('.phone img')) e.target.classList.add('ld'); }, true);

  function showOnly(imgs, index) {
    imgs.forEach((img, i) => {
      img.classList.toggle('on', i === index);
      img.toggleAttribute('aria-hidden', i !== index);
    });
  }

  /* ======================= 2. i18n ======================= */

  const LANGS = ['en', 'de', 'ru', 'uz'];
  const I18N = typeof TRANSLATIONS === 'object' ? TRANSLATIONS : { en: {} };
  let lang = 'en';

  // Current language, then English, then the key itself.
  const t = key => I18N[lang]?.[key] ?? I18N.en[key] ?? key;
  const has = key => key in (I18N[lang] || {}) || key in I18N.en;
  const flat = key => t(key).replace(/<br\s*\/?>/g, ' ');
  const flatEnglish = key => (I18N.en[key] ?? key).replace(/<br\s*\/?>/g, ' ');
  const lines = key => t(key).split(/<br\s*\/?>/);

  // Puts a translated string into an element and keeps it translated on later language changes
  // (applyLang re-renders every [data-i18n]). Pass no key to clear it.
  function setText(el, key) {
    if (key) { el.dataset.i18n = key; el.innerHTML = t(key); }
    else { delete el.dataset.i18n; el.textContent = ''; }
  }

  // Injects js/lang/<code>.js once. Resolves true when the table is there, false on failure
  // or after 5 s, so the caller can fall back to English.
  const pendingLangs = {};
  function loadLang(code) {
    if (I18N[code]) return Promise.resolve(true);
    if (!LANGS.includes(code)) return Promise.resolve(false);
    pendingLangs[code] ||= new Promise(resolve => {
      const script = document.createElement('script');
      const done = ok => { clearTimeout(timer); if (!ok) delete pendingLangs[code]; resolve(ok); };
      const timer = setTimeout(() => done(false), 5000);
      script.src = `js/lang/${code}.js?v=2`; // same ?v= as the script tags in index.html
      script.onload = () => done(Boolean(I18N[code]));
      script.onerror = () => { script.remove(); done(false); };
      document.head.append(script);
    });
    return pendingLangs[code];
  }

  function applyLang(code) {
    lang = code;
    root.lang = code;
    $$('[data-i18n]').forEach(el => {
      const part = el.dataset.part;
      el.innerHTML = part === undefined ? t(el.dataset.i18n) : (lines(el.dataset.i18n)[+part] ?? '');
    });
    // Headings animate line by line, so each <br>-separated line gets its own span.
    $$('[data-i18n-lines]').forEach(el => {
      let ls = lines(el.dataset.i18nLines);
      if (el.dataset.part !== undefined) ls = [ls[+el.dataset.part] ?? ls[0]];
      el.innerHTML = ls.map(l => `<span class="ln"><span>${l}</span></span>`).join('');
    });
    $$('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
    $$('[data-i18n-aria]').forEach(el => el.setAttribute('aria-label', flat(el.dataset.i18nAria)));
    $$('[data-i18n-alt]').forEach(el => { el.alt = flat(el.dataset.i18nAlt); });
    $$('button[data-lang]').forEach(b => b.setAttribute('aria-pressed', b.dataset.lang === code));
    $('#lang-cur').textContent = code.toUpperCase();
    emit('shifa:langchange', { lang: code });
  }

  // The latest request wins: a slow German load cannot override a later click on Russian.
  let langRequest = 0;
  async function setLanguage(code, { save = false } = {}) {
    const ticket = ++langRequest;
    const ok = await loadLang(code);
    if (ticket !== langRequest) return;
    if (ok && save) store.set('shifa-lang', code);
    applyLang(ok ? code : 'en');
  }

  // Same mapping as the old site: DACH -> German, Uzbekistan -> Russian, everything else English.
  // theme-init.js started the lookup (window.shifaCountry). Resolves null when it failed, so the
  // next visit tries again.
  async function detectCountryLang() {
    const country = await (window.shifaCountry || '');
    if (!country) return null;
    return ['DE', 'AT', 'CH'].includes(country) ? 'de' : country === 'UZ' ? 'ru' : 'en';
  }

  // How long the first page may wait for the country lookup and its language table. Later answers
  // still switch the language, as before.
  const FIRST_LANG_WAIT_MS = 1000;

  // Default language: ?lang= -> saved choice -> country lookup -> English.
  async function initLanguage() {
    on('click', e => {
      const button = e.target.closest('button[data-lang]');
      if (!button) return;
      setLanguage(button.dataset.lang, { save: true });
      track('language_change', { language: button.dataset.lang });
    });
    // One button that opens the four languages as a list (nav.css).
    const menu = $('.lang-wrap'), toggle = $('#lang-toggle');
    const openMenu = open => { menu.classList.toggle('open', open); toggle.setAttribute('aria-expanded', open); };
    toggle.addEventListener('click', () => openMenu(!menu.classList.contains('open')));
    on('click', e => {
      const picked = e.target.closest('button[data-lang]');
      if (picked && menu.classList.contains('open')) toggle.focus(); // the list is about to hide the focused button
      if (picked || !e.target.closest('.lang-wrap')) openMenu(false);
    });
    on('keydown', e => { if (e.key === 'Escape' && menu.classList.contains('open')) { openMenu(false); toggle.focus(); } });

    const initial = [query.get('lang'), store.get('shifa-lang')].find(code => LANGS.includes(code));
    if (initial) return setLanguage(initial);

    // First visit: render the first page in the detected language when the lookup and its table
    // arrive in time; otherwise English now and the detected language when it arrives.
    const ticket = langRequest;
    const detected = detectCountryLang();
    const early = await Promise.race([
      detected.then(code => code && loadLang(code).then(ok => ok && code)),
      new Promise(resolve => setTimeout(resolve, FIRST_LANG_WAIT_MS)),
    ]);
    if (ticket !== langRequest) return; // the visitor already picked a language
    if (early) { store.set('shifa-lang', early); applyLang(early); return; }
    applyLang('en');
    detected.then(code => {
      if (code && ticket === langRequest) setLanguage(code, { save: true });
    });
  }

  /* ======================= 3. Features ======================= */

  function initTheme() {
    // index.html has a light and a dark <meta name="theme-color"> chosen by the OS setting. A forced
    // theme (saved, ?theme= or the toggle) gives both its canvas colour, so the forced one wins.
    const syncThemeColor = () => {
      if (!root.dataset.theme) return;
      const canvas = getComputedStyle(root).getPropertyValue('--canvas').trim();
      $$('meta[name=theme-color]').forEach(meta => { meta.content = canvas; });
    };
    syncThemeColor();
    // One toggle in the header bar, one in the mobile menu (delegated: the menu is rendered later).
    on('click', e => {
      if (!e.target.closest('[data-theme-toggle]')) return;
      const current = root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      const next = current === 'dark' ? 'light' : 'dark';
      root.dataset.theme = next;
      syncThemeColor();
      store.set('shifa-theme', next);
      track('theme_change', { theme: next });
    });
  }

  /* ---------- home hero: pixel colour waves over the page colour (hero.css) ---------- */

  // A 6px dot grid in the page colour; slow, domain-warped waves in Shifa's teals (deep teal, teal,
  // mint, aqua) show through the dots (after copyhaste.app). Pastel in light mode, deeper in
  // dark mode. Runs only while the home hero is on screen and the tab is visible; one still frame
  // with reduced motion. No pointer interaction.
  const HERO_FX_SHADER = `
precision mediump float;
uniform vec2 uRes; uniform float uTime; uniform vec3 uBase; uniform float uDark; uniform float uCell;
vec3 pal(float x) {
  // Shifa brand: deep teal #007a72, teal #00bbb0, mint #7fe0d9, aqua #3fcfe0, back to teal
  vec3 c0 = vec3(0.0, 0.478, 0.447), c1 = vec3(0.0, 0.733, 0.69), c2 = vec3(0.498, 0.878, 0.851),
       c3 = vec3(0.247, 0.812, 0.878), c4 = vec3(0.0, 0.62, 0.60);
  x = fract(x) * 5.0; float f = smoothstep(0.0, 1.0, fract(x));
  if (x < 1.0) return mix(c0, c1, f);
  if (x < 2.0) return mix(c1, c2, f);
  if (x < 3.0) return mix(c2, c3, f);
  if (x < 4.0) return mix(c3, c4, f);
  return mix(c4, c0, f);
}
void main() {
  vec2 fc = gl_FragCoord.xy;
  vec2 cell = (floor(fc / uCell) + 0.5) * uCell;
  vec2 p = cell / uRes.y * 1.5;
  float t = uTime * 0.21;
  vec2 q = vec2(sin(p.y * 1.3 + t * 1.1) + sin(p.x * 0.7 - t * 0.6), sin(p.x * 1.1 - t * 0.9) + cos(p.y * 0.8 + t * 0.5));
  vec2 r = p + q * 0.6;
  float f = sin(r.x * 1.6 + t) * cos(r.y * 1.3 - t * 0.8);
  float g = sin(r.x * 0.8 - r.y * 1.1 + t * 0.7);
  float v = f * 0.6 + g * 0.5;
  float m = smoothstep(-0.25, 0.75, v);
  m *= smoothstep(0.0, 0.35, cell.y / uRes.y);
  float edge = clamp(1.0 - abs(v - 0.3) * 2.2, 0.0, 1.0);
  vec3 col = pal(0.45 * g + 0.35 * f + t * 0.18 + r.x * 0.16 - r.y * 0.12);
  // a faint spectrum along the crest of each wave, drifting through the hues
  vec3 spec = 0.5 + 0.5 * cos(6.2832 * (0.55 * v + 0.3 * r.x - 0.2 * r.y + t * 0.15 + vec3(0.0, 0.33, 0.67)));
  col = mix(col, spec, 0.12 + 0.4 * edge * edge);
  vec3 wave = uDark > 0.5 ? col : mix(col, vec3(1.0), 0.08);
  vec3 c = mix(uBase, wave, m * (uDark > 0.5 ? 0.38 : 0.3));
  vec2 lc = fract(fc / uCell) - 0.5;
  float rad = mix(0.2, 0.47, m);
  float dotm = 1.0 - smoothstep(rad - 0.1, rad + 0.04, length(lc));
  vec3 grid = uBase + (uDark > 0.5 ? 0.045 : -0.045);
  vec3 dotCol = mix(grid, wave, clamp(m * (uDark > 0.5 ? 1.0 : 0.9) + edge * m * 0.2, 0.0, 1.0));
  gl_FragColor = vec4(mix(c, dotCol, dotm), 1.0);
}`;

  function initHeroFx() {
    const canvas = $('#hero-fx');
    if (!canvas) return;
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
    const fail = () => { canvas.classList.add('off'); };
    if (!gl) return fail();
    const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null; };
    const vs = shader(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.0,1.0);}');
    const fs = shader(gl.FRAGMENT_SHADER, HERO_FX_SHADER);
    if (!vs || !fs) return fail();
    const prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return fail();
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const u = name => gl.getUniformLocation(prog, name);
    const uRes = u('uRes'), uTime = u('uTime'), uBase = u('uBase'), uDark = u('uDark'), uCell = u('uCell');

    let dpr = 1;
    const resize = () => {
      dpr = Math.min(devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);
      gl.uniform2f(uRes, w, h);
      gl.uniform1f(uCell, 6 * dpr);
    };
    // Base colour = the page colour of the current theme (--canvas).
    const setTheme = () => {
      const hex = getComputedStyle(root).getPropertyValue('--canvas').trim().replace('#', '');
      const rgb = hex.length >= 6 ? [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) : [0.95, 0.95, 0.95];
      gl.uniform3f(uBase, ...rgb);
      gl.uniform1f(uDark, (rgb[0] + rgb[1] + rgb[2]) / 3 < 0.5 ? 1 : 0);
    };

    const start = performance.now();
    let frame = 0, visible = true;
    const draw = now => {
      gl.uniform1f(uTime, reduceMotion ? 40 : 40 + (now - start) / 1000);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const loop = now => {
      frame = 0;
      if (!visible || document.hidden || !canvas.offsetParent) return;
      draw(now);
      frame = requestAnimationFrame(loop);
    };
    const kick = () => {
      if (reduceMotion) { if (canvas.offsetParent) draw(performance.now()); return; }
      if (!frame) frame = requestAnimationFrame(loop);
    };
    const redraw = () => { setTheme(); resize(); draw(performance.now()); kick(); };

    resize(); setTheme(); draw(start);
    requestAnimationFrame(() => canvas.classList.add('ready'));
    new ResizeObserver(redraw).observe(canvas);
    new MutationObserver(redraw).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redraw);
    if ('IntersectionObserver' in window) new IntersectionObserver(entries => { visible = entries.some(e => e.isIntersecting); kick(); }).observe(canvas);
    document.addEventListener('visibilitychange', kick);
    // One canvas for the whole site: it moves to the top of whichever page is open.
    const veil = $('.hero-veil');
    on('shifa:pagechange', e => {
      const hero = $(`#p-${e.detail.page} .hero`);
      if (hero && canvas.parentElement !== hero) hero.prepend(...[canvas, veil].filter(Boolean));
      redraw();
    });
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); cancelAnimationFrame(frame); fail(); });
  }

  /* ---------- navigation: the site in order (nav.css) ----------
     One map of the site drives every menu: the pages in the order a visitor meets them, each with its
     sections in page order. The header lists the pages; hovering one shows its numbered sections and
     what comes next. A strip under the header shows where you are: page number, its sections (the one
     on screen highlighted) and the next page. On phones the menu is the same numbered list, each page
     opening to its sections. */

  const ARROW_ICON = '<svg width="14" height="14" aria-hidden="true"><use href="#arrow"/></svg>';
  const CHEV_ICON = '<svg width="16" height="16" aria-hidden="true"><use href="#chev"/></svg>';

  const linkAttrs = (page, anchor) => page === 'consent' ? 'type="button" data-consent-open'
    : `href="#${anchor && Object.hasOwn(LEGACY_HASHES, anchor) ? anchor : page}" data-go="${page}"${anchor ? ` data-scroll="${anchor}"` : ''}`;

  // [page, title key, [[section id, label key], ...]]
  const siteMap = () => [
    ['home', 'nav.home', [['connect', 'hdr.s.how'], ['ai', 'ai.widget.online'], ['security', 'hdr.s.security'], ['clinics', 'hdr.s.clinics'], ['twin-teaser', 'future.h1'], ['download', 'nav.download']]],
    ['patients', 'ai.patients', [...SHOWCASES.p.items.map((it, i) => [`patients-${i}`, `patients.${it[0]}.label`]), ['p-download', 'nav.download']]],
    ['doctors', 'ai.doctors', [...SHOWCASES.d.items.map((it, i) => [`doctors-${i}`, `doctors.${it[0]}.label`]), ['d-getapp', 'doctors.getapp.cta']]],
    ['pricing', 'nav.pricing', [['plan-basic', 'pricing.basic.name'], ['plan-pro', 'pricing.pro.name']]],
    ['future', 'nav.future', [['twins', 'future.ns.h'], ['products', 'future.prod.h'], ['cycle-s', 'hdr.s.loop'], ['path', 'future.path.h'], ['rules', 'future.rule.h']]],
    ['about', 'nav.contact', [['team', 'hdr.s.team'], ['offices', 'contact.offices.heading'], ['careers', 'hdr.careers'], ['contact', 'nav.contactUs']]],
  ];

  function initHeader() {
    const header = $('#site-header'), panel = $('#hdr-panel'), burger = $('#menu-toggle'), menu = $('#mobile-menu'), strip = $('#subnav');
    if (!header || !panel || !burger || !menu) return;
    const SITE = siteMap();
    const total = SITE.length;
    const indexOf = page => SITE.findIndex(p => p[0] === page);
    const nextOf = i => SITE[(i + 1) % total];
    const sectionList = (page, sections, cls) => sections.map(([id, key], j) =>
      `<a class="${cls}" ${linkAttrs(page, id)} data-sec="${id}"><i>${pad2(j + 1)}</i><span data-i18n="${key}"></span></a>`).join('');

    /* Desktop: one small panel per page, opened by hovering (or the down arrow on) its header link. */
    const triggers = $$('.nav-trig', header);
    panel.innerHTML = SITE.map(([page, key, sections], i) => {
      const [nPage, nKey] = nextOf(i);
      return `<div class="hdr-p" data-menu="${page}" hidden>` +
        `<p class="dp-h"><i>${pad2(i + 1)} / ${pad2(total)}</i><span data-i18n="${key}"></span></p>` +
        `<div class="dp-list">${sectionList(page, sections, 'dp-a')}</div>` +
        `<a class="dp-next" ${linkAttrs(nPage)}><span data-i18n="nav.next"></span><b data-i18n="${nKey}"></b>${ARROW_ICON}</a></div>`;
    }).join('');

    let open = null, closeTimer = 0;
    const show = name => {
      clearTimeout(closeTimer);
      if (name === open) return;
      open = name;
      triggers.forEach(t => t.setAttribute('aria-expanded', t.dataset.menu === name));
      $$('.hdr-p', panel).forEach(p => { p.hidden = p.dataset.menu !== name; });
      if (name) {
        // the panel opens under its link, kept inside the header's width
        const t = triggers.find(x => x.dataset.menu === name);
        const box = header.querySelector('.nav-in').getBoundingClientRect(), r = t.getBoundingClientRect();
        panel.style.left = Math.max(0, Math.min(r.left - box.left - 12, box.width - 320)) + 'px';
      }
      panel.classList.toggle('on', Boolean(name));
    };
    const closeSoon = (ms = 150) => { clearTimeout(closeTimer); closeTimer = setTimeout(() => show(null), ms); };
    const canHover = matchMedia('(hover: hover) and (pointer: fine)').matches;
    triggers.forEach(t => {
      t.addEventListener('click', () => show(null)); // the link itself goes to the top of its page
      if (canHover) t.addEventListener('pointerenter', () => show(t.dataset.menu));
      t.addEventListener('keydown', e => {
        if (e.key !== 'ArrowDown') return;
        e.preventDefault();
        show(t.dataset.menu);
        $(`.hdr-p[data-menu="${t.dataset.menu}"] a`, panel)?.focus();
      });
    });
    if (canHover) {
      $$('.ctl > *, .brand', header).forEach(el => el.addEventListener('pointerenter', () => open && closeSoon(100)));
      header.addEventListener('pointerleave', () => open && closeSoon());
      panel.addEventListener('pointerenter', () => clearTimeout(closeTimer));
    }
    panel.addEventListener('click', e => { if (e.target.closest('a, button')) show(null); });
    header.addEventListener('focusout', e => { if (open && !header.contains(e.relatedTarget)) show(null); });
    on('click', e => { if (open && !header.contains(e.target)) show(null); });

    /* Phones: the numbered pages, each opening to its numbered sections. */
    menu.innerHTML = `<nav class="mm" aria-label="Main" data-i18n-aria="a11y.nav">` + SITE.map(([page, key, sections], i) =>
      `<div class="mm-p" data-page="${page}"><div class="mm-row"><a class="mm-a" ${linkAttrs(page)}><i>${pad2(i + 1)}</i><span data-i18n="${key}"></span></a>` +
      `<button type="button" class="mm-x" aria-expanded="false" aria-controls="mm-s-${page}" data-i18n-aria="hdr.sections">${CHEV_ICON}</button></div>` +
      `<div class="mm-s" id="mm-s-${page}" hidden>${sectionList(page, sections, 'mm-sa')}</div></div>`).join('') + '</nav>' +
      `<div class="mm-foot" role="group" data-i18n-aria="a11y.lang">${LANGS.map(code => `<button type="button" data-lang="${code}">${code.toUpperCase()}</button>`).join('')}` +
      `<button type="button" class="theme" data-theme-toggle data-i18n-aria="a11y.theme"><svg class="sun" width="16" height="16"><use href="#sun"/></svg><svg class="moon" width="16" height="16"><use href="#moon"/></svg></button></div>`;
    const expand = (block, value) => {
      const x = $('.mm-x', block), list = $('.mm-s', block);
      x.setAttribute('aria-expanded', value);
      list.hidden = !value;
    };
    menu.addEventListener('click', e => {
      const x = e.target.closest('.mm-x');
      if (x) expand(x.closest('.mm-p'), x.getAttribute('aria-expanded') !== 'true');
    });

    let menuOpen = false, hideTimer = 0, currentPage = 'home';
    const setMenu = value => {
      if (value === menuOpen) return;
      menuOpen = value;
      clearTimeout(hideTimer);
      burger.setAttribute('aria-expanded', value);
      root.classList.toggle('menu-open', value);
      requestAnimationFrame(() => toneSoon());
      if (value) {
        // the page you are on opens to its sections
        $$('.mm-p', menu).forEach(b => {
          b.classList.toggle('cur', b.dataset.page === currentPage);
          expand(b, b.dataset.page === currentPage);
        });
        menu.hidden = false;
        requestAnimationFrame(() => menu.classList.add('on'));
      } else {
        menu.classList.remove('on');
        hideTimer = setTimeout(() => { menu.hidden = true; }, reduceMotion ? 0 : 180);
      }
    };
    burger.addEventListener('click', () => setMenu(!menuOpen));
    menu.addEventListener('click', e => { if (e.target.closest('[data-go], [data-consent-open]')) setMenu(false); });
    matchMedia('(min-width: 769px)').addEventListener('change', e => { if (e.matches) setMenu(false); });

    /* The strip under the header: where you are and what is next. */
    let spyTargets = [], spyLinks = [];
    const renderStrip = page => {
      if (!strip) return;
      const i = indexOf(page);
      if (i < 0) { strip.hidden = true; root.classList.add('no-sub'); spyTargets = []; return; }
      strip.hidden = false;
      root.classList.remove('no-sub');
      const [, key, sections] = SITE[i];
      const [nPage, nKey] = nextOf(i);
      strip.innerHTML = `<div class="wrap sn-in"><p class="sn-page"><i>${pad2(i + 1)}</i><b>${flat(key)}</b></p>` +
        `<nav class="sn-list" aria-label="${escapeHtml(flat(key))}">${sections.map(([id, k], j) => `<a ${linkAttrs(page, id)} data-sec="${id}"><i>${pad2(j + 1)}</i>${escapeHtml(flat(k))}</a>`).join('')}</nav>` +
        `<a class="sn-next" ${linkAttrs(nPage)}><span>${flat('nav.next')}</span> <b>${flat(nKey)}</b>${ARROW_ICON}</a></div>`;
      spyLinks = $$('.sn-list a', strip);
      spyTargets = sections.map(([id]) => document.getElementById(id));
      spy();
    };
    let spyTick = false;
    const spy = () => {
      spyTick = false;
      if (!spyLinks.length) return;
      let line = (header.offsetHeight || 0) + 60;
      // on phones a feature page's phone panel sticks under the strip: count from below it, as the panel does
      const sp = $(`#p-${currentPage} .sx-p`);
      if (sp && sp.offsetParent && getComputedStyle(sp).position === 'sticky') {
        const r = sp.getBoundingClientRect();
        if (r.top <= header.getBoundingClientRect().bottom + 1 && r.bottom > line) line = (r.bottom + innerHeight) / 2;
      }
      let active = -1;
      spyTargets.forEach((el, j) => { if (el && el.offsetParent && el.getBoundingClientRect().top <= line) active = j; });
      spyLinks.forEach((a, j) => (j === active ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current')));
      const list = $('.sn-list', strip), cur = spyLinks[active];
      if (list && active < 0 && list.scrollLeft) list.scrollTo({ left: 0 });
      if (list && cur && list.scrollWidth > list.clientWidth) {
        const want = cur.offsetLeft - list.clientWidth / 2 + cur.offsetWidth / 2;
        if (Math.abs(list.scrollLeft - want) > 4) list.scrollTo({ left: want, behavior: reduceMotion ? 'auto' : 'smooth' });
      }
    };
    addEventListener('scroll', () => { if (!spyTick) { spyTick = true; requestAnimationFrame(spy); } }, { passive: true });

    /* Over a dark band the bar and the strip switch to their dark look, each on its own as the band
       passes under it, and switch back once it has gone. */
    let toneTick = false;
    const tone = () => {
      toneTick = false;
      const bands = $$(`#p-${currentPage} .band.dk`).filter(b => b.offsetParent);
      const under = y => bands.some(b => { const r = b.getBoundingClientRect(); return r.top <= y && r.bottom > y; });
      const barY = header.querySelector('.nav-in').getBoundingClientRect();
      header.classList.toggle('on-dk', !menuOpen && under(barY.top + barY.height / 2));
      if (strip) { const r = strip.getBoundingClientRect(); strip.classList.toggle('on-dk', !strip.hidden && under(r.top + r.height / 2)); }
    };
    const toneSoon = () => { if (!toneTick) { toneTick = true; requestAnimationFrame(tone); } };
    addEventListener('scroll', toneSoon, { passive: true });
    addEventListener('resize', toneSoon);

    on('keydown', e => {
      if (e.key !== 'Escape') return;
      if (open) { const t = triggers.find(x => x.dataset.menu === open); show(null); t?.focus(); }
      if (menuOpen) { setMenu(false); burger.focus(); }
    });
    // A page change closes both menus and redraws the strip; so does a language change.
    on('shifa:pagechange', e => { currentPage = e.detail.page; show(null); setMenu(false); renderStrip(currentPage); toneSoon(); setTimeout(toneSoon, 400); });
    on('shifa:langchange', () => renderStrip(currentPage));
  }

  // Hero phone: cycles through real app screens. The home hero's first screen is preloaded by
  // index.html and stays eager.
  function initPhones() {
    $$('.phone[data-cycle]').forEach(phone => {
      const names = phone.dataset.cycle.split(',');
      const eagerFirst = Boolean(phone.closest('#p-home .hero'));
      phone.innerHTML = `<span class="frame"><span class="scr">${names.map((n, i) => screenImg(n, i === 0, phone.dataset.altKey, eagerFirst && i === 0)).join('')}</span></span>`;
      if (names.length < 2 || reduceMotion || 'manual' in phone.dataset) return; // data-manual: initPair() switches them
      const imgs = $$('img', phone);
      let index = 0;
      setInterval(() => {
        if (!phone.offsetParent) return; // page not visible
        index = (index + 1) % imgs.length;
        showOnly(imgs, index);
      }, 3200);
    });
  }

  /* ---------- feature pages: list on one side, a sticky panel with the phone on the other (frame.css) ---------- */

  // [feature id (translation key part and analytics value), screenshot]
  const SHOWCASES = {
    p: { audience: 'patients', phoneClass: '', altKey: 'a11y.screen.patient',
      items: [['booking', 'p-book'], ['video', 'p-video'], ['records', 'p-docs'], ['chat', 'p-ai'], ['reminders', 'p-remind'], ['aireports', 'p-report']] },
    d: { audience: 'doctors', phoneClass: ' is-doc', altKey: 'a11y.screen.doctor',
      items: [['patients', 'd-patients'], ['analytics', 'd-analytics'], ['prescription', 'd-rx'], ['video', 'd-video'], ['ehr', 'd-ehr'], ['calendar', 'd-cal']] },
  };
  const pad2 = n => String(n).padStart(2, '0');
  const phoneHtml = (cls, imgs) => `<div class="phone${cls}"><span class="frame"><span class="scr">${imgs}</span></span></div>`;
  const CORNERS = '<i class="xc tl"></i><i class="xc tr"></i><i class="xc bl"></i><i class="xc br"></i>';

  function initShowcases() {
    Object.entries(SHOWCASES).forEach(([key, set]) => initShowcase(key, set));
  }

  // Each feature is a row in the list; the panel beside it keeps its place while the list scrolls and
  // shows the screen of the row in the middle of the screen. On narrow screens each row carries its
  // own phone instead.
  function initShowcase(key, set) {
    const el = $('#show-' + key);
    if (!el) return;
    const keyOf = (i, field) => `${set.audience}.${set.items[i][0]}.${field}`;
    const total = set.items.length;
    el.innerHTML =
      `<ol class="sx-list">${set.items.map((it, i) =>
        `<li class="sx-i${i ? '' : ' on'}" id="${set.audience}-${i}" data-i="${i}" data-r><span class="sx-n">${pad2(i + 1)}</span><h3 class="sx-l"></h3><p class="sx-h"></p><ul class="sx-b"></ul>` +
        `<div class="sx-m">${phoneHtml(set.phoneClass, screenImg(it[1], true, set.altKey))}</div></li>`).join('')}</ol>` +
      `<div class="sx-p"><div class="panel">${CORNERS}${phoneHtml(set.phoneClass, set.items.map((it, i) => screenImg(it[1], i === 0)).join(''))}` +
      `<p class="cap"><i class="sq"></i><span class="sx-c">01 / ${pad2(total)}</span><span class="sx-cl"></span></p></div></div>`;

    const rows = $$('.sx-i', el), panelImgs = $$('.sx-p img', el), count = $('.sx-c', el), label = $('.sx-cl', el);
    const panelBox = $('.sx-p', el), stacked = matchMedia('(max-width: 999px)');
    let current = 0;
    const select = i => {
      current = i;
      rows.forEach((r, j) => r.classList.toggle('on', j === i));
      showOnly(panelImgs, i);
      count.textContent = `${pad2(i + 1)} / ${pad2(total)}`;
      label.textContent = flat(keyOf(i, 'label'));
    };
    const relabel = () => {
      rows.forEach((row, i) => {
        const labelText = flat(keyOf(i, 'label'));
        $('.sx-l', row).textContent = labelText;
        $('.sx-h', row).textContent = flat(keyOf(i, 'heading'));
        $('.sx-b', row).innerHTML = ['b1', 'b2', 'b3'].filter(b => has(keyOf(i, b))).map(b => `<li>${CHECK_ICON}<span>${t(keyOf(i, b))}</span></li>`).join('');
        const alt = t(set.altKey).replace('{f}', labelText);
        panelImgs[i].alt = alt;
        $('.sx-m img', row).alt = alt;
      });
      select(current);
    };
    on('shifa:langchange', relabel);

    // The row under the middle of the screen is the current one. Measured on scroll rather than with an
    // IntersectionObserver: inside a cross-origin frame (the artifact viewer) its rootMargin is ignored.
    let ticking = false;
    const pick = () => {
      ticking = false;
      if (!el.offsetParent) return;
      // on phones the panel sits above the rows, so the middle is that of the space left below it
      const pb = panelBox.getBoundingClientRect().bottom;
      const mid = stacked.matches ? (Math.max(pb, 0) + innerHeight) / 2 : innerHeight / 2;
      let best = current, dist = Infinity;
      rows.forEach((r, i) => {
        const b = r.getBoundingClientRect();
        const d = b.top <= mid && b.bottom >= mid ? 0 : Math.min(Math.abs(b.top - mid), Math.abs(b.bottom - mid));
        if (d < dist) { dist = d; best = i; }
      });
      if (best !== current) select(best);
    };
    // feature_select stays what it was on main: a deliberate choice (a click on a row), never passive scrolling
    el.addEventListener('click', e => {
      const row = e.target.closest('.sx-i');
      if (!row || e.target.closest('a')) return;
      const i = rows.indexOf(row);
      if (i < 0) return;
      row.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
      track('feature_select', { audience: set.audience, feature: set.items[i][0] });
    });
    addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(pick); } }, { passive: true });
    on('shifa:pagechange', e => { if (e.detail.page === set.audience) requestAnimationFrame(pick); });
  }

  /* ---------- pricing rows and clinic quotes (rendered from the tables) ---------- */

  const PLANS = [
    { id: 'basic', features: 5 },
    { id: 'pro', features: 9, className: ' pro', badge: true },
  ];

  function initPricing() {
    const el = $('#tickets');
    if (!el) return;
    // English writes "$39"; de/ru/uz write "36 €". ru/uz keep the currency inside the amount
    // and leave the currency key empty, so join only the parts that exist.
    const price = id => {
      const amount = t(`pricing.${id}.amount`).trim(), currency = t(`pricing.${id}.currency`).trim();
      const value = lang === 'en' ? currency + amount : [amount, currency].filter(Boolean).join(' ');
      return `${value}<small> ${t(`pricing.${id}.period`)}</small>`;
    };
    const row = plan => {
      const k = field => `pricing.${plan.id}.${field}`;
      const name = t(k('name')) + (plan.badge ? ` <span class="pill">${t(k('badge'))}</span>` : '');
      const banner = plan.banner ? `<p class="banner">${t(k('banner'))}</p>` : '';
      const features = Array.from({ length: plan.features }, (_, i) => `<li>${CHECK_ICON}<span>${t(k('f' + (i + 1)))}</span></li>`).join('');
      return `<article class="prow${plan.className || ''}" id="plan-${plan.id}" data-r><div><h3>${name}</h3>${banner}</div><ul class="pr-f">${features}</ul>` +
        `<div class="pr-price"><p class="price">${plan.custom ? t(k('amount')) : price(plan.id)}</p>` +
        `<a class="btn${plan.badge ? '' : ' ghost'}" href="#contact" data-go="about" data-scroll="contact" data-track="get_started_${plan.id}">${t(k('cta'))}</a></div></article>`;
    };
    on('shifa:langchange', () => { el.innerHTML = PLANS.map(row).join(''); });
  }

  // The first clinic's words are the big quote above; the other three are rows.
  const CLINIC_LOGOS = ['dr_mamurov', 'bellodente', 'billur_dent', 'safina_dent'];

  function initQuotes() {
    const el = $('#quotes');
    if (!el) return;
    on('shifa:langchange', () => {
      el.innerHTML = CLINIC_LOGOS.slice(1).map((logo, j) => {
        const k = field => `testimonials.q${j + 2}.${field}`;
        return `<figure class="row" data-r><figcaption class="who"><img src="assets/images/clinics/${logo}.webp" width="200" height="200" loading="lazy" alt="">` +
          `<span><b>${t(k('name'))}</b><span>${t(k('clinic'))}</span></span></figcaption><blockquote>${t(k('text'))}</blockquote></figure>`;
      }).join('');
    });
  }

  /* ---------- one feature on both phones (home) ---------- */

  // [feature id (analytics value), icon that travels along the connection]. The screenshots are the
  // data-cycle lists of the two phones in index.html, in the same order.
  const PAIR_FEATURES = [['booking', 'cal'], ['video', 'cam'], ['records', 'file']];
  const PAIR_AUTOPLAY_MS = 4500;

  function initPair() {
    const pair = $('#pair'), caption = $('#pair-cap'), icon = $('#pair-ico'), number = $('#pair-n');
    if (!pair || !caption || !icon) return;
    const tabs = $$('#pair-tabs button'), screens = $$('.scr', pair).map(scr => $$('img', scr));
    let current = 0;
    const show = i => {
      current = i;
      tabs.forEach((tab, n) => {
        tab.setAttribute('aria-pressed', n === i);
        tab.parentElement.classList.remove('run');
      });
      if (autoplay > 0) { void tabs[i].offsetWidth; tabs[i].parentElement.classList.add('run'); }
      const labelText = $('b', tabs[i]).textContent;
      caption.textContent = labelText;
      if (number) number.textContent = `${pad2(i + 1)} / ${pad2(tabs.length)}`;
      icon.setAttribute('href', '#' + PAIR_FEATURES[i][1]);
      screens.forEach((imgs, side) => {
        showOnly(imgs, i);
        imgs[i].alt = t(side ? 'a11y.screen.doctor' : 'a11y.screen.patient').replace('{f}', labelText);
      });
    };
    let autoplay = 0;
    on('shifa:langchange', () => show(current)); // also the first render: the tab labels come from applyLang()
    tabs.forEach((tab, i) => tab.addEventListener('click', () => {
      clearInterval(autoplay);
      autoplay = -1; // a click before the phones are reached also keeps autoplay off
      show(i);
      track('feature_select', { audience: 'both', feature: PAIR_FEATURES[i][0] });
    }));
    // Once the phones are in view: .live starts the entrance and the connection animation (pair.css),
    // and the rows start advancing (a line fills under the open one), so every visitor sees the first feature first.
    const start = () => {
      pair.classList.add('live');
      if (reduceMotion || autoplay) return;
      autoplay = setInterval(() => {
        if (pair.offsetParent) show((current + 1) % tabs.length); // only while the home page is open
      }, PAIR_AUTOPLAY_MS);
      show(current);
    };
    if (reduceMotion || !('IntersectionObserver' in window)) { start(); return; }
    new IntersectionObserver((entries, io) => {
      if (!entries.some(e => e.isIntersecting)) return;
      io.disconnect();
      start();
    }, { threshold: 0.3 }).observe(pair);
  }

  /* ---------- frame: "+" marks, scroll ruler, two-tone headings, word-by-word statements, counting stats ---------- */

  function initFrame() {
    // The diagrams' moving dots stand still for visitors who asked for less motion.
    if (reduceMotion) $$('svg.orbit, svg.route').forEach(svg => svg.pauseAnimations?.());
  }

  // "Shifa AI – for smart care" → "Shifa AI" + muted "– for smart care": the second clause of a
  // heading is set in the muted colour, at the first comma, dash, colon or full stop that has text after it.
  const escapeHtml = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function initTwoTone() {
    on('shifa:langchange', () => {
      $$('[data-tt]').forEach(el => {
        el.innerHTML = el.innerHTML.replace(/<br\s*\/?>/g, ' ');
        const text = el.textContent.replace(/\s+/g, ' ').trim();
        const cut = text.search(/[,.:!?]\s|\s[–—]\s/);
        if (cut < 0 || cut > text.length - 4) { el.textContent = text; return; }
        const at = text[cut] === ' ' ? cut : cut + 1;
        el.innerHTML = `${escapeHtml(text.slice(0, at))}<span class="mu">${escapeHtml(text.slice(at))}</span>`;
      });
    });
  }

  // Statements and the big quote: every word starts muted and lights up as the block scrolls through the
  // screen; "Shifa" words light up in teal.
  function initReveal() {
    const blocks = $$('.reveal');
    if (!blocks.length) return;
    const split = el => {
      const words = el.textContent.trim().split(/\s+/);
      el.innerHTML = words.map(w => `<span class="w${/shifa/i.test(w) ? ' acc' : ''}">${escapeHtml(w)}</span>`).join(' ');
      el._w = $$('.w', el);
    };
    const update = () => {
      ticking = false;
      blocks.forEach(el => {
        if (!el._w || !el.offsetParent) return;
        const r = el.getBoundingClientRect();
        const p = reduceMotion ? 1 : Math.min(1, Math.max(0, (innerHeight * 0.85 - r.top) / (r.height + innerHeight * 0.3)));
        const lit = Math.round(p * el._w.length);
        el._w.forEach((w, i) => w.classList.toggle('on', i < lit));
      });
    };
    let ticking = false;
    on('shifa:langchange', () => { blocks.forEach(split); update(); });
    on('shifa:pagechange', update);
    addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
    addEventListener('resize', update);
  }

  // Stats count up from zero the first time they come into view (the year stays as it is).
  function initCount() {
    const nums = $$('.num[data-n]:not([data-static])');
    if (!nums.length || reduceMotion || !('IntersectionObserver' in window)) return;
    nums.forEach(n => { n.textContent = '0'; });
    const io = new IntersectionObserver(entries => entries.forEach(e => {
      if (!e.isIntersecting) return;
      io.unobserve(e.target);
      const el = e.target, to = +el.dataset.n, t0 = performance.now(), dur = 1200;
      const step = now => {
        const k = Math.min(1, (now - t0) / dur);
        el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3)));
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }), { threshold: 0.6 });
    nums.forEach(n => io.observe(n));
  }

  /* ---------- Shifa AI chat (home): cycles the three examples ---------- */

  /* Shifa AI: particles that spiral out of the orbit's centre across the whole band, behind the
     text, fading as they go. */
  function initAiFx() {
    const canvas = $('.ai-fx'), band = $('.ai-band'), svg = $('.ai-band .orbit'), copy = $('.ai-copy2');
    if (!canvas || !band || !svg || !copy) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w = 0, h = 0, dpr = 1, ox = 0, oy = 0, r0 = 40, reach = 600;
    const parts = [];

    const measure = () => {
      const b = band.getBoundingClientRect();
      dpr = Math.min(devicePixelRatio || 1, 2);
      w = b.width; h = b.height;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      // the orbit's centre is (300, 300) in its drawing; the viewBox is cropped on phones
      const s = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal, k = s.width / vb.width;
      ox = s.left - b.left + (300 - vb.x) * k;
      oy = s.top - b.top + (300 - vb.y) * k;
      r0 = 48 * k;
      reach = Math.hypot(Math.max(ox, w - ox), Math.max(oy, h - oy));
    };

    // each dot spirals out: it moves away from the centre while circling it, all the same way round
    // as the orbit, so the paths wind out like the arms of a galaxy
    const spawn = (age = 0) => {
      const p = {
        a: Math.random() * Math.PI * 2,
        r: r0 * (0.85 + Math.random() * 0.4),
        vr: 12 + Math.random() * 22,
        spin: 28 + Math.random() * 30,
        s: 0.6 + Math.random() * 1.5,
        hue: Math.random(),
        seed: Math.random() * 100,
        age: 0,
        x: 0, y: 0,
      };
      place(p);
      for (let t = 0; t < age; t += 0.25) step(p, 0.25);
      return p;
    };
    const place = p => { p.x = ox + Math.cos(p.a) * p.r; p.y = oy + Math.sin(p.a) * p.r; };
    const step = (p, dt) => {
      p.a += (p.spin / Math.max(p.r, r0)) * dt;
      p.r += p.vr * (1 + p.r / 900) * dt;
      p.age += dt;
      place(p);
    };

    const target = () => Math.round(Math.min(150, Math.max(55, w * h / 7500)));
    let last = 0, raf = 0, visible = false;
    const draw = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      for (const p of parts) {
        const d = p.r;
        const fade = Math.min(1, p.age / 1.2) * Math.max(0, 1 - Math.pow(d / reach, 3));
        if (fade <= 0) continue;
        ctx.globalAlpha = fade * (0.35 + 0.45 * (0.5 + 0.5 * Math.sin(p.seed + p.age * 2)));
        ctx.fillStyle = p.hue < 0.75 ? '#2fd3c6' : '#a7f0ea';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.s, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    const frame = now => {
      raf = 0;
      const dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        step(p, dt);
        if (p.r > reach) parts.splice(i, 1);
      }
      const want = target();
      for (let i = 0; parts.length < want && i < 2; i++) parts.push(spawn());
      draw();
      if (visible && !document.hidden) raf = requestAnimationFrame(frame);
    };
    const wake = () => { if (!reduce && visible && !document.hidden && !raf) { last = 0; raf = requestAnimationFrame(frame); } };
    const reset = () => {
      measure();
      parts.length = 0;
      // start already spread out, so the field is full the first time it is seen
      for (let i = 0, n = target(); i < n; i++) parts.push(spawn(Math.random() * reach / 28));
      draw();
    };

    new ResizeObserver(reset).observe(band);
    new IntersectionObserver(es => { visible = es.some(e => e.isIntersecting); if (visible) measure(); wake(); }).observe(band);
    document.addEventListener('visibilitychange', wake);
    on('shifa:pagechange', () => requestAnimationFrame(reset));
    on('shifa:orbitfit', reset);
  }

  /* On phones the orbit's drawing is cropped to what it actually holds (rings and labels, whose width
     changes with the language), so it spans the same width as the text above it. */
  function initOrbitFit() {
    const svg = $('.ai2 .orbit');
    if (!svg) return;
    const full = svg.getAttribute('viewBox');
    const phone = matchMedia('(max-width: 699px)');
    const fit = () => {
      svg.setAttribute('viewBox', full);
      if (!phone.matches || !svg.getBBox) return;
      const b = svg.getBBox();
      if (!b.width) return;
      svg.setAttribute('viewBox', `${(b.x - 6).toFixed(1)} -10 ${(b.width + 12).toFixed(1)} 620`);
      document.dispatchEvent(new CustomEvent('shifa:orbitfit'));
    };
    phone.addEventListener('change', fit);
    on('shifa:langchange', () => requestAnimationFrame(fit));
    on('shifa:pagechange', () => requestAnimationFrame(fit));
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);
    fit();
  }

  function initChat() {
    const box = $('#chat'), question = $('#chat-q'), answer = $('#chat-a');
    if (!box || !question || !answer) return;
    let n = 1, dotsTimer = 0, wordTimer = 0, loop = 0;

    const play = animate => {
      clearTimeout(dotsTimer);
      clearInterval(wordTimer);
      question.textContent = t(`ai.widget.msg${n}.user`);
      const words = t(`ai.widget.msg${n}.ai`).split(' ').map(w => `<span class="w${animate ? '' : ' on'}">${w}</span>`).join(' ');
      if (!animate) { answer.innerHTML = words; return; }
      answer.innerHTML = '<span class="dots"><i></i><i></i><i></i></span>';
      dotsTimer = setTimeout(() => {
        answer.innerHTML = words;
        const spans = $$('.w', answer);
        let i = 0;
        wordTimer = setInterval(() => (i < spans.length ? spans[i++].classList.add('on') : clearInterval(wordTimer)), 40);
      }, 900);
    };
    const start = () => {
      if (loop || reduceMotion) return;
      play(true);
      loop = setInterval(() => {
        if (!answer.offsetParent) return;
        n = n % 3 + 1;
        play(true);
      }, 9000);
    };

    // The examples differ in length: the box keeps the height of the longest, so the typing and the
    // next example grow the bubble inside the box instead of moving everything below it.
    reserveTallest(box, 3, (probe, k) => {
      const [q, a] = $$('.bub', probe);
      q.textContent = t(`ai.widget.msg${k + 1}.user`);
      a.innerHTML = t(`ai.widget.msg${k + 1}.ai`);
    });

    on('shifa:langchange', () => play(false));
    if (reduceMotion || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      io.disconnect();
      start();
    }, { rootMargin: '0px 0px -10% 0px', threshold: 0.06 });
    io.observe(box.closest('.blk') || box);
  }

  /* ---------- Future page: twin hotspots, proposal buttons, the loop ---------- */

  function initTwinHotspots() {
    const twin = $('#twin');
    if (!twin || reduceMotion) return;
    const dots = $$('.dot', twin), hots = $$('.hot', twin);
    let index = 0;
    setInterval(() => {
      if (!twin.offsetParent) return;
      index = (index + 1) % hots.length;
      dots.forEach((d, i) => d.classList.toggle('on', i === index));
      hots.forEach((h, i) => h.classList.toggle('on', i === index));
    }, 2400);
  }

  function initProposal() {
    const status = $('#prop-status');
    if (!status) return;
    $$('.prop-btns button').forEach(button => button.addEventListener('click', () => {
      setText(status, button.dataset.s);
      track('twin_proposal', { action: button.id.replace('prop-', '') });
    }));
  }

  function initCycle() {
    const ring = $('#ring'), steps = $$('#loop li');
    if (!ring || !steps.length) return;
    const nodes = $$('.node', ring);
    let index = 0, holdUntil = 0;
    const setStep = i => {
      index = i;
      steps.forEach((li, k) => {
        li.classList.toggle('on', k === i);
        const button = $('button', li);
        if (k === i) button?.setAttribute('aria-current', 'step'); else button?.removeAttribute('aria-current');
      });
      nodes.forEach((node, k) => { node.classList.toggle('on', k === i); node.classList.toggle('done', k < i); });
      ring.style.setProperty('--p', (i + 1) / steps.length);
    };
    // A click holds the chosen step for 12 s before autoplay continues.
    [...steps, ...nodes].forEach((el, k) => el.addEventListener('click', () => {
      holdUntil = Date.now() + 12000;
      setStep(k % steps.length);
    }));
    setStep(0);
    if (reduceMotion) return;
    // Only the current step is open and the texts differ in length: the list keeps its height with
    // the longest step open, so autoplay does not move the blocks below. No transition on the copy.
    reserveTallest(steps[0].parentElement, steps.length, (probe, k) => [...probe.children].forEach((li, j) => {
      li.classList.toggle('on', j === k);
      $$('span', li).forEach(span => { span.style.transition = 'none'; });
    }));
    setInterval(() => {
      if (steps[0].offsetParent && Date.now() > holdUntil) setStep((index + 1) % steps.length);
    }, 3600);
  }

  /* ---------- legal pages (Privacy) rendered from privacy.* keys ---------- */

  function initLegal() {
    const doc = $('#legal-doc'), toc = $('#legal-toc');
    if (!doc || !toc) return;
    const render = () => {
      const sections = [], links = [];
      for (let n = 1; n <= 20; n++) {
        const get = field => (has(`privacy.s${n}.${field}`) ? t(`privacy.s${n}.${field}`) : '');
        const heading = get('heading');
        if (!heading) continue;
        const body = get('body'), intro = get('intro'), items = get('items'), outro = get('outro');
        links.push(`<a href="#privacy" data-anchor="pv-${n}">${heading}</a>`);
        sections.push(`<section id="pv-${n}"><h2>${heading}</h2>` +
          (intro && `<p>${intro}</p>`) +
          (body && (/<(p|h3|ul)[ >]/.test(body) ? body : `<p>${body}</p>`)) +
          (items && `<ul>${items}</ul>`) +
          (outro && `<p>${outro}</p>`) + '</section>');
      }
      doc.innerHTML = `<p class="lede">${t('privacy.lead')}</p>` + sections.join('');
      toc.innerHTML = links.join('');
    };
    on('shifa:langchange', render);
    // Contents links scroll within the page instead of routing.
    toc.addEventListener('click', e => {
      const link = e.target.closest('[data-anchor]');
      if (!link) return;
      e.preventDefault();
      $$('a', toc).forEach(a => a.classList.toggle('on', a === link));
      document.getElementById(link.dataset.anchor)?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
    });
  }

  /* ---------- contact form -> send-mail.php ---------- */

  // Keep in sync with the maxlength attributes in index.html and the checks in send-mail.php.
  const FORM_LIMITS = { name: 100, email: 254, message: 5000 };
  const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const BUTTON_RESET_MS = 3000;

  function initContactForm() {
    const form = $('#contact-form');
    if (!form) return;
    const button = $('button[type=submit]', form), message = $('#form-msg');
    const { _t: loadedAt, _lang: langField } = form.elements;
    let busy = false;

    // send-mail.php rejects submissions made less than 3 s after this (seconds, like PHP time()).
    const stamp = () => { loadedAt.value = Math.floor(Date.now() / 1000); };
    const showMessage = (key, isError) => { setText(message, key); message.classList.toggle('is-error', Boolean(isError)); };
    stamp();

    form.addEventListener('input', e => e.target.removeAttribute('aria-invalid'));
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (busy) return;

      const fields = Object.keys(FORM_LIMITS).map(name => form.elements[name]);
      const invalid = fields.filter(field => {
        const value = field.value.trim();
        return !value || value.length > FORM_LIMITS[field.name] || (field.name === 'email' && !EMAIL_PATTERN.test(value));
      });
      fields.forEach(field => (invalid.includes(field) ? field.setAttribute('aria-invalid', 'true') : field.removeAttribute('aria-invalid')));
      if (invalid.length) {
        showMessage('contact.form.invalid', true);
        invalid[0].focus();
        track('contact_form_submit', { result: 'invalid' });
        return;
      }

      busy = true;
      button.disabled = true;
      setText(button, 'contact.form.sending');
      showMessage(null);
      let result = 'error';
      try {
        // Sends exactly name, email, message, company_url (honeypot), _t and _lang: the PHP
        // rejects any other field.
        const res = await fetch('send-mail.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams(new FormData(form)).toString(),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success) result = 'sent';
      } catch (_) { /* network error: result stays 'error' */ }

      track('contact_form_submit', { result });
      button.classList.toggle('is-error', result === 'error');
      setText(button, `contact.form.${result}`);
      showMessage(`contact.form.${result}`, result === 'error');
      if (result === 'sent') { form.reset(); stamp(); }
      setTimeout(() => {
        busy = false;
        button.disabled = false;
        button.classList.remove('is-error');
        setText(button, 'contact.form.submit');
      }, BUTTON_RESET_MS);
    });
    on('shifa:langchange', e => { langField.value = e.detail.lang; });
  }

  /* ---------- "next page" bands and pointer tilt ---------- */

  const NAV_LABEL_KEYS = { home: 'nav.product', patients: 'ai.patients', doctors: 'ai.doctors', future: 'nav.future', pricing: 'nav.pricing', about: 'nav.contact' };
  const PAGE_SEQUENCE = ['home', 'patients', 'doctors', 'future', 'pricing', 'about'];

  // Each main page ends with a big link to the next one. Inserted before the first
  // language render so [data-i18n] fills them.
  function initNextBands() {
    PAGE_SEQUENCE.forEach((id, i) => {
      const next = PAGE_SEQUENCE[(i + 1) % PAGE_SEQUENCE.length];
      $('#p-' + id)?.insertAdjacentHTML('beforeend',
        `<a class="next" href="#${next}" data-go="${next}" data-track="next_page_${next}"><span class="wrap" style="display:block">` +
        `<small data-i18n="nav.next"></small><b><span data-i18n="${NAV_LABEL_KEYS[next]}"></span><svg aria-hidden="true"><use href="#arrow"/></svg></b></span></a>`);
    });
  }

  function initTilt() {
    if (reduceMotion || !matchMedia('(hover:hover) and (pointer:fine)').matches) return;
    $$('.hero-art,.sx-p,.pair figure').forEach(stage => {
      stage.addEventListener('pointermove', e => {
        const frame = $('.frame', stage);
        if (!frame) return;
        const r = stage.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
        frame.style.transform = `perspective(900px) rotateY(${x * 14}deg) rotateX(${-y * 10}deg)`;
      });
      stage.addEventListener('pointerleave', () => {
        const frame = $('.frame', stage);
        if (frame) frame.style.transform = '';
      });
    });
  }

  /* ---------- images: hidden pages load theirs only when they open ---------- */

  // Every <img> inside a page is rendered with loading="lazy", so the images of hidden pages
  // (display: none) are not fetched. When a page opens, all of its images switch to eager and load
  // at once: a showcase must have every screenshot before the visitor switches tabs.
  function initPageImages() {
    on('shifa:pagechange', e => {
      $$('img[loading=lazy]', $('#p-' + e.detail.page)).forEach(img => { img.loading = 'eager'; });
    });
  }

  /* ---------- entrance animations: blocks get .in when they scroll into view ---------- */

  function initEntrances() {
    const io = 'IntersectionObserver' in window && !reduceMotion
      ? new IntersectionObserver(entries => entries.forEach(e => {
        if (!e.isIntersecting) return;
        e.target.classList.add('in');
        io.unobserve(e.target);
      }), { rootMargin: '0px 0px -10% 0px', threshold: 0.06 })
      : null;
    // Replayed on every visit to a page.
    on('shifa:pagechange', e => {
      $$('.blk, .band, .hero', $('#p-' + e.detail.page)).forEach(blk => {
        $$('[data-r]', blk).forEach((el, i) => el.style.setProperty('--i', Math.min(i, 6)));
        if (io) { blk.classList.remove('in'); io.observe(blk); } else blk.classList.add('in');
      });
    });
  }

  /* ======================= 4. Consent + analytics ======================= */

  // Bottom sheet asking for analytics consent. Shown when no decision is stored; the footer
  // "Cookie settings" link always reopens it. ShifaAnalytics owns the decision (it stores
  // shifa-cookies = 'granted' | 'denied' and treats DNT/GPC as declined). Only when analytics.js
  // is missing does this function read and write that key itself, with the same values.
  // Legacy values: 'declined' counts as a decision, 'accepted' (old notice button) does not.
  const CONSENT_DECIDED = ['granted', 'denied', 'declined'];

  function initConsent() {
    const sheet = $('#consent');
    if (!sheet) return;
    let opener = null;

    const analytics = () => window.ShifaAnalytics;
    const hasDecision = () => {
      try {
        if (analytics()?.hasDecision) return Boolean(analytics().hasDecision());
      } catch (_) {}
      return CONSENT_DECIDED.includes(store.get('shifa-cookies'));
    };
    const open = from => {
      opener = from || null;
      sheet.hidden = false;
      if (opener) $('[data-consent]', sheet).focus(); // reopened on purpose: move focus in
    };
    const close = () => {
      // Opened by itself: focus would be lost with the hidden button, so hand it to the page heading.
      const next = opener || (sheet.contains(document.activeElement) ? $('.page.is-active h1') : null);
      sheet.hidden = true;
      next?.focus({ preventScroll: true });
      opener = null;
    };

    sheet.addEventListener('click', e => {
      const choice = e.target.closest('[data-consent]');
      if (!choice) return;
      const granted = choice.dataset.consent === 'granted';
      if (analytics()?.setConsent) {
        try { analytics().setConsent(granted); } catch (_) {}
      } else {
        store.set('shifa-cookies', granted ? 'granted' : 'denied');
      }
      close();
    });
    sheet.addEventListener('keydown', e => { if (e.key === 'Escape' && hasDecision()) close(); });
    on('click', e => {
      const link = e.target.closest('[data-consent-open]');
      if (link) open(link);
    });
    if (!hasDecision()) setTimeout(open, 600);
  }

  // page_view on every route change (including the first) and one delegated listener for
  // [data-track] CTAs. Registered before the router so a CTA that navigates reports the page it
  // was clicked on. page_title is the English title, so reports do not split by language.
  function initTracking() {
    let page = null;
    on('click', e => {
      const el = e.target.closest('[data-track]');
      if (el) track('cta_click', { cta: el.dataset.track, page_id: page });
    });
    on('shifa:pagechange', e => {
      page = e.detail.page;
      track('page_view', { page_id: page, page_title: pageTitle(page, flatEnglish), language: lang });
    });
  }

  /* ======================= 5. Router ======================= */

  const PAGES = ['home', 'patients', 'doctors', 'future', 'pricing', 'about', 'privacy', 'delete-account'];
  // Hashes of the old site. #delete-account is registered with Google Play and must keep working.
  const LEGACY_HASHES = {
    product: { page: 'home' },
    features: { page: 'patients' },
    contact: { page: 'about', anchor: 'contact' },
    download: { page: 'home', anchor: 'download' },
  };
  const TITLE_KEYS = { ...NAV_LABEL_KEYS, privacy: 'footer.legal.privacy', 'delete-account': 'footer.legal.deletion' };

  // translate: flat (current language) for document.title, flatEnglish for analytics.
  // A page without a title key gets the home title.
  function pageTitle(page, translate) {
    return page !== 'home' && Object.hasOwn(TITLE_KEYS, page) ? `${translate(TITLE_KEYS[page])} – SHIFA` : translate('meta.title.home');
  }

  // Own properties only: '#constructor' or '#__proto__' must not match Object.prototype.
  // Anything that does not end on a known page is null (the caller shows home).
  const resolveHash = hash => {
    const id = hash.replace(/^#/, '');
    const route = PAGES.includes(id) ? { page: id } : Object.hasOwn(LEGACY_HASHES, id) ? LEGACY_HASHES[id] : null;
    return route && PAGES.includes(route.page) ? route : null;
  };

  function initRouter() {
    let current = null;
    const behavior = reduceMotion ? 'auto' : 'smooth';

    const updateTitle = () => {
      if (current) document.title = pageTitle(current, flat);
    };
    const focusHeading = (container, preventScroll = true) => {
      const heading = container && $('h1, h2', container);
      if (!heading) return;
      if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
      heading.focus({ preventScroll });
    };
    const scrollToAnchor = (anchor, smooth) => {
      const target = anchor && document.getElementById(anchor);
      if (target) target.scrollIntoView({ behavior: smooth ? behavior : 'auto' });
      else window.scrollTo({ top: 0, behavior: smooth ? behavior : 'auto' });
      return target;
    };

    // On narrow screens the nav scrolls sideways: keep the current page's pill centred. After a view
    // transition, not inside it: a row scrolled between the two snapshots cross-fades into a double
    // image of the links, and the pill would slide to where its link was before the scroll.
    const centrePill = () => {
      const links = $('.links'), active = $('.links a[aria-current]');
      // offsetLeft of both: they share an offsetParent, whichever ancestor that is.
      if (links && active && links.scrollWidth > links.clientWidth) links.scrollLeft = active.offsetLeft - links.offsetLeft - links.clientWidth / 2 + active.offsetWidth / 2;
    };

    const show = (page, previous, anchor, moveFocus) => {
      $$('.page').forEach(p => p.classList.toggle('is-active', p.id === 'p-' + page));
      $$('.links a:not([data-scroll])').forEach(a => (a.dataset.go === page ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
      const target = scrollToAnchor(anchor, false);
      updateTitle();
      if (moveFocus) focusHeading(target || $('#p-' + page));
      emit('shifa:pagechange', { page, previous });
    };

    // A route's URL: the legacy hash that names this page and anchor (#contact, #download), so
    // Back, reload and a new tab return to the block; otherwise '#<page>'. A bare hash keeps the
    // path and query string (?lang=, ?theme=, ?debug_analytics=1).
    const hashFor = (page, anchor) =>
      '#' + ((anchor && Object.keys(LEGACY_HASHES).find(h => LEGACY_HASHES[h].page === page && LEGACY_HASHES[h].anchor === anchor)) || page);
    let handledHash = null; // the hash the router last acted on

    const go = (page, anchor, { event, fromHistory = false } = {}) => {
      if (!fromHistory && hashFor(page, anchor) !== location.hash) try { history.pushState(null, '', hashFor(page, anchor)); } catch (_) {}
      handledHash = location.hash;
      if (page === current) {
        const target = scrollToAnchor(anchor, !fromHistory);
        if (target) focusHeading(target); // keyboard focus follows the scroll
        return;
      }
      const previous = current;
      current = page; // set now: the view transition runs show() later
      if (event) { root.style.setProperty('--cx', event.clientX + 'px'); root.style.setProperty('--cy', event.clientY + 'px'); }
      const run = () => show(page, previous, anchor, true);
      if (document.startViewTransition && !reduceMotion) document.startViewTransition(run).finished.then(centrePill, centrePill);
      else { run(); centrePill(); }
    };

    on('click', e => {
      const link = e.target.closest('[data-go], a[data-page]');
      if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // modified clicks open a new tab
      e.preventDefault();
      go(link.dataset.go || link.dataset.page, link.dataset.scroll, { event: e });
    });
    // Skip link: jump to the current page's heading without touching the hash route.
    on('click', e => {
      if (!e.target.closest('.skip')) return;
      e.preventDefault();
      focusHeading($('#p-' + current), false);
    });
    const fromLocation = () => {
      // popstate and hashchange both fire for one history step: act once.
      if (location.hash === handledHash) return;
      const route = resolveHash(location.hash);
      if (!route) try { history.replaceState(null, '', '#home'); } catch (_) {}
      go(route ? route.page : 'home', route?.anchor, { fromHistory: true });
    };
    addEventListener('popstate', fromLocation);
    addEventListener('hashchange', fromLocation);
    on('shifa:langchange', updateTitle);

    // Initial page. Unknown or empty hashes become #home; legacy hashes stay as they are.
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    const initial = resolveHash(location.hash);
    if (!initial) try { history.replaceState(null, '', '#home'); } catch (_) {}
    const { page, anchor } = initial || { page: 'home' };
    current = page;
    handledHash = location.hash;
    show(page, null, anchor, false);
    centrePill();
  }

  /* ======================= 6. Entry point ======================= */

  async function main() {
    try { window.ShifaAnalytics?.init?.(); } catch (_) {}
    // One widget failing must not leave the site blank: the router below still shows a page.
    // initTracking stays before the router so it hears the first page change.
    for (const init of [initTheme, initHeader, initHeroFx, initFrame, initTwoTone, initReveal, initCount, initPhones, initShowcases, initPricing, initQuotes, initPair, initChat, initAiFx, initOrbitFit, initTwinHotspots, initProposal,
      initCycle, initLegal, initContactForm, initTilt, initPageImages, initEntrances, initConsent, initTracking]) {
      try { init(); } catch (err) { console.error(err); }
    }
    // Show the first page once its language is rendered, so the hero animates real text.
    try { await initLanguage(); } catch (err) { console.error(err); }
    initRouter();
  }

  document.addEventListener('DOMContentLoaded', main);
})();
