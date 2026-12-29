'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('./core.js'), S = require('./sync.js');
const P = (id, o) => Object.assign({ id, name: id, packs: 1, pricePerPack: 10, currency: 'SEK' }, o);
const K = (id, o) => Object.assign({ id, name: id, qty: 1 }, o);
const st = (purchases, cards = []) => C.normalize({ purchases, cards });
const ids = (r) => r.state.purchases.map((p) => p.id).sort().join();

test('additions on both devices are kept', () => {
  const base = S.marks(st([P('a')]));
  assert.strictEqual(ids(S.merge(base, st([P('a'), P('b')]), st([P('a'), P('c')]))), 'a,b,c');
});
test('edits and removals from either side win over the untouched side', () => {
  const base = S.marks(st([P('a'), P('b'), P('c')]));
  const r = S.merge(base, st([P('a', { packs: 5 }), P('c')]), st([P('a'), P('b'), P('c', { packs: 7 })]));
  assert.deepStrictEqual(r.state.purchases.map((p) => [p.id, p.packs]), [['a', 5], ['c', 7]]);
  assert.strictEqual(r.clashes, 0);
  assert.strictEqual(ids(S.merge(base, st([P('a'), P('b'), P('c')]), st([P('a')]))), 'a');
});
test('changed on both: this device wins; an edit beats a removal', () => {
  const base = S.marks(st([P('a'), P('b')]));
  const r = S.merge(base, st([P('a', { packs: 2 }), P('b', { packs: 2 })]), st([P('a', { packs: 3 })]));
  assert.deepStrictEqual(r.state.purchases.map((p) => p.packs), [2, 2]);
  assert.strictEqual(r.clashes, 1);
  assert.strictEqual(ids(S.merge(base, st([P('a')]), st([P('a'), P('b', { packs: 9 })]))), 'a,b');
});
test('new prices are not an edit, and the newest price is used', () => {
  const card = (amount, priceAt) => K('k', { prices: [{ source: 'cardmarket', variant: 'normal', amount, currency: 'EUR' }], choice: 'cardmarket|normal', priceAt });
  const a = st([], [card(1, 10)]), b = st([], [card(2, 20)]);
  assert.ok(S.same(S.marks(a), S.marks(b)));
  assert.strictEqual(S.merge(S.marks(a), a, b).state.cards[0].prices[0].amount, 2);
});
test('an empty new device takes everything, settings included; key order does not matter', () => {
  const remote = Object.assign(st([P('a')]), { currency: 'THB' });
  assert.strictEqual(S.merge({}, C.emptyState(), remote).state.currency, 'THB');
  assert.ok(S.same(S.marks({ purchases: [{ packs: 1, id: 'a', name: 'a' }], cards: [] }), S.marks({ purchases: [{ name: 'a', id: 'a', packs: 1 }], cards: [] })));
});
