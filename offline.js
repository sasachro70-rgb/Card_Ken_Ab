/* npm run offline → dist/Card_Ken_Ab.html, one file to open on a computer (without photo mode). */
'use strict';
const fs = require('fs'), path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
const html = read('index.html')
  .replace(/<link rel="(?:manifest|icon|apple-touch-icon)"[^>]*>\n/g, '')
  .replace(/<link rel="stylesheet" href="style\.css[^"]*">/, () => '<style>\n' + read('style.css') + '</style>')
  .replace(/<script src="([\w]+\.js)[^"]*"><\/script>/g, (m, f) => '<script>\n' + read(f) + '</script>');
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist', 'Card_Ken_Ab.html'), html);
