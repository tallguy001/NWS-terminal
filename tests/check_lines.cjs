'use strict';
/* The coast, the counties and the lakes of the maps close up (v3.230.0). Until then only the station maps had the Census Bureau's 1:500,000 lines; the radar, the storm and state maps,
   the warning pictures and the severe portal drew Cape Cod in a few dozen straight lines, and lakes the size of a county as blobs or not at all. And the county file v3.228.0 brought
   was the one of 2023, with Connecticut's planning regions in place of its counties, by which the Weather Service still warns.
   Held here:
     - every county the Weather Service warns by has a shape, and Connecticut's eight are among the detailed ones;
     - a map's path at Cape Cod, and a warning's picture there, have the detailed coast, many times the points of the coarse file;
     - Storm view has its outline and towns up before those files come, and the detailed coast once they do;
     - the lakes of a state's file come out in the right place (Lake Winnebago), and none is drawn twice;
     - with the files refused both still draw, from the coarse file;
     - the start page, a map of the country, asks for none of them.
   Reads only the site's own files; every other host is refused.
     node tests/check_lines.cjs <base url> */
const assert = require('node:assert/strict'), { launch } = require('./lib.cjs'), BASE = process.argv[2] || 'http://127.0.0.1:8000';
let bad = 0; const step = async (t, f) => { try { const x = await f(); console.log('  ok    ' + t + (x ? '  (' + x + ')' : '')); } catch (e) { bad++; console.log('  FAIL  ' + t + '\n        ' + String(e && e.message || e).split('\n').slice(0, 4).join(' ')); } };
const SENT = new Date(Math.floor(Date.now() / 6e4) * 6e4), NOW = SENT.toISOString().slice(0, 19) + '-00:00';   // a storm of this minute: Storm view carries an old one on along its path
const WARN = { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[-70.6, 41.6], [-70.1, 41.6], [-70.1, 41.8], [-70.6, 41.8], [-70.6, 41.6]]] }, properties: { id: 't', event: 'Severe Thunderstorm Warning', messageType: 'Alert', sent: NOW, ends: '2099-12-04T16:45:00-05:00', expires: '2099-12-04T16:45:00-05:00', senderName: 'NWS Boston/Norton MA', areaDesc: 'Barnstable, MA', description: 'x', parameters: { VTEC: ['/O.NEW.KBOX.SV.W.0057.000000T0000Z-261204T2145Z/'], eventMotionDescription: [NOW + '...storm...230DEG...16KT...41.7,-70.3'] } } };
const LA = 41.75, LO = -70.35, BOX = [-71.2, 41.2, -69.6, 42.3];
async function page(b, refuse) {
  const c = await b.newContext({ viewport: { width: 1366, height: 1024 } }), asked = [];
  await c.route('**/*', (r) => { const u = r.request().url(); if (!u.startsWith(BASE)) return r.abort(); const m = /\/geo\/(shapes|lakes)\/([^?]+)/.exec(u); if (m) { asked.push(m[1] + '/' + m[2]); if (refuse) return r.abort(); } return r.continue(); });
  const p = await c.newPage(); await p.goto(BASE + '/', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => typeof REGMAP !== 'undefined' && typeof WARNG !== 'undefined' && typeof STORMV !== 'undefined'); return { p, asked, close: () => c.close() };
}
/* how many points of the coast each map has, in the page */
const maps = (p) => p.evaluate(async ([LA, LO, BOX, WARN]) => {
  const pts = (d) => (d.match(/[ML]/g) || []).length, out = {}, geo = await REGMAP.geo(); await BASEMAP.load();
  await REGMAP.shapes(BOX);
  const near = (s) => s.b[2] > BOX[0] && s.b[0] < BOX[2] && s.b[3] > BOX[1] && s.b[1] < BOX[3], k = 900 / (BOX[2] - BOX[0]), proj = (lo, la) => [(lo - BOX[0]) * k, (BOX[3] - la) * k * 1.34];
  const coarse = OLMAP.path(geo, geo.states, proj, near); near.fine = true; out.coarse = pts(coarse); out.fine = pts(OLMAP.path(geo, geo.states, proj, near));
  const f = WARN;
  const w = WARNG._parse([f])[0], cv = document.createElement('canvas'); cv.width = 1280; cv.height = 960; const X = cv.getContext('2d'); let n = 0; const lt = X.lineTo.bind(X); X.lineTo = (a, b2) => { n++; lt(a, b2); };
  WARNG._draw(cv, w, await WARNG._base(), null); out.warning = n;
  return out;
}, [LA, LO, BOX, WARN]);
(async () => {
  const b = await launch(true);
  let t = await page(b, false), full, thin;
  await step('Every county the Weather Service warns by has a shape, Connecticut’s eight in detail', async () => {
    const r = await t.p.evaluate(async () => { const geo = await REGMAP.geo(); await REGMAP.shapes([-73.8, 40.9, -71.7, 42.1]); const ct = geo.counties.filter((c) => c.id.slice(0, 2) === '09'); return { ct: ct.map((c) => c.id), rough: ct.filter((c) => REGMAP.finer(c) === c).map((c) => c.id), name: REGMAP.finer(ct[0]).name }; });
    assert.deepEqual(r.ct.slice().sort(), ['09001', '09003', '09005', '09007', '09009', '09011', '09013', '09015']); assert.deepEqual(r.rough, []);
    const all = await t.p.evaluate(async () => { const geo = await REGMAP.geo(), have = {}, ix = await (await fetch('/geo/shapes/index.json')).json(); for (const s of Object.keys(ix)) { const j = await (await fetch('/geo/shapes/' + s + '.json')).json(); j.objects.counties.geometries.forEach((g) => { have[g.id] = 1; }); } return { n: geo.counties.length, not: geo.counties.filter((c) => ix[c.id.slice(0, 2)] && !have[c.id]).map((c) => c.id) }; });
    assert.ok(all.not.length <= 1, 'in the coarse file and not the detailed: ' + all.not.slice(0, 12)); return all.n + ' counties; from the coarse file only: ' + (all.not.join(', ') || 'none');
  });
  await step('The coast at Cape Cod has the detail, in a map’s path and in a warning’s picture', async () => { full = await maps(t.p); assert.ok(full.fine > full.coarse * 4, JSON.stringify(full)); return full.coarse + ' points before, ' + full.fine + ' now'; });
  await step('The start page’s map of the country asks for none of them', async () => {
    const u = await page(b, false); await u.p.waitForTimeout(6000); const nat = u.asked.filter((x) => !/index/.test(x)); await u.close(); assert.deepEqual(nat, [], 'the start page asked for ' + nat.slice(0, 4)); });
  await step('Lakes: where they are, once each', async () => {
    const r = await t.p.evaluate(async () => { await REGMAP.shapes([-89.2, 43.6, -88, 44.4]); const k = 400, proj = (lo, la) => [(lo + 89) * k, (44.4 - la) * k * 1.38], m = BASEMAP.build(proj, 400, 400), S = 'http://www.w3.org/2000/svg', s = document.createElementNS(S, 'svg'); document.body.appendChild(s);
      s.innerHTML = '<rect width="400" height="400"/>' + BASEMAP.under(m) + BASEMAP.top(m); const q = proj(-88.42, 44.02), dry = proj(-88.75, 43.95); const at = (x) => [...s.querySelectorAll('path')].filter((e) => { try { return e.getAttribute('d') && getComputedStyle(e).fill !== 'none' && e.isPointInFill(new DOMPoint(x[0], x[1])); } catch (_) { return false; } }).length;
      return { lake: at(q), dry: at(dry) }; }); assert.equal(r.lake, r.dry + 1, JSON.stringify(r)); return 'Lake Winnebago'; });
  await step('Storm view shows the warning at once and the detailed coast when its files come', async () => {
    const c = await b.newContext({ viewport: { width: 1366, height: 1024 } }); let go; const held = new Promise((r) => { go = r; });
    await c.route('**/*', async (r) => { const u = r.request().url(); if (!u.startsWith(BASE)) return r.abort(); if (/\/geo\/(shapes|lakes)\/\d/.test(u)) await held; return r.continue(); });
    const p = await c.newPage(); await p.goto(BASE + '/', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => typeof SEVL !== 'undefined' && typeof STORMV !== 'undefined');
    const size = () => p.evaluate(() => { const o = document.querySelector('#stormView .stv-under'), v = document.querySelectorAll('#stormView .stv-over svg').length; return { over: v, pts: o ? (o.innerHTML.match(/[ML]/g) || []).length : 0 }; });
    await p.evaluate(async (f) => { const w = WARNG._parse([f])[0]; await REGMAP.geo(); SEVL._S.d.warn = [w]; STORMV.open(w.key); }, WARN); await p.waitForFunction(() => document.querySelectorAll('#stormView .stv-over svg').length > 0, null, { timeout: 6000 });
    const a = await size(); go(); await p.waitForFunction((n) => (document.querySelector('#stormView .stv-under').innerHTML.match(/[ML]/g) || []).length > n + 800, a.pts, { timeout: 8000 }).catch(async () => { throw new Error('before ' + JSON.stringify(a) + ', after ' + JSON.stringify(await size())); }); const z = await size(); await c.close(); return a.pts + ' points, then ' + z.pts; });
  await t.close();
  await step('With the files refused the maps still draw, from the coarse file', async () => { t = await page(b, true); thin = await maps(t.p); await t.close(); assert.equal(thin.fine, thin.coarse); assert.equal(thin.coarse, full.coarse); assert.ok(thin.warning > 50 && full.warning > thin.warning * 3, 'warning picture: ' + thin.warning + ' coarse, ' + full.warning + ' detailed'); return 'a warning’s picture: ' + thin.warning + ' points, ' + full.warning + ' with them'; });
  await b.close(); console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('  FAIL  ' + (e && e.message || e)); process.exit(1); });
