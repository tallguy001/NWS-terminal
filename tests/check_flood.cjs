'use strict';
/* v3.233.0. On 30 December 2026 the National channel showed a life-threatening Flash Flood Warning for a burn scar at Big Sur as one radar's sweep 18 miles across, one town and one
   sentence: not the debris flows, not Highway 1, not what to do. Held here, on that warning's own text and the two beside it:
   - the text taken apart: the danger, the burn area, what is in the way, what to do; three warnings side by side are one screen that names the other two;
   - the screen at six sizes: the ground wide enough to hold a city, every warning on it named, the roads and rivers on it, the rain of the last six hours with the most inside the
     warning, and all of the words inside their boxes;
   - the ground: geo/roads has Highway 1 and WIS 67 (the country's file has neither), geo/rivers the Big Sur and Oconomowoc Rivers; with the files gone, the country's roads are drawn;
   - My Weather: temperatures, winds and visibility one after the other; the RRFS in the UKMO's place in the next 24 hours, and no UKMO there when the RRFS does not answer; a storm
     over home big enough to follow is followed there too, and one that is not is left to National.
     node tests/check_flood.cjs <base url> */
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { launch } = require('./lib.cjs'), { setupTV } = require('./check_tv.cjs');
const results = [], step = async (n, f) => { try { const x = await f(); results.push(true); console.log('  ok    ' + n + (x ? '  (' + x + ')' : '')); } catch (e) { results.push(false); console.log('  FAIL  ' + n + ': ' + String(e && e.message || e).slice(0, 900)); } };
const base = (process.argv[2] || '').replace(/\/$/, ''), FX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'ffw-20261230.json'), 'utf8')).features;
const SIZES = [[1920, 1080], [1376, 1000], [1194, 834], [1024, 768], [834, 1194], [390, 844]];
function setup(F) {
  const now = Date.now(), t = (m) => new Date(now + m * 6e4).toISOString(); F.forEach((f, i) => { const p = f.properties; p.sent = p.effective = p.onset = t(-22 + i); p.expires = p.ends = t(74); const v = (p.parameters.VTEC || [''])[0]; if (v) p.parameters.VTEC = [v.replace(/\d{6}T\d{4}Z-\d{6}T\d{4}Z/, '000000T0000Z-' + t(74).slice(2, 16).replace(/[-:]/g, '') + 'Z')]; });
  window.W3 = F.map((f) => WARNG.one(f)).filter(Boolean); const C = TVM._chase._C; C.list = W3; C.at = now; C.err = ''; TVM._chase.load = async () => W3; TVM._nat._N.segs = {};
  /* six hours of rain by radar and gauges: 2.6 inches at one spot of the first warning, falling away from it; no radar pictures */
  const b = W3[0].b, la0 = (b[1] + b[3]) / 2, lo0 = (b[0] + b[2]) / 2; MRTRK.rain = async (N, box) => { const dx = 0.01, nx = Math.ceil((box[2] - box[0]) / dx), ny = Math.ceil((box[3] - box[1]) / dx), v = new Float32Array(nx * ny); for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const d = Math.hypot(box[0] + (x + 0.5) * dx - lo0, box[3] - (y + 0.5) * dx - la0); v[y * nx + x] = Math.max(0, (N > 1 ? 66 : 12) * (1 - d)); } return { at: now - 12e5, v, lon: box[0], lat: box[3], dx, dy: dx, nx, ny }; };
  NATRAD.times = async () => { throw new Error('made up: no radar'); };
}
(async () => {
  if (!base) { console.log('usage: node tests/check_flood.cjs <base url>'); process.exit(2); }
  const browser = await launch(false), errors = [];
  const open = async (w, h, gone) => { const p = await (await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block' })).newPage(); p.on('pageerror', (e) => errors.push(e.message));
    await p.route('**/*', (r) => { const u = new URL(r.request().url()); if (gone && /^\/geo\/(roads|rivers)\//.test(u.pathname)) return r.abort(); return u.origin === new URL(base).origin && !/^\/(p|api|gs)\//.test(u.pathname) ? r.continue() : r.abort(); });
    await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); await p.evaluate(setupTV); await p.evaluate(() => { TVM._S.alerts = []; TVM._CFG.seg = ''; TVM._S.paused = true; TVM._S.tick = []; TVM._CFG.mode = 'national'; }); await p.evaluate(async () => { STORMZ._S.base = STORMZ._S.base || {}; STORMZ._S.base.ov = STORMZ._S.base.ov || await usOverlay(); }); await p.evaluate(setup, JSON.parse(JSON.stringify(FX))); return p; };
  let p = await open(1376, 1000);

  await step('the warning taken apart', async () => { const T = await p.evaluate(() => W3.map((w) => TVM._chase.text(w))); assert.equal(T.length, 3);
    assert.equal(T[0].danger, 'Life-threatening flash flooding, with debris flows off burned ground'); assert.equal(T[0].burn, 'Timber burn area'); assert.equal(T[1].burn, 'Plaskett burn area'); assert.match(T[0].runs, /Lafler, Castro and Graves Canyons/);
    assert.match(T[0].way[0], /^Highway 1 near mile marker 50 south of Andrew Molera State Park/); assert.match(T[0].way[1], /^Pfeiffer Big Sur State Park Campground/); assert.equal(T[0].act[0], 'Move away from recently burned areas.');
    assert.equal(T[2].burn, ''); assert.equal(T[2].danger, 'Flash flooding'); assert.match(T[2].act[0], /^Turn around, don't drown/); });
  await step('three warnings on one coast are one screen', async () => { assert.equal(await p.evaluate(() => TVM._chase.told(W3).length), 1); });
  const k = await p.evaluate(() => TVM._chase.key(TVM._chase.told(TVM._chase.top(6))[0]));
  await step('National goes to it, and to its words', async () => { const L = await p.evaluate(() => TVM._nat.list().map((s) => s && s.id)); assert.ok(L.includes('ch-live-' + k) && L.includes('ch-words-' + k), L.join(' ')); assert.equal(L.filter((x) => /^ch-live-/.test(x)).length, 1); });

  for (const [w, h] of SIZES) await step('the screen at ' + w + ' x ' + h, async () => { const q = w === 1376 ? p : await open(w, h);
    await q.evaluate(async (id) => { TVM._S.paused = false; TVM._CFG.seg = id; await TVM._nat.seg(id).prep(); TVM.go(0); }, 'ch-live-' + k); await q.waitForFunction(() => document.querySelector('.fl-view.on .pl-name.main') && document.querySelectorAll('.cw-known > div').length > 2, null, { timeout: 30000 }); await q.waitForTimeout(700);
    if (process.env.TV_SHOTS) await q.screenshot({ path: process.env.TV_SHOTS + '/flood-' + w + 'x' + h + '.png' });
    const r = await q.evaluate(() => { const t = (s) => { const e = document.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; }, say = document.querySelector('.fl-say'), rail = document.querySelector('.cw-rail'), m = document.querySelector('.tv-main').getBoundingClientRect();
      return { h: t('.tv-h'), lead: t('.tv-lead'), names: [...document.querySelectorAll('.pl-name')].map((e) => e.textContent), rivers: document.querySelectorAll('.pl-river').length, shields: [...document.querySelectorAll('.fl-view .map-shield text')].map((e) => e.textContent), towns: t('.fl-map'), pin: t('.pl-pin'), clock: t('.fl-view .pl-clock'), rail: t('.cw-rail'), say: t('.fl-say'), act: t('.fl-cols .act'),
        over: [say.scrollHeight - say.clientHeight, rail.scrollHeight - rail.clientHeight], out: [...document.querySelectorAll('.fl-say li, .fl-say p, .cw-rail b, .fl-map')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < m.left - 3 || r.right > m.right + 3 || r.top < m.top - 3 || r.bottom > m.bottom + 3); }).map((e) => e.textContent.slice(0, 40)) }; });
    assert.equal(r.h, 'Flash Flood Warning: Timber burn area, CA'); assert.match(r.lead, /^\d+ miles south of Salinas, with 2 more flood warnings nearby$/); assert.ok(r.names.includes('Timber burn area') && (r.names.length >= 2 || w === 1920), 'named: ' + r.names); assert.ok(r.shields.includes('1') && r.shields.includes('101'), 'the roads: ' + r.shields); assert.ok(r.rivers >= 1); assert.match(r.towns, /Salinas/);
    assert.match(r.pin, /^2\.[56] in$/); assert.match(r.clock, /^Rain, last 6 hours to /); assert.match(r.rail, /Most rain in 6 hours2\.[56] in/); assert.match(r.rail, /Plaskett burn area.*Santa Cruz and Watsonville/); assert.match(r.say, /^Life-threatening flash flooding, with debris flows off burned ground/); assert.match(r.say, /Highway 1 near mile marker/); assert.match(r.act, /^What to doMove away from recently burned areas\./);
    assert.ok(r.over[0] <= 3 && r.over[1] <= 3, 'cut off by ' + r.over); assert.deepEqual(r.out, []); if (q !== p) await q.close(); return r.names.join(', '); });

  await step('the highways and rivers of a close-up', async () => { const r = await p.evaluate(async () => { const o = {}, ov = (await usOverlay()).roads; for (const [n, b] of [['ca', [-122.1, 36, -121.2, 36.7]], ['wi', [-88.9, 42.8, -88.1, 43.4]]]) { await CLOSEUP.ready(b, 40); o[n] = [[...new Set(CLOSEUP.roads(ov, b, 40).map((x) => x[0] + x[1]))], [...new Set(CLOSEUP.rivers(b, 40).map((x) => x[0]))], [...new Set(CLOSEUP.roads(ov, b, 150).map((x) => x[0]))], CLOSEUP.roads(ov, b, 300).length === ov.length]; } return o; });
    assert.ok(r.ca[0].includes('s1') && r.ca[0].includes('u101'), r.ca[0].join()); assert.ok(r.wi[0].includes('s67') && r.wi[0].includes('i94') && r.wi[0].includes('u18')); assert.ok(r.ca[1].includes('Big Sur River') && r.wi[1].includes('Oconomowoc River')); assert.ok(!r.wi[2].includes('s') && r.wi[2].includes('u'), 'farther out, no state routes'); assert.ok(r.wi[3], 'farther still, the country’s file'); });
  await step('with those files gone, the country’s roads', async () => { const q = await open(1376, 1000, true), r = await q.evaluate(async () => { const ov = (await usOverlay()).roads, b = [-88.9, 42.8, -88.1, 43.4]; await CLOSEUP.ready(b, 40).catch(() => 0); return [CLOSEUP.roads(ov, b, 40).length === ov.length, CLOSEUP.rivers(b, 40).length]; }); await q.close(); assert.deepEqual(r, [true, 0]); });
  await step('every state has its file, each in its own box', async () => { const d = path.join(__dirname, '..', 'geo'); for (const f of ['roads', 'rivers']) { const ix = JSON.parse(fs.readFileSync(path.join(d, f, 'index.json'))); assert.equal(Object.keys(ix).length, 51); for (const s of Object.keys(ix)) { const j = JSON.parse(fs.readFileSync(path.join(d, f, s + '.json'))); assert.ok(j.length > 1, f + ' ' + s); assert.ok(j.every((r) => r[2][0] / 1e4 >= ix[s][0] - 0.01 && r[2][3] / 1e4 <= ix[s][3] + 0.01)); } } });

  await step('the next 24 hours: the RRFS where the UKMO was; without it, neither', async () => { const f = (ok) => p.evaluate(async (ok) => { TVM._CFG.seg = ''; const h0 = Math.floor(Date.now() / 36e5) * 36e5, rows = (b) => [...Array(40)].map((_, i) => ({ t: h0 + i * 36e5, T: b + i / 4, P: 0, S: 0 })); currentLat = ok ? 43.31 : 43.2; currentLon = -88.4993;
    MODX.cmpData = async () => ({ t: Date.now(), s: [['ncep_nbm_conus', 'NBM', 30], ['ukmo_seamless', 'UKMO', 33], ['icon_seamless', 'ICON', 31]].map((m) => ({ m: [m[0], m[1], '#fff', '', ''], rows: rows(m[2]), src: 'om', segs: null })) }); MODX.rows = async () => { if (!ok) throw new Error('down'); return { ncep_rrfs_conus: rows(32) }; };
    const d = await TVM._shortModels(false); return d.s.map((x) => x.m[1]); }, ok); assert.deepEqual(await f(true), ['NBM', 'RRFS', 'ICON']); assert.deepEqual(await f(false), ['NBM', 'ICON']); });

  await step('a large storm over home is followed on My Weather', async () => { const r = await p.evaluate(() => { const N = TVM._nat, real = [STORMZ.tv.large, STORMZ.tv.home], out = {}; TVM._CFG.seg = ''; N._N.storms = [{ key: 'big', counties: [] }]; const go = (mode, large, inside) => { TVM._CFG.mode = mode; STORMZ.tv.large = () => large; STORMZ.tv.home = () => ({ in: inside }); return N.homeRound(1); };
      out.my = go('local', true, true); out.storm = go('storm', true, true).length; out.away = go('local', true, false); out.small = go('local', false, true); out.nat = go('national', true, true); [STORMZ.tv.large, STORMZ.tv.home] = real; return out; });
    assert.deepEqual(r.my, ['nat-map-big', 'nat-next-big', 'nat-when-big', 'nat-spot-big!2', 'nat-spotcam-big!2', 'nat-spot-big!3', 'nat-spotcam-big!3']); assert.equal(r.storm, 7); assert.deepEqual([r.away, r.small, r.nat], [[], [], []]); });
  await step('no error on any page', async () => assert.deepEqual(errors, []));
  await browser.close(); const bad = results.filter((x) => !x).length; console.log(bad ? 'FAIL ' + bad + ' of ' + results.length : 'PASS ' + results.length + ' checks'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
