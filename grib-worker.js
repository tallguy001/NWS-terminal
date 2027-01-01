'use strict';
/* grib-worker.js (v3.205.0): one field of a weather model, straight from the public files of the people who run it, off the page's own thread.
   NOAA (HRRR, NBM, GFS, RAP: Amazon's open-data buckets) and ECMWF (its open data) publish every run as GRIB2 files with a list beside each that says
   where every field begins and ends, and let any page read them, at no cost and with no key. This worker reads the list, asks for the one field's
   bytes (0.2 to 1.2 MB), unpacks them and hands back only what the map asked for: values on a latitude-longitude lattice, or at points.

   Asked: { id, url, idx, want, run, grid: { lon0, lat0, step, nx, ny } | pts: [[lat, lon], ...], near }
     url   the GRIB2 file; idx its list ('.idx' text from NOAA, '.index' lines of JSON from ECMWF)
     want  NOAA: the list's own words, "REFD:1000 m above ground:6 hour fcst", with ":prob >50" after them for odds (v3.227.0); ECMWF: { param, levelist }
     grid  lat0 is the southern edge; rows come back from the north. near: the nearest value, not a blend of the four around
   Answers: { id, ok, v: Float32Array (NaN where the model has nothing), bytes, ms } or { id, ok: false, err, status }

   v3.225.0: { op: 'set', url, want: [[start, end], ...] or 'list', grid | pts }: the Weather Service's own forecast grid (NDFD) comes as one file an
   element, its periods one after another with no list beside it. The file (3 to 5 MB) is fetched once and kept ten minutes; each period asked for comes
   back by itself, null where the file has none, with the periods it holds in `has`.

   Packings read: 5.0 (simple), 5.2 and 5.3 (complex, with spatial differences: NOAA), 5.42 (CCSDS: ECMWF). Grids: 3.0 (latitude-longitude), 3.30
   (Lambert) and 3.40 (v3.225.0: Gaussian, the GFS's own 13 km grid). tests/check_grib.cjs holds the reader to ECMWF's own library (ecCodes) on real fields. */

/* ---- packed values ---- */
function u32(b, o) { return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0; }
function u16(b, o) { return (b[o] << 8) | b[o + 1]; }
function s16(b, o) { var x = u16(b, o); return x & 0x8000 ? -(x & 0x7fff) : x; }
function s32(b, o) { var x = u32(b, o); return x & 0x80000000 ? -(x & 0x7fffffff) : x; }
function f32(b, o) { return new DataView(b.buffer, b.byteOffset + o, 4).getFloat32(0); }

function bitsOf(b, start) {   // reads n bits at a time, n up to 32
  var p = start * 8;
  return {
    get: function (n) { var r = 0; while (n > 0) { var o = p & 7, k = 8 - o < n ? 8 - o : n; r = r * (1 << k) + ((b[p >> 3] >> (8 - o - k)) & ((1 << k) - 1)); p += k; n -= k; } return r; },
    ones: function () {   // how many zeros before the next one
      var n = 0; for (;;) { var c = (b[p >> 3] << (p & 7)) & 255; if (c) { var z = Math.clz32(c) - 24; p += z + 1; return n + z; } n += 8 - (p & 7); p = ((p >> 3) + 1) * 8; if (p >> 3 >= b.length) throw new Error('the field ends early'); } },
    align: function () { p = (p + 7) & ~7; }
  };
}
function simple(b, at, N, nb) { var r = bitsOf(b, at), X = new Float64Array(N); for (var i = 0; i < N; i++) X[i] = nb ? r.get(nb) : 0; return X; }
function complex(b, s5, at, N, nb, tpl) {   // templates 5.2 and 5.3
  var mv = b[s5 + 22], ng = u32(b, s5 + 31), wr = b[s5 + 35], wb = b[s5 + 36], lr = u32(b, s5 + 37), li = b[s5 + 41], ll = u32(b, s5 + 42), lb = b[s5 + 46],
      ord = tpl === 3 ? b[s5 + 47] : 0, oc = tpl === 3 ? b[s5 + 48] : 0, q = at, i, j, k = 0;
  var sn = function (n) { var x = 0; for (var z = 0; z < n; z++) x = x * 256 + b[q++]; var h = Math.pow(2, n * 8 - 1); return x >= h ? -(x - h) : x; };
  var h1 = 0, h2 = 0, mn = 0; if (ord) { h1 = sn(oc); if (ord === 2) h2 = sn(oc); mn = sn(oc); }
  var r = bitsOf(b, q), ref = new Float64Array(ng), w = new Uint8Array(ng), l = new Float64Array(ng), X = new Float64Array(N);
  for (i = 0; i < ng; i++) ref[i] = r.get(nb); r.align();
  for (i = 0; i < ng; i++) w[i] = r.get(wb) + wr; r.align();
  for (i = 0; i < ng; i++) l[i] = lr + li * r.get(lb); r.align(); if (ng) l[ng - 1] = ll;
  for (i = 0; i < ng; i++) {
    var ww = w[i], rf = ref[i], n = l[i], gone = ww ? Math.pow(2, ww) - 1 : -1, all = !ww && mv && rf === Math.pow(2, nb) - 1;
    for (j = 0; j < n && k < N; j++) { var x = ww ? r.get(ww) : 0; X[k++] = all || (mv && ww && x === gone) ? NaN : x + rf; }
  }
  if (ord) { var a = h1, c = h2, seen = 0;
    for (i = 0; i < N; i++) { if (X[i] !== X[i]) continue; if (seen < ord) { X[i] = seen === 0 ? h1 : h2; seen++; continue; }
      if (ord === 2) { var y = X[i] + mn + 2 * c - a; a = c; c = y; X[i] = y; } else { a += X[i] + mn; X[i] = a; } } }
  return X;
}
function ccsds(b, s5, at, N, nb) {   // template 5.42: the CCSDS 121.0-B lossless code (libaec), as ECMWF writes it
  var fl = b[s5 + 21], J = b[s5 + 22], RSI = u16(b, s5 + 23), pp = !!(fl & 8), padRsi = !!(fl & 32), X = nb <= 24 ? new Float32Array(N) : new Float64Array(N);   // whole numbers to 2^24 are exact in the smaller kind: half the memory for the 6.5 million of the tenth-degree files
  if (!nb) return X; if (fl & 1 || fl & 16) throw new Error('an unexpected packing (CCSDS flags ' + fl + ')');
  var idl = nb > 16 ? 5 : nb > 8 ? 4 : 3, top = (1 << idl) - 1, xmax = Math.pow(2, nb) - 1, med = Math.floor(xmax / 2) + 1, r = bitsOf(b, at), D = new Float64Array(J * RSI), done = 0, i, z;
  while (done < N) {
    var bl = 0, n = 0; D.fill(0);
    while (bl < RSI && done + n < N) {
      var id = r.get(idl), first = pp && bl === 0, i0 = 0;
      if (id === 0) {
        var second = r.get(1); if (first) { D[0] = r.get(nb); i0 = 1; }
        if (!second) { var zb = r.ones() + 1; if (zb === 5) zb = Math.min(RSI - bl, 64 - (bl % 64)); else if (zb > 5) zb--; n += zb * J; bl += zb; continue; }
        for (i = i0; i < J;) { var m = r.ones(), be = Math.floor((Math.sqrt(8 * m + 1) - 1) / 2), d1 = m - be * (be + 1) / 2; if (!(i & 1)) D[n + i++] = be - d1; D[n + i++] = d1; }
      } else if (id === top) { for (i = 0; i < J; i++) D[n + i] = r.get(nb); }
      else { var k = id - 1; if (first) { D[0] = r.get(nb); i0 = 1; } for (i = i0; i < J; i++) D[n + i] = r.ones(); if (k) { var f = Math.pow(2, k); for (i = i0; i < J; i++) D[n + i] = D[n + i] * f + r.get(k); } }
      n += J; bl++;
    }
    if (padRsi) r.align();
    if (n > N - done) n = N - done;
    if (pp) { var last = D[0]; X[done] = last;
      for (i = 1; i < n; i++) { var d = D[i], hi = last >= med, lim = hi ? xmax - last : last; z = Math.floor(d / 2);
        if (z + (d % 2) <= lim) last = d % 2 ? last - z - 1 : last + z; else last = hi ? xmax - d : d; X[done + i] = last; } }
    else for (i = 0; i < n; i++) X[done + i] = D[i];
    done += n;
  }
  return X;
}

/* ---- one message ---- */
function decode(b) {   // -> { v: values as the file orders them, g: its grid }
  if (u32(b, 0) !== 0x47524942 || b[7] !== 2) throw new Error('not a GRIB2 field');
  var p = 16, end = b.length, g = null, s5 = 0, bm = null, at = 0;
  while (p < end - 4) { var L = u32(b, p), s = b[p + 4]; if (L < 5) break;
    if (s === 3) g = gridOf(b, p); else if (s === 5) s5 = p; else if (s === 6) bm = b[p + 5] === 0 ? p + 6 : null; else if (s === 7) { at = p + 5; break; }
    p += L; }
  if (!g || !s5 || !at) throw new Error('a field with parts missing');
  var N = u32(b, s5 + 5), tpl = u16(b, s5 + 9), R = f32(b, s5 + 11), E = Math.pow(2, s16(b, s5 + 15)), D = Math.pow(10, -s16(b, s5 + 17)), nb = b[s5 + 19];
  var X = tpl === 0 ? simple(b, at, N, nb) : tpl === 2 || tpl === 3 ? complex(b, s5, at, N, nb, tpl) : tpl === 42 ? ccsds(b, s5, at, N, nb) : null;
  if (!X) throw new Error('an unexpected packing (5.' + tpl + ')');
  var n = g.nx * g.ny, v = new Float32Array(n), i, j, k = 0;
  if (bm != null) { for (i = 0; i < n; i++) v[i] = (b[bm + (i >> 3)] >> (7 - (i & 7))) & 1 ? (R + X[k++] * E) * D : NaN; }
  else for (i = 0; i < n; i++) v[i] = (R + X[i] * E) * D;
  if (g.scan & 0x10) for (j = 1; j < g.ny; j += 2) v.subarray(j * g.nx, (j + 1) * g.nx).reverse();   // v3.212.0: every other row runs the other way (the NBM's files)
  return { v: v, g: g, tpl: tpl };
}
function gridOf(b, p) {
  var t = u16(b, p + 12), nx = u32(b, p + 30), ny = u32(b, p + 34), g = { t: t, nx: nx, ny: ny };
  if (t === 0) { g.la1 = s32(b, p + 46) / 1e6; g.lo1 = s32(b, p + 50) / 1e6; g.dx = u32(b, p + 63) / 1e6; g.dy = u32(b, p + 67) / 1e6; g.scan = b[p + 71]; }
  else if (t === 30) { g.la1 = s32(b, p + 38) / 1e6; g.lo1 = s32(b, p + 42) / 1e6; g.lad = s32(b, p + 47) / 1e6; g.lov = s32(b, p + 51) / 1e6; g.dx = u32(b, p + 55) / 1000; g.dy = u32(b, p + 59) / 1000; g.scan = b[p + 64]; g.l1 = s32(b, p + 65) / 1e6; g.l2 = s32(b, p + 69) / 1e6; }
  else if (t === 40) { g.la1 = s32(b, p + 46) / 1e6; g.lo1 = s32(b, p + 50) / 1e6; g.dx = 360 / nx; g.N = u32(b, p + 67); g.scan = b[p + 71]; if (g.scan & 0x40 || g.N * 2 !== ny) throw new Error('an unexpected Gaussian grid'); }   // the whole globe, rows from the north
  else throw new Error('an unexpected grid (3.' + t + ')');
  if (g.scan & 0x20 || g.scan & 0x80) throw new Error('an unexpected order of rows');
  return g;
}
var GLAT = {};
function gaussLats(ny) {   // the latitudes of a Gaussian grid's rows, north to south: where the Legendre polynomial of that order is zero
  if (GLAT[ny]) return GLAT[ny]; var o = new Float64Array(ny), h = ny >> 1;
  for (var i = 0; i < h; i++) { var x = Math.cos(Math.PI * (i + 0.75) / (ny + 0.5));
    for (var k = 0; k < 6; k++) { var a = 1, b = x; for (var n = 2; n <= ny; n++) { var c = ((2 * n - 1) * x * b - (n - 1) * a) / n; a = b; b = c; } var d = b * (x * x - 1) / (ny * (x * b - a)); x -= d; if (Math.abs(d) < 1e-13) break; }
    o[i] = Math.asin(x) * 180 / Math.PI; o[ny - 1 - i] = -o[i]; }
  return (GLAT[ny] = o);
}
/* where a place falls on the grid, in columns and rows from its first value */
function finder(g) {
  if (g.t === 40) { var LT = gaussLats(g.ny), per = 180 / g.ny; return { wrap: true, at: function (lat, lon) { var x = (((lon - g.lo1) / g.dx) % g.nx + g.nx) % g.nx, j = Math.max(0, Math.min(g.ny - 2, Math.floor((LT[0] - lat) / per)));
    while (j > 0 && LT[j] < lat) j--; while (j < g.ny - 2 && LT[j + 1] >= lat) j++; return [x, j + (LT[j] - lat) / (LT[j] - LT[j + 1])]; } }; }
  if (g.t === 0) { var up = !!(g.scan & 0x40), wrap = Math.abs(g.nx * g.dx - 360) < g.dx / 2; return { wrap: wrap, at: function (lat, lon) { var x = (lon - g.lo1) / g.dx, w = 360 / g.dx; x = ((x % w) + w) % w; if (!wrap && x > g.nx - 1 + 0.5) x -= w; return [x, up ? (lat - g.la1) / g.dy : (g.la1 - lat) / g.dy]; } }; }
  var DR = Math.PI / 180, RE = 6371229, T = function (la) { return Math.tan(Math.PI / 4 + la * DR / 2); };
  var n = Math.abs(g.l1 - g.l2) < 1e-6 ? Math.sin(g.l1 * DR) : Math.log(Math.cos(g.l1 * DR) / Math.cos(g.l2 * DR)) / Math.log(T(g.l2) / T(g.l1)), F = Math.cos(g.l1 * DR) * Math.pow(T(g.l1), n) / n;
  var xy = function (la, lo) { var dl = ((lo - g.lov) % 360 + 540) % 360 - 180, r = RE * F / Math.pow(T(la), n); return [r * Math.sin(n * dl * DR), -r * Math.cos(n * dl * DR)]; }, o = xy(g.la1, g.lo1), s = g.scan & 0x40 ? 1 : -1;
  return { wrap: false, at: function (lat, lon) { var p = xy(lat, lon); return [(p[0] - o[0]) / g.dx, s * (p[1] - o[1]) / g.dy]; } };
}
function reader(f, near) {   // value(lat, lon)
  var g = f.g, v = f.v, F = finder(g), nx = g.nx, ny = g.ny;
  var j0 = f.j0 || 0; if (f.rows) ny = f.rows;   // v3.228.0: a field read in part holds rows j0 to j0 + rows
  return function (lat, lon) {
    var p = F.at(lat, lon), x = p[0], y = p[1] - j0;
    if (!(y >= -0.5 && y <= ny - 0.5) || (!F.wrap && !(x >= -0.5 && x <= nx - 0.5))) return NaN;
    if (near) { var a = Math.round(x), c = Math.min(ny - 1, Math.max(0, Math.round(y))); if (F.wrap) a = (a + nx) % nx; else a = Math.min(nx - 1, Math.max(0, a)); return v[c * nx + a]; }
    y = Math.min(ny - 1, Math.max(0, y)); if (!F.wrap) x = Math.min(nx - 1, Math.max(0, x));
    var i = Math.floor(x), j = Math.min(ny - 2, Math.floor(y)); if (!F.wrap) i = Math.min(nx - 2, i); var fx = x - i, fy = y - j, i2 = F.wrap ? (i + 1) % nx : i + 1; i = F.wrap ? (i + nx) % nx : i;
    var q00 = v[j * nx + i], q10 = v[j * nx + i2], q01 = v[(j + 1) * nx + i], q11 = v[(j + 1) * nx + i2];
    var r = (q00 * (1 - fx) + q10 * fx) * (1 - fy) + (q01 * (1 - fx) + q11 * fx) * fy;
    return r === r ? r : v[Math.round(y) * nx + (F.wrap ? Math.round(x) % nx : Math.round(x))];   // beside a hole: the nearest value
  };
}
function sample(f, q) {
  var val = reader(f, q.near), out, k = 0;
  if (q.pts) { out = new Float32Array(q.pts.length); q.pts.forEach(function (p) { out[k++] = val(p[0], p[1]); }); return out; }
  var G = q.grid; out = new Float32Array(G.nx * G.ny);
  for (var j = G.ny - 1; j >= 0; j--) for (var i = 0; i < G.nx; i++) out[k++] = val(G.lat0 + j * G.step, G.lon0 + i * G.step);
  return out;
}

/* ---- finding it, fetching it ---- */
var LISTS = {}, FIELDS = [];   // a file's list, kept while the worker lives (a run's files do not change once listed); the last fields unpacked
function fail(m, s) { var e = new Error(m); e.status = s; return e; }
function list(u) {
  if (LISTS[u]) return LISTS[u];
  var ks = Object.keys(LISTS); if (ks.length > 80) delete LISTS[ks[0]];
  return (LISTS[u] = fetch(u).then(function (r) { if (!r.ok) throw fail('HTTP ' + r.status, r.status); return r.text(); }).catch(function (e) { delete LISTS[u]; throw e; }));
}
function rangeOf(txt, want) {   // -> [first byte, last byte or '']
  if (typeof want === 'object') {
    var L = txt.split('\n'); for (var i = 0; i < L.length; i++) { if (L[i].indexOf('"param": "' + want.param + '"') < 0) continue; var r; try { r = JSON.parse(L[i]); } catch (e) { continue; }
      if (r.param === want.param && (want.levelist == null || String(r.levelist) === String(want.levelist))) return [r._offset, r._offset + r._length - 1]; }
    return null;
  }
  var W4 = want.split(':'), more = W4[3] || ''; want = W4.slice(0, 3).join(':');   // v3.227.0: a fourth part asks for one of a field's odds: "...:18-24 hour acc fcst:prob >0.152" (the REFS)
  var N = txt.split('\n'); for (var k = 0; k < N.length; k++) { var p = N[k].split(':'); if (p.length < 6 || p.slice(3, 6).join(':') !== want || (p[6] || '').trim() !== more) continue;   /* v3.212.0: "prob >0.254", "10% level", "ens std dev" after the hour: another field of the same name (the NBM) */ var o = +p[1], nx = 0, z = k; if (k && +(N[k - 1].split(':')[1]) === o) return null;   // the second field of a shared message, which decode does not read
    while (++z < N.length && !((nx = +(N[z].split(':')[1] || 0)) > o)) { /* the same message, or the list's last line */ } return [o, nx > o ? nx - 1 : '']; }
  return null;
}
function trim(last) {   // v3.212.0: what is kept is held to 12 million values (three of the NBM's fields, six of the HRRR's): a round of maps reads dozens
  var n = 0; for (var i = FIELDS.length - 1; i >= 0; i--) { n += FIELDS[i].n || 0; if (n > 12e6 && FIELDS[i] !== last && FIELDS[i].n) FIELDS.splice(i, 1); }
}
function field(q) {
  var key = q.url + '|' + JSON.stringify(q.want), h = FIELDS.filter(function (x) { return x.key === key; })[0]; if (h) return h.p;
  var e = { key: key, p: null, n: 0 }; FIELDS.push(e); while (FIELDS.length > 6) FIELDS.shift();
  return (e.p = list(q.idx).then(function (t) {
    var r = rangeOf(t, q.want); if (!r) throw fail('the run has no such field', 404);
    return fetch(q.url, { headers: { Range: 'bytes=' + r[0] + '-' + r[1] } }).then(function (a) { if (a.status !== 206) throw fail('HTTP ' + a.status, a.status === 200 ? 500 : a.status); return a.arrayBuffer(); });   // a server that ignores the range would send the whole file, half a gigabyte
  }).then(function (ab) { var f = decode(new Uint8Array(ab)); f.bytes = ab.byteLength; e.n = f.v.length; trim(e); return f; }).catch(function (x) { FIELDS = FIELDS.filter(function (y) { return y !== e; }); throw x; }));
}
/* v3.228.0: a field packed plainly (template 5.0), read only for the rows a map needs: every value takes the same number of bits, so a row's place in the file
   is known. NOAA's RTMA (the analysis of what stations report, 2.5 km) is 6 MB a field; a map 240 miles across needs a tenth of it. */
function headOf(b) {   // the parts before the values, from the first bytes of a message
  if (u32(b, 0) !== 0x47524942 || b[7] !== 2) throw new Error('not a GRIB2 field'); var p = 16, g = null, s5 = 0;
  while (p < b.length - 5) { var L = u32(b, p), s = b[p + 4]; if (L < 5) break; if (s === 3) g = gridOf(b, p); else if (s === 5) s5 = p; else if (s === 6 && b[p + 5] === 0) throw new Error('a field with holes is not read in part'); else if (s === 7) { if (!g || !s5 || u16(b, s5 + 9) !== 0 || g.scan & 0x10) throw new Error('not a field to read in part'); return { g: g, at: p + 5, R: f32(b, s5 + 11), E: Math.pow(2, s16(b, s5 + 15)), D: Math.pow(10, -s16(b, s5 + 17)), nb: b[s5 + 19] }; } p += L; }
  throw new Error('the field\u2019s head is longer than was read');
}
function rowsFor(g, q) {   // the first and last row a lattice or a list of places touches
  var F = finder(g), a = 1e9, z = -1e9, see = function (la, lo) { var y = F.at(la, lo)[1]; if (y < a) a = y; if (y > z) z = y; };
  if (q.pts) q.pts.forEach(function (p) { see(p[0], p[1]); }); else { var G = q.grid; for (var i = 0; i < G.nx; i++) { see(G.lat0, G.lon0 + i * G.step); see(G.lat0 + (G.ny - 1) * G.step, G.lon0 + i * G.step); } for (var j = 0; j < G.ny; j++) { see(G.lat0 + j * G.step, G.lon0); see(G.lat0 + j * G.step, G.lon0 + (G.nx - 1) * G.step); } }
  a = Math.max(0, Math.floor(a) - 1); z = Math.min(g.ny - 1, Math.ceil(z) + 1); if (z <= a) throw new Error('the place is off the grid'); return [a, z];
}
function plainRows(h, b, off, a, z) {   // rows a to z out of bytes that begin `off` bytes into the values
  var n = (z - a + 1) * h.g.nx, v = new Float32Array(n), r = bitsOf(b, 0), skip = a * h.g.nx * h.nb - off * 8, i; if (skip) r.get(skip);
  for (i = 0; i < n; i++) v[i] = (h.R + (h.nb ? r.get(h.nb) : 0) * h.E) * h.D; return { v: v, g: h.g, j0: a, rows: z - a + 1, tpl: 0 };
}
function partOf(q) {
  var get = function (a, z) { return fetch(q.url, { headers: { Range: 'bytes=' + a + '-' + z } }).then(function (r) { if (r.status !== 206) throw fail('HTTP ' + r.status, r.status === 200 ? 500 : r.status); return r.arrayBuffer(); }).then(function (x) { return new Uint8Array(x); }); };
  return list(q.idx).then(function (t) { var r = rangeOf(t, q.want); if (!r) throw fail('the file has no such field', 404);
    return get(r[0], r[0] + 1023).then(function (b) { var h = headOf(b), w = rowsFor(h.g, q), per = h.g.nx * h.nb, off = Math.floor(w[0] * per / 8), end = Math.ceil((w[1] + 1) * per / 8);
      return get(r[0] + h.at + off, r[0] + h.at + end).then(function (d) { var f = plainRows(h, d, off, w[0], w[1]); f.bytes = d.length + 1024; return f; }); }); });
}
/* ---- a file of many periods, one message after another (NDFD) ---- */
var SETS = [];
function u64(b, o) { return u32(b, o) * 4294967296 + u32(b, o + 4); }
function periods(b) {   // -> [{ at, len, s, e }], s and e the period's two ends
  var out = [], p = 0, U = { 0: 6e4, 1: 36e5, 2: 864e5, 13: 1e3 };
  while (p < b.length - 20) {
    if (b[p] !== 71 || b[p + 1] !== 82 || b[p + 2] !== 73 || b[p + 3] !== 66 || b[p + 7] !== 2) { p++; continue; }
    var L = u64(b, p + 8); if (L < 100 || p + L > b.length || b[p + L - 1] !== 55 || b[p + L - 4] !== 55) { p += 4; continue; }
    var q = p + 16, ref = 0, m = null;
    while (q < p + L - 4) { var n = u32(b, q), k = b[q + 4]; if (n < 5) break;
      if (k === 1) ref = Date.UTC(u16(b, q + 12), b[q + 14] - 1, b[q + 15], b[q + 16], b[q + 17], b[q + 18]);
      else if (k === 4) { var u = U[b[q + 17]]; var T4 = u16(b, q + 7), z = T4 === 8 ? q + 34 : T4 === 9 ? q + 47 : 0; if (u && z) m = { at: p, len: L, s: ref + u32(b, q + 18) * u, e: Date.UTC(u16(b, z), b[z + 2] - 1, b[z + 3], b[z + 4], b[z + 5], b[z + 6]) }; }   // v3.236.0: template 9 is a probability over a period (pop12), which says its threshold before its end
      q += n; }
    if (m) out.push(m); p += L;
  }
  return out;
}
function whole(u) {
  var now = Date.now(); SETS = SETS.filter(function (x) { return now - x.t < 10 * 60000; }); var h = SETS.filter(function (x) { return x.u === u; })[0]; if (h) return h.p;
  var e = { u: u, t: now, p: null }; SETS.push(e); while (SETS.length > 3) SETS.shift();
  return (e.p = fetch(u, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw fail('HTTP ' + r.status, r.status); return r.arrayBuffer(); }).then(function (ab) { var b = new Uint8Array(ab), P = periods(b); if (!P.length) throw new Error('a file with no periods'); return { b: b, P: P }; })
    .catch(function (x) { SETS = SETS.filter(function (y) { return y !== e; }); throw x; }));
}
function pickSet(d, q) {   // the period with the same end, for each asked, or with no end given the one that holds its start; the file's first period starts now, not at its own start
  return { has: d.P.map(function (m) { return [m.s, m.e]; }), v: (q.want === 'list' ? [] : q.want).map(function (w) { var m = d.P.filter(function (x) { return w[1] == null ? x.e > w[0] && x.e - w[0] <= 648e5 : Math.abs(x.e - w[1]) < 18e5; })[0]; return m ? sample(decode(d.b.subarray(m.at, m.at + m.len)), q) : null; }) };
}
/* ---- v3.242.0: what falls, rain or snow or ice, in the Weather Service's own words (NDFD's `wx` files) ----
   Each message is a map of numbers and, ahead of it, the list of words the numbers stand for, "Lkly:R:-:<NoVis>:^Chc:S:-:<NoVis>:" (likely light rain, a chance of light snow), packed
   the way NOAA's degrib writes it: groups of letters, each group with a lowest letter and a width in bits. The files hold 48 and 16 maps, 15 and 5 MB, so only the first few
   kilobytes of each map are read, one after another as each says how long it is, and then the maps asked for, about 300 KB each.
   want: [[start, end], ...] in ms. -> { v: [Float32Array or null, ...] }: 0 nothing named, 1 rain, 2 rain and snow or sleet, 3 snow, 4 freezing rain. A kind counts when it has a quarter or more of
   the say over the period's maps, a likely thing weighing more than a slight chance. */
var WALKS = [];
function words(b, p) {   // the list in section 2, which begins at p
  if (b[p + 4] !== 2 || b[p + 5] !== 1) return []; var n = u16(b, p + 6), q = p + 8, o = '';
  while (n-- > 0) { var c = u32(b, q), R = f32(b, q + 4), D = Math.pow(10, s16(b, q + 8)), nb = b[q + 10]; q += 12; var r = bitsOf(b, q); for (var i = 0; i < c; i++) o += String.fromCharCode(Math.round((R + (nb ? r.get(nb) : 0)) / D)); q += Math.ceil(c * nb / 8); }
  return o.split('\u0000');
}
var COV = { SChc: 1, Iso: 1, Chc: 3, Sct: 3, Patchy: 2, Lkly: 5, Num: 5 }, FALL = { R: 0, RW: 0, L: 0, S: 1, SW: 1, ZR: 2, ZL: 2, IP: 3 };
function weigh(t) { var w = [0, 0, 0, 0]; String(t || '').split('^').forEach(function (x) { var a = x.split(':'), k = FALL[a[1]]; if (k != null) w[k] += COV[a[0]] || 7; }); return w; }   // rain, snow, freezing rain, sleet
function kindOf(r, s, z, p) { var t = r + s + z + p; if (!(t > 0)) return 0; if (z >= t / 4) return 4; if (p >= t / 4 || (r >= t / 4 && s >= t / 4)) return 2; return s > r ? 3 : 1; }
function bytesOf(u, a, z) { return fetch(u, { cache: 'no-store', headers: { Range: 'bytes=' + a + '-' + z } }).then(function (r) { if (r.status !== 206) throw fail('HTTP ' + r.status, r.status === 200 ? 500 : r.status); return r.arrayBuffer(); }).then(function (x) { return new Uint8Array(x); }); }
function headAt(b) {   // the head of a message: where it starts in b, its length, its time and its words; need: the bytes wanted to say so when b is short
  var p = 0; while (p < Math.min(600, b.length - 16) && !(b[p] === 71 && b[p + 1] === 82 && b[p + 2] === 73 && b[p + 3] === 66 && b[p + 7] === 2)) p++; if (b[p] !== 71 || p >= b.length - 16) return null;
  var L = u64(b, p + 8), q = p + 16, ref = 0, W2 = null, U = { 0: 6e4, 1: 36e5, 13: 1e3 };
  while (q < p + L - 4) { if (q + 5 > b.length) return { need: q + 1024 }; var n = u32(b, q), k = b[q + 4]; if (n < 5) return null; if (k < 5 && q + n > b.length) return { need: q + n + 1024 };
    if (k === 1) ref = Date.UTC(u16(b, q + 12), b[q + 14] - 1, b[q + 15], b[q + 16], b[q + 17], b[q + 18]); else if (k === 2) W2 = words(b, q).map(weigh); else if (k === 4) return U[b[q + 17]] ? { off: p, len: L, t: ref + u32(b, q + 18) * U[b[q + 17]], w: W2 || [] } : null; q += n; }
  return null;
}
function walk(u, till) {   // the heads of a file's messages up to the time asked for; kept ten minutes, and gone on with when a later time is asked for
  var now = Date.now(); WALKS = WALKS.filter(function (x) { return now - x.t < 10 * 60000; }); var w = WALKS.filter(function (x) { return x.u === u; })[0]; if (!w) { w = { u: u, t: now, at: 0, M: [], end: false, bytes: 0, p: Promise.resolve() }; WALKS.push(w); }
  var go = function () {
    if (w.end || (w.M.length && w.M[w.M.length - 1].t >= till)) return w;
    return bytesOf(u, w.at, w.at + 12287).then(function (b) { w.bytes += b.length; var h = headAt(b); return h && h.need ? bytesOf(u, w.at, w.at + h.need).then(function (c) { w.bytes += c.length; return headAt(c); }) : h; }, function (e) { if (e.status === 416) return 'end'; throw e; })
      .then(function (h) { if (h === 'end' || (!h && w.M.length && w.at >= w.last)) { w.end = true; return w; } if (!h || h.need || !(h.len > 200)) throw new Error('the file of weather words is not as expected'); h.at = w.at + h.off; w.M.push(h); w.at = h.at + h.len; w.last = w.at; return go(); });
  };
  w.p = w.p.then(go); w.p.catch(function () { WALKS = WALKS.filter(function (x) { return x !== w; }); }); return w.p;
}
function fallOf(q) {
  var W = q.want, till = Math.max.apply(null, W.map(function (x) { return x[1]; }));
  return walk(q.url, till).then(function (w) {
    var n = (q.grid ? q.grid.nx * q.grid.ny : q.pts.length), got = w.bytes, seen = {}; w.bytes = 0;
    var read = function (m) { return seen[m.at] || (seen[m.at] = bytesOf(q.url, m.at, m.at + m.len - 1).then(function (b) { got += b.length; return sample(decode(b), { grid: q.grid, pts: q.pts, near: true }); })); };
    var one = function (x) {   // a map every three hours where there is one for each, every six further out
      var M = w.M.filter(function (m) { return m.t >= x[0] && m.t < x[1] && (m.t / 36e5) % 3 === 0; }); if (!M.length) return null;
      return Promise.all(M.map(read)).then(function (V) { var S = [0, 1, 2, 3].map(function () { return new Float32Array(n); }), o = new Float32Array(n), i, k; V.forEach(function (v, j) { var w2 = M[j].w; for (i = 0; i < n; i++) { var c = w2[Math.round(v[i])]; if (c) for (k = 0; k < 4; k++) S[k][i] += c[k]; } });
        for (i = 0; i < n; i++) o[i] = kindOf(S[0][i], S[1][i], S[2][i], S[3][i]); return o; }); };
    return W.reduce(function (p, x) { return p.then(function (out) { return Promise.resolve(one(x)).then(function (o) { out.push(o); return out; }); }); }, Promise.resolve([])).then(function (out) { return { v: out, bytes: got }; });
  });
}
if (typeof self !== 'undefined' && typeof window === 'undefined' && typeof module === 'undefined') self.onmessage = function (ev) {
  var q = ev.data, t0 = Date.now();
  if (q.op === 'list') { list(q.idx).then(function () { self.postMessage({ id: q.id, ok: true }); }, function (e) { self.postMessage({ id: q.id, ok: false, err: e.message, status: e.status || 0 }); }); return; }
  if (q.op === 'part') { partOf(q).then(function (f) { var v = sample(f, q); self.postMessage({ id: q.id, ok: true, v: v, bytes: f.bytes, ms: Date.now() - t0 }, [v.buffer]); })
    .catch(function (e) { self.postMessage({ id: q.id, ok: false, err: String(e && e.message || e), status: e && e.status || 0 }); }); return; }
  if (q.op === 'fall') { fallOf(q).then(function (o) { self.postMessage({ id: q.id, ok: true, v: o.v, bytes: o.bytes, ms: Date.now() - t0 }, o.v.filter(Boolean).map(function (x) { return x.buffer; })); })   // v3.242.0
    .catch(function (e) { self.postMessage({ id: q.id, ok: false, err: String(e && e.message || e), status: e && e.status || 0 }); }); return; }
  if (q.op === 'set') { whole(q.url).then(function (d) { var o = pickSet(d, q); self.postMessage({ id: q.id, ok: true, v: o.v, has: o.has, bytes: d.told ? 0 : d.b.length, ms: Date.now() - t0 }, o.v.filter(Boolean).map(function (x) { return x.buffer; })); d.told = 1; })
    .catch(function (e) { self.postMessage({ id: q.id, ok: false, err: String(e && e.message || e), status: e && e.status || 0 }); }); return; }
  field(q).then(function (f) { var v = sample(f, q); self.postMessage({ id: q.id, ok: true, v: v, bytes: f.bytes, ms: Date.now() - t0 }, [v.buffer]); })
    .catch(function (e) { self.postMessage({ id: q.id, ok: false, err: String(e && e.message || e), status: e && e.status || 0 }); });
};
if (typeof module !== 'undefined') module.exports = { decode: decode, sample: sample, reader: reader, rangeOf: rangeOf, periods: periods, pickSet: pickSet, gaussLats: gaussLats, headOf: headOf, rowsFor: rowsFor, plainRows: plainRows, words: words, weigh: weigh, kindOf: kindOf, headAt: headAt, fallOf: fallOf };
