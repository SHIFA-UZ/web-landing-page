// Translates 404.html into the saved language (external file: the CSP blocks inline scripts).
var t = {
  de: { title: 'Seite nicht gefunden', message: 'Die gesuchte Seite existiert nicht oder wurde verschoben.', btn: 'Zurück zu SHIFA' },
  uz: { title: 'Sahifa topilmadi', message: 'Siz qidirayotgan sahifa mavjud emas yoki koʻchirilgan.', btn: 'SHIFA ga qaytish' },
  ru: { title: 'Страница не найдена', message: 'Страница, которую вы ищете, не существует или была перемещена.', btn: 'Вернуться на SHIFA' }
};
try {
  var lang = localStorage.getItem('shifa-lang');
  if (lang && t[lang]) {
    document.documentElement.lang = lang;
    document.getElementById('title').textContent = t[lang].title;
    document.getElementById('message').textContent = t[lang].message;
    document.getElementById('btn').textContent = t[lang].btn;
  }
} catch(e) {}
