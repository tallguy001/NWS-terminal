'use strict';
/* The Live cams by state page (v3.201.0). No network: the Worker's own /api/livecams code answers, with every listed stream played as live.
   - The loaded place's state opens at the top with its cameras nearest first and the distance on each card; in Buffalo, Buffalo's come first.
   - Going to another place opens that state and closes the one that had opened itself; a state the reader opened stays as it was left.
   - A state with a camera within 100 miles is nearest first too; one farther off stays by town, A to Z, with no distances.
   - Every camera confirmed live has a picture (v3.202.0): a recent frame as it is, one its channel chose dimmed and marked "File photo" with its
     date; one that will not load leaves the play card, with one play mark; one not confirmed live has none.
     node tests/check_livecams_page.cjs <base url> [site folder] */
const assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path'), { launch } = require('./lib.cjs');
let n = 0; const ok = (name, note) => { n++; console.log('  PASS  ' + name + (note ? '  ' + note : '')); };
(async () => {
  const base = process.argv[2], site = process.argv[3] || path.join(__dirname, '..'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nwst-lcp-')), mod = path.join(tmp, 'w.mjs');
  fs.writeFileSync(mod, fs.readFileSync(path.join(site, '_worker.js'), 'utf8') + '\nexport { LIVECAMS };\n');
  const W = await import('file://' + mod), real = globalThis.fetch;
  globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
  const naval = W.LIVECAMS.find(x => x.key === 'bnp-park').vid, sheas = W.LIVECAMS.find(x => x.key === 'wivb-sheas').vid, off = W.LIVECAMS.find(x => x.key === 'btpm-roof').vid, picAsks = [];
  globalThis.fetch = async (u) => { if (String(u).startsWith('https://i.ytimg.com/')) return new Response(null, { status: 200, headers: { ETag: String(u).includes(naval) ? '"1688150000"' : '"4321"' } }); const ids = new URL(String(u)).searchParams.get('id'); if (!ids) return new Response('', { status: 404 });
    return new Response(JSON.stringify({ items: W.LIVECAMS.filter(c => ids.split(',').includes(c.vid) && c.vid !== off).map(c => ({ id: c.vid, snippet: { title: (c.match ? c.match.split('|')[0] : c.town) + ' ' + c.tag, liveBroadcastContent: 'live' } })) })); };
  const browser = await launch(false);
  try {
    const c = await browser.newContext({ viewport: { width: 1180, height: 820 }, serviceWorkers: 'block' }), p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message));
    await p.route('**/*', async r => { const u = new URL(r.request().url());
      if (u.hostname === 'i.ytimg.com') return u.pathname.includes(sheas) ? r.abort() : r.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"><rect width="480" height="360" fill="#48a"/></svg>' });
      if (u.pathname === '/api/livepics') picAsks.push(u.searchParams.get('v').split(',').length);
      if (u.pathname === '/api/livecams' || u.pathname === '/api/livepics') { const a = await W.default.fetch(new Request('https://nws.test' + u.pathname + u.search, { headers: { 'Sec-Fetch-Site': 'same-origin' } }), { YOUTUBE_API_KEY: 'test-key-1' }, { waitUntil: q => q }); return r.fulfill({ status: a.status, contentType: 'application/json', body: await a.text() }); }
      return u.origin === new URL(base).origin && !/^\/(p|api)\//.test(u.pathname) ? r.continue() : r.abort(); });
    await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => typeof CAMS !== 'undefined' && typeof LAND !== 'undefined');
    const go = async (name, lat, lon) => { await p.evaluate(([name, lat, lon]) => { document.documentElement.classList.remove('landing'); document.getElementById('resultsEl').classList.remove('hidden'); const [city, state] = name.split(', ');
      _lastLoc = name; currentLat = lat; currentLon = lon; locTimezone = 'America/New_York'; _nwsPoints = { relativeLocation: { properties: { city, state } } }; document.getElementById('locName').textContent = name; CAMS.reset(); switchSection('livecams'); }, [name, lat, lon]); await p.waitForTimeout(500); };
    const look = () => p.evaluate(() => [...document.querySelectorAll('#lstContainer .lst-state')].map((s, i) => ({ st: s.id.slice(4), i, open: s.classList.contains('is-open') && !s.querySelector('.lst-body').hidden, here: !!s.querySelector('.lst-here'), order: (s.querySelector('.lst-order') || {}).textContent || '',
      cards: [...s.querySelectorAll('.cam-card')].map(k => ({ title: k.querySelector('.cam-title').textContent, sub: k.querySelector('.cam-sub').textContent })) })).filter(s => s.open));
    const mi = k => { const m = /^([\d.]+) mi [NSEW]{1,3} \u00B7 /.exec(k.sub); assert(m, 'no distance on ' + JSON.stringify(k)); return +m[1]; }, town = k => k.sub.replace(/^[\d.]+ mi [NSEW]+ \u00B7 /, '');
    const nearest = (s, what) => { const d = s.cards.map(mi); d.forEach((x, i) => assert(!i || x >= d[i - 1], what + ': ' + JSON.stringify(s.cards.slice(i - 1, i + 1)))); return d; };

    await go('Buffalo, NY', 42.8867, -78.8784); let o = await look();
    assert.deepEqual(o.map(s => [s.st, s.i, s.here]), [['NY', 0, true]], JSON.stringify(o.map(s => s.st))); let ny = o[0], d = nearest(ny, 'New York from Buffalo');
    assert.equal(ny.cards.length, W.LIVECAMS.filter(x => x.st === 'NY').length + await p.evaluate(() => [...document.querySelectorAll('#lst-NY .cam-card')].filter(k => !/YouTube/.test(k.textContent)).length)); assert.equal(ny.order, 'Nearest to Buffalo first');
    const buf = ny.cards.filter(k => town(k) === 'Buffalo, NY').length; assert(buf >= 4 && ny.cards.slice(0, buf).every(k => town(k) === 'Buffalo, NY'), 'Buffalo\u2019s cameras are not first: ' + JSON.stringify(ny.cards.slice(0, 7)));
    ok('In Buffalo, New York is open at the top with Buffalo\u2019s cameras first', buf + ' in Buffalo, then ' + town(ny.cards[buf]) + ' at ' + d[buf] + ' mi; last ' + town(ny.cards[ny.cards.length - 1]) + ' at ' + d[d.length - 1] + ' mi');

    const pics = await p.evaluate(async () => { document.querySelectorAll('#lst-NY img').forEach(i => { i.loading = 'eager'; }); await new Promise(q => setTimeout(q, 700)); const vis = e => !!e && getComputedStyle(e).display !== 'none';
      return [...document.querySelectorAll('#lst-NY .cam-card')].filter(k => /YouTube/.test(k.textContent)).map(k => { const b = k.querySelector('.cam-shot'), i = b.querySelector('img'), f = b.querySelector('.cam-file');
        return { yt: b.dataset.yt, img: !!i, src: i ? i.src : '', dim: i ? getComputedStyle(i).filter : '', file: vis(f) ? f.textContent : '', mark: vis(b.querySelector('.cam-wv-play')), label: b.getAttribute('aria-label') }; }); });
    const pic = v => pics.find(x => x.yt === v), rest = pics.filter(x => ![naval, sheas, off].includes(x.yt));
    assert(rest.length > 50 && rest.every(x => x.img && x.mark && !x.file && x.dim === 'none' && /hqdefault_live\.jpg\?t=\d+$/.test(x.src)), 'a recent frame is missing or marked: ' + JSON.stringify(rest.find(x => !x.img || !x.mark || x.file || x.dim !== 'none')));
    assert.equal(pic(naval).file, 'File photo \u00B7 Jun 2023'); assert.match(pic(naval).dim, /brightness/); assert.match(pic(naval).label, /file photo from Jun 2023/);
    assert.deepEqual([pic(sheas).img, pic(sheas).mark, pic(sheas).file], [false, false, ''], 'a picture that will not load: ' + JSON.stringify(pic(sheas))); assert.deepEqual([pic(off).img, pic(off).mark], [false, false], 'a camera off the air has a picture');
    ok('Each camera has its picture, an old one marked and dated', rest.length + ' frames; Naval Park \u201CFile photo \u00B7 Jun 2023\u201D; one that fails or is off the air keeps the play card');

    /* v3.211.0: which way each camera looks, with a compass turned the same way; nothing where it is not settled */
    const NAME = { N: 'north', NNE: 'north-northeast', NE: 'northeast', ENE: 'east-northeast', E: 'east', ESE: 'east-southeast', SE: 'southeast', SSE: 'south-southeast', S: 'south', SSW: 'south-southwest', SW: 'southwest', WSW: 'west-southwest', W: 'west', WNW: 'west-northwest', NW: 'northwest', NNW: 'north-northwest' }, KS = Object.keys(NAME);
    const says = v => !v ? null : v === 'turns' ? ['This camera turns', null] : [(v[0] === '~' ? 'Usually looks ' : 'Looking ') + NAME[v.replace('~', '')], KS.indexOf(v.replace('~', '')) * 22.5];
    const dirs = await p.evaluate(() => [...document.querySelectorAll('#lst-NY .cam-card')].map(k => { const l = k.querySelector('.cam-look'), h = l && l.querySelector('.h'); return { id: k.querySelector('.cam-shot').dataset.cam, l: l ? [l.textContent, h ? +/rotate\(([\d.]+)/.exec(h.getAttribute('transform'))[1] : null] : null, seen: l ? l.getBoundingClientRect().height > 10 : null }; }));
    let some = 0; for (const x of dirs) { const c = x.id && W.LIVECAMS.find(y => 'yt-' + y.key === x.id); if (!c) continue; assert.deepEqual(x.l, /\blooking (north|south|east|west)/i.test(c.title || '') ? null : says(c.look), c.key); if (x.l) { some++; assert(x.seen, c.key + ' is not on show'); } } assert(some > 30, 'only ' + some + ' cards say which way');
    await p.evaluate(() => document.querySelector('#lst-NY [data-cam="yt-ec-911"]').click()); assert.match(await p.evaluate(() => document.querySelector('#camModalFoot .cam-look').textContent), /^(Usually looks|Looking) north$/); await p.evaluate(() => CAMS.close());
    ok('Each card and the viewer say which way the camera looks, where it is settled', some + ' of ' + dirs.length + ' in New York');
    const by = await p.evaluate(() => { const f = c => { const l = CAMS.look(c); return l && (l.turns ? 'turns' : l.k + ' ' + l.deg); }, w = t => f({ src: 'windy', title: t });
      return { airport: f({ src: 'avwx', heading: 310, title: 'Watertown' }), north: f({ src: 'avwx', heading: 359, title: 'x' }), none: f({ src: 'avwx', heading: null, title: 'x' }), roof: f({ src: 'ssec', dirKey: 'northwest', title: 'Roof' }), roofSaid: f({ src: 'ssec', dirKey: 'west', title: 'Roof \u00B7 looking west' }),
        road: [f({ src: 'dot', dir: 'Northbound', title: 'I-94 NB' }), f({ src: 'wis', dir: 'Eastbound', title: 'I-94' })], windy: [w('Oconomowoc \u203A North-West: Lac La Belle'), w('West Albany \u203A North-west'), w('West Bend: Main Street'), w('Madison \u203A South'), w('Eau Claire \u203A North Barstow Street')], turns: f({ src: 'yt', look: 'turns', title: 'x' }) }; });
    assert.deepEqual(by, { airport: 'NW 310', north: 'N 359', none: null, roof: 'NW 315', roofSaid: null, road: [null, null], windy: ['NW 315', 'NW 315', null, 'S 180', null], turns: 'turns' });
    ok('An airport\u2019s heading and a webcam\u2019s title are read; a road\u2019s \u201CNorthbound\u201D never is');

    await p.evaluate(() => document.querySelector('[data-st="FL"]').click()); await p.waitForTimeout(400); o = await look(); const fl = o.find(s => s.st === 'FL');
    assert.equal(fl.order, 'By town, A to Z'); assert(fl.cards.length > 60 && fl.cards.every(k => !/ mi /.test(k.sub))); const t = fl.cards.map(k => k.sub.toLowerCase()); assert.deepEqual(t, t.slice().sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
    ok('A state far away stays by town, A to Z', 'Florida from Buffalo, ' + fl.cards.length + ' cameras, no distances');

    await go('Boston, MA', 42.3601, -71.0589); o = await look(); assert.deepEqual(o.map(s => s.st), ['MA', 'FL'], 'open after going to Boston: ' + o.map(s => s.st)); assert(o[0].here && o[0].i === 0); nearest(o[0], 'Massachusetts from Boston'); assert.match(town(o[0].cards[0]), /^Boston, MA/); assert.equal(o[0].order, 'Nearest to Boston first');
    ok('Going to Boston opens Massachusetts and closes New York', 'Florida, opened by hand, stays open');
    await p.evaluate(() => document.querySelector('[data-st="NH"]').click()); await p.waitForTimeout(400); o = await look(); const nh = o.find(s => s.st === 'NH'); nearest(nh, 'New Hampshire from Boston'); assert.equal(nh.order, 'Nearest to Boston first');
    ok('A state next door is nearest first too', 'New Hampshire from Boston: ' + town(nh.cards[0]) + ' at ' + mi(nh.cards[0]) + ' mi first');

    await p.evaluate(() => document.querySelector('[data-st="MA"]').click()); await go('Worcester, MA', 42.2626, -71.8023); o = await look(); assert(!o.some(s => s.st === 'MA'), 'a state closed by hand opened again within the state'); await p.evaluate(() => document.querySelector('[data-st="MA"]').click()); await p.waitForTimeout(300); o = await look(); assert.match(town(o[0].cards[0]), /^Worcester, MA/); nearest(o[0], 'Massachusetts from Worcester');
    ok('Another place in the same state sorts afresh and leaves what the reader closed closed', 'Worcester first');
    await p.evaluate(() => document.querySelector('#lstFilterNav [data-lnow="1"]').click()); o = await look(); nearest(o[0], 'Streaming now'); assert.match(await p.evaluate(() => CAMS.describeStates()), /Massachusetts \(\d+ cameras, \d+ streaming; nearest first\)/); ok('\u201CStreaming now\u201D keeps the order');
    /* v3.213.0: a camera in its owner's ipcamlive player: listed, credited, and opened in that player, muted; Terminal TV has it whether or not the browser plays HLS itself */
    await go('Dothan, AL', 31.2232, -85.3905); o = await look(); const al = o.find(s => s.st === 'AL'); assert(al && al.here, 'Alabama is not open in Dothan'); nearest(al, 'Alabama from Dothan'); assert.equal(al.cards.slice(0, 3).filter(k => town(k) === 'Dothan, AL').length, 3, JSON.stringify(al.cards.slice(0, 4)));
    const dn = await p.evaluate(async () => { const b = document.querySelector('#lst-AL [data-cam="ipc-dothan-main"]'), card = b.closest('.cam-card'), r = { card: card.textContent, img: b.querySelector('img') ? b.querySelector('img').src : '', note: document.querySelector('#lst-AL .lst-credits').textContent };
      b.click(); const f = document.querySelector('#camPlayer iframe'); r.frame = f.src; r.box = f.getAttribute('sandbox'); r.foot = document.getElementById('camModalFoot').textContent; CAMS.close();
      r.tv = (await CAMS.tvLive(31.2232, -85.3905, 100)).filter(x => x.c.src === 'ipc').map(x => x.c.id); r.st = (await CAMS.tvState('AL')).filter(c => c.src === 'ipc').length; r.says = CAMS.describeStates(); return r; });
    assert.match(dn.card, /Looking west-northwest/); assert.match(dn.card, /Cherry & Irwin Trial Lawyers/); assert.match(dn.note, /Cherry & Irwin Trial Lawyers(?:; [^,]+)*, in the owner\u2019s own ipcamlive\.com player/); assert.match(dn.foot, /via ipcamlive\.com/); assert.match(dn.says, /live camera, Cherry & Irwin/);
    assert.equal(dn.frame, 'https://g1.ipcamlive.com/player/player.php?alias=683df46e5f8e6&autoplay=1&mute=1'); assert(!/popups|top-navigation|forms/.test(dn.box)); assert.deepEqual(dn.tv.slice(0, 3), ['ipc-dothan-main', 'ipc-dothan-cityhall', 'ipc-dothan-oates']);
    const alIpc = fs.readFileSync(path.join(site, 'app.js'), 'utf8').split('\n').filter(l => /^\s*\{ id: 'ipc-[^']+', alias: /.test(l) && /, AL'/.test(l)).map(l => l.match(/id: '([^']+)'/)[1]);   /* others in Alabama may follow them (v3.239.0: WSFA's) */
    assert(alIpc.length >= 3 && dn.tv.slice(3).every(id => alIpc.includes(id)), dn.tv.join(' ')); assert.equal(dn.st, alIpc.length);
    ok('Dothan\u2019s three cameras lead Alabama, open in their owner\u2019s player and are there for Terminal TV', dn.tv.length + ' within reach, ' + dn.st + ' in the state');
    for (const w of [390, 360]) { await p.setViewportSize({ width: w, height: 844 }); await p.waitForTimeout(150); assert(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, w + ' px scrolls sideways'); } ok('It fits a phone', '390 and 360 px');
    /* v3.239.0: a station's player that waits for a tap, or is a set number of pixels wide. The viewer says to press play and fills itself with the player; Terminal TV, which can do neither, leaves both out */
    const q = await c.newPage(); q.on('pageerror', e => errors.push(e.message)); await q.addInitScript(() => { HTMLMediaElement.prototype.canPlayType = () => 'maybe'; });   // a browser that plays these stations' streams, as an iPad does
    await q.route('**/*', async r => { const u = new URL(r.request().url()); if (u.pathname === '/api/livecams') return r.fulfill({ status: 200, contentType: 'application/json', body: '{"cams":[]}' });
      if (u.hostname === 'api.wetmet.net' && /stream/.test(u.pathname)) return r.fulfill({ status: 200, contentType: 'text/html', body: '<body></body>' }); return u.origin === new URL(base).origin && !/^\/(p|api)\//.test(u.pathname) ? r.continue() : r.abort(); });
    await q.goto(base + '/', { waitUntil: 'domcontentloaded' }); await q.waitForFunction(() => typeof CAMS !== 'undefined' && typeof LAND !== 'undefined');
    const wv = fs.readFileSync(path.join(site, 'app.js'), 'utf8').split('\n').filter(l => /^\s*\{ id: 'wv-/.test(l)).map(l => ({ id: l.match(/id: '([^']+)'/)[1], tap: / tap: 1,/.test(l), w: +((l.match(/ w: (\d+),/) || [])[1] || 0), h: +((l.match(/ h: (\d+),/) || [])[1] || 0), town: l.match(/town: '([^']*)'/)[1], st: l.match(/town: '[^']*, ([A-Z]{2})'/)[1], lat: +l.match(/ lat: ([-\d.]+)/)[1], lon: +l.match(/ lon: ([-\d.]+)/)[1] }));
    const held = new Set(wv.filter(x => x.tap || x.w).map(x => x.id)); assert(held.size > 100, held.size + ' marked');
    const tvIds = await q.evaluate(async sts => { const o = []; for (const s of sts) o.push(...(await CAMS.tvState(s)).map(x => x.id)); o.push(...(await CAMS.tvLive(33.52, -86.81, 250)).map(x => x.c.id)); return o; }, [...new Set(wv.map(x => x.st))]);
    assert.deepEqual(tvIds.filter(i => held.has(i)), []); assert.equal(new Set(tvIds.filter(i => i.startsWith('wv-'))).size, wv.length - held.size);
    const view = async (x) => { await q.evaluate(([name, lat, lon]) => { document.documentElement.classList.remove('landing'); document.getElementById('resultsEl').classList.remove('hidden'); const [city, state] = name.split(', ');
        _lastLoc = name; currentLat = lat; currentLon = lon; locTimezone = 'America/New_York'; _nwsPoints = { relativeLocation: { properties: { city, state } } }; document.getElementById('locName').textContent = name; CAMS.reset(); switchSection('livecams'); }, [x.town, x.lat, x.lon]); await q.waitForSelector('#lst-' + x.st + ' [data-cam="' + x.id + '"]', { state: 'attached' });
      return q.evaluate(async id => { document.querySelector('[data-cam="' + id + '"]').click(); await new Promise(r => setTimeout(r, 300)); const s = document.getElementById('camPlayer').getBoundingClientRect(), f = document.querySelector('#camPlayer iframe'), b = f.getBoundingClientRect(), r = { s: [s.left, s.top, s.width, s.height], b: [b.left, b.top, b.width], own: f.offsetWidth, foot: document.getElementById('camModalFoot').textContent }; CAMS.close(); return r; }, x.id); };
    for (const [w, h] of [[1180, 820], [390, 844]]) { await q.setViewportSize({ width: w, height: h });
      for (const x of [wv.find(x => x.w === 640 && !x.h), wv.find(x => x.w === 500 && x.h), wv.find(x => x.w === 300), wv.find(x => x.tap && !x.w), wv.find(x => !x.tap && !x.w)]) { const v = await view(x), k = x.w ? v.s[2] / x.w : 1, near = (a, b, what) => assert(Math.abs(a - b) < 1.5, x.id + ' at ' + w + ': ' + what + ' ' + a + ', not ' + b);
        assert(v.s[2] > 200, 'no viewer'); assert.equal(/Press play in the picture/.test(v.foot), x.tap, x.id + ': ' + v.foot);
        if (!x.w) { near(v.b[2], v.s[2], 'width'); continue; } assert.equal(v.own, x.w + 16); near(v.b[0] + 8 * k, v.s[0], 'left edge'); near(v.b[2] - 16 * k, v.s[2], 'width'); near(v.b[1] + (8 + ((x.h || x.w * 9 / 16) - x.w * 9 / 16) / 2) * k, v.s[1], 'top edge'); } }
    ok('A station\u2019s player of a set size fills the viewer, one that waits says to press play, and Terminal TV has neither', held.size + ' of ' + wv.length + ' station cameras');
    assert(picAsks.length > 3 && picAsks.every(x => x <= 40), 'pictures asked for ' + picAsks); assert.deepEqual(errors, []); console.log('  ' + n + ' checks passed');
  } finally { await browser.close(); globalThis.fetch = real; fs.rmSync(tmp, { recursive: true, force: true }); }
})().catch(e => { console.log('  FAIL  ' + String(e && e.message || e).slice(0, 700)); process.exit(1); });
