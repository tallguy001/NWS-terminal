/* radar-worker.js (v3.175.0): unpacks the pieces of a radar volume away from the page, for L2.recFar in app.js. BZ2 is app.js's own, word for word:
   change it there and copy it here (tests/check_static.cjs compares them). In: { id, u8 }, one piece of the live feed. Out: { id, out }, its
   records unpacked, in order; out is null when one would not unpack, and the page then tries itself. */
'use strict';
var BZ2 = (function () {
  var CRC = (function () { var t = new Uint32Array(256); for (var i = 0; i < 256; i++) { var c = i << 24; for (var j = 0; j < 8; j++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1; t[i] = c >>> 0; } return t; })();
  function Bits(u8) { this.b = u8; this.p = 0; this.bit = 0; }
  Bits.prototype.get = function (n) {   // n <= 24
    var v = 0;
    while (n > 0) {
      if (this.p >= this.b.length) throw new Error('bzip2: unexpected end of data');
      var avail = 8 - this.bit, take = Math.min(avail, n), cur = this.b[this.p];
      v = (v << take) | ((cur >> (avail - take)) & ((1 << take) - 1));
      this.bit += take; n -= take;
      if (this.bit === 8) { this.bit = 0; this.p++; }
    }
    return v >>> 0;
  };
  function decode(u8) {
    var br = new Bits(u8);
    if (br.get(8) !== 0x42 || br.get(8) !== 0x5a || br.get(8) !== 0x68) throw new Error('bzip2: bad header');
    var level = br.get(8) - 0x30; if (level < 1 || level > 9) throw new Error('bzip2: bad block size');
    var max = level * 100000, out = [], total = 0, tt = new Uint32Array(max);
    for (;;) {
      var h1 = br.get(24), h2 = br.get(24);
      if (h1 === 0x177245 && h2 === 0x385090) break;   // end of stream
      if (h1 !== 0x314159 || h2 !== 0x265359) throw new Error('bzip2: bad block header');
      br.get(16); br.get(16);   // block CRC
      if (br.get(1)) throw new Error('bzip2: randomised blocks are not supported');
      var orig = br.get(24);
      // symbol map
      var used = br.get(16), seqToUnseq = [];
      for (var i = 0; i < 16; i++) if (used & (0x8000 >> i)) { var w = br.get(16); for (var j = 0; j < 16; j++) if (w & (0x8000 >> j)) seqToUnseq.push(i * 16 + j); }
      var nInUse = seqToUnseq.length; if (!nInUse) throw new Error('bzip2: no symbols');
      var alphaSize = nInUse + 2, nGroups = br.get(3), nSel = br.get(15);
      if (nGroups < 2 || nGroups > 6) throw new Error('bzip2: bad group count');
      var mtfG = []; for (i = 0; i < nGroups; i++) mtfG.push(i);
      var sel = new Uint8Array(nSel);
      for (i = 0; i < nSel; i++) { var k = 0; while (br.get(1)) { k++; if (k >= nGroups) throw new Error('bzip2: bad selector'); } var v = mtfG[k]; mtfG.splice(k, 1); mtfG.unshift(v); sel[i] = v; }
      // Huffman tables
      var tables = [];
      for (var g = 0; g < nGroups; g++) {
        var len = new Uint8Array(alphaSize), cur = br.get(5);
        for (i = 0; i < alphaSize; i++) {
          for (;;) { if (cur < 1 || cur > 20) throw new Error('bzip2: bad code length'); if (!br.get(1)) break; cur += br.get(1) ? -1 : 1; }
          len[i] = cur;
        }
        var minL = 32, maxL = 0; for (i = 0; i < alphaSize; i++) { if (len[i] > maxL) maxL = len[i]; if (len[i] < minL) minL = len[i]; }
        // canonical decode tables: limit, base, perm (as in the reference implementation)
        var perm = [], pp = 0; for (var l = minL; l <= maxL; l++) for (i = 0; i < alphaSize; i++) if (len[i] === l) perm[pp++] = i;
        var base = new Int32Array(23), limit = new Int32Array(23);
        for (i = 0; i < alphaSize; i++) base[len[i] + 1]++;
        for (i = 1; i < 23; i++) base[i] += base[i - 1];
        var vec = 0;
        for (i = minL; i <= maxL; i++) { vec += base[i + 1] - base[i]; limit[i] = vec - 1; vec <<= 1; }
        for (i = minL + 1; i <= maxL; i++) base[i] = ((limit[i - 1] + 1) << 1) - base[i];
        tables.push({ minL: minL, maxL: maxL, perm: perm, base: base, limit: limit });
      }
      // MTF + RLE2 decode into tt
      var mtf = []; for (i = 0; i < 256; i++) mtf.push(i);
      var unzftab = new Int32Array(256), EOB = nInUse + 1, gIdx = -1, gLeft = 0, T = null, nblock = 0, runPos = 0, runAcc = 0;
      for (;;) {
        if (!gLeft) { gIdx++; if (gIdx >= nSel) throw new Error('bzip2: ran out of selectors'); T = tables[sel[gIdx]]; gLeft = 50; }
        gLeft--;
        var zn = T.minL, zvec = br.get(zn);
        while (zn <= 20 && zvec > T.limit[zn]) { zn++; zvec = (zvec << 1) | br.get(1); }
        if (zn > 20) throw new Error('bzip2: bad Huffman code');
        var sym = T.perm[zvec - T.base[zn]];
        if (sym === 0 || sym === 1) {   // RUNA / RUNB
          if (!runPos) { runPos = 1; runAcc = 0; }
          runAcc += (sym + 1) * runPos; runPos <<= 1;
          continue;
        }
        if (runPos) {
          var ch = seqToUnseq[mtf[0]]; unzftab[ch] += runAcc;
          if (nblock + runAcc > max) throw new Error('bzip2: block overflow');
          while (runAcc--) tt[nblock++] = ch;
          runPos = 0; runAcc = 0;
        }
        if (sym === EOB) break;
        var idx = sym - 1, val = mtf[idx]; mtf.splice(idx, 1); mtf.unshift(val);
        var c2 = seqToUnseq[val]; unzftab[c2]++;
        if (nblock >= max) throw new Error('bzip2: block overflow'); tt[nblock++] = c2;
      }
      if (orig >= nblock) throw new Error('bzip2: bad origin pointer');
      // inverse BWT
      var cftab = new Int32Array(257); for (i = 0; i < 256; i++) cftab[i + 1] = cftab[i] + unzftab[i];
      for (i = 0; i < nblock; i++) { var b = tt[i] & 0xff; tt[cftab[b]] |= i << 8; cftab[b]++; }
      var pos = tt[orig] >>> 8, block = new Uint8Array(nblock), bi = 0;
      for (i = 0; i < nblock; i++) { var e = tt[pos]; block[bi++] = e & 0xff; pos = e >>> 8; }
      // undo the initial run-length step (4 equal bytes followed by a count)
      var dec = new Uint8Array(nblock * 2 + 16), di = 0, last = -1, rl = 0;
      for (i = 0; i < nblock; i++) {
        var x = block[i];
        if (rl === 4) { if (di + x > dec.length) { var nd = new Uint8Array((di + x) * 2); nd.set(dec); dec = nd; } for (var r = 0; r < x; r++) dec[di++] = last; rl = 0; last = -1; continue; }
        if (x === last) rl++; else { rl = 1; last = x; }
        if (di >= dec.length) { var nd2 = new Uint8Array(dec.length * 2); nd2.set(dec); dec = nd2; }
        dec[di++] = x;
      }
      out.push(dec.subarray(0, di)); total += di;
      for (i = 0; i < nblock; i++) tt[i] = 0;
    }
    var res = new Uint8Array(total), o = 0; out.forEach(function (a) { res.set(a, o); o += a.length; });
    return res;
  }
  return { decode: decode };
})();
onmessage = function (ev) {
  var u8 = ev.data.u8, out = [], o = u8.length >= 4 && u8[0] === 0x41 && u8[1] === 0x52 && u8[2] === 0x32 && u8[3] === 0x56 ? 24 : 0, top = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  try {
    while (o + 4 <= u8.length) { var n = Math.abs(top.getInt32(o)); if (!n || o + 4 + n > u8.length) break; var r = u8.subarray(o + 4, o + 4 + n); o += 4 + n; out.push(r[0] === 0x42 && r[1] === 0x5A && r[2] === 0x68 ? BZ2.decode(r) : r.slice()); }
  } catch (e) { out = null; }
  postMessage({ id: ev.data.id, out: out }, out ? out.map(function (a) { return a.buffer; }) : []);
};
