'use strict';
/* The Worker's error log (/api/err, /api/errors; v3.192.0) against a made-up store, no network. The app reports its own script errors; until this
   release a fault on someone's iPad stayed on that iPad.   node tests/check_errors.cjs [site folder] */
const fs = require('fs'), os = require('os'), path = require('path');
(async () => {
const root = path.resolve(process.argv[2] || path.join(__dirname, '..')), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nwst-err-')), file = path.join(dir, 'worker.mjs'); fs.copyFileSync(path.join(root, '_worker.js'), file);
const w = (await import('file://' + file)).default;
const store = new Map(); let writes = 0;
const PUSH = { get: async (k, t) => { const v = store.get(k); return v == null ? null : (t === 'json' ? JSON.parse(v) : v); }, put: async (k, v) => { writes++; store.set(k, v); } };
const env = { PUSH, ASSETS: { fetch: async () => new Response('asset', { status: 200 }) } };
const O = 'https://nws4.pages.dev';
const call = async (path, init = {}, e = env) => { const r = await w.fetch(new Request(O + path, init), e, { waitUntil() {} }); let b = await r.text(); try { b = JSON.parse(b); } catch (x) {} return [r.status, b]; };
const post = (body, hdr = { 'Sec-Fetch-Site': 'same-origin' }, e = env) => call('/api/err', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, hdr), body: typeof body === 'string' ? body : JSON.stringify(body) }, e);
let fails = 0; const ok = (name, cond, extra) => { if (!cond) fails++; console.log((cond ? '  ok    ' : '  FAIL  ') + name + (cond ? '' : '  ' + JSON.stringify(extra))); };
const E = (m, o = {}) => Object.assign({ k: 'error', m, w: 'app.js:120:8', p: 'radar', st: 'at f (app.js:120:8)', n: 1 }, o);

const SELF = { headers: { 'Sec-Fetch-Site': 'same-origin' } };
let r = await call('/api/errors'); ok('the list is for the app\'s own pages', r[0] === 401, r);
r = await call('/api/errors', SELF); ok('empty list', r[0] === 200 && r[1].store === true && r[1].list.length === 0 && /^\d+\.\d+\.\d+$/.test(r[1].version), r);
r = await post({ v: '3.84.0', d: 'ipad', a: 1, errs: [E('x is not defined')] }, {}); ok('off-site post refused', r[0] === 401, r);
r = await post({ v: '3.84.0', d: 'ipad', a: 1, errs: [E('x is not defined')] }, { Origin: 'https://evil.example' }); ok('other origin refused', r[0] === 401, r);
r = await post({ v: '3.84.0', d: 'ipad', a: 1, errs: [E('x is not defined')] }); ok('first report stored', r[0] === 200 && r[1].stored === 1 && writes === 1, r);
r = await post({ v: '3.84.0', d: 'ipad', a: 1, errs: [E('x is not defined', { w: 'app.js:999:1' })] }); ok('repeat within the hour: no write', r[1].stored === 0 && r[1].why === 'repeat' && writes === 1, [r, writes]);
r = await post({ v: '3.85.0', d: 'mac', errs: [E('x is not defined', { n: 3 })] }); ok('same error, new version: counted', r[1].stored === 1 && writes === 2, r);
r = await call('/api/errors', SELF); const row = r[1].list[0]; ok('row merged', r[1].list.length === 1 && row.n === 4 && row.v === '3.85.0' && row.v0 === '3.84.0' && row.d === 'mac' && /^[a-f0-9]{12}$/.test(row.id), row);
r = await post({ v: '3.84.0', d: 'ipad', errs: [E('Bad fetch https://api.weather.gov/points/43.1117,-88.4993?x=1&y=2 at 43.1117', { st: 'f@https://nws4.pages.dev/app.js?v=3.84.0:12:3\n<img src=x onerror=alert(1)>', p: 'radar<script>', w: 'app.js?v=1:5:6<b>' })] });
r = await call('/api/errors', SELF); const s = r[1].list.find((x) => /Bad fetch/.test(x.m)); ok('coordinates and queries scrubbed', s && !/43\.1117|88\.4993|\?x=/.test(JSON.stringify(s)) && s.p === 'radarscript' && !/[<>?]/.test(s.w), s);
ok('line and column kept in stack', s && /app\.js:12:3/.test(s.st), s && s.st);
r = await post('{nope'); ok('bad JSON', r[0] === 400, r);
r = await post({ v: 'latest', errs: [E('a')] }); ok('bad version', r[0] === 400, r);
r = await post({ v: '3.84.0', errs: [{ m: '' }, null, 5] }); ok('nothing usable', r[0] === 200 && r[1].stored === 0, r);
r = await post('x'.repeat(13000)); ok('too large', r[0] === 413, r);
r = await post({ v: '3.84.0', errs: Array.from({ length: 30 }, (_, i) => E('batch ' + i)) }); ok('batch capped at 10', r[1].stored === 10, r);
for (let i = 0; i < 60; i++) await post({ v: '3.84.0', errs: [E('many ' + i)] });
r = await call('/api/errors', SELF); ok('list capped at 40, newest first', r[1].list.length === 40 && Date.parse(r[1].list[0].last) >= Date.parse(r[1].list[39].last), r[1].list.length);
const before = writes; for (let i = 0; i < 200; i++) await post({ v: '3.84.0', errs: [E('flood ' + i)] });
r = await call('/api/errors', SELF); ok('daily write cap holds at 120', r[1].writes === 120 && writes <= 120, [r[1].writes, writes]);
r = await post({ v: '3.84.0', errs: [E('after cap')] }); ok('past the cap: not stored', r[1].stored === 0 && r[1].why === 'cap', r);
r = await call('/api/errors', { method: 'DELETE' }); ok('clear refused off-site', r[0] === 401, r);
r = await call('/api/errors', { method: 'DELETE', headers: { 'Sec-Fetch-Site': 'same-origin' } }); const l = await call('/api/errors', SELF); ok('clear works', r[0] === 200 && l[1].list.length === 0, [r, l[1].list.length]);
r = await post({ v: '3.84.0', errs: [E('no store')] }, { 'Sec-Fetch-Site': 'same-origin' }, { ASSETS: env.ASSETS }); ok('no KV: accepted, not stored', r[0] === 200 && r[1].stored === 0 && r[1].why === 'storage', r);
r = await call('/api/errors', SELF, { ASSETS: env.ASSETS }); ok('no KV: empty list', r[0] === 200 && r[1].store === false, r);
const locked = { PUSH, APP_PASSCODE: 'abc', ASSETS: env.ASSETS }; r = await call('/api/errors', SELF, locked); ok('passcode set: list is locked', r[0] === 401, r);
/* v3.245.0: how smoothly the app ran, as a device measured it */
const perf = (b, h = { 'Sec-Fetch-Site': 'same-origin' }, e = env) => call('/api/perf', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: JSON.stringify(b) }, e), P0 = { v: '3.245.0', k: 'tv', d: 'ipad', sw: 1376, sh: 1032, r: 2, t: 420000, s: 1800, w: 640, at: 'spc', scr: [['spc', 640, 900, 15000], ['<b>x', 1, 2, 3]], place: 'Oconomowoc' };
r = await perf(P0, { 'Sec-Fetch-Site': 'cross-site' }); ok('speed: the app\'s own pages only', r[0] === 401, r); r = await perf({ v: 'x', k: 'tv' }); ok('speed: a bad report is refused', r[0] === 400, r);
r = await perf(P0); r = await call('/api/perf', SELF); { const x = r[1].list[0]; ok('speed: kept, in known fields only', r[0] === 200 && r[1].list.length === 1 && x.w === 640 && x.d === 'ipad' && x.at === 'spc' && x.scr[1][0] === 'bx' && !/Oconomowoc/.test(JSON.stringify(r[1])), r); }
for (let i = 0; i < 70; i++) await perf(P0); r = await call('/api/perf', SELF); ok('speed: no more than forty kept, and the day\'s writes are capped', r[1].list.length === 40 && JSON.parse(store.get('perf')).w === 60, [r[1].list.length, JSON.parse(store.get('perf')).w]);
r = await call('/api/health'); ok('health still answers', r[0] === 200 && /^\d+\.\d+\.\d+$/.test(r[1].version), r);
r = await call('/'); ok('assets still served', r[0] === 200, r);
console.log(fails ? fails + ' FAILED' : 'error log: all pass'); fs.rmSync(dir, { recursive: true, force: true }); process.exit(fails ? 1 : 0);
})().catch(e => { console.log('  FAIL  ' + e.message); process.exit(1); });
