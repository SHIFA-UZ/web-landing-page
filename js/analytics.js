// Consent-gated Google Analytics for Firebase (GA4). Full description: docs/ANALYTICS.md.
//
// Nothing here touches the network until the visitor opts in AND js/firebase-config.js holds a
// complete config. Every public function swallows its own errors, so analytics can never break the page.
// The SDK never sees the raw URL or referrer: see "URLs sent to Google" below.
//
//   window.ShifaAnalytics.init()              idempotent; loads Firebase if consent is stored
//   window.ShifaAnalytics.setConsent(bool)    persists the choice; true loads + enables, false disables
//   window.ShifaAnalytics.hasDecision()       true when the banner need not be shown
//   window.ShifaAnalytics.track(name, params) allow-listed events only; no-op without consent
(function () {
  'use strict';

  // Pinned Firebase JS SDK (modular CDN build). Bump deliberately and re-test (docs/ANALYTICS.md).
  const SDK_BASE = 'https://www.gstatic.com/firebasejs/13.2.0/';

  // Stored decision. The key predates this file: the old banner wrote 'accepted' ("Got it" on a
  // notice that said there was no tracking) or 'declined'. 'accepted' is therefore NOT consent to
  // analytics and counts as "no decision", so the new banner asks again. 'declined' stays a decline.
  const STORAGE_KEY = 'shifa-cookies';
  const GRANTED = 'granted';
  const DENIED = 'denied';
  const LEGACY_DENIED = 'declined';

  const QUEUE_LIMIT = 50;          // events kept while the SDK loads; later ones are dropped
  const MAX_VALUE_LENGTH = 100;    // GA4 limit for event parameter values
  const COOKIE_MAX_AGE = 34128000; // 395 days (~13 months) instead of GA's default 2 years

  // Event catalogue: event name → the only parameters that may be sent with it.
  // Anything else is stripped. To add an event, add it here and to docs/ANALYTICS.md.
  const EVENTS = {
    page_view: ['page_id', 'page_title', 'language'],
    language_change: ['language'],
    theme_change: ['theme'],
    cta_click: ['cta', 'page_id'],
    feature_select: ['audience', 'feature'],
    booking_demo_slot: ['visit_type'],
    twin_proposal: ['action'],
    contact_form_submit: ['result']
  };

  // Test-only seam: tests/analytics.test.mjs sets this global before loading the file to stub the
  // SDK import. It is read once here and deleted, so nothing can swap the loader afterwards.
  const testHook = window.__SHIFA_ANALYTICS_TEST_HOOK__;
  try { delete window.__SHIFA_ANALYTICS_TEST_HOOK__; } catch (_) { /* ignore */ }
  const importModule = testHook && typeof testHook.importModule === 'function'
    ? testHook.importModule
    : (url) => import(url);

  let debug = false;
  try { debug = new URLSearchParams(location.search).get('debug_analytics') === '1'; } catch (_) { /* ignore */ }
  const log = (...args) => { if (debug) { try { console.debug('[analytics]', ...args); } catch (_) { /* ignore */ } } };

  let initialised = false;
  let choice = null;       // choice made on this page; wins over storage (which may be blocked)
  let state = 'idle';      // idle → loading → ready | disabled (no config) | failed (import/unsupported)
  let sdk = null;          // { analytics, logEvent, setConsent, setAnalyticsCollectionEnabled }
  let lastPageView = null; // last page_view seen before consent, sent once the visitor opts in
  const queue = [];

  // ---- decision -------------------------------------------------------------------------------

  function readStored() {
    try { return window.localStorage.getItem(STORAGE_KEY); } catch (_) { return null; }
  }

  function writeStored(value) {
    try { window.localStorage.setItem(STORAGE_KEY, value); } catch (_) { /* blocked: keep it in memory */ }
  }

  // Do Not Track / Global Privacy Control count as a decline until the visitor explicitly opts in.
  function privacySignal() {
    try {
      return navigator.globalPrivacyControl === true || navigator.doNotTrack === '1' || window.doNotTrack === '1';
    } catch (_) { return false; }
  }

  // true = granted, false = declined (explicitly or by browser signal), null = not asked yet.
  function decision() {
    if (choice !== null) return choice;
    const stored = readStored();
    if (stored === GRANTED) return true;
    if (stored === DENIED || stored === LEGACY_DENIED) return false;
    return privacySignal() ? false : null;
  }

  // ---- URLs sent to Google ----------------------------------------------------------------------

  // By default GA4 sends location.href (with any query string, which can carry an email address
  // from a link) and document.referrer (another site's full URL). Neither is ever read by the SDK
  // here: every hit carries this page_location (origin + path + '#<page id>', no query) and the
  // referrer's origin only. The page id comes from page_view and must look like one.
  const PAGE_ID = /^[a-z][a-z0-9-]{0,39}$/;
  let currentPageId = null; // last valid page_id passed with page_view, with or without consent

  function pageLocation(pageId) {
    const base = location.origin + location.pathname;
    return typeof pageId === 'string' && PAGE_ID.test(pageId) ? base + '#' + pageId : base;
  }

  function pageReferrer() {
    try {
      const origin = document.referrer ? new URL(document.referrer).origin : '';
      return origin === 'null' ? '' : origin;
    } catch (_) { return ''; }
  }

  // ---- config + loading -------------------------------------------------------------------------

  // Returns a clean copy of the config, or null if anything required is missing.
  function readConfig() {
    const c = window.SHIFA_FIREBASE_CONFIG;
    if (!c || typeof c !== 'object') return null;
    const required = ['apiKey', 'projectId', 'appId', 'measurementId'];
    const out = {};
    for (const key of required) {
      if (typeof c[key] !== 'string' || !c[key].trim()) return null;
      out[key] = c[key].trim();
    }
    if (typeof c.authDomain === 'string' && c.authDomain.trim()) out.authDomain = c.authDomain.trim();
    return out;
  }

  // The visitor can decline while the SDK loads. Checked after every await: initializeApp() and
  // initializeAnalytics() make the first requests to Google, so they must not run after a decline.
  function withdrawnWhileLoading() {
    if (decision() === true) return false;
    state = 'idle'; // a later opt-in on this page loads again (the modules are cached)
    log('consent withdrawn while loading: not initialised');
    return true;
  }

  async function load() {
    if (state !== 'idle') return;
    const config = readConfig();
    if (!config) {
      state = 'disabled';
      queue.length = 0;
      log('config incomplete: analytics stays off');
      return;
    }
    state = 'loading';
    log('loading Firebase SDK');
    try {
      const [appModule, fa] = await Promise.all([importModule(SDK_BASE + 'firebase-app.js'), importModule(SDK_BASE + 'firebase-analytics.js')]);
      if (withdrawnWhileLoading()) return;
      if (!(await fa.isSupported())) throw new Error('browser not supported');
      if (withdrawnWhileLoading()) return;
      // Consent Mode defaults, applied before the first hit. Only analytics storage follows the
      // visitor's choice (granted: checked just above); all advertising types stay denied.
      fa.setConsent({
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'granted',
        functionality_storage: 'denied',
        personalization_storage: 'denied',
        security_storage: 'denied'
      });
      const gtagConfig = {
        send_page_view: false,                  // hash routing: page_view is sent manually
        // Config-scoped, so they apply to every hit of this tag instead of location.href and
        // document.referrer (see "URLs sent to Google").
        page_location: pageLocation(currentPageId),
        page_referrer: pageReferrer(),
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
        cookie_expires: COOKIE_MAX_AGE
      };
      if (debug) gtagConfig.debug_mode = true;  // shows events in Firebase/GA DebugView
      const app = appModule.initializeApp(config, 'shifa-analytics');
      sdk = {
        analytics: fa.initializeAnalytics(app, { config: gtagConfig }),
        logEvent: fa.logEvent,
        setConsent: fa.setConsent,
        setAnalyticsCollectionEnabled: fa.setAnalyticsCollectionEnabled
      };
      state = 'ready';
      log('ready');
      queue.splice(0).forEach(([name, params]) => send(name, params));
    } catch (err) {
      state = 'failed';
      queue.length = 0;
      log('not loaded:', err && err.message ? err.message : err);
    }
  }

  // Switches a loaded SDK on or off for this page.
  function applyConsent(granted) {
    if (state !== 'ready') return;
    sdk.setConsent({ analytics_storage: granted ? 'granted' : 'denied' });
    sdk.setAnalyticsCollectionEnabled(sdk.analytics, granted);
  }

  function send(name, params) {
    sdk.logEvent(sdk.analytics, name, params);
  }

  // Deletes what analytics left on the device: the Google Analytics cookies (_ga, _ga_<id>, and the
  // legacy _gid/_gat) on this host and every parent domain, since GA's cookie_domain 'auto' writes
  // them on the widest one, and the Firebase IndexedDB databases (installation ID, heartbeat).
  // A database still open on this page is deleted as soon as the page closes it (on unload).
  function clearAnalyticsStorage() {
    try {
      for (const db of ['firebase-installations-database', 'firebase-heartbeat-database']) {
        window.indexedDB.deleteDatabase(db);
      }
    } catch (_) { /* no IndexedDB */ }
    try {
      const names = document.cookie.split(';')
        .map((c) => c.split('=')[0].trim())
        .filter((n) => /^(_ga($|_)|_gid$|_gat)/.test(n));
      if (!names.length) return;
      const parts = location.hostname.split('.');
      const domains = [''];
      for (let i = 0; i < parts.length - 1; i++) domains.push('; domain=.' + parts.slice(i).join('.'));
      for (const name of names) {
        for (const domain of domains) document.cookie = name + '=; Max-Age=0; path=/' + domain;
      }
      log('removed cookies', names);
    } catch (_) { /* ignore */ }
  }

  // ---- events -----------------------------------------------------------------------------------

  // Values that look like an email address or a phone number are dropped, as a last guard
  // against personal data reaching Google through a careless caller.
  function looksPersonal(value) {
    return value.includes('@') || /\d{7,}/.test(value.replace(/[\s().+-]/g, ''));
  }

  function sanitise(name, params) {
    if (!Object.hasOwn(EVENTS, name)) return null;
    const allowed = EVENTS[name];
    const out = {};
    if (!params || typeof params !== 'object') return out;
    for (const key of allowed) {
      let value = params[key];
      if (typeof value === 'number' && isFinite(value)) out[key] = value;
      else if (typeof value === 'boolean') out[key] = value;
      else if (typeof value === 'string') {
        value = value.trim().slice(0, MAX_VALUE_LENGTH);
        if (value && !looksPersonal(value)) out[key] = value;
      }
    }
    return out;
  }

  function enqueueOrSend(name, params) {
    if (state === 'ready') send(name, params);
    else if (state === 'idle' || state === 'loading') {
      if (queue.length < QUEUE_LIMIT) queue.push([name, params]);
    }
  }

  // ---- public API -------------------------------------------------------------------------------

  function init() {
    try {
      if (initialised) return;
      initialised = true;
      const d = decision();
      log('init, decision:', d);
      if (d === true) load();
      else if (d === false) clearAnalyticsStorage();
    } catch (err) { log('init failed', err); }
  }

  function setConsent(granted) {
    try {
      granted = granted === true;
      choice = granted;
      writeStored(granted ? GRANTED : DENIED);
      log('consent', granted ? GRANTED : DENIED);
      if (granted) {
        if (state === 'ready') applyConsent(true);
        else load();
        if (lastPageView) { enqueueOrSend('page_view', lastPageView); lastPageView = null; }
      } else {
        queue.length = 0;
        lastPageView = null;
        applyConsent(false);
        clearAnalyticsStorage();
      }
    } catch (err) { log('setConsent failed', err); }
  }

  function hasDecision() {
    try { return decision() !== null; } catch (_) { return false; }
  }

  function track(name, params) {
    try {
      const clean = sanitise(name, params);
      if (!clean) { log('rejected unknown event', name); return; }
      if (name === 'page_view') {
        if (typeof clean.page_id === 'string' && PAGE_ID.test(clean.page_id)) currentPageId = clean.page_id;
      }
      // Every event carries the page it happened on; without this GA keeps the URL from init.
      clean.page_location = pageLocation(name === 'page_view' ? clean.page_id : currentPageId);
      if (decision() !== true) {
        if (name === 'page_view') lastPageView = clean; // kept in memory only, never stored
        return;
      }
      log('event', name, clean);
      enqueueOrSend(name, clean);
    } catch (err) { log('track failed', err); }
  }

  window.ShifaAnalytics = Object.freeze({ init, setConsent, hasDecision, track });
})();
