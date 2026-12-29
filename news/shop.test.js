'use strict';
const test = require('node:test'), assert = require('node:assert'), { row } = require('./shop.js');
test('shop: codes become set ids, sold and graded cards are left out, odd links refused', () => {
  const x = (o) => row(Object.assign({ language: 'English', kind: 'raw', available: true, price: 9, setName: '', setCode: 'CRI', number: '016/086', name: 'Remoraid', condition: 'Near Mint', finish: '', productUrl: 'https://aquitaz.se/products/a-1' }, o));
  assert.deepStrictEqual(x({}).slice(0, 4), ['en', 'me04', '016', 'Remoraid']);
  assert.deepStrictEqual(x({ language: 'Japanese', setCode: '', setName: 'MEGA 30th (M6a)', number: '121/103' }).slice(0, 3), ['ja', 'M6A', '121']);
  assert.strictEqual(x({ setCode: 'SIT', number: 'TG06/TG30' })[1], 'swsh12tg');
  for (const o of [{ available: false }, { kind: 'graded' }, { price: 0 }, { language: 'Korean' }, { productUrl: 'https://evil.example/products/a' }]) assert.strictEqual(x(o), null);
});
