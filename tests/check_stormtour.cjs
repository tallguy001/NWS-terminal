'use strict';
/* A large storm, followed (v3.232.0): the Storm Zone's page and Terminal TV's National channel, on a made-up storm over the real map of the West.
   What it holds to, and why:
   - a city is under the alerts of the zone it stands in. On 29 December 2026 Fresno and Bakersfield, dry and in the 50s, were listed under the Blizzard
     Warning of the mountains in the far end of their counties, on TV and on the page; with no zone shapes to go by, everything still works by county;
   - the storm comes apart into parts people know, and its places are spread over them, none on top of another, the towns under its worst alerts among them;
   - a place's hours: amounts filed in blocks, when it starts, is worst and ends, a short break bridged, and what is said of it;
   - the forecast map paints snow as snow and rain as rain, where they are;
   - the round: a large storm's screens, three places a round and other places the next, a smaller storm's as they were with one place more;
   - every new screen at six sizes, nothing cut off; and the page: the board, the map that plays, the close-up, the cameras' dots off to begin with.
     node tests/check_stormtour.cjs <base url> */
const assert = require('node:assert/strict'), { launch } = require('./lib.cjs'), { setupTV } = require('./check_tv.cjs');
const results = [], step = async (n, f) => { try { const x = await f(); results.push(true); console.log('  ok    ' + n + (x ? '  (' + x + ')' : '')); } catch (e) { results.push(false); console.log('  FAIL  ' + n + ': ' + String(e && e.message || e).slice(0, 900)); } };
const H = 36e5, iso = (t) => new Date(t).toISOString().replace(/\.\d+Z/, '+00:00'), hour = Math.floor(Date.now() / H) * H;

/* the forecast at a place, by its longitude: the storm comes from the west, six hours later for every four degrees; snow above 38.5 N away from the coast */
function grid(la, lo) {
  const at = hour + Math.max(0, Math.round((lo + 122.6) * 1.5)) * H, cold = lo > -120.5 && la > 38.5 || la > 42, b = (i) => iso(at + i * 6 * H) + '/PT6H', dry = Math.round((at - hour) / H), P = [];
  if (dry > 0) P.push({ validTime: iso(hour) + '/PT' + dry + 'H', value: 5 }); P.push({ validTime: iso(at) + '/PT18H', value: 90 }, { validTime: iso(at + 18 * H) + '/PT72H', value: 10 });
  return { updateTime: iso(hour), quantitativePrecipitation: { uom: 'wmoUnit:mm', values: [5.08, 25.4, 5.08].map((v, i) => ({ validTime: b(i), value: v })) }, snowfallAmount: { uom: 'wmoUnit:mm', values: cold ? [50.8, 254, 50.8].map((v, i) => ({ validTime: b(i), value: v })) : [] },
    iceAccumulation: { uom: 'wmoUnit:mm', values: [] }, probabilityOfPrecipitation: { uom: 'wmoUnit:percent', values: P }, windGust: { uom: 'wmoUnit:km_h-1', values: [{ validTime: iso(hour) + '/PT60H', value: 48 }, { validTime: iso(at + 6 * H) + '/PT6H', value: 88 }] }, temperature: { uom: 'wmoUnit:degC', values: [{ validTime: iso(hour) + '/PT96H', value: cold ? -3 : 10 }] } };
}
async function routes(p) {
  await p.route('**/*', async (r) => {
    const u = decodeURIComponent(r.request().url()), j = (x) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(x) }); let m;
    if ((m = /points\/([\d.-]+),([\d.-]+)/.exec(u)) && !/gridpoints/.test(u)) return j({ properties: { forecast: 'https://api.weather.gov/gridpoints/T/' + m[1] + ',' + m[2] + '/forecast', forecastGridData: 'https://api.weather.gov/gridpoints/T/' + m[1] + ',' + m[2], timeZone: 'America/Los_Angeles' } });
    if (/gridpoints\/T\/.*\/forecast/.test(u)) return j({ properties: { updateTime: iso(hour), periods: [{ name: 'Tonight', temperature: 30, shortForecast: 'Snow', windSpeed: '10 mph', windDirection: 'W' }] } });
    if ((m = /gridpoints\/T\/([\d.-]+),([\d.-]+)/.exec(u))) return j({ properties: grid(+m[1], +m[2]) });
    if (/lsr\.geojson/.test(u)) return j({ features: [[38.95, -120.02, 'SNOW', '14.0', 'INCH', 'South Lake Tahoe', 'CA'], [39.5, -119.8, 'NON-TSTM WND GST', '61', 'MPH', 'Reno', 'NV'], [43.6, -116.2, 'SNOW', '3.0', 'INCH', 'Boise', 'ID']].map((x) => ({ properties: { lat: x[0], lon: x[1], typetext: x[2], magnitude: x[3], magf: +x[3], unit: x[4], city: x[5], st: x[6], county: 'X', valid: new Date(Date.now() - 2 * H).toISOString() } })) });
    if (/data\/metar|\/metar\?/.test(u)) return j([['KTVL', 38.9, -120, -2, '-SN'], ['KRNO', 39.5, -119.8, 3, '-RA'], ['KFAT', 36.78, -119.72, 13, ''], ['KBOI', 43.56, -116.22, 0, '']].map((x) => ({ icaoId: x[0], lat: x[1], lon: x[2], temp: x[3], wxString: x[4], cover: 'OVC', wspd: 12, wgst: 28, wdir: 240, slp: 1005, altim: 1005, name: x[0] + ', CA', obsTime: Math.floor(Date.now() / 1000) - 900 })));
    if (new URL(r.request().url()).origin === base && !/\/(p|api|gs)\//.test(new URL(u.split('?')[0]).pathname)) return r.continue(); return r.abort();
  });
}
/* the alerts: the mountains' by zone, as the offices at Hanford, Reno and Sacramento wrote them; the Valley's by zone; Idaho, Oregon, Nevada and Utah by county */
function alerts() {
  const now = Date.now(), H = 36e5, F = (id, ev, ugc, same, on, end) => ({ id, type: 'Feature', geometry: null, properties: { id, event: ev, headline: ev, severity: 'Severe', senderName: 'NWS Test', onset: new Date(now + on * H).toISOString(), effective: new Date(now - H).toISOString(), sent: new Date(now - H).toISOString(), ends: new Date(now + end * H).toISOString(), expires: new Date(now + end * H).toISOString(), parameters: { AWIPSidentifier: ['WSWTST'] }, geocode: { UGC: ugc, SAME: same.map((f) => '0' + f) } } });
  const z = (n) => 'CAZ' + n, cty = (geo, st, ab, n) => geo.counties.filter((c) => c.id.slice(0, 2) === st).slice(0, n).map((c) => c.id);
  window.madeUp = async (which) => {
    const geo = await REGMAP.geo(), by = (st, ab, n) => { const L = cty(geo, st, ab, n); return [L.map((f) => ab + 'C' + f.slice(2)), L]; }, id = by('16', 'ID', 99), ore = by('41', 'OR', 99), nv = by('32', 'NV', 99), ut = by('49', 'UT', 99);
    const all = [F('bz1', 'Blizzard Warning', [323, 326, 327, 328, 329, 330, 331].map(z), ['06019', '06029', '06107', '06039', '06043'], -2, 40), F('bz2', 'Blizzard Warning', ['CAZ072', 'NVZ002', 'CAZ073'], ['06017', '06061', '06057', '06003', '06051', '32031', '32510', '32005'], -2, 40), F('ws1', 'Winter Storm Warning', ['NVZ003', 'CAZ070', 'CAZ071'], ['32031', '32029', '32510', '32019', '06091', '06063', '06035'], -2, 40),
      F('ff1', 'Flood Watch', [300, 301, 302, 303, 304, 305, 306, 307, 308, 309, 310, 311, 312, 313, 314, 315, 316, 317, 318, 319, 320].map(z), ['06019', '06029', '06107', '06031', '06039', '06047'], 6, 60), F('hw1', 'High Wind Warning', ['CAZ006', 'CAZ505', 'CAZ506', 'CAZ508', 'CAZ509', 'CAZ510', 'CAZ513'], ['06075', '06097', '06041', '06055', '06001', '06081', '06085'], -2, 12),
      F('id', 'Winter Storm Warning', id[0], id[1], 4, 60), F('or', 'Winter Weather Advisory', ore[0], ore[1], 0, 40), F('nv', 'Wind Advisory', nv[0], nv[1], 0, 30), F('ut', 'Winter Storm Watch', ut[0], ut[1], 12, 70)];
    const small = [F('s1', 'Winter Storm Warning', ['NYC029', 'NYC063', 'NYC013', 'NYC009', 'NYC037', 'NYC121', 'NYC073', 'NYC055'], ['36029', '36063', '36013', '36009', '36037', '36121', '36073', '36055'], -2, 20)];
    const list = which === 'small' ? small : all; ALDESK.all = async () => list; ALDESK.rev = () => which || 'all'; STORMZ._S.at = {}; STORMZ._S.d = {}; const L = await STORMZ.tv.storms(true); return L.map((s) => ({ key: s.key, n: s.counties.length, large: STORMZ.tv.large(s) }));
  };
  /* the forecast maps: six hours a frame, snow east of 120 W and rain west of it, on a front that moves east; the country's map; no radar */
  GRIBF.ndfd = async (el, days, want, q) => { const g = q.grid; return { v: want.map((w, i) => { const v = new Float32Array(g.nx * g.ny); for (let y = 0; y < g.ny; y++) for (let x = 0; x < g.nx; x++) { const lo = g.lon0 + x * g.step, mid = -122 + 2 * i, on = Math.abs(lo - mid) < 3; v[y * g.nx + x] = on ? (el === 'snow' ? (lo > -120 ? 0.08 : 0) : 8) : 0; } return v; }), has: want }; };
  NATRAD.times = async () => { throw new Error('made up: no radar'); }; if (typeof MRTRK !== 'undefined') MRTRK.flagIn = MRTRK.flag = async () => { throw new Error('made up'); };
  const base1 = USNOW.base; USNOW.mini = async () => { const B = await base1(); return { W: 1000, H: 640, V: B.V, landD: B.landD, sfc: null, radar: null, obs: [] }; };
}
const base = (process.argv[2] || '').replace(/\/$/, '');
(async () => {
  if (!base) { console.log('usage: node tests/check_stormtour.cjs <base url>'); process.exit(2); }
  const browser = await launch(false), errors = [], open = async (w, h, tv, blind) => { const p = await (await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block' })).newPage(); p.on('pageerror', (e) => errors.push(e.message)); await routes(p); if (blind) await p.route('**/geo/zones/**', (r) => r.abort()); await p.goto(base + (tv ? '/' : '/#map'), { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => typeof ZONEMAP !== 'undefined' && typeof STORMZ !== 'undefined'); await p.evaluate(alerts); return p; };
  let p = await open(1376, 1000);

  await step('with no zone shapes a city still has its county’s alerts, and nothing fails', async () => {
const q = await open(1376, 1000, false, true), r = await q.evaluate(async () => { const L = await madeUp(), s = STORMZ._S.storms[0], ok = await STORMZ.tv.zones(s), M = await STORMZ.tv.metros(s); return { ok, n: M.length, L }; }); await q.close();
    assert.equal(r.ok, false); assert.ok(r.n >= 5); assert.equal(r.L[0].large, true);
  });
  const S1 = await p.evaluate(async () => { const L = await madeUp(), s = STORMZ._S.storms[0], T = STORMZ.tv; await T.zone(s, 5); const M = await T.metros(s); return { key: s.key, L, parts: T.regions(s).map((x) => [x.name, x.counties.length, x.key]), n: s.counties.length,
    M: M.map((x) => ({ name: x.m.name, st: x.m.st, part: x.m.part, la: x.m.la, lo: x.m.lo, heart: !!x.m.heart, ev: x.alert.ev, on: x.sum && x.sum.on, peak: x.sum && x.sum.peak, off: x.sum && x.sum.off, snow: x.sum && x.sum.snow, water: x.sum && x.sum.water, gust: x.sum && x.sum.gust, kind: x.sum && x.sum.kind, ob: x.ob && x.ob.tf, rep: x.rep && x.rep.mag })),
    cities: s && STORMZ._S.z[s.key].cities.map((c) => [c.name, c.al[0].ev]) }; });
  const at = (n) => S1.M.find((x) => x.name === n);
  await step('Fresno and Bakersfield are under the Valley’s Flood Watch, not the mountains’ Blizzard Warning; South Lake Tahoe is under it', async () => {
    const c = Object.fromEntries(S1.cities); ['Fresno', 'Bakersfield'].forEach((n) => assert.equal(c[n], 'Flood Watch', n + ' in the page’s list: ' + c[n])); S1.M.filter((x) => x.part === 'Central Valley').forEach((x) => assert.notEqual(x.ev, 'Blizzard Warning', x.name)); assert.equal(at('South Lake Tahoe').ev, 'Blizzard Warning');
    const g = await p.evaluate(() => { const s = STORMZ._S.storms[0], G = STORMZ.tv.ground(s.alerts, (lo, la) => [lo * 100, -la * 100]), P = new Path2D(G['Blizzard Warning'].d), c = document.createElement('canvas').getContext('2d'), a = (lo, la) => c.isPointInPath(P, lo * 100, -la * 100, 'evenodd'); return { fresno: a(-119.77, 36.75), tahoe: a(-119.99, 38.94), zones: G['Blizzard Warning'].n, edge: G['Blizzard Warning'].edge.length > 100 }; });
    assert.deepEqual(g, { fresno: false, tahoe: true, zones: 10, edge: true });
  });
  await step('the parts hold every county once, and the places are spread over them', async () => {
    assert.ok(S1.parts.length >= 4 && S1.parts.length <= 7, String(S1.parts)); assert.equal(S1.parts.reduce((a, x) => a + x[1], 0), S1.n); ['Central Valley', 'Sierra Nevada', 'Northern California'].forEach((n) => assert.ok(S1.parts.some((x) => x[0] === n), n + ' in ' + S1.parts));
    assert.ok(S1.M.length >= 8 && S1.M.length <= 20, S1.M.length + ' places'); assert.ok(new Set(S1.M.map((x) => x.part)).size >= 4); assert.ok(S1.M.some((x) => x.heart));
    S1.M.forEach((a, i) => S1.M.slice(i + 1).forEach((b) => { const d = Math.hypot((a.lo - b.lo) * 69.17 * Math.cos(a.la * Math.PI / 180), (a.la - b.la) * 69); assert.ok(d >= 19, a.name + ' and ' + b.name + ' are ' + d.toFixed(0) + ' miles apart'); })); return S1.M.map((x) => x.name).join(', ');
  });
  await step('a place’s three days: when it starts, is worst and ends, and how much', async () => {
    const t = at('South Lake Tahoe'), t0 = hour + Math.round((t.lo + 122.6) * 1.5) * H; assert.equal(t.on, t0); assert.equal(t.off, t0 + 18 * H); assert.ok(t.peak >= t0 + 6 * H && t.peak < t0 + 12 * H); assert.equal(t.kind, 'snow'); assert.ok(Math.abs(t.snow - 14) < 0.05, 'snow ' + t.snow); assert.ok(Math.abs(t.water - 1.4) < 0.01); assert.ok(Math.abs(t.gust - 54.7) < 0.5); assert.equal(t.ob, 28); assert.equal(t.rep, 14);
    const f = S1.M.find((x) => x.part === 'Central Valley'); assert.equal(f.kind, 'rain'); assert.equal(f.snow, 0);
  });
  await step('the forecast map: rain where rain falls, snow where snow falls, nothing where nothing does', async () => {
    const r = await p.evaluate(async () => { const s = STORMZ._S.storms[0], A = await STORMZ.tv.ahead(s), c = document.createElement('canvas'); c.width = 300; c.height = 200; const inv = (x, y) => [-126 + x * 0.05, 46 - y * 0.05]; STORMZ.tv.aheadPaint(c, A, 1, inv); const x = c.getContext('2d'), at = (lo, la) => [...x.getImageData(Math.round((lo + 126) / 0.05), Math.round((46 - la) / 0.05), 1, 1).data]; const a = [at(-122, 40), at(-118.5, 40), at(-113, 40)]; STORMZ.tv.aheadPaint(c, A, 5, inv); return { n: A.frames.length, a, later: [at(-122, 40), at(-113, 40)] }; });
    assert.equal(r.n, 12); assert.ok(r.a[0][3] > 100 && r.a[0][1] > r.a[0][2], 'rain ' + r.a[0]); assert.ok(r.a[1][3] > 100 && r.a[1][2] > r.a[1][0], 'snow ' + r.a[1]); assert.equal(r.a[2][3], 0); assert.equal(r.later[0][3], 0); assert.ok(r.later[1][3] > 100);
  });

  /* the page */
  await step('the page: a board of its places by part, the map that plays, a close-up, the cameras’ dots off to begin with', async () => {
    await p.evaluate(() => { document.querySelectorAll('.hidden'); STORMZ.open(STORMZ._S.storms[0].key); }); await p.waitForSelector('#foList [data-spot]', { timeout: 20000 }); await p.waitForSelector('#foMap canvas', { timeout: 20000 }); await p.waitForTimeout(1500);
    const v = await p.evaluate(() => ({ rows: [...document.querySelectorAll('#foList [data-spot] .fo-city b')].map((e) => e.textContent), parts: [...document.querySelectorAll('.fo-part')].map((e) => e.textContent), cams: document.querySelector('[data-lay="cams"]').getAttribute('aria-pressed'), clock: document.getElementById('foClock').textContent }));
    assert.equal(v.rows.length, S1.M.length); assert.ok(v.parts.length >= 4); assert.ok(!v.parts.some((x) => /Central Valley.*Blizzard/.test(x)), String(v.parts)); assert.equal(v.cams, 'false');
    await p.evaluate(() => { const r = document.getElementById('foRange'); r.value = 4; r.dispatchEvent(new Event('input', { bubbles: true })); }); assert.notEqual(await p.evaluate(() => document.getElementById('foClock').textContent), v.clock);
    await p.click('#foPlay'); const c1 = await p.textContent('#foClock'); await p.waitForTimeout(1500); assert.notEqual(await p.textContent('#foClock'), c1); await p.click('#foPlay'); assert.equal(await p.textContent('#foPlay'), 'Play');
    await p.click('#foList [data-spot^="reno"]'); await p.waitForSelector('.fo-stage .pl-low path', { timeout: 15000, state: 'attached' }); assert.match(await p.textContent('.fo-side'), /Reno, NV.*Winter Storm Warning.*61 mph/s); await p.click('.fo-side [data-spot=""]'); assert.equal(await p.evaluate(() => document.getElementById('foSpot').hidden), true);
    await p.click('[data-lay="cams"]'); assert.equal(await p.getAttribute('[data-lay="cams"]', 'aria-pressed'), 'true'); await p.click('[data-lay="cams"]');
  });
  await step('the page on a phone: the board and the map inside the screen', async () => { await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(600); const w = await p.evaluate(() => { const o = []; document.querySelectorAll('#szFolP, #szFolP *').forEach((e) => { if (!e.closest('svg') && e.getBoundingClientRect().right > innerWidth + 1) o.push(e.className || e.tagName); }); return o; }); assert.deepEqual(w, []); });
  await p.close();

  /* TV */
  const SIZES = [[1920, 1080], [1376, 1000], [1194, 834], [1024, 768], [834, 1194], [390, 844]]; let first = true;
  for (const [w, h] of SIZES) {
    p = await open(w, h, true); await p.evaluate(() => { window.net0 = netFetch; }); await p.evaluate(setupTV); await p.evaluate(async () => { const was = window.netFetch; window.netFetch = (u, o) => (/api\.weather\.gov|\/nws\/|lsr\.geojson|metar/.test(decodeURIComponent(String(u))) ? net0(u, o) : was(u, o)); TVM._CFG.mode = 'national'; TVM._CFG.fast = true; await madeUp(); const N = TVM._nat._N; N.storms = STORMZ._S.storms.slice(); N.at = Date.now(); N.segs = {}; N.warm = {}; N.cam[N.storms[0].key] = { at: Date.now() + 9e6, n: 1, p: Promise.resolve([{ c: { src: 'x', id: 'x1', title: 'US 50', town: 'Meyers', lat: 38.85, lon: -120.01, live: true }, s: 5, ev: 'Blizzard Warning', ob: null }]) }; N.home = N.storms[0].key; });
    if (first) { first = false;
      await step('the round for a large storm, and the next round’s other places; a smaller storm keeps its screens and gains one place', async () => {
        const r = await p.evaluate(async () => { const N = TVM._nat, s = N._N.storms[0], a = N._round(s, 0, 0, 0), b = N._round(s, 0, 1, 1), T = await N._tour(s.key), ids = (L) => L.filter((x) => /^spot-/.test(x)).map((x) => T[+x.split('!')[1] % T.length].m.name), out = { a: a.map((x) => x.replace('-' + s.key, '')), one: ids(a), two: ids(b), say: T.map((x) => x.m.name + ': ' + N._story(x)), parts: T.slice(0, 3).map((x) => x.m.part) };
          await madeUp('small'); const q = STORMZ._S.storms[0]; out.small = N._round(q, 0, 0, 0).map((x) => x.replace('-' + q.key, '')); return out; });
        assert.deepEqual(r.a, ['map', 'next', 'when', 'part!0', 'spot!0', 'spotcam!0', 'spot!1', 'spotcam!1', 'part!2', 'spot!2', 'spotcam!2', 'reports', 'cam']); assert.equal(new Set(r.one.concat(r.two)).size, 6, r.one + ' then ' + r.two); assert.equal(new Set(r.parts).size, 3); assert.deepEqual(r.small, ['map', 'cities', 'spot!0', 'reports', 'cam']);
        r.say.forEach((x) => { assert.ok(!/undefined|NaN|null/.test(x), x); assert.match(x, /: (Snow|Rain|Light|Ice|Heavy|Gusts|Little)/); }); return r.one.join(', ') + '; then ' + r.two.join(', ');
      });
      await p.evaluate(async () => { await madeUp(); const N = TVM._nat._N; N.storms = STORMZ._S.storms.slice(); N.tour = {}; N.at = Date.now(); });
      await step('a place in words: now, turning, by turns, and past', async () => {
        const r = await p.evaluate(() => { const H = 36e5, t0 = Math.floor(Date.now() / H) * H, mk = (s) => s.split('').map((c, i) => ({ t: t0 + i * H, k: { s: 'snow', r: 'rain', '.': '' }[c] })), on = (h) => { const L = h.filter((x) => x.k); return { on: L.length ? L[0].t : null, off: L.length ? L[L.length - 1].t + H : null, peak: null, gust: 20 }; }, x = (s, ob) => { const h = mk(s); return { H: h, sum: on(h), falling: !!ob, ob: ob ? { wx: ob } : null }; }; const f = (s, ob) => TVM._nat._story(x(s, ob), true); return [f('rrrrrr......'), f('....rrrrssssss'), f('rrrrssssrrrrssss'), f('ssssssss', 'RA'), f('............')]; });
        assert.match(r[0], /^Rain now, lasting until /); assert.match(r[1], /^Rain from .*, then snow from /); assert.match(r[2], /^Rain now, then rain and snow by turns until /); assert.match(r[3], /^Rain now, then snow until /); assert.equal(r[4], 'Little more in the forecast'); return r[1];
      });
    }
    if (w === 1920) await step('just after midnight, tomorrow’s small hours are given their day, not called tonight', async () => {
      const r = await p.evaluate(async () => { const real = Date.now, t = new Date(); t.setUTCHours(6, 7, 0, 0); const at = t.getTime(); Date.now = () => at; const H = [], t0 = at - 7 * 6e4; for (let i = 0; i < 40; i++) H.push({ t: t0 + i * 36e5, k: i >= 23 && i < 31 ? 'snow' : '' }); const x = { H, sum: { on: t0 + 23 * 36e5, off: t0 + 31 * 36e5, peak: t0 + 25 * 36e5, gust: 10 } }, s = TVM._nat._story(x); Date.now = real; return s; });
      assert.ok(!/1 AM tonight/.test(r), r); assert.match(r, /heaviest around 1 AM (Sun|Mon|Tues|Wednes|Thurs|Fri|Satur)day/); return r;
    });
    await step('the screens at ' + w + ' x ' + h + ': whole, and nothing cut off', async () => {
      const key = await p.evaluate(() => TVM._nat._N.storms[0].key), said = [];
      for (const [id, sel] of [['next', '.nx-cv'], ['when', '.sw-row .st-strip'], ['part!0', '.nat-stage svg'], ['spot!0', '.so-stage .regmap-svg'], ['spot!1', '.so-stage .regmap-svg']]) {
        const full = 'nat-' + id.replace(/(!|$)/, '-' + key + '$1'); await p.evaluate(async (i) => { TVM._S.paused = false; TVM._CFG.seg = i; await TVM._nat.seg(i).prep(); TVM.go(0); }, full); await p.waitForSelector('#tvEl .tv-stage ' + sel, { timeout: 15000, state: 'attached' }).catch(() => { throw new Error(id + ' did not draw'); }); await p.waitForTimeout(700);
        const v = await p.evaluate(() => { const q = (s) => document.querySelector('#tvEl ' + s), st = q('.tv-stage'), r = q('.tv-rail'), R = st.getBoundingClientRect(), out = []; document.querySelectorAll('#tvEl .sw-row, #tvEl .sw-key, #tvEl .so-foot, #tvEl .so-strip, #tvEl .so-stage').forEach((e) => { const b = e.getBoundingClientRect(); if (b.bottom > R.bottom + 2 || b.top < R.top - 2 || b.right > R.right + 2) out.push(e.className + ' ' + Math.round(b.top - R.top) + '..' + Math.round(b.bottom - R.bottom)); }); const seen = getComputedStyle(r).display !== 'none' && r.children.length ? r.scrollHeight - r.clientHeight : 0; return { h: q('.tv-h').textContent, lead: q('.tv-lead').textContent, out, rail: seen, stage: [st.scrollHeight - st.clientHeight, st.scrollWidth - st.clientWidth], bad: /undefined|NaN|\bnull\b/.test(q('.tv-main').textContent + q('.tv-lead').textContent) }; });
        assert.deepEqual(v.out, [], id + ' reaches past the stage'); assert.ok(v.rail <= 2, id + ': the rail runs over by ' + v.rail); assert.ok(v.stage[0] <= 2 && v.stage[1] <= 2, id + ': the stage runs over by ' + v.stage); assert.equal(v.bad, false, id + ' says something it should not'); assert.ok(v.h.length > 3 && v.lead.length > 8, id + ': ' + v.h + ' / ' + v.lead); said.push(v.h);
      } return said.join(' | ');
    });
    await p.close();
  }
  await step('no script errors', async () => assert.deepEqual(errors, []));
  await browser.close(); const bad = results.filter((x) => !x).length; console.log(bad ? bad + ' of ' + results.length + ' failed' : results.length + ' of ' + results.length + ' passed'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
