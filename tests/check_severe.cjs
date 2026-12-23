'use strict';
/* The severe portal, severe.js (v3.174.0).

     node tests/check_severe.cjs <site>      with nothing asked of the outside: the warnings are the 200-odd real messages of the evening of 22 December 2026
                                             (tests/data/severe-20261222.json.gz, as api.weather.gov gave them), replayed at a set time.

   Storms: that evening's long tornado-warned storms must keep one number through every warning, and two tornado warnings side by side must be two storms.
   The screen: the list, a storm's page and the timeline must say what was in force at the time shown. The radar: a made-up sweep is drawn by the graphics
   code and read back from the screen, pixel by pixel, against the gate each pixel lies in by plain spherical geometry. */
const fs = require('fs'), path = require('path'), zlib = require('zlib'), { launch } = require('./lib.cjs');
const BASE = process.argv[2] || 'http://127.0.0.1:8000', ALL = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'data', 'severe-20261222.json.gz')))).features;
const AT = Date.parse('2026-12-23T00:55:00Z'), HASH = '#severe&at=2026-12-23T00:55Z'; let bad = 0;
const ok = (n, x) => console.log('  ok    ' + n + (x ? ': ' + x : '')), fail = (n, x) => { bad++; console.log('  FAIL  ' + n + ': ' + x); }, is = (n, c, x) => c ? ok(n, x) : fail(n, x);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNgYGBgAAAABQABh6FO1AAAAABJRU5ErkJggg==', 'base64'), cors = { 'access-control-allow-origin': '*' };
async function open(b, hash, o) {
  o = o || {}; const ctx = await b.newContext({ viewport: { width: o.w || 1280, height: o.h || 860 }, timezoneId: 'America/Chicago', locale: 'en-US', serviceWorkers: 'block' }), p = await ctx.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(String(e.message || e).slice(0, 160)));
  await p.route('**/*', r => { const u = r.request().url(), j = x => r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(x) });
    if (/api\.weather\.gov\/alerts\/active/.test(u)) return j({ features: [] });
    if (/api\.weather\.gov\/alerts\?/.test(u)) { const q = new URL(u).searchParams, a = Date.parse(q.get('start') || 0) || 0, z = Date.parse(q.get('end') || '') || Infinity; return j({ features: ALL.filter(f => { const t = Date.parse(f.properties.sent); return t >= a && t <= z; }) }); }
    if (/lsr\.geojson/.test(u)) return j({ features: [['TORNADO', 35.24, -97.38, '2026-12-23T00:47:00Z', null], ['HAIL', 35.1, -97.75, '2026-12-23T00:20:00Z', 1.75], ['NON-TSTM WND GST', 41, -90, '2026-12-23T00:30:00Z', 50]].map(x => ({ properties: { typetext: x[0], lat: x[1], lon: x[2], valid: x[3], magnitude: x[4], city: '2 N Test', st: 'OK', unit: x[0] === 'HAIL' ? 'INCH' : 'MPH', source: 'Trained Spotter' } })) });
    if (/sbw\.geojson|spc_mcd|wpc_mpd|spc_watch/.test(u)) return j({ features: [] });
    if (/cache\/tile\.py/.test(u)) return r.fulfill({ status: 200, contentType: 'image/png', headers: cors, body: PNG });
    if (/nexrad_storm_attrs/.test(u)) return r.fulfill({ status: 200, contentType: 'text/plain', headers: cors, body: 'VALID,STORM_ID,NEXRAD,AZIMUTH,RANGE,TVS,MESO,POSH,POH,MAX_SIZE,VIL,MAX_DBZ,MAZ_DBZ_H,TOP,DRCT,SKNT,LAT,LON\n202612230031,A1,TLX,1,1,NONE,8,50,90,1.75,40,60,10,31,230,40,35.17,-97.55\n202612230046,A1,TLX,1,1,TVS,12,50,90,1.25,40,60,10,29,230,40,35.25,-97.37\n' });
    if (/unidata-nexrad-level2/.test(u)) return r.fulfill({ status: 200, contentType: 'application/xml', headers: cors, body: '<ListBucketResult></ListBucketResult>' });
    if (u.startsWith(BASE + '/p/') || u.startsWith(BASE + '/api/')) return r.fulfill({ status: 404, body: '' });
    return u.startsWith(BASE) || /^(data|blob):/.test(u) ? r.continue() : r.abort(); });
  if (o.init) await p.addInitScript(o.init); await p.goto(BASE + '/' + hash, { waitUntil: 'domcontentloaded' }); p.end = () => ctx.close(); return p;
}
const up = p => p.waitForFunction(() => typeof SEVERE !== 'undefined' && SEVERE.on() && SEVERE._map.a && SEVERE._map.a._ok && SEVERE._D.ready && SEVERE._D.places, null, { timeout: 90000 }).then(() => true, e => { fail('The portal opens', String(e.message).split('\n')[0] + ' ' + p.errs.join(' | ')); return false; });
(async () => {
  const b = await launch(false);
  try {
    let p = await open(b, HASH); if (!await up(p)) return; ok('The portal opens on its own map, with nothing from outside'); await p.waitForTimeout(1200);
    /* storms */
    const s = await p.evaluate(AT => { const T = SEVERE._t, L = T.storms(), of = k => { const x = L.filter(s => s.keys.indexOf(k) >= 0)[0]; return x ? x.num : 0; }, off = []; let n = 0;
      for (let t = AT - 6 * 36e5; t <= AT; t += 5 * 6e4) T.at(t).forEach(i => { if (!i.s) return; n++; const r = i.w.rings[0]; let c = false; for (let a = 0, z = r.length - 1; a < r.length; z = a++) if ((r[a][1] > i.p[1]) !== (r[z][1] > i.p[1]) && i.p[0] < (r[z][0] - r[a][0]) * (i.p[1] - r[a][1]) / (r[z][1] - r[a][1]) + r[a][0]) c = !c; if (!c) off.push(i.w.key); });
      return { norman: ['0114', '0116', '0120', '0123'].map(x => of('koun-tow-' + x)), purcell: ['0115', '0118', '0122'].map(x => of('koun-tow-' + x)), buna: ['0038', '0039'].map(x => of('klch-tow-' + x)), n: L.length, spots: n, off: off.length, nums: L.every((x, i) => x.num === i + 1) }; }, AT);
    const one = a => a[0] > 0 && a.every(x => x === a[0]);
    is('A storm keeps its number through every warning', one(s.norman) && one(s.purcell) && one(s.buna), 'four, three and two tornado warnings in a row: storms ' + [s.norman, s.purcell, s.buna].map(x => x.join('/')).join(', '));
    is('Two tornado warnings side by side are two storms', s.norman[0] !== s.purcell[0] && s.norman[0] !== s.buna[0], 'Norman and Purcell, 6:41 PM');
    is('A storm\'s spot lies in its own warning', s.off / s.spots < 0.15, (s.spots - s.off) + ' of ' + s.spots + ' looks over six hours');
    /* arrival: a point 20 miles ahead of a storm at 40 mph is half an hour off; 3 miles to the side of the track is 3 miles off it */
    const a = await p.evaluate(() => { const T = SEVERE._t, it = { p: [-97, 35], to: 60, mph: 40, n: { p: [-97, 35], line: [[-97, 35]] } }, q = T.step(it.p, 60, 20), r = T.reach(it, q[0], q[1]), q2 = T.step(q, 150, 3), r2 = T.reach(it, q2[0], q2[1]), c = [T.step(it.p, 150, 25), it.p, T.step(it.p, 330, 25)], ln = { p: it.p, to: 60, mph: 40, n: { p: it.p, line: c } }, r3 = T.reach(ln, ...T.step(q, 150, 18)); return [r.min, r.off, r2.off, r2.side, r3.min, r3.off]; });
    is('Arrival times', Math.abs(a[0] - 30) < 0.3 && a[1] < 0.1 && Math.abs(a[2] - 3) < 0.1 && a[3] === 'NNW' && Math.abs(a[4] - 30) < 0.6 && a[5] === 0, a.map(x => typeof x === 'number' ? x.toFixed(2) : x).join(', '));
    /* the weather wire has a warning first; the feed's copy then takes its place and says the same */
    const sw = await p.evaluate(() => { const T = SEVERE._t, B = T.book(), t = Date.parse('2026-12-23T00:50:00Z'), rec = (id, wire) => ({ key: 'kxxx-tow-0001', id, wire, ev: 'Tornado Warning', rings: [[[-97, 35], [-96, 35], [-96, 36], [-97, 35]]], b: [-97, 35, -96, 36], sent: t, issued: t, end: t + 18e5, act: 'NEW', tor: 'RADAR INDICATED', tdt: '', tags: [], area: 'X', desc: '', instr: '', mot: null }); const say = () => { T.link(B); return T.items(B, t + 6e4).map(i => i.w.ph + ' ' + T.threat(i.w).head).join(); }; T.put(B, rec('wire:1', true)); const one = say(); T.put(B, rec('urn:1', false)); return [one, say(), B.by['kxxx-tow-0001'].ms.length]; });
    is('The feed\'s copy of a warning replaces the wire\'s and reads the same', sw[0] === 'to Tornado, radar indicated' && sw[1] === sw[0] && sw[2] === 1, sw.join(' / '));
    /* the list */
    const l = await p.evaluate(() => ({ heads: [...document.querySelectorAll('.sp-in .sp-h')].map(h => h.textContent), rows: document.querySelectorAll('.sp-in .sp-row').length, tor: SEVERE._t.view().filter(i => i.w.ph === 'to').length, items: SEVERE._t.view().length, first: document.querySelector('.sp-row b').textContent, hash: location.hash, count: document.querySelector('.sp-counts').innerText.replace(/\s+/g, ' ') }));
    is('The list has every storm in force, tornado warnings first', l.rows === l.items && l.tor >= 4 && l.heads[0] === 'Tornado warnings' + l.tor, l.count + ' at 6:55 PM');
    is('A replay keeps its address', l.hash === HASH, l.hash);
    /* one storm */
    await p.evaluate(() => SEVERE._t.go('koun-tow-0123')); await p.waitForTimeout(1800);
    const g = await p.evaluate(() => { const t = document.querySelector('.sp-in').innerText; return { h: location.hash, head: document.querySelector('.sp-hero h2').textContent, eta: [...document.querySelectorAll('.sp-eta b')].map(x => x.textContent), t: t.replace(/\s+/g, ' '), chips: document.querySelectorAll('.sp-chips [data-sp-go]').length, z: SEVERE._map.a.getZoom(), c: SEVERE._map.a.getCenter().toArray(), draw: SEVERE._map.a.queryRenderedFeatures({ layers: ['storm'] }).length }; });
    is('A storm\'s page: threat, towns ahead with times, its history', g.h === '#storm=koun-tow-0123&at=2026-12-23T00:55Z' && /Tornado/.test(g.head) && g.eta.includes('Bethel Acres') && /until 7:30 PM CST/.test(g.t) && /\d+ warnings in \d h/.test(g.t) && /Tornado 2 N Test/.test(g.t), g.head + '; ' + g.eta.join(', '));
    is('The map goes to it', g.z > 7 && Math.abs(g.c[0] + 97.1) < 0.5 && Math.abs(g.c[1] - 35.3) < 0.5 && g.draw > 0 && g.chips === l.items, 'zoom ' + g.z.toFixed(1));
    await p.waitForFunction(() => /Rotation/.test((document.querySelector('.sp-chart') || {}).textContent || ''), null, { timeout: 15000 }).then(() => ok('Its strength over the past hour is charted'), () => fail('Its strength over the past hour is charted', 'no chart'));
    /* the timeline */
    const tl = await p.evaluate(async AT => { const w = ms => new Promise(r => setTimeout(r, ms)), T = SEVERE._t; T.all(); T.seek(AT - 80 * 6e4); await w(700); const back = { n: T.view().length, rows: document.querySelectorAll('.sp-in .sp-row').length, late: T.view().filter(i => i.act.some(x => x.sent > AT - 80 * 6e4)).length, when: document.querySelector('.sp-when').innerText }; T.seek(AT); await w(500); return [back, T.view().length]; }, AT);
    is('The timeline takes the list and the map back', tl[0].rows === tl[0].n && tl[0].late === 0 && /5:35 PM/.test(tl[0].when) && tl[0].n !== tl[1], tl[0].n + ' storms at 5:35 PM, ' + tl[1] + ' at 6:55 PM');
    /* the radar drawing: rings and spokes of known values, read back from the screen */
    const d = await p.evaluate(async () => { const m = SEVERE._map.a, D2R = Math.PI / 180, lat = 35.333, lon = -97.278, nr = 720, ng = 1200, rads = []; for (let j = 0; j < nr; j++) { const v = new Uint8Array(ng); for (let g = 0; g < ng; g++) { const x = (Math.floor(g / 40) * 7 + Math.floor(j / 20) * 5) % 11; v[g] = x ? 86 + x * 12 : 0; } rads.push({ az: j * 0.5 + 0.25, w: 0.5, v }); }
      const M = { r0: 2125, dr: 250, sc: 2, of: 66, n: ng, rads }, f = { lat, lon, t: Date.now(), mom: { REF: M, VEL: null } }; m.getStyle().layers.forEach(l => { if (l.id !== 'polar' && l.id !== 'bg') m.setLayoutProperty(l.id, 'visibility', 'none'); }); m.setPaintProperty('bg', 'background-color', '#000000'); m.jumpTo({ center: [-96.4, 35.9], zoom: 7.6 }); m._disc.f = f; m._disc.mom = 'REF'; m._disc.alpha = 1; await new Promise(r => { m.once('idle', r); m.triggerRepaint(); });
      m._disc.f = f; m._disc.alpha = 1; const px = await new Promise(r => { m.once('render', () => { const c = document.createElement('canvas'), k = m.getCanvas(); c.width = k.width; c.height = k.height; const x = c.getContext('2d'); x.drawImage(k, 0, 0); r(x.getImageData(0, 0, c.width, c.height)); }); m.triggerRepaint(); }), P = HRMAP._pro.pal.L2REF; let good = 0, bad = 0, echo = 0, k = 0;
      for (let y = 6; y < px.height - 6; y += 9) for (let x = 6; x < px.width - 6; x += 9) { const ll = m.unproject([x + 0.5, y + 0.5]), a = lat * D2R, b = ll.lat * D2R, dl = (ll.lng - lon) * D2R, c = Math.acos(Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * Math.cos(dl)), az = (Math.atan2(Math.sin(dl) * Math.cos(b), Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(dl)) / D2R + 360) % 360, ke = 6371 * 4 / 3, s = c * 6371 / ke, km = ke * Math.sin(s) / Math.cos(s + 0.5 * D2R);
        const fg = (km * 1000 - 2000) / 250, g = Math.floor(fg), j = Math.floor(az * 2); if (g < 0 || g >= ng) continue; if (Math.abs(fg / 40 - Math.round(fg / 40)) < 0.03 || Math.abs(az / 10 - Math.round(az / 10)) < 0.02) continue; k++;   // not within a gate of an edge between two values
        const raw = (() => { const q = (Math.floor(g / 40) * 7 + Math.floor(j / 20) * 5) % 11; return q ? 86 + q * 12 : 0; })(), v = (raw - 66) / 2, want = raw ? P.f(v).map(Math.round) : [0, 0, 0], o = (y * px.width + x) * 4; if (raw) echo++; Math.max(...want.map((c2, i) => Math.abs(c2 - px.data[o + i]))) <= 4 ? good++ : bad++; }
      return { k, echo, good, bad, read: SEVERE._t.gateAt(f, 'REF', [-96.4, 35.9]) }; });
    is('Radar gates are drawn where they are', d.k > 2000 && d.echo > 1000 && d.bad / d.k < 0.004, d.good + ' of ' + d.k + ' pixels, out to 120 miles from the radar');
    /* both mosaics' colours come back as the same dBZ, in this app's colours */
    const mo = await p.evaluate(() => { const P = HRMAP._pro.pal.L2REF, one = (s, c) => { const u = new Uint32Array([(255 << 24 | c[2] << 16 | c[1] << 8 | c[0]) >>> 0]); SEVERE._t.recolour(s, u); return [u[0] & 255, u[0] >> 8 & 255, u[0] >> 16 & 255]; }; return [one('iem', [255, 0, 0]), one('og', [255, 0, 0]), P.f(50).map(Math.round), P.f(55).map(Math.round)]; }).catch(e => String(e));
    is('Both national mosaics are drawn in one scale', Array.isArray(mo) && mo[0][0] > 150 && mo[0][2] < 60 && mo[1][0] > 150 && mo[1][2] < 60, JSON.stringify(mo));
    if (p.errs.length) fail('No script errors', p.errs.join(' | ')); else ok('No script errors');
    /* leaving */
    await p.keyboard.press('Escape'); await p.waitForTimeout(900); const e = await p.evaluate(() => [SEVERE.on(), location.hash, document.querySelectorAll('.maplibregl-canvas').length, document.documentElement.className.includes('sp-open')]); is('Escape leaves for the US map, and nothing is left running', !e[0] && e[1] === '#us' && e[2] === 0 && !e[3], JSON.stringify(e)); await p.end();
    /* a link to one storm, on a phone */
    p = await open(b, '#storm=koun-tow-0123&at=2026-12-23T00:55Z', { w: 390, h: 844 }); if (await up(p)) { await p.waitForFunction(() => SEVERE._S.sel && document.querySelector('.sp-hero'), null, { timeout: 20000 }).catch(() => {}); await p.waitForTimeout(800);
      const f = await p.evaluate(() => { const B = s => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]; }, out = [...document.querySelectorAll('.sp-top > *, .sp-tbar > *, .sp-hero, .sp-tabs button')].filter(x => x.offsetParent && (x.getBoundingClientRect().right > innerWidth + 1 || x.getBoundingClientRect().left < -1)).map(x => x.className); return { sel: !!SEVERE._S.sel, stage: B('.sp-stage'), side: B('.sp-side'), out, wide: document.documentElement.scrollWidth, h: (document.querySelector('.sp-hero h2') || {}).textContent }; });
      is('A link opens the storm, map over list, on a phone', f.sel && f.stage[3] - f.stage[1] > 220 && f.side[1] >= f.stage[3] && f.side[3] - f.side[1] > 250 && !f.out.length && f.wide <= 390, JSON.stringify(f)); } if (p.errs.length) fail('No script errors on a phone', p.errs.join(' | ')); await p.end();
    /* no WebGL: the plain map and list */
    p = await open(b, '#severe', { init: () => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t) { return /webgl/.test(t) ? null : g.apply(this, arguments); }; } });
    const n = await p.waitForFunction(() => typeof SEVERE !== 'undefined' && !SEVERE.on() && /Severe weather, live/.test((document.getElementById('usnEvents') || {}).textContent || ''), null, { timeout: 60000 }).then(() => true, () => false); is('Without WebGL the plain map and list open instead', n, n ? 'Severe live as before' : 'neither came up'); await p.end();
  } finally { await b.close(); }
  console.log(bad ? 'FAIL' : 'passed'); if (bad) process.exitCode = 1;
})().catch(e => { console.error(e); process.exit(1); });
