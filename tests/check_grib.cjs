'use strict';
/* The reader of the models' own files (grib-worker.js, v3.205.0) against ECMWF's library, ecCodes, on three real fields of 25 December 2026, each a
   packing and grid of its own: the HRRR's snowfall (complex packing with spatial differences, Lambert), the GFS's rain (the same packing, latitude-longitude)
   and ECMWF's 850 mb temperature (the CCSDS code). Every 5,000th value, the field's least, greatest and mean, and the nearest value at 60 to 100
   places. Then how a field is found in a run's list, and what a lattice gets outside the grid. No network.
     node tests/check_grib.cjs [site folder] */
const assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const G = require(path.join(process.argv[2] || path.join(__dirname, '..'), 'grib-worker.js')), D = path.join(__dirname, 'data'), X = JSON.parse(fs.readFileSync(path.join(D, 'grib-expected.json')));
let n = 0; const step = (t, f) => { const x = f(); n++; console.log('  ok    ' + t + (x ? '  (' + x + ')' : '')); }, close = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol, `${m}: ${a}, not ${b}`), F = {};
for (const [k, e] of Object.entries(X)) step(`${k}: every value as ecCodes reads it`, () => {
  const t0 = Date.now(), f = F[k] = G.decode(new Uint8Array(fs.readFileSync(path.join(D, e.file)))), tol = Math.max(1e-7, (e.max - e.min) * 1e-6), v = f.v; assert.equal(v.length, e.count); assert.deepEqual([f.tpl, f.g.t], [e.packing, e.grid]);
  let lo = Infinity, hi = -Infinity, s = 0; for (const x of v) { if (x < lo) lo = x; if (x > hi) hi = x; s += x; } close(lo, e.min, tol, 'least'); close(hi, e.max, tol, 'greatest'); close(s / v.length, e.mean, tol * 10, 'mean'); e.every5000.forEach((x, i) => close(v[i * 5000], x, tol, 'value ' + i * 5000));
  const near = G.sample(f, { pts: e.nearest, near: true }), bad = e.nearest.filter((p, i) => Math.abs(near[i] - p[2]) > tol).length; assert.ok(bad <= 1, bad + ' places read another square');   // a place on the line between two squares may go to either
  return `packing 5.${f.tpl}, ${f.g.nx} by ${f.g.ny}, ${Date.now() - t0} ms`; });
step('a lattice comes back from the north, blended or nearest, with nothing past the grid', () => {
  const g = { lon0: -130, lat0: 25, step: 1, nx: 60, ny: 26 }, a = G.sample(F.hrrr, { grid: g, near: true }), at = (lat, lon) => a[(g.lat0 + g.ny - 1 - lat) * g.nx + (lon - g.lon0)]; assert.equal(a.length, 1560); assert.ok(Number.isNaN(at(49, -130)), 'west of the HRRR'); assert.ok(!Number.isNaN(at(40, -100)));
  const [p] = G.sample(F.hrrr, { pts: [[40, -100]], near: true }); assert.equal(at(40, -100), p); const w = G.sample(F.ecmwf, { pts: [[45, -179.95], [45, 179.95], [45, 180.05], [89.9, 10], [-89.9, 10]] }); assert.ok([...w].every((x) => x > 180 && x < 330), 'across the date line and at the poles: ' + [...w]);
  const l = G.sample(F.ecmwf, { pts: [[43.11, -88.5], [43, -88.5], [43.25, -88.5]] }); assert.ok(l[0] >= Math.min(l[1], l[2]) && l[0] <= Math.max(l[1], l[2]), 'a blend lies between its corners'); });
step('a field is found by its own words, and nothing else is', () => {
  const N = '1:0:d=2026122518:REFC:entire atmosphere:6 hour fcst:\n2:417808:d=2026122518:RETOP:cloud top:6 hour fcst:\n3:417808:d=2026122518:VGRD:10 m above ground:6 hour fcst:\n4:900000:d=2026122518:APCP:surface:0-6 hour acc fcst:\n5:950000:d=2026122518:APCP:surface:5-6 hour acc fcst:\n';
  assert.deepEqual(G.rangeOf(N, 'REFC:entire atmosphere:6 hour fcst'), [0, 417807]); assert.deepEqual(G.rangeOf(N, 'RETOP:cloud top:6 hour fcst'), [417808, 899999], 'two fields in one message'); assert.equal(G.rangeOf(N, 'VGRD:10 m above ground:6 hour fcst'), null, 'the second of them is not read, so it is not offered'); assert.deepEqual(G.rangeOf(N, 'APCP:surface:5-6 hour acc fcst'), [950000, ''], 'the last one runs to the end'); assert.equal(G.rangeOf(N, 'APCP:surface:4-6 hour acc fcst'), null);
  const E = '{"param": "t", "levelist": "500", "_offset": 10, "_length": 5}\n{"param": "t", "levelist": "850", "_offset": 100, "_length": 50}\n{"param": "tp", "_offset": 200, "_length": 7}\n'; assert.deepEqual(G.rangeOf(E, { param: 't', levelist: 850 }), [100, 149]); assert.deepEqual(G.rangeOf(E, { param: 'tp' }), [200, 206]); assert.equal(G.rangeOf(E, { param: 'msl' }), null); });
step('what is not a field is refused', () => { assert.throws(() => G.decode(new Uint8Array(200)), /not a GRIB2/); const b = new Uint8Array(fs.readFileSync(path.join(D, X.ecmwf.file))); assert.throws(() => G.decode(b.slice(0, 90000)), /ends early|missing|undefined|NaN/); });
console.log('PASS the models\' own files read as ecCodes reads them: ' + n + ' checks');
