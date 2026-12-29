/* Merging one profile's data between devices. No DOM and no network. Prices are left out of the comparison: every device
   refreshes them on its own, and that must not look like an edit. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.CardsSync = factory(root.CardsCore);
})(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';
  const LISTS = ['purchases', 'cards'], SKIP = new Set(['prices', 'priceAt', 'setTotal']);

  /* cyrb53: short and stable; only used to notice that an item changed. */
  function hash(s) {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  }
  const mark = (item) => hash(JSON.stringify(Object.keys(item).filter((k) => !SKIP.has(k)).sort().map((k) => [k, item[k]])));

  /* { id: mark } for everything in a profile: what "last synced" remembers. */
  function marks(state) {
    const s = C.normalize(state), out = {};
    for (const l of LISTS) for (const x of s[l]) out[x.id] = mark(x);
    return out;
  }
  function same(a, b) { const k = Object.keys(a); return k.length === Object.keys(b).length && k.every((x) => a[x] === b[x]); }

  /* Three-way merge, item by item. `base` is the marks from the last sync ({} the first time).
     Changed on one side: that side wins, removals included. Changed on both: this device wins, but an edit beats a removal. */
  function merge(base, localRaw, remoteRaw) {
    const local = C.normalize(localRaw), remote = C.normalize(remoteRaw);
    const empty = !local.purchases.length && !local.cards.length && !Object.keys(base).length;
    const out = Object.assign({}, empty ? remote : local); let clashes = 0;
    for (const l of LISTS) {
      const R = new Map(remote[l].map((x) => [x.id, x])), L = new Map(local[l].map((x) => [x.id, x])), kept = [];
      for (const x of local[l]) {
        const y = R.get(x.id), was = base[x.id], mx = mark(x);
        if (!y) { if (was === undefined || mx !== was) kept.push(x); continue; }
        const my = mark(y);
        if (mx === my) kept.push((y.priceAt || 0) > (x.priceAt || 0) ? y : x);
        else if (mx === was) kept.push(y);
        else { if (my !== was) clashes++; kept.push(x); }
      }
      const added = remote[l].filter((y) => !L.has(y.id) && (base[y.id] === undefined || mark(y) !== base[y.id]));
      out[l] = added.concat(kept);
    }
    return { state: C.normalize(out), clashes };
  }
  return { marks, same, merge };
});
