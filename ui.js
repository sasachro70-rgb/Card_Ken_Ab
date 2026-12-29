/* Page logic. Everything that comes from the network, storage or a backup is escaped before it is shown. */
(function () {
  'use strict';
  const C = window.CardsCore, Api = window.CardsApi;
  const KEY = 'Card_Ken_Ab.v1', STALE = 12 * 3600e3;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const NET = 'เชื่อมต่อไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่';

  let state = C.emptyState();
  try { state = C.normalize(JSON.parse(localStorage.getItem(KEY))) || state; } catch (e) { /* unreadable → start empty */ }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { toast('บันทึกลงเบราว์เซอร์ไม่ได้ กรุณาสำรองข้อมูลเป็นไฟล์'); }
  }
  const commit = () => { save(); render(); };

  const fmt = (n, cur) => new Intl.NumberFormat('th-TH', { style: 'currency', currency: cur, currencyDisplay: cur === 'SEK' ? 'code' : 'narrowSymbol' }).format(Math.abs(n) < 0.005 ? 0 : n);
  const show = (n) => fmt(n, state.currency);
  const when = (t) => new Date(t).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const conv = (amount, cur) => C.convert(amount, cur, state.currency, state.rates);
  const inMine = (amount, cur) => { const v = conv(amount, cur); return v === null ? fmt(amount, cur) : show(v); };
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const VARIANTS = { 'cardmarket|normal': 'แบบปกติของการ์ดนี้', 'cardmarket|holo': 'ฟอยล์ / Reverse', normal: 'ปกติ', holofoil: 'Holo', 'reverse-holofoil': 'Reverse holo' };
  const variantName = (o) => VARIANTS[C.keyOf(o)] || VARIANTS[o.variant] || o.variant;

  const pct = (m) => (m > 0 ? '+' : '') + (m * 100).toLocaleString('th-TH', { maximumFractionDigits: 1 }) + '%';
  const TREND = { up: '▲ ขึ้น ', down: '▼ ลง ', flat: 'ทรงตัว ' };
  const moveText = (m) => { const d = C.direction(m); return m === null ? '' : `<b class="${d === 'flat' ? '' : d}">${TREND[d]}${pct(m)}</b>`; };
  const options = (all, pairs, keep) => `<option value="">${all}</option>` + pairs.map(([v, t]) => `<option value="${esc(v)}"${v === keep ? ' selected' : ''}>${esc(t)}</option>`).join('');
  const uniq = (list) => [...new Set(list.filter(Boolean))].sort();
  /* Keeps the chosen filter as long as it still exists. */
  const fill = (id, all, pairs) => { const v = $(id).value; $(id).innerHTML = options(all, pairs, v); };

  let toastTimer;
  function toast(text, undo) {
    const t = $('toast'); clearTimeout(toastTimer); t.textContent = text;
    if (undo) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = 'เลิกทำ';
      b.onclick = () => { t.textContent = ''; undo(); }; t.append(b);
    }
    toastTimer = setTimeout(() => { t.textContent = ''; }, undo ? 8000 : 4000);
  }
  /* Restores only the two lists, so a price or rate update in the meantime is kept. */
  function removeWithUndo(text, change) {
    const before = JSON.stringify({ p: state.purchases, c: state.cards });
    change(); commit();
    toast(text, () => { const b = JSON.parse(before); state.purchases = b.p; state.cards = b.c; commit(); });
  }

  /* ---------- render ---------- */
  const tone = (n) => (n > 0.005 ? 'up' : n < -0.005 ? 'down' : '');
  const picture = (card) => {
    const src = C.safeImage(card.image);
    return `<span class="pic">ไม่มีรูป${src ? `<img src="${esc(src)}/low.webp" alt="" loading="lazy">` : ''}</span>`;
  };

  function renderSummary() {
    const s = C.summarize(state), max = Math.max(s.cost, s.value) || 1;
    const empty = !state.purchases.length && !state.cards.length;
    const verdict = empty ? 'เริ่มจากใส่แพ็คที่ซื้อในหมวดแพ็ค แล้วเพิ่มการ์ดที่ได้' : s.profit > 0.005 ? 'กำไร' : s.profit < -0.005 ? 'ขาดทุน' : 'เท่าทุน';
    const share = s.percent === null || empty ? '' : ` ${Math.abs(s.percent).toLocaleString('th-TH', { maximumFractionDigits: 1 })}%`;
    const warn = [], g = C.groupMovement(state.cards, state.days, state.currency, state.rates);
    if (s.sealedUnpriced) warn.push(`แพ็คที่ยังไม่เปิด ${s.sealedUnpriced} แพ็คยังไม่มีราคาตอนนี้ จึงยังไม่รวมในมูลค่า`);
    if (s.unpriced) warn.push(`การ์ด ${s.unpriced} ใบยังไม่มีราคา จึงยังไม่รวมในมูลค่า แตะการ์ดเพื่อใส่ราคาเอง`);
    if (s.unconverted) warn.push(`${s.unconverted} รายการแปลงเป็น ${state.currency} ไม่ได้และยังไม่ถูกนับ เพราะไม่มีอัตราแลกเปลี่ยน ดึงหรือใส่ได้ท้ายหน้า`);
    $('summary').innerHTML = `
      <div><p class="verdict">${verdict}${share}</p><p class="big">${show(Math.abs(s.profit))}</p></div>
      <div class="bars"><div><p><span>จ่ายไป</span><b>${show(s.cost)}</b></p><i style="width:${(s.cost / max) * 100}%"></i></div>
      <div class="val"><p><span>มูลค่าตอนนี้</span><b>${show(s.value)}</b></p><i style="width:${(s.value / max) * 100}%"></i></div></div>
      ${empty ? '' : `<dl class="facts"><div><dt>ซื้อไป</dt><dd>${s.packs} แพ็ค</dd></div>
      ${s.packs ? `<div><dt>ต้นทุนต่อแพ็ค</dt><dd>${show(s.costPerPack)}</dd></div><div><dt>ได้คืนต่อแพ็ค</dt><dd>${show(s.valuePerPack)}</dd></div>` : ''}
      ${g ? `<div><dt>เทียบเฉลี่ย ${state.days} วัน</dt><dd>${C.direction(g.pct) === 'flat' ? 'ทรงตัว' : g.delta > 0 ? '▲ ขึ้น' : '▼ ลง'} ${show(Math.abs(g.delta))} (${pct(g.pct)})</dd></div>` : ''}
      <div><dt>ขายแล้ว</dt><dd>${show(s.sold)}</dd></div></dl>`}
      ${warn.length ? `<p class="warn">${warn.join('<br>')}</p>` : ''}`;
  }

  function renderPurchases() {
    fill('pKind', 'ทุกหมวด', C.KINDS.map((k) => [k, k]));
    const kind = $('pKind').value, sort = $('pSort').value;
    const rows = state.purchases.filter((p) => !kind || p.kind === kind).map((p) => ({
      p, s: C.summarize(state, p.id), g: C.groupMovement(state.cards.filter((c) => c.purchaseId === p.id), state.days, state.currency, state.rates),
      seal: p.sealed && p.sealedPrice && p.pricePerPack ? p.sealedPrice / p.pricePerPack - 1 : null }));
    if (sort === 'profit') rows.sort((a, b) => b.s.profit - a.s.profit);
    else if (sort === 'up') { const m = (r) => (r.g ? r.g.pct : r.seal === null ? -Infinity : r.seal); rows.sort((a, b) => (m(b) > m(a) ? 1 : m(b) < m(a) ? -1 : 0)); }
    else rows.sort((a, b) => b.p.date.localeCompare(a.p.date));
    $('purchases').innerHTML = rows.map(({ p, s, g, seal }) => `<li><div class="row between"><h3>${esc(p.name)}</h3><b class="${s.unpriced || s.sealedUnpriced || s.unconverted ? '' : tone(s.profit)}">${s.unconverted ? 'ไม่มีอัตราแลกเปลี่ยน' : (s.profit > 0.005 ? 'กำไร ' : s.profit < -0.005 ? 'ขาดทุน ' : 'เท่าทุน ') + show(Math.abs(s.profit))}</b></div>
        <p>${p.packs} แพ็ค × ${fmt(p.pricePerPack, p.currency)}${p.extra ? ' + ' + fmt(p.extra, p.currency) : ''} = ${fmt(C.purchaseCost(p), p.currency)}</p>
        ${g ? `<p>การ์ดจากแพ็คนี้ ${moveText(g.pct)} เทียบเฉลี่ย ${state.days} วัน</p>` : ''}
        ${p.sealed ? `<p>ยังไม่เปิด ${p.sealed} แพ็ค ${seal === null ? (p.sealedPrice ? '' : 'ยังไม่มีราคาตอนนี้') : moveText(seal) + ' จากราคาที่ซื้อ'}</p>` : ''}
        <p class="small">${[p.kind, p.setName !== p.name ? p.setName : '', p.date ? new Date(p.date + 'T00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' }) : '', `การ์ด ${s.copies} ใบ${s.unpriced ? ` (${s.unpriced} ใบยังไม่มีราคา)` : ''}`].filter(Boolean).map(esc).join(' · ')}</p>
        <div class="links">${p.setId ? `<button type="button" class="link" data-market="${esc(p.id)}">ใบไหนในชุดนี้กำลังขึ้น</button>` : ''}<button type="button" class="link" data-edit="${esc(p.id)}">แก้ไข</button><button type="button" class="link" data-del="${esc(p.id)}">ลบ</button></div></li>`)
      .join('') || `<li class="empty">${state.purchases.length ? 'ไม่มีแพ็คในหมวดนี้' : 'ยังไม่มีแพ็ค'}</li>`;
  }

  const byMove = (dir) => (a, b) => {
    const x = C.movement(a, state.days), y = C.movement(b, state.days);
    return x === null ? (y === null ? 0 : 1) : y === null ? -1 : (y - x) * dir;
  };
  const catPairs = (list) => uniq(list.map((c) => c.category)).map((k) => [k, C.CATEGORIES[k] || k]);
  const rarityPairs = (list) => uniq(list.map((c) => c.rarity)).map((k) => [k, k]);

  function renderCards() {
    const all = state.cards;
    fill('fCat', 'ทุกประเภท', catPairs(all)); fill('fRarity', 'ทุกระดับ', rarityPairs(all)); fill('fSet', 'ทุกชุด', uniq(all.map((c) => c.set)).map((k) => [k, k]));
    fill('fRound', 'ทุกแพ็ค', state.purchases.map((p) => [p.id, p.name]).concat([['-', 'ไม่ระบุแพ็ค']]));
    const f = { move: $('fMove').value, cat: $('fCat').value, rarity: $('fRarity').value, set: $('fSet').value, round: $('fRound').value, sort: $('fSort').value };
    const total = (c) => { const u = C.unitPrice(c); return u ? conv(u.amount * c.qty, u.currency) || 0 : -1; };
    const list = all.filter((c) => (!f.move || C.direction(C.movement(c, state.days)) === f.move) && (!f.cat || c.category === f.cat) && (!f.rarity || c.rarity === f.rarity)
      && (!f.set || c.set === f.set) && (!f.round || (c.purchaseId || '-') === f.round));
    list.sort(f.sort === 'up' ? byMove(1) : f.sort === 'down' ? byMove(-1) : f.sort === 'name' ? (a, b) => a.name.localeCompare(b.name) : (a, b) => total(b) - total(a));
    const copies = list.reduce((n, c) => n + c.qty, 0), worth = list.reduce((n, c) => n + Math.max(0, total(c)), 0);
    const times = list.filter((c) => c.priceAt && !c.manual && !c.sold).map((c) => c.priceAt);
    $('cardCount').innerHTML = copies ? `${copies} ใบ รวม <b>${show(worth)}</b>${times.length ? ` <span class="small">ราคาอัปเดตเมื่อ ${when(Math.min(...times))}</span>` : ''}` : '';
    $('refresh').hidden = !all.some((c) => c.apiId); $('cardFilters').hidden = !all.length;
    $('cards').innerHTML = list.map((c) => {
      const u = C.unitPrice(c);
      const from = !u ? '' : u.kind === 'sold' ? 'ขายแล้ว' : u.kind === 'manual' ? 'ราคาที่ใส่เอง' : C.SOURCES[u.source] + ' · ' + variantName(u);
      return `<li><button type="button" class="tile" data-card="${esc(c.id)}">${picture(c)}<span class="n">${esc(c.name)}${c.qty > 1 ? ' × ' + c.qty : ''}</span>
        <span class="s">${esc([c.set, c.number, c.rarity].filter(Boolean).join(' · '))}</span><b>${u ? inMine(u.amount * c.qty, u.currency) : 'ยังไม่มีราคา'}</b><span class="mv">${moveText(C.movement(c, state.days))}</span><span class="s">${esc(from)}</span></button></li>`;
    }).join('') || `<li class="empty">${all.length ? 'ไม่มีการ์ดที่ตรงกับตัวกรองนี้' : 'ยังไม่มีการ์ด ค้นหาชื่อการ์ดด้านบนแล้วแตะเพื่อเพิ่ม'}</li>`;
  }

  /* ---------- market: one set at a time ---------- */
  let market = null, scanNo = 0;
  const marketCache = {};
  function renderMarket() {
    $('mBody').hidden = !market;
    if (market) {
      fill('mCat', 'ทุกประเภท', catPairs(market.cards)); fill('mRarity', 'ทุกระดับ', rarityPairs(market.cards));
      const g = C.groupMovement(market.cards, state.days, 'EUR', {});
      $('mStatus').innerHTML = `<h3>${esc(market.name)}</h3>${g ? `<p class="big ${C.direction(g.pct) === 'flat' ? '' : tone(g.delta)}">${TREND[C.direction(g.pct)]}${pct(g.pct)}</p><p>มูลค่ารวมของการ์ดแบบปกติทุกใบ ใบละหนึ่ง คือ ${inMine(g.now, 'EUR')} เทียบกับเฉลี่ย ${state.days} วัน มี ${g.up} ใบขึ้น ${g.down} ใบลง จาก ${g.covered} ใบที่มีราคา</p>` : '<p>ชุดนี้ยังไม่มีข้อมูลราคา</p>'}${market.failed ? `<p class="small">ดึงไม่สำเร็จ ${market.failed} ใบ กดดูราคาทั้งชุดอีกครั้งเพื่อลองใหม่</p>` : ''}`;
      const move = $('mMove').value, cat = $('mCat').value, rarity = $('mRarity').value, min = +$('mMin').value;
      const eur = (c) => { const u = C.unitPrice(c); return u && u.currency === 'EUR' ? u.amount : 0; };
      const list = market.cards.filter((c) => eur(c) > 0 && eur(c) >= min && (!move || C.direction(C.movement(c, state.days)) === move) && (!cat || c.category === cat) && (!rarity || c.rarity === rarity)).sort(byMove(move === 'down' ? -1 : 1));
      $('mCards').innerHTML = list.map((c) => `<li><button type="button" class="tile" data-found="${esc(c.apiId)}" data-lang="${esc(c.lang)}">${picture(c)}<span class="n">${esc(c.name)}</span><span class="s">${esc([c.number, c.rarity].filter(Boolean).join(' · '))}</span><b>${inMine(eur(c), 'EUR')}</b><span class="mv">${moveText(C.movement(c, state.days))}</span></button></li>`).join('')
        || '<li class="empty">ไม่มีการ์ดที่ตรงกับตัวกรอง ลองลดราคาขั้นต่ำหรือเลือกแนวโน้มอื่น</li>';
    }
    const k = state.days === 7 ? 'p7' : 'p30', rows = state.scans.filter((x) => x[k] !== null).sort((a, b) => b[k] - a[k]);
    $('scans').innerHTML = rows.length ? `<h3>เปรียบเทียบชุดที่ดูแล้ว</h3><p class="small">เรียงจากชุดที่มูลค่าขึ้นมากสุด เทียบเฉลี่ย ${state.days} วัน</p>` + rows.map((x) => `<button type="button" data-lang="${esc(x.lang)}" data-set="${esc(x.id)}"><span>${esc(x.name)}</span>${moveText(x[k])}<span class="small">${esc(LANGNAME[x.lang])} · ดูเมื่อ ${when(x.at)}</span><b>${inMine(x.eur, 'EUR')}</b></button>`).join('') : '';
  }
  const LANGNAME = { en: 'อังกฤษ', ja: 'ญี่ปุ่น', th: 'ไทย' };
  async function openMarket(lang, id, name) {
    const no = ++scanNo, key = lang + '/' + id, cached = marketCache[key];
    if (cached && !cached.failed && Date.now() - cached.at < STALE) { market = cached; renderMarket(); return; }
    market = null; renderMarket();
    const bar = (d, t) => { if (no === scanNo) $('mStatus').innerHTML = `<p>กำลังดึงราคา ${esc(name)}${t ? ` ${d}/${t} ใบ` : ''}</p><progress max="${t || 1}" value="${d}"></progress>`; };
    bar(0, 0);
    try {
      const r = await Api.scan(lang, id, bar, () => no !== scanNo);
      if (no !== scanNo) return;
      if (r.total && r.failed === r.total) throw new Error('offline');
      r.cards.forEach((c) => { c.qty = 1; c.choice = C.defaultChoice(c.prices.filter((o) => o.source === 'cardmarket')); });
      market = marketCache[key] = { cards: r.cards, failed: r.failed, name, at: Date.now() };
      const g7 = C.groupMovement(r.cards, 7, 'EUR', {}), g30 = C.groupMovement(r.cards, 30, 'EUR', {});
      if (!r.failed && (g7 || g30)) {
        state.scans = [{ lang, id, name, at: Date.now(), p7: g7 && g7.pct, p30: g30 && g30.pct, eur: (g30 || g7).now }].concat(state.scans.filter((x) => x.lang !== lang || x.id !== id)).slice(0, 60);
        save();
      }
      renderMarket();
    } catch (e) { if (no === scanNo) $('mStatus').innerHTML = `<p class="empty">${NET}</p>`; }
  }

  function renderRates() {
    const r = state.rates;
    $('rateInfo').textContent = r.THB && r.USD
      ? `1 EUR = ${r.SEK ? r.SEK.toFixed(2) + ' โครนา = ' : ''}${r.THB.toFixed(2)} บาท${r.SEK ? `, 1 USD = ${(r.SEK / r.USD).toFixed(2)} โครนา, 1 SEK = ${(r.THB / r.SEK).toFixed(2)} บาท` : ''} (${state.ratesManual ? 'ใส่เอง' : 'อัปเดต ' + when(state.ratesAt)})`
      : 'ยังไม่มีอัตราแลกเปลี่ยน';
    for (const c of ['THB', 'SEK', 'USD']) if (document.activeElement !== $('rate' + c)) $('rate' + c).value = r[c] ? +r[c].toFixed(4) : '';
  }
  function render() { $('currency').value = state.currency; $('days').value = state.days; renderSummary(); renderPurchases(); renderCards(); renderMarket(); renderRates(); }

  /* ---------- purchases ---------- */
  let editing = null;
  const numOf = (id) => { const v = $(id).valueAsNumber; return isFinite(v) && v >= 0 ? v : 0; };
  const pickedName = (id) => { const o = $(id).selectedOptions[0]; return (o && o.value && o.dataset.name) || ''; };
  function buyTotal() {
    const n = numOf('buyPacks') * numOf('buyPrice') + numOf('buyExtra');
    $('buyTotal').textContent = n ? 'รวม ' + fmt(n, $('buyCurrency').value) : '';
    $('buySealed').max = Math.max(1, Math.floor(numOf('buyPacks'))) || '';
  }
  function resetBuy() {
    const last = state.purchases[0];
    editing = null; $('buyForm').reset(); $('buyCurrency').value = last ? last.currency : state.currency;
    $('buyLang').value = last ? last.lang : state.lang; fillSets('buyLang', 'buySet');
    $('buyDate').value = today(); $('buySave').textContent = 'เพิ่มแพ็ค'; $('buyCancel').hidden = true; buyTotal();
  }
  $('buyKind').innerHTML = C.KINDS.map((k) => `<option>${k}</option>`).join('');
  $('buyForm').addEventListener('input', buyTotal);
  $('buyCancel').onclick = resetBuy;
  $('buyForm').onsubmit = (e) => {
    e.preventDefault();
    const setName = pickedName('buySet'), packs = Math.max(1, Math.floor(numOf('buyPacks')));
    const p = {
      id: editing || newId(), name: $('buyName').value.trim() || setName || 'แพ็คที่ซื้อ ' + (state.purchases.length + 1), date: $('buyDate').value,
      packs, pricePerPack: numOf('buyPrice'), extra: numOf('buyExtra'), currency: $('buyCurrency').value,
      kind: $('buyKind').value, setId: $('buySet').value || null, setName, lang: $('buyLang').value,
      sealed: Math.min(packs, Math.floor(numOf('buySealed'))), sealedPrice: numOf('buySealedPrice') || null,
    };
    const i = state.purchases.findIndex((x) => x.id === editing);
    if (i >= 0) state.purchases[i] = p; else state.purchases.unshift(p);
    commit(); toast(i >= 0 ? 'บันทึกแพ็คแล้ว' : 'เพิ่มแพ็คแล้ว'); resetBuy();
  };
  $('purchases').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const p = state.purchases.find((x) => x.id === (b.dataset.edit || b.dataset.del || b.dataset.market)); if (!p) return;
    if (b.dataset.market) { showTab('market'); pickMarket(p.lang, p.setId, p.setName || p.name); return; }
    if (b.dataset.del) {
      removeWithUndo('ลบแพ็คแล้ว การ์ดที่ได้ยังอยู่', () => {
        state.purchases = state.purchases.filter((x) => x !== p);
        state.cards.forEach((c) => { if (c.purchaseId === p.id) c.purchaseId = null; });
      });
      if (editing === p.id) resetBuy();
      return;
    }
    editing = p.id; $('buyKind').value = p.kind; $('buyLang').value = p.lang; fillSets('buyLang', 'buySet', p.setId, p.setName);
    $('buySealed').value = p.sealed || ''; $('buySealedPrice').value = p.sealedPrice || '';
    $('buyName').value = p.name; $('buyPacks').value = p.packs; $('buyPrice').value = p.pricePerPack; $('buyExtra').value = p.extra || '';
    $('buyCurrency').value = p.currency; $('buyDate').value = p.date; $('buySave').textContent = 'บันทึก'; $('buyCancel').hidden = false;
    buyTotal(); $('buyName').focus();
  };

  /* ---------- search ---------- */
  let searchNo = 0;
  const setLists = {}, setTicket = {};
  /* `keep` stays selectable even when the list cannot be loaded, so editing offline never drops a pack's set. */
  async function fillSets(langId, setId, keep, keepName) {
    const lang = $(langId).value, none = setId === 'set' ? 'ทุกชุด' : setId === 'mSet' ? 'เลือกชุด' : 'ไม่ระบุ', ticket = setTicket[setId] = {};
    const option = (id, name, text) => `<option value="${esc(id)}" data-name="${esc(name)}">${esc(text)}</option>`;
    $(setId).innerHTML = `<option value="">${none}</option>` + (keep ? option(keep, keepName, keepName) : ''); if (keep) $(setId).value = keep;
    try {
      const list = await (setLists[lang] = setLists[lang] || Api.sets(lang));
      if (setTicket[setId] !== ticket) return;
      const now = $(setId).value;
      $(setId).innerHTML = `<option value="">${none}</option>` + (keep && !list.some((x) => x.id === keep) ? option(keep, keepName, keepName) : '') + list.map((x) => option(x.id, x.name, `${x.name} (${x.id})`)).join('');
      $(setId).value = now;
    } catch (e) { delete setLists[lang]; }
  }
  const message = (t) => { $('results').innerHTML = `<p class="empty" role="status">${esc(t)}</p>`; };
  async function runSearch() {
    const text = $('q').value.trim(), setId = $('set').value, lang = $('lang').value, no = ++searchNo;
    if (!setId && !C.parseQuery(text).name) return message(text ? 'ใส่ชื่อการ์ดด้วย หรือเลือกชุดก่อนถ้าจะค้นด้วยเลขอย่างเดียว' : 'พิมพ์ชื่อการ์ด หรือเลือกชุดการ์ดก่อน');
    message('กำลังค้นหา…');
    try {
      const list = await Api.search(lang, text, setId);
      if (no !== searchNo) return;
      if (!list.length) return message('ไม่พบการ์ด ลองพิมพ์ชื่อให้สั้นลง หรือตรวจภาษาการ์ดและชุดที่เลือก');
      const LIMIT = 300;
      $('results').innerHTML = `<div class="found"><div class="row between"><p>พบ ${list.length} ใบ${list.length > LIMIT ? ` แสดง ${LIMIT} ใบแรก` : ''} แตะเพื่อดูราคา</p><button type="button" class="link" id="closeFound">ปิดผลค้นหา</button></div>
        <ul class="plain grid">${list.slice(0, LIMIT).map((c) => `<li><button type="button" class="tile" data-found="${esc(c.id)}" data-lang="${esc(lang)}">${picture(c)}<span class="n">${esc(c.name)}</span><span class="s">${esc(c.id)}</span></button></li>`).join('')}</ul></div>`;
    } catch (e) { if (no === searchNo) message(NET); }
  }
  $('searchForm').onsubmit = (e) => { e.preventDefault(); runSearch(); };
  $('set').onchange = () => { if ($('set').value) runSearch(); };
  $('lang').onchange = () => { state.lang = $('lang').value; save(); fillSets('lang', 'set'); $('results').innerHTML = ''; searchNo++; };
  let opening = false;
  const pickMarket = (lang, id, name) => { $('mLang').value = lang; fillSets('mLang', 'mSet', id, name); openMarket(lang, id, name); };
  $('mLang').onchange = () => fillSets('mLang', 'mSet');
  $('marketForm').onsubmit = (e) => {
    e.preventDefault();
    if (!$('mSet').value) { fillSets('mLang', 'mSet'); $('mStatus').innerHTML = '<p class="empty">เลือกชุดการ์ดก่อน</p>'; return; }
    openMarket($('mLang').value, $('mSet').value, pickedName('mSet'));
  };
  $('scans').onclick = (e) => { const b = e.target.closest('[data-set]'); if (b) { pickMarket(b.dataset.lang, b.dataset.set, b.firstElementChild.textContent); $('mStatus').scrollIntoView({ block: 'center' }); } };
  for (const id of ['mMove', 'mCat', 'mRarity', 'mMin']) $(id).onchange = renderMarket;
  for (const id of ['fMove', 'fCat', 'fRarity', 'fSet', 'fRound', 'fSort']) $(id).onchange = renderCards;
  for (const id of ['pKind', 'pSort']) $(id).onchange = renderPurchases;
  $('days').onchange = () => { state.days = +$('days').value; commit(); };

  const TABS = ['cards', 'packs', 'market'];
  function showTab(name) {
    for (const t of TABS) { const on = t === name; $('p-' + t).hidden = !on; $('tab-' + t).setAttribute('aria-selected', on); $('tab-' + t).tabIndex = on ? 0 : -1; }
    if (location.hash.slice(1) !== name) history.replaceState(null, '', '#' + name);
  }
  TABS.forEach((t, i) => {
    $('tab-' + t).onclick = () => showTab(t);
    $('tab-' + t).onkeydown = (e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return;
      const n = TABS[(i + d + TABS.length) % TABS.length]; showTab(n); $('tab-' + n).focus();
    };
  });

  $('results').onclick = (e) => {
    if (e.target.closest('#closeFound')) { $('results').innerHTML = ''; return; }
    openFound(e.target.closest('[data-found]'));
  };
  $('mCards').onclick = (e) => openFound(e.target.closest('[data-found]'));
  async function openFound(b) {
    if (!b || opening) return;
    opening = true; toast('กำลังดึงราคา…');
    try {
      const c = await Api.card(b.dataset.lang, b.dataset.found);
      $('toast').textContent = '';
      if (!c) return toast('ไม่พบข้อมูลการ์ดใบนี้');
      openCard(Object.assign(c, { qty: 1, choice: C.defaultChoice(c.prices, state.source), priceAt: c.prices.length ? Date.now() : null, manual: null, sold: null, purchaseId: lastRound() }), true);
    } catch (err) { toast(NET); } finally { opening = false; }
  }
  let round;
  const lastRound = () => (round === null || state.purchases.some((p) => p.id === round) ? round : (state.purchases[0] || { id: null }).id);
  $('addManual').onclick = () => openCard({ apiId: null, lang: state.lang, name: '', set: '', setId: null, rarity: '', category: '', number: '', image: null, qty: 1, prices: [], choice: null, priceAt: null, manual: null, sold: null, purchaseId: lastRound() }, true);

  /* ---------- card dialog ---------- */
  let current = null, isNew = false;
  const curSelect = (id, v) => `<select id="${id}" aria-label="สกุลเงิน">${C.CURRENCIES.map((c) => `<option${c === v ? ' selected' : ''}>${c}</option>`).join('')}</select>`;
  const amountRow = (id, label, m, hint) => `<div class="full pair row"><label>${label}<input id="${id}" type="number" inputmode="decimal" min="0" step="any" value="${m ? m.amount : ''}" placeholder="${hint}"></label>${curSelect(id + 'Cur', m ? m.currency : state.currency)}</div>`;

  function openCard(card, fresh) {
    current = card; isNew = fresh;
    const q = encodeURIComponent([card.name, card.number].filter(Boolean).join(' '));
    const prices = card.prices.map((o) => `<label class="opt"><input type="radio" name="choice" value="${esc(C.keyOf(o))}"${C.keyOf(o) === card.choice ? ' checked' : ''}><span>${C.SOURCES[o.source]} · ${esc(variantName(o))}</span><b>${inMine(o.amount, o.currency)}${o.currency !== state.currency ? `<br><span class="small">${fmt(o.amount, o.currency)}</span>` : ''}</b></label>`).join('');
    $('cardForm').innerHTML = `${picture(card)}
      <div>${card.apiId ? `<h2 id="dlgTitle">${esc(card.name)}</h2><p>${esc(card.set)}</p><p class="small">${esc(['เลข ' + card.number, card.rarity, C.CATEGORIES[card.category]].filter(Boolean).join(' · '))}</p>`
        : `<h2 id="dlgTitle">การ์ดที่ใส่เอง</h2><label>ชื่อการ์ด<input id="cName" maxlength="200" value="${esc(card.name)}"></label>`}
        ${card.apiId ? `<p class="small">เทียบราคาเอง: <a target="_blank" rel="noopener" href="https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=${q}">Cardmarket</a>, <a target="_blank" rel="noopener" href="https://www.tcgplayer.com/search/pokemon/product?q=${q}">TCGplayer</a>, <a target="_blank" rel="noopener" href="https://www.ebay.com/sch/i.html?LH_Sold=1&amp;LH_Complete=1&amp;_nkw=${q}">eBay ที่ขายแล้ว</a></p>` : ''}</div>
      ${card.apiId ? `<fieldset class="full"><legend>ราคาตลาด เลือกแบบที่ตรงกับการ์ดของคุณ</legend>${prices || '<p class="empty">ยังไม่มีราคาตลาดของการ์ดใบนี้ ใส่ราคาเองด้านล่างได้</p>'}</fieldset>` : ''}
      <label class="full">จำนวนใบ<input id="cQty" type="number" inputmode="numeric" min="1" step="1" value="${card.qty}"></label>
      <label class="full">ได้จากแพ็คไหน<select id="cRound"><option value="">ไม่ระบุ</option>${state.purchases.map((p) => `<option value="${esc(p.id)}"${p.id === card.purchaseId ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      ${amountRow('cManual', 'ราคาต่อใบที่ใส่เอง', card.manual, card.apiId ? 'ว่างไว้เพื่อใช้ราคาตลาด' : 'ราคาต่อใบ')}
      ${amountRow('cSold', 'ขายไปแล้วใบละ', card.sold, 'ว่างไว้ถ้ายังไม่ขาย')}
      <div class="full actions"><button class="primary" value="save">${fresh ? 'เพิ่มการ์ด' : 'บันทึก'}</button><button value="cancel">ยกเลิก</button>${fresh ? '' : '<button class="del" value="delete">ลบการ์ด</button>'}</div>`;
    $('dlg').returnValue = ''; $('dlg').showModal();
  }
  const amountOf = (id) => { const v = $(id).valueAsNumber; return isFinite(v) && v >= 0 ? { amount: v, currency: $(id + 'Cur').value } : null; };
  $('cardForm').onsubmit = (e) => {
    const nameless = $('cName') && !$('cName').value.trim();
    if ((!e.submitter || e.submitter.value === 'save') && nameless) { e.preventDefault(); $('cName').focus(); toast('ใส่ชื่อการ์ดก่อน'); }
  };
  $('dlg').addEventListener('close', () => {
    const action = $('dlg').returnValue, card = current; current = null;
    if (!card) return;
    if (action === 'delete') return removeWithUndo('ลบการ์ดแล้ว', () => { state.cards = state.cards.filter((c) => c.id !== card.id); });
    if (action !== 'save') return;
    /* A price refresh may have run while the dialog was open, so write to the live card. */
    const target = isNew ? Object.assign(card, { id: newId() }) : state.cards.find((c) => c.id === card.id);
    if (!target) return;
    if ($('cName')) target.name = $('cName').value.trim();
    const picked = $('cardForm').querySelector('[name=choice]:checked');
    if (picked && target.prices.some((o) => C.keyOf(o) === picked.value)) { target.choice = picked.value; state.source = picked.value.split('|')[0]; }
    target.qty = Math.max(1, Math.floor(numOf('cQty')));
    target.purchaseId = $('cRound').value || null;
    if (isNew) round = target.purchaseId;
    target.manual = amountOf('cManual'); target.sold = amountOf('cSold');
    if (isNew) state.cards.unshift(target);
    toast(isNew ? 'เพิ่มการ์ดแล้ว' : 'บันทึกการ์ดแล้ว'); commit();
  });
  $('cards').onclick = (e) => {
    const b = e.target.closest('[data-card]'); if (!b) return;
    const c = state.cards.find((x) => x.id === b.dataset.card); if (c) openCard(c, false);
  };
  /* A missing scan leaves the "no picture" text visible. */
  document.addEventListener('error', (e) => { if (e.target.matches && e.target.matches('.pic img')) e.target.remove(); }, true);

  /* ---------- live prices and rates ---------- */
  let refreshing = false;
  async function refreshPrices(all) {
    if (refreshing) return;
    const todo = state.cards.filter((c) => c.apiId && !c.sold && (all || !c.priceAt || Date.now() - c.priceAt > STALE));
    if (!todo.length) { if (all) toast('ไม่มีการ์ดที่ต้องอัปเดต'); return; }
    refreshing = true; const btn = $('refresh'); btn.disabled = true;
    const queue = todo.slice(); let done = 0, updated = 0, failed = 0;
    const worker = async () => {
      while (queue.length) {
        const c = queue.shift();
        try {
          const f = await Api.card(c.lang, c.apiId);
          /* Undo and import replace the objects: find the card again. */
          const live = state.cards.find((x) => x.id === c.id);
          if (f && live && C.applyPrices(live, f.prices, Date.now())) updated++;
        } catch (e) { failed++; }
        btn.textContent = `กำลังอัปเดต ${++done}/${todo.length}`;
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    refreshing = false; btn.disabled = false; btn.textContent = 'อัปเดตราคา'; commit();
    if (failed) toast(`อัปเดตไม่สำเร็จ ${failed} ใบ ยังใช้ราคาเดิมอยู่`);
    else if (all) toast(updated === todo.length ? `อัปเดตราคาแล้ว ${updated} ใบ` : `อัปเดตแล้ว ${updated} ใบ อีก ${todo.length - updated} ใบไม่มีราคาใหม่`);
  }
  $('refresh').onclick = () => { refreshPrices(true); if (!state.ratesManual) refreshRates(false); };

  async function refreshRates(tell) {
    try { state.rates = await Api.rates(); state.ratesAt = Date.now(); state.ratesManual = false; commit(); if (tell) toast('อัปเดตอัตราแลกเปลี่ยนแล้ว'); }
    catch (e) { if (tell || !state.rates.THB) toast('ดึงอัตราแลกเปลี่ยนไม่ได้ ใส่เองได้ท้ายหน้า'); }
  }
  $('rateAuto').onclick = () => refreshRates(true);
  $('rateForm').onsubmit = (e) => {
    e.preventDefault(); const r = {};
    for (const c of ['THB', 'SEK', 'USD']) if (numOf('rate' + c) > 0) r[c] = numOf('rate' + c);
    state.rates = r; state.ratesManual = true; state.ratesAt = Date.now(); commit(); toast('ใช้อัตราที่ใส่เองแล้ว');
  };
  $('currency').onchange = () => { state.currency = $('currency').value; commit(); if (!editing && !$('buyPacks').value) resetBuy(); };

  /* ---------- backup ---------- */
  $('export').onclick = () => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
    a.download = 'Card_Ken_Ab-' + today() + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('import').onclick = () => $('importFile').click();
  $('importFile').onchange = async () => {
    const f = $('importFile').files[0]; $('importFile').value = ''; if (!f) return;
    let next = null; try { next = C.normalize(JSON.parse(await f.text())); } catch (e) { /* not JSON */ }
    if (!next) return toast('ไฟล์นี้ไม่ใช่ข้อมูลสำรองของหน้านี้');
    removeWithUndo(`นำเข้าแล้ว: ${next.purchases.length} แพ็ค ${next.cards.length} การ์ด แทนที่ข้อมูลเดิม`, () => { state = next; });
    resetBuy();
  };

  /* Another tab saved: show its data instead of overwriting it later. */
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || !e.newValue) return;
    try { const s = C.normalize(JSON.parse(e.newValue)); if (s) { state = s; render(); } } catch (err) { /* ignore */ }
  });

  $('lang').value = $('mLang').value = state.lang;
  showTab(TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : state.purchases.length || state.cards.length ? 'cards' : 'packs');
  render(); resetBuy(); fillSets('lang', 'set'); fillSets('mLang', 'mSet'); refreshPrices(false);
  if (!state.ratesManual && (!state.ratesAt || Date.now() - state.ratesAt > STALE)) refreshRates(false);
})();
