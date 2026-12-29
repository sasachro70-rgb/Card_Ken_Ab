/* Photo mode: reads the collector number and name off a card photo, then finds the card in TCGdex.
   The photo never leaves the device: text recognition (Tesseract, in vendor/) and picture comparison both run in the browser. */
(function () {
  'use strict';
  const C = window.CardsCore, Api = window.CardsApi;
  const W = 1500, H = Math.round(W * 88 / 63);

  let worker = null;
  function script(src) {
    return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('ocr')); document.head.append(s); });
  }
  /* About 7 MB the first time; the browser keeps it afterwards. */
  function start() {
    if (!worker) {
      worker = (async () => {
        if (!window.Tesseract) await script('vendor/tesseract.min.js');
        const base = new URL('vendor/', location.href).href;
        const w = await window.Tesseract.createWorker('eng', 1, { workerPath: base + 'worker.min.js', corePath: base, langPath: base, workerBlobURL: false });
        await w.setParameters({ tessedit_pageseg_mode: '11', user_defined_dpi: '300' });
        return w;
      })();
      worker.catch(() => { worker = null; });
    }
    return worker;
  }

  function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

  /* One strip of the card in grey with its contrast stretched. Fractions of the card's width and height. */
  function strip(card, x, y, w, h, zoom, invert) {
    const c = canvas(Math.round(W * w * zoom), Math.round(H * h * zoom)), g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(card, card.width * x, card.height * y, card.width * w, card.height * h, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height), p = d.data, hist = new Uint32Array(256);
    for (let i = 0; i < p.length; i += 4) { const v = (p[i] * 77 + p[i + 1] * 150 + p[i + 2] * 29) >> 8; p[i] = v; hist[v]++; }
    const cut = p.length / 4 * 0.01; let lo = 0, hi = 255, n = 0;
    while (lo < 254 && (n += hist[lo]) < cut) lo++;
    n = 0; while (hi > lo + 1 && (n += hist[hi]) < cut) hi--;
    for (let i = 0; i < p.length; i += 4) { let v = Math.max(0, Math.min(255, (p[i] - lo) * 255 / (hi - lo))); if (invert) v = 255 - v; p[i] = p[i + 1] = p[i + 2] = v; }
    g.putImageData(d, 0, 0); return c;
  }

  /* 12×16 colour thumbnail with brightness and colour cast removed: enough to tell two illustrations apart. */
  function print(img, inset, dx, dy) {
    let c = canvas(96, 128), g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    g.drawImage(img, w * (inset + dx), h * (inset + dy), w * (1 - 2 * inset), h * (1 - 2 * inset), 0, 0, 96, 128);
    const p = g.getImageData(0, 0, 96, 128).data, v = new Float32Array(12 * 16 * 3);
    for (let y = 0; y < 128; y++) for (let x = 0; x < 96; x++) for (let k = 0; k < 3; k++) v[((y >> 3) * 12 + (x >> 3)) * 3 + k] += p[(y * 96 + x) * 4 + k];
    for (let k = 0; k < 3; k++) {
      let m = 0, s = 0; for (let i = k; i < v.length; i += 3) m += v[i]; m /= 192;
      for (let i = k; i < v.length; i += 3) { v[i] -= m; s += v[i] * v[i]; }
      s = Math.sqrt(s) || 1; for (let i = k; i < v.length; i += 3) v[i] /= s;
    }
    return v;
  }
  const alike = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s / 3; };
  function load(url) {
    return new Promise((ok) => {
      const i = new Image(), t = setTimeout(() => ok(null), 8000);
      i.crossOrigin = 'anonymous'; i.onload = () => { clearTimeout(t); ok(i); }; i.onerror = () => { clearTimeout(t); ok(null); };
      i.src = url;
    });
  }

  /* The photo is never framed perfectly, so it is compared at a few sizes and offsets. */
  function prints(card) {
    const out = [];
    for (const inset of [0, 0.03, 0.06]) for (const [dx, dy] of [[0, 0], [0.025, 0], [-0.025, 0], [0, 0.02], [0, -0.02]]) out.push(print(card, inset, dx, dy));
    return out;
  }
  const pictures = new Map();
  function picture(url) {
    if (!pictures.has(url)) pictures.set(url, load(url + '/low.webp').then((i) => { if (!i) pictures.delete(url); return i && print(i, 0, 0, 0); }).catch(() => null));
    return pictures.get(url);
  }

  /* `card` is a canvas holding just the card. */
  /* Gives up instead of waiting for ever on a phone that cannot run the text reader. */
  const limit = (p, ms) => Promise.race([p, new Promise((ok, no) => setTimeout(() => no(new Error('ocr')), ms))]);
  const read = (card) => limit(readText(card), 90000);
  async function readText(card) {
    const w = await start();
    const text = async (...a) => (await w.recognize(strip(card, ...a))).data.text;
    let bottom = '', numbers = [];
    for (const a of [[0, 0.9, 0.55, 0.1, 1.3], [0, 0.9, 0.5, 0.1, 2], [0.45, 0.9, 0.55, 0.1, 1.3], [0, 0.84, 0.6, 0.1, 1.5]]) {
      const t = await text(...a); bottom += t + '\n'; numbers = C.readNumbers(t); if (numbers.length) break;
    }
    let name = await text(0.03, 0.02, 0.94, 0.1, 0.8);
    if (!words(name).some((x) => x.length > 4)) name += ' ' + await text(0.03, 0.04, 0.94, 0.12, 1.1) + ' ' + await text(0.03, 0.02, 0.94, 0.1, 1.3, true);
    return { bottom, numbers, name: name.replace(/\s+/g, ' ').trim() };
  }
  const words = (t) => [...new Set(t.split(/[^\p{L}\p{M}'’.-]+/u))].filter((x) => x.length > 2 && !/^(basic|stage|trainer|energy|item|supporter|stadium|pok[eé]mon|evolves|from|put|the|onthe|vmax|vstar)$/i.test(x)).sort((a, b) => b.length - a.length);

  /* Possible cards, best first. `info` holds what was read or typed; `setId` narrows the search to one set.
     Each step only runs when the one before it gave no clear answer. */
  async function find(lang, info, card, sets, setId) {
    const found = new Map(), mine = card ? prints(card) : [];
    const nums = info.numbers.map((n) => C.normNumber(n.number));
    const setOf = (c) => sets.find((s) => c.id === s.id + '-' + c.localId) || null;
    async function add(list, exact) {
      const queue = list.filter((c) => !found.has(c.id)).map((c) => { const x = { c, set: setOf(c), exact }; found.set(c.id, x); return x; });
      const work = async () => {
        for (let x; (x = queue.shift());) {
          x.name = C.nameScore(x.c.name, info.name); x.look = 0;
          const url = mine.length && C.safeImage(x.c.image), p = url && await picture(url);
          if (p) x.look = Math.max(...mine.map((m) => alike(m, p)));
          x.score = x.look + x.name * 0.3 + (x.exact || nums.includes(C.normNumber(x.c.localId)) ? (info.typed ? 2 : 0.15) : 0);
        }
      };
      await Promise.all(Array.from({ length: 12 }, work));
    }
    const result = () => {
      /* Neither the picture, the number nor the name fits: showing it would only mislead. */
      const list = [...found.values()].filter((x) => x.look > 0.5 || x.exact || x.name > 0.6 || (info.typed && x.score > 2)).sort((a, b) => b.score - a.score), [a, b] = list;
      const sure = !!a && (a.look > 0.8 || (!a.look && a.exact && a.name > 0.7)) && (!b || a.score - b.score > 0.1);
      return { list: list.slice(0, 12), sure };
    };
    if (setId) {
      /* Gallery subsets (such as swsh12tg) come out of the same packs. */
      const family = sets.filter((s) => s.id === setId || (s.id.startsWith(setId) && /^[a-z]+$/i.test(s.id.slice(setId.length)) && lang === 'en')).map((s) => s.id);
      const all = (await Promise.all((family.length ? family : [setId]).map((id) => Api.search(lang, '', id)))).flat();
      await add(card ? all : all.filter((c) => nums.includes(C.normNumber(c.localId)) || (!nums.length && C.nameScore(c.name, info.name) > 0.6)), false);
      return result();
    }
    const sized = info.numbers.map((n) => [n, C.setsOfSize(sets, n.total)]);
    for (const [n, list] of sized) await add((await Promise.all(list.slice(0, 16).map((s) => Api.search(lang, n.number, s.id)))).flat(), true);
    if (result().sure) return result();
    let budget = 300;
    for (const word of words(info.name).slice(0, 5)) {
      const list = await Api.search(lang, word, '');
      const hit = list.filter((c) => nums.includes(C.normNumber(c.localId)));
      const take = hit.concat(list.filter((c) => !hit.includes(c))).slice(0, budget);
      budget -= take.length; await add(take, false);
      if (budget <= 0 || result().sure) break;
    }
    if (result().sure || !card || info.typed) return result();
    /* The set size was read but the card's own number was not: compare with every card of those sets. */
    for (const s of [...new Set(sized.flatMap(([, l]) => l))].slice(0, 2)) await add(await Api.search(lang, '', s.id), false);
    return result();
  }

  /* ---------- by picture alone (look.js) ---------- */
  const mine = document.currentScript ? document.currentScript.src : 'scan.js';
  /* One worker, asked by number. It answers null when it could not run or took too long. */
  function helper() {
    const w = new Worker(mine.replace('scan.js', 'look.js')), waiting = new Map(); let turn = 0;
    const h = { dead: false, ask(message, ms = 45000) {
      const no = ++turn;
      return new Promise((ok) => {
        const done = (v) => { clearTimeout(t); waiting.delete(no); ok(v); }, t = setTimeout(done, ms, null);
        waiting.set(no, done); w.postMessage(Object.assign({ no }, message));
      });
    } };
    w.onmessage = (e) => { const done = waiting.get(e.data.no); if (done) done(e.data.error ? null : e.data.answer); };
    w.onerror = () => { h.dead = true; for (const done of [...waiting.values()]) done(null); w.terminate(); };
    w.postMessage({}); return h;
  }
  const team = [];
  function looker(i = 0) { if (!team[i] || team[i].dead) team[i] = helper(); return team[i]; }
  /* Loads the list of pictures (about 2 MB the first time) before it is needed. */
  function warm() { known(); try { looker(); } catch (e) { /* no workers here: the printed text is read instead */ } }
  /* Which cards reuse an older picture; without the list the number cannot be asked for, but the rest works. */
  let same = null;
  const known = () => (same = same || fetch('look/reprints.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => { same = null; return null; }));
  /* Halved step by step: one big jump would leave only every few pixels. */
  function smaller(photo, tall, most) {
    let c = photo, k = 1;
    while (tall * k > most) { const n = canvas(Math.round(c.width / 2), Math.round(c.height / 2)); n.getContext('2d').drawImage(c, 0, 0, n.width, n.height); c = n; k /= 2; }
    return { k, photo: { data: c.getContext('2d').getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height } };
  }
  const grow = (list, k) => list.map((x) => { x.box = { x: x.box.x / k, y: x.box.y / k, h: x.box.h / k, turn: x.box.turn }; return x; });
  /* `photo` is a canvas, `guide` the card frame in it: { x, y, h }. Gives the best cards, or null when it could not run. */
  async function look(photo, guide) {
    const { k, photo: p } = smaller(photo, guide.h, 640);
    try { const list = await looker().ask({ photo: p, guide: { x: guide.x * k, y: guide.y * k, h: guide.h * k } }); return list && grow(list, k); } catch (e) { return null; }
  }
  /* Every card in a photo of a binder page or a table: a list of matches for each, or null when it could not run. */
  async function page(photo) {
    const { k, photo: p } = smaller(photo, Math.max(photo.width, photo.height), 1600), parts = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
    try {
      const got = await Promise.all(Array.from({ length: parts }, (_, part) => looker(part).ask({ job: 'survey', photo: p, part, parts }, 120000)));
      if (got.some((x) => !x)) return null;
      const cards = await looker().ask({ job: 'page', photo: p, spots: got.flat() }, 120000); return cards && cards.map((l) => grow(l, k));
    } catch (e) { return null; }
  }
  /* The card cut out and turned upright. */
  function straight(photo, box) {
    const c = canvas(1300, Math.round(1300 * 88 / 63)), g = c.getContext('2d'), k = c.height / box.h;
    g.fillStyle = '#777'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high';
    g.translate(c.width / 2, c.height / 2); g.scale(k, k); g.rotate(-box.turn); g.translate(-box.x, -box.y); g.drawImage(photo, 0, 0); return c;
  }

  /* An empty binder pocket: nearly one colour all over. */
  function blank(card) {
    const c = canvas(63, 88), g = c.getContext('2d'); g.drawImage(card, 0, 0, 63, 88); const p = g.getImageData(6, 8, 51, 72).data; let m = 0, v = 0; const n = p.length / 4;
    for (let i = 0; i < p.length; i += 4) { const x = (p[i] + p[i + 1] + p[i + 2]) / 3; m += x; v += x * x; } m /= n; return Math.sqrt(v / n - m * m) < 10;
  }
  window.CardsScan = { blank, start, read, find, warm, known, look, page, straight, W, H };
})();
