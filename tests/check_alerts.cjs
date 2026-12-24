'use strict';
/* How fast a new warning, watch and discussion reach every screen (v3.172.0).

     node tests/check_alerts.cjs <site>            a made-up mesoscale discussion, tornado watch and tornado warning over Oconomowoc, issued one after
                                                   another while seven screens are open: a place's own page, Severe live, the US map, Storms, the radar,
                                                   a state's map and Terminal TV. Each is timed from the moment the weather wire has it.
   Only the alert lists are made up (IEM's and the NWS feed's); everything else a screen draws comes from its own source as usual. The NWS feed's copy
   comes FEED seconds after the wire's, as it does in life. Then the feed takes the warning down while the wire still has it: it must go and stay gone.
   Until v3.172.0 the page of a place took up to 15 minutes. */
const { launch } = require('./lib.cjs');
const BASE = process.argv[2] || 'http://127.0.0.1:8000', FEED = 40, LIMIT = 24, FEED_LIMIT = 38;   // seconds: the wire is looked at every 15 and the NWS feed every 30, and a screen needs a moment to draw
const LA = 43.1117, LO = -88.4993, PLACE = 'Oconomowoc, WI', MIN = 60000;
const p2 = n => ('0' + n).slice(-2), iso = t => new Date(t).toISOString().replace('.000', ''), stampZ = t => { const d = new Date(t); return d.getUTCFullYear() + p2(d.getUTCMonth() + 1) + p2(d.getUTCDate()) + p2(d.getUTCHours()) + p2(d.getUTCMinutes()); };
const vt = t => stampZ(t).slice(2, 8) + 'T' + stampZ(t).slice(8) + 'Z', cst = t => { const d = new Date(t - 6 * 36e5), h = d.getUTCHours(); return (h % 12 || 12) + p2(d.getUTCMinutes()) + ' ' + (h < 12 ? 'AM' : 'PM') + ' CST'; };
const at = {};   // when each thing is on the wire, on the feed and taken down; nothing until it is set
const on = k => at[k] && Date.now() >= at[k];
const floor = t => Math.floor(t / MIN) * MIN;
const box = (a, b, c, d) => [[a, b], [a, d], [c, d], [c, b], [a, b]];
const TORG = box(-88.8, 42.95, -88.25, 43.3), MDG = box(-90.5, 42.2, -87.6, 44.4), WAG = box(-90.8, 42.0, -87.4, 44.0);
let T = 0, W = 0, M = 0;   // the minute each was issued
const PID = () => stampZ(T) + '-KMKX-WFUS53-TORMKX', MPID = () => stampZ(M) + '-KWNS-ACUS11-SWOMCD';
const END = () => T + 45 * MIN;
const torText = () => ['000 ', 'WFUS53 KMKX ' + stampZ(T).slice(6), 'TORMKX', 'WIC055-133-' + stampZ(END()).slice(6) + '-', '/O.NEW.KMKX.TO.W.9901.' + vt(T) + '-' + vt(END()) + '/', '', 'BULLETIN - EAS ACTIVATION REQUESTED', 'Tornado Warning', 'National Weather Service Milwaukee/Sullivan WI',
  cst(T) + ' ' + new Date(T - 6 * 36e5).toUTCString().replace(/^(\w{3}), (\d\d) (\w{3}) (\d{4}).*/, (m, a, b, c, d) => a + ' ' + c + ' ' + +b + ' ' + d), '', 'The National Weather Service in Milwaukee/Sullivan has issued a', '', '* Tornado Warning for...', '  Northeastern Jefferson County in southeastern Wisconsin...', '  Western Waukesha County in southeastern Wisconsin...', '', '* Until ' + cst(END()) + '.', '',
  '* At ' + cst(T) + ', a severe thunderstorm capable of producing a tornado', '  was located over Concord, moving east at 35 mph.', '', '  HAZARD...Tornado.', '', '  SOURCE...Radar indicated rotation.', '', '* Locations impacted include...', '  Oconomowoc, Hartland and Delafield.', '', 'PRECAUTIONARY/PREPAREDNESS ACTIONS...', '', 'TAKE COVER NOW! This is a made-up warning for a test.', '', '&&', '', 'LAT...LON 4295 8880 4330 8880 4330 8825 4295 8825',
  'TIME...MOT...LOC ' + stampZ(T).slice(8) + 'Z 270DEG 30KT 4307 8860', '', 'TORNADO...RADAR INDICATED', 'MAX HAIL SIZE...1.00 IN', '', '$$', ''].join('\n');
const mdText = () => ['ACUS11 KWNS ' + stampZ(M).slice(6), 'SWOMCD', 'SPC MCD ' + stampZ(M).slice(6), 'WIZ000-', '', 'Mesoscale Discussion 9902', 'NWS Storm Prediction Center Norman OK', '', 'Areas affected...Southern Wisconsin', '', 'Concerning...Severe potential...Watch likely ', '', 'Valid ' + stampZ(M).slice(6) + 'Z', '', 'Probability of Watch Issuance...80 percent', '', 'SUMMARY...A made-up discussion for a test.', '', '$$'].join('\n');
const props = (id, event, sent, end, x) => Object.assign({ id, '@id': 'https://api.weather.gov/alerts/' + id, areaDesc: 'Waukesha, WI', geocode: { UGC: ['WIC133', 'WIC055'], SAME: ['055133', '055055'] }, sent: iso(sent), effective: iso(sent), onset: iso(sent), expires: iso(end), ends: iso(end), status: 'Actual', messageType: 'Alert', severity: 'Severe', certainty: 'Observed', urgency: 'Immediate', event, senderName: 'NWS Milwaukee/Sullivan WI', headline: event + ' issued', description: 'Test.', instruction: 'Test.', response: 'Shelter', parameters: {}, references: [] }, x);
const poly = r => ({ type: 'Polygon', coordinates: [r] });
const feedTor = () => ({ type: 'Feature', id: 'https://api.weather.gov/alerts/urn:test:tor', geometry: poly(TORG), properties: props('urn:test:tor', 'Tornado Warning', T, END(), { severity: 'Extreme', description: torText().split('\n\n').slice(3, 9).join('\n\n'), parameters: { VTEC: ['/O.NEW.KMKX.TO.W.9901.' + vt(T) + '-' + vt(END()) + '/'], tornadoDetection: ['RADAR INDICATED'], maxHailSize: ['1.00'], AWIPSidentifier: ['TORMKX'] } }) });
const feedWat = () => ({ type: 'Feature', id: 'https://api.weather.gov/alerts/urn:test:watch', geometry: null, properties: props('urn:test:watch', 'Tornado Watch', W, W + 5 * 36e5, { parameters: { VTEC: ['/O.NEW.KMKX.TO.A.0903.' + vt(W) + '-' + vt(W + 5 * 36e5) + '/'], AWIPSidentifier: ['WCNMKX'] } }) });
const base = () => { const n = floor(Date.now()); return [{ type: 'Feature', id: 'urn:test:wind', geometry: null, properties: props('urn:test:wind', 'High Wind Warning', n - 60 * MIN, n + 9 * 36e5, { geocode: { UGC: ['MTC013'], SAME: ['030013'] }, areaDesc: 'Cascade, MT', senderName: 'NWS Great Falls MT' }) }]; };
const mine = () => [on('watchFeed') && feedWat(), on('warnFeed') && !on('warnDown') && feedTor()].filter(Boolean);
const J = (r, o) => r.fulfill({ status: 200, contentType: 'application/geo+json', headers: { 'access-control-allow-origin': '*' }, body: typeof o === 'string' ? o : JSON.stringify(o) }), FC = l => ({ type: 'FeatureCollection', features: l });
const asked = {};
async function stage(ctx) {
  const seen = (k, r) => { const s = asked[k] || (asked[k] = []); s.push(Date.now()); return r; };
  await ctx.route(/mesonet\.agron\.iastate\.edu\/geojson\/sbw\.geojson/, r => J(seen('wire', r), FC(on('warnWire') ? [{ type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: [[TORG]] }, properties: { status: 'NEW', phenomena: 'TO', significance: 'W', wfo: 'MKX', eventid: 9901, issue: iso(T), expire: iso(END()), expire_utc: iso(END()), product_id: PID(), href: 'https://mesonet.agron.iastate.edu/' } }] : [])));
  await ctx.route(/mesonet\.agron\.iastate\.edu\/api\/1\/nwstext\//, r => r.fulfill({ status: 200, contentType: 'text/plain', headers: { 'access-control-allow-origin': '*' }, body: /SWOMCD/.test(r.request().url()) ? mdText() : torText() }));
  await ctx.route(/api\/1\/nws\/spc_mcd\.geojson/, r => J(r, FC(on('md') ? [{ type: 'Feature', geometry: poly(MDG), properties: { product_id: MPID(), year: 2026, num: 9902, issue: iso(M), expire: iso(M + 2 * 36e5), watch_confidence: 80, concerning: 'SEVERE POTENTIAL...WATCH LIKELY' } }] : [])));
  await ctx.route(/api\/1\/nws\/wpc_mpd\.geojson/, r => J(r, FC([])));
  await ctx.route(/api\/1\/spc_watch_outline\.geojson/, r => J(r, FC(on('watch') ? [{ type: 'Feature', geometry: { type: 'MultiPolygon', coordinates: [[WAG]] }, properties: { sel: 'SEL3', utc_issued: iso(W), utc_expired: iso(W + 5 * 36e5), type: 'TOR', num: 903 } }] : [])));
  await ctx.route(/\/p\/nwsmap\/(eventdriven\/rest\/services\/WWA|vector\/rest\/services\/outlooks\/spc_mesoscale)/, r => J(r, { features: [] }));   // NOAA's map service in one of its empty minutes
  await ctx.route(/api\.weather\.gov\/alerts/, r => { const u = r.request().url();
    if (/\/alerts\/active\?point=/.test(u)) return J(seen('point', r), FC(mine()));
    if (/\/alerts\/active\?/.test(u)) return J(seen('list', r), FC(/event=/.test(u) ? mine().filter(f => f.properties.event === 'Tornado Warning') : base().concat(mine())));
    const l = mine(); if (on('warnDown')) l.push({ type: 'Feature', id: 'urn:test:can', geometry: null, properties: props('urn:test:can', 'Tornado Warning', at.warnDown, END(), { messageType: 'Cancel', references: [{ identifier: 'urn:test:tor', sent: iso(T) }] }) }); return J(seen('since', r), FC(l)); });
  await ctx.route(/\/api\/nws\//, async r => { const u = new URL(r.request().url()), path = u.pathname.replace('/api/nws', '') + u.search;   // TV's own route on the live site
    if (/^\/alerts\/active\?point=/.test(path)) return J(r, FC(mine()));
    try { const x = await fetch('https://api.weather.gov' + path, { headers: { 'User-Agent': 'NWSTerminal tests', Accept: /products/.test(path) ? 'application/ld+json' : 'application/geo+json' } }); return r.fulfill({ status: x.status, contentType: x.headers.get('content-type') || 'application/json', body: await x.text() }); } catch (e) { return r.fulfill({ status: 502, body: '{}' }); } });
}
/* Each screen: its address, when it is ready, and what is on it: [warning, watch, discussion], each true once a person can see it (null: not shown there). */
const q = encodeURIComponent(PLACE);
const SCREENS = [
  ['A place\'s page', '/#loc=' + q, () => !!document.querySelector('#resultsEl:not(.hidden) #currentText'), () => { const t = document.getElementById('alertsContainer').textContent; return [/Tornado Warning/.test(t), /Tornado Watch/.test(t), null]; }],
  ['Severe', '/#severe', () => typeof SEVERE !== 'undefined' && SEVERE.on() && SEVERE._map.a && SEVERE._map.a._ok && !!SEVL._S.at.warn && SEVERE._D.ready, () => { const m = SEVERE._map.a, on = l => m.queryRenderedFeatures({ layers: [l] }).length > 0; if (m.getZoom() > 5) m.jumpTo({ center: [-89, 43], zoom: 5 });   // v3.174.0: the portal: on its list and drawn on its map
    return [/Tornado, radar indicated/.test((document.querySelector('.sp-in') || {}).textContent || '') && on('warnf'), on('watchf'), on('mdf')]; }],
  ['The US map', '/#us', () => !!USNOW.warnings() && !!document.querySelector('#homeEl svg'), () => { const h = document.getElementById('homeEl'); return [!!h.querySelector('[aria-label="Tornado Warning"]') && /Tornado warning/i.test((h.querySelector('.ev-list') || {}).textContent || ''), null, null]; }],
  ['Storms', '/#storms', () => STORMZ._S.d.alerts && !!document.querySelector('#stormEl svg'), () => { const t = document.getElementById('stormEl').textContent; return [/Tornado Warning/.test(t), null, null]; }],
  ['The radar', '/#loc=' + q + '&s=radar', () => !!document.querySelector('#hrMap-radar .hr-stage img, #hrMap-radar .hr-stage canvas'), () => [!!document.querySelector('#hrMap-radar .hr-warn [aria-label="Tornado Warning"]'), null, null]],
  ['A state\'s map', '/#state=WI', () => !!document.querySelector('.zm-rail, #zoneEl svg, .zm-stage svg'), () => { const t = document.body.innerText; return [/Tornado Warning/i.test(t), /Tornado Watch/i.test(t), null]; }],
  ['Terminal TV', '/#tv&edition=day&loc=' + q, () => !!document.querySelector('#tvEl[data-seg]') && TVM._S.alertsAt > 0 && TVM._LIVE.at > 0, () => { const e = document.getElementById('tvEl'), seg = e.getAttribute('data-seg'), t = e.textContent; return [/^(alert|tornado)$/.test(seg) && /Tornado Warning/.test(t), /Tornado Watch/.test((e.querySelector('.tv-crawl') || {}).textContent || '') || (seg === 'bulletin' && /Tornado Watch 903/.test(t)), seg === 'bulletin' && /mesoscale discussion 9902/.test(t)]; }]
];
const results = [], ok = (n, x) => { results.push(true); console.log('  ok    ' + n + (x ? ': ' + x : '')); }, bad = (n, x) => { results.push(false); console.log('  FAIL  ' + n + (x ? ': ' + x : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await launch(true), pages = [];
  try {
    for (const s of SCREENS) {
      const ctx = await b.newContext({ viewport: { width: 1280, height: 860 }, timezoneId: 'America/Chicago', serviceWorkers: 'block' }); await stage(ctx); await ctx.addInitScript(() => { try { localStorage.setItem('hr_warn_radar', '1'); } catch (e) { /* storage off */ } });
      const p = await ctx.newPage(), P = { name: s[0], p, ready: s[2], look: s[3], got: [0, 0, 0], errs: [], announced: 0, was: false }; p.on('pageerror', e => P.errs.push(String(e.message || e).slice(0, 140))); pages.push(P);
      await p.goto(BASE + s[1], { waitUntil: 'domcontentloaded' });
    }
    for (const P of pages) { try { await P.p.waitForFunction(P.ready, null, { timeout: 60000 }); P.up = true; } catch (e) { P.up = false; console.log('  skip  ' + P.name + ': did not open here (' + String(e.message).split('\n')[0].slice(0, 80) + ')'); } }
    const live = pages.filter(P => P.up); if (!live.length) { console.log('No screen opened.'); process.exitCode = 3; return; }
    await sleep(9000);
    const poll = async () => { await Promise.all(live.map(async P => { let v; try { v = await P.p.evaluate(P.look); } catch (e) { return; } P.last = v; v.forEach((x, i) => { if (x && !P.got[i]) P.got[i] = Date.now(); }); if (v[0] && !P.was) P.announced++; P.was = !!v[0]; })); await sleep(250); };
    const until = async (t, done) => { while (Date.now() < t) { await poll(); if (done && done()) break; } };
    const early = live.filter(P => (P.last || []).some(Boolean)).map(P => P.name); if (early.length) bad('Nothing is shown before it is issued', early.join(', '));
    const say = (i, k0, what) => live.forEach(P => { if ((P.last || [])[i] === null) return; const slow = i === 1 && P.name !== 'Severe', k = slow ? 'watchFeed' : k0, LIM = slow ? FEED_LIMIT : LIMIT, d = P.got[i] ? Math.max(0, P.got[i] - at[k]) / 1000 : null; if (d == null) bad(what + ' on ' + P.name, 'not there after ' + Math.round((Date.now() - at[k]) / 1000) + ' s'); else if (d > LIM) bad(what + ' on ' + P.name, d.toFixed(0) + ' s; ' + LIM + ' at most'); else ok(what + ' on ' + P.name, d.toFixed(0) + ' s after ' + (slow ? 'the NWS feed' : 'the wire') + ' had it'); });
    const all = i => () => live.every(P => (P.last || [])[i] === null || P.got[i]);
    M = floor(Date.now()); at.md = Date.now(); await until(at.md + 40000, all(2)); say(2, 'md', 'A new discussion');
    W = floor(Date.now()); at.watch = Date.now(); at.watchFeed = at.watch + 5000; await until(at.watch + 58000, all(1));   // the counties come with the NWS feed; Severe live draws SPC's outline before that
    say(1, 'watch', 'A new watch');
    await until(Date.now() + 24000);   // TV's bulletin runs its 20 seconds
    T = floor(Date.now()); at.warnWire = Date.now(); at.warnFeed = at.warnWire + FEED * 1000; await until(at.warnWire + FEED * 1000 - 2000, all(0)); say(0, 'warnWire', 'A new tornado warning');
    if (process.env.NWST_SHOTS) for (const P of live) await P.p.screenshot({ path: process.env.NWST_SHOTS + '/' + P.name.replace(/\W+/g, '-') + '.png' }).catch(() => {});   // each screen with the warning on it, the feed still without it
    const tv = live.find(P => P.name === 'Terminal TV'), n0 = tv && tv.announced;
    const text = await live[0].p.evaluate(() => { const a = document.getElementById('alertsFullContainer').textContent; return [/TAKE COVER NOW/.test(a), /capable of producing a tornado/.test(a), document.getElementById('alertBadge').textContent]; }).catch(() => []);
    if (live[0].name === 'A place\'s page') { if (text[0] && text[1] && text[2] === '2') ok('The warning has its full text before the NWS feed carries it'); else bad('The warning has its full text before the NWS feed carries it', JSON.stringify(text)); }
    live.forEach(P => { P.lost = 0; }); const end = at.warnFeed + 34000;   // the feed's copy takes over
    while (Date.now() < end) { await poll(); live.forEach(P => { if (P.got[0] && P.name !== 'Terminal TV' && !(P.last || [])[0]) P.lost++; }); }
    const lost = live.filter(P => P.lost > 1).map(P => P.name); if (lost.length) bad('The feed\'s copy takes the wire\'s place without a gap', lost.join(', ') + ' lost it for a moment'); else ok('The feed\'s copy takes the wire\'s place without a gap');
    if (tv && n0) { const q0 = await tv.p.evaluate(() => TVM._S.alerts.filter(a => /Tornado Warning/.test(a.event)).length).catch(() => 0); if (q0 === 1) ok('Terminal TV has the warning once', 'not once from each source'); else bad('Terminal TV has the warning once', q0 + ' of them'); }
    at.warnDown = Date.now(); await until(at.warnDown + 50000, () => live.every(P => P.name === 'Terminal TV' || !P.got[0] || !(P.last || [])[0])); await until(Date.now() + 17000);
    const still = live.filter(P => P.name !== 'Terminal TV' && P.got[0] && (P.last || [])[0]).map(P => P.name), tvs = tv ? await tv.p.evaluate(() => TVM._S.alerts.filter(a => /Tornado Warning/.test(a.event)).length).catch(() => 0) : 0;
    if (still.length || tvs) bad('A warning the feed took down is gone, and not brought back from the wire', still.concat(tvs ? ['Terminal TV'] : []).join(', ')); else ok('A warning the feed took down is gone, and not brought back from the wire');
    /* a message the wire marks as a test (/T.) is no warning; the same one marked operational (/O.) is */
    const tst = await live[0].p.evaluate(() => { const W = ALDESK._t.W, keep = [W.rows, W.txt], r = { k: 'KMKX.TO.0001', pid: 'x', off: 'KMKX', ph: 'TO', sent: Date.now(), end: Date.now() + 9e5, q: { status: 'NEW' }, g: { type: 'Polygon', coordinates: [[[0, 0], [0, 1], [1, 1], [0, 0]]] } }, n = c => { W.f = {}; W.txt = { x: '\n/' + c + '.NEW.KMKX.TO.W.0001.261222T2140Z-261222T2225Z/\n' }; return ALDESK.join([], {}).length; }; W.rows = { 'KMKX.TO.0001': r }; const o = [n('T'), n('O')]; W.rows = keep[0]; W.txt = keep[1]; W.f = {}; return o; }).catch(e => [String(e)]);
    if (tst[0] === 0 && tst[1] === 1) ok('A test message on the wire is not shown'); else bad('A test message on the wire is not shown', JSON.stringify(tst));
    const errs = live.filter(P => P.errs.length); if (errs.length) bad('No script errors', errs.map(P => P.name + ': ' + P.errs[0]).join(' | ')); else ok('No script errors');
    const gaps = k => (asked[k] || []).length;
    console.log('  asked: the wire ' + gaps('wire') + ', the feed for the place ' + gaps('point') + ', the feed\'s whole list or its warnings ' + gaps('list') + ', only what changed ' + gaps('since'));
  } finally { await b.close(); }
  if (results.includes(false)) { console.log('FAIL'); process.exitCode = 1; } else console.log(results.length + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
