// Checks that every language table has exactly the keys English has.
// usage: node tools/check-i18n.mjs   (exit code 1 and a list when a table is out of sync)
import fs from 'node:fs';
import vm from 'node:vm';

const root = new URL('../js/', import.meta.url);
const files = ['translations.js', 'lang/de.js', 'lang/ru.js', 'lang/uz.js'];
// The files are plain browser scripts: run them together and return the global they build.
const src = files.map(f => fs.readFileSync(new URL(f, root), 'utf8')).join('\n;\n') + '\n;TRANSLATIONS';
const T = vm.runInNewContext(src);

const en = Object.keys(T.en);
let failed = false;
for (const lang of ['de', 'ru', 'uz']) {
  const keys = Object.keys(T[lang] || {});
  const missing = en.filter(k => !keys.includes(k));
  const extra = keys.filter(k => !(k in T.en));
  for (const [label, list] of [['missing', missing], ['not in English', extra]]) {
    if (!list.length) continue;
    failed = true;
    console.log(`${lang}: ${list.length} ${label}\n  ${list.join('\n  ')}`);
  }
}
console.log(failed ? 'i18n check FAILED' : `i18n check OK: ${en.length} keys in en, de, ru, uz`);
process.exit(failed ? 1 : 0);
