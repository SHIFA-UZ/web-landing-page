// Runs before first paint, before any other script (including analytics).
// 1. Marks JS as available and applies the theme, so there is no flash.
//    ?theme=light|dark (QA hook, not saved) wins over the saved choice in shifa-theme.
// 2. Drops every query parameter the site does not know from the address bar, so a link such as
//    /?email=someone@example.com never reaches an analytics service through the page URL.
// 3. First visit without ?lang= or a saved language: starts the country lookup (api.country.is) now,
//    while CSS and scripts still load. main.js waits briefly for it, so the first page renders in
//    the visitor's language instead of switching after the hero has played.
//    window.shifaCountry resolves to the upper-case country code, or '' on failure or after 3 s.
(function () {
  var root = document.documentElement;
  root.classList.add('js');

  var params = new URLSearchParams(location.search);
  var theme = params.get('theme');
  try {
    theme = theme || localStorage.getItem('shifa-theme');
  } catch (e) {}
  if (theme === 'dark' || theme === 'light') root.dataset.theme = theme;

  var ALLOWED = {
    lang: /^(en|de|ru|uz)$/,
    theme: /^(light|dark)$/,
    debug_analytics: /^1$/,
    utm_source: /^[\w .+-]{1,100}$/,
    utm_medium: /^[\w .+-]{1,100}$/,
    utm_campaign: /^[\w .+-]{1,100}$/
  };
  var clean = new URLSearchParams();
  params.forEach(function (value, key) {
    if (Object.prototype.hasOwnProperty.call(ALLOWED, key) && ALLOWED[key].test(value) && !clean.has(key)) clean.set(key, value);
  });
  var search = clean.toString();
  search = search ? '?' + search : '';
  if (search !== location.search) {
    try {
      history.replaceState(history.state, '', location.pathname + search + location.hash);
    } catch (e) {}
  }

  var saved = null;
  try {
    saved = localStorage.getItem('shifa-lang');
  } catch (e) {}
  if (!clean.has('lang') && !ALLOWED.lang.test(saved || '') && window.fetch) {
    window.shifaCountry = fetch('https://api.country.is', { signal: window.AbortSignal && AbortSignal.timeout ? AbortSignal.timeout(3000) : undefined })
      .then(function (res) { return res.json(); })
      .then(function (data) { return String(data.country || '').toUpperCase(); })
      .catch(function () { return ''; });
  }

  // Watchdog: main.js shows the first page. If it never arrives (blocked or failed download), the
  // body would stay hidden for good (base.css), so show a plain message instead.
  window.addEventListener('load', function () {
    setTimeout(function () {
      if (document.querySelector('.page.is-active')) return;
      root.classList.remove('js');
      var p = document.createElement('p');
      p.className = 'noscript';
      p.innerHTML = 'This page could not load. Please <a href="">reload</a>, or write to us at <a href="mailto:contact@shifa.uz">contact@shifa.uz</a>.';
      document.body.prepend(p);
    }, 3000);
  });
})();
