/* Recognises a card by its picture alone, in a Web Worker. Every known card is a short list of numbers (made by look/build.py);
   the photo is compared with all of them at many places and sizes, and the best ones are then fitted more closely.
   In:  { photo: { data: RGBA, w, h }, guide: { x, y, h } } in photo pixels.  Out: { list: [{ i, score, box }] }. */
(function (root, factory) {
  const make = factory();
  if (typeof module === 'object' && module.exports) { module.exports = make; return; }
  let ready = null;
  const start = () => (ready = ready || (async () => {
    const [bin, cards] = await Promise.all(['cards.bin', 'cards.json'].map(async (f, i) => {
      /* no-cache = ask whether it changed; an unchanged file is not sent again. */
      const r = await fetch('look/' + f, { cache: 'no-cache' }); if (!r.ok) throw new Error('look');
      return i ? r.json() : r.arrayBuffer();
    }));
    return { find: make(bin), cards: make.unpack(cards) };
  })());
  root.onmessage = async (e) => {
    try {
      const k = await start(); if (!e.data.photo) return;
      const list = k.find(e.data.photo, e.data.guide).map((x) => Object.assign({}, k.cards[x.i], { look: x.score, box: x.box }));
      root.postMessage({ no: e.data.no, list });
    } catch (err) { ready = null; root.postMessage({ no: e.data.no, error: true }); }
  };
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const GX = 12, GY = 16, SUB = 4, RAW = GX * GY * 3, ASPECT = 63 / 88, TALL = 150;
  const SX = new Float32Array(GX * SUB * GY * SUB), SY = new Float32Array(SX.length), CELL = new Uint16Array(SX.length);
  for (let y = 0, i = 0; y < GY * SUB; y++) for (let x = 0; x < GX * SUB; x++, i++) {
    SX[i] = ((x + 0.5) / (GX * SUB) - 0.5) * ASPECT; SY[i] = (y + 0.5) / (GY * SUB) - 0.5; CELL[i] = ((y / SUB | 0) * GX + (x / SUB | 0)) * 3;
  }

  /* cards.bin: uint32 count, uint32 numbers per card, float32 scale, float32 mean[RAW], float32 basis[RAW × D], int8 cards[count × D]. */
  function make(buffer) {
    const [N, D] = new Uint32Array(buffer, 0, 2), scale = new Float32Array(buffer, 8, 1)[0];
    const mean = new Float32Array(buffer, 12, RAW), basis = new Float32Array(buffer, 12 + RAW * 4, RAW * D), all = new Int8Array(buffer, 12 + RAW * 4 + RAW * D * 4, N * D);
    const FIRST = Math.min(24, D);
    /* The leading numbers separate cards best: they choose the few that are compared in full. */
    const head = new Float32Array(N * FIRST), norm = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      let s = 0; for (let d = 0; d < FIRST; d++) { const v = all[i * D + d]; s += v * v; } s = 1 / (Math.sqrt(s) || 1);
      for (let d = 0; d < FIRST; d++) head[i * FIRST + d] = all[i * D + d] * s;
      s = 0; for (let d = 0; d < D; d++) { const v = all[i * D + d]; s += v * v; } norm[i] = 1 / (Math.sqrt(s) || 1);
    }
    const raw = new Float32Array(RAW);

    /* The numbers for the card-shaped piece of the photo at t = [x, y, height, turn, lean x, lean y]. */
    function describe(img, t, out) {
      const { px, w, h } = img, c = Math.cos(t[3]) * t[2], s = Math.sin(t[3]) * t[2], kx = t[4] / ASPECT, ky = t[5];
      raw.fill(0);
      for (let i = 0; i < SX.length; i++) {
        const u = SX[i], v = SY[i], q = 1 / (1 + kx * u + ky * v);
        let x = (c * u - s * v) * q + t[0] - 0.5, y = (s * u + c * v) * q + t[1] - 0.5;
        x = x < 0 ? 0 : x > w - 1.001 ? w - 1.001 : x; y = y < 0 ? 0 : y > h - 1.001 ? h - 1.001 : y;
        const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, a = (y0 * w + x0) * 3, b = a + w * 3, o = CELL[i];
        for (let k = 0; k < 3; k++) raw[o + k] += (px[a + k] * (1 - fx) + px[a + 3 + k] * fx) * (1 - fy) + (px[b + k] * (1 - fx) + px[b + 3 + k] * fx) * fy;
      }
      for (let k = 0; k < 3; k++) {
        let m = 0, n = 0; for (let i = k; i < RAW; i += 3) m += raw[i]; m /= GX * GY;
        for (let i = k; i < RAW; i += 3) { raw[i] -= m; n += raw[i] * raw[i]; }
        n = 1 / (Math.sqrt(n) + 0.016); for (let i = k; i < RAW; i += 3) raw[i] *= n;
      }
      out.fill(0);
      for (let i = 0; i < RAW; i++) { const v = raw[i] - mean[i], o = i * D; for (let d = 0; d < D; d++) out[d] += v * basis[o + d]; }
      let n = 0; for (let d = 0; d < D; d++) n += out[d] * out[d]; n = 1 / (Math.sqrt(n) || 1); for (let d = 0; d < D; d++) out[d] *= n;
      return out;
    }
    const against = (q, i) => { let s = 0; for (let d = 0, o = i * D; d < D; d++) s += q[d] * all[o + d]; return s * norm[i]; };

    /* Averages the photo down so the guide is TALL pixels high. */
    function shrink(photo, k) {
      const w = Math.max(2, Math.round(photo.w * k)), h = Math.max(2, Math.round(photo.h * k)), px = new Float32Array(w * h * 3), n = new Float32Array(w * h);
      for (let y = 0; y < photo.h; y++) { const Y = Math.min(h - 1, y * h / photo.h | 0) * w; for (let x = 0; x < photo.w; x++) { const o = Y + Math.min(w - 1, x * w / photo.w | 0), a = (y * photo.w + x) * 4; n[o]++; for (let c = 0; c < 3; c++) px[o * 3 + c] += photo.data[a + c]; } }
      for (let i = 0; i < n.length; i++) for (let c = 0; c < 3; c++) px[i * 3 + c] /= (n[i] || 1) * 255;
      return { px, w, h };
    }

    function places(img) {
      const out = [];
      for (let h = TALL * 1.08; h > TALL * 0.48; h *= 0.93) {
        const w = h * ASPECT; if (w > img.w * 1.12 || h > img.h * 1.12) continue;
        const line = (size, full) => { const room = Math.max(0, (full - size) / 2) + 0.04 * size, n = Math.ceil(room / (0.07 * size)), a = []; for (let i = -n; i <= n; i++) a.push(full / 2 + room * i / n); return a; };
        for (const x of line(w, img.w)) for (const y of line(h, img.h)) out.push([x, y, h, 0, 0, 0]);
      }
      return out;
    }

    /* Moves the piece a little in every direction for as long as it fits card i better. */
    function fit(img, i, t, score) {
      const step = [0.05 * t[2], 0.05 * t[2], 0.05 * t[2], 0.05, 0.08, 0.08], q = new Float32Array(D);
      const at = (p) => against(describe(img, p, q), i);
      for (let round = 0; round < 9; round++) {
        const joint = t.slice(); let best = score, single = null;
        for (let a = 0; a < 6; a++) {
          let gain = score, go = 0;
          for (const sign of [1, -1]) { const p = t.slice(); p[a] += sign * step[a]; const s = at(p); if (s > gain) { gain = s; go = sign; } if (s > best) { best = s; single = p; } }
          joint[a] += go * step[a];
        }
        if (!single) { for (let a = 0; a < 6; a++) step[a] /= 2; continue; }
        const s = at(joint); if (s > best) { t = joint; score = s; } else { t = single; score = best; }
      }
      return { score, t };
    }

    return function find(photo, guide) {
      const k = Math.min(1, TALL / guide.h), img = shrink(photo, k), spots = places(img), Q = new Float32Array(spots.length * D), q = new Float32Array(D);
      spots.forEach((t, j) => Q.set(describe(img, t, q), j * D));
      const top = new Float32Array(N).fill(-2), where = new Uint16Array(N), h = new Float32Array(FIRST);
      for (let j = 0; j < spots.length; j++) {
        let n = 0; for (let d = 0; d < FIRST; d++) { h[d] = Q[j * D + d]; n += h[d] * h[d]; } n = 1 / (Math.sqrt(n) || 1); for (let d = 0; d < FIRST; d++) h[d] *= n;
        for (let i = 0, o = 0; i < N; i++, o += FIRST) {
          let s = 0; for (let d = 0; d < FIRST; d += 4) s += h[d] * head[o + d] + h[d + 1] * head[o + d + 1] + h[d + 2] * head[o + d + 2] + h[d + 3] * head[o + d + 3];
          if (s > top[i]) { top[i] = s; where[i] = j; }
        }
      }
      const order = Array.from({ length: N }, (_, i) => i).sort((a, b) => top[b] - top[a]).slice(0, 600);
      const full = order.map((i) => {
        let s = -2, j = where[i];
        for (let a = 0; a < spots.length; a++) { let v = 0; for (let d = 0, o = i * D, p = a * D; d < D; d++) v += Q[p + d] * all[o + d]; v *= norm[i]; if (v > s) { s = v; j = a; } }
        return { i, s, j };
      }).sort((a, b) => b.s - a.s).slice(0, 40);
      return full.map((x) => { const f = fit(img, x.i, spots[x.j], x.s), r = photo.h / img.h; return { i: x.i, score: f.score, box: { x: f.t[0] * r, y: f.t[1] * r, h: f.t[2] * r, turn: f.t[3] } }; })
        .sort((a, b) => b.score - a.score).slice(0, 20);
    };
  }
  /* cards.json: [{ lang, base: picture folder, set, name: set name, cards: [[number, name], …] }] in the same order as cards.bin. */
  make.unpack = (sets) => sets.flatMap((s) => s.cards.map(([n, name]) => ({ lang: s.lang, id: s.set + '-' + n, localId: n, name, image: s.base + '/' + n, set: { id: s.set, name: s.name } })));
  return make;
});
