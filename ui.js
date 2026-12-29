/* Page logic. Everything that comes from the network, storage or a backup is escaped before it is shown. */
(function () {
  'use strict';
  const C = window.CardsCore, Api = window.CardsApi, Scan = window.CardsScan;
  const { t, T, locale } = window.CardsText;
  const Who = window.CardsProfiles;
  const KEY = Who.dataKey(Who.id), STALE = 12 * 3600e3;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const NET = t('เชื่อมต่อไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่');

  let state = C.emptyState();
  try { state = C.normalize(JSON.parse(localStorage.getItem(KEY))) || state; } catch (e) { /* unreadable → start empty */ }

  /* Set when this profile was deleted: a price refresh still running must not bring its data back. */
  let gone = false;
  function save() {
    if (gone) return;
    try { localStorage.setItem(KEY, JSON.stringify(state)); syncSoon(); } catch (e) { toast('บันทึกลงเบราว์เซอร์ไม่ได้ กรุณาสำรองข้อมูลเป็นไฟล์'); }
  }
  const commit = () => { save(); render(); };

  const fmt = (n, cur) => new Intl.NumberFormat(locale, { style: 'currency', currency: cur, currencyDisplay: cur === 'SEK' && locale === 'th-TH' ? 'code' : 'narrowSymbol' }).format(Math.abs(n) < 0.005 ? 0 : n);
  const show = (n) => fmt(n, state.currency);
  const when = (t) => new Date(t).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const conv = (amount, cur) => C.convert(amount, cur, state.currency, state.rates);
  const inMine = (amount, cur) => { const v = conv(amount, cur); return v === null ? fmt(amount, cur) : show(v); };
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const VARIANTS = { 'cardmarket|normal': t('แบบปกติของการ์ดนี้'), 'cardmarket|holo': t('ฟอยล์ / Reverse'), normal: t('ปกติ'), holofoil: 'Holo', 'reverse-holofoil': 'Reverse holo' };
  const variantName = (o) => VARIANTS[C.keyOf(o)] || VARIANTS[o.variant] || o.variant;

  const pct = (m) => (m > 0 ? '+' : '') + (m * 100).toLocaleString(locale, { maximumFractionDigits: 1 }) + '%';
  const TREND = { up: '▲ ' + t('ขึ้น') + ' ', down: '▼ ' + t('ลง') + ' ', flat: t('ทรงตัว') + ' ' };
  const moveText = (m) => { const d = C.direction(m); return m === null ? '' : `<b class="${d === 'flat' ? '' : d}">${TREND[d]}${pct(m)}</b>`; };
  const options = (all, pairs, keep) => `<option value="">${all}</option>` + pairs.map(([v, label]) => `<option value="${esc(v)}"${v === keep ? ' selected' : ''}>${esc(label)}</option>`).join('');
  const uniq = (list) => [...new Set(list.filter(Boolean))].sort();
  /* Keeps the chosen filter as long as it still exists. */
  const fill = (id, all, pairs) => { const v = $(id).value; $(id).innerHTML = options(all, pairs, v); };

  let toastTimer;
  function toast(text, undo) {
    const el = $('toast'); clearTimeout(toastTimer); el.textContent = text;
    if (undo) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = t('เลิกทำ');
      b.onclick = () => { el.textContent = ''; undo(); }; el.append(b);
    }
    toastTimer = setTimeout(() => { el.textContent = ''; }, undo ? 8000 : 4000);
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
    return `<span class="pic">${t('ไม่มีรูป')}${src ? `<img src="${esc(src)}/low.webp" alt="" loading="lazy">` : ''}</span>`;
  };

  function renderSummary() {
    const s = C.summarize(state), max = Math.max(s.cost, s.value) || 1;
    const empty = !state.purchases.length && !state.cards.length;
    const verdict = empty ? t('เริ่มจากใส่แพ็คที่ซื้อในหมวดแพ็ค แล้วเพิ่มการ์ดที่ได้') : s.profit > 0.005 ? t('กำไร') : s.profit < -0.005 ? t('ขาดทุน') : t('เท่าทุน');
    const share = s.percent === null || empty ? '' : ` ${Math.abs(s.percent).toLocaleString(locale, { maximumFractionDigits: 1 })}%`;
    const warn = [], g = C.groupMovement(state.cards, state.days, state.currency, state.rates);
    if (s.sealedUnpriced) warn.push(T`แพ็คที่ยังไม่เปิด ${s.sealedUnpriced} แพ็คยังไม่มีราคาตอนนี้ จึงยังไม่รวมในมูลค่า`);
    if (s.unpriced) warn.push(T`การ์ด ${s.unpriced} ใบยังไม่มีราคา จึงยังไม่รวมในมูลค่า แตะการ์ดเพื่อใส่ราคาเอง`);
    if (s.unconverted) warn.push(T`${s.unconverted} รายการแปลงเป็น ${state.currency} ไม่ได้และยังไม่ถูกนับ เพราะไม่มีอัตราแลกเปลี่ยน ดึงหรือใส่ได้ท้ายหน้า`);
    $('summary').innerHTML = `
      <div><p class="verdict">${verdict}${share}</p><p class="big">${show(Math.abs(s.profit))}</p></div>
      <div class="bars"><div><p><span>${t('จ่ายไป')}</span><b>${show(s.cost)}</b></p><i style="width:${(s.cost / max) * 100}%"></i></div>
      <div class="val"><p><span>${t('มูลค่าตอนนี้')}</span><b>${show(s.value)}</b></p><i style="width:${(s.value / max) * 100}%"></i></div></div>
      ${empty ? '' : `<dl class="facts"><div><dt>${t('ซื้อไป')}</dt><dd>${T`${s.packs} แพ็ค`}</dd></div>
      ${s.packs ? `<div><dt>${t('ต้นทุนต่อแพ็ค')}</dt><dd>${show(s.costPerPack)}</dd></div><div><dt>${t('ได้คืนต่อแพ็ค')}</dt><dd>${show(s.valuePerPack)}</dd></div>` : ''}
      ${g ? `<div><dt>${T`เทียบเฉลี่ย ${state.days} วัน`}</dt><dd>${C.direction(g.pct) === 'flat' ? t('ทรงตัว') : g.delta > 0 ? '▲ ' + t('ขึ้น') : '▼ ' + t('ลง')} ${show(Math.abs(g.delta))} (${pct(g.pct)})</dd></div>` : ''}
      <div><dt>${t('ขายแล้ว')}</dt><dd>${show(s.sold)}</dd></div></dl>`}
      ${warn.length ? `<p class="warn">${warn.join('<br>')}</p>` : ''}`;
  }

  function renderPurchases() {
    fill('pKind', t('ทุกหมวด'), C.KINDS.map((k) => [k, t(k)]));
    const kind = $('pKind').value, sort = $('pSort').value;
    const rows = state.purchases.filter((p) => !kind || p.kind === kind).map((p) => ({
      p, s: C.summarize(state, p.id), g: C.groupMovement(state.cards.filter((c) => c.purchaseId === p.id), state.days, state.currency, state.rates),
      seal: p.sealed && p.sealedPrice && p.pricePerPack ? p.sealedPrice / p.pricePerPack - 1 : null }));
    if (sort === 'profit') rows.sort((a, b) => b.s.profit - a.s.profit);
    else if (sort === 'up') { const m = (r) => (r.g ? r.g.pct : r.seal === null ? -Infinity : r.seal); rows.sort((a, b) => (m(b) > m(a) ? 1 : m(b) < m(a) ? -1 : 0)); }
    else rows.sort((a, b) => b.p.date.localeCompare(a.p.date));
    $('purchases').innerHTML = rows.map(({ p, s, g, seal }) => `<li>${p.setId ? `<span class="boughtpic" data-pack="${esc(p.setId)}" data-lang="${esc(p.lang)}"></span>` : ''}<div class="row between"><h3>${esc(p.name)}</h3><b class="${s.unpriced || s.sealedUnpriced || s.unconverted ? '' : tone(s.profit)}">${s.unconverted ? t('ไม่มีอัตราแลกเปลี่ยน') : (s.profit > 0.005 ? t('กำไร') + ' ' : s.profit < -0.005 ? t('ขาดทุน') + ' ' : t('เท่าทุน') + ' ') + show(Math.abs(s.profit))}</b></div>
        <p>${T`${p.packs} แพ็ค`} × ${fmt(p.pricePerPack, p.currency)}${p.extra ? ' + ' + fmt(p.extra, p.currency) : ''} = ${fmt(C.purchaseCost(p), p.currency)}</p>
        ${g ? `<p>${t('การ์ดจากแพ็คนี้')} ${moveText(g.pct)} ${T`เทียบเฉลี่ย ${state.days} วัน`}</p>` : ''}
        ${p.sealed ? `<p>${T`ยังไม่เปิด ${p.sealed} แพ็ค`} ${seal === null ? (p.sealedPrice ? '' : t('ยังไม่มีราคาตอนนี้')) : moveText(seal) + ' ' + t('จากราคาที่ซื้อ')}</p>` : ''}
        <p class="small">${[t(p.kind), p.setName !== p.name ? p.setName : '', p.date ? new Date(p.date + 'T00:00').toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' }) : '', T`การ์ด ${s.copies} ใบ` + (s.unpriced ? ' ' + T`(${s.unpriced} ใบยังไม่มีราคา)` : '')].filter(Boolean).map(esc).join(' · ')}</p>
        <div class="links">${p.setId ? `<button type="button" class="link" data-market="${esc(p.id)}">${t('ใบไหนในชุดนี้กำลังขึ้น')}</button>` : ''}<button type="button" class="link" data-edit="${esc(p.id)}">${t('แก้ไข')}</button><button type="button" class="link" data-del="${esc(p.id)}">${t('ลบ')}</button></div></li>`)
      .join('') || `<li class="empty">${state.purchases.length ? t('ไม่มีแพ็คในหมวดนี้') : t('ยังไม่มีแพ็ค')}</li>`;
    if (rows.some((r) => r.p.setId)) loadPics().then((pics) => { for (const x of $('purchases').querySelectorAll('.boughtpic')) x.innerHTML = packPic(pics, x.dataset.lang, x.dataset.pack); });
  }

  const byMove = (dir) => (a, b) => {
    const x = C.movement(a, state.days), y = C.movement(b, state.days);
    return x === null ? (y === null ? 0 : 1) : y === null ? -1 : (y - x) * dir;
  };
  const catPairs = (list) => uniq(list.map((c) => c.category)).map((k) => [k, t(C.CATEGORIES[k] || k)]);
  const rarityPairs = (list) => uniq(list.map((c) => c.rarity)).map((k) => [k, k]);

  function renderCards() {
    const all = state.cards;
    fill('fCat', t('ทุกประเภท'), catPairs(all)); fill('fRarity', t('ทุกระดับ'), rarityPairs(all)); fill('fSet', t('ทุกชุด'), uniq(all.map((c) => c.set)).map((k) => [k, k]));
    fill('fRound', t('ทุกแพ็ค'), state.purchases.map((p) => [p.id, p.name]).concat([['-', t('ไม่ระบุแพ็ค')]]));
    const f = { move: $('fMove').value, cat: $('fCat').value, rarity: $('fRarity').value, set: $('fSet').value, round: $('fRound').value, sort: $('fSort').value };
    const total = (c) => { const u = C.unitPrice(c); return u ? conv(u.amount * c.qty, u.currency) || 0 : -1; };
    const list = all.filter((c) => (!f.move || C.direction(C.movement(c, state.days)) === f.move) && (!f.cat || c.category === f.cat) && (!f.rarity || c.rarity === f.rarity)
      && (!f.set || c.set === f.set) && (!f.round || (c.purchaseId || '-') === f.round));
    const order = { up: byMove(1), down: byMove(-1), name: (a, b) => a.name.localeCompare(b.name), value: (a, b) => total(b) - total(a) }[f.sort];
    const copies = list.reduce((n, c) => n + c.qty, 0), worth = list.reduce((n, c) => n + Math.max(0, total(c)), 0);
    const times = list.filter((c) => c.priceAt && !c.manual && !c.sold).map((c) => c.priceAt);
    $('cardCount').innerHTML = copies ? `${T`${copies} ใบ`} <b>${show(worth)}</b>${times.length ? ` <span class="small">${T`ราคาอัปเดตเมื่อ ${when(Math.min(...times))}`}</span>` : ''}` : '';
    $('refresh').hidden = !all.some((c) => c.apiId); $('cardFilters').hidden = !all.length;
    const tile = (c) => {
      const u = C.unitPrice(c);
      const from = !u ? '' : u.kind === 'sold' ? t('ขายแล้ว') : u.kind === 'manual' ? t('ราคาที่ใส่เอง') : C.SOURCES[u.source] + ' · ' + variantName(u);
      return `<li><button type="button" class="tile" data-card="${esc(c.id)}">${picture(c)}<span class="n">${esc(c.name)}${c.qty > 1 ? ' × ' + c.qty : ''}</span>
        <span class="s">${esc([state.grouped ? '' : c.set, c.number, c.rarity].filter(Boolean).join(' · '))}</span><b>${u ? inMine(u.amount * c.qty, u.currency) : t('ยังไม่มีราคา')}</b><span class="mv">${moveText(C.movement(c, state.days))}</span><span class="s">${esc(from)}</span></button></li>`;
    };
    const groups = C.binder(list), shelf = (cards) => `<ul class="plain grid">${(order ? cards.slice().sort(order) : cards).map(tile).join('')}</ul>`;
    /* How complete a set is comes from the whole collection, not from what the filters leave visible. */
    const owned = state.grouped ? new Map(C.binder(all).map((g) => [g.key, g])) : null;
    $('fGroup').value = state.grouped ? 'set' : '';
    $('cards').innerHTML = !list.length ? `<p class="empty">${all.length ? t('ไม่มีการ์ดที่ตรงกับตัวกรองนี้') : t('ยังไม่มีการ์ด ถ่ายรูปการ์ด หรือค้นหาชื่อด้านบนแล้วแตะเพื่อเพิ่ม')}</p>`
      : !state.grouped ? shelf(groups.flatMap((g) => g.cards))
      : groups.map((g) => {
        const o = owned.get(g.key), sum = g.cards.reduce((n, c) => n + Math.max(0, total(c)), 0);
        return `<section class="album"><div class="row between"><h3>${esc(g.name || t('ไม่ระบุชุด'))}${g.setId && g.lang !== 'en' ? ` <span class="small">${esc(LANGNAME[g.lang])}</span>` : ''}</h3><b>${show(sum)}</b></div>
          ${o.total ? `<p class="small">${T`สะสมแล้ว ${o.unique} จาก ${o.total} แบบ`}</p><progress max="${o.total}" value="${o.unique}"></progress>` : ''}${shelf(g.cards)}</section>`;
      }).join('');
  }

  /* ---------- market: one set at a time ---------- */
  let market = null, scanNo = 0;
  const marketCache = {};
  function renderMarket() {
    $('mBody').hidden = !market;
    if (market) {
      fill('mCat', t('ทุกประเภท'), catPairs(market.cards)); fill('mRarity', t('ทุกระดับ'), rarityPairs(market.cards));
      const g = C.groupMovement(market.cards, state.days, 'EUR', {});
      $('mStatus').innerHTML = `<h3>${esc(market.name)}</h3>${g ? `<p class="big ${C.direction(g.pct) === 'flat' ? '' : tone(g.delta)}">${TREND[C.direction(g.pct)]}${pct(g.pct)}</p><p>${T`มูลค่ารวมของการ์ดแบบปกติทุกใบ ใบละหนึ่ง คือ ${inMine(g.now, 'EUR')} เทียบกับเฉลี่ย ${state.days} วัน มี ${g.up} ใบขึ้น ${g.down} ใบลง จาก ${g.covered} ใบที่มีราคา`}</p>` : `<p>${t('ชุดนี้ยังไม่มีข้อมูลราคา')}</p>`}${market.failed ? `<p class="small">${T`ดึงไม่สำเร็จ ${market.failed} ใบ กดดูราคาทั้งชุดอีกครั้งเพื่อลองใหม่`}</p>` : ''}`;
      const move = $('mMove').value, cat = $('mCat').value, rarity = $('mRarity').value, min = +$('mMin').value;
      const eur = (c) => { const u = C.unitPrice(c); return u && u.currency === 'EUR' ? u.amount : 0; };
      const list = market.cards.filter((c) => eur(c) > 0 && eur(c) >= min && (!move || C.direction(C.movement(c, state.days)) === move) && (!cat || c.category === cat) && (!rarity || c.rarity === rarity)).sort(byMove(move === 'down' ? -1 : 1));
      $('mCards').innerHTML = list.map((c) => `<li><button type="button" class="tile" data-found="${esc(c.apiId)}" data-lang="${esc(c.lang)}">${picture(c)}<span class="n">${esc(c.name)}</span><span class="s">${esc([c.number, c.rarity].filter(Boolean).join(' · '))}</span><b>${inMine(eur(c), 'EUR')}</b><span class="mv">${moveText(C.movement(c, state.days))}</span></button></li>`).join('')
        || `<li class="empty">${t('ไม่มีการ์ดที่ตรงกับตัวกรอง ลองลดราคาขั้นต่ำหรือเลือกแนวโน้มอื่น')}</li>`;
    }
    const k = state.days === 7 ? 'p7' : 'p30', rows = state.scans.filter((x) => x[k] !== null).sort((a, b) => b[k] - a[k]);
    $('scans').innerHTML = rows.length ? `<h3>${t('เปรียบเทียบชุดที่ดูแล้ว')}</h3><p class="small">${T`เรียงจากชุดที่มูลค่าขึ้นมากสุด เทียบเฉลี่ย ${state.days} วัน`}</p>` + rows.map((x) => `<button type="button" data-lang="${esc(x.lang)}" data-set="${esc(x.id)}"><span>${esc(x.name)}</span>${moveText(x[k])}<span class="small">${esc(LANGNAME[x.lang])} · ${T`ดูเมื่อ ${when(x.at)}`}</span><b>${inMine(x.eur, 'EUR')}</b></button>`).join('') : '';
  }
  const LANGNAME = { en: t('อังกฤษ'), ja: t('ญี่ปุ่น'), th: t('ไทย') };
  async function openMarket(lang, id, name) {
    const no = ++scanNo, key = lang + '/' + id, cached = marketCache[key];
    if (cached && !cached.failed && Date.now() - cached.at < STALE) { market = cached; renderMarket(); return; }
    market = null; renderMarket();
    const bar = (d, n) => { if (no === scanNo) $('mStatus').innerHTML = `<p>${t('กำลังดึงราคา')} ${esc(name)}${n ? ` ${d}/${n}` : ''}</p><progress max="${n || 1}" value="${d}"></progress>`; };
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
      ? `1 EUR = ${r.SEK ? r.SEK.toFixed(2) + ' SEK = ' : ''}${r.THB.toFixed(2)} THB${r.SEK ? `, 1 USD = ${(r.SEK / r.USD).toFixed(2)} SEK, 1 SEK = ${(r.THB / r.SEK).toFixed(2)} THB` : ''} (${state.ratesManual ? t('ใส่เอง') : T`อัปเดต ${when(state.ratesAt)}`})`
      : t('ยังไม่มีอัตราแลกเปลี่ยน');
    for (const c of ['THB', 'SEK', 'USD']) if (document.activeElement !== $('rate' + c)) $('rate' + c).value = r[c] ? +r[c].toFixed(4) : '';
  }
  function render() { $('currency').value = state.currency; $('days').value = state.days; renderSummary(); renderPurchases(); renderCards(); renderMarket(); renderRates(); }

  /* ---------- purchases ---------- */
  let editing = null;
  const numOf = (id) => { const v = $(id).valueAsNumber; return isFinite(v) && v >= 0 ? v : 0; };
  const pickedName = (id) => { const o = $(id).selectedOptions[0]; return (o && o.value && o.dataset.name) || ''; };
  function buyTotal() {
    const n = numOf('buyPacks') * numOf('buyPrice') + numOf('buyExtra');
    $('buyTotal').textContent = n ? T`รวม ${fmt(n, $('buyCurrency').value)}` : '';
    $('buySealed').max = Math.max(1, Math.floor(numOf('buyPacks'))) || '';
  }
  function resetBuy() {
    const last = state.purchases[0];
    editing = null; $('buyForm').reset(); $('buyCurrency').value = last ? last.currency : state.currency;
    $('buyLang').value = last ? last.lang : state.lang; fillSets('buyLang', 'buySet');
    $('buyDate').value = today(); $('buySave').textContent = t('เพิ่มแพ็ค'); $('buyCancel').hidden = true; buyTotal();
  }
  $('buyKind').innerHTML = C.KINDS.map((k) => `<option value="${k}">${t(k)}</option>`).join('');
  $('buyForm').addEventListener('input', buyTotal);
  $('buyCancel').onclick = resetBuy;
  $('buyForm').onsubmit = (e) => {
    e.preventDefault();
    const setName = pickedName('buySet'), packs = Math.max(1, Math.floor(numOf('buyPacks')));
    const p = {
      id: editing || newId(), name: $('buyName').value.trim() || setName || T`แพ็คที่ซื้อ ${state.purchases.length + 1}`, date: $('buyDate').value,
      packs, pricePerPack: numOf('buyPrice'), extra: numOf('buyExtra'), currency: $('buyCurrency').value,
      kind: $('buyKind').value, setId: $('buySet').value || null, setName, lang: $('buyLang').value,
      sealed: Math.min(packs, Math.floor(numOf('buySealed'))), sealedPrice: numOf('buySealedPrice') || null,
    };
    const i = state.purchases.findIndex((x) => x.id === editing);
    if (i >= 0) state.purchases[i] = p; else state.purchases.unshift(p);
    commit(); toast(i >= 0 ? t('บันทึกแพ็คแล้ว') : t('เพิ่มแพ็คแล้ว')); resetBuy();
  };
  $('purchases').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const p = state.purchases.find((x) => x.id === (b.dataset.edit || b.dataset.del || b.dataset.market)); if (!p) return;
    if (b.dataset.market) { showTab('market'); pickMarket(p.lang, p.setId, p.setName || p.name); return; }
    if (b.dataset.del) {
      removeWithUndo(t('ลบแพ็คแล้ว การ์ดที่ได้ยังอยู่'), () => {
        state.purchases = state.purchases.filter((x) => x !== p);
        state.cards.forEach((c) => { if (c.purchaseId === p.id) c.purchaseId = null; });
      });
      if (editing === p.id) resetBuy();
      return;
    }
    editing = p.id; $('buyKind').value = p.kind; $('buyLang').value = p.lang; fillSets('buyLang', 'buySet', p.setId, p.setName);
    $('buySealed').value = p.sealed || ''; $('buySealedPrice').value = p.sealedPrice || '';
    $('buyName').value = p.name; $('buyPacks').value = p.packs; $('buyPrice').value = p.pricePerPack; $('buyExtra').value = p.extra || '';
    $('buyCurrency').value = p.currency; $('buyDate').value = p.date; $('buySave').textContent = t('บันทึก'); $('buyCancel').hidden = false;
    buyTotal(); $('buyName').focus();
  };

  /* ---------- search ---------- */
  let searchNo = 0;
  const setLists = {}, setTicket = {};
  /* `keep` stays selectable even when the list cannot be loaded, so editing offline never drops a pack's set. */
  /* ---------- pack chooser with pictures ---------- */
  /* The hidden <select> keeps the value; the button beside it shows it. TCGdex has set logos and card pictures, no photos of sealed packs. */
  let packPics = null;
  const loadPics = () => (packPics = packPics || fetch((location.protocol === 'file:' ? 'https://sasachro70-rgb.github.io/Card_Ken_Ab/' : '') + 'look/packs.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : {})).catch(() => { packPics = null; return {}; }));
  function packPic(pics, lang, id) {
    const [, logo, card] = (pics[lang] || {})[id] || [], ok = (u) => (u && C.safeImage(u) ? u : ''), src = ok(logo) || ok(card);
    return `<span class="packpic${ok(logo) ? '' : ' card'}"><b>${esc(id)}</b>${src ? `<img src="${esc(src)}" alt="" loading="lazy">` : ''}</span>`;
  }
  const pickButton = (setId) => document.querySelector(`[data-for="${setId}"]`);
  async function paintPick(setId) {
    const b = pickButton(setId), s = $(setId), o = s.selectedOptions[0], lang = $(b.dataset.lang).value, name = (s.value && o && o.dataset.name) || (o ? o.textContent : '');
    b.innerHTML = `<span>${esc(name)}</span>`; if (!s.value) return;
    const id = s.value, pics = await loadPics(); if ($(setId).value === id && $(b.dataset.lang).value === lang) b.innerHTML = packPic(pics, lang, id) + `<span>${esc(name)}</span>`;
  }
  let picking = null, packNo = 0;
  async function showPacks() {
    const no = ++packNo, { setId, lang } = picking, body = $('packsBody');
    for (const b of $('packsLang').children) b.setAttribute('aria-pressed', b.dataset.l === lang);
    if (!setLists[lang] || !packPics) body.innerHTML = `<p class="empty" role="status">${t('กำลังโหลด…')}</p>`;
    let list, pics;
    let gaps = {};
    try { [list, pics, gaps] = await Promise.all([setLists[lang] = setLists[lang] || Api.sets(lang), loadPics(), Api.more().then((x) => (x.short || {})[lang] || {})]); } catch (e) { delete setLists[lang]; if (no === packNo) body.innerHTML = `<p class="empty" role="status">${esc(NET)}</p>`; return; }
    if (no !== packNo) return;
    const q = $('packsFind').value.trim().toLowerCase(), info = pics[lang] || {}, groups = new Map(), now = $(setId).value, sameLang = $(pickButton(setId).dataset.lang).value === lang;
    /* Newest series first. */
    for (const name of new Set(Object.values(info).map((v) => v[0]).reverse())) groups.set(name, []);
    for (const s of list) { const g = (info[s.id] || [s.serie && typeof s.serie === 'string' ? s.serie : ''])[0]; if (q && !(s.name + ' ' + s.id + ' ' + g).toLowerCase().includes(q)) continue; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(s); }
    const none = $(setId).options[0].textContent;
    const parts = [...groups].filter(([, l]) => l.length).sort((a, b) => (a[0] === '' ? -1 : b[0] === '' ? 1 : 0)).map(([g, l]) => `<h3>${esc(g || t('ชุดใหม่'))}</h3><ul class="plain packgrid">${l.map((s) => `<li><button type="button" class="pack" data-id="${esc(s.id)}" data-name="${esc(s.name)}"${sameLang && s.id === now ? ' aria-current="true"' : ''}>${packPic(pics, lang, s.id)}<span class="n">${esc(s.name)}</span><span class="s">${esc(s.id)}${gaps[s.id] ? ' · ' + (!gaps[s.id][0] ? t('ไม่มีรายชื่อ') : gaps[s.id][1] ? t('ไม่ครบ') : t('อาจไม่ครบ')) : ''}</span></button></li>`).join('')}</ul>`);
    body.innerHTML = (q ? '' : `<button type="button" class="nopack" data-id="">${esc(none)}</button>`) + (parts.join('') || `<p class="empty">${t('ไม่พบชุดนี้ ลองเปลี่ยนภาษาด้านบน')}</p>`);
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.pickset'); if (!b) return;
    picking = { setId: b.dataset.for, lang: $(b.dataset.lang).value }; $('packsFind').value = ''; $('packs').showModal(); $('packs').scrollTop = 0; showPacks();
  });
  $('packsClose').onclick = () => $('packs').close();
  $('packsLang').onclick = (e) => { const b = e.target.closest('button'); if (b) { picking.lang = b.dataset.l; $('packs').scrollTop = 0; showPacks(); } };
  $('packsFind').oninput = showPacks;
  $('packsBody').onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const { setId, lang } = picking, langId = pickButton(setId).dataset.lang; $('packs').close();
    /* The language box follows the pack that was picked. */
    if ($(langId).value !== lang) { $(langId).value = lang; if (langId === 'lang') { state.lang = lang; save(); $('results').innerHTML = ''; } }
    if (b.dataset.id) { const f = fillSets(langId, setId, b.dataset.id, b.dataset.name); $(setId).dispatchEvent(new Event('change')); await f; } else { $(setId).value = ''; $(setId).dispatchEvent(new Event('change')); }
    paintPick(setId);
  };

  async function fillSets(langId, setId, keep, keepName) {
    const lang = $(langId).value, none = setId === 'set' ? t('ทุกชุด') : setId === 'mSet' ? t('เลือกชุด') : setId === 'sSet' ? t('ไม่รู้ ให้แอปหาให้') : t('ไม่ระบุ'), ticket = setTicket[setId] = {};
    const option = (id, name, text) => `<option value="${esc(id)}" data-name="${esc(name)}">${esc(text)}</option>`;
    $(setId).innerHTML = `<option value="">${none}</option>` + (keep ? option(keep, keepName, keepName) : ''); if (keep) $(setId).value = keep;
    paintPick(setId);
    try {
      const list = await (setLists[lang] = setLists[lang] || Api.sets(lang));
      if (setTicket[setId] !== ticket) return;
      const now = $(setId).value;
      $(setId).innerHTML = `<option value="">${none}</option>` + (keep && !list.some((x) => x.id === keep) ? option(keep, keepName, keepName) : '') + list.map((x) => option(x.id, x.name, `${x.name} (${x.id})`)).join('');
      $(setId).value = now; paintPick(setId);
    } catch (e) { delete setLists[lang]; }
  }
  /* Says plainly whether the list of a set is complete. `short` has the sets that are not: [cards known, cards in the set or 0 when unknown]. */
  async function howFull(lang, setId, q) {
    const x = await Api.more(), s = ((x.short || {})[lang] || {})[setId], fam = lang === 'en' && C.FAMILY[setId], own = `<button type="button" class="link" data-own>${t('ใส่การ์ดเอง')}</button>`;
    if (s) return `<p class="gap">${s[0] ? (s[1] ? T`รายชื่อชุดนี้ยังไม่ครบ มี ${s[0]} จาก ${s[1]} ใบ` : T`ชุดนี้มีรายชื่อ ${s[0]} ใบ แต่ยังยืนยันไม่ได้ว่าครบ`) : t('แหล่งข้อมูลยังไม่มีรายชื่อการ์ดของชุดนี้')} ${own}</p>`;
    return fam && !q.name && !q.number ? `<p class="small">${T`รวม Classic Collection และการ์ดพลังงานแล้ว ทั้งหมด ${fam.total} ใบ`}</p>` : '';
  }
  $('results').addEventListener('click', (e) => { if (e.target.closest('[data-own]')) $('addManual').click(); });
  const message = (text) => { $('results').innerHTML = `<p class="empty" role="status">${esc(text)}</p>`; };
  async function runSearch() {
    const text = $('q').value.trim(), setId = $('set').value, lang = $('lang').value, no = ++searchNo;
    if (!setId && !C.parseQuery(text).name) return message(text ? t('ใส่ชื่อการ์ดด้วย หรือเลือกชุดก่อนถ้าจะค้นด้วยเลขอย่างเดียว') : t('พิมพ์ชื่อการ์ด หรือเลือกชุดการ์ดก่อน'));
    message(t('กำลังค้นหา…'));
    try {
      const list = await Api.search(lang, text, setId);
      if (no !== searchNo) return;
      const full = setId ? await howFull(lang, setId, C.parseQuery(text)) : ''; if (no !== searchNo) return;
      if (!list.length && full) { $('results').innerHTML = `<div class="empty" role="status">${full}</div>`; return; }
      if (!list.length) return message(t('ไม่พบการ์ด ลองพิมพ์ชื่อให้สั้นลง หรือตรวจภาษาการ์ดและชุดที่เลือก'));
      const LIMIT = 300;
      $('results').innerHTML = `<div class="found"><div class="row between"><p>${T`พบ ${list.length} ใบ แตะเพื่อดูราคา`}${list.length > LIMIT ? ' ' + T`แสดง ${LIMIT} ใบแรก` : ''}</p><button type="button" class="link" id="closeFound">${t('ปิดผลค้นหา')}</button></div>${full}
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
    if (!$('mSet').value) { fillSets('mLang', 'mSet'); $('mStatus').innerHTML = `<p class="empty">${t('เลือกชุดการ์ดก่อน')}</p>`; return; }
    openMarket($('mLang').value, $('mSet').value, pickedName('mSet'));
  };
  $('scans').onclick = (e) => { const b = e.target.closest('[data-set]'); if (b) { pickMarket(b.dataset.lang, b.dataset.set, b.firstElementChild.textContent); $('mStatus').scrollIntoView({ block: 'center' }); } };
  for (const id of ['mMove', 'mCat', 'mRarity', 'mMin']) $(id).onchange = renderMarket;
  for (const id of ['fMove', 'fCat', 'fRarity', 'fSet', 'fRound', 'fSort']) $(id).onchange = renderCards;
  $('fGroup').onchange = () => { state.grouped = !!$('fGroup').value; save(); renderCards(); };
  for (const id of ['pKind', 'pSort']) $(id).onchange = renderPurchases;
  $('ui').value = window.CardsText.lang;
  $('ui').onchange = () => { window.CardsText.set($('ui').value); location.reload(); };
  $('days').onchange = () => { state.days = +$('days').value; commit(); };

  /* ---------- news ---------- */
  /* From the repository itself, because the copy on the page is only as new as the last release; that copy is the fallback. */
  const NEWS = 'https://raw.githubusercontent.com/sasachro70-rgb/Card_Ken_Ab/main/';
  const newsFile = async (f) => { for (const base of [NEWS, '']) try { const r = await fetch(base + f); if (r.ok) return await r.json(); } catch (e) { /* try the next */ } return null; };
  const day = (at, o) => new Intl.DateTimeFormat(locale + '-u-ca-gregory', Object.assign({ day: 'numeric', month: 'short', year: 'numeric' }, o)).format(new Date(at));
  let news = null, newsShown = 12, newsAt = 0;
  async function openNews() {
    if (Date.now() - newsAt < 6e5) return;
    newsAt = Date.now(); if (!news) $('nAt').textContent = t('กำลังโหลดข่าว…');
    const [picks, list] = await Promise.all([newsFile('news/picks.json'), newsFile('news/news.json')]);
    const safe = (x) => x && /^https:\/\//.test(x.link);
    if (picks) $('nPicks').innerHTML = picks.filter(safe).map((x) => `<li><a href="${esc(x.link)}" target="_blank" rel="noopener">${esc(x.title)}</a><p>${esc(x.text)}</p><span class="small">${x.sure ? '' : `<b>${t('ยังไม่ยืนยัน')}</b> · `}${esc(day(x.date))} · ${esc(x.source)}</span></li>`).join('');
    if (list) news = { at: list.at, items: list.items.filter(safe) };
    if (!list || !picks) newsAt = 0;
    showNews();
  }
  function showNews() {
    if (!news) { $('nAt').textContent = t('โหลดข่าวไม่ได้ เช็กอินเทอร์เน็ตแล้วเปิดแท็บนี้ใหม่'); return; }
    $('nAt').textContent = news.items.length ? T`อัปเดต ${day(news.at, { hour: '2-digit', minute: '2-digit' })} แตะเพื่ออ่านที่เว็บต้นทาง` : t('ยังไม่มีหัวข้อข่าว');
    $('nList').innerHTML = news.items.slice(0, newsShown).map((x) => `<li><a href="${esc(x.link)}" target="_blank" rel="noopener">${esc(x.title)}</a><span class="small">${esc(day(x.at))} · ${esc(x.source)}</span></li>`).join('');
    $('nMore').hidden = news.items.length <= newsShown;
  }
  /* ---------- shop ---------- */
  let shop = null, shopAt = 0, shopShown = 40;
  const shopLink = (x) => 'https://aquitaz.se/products/' + encodeURIComponent(x[8]).replace(/%25/g, '%');
  function loadShop() { if (!shop || Date.now() - shopAt > 36e5) { shopAt = Date.now(); shop = newsFile('news/shop.json').then((s) => { if (!s) shop = null; return s; }); } return shop; }
  async function showShop() {
    const s = await loadShop(); if (!s) { $('aAt').textContent = NET; return; }
    const q = $('aFind').value.trim().toLowerCase().split(/\s+/).filter(Boolean), lang = $('aLang').value, by = $('aSort').value;
    const l = s.items.filter((x) => (!lang || x[0] === lang) && q.every((w) => (x[3] + ' ' + x[4] + ' ' + x[1] + ' ' + x[2]).toLowerCase().includes(w))); if (by) l.sort((a, b) => (a[7] - b[7]) * (by === 'low' ? 1 : -1));
    $('aAt').textContent = T`พบ ${l.length} ใบ ราคาเมื่อ ${day(s.at)}`;
    $('aList').innerHTML = l.slice(0, shopShown).map((x) => `<li class="offer"><span><a target="_blank" rel="noopener" href="${shopLink(x)}">${esc(x[3])}</a><br><span class="small">${esc([x[4], x[2], LANGNAME[x[0]], x[5], x[6]].filter(Boolean).join(' · '))}</span></span><b>${inMine(x[7], 'SEK')}</b></li>`).join('');
    $('aMore').hidden = l.length <= shopShown;
  }
  $('aFind').oninput = $('aLang').onchange = $('aSort').onchange = () => { shopShown = 40; showShop(); };
  $('aMore').onclick = () => { shopShown += 40; showShop(); };
  $('mMode').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    for (const x of $('mMode').children) x.setAttribute('aria-pressed', x === b);
    $('mPrices').hidden = b.dataset.mode !== 'prices'; $('mShop').hidden = b.dataset.mode === 'prices'; if (!$('mShop').hidden) showShop();
  };
  $('nMore').onclick = () => { newsShown += 12; showNews(); };
  $('nMode').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    for (const x of $('nMode').children) x.setAttribute('aria-pressed', x === b);
    $('nNews').hidden = b.dataset.mode !== 'news'; $('nOutlook').hidden = b.dataset.mode === 'news';
  };

  const TABS = ['cards', 'packs', 'scan', 'market', 'news'];
  function showTab(name) {
    if (name === 'news') openNews();
    const bar = $('tab-' + name).parentElement, b = $('tab-' + name); bar.scrollLeft = b.offsetLeft - (bar.clientWidth - b.offsetWidth) / 2;
    for (const x of TABS) { const on = x === name; $('p-' + x).hidden = !on; $('tab-' + x).setAttribute('aria-selected', on); $('tab-' + x).tabIndex = on ? 0 : -1; }
    if (name === 'scan') fillScan(); else stopCamera();
    if (location.hash.slice(1) !== name) history.replaceState(null, '', '#' + name);
  }
  TABS.forEach((x, i) => {
    $('tab-' + x).onclick = () => showTab(x);
    $('tab-' + x).onkeydown = (e) => {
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
  const curSelect = (id, v) => `<select id="${id}" aria-label="${t('สกุลเงิน')}">${C.CURRENCIES.map((c) => `<option${c === v ? ' selected' : ''}>${c}</option>`).join('')}</select>`;
  const amountRow = (id, label, m, hint) => `<div class="full pair row"><label>${label}<input id="${id}" type="number" inputmode="decimal" min="0" step="any" value="${m ? m.amount : ''}" placeholder="${hint}"></label>${curSelect(id + 'Cur', m ? m.currency : state.currency)}</div>`;

  function openCard(card, fresh) {
    current = card; isNew = fresh;
    const q = encodeURIComponent([card.name, card.number].filter(Boolean).join(' '));
    const prices = card.prices.map((o) => `<label class="opt"><input type="radio" name="choice" value="${esc(C.keyOf(o))}"${C.keyOf(o) === card.choice ? ' checked' : ''}><span>${C.SOURCES[o.source]} · ${esc(variantName(o))}</span><b>${inMine(o.amount, o.currency)}${o.currency !== state.currency ? `<br><span class="small">${fmt(o.amount, o.currency)}</span>` : ''}</b></label>`).join('');
    $('cardForm').innerHTML = `${picture(card)}
      <div>${card.apiId ? `<h2 id="dlgTitle">${esc(card.name)}</h2><p>${esc(card.set)}</p><p class="small">${esc([T`เลข ${card.number}`, card.rarity, t(C.CATEGORIES[card.category] || '')].filter(Boolean).join(' · '))}</p>`
        : `<h2 id="dlgTitle">${t('การ์ดที่ใส่เอง')}</h2><label>${t('ชื่อการ์ด')}<input id="cName" maxlength="200" value="${esc(card.name)}"></label>`}
        ${card.apiId ? `<p class="small">${t('เทียบราคาเอง:')} <a target="_blank" rel="noopener" href="https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=${q}">Cardmarket</a>, <a target="_blank" rel="noopener" href="https://www.tcgplayer.com/search/pokemon/product?q=${q}">TCGplayer</a>, <a target="_blank" rel="noopener" href="https://www.ebay.com/sch/i.html?LH_Sold=1&amp;LH_Complete=1&amp;_nkw=${q}">${t('eBay ที่ขายแล้ว')}</a></p>` : ''}</div>
      ${card.apiId ? `<fieldset class="full"><legend>${t('ราคาตลาด เลือกแบบที่ตรงกับการ์ดของคุณ')}</legend>${prices || `<p class="empty">${t('ยังไม่มีราคาตลาดของการ์ดใบนี้ ใส่ราคาเองด้านล่างได้')}</p>`}</fieldset><div class="full" id="cShop"></div>` : ''}
      <label class="full">${t('จำนวนใบ')}<input id="cQty" type="number" inputmode="numeric" min="1" step="1" value="${card.qty}"></label>
      <label class="full">${t('ได้จากแพ็คไหน')}<select id="cRound"><option value="">${t('ไม่ระบุ')}</option>${state.purchases.map((p) => `<option value="${esc(p.id)}"${p.id === card.purchaseId ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      ${amountRow('cManual', t('ราคาต่อใบที่ใส่เอง'), card.manual, card.apiId ? t('ว่างไว้เพื่อใช้ราคาตลาด') : t('ราคาต่อใบ'))}
      ${amountRow('cSold', t('ขายไปแล้วใบละ'), card.sold, t('ว่างไว้ถ้ายังไม่ขาย'))}
      <div class="full actions"><button class="primary" value="save">${fresh ? t('เพิ่มการ์ด') : t('บันทึก')}</button><button value="cancel">${t('ยกเลิก')}</button>${fresh ? '' : `<button class="del" value="delete">${t('ลบการ์ด')}</button>`}</div>`;
    $('dlg').returnValue = ''; $('dlg').showModal();
    if (card.apiId) loadShop().then((s) => {
      const l = current === card && s ? C.offers(s.items, card) : []; if (!l.length) return;
      $('cShop').innerHTML = `<h3>${t('มีขายที่ร้าน Aquitaz (สวีเดน)')}</h3><ul class="plain">${l.slice(0, 6).map((x) => `<li class="offer"><span>${esc([x[5], x[6]].filter(Boolean).join(' · '))}<br><a target="_blank" rel="noopener" href="${shopLink(x)}">${t('ดูที่ร้าน')}</a></span><b>${inMine(x[7], 'SEK')}</b><button type="button" data-use="${+x[7]}">${t('ใช้ราคานี้')}</button></li>`).join('')}</ul><p class="small">${T`ราคาตั้งขาย ไม่ใช่ราคาที่จะได้ถ้าขายต่อ อัปเดต ${day(s.at)}`}</p>`;
    });
  }
  $('cardForm').addEventListener('click', (e) => { const b = e.target.closest('[data-use]'); if (b) { $('cManual').value = b.dataset.use; $('cManualCur').value = 'SEK'; toast(t('ใส่ราคาแล้ว กดบันทึกเพื่อใช้')); } });
  const amountOf = (id) => { const v = $(id).valueAsNumber; return isFinite(v) && v >= 0 ? { amount: v, currency: $(id + 'Cur').value } : null; };
  $('cardForm').onsubmit = (e) => {
    const nameless = $('cName') && !$('cName').value.trim();
    if ((!e.submitter || e.submitter.value === 'save') && nameless) { e.preventDefault(); $('cName').focus(); toast('ใส่ชื่อการ์ดก่อน'); }
  };
  $('dlg').addEventListener('close', () => {
    const action = $('dlg').returnValue, card = current; current = null;
    if (!card) return;
    if (action === 'delete') return removeWithUndo(t('ลบการ์ดแล้ว'), () => { state.cards = state.cards.filter((c) => c.id !== card.id); });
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
    const same = isNew && C.sameCopy(state.cards, target);
    if (same) { same.qty += target.qty; C.applyPrices(same, target.prices, target.priceAt); toast(T`มีใบนี้อยู่แล้ว ตอนนี้มี ${same.qty} ใบ`); }
    else { if (isNew) state.cards.unshift(target); toast(isNew ? t('เพิ่มการ์ดแล้ว') : t('บันทึกการ์ดแล้ว')); }
    commit();
  });
  $('cards').onclick = (e) => {
    const b = e.target.closest('[data-card]'); if (!b) return;
    const c = state.cards.find((x) => x.id === b.dataset.card); if (c) openCard(c, false);
  };
  /* A missing scan leaves the "no picture" text visible. */
  document.addEventListener('error', (e) => { if (e.target.matches && e.target.matches('.pic img, .packpic img')) e.target.remove(); }, true);

  /* ---------- photo mode ---------- */
  const view = { many: false, stream: null, still: null, zoom: 1, x: 0, y: 0, busy: false, no: 0 };
  function fillScan() {
    const v = $('sRound').value;
    $('sRound').innerHTML = options(t('ไม่ระบุแพ็ค'), state.purchases.map((p) => [p.id, p.name]), v);
    if (!$('sRound').dataset.ready && state.purchases[0]) { $('sRound').value = state.purchases[0].id; $('sRound').dataset.ready = '1'; pickRound(); }
  }
  function pickRound() {
    const p = state.purchases.find((x) => x.id === $('sRound').value);
    if (p) $('sLang').value = p.lang;
    fillSets('sLang', 'sSet', p && p.setId, p && p.setName);
  }
  $('sRound').onchange = pickRound;
  $('sLang').onchange = () => fillSets('sLang', 'sSet');

  function showView() {
    $('video').hidden = !view.stream || !!view.still; $('still').hidden = !view.still; $('sHint').hidden = !!(view.stream || view.still);
    $('sOpen').hidden = !!view.stream && !view.still; $('sOpen').textContent = view.stream ? t('กลับไปที่กล้อง') : t('เปิดกล้อง');
    $('sShoot').hidden = !view.stream && !view.still; $('sShoot').textContent = view.still ? view.many ? t('อ่านการ์ดทุกใบ') : t('อ่านการ์ดในกรอบ') : t('ถ่ายรูป');
    $('sZoomBox').hidden = !view.still || view.many; $('view').classList.toggle('many', view.many);
    $('sHint').textContent = view.many ? t('ถ่ายให้เห็นการ์ดทั้งหน้า ตั้งตรง ไม่ซ้อนกัน') : t('วางการ์ดให้เต็มกรอบ ให้เห็นเลขที่มุมล่างชัด ๆ');
  }
  function stopCamera() {
    if (view.stream) view.stream.getTracks().forEach((x) => x.stop());
    view.stream = null; $('video').srcObject = null; showView();
  }
  const scanSay = (html) => { $('sResult').innerHTML = html; say(''); };
  /* Messages sit on the viewfinder itself: on a phone the results are far below it. */
  function say(text) { $('sSay').textContent = text; $('sSay').hidden = !text; $('sHint').hidden = !!(text || view.stream || view.still); }
  const blocked = location.protocol === 'file:';
  $('sOpen').onclick = async () => {
    if (view.still) { clearStill(); if (view.stream) return; }
    if (blocked) return say(t('โหมดถ่ายรูปใช้ได้เมื่อเปิดแอปจากลิงก์เว็บ ไม่ใช่จากไฟล์ในเครื่อง'));
    const md = navigator.mediaDevices;
    if (!md || !md.getUserMedia) return say(t('เบราว์เซอร์นี้เปิดกล้องในหน้าเว็บไม่ได้ กดใช้แอปกล้องด้านล่าง หรือเปิดลิงก์ใน Safari หรือ Chrome'));
    say(t('กำลังเปิดกล้อง ถ้ามีคำถามขึ้นมาให้กดอนุญาต'));
    try {
      const s = await md.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1440 } } });
      if ($('p-scan').hidden) { s.getTracks().forEach((x) => x.stop()); return say(''); }
      /* Shown first, then played: iPhones do not start a video that is hidden, and play() would never finish. */
      view.stream = s; $('video').srcObject = s; showView(); say(''); $('video').play().catch(() => {});
      s.getVideoTracks()[0].addEventListener('ended', () => { if (view.stream === s) { stopCamera(); say(t('กล้องหยุดทำงาน กดเปิดกล้องอีกครั้ง')); } });
      $('view').scrollIntoView({ block: 'start' }); Scan.warm();
    } catch (e) {
      stopCamera();
      say(e && e.name === 'NotAllowedError' ? t('ยังไม่ได้รับอนุญาตให้ใช้กล้อง กดใช้แอปกล้องด้านล่าง หรืออนุญาตกล้องให้เว็บนี้ในการตั้งค่าเบราว์เซอร์') : t('เปิดกล้องในหน้าเว็บไม่ได้ กดใช้แอปกล้องด้านล่างแทน'));
    }
  };
  function clearStill() { if (view.still) URL.revokeObjectURL($('still').src); view.still = null; $('still').removeAttribute('src'); showView(); }
  $('sPick').onclick = () => $('sFile').click();
  $('sPhone').onclick = () => $('sCam').click();
  $('sFile').onchange = $('sCam').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    if (blocked) return say(t('โหมดถ่ายรูปใช้ได้เมื่อเปิดแอปจากลิงก์เว็บ ไม่ใช่จากไฟล์ในเครื่อง'));
    clearStill(); $('still').src = URL.createObjectURL(f);
    try { await $('still').decode(); } catch (e) { clearStill(); return say(t('เปิดรูปนี้ไม่ได้ ลองรูปอื่น')); }
    view.still = $('still'); view.zoom = 1; view.x = view.y = 0; $('sZoom').value = 1; showView(); place(); scanSay(''); $('view').scrollIntoView({ block: 'start' }); Scan.warm();
  };
  /* Where the picture sits in the viewfinder, in CSS pixels. The camera fills the viewfinder; a chosen photo starts by filling the card guide. */
  function layout() {
    const vw = $('view').clientWidth, vh = $('view').clientHeight, gh = vh * 0.9, gw = gh * 63 / 88;
    const src = view.still || $('video'), sw = src.naturalWidth || src.videoWidth, sh = src.naturalHeight || src.videoHeight;
    const k = view.still ? (view.many ? Math.min(vw / sw, vh / sh) : Math.max(gw / sw, gh / sh)) * view.zoom : Math.max(vw / sw, vh / sh);
    return { src, sw, sh, k, gw, gh, gx: (vw - gw) / 2, gy: (vh - gh) / 2, x: (vw - sw * k) / 2 + (view.still ? view.x : 0), y: (vh - sh * k) / 2 + (view.still ? view.y : 0) };
  }
  function place() { if (!view.still) return; const l = layout(); Object.assign($('still').style, { width: l.sw * l.k + 'px', height: l.sh * l.k + 'px', left: l.x + 'px', top: l.y + 'px' }); }
  $('sZoom').oninput = () => { const z = +$('sZoom').value; view.x *= z / view.zoom; view.y *= z / view.zoom; view.zoom = z; place(); };
  $('view').onpointerdown = (e) => { if (view.still && !view.many) { view.drag = [e.clientX - view.x, e.clientY - view.y]; $('view').setPointerCapture(e.pointerId); } };
  $('view').onpointermove = (e) => { if (view.drag) { view.x = e.clientX - view.drag[0]; view.y = e.clientY - view.drag[1]; place(); } };
  $('view').onpointerup = $('view').onpointercancel = () => { view.drag = null; };
  window.addEventListener('resize', place);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopCamera(); });

  let shot = null;
  $('sShoot').onclick = async () => {
    if (view.busy) return;
    const l = layout(); if (!l.sw) return say(t('กล้องยังไม่พร้อม รอให้เห็นภาพแล้วกดอีกครั้ง'));
    if (view.many) return shootMany(l);
    /* The frame and a margin around it, in photo pixels: the card need not be placed exactly. */
    const gh = l.gh / l.k, gw = l.gw / l.k, gx = (l.gx - l.x) / l.k, gy = (l.gy - l.y) / l.k, f = Math.min(1, 1816 / gh);
    const x0 = Math.max(0, gx - gw * 0.15), y0 = Math.max(0, gy - gh * 0.15), x1 = Math.min(l.sw, gx + gw * 1.15), y1 = Math.min(l.sh, gy + gh * 1.15);
    if (x1 - x0 < gw * 0.4 || y1 - y0 < gh * 0.4) return say(t('เลื่อนรูปให้การ์ดอยู่ในกรอบก่อน'));
    const c = document.createElement('canvas'); c.width = Math.round((x1 - x0) * f); c.height = Math.round((y1 - y0) * f);
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(l.src, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height);
    /* Hold the picture while it is read, so it is clear that it was taken. */
    if (!view.still) $('video').pause();
    shot = { photo: c, box: { x: (gx + gw / 2 - x0) * f, y: (gy + gh / 2 - y0) * f, h: gh * f, turn: 0 } }; await identify(null);
    if (view.stream && !view.still) $('video').play().catch(() => {});
  };
  $('sMode').onclick = (e) => {
    const b = e.target.closest('button'); if (!b || view.busy) return;
    view.many = b.dataset.mode === 'many'; for (const x of $('sMode').children) x.setAttribute('aria-pressed', x === b);
    view.zoom = 1; view.x = view.y = 0; $('sZoom').value = 1; many = []; scanSay(''); showView(); place();
  };

  /* ---------- several cards in one photo ---------- */
  /* { list: possible cards, pick: index or -1 while the person has to choose, on, guess, thumb, card: with price, own: typed price } */
  let many = [], unread = [];
  async function shootMany(l) {
    const f = Math.min(1, 3400 / Math.max(l.sw, l.sh)), c = document.createElement('canvas'); c.width = Math.round(l.sw * f); c.height = Math.round(l.sh * f);
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(l.src, 0, 0, c.width, c.height);
    if (!view.still) $('video').pause();
    const lang = $('sLang').value, setId = $('sSet').value, no = ++view.no; many = []; unread = []; scanSay('');
    view.busy = true; $('sShoot').disabled = true; round = $('sRound').value || null;
    try {
      say(t('กำลังหาการ์ดทุกใบในรูป อาจใช้เวลาครึ่งนาที'));
      const [cards, known] = await Promise.all([Scan.page(c), Scan.known()]); if (no !== view.no) return;
      if (!cards) return say(t('อ่านหลายใบในเบราว์เซอร์นี้ไม่ได้ ลองถ่ายทีละใบ'));
      const rows = [];
      for (const [i, list] of cards.entries()) {
        const ask = { lang, setId, numbers: [], known }, card = Scan.straight(c, list[0].box);
        if (list[0].look < 0.9 && Scan.blank(card)) continue;
        let r = C.settle(list, ask);
        if (!r.sure) {
          say(T`เจอการ์ดแล้ว กำลังอ่านเลขใบที่ ${i + 1} จาก ${cards.length}`);
          const info = await Scan.read(card).catch(() => null); if (no !== view.no) return;
          if (info) r = C.settle(list, Object.assign(ask, { numbers: info.numbers, name: info.name }));
        }
        const thumb = document.createElement('canvas'); thumb.width = 126; thumb.height = 176; thumb.getContext('2d').drawImage(card, 0, 0, 126, 176);
        if (!r.list.length) { unread.push(thumb); continue; }
        rows.push({ list: r.list, pick: r.sure ? 0 : -1, on: true, guess: false, thumb, card: null, own: '' });
      }
      C.neighbours(rows);
      many = rows; say(''); showMany(); $('sResult').scrollIntoView({ block: 'start' });
      await Promise.all(rows.map(priceRow));
    } finally {
      view.busy = false; $('sShoot').disabled = false; if (view.stream && !view.still) $('video').play().catch(() => {});
    }
  }
  async function priceRow(row) {
    const x = row.list[row.pick]; row.card = null; row.failed = false; if (!x) return showMany();
    try { const c = await Api.card(x.lang, x.id); if (row.list[row.pick] !== x) return; if (c) row.card = Object.assign(c, { qty: 1, choice: C.defaultChoice(c.prices, state.source), priceAt: c.prices.length ? Date.now() : null, manual: null, sold: null }); else row.failed = true; }
    catch (e) { row.failed = true; }
    if (many.includes(row)) showMany();
  }
  const ownPrice = (row) => { const v = parseFloat(String(row.own).replace(',', '.')); return isFinite(v) && v >= 0 ? { amount: v, currency: state.currency } : null; };
  const rowPrice = (row) => { if (!row.card) return null; const o = ownPrice(row), u = o || C.unitPrice(row.card); return u ? conv(u.amount, u.currency) : null; };
  function showMany() {
    if (!many.length && !unread.length) return scanSay(`<h3>${t('ไม่เจอการ์ดในรูปนี้')}</h3><p>${t('ลองถ่ายให้การ์ดใหญ่ขึ้น ตั้งตรง และไม่มีแสงสะท้อน หรือถ่ายทีละใบ')}</p>`);
    const label = (x) => [x.name, x.set && x.set.name, x.localId, x.lang !== 'en' && LANGNAME[x.lang]].filter(Boolean).join(' · ');
    $('sResult').innerHTML = `<h3>${T`เจอ ${many.length} ใบ`}</h3><p>${t('ตรวจว่าตรงกับการ์ดจริง แล้วกดเก็บ')}</p><ul class="plain">${many.map((r, i) => {
      const x = r.list[r.pick], p = rowPrice(r);
      const about = x ? `<b class="n">${esc(x.name)}</b><span class="small">${esc(label(Object.assign({}, x, { name: '' })))}</span>` : '';
      return `<li class="found1${r.pick < 0 || r.guess ? ' ask' : ''}" data-row="${i}"><input type="checkbox" aria-label="${esc(T`เก็บใบที่ ${i + 1}`)}"${r.on ? ' checked' : ''}><span class="thumb"></span>${picture(x || {})}<div class="what">${about}
        <select aria-label="${esc(T`การ์ดใบที่ ${i + 1}`)}">${r.pick < 0 ? `<option value="-1">${t('เลือกใบที่ตรง')}</option>` : ''}${r.list.map((y, k) => `<option value="${k}"${k === r.pick ? ' selected' : ''}>${esc(label(y))}</option>`).join('')}</select>
        ${r.pick < 0 ? `<span class="small">${t('ไม่แน่ใจ ดูเลขบนการ์ดแล้วเลือก')}</span>` : r.guess ? `<span class="small">${t('เดาจากชุดของใบอื่นในรูป ช่วยตรวจเลขอีกที')}</span>` : ''}
        ${!x ? '' : r.failed ? `<span class="small">${t('ดึงข้อมูลไม่ได้')} <button type="button" class="link" data-retry>${t('ลองใหม่')}</button></span>` : !r.card ? `<span class="small">${t('กำลังดึงราคา…')}</span>` : C.unitPrice(r.card) ? `<b>${p === null ? t('ไม่มีอัตราแลกเปลี่ยน') : show(p)}</b>` : `<label class="own">${t('ใส่ราคา')}<input inputmode="decimal" value="${esc(r.own)}"> ${esc(state.currency)}</label>`}</div></li>`;
    }).join('')}</ul>${unread.length ? `<div id="unread"><p>${T`อีก ${unread.length} ใบอ่านไม่ออก ลองถ่ายทีละใบ`}</p></div>` : ''}<div id="manySum"></div>`;
    $('sResult').querySelectorAll('.thumb').forEach((s, i) => s.append(many[i].thumb)); if (unread.length) $('unread').append(...unread); sumMany();
  }
  function sumMany() {
    const on = many.filter((r) => r.on), ready = on.filter((r) => r.card), prices = ready.map(rowPrice), known = prices.filter((p) => p !== null);
    $('manySum').innerHTML = `<div class="row between"><span>${T`มูลค่ารวม ${ready.length} ใบ`}</span><b>${show(known.reduce((a, b) => a + b, 0))}</b></div>
      ${ready.length > known.length ? `<p class="small">${T`อีก ${ready.length - known.length} ใบยังไม่มีราคา จึงยังไม่รวม`}</p>` : ''}${on.length > ready.length ? `<p class="small">${T`อีก ${on.length - ready.length} ใบยังต้องเลือกหรือรอข้อมูล จะยังไม่ถูกเก็บ`}</p>` : ''}
      <button type="button" class="primary" id="manySave"${ready.length ? '' : ' disabled'}>${T`เก็บ ${ready.length} ใบ`}</button>`;
  }
  function saveMany() {
    const ready = many.filter((r) => r.on && r.card); if (!ready.length) return;
    const purchaseId = state.purchases.some((p) => p.id === $('sRound').value) ? $('sRound').value : null;
    for (const r of ready.slice().reverse()) {
      const c = Object.assign(r.card, { id: newId(), purchaseId, manual: C.unitPrice(r.card) ? null : ownPrice(r) }), same = C.sameCopy(state.cards, c);
      if (same) { same.qty += 1; C.applyPrices(same, c.prices, c.priceAt); } else state.cards.unshift(c);
    }
    many = many.filter((r) => !ready.includes(r)); commit(); toast(T`เก็บการ์ดแล้ว ${ready.length} ใบ`);
    if (many.length) showMany(); else { scanSay(''); showTab('cards'); }
  }
  const rowOf = (e) => { const li = e.target.closest('[data-row]'); return li && many[+li.dataset.row]; };
  $('sResult').addEventListener('change', (e) => {
    const r = rowOf(e); if (!r) return;
    if (e.target.type === 'checkbox') { r.on = e.target.checked; sumMany(); }
    else if (e.target.tagName === 'SELECT') { r.pick = +e.target.value; r.guess = false; r.own = ''; priceRow(r); showMany(); }
  });
  $('sResult').addEventListener('input', (e) => { const r = rowOf(e); if (r && e.target.inputMode === 'decimal') { r.own = e.target.value; sumMany(); } });
  $('sResult').addEventListener('click', (e) => { if (e.target.id === 'manySave') saveMany(); else if (e.target.closest('[data-retry]')) { const r = rowOf(e); priceRow(r); showMany(); } });

  /* typed = the person's own correction; null = read it off the photo. */
  async function identify(typed) {
    const lang = $('sLang').value, setId = $('sSet').value, no = ++view.no;
    view.busy = true; $('sShoot').disabled = true; round = $('sRound').value || null;
    try {
      let seen = null, info = typed || { numbers: [], name: '', bottom: '' }, noText = null;
      if (!typed) {
        say(t('กำลังเทียบภาพกับการ์ดทั้งหมด ครั้งแรกใช้เวลาสักครู่'));
        const g = shot.box, list = await Scan.look(shot.photo, { x: g.x - g.h * 63 / 176, y: g.y - g.h / 2, h: g.h }), known = await Scan.known();
        if (no !== view.no) return;
        seen = C.settle(list || [], { lang, setId, numbers: [], known });
        shot.card = Scan.straight(shot.photo, list && list[0] && list[0].look > C.LOOK.hint ? list[0].box : shot.box);
        /* The same picture on several cards: the printed number tells them apart. */
        if (list && list[0] && list[0].look > C.LOOK.hint && !seen.sure) {
          say(seen.list.length ? t('มีหลายใบที่ภาพคล้ายกัน กำลังอ่านเลขบนการ์ด') : t('ภาพไม่ตรงกับใบไหนชัดเจน กำลังอ่านตัวหนังสือบนการ์ด')); info = await Scan.read(shot.card).catch((e) => { noText = e; return info; });
          seen = C.settle(list, { lang, setId, numbers: info.numbers, known, name: info.name });
        }
        if (no !== view.no) return;
        if (seen.list.length) return showResult({ sure: seen.sure, list: seen.list.map((x) => ({ c: x, set: x.set, lang: x.lang })) }, info, lang);
      }
      say(t('ภาพไม่ตรงกับใบไหนชัดเจน กำลังอ่านตัวหนังสือบนการ์ด'));
      const sets = await (setLists[lang] = setLists[lang] || Api.sets(lang).catch((e) => { delete setLists[lang]; throw e; }));
      const card = shot.card; let r = null;
      /* With the set known, the picture alone usually settles it and no text needs reading. */
      if (!typed && setId) { say(t('กำลังเทียบภาพกับการ์ดทั้งชุด')); r = await Scan.find(lang, info, card, sets, setId); }
      if (!r || !r.sure) {
        if (!typed) { say(t('กำลังอ่านเลขและชื่อบนการ์ด')); if (!info.name && !info.bottom) info = await Scan.read(card).catch((e) => { noText = e; return info; }); }
        r = await Scan.find(lang, info, card, sets, setId);
        if (!r.sure && setId) { const wide = await Scan.find(lang, info, card, sets, ''); if (wide.sure || !r.list.length) r = wide; }
      }
      if (no !== view.no) return;
      showResult(r, info, lang);
      if (noText && !r.sure) say(t('โหลดตัวอ่านข้อความไม่ได้ เลือกชุดการ์ดก่อนถ่าย หรือพิมพ์ชื่อหรือเลขด้านล่าง'));
    } catch (e) { if (no === view.no) say(NET); }
    finally { view.busy = false; $('sShoot').disabled = false; }
  }
  function showResult(r, info, lang) {
    showMatches(r, info, lang); $('sResult').scrollIntoView({ block: 'start' });
    if (r.sure) openFound({ dataset: { lang: r.list[0].lang || lang, found: r.list[0].c.id } });
  }
  function showMatches(r, info, lang) {
    const n = info.numbers[0], best = r.list[0];
    scanSay(`<h3>${!r.list.length ? t('ยังหาการ์ดใบนี้ไม่เจอ') : r.sure ? t('น่าจะเป็นใบแรก แตะใบอื่นได้ถ้าไม่ใช่') : t('ไม่แน่ใจ แตะใบที่ตรงกับการ์ดของคุณ')}</h3>
      ${r.list.length ? '' : `<p>${t('ลองวางการ์ดให้เต็มกรอบ เลี่ยงแสงสะท้อน หรือเลือกชุดการ์ดด้านบน แล้วถ่ายใหม่')}</p>`}
      <ul class="plain grid">${r.list.map((x) => `<li><button type="button" class="tile${x === best && r.sure ? ' best' : ''}" data-found="${esc(x.c.id)}" data-lang="${esc(x.lang || lang)}">${picture(x.c)}<span class="n">${esc(x.c.name)}</span><span class="s">${esc([x.set && x.set.name, x.c.localId, x.lang && x.lang !== 'en' && LANGNAME[x.lang]].filter(Boolean).join(' · '))}</span></button></li>`).join('')}</ul>
      <form id="fixForm" class="row"><label>${t('ชื่อบนการ์ด')}<input id="fixName" value="${esc(best && r.sure ? best.c.name : '')}"></label>
      <label>${t('เลขบนการ์ด เช่น 199/165')}<input id="fixNumber" value="${esc(n ? n.number + '/' + n.total : '')}"></label><button>${t('หาใหม่ด้วยข้อมูลนี้')}</button></form>`);
  }
  $('sResult').onclick = (e) => openFound(e.target.closest('[data-found]'));
  $('sResult').onsubmit = (e) => {
    e.preventDefault(); if (view.busy) return;
    const text = $('fixNumber').value.trim(), numbers = C.readNumbers(text);
    const only = /^[A-Za-z]{0,4}\d+$/.test(text) ? [{ number: text, total: '' }] : [];
    if (!text && !$('fixName').value.trim()) return toast(t('ใส่ชื่อหรือเลขการ์ดก่อน'));
    identify({ numbers: numbers.length ? numbers : only, name: $('fixName').value.trim(), bottom: '', typed: true });
  };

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
          if (f && live && f.setTotal) live.setTotal = f.setTotal;
          if (f && live && !live.image && f.image) live.image = f.image;
          if (f && live && C.applyPrices(live, f.prices, Date.now())) updated++;
        } catch (e) { failed++; }
        done++; btn.textContent = T`กำลังอัปเดต ${done}/${todo.length}`;
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    refreshing = false; btn.disabled = false; btn.textContent = t('อัปเดตราคา'); commit();
    if (failed) toast(T`อัปเดตไม่สำเร็จ ${failed} ใบ ยังใช้ราคาเดิมอยู่`);
    else if (all) toast(updated === todo.length ? T`อัปเดตราคาแล้ว ${updated} ใบ` : T`อัปเดตแล้ว ${updated} ใบ อีก ${todo.length - updated} ใบไม่มีราคาใหม่`);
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
    a.download = 'Card_Ken_Ab-' + whoName(Who.id).replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '_') + '-' + today() + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('import').onclick = () => $('importFile').click();
  $('importFile').onchange = async () => {
    const f = $('importFile').files[0]; $('importFile').value = ''; if (!f) return;
    let next = null; try { next = C.normalize(JSON.parse(await f.text())); } catch (e) { /* not JSON */ }
    if (!next) return toast('ไฟล์นี้ไม่ใช่ข้อมูลสำรองของหน้านี้');
    removeWithUndo(T`นำเข้าแล้ว: ${next.purchases.length} แพ็ค ${next.cards.length} การ์ด แทนที่ข้อมูลเดิม`, () => { state = next; });
    resetBuy();
  };

  /* ---------- Google Drive ---------- */
  const Drive = window.CardsDrive, Sync = window.CardsSync;
  const WHY = {
    denied: t('ยังไม่ได้อนุญาต Google Drive ข้อมูลในเครื่องยังอยู่ครบ'), popup: t('เบราว์เซอร์บล็อกหน้าต่างของ Google อนุญาตป๊อปอัปแล้วลองใหม่'),
    loading: t('กำลังเตรียม Google Drive รอสักครู่แล้วกดอีกครั้ง'), signin: t('กดปุ่ม Google Drive ด้านบนเพื่อซิงก์ต่อ'),
    missing: t('ไม่พบไฟล์ใน Google Drive กดปุ่ม Google Drive เพื่อเลือกไฟล์ใหม่ ข้อมูลในเครื่องยังอยู่ครบ'), broken: t('ไฟล์ใน Google Drive อ่านไม่ได้ จึงยังไม่แก้อะไรทั้งสองที่'),
  };
  let syncing = null, again = false, syncTimer = 0, trouble = false;
  function showDrive() {
    const l = Drive.link(), on = Drive.token();
    $('gd').textContent = !l ? t('เชื่อม Google Drive') : syncing ? t('กำลังซิงก์…') : trouble || !on ? t('ซิงก์กับ Google Drive') : T`Drive ซิงก์แล้ว ${new Date(l.at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}`;
    $('gdOff').hidden = $('gdInfo').hidden = !l;
    if (l) $('gdInfo').textContent = T`โปรไฟล์นี้เก็บในไฟล์ ${l.name} ใน Google Drive ซิงก์ล่าสุด ${when(l.at)}`;
  }
  function sayWhy(e) { trouble = true; toast(WHY[e && e.code] || t('ซิงก์กับ Google Drive ไม่ได้ ข้อมูลในเครื่องยังอยู่ครบ ลองใหม่อีกครั้ง')); }
  /* Edits go up a few seconds after the last one, for as long as the Google sign-in lasts. */
  function syncSoon() {
    if (!window.CardsDrive.link() || !window.CardsDrive.token()) return;
    clearTimeout(syncTimer); syncTimer = setTimeout(() => sync(false), 2500);
  }
  function sync(tell) {
    if (syncing) { again = true; return syncing; }
    clearTimeout(syncTimer);
    syncing = syncOnce(tell).then(() => { trouble = false; }, (e) => { if (e.code === 'missing') Drive.setLink(null); sayWhy(e); })
      .then(() => { syncing = null; showDrive(); if (again) { again = false; if (!trouble) return sync(false); } });
    showDrive(); return syncing;
  }
  async function syncOnce(tell) {
    let l = Drive.link(); if (!l) return;
    let head = await Drive.meta(l.fileId), theirs = l.marks, clashes = 0;
    if (head.headRevisionId !== l.rev) {
      const remote = C.normalize(await Drive.download(l.fileId));
      if (!remote) throw Object.assign(new Error('broken'), { code: 'broken' });
      if (gone) return;
      theirs = Sync.marks(remote);
      const before = Sync.marks(state), m = Sync.merge(l.marks, state, remote); clashes = m.clashes;
      state = m.state; again = false;
      /* An older "undo" would put back a list from before the merge. */
      if (!Sync.same(before, Sync.marks(state))) { $('toast').textContent = ''; tell = true; }
      localStorage.setItem(KEY, JSON.stringify(state)); render();
    }
    const mine = Sync.marks(state);
    if (!Sync.same(mine, theirs)) head = await Drive.update(l.fileId, state);
    const n = Who.settleName(givenName(Who.id), head.name, l);
    if (n.give) head.name = (await Drive.rename(l.fileId, Who.fileName(n.give))).name;
    if (gone) return;
    if (n.take) { Who.rename(Who.id, n.take); fillWho(); }
    Drive.setLink({ fileId: l.fileId, name: head.name, who: givenName(Who.id), rev: head.headRevisionId, marks: mine, at: Date.now() });
    if (clashes) toast(T`ซิงก์แล้ว มี ${clashes} รายการที่แก้ทั้งสองเครื่อง ใช้ของเครื่องนี้`); else if (tell) toast(t('ซิงก์กับ Google Drive แล้ว'));
  }
  $('gd').onclick = async () => {
    if (!Drive.possible) return toast(t('Google Drive ใช้ได้เมื่อเปิดแอปจากลิงก์เว็บ ไม่ใช่จากไฟล์ในเครื่อง'));
    if (!Drive.ready) return toast(t('ยังไม่ได้ตั้งค่า Google Drive ของแอปนี้ ต้องใส่ Client ID ก่อน'));
    try {
      if (!Drive.token()) await Drive.signIn();
      if (Drive.link()) { await sync(true); return trouble ? 0 : compare(false); }
      const files = missing(await Drive.list());
      if (files.length) chooseFile(files); else await newFile();
    } catch (e) { sayWhy(e); showDrive(); }
  };
  async function newFile() {
    const sent = Sync.marks(state), f = await Drive.create(Who.fileName(whoName(Who.id)), state);
    Drive.setLink({ fileId: f.id, name: f.name, who: givenName(Who.id), rev: f.headRevisionId, marks: sent, at: Date.now() });
    trouble = false; showDrive(); toast(T`สร้างไฟล์ ${f.name} ใน Google Drive แล้ว`); syncSoon(); await compare(false);
  }
  function chooseFile(files) {
    $('drvBody').innerHTML = `<h2 id="drvTitle">${t('ใช้ข้อมูลไหนกับโปรไฟล์นี้')}</h2><p>${T`โปรไฟล์ที่เปิดอยู่คือ ${esc(whoName(Who.id))} ถ้าเลือกโปรไฟล์จาก Drive แพ็คและการ์ดของโปรไฟล์นี้จะรวมเข้าด้วยกัน และใช้ชื่อจาก Drive`}</p>
      <ul class="plain">${files.map((f) => `<li><button type="button" data-file="${esc(f.id)}" data-name="${esc(f.name)}">${esc(Who.nameIn(f.name) || f.name)}<span class="small">${T`แก้ไขล่าสุด ${when(f.modifiedTime)}`}</span></button></li>`).join('')}</ul>
      <div class="row"><button type="button" class="primary" data-file="">${t('ไม่ใช่สักอัน เก็บแยกเป็นไฟล์ใหม่')}</button><button type="button" data-close>${t('ยกเลิก')}</button></div>`;
    $('drv').showModal();
  }
  $('drvBody').onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.match !== undefined) return bringAll(b);
    $('drv').close(); if (b.dataset.file === undefined) return;
    if (b.dataset.file) { Drive.setLink({ fileId: b.dataset.file, name: b.dataset.name, rev: null, marks: {}, at: Date.now() }); await sync(true); if (trouble) return; }
    try { if (b.dataset.file) await compare(false); else await newFile(); } catch (err) { sayWhy(err); showDrive(); }
  };

  /* The same profiles on every device. Files in Drive that no profile here uses, and profiles here that have no file. */
  const ASKED = 'Card_Ken_Ab.asked';
  const givenName = (id) => (Who.read().list.find((p) => p.id === id) || { name: '' }).name;
  const missing = (files) => { const used = new Set(Who.read().list.map((p) => (Drive.link(p.id) || {}).fileId)); return files.filter((f) => !used.has(f.id)); };
  /* Opens by itself only for something new, so a "no" is not asked again; the profile window can always open it. */
  async function compare(always) {
    const files = await Drive.list(), down = missing(files), up = Who.read().list.filter((p) => !Drive.link(p.id));
    let asked = []; try { asked = JSON.parse(Who.get(ASKED)) || []; } catch (e) { /* none */ }
    const news = down.map((f) => f.id).concat(up.map((p) => p.id)).filter((x) => !asked.includes(x));
    localStorage.setItem(ASKED, JSON.stringify([...new Set(asked.concat(files.map((f) => f.id), Who.read().list.map((p) => p.id)))]));
    if (!news.length && !always) return;
    if (!down.length && !up.length) return toast(t('โปรไฟล์ในเครื่องนี้กับ Google Drive ตรงกันแล้ว'));
    const twin = (f) => up.find((p) => whoName(p.id).toLowerCase() === Who.nameIn(f.name).toLowerCase());
    const box = (attr, name, small) => `<li><label class="tick"><input type="checkbox" checked ${attr}><span>${esc(name)}<span class="small">${small}</span></span></label></li>`;
    const alone = up.filter((p) => !down.some((f) => twin(f) === p));
    $('drvBody').innerHTML = `<h2 id="drvTitle">${t('ให้โปรไฟล์ตรงกันทุกเครื่อง')}</h2>
      ${down.length ? `<h3>${t('มีใน Google Drive แต่ยังไม่อยู่ในเครื่องนี้')}</h3><ul class="plain">${down.map((f) => { const p = twin(f); return box(`data-down="${esc(f.id)}" data-name="${esc(f.name)}" data-rev="${esc(f.headRevisionId)}" data-twin="${p ? esc(p.id) : ''}"`, Who.nameIn(f.name) || f.name, p ? t('รวมกับโปรไฟล์ชื่อเดียวกันในเครื่องนี้') : T`แก้ไขล่าสุด ${when(f.modifiedTime)}`); }).join('')}</ul>` : ''}
      ${alone.length ? `<h3>${t('มีในเครื่องนี้แต่ยังไม่อยู่ใน Google Drive')}</h3><ul class="plain">${alone.map((p) => { const s = contents(p.id); return box(`data-up="${esc(p.id)}"`, whoName(p.id), T`แพ็ค ${s.purchases.length} รายการ การ์ด ${s.cards.length} รายการ`); }).join('')}</ul>` : ''}
      <div class="row"><button type="button" class="primary" data-match>${t('ทำให้ตรงกัน')}</button><button type="button" data-close>${t('ไม่ใช่ตอนนี้')}</button></div>`;
    if ($('who').open) $('who').close();
    if (!$('drv').open) $('drv').showModal();
  }
  async function bringAll(button) {
    button.disabled = true; let n = 0;
    try {
      for (const b of $('drvBody').querySelectorAll('input:checked')) {
        const d = b.dataset;
        if (d.up) {
          const s = contents(d.up), f = await Drive.create(Who.fileName(whoName(d.up)), s);
          Drive.setLink({ fileId: f.id, name: f.name, who: givenName(d.up), rev: f.headRevisionId, marks: Sync.marks(s), at: Date.now() }, d.up); Drive.lend(d.up);
        } else if (d.twin === Who.id) {
          Drive.setLink({ fileId: d.down, name: d.name, rev: null, marks: {}, at: Date.now() }); await sync(false);
        } else {
          const theirs = C.normalize(await Drive.download(d.down));
          if (!theirs) throw Object.assign(new Error('broken'), { code: 'broken' });
          const s = d.twin ? Sync.merge({}, contents(d.twin), theirs).state : theirs;
          const id = d.twin || Who.add(Who.nameIn(d.name) || d.name); Who.use(Who.id);
          localStorage.setItem(Who.dataKey(id), JSON.stringify(s));
          Drive.setLink({ fileId: d.down, name: d.name, who: givenName(id), rev: d.twin ? null : d.rev, marks: d.twin ? {} : Sync.marks(theirs), at: Date.now() }, id); Drive.lend(id);
        }
        b.checked = false; n++;
      }
      toast(T`จัดโปรไฟล์ให้ตรงกันแล้ว ${n} โปรไฟล์`);
    } catch (e) { sayWhy(e); }
    $('drv').close(); fillWho(); showDrive();
  }
  /* A new name goes to Drive at once, also for a profile that is not open. */
  async function sendName(id) {
    const l = Drive.link(id), name = givenName(id); if (!l || !name || !Drive.token(id)) return;
    try { const f = await Drive.rename(l.fileId, Who.fileName(name)); Drive.setLink(Object.assign(Drive.link(id) || l, { name: f.name, who: name }), id); showDrive(); } catch (e) { /* the next sync sends it */ }
  }
  $('gdOff').onclick = () => { Drive.setLink(null); Drive.forget(); clearTimeout(syncTimer); showDrive(); toast(t('เลิกเชื่อมแล้ว ข้อมูลยังอยู่ทั้งในเครื่องและใน Google Drive')); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Drive.link()) { if (Drive.token()) sync(false); else showDrive(); } });
  setInterval(showDrive, 60000);

  /* ---------- profiles ---------- */
  function whoName(id) { const l = Who.read().list, i = l.findIndex((p) => p.id === id); return (l[i] && l[i].name) || T`โปรไฟล์ ${i + 1}`; }
  function fillWho() {
    $('profile').innerHTML = Who.read().list.map((p) => `<option value="${esc(p.id)}">${esc(whoName(p.id))}</option>`).join('') + `<option value="+">${t('จัดการโปรไฟล์…')}</option>`;
    $('profile').value = Who.id;
  }
  /* A profile change that cannot be stored must not look as if it worked. */
  const stored = (change) => { try { return change() !== false; } catch (e) { toast(t('บันทึกโปรไฟล์ไม่ได้ พื้นที่ในเบราว์เซอร์อาจเต็มหรือถูกปิดไว้')); return false; } };
  const contents = (id) => { let s = null; try { s = C.normalize(JSON.parse(Who.get(Who.dataKey(id)))); } catch (e) { /* empty */ } return s || C.emptyState(); };
  function showWho() {
    const list = Who.read().list;
    $('whoBody').innerHTML = `<h2 id="whoTitle">${t('โปรไฟล์')}</h2>
      <ul class="plain">${list.map((p) => { const s = contents(p.id); return `<li data-id="${esc(p.id)}"><label>${t('ชื่อ')}<input id="who-${esc(p.id)}" maxlength="40" value="${esc(whoName(p.id))}"></label>
        <button type="button" data-do="use"${p.id === Who.id ? ' disabled' : ''}>${p.id === Who.id ? t('กำลังใช้') : t('เปิดใช้')}</button><button type="button" class="del" data-do="del"${list.length < 2 ? ' disabled' : ''}>${t('ลบ')}</button>
        <span class="small">${T`แพ็ค ${s.purchases.length} รายการ การ์ด ${s.cards.length} รายการ`}</span></li>`; }).join('')}</ul>
      <form id="whoAdd"><label>${t('ชื่อโปรไฟล์ใหม่')}<input id="whoNew" maxlength="40"></label><button class="primary">${t('เพิ่มโปรไฟล์')}</button></form>
      <p class="small">${t('แต่ละโปรไฟล์มีแพ็ค การ์ด และการตั้งค่าของตัวเอง ไม่รวมกัน ข้อมูลอยู่ในเบราว์เซอร์นี้และไม่มีรหัสผ่าน ใครใช้เครื่องนี้ก็สลับดูได้')}</p>
      <div class="row"><button type="button" data-do="drive">${t('ให้ตรงกับ Google Drive')}</button><button type="button" data-do="close">${t('ปิด')}</button></div>`;
    if (!$('who').open) $('who').showModal();
  }
  $('profile').onchange = () => {
    const v = $('profile').value; $('profile').value = Who.id;
    if (v === '+') showWho(); else if (stored(() => Who.use(v))) location.reload();
  };
  $('whoOpen').onclick = () => { showWho(); $('whoNew').focus(); };
  $('whoBody').onchange = (e) => { const li = e.target.closest('li'); if (li && stored(() => Who.rename(li.dataset.id, e.target.value))) { fillWho(); sendName(li.dataset.id); } };
  $('whoBody').onsubmit = (e) => {
    e.preventDefault(); const name = $('whoNew').value.trim();
    if (!name) { $('whoNew').focus(); return; }
    if (stored(() => Who.add(name))) location.reload();
  };
  $('whoBody').onclick = (e) => {
    const b = e.target.closest('[data-do]'); if (!b) return;
    if (b.dataset.do === 'close') return $('who').close();
    if (b.dataset.do === 'drive') { $('who').close(); if (Drive.token() && Drive.link()) compare(true).catch(sayWhy); else $('gd').click(); return; }
    const id = b.closest('li').dataset.id;
    if (b.dataset.do === 'use') { if (stored(() => Who.use(id))) location.reload(); return; }
    const s = contents(id);
    if (!confirm(T`ลบโปรไฟล์ ${whoName(id)} พร้อมแพ็ค ${s.purchases.length} รายการและการ์ด ${s.cards.length} รายการ? กู้คืนไม่ได้`)) return;
    if (!stored(() => Who.remove(id))) return;
    if (id === Who.id) { gone = true; location.reload(); } else { fillWho(); showWho(); }
  };
  fillWho();

  /* Another tab saved: show its data instead of overwriting it later. */
  window.addEventListener('storage', (e) => {
    if (e.key === Who.LIST) { if (Who.read().list.some((p) => p.id === Who.id)) fillWho(); else { gone = true; location.reload(); } return; }
    if (e.key !== KEY || !e.newValue) return;
    try { const s = C.normalize(JSON.parse(e.newValue)); if (s) { state = s; render(); } } catch (err) { /* ignore */ }
  });

  $('lang').value = $('mLang').value = $('sLang').value = state.lang; fillSets('sLang', 'sSet');
  showTab(TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : state.purchases.length || state.cards.length ? 'cards' : 'packs');
  render(); resetBuy(); fillSets('lang', 'set'); fillSets('mLang', 'mSet'); refreshPrices(false);
  showDrive(); if (Drive.link() && Drive.token()) sync(false);
  if (!state.ratesManual && (!state.ratesAt || Date.now() - state.ratesAt > STALE)) refreshRates(false);
})();
