'use strict';
/* A tornado warning has the whole channel (v3.173.0). Made-up warnings around Oconomowoc in the Weather Service's own form (the words are those of
   the warnings for Purcell and Norman, Oklahoma, of 22 December 2026), a real sweep from the Milwaukee radar, no network.
   What is checked: it comes on by itself on Local; nothing else gets on; how far the storm is and when it comes nearest are right; what to do is
   always in view; every part fits and none lies on another, in both shots and at every size; an update, the next warning, a place beside one, a
   place the warning names, the Storm channel's longer reach, a feed that fails, and the end. */
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const { launch } = require('./lib.cjs'), { setupTV } = require('./check_tv.cjs');
const SIZES = [[1920, 1080], [1376, 1032], [1366, 992], [1180, 820], [1024, 768], [1032, 1376], [820, 1180], [390, 844]];

function fixture() {
  const MIN = 60000, LA = 43.1117, LO = -88.4993, kx = 69.05 * Math.cos(LA * Math.PI / 180), at = (e, n) => [+(LO + e / kx).toFixed(4), +(LA + n / 69.05).toFixed(4)];
  const iso = t => new Date(t).toISOString().slice(0, 19) + '-00:00', hm = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }).replace(':', '');
  window.__feed = []; window.__down = false; window.__asked = 0; window.__lsr = [];
  /* o: n, the warning's number; box, its corners in miles east and north of Oconomowoc; storm, where it is now; from, kt; left, minutes; seen, threat, names */
  window.__tor = o => {
    const now = Date.now(), sent = now - (o.age || 4) * MIN, end = now + (o.left || 38) * MIN, [w, s, e, n] = o.box, st = at(o.storm[0], o.storm[1]), ring = [at(w, s), at(e, s), at(e, n), at(w, n), at(w, s)], z = 'CST';
    const back = o.kt * 1.15078 * (now - sent) / 36e5, th = (o.from + 180) * Math.PI / 180, was = at(o.storm[0] - back * Math.sin(th), o.storm[1] - back * Math.cos(th));
    return { type: 'Feature', id: 'x', geometry: { type: 'Polygon', coordinates: [ring] }, properties: { id: 'urn:test.' + o.n + '.' + (o.msg || 1), event: 'Tornado Warning', status: 'Actual', messageType: o.msg > 1 ? 'Update' : 'Alert', references: o.msg > 1 ? [{ sent: iso(sent - 10 * MIN) }] : [],
      sent: iso(sent), effective: iso(sent), onset: iso(sent), expires: iso(end), ends: iso(end), severity: 'Extreme', senderName: 'NWS Milwaukee/Sullivan WI', areaDesc: o.area || 'Jefferson, WI; Waukesha, WI', headline: 'Tornado Warning',
      description: 'The National Weather Service in Milwaukee has issued a\n\n* Tornado Warning for...\nNorthwestern Waukesha County in southeastern Wisconsin...\n\n* Until ' + hm(end) + ' ' + z + '.\n\n* At ' + hm(sent) + ' ' + z + ', a severe thunderstorm capable of producing a tornado\nwas located over Concord, moving east at ' + Math.round(o.kt * 1.15) + ' mph.\n\nHAZARD...Tornado and quarter size hail.\n\nSOURCE...' + (o.seen ? 'Weather spotters confirmed tornado.' : 'Radar indicated rotation.') +
        '\n\nIMPACT...Flying debris will be dangerous to those caught without\nshelter. Mobile homes will be damaged or destroyed.\n\n* Locations impacted include...\n' + (o.names || 'Oconomowoc, Delafield, Hartland, Nashotah and Okauchee Lake') + '.', instruction: 'Move to an interior room on the lowest floor of a well-built building\naway from windows.',
      parameters: { VTEC: ['/O.' + (o.act || (o.msg > 1 ? 'CON' : 'NEW')) + '.KMKX.TO.W.' + ('000' + o.n).slice(-4) + '.261223T0000Z-261223T0100Z/'], tornadoDetection: [o.seen ? 'OBSERVED' : 'RADAR INDICATED'], tornadoDamageThreat: o.threat ? [o.threat] : undefined, maxHailSize: ['1.00'],
        eventMotionDescription: [iso(sent) + '...storm...' + ('00' + o.from).slice(-3) + 'DEG...' + o.kt + 'KT...' + was[1] + ',' + was[0]] } } };
  };
  const was = window.netFetch, ok = v => ({ ok: true, headers: new Map(), json: async () => v, text: async () => JSON.stringify(v) });
  window.netFetch = async (url, ...a) => {
    const u = decodeURIComponent(String(url));
    if (/^\/geo\//.test(u) || /^\/tests\//.test(u)) return fetch(u);
    if (u.includes('/alerts')) { window.__asked++; if (window.__down) throw new Error('offline'); return ok({ features: window.__feed }); }
    if (u.includes('sbw.geojson')) return ok({ features: [] });
    if (u.includes('lsr.geojson')) return ok({ features: window.__lsr });
    if (/nexrad|storm_attributes|mrms|lightning/i.test(u)) throw new Error('not in this check');
    return was(url, ...a);
  };
  HRMAP._pro.times = async () => [{ url: '/tests/l2-KMKX20261215_200234-front.ar2v', t: Date.now() - 2 * MIN }]; HRMAP._pro.live = async () => [];
  /* what a look at the alerts does: TV's own list for the place, then the warnings of the country */
  window.__look = async () => {
    if (window.WARNG) { WARNG._S.at = 0; WARNG._S.rawAt = 0; }
    const inside = f => { const c = f.geometry.coordinates[0], xs = c.map(q => q[0]), ys = c.map(q => q[1]); return LO > Math.min(...xs) && LO < Math.max(...xs) && LA > Math.min(...ys) && LA < Math.max(...ys); };
    if (!window.__down) TVM._S.alerts = window.__feed.filter(inside).map(f => { const p = f.properties; return { id: p.id, event: p.event, status: 'Actual', onset: Date.parse(p.onset), ends: Date.parse(p.ends), sent: Date.parse(p.sent), desc: p.description, inst: p.instruction, area: p.areaDesc, headline: p.headline }; }).concat(window.__also || []);
    TVM._crawl(); TVM._torn._C.at = 0; await TVM._torn.look(); await new Promise(r => setTimeout(r, 700));
  };
  TVM._S.paused = false; TVM._CFG.seg = ''; TVM._CFG.mode = 'local'; TVM._S.alerts = []; delete TVM._CFG.nofresh;
}
const state = () => { const e = document.getElementById('tvEl'), t = s => { const x = e.querySelector(s); return x && x.getClientRects().length ? x.innerText.replace(/\s+/g, ' ').trim() : ''; }, C = TVM._torn._C;
  return { seg: e.dataset.seg, on: TVM._torn.on(), cls: e.className, h: t('.tv-h'), lead: t('.tv-lead'), where: t('.tor-where'), known: t('.tor-known'), path: t('.tor-path'), rep: t('.tor-rep'), act: t('.tor-do'), left: t('.tor-left'), note: C.note, crawl: (e.querySelector('.tv-crawl') || {}).textContent, k: t('.tv-crawl-k'), shot: C.el && C.el.dataset.shot, key: C.w && C.w.key, held: e.querySelector('[data-program-choice="local"]').disabled }; };

async function tornado(browser, base) {
  const p = await browser.newPage({ viewport: { width: 1376, height: 1032 }, hasTouch: true, serviceWorkers: 'block' }), errors = []; p.on('pageerror', e => errors.push(e.message + '\n' + e.stack));
  await p.route('**/*', r => { const u = new URL(r.request().url()); return u.origin === new URL(base).origin && !/^\/(p|api)\//.test(u.pathname) ? r.continue() : r.abort(); });
  await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); await p.evaluate(setupTV); await p.evaluate(fixture);
  const S = () => p.evaluate(state), feed = async list => { await p.evaluate(async l => { window.__feed = l.map(__tor); await __look(); }, list); }, wait = f => p.waitForFunction(f, null, { timeout: 15000 });
  try {
    await p.evaluate(() => TVM.go(1)); await wait(() => TVM._S.cur && TVM._S.cur.id !== 'tornado' && TVM._S.dur > 0);

    // 1. In the warning, on Local: on by itself. The storm is 10 miles west, moving due east at 35 kt (40 mph): nearest in 15 minutes.
    const ONE = { n: 1, box: [-14, -5, 9, 6], storm: [-10, 0], from: 270, kt: 35 };
    await feed([ONE]); await wait(() => TVM._torn.on() && TVM._S.dur > 0); let s = await S();
    assert.equal(s.seg, 'tornado'); assert.match(s.cls, /\btornado\b/); assert.doesNotMatch(s.cls, /tor-near/); assert.equal(s.h, 'Tornado Warning'); assert.equal(s.lead, 'Oconomowoc is in this warning');
    assert.match(s.where, /The storm is 10 miles west of Oconomowoc, moving east at 40 mph/); const eta = new Date(Date.now() + 15 * 60000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' });
    assert.match(s.where, /in 1[45] minutes, on a course straight for Oconomowoc/); assert.ok(Math.abs(Date.parse('2026-01-01 ' + /about (\d+:\d\d [AP]M)/.exec(s.where)[1]) - Date.parse('2026-01-01 ' + eta)) <= 60000, s.where + ' against ' + eta);
    assert.match(s.act, /Take cover now.*Lowest floor.*Mobile home.*Leave it.*bridge/); assert.match(s.known, /Rotation on radar.*Hail 1 inch.*quarter/); assert.match(s.left, /^3[78] minutes left$/); assert.match(s.crawl, /Tornado warning.*At \d+:\d\d [AP]M CST, a severe thunderstorm.*Hazard: Tornado.*Move to an interior room/); assert.equal(s.held, true, 'the channel is held');
    assert.match(s.path, /Delafield|Hartland|Nashotah/); assert.equal(await p.evaluate(() => TVM._music._M.ducked), true, 'no music under it');

    // 2. Nothing else gets on: the clock, an alert, a bulletin, my places. Next and Previous change the shot.
    for (const js of ['TVM.go(1,true)', 'TVM.go(1,false,true)', '__bulletin(); TVM.go(1,false)', 'TVM.go(0)']) { await p.evaluate(js); await p.waitForTimeout(500); s = await S(); assert.ok(s.seg === 'tornado' && s.on, js + ' put on ' + s.seg); }
    assert.deepEqual(await p.evaluate(() => ['.tv-main', '.tv-tick', '.tv-bug-now', '.wx-monitor'].filter(x => { const e = document.querySelector('#tvEl ' + x); return e && getComputedStyle(e).visibility !== 'hidden' && e.getClientRects().length && getComputedStyle(e).display !== 'none'; })), [], 'the ordinary screen, its ticker and the temperature are away');
    const shot0 = (await S()).shot; await p.evaluate(() => TVM.go(1)); const shot1 = (await S()).shot; await p.evaluate(() => TVM.go(-1)); assert.ok(shot0 !== shot1 && (await S()).shot === shot0, 'Next and Previous change the shot');

    // 3. The radar is drawn, and everything fits: both shots, every size.
    await wait(() => TVM._torn._C.view._S.frames.length); const ink = await p.evaluate(() => { const c = document.querySelector('.tor .stv-pane:not([hidden]) .stv-cv'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n / (d.length / 4); }); assert.ok(ink > 0.003, 'radar drawn: ' + ink);   // v3.184.0: the scan under this made-up warning is of a dry afternoon (the Radar Pro fixture), and most of what it drew was a wind farm and ground clutter, which no longer draw (2% of the picture then, under 1% now)
    for (const [width, height] of SIZES) for (const id of [0, 1]) {
      await p.setViewportSize({ width, height }); await p.evaluate(async i => { const C = TVM._torn._C; if (C.shot !== i) TVM.go(1); await new Promise(r => setTimeout(r, 450)); C.sig = ''; await __look(); }, id);
      const bad = await p.evaluate(want => {
        const bad = [], q = x => document.querySelector('#tvEl ' + x), r = e => (typeof e === 'string' ? q(e) : e).getBoundingClientRect(), hits = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
        const parts = ['.tv-top', '.tor-map', '.tor-rail', '.tor-do', '.tv-crawl'], can = r('.tv-c'); parts.forEach((a, i) => { const x = r(a); if (x.width < 60 || x.height < 15 || x.left < can.left - 1 || x.right > can.right + 1 || x.bottom > can.bottom + 1) bad.push(a + ' is off the picture'); parts.slice(i + 1).forEach(b => { if (hits(x, r(b))) bad.push(a + ' on ' + b); }); });
        [['.tv-h', '.tv-top'], ['.tv-lead', '.tv-top'], ['.tv-sub', '.tv-top'], ['.tor-left', '.tv-top']].forEach(([a, b]) => { const x = r(a), y = r(b); if (x.bottom > y.bottom + 1 || x.top < y.top - 1 || x.right > y.right) bad.push(a + ' runs out of ' + b); }); ['.tv-h', '.tv-lead', '.tv-sub', '.tv-bug', '.tv-modes'].forEach(a => { if (hits(r('.tor-left'), a.startsWith('.tv-bug') || a === '.tv-modes' ? r(a) : textBox(q(a)))) bad.push('the minutes left on ' + a); });
        function textBox(e) { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect(); }
        document.querySelectorAll('.tor-rail > *, .tor-do li, .tor-do h2').forEach(e => { const x = r(e), box = r(e.closest('.tor-rail,.tor-do')); if (x.bottom > box.bottom + 1 || x.right > box.right + 1 || e.scrollWidth > e.clientWidth + 2 || e.scrollHeight > e.clientHeight + 3) bad.push((e.className || e.textContent.slice(0, 18)) + ' is cut'); });
        document.querySelectorAll('.tor .stv-pane:not([hidden])').forEach(e => { const c = r(e.querySelector('.stv-cap')), m = r(e); if (c.right > m.right + 1 || c.height > m.height * 0.35) bad.push('caption ' + e.dataset.m); });
        const small = [...document.querySelectorAll('.tor-where > b, .tor-eta b, .tor-do li')].filter(e => parseFloat(getComputedStyle(e).fontSize) * can.width / q('.tv-c').offsetWidth < (innerWidth < 500 ? 8.5 : 12)); if (small.length) bad.push('too small to read: ' + small[0].textContent.slice(0, 20));
        const n = document.querySelectorAll('.tor .stv-pane:not([hidden])').length; if (n !== (want ? 2 : 1)) bad.push(n + ' panes'); if (!q('.tor-where').textContent || !q('.tor-eta')) bad.push('the arrival is gone'); return bad;
      }, id);
      assert.deepEqual(bad, [], width + 'x' + height + ' shot ' + id + ': ' + bad.join('; '));
      if (process.env.TOR_SHOTS) await p.screenshot({ path: path.join(process.env.TOR_SHOTS, width + 'x' + height + '-' + id + '.jpg'), type: 'jpeg', quality: 80 });
    }
    await p.setViewportSize({ width: 1376, height: 1032 });
    console.log('PASS a tornado warning takes the channel by itself, keeps it, and says how far, when and what to do (' + SIZES.length * 2 + ' layouts)');

    // 4. Updated: confirmed. Then a graver one; then the storm past the place; then very near.
    await feed([{ ...ONE, msg: 2, age: 1, seen: true, storm: [-4, 1] }]); s = await S(); assert.match(s.known, /Confirmed Weather spotters confirmed tornado/); assert.match(s.note, /^Warning updated at/); assert.match(s.where, /4 miles west/);
    await feed([{ ...ONE, msg: 2, age: 0.8, seen: true, threat: 'CONSIDERABLE', storm: [-3, 1] }]); s = await S(); assert.equal(s.lead, 'Oconomowoc is in this warning. This is a particularly dangerous situation'); assert.match(s.known, /Damage threat Considerable/);
    await feed([{ ...ONE, msg: 3, age: 0, seen: true, threat: 'CATASTROPHIC', storm: [-1, 0.2] }]); s = await S(); assert.equal(s.h, 'Tornado Emergency'); assert.match(s.known, /Catastrophic/); assert.match(s.where, /Here now/); assert.match(s.cls, /tor-emer/);
    await feed([{ ...ONE, msg: 4, age: 12, storm: [3, 0] }]); s = await S(); assert.match(s.where, /3 miles east.*It may not be clear of Oconomowoc yet\. Worked out from where the warning put it at \d+:\d\d [AP]M/, 'three miles beyond, on an estimate, is not past'); assert.doesNotMatch(s.where, /moved past|Nearest/);
    await p.evaluate(() => { const S = TVM._torn._C.view._S; S.cells = [{ id: 'A1', rad: 'kmkx', lat: 43.1117, lon: -88.459, tvs: true, meso: 9, t: Date.now() - 180000, size: 1, dbz: 60, top: 40 }]; });
    await feed([{ ...ONE, msg: 5, age: 12, storm: [3, 0] }]); s = await S(); assert.match(s.known, /Tornado signature on the radar 2 miles east of Oconomowoc, \d+:\d\d [AP]M scan/); await p.evaluate(() => { TVM._torn._C.view._S.cells = null; });
    await p.evaluate(() => { const was = __tor; window.__torWas = was; window.__tor = o => { const f = was(o); f.properties.description = f.properties.description.replace('located over Concord', 'located over Oconomowoc'); return f; }; });
    await feed([{ ...ONE, msg: 5, age: 2, storm: [7, 0] }]); s = await S(); assert.match(s.where, /At \d+:\d\d [AP]M the Weather Service had it over Oconomowoc\. It may not be clear yet/, 'never past while the office has it over the place'); assert.doesNotMatch(s.where, /moved past/); await p.evaluate(() => { window.__tor = __torWas; });
    await feed([{ ...ONE, msg: 6, age: 0, storm: [7, 0] }]); s = await S(); assert.match(s.where, /7 miles east.*It has moved past Oconomowoc\. Stay sheltered/); assert.doesNotMatch(s.where, /Nearest/);
    // the feed stops answering: it stays, on what it knows
    await p.evaluate(async () => { window.__down = true; await __look(); }); s = await S(); assert.ok(s.on && s.seg === 'tornado', 'kept when the feed fails'); await p.evaluate(() => { window.__down = false; });
    // 5. The next warning takes over the storm
    await feed([{ n: 2, box: [-3, -6, 22, 7], storm: [-6, -1], from: 270, kt: 30, age: 1 }]); s = await S(); assert.equal(s.key, 'kmkx-tow-0002'); assert.match(s.note, /^Now on the warning issued at/); assert.equal(s.lead, 'Oconomowoc is in this warning'); assert.ok(s.on);
    console.log('PASS it follows updates and the next warning, says when it is confirmed or an emergency, and stays when the feed fails');

    // the office lets it run out: still in force, so stay sheltered, but no "take cover now" and no arrival time; another one that holds goes first
    await p.evaluate(() => { const was = __tor; window.__torWas = was; window.__tor = o => { const f = was(o); if (o.act === 'EXP') { f.properties.description = 'The tornado threat has diminished and the Tornado Warning will be\nallowed to expire. However, large hail and damaging winds remain\nlikely.\n\nA Tornado Watch remains in effect.'; f.properties.instruction = null; } return f; }; });
    await feed([{ n: 2, msg: 2, act: 'EXP', left: 6, box: [-3, -6, 22, 7], storm: [-6, -1], from: 270, kt: 30, age: 0 }]); s = await S(); assert.equal(s.h, 'Tornado Warning ending'); assert.match(s.lead, /^Still in force for Oconomowoc until/); assert.match(s.where, /The tornado threat has diminished and the Tornado Warning will be allowed to expire/); assert.match(s.act, /^Stay sheltered/); assert.doesNotMatch(s.where + s.act + s.known, /Take cover now|Nearest|Rotation on radar/); assert.match(s.crawl, /^Tornado warning ending/);
    if (process.env.TOR_SHOTS) await p.screenshot({ path: path.join(process.env.TOR_SHOTS, 'ending.jpg'), type: 'jpeg', quality: 85 });
    await feed([{ n: 2, msg: 2, act: 'EXP', left: 6, box: [-3, -6, 22, 7], storm: [-6, -1], from: 270, kt: 30, age: 0 }, { n: 8, box: [-20, -9, 4, 4], storm: [-14, -2], from: 260, kt: 35, age: 1 }]); s = await S(); assert.equal(s.key, 'kmkx-tow-0008'); assert.match(s.act, /^Take cover now/);
    await feed([{ n: 2, msg: 2, act: 'EXP', left: 6, box: [-3, -6, 22, 7], storm: [-6, -1], from: 270, kt: 30, age: 0 }]); assert.equal((await S()).h, 'Tornado Warning ending'); await p.evaluate(() => { window.__tor = __torWas; });
    // 6. Over: said, with what is still in force, and then the channel goes on.
    await p.evaluate(() => { window.__also = [{ id: 'sv', event: 'Severe Thunderstorm Warning', status: 'Actual', onset: Date.now() - 6e5, ends: Date.now() + 12e5, desc: '', area: '' }, { id: 'tw', event: 'Tornado Watch', status: 'Actual', onset: Date.now() - 6e6, ends: Date.now() + 72e5, desc: '', area: '' }, { id: 'sx', event: 'Flash Flood Warning', status: 'Actual', onset: Date.now() - 6e6, ends: Date.now() + 3e4, desc: '', area: '' }]; TVM._CFG.fast = true; }); await feed([]); s = await S();
    assert.equal(s.h, 'Tornado warning over'); assert.match(s.where, /was lifted/); assert.match(s.rep, /Still in force here.*Severe Thunderstorm Warning.*Tornado Watch/); assert.doesNotMatch(s.rep, /Flash Flood/, 'one that ends this minute is not listed'); assert.doesNotMatch(s.act, /Take cover now/);
    await wait(() => !TVM._torn.on() && TVM._S.cur && TVM._S.cur.id !== 'tornado'); s = await S(); assert.doesNotMatch(s.cls, /\btornado\b|tor-/); assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('#tvEl .tv-main')).visibility), 'visible'); await p.evaluate(() => { window.__also = []; TVM._CFG.fast = false; });

    /* v3.173.1: the ending with only a watch left, and with nothing left: the strip keeps its place and says something. At DeRidder, Louisiana, on
       22 December 2026 it dropped behind the advice and left the foot of the screen bare for the twenty seconds. */
    for (const left of ['watch', 'nothing']) {
      await feed([{ ...ONE, n: left === 'watch' ? 11 : 12 }]); await wait(() => TVM._torn.on() && TVM._S.dur > 0); await p.evaluate(l => { TVM._CFG.fast = true; window.__also = l === 'watch' ? [{ id: 'tw', event: 'Tornado Watch', status: 'Actual', onset: Date.now() - 6e6, ends: Date.now() + 36e5, desc: '', area: '' }] : []; }, left); await feed([]); s = await S(); assert.equal(s.h, 'Tornado warning over');
      const foot = await p.evaluate(() => { const r = x => document.querySelector('#tvEl ' + x).getBoundingClientRect(), c = r('.tv-crawl'), d = r('.tor-do'), can = r('.tv-c'); return { gap: Math.round(c.top - d.bottom), end: Math.round(can.bottom - c.bottom), h: Math.round(c.height), shown: !document.querySelector('#tvEl .tv-crawl').classList.contains('hidden') }; });
      assert.ok(foot.shown && Math.abs(foot.gap) <= 2 && Math.abs(foot.end) <= 1 && foot.h > 40, left + ' left: ' + JSON.stringify(foot)); assert.match(s.crawl, left === 'watch' ? /warning for Oconomowoc is over.*Tornado Watch until/ : /warning for Oconomowoc is over/); if (process.env.TOR_SHOTS) await p.screenshot({ path: path.join(process.env.TOR_SHOTS, 'over-' + left + '.jpg'), type: 'jpeg', quality: 85 });
      await wait(() => !TVM._torn.on()); await p.evaluate(() => { TVM._CFG.fast = false; window.__also = []; });
    }

    // 7. Beside it, 6 miles from its edge: amber, not told to take cover. Named by it, a mile outside: told to.
    const NEAR = { n: 3, box: [6, -4, 24, 8], storm: [12, 2], from: 90, kt: 30, names: 'Pewaukee, Sussex and Hartland' };
    await feed([NEAR]); await wait(() => TVM._torn.on() && TVM._S.dur > 0); s = await S(); assert.match(s.cls, /tor-near/); assert.equal(s.lead, 'Oconomowoc is not in this warning. Its edge is 6 miles away'); assert.match(s.act, /^Be ready/); assert.match(s.where, /12 miles east/); assert.match(s.where, /Nearest Oconomowoc about/); assert.equal(s.held, true); assert.match(s.k, /nearby/); assert.match(s.crawl, /For anyone in the warning: Move to/);
    await feed([{ ...NEAR, n: 4, box: [1, -4, 24, 8], names: 'Southeastern Oconomowoc, Pewaukee and Sussex' }]); s = await S(); assert.equal(s.lead, 'Oconomowoc is named in this warning'); assert.match(s.act, /^Take cover now/); assert.doesNotMatch(s.cls, /tor-near/);
    await feed([{ ...NEAR, n: 5, box: [1, -4, 24, 8], names: 'Oconomowoc Lake, Pewaukee and Sussex' }]); s = await S(); assert.match(s.lead, /not in this warning/, 'another town whose name begins the same is not this one');
    // the storm leaves: on Local the channel goes back at once when the place was only near it, and says so when it had been in it
    await feed([{ ...NEAR, n: 5, msg: 2, box: [4, -4, 24, 8], storm: [14, 2], from: 270, names: 'Pewaukee and Sussex' }]); await wait(() => !TVM._torn.on() && TVM._S.dur > 0); s = await S(); assert.notEqual(s.seg, 'tornado'); assert.equal(s.held, false);
    await feed([{ ...ONE, n: 7 }]); await wait(() => TVM._torn.on() && TVM._S.dur > 0); await p.evaluate(() => { TVM._CFG.fast = true; }); await feed([{ ...ONE, n: 7, msg: 2, box: [5, -4, 24, 8], storm: [12, 0], names: 'Pewaukee and Sussex' }]); s = await S(); assert.equal(s.h, 'Tornado warning moves on'); assert.match(s.where, /no longer covers Oconomowoc It goes on 5 miles away, until/); await wait(() => !TVM._torn.on()); await p.evaluate(() => { TVM._CFG.fast = false; });
    // 8. 30 miles off: Local goes on as it was, Storm covers it, and going back to Local is not "over".
    await feed([]); await p.evaluate(() => { TVM._CFG.fast = true; TVM._torn._C.ended && (TVM._torn._C.ended = null); }); await p.evaluate(() => TVM.go(1)); await wait(() => !TVM._torn.on()); await p.evaluate(() => { TVM._CFG.fast = false; });
    await feed([{ n: 6, box: [30, -5, 50, 6], storm: [34, 0], from: 270, kt: 30 }]); s = await S(); assert.equal(s.on, false, 'Local is not taken by one 30 miles off');
    const show = () => p.evaluate(() => document.querySelector('#tvEl .tv-stage').click());   // v3.235.0: the channel buttons leave the glass when it is not touched; a touch brings them back, and then one is chosen
    await show(); await p.locator('[data-program-choice="storm"]').tap(); await wait(() => TVM._torn.on() && TVM._S.dur > 0); s = await S(); assert.match(s.lead, /not in this warning\. Its edge is 30 miles away/); assert.equal(s.held, false);
    await show(); await p.locator('[data-program-choice="local"]').tap(); await wait(() => !TVM._torn.on() && TVM._S.dur > 0); s = await S(); assert.notEqual(s.h, 'Tornado warning over'); assert.notEqual(s.seg, 'tornado');
    // 9. A link to one screen stays on that screen
    await p.evaluate(() => { TVM._CFG.seg = 'now'; TVM.go(0); }); await feed([ONE]); s = await S(); assert.equal(s.on, false, 'a single-screen link is left alone');
    assert.deepEqual(errors, []); console.log('PASS a place beside a warning, one the warning names, the Storm channel\'s reach, and the end');
  } catch (e) { if (process.env.TOR_SHOTS) await p.screenshot({ path: path.join(process.env.TOR_SHOTS, 'fail.jpg'), type: 'jpeg' }); if (errors.length) console.error(errors.slice(0, 3)); throw e; } finally { await p.close(); }
}
/* In step with the radar (v3.176.0). The storm of the warning for Chickasha and Tuttle, Oklahoma, of 22 December 2026 on KTLX's own sweeps (tests/data/
   sweeps-20261222.json.gz), moved to Oconomowoc with its warning, whose last message was 18 minutes old: what it states lies in the storm's heavy
   rain on one of the last seven sweeps. The spot has to lie in it on every sweep, on the tornado screen and in Storm view, and what is drawn and
   said has to be of the sweep on show. */
async function measured(browser, base) {
  const p = await browser.newPage({ viewport: { width: 1376, height: 1032 }, hasTouch: true, serviceWorkers: 'block' }), errors = []; p.on('pageerror', e => errors.push(e.message + '\n' + e.stack));
  await p.route('**/*', r => { const u = new URL(r.request().url()); return u.origin === new URL(base).origin && !/^\/(p|api)\//.test(u.pathname) ? r.continue() : r.abort(); });
  await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); await p.evaluate(setupTV); await p.evaluate(fixture);
  const SW = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'data', 'sweeps-20261222.json.gz'))))[0], wait = (f, a) => p.waitForFunction(f, a, { timeout: 20000 });
  await p.evaluate(SW => {
    const KM = 111.195, D = Math.PI / 180, LA = 43.1117, LO = -88.4993, lat = LA + 35 / KM, lon = LO + 18 / (KM * Math.cos(lat * D)), last = SW.sweeps[SW.sweeps.length - 1].t; window.__lag = {}; window.__live = {};
    const now0 = Date.now(), shift = now0 - 100000 - last, F = SW.sweeps.map(w => { const b = atob(w.v), v = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) v[i] = b.charCodeAt(i); return { t: w.t + shift, mom: { REF: { n: w.ng, r0: w.r0, dr: w.dr, sc: w.sc, of: w.of, rads: w.az.map((az, i) => ({ az, w: 0.5, v: v.subarray(i * w.ng, (i + 1) * w.ng) })) }, VEL: null } }; });
    HRMAP._pro.times = id => Promise.resolve(F.map((f, i) => ({ url: 'fix:' + i + ':' + (__lag[id] || 0), t: f.t - (__lag[id] || 0) * 60000 }))); HRMAP._pro.live = id => Promise.resolve(__live[id] ? [{ t: Date.now() - 60000, src: { key: id, chunks: [], end: false } }] : []); L2.num = () => Promise.resolve(null);
    L2.read = u => { const q = u.split(':'), f = F[+q[1]]; return Promise.resolve({ lat, lon, cut: { t: f.t - q[2] * 60000, mom: Object.assign({}, f.mom) } }); };
    /* what the message of 5:59 PM states: 34.87, -97.90 from 247 degrees at 41 knots */
    const kx = KM * Math.cos(SW.lat * D), e = ((-97.9 - SW.lon) * kx + 18) / 1.609344, n = ((34.87 - SW.lat) * KM + 35) / 1.609344, age = (now0 - (Date.parse('2026-12-22T23:59:00Z') + shift)) / 60000, back = 41 * 1.15078 * age / 60; window.__storm = { n: 41, box: [-32, -18, 14, 9], storm: [e + back * Math.sin(67 * D), n + back * Math.cos(67 * D)], from: 247, kt: 41, age, left: 30 };
    /* the spot drawn in a pane, and the heaviest rain within a mile of it on the sweep on show */
    window.__spot = (S, T, pane) => { const f = S.frames[S.idx], g = pane.querySelector('.stv-spot'), c = pane.querySelector('.stv-pulse'), m = g && /translate\(([-\d.]+),([-\d.]+)\)/.exec(g.getAttribute('transform') || ''), xy = m ? [+m[1], +m[2]] : c ? [+c.getAttribute('cx'), +c.getAttribute('cy')] : null; if (!f || !xy) return null; const ll = S.V.inv(xy[0], xy[1]); let k = 0; for (let y = -1.5; y <= 1.5; y += .75) for (let x = -1.5; x <= 1.5; x += .75) { const v = T.valueAt(f, 'REF', ll[0] + x / (KM * Math.cos(ll[1] * D)), ll[1] + y / KM); if (v != null && isFinite(v) && v > k) k = v; } return { t: f.t, ll, dbz: Math.round(k) }; };
  }, SW);
  try {
    await p.evaluate(() => TVM.go(1)); await wait(() => TVM._S.cur && TVM._S.dur > 0); await p.evaluate(async () => { window.__feed = [__tor(__storm)]; await __look(); }); await wait(() => TVM._torn.on());
    await wait(() => TVM._torn._C.view._S.frames.length >= 6 && document.querySelector('.tor-where')); await p.waitForTimeout(1200);
    // 10. Every sweep of the loop: the spot on its storm, the line's miles for that minute, the radar's own rotation mark carried to it
    await p.evaluate(() => { const S = TVM._torn._C.view._S, t = S.frames[S.frames.length - 1].t; S.cells = [{ id: 'B2', rad: 'kmkx', lat: 43, lon: -88.7, tvs: false, meso: '9', t: t - 4 * 60000, size: 1, dbz: 60, top: 40, sknt: 41, drct: 247 }]; });
    await p.evaluate(() => TVM._torn._C.view.data());
    const l = await p.evaluate(async () => { const C = TVM._torn._C, S = C.view._S, o = {}, t0 = Date.now(); while (Date.now() - t0 < 9000) { const pane = document.querySelector('.tor .stv-pane:not([hidden])'), x = pane && S.V && __spot(S, C.view._t, pane); if (x) { const lb = pane.querySelector('.stv-link text'), cm = pane.querySelector('.stv-cellm'), m = cm && cm.style.display !== 'none' && /translate\(([-\d.]+),([-\d.]+)\)/.exec(cm.getAttribute('transform')); x.link = lb ? lb.textContent : ''; x.cap = pane.querySelector('.stv-cap').innerText.replace(/\s+/g, ' '); x.cell = m ? S.V.inv(+m[1], +m[2]) : null; x.mi = STORMV.miles(x.ll, [+currentLon, +currentLat]); o[x.t] = x; } await new Promise(r => setTimeout(r, 25)); } return Object.values(o).sort((a, b) => a.t - b.t); });
    assert.ok(l.length >= 5, 'the loop runs by itself, sweep by sweep: ' + l.length); const dry = l.filter(x => x.dbz < 44); assert.equal(dry.length, 0, 'off its storm on ' + dry.length + ' of ' + l.length + ' sweeps: ' + l.map(x => x.dbz).join(', '));
    const mi = (a, b) => Math.hypot((a[0] - b[0]) * 69.05 * Math.cos(43.1 * Math.PI / 180), (a[1] - b[1]) * 69.05), hm = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' }), z = l[l.length - 1];
    assert.ok(mi(l[0].ll, z.ll) > 8, 'it moves with the loop'); for (const x of l) { assert.ok(x.cap.includes(hm(x.t)), x.cap); if (x.link) assert.equal(x.link, Math.round(x.mi) + ' mi at ' + hm(x.t).replace(/ [AP]M/, '')); } assert.ok(l.some(x => x.link), 'the miles are on the map');
    const c0 = [-88.7, 43]; assert.ok(z.cell && Math.abs(mi(z.cell, c0) - 41 * 1.15078 * 4 / 60) < 0.3, 'a rotation mark four minutes older than the sweep is carried on to it'); assert.ok(l.every(x => !x.cell || Math.abs(mi(x.cell, c0) - 41 * 1.15078 * Math.abs(x.t - (z.t - 240000)) / 36e5) < 0.3), 'and back with the loop');
    let s = await p.evaluate(state); const run = 41 * 1.15078 * (await p.evaluate(() => Date.now()) - z.t) / 36e5, a = 67 * Math.PI / 180, far = mi([z.ll[0] + run * Math.sin(a) / (69.05 * Math.cos(z.ll[1] * Math.PI / 180)), z.ll[1] + run * Math.cos(a) / 69.05], [-88.4993, 43.1117]);
    assert.ok(Math.abs(+/The storm is (\d+) mile/.exec(s.where)[1] - far) < 1.1, s.where + ' against ' + far.toFixed(1)); assert.match(s.where, new RegExp('Measured on the ' + hm(z.t) + ' radar scan and carried on from there\\. It can be a few miles off\\.')); if (process.env.TOR_SHOTS) await p.screenshot({ path: path.join(process.env.TOR_SHOTS, 'measured.jpg'), type: 'jpeg' });
    // 11. The radar falls 13 minutes behind: the next one whose own scans come takes over, and gives it back
    const was = await p.evaluate(() => TVM._torn._C.view._S.site.id), site = () => p.evaluate(() => { const S = TVM._torn._C.view._S; return { id: S.site.id, late: S.late && S.late.id }; });
    await p.evaluate(async id => { __lag[id] = 13; const v = TVM._torn._C.view, S = v._S; (S.near || []).forEach(x => { if (x.id !== id) __live[x.id] = 1; }); S.site = null; v.shot('ref', true); }, was); await wait(() => { const S = TVM._torn._C.view._S; return S.whole && !S.radBusy; }); await p.evaluate(() => TVM._torn._C.view._t.keepUp()); await wait(id => { const S = TVM._torn._C.view._S; return S.site.id !== id && S.whole; }, was); let r = await site(); assert.equal(r.late, was);
    await p.evaluate(() => { TVM._torn._C.view._S.late.at = 0; TVM._torn._C.view._t.keepUp(); }); await p.waitForTimeout(700); r = await site(); assert.notEqual(r.id, was, 'not back while it is still late');
    await p.evaluate(id => { __lag[id] = 0; __live[id] = 1; TVM._torn._C.view._S.late.at = 0; TVM._torn._C.view._t.keepUp(); }, was); await wait(id => { const S = TVM._torn._C.view._S; return S.site.id === id && !S.late && S.whole; }, was);
    // 12. Storm view, the same storm: on it on every sweep, and it says that it was measured
    const v = await p.evaluate(async () => { const w = TVM._torn._C.w; SEVL._S.d.warn = [w]; SEVL._S.list = [w]; STORMV.open(w.key); const S = STORMV._S; for (let i = 0; i < 200 && !(S.whole && S.st && S.st.P); i++) await new Promise(r => setTimeout(r, 100)); await new Promise(r => setTimeout(r, 600)); const sl = document.querySelector('.stv-slider'), o = []; for (let i = 0; i < S.frames.length; i++) { sl.value = String(i); sl.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => setTimeout(r, 40)); o.push(__spot(S, STORMV._t, document.querySelector('#stormView .stv-pane'))); } const t = document.querySelector('.stv-note').textContent; STORMV.close(); return { o, t }; });
    assert.ok(v.o.length >= 6 && v.o.every(x => x && x.dbz >= 44), 'Storm view off its storm: ' + v.o.map(x => x && x.dbz).join(', ')); assert.match(v.t, /measured on each sweep/);
    assert.deepEqual(errors, []); console.log('PASS in step with the radar: the spot on its storm on ' + l.length + ' of ' + l.length + ' sweeps of the loop and ' + v.o.length + ' of ' + v.o.length + ' in Storm view, and a late radar handed over and back');
  } catch (e) { if (process.env.TOR_SHOTS) await p.screenshot({ path: path.join(process.env.TOR_SHOTS, 'fail.jpg'), type: 'jpeg' }); if (errors.length) console.error(errors.slice(0, 3)); throw e; } finally { await p.close(); }
}
async function run() { const b = await launch(true); try { const base = process.argv[2] || 'http://127.0.0.1:8080'; if (!process.env.TOR_ONLY) await tornado(b, base); await measured(b, base); } finally { await b.close(); } }
if (require.main === module) run().catch(e => { console.error(e); process.exitCode = 1; });
