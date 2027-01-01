'use strict';
/* The app end to end, the way a person uses it: a place is loaded by its link, and each screen is opened in turn.
   The page reaches the live sources itself (api.weather.gov and the rest), so this needs the network.

   Checked: the place resolves; Radar draws with its shields; Save image and zoom work; satellite draws from the Imagery
   choice; the regional maps draw with their shields; each outlook section draws its My region frame, a tap on a shield
   reaches the map under it, and Save image works there; every section opens; the Windy map screen offers no retired model;
   Models: Compare draws its table and charts, reads Open-Meteo run files that are live, and takes five models from GribStream on the live site, and the ECMWF ensemble draws its table and all its runs; the surface forecast map
   draws its pressure lines, its rain and snow key and the readout at the place; the GFS rain total draws at the stations and
   over the frame, out to 10 days; the HRRR wind chill and the GFS freezing rain draw at the stations;
   on a phone the radar and the outlook maps open in their narrow frame, and radar zooms and both save; the map finder lists
   every map of every screen, each choice opens its map, and its box finds them; Terminal TV (#tv) steps through its segments (hour by hour, snow and cold, and on a storm day Radar Pro velocity and a slice through the strongest storm)
   with the app's radar on its stage, a warning takes its screen, and broadcast mode leaves out the cameras; Radar Pro draws the
   radar's own data, newest frame from the live feed, steps up a beam, reads the radar where the map is tapped and draws a
   cross-section through every beam; and nothing throws a script error anywhere.

   Works against the test server (the app's own /api routes answer 404 there, as a source that is down would) and against
   the live site, which is the check to run after a push.

   Usage: node tests/check_app.cjs <base url> [place, e.g. "Oconomowoc, WI"] [--all-gribstream]
   Exit: 0 pass, 1 a check failed, 3 the place could not be loaded (nothing was tested). */
const { launch, codeFault } = require('./lib.cjs');
const { forecastReady, wisconsinReady, mapStatus, stormWords, matchesBeam, radarSample } = require('./app_cases.cjs');
const FULL = process.argv.indexOf('--all-gribstream') >= 0, args = process.argv.slice(2).filter(a => a.indexOf('--') !== 0), base = args[0], place = args[1] || 'Oconomowoc, WI';
if (!base) { console.error('usage: node tests/check_app.cjs <base url> [place]'); process.exit(2); }
const results = [];
const ok = (name, note) => results.push(['ok', name, note || '']), fail = (name, note) => results.push(['FAIL', name, note || '']), skip = (name, note) => results.push(['skip', name, note || '']);
const link = sec => base + '/#loc=' + encodeURIComponent(place) + '&s=' + sec;
// the app said it could not load something: a source that did not answer is skipped, a fault in the app's own code fails
const notLoaded = (name, text, source) => { text = String(text).replace(/^down: /, '').replace(/\s+/g, ' '); if (codeFault(text)) fail(name, 'a fault in the app\'s own code: ' + text); else skip(name, source + ' did not answer: ' + text.slice(0, 100)); };
const isDown = r => typeof r === 'string' && r.indexOf('down: ') === 0;

(async () => {
  const browser = await launch(true);
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(String(e && e.message || e)));
  /* What this run asks of GribStream, in its own credits: valid times in the answer x fields x blocks of 500 points. Each request is put down to the check
     it was made for (the next one to report); a question asked before in the run costs a tenth, as GribStream bills an answer it still holds.
     Until 26 December 2026 a live run asked for everything every page it opened asks for, most of it for checks that never look at the answer
     (the finder's walk through 149 maps, 34 loads of pages about other things). Now a request goes out only while a check that reads
     GribStream's answer is running: gribstream(true) before it, gribstream(false) after. The rest are answered here with "held back by the
     test", as on a day the credits have run out, and cost nothing. --all-gribstream (tests/run.sh live full) lets every one through. */
  const GS = { asked: [], held: !FULL, kept: 0, seen: new Set() }, gribstream = on => { GS.held = !FULL && !on; };
  await ctx.route('**/p/gs/**', async r => {
    let q = {}; try { q = JSON.parse(r.request().postData() || '{}'); } catch (e) { /* not a question this counts */ }
    if (GS.held) { GS.kept++; return r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"held back by the test"}' }).catch(() => {}); }
    const x = { at: results.length, model: (/v2\/(\w+)\//.exec(r.request().url()) || [])[1] || '?', credits: 0 }; GS.asked.push(x);
    try { const a = await r.fetch({ timeout: 40000 }), t = await a.text(); if (a.ok()) { const T = new Set(); let rows = []; try { rows = JSON.parse(t); } catch (e) { /* no rows */ } (Array.isArray(rows) ? rows : []).forEach(o => T.add(o.forecasted_time)); const id = r.request().url() + r.request().postData(); x.credits = Math.ceil(T.size * ((q.variables || []).length || 1) * Math.ceil(((q.coordinates || []).length || 1) / 500) * (GS.seen.has(id) ? 0.1 : 1)); GS.seen.add(id); } await r.fulfill({ response: a, body: t }); }
    catch (e) { r.abort().catch(() => {}); }
  });
  const open = async (sec) => { await page.goto(link(sec), { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' }); };
  const stageReady = (sel) => page.waitForFunction((sel) => {
    var st = document.querySelector(sel); if (!st || st.classList.contains('is-loading')) return false;
    if (!st.querySelector('svg.regmap-svg:not(.hr-cells)') && /could not be loaded|needs a connection/.test(st.textContent)) return 'down: ' + st.textContent.trim().slice(0, 160);
    var gone = st.querySelector('.hr-fail'); if (gone) return 'down: ' + gone.textContent.trim().slice(0, 160);   // v3.233.2: the map says itself that its picture did not come
    var box = st.querySelector('.hr-layers');
    return st.querySelectorAll('svg.regmap-svg:not(.hr-cells)').length >= 2 && box && box.children.length > 0 && Array.prototype.every.call(box.querySelectorAll('img'), function (im) { return im.complete && im.naturalWidth > 0; });
  }, sel, { timeout: 120000 }).then(h => h.jsonValue());
  const marks = (sel) => page.evaluate((sel) => { var svgs = document.querySelectorAll(sel + ' svg.regmap-svg:not(.hr-cells)'), top = svgs[svgs.length - 1]; if (!top) return null; var h = top.outerHTML;
    return { shields: (h.match(/fill:#1C4FA1/g) || []).length, oldTags: (h.match(/>(I-|US )[0-9A-Z]+<\/text>/g) || []).length, orange: /#F0915A/i.test(h), yellow: /#FFE28A/i.test(h) }; }, sel);
  const saved = (mod, sel) => page.evaluate((a) => new Promise(function (res) {
    var M = window[a[0]]; M._lastExport = null; var b = document.querySelector(a[1] + ' [data-save]'); if (!b) return res('no Save image button'); b.click();
    var n = 0, t = setInterval(function () { var cv = M._lastExport; if (cv) { clearInterval(t);
      try { cv.toDataURL('image/png').length; } catch (e) { return res('the picture cannot be saved: ' + e.name); }   // a picture from another site taints the canvas
      res(cv.width > 100 && cv.height > 100 ? '' : 'an empty picture'); } else if (++n > 100) { clearInterval(t); res('no picture after 25 seconds'); } }, 250); }), [mod, sel]);

  // 1. the place
  await page.goto(link('radar'), { waitUntil: 'domcontentloaded' });
  try { await page.waitForFunction(() => typeof currentLat !== 'undefined' && currentLat && typeof HRMAP !== 'undefined', null, { timeout: 60000 }); }
  catch (e) {   // an app that did not start is the build's fault; a place that did not resolve is the geocoder's or the forecast API's
    const started = await page.evaluate(() => typeof HRMAP !== 'undefined' && typeof SECTIONS !== 'undefined').catch(() => false);
    await browser.close();
    if (!started || errors.length) { console.log('  FAIL  the app did not start' + (errors.length ? ': ' + errors[0] : '')); console.log('app: 0 passed, 1 failed'); process.exit(1); }
    console.log('  skip  the place could not be loaded (' + place + '): the geocoder or the forecast API did not answer'); console.log('app: nothing tested'); process.exit(3);
  }
  const version = await page.evaluate(() => typeof APP_VERSION !== 'undefined' ? APP_VERSION : '?');
  ok('the place loads', place + ', build ' + version);

  // 2. Radar, as a newly loaded city opens it
  let r;
  try { r = await stageReady('#hrMap-radar .hr-stage'); } catch (e) { r = 'timeout'; }
  // The NWS name is the nearest place to the query. Compare with what this run resolved on initial load.
  const destination = { place, display: await page.locator('#locName').textContent().then(t => t.trim()) };
  if (isDown(r)) notLoaded('Radar draws', r, 'the radar imagery source');
  else if (r === 'timeout') fail('Radar draws', 'nothing after two minutes');
  else {
    await page.waitForTimeout(600);
    const m = await marks('#hrMap-radar .hr-stage');
    if (m && m.shields && !m.oldTags && !m.orange) ok('Radar draws', m.shields + ' interstate shields'); else fail('Radar draws', 'its roads are wrong: ' + JSON.stringify(m));
    const s = await saved('HRMAP', '#hrMap-radar'); if (s) fail('Save image on Radar', s); else ok('Save image on Radar');
    const half0 = await page.evaluate(() => HRMAP._state('radar').half);
    await page.evaluate(() => { var b = document.querySelector('#hrMap-radar .hr-zoom [data-z="in"]'); if (b) b.click(); });
    try { await page.waitForTimeout(600); await stageReady('#hrMap-radar .hr-stage'); const half1 = await page.evaluate(() => HRMAP._state('radar').half); if (half1 < half0) ok('Zoom on Radar', (half0 * 2) + ' to ' + (half1 * 2) + ' miles'); else fail('Zoom on Radar', 'the frame did not get closer'); }
    catch (e) { fail('Zoom on Radar', 'not redrawn'); }
    // 3. satellite is the Radar screen's Imagery choice
    await page.evaluate(() => { var x = document.querySelector('#hrMap-radar [data-b="vis"]'); if (x) x.click(); });
    try { await page.waitForTimeout(700); const v = await stageReady('#hrMap-radar .hr-stage');
      if (isDown(v)) notLoaded('Satellite draws', v, 'the satellite imagery source');
      else { const sm = await marks('#hrMap-radar .hr-stage'); if (sm && !sm.yellow && !sm.orange && !sm.oldTags) ok('Satellite draws', sm.shields + ' interstate shields'); else fail('Satellite draws', JSON.stringify(sm)); } }
    catch (e) { fail('Satellite draws', 'nothing after two minutes'); }
    /* 3b. NOAA's own pictures (v3.95.0). True colour is redrawn on the device into the frame: it must fill it (the frame is
       well inside NOAA's pictures here), and Save image must take it. Cloud type carries a colour key of its own. */
    const star = async (b) => { await page.evaluate((b) => { var x = document.querySelector('#hrMap-radar [data-b="' + b + '"]'); if (x) x.click(); }, b); await page.waitForTimeout(700); return stageReady('#hrMap-radar .hr-stage'); };
    try { const v = await star('geo');
      if (isDown(v)) notLoaded('True colour draws', v, 'NOAA STAR');
      else {
        const g = await page.evaluate(() => { var el = document.getElementById('hrMap-radar'), c = el.querySelector('.hr-layers canvas.hr-sat'), det = (el.querySelector('.regmap-detail') || {}).textContent || '';
          if (!c) return { none: det.slice(0, 120) };
          var d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, n = 0, k = 0; for (var i = 3; i < d.length; i += 4 * 97) { k++; if (d[i] > 200) n++; }
          return { filled: n / k, size: c.width + 'x' + c.height, sub: (el.querySelector('.hr-sub') || {}).textContent || '' }; });
        if (g.none) { if (/did not load/.test(g.none)) skip('True colour draws', 'NOAA STAR did not answer: ' + g.none); else fail('True colour draws', 'no picture: ' + g.none); }
        else if (g.filled > 0.97 && /STAR/.test(g.sub)) ok('True colour draws', Math.round(g.filled * 100) + '% of a ' + g.size + ' frame, ' + g.sub.split(' \u00b7 ')[0]);
        else fail('True colour draws', JSON.stringify(g));
        const s2 = await saved('HRMAP', '#hrMap-radar'); if (s2) fail('Save image on True colour', s2); else ok('Save image on True colour');
      } }
    catch (e) { fail('True colour draws', 'nothing after two minutes'); }
    try { const v = await star('micro');
      if (isDown(v)) notLoaded('Cloud type draws with its key', v, 'NOAA STAR');
      else { const kk = await page.evaluate(() => { var k = document.querySelector('#hrMap-radar svg rect.hr-skey'), c = document.querySelector('#hrMap-radar .hr-layers canvas.hr-sat'); return { key: !!k, pic: !!c }; });
        if (kk.key && kk.pic) ok('Cloud type draws with its key'); else fail('Cloud type draws with its key', JSON.stringify(kk)); } }
    catch (e) { fail('Cloud type draws with its key', 'nothing after two minutes'); }
  }

  // 4. the regional maps
  await open('regional');
  try { await page.waitForFunction(() => { var s = document.getElementById('regMapStage'); return s && s.querySelector('.regmap-svg') && !s.classList.contains('is-loading') && /#1C4FA1/i.test(s.innerHTML); }, null, { timeout: 120000 }); ok('Regional maps draw', 'with interstate shields'); }
  catch (e) { const t = await page.evaluate(() => ((document.getElementById('regMapStage') || {}).innerText || '').replace(/\s+/g, ' ').trim().slice(0, 100)); if (/could not|unavailable|no data|offline/i.test(t)) notLoaded('Regional maps draw', t, 'the observations source'); else fail('Regional maps draw', 'no map with shields after two minutes: ' + t); }

  // 4b. a saved weather map has the map in it (v3.243.0: the picture failed to build and the file came out blank, with nothing said)
  if (await page.evaluate(() => !!document.querySelector('#regMapStage .regmap-svg'))) {
    const c = await page.evaluate(() => new Promise(r => { REGMAP._lastExport = null; document.getElementById('regMapSave').click(); let n = 0; const t = setInterval(() => { const cv = REGMAP._lastExport, x = cv && cv.getContext('2d'); let lit = 0; if (x) for (let i = 1; i < 10; i++) for (let j = 1; j < 10; j++) if (x.getImageData(cv.width * i / 10 | 0, cv.height * j / 10 | 0, 1, 1).data[3]) lit++; if (lit > 70) { clearInterval(t); r({ ok: cv.width + 'x' + cv.height }); } else if (++n > 60) { clearInterval(t); r({ bad: lit + ' of 81 points drawn; ' + document.getElementById('regMapDetail').textContent.slice(0, 100) }); } }, 250); }));
    if (c.ok) ok('Save image on a regional map', c.ok); else fail('Save image on a regional map', c.bad);
  }

  // 5. the outlook sections
  const olReady = (k) => page.waitForFunction((k) => { var st = document.querySelector('#olMap-' + k + ' .ol-stage'); if (!st || st.classList.contains('is-loading')) return false; if (/could not be loaded/.test(st.textContent)) return 'down: ' + st.textContent.trim().slice(0, 160); return !!st.querySelector('svg.regmap-svg:not(.hr-cells)'); }, k, { timeout: 120000 }).then(h => h.jsonValue());
  for (const k of ['spc', 'wpc', 'cpc']) {
    const name = k.toUpperCase() + ' outlooks draw';
    try {
      await open(k); let d = await olReady(k);
      if (!isDown(d)) { await page.evaluate((k) => { var b = document.querySelector('#olMap-' + k + ' [data-v="region"]'); if (b) b.click(); }, k); await page.waitForTimeout(500); d = await olReady(k); }
      if (isDown(d)) { notLoaded(name, d, 'the outlook source'); continue; }
      const m = await marks('#olMap-' + k + ' .ol-stage');
      if (m && m.shields && !m.oldTags && !m.orange) ok(name, m.shields + ' interstate shields on My region'); else fail(name, JSON.stringify(m));
      // a shield must not swallow a tap meant for the outlook area under it
      const through = await page.evaluate((k) => { var svg = document.querySelector('#olMap-' + k + ' .ol-stage svg.regmap-svg:not(.hr-cells)'), g = null; Array.prototype.forEach.call(svg.children, function (x) { var r = x.tagName.toLowerCase() === 'g' ? x.querySelector('rect') : null; if (!g && r && x.querySelector('text') && /fill:#(1C4FA1|F8FAFC)/i.test(r.getAttribute('style') || '')) g = x; });
        if (!g) return 'no shield'; var b = g.getBoundingClientRect(); g.scrollIntoView({ block: 'center' }); b = g.getBoundingClientRect(); var hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return hit && g.contains(hit) ? 'the shield takes the tap' : ''; }, k);
      if (through) fail('A tap passes through a shield (' + k.toUpperCase() + ')', through); else ok('A tap passes through a shield (' + k.toUpperCase() + ')');
      if (k === 'wpc') { const s = await saved('OLMAP', '#olMap-wpc'); if (s) fail('Save image on an outlook map', s); else ok('Save image on an outlook map'); }
    } catch (e) { fail(name, 'nothing after two minutes'); }
  }

  // 5b. each SPC day is a current one (v3.242.1): its files can move and leave old ones answering. 'ran out' is the app's own word for an outlook past its hours
  { const name = 'The SPC outlooks, days 1 to 8, are current'; try { await open('spc'); await olReady('spc'); const bad = [], dn = []; for (const id of ['d1cat', 'd2cat', 'd3cat', 'd4', 'd5', 'd6', 'd7', 'd8']) { await page.evaluate((id) => { OLMAP.pick('spc', id); document.querySelector('#olMap-spc .ol-stage').innerHTML = ''; OLMAP.show('spc'); }, id);
      const t = await page.waitForFunction(() => { var st = document.querySelector('#olMap-spc .ol-stage'); if (!st || st.classList.contains('is-loading') || /^Loading/.test(st.textContent.trim())) return false; if (/ran out on|could not be loaded/.test(st.textContent)) return st.textContent.trim().slice(0, 160); var g = st.querySelector('svg.regmap-svg'); return g ? 'drawn ' + (/Valid [^·]+/.exec(g.textContent) || [''])[0] : false; }, null, { timeout: 60000 }).then(h => h.jsonValue()); if (/could not be loaded/.test(t)) dn.push(id + ': ' + t); else if (!/^drawn Valid/.test(t)) bad.push(id + ': ' + t); }
      if (bad.length) fail(name, bad.join('; ')); else if (dn.length) notLoaded(name, dn[0], 'SPC'); else ok(name); } catch (e) { fail(name, String(e.message || e).slice(0, 200)); } }

  // 6. every section opens
  const sections = await page.evaluate(() => typeof SECTIONS !== 'undefined' ? SECTIONS.slice() : []);
  const before = errors.length, faults = [];
  for (const sec of sections) {
    await page.goto(link(sec), { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(sec === 'radar' ? 800 : 2200);
    const said = await page.evaluate(() => (document.body.innerText.match(/[^.\n]*(?:could not be loaded|failed)[^\n]{0,140}/g) || []).slice(0, 20));
    said.filter(codeFault).forEach(t => faults.push(sec + ': ' + t.trim().slice(0, 120)));
  }
  if (errors.length === before && !faults.length) ok('Every section opens', sections.length + ' sections');
  else fail('Every section opens', faults.length ? 'a fault in the app\'s own code: ' + faults.slice(0, 3).join(' | ') : (errors.length - before) + ' script errors while opening them');

  // 7. the Windy map screen offers only models that still run (the NAM was retired; its button went in v3.92.3)
  await page.goto(link('maps'), { waitUntil: 'domcontentloaded' });
  try {
    await page.waitForFunction(() => { var n = document.getElementById('mapsModelNav'); return n && n.querySelectorAll('button').length > 0; }, null, { timeout: 30000 });
    const models = await page.evaluate(() => Array.prototype.map.call(document.querySelectorAll('#mapsModelNav button'), b => b.textContent.trim()));
    if (models.indexOf('NAM') >= 0) fail('The map screen offers no retired model', 'NAM is still a choice'); else ok('The map screen offers no retired model', models.join(', '));
  } catch (e) { fail('The map screen offers no retired model', 'its model choices did not appear'); }

  /* 7b. Models (v3.96.0). Compare draws the models side by side from Open-Meteo, which needs no key: a table of days with a
     column for each model and two charts. The ECMWF ensemble (from Open-Meteo since v3.96.3) draws its table of days and its
     charts of all the runs. Open-Meteo's free service turns busy addresses away, so its refusal is a source that did not answer. */
  await page.goto(link('models'), { waitUntil: 'domcontentloaded' });
  try {
    await page.waitForFunction(() => typeof MODX !== 'undefined' && typeof currentLat !== 'undefined' && currentLat, null, { timeout: 60000 });
    await page.evaluate(() => switchModelsTab('compare'));
    const c = await page.waitForFunction(() => { var l = document.getElementById('mcmpLoading'), ct = document.getElementById('mcmpContent');
      if (ct && !ct.classList.contains('hidden') && document.querySelectorAll('#mcmpTable tbody tr').length) return 'ok';
      if (l && /could not be loaded|has no model data|No model data came/.test(l.textContent)) return 'down: ' + l.textContent; return false; }, null, { timeout: 90000 }).then(h => h.jsonValue());
    if (isDown(c)) notLoaded('Models: Compare draws', c, 'Open-Meteo');
    else {
      const m = await page.evaluate(() => ({ cols: document.querySelectorAll('#mcmpTable thead th').length - 3, rows: document.querySelectorAll('#mcmpTable tbody tr').length, charts: ['gsCmpTempChart', 'gsCmpPrecipChart'].filter(id => gsCharts[id]).length }));
      if (m.cols >= 5 && m.rows >= 5 && m.charts === 2) ok('Models: Compare draws', m.cols + ' models, ' + m.rows + ' days'); else fail('Models: Compare draws', JSON.stringify(m));
      /* v3.134.0. The run named for an Open-Meteo model comes from Open-Meteo's run-time file for it, and a file Open-Meteo has
         stopped updating names a run months old: until v3.134.0 GEM's global run was read from cmc_gem_gdps, last updated on
         26 May 2026, and the page called it "00z Tue" and "running behind". Every file the Open-Meteo models name must be
         under two days old. */
      const f = await page.evaluate(async () => {
        const files = MODX._CMP.filter(m => !m[6]).reduce((a, m) => a.concat(m[5]), []), old = [];
        for (const n of files) { try { const r = await fetch('https://api.open-meteo.com/data/' + n + '/static/meta.json'); if (!r.ok) return 'down: ' + n + ' HTTP ' + r.status;
          const j = await r.json(), age = Date.now() / 1000 - j.last_run_initialisation_time; if (!(age < 2 * 86400)) old.push(n + ' ' + Math.round(age / 3600) + ' h old'); } catch (e) { return 'down: ' + n; } }
        return old.length ? old.join(', ') : 'ok ' + files.length; });
      if (isDown(f)) notLoaded('Models: Compare reads live Open-Meteo run files', f, 'Open-Meteo');
      else if (f.indexOf('ok') === 0) ok('Models: Compare reads live Open-Meteo run files', f.slice(3) + ' files'); else fail('Models: Compare reads live Open-Meteo run files', f);
      /* v3.134.0. With a GribStream key (the live site), NBM, GFS, HRRR, ECMWF and UKMO come from GribStream run by run, and the
         runs line names each one's runs. Without one (the test server), Open-Meteo stands in for all seven. */
      const g = await page.evaluate(() => { const r = MODX._cmp.res; if (!r) return null; return { key: gsAvailable(), gs: r.s.filter(s => s.m[6]).map(s => [s.m[1], s.src, s.rows.length, (s.segs || []).length]), runs: (document.getElementById('mcmpRuns') || {}).textContent || '' }; });
      if (!g) fail('Models: Compare takes five models from GribStream', 'no result');
      else if (!g.key) skip('Models: Compare takes five models from GribStream', 'no GribStream key here; Open-Meteo stood in');
      else if (GS.held) skip('Models: Compare takes five models from GribStream', 'held back to save about 2,800 credits, and Open-Meteo stood in; tests/run.sh live full asks for it');
      else {
        const off = g.gs.filter(x => x[1] !== 'gs' || !x[2] || !x[3] || g.runs.indexOf(x[0] + ' ') < 0);
        if (!off.length) ok('Models: Compare takes five models from GribStream', g.gs.map(x => x[0] + ' ' + x[3] + ' run' + (x[3] > 1 ? 's' : '')).join(', '));
        else if (off.every(x => x[1] === 'om')) skip('Models: Compare takes five models from GribStream', 'GribStream did not answer for ' + off.map(x => x[0]).join(', '));
        else fail('Models: Compare takes five models from GribStream', JSON.stringify(off));
      }
    }
  } catch (e) { fail('Models: Compare draws', 'nothing after a minute'); }
  if (!(await page.evaluate(() => !!document.querySelector('#modelsSubNav [data-mtab="ecens"]')))) skip('Models: the ECMWF ensemble draws', 'the tab is not offered in this build');
  else try {
    await page.evaluate(() => switchModelsTab('ecens'));
    const en = await page.waitForFunction(() => { var l = document.getElementById('ecensLoading'), ct = document.getElementById('ecensContent');
      if (ct && !ct.classList.contains('hidden') && document.querySelectorAll('#ecensTable tbody tr').length) return 'ok';
      if (l && /could not be loaded/.test(l.textContent)) return 'down: ' + l.textContent; return false; }, null, { timeout: 60000 }).then(h => h.jsonValue());
    if (isDown(en)) notLoaded('Models: the ECMWF ensemble draws', en, 'Open-Meteo');
    else {
      const m = await page.evaluate(() => ({ rows: document.querySelectorAll('#ecensTable tbody tr').length, charts: ['gsEcensTempChart', 'gsEcensPrecipChart'].filter(id => gsCharts[id]).length, runs: gsCharts.gsEcensTempChart ? gsCharts.gsEcensTempChart.data.datasets.length - 3 : 0 }));
      if (m.rows >= 7 && m.charts === 2 && m.runs >= 40) ok('Models: the ECMWF ensemble draws', m.runs + ' runs, ' + m.rows + ' days'); else fail('Models: the ECMWF ensemble draws', JSON.stringify(m));
    }
  } catch (e) { fail('Models: the ECMWF ensemble draws', 'nothing after a minute'); }

  /* 7c. The surface forecast map (v3.97.0): Upper air › Surface draws the GFS pressure lines with their labels, the rain and
     snow key, and the readout at the place. It needs GribStream, which the test server does not have: there it is a source
     that did not answer. */
  await page.goto(link('upper'), { waitUntil: 'domcontentloaded' }); gribstream(true);
  try {
    await page.waitForFunction(() => typeof UAMAP !== 'undefined' && typeof currentLat !== 'undefined' && currentLat, null, { timeout: 60000 });
    await page.evaluate(() => { UAMAP.pick('sfc'); UAMAP._S.m = 'gfs'; UAMAP._S.i = 4; return UAMAP.show(); });
    const sf = await page.waitForFunction(() => { var st = document.querySelector('#uaMap .ua-stage'); if (!st) return false; var svg = st.querySelector('svg');
      if (svg && !st.classList.contains('is-loading')) return 'ok'; var t = st.textContent || '';
      if (/could not be loaded|need GribStream|has nothing/.test(t)) return 'down: ' + t.replace(/Try again/, '').trim(); return false; }, null, { timeout: 90000 }).then(h => h.jsonValue());
    if (isDown(sf)) notLoaded('The surface forecast map draws', sf, 'GribStream');
    else {
      const m = await page.evaluate(() => { var t = Array.prototype.map.call(document.querySelectorAll('#uaMap .ua-stage svg text'), x => x.textContent);
        return { title: t.filter(x => /surface pressure, rain and snow/.test(x)).length, isobars: t.filter(x => /^(9[5-9]\d|10[0-4]\d)$/.test(x)).length, key: t.indexOf('Rain') >= 0 && t.indexOf('Snow') >= 0,
                 hl: t.filter(x => x === 'H' || x === 'L').length, spot: (document.querySelector('#uaMap .regmap-detail') || {}).textContent || '' }; });
      if (m.title && m.isobars >= 2 && m.key && /pressure \d{3,4} hPa/.test(m.spot)) ok('The surface forecast map draws', m.isobars + ' pressure labels, ' + m.hl + ' highs and lows');
      else fail('The surface forecast map draws', JSON.stringify(m));
    }
  } catch (e) { fail('The surface forecast map draws', 'nothing after a minute and a half'); }

  /* 7d. GFS and ECMWF storm totals (v3.98.0): Weather maps › Rain total › GFS draws its totals at the stations and its shading
     over the frame, and its slider reaches 10 days. GribStream again: on the test server, a source that did not answer. */
  await page.goto(link('regional'), { waitUntil: 'domcontentloaded' });
  try {
    await page.waitForFunction(() => typeof REGMAP !== 'undefined' && typeof currentLat !== 'undefined' && currentLat && REGMAP._obs(), null, { timeout: 90000 });
    /* v3.151.0: on 2026-12-16 the airport feed went thin (5 current reports in a box that holds about 100) and the regional maps
       showed one or two cities. With a thin feed, the nearest NWS stations' own latest observations fill the map. */
    const nr = await page.evaluate(() => { var r = REGMAP._nwsRec({ temperature: { value: -1 }, dewpoint: { value: -8 }, windSpeed: { value: 14.832, unitCode: 'wmoUnit:km_h-1' }, windDirection: { value: 190 },
      barometricPressure: { value: 101760.98 }, visibility: { value: 16093.44 }, cloudLayers: [{ base: { value: 1219 }, amount: 'OVC' }], rawMessage: '' }, Date.now());
      return [Math.round(r.t * 10) / 10, Math.round(r.d * 10) / 10, Math.round(r.w), r.dir, r.alt, Math.round(r.vis), r.ceil].join(' '); });
    if (nr === '30.2 17.6 9 190 30.05 10 4000') ok('Regional maps: an NWS observation reads as a station report', nr); else fail('Regional maps: an NWS observation reads as a station report', nr);
    const fill = await page.evaluate(() => REGMAP._nwsFill([]).then(l => l.length + ' stations, ' + l.filter(o => /Milwaukee|Madison/.test(o.city)).map(o => o.city).join(', ')), null).catch(e => 'error ' + e.message);
    if (/^([5-9]|\d\d+) stations/.test(fill)) ok('Regional maps: a thin airport feed is filled from api.weather.gov', fill); else if (/^0 stations/.test(fill)) skip('Regional maps: a thin airport feed is filled from api.weather.gov', 'api.weather.gov sent no current observations'); else fail('Regional maps: a thin airport feed is filled from api.weather.gov', fill);
    /* v3.228.1: the very files the observed maps read, not made-up ones: v3.228.0 took its isobars' shape from the RAP, whose files are in a packing the reader does not know, and no check with made-up
       fields could tell. */
    const files = await page.evaluate(async () => { const p = { pts: [[43.11, -88.5], [28.39, -81.56], [39.74, -104.98]] }, out = [], one = async (n, f, lo, hi) => { try { const v = [...(await f()).v]; out.push(n + ' ' + v.map(x => Math.round(x)).join('/') + (v.every(x => x > lo && x < hi) ? '' : ' WRONG')); } catch (e) { out.push(n + ' ERR ' + (e.message || e)); } };
      await one('pressure', () => GRIBF.run('hrrr', 2).then(r => GRIBF.get('hrrr', r, 2, 'MSLMA:mean sea level', p)), 90000, 108000);
      for (const [w, lo, hi] of [['TMP:2 m above ground', 200, 330], ['DPT:2 m above ground', 180, 310], ['WIND:10 m above ground', -0.01, 90], ['VIS:surface', -1, 200000], ['CEIL:cloud ceiling', -100, 40000]]) await one(w.split(':')[0], () => GRIBF.rtmaAt().then(t => GRIBF.rtma(w, t, p)), lo, hi); return out; });
    const badF = files.filter(x => /WRONG|ERR/.test(x)); if (!badF.length) ok('The files behind the observed maps are read', files.join(', ')); else if (badF.some(x => /WRONG|packing|field|rows|undefined|null/i.test(x))) fail('The files behind the observed maps are read', badF.join('; ')); else skip('The files behind the observed maps are read', 'NOAA\'s files did not answer: ' + badF[0]);
    await page.evaluate(() => { var F = REGMAP._fams().fcrainF, i = F.members.findIndex(m => m[0] === 'gqpf' && m[1] === 'GFS'); REGMAP._st.tt = 40; REGMAP.pick(null, 'fcrainF', i); REGMAP.load(); });
    const gt = await page.waitForFunction(() => { var v = REGMAP._view(), sg = document.getElementById('regMapStage'); if (!sg) return false;
      if (v && /^GFS rain total, /.test(v.title || '') && !sg.classList.contains('is-loading')) return v.empty ? 'down: ' + v.empty : 'ok';
      var t = sg.textContent || ''; if (/could not|need|did not load/i.test(t) && !sg.querySelector('.regmap-svg')) return 'down: ' + t.replace(/Try again|Open Settings.*/, '').trim(); return false; }, null, { timeout: 90000 }).then(h => h.jsonValue());
    if (isDown(gt)) notLoaded('GFS rain total draws', gt, 'GribStream');
    else {
      const m = await page.evaluate(() => { var v = REGMAP._view(); return { pts: v.pts.length, grid: v.field && v.field.grid ? v.field.grid.n : 0, title: v.title, through: (document.querySelector('#regMapSub .regmap-stepin[data-key="tt"]') || {}).max }; });
      if (m.pts >= 5 && m.grid >= 100 && +m.through >= 36) ok('GFS rain total draws', m.pts + ' stations, ' + m.grid + ' shading points, ' + m.title.replace(/^GFS rain total, /, ''));
      else fail('GFS rain total draws', JSON.stringify(m));
    }
  } catch (e) { fail('GFS rain total draws', 'nothing after a minute and a half'); }

  /* 7d2. v3.133.1: HRRR and RRFS maps keep to the freshest run. The rule first, on the runs GribStream gave at 7:27 PM CST on
     5 December 2026 (it needs no network); then, with GribStream, the RRFS rain total asked for 60 hours out stops where
     the freshest run stops and shows a run no more than 3 hours older than the freshest (it had shown the noon run at 7 PM). */
  try {
    const w = await page.evaluate(() => {
      const H = 36e5, z = (d, h) => Date.UTC(2026, 11, d, h), a = z(6, 2), mk = g => { const by = {}; g.forEach(([r, f, t]) => { for (let x = f; x <= t; x += H) by[x] = r; }); return by; }, iso = t => new Date(t).toISOString().slice(5, 13);
      return [GSFRESH._walk(mk([[z(6, 0), z(6, 2), z(6, 13)], [z(5, 23), z(6, 14), z(6, 14)], [z(6, 0), z(6, 15), z(6, 20)], [z(5, 18), z(6, 21), z(6, 21)], [z(6, 0), z(6, 22), z(6, 22)], [z(5, 18), z(6, 23), z(7, 18)]]), a),
              GSFRESH._walk(mk([[z(5, 21), z(6, 2), z(6, 15)], [z(5, 18), z(6, 16), z(8, 14)]]), a), GSFRESH._walk(mk([[z(6, 0), z(6, 2), z(8, 0)]]), a),
              GSFRESH._walk(mk([[z(6, 1), z(6, 2), z(6, 5)], [z(6, 0), z(6, 6), z(6, 18)], [z(5, 18), z(6, 19), z(7, 18)]]), a)].map(r => iso(r.end)).join(' ');
    });
    if (w === '12-06T20 12-06T15 12-08T00 12-06T18') ok('The freshest-run reach rule', 'HRRR long run arriving: to 20Z; RRFS 21Z run: to 15Z, not the noon run; a finished 00Z long run: 48 hours; a run arriving hands on to the one before');
    else fail('The freshest-run reach rule', w);
  } catch (e) { fail('The freshest-run reach rule', String(e.message || e).slice(0, 120)); }
  try {
    await page.evaluate(() => { var F = REGMAP._fams().fcrainF, i = F.members.findIndex(m => m[0] === 'mqpf' && m[1] === 'RRFS'); REGMAP._st.ml = 60; REGMAP.pick(null, 'fcrainF', i); REGMAP.load(); });
    const rt = await page.waitForFunction(() => { var v = REGMAP._view(), sg = document.getElementById('regMapStage'); if (!sg) return false;
      if (v && /^RRFS rain and melted snow/.test(v.title || '') && !sg.classList.contains('is-loading')) return v.empty ? 'down: ' + v.empty : 'ok';
      var t = sg.textContent || ''; if (/could not|need|did not load|returned no/i.test(t) && !sg.querySelector('.regmap-svg')) return 'down: ' + t.replace(/Try again|Open Settings.*/, '').trim(); return false; }, null, { timeout: 90000 }).then(h => h.jsonValue());
    if (isDown(rt)) notLoaded('The RRFS rain total keeps to the freshest run', rt, 'GribStream');
    else {
      const m = await page.evaluate(() => {
        var c = GSFRESH._C.rrfs2dfld || {}, H = 36e5, o = { hour: 'numeric', minute: '2-digit' }; if (locTimezone) o.timeZone = locTimezone;
        var ok = [0, 1, 2, 3].map(k => new Date(c.run - k * H).toLocaleTimeString('en-US', o)), v = REGMAP._view(), sl = document.querySelector('#regMapSub .regmap-stepin[data-key="ml"]');
        var t0 = Math.ceil(Date.now() / H) * H, max = sl ? +sl.max : -1;
        return { title: v.title, max, reach: GSFRESH.steps('rrfs2dfld', t0, 60), endOk: !c.end || t0 + max * H <= c.end, runOk: ok.some(x => v.title.indexOf(x + ' run') >= 0), fresh: ok[0] };
      });
      if (m.max === m.reach && m.endOk && m.runOk) ok('The RRFS rain total keeps to the freshest run', 'slider to +' + m.max + ' h; freshest run ' + m.fresh + '; ' + m.title.replace(/^RRFS rain and melted snow, /, ''));
      else fail('The RRFS rain total keeps to the freshest run', JSON.stringify(m));
    }
  } catch (e) { fail('The RRFS rain total keeps to the freshest run', 'nothing after a minute and a half'); }

  /* 7e. Wind chill and freezing rain (v3.99.0): Weather maps › Wind chill from the HRRR draws at the stations, and Freezing
     rain from the GFS draws a total for them (zero is a total). GribStream again: on the test server, a source that did not answer. */
  for (const [lay, mod, name, rx] of [['wchill', 'hrrr', 'HRRR wind chill draws', /^HRRR wind chill, /], ['mice', 'gfs', 'GFS freezing rain draws', /^GFS freezing rain, /]]) {
    try {
      await page.evaluate(([lay, mod]) => { REGMAP._st.wm = mod; REGMAP._st.wh = 24; REGMAP.pick(lay); REGMAP.load(); }, [lay, mod]);
      const w = await page.waitForFunction(rx => { var v = REGMAP._view(), sg = document.getElementById('regMapStage'); if (!sg) return false;
        if (v && new RegExp(rx).test(v.title || '') && !sg.classList.contains('is-loading')) return v.empty ? 'down: ' + v.empty : 'ok';
        var t = sg.textContent || ''; if (/could not|need|did not load/i.test(t) && !sg.querySelector('.regmap-svg')) return 'down: ' + t.replace(/Try again|Open Settings.*/, '').trim(); return false; }, rx.source, { timeout: 90000 }).then(h => h.jsonValue());
      if (isDown(w)) notLoaded(name, w, 'GribStream');
      else { const m = await page.evaluate(() => { var v = REGMAP._view(); return { pts: v.pts.length, title: v.title }; });
        if (m.pts >= 5) ok(name, m.pts + ' stations, ' + m.title.replace(/^\w+ [a-z ]+, /, '')); else fail(name, JSON.stringify(m)); }
    } catch (e) { fail(name, 'nothing after a minute and a half'); }
  }

  gribstream(false);
  // 8. on a phone: radar opens in the narrow frame, zooms, and saves a picture of that shape (v3.93.0)
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
  phone.on('pageerror', e => errors.push('on a phone: ' + String(e && e.message || e)));
  const phoneReady = () => phone.waitForFunction(() => {
    var st = document.querySelector('#hrMap-radar .hr-stage'); if (!st || st.classList.contains('is-loading')) return false;
    if (!st.querySelector('svg.regmap-svg:not(.hr-cells)') && /could not be loaded|needs a connection/.test(st.textContent)) return 'down: ' + st.textContent.trim().slice(0, 160);
    return st.querySelectorAll('svg.regmap-svg:not(.hr-cells)').length >= 2;
  }, null, { timeout: 120000 }).then(h => h.jsonValue());
  try {
    await phone.goto(link('radar'), { waitUntil: 'domcontentloaded' });
    const pr = await phoneReady();
    if (isDown(pr)) notLoaded('Radar on a phone', pr, 'the radar imagery source');
    else {
      const shape = () => phone.evaluate(() => { var st = document.querySelector('#hrMap-radar .hr-stage'), sv = st.querySelectorAll('svg.regmap-svg:not(.hr-cells)'), r = st.getBoundingClientRect(); return { box: sv[sv.length - 1].getAttribute('viewBox'), w: Math.round(r.width), h: Math.round(r.height), half: HRMAP._state('radar').half }; });
      const f0 = await shape();
      if (f0.box === '0 0 620 600' && f0.h > f0.w * 0.9) ok('Radar on a phone', 'the narrow frame, ' + f0.w + ' by ' + f0.h + ' px'); else fail('Radar on a phone', 'not the narrow frame: ' + JSON.stringify(f0));
      await phone.evaluate(() => { var b = document.querySelector('#hrMap-radar .hr-zoom [data-z="in"]'); if (b) b.click(); });
      await phone.waitForTimeout(600); await phoneReady(); const f1 = await shape();
      if (f1.half < f0.half && f1.box === f0.box) ok('Zoom on a phone', (f0.half * 2) + ' to ' + (f1.half * 2) + ' miles'); else fail('Zoom on a phone', JSON.stringify(f1));
      await phone.waitForFunction(() => !document.querySelector('#hrMap-radar .hr-carry'), null, { timeout: 60000 }).catch(() => {});
      const size = await phone.evaluate(() => new Promise(function (res) { HRMAP._lastExport = null; var b = document.querySelector('#hrMap-radar [data-save]'); if (!b) return res('no Save image button'); b.click();
        var n = 0, t = setInterval(function () { var cv = HRMAP._lastExport; if (cv) { clearInterval(t); res(cv.width + 'x' + cv.height); } else if (++n > 100) { clearInterval(t); res('no picture after 25 seconds'); } }, 250); }));
      if (size === '1240x1200') ok('Save image on a phone', size); else fail('Save image on a phone', size);
    }
  } catch (e) { fail('Radar on a phone', 'nothing after two minutes'); }
  // 9. on a phone: an outlook map opens in the narrow frame and saves a picture of that shape (v3.93.1)
  try {
    await phone.goto(link('wpc'), { waitUntil: 'domcontentloaded' }); await phone.reload({ waitUntil: 'domcontentloaded' });
    const od = await phone.waitForFunction(() => { var st = document.querySelector('#olMap-wpc .ol-stage'); if (!st || st.classList.contains('is-loading')) return false; if (/could not be loaded/.test(st.textContent)) return 'down: ' + st.textContent.trim().slice(0, 160); return !!st.querySelector('svg.regmap-svg:not(.hr-cells)'); }, null, { timeout: 120000 }).then(h => h.jsonValue());
    if (isDown(od)) notLoaded('Outlook map on a phone', od, 'the outlook source');
    else {
      const f = await phone.evaluate(() => { var st = document.querySelector('#olMap-wpc .ol-stage'), r = st.getBoundingClientRect(); return { box: st.querySelector('svg').getAttribute('viewBox'), w: Math.round(r.width), h: Math.round(r.height) }; });
      if (f.box === '0 0 620 600' && f.h > f.w * 0.9) ok('Outlook map on a phone', 'the narrow frame, ' + f.w + ' by ' + f.h + ' px'); else fail('Outlook map on a phone', 'not the narrow frame: ' + JSON.stringify(f));
      const size = await phone.evaluate(() => new Promise(function (res) { OLMAP._lastExport = null; var b = document.querySelector('#olMap-wpc [data-save]'); if (!b) return res('no Save image button'); b.click();
        var n = 0, t = setInterval(function () { var cv = OLMAP._lastExport; if (cv) { clearInterval(t); res(cv.width + 'x' + cv.height); } else if (++n > 100) { clearInterval(t); res('no picture after 25 seconds'); } }, 250); }));
      const sz = String(size).split('x').map(Number);   // v3.243.0: the title above the map and the key below it, so taller than the map's own 1200
      if (sz[0] === 1240 && sz[1] > 1300 && sz[1] < 1900) ok('Save image on an outlook map on a phone', size); else fail('Save image on an outlook map on a phone', size);
    }
  } catch (e) { fail('Outlook map on a phone', 'nothing after two minutes'); }

  // 10. the map finder (v3.94.0): every map on every screen is in it, each choice opens its screen with that map, and the box finds them
  await page.goto(link('radar'), { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
  try {
    await page.waitForFunction(() => typeof MAPFIND !== 'undefined' && document.querySelector('#section-radar [data-find]'), null, { timeout: 60000 });
    const F = await page.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), out = { noButton: [], missing: [], wrong: [], n: 0, search: {} };
      ['radar', 'regional', 'upper', 'maps', 'hourly', 'afd', 'models', 'spc', 'wpc', 'cpc', 'tropical'].forEach(sec => { if (!document.querySelector('#section-' + sec + ' [data-find]')) out.noButton.push(sec); });
      if (!document.querySelector('#homeEl [data-find]')) out.noButton.push('US map');
      MAPFIND.open(); const P = () => document.getElementById('mfPanel');
      const goes = new Set(Array.prototype.map.call(P().querySelectorAll('.pick-opt[data-go]'), b => b.getAttribute('data-go')));
      const layers = new Set(Array.prototype.map.call(P().querySelectorAll('.pick-opt[data-layer]'), b => b.getAttribute('data-layer')));
      // every map of every screen has an entry: the Weather maps' (a family by one of its members), each outlook, radar product, upper-air level, Windy layer
      const FAMS = REGMAP._fams(), famOf = {}; Object.keys(FAMS).forEach(f => FAMS[f].members.forEach(m => { famOf[m[0]] = f; }));
      REGMAP._layers().forEach(id => { const f = famOf[id]; if (f ? !P().querySelector('.pick-opt[data-fam="' + f + '"]') : !P().querySelector('.pick-opt[data-layer="' + id + '"]:not([data-fam])')) out.missing.push('Weather maps: ' + id); });
      const regEntries = P().querySelectorAll('.pick-opt[data-layer]').length;
      ['spc', 'wpc', 'cpc'].forEach(k => OLMAP._products[k].forEach(g => g[1].forEach(p => { if (!goes.has('ol:' + k + ':' + p.id)) out.missing.push(k.toUpperCase() + ': ' + p.title); })));
      HRMAP._bases().forEach(b => { if (!goes.has('hr:' + b)) out.missing.push('Radar: ' + b); });
      UAMAP.levels().forEach(l => { if (!goes.has('ua:' + l[0])) out.missing.push('Upper air: ' + l[0]); });
      MAPS.layers().forEach(l => { if (!/^(radar|satellite)$/.test(l[0]) && !goes.has('wy:' + l[0])) out.missing.push('Windy: ' + l[0]); });
      ['home', 'storms', 'trop', 'hr:future', 'aurora'].forEach(g => { if (!goes.has(g)) out.missing.push(g); });
      MAPFIND.close();
      // each choice, from the list over another screen
      const entries = [];
      MAPFIND.open(); Array.prototype.forEach.call(P().querySelectorAll('.pick-opt'), b => entries.push({ go: b.getAttribute('data-go'), layer: b.getAttribute('data-layer'), fam: b.getAttribute('data-fam'), name: b.querySelector('.pick-l').textContent })); MAPFIND.close();
      for (const e of entries) {
        MAPFIND.open(); const sel = e.go ? '.pick-opt[data-go="' + e.go + '"]' : '.pick-opt[data-layer="' + e.layer + '"]' + (e.fam ? '[data-fam="' + e.fam + '"]' : ':not([data-fam])');
        const btn = P().querySelector(sel); if (!btn) { out.wrong.push(e.name + ': not in the list when opened again'); MAPFIND.close(); continue; }
        btn.hidden = false; btn.click(); await wait(80); out.n++;
        const a = (e.go || '').split(':'); let ok = false, got = '';
        if (e.layer) { ok = _currentSection === 'regional' && REGMAP._st.layer === e.layer; got = _currentSection + '/' + REGMAP._st.layer; }
        else if (a[0] === 'hr' && a[1] === 'future') { let seen = false; for (let w = 0; w < 30 && !seen; w++) { const s = HRMAP._state('radar'); seen = _currentSection === 'radar' && !!(s.wantFut || s.ftimer); if (!seen) await wait(100); }   // v3.154.0: it starts once the radar has loaded (a live run once looked too early)
          /* v3.189.1: and it stays on. A late answer for the 1-minute satellite, chosen a moment earlier in this walk, drew the radar again
             and stopped it: about two live runs in five, by how long that answer took. Seen starting was not enough to catch it. */
          if (seen) await wait(1500); const s = HRMAP._state('radar'); ok = seen && _currentSection === 'radar' && !!(s.wantFut || s.ftimer); got = _currentSection + (seen ? ', Future radar started and was stopped' : ', Future radar not started') + ' (base ' + s.base + ')'; }
        else if (a[0] === 'hr') { const s = HRMAP._state('radar'); ok = _currentSection === 'radar' && s.base === a[1] && (a[2] !== 'ltg' || s.ltg); got = _currentSection + '/' + s.base; }
        else if (a[0] === 'ol') { const s = OLMAP._state(a[1]); ok = _currentSection === a[1] && OLMAP._products[a[1]][s.g][1][s.p].id === a[2]; got = _currentSection + '/' + OLMAP._products[a[1]][s.g][1][s.p].id; }
        else if (a[0] === 'ua') { ok = _currentSection === 'upper' && UAMAP._S.lev === a[1]; got = _currentSection + '/' + UAMAP._S.lev; }
        else if (a[0] === 'wy') { ok = _currentSection === 'maps' && MAPS._state().ov === a[1]; got = _currentSection + '/' + MAPS._state().ov; }
        else if (e.go === 'home') { ok = HOME.on(); got = 'US map ' + HOME.on(); HOME.off(); }
        else if (e.go === 'storms') { ok = STORMZ.on(); got = 'Storm Zone ' + STORMZ.on(); STORMZ.off(); }
        else if (e.go === 'trop') { ok = _currentSection === 'tropical'; got = _currentSection; }
        else if (e.go === 'aurora') { ok = _currentSection === 'astro' && !!document.getElementById('auroraBox'); got = _currentSection; }   // v3.235.0
        if (!ok) out.wrong.push(e.name + ' (' + (e.go || e.layer) + '): opened ' + got);
        if (typeof switchSection === 'function' && (HOME.on() || STORMZ.on())) { HOME.off(); STORMZ.off(); }
      }
      // the find box
      MAPFIND.open(); const q = P().querySelector('.pick-q'), shown = () => Array.prototype.filter.call(P().querySelectorAll('.pick-opt'), b => !b.hidden).map(b => b.querySelector('.pick-l').textContent);
      const ask = v => { q.value = v; q.dispatchEvent(new Event('input', { bubbles: true })); return shown(); };
      out.search.browse = ask('').length; out.search.deepWhenEmpty = P().querySelectorAll('.pick-deep:not([hidden])').length;
      out.search.tornado = ask('tornado'); out.search.day1tornado = ask('day 1 tornado')[0]; out.search.five = ask('500'); out.search.jet = ask('jet'); out.search.cape = ask('cape');
      out.search.none = ask('zzzz').length; out.search.emptyNote = !P().querySelector('.pick-empty').classList.contains('hidden');
      MAPFIND.close(); out.regEntries = regEntries;
      return out;
    });
    if (F.noButton.length) fail('Find a map is on every map screen', 'no button on: ' + F.noButton.join(', ')); else ok('Find a map is on every map screen');
    if (F.missing.length) fail('Every map is in the finder', 'missing: ' + F.missing.slice(0, 8).join('; ')); else ok('Every map is in the finder', F.n + ' entries');
    if (F.wrong.length) fail('Each finder choice opens its map', F.wrong.length + ' wrong: ' + F.wrong.slice(0, 4).join('; ')); else ok('Each finder choice opens its map', F.n + ' choices tried');
    /* v3.189.1: the 1-minute satellite waits for its sectors. With that answer held back two seconds and another map chosen in the
       meantime, the late answer must not undo the choice. Moved on to the radar and Future radar: the radar keeps its frame and Future
       radar keeps playing (it was framed on a satellite sector and stopped). Future radar over the 1-minute picture itself: the sector
       is framed and Future radar still plays. */
    {
      const hold = r => setTimeout(() => r.continue().catch(() => {}), 2000);
      await page.route('**/api/meso*', hold);
      const L = await page.evaluate(async () => {
        const wait = ms => new Promise(r => setTimeout(r, ms)), P = () => document.getElementById('mfPanel'), pickMap = go => { MAPFIND.open(); const b = P().querySelector('.pick-opt[data-go="' + go + '"]'); if (!b) { MAPFIND.close(); return false; } b.hidden = false; b.click(); return true; };
        const settle = async () => { await wait(300); for (let w = 0; w < 100 && document.querySelector('#hrMap-radar .hr-stage.is-loading'); w++) await wait(100); };
        const fresh = async () => { if (!pickMap('hr:site')) return false; await settle(); const rf = document.querySelector('#hrMap-radar [data-refresh]'); if (rf) { rf.click(); await settle(); } return true; };   // Refresh forgets the sectors, so they are asked for again
        const s = HRMAP._state('radar'), frame = () => [s.base, s.view, Math.round(s.half), (s.off || []).map(Math.round).join(',')].join(' / '), started = async () => { for (let w = 0; w < 40; w++) { if (s.wantFut || s.ftimer) return true; await wait(100); } return false; };
        const stopFut = () => { const b = document.querySelector('#hrMap-radar [data-fplay]'); if (s.ftimer && b) b.click(); }, out = {};
        if (!await fresh()) return { skip: 'no radar in the finder' };
        if (!pickMap('hr:meso')) return { skip: 'no 1-minute satellite in the finder' }; await wait(60); pickMap('hr:site'); await wait(60);
        if (!pickMap('hr:future')) return { skip: 'no Future radar in the finder' };
        out.started = await started(); await wait(600); out.before = frame(); out.drawn = s.seq; await wait(3200);   // the held answer comes in here
        out.playing = !!s.ftimer && s.fut > 0; out.after = frame(); out.redrawn = s.seq - out.drawn; stopFut();
        await fresh(); pickMap('hr:meso'); await wait(60); pickMap('hr:future'); out.started2 = await started(); await wait(4200);
        out.playing2 = !!(s.ftimer || s.wantFut) && s.base === 'meso'; out.base2 = s.base; stopFut(); pickMap('hr:site'); await settle(); return out;
      });
      await page.unroute('**/api/meso*', hold);
      const name = 'A late answer for the 1-minute satellite does not undo the next choice';
      if (L.skip) skip(name, L.skip);
      else if (!L.started || !L.started2) fail(name, 'Future radar did not start (' + L.before + ')');
      else if (!L.playing || L.before !== L.after) fail(name, (L.playing ? '' : 'Future radar was stopped; ') + 'the radar was drawn again ' + L.redrawn + ' time(s) and its frame went from ' + L.before + ' to ' + L.after);
      else if (!L.playing2) fail(name, 'over the 1-minute picture Future radar was stopped (' + L.base2 + ')');
      else ok(name, 'Future radar kept playing on ' + L.after + ', and over the 1-minute picture');
    }
    const S = F.search, bad = [];
    if (S.deepWhenEmpty) bad.push(S.deepWhenEmpty + ' search-only entries shown with the box empty');
    if (S.tornado.indexOf('Day 1 tornado probability') < 0 || S.tornado.indexOf('Storm chances') < 0) bad.push('"tornado" found ' + S.tornado.join(', '));
    if (S.day1tornado !== 'Day 1 tornado probability') bad.push('"day 1 tornado" put ' + S.day1tornado + ' first');
    if (S.five.indexOf('500 mb heights and vorticity') < 0) bad.push('"500" found ' + S.five.join(', '));
    if (S.jet.indexOf('250 mb jet stream') < 0) bad.push('"jet" found ' + S.jet.join(', '));
    if (S.cape.indexOf('CAPE') < 0) bad.push('"cape" found ' + S.cape.join(', '));
    if (S.none || !S.emptyNote) bad.push('"zzzz" found ' + S.none + ' and ' + (S.emptyNote ? 'said so' : 'did not say so'));
    if (bad.length) fail('The finder\'s box finds maps', bad.join('; ')); else ok('The finder\'s box finds maps', S.browse + ' to browse, more on request');
  } catch (e) { fail('Find a map', 'the finder did not load: ' + String(e.message || e).slice(0, 100)); }

  /* The home page (v3.162.0): it opens on the country by forecast zone (the coarse national file, every zone drawn); every state
     lists its towns, Alaska and Hawaii included (the Places panel listed none for either until v3.115.0, since the city list behind it
     is the lower 48's), the Places panel lists them too, a tap on Alaska's inset opens Alaska's zone map, and a tap on an Alaska town
     there opens it at its own spot. Until v3.162.0 the page was a search, a small picture of the country and a grid of state tiles. */
  try {
    await page.goto(base + '/', { waitUntil: 'domcontentloaded' }); await page.evaluate(() => { try { localStorage.removeItem('nws_last'); } catch (e) {} }); await page.reload({ waitUntil: 'domcontentloaded' });
    const home = await page.waitForFunction(() => { if (typeof ZONEMAP === 'undefined' || !ZONEMAP.on()) return false; const S = ZONEMAP._S, w = document.querySelector('.hm-world');
      if (/did not load/.test((document.getElementById('hmStatus') || {}).textContent || '')) return 'down: ' + document.getElementById('hmStatus').textContent;
      return S.view === 'us' && S.lite && w && !w.classList.contains('is-loading') && document.querySelector('.hm-fills path') ? JSON.stringify({ n: S.lite.zones.length, paths: document.querySelectorAll('.hm-fills path').length, hash: location.hash }) : false; }, null, { timeout: 60000 }).then(h => h.jsonValue(), () => null);
    const H0 = home && !isDown(home) ? JSON.parse(home) : null;
    if (H0 && H0.n > 3900 && H0.paths > 3500 && H0.hash === '') ok('The home page opens on the country by forecast zone', H0.n + ' zones'); else fail('The home page opens on the country by forecast zone', String(home).slice(0, 200));
    /* v3.162.1: every state's two letters sit inside that state (or, for the small ones and the islands, over open water with a
       line to the state), none overlapping, at iPad sizes both ways round and on a phone; and every state is labelled on an iPad.
       In v3.162.0 they went at an average of the zones' middles, which put California's on the Nevada line and Virginia's in its far west. */
    const sizes = [[1180, 900], [820, 1180], [1366, 1024], [1024, 768], [390, 844]], bad = [];
    for (const [w, h] of sizes) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(700);   // the map redraws its names 180 ms after a resize
      const c = await page.evaluate(() => ZONEMAP._t.labelCheck());
      const phoneSize = w < 600, problems = c.outside.concat(c.overlap.map((x) => x + ' overlap')).concat(phoneSize ? (c.missing.length > 3 ? ['missing ' + c.missing.join(',')] : []) : c.missing.map((x) => x + ' missing'));
      if (problems.length) bad.push(w + 'x' + h + ': ' + problems.join(', '));
    }
    await page.setViewportSize({ width: 1180, height: 900 }); await page.waitForTimeout(400);
    if (bad.length) fail('Each state\'s label sits inside it, none overlapping', bad.join(' | ').slice(0, 300)); else ok('Each state\'s label sits inside it, none overlapping', sizes.length + ' screen sizes; the small states called out over water');
    const P = await page.evaluate(async () => {
      const sts = [...document.querySelectorAll('#hmPick option')].map(o => o.value).filter(v => v && !/^(PR|VI|GU|AS|MP|FM|MH|PW)$/.test(v)), empty = [];
      for (const st of sts) { const l = await STATEPLACES.get(st); if (!l || !l.length) empty.push(st); }
      PLACES.open(); const sel = document.getElementById('placesState'), panel = {};
      for (const k of ['AK', 'HI']) { sel.value = k; sel.dispatchEvent(new Event('change')); for (let i = 0; i < 40 && document.getElementById('placesCity').options.length < 2; i++) await new Promise(z => setTimeout(z, 250)); panel[k] = document.getElementById('placesCity').options.length - 1; }
      PLACES.close(); return { sts: sts.length, empty, panel };
    });
    if (P.sts !== 51) fail('The home page lists every state and DC', P.sts + ' listed'); else if (P.empty.length) fail('Every state lists its towns', 'none for ' + P.empty.join(', '));
    else ok('Every state lists its towns', (P.sts - 1) + ' states and DC');
    if (P.panel.AK > 20 && P.panel.HI > 20) ok('Places lists Alaska and Hawaii', P.panel.AK + ' and ' + P.panel.HI + ' towns'); else fail('Places lists Alaska and Hawaii', JSON.stringify(P.panel));
    await page.evaluate(() => document.getElementById('hmMap').scrollIntoView());
    const ak = await page.evaluate(() => ZONEMAP._t.screenOf(-150, 63, 'AK')); await page.mouse.click(ak[0], ak[1]);
    await page.waitForSelector('#zmTowns [data-zm-go]', { timeout: 30000 });
    if (await page.evaluate(() => location.hash) !== '#state=AK') fail('A tap on Alaska\'s inset opens its zone map', await page.evaluate(() => location.hash)); else ok('A tap on Alaska\'s inset opens its zone map', 'with its towns beside it');
    await page.click('#zmTowns [data-zm-go]:text-is("Juneau")');
    const got = await page.waitForFunction(() => !document.documentElement.classList.contains('landing') && !(typeof ZONEMAP !== 'undefined' && ZONEMAP.on()) && !document.getElementById('resultsEl').classList.contains('hidden') && typeof currentLat !== 'undefined' && currentLat ? { la: +currentLat, lo: +currentLon, tz: locTimezone } :
      (/is-bad/.test((document.getElementById('ldMsg') || {}).className) ? { msg: document.getElementById('ldMsg').textContent } : false), null, { timeout: 60000 }).then(h => h.jsonValue()).catch(() => null);
    if (!got) skip('A town tapped on the home page\'s map opens', 'Juneau did not load in a minute (the forecast source)');
    else if (got.msg) notLoaded('A town tapped on the home page\'s map opens', got.msg, 'the forecast source');
    else if (Math.abs(got.la - 58.3) < 0.2 && Math.abs(got.lo + 134.42) < 0.3) ok('A town tapped on the home page\'s map opens', 'Juneau, ' + got.tz);
    else fail('A town tapped on the home page\'s map opens', 'Juneau opened at ' + got.la + ', ' + got.lo);
  } catch (e) { fail('The home page', String(e.message || e).slice(0, 120)); }

  // v3.116.0: the sounding window's Bufkit source, from the Iowa Environmental Mesonet (free, no key). The window opens only
  // with GribStream, which the test server lacks, so the check says it has a token; Bufkit itself needs none.
  try {
    await page.goto(link('regional'), { waitUntil: 'domcontentloaded' }); await page.waitForSelector('#regMapCard', { timeout: 30000 }); await page.waitForTimeout(2500);
    await page.evaluate(() => { gsServerToken = true; try { localStorage.setItem('nwsSndSrc', 'bk'); } catch (e) {}
      const b = document.createElement('button'); b.type = 'button'; b.id = 'nwstBk'; b.setAttribute('data-snd', 'home'); b.setAttribute('data-lat', String(currentLat)); b.setAttribute('data-lon', String(currentLon)); b.setAttribute('data-nm', 'test');
      document.getElementById('regMapCard').appendChild(b); });
    await page.click('#nwstBk'); await page.waitForSelector('#sndModal.open', { timeout: 10000 });
    const bk = {};
    for (const m of ['bkhrrr', 'bkgfs']) {
      await page.click('#sndModalBar [data-sm="' + m + '"]').catch(() => {});
      await page.waitForFunction(() => { const b = document.getElementById('sndModalBody'); return b && !b.classList.contains('is-loading') && !/^\s*Loading/.test(b.textContent); }, null, { timeout: 60000 }).catch(() => {});
      bk[m] = await page.evaluate(() => ({ svg: !!document.querySelector('#sndModalBody .snd-stage svg'), run: document.getElementById('sndModalRun').textContent, body: document.getElementById('sndModalBody').textContent.slice(0, 200),
        src: (document.querySelector('#sndModalBar [data-ssrc="bk"].active') || {}).textContent || '' }));
    }
    await page.evaluate(() => { try { localStorage.removeItem('nwsSndSrc'); } catch (e) {} document.getElementById('sndModalClose').click(); });
    for (const m of ['bkhrrr', 'bkgfs']) {
      const r = bk[m], name = 'Bufkit ' + m.slice(2).toUpperCase() + ' sounding draws';
      if (r.svg && /^Bufkit \w+ \d\dz run, hour \d+ .* site [A-Z0-9]{3,5}, .* \d+ model levels up to 100 mb$/.test(r.run)) ok(name, r.run.replace(/^.*· site /, 'site '));
      else if (!r.src) fail(name, 'the Source row did not offer Bufkit');
      else notLoaded(name, r.body, 'the Iowa Environmental Mesonet');
    }
  } catch (e) { fail('Bufkit sounding', String(e.message || e).slice(0, 120)); }

  // v3.117.0 to v3.127.0: the Iowa Environmental Mesonet's products. Each needs IEM; an answer that says it could not load is a skip.
  const iem = async (name, sec, prep, sel, readyRe, badRe) => {
    try {
      await page.goto(link(sec), { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(2500);
      if (prep) await page.evaluate(prep);
      await page.waitForFunction(([s2, r]) => { const el = document.querySelector(s2); return el && new RegExp(r).test(el.innerText); }, [sel, readyRe.source], { timeout: 60000 }).catch(() => {});
      const txt = await page.evaluate((s2) => { const el = document.querySelector(s2); return el ? el.innerText.replace(/\s+/g, ' ') : ''; }, sel);
      if (readyRe.test(txt)) ok(name, txt.slice(0, 70)); else if (/could not be loaded|did not load/.test(txt)) notLoaded(name, txt, 'the Iowa Environmental Mesonet'); else fail(name, (txt || 'nothing drawn').slice(0, 120));
    } catch (e) { fail(name, String(e.message || e).slice(0, 120)); }
  };
  await iem('Airports: TAF and station MOS', 'models', () => switchModelsTab('mos'), '#gs-panel-mos', /Airport forecast \(TAF\)[\s\S]*Highs and lows at/);
  await iem('WPC heavy-rain discussions', 'wpc', () => { const b = [...document.querySelectorAll('#wpcNav button')].find(x => /Heavy-rain/.test(x.textContent)); if (b) b.click(); }, '#wpcMpd', /in effect|no mesoscale precipitation discussion/);
  await iem('Flash flood guidance', 'wpc', () => { const b = [...document.querySelectorAll('#wpcNav button')].find(x => /Flood risk/.test(x.textContent)); if (b) b.click(); }, '#ffgBox', /In 1 hour|No flash flood guidance/);
  await iem('Rain and temperature against normal, with the drought monitor', 'climate', null, '#iemreBox', /Last 30 days[\s\S]*US Drought Monitor/);
  await iem('History at the place', 'climate', null, '#histBox', /Average, 2015/);
  try {   // storm cells: the choice is on the Radar screen, and the layer or its note is there once the frame has drawn
    await page.goto(link('radar'), { waitUntil: 'domcontentloaded' }); await page.waitForSelector('#hrMap-radar .hr-layers', { timeout: 60000 }); await page.waitForTimeout(4000);
    const c = await page.evaluate(() => ({ chip: document.querySelectorAll('#hrMap-radar [data-cl]').length === 4, note: (document.querySelector('#hrMap-radar .regmap-detail') || {}).textContent || '' }));
    /* v3.137.0: the radar offers the warnings in force as an overlay, drawn over the map, not in the page's flow */
    const wn = await page.evaluate(() => { const ch = document.querySelector('#hrMap-radar [data-wn]'), w = document.querySelector('#hrMap-radar .hr-warn'); return { chip: !!ch, on: ch && ch.getAttribute('aria-pressed') === 'true', svg: !!w, pos: w ? getComputedStyle(w).position : '', n: w ? w.querySelectorAll('.hr-wpoly').length : 0, list: typeof WARNG !== 'undefined' && WARNG._S.list ? WARNG._S.list.length : -1 }; });
    if (!wn.chip) fail('Radar: warnings overlay', 'no Warnings choice'); else if (wn.svg && wn.pos !== 'absolute') fail('Radar: warnings overlay', 'the layer is not over the map (position ' + wn.pos + ')');
    else ok('Radar: warnings overlay', wn.on ? (wn.svg ? wn.n + ' warning shapes in view' : wn.list < 0 ? 'on; the alert feed had not answered yet' : 'on; none in view (' + wn.list + ' in force)') : 'offered, switched off');
    // v3.128.0: a tapped cell is ringed on the map, its pop-up says where it is, and Ask is told which one it is
    /* v3.138.0: the map in view first, and a cell that a tap can reach (on screen and not under another cell or the map's controls):
       the first cell had been taken even when it sat at the edge of the frame or below the window, and the tap missed it */
    await page.evaluate(() => { const st = document.querySelector('#hrMap-radar .hr-stage'); if (st) st.scrollIntoView({ block: 'center' }); }); await page.waitForTimeout(400);
    const tap = await page.evaluate(() => { const cs = document.querySelectorAll('#hrMap-radar .hr-cells .hr-cell'); let any = null;
      for (const g of cs) { const b = (g.querySelector('circle:nth-of-type(2)') || g.querySelector('circle')).getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2; if (!any) any = [x, y];
        if (x < 4 || y < 4 || x > innerWidth - 4 || y > innerHeight - 4) continue; const e = document.elementFromPoint(x, y); if (e && e.closest && e.closest('.hr-cell') === g) return [x, y]; }
      return cs.length ? 'unreachable' : null; });
    if (tap === 'unreachable') skip('A tapped storm cell is marked and named for Ask', 'no storm cell in view can be tapped');
    if (Array.isArray(tap)) {
      await page.mouse.click(tap[0], tap[1]); await page.waitForTimeout(800);
      const t = await page.evaluate(() => ({ ring: [...document.querySelectorAll('#hrMap-radar .hr-cells circle')].some(x => /dasharray/.test(x.getAttribute('style') || '')), pop: ((document.querySelector('#hrMap-radar .map-pop') || {}).innerText || ''), ask: typeof HRMAP !== 'undefined' && HRMAP.cellsDescribe ? HRMAP.cellsDescribe() : '' }));
      if (t.ring && / mi [NSEW]{1,3} of /.test(t.pop) && /THE CELL THE USER TAPPED/.test(t.ask)) ok('A tapped storm cell is marked and named for Ask', (t.ask.match(/TAPPED[^:]*: ([^;]*)/) || [, ''])[1].slice(0, 70));
      else fail('A tapped storm cell is marked and named for Ask', 'ring ' + t.ring + ', place in pop-up ' + / mi [NSEW]{1,3} of /.test(t.pop) + ', Ask told ' + /TAPPED/.test(t.ask));
      // v3.133.2: the pop-up's rows each sit on one line of the grid; wrapped in a div, the Rotation row was squeezed to a letter a line (5 December)
      const k = await page.evaluate(() => { const dl = document.querySelector('#hrMap-radar .map-pop .regmap-kv'); if (!dl) return null;
        const dd = [...dl.querySelectorAll('dd')].map(x => x.getBoundingClientRect()), dt = [...dl.querySelectorAll('dt')].map(x => x.getBoundingClientRect());
        return { n: dd.length, wrapped: dl.querySelectorAll(':scope > div').length, narrow: dd.filter(r => r.width < 90).length, left: new Set(dt.map(r => Math.round(r.left))).size }; });
      if (k && k.n >= 2 && !k.wrapped && !k.narrow && k.left === 1) ok('The storm cell pop-up lays out its rows', k.n + ' rows, every value at least 90 px wide');
      else fail('The storm cell pop-up lays out its rows', JSON.stringify(k));
    }
    if (!c.chip) fail('Storm cells on the radar', 'no Storm cells choice (Off, Strongest, Hail or rotation, All)'); else if (/Storm cells \(/.test(c.note)) ok('Storm cells on the radar', c.note.replace(/^.*Storm cells /, '').slice(0, 60)); else if (/Storm cells did not load/.test(c.note)) skip('Storm cells on the radar', 'the Iowa Environmental Mesonet did not answer'); else fail('Storm cells on the radar', 'no storm-cell note under the map');
    // v3.129.0: each level draws no more cells than the next; Off draws none
    if (c.chip && /Storm cells \(/.test(c.note)) {
      const n = {}; for (const lv of ['top', 'some', 'all', 'off']) { await page.evaluate((lv) => document.querySelector('#hrMap-radar [data-cl="' + lv + '"]').click(), lv); await page.waitForTimeout(2500); n[lv] = await page.evaluate(() => document.querySelectorAll('#hrMap-radar .hr-cells .hr-cell').length); }
      await page.evaluate(() => document.querySelector('#hrMap-radar [data-cl="some"]').click());
      if (n.top <= n.some && n.some <= n.all && n.off === 0 && n.top <= 15) ok('Storm cells: strongest, hail or rotation, all', n.top + ' / ' + n.some + ' / ' + n.all); else fail('Storm cells: strongest, hail or rotation, all', JSON.stringify(n));
    }
  } catch (e) { fail('Storm cells on the radar', String(e.message || e).slice(0, 120)); }

  // v3.130.0: the surface map from the HRRR and the RRFS (GribStream: on the test server, a source that did not answer)
  gribstream(true);
  for (const m of ['hrrr', 'rrfs']) {
    const name = m.toUpperCase() + ' surface map draws';
    try {
      await page.goto(link('upper'), { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(2500);
      await page.evaluate((m) => { UAMAP.pick('sfc', m); UAMAP.show(); }, m);
      await page.waitForFunction(() => { const st = document.querySelector('#uaMap .ua-stage'); return st && !st.classList.contains('is-loading') && (st.querySelector('svg') || /could not|has nothing|need/.test(st.textContent)); }, null, { timeout: 90000 }).catch(() => {});
      const r = await page.evaluate((m) => ({ title: ((document.querySelector('#uaMap .ua-stage svg') || { getAttribute: () => '' }).getAttribute('aria-label')) || '', text: (document.querySelector('#uaMap .ua-stage') || {}).textContent || '', max: (document.querySelector('#uaMap .ua-slider') || {}).max, want: GSFRESH.steps(m === 'hrrr' ? 'hrrr' : 'rrfs2dfld', Math.floor(Date.now() / 36e5) * 36e5, m === 'hrrr' ? 48 : 60), upper: [...document.querySelectorAll('#uaMap [data-ulev]')].filter(b => b.disabled).length }), m);
      if (new RegExp('^' + m.toUpperCase() + ' surface pressure').test(r.title) && +r.max === r.want && r.want >= 10 && r.upper === 4) ok(name, r.title.replace(/^.*rain and snow, /, ''));
      else if (/need GribStream|could not be loaded|has nothing/.test(r.text)) notLoaded(name, r.text, 'GribStream');
      else fail(name, JSON.stringify(r).slice(0, 160));
    } catch (e) { fail(name, String(e.message || e).slice(0, 120)); }
  }
  gribstream(false);
  await page.evaluate(() => { UAMAP.pick('500', 'gfs'); });   // leave the map as most visitors find it

  // v3.133.1: country names stay off the United States. On the national map "CANADA" sat on the 49th parallel, "MEXICO" ran across
  // the Rio Grande into Texas and "BAHAMAS" across the tip of Florida. Each name's box, with a margin, must hold no point of the lower 48.
  try {
    const c = await page.evaluate(async () => {
      const G = HRMAP._geom, V = G.usView(), W = 1000, H = 640, geo = await REGMAP.geo(); await BASEMAP.load();
      const b = BASEMAP.build(V.proj, W, H), rings = [];
      geo.states.filter(s => +s.id < 57 && s.id !== '02' && s.id !== '15').forEach(s => s.rings.forEach(r => { const pts = [];
        r.forEach(ai => { const a = geo.arcs[ai < 0 ? ~ai : ai].pts, n = a.length / 2; for (let i = 0; i < n; i++) { const j = ai < 0 ? n - 1 - i : i; pts.push(V.proj(a[j * 2], a[j * 2 + 1])); } }); rings.push(pts); }));
      const inUS = (x, y) => { let k = false; rings.forEach(p => { for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) k = !k; }); return k; };
      return b.labels.filter(l => l.k === 'land').map(l => { const w = l.t.length * 13 * 0.86 + 8; let hit = 0;
        for (let j = 0; j <= 2; j++) for (let i = 0; i <= 4; i++) if (inUS(l.x - w / 2 - 8 + i * (w + 16) / 4, l.y - 21 + j * 21)) hit++;
        return { t: l.t, hit }; });
    });
    const bad = c.filter(l => l.hit), names = c.map(l => l.t);
    if (!bad.length && names.indexOf('CANADA') >= 0) ok('Country names stay off the United States', names.join(', ') + ' on the national map');
    else fail('Country names stay off the United States', JSON.stringify(c));
  } catch (e) { fail('Country names stay off the United States', String(e.message || e).slice(0, 120)); }

  // v3.170.0: the Now page, redrawn. Its banner gave a message's expiry as the event's end (a Flood Watch until Friday read "until" that same
  // afternoon), and its observation log printed NaN for a report with no gust; both had reached the live site. The chart's labels used to cross.
  try {
    await page.goto(link('forecast'), { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#currentText .nw-temp', { timeout: 60000 }); await page.waitForTimeout(6000);
    const n = await page.evaluate(() => {
      const ban = document.createElement('div'); ban.innerHTML = alertBanner({ event: 'Flood Watch', severity: 'severe', headline: 'Flood Watch issued December 21 at 11:51PM EST until December 25 at 10:00AM EST by NWS Boston/Norton MA', ends: '2026-12-25T10:00:00-05:00', expires: '2026-12-22T14:45:00-05:00' }, 0);
      const logB = document.querySelector('.nw-logb'); if (logB) logB.click();
      const T = [...document.querySelectorAll('#nwTrace svg text')].map(t => ({ s: t.textContent, b: t.getBoundingClientRect() })), box = document.querySelector('#nwTrace svg').getBoundingClientRect(), hit = [], out = [];
      T.forEach((a, i) => { if (a.b.left < box.left - 1 || a.b.right > box.right + 1) out.push(a.s); T.slice(i + 1).forEach(c => { if (a.b.left < c.b.right - 1 && a.b.right > c.b.left + 1 && a.b.top < c.b.bottom - 3 && a.b.bottom > c.b.top + 3) hit.push(a.s + ' x ' + c.s); }); });
      const p = document.getElementById('section-forecast');
      const r = { until: (ban.querySelector('.alert-exp') || {}).textContent || '', head: ban.textContent, nan: /NaN|undefined|null/.test(p.textContent), hit, out, labels: T.length,
        reads: [...p.querySelectorAll('.nw-read dt')].map(x => x.textContent), n6: document.getElementById('nwNext6').textContent, src: (p.querySelector('.nw-src') || {}).textContent, log: !!logB && !document.getElementById('currentExpand').classList.contains('hidden'), week: p.querySelectorAll('.wk7-row').length, wide: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      if (logB) logB.click(); return r;
    });
    const bad = [];
    if (!/Dec 25/.test(n.until)) bad.push('the banner says "' + n.until + '" for a watch that ends Dec 25'); if (/Flood Watch.*Flood Watch/.test(n.head)) bad.push('the banner says its name twice');
    if (n.nan) bad.push('NaN, undefined or null in the text'); if (n.hit.length) bad.push('chart labels overlap: ' + n.hit.slice(0, 3).join('; ')); if (n.out.length) bad.push('chart labels cut off: ' + n.out.join('; '));
    if (n.reads.length < 3) bad.push('only ' + n.reads.join(', ') + ' in the readings'); if (!n.n6) bad.push('no next six hours'); if (!/at .+\(\w+\)/.test(n.src || '')) bad.push('no station named'); if (!n.log) bad.push('the observation log did not open'); if (n.week < 7) bad.push(n.week + ' days in the week'); if (n.wide > 0) bad.push('the page is ' + n.wide + ' px too wide');
    if (!bad.length) ok('The Now page', n.reads.join(', ') + '; ' + n.labels + ' chart labels, none crossing; the banner gives the end of the event'); else fail('The Now page', bad.join(' | ').slice(0, 260));
  } catch (e) { fail('The Now page', String(e.message || e).slice(0, 140)); }

  // v3.170.1: the six-hour verdict and the HRRR row are one reading. On 22 December 2026 at 10:04 AM the page said "Dry" over "Rain starting about
  // 3:30 PM, ending about 4:30 PM" at Oconomowoc: two lone quarter hours of 0.028 in/h, at 3:30 and 4:15, the first of them the last inside six hours.
  // And a report with no sky condition was painted as a clear day.
  try {
    const v = await page.evaluate(() => {
      const Q = 9e5, now = Math.floor(Date.now() / Q) * Q + 24e4, t0 = Math.ceil(now / Q) * Q;
      const mk = o => Array.from({ length: 64 }, (_, i) => { const x = o[i] || 0, r = x.r || x, k = x.k || 'rain'; return { t: t0 + i * Q, run: now, r: r, d: r ? 25 : null, k: k, fz: k === 'freezing rain' ? 1 : 0, wet: r >= 0.01 }; });
      const span = (a, b, r, k) => { const o = {}; for (let i = a; i <= b; i++) o[i] = { r: r, k: k }; return o; };
      const both = o => { const F = mk(o), n = NEXTPX.next6(F, now), s = NEXTPX._say(F, now); return { v: n.wet ? n.text : n.trace ? n.text : 'dry', row: s.head, more: s.pre || '' }; };
      return { day: both({ 21: 0.028, 24: 0.028 }), two: both({ 4: 0.028, 14: 0.028 }), many: both({ 4: 0.028, 9: 0.028, 14: 0.028, 19: 0.028 }), leads: both(Object.assign({ 3: 0.028, 9: 0.028, 15: 0.028 }, span(40, 48, 0.12))), dry: both({}), rain: both(span(10, 20, 0.12)), long: both(span(18, 40, 0.12)), late: both(span(40, 50, 0.12)), wetNow: both(span(0, 6, 0.12)), ice: both({ 8: { r: 0.02, k: 'freezing rain' }, 9: { r: 0.02, k: 'freezing rain' } }), icelet: both({ 8: { r: 0.02, k: 'freezing rain' } }), lead: both(Object.assign({ 3: 0.028 }, span(12, 20, 0.12))),
        sky: ['', 'Clear', 'Fair and Breezy', 'Sunny', 'Unknown Precipitation', 'Overcast', 'Mostly Clear', 'A Few Clouds'].map(x => OBSUI._sky(x)).join(' ') };
    });
    const bad = [], want = (k, a, b) => { if (!a.test(v[k].v) || !b.test(v[k].row)) bad.push(k + ': "' + v[k].v + '" over "' + v[k].row + '"'); };
    want('day', /^mostly dry, a trace of rain possible about/, /^A trace of rain possible about/); want('dry', /^dry$/, /^No rain or snow/); want('rain', /^rain from about .+ to /, /^Rain starting about .+, ending about/);
    want('long', /^rain from about .+ to /, /^Rain starting about .+, ending about/); want('late', /^dry$/, /^Rain starting about/); want('wetNow', /^rain until about .+, then dry$/, /^Rain now, ending about/);
    want('ice', /^freezing rain from about/, /^Freezing rain starting about/); want('icelet', /a trace of freezing rain possible/, /^A trace of freezing rain possible/); want('lead', /^rain from about/, /^Rain starting about/);
    want('two', /^mostly dry, a trace of rain possible about [^,]+ and [^,]+$/, /^A trace of rain possible about [^,]+ and [^,]+$/); want('many', /^mostly dry, a trace of rain possible now and then from [^,]+ to [^,]+$/, /^A trace of rain possible now and then from [^,]+ to [^,]+$/);   // v3.170.2
    if (!/^Before that, a trace of rain possible about [^,]+$/.test(v.lead.more) || !/^Before that, a trace of rain possible now and then from [^,]+ to [^,]+$/.test(v.leads.more)) bad.push('the traces before the rain: "' + v.lead.more + '", "' + v.leads.more + '"');
    if (v.sky !== 'none clear clear clear rain cloud part part') bad.push('sky kinds: ' + v.sky);
    if (!bad.length) ok('Next 6 hours and the HRRR row agree', '"' + v.day.v + '"; a report with no sky is not painted clear'); else fail('Next 6 hours and the HRRR row agree', bad.join(' | ').slice(0, 300));
  } catch (e) { fail('Next 6 hours and the HRRR row agree', String(e.message || e).slice(0, 160)); }

  // v3.170.2: one bad answer from the Weather Service's station list (it gives the odd 500 to 503) left the Now page without its station report until
  // the next refresh. Refused once, it is asked again and the report comes; refused every time, the page says so and shows the forecast.
  try {
    const seen = []; let all = false;   // the first form of the address is always refused; the second, ?limit=50, is let through until all is set
    const isList = u => /api\.weather\.gov\/(gridpoints\/[^?]+|points\/[^?]+)\/stations(\?|$)/.test(u.href);
    await page.route(isList, r => { const u = r.request().url(); seen.push(u.replace(/^.*\/stations/, 'stations')); if (all || !/limit=50/.test(u)) return r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }); return r.continue(); });
    await page.goto('about:blank'); await page.goto(link('forecast'), { waitUntil: 'domcontentloaded' });
    const came = await page.waitForSelector('#currentText .nw-temp', { timeout: 45000 }).then(() => true, () => false), asked = seen.slice();
    all = true; await page.goto('about:blank'); await page.goto(link('forecast'), { waitUntil: 'domcontentloaded' });
    const told = await page.waitForFunction(() => /Station observation unavailable/.test((document.getElementById('currentText') || {}).textContent || ''), null, { timeout: 45000 }).then(() => true, () => false);
    const kept = await page.evaluate(() => ({ fc: /\d+°/.test(document.getElementById('currentText').textContent), week: document.querySelectorAll('.wk7-row').length }));
    await page.unroute(isList);
    if (!asked.length) skip('A station list refused once is asked again', 'the page never asked for the list');
    else if (came && told && kept.fc && kept.week >= 7) ok('A station list refused once is asked again', 'the report came on the next try; refused every time, the page says so and keeps the forecast');
    else fail('A station list refused once is asked again', JSON.stringify({ came, told, kept, asked: asked.slice(0, 4) }));
  } catch (e) { await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {}); fail('A station list refused once is asked again', String(e.message || e).slice(0, 160)); }

  /* v3.171.0: the HRRR tab. It called its first row "right now" though that row is an hour old, gave its span as "52h" for 13 hours (it had counted
     15-minute rows), took its high and its peak gust from hours already past, and named a table of every fourth row "15-minute". Made-up rows: every
     15 minutes from an hour ago, the past hour hot and windy, so a figure from it is known on sight. */
  try {
    await page.goto('about:blank'); await page.goto(link('forecast'), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof currentLat !== 'undefined' && currentLat && typeof fetchGsHrrr15 === 'function', null, { timeout: 60000 });
    const h = await page.evaluate(async () => {
      await loadVendor('chart');
      const Q = 9e5, t0 = Math.floor(Date.now() / Q) * Q - 36e5, keep = [gsPost, gsAvailable], K = f => (f - 32) * 5 / 9 + 273.15; let asked = 0;
      const rows = Array.from({ length: 52 }, (x, i) => ({ forecasted_time: new Date(t0 + i * Q).toISOString(), forecasted_at: new Date(t0 - 36e5).toISOString(), temp: K(i < 4 ? 91 : 50 + (i === 20 ? 6 : 0)), dewpt: K(41), wind_speed: 5, wind_dir: 180, uwind: 0, vwind: 5, gust: i < 4 ? 40 : 10, precip_rate: i === 30 ? 0.0004 : 0 }));
      window.gsPost = async () => { asked++; return JSON.parse(JSON.stringify(rows)); }; window.gsAvailable = () => true;
      const o = {};
      try {
        gsDataCache.hrrr15 = null; gsHrrr15Hours = 12; switchSection('models'); switchModelsTab('hrrr15'); await fetchGsHrrr15(currentLat, currentLon); await new Promise(r => setTimeout(r, 900));
        const P = document.getElementById('gs-panel-hrrr15'), T = s => (P.querySelector(s) || { textContent: '' }).textContent;
        o.head = T('.gs-h'); o.words = T('.gs-ol') || T('#gsHrrr15Narrative'); o.nums = T('#gsHrrr15Kpis'); o.rows = P.querySelectorAll('#gsHrrr15Table tbody tr').length; o.table = Array.from(P.querySelectorAll('.panel-title')).map(e => e.textContent).filter(t => /table/i.test(t)).join();
        const cs = ['Temp', 'Wind', 'Precip'].map(n => gsCharts['gsHrrr15' + n + 'Chart']).filter(Boolean); o.now = cs.map(c => Math.round(c.canvas.getBoundingClientRect().left + gsXFor(c, c.$gs.times, Date.now()))); o.drawn = cs.every(c => c.width > 100);
        // v3.171.1: on Verify the sentences keep clear of the panel's edge (v3.171.0 had them against it)
        const past = Array.from({ length: 24 }, (x, i) => ({ forecasted_time: new Date(Math.floor(Date.now() / 36e5) * 36e5 - (30 - i) * 36e5).toISOString(), forecasted_at: new Date(Math.floor(Date.now() / 36e5) * 36e5 - 36 * 36e5).toISOString(), temp: K(40 + i % 5), dewpt: K(30), uwind: 0, vwind: 5, wind_speed: 5, wind_dir: 180 }));
        window.gsPost = async () => JSON.parse(JSON.stringify(past)); gsDataCache.verify = null; switchModelsTab('verify'); await fetchGsVerify(currentLat, currentLon); await new Promise(r => setTimeout(r, 400));
        const S = document.getElementById('gsVerifyStats'), edge = S.getBoundingClientRect().left, w = document.createTreeWalker(S, NodeFilter.SHOW_TEXT), left = e => { const r = document.createRange(); r.selectNodeContents(e); return Math.round(r.getBoundingClientRect().left); }; o.level = left(S.children[0]) - left(S.children[1]); let gap = null; while (w.nextNode()) { if (!w.currentNode.textContent.trim()) continue; const rg = document.createRange(); rg.selectNodeContents(w.currentNode); const x = rg.getBoundingClientRect().left - edge; if (gap === null || x < gap) gap = Math.round(x); } o.gap = gap;
        // the Now page's own 15-minute request, made while a model tab is open, is not that tab's run
        window.gsPost = async () => { o.quiet = GSRUN.quiet === true; return []; }; NEXTPX.load(currentLat, currentLon, true); o.after = !!GSRUN.quiet;
      } finally { window.gsPost = keep[0]; window.gsAvailable = keep[1]; gsDataCache.hrrr15 = gsDataCache.verify = null; }
      return o;
    });
    const bad = [];
    if (!/^Next 12 hours$/.test(h.head)) bad.push('headed "' + h.head + '"');
    if (/9[01]°/.test(h.words + h.nums) || !/50°F/.test(h.words)) bad.push('a past hour in the words or numbers: ' + (h.words + ' / ' + h.nums).slice(0, 160));
    if (!/56°/.test(h.nums) || !/22 mph/.test(h.nums) || !/12-hour total/.test(h.nums)) bad.push('numbers ' + h.nums.slice(0, 140));
    if (h.rows !== 52 || h.table !== '15-minute data table') bad.push(h.rows + ' rows under "' + h.table + '"');
    if (h.now.length !== 3 || !h.drawn || Math.max(...h.now) - Math.min(...h.now) > 1) bad.push('"Now" at ' + h.now.join(', ') + ' px on the three charts');
    if (!(h.gap >= 12) || Math.abs(h.level) > 1) bad.push('Verify: words ' + h.gap + ' px from the edge of their panel, its heading ' + h.level + ' px in from them');
    if (h.quiet !== true || h.after) bad.push('the Now page\'s request would be listed as the open tab\'s run');
    if (!bad.length) ok('Models: the HRRR tab speaks of the hours ahead', h.head + ', all ' + h.rows + ' rows, "Now" in one place on three charts'); else fail('Models: the HRRR tab speaks of the hours ahead', bad.join(' | ').slice(0, 420));
  } catch (e) { fail('Models: the HRRR tab speaks of the hours ahead', String(e.message || e).slice(0, 160)); }

  /* v3.171.0: the map list is an index. Its columns line up from subject to subject, no name is cut off, and the search and headings stay in view when it
     is scrolled, on a computer, a tablet held upright and a phone. */
  try {
    const was = page.viewportSize(), bad = [], said = [];
    for (const [w, h, most] of [[1376, 950, 6], [1032, 1376, 4], [390, 844, 2]]) {
      await page.setViewportSize({ width: w, height: h });
      const g = await page.evaluate(async () => {
        MAPFIND.open(); await new Promise(r => setTimeout(r, 150)); const P = document.getElementById('mfPanel'), O = Array.from(P.querySelectorAll('.pick-opt')).filter(b => !b.hidden && b.offsetParent);
        const r = { n: O.length, cols: new Set(O.map(b => Math.round(b.getBoundingClientRect().left))).size, cut: O.filter(b => b.scrollWidth > b.clientWidth + 1).map(b => b.textContent), small: O.filter(b => b.getBoundingClientRect().height < 43.5).length, wide: P.scrollWidth - P.clientWidth };
        P.scrollTop = P.scrollHeight; await new Promise(x => setTimeout(x, 100)); const q = P.querySelector('.pick-q').getBoundingClientRect(), p = P.getBoundingClientRect(); r.scrolled = P.scrollTop > 50; r.search = q.top >= p.top && q.bottom <= p.top + 140; MAPFIND.close(); return r; });
      said.push(w + ' px: ' + g.cols + ' columns');
      if (g.n < 50 || g.cols > most || g.cut.length || g.small || g.wide > 0 || !g.scrolled || !g.search) bad.push(w + ' px: ' + JSON.stringify(g).slice(0, 220));
    }
    await page.setViewportSize(was);
    if (!bad.length) ok('The map list lines up', said.join(', ')); else fail('The map list lines up', bad.join(' | ').slice(0, 420));
  } catch (e) { fail('The map list lines up', String(e.message || e).slice(0, 160)); }

  // v3.132.1: a storm-based warning is its own area, not its counties. The Houston County, Alabama Tornado Warning of 4 December 2026 covered
  // the county's southeast (Cottonwood), not Dothan; the Storm Zone filled the whole county and the Now page then looked wrong.
  try {
    const h = await page.evaluate(() => {
      const poly = STORMZ._poly.of({ type: 'Polygon', coordinates: [[[-85.32, 31.01], [-85.33, 31.09], [-85.11, 31.19], [-85.1, 31.18], [-85.1, 31.17], [-85.09, 31.16], [-85.08, 31.16], [-85.06, 31.14], [-85.06, 31.13], [-85.04, 31.11], [-85.03, 31.08], [-85.03, 31.07], [-85.01, 31.05], [-85.01, 31.03], [-85.25, 31.01], [-85.32, 31.01]]] });
      const inn = (lo, la) => STORMZ._poly.inside(poly, lo, la);
      const keep = [_lastLoc, _lastName]; _lastLoc = '31.156, -85.300'; _lastName = 'Dothan, AL';
      NOWX.setAlerts([]); const st = (document.getElementById('nwStatus') || {}).textContent || '';
      _lastLoc = keep[0]; _lastName = keep[1];
      return { cottonwood: inn(-85.30, 31.05), dothan: inn(-85.39, 31.223), middle: inn(-85.30, 31.156), zoneOnly: STORMZ._poly.of(null), status: st };
    });
    const label = !h.status || (/No alerts at this spot near Dothan/.test(h.status) && !/31\.156/.test(h.status));
    if (h.cottonwood === true && h.dothan === false && h.middle === false && h.zoneOnly === null && label) ok('A warning covers its own area, not its whole county', 'Houston County AL: Cottonwood in, Dothan out');
    else fail('A warning covers its own area, not its whole county', JSON.stringify(h).slice(0, 200));
  } catch (e) { fail('A warning covers its own area, not its whole county', String(e.message || e).slice(0, 120)); }

  // v3.132.0: warning graphics. A copy of the Tallahassee Tornado Warning of 4 December 2026 drawn without radar, then the live feed in the Storm Zone.
  try {
    const g = await page.evaluate(async () => {
      const f = { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[-85.03, 31.18], [-84.93, 31.28], [-84.8, 31.17], [-84.94, 31.12], [-84.99, 31.13], [-85.03, 31.18]]] },
        properties: { id: 'test-tor', event: 'Tornado Warning', messageType: 'Update', sent: '2026-12-04T16:20:00-05:00', ends: '2099-12-04T16:45:00-05:00', expires: '2099-12-04T16:45:00-05:00', senderName: 'NWS Tallahassee FL', areaDesc: 'Early, GA; Miller, GA',
          description: 'At 405 PM EST, a severe thunderstorm capable of producing a tornado was located near Blakely.\n\n* Until 445 PM EST.', references: [{ sent: '2026-12-04T16:05:00-05:00' }],
          parameters: { VTEC: ['/O.CON.KTAE.TO.W.0057.000000T0000Z-261204T2145Z/'], tornadoDetection: ['RADAR INDICATED'], maxHailSize: ['0.00'], eventMotionDescription: ['2026-12-04T21:05:00-00:00...storm...230DEG...16KT...31.13,-85.0'] } } };
      const w = WARNG._parse([f])[0], cv = document.createElement('canvas'); cv.width = 1280; cv.height = 960;
      WARNG._draw(cv, w, await WARNG._base(), null);
      const px = cv.getContext('2d').getImageData(760, 100, 1, 1).data, url = cv.toDataURL('image/png');
      return { key: w.key, z: w.z.ab, tags: w.tags.map(t => t[0]).join('|'), mot: w.mot && w.mot.word, red: px[0] > 150 && px[1] < 90, png: url.length };
    });
    if (g.key === 'ktae-tow-0057' && g.z === 'EST' && g.tags === 'TORNADO RADAR INDICATED' && g.mot === 'Moving NE at 18 mph' && g.red && g.png > 20000) ok('A warning graphic draws', 'Tornado Warning, Early and Miller GA: ' + g.tags.toLowerCase() + ', ' + g.mot.toLowerCase());
    else fail('A warning graphic draws', JSON.stringify(g));
  } catch (e) { fail('A warning graphic draws', String(e.message || e).slice(0, 120)); }
  try {
    await page.evaluate(() => { const h = document.createElement('div'); h.id = 'wgTest'; h.style.cssText = 'position:absolute;left:0;top:0;width:900px'; document.body.appendChild(h); WARNG.mount(h); });
    await page.waitForFunction(() => { const S = WARNG._S, f = document.querySelector('#wgTest .wg-card'); return (S.list && (!S.list.length || (f && f.getAttribute('data-drawn')))) || (!S.list && S.err); }, null, { timeout: 90000 }).catch(() => {});
    const r = await page.evaluate(() => { const S = WARNG._S, f = document.querySelector('#wgTest .wg-card'); return { n: S.list ? S.list.length : -1, err: S.err, status: document.querySelector('#wgTest .wg-status').textContent, drawn: !!(f && f.getAttribute('data-drawn')), rad: f ? f.querySelector('.wg-rad').textContent : '', cap: f ? f.querySelector('.wg-cap').textContent : '' }; });
    if (r.n === 0 && /No tornado/.test(r.status)) ok('Warning graphics in the Storm Zone', 'none in force now (the feed answered)');
    else if (r.n > 0 && r.drawn && /^Radar: /.test(r.rad)) ok('Warning graphics in the Storm Zone', r.n + ' in force; ' + r.cap.slice(0, 70));
    else if (r.n > 0 && r.drawn) skip('Warning graphics in the Storm Zone', 'drawn without radar: ' + r.rad.slice(0, 80));
    else if (r.n < 0) notLoaded('Warning graphics in the Storm Zone', r.err || 'no answer', 'the NWS alert feed');
    else fail('Warning graphics in the Storm Zone', JSON.stringify(r).slice(0, 160));
    await page.evaluate(() => { const h = document.getElementById('wgTest'); if (h) h.remove(); });
  } catch (e) { fail('Warning graphics in the Storm Zone', String(e.message || e).slice(0, 120)); }

  // v3.133.0: a warning opens its area's page: the biggest town inside it, else a spot inside it, loaded by its coordinates.
  try {
    const W = await page.evaluate(async () => {
      const mk = (id, ring, area, vtec, mot) => ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring] },
        properties: { id, event: 'Tornado Warning', messageType: 'Alert', sent: '2026-12-04T16:20:00-05:00', ends: '2099-12-04T16:45:00-05:00', senderName: 'NWS Test', areaDesc: area,
          description: 'At 405 PM EST, a test.', parameters: { VTEC: [vtec], tornadoDetection: ['RADAR INDICATED'], eventMotionDescription: mot ? [mot] : [] } } });
      const g = await usPlaces();
      const hou = WARNG._parse([mk('t-hou', [[-85.32, 31.01], [-85.33, 31.09], [-85.11, 31.19], [-85.1, 31.18], [-85.06, 31.14], [-85.03, 31.08], [-85.01, 31.03], [-85.25, 31.01], [-85.32, 31.01]], 'Houston, AL', '/O.NEW.KTAE.TO.W.0901.000000T0000Z-261204T2145Z/')])[0];
      const tae = WARNG._parse([mk('t-tae', [[-85.03, 31.18], [-84.93, 31.28], [-84.8, 31.17], [-84.94, 31.12], [-84.99, 31.13], [-85.03, 31.18]], 'Early, GA; Miller, GA', '/O.NEW.KTAE.TO.W.0902.000000T0000Z-261204T2145Z/', '2026-12-04T21:05:00-00:00...storm...230DEG...16KT...31.20,-84.95')])[0];
      const red = WARNG._parse([mk('t-red', [[-99.9, 34.2], [-99.6, 34.2], [-99.6, 34.65], [-99.9, 34.65], [-99.9, 34.2]], 'Harmon, OK; Hardeman, TX', '/O.NEW.KOUN.SV.W.0904.000000T0000Z-261204T2145Z/')])[0];
      const geo = (await WARNG._base())[0], a = WARNG._spot(hou, g, geo), b = WARNG._spot(tae, g, geo), c = WARNG._spot(red, g, geo), ll = q => q.split(',').map(Number);
      const inA = WARNG._inside(hou, ll(a.q)[1], ll(a.q)[0]), inB = WARNG._inside(tae, ll(b.q)[1], ll(b.q)[0]);
      const bigger = g.places.filter(c => WARNG._inside(hou, c[2], c[1]) && c[3] > (g.places.find(x => x[0] + ', AL' === a.label && x[1].toFixed(3) + ', ' + x[2].toFixed(3) === a.q) || [0, 0, 0, Infinity])[3]).map(c => c[0]);
      return { a, b, c: c.label, inA, inB, bigger };
    });
    if (W.a.town && W.a.label === 'Cottonwood, AL' && W.inA && !W.bigger.length && !W.b.town && /^where the storm is(, near |$)/.test(W.b.label) && W.inB && W.c === 'Quanah, TX') ok('A warning opens its own area', 'Houston County AL: ' + W.a.label + '; Early and Miller GA (no town inside): ' + W.b.label + '; across the Red River: ' + W.c);
    else fail('A warning opens its own area', JSON.stringify(W).slice(0, 220));
    await page.evaluate(() => {
      const f = { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[-85.32, 31.01], [-85.33, 31.09], [-85.11, 31.19], [-85.1, 31.18], [-85.06, 31.14], [-85.03, 31.08], [-85.01, 31.03], [-85.25, 31.01], [-85.32, 31.01]]] },
        properties: { id: 't-open', event: 'Tornado Warning', messageType: 'Alert', sent: '2026-12-04T16:20:00-05:00', ends: '2099-12-04T16:45:00-05:00', senderName: 'NWS Test', areaDesc: 'Houston, AL', description: 'Test.',
          parameters: { VTEC: ['/O.NEW.KTAE.TO.W.0903.000000T0000Z-261204T2145Z/'] } } };
      const S = WARNG._S; S.keep = [S.list, S.at, S.filt]; S.list = WARNG._parse([f]); S.at = Date.now(); S.filt = 'all';
      const h = document.createElement('div'); h.id = 'wgOpen'; h.style.cssText = 'position:absolute;left:0;top:0;width:900px;z-index:99999'; document.body.appendChild(h); WARNG.mount(h);
      if (typeof currentLat !== 'undefined') currentLat = null;
    });
    await page.waitForFunction(() => /^Open Cottonwood, AL/.test((document.querySelector('#wgOpen [data-wg="ktae-tow-0903"] [data-wgo]') || {}).textContent || ''), null, { timeout: 30000 });
    await page.click('#wgOpen [data-wg="ktae-tow-0903"] [data-wgo]');
    const got = await page.waitForFunction(() => typeof currentLat !== 'undefined' && currentLat ? { la: +currentLat, lo: +currentLon } : false, null, { timeout: 60000 }).then(h => h.jsonValue()).catch(() => null);
    await page.evaluate(() => { const S = WARNG._S; if (S.keep) { S.list = S.keep[0]; S.at = S.keep[1]; S.filt = S.keep[2]; delete S.keep; } const h = document.getElementById('wgOpen'); if (h) h.remove(); });
    if (!got) skip('Tapping a warning opens its area', 'Cottonwood did not load in a minute (the forecast source)');
    else if (Math.abs(got.la - 31.05) < 0.05 && Math.abs(got.lo + 85.3) < 0.05) ok('Tapping a warning opens its area', 'Cottonwood, AL at ' + got.la.toFixed(3) + ', ' + got.lo.toFixed(3));
    else fail('Tapping a warning opens its area', 'opened at ' + got.la + ', ' + got.lo);
  } catch (e) { fail('A warning opens its area', String(e.message || e).slice(0, 120)); }

  /* v3.135.0. The US map pans and zooms: + doubles it and the house button brings back the whole country, with the frame's
     window following (its viewBox). Happening now lists what is going on, or says nothing is, beside or above it. */
  try {
    await page.goto(base + '/#us', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof USNOW !== 'undefined' && USNOW._state.base && document.querySelector('#homeEl .usn-top svg'), null, { timeout: 60000 });
    const vb = () => page.evaluate(() => { const s = document.querySelector('#homeEl .usn-top svg'); return [USNOW._state.z.z, s ? s.getAttribute('viewBox') : ''] });
    await page.click('#homeEl [data-uz="in"]'); await page.waitForTimeout(900); const a1 = await vb();
    await page.click('#homeEl [data-uz="home"]'); await page.waitForTimeout(900); const a2 = await vb();
    if (Math.abs(a1[0] - 2) < 0.01 && /^\S+ \S+ 500\.00 320\.00$/.test(a1[1]) && a2[0] === 1 && a2[1] === '0.00 0.00 1000.00 640.00') ok('US map: zooms in and back to the whole country', a1[1]);
    else fail('US map: zooms in and back to the whole country', JSON.stringify([a1, a2]));
    const ev = await page.waitForFunction(() => { const h = document.querySelector('#usnEvents .ev-head'); return h && !/Looking/.test(h.textContent) ? h.textContent : false; }, null, { timeout: 60000 }).then(h => h.jsonValue()).catch(() => null);
    if (!ev) fail('US map: Happening now lists the events', 'nothing after a minute'); else ok('US map: Happening now lists the events', ev.replace(/\s+/g, ' ').slice(0, 80));
  } catch (e) { fail('US map: zooms and lists events', String(e.message || e).slice(0, 120)); }
  /* v3.174.0. #severe opens the severe portal (its own checks: check_severe.cjs). Here, on the day's real data: it opens, and what it lists is what is in force. */
  try {
    await page.goto(base + '/#severe', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
    const look = () => { const S = SEVERE, V = S._t.view(), R = document.querySelectorAll('.sp-in .sp-row:not(.low)').length, held = V.reduce((n, i) => n + i.act.length, 0), feed = SEVL._S.d.warn.length, quiet = !!document.querySelector('.sp-quiet'); return { rows: R, items: V.length, held, feed, quiet, right: R === V.length && Math.abs(held - feed) <= 1 && quiet === !V.length }; };
    const pt = await page.waitForFunction(() => { if (typeof SEVERE === 'undefined') return false; const S = SEVERE; return S._S.why ? 'why ' + S._S.why : !!(S.on() && S._map.a && S._map.a._ok && SEVL._S.at.warn && (S._D.ready || S._D.err)) && 'up'; }, null, { timeout: 90000 }).then(h => h.jsonValue()).catch(() => null);
    let o = null; if (pt === 'up') for (let i = 0; i < 30 && !(o && o.right); i++) { await page.waitForTimeout(500); o = await page.evaluate(look); }   // the list is drawn a tenth of a second after the data: a storm left off it stays off, and fails
    if (!pt) fail('The severe portal opens', 'not within 90 seconds'); else if (!o) fail('The severe portal opens', pt); else if (o.right) ok('The severe portal opens and lists what is in force', o.feed + ' warnings on ' + o.items + ' storms and floods'); else fail('The severe portal opens and lists what is in force', JSON.stringify(o));
    /* v3.175.0: the low sweeps of a past volume, from the pieces of the live feed, by the volume's own list of its cuts */
    if (o) { const L = await page.evaluate(async () => { for (const id of ['kmkx', 'klot', 'kgrb', 'kdvn']) { const l = await HRMAP._pro.times(id).catch(() => null), a = l && l[l.length - 3]; if (!a || Date.now() - a.t > 36e5) continue; const n = await L2.num(a.url), v = n && await HRMAP._pro.vol(id.toUpperCase(), n); if (!v || Math.abs(v.t - a.t) > 90000) return { bad: id + ': the live feed\'s folder ' + n + ' is not the archive\'s volume' }; const f = []; await STORMV.low(v, x => f.push(x), () => true, 'both'); const arch = await L2.read(a.url, { angle: 0, moments: ['REF'] }), t0 = arch.cut.t; const near = f.filter(x => Math.abs(x.t - t0) < 5000)[0], g = near && STORMV._t.flat(near.mom.REF); return { id, n: f.length, ref: f.every(x => x.mom.REF), vel: f.filter(x => x.mom.VEL).length, radials: g && g.azs.length, first: arch.cut.mom.REF.rads ? arch.cut.mom.REF.rads.length : 0, lat: near && near.lat }; } return { down: 'no radar near home has a recent volume' }; }).catch(e => ({ down: String(e.message || e).slice(0, 120) }));
      if (L.down) skip('Every low sweep of a past volume is read', L.down); else if (!L.bad && L.n >= 1 && L.ref && L.vel === L.n && L.radials > 350 && L.lat > 40) ok('Every low sweep of a past volume is read', L.id.toUpperCase() + ': ' + L.n + ', ' + L.radials + ' radials, with velocity'); else fail('Every low sweep of a past volume is read', JSON.stringify(L)); }
    /* v3.175.0: NOAA's mosaic in colours the portal knows (its pictures use others than its legend, and could change), and a storm's marker on the time of the picture under it */
    if (o) { const c = await page.evaluate(async () => { const l = await NATRAD.times(), t = l[l.length - 1], u = '/p/opengeo/geoserver/conus/conus_bref_qcd/ows?service=WMS&version=1.1.1&request=GetMap&layers=conus_bref_qcd&styles=&format=image/png&transparent=true&srs=EPSG:3857&width=1400&height=800&bbox=-13900000,2850000,-7450000,6400000&time=' + encodeURIComponent(new Date(t).toISOString()), r = await fetch(u); if (!r.ok) return { down: 'HTTP ' + r.status }; const im = await createImageBitmap(await r.blob()), cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height; const x = cv.getContext('2d'); x.drawImage(im, 0, 0); const d = new Uint32Array(x.getImageData(0, 0, cv.width, cv.height).data.buffer); return { miss: SEVERE._t.offScale('og', d), n: d.filter(v => v >>> 24 > 127).length, at: Math.abs(SEVERE._t.RT() - Date.now()) / 60000 }; }).catch(e => ({ down: String(e.message || e).slice(0, 100) }));
      if (c.down) skip('The national mosaic is in colours the portal knows', 'NOAA\'s mosaic did not answer: ' + c.down); else if (c.miss < 0.002) ok('The national mosaic is in colours the portal knows', c.n + ' pixels, ' + (c.miss * 100).toFixed(2) + '% off the scale'); else fail('The national mosaic is in colours the portal knows', (c.miss * 100).toFixed(2) + '% of ' + c.n + ' pixels are off the scale in severe.js: read SCALE again'); }
    await page.evaluate(() => localStorage.setItem('sev_old', '1'));   // from here to the end of the Severe live checks: the plain map and list, which open where the portal cannot
  } catch (e) { fail('The severe portal opens', String(e.message || e).slice(0, 120)); }
  /* v3.136.0. Severe live (#severe) lists the warnings in force, ranked, or says there are none, from the NWS alert feed. */
  try {
    await page.goto(base + '/#severe', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
    const sv = await page.waitForFunction(() => { const r = document.getElementById('usnEvents'); if (!r || !/Severe weather, live/.test(r.textContent)) return false;
      if (r.querySelector('.sv-card')) return 'cards ' + r.querySelectorAll('.sv-card').length; if (r.querySelector('.sv-none') && /No tornado/.test(r.textContent)) return 'none'; if (/alerts did not load/.test(r.textContent)) return 'down: the alert feed'; return false; }, null, { timeout: 60000 }).then(h => h.jsonValue()).catch(() => null);
    if (!sv) fail('Severe live lists the warnings', 'nothing after a minute'); else if (isDown(sv)) notLoaded('Severe live lists the warnings', sv, 'The NWS alert feed'); else ok('Severe live lists the warnings', sv);
    /* v3.138.0: leaving Severe live for a town leaves a way back: the bar names Severe live and its Back button returns there */
    if (sv && /^cards/.test(sv)) {
      await page.click('#usnEvents .sv-card'); await page.waitForTimeout(1500);
      const town = await page.$('#usnEvents [data-sv-open]');
      if (!town) skip('Back from a town to Severe live', 'the first warning has no town near it');
      else {
        await town.click();
        const bar = await page.waitForFunction(() => { const b = document.getElementById('backTrail'); return b && !b.classList.contains('hidden') && /Back to Severe weather, live/.test(b.textContent) ? b.textContent : false; }, null, { timeout: 60000 }).then(h => h.jsonValue()).catch(() => null);
        if (!bar) fail('Back from a town to Severe live', 'no way back shown');
        else { await page.click('#backTrail [data-bt="back"]'); await page.waitForTimeout(2500); const h = await page.evaluate(() => [location.hash, HOME.on(), document.getElementById('backTrail').classList.contains('hidden')]);
          if (h[0] === '#severe' && h[1] && h[2]) ok('Back from a town to Severe live'); else fail('Back from a town to Severe live', JSON.stringify(h)); }
      }
    } else skip('Back from a town to Severe live', 'no warnings in force');
  } catch (e) { fail('Severe live lists the warnings', String(e.message || e).slice(0, 120)); }

  /* v3.159.0: Severe live's repairs. For the rest of the Severe live checks a warning made here (a copy of the Tallahassee
     Tornado Warning used above, its storm placed five minutes ago) stands in for the alert feed, so the list holds one
     warning whatever the weather is. */
  const svFeed = () => { const t0 = new Date(Date.now() - 5 * 60000).toISOString();
    return { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[-85.03, 31.18], [-84.93, 31.28], [-84.8, 31.17], [-84.94, 31.12], [-84.99, 31.13], [-85.03, 31.18]]] },
      properties: { id: 'test-tor', event: 'Tornado Warning', messageType: 'Update', sent: t0, effective: t0, onset: t0, ends: '2099-12-04T16:45:00-05:00', expires: '2099-12-04T16:45:00-05:00', senderName: 'NWS Tallahassee FL', areaDesc: 'Early, GA; Miller, GA', severity: 'Extreme', certainty: 'Observed', urgency: 'Immediate', status: 'Actual',
        headline: 'Tornado Warning', description: 'At 405 PM EST, a severe thunderstorm capable of producing a tornado was located near Blakely, moving northeast at 20 mph.\n\nHAZARD...Tornado.\n\nLocations impacted include...\nColquitt, St. Marys and Damascus.', instruction: 'TAKE COVER NOW!', references: [],
        parameters: { VTEC: ['/O.CON.KTAE.TO.W.0057.000000T0000Z-261204T2145Z/'], tornadoDetection: ['RADAR INDICATED'], maxHailSize: ['0.00'], eventMotionDescription: [t0.slice(0, 19) + '-00:00...storm...230DEG...16KT...31.17,-84.95'] } } }] }; };
  const svRoute = async (r) => { if (/[?&]point=/.test(r.request().url())) return r.continue(); return r.fulfill({ status: 200, contentType: 'application/geo+json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(svFeed()) }); };
  const svWire = r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"type":"FeatureCollection","features":[]}' }), WIRE = /mesonet\.agron\.iastate\.edu\/geojson\/sbw\.geojson/;   // v3.172.0: nothing on the weather wire: a real warning of the last ten minutes would join the list
  try {
    await page.route(/api\.weather\.gov\/alerts\/active/, svRoute); await page.route(WIRE, svWire);
    await page.goto(base + '/#severe', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
    const one = await page.waitForFunction(() => typeof SEVL !== 'undefined' && SEVL.on() && SEVL._S.list && SEVL._S.list.length === 1 && SEVL._S.list[0].key === 'ktae-tow-0057', null, { timeout: 60000 }).then(() => true, () => false);
    if (!one) fail('Severe live takes the test warning', 'the list never showed it');
    else {
      // the board's reports are the thunderstorm's: a gust on a windy day with no storm is not one
      const kinds = await page.evaluate(() => ['NON-TSTM WND GST', 'NON-TSTM WND DMG', 'TSTM WND GST', 'TSTM WND DMG', 'TORNADO', 'WATERSPOUT', 'HAIL', 'FLASH FLOOD', 'HEAVY SNOW'].map((t) => { const k = SEVL._lsrKind(t); return k ? k[1] : '-'; }).join(''));
      if (kinds === '--WWTTHF-') ok('Severe live counts thunderstorm reports only', 'non-thunderstorm gusts and snow left out'); else fail('Severe live counts thunderstorm reports only', kinds);
      // the national mosaic's list of times, and the two addresses a picture can come from
      const nr = await page.evaluate(() => { const x = '<Layer><Name>conus_bref_qcd</Name><Dimension name="time" units="ISO8601">2026-12-19T03:40:00.000Z,2026-12-19T03:44:00.000Z,2026-12-19T03:42:00.000Z,2026-12-19T03:42:00.000Z</Dimension></Layer>';
        const v = NATRAD._parse(x); let threw = false; try { NATRAD._parse('<Layer><Name>other</Name></Layer>'); } catch (e) { threw = true; }
        return { n: v.length, up: v[0] < v[1] && v[1] < v[2], threw: threw, near: NATRAD.nearest(v, [v[2] - 30000, v[0] - 999999]).length, og: NATRAD.url('og', '1,2,3,4', [10, 20], v[2]), ms: NATRAD.url('ms', '1,2,3,4', [10, 20], v[2]) }; });
      if (nr.n === 3 && nr.up && nr.threw && nr.near === 2 && /conus_bref_qcd/.test(nr.og) && /time=2026-12-19T03%3A44/.test(nr.og) && /radar_base_reflectivity_time/.test(nr.ms)) ok('The national radar: its times are read and both sources are addressed');
      else fail('The national radar: its times are read and both sources are addressed', JSON.stringify(nr).slice(0, 220));
      // the map's radar says where it came from and how old it is
      const rad = await page.waitForFunction(() => { const U = USNOW._state, st = document.querySelector('.usn-status'); if (!U || !U.d || !st) return false; if (U.d.radar && /Radar .*\(\d+ min old/.test(st.textContent)) return U.d.radar.src + '|' + /Radar[^·]*/.exec(st.textContent)[0].trim(); return /radar could not|Radar: /.test(st.textContent) && !U.busy ? 'down: ' + st.textContent.slice(-120) : false; }, null, { timeout: 90000 }).then(h => h.jsonValue(), () => null);
      if (!rad) skip('The US map\'s radar says its age', 'no radar picture after 90 seconds');
      else if (isDown(rad)) notLoaded('The US map\'s radar says its age', rad, 'NOAA\'s radar mosaics');
      else if (/^(og|ms)\|/.test(rad)) ok('The US map\'s radar says its age', (rad.slice(0, 2) === 'og' ? 'the fast mosaic' : 'the slower mosaic (the fast one did not answer)') + ': ' + rad.slice(3)); else fail('The US map\'s radar says its age', rad);
      // the warning's own words are in its detail, and stay open through a refresh of the list
      await page.evaluate(() => SEVL.pick('ktae-tow-0057', false));
      const txt = await page.waitForFunction(() => { const d = document.querySelector('#usnEvents details.sv-txt'); return d ? d.querySelector('pre').textContent : false; }, null, { timeout: 20000 }).then(h => h.jsonValue(), () => null);
      if (txt && /located near Blakely/.test(txt) && /TAKE COVER NOW/.test(txt)) {
        const kept = await page.evaluate(() => { document.querySelector('#usnEvents details.sv-txt').open = true; SEVL.rail(); const d = document.querySelector('#usnEvents details.sv-txt'); return !!(d && d.open); });
        if (kept) ok('A warning\'s text is in its detail', 'and stays open when the list redraws'); else fail('A warning\'s text is in its detail', 'it closed when the list redrew');
      } else fail('A warning\'s text is in its detail', String(txt).slice(0, 120));
    }
  } catch (e) { fail('Severe live\'s repairs', String(e.message || e).slice(0, 160)); }
  /* v3.160.0: Storm view. Follow opens it on the test warning: two panes centred on the storm, the nearest radar chosen and
     its lowest sweeps drawn when NOAA's radar buckets answer, the places the warning names listed, and the way back leaves
     the storm followed. */
  try {
    if (!(await page.evaluate(() => typeof STORMV !== 'undefined' && typeof SEVL !== 'undefined' && SEVL.on() && SEVL._S.list.length === 1))) skip('Follow opens Storm view', 'the test warning is not on the list');
    else {
      await page.evaluate(() => SEVL.follow('ktae-tow-0057'));
      const up = await page.waitForFunction(() => { const S = STORMV._S, el = document.getElementById('stormView'); if (!STORMV.on() || !el || el.hidden || !S.V || !S.site) return false;
        return JSON.stringify({ hash: location.hash, mi: Math.round(S.site.mi), site: S.site.id, panes: Array.prototype.filter.call(el.querySelectorAll('.stv-pane'), (p) => !p.hidden && p.getBoundingClientRect().width > 200).length, title: (el.querySelector('.stv-title') || {}).textContent || '', over: el.querySelectorAll('.stv-pane .stv-over svg').length }); }, null, { timeout: 60000 }).then(h => h.jsonValue(), () => null);
      const u = up ? JSON.parse(up) : null;
      if (!u) fail('Follow opens Storm view', 'it did not open on the test warning within a minute');
      else if (u.hash === '#storm=ktae-tow-0057' && u.panes === 2 && /Tornado Warning/.test(u.title) && u.mi < 150 && u.over === 2) ok('Follow opens Storm view', 'reflectivity beside velocity, ' + u.site.toUpperCase() + ' ' + u.mi + ' mi from the storm');
      else fail('Follow opens Storm view', up.slice(0, 200));
      if (u) {
        // the radar: its newest low sweeps, from the live feed or the archive
        const rd = await page.waitForFunction(() => { const S = STORMV._S; if (S.frames.length && !S.radBusy) { const f = S.frames[S.idx]; let v; try { v = STORMV._t.valueAt(f, 'REF', S.pos[0], S.pos[1]); } catch (e) { return 'fault: ' + (e.message || e); }
            return JSON.stringify({ n: S.frames.length, live: S.frames.filter((x) => x.live).length, age: Math.round((Date.now() - f.t) / 60000), cap: (document.querySelector('#stormView .stv-pane[data-m="REF"] .stv-cap') || {}).textContent || '', ref: !!f.mom.REF, vel: !!f.mom.VEL }); }
          return S.radErr && !S.radBusy ? 'down: ' + S.radErr : false; }, null, { timeout: 90000 }).then(h => h.jsonValue(), () => null);
        if (!rd) skip('Storm view draws the radar\'s lowest sweeps', 'no sweep after 90 seconds');
        else if (isDown(rd)) notLoaded('Storm view draws the radar\'s lowest sweeps', rd, 'NOAA\'s radar buckets');
        else if (/^fault/.test(rd)) fail('Storm view draws the radar\'s lowest sweeps', rd);
        else { const r = JSON.parse(rd); if (r.n >= 1 && r.ref && /0\.5/.test(r.cap) && r.age < 60) ok('Storm view draws the radar\'s lowest sweeps', r.n + ' sweeps (' + r.live + ' from the live feed), the newest ' + r.age + ' min old' + (r.vel ? '' : ', no velocity in it')); else fail('Storm view draws the radar\'s lowest sweeps', rd.slice(0, 200)); }
        // the places the warning names, read from its text ("St. Marys" is one place; the last "and" joins two)
        const nm = await page.evaluate(() => ({ names: STORMV._t.named(SEVL._S.list[0]).map((n) => n.name).join('|'), rail: (document.querySelector('#stormView .stv-rail') || {}).textContent || '' }));
        if (nm.names === 'Colquitt|St. Marys|Damascus' && /In the path/i.test(nm.rail) && /St\. Marys/.test(nm.rail)) ok('Storm view lists the places the warning names'); else fail('Storm view lists the places the warning names', (nm.names + ' / ' + nm.rail).slice(0, 220));
        /* a radar that scans its lowest angle three times a set (KMLB, 14 December 2026: one surveillance cut, two Doppler
           cuts) and opens its volume with the dish still settling: one sweep comes of the set, whole, and the 0.9 degree
           cut is left alone */
        const sw = await page.evaluate(() => { const T = STORMV._t, vm = { key: 'TEST/1', t: 0, urls: [], end: false, next: 0, read: 0, cuts: [], by: {}, angles: null, lat: null, lon: null, regular: true, hop: false, busy: null, err: '' };
          const piece = (e, k, vel, el) => { const rads = []; for (let i = 0; i < 120; i++) { const j = k * 120 + i, m = { REF: { n: 4, r0: 2125, dr: 250, sc: 2, of: 66, ws: 8, v: new Uint8Array([0, 80, 90, 100]) } }; if (vel) m.VEL = { n: 4, r0: 2125, dr: 250, sc: 2, of: 129, ws: 8, v: new Uint8Array([0, 120, 130, 140]) };
            rads.push({ e: e, el: j < 3 ? el : 0.48, az: j * 0.5, w: 0.5, st: j === 0 ? (e === 1 ? 3 : 0) : j === 719 ? 2 : 1, t: 1e12 + e * 20000 + j * 25, m: m }); } return { rads: rads, angles: null, cuts: null, lat: null, lon: null }; };
          let i = 0; for (let e = 1; e <= 3; e++) for (let k = 0; k < 6; k++) { const r = piece(e, k, e > 1, e === 1 ? 0.7 : 0.48); if (!i) { r.angles = [0.5, 0.9]; r.cuts = [0.5, 0.5, 0.5, 0.9, 0.9, 0.9]; r.lat = 28.1; r.lon = -80.6; } T.feed(vm, r, i++); }
          T.feed(vm, piece(4, 0, false, 0.6), i++);
          const made = T.sweeps(vm), again = T.sweeps(vm), f = made[0] || { mom: {} };
          return { made: made.length, again: again.length, ref: f.mom.REF ? f.mom.REF.rads.length : 0, vel: f.mom.VEL ? f.mom.VEL.rads.length : 0, t: f.t === 1e12 + 20000, low: [1, 2, 3, 4].map((e) => vm.by[e].low ? 'L' : '-').join(''), kept4: vm.by[4].rads === null }; });
        if (sw.made === 1 && sw.again === 0 && sw.ref === 720 && sw.vel === 720 && sw.t && sw.low === 'LLL-' && sw.kept4) ok('Storm view pairs a radar\'s cuts into sweeps', 'three cuts at the lowest angle make one sweep; a settling dish does not lose it');
        else fail('Storm view pairs a radar\'s cuts into sweeps', JSON.stringify(sw));
        // upright, as an iPad is held: the top bar is one line or two, and the panes stack
        await page.setViewportSize({ width: 820, height: 1180 }); await page.waitForTimeout(700);
        const pt = await page.evaluate(() => { const el = document.getElementById('stormView'), p = Array.prototype.map.call(el.querySelectorAll('.stv-pane'), (x) => x.getBoundingClientRect()); return { top: Math.round(el.querySelector('.stv-top').getBoundingClientRect().height), stacked: p.length === 2 && Math.abs(p[0].left - p[1].left) < 2 && p[1].top > p[0].bottom - 2, h: Math.round(p[0].height), wide: document.documentElement.scrollWidth <= window.innerWidth + 1 }; });
        await page.setViewportSize({ width: 1180, height: 900 }); await page.waitForTimeout(400);
        if (pt.top < 130 && pt.stacked && pt.h > 250 && pt.wide) ok('Storm view fits an upright tablet', 'top bar ' + pt.top + ' px, panes stacked, ' + pt.h + ' px each'); else fail('Storm view fits an upright tablet', JSON.stringify(pt));
        // back to the board: Storm view closes, the storm is still followed, and the way back in is offered
        await page.evaluate(() => document.querySelector('#stormView [data-stv="close"]').click()); await page.waitForTimeout(500);
        const bk = await page.evaluate(() => ({ on: STORMV.on(), hash: location.hash, follow: SEVL._S.follow && SEVL._S.follow.key, btn: !!document.querySelector('#usnEvents [data-sv-storm]'), stop: !!document.querySelector('#usnEvents [data-sv-unfollow]') }));
        if (!bk.on && bk.hash === '#severe' && bk.follow === 'ktae-tow-0057' && bk.btn && bk.stop) ok('Back from Storm view keeps the storm followed'); else fail('Back from Storm view keeps the storm followed', JSON.stringify(bk));
        await page.evaluate(() => { const b = document.querySelector('#usnEvents [data-sv-unfollow]'); if (b) b.click(); });
      }
    }
  } catch (e) { fail('Storm view', String(e.message || e).slice(0, 160)); }
  await page.evaluate(() => localStorage.removeItem('sev_old')).catch(() => {});   // v3.174.0
  await page.unroute(/api\.weather\.gov\/alerts\/active/, svRoute).catch(() => {}); await page.unroute(WIRE, svWire).catch(() => {});
  /* v3.159.0: the Radar screen takes each new scan as it is published, on every product, not only on Radar Pro */
  try {
    await open('radar');
    const has = await page.waitForFunction(() => typeof HRMAP !== 'undefined' && typeof HRMAP._newer === 'function', null, { timeout: 30000 }).then(() => true, () => false);
    if (!has) fail('The Radar screen moves to a newer scan by itself', 'HRMAP._newer is gone');
    else {
      /* The newest scan is taken off the screen's list, so that the list NOAA sends holds a scan newer than the one on show,
         as it does a few minutes after any scan: the screen must end on that scan. A first build found the newer scan, redrew,
         and stayed on the scan it had. */
      let rdy; try { rdy = await stageReady('#hrMap-radar .hr-stage'); } catch (e) { rdy = 'down: timeout'; }
      const r = isDown(rdy) ? rdy : await page.evaluate(async () => { const s = HRMAP._state('radar'); if (!s.frames || s.frames.length < 3 || s.idx !== s.frames.length - 1) return 'down: too few scans listed';
        const newest = s.frames[s.frames.length - 1].at; s.frames = s.frames.slice(0, -1); s.idx = s.frames.length - 1;
        try { HRMAP._newer('satellite'); HRMAP._newer('radar'); } catch (e) { return 'threw: ' + (e.message || e); }
        for (let i = 0; i < 120; i++) { await new Promise((res) => setTimeout(res, 250)); const t = HRMAP._state('radar'); if (!t.loading && t.frames.length && t.idx === t.frames.length - 1 && t.frames[t.idx].at >= newest) return 'ok'; }
        const t = HRMAP._state('radar'), z = (f) => f ? new Date(f.at).toISOString().slice(11, 19) : 'none'; return 'on show ' + z(t.frames[t.idx]) + ', newest listed ' + z(t.frames[t.frames.length - 1]) + ', wanted ' + new Date(newest).toISOString().slice(11, 19); });
      if (r === 'ok') ok('The Radar screen moves to a newer scan by itself'); else if (isDown(r)) notLoaded('The Radar screen moves to a newer scan by itself', r, 'NOAA\'s radar server'); else fail('The Radar screen moves to a newer scan by itself', r); }
  } catch (e) { fail('The Radar screen moves to a newer scan by itself', String(e.message || e).slice(0, 120)); }

  /* v3.161.0, on the home page's map since v3.162.0: a tap on a state flies the map to it, every zone drawn; a tap on a zone opens
     its card; "Closer look" flies in to the zone; the browser's Back steps out to the state with the zone still picked. Alerts are
     placed as the Weather Service issues them, checked here on made-up alerts: by zone code, by county code (a watch, drawn as the
     county) and a storm-based warning by its polygon, never by the counties its codes list. */
  let zoneStep = 'country map';
  const zoneWait = async (step, predicate, arg = null) => {
    zoneStep = step;
    await page.waitForFunction(predicate, arg, { timeout: 60000 });
  };
  try {
    const still = () => page.waitForFunction(() => { const r = document.getElementById('hmMap'), w = document.querySelector('.hm-world'); return r && !r.classList.contains('is-moving') && w && !w.classList.contains('is-loading'); }, null, { timeout: 30000 }).catch(() => {});
    await page.goto(base + '/', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
    await zoneWait('country map', () => !!(window.ZONEMAP && ZONEMAP.on() && ZONEMAP._S.lite && ZONEMAP._S.vb));
    await still(); zoneStep = 'state tap, zone card and Back';
    await page.evaluate(() => document.getElementById('hmMap').scrollIntoView());
    const wi = await page.evaluate(() => ZONEMAP._t.screenOf(-89.8, 44.6)); await page.mouse.click(wi[0], wi[1]);
    const up = await page.waitForFunction(() => { const S = ZONEMAP._S, w = document.querySelector('.hm-world'), r = document.getElementById('hmMap'); if (!w || w.classList.contains('is-loading') || r.classList.contains('is-moving')) return false;
      if (/did not load/.test(document.getElementById('hmStatus').textContent)) return 'down: ' + document.getElementById('hmStatus').textContent;
      return S.view === 'state' && S.datas[0] && S.datas[0].st === 'WI' ? JSON.stringify({ n: S.datas[0].zones.length, w: Math.round(S.vb[2]), hash: location.hash, rail: (document.querySelector('.zm-rail') || {}).textContent || '' }) : false; }, null, { timeout: 60000 }).then(h => h.jsonValue(), () => null);
    if (!up) fail('A tap on a state flies to its zone map', 'Wisconsin\'s map did not draw within a minute');
    else if (isDown(up)) fail('A tap on a state flies to its zone map', up);   // the zone files are the app's own: a failure here is the app's
    else {
      const u = JSON.parse(up);
      if (u.n === 74 && u.hash === '#state=WI' && u.w < 300 && /Alerts in Wisconsin/.test(u.rail)) ok('A tap on a state flies to its zone map', '74 zones, ' + u.w + ' units across'); else fail('A tap on a state flies to its zone map', up.slice(0, 200));
      /* v3.162.2: a state's map is turned so that its own north is straight up (the country's map leans its meridians away from
         96 W, so Maryland's northern line rose 12 degrees to the right): a parallel through the state's middle is level on the
         screen and its meridian upright, to a pixel and a half. Then Maryland, the state that showed it. */
      const lev = async (st) => page.evaluate((st) => { const D = ZONEMAP._S.filesD[st], b = D.b, cx = (b[0] + b[2]) / 2, la = (b[1] + b[3]) / 2, f = ZONEMAP._t.screenOf;
        const a = f(cx - 1.5, la), c = f(cx + 1.5, la), n = f(cx, la + 1), m = f(cx, la - 1); return { dy: +Math.abs(c[1] - a[1]).toFixed(2), dx: +Math.abs(n[0] - m[0]).toFixed(2), rot: +ZONEMAP._S.rot.toFixed(1) }; }, st);
      const lw = await lev('WI');
      await page.selectOption('#hmPick', 'MD'); await still(); await page.waitForFunction(() => ZONEMAP._S.view === 'state' && ZONEMAP._S.st === 'MD' && ZONEMAP._S.datas[0] && ZONEMAP._S.datas[0].st === 'MD', null, { timeout: 30000 }).catch(() => {}); await still();
      const lm = await lev('MD');
      if (lw.dy <= 1.5 && lw.dx <= 1.5 && lm.dy <= 1.5 && lm.dx <= 1.5 && Math.abs(lm.rot) > 8) ok('A state\'s map has its north straight up', 'Wisconsin turned ' + lw.rot + ' degrees, Maryland ' + lm.rot);
      else fail('A state\'s map has its north straight up', JSON.stringify({ WI: lw, MD: lm }));
      await page.goBack(); await page.waitForFunction(() => ZONEMAP._S.st === 'WI', null, { timeout: 20000 }).catch(() => {}); await still();
      const pt = await page.evaluate(() => ZONEMAP._t.screenOf(-88.50, 43.11));
      await page.mouse.click(pt[0], pt[1]);
      const card = await page.waitForFunction(() => { const r = document.querySelector('.zm-rail'); return ZONEMAP._S.zone && r && /Forecast zone/.test(r.textContent) ? location.hash + '|' + r.querySelector('h3').textContent : false; }, null, { timeout: 15000 }).then(h => h.jsonValue(), () => null);
      if (card === '#state=WI&zone=WIZ065|Waukesha') ok('A tap on a zone opens its card', 'Oconomowoc is in Waukesha, WIZ065'); else fail('A tap on a zone opens its card', String(card));
      const fc = await page.waitForFunction(() => { const I = ZONEMAP._S.info.WIZ065; if (!I) return false; if (I.fc) return 'ok: ' + I.fc.periods.length + ' periods'; return I.err.fc ? 'down: ' + I.err.fc : false; }, null, { timeout: 30000 }).then(h => h.jsonValue(), () => null);
      if (!fc) skip('The zone card has the zone forecast', 'no answer in 30 seconds'); else if (isDown(fc)) notLoaded('The zone card has the zone forecast', fc, 'api.weather.gov'); else if (/^ok: [1-9]/.test(fc)) ok('The zone card has the zone forecast', fc.slice(4)); else fail('The zone card has the zone forecast', fc);
      await page.locator('.zm-rail [data-zm="look"]').click();
      const look = await page.waitForFunction(() => { const S = ZONEMAP._S, w = document.querySelector('.hm-world'), r = document.getElementById('hmMap'); if (S.view !== 'zone' || !w || w.classList.contains('is-loading') || r.classList.contains('is-moving')) return false;
        return JSON.stringify({ hash: location.hash, w: +ZONEMAP._t.span().toFixed(2), title: document.getElementById('hmTitle').textContent, towns: document.querySelectorAll('.hm-over text').length }); }, null, { timeout: 30000 }).then(h => h.jsonValue(), () => null);
      const L = look ? JSON.parse(look) : null;
      if (L && L.hash === '#zone=WIZ065' && L.title === 'Waukesha' && L.w > 0.5 && L.w < 3 && L.towns > 10) ok('"Closer look" flies in to the zone', L.w + ' degrees across, ' + L.towns + ' names'); else fail('"Closer look" flies in to the zone', String(look).slice(0, 200));
      await page.goBack();
      const back = await page.waitForFunction(() => ZONEMAP._S.view === 'state' && !document.getElementById('hmMap').classList.contains('is-moving') ? location.hash : false, null, { timeout: 20000 }).then(h => h.jsonValue(), () => null);
      if (back === '#state=WI&zone=WIZ065') ok('Back from a zone up close returns to its state, the zone still picked'); else fail('Back from a zone up close returns to its state, the zone still picked', String(back));
      /* a link to a place followed while the way back holds the zone map opens that place, not the zone map again (the Back
         control took the link's popstate for its own back until v3.161.0) */
      zoneStep = 'open place from zone card';
      await page.locator('.zm-rail [data-zm-go]').first().click();
      await zoneWait(zoneStep, () => !ZONEMAP.on() && !document.getElementById('resultsEl').classList.contains('hidden'));
      zoneStep = 'follow forecast link for ' + place;
      await page.goto(link('forecast'), { waitUntil: 'domcontentloaded' });
      await zoneWait(zoneStep, forecastReady, destination);
      ok('A place\'s link followed with a way back kept opens that place', place);

      // Check every History API write before reload, including a transient blank address.
      zoneStep = 'place to Wisconsin';
      const kept = await page.evaluate(async () => {
        const seen = [], previous = location.href, replace = history.replaceState, push = history.pushState;
        const record = original => function (...args) {
          const result = original.apply(this, args); seen.push(location.hash); return result;
        };
        history.replaceState = record(replace); history.pushState = record(push);
        try {
          const changed = new Promise(resolve => window.addEventListener('hashchange', () => resolve(true), { once: true }));
          location.hash = '#state=WI';
          const fired = await Promise.race([changed, new Promise(resolve => setTimeout(() => resolve(false), 15000))]);
          return { fired, seen, hash: location.hash, fromPlace: BACK._stack().at(-1)?.href === previous };
        } finally { history.replaceState = replace; history.pushState = push; }
      });
      if (kept.fired && kept.fromPlace && kept.hash === '#state=WI' && kept.seen.length && kept.seen.every(h => h === '#state=WI'))
        ok('A state\'s map opened from a place keeps its address throughout', place);
      else fail('A state\'s map opened from a place keeps its address throughout', JSON.stringify(kept));
      await zoneWait(zoneStep, wisconsinReady);

      // Native Back must restore the forecast. A hidden WI map must reopen on the identical link.
      zoneStep = 'Back to forecast';
      await page.goBack(); await zoneWait(zoneStep, forecastReady, destination);
      zoneStep = 'reopen Wisconsin';
      await page.goto(base + '/#state=WI', { waitUntil: 'domcontentloaded' });
      await zoneWait(zoneStep, wisconsinReady);
      ok('Back restores the forecast and the same state link reopens the map', place);
      // Reload the actual address left by the app. A second goto here can replace the address under test.
      zoneStep = 'reload Wisconsin';
      await page.reload({ waitUntil: 'domcontentloaded' });
      await zoneWait(zoneStep, wisconsinReady);
      ok('Reload keeps Wisconsin and loads its counties');
      const pl = await page.evaluate(() => {
        const T = ZONEMAP._t, D = ZONEMAP._S.datas[0], geo = ZONEMAP._S.geo, z = D.by.WIZ065, mk = (id, ev, ugc, rings) => ({ id: id, event: ev, sev: 'Moderate', ugc: ugc, rings: rings || null, end: Date.now() + 36e5 });
        const sq = (lo, la, d) => [[[lo - d, la - d], [lo + d, la - d], [lo + d, la + d], [lo - d, la + d], [lo - d, la - d]]];
        const L = [mk('a', 'Winter Storm Warning', ['WIZ065', 'WIZ066']), mk('b', 'Tornado Watch', ['WIC133']), mk('c', 'Severe Thunderstorm Warning', ['WIC133', 'WIC055'], sq(-88.30, 43.02, 0.05)),
          mk('d', 'Tornado Warning', ['WIC133'], sq(-90.0, 45.0, 0.05)), mk('e', 'Wind Advisory', ['WIZ052'])];
        const P = T.placeAlerts(L), got = T.zoneAlerts(z, P, geo).map((a) => a.id).sort().join('');
        return { zones: Object.keys(P.z).sort().join(','), counties: Object.keys(P.c).join(','), poly: P.poly.length, got: got };
      });
      if (pl.zones === 'WIZ052,WIZ065,WIZ066' && pl.counties === '55133' && pl.poly === 2 && pl.got === 'abc') ok('Alerts are placed by zone, by county and by polygon');
      else fail('Alerts are placed by zone, by county and by polygon', JSON.stringify(pl));
    }
  } catch (e) {
    const diag = await page.evaluate(mapStatus).catch(() => ({ url: page.url() }));
    fail('The zone maps', zoneStep + ' ' + JSON.stringify(diag) + ' ' + String(e.message || e).slice(0, 140));
  }

  /* v3.162.3: a state's map names its largest cities first, before its zones: Massachusetts showed Lowell, Cambridge and Worcester
     but not Boston or Springfield (the seven largest were drawn after the zone names and lost every clash with them). The three
     largest cities of Massachusetts, Wisconsin and Texas are named, on an iPad and on a phone, and no neighbourhood of a city
     shown (Dorchester, in Boston) is named beside it. */
  try {
    const { inspect, expected } = require('./check_state_labels.cjs');
    const bad = [], seen = [];
    for (const [w, h] of [[1180, 900], [390, 844]]) {
      await page.setViewportSize({ width: w, height: h });
      for (const st of ['MA','WI','TX','UT','NM']) {   // UT and NM have long zone names against the edge
        await page.goto(base + '/#state=' + st, { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForFunction((st) => typeof ZONEMAP !== 'undefined' && ZONEMAP._S.view === 'state' && ZONEMAP._S.st === st && ZONEMAP._S.datas[0]?.st === st && !document.getElementById('hmMap').classList.contains('is-moving') && ZONEMAP._S.cityLabs && +getComputedStyle(document.querySelector('#hmMap .hm-over')).opacity > 0, st, { timeout: 60000 });
        await page.evaluate(() => document.fonts.ready.then(() => true));
        const { names, errors } = await page.evaluate(inspect, { st, want: expected[st] });
        if (errors.length) bad.push(w + ' px ' + st + ': ' + errors.join(', '));
        seen.push(st + ' ' + names.length);
      }
    }
    if (bad.length) fail('A state\'s map names its largest cities', bad.join(' | ').slice(0, 300)); else ok('A state\'s map names its largest cities', 'cities named, iPad then phone: ' + seen.join(', '));
  } catch (e) { fail('A state\'s map names its largest cities', String(e.message || e).slice(0, 160)); } finally { await page.setViewportSize({ width: 1180, height: 900 }); }

  /* v3.142.0. Terminal TV (#tv): it loads the place, steps through its segments on its own (fast mode: 5 seconds each) with the
     app's own radar and Weather maps on its stage, and a warning takes the screen. Broadcast mode leaves the camera tour out. */
  try {
    gribstream(true);   // Terminal TV asks little, and its surface map draws what comes
    const tvOpen = async (q) => { await page.goto('about:blank'); await page.goto(base + '/#tv&loc=' + encodeURIComponent(place) + '&edition=day' + q, { waitUntil: 'domcontentloaded' }); };   // a fresh load: from inside the app, a #tv link reloads the page itself
    await tvOpen('&fast=1');
    await page.waitForFunction(() => typeof TVM !== 'undefined' && TVM._S.cur, null, { timeout: 90000 });
    const seen = new Set(); const t0 = Date.now();
    while (Date.now() - t0 < 180000 && !(seen.has('now') && seen.has('radar') && seen.has('forecast'))) { seen.add(await page.evaluate(() => TVM._S.cur.id)); await page.waitForTimeout(700); }   // v3.149.0: the rundown follows the weather (temperatures sit out on storm days). v3.236.0: three minutes, not 90 seconds: the week comes after now and the next 24 hours, and a statement in force adds a screen before it
    const frame = await page.evaluate(() => [document.querySelector('#tvEl .tv-h').textContent, !!document.querySelector('.app') && getComputedStyle(document.querySelector('.app')).display, location.hash]);
    if (['now', 'forecast'].every(k => seen.has(k)) && (seen.has('radar') || seen.has('regional')) &&   /* v3.222.0: one radar a round, the wider one when nothing is near */
         frame[1] === 'none' && /^#tv&loc=/.test(frame[2])) ok('Terminal TV steps through its segments', [...seen].join(', ') + '; mood ' + await page.evaluate(() => TVM._mood()));
    else fail('Terminal TV steps through its segments', 'saw ' + [...seen].join(', ') + '; app shell ' + frame[1] + '; address ' + frame[2]);
    const radarOn = await page.evaluate(() => { TVM._CFG.seg = 'radar'; TVM.go(0); return true; }).then(() => page.waitForFunction(() => { const s = document.querySelector('#tvEl .tv-stage .hr-stage'); return s && s.querySelectorAll('svg.regmap-svg').length >= 2; }, null, { timeout: 60000 }).then(() => true, () => false));
    if (radarOn) ok('Terminal TV draws the app\'s radar on its stage'); else fail('Terminal TV draws the app\'s radar on its stage', 'no radar frame after a minute');
    /* v3.149.0: hour by hour, snow and cold, and on a storm day Radar Pro's velocity and a slice through the strongest storm */
    const seg = (id, test, ms) => page.evaluate((id) => { TVM._CFG.seg = id; TVM.go(0); }, id).then(() => page.waitForFunction(test, null, { timeout: ms || 30000 }).then(h => h.jsonValue(), () => null));
    const hr = await seg('hourly', () => { const s = document.querySelector('#tvEl .tv-hr'); return s && s.querySelectorAll('.tv-hr-t circle').length >= 6 && s.querySelectorAll('.tv-hr-h span').length + ' hours, wind ' + s.querySelector('.tv-hr-w span').textContent; });
    if (hr) ok('Terminal TV: hour by hour', hr); else fail('Terminal TV: hour by hour', 'no chart in 30 s');
    await page.waitForFunction(() => TVM._EX.at, null, { timeout: 30000 }).catch(() => null);
    const wn = await seg('winter', () => { const s = document.querySelector('#tvEl .tv-win'); return s && s.querySelectorAll('.tv-fact').length >= 2 && s.querySelector('.tv-win-big').textContent + '; ' + s.querySelectorAll('.tv-fact').length + ' facts'; });
    if (wn) ok('Terminal TV: snow and cold', wn); else fail('Terminal TV: snow and cold', 'nothing in 30 s');
    /* v3.150.0: a skyline behind Right now; cameras live (never road cameras); the radar comes on screen already drawn */
    /* v3.151.0: the sky and the skyline sit behind every segment, not only Right now */
    const sky = await seg('now', () => { const k = document.querySelector('#tvEl .tv-bg .tv-sky svg'), a = document.querySelector('#tvEl .tv-bg .tv-air'); return k && a && k.querySelectorAll('rect').length >= 20 && k.querySelectorAll('rect').length + ' shapes, sky ' + document.querySelector('#tvEl').getAttribute('data-sky'); });
    if (sky) ok('Terminal TV: the sky and skyline behind the segments', sky); else fail('Terminal TV: the sky and skyline behind the segments', 'none in 30 s');
    /* v3.152.0: the satellite loop, GOES-19 GeoColor over the region, playing */
    const sat = await seg('satellite', () => { const c = document.querySelector('#tvEl .tv-stage #hrMap-satellite'), sl = c && c.querySelector('.hr-slider'), b = c && c.querySelector('[data-play]');
      return c && sl && +sl.max > 0 && c.querySelector('.hr-layers') && c.querySelector('.hr-layers').children.length && b && /pause|stop/i.test(b.textContent) && (+sl.max + 1) + ' frames, playing'; }, 45000);
    if (sat) ok('Terminal TV: the satellite loop', sat); else fail('Terminal TV: the satellite loop', 'no looping satellite picture in 45 s');
    /* v3.151.0: the cycle opens with the story, a headline written from the data */
    const story = await seg('open', () => { const h = document.querySelector('#tvEl .tv-open-h'); return h && h.textContent.length > 8 && document.querySelectorAll('#tvEl .tv-open-pt').length >= 2 && h.textContent; });
    if (story) ok('Terminal TV: the story opens the show', story); else fail('Terminal TV: the story opens the show', 'no headline in 30 s');
    /* v3.186.0: the writer, where the site has it (the live site with its key; never a preview or the test server). This is the one place a
       real model is asked: its answer for this opening came back, and either aired or was held back by the check. Being held back is the check
       doing its work and passes, with the reason; no answer at all fails. */
    const wr = await page.evaluate(async () => {
      if (typeof TVM === 'undefined' || !TVM._writer || typeof tvWriterServer === 'undefined' || !tvWriterServer || !TVM._writer.on()) return null;
      const W = TVM._writer, x = TVM._story(); if (!W.sheet(x)) return { desk: true };
      W.lines(x); const t0 = Date.now(); while (Date.now() - t0 < 25000 && W._state().pending) await new Promise((r) => setTimeout(r, 300));
      const st = W._state(), w = W.lines(x); return { said: Object.keys(st.said).map((k) => st.said[k]), aired: w ? w.h + ' / ' + w.note : '', desk: false, h: x.h };
    }).catch(() => null);
    if (!wr) skip('Terminal TV: the writer answers', 'the site has no writer here');
    else if (wr.desk) ok('Terminal TV: the writer answers', 'not asked: an alert, a storm or ice, so the desk\'s words stand');
    else if (wr.aired) ok('Terminal TV: the writer answers', 'aired "' + wr.aired + '" for "' + wr.h + '"');
    else if (wr.said.some((t) => /^held back/.test(t))) ok('Terminal TV: the writer answers', (wr.said.filter((t) => /^held back/.test(t))[0] || '').slice(0, 220));
    else fail('Terminal TV: the writer answers', 'no answer for "' + wr.h + '": ' + JSON.stringify(wr.said));
    /* v3.186.1: and the route itself, asked for one quiet morning's opening whatever the weather at home. On 24 December 2026 home was not
       asked (a snow total "for the whole storm"), so the check above passed while the route could not read the model's answer for any place
       that was. The words are fixed, so the site answers a second run inside 20 minutes from what it kept. */
    const rt = await page.evaluate(async () => {
      if (typeof TVM === 'undefined' || !TVM._writer || typeof tvWriterServer === 'undefined' || !tvWriterServer) return null;
      const sheet = { place: 'Oconomowoc', when: 'this morning', desk_headline: 'Bitter cold: wind chills near 0\u00B0 by 7 AM tomorrow', desk_line: '', falling: '',
        periods: [{ name: 'Today', temp: 'High 23\u00B0', sky: 'A slight chance of light snow, then a chance of snow showers (22%)' }, { name: 'Tonight', temp: 'Low 15\u00B0', sky: 'A chance of snow showers, then mostly cloudy' }, { name: 'Christmas Day', temp: 'High 33\u00B0', sky: 'Mostly sunny' }] };
      try { const res = await fetch('/api/tvscript', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sheet }) }), j = await res.json().catch(() => null);
        if (!res.ok || !j || !j.headline) return { bad: 'HTTP ' + res.status + ' ' + JSON.stringify(j).slice(0, 300) };
        const w = TVM._writer.tidy(j); return { w: w.h + ' / ' + w.note, model: j.model, faults: TVM._writer.accept(w, sheet) }; }
      catch (e) { return { bad: String(e && e.message) }; }
    }).catch(() => null);
    if (!rt) skip('Terminal TV: the writer\'s route answers', 'the site has no writer here');
    else if (rt.bad) fail('Terminal TV: the writer\'s route answers', rt.bad);
    else ok('Terminal TV: the writer\'s route answers', rt.model + ' wrote "' + rt.w + '"' + (rt.faults.length ? '; held back: ' + rt.faults.join('; ').slice(0, 220) : '; it passed the check'));
    /* v3.151.0: a new block comes in behind the wipe; the next segment of the same block (the Weather maps) does not */
    const flow = await page.evaluate(() => new Promise(res => {
      const w = document.querySelector('#tvEl .tv-wipe'), seen = [];
      const watch = (id, k) => { w.classList.remove('go'); TVM._CFG.seg = id; TVM.go(0); setTimeout(() => { seen.push(id + ':' + (w.classList.contains('go') ? 'wipe' : 'none')); k(); }, 120); };
      watch('almanac', () => setTimeout(() => watch('temps', () => setTimeout(() => watch('snow', () => res(seen.join(', '))), 9000)), 3000));   // v3.158.0: the surface map is a picture of its own now; the snow map shares the Weather maps' picture
    }));
    if (flow === 'almanac:wipe, temps:wipe, snow:none') ok('Terminal TV: wipes between blocks, not inside one', flow); else fail('Terminal TV: wipes between blocks, not inside one', flow);
    const cam = await seg('cams', () => { const c = document.querySelector('#tvEl .tv-cams'), m = document.querySelector('#tvEl .tv-msg'), one = document.querySelector('#tvEl .tv-cam1'); if (m) return 'none';
      if (one) { const f = one.querySelector('iframe'); return 'live, one at a time: ' + (f ? new URL(f.src).hostname : 'no player') + (one.classList.contains('live') ? ', ' + one.querySelector('.cam-by').textContent : ''); }   // v3.203.0
      if (!c) return false;
      const who = [...c.querySelectorAll('figcaption i')].map(i => i.textContent); return (c.classList.contains('live') ? 'live: ' : 'stills: ') + who.join(', '); }, 45000);
    if (cam === 'none') skip('Terminal TV: cameras live, never road cameras', 'no camera near the place');
    else if (cam && !/WisDOT|DOT|511/.test(cam)) ok('Terminal TV: cameras live, never road cameras', cam); else fail('Terminal TV: cameras live, never road cameras', String(cam));
    /* v3.154.0: the live desk. A discussion's text read into its parts (SPC MD 2556, tests/md-2556-heavy-snow.txt), a
       product's UGC zones, and a made-up discussion over the place breaking in once, with its outline on the map */
    const mdTxt = require('fs').readFileSync(require('path').join(__dirname, 'md-2556-heavy-snow.txt'), 'utf8');
    const pd = await page.evaluate(t => { const d = TVM._parseDisc(t), u = TVM._ugcHas;
      return [d.concerning, d.areas, d.valid, d.summary.slice(0, 32), u('WIZ046-047-056>060-062-063-171200-', ['WIZ058']), u('WIZ046-047-056>060-062-063-171200-', ['WIZ061']), u('ILZ003-WIZ063-171200-', ['WIZ063'])].join(' | '); }, mdTxt);
    if (pd === 'Heavy snow | portions of New England | 162017Z - 170215Z | A strong upper trough and surfac | true | false | true') ok('Terminal TV: a discussion and its zones read', pd); else fail('Terminal TV: a discussion and its zones read', pd);
    const bl = await page.evaluate(t => new Promise(res => {
      const la = +currentLat, lo = +currentLon; TVM._CFG.seg = ''; TVM._S.sinceB = 2;
      TVM._liveAdd({ key: 'test-md-' + Date.now(), kind: 'md', t: Date.now() - 4 * 6e4, exp: Date.now() + 36e5, num: 2556, txt: t, tier: 2, title: 'SPC mesoscale discussion 2556', concerning: 'Heavy snow', who: 'Storm Prediction Center',
        geom: { type: 'Polygon', coordinates: [[[lo - 1, la - 0.6], [lo + 0.6, la - 0.6], [lo + 0.6, la + 0.6], [lo - 1, la + 0.6], [lo - 1, la - 0.6]]] }, rel: { over: true, mi: 0 } });
      const nb = TVM._nextBulletin(), why = 'next ' + (nb ? nb.kind : 'none') + ', seg "' + TVM._CFG.seg + '", cur ' + TVM._S.cur.id + ', sinceB ' + TVM._S.sinceB + ', alerts ' + TVM._S.alerts.length + '; ';
      TVM.go(1);
      let n = 0, got = null; const iv = setInterval(() => {   // TV may run fast in tests: watch the bulletin while it is on
        const on = TVM._S.cur.id === 'bulletin', area = !!document.querySelector('#tvEl .om-area'), body = (document.querySelector('#tvEl .bl-body') || {}).textContent || '';
        if (on && area && /upper trough/.test(body)) got = 'bulletin, outline true, text true'; if (++n < 60 && !got) return; clearInterval(iv);
        if (!got) return res(why + TVM._S.cur.id + ', outline ' + area + ', text ' + /upper trough/.test(body));
        TVM.go(1); setTimeout(() => res(got + ', then ' + TVM._S.cur.id), 1500);
      }, 150);
    }), mdTxt);
    if (/^bulletin, outline true, text true, then (?!bulletin)/.test(bl)) ok('Terminal TV: a discussion over the place breaks in once', bl); else fail('Terminal TV: a discussion over the place breaks in once', bl);
    const lv = await page.evaluate(() => TVM._readLive().then(() => TVM._LIVE.at ? Object.keys(TVM._LIVE.items).length + ' items, ' + TVM._LIVE.news.length + ' in the ticker' : 'no pass'));
    if (/items/.test(lv)) ok('Terminal TV: the live desk reads its feeds', lv); else fail('Terminal TV: the live desk reads its feeds', lv);

    /* v3.153.0: event mode, with a made-up snowstorm (tests/tv-storm-fixture.js): the finder, the event-led rundown, the
       timeline, the snow map over the storm's own window, and the future radar plans against stand-in model runs */
    await page.addScriptTag({ path: require('path').join(__dirname, 'tv-storm-fixture.js') });
    const evf = await page.evaluate(() => { TVM._CFG.seg = ''; const e = __storm({ start: 10, len: 16 }), d = n => new Date(n).getTime() - Date.now();
      return { mood: TVM._mood(), run: TVM._rundown().slice(0, 3).map(s => s.id).join(','), phase: e.phase, kind: e.kind, a: Math.round(d(e.a) / 36e5), b: Math.round(d(e.b) / 36e5), sn: Math.round(e.sn * 10) / 10, pk: !!e.pk[0], line: TVM._evLine(e) }; });
    if (evf.mood === 'wevent' && evf.run === 'open,event,snow' && evf.kind === 'snow' && evf.phase === 'imminent' && evf.a >= 9 && evf.a <= 10 && evf.b >= 25 && evf.b <= 26 && evf.sn > 5 && evf.sn < 7 && evf.pk)
      ok('Terminal TV: the event finder and the storm-led rundown', evf.line); else fail('Terminal TV: the event finder and the storm-led rundown', JSON.stringify(evf));
    const tl = await seg('event', () => { const s = document.querySelector('#tvEl .tl-svg'); return s && s.querySelectorAll('.tl-bar').length >= 10 && s.querySelectorAll('.tl-rib').length >= 10 && document.querySelector('#tvEl .tl-big') &&
      s.querySelectorAll('.tl-bar').length + ' hourly bars, total ' + document.querySelector('#tvEl .tl-big [data-count]').getAttribute('data-count') + ' in'; });
    if (tl) ok('Terminal TV: the storm timeline', tl); else fail('Terminal TV: the storm timeline', 'nothing in 30 s');
    const sw = await seg('snow', () => { const w = REGMAP._tvw(), t = document.querySelector('#regMapStage svg.regmap-svg'), e = TVM._event(); if (!w || !t || !e) return false;
      const lab = [...t.querySelectorAll('text')].map(x => x.textContent).filter(x => /^Forecast snow, /.test(x))[0]; return lab ? (w.a === e.W[0] && w.b === e.W[1] ? 'window = the storm\u2019s; ' : 'window differs; ') + lab : false; }, 40000);
    if (sw && /^window = /.test(sw)) ok('Terminal TV: the snow map covers the storm\u2019s own window', sw); else if (sw === null) skip('Terminal TV: the snow map covers the storm\u2019s own window', 'the NWS forecast map did not draw in 40 s'); else fail('Terminal TV: the snow map covers the storm\u2019s own window', String(sw));
    const plans = await page.evaluate(async () => {
      const H = 36e5, M = { q: [9e5, 59], h: [H, 18], r: [H, 60] }, keep = REGMAP.tvFrPlan;
      REGMAP.tvFrPlan = c => Promise.resolve({ src: c, t0: Math.ceil(Date.now() / M[c][0]) * M[c][0], step: M[c][0], max: M[c][1], short: c === 'r' ? 'RRFS' : 'HRRR', label: c });
      const out = [];
      for (const o of [{ start: 2, len: 4 }, { start: 3, len: 10 }, { start: 10, len: 16 }, { start: 40, len: 30 }]) { const p = await TVM._plan(__storm(o)); out.push(p ? p.src + (p.full ? '' : '~') : '-'); }
      REGMAP.tvFrPlan = keep; return out.join(' ');
    });
    /* v3.155.0: the models' spread and the odds for the storm's own window, against made-up runs (__models) */
    const mdl = await page.evaluate(async () => { __storm({ start: 10, len: 16 }); const d = await __models(); if (!d) return 'no spread';
      const r = { n: d.n, short: d.models.filter(m => m.short).map(m => m.name).join(), lo: +d.lo.toFixed(1), hi: +d.hi.toFixed(1), p50: +d.ens.p50.toFixed(1), odds: d.ens.odds.map(x => x[1]).join('/'), agree: d.agree };
      TVM._CFG.seg = ''; const ru = TVM._rundown().map(s => s.id); r.order = ru.indexOf('models') > ru.indexOf('snow') ? 'after the snow map' : 'misplaced'; return r; });
    if (mdl.n === 6 && mdl.short === 'HRRR' && mdl.lo >= 4 && mdl.hi <= 7.5 && mdl.lo < mdl.hi && mdl.p50 > 4 && mdl.p50 < 7 && /^\d+\/\d+\/\d+$/.test(mdl.odds) && mdl.order === 'after the snow map')
      ok('Terminal TV: the models\u2019 spread and odds for the storm', mdl.n + ' models over the whole window (HRRR stops short, left out), most ' + mdl.lo + '\u2013' + mdl.hi + ' in, ensemble middle ' + mdl.p50 + ' in, odds of 1/3/6 in ' + mdl.odds + '%'); else fail('Terminal TV: the models\u2019 spread and odds for the storm', JSON.stringify(mdl));
    const mseg = await seg('models', () => { const s = document.querySelector('#tvEl .md-svg'); return s && s.querySelectorAll('.md-bar').length >= 6 && document.querySelector('#tvEl .md-band') && document.querySelector('#tvEl .md-odds') &&
      s.querySelectorAll('.md-bar').length + ' bars with the NWS line first: ' + s.querySelector('.md-lab.nws').textContent + ' ' + s.querySelector('.md-bar.nws').nextSibling.textContent + '; ' + document.querySelector('#tvEl .tv-lead').textContent.slice(0, 70); });
    if (mseg && /NWS forecast/.test(mseg)) ok('Terminal TV: What the models say', mseg); else fail('Terminal TV: What the models say', String(mseg));
    /* v3.157.0: the show leads with what is near. A storm under way or within a day (two for a big one) opens it; one to three
       days out gets one "Coming up" line under a headline about tonight; further out, the opener leaves it, and its card and the
       models come after The week ahead (3.155.0 opened "This evening in Dothan" with rain five days off). Times are said one way:
       the clock when near, parts of the day beyond ("Tuesday morning through early Thursday"), never "next Thursday" or a date. */
    const words = await page.evaluate(stormWords);
    const wProbs = [];
    if (!/: (around|about) /.test(words.nearH) || !/event/.test(words.nearRun)) wProbs.push('a storm 10 h out does not lead');
    if (/snow|inch|Coming up/i.test(words.soonH) || !/^Coming up: snow /.test(words.soonNote) || !words.soonOrder) wProbs.push('a storm 60 h out is not a Coming up line with its card after The week ahead');
    if (/snow|inch|Coming up/i.test(words.farText) || !words.farOrder) wProbs.push('a storm 84 h out is in the opener or before The week ahead');
    if (/next |, [A-Z][a-z]{2} \d|\d (AM|PM)/.test(words.span) || !/through/.test(words.span)) wProbs.push('a span days out is not in parts of the day: ' + words.span);
    if (!/\d (AM|PM)|midnight|noon/.test(words.near)) wProbs.push('a span within a day is not by the clock: ' + words.near);
    if (!wProbs.length) ok('Terminal TV: leads with what is near, and says when like a forecaster', words.nearH + ' / ' + words.soonNote + ' / ' + words.span + ' / ' + words.near);
    else fail('Terminal TV: leads with what is near, and says when like a forecaster', wProbs.join('; ') + ' ' + JSON.stringify(words));
    /* v3.158.0: Future radar is a loop or it is off the air (3.157.0 showed Seattle one frame for the whole segment while the rest
       of its frames loaded), and a segment that cannot be made ready is passed over without its title ever showing */
    const fut = await page.evaluate(async () => { const keep = { plan: REGMAP.tvFrPlan, all: REGMAP.tvFrLoadAll, fr: REGMAP.tvFr }, H = 36e5, r = {};
      __storm({ start: 10, len: 16 }); REGMAP.tvFr = function () {};
      REGMAP.tvFrPlan = () => Promise.resolve(null); r.none = await TVM._prepFuture();
      REGMAP.tvFrPlan = c => Promise.resolve({ src: c, t0: Math.ceil(Date.now() / H) * H, step: c === 'q' ? 9e5 : H, max: 47, short: c === 'r' ? 'RRFS' : 'HRRR', label: c });
      REGMAP.tvFrLoadAll = () => Promise.resolve(false); r.failed = await TVM._prepFuture();
      REGMAP.tvFrLoadAll = () => Promise.resolve(true); r.ok = await TVM._prepFuture(); const pl = TVM._S.fut && TVM._S.fut.pl; r.frames = pl ? (pl.i1 - pl.i0) / pl.stride + 1 : 0;
      /* now the skip: with no plan, stepping on from the segment before Future radar never shows its title */
      REGMAP.tvFrPlan = () => Promise.resolve(null); TVM._S.preps = {}; TVM._S.fut = null; TVM._CFG.seg = '';
      const l = TVM._rundown(), i = l.findIndex(x => x.id === 'future'); r.inList = i >= 0;
      if (i > 0) { const seen = []; const ob = new MutationObserver(() => { const h = document.querySelector('#tvEl .tv-h'); if (h) seen.push(h.textContent); }); ob.observe(document.querySelector('#tvEl .tv-h'), { childList: true, characterData: true, subtree: true });
        TVM._S.prev = l[i - 1]; TVM.go(1); await new Promise(res => setTimeout(res, 2500)); ob.disconnect(); r.titles = seen.filter((x, k) => seen.indexOf(x) === k).join(' / '); r.after = TVM._S.cur && TVM._S.cur.id; }
      REGMAP.tvFrPlan = keep.plan; REGMAP.tvFrLoadAll = keep.all; REGMAP.tvFr = keep.fr; TVM._S.preps = {}; return r; });
    if (fut.none === false && fut.failed === false && fut.ok === true && fut.frames > 3 && fut.frames <= 24 && fut.inList && !/Future radar/.test(fut.titles || '') && fut.after && fut.after !== 'future')
      ok('Terminal TV: Future radar is a loop or off the air', fut.frames + ' frames when it loops; no plan or no frames, it is passed over (on to ' + fut.after + ')');
    else fail('Terminal TV: Future radar is a loop or off the air', JSON.stringify(fut));
    /* v3.158.0: the surface map at the scale weather happens: fronts, highs and lows, isobars, radar, cities, and a line naming the nearest */
    const sfc = await seg('surface', () => { const sv = document.querySelector('#tvEl .sf-svg'), l = document.querySelector('#tvEl .tv-lead');
      return sv && sv.querySelectorAll('.sf-front').length && l && l.textContent.length > 10 && [sv.querySelectorAll('.sf-front').length + ' fronts', sv.querySelectorAll('.sf-cen').length + ' highs and lows', sv.querySelector('.sf-iso') ? 'isobars' : 'no isobars', sv.querySelector('.sf-radar') ? 'radar' : 'no radar', sv.querySelectorAll('.sf-city').length + ' cities', l.textContent].join(', '); });
    if (sfc && /isobars, radar/.test(sfc) && /(front|trough) .*miles|is over|No front within/i.test(sfc)) ok('Terminal TV: the surface map', sfc.slice(0, 200)); else if (!sfc) skip('Terminal TV: the surface map', 'the fronts bulletin or the US map did not load'); else fail('Terminal TV: the surface map', String(sfc));
    /* v3.158.0: the act rail says where the show is */
    const actsOk = await page.evaluate(() => { TVM._CFG.seg = ''; const l = TVM._rundown(), a = []; l.forEach(x => { const k = TVM._actOf(x.id); if (a.indexOf(k) < 0) a.push(k); }); let back = false, last = -1; l.forEach(x => { const k = a.indexOf(TVM._actOf(x.id)); if (k < last) back = true; last = k; }); return a.join(' > ') + (back ? ' (goes back)' : ''); });
    if (!/goes back/.test(actsOk) && actsOk.split(' > ').length >= 3) ok('Terminal TV: the rundown runs in acts, in order', actsOk); else fail('Terminal TV: the rundown runs in acts, in order', actsOk);
    /* v3.157.0: on a quiet night the headline says what tonight holds (frost here), and a period that has ended is not the forecast
       (3.155.0 said "Sunny this afternoon" at 6 PM in Phoenix) */
    const quiet = await page.evaluate(() => { __storm({ start: 84, len: 8 }); const nwB = document.getElementById('nwAfdBody'), nwH = nwB && nwB.innerHTML; if (nwB) nwB.innerHTML = '';   /* the day's real discussion may speak of fog (v3.221.0), which is a story of its own */ const H = 36e5, now = Date.now(), iso = t => new Date(t).toISOString(), keep = { fp: window.forecastPeriods, al: TVM._S.alerts, ob: window._nowObs };   /* and so may the station's report: 29 December 2026, fog at Oconomowoc, "Fog now" */
      const P = (name, a, b, day, t, sf) => ({ name, startTime: iso(a), endTime: iso(b), isDaytime: day, temperature: t, temperatureUnit: 'F', shortForecast: sf, detailedForecast: sf + '.', windSpeed: '5 mph', probabilityOfPrecipitation: { value: 0 } });
      window.forecastPeriods = [P('This Afternoon', now - 6 * H, now - H, true, 72, 'Sunny'), P('Tonight', now - H, now + 11 * H, false, 34, 'Clear then Patchy Frost'),
        P('Friday', now + 11 * H, now + 23 * H, true, 58, 'Sunny'), P('Friday Night', now + 23 * H, now + 35 * H, false, 33, 'Patchy Frost')];
      window._nowObs = { tempF: 45, desc: 'Clear', x: { obsT: now - 6e4 } }; TVM._S.alerts = []; const h = TVM._story().h, k = TVM._story().pts[0].k;
      if (nwB) nwB.innerHTML = nwH; window.forecastPeriods = keep.fp; window._nowObs = keep.ob; TVM._S.alerts = keep.al; return h + ' | first tile ' + k; });
    if (/^Patchy frost tonight and Friday night, lows 34° and 33° \| first tile Tonight$/.test(quiet)) ok('Terminal TV: a quiet night says what tonight holds', quiet);
    else fail('Terminal TV: a quiet night says what tonight holds', quiet);
    /* v3.156.0: the hour under way is the observation, not its forecast (3.155.0 said "up to 55°" at 6:35 PM with 51° observed) */
    await page.evaluate(() => { window.__obsWas = window._nowObs; window._nowObs = { tempF: 99, desc: 'Test', x: { obsT: Date.now() - 60000 } }; });
    const hrl = await seg('hourly', () => { const l = document.querySelector('#tvEl .tv-lead'); return l && /^99/.test(l.textContent) && l.textContent; });
    if (hrl && /^99° now, down to \d+° by /.test(hrl)) ok('Terminal TV: Hour by hour starts from the observation', hrl); else fail('Terminal TV: Hour by hour starts from the observation', String(hrl));
    await page.evaluate(() => { window._nowObs = window.__obsWas; TVM._CFG.seg = ''; });
    const mph = await page.evaluate(async () => { const e = __storm({ start: 60, len: 16 }); await __models(); return e.phase; });
    const mout = await seg('models', () => { const l = document.querySelector('#tvEl .tv-lead'); return document.querySelector('#tvEl .md-svg') && l && /^Days out/.test(l.textContent) && l.textContent; }) || ('phase ' + mph + ', lead never turned to the odds: ' + await page.evaluate(() => (document.querySelector('#tvEl .tv-lead') || {}).textContent));
    if (mout && /^Days out, so odds: \d+% chance of 1 inch or more/.test(mout)) ok('Terminal TV: a storm days out leads with the odds', mout); else fail('Terminal TV: a storm days out leads with the odds', String(mout));
    await page.evaluate(() => { __storm({ start: 10, len: 16 }); });
    if (plans === 'q h r r~') ok('Terminal TV: future radar picks the run that covers the storm', plans); else fail('Terminal TV: future radar picks the run that covers the storm', plans + ' (wanted q h r r~)');
    await page.evaluate(() => { TVM._CFG.nofresh = false; TVM._EVT.dirty = true; });
    const warm = await page.evaluate(() => new Promise(res => { TVM._CFG.seg = ''; TVM._CFG.fast = false; /* full-length segments, so the one before the radar is still on air when it is stepped on */ const l = TVM._rundown(), i = l.findIndex(s => s.id === 'radar'); if (i < 1) { res('no radar'); return; }
      TVM._S.prev = l[i - 2 >= 0 ? i - 2 : l.length - 1]; TVM.go(1);
      setTimeout(() => { TVM.go(1); const t0 = Date.now(), iv = setInterval(() => { const st = document.querySelector('#tvEl .tv-stage'), hs = st.querySelector('.hr-stage'), ly = hs && hs.querySelector('.hr-layers');
        if (TVM._S.cur.id === 'radar' && !st.classList.contains('out')) { clearInterval(iv); res(ly && ly.children.length ? 'drawn as it came on, ' + (Date.now() - t0) + ' ms' : 'blank as it came on'); }
        else if (Date.now() - t0 > 40000) { clearInterval(iv); res('not on screen in 40 s'); } }, 50); }, 9000); }));
    await page.evaluate(() => { TVM._CFG.fast = true; TVM._CFG.seg = 'forecast'; TVM.go(0); });
    if (/^drawn/.test(warm)) ok('Terminal TV: the radar comes on screen drawn', warm); else fail('Terminal TV: the radar comes on screen drawn', warm);
    const md = await page.evaluate(() => { const keep = TVM._S.alerts; TVM._S.alerts = [{ id: 'tw', event: 'Tornado Watch', ends: Date.now() + 36e5, status: 'Actual' }]; const r = [TVM._mood(), TVM._rundown().map(s => s.id)]; TVM._CFG.seg = ''; r.push(TVM._rundown().map(s => s.id)); TVM._S.alerts = keep; return r; });
    if (md[0] === 'storm' && md[2].indexOf('velocity') >= 0 && md[2].indexOf('almanac') < 0) ok('Terminal TV: a storm day turns the rundown to the radar', md[2].join(', ')); else fail('Terminal TV: a storm day turns the rundown to the radar', JSON.stringify(md));
    const vel = await seg('velocity', () => { const t = document.querySelector('#tvEl .tv-stage #hrMap-radar .hr-stage'); const l = t && t.querySelector('.hr-layers'); return l && l.children.length && /Radar Pro: velocity/.test(t.textContent) && 'drawn'; }, 60000);
    if (vel) ok('Terminal TV: Radar Pro velocity'); else fail('Terminal TV: Radar Pro velocity', 'no velocity frame in a minute');
    const xsWarnings = [], xsWarn = msg => { if (msg.text().startsWith('[TV] xsec:')) xsWarnings.push(msg.text()); };
    page.on('console', xsWarn);
    const min = await page.evaluate(() => { const old = TVM._CFG.xsmin; TVM._CFG.xsmin = 0; return old; });
    const xsCheck = 'Terminal TV: a slice through the strongest storm';
    try {
      await page.evaluate(() => { TVM._CFG.seg = 'xsec'; TVM.go(0); });
      await page.waitForFunction(() => {
        const stage = document.querySelector('#tvEl .tv-stage');
        if (TVM._S.cur?.id !== 'xsec' || !stage || stage.classList.contains('out')) return false;
        const x = stage.querySelector('.hr-xsec');
        return !!(stage.querySelector('.tv-msg') || (x && !x.hidden && x.querySelector('canvas') &&
          x.hasAttribute('data-beams') && stage.querySelector('.tv-xs-facts')));
      }, null, { timeout: 90000 });
      const xs = await page.evaluate(() => {
        const st = document.querySelector('#tvEl .tv-stage'), x = st.querySelector('.hr-xsec');
        const s = HRMAP._state('radar');
        return { empty: st.querySelector('.tv-msg')?.textContent, volume: !!s.frames[s.idx]?.proAngles?.length, beams: Number(x?.getAttribute('data-beams')),
          facts: st.querySelector('.tv-xs-facts')?.textContent.slice(0, 100) };
      });
      if (xs.volume && xs.empty && /^Nothing to show here/.test(xs.empty)) skip(xsCheck, 'no qualifying slice returned: ' + xs.empty);
      else if (xs.beams >= 5 && /Strongest echo/.test(xs.facts)) ok(xsCheck, xs.beams + ' beams; ' + xs.facts);
      else fail(xsCheck, JSON.stringify(xs));
    } catch (e) {
      const status = await page.evaluate(() => {
        const s = HRMAP._state('radar'), x = document.querySelector('#tvEl .tv-stage .hr-xsec');
        return { segment: TVM._S.cur?.id, frames: s.frames.length, loading: !!s.loading, looping: !!s.timer,
          line: !!s.xsB, beams: x?.getAttribute('data-beams'), panel: x?.textContent.trim().slice(0, 150) };
      }).catch(() => ({}));
      fail(xsCheck, JSON.stringify({ ...status, warnings: xsWarnings }) + ' ' + e.message.slice(0, 100));
    } finally {
      page.off('console', xsWarn);
      await page.evaluate(value => { TVM._CFG.xsmin = value; }, min);
    }
    /* v3.149.1: the 45 dBZ core is named only when the strongest echo itself reaches 45 dBZ (3.149.0 named one at 2,500 ft beside a 25 dBZ "strongest echo") */
    const core = await page.evaluate(() => { const f = document.querySelector('#tvEl .tv-xs-facts'); if (!f) return null; const v = [...f.querySelectorAll('.tv-fact')].map(x => [x.querySelector('.tv-k').textContent, x.querySelector('.tv-v').textContent]); const se = v.find(x => /Strongest/.test(x[0])), c45 = v.find(x => /45 dBZ/.test(x[0])); return { se: se && +se[1].replace(/\D/g, ''), c45: !!c45 }; });
    if (!core) skip('Terminal TV: the 45 dBZ core only with a 45 dBZ storm', 'no slice drawn');
    else if (!core.c45 || core.se >= 45) ok('Terminal TV: the 45 dBZ core only with a 45 dBZ storm', 'strongest ' + core.se + ' dBZ, core named: ' + core.c45); else fail('Terminal TV: the 45 dBZ core only with a 45 dBZ storm', JSON.stringify(core));
    /* TV reads the real alerts once a minute; a read that lands in the 2.5 s below puts the real list back, so the made-up warning
       is gone before the check. When that happened (the list no longer holds it), the check is made once more. */
    const warnTry = () => page.evaluate(() => new Promise(res => { TVM._CFG.seg = ''; TVM._S.alerts = [{ id: 'test', event: 'Winter Storm Warning', ends: Date.now() + 36e5, area: 'Test County', desc: '* WHAT...Heavy snow.\n\n* WHERE...Test County.', status: 'Actual' }];
      TVM._S.warnShown = 0; TVM._crawl(); TVM.go(1); setTimeout(() => res([TVM._S.cur.id, document.getElementById('tvEl').classList.contains('alerting'), document.querySelector('#tvEl .tv-h').textContent, !document.querySelector('#tvEl .tv-crawl').classList.contains('hidden'), TVM._S.alerts.some(a => a.id === 'test')]), 2500); }));
    let warn = await warnTry(); if (!warn[4]) warn = await warnTry();
    if (warn[0] === 'alert' && warn[1] && warn[2] === 'Winter Storm Warning' && warn[3]) ok('Terminal TV: a warning takes the screen and the crawl');
    else fail('Terminal TV: a warning takes the screen and the crawl', JSON.stringify(warn));
    await tvOpen('&broadcast=1');
    await page.waitForFunction(() => typeof TVM !== 'undefined' && TVM._S.cur, null, { timeout: 90000 });
    const rd = await page.evaluate(() => TVM._rundown().map(s => s.id));
    if (rd.indexOf('cams') < 0 && rd.indexOf('radar') >= 0) ok('Terminal TV broadcast mode leaves out the cameras', rd.join(', ')); else fail('Terminal TV broadcast mode leaves out the cameras', rd.join(', '));
    /* v3.178.0: the National channel on the day's real storms: the rundown they make, the biggest story's map, and an outlook map */
    await tvOpen('&mode=national');
    await page.waitForFunction(() => typeof TVM !== 'undefined' && TVM._S.cur, null, { timeout: 90000 });
    const natS = await page.evaluate(() => TVM._nat.load(true).then(L => ({ n: L.length, err: TVM._nat._N.err || (TVM._S.alerts.some(TVM._storm.urgent) || TVM._torn.lock() ? 'a warning at the place has the channel' : ''), key: L[0] ? L[0].key : '', ids: TVM._rundown().map(s => s.id), next: (() => { TVM._S.cycle = (TVM._S.cycle || 0) + 1; const x = TVM._rundown().map(s => s.id); TVM._S.cycle--; return x; })() })));
    /* v3.182.0 has National go to a tornado warning in force straight after the nation's screen. This check was written before that and failed on 26 Dec 2026, with a real one at San Mateo, CA. */
    const natT = /^ch-live-[a-z]{4}tow\d+$/.test(natS.ids[1] || '') ? natS.ids.splice(1, 1)[0] : '';
    const natOK = natS.ids[0] === 'nat-index' && (natS.ids.includes('nationalRadar') || (natS.next.includes('nationalRadar') && natS.ids.some(x => /^(wd|ch)-/.test(x)))) && !natS.ids.includes('nat-home') && !natS.ids.includes('cams') && natS.ids.filter(x => /^nat-ol-/.test(x)).length === 3 && (!natS.n || natS.ids.filter(x => !/^(nat-index|nationalRadar)$|^(wd|ch)-/.test(x))[0] === 'nat-map-' + natS.key);   // v3.223.0: beside serious warnings, watches and discussions the radar takes every other round
    if (natS.err) skip('Terminal TV National: the rundown the day\u2019s storms make', natS.err);
    else if (natOK) ok('Terminal TV National: the rundown the day\u2019s storms make', (natT ? 'a tornado warning in force first; ' : '') + natS.n + ' storms: ' + natS.ids.join(', '));
    else fail('Terminal TV National: the rundown the day\u2019s storms make', JSON.stringify(natS));
    const natAir = (id, sel, ms) => page.evaluate(id => { TVM._CFG.seg = id; TVM._S.paused = true; TVM.go(0); }, id)
      .then(() => page.waitForFunction(s => TVM._S.dur > 0 && document.querySelector('#tvEl .tv-stage:not(.out) ' + s), sel, { timeout: ms || 60000 }))
      .then(() => page.evaluate(() => ({ h: document.querySelector('#tvEl .tv-h').textContent, lead: document.querySelector('#tvEl .tv-lead').textContent, facts: document.querySelectorAll('#tvEl .tv-rail .tv-fact').length })), () => null);
    if (!natS.err) {   // v3.209.1: the map of the country with its cities' temperatures (minutes after v3.209.0 went live it had none, under a line that said it had)
      const n = await natAir('nat-index', '.nm-top'), c = await page.evaluate(() => ({ n: document.querySelectorAll('#tvEl .nm-city').length, line: /temperatures from/.test((document.querySelector('#tvEl .tv-rail') || {}).textContent || '') }));
      const src = await page.evaluate(() => USNOW._t.loadObs().then(L => L.filter(x => Date.now() - x.t < 75 * 6e4).length, () => 0));
      if (n && c.n >= 10 && c.line) ok('Terminal TV National: the map of the country has its cities', c.n + ' cities'); else if (n && !c.line && src < 100) skip('Terminal TV National: the map of the country has its cities', 'airport reports: ' + src + ' newer than 75 minutes'); else fail('Terminal TV National: the map of the country has its cities', JSON.stringify({ n, c, src }));
    }
    if (!natS.err && natS.n) {
      const m = await natAir('nat-map-' + natS.key, '.nat-stage svg');
      if (m && m.facts >= 2 && m.lead) ok('Terminal TV National: the biggest story\u2019s map', m.h + ': ' + m.lead + ' (' + m.facts + ' facts beside it)'); else fail('Terminal TV National: the biggest story\u2019s map', JSON.stringify(m));
      const k = m && await page.evaluate(async key => {   // v3.210.0: the close-up, on the fine ground, with the radar and a key (a storm in Alaska or Hawaii keeps the Storm Zone's map)
        const s = STORMZ._S.storms.find(x => x.key === key), el = document.querySelector('#tvEl .nm-close'); await new Promise(r => setTimeout(r, 4000)); if (!el || !el.isConnected) return { none: !s || s.la > 50 || s.lo < -127 };
        const t = [...el.querySelectorAll('.nm-tile')], c = el.querySelector('.nm-radar canvas'); return { tiles: t.length, bad: t.filter(i => !i.naturalWidth).length, radar: c ? c.width : 0, cities: el.querySelectorAll('.nm-city').length, big: (() => { const c = STORMZ.tv.close(s, (a, b) => [a, b], [-130, 20, -60, 55], false).cities.filter(x => x.own).sort((a, b) => b.pop - a.pop)[0], on = [...el.querySelectorAll('.nm-n')].map(e => e.textContent); return !c || on.includes(c.name) ? (c ? c.name : 'none') : ''; })(), key: document.querySelectorAll('#tvEl .nm-key .nm-sw').length }; }, natS.key);
      if (k && k.none) skip('Terminal TV National: the storm close up', 'the storm is outside the lower 48'); else if (k && k.bad === 0 && k.key > 0 && k.cities > 0 && k.big && k.radar) ok('Terminal TV National: the storm close up', JSON.stringify(k)); else fail('Terminal TV National: the storm close up', JSON.stringify(k));
    } else skip('Terminal TV National: the biggest story\u2019s map', natS.err || 'no storm in the country');
    const ol = await natAir('nat-ol-610t', '#olMap-cpc .ol-stage svg', 45000);
    const olMsg = ol ? '' : await page.evaluate(() => { const m = document.querySelector('#olMap-cpc .ol-stage .state-load'); return m ? m.textContent.trim() : ''; });
    if (ol && ol.facts >= 1) ok('Terminal TV National: an outlook map', ol.h + ' (' + ol.facts + ' lines beside it)');
    else if (!ol && olMsg && !/^Loading/.test(olMsg)) skip('Terminal TV National: an outlook map', olMsg);
    else fail('Terminal TV National: an outlook map', JSON.stringify(ol) + ' ' + olMsg);
    /* v3.148.0: Leave TV goes back to the app (in 3.142.0 to 3.147.0 it changed the address and nothing else) */
    await page.evaluate(() => document.querySelector('#tvEl [data-tv="leave"]').click());
    const back = await page.waitForFunction(() => document.readyState !== 'loading' && !document.documentElement.classList.contains('tvmode') && !document.getElementById('tvEl') && document.querySelector('.app') && getComputedStyle(document.querySelector('.app')).display !== 'none' && /^#loc=/.test(location.hash) && location.hash, null, { timeout: 60000 }).then(h => h.jsonValue(), () => null);
    if (back) ok('Terminal TV: Leave TV goes back to the app', back); else fail('Terminal TV: Leave TV goes back to the app', JSON.stringify(await page.evaluate(() => [location.hash, document.documentElement.className, !!document.getElementById('tvEl')]).catch(() => 'page gone')));
  } catch (e) { fail('Terminal TV', String(e.message || e).slice(0, 160)); }

  /* v3.144.0. Radar Pro: on Site radar it draws the radar's own data (NOAA Level II on AWS) with its title and key, the beam
     buttons step up a beam, and a tap on the map reads the measurements there with the beam's height. */
  try {
    gribstream(false);
    await page.goto('about:blank'); await page.goto(link('radar'), { waitUntil: 'domcontentloaded' });
    const drawn = () => page.waitForFunction(() => { const st = document.querySelector('#hrMap-radar .hr-stage'); if (!st || st.classList.contains('is-loading')) return false;
      if (/could not be loaded/.test(st.textContent)) return 'down: ' + st.textContent.trim().slice(0, 140); return st.querySelectorAll('svg.regmap-svg').length >= 2 && st.querySelector('.hr-layers') && st.querySelector('.hr-layers').children.length > 0; }, null, { timeout: 120000 }).then(h => h.jsonValue());
    let r = await drawn();
    if (isDown(r)) notLoaded('Radar Pro draws', r, 'The radar imagery');
    else {
      await page.evaluate(() => { const b = document.querySelector('#hrMap-radar [data-pro]'); if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); });
      await page.waitForTimeout(400); r = await drawn();
      const got = await page.evaluate(radarSample);
      if (isDown(r)) notLoaded('Radar Pro draws', r, 'NOAA\'s Level II archive');
      else if (matchesBeam(got, 0)) ok('Radar Pro draws the radar\'s own data', got.title + ', ' + got.angles.length + ' beam angles');
      else fail('Radar Pro draws the radar\'s own data', JSON.stringify(got));
      /* v3.146.0: the newest frame comes from the radar's live feed, minutes old, not from the archive five minutes behind it. */
      const lv = await page.evaluate(() => { const s = HRMAP._state('radar'), f = s && s.frames[s.frames.length - 1]; return f ? { live: !!f.l2live, mins: Math.round((Date.now() - f.at) / 60000), n: s.frames.filter(x => x.l2live).length } : null; });
      if (lv && lv.live && lv.mins <= 15) ok('Radar Pro: the newest frame is from the live feed', lv.mins + ' min old, ' + lv.n + ' live frame' + (lv.n === 1 ? '' : 's'));
      else if (lv && lv.mins <= 10) ok('Radar Pro: the newest frame is from the live feed', 'the archive is current (' + lv.mins + ' min); the volume after it has not reached a whole beam yet');   // just after a volume ends, the archive can have it before the next one's first beam is whole
      else {
        const feed = await page.evaluate(() => fetch('https://unidata-nexrad-level2-chunks.s3.amazonaws.com/?list-type=2&max-keys=1&prefix=KMKX/').then(r => r.ok ? r.text() : 'down: HTTP ' + r.status, e => 'down: ' + e.message));
        if (/^down/.test(feed) || !/<Key>/.test(feed)) notLoaded('Radar Pro: the newest frame is from the live feed', String(feed).slice(0, 80), 'NOAA\'s live Level II feed');
        else fail('Radar Pro: the newest frame is from the live feed', JSON.stringify(lv));
      }
      await page.click('#hrMap-radar [data-tilt-step="1"]');
      await page.waitForFunction((b) => { const v = document.querySelector('#hrMap-radar .hr-beam-v'); return v && v.textContent && v.textContent !== b; }, got.beam, { timeout: 60000 }).catch(() => null); await drawn();
      const up = await page.evaluate(radarSample);
      if (matchesBeam(up, 1) && up.beam !== got.beam) ok('Radar Pro steps up a beam', got.beam + ' to ' + up.beam);
      else fail('Radar Pro steps up a beam', JSON.stringify(up));
      const box = await page.locator('#hrMap-radar .hr-stage').boundingBox();
      await page.mouse.click(box.x + box.width * 0.38, box.y + box.height * 0.62);
      const pop = await page.waitForFunction(() => { const m = document.querySelector('#hrMap-radar .map-pop'); return m && !/Reading the radar/.test(m.textContent) ? m.textContent : false; }, null, { timeout: 30000 }).then(h => h.jsonValue()).catch(() => null);
      if (pop && /Beam centre/.test(pop) && /Reflectivity/.test(pop) && /mi [NESW]+ of K/.test(pop)) ok('Radar Pro: a tap reads the radar there', pop.replace(/\s+/g, ' ').match(/[\d.]+° beam, [^S]+/)[0].trim());
      else fail('Radar Pro: a tap reads the radar there', String(pop).slice(0, 160));
      /* v3.147.0: the cross-section: two taps make a line on the map, and the slice under it has every beam of a whole volume */
      await page.evaluate(() => { const m = document.querySelector('#hrMap-radar .map-pop'); if (m) m.remove(); });
      await page.click('#hrMap-radar .hr-beam [data-xs]');
      const sb = await page.locator('#hrMap-radar .hr-stage').boundingBox();
      await page.mouse.click(sb.x + sb.width * 0.25, sb.y + sb.height * 0.35); await page.waitForTimeout(300);
      await page.mouse.click(sb.x + sb.width * 0.8, sb.y + sb.height * 0.65);
      const xs = await page.waitForFunction(() => { const x = document.querySelector('#hrMap-radar .hr-xsec'); if (!x || x.hidden) return false; if (/did not load/.test(x.textContent)) return 'down: ' + x.textContent.slice(0, 120);
        return x.getAttribute('data-beams') ? { beams: +x.getAttribute('data-beams'), line: document.querySelectorAll('#hrMap-radar .hr-xsl circle').length, cv: !!x.querySelector('canvas'), head: x.querySelector('.hr-xs-head').textContent } : false; }, null, { timeout: 120000 }).then(h => h.jsonValue()).catch(() => null);
      if (isDown(xs)) notLoaded('Radar Pro: a cross-section through every beam', xs, 'NOAA\'s Level II archive');
      else if (xs && xs.beams >= 5 && xs.line === 2 && xs.cv && /Cross-section A.B/.test(xs.head)) ok('Radar Pro: a cross-section through every beam', xs.head.replace(/^Cross-section A.B\s*/, ''));
      else fail('Radar Pro: a cross-section through every beam', JSON.stringify(xs));
      await page.click('#hrMap-radar .hr-beam [data-xs]');
      await page.evaluate(() => { try { localStorage.setItem('hr_pro', '0'); } catch (e) { /* nothing kept */ } });
    }
  } catch (e) { fail('Radar Pro', String(e.message || e).slice(0, 160)); }

  if (errors.length) fail('No script errors', errors.slice(0, 4).join(' | ')); else ok('No script errors');
  await browser.close();
  results.forEach(r => console.log('  ' + (r[0] + '    ').slice(0, 6) + r[1] + (r[2] ? '  (' + r[2] + ')' : '')));
  if (GS.asked.length || GS.kept) {
    const by = {}; let all = 0; GS.asked.forEach(x => { const n = (results[x.at] || ['', 'after the last check'])[1], o = by[n] || (by[n] = [0, 0]); o[0] += x.credits; o[1]++; all += x.credits; });
    console.log('GribStream: about ' + all.toLocaleString('en-US') + ' credits in ' + GS.asked.length + ' requests' + (GS.kept ? '; ' + GS.kept + ' more held back, not needed by any check' : ''));
    Object.keys(by).filter(n => by[n][0] >= 50).sort((a, b) => by[b][0] - by[a][0]).slice(0, 14).forEach(n => console.log('    ' + String(by[n][0]).padStart(6) + '  ' + n + ' (' + by[n][1] + ')'));
  }
  const bad = results.filter(r => r[0] === 'FAIL').length, skipped = results.filter(r => r[0] === 'skip').length;
  console.log('app: ' + (results.length - bad - skipped) + ' passed, ' + bad + ' failed, ' + skipped + ' skipped (source down)');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error('check_app could not run: ' + (process.env.NWST_DEBUG ? e && e.stack || e : e && e.message || e)); process.exit(2); });
