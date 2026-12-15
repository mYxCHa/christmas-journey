// Data layer for Our Christmas Journey: Supabase REST + Storage, with Realtime and a polling fallback.
window.makeBackend = async () => {
  const { url, key } = window.XMAS_CONFIG;
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
  };
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');

  let guestKey = store.get('xmasGuestKey');
  if (!guestKey) { guestKey = hex(crypto.getRandomValues(new Uint8Array(32))); store.set('xmasGuestKey', guestKey); }
  const me = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(guestKey)));
  let hostKey = store.get('xmasHostKey');

  async function call(path, { method = 'GET', body, headers = {} } = {}) {
    const auth = { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: 'Bearer ' + key } : {}) };
    const guest = path.startsWith('/rest/') ? { 'x-guest-key': guestKey, ...(hostKey ? { 'x-host-key': hostKey } : {}) } : {};
    const isFile = body instanceof Blob;
    const r = await fetch(url + path, {
      method,
      headers: { ...auth, ...guest, ...(body && !isFile ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: isFile ? body : body && JSON.stringify(body),
    });
    const text = await r.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch {}
    if (!r.ok) throw Object.assign(new Error((data && data.message) || 'Request failed'), { code: data && data.code, status: r.status });
    return data;
  }
  const rpc = (fn, body = {}) => call('/rest/v1/rpc/' + fn, { method: 'POST', body });
  const photoUrl = p => `${url}/storage/v1/object/public/xmas-photos/${p}`;

  // Each collection: its table, and how rows map to and from the page's own field names.
  const T = {
    rsvps: { t: 'xmas_rsvps', from: r => ({ name: r.name, status: r.coming ? 'yes' : 'no', adults: r.people }), to: d => ({ name: d.name, coming: d.status === 'yes', people: d.adults }) },
    pledges: { t: 'xmas_dishes', from: r => ({ name: r.name, dish: r.dish, course: r.course, needs: r.needs, mins: r.mins, diet: r.diet, dietOther: r.diet_other, note: r.note }),
      to: d => ({ name: d.name, dish: d.dish, course: d.course, needs: d.needs, mins: d.mins, diet: d.diet, diet_other: d.dietOther || '', note: d.note }) },
    gear: { t: 'xmas_gear', select: '*,claims:xmas_gear_claims(id,name,owner,created_at)',
      from: r => { const c = r.claims.sort((a, b) => a.created_at.localeCompare(b.created_at)); return { item: r.item, cat: r.cat, bringers: c.map(x => x.name), claim: (c.find(x => x.owner === me) || {}).id }; },
      to: d => ({ item: d.item, cat: d.cat }) },
    songs: { t: 'xmas_songs', from: r => ({ title: r.title, artist: r.artist, link: r.link, by: r.added_by }), to: d => ({ title: d.title, artist: d.artist, link: d.link, added_by: d.by }) },
    photos: { t: 'xmas_photos', from: r => ({ path: r.path, data: photoUrl(r.path), caption: r.caption, by: r.added_by, w: r.width, h: r.height }) },
    settings: { t: 'xmas_settings', order: 'id', raw: true },
  };
  const last = {}, subs = {}, seq = {};

  async function load(name) {
    const c = T[name], n = seq[name] = (seq[name] || 0) + 1;
    const rows = await call(`/rest/v1/${c.t}?select=${c.select || '*'}&order=${c.order || 'created_at,id'}`);
    if (n !== seq[name]) return; // a newer read is on its way
    const json = JSON.stringify(rows);
    if (json === last[name]) return;
    last[name] = json;
    subs[name](c.raw ? rows : new Map(rows.map(r => [r.id, { ...c.from(r), id: r.id, at: Date.parse(r.created_at), mine: r.owner === me }])));
  }

  const must = rows => { if (!rows || !rows.length) throw Object.assign(new Error('permission denied'), { code: '42501' }); return rows; };
  const ret = { Prefer: 'return=representation' };
  const refresh = name => load(name).catch(() => {});

  const api = {
    isHost: false,
    async add(name, doc) { await call('/rest/v1/' + T[name].t, { method: 'POST', body: T[name].to(doc), headers: ret }); await refresh(name); },
    async update(name, id, doc) { must(await call(`/rest/v1/${T[name].t}?id=eq.${id}`, { method: 'PATCH', body: T[name].to(doc), headers: ret })); await refresh(name); },
    async remove(name, id) {
      const rows = must(await call(`/rest/v1/${T[name].t}?id=eq.${id}`, { method: 'DELETE', headers: ret }));
      if (name === 'photos') await call('/storage/v1/object/xmas-photos', { method: 'DELETE', body: { prefixes: [rows[0].path] } }).catch(() => {});
      await refresh(name);
    },
    async claim(gear, name, on) {
      if (on) await call('/rest/v1/xmas_gear_claims', { method: 'POST', body: { gear_id: gear.id, name } });
      else if (gear.claim) await call('/rest/v1/xmas_gear_claims?id=eq.' + gear.claim, { method: 'DELETE' });
      await refresh('gear');
    },
    async addPhoto(blob, d) {
      const path = await rpc('xmas_photo_ticket');
      await call('/storage/v1/object/xmas-photos/' + path, { method: 'POST', body: blob, headers: { 'Content-Type': 'image/jpeg', 'cache-control': 'max-age=31536000' } });
      await call('/rest/v1/xmas_photos', { method: 'POST', body: { path, caption: d.caption, added_by: d.by, width: d.w, height: d.h } });
      await refresh('photos');
    },
    async saveSettings(data) { must(await call('/rest/v1/xmas_settings?id=eq.1', { method: 'PATCH', body: { data }, headers: ret })); await refresh('settings'); },
    async hostLogin(passcode) {
      const t = await rpc('xmas_host_login', { passcode });
      if (!t || t === 'locked') return t || 'wrong';
      hostKey = t; store.set('xmasHostKey', t); api.isHost = true;
      return 'ok';
    },
    async hostLogout() { await rpc('xmas_host_logout').catch(() => {}); hostKey = null; store.set('xmasHostKey', null); api.isHost = false; },
    // Starts live updates. onState('live' | 'offline').
    async subscribe(handlers, onState) {
      Object.assign(subs, handlers);
      const names = Object.keys(handlers);
      const all = () => Promise.all(names.map(load)).then(() => onState('live'), () => onState('offline'));
      await all();
      const byTable = { xmas_gear_claims: 'gear' };
      names.forEach(n => { byTable[T[n].t] = n; });
      const timers = {};
      let live = false;
      try {
        const ch = supabase.createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }).channel('xmas');
        Object.keys(byTable).forEach(table => ch.on('postgres_changes', { event: '*', schema: 'public', table }, () => {
          clearTimeout(timers[table]); timers[table] = setTimeout(() => refresh(byTable[table]), 150);
        }));
        ch.subscribe(s => { live = s === 'SUBSCRIBED'; if (live) all(); });
      } catch {}
      let tick = 0;
      setInterval(() => { if (!document.hidden && (++tick % (live ? 12 : 1) === 0)) all(); }, 5000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) all(); });
      addEventListener('online', all);
    },
  };
  if (hostKey) {
    try { api.isHost = (await rpc('xmas_is_host')) === true; if (!api.isHost) { hostKey = null; store.set('xmasHostKey', null); } } catch {}
  }
  return api;
};
