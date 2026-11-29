// Runs before first paint, before any other script (including analytics).
// 1. Marks JS as available and applies the theme, so there is no flash.
//    ?theme=light|dark (QA hook, not saved) wins over the saved choice in shifa-theme.
// 2. Drops every query parameter the site does not know from the address bar, so a link such as
//    /?email=someone@example.com never reaches an analytics service through the page URL.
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
    utm_source: /^[\w.-]{1,64}$/,
    utm_medium: /^[\w.-]{1,64}$/,
    utm_campaign: /^[\w.-]{1,64}$/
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
})();
