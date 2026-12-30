'use strict';
/* The maps of v3.235.0, on made-up answers: rain or snow by radar, air quality, wildfires, buoys (REGMAP), the river flood outlook, the week-ahead hazards, drought (OLMAP),
   and the northern lights card on Sun and moon. No network: what is checked is what each makes of its source's answer, that a source with nothing to show says so, that
   one that fails is not shown as "nothing here", and that each is in the map finder. The Worker's proxy opens the buoy files and nothing else of that site.
   node tests/check_newmaps.cjs <base url> [site folder] */
const assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), { launch } = require('./lib.cjs');
const root = path.resolve(process.env.NWST_SITE || path.join(__dirname, '..'));
let n = 0; const ok = (name, note) => { n++; console.log('  PASS  ' + name + (note ? '  ' + note : '')); };
(async () => {
  const base = process.argv[2], w = fs.readFileSync(path.join(root, '_worker.js'), 'utf8');
  assert.match(w, /^\s*ndbc: 'https:\/\/www\.ndbc\.noaa\.gov'/m); assert.match(w, /kind === 'ndbc' && rest !== 'data\/latest_obs\/latest_obs\.txt' && rest !== 'activestations\.xml'/); ok('The proxy opens two files of the buoy center, no more');
  const browser = await launch(false);
  try {
    const p = await browser.newPage({ viewport: { width: 1180, height: 900 }, serviceWorkers: 'block' }), errors = []; p.on('pageerror', e => errors.push(e.message));
    await p.route('**/*', r => { const u = new URL(r.request().url()); return u.origin === new URL(base).origin && !/^\/(p|api)\//.test(u.pathname) ? r.continue() : r.abort(); });
    await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => typeof REGMAP !== 'undefined' && REGMAP._ext && typeof AURORA !== 'undefined' && typeof OLMAP !== 'undefined');
    await p.evaluate(() => { locTimezone = 'America/Chicago'; currentLat = 43.1117; currentLon = -88.4993; });

    let r = await p.evaluate(() => { const X = REGMAP._ext, L = X.layers(), P = OLMAP._products, ids = k => P[k].map(g => g[1].map(x => x.id)); return { reg: ['wradar', 'aqmap', 'fires', 'buoys'].map(k => !!L[k] && /^ext:/.test(L[k].needs)), wpc: ids('wpc').map(x => x[0]), cpc: ids('cpc'), find: MAPFIND._extras().map(e => 'data-go="' + e.go + '"').join() }; });
    assert.deepEqual(r.reg, [true, true, true, true]); assert.deepEqual(r.wpc, ['ero1', 'qpf1', 'win11', 'rivfo'], 'a saved choice keeps its place'); assert.deepEqual(r.cpc.slice(0, 4).map(x => x[0]), ['610t', '814t', 'mt', 'st']); assert.deepEqual(r.cpc.slice(4), [['hz37', 'hz814'], ['drm', 'drmo', 'drse']]);
    for (const go of ['ol:wpc:rivfo', 'ol:cpc:hz37', 'ol:cpc:drm', 'ol:cpc:drse', 'aurora']) assert.ok(r.find.includes('data-go="' + go + '"'), go + ' is not in the finder'); ok('Each is in the map finder, and the older maps keep their places');

    r = await p.evaluate(() => { const P = OLMAP._products, by = id => [].concat(...['wpc', 'cpc'].map(k => [].concat(...P[k].map(g => g[1])))).find(x => x.id === id), l = (id, a) => { const s = by(id).style(a); return s ? s.label : null; }, H = ['Frost/Freeze', 'Hazardous Heat', 'Hazardous Cold', 'High Winds', 'Significant Waves', 'Excessive Heat', 'Much Above Normal Temperatures', 'Much Below Normal Temperatures', 'Flooding Likely', 'Flooding Occurring or Imminent', 'Flooding Possible', 'Freezing Rain', 'Heavy Precipitation', 'Heavy Rain', 'Heavy Snow', 'Heavy Ice', 'Severe Weather', 'Critical Wildfire Risk'];
      return { haz: H.filter(x => !by('hz37').style({ label: x })), drt: l('hz37', { label: 'Severe Drought' }), dm: [0, 1, 2, 3, 4, 5].map(i => l('drm', { dm: i })), riv: ['Possible', 'Likely', 'Occurring', ''].map(o => l('rivfo', { outlook: o })), out: ['Persistence', 'Improvement', 'Removal', 'Development', 'No_Drought'].map(o => l('drse', { outlook: o })),
        span: [by('hz37').span([{ properties: { start_date: Date.UTC(2027, 0, 1), end_date: Date.UTC(2027, 0, 2) } }, { properties: { start_date: Date.UTC(2027, 0, 3), end_date: Date.UTC(2027, 0, 6) } }]), by('drm').span([{ properties: { dm: 1, ddate: Date.UTC(2026, 11, 22) } }]), by('drse').span([{ properties: { target: 'March 31', fcst_date: '12/17/2026' } }]), by('drmo').span([{ properties: { target: 'Dec 2026', fcst_date: '11/30/2026' } }]), by('hz37').span([])] }; });
    assert.deepEqual(r.haz, [], 'every hazard the service names has a colour'); assert.equal(r.drt, null); assert.deepEqual(r.dm, ['D0 Abnormally dry', 'D1 Moderate drought', 'D2 Severe drought', 'D3 Extreme drought', 'D4 Exceptional drought', null]); assert.deepEqual(r.riv, ['Possible', 'Likely', 'Occurring or imminent', null]); assert.deepEqual(r.out, ['Drought persists', 'Drought remains but improves', 'Drought removal likely', 'Drought development likely', null]);
    assert.deepEqual(r.span, ['Areas for Jan 1 to Jan 6', 'Conditions on Dec 22 \u00B7 new each Thursday', 'To March 31 \u00B7 issued Dec 17', 'For Dec 2026 \u00B7 issued Nov 30', '']); ok('Hazards, drought and river flooding are read as their offices name them', r.span.slice(0, 3).join('; '));

    r = await p.evaluate(() => { const X = REGMAP._ext, g = v => ({ lon: -89, lat: 44, dx: 1, dy: 1, nx: 1, ny: 1, v: [v] }), at = (z, k) => { const c = X.wrAt(g(z), g(k), -88.5, 43.5); return c ? c[1] + ' ' + c[0][0] : ''; }; return [at(25, 3), at(25, 1), at(12, 10), at(3, 1), at(3, 3), at(25, 0), at(25, -3), at(-99, 3), at(55, 7), X.wrAt(g(25), g(3), -80, 43.5)]; });
    assert.deepEqual(r, ['snow 22', 'rain 20', 'rain 5', '', 'snow 0', '', '', '', 'rain 50', null]); ok('Rain or snow by radar: only what reaches the ground, by its kind and strength');

    r = await p.evaluate(() => { const t = new Date(), z = x => String(x).padStart(2, '0'), d = [t.getUTCFullYear(), z(t.getUTCMonth() + 1), z(t.getUTCDate()), z(t.getUTCHours()), z(t.getUTCMinutes())].join(' ');
      const txt = '#STN       LAT      LON  YYYY MM DD hh mm WDIR WSPD   GST WVHT  DPD APD MWD   PRES  PTDY  ATMP  WTMP  DEWP  VIS   TIDE\n#text      deg      deg   yr mo day hr mn degT  m/s   m/s   m   sec sec degT   hPa   hPa  degC  degC  degC  nmi     ft\n45214    42.674  -87.026 ' + d + '  MM    MM    MM  0.4  MM   MM 342     MM    MM    MM   6.9    MM   MM     MM\nMLWW3    43.046  -87.879 ' + d + ' 240   5.0   9.0   MM  MM   MM  MM 1022.0  -0.7   2.0    MM    MM   MM     MM\n';
      const L = REGMAP._ext.buoyRows(txt); let bad = ''; try { REGMAP._ext.buoyRows('<html>busy</html>'); } catch (e) { bad = e.message; } return { L: L.map(o => [o.id, o.wv, o.wt, o.ws, o.g, o.wd]), t: Math.abs(L[0].t - Date.now()) < 6e4, bad }; });
    assert.deepEqual(r.L, [['45214', 0.4, 6.9, null, null, null], ['MLWW3', null, null, 5, 9, 240]]); assert.ok(r.t); assert.match(r.bad, /buoy file has changed/); ok('Buoys: the file is read by its own column names, and an error page is an error');

    r = await p.evaluate(() => { const X = REGMAP._ext; return [0, 50, 51, 100, 101, 151, 201, 301, 557].map(X.aqOf); }); assert.deepEqual(r, [0, 0, 1, 1, 2, 3, 4, 5, 5]); ok('Air quality: the index\u2019s own steps');

    r = await p.evaluate(() => { const A = AURORA, H = 36e5, now = Date.UTC(2026, 11, 30, 18), f = kp => Array.from({ length: 24 }, (_, i) => ({ t: now + i * 3 * H, kp: typeof kp === 'function' ? kp(i) : kp })), real = Date.now; Date.now = () => now; try { const s = (kp, la, lo) => { const x = A._say(f(kp), now, la, lo); return [x.lvl, x.need, x.head]; }; const day = A._say(f(i => i === 0 ? 9 : 2), now, 43.11, -88.5);
      let bad = ''; try { A._read({ nope: 1 }); } catch (e) { bad = e.message; } return { wi: [s(3, 43.11, -88.5), s(5.3, 43.11, -88.5), s(6, 43.11, -88.5), s(8.3, 43.11, -88.5)], fl: s(9, 25.8, -80.2), ak: s(2, 64.8, -147.7), day: [day.lvl, day.peak], bad }; } finally { Date.now = real; } });
    assert.deepEqual(r.wi.map(x => x[0]), [0, 1, 2, 3]); assert.equal(r.wi[0][1], 6); assert.equal(r.fl[0], 0); assert.equal(r.fl[1], null); assert.ok(r.ak[0] >= 2); assert.deepEqual(r.day, [0, 2], 'a peak in daylight does not count'); assert.match(r.bad, /no Kp/); ok('Northern lights: tonight\u2019s dark hours, against what this place needs', r.wi[2][2]);
    assert.deepEqual(errors, []); console.log('  ' + n + ' checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.log('  FAIL  ' + String(e && e.message || e).slice(0, 900)); process.exit(1); });
