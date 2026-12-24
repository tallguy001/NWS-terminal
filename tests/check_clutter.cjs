'use strict';
/* What is not weather, taken off the radar (CLUT in app.js, v3.184.0), run in Node. No network.

   The fault it comes from: from Oconomowoc the Butler Ridge wind farm, 31 miles north of the Milwaukee radar, drew as a patch of 30 to
   50 dBZ on every radar screen, in clear air and inside light snow alike, and Terminal TV's cross-section went to it as "the strongest
   echo near Oconomowoc" (24 December 2026).

   What is checked:
   - geo/turbines.json holds the wind farms it must, and none where there are none;
   - a real scan read by the app's own reader (the Radar Pro fixture, KMKX 15 December 2026, a dry afternoon): the wind farm is gone, the
     strongest echo near Oconomowoc is no longer it, velocity over it is gone and velocity elsewhere is not touched, the answer has the
     shape it had (no CC unless asked for), and "raw" gives the radar as it sent it;
   - a sector of the scan it was found on (clutter-kmkx-snow.json.gz: KMKX, 24 December 2026, 13:05 UTC, light snow with the wind farm
     inside it): the wind farm is brought down to the snow around it and the snow is left alone;
   - a sector of a tornado-warned evening (clutter-ktlx-storm.json.gz: KTLX, 23 December 2026, 01:09 UTC): the storms are left alone;
   - made-up beams for what real ones do not hold: debris beside a strong storm, a tower in clear air, a shower over a wind farm, a
     radar with no CC, and what is remembered for the radar's second pass and for velocity;
   - a radar picture: a wind farm taken off it in clear air, brought down inside snow, and a storm beside it left.
   The two sectors were cut from NOAA's files (unidata-nexrad-level2) with the app's reader: reflectivity and CC as the radar packed them.

     node tests/check_clutter.cjs [site folder]   -> exit 0 when all pass, 1 otherwise */
const fs = require('fs'), path = require('path'), vm = require('vm'), zlib = require('zlib');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const results = [];
const check = async (name, fn) => { try { const note = await fn(); results.push([true, name, note || '']); } catch (e) { results.push([false, name, String(e.message || e).split('\n')[0].slice(0, 300)]); } };
const must = (ok, why) => { if (!ok) throw new Error(why); };
const slice = (src, start) => { const i = src.indexOf(start); if (i < 0) throw new Error('app.js has no ' + start); const j = src.indexOf('\n})();', i); return src.slice(i, j + 6); };
const D2R = Math.PI / 180, KM = 111.195;

(async () => {
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8'), buf = fs.readFileSync(path.join(__dirname, 'l2-KMKX20261215_200234-front.ar2v'));
  const turbines = fs.readFileSync(path.join(root, 'geo/turbines.json'), 'utf8');
  const ctx = { console, Uint8Array, Uint16Array, Uint32Array, Int16Array, Int32Array, Float32Array, Float64Array, Uint8ClampedArray, Map, DataView, ArrayBuffer, Math, Promise, Error, isFinite, NaN, Infinity, String, Object, Array, Date, setTimeout, clearTimeout, APP_VERSION: 'test', fetched: 0 };
  ctx.fetch = (url) => { ctx.fetched++; return /turbines\.json/.test(url) ? Promise.resolve({ ok: true, json: () => Promise.resolve(JSON.parse(turbines)) }) : Promise.reject(new Error('no network here')); };
  ctx.netFetch = (url, o) => { const m = /bytes=(\d+)-(\d+)/.exec((o && o.headers && o.headers.Range) || ''), a = m ? +m[1] : 0, b = m ? Math.min(+m[2], buf.length - 1) : buf.length - 1, part = buf.subarray(a, b + 1);
    return Promise.resolve({ ok: true, status: m ? 206 : 200, headers: { get: (h) => h === 'Content-Range' ? 'bytes ' + a + '-' + b + '/' + buf.length : null }, arrayBuffer: () => Promise.resolve(part.buffer.slice(part.byteOffset, part.byteOffset + part.length)) }); };
  vm.createContext(ctx);
  await check('the clutter rules and the reader are in app.js and run', () => {
    vm.runInContext(slice(app, 'var BZ2 = (function () {') + '\n' + slice(app, 'var CLUT = (function () {') + '\n' + slice(app, 'var L2 = (function () {') + '\nthis.L2 = L2; this.CLUT = CLUT;', ctx);
    must(typeof ctx.CLUT.sweep === 'function' && typeof ctx.CLUT.raster === 'function' && typeof ctx.L2.read === 'function', 'CLUT.sweep, CLUT.raster or L2.read is missing');
  });
  const CLUT = ctx.CLUT, L2 = ctx.L2;

  await check('the turbine map: the wind farms are in it, open water and cities are not', async () => {
    await CLUT.load(); must(CLUT.ready(), 'geo/turbines.json did not load');
    const j = JSON.parse(turbines); must(j.turbines > 70000 && j.squares > 30000 && j.step === 0.01, 'turbines ' + j.turbines + ', squares ' + j.squares + ', step ' + j.step);
    const want = [['Butler Ridge, WI', 43.411, -88.479], ['Forward, WI', 43.62, -88.52], ['Glacier Hills, WI', 43.58, -89.06], ['Roscoe, TX', 32.44, -100.57], ['Altamont Pass, CA', 37.73, -121.63], ['Block Island, RI', 41.12, -71.52], ['Fowler Ridge, IN', 40.6, -87.32]];
    want.forEach((w) => must(CLUT.near(w[1], w[2], 6).length >= 2, 'no turbines at ' + w[0]));
    [['Lake Michigan', 43.0, -87.2], ['Oconomowoc', 43.1117, -88.4993], ['Manhattan', 40.78, -73.97], ['Yellowstone', 44.6, -110.5]].forEach((w) => must(CLUT.near(w[1], w[2], 4).length === 0, 'turbines at ' + w[0]));
    return want.length + ' wind farms found; ' + j.turbines + ' turbines in ' + j.squares + ' squares';
  });

  /* gates within a box of the radar, as [dBZ, range km, azimuth] */
  const gates = (M, a0, a1, r0, r1) => { const out = []; M.rads.forEach((r) => { const d = (r.az - a0 + 360) % 360; if (d > (a1 - a0 + 360) % 360) return; for (let g = Math.max(0, Math.floor((r0 * 1000 - M.r0) / M.dr)); g <= Math.min(r.v.length - 1, Math.ceil((r1 * 1000 - M.r0) / M.dr)); g++) if (r.v[g] >= 2) out.push([(r.v[g] - M.of) / M.sc, (M.r0 + g * M.dr) / 1000, r.az]); }); return out; };
  const fresh = () => { for (const k in L2._mem) delete L2._mem[k]; CLUT._reset(); };
  let raw, tidy;
  await check('a real scan, read by the app: the Butler Ridge wind farm is gone', async () => {
    fresh(); raw = await L2.read('raw', { angle: 0, moments: ['REF'], raw: true }); fresh(); tidy = await L2.read('tidy', { angle: 0, moments: ['REF'] });
    const b = gates(raw.cut.mom.REF, 2, 9, 45, 55), a = gates(tidy.cut.mom.REF, 2, 9, 45, 55), hot = (l, z) => l.filter((q) => q[0] >= z).length;
    must(hot(b, 30) >= 20, 'the fixture has only ' + hot(b, 30) + ' gates of 30 dBZ at the wind farm: not the scan this check was written for');
    must(hot(a, 20) === 0, hot(a, 20) + ' gates of 20 dBZ or more are still drawn at the wind farm (' + hot(a, 30) + ' of 30)');
    return hot(b, 30) + ' gates of 30 dBZ or more at the wind farm as the radar sent it, ' + hot(a, 10) + ' of 10 or more left';
  });
  await check('the strongest echo near Oconomowoc is no longer the wind farm', () => {
    const near = (V) => { const M = V.cut.mom.REF, cl = Math.cos(V.lat * D2R), hx = (-88.4993 - V.lon) * KM * cl, hy = (43.1117 - V.lat) * KM; let best = [-99];
      M.rads.forEach((r) => { for (let g = 0; g < r.v.length; g++) { if (r.v[g] < 2) continue; const rk = (M.r0 + g * M.dr) / 1000; if (rk < 20 || rk > 230) continue; const x = rk * Math.sin(r.az * D2R), y = rk * Math.cos(r.az * D2R); if (Math.hypot(x - hx, y - hy) > 120) continue; const z = (r.v[g] - M.of) / M.sc; if (z > best[0]) best = [z, rk, r.az]; } }); return best; };
    const b = near(raw), a = near(tidy);
    must(b[0] >= 45 && Math.abs(b[1] - 50) < 6 && b[2] < 10, 'as the radar sent it the strongest is ' + b.map((x) => x.toFixed(1)).join(' / ') + ': not the wind farm');
    must(a[0] < 40, 'still ' + a[0].toFixed(1) + ' dBZ at ' + a[1].toFixed(0) + ' km, ' + a[2].toFixed(0) + '°');
    return b[0].toFixed(0) + ' dBZ at ' + b[1].toFixed(0) + ' km before; ' + a[0].toFixed(0) + ' dBZ after';
  });
  await check('the answer keeps its shape: no CC unless it was asked for, and raw is the radar as it sent it', async () => {
    must(tidy.cut.mom.REF && !tidy.cut.mom.RHO && !('RHO' in tidy.cut.of), 'a read for reflectivity came back with ' + Object.keys(tidy.cut.mom).join(', '));
    fresh(); const both = await L2.read('both', { angle: 0, moments: ['REF', 'RHO'] }); must(both.cut.mom.RHO && both.cut.mom.RHO.rads.length === 720, 'CC asked for and not given');
    fresh(); const again = await L2.read('raw2', { angle: 0, moments: null, raw: true }); let dif = 0; again.cut.mom.REF.rads.forEach((r, i) => { for (let g = 0; g < r.v.length; g++) if (r.v[g] !== raw.cut.mom.REF.rads[i].v[g]) dif++; }); must(!dif, dif + ' gates differ between two raw reads');
    let changed = 0; tidy.cut.mom.REF.rads.forEach((r, i) => { for (let g = 0; g < r.v.length; g++) if (r.v[g] !== raw.cut.mom.REF.rads[i].v[g]) changed++; }); must(changed > 100, 'only ' + changed + ' gates changed');
    return changed + ' gates changed by the rules; none by raw';
  });
  await check('velocity: gone over the wind farm, untouched away from it', async () => {
    fresh(); const r = await L2.read('vraw', { angle: 0, moments: ['VEL'], raw: true }); fresh(); const t = await L2.read('vtidy', { angle: 0, moments: ['VEL'] });
    must(t.cut.mom.VEL && !t.cut.mom.REF && !t.cut.mom.RHO, 'a read for velocity came back with ' + Object.keys(t.cut.mom).join(', '));
    const farmB = gates(r.cut.mom.VEL, 3, 8, 46.5, 53).length, farmA = gates(t.cut.mom.VEL, 3, 8, 46.5, 53).length;
    must(farmB >= 40, 'the fixture has only ' + farmB + ' velocity gates at the wind farm'); must(farmA <= farmB * 0.35, farmA + ' of ' + farmB + ' velocity gates at the wind farm are still there');
    let away = 0, total = 0; const cl = Math.cos(r.lat * D2R), M = r.cut.mom.VEL;
    M.rads.forEach((rd, i) => { for (let g = 0; g < rd.v.length; g += 3) { if (rd.v[g] < 2) continue; const rk = (M.r0 + g * M.dr) / 1000, la = r.lat + rk * Math.cos(rd.az * D2R) / KM, lo = r.lon + rk * Math.sin(rd.az * D2R) / (KM * cl); if (CLUT.near(la, lo, 4).length) continue; total++; if (t.cut.mom.VEL.rads[i].v[g] !== rd.v[g]) away++; } });
    must(total > 2000 && away === 0, away + ' of ' + total + ' velocity gates away from every wind farm changed');
    return farmB + ' velocity gates at the wind farm before, ' + farmA + ' after; ' + total + ' elsewhere, none changed';
  });

  const sector = (name) => { const j = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, name))).toString('utf8')), ref = Buffer.from(j.REF, 'base64'), rho = Buffer.from(j.RHO, 'base64');
    return { j, rads: j.az.map((az, i) => ({ az, w: 0.5, v: new Uint8Array(ref.subarray(i * j.ng, (i + 1) * j.ng)), c: new Uint8Array(rho.subarray(i * j.ng, (i + 1) * j.ng)) })) }; };
  const run = (S, extra) => { CLUT._reset(); const before = S.rads.map((r) => r.v.slice()); const out = CLUT.sweep(Object.assign({ lat: S.j.lat, lon: S.j.lon, t: S.j.t, el: S.j.el, full: false, ref: S.j.ref, rho: S.j.rho, rads: S.rads }, extra || {})); return { before, out }; };
  const dbz = (S, raw) => raw < 2 ? null : (raw - S.j.ref.of) / S.j.ref.sc, cc = (S, raw) => raw < 2 ? null : (raw - S.j.rho.of) / S.j.rho.sc;
  await check('inside light snow (KMKX, 24 December 2026): the wind farm is brought down to the snow, and the snow is left alone', () => {
    const S = sector('clutter-kmkx-snow.json.gz'), R = run(S), cl = Math.cos(S.j.lat * D2R); let b30 = 0, a30 = 0, a25 = 0, snow = 0, snowCh = 0, echo = 0, ch = 0;
    S.rads.forEach((r, i) => { for (let g = 0; g < r.v.length; g++) { const zb = dbz(S, R.before[i][g]), za = dbz(S, r.v[g]); if (zb == null) continue; echo++; if (r.v[g] !== R.before[i][g]) ch++;
      const rk = (S.j.ref.r0 + g * S.j.ref.dr) / 1000, la = S.j.lat + rk * Math.cos(r.az * D2R) / KM, lo = S.j.lon + rk * Math.sin(r.az * D2R) / (KM * cl), farm = Math.abs(la - 43.411) < 0.05 && Math.abs(lo + 88.479) < 0.07;
      if (farm) { if (zb >= 30) b30++; if (za != null && za >= 30) a30++; if (za != null && za >= 25) a25++; }
      else if (rk > 25 && cc(S, r.c[g]) >= 0.95 && !CLUT.near(la, lo, 3).length) { snow++; if (r.v[g] !== R.before[i][g]) snowCh++; } } });
    must(b30 >= 30, 'the fixture has only ' + b30 + ' gates of 30 dBZ at the wind farm'); must(a30 <= 3 && a25 <= 12, a30 + ' gates of 30 dBZ and ' + a25 + ' of 25 are left at the wind farm');
    must(snow > 15000 && snowCh === 0, snowCh + ' of ' + snow + ' gates of snow (0.95 CC or more, away from the turbines and the radar) changed'); must(ch < echo * 0.05, ch + ' of ' + echo + ' gates changed');
    return b30 + ' gates of 30 dBZ at the wind farm before, ' + a30 + ' after; ' + snow + ' gates of snow, none changed';
  });
  await check('a tornado-warned evening (KTLX, 23 December 2026): the storms are left alone', () => {
    const S = sector('clutter-ktlx-storm.json.gz'), R = run(S); let n30 = 0, ch30 = 0, n45 = 0, ch45 = 0;
    S.rads.forEach((r, i) => { for (let g = 0; g < r.v.length; g++) { const zb = dbz(S, R.before[i][g]); if (zb == null || zb < 30) continue; const rk = (S.j.ref.r0 + g * S.j.ref.dr) / 1000; if (rk < 15) continue; n30++; const c = r.v[g] !== R.before[i][g]; if (c) ch30++; if (zb >= 45) { n45++; if (c) ch45++; } } });
    must(n45 >= 1000, 'the fixture has only ' + n45 + ' gates of 45 dBZ'); must(ch45 === 0, ch45 + ' of ' + n45 + ' gates of 45 dBZ or more changed'); must(ch30 <= n30 * 0.002, ch30 + ' of ' + n30 + ' gates of 30 dBZ or more changed');
    return n45 + ' gates of 45 dBZ or more, none changed; ' + ch30 + ' of ' + n30 + ' at 30 or more';
  });

  /* made-up beams: 40 radials by 400 gates from a radar at a place with no turbines (or, with farm, one whose square is put under the beam) */
  const REFP = { r0: 2125, dr: 250, sc: 2, of: 66 }, RHOP = { sc: 300, of: -60.5 }, zr = (z) => Math.round(z * 2 + 66), cr = (c) => Math.round(c * 300 - 60.5);
  const beam = (fill, opts) => { opts = opts || {}; const rads = []; for (let i = 0; i < 40; i++) { const v = new Uint8Array(400), c = opts.noCC ? null : new Uint8Array(400); for (let g = 0; g < 400; g++) { const q = fill(i, g); if (q) { v[g] = zr(q[0]); if (c) c[g] = cr(q[1]); } } rads.push({ az: 90 + i * 0.5, w: 0.5, v, c }); }
    return { lat: opts.lat == null ? 44.6 : opts.lat, lon: opts.lon == null ? -110.5 : opts.lon, t: opts.t || 1e12, el: 0.5, full: false, ref: REFP, rho: opts.noCC ? null : RHOP, rads }; };
  const inBox = (i, g, b) => i >= b[0] && i <= b[1] && g >= b[2] && g <= b[3], count = (S, b, z) => { let n = 0; for (let i = b[0]; i <= b[1]; i++) for (let g = b[2]; g <= b[3]; g++) if (S.rads[i].v[g] >= 2 && (S.rads[i].v[g] - 66) / 2 >= z) n++; return n; };
  await check('debris and hail beside a strong storm are left as the radar has them', () => {
    CLUT._reset(); const B = [18, 22, 200, 206], S = beam((i, g) => inBox(i, g, B) ? [55, 0.5] : g > 150 && g < 260 ? [i > 10 && i < 30 ? 52 : 38, 0.98] : null), n = count(S, B, 50); CLUT.sweep(S);
    must(count(S, B, 50) === n && n === 35, count(S, B, 50) + ' of ' + n + ' debris gates left');
  });
  await check('a tower in clear air goes, with the gates that cling to it', () => {
    CLUT._reset(); const B = [18, 22, 200, 207], S = beam((i, g) => inBox(i, g, B) ? [40, (i === 20 && g === 203) || (i === 19 && g === 204) ? 0.97 : 0.5] : null); CLUT.sweep(S);
    must(count(S, B, -30) === 0, count(S, B, -30) + ' gates left');
  });
  /* a radar 40 km west of the Butler Ridge wind farm, which then lies along 90 degrees */
  const FARM = { lat: 43.411, lon: -88.479 - 40 / (KM * Math.cos(43.411 * D2R)) }, FB = [0, 6, 146, 158];   // radials 90 to 93 degrees, 38.6 to 41.6 km
  await check('a shower that happens to be over a wind farm is left; the wind farm alone in clear air goes', () => {
    CLUT._reset(); let S = beam((i, g) => inBox(i, g, FB) ? [35, 0.98] : null, FARM); const n = count(S, FB, 30); CLUT.sweep(S); must(count(S, FB, 30) === n && n > 50, 'the shower: ' + count(S, FB, 30) + ' of ' + n + ' gates left');
    CLUT._reset(); S = beam((i, g) => inBox(i, g, FB) ? [42, (i + g) % 3 ? 0.55 : 0.93] : null, FARM); CLUT.sweep(S); must(count(S, FB, -30) === 0, 'the wind farm: ' + count(S, FB, -30) + ' gates left');
  });
  await check('a radar with no CC: the wind farm in clear air still goes, by where the turbines are; nothing else is touched', () => {
    CLUT._reset(); let S = beam((i, g) => inBox(i, g, FB) ? [42, 0] : null, Object.assign({ noCC: true }, FARM)); CLUT.sweep(S); must(count(S, FB, -30) === 0, count(S, FB, -30) + ' gates left at the wind farm');
    CLUT._reset(); S = beam((i, g) => inBox(i, g, [18, 22, 200, 207]) ? [42, 0] : null, { noCC: true }); const out = CLUT.sweep(S); must(out === null && count(S, [18, 22, 200, 207], 40) === 40, 'a beam with no CC and no turbines under it was changed');
  });
  await check('what was done is remembered for the radar: its second pass and its velocity follow, for twelve minutes', () => {
    CLUT._reset(); const S = beam((i, g) => inBox(i, g, FB) ? [42, (i + g) % 3 ? 0.55 : 0.93] : inBox(i, g, [30, 34, 300, 306]) ? [38, 0.5] : null, FARM); CLUT.sweep(S);
    const rad = (i) => { const v = new Uint8Array(400); for (let g = 0; g < 400; g++) v[g] = 150; return { v, r0: 2125, dr: 250, sc: 2, of: 66 }; };
    const t = S.t + 60000, at = (i) => 90 + i * 0.5, gone = (m, b) => { let n = 0; for (let g = b[2]; g <= b[3]; g++) if (m.v[g] === 0) n++; return n; };
    must(CLUT.remembered(FARM.lat, FARM.lon, t, 0.5, at(3)) && !CLUT.remembered(FARM.lat, FARM.lon, t + 13 * 60000, 0.5, at(3)) && !CLUT.remembered(FARM.lat, FARM.lon, t, 1.4, at(3)), 'remembered() is wrong about a minute later, 13 minutes later or a higher beam');
    let m = rad(); CLUT.recall(FARM.lat, FARM.lon, t, at(3), m, 'REF'); must(gone(m, FB) === 13, 'second pass, reflectivity over the wind farm: ' + gone(m, FB) + ' of 13 gates removed');
    m = rad(); CLUT.recall(FARM.lat, FARM.lon, t, at(3), m, 'VEL'); must(gone(m, FB) === 13, 'velocity over the wind farm: ' + gone(m, FB) + ' of 13 gates removed');
    m = rad(); CLUT.recall(FARM.lat, FARM.lon, t, at(32), m, 'REF'); must(gone(m, [0, 0, 300, 306]) === 7, 'second pass, reflectivity over the tower: ' + gone(m, [0, 0, 300, 306]) + ' of 7');
    m = rad(); CLUT.recall(FARM.lat, FARM.lon, t, at(32), m, 'VEL'); must(gone(m, [0, 0, 0, 399]) === 0, 'velocity away from the wind farm was removed (' + gone(m, [0, 0, 0, 399]) + ' gates)');
    m = rad(); CLUT.recall(FARM.lat, FARM.lon, t + 13 * 60000, at(3), m, 'REF'); must(gone(m, [0, 0, 0, 399]) === 0, 'what was remembered was used 13 minutes on');
  });

  /* a made-up radar picture, 300 by 300 at 0.5 km a pixel, centred on the wind farm; colours are grey levels, dBZ = red / 2 */
  const pic = (fill) => { const px = new Uint8ClampedArray(300 * 300 * 4); for (let y = 0; y < 300; y++) for (let x = 0; x < 300; x++) { const z = fill(x, y); if (z != null) { const o = (y * 300 + x) * 4; px[o] = px[o + 1] = px[o + 2] = z * 2; px[o + 3] = 255; } } return px; };
  const O = () => ({ w: 300, h: 300, la: 43.411, lo: -88.479, km: 110, kmpp: 0.5, rank: (r) => r / 2, paint: (z) => [z * 2, z * 2, z * 2],
    xy: (lon, lat) => [150 + (lon + 88.479) * KM * Math.cos(43.411 * D2R) / 0.5, 150 - (lat - 43.411) * KM / 0.5] });
  const at = (px, x, y) => px[(y * 300 + x) * 4 + 3] ? px[(y * 300 + x) * 4] / 2 : null, farm = (x, y) => Math.hypot(x - 150, y - 150) < 5, cell = (x, y) => Math.hypot(x - 60, y - 60) < 6;
  await check('a radar picture: the wind farm goes in clear air, is brought down inside snow, and a storm beside it stays', () => {
    let px = pic((x, y) => farm(x, y) ? 45 : cell(x, y) ? 50 : null), n = CLUT.raster(px, O());
    must(n > 40 && at(px, 150, 150) === null && at(px, 152, 149) === null, 'clear air: the wind farm is still drawn (' + n + ' pixels changed)'); must(at(px, 60, 60) === 50, 'clear air: the storm 50 km away was changed');
    px = pic((x, y) => farm(x, y) ? 45 : cell(x, y) ? 50 : 14); n = CLUT.raster(px, O());
    must(at(px, 150, 150) === 14 && at(px, 148, 151) === 14, 'in snow: the wind farm reads ' + at(px, 150, 150) + ', the snow 14'); must(at(px, 60, 60) === 50 && at(px, 200, 200) === 14, 'in snow: the storm or the snow was changed');
    px = pic((x, y) => farm(x, y) ? 45 : 40); n = CLUT.raster(px, O()); must(n === 0, 'in heavy rain (40 dBZ around): ' + n + ' pixels changed');
    const far = O(); far.kmpp = 3; px = pic((x, y) => farm(x, y) ? 45 : null); must(CLUT.raster(px, far) === 0, 'a picture at 3 km a pixel was changed');
  });

  results.forEach((r) => console.log((r[0] ? '  ok    ' : '  FAIL  ') + r[1] + (r[2] ? '  (' + r[2] + ')' : '')));
  const bad = results.filter((r) => !r[0]).length;
  console.log(bad ? 'clutter: ' + bad + ' of ' + results.length + ' FAILED' : 'clutter: all ' + results.length + ' pass');
  process.exit(bad ? 1 : 0);
})();
