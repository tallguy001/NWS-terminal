'use strict';
/* The radar's next 90 minutes (NOWCAST, v3.194.0). First on made-up echoes with a known motion, then on four real days kept in
   nowcast-storms.bin.gz (the Iowa Environmental Mesonet's archive of the national mosaic, 2 km cells, 2 dBZ steps: the Wisconsin squall line
   of 10 August 2021, Buffalo's lake-effect snow of 18 November 2022, Wisconsin snow of 12 February 2025, Vermont's flood rain of 10 July 2023;
   each at -60, -20, -10, 0, +30, +60 and +90 minutes), then its words on the Now page.   node tests/check_nowcast.cjs <base url> */
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib'), { launch } = require('./lib.cjs');
let n = 0; const ok = (name, note) => { n++; console.log('  PASS  ' + name + (note ? '  ' + note : '')); };
function setup() {
  const N = NOWCAST.N;
  window.field = (list) => { const z = new Float32Array(N * N).fill(-40); for (const [x, y, r, d] of list) for (let j = Math.max(0, Math.floor(y - r)); j <= Math.min(N - 1, y + r); j++) for (let i = Math.max(0, Math.floor(x - r)); i <= Math.min(N - 1, x + r); i++) { const q = Math.hypot(i - x, j - y) / r; if (q < 1) z[j * N + i] = Math.max(z[j * N + i], d * (1 - 0.5 * q * q) + 3 * Math.sin(i * 0.9 + x) * Math.cos(j * 0.7)); } return z; };
  /* a cluster of storms, its middle x, y cells from the place at the newest picture, moving u, v cells a minute */
  window.storm = (x, y, u, v, dt) => field([[0, 0, 13, 45], [14, 9, 9, 38], [-16, 6, 10, 41], [6, -18, 9, 36], [-9, -21, 7, 40]].map(([a, b, r, d]) => [112 + x + a + u * dt, 112 + y + b + v * dt, r, d]));
  window.days = b64 => { const s = atob(b64), F = []; for (let k = 0; k < s.length / (N * N); k++) { const z = new Float32Array(N * N); for (let i = 0; i < N * N; i++) { const q = s.charCodeAt(k * N * N + i); z[i] = q ? (q - 1) * 2 : -40; } F.push(z); } window.D7 = F; return F.length; };
}
(async () => {
  const base = process.argv[2], browser = await launch(false), p = await browser.newPage({ viewport: { width: 1180, height: 820 }, serviceWorkers: 'block' }), errors = []; p.on('pageerror', e => errors.push(e.message));
  try {
    await p.route('**/*', r => { const u = new URL(r.request().url()); return u.origin === new URL(base).origin && !/^\/(p|api)\//.test(u.pathname) ? r.continue() : r.abort(); });
    await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => typeof NOWCAST !== 'undefined' && typeof NOWX !== 'undefined'); await p.evaluate(setup);

    let r = await p.evaluate(() => [[0.5, 0], [-0.35, 0.35], [0.1, -0.7], [0, 0]].map(([u, v]) => { const m = NOWCAST.motion(storm(0, 0, u, v, -20), storm(0, 0, u, v, -10), storm(0, 0, u, v, 0)); return { u, v, mu: m.u, mv: m.v }; }));
    r.forEach(x => assert.ok(Math.hypot(x.mu - x.u, x.mv - x.v) < 0.06, 'motion ' + JSON.stringify(x))); ok('The motion of made-up storms', '37 mph from the west, 37 from the northeast, 53 from the south and standing still, each within 4 mph');

    r = await p.evaluate(() => { const at = t => storm(-45, 0, 0.6, 0, t), m = NOWCAST.motion(at(-20), at(-10), at(0)), z0 = at(0), L = NOWCAST.ahead(z0, m, 111.5, 111.5, 15, 0), seen = t => at(t)[111 * NOWCAST.N + 111] >= 15; let a = 0, b = 0; for (let t = 0; t <= 160; t++) if (seen(t)) { if (!a) a = t; b = t; } const f = L.filter(x => x.p >= 0.5); return { a, b, fa: f[0] && f[0].min, fb: f.length && f[f.length - 1].min + 5, now: L[0].p, none: NOWCAST.ahead(storm(-45, 60, 0.6, 0, 0), m, 111.5, 111.5, 15, 0).reduce((s, x) => Math.max(s, x.p), 0) }; });
    assert.equal(r.now, 0); assert.ok(Math.abs(r.fa - r.a) <= 6, JSON.stringify(r)); assert.ok(r.none < 0.3, JSON.stringify(r)); ok('A storm 55 miles off arrives when it should, and one that will pass to the south does not', 'in ' + r.fa + ' minutes, seen in ' + r.a);

    const raw = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'nowcast-storms.bin.gz'))), one = raw.length / 4, floors = { 'squall line': [0.83, 0.65, 0.33, 15], 'lake-effect snow': [0.7, 0.52, 0.52, 10], 'snow': [0.9, 0.84, 0.84, 10], 'steady rain': [0.76, 0.66, 0.58, 15] }; let i = 0;
    for (const day of Object.keys(floors)) {
      await p.evaluate(s => days(s), raw.subarray(i * one, ++i * one).toString('base64'));
      r = await p.evaluate(wet => { const N = NOWCAST.N, F = D7, t = performance.now(), m = NOWCAST.motion(F[1], F[2], F[3]), ms = performance.now() - t, S = [30, 60, 90].map(() => [0, 0, 0, 0, 0, 0]); let st = 0, k = 0, br = 0, bp = 0;
        for (let y = 72; y <= 152; y += 8) for (let x = 72; x <= 152; x += 8) { const s = NOWCAST.stay(F[0], F[3], m, x, y, wet), L = NOWCAST.ahead(F[3], m, x, y, wet, s), see = z => { let h = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (z[(y + j) * N + x + i] >= wet) h++; return h >= 5; }, now = see(F[3]); st += s; k++;
          [30, 60, 90].forEach((min, q) => { const o = see(F[4 + q]), P = L.find(a => a.min === min).p, c = (a, y) => { if (y && o) S[q][a]++; else if (y) S[q][a + 1]++; else if (o) S[q][a + 2]++; }; c(0, P >= 0.5); c(3, now); br += (P - o) ** 2; bp += (now - o) ** 2; }); }
        const csi = (s, a) => s[a] / Math.max(1, s[a] + s[a + 1] + s[a + 2]); return { ms, stay: st / k, us: S.map(s => +csi(s, 0).toFixed(2)), was: S.map(s => +csi(s, 3).toFixed(2)), gain: 1 - br / bp }; }, floors[day][3]);
      [0, 1, 2].forEach(q => assert.ok(r.us[q] >= floors[day][q], day + ': ' + JSON.stringify(r))); assert.ok(r.gain > 0.15, day + ' no better than leaving the picture as it is: ' + JSON.stringify(r));
      ok('Real radar, ' + day, 'hits as a share of all calls at 30, 60 and 90 minutes ' + r.us.join(', ') + ' (left as it is ' + r.was.join(', ') + '); motion took ' + Math.round(r.ms) + ' ms');
    }

    /* the words: 10:03 PM Central on 24 December 2026, pictures from 10:00 */
    r = await p.evaluate(() => {
      const MIN = 6e4, real = Date.now, T0 = Date.UTC(2026, 11, 25, 4, 0), now = T0 + 3 * MIN, Q = 15 * MIN; Date.now = () => now; locTimezone = 'America/Chicago'; const o = {};
      const F = (wet, k) => Array.from({ length: 72 }, (_, i) => ({ t: T0 + i * Q, run: T0 - 36e5, r: wet(i) ? 0.06 : 0, d: wet(i) ? 25 : 0, k: k || 'rain', wet: !!wet(i) })), D = (x, y, u, v) => ({ t0: T0, z0: storm(x, y, u, v, 0), z10: storm(x, y, u, v, -10), z20: storm(x, y, u, v, -20), z60: null, m: NOWCAST.motion(storm(x, y, u, v, -20), storm(x, y, u, v, -10), storm(x, y, u, v, 0)) });
      const S = (d, ob) => NOWCAST.steps(now, d, ob || {}), say = (f, d, ob, kind) => { const L = S(d, ob), G = NOWCAST.lay(f, now, L, kind || ''), s = NEXTPX._say(G, now), h = NEXTPX.next6(G, now); return { head: s.head, bits: s.bits.join(', '), pre: s.pre || '', six: h && (h.text || 'dry'), rad: G.filter(x => x.rad).length }; };
      const come = D(-45, 0, 0.6, 0), over = D(0, 0, 0.45, 0), quiet = { t0: T0, z0: field([]), m: null, none: true };
      o.come = say(F(i => 0), come); o.over = say(F(i => i < 20), over); o.none = say(F(i => i < 2), quiet); o.later = say(F(i => i >= 9 && i < 14), quiet); o.edge = say(F(i => i < 20), quiet); o.snow = say(F(i => i >= 4 && i < 9, 'snow'), come, { cold: true });
      o.said = say(F(i => i < 20, 'sleet'), over, { fall: true }, 'rain'); o.alone = say(null, come); o.old = S(Object.assign({}, come, { t0: T0 - 20 * MIN })); o.drizzle = S(quiet, { fall: true }); const faint = { t0: T0, z0: field([[112, 112, 60, 19]]), z10: field([[112, 112, 60, 19]]), z20: field([[112, 112, 60, 19]]), m: NOWCAST.motion(field([[112, 112, 60, 19]]), null, field([[112, 112, 60, 19]])) || { n: Array.from({ length: 49 }, () => ({ u: 0, v: 0 })), u: 0, v: 0, q: 1 } };
      o.virga = S(faint, { dry: true })[1].p; o.real = S(faint, {})[1].p; const weak = Object.assign({}, faint, { z0: field([[112, 112, 60, 12]]), z20: field([[112, 112, 60, 12]]) }); o.weak = [S(weak, { fall: true })[1].p, S(weak, {})[1].p]; const f0 = F(i => 0); o.same = NOWCAST.lay(f0, now, null) === f0; Date.now = real; return o; });
    assert.match(r.come.head, /^Rain starting about 10:(45|50|55) PM, ending after 11:30 PM$/, r.come.head); assert.match(r.come.six, /^rain from about 10:(45|50|55) PM to after 11:30 PM$/); ok('Rain on its way that the model does not have', r.come.head);
    assert.match(r.over.head, /^Rain now, ending about 10:(25|30|35|40|45) PM$/, JSON.stringify(r.over)); ok('Rain overhead with its end, where the model has five hours of it', r.over.head);
    assert.match(r.none.head, /^No rain or snow in the next \d+ hours$/); assert.equal(r.none.six, 'dry'); assert.match(r.later.head, /^Rain starting about 12:15 AM Fri/, r.later.head); assert.match(r.edge.head, /^Rain starting after 11:30 PM, ending about 3:00 AM Fri$/, r.edge.head); assert.match(r.edge.six, /^rain from some time after 11:30 PM to 3:00 AM Fri/); ok('Nothing on the radar: dry now, and the model speaks for what comes after', r.later.head);
    assert.match(r.snow.head, /^Snow starting about 10:/, r.snow.head); assert.match(r.said.head, /^Rain now/, r.said.head); assert.match(r.alone.head, /^(Rain|Snow) starting about 10:(45|50|55) PM/, r.alone.head); ok('The model\'s kind of weather is kept, and the radar speaks alone when the model is away');
    assert.equal(r.old, null); assert.equal(r.drizzle, null); assert.ok(r.real > 0.8 && r.virga < 0.2, JSON.stringify(r)); assert.equal(r.same, true); assert.ok(r.weak[0] > 0.8 && r.weak[1] < 0.2, JSON.stringify(r.weak)); ok('Light rain at the station under a weak echo counts as rain, and the same echo over a dry one does not'); ok('Old pictures, drizzle under the beam and echo that dries up on the way down: the radar does not speak, or says dry');

    /* what it asks for */
    r = await p.evaluate(async () => {
      const N = NOWCAST.N, now = Date.now(), t0 = Math.floor(now / 12e4) * 12e4 - 12e4, L = Array.from({ length: 60 }, (_, i) => t0 - (59 - i) * 12e4), asked = [], P = window.Image, wasT = NATRAD.times, D = CanvasRenderingContext2D.prototype.drawImage, o = {}; NATRAD.times = () => Promise.resolve(L); let empty = true;
      const wait = async () => { for (let i = 0; i < 200 && NOWCAST._state().state === 'busy'; i++) await new Promise(q => setTimeout(q, 25)); };
      /* a stand-in picture: 30 dBZ blocks in the mosaic's own colour, moving a pixel (1 km) a minute to the east */
      window.Image = function () { const t = { set src(v) { if (!v) return; asked.push(decodeURIComponent(v)); const c = document.createElement('canvas'); c.width = c.height = 2 * N; const g = c.getContext('2d'); if (!empty) { g.fillStyle = 'rgb(' + NATRAD.paint(30).join(',') + ')'; const dx = (Date.parse(/time=([^&]+)/.exec(decodeURIComponent(v))[1]) - t0) / 6e4; g.fillRect(120 + dx, 160, 90, 110); g.fillRect(60 + dx, 260, 50, 40); } t.pic = c; setTimeout(() => t.onload && t.onload(), 0); } }; return t; };
      CanvasRenderingContext2D.prototype.drawImage = function (im, ...a) { return D.call(this, im && im.pic ? im.pic : im, ...a); };
      NOWCAST.load(43.1117, -88.4993, true); await wait(); await new Promise(q => setTimeout(q, 50)); o.quiet = asked.length; o.none = NOWCAST._state().d.none; asked.length = 0; empty = false;
      NOWCAST.load(42.36, -71.06, true); await wait(); await new Promise(q => setTimeout(q, 300)); o.echo = asked.length; const d = NOWCAST._state().d; o.z = Math.round(Math.max(...d.z0)); o.u = d.m && +(d.m.u * 2).toFixed(1); o.box = /srs=EPSG:3857&bbox=([-\d,]+)&width=448&height=448/.exec(asked[0]) && 1; asked.length = 0; NOWCAST.load(42.36, -71.06, false); await wait(); o.again = asked.length; NOWCAST.load(51.5, -0.12, true); o.off = NOWCAST._state().state;
      window.Image = P; CanvasRenderingContext2D.prototype.drawImage = D; NATRAD.times = wasT; return o; });
    assert.deepEqual(r, { quiet: 1, none: true, echo: 4, z: 30, u: 1, box: 1, again: 0, off: 'off' }); ok('One picture when nothing is near, four when something is, none again inside five minutes, none outside the country');
    assert.deepEqual(errors, []); console.log('  ' + n + ' checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.log('  FAIL  ' + String(e && e.message || e).slice(0, 900)); process.exit(1); });
