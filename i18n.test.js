'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { sv } = require('./i18n.js');
const keys = require('./keys.js')();

test('every Thai text has a Swedish translation, and none is left over', () => {
  assert.deepStrictEqual(keys.filter((k) => !sv[k]), []);
  assert.deepStrictEqual(Object.keys(sv).filter((k) => !keys.includes(k)), []);
});
test('translations keep their values and contain no Thai', () => {
  const slots = (s) => (s.match(/\{\d\}/g) || []).sort().join();
  for (const k of keys) { assert.strictEqual(slots(sv[k]), slots(k), k); assert.ok(!/[ก-๙]/.test(sv[k]), k); }
});
