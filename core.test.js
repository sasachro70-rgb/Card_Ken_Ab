'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('./core.js');

// Shape copied from the TCGdex documentation (markets-prices).
const PRICING = {
  cardmarket: { updated: '2025-08-05T00:42:15.000Z', unit: 'EUR', avg: 0.08, low: 0.02, trend: 0.08, avg30: 0.08, 'low-holo': 0.03, 'trend-holo': 0.21 },
  tcgplayer: { updated: '2025-08-05T20:07:54.000Z', unit: 'USD', normal: { lowPrice: 0.02, midPrice: 0.17, marketPrice: 0.09 }, 'reverse-holofoil': { lowPrice: 0.09, marketPrice: 0.23 } },
};
const rates = { USD: 1.25, THB: 40, SEK: 10 };
const base = (o) => Object.assign(C.emptyState(), { rates, currency: 'THB' }, o);

test('prices from both marketplaces, metadata ignored', () => {
  assert.deepStrictEqual(C.priceOptions(PRICING).map((o) => [C.keyOf(o), o.amount, o.currency]), [
    ['cardmarket|normal', 0.08, 'EUR'], ['cardmarket|holo', 0.21, 'EUR'],
    ['tcgplayer|normal', 0.09, 'USD'], ['tcgplayer|reverse-holofoil', 0.23, 'USD']]);
  assert.deepStrictEqual(C.priceOptions({ cardmarket: null, tcgplayer: null }), []);
  assert.deepStrictEqual(C.priceOptions(undefined), []);
});

test('0 means no data and falls through to the next figure', () => {
  assert.strictEqual(C.priceOptions({ cardmarket: { trend: 0, avg30: 3 } })[0].amount, 3);
  assert.strictEqual(C.priceOptions({ cardmarket: { trend: 0 } }).length, 0);
});

test('currency conversion', () => {
  assert.strictEqual(C.convert(5, 'USD', 'THB', rates), 160);
  assert.strictEqual(C.convert(5, 'EUR', 'THB', rates), 200);
  assert.strictEqual(C.convert(5, 'THB', 'THB', {}), 5);
  assert.strictEqual(C.convert(5, 'USD', 'THB', {}), null);
});

test('profit and loss, in total and per round', () => {
  const s = base({
    purchases: [{ id: 'a', packs: 10, pricePerPack: 150, extra: 50, currency: 'THB' }, { id: 'b', packs: 2, pricePerPack: 5, extra: 0, currency: 'EUR' }],
    cards: [
      { qty: 2, purchaseId: 'a', prices: C.priceOptions({ cardmarket: { trend: 25 } }), choice: 'cardmarket|normal' },
      { qty: 1, purchaseId: 'b', prices: [], sold: { amount: 100, currency: 'THB' } },
      { qty: 3, purchaseId: null, prices: [], choice: null },
    ],
  });
  const t = C.summarize(s);
  assert.strictEqual(t.packs, 12);
  assert.strictEqual(t.cost, 1950);
  assert.strictEqual(t.value, 2100);
  assert.strictEqual(t.sold, 100);
  assert.strictEqual(t.profit, 150);
  assert.strictEqual(t.unpriced, 3);
  assert.strictEqual(C.summarize(s, 'a').profit, 450);
  assert.strictEqual(C.summarize(s, 'b').profit, -300);
});

test('no purchases: no percentage and no division by zero; missing rate is reported', () => {
  const t = C.summarize(base({}));
  assert.strictEqual(t.percent, null);
  assert.strictEqual(t.costPerPack, null);
  const u = C.summarize(base({ rates: {}, purchases: [{ id: 'a', packs: 1, pricePerPack: 5, currency: 'EUR' }] }));
  assert.strictEqual(u.unconverted, 1);
});

test('sold beats own price, own price beats market', () => {
  const c = { prices: C.priceOptions(PRICING), choice: 'tcgplayer|normal', manual: { amount: 9, currency: 'THB' }, sold: { amount: 7, currency: 'THB' } };
  assert.strictEqual(C.unitPrice(c).kind, 'sold');
  c.sold = null; assert.strictEqual(C.unitPrice(c).amount, 9);
  c.manual = null; assert.strictEqual(C.unitPrice(c).amount, 0.09);
});

test('a refresh without the chosen printing keeps the last known price', () => {
  const c = { prices: C.priceOptions(PRICING), choice: 'cardmarket|holo', priceAt: 1 };
  assert.strictEqual(C.applyPrices(c, [], 2), false);
  assert.strictEqual(C.applyPrices(c, C.priceOptions({ cardmarket: { trend: 1 } }), 2), false);
  assert.strictEqual(C.unitPrice(c).amount, 0.21);
  assert.strictEqual(C.applyPrices(c, C.priceOptions({ cardmarket: { 'trend-holo': 1 } }), 3), true);
  assert.strictEqual(C.unitPrice(c).amount, 1);
});

test('search text: name with collector number', () => {
  assert.deepStrictEqual(C.parseQuery('Charizard ex 006/165'), { name: 'Charizard ex', number: '006' });
  assert.deepStrictEqual(C.parseQuery('Porygon2'), { name: 'Porygon2', number: null });
  assert.deepStrictEqual(C.parseQuery('TG12'), { name: '', number: 'TG12' });
  const list = [{ id: 'sv03.5-006', localId: '006', name: 'Charizard ex' }, { id: 'sv03.5-199', localId: '199', name: 'Charizard ex' }, { id: 'A1-006', localId: '006', name: 'Charizard ex' }];
  assert.deepStrictEqual(C.filterCards(list, C.parseQuery('charizard 6')).map((c) => c.id), ['sv03.5-006']);
  assert.ok(C.isPocketId('P-A-001') && C.isPocketId('A1a') && !C.isPocketId('SV1a-001') && !C.isPocketId('base1-4'));
});

test('stored and imported data is cleaned', () => {
  assert.strictEqual(C.normalize(null), null);
  assert.strictEqual(C.normalize({ purchases: 1 }), null);
  const s = C.normalize({ currency: 'XXX', purchases: [{ id: 'a', packs: -4, pricePerPack: 'x' }], cards: [{ id: 'a', qty: 0, image: 'javascript:alert(1)', purchaseId: 'zzz' }, null] });
  assert.strictEqual(s.currency, 'SEK');
  assert.strictEqual(s.purchases[0].packs, 1);
  assert.strictEqual(s.cards.length, 1);
  assert.notStrictEqual(s.cards[0].id, 'a');
  assert.strictEqual(s.cards[0].image, null);
  assert.strictEqual(s.cards[0].purchaseId, null);
  assert.deepStrictEqual(C.normalize(JSON.parse(JSON.stringify(s))), s);
});

const CM = (trend, avg7, avg30, extra) => C.priceOptions({ cardmarket: Object.assign({ trend, avg7, avg30 }, extra) });
test('movement against the 7- and 30-day averages', () => {
  const c = { qty: 1, prices: CM(110, 220, 100), choice: 'cardmarket|normal' };
  assert.ok(Math.abs(C.movement(c, 30) - 0.1) < 1e-9);
  assert.strictEqual(C.movement(c, 7), -0.5);
  assert.strictEqual(C.movement(Object.assign({}, c, { sold: { amount: 1, currency: 'THB' } }), 30), null);
  assert.strictEqual(C.movement({ prices: CM(0, 5, 5), choice: 'cardmarket|normal' }, 30), null);
});
test('a TCGplayer price borrows the matching Cardmarket printing', () => {
  const prices = C.priceOptions({ cardmarket: { trend: 2, avg30: 1, 'trend-holo': 1, 'avg30-holo': 2 }, tcgplayer: { normal: { marketPrice: 9 }, 'reverse-holofoil': { marketPrice: 9 } } });
  assert.strictEqual(C.movement({ prices, choice: 'tcgplayer|normal' }, 30), 1);
  assert.strictEqual(C.movement({ prices, choice: 'tcgplayer|reverse-holofoil' }, 30), -0.5);
});
test('group movement is weighted by value', () => {
  const g = C.groupMovement([{ qty: 2, prices: CM(20, 1, 10), choice: 'cardmarket|normal' }, { qty: 1, prices: CM(5, 1, 10), choice: 'cardmarket|normal' }, { qty: 1, prices: [], choice: null }], 30, 'EUR', {});
  assert.deepStrictEqual([g.now, g.delta, g.up, g.down, g.covered], [45, 15, 1, 1, 2]);
  assert.strictEqual(C.groupMovement([], 30, 'EUR', {}), null);
});
test('unopened packs count at today\'s pack price', () => {
  const p = { id: 'a', packs: 10, pricePerPack: 100, currency: 'THB', sealed: 4, sealedPrice: 300 };
  assert.strictEqual(C.summarize(base({ purchases: [p] })).profit, 200);
  assert.strictEqual(C.summarize(base({ purchases: [Object.assign({}, p, { sealedPrice: null })] })).sealedUnpriced, 4);
});

test('collector numbers in recognised text', () => {
  assert.deepStrictEqual(C.readNumbers('MEW EN 199/165 illus')[0], { number: '199', total: '165' });
  assert.deepStrictEqual(C.readNumbers('l36 / I89')[0], { number: '136', total: '189' });
  assert.deepStrictEqual(C.readNumbers('TG12/TG30')[0], { number: 'TG12', total: 'TG30' });
  assert.ok(C.readNumbers('EN 1997165 SR').some((n) => n.number === '199' && n.total === '165'));
  assert.deepStrictEqual(C.readNumbers('no numbers'), []);
  assert.deepStrictEqual(C.setsOfSize([{ id: 'a', cardCount: { official: 165 } }, { id: 'b' }], '165').map((s) => s.id), ['a']);
});
test('names survive misread letters', () => {
  assert.strictEqual(C.nameScore('Bulbasaur', 'BASIC Bulbasaur HP70'), 1);
  assert.ok(C.nameScore('Charizard', 'Charizat@Bl') > 0.6);
  assert.ok(C.nameScore('Furret', 'Charizard') < 0.3);
});
test('binder: one group per set, numbers in order, duplicates counted once', () => {
  const c = (set, number, o) => Object.assign({ set, setId: set, lang: 'en', number, setTotal: 207, qty: 1 }, o);
  const g = C.binder([c('B', '10'), c('A', '1'), c('B', '009'), c('B', '9'), { set: '', number: '', lang: 'en' }]);
  assert.deepStrictEqual(g.map((x) => [x.name, x.cards.map((y) => y.number).join(), x.unique, x.total]), [['A', '1', 1, 207], ['B', '009,9,10', 2, 207], ['', '', 1, null]]);
});
test('the same printing from the same pack is one row', () => {
  const a = { apiId: 'x', lang: 'en', purchaseId: 'p', choice: 'cardmarket|normal', qty: 1 };
  assert.strictEqual(C.sameCopy([a], { ...a }), a);
  assert.strictEqual(C.sameCopy([a], { ...a, choice: 'cardmarket|holo' }), null);
  assert.strictEqual(C.sameCopy([{ ...a, sold: { amount: 1 } }], a), null);
});
test('settle: a clear picture is enough; reprints need the number, the set or the language; a vague likeness is never sure', () => {
  const c = (id, look, lang = 'en') => ({ id, look, lang, localId: id.split('-')[1], set: { id: id.split('-')[0] } });
  const go = (list, o) => { const r = C.settle(list, Object.assign({ lang: 'en', setId: '', numbers: [] }, o)); return [r.sure, r.list[0] && r.list[0].id]; };
  assert.deepStrictEqual(go([c('30th-065', 0.94), c('hgss4-10', 0.67)]), [true, '30th-065']);
  const twins = [c('base4-4', 0.95), c('base1-5', 0.94), c('x-9', 0.6)];
  assert.deepStrictEqual(go(twins), [false, 'base4-4']);
  assert.deepStrictEqual(go(twins, { numbers: [{ number: '005', total: '102' }] }), [true, 'base1-5']);
  assert.deepStrictEqual(go(twins, { setId: 'base1' }), [true, 'base1-5']);
  assert.deepStrictEqual(go([c('a-1', 0.95), c('b-1', 0.91, 'ja')]), [true, 'a-1']);
  assert.deepStrictEqual(go([c('a-1', 0.78), c('b-2', 0.7)]), [false, 'a-1']);
  assert.deepStrictEqual(go([c('a-1', 0.7)]), [false, undefined]);
  assert.deepStrictEqual(go([]), [false, undefined]);
});
test('the picture list and its names have the same length', () => {
  const fs = require('fs'), p = require('path'), make = require('./look.js'), b = fs.readFileSync(p.join(__dirname, 'look/cards.bin'));
  const cards = make.unpack(JSON.parse(fs.readFileSync(p.join(__dirname, 'look/cards.json'), 'utf8')));
  assert.strictEqual(new Uint32Array(b.buffer.slice(b.byteOffset, b.byteOffset + 4))[0], cards.length);
  assert.ok(cards.some((c) => c.id === '30th-065' && c.name === 'Mew'));
});
test('a reprint with the same picture is never taken for the original', () => {
  const x = { id: 'me02-042', localId: '042', lang: 'en', name: 'Mimikyu', look: 0.95, set: { id: 'me02' } }, go = (o) => C.settle([x], Object.assign({ lang: 'en', setId: '', numbers: [] }, o));
  assert.deepStrictEqual([go().sure, go().list.map((c) => c.id)], [false, ['me02-042', 'mcd26-005']]);
  assert.deepStrictEqual([go({ numbers: [{ number: '005', total: '015' }] }).sure, go({ numbers: [{ number: '5', total: '01' }] }).list[0].id], [true, 'mcd26-005']);
  assert.deepStrictEqual([go({ numbers: [{ number: '042', total: '094' }] }).sure, go({ numbers: [{ number: '042', total: '094' }] }).list[0].id], [true, 'me02-042']);
  assert.strictEqual(go({ setId: 'mcd26' }).list[0].id, 'mcd26-005');
  const old = Object.assign({}, x, { id: 'zz-1', name: 'Other' }), known = { sets: { '2019sm': 'M' }, of: { 'zz-1': ['2019sm-5'] } };
  assert.deepStrictEqual(C.settle([old], { lang: 'en', setId: '', numbers: [], known }).list.map((c) => c.id), ['zz-1', '2019sm-5']);
  assert.strictEqual(C.EXTRA[0].cards.length, 15);
});
test('a weak picture counts only when the name read off the card agrees', () => {
  const l = [{ id: 'sv01-118', localId: '118', lang: 'en', name: 'Hawlucha', look: 0.72, set: { id: 'sv01' } }, { id: 'a-1', localId: '1', lang: 'en', name: 'Celesteela', look: 0.71, set: { id: 'a' } }];
  const go = (o) => C.settle(l, Object.assign({ lang: 'en', setId: '', numbers: [] }, o)).list.map((c) => c.id);
  assert.deepStrictEqual(go({}), []);
  assert.deepStrictEqual(go({ name: 'Haw ucha 7.708' }), ['sv01-118', 'mcd26-007']);
  const n = C.settle(l, { lang: 'en', setId: '', numbers: [{ number: '07', total: '018' }], name: 'H aw 70' });
  assert.deepStrictEqual([n.sure, n.list[0].id], [false, 'mcd26-007']);
  assert.deepStrictEqual(go({ name: 'Haw ucha', numbers: [{ number: '007', total: '018' }] }), ['mcd26-007', 'sv01-118'].slice(0, go({ name: 'Haw ucha', numbers: [{ number: '007', total: '018' }] }).length));
});
test('neighbours: two certain cards of one set settle the open ones, marked as a guess', () => {
  const x = (set, look) => ({ lang: 'en', set: { id: set }, look }), row = (pick, ...list) => ({ pick, guess: false, list });
  const go = (rows) => C.neighbours(rows).map((r) => [r.pick, r.guess]);
  assert.deepStrictEqual(go([row(0, x('m', 0.9)), row(0, x('m', 0.9)), row(-1, x('a', 0.9), x('m', 0.9)), row(-1, x('a', 0.9), x('m', 0.7))]), [[0, false], [0, false], [1, true], [-1, false]]);
  assert.deepStrictEqual(go([row(0, x('m', 0.9)), row(-1, x('a', 0.9), x('m', 0.9))]), [[0, false], [-1, false]]);
});
test('settle: with Japanese chosen, the English picture stands for the Japanese card; a set sold as one counts as one', () => {
  const known = { sets: { M6a: '30th', '30th-c': 'Classic' }, twin: { '30th-065': ['M6a-065'] }, names: { 'M6a-065': 'ミュウ', 'M6a-137': 'リザードン' }, of: { 'base1-4': ['30th-c-001', 'M6a-137'] } };
  const x = (id, n, look) => ({ id: id + '-' + n, localId: n, name: 'X', lang: 'en', look, set: { id, name: id } }), go = (l, lang, setId = '') => { const r = C.settle(l, { lang, setId, numbers: [], known }); return [r.sure, r.list[0].id]; };
  assert.deepStrictEqual(go([x('30th', '065', 0.95)], 'ja'), [true, 'M6a-065']); assert.deepStrictEqual(go([x('30th', '065', 0.95)], 'en'), [true, '30th-065']);
  assert.deepStrictEqual(go([x('base1', '4', 0.95)], 'ja'), [true, 'M6a-137']); assert.deepStrictEqual(go([x('base1', '4', 0.95)], 'en', '30th'), [true, '30th-c-001']);
});
test('offers: the same language, set and number; promo letters and a wrong number do not matter or do not match', () => {
  const items = [['en', 'swshp', '133', "Lance's Charizard V", '', 'Near Mint', '', 90, 'a'], ['en', 'me01', '031', "N's Zekrom", '', 'Near Mint', '', 149, 'b'], ['ja', 'S6A', '073', 'Flareon V', '', 'Near Mint', '', 1200, 'c'], ['ja', 'S6A', '073', 'Flareon V', '', 'Good', '', 700, 'd']];
  const go = (lang, setId, number, name) => C.offers(items, { lang, setId, number, name }).map((x) => x[8]).join('');
  assert.deepStrictEqual([go('en', 'swshp', 'SWSH133', "Lance's Charizard V"), go('en', 'me01', '031', 'Chi-Yu'), go('ja', 'S6a', '073', 'ブースターV'), go('en', 'S6a', '073', 'Flareon V')], ['a', '', 'dc', '']);
});
