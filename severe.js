/* ══════════════════════════════════════════════════════════════════
   SEVERE (v3.175.1): the severe weather portal, at #severe. One screen for the whole country's severe weather, and for one storm.

   Until now Severe live listed warnings on the US map, and following a storm left that map for a second screen. A warning lasts half an
   hour to an hour and a storm several, so a long-lived storm changed its name on the list every time it was warned again: on
   22 December 2026 one supercell carried 13 warnings from three offices over 272 miles. This screen is about storms.

     A storm     every warning message in the country (the NWS feed's own history, since 12 UTC) is read in order. A new tornado or severe
                 thunderstorm warning belongs to a storm already known when its stated position lies on that storm's own, carried on at its
                 stated motion (link, below). The storm keeps one number for the day, on the map, in the list and on the timeline.
     The map     one map from the country down to the street, turned by WebGL (MapLibre GL JS 6.23.1, BSD licence, kept in /vendor/ and
                 fetched only here). Far out it carries the national mosaic; close in, the nearest radar's own Level II sweeps, gate by
                 gate, drawn by the graphics chip (Polar, below) from the same reader and live feed Storm view uses (STORMV.make).
                 Reflectivity, velocity or both side by side; velocity as measured, or with the storm's own motion taken out.
     Sync        every marker, path and arrow is drawn at the time of the scan under it, at the place measured on that scan (SYNC, below).
                 The loop goes from scan to scan, every low sweep of the last hour; a radar whose feed stops hands over to the next.
     Time        the bar under the map runs from an hour back (or 3, or 6) to 45 minutes on. Drag it and the radar, the warnings, the
                 storms and the reports are all as they were at that minute; ahead of now, each storm is carried on at its warning's
                 motion, marked as an estimate. "Another day" replays any day of the past week the same way.
     The panel   Storms, ranked by danger; one storm's own page (time left, towns ahead with times, strength over the past hour, every
                 warning and report it has had, the warning's text); Just in, every new warning, upgrade and report in order; Outlook.

   Colours mean one thing each, as on the radar programs spotters use: red a tornado warning, amber a severe thunderstorm warning, green
   flash flooding, pink a snow squall, violet extreme wind, magenta an emergency, blue a discussion. Nothing else is coloured.
   The data comes through the modules that already read it: WARNG and ALDESK (warnings, watches, discussions, every 15 seconds), SEVL,
   NATRAD and HRMAP (radar), MRTRK (rotation and hail tracks). If WebGL is missing or the map cannot load, the earlier Severe live opens.
   ══════════════════════════════════════════════════════════════════ */
var SEVERE = (function () {
  'use strict';
  var MIN = 60000, HOUR = 36e5, DAY = 864e5, D2R = Math.PI / 180, MI = 69.05, R = Math.round;
  var API = 'https://api.weather.gov', IEM = 'https://mesonet.agron.iastate.edu', S3 = 'https://unidata-nexrad-level2.s3.amazonaws.com/';
  var KINDS = 'Tornado Warning,Severe Thunderstorm Warning,Flash Flood Warning,Extreme Wind Warning,Snow Squall Warning';
  var COL = { to: '#FF3B3B', em: '#FF4FFF', sv: '#FFB72B', ff: '#2FCB6A', sq: '#F472B6', ew: '#B794F6', md: '#38BDF8' };
  var LINKS = { to: 1, sv: 1, ew: 1 };
  var CMP = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  var LONG = { N: 'north', NNE: 'north-northeast', NE: 'northeast', ENE: 'east-northeast', E: 'east', ESE: 'east-southeast', SE: 'southeast', SSE: 'south-southeast', S: 'south', SSW: 'south-southwest', SW: 'southwest', WSW: 'west-southwest', W: 'west', WNW: 'west-northwest', NW: 'northwest', NNW: 'north-northwest' };

  /* ════ geometry: miles on a flat patch, good to a few parts in a thousand over a storm's path ════ */
  function miles(a, b) { var dy = (b[1] - a[1]) * MI, dx = (b[0] - a[0]) * MI * Math.cos((a[1] + b[1]) / 2 * D2R); return Math.sqrt(dx * dx + dy * dy); }
  function step(p, to, mi) { return [p[0] + mi * Math.sin(to * D2R) / (MI * Math.cos(p[1] * D2R)), p[1] + mi * Math.cos(to * D2R) / MI]; }
  function bearing(a, b) { var d = Math.atan2((b[0] - a[0]) * Math.cos((a[1] + b[1]) / 2 * D2R), b[1] - a[1]) / D2R; return (d + 360) % 360; }
  function dir(d) { return CMP[R(d / 22.5) % 16]; }
  function turn(a, b) { return Math.abs((a - b + 540) % 360 - 180); }
  function inRing(r, lo, la) { var c = false; for (var i = 0, j = r.length - 1; i < r.length; j = i++) { var a = r[i], b = r[j]; if ((a[1] > la) !== (b[1] > la) && lo < (b[0] - a[0]) * (la - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
  function inside(rings, lo, la) { var c = false; for (var i = 0; i < rings.length; i++) if (inRing(rings[i], lo, la)) c = !c; return c; }
  function toLine(l, p) {   // miles from p to a line of points
    if (l.length === 1) return miles(l[0], p); var best = 1e9, kx = MI * Math.cos(p[1] * D2R);
    for (var i = 1; i < l.length; i++) { var ax = (l[i - 1][0] - p[0]) * kx, ay = (l[i - 1][1] - p[1]) * MI, bx = (l[i][0] - p[0]) * kx, by = (l[i][1] - p[1]) * MI, dx = bx - ax, dy = by - ay, n = dx * dx + dy * dy, t = n ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / n)) : 0; best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy)); }
    return best;
  }
  function mid(l) {   // the middle of a line of points, along its length
    if (l.length === 1) return l[0]; var n = 0, i, d = []; for (i = 1; i < l.length; i++) { d.push(miles(l[i - 1], l[i])); n += d[i - 1]; } var h = n / 2;
    for (i = 0; i < d.length; i++) { if (h <= d[i]) { var f = d[i] ? h / d[i] : 0; return [l[i][0] + (l[i + 1][0] - l[i][0]) * f, l[i][1] + (l[i + 1][1] - l[i][1]) * f]; } h -= d[i]; } return l[l.length - 1];
  }
  function len(l) { var n = 0; for (var i = 1; i < l.length; i++) n += miles(l[i - 1], l[i]); return n; }
  function boxMid(b) { return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; }

  /* ════ warnings through time ════
     by[key]: one warning, { key, ph, ms: its messages oldest first, can: when it was cancelled, miss: when it left the live list }.
     A message is WARNG's own record of it. at(k, t): the message in force at t, or null. */
  function book() { return { by: {}, storms: [], own: {}, news: [], rev: 0 }; }
  function keyOf(v) { var m = /^\/O\.([A-Z]{3})\.([A-Z]{4})\.([A-Z]{2})\.W\.(\d{4})\./.exec(v || ''); return m ? { act: m[1], ph: m[3].toLowerCase(), key: (m[2] + '-' + m[3] + 'w-' + m[4]).toLowerCase() } : null; }
  function entry(B, key, ph) { return B.by[key] || (B.by[key] = { key: key, ph: ph, ms: [], can: null, miss: null }); }
  function put(B, w) {   // one message; the feed's copy of one the wire brought first takes its place
    var ph = w.key.split('-')[1].slice(0, 2), e = entry(B, w.key, ph), i; w.ph = ph;
    for (i = 0; i < e.ms.length; i++) if (Math.abs(e.ms[i].sent - w.sent) < 50000) { var old = e.ms[i]; if (old.id === w.id) return false; e.ms[i] = w; return !!old.wire !== !!w.wire; }
    e.ms.push(w); e.ms.sort(function (a, b) { return a.sent - b.sent; }); return true;
  }
  function take(B, f) {   // one alert of the NWS feed
    var p = f.properties || {}, k = keyOf(((p.parameters || {}).VTEC || [])[0]); if (!k) return false; var sent = Date.parse(p.sent || '');
    if (k.act === 'CAN' || (p.messageType === 'Cancel' && k.act !== 'EXP')) { var e = entry(B, k.key, k.ph); if (!e.can || sent > e.can) e.can = sent; return true; }
    var w = WARNG.one(f); return !!(w && w.end && put(B, w));
  }
  function endOf(e) { var l = e.ms[e.ms.length - 1], t = l.end; if (e.can && e.can > l.sent) t = Math.min(t, e.can); if (e.miss) t = Math.min(t, e.miss); return t; }   // part of a warning can be cancelled while the rest goes on: then a message of the same time follows
  function msgAt(e, t) { if (!e.ms.length || t < e.ms[0].sent || t >= endOf(e)) return null; for (var i = e.ms.length - 1; i >= 0; i--) if (e.ms[i].sent <= t) return e.ms[i].end > t ? e.ms[i] : null; return null; }

  /* ════ storms ════
     The messages in the order they were sent. A warning already known stays with its storm. A new one goes to the storm whose warnings (in force,
     or ended no more than 20 minutes ago) state a position that, carried on at its own motion to the new warning's time, is nearest: within 7
     miles, and 5 more for each hour carried, with directions that agree within 60 degrees. A storm that already has a warning of that kind in
     force for another quarter hour somewhere else is not the one (for a tornado warning: one in force or just ended more than 8 miles away):
     two tornado warnings side by side are two storms. A line of storms is given
     by several points; its middle has to agree too, so the stretches of one long line, each with its own warning, stay apart. */
  function link(B) {
    var M = [], storms = [], own = {}, start = {}; Object.keys(B.by).forEach(function (k) { var e = B.by[k]; if (LINKS[e.ph]) e.ms.forEach(function (w) { M.push(w); }); }); M.sort(function (a, b) { return a.sent - b.sent || (a.key < b.key ? -1 : 1); });
    M.forEach(function (w) {
      var m = w.mot, best = null;
      if (!own[w.key] && m && m.pts.length) storms.forEach(function (s) {
        if (s.end < w.sent - 20 * MIN) return; var mine = pts(w), got = null;
        for (var i = 0; i < s.keys.length; i++) {
          var l = s.last[s.keys[i]], left = s.ends[s.keys[i]] - w.sent; if (!l || !l.mot || left < -20 * MIN || w.sent - l.sent > 50 * MIN) continue;
          var dt = ((m.at || w.sent) - (l.mot.at || l.sent)) / HOUR; if (dt < -0.35 || (m.kt > 8 && l.mot.kt > 8 && turn(m.to, l.mot.to) > 60)) continue;
          var on = pts(l).map(function (p) { return l.mot.kt ? step(p, l.mot.to, l.mot.mph * dt) : p; }), d = Math.min(Math.min.apply(0, mine.map(function (p) { return toLine(on, p); })), Math.min.apply(0, on.map(function (p) { return toLine(mine, p); }))), apart = miles(mid(on), mid(mine));
          if (l.ph === w.ph && (w.ph === 'to' ? left > -10 * MIN && d > 8 : left > 15 * MIN && (d > 5 || apart > 12))) return;   // that storm already has one of these, somewhere else
          if (d > (on.length > 1 && mine.length === 1 ? 5 : 7 + 5 * Math.abs(dt)) || apart > 12 + 0.25 * (len(on) + len(mine))) continue;   // too far, or the far end of a long line
          if (!got || d + apart / 10 < got) got = d + apart / 10;
        }
        if (got != null && (!best || got < best.d)) best = { d: got, s: s };
      });
      var s = own[w.key] || (best && best.s); if (!s) { s = { id: w.key, num: 0, keys: [], ends: {}, last: {}, t0: w.sent, end: 0 }; storms.push(s); s.num = storms.length; }
      if (!own[w.key]) { own[w.key] = s; s.keys.push(w.key); }
      s.ends[w.key] = Math.min(w.end, endOf(B.by[w.key])); s.end = Math.max.apply(0, s.keys.map(function (k) { return s.ends[k]; })); s.last[w.key] = w;
    });
    storms.forEach(function (s) { s.nodes = nodes(B, s); });
    B.storms = storms; B.own = own; B.news = null; B.rev++; return B;
  }
  function pts(w) { return w.mot ? w.mot.pts.map(function (p) { return [p[0], p[1]]; }) : []; }
  /* s.spots[key]: every position one warning's messages state, each once, oldest first. s.nodes: the storm's path, from all of them: the
     tornado warning's when two give one for the same few minutes; a spot the storm could not have reached (over 95 mph from the one before)
     is another part of a line of storms, and is left out. */
  function nodes(B, s) {
    var all = []; s.spots = {};
    s.keys.forEach(function (k) { var l = s.spots[k] = [];
      B.by[k].ms.forEach(function (w) { if (!w.mot || !w.mot.pts.length) return; var n = { at: w.mot.at || w.sent, sent: w.sent, p: mid(pts(w)), line: pts(w), to: w.mot.to, mph: w.mot.kt ? w.mot.kt * 1.15078 : 0, key: k, tor: w.ph === 'to' }, o = l[l.length - 1];
        if (o && n.at - o.at < MIN) l[l.length - 1] = n; else l.push(n); });
      all = all.concat(l); });
    all.sort(function (a, b) { return a.at - b.at || b.tor - a.tor; }); var out = [];
    all.forEach(function (n) {
      var l = out[out.length - 1]; if (!l) { out.push(n); return; } var dt = n.at - l.at;
      if (dt < 3 * MIN) { if (n.tor && !l.tor) out[out.length - 1] = n; return; }
      if (miles(l.p, n.p) > 6 + 95 * dt / HOUR && !n.tor) return; out.push(n);
    });
    return out;
  }
  /* A storm's spot at time t, by one of its warnings (key) or by its whole path: between two stated positions, on the line joining them; after
     the last, carried on at the stated motion. */
  function posAt(s, t, key) {
    var N = (key && s.spots[key] && s.spots[key].length ? s.spots[key] : s.nodes), i, a = null, b = null; if (!N.length) return null;
    for (i = 0; i < N.length; i++) { if (N[i].at <= t) a = N[i]; else { b = N[i]; break; } }
    if (!a) return { p: N[0].mph && N[0].at - t < 40 * MIN ? step(N[0].p, N[0].to, -N[0].mph * (N[0].at - t) / HOUR) : N[0].p, n: N[0] };
    if (b && b.at - a.at < 75 * MIN) { var f = (t - a.at) / (b.at - a.at); return { p: [a.p[0] + (b.p[0] - a.p[0]) * f, a.p[1] + (b.p[1] - a.p[1]) * f], n: a }; }
    return { p: a.mph ? step(a.p, a.to, a.mph * Math.min(t - a.at, 3 * HOUR) / HOUR) : a.p, n: a };
  }

  /* ════ what a warning says, in a few words ════ */
  function threat(w) {
    var o = { col: COL[w.ph] || '#fff', icon: w.ph, big: false, head: w.ev, sure: false }, seen = /OBSERVED/.test(w.tor || '');
    if (w.ph === 'to') { o.head = w.tdt === 'CATASTROPHIC' ? 'Tornado emergency' : w.tdt === 'CONSIDERABLE' ? 'Dangerous tornado' : seen ? 'Confirmed tornado' : 'Tornado, radar indicated'; o.sure = seen || !!w.tdt; o.big = !!w.tdt; if (w.tdt === 'CATASTROPHIC') o.col = COL.em; }
    else if (w.ph === 'sv') { o.head = w.sdt === 'DESTRUCTIVE' ? 'Destructive storm' : w.sdt === 'CONSIDERABLE' ? 'Severe storm, considerable damage' : 'Severe storm'; o.big = w.sdt === 'DESTRUCTIVE'; o.sure = !!w.sdt; }
    else if (w.ph === 'ff') { o.head = w.fdt === 'CATASTROPHIC' ? 'Flash flood emergency' : w.fdt === 'CONSIDERABLE' ? 'Flash flood, considerable damage' : 'Flash flood'; o.big = w.fdt === 'CATASTROPHIC'; o.sure = !!w.fdt; if (o.big) o.col = COL.em; }
    else if (w.ph === 'ew') o.head = 'Extreme wind'; else if (w.ph === 'sq') o.head = 'Snow squall';
    return o;
  }
  function hailIn(w) { return w.hail > 0 ? w.hail : 0; }
  function gustMph(w) { var m = /(\d+)/.exec(w.gust || ''); return m ? +m[1] : 0; }
  function tagLine(w) { var o = [], h = hailIn(w), g = gustMph(w); if (h) o.push(inch(h) + ' hail'); if (g) o.push(g + ' mph wind'); return o; }
  function inch(v) { return (v % 1 ? v.toFixed(2).replace(/0$/, '') : v.toFixed(0)) + '-inch'; }

  /* ════ the country at time t ════
     One item for each storm with a warning in force, and one for each warning that is not a storm's (flash floods, squalls). */
  function items(B, t) {
    var out = [], done = {};
    B.storms.forEach(function (s) {
      var act = []; s.keys.forEach(function (k) { var w = msgAt(B.by[k], t); if (w) { act.push(w); done[k] = 1; } }); if (!act.length) return;
      act.sort(function (a, b) { return SEVL._rankOf(b) - SEVL._rankOf(a) || b.sent - a.sent; }); var w = act[0], q = posAt(s, t, w.key), rs = act.map(function (x) { return x.sent; });
      out.push({ id: s.id, s: s, num: B.sure === false ? 0 : s.num, act: act, w: w, rank: SEVL._rankOf(w), p: q ? q.p : boxMid(w.b), n: q ? q.n : null, to: q ? q.n.to : null, mph: q ? q.n.mph : 0, end: Math.max.apply(0, act.map(function (x) { return x.end; })), last: Math.max.apply(0, rs) });
    });
    Object.keys(B.by).forEach(function (k) { var e = B.by[k]; if (done[k] || B.own[k]) return; var w = msgAt(e, t); if (!w) return; out.push({ id: k, s: null, num: 0, act: [w], w: w, rank: SEVL._rankOf(w), p: w.mot && w.mot.pts.length ? mid(pts(w)) : boxMid(w.b), n: null, to: w.mot && w.mot.kt ? w.mot.to : null, mph: w.mot ? w.mot.mph : 0, end: w.end, last: w.sent }); });
    out.sort(function (a, b) { return b.rank - a.rank || b.w.issued - a.w.issued || (a.id < b.id ? -1 : 1); }); return out;
  }
  /* When the storm reaches a spot: the hours for its line (or point), moved at its motion, to pass over it. Miles off the track when it misses. */
  function reach(it, lo, la) {
    if (it.to == null || it.mph < 3) return null; var k = MI * Math.cos(it.p[1] * D2R), ux = Math.sin(it.to * D2R), uy = Math.cos(it.to * D2R), x = (lo - it.p[0]) * k, y = (la - it.p[1]) * MI, along = x * ux + y * uy, off = x * uy - y * ux;   // off: positive to the right of the track
    var L = it.L || (it.n && it.n.line.length > 1 ? it.n.line : null);
    if (L) {   // a line of storms: where the line crosses this spot's own strip
      var m = it.L ? it.p : it.n.p, best = null; for (var i = 1; i < L.length; i++) { var q = [L[i - 1], L[i]].map(function (p) { var a = (p[0] - m[0]) * k, b = (p[1] - m[1]) * MI; return [a * ux + b * uy, a * uy - b * ux]; }), lo2 = Math.min(q[0][1], q[1][1]), hi2 = Math.max(q[0][1], q[1][1]);
        if (off < lo2 || off > hi2 || hi2 - lo2 < 0.05) continue; var f = (off - q[0][1]) / (q[1][1] - q[0][1]), al = q[0][0] + (q[1][0] - q[0][0]) * f; if (best == null || al > best) best = al; }
      if (best != null) return { mi: along - best, off: 0, min: (along - best) / it.mph * 60, side: '' };
      var ends = [L[0], L[L.length - 1]].map(function (p) { var a = (p[0] - m[0]) * k, b = (p[1] - m[1]) * MI; return [a * ux + b * uy, a * uy - b * ux]; }), e = Math.abs(off - ends[0][1]) < Math.abs(off - ends[1][1]) ? ends[0] : ends[1]; along -= e[0]; off -= e[1];
    }
    return { mi: along, off: Math.abs(off), min: along / it.mph * 60, side: dir((it.to + (off > 0 ? -90 : 90) + 360) % 360) };   // side: which way the storm passes, seen from the spot
  }

  /* ════ the screen's state ════ */
  var LAY = { lsr: true, watch: true, md: true, otlk: false, cells: false, trk: true, ltg: true, obs: false, fronts: false, places: true, smooth: false, srv: true };
  var S = { on: false, sel: '', tab: 'storms', t: null, asof: null, back: 60, play: null, prod: 'REF', both: false, free: false, only: '', snd: false, lay: {}, pin: null, seen: 0, old: false, text: false };
  (function () { var sv = {}; try { sv = JSON.parse(lsGet('sevp', '{}')) || {}; } catch (e) { sv = {}; } Object.keys(LAY).forEach(function (k) { S.lay[k] = sv.lay && typeof sv.lay[k] === 'boolean' ? sv.lay[k] : LAY[k]; }); if (sv.prod === 'VEL') S.prod = 'VEL'; S.both = !!sv.both; S.snd = !!sv.snd; })();
  function save() { lsSet('sevp', JSON.stringify({ lay: S.lay, prod: S.prod, both: S.both, snd: S.snd })); }
  function now() { return S.asof || Date.now(); }
  function T() { return S.t == null ? now() : S.t; }
  function live() { return S.t == null && !S.asof; }
  var B = book(), D = { ready: false, err: '', from: 0, to: 0, lsr: [], lsrKey: '', lsrAt: 0, md: [], watch: [], cells: null, otlk: null, otlkAt: 0, places: null, grid: null, geo: null, obs: null, obsAt: 0, fronts: null, frontsAt: 0, ltg: null, mine: [], mineSig: '', err2: {} };

  /* ════ the warnings of the day ════ */
  function dayStart(t) { var d = Math.floor((t - 12 * HOUR) / DAY) * DAY + 12 * HOUR; return t - d < 6 * HOUR ? d - DAY : d; }   // 12 UTC, the day the Storm Prediction Center counts by; yesterday's until 18 UTC, so a storm that ran overnight keeps its number
  function iso(t) { return new Date(t).toISOString().slice(0, 19) + 'Z'; }
  function messages(a, b) {   // every message between two times, 500 to a page
    var url = API + '/alerts?status=actual&limit=500&event=' + encodeURIComponent(KINDS) + '&start=' + iso(a) + '&end=' + iso(b), out = [];
    var go = function (u, n) { return netFetch(u, { headers: { Accept: 'application/geo+json' } }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (j) { if (!j || !Array.isArray(j.features)) throw new Error('no list'); out = out.concat(j.features); var nx = j.pagination && j.pagination.next; return nx && j.features.length && n < 9 ? go(nx, n + 1) : out; }); };
    return go(url, 0);
  }
  var hseq = 0;
  function loadDay() {
    var my = ++hseq, end = now(), from = dayStart(end); if (S.asof || D.from !== from) D.ready = false; D.err = '';
    return messages(from, S.asof ? end + 2 * HOUR : end + 5 * MIN).then(function (fs) { if (my !== hseq) return; if (S.asof || D.from !== from) B = book(); fs.forEach(function (f) { take(B, f); }); D.from = from; D.to = end; D.ready = true; D.tries = 0; if (!S.asof) liveIn(); relink(); })
      .catch(function (e) { if (my !== hseq) return; D.err = (e && e.message) || 'no answer'; if (!S.asof) { liveIn(); relink(); } setTimeout(function () { if (S.on && my === hseq && !D.ready) loadDay(); }, [2000, 5000, 12000, 20000][Math.min(3, D.tries || 0)]); D.tries = (D.tries || 0) + 1; });   // asked again soon: until it is in, the storms have no numbers
  }
  /* the warnings in force now, from the shared reader: new messages go in; one that is not on two looks running, before its time, is over */
  function liveIn() {
    if (S.asof) return false; var l = SEVL._S.d.warn; if (!l) return false; var ch = false, here = {}, t = Date.now();
    l.forEach(function (w) { here[w.key] = 1; if (put(B, w)) ch = true; var e = B.by[w.key]; if (e && (e.miss || e.gone)) { if (e.miss) ch = true; e.miss = e.gone = null; } });
    if (t - (SEVL._S.at.warn || 0) < 30000) Object.keys(B.by).forEach(function (k) { var e = B.by[k]; if (here[k] || !e.ms.length || e.miss || endOf(e) <= t ) return; if (!e.gone) e.gone = t; else if (t - e.gone > 11000) { e.miss = e.gone; ch = true; } });
    return ch;
  }
  function relink() { B.sure = D.ready; link(B); soonSync();   // no storm is numbered until the whole day is in: the numbers never change after that
    memo = {}; news(); changed(); }

  /* ════ reports, watches, discussions, the outlook ════ */
  function getJ(u) { return netFetch(px(u)).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }); }
  function loadLsr(force) {
    var b = now(), a = b - Math.max(S.back * MIN, 0) - 2 * HOUR; if (S.asof) b += 0; var key = S.asof + '|' + S.back; if (!force && key === D.lsrKey && (S.asof || Date.now() - D.lsrAt < 110000)) return; D.lsrKey = key; D.lsrAt = Date.now();
    var from = Math.min(a, dayStart(b)), z = function (x) { return new Date(x).toISOString().slice(0, 16) + 'Z'; };
    getJ(IEM + '/geojson/lsr.geojson?sts=' + z(from) + '&ets=' + z(b + MIN)).then(function (j) {
      if (key !== D.lsrKey) return; var seen = {}; D.lsr = (j.features || []).map(function (f) { var p = f.properties || {}, k = SEVL._lsrKind(String(p.typetext || '').toUpperCase()); if (!k || !isFinite(+p.lat)) return null;
        return { la: +p.lat, lo: +p.lon, k: k, text: p.typetext || '', mag: p.magnitude, unit: p.unit || '', city: p.city || '', st: p.st || p.state || '', remark: p.remark || '', src: p.source || '', t: Date.parse(p.valid) || 0 }; }).filter(function (r) { if (!r) return false; var id = [r.t, r.text, r.la.toFixed(2), r.lo.toFixed(2), r.mag, r.remark.slice(0, 60)].join('|'); if (seen[id]) return false; seen[id] = 1; return true; }).sort(function (x, y) { return y.t - x.t; });
      D.err2.lsr = ''; news(); changed();
    }).catch(function (e) { D.lsrAt = 0; D.err2.lsr = (e && e.message) || 'no answer'; });
  }
  function loadOutlook() {
    if (Date.now() - D.otlkAt < 10 * MIN) return; D.otlkAt = Date.now();
    getJ('https://www.spc.noaa.gov/products/outlook/day1otlk_cat.nolyr.geojson').then(function (j) { if (!j || !j.features || !j.features.length) throw new Error('empty'); D.otlk = j; D.err2.otlk = ''; changed(); }).catch(function (e) { D.otlkAt = Date.now() - 9 * MIN; D.err2.otlk = (e && e.message) || 'no answer'; panel(); });
  }
  var CAT = { TSTM: ['Thunderstorms', '#55BB55'], MRGL: ['Marginal', '#66A366'], SLGT: ['Slight', '#F6F67F'], ENH: ['Enhanced', '#E6C27F'], MDT: ['Moderate', '#E67F7F'], HIGH: ['High', '#FF66FF'] }, CATN = ['TSTM', 'MRGL', 'SLGT', 'ENH', 'MDT', 'HIGH'];

  /* ════ places ════ */
  function loadGround() {
    return Promise.all([D.places ? null : usPlaces(), D.geo ? null : REGMAP.geo()]).then(function (r) {
      if (r[0] && r[0].places) { D.places = r[0].places; D.grid = {}; D.places.forEach(function (c) { var k = Math.floor(c[1] * 2) + ':' + Math.floor(c[2] * 2); (D.grid[k] || (D.grid[k] = [])).push(c); }); }
      if (r[1]) D.geo = r[1];
    });
  }
  function around(p, mi) {   // the places within mi miles of a spot, with how far, nearest first
    if (!D.grid) return []; var out = [], dy = mi / MI, dx = dy / Math.cos(p[1] * D2R);
    for (var i = Math.floor((p[1] - dy) * 2); i <= Math.floor((p[1] + dy) * 2); i++) for (var j = Math.floor((p[0] - dx) * 2); j <= Math.floor((p[0] + dx) * 2); j++) (D.grid[i + ':' + j] || []).forEach(function (c) { var d = miles(p, [c[2], c[1]]); if (d <= mi) out.push([d, c]); });
    return out.sort(function (a, b) { return a[0] - b[0]; });
  }
  var ST = { '01': 'AL', '02': 'AK', '04': 'AZ', '05': 'AR', '06': 'CA', '08': 'CO', '09': 'CT', '10': 'DE', '11': 'DC', '12': 'FL', '13': 'GA', '15': 'HI', '16': 'ID', '17': 'IL', '18': 'IN', '19': 'IA', '20': 'KS', '21': 'KY', '22': 'LA', '23': 'ME', '24': 'MD', '25': 'MA', '26': 'MI', '27': 'MN', '28': 'MS', '29': 'MO', '30': 'MT', '31': 'NE', '32': 'NV', '33': 'NH', '34': 'NJ', '35': 'NM', '36': 'NY', '37': 'NC', '38': 'ND', '39': 'OH', '40': 'OK', '41': 'OR', '42': 'PA', '44': 'RI', '45': 'SC', '46': 'SD', '47': 'TN', '48': 'TX', '49': 'UT', '50': 'VT', '51': 'VA', '53': 'WA', '54': 'WV', '55': 'WI', '56': 'WY', '72': 'PR' };
  function stateOf(c) {   // the state a place on the list is in, worked out once
    if (c.st != null) return c.st; if (!D.geo) return ''; var g = D.geo, lo = c[2], la = c[1], hit = '';
    for (var i = 0; i < g.states.length && !hit; i++) { var s = g.states[i]; if (lo < s.b[0] || lo > s.b[2] || la < s.b[1] || la > s.b[3]) continue; var on = false;
      s.rings.forEach(function (ring) { var px0 = null, py0 = null, fx = null, fy = null, edge = function (x1, y1, x2, y2) { if ((y1 > la) !== (y2 > la) && lo < (x2 - x1) * (la - y1) / (y2 - y1) + x1) on = !on; };
        ring.forEach(function (ai) { var a = g.arcs[ai < 0 ? ~ai : ai].pts, n = a.length / 2; for (var k = 0; k < n; k++) { var q = ai < 0 ? n - 1 - k : k, x = a[q * 2], y = a[q * 2 + 1]; if (px0 != null) edge(px0, py0, x, y); else { fx = x; fy = y; } px0 = x; py0 = y; } }); if (px0 != null) edge(px0, py0, fx, fy); });
      if (on) hit = ST[s.id] || ''; }
    return (c.st = hit);
  }
  function full(c) { var s = stateOf(c); return c[0] + (s ? ', ' + s : ''); }
  /* the town that places a spot best: a real town close by, before a bigger one further off */
  function townFor(p) { var l = around(p, 32), best = null, bs = 1e9; l.forEach(function (x) { var c = x[1], sc = x[0] + (c[3] >= 20 ? 0 : c[3] >= 5 ? 2 : c[3] >= 1 ? 5 : c[3] >= 0.3 ? 9 : 16); if (sc < bs) { bs = sc; best = x; } }); return best; }
  function where(p) { var b = townFor(p); if (!b) return ''; var c = b[1], d = b[0]; return d < (c[3] >= 50 ? 4 : 1.8) ? 'Over ' + full(c) : R(d) + ' mi ' + dir(bearing([c[2], c[1]], p)) + ' of ' + full(c); }
  function nearName(p) { var b = townFor(p); return b ? full(b[1]) : ''; }

  /* ════ the towns ahead of a storm ════
     The places its warning names, and the towns of 300 people or more inside the warning, that its track reaches before the warning ends; the
     forecast office's own time is used where the warning gives one ("will be near Coweta around 815 PM"). */
  function ahead(it, t) {
    if (it._ahead && it._ahead.t === t) return it._ahead.v; var out = [], seen = {}, w = it.w, left = (it.end - t) / MIN; if (!D.places) return out;
    var said = {}; it.act.forEach(function (x) { STORMV._t.named(x).forEach(function (n) { var at = n.at; if (at != null) at += R((x.sent - at) / DAY) * DAY; var k = n.name.toLowerCase(); if (!said[k] || (at != null && said[k] === true)) said[k] = at != null ? at : true; }); });
    var also = []; out.also = also; var b = w.b, c0 = boxMid(b), rad = miles([b[0], b[1]], [b[2], b[3]]) / 2 + 6, rings = w.rings;
    around(c0, Math.min(rad, 90)).forEach(function (x) {
      var c = x[1], k = c[0].toLowerCase(), at = said[k], isIn = inside(rings, c[2], c[1]); if (seen[k] || (!at && (!isIn || c[3] < 0.3))) return; if (at && !isIn && x[0] > rad) return;
      var r = reach(it, c[2], c[1]), eta = typeof at === 'number' ? (at - t) / MIN : null; if (eta != null && (eta < -4 || eta > left + 12)) return;
      if (eta == null) { if (!r || r.off > 6 || r.mi < -1.5) { if (isIn && (!r || r.mi > -4)) also.push(c); return; } eta = Math.max(0, r.min); if (eta > left + 6) { if (isIn) also.push(c); return; } }   // inside the warning but off the track: named, without a time
      seen[k] = 1; out.push({ name: c[0], lo: c[2], la: c[1], pop: c[3], eta: Math.max(0, R(eta)), nws: typeof at === 'number' });
    });
    out.sort(function (a, c) { return a.eta - c.eta || c.pop - a.pop; });
    if (out.length > 9) { var cut = out.slice().sort(function (a, c) { return (c.nws - a.nws) || c.pop - a.pop; })[8]; out = out.filter(function (x) { return x.nws || x.pop >= cut.pop; }).slice(0, 9); }
    also.sort(function (a, c) { return c[3] - a[3]; }); out.also = also.map(function (c) { return c[0]; }).filter(function (n, i, l) { return l.indexOf(n) === i; }); it._ahead = { t: t, v: out }; return out;
  }
  function people(w) { if (w._pop != null) return w._pop; if (!D.places) return null; var c = boxMid(w.b), n = 0; around(c, miles([w.b[0], w.b[1]], [w.b[2], w.b[3]]) / 2 + 1).forEach(function (x) { if (inside(w.rings, x[1][2], x[1][1])) n += x[1][3]; }); return (w._pop = n * 1000); }
  function round2(n) { if (n < 1000) return String(R(n / 10) * 10); var p = Math.pow(10, Math.floor(Math.log(n) / Math.LN10) - 1); return (R(n / p) * p).toLocaleString('en-US'); }

  /* ════ the list at a time, kept while nothing changes ════ */
  var memo = {};
  function at(t) { var k = Math.floor(t / 5000); if (memo.k === k && memo.rev === B.rev) return memo.v; memo = { k: k, rev: B.rev, v: items(B, t).map(function (it) { return settle(it, t); }) }; return memo.v; }
  function find(id, t) { var l = at(t == null ? T() : t); for (var i = 0; i < l.length; i++) if (l[i].id === id || l[i].act.some(function (w) { return w.key === id; })) return l[i]; return null; }
  function stormOf(id) { for (var i = 0; i < B.storms.length; i++) if (B.storms[i].id === id || B.storms[i].keys.indexOf(id) >= 0) return B.storms[i]; return null; }
  function gone(id) {   // a storm no warning holds any more: its last one, for its page
    var s = stormOf(id), k = s ? s.keys[s.keys.length - 1] : id, e = B.by[k]; if (!e || !e.ms.length) return null; var w = e.ms[e.ms.length - 1], q = s ? spotAt(s, Math.min(T(), endOf(e) + 20 * MIN), k) : null;
    return { id: s ? s.id : k, s: s, num: s ? s.num : 0, act: [w], w: w, rank: 0, p: q ? q.p : boxMid(w.b), n: q ? q.n : null, to: q ? q.n.to : null, mph: q ? q.n.mph : 0, end: endOf(e), last: w.sent, over: true };
  }

  /* ════ what happened, in order ════ every new warning, each time one got worse, each cancellation, report, watch and discussion */
  function news() {
    var out = [];
    Object.keys(B.by).forEach(function (k) {
      var e = B.by[k], s = B.own[k], prev = 0, was = null;
      e.ms.forEach(function (w, i) {
        var rk = SEVL._rankOf(w), th = threat(w), new1 = i === 0 && (w.act === 'NEW' || !w.upd), worse = i > 0 && rk > prev + 4;
        if (new1 || worse) out.push({ t: w.sent, kind: w.ph, up: !new1, rank: rk, col: th.col, head: new1 ? th.head : th.head + ' (was ' + threat(was).head.toLowerCase() + ')', id: s ? s.id : k, num: s && D.ready ? s.num : 0, first: !!(s && s.keys[0] === k), w: w, p: w.mot && w.mot.pts.length ? mid(pts(w)) : boxMid(w.b) });
        prev = Math.max(prev, rk); was = w;
      });
      if (e.can && e.ms.length && e.can > e.ms[e.ms.length - 1].sent && e.can < e.ms[e.ms.length - 1].end) { var l = e.ms[e.ms.length - 1]; out.push({ t: e.can, kind: l.ph, end: true, rank: 0, col: '#8FA1B8', head: l.ev + ' cancelled', id: s ? s.id : k, num: s ? s.num : 0, w: l, p: l.mot && l.mot.pts.length ? mid(pts(l)) : boxMid(l.b) }); }
    });
    D.lsr.forEach(function (r) { out.push({ t: r.t, kind: 'lsr', rank: r.k[1] === 'T' ? 80 : r.k[1] === 'H' ? 20 + 8 * (+r.mag || 0) : 20, col: r.k[2], r: r, head: lsrHead(r), p: [r.lo, r.la] }); });
    out.sort(function (a, b) { return b.t - a.t || b.rank - a.rank; }); B.news = out; return out;
  }
  function lsrHead(r) { var n = r.text.charAt(0) + r.text.slice(1).toLowerCase().replace(/tstm/g, 'thunderstorm').replace(/\bwnd\b/g, 'wind').replace(/\bgst\b/g, 'gust').replace(/\bdmg\b/g, 'damage'); n = n.replace(/^Tstm/, 'Thunderstorm'); if (r.mag == null || r.mag === '' || !+r.mag) return n; return r.k[1] === 'H' ? inch(+r.mag) + ' hail' : n + ', ' + R(+r.mag) + ' ' + (r.unit || 'mph').toLowerCase(); }
  function reportsFor(it) {   // the reports this storm made: within 15 miles of where it was at that minute
    var s = it.s, out = []; D.lsr.forEach(function (r) { if (r.t > T() + MIN) return; if (!s) { if (inside(it.w.rings, r.lo, r.la) && r.t > it.w.issued - 20 * MIN) out.push(r); return; } if (r.t < s.t0 - 20 * MIN || r.t > s.end + 10 * MIN) return; var q = posAt(s, r.t); if (!q) return; var d = q.n.line.length > 1 ? toLine(q.n.line.map(function (p) { return [p[0] + q.p[0] - q.n.p[0], p[1] + q.p[1] - q.n.p[1]]; }), [r.lo, r.la]) : miles(q.p, [r.lo, r.la]); if (d < (q.n.line.length > 1 ? 9 : 14)) out.push(r); });
    return out;
  }

  /* ════ times: a storm's in its own zone, as its warning gives them; the rest in this device's ════ */
  var DZ = null;
  function devZone(t) { if (DZ && Math.abs(DZ.at - t) < 6 * HOUR) return DZ; var ab = ''; try { new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' }).formatToParts(new Date(t)).forEach(function (p) { if (p.type === 'timeZoneName') ab = p.value; }); } catch (e) { /* no name, just the time */ } return (DZ = { at: t, ab: ab, off: -new Date(t).getTimezoneOffset() / 60 }); }
  function hm(t, z, bare) { z = z || devZone(t); var d = new Date(t + z.off * HOUR), h = d.getUTCHours(), m = d.getUTCMinutes(); return ((h + 11) % 12 + 1) + ':' + (m < 10 ? '0' : '') + m + (bare === 2 ? '' : (h < 12 ? ' AM' : ' PM')) + (bare || !z.ab ? '' : ' ' + z.ab); }
  function dayName(t, z, brief) { z = z || devZone(t); return new Date(t + z.off * HOUR).toLocaleDateString('en-US', { weekday: brief ? 'short' : 'long', month: brief ? 'short' : 'long', day: 'numeric', timeZone: 'UTC' }); }
  function mins(m) { m = R(m); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + m % 60 + ' min' : ''); }
  function since(ms) { var m = Math.floor(ms / MIN); return m < 1 ? 'just now' : mins(m) + ' ago'; }

  /* ════ RADAR, far out: the national mosaic ════
     NOAA's quality-controlled mosaic (NATRAD's faster one: a picture every two minutes, the last two hours kept), and the Iowa Environmental
     Mesonet's five-minute mosaic for anything older. Both come as pictures in their own colours; each tile is turned back into dBZ by its
     source's own colour scale and painted in this app's radar colours, so the two agree with each other and with the single radars close in.
     SCALE: each source's colours to 74.5 dBZ, every half: NOAA's from -25, the other's from 5. NOAA's are the ones its pictures use, which are not its legend's from 40 dBZ up:
     read off 60 pictures of 23 December 2026 and checked against the other mosaic (v3.175.0; by the legend's, 45 dBZ and more came out as holes). */
  var SCALE = { og: '8d817f8e837b8f847690867291876d928969928b65938c60948e5c958f579691539994589c985d9f9b62a29e66a5a26ba8a570aba875aeac7ab1af7fb4b284b6b688b9b98dbcbd92bfc097c2c39cc5c7a1c8caa5cbcdaaced1afd1d4b4ced1b4cbceb4c8cbb4c5c8b4c2c6b4bec3b4bbc0b4b8bdb4b5bab4b2b7b4afb4b5acb1b5a9aeb5a6abb5a2a8b59fa6b59ca3b599a0b5969db5939ab58e96b48993b2858fb1808cb07b88ae7684ad7181ac6d7dab687aa96376a86074a75d71a6596fa5566ca4536aa45068a34d65a24963a14660a0435e9f4666a4486ea94b76ad4e7eb25086b7538dbc5695c1599dc55ba5ca5eadcf5db1ca5cb5c65ab9c259bdbd58c2b857c6b456cab054ceab53d2a652d6a24bd69444d6863ed67737d66930d65b29d64d22d63f1cd63015d6220ed6140ece140dc6130dbf120db7120caf120ca7110c9f100c98100b90100b880f0b840e0b800e0a7b0d0a770d0a730c0a6f0b0a6b0b09660a09620a095e09226b083a78075386066b930584a0049dad04b5ba03cec802e6d501ffe200ffdd00ffd800ffd300ffce00ffca00ffc500ffc000ffbb00ffb600ffb100ff9f00ff8e00ff7c00ff6a00ff5800ff4700ff3500ff2300ff1200ff0000f70000ef0000e80000e00000d80000d00000c80000c10000b90000b10000b91a1ac13333c84c4cd06666d88080e09999e8b2b2efccccf7e6e6ffffffffe6ffffccffffb2ffff99ffff80ffff66ffff4cffff33ffff1affff00fff800fdf000fbe900f9e200f7db00f5d400f3cc00f1c500efbe00edb600ebaf00e9a800e7a100e59a00e39200e18b00df8400dd7c00db7500d9',
                iem: '6376a85f73a75b70a6576da44f67a24b64a14761a0435e9f415b9e4361a24568a6486faa4a76ae4d7db24f84b6518bbb5699c3599fc75ba6cb5eadcf60b4d462bbd865c2dc67c9e06ad0e46fd6e868d6d759d6b352d6a24bd69043d67e3cd66d35d65b11d51811d11710cd1710c81610c4160fbc150fb7140eb3140eaf130eab130da6120da2120d9e110c99110c95100c91100b880f0b840e0a800e0a7c0d0a770d09730c096f0c096b0b08660b08620a095e09327308467d085b88076f9207849d0698a806adb205c1bd05d6c704ead204ffe200ffd800ffd300ffce00ffc900ffc400ffc000ffbb00ffb600ffb100ffac00ffa700ffa200ff9900ff9400ff8f00ff8a00ff8500ff8000ff0000f80000f10000ea0000e30000d50000cd0000c60000bf0000b80000b10000aa0000a300009b00009400008d00007f0000780000710000fffffffff5ffffeaffffdfffffd4ffffc9ffffbeffffb3ffff9dffff92ffff75fffc6bfdf960faf656f7f34bf4f040f1ed36efea2bece720e9e10be3b200ffac00fca400f79b00f49300ef8800ea8300e87900e27200dd6900db05ecf005ebf0' };
  var MOS = { list: null, at: 0, cur: '', want: '', tab: {}, lut: null, err: '' }, FLOOR = 15;
  function refRGB(v) { var c = HRMAP._pro.pal.L2REF.f(v); return c ? c.map(R) : null; }
  function recolour(src, u32) {   // in place: NOAA's or IEM's colour -> dBZ -> this app's
    var C = MOS.tab[src]; if (!C) { C = MOS.tab[src] = { known: new Map(), ref: [], z0: src === 'og' ? -25 : 5, off: src === 'og' ? 6000 : 900 }; for (var i = 0; i < SCALE[src].length / 6; i++) C.ref.push([parseInt(SCALE[src].substr(i * 6, 2), 16), parseInt(SCALE[src].substr(i * 6 + 2, 2), 16), parseInt(SCALE[src].substr(i * 6 + 4, 2), 16)]); }
    var known = C.known, last = 0, lastV = 0;
    for (var p = 0; p < u32.length; p++) {
      var x = u32[p]; if (x === last) { u32[p] = lastV; continue; } last = x; if (x >>> 24 < 128) { lastV = u32[p] = 0; continue; }
      var v = known.get(x);
      if (v === undefined) {
        var r = x & 255, g = x >> 8 & 255, b = x >> 16 & 255, best = 1e9, bi = 0; for (var k = 0; k < C.ref.length; k++) { var q = C.ref[k], d = (q[0] - r) * (q[0] - r) + (q[1] - g) * (q[1] - g) + (q[2] - b) * (q[2] - b); if (d < best) { best = d; bi = k; } }
        var z = C.z0 + bi / 2, c = best > C.off || z < FLOOR ? null : refRGB(z); v = c ? (255 << 24 | c[2] << 16 | c[1] << 8 | c[0]) >>> 0 : 0; known.set(x, v);
      }
      lastV = u32[p] = v;
    }
  }
  function offScale(src, u32) {   // the share of a picture's pixels whose colour its scale does not know: for the checks, which would see NOAA change it
    recolour(src, new Uint32Array(0)); var C = MOS.tab[src], n = 0, bad = 0, m = new Map(); u32.forEach(function (x) { if (x >>> 24 < 128) return; n++; var b = m.get(x); if (b === undefined) { b = 1e9; C.ref.forEach(function (q) { b = Math.min(b, Math.pow(q[0] - (x & 255), 2) + Math.pow(q[1] - (x >> 8 & 255), 2) + Math.pow(q[2] - (x >> 16 & 255), 2)); }); m.set(x, b); } if (b > 120) bad++; }); return n ? bad / n : 0;
  }
  function tile(q, ctl) {
    if (/^sevm:\/\/trk\//.test(q.url)) return createImageBitmap(TRK.cv).then(function (im) { return { data: im }; });   // the rotation and hail tracks, handed over as a picture: the site's security rule lets no script fetch a data: address (v3.174.1)
    var m = /^sevm:\/\/(og|iem)\/(\d+)\/(.+)$/.exec(q.url), og = m[1] === 'og';
    var u = og ? px('https://opengeo.ncep.noaa.gov/geoserver/conus/conus_bref_qcd/ows?service=WMS&version=1.1.1&request=GetMap&layers=conus_bref_qcd&styles=&format=image/png&transparent=true&srs=EPSG:3857&width=512&height=512&bbox=' + m[3] + '&time=' + encodeURIComponent(new Date(+m[2]).toISOString()))
      : IEM + '/cache/tile.py/1.0.0/ridge::USCOMP-N0Q-' + m[2] + '/' + m[3] + '.png';
    return fetch(u, { signal: ctl.signal }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.blob(); }).then(function (b) { return createImageBitmap(b); }).then(function (im) {
      var cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height; var x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); var d = x.getImageData(0, 0, cv.width, cv.height); recolour(m[1], new Uint32Array(d.data.buffer)); if (im.close) im.close();
      return createImageBitmap(d); }).then(function (im) { return { data: im }; });
  }
  function stamp5(t) { return new Date(Math.floor(t / (5 * MIN)) * 5 * MIN).toISOString().slice(0, 16).replace(/[-T:]/g, ''); }
  function mosTimes() { if (S.asof) return Promise.resolve(); return NATRAD.times().then(function (v) { MOS.list = v; MOS.err = ''; }, function (e) { MOS.err = (e && e.message) || 'no answer'; if (MOS.list && Date.now() - MOS.list[MOS.list.length - 1] > 15 * MIN) MOS.list = null; }); }
  function mosAt(t) {   // which picture shows at t: { key, t, url, size }
    var l = MOS.list, i, f = null;
    if (!S.asof && l && l.length && t >= l[0] - MIN) {
      if (S.t == null) f = l[l.length - 1]; else if (l.indexOf(t) >= 0) f = t; else { var g = R(t / (5 * MIN)) * 5 * MIN; for (i = 0; i < l.length; i++) if (f == null || Math.abs(l[i] - g) < Math.abs(f - g)) f = l[i]; }   // on the timeline, one picture for each five minutes: the same few serve the loop and the finger
      return { key: 'og' + f, t: f, url: 'sevm://og/' + f + '/{bbox-epsg-3857}', size: 512 };
    }
    var q = Math.min(t, now() - 6 * MIN), s = stamp5(q); return { key: 'iem' + s, t: Math.floor(q / (5 * MIN)) * 5 * MIN, url: 'sevm://iem/' + s + '/{z}/{x}/{y}', size: 256 };
  }

  /* ════ RADAR, close in: the nearest radar's own sweeps ════
     The live feed is read by the same engine as Storm view (STORMV.make, which walks each volume as it is scanned and gives every low sweep);
     anything older is one volume of the archive, its lowest beam, read when the timeline comes to it. */
  var RAD = { site: null, pick: '', eng: null, old: {}, low: [], vol: {}, lists: {}, busy: '', bad: {}, err: '', timer: null, frame: null, late: null, fill: null };
  function engine() { return RAD.eng || (RAD.eng = STORMV.make({ root: document.createElement('div'), k: function () { return 1; }, res: function () { return 1; }, keep: 30, hist: 1, opt: {}, sev: { _S: { list: [], d: { warn: [], lsr: [] } }, _stormNow: function () { return null; } }, got: function () { if (S.on) { radarIn(); if (!S.play) draw(); soonSync(); } } })); }
  function sitesBy(p) { var c = Math.cos(p[1] * D2R); return (HRMAP._sites() || []).map(function (x) { return { id: x[0], lat: x[1], lon: x[2], name: x[3], mi: Math.hypot((x[1] - p[1]) * MI, (x[2] - p[0]) * MI * c) }; }).sort(function (a, b) { return a.mi - b.mi; }).slice(0, 4); }
  /* The storm's radar when one is open, the map's own middle when the map is close in, else none. Kept until another is 12 miles nearer. */
  function chooseSite() {
    var it = S.sel ? find(S.sel) || gone(S.sel) : null, z = MAP.a ? MAP.a.getZoom() : 4, p = z < 6.4 ? null : it && !S.free ? it.p : MAP.a ? MAP.a.getCenter().toArray() : null; if (!p) return RAD.site && z < 6 ? setSite(null) : null;
    var l = sitesBy(p), t = Date.now(), ok = l.filter(function (x) { return !(RAD.bad[x.id] && t - RAD.bad[x.id] < 5 * MIN) && !(RAD.late && RAD.late.id === x.id); }), w = null; RAD.near = l;
    if (RAD.pick) w = l.filter(function (x) { return x.id === RAD.pick; })[0] || null; if (RAD.pick && !w) RAD.pick = '';
    if (!w) { var cur = RAD.site && ok.filter(function (x) { return x.id === RAD.site.id; })[0], b = ok[0] || l[0]; w = cur && b && cur.mi - b.mi < 12 ? cur : b; }
    if (!w || w.mi > 260) return setSite(null); if (RAD.site && RAD.site.id === w.id) { RAD.site.mi = w.mi; return; } setSite(w);
  }
  function setSite(w) {
    if (!w && !RAD.site) return; RAD.site = w; RAD.old = {}; RAD.low = []; RAD.vol = {}; RAD.fill = null; RAD.busy = ''; RAD.err = ''; RAD.frame = null; polar(null); var e = engine();
    if (w && !S.asof) e.radar(w); else e.quiet(); if (w) { radarIn(); clearTimeout(RAD.ft); var n1 = 0, start = function () { if (RAD.site !== w || !S.on) return; if (!S.asof && !e._S.frames.length && ++n1 < 12) { RAD.ft = setTimeout(start, 1500); return; } var t = Math.min(T(), now()); fill(t - 35 * MIN, t + 2 * MIN); }; RAD.ft = setTimeout(start, S.asof ? 100 : 1500); }   // the newest sweep first, then the half hour before it if (S.two !== twoUp()) product(); key();
  }
  function frames() { var f = S.asof || !RAD.site ? [] : engine()._S.frames.slice(), k; RAD.low.forEach(function (x) { if (!f.some(function (y) { return Math.abs(y.t - x.t) < 45000; })) f.push(x); }); for (k in RAD.old) if (RAD.old[k].mom && !f.some(function (x) { return Math.abs(x.t - RAD.old[k].t) < 20000; })) f.push(RAD.old[k]); return f.sort(function (a, b) { return a.t - b.t; }); }
  function sweepAt(t) { var l = frames(), b = null, lim1 = live() ? 11 * MIN : 14 * MIN; l.forEach(function (f) { if (f.t <= t + 40000 && t - f.t < lim1) b = f; }); return b; }
  /* Every low sweep of a stretch of time, the newest volumes first, two at a time (v3.175.0). A radar on a storm looks along the ground every one
     and a half to two and a half minutes; the archive's first beam alone gives one look in six. The live feed keeps its pieces for two days or
     more; for anything older the archive's first beam does. The surveillance pass is read (its echoes never fold over), and the Doppler pass as well
     for a tornado-warned storm, or once velocity is asked for. */
  function fill(a, b) {
    var site = RAD.site; if (!site) return Promise.resolve(); var one0 = S.sel ? stormOf(S.sel) : null, vel = S.both || S.prod === 'VEL' || !!(one0 && one0.nodes.some(function (q) { return q.tor && q.at > b - 90 * MIN; })), ID = site.id.toUpperCase(), F1 = RAD.fill = { site: site, a: a, left: 0 }, on = function () { return S.on && RAD.site === site; };
    return volsIn(site.id, a - 6 * MIN, Math.min(b, now())).then(function (l) {
      if (!on() || !l.length) return; var e0 = engine()._S.frames.filter(function (f) { return f.live; })[0], todo = l.map(function (v, i) { return { v: v, i: i }; }).filter(function (x) { var h = RAD.vol[x.v.url]; return !(h && (h.v || h.arch || !vel)) && !(e0 && !S.asof && x.v.t >= e0.t - 60000); }).reverse(); if (!todo.length) return; F1.left = todo.length; key();
      var n0 = Date.now() - l[l.length - 1].t < 2.2 * DAY ? L2.num(l[l.length - 1].url).catch(function () { return null; }) : Promise.resolve(null);
      return n0.then(function (nz) {
        var one = function (x) {   // the folder's number counts up by one a volume; its own start time says whether it is the right one
          var v = x.v, n = nz ? ((nz - 1 - (l.length - 1 - x.i)) % 999 + 999) % 999 + 1 : 0, got = 0, h = RAD.vol[v.url], how = !vel ? 'sur' : h ? 'dop' : 'both'; h = RAD.vol[v.url] = { v: vel };
          return (n ? HRMAP._pro.vol(ID, n) : Promise.resolve(null)).then(function (c) { if (!on()) return; if (!c || Math.abs(c.t - v.t) > 90000) throw new Error('not there'); return STORMV.low(c, function (f) { if (!on()) return; got++; if (how === 'dop') { var m = RAD.low.filter(function (y) { return Math.abs(y.t - f.t) < 45000; })[0]; if (m) { m.mom.VEL = f.mom.VEL; if (RAD.frame === m && !S.play) polar(m); soonSync(); return; } } RAD.low.push(f); if (RAD.low.length > 64) { RAD.low.sort(function (p, q) { return Math.abs(p.t - T()) - Math.abs(q.t - T()); }); RAD.low.pop(); } soonSync(); }, on, how); })
            .catch(function () { if (on() && !got) { h.arch = true; return readVol(v).catch(function () { delete RAD.vol[v.url]; }); } });
        }, run = function () { var x = todo.shift(); if (!x || !on()) return Promise.resolve(); return one(x).then(function () { F1.left--; if (on() && !S.play) { radarIn(); draw(); } return run(); }); };
        return Promise.all([run(), run()]);
      });
    }, function () { /* the loop runs on what is here */ }).then(function () { if (RAD.fill === F1) { F1.done = true; soonSync(); key(); } });
  }
  /* A radar whose feed has stopped (KEVX, 23 December 2026: nothing from 7:07 to 7:33 in the morning with two storms on it) hands over to the next one
     near enough that is up to date, and takes over again once its own scans are coming. */
  function newest(id) {   // { t: when its newest volume began, live: its scans come piece by piece as they are made, not only as whole volumes afterwards }
    var P = HRMAP._pro; return P.times(id).then(function (l) { var a = l[l.length - 1]; return P.live(id, l).catch(function () { return []; }).then(function (v) {
      if (v.length) return { t: Math.max(a ? a.t : 0, v[v.length - 1].t), live: true }; if (!a) return { t: 0, live: false };
      return L2.num(a.url).then(function (n) { return n ? P.vol(id.toUpperCase(), n) : null; }).then(function (c) { return { t: a.t, live: !!c && Math.abs(c.t - a.t) < 90000 }; }, function () { return { t: a.t, live: false }; }); }); });
  }
  function current(z) { return z.live && Date.now() - z.t < 11 * MIN; }
  /* v3.175.1: what counts is whether a radar's own feed runs. KVAX that same morning sent only whole volumes, five to eleven minutes behind; each new one
     looked fresh for a minute, and the map would have gone back to it and left again, reading everything anew each time. */
  function watchRadar() {
    if (S.asof || !RAD.site || RAD.pick || RAD.wb) return; var t = Date.now(), L = RAD.late;
    if (L && t - L.at > 60000) { L.at = t; newest(L.id).then(function (z) { if (RAD.late !== L) return; L.z = z.t; if (current(z)) { RAD.late = null; chooseSite(); } key(); }, function () {}); }
    var e = engine()._S, l = e.frames, z0 = l.length ? l[l.length - 1].t : 0; if (e.radBusy || (z0 && t - z0 < (e.liveOk ? 7.5 : 4.5) * MIN)) return; var from = RAD.site, next = (RAD.near || []).filter(function (x) { return x.id !== from.id && x.mi < 170 && !(L && L.id === x.id); }).slice(0, 3); if (!next.length) return; RAD.wb = true;
    var go1 = function (i) { if (i >= next.length) return Promise.resolve(null); return newest(next[i].id).then(function (n) { if (current(n)) return next[i]; RAD.bad[next[i].id] = Date.now() + 10 * MIN; return go1(i + 1); }, function () { return go1(i + 1); }); }, own = null;   // one that is late as well is left alone for a quarter hour
    newest(from.id).then(function (z) { own = z; return current(z) ? null : go1(0); }, function () { return go1(0); }).then(function (w) { RAD.wb = false; if (!w || RAD.site !== from || !S.on || RAD.pick) return; RAD.late = { id: from.id, at: Date.now(), z: Math.max(z0, own ? own.t : 0) }; setSite(w); }, function () { RAD.wb = false; });
  }
  function volsOf(id, day) {   // one radar's volumes on one UTC day: { t, url }
    var ID = id.toUpperCase(), k = ID + day, c = RAD.lists[k], today = Date.now() - day < DAY; if (c && (!today || Date.now() - c.at < 90000)) return c.p; var d = new Date(day), p2 = function (n) { return ('0' + n).slice(-2); }, pre = d.getUTCFullYear() + '/' + p2(d.getUTCMonth() + 1) + '/' + p2(d.getUTCDate()) + '/' + ID + '/';
    c = RAD.lists[k] = { at: Date.now() }; c.p = netFetch(S3 + '?list-type=2&prefix=' + pre).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); }).then(function (x) { var out = [], re = /<Key>(\d{4}\/\d\d\/\d\d\/[A-Z0-9]{4}\/[A-Z0-9]{4}(\d{4})(\d\d)(\d\d)_(\d\d)(\d\d)(\d\d)_V\d\d)<\/Key>/g, m; while ((m = re.exec(x))) out.push({ url: S3 + m[1], t: Date.UTC(+m[2], m[3] - 1, +m[4], +m[5], +m[6], +m[7]) }); return out; });
    c.p.catch(function () { delete RAD.lists[k]; }); return c.p;
  }
  function volsIn(id, a, b) { var d0 = Math.floor(a / DAY) * DAY, days = []; for (; d0 <= b; d0 += DAY) days.push(volsOf(id, d0)); return Promise.all(days).then(function (l) { return [].concat.apply([], l).filter(function (x) { return x.t >= a && x.t <= b; }); }); }
  function readVol(x) {
    if (RAD.old[x.url]) return RAD.old[x.url].p; var site = RAD.site, e = RAD.old[x.url] = { t: x.t, mom: null };
    e.p = L2.read(x.url, { angle: 0, moments: ['REF', 'VEL'] }).then(function (v) { if (!v.cut) throw new Error('no low beam'); e.t = v.cut.t || x.t; e.lat = v.lat; e.lon = v.lon; e.id = x.url; e.mom = { REF: v.cut.mom.REF || null, VEL: v.cut.mom.VEL || null };
      var ks = Object.keys(RAD.old).filter(function (k) { return RAD.old[k].mom; }); if (ks.length > 26) { ks.sort(function (p, q) { return Math.abs(RAD.old[q].t - T()) - Math.abs(RAD.old[p].t - T()); }); delete RAD.old[ks[0]]; } if (site === RAD.site && S.on) { if (!S.play) { radarIn(); draw(); } soonSync(); } return e; });
    e.p.catch(function () { delete RAD.old[x.url]; }); return e.p;
  }
  function radarIn() {   // the sweep for the time shown; one that is not here yet is asked for
    var t = Math.min(T(), now()), f = RAD.site ? sweepAt(t) : null; var ah = T() > now(); if (f !== RAD.frame || ah !== RAD.ah) { RAD.frame = f; RAD.ah = ah; polar(f); } key();
    if (!RAD.site || S.play) return; var e = engine()._S; if (!f || (S.t != null && t - f.t > 7 * MIN) || S.asof) {
      if (live() && (e.radBusy || e.frames.length)) return; var site = RAD.site; clearTimeout(RAD.timer); RAD.timer = setTimeout(function () {
        volsIn(site.id, t - 14 * MIN, t + 40000).then(function (l) { if (site !== RAD.site || !l.length) return; var v = l[l.length - 1]; if (!RAD.old[v.url]) { RAD.busy = v.url; key(); readVol(v).then(function () { RAD.busy = ''; key(); }, function (er) { RAD.busy = ''; RAD.err = er.message; key(); }); } }, function (er) { RAD.err = er.message; key(); }); }, 220); }
  }

  /* ════ POLAR: a sweep drawn by the graphics chip ════
     The radar's gates go up as one texture, a row for each radial; a disc of small panels, whose corners know their bearing and slant range,
     lies on the map; each pixel finds its own gate. So the picture is exact at every zoom and moves with the finger. The disc's corners are
     placed by great circle, with the beam's height taken out of its range (4/3 earth). Positions are kept relative to the radar, in double
     precision until the last step, so nothing shakes close in. */
  var VS = '#version 300 es\nin vec4 a;uniform mat4 m;out highp vec2 v;void main(){v=a.zw;gl_Position=m*vec4(a.xy,0.,1.);}';
  var FS = '#version 300 es\nprecision highp float;precision highp int;precision highp usampler2D;precision highp sampler2D;in highp vec2 v;uniform usampler2D grid;uniform usampler2D bin;uniform sampler2D azs;uniform sampler2D lut;uniform vec4 g;uniform vec4 s;uniform vec2 mot;uniform int kind;uniform bool soft;uniform float alpha;uniform vec4 rf;out vec4 o;' +
    'float val(int j,int i){if(i<0||i>=int(g.z))return -8.;uint r=texelFetch(grid,ivec2(i,j),0).r;return r<2u?-8.:(float(r)-s.y)/s.x;}' +
    'void main(){float az=mod(v.x+360.,360.);uint b=texelFetch(bin,ivec2(min(1439,int(az*4.)),0),0).r;if(b==0u)discard;int j=int(b)-1;float q=(v.y-g.x+g.y*.5)/g.y;if(q<0.||q>=g.z)discard;' +
    'vec4 c;if(kind==0){float d;if(soft){float ac=texelFetch(azs,ivec2(j,0),0).r;float f=mod(az-ac+540.,360.)-180.;f=clamp(f/(g.w>400.?.5:1.),-.5,.5);int n=int(g.w),k=(j+(f>0.?1:n-1))%n;float e=q-.5;int i=int(floor(e));float t=fract(e);d=mix(mix(val(j,i),val(j,i+1),t),mix(val(k,i),val(k,i+1),t),abs(f));}else d=val(j,int(q));' +
    'if(d<5.)discard;c=texelFetch(lut,ivec2(clamp(int((d-5.)*2.),0,159),0),0);}else{uint r=texelFetch(grid,ivec2(int(q),j),0).r;if(r==0u)discard;if(r==1u)c=rf;else{float ac=radians(texelFetch(azs,ivec2(j,0),0).r);float k=(float(r)-s.y)/s.x*1.943844-dot(mot,vec2(sin(ac),cos(ac)));c=texelFetch(lut,ivec2(clamp(int(k*2.+320.5),0,640),0),0);}}' +
    'if(c.a<.5)discard;o=vec4(c.rgb*alpha,alpha);}';
  /* the gate at a spot, by the same geometry as the disc: undefined no such measurement, null no echo, Infinity range-folded */
  function gateAt(f, name, ll) {
    var M = f && f.mom && f.mom[name]; if (!M) return undefined; STORMV._t.flat(M); var a = f.lat * D2R, b = ll[1] * D2R, dl = (ll[0] - f.lon) * D2R, c = Math.acos(Math.max(-1, Math.min(1, Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * Math.cos(dl)))), az = (Math.atan2(Math.sin(dl) * Math.cos(b), Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(dl)) / D2R + 360) % 360;
    var ke = 6371 * 4 / 3, s = c * 6371 / ke, r = ke * Math.sin(s) / Math.cos(s + 0.5 * D2R) * 1000, j = M.bin[Math.min(1439, (az * 4) | 0)], g = Math.floor((r - M.r0) / M.dr + 0.5); if (!j || g < 0 || g >= M.ng) return null; var raw = M.grid[(j - 1) * M.ng + g]; return raw === 0 ? null : raw === 1 ? Infinity : (raw - M.of) / M.sc;
  }
  var RINGS = [0, .3, .7, 1.5, 3, 5, 8, 12, 17, 23, 30, 38, 47, 57, 68, 80, 93, 107, 122, 138, 155, 173, 192, 212, 233, 255, 278, 302, 327, 353, 380, 408, 437, 460];
  function merc(lon, lat) { return [(lon + 180) / 360, 0.5 - Math.log(Math.tan(Math.PI / 4 + lat * D2R / 2)) / (2 * Math.PI)]; }
  function Disc(mom) {
    return { id: 'polar', type: 'custom', renderingMode: '2d', f: null, mom: mom, mot: null, soft: false, alpha: 0.92, map: null, n: 0,
      onAdd: function (map, gl) {
        this.map = map; var sh = function (t, src) { var x = gl.createShader(t); gl.shaderSource(x, src); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error('radar shader: ' + gl.getShaderInfoLog(x)); return x; };
        var P = this.P = gl.createProgram(); gl.attachShader(P, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(P, sh(gl.FRAGMENT_SHADER, FS)); gl.bindAttribLocation(P, 0, 'a'); gl.linkProgram(P); if (!gl.getProgramParameter(P, gl.LINK_STATUS)) throw new Error('radar shader: ' + gl.getProgramInfoLog(P));
        var U = this.U = {}; ['m', 'grid', 'bin', 'azs', 'lut', 'g', 's', 'mot', 'kind', 'soft', 'alpha', 'rf'].forEach(function (k) { U[k] = gl.getUniformLocation(P, k); }); this.tex = []; this.at = ''; this.luts = {};
      },
      onRemove: function (map, gl) { this.tex.forEach(function (t) { t.t.forEach(function (x) { gl.deleteTexture(x); }); }); this.tex = []; if (this.vao) { gl.deleteVertexArray(this.vao); gl.deleteBuffer(this.vb); gl.deleteBuffer(this.ib); this.vao = null; } if (this.P) gl.deleteProgram(this.P); this.P = null; },
      disc: function (gl, lat, lon) {
        var k = lat.toFixed(3) + ',' + lon.toFixed(3); if (this.at === k) return; this.at = k; var o = this.o = merc(lon, lat), n = 361, v = new Float32Array(n * RINGS.length * 4), i = 0, ke = 6371 * 4 / 3, el = 0.5 * D2R, sl = Math.sin(lat * D2R), cl = Math.cos(lat * D2R);
        RINGS.forEach(function (r) { var h = Math.sqrt(r * r + ke * ke + 2 * r * ke * Math.sin(el)) - ke, d = ke * Math.asin(r * Math.cos(el) / (ke + h)) / 6371, sd = Math.sin(d), cd = Math.cos(d);
          for (var a = 0; a < n; a++) { var az = a * D2R, s2 = sl * cd + cl * sd * Math.cos(az), la = Math.asin(s2), lo = lon + Math.atan2(Math.sin(az) * sd * cl, cd - sl * s2) / D2R, q = merc(lo, la / D2R); v[i++] = q[0] - o[0]; v[i++] = q[1] - o[1]; v[i++] = a; v[i++] = r * 1000; } });
        var ix = new Uint16Array((RINGS.length - 1) * 360 * 6), j = 0; for (var q = 0; q < RINGS.length - 1; q++) for (var a = 0; a < 360; a++) { var p = q * n + a; ix[j++] = p; ix[j++] = p + n; ix[j++] = p + n + 1; ix[j++] = p; ix[j++] = p + n + 1; ix[j++] = p + 1; }
        if (!this.vao) { this.vao = gl.createVertexArray(); this.vb = gl.createBuffer(); this.ib = gl.createBuffer(); } gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.vb); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW); gl.bindVertexArray(null); this.n = ix.length;
      },
      put: function (gl, unit, w, h, inf, fmt, type, data) { var t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, inf, w, h, 0, fmt, type, data); [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach(function (p) { gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST); }); [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(function (p) { gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE); }); return t; },
      sweep: function (gl, M) {   // this sweep's textures, the last 16 kept
        for (var i = 0; i < this.tex.length; i++) if (this.tex[i].M === M) return this.tex[i]; STORMV._t.flat(M); var nr = M.azs.length, e = { M: M, nr: nr, t: [this.put(gl, 0, M.ng, nr, gl.R8UI, gl.RED_INTEGER, gl.UNSIGNED_BYTE, M.grid), this.put(gl, 1, 1440, 1, gl.R16UI, gl.RED_INTEGER, gl.UNSIGNED_SHORT, M.bin), this.put(gl, 2, nr, 1, gl.R32F, gl.RED, gl.FLOAT, M.azs)] };
        this.tex.push(e); if (this.tex.length > 16) this.tex.shift().t.forEach(function (x) { gl.deleteTexture(x); }); return e;
      },
      lutOf: function (gl) { var k = this.mom; if (this.luts[k]) return this.luts[k]; var n = k === 'REF' ? 160 : 641, d = new Uint8Array(n * 4), P = k === 'REF' ? null : HRMAP._pro.pal[56]; for (var i = 0; i < n; i++) { var c = P ? P.f((i - 320) / 2) : refRGB(5 + i / 2); if (c) { d[i * 4] = c[0]; d[i * 4 + 1] = c[1]; d[i * 4 + 2] = c[2]; d[i * 4 + 3] = 255; } } return (this.luts[k] = this.put(gl, 3, n, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, d)); },
      render: function (gl, a) {
        var f = this.f, M = f && f.mom && f.mom[this.mom]; if (!M || !this.P) return; var U = this.U, e = this.sweep(gl, M), lut = this.lutOf(gl), m = Array.from((a.defaultProjectionData && a.defaultProjectionData.mainMatrix) || a.modelViewProjectionMatrix); this.disc(gl, f.lat, f.lon); var o = this.o;
        for (var i = 0; i < 4; i++) m[12 + i] = m[i] * o[0] + m[4 + i] * o[1] + m[12 + i];
        gl.useProgram(this.P); gl.uniformMatrix4fv(U.m, false, m); e.t.concat([lut]).forEach(function (t, n) { gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(gl.TEXTURE_2D, t); }); gl.uniform1i(U.grid, 0); gl.uniform1i(U.bin, 1); gl.uniform1i(U.azs, 2); gl.uniform1i(U.lut, 3);
        gl.uniform4f(U.g, M.r0, M.dr, M.ng, e.nr); gl.uniform4f(U.s, M.sc, M.of, 0, 0); gl.uniform1i(U.kind, this.mom === 'REF' ? 0 : 1); gl.uniform1i(U.soft, this.soft ? 1 : 0); gl.uniform1f(U.alpha, this.alpha); var rf = HRMAP._pro.rf; gl.uniform4f(U.rf, rf[0] / 255, rf[1] / 255, rf[2] / 255, 1);
        var w = this.mom === 'VEL' && this.mot; gl.uniform2f(U.mot, w ? w[0] : 0, w ? w[1] : 0); gl.bindVertexArray(this.vao); gl.disable(gl.CULL_FACE); gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.drawElements(gl.TRIANGLES, this.n, gl.UNSIGNED_SHORT, 0); gl.bindVertexArray(null);
      } };
  }

  /* ════ SYNC: where each storm is on the radar ════
     A warning states where its storm was when the forecaster looked, to a mile or two, or gives a line of storms by its ends; carried on at one
     speed that spot runs ahead of the storm, or off it, and a line's middle jumps when its ends are drawn anew (v3.174.0 showed both). Here each
     storm's place is measured on every sweep of the radar on show, and everything about it is drawn at that sweep's own time.
       For each sweep, every spot of a one-kilometre grid round the stated path is marked for what is there: the turning of the wind for a
       tornado warning, the front of the heavy rain for the rest (mark), and how far it lies from what the warning states. Between one sweep and
       the next the echo's own motion is measured by sliding the first picture over the second (slide). The storm's path is the one through all
       the sweeps with the best marks that moves as the echo moves (best path, one step at a time: Viterbi's method).
     Ten storms of 22 and 23 December 2026, 515 pairs of sweeps: the marker lay in the storm's heavy rain on 89 sweeps in 100 (42 as v3.174.0 drew
     it, three minutes ahead of its radar), and moved apart from the echo by 0.4 km a sweep at the median (0.7). It says no better than the
     warnings do where a forecaster will put the next one (5 km either way); it says where the storm is. tests/check_severe.cjs holds two of them. */
  var KMD = 111.195, KPM = 1.609344, TK = {}, G1 = 16, TKR = 0, WT = { f: 0.5, pr: 0.6, pd: 144, mid: 0.12, fix: 2, fd: 22, stiff: 0.35, core: 38, span: 14, rot: 0.65, rl: 16, rs: 26 };
  function by(p, x, y) { return [p[0] + x / (KMD * Math.cos(p[1] * D2R)), p[1] + y / KMD]; }   // a spot x km east and y km north of p
  function kmTo(a, b) { return [(b[0] - a[0]) * KMD * Math.cos((a[1] + b[1]) / 2 * D2R), (b[1] - a[1]) * KMD]; }
  function lim(x, a, b) { return x < a ? a : x > b ? b : x; }
  function echo(f, c, half, st) {   // the echo round a spot on a square grid, rows from the north, evened over three by three
    var n = R(2 * half / st) + 1, a = new Float32Array(n * n), o = new Float32Array(n * n), i, j, x, y;
    for (j = 0; j < n; j++) for (i = 0; i < n; i++) { var v = gateAt(f, 'REF', by(c, i * st - half, half - j * st)); a[j * n + i] = v == null || !isFinite(v) ? 15 : lim(v, 15, 60); }
    for (j = 0; j < n; j++) for (i = 0; i < n; i++) { var s = 0, k = 0; for (y = Math.max(0, j - 1); y <= Math.min(n - 1, j + 1); y++) for (x = Math.max(0, i - 1); x <= Math.min(n - 1, i + 1); x++) { s += a[y * n + x]; k++; } o[j * n + i] = s / k; }
    return { n: n, o: o };
  }
  /* the wind's turning across the beam, in m/s over about two kilometres: the strongest in each cell of the grid. Only the northern hemisphere's
     way round counts, and a jump of nearly the whole scale is the scale folding over, not wind. */
  function turning(f, c, half) {
    var M = f.mom.VEL; if (!M) return null; STORMV._t.flat(M); var n = 2 * half + 1, o = new Float32Array(n * n), kx = KMD * Math.cos(f.lat * D2R), cx = (c[0] - f.lon) * kx, cy = (c[1] - f.lat) * KMD, rc = Math.hypot(cx, cy), nr = M.azs.length, i, j; if (rc > 200) return null;
    if (!M.top) { M.top = 1; for (i = 0; i < M.grid.length; i += 7) if (M.grid[i] > 1) M.top = Math.max(M.top, Math.abs((M.grid[i] - M.of) / M.sc)); }
    var g = function (r, q) { var v = M.grid[((r + nr) % nr) * M.ng + q]; return v > 1 ? (v - M.of) / M.sc : null; }, wd = 2 * Math.PI / nr, g0 = Math.max(4, Math.floor((Math.max(3, rc - half * 1.5) * 1000 - M.r0) / M.dr)), g1 = Math.min(M.ng - 4, Math.ceil(((rc + half * 1.5) * 1000 - M.r0) / M.dr));
    for (j = 0; j < nr; j++) { var az = M.azs[j] * D2R, s = Math.sin(az), q = Math.cos(az); if (rc > half * 1.5 && (s * cx + q * cy < 0 || Math.abs(s * cy - q * cx) > half * 1.5)) continue;
      for (i = g0; i < g1; i += 2) { var r = (M.r0 + i * M.dr) / 1000, x = r * s - cx, y = r * q - cy; if (Math.abs(x) > half || Math.abs(y) > half) continue; var w = lim(R(0.9 / (r * wd)), 1, 4), a = 0, na = 0, b = 0, nb = 0, k, e, v;
        for (k = 1; k <= w; k++) for (e = -1; e <= 1; e++) { v = g(j + k, i + e); if (v != null) { a += v; na++; } v = g(j - k, i + e); if (v != null) { b += v; nb++; } }
        if (na < w * 2 || nb < w * 2) continue; var d = a / na - b / nb; if (d <= 0 || d > 1.4 * M.top) continue; var at1 = R(half - y) * n + R(x + half); if (d > o[at1]) o[at1] = d; } }
    return { n: n, o: o };
  }
  /* how the echo round p moved from one sweep to the next, in km an hour: the first picture slid over the second, near where v would put it */
  function slide(f0, f1, p, v) {
    var dt = (f1.t - f0.t) / HOUR, st = 0.75, H = 12, reachs = Math.ceil((1.5 + Math.hypot(v[0], v[1]) * dt * 0.35 + 20 * dt) / st), A = echo(f0, p, H, st), Q = echo(f1, by(p, v[0] * dt, v[1] * dt), H + reachs * st, st), n = A.n, m = Q.n, N = n * n, W = 2 * reachs + 1, S1 = new Float32Array(W * W), i, j, k, ma = 0, sa = 0, best = -9, at1 = 0;
    for (i = 0; i < N; i++) ma += A.o[i]; ma /= N; for (i = 0; i < N; i++) sa += (A.o[i] - ma) * (A.o[i] - ma); if (sa < 4 * N) return null;
    for (var y = 0; y < W; y++) for (var x = 0; x < W; x++) { var sb = 0, sbb = 0, sab = 0; for (j = 0; j < n; j++) for (i = 0, k = (j + y) * m + x; i < n; i++, k++) { var b = Q.o[k]; sb += b; sbb += b * b; sab += A.o[j * n + i] * b; }
      var vb = sbb - sb * sb / N, ex = (x - reachs) * st, ey = (reachs - y) * st, c = (vb > 1 ? (sab - ma * sb) / Math.sqrt(sa * vb) : 0) - 0.03 * (ex * ex + ey * ey) / (dt * dt * 3600 + 1); S1[y * W + x] = c; if (c > best) { best = c; at1 = y * W + x; } }
    if (best < 0.3) return null; var bx = at1 % W, bw = (at1 / W) | 0, fine = function (a, b2) { var d = a - 2 * best + b2; return d < 0 ? lim((a - b2) / (2 * d), -0.5, 0.5) : 0; };
    return [v[0] + (bx + (bx > 0 && bx < W - 1 ? fine(S1[at1 - 1], S1[at1 + 1]) : 0) - reachs) * st / dt, v[1] + (reachs - bw - (bw > 0 && bw < W - 1 ? fine(S1[at1 - W], S1[at1 + W]) : 0)) * st / dt];
  }
  /* a smooth path through what the warnings state, for the grid to lie round: a straight piece fitted to the 40 minutes about each time, a spot far
     off the others counting for little */
  function rough(s, ts) {
    var t0 = ts[0], raw = ts.map(function (t) { return kmTo(s.nodes[0].p, posAt(s, t).p); }), fit = function (t, w0) { var a = 0, b = 0, c = 0, px = 0, py = 0, qx = 0, qy = 0; ts.forEach(function (u, i) { var d = Math.abs(u - t) / (40 * MIN); if (d >= 1) return; var w = Math.pow(1 - d * d * d, 3) * w0[i], h = (u - t) / HOUR; a += w; b += w * h; c += w * h * h; px += w * raw[i][0]; py += w * raw[i][1]; qx += w * h * raw[i][0]; qy += w * h * raw[i][1]; }); var D1 = a * c - b * b; return D1 > 1e-6 * a * a ? [(c * px - b * qx) / D1, (c * py - b * qy) / D1] : [px / a, py / a]; };
    var w = raw.map(function () { return 1; }), o = null; for (var k = 0; k < 3; k++) { o = ts.map(function (t) { return fit(t, w); }); w = raw.map(function (p, i) { return 1 / (1 + Math.pow(Math.hypot(p[0] - o[i][0], p[1] - o[i][1]) / 6, 2)); }); }
    return o.map(function (p) { return by(s.nodes[0].p, p[0], p[1]); });
  }
  /* The path itself: [{ t, p, v }] for the sweeps this storm was warned in, and a quarter hour before. mem keeps what has been worked out, so one more sweep
     costs only itself. */
  function measure(s, F, mem) {
    var N = s.nodes; if (!N.length) return []; var fs = F.filter(function (f) { return f.t >= N[0].at - 15 * MIN && f.t <= s.end + 5 * MIN && f.mom && f.mom.REF && miles([f.lon, f.lat], N[0].p) < 400; }), K = fs.length, H = G1, n = 2 * H + 1, NN = n * n; if (!K) return [];
    var C = rough(s, fs.map(function (f) { return f.t; })), U = [], V = [], v = null, i, j, k;
    var mark = function (f, c) {
      var nd = posAt(s, f.t).n, to = (nd.to || 0) * D2R, u = new Float32Array(NN), P = 6, E = echo(f, c, H + P, 1), rot = nd.tor ? turning(f, c, H) : null, ax = R(5 * Math.sin(to)), ay = R(5 * Math.cos(to)), run = nd.mph * KPM * (f.t - nd.at) / HOUR, L = nd.line.map(function (p) { return kmTo(c, by(p, run * Math.sin(to), run * Math.cos(to))); }), fix = null;
      N.forEach(function (q) { if (Math.abs(q.at - f.t) < 75000) fix = q.line.map(function (p) { return kmTo(c, p); }); });
      var far = function (l, x, y) { if (l.length === 1) return Math.hypot(x - l[0][0], y - l[0][1]); var b = 1e9; for (var i2 = 1; i2 < l.length; i2++) { var a = l[i2 - 1], dx = l[i2][0] - a[0], dy = l[i2][1] - a[1], q = dx * dx + dy * dy, t = q ? lim(((x - a[0]) * dx + (y - a[1]) * dy) / q, 0, 1) : 0; b = Math.min(b, Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy)); } return b; };
      for (var j2 = 0; j2 < n; j2++) for (var i3 = 0; i3 < n; i3++) { var x = i3 - H, y = H - j2, here = E.o[(j2 + P) * E.n + i3 + P], front = E.o[lim(j2 + P - ay, 0, E.n - 1) * E.n + lim(i3 + P + ax, 0, E.n - 1)], g = lim((here - WT.core) / WT.span, 0, 1) * (0.65 + 0.35 * lim((here - front) / 15, 0, 1));
        if (rot) { var m = 0; for (var y1 = Math.max(0, j2 - 1); y1 <= Math.min(n - 1, j2 + 1); y1++) for (var x1 = Math.max(0, i3 - 1); x1 <= Math.min(n - 1, i3 + 1); x1++) m = Math.max(m, rot.o[y1 * n + x1]); g = (1 - WT.rot) * g + WT.rot * lim((m - WT.rl) / WT.rs, 0, 1); }
        var d = far(L, x, y), z = WT.f * (1 - g) + WT.pr * Math.min(1, d * d / WT.pd) + WT.mid * Math.min(1, (x * x + y * y) / (H * H)); if (fix) { d = far(fix, x, y); z += WT.fix * Math.min(1, d * d / WT.fd); } u[j2 * n + i3] = z; }
      return u; };
    var hold = function (u, q) { var o = u.slice(); for (var j4 = 0; j4 < n; j4++) for (var i4 = 0; i4 < n; i4++) { var x = i4 - H - q[0], y = H - j4 - q[1]; o[j4 * n + i4] += 0.7 * Math.min(1, (x * x + y * y) / 9); } return o; };   // what has been on the screen stays where it was
    for (k = 0; k < K; k++) {
      var f = fs[k], c = C[k], nd1 = posAt(s, f.t).n, key1 = f.t + (f.mom.VEL ? 'v' : '') + '|' + nd1.at + nd1.key + N.length + '|' + c[0].toFixed(2) + c[1].toFixed(2), e = mem.u[f.t]; if (!e || e.k !== key1) e = mem.u[f.t] = { k: key1, u: mark(f, c) }; var held = mem.p && mem.p[f.t]; U.push(held ? hold(e.u, kmTo(c, held)) : e.u); if (!k) continue;
      var dt = (f.t - fs[k - 1].t) / HOUR, a = nd1.to * D2R, nv = nd1.mph ? [nd1.mph * KPM * Math.sin(a), nd1.mph * KPM * Math.cos(a)] : [0, 0], g2 = v ? [(v[0] + nv[0]) / 2, (v[1] + nv[1]) / 2] : nv, key2 = fs[k - 1].t + '|' + f.t + '|' + C[k - 1][0].toFixed(1) + C[k - 1][1].toFixed(1); e = mem.v[f.t]; if (!e || e.k !== key2) e = mem.v[f.t] = { k: key2, v: dt < 0.2 ? slide(fs[k - 1], f, C[k - 1], g2) : null }; v = e.v || g2; V.push([v, dt]);
    }
    var cost = U[0].slice(), back = [], W = 3; for (k = 1; k < K; k++) { var nx = new Float32Array(NN), bk = new Int16Array(NN), sh = kmTo(C[k - 1], C[k]), bx = V[k - 1][0][0] * V[k - 1][1] - sh[0], by1 = V[k - 1][0][1] * V[k - 1][1] - sh[1], stiff = WT.stiff / (1 + 20 * V[k - 1][1]);
      for (j = 0; j < n; j++) for (i = 0; i < n; i++) { var fx = i - bx, fy = j + by1, ci = R(fx), cj = R(fy), b2 = 1e9, bi = -1; for (var q2 = Math.max(0, cj - W); q2 <= Math.min(n - 1, cj + W); q2++) for (var q1 = Math.max(0, ci - W); q1 <= Math.min(n - 1, ci + W); q1++) { var z2 = cost[q2 * n + q1] + stiff * ((fx - q1) * (fx - q1) + (fy - q2) * (fy - q2)); if (z2 < b2) { b2 = z2; bi = q2 * n + q1; } }
        nx[j * n + i] = b2 + U[k][j * n + i]; bk[j * n + i] = bi; } back.push(bk); cost = nx; }
    var end = 0; for (i = 1; i < NN; i++) if (cost[i] < cost[end]) end = i; var idx = [end]; for (k = K - 2; k >= 0; k--) { end = back[k][end]; if (end < 0) end = H * n + H; idx.unshift(end); }
    var raw = idx.map(function (z3, k3) { return by(C[k3], z3 % n - H, H - ((z3 / n) | 0)); }), o = raw.map(function (p) { return kmTo(raw[0], p); }); if (mem.whole) { mem.p = mem.p || {}; raw.forEach(function (p, k5) { if (k5 < K - 2) mem.p[fs[k5].t] = p; }); }
    return fs.map(function (f3, k4) {   // finer than the grid: a straight piece through the sweeps about this one
      var a1 = 0, b3 = 0, c3 = 0, px = 0, py = 0, qx = 0, qy = 0; fs.forEach(function (u, i4) { var h = (u.t - f3.t) / MIN; if (Math.abs(h) > 14) return; var w = Math.exp(-h * h / 32); a1 += w; b3 += w * h; c3 += w * h * h; px += w * o[i4][0]; py += w * o[i4][1]; qx += w * h * o[i4][0]; qy += w * h * o[i4][1]; });
      var D2 = a1 * c3 - b3 * b3, ok = D2 > 0.5 * a1, p = ok ? [(c3 * px - b3 * qx) / D2, (c3 * py - b3 * qy) / D2] : o[k4], sp = ok ? [(a1 * qx - b3 * px) / D2 * 60, (a1 * qy - b3 * py) / D2 * 60] : null; return { t: f3.t, p: by(raw[0], p[0], p[1]), v: sp }; });
  }

  /* TK[storm]: { P: its measured path, mem }. Worked out storm by storm, the open one first, whenever a sweep or a message comes in. */
  var syt = 0, syq = [], syb = 0;
  function soonSync() { clearTimeout(syt); syt = setTimeout(sync, 150); }
  function sync() {
    if (!S.on || !RAD.site) return; var site = RAD.site, sp = [site.lon, site.lat], c = S.sel || !MAP.a ? null : MAP.a.getCenter().toArray(), n = Math.min(T(), now()), l = B.storms.filter(function (s) { return s.nodes.length && s.t0 < now() + MIN && s.end > n - 50 * MIN && miles(posAt(s, Math.min(n, s.end)).p, sp) < 140; });
    if (S.sel) { var one = stormOf(S.sel); if (one && one.nodes.length) c = posAt(one, Math.min(n, one.end)).p; } if (c) l.sort(function (a, b) { return (b === one) - (a === one) || miles(posAt(a, Math.min(n, a.end)).p, c) - miles(posAt(b, Math.min(n, b.end)).p, c); });
    syq = l.slice(0, 9); if (!syb) { syb = 1; next1(); }
  }
  function next1() {
    var s = syq.shift(), site = RAD.site; if (!s || !S.on || !site) { syb = 0; return; }
    try { var e = TK[s.id], m = e && e.site === site.id ? e.mem : { u: {}, v: {}, p: null }; m.whole = !!(RAD.fill && RAD.fill.done && RAD.fill.site === site); var P = measure(s, frames(), m); if (P.length) { TK[s.id] = { site: site.id, P: P, mem: m }; TKR++; memo = {}; if (!S.play) { draw(); soon(); } } else if (e && e.site !== site.id) { delete TK[s.id]; TKR++; memo = {}; } } catch (er) { console.warn('[severe track] ' + ((er && er.message) || er)); }
    setTimeout(next1, 12);
  }
  /* A storm's spot at a time: on its measured path; after the last sweep, carried on from there at the stated motion; without a path, as the
     warnings state it. seen: measured. */
  function spotAt(s, t, key) {
    var q = posAt(s, t, key), e = TK[s.id], P = e && e.P; if (!P || !q || t < P[0].t - MIN) return q; var z = P[P.length - 1], n = posAt(s, t).n; if (t >= z.t) return t - z.t < 30 * MIN ? { p: n.mph ? step(z.p, n.to, n.mph * (t - z.t) / HOUR) : z.p, n: n, seen: true } : q;
    for (var i = 1; i < P.length; i++) if (P[i].t >= t) { var a = P[i - 1], b = P[i], f = lim((t - a.t) / (b.t - a.t), 0, 1); return { p: [a.p[0] + (b.p[0] - a.p[0]) * f, a.p[1] + (b.p[1] - a.p[1]) * f], n: n, seen: true }; } return q;
  }
  function settle(it, t) {   // one item of the list, put on its measured spot; a line of storms is shifted across, not along
    if (!it.s) return it; var q = spotAt(it.s, t, it.w.key); if (!q || !q.seen) return it; var L = null; if (q.n.line.length > 1) { var o = posAt(it.s, t), l = carry(q.n.line, q.n.p, q.n.mph ? step(q.n.p, q.n.to, q.n.mph * (t - q.n.at) / HOUR) : q.n.p), b = null, bd = 1e9; if (!o) return it;
      for (var i = 1; i < l.length; i++) { var u = kmTo(l[i - 1], l[i]), v = kmTo(l[i - 1], q.p), d2 = u[0] * u[0] + u[1] * u[1], f = d2 ? lim((u[0] * v[0] + u[1] * v[1]) / d2, 0, 1) : 0, p = [l[i - 1][0] + (l[i][0] - l[i - 1][0]) * f, l[i - 1][1] + (l[i][1] - l[i - 1][1]) * f], d = miles(p, q.p); if (d < bd) { bd = d; b = p; } } L = carry(l, b, q.p); }
    it.p = q.p; it.n = q.n; it.to = q.n.to; it.mph = q.n.mph; it.L = L; it.seen = true; return it;
  }
  /* the time of the picture on the map: the sweep's own close in, the mosaic's further out; ahead of now, the time asked for */
  function RT() { var t = T(), n = now(); if (t > n) return t; if (RAD.frame && RAD.site && MAP.a && MAP.a._ok && MAP.a.getZoom() >= 6.6) return RAD.frame.t; return MOS.shown && Math.abs(t - MOS.shown) < 15 * MIN ? Math.min(MOS.shown, n) : t; }
  /* where a storm has been, up to a time: its measured path; where no sweep has measured it (far out, on the mosaic), a smooth line through what its
     warnings stated, never one joined to the other */
  function pathOf(s, t, p) {
    if (!s.nodes.length) return [p];   // a warning that states no motion
    var e = TK[s.id], P = e && e.P && t >= e.P[0].t ? e.P.filter(function (q) { return q.t < t - 20000; }) : [], j = t, a = Math.max(s.nodes[0].at, j - 4 * HOUR), ts = [], k; if (e && e.P && nearIn()) return P.map(function (q) { return q.p; }).concat([p]);
    for (k = j; k > a + 2 * MIN; k -= 5 * MIN) ts.unshift(k); if (ts.length > 1) { if (ts[0] - a > MIN) ts.unshift(a); var g = rough(s, ts), d = kmTo(g[g.length - 1], p); ts.pop(); g.pop(); g = g.map(function (q, i) { var w = Math.exp(-(j - ts[i]) / (15 * MIN)); return by(q, d[0] * w, d[1] * w); }); } else g = [];
    return g.concat([p]);
  }

  /* ════ THE MAP ════ */
  var MAP = { lib: null, p: null, a: null, b: null, img: {}, sig: {}, ground: null, sync: false, pop: null, mos: [], err: '' };
  var F = ['Public Sans'], FB = ['Public Sans Bold'], HALO = '#0A111C';
  function boot() {   // the map library, once: about 420 KB on the wire, kept for a year under its version
    if (MAP.p) return MAP.p; var v = '?v=' + APP_VERSION;
    try { var c = document.createElement('canvas'), g = c.getContext('webgl2'); if (!g) throw new Error('no WebGL 2'); var lose = g.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext(); } catch (e) { return Promise.reject(new Error('WebGL 2 is missing or turned off')); }
    return (MAP.p = import('/vendor/maplibre-gl.js' + v).then(function (M) { MAP.lib = M; M.setWorkerUrl('/vendor/maplibre-gl-worker.js' + v); M.addProtocol('sevm', tile); var fs = document.fonts; return fs && fs.load ? Promise.all([fs.load('500 14px "Public Sans"'), fs.load('700 14px "Public Sans"')]).catch(function () {}) : null; }).catch(function (e) { MAP.p = null; throw e; }));
  }
  function fc(l) { return { type: 'FeatureCollection', features: l }; }
  function ft(g, p, id) { var o = { type: 'Feature', geometry: g, properties: p || {} }; if (id != null) o.id = id; return o; }
  function pt(p, q) { return ft({ type: 'Point', coordinates: [+p[0].toFixed(4), +p[1].toFixed(4)] }, q); }
  function ln(l, q) { return ft({ type: 'LineString', coordinates: l }, q); }
  function close(r) { var a = r[0], b = r[r.length - 1]; return a[0] === b[0] && a[1] === b[1] ? r : r.concat([a]); }
  /* the ground, from the app's own files: the states, their counties, the lakes, the land around, the numbered highways and the towns */
  function ground() {
    if (MAP.ground) return MAP.ground;
    return (MAP.ground = Promise.all([loadGround(), HRMAP._geom.overlay(), BASEMAP.load()]).then(function (r) {
      var g = D.geo, ov = r[1], bm = r[2], st = {}, one = function (i) { var a = g.arcs[i].pts, o = []; for (var k = 0; k < a.length; k += 2) o.push([+a[k].toFixed(4), +a[k + 1].toFixed(4)]); return o; };
      g.states.forEach(function (s) { s.rings.forEach(function (ring) { ring.forEach(function (i) { st[i < 0 ? ~i : i] = 1; }); }); }); var cl = [], sl = []; g.arcs.forEach(function (a, i) { (st[i] ? sl : cl).push(one(i)); });
      var fill = g.states.map(function (s) { return ft({ type: 'MultiPolygon', coordinates: s.rings.map(function (ring) { var o = []; ring.forEach(function (i) { var l = one(i < 0 ? ~i : i); if (i < 0) l.reverse(); o = o.concat(o.length ? l.slice(1) : l); }); return [close(o)]; }) }, {}); });
      var un = function (a, k) { var o = []; for (var i = 0; i < a.length; i += 2) o.push([a[i] / k, a[i + 1] / k]); return close(o); }, land = [], lakes = [];
      if (bm) { bm.land.forEach(function (x) { x.slice(1).forEach(function (rings) { (Array.isArray(rings[0]) ? rings : [rings]).forEach(function (r2) { if (Array.isArray(r2) && r2.length > 6) land.push(ft({ type: 'Polygon', coordinates: [un(r2, 100)] })); }); }); }); bm.lakes.forEach(function (x) { var rs = x[4]; if (rs && rs.length) lakes.push(ft({ type: 'Polygon', coordinates: rs.map(function (r2) { return un(r2, 1000); }) }, { n: x[1] })); }); }
      var roads = ((ov && ov.roads) || []).map(function (x) { var o = []; for (var i = 0; i < x[2].length; i += 2) o.push([x[2][i] / 1000, x[2][i + 1] / 1000]); return ln(o, { k: x[0], n: (x[0] === 'i' ? 'I-' : 'US ') + x[1] }); });
      var towns = D.places.filter(function (c) { return c[1] > 15; }).map(function (c, i) { return pt([c[2], c[1]], { n: c[0], p: c[3], r: i }); });
      return { land: fc(land), states: fc(fill), lakes: fc(lakes), county: fc([ft({ type: 'MultiLineString', coordinates: cl })]), stln: fc([ft({ type: 'MultiLineString', coordinates: sl })]), roads: fc(roads), towns: fc(towns) };
    }).catch(function (e) { MAP.ground = null; throw e; }));
  }
  var DYN = ['otlk', 'watch', 'md', 'mdn', 'warn', 'track', 'ahead', 'ticks', 'eta', 'cells', 'lsr', 'ltg', 'obs', 'fronts', 'places', 'storm', 'pin'];
  function sIn(a, b, c, d, e, f, g, h) { var o = ['interpolate', ['linear'], ['zoom']]; for (var i = 0; i < arguments.length; i++) o.push(arguments[i]); return o; }
  function style(G) {
    var src = { ofm: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } }; Object.keys(G).forEach(function (k) { src[k] = { type: 'geojson', data: G[k], tolerance: k === 'towns' ? 0.375 : 0.3, buffer: k === 'towns' ? 32 : 64, maxzoom: k === 'towns' ? 12 : 11 }; }); DYN.forEach(function (k) { src[k] = { type: 'geojson', data: fc([]), tolerance: 0.2 }; });
    var L = [], add = function (id, type, source, o) { o = o || {}; var l = { id: id, type: type }; if (source) l.source = source; Object.keys(o).forEach(function (k) { l[k] = o[k]; }); L.push(l); }, rd = function (cls) { return ['match', ['get', 'class'], cls, true, false]; }, text = function (o, p) { return { layout: Object.assign({ 'text-font': F, 'text-max-width': 9 }, o), paint: Object.assign({ 'text-color': '#D5DEEA', 'text-halo-color': HALO, 'text-halo-width': 1.4 }, p) }; };
    add('bg', 'background', null, { paint: { 'background-color': '#091120' } });
    add('land', 'fill', 'land', { paint: { 'fill-color': '#111A27' } }); add('states', 'fill', 'states', { paint: { 'fill-color': '#182335', 'fill-antialias': false } });
    add('urban', 'fill', 'ofm', { 'source-layer': 'landuse', minzoom: 7, filter: rd(['residential', 'suburb', 'neighbourhood', 'commercial', 'industrial', 'retail']), paint: { 'fill-color': '#22314A', 'fill-opacity': sIn(7, 0, 8.5, 0.85) } });
    add('lakes', 'fill', 'lakes', { paint: { 'fill-color': '#0D1B31', 'fill-opacity': sIn(8, 1, 9.5, 0) } }); add('water', 'fill', 'ofm', { 'source-layer': 'water', minzoom: 7, paint: { 'fill-color': '#0D1B31', 'fill-opacity': sIn(7, 0, 8.5, 1) } });
    add('counties', 'line', 'county', { minzoom: 4.6, paint: { 'line-color': '#8EA2BF', 'line-opacity': sIn(4.6, 0, 6, 0.2, 8, 0.38, 12, 0.3), 'line-width': sIn(5, 0.4, 9, 0.9) } });
    add('st2', 'line', 'ofm', { 'source-layer': 'transportation', minzoom: 9.6, filter: rd(['tertiary', 'minor', 'service']), paint: { 'line-color': '#7E91AD', 'line-opacity': sIn(9.6, 0, 11, 0.32, 14, 0.5), 'line-width': sIn(10, 0.4, 14, 2) } });
    add('st1', 'line', 'ofm', { 'source-layer': 'transportation', minzoom: 7.6, filter: rd(['primary', 'secondary', 'trunk']), paint: { 'line-color': '#93A5BF', 'line-opacity': sIn(7.6, 0, 9, 0.42, 12, 0.6), 'line-width': sIn(8, 0.6, 14, 3) } });
    add('us', 'line', 'roads', { minzoom: 5.6, maxzoom: 9, filter: ['!=', ['get', 'k'], 'i'], paint: { 'line-color': '#8093AF', 'line-opacity': sIn(5.6, 0, 6.6, 0.32, 8, 0.38, 9, 0), 'line-width': 0.8 } });
    add('int0', 'line', 'roads', { minzoom: 4.2, filter: ['==', ['get', 'k'], 'i'], layout: { 'line-join': 'round' }, paint: { 'line-color': '#0A111C', 'line-opacity': sIn(4.2, 0, 5.5, 0.6, 10, 0.7), 'line-width': sIn(5, 2, 9, 4.2) } });
    add('int', 'line', 'roads', { minzoom: 4.2, filter: ['==', ['get', 'k'], 'i'], layout: { 'line-join': 'round' }, paint: { 'line-color': '#A9B8CE', 'line-opacity': sIn(4.2, 0, 5.5, 0.4, 8, 0.75, 11, 0.6), 'line-width': sIn(5, 0.7, 9, 2) } });
    add('stln0', 'line', 'stln', { paint: { 'line-color': '#060B14', 'line-opacity': 0.75, 'line-width': sIn(3, 1.6, 8, 3.6) } }); add('stln', 'line', 'stln', { paint: { 'line-color': '#D3DCE8', 'line-opacity': sIn(3, 0.55, 7, 0.85), 'line-width': sIn(3, 0.6, 8, 1.5) } });
    add('otlkf', 'fill', 'otlk', { paint: { 'fill-color': ['get', 'c'], 'fill-opacity': 0.13 } }); add('otlkl', 'line', 'otlk', { paint: { 'line-color': ['get', 'c'], 'line-width': 1.6, 'line-opacity': 0.9 } });
    add('watchf', 'fill', 'watch', { paint: { 'fill-color': ['get', 'c'], 'fill-opacity': 0.055 } }); add('watchl', 'line', 'watch', { paint: { 'line-color': ['get', 'c'], 'line-opacity': sIn(6, 0.5, 8.5, 0.22), 'line-width': sIn(4, 0.6, 8, 1.2) } });
    add('mdf', 'fill', 'md', { paint: { 'fill-color': COL.md, 'fill-opacity': 0.04 } }); add('mdl', 'line', 'md', { paint: { 'line-color': COL.md, 'line-width': 1.8, 'line-dasharray': [4, 2.5] } });
    add('fr', 'line', 'fronts', { layout: { 'line-join': 'round' }, paint: { 'line-color': ['get', 'c'], 'line-width': 2.6 } }); add('frp', 'symbol', 'fronts', { filter: ['has', 'ic'], layout: { 'symbol-placement': 'line', 'symbol-spacing': 46, 'icon-image': ['get', 'ic'], 'icon-allow-overlap': true, 'icon-rotation-alignment': 'map', 'icon-ignore-placement': true } });
    add('warnf', 'fill', 'warn', { layout: { 'fill-sort-key': ['get', 'r'] }, paint: { 'fill-color': ['get', 'c'], 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 4, 0.34, 6.5, ['case', ['get', 'dim'], 0.05, 0.12], 9, ['case', ['get', 'dim'], 0.02, 0.05]] } });
    add('warn0', 'line', 'warn', { layout: { 'line-join': 'round', 'line-sort-key': ['get', 'r'] }, paint: { 'line-color': ['case', ['get', 'sel'], '#FFFFFF', '#060B14'], 'line-opacity': ['case', ['get', 'dim'], 0.16, 0.9], 'line-width': sIn(4, ['case', ['get', 'sel'], 4, 2.4], 9, ['case', ['get', 'sel'], 6.6, 4.6]) } });
    add('warnl', 'line', 'warn', { layout: { 'line-join': 'round', 'line-sort-key': ['get', 'r'] }, paint: { 'line-color': ['get', 'c'], 'line-opacity': ['case', ['get', 'dim'], 0.42, 1], 'line-width': sIn(4, 1.2, 9, ['case', ['get', 'sel'], 3.2, ['get', 'dim'], 1.4, 2.2]) } });
    add('track0', 'line', 'track', { minzoom: 4.4, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#060B14', 'line-opacity': ['case', ['get', 'sel'], 0.8, 0.4], 'line-width': ['case', ['get', 'sel'], 5.4, 3] } }); add('track', 'line', 'track', { minzoom: 4.4, layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#FFFFFF', 'line-opacity': ['case', ['get', 'sel'], 1, 0.6], 'line-width': ['case', ['get', 'sel'], 2.6, 1.3] } });
    add('ahead0', 'line', 'ahead', { minzoom: 4.8, paint: { 'line-color': '#060B14', 'line-opacity': 0.8, 'line-width': ['case', ['get', 'sel'], 5, 3.4] } }); add('ahead', 'line', 'ahead', { minzoom: 4.8, paint: { 'line-color': '#FFFFFF', 'line-opacity': ['case', ['get', 'sel'], 1, 0.75], 'line-width': ['case', ['get', 'sel'], 2.4, 1.3], 'line-dasharray': [3, 1.8] } });
    add('head', 'symbol', 'ticks', { minzoom: 4.8, filter: ['==', ['get', 'k'], 'tip'], layout: { 'icon-image': 'tip', 'icon-size': ['case', ['get', 'sel'], 1, 0.7], 'icon-rotate': ['get', 'to'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
    add('tick', 'circle', 'ticks', { filter: ['==', ['get', 'k'], 'tick'], paint: { 'circle-radius': 3.6, 'circle-color': '#fff', 'circle-stroke-color': '#060B14', 'circle-stroke-width': 1.4 } });
    add('lt', 'symbol', 'ltg', { minzoom: 6.8, layout: { 'icon-image': 'flash', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-size': sIn(6.8, 0.6, 9, 0.85) }, paint: { 'icon-opacity': ['interpolate', ['linear'], ['get', 'a'], 1, 1, 7, 0.5] } });
    add('cell', 'circle', 'cells', { minzoom: 4, paint: { 'circle-radius': ['get', 's'], 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': ['get', 'c'], 'circle-stroke-width': 1.8 } }); add('cellt', 'symbol', 'cells', Object.assign({ minzoom: 7.4 }, text({ 'text-field': ['get', 't'], 'text-size': 11, 'text-offset': [0, 1.5], 'text-font': FB }, { 'text-color': ['get', 'c'] })));
    add('town', 'symbol', 'towns', Object.assign({ minzoom: 4.2, filter: ['>=', ['get', 'p'], ['step', ['zoom'], 700, 5, 250, 5.8, 90, 6.6, 40, 7.4, 8, 8.4, 2, 9.2, 0.5, 10, 0]] }, text({ 'icon-image': ['step', ['zoom'], '', 6.4, 'dot'], 'icon-padding': 1, 'text-field': ['get', 'n'], 'symbol-sort-key': ['get', 'r'], 'text-size': ['interpolate', ['linear'], ['zoom'], 5, 11, 9, ['case', ['>=', ['get', 'p'], 50], 15, ['>=', ['get', 'p'], 5], 13, 12], 12, 15], 'text-anchor': 'left', 'text-offset': ['step', ['zoom'], ['literal', [0, 0]], 6.4, ['literal', [0.5, 0]]], 'text-padding': 3 })));
    add('ref', 'symbol', 'ofm', Object.assign({ 'source-layer': 'transportation_name', minzoom: 8, filter: ['all', ['has', 'ref'], ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], true, false], ['<=', ['length', ['get', 'ref']], 6]] }, { layout: { 'symbol-placement': 'line', 'symbol-spacing': 340, 'text-field': ['concat', ['match', ['get', 'network'], 'us-interstate', 'I-', ''], ['get', 'ref']], 'text-font': FB, 'text-size': 10, 'text-rotation-alignment': 'viewport', 'text-pitch-alignment': 'viewport' }, paint: { 'text-color': '#B9C7DB', 'text-halo-color': '#243248', 'text-halo-width': 2.4 } }));
    add('street', 'symbol', 'ofm', Object.assign({ 'source-layer': 'transportation_name', minzoom: 12.5 }, { layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': F, 'text-size': 11 }, paint: { 'text-color': '#AFBDD1', 'text-halo-color': HALO, 'text-halo-width': 1.2 } }));
    add('ob', 'symbol', 'obs', { layout: { 'icon-image': ['get', 'ic'], 'icon-rotate': ['get', 'd'], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'text-field': ['format', ['get', 't'], { 'text-color': '#FF8A7A' }, '\n', {}, ['get', 'dp'], { 'text-color': '#6EE7A0' }], 'text-font': FB, 'text-size': 11.5, 'text-offset': [-1.5, 0], 'text-optional': false, 'symbol-sort-key': ['get', 'r'], 'text-padding': 5 }, paint: { 'text-halo-color': HALO, 'text-halo-width': 1.4 } });
    add('tickt', 'symbol', 'ticks', Object.assign({ filter: ['==', ['get', 'k'], 'tick'] }, text({ 'text-field': ['get', 't'], 'text-size': 11.5, 'text-font': FB, 'text-offset': [0, -1.1] }, { 'text-color': '#fff', 'text-halo-width': 1.8 })));
    add('etad', 'circle', 'eta', { paint: { 'circle-radius': 4.6, 'circle-color': '#FFE27A', 'circle-stroke-color': '#060B14', 'circle-stroke-width': 1.6 } });
    add('eta', 'symbol', 'eta', text({ 'text-field': ['format', ['get', 'n'], { 'font-scale': 1 }, '\n', {}, ['get', 't'], { 'font-scale': 0.86, 'text-color': '#FFE27A' }], 'text-size': 14.5, 'text-font': FB, 'text-justify': 'auto', 'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': 0.7, 'symbol-sort-key': ['get', 'r'], 'text-padding': 2 }, { 'text-color': '#fff', 'text-halo-width': 2 }));
    add('lsrc', 'circle', 'lsr', { layout: { 'circle-sort-key': ['get', 'r'] }, paint: { 'circle-radius': sIn(4, ['get', 'sm'], 7, ['get', 'lg']), 'circle-color': '#0A111C', 'circle-stroke-color': ['get', 'c'], 'circle-stroke-width': sIn(4, 1.2, 7, 2) } });
    add('lsrt', 'symbol', 'lsr', { minzoom: 5.4, layout: { 'text-field': ['get', 't'], 'text-font': FB, 'text-size': sIn(5.4, 8, 8, 10.5), 'text-allow-overlap': true, 'text-ignore-placement': true }, paint: { 'text-color': ['get', 'c'] } });
    add('mdt', 'symbol', 'mdn', text({ 'text-field': ['get', 't'], 'text-size': 13, 'text-font': FB, 'text-anchor': 'bottom', 'text-offset': [0, -0.2], 'text-allow-overlap': true }, { 'text-color': '#8ADCFF', 'text-halo-width': 2 }));
    add('home', 'symbol', 'places', text({ 'icon-image': 'star', 'icon-allow-overlap': true, 'text-field': ['step', ['zoom'], '', 5.6, ['get', 'n']], 'text-size': 13, 'text-font': FB, 'text-anchor': 'top', 'text-offset': [0, 0.7], 'text-optional': true }, { 'text-color': '#BFE3FF' }));
    add('spot', 'circle', 'storm', { minzoom: 4.6, filter: ['!', ['get', 'bare']], paint: { 'circle-radius': ['case', ['get', 'sel'], 6, 4], 'circle-color': ['get', 'c'], 'circle-stroke-color': '#fff', 'circle-stroke-width': ['case', ['get', 'sel'], 2.4, 1.4], 'circle-opacity': ['case', ['get', 'est'], 0.55, 1] } });
    add('storm', 'symbol', 'storm', { layout: { 'icon-image': ['get', 'ic'], 'icon-anchor': ['coalesce', ['get', 'an'], 'bottom'], 'icon-offset': ['coalesce', ['get', 'of'], ['literal', [0, -7]]], 'icon-allow-overlap': true, 'icon-ignore-placement': false, 'symbol-sort-key': ['get', 'r'], 'icon-size': sIn(3.4, 0.74, 5.5, 0.94, 8, 1.08) }, paint: { 'icon-opacity': ['case', ['get', 'est'], 0.75, ['get', 'dim'], 0.75, 1] } });
    add('pin', 'symbol', 'pin', text({ 'icon-image': 'pin', 'icon-anchor': 'bottom', 'icon-allow-overlap': true, 'text-field': ['get', 'n'], 'text-size': 14, 'text-font': FB, 'text-anchor': 'top', 'text-offset': [0, 0.3] }, { 'text-color': '#fff', 'text-halo-width': 2 }));
    return { version: 8, sources: src, layers: L };
  }

  /* ════ marks drawn once and named ════ */
  function ico(w, h, fn) { var k = 3, c = document.createElement('canvas'); c.width = w * k; c.height = h * k; var x = c.getContext('2d'); x.scale(k, k); fn(x, w, h); return { d: x.getImageData(0, 0, c.width, c.height), k: k }; }
  function glyph(x, ph, cx, cy, s, col) {   // tornado: a funnel; severe: a bolt; flood: a drop; squall: a flake; wind: streaks
    x.fillStyle = x.strokeStyle = col; x.lineJoin = x.lineCap = 'round'; x.beginPath();
    if (ph === 'to') { x.lineWidth = s * 0.24; [[-1, -0.82, 1], [-0.62, -0.28, 0.72], [-0.2, 0.26, 0.42], [0.06, 0.8, 0.22]].forEach(function (l) { x.moveTo(cx + l[0] * s, cy + l[1] * s); x.lineTo(cx + l[2] * s, cy + l[1] * s); }); x.stroke(); }
    else if (ph === 'sv') { [[0.24, -1], [-0.62, 0.14], [-0.06, 0.14], [-0.26, 1], [0.64, -0.22], [0.06, -0.22]].forEach(function (p, i) { x[i ? 'lineTo' : 'moveTo'](cx + p[0] * s, cy + p[1] * s); }); x.closePath(); x.fill(); }
    else if (ph === 'ff') { x.moveTo(cx, cy - s); x.bezierCurveTo(cx + 0.3 * s, cy - 0.4 * s, cx + 0.78 * s, cy, cx + 0.78 * s, cy + 0.36 * s); x.arc(cx, cy + 0.3 * s, 0.78 * s, 0.08, Math.PI - 0.08); x.bezierCurveTo(cx - 0.78 * s, cy, cx - 0.3 * s, cy - 0.4 * s, cx, cy - s); x.fill(); }
    else if (ph === 'sq') { x.lineWidth = s * 0.24; for (var i = 0; i < 3; i++) { var a = i * Math.PI / 3; x.moveTo(cx - Math.cos(a) * s, cy - Math.sin(a) * s); x.lineTo(cx + Math.cos(a) * s, cy + Math.sin(a) * s); } x.stroke(); }
    else { x.lineWidth = s * 0.26; [-0.6, 0, 0.6].forEach(function (d) { x.moveTo(cx - s, cy + d * s); x.lineTo(cx + s * (d ? 0.5 : 1), cy + d * s); }); x.stroke(); }
  }
  function badge(it, sel) {   // solid: seen or worse; outlined: indicated by radar, or a base warning
    var th = threat(it.w), key = ['b', it.w.ph, it.num, sel ? 1 : 0, th.sure ? 1 : 0, th.col].join('|'); if (MAP.img[key]) return key; var n = it.num ? String(it.num) : '', w = 24 + (n ? 3 + n.length * 8.2 : 0), h = 24, dark = it.w.ph === 'sv' || it.w.ph === 'ff';
    MAP.img[key] = ico(w + 6, h + 6, function (x) { x.translate(3, 3); var r = 6, path = function (g) { x.beginPath(); x.moveTo(-g + r, -g); x.arcTo(w + g, -g, w + g, h + g, r + g); x.arcTo(w + g, h + g, -g, h + g, r + g); x.arcTo(-g, h + g, -g, -g, r + g); x.arcTo(-g, -g, w + g, -g, r + g); x.closePath(); };
      path(sel ? 2.6 : 1.4); x.fillStyle = sel ? '#fff' : '#060B14'; x.fill(); path(0); x.fillStyle = th.sure ? th.col : '#0E1828'; x.fill(); if (!th.sure) { path(-0.9); x.lineWidth = 1.8; x.strokeStyle = th.col; x.stroke(); }
      var ink = th.sure ? (dark ? '#141003' : '#fff') : th.col; glyph(x, it.w.ph, 12, 12, 6.2, ink); if (n) { x.fillStyle = th.sure ? ink : '#fff'; x.font = '700 14px "Public Sans", system-ui, sans-serif'; x.textBaseline = 'middle'; x.fillText(n, 21.5, 12.8); } });
    both(function (m) { put1(m, key); }); return key;
  }
  function put1(m, key) { if (!m.hasImage(key)) m.addImage(key, MAP.img[key].d, { pixelRatio: MAP.img[key].k }); }
  function stdImages() {
    if (MAP.img.tip) return; var I = MAP.img;
    I.tip = ico(18, 18, function (x) { x.beginPath(); x.moveTo(9, 1); x.lineTo(16, 15); x.lineTo(9, 11.6); x.lineTo(2, 15); x.closePath(); x.fillStyle = '#fff'; x.strokeStyle = '#060B14'; x.lineWidth = 1.4; x.lineJoin = 'round'; x.stroke(); x.fill(); });
    I.dot = ico(7, 7, function (x) { x.beginPath(); x.arc(3.5, 3.5, 2.2, 0, 7); x.fillStyle = '#E6EDF6'; x.strokeStyle = '#060B14'; x.lineWidth = 1; x.fill(); x.stroke(); });   // a town's: part of its name, so neither shows without the other
    I.flash = ico(12, 16, function (x) { [[7.4, 1], [2, 9], [5.4, 9], [4.2, 15], [10, 6.4], [6.4, 6.4]].forEach(function (p, i) { x[i ? 'lineTo' : 'moveTo'](p[0], p[1]); }); x.closePath(); x.lineJoin = 'round'; x.lineWidth = 2; x.strokeStyle = '#060B14'; x.stroke(); x.fillStyle = '#FFF6B0'; x.fill(); });
    I.star = ico(20, 20, function (x) { x.beginPath(); for (var i = 0; i < 10; i++) { var a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 3.6 : 8.2; x[i ? 'lineTo' : 'moveTo'](10 + Math.cos(a) * r, 10.6 + Math.sin(a) * r); } x.closePath(); x.lineWidth = 3; x.lineJoin = 'round'; x.strokeStyle = '#060B14'; x.stroke(); x.fillStyle = '#7CC0EE'; x.fill(); });
    I.pin = ico(24, 32, function (x) { x.beginPath(); x.arc(12, 12, 9, Math.PI * 0.86, Math.PI * 0.14); x.lineTo(12, 30); x.closePath(); x.fillStyle = '#7CC0EE'; x.strokeStyle = '#060B14'; x.lineWidth = 1.6; x.fill(); x.stroke(); x.beginPath(); x.arc(12, 12, 3.4, 0, 7); x.fillStyle = '#060B14'; x.fill(); });
    var pips = function (id, a, b) { I[id] = ico(34, 20, function (x) { [[9, a, -1], [25, b, 1]].forEach(function (p) { if (!p[1]) return; x.fillStyle = p[1][1]; x.beginPath(); var up = p[1][2] === 1 ? 1 : -1; if (p[1][0] === 'tri') { x.moveTo(p[0] - 6, 10); x.lineTo(p[0] + 6, 10); x.lineTo(p[0], 10 + up * 8); } else x.arc(p[0], 10, 6, 0, Math.PI, up < 0); x.closePath(); x.fill(); }); }); };
    pips('f-COLD', ['tri', '#4F8DFD', 1], ['tri', '#4F8DFD', 1]); pips('f-WARM', ['arc', '#FF5A5A', 1], ['arc', '#FF5A5A', 1]); pips('f-STNRY', ['tri', '#4F8DFD', 1], ['arc', '#FF5A5A', 0]); pips('f-OCFNT', ['tri', '#B567E8', 1], ['arc', '#B567E8', 1]);
    for (var k = 0; k <= 80; k += 5) (function (kt) { I['w' + kt] = ico(34, 34, function (x) { x.strokeStyle = '#E6EDF6'; x.fillStyle = '#E6EDF6'; x.lineWidth = 1.4; x.lineCap = 'round'; x.beginPath(); x.arc(17, 17, 2.4, 0, 7); x.fill(); if (kt < 3) return; x.beginPath(); x.moveTo(17, 17); x.lineTo(17, 2); var y = 2, r = kt; while (r >= 50) { x.moveTo(17, y); x.lineTo(24, y + 1); x.lineTo(17, y + 4); y += 5; r -= 50; } while (r >= 10) { x.moveTo(17, y); x.lineTo(24, y - 2); y += 3; r -= 10; } if (r >= 5) { if (y === 2) y += 3; x.moveTo(17, y); x.lineTo(20.6, y - 1); } x.stroke(); }); })(k);
  }

  /* ════ one or two maps, moving as one ════ */
  function both(fn) { if (MAP.a && MAP.a._ok) fn(MAP.a, MAP.a._disc); if (MAP.b && MAP.b._ok) fn(MAP.b, MAP.b._disc); }
  function mk(host, mom, cam) {
    var M = MAP.lib; return ground().then(function (G) {
      stdImages(); var m = new M.Map({ container: host, style: style(G), center: cam ? cam.center : [-96.5, 38.6], zoom: cam ? cam.zoom : 3.6, minZoom: 2.6, maxZoom: 14, attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, maxPitch: 0, renderWorldCopies: false, fadeDuration: 120, localIdeographFontFamily: '"Public Sans", system-ui, sans-serif', maxBounds: [[-179, 2], [-28, 73]], canvasContextAttributes: { antialias: true } });
      m.touchZoomRotate.disableRotation(); if (m.keyboard) m.keyboard.disable(); m._disc = Disc(mom); m._mos = {}; m._sig = {};
      m.on('error', function (e) { var s = String((e.error && e.error.message) || ''); if (/openfreemap|sevm|AbortError|HTTP|Failed to fetch|NetworkError|Load failed/i.test(s + ' ' + ((e.source && e.source.url) || ''))) return; console.warn('[severe map] ' + s); });
      return new Promise(function (res) { m.on('load', function () {
        Object.keys(MAP.img).forEach(function (k) { put1(m, k); }); m.addLayer(m._disc, 'counties'); m._ok = true;
        m.on('move', function (e) { if (!MAP.b || !MAP.b._ok || !MAP.a._ok || MAP.sync || !S.two) return; var o = m === MAP.a ? MAP.b : MAP.a; MAP.sync = true; o.jumpTo({ center: m.getCenter(), zoom: m.getZoom() }); MAP.sync = false; });
        if (!MAP.a) m.on('move', ruler); m.on('click', function (e) { tap(m, e); }); var hand = function (e) { if (e && e.originalEvent) { S.free = true; recentre(); } }; m.on('dragstart', hand); m.on('zoomstart', hand);
        m.on('moveend', function () { if (m !== MAP.a || MAP.sync) return; clearTimeout(MAP.mt); MAP.mt = setTimeout(moved, 180); });
        m.on('mousemove', function (e) { var h = hit(m, e.point, 3); m.getCanvas().style.cursor = h ? 'pointer' : ''; }); res(m); }); });
    });
  }
  function ruler() {   // the longest round distance that fits in about a hundred points
    var e = q('.sp-scale'), m = MAP.a; if (!e || !m) return; var c = m.getContainer().clientHeight / 2, a = m.unproject([0, c]), b = m.unproject([100, c]), mi = miles([a.lng, a.lat], [b.lng, b.lat]), d = 1; [1, 2, 5, 10, 20, 50, 100, 200, 500].forEach(function (k) { if (k <= mi * 1.02) d = k; }); var w = R(d / mi * 100); if (e._w === w + '|' + d) return; e._w = w + '|' + d; e.firstChild.style.width = w + 'px'; e.lastChild.textContent = d + ' mi';
  }
  function moved() { ruler(); if (!S.on || !MAP.a) return; chooseSite(); if (S.two !== twoUp()) product(); draw(); mosaic(); loadTracks(); if (S.lay.ltg) lightning(); }
  function set(k, data) { var s = JSON.stringify(data); both(function (m) { if (m._sig[k] === s) return; m._sig[k] = s; var x = m.getSource(k); if (x) x.setData(data); }); }

  /* the national picture for the time shown: the new one is put up unseen, and takes over when its tiles are in */
  function mosaic() {
    var f = mosAt(Math.min(T(), now())), z = MAP.a ? MAP.a.getZoom() : 4, pol = !!(RAD.frame && RAD.site); MOS.want = f.key; MOS.f = f;
    both(function (m) {
      ensure(m, f); m._mos[f.key].used = Date.now(); var show = function () {
        if (!m._ok || !m.getLayer('m-' + f.key)) return; if (MOS.want !== f.key) return; Object.keys(m._mos).forEach(function (k) { m.setPaintProperty('m-' + k, 'raster-opacity', k === f.key ? over() : 0); }); var sw = m._cur !== f.key; m._cur = f.key; key(); if (m === MAP.a && MOS.shown !== f.t) { MOS.shown = f.t; if (sw) draw(); } };
      if (m._cur === f.key) { show(); return; } if (!m._cur || ready(m, f.key)) { show(); return; }
      clearTimeout(m._wt); var n = 0, wait = function () { if (MOS.want !== f.key || !m._ok) return; if (ready(m, f.key) || ++n > 24) show(); else m._wt = setTimeout(wait, 120); }; wait();
      var ks = Object.keys(m._mos); if (ks.length > 40) { ks.sort(function (a, b) { return m._mos[a].used - m._mos[b].used; }); ks.slice(0, ks.length - 40).forEach(function (k) { if (k === m._cur || k === f.key) return; m.removeLayer('m-' + k); m.removeSource('m-' + k); delete m._mos[k]; }); }
    });
  }
  function over() { var a = T() > now() ? 0.35 : 0.9; return RAD.frame && RAD.site ? ['interpolate', ['linear'], ['zoom'], 6.4, a, 6.7, 0] : a; }   // fainter ahead of now: the radar cannot see there
  function ready(m, k) { try { return m.isSourceLoaded('m-' + k); } catch (e) { return false; } }
  function ensure(m, f) {
    if (m._mos[f.key]) return; var id = 'm-' + f.key; m.addSource(id, { type: 'raster', tiles: [f.url], tileSize: f.size, minzoom: 2, maxzoom: 8, bounds: [-130, 20, -60, 55] });
    m.addLayer({ id: id, type: 'raster', source: id, paint: { 'raster-opacity': 0, 'raster-opacity-transition': { duration: 0, delay: 0 }, 'raster-fade-duration': 0, 'raster-resampling': 'linear' } }, 'polar'); m._mos[f.key] = { used: Date.now() };
  }
  function polar(f) { both(function (m, d) { d.f = f; d.alpha = T() > now() ? 0.38 : 0.92; m.triggerRepaint(); Object.keys(m._mos).forEach(function (k) { if (k === m._cur) m.setPaintProperty('m-' + k, 'raster-opacity', over()); }); }); var s = f && T(); return s; }
  function motion() { var it = S.sel ? find(S.sel) : null, m = it && it.w.mot && it.w.mot.kt && S.lay.srv ? [it.w.mot.kt * Math.sin(it.w.mot.to * D2R), it.w.mot.kt * Math.cos(it.w.mot.to * D2R)] : null; both(function (x, d) { d.mot = m; d.soft = S.lay.smooth; x.triggerRepaint(); }); return !!m; }

  /* ════ putting the time shown on the map ════ */
  function shown(it) { return !S.only || it.w.ph === S.only || (S.only === 'other' && !/^(to|sv|ff)$/.test(it.w.ph)); }
  function view() {   // the items at the time shown; ahead of now, today's storms carried on
    var t = T(), n = now(); if (t <= n) return at(t); return at(n).map(function (it) { var o = Object.assign({}, it), h = (t - n) / HOUR; o.p = it.to != null && it.mph ? step(it.p, it.to, it.mph * h) : it.p; o.est = true; o.act = it.act.filter(function (w) { return w.end > t; }); o._ahead = null; return o; });
  }
  function calm(fn) { if (!S.play) return fn(); var k = S.t; S.t = null; try { return fn(); } finally { S.t = k; } }   // while the loop runs, the list and the storm's page stay on now
  function pick() { return S.sel ? view().filter(function (it) { return it.id === S.sel; })[0] || gone(S.sel) : null; }
  function carry(l, from, to) { return l.map(function (p) { return [p[0] + to[0] - from[0], p[1] + to[1] - from[1]]; }); }
  function draw() {
    if (!S.on || !MAP.a || !MAP.a._ok) return; var t = T(), n = now(), l = view(), fut = t > n, rt = RT(), sel = pick(), warn = [], storm = [], track = [], ahd = [], ticks = [], eta = [];   // rt: everything about a storm is drawn at the time of the picture under it (v3.175.0)
    if (sel && sel.over && !(sel.s && rt < sel.s.t0 - 15 * MIN)) l = l.concat([sel]);
    l.forEach(function (it) {
      var on = sel && it.id === sel.id, dim = !!sel && !on; if (!on && !shown(it)) return; var th = threat(it.w), c = th.col, z = it.w.z, q1 = it.s && !fut ? spotAt(it.s, rt, it.w.key) : null, p = q1 ? q1.p : it.p;
      if (!it.over) it.act.forEach(function (w) { warn.push(ft({ type: 'MultiPolygon', coordinates: w.rings.map(function (r) { return [close(r)]; }) }, { id: it.id, key: w.key, c: threat(w).col, r: SEVL._rankOf(w) + (on ? 200 : 0), sel: !!on && w === it.w, dim: dim })); });
      storm.push(pt(p, { id: it.id, bare: !it.s, ic: badge(it, on), nw: it.num ? String(it.num).length : 0, c: it.over ? '#8FA1B8' : c, r: it.rank + (on ? 300 : 0), sel: !!on, dim: dim, est: !!it.est }));
      if (it.s) { var now1 = fut ? at(n).filter(function (x) { return x.id === it.id; })[0] : null, P = pathOf(it.s, fut ? n : rt, now1 ? now1.p : p); if (P.length > 1) track.push(ln(P, { sel: !!on })); }
      if (it.to != null && it.mph > 4 && !it.over) {
        var left = Math.max(15, Math.min(on ? 60 : 40, (it.end - t) / MIN)), t0 = fut ? t : rt, e = step(p, it.to, it.mph * left / 60); ahd.push(ln([p, e], { sel: !!on })); ticks.push(pt(e, { k: 'tip', to: it.to, sel: !!on }));
        if (on) for (var q = Math.ceil((t0 + 4 * MIN) / (15 * MIN)) * 15 * MIN; q < t0 + (left - 2) * MIN; q += 15 * MIN) ticks.push(pt(step(p, it.to, it.mph * (q - t0) / HOUR), { k: 'tick', t: hm(q, z, 2), to: it.to }));
      }
      if (on) {
        if (!it.over && !S.play) ahead(it, t).forEach(function (x, i) { if (fut && x.eta < 0) return; eta.push(pt([x.lo, x.la], { n: x.name, t: x.eta < 1 ? 'now' : hm(t + x.eta * MIN, z, 1), r: i })); });
      }
    });
    if (!S.play) { set('eta', fc(eta)); set('ticks', fc(ticks)); set('ahead', fc(ahd)); } else { set('ticks', fc([])); set('eta', fc([])); set('ahead', fc([])); }
    apart(storm); set('warn', fc(warn)); set('storm', fc(storm)); set('track', fc(track)); reports(sel, t); if (!S.play) still(t);
  }
  /* badges that would lie on each other: the more dangerous keeps its place above the storm's spot, the next goes to its right, its left or below */
  function apart(l) {
    var m = MAP.a, z = m.getZoom(), k = z < 5.5 ? 0.86 : 1.02, held = []; l.slice().sort(function (a, b) { return b.properties.r - a.properties.r; }).forEach(function (f) {
      var p = m.project(f.geometry.coordinates), w = (30 + f.properties.nw * 9) * k, h = 28 * k, spots = [['bottom', 0, -7, -w / 2, -h - 7], ['left', 8, 0, 8, -h / 2], ['right', -8, 0, -w - 8, -h / 2], ['top', 0, 7, -w / 2, 7]], best = null, cost = 1e9;
      spots.forEach(function (s, i) { var x = p.x + s[3], y = p.y + s[4], c = i; held.forEach(function (b) { var ox = Math.min(x + w, b[2]) - Math.max(x, b[0]), oy = Math.min(y + h, b[3]) - Math.max(y, b[1]); if (ox > 0 && oy > 0) c += 5 + ox * oy / 20; }); if (c < cost) { cost = c; best = s; } });
      f.properties.an = best[0]; f.properties.of = [best[1], best[2]]; held.push([p.x + best[3], p.y + best[4], p.x + best[3] + w, p.y + best[4] + h]); });
  }
  function cold(m) { return /SNOW|ICE\b|ICING|FREEZING|BLIZZARD|WINTER|SLEET/i.test(m.about || '') && !/SEVERE|TORNADO|HAIL/i.test(m.about || '') ? 1 : 0; }   // a winter discussion: listed, not drawn here
  function reports(sel, t) {
    var out = [], mine = {}; if (sel && S.lay.lsr) reportsFor(sel).forEach(function (r) { mine[r.t + '|' + r.lo + r.la] = 1; });
    if (S.lay.lsr) D.lsr.forEach(function (r) { var own = mine[r.t + '|' + r.lo + r.la]; if (r.t > t + MIN || (!own && t - r.t > 2 * HOUR)) return; var k = r.k[1], m = +r.mag; out.push(pt([r.lo, r.la], { c: r.k[2], t: k === 'H' && m ? m.toFixed(2).replace(/^0/, '').replace(/\.?0+$/, '') : k === 'W' && m ? String(R(m)) : k, r: k === 'T' ? 1e4 : 1e3 - (t - r.t) / MIN, sm: k === 'T' ? 5 : 3.2, lg: k === 'T' ? 11 : 10, i: D.lsr.indexOf(r) })); });
    set('lsr', fc(out));
  }
  function still(t) {   // what does not move with the storms
    var n = now(), lv = t > n - 6 * MIN;
    set('watch', fc(S.lay.watch && lv ? D.watch.map(function (w) { return ft({ type: 'MultiPolygon', coordinates: w.rings.map(function (r) { return [close(r)]; }) }, { c: w.type === 'Tornado Watch' ? '#FF7A6B' : '#FFD68A', n: w.num || '' }); }) : []));
    set('md', fc(S.lay.md && lv ? D.md.map(function (m, i) { return cold(m) ? null : ft({ type: 'MultiPolygon', coordinates: m.rings.map(function (r) { return [close(r)]; }) }, { i: i }); }).filter(Boolean) : []));
    set('mdn', fc(S.lay.md && lv ? D.md.map(function (m, i) { if (cold(m)) return null; var b = null; m.rings.forEach(function (r) { r.forEach(function (p) { if (!b || p[1] > b[1]) b = p; }); }); return b ? pt(b, { i: i, t: 'MD ' + m.num }) : null; }).filter(Boolean) : []));
    set('otlk', fc((S.lay.otlk || S.tab === 'outlook') && !S.sel && D.otlk ? D.otlk.features.filter(function (f) { return f.geometry && f.properties && CAT[f.properties.LABEL]; }).map(function (f) { return ft(f.geometry, { c: CAT[f.properties.LABEL][1] }); }) : []));
    set('cells', fc(S.lay.cells && lv && D.cells ? D.cells.filter(function (c) { return c.tvs || +c.meso >= 5 || c.size >= 1; }).map(function (c, i) { return pt([c.lon, c.lat], { c: c.tvs ? '#FF4FFF' : +c.meso >= 5 ? '#FFE27A' : '#5AB4FF', s: c.tvs ? 10 : 7, t: c.tvs ? 'TVS' : +c.meso >= 5 ? 'Rotation' : c.size + ' in', i: D.cells.indexOf(c) }); }) : []));
    set('places', fc(S.lay.places ? D.mine.map(function (p) { return pt([p.lo, p.la], { n: p.name.split(',')[0] }); }) : []));
    set('pin', fc(S.pin ? [pt([S.pin.lo, S.pin.la], { n: S.pin.name })] : []));
    var r5 = RT(); set('ltg', fc(S.lay.ltg && live() && D.ltg ? D.ltg.filter(function (f) { return f.t > r5 - 5 * MIN && f.t < r5 + MIN; }).map(function (f) { return pt([f.lon != null ? f.lon : f.lo, f.lat != null ? f.lat : f.la], { a: Math.max(0, (Date.now() - f.t) / MIN) }); }) : []));
    set('obs', fc(S.lay.obs && lv && D.obs ? D.obs.map(function (o, i) { return pt([o.lo, o.la], { t: o.tf == null ? '' : String(R(o.tf)), dp: o.df == null ? '' : String(R(o.df)), ic: 'w' + Math.min(80, R((o.kt || 0) / 5) * 5), d: typeof o.dir === 'number' ? o.dir : 0, r: i, i: i }); }) : []));
    set('fronts', fc(S.lay.fronts && lv && D.fronts ? D.fronts.fronts.map(function (f) { var c = { COLD: '#4F8DFD', WARM: '#FF5A5A', STNRY: '#A9B6C9', OCFNT: '#B567E8', TROF: '#D59A4A' }[f.k] || '#A9B6C9', q = { c: c }; if (f.k !== 'TROF') q.ic = 'f-' + f.k; return ln(f.pts.map(function (p) { return [p[1], p[0]]; }), q); }) : []));
  }

  /* ════ rotation and hail tracks of the past hour, under the radar, round the storm open or the map's middle ════ */
  var TRK = { key: '', at: 0, d: null, cv: null, busy: false };
  function loadTracks(force) {
    if (!MAP.a || !MAP.a._ok) return; var m = MAP.a, z = m.getZoom(), ok = S.lay.trk && !S.asof && z >= 6.8 && T() > now() - 6 * MIN && typeof MRTRK !== 'undefined'; if (!ok) { trkShow(null); return; }
    var it = S.sel && !S.free ? pick() : null, c = it ? it.p : m.getCenter().toArray(), h = 1.5, k = Math.cos(c[1] * D2R), box = [c[0] - h / k, c[1] - h, c[0] + h / k, c[1] + h];
    if (TRK.d && Date.now() - TRK.at < 110000 && Math.abs(TRK.c[0] - c[0]) * k < 0.6 && Math.abs(TRK.c[1] - c[1]) < 0.6) { trkShow(TRK.d); return; } if (TRK.busy) return; TRK.busy = true;
    MRTRK.both(60, box).then(function (G) {
      TRK.busy = false; TRK.at = Date.now(); TRK.c = c; var a = merc(box[0], box[3]), b = merc(box[2], box[1]), W = 1200, H = R(W * (b[1] - a[1]) / (b[0] - a[0])), cv = document.createElement('canvas'); cv.width = W; cv.height = H; MRTRK.paint(cv.getContext('2d'), function (lo, la) { var q = merc(lo, la); return [(q[0] - a[0]) / (b[0] - a[0]) * W, (q[1] - a[1]) / (b[1] - a[1]) * H]; }, W, H, G, 1);
      TRK.G = G; TRK.cv = cv; TRK.d = { url: 'sevm://trk/' + TRK.at, c: [[box[0], box[3]], [box[2], box[3]], [box[2], box[1]], [box[0], box[1]]], n: TRK.at }; if (S.on) { trkShow(TRK.d); panel(); }
    }, function () { TRK.busy = false; TRK.at = Date.now() - 80000; });
  }
  function trkShow(d) { both(function (m) { var on = m._trk || 0, n = d ? d.n : 0; if (on === n) return; if (m.getLayer('trk')) { m.removeLayer('trk'); m.removeSource('trk'); } m._trk = n; if (d) { m.addSource('trk', { type: 'image', url: d.url, coordinates: d.c }); m.addLayer({ id: 'trk', type: 'raster', source: 'trk', paint: { 'raster-opacity': 0.5, 'raster-fade-duration': 0 } }, 'polar'); } }); }

  /* ════ a tap on the map ════ */
  function hit(m, p, r) { var l = ['storm', 'spot', 'lsrc', 'mdt', 'cell', 'ob', 'home'], f = m.queryRenderedFeatures([[p.x - r, p.y - r], [p.x + r, p.y + r]], { layers: l }); if (f.length) { f.sort(function (a, b) { return l.indexOf(a.layer.id) - l.indexOf(b.layer.id); }); return f[0]; } f = m.queryRenderedFeatures([p.x, p.y], { layers: ['warnf'] }); if (f.length) return f.sort(function (a, b) { return b.properties.r - a.properties.r; })[0]; return null; }
  function tap(m, e) {
    menu(''); var h = hit(m, e.point, 10), ll = [e.lngLat.lng, e.lngLat.lat]; if (h) { var id = h.layer.id, q = h.properties;
      if (id === 'storm' || id === 'spot' || (id === 'warnf' && q.id !== S.sel)) { go(q.id); return; }
      if (id === 'lsrc') { var r = D.lsr[q.i]; pop(m, [r.lo, r.la], '<b style="color:' + r.k[2] + '">' + esc(lsrHead(r)) + '</b><span>' + esc(r.city + (r.st ? ', ' + r.st : '')) + '</span><span>' + esc(hm(r.t) + ', ' + since(now() - r.t) + (r.src ? '. ' + r.src : '')) + '</span>' + (r.remark ? '<p>' + esc(r.remark) + '</p>' : '')); return; }
      if (id === 'mdt') { var md = D.md[q.i]; pop(m, ll, '<b>SPC Mesoscale Discussion ' + esc(md.num) + '</b><span>' + esc((md.about || '').toLowerCase().replace(/\.\.\./g, ', ').replace(/^./, function (c) { return c.toUpperCase(); }) + (md.exp ? ', until ' + hm(md.exp) : '')) + '</span>' + (md.url ? '<a href="' + esc(md.url) + '" target="_blank" rel="noopener">Read it at SPC</a>' : '')); return; }
      if (id === 'cell') { var c = D.cells[q.i]; pop(m, [c.lon, c.lat], '<b>Radar storm cell ' + esc(c.id) + '</b><span>' + esc(c.rad.toUpperCase()) + ' at ' + esc(hm(c.t)) + '</span><p>' + esc([c.tvs ? 'Tornadic vortex signature' : c.meso ? 'Rotation, strength ' + c.meso : 'No rotation flagged', c.size ? 'hail to ' + c.size + ' in' : 'no hail', c.top != null ? 'top ' + R(c.top) + ',000 ft' : '', c.dbz != null ? c.dbz + ' dBZ' : ''].filter(Boolean).join(', ')) + '.</p>'); return; }
      if (id === 'ob') { var o = D.obs[q.i], T0 = USNOW._t; pop(m, [o.lo, o.la], '<b>' + esc(o.name) + '</b><span>' + esc(o.id + ', ' + hm(o.t)) + '</span><p>' + esc(R(o.tf) + '\u00b0F' + (o.df != null ? ', dewpoint ' + R(o.df) + '\u00b0F' : '') + '. Wind ' + T0.windText(o) + '. ' + T0.skyText(o)) + '</p><button type="button" class="sp-btn" data-sp-open="' + esc(o.id) + '">Open forecast</button>'); return; }
    }
    reading(m, ll);
  }
  function reading(m, ll) {   // the radar's value at a spot, the ground there, and what is coming to it
    var f = RAD.frame, rows = [], tn = around(ll, 25)[0]; if (f && RAD.site) { var v = gateAt(f, 'REF', ll), w = gateAt(f, 'VEL', ll), km = miles([f.lon, f.lat], ll) * 1.609344, ke = 6371 * 4 / 3, hk = Math.sqrt(km * km + ke * ke + 2 * km * ke * Math.sin(0.5 * D2R)) - ke;
      if (v != null && isFinite(v)) rows.push('Echo ' + R(v) + ' dBZ'); else if (v !== undefined) rows.push('No echo'); if (w === Infinity) rows.push('Wind range-folded'); else if (w != null) rows.push('Wind ' + R(Math.abs(w) * 2.23694) + ' mph ' + (w < 0 ? 'toward' : 'away from') + ' the radar'); if (km < 460) rows.push('Beam ' + (R(hk * 3280.84 / 100) * 100).toLocaleString('en-US') + ' ft up'); }
    var name = tn ? (tn[0] < 1.5 ? full(tn[1]) : R(tn[0]) + ' mi ' + dir(bearing([tn[1][2], tn[1][1]], ll)) + ' of ' + full(tn[1])) : ll[1].toFixed(2) + ', ' + ll[0].toFixed(2);
    pop(m, ll, '<b>' + esc(name) + '</b>' + (rows.length ? '<p>' + esc(rows.join('. ')) + '.</p>' : '') + '<p>' + esc(coming(ll) || 'No warned storm is heading here.') + '</p><button type="button" class="sp-btn" data-sp-open="' + ll[1].toFixed(3) + ',' + ll[0].toFixed(3) + '">Open forecast</button>');
  }
  function pop(m, ll, html) { unpop(); MAP.pop = new MAP.lib.Popup({ closeButton: true, closeOnClick: true, maxWidth: '290px', className: 'sp-pop', offset: 12 }).setLngLat(ll).setHTML(html).addTo(m); }
  function unpop() { if (MAP.pop) { MAP.pop.remove(); MAP.pop = null; } }
  /* what is coming to a spot: the warnings over it, then the storms whose track passes within 6 miles, and how close the nearest other comes */
  function comings(ll) {
    var out = []; at(now()).forEach(function (it) { var isIn = it.act.filter(function (w) { return inside(w.rings, ll[0], ll[1]); })[0], r = reach(it, ll[0], ll[1]), d = miles(it.p, ll); if (isIn || (r && r.mi > -3 && r.min < 90 && r.off < 30) || d < 30) out.push({ it: it, w: isIn || null, r: r, d: d, hit: !!(r && r.off < 6 && r.mi > -3) }); });
    return out.sort(function (a, b) { return (!!b.w - !!a.w) || (b.hit - a.hit) || (a.r ? a.r.min : 999) - (b.r ? b.r.min : 999); });
  }
  function coming(ll) {
    var c = comings(ll)[0]; if (!c) return ''; var nm = c.it.num ? 'Storm ' + c.it.num : c.it.w.ev, z = c.it.w.z, t = now(), s = c.w ? 'Under a ' + c.w.ev.toLowerCase() + ' until ' + hm(c.w.end, z) + '. ' : '';
    if (c.r && c.hit) return s + (c.r.min < 1.5 ? nm + ' is here now.' : nm + ' arrives about ' + hm(t + c.r.min * MIN, z) + ', in ' + mins(c.r.min) + '.');
    if (c.r && c.r.mi > 0 && c.r.min < 90) return s + nm + ' passes ' + R(c.r.off) + ' miles ' + LONG[c.r.side] + ' about ' + hm(t + c.r.min * MIN, z) + '.';
    return s + nm + ' is ' + R(c.d) + ' miles away' + (c.it.to != null && c.r && c.r.mi < 0 ? ' and moving off.' : '.');
  }

  /* ════ the camera ════ */
  function pad() { var w = MAP.a.getContainer().clientWidth, h = MAP.a.getContainer().clientHeight; return { top: Math.min(96, h * 0.16), bottom: Math.min(60, h * 0.1), left: Math.min(70, w * 0.1), right: Math.min(70, w * 0.1) }; }
  function frame(it, fast) {   // the storm, where it was a quarter hour ago, and the half hour ahead of it
    if (!MAP.a) return; var b = [180, 90, -180, -90], add = function (p) { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); }; add(it.p);
    if (it.to != null && it.mph) { add(step(it.p, it.to, it.mph * 0.5)); add(step(it.p, it.to, -it.mph * 0.2)); } if (!it.over || !it.s) { var w = it.w.b; if (w[2] - w[0] < 1.6) { add([w[0], w[1]]); add([w[2], w[3]]); } } if (it.L) it.L.forEach(add); else if (it.n && it.n.line.length > 1) carry(it.n.line, it.n.p, it.p).forEach(add);
    var o = { padding: pad(), maxZoom: 9.6 }; MAP.at = it.p.slice(); fly(function (m) { m.fitBounds([[b[0], b[1]], [b[2], b[3]]], Object.assign(o, fast ? { duration: 0 } : { duration: 1100, essential: true })); });
  }
  function fly(fn) { S.free = false; MAP.sync = false; fn(MAP.a); recentre(); }
  function country(fast) {   // every storm in the country, or the whole of it when it is quiet
    var l = at(T()).filter(shown), b = [180, 90, -180, -90]; l.forEach(function (it) { b[0] = Math.min(b[0], it.p[0] - 1); b[1] = Math.min(b[1], it.p[1] - 0.8); b[2] = Math.max(b[2], it.p[0] + 1); b[3] = Math.max(b[3], it.p[1] + 0.8); }); if (!l.length) b = [-124.5, 25.2, -67, 49.2];
    fly(function (m) { m.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: pad(), maxZoom: 6.3, duration: fast ? 0 : 900, essential: true }); });
  }
  function follow() {   // the storm has moved on: the map goes with it, unless a hand has taken it
    if (!S.sel || S.free || S.play || !MAP.a) return; var it = pick(); if (!it) return; var a = MAP.a.project(it.p), b = MAP.at ? MAP.a.project(MAP.at) : a; if (Math.hypot(a.x - b.x, a.y - b.y) < 0.06 * MAP.a.getContainer().clientWidth) return; frame(it);
  }
  function recentre() { var b = q('.sp-home'); if (b) b.classList.toggle('on', !!(S.sel && S.free)); }

  /* ════ the timeline ════ */
  function span() { var n = now(); return [n - S.back * MIN, S.asof ? n : n + 45 * MIN]; }
  function seek(t) { var n = now(), a = span(); t = Math.max(a[0], Math.min(a[1], t)); S.t = Math.abs(t - n) < 90000 ? null : R(t / MIN) * MIN; if (S.t != null && S.t < n && nearIn()) { var b = null; frames().forEach(function (f) { if (Math.abs(f.t - S.t) < 4 * MIN && (!b || Math.abs(f.t - S.t) < Math.abs(b.t - S.t))) b = f; }); if (b) S.t = Math.min(b.t, n); } tick(); }
  function nearIn() { return !!(RAD.site && MAP.a && MAP.a._ok && MAP.a.getZoom() >= 6.6); }   // close enough in for the radar's own sweeps
  var raf = 0; function tick() { if (raf) return; raf = requestAnimationFrame(function () { raf = 0; if (!S.on) return; mosaic(); radarIn(); draw(); line(); if (!S.play) { soon(); } }); }
  var st = 0; function soon() { clearTimeout(st); st = setTimeout(function () { panel(); top(); chips(); }, 90); }
  function line() {
    var c = q('.sp-tl canvas'); if (!c) return; var box = c.parentNode, W = box.clientWidth, H = box.clientHeight, k = Math.min(3, window.devicePixelRatio || 1); if (!(W > 20)) return; if (c.width !== R(W * k) || c.height !== R(H * k)) { c.width = R(W * k); c.height = R(H * k); }
    var x = c.getContext('2d'); x.setTransform(k, 0, 0, k, 0, 0); x.clearRect(0, 0, W, H); var a = span(), n = now(), X = function (t) { return 10 + (t - a[0]) / (a[1] - a[0]) * (W - 20); }, it = S.sel ? pick() : null, z = it ? it.w.z : null, y0 = H - 21, sp = (a[1] - a[0]) / MIN, st0 = sp <= 120 ? (W < 420 ? 30 : 15) : sp <= 260 ? 30 : 60;
    if (!S.asof) { x.fillStyle = 'rgba(124,192,238,.07)'; x.fillRect(X(n), 4, W - 10 - X(n), y0 - 4); }
    x.strokeStyle = '#33465F'; x.lineWidth = 1; x.beginPath(); x.moveTo(10, y0 + 0.5); x.lineTo(W - 10, y0 + 0.5); x.stroke(); x.font = '500 11px "Public Sans", system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'alphabetic';
    var zz = z || devZone(n); for (var t = Math.ceil((a[0] + zz.off * HOUR) / (st0 * MIN)) * st0 * MIN - zz.off * HOUR; t <= a[1]; t += st0 * MIN) { var gx = X(t); x.strokeStyle = '#33465F'; x.beginPath(); x.moveTo(gx, y0); x.lineTo(gx, y0 + 5); x.stroke(); if (gx > 24 && gx < W - 24) { x.fillStyle = '#8FA1B8'; x.fillText(hm(t, zz, sp > 260 ? 1 : 2), gx, H - 4); } }
    /* one storm open: its warnings as bars, its reports as dots. The country: every new tornado warning and tornado report, over the count of warnings */
    if (it && it.s) { var rows = { to: 0, sv: 1, ew: 0 }; it.s.keys.forEach(function (kk) { var e = B.by[kk], m0 = e.ms[0], x0 = X(Math.max(a[0], m0.sent)), x1 = X(Math.min(n, endOf(e))), x2 = X(Math.min(a[1], endOf(e))), yy = 7 + (rows[e.ph] || 0) * 10; if (x2 <= x0) return; x.fillStyle = COL[e.ph]; if (x1 > x0) x.fillRect(x0, yy, Math.max(2, x1 - x0 - 1), 6); if (x2 > x1) { x.globalAlpha = 0.4; x.fillRect(Math.max(x0, x1), yy, x2 - Math.max(x0, x1), 6); x.globalAlpha = 1; } });
      reportsAll(it).forEach(function (r) { if (r.t < a[0]) return; x.fillStyle = r.k[2]; x.beginPath(); x.arc(X(r.t), y0 - 5, r.k[1] === 'T' ? 4 : 2.6, 0, 7); x.fill(); }); }
    else { if (memoLine.k !== B.rev + '|' + S.back + '|' + Math.floor(n / MIN)) { var v = []; for (var i = 0; i <= 60; i++) { var tt = a[0] + (n - a[0]) * i / 60, l = items(B, tt), to = 0, o = 0; l.forEach(function (q) { if (q.w.ph === 'to') to++; else o++; }); v.push([tt, to, o]); } memoLine = { k: B.rev + '|' + S.back + '|' + Math.floor(n / MIN), v: v }; }
      var mx = 1; memoLine.v.forEach(function (q) { mx = Math.max(mx, q[1] + q[2]); }); var hh = y0 - 9, bw = (X(n) - 10) / 61; memoLine.v.forEach(function (q) { var gx = X(q[0]), h2 = q[2] / mx * hh, h1 = q[1] / mx * hh; x.fillStyle = 'rgba(255,183,43,.42)'; x.fillRect(gx - bw / 2, y0 - h2, bw + 0.5, h2); x.fillStyle = 'rgba(255,59,59,.85)'; x.fillRect(gx - bw / 2, y0 - h2 - h1, bw + 0.5, h1); }); }
    var px = X(T()); if (!S.asof) { x.strokeStyle = '#7CC0EE'; x.globalAlpha = 0.6; x.setLineDash([2, 3]); x.beginPath(); x.moveTo(X(n), 2); x.lineTo(X(n), y0); x.stroke(); x.setLineDash([]); x.globalAlpha = 1; }
    x.fillStyle = '#fff'; x.fillRect(px - 1, 2, 2, y0 + 2); x.beginPath(); x.arc(px, y0 + 1, 6, 0, 7); x.fill(); x.fillStyle = live() ? '#2FCB6A' : '#0E1828'; x.beginPath(); x.arc(px, y0 + 1, 3.4, 0, 7); x.fill();
    var r = q('.sp-when'); if (r) { var d = T() - n; r.innerHTML = '<b>' + esc(hm(T(), zz)) + '</b><span>' + esc(live() ? 'Live' : S.asof && S.t == null ? dayName(n, zz, 1) : d > 0 ? 'Estimate, +' + mins(d / MIN) : S.asof ? dayName(T(), zz, 1) : mins(-d / MIN) + ' ago') + '</span>'; r.classList.toggle('live', live()); }
    var lb = q('.sp-golive'); if (lb) lb.hidden = live(); var pb = q('.sp-play'); if (pb) { pb.classList.toggle('on', !!S.play); pb.setAttribute('aria-label', S.play ? 'Pause' : 'Play the loop'); }
  }
  var memoLine = {};
  function reportsAll(it) { var keep = S.t; S.t = null; var l = reportsFor(it); S.t = keep; return l; }
  function play() {
    if (S.play) { halt(); return; } var n = now(), a = span()[0], from = S.sel && S.back <= 60 ? n - 45 * MIN : a, stp = Math.max(2, R((n - from) / MIN / 32)) * MIN, hold = 8; prefetch(from, n); if (S.t != null && S.t >= n - stp) S.t = null; unpop();
    /* it goes from picture to picture, not by the clock: each step is a sweep (or a mosaic) that is here, and the storms on it at that sweep's own time */
    S.play = setInterval(function () { if (document.hidden) return; var N = now(), t = S.t == null ? N : S.t, l = stops(N - (n - from), N), nx = null; for (var i = 0; i < l.length; i++) if (l[i] > t + 1000) { nx = l[i]; break; }
      if (S.t == null || nx == null) { if (++hold < 9) { if (hold === 1 && S.t != null) { S.t = null; tick(); } return; } if (l.length < 2) { hold = 1; return; } hold = 0; S.t = l[0]; tick(); return; } S.t = nx; tick(); }, 140); line(); soon();
  }
  function stops(a, b) {   // the times the loop stops at: every picture that is ready between two times, 40 at most
    var l = []; if (nearIn()) l = frames().filter(function (f) { return f.t >= a - MIN && f.t <= b && f.mom && (S.prod === 'REF' || S.both || f.mom.VEL); }).map(function (f) { return f.t; });
    if (!nearIn() || l.length < 2) l = mosStops(a, b).filter(function (f) { var ok = true; both(function (m) { if (!m._mos[f.key] || !ready(m, f.key)) ok = false; }); return ok; }).map(function (f) { return f.t; });
    if (l.length > 40) { var k = l.length / 40, o = []; for (var i = 0; i < 40; i++) o.push(l[Math.floor(i * k)]); l = o; } return l.filter(function (t) { return t < b - 20000; });
  }
  function mosStops(a, b) {   // the mosaics of a loop, no more than about 24: NOAA's own times for the last two hours, every five minutes before that
    var o = [], seen = {}, gap = Math.max(2, (b - a) / MIN / 24) * MIN - 40000, L = !S.asof && MOS.list && MOS.list.length ? MOS.list : null, t = a, last = 0, add = function (x) { var f = mosAtLoop(x); if (!seen[f.key]) { seen[f.key] = 1; o.push(f); last = x; } };
    for (; t < (L ? Math.min(b, L[0] - MIN) : b); t += Math.max(5 * MIN, gap)) add(Math.floor(t / (5 * MIN)) * 5 * MIN); if (L) L.forEach(function (x) { if (x >= a && x <= b && x - last >= gap) add(x); }); return o;
  }
  function halt() { if (!S.play) return; clearInterval(S.play); S.play = null; tick(); }
  function prefetch(a, b) {   // the pictures and sweeps a loop will need
    mosStops(a, b).forEach(function (f) { both(function (m) { ensure(m, f); m._mos[f.key].used = Date.now(); }); }); var site = RAD.site; if (!site) return; if (b - a <= 75 * MIN) { fill(a - 2 * MIN, b); return; }
    volsIn(site.id, a - 6 * MIN, b).then(function (l) { var have = frames(), todo = l.filter(function (v) { return !have.some(function (f) { return Math.abs(f.t - v.t) < 3.4 * MIN; }); }); if (todo.length > 16) { var k = todo.length / 16, o = []; for (var i = 0; i < 16; i++) o.push(todo[Math.floor(i * k)]); todo = o; } todo.reverse(); RAD.todo = todo.length; var run = Promise.resolve(); todo.forEach(function (v) { run = run.then(function () { if (site !== RAD.site || !S.on) return; return readVol(v).catch(function () {}).then(function () { RAD.todo--; key(); return new Promise(function (r) { setTimeout(r, 40); }); }); }); }); }, function () {});
  }
  function mosAtLoop(t) { var k = S.t; S.t = t; var f = mosAt(t); S.t = k; return f; }

  /* ════ how strong it has been: every scan's reading of the storm's cell, from the radars' own storm tables (IEM's archive of them) ════ */
  var TR = {};
  function trend(it) {
    if (!it.s) return null; var t = Math.min(T(), now()), near = sitesBy(it.p).slice(0, 2), k = it.id + '|' + near.map(function (x) { return x.id; }).join() + '|' + Math.floor(t / (4 * MIN)), e = TR[it.id]; if (e && e.k === k) return e;
    var n = TR[it.id] = { k: k, v: e ? e.v : null, who: near.map(function (x) { return x.id.toUpperCase(); }), err: '' }, z = function (x) { return new Date(x).toISOString().slice(0, 16) + 'Z'; };
    netFetch(IEM + '/cgi-bin/request/gis/nexrad_storm_attrs.py?sts=' + z(t - 75 * MIN) + '&ets=' + z(t + MIN) + near.map(function (x) { return '&radar=' + x.id.slice(1).toUpperCase(); }).join('') + '&fmt=csv').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); }).then(function (tx) {
      var L = tx.split('\n'), H = L[0].trim().split(','), ix = {}; H.forEach(function (h, i) { ix[h] = i; }); var bins = {};
      L.slice(1).forEach(function (s) { var c = s.trim().split(','); if (c.length < 10) return; var v = c[0], tt = Date.UTC(+v.slice(0, 4), v.slice(4, 6) - 1, +v.slice(6, 8), +v.slice(8, 10), +v.slice(10, 12)), p = [+c[ix.LON], +c[ix.LAT]], q = posAt(it.s, tt); if (!q) return; var d = miles(q.p, p), lim = q.n.line.length > 1 ? 9 : 10; if (q.n.line.length > 1) d = toLine(carry(q.n.line, q.n.p, q.p), p); if (d > lim) return;
        var b = Math.floor(tt / (5 * MIN)) * 5 * MIN, o = bins[b] || (bins[b] = { t: b, hail: 0, rot: 0, tvs: false, top: 0, vil: 0 }), num = function (k2) { var y = +c[ix[k2]]; return isFinite(y) ? y : 0; }; o.hail = Math.max(o.hail, num('MAX_SIZE')); o.top = Math.max(o.top, num('TOP')); o.vil = Math.max(o.vil, num('VIL')); var ms = c[ix.MESO]; if (ms && ms !== 'NONE') o.rot = Math.max(o.rot, parseInt(ms, 10) || 1); if (c[ix.TVS] && c[ix.TVS] !== 'NONE') o.tvs = true; });
      n.v = Object.keys(bins).map(function (b) { return bins[b]; }).sort(function (a, b) { return a.t - b.t; }); if (S.sel === it.id) panel();
    }).catch(function (er) { n.err = (er && er.message) || 'no answer'; setTimeout(function () { if (TR[it.id] === n) n.k = ''; }, 30000); if (S.sel === it.id) panel(); });
    return n;
  }

  /* ════ THE PANEL ════ */
  var root = null;
  function q(s) { return root ? root.querySelector(s) : null; }
  var GL = { to: '<path d="M3 4.2h18M5.6 9h13.2M8.6 13.8h7.6M11.4 18.6h3" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round"/>', sv: '<path d="M14.4 2 5.6 13.4h5.3L9 22l9-12.2h-5.6z" fill="currentColor"/>', ff: '<path d="M12 2.4c3.4 4.9 6.7 8.700 6.700 12.600a6.700 6.700 0 0 1-13.400 0C5.300 11.100 8.600 7.300 12 2.400z" fill="currentColor"/>',
    sq: '<path d="M12 2.500v19M3.800 7.200l16.400 9.600M20.200 7.200 3.800 16.800" fill="none" stroke="currentColor" stroke-width="2.500" stroke-linecap="round"/>', ew: '<path d="M3 6.500h13M3 12h18M3 17.500h13" fill="none" stroke="currentColor" stroke-width="2.700" stroke-linecap="round"/>' };
  function svg(ph) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + (GL[ph] || GL.ew) + '</svg>'; }
  function pill(it, w) { w = w || it.w; var th = threat(w); return '<span class="sp-b' + (th.sure ? ' sure' : '') + (/^(sv|ff)$/.test(w.ph) ? ' ink' : '') + '" style="--c:' + th.col + '">' + svg(w.ph) + (it.num ? '<b>' + it.num + '</b>' : '') + '</span>'; }
  function moves(it) { return it.to != null && it.mph >= 3 ? 'Moving ' + LONG[dir(it.to)] + ' at ' + R(it.mph / 5) * 5 + ' mph' : it.w.mot ? 'Nearly stationary' : ''; }
  function counties(w, n) { var a = w.area.split(';').map(function (x) { return x.trim(); }).filter(Boolean); return a.slice(0, n).join('; ') + (a.length > n ? ' and ' + (a.length - n) + ' more' : ''); }
  function leftOf(it) { var m = (it.end - T()) / MIN; if (it.est && m < 1) return 'until ' + hm(it.end, it.w.z, 1); return m < 1 ? 'ending' : mins(m); }
  function flag(it) { var t = T(), e = B.by[it.w.key], f = e && e.ms[0]; if (f && t - f.sent < 6 * MIN && f.act === 'NEW') return '<i class="sp-new">New</i>'; for (var i = 0; i < (B.news || []).length; i++) { var x = B.news[i]; if (x.t < t - 10 * MIN) break; if (x.t <= t && x.id === it.id && x.up) return '<i class="sp-new up">Upgraded</i>'; } return ''; }
  function row(it) {
    var th = threat(it.w), a = ahead(it, live() ? Math.floor(T() / 30000) * 30000 : T()).filter(function (x) { return x.eta >= 1; }).slice(0, 2), z = it.w.z, tg = tagLine(it.w), n = it.act.length - 1, mv = moves(it);
    return '<button type="button" class="sp-row" data-sp-go="' + esc(it.id) + '" style="--c:' + th.col + '">' + pill(it) + '<span class="sp-r1"><b>' + esc(th.head) + '</b>' + flag(it) + '<em>' + esc(leftOf(it)) + '</em></span><span class="sp-r2">' + esc(it.w.ph === 'ff' || !it.s ? counties(it.w, 2) : where(it.p) || counties(it.w, 2)) + '</span>' +
      '<span class="sp-r3">' + esc([mv].concat(tg).filter(Boolean).join(', ')) + (n > 0 ? (mv || tg.length ? '. ' : '') + 'Also under ' + (n === 1 ? 'a ' + esc(it.act[1].ev.toLowerCase()) : n + ' other warnings') : '') + '</span>' + (a.length ? '<span class="sp-r4">Next: ' + a.map(function (x) { return esc(x.name) + ' <b>' + esc(hm(T() + x.eta * MIN, z, 1)) + '</b>'; }).join(', ') + '</span>' : '') + '</button>';
  }
  function board() {
    var l = view().filter(shown), h = [], G = [['to', 'Tornado warnings'], ['ew', 'Extreme wind warnings'], ['sv', 'Severe thunderstorm warnings'], ['ff', 'Flash flood warnings'], ['sq', 'Snow squall warnings']]; h.push(mine());
    G.forEach(function (g) { var x = l.filter(function (it) { return it.w.ph === g[0]; }); if (!x.length) return; h.push('<h3 class="sp-h">' + g[1] + '<span>' + x.length + '</span></h3>' + x.map(row).join('')); });
    if (!l.length) h.push(quiet());
    var u = unwarned(); if (u.length && !S.only) h.push('<h3 class="sp-h">Strong on radar, no warning<span>' + u.length + '</span></h3><p class="sp-p">The radars\u2019 own software flags these cells. No warning is in force on them.</p>' + u.map(function (c, i) { return '<button type="button" class="sp-row low" data-sp-cell="' + c.lon + ',' + c.lat + '" style="--c:#8FA1B8"><span class="sp-b" style="--c:#8FA1B8">' + svg(c.tvs || c.meso ? 'to' : 'sv') + '</span><span class="sp-r1"><b>' + (c.tvs ? 'Strong rotation' : 'Large hail likely') + '</b></span><span class="sp-r2">' + esc(where([c.lon, c.lat])) + '</span><span class="sp-r3">' + esc([c.size ? 'Hail to ' + c.size + ' in' : '', c.top ? 'top ' + R(c.top) + ',000 ft' : '', c.rad.toUpperCase() + ' at ' + hm(c.t)].filter(Boolean).join(', ')) + '</span></button>'; }).join(''));
    h.push('<p class="sp-foot">' + (D.ready ? B.storms.length ? B.storms.length + ' storm' + (B.storms.length === 1 ? '' : 's') + ' warned since ' + esc(hm(D.from)) + (S.asof ? ', ' + esc(dayName(D.from)) : '') + '. A storm keeps its number through every warning it gets.' : '' : D.err ? 'Earlier warnings did not load (' + esc(D.err) + '). Trying again.' : 'Reading the day\u2019s warnings\u2026') + '</p>');
    return h.join('');
  }
  function quiet() {
    if (!SEVL._S.d.warn && !S.asof) return '<div class="sp-quiet"><b>' + (SEVL._S.err.warn ? 'The warnings did not load' : 'Loading the warnings\u2026') + '</b><p>' + (SEVL._S.err.warn ? esc(SEVL._S.err.warn) + '. They are asked for again every 15 seconds.' : '') + '</p></div>'; if (S.only) return '<div class="sp-quiet"><b>None of these in force</b><p><button type="button" class="sp-btn" data-sp-only="">Show all warnings</button></p></div>';
    var last = null; (B.news || []).forEach(function (x) { if (!last && x.w && !x.end && x.t <= T()) last = x; }); return '<div class="sp-quiet"><b>No severe warnings ' + (live() ? 'right now' : 'at ' + esc(hm(T()))) + '</b><p>' + (last ? 'The last was a ' + esc(last.w.ev.toLowerCase()) + ' for ' + esc(counties(last.w, 1)) + ' at ' + esc(hm(last.t, last.w.z) + (T() - last.t > 12 * HOUR ? ' on ' + dayName(last.t, last.w.z).split(',')[0] : '')) + '. ' : '') + 'Slide the timeline back to follow earlier storms, or replay another day.</p><p><button type="button" class="sp-btn" data-sp-menu="range">Replay a day</button></p></div>';
  }
  function unwarned() { if (!live() || !D.cells) return []; var l = at(now()); return D.cells.filter(function (c) { if (!((c.tvs && c.top > 15) || (c.size >= 1.5 && c.posh >= 70))) return false; var p = [c.lon, c.lat]; return Date.now() - c.t < 14 * MIN && !l.some(function (it) { return miles(it.p, p) < 14 || it.act.some(function (w) { return inside(w.rings, p[0], p[1]); }); }); }).sort(function (a, b) { return b.tvs - a.tvs || b.size - a.size; }).slice(0, 5); }

  /* your places: those a storm is on, heading for or near; the rest in one line */
  function mine() {
    var o = [], calm = []; if (!live() && !S.asof) return ''; var l = (S.pin ? [S.pin] : []).concat(S.asof ? [] : D.mine); if (!l.length) return '';
    l.forEach(function (p) { var ll = [p.lo, p.la], c = comings(ll)[0], near = c && (c.w || c.hit || c.d < 30); if (!near && p !== S.pin) { calm.push(p.name.split(',')[0]); return; } var hot = c && (c.w || c.hit); o.push('<button type="button" class="sp-place' + (hot ? ' hot' : '') + '" data-sp-at="' + p.lo + ',' + p.la + (c ? '" data-id="' + esc(c.it.id) : '') + '" style="--c:' + (c ? threat(c.it.w).col : '#7CC0EE') + '"><b>' + esc(p.name) + '</b><span>' + esc(coming(ll) || 'No warned storm is within reach.') + '</span></button>'); });
    if (!o.length && calm.length) return '<p class="sp-calm">No warned storm near ' + esc(calm.length > 3 ? 'your ' + calm.length + ' saved places' : calm.join(' or ').replace(/ or (?=.* or )/g, ', ')) + '.</p>'; return o.join('');
  }

  /* one storm */
  function page() {
    var it = pick(); if (!it) return '<div class="sp-quiet"><b>' + (D.ready || D.err ? 'That warning is not in today\u2019s list' : 'Finding the storm\u2026') + '</b><p><button type="button" class="sp-btn" data-sp="all">All storms</button></p></div>'; var w = it.w, th = threat(w), t = T(), z = w.z, h = [], e = B.by[w.key], tot = it.end - w.issued, dn = Math.max(0, Math.min(1, (t - w.issued) / tot)), tg = tagLine(w), s = it.s;
    h.push('<div class="sp-hero' + (it.over ? ' over' : '') + '" style="--c:' + (it.over ? '#8FA1B8' : th.col) + '"><div class="sp-h1">' + pill(it) + '<div><h2>' + esc(it.over ? 'Warning ended' : th.head) + '</h2><p>' + esc(s ? where(it.p) : counties(w, 3)) + '</p></div></div>' +
      (it.over ? '<p class="sp-line">The last warning on this storm ended at ' + esc(hm(it.end, z)) + '. If it is warned again, it comes back here under the same number.</p>'
        : '<div class="sp-left"><b>' + esc(leftOf(it)) + '</b><span>' + (t > now() ? 'left at that time' : 'left') + ', until ' + esc(hm(it.end, z)) + '</span></div><div class="sp-bar"><i style="width:' + (dn * 100).toFixed(1) + '%"></i></div>') +
      '<dl class="sp-facts">' + [['Moving', moves(it).replace(/^Moving /, '').replace(/^n/, 'n') || 'Not given'], ['Threats', (w.ph === 'to' ? [/OBSERVED/.test(w.tor) ? 'tornado seen or confirmed' : 'tornado, rotation on radar'] : []).concat(tg).join(', ') || (w.ph === 'ff' ? (/OBSERVED/.test((w.tags[0] || [''])[0] + ((w.tags[1] || [''])[0])) ? 'flooding observed' : 'flooding expected') : 'see the text')], ['Towns inside', people(w) ? 'about ' + round2(people(w)) + ' people' : 'none large'], ['Issued by', w.office.replace(/^NWS /, '') + ', ' + hm(w.issued, z, 1)]].map(function (x) { return '<div><dt>' + x[0] + '</dt><dd>' + esc(x[1].charAt(0).toUpperCase() + x[1].slice(1)) + '</dd></div>'; }).join('') + '</dl>' +
      (it.act.length > 1 ? '<p class="sp-line">Also in force on this storm: ' + it.act.slice(1).map(function (x) { return esc(x.ev.toLowerCase()) + ' until ' + esc(hm(x.end, z, 1)); }).join('; ') + '.</p>' : '') + '</div>');
    var a = it.over ? [] : ahead(it, live() ? Math.floor(t / 30000) * 30000 : t);
    if (!it.over && s) h.push('<section><h3>In its path</h3>' + (a.length ? '<ol class="sp-eta">' + a.map(function (x) { return '<li' + (x.eta < 1 ? ' class="now"' : '') + '><button type="button" data-sp-fly="' + x.lo + ',' + x.la + '"><b>' + esc(x.name) + '</b><span>' + (x.eta < 1 ? 'Now' : esc(hm(t + x.eta * MIN, z, 1))) + '</span><em>' + (x.eta < 1 ? '' : mins(x.eta)) + '</em></button></li>'; }).join('') + '</ol><p class="sp-note">' + (a.some(function (x) { return x.nws; }) ? 'Some of these times are the forecast office\u2019s own. The rest carry' : 'These times carry') + ' the storm on at its present motion.</p>' : '<p class="sp-note">' + (it.to == null ? 'The warning gives no motion, so no times.' : 'No town of size lies on its track inside the warning.') + '</p>') + (a.also && a.also.length ? '<p class="sp-line">' + (a.length ? 'Also inside the warning: ' : 'Inside the warning, off the track: ') + esc(a.also.slice(0, 9).join(', ') + (a.also.length > 9 ? ' and ' + (a.also.length - 9) + ' more' : '')) + '.</p>' : '') + '</section>');
    if (s) h.push(strength(it));
    var H = (B.news || []).filter(function (x) { return x.w && x.id === it.id && x.t <= Math.min(t, now()); }).map(function (x) { var c = x.p; return { t: x.t, col: x.col, ph: x.kind, end: x.end, h: x.head, s: counties(x.w, 2) }; }).concat(s ? reportsFor(it).map(function (r) { return { t: r.t, col: r.k[2], rep: r.k[1], h: lsrHead(r), s: r.city + (r.st ? ', ' + r.st : ''), i: D.lsr.indexOf(r), p: [r.lo, r.la] }; }) : []).sort(function (x, y) { return y.t - x.t; });
    if (H.length) { var cut = S.more ? H : H.slice(0, 7), mi = 0, P = s ? s.nodes : []; for (var i = 1; i < P.length; i++) mi += miles(P[i - 1].p, P[i].p); var nr = H.filter(function (x) { return x.rep; }).length;
      h.push('<section><h3>So far</h3><p class="sp-note">' + (s ? esc((s.keys.length === 1 ? 'One warning' : s.keys.length + ' warnings') + ' in ' + mins((Math.min(t, s.end) - s.t0) / MIN) + (mi > 15 ? ', about ' + R(mi / 5) * 5 + ' miles' : '') + (nr ? ', ' + nr + ' storm report' + (nr > 1 ? 's' : '') : '')) + '.' : '') + '</p><ol class="sp-log">' + cut.map(function (x) { return '<li style="--c:' + x.col + '"><time>' + esc(hm(x.t, z, 1)) + '</time><i class="' + (x.rep ? 'rep' : x.end ? 'end' : '') + '">' + (x.rep || '') + '</i><div>' + (x.p ? '<button type="button" data-sp-fly="' + x.p[0] + ',' + x.p[1] + '" data-t="' + x.t + '">' : '<button type="button" data-sp-time="' + x.t + '">') + '<b>' + esc(x.h) + '</b><span>' + esc(x.s) + '</span></button></div></li>'; }).join('') + '</ol>' + (H.length > 7 ? '<button type="button" class="sp-btn" data-sp="more">' + (S.more ? 'Show fewer' : 'Show all ' + H.length) + '</button>' : '') + '</section>'); }
    var tx = ((w.desc || '') + (w.instr ? '\n\n' + w.instr : '')).trim(); if (tx) h.push('<section><details class="sp-text"' + (S.text ? ' open' : '') + '><summary>The warning, word for word</summary><pre>' + esc(tx) + '</pre></details></section>');
    var nm = nearName(it.p); h.push('<div class="sp-acts">' + (nm ? '<button type="button" class="sp-btn" data-sp-open="' + esc(nm) + '">Open ' + esc(nm) + '</button>' : '') + '<button type="button" class="sp-btn" data-sp="share">Copy link</button></div><p class="sp-foot">' + esc(radarWords(it)) + '</p>'); return h.join('');
  }
  function radarWords(it) { if (!RAD.site) return ''; var mi = miles([RAD.site.lon, RAD.site.lat], it.p), km = mi * 1.609, ke = 6371 * 4 / 3, hk = Math.sqrt(km * km + ke * ke + 2 * km * ke * Math.sin(0.5 * D2R)) - ke; return 'Radar: ' + RAD.site.id.toUpperCase() + ', ' + R(mi) + ' miles from the storm. Its lowest beam crosses the storm ' + (hk * 3280.84 < 1000 ? 'less than 1,000' : 'about ' + (R(hk * 3280.84 / 500) * 500).toLocaleString('en-US')) + ' feet up.'; }
  /* three small charts on one clock: rotation, hail size, storm top. The word beside each is the past ten minutes' strongest: the newest bar may hold only part of a scan */
  function strength(it) {
    var e = trend(it), v = e && e.v; if (!v) return '<section><h3>Strength, past hour</h3><p class="sp-note">' + (e && e.err ? 'The radars\u2019 storm tables did not load (' + esc(e.err) + ').' : 'Reading the radars\u2019 storm tables\u2026') + '</p></section>'; if (v.length < 2) return '<section><h3>Strength, past hour</h3><p class="sp-note">The radars\u2019 software is not tracking a cell here.</p></section>';
    var t1 = Math.min(T(), now()), t0 = t1 - 60 * MIN, W = 330, X = function (t) { return 62 + (Math.max(t0, t) - t0) / (t1 - t0) * (W - 62 - 58); }, z = it.w.z, V = v.filter(function (o) { return o.t >= t0 - 5 * MIN && o.t < t1 - MIN; }), last = V.slice(-2).filter(function (o) { return t1 - o.t < 15 * MIN; }).reduce(function (m, o) { return { hail: Math.max(m.hail, o.hail), rot: Math.max(m.rot, o.rot), top: Math.max(m.top, o.top), tvs: m.tvs || o.tvs }; }, { hail: 0, rot: 0, top: 0, tvs: false }), bw = (W - 120) / 12 - 2;
    var rows = [['Rotation', function (o) { return o.tvs ? 10 : Math.min(10, o.rot); }, 10, last.tvs ? 'Intense' : last.rot >= 7 ? 'Strong' : last.rot >= 4 ? 'Moderate' : last.rot ? 'Weak' : 'None', '#FF8A7A'], ['Hail', function (o) { return o.hail < 0.25 ? 0 : Math.min(3, o.hail); }, 3, last.hail >= 0.25 ? last.hail.toFixed(last.hail % 1 ? 2 : 0).replace(/0$/, '') + ' in' : 'None', '#5AB4FF'], ['Top', function (o) { return Math.max(0, Math.min(60, o.top)); }, 60, last.top ? R(last.top) + ',000 ft' : '\u2013', '#B9C5D5']], y = 0, o = '';
    rows.forEach(function (r) { var H = 34, b = y + H - 2; o += '<text x="0" y="' + (b - 9) + '" class="l">' + r[0] + '</text><line x1="62" x2="' + (W - 58) + '" y1="' + b + '" y2="' + b + '"/>'; V.forEach(function (d) { var hgt = r[1](d) / r[2] * (H - 7); if (hgt <= 0) return; o += '<rect x="' + X(d.t).toFixed(1) + '" y="' + (b - hgt).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + hgt.toFixed(1) + '" rx="1.5" fill="' + (r[0] === 'Rotation' && d.tvs ? COL.em : r[4]) + '"/>'; }); o += '<text x="' + W + '" y="' + (b - 9) + '" class="v">' + esc(r[3]) + '</text>'; y += H + 6; });
    o += '<text x="62" y="' + (y + 9) + '" class="t">' + esc(hm(t0, z, 1)) + '</text><text x="' + (W - 58) + '" y="' + (y + 9) + '" class="t e">' + esc(hm(t1, z, 1)) + '</text>';
    return '<section><h3>Strength, past hour</h3><svg class="sp-chart" viewBox="0 0 ' + W + ' ' + (y + 14) + '" role="img" aria-label="Rotation ' + esc(rows[0][3]) + ', hail ' + esc(rows[1][3]) + ', storm top ' + esc(rows[2][3]) + '">' + o + '</svg><p class="sp-note">Estimates from ' + esc(e.who.join(' and ')) + '\u2019s storm tracking, every scan.' + (V.some(function (d) { return d.tvs; }) ? ' Magenta: a tornadic vortex signature.' : '') + '</p>' + trackSay(it) + '</section>';
  }
  function trackSay(it) {   // NOAA's own running tracks, the strongest within 15 miles of the storm
    if (!TRK.G || !live() || Date.now() - TRK.at > 10 * MIN) return ''; var near = function (G) { var b = null; (G && G.tops || []).forEach(function (t) { if (miles(it.p, [t.lon, t.lat]) < 15 && (!b || t.v > b.v)) b = t; }); return b; }, r = near(TRK.G.rot), h = near(TRK.G.hail); return r || h ? '<p class="sp-line">NOAA\u2019s one-hour tracks within 15 miles: ' + esc([r ? 'low-level rotation up to ' + R(r.v) + ' \u00d710\u207b\u00b3/s' : '', h ? 'hail to about ' + MRTRK.size(h.v) : ''].filter(Boolean).join(', ')) + '.</p>' : '';
  }

  /* what just happened */
  function feed() {
    var t = Math.min(T(), now()), l = (B.news || []).filter(function (x) { return x.t <= t && t - x.t < 8 * HOUR && (!S.only || x.kind === S.only || (x.kind === 'lsr' && S.only === 'lsr')); }), n = l.length, h = []; l = l.slice(0, 70);
    h.push('<div class="sp-seg" role="group" aria-label="Show">' + [['', 'Everything'], ['to', 'Tornado'], ['sv', 'Severe'], ['ff', 'Flood'], ['lsr', 'Reports']].map(function (x) { return '<button type="button" data-sp-only="' + x[0] + '" aria-pressed="' + (S.only === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>');
    if (!l.length) h.push('<div class="sp-quiet"><b>Nothing in the past eight hours</b></div>');
    h.push('<ol class="sp-feed">' + l.map(function (x) { var fresh = x.t > S.seen && live(), r = x.r; return '<li' + (fresh ? ' class="isnew"' : '') + ' style="--c:' + x.col + '"><button type="button" ' + (r ? 'data-sp-fly="' + r.lo + ',' + r.la + '" data-t="' + x.t + '"' : 'data-sp-go="' + esc(x.id) + '"') + '><time>' + esc(hm(x.t, null, 1)) + '<em>' + esc(since(t - x.t)) + '</em></time><i class="' + (r ? 'rep' : x.end ? 'end' : '') + '">' + (r ? r.k[1] : svg(x.kind)) + '</i><span><b>' + esc(x.head) + '</b><span>' + esc(r ? r.city + (r.st ? ', ' + r.st : '') + (r.src ? ', from ' + r.src.toLowerCase() : '') : (x.num ? 'Storm ' + x.num + ', ' : '') + counties(x.w, 2)) + '</span>' + (r && r.remark ? '<span class="rm">' + esc(r.remark.length > 130 ? r.remark.slice(0, 127) + '\u2026' : r.remark) + '</span>' : '') + '</span></button></li>'; }).join('') + '</ol>' + (n > 70 ? '<p class="sp-foot">The newest 70 of ' + n + '.</p>' : '') + (D.err2.lsr ? '<p class="sp-foot">Storm reports did not load (' + esc(D.err2.lsr) + ').</p>' : '')); return h.join('');
  }
  function outlook() {
    loadOutlook(); var h = [], top1 = null, j = D.otlk; if (j) j.features.forEach(function (f) { var c = f.properties && f.properties.LABEL; if (CAT[c] && f.geometry && f.geometry.coordinates.length && (top1 == null || CATN.indexOf(c) > CATN.indexOf(top1))) top1 = c; });
    var p0 = j && j.features[0] && j.features[0].properties, iv = p0 && /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(p0.ISSUE || ''), ex = p0 && /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(p0.EXPIRE || ''), u = function (m) { return Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]); };
    h.push('<section><h3>Storm Prediction Center, today</h3>' + (j ? '<div class="sp-cat" style="--c:' + (top1 ? CAT[top1][1] : '#33465F') + '"><b>' + (top1 ? (top1 === 'TSTM' ? 'Thunderstorms, not severe' : CAT[top1][0] + ' risk') : 'No thunderstorms forecast') + '</b><span>' + (top1 && top1 !== 'TSTM' ? 'Level ' + CATN.indexOf(top1) + ' of 5, the highest anywhere today' : 'The highest anywhere today') + '</span></div>' + (iv && ex ? '<p class="sp-note">Valid from ' + esc(hm(u(iv))) + ' to ' + esc(hm(u(ex))) + '. The areas are on the map while this tab is open.</p>' : '') : '<p class="sp-note">' + (D.err2.otlk ? 'The outlook did not load (' + esc(D.err2.otlk) + ').' : 'Loading\u2026') + '</p>') + '</section>');
    var by = {}, ws = []; D.watch.forEach(function (w) { var k = w.type + (w.num || w.exp); if (!by[k]) { by[k] = { w: w, rings: [] }; ws.push(by[k]); } by[k].rings = by[k].rings.concat(w.rings); });
    h.push('<section><h3>Watches in force</h3>' + (ws.length ? ws.map(function (x, i) { x.i = i; var w = x.w, tor = w.type === 'Tornado Watch'; return '<button type="button" class="sp-row low" data-sp-ring="w' + i + '" style="--c:' + (tor ? '#FF7A6B' : '#FFD68A') + '"><span class="sp-b" style="--c:' + (tor ? '#FF7A6B' : '#FFD68A') + '">' + svg(tor ? 'to' : 'sv') + '</span><span class="sp-r1"><b>' + esc(w.type + (w.num ? ' ' + w.num : '')) + '</b></span><span class="sp-r2">' + esc([statesIn(x.rings), w.exp ? 'until ' + hm(w.exp) : ''].filter(Boolean).join(', ')) + '</span></button>'; }).join('') : '<p class="sp-note">None.</p>') + '</section>'); S.watches = ws;
    h.push('<section><h3>Mesoscale discussions</h3>' + (D.md.length ? D.md.map(function (m, i) { return [m, i]; }).sort(function (a, b) { return cold(a[0]) - cold(b[0]); }).map(function (z) { var m = z[0], i = z[1]; return '<div class="sp-md"><button type="button" class="sp-row low" data-sp-ring="m' + i + '" style="--c:' + COL.md + '"><span class="sp-b" style="--c:' + COL.md + '"><b>MD</b></span><span class="sp-r1"><b>Discussion ' + esc(m.num) + '</b></span><span class="sp-r2">' + esc((m.about || '').toLowerCase().replace(/\.\.\./g, ', ').replace(/^./, function (c) { return c.toUpperCase(); })) + '</span><span class="sp-r3">' + (m.exp ? 'Until ' + esc(hm(m.exp)) : '') + '</span></button>' + (m.url ? '<a href="' + esc(m.url) + '" target="_blank" rel="noopener">Read it at SPC</a>' : '') + '</div>'; }).join('') : '<p class="sp-note">None.</p>') + '</section>'); return h.join('');
  }
  function statesIn(rings) { var s = {}; rings.forEach(function (r) { var a = around([(r[0][0] + r[R(r.length / 2) % r.length][0]) / 2, (r[0][1] + r[R(r.length / 2) % r.length][1]) / 2], 25)[0]; if (a) { var x = stateOf(a[1]); if (x) s[x] = 1; } }); return Object.keys(s).sort().join(', '); }

  var ph = ''; function panel() { if (S.play) return calm(function () { panel1(); }); return panel1(); }
  function panel1() {
    if (!S.on || !root) return; var b = q('.sp-in'), k = S.sel ? 'storm' : S.tab, was = b.getAttribute('data-k'), id = k + (S.sel || ''), h = k === 'storm' ? page() : k === 'feed' ? feed() : k === 'outlook' ? outlook() : board(); root.setAttribute('data-view', k);
    if (h !== ph || was !== id) { var sc = b.scrollTop, tx = b.querySelector('.sp-text pre'), ts = tx ? tx.scrollTop : 0; b.innerHTML = h; ph = h; b.scrollTop = was === id ? sc : 0; var ty = b.querySelector('.sp-text pre'); if (ty) ty.scrollTop = ts; b.setAttribute('data-k', id); }
    Array.prototype.forEach.call(root.querySelectorAll('.sp-tabs [data-sp-tab]'), function (x) { var on = !S.sel && x.getAttribute('data-sp-tab') === S.tab; x.setAttribute('aria-selected', on ? 'true' : 'false'); });
    var nw = (B.news || []).filter(function (x) { return x.t > S.seen && x.t <= now(); }).length, nb = q('.sp-tabs .n'); if (nb) { nb.textContent = nw > 99 ? '99+' : String(nw); nb.hidden = !nw || S.tab === 'feed' || !!S.asof; } if (S.tab === 'feed' && !S.sel && live()) { clearTimeout(panel.s); panel.s = setTimeout(function () { S.seen = Date.now(); }, 6000); }
  }
  /* the top bar: the counts, and how fresh the warnings are */
  function top() { if (S.play) return calm(function () { top1(); }); return top1(); }
  function top1() {
    if (!root) return; var l = view(), n = { to: 0, sv: 0, ff: 0, other: 0 }; l.forEach(function (it) { (it.act.length ? it.act : [it.w]).forEach(function (w) { n[/^(to|sv|ff)$/.test(w.ph) ? w.ph : 'other']++; }); });
    q('.sp-counts').innerHTML = [['to', 'Tornado', COL.to], ['sv', 'Severe', COL.sv], ['ff', 'Flash flood', COL.ff]].concat(n.other ? [['other', 'Other', COL.sq]] : []).map(function (x) { return '<button type="button" class="' + (n[x[0]] ? '' : 'zero') + '" data-sp-only="' + x[0] + '" aria-pressed="' + (S.only === x[0]) + '" style="--c:' + x[2] + '" title="Show only ' + x[1].toLowerCase() + ' warnings">' + svg(x[0] === 'other' ? 'sq' : x[0]) + '<b>' + n[x[0]] + '</b><span>' + x[1] + '</span></button>'; }).join('');
    var age = Date.now() - (SEVL._S.at.warn || 0), e = q('.sp-fresh'), late = !S.asof && age > 90000, d = T() - now(); e.className = 'sp-fresh' + (S.asof || S.t != null ? ' past' : late ? ' late' : ''); e.innerHTML = '<i></i>' + (S.play ? 'Playing the last ' + mins(S.sel && S.back <= 60 ? 45 : S.back) : S.t != null ? (d > 0 ? 'Estimate for ' : 'As it was at ') + esc(hm(T())) : S.asof ? 'Replay' : late ? (SEVL._S.at.warn ? 'Warnings ' + mins(age / MIN) + ' old' : 'Connecting') : 'Live, ' + esc(hm(Date.now())));
  }
  function chips() { if (S.play) return calm(function () { chips1(); }); return chips1(); }
  function chips1() {   // the other storms, one tap away, while one is open
    var c = q('.sp-chips'); if (!c) return; if (!S.sel) { c.hidden = true; return; } var l = view(), h = '<button type="button" class="all" data-sp="all">All storms</button>' + l.map(function (it) { return '<button type="button" data-sp-go="' + esc(it.id) + '"' + (it.id === S.sel ? ' aria-current="true"' : '') + ' title="' + esc(threat(it.w).head + ', ' + (nearName(it.p) || counties(it.w, 1))) + '">' + pill(it) + '<span>' + esc((nearName(it.p) || counties(it.w, 1)).split(',')[0]) + '</span></button>'; }).join(''); c.hidden = false; if (c._h !== h) { var sc = c.scrollLeft; c.innerHTML = h; c._h = h; c.scrollLeft = sc; var cur = c.querySelector('[aria-current]'); if (cur && c._id !== S.sel) { c._id = S.sel; c.scrollLeft = Math.max(0, cur.offsetLeft - 120); } }
  }
  function key() {   // the radar's name, its age and its colours
    if (!root) return; var k = q('.sp-key'), z = MAP.a ? MAP.a.getZoom() : 4, f = RAD.frame, near = RAD.site && z >= 6.6, m = S.prod, on = near && f, t = Math.min(T(), now()), s = '', oz = S.sel ? calm(pick) : null, z1 = oz ? oz.w.z : null;
    if (near) s = '<b>' + RAD.site.id.toUpperCase() + '</b> ' + (f ? esc(hm(f.t, z1, 1)) + (live() ? ', ' + secs(Date.now() - f.t) + ' old' : t - f.t < 90000 ? '' : ', the scan before') : RAD.err && !RAD.busy ? 'did not load, showing the national mosaic' : RAD.busy || engine()._S.radBusy ? 'loading\u2026' : 'no scan at this time, showing the national mosaic');
    else s = '<b>National mosaic</b> ' + (MOS.f ? esc(hm(MOS.shown || MOS.f.t, z1, 1)) + (live() ? ', ' + mins((Date.now() - MOS.f.t) / MIN) + ' old' : '') : ''); if (near && RAD.late) s += '<em>' + RAD.late.id.toUpperCase() + ' is nearer, but its newest scan is ' + mins((Date.now() - RAD.late.z) / MIN) + ' old</em>'; var more = near && S.play ? (RAD.fill && RAD.fill.site === RAD.site && !RAD.fill.done ? RAD.fill.left : RAD.todo > 0 ? RAD.todo : 0) : 0; if (more) s += '<em>Reading ' + more + ' more</em>';
    k.querySelector('.w').innerHTML = s; var pr = near && !S.both ? m : 'REF', kk = pr + (S.two ? '2' : ''); if (k._k !== kk) { k._k = kk; k.querySelector('.c').innerHTML = scale(pr) + (S.two ? scale('VEL') : ''); }
    var mk1 = MAP.a && MAP.a.getZoom() >= 6.8 ? marks() : '', me = k.querySelector('.m'); if (me._h !== mk1) { me._h = mk1; me.innerHTML = mk1; } var seg = q('.sp-prod'); seg.classList.toggle('far', !near); Array.prototype.forEach.call(seg.querySelectorAll('[data-sp-prod]'), function (b) { var v = b.getAttribute('data-sp-prod'); b.setAttribute('aria-pressed', String(S.both ? v === 'BOTH' : v === S.prod)); });
    var it = S.sel ? find(S.sel) : null, sr = !!(it && it.w.mot && it.w.mot.kt && S.lay.srv), lab = root.querySelectorAll('.sp-lab'); if (lab[1]) lab[1].textContent = sr ? 'Storm-relative velocity' : 'Velocity'; root.classList.toggle('vel', near && (S.both || S.prod === 'VEL')); 
  }
  function secs(ms) { var s = Math.max(0, R(ms / 1000)); return s < 100 ? s + ' s' : mins(s / 60); }
  function scale(p) { var n = 60, o = [], P = HRMAP._pro.pal[56]; for (var i = 0; i < n; i++) { var c = p === 'REF' ? refRGB(5 + i * 70 / n) : P.f(-64 + i * 128 / n); o.push('rgb(' + (c || [0, 0, 0]).map(R).join(',') + ')'); } return '<span class="sc"><i style="background:linear-gradient(90deg,' + o.join(',') + ')"></i><span>' + (p === 'REF' ? ['10', '30', '50', '70 dBZ'] : ['74 mph toward', '0', 'away 74']).map(function (x) { return '<u>' + x + '</u>'; }).join('') + '</span></span>'; }

  /* ════ THE SCREEN ════ */
  function I(d) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; }
  function build() {
    if (root) return; root = document.createElement('div'); root.id = 'severeP'; root.className = 'sp'; root.hidden = true; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Severe weather');
    root.innerHTML = '<header class="sp-top"><button type="button" class="sp-exit" data-sp="exit">' + I('<path d="m15 5-7 7 7 7"/>') + '<span></span></button><h1>Severe</h1><div class="sp-counts" role="group" aria-label="Warnings in force"></div><div class="sp-fresh" role="status"></div>' +
      '<div class="sp-find">' + I('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.600-3.600"/>') + '<input type="search" placeholder="Is it coming to\u2026" aria-label="Find a town" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="search"><div class="sp-hits" hidden></div></div>' +
      '<button type="button" class="sp-ic" data-sp="sound" aria-label="Sound for new tornado warnings"></button><button type="button" class="sp-ic" data-sp-menu="layers" aria-label="Map layers">' + I('<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>') + '<span>Layers</span></button></header>' +
      '<div class="sp-main"><div class="sp-stage"><div class="sp-maps"><div class="sp-map" data-m="a"><div class="sp-cv"></div><span class="sp-lab">Reflectivity</span></div><div class="sp-map" data-m="b" hidden><div class="sp-cv"></div><span class="sp-lab"></span></div></div>' +
      '<nav class="sp-chips" aria-label="Storms" hidden></nav><div class="sp-seg sp-prod" role="group" aria-label="Radar product"><button type="button" data-sp-prod="REF">Reflectivity</button><button type="button" data-sp-prod="VEL">Velocity</button><button type="button" data-sp-prod="BOTH">Both</button></div>' +
      '<div class="sp-zoom" role="group" aria-label="Zoom"><button type="button" class="sp-home" data-sp="center" aria-label="Back to the storm">' + I('<circle cx="12" cy="12" r="6"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>') + '</button><button type="button" data-sp="in" aria-label="Zoom in">' + I('<path d="M12 5v14M5 12h14"/>') + '</button><button type="button" data-sp="out" aria-label="Zoom out">' + I('<path d="M5 12h14"/>') + '</button></div>' +
      '<div class="sp-toasts" role="log" aria-live="assertive"></div><div class="sp-key"><div class="w"></div><div class="c"></div><div class="m"></div></div><div class="sp-credit"><span class="sp-scale" aria-hidden="true"><i></i><b></b></span><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">Streets \u00a9 OpenStreetMap</a></div><div class="sp-wait" role="status"></div></div>' +
      '<div class="sp-tbar"><button type="button" class="sp-play" data-sp="play" aria-label="Play the loop"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="p1" d="M8 5.200v13.600L19 12z"/><path class="p2" d="M7 5h3.600v14H7zM13.400 5H17v14h-3.600z"/></svg></button><div class="sp-when" aria-live="off"></div><div class="sp-tl" role="slider" tabindex="0" aria-label="Time shown" aria-valuemin="0" aria-valuemax="100"><canvas></canvas></div><button type="button" class="sp-golive" data-sp="live" hidden>Live</button><button type="button" class="sp-range" data-sp-menu="range">1 h</button></div>' +
      '<aside class="sp-side" aria-label="Storms"><button type="button" class="sp-grip" data-sp="sheet" aria-label="Show more or less of the list"><i></i></button><div class="sp-tabs" role="tablist"><button type="button" class="sp-back" data-sp="all">' + I('<path d="m15 5-7 7 7 7"/>') + 'All storms</button><button type="button" role="tab" data-sp-tab="storms">Storms</button><button type="button" role="tab" data-sp-tab="feed">Just in<span class="n" hidden></span></button><button type="button" role="tab" data-sp-tab="outlook">Outlook</button><span class="sp-step"><button type="button" data-sp="prev" aria-label="Previous storm">' + I('<path d="m15 5-7 7 7 7"/>') + '</button><button type="button" data-sp="next" aria-label="Next storm">' + I('<path d="m9 5 7 7-7 7"/>') + '</button></span></div><div class="sp-in"></div></aside></div><div class="sp-menu" hidden></div>';
    document.body.appendChild(root); root.addEventListener('click', click); document.addEventListener('keydown', keys, true); window.addEventListener('resize', sized); document.addEventListener('visibilitychange', wake); search(); slider(); sheet();
  }
  function sized() { if (!S.on) return; clearTimeout(sized.t); sized.t = setTimeout(function () { root.classList.toggle('tiny', q('.sp-stage').clientHeight < 190); both(function (m) { m.resize(); }); line(); }, 120); }
  function slider() {
    var e = q('.sp-tl'), on = false, at1 = function (x) { var r = e.getBoundingClientRect(), a = span(); seek(a[0] + (x - r.left - 10) / (r.width - 20) * (a[1] - a[0])); };
    e.addEventListener('pointerdown', function (v) { on = true; halt(); unpop(); try { e.setPointerCapture(v.pointerId); } catch (x) { /* not capturable */ } at1(v.clientX); }); e.addEventListener('pointermove', function (v) { if (on) at1(v.clientX); }); ['pointerup', 'pointercancel'].forEach(function (n) { e.addEventListener(n, function () { on = false; }); });
  }
  /* on a phone or an upright tablet the panel is a sheet at the bottom: a third, two thirds or nearly all of the screen */
  function sheet() {
    var g = q('.sp-grip'), y0 = 0, h0 = 0, mv = false, side = q('.sp-side'), fr = [0.16, 0.44, 0.82], to = function (i) { S.sh = i; root.style.setProperty('--sheet', (fr[i] * 100) + '%'); setTimeout(sized, 260); };
    sheet.to = to; g.addEventListener('pointerdown', function (e) { y0 = e.clientY; h0 = side.clientHeight; mv = false; root.classList.add('drag'); try { g.setPointerCapture(e.pointerId); } catch (x) { /* not capturable */ } });
    g.addEventListener('pointermove', function (e) { if (!root.classList.contains('drag')) return; var d = y0 - e.clientY; if (Math.abs(d) > 5) mv = true; if (mv) root.style.setProperty('--sheet', Math.max(90, Math.min(q('.sp-main').clientHeight * 0.86, h0 + d)) + 'px'); });
    g.addEventListener('pointerup', function () { root.classList.remove('drag'); var H = q('.sp-main').clientHeight, h = side.clientHeight / H; if (!mv) { to(S.sh === 1 ? 2 : S.sh === 2 ? 0 : 1); return; } var b = 0; fr.forEach(function (f, i) { if (Math.abs(f - h) < Math.abs(fr[b] - h)) b = i; }); to(b); }); g.addEventListener('pointercancel', function () { root.classList.remove('drag'); to(1); });
  }

  /* ════ find a town ════ */
  function search() {
    var i = q('.sp-find input'), b = q('.sp-hits'), l = [], show = function () { var s = i.value.trim().toLowerCase().replace(/\s+/g, ' '); l = []; if (s.length < 2 || !D.places) { b.hidden = true; return; } var m = /^(.*?)[, ]+([a-z]{2})$/.exec(s), nm = m && /^[a-z]{2}$/.test(m[2]) && Object.keys(ST).some(function (k) { return ST[k].toLowerCase() === m[2]; }) ? m[1] : s, st1 = nm !== s ? m[2].toUpperCase() : '';
      for (var k = 0; k < D.places.length && l.length < 7; k++) { var c = D.places[k], n = c[0].toLowerCase(); if (n.indexOf(nm) !== 0 && n.indexOf(s) !== 0) continue; if (st1 && n.indexOf(s) !== 0 && stateOf(c) !== st1) continue; l.push(c); }
      b.innerHTML = l.length ? l.map(function (c, j) { return '<button type="button" data-j="' + j + '">' + esc(full(c)) + '</button>'; }).join('') : '<p>No town by that name.</p>'; b.hidden = false; }, go1 = function (c) { b.hidden = true; i.value = ''; i.blur(); S.pin = { name: full(c), lo: c[2], la: c[1] }; toPlace(c[2], c[1]); };
    i.addEventListener('input', show); i.addEventListener('focus', show); i.addEventListener('keydown', function (e) { if (e.key === 'Enter' && l[0]) { e.preventDefault(); go1(l[0]); } if (e.key === 'Escape') { e.stopPropagation(); b.hidden = true; i.blur(); } }); i.addEventListener('blur', function () { setTimeout(function () { b.hidden = true; }, 180); });
    b.addEventListener('pointerdown', function (e) { var x = e.target.closest('[data-j]'); if (x) { e.preventDefault(); go1(l[+x.getAttribute('data-j')]); } });
  }
  function toPlace(lo, la) { unsel(); S.tab = 'storms'; changed(); fly(function (m) { m.flyTo({ center: [lo, la], zoom: 8.6, duration: 1200, essential: true }); }); S.free = true; }

  /* ════ menus ════ */
  function menu(k, by) {
    var m = q('.sp-menu'); if (!m) return; if (!k || (!m.hidden && m._k === k)) { m.hidden = true; m._k = ''; return; } m._k = k; var h = '';
    if (k === 'layers') {
      var tog = function (id, name, note) { return '<label class="sp-tog"><input type="checkbox" data-sp-lay="' + id + '"' + (S.lay[id] ? ' checked' : '') + '><span><b>' + name + '</b>' + (note ? '<small>' + note + '</small>' : '') + '</span></label>'; }, key1 = typeof lightningServerKey !== 'undefined' && lightningServerKey;
      h = '<h3>On the map</h3>' + tog('lsr', 'Storm reports', 'Tornado, hail, wind and flood, last two hours') + tog('watch', 'Watches') + tog('md', 'SPC discussions') + tog('otlk', 'Today\u2019s severe outlook') + (key1 ? tog('ltg', 'Lightning', 'Flashes in the five minutes to this scan') : '') + tog('trk', 'Rotation and hail tracks', 'Past hour, close in') + tog('cells', 'Radar storm cells', 'Each cell the radars track with hail or rotation') + tog('obs', 'Station reports', 'Temperature, dewpoint and wind') + tog('fronts', 'Fronts') + tog('places', 'My saved places') +
        '<h3>Radar</h3>' + tog('srv', 'Storm-relative velocity', 'Takes the storm\u2019s own motion out, so rotation stands out') + tog('smooth', 'Smooth the picture', 'Off shows the radar\u2019s own gates') + (RAD.near && RAD.site ? '<div class="sp-seg wrap" role="group" aria-label="Which radar"><button type="button" data-sp-site="" aria-pressed="' + !RAD.pick + '">Nearest</button>' + RAD.near.slice(0, 4).map(function (x) { return '<button type="button" data-sp-site="' + x.id + '" aria-pressed="' + (RAD.pick === x.id) + '">' + x.id.toUpperCase() + ', ' + R(x.mi) + ' mi</button>'; }).join('') + '</div>' : '') + '<h3>What the marks mean</h3><ul class="sp-marks">' + marks(true) + '</ul>' + '<button type="button" class="sp-link" data-sp="old">Open the earlier Severe live</button>';
    } else if (k === 'range') {
      var d = new Date(Date.now() - DAY), p2 = function (n) { return ('0' + n).slice(-2); }, val = S.asof ? new Date(S.asof - new Date(S.asof).getTimezoneOffset() * MIN).toISOString().slice(0, 16) : d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + 'T21:00';
      h = '<h3>How far back</h3><div class="sp-seg" role="group">' + [[60, '1 hour'], [180, '3 hours'], [360, '6 hours']].map(function (x) { return '<button type="button" data-sp-back="' + x[0] + '" aria-pressed="' + (S.back === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div><h3>Replay a day</h3><p class="sp-p">Any time in the past week. The timeline then ends at the moment you pick.</p><form class="sp-rep"><input type="datetime-local" aria-label="Date and time" value="' + val + '"><button type="submit" class="sp-btn">Replay</button></form>' + (S.asof ? '<button type="button" class="sp-btn" data-sp="now">Back to live</button>' : '');
    }
    m.innerHTML = h; m.hidden = false; var r = by ? by.getBoundingClientRect() : { right: innerWidth - 12, bottom: 60, top: 60 }, up = r.top > innerHeight * 0.6; m.style.right = Math.max(8, innerWidth - r.right) + 'px'; m.style.left = 'auto'; m.style.top = up ? 'auto' : (r.bottom + 8) + 'px'; m.style.bottom = up ? (innerHeight - r.top + 8) + 'px' : 'auto';
    var f = m.querySelector('form'); if (f) f.addEventListener('submit', function (e) { e.preventDefault(); var t = new Date(f.querySelector('input').value).getTime(); if (!isFinite(t)) return; menu(''); replay(Math.min(t, Date.now() - 5 * MIN)); });
  }
  /* what the marks on the map mean: the four that matter under the radar's name when a storm is open, all of them in Layers */
  function marks(all1) {
    var s = function (d) { return '<svg viewBox="0 0 26 14" aria-hidden="true">' + d + '</svg>'; }, L = [[s('<circle cx="13" cy="7" r="4.6" fill="#FFB72B" stroke="#fff" stroke-width="2"/>'), 'The storm, on this scan'], [s('<path d="M2 11C9 10 15 5 24 3" fill="none" stroke="#fff" stroke-width="2.4"/>'), 'Where it has been'], [s('<path d="M2 11 22 4" fill="none" stroke="#fff" stroke-width="2.2" stroke-dasharray="5 3"/>'), 'Where it is heading']];
    if (S.lay.ltg && typeof lightningServerKey !== 'undefined' && lightningServerKey) L.push([s('<path d="M14.500 1 9 8h3.400l-1.200 5L17 5.800h-3.600z" fill="#FFF6B0" stroke="#060B14"/>'), 'Lightning, last 5 min']);
    if (all1) L.push([s('<path d="M4 2h17l2 8-9 3-11-3z" fill="none" stroke="#FF3B3B" stroke-width="2"/>'), 'Warning area: red tornado, amber severe, green flash flood'], [s('<circle cx="13" cy="7" r="4" fill="#FFE27A" stroke="#060B14" stroke-width="1.500"/>'), 'A town in its path, with the time it arrives'], [s('<circle cx="13" cy="7" r="2.400" fill="#E6EDF6"/>'), 'A town'], [s('<circle cx="13" cy="7" r="5.400" fill="#0A111C" stroke="#5AB4FF" stroke-width="1.800"/>'), 'A storm report: T tornado, a number for hail in inches or wind in mph']);
    return L.map(function (x) { return all1 ? '<li>' + x[0] + '<span>' + x[1] + '</span></li>' : '<span>' + x[0] + x[1] + '</span>'; }).join('');
  }
  function replay(t) {   // the screen as of t; null: live again
    halt(); S.asof = t; S.t = null; TK = {}; RAD.late = null; MOS.shown = 0; if (t && S.back < 180) S.back = 180; if (!t) S.back = 60; unsel(); unpop(); B = book(); memo = {}; D.lsr = []; D.lsrKey = ''; setSite(null); S.pin = null; hash(); rangeName(); wait('Reading that day\u2019s warnings\u2026'); loadDay().then(function () { wait(''); country(); }); loadLsr(true); changed();
  }
  function rangeName() { var b = q('.sp-range'); if (b) b.textContent = R(S.back / 60) + ' h'; }
  function wait(t) { var w = q('.sp-wait'); if (w) { w.textContent = t || ''; w.hidden = !t; } }

  /* ════ new and worse: said on the map, and with a sound when that is on ════ */
  var told = {};
  function announce() {
    if (S.asof || !S.on || !(D.ready || D.err)) return; var t = Date.now(); (B.news || []).forEach(function (x) { if (!x.w || x.end || t - x.t > 5 * MIN) return; var k = x.w.key + x.w.sent; if (told[k]) return; told[k] = 1; if (!announce.on) return; if (x.kind !== 'to' && x.rank < 55) return;
      var e = document.createElement('button'); e.type = 'button'; e.className = 'sp-toast'; e.style.setProperty('--c', x.col); e.setAttribute('data-sp-go', x.id); e.innerHTML = '<span class="sp-b sure" style="--c:' + x.col + '">' + svg(x.kind) + (x.num ? '<b>' + x.num + '</b>' : '') + '</span><span><b>' + esc((x.up ? 'Upgraded: ' : 'New: ') + threat(x.w).head) + '</b><span>' + esc(where(x.p) || counties(x.w, 2)) + '</span></span>'; q('.sp-toasts').prepend(e); setTimeout(function () { e.classList.add('out'); setTimeout(function () { e.remove(); }, 400); }, 14000);
      if (S.snd) tone(x.rank >= 85); }); announce.on = true;
  }
  var AC = null; function tone(hard) { try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === 'suspended') AC.resume(); (hard ? [880, 660, 880, 660, 880] : [660, 880]).forEach(function (f, i) { var o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime + i * 0.24; o.frequency.value = f; o.type = 'triangle'; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.32, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22); o.connect(g); g.connect(AC.destination); o.start(t); o.stop(t + 0.23); }); } catch (e) { /* no sound here */ } }
  function soundIcon() { var b = q('[data-sp="sound"]'); b.innerHTML = I('<path d="M11 5 6 9H2v6h4l5 4z"/>' + (S.snd ? '<path d="M15.500 8.500a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>' : '<path d="m16 9 6 6M22 9l-6 6"/>')); b.setAttribute('aria-pressed', String(S.snd)); b.title = S.snd ? 'Sound is on for new tornado warnings' : 'Sound is off'; }

  /* ════ picking a storm ════ */
  function go(id) { var it = calm(function () { return find(id) || gone(id); }); if (!it) return; S.sel = it.id; S.more = false; S.text = false; S.free = false; if (S.t != null && S.t > now()) S.t = null; unpop(); menu(''); if (phone() && S.sh !== 1) sheet.to(1); hash(); changed(); motion(); frame(it); setTimeout(function () { chooseSite(); loadTracks(); }, 60); }
  function unsel() { if (!S.sel) return; S.sel = ''; S.free = false; hash(); motion(); }
  function all() { unsel(); S.tab = S.tab || 'storms'; changed(); country(); }
  function step1(d) { var l = view().filter(shown), i = -1; if (!l.length) return; l.forEach(function (x, n) { if (x.id === S.sel) i = n; }); go(l[i < 0 ? (d > 0 ? 0 : l.length - 1) : (i + d + l.length) % l.length].id); }
  function phone() { return getComputedStyle(root).getPropertyValue('--stack').trim() === '1'; }
  function hash() { if (!S.on) return; var it = S.sel ? find(S.sel) || gone(S.sel) : null, h = (it ? '#storm=' + encodeURIComponent(it.w.key) : '#severe') + (S.asof ? '&at=' + new Date(S.asof).toISOString().slice(0, 16) + 'Z' : ''); try { if (location.hash !== h) history.replaceState(history.state, '', location.pathname + location.search + h); } catch (e) { /* the address keeps what it had */ } }

  function click(ev) {
    var b = ev.target.closest && ev.target.closest('[data-sp],[data-sp-go],[data-sp-only],[data-sp-tab],[data-sp-prod],[data-sp-menu],[data-sp-lay],[data-sp-back],[data-sp-fly],[data-sp-time],[data-sp-open],[data-sp-site],[data-sp-at],[data-sp-ring],[data-sp-cell]'); if (!b) { if (!(ev.target.closest && ev.target.closest('.sp-menu'))) menu(''); return; }
    var A = function (n) { return b.getAttribute(n); }, has = function (n) { return b.hasAttribute(n); }, ll = function (s) { return s.split(',').map(Number); };
    if (has('data-sp-menu')) { menu(A('data-sp-menu'), b); return; }
    if (has('data-sp-lay')) { var k = A('data-sp-lay'); S.lay[k] = b.checked; save(); extras(true); motion(); loadTracks(); changed(); return; }
    if (!b.closest('.sp-menu')) menu('');
    if (has('data-sp-go')) go(A('data-sp-go'));
    else if (has('data-sp-only')) { var o = A('data-sp-only'); S.only = S.only === o ? '' : o; if (b.closest('.sp-counts') && S.tab !== 'storms' && !S.sel) S.tab = 'storms'; if (b.closest('.sp-counts') && S.sel) { unsel(); country(); } changed(); }
    else if (has('data-sp-tab')) { S.tab = A('data-sp-tab'); if (S.only === 'lsr') S.only = ''; unsel(); changed(); if (S.tab === 'outlook') country(); }
    else if (has('data-sp-prod')) { var p = A('data-sp-prod'); S.both = p === 'BOTH'; if (!S.both) S.prod = p; save(); product(); if (MAP.a && MAP.a.getZoom() < 6.6) { var top1 = view().filter(shown)[0]; if (!S.sel && top1) go(top1.id); } }
    else if (has('data-sp-back')) { S.back = +A('data-sp-back'); S.t = null; rangeName(); menu(''); loadLsr(); tick(); }
    else if (has('data-sp-fly')) { if (has('data-t')) { var t = +A('data-t'); if (t >= span()[0]) S.t = Math.min(now(), t); } var g = ll(A('data-sp-fly')); S.free = true; MAP.a.flyTo({ center: g, zoom: Math.max(8.4, MAP.a.getZoom()), duration: 900, essential: true }); recentre(); tick(); }
    else if (has('data-sp-time')) { var tt = +A('data-sp-time'); if (tt >= span()[0]) { halt(); S.t = tt + MIN; tick(); var it = pick(); if (it) frame(it); } else { S.back = now() - tt > 3 * HOUR ? 360 : 180; rangeName(); if (tt >= span()[0]) { S.t = tt + MIN; tick(); var i2 = pick(); if (i2) frame(i2); } } }
    else if (has('data-sp-open')) { var loc = A('data-sp-open'); if (typeof BACK !== 'undefined') BACK.leaving(); off(); if (typeof HOME !== 'undefined') HOME.off(); document.getElementById('locationInput').value = loc; doFetch(); }
    else if (has('data-sp-site')) { RAD.pick = A('data-sp-site'); RAD.bad = {}; menu(''); chooseSite(); }
    else if (has('data-sp-at')) { if (has('data-id')) { go(A('data-id')); return; } var c = ll(A('data-sp-at')); fly(function (m) { m.flyTo({ center: c, zoom: 8.2, essential: true }); }); S.free = true; }
    else if (has('data-sp-ring')) { var r = A('data-sp-ring'), rs = r[0] === 'w' ? (S.watches[+r.slice(1)] || {}).rings : (D.md[+r.slice(1)] || {}).rings; if (rs) { var x = [180, 90, -180, -90]; rs.forEach(function (l) { l.forEach(function (p2) { x[0] = Math.min(x[0], p2[0]); x[1] = Math.min(x[1], p2[1]); x[2] = Math.max(x[2], p2[0]); x[3] = Math.max(x[3], p2[1]); }); }); fly(function (m) { m.fitBounds([[x[0], x[1]], [x[2], x[3]]], { padding: pad(), maxZoom: 7, essential: true }); }); } }
    else if (has('data-sp-cell')) { var cc = ll(A('data-sp-cell')); fly(function (m) { m.flyTo({ center: cc, zoom: 8.8, essential: true }); }); S.free = true; }
    else { var a = A('data-sp'); if (a === 'exit') exit(); else if (a === 'all') all(); else if (a === 'play') play(); else if (a === 'live') { halt(); S.t = null; if (S.asof) replay(null); else tick(); } else if (a === 'now') { menu(''); replay(null); } else if (a === 'in') MAP.a.zoomIn(); else if (a === 'out') MAP.a.zoomOut(); else if (a === 'center') { var s = pick(); if (s) frame(s); }
      else if (a === 'prev') step1(-1); else if (a === 'next') step1(1); else if (a === 'more') { S.more = !S.more; panel(); } else if (a === 'sound') { S.snd = !S.snd; save(); soundIcon(); if (S.snd) tone(false); }
      else if (a === 'share') { hash(); var u = location.href, ok = function () { b.textContent = 'Link copied'; setTimeout(function () { ph = ''; panel(); }, 1600); }; if (navigator.clipboard) navigator.clipboard.writeText(u).then(ok, function () {}); }
      else if (a === 'old') { menu(''); S.old = true; off(); HOME.open('severe'); } }
  }
  function keys(e) {
    if (!S.on || e.metaKey || e.ctrlKey || e.altKey || /input|textarea|select/i.test((e.target && e.target.tagName) || '')) return; var k = e.key, m = q('.sp-menu'), done = true;
    if (k === 'Escape') { if (!m.hidden) menu(''); else if (MAP.pop) unpop(); else if (S.sel) all(); else exit(); } else if (k === ' ') { if (/^(BUTTON|SUMMARY|A)$/.test(e.target.tagName)) return; play(); } else if (k === 'ArrowLeft' || k === 'ArrowRight') { halt(); seek(T() + (k === 'ArrowLeft' ? -5 : 5) * MIN); } else if (k === ']') step1(1); else if (k === '[') step1(-1); else if (k === '+' || k === '=') MAP.a && MAP.a.zoomIn(); else if (k === '-') MAP.a && MAP.a.zoomOut(); else if (k === 'l' || k === 'L') { halt(); S.t = null; tick(); } else if (k === '/') q('.sp-find input').focus(); else done = false;
    if (done) { e.preventDefault(); e.stopPropagation(); }
  }

  /* reflectivity, velocity, or both side by side. Two panes only where there is velocity to show: close in, on one radar. The second map is made
     the first time it is wanted. */
  function twoUp() { return !!(S.both && RAD.site && MAP.a && MAP.a._ok && MAP.a.getZoom() >= 6.6); }
  function product() {
    var two = S.two = twoUp(), a = MAP.a, b = root.querySelector('.sp-map[data-m="b"]'); root.setAttribute('data-panes', two ? 'both' : 'one'); b.hidden = !two; if (a && a._ok) { a._disc.mom = S.both ? 'REF' : S.prod; a._disc.f = RAD.frame; a.triggerRepaint(); }
    if ((S.both || S.prod === 'VEL') && RAD.site && RAD.low.some(function (f) { return !f.mom.VEL; })) fill(RAD.low.reduce(function (a, f) { return Math.min(a, f.t); }, now()) - MIN, Math.min(T(), now()) + 2 * MIN);   // velocity asked for: it is read for the sweeps that came without
    var was = product.two; product.two = two;
    setTimeout(function () {
      if (!S.on || !a || !a._ok) return; a.resize(); if (was !== undefined && was !== two && S.sel && !S.free) { var it = pick(); if (it) frame(it, true); } if (!S.two) return; var cam = { center: a.getCenter(), zoom: a.getZoom() };
      if (!MAP.b) { MAP.b = { _ok: false }; mk(b.querySelector('.sp-cv'), 'VEL', cam).then(function (m) { if (!S.on) { m.remove(); MAP.b = null; return; } MAP.b = m; m._disc.f = RAD.frame; m.resize(); m.jumpTo({ center: a.getCenter(), zoom: a.getZoom() }); motion(); mosaic(); draw(); }); }
      else if (MAP.b._ok) { MAP.b.resize(); MAP.b.jumpTo(cam); } }, 30); key();
  }

  /* ════ running ════ */
  function changed() { if (!S.on) return; tick(); if (S.play) soon(); follow(); chooseSite(); announce(); if (S.want) { var it = find(S.want) || gone(S.want); if (it) { S.want = ''; go(it.id); } else if (D.ready) { S.want = ''; } } }
  function wake() { if (!S.on || document.hidden) return; if (!S.asof && Date.now() - D.to > 10 * MIN) loadDay(); beat(true); lock(); }
  function lock() { try { if (navigator.wakeLock && S.on && !document.hidden) navigator.wakeLock.request('screen').then(function (l) { S.lk = l; }, function () { /* the screen sleeps as usual */ }); } catch (e) { /* older browsers */ } }
  function lightning() {
    if (!S.lay.ltg || S.asof || typeof lightningServerKey === 'undefined' || !lightningServerKey || !MAP.a || MAP.a.getZoom() < 6) { if (D.ltg) { D.ltg = null; } return; } var b = MAP.a.getBounds(), f = function (v, up) { return (up ? Math.ceil(v * 5) / 5 : Math.floor(v * 5) / 5).toFixed(1); }, k = [f(b.getSouth()), f(b.getNorth(), 1), f(b.getWest()), f(b.getEast(), 1)].join(); if (D.ltgK === k && Date.now() - D.ltgAt < 50000) return; D.ltgK = k; D.ltgAt = Date.now(); var v = k.split(',');
    netFetch('/api/lightning/flashes?since_minutes=15&min_lat=' + v[0] + '&max_lat=' + v[1] + '&min_lon=' + v[2] + '&max_lon=' + v[3], { headers: { Accept: 'application/json' } }).then(function (r) { var at1 = +r.headers.get('X-Fetched-At') || Date.now(); return r.json().then(function (j) { if (!r.ok) throw new Error('HTTP ' + r.status); var x = HRMAP._ltg.read(j, at1); D.ltg = Array.isArray(x) ? x : (x && (x.list || x.flashes)) || null; still(T()); }); }).catch(function () { /* the map draws without it */ });
  }
  function extras(force) {
    if (!S.on) return; loadLsr(force === 2); if (S.lay.ltg) lightning(); if (S.asof) return;
    if (S.lay.cells || S.tab === 'storms') HRMAP._cells.get().then(function (l) { D.cells = l; tick(); }, function () { /* without them */ });
    if (S.lay.obs && Date.now() - D.obsAt > 5 * MIN) { D.obsAt = Date.now(); obs(); } if (S.lay.fronts && Date.now() - D.frontsAt > 20 * MIN) { D.frontsAt = Date.now(); USNOW._t.loadSfc().then(function (a) { D.fronts = a; tick(); }, function () { D.frontsAt = 0; }); } if (S.lay.otlk) loadOutlook();
  }
  function obs() { var ids = USNOW._t.STN.map(function (s) { return s[0]; }), j = []; for (var i = 0; i < ids.length; i += 160) j.push(getJ('https://aviationweather.gov/api/data/metar?ids=' + ids.slice(i, i + 160).join(',') + '&format=json').catch(function () { return []; })); Promise.all(j).then(function (r) { var by = {}; [].concat.apply([], r).forEach(function (x) { var o = USNOW._t.obsOf(x); if (o && Date.now() - o.t < 2 * HOUR && (!by[o.id] || by[o.id].t < o.t)) by[o.id] = o; }); D.obs = ids.map(function (k) { return by[k]; }).filter(Boolean); tick(); }); }
  function places() {   // the saved places, where this device already knows them, and the place last loaded
    var c = {}, out = [], seen = {}; try { c = JSON.parse(lsGet('usnow_xy', '{}')) || {}; } catch (e) { c = {}; } var add = function (n, la, lo) { if (!n || !isFinite(la) || !isFinite(lo) || seen[n.toLowerCase()]) return; seen[n.toLowerCase()] = 1; out.push({ name: n, la: +la, lo: +lo }); };
    if (typeof _lastLoc !== 'undefined' && _lastLoc && currentLat && currentLon) add((typeof _lastName !== 'undefined' && _lastName) || _lastLoc, +currentLat, +currentLon);
    getFavorites().slice(0, 12).forEach(function (n) { var x = c[n.toLowerCase()]; if (x) add(n, x[0], x[1]); else if (D.places) { var p = n.split(','), a = p[0].trim().toLowerCase(), s = (p[1] || '').trim().toUpperCase(); for (var i = 0; i < D.places.length; i++) if (D.places[i][0].toLowerCase() === a && (!s || stateOf(D.places[i]) === s.slice(0, 2))) { add(n, D.places[i][1], D.places[i][2]); break; } } }); D.mine = out;
  }
  var bn = 0; function beat(all1) {   // every 5 seconds: the clock and the storms move; the radar every 20; the rest every minute
    if (!S.on || document.hidden) return; bn++; if (!S.asof) { if (D.ready && Date.now() - (SEVL._S.at.warn || 0) < 60000) D.to = Date.now(); if (liveIn()) relink(); } if (live() && !S.play) tick(); if (all1 || bn % 4 === 0) { if (!S.asof && RAD.site) { engine().look(); watchRadar(); } if (!S.asof) mosTimes().then(function () { if (live() && !S.play) mosaic(); }); } if (all1 || bn % 12 === 0) { extras(); loadTracks(); } follow(); top(); key();
  }
  function data() {   // SEVL has read something new
    if (!S.on) return; var ch = false; if (!S.asof) { D.watch = SEVL._S.d.watch || []; D.md = SEVL._S.d.md || []; ch = liveIn(); } if (ch) relink(); else { still(T()); soon(); }
  }
  function open(o) {
    o = o || {}; build(); if (o.key) S.want = o.key; S.box = o.box || null; var at0 = o.at && isFinite(o.at) ? o.at : null; if (S.on) { if (at0 !== S.asof) replay(at0); else if (S.box) boxed(); else if (S.want) changed(); return Promise.resolve(true); }
    S.on = true; S.asof = at0; if (at0) S.back = 180; S.seen = S.seen || Date.now() - 10 * MIN; root.hidden = false; document.documentElement.classList.add('sp-open'); var bk = typeof BACK !== 'undefined' && BACK._stack().slice(-1)[0]; q('.sp-exit span').textContent = bk ? bk.label.split(' \u00b7 ')[0] : 'US map'; if (S.sh == null) sheet.to(1);
    if (!S.want) hash(); soundIcon(); rangeName(); top(); panel(); line(); wait('Opening the map\u2026'); D.watch = SEVL._S.d.watch || []; D.md = SEVL._S.d.md || []; if (!S.asof) liveIn(); B.sure = D.ready; link(B); news(); lock(); if (S.timer) clearInterval(S.timer); S.timer = setInterval(beat, 5000);
    loadGround().then(function () { places(); soon(); }, function () {}); var day = loadDay(); loadLsr(true); mosTimes();
    return boot().then(function () { if (!S.on || MAP.a) return; return mk(q('.sp-map[data-m="a"] .sp-cv'), S.both ? 'REF' : S.prod, S.cam); }).then(function (m) {
      if (!S.on) { if (m) m.remove(); return true; } if (m) MAP.a = m; wait(''); mosTimes().then(function () { mosaic(); }); product(); motion(); draw(); if (S.box) boxed(); else if (S.want || S.sel) changed(); else if (!S.cam) country(true); var once = function () { if (!S.sel && !S.free && !S.cam && !S.want && !S.box) country(true); changed(); }; day.then(once, once); extras(2); return true;
    }).catch(function (e) { console.warn('[severe] ' + ((e && e.stack) || e)); var w = S.want || S.sel; off(); S.old = true; S.why = (e && e.message) || 'the map did not load'; if (o.fail) o.fail(w); return false; });
  }
  function boxed() { var b = S.box; if (!b || !MAP.a) return; unsel(); fly(function (m) { m.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: pad(), maxZoom: 7, duration: 0 }); }); S.free = true; }
  function off() {   // everything stops; the view is kept for coming back
    if (!S.on) return; S.on = false; halt(); clearInterval(S.timer); S.timer = null; menu(''); unpop(); if (MAP.a && MAP.a._ok) S.cam = { center: MAP.a.getCenter(), zoom: MAP.a.getZoom() }; if (RAD.eng) RAD.eng.quiet(); RAD.site = null; RAD.frame = null; RAD.old = {}; RAD.low = []; RAD.vol = {}; RAD.fill = null; RAD.late = null; RAD.near = null; TK = {}; [MAP.a, MAP.b].forEach(function (m) { if (m && m.remove) { m._ok = false; try { m.remove(); } catch (e) { /* already gone */ } } }); MAP.a = MAP.b = null;
    try { if (S.lk) S.lk.release(); } catch (e) { /* already let go */ } S.lk = null; announce.on = false; root.hidden = true; document.documentElement.classList.remove('sp-open');
  }
  function exit() { var bk = typeof BACK !== 'undefined' && BACK._stack().length; if (S.asof) { S.asof = null; S.back = 60; B = book(); } S.sel = ''; S.cam = null; off(); if (bk) BACK.back(); else HOME.open('us'); }
  function bootHash(h) { h = h == null ? location.hash : h; var m = /^#(?:severe|storm=([^&]+))(?:&at=([0-9TZ:.\-]+))?$/.exec(h || ''); if (!m) return null; var t = m[2] ? Date.parse(m[2].replace(/Z?$/, 'Z')) : null; return { key: m[1] ? decodeURIComponent(m[1]) : '', at: isFinite(t) && t && t < Date.now() - 4 * MIN && t > Date.now() - 7 * DAY ? t : null }; }
  function snap() { var it = S.sel ? find(S.sel) || gone(S.sel) : null, k = it ? it.w.key : '', a = S.asof; return { key: 'severe' + (k ? ':' + it.id : ''), label: it ? (it.num ? 'Storm ' + it.num : it.w.ev) : 'Severe weather', restore: function () { HOME.open('severe', { key: k, at: a }); } }; }

  return { open: open, off: off, data: data, on: function () { return S.on; }, want: function (k) { S.want = k; if (S.on) changed(); }, bootHash: bootHash, snap: snap, replay: replay, _S: S, _D: D, _map: MAP, _rad: RAD,
           _t: { slide: slide, offScale: offScale, sync: sync, marks: marks, stormOf: stormOf, RT: RT, spotAt: spotAt, pathOf: pathOf, stops: stops, fill: fill, watchRadar: watchRadar, newest: newest, tracks: function () { return TK; }, measure: measure, turning: turning, echo: echo, rough: rough, kmTo: kmTo, by: by, book: book, take: take, put: put, link: link, items: items, posAt: posAt, reach: reach, threat: threat, msgAt: msgAt, endOf: endOf, at: at, find: find, go: go, all: all, seek: seek, play: play, frames: frames, gateAt: gateAt, recolour: recolour, where: where, ahead: ahead, coming: coming, news: function () { return B.news; }, storms: function () { return B.storms; }, view: view, step: step, miles: miles, country: country } };
})();
