'use strict';
/* Terminal TV's map of the country (v3.209.0, NATMAP in tv.js), on made-up weather. The map before it was a flat outline of the states in a black
   box, with the radar and the fronts in the air round it and nothing to show where the storms in the list were (Mike, 26 December 2026, with a
   picture: "It looks amateurish"). Held here:
   1. the radar drawn again: rain in greens, snow in blues, an echo NOAA reckons reaches nothing left out; the picture as sent, and a key that says
      radar, when the reckoning is missing or old;
   2. the ground runs to every edge of the stage, and the whole country shows above the key, at five screen sizes;
   3. each story's number is on the map as in the list, and stands in one of the storm's own counties; its ground has one edge;
   4. no name, number, high or low lies on another; of two highs side by side the stronger is drawn;
   5. with every source down there is still a map;
   6. the airport reports come in two halves, the large cities all in the first. A half that comes back old or empty is asked for again by itself,
      and the line under the list speaks of temperatures only when some are drawn (v3.209.1: on the live site, minutes after v3.209.0, the map
      had no city on it under "temperatures from airport reports"; 141 fresh reports from small fields had passed for the 160 old ones).
   On the real files of 26 December 2026, 14:04Z, beside 44 airports that reported rain or snow under an echo: none was left out, and rain was
   called rain at 35 of 35, snow snow at 6 of 9.          node tests/check_tv_natmap.cjs <base url> */
const assert = require('node:assert/strict'), { launch } = require('./lib.cjs'), { setupTV } = require('./check_tv.cjs');
const results = [], step = async (n, f) => { try { const x = await f(); results.push(true); console.log('  ok    ' + n + (x ? '  (' + x + ')' : '')); } catch (e) { results.push(false); console.log('  FAIL  ' + n + ': ' + String(e && e.message || e).slice(0, 900)); } };
/* a country with the app's own county outlines: a winter storm in California (warnings) and Nevada (advisories), rivers in Georgia; an echo over
   Oregon (snow), one over Alabama (rain), one over Kansas that reaches nothing; two highs side by side, a low, fronts; airports with temperatures */
async function weather(o = {}) {
  const B = await USNOW.base(), geo = await REGMAP.geo(), V = B.V, H = 36e5, now = Date.now(), S = STORMZ._S, cty = {}, FP = { '06': 'CA', 32: 'NV', 13: 'GA' };
  geo.counties.forEach((sh) => { const st = FP[sh.id.slice(0, 2)]; if (st) cty[sh.id] = { f: sh.id, st, sh, lo: (sh.b[0] + sh.b[2]) / 2, la: (sh.b[1] + sh.b[3]) / 2 }; });
  const of = (st) => Object.keys(cty).filter((f) => cty[f].st === st), al = (ev, w, fam, fips, river) => ({ id: ev, poly: null, river: !!river, ev, w, fam, head: '', nws: '', desc: '', instr: '', area: '', sender: 'NWS', sev: '', on: now - H, end: now + 20 * H, open: false, sent: now, wfo: '', fips, ugc: [], marine: false });
  S.base = { geo, ov: { cities: [], roads: [] } }; S.cty = cty; S.ring = {}; S.z = {}; S.d = { alerts: [al('Winter Storm Warning', 4, 'winter', of('CA').filter((f) => cty[f].la > 37.5)), al('Winter Weather Advisory', 1, 'winter', of('NV')), al('Flood Warning', 2, 'flood', of('GA').slice(0, 30), true)], scc: [], sfc: { lows: [], valid: now } }; STORMZ._detect();
  const c = document.createElement('canvas'); c.width = 1600; c.height = 1024; const x = c.getContext('2d'), box = (la, lo, z, r) => { const q = V.proj(lo, la), k = NATRAD.paint(z); x.fillStyle = 'rgb(' + k.join() + ')'; x.fillRect(q[0] * 1.6 - r, q[1] * 1.6 - r, 2 * r, 2 * r); };
  box(43.8, -120.5, 20, 30); box(32.8, -86.8, 30, 30); box(38.5, -98.5, 12, 30); const im = new Image(); im.src = c.toDataURL(); await im.decode();
  const G = { at: now - (o.old ? 60 : 4) * 6e4, lon: -130, lat: 55, dx: 0.03, dy: 0.03, nx: 2334, ny: 1167, v: new Float32Array(2334 * 1167) };
  for (let j = 0; j < G.ny; j++) for (let i = 0; i < G.nx; i++) { const lo = -130 + (i + 0.5) * 0.03, la = 55 - (j + 0.5) * 0.03; G.v[j * G.nx + i] = lo < -110 ? 3 : lo > -92 ? 1 : 0; }
  const obs = [['KLAX', 61], ['KORD', 37], ['KDFW', 45], ['KDEN', 29], ['KSEA', 46], ['KMIA', 78], ['KATL', 36], ['KMSP', -4], ['KPHX', 57], ['KBOS', 36], ['KIAH', 52], ['KMCI', 35], ['KSLC', 25], ['KBWI', 34], ['KBIL', 31], ['KMSY', 51], ['KDTW', 33], ['KBNA', 36], ['KELP', 48], ['KBIS', 16], ['KJFK', 38], ['KSTL', 38], ['KCLT', 32], ['KBOI', 35], ['KOKC', 41], ['KTPA', 65]].map(([id, tf]) => ({ id, tf, t: now - 12e5 }));
  const sfc = { valid: now - 2 * H, highs: [{ p: 1033, la: 44, lo: -109 }, { p: 1031, la: 43, lo: -112 }, { p: 1029, la: 33.5, lo: -78 }], lows: [{ p: 998, la: 37, lo: -101 }], fronts: [{ k: 'COLD', pts: [[37, -101], [34, -104], [30, -108], [24, -112]] }, { k: 'WARM', pts: [[37, -101], [36, -96], [33, -92]] }, { k: 'STNRY', pts: [[52, -110], [50, -100], [49.5, -92]] }] };
  USNOW.mini = async () => o.down ? { W: 1000, H: 640, V, landD: B.landD, sfc: null, radar: null, obs: null } : { W: 1000, H: 640, V, landD: B.landD, sfc, radar: { t: now - 3 * 6e4, im, src: 'og' }, obs };
  MRTRK.flag = async () => { if (o.down || o.noflag) throw new Error('no answer'); return G; };
  const L = o.down ? [] : S.storms.map((s) => ({ id: 's:' + s.key, key: s.key, name: s.name, la: s.la, lo: s.lo, col: '#FF69B4', score: s.score, sub: 'Winter Storm Warning (30 counties)' })).concat([{ id: 'w:1', live: true, name: 'Severe storms near Birmingham', la: 33.5, lo: -86.8, col: '#FFC107', score: 9, sub: '2 severe thunderstorm warnings' }]);
  EVENTS.load = async () => L; EVENTS.list = () => L; EVENTS.err = () => ''; window.__V = V; window.currentLat = 43.1117; window.currentLon = -88.4993;
}
async function show() {   // again when the channel, on the air behind the check, has put its own screen up meanwhile
  for (let n = 0; n < 4; n++) { const st = document.querySelector('#tvEl .tv-stage'), r = document.querySelector('#tvEl .tv-rail'); st.innerHTML = ''; r.innerHTML = ''; await TVM._byId('nat-index').show(st, r); await document.fonts.ready; const b = st.querySelector('.nm-base'); if (!b) continue; await b.decode(); if (b.isConnected) return b.naturalWidth; }
  throw new Error('the map did not stay up'); }
const pixels = async () => { window.__w = await show(); const cv = document.querySelector('.nm-radar canvas'); if (!cv) return null; const x = cv.getContext('2d'), at = (la, lo) => { const q = __V.proj(lo, la); return [...x.getImageData(Math.round(q[0] * 1.6), Math.round(q[1] * 1.6), 1, 1).data]; }; return { snow: at(43.8, -120.5), rain: at(32.8, -86.8), none: at(38.5, -98.5), clear: at(40, -115), key: document.querySelector('.nm-key').textContent }; };

(async () => {
  const base = (process.argv[2] || '').replace(/\/$/, ''); if (!base) { console.log('usage: node tests/check_tv_natmap.cjs <base url>'); process.exit(2); }
  const browser = await launch(false), errors = [], p = await browser.newPage({ viewport: { width: 1376, height: 927 }, serviceWorkers: 'block' }); p.on('pageerror', (e) => errors.push(e.message));
  await p.route('**/*', (r) => { const u = new URL(r.request().url()); return u.origin === new URL(base).origin && !/^\/(p|api)\//.test(u.pathname) || u.protocol === 'data:' ? r.continue() : r.abort(); });
  await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); await p.evaluate(setupTV); await p.evaluate('window.show=' + show.toString()); await p.evaluate(() => { TVM._CFG.evt = null; TVM._S.alerts = []; TVM._S.paused = true; TVM._CFG.mode = 'national'; });
  await step('rain is green, snow is blue, and an echo that reaches nothing is left out', async () => {
    await p.evaluate(weather); const c = await p.evaluate(pixels); assert.equal(await p.evaluate(() => __w), 2800, 'the ground is there'); const [r, g, b] = c.rain, [R, G, B] = c.snow;
    assert.ok(c.rain[3] > 200 && g > r + 40 && g > b + 60, 'rain ' + c.rain); assert.ok(c.snow[3] > 180 && B > 200 && B > R + 25 && B >= G, 'snow ' + c.snow); assert.equal(c.none[3], 0, 'an echo over nothing falling ' + c.none); assert.equal(c.clear[3], 0); assert.match(c.key, /Rain.*Snow/); return 'rain ' + c.rain.slice(0, 3) + ', snow ' + c.snow.slice(0, 3); });
  for (const [why, o] of [['missing', { noflag: true }], ['an hour old', { old: true }]]) await step('with the reckoning ' + why + ' the radar is NOAA\u2019s own picture, and called radar', async () => {
    await p.evaluate(weather, o); const c = await p.evaluate(pixels), want = await p.evaluate(() => [NATRAD.paint(20), NATRAD.paint(12)]); assert.deepEqual(c.snow.slice(0, 3), want[0]); assert.deepEqual(c.none.slice(0, 3), want[1], 'nothing is left out'); assert.match(c.key, /Radar, light to heavy/); assert.doesNotMatch(c.key, /Snow/); });
  await p.evaluate(weather);
  for (const [w, h] of [[1920, 1080], [1376, 927], [1180, 820], [820, 1180], [390, 844]]) await step('the map at ' + w + ' x ' + h, async () => {
    await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(500);
    const z = await p.evaluate(async () => { await show(); const R = (e) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }, s = document.querySelector('#tvEl .tv-stage'), k = R(s.querySelector('.nm-key')), T = [...s.querySelectorAll('.nm-t,.nm-n,.nm-home,.nm-hl,.nm-mb,.nm-pin')].map((e) => [e.textContent || 'pin', e.closest('g'), R(e)]), hit = [];
      T.forEach((a, i) => T.slice(i + 1).forEach((c) => { const A = a[2], C = c[2], m = 3 * (s.getBoundingClientRect().width / s.clientWidth); if (a[1] !== c[1] && A[0] < C[2] - m && A[2] > C[0] + m && A[1] < C[3] - m && A[3] > C[1] + m) hit.push(a[0] + ' x ' + c[0]); }));
      const sp = [...s.querySelectorAll('.nm-key span:not(.nm-gap)')].map(R); return { s: R(s), base: R(s.querySelector('.nm-base')), us: R(s.querySelector('.nm-st')), k, hit, n: s.querySelectorAll('.nm-city').length, home: !!s.querySelector('.nm-home'), keyOut: sp.filter((b) => b[0] < k[0] || b[2] > k[2] + 0.5).length }; });
    assert.ok(z.base[0] <= z.s[0] + 1 && z.base[1] <= z.s[1] + 1 && z.base[2] >= z.s[2] - 1 && z.base[3] >= z.s[3] - 1, 'bare edges: ' + JSON.stringify([z.base, z.s])); assert.ok(z.us[0] > z.s[0] && z.us[2] < z.s[2] && z.us[1] > z.s[1] && z.us[3] < z.k[1] + 1, 'the country is cut: ' + JSON.stringify([z.us, z.s, z.k]));
    assert.deepEqual(z.hit, []); assert.ok(z.n >= 14, z.n + ' cities'); assert.equal(z.home, true); assert.equal(z.keyOut, 0, 'the key runs off'); return z.n + ' cities'; });
  await p.setViewportSize({ width: 1376, height: 927 }); await p.waitForTimeout(400); await p.evaluate(weather);
  await step('a story\u2019s number is on its own ground, and the same in the list', async () => {
    const z = await p.evaluate(async () => { await show(); const V = __V, S = STORMZ._S, s = S.storms[0], a = STORMZ.tv.areas(V.proj).storms[0], inBox = (f) => { const b = S.cty[f].sh.b; return a.at[0] >= b[0] && a.at[0] <= b[2] && a.at[1] >= b[1] && a.at[1] <= b[3]; }, cnt = (d) => (d.match(/M/g) || []).length;
      return { map: [...document.querySelectorAll('.nm-pn')].map((e) => e.textContent), list: [...document.querySelectorAll('.nm-no u')].map((e) => e.textContent), at: s.counties.filter(inBox).map((f) => S.cty[f].st), edge: a.all.edge.length, all: a.all.d.length, warn: !!a.warn, rest: !!a.rest, hatch: !!document.querySelector('.nm-riv'), row: !!document.querySelector('.tv-rail .nm-hatch') }; });
    assert.deepEqual(z.map, ['1', '2']); assert.deepEqual(z.list, z.map); assert.ok(z.at.length && z.at.every((s) => s === 'CA'), 'the number is under the warnings, in California: ' + z.at); assert.ok(z.edge < z.all * 0.6, 'the county lines inside it are left out'); assert.deepEqual([z.warn, z.rest, z.hatch, z.row], [true, true, true, true]); });
  await step('of two highs side by side the stronger; the fronts on the map and no others in the key', async () => {
    const z = await p.evaluate(async () => { await show(); return [[...document.querySelectorAll('.nm-H .nm-mb')].map((e) => +e.textContent).sort(), [...document.querySelectorAll('.nm-L .nm-mb')].map((e) => +e.textContent), document.querySelector('.nm-key').textContent]; }); assert.deepEqual(z.slice(0, 2), [[1029, 1033], [998]]); assert.match(z[2], /Cold front.*Warm front.*Stationary/); assert.doesNotMatch(z[2], /Occluded/); });
  for (const [why, back] of [['two hours old', 130], ['four hours old', 240], ['empty', 0]]) await step('the large cities\u2019 half of the airport reports, ' + why + ', is asked for again, and only that half', async () => {
    const z = await p.evaluate(async (back) => {   // setupTV has put its own netFetch in the page: this one answers by the list asked for
      const was = window.netFetch, asked = [], now = Date.now(); window.netFetch = async (url) => { const ids = decodeURIComponent(String(url).match(/metar\?ids=([^&]*)/)[1]).split(','), bad = ids[0] === 'KJFK'; asked.push(ids);
        return { ok: true, status: 200, json: async () => bad && !back ? [] : ids.map((id) => ({ icaoId: id, lat: 40, lon: -90, temp: 5, obsTime: Math.floor(now / 1000) - (bad ? back : 10) * 60 })) }; };
      try { const L = await USNOW._t.loadObs(); return { n: L.length, all: USNOW._t.STN.length, old: L.filter((x) => now - x.t > 75 * 6e4).length, jfk: L.some((x) => x.id === 'KJFK'), asked }; } finally { window.netFetch = was; } }, back);
    assert.deepEqual([z.old, z.jfk, z.n], [0, true, z.all], 'old or missing reports'); assert.equal(z.asked.length, 3, z.asked.map((a) => a[0] + ' ' + a.length).join('; ')); assert.deepEqual([...z.asked[2]].sort(), [...z.asked.find((a) => a[0] === 'KJFK')].sort(), 'the other half was asked for'); assert.notEqual(z.asked[2][0], 'KJFK', 'the same address, which a cache holds'); return z.n + ' reports'; });
  await step('the line under the list speaks of temperatures only when some are drawn', async () => {
    const line = async () => p.evaluate(async () => { await show(); return [document.querySelectorAll('.nm-city').length, document.querySelector('.tv-rail').textContent]; }); await p.evaluate(weather); const a = await line();
    await p.evaluate(() => { const was = USNOW.mini; USNOW.mini = async () => { const m = await was(); m.obs = [{ id: 'KTPH', tf: 30, t: Date.now() - 6e5 }]; return m; }; }); const b = await line();
    assert.ok(a[0] >= 14); assert.match(a[1], /temperatures from airport reports/); assert.equal(b[0], 0); assert.doesNotMatch(b[1], /temperatures/); });
  await step('with every source down there is still a map, and nothing made up on it', async () => {
    await p.evaluate(weather, { down: true }); await p.evaluate(() => { STORMZ._S.d.alerts = []; STORMZ._S.storms = []; }); const z = await p.evaluate(async () => { await show(); return [!!document.querySelector('.nm-st'), document.querySelectorAll('.nm-city,.nm-hl,.nm-pin,.nm-radar canvas,.sf-front').length, !!document.querySelector('.nm-key'), document.querySelector('.tv-rail').textContent]; }); assert.deepEqual(z.slice(0, 3), [true, 0, false]); assert.match(z[3], /No warnings or major storms/); });
  await step('no errors on the page', async () => assert.deepEqual(errors, []));
  await browser.close(); const bad = results.filter((x) => !x).length; console.log((results.length - bad) + ' of ' + results.length + ' checks passed'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
