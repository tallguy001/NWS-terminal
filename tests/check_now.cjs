'use strict';
/* The Now page and the Radar screen agree with the weather they describe (v3.191.0), on made-up weather.
   The faults it comes from, all on the live site on the evening of 24 December 2026:
   - The Radar screen hid every echo under 10 dBZ. Light snow lies mostly under that: with snow at all three airports round Oconomowoc the map
     showed wisps. In cold air the cut is now -5.
   - The radar line on Now said "likely not reaching the ground" of snow the station was reporting, and "Light rain overhead" at Watertown, NY
     under a report of light snow.
   - "No rain or snow in the seven-day forecast" with 17% that night and snow falling; "Snow until about 4:45 AM, then dry" with more at 6 AM in the
     same run and a warning for lake-effect snow to the next morning; "Rain, now; rain from about 11:15 PM".
   - Fifteen rows of "None" in the lake-effect table; "Dry air" at 92% humidity in snow; the place's name cut to "Ocono..." on a phone.
   - The day's records came from a grid that starts in 1970: 54 for 24 December where the town's own station has 57.
   The last part runs the Worker's /api/records with a made-up station archive.   node tests/check_now.cjs <base url> [site folder] */
const assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
const { launch } = require('./lib.cjs');
const root = path.resolve(process.env.NWST_SITE || path.join(__dirname, '..'));
let n = 0; const ok = (name, note) => { n++; console.log('  PASS  ' + name + (note ? '  ' + note : '')); };

async function page(browser, base, w, h) {
  const p = await browser.newPage({ viewport: { width: w, height: h }, serviceWorkers: 'block' }), errors = []; p.on('pageerror', e => errors.push(e.message)); p.errors = errors;
  await p.route('**/*', r => { const u = new URL(r.request().url()); return u.origin === new URL(base).origin && !/^\/(p|api)\//.test(u.pathname) ? r.continue() : r.abort(); });
  await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => typeof NOWX !== 'undefined' && typeof HRMAP !== 'undefined' && typeof LAKEFX !== 'undefined' && typeof PLACESW !== 'undefined');
  await p.evaluate(() => {
    const H = 36e5, iso = t => new Date(t).toISOString();
    locTimezone = 'America/Chicago'; _lastLoc = 'Oconomowoc, WI'; currentLat = 43.1117; currentLon = -88.4993;
    window.wx = o => {   // o: { obs: 'Light Snow', T: 20, hr: i => [pop, words, temp], fp: [[name, pop, words, temp]] }
      const z = Math.floor(Date.now() / H) * H;
      _hourlyPeriods = Array.from({ length: 100 }, (_, i) => { const x = (o.hr || (() => [0, 'Cloudy', o.T]))(i); return { startTime: iso(z + i * H), endTime: iso(z + (i + 1) * H), temperature: x[2] == null ? o.T : x[2], shortForecast: x[1], probabilityOfPrecipitation: { value: x[0] }, windSpeed: '10 mph', windDirection: 'W' }; });
      forecastPeriods = (o.fp || []).map(x => ({ name: x[0], probabilityOfPrecipitation: { value: x[1] }, shortForecast: x[2], temperature: x[3] }));
      _nowObs = o.obs == null ? null : { tempF: o.T, desc: o.obs, x: { obsT: Date.now() - 15 * 6e4 } };
    };
    window.say = (dbz) => { const t = Date.now(), f = x => new Date(x).toISOString().replace(/\D/g, '').slice(0, 12), P = [5, 4, 3, 2, 1, 0].map(i => ({ f: f(t - i * 12e4), dbz })); const s = RADAROV._say(P, coldAir(), 0, RADAROV._kind(NOWX.falling())); return s.head + ' / ' + s.bits.join(', '); };
    window.n6 = hx => { NEXTPX.next6 = () => hx; const d = document.createElement('div'); d.innerHTML = NOWX.next6(); return d.textContent.replace(/^Next 6 hours:\s*/, '').split(' · ')[0]; };
  });
  return p;
}

(async () => {
  const base = process.argv[2], browser = await launch(false);
  try {
    let p = await page(browser, base, 1180, 820);

    let r = await p.evaluate(() => { const o = {};
      wx({ obs: 'Light Snow', T: 20 }); o.snow = say(10); o.cold = coldAir(); wx({ obs: 'Cloudy', T: 20 }); o.dry = say(10); wx({ obs: 'Light Snow and Mist', T: 37 }); o.wet = say(23); o.wetCold = coldAir();
      wx({ obs: 'Overcast', T: 60 }); o.warm = say(10); o.warmCold = coldAir(); wx({ obs: 'Rain', T: 60 }); o.rain = say(28); wx({ obs: 'Snow in Vicinity', T: 45 }); o.vic = coldAir(); wx({ obs: null, T: 30 }); o.fc = coldAir(); return o; });
    assert.match(r.snow, /^Light snow overhead \/ 10 dBZ, a faint echo, steady/); assert.match(r.dry, /^Faint echoes overhead .*flurries may be reaching the ground/); assert.match(r.wet, /^Light snow overhead/); assert.doesNotMatch(r.wet, /rain/);
    assert.match(r.warm, /likely not reaching the ground/); assert.match(r.rain, /^Light rain overhead/);
    assert.deepEqual([r.cold, r.wetCold, r.warmCold, r.vic, r.fc], [true, true, false, false, true], 'cold air by the report, then the forecast'); ok('The radar line speaks of what the station reports', r.snow);

    r = await p.evaluate(() => { const q = o => { wx(o); return NOWX.nextPrecip_(); }, sun = [['Christmas Day', 1, 'Mostly Sunny', 33], ['Friday Night', 0, 'Mostly Cloudy', 29]];
      return { eve: q({ obs: 'Light Snow', T: 20, hr: i => [i < 4 ? 17 : 1, i < 4 ? 'Isolated Snow Showers' : 'Cloudy'], fp: [['Tonight', 17, 'Scattered Snow Showers', 16]].concat(sun) }), wed: q({ obs: 'Clear', T: 20, fp: sun.concat([['Wednesday Night', 15, 'Partly Cloudy then Slight Chance Light Snow', 20]]) }),
        some: q({ obs: 'Clear', T: 50, fp: sun.concat([['Tuesday', 27, 'Chance Rain Showers', 51]]) }), none: q({ obs: 'Clear', T: 20, fp: sun }), day: q({ obs: 'Clear', T: 30, fp: [['Christmas Day', 20, 'Slight Chance Light Snow', 33]] }), more: q({ obs: 'Clear', T: 40, fp: sun.concat([['Monday', 60, 'Rain Likely', 41]]) }) }; });
    assert.deepEqual(r, { eve: 'Slight chance of snow tonight, 17%', wed: 'Slight chance of snow on Wednesday night, 15%', some: 'Chance of rain on Tuesday, 27%', none: 'No rain or snow in the seven-day forecast', day: 'Slight chance of snow on Christmas Day, 20%', more: 'Next rain: Monday, 60% chance' }); ok('A small chance is said as one; "no rain or snow" only when there is none', r.eve);

    r = await p.evaluate(() => { const Q = 9e5, H = 36e5, now = Math.floor(Date.now() / Q) * Q + 24e4, t0 = Math.ceil(now / Q) * Q, N = NEXTPX.next6;
      const mk = o => Array.from({ length: 72 }, (_, i) => { const s = o.filter(x => i >= x[0] && i <= x[1])[0], k = s ? s[2] : 'rain'; return { t: t0 + i * Q, run: now, r: s ? 0.1 : 0, d: s ? 25 : null, k, fz: 0, wet: !!s }; });
      const lake = N(mk([[0, 22, 'snow'], [28, 40, 'snow']]), now), once = N(mk([[0, 18, 'snow']]), now), far = N(mk([[0, 10, 'snow'], [40, 50, 'snow']]), now), soon = N(mk([[2, 50, 'rain']]), now), o = {};
      o.lake = lake.text; o.far = far.text;
      wx({ obs: 'Light Snow, Mist', T: 34, hr: () => [88, 'Snow'] }); o.warned = n6(once); wx({ obs: 'Light Snow', T: 34, hr: i => [i < 5 ? 80 : 5, 'Snow'] }); o.over = n6(once);
      wx({ obs: 'Rain, Mist', T: 60, hr: () => [100, 'Rain'] }); o.fall = NOWX.falling(); o.boston = n6(soon); o.fog = ['Snow, Freezing Fog', 'Light Snow and Freezing Fog', 'Freezing Fog', 'Freezing Rain, Mist'].map(d => { wx({ obs: d, T: 23 }); return [NOWX.falling(), RADAROV._kind(NOWX.falling())]; }); return o; });
    assert.match(r.lake, /^snow until about [^,]+, more about [^,]+$/, r.lake); assert.match(r.far, /, then dry$/, 'a spell seven hours on is not "more"'); assert.match(r.warned, /^Snow until about [^,]+, then on and off$/, r.warned); assert.match(r.over, /^Snow until about [^,]+, then dry$/, r.over);
    assert.deepEqual(r.fog, [['snow', 'snow'], ['light snow', 'snow'], ['', ''], ['freezing rain', 'freezing rain']], 'freezing fog is fog, not freezing rain');
    assert.equal(r.fall, 'rain'); assert.match(r.boston, /^Rain now, until about [^,]+$/, r.boston); ok('"Then dry" holds, and one spell of rain is said once', r.lake + ' | ' + r.boston);

    r = await p.evaluate(() => {
      const H3 = 108e5, a = Math.ceil(Date.now() / H3) * H3, row = (i, k) => ({ t: a + i * H3, from: 270, spd: 35, shear: 16, r: k, f: k ? { km: 120, lake: 'Lake Michigan' } : { km: 0 }, c: k ? { ts: 6, t850: -10, dT: 17, depth: 2400, rh850: 88 } : null }), el = document.getElementById('lakeFx');
      const see = () => ({ fold: !!el.querySelector('details:not([open])'), rows: el.querySelectorAll('tbody tr').length, head: el.querySelector('.lfx-head').textContent });
      LAKEFX._draw({ X: Array.from({ length: 15 }, (_, i) => row(i, 0)), run: a }); const none = see(); LAKEFX._draw({ X: Array.from({ length: 15 }, (_, i) => row(i, i > 3 && i < 9 ? 2 : 0)), run: a }); return { none, some: see(), dew: [[32, 34, 92], [-5, 10, 45], [59, 60, 96], [72, 88, 60], [30, 50, 30]].map(x => OBSUI._dew(x[0], x[1], x[2])) }; });
    assert.ok(r.none.fold && r.none.rows === 15 && /^No lake-effect setup/.test(r.none.head), 'nothing to say: one line, the table folded'); assert.ok(!r.some.fold && r.some.rows === 15 && /^Lake effect off Lake Michigan/.test(r.some.head));
    assert.deepEqual(r.dew, ['air nearly saturated', 'dry, cold air', 'comfortable', 'oppressive', 'very dry air']); ok('The lake-effect table folds when every hour is None; the dew point\'s words fit the air');

    /* the picture the Radar screen draws, cleaned: patches of the radar's own key at -12, 5, 12 and 30 dBZ */
    r = await p.evaluate(async () => {
      const k = document.createElement('canvas'); k.width = 500; k.height = 1; const x = k.getContext('2d'); for (let i = 0; i < 500; i++) { x.fillStyle = 'rgb(' + [i >> 1, 255 - (i >> 1), (i * 7) % 256].join() + ')'; x.fillRect(i, 0, 1, 1); }
      const L = { px: x.getImageData(0, 0, 500, 1).data, n: 500, cut: 188, cold: 113 }, at = z => Math.round((z + 27.5) * 5), im = document.createElement('canvas'); im.width = 40; im.height = 10; const c = im.getContext('2d');
      [-12, 5, 12, 30].forEach((z, i) => { const j = at(z) * 4; c.fillStyle = 'rgb(' + [L.px[j], L.px[j + 1], L.px[j + 2]].join() + ')'; c.fillRect(i * 10, 0, 10, 10); });
      const pic = new Image(); await new Promise(res => { pic.onload = res; pic.src = im.toDataURL(); });
      const see = cold => { const o = HRMAP._clean(pic, L, null, cold).getContext('2d').getImageData(0, 5, 40, 1).data; return [5, 15, 25, 35].map(q => o[q * 4 + 3] > 0); }; return { cold: see(true), warm: see(false) }; });
    assert.deepEqual(r, { cold: [false, true, true, true], warm: [false, false, true, true] }, 'light snow at 5 dBZ stays in cold air, goes in warm; -12 goes in both'); ok('The Radar screen keeps light snow', '5 dBZ drawn in cold air, not in warm');
    assert.ok(!/Lookup \d/.test(await p.evaluate(() => { RADAROV._state().data = { used: 1209, monthly: 5000, points: [{ f: new Date().toISOString().replace(/\D/g, '').slice(0, 12), dbz: 20 }] }; RADAROV._state().state = 'idle'; RADAROV.render(); return document.getElementById('radarOverhead').textContent; })), 'the lookup count is in Settings, not on the page'); ok('No lookup counter on the page');
    assert.deepEqual(p.errors, []); await p.close();

    for (const w of [430, 393, 390, 375, 360, 320]) {
      p = await page(browser, base, w, 844);
      r = await p.evaluate(() => { document.documentElement.classList.remove('landing'); document.getElementById('resultsEl').classList.remove('hidden'); document.getElementById('resultsEl').setAttribute('data-sec', 'forecast'); const f = document.getElementById('chatFab'); if (f) f.style.display = '';
        return ['Oconomowoc, WI', 'San Francisco, CA', 'Winston-Salem, NC', 'Rancho Cucamonga, CA', 'Truth or Consequences, NM', 'Rancho Santa Margarita, CA', 'Point Pleasant Beach, NJ', 'Oconomowoc, WI'].map(t => { PLACESW.setName(t); const e = document.getElementById('placeName'), b = e.getBoundingClientRect(), a = document.querySelector('.topbar-actions').getBoundingClientRect();
          const rg = document.createRange(), tx = e.firstChild, word = t.split(/[ -]/).every(q => { const i = t.indexOf(q); rg.setStart(tx, i); rg.setEnd(tx, i + q.length); return new Set([...rg.getClientRects()].map(z => Math.round(z.top))).size === 1; });
          return { t, word, size: parseFloat(getComputedStyle(e).fontSize), bar: Math.round(document.querySelector('.topbar').getBoundingClientRect().height), cut: e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1, clear: b.right <= a.left, wide: document.documentElement.scrollWidth - innerWidth, btns: [...document.querySelectorAll('.topbar-actions button')].filter(x => x.offsetParent).map(x => Math.round(x.getBoundingClientRect().height)) }; }); });
      r.forEach(x => { assert.ok(x.word, w + ' px: a word of ' + x.t + ' is broken'); assert.ok(!x.cut && x.clear && x.wide <= 0, w + ' px: ' + JSON.stringify(x)); assert.ok(x.btns.length >= 5 && x.btns.every(h => h >= 44), w + ' px: buttons ' + x.btns); assert.ok(x.size >= (w < 360 ? 11 : 13) && x.bar <= 62, w + ' px: ' + x.t + ' at ' + x.size + ' px in a bar of ' + x.bar); }); assert.equal(r[0].size, r[r.length - 1].size, 'a short name after a long one is back at its own size'); await p.close();
    }
    ok('The place\'s whole name on a phone', '430 to 320 px, five buttons beside it, three lines where two will not do');
  } finally { await browser.close(); }

  /* the Worker's /api/records, on a made-up archive: a town station read at 7 AM, a city airport with an official joined record */
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nwst-rec-')), mod = path.join(tmp, 'worker.mjs'); fs.writeFileSync(mod, fs.readFileSync(path.join(root, '_worker.js'), 'utf8'));
  const Y = new Date().getUTCFullYear(), today = new Date().toISOString().slice(0, 10), asked = []; let far = false;
  globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
  globalThis.fetch = async (u, o) => {
    const b = JSON.parse(o.body); asked.push([String(u).split('/').pop(), b]);
    if (/StnMeta/.test(u)) {
      if (b.sids) return new Response(JSON.stringify({ meta: [{ name: 'Big City Area', sids: ['BIGthr 9'], valid_daterange: [['1871-01-01', today], ['1871-01-01', today]] }] }));
      const st = [{ name: 'BIG CITY INTL AP', sids: ['14839 1', 'BIG 3', 'KBIG 5'], ll: [-88.2, 43.0], valid_daterange: [['1948-01-01', today], ['1948-01-01', today]] }, { name: 'OLD MILL', sids: ['470001 2'], ll: [-88.5, 43.11], valid_daterange: [['1893-01-01', '1950-01-01'], ['1893-01-01', '1950-01-01']] }];
      if (!far) st.push({ name: 'SMALLTOWN WWTP', sids: ['476200 2'], ll: [-88.504, 43.1], valid_daterange: [['1893-01-01', today], ['1893-01-01', today]] });
      return new Response(JSON.stringify({ meta: st }));
    }
    if (b.date) return new Response(JSON.stringify({ meta: {}, data: [[b.date, far ? 'M' : '29.6', far ? 'M' : '14.8']] }));   // v3.221.0: the station's own normals; the joined record has none here
    // highs: every year 30, read at 7 AM; 1955's 58 was read on the morning of the 25th (the afternoon of the 24th); 2015's 61 on the morning of the 24th (the 23rd's); this year's 70 is not a record of the date yet
    const d = b.sdate.slice(5), rows = []; for (let y = +b.sdate.slice(0, 4); y <= Y; y++) { let hi = '30', lo = '15'; if (d === '12-25' && y === 1955) hi = '58'; if (d === '12-24' && y === 2015) hi = '61'; if (d === '12-24' && y === 1983) lo = '-22'; if (d === '12-24' && y === 1901) hi = 'M'; if (y === Y) hi = '70'; rows.push([y + '-' + d, [hi, b.sid === 'BIGthr 9' ? 24 : 7], [lo, 7]]); }
    return new Response(JSON.stringify({ meta: {}, data: rows }));
  };
  const W = (await import('file://' + mod)).default, ask = async q => { const r = await W.fetch(new Request('https://nws.test/api/records?' + q, { headers: { 'Sec-Fetch-Site': 'same-origin' } }), {}, { waitUntil: x => x }); return { s: r.status, j: await r.json() }; };
  let a = await ask('lat=43.11&lon=-88.50&md=12-24'); assert.equal(a.s, 200); assert.equal(a.j.station, 'Smalltown WWTP'); assert.deepEqual([a.j.high, a.j.low], [{ v: 58, years: [1955] }, { v: -22, years: [1983] }], 'a high read at 7 AM belongs to the day before'); assert.ok(a.j.first === 1893 && a.j.n > 100); assert.deepEqual(a.j.normal, { high: 30, low: 15 }, 'the station\'s normals'); assert.ok(asked.some(x => x[1].date && x[1].elems.every(e => e.normal === '91')));
  far = true; a = await ask('lat=43.11&lon=-88.50&md=12-24'); assert.equal(a.j.station, 'Big City Area'); assert.equal(a.j.normal, null, 'no normals at the station: none said'); assert.equal(a.j.joined, true, 'no station in town: the city\'s official joined record'); assert.equal(a.j.high.v, 61, 'read at midnight, the date is its own');
  assert.equal((await ask('lat=43.11&lon=-88.50&md=13-40')).s, 400); assert.equal((await ask('lat=&lon=-88.50&md=12-24')).s, 400); assert.equal((await ask('lat=43.11&lon=-88.50&md=02-29')).s, 404);
  ok('The day\'s records from the town\'s own station', 'morning readings filed under the day before; the city\'s joined record when the town has none');
  console.log('  ' + n + ' checks passed');
})().catch(e => { console.log('  FAIL  ' + String(e && e.message || e).slice(0, 700)); process.exit(1); });
