'use strict';
/* What the app opens on, the folded duplicates and the page's own error reporter (v3.192.0). No network: only the build's own files answer.
   - "Open on" a place: an opening with nothing after the address goes to that place; the start page reached from inside stays the start page.
   - The Radar page has one radar map. The street map with road cameras is folded, and the map library is not asked for until it is opened.
   - The stations are listed once; their trends and logs are in a fold that stays as it was left.
   - An error in the page is kept with its file and line, without the place's coordinates; a network failure is not an error.   node tests/check_open.cjs <base url> */
const assert = require('node:assert/strict'), { launch } = require('./lib.cjs');
let n = 0; const ok = (name, note) => { n++; console.log('  PASS  ' + name + (note ? '  ' + note : '')); };
(async () => {
  const base = process.argv[2], browser = await launch(false);
  const open = async (hash, keep) => {
    const c = await browser.newContext({ viewport: { width: 1180, height: 820 }, serviceWorkers: 'block' }), p = await c.newPage(), asked = []; p.errors = []; p.asked = asked; p.on('pageerror', e => p.errors.push(e.message));
    await p.route('**/*', r => { const u = new URL(r.request().url()); asked.push(u.pathname); return u.origin === new URL(base).origin && !/^\/(p|api)\//.test(u.pathname) ? r.continue() : r.abort(); });
    if (keep) await c.addInitScript(k => { try { Object.keys(k).forEach(x => localStorage.getItem(x) == null && localStorage.setItem(x, k[x])); } catch (e) { /* about:blank */ } }, keep);
    await p.goto(base + '/' + (hash || ''), { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => typeof LAND !== 'undefined' && typeof OPENON !== 'undefined'); return p;
  };
  try {
    const at = p => p.evaluate(() => ({ hash: decodeURIComponent(location.hash), start: document.documentElement.classList.contains('landing') }));
    let p = await open('', null); assert.deepEqual(await at(p), { hash: '', start: true }); await p.context().close();
    p = await open('', { nws_favorites: JSON.stringify(['Oconomowoc, WI', 'Boston, MA']), nws_last: 'Oconomowoc, WI' }); assert.equal((await at(p)).start, true);
    await p.reload({ waitUntil: 'domcontentloaded' }); assert.equal((await at(p)).start, true, 'a reload of the start page is not an opening'); await p.context().close();
    p = await open('', { nwst_open: 'Oconomowoc, WI' }); assert.deepEqual(await at(p), { hash: '#loc=Oconomowoc, WI', start: false }); 
    await p.evaluate(() => { OPENON.render(); const s = document.getElementById('openOn'); s.value = ''; s.dispatchEvent(new Event('change')); }); assert.equal(await p.evaluate(() => localStorage.getItem('nwst_open')), null); await p.context().close();
    p = await open('#loc=Boston%2C%20MA', { nwst_open: 'Oconomowoc, WI' }); assert.equal((await at(p)).hash, '#loc=Boston, MA', 'an address that names a place wins'); await p.context().close();
    ok('The app opens on the place chosen', 'and on the start page otherwise');

    /* v3.240.0: the start page's row stopped at six saved places, and nothing on the page led to the others */
    const many = ['Houston, TX', 'Hampton Beach, NH', 'Bay Lake, FL', 'Menominee, MI', 'Oconomowoc, WI', 'El Paso, TX', 'Boston, MA', 'Fort Hunter Liggett, CA', 'Fairbanks, AK', 'Milwaukee, WI', 'Phoenix, AZ', 'Buffalo, NY'];
    p = await open('', { nws_favorites: JSON.stringify(many), nws_fav_sort: 'state', nws_last: 'Fort Hunter Liggett, CA' });
    const row = () => p.evaluate(() => ({ seen: [...document.querySelectorAll('#ldPlaces .ld-place')].filter(b => !b.hidden).map(b => b.dataset.q), all: (document.querySelector('#ldPlaces [data-act=all]') || {}).textContent, h: document.getElementById('ldPlaces').offsetHeight }));
    let w = await row(); assert.equal(w.all, 'All 12 places'); assert.equal(w.seen[0], 'Fairbanks, AK', 'in the order chosen'); assert.ok(w.seen.length >= 4 && w.seen.length < 12 && w.h < 60, 'one line: ' + JSON.stringify(w));
    await p.click('#ldPlaces [data-act=all]'); w = await row(); assert.deepEqual(w.seen.slice().sort(), many.slice().sort(), 'every saved place'); assert.equal(w.all, 'Show fewer');
    await p.click('#ldPlaces [data-act=edit]'); assert.equal(await p.locator('#placesList .places-row').count(), 12); await p.click('#placesList [data-rm="Buffalo, NY"]'); assert.equal((await row()).seen.length, 11, 'the row follows an edit');
    await p.click('#placesList [data-load="Boston, MA"]'); assert.equal(await p.evaluate(() => document.getElementById('locationInput').value), 'Boston, MA'); assert.doesNotMatch(await p.evaluate(() => document.querySelector('.ld-search').textContent), /Always open on/); await p.context().close();
    p = await open('', { nws_favorites: JSON.stringify(Array.from({ length: 30 }, (_, i) => 'Place ' + i + ', WI')) }); p.on('dialog', d => d.accept());
    assert.deepEqual(await p.evaluate(() => { document.getElementById('locationInput').value = 'Boston, MA'; toggleFavorite(); const f = getFavorites(); return [f.length, f[29]]; }), [30, 'Place 29, WI'], 'a 31st place takes none away'); await p.context().close();
    ok('Every saved place can be reached from the start page', 'in the order chosen; none is dropped at the limit');

    p = await open('', null);
    const r = await p.evaluate(async () => {
      const wait = ms => new Promise(q => setTimeout(q, ms)), o = {}; document.documentElement.classList.remove('landing'); document.getElementById('resultsEl').classList.remove('hidden'); currentLat = 43.1117; currentLon = -88.4993; locTimezone = 'America/Chicago';
      let lib = 0; const was = loadVendor; window.loadVendor = loadVendor = n => { if (n === 'leaflet') lib++; return new Promise(() => {}); };
      switchSection('radar'); await wait(400); o.before = lib; o.shut = !document.getElementById('radar2').open; document.querySelector('#radar2 > summary').click(); await wait(300); o.after = lib; o.maps = document.querySelectorAll('#section-radar h2').length; window.loadVendor = loadVendor = was;
      window.addEventListener('unhandledrejection', () => {}); setTimeout(() => { throw new Error('made-up fault at 43.1117'); }, 0); await wait(80); Promise.reject(new TypeError('Failed to fetch')); await wait(80); o.kept = NWSERR.local(); return o; });
    assert.deepEqual([r.before, r.shut, r.after, r.maps], [0, true, 1, 1], 'the street map and its library wait for a tap'); ok('One radar map on the Radar page', 'the street map loads when it is opened');
    assert.equal(r.kept.length, 1, JSON.stringify(r.kept)); assert.match(r.kept[0].m, /made-up fault at #$/); ok('The page keeps its own errors', 'coordinates blanked; a network failure is not one');
    assert.deepEqual(p.errors.filter(e => !/made-up fault|Failed to fetch/.test(e)), []); await p.context().close(); console.log('  ' + n + ' checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.log('  FAIL  ' + String(e && e.message || e).slice(0, 600)); process.exit(1); });
