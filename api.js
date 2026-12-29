/* Live data: card prices from TCGdex (Cardmarket + TCGplayer, no key), exchange rates from Frankfurter (ECB) or open.er-api.com. */
(function () {
  'use strict';
  const C = window.CardsCore;
  const API = 'https://api.tcgdex.net/v2/';

  async function getJSON(url) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 20000);
    try {
      const r = await fetch(url, { signal: ctl.signal });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } finally { clearTimeout(t); }
  }

  const enc = encodeURIComponent;
  const setCache = {};

  async function sets(lang) {
    const list = (await getJSON(API + lang + '/sets')) || [];
    const real = list.filter((s) => s && s.id && !C.isPocketId(s.id)).reverse();
    return lang === 'en' ? C.EXTRA.filter((x) => !real.some((s) => s.name === x.name)).concat(real) : real;
  }

  const extra = (lang, setId) => (lang === 'en' && C.EXTRA.find((s) => s.id === setId)) || null;

  async function search(lang, query, setId) {
    let q = C.parseQuery(query);
    let cards;
    if (extra(lang, setId)) cards = C.extraCards(extra(lang, setId));
    else if (setId) {
      const key = lang + '/' + setId;
      if (!setCache[key]) {
        const set = await getJSON(API + lang + '/sets/' + enc(setId));
        setCache[key] = (set && set.cards) || [];
      }
      cards = setCache[key];
    } else {
      cards = (await getJSON(API + lang + '/cards?name=' + enc(q.name))) || [];
      if (lang === 'en') cards = C.EXTRA.flatMap(C.extraCards).concat(cards);
    }
    return C.filterCards(cards, q);
  }

  async function card(lang, id) {
    /* A set that is only known here has no live price: the person types it. */
    const own = extra(lang, id.slice(0, id.lastIndexOf('-'))), mine = own && C.extraCards(own).find((c) => c.id === id);
    if (mine) return { apiId: id, lang, name: mine.name, set: own.name, setId: own.id, setTotal: own.cardCount.total, rarity: '', category: 'Pokemon', number: mine.localId, image: C.safeImage(mine.image), prices: [] };
    const c = await getJSON(API + lang + '/cards/' + enc(id));
    if (!c) return null;
    return {
      apiId: c.id, lang, name: c.name, set: (c.set && c.set.name) || '', setId: (c.set && c.set.id) || null, setTotal: (c.set && c.set.cardCount && c.set.cardCount.total) || null, rarity: c.rarity && c.rarity !== 'None' ? c.rarity : '', category: c.category || '', number: String(c.localId || ''),
      image: C.safeImage(c.image), prices: C.priceOptions(c.pricing),
    };
  }

  /* Every card of one set with its price. TCGdex has no bulk price call, so this is one small request per card, six at a time. */
  async function scan(lang, setId, progress, stopped) {
    const queue = (await search(lang, '', setId)).slice(), total = queue.length, out = [];
    let failed = 0, done = 0;
    const worker = async () => {
      while (queue.length && !stopped()) {
        const b = queue.shift();
        try { const c = await card(lang, b.id); if (c) out.push(c); } catch (e) { failed++; }
        progress(++done, total);
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    return { cards: out, failed, total };
  }

  async function rates() {
    try {
      const r = await getJSON('https://api.frankfurter.dev/v1/latest?base=EUR&symbols=USD,THB,SEK');
      if (r && r.rates && r.rates.USD && r.rates.THB && r.rates.SEK) return { USD: r.rates.USD, THB: r.rates.THB, SEK: r.rates.SEK };
    } catch (e) { /* try the second source */ }
    const r = await getJSON('https://open.er-api.com/v6/latest/EUR');
    if (!r || !r.rates || !r.rates.THB || !r.rates.USD) throw new Error('no rates');
    return { USD: r.rates.USD, THB: r.rates.THB, SEK: r.rates.SEK };
  }

  window.CardsApi = { sets, search, card, scan, rates };
})();
