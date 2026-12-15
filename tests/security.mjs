// Attacks the API directly, bypassing the page. Usage: API_URL=.. ANON_KEY=.. HOST_PASS=.. node tests/security.mjs
import { randomBytes } from 'node:crypto';
const { API_URL: U, ANON_KEY: K, HOST_PASS } = process.env;
const key = () => randomBytes(32).toString('hex'), A = key(), B = key();
const auth = { apikey: K, ...(K.startsWith('eyJ') ? { Authorization: 'Bearer ' + K } : {}) };
const q = async (path, method = 'GET', body, h = {}) => {
  const bin = body instanceof Uint8Array;
  const r = await fetch(U + path, { method, headers: { ...auth, ...(bin ? {} : { 'Content-Type': 'application/json', Prefer: 'return=representation' }), ...h }, body: bin ? body : body && JSON.stringify(body) });
  const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { s: r.status, d };
};
let bad = 0; const ok = (n, c, x) => { console.log((c ? 'pass ' : 'FAIL ') + n, c ? '' : JSON.stringify(x)); if (!c) bad++; };
const g = k => ({ 'x-guest-key': k }), R = '/rest/v1/', dish = { name: 'ZZ Test', dish: 'Ham', course: 'main' };
let r = await q(R + 'xmas_dishes', 'POST', dish); ok('no guest key cannot add', r.s >= 400, r);
r = await q(R + 'xmas_dishes', 'POST', { ...dish, owner: 'host' }, g(A)); ok('guest adds, owner cannot be forged', r.s === 201 && r.d[0].owner.length === 64, r);
const id = r.d[0].id, owner = r.d[0].owner, one = R + 'xmas_dishes?id=eq.' + id;
r = await q(one, 'PATCH', { dish: 'Hacked' }, g(B)); ok('other guest cannot edit', r.d.length === 0, r);
r = await q(one, 'DELETE', undefined, g(B)); ok('other guest cannot delete', r.d.length === 0, r);
r = await q(one, 'DELETE', undefined, g(owner)); ok('public owner id is not a key', r.d.length === 0, r);
r = await q(one, 'PATCH', { dish: 'Turkey', owner: 'x' }, g(A)); ok('own edit works, owner fixed', r.d[0]?.dish === 'Turkey' && r.d[0].owner === owner, r);
for (const [n, b] of [['long name', { ...dish, name: 'x'.repeat(41) }], ['bad course', { ...dish, course: 'x' }], ['blank dish', { ...dish, dish: ' ' }], ['bad minutes', { ...dish, mins: 9999 }]]) { r = await q(R + 'xmas_dishes', 'POST', b, g(A)); ok('rejects ' + n, r.s === 400, r); }
r = await q(R + 'xmas_songs', 'POST', { title: 'x', link: 'javascript:alert(1)' }, g(A)); ok('rejects bad link', r.s === 400, r);
r = await q(R + 'xmas_settings?id=eq.1', 'PATCH', { data: {} }, g(A)); ok('guest cannot change settings', !(r.d.length > 0), r);
r = await q(R + 'sessions', 'GET', undefined, { 'Accept-Profile': 'xmas_private' }); ok('private data not exposed', r.s >= 400, r);
r = await q(R + 'rpc/xmas_host_login', 'POST', { passcode: 'guess' }); ok('wrong passcode refused', r.d === null || r.d === '', r);
r = await q(R + 'rpc/xmas_host_login', 'POST', { passcode: HOST_PASS }); ok('right passcode works', typeof r.d === 'string' && r.d.length === 64, r.s);
const H = { 'x-host-key': r.d };
const S = '/storage/v1/object/xmas-photos/', jpg = new Uint8Array([255, 216, 255, 217]), J = { 'Content-Type': 'image/jpeg' };
r = await q(S + crypto.randomUUID() + '.jpg', 'POST', jpg, J); ok('upload without a ticket refused', r.s >= 400, r);
const path = (await q(R + 'rpc/xmas_photo_ticket', 'POST', {}, g(A))).d, ph = { path, added_by: 'ZZ Test', width: 1, height: 1 };
r = await q(R + 'xmas_photos', 'POST', ph, g(A)); ok('photo row needs a file', r.s >= 400, r);
r = await q(S + path, 'POST', new Uint8Array(1700000), J); ok('oversized file refused', r.s >= 400, r);
r = await q(S + path, 'POST', new TextEncoder().encode('<script>'), { 'Content-Type': 'text/html' }); ok('non-JPEG refused', r.s >= 400, r);
r = await q(S + path, 'POST', jpg, J); ok('upload with ticket works', r.s === 200, r);
r = await q(S + path, 'POST', jpg, { ...J, 'x-upsert': 'true' }); ok('cannot overwrite a file', r.s >= 400, r);
r = await q(R + 'xmas_photos', 'POST', ph, g(B)); ok('cannot publish another guest’s file', r.s >= 400, r);
r = await q(R + 'xmas_photos', 'POST', ph, g(A)); ok('photo published', r.s === 201, r); const pid = r.d[0]?.id;
const pub = () => fetch(U + '/storage/v1/object/public/xmas-photos/' + path + '?' + Math.random()).then(r => r.status);
await q(S.slice(0, -1), 'DELETE', { prefixes: [path] }); ok('live file cannot be deleted', await pub() === 200);
r = await q(R + 'xmas_photos?id=eq.' + pid, 'DELETE', undefined, H); ok('host can delete any photo', r.d.length === 1, r);
r = await q(S.slice(0, -1), 'DELETE', { prefixes: [path] }); ok('file removed after', r.d.length === 1, r);
r = await q(one, 'DELETE', undefined, H); ok('host can delete any dish', r.d.length === 1, r);
await q(R + 'rpc/xmas_host_logout', 'POST', {}, H); r = await q(R + 'rpc/xmas_is_host', 'POST', {}, H); ok('signing out ends the session', r.d === false, r);
let blocked = 0; for (let i = 0; i < 14; i++) if ((await q(R + 'rpc/xmas_host_login', 'POST', { passcode: 'n' + i })).d === 'locked') blocked++; ok('passcode guessing locks', blocked > 0);
if (process.env.FLOOD) { const C = key(); const ids = []; let stop = 0; for (let i = 0; i < 125; i++) { r = await q(R + 'xmas_songs', 'POST', { title: 'ZZ' }, g(C)); r.s === 201 ? ids.push(1) : stop++; } ok('flooding is cut off', stop > 0 && ids.length <= 120, { stop }); await q(R + 'xmas_songs?title=eq.ZZ', 'DELETE', undefined, g(C)); }
console.log(bad ? bad + ' FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
