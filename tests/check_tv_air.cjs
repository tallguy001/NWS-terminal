'use strict';
/* Terminal TV, v3.203.0: what was wrong on the air on 25 December 2026, on made-up storms, players and songs.
   1. Storms. A weather summary's title goes to the storm it is about: WPC's last summary for a storm leaving New England (its real text, in
      tests/scc-pre-christmas-2026-12-25.txt) named an alert area in California "Significant Pre-Christmas Winter Storm" on Christmas Day. A chain of tide
      and surf alerts does not carry a storm along a coast to a city in the sun. Counties under a warning are counted by the warning.
   2. A camera "live from the storm" has the storm's weather in front of it: an alert in force there now, and rain, snow or wind at its airport.
   3. Cameras air one at a time over the whole screen, a couple in turn; a stream that cannot play is never shown and a spare takes its place;
      the header comes back with a tap; on a phone held upright the header stays.
   4. The news bar on the opening keeps its size with an alert crawl on (it was stretched into a slab over half the screen), and the lit channel
      button can be read on every channel.
   5. The songs are shuffled: every one once a round, never one twice running, not always the same one first.
   6. The picture is measured again when the stylesheet comes late.
   7. Words: a holiday's own name on the holiday, "tonight" once, report towns, what is falling on radar, snow showers' icon, a new alert's own words.
     node tests/check_tv_air.cjs <base url> */
const assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const { launch } = require('./lib.cjs'), { setupTV } = require('./check_tv.cjs');
const results = [], step = async (n, f) => { try { const x = await f(); results.push(true); console.log('  ok    ' + n + (x ? '  (' + x + ')' : '')); } catch (e) { results.push(false); console.log('  FAIL  ' + n + ': ' + String(e && e.message || e).slice(0, 900)); } };
const SCC = fs.readFileSync(path.join(__dirname, 'scc-pre-christmas-2026-12-25.txt'), 'utf8');

/* a small country of square counties: [id, state, lat, lon], and alerts on them: [event, ids, hours from now it starts, hours it lasts] */
function country() {
  window.storms = (C, A, scc) => {   // an event written 'River Flood Warning' is a Flood Warning for a river's forecast points
    const S = STORMZ._S, H = 36e5, now = Date.now(); S.cty = {}; S.ring = {}; S.z = {}; S.base = { geo: {}, ov: { cities: [], roads: [] } };
    const W = { 'Winter Storm Warning': [4, 'winter'], 'Lake Effect Snow Warning': [4, 'winter'], 'Winter Weather Advisory': [1, 'winter'], 'Flood Warning': [2, 'flood'], 'Flood Watch': [2, 'flood'], 'Coastal Flood Warning': [3, 'coastal'], 'Coastal Flood Advisory': [1, 'coastal'], 'High Surf Advisory': [1, 'coastal'], 'Wind Advisory': [1, 'wind'], 'High Wind Warning': [3, 'wind'] };
    C.forEach(([f, st, la, lo]) => { S.cty[f] = { f, st, la, lo, sh: { b: [lo - 0.5, la - 0.5, lo + 0.5, la + 0.5], rings: [] } }; S.ring[f] = [[[lo - 0.5, la - 0.5], [lo + 0.5, la - 0.5], [lo + 0.5, la + 0.5], [lo - 0.5, la + 0.5], [lo - 0.5, la - 0.5]]]; });
    S.d = { alerts: A.map(([e0, fips, a = -2, d = 20], i) => [e0.replace(/^River /, ''), /^River /.test(e0), fips, a, d, i]).map(([ev, river, fips, a, d, i]) => ({ id: 'a' + i, poly: null, river, ev, w: W[ev][0], fam: W[ev][1], head: '', nws: '', desc: '', instr: '', area: '', sender: 'NWS', sev: '', on: now + a * H, end: now + (a + d) * H, open: false, sent: now, wfo: '', fips, ugc: [], marine: false })), scc: (scc || []).map((s) => STORMZ._parseScc(s[0], s[1])), sfc: { lows: [], valid: now } };
    STORMZ._detect(); return S.storms.map((s) => ({ key: s.key, name: s.name, st: Object.keys(s.states).sort().join(), n: s.counties.length, warn: s.warn, watch: s.watch, adv: s.adv, scc: s.scc ? s.scc.title : '' })); };
}
const run = (pre, st, la, lo, n, dla, dlo) => Array.from({ length: n }, (_, i) => [pre + String(i).padStart(3, '0'), st, la + dla * i, lo + dlo * i]);
/* snow in the Sierra, tides from San Francisco to San Diego, floods in New York and New England, lake snow at Buffalo */
const SIERRA = run('06', 'CA', 38.4, -121.2, 8, 0.4, 0.1), COAST = run('07', 'CA', 37.6, -122.2, 9, -0.6, 0.6), SF = COAST.slice(0, 2).map((x) => x[0]), EAST = run('36', 'NY', 42.9, -78.8, 6, 0.1, 0.9).concat(run('23', 'ME', 43.6, -73.4, 6, 0.4, 0.9));
const ids = (l) => l.map((x) => x[0]);
const DAY = [['Winter Storm Warning', ids(SIERRA)], ['Coastal Flood Warning', ids(COAST)], ['Wind Advisory', SF], ['Flood Warning', ids(EAST)], ['Lake Effect Snow Warning', ['36000', '36001', '36002']]];

(async () => {
  const base = (process.argv[2] || '').replace(/\/$/, ''); if (!base) { console.log('usage: node tests/check_tv_air.cjs <base url>'); process.exit(2); }
  const browser = await launch(false), errors = [];
  /* a stand-in for YouTube's player: says it plays after 0.4 s; a stream whose id starts with X says it cannot */
  const PLAYER = `<body style="margin:0;background:#357"><script>const id=/embed\\/([\\w-]+)/.exec(location.pathname)[1];addEventListener('message',e=>{let m={};try{m=JSON.parse(e.data)}catch(x){}if(m.event==='listening'&&!window.d){d=1;const s=o=>parent.postMessage(JSON.stringify(o),'*');s({event:'onReady'});setTimeout(()=>s(id[0]==='X'?{event:'onError',info:150}:{event:'infoDelivery',info:{playerState:1}}),400)}})</script>`;
  const open = async (size, opts = {}) => {
    const p = await browser.newPage({ viewport: size, serviceWorkers: 'block' }); p.on('pageerror', (e) => errors.push(e.message));
    await p.route('**/*', async (r) => { const u = new URL(r.request().url()); if (/youtube-nocookie\.com$/.test(u.hostname)) return r.fulfill({ contentType: 'text/html', body: PLAYER });
      if (opts.slowCss && /\/tv\.css/.test(u.pathname)) await new Promise((x) => setTimeout(x, opts.slowCss));
      return u.origin === new URL(base).origin && !/^\/(p|api)\//.test(u.pathname) ? r.continue() : r.abort(); });
    if (opts.raw) return p;
    await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); await p.evaluate(setupTV); await p.evaluate(country);
    await p.evaluate(() => { TVM._CFG.evt = null; TVM._S.alerts = []; TVM._EX.spc = []; TVM._EVT.dirty = true; }); return p; };
  const p = await open({ width: 1376, height: 1000 });

  /* ---- 1. storms ---- */
  const summary = await p.evaluate(([t, at]) => { const s = STORMZ._parseScc(t, at); return { title: s.title, last: s.last, states: Object.keys(s.states).sort().join(' '), rows: s.tables.reduce((n, x) => n + x.rows.length, 0) }; }, [SCC, Date.now() - 36e5]);
  await step('a storm summary is about the states it writes of, not every word in it', async () => {
    assert.equal(summary.title, 'Significant Pre-Christmas Winter Storm'); assert.equal(summary.last, true, 'it says it is the last one'); assert.ok(summary.rows > 60, 'its tables are read');
    for (const s of ['NY', 'ME', 'VT', 'MI', 'NC']) assert.ok(summary.states.split(' ').includes(s), s + ' is in it'); for (const s of ['CA', 'NV', 'AZ', 'WA', 'OR']) assert.ok(!summary.states.split(' ').includes(s), s + ' is not in it: "southwest" is a direction, and Washington is a town in North Carolina');
    const reg = await p.evaluate(() => { const f = (x) => Object.keys(STORMZ._parseScc('SCCNS1\nStorm Summary Number 2 for Test Storm\n\n...Lead...\n\n' + x + '\n', 1).states).sort().join(' '); return [f('Winter Storm Warnings are in effect across the Southwest and the Sierra Nevada.'), f('Snow will spread from southwest to northeast.'), f('Flood Watches are in effect for West Virginia.'), f('Flood Watches are in effect for Arkansas.'), f('Heavy snow in Washington, D.C. this morning.')]; });
    assert.deepEqual(reg, ['AZ CA NM NV UT', '', 'WV', 'AR', 'DC']); return summary.states; });
  let L = await p.evaluate(([c, a, s]) => storms(c, a, s), [SIERRA.concat(COAST, EAST), DAY, [[SCC, Date.now() - 36e5]]]);
  await step('its title names no storm it is not about, and none once it is the last', async () => {
    const east = L.find((s) => /ME/.test(s.st)), west = L.find((s) => /CA/.test(s.st)); assert.ok(east && west, JSON.stringify(L));
    assert.equal(west.scc, '', 'California has no summary'); assert.match(west.name, /^Winter storm, California$/); assert.equal(east.scc, 'Significant Pre-Christmas Winter Storm', 'New England keeps its text and totals'); assert.doesNotMatch(east.name, /Christmas/); return west.name + '; ' + east.name; });
  await step('while WPC is still writing, its title is the storm\u2019s name, until the day in it comes', async () => {
    const go = (when) => p.evaluate(([c, a, t, when]) => { const D = Date, now = new D(when).getTime(); class F extends D { constructor(...x) { super(...(x.length ? x : [now])); } static now() { return now; } } window.Date = F; try { return storms(c, a, [[t, now - 36e5]]).map((s) => s.name); } finally { window.Date = D; } },
      [EAST, [['Flood Warning', ids(EAST)], ['Lake Effect Snow Warning', ['36000', '36001', '36002']]], SCC.replace(/This will be the last Storm Summary[\s\S]*?information\./, 'The next storm summary will be issued at 10 PM.'), when]);
    assert.deepEqual(await go('2026-12-24T12:00:00'), ['Significant Pre-Christmas Winter Storm']); const n = (await go('2026-12-25T12:00:00'))[0]; assert.doesNotMatch(n, /Christmas/); return 'on the 24th by its title, on the 25th "' + n + '"'; });
  await step('tide and surf alerts do not carry a storm down the coast', async () => {
    const west = L.filter((s) => /CA/.test(s.st)); assert.equal(west[0].n, SIERRA.length + 3, 'the snow, the two coastal counties with wind of their own, and the one beside them: ' + JSON.stringify(west));
    const only = await p.evaluate(([c, a]) => storms(c, a), [COAST, [['Coastal Flood Warning', ids(COAST)]]]); assert.deepEqual(only.map((s) => s.name), ['Coastal flooding, California'], 'a coast with nothing but high tides is called that'); return west[0].n + ' counties'; });
  await step('nor do river floods, days after the rain, make one storm of a whole coast', async () => {
    const SOUTH = run('12', 'FL', 36, -79.2, 16, -0.45, -0.2), all = SIERRA.concat(EAST, run('34', 'NJ', 42.2, -78.6, 13, -0.45, 0), SOUTH), riv = SOUTH.concat(all.filter((x) => x[1] === 'NJ'));
    const r = await p.evaluate(([c, a]) => storms(c, a), [all, [['Lake Effect Snow Warning', ids(EAST).slice(0, 6)], ['Winter Weather Advisory', ids(EAST).slice(6)], ['River Flood Warning', ids(riv)]]]);
    const plain = await p.evaluate(([c, a]) => storms(c, a), [all, [['Lake Effect Snow Warning', ids(EAST).slice(0, 6)], ['Winter Weather Advisory', ids(EAST).slice(6)], ['Flood Warning', ids(riv)]]]); assert.match(plain[0].st, /FL/, 'the same counties under floods from rain on the ground do chain, so the check means something');
    assert.equal(r.length, 1, JSON.stringify(r)); assert.doesNotMatch(r[0].st, /FL/, 'Florida\u2019s rivers are not in Buffalo\u2019s snow'); assert.match(r[0].name, /^(Lake-effect snow|Winter storm), /); assert.ok(r[0].n <= 16, r[0].n + ' counties'); return r[0].name + ', ' + r[0].n + ' counties'; });
  await p.evaluate(([c, a, s]) => storms(c, a, s), [SIERRA.concat(COAST, EAST), DAY, [[SCC, Date.now() - 36e5]]]);
  await step('counties under a warning are counted by the warning', async () => { const e = L.find((s) => /ME/.test(s.st)); assert.equal(e.warn, 12, 'flood warnings count'); assert.equal(e.watch + e.adv, 0); });

  /* ---- 2. which cameras ---- */
  await step('"live from the storm" is a camera with the storm in front of it', async () => {
    const got = await p.evaluate(async ([c, a]) => {
      storms(c, a.filter((x) => x[0] !== 'Flood Warning').concat([['Flood Warning', a.find((x) => x[0] === 'Flood Warning')[1].filter((f) => f !== '23005')], ['Winter Storm Warning', ['23005'], 6, 12]])); const S = STORMZ._S, now = Date.now(), ob = (id, la, lo, wx, gust, min = 20) => ({ id, name: id, la, lo, t: now - min * 60000, tf: 30, kt: 10, gust: gust ? gust / 1.15078 : null, pk: null, slp: null, wx, cover: 'OVC' });
      const cam = (vid, town, la, lo) => ({ src: 'yt', id: vid, vid, title: vid, town, lat: la, lon: lo, live: true, channel: 'C' });
      const cams = { NY: [cam('buffalo1', 'Buffalo, NY', 42.9, -78.8), cam('buffalo2', 'Buffalo, NY', 42.92, -78.81), cam('rochester', 'Rochester, NY', 43, -77.9), cam('dry', 'Dry Hill, NY', 43.4, -74.3)], CA: [cam('sandiego', 'San Diego, CA', 32.8, -117.4), cam('snowy', 'Truckee, CA', 39.4, -120.6)], ME: [cam('later', 'Later, ME', 45.6, -68.9), cam('oldnews', 'Old Report, ME', 43.6, -73.4)] };
      CAMS.tvState = async (ab) => cams[ab] || []; const OBS = [ob('KBUF', 42.94, -78.73, 'SN BLSN', 51), ob('KROC', 43.1, -77.7, '-SN', null), ob('KDRY', 43.4, -74.3, '', 12), ob('KSAN', 32.73, -117.17, '', 8), ob('KTRK', 39.32, -120.6, '+SN', 30), ob('KLAT', 45.6, -68.9, 'SN', null), ob('KOLD', 43.6, -73.4, 'RA', null, 140)];
      const out = {}; for (const st of S.storms) { S.z[st.key] = { d: { obs: OBS }, at: { obs: now }, err: {}, busy: {}, fc: {} }; out[st.name] = (await STORMZ.tv.cams(st, 6)).map((x) => [x.c.title, x.ev, x.ob.wx]); } return out; }, [SIERRA.concat(COAST, EAST), DAY]);
    const w = got['Winter storm, California'], e = Object.entries(got).find(([k]) => /New York|Maine/.test(k))[1];
    assert.deepEqual(w, [['snowy', 'Winter Storm Warning', '+SN']], 'not San Diego in the sun under a tide alert'); assert.deepEqual(e.map((x) => x[0]), ['buffalo1', 'rochester', 'buffalo2'], 'the heaviest first, a second camera in a town last; not where it is dry, not under an old report'); assert.deepEqual(e[0], ['buffalo1', 'Lake Effect Snow Warning', 'SN BLSN']); return e.map((x) => x[0]).join(', '); });

  /* ---- 3. one at a time ---- */
  const cams = (list, o) => p.evaluate(([list, o]) => { CAMS.tvLive = async () => list.map((x, i) => ({ c: { src: 'yt', id: 'yt-' + x, vid: x, title: 'Camera ' + x, town: 'Oconomowoc, WI', lat: 43.1, lon: -88.5, live: true, channel: 'Channel ' + x }, d: i + 0.5 })); TVM._S.camRot = 0; TVM._S.paused = false; TVM._CFG.seg = 'cams'; TVM._CFG.mode = o && o.mode || 'local'; TVM.go(); window._seq = TVM._S.seq; }, [list, o || {}]).then(() => p.waitForFunction(() => { const C = TVM._cam._C(); return C && C.my === window._seq; }, null, { timeout: 10000 }));
  const seen = () => p.evaluate(() => { const b = document.querySelector('#tvEl .tv-cam1'), C = TVM._cam._C(), on = b && [...b.querySelectorAll('.cam-f.on')], r = b && b.getBoundingClientRect(), f = on && on[0] && on[0].getBoundingClientRect(), t = document.querySelector('#tvEl .tv-c').getBoundingClientRect(), cr = document.querySelector('#tvEl .tv-tick').getBoundingClientRect(), hd = getComputedStyle(document.querySelector('#tvEl .tv-modes'));
    return { cam: b && b.dataset.cam, on: on && on.length, frames: b ? b.querySelectorAll('iframe').length : 0, box: r && [r.left - t.left, r.top - t.top, r.width - t.width, cr.top - r.bottom].map(Math.round), fill: f && r && [f.width >= r.width - 1, f.height >= r.height - 1], cap: b && b.querySelector('.cam-t b') && b.querySelector('.cam-t b').textContent, by: b && b.querySelector('.cam-by').textContent, left: C && C.left, want: C && C.want, tabs: hd.opacity, full: document.getElementById('tvEl').classList.contains('camfull'), dur: TVM._S.dur }; });
  const until = async (f, ms = 12000) => { const t = Date.now(); for (;;) { const v = await seen(); if (f(v)) return v; if (Date.now() - t > ms) throw new Error('still ' + JSON.stringify(v)); await p.waitForTimeout(150); } };
  await step('one camera fills the screen, edge to edge above the ticker', async () => {
    await p.evaluate(() => { TVM._CFG.fast = false; }); await cams(['A1', 'B2', 'C3']); const v = await until((x) => x.on === 1); assert.deepEqual(v.box.slice(0, 3), [0, 0, 0], 'the box is the whole picture'); assert.ok(v.box[3] >= -2 && v.box[3] <= 2, 'down to the ticker: ' + v.box[3]); assert.deepEqual(v.fill, [true, true]);
    assert.equal(v.cap, 'Camera A1'); assert.equal(v.by, 'Channel A1 on YouTube'); assert.equal(v.tabs, '0', 'the header gives way'); assert.ok(v.full); assert.equal(v.want, 2, 'a couple of them'); assert.ok(v.dur > 28000 && v.dur < 40000, 'time for both: ' + v.dur); });
  await step('a tap brings the header and the controls back over it', async () => { await p.mouse.click(600, 500); await p.waitForTimeout(150); assert.equal((await seen()).tabs, '1'); await p.evaluate(() => { document.querySelector('#tvEl .tv-ctl').classList.remove('on'); document.getElementById('tvEl').classList.remove('ctl-up'); }); assert.equal((await seen()).tabs, '0'); });
  await step('then the next one, and a stream that cannot play is never shown', async () => {
    await cams(['A1', 'X9', 'C3', 'D4']); await until((x) => x.cam === 'yt-A1'); await p.evaluate(() => { TVM._cam._C().left = 6000; }); const shown = [];
    const v = await until((x) => { if (x.cam && !shown.includes(x.cam)) shown.push(x.cam); return x.cam === 'yt-C3'; }, 15000); assert.deepEqual(shown, ['yt-A1', 'yt-C3']); await p.waitForTimeout(1100); assert.equal((await seen()).frames, 1, 'and only one is on: the last one\u2019s player is gone'); assert.equal(v.cap, 'Camera C3'); return shown.join(' then '); });
  await step('Pause holds the camera on air', async () => { await cams(['A1', 'B2']); await until((x) => x.on === 1); const a = await p.evaluate(() => { TVM._S.paused = true; return TVM._cam._C().left; }); await p.waitForTimeout(1200); assert.equal((await seen()).left, a); await p.evaluate(() => { TVM._S.paused = false; }); });
  await step('with no stream that plays the show moves on, and the header is back', async () => { await cams(['X1', 'X2']); await p.evaluate(() => { TVM._CFG.seg = ''; }); await until((x) => !x.full && !x.cam, 15000); assert.equal((await seen()).tabs, '1'); });
  await step('the Cameras channel stays for three', async () => { await cams(['A1', 'B2', 'C3', 'D4'], { mode: 'cams' }); assert.equal((await until((x) => x.on === 1)).want, 3); await p.evaluate(() => { TVM._CFG.mode = 'local'; }); });
  for (const [w, h] of [[1920, 1080], [844, 390], [390, 844], [1032, 1376]]) await step('at ' + w + ' by ' + h, async () => { await p.setViewportSize({ width: w, height: h }); await cams(['A1', 'B2']); const v = await until((x) => x.on === 1); await p.waitForTimeout(900);
    const g = await p.evaluate(() => { const b = document.querySelector('#tvEl .tv-cam1').getBoundingClientRect(), c = document.querySelector('.cam-cap').getBoundingClientRect(), y = document.querySelector('.cam-by').getBoundingClientRect(); return { inside: c.left >= b.left - 1 && c.right <= b.right + 1 && c.bottom <= b.bottom + 1, apart: c.right <= y.left || c.bottom <= y.top || y.bottom <= c.top, up: document.getElementById('tvEl').classList.contains('upright') }; });
    assert.ok(g.inside, 'the name is on the picture'); assert.ok(g.apart, 'and off the credit'); assert.equal(v.tabs, g.up ? '1' : '0', 'upright the header stays'); assert.ok(v.fill[0], 'side to side'); if (!g.up) assert.ok(v.fill[1], 'and top to bottom'); });

  /* ---- 4. the news bar and the channel buttons ---- */
  for (const [w, h] of [[1376, 1000], [1180, 820], [1920, 1080], [844, 390], [820, 1180], [390, 844]]) await step('the news bar on the opening keeps its size with a crawl on, at ' + w + ' by ' + h, async () => {
    await p.setViewportSize({ width: w, height: h }); const r = await p.evaluate(() => { TVM._CFG.seg = 'open'; const t = document.getElementById('tvEl'), out = {}; t.dataset.seg = 'open'; let el = t.querySelector('.tv-moment'); if (!el) { el = document.createElement('div'); el.className = 'tv-moment'; el.innerHTML = '<b></b><span></span>'; t.querySelector('.tv-c').insertBefore(el, t.querySelector('.tv-crawl')); }
      el.hidden = false; el.classList.add('in'); el.querySelector('b').textContent = '2:30 PM'; el.querySelector('span').textContent = 'A 51 mph gust at Buffalo'; const k = t.querySelector('.tv-c').getBoundingClientRect(); [['plain', []], ['crawl', ['has-crawl']], ['warned', ['has-crawl', 'warning-feed']]].forEach(([n, c]) => { t.classList.remove('has-crawl', 'warning-feed'); c.forEach((x) => t.classList.add(x)); const b = el.getBoundingClientRect(), s = el.querySelector('span').getBoundingClientRect(); out[n] = { h: Math.round(b.height / (k.width / t.querySelector('.tv-c').offsetWidth)), in: s.right <= k.right + 1 && b.left >= k.left - 1 && b.bottom <= k.bottom }; }); t.classList.remove('has-crawl', 'warning-feed'); el.hidden = true; return out; });
    for (const n of Object.keys(r)) { assert.ok(r[n].h < 130, n + ': ' + r[n].h + ' px high'); assert.ok(r[n].in, n + ': off the edge'); } return Object.values(r).map((x) => x.h).join(', ') + ' px'; });
  await step('the lit channel button can be read on every channel', async () => {
    await p.setViewportSize({ width: 1376, height: 1000 }); const lum = (c) => { const v = c.match(/[\d.]+/g).slice(0, 3).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; }, out = [];
    for (const m of ['local', 'national', 'storm', 'chase', 'cams']) { const [c, b, n] = await p.evaluate((m) => { TVM._CFG.mode = m; TVM._mark(); const x = document.querySelector('.tv-modes [aria-pressed="true"]'), g = getComputedStyle(x); return [g.color, g.backgroundColor, x.textContent]; }, m); const [x, y] = [lum(c), lum(b)].sort((p, q) => q - p), k = (x + 0.05) / (y + 0.05); assert.ok(k >= 4.5, n + ': ' + c + ' on ' + b + ', ' + k.toFixed(1) + ' to 1'); assert.equal(b, 'rgb(255, 200, 61)', n + ' is gold'); out.push(n + ' ' + k.toFixed(1)); }
    await p.evaluate(() => { TVM._CFG.mode = 'local'; TVM._mark(); }); return out.join(', '); });
  await step('"Coming up" stands clear of "Why now"', async () => { const g = await p.evaluate(() => { const n = document.querySelector('#tvEl .tv-next'), w = document.querySelector('#tvEl .tv-why'); n.querySelector('b').textContent = 'Where it is raining now'; n.classList.add('on'); w.textContent = 'Every time round'; const a = n.querySelector('b').getBoundingClientRect(), b = w.getBoundingClientRect(); n.classList.remove('on'); return [a.bottom, b.top]; }); assert.ok(g[0] <= g[1] + 0.5, g.join(' over ')); });

  /* ---- 5. music ---- */
  await step('the songs are shuffled: each once a round, none twice running, not always the same one first', async () => {
    const r = await p.evaluate(() => { const M = TVM._music, T = M._tracks, real = T.slice(), first = {}; T.length = 0; for (let i = 0; i < 6; i++) T.push('s' + i); let twice = 0, whole = true, orders = {};
      for (let v = 0; v < 60; v++) { M._M.order = []; M._M.last = undefined; const a = []; for (let i = 0; i < 18; i++) a.push(M._pick()); first[a[0]] = 1; for (let i = 1; i < 18; i++) if (a[i] === a[i - 1]) twice++; for (let k = 0; k < 3; k++) { const o = a.slice(k * 6, k * 6 + 6); if (new Set(o).size !== 6) whole = false; orders[o.join()] = 1; } if (v && a[0] === window._f0) twice++; window._f0 = a[0]; }
      T.length = 0; T.push('one'); M._M.order = []; const alone = [M._pick(), M._pick()]; T.length = 0; real.forEach((x) => T.push(x)); M._M.order = []; M._M.last = undefined; localStorage.removeItem('tv_first'); return { twice, whole, firsts: Object.keys(first).length, orders: Object.keys(orders).length, alone, real }; });
    assert.equal(r.twice, 0); assert.ok(r.whole, 'every song once a round'); assert.equal(r.firsts, 6); assert.ok(r.orders > 100, r.orders + ' orders in 180 rounds'); assert.deepEqual(r.alone, ['one', 'one']); assert.ok(r.real.includes('/music/in-no-rush.mp3') && r.real.includes('/music/tv-jazz-2.mp3')); return r.orders + ' orders in 180 rounds'; });

  /* ---- 7. words ---- */
  await step('words: the holiday on the day, tonight once, report towns, what is falling', async () => {
    const r = await p.evaluate(() => { const H = 36e5, now = Date.now(), per = (n, d, a, b) => ({ name: n, isDaytime: d, startTime: new Date(now + a * H).toISOString(), endTime: new Date(now + b * H).toISOString(), temperature: 35, shortForecast: 'Snow Showers' });
      const t = TVM._words, o = window._nowObs, was = o.desc, wt = o.x.obsT; o.x.obsT = now - 6e5; const tease = {}; ['Light Snow', 'Light Rain', 'Cloudy'].forEach((d) => { o.desc = d; tease[d] = t.tease({ id: 'radar' }); }); o.desc = was; o.x.obsT = wt;
      return { day: t.pname(per('Christmas Day', true, -5, 3)), eve: t.pname(per('Christmas Night', false, -1, 9)), next: t.pname(per('New Year\u2019s Day', true, 20, 32)), fri: t.pname(per('Friday Night', false, 30, 42)), towns: ['3 S AKRON', '1 nw williamsville', 'Buffalo', '2 S Weed'].map(t.town), once: TVM._script.air('Snow now, heaviest until 7 PM tonight, ending around 1 AM tonight; about 7.5 inches of snow in all.', 't'), kept: TVM._script.air('Rain until 9 PM tonight. A freeze by 2 AM tonight.', 't'), tease }; });
    assert.deepEqual([r.day, r.eve, r.next, r.fri], ['today', 'tonight', 'New Year\u2019s Day', 'Friday night']); assert.deepEqual(r.towns, ['3 mi S of Akron', '1 mi NW of Williamsville', 'Buffalo', '2 mi S of Weed']);
    assert.equal(r.once, 'Snow now, heaviest until 7 PM tonight, ending around 1 AM; about 7.5 inches of snow in all.'); assert.equal(r.kept, 'Rain until 9 PM tonight. A freeze by 2 AM tonight.');
    assert.equal(r.tease['Light Snow'], 'Where it is snowing now'); assert.equal(r.tease['Light Rain'], 'Where it is raining now'); assert.notEqual(r.tease.Cloudy, 'Where it is raining now'); });
  await step('snow showers have the snow icon, and rain and snow showers the mixed one', async () => { const r = await p.evaluate(() => ['Snow Showers And Blowing Snow', 'Chance Snow Showers', 'Rain And Snow Showers', 'Chance Rain Showers', 'Rain Showers then Snow Showers'].map((t) => { const h = TVM._words.icon(t); return (/wk-snow/.test(h) ? 'snow' : '') + (/wk-rain/.test(h) ? 'rain' : ''); })); assert.deepEqual(r, ['snow', 'snow', 'snowrain', 'rain', 'snowrain']); });
  await step('a new alert says where, what it can do and what to do, and its hour once', async () => {
    await p.evaluate(() => { const now = Date.now(), a = { id: 'lf', event: 'Lakeshore Flood Advisory', headline: '', ends: now + 15 * 36e5, onset: now - 36e5, sent: now - 18e5, area: 'Northern Erie', desc: '* WHAT...Minor lakeshore flooding.\n\n* WHERE...Erie county.\n\n* WHEN...Until 7 AM EST Saturday.\n\n* IMPACTS...Some water on low lying roads and property along the\nlakeshore.', inst: 'Residents on or near the shore should take appropriate action to\nprotect property from rising water levels.' };
      TVM._S.bul = { key: 'x', kind: 'alert', t: now - 18e5, exp: a.ends, title: a.event, alert: a, rel: { over: true, mi: 0 } }; TVM._CFG.seg = ''; TVM._S.paused = true; const st = document.querySelector('#tvEl .tv-stage'); return TVM._segs().filter((s) => s.id === 'bulletin')[0].show(st, document.querySelector('#tvEl .tv-rail')); });
    const t = await p.evaluate(() => document.querySelector('#tvEl .bl').innerText.replace(/\s+/g, ' ')); assert.match(t, /Minor lakeshore flooding/); assert.match(t, /Erie county/i); assert.match(t, /low lying roads/); assert.match(t, /Residents on or near the shore/); assert.doesNotMatch(t, /EST/); assert.equal((t.match(/until/gi) || []).length, 1); });
  await p.close();

  /* ---- 6. a late stylesheet ---- */
  await step('the picture is measured again when the stylesheet comes after the script', async () => {
    const q = await open({ width: 390, height: 844 }, { raw: true, slowCss: 2500 }); await q.goto(base + '/#tv&loc=Oconomowoc%2C%20WI&music=0&voice=0', { waitUntil: 'domcontentloaded' }); await q.waitForFunction(() => { const e = document.getElementById('tvEl'); return e && getComputedStyle(e).position === 'fixed'; }, null, { timeout: 20000 }); await q.waitForTimeout(400);
    const g = await q.evaluate(() => { const r = document.querySelector('#tvEl .tv-c').getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height), innerHeight]; }); await q.close(); assert.ok(g[1] >= g[2] - 215 && g[0] >= 0 && g[0] + g[1] <= g[2] + 1, g.join()); const c = Math.abs(g[0] + g[1] / 2 - g[2] / 2); assert.ok(c <= 1, 'and in the middle: ' + g.join()); return g[1] + ' of ' + g[2]; });
  await step('no errors on the page', async () => assert.deepEqual(errors, []));
  await browser.close(); const bad = results.filter((x) => !x).length; console.log((results.length - bad) + ' of ' + results.length + ' checks passed'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
