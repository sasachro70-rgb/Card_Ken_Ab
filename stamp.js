/* npm run stamp – run after every change. Puts a version on each script and style address in index.html, so a browser
   never mixes files it remembers from an older version with a new page. */
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const at = (f) => path.join(__dirname, f);
const LINK = /(src|href)="((?:\w+)\.(?:js|css))(?:\?v=\w+)?"/g;
function stamped(html) {
  /* look.js is loaded by scan.js, with scan.js's own version. */
  const files = [...html.matchAll(LINK)].map((m) => m[2]).concat('look.js'), hash = crypto.createHash('sha256');
  for (const f of files) hash.update(fs.readFileSync(at(f)));
  const v = hash.digest('hex').slice(0, 10);
  return html.replace(LINK, (m, a, f) => `${a}="${f}?v=${v}"`);
}
module.exports = stamped;
if (require.main === module) fs.writeFileSync(at('index.html'), stamped(fs.readFileSync(at('index.html'), 'utf8')));
