'use strict';
const test = require('node:test');
const assert = require('node:assert');
const make = require('./profiles.js');
const store = (o = {}) => ({ o, getItem: (k) => (k in o ? o[k] : null), setItem: (k, v) => { o[k] = String(v); }, removeItem: (k) => { delete o[k]; } });

test('data from before profiles belongs to the first profile', () => {
  const p = make(store({ 'Card_Ken_Ab.v1': '{"a":1}' }));
  assert.strictEqual(p.get(p.dataKey(p.id)), '{"a":1}');
});
test('profiles never share data; removing one leaves the others alone', () => {
  const s = store({ 'Card_Ken_Ab.v1': 'mine', 'Card_Ken_Ab.ui': 'sv' }), p = make(s);
  const id = p.add('  Ab  ');
  assert.strictEqual(make(s).id, id);
  assert.strictEqual(p.get(p.dataKey(id)), null);
  assert.strictEqual(p.get(p.uiKey(id)), 'sv');
  s.setItem(p.dataKey(id), 'theirs');
  p.rename('main', 'Ken');
  assert.deepStrictEqual(p.read().list.map((x) => x.name), ['Ken', 'Ab']);
  assert.ok(p.remove(id));
  assert.strictEqual(make(s).id, 'main');
  assert.strictEqual(s.o['Card_Ken_Ab.v1'], 'mine');
  assert.strictEqual(p.get(p.dataKey(id)), null);
  assert.strictEqual(p.remove('main'), false);
});
test('a broken list falls back to one profile', () => {
  assert.deepStrictEqual(make(store({ 'Card_Ken_Ab.profiles': '{x' })).read(), { list: [{ id: 'main', name: '' }], current: 'main' });
  assert.strictEqual(make(null).id, 'main');
});
test('index.html carries the version of the current files (npm run stamp)', () => {
  const html = require('fs').readFileSync(require('path').join(__dirname, 'index.html'), 'utf8');
  assert.strictEqual(html, require('./stamp.js')(html));
});
test('profile names follow the Drive file, and an automatic name never replaces a chosen one', () => {
  const p = make(store()), f = p.fileName, linked = (n) => ({ name: f(n), who: n });
  assert.deepStrictEqual(p.settleName('', f('Ken'), { name: f('Ken') }), { take: 'Ken' });
  assert.deepStrictEqual(p.settleName('Ken', f('โปรไฟล์ 1'), { name: f('โปรไฟล์ 1') }), { give: 'Ken' });
  assert.deepStrictEqual(p.settleName('Alex', f('Ken'), linked('Ken')), { give: 'Alex' });
  assert.deepStrictEqual(p.settleName('Ken', f('Alex'), linked('Ken')), { take: 'Alex' });
  assert.deepStrictEqual(p.settleName('Ken', f('Ken'), linked('Ken')), {});
  assert.deepStrictEqual(p.settleName('', f('Profil 1'), { name: f('Profil 1'), who: '' }), {});
});
