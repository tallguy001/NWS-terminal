// The Worker's Wisconet code (/api/wisconet), run in Node with Wisconet's API played by this script: no network. Added in v3.105.0
// with the Current → Ground maps. It holds the route to what UW's API was found to do on 2026-12-02: a station list that asks for a
// 60-minute field silently drops every 5-minute field; a calculated dew point can be null on the newest record with the previous one
// alongside; every value carries quality flag "Z" (no QC), so values are range-checked here; test stations carry TEST in their id.
//
//   node tests/check_wisconet.cjs [site folder]
const fs = require('fs'), os = require('os'), path = require('path');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const results = [];
const check = async (name, fn) => { try { const note = await fn(); results.push([true, name, note || '']); } catch (e) { results.push([false, name, String(e.message || e).split('\n')[0].slice(0, 300)]); } };
const must = (ok, why) => { if (!ok) throw new Error(why); };

const NOW = Date.parse('2026-12-02T18:00:00Z');
const iso = (ms) => new Date(ms).toISOString().replace('.000Z', '+00:00');
const obs = (v, ago = 10, prev) => ({ observations: [{ timestamp: iso(NOW - ago * 60000), value: v, qualityControl: 'Z', precedingValue: prev == null ? null : prev, precedingTime: prev == null ? null : iso(NOW - (ago + 5) * 60000) }] });
const station = (id, lat, lon, p) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { station_id: id, station_name: id + ' town', county: 'Waukesha County', ...p } });
// A good station, one whose newest dew point has not been calculated yet, one with sensor faults, a test station and one silent for hours.
const FEATURES = [
  station('NBLN', 42.976, -88.12, { '5min_air_temp_f_avg': obs(50.4), '5min_dew_point_f_avg': obs(39.2), '5min_soil_temp_5cm_f_avg': obs(44.0), '5min_soil_moisture_5cm_m3m-3_avg': obs(0.224), '5min_wind_gust_mph_max': obs(null) }),
  station('COSP', 42.8987, -88.7372, { '5min_air_temp_f_avg': obs(50.3), '5min_dew_point_f_avg': obs(null, 10, 40.1), '5min_soil_temp_5cm_f_avg': obs(40.4) }),
  station('BADS', 44.0, -89.0, { '5min_air_temp_f_avg': obs(48.0), '5min_dew_point_f_avg': obs(55.0), '5min_soil_temp_5cm_f_avg': obs(-999), '5min_soil_moisture_5cm_m3m-3_avg': obs(7.2), '5min_relative_humidity_pct_avg': obs(140) }),
  station('WNTEST1', 43.3, -89.3, { '5min_air_temp_f_avg': obs(47.0), '5min_soil_temp_5cm_f_avg': obs(41.0) }),
  station('OLDS', 45.0, -90.0, { '5min_air_temp_f_avg': obs(40.0, 240), '5min_soil_temp_5cm_f_avg': obs(38.0, 240) }),
];

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nwst-wisconet-'));
  const mod = path.join(tmp, 'worker.mjs');
  fs.writeFileSync(mod, fs.readFileSync(path.join(root, '_worker.js'), 'utf8') + '\nexport const __wnReset = () => { wnMem = null; };\n');
  const up = { mode: 'ok', calls: 0, urls: [] };
  let clock = NOW; const realNow = Date.now; Date.now = () => clock;
  globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
  globalThis.fetch = async (u) => {
    u = String(u); up.calls++; up.urls.push(u);
    if (!u.startsWith('https://api.wisconet.wisc.edu/api/v2/stations/map?')) throw new Error('unexpected request: ' + u);
    if (up.mode === 'down') return new Response('Internal Server Error', { status: 500 });
    if (up.mode === 'empty') return new Response(JSON.stringify({ type: 'FeatureCollection', features: [] }), { status: 200 });
    return new Response(JSON.stringify({ type: 'FeatureCollection', features: FEATURES }), { status: 200 });
  };
  const W = await import('file://' + mod);
  const ask = async (method = 'GET') => { const res = await W.default.fetch(new Request('https://nws.test/api/wisconet', { method }), {}, { waitUntil: (p) => p }); const text = await res.text(); return { status: res.status, d: text ? JSON.parse(text) : null, cc: res.headers.get('Cache-Control') }; };
  const reset = () => { W.__wnReset(); up.mode = 'ok'; up.calls = 0; up.urls = []; clock = NOW; };

  await check('the station list asks for 5-minute fields only (a 60-minute field makes UW drop the rest without a word)', async () => {
    reset(); const { status } = await ask();
    must(status === 200, 'answered ' + status);
    const q = decodeURIComponent(new URL(up.urls[0]).searchParams.get('fieldlist') || '');
    const f = q.split(',');
    must(f.length >= 10 && f.every((x) => x.startsWith('5min_')), 'asked for ' + q);
    must(!new URL(up.urls[0]).searchParams.has('station_list'), 'asked for named stations only, not every station');
    return f.length + ' fields';
  });

  await check('test stations and stations silent for three hours are left out', async () => {
    reset(); const { d } = await ask(); const ids = d.list.map((s) => s.id);
    must(!ids.includes('WNTEST1'), 'the test station is in the list'); must(!ids.includes('OLDS'), 'a station four hours silent is in the list');
    must(ids.includes('NBLN') && ids.includes('COSP') && ids.includes('BADS'), 'current stations are missing: ' + ids.join(','));
    must(d.total === d.list.length && d.src === 'Wisconet, UW-Madison', 'total or source wrong');
    return ids.join(', ');
  });

  await check('a dew point not yet calculated falls back to the previous report', async () => {
    reset(); const { d } = await ask(); const s = d.list.find((x) => x.id === 'COSP');
    must(s.td === 40.1, 'COSP dew point came back ' + s.td);
  });

  await check('sensor faults are blanked, not passed on', async () => {
    reset(); const { d } = await ask(); const s = d.list.find((x) => x.id === 'BADS');
    must(s.s5 === null, 'soil -999 came back ' + s.s5); must(s.m5 === null, 'moisture 7.2 came back ' + s.m5); must(s.rh === null, 'humidity 140 came back ' + s.rh);
    must(s.td === null, 'a dew point above the air temperature came back ' + s.td); must(s.t === 48, 'the good air temperature was lost');
  });

  await check('each station carries what the maps read, trimmed', async () => {
    reset(); const { d, cc } = await ask(); const s = d.list.find((x) => x.id === 'NBLN');
    must(s.s5 === 44 && s.m5 === 0.224 && s.t === 50.4 && s.g === null, 'NBLN came back ' + JSON.stringify(s));
    must(s.county === 'Waukesha' && s.lat === 42.976 && s.lon === -88.12 && s.at === NOW - 600000, 'NBLN place or time wrong: ' + JSON.stringify(s));
    must(cc === 'no-store', 'Cache-Control ' + cc);
  });

  await check('one read of UW’s server serves everyone for five minutes', async () => {
    reset(); await ask(); await ask(); clock = NOW + 4 * 60000; await ask();
    must(up.calls === 1, 'three answers in four minutes took ' + up.calls + ' reads');
    clock = NOW + 6 * 60000; await ask(); must(up.calls === 2, 'after six minutes it did not read again');
  });

  await check('when UW is down, the last good list is served; with none, a plain error', async () => {
    reset(); up.mode = 'down'; let r = await ask();
    must(r.status === 502 && /Wisconet/.test(r.d.error), 'with no list in hand it answered ' + r.status + ' ' + JSON.stringify(r.d));
    reset(); await ask(); clock = NOW + 6 * 60000; up.mode = 'down'; r = await ask();
    must(r.status === 200 && r.d.list.length === 3, 'with a list in hand it answered ' + r.status);
    reset(); up.mode = 'empty'; r = await ask(); must(r.status === 502, 'an empty answer from UW came back ' + r.status);
  });

  await check('only reads are answered', async () => {
    reset(); const r = await ask('POST'); must(r.status === 405, 'POST answered ' + r.status); must(up.calls === 0, 'POST reached UW');
  });

  Date.now = realNow;
  fs.rmSync(tmp, { recursive: true, force: true });
  const bad = results.filter((r) => !r[0]);
  results.forEach((r) => console.log((r[0] ? '  ok    ' : '  FAIL  ') + r[1] + (r[2] ? '  (' + r[2] + ')' : '')));
  console.log(bad.length ? 'wisconet: ' + bad.length + ' of ' + results.length + ' failed' : 'wisconet: all ' + results.length + ' pass');
  process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.log('  FAIL  the check itself broke: ' + (e && e.stack || e)); process.exit(1); });
