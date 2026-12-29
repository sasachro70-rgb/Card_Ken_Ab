/* Pokémon pack profit/loss – calculations and data shapes. No DOM and no network here, so Node can test it. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CardsCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CURRENCIES = ['SEK', 'THB', 'EUR', 'USD'];
  const LANGS = ['en', 'ja', 'th'];
  const SOURCES = { cardmarket: 'Cardmarket', tcgplayer: 'TCGplayer' };

  const KINDS = ['ซองเดี่ยว', 'กล่อง', 'ชุดพิเศษ / ETB', 'อื่น ๆ'];
  const CATEGORIES = { Pokemon: 'โปเกมอน', Trainer: 'เทรนเนอร์', Energy: 'พลังงาน' };

  const positive = (v) => (typeof v === 'number' && isFinite(v) && v > 0 ? v : null);
  const first = (obj, keys) => {
    for (const k of keys) { const v = positive(obj[k]); if (v !== null) return v; }
    return null;
  };

  /* TCGdex `pricing` object → flat list of prices to choose from.
     Cardmarket's "-holo" columns are the foil/reverse printing; the plain columns are the card's ordinary printing.
     A marketplace writes 0 for "no data", so 0 is treated as missing. */
  function priceOptions(pricing) {
    const out = [];
    if (!pricing || typeof pricing !== 'object') return out;
    const cm = pricing.cardmarket;
    if (cm && typeof cm === 'object') {
      for (const [variant, s] of [['normal', ''], ['holo', '-holo']]) {
        const amount = first(cm, ['trend' + s, 'avg30' + s, 'avg7' + s, 'avg' + s, 'low' + s]);
        if (amount !== null) out.push({ source: 'cardmarket', variant, amount, currency: 'EUR', avg7: positive(cm['avg7' + s]), avg30: positive(cm['avg30' + s]), trend: positive(cm['trend' + s]) !== null });
      }
    }
    const tp = pricing.tcgplayer;
    if (tp && typeof tp === 'object') {
      for (const variant of Object.keys(tp)) {
        const p = tp[variant];
        if (!p || typeof p !== 'object') continue;
        const amount = first(p, ['marketPrice', 'midPrice', 'lowPrice']);
        if (amount !== null) out.push({ source: 'tcgplayer', variant, amount, currency: 'USD' });
      }
    }
    return out;
  }

  const keyOf = (o) => o.source + '|' + o.variant;

  function defaultChoice(options, preferred) {
    const o = options.find((x) => x.source === preferred) || options[0];
    return o ? keyOf(o) : null;
  }

  /* New prices from the API. If the chosen printing is gone, the last known prices stay – a refresh never turns a value into nothing. */
  function applyPrices(card, options, now) {
    if (!options.length) return false;
    if (card.choice && !options.some((o) => keyOf(o) === card.choice)) return false;
    card.prices = options;
    if (!card.choice) card.choice = defaultChoice(options);
    card.priceAt = now;
    return true;
  }

  /* rates = units of each currency per 1 EUR. null when a needed rate is unknown. */
  function convert(amount, from, to, rates) {
    if (from === to) return amount;
    const r = Object.assign({}, rates, { EUR: 1 });
    if (!positive(r[from]) || !positive(r[to])) return null;
    return (amount / r[from]) * r[to];
  }

  /* Price per copy: sold price, else the user's own price, else the marketplace price. */
  function unitPrice(card) {
    if (card.sold) return { kind: 'sold', amount: card.sold.amount, currency: card.sold.currency };
    if (card.manual) return { kind: 'manual', amount: card.manual.amount, currency: card.manual.currency };
    const o = (card.prices || []).find((x) => keyOf(x) === card.choice);
    return o ? { kind: 'market', amount: o.amount, currency: o.currency, source: o.source, variant: o.variant } : null;
  }

  /* Price now against the 7- or 30-day average, as a fraction (0.1 = up 10%). Only Cardmarket has averages, so a card
     priced by TCGplayer borrows the direction of the matching Cardmarket printing. Sold and self-priced cards have none. */
  function movement(card, days) {
    if (card.sold || card.manual) return null;
    const prices = card.prices || [];
    const chosen = prices.find((x) => keyOf(x) === card.choice);
    if (!chosen) return null;
    const cm = chosen.source === 'cardmarket' ? chosen
      : prices.find((x) => x.source === 'cardmarket' && x.variant === (/reverse/.test(chosen.variant) ? 'holo' : 'normal'));
    const before = cm && cm.trend ? positive(cm[days === 7 ? 'avg7' : 'avg30']) : null;
    return before === null ? null : cm.amount / before - 1;
  }
  const direction = (m) => (m === null ? 'none' : m >= 0.02 ? 'up' : m <= -0.02 ? 'down' : 'flat');

  /* The same for a group of cards, weighted by value. */
  function groupMovement(cards, days, cur, rates) {
    let now = 0, before = 0, up = 0, down = 0, covered = 0;
    for (const c of cards) {
      const m = movement(c, days), u = m === null ? null : unitPrice(c);
      const v = u && convert(u.amount * (c.qty || 1), u.currency, cur, rates);
      if (!v) continue;
      covered++; now += v; before += v / (1 + m);
      if (direction(m) === 'up') up++; else if (direction(m) === 'down') down++;
    }
    return covered ? { pct: now / before - 1, delta: now - before, now, up, down, covered } : null;
  }

  const purchaseCost = (p) => p.packs * p.pricePerPack + (p.extra || 0);

  function summarize(state, purchaseId) {
    const cur = state.currency, rates = state.rates;
    const s = { packs: 0, cost: 0, value: 0, sold: 0, copies: 0, unpriced: 0, unconverted: 0, sealed: 0, sealedUnpriced: 0 };
    for (const p of state.purchases) {
      if (purchaseId !== undefined && p.id !== purchaseId) continue;
      s.packs += p.packs;
      const c = convert(purchaseCost(p), p.currency, cur, rates);
      if (c === null) s.unconverted++; else s.cost += c;
      if (p.sealed) {
        s.sealed += p.sealed;
        const v = p.sealedPrice ? convert(p.sealed * p.sealedPrice, p.currency, cur, rates) : null;
        if (!p.sealedPrice) s.sealedUnpriced += p.sealed; else if (v !== null) s.value += v;
      }
    }
    for (const c of state.cards) {
      if (purchaseId !== undefined && c.purchaseId !== purchaseId) continue;
      s.copies += c.qty;
      const u = unitPrice(c);
      if (!u) { s.unpriced += c.qty; continue; }
      const v = convert(u.amount * c.qty, u.currency, cur, rates);
      if (v === null) { s.unconverted++; continue; }
      s.value += v;
      if (u.kind === 'sold') s.sold += v;
    }
    s.profit = s.value - s.cost;
    s.percent = s.cost > 0 ? (s.profit / s.cost) * 100 : null;
    s.costPerPack = s.packs ? s.cost / s.packs : null;
    s.valuePerPack = s.packs ? s.value / s.packs : null;
    return s;
  }

  /* "Charizard 4/102" → { name:'Charizard', number:'4' } */
  function parseQuery(q) {
    const words = String(q || '').trim().split(/\s+/).filter(Boolean);
    const m = words.length && /^#?([A-Za-z]{0,4}\d+[a-z]?)(?:\/\w+)?$/.exec(words[words.length - 1]);
    if (!m) return { name: words.join(' '), number: null };
    return { name: words.slice(0, -1).join(' '), number: m[1] };
  }
  const normNumber = (n) => String(n).toUpperCase().replace(/^([A-Z]*)0+(?=\d)/, '$1');

  /* TCG Pocket is a phone game: those cards cannot be pulled from a real pack. */
  const isPocketId = (id) => /^(?:[A-C]\d+[a-z]?|P-[A-C])(?:-|$)/.test(id);

  function filterCards(cards, parsed) {
    const real = cards.filter((c) => c && c.id && !isPocketId(c.id) && !/\/tcgp\//.test(c.image || ''));
    const name = parsed.name.toLowerCase();
    const named = name ? real.filter((c) => String(c.name).toLowerCase().includes(name)) : real;
    if (!parsed.number) return named;
    return named.filter((c) => normNumber(c.localId) === normNumber(parsed.number));
  }

  /* ---------- photo mode: what the text on a card says ---------- */
  /* "199/165" → number 199 in a set of 165. Text recognition mixes up O/0 and l/1, and may read the slash as 7 or 1, so
     every plausible reading is returned; the set sizes decide which one is real. */
  function readNumbers(text) {
    const out = [], seen = new Set();
    const digits = (t) => t.replace(/[Oo]/g, '0').replace(/[Il|]/g, '1');
    const add = (number, total) => { const k = number + '/' + total; if (!seen.has(k) && +total.replace(/\D/g, '') > 0) { seen.add(k); out.push({ number, total }); } };
    for (const m of String(text).matchAll(/((?:TG|GG|SV|RC)?)([\dOoIl|]{1,3})\s?\/\s?((?:TG|GG|SV|RC)?)([\dOoIl|]{2,3})(?![\dOo])/g)) add(m[1] + digits(m[2]), m[3] + digits(m[4]));
    for (const m of String(text).matchAll(/(?<!\d)(\d{3})[17](\d{3})(?!\d)/g)) add(m[1], m[2]);
    for (const m of String(text).matchAll(/(?<!\d)(\d{1,3})[17](\d{2,3})(?!\d)/g)) add(m[1], m[2]);
    return out;
  }
  /* Sets whose printed size is the total on the card. */
  const setsOfSize = (sets, total) => (/^\d+$/.test(total) ? sets.filter((s) => s.cardCount && s.cardCount.official === +total) : []);

  /* How much of the card's name is in the recognised text, 0–1. Tolerates misread letters. */
  function nameScore(name, text) {
    const clean = (t) => String(t).normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '');
    const n = clean(name), t = clean(text);
    if (n.length < 3) return n && t.startsWith(n) ? 0.5 : 0;
    let hit = 0;
    for (let i = 0; i < n.length - 1; i++) if (t.includes(n.slice(i, i + 2))) hit++;
    return hit / (n.length - 1);
  }

  /* The same printing pulled again raises the count instead of making a second row. */
  function sameCopy(cards, card) {
    if (!card.apiId || card.sold || card.manual) return null;
    return cards.find((c) => c.apiId === card.apiId && c.lang === card.lang && c.purchaseId === card.purchaseId && c.choice === card.choice && !c.sold && !c.manual) || null;
  }

  /* Binder order: one group per set, collector numbers rising. */
  function binder(cards) {
    const groups = new Map();
    for (const c of cards) {
      const key = c.setId ? c.lang + '/' + c.setId : 'x/' + c.set;
      if (!groups.has(key)) groups.set(key, { key, name: c.set, lang: c.lang, setId: c.setId, total: null, cards: [] });
      const g = groups.get(key); g.cards.push(c); if (c.setTotal) g.total = c.setTotal;
    }
    const num = new Intl.Collator('en', { numeric: true });
    const list = [...groups.values()].sort((a, b) => (a.name ? 0 : 1) - (b.name ? 0 : 1) || a.name.localeCompare(b.name));
    for (const g of list) {
      g.cards.sort((a, b) => num.compare(normNumber(a.number), normNumber(b.number)));
      g.unique = new Set(g.cards.map((c) => normNumber(c.number))).size;
    }
    return list;
  }

  const safeImage = (u) => (typeof u === 'string' && /^https:\/\/assets\.tcgdex\.net\/[\w./%-]+$/.test(u) ? u : null);

  const emptyState = () => ({
    version: 1, currency: 'SEK', source: 'cardmarket', lang: 'en', days: 30, scans: [], grouped: true,
    rates: {}, ratesAt: null, ratesManual: false, purchases: [], cards: [],
  });

  /* Anything from storage or a backup file passes through here, so a broken file can never break the page. */
  function normalize(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.purchases) || !Array.isArray(raw.cards)) return null;
    const s = emptyState();
    const str = (v, n) => (typeof v === 'string' ? v.slice(0, n || 200) : '');
    const cur = (v) => (CURRENCIES.includes(v) ? v : 'SEK');
    const num = (v) => (typeof v === 'number' && isFinite(v) && v >= 0 ? v : 0);
    const whole = (v) => Math.max(1, Math.floor(num(v)));
    const money = (m) => (m && typeof m === 'object' && typeof m.amount === 'number' && isFinite(m.amount) && m.amount >= 0
      ? { amount: m.amount, currency: cur(m.currency) } : null);
    s.currency = cur(raw.currency);
    if (SOURCES[raw.source]) s.source = raw.source;
    if (LANGS.includes(raw.lang)) s.lang = raw.lang;
    s.days = raw.days === 7 ? 7 : 30;
    s.grouped = raw.grouped !== false;
    for (const c of CURRENCIES) if (raw.rates && positive(raw.rates[c])) s.rates[c] = raw.rates[c];
    s.ratesAt = num(raw.ratesAt) || null;
    s.ratesManual = raw.ratesManual === true;
    const ids = new Set();
    const uid = (v, prefix) => {
      let id = str(v, 60);
      if (!id || ids.has(id)) { let i = 1; while (ids.has(prefix + i)) i++; id = prefix + i; }
      ids.add(id); return id;
    };
    for (const p of raw.purchases) {
      if (!p || typeof p !== 'object') continue;
      s.purchases.push({
        id: uid(p.id, 'p'), name: str(p.name) || 'ไม่มีชื่อ', date: /^\d{4}-\d\d-\d\d$/.test(p.date) ? p.date : '',
        packs: whole(p.packs), pricePerPack: num(p.pricePerPack), extra: num(p.extra), currency: cur(p.currency),
        kind: KINDS.includes(p.kind) ? p.kind : KINDS[0], setId: str(p.setId, 60) || null, setName: str(p.setName), lang: LANGS.includes(p.lang) ? p.lang : 'en',
        sealed: Math.min(whole(p.packs), Math.floor(num(p.sealed))), sealedPrice: positive(p.sealedPrice),
      });
    }
    const rounds = new Set(s.purchases.map((p) => p.id));
    for (const c of raw.cards) {
      if (!c || typeof c !== 'object') continue;
      const prices = (Array.isArray(c.prices) ? c.prices : []).filter((o) => o && SOURCES[o.source] && positive(o.amount) && CURRENCIES.includes(o.currency))
        .map((o) => ({ source: o.source, variant: str(o.variant, 60), amount: o.amount, currency: o.currency,
          ...(o.source === 'cardmarket' ? { avg7: positive(o.avg7), avg30: positive(o.avg30), trend: o.trend === true } : {}) }));
      s.cards.push({
        id: uid(c.id, 'c'), apiId: str(c.apiId, 60) || null, lang: LANGS.includes(c.lang) ? c.lang : 'en',
        name: str(c.name) || 'ไม่มีชื่อ', set: str(c.set), setId: str(c.setId, 60) || null, setTotal: Math.floor(num(c.setTotal)) || null, rarity: str(c.rarity, 60), category: CATEGORIES[c.category] ? c.category : '', number: str(c.number, 20), image: safeImage(c.image),
        qty: whole(c.qty), prices, choice: prices.some((o) => keyOf(o) === c.choice) ? c.choice : defaultChoice(prices),
        priceAt: num(c.priceAt) || null, manual: money(c.manual), sold: money(c.sold),
        purchaseId: rounds.has(c.purchaseId) ? c.purchaseId : null,
      });
    }
    for (const x of Array.isArray(raw.scans) ? raw.scans.slice(0, 60) : []) {
      if (!x || !LANGS.includes(x.lang) || !str(x.id, 60)) continue;
      const pct = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
      s.scans.push({ lang: x.lang, id: str(x.id, 60), name: str(x.name), at: num(x.at), p7: pct(x.p7), p30: pct(x.p30), eur: num(x.eur) });
    }
    return s;
  }

  /* What the picture comparison is worth. `list`: cards with `look` (0–1), best first.
     Cards that look almost the same (reprints, other languages) are told apart by the chosen set and the printed number. */
  const LOOK = { min: 0.74, near: 0.06, hint: 0.62 };
  /* Sets TCGdex does not have yet, English only. [number, name, original card with the same picture]; the original is left out where it is not known.
     McDonald's 2026 (printed code M26): numbers 1–5, 7 and 8 checked on real cards, the others from published lists. */
  const EXTRA = [{ id: 'mcd26', name: "McDonald's Collection 2026", serie: "McDonald's Collection", cardCount: { official: 15, total: 15 }, era: /^(sv|me|30th)/, cards: [
    ['001', 'Decidueye', 'sv/sv06.5/005'], ['002', 'Chandelure', 'sv/sv03/038'], ['003', 'Palafin', 'sv/sv03/062'], ['004', 'Pikachu', 'sv/sv05/051'], ['005', 'Mimikyu', 'me/me02/042'],
    ['006', 'Lucario'], ['007', 'Hawlucha', 'sv/sv01/118'], ['008', 'Tyranitar', 'sv/sv02/135'], ['009', 'Absol'], ['010', 'Zoroark'], ['011', 'Metagross'], ['012', 'Jirachi'], ['013', 'Eevee'], ['014', 'Snorlax'], ['015', 'Wooloo']] }];
  const extraCards = (set) => set.cards.map(([n, name, from]) => ({ id: set.id + '-' + n, localId: n, name, image: from ? 'https://assets.tcgdex.net/en/' + from : undefined, from: from ? from.split('/').slice(1).join('-') : null }));

  /* Sold as one set, but spread over several in the database: the Classic Collection and the foil energies come out of 30th Celebration packs. */
  const FAMILY = { '30th': { total: 199, more: [['30th-c', () => true], ['mee', (n) => +n >= 9 && +n <= 16]] } };
  const inSet = (setId, x) => x.set.id === setId || !!(FAMILY[setId] && FAMILY[setId].more.some(([id, fits]) => id === x.set.id && fits(x.localId)));
  /* Several Japanese sets have no pictures of their own: with Japanese chosen, the English card with the same picture stands for the Japanese one. */
  const japanese = (list, known) => list.flatMap((x) => {
    const ids = x.lang === 'en' && known && known.twin && known.twin[x.id]; if (!ids) return [x];
    return ids.map((id) => { const set = id.slice(0, id.lastIndexOf('-')); return Object.assign({}, x, { id, localId: id.slice(set.length + 1), lang: 'ja', name: known.names[id] || x.name, set: { id: set, name: known.sets[set] || set } }); });
  });

  /* What a shop has of this card. Rows are those of news/shop.json. */
  function offers(items, card) {
    const plain = (n) => normNumber(/^(swshp|smp)$/i.test(card.setId) ? String(n).replace(/^[A-Z]+/i, '') : n);
    if (!card.setId || !card.number) return [];
    return items.filter((x) => x[0] === card.lang && x[1].toLowerCase() === card.setId.toLowerCase() && plain(x[2]) === plain(card.number) && (card.lang !== 'en' || nameScore(card.name, x[3]) > 0.5)).sort((a, b) => a[7] - b[7]);
  }

  /* Cards that reuse the picture of card x. `known` is look/reprints.json. */
  function reprints(x, known, want) {
    if (x.lang !== 'en') return [];
    const make = (id, set, name) => ({ id, localId: id.slice(set.length + 1), lang: 'en', name: x.name, image: x.image, look: x.look, box: x.box, set: { id: set, name }, reprint: true }), out = [];
    for (const id of ((known && known.of) || {})[x.id] || []) {
      const set = id.slice(0, id.lastIndexOf('-')), ja = (known.names || {})[id], c = make(id, set, known.sets[set] || set);
      if (!ja) out.push(c); else if (want === 'ja') out.push(Object.assign(c, { lang: 'ja', name: ja }));
    }
    for (const s of EXTRA) for (const c of extraCards(s)) if (c.from ? c.from === x.id : c.name === x.name && s.era.test(x.id)) out.push(make(c.id, s.id, s.name));
    return out;
  }

  /* Cards on one page usually belong together: an open question is answered by the set that at least two certain cards share.
     The row is marked as a guess, because the person should check it. */
  function neighbours(rows) {
    const count = new Map(), key = (x) => x.lang + '/' + x.set.id;
    for (const r of rows) if (r.pick >= 0) { const k = key(r.list[r.pick]); count.set(k, (count.get(k) || 0) + 1); }
    for (const r of rows) {
      if (r.pick >= 0) continue;
      const fits = r.list.map((x, i) => [i, r.list[0].look - x.look < LOOK.near ? count.get(key(x)) || 0 : 0]).filter((x) => x[1] > 1).sort((a, b) => b[1] - a[1]);
      if (fits.length && (fits.length === 1 || fits[0][1] > fits[1][1])) { r.pick = fits[0][0]; r.guess = true; }
    }
    return rows;
  }

  function settle(list, { lang, setId, numbers, known, name }) {
    /* A weak picture (glare) counts only together with the name read off the card. The number alone makes it a suggestion, never certain. */
    let shaky = false; if (lang === 'ja') list = japanese(list, known);
    if (list[0] && list[0].look < LOOK.min) {
      const fair = list.filter((x) => x.look > LOOK.hint), named = name ? fair.filter((x) => nameScore(x.name, name) > 0.6) : [], nums = numbers.map((n) => normNumber(n.number));
      shaky = !named.length; list = named.length ? named : fair.slice(0, 4).filter((x) => [x, ...reprints(x, known, lang)].some((y) => nums.includes(normNumber(y.localId))));
    }
    const top = list[0]; if (!top) return { list: [], sure: false };
    let near = list.filter((x) => top.look - x.look < LOOK.near), numbered = false;
    const same = near.flatMap((x) => reprints(x, known, lang));
    /* The original stays first; its reprints follow at once. */
    if (same.length) near = [near[0], ...same, ...near.slice(1)];
    const only = (fits) => { const a = near.filter(fits); if (a.length) near = a; };
    const read = numbers.map((n) => normNumber(n.number));
    if (lang === 'ja' && near.some((x) => x.reprint)) only((x) => x.lang === 'ja');
    if (near.length > 1 && read.length) { only((x) => read.includes(normNumber(x.localId))); numbered = near.length === 1 && near[0].reprint; }
    if (near.length > 1 && setId) only((x) => inSet(setId, x));
    /* The chosen language decides only between equally good pictures. */
    if (near.length > 1 && near[0].lang === lang) only((x) => x.lang === lang || near[0].look - x.look < 0.02);
    const rest = list.filter((x) => !near.includes(x) && top.look - x.look < 0.15);
    /* A card that is not in the list at all still resembles something: a middling likeness must stand well clear of the rest. */
    const next = Math.max(0, ...rest.map((x) => x.look));
    return { list: near.concat(rest).slice(0, 12), sure: !shaky && near.length === 1 && (numbered || top.look >= 0.87 || (top.look >= 0.8 && top.look - next > 0.1)) };
  }
  return { FAMILY, inSet, offers, neighbours, LOOK, EXTRA, extraCards, reprints, settle, readNumbers, setsOfSize, nameScore, sameCopy, binder, normNumber, KINDS, CATEGORIES, movement, direction, groupMovement, CURRENCIES, LANGS, SOURCES, priceOptions, keyOf, defaultChoice, applyPrices, convert, unitPrice, purchaseCost, summarize,
    parseQuery, isPocketId, filterCards, safeImage, emptyState, normalize };
});
