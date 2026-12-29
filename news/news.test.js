'use strict';
const test = require('node:test'), assert = require('node:assert');
const { parse, merge } = require('./fetch.js');
const item = (title, source, date) => `<item><title>${title} - ${source}</title><link>https://news.google.com/a?x=1&amp;y=2</link><pubDate>${date}</pubDate><source url="https://x.th">${source}</source></item>`;
test('news: headlines are read without the publisher at the end, off-topic and repeated ones dropped, newest first', () => {
  const day = 'Mon, 28 Dec 2026 08:00:00 GMT', now = Date.parse('2026-12-29');
  const got = parse('<rss>' + item('การ์ดโปเกมอน &quot;ใหม่&quot;', 'ข่าวสด', 'Sun, 27 Dec 2026 08:00:00 GMT') + item('Pokémon TCG ชุดใหม่', 'A &amp; B', day) + item('โปเกมอนภาคใหม่', 'C', day) + item('Pokémon TCG news', 'D', day) + '</rss>');
  assert.strictEqual(got[0].title, 'การ์ดโปเกมอน "ใหม่"'); assert.strictEqual(got[0].link, 'https://news.google.com/a?x=1&y=2');
  const all = merge(got, [got[0]], now);
  assert.deepStrictEqual(all.map((x) => x.source), ['A & B', 'ข่าวสด']);
  assert.deepStrictEqual(merge(got, [], now + 400 * 864e5), []);
});
