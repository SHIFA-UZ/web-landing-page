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
    // Small screens (nav.css): the four languages fold into one button that opens them as a list.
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
    const button = $('#theme-toggle');
    if (!button) return;
    button.addEventListener('click', () => {
      const current = root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      const next = current === 'dark' ? 'light' : 'dark';
      root.dataset.theme = next;
      syncThemeColor();
      store.set('shifa-theme', next);
      track('theme_change', { theme: next });
    });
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

  /* ---------- feature showcase (Patients and Doctors pages) ---------- */

  // [feature id (translation key part and analytics value), screenshot]
  const SHOWCASES = {
    p: { audience: 'patients', phoneClass: '', altKey: 'a11y.screen.patient',
      items: [['booking', 'p-book'], ['video', 'p-video'], ['records', 'p-docs'], ['chat', 'p-ai'], ['reminders', 'p-remind'], ['aireports', 'p-report']] },
    d: { audience: 'doctors', phoneClass: ' is-doc', altKey: 'a11y.screen.doctor',
      items: [['patients', 'd-patients'], ['analytics', 'd-analytics'], ['prescription', 'd-rx'], ['video', 'd-video'], ['ehr', 'd-ehr'], ['calendar', 'd-cal']] },
  };
  const AUTOPLAY_MS = 5000;
  // Large screens pin the showcase and let scrolling pick the tab (matches site.css).
  const PINNED_QUERY = matchMedia('(min-width:1101px) and (min-height:700px)');

  function initShowcases() {
    Object.entries(SHOWCASES).forEach(([key, set]) => initShowcase(key, set));
  }

  function initShowcase(key, set) {
    const el = $('#show-' + key);
    if (!el) return;
    const keyOf = (i, field) => `${set.audience}.${set.items[i][0]}.${field}`;
    const tabId = i => `tab-${key}-${i}`;
    const panelId = `panel-${key}`;

    el.innerHTML =
      `<div class="tabs" role="tablist">${set.items.map((_, i) =>
        `<button type="button" role="tab" id="${tabId(i)}" aria-controls="${panelId}" aria-selected="${i === 0}" tabindex="${i ? -1 : 0}"></button>`).join('')}</div>
      <div class="show-stage"><div class="disc"></div><div class="phone${set.phoneClass}"><span class="frame"><span class="scr">${set.items.map((it, i) => screenImg(it[1], i === 0)).join('')}</span></span></div></div>
      <div class="show-copy" role="tabpanel" id="${panelId}" aria-labelledby="${tabId(0)}" tabindex="0"></div>`;

    const tablist = $('.tabs', el), tabs = $$('[role=tab]', el), imgs = $$('img', el), copy = $('.show-copy', el);
    const blk = el.closest('.blk');
    let current = 0, timer = 0, userPicked = false, pinned = false;

    // Every tab's copy is rendered (per language) into the same grid cell and only the current one
    // (.on) is visible, so the panel keeps the height of the longest and the page below does not jump.
    const showCopy = () => [...copy.children].forEach((c, i) => c.classList.toggle('on', i === current));
    const fillCopy = () => {
      copy.innerHTML = set.items.map((_, i) => {
        const bullets = ['b1', 'b2', 'b3'].filter(b => has(keyOf(i, b)));
        return `<div><h3>${flat(keyOf(i, 'heading'))}</h3><ul>${bullets.map(b => `<li>${CHECK_ICON}<span>${t(keyOf(i, b))}</span></li>`).join('')}</ul></div>`;
      }).join('');
      showCopy();
    };
    const relabel = () => {
      tablist.setAttribute('aria-label', t('ai.' + set.audience));
      tabs.forEach((tab, i) => {
        const label = flat(keyOf(i, 'label'));
        tab.textContent = label;
        imgs[i].alt = t(set.altKey).replace('{f}', label);
      });
      fillCopy();
    };

    const stop = () => { clearTimeout(timer); tabs.forEach(tab => tab.classList.remove('run')); };
    // Autoplay: the active tab's bar fills, then the next tab opens. Off after a user pick,
    // while pinned (scroll drives it), with reduced motion, or when the page is hidden.
    const arm = () => {
      stop();
      if (reduceMotion || userPicked || pinned || !el.offsetParent) return;
      void tabs[current].offsetWidth; // restart the CSS fill animation
      tabs[current].classList.add('run');
      timer = setTimeout(() => select((current + 1) % tabs.length), AUTOPLAY_MS);
    };
    const select = i => {
      current = i;
      tabs.forEach((tab, j) => { tab.setAttribute('aria-selected', j === i); tab.tabIndex = j === i ? 0 : -1; });
      copy.setAttribute('aria-labelledby', tabId(i));
      showOnly(imgs, i);
      copy.classList.add('swap');
      setTimeout(() => { showCopy(); copy.classList.remove('swap'); }, reduceMotion ? 0 : 180);
      if (innerWidth < 1000 && el.offsetParent) tablist.scrollTo({ left: tabs[i].offsetLeft - 20, behavior: 'smooth' });
      arm();
    };

    // Pinned mode: the block is tall and sticky; scroll progress through it picks the tab.
    const scrollSpan = () => blk.offsetHeight - innerHeight;
    const scrollToTab = i => scrollTo({ top: blk.getBoundingClientRect().top + scrollY + scrollSpan() * (i + 0.5) / tabs.length, behavior: 'smooth' });
    let ticking = false;
    addEventListener('scroll', () => {
      if (!pinned || ticking || !el.offsetParent) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        if (scrollSpan() <= 0) return;
        const progress = Math.min(0.999, Math.max(0, -blk.getBoundingClientRect().top / scrollSpan()));
        const i = Math.floor(progress * tabs.length);
        if (i !== current) select(i);
      });
    }, { passive: true });
    const updateMode = () => {
      pinned = Boolean(blk) && !reduceMotion && PINNED_QUERY.matches;
      blk?.classList.toggle('scrolly', pinned);
      arm();
    };
    PINNED_QUERY.addEventListener('change', updateMode);
    updateMode();

    const choose = i => {
      userPicked = true;
      select(i);
      if (pinned) scrollToTab(i);
      track('feature_select', { audience: set.audience, feature: set.items[i][0] });
    };
    tablist.addEventListener('click', e => {
      const tab = e.target.closest('[role=tab]');
      if (tab) choose(tabs.indexOf(tab));
    });
    // Arrow keys, Home and End move between tabs (automatic activation).
    tablist.addEventListener('keydown', e => {
      const i = tabs.indexOf(e.target.closest('[role=tab]'));
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : step ? (i + step + tabs.length) % tabs.length : -1;
      if (i < 0 || next < 0) return;
      e.preventDefault();
      choose(next);
      tabs[next].focus();
    });

    on('shifa:langchange', relabel);
    on('shifa:pagechange', e => (e.detail.page === set.audience ? arm() : stop()));
  }

  /* ---------- pricing tickets and testimonials (rendered from the tables) ---------- */

  const PLANS = [
    { id: 'basic', features: 5 },
    { id: 'pro', features: 9, className: ' pro', badge: true },
    { id: 'enterprise', features: 9, banner: true, custom: true },
  ];

  function initPricing() {
    const el = $('#tickets');
    if (!el) return;
    // English writes "$39"; de/ru/uz write "36 €". ru/uz keep the currency inside the amount
    // and leave the currency key empty, so join only the parts that exist.
    const price = id => {
      const amount = t(`pricing.${id}.amount`).trim(), currency = t(`pricing.${id}.currency`).trim();
      const value = lang === 'en' ? currency + amount : [amount, currency].filter(Boolean).join(' ');
      return `${value}<small>${t(`pricing.${id}.period`)}</small>`;
    };
    const ticket = plan => {
      const k = field => `pricing.${plan.id}.${field}`;
      const name = t(k('name')) + (plan.badge ? ` <span class="pill">${t(k('badge'))}</span>` : '');
      const banner = plan.banner ? `<p class="soft" style="max-width:44em">${t(k('banner'))}</p>` : '';
      const features = Array.from({ length: plan.features }, (_, i) => `<li>${CHECK_ICON}<span>${t(k('f' + (i + 1)))}</span></li>`).join('');
      return `<article class="ticket${plan.className || ''}" data-r><div class="main"><h3>${name}</h3>${banner}<ul>${features}</ul></div>` +
        `<div class="stub"><p class="price">${plan.custom ? t(k('amount')) : price(plan.id)}</p>` +
        `<a class="btn" href="#contact" data-go="about" data-scroll="contact" data-track="get_started_${plan.id}">${t(k('cta'))}</a></div></article>`;
    };
    on('shifa:langchange', () => { el.innerHTML = PLANS.map(ticket).join(''); });
  }

  const CLINIC_LOGOS = ['dr_mamurov', 'bellodente', 'billur_dent', 'safina_dent'];

  function initQuotes() {
    const el = $('#quotes');
    if (!el) return;
    on('shifa:langchange', () => {
      el.innerHTML = CLINIC_LOGOS.map((logo, i) => {
        const k = field => `testimonials.q${i + 1}.${field}`;
        return `<figure class="quote" data-r><blockquote>${t(k('text'))}</blockquote><figcaption>` +
          `<img src="assets/images/clinics/${logo}.webp" width="200" height="200" loading="lazy" alt="">` +
          `<span><b>${t(k('name'))}</b><span class="soft">${t(k('clinic'))}</span></span></figcaption></figure>`;
      }).join('');
    });
  }

  /* ---------- one feature on both phones (home) ---------- */

  // [feature id (analytics value), icon that travels along the connection]. The screenshots are the
  // data-cycle lists of the two phones in index.html, in the same order.
  const PAIR_FEATURES = [['booking', 'cal'], ['video', 'cam'], ['records', 'file']];
  const PAIR_AUTOPLAY_MS = 4500;

  function initPair() {
    const pair = $('#pair'), caption = $('#pair-cap'), icon = $('#pair-ico');
    if (!pair || !caption || !icon) return;
    const tabs = $$('#pair-tabs button'), screens = $$('.scr', pair).map(scr => $$('img', scr));
    let current = 0;
    const show = i => {
      current = i;
      tabs.forEach((tab, n) => tab.setAttribute('aria-pressed', n === i));
      caption.textContent = t(`pair.c${i + 1}`);
      icon.setAttribute('href', '#' + PAIR_FEATURES[i][1]);
      screens.forEach((imgs, side) => {
        showOnly(imgs, i);
        imgs[i].alt = t(side ? 'a11y.screen.doctor' : 'a11y.screen.patient').replace('{f}', tabs[i].textContent);
      });
    };
    on('shifa:langchange', () => show(current)); // also the first render: the tab labels come from applyLang()
    let autoplay = 0;
    tabs.forEach((tab, i) => tab.addEventListener('click', () => {
      clearInterval(autoplay);
      autoplay = -1; // a click before the phones are reached also keeps autoplay off
      show(i);
      track('feature_select', { audience: 'both', feature: PAIR_FEATURES[i][0] });
    }));
    // Once the phones are in view: .live starts the entrance and the connection animation (pair.css),
    // and the tabs start advancing, so every visitor sees the first feature first.
    const start = () => {
      pair.classList.add('live');
      if (reduceMotion || autoplay) return;
      autoplay = setInterval(() => {
        if (pair.offsetParent) show((current + 1) % tabs.length); // only while the home page is open
      }, PAIR_AUTOPLAY_MS);
    };
    if (reduceMotion || !('IntersectionObserver' in window)) { start(); return; }
    new IntersectionObserver((entries, io) => {
      if (!entries.some(e => e.isIntersecting)) return;
      io.disconnect();
      start();
    }, { threshold: 0.3 }).observe(pair);
  }

  /* ---------- Shifa AI chat (home): cycles the three examples ---------- */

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
      if (ring.offsetParent && Date.now() > holdUntil) setStep((index + 1) % steps.length);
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
    $$('.hero-art,.show-stage,.pair figure').forEach(stage => {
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
      $$('.blk', $('#p-' + e.detail.page)).forEach(blk => {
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
      $$('.links a').forEach(a => (a.dataset.go === page ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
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
    for (const init of [initTheme, initPhones, initShowcases, initPricing, initQuotes, initPair, initChat, initTwinHotspots, initProposal,
      initCycle, initLegal, initContactForm, initNextBands, initTilt, initPageImages, initEntrances, initConsent, initTracking]) {
      try { init(); } catch (err) { console.error(err); }
    }
    // Show the first page once its language is rendered, so the hero animates real text.
    try { await initLanguage(); } catch (err) { console.error(err); }
    initRouter();
  }

  document.addEventListener('DOMContentLoaded', main);
})();
