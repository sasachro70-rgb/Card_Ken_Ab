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

  /* Files of the app itself. The one-file version on a computer reads them from the web. */
  const files = {};
  const file = (name) => (files[name] = files[name] || fetch((location.protocol === 'file:' ? 'https://sasachro70-rgb.github.io/Card_Ken_Ab/' : '') + name, { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status)))).catch(() => { delete files[name]; return null; }));
  const known = () => file('look/reprints.json');
  /* Card lists that TCGdex lacks, and how complete each set is. */
  const more = async () => (await file('look/extra.json')) || { sets: {}, short: {} };
  /* The picture of the same card in another set, where the card has none of its own. */
  const drawn = (c, k) => { const p = k && k.art && k.art[c.id]; return p && !c.image ? Object.assign({}, c, { image: 'https://assets.tcgdex.net/en/' + p }) : c; };
  const listed = (id, s) => s.cards.map(([n, name]) => ({ id: id + '-' + n, localId: n, name }));

  const enc = encodeURIComponent;
  const setCache = {};

  async function sets(lang) {
    const list = (await getJSON(API + lang + '/sets')) || [];
    /* CS… are Chinese sets that TCGdex lists by mistake, under another set's name and without cards; SM1+ and the like are empty doubles of SM1p. */
    let real = list.filter((s) => s && s.id && !C.isPocketId(s.id) && !(lang !== 'en' && /^(CS\d|CSA$|SM\d\+$)/i.test(s.id))).reverse();
    const own = (await more()).sets[lang] || {}, have = new Set(real.map((s) => s.id));
    const add = Object.keys(own).filter((id) => !have.has(id)).map((id) => ({ id, name: own[id].name, serie: own[id].serie, cardCount: { official: own[id].cards.length, total: own[id].cards.length } }));
    real = add.filter((s) => own[s.id].first).concat(real, add.filter((s) => !own[s.id].first));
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
        const one = async (id) => { const s = await getJSON(API + lang + '/sets/' + enc(id)); return (s && s.cards) || []; };
        const [base, k, x, ...rest] = await Promise.all([one(setId), known(), more(), ...((lang === 'en' && C.FAMILY[setId]) || { more: [] }).more.map(async ([id, fits]) => (await one(id)).filter((c) => fits(c.localId)))]);
        const seen = new Set(base.map((c) => C.normNumber(c.localId))), own = (x.sets[lang] || {})[setId];
        const all = base.concat(...rest, own ? listed(setId, own).filter((c) => !seen.has(C.normNumber(c.localId))) : []).map((c) => drawn(c, k));
        if (!k || !x.sets[lang]) return C.filterCards(all, q); /* not the whole story: do not remember it */
        setCache[key] = all;
      }
      cards = setCache[key];
    } else {
      cards = (await getJSON(API + lang + '/cards?name=' + enc(q.name))) || [];
      if (lang === 'en') cards = C.EXTRA.flatMap(C.extraCards).concat(cards);
      const [k, x] = await Promise.all([known(), more()]), seen = new Set(cards.map((c) => c.id)), own = x.sets[lang] || {};
      cards = cards.concat(Object.keys(own).flatMap((id) => listed(id, own[id])).filter((c) => !seen.has(c.id))).map((c) => drawn(c, k));
    }
    return C.filterCards(cards, q);
  }

  async function card(lang, id) {
    /* A set that is only known here has no live price: the person types it. */
    const own = extra(lang, id.slice(0, id.lastIndexOf('-'))), mine = own && C.extraCards(own).find((c) => c.id === id);
    if (mine) return { apiId: id, lang, name: mine.name, set: own.name, setId: own.id, setTotal: own.cardCount.total, rarity: '', category: 'Pokemon', number: mine.localId, image: C.safeImage(mine.image), prices: [] };
    const c = await getJSON(API + lang + '/cards/' + enc(id));
    if (!c) {
      const set = id.slice(0, id.lastIndexOf('-')), own = ((await more()).sets[lang] || {})[set], one = own && listed(set, own).find((x) => x.id === id); if (!one) return null;
      return { apiId: id, lang, name: one.name, set: own.name, setId: set, setTotal: own.cards.length, rarity: '', category: '', number: one.localId, image: null, prices: [] };
    }
    return {
      apiId: c.id, lang, name: c.name, set: (c.set && c.set.name) || '', setId: (c.set && c.set.id) || null, setTotal: (c.set && c.set.cardCount && c.set.cardCount.total) || null, rarity: c.rarity && c.rarity !== 'None' ? c.rarity : '', category: c.category || '', number: String(c.localId || ''),
      image: C.safeImage(drawn(c, await known()).image), prices: C.priceOptions(c.pricing),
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

  window.CardsApi = { known, more, sets, search, card, scan, rates };
})();
