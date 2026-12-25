'use strict';
/* The Live cams by state page (v3.201.0). No network: the Worker's own /api/livecams code answers, with every listed stream played as live.
   - The loaded place's state opens at the top with its cameras nearest first and the distance on each card; in Buffalo, Buffalo's come first.
   - Going to another place opens that state and closes the one that had opened itself; a state the reader opened stays as it was left.
   - A state with a camera within 100 miles is nearest first too; one farther off stays by town, A to Z, with no distances.
     node tests/check_livecams_page.cjs <base url> [site folder] */
const assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path'), { launch } = require('./lib.cjs');
let n = 0; const ok = (name, note) => { n++; console.log('  PASS  ' + name + (note ? '  ' + note : '')); };
(async () => {
  const base = process.argv[2], site = process.argv[3] || path.join(__dirname, '..'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nwst-lcp-')), mod = path.join(tmp, 'w.mjs');
  fs.writeFileSync(mod, fs.readFileSync(path.join(site, '_worker.js'), 'utf8') + '\nexport { LIVECAMS };\n');
  const W = await import('file://' + mod), real = globalThis.fetch;
  globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
  globalThis.fetch = async (u) => { const ids = new URL(String(u)).searchParams.get('id'); if (!ids) return new Response('', { status: 404 });
    return new Response(JSON.stringify({ items: W.LIVECAMS.filter(c => ids.split(',').includes(c.vid)).map(c => ({ id: c.vid, snippet: { title: (c.match ? c.match.split('|')[0] : c.town) + ' ' + c.tag, liveBroadcastContent: 'live' } })) })); };
  const browser = await launch(false);
  try {
    const c = await browser.newContext({ viewport: { width: 1180, height: 820 }, serviceWorkers: 'block' }), p = await c.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message));
    await p.route('**/*', async r => { const u = new URL(r.request().url());
      if (u.pathname === '/api/livecams') { const a = await W.default.fetch(new Request('https://nws.test' + u.pathname + u.search, { headers: { 'Sec-Fetch-Site': 'same-origin' } }), { YOUTUBE_API_KEY: 'test-key-1' }, { waitUntil: q => q }); return r.fulfill({ status: a.status, contentType: 'application/json', body: await a.text() }); }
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
    for (const w of [390, 360]) { await p.setViewportSize({ width: w, height: 844 }); await p.waitForTimeout(150); assert(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, w + ' px scrolls sideways'); } ok('It fits a phone', '390 and 360 px');
    assert.deepEqual(errors, []); console.log('  ' + n + ' checks passed');
  } finally { await browser.close(); globalThis.fetch = real; fs.rmSync(tmp, { recursive: true, force: true }); }
})().catch(e => { console.log('  FAIL  ' + String(e && e.message || e).slice(0, 700)); process.exit(1); });
