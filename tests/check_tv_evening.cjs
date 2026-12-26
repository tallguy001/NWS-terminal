'use strict';
/* Terminal TV, v3.204.0: the faults of the review of 25 December 2026 (a clear, quiet evening at Oconomowoc), on that evening made up again.
   1. Once the sun is down the show is about tonight. At 5:34 PM, 70 minutes after sunset, it said "Mostly sunny today, high 31°" over a night sky,
      with 33° already reached, and a sun stood over the hour under way. Thunder still forecast before 6 PM is not lost with the day.
   2. TV starts a radar loop by pressing the map's own Play button in code. That press was taken for a tap: it brought the controls up over the radar
      every time round (over the whole map on a phone), and ended the overnight screen two seconds after it came up.
   3. Words: "Dry through Friday" on a Friday; "Just in" with a sentence cut in the middle; "&&" as a storm report.
   4. Rivers in flood are said on the nation's screen, apart from the storms, and a country with none of either is quiet.
   5. The lake-effect table asks GribStream for nothing on Terminal TV or on the Now page, and under Forecast (v3.208.0) only once opened, for the hours it shows.
     node tests/check_tv_evening.cjs <base url> */
const assert = require('node:assert/strict'), { launch } = require('./lib.cjs'), { setupTV } = require('./check_tv.cjs'), { fixture } = require('./check_tv_live.cjs');
const results = [], step = async (n, f) => { try { const x = await f(); results.push(true); console.log('  ok    ' + n + (x ? '  (' + x + ')' : '')); } catch (e) { results.push(false); console.log('  FAIL  ' + n + ': ' + String(e && e.message || e).slice(0, 900)); } };
const DRY = `(h,i)=>({T:32-(i%24>8?3:0),pop:3,sf:'Mostly Clear',dir:'SW',w:8})`;
/* the forecast office's periods for a day that began at 6 AM: its name for the day, then tonight and the days after */
const office = (day) => { const H = 36e5, six = Date.UTC(2026, 11, 23, 12), now = Date.now(), d0 = six + Math.floor((now - six) / (24 * H)) * 24 * H;
  window.forecastPeriods = Array.from({ length: 14 }, (_, i) => { const t = d0 + i * 12 * H, isD = i % 2 === 0, wd = new Date(t).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'America/Chicago' });
    return { name: i === 0 ? day[0] : i === 1 ? 'Tonight' : isD ? wd : wd + ' Night', startTime: new Date(t).toISOString(), endTime: new Date(t + 12 * H).toISOString(), isDaytime: isD, temperature: i === 0 ? 31 : i === 1 ? 28 : isD ? 40 : 30, temperatureUnit: 'F', windSpeed: '5 to 10 mph', windDirection: 'SW',
      shortForecast: i === 0 ? day[1] : i === 1 ? 'Mostly Cloudy' : 'Partly Sunny', detailedForecast: '', probabilityOfPrecipitation: { value: i === 0 ? day[2] || 0 : 0 } }; }); };
const AFD = '\n000\nFXUS63 KMKX 252305\nAFDMKX\n\nArea Forecast Discussion\n\n.UPDATE...\nIssued 505 PM CST Fri Dec 25 2026\n\nHigh pressure centered to our southeast and low pressure\ncentered over the Hudson Bay will slowly move east and the\ngradient between them will keep a light southwest wind going\ntonight. Skies clear near St. Paul first. Temperatures\nfall into the upper 20s by midnight, then climb slowly toward morning as\nclouds and warmer air come in from the west, which was already in the forecast.\n\nCollar\n\n&&\n\n.SHORT TERM...\nIssued 230 PM\nQuiet.\n';

(async () => {
  const base = (process.argv[2] || '').replace(/\/$/, ''); if (!base) { console.log('usage: node tests/check_tv_evening.cjs <base url>'); process.exit(2); }
  const browser = await launch(false), errors = [];
  const open = async (size, tv = true) => {
    const p = await browser.newPage({ viewport: size, serviceWorkers: 'block' }); p.on('pageerror', (e) => errors.push(e.message));
    await p.route('**/*', (r) => { const u = new URL(r.request().url()); return u.origin === new URL(base).origin && !/^\/(p|api)\//.test(u.pathname) ? r.continue() : r.abort(); });
    await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); if (tv) { await p.evaluate(setupTV); await p.evaluate(fixture); } return p; };
  const p = await open({ width: 1180, height: 820 });
  const at = async (h, o, day) => { await p.evaluate(`live(${h},${DRY},${o})`); await p.evaluate(office, day || ['Christmas Day', 'Mostly Sunny']);
    return p.evaluate(() => { window.climateNormals = { avgHigh: 29, avgLow: 15 }; const s = TVM._story(); return { h: s.h, note: s.note, pts: s.pts.map((x) => x.k), sat: TVM._words.sat(), next: TVM._nowl.next(), part: TVM._dayPart() }; }); };
  const OB = `{sunset:16.4,obs:{tempF:32,desc:'Clear'}}`;

  /* ---- 1. sunset ---- */
  await step('after sunset the opening, its cards, the satellite line and the ticker are about tonight', async () => {
    const day = await at(15.5, OB); assert.match(day.h, /^Mostly sunny today, high 31°$/); assert.deepEqual(day.pts, ['Christmas Day', 'Tonight', 'Thursday']); assert.match(day.sat, /mostly sunny today/); assert.ok(day.next.includes('High 31° today'), day.next.join());
    const just = await at(16.6, OB); assert.match(just.h, /today/, 'ten minutes after sunset it is still the day'); const e = await at(17.57, OB); assert.equal(e.part, 'This evening');
    assert.equal(e.h, 'Mostly cloudy tonight, low 28°'); assert.deepEqual(e.pts, ['Tonight', 'Thursday', 'Thursday Night']); assert.match(e.sat, /mostly cloudy tonight/); assert.ok(e.next.includes('Low 28° tonight'), e.next.join());
    assert.doesNotMatch(JSON.stringify(e), /today|31°|Christmas/); const late = await at(18.5, OB); assert.deepEqual([late.h, late.pts], [e.h, e.pts], 'and the same after 6 PM');
    const june = await at(17.57, `{sunset:20.6,obs:{tempF:32,desc:'Clear'}}`); assert.match(june.h, /today/, 'with the sun up at 5:34 PM it is still the day'); return e.h; });
  await step('the hours after sunset have the moon, not the sun', async () => {
    const icons = async (h) => { await at(h, OB); return p.evaluate(() => { const icon = window.wxColor, seen = []; window.wxColor = (t, n, q) => { seen.push(!!n); return icon(t, n, q); }; const st = document.querySelector('#tvEl .tv-stage'); try { TVM._byId('hourly').show(st, document.querySelector('#tvEl .tv-rail')); return seen.slice(0, 12); } finally { window.wxColor = icon; } }); };
    const e = await icons(17.57); assert.deepEqual(e, Array(12).fill(true), 'from 5 PM to 5 AM: ' + e); const d = await icons(13.2); assert.deepEqual(d.slice(0, 5), [false, false, false, true, true], 'from 1 PM: the sun sets at 4:23, so the 4 PM hour is mostly dark: ' + d); });
  await step('thunder still forecast before 6 PM is not lost with the day', async () => {
    await at(17.57, `{sunset:16.4,obs:{tempF:52,desc:'Light Rain'},spc:[{n:1,label:'MRGL',words:'Marginal risk, 1 of 5'}]}`, ['This Afternoon', 'Slight Chance Thunderstorms', 30]); assert.ok(await p.evaluate(() => TVM._rundown().some((s) => s.id === 'storms')), 'the storm chances screen is in the rundown'); });

  /* ---- 2. TV's own press is nobody's tap ---- */
  const press = (q) => q.evaluate(() => { const b = document.createElement('button'); b.setAttribute('data-play', ''); let n = 0; b.addEventListener('click', () => n++); document.querySelector('#tvEl .tv-park').appendChild(b); b.click(); b.remove(); return { heard: n, up: document.querySelector('#tvEl .tv-ctl').classList.contains('on'), cur: TVM._S.cur && TVM._S.cur.id, night: TVM._quietNight() }; });
  await step('a radar started by TV leaves the overnight screen on; a tap ends it', async () => {
    await p.evaluate(`live(26,${DRY},{obs:{tempF:31,desc:'Clear'}})`); await p.evaluate(office, ['Today', 'Mostly Sunny']); await p.evaluate(() => { TVM._CFG.edition = ''; TVM._S.wakeUntil = 0; TVM._S.paused = false; TVM._S.prev = null; TVM.go(); });
    await p.waitForFunction(() => TVM._S.cur && TVM._S.cur.id === 'night' && TVM._S.dur > 0 && !document.querySelector('.tv-stage').classList.contains('out'), null, { timeout: 15000 }); await p.evaluate(() => document.querySelector('#tvEl .tv-ctl').classList.remove('on'));
    assert.deepEqual(await press(p), { heard: 1, up: false, cur: 'night', night: true }); await p.waitForTimeout(1500); assert.equal(await p.evaluate(() => TVM._S.cur.id), 'night', 'it stays');
    await p.locator('#tvEl .tv-stage').click(); await p.waitForFunction(() => TVM._S.cur && TVM._S.cur.id !== 'night', null, { timeout: 15000 }); assert.equal(await p.evaluate(() => document.querySelector('#tvEl .tv-ctl').classList.contains('on')), true, 'a tap brings the controls'); });
  await step('and the controls stay down when a radar starts, on a phone too', async () => {
    const q = await open({ width: 393, height: 852 }); await q.evaluate(`live(13,${DRY},{obs:{tempF:31}})`); await q.evaluate(() => { TVM._S.paused = true; document.querySelector('#tvEl .tv-ctl').classList.remove('on'); }); const r = await press(q); assert.deepEqual([r.heard, r.up], [1, false]); await q.close(); });

  /* ---- 3. words ---- */
  await step('a dry week is counted, not named by a weekday that is also today', async () => {
    const L = await p.evaluate((f) => { live(17.57, eval(f), { obs: { tempF: 31 } }); const H = 36e5, a = Math.floor(Date.now() / H) * H; window._hourlyPeriods = Array.from({ length: 156 }, (_, i) => ({ ...window._hourlyPeriods[0], startTime: new Date(a + i * H).toISOString(), endTime: new Date(a + (i + 1) * H).toISOString() })); const a1 = TVM._nowl.next(); window._hourlyPeriods[40].probabilityOfPrecipitation = { value: 18 }; return [a1[0], TVM._nowl.next()[0]]; }, DRY);
    assert.deepEqual(L, ['Dry the next 6 days', 'Mostly dry the next 6 days'], 'with an 18% hour in it'); return L.join('; '); });
  await step('a forecaster\'s update is whole sentences, or says only that there is one', async () => {
    const r = await p.evaluate(async (txt) => { const was = window.netFetch, L = TVM._live0 || null; const w = TVM._words.whole, body = /\.UPDATE[^\n]*\n([\s\S]+?)\n\s*&&/.exec(txt)[1].replace(/^\s*Issued [^\n]*(?:\n|$)/i, ''); return [w(body, 230), w(body, 60), w('Rain ends near St. Louis by 5 a.m. tomorrow. Then it is', 230), w('No point at all here and it runs on', 230), w('Wind to 40 mph. Low near 5.2 degrees. More later.', 40)]; }, AFD);
    assert.equal(r[0], 'High pressure centered to our southeast and low pressure centered over the Hudson Bay will slowly move east and the gradient between them will keep a light southwest wind going tonight. Skies clear near St. Paul first.');
    assert.deepEqual(r.slice(1), ['', 'Rain ends near St. Louis by 5 a.m. tomorrow.', '', 'Wind to 40 mph. Low near 5.2 degrees.']); });
  await step('a storm report\'s end marks are not its words', async () => assert.deepEqual(await p.evaluate(() => ['&&', 'Tree down on Route 1. &&', ' $$ ', null, 'Rain & snow'].map(lsrWords)), ['', 'Tree down on Route 1.', '', '', 'Rain & snow']));

  /* ---- 4. rivers ---- */
  await step('rivers in flood are on the nation\'s screen, beside the storms and without them', async () => {
    const r = await p.evaluate(async () => {
      const S = STORMZ._S, now = Date.now(), H = 36e5; S.cty = {}; const mk = (st, n) => Array.from({ length: n }, (_, i) => { const f = st + String(i).padStart(3, '0'); S.cty[f] = { f, st, la: 40, lo: -80 }; return f; }), FL = mk('FL', 25), GA = mk('GA', 23), ME = mk('ME', 10), WI = mk('WI', 4);
      const al = (ev, fips, river, on = -2, end = 20) => ({ ev, fips, river, on: now + on * H, end: now + end * H }), all = [al('Flood Warning', FL, true), al('Flood Warning', FL.slice(0, 5), true), al('Flood Warning', GA, true), al('Flood Warning', ME, true), al('Flood Warning', WI, true, 6), al('Flood Advisory', WI, true), al('Flood Warning', WI, false)];
      const rail = document.querySelector('#tvEl .tv-rail'), st = document.querySelector('#tvEl .tv-stage'), out = {};
      USNOW.mini = async () => ({ W: 1000, H: 640, V: { proj: () => [500, 320] }, landD: 'M0 0H1000V640H0Z', sfc: null, radar: null }); EVENTS.err = () => '';
      const show = async (list, alerts) => { S.d = { ...S.d, alerts }; EVENTS.load = async () => list; EVENTS.list = () => list; await TVM._byId('nat-index').show(st, rail); return { ev: [...rail.querySelectorAll('.tv-ev')].map((e) => [...e.children].slice(1).map((x) => x.textContent).join(': ')), lead: document.querySelector('#tvEl .tv-lead').textContent, quiet: !!rail.querySelector('.tv-quiet') }; };
      const storm = (n) => ({ name: 'Winter storm ' + n, sub: 'Winter Storm Warning (24 counties)', col: '#fff' });
      TVM._S.paused = true; out.n = (S.d = { alerts: all }, STORMZ.tv.rivers()); out.one = await show([storm(1)], all); out.four = await show([1, 2, 3, 4, 5].map(storm), all); out.only = await show([], all); out.none = await show([], []); out.few = await show([], all.slice(4)); return out; });
    assert.deepEqual(r.n, { n: 58, top: ['Florida', 'Georgia', 'Maine'] }, 'each county once, those in force, river warnings only'); assert.deepEqual(r.one.ev.length, 2); assert.equal(r.one.ev[1], 'Rivers in flood: Flood warnings on rivers in 58 counties, most in Florida, Georgia and Maine');
    assert.equal(r.four.ev.length, 4, 'three storms and the rivers: the rail holds four'); assert.match(r.only.lead, /^No major storm in the country; rivers are in flood in 58 counties$/); assert.deepEqual([r.only.quiet, r.only.ev.length], [false, 1]);
    assert.equal(r.none.lead, 'A quiet map across the country'); assert.equal(r.none.quiet, true); assert.equal(r.few.quiet, true, 'a handful of counties is not news for the country'); return r.one.ev[1]; });

  /* ---- 5. lake effect ---- */
  await step('the lake-effect table asks for nothing on TV, nothing on the Now page, and under Forecast nothing until it is opened, then for every third hour', async () => {
    const ask = (q, how) => q.evaluate(async (how) => { const L = [], el = document.getElementById('lakeFxSec'); window.gsServerToken = true; window.gsPost = async (m, b) => { L.push([m, (b.timesList || []).length, !!b.fromTime, b.variables.length]); return L.length > 1 ? [] : b.timesList ? b.timesList.map((t) => ({ name: 'here', forecasted_time: t, forecasted_at: b.timesList[0], u925: 10, v925: -12, u850: 12, v850: -14, u700: 12, v700: -14 })) : []; };
      if (how) { switchSection('wpc'); document.getElementById('section-wpc').classList.remove('hidden'); _currentSection = 'wpc'; } if (how === 'open') el.open = true; LAKEFX.load(how === 'far' ? 38.6 : 41.6, how === 'far' ? -90.2 : -86.3, true);
      for (let i = 0; i < 60 && (LAKEFX._state().state === 'busy' || i < 12); i++) await new Promise((r) => setTimeout(r, 100)); return { L, state: LAKEFX._state().state, rows: LAKEFX._state().d && LAKEFX._state().d.X.length, shown: !el.classList.contains('hidden'), where: el.closest('.section-panel').id }; }, how);
    const tv = await ask(p); assert.deepEqual([tv.L, tv.state, tv.rows], [[], 'off', null]); const n = await open({ width: 1180, height: 820 }, false); await n.evaluate(() => { window.currentLat = 41.6; window.currentLon = -86.3; });
    if (![10, 11, 12, 1, 2, 3, 4].includes(new Date().getUTCMonth() + 1)) { await n.close(); return 'out of season'; }
    const now = await ask(n), shut = await ask(n, 'shut'), opened = await ask(n, 'open'); await n.evaluate(() => { window.currentLat = 38.6; window.currentLon = -90.2; }); const far = await ask(n, 'far'); await n.close();
    assert.equal(now.where, 'section-wpc', 'under Forecast, Rain and snow, and not on the Now page'); assert.deepEqual([now.L, now.shown], [[], false], 'nothing on the Now page'); assert.deepEqual([shut.L, shut.shown], [[], true], 'the fold is there near a lake, and shut it asks for nothing');
    assert.deepEqual(opened.L[0], ['hrrr', 17, false, 6]); assert.deepEqual(opened.L[1].slice(0, 3), ['hrrr', 17, false], 'the air over the lake'); assert.equal(opened.rows, 17); assert.deepEqual([far.L, far.shown], [[], false], 'far from the lakes there is no fold'); return opened.L.length + ' requests, 17 hours each'; });
  await step('no errors on the page', async () => assert.deepEqual(errors, []));
  await browser.close(); const bad = results.filter((x) => !x).length; console.log((results.length - bad) + ' of ' + results.length + ' checks passed'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
