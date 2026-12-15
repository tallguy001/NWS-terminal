/* ════ Terminal TV (v3.142.0; music v3.143.0) ════
   The Terminal as a channel that runs itself, for a TV, a spare iPad on a stand, or a stream. Opened at #tv (the place last
   viewed, else the first saved place) or #tv&loc=<place>. Loaded by app.js only when the address asks for it, so the rest of the
   app never pays for it.

   How it works: the place is loaded the normal way (doFetch), so every number is the one the app shows. The TV owns the whole
   screen and steps through segments. Map segments borrow the app's own map cards (the radar's #hrMap-radar and the Weather
   maps' #regMapCard), moved into the TV's stage and drawn by their own code; the rest are drawn here from what the app already
   holds. A 1920 by 1080 canvas is scaled to fit any screen, so a TV, an iPad and a 1080p stream all show the same picture.

   Keeping itself current, with no one touching it:
   - each segment draws from fresh data when it comes up (the radar asks for new frames, a map past its refresh time redraws);
   - the place is reloaded in the background every 10 minutes (observations, forecast, discussion), between map segments;
   - alerts for the place are read every minute; a warning takes over the screen at once and comes back every other segment;
   - the city ticker is re-read every 10 minutes;
   - a new release of the app reloads the page (checked every 10 minutes), and the page reloads itself once a night;
   - the screen is asked to stay awake (Safari supports this; setting Auto-Lock to Never is the sure way on an iPad).

   Options in the address: &loc=<place>, &seg=<id> (show one segment only, kept fresh), &music=0 (start with the music off), &broadcast=1 (leaves out anything the
   Terminal has no right to rebroadcast: the camera tour and the paid lightning feed), &fast=1 (short segments, for tests).
   Segment ids: now, radar, temps, surface, future, snow, storms, forecast, forecaster, cams, almanac, national. */
var TVM = (function () {
  var MIN = 60000, W = 1920, H = 1080;
  var P = new URLSearchParams(location.hash.replace(/^#/, ''));
  var CFG = { loc: P.get('loc') || '', seg: P.get('seg') || '', broadcast: P.get('broadcast') === '1', fast: P.get('fast') === '1' };
  var S = { on: false, i: -1, cur: null, timer: null, paused: false, at: 0, dur: 0, since: 0, warnShown: 0, alerts: [], alertsAt: 0, tick: [], tickAt: 0,
            loadedAt: 0, started: Date.now(), seq: 0, ctlT: null, lock: null, pageT: null };

  function $(id) { return document.getElementById(id); }
  function q(sel, root) { return (root || document).querySelector(sel); }
  function tz() { return typeof locTimezone !== 'undefined' && locTimezone ? locTimezone : undefined; }
  function clock(ms) { return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz() }); }
  function ago(ms) { var m = Math.round((Date.now() - ms) / MIN); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : Math.floor(m / 60) + ' h ' + (m % 60 ? m % 60 + ' min ' : '') + 'ago'; }
  function strip(h) { var d = document.createElement('div'); d.innerHTML = h || ''; return (d.textContent || '').replace(/\s+/g, ' ').trim(); }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function dur(s) { return CFG.fast ? 5000 : s * 1000; }
  function place() { return (typeof _lastName !== 'undefined' && _lastName) || (typeof _lastLoc !== 'undefined' && _lastLoc) || CFG.loc; }
  function city() { return String(place() || '').split(',')[0]; }
  function tcol(f) { return typeof OBSUI !== 'undefined' ? OBSUI.tcol(f) : '#E8EEF6'; }
  function pop(p) { return p && p.probabilityOfPrecipitation && p.probabilityOfPrecipitation.value ? p.probabilityOfPrecipitation.value : 0; }
  function periods() { return typeof forecastPeriods !== 'undefined' && forecastPeriods ? forecastPeriods : []; }

  /* ════ the frame ════ */
  var LOGO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.5 19a4.5 4.5 0 1 0 0-9h-1.8A7 7 0 1 0 4 16.7"/><path d="m8 20 2-4M13 20l2-4"/></svg>';
  function build() {
    var el = document.createElement('div'); el.id = 'tvEl'; el.className = 'tv'; el.setAttribute('role', 'application'); el.setAttribute('aria-label', 'Terminal TV');
    el.innerHTML = '<div class="tv-c">' +
      '<header class="tv-top"><div class="tv-brand">' + LOGO + '<span>Terminal <b>TV</b></span></div>' +
        '<div class="tv-title"><h1 class="tv-h">Tuning in</h1><p class="tv-sub"></p></div>' +
        '<div class="tv-when"><span class="tv-place"></span><span class="tv-clock"></span></div><div class="tv-prog"><i></i></div></header>' +
      '<main class="tv-main"><div class="tv-stage"><div class="tv-msg">Loading ' + esc(CFG.loc || 'the weather') + '…</div></div><aside class="tv-rail" aria-live="off"></aside></main>' +
      '<div class="tv-crawl hidden" role="status"><span class="tv-crawl-k"></span><div class="tv-crawl-run"><div class="tv-crawl-track"></div></div></div>' +
      '<footer class="tv-tick"><span class="tv-tick-k">Around the region</span><div class="tv-tick-run"><div class="tv-tick-track"></div></div></footer>' +
      '<div class="tv-ctl" aria-hidden="true"><button type="button" data-tv="prev">Previous</button><button type="button" data-tv="pause">Pause</button>' +
        '<button type="button" data-tv="next">Next</button><button type="button" data-tv="music">Music off</button><button type="button" data-tv="leave">Leave TV</button></div>' +
      '<button type="button" class="tv-tap hidden" data-tv="music-start">Tap for music</button>' +
      '<div class="tv-park" hidden></div></div>';
    document.body.appendChild(el);
    el.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-tv]') : null; showCtl();
      if (!b) return; var a = b.getAttribute('data-tv');
      if (a === 'next') go(1); else if (a === 'prev') go(-1); else if (a === 'pause') pause(!S.paused); else if (a === 'leave') leave(); else if (a === 'music') MUSIC.toggle(); else if (a === 'music-start') MUSIC.start(true);
    });
    el.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse') showCtl(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1); else if (e.key === ' ') { e.preventDefault(); pause(!S.paused); } else if (e.key === 'Escape') leave(); else if (e.key === 'm' || e.key === 'M') MUSIC.toggle(); else if (e.key === 'ArrowUp') MUSIC.vol(0.1); else if (e.key === 'ArrowDown') MUSIC.vol(-0.1);
    });
    window.addEventListener('resize', fit); fit();
    return el;
  }
  function fit() { var c = q('#tvEl .tv-c'); if (!c) return; var k = Math.min(window.innerWidth / W, window.innerHeight / H);
    c.style.transform = 'translate(-50%, -50%) scale(' + k.toFixed(4) + ')'; }
  function showCtl() { var c = q('#tvEl .tv-ctl'); if (!c) return; c.classList.add('on'); clearTimeout(S.ctlT); S.ctlT = setTimeout(function () { c.classList.remove('on'); }, 5000); }
  function leave() {   // v3.148.0: back to the app. Changing only the address's #part does not load a page, and the app ignores it while TV is on, so the new address is loaded afresh
    var u = location.pathname + (place() ? '#loc=' + encodeURIComponent((typeof _lastLoc !== 'undefined' && _lastLoc) || place()) : '');
    try { history.pushState(null, '', u); } catch (e) { location.href = u; return; }   // pushed, so Back returns to TV
    location.reload();
  }
  function head(title, sub) { q('#tvEl .tv-h').textContent = title; q('#tvEl .tv-sub').textContent = sub || ''; }
  function tickClock() {
    var c = q('#tvEl .tv-clock'), p = q('#tvEl .tv-place'); if (!c) return;
    c.textContent = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz() });
    p.textContent = place() ? String(place()).replace(/,\s*US$/, '') : '';
    var bar = q('#tvEl .tv-prog i'); if (bar && S.dur) bar.style.width = (S.paused ? (bar.style.width || '0%') : Math.min(100, (Date.now() - S.at) / S.dur * 100).toFixed(2) + '%');
  }

  /* ════ the stage ════ */
  function stage() { return q('#tvEl .tv-stage'); }
  function rail() { return q('#tvEl .tv-rail'); }
  function layout(kind) { q('#tvEl .tv-main').setAttribute('data-l', kind); }
  function park() {   // the borrowed cards go back to the TV's own drawer when another segment takes the stage
    var pk = q('#tvEl .tv-park'); ['hrMap-radar', 'regMapCard'].forEach(function (id) { var e = $(id); if (e && e.parentNode !== pk && e.closest('#tvEl')) pk.appendChild(e); });
    if (typeof HRMAP !== 'undefined') HRMAP.leave('radar');   // the loop stops while it is not on screen
  }
  function fact(k, v, note) { return '<div class="tv-fact"><span class="tv-k">' + esc(k) + '</span><span class="tv-v">' + v + '</span>' + (note ? '<span class="tv-n">' + esc(note) + '</span>' : '') + '</div>'; }
  function stamp(t) { return '<p class="tv-stamp">' + esc(t) + '</p>'; }

  /* the next-6-hours line and the next rain or snow, as the Now page words them */
  function next6() { try { return typeof NOWX !== 'undefined' && NOWX.next6 ? strip(NOWX.next6()).replace(/^Next 6 hours:\s*/, '') : ''; } catch (e) { return ''; } }
  function nextPrecip() { try { return typeof NOWX !== 'undefined' && NOWX.nextPrecip ? NOWX.nextPrecip() : ''; } catch (e) { return ''; } }
  function wetSoon(h) {   // rain or snow at 30% or more within h hours, from the NWS hourly forecast
    var hp = typeof _hourlyPeriods !== 'undefined' && _hourlyPeriods ? _hourlyPeriods : null, now = Date.now(); if (!hp) return false;
    return hp.some(function (p) { var t = Date.parse(p.startTime); return t + 36e5 > now && t < now + h * 36e5 && pop(p) >= 30; });
  }
  function inForecast(re, n, minPop) { return periods().slice(0, n).some(function (p) { return re.test(p.shortForecast + ' ' + p.detailedForecast) && pop(p) >= (minPop || 0); }); }

  /* ════ segments ════ */
  var SEGS = [
    { id: 'now', title: 'Right now', show: segNow, len: 16 },
    { id: 'radar', title: 'Radar', show: segRadar, len: 26 },
    { id: 'temps', title: 'Temperatures across the region', show: function () { return segReg('temp'); }, len: 15 },
    { id: 'surface', title: 'Surface map', show: function () { return segReg('sfcmap'); }, len: 15 },
    { id: 'future', title: 'Future radar', show: function () { return segReg('fradar'); }, len: 18, when: function () { return wetSoon(18); } },
    { id: 'snow', title: 'Snow forecast', show: function () { return segReg('fcsnow'); }, len: 15, when: function () { return inForecast(/snow/i, 6, 40); } },
    { id: 'storms', title: 'Storm chances', show: function () { return segReg('tstm'); }, len: 15, when: function () { return inForecast(/thunder|t-storm/i, 4, 20); } },
    { id: 'forecast', title: 'The week ahead', show: segWeek, len: 20 },
    { id: 'forecaster', title: 'From the forecaster', show: segAfd, len: 18, when: function () { return !!afdItems().items.length; } },
    { id: 'cams', title: 'Cameras near you', show: segCams, len: 20, rights: true },
    { id: 'almanac', title: 'Almanac', show: segAlmanac, len: 14 },
    { id: 'national', title: 'Across the country', show: segNational, len: 18 }
  ];
  var ALERT = { id: 'alert', title: 'Warning', show: segAlert, len: 20 };
  function byId(id) { return id === 'alert' ? ALERT : SEGS.filter(function (s) { return s.id === id; })[0]; }
  function rundown() {
    if (CFG.seg && byId(CFG.seg)) return [byId(CFG.seg)];
    return SEGS.filter(function (s) { if (CFG.broadcast && s.rights) return false; try { return !s.when || s.when(); } catch (e) { return false; } });
  }

  function go(step) {
    clearTimeout(S.timer); if (!S.on) return;
    var list = rundown(), my = ++S.seq, seg;
    var warns = S.alerts.filter(isWarn);
    if (warns.length && !CFG.seg && step > 0 && S.cur !== ALERT && (S.warnShown === 0 || S.since >= 2)) { seg = ALERT; S.since = 0; S.warnShown = Date.now(); }
    else {
      /* where the rundown stands: the last regular segment shown (a warning is not a place in it). A segment that has dropped out
         of the rundown since (the rain ended) counts as the one before it, so the order carries on. */
      var cur = S.prev, at = cur ? list.indexOf(cur) : -1;
      if (at < 0 && cur) at = list.filter(function (s) { return SEGS.indexOf(s) < SEGS.indexOf(cur); }).length - 1;
      S.i = ((at + (step == null ? 1 : step)) % list.length + list.length) % list.length; seg = list[S.i]; S.prev = seg; S.since++;
    }
    q('#tvEl').classList.toggle('alerting', seg === ALERT);
    MUSIC.duck(seg === ALERT);   // the music steps aside while a warning is on air
    if (seg === list[0] && seg.id !== 'alert') maybeReload();
    S.cur = seg;
    var st = stage(), r = rail();
    st.classList.add('out'); r.classList.add('out');
    setTimeout(function () {
      if (my !== S.seq) return;
      park(); st.innerHTML = ''; r.innerHTML = ''; layout('map');
      head(seg.title, '');
      var p; try { p = Promise.resolve(seg.show(st, r)); } catch (e) { p = Promise.reject(e); }
      p.then(function (ok) {
        if (my !== S.seq) return;
        st.classList.remove('out'); r.classList.remove('out');
        if (ok === false) {   // nothing to show: on to the next (a single segment asked for says so and tries again in a minute)
          if (list.length === 1) { layout('full'); st.innerHTML = '<div class="tv-msg">Nothing to show here for ' + esc(city()) + ' right now. Trying again in a minute.</div>'; }
          S.timer = setTimeout(function () { go(list.length > 1 ? 1 : 0); }, list.length > 1 ? 400 : 60000); return; }
        S.at = Date.now(); S.dur = dur(seg.len);
        if (!S.paused) S.timer = setTimeout(function () { go(1); }, S.dur);
      }, function (e) {
        if (my !== S.seq) return;
        console.warn('[TV] ' + seg.id + ': ' + ((e && e.message) || e));
        st.classList.remove('out'); r.classList.remove('out');
        S.timer = setTimeout(function () { go(list.length > 1 ? 1 : 0); }, list.length > 1 ? 400 : 60000);
      });
    }, 380);
  }
  function pause(v) {
    S.paused = v; var b = q('#tvEl [data-tv="pause"]'); if (b) b.textContent = v ? 'Play' : 'Pause';
    clearTimeout(S.timer);
    if (!v) { S.at = Date.now(); S.timer = setTimeout(function () { go(1); }, S.dur || dur(15)); }
  }

  /* ---- Right now ---- */
  function segNow(st, r) {
    var o = typeof _nowObs !== 'undefined' ? _nowObs : null; if (!o || o.tempF == null) return false;
    layout('full'); var x = o.x || {};
    head('Right now', x.station ? 'Observed at ' + x.station : '');
    var tiles = [];
    if (o.feels != null && o.feels !== o.tempF) tiles.push(['Feels like', o.feels + '°', x.feelsWhy || '']);
    if (o.wind) tiles.push(['Wind', esc(o.wind), '']);
    if (x.dewF != null) tiles.push(['Dew point', x.dewF + '°', '']);
    if (x.rh != null) tiles.push(['Humidity', x.rh + '%', '']);
    if (x.pressure) tiles.push(['Pressure', x.pressure + ' in', '']);
    if (x.vis != null) tiles.push(['Visibility', (+x.vis >= 10 ? '10+' : x.vis) + ' mi', '']);
    var sd = window._solarToday, now = Date.now();
    if (sd && sd.sunrise && sd.sunset) { var ev = now < +sd.sunrise ? ['Sunrise', sd.sunrise] : now < +sd.sunset ? ['Sunset', sd.sunset] : null; if (ev) tiles.push([ev[0], clock(+ev[1]), '']); }
    var n6 = next6(), np = nextPrecip();
    st.innerHTML = '<div class="tv-now">' +
      '<div class="tv-now-main"><div class="tv-now-t" style="color:' + tcol(o.tempF) + '">' + o.tempF + '<sup>°</sup></div>' +
        '<div class="tv-now-d"><span class="tv-now-ic" aria-hidden="true">' + (typeof wxColor === 'function' ? wxColor(o.desc, x.night) : '') + '</span><span>' + esc(o.desc || '') + '</span></div></div>' +
      '<div class="tv-now-grid">' + tiles.slice(0, 6).map(function (t) { return fact(t[0], t[1], t[2]); }).join('') + '</div>' +
      '<div class="tv-now-next">' + (n6 ? '<p><b>Next 6 hours</b>' + esc(n6) + '</p>' : '') + (np ? '<p><b>Rain and snow</b>' + esc(np) + '</p>' : '') + '</div>' +
      (x.obsT ? stamp('Observed ' + clock(x.obsT) + ', ' + ago(x.obsT)) : '') + '</div>';
  }

  /* ---- Radar: the app's own radar card, looping ---- */
  function segRadar(st, r) {
    if (typeof HRMAP === 'undefined' || !$('hrMap-radar')) return false;
    var card = $('hrMap-radar'); st.appendChild(card);
    HRMAP.pick('radar', { base: 'site', ltg: !CFG.broadcast });   // broadcast: no lightning (the live strikes are a paid feed)
    HRMAP.show('radar');
    railNotes(r, [['Next 6 hours', next6()], ['Rain and snow', nextPrecip()]]);
    var my = S.seq;
    return waitFor(function () { var sl = q('.hr-slider', card); return sl && +sl.max > 0 && q('.hr-stage svg', card); }, 20000).then(function () {
      if (my !== S.seq) return;
      var b = q('[data-play]', card); if (b && !/pause|stop|loading/i.test(b.textContent)) b.click();
      var t = q('.hr-time', card), upd = function () { var s = q('#tvEl .tv-rail .tv-stamp'); if (s && t && t.textContent) s.textContent = 'Frame ' + t.textContent; };
      r.insertAdjacentHTML('beforeend', stamp(''));
      var iv = setInterval(function () { if (my !== S.seq) { clearInterval(iv); return; } upd(); }, 500);
      head('Radar', 'The last two hours, looping');
    });
  }

  /* ---- the Weather maps: temperatures, surface map, future radar, snow, storms ---- */
  var REG_SUB = { temp: 'Observed at stations near you', sfcmap: 'Fronts, pressure and station plots', fradar: 'HRRR forecast radar, not observed',
                  fcsnow: 'National Weather Service snow forecast', tstm: 'Storm Prediction Center outlook' };
  function segReg(layer) {
    if (typeof REGMAP === 'undefined' || !$('regMapCard')) return false;
    var st = stage(), r = rail(), card = $('regMapCard'); st.appendChild(card);
    REGMAP.pick(layer); REGMAP.ensure();
    head(q('#tvEl .tv-h').textContent, REG_SUB[layer] || '');
    var notes = [];
    if (layer === 'temp' || layer === 'sfcmap') notes = regionNotes(layer);
    else notes = [['Rain and snow', nextPrecip()], ['Next 6 hours', next6()]];
    railNotes(r, notes);
    return waitFor(function () { var s = $('regMapStage'); return s && q('svg.regmap-svg', s) && !s.classList.contains('is-loading'); }, 25000).then(function () {
      var sv = q('#regMapStage svg.regmap-svg'), lab = sv && sv.getAttribute('aria-label');
      var sub = q('#regMapStage .regmap-title-sub') || null;
      var stamps = sv ? Array.prototype.map.call(sv.querySelectorAll('text'), function (t) { return t.textContent; }).filter(function (t) { return /^(Observed|Valid|Issued|Forecast|From|Stations)\s.*\d/.test(t); }) : [];
      if (stamps[0]) r.insertAdjacentHTML('beforeend', stamp(stamps[0]));
    }, function () { /* the card says why it did not draw */ });
  }
  function regionNotes(layer) {   // the warmest and coldest of the ticker's cities, and the place itself
    var o = typeof _nowObs !== 'undefined' ? _nowObs : null, x = (o && o.x) || {}, out = [];
    if (o && o.tempF != null) out.push([city() + ' now', o.tempF + '°' + (o.desc ? ', ' + o.desc.toLowerCase() : '')]);
    var t = S.tick.filter(function (c) { return c.tf != null && c.near; }).slice().sort(function (a, b) { return b.tf - a.tf; });
    if (layer === 'temp' && t.length > 2) { out.push(['Warmest nearby', t[0].city + ', ' + Math.round(t[0].tf) + '°']); out.push(['Coldest nearby', t[t.length - 1].city + ', ' + Math.round(t[t.length - 1].tf) + '°']); }
    if (layer === 'sfcmap') { if (x.pressure) out.push(['Pressure here', x.pressure + ' in']); if (o && o.wind) out.push(['Wind here', o.wind]); out.push(['Next 6 hours', next6()]); }
    return out;
  }
  function railNotes(r, rows) { r.innerHTML = rows.filter(function (x) { return x[1]; }).map(function (x) { var f = fact(x[0], esc(x[1])); return String(x[1]).length > 26 ? f.replace('class="tv-v"', 'class="tv-v tv-p"') : f; }).join(''); }

  /* ---- The week ahead ---- */
  function segWeek(st) {
    var fp = periods(); if (!fp.length) return false;
    layout('full');
    var days = [];
    for (var i = 0; i < fp.length && days.length < 7; i++) {
      var p = fp[i];
      if (p.isDaytime) { var n = fp[i + 1] && !fp[i + 1].isDaytime ? fp[i + 1] : null; days.push({ d: p, n: n, i: i }); if (n) i++; }
      else if (i === 0) days.push({ d: null, n: p, i: 0 });
    }
    var first = fp[0];
    st.innerHTML = '<div class="tv-week">' + days.map(function (x, k) {
      var m = x.d || x.n, when = new Date(m.startTime), pp = Math.max(pop(x.d), pop(x.n));
      var name = k === 0 ? (x.d ? 'Today' : 'Tonight') : locDTF({ weekday: 'long' }).format(when);
      var hi = x.d ? x.d.temperature : null, lo = x.n ? x.n.temperature : null;
      return '<div class="tv-day' + (k === 0 ? ' first' : '') + '"><span class="tv-day-n">' + esc(name) + '</span><span class="tv-day-dt">' + esc(locDTF({ month: 'short', day: 'numeric' }).format(when)) + '</span>' +
        '<span class="tv-day-ic" aria-hidden="true">' + (typeof wxColor === 'function' ? wxColor(m.shortForecast, !x.d, pp) : '') + '</span>' +
        '<span class="tv-day-hi" style="color:' + (hi != null ? tcol(hi) : 'inherit') + '">' + (hi != null ? hi + '°' : '') + '</span>' +
        '<span class="tv-day-lo">' + (lo != null ? (hi != null ? 'Low ' : 'Low ') + lo + '°' : '') + '</span>' +
        '<span class="tv-day-p' + (pp >= 15 ? '' : ' dry') + '">' + (pp >= 15 ? pp + '% chance' : 'Dry') + '</span>' +
        '<span class="tv-day-c">' + esc(m.shortForecast || '') + '</span></div>';
    }).join('') + '</div>' +
      (first && first.detailedForecast ? '<p class="tv-week-lead"><b>' + esc(first.name) + '</b>' + esc(clip(first.detailedForecast, 230)) + '</p>' : '') +
      (typeof _secStamp !== 'undefined' && _secStamp.hourly ? stamp('National Weather Service forecast, issued ' + clock(_secStamp.hourly.ts)) : stamp('National Weather Service forecast'));
  }
  function clip(t, n) { t = String(t || ''); if (t.length <= n) return t; var c = t.lastIndexOf('. ', n); return c > n * 0.5 ? t.slice(0, c + 1) : t.slice(0, n).replace(/\s+\S*$/, '') + '…'; }

  /* ---- From the forecaster: the discussion's key messages, as the Now page shows them ---- */
  function afdItems() {
    var b = $('nwAfdBody'); if (!b) return { items: [], meta: '' };
    var items = Array.prototype.map.call(b.querySelectorAll('.nw-km li'), function (li) { return li.textContent.trim(); }).filter(Boolean);
    var upd = q('.nw-upd', b), ut = upd ? upd.textContent.replace(/^Update:\s*/, '').trim() : '';
    if (!items.length && ut) { items = [ut]; ut = ''; }
    var meta = q('.nw-meta', b); return { items: items, upd: ut, meta: meta ? meta.textContent.replace(/Read the full discussion\.?/, '').trim().replace(/[.,]\s*$/, '') : '' };
  }
  function segAfd(st) {
    var a = afdItems(); if (!a.items.length) return false;
    layout('full');
    var list = a.items.slice(0, 3), long = list.join(' ').length > 520;
    head('From the forecaster', a.meta);
    st.innerHTML = '<div class="tv-afd' + (long ? ' long' : '') + '">' + list.map(function (t) { return '<p>' + esc(clip(t, 300)) + '</p>'; }).join('') +
      (a.upd && list.join(' ').length < 420 ? '<p class="tv-afd-u"><b>Latest update</b>' + esc(clip(a.upd, 300)) + '</p>' : '') + '</div>';
  }

  /* ---- Cameras near you: still cameras only (road, airport and rooftop), four at a time ---- */
  function segCams(st) {
    if (typeof CAMS === 'undefined' || !CAMS._data) return false;
    CAMS.ensure();
    var my = S.seq;
    return waitFor(function () { return CAMS._data() && CAMS._data().length; }, 12000).then(function () {
      if (my !== S.seq) return false;
      var la = +currentLat, lo = +currentLon;
      /* a camera with a current still: road, airport, rooftop and Windy cameras by their picture, a station's Weather Vision camera by its latest frame
         (YouTube streams come with no current still, so they stay in the app) */
      var pic = function (c) { var u = /^(wis|dot|avwx|ssec|windy)$/.test(c.src) ? c.img : c.src === 'wv' ? c.thumb : ''; return typeof u === 'string' && /^https:\/\//.test(u) ? u : ''; };
      var list = CAMS._data().filter(function (c) { return pic(c) && isFinite(+c.lat) && isFinite(+c.lon); })
        .map(function (c) { return { c: c, d: haversine(la, lo, c.lat, c.lon), u: pic(c) }; }).sort(function (a, b) { return a.d - b.d; }).slice(0, 8);
      if (list.length < 2) return false;
      layout('full');
      var pages = [list.slice(0, 4), list.slice(4, 8)].filter(function (p) { return p.length >= 2; }), pg = 0, t = Date.now();
      var draw = function () {
        var pgList = pages[pg % pages.length];
        st.innerHTML = '<div class="tv-cams n' + pgList.length + '">' + pgList.map(function (x) {
          var c = x.c, who = c.src === 'wis' ? 'WisDOT 511' : c.src === 'avwx' ? 'AviationWX.org' : c.src === 'ssec' ? 'UW-Madison SSEC/AOS' : c.src === 'windy' ? 'Windy.com webcams' : c.src === 'wv' ? (c.owner || 'Weather Vision') : (c.attr || 'State DOT');
          return '<figure class="tv-cam"><img alt="" src="' + esc(x.u + (x.u.indexOf('?') >= 0 ? '&' : '?') + 't=' + Math.floor(t / 60000)) + '" onerror="this.closest(\'.tv-cam\').classList.add(\'dead\')">' +
            '<figcaption><b>' + esc(c.title || 'Camera') + '</b><span>' + (x.d < 10 ? x.d.toFixed(1) : Math.round(x.d)) + ' mi from ' + esc(city()) + '</span><i>' + esc(who) + '</i></figcaption></figure>';
        }).join('') + '</div>';
      };
      draw();
      if (pages.length > 1) { var iv = setInterval(function () { if (my !== S.seq) { clearInterval(iv); return; } pg++; draw(); }, dur(10)); }
    });
  }

  /* ---- Almanac: the day's normals and records, and the sun ---- */
  function segAlmanac(st) {
    var cn = typeof climateNormals !== 'undefined' ? climateNormals : null, sd = window._solarToday;
    if (!cn && !(sd && sd.sunrise)) return false;
    layout('full');
    var today = locDTF({ weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
    head('Almanac', today);
    var rows = [];
    if (cn && cn.avgHigh != null) rows.push(['Normal high', '<span style="color:' + tcol(cn.avgHigh) + '">' + cn.avgHigh + '°</span>', '1991 to 2020']);
    if (cn && cn.avgLow != null) rows.push(['Normal low', '<span style="color:' + tcol(cn.avgLow) + '">' + cn.avgLow + '°</span>', '1991 to 2020']);
    if (cn && cn.recordHigh) rows.push(['Record high', '<span style="color:' + tcol(cn.recordHigh.value) + '">' + cn.recordHigh.value + '°</span>', 'In ' + cn.recordHigh.year]);
    if (cn && cn.recordLow) rows.push(['Record low', '<span style="color:' + tcol(cn.recordLow.value) + '">' + cn.recordLow.value + '°</span>', 'In ' + cn.recordLow.year]);
    var sun = [];
    if (sd && sd.sunrise) sun.push(['Sunrise', clock(+sd.sunrise), '']);
    if (sd && sd.sunset) sun.push(['Sunset', clock(+sd.sunset), '']);
    if (sd && sd.sunrise && sd.sunset) { var m = Math.round((+sd.sunset - +sd.sunrise) / MIN); sun.push(['Daylight', Math.floor(m / 60) + ' h ' + (m % 60) + ' min', '']); }
    st.innerHTML = '<div class="tv-alm"><div class="tv-alm-col">' + rows.map(function (x) { return fact(x[0], x[1], x[2]); }).join('') + '</div>' +
      '<div class="tv-alm-col sun">' + sun.map(function (x) { return fact(x[0], x[1], x[2]); }).join('') + '</div></div>' +
      (cn && cn.firstYear ? stamp('Normals and records for this spot from ERA5 reanalysis (Open-Meteo), ' + cn.firstYear + ' to ' + (cn.lastYear || 'now') + '. Official station records can differ.') : '');
  }

  /* ---- Across the country: radar, fronts and the events the US map lists ---- */
  function segNational(st, r) {
    if (typeof USNOW === 'undefined' || !USNOW.mini) return false;
    var my = S.seq;
    return Promise.all([USNOW.mini(), typeof EVENTS !== 'undefined' ? EVENTS.load().catch(function () { return []; }) : []]).then(function (res) {
      if (my !== S.seq) return;
      var m = res[0], ev = (typeof EVENTS !== 'undefined' ? EVENTS.list() : res[1]) || [], T = USNOW._t, proj = m.V.proj;
      var hd = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + m.W + ' ' + m.H + '" preserveAspectRatio="xMidYMid meet">', fr = [];
      if (m.sfc) {
        m.sfc.fronts.forEach(function (f) { if (f.k === 'TROF') return; var pts = f.pts.map(function (p) { return proj(p[1], p[0]); }); fr.push(T.frontSvg(f.k, T.spline(pts, 8), 1.6)); });
        [['H', m.sfc.highs, '#60A5FA'], ['L', m.sfc.lows, '#F87171']].forEach(function (g) { (g[1] || []).forEach(function (c) { var p = proj(c.lo, c.la); if (p[0] < 26 || p[0] > m.W - 26 || p[1] < 30 || p[1] > m.H - 14) return;
          fr.push('<text x="' + p[0].toFixed(1) + '" y="' + (p[1] + 9).toFixed(1) + '" class="tv-hl" fill="' + g[2] + '">' + g[0] + '</text>'); }); });
      }
      st.innerHTML = '<div class="tv-us" style="aspect-ratio:' + m.W + ' / ' + m.H + ';width:min(100cqw, 100cqh * ' + (m.W / m.H).toFixed(4) + ')"><div class="tv-us-land">' + hd + '<path d="' + m.landD + '"></path></svg></div><div class="tv-us-radar"></div><div class="tv-us-fr">' + hd + fr.join('') + '</svg></div></div>';
      if (m.radar && m.radar.im && m.radar.im.src) { var im = new Image(); im.alt = ''; im.src = m.radar.im.src; q('.tv-us-radar', st).appendChild(im); }
      var top = ev.filter(function (e) { return e && e.name; }).slice(0, 5);
      r.innerHTML = '<h2 class="tv-rail-h">Happening now</h2>' + (top.length ? top.map(function (e) {
        return '<div class="tv-ev"><i style="background:' + esc(e.col || '#7CC0EE') + '"></i><b>' + esc(e.name) + '</b>' + (e.sub ? '<span>' + esc(e.sub) + '</span>' : '') + '</div>'; }).join('') :
        '<p class="tv-quiet">No warnings or major storms in the country right now.</p>') +
        stamp([m.radar && m.radar.t ? 'Radar ' + clock(+m.radar.t) : '', m.sfc && isFinite(m.sfc.valid) ? 'fronts from WPC, ' + clock(m.sfc.valid) : ''].filter(Boolean).join(', '));
    });
  }

  /* ════ alerts ════ */
  function isWarn(a) { return /Warning$/.test(a.event || '') && a.status !== 'Test'; }
  function readAlerts() {
    if (!currentLat || !currentLon) return Promise.resolve();
    var u = 'https://api.weather.gov/alerts/active?point=' + (+currentLat).toFixed(4) + ',' + (+currentLon).toFixed(4);
    return netFetch(u, { headers: { Accept: 'application/geo+json' } }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (j) {
      var was = S.alerts.filter(isWarn).map(function (a) { return a.id; }).join();
      S.alerts = (j.features || []).map(function (f) { var p = f.properties || {}; return { id: p.id, event: p.event, headline: p.headline, ends: Date.parse(p.ends || p.expires), sev: p.severity, area: p.areaDesc, desc: p.description, inst: p.instruction, status: p.status, geom: f.geometry }; })
        .filter(function (a) { return a.event && (!isFinite(a.ends) || a.ends > Date.now()); })
        .sort(function (a, b) { return (isWarn(b) - isWarn(a)) || ((b.sev === 'Extreme') - (a.sev === 'Extreme')); });
      S.alertsAt = Date.now(); crawl();
      var now = S.alerts.filter(isWarn).map(function (a) { return a.id; }).join();
      if (now && now !== was && S.cur !== ALERT && !CFG.seg) { S.warnShown = 0; go(1); }   // a new warning: on air at once
    }).catch(function (e) { console.warn('[TV] alerts: ' + e.message); });
  }
  function until(a) { return isFinite(a.ends) ? 'until ' + locDTF({ weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(a.ends)) : ''; }
  function crawl() {
    var el = q('#tvEl .tv-crawl'); if (!el) return;
    if (!S.alerts.length) { el.classList.add('hidden'); q('#tvEl').classList.remove('has-crawl'); return; }
    var hot = S.alerts.some(isWarn);
    el.classList.remove('hidden'); el.classList.toggle('hot', hot); q('#tvEl').classList.add('has-crawl');
    q('.tv-crawl-k', el).textContent = S.alerts.length === 1 ? 'Alert for ' + city() : S.alerts.length + ' alerts for ' + city();
    var items = S.alerts.map(function (a) { return '<span class="tv-ci"><b>' + esc(a.event) + '</b> ' + esc(until(a)) + '</span>'; }).join('');
    run(q('.tv-crawl-track', el), items, 90);
  }
  function segAlert(st, r) {
    var w = S.alerts.filter(isWarn)[0]; if (!w) return false;
    var title = function () { head(w.event, until(w) ? until(w).replace(/^until/, 'In effect until') : ''); warnRail(r, w); };
    title();
    var stormBased = typeof WARNG !== 'undefined' && WARNG.paint && /Tornado|Severe Thunderstorm|Flash Flood|Snow Squall|Extreme Wind/.test(w.event);
    var radar = function () { return Promise.resolve(segRadar(st, r)).then(title); };
    if (!stormBased) return radar();
    return WARNG.load(true).then(function (list) {   // the app's own warning graphic: the warning's polygon, its storm and the radar
      var g = (list || []).filter(function (x) { return x.id === w.id; })[0] || (list || []).filter(function (x) { return WARNG._inside(x, +currentLon, +currentLat); })[0];
      if (!g) return radar();
      st.innerHTML = '<figure class="tv-wg"><canvas width="' + WARNG.CW + '" height="' + WARNG.CH + '"></canvas></figure>';
      WARNG.paint(q('.tv-wg', st), g);
    });
  }
  function warnRail(r, w) {   // the warning's own words: its WHAT (or HAZARD), WHERE and WHEN bullets, and what to do
    var B = {}; String(w.desc || '').split(/(?:^|\n)\s*\*\s+/).forEach(function (part) { var m = part.match(/^([A-Z][A-Z ]+?)\.\.\.([\s\S]*)$/); if (m) B[m[1].trim()] = m[2].replace(/\s+/g, ' ').trim(); });
    var what = B.WHAT || B.HAZARD, where = B.WHERE, when = B.WHEN;
    r.innerHTML = (what ? fact('What', esc(clip(what, 150))).replace('class="tv-v"', 'class="tv-v tv-p"') : '') +
      fact('Where', esc(clip(where || w.area || '', 160))).replace('class="tv-v"', 'class="tv-v tv-p"') +
      (when ? fact('When', esc(clip(when, 120))).replace('class="tv-v"', 'class="tv-v tv-p"') : '') +
      (w.inst ? '<p class="tv-warn-do">' + esc(clip(String(w.inst).replace(/\s+/g, ' '), 220)) + '</p>' : '') + stamp('Issued by the National Weather Service');
  }

  /* ════ the ticker: the region's airports, then a few big cities ════ */
  var FAR = ['KJFK', 'KORD', 'KLAX', 'KDFW', 'KATL', 'KDEN', 'KSEA', 'KMIA', 'KBOS', 'KPHX'];
  function readTicker() {
    if (typeof USNOW === 'undefined' || !USNOW._t || !currentLat) return Promise.resolve();
    var T = USNOW._t, la = +currentLat, lo = +currentLon;
    var near = T.STN.filter(function (s) { return /^K/.test(s[0]) && haversine(la, lo, s[1], s[2]) < 200; }).slice(0, 12).map(function (s) { return s[0]; });
    var far = FAR.filter(function (id) { return near.indexOf(id) < 0; }).slice(0, 8);
    var ids = near.concat(far);
    return netFetch(px('https://aviationweather.gov/api/data/metar?ids=' + ids.join(',') + '&format=json'), { headers: { Accept: 'application/json' } }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (j) {
      var by = {}; (j || []).forEach(function (x) { var o = T.obsOf(x); if (o && (!by[o.id] || o.t > by[o.id].t)) by[o.id] = o; });
      S.tick = ids.map(function (id) { var o = by[id]; if (!o || Date.now() - o.t > 3 * 36e5) return null;
        return { id: id, city: cityName(o.name), tf: o.tf, sky: T.skyText(o), near: near.indexOf(id) >= 0 }; }).filter(Boolean);
      S.tickAt = Date.now(); ticker();
    }).catch(function (e) { console.warn('[TV] ticker: ' + e.message); });
  }
  function cityName(n) {   // "Milwaukee/Mitchell Intl, WI" -> "Milwaukee"
    var s = String(n || '').split(',')[0].split('/')[0].replace(/\b(Intl|International|Regional|Rgnl|Municipal|Muni|Airport|Arpt|Field|County|Co)\b\.?/gi, '').replace(/\s+/g, ' ').trim();
    return s.replace(/\b([A-Z])([A-Z]+)\b/g, function (m, a, b) { return a + b.toLowerCase(); }) || n;
  }
  function ticker() {
    var tr = q('#tvEl .tv-tick-track'); if (!tr || !S.tick.length) return;
    var html = S.tick.map(function (c, i) {
      var gap = i > 0 && !c.near && S.tick[i - 1].near ? '<span class="tv-tg">Around the country</span>' : '';
      return gap + '<span class="tv-ti"><b>' + esc(c.city) + '</b><span class="tv-tt" style="color:' + tcol(c.tf) + '">' + Math.round(c.tf) + '°</span>' + (c.sky ? '<i>' + esc(c.sky) + '</i>' : '') + '</span>';
    }).join('');
    run(tr, html, 70);
  }
  function run(track, html, pxPerSec) {   // a seamless crawl: the content twice, moved left by one copy's width
    if (track._html === html) return; track._html = html;
    track.innerHTML = '<div class="tv-run">' + html + '</div><div class="tv-run" aria-hidden="true">' + html + '</div>';
    requestAnimationFrame(function () { var w = track.firstChild.offsetWidth; track.style.setProperty('--run', -w + 'px'); track.style.animationDuration = Math.max(20, w / pxPerSec).toFixed(1) + 's'; track.classList.remove('go'); void track.offsetWidth; track.classList.add('go'); });
  }

  /* ════ staying current ════ */
  function refreshPlace() {   // the Refresh button's soft reload: observations, forecast, discussion, keeping the place
    if (!_lastLoc) return; S.loadedAt = Date.now();
    try { $('locationInput').value = _lastLoc; doFetch({ soft: true, section: 'forecast' }); } catch (e) { /* the next try is in 10 minutes */ }
  }
  function maybeReload() {   // between segments, at the top of the rundown, never under a borrowed map
    if (Date.now() - S.loadedAt > 10 * MIN) refreshPlace();
    if (Date.now() - S.tickAt > 10 * MIN) readTicker();
    var h = new Date().getHours();
    if (Date.now() - S.started > 6 * 36e5 && h === 3) location.reload();   // a quiet reload once a night keeps a browser left on for days healthy
  }
  function checkVersion() {
    fetch('/api/health', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (j && j.version && typeof APP_VERSION !== 'undefined' && j.version !== APP_VERSION) location.reload();   // a new release: load it
    }).catch(function () { /* offline or not on the live site */ });
  }
  function awake() {
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    navigator.wakeLock.request('screen').then(function (l) { S.lock = l; }).catch(function () { /* the device said no: Auto-Lock decides */ });
  }
  function waitFor(test, ms) {
    var t0 = Date.now();
    return new Promise(function (res, rej) { (function poll() { var ok; try { ok = test(); } catch (e) { ok = false; }
      if (ok) res(ok); else if (Date.now() - t0 > ms) rej(new Error('timed out')); else setTimeout(poll, 250); })(); });
  }


  /* ════ music (v3.143.0) ════
     Original smooth jazz made for Terminal TV (track 1 generated in Higgsfield with ElevenLabs Music; track 2, "Warm Rhodes Ballad",
     made by the owner in Suno; December 2026), so it is fine to stream. Shuffled, with a crossfade between tracks. Browsers will not play sound until the page has been touched, so TV
     asks for one tap ("Tap for music") when it has to. On or off is remembered on the device; &music=0 starts it off. It fades
     out while a warning is on air and comes back after. */
  var MUSIC = (function () {
    var TRACKS = ['/music/tv-jazz-1.mp3', '/music/tv-jazz-2.mp3'];   // more go here as they are made: music/tv-jazz-3.mp3 and so on
    var FADE = 4, M = { on: P.get('music') === '0' ? false : lsGet('tv_music', '1') === '1', vol: Math.max(0.05, Math.min(1, +lsGet('tv_vol', '0.55') || 0.55)), ducked: false,
      els: [], cur: 0, order: [], at: 0, started: false, fadeT: null, level: 0 };
    function el(i) {
      if (!M.els[i]) { var a = new Audio(); a.preload = 'auto'; a.volume = 0; a.addEventListener('timeupdate', function () { if (M.els[M.cur] === a && a.duration && a.duration - a.currentTime < FADE && !a._handed) { a._handed = true; next(); } });
        a.addEventListener('ended', function () { if (M.els[M.cur] === a && !a._handed) next(); }); a.addEventListener('error', function () { if (M.els[M.cur] === a) setTimeout(next, 3000); }); M.els[i] = a; }
      return M.els[i];
    }
    function shuffle() { var o = TRACKS.slice(); for (var i = o.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = o[i]; o[i] = o[j]; o[j] = t; } return o; }
    function pick() { if (!M.order.length) M.order = shuffle(); return M.order.shift(); }
    function target() { return M.on && !M.ducked ? M.vol : 0; }
    function ramp(a, to, secs, then) {   // a volume ramp on one track (Safari on iPad ignores volume, so there the track simply plays at the device's level)
      var from = a.volume, t0 = Date.now(), ms = secs * 1000; clearInterval(a._ramp);
      a._ramp = setInterval(function () { var k = Math.min(1, (Date.now() - t0) / ms); try { a.volume = Math.max(0, Math.min(1, from + (to - from) * k)); } catch (e) { /* read-only volume */ }
        if (k >= 1) { clearInterval(a._ramp); if (then) then(); } }, 100);
    }
    function play(a, src) {
      a._handed = false; if (src) a.src = src;
      var p = a.play();
      if (p && p.then) p.then(function () { ask(false); M.started = true; }, function (e) { if (e && e.name === 'NotAllowedError') ask(true); });   // no sound until the page is touched
      ramp(a, target(), FADE);
    }
    function next() {
      var old = M.els[M.cur]; M.cur = 1 - M.cur; var a = el(M.cur);
      if (old) ramp(old, 0, FADE, function () { old.pause(); });
      if (M.on && !M.ducked) play(a, pick()); else { a.src = pick(); a._handed = false; }
    }
    function ask(v) { var b = q('#tvEl .tv-tap'); if (b) b.classList.toggle('hidden', !v || !M.on); }
    function label() { var b = q('#tvEl [data-tv="music"]'); if (b) b.textContent = M.on ? 'Music off' : 'Music on'; }
    function start(user) {   // user: a tap, which lets the browser play sound
      label(); if (!M.on && !user) return;
      if (user && !M.on) { M.on = true; lsSet('tv_music', '1'); label(); }
      var a = el(M.cur); if (!a.src) a.src = pick();
      if (!M.ducked) play(a); else ask(false);
      if (!user && !M._armed) { M._armed = true; document.addEventListener('pointerdown', function once() { document.removeEventListener('pointerdown', once, true); if (M.on && !M.started) start(true); }, true); }
    }
    function toggle() {
      M.on = !M.on; lsSet('tv_music', M.on ? '1' : '0'); label();
      var a = el(M.cur);
      if (M.on) start(true); else { ask(false); ramp(a, 0, 1.2, function () { a.pause(); }); }
    }
    function duck(v) {
      if (v === M.ducked) return; M.ducked = v; var a = M.els[M.cur]; if (!a || !M.on) return;
      if (v) ramp(a, 0, 1.5, function () { if (M.ducked) a.pause(); }); else play(a);
    }
    function vol(d) { M.vol = Math.max(0.05, Math.min(1, M.vol + d)); lsSet('tv_vol', M.vol.toFixed(2)); var a = M.els[M.cur]; if (a && M.on && !M.ducked) ramp(a, M.vol, 0.3); }
    return { start: start, toggle: toggle, duck: duck, vol: vol, _M: M, _tracks: TRACKS, _next: next };
  })();

  /* ════ start ════ */
  function start() {
    if (S.on) return; S.on = true;
    document.documentElement.classList.add('tvmode'); document.documentElement.classList.remove('landing');
    if (!document.querySelector('link[data-tvfont]')) { var f = document.createElement('link'); f.rel = 'stylesheet'; f.setAttribute('data-tvfont', '1');
      f.href = 'https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@400;500;600;700&display=swap'; document.head.appendChild(f); }
    build(); tickClock(); setInterval(tickClock, 1000); MUSIC.start(false);
    var loc = CFG.loc || lsGet('nws_last', '') || (typeof getFavorites === 'function' && getFavorites()[0]) || '';
    if (!loc) { pickPlace(); return; }
    CFG.loc = loc; q('#tvEl .tv-msg').textContent = 'Loading ' + loc + '…';
    $('locationInput').value = loc; doFetch({ section: 'forecast' });
    S.loadedAt = Date.now();
    waitFor(function () { return typeof currentLat !== 'undefined' && currentLat && typeof _lastLoc !== 'undefined' && _lastLoc && periods().length && typeof _nowObs !== 'undefined' && _nowObs; }, 45000)
      .catch(function () { /* go with what has loaded */ })
      .then(function () {
        if (!currentLat) { q('#tvEl .tv-msg').textContent = 'The weather for ' + loc + ' did not load. Check the place name, or leave TV and search for it.'; return; }
        try { history.replaceState(null, '', location.pathname + location.search + '#tv&loc=' + encodeURIComponent(_lastLoc) + (CFG.seg ? '&seg=' + CFG.seg : '') + (CFG.broadcast ? '&broadcast=1' : '') + (CFG.fast ? '&fast=1' : '')); } catch (e) { /* the address keeps its form */ }
        readTicker(); readAlerts();
        setInterval(readAlerts, MIN); setInterval(checkVersion, 10 * MIN);
        if (CFG.seg) setInterval(function () { if (!S.paused) go(0); }, 5 * MIN);   // one segment only: drawn afresh every 5 minutes
        awake(); document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') { awake(); readAlerts(); } });
        go(1);
      });
  }
  function pickPlace() {
    stage().innerHTML = '<form class="tv-pick"><label for="tvPlace">Which place should Terminal TV show?</label><input id="tvPlace" type="text" placeholder="City and state, or ZIP" autocomplete="off"><button type="submit">Start</button></form>';
    q('.tv-pick').addEventListener('submit', function (e) { e.preventDefault(); var v = $('tvPlace').value.trim(); if (v) { location.hash = '#tv&loc=' + encodeURIComponent(v) + (CFG.broadcast ? '&broadcast=1' : ''); location.reload(); } });
  }

  return { start: start, on: function () { return S.on; }, go: go, _S: S, _CFG: CFG, _rundown: rundown, _cityName: cityName, _crawl: crawl, _music: MUSIC };
})();
TVM.start();
