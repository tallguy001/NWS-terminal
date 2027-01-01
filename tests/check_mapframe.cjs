'use strict';
/* The frame round every map (MAPFRAME, v3.243.0) and the faults found when every map was looked at on 31 December 2026. Made-up answers, no network.
   node tests/check_mapframe.cjs <base url> [site folder] */
const assert = require('node:assert/strict'), { launch } = require('./lib.cjs');
let n = 0; const ok = (name, note) => { n++; console.log('  PASS  ' + name + (note ? '  ' + note : '')); };
(async () => {
  const base = process.argv[2], browser = await launch(false);
  try {
    const p = await browser.newPage({ viewport: { width: 1180, height: 900 }, serviceWorkers: 'block' }), errors = []; p.on('pageerror', e => errors.push(e.message));
    await p.route('**/*', r => { const u = new URL(r.request().url()); return u.origin === new URL(base).origin && !/^\/(p|api)\//.test(u.pathname) ? r.continue() : r.abort(); });
    await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => typeof REGMAP !== 'undefined' && REGMAP._ext && typeof MAPFRAME !== 'undefined' && typeof UAMAP !== 'undefined' && typeof switchSection === 'function');
    const at = (la, lo, nm) => p.evaluate(([la, lo, nm]) => { locTimezone = 'America/New_York'; currentLat = la; currentLon = lo; document.getElementById('locName').textContent = nm; }, [la, lo, nm]);
    await at(25.7743, -80.1937, 'Miami, FL');

    // an outlook map: title above, key below, neither drawn over the map, both on a saved image
    const outlook = (w) => p.evaluate(async () => { const was = window.netFetch, t = Date.now(); window.netFetch = async u => /day1otlk_cat/.test(u) ? { ok: true, json: async () => ({ features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[-84, 25], [-79, 25], [-79, 31], [-84, 31], [-84, 25]]] }, properties: { DN: 2, LABEL: 'TSTM', LABEL2: 'General Thunderstorms Risk', fill: '#C1E9C1', stroke: '#55BB55', VALID_ISO: new Date(t).toISOString(), EXPIRE_ISO: new Date(t + 8e7).toISOString(), ISSUE_ISO: new Date(t).toISOString() } }] }) } : was(u);
      try { switchSection('spc'); OLMAP.pick('spc', 'd1cat'); OLMAP.show('spc'); const st = document.querySelector('#olMap-spc .ol-stage'); for (let i = 0; i < 100; i++) { await new Promise(r => setTimeout(r, 100)); if (!st.classList.contains('is-loading') && st.querySelector('path.regmap-stn')) break; }
        const c = document.getElementById('olMap-spc'), box = e => e.getBoundingClientRect(), h = c.querySelector('.mapf-head'), k = c.querySelector('.mapf-key'), svg = st.querySelector('svg'), sh = MAPFRAME.sheet(svg);
        return { above: box(h).bottom <= box(st).top + 1, below: box(k).top >= box(st).bottom - 1, title: h.textContent, key: k.textContent, px: parseFloat(getComputedStyle(h.querySelector('.mapf-t')).fontSize), seen: [...svg.querySelectorAll('.map-title, .map-key')].filter(e => getComputedStyle(e).visibility !== 'hidden').length, held: svg.querySelectorAll('.map-title').length, taller: sh.h > 640, sheet: /Day 1 convective outlook/.test(sh.svg) && !/class=/.test(sh.svg), heads: c.querySelectorAll('.mapf-head').length };
      } finally { window.netFetch = was; } });
    let r = await outlook(); assert.ok(r.above && r.below, 'the title is above the map and the key under it ' + JSON.stringify(r)); assert.match(r.title, /Day 1 convective outlook.*Forecast.*Storm Prediction Center/); assert.match(r.key, /General thunderstorms/i); assert.equal(r.seen, 0, 'nothing of them is left showing over the map'); assert.ok(r.held && r.taller && r.sheet, 'a saved image has both'); ok('An outlook map: title above, key below, both on a saved image');
    await outlook(); r = await outlook(); assert.equal(r.heads, 1, 'one title however often it is drawn'); await p.setViewportSize({ width: 390, height: 844 }); r = await outlook(); assert.ok(r.px >= 16, 'a title of ' + r.px + ' px on a phone'); await p.setViewportSize({ width: 1180, height: 900 }); ok('On a phone the title keeps its size', r.px + ' px');

    // the model maps: what is falling comes from the model's own grid
    const model = (fails) => p.evaluate(async (fails) => { const g0 = gsAvailable, g1 = gsPost, g2 = GRIBF.get, g3 = GSFRESH.need, asked = []; window.gsAvailable = gsAvailable = () => true; GSFRESH.need = () => false;
      gsPost = window.gsPost = async (id, b) => { const o = [], G = b.grid, t = Date.parse(b.timesList[0]), run = new Date(t - 2 * 36e5).toISOString(); for (let la = G.minLatitude; la <= G.maxLatitude + 1e-6; la += G.step) for (let lo = G.minLongitude; lo <= G.maxLongitude + 1e-6; lo += G.step) o.push({ lat: la.toFixed(3), lon: lo.toFixed(3), forecasted_at: run, p: 101600 + 100 * (la - 25), z1: 100, z5: 5700, pr: 0, cr: 0, cs: 0, cz: 0, ci: 0, u: 5, v: 0 }); return o; };
      GRIBF.get = async (src, run, h, w, q) => { asked.push(src + ' ' + w + ' ' + q.grid.step); if (fails) throw new Error('HTTP 500'); const G = q.grid, v = new Float32Array(G.nx * G.ny); for (let j = 0; j < G.ny; j++) for (let i = 0; i < G.nx; i++) { const la = G.lat0 + (G.ny - 1 - j) * G.step, lo = G.lon0 + i * G.step; if (Math.abs(la - 27.1) < 0.05 && lo > -82 && lo < -80) v[j * G.nx + i] = /PRATE/.test(w) ? 0.003 : /CRAIN/.test(w) ? 1 : 0; } return { v }; };
      try { switchSection('upper'); UAMAP.pick('sfc', 'hrrr'); UAMAP._S.i = fails ? 3 : 2; await UAMAP.show(); const F = UAMAP._S.f, st = document.querySelector('#uaMap .ua-stage'), T = [...st.querySelectorAll('svg text')].map(x => x.textContent); let wet = 0; (F.pc || []).forEach(c => { if (c) wet++; });
        return { asked: asked.slice(0, 5), fine: F.pg && F.pg.step, wet, names: T, sub: (document.querySelector('#uaCard .mapf-s') || {}).textContent || st.textContent.slice(0, 200), key: (document.querySelector('#uaCard .mapf-key') || {}).textContent, out: document.querySelector('#uaCard .ua-out').textContent }; } finally { window.gsAvailable = gsAvailable = g0; window.gsPost = gsPost = g1; GRIBF.get = g2; GSFRESH.need = g3; } }, !!fails);
    r = await model(); assert.deepEqual(r.asked, ['PRATE', 'CRAIN', 'CSNOW', 'CFRZR', 'CICEP'].map(x => 'hrrr ' + x + ':surface 0.03')); assert.ok(r.wet > 100, 'a line of rain seven miles wide, between the points of the coarse grid, is on the map: ' + r.wet); ok('The HRRR\u2019s rain is read on its own grid', r.wet + ' squares of a thin line');
    for (const nm of ['Miami', 'Tampa', 'Orlando', 'Jacksonville', 'Havana', 'Nassau']) assert.ok(r.names.includes(nm), nm + ' is named'); assert.match(r.sub, /from the .* run/); assert.ok(!/hour \d+/.test(r.sub)); assert.match(r.out, /in \d+ h|now/); assert.match(r.key, /pressure, every 2 hPa/); ok('Its towns are named, here and across the water, and its time is counted from now');
    r = await model(true); assert.equal(r.fine, undefined); assert.match(r.sub, /coarse detail/); ok('When the fine files do not come the map says so');

    // one wrong square of the national grid, and a mountain that is not one
    r = await p.evaluate(() => { const X = REGMAP._ext, mk = (id, la, lo, e) => ({ id, lat: la, lon: lo, elev: e }), go = (v, e) => { const P = [mk('A', 26.08, -80.16, e), mk('B', 26, -80.24, 2), mk('C', 26.2, -80.18, 2), mk('D', 25.91, -80.28, 2), mk('E', 26.38, -80.11, 2)], by = { A: { hi: [73], lo: [v] }, B: { hi: [73], lo: [59] }, C: { hi: [73], lo: [59] }, D: { hi: [72], lo: [59] }, E: { hi: [73], lo: [58] } }; X.odd(P, by); return by.A.lo[0]; }; return [go(48, 2), go(55, 2), go(48, 900)]; });
    assert.deepEqual(r, [59, 55, 48]); ok('A square of the forecast grid that fits none of its neighbours is not printed; a colder spot, or a higher one, is', r.join(', '));
    r = await p.evaluate(() => { const X = REGMAP._ext, mk = (la, lo, v, ms) => ({ o: { lat: la, lon: lo }, v, ms }), a = (ms, other) => { const out = [], P = [mk(43.4, -88.7, 0.72, ms), mk(43.2, -88.7, 0, 0), mk(43.1, -89.3, 0, 0), mk(43.4, -88.1, other, 0), mk(43.0, -88.2, 0, 0)]; return [X.lone(P, out).length, out.length]; }; return [a(0, 0), a(0.5, 0), a(0, 0.3), a(null, 0)]; });
    assert.deepEqual(r, [[4, 1], [5, 0], [5, 0], [5, 0]]); ok('Rain at one gauge alone, with none on radar, is the gauge; with radar or a neighbour behind it, it stands');

    // on a coast the frame slides toward the land
    r = await p.evaluate(async () => { await REGMAP.geo(); const f = (la, lo) => { currentLat = la; currentLon = lo; const q = REGMAP._ext.proj(1000, 620), a = q(lo, la); return [Math.round(a[0]), Math.round(a[1]), q.bbox.map(x => +x.toFixed(2))]; }; return { mia: f(25.7743, -80.1937), oco: f(43.1117, -88.4993), den: f(39.74, -104.99) }; });
    assert.ok(r.mia[0] > 620 && r.mia[0] <= 760, 'Miami stands right of centre: ' + r.mia[0]); assert.ok(r.mia[1] > 320); assert.deepEqual(r.den.slice(0, 2), [500, 310], 'Denver stays at the centre'); assert.deepEqual(r.oco.slice(0, 2), [500, 310], 'Oconomowoc keeps its lake'); assert.ok(r.mia[2][0] < -82 && r.mia[2][2] > -80); ok('On a coast the frame slides toward the land', 'Miami at ' + r.mia.slice(0, 2) + ', Oconomowoc at ' + r.oco.slice(0, 2));

    // maps of one place are offered only there
    r = await p.evaluate(() => { const f = (la, lo) => { currentLat = la; currentLon = lo; const h = JSON.stringify(REGMAP.menuRows(false)); return ['soilt', 'roads', 'lakeice', 'temp'].map(k => h.includes('data-layer=\\"' + k + '\\"')); }; return [f(25.77, -80.19), f(43.11, -88.5)]; });
    assert.deepEqual(r, [[false, false, false, true], [true, true, true, true]]); ok('Wisconsin\u2019s soil and roads and the Great Lakes\u2019 ice are listed where they can be seen');
    assert.deepEqual(errors, []); console.log('  ' + n + ' checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.log('  FAIL  ' + String(e && e.message || e).slice(0, 900)); process.exit(1); });
