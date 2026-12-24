'use strict';
/* The other warnings that cannot wait have the whole channel too, and a warned storm on a course for the place has an arrival clock (v3.179.0).
   Made-up warnings around Oconomowoc in the Weather Service's own form, a real sweep from the Milwaukee radar, no network.
   What is checked: a severe thunderstorm warning over the place takes the channel and says so in its own words (wind and hail, "Get inside
   now"), a destructive one and one with a tornado possible say that; a tornado warning beside the place outranks it; a snow squall warning
   and an extreme wind warning; a flash flood warning for its first half hour, then the rundown again with the warning still in force and no
   "over" card, and all the while when its damage threat is considerable or it is an emergency; the end; that a warning the place is not in
   does not take the channel; "Heading this way" for a storm on a course for the place, and not for one going away; and that every part fits. */
const assert = require('node:assert/strict'), path = require('node:path');
const { launch } = require('./lib.cjs'), { setupTV } = require('./check_tv.cjs');
const SIZES = [[1920, 1080], [1376, 1032], [1180, 820], [1024, 768], [820, 1180], [390, 844]];

function fixture() {
  const MIN = 60000, LA = 43.1117, LO = -88.4993, kx = 69.05 * Math.cos(LA * Math.PI / 180), at = (e, n) => [+(LO + e / kx).toFixed(4), +(LA + n / 69.05).toFixed(4)];
  const iso = t => new Date(t).toISOString().slice(0, 19) + '-00:00', hm = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }).replace(':', '');
  window.__feed = []; window.__lsr = [];
  const EV = { tor: ['Tornado Warning', 'TO'], svr: ['Severe Thunderstorm Warning', 'SV'], sq: ['Snow Squall Warning', 'SQ'], ew: ['Extreme Wind Warning', 'EW'], ff: ['Flash Flood Warning', 'FF'] };
  /* o: ev, n, box (miles east and north of Oconomowoc), storm, from, kt, left, age (minutes since this message), first (minutes since the first), and the kind's own tags */
  window.__warn = o => {
    const now = Date.now(), sent = now - (o.age == null ? 4 : o.age) * MIN, first = now - (o.first == null ? (o.age == null ? 4 : o.age) : o.first) * MIN, end = now + (o.left || 38) * MIN, [w, s, e, n] = o.box, ring = [at(w, s), at(e, s), at(e, n), at(w, n), at(w, s)], ev = EV[o.ev];
    const P = { VTEC: ['/O.' + (o.act || (first < sent ? 'CON' : 'NEW')) + '.KMKX.' + ev[1] + '.W.' + ('000' + o.n).slice(-4) + '.261223T0000Z-261223T0100Z/'] }; let d = '';
    if (o.storm) { const st = at(o.storm[0], o.storm[1]), back = o.kt * 1.15078 * (now - sent) / 36e5, th = (o.from + 180) * Math.PI / 180, was = at(o.storm[0] - back * Math.sin(th), o.storm[1] - back * Math.cos(th));
      P.eventMotionDescription = [iso(sent) + '...storm...' + ('00' + o.from).slice(-3) + 'DEG...' + o.kt + 'KT...' + was[1] + ',' + was[0]]; void st; }
    if (o.ev === 'svr') { P.maxWindGust = [o.gust || '70 MPH']; P.maxHailSize = [o.hail || '1.00']; if (o.threat) P.thunderstormDamageThreat = [o.threat]; if (o.tor) P.tornadoDetection = ['POSSIBLE'];
      d = '* Severe Thunderstorm Warning for...\nNorthwestern Waukesha County in southeastern Wisconsin...\n\n* Until ' + hm(end) + ' CST.\n\n* At ' + hm(sent) + ' CST, a severe thunderstorm was located over Concord, moving\neast at ' + Math.round(o.kt * 1.15) + ' mph.\n\nHAZARD...' + (o.gust || '70 mph') + ' wind gusts and quarter size hail.\n\nSOURCE...Radar indicated.\n\nIMPACT...Expect considerable tree damage. Damage is likely to mobile\nhomes, roofs, and outbuildings.\n\n* Locations impacted include...\n' + (o.names || 'Oconomowoc, Delafield, Hartland, Nashotah and Okauchee Lake') + '.'; }
    else if (o.ev === 'tor') { P.tornadoDetection = ['RADAR INDICATED']; P.maxHailSize = ['1.00'];
      d = '* Tornado Warning for...\nNorthwestern Waukesha County in southeastern Wisconsin...\n\n* Until ' + hm(end) + ' CST.\n\n* At ' + hm(sent) + ' CST, a severe thunderstorm capable of producing a tornado\nwas located over Concord, moving east at ' + Math.round(o.kt * 1.15) + ' mph.\n\nHAZARD...Tornado and quarter size hail.\n\nSOURCE...Radar indicated rotation.\n\n* Locations impacted include...\nDelafield, Hartland and Nashotah.'; }
    else if (o.ev === 'sq') { P.snowSquallDetection = ['RADAR INDICATED']; P.snowSquallImpact = ['SIGNIFICANT'];
      d = '* Snow Squall Warning for...\nNorthwestern Waukesha County in southeastern Wisconsin...\n\n* Until ' + hm(end) + ' CST.\n\n* At ' + hm(sent) + ' CST, a dangerous snow squall was located over Concord, moving\neast at ' + Math.round(o.kt * 1.15) + ' mph.\n\nHAZARD...Whiteout conditions. Zero visibility in heavy snow and\nblowing snow.\n\nSOURCE...Radar indicated.\n\nIMPACT...Dangerous life-threatening travel.\n\n* Locations impacted include...\nOconomowoc, Delafield, Hartland and Nashotah.'; }
    else if (o.ev === 'ew') { P.maxWindGust = ['130 MPH'];
      d = '* Extreme Wind Warning for...\nNorthwestern Waukesha County in southeastern Wisconsin...\n\n* Until ' + hm(end) + ' CST.\n\n* At ' + hm(sent) + ' CST, extreme winds were located over Concord, moving\neast at ' + Math.round(o.kt * 1.15) + ' mph.\n\n* Locations impacted include...\nOconomowoc and Delafield.'; }
    else { P.flashFloodDetection = ['RADAR INDICATED']; if (o.threat) P.flashFloodDamageThreat = [o.threat];
      d = '* Flash Flood Warning for...\nNorthwestern Waukesha County in southeastern Wisconsin...\n\n* Until ' + hm(end) + ' CST.\n\n* At ' + hm(sent) + ' CST, Doppler radar indicated thunderstorms producing heavy\nrain across the warned area. Between 2 and 4 inches of rain have\nfallen. Additional rainfall amounts of 1 to 2 inches are possible in\nthe warned area. Flash flooding is ongoing or expected to begin\nshortly.\n\nHAZARD...Flash flooding caused by thunderstorms.\n\nSOURCE...Radar.\n\nIMPACT...Flash flooding of small creeks and streams, urban areas,\nhighways, streets and underpasses.\n\n* Some locations that will experience flash flooding include...\nOconomowoc, Delafield, Hartland, Nashotah and Okauchee Lake.'; }
    return { type: 'Feature', id: 'x', geometry: { type: 'Polygon', coordinates: [ring] }, properties: { id: 'urn:test.' + o.ev + o.n + '.' + Math.round(sent / 1000), event: ev[0], status: 'Actual', messageType: first < sent ? 'Update' : 'Alert', references: first < sent ? [{ sent: iso(first) }] : [],
      sent: iso(sent), effective: iso(sent), onset: iso(first), expires: iso(end), ends: iso(end), severity: 'Severe', senderName: 'NWS Milwaukee/Sullivan WI', areaDesc: o.area || 'Jefferson, WI; Waukesha, WI', headline: ev[0],
      description: 'The National Weather Service in Milwaukee has issued a\n\n' + d, instruction: o.ev === 'ff' ? 'Turn around, don\'t drown when encountering flooded roads.' : 'For your protection move to an interior room on the lowest floor of a\nbuilding.', parameters: P } };
  };
  const was = window.netFetch, ok = v => ({ ok: true, headers: new Map(), json: async () => v, text: async () => JSON.stringify(v) });
  window.netFetch = async (url, ...a) => {
    const u = decodeURIComponent(String(url));
    if (/^\/geo\//.test(u) || /^\/tests\//.test(u)) return fetch(u);
    if (u.includes('/alerts')) return ok({ features: window.__feed });
    if (u.includes('sbw.geojson')) return ok({ features: [] });
    if (u.includes('lsr.geojson')) return ok({ features: window.__lsr });
    if (/nexrad|storm_attributes|mrms|lightning/i.test(u)) throw new Error('not in this check');
    return was(url, ...a);
  };
  HRMAP._pro.times = async () => [{ url: '/tests/l2-KMKX20261215_200234-front.ar2v', t: Date.now() - 2 * MIN }]; HRMAP._pro.live = async () => [];
  window.__look = async () => {
    if (window.WARNG) { WARNG._S.at = 0; WARNG._S.rawAt = 0; }
    const inside = f => { const c = f.geometry.coordinates[0], xs = c.map(q => q[0]), ys = c.map(q => q[1]); return LO > Math.min(...xs) && LO < Math.max(...xs) && LA > Math.min(...ys) && LA < Math.max(...ys); };
    TVM._S.alerts = window.__feed.filter(inside).map(f => { const p = f.properties; return { id: p.id, event: p.event, status: 'Actual', onset: Date.parse(p.onset), ends: Date.parse(p.ends), sent: Date.parse(p.sent), desc: p.description, inst: p.instruction, area: p.areaDesc, headline: p.headline }; });
    TVM._crawl(); TVM._torn._C.at = 0; await TVM._torn.look(); await new Promise(r => setTimeout(r, 700));
  };
  TVM._S.paused = false; TVM._CFG.seg = ''; TVM._CFG.mode = 'local'; TVM._S.alerts = []; delete TVM._CFG.nofresh;
}
const state = () => { const e = document.getElementById('tvEl'), t = s => { const x = e.querySelector(s); return x && x.getClientRects().length ? x.innerText.replace(/\s+/g, ' ').trim() : ''; }, C = TVM._torn._C;
  return { seg: e.dataset.seg, cover: e.dataset.cover || '', on: TVM._torn.on(), cls: e.className, h: (function () { const x = e.querySelector('.tv-h'); return x && x.getClientRects().length ? x.textContent.replace(/\s+/g, ' ').trim() : ''; })() /* v3.187.0: as written; Marquee shows titles in capitals */, lead: t('.tv-lead'), where: t('.tor-where'), known: t('.tor-known'), path: t('.tor-path'), act: t('.tor-do'), left: t('.tor-left'), k: t('.tv-crawl-k'), crawl: (e.querySelector('.tv-crawl') || {}).textContent, shot: C.el && C.el.dataset.shot, caps: C.el ? [...C.el.querySelectorAll('.stv-pane:not([hidden]) .stv-cap b')].map(b => b.textContent) : [], held: e.querySelector('[data-program-choice="local"]').disabled, acts: t('.tv-acts'), eta: t('.hd-eta'), facts: [...e.querySelectorAll('.tv-rail .tv-fact')].map(f => [...f.children].map(c => c.textContent.replace(/\s+/g, ' ').trim()).join(' ')) /* v3.188.0: as written; Marquee shows a fact's label in capitals */ }; };

async function takeover(browser, base) {
  const p = await browser.newPage({ viewport: { width: 1376, height: 1032 }, hasTouch: true, serviceWorkers: 'block' }), errors = []; p.on('pageerror', e => errors.push(e.message + '\n' + e.stack));
  await p.route('**/*', r => { const u = new URL(r.request().url()); return u.origin === new URL(base).origin && !/^\/(p|api)\//.test(u.pathname) ? r.continue() : r.abort(); });
  await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); await p.evaluate(setupTV); await p.evaluate(fixture);
  const S = () => p.evaluate(state), feed = async list => { await p.evaluate(async l => { window.__feed = l.map(__warn); await __look(); }, list); }, wait = f => p.waitForFunction(f, null, { timeout: 15000 });
  const fits = () => p.evaluate(() => {
    const bad = [], q = x => document.querySelector('#tvEl ' + x), r = e => (typeof e === 'string' ? q(e) : e).getBoundingClientRect(), hits = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    const parts = ['.tv-top', '.tor-map', '.tor-rail', '.tor-do', '.tv-crawl'], can = r('.tv-c'); parts.forEach((a, i) => { const x = r(a); if (x.width < 60 || x.height < 15 || x.left < can.left - 1 || x.right > can.right + 1 || x.bottom > can.bottom + 1) bad.push(a + ' is off the picture'); parts.slice(i + 1).forEach(b => { if (hits(x, r(b))) bad.push(a + ' on ' + b); }); });
    [['.tv-h', '.tv-top'], ['.tv-lead', '.tv-top'], ['.tv-sub', '.tv-top'], ['.tor-left', '.tv-top']].forEach(([a, b]) => { const x = r(a), y = r(b); if (x.bottom > y.bottom + 1 || x.top < y.top - 1 || x.right > y.right) bad.push(a + ' runs out of ' + b); });
    function textBox(e) { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect(); }
    ['.tv-h', '.tv-lead', '.tv-sub', '.tv-modes'].forEach(a => { if (hits(r('.tor-left'), a === '.tv-modes' ? r(a) : textBox(q(a)))) bad.push('the minutes left on ' + a); });
    document.querySelectorAll('.tor-rail > *, .tor-do li, .tor-do h2').forEach(e => { const x = r(e), box = r(e.closest('.tor-rail,.tor-do')); if (x.bottom > box.bottom + 1 || x.right > box.right + 1 || e.scrollWidth > e.clientWidth + 2 || e.scrollHeight > e.clientHeight + 3) bad.push((e.className || e.textContent.slice(0, 18)) + ' is cut'); });
    return bad;
  });
  try {
    await p.evaluate(() => TVM.go(1)); await wait(() => TVM._S.cur && TVM._S.cur.id !== 'tornado' && TVM._S.dur > 0);

    // 1. A severe thunderstorm warning over the place, on My Weather: on by itself, in its own words
    const SVR = { ev: 'svr', n: 1, box: [-14, -5, 9, 6], storm: [-10, 0], from: 270, kt: 35 };
    await feed([SVR]); await wait(() => TVM._torn.on() && TVM._S.dur > 0); let s = await S();
    assert.equal(s.seg, 'tornado'); assert.equal(s.cover, 'svr'); assert.equal(s.h, 'Severe Thunderstorm Warning'); assert.equal(s.lead, 'Oconomowoc is in this warning'); assert.doesNotMatch(s.cls, /tor-near|tor-emer/);
    assert.match(s.where, /The storm is 10 miles west of Oconomowoc, moving east at 40 mph/); assert.match(s.where, /in 1[45] minutes, on a course straight for Oconomowoc/);
    assert.match(s.known, /Wind 70 mph.*Hail 1 inch.*quarter/); assert.doesNotMatch(s.known, /Rotation|Tornado/); assert.match(s.act, /Get inside now.*lowest floor.*Trees and hail.*Driving/);
    assert.match(s.k, /^Severe thunderstorm warning$/); assert.match(s.crawl, /At \d+:\d\d [AP]M CST, a severe thunderstorm was located.*Hazard: 70 mph wind gusts/); assert.equal(s.held, true, 'the channel is held'); assert.match(s.left, /^3[78] minutes left$/); assert.equal(s.acts, 'LIVE COVERAGE');
    for (const js of ['TVM.go(1,true)', 'TVM.go(1,false,true)', 'TVM.go(0)']) { await p.evaluate(js); await p.waitForTimeout(400); s = await S(); assert.ok(s.seg === 'tornado' && s.on, js + ' put on ' + s.seg); }
    await p.evaluate(() => { if (TVM._torn._C.shot !== 1) TVM.go(1); }); await p.waitForTimeout(500); s = await S(); assert.deepEqual(s.caps, ['Radar', 'Wind'], 'the second picture is the wind, not "rotation"');
    await wait(() => TVM._torn._C.view._S.frames.length);
    for (const [width, height] of SIZES) { await p.setViewportSize({ width, height }); await p.evaluate(async () => { await new Promise(r => setTimeout(r, 400)); await __look(); }); const bad = await fits(); if (process.env.TV_SHOTS) await p.screenshot({ path: path.join(process.env.TV_SHOTS, 'svr-' + width + 'x' + height + '.jpg'), type: 'jpeg', quality: 80 });
      assert.deepEqual(bad, [], 'severe ' + width + 'x' + height + ': ' + bad.join('; ')); }
    await p.setViewportSize({ width: 1376, height: 1032 });
    // destructive, with a tornado possible
    await feed([{ ...SVR, age: 1, first: 6, gust: '90 MPH', hail: '2.75', threat: 'DESTRUCTIVE', tor: true }]); s = await S();
    assert.equal(s.lead, 'Oconomowoc is in this warning. This is a destructive storm'); assert.equal(await p.evaluate(() => TVM._why(TVM._S.cur)), 'Oconomowoc is inside this severe thunderstorm warning', 'v3.180.0: the coverage has its reason'); assert.match(s.known, /Wind 90 mph.*Damage threat Destructive.*Tornado Possible.*Hail 2\.75 inches/); assert.match(s.act, /Mobile home.*Leave it.*A tornado is possible/);
    console.log('PASS a severe thunderstorm warning over the place has the channel, in its own words (' + SIZES.length + ' layouts)');

    // 2. A tornado warning beside the place outranks the thunderstorm warning the place is in
    await feed([SVR, { ev: 'tor', n: 2, box: [-22, -6, -6, 6], storm: [-16, 0], from: 270, kt: 35 }]); s = await S();
    assert.equal(s.h, 'Tornado Warning'); assert.match(s.cls, /tor-near/); assert.equal(s.cover, 'tor'); assert.match(s.lead, /is not in this warning\. Its edge is 6 miles away/); assert.deepEqual((await p.evaluate(() => { if (TVM._torn._C.shot !== 1) TVM.go(1); return 0; }), await p.waitForTimeout(400), (await S()).caps), ['Radar', 'Rotation']);
    // 3. It ends: said, with nothing else in force
    await feed([SVR]); s = await S(); assert.equal(s.h, 'Severe Thunderstorm Warning');
    await feed([]); s = await S(); assert.equal(s.h, 'Severe thunderstorm warning over'); assert.match(s.where, /The severe thunderstorm warning was lifted/); assert.match(s.act, /Look out for damage/); assert.match(s.k, /Severe thunderstorm warning over/);
    await p.evaluate(() => TVM.go(1)); await wait(() => TVM._S.cur.id !== 'tornado' && TVM._S.dur > 0); s = await S(); assert.equal(s.cover, ''); assert.doesNotMatch(s.cls, /\btornado\b/);

    // 4. A snow squall and an extreme wind warning
    await feed([{ ev: 'sq', n: 3, box: [-14, -5, 9, 6], storm: [-8, 0], from: 270, kt: 30 }]); await wait(() => TVM._torn.on()); s = await S();
    assert.equal(s.h, 'Snow Squall Warning'); assert.match(s.where, /^The squall is 8 miles west of Oconomowoc/); assert.match(s.known, /Visibility Near zero Whiteout conditions.*Impact Significant/); assert.match(s.act, /Slow down now.*Do not stop in a travel lane.*half an hour/);
    await feed([]); s = await S(); assert.equal(s.h, 'Snow squall warning over'); assert.match(s.act, /Roads may be icy/); await p.evaluate(() => TVM.go(1)); await wait(() => TVM._S.cur.id !== 'tornado' && TVM._S.dur > 0);
    await feed([{ ev: 'ew', n: 4, box: [-14, -5, 9, 6], storm: [-8, 0], from: 270, kt: 30 }]); await wait(() => TVM._torn.on()); s = await S();
    assert.equal(s.h, 'Extreme Wind Warning'); assert.match(s.known, /Wind 130 mph As in a hurricane.s eyewall/); assert.match(s.act, /Take cover now.*Treat this as a tornado/);
    await feed([]); await p.evaluate(() => TVM.go(1)); await wait(() => TVM._S.cur.id !== 'tornado' && TVM._S.dur > 0);

    // 5. A flash flood warning: its first half hour, then the rundown again with the warning still in force; all the while when it is graver
    const FF = { ev: 'ff', n: 5, box: [-14, -5, 9, 6], left: 170 };
    await feed([FF]); await wait(() => TVM._torn.on()); s = await S();
    assert.equal(s.h, 'Flash Flood Warning'); assert.equal(s.cover, 'ff'); assert.match(s.where, /^Rain so far 2 to 4 in has fallen in the warned area, and 1 to 2 more is possible.*Flooding is under way or about to begin/);
    assert.match(s.known, /Flash flooding Under way.*Rain so far 2 to 4 in.*Still to come 1 to 2 in/); assert.match(s.path, /Also in the warning.*Delafield.*Hartland/); assert.match(s.act, /Stay out of the water.*Turn around.*higher ground/); assert.match(s.k, /^Flash flood warning$/);
    await p.evaluate(() => TVM.go(1)); await p.waitForTimeout(400); assert.equal((await S()).shot, 'track', 'a flood has one picture');
    for (const [width, height] of [[1920, 1080], [1180, 820], [390, 844]]) { await p.setViewportSize({ width, height }); await p.evaluate(async () => { await new Promise(r => setTimeout(r, 400)); await __look(); }); const bad = await fits(); assert.deepEqual(bad, [], 'flood ' + width + 'x' + height + ': ' + bad.join('; ')); }
    await p.setViewportSize({ width: 1376, height: 1032 });
    await feed([{ ...FF, age: 3, first: 40 }]); await wait(() => TVM._S.cur.id !== 'tornado' && TVM._S.dur > 0); s = await S();
    assert.equal(s.on, false, 'past its half hour the flood warning gives the channel back'); assert.doesNotMatch(s.h, /over$/i, 'and is not said to be over'); assert.ok(await p.evaluate(() => TVM._S.alerts.some(a => a.event === 'Flash Flood Warning')), 'it is still in force');
    await feed([{ ...FF, age: 3, first: 40, threat: 'CONSIDERABLE' }]); await wait(() => TVM._torn.on()); s = await S(); assert.equal(s.lead, 'Oconomowoc is in this warning. Damage could be considerable'); assert.match(s.known, /Damage threat Considerable/);
    await feed([{ ...FF, age: 1, first: 60, threat: 'CATASTROPHIC' }]); s = await S(); assert.equal(s.h, 'Flash Flood Emergency'); assert.match(s.cls, /tor-emer/);
    await feed([]); s = await S(); assert.equal(s.h, 'Flash flood warning over'); assert.match(s.act, /The water is still out/); await p.evaluate(() => TVM.go(1)); await wait(() => TVM._S.cur.id !== 'tornado' && TVM._S.dur > 0);
    console.log('PASS a tornado warning beside the place outranks it; snow squall, extreme wind and flash flood warnings; a flood warning gives the channel back after half an hour');

    // 6. Heading this way: a warned storm 20 miles west on a course for the place, which is not in the warning
    const AWAY = { ev: 'svr', n: 6, box: [-30, -6, -8, 6], storm: [-20, 1], from: 270, kt: 35, names: 'Concord, Ixonia and Sullivan' };
    await feed([AWAY]); s = await S(); assert.equal(s.on, false, 'a warning the place is not in does not take the channel'); assert.equal(s.held, false);
    const hd = await p.evaluate(() => { const x = TVM._torn.heading(); return x && { key: x.w.key, min: Math.round(x.a.min), off: Math.round(x.a.off) }; }); assert.ok(hd && hd.min >= 28 && hd.min <= 31 && hd.off === 1, JSON.stringify(hd));
    await p.evaluate(() => TVM.go(1)); await wait(() => TVM._S.cur.id === 'heading' && TVM._S.dur > 0 && document.querySelector('.tv-stage:not(.out) .hd-svg')); s = await S();
    assert.equal(s.h, 'Heading this way'); assert.equal(s.lead, 'A severe thunderstorm 20 miles west is on a course for Oconomowoc'); assert.match(s.eta, /^Nearest Oconomowoc about \d+:\d\d [AP]M in (29|30|31) minutes, on a course straight for Oconomowoc$/); assert.equal(s.acts, 'HEADING THIS WAY');
    assert.match(s.facts.join(' | '), /Moving east at 40 mph.*\| Wind 70 mph Gusts \| Hail 1 in/);
    for (const [width, height] of SIZES) { await p.setViewportSize({ width, height }); await p.waitForTimeout(250);
      const bad = await p.evaluate(() => { const st = document.querySelector('.tv-stage').getBoundingClientRect(), m = document.querySelector('.tv-main').getBoundingClientRect(); return [...document.querySelectorAll('.hd, .hd-eta, .hd-eta b, .hd-eta i, .hd-map, .hd-svg, .tv-rail .tv-fact, .tv-rail .tv-stamp')].filter(e => { const r = e.getBoundingClientRect(), box = e.closest('.tv-rail') ? m : st; return !r.width || r.left < box.left - 3 || r.right > box.right + 3 || r.top < box.top - 3 || r.bottom > box.bottom + 3 || (e.tagName !== 'svg' && e.scrollWidth > e.clientWidth + 3); }).map(e => (e.className.baseVal || e.className || e.tagName) + ' ' + e.textContent.slice(0, 24)); });
      assert.deepEqual(bad, [], 'heading ' + width + 'x' + height + ': ' + bad.join('; ')); if (process.env.TV_SHOTS) await p.screenshot({ path: path.join(process.env.TV_SHOTS, 'heading-' + width + 'x' + height + '.jpg'), type: 'jpeg', quality: 80 }); }
    await p.setViewportSize({ width: 1376, height: 1032 });
    await p.evaluate(() => TVM.go(1)); await wait(() => TVM._S.cur.id !== 'heading' && TVM._S.dur > 0); await p.evaluate(() => TVM.go(1)); await p.waitForTimeout(600); assert.notEqual((await S()).seg, 'heading', 'not again inside a minute and a quarter');
    // going away, or passing 20 miles off, is not heading this way
    await feed([{ ...AWAY, from: 90 }]); assert.equal(await p.evaluate(() => !!TVM._torn.heading()), false); await feed([{ ...AWAY, storm: [-20, 22] }]); assert.equal(await p.evaluate(() => !!TVM._torn.heading()), false);
    await feed([]);
    assert.deepEqual(errors, []);
    console.log('PASS "Heading this way": the arrival clock for a warned storm on a course for the place (' + SIZES.length + ' layouts)');
  } finally { await p.close(); }
}
module.exports = { takeover };
if (require.main === module) (async () => { const b = await launch(false); try { await takeover(b, process.argv[2]); } finally { await b.close(); } })().catch(e => { console.error(e); process.exitCode = 1; });
