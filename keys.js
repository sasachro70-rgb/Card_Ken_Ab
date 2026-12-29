/* Used by i18n.test.js: every Thai text the page can show, as translation keys. */
'use strict';
const fs = require('fs'), path = require('path');
const TH = /[ก-๙]/;
module.exports = function keys() {
  const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
  const out = [], ui = read('ui.js'), html = read('index.html').split('<body>')[1];
  for (const m of ui.matchAll(/\bt\('([^'\n]*)'\)/g)) out.push(m[1]);
  for (let i = ui.indexOf('T`'); i >= 0; i = ui.indexOf('T`', i + 2)) {
    let j = i + 2, key = '', n = 0;
    while (ui[j] !== '`') {
      if (ui.startsWith('${', j)) { let depth = 1; j += 2; while (depth) { if (ui[j] === '{') depth++; if (ui[j] === '}') depth--; j++; } key += '{' + n++ + '}'; } else key += ui[j++];
    }
    out.push(key); i = j - 1;
  }
  for (const m of html.matchAll(/>([^<>]+)</g)) out.push(m[1].trim());
  for (const m of html.matchAll(/(?:placeholder|aria-label)="([^"]*)"/g)) out.push(m[1]);
  for (const m of read('core.js').matchAll(/'([^'\n]*)'/g)) out.push(m[1]);
  return [...new Set(out.filter((k) => TH.test(k)))];
};
