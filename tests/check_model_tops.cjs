'use strict';
/* v3.214.0: every model tab opens with the same two panels, the hours ahead (a band of numbers, then words) and a surface snapshot. Made-up runs, no network.
   One storm is given to every model in the way that model sends its rain: a rate, an amount per step, a total since the run began in mm or in m, the RAP's
   hourly amounts with a run total every third hour, the GEFS's 3- and 6-hour amounts. Each tab has to add it up to the same figure. On the live site before
   this, the AIFS tab had shown 3,078 inches for a 3-inch storm (mm read as metres), the blend 0.41 for 2.5 (amounts read as a running total), the RAP's
   chart the whole storm again every third hour, and FourCastNet, which does not forecast rain, "Dry". */
const { launch, openBare } = require('./lib.cjs');
const base = process.argv[2]; if (!base) { console.error('usage: node check_model_tops.cjs <address of the build>'); process.exit(2); }
let bad = 0; const say = (ok, name, more) => { console.log('  ' + (ok ? 'ok    ' : 'FAIL  ') + name + (more ? ': ' + more : '')); if (!ok) bad++; };

(async () => {
  const browser = await launch(false), { page, errors } = await openBare(browser, base, 1100);
  try {
    if (process.env.NWST_AT) await page.clock.setFixedTime(new Date(process.env.NWST_AT));   // another time of day: NWST_AT=2027-07-04T02:40:00Z
    await page.evaluate(async () => {
      const h = document.getElementById('testHost'); if (h) h.remove();
      window.loadVendor = async () => {}; window.makeGsLineChart = window.makeGsBarChart = () => {};   // the chart library is not on this machine's network; the charts have their own check
      currentLat = 43.1117; currentLon = -88.4993; locTimezone = 'America/Chicago'; window.gsAvailable = () => true;
      const H = 36e5, now = Date.now(), T0 = Math.round(now / H) * H, K = f => (f - 32) * 5 / 9 + 273.15, S = window.TT = { H, T0, asked: [], fail: false };
      S.r0 = T0 + 7 * H; S.r1 = T0 + 14 * H;                                   // 0.1 in an hour for seven hours: 0.70 in
      const mm = (a, b) => 2.54 * Math.max(0, Math.min(b, S.r1) - Math.max(a, S.r0)) / H, temp = t => K(t <= T0 + 4 * H ? 44 : t <= T0 + 14 * H ? 44 - (t - T0 - 4 * H) / H * 1.8 : 26 + (t - T0 - 14 * H) / H * 1.2);
      const spec = { hrrrsubh: [0.25, 1], hrrr: [1, 1], rrfs2dfld: [1, 3], rap: [1, 1], gfs: [1, 6], ifsoper: [3, 6], aifsoper: [6, 6], aigfssfc: [6, 6], aiwpfourcastnet: [6, 6], nbm: [1, 1], gefsatmos: [3, 6], rtmaru: [0.25, 0.25] };   // [hours between steps, between runs]
      const value = (m, v, t, run, step) => {
        const a = v.alias, L = Math.round((t - run) / H * 4) / 4;
        if (a === 'temp') return temp(t); if (a === 'dewpt') return K(24); if (a === 'uwind') return 3; if (a === 'vwind') return 0; if (a === 'wind_speed') return 3; if (a === 'wind_dir') return 270;
        if (a === 'gust') return t >= T0 + 4 * H && t <= T0 + 9 * H ? 14 : 5; if (a === 'precip_rate') return mm(t, t + step * H) / step / 3600;
        if (a === 'precip') { if (m === 'ifsoper') return mm(run, t) / 1000; if (m === 'rap') return L % 3 ? mm(t - H, t) : mm(run, t); if (m === 'nbm' || m === 'rrfs2dfld') return mm(t - H, t); if (m === 'gefsatmos') return mm(t - (L % 6 ? 3 : 6) * H, t); return mm(run, t); }
        if (a === 'mslp') return 102400; if (a === 'pressure' || a === 'sp') return 99100; if (a === 'vis') return 16093; if (a === 'ceiling') return m === 'gfs' || m === 'gefsatmos' ? 19999.9 : m === 'nbm' ? 88886 : m === 'rtmaru' ? 16000 : null;
        if (a === 'cloud') return m === 'ifsoper' ? 0.5 : m === 'aifsoper' ? (t < T0 + 9 * H ? 1 : 60) : 40; if (a === 'refc') return -20; if (a === 'tops') return m === 'nbm' ? 88888 : -5000; if (a === 'pwat' || a === 'tcw') return 6;
        if (a === 'asnow' || a === 'tstm_prob' || a === 'snod' || a === 'csnow' || a === 'weasd') return 0; return 12;
      };
      window.gsPost = async (m, body, ep) => {
        const [step, every] = spec[m], run = Math.floor((T0 - (every >= 3 ? 4 : 1) * H) / (every * H)) * every * H; S.asked.push({ m, ep: ep || '', body });
        if (ep === 'forecasts' && S.fail) throw new Error('503: made-up');
        let a, b; if (ep === 'forecasts') { const f = Date.parse(body.forecastedFrom); if (f !== run) return []; a = f + parseFloat(body.minLeadTime) * H; b = f + parseFloat(body.maxLeadTime) * H; } else if (body.timesList) { a = b = Date.parse(body.timesList[0]); } else { a = Date.parse(body.fromTime); b = Date.parse(body.untilTime); }
        const out = []; for (const id of body.members || [0]) for (let t = Math.ceil(a / (step * H)) * step * H; t <= b; t += step * H) { const r = { forecasted_at: new Date(m === 'rtmaru' ? t : run).toISOString(), forecasted_time: new Date(t).toISOString(), member: String(id), name: 'loc' }; body.variables.forEach(v => { r[v.alias] = value(m, v, t, run, step); }); if (body.expressions) { r.wind_speed = 3; r.wind_dir = 270; } out.push(r); }
        return out;
      };
      switchSection('models');
      for (let e = document.getElementById('gs-panel-gfs').parentElement; e && e !== document.documentElement; e = e.parentElement) { if (getComputedStyle(e).display === 'none') e.style.setProperty('display', 'block', 'important'); e.classList.remove('hidden'); }   // no place was searched for, so the app still has its start page up
    });
    const TAB = { hrrr15: 'fetchGsHrrr15', rrfs: 'fetchGsRrfs', rap: 'fetchGsRap', gfs: 'fetchGsGfs', ecmwf: 'fetchGsEcmwf', aifs: 'fetchGsAifs', graphcast: 'fetchGsGraphcast', fourcast: 'fetchGsFourcast', nbm: 'fetchGsNbm', ensemble: 'fetchGsEnsemble', ecens: '', rtma: 'fetchGsRtma' };
    const read = (tab, fn, fail) => page.evaluate(async ([tab, fn, fail]) => {
      TT.fail = !!fail; TT.asked = []; gsDataCache[tab] = null; gsHrrr15Hours = 24; const go = window.triggerModelsTabLoad; window.triggerModelsTabLoad = () => {}; const ens = MODX.ensemble; MODX.ensemble = () => {}; switchModelsTab(tab); window.triggerModelsTabLoad = go; MODX.ensemble = ens;
      if (tab === 'ecens') {
        const n = 40, H = TT.H, t = Array.from({ length: n }, (x, i) => TT.T0 + i * H), keep = window.netFetch, c = { t, runs: Array.from({ length: 51 }, (x, k) => ({ T: t.map((v, i) => 40 + (k % 5) - i / 2), P: t.map(v => v > TT.r0 && v <= TT.r1 ? 0.1 : 0) })) };
        window.netFetch = async () => { if (fail) throw new Error('made-up'); return { ok: true, json: async () => ({ hourly: { time: t.map(v => v / 1000), dew_point_2m: t.map(() => -5), wind_speed_10m: t.map(() => 3), wind_direction_10m: t.map(() => 270), wind_gusts_10m: t.map(() => 7), pressure_msl: t.map(() => 1024), surface_pressure: t.map(() => 991), cloud_cover: t.map(() => 40), cape: t.map(() => 0), total_column_integrated_water_vapour: t.map(() => 6) } }) }; };
        document.getElementById('ecensContent').classList.remove('hidden'); try { await GSTOP.ecens(c, TT.T0 - 6 * H); } finally { window.netFetch = keep; }
      } else await window[fn](currentLat, currentLon);
      await new Promise(r => setTimeout(r, 350));
      const P = document.getElementById('gs-panel-' + tab), C = P.querySelector('[id$=Content]'), M = GSTOP._M[tab], txt = e => e ? e.innerText.replace(/\s*\n+\s*/g, ' | ') : '', K = document.getElementById(M.box + 'Kpis'), N = document.getElementById(M.words || M.box + 'Near'), S = document.getElementById(M.box + 'Snapshot');
      const kids = Array.from(C.children); return { shown: !C.classList.contains('hidden'), err: (P.querySelector('[id$=Loading]:not(.hidden)') || { textContent: '' }).textContent, order: [K ? kids.indexOf(K.parentNode) : -1, kids.indexOf(S)], band: txt(K), words: txt(N), head: N ? (N.querySelector('.gs-h') || { textContent: '' }).textContent : '', snap: txt(S), tiles: S.querySelectorAll('.gs-metric').length,
        daily: txt(P.querySelector('[id$=DailySummary]')), asked: TT.asked.map(a => ({ m: a.m, ep: a.ep, n: a.body.variables.length, run: a.body.forecastedFrom || '', one: a.body.forecastedFrom === a.body.forecastedUntil })), chart: tab === 'rap' ? gsDataCache.rap.map(r => +r.precip) : null, wide: document.documentElement.scrollWidth - innerWidth,
        cut: Array.from(P.querySelectorAll('.gs-band .stat, .gs-grid .gs-metric')).filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.innerText.replace(/\n/g, ' ')) };
    }, [tab, fn, fail]);

    for (const tab of Object.keys(TAB)) {
      const o = await read(tab, TAB[tab]), no = [];
      if (!o.shown && tab !== 'ecens') no.push('did not draw: ' + o.err);
      if (tab === 'rtma') { if (!/^RTMA surface snapshot/.test(o.snap) || !/Gusts/.test(o.snap)) no.push('snapshot "' + o.snap.slice(0, 80) + '"'); }
      else {
        if (o.order[0] !== 0 || o.order[1] !== 1) no.push('the opening and the snapshot are children ' + o.order.join(' and '));
        if (!(tab === 'rap' ? /^Next 18 hours$/ : /^Next 24 hours/).test(o.head)) no.push('headed "' + o.head + '"');
        const total = +(/Precipitation \| ([\d.]+)/.exec(o.band) || [])[1];
        if (tab === 'fourcast') { if (/Precipitation|Peak gust/.test(o.band) || !/FourCastNet does not forecast it/.test(o.words) || /Dry/.test(o.daily)) no.push('rain it does not forecast: ' + o.band + ' / ' + o.daily.slice(0, 120)); }
        else if (Math.abs(total - 0.7) > 0.015) no.push('0.70 in of rain came to ' + total);
        if (/Dry through/.test(o.words)) no.push('called dry'); if (tab !== 'fourcast' && !/(Developing around|Falls between)/.test(o.words)) no.push('words: ' + o.words.slice(0, 200));
        if (tab !== 'ecens' && (!/High \| 44°/.test(o.band) || !/, then back up to \d+°/.test(o.words))) no.push('temperature: ' + o.band.slice(0, 60) + ' / ' + o.words.slice(0, 200));
        if (['aifs', 'graphcast', 'fourcast'].includes(tab) ? !/Peak wind \| 7/.test(o.band) : tab === 'ecens' ? !/Peak gust \| 16/.test(o.band) : !/Peak gust \| 31/.test(o.band)) no.push('gust: ' + o.band);
      }
      if (!/surface snapshot/.test(o.snap) || o.tiles < 3) no.push('snapshot of ' + o.tiles + ' figures');
      if (/--|\u2026|NaN|undefined|Infinity|-0\b|88,?88|-5000/.test(o.band + o.words + o.snap)) no.push('a gap or a filler shown: ' + (/.{0,30}(--|\u2026|NaN|undefined|Infinity|88,?88|-5000).{0,10}/.exec(o.band + o.words + o.snap) || ['-0'])[0]);
      if (o.asked.some(a => a.ep === 'forecasts' && !a.one)) no.push('the added fields were not held to one run');
      if (o.wide > 0 || o.cut.length) no.push('too wide: ' + o.wide + ' px, ' + o.cut.slice(0, 2).join('; '));
      if (tab === 'hrrr15' || tab === 'rrfs') { if (o.tiles < 21 || /Not in/.test(o.snap)) no.push(o.tiles + ' figures; the HRRR and the RRFS have them all'); if (!/Ceiling \| None/.test(o.snap) || !/Reflectivity \| None/.test(o.snap)) no.push('a clear sky: ' + o.snap.slice(200, 420)); }
      if (tab === 'rap' && (Math.max(...o.chart) > 2.6 || Math.abs(o.chart.reduce((s, v) => s + v, 0) - 17.78) > (o.chart.length < 17 ? 20 : 0.1))) no.push('the RAP\'s hours: ' + o.chart.map(v => v.toFixed(1)).join(' '));
      if (['nbm', 'aifs', 'gfs', 'ecmwf'].includes(tab)) { const d = (o.daily.match(/Precip \|? ?([\d.]+)"/g) || []).reduce((s, x) => s + +/([\d.]+)"/.exec(x)[1], 0); if (Math.abs(d - 0.7) > 0.03) no.push('the days below add up to ' + d.toFixed(2)); }
      if (tab === 'aifs' && !/Cloud cover \| 1%/.test(o.snap)) no.push('1% of cloud: ' + o.snap.slice(0, 400));
      if (tab === 'ecmwf' && !/Cloud cover \| 50%/.test(o.snap)) no.push('half cloud: ' + o.snap.slice(0, 400));
      if ((tab === 'ensemble' || tab === 'ecens') && !/Across the runs/.test(o.words)) no.push('no word on how far apart the runs are');
      say(!no.length, tab, no.length ? no.join(' | ').slice(0, 700) : o.tiles + ' figures' + (o.head ? ', "' + o.head + '"' : ''));
    }
    for (const tab of ['gfs', 'ecmwf', 'ensemble', 'ecens']) {   // the added fields refused: what the tab has is still shown, and it says so
      const o = await read(tab, TAB[tab], true); say(/did not load/.test(o.snap) && /Temp \| \d+°F/.test(o.snap) && /High \| \d+°/.test(o.band) && !/\u2026/.test(o.snap + o.band), tab + ' with its added fields refused', o.snap.slice(0, 60).replace(/ \|.*/, ''));
    }
    await page.setViewportSize({ width: 390, height: 844 });
    for (const tab of ['rrfs', 'graphcast', 'ensemble']) { const o = await read(tab, TAB[tab]); say(o.wide <= 0 && !o.cut.length, tab + ' on a phone', o.wide + ' px over, ' + o.cut.length + ' cut'); }
    say(!errors.length, 'no script errors', errors.slice(0, 2).join('; '));
  } catch (e) { say(false, 'the check ran', String(e && e.stack || e).slice(0, 500)); }
  await browser.close(); console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
})();
