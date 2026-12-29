/* Google Drive: one JSON file per profile, in the person's own Drive. The page asks only for the "drive.file" permission,
   so it can see the files it made and nothing else. Browsers get no lasting sign-in: a token lasts about an hour. */
(function () {
  'use strict';
  const Who = window.CardsProfiles, clientId = window.CardsConfig.googleClientId;
  const tokenKey = (id) => 'Card_Ken_Ab.token.' + id, TOKEN = tokenKey(Who.id);
  const FILES = 'https://www.googleapis.com/drive/v3/files', UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
  const FIELDS = 'id,name,headRevisionId,modifiedTime,trashed';
  const possible = location.protocol !== 'file:';
  const fail = (code) => Object.assign(new Error(code), { code });

  if (clientId && possible) { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; document.head.append(s); }

  function token(id = Who.id) {
    try { const t = JSON.parse(sessionStorage.getItem(tokenKey(id))); return t && t.until > Date.now() ? t.value : null; } catch (e) { return null; }
  }
  /* Another profile on this device goes on with the same Google sign-in. */
  const lend = (id) => sessionStorage.setItem(tokenKey(id), sessionStorage.getItem(TOKEN));
  const forget = () => sessionStorage.removeItem(TOKEN);
  /* Opens Google's window, so it must run directly in a click. */
  function signIn() {
    return new Promise((ok, no) => {
      if (!window.google || !google.accounts) return no(fail('loading'));
      google.accounts.oauth2.initTokenClient({
        client_id: clientId, scope: 'https://www.googleapis.com/auth/drive.file',
        callback: (r) => {
          if (r.error || !google.accounts.oauth2.hasGrantedAllScopes(r, 'https://www.googleapis.com/auth/drive.file')) return no(fail('denied'));
          sessionStorage.setItem(TOKEN, JSON.stringify({ value: r.access_token, until: Date.now() + (r.expires_in - 60) * 1000 })); ok();
        },
        error_callback: (e) => no(fail(e && e.type === 'popup_failed_to_open' ? 'popup' : 'denied')),
      }).requestAccessToken({ prompt: '' });
    });
  }
  async function call(url, init) {
    const t = token(); if (!t) throw fail('signin');
    const r = await fetch(url, Object.assign({}, init, { headers: Object.assign({ Authorization: 'Bearer ' + t }, init && init.headers) }));
    if (r.status === 401) { forget(); throw fail('signin'); }
    if (r.status === 404) throw fail('missing');
    if (!r.ok) throw fail('http' + r.status);
    return r.json();
  }
  const list = async () => (await call(`${FILES}?pageSize=100&orderBy=modifiedTime desc&fields=files(${FIELDS})&q=` + encodeURIComponent("appProperties has { key='app' and value='Card_Ken_Ab' } and trashed=false"))).files;
  const meta = async (id) => { const m = await call(`${FILES}/${encodeURIComponent(id)}?fields=${FIELDS}`); if (m.trashed) throw fail('missing'); return m; };
  const download = (id) => call(`${FILES}/${encodeURIComponent(id)}?alt=media`);
  const update = (id, data) => call(`${UPLOAD}/${encodeURIComponent(id)}?uploadType=media&fields=${FIELDS}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  const rename = (id, name) => call(`${FILES}/${encodeURIComponent(id)}?fields=${FIELDS}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
  function create(name, data) {
    const cut = 'cards' + Math.random().toString(36).slice(2), part = (o) => `--${cut}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(o)}\r\n`;
    return call(`${UPLOAD}?uploadType=multipart&fields=${FIELDS}`, { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + cut },
      body: part({ name, mimeType: 'application/json', appProperties: { app: 'Card_Ken_Ab' } }) + part(data) + `--${cut}--` });
  }
  /* { fileId, name, who, rev, marks, at }: which file a profile uses and what file and profile name looked like at the last sync. */
  const link = (id = Who.id) => { try { const l = JSON.parse(Who.get(Who.driveKey(id))); return l && l.fileId ? l : null; } catch (e) { return null; } };
  const setLink = (l, id = Who.id) => { if (l) localStorage.setItem(Who.driveKey(id), JSON.stringify(l)); else localStorage.removeItem(Who.driveKey(id)); };
  window.CardsDrive = { ready: !!clientId, possible, token, lend, signIn, forget, rename, list, meta, download, update, create, link, setLink };
})();
