'use strict';
/* Radar Pro's Level II reader (L2 in app.js), run in Node on the front of a real volume scan (KMKX, 15 December 2026, 20:02 UTC:
   its first 768 KB, which hold the radar's settings and the whole 0.5 degree beam), with the bytes served from that file the way
   S3 serves ranges. No network. The values it reads are checked against MetPy's for the same file (40 points: reflectivity, CC
   and ZDR from the surveillance cut, velocity from the Doppler cut, some of them below threshold). Added with Radar Pro in
   v3.144.0, when the reader was first checked against MetPy by hand.

     node tests/check_l2.cjs [site folder]   -> exit 0 when all pass, 1 otherwise */
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const FIX = path.join(__dirname, 'l2-KMKX20261215_200234-front.ar2v'), WANT = JSON.parse(fs.readFileSync(path.join(__dirname, 'l2-KMKX20261215_200234-expected.json'), 'utf8'));
const results = [];
const check = async (name, fn) => { try { const note = await fn(); results.push([true, name, note || '']); } catch (e) { results.push([false, name, String(e.message || e).split('\n')[0].slice(0, 300)]); } };
const must = (ok, why) => { if (!ok) throw new Error(why); };
const slice = (src, start) => { const i = src.indexOf(start); if (i < 0) throw new Error('app.js has no ' + start); const j = src.indexOf('\n})();', i); return src.slice(i, j + 6); };

(async () => {
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8'), buf = fs.readFileSync(FIX);
  const ctx = { console, Uint8Array, Uint16Array, Int16Array, DataView, ArrayBuffer, Math, Promise, Error, isFinite, NaN, Infinity, String, Object, Array, Date, served: 0 };
  ctx.netFetch = (url, o) => {   // S3, as the reader sees it: a range of the file, or the whole of it
    const m = /bytes=(\d+)-(\d+)/.exec((o && o.headers && o.headers.Range) || ''), a = m ? +m[1] : 0, b = m ? Math.min(+m[2], buf.length - 1) : buf.length - 1;
    ctx.served += b - a + 1; const part = buf.subarray(a, b + 1);
    return Promise.resolve({ ok: true, status: m ? 206 : 200, headers: { get: (h) => h === 'Content-Range' ? 'bytes ' + a + '-' + b + '/' + buf.length : null }, arrayBuffer: () => Promise.resolve(part.buffer.slice(part.byteOffset, part.byteOffset + part.length)) });
  };
  vm.createContext(ctx);
  await check('the reader is in app.js and runs', () => { vm.runInContext(slice(app, 'var BZ2 = (function () {') + '\n' + slice(app, 'var L2 = (function () {') + '\nthis.L2 = L2;', ctx); must(typeof ctx.L2.read === 'function', 'no L2.read'); });
  let vol;
  await check('the volume\'s settings: beam angles, scan pattern and the radar\'s place', async () => {
    vol = await ctx.L2.read('kmkx', { angle: 0, moments: null });
    must(String(vol.angles) === String(WANT.angles), 'angles ' + vol.angles.join(' ') + ', MetPy\'s VCP 35 has ' + WANT.angles.join(' '));
    must(vol.vcp === WANT.vcp, 'VCP ' + vol.vcp);
    must(Math.abs(vol.lat - 42.968) < 0.01 && Math.abs(vol.lon + 88.551) < 0.01, 'the radar is at ' + vol.lat + ', ' + vol.lon);
    return 'VCP ' + vol.vcp + ', ' + vol.angles.length + ' angles';
  });
  await check('the lowest beam: every measurement, every radial, from the right cut', () => {
    const M = vol.cut.mom; ['REF', 'VEL', 'ZDR', 'RHO'].forEach((m) => must(M[m] && M[m].rads.length === 720, m + ': ' + (M[m] ? M[m].rads.length : 'none') + ' radials'));
    must(M.REF.n === 1832 && M.VEL.n === 1192, 'gates: REF ' + M.REF.n + ', VEL ' + M.VEL.n);
    return '720 radials each; REF to ' + Math.round((M.REF.r0 + M.REF.n * M.REF.dr) / 1000) + ' km';
  });
  await check('its values agree with MetPy\'s', () => {
    const M = vol.cut.mom, bad = [];
    WANT.points.forEach((q) => { const v = ctx.L2.at(M[q[0]], q[1], q[2]); if (!((v === null && q[3] === null) || (v !== null && q[3] !== null && Math.abs(v - q[3]) < 0.01))) bad.push(q[0] + ' ' + q[1] + ' m ' + q[2] + '°: ' + v + ', MetPy ' + q[3]); });
    must(!bad.length, bad.length + ' differ: ' + bad.slice(0, 3).join('; '));
    return WANT.points.length + ' points';
  });
  await check('a frame that needs one beam reads only the front of the file', async () => {
    for (const k in ctx.L2._mem) delete ctx.L2._mem[k]; ctx.served = 0;
    const v = await ctx.L2.read('kmkx-again', { angle: 0, moments: ['REF'] });
    must(v.cut && v.cut.mom.REF && v.cut.mom.REF.rads.length === 720, 'the beam is not whole');
    must(ctx.served < buf.length * 0.8, 'read ' + ctx.served + ' bytes of the ' + buf.length + ' in the fixture');
    return Math.round(ctx.served / 1024) + ' KB read';
  });
  /* v3.147.0: the cross-section reads every beam angle: each its own first cut, the lowest the same as a one-beam read */
  await check('every beam angle, for the cross-section', async () => {
    for (const k in ctx.L2._mem) delete ctx.L2._mem[k];
    const v = await ctx.L2.read('kmkx-all', { all: true, moments: ['REF'] });
    must(v.cuts.length >= 2, v.cuts.length + ' angles in the fixture\'s front');
    v.cuts.forEach((c, i) => { must(c.mom.REF && c.mom.REF.rads.length >= 360, 'angle ' + i + ': ' + (c.mom.REF ? c.mom.REF.rads.length : 'no') + ' radials'); if (i) must(c.el > v.cuts[i - 1].el, 'angles out of order'); });
    const one = vol.cut.mom.REF, all = v.cuts[0].mom.REF, bad = [];
    WANT.points.filter((q) => q[0] === 'REF').forEach((q) => { const a1 = ctx.L2.at(one, q[1], q[2]), a2 = ctx.L2.at(all, q[1], q[2]); if (a1 !== a2) bad.push(q[1] + ' m ' + q[2]); });
    must(!bad.length, 'the lowest beam differs at ' + bad.slice(0, 3).join('; '));
    return v.cuts.length + ' angles: ' + v.cuts.map((c) => c.el.toFixed(1)).join(', ');
  });
  /* v3.159.0: a dish still settling into the volume's first cut. KMLB's volume of 00:13 UTC on 15 December 2026 opened at 0.69
     then 0.70 degrees on its way to 0.5. The reader gave each radial to the listed angle nearest the one the dish reported,
     took the second radial for the 0.9 degree beam and stopped with one radial of the lowest beam, so Radar Pro drew nothing
     from that radar. Here the fixture's first radials are made to report those angles: the beam must still be whole,
     because the radar's own cut list says which beam a radial belongs to. */
  await check('a dish still settling into the first cut does not end the lowest beam', async () => {
    for (const k in ctx.L2._mem) delete ctx.L2._mem[k];
    const real = ctx.BZ2.decode, said = [0.69, 0.70, 0.72, 0.71, 0.66, 0.59]; let n = 0, v;
    ctx.BZ2.decode = (r) => { const b = real(r), dv = new DataView(b.buffer, b.byteOffset, b.byteLength); let pos = 0;
      while (pos + 28 <= b.length) { if (b[pos + 15] !== 31) { pos += 2432; continue; } if (n < said.length) dv.setFloat32(pos + 28 + 24, said[n++]); pos += 12 + dv.getUint16(pos + 12) * 2; }
      return b; };
    try { v = await ctx.L2.read('kmkx-settling', { angle: 0, moments: ['REF', 'VEL'] }); } finally { ctx.BZ2.decode = real; }
    must(n === said.length, 'the test did not reach the radials');
    const M = (v.cut && v.cut.mom) || {};
    must(M.REF && M.REF.rads.length === 720, 'reflectivity: ' + (M.REF ? M.REF.rads.length : 'no') + ' radials of 720');
    must(M.VEL && M.VEL.rads.length === 720, 'velocity: ' + (M.VEL ? M.VEL.rads.length : 'no') + ' radials of 720');
    return 'first radials at 0.69 and 0.70 degrees: 720 radials of each';
  });
  /* v3.160.0, Storm view: one piece of the live feed read by itself (L2.rec). The fixture is cut into the pieces the live feed
     holds: the volume header with the first record, then a record each. A piece must say which cut its radials belong to and
     where in the cut they fall, and its values must be the ones read() finds in the whole file. */
  await check('one piece of the live feed, read by itself (Storm view)', () => {
    const top = new DataView(buf.buffer, buf.byteOffset, buf.length), pieces = []; let off = 24;
    while (off + 4 <= buf.length) { const n = Math.abs(top.getInt32(off)); if (!n || off + 4 + n > buf.length) break; pieces.push(new Uint8Array(buf.subarray(pieces.length ? off : 0, off + 4 + n))); off += 4 + n; }
    must(pieces.length >= 9, 'only ' + pieces.length + ' whole records in the fixture');
    const p1 = ctx.L2.rec(pieces[0], ['REF', 'VEL']), p2 = ctx.L2.rec(pieces[1], ['REF', 'VEL']), p8 = ctx.L2.rec(pieces[7], ['REF', 'VEL']);
    must(String(p1.angles) === String(WANT.angles), 'the first piece gives the angles ' + p1.angles);
    must(p1.cuts && p1.cuts.length > p1.angles.length && p1.cuts[0] === 0.5 && p1.cuts[1] === 0.5 && p1.cuts[2] === 0.9, 'the cut list starts ' + (p1.cuts || []).slice(0, 4).join(' '));
    const a = p2.rads[0], d = p8.rads[0];
    must(p2.rads.length === 120 && a.e === 1 && a.st === 3 && a.w === 0.5, 'piece 2: ' + p2.rads.length + ' radials, cut ' + (a && a.e) + ', status ' + (a && a.st));
    must(a.m.REF && a.m.REF.n === 1832 && a.m.ZDR === null && !('VEL' in a.m), 'piece 2 should hold the surveillance cut: reflectivity read, ZDR named and not read, no velocity');
    must(Math.abs(p2.lat - 42.968) < 0.01 && p2.vcp === WANT.vcp, 'piece 2 places the radar at ' + p2.lat + ', VCP ' + p2.vcp);
    must(d && d.e === 2 && d.st === 0 && d.m.VEL && d.m.VEL.n === 1192, 'piece 8 should start the Doppler cut: cut ' + (d && d.e) + ', status ' + (d && d.st));
    const whole = vol.cut.mom.REF, same = whole.rads.filter((r) => r.az === a.az)[0];
    must(same && same.v.length === a.m.REF.v.length && Array.prototype.every.call(same.v, (x, i) => x === a.m.REF.v[i]), 'a radial read from its piece differs from the same radial read from the whole file');
    return pieces.length + ' pieces; cut 1 then cut 2, 120 radials a piece';
  });
  results.forEach((r) => console.log((r[0] ? '  ok    ' : '  FAIL  ') + r[1] + (r[2] ? '  (' + r[2] + ')' : '')));
  const bad = results.filter((r) => !r[0]).length;
  console.log(bad ? 'l2: ' + bad + ' of ' + results.length + ' failed' : 'l2: all ' + results.length + ' pass');
  process.exit(bad ? 1 : 0);
})();
