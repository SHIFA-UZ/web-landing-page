// Runs before first paint: marks JS as available and applies the theme, so there is no flash.
// ?theme=light|dark (QA hook, not saved) wins over the saved choice in shifa-theme.
(function () {
  var root = document.documentElement;
  root.classList.add('js');
  var theme = new URLSearchParams(location.search).get('theme');
  try {
    theme = theme || localStorage.getItem('shifa-theme');
  } catch (e) {}
  if (theme === 'dark' || theme === 'light') root.dataset.theme = theme;
})();
