// Dependency-free checks for js/analytics.js. Run: node tests/analytics.test.mjs
// Loads the script into a fake browser global (vm context) with a stubbed Firebase SDK.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const SOURCE = readFileSync(fileURLToPath(new URL('../js/analytics.js', import.meta.url)), 'utf8');
const CONFIG = { apiKey: 'k', authDomain: '', projectId: 'p', appId: '1:2:web:3', measurementId: 'G-TEST' };
const tick = () => new Promise((r) => setImmediate(r));

function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), map };
}

// A cookie jar that understands "name=value" and "Max-Age=0" (delete), ignoring path/domain.
function makeDocument(cookies = {}) {
  const jar = new Map(Object.entries(cookies));
  return {
    jar,
    get cookie() { return [...jar].map(([k, v]) => `${k}=${v}`).join('; '); },
    set cookie(str) {
      const [pair, ...attrs] = str.split(';');
      const [name, value] = pair.split('=');
      if (attrs.some((a) => /max-age=0/i.test(a.trim()))) jar.delete(name.trim());
      else jar.set(name.trim(), value);
    }
  };
}

// Fake SDK that records every call in order. `supported` may be a promise, to hold isSupported().
function makeSdk({ supported = true } = {}) {
  const calls = [];
  const analytics = { id: 'analytics' };
  const app = {
    initializeApp: (cfg, name) => { calls.push(['initializeApp', cfg, name]); return { cfg }; }
  };
  const fa = {
    isSupported: async () => supported,
    setConsent: (c) => calls.push(['setConsent', c]),
    initializeAnalytics: (a, opts) => { calls.push(['initializeAnalytics', opts]); return analytics; },
    logEvent: (inst, name, params) => { assert.equal(inst, analytics); calls.push(['logEvent', name, params]); },
    setAnalyticsCollectionEnabled: (inst, on) => calls.push(['setAnalyticsCollectionEnabled', on])
  };
  return { calls, modules: { 'firebase-app.js': app, 'firebase-analytics.js': fa } };
}

// Builds a fresh page. `importFails` makes the dynamic import reject. The default URL carries an
// email address in the query string, which must never reach the SDK.
const HREF_QUERY = '?email=alice@example.com&ref=newsletter';
function page({ config = CONFIG, storage = makeStorage(), cookies = {}, nav = {}, search = HREF_QUERY, referrer = '', sdk = makeSdk(), importFails = false } = {}) {
  const imports = [];
  const debugLines = [];
  const win = {
    SHIFA_FIREBASE_CONFIG: config,
    navigator: { ...nav },
    location: { search, hostname: 'www.shifa.uz', origin: 'https://www.shifa.uz', pathname: '/', href: 'https://www.shifa.uz/' + search + '#contact', hash: '#contact' },
    document: Object.assign(makeDocument(cookies), { referrer }),
    console: { debug: (...a) => debugLines.push(a.join(' ')), error: console.error, log: console.log },
    URLSearchParams,
    URL,
    indexedDB: { deleted: [], deleteDatabase(name) { this.deleted.push(name); } },
    __SHIFA_ANALYTICS_TEST_HOOK__: {
      importModule: async (url) => {
        imports.push(url);
        if (importFails) throw new Error('network');
        return sdk.modules[url.split('/').pop()];
      }
    }
  };
  if (storage === 'blocked') {
    Object.defineProperty(win, 'localStorage', { get() { throw new Error('SecurityError'); } });
  } else {
    win.localStorage = storage;
  }
  win.window = win;
  vm.createContext(win);
  vm.runInContext(SOURCE, win);
  return { win, api: win.ShifaAnalytics, imports, sdk, debugLines, storage };
}

// Objects created inside the vm context have other prototypes; compare them as plain JSON.
const plain = (x) => JSON.parse(JSON.stringify(x));
const events = (sdk) => plain(sdk.calls.filter((c) => c[0] === 'logEvent').map((c) => [c[1], c[2]]));
const calls = (sdk, name) => sdk.calls.filter((c) => c[0] === name);
const HOME = 'https://www.shifa.uz/#home';
const ROOT = 'https://www.shifa.uz/'; // no page_view yet
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('test hook is consumed and the API is frozen', () => {
  const p = page();
  assert.equal(p.win.__SHIFA_ANALYTICS_TEST_HOOK__, undefined);
  assert.ok(Object.isFrozen(p.api));
  assert.deepEqual(Object.keys(p.api).sort(), ['hasDecision', 'init', 'setConsent', 'track']);
});

test('inert with empty config, even after consent', async () => {
  const p = page({ config: { apiKey: '', authDomain: '', projectId: '', appId: '', measurementId: '' } });
  p.api.init();
  p.api.track('page_view', { page_id: 'home' });
  p.api.setConsent(true);
  p.api.track('cta_click', { cta: 'download' });
  await tick();
  assert.equal(p.imports.length, 0);
  assert.equal(p.sdk.calls.length, 0);
  assert.equal(p.storage.getItem('shifa-cookies'), 'granted');
});

test('missing config object is inert too', async () => {
  const p = page({ config: null, storage: makeStorage({ 'shifa-cookies': 'granted' }) });
  p.api.init();
  await tick();
  assert.equal(p.imports.length, 0);
});

test('no load without consent', async () => {
  const p = page();
  p.api.init();
  p.api.track('page_view', { page_id: 'home' });
  await tick();
  assert.equal(p.imports.length, 0);
  assert.equal(p.api.hasDecision(), false);
});

test('stored consent loads on init with denied-by-default Consent Mode', async () => {
  const p = page({ storage: makeStorage({ 'shifa-cookies': 'granted' }) });
  assert.equal(p.api.hasDecision(), true);
  p.api.init();
  p.api.init(); // idempotent
  await tick(); await tick();
  assert.deepEqual(p.imports.map((u) => u.split('/').slice(-2).join('/')), ['13.2.0/firebase-app.js', '13.2.0/firebase-analytics.js']);
  assert.ok(p.imports.every((u) => u.startsWith('https://www.gstatic.com/firebasejs/')));
  const consentIdx = p.sdk.calls.findIndex((c) => c[0] === 'setConsent');
  const initIdx = p.sdk.calls.findIndex((c) => c[0] === 'initializeAnalytics');
  assert.ok(consentIdx >= 0 && consentIdx < initIdx, 'consent default is set before initializeAnalytics');
  const consent = p.sdk.calls[consentIdx][1];
  assert.equal(consent.analytics_storage, 'granted');
  for (const k of ['ad_storage', 'ad_user_data', 'ad_personalization', 'functionality_storage', 'personalization_storage', 'security_storage']) {
    assert.equal(consent[k], 'denied', k);
  }
  const cfg = p.sdk.calls[initIdx][1].config;
  assert.equal(cfg.send_page_view, false);
  assert.equal(cfg.allow_google_signals, false);
  assert.equal(cfg.allow_ad_personalization_signals, false);
  assert.equal(cfg.debug_mode, undefined);
  const appCfg = p.sdk.calls.find((c) => c[0] === 'initializeApp')[1];
  assert.equal('authDomain' in appCfg, false, 'empty optional fields are not passed');
});

test('events queue while loading and flush in order', async () => {
  const p = page();
  p.api.track('page_view', { page_id: 'home', page_title: 'Shifa', language: 'en' }); // before consent: remembered
  p.api.track('cta_click', { cta: 'ignored-before-consent' });                       // before consent: dropped
  p.api.setConsent(true);
  p.api.track('cta_click', { cta: 'download', page_id: 'home' });
  p.api.track('theme_change', { theme: 'dark' });
  assert.equal(events(p.sdk).length, 0, 'nothing sent before the SDK is ready');
  await tick(); await tick();
  assert.deepEqual(events(p.sdk), [
    ['page_view', { page_id: 'home', page_title: 'Shifa', language: 'en', page_location: HOME }],
    ['cta_click', { cta: 'download', page_id: 'home', page_location: HOME }],
    ['theme_change', { theme: 'dark', page_location: HOME }]
  ]);
  p.api.track('language_change', { language: 'de' });
  assert.deepEqual(events(p.sdk).at(-1), ['language_change', { language: 'de', page_location: HOME }], 'sent directly once ready');
});

test('queue is bounded', async () => {
  const p = page({ storage: makeStorage({ 'shifa-cookies': 'granted' }) });
  for (let i = 0; i < 80; i++) p.api.track('cta_click', { cta: 'c' + i });
  p.api.init();
  await tick(); await tick();
  const sent = events(p.sdk);
  assert.equal(sent.length, 50);
  assert.equal(sent[0][1].cta, 'c0');
  assert.equal(sent[49][1].cta, 'c49');
});

test('events after a navigation carry the new page, not the one from init', async () => {
  const p = page({ storage: makeStorage({ 'shifa-cookies': 'granted' }) });
  p.api.init();
  p.api.track('page_view', { page_id: 'home' });
  await tick(); await tick();
  p.api.track('page_view', { page_id: 'about' });
  p.api.track('contact_form_submit', { result: 'sent' });
  assert.deepEqual(events(p.sdk).at(-1), ['contact_form_submit', { result: 'sent', page_location: 'https://www.shifa.uz/#about' }]);
});

test('parameters are allow-listed and personal-looking values dropped', async () => {
  const p = page({ storage: makeStorage({ 'shifa-cookies': 'granted' }) });
  p.api.init();
  await tick(); await tick();
  p.api.track('contact_form_submit', { result: 'success', email: 'a@b.c', message: 'hello', name: 'X' });
  p.api.track('cta_click', { cta: 'x'.repeat(300), page_id: 'me@example.com' });
  p.api.track('feature_select', { audience: 'doctor', feature: '+49 30 1234 5678' });
  p.api.track('booking_demo_slot', { visit_type: { nested: true } });
  p.api.track('twin_proposal', 'not-an-object');
  p.api.track('made_up_event', { a: 1 });
  p.api.track('__proto__', {});
  p.api.track('constructor', {});
  p.api.track('toString', {});
  assert.deepEqual(events(p.sdk), [
    ['contact_form_submit', { result: 'success', page_location: ROOT }],
    ['cta_click', { cta: 'x'.repeat(100), page_location: ROOT }],
    ['feature_select', { audience: 'doctor', page_location: ROOT }],
    ['booking_demo_slot', { page_location: ROOT }],
    ['twin_proposal', { page_location: ROOT }]
  ]);
});

test('decline after accept disables collection and deletes GA cookies and Firebase IndexedDB', async () => {
  const p = page({ cookies: { _ga: 'GA1.1.1', _ga_TEST: 'GS1', 'shifa-x': 'keep' } });
  p.api.setConsent(true);
  await tick(); await tick();
  p.api.setConsent(false);
  assert.equal(p.storage.getItem('shifa-cookies'), 'denied');
  assert.deepEqual(plain(p.sdk.calls.slice(-2)), [
    ['setConsent', { analytics_storage: 'denied' }],
    ['setAnalyticsCollectionEnabled', false]
  ]);
  assert.deepEqual([...p.win.document.jar.keys()], ['shifa-x']);
  assert.deepEqual(plain(p.win.indexedDB.deleted), ['firebase-installations-database', 'firebase-heartbeat-database']);
  p.api.track('cta_click', { cta: 'after' });
  await tick();
  assert.equal(events(p.sdk).length, 0);
  p.api.setConsent(true); // change of mind on the same page
  assert.deepEqual(plain(p.sdk.calls.slice(-2)), [
    ['setConsent', { analytics_storage: 'granted' }],
    ['setAnalyticsCollectionEnabled', true]
  ]);
});

test('decline while the SDK modules load: Firebase is never initialised', async () => {
  const p = page();
  p.api.setConsent(true);
  p.api.track('cta_click', { cta: 'queued' });
  p.api.setConsent(false);
  for (let i = 0; i < 5; i++) await tick();
  assert.equal(p.imports.length, 2, 'the imports were already under way');
  assert.equal(calls(p.sdk, 'initializeApp').length, 0);
  assert.equal(calls(p.sdk, 'initializeAnalytics').length, 0);
  assert.equal(p.sdk.calls.length, 0, 'no SDK call at all, not even setConsent');
});

test('decline while isSupported() is pending: Firebase is never initialised', async () => {
  let supported;
  const sdk = makeSdk({ supported: new Promise((r) => { supported = r; }) });
  const p = page({ sdk });
  p.api.setConsent(true);
  await tick(); await tick(); // imports resolved, isSupported() still pending
  p.api.setConsent(false);
  supported(true);
  for (let i = 0; i < 5; i++) await tick();
  assert.equal(p.sdk.calls.length, 0);
});

test('accept, decline, accept while loading: initialised once, with the latest page', async () => {
  const p = page();
  p.api.track('page_view', { page_id: 'pricing' });
  p.api.setConsent(true);
  p.api.setConsent(false);
  p.api.setConsent(true);
  p.api.track('page_view', { page_id: 'about' });
  for (let i = 0; i < 5; i++) await tick();
  assert.equal(calls(p.sdk, 'initializeApp').length, 1);
  assert.equal(calls(p.sdk, 'initializeAnalytics').length, 1);
  assert.deepEqual(events(p.sdk), [['page_view', { page_id: 'about', page_location: 'https://www.shifa.uz/#about' }]]);

  // Accept, decline (loading stops), accept again later: loads again and initialises once.
  const q = page();
  q.api.setConsent(true);
  q.api.setConsent(false);
  for (let i = 0; i < 5; i++) await tick();
  assert.equal(q.sdk.calls.length, 0);
  q.api.setConsent(true);
  for (let i = 0; i < 5; i++) await tick();
  assert.equal(q.imports.length, 4);
  assert.equal(calls(q.sdk, 'initializeAnalytics').length, 1);
});

test('the SDK never gets the raw URL: sanitised page_location and page_referrer', async () => {
  const p = page({ referrer: 'https://mail.example.com/inbox?to=alice@example.com#msg' });
  p.api.track('page_view', { page_id: 'about', page_location: 'https://evil.example/?email=alice@example.com' });
  p.api.setConsent(true);
  for (let i = 0; i < 5; i++) await tick();
  p.api.track('page_view', { page_id: 'pricing' });
  p.api.track('page_view', { page_id: 'x?email=bob@example.com' }); // not a page id: no fragment
  const cfg = plain(calls(p.sdk, 'initializeAnalytics')[0][1].config);
  assert.equal(cfg.page_location, 'https://www.shifa.uz/#about');
  assert.equal(cfg.page_referrer, 'https://mail.example.com');
  assert.equal(cfg.send_page_view, false);
  assert.deepEqual(events(p.sdk).map(([, e]) => e.page_location), [
    'https://www.shifa.uz/#about', 'https://www.shifa.uz/#pricing', 'https://www.shifa.uz/'
  ]);
  const everything = JSON.stringify(plain(p.sdk.calls));
  for (const leak of ['alice', 'bob', 'email', 'newsletter', 'evil', 'inbox', '?']) {
    assert.ok(!everything.includes(leak), 'no SDK call contains ' + leak);
  }
});

test('page_location without a page_view yet, and empty or opaque referrers', async () => {
  const p = page({ storage: makeStorage({ 'shifa-cookies': 'granted' }) });
  p.api.init();
  for (let i = 0; i < 5; i++) await tick();
  const cfg = calls(p.sdk, 'initializeAnalytics')[0][1].config;
  assert.equal(cfg.page_location, 'https://www.shifa.uz/', 'origin and path only, no query');
  assert.equal(cfg.page_referrer, '');
  for (const referrer of ['about:blank', 'not a url']) {
    const q = page({ referrer, storage: makeStorage({ 'shifa-cookies': 'granted' }) });
    q.api.init();
    for (let i = 0; i < 5; i++) await tick();
    assert.equal(calls(q.sdk, 'initializeAnalytics')[0][1].config.page_referrer, '', referrer);
  }
});

test('legacy stored values: declined = decision, accepted = ask again', async () => {
  const declined = page({ storage: makeStorage({ 'shifa-cookies': 'declined' }), cookies: { _ga: '1' } });
  assert.equal(declined.api.hasDecision(), true);
  declined.api.init();
  await tick();
  assert.equal(declined.imports.length, 0);
  assert.equal(declined.win.document.jar.size, 0, 'stale GA cookies removed on init after a decline');

  const accepted = page({ storage: makeStorage({ 'shifa-cookies': 'accepted' }) });
  assert.equal(accepted.api.hasDecision(), false, 'old "Got it" is not consent to analytics');
  accepted.api.init();
  await tick();
  assert.equal(accepted.imports.length, 0);
});

test('Do Not Track / GPC count as declined until an explicit opt-in', async () => {
  for (const nav of [{ doNotTrack: '1' }, { globalPrivacyControl: true }]) {
    const p = page({ nav });
    assert.equal(p.api.hasDecision(), true);
    p.api.init();
    p.api.track('page_view', { page_id: 'home' });
    await tick();
    assert.equal(p.imports.length, 0);
    assert.equal(p.storage.getItem('shifa-cookies'), null, 'the signal is not persisted');
    p.api.setConsent(true);
    await tick(); await tick();
    assert.equal(p.imports.length, 2);
    assert.deepEqual(events(p.sdk), [['page_view', { page_id: 'home', page_location: HOME }]]);
  }
});

test('nothing throws when storage is unavailable; choice lives for the page', async () => {
  const p = page({ storage: 'blocked' });
  assert.equal(p.api.hasDecision(), false);
  p.api.init();
  p.api.setConsent(true);
  assert.equal(p.api.hasDecision(), true);
  p.api.track('cta_click', { cta: 'x' });
  await tick(); await tick();
  assert.deepEqual(events(p.sdk), [['cta_click', { cta: 'x', page_location: ROOT }]]);
  p.api.setConsent(false);
  assert.equal(p.api.hasDecision(), true);
});

test('import failure and unsupported browsers are silent no-ops', async () => {
  const failed = page({ importFails: true });
  failed.api.setConsent(true);
  failed.api.track('cta_click', { cta: 'x' });
  await tick(); await tick();
  failed.api.track('cta_click', { cta: 'y' });
  failed.api.setConsent(false);
  failed.api.setConsent(true);
  assert.equal(failed.sdk.calls.length, 0);

  const unsupported = page({ sdk: makeSdk({ supported: false }) });
  unsupported.api.setConsent(true);
  await tick(); await tick();
  unsupported.api.track('cta_click', { cta: 'x' });
  assert.equal(unsupported.sdk.calls.length, 0);
});

test('debug flag enables GA debug mode and logs accepted events', async () => {
  const p = page({ search: '?debug_analytics=1&email=alice@example.com', storage: makeStorage({ 'shifa-cookies': 'granted' }) });
  p.api.init();
  await tick(); await tick();
  p.api.track('theme_change', { theme: 'light' });
  assert.equal(p.sdk.calls.find((c) => c[0] === 'initializeAnalytics')[1].config.debug_mode, true);
  assert.ok(p.debugLines.some((l) => l.includes('event theme_change')));
  const quiet = page();
  quiet.api.track('theme_change', { theme: 'light' });
  assert.equal(quiet.debugLines.length, 0);
});

let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); console.log('ok   ' + name); } catch (err) { failed++; console.log('FAIL ' + name + '\n     ' + (err.stack || err)); }
}
console.log(`\n${tests.length - failed}/${tests.length} passed`);
process.exitCode = failed ? 1 : 0;
