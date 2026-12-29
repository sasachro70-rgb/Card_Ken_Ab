/* node news/fetch.js – run twice a day by .github/workflows/news.yml. Collects Thai headlines about Pokémon cards in news/news.json.
   Only the headline, the publisher, the date and the link are kept; the article is read at the publisher. */
'use strict';
const fs = require('fs'), path = require('path');
const FILE = path.join(__dirname, 'news.json'), KEEP = 40, DAYS = 180;
const FEEDS = ['"การ์ดโปเกมอน" when:180d', '"การ์ดเกมโปเกมอน" OR "โปเกมอนเทรดดิ้งการ์ดเกม" when:180d', '"Pokémon TCG" OR "Pokemon TCG" when:180d']
  .map((q) => 'https://news.google.com/rss/search?hl=th&gl=TH&ceid=TH:th&q=' + encodeURIComponent(q));
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const plain = (s) => s.replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1').replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (m, h, d, n) => (h || d ? String.fromCodePoint(parseInt(h || d, h ? 16 : 10)) : ENTITY[n] || m)).replace(/\s+/g, ' ').trim();
function parse(xml) {
  const one = (s, tag) => plain((new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(s) || ['', ''])[1]);
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, s]) => {
    const source = one(s, 'source'), title = one(s, 'title'), at = Date.parse(one(s, 'pubDate'));
    return { title: source && title.endsWith(' - ' + source) ? title.slice(0, -source.length - 3) : title, source, link: one(s, 'link'), at };
  });
}
const about = (x) => /[ก-๙]/.test(x.title) && /โปเกมอน|โปเกม่อน|pok[eé]mon/i.test(x.title) && /การ์ด|tcg|card/i.test(x.title) && /^https:\/\//.test(x.link) && x.at > 0;
/* New and earlier headlines together: newest first, the same headline once. */
function merge(fresh, old, now) {
  const seen = new Set(), key = (x) => x.title.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
  return [...old, ...fresh].filter((x) => about(x) && x.at <= now + 864e5 && now - x.at < DAYS * 864e5 && !seen.has(key(x)) && seen.add(key(x))).sort((a, b) => b.at - a.at).slice(0, KEEP);
}
module.exports = { parse, about, merge };
if (require.main === module) (async () => {
  const got = await Promise.allSettled(FEEDS.map(async (u) => {
    const r = await fetch(u, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('HTTP ' + r.status);
    return parse(await r.text());
  }));
  for (const g of got) console.log(g.status === 'fulfilled' ? g.value.length + ' items' : String(g.reason));
  if (got.every((g) => g.status === 'rejected')) process.exit(1); /* keep what we have */
  let old = []; try { old = JSON.parse(fs.readFileSync(FILE, 'utf8')).items; } catch (e) { /* the first run */ }
  const items = merge(got.flatMap((g) => g.value || []), old, Date.now());
  console.log(items.length + ' kept'); if (JSON.stringify(items) !== JSON.stringify(old)) fs.writeFileSync(FILE, JSON.stringify({ at: Date.now(), items }, null, 1) + '\n');
})();
