/* Several people on one device. Each profile has its own packs, cards, settings and page language; nothing is shared.
   The first profile keeps the storage keys the app used before profiles existed, so older data stays in place. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else { let s = null; try { s = root.localStorage; } catch (e) { /* storage blocked */ } root.CardsProfiles = factory(s); }
})(typeof self !== 'undefined' ? self : this, function (storage) {
  'use strict';
  const LIST = 'Card_Ken_Ab.profiles', DATA = 'Card_Ken_Ab.v1', UI = 'Card_Ken_Ab.ui';
  const suffix = (id) => (id === 'main' ? '' : '.' + id);
  const dataKey = (id) => DATA + suffix(id), uiKey = (id) => UI + suffix(id), driveKey = (id) => 'Card_Ken_Ab.drive' + suffix(id);
  const get = (k) => { try { return storage.getItem(k); } catch (e) { return null; } };

  function read() {
    let raw = null; try { raw = JSON.parse(get(LIST)); } catch (e) { /* unreadable */ }
    const seen = new Set(), list = [];
    for (const p of raw && Array.isArray(raw.list) ? raw.list : []) {
      if (!p || !/^[a-z0-9]{1,30}$/.test(p.id) || seen.has(p.id)) continue;
      seen.add(p.id); list.push({ id: p.id, name: typeof p.name === 'string' ? p.name.slice(0, 40) : '' });
    }
    if (!list.length) list.push({ id: 'main', name: '' });
    return { list, current: raw && seen.has(raw.current) ? raw.current : list[0].id };
  }
  const write = (s) => storage.setItem(LIST, JSON.stringify(s));

  function add(name) {
    const s = read(), id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7), ui = get(uiKey(s.current));
    s.list.push({ id, name: String(name).trim().slice(0, 40) }); s.current = id; write(s);
    if (ui) storage.setItem(uiKey(id), ui);
    return id;
  }
  function rename(id, name) { const s = read(), p = s.list.find((x) => x.id === id); if (p) { p.name = String(name).trim().slice(0, 40); write(s); } }
  function use(id) { const s = read(); if (s.list.some((x) => x.id === id)) { s.current = id; write(s); } }
  /* The last profile cannot be removed. */
  function remove(id) {
    const s = read(); if (s.list.length < 2 || !s.list.some((x) => x.id === id)) return false;
    s.list = s.list.filter((x) => x.id !== id); if (s.current === id) s.current = s.list[0].id;
    write(s); storage.removeItem(dataKey(id)); storage.removeItem(uiKey(id)); storage.removeItem(driveKey(id)); return true;
  }
  /* The profile name inside a Drive file name, and whether a name is only the automatic one ("Profile 1"). */
  const fileName = (name) => 'Card_Ken_Ab - ' + name + '.json';
  const nameIn = (file) => { const m = /^Card_Ken_Ab - (.+)\.json$/.exec(file || ''); return m ? m[1].trim().slice(0, 40) : ''; };
  const automatic = (name) => !name || /^(โปรไฟล์|Profil) \d+$/.test(name);
  /* Which name wins when a profile syncs: { take } the file's, { give } this device's, or {} when nothing changed.
     `link` is what the last sync saw. A name changed elsewhere wins, but an automatic name never replaces a chosen one. */
  function settleName(local, file, link) {
    const theirs = nameIn(file), news = link.who === undefined || file !== link.name;
    if (theirs === local) return {};
    if (news && theirs && !(automatic(theirs) && !automatic(local))) return automatic(theirs) && !local ? {} : { take: theirs };
    return local && (news || local !== link.who) ? { give: local } : {};
  }
  /* The profile this page was opened with; switching reloads the page. */
  const id = read().current;
  return { LIST, id, dataKey, uiKey, driveKey, read, add, rename, use, remove, get, fileName, nameIn, settleName };
});
