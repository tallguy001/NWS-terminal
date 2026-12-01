'use strict';
/* The app end to end, the way a person uses it: a place is loaded by its link, and each screen is opened in turn.
   The page reaches the live sources itself (api.weather.gov and the rest), so this needs the network.

   Checked: the place resolves; Radar draws with its shields; Save image and zoom work; satellite draws from the Imagery
   choice; the regional maps draw with their shields; each outlook section draws its My region frame, a tap on a shield
   reaches the map under it, and Save image works there; every section opens; the Windy map screen offers no retired model;
   on a phone the radar and the outlook maps open in their narrow frame, and radar zooms and both save; and nothing throws
   a script error anywhere.

   Works against the test server (the app's own /api routes answer 404 there, as a source that is down would) and against
   the live site, which is the check to run after a push.

   Usage: node tests/check_app.cjs <base url> [place, e.g. "Oconomowoc, WI"]
   Exit: 0 pass, 1 a check failed, 3 the place could not be loaded (nothing was tested). */
const { launch, codeFault } = require('./lib.cjs');
const base = process.argv[2], place = process.argv[3] || 'Oconomowoc, WI';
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
  const open = async (sec) => { await page.goto(link(sec), { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' }); };
  const stageReady = (sel) => page.waitForFunction((sel) => {
    var st = document.querySelector(sel); if (!st || st.classList.contains('is-loading')) return false;
    if (!st.querySelector('svg.regmap-svg') && /could not be loaded|needs a connection/.test(st.textContent)) return 'down: ' + st.textContent.trim().slice(0, 160);
    var box = st.querySelector('.hr-layers');
    return st.querySelectorAll('svg.regmap-svg').length >= 2 && box && box.children.length > 0 && Array.prototype.every.call(box.querySelectorAll('img'), function (im) { return im.complete && im.naturalWidth > 0; });
  }, sel, { timeout: 120000 }).then(h => h.jsonValue());
  const marks = (sel) => page.evaluate((sel) => { var svgs = document.querySelectorAll(sel + ' svg.regmap-svg'), top = svgs[svgs.length - 1]; if (!top) return null; var h = top.outerHTML;
    return { shields: (h.match(/fill:#1C4FA1/g) || []).length, oldTags: (h.match(/>(I-|US )[0-9A-Z]+<\/text>/g) || []).length, orange: /#F0915A/i.test(h), yellow: /#FFE28A/i.test(h) }; }, sel);
  const saved = (mod, sel) => page.evaluate((a) => new Promise(function (res) {
    var M = window[a[0]]; M._lastExport = null; var b = document.querySelector(a[1] + ' [data-save]'); if (!b) return res('no Save image button'); b.click();
    var n = 0, t = setInterval(function () { var cv = M._lastExport; if (cv) { clearInterval(t); res(cv.width > 100 && cv.height > 100 ? '' : 'an empty picture'); } else if (++n > 100) { clearInterval(t); res('no picture after 25 seconds'); } }, 250); }), [mod, sel]);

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
  }

  // 4. the regional maps
  await open('regional');
  try { await page.waitForFunction(() => { var s = document.getElementById('regMapStage'); return s && s.querySelector('.regmap-svg') && !s.classList.contains('is-loading') && /#1C4FA1/i.test(s.innerHTML); }, null, { timeout: 120000 }); ok('Regional maps draw', 'with interstate shields'); }
  catch (e) { const t = await page.evaluate(() => ((document.getElementById('regMapStage') || {}).innerText || '').replace(/\s+/g, ' ').trim().slice(0, 100)); if (/could not|unavailable|no data|offline/i.test(t)) notLoaded('Regional maps draw', t, 'the observations source'); else fail('Regional maps draw', 'no map with shields after two minutes: ' + t); }

  // 5. the outlook sections
  const olReady = (k) => page.waitForFunction((k) => { var st = document.querySelector('#olMap-' + k + ' .ol-stage'); if (!st || st.classList.contains('is-loading')) return false; if (/could not be loaded/.test(st.textContent)) return 'down: ' + st.textContent.trim().slice(0, 160); return !!st.querySelector('svg.regmap-svg'); }, k, { timeout: 120000 }).then(h => h.jsonValue());
  for (const k of ['spc', 'wpc', 'cpc']) {
    const name = k.toUpperCase() + ' outlooks draw';
    try {
      await open(k); let d = await olReady(k);
      if (!isDown(d)) { await page.evaluate((k) => { var b = document.querySelector('#olMap-' + k + ' [data-v="region"]'); if (b) b.click(); }, k); await page.waitForTimeout(500); d = await olReady(k); }
      if (isDown(d)) { notLoaded(name, d, 'the outlook source'); continue; }
      const m = await marks('#olMap-' + k + ' .ol-stage');
      if (m && m.shields && !m.oldTags && !m.orange) ok(name, m.shields + ' interstate shields on My region'); else fail(name, JSON.stringify(m));
      // a shield must not swallow a tap meant for the outlook area under it
      const through = await page.evaluate((k) => { var svg = document.querySelector('#olMap-' + k + ' .ol-stage svg.regmap-svg'), g = null; Array.prototype.forEach.call(svg.children, function (x) { var r = x.tagName.toLowerCase() === 'g' ? x.querySelector('rect') : null; if (!g && r && x.querySelector('text') && /fill:#(1C4FA1|F8FAFC)/i.test(r.getAttribute('style') || '')) g = x; });
        if (!g) return 'no shield'; var b = g.getBoundingClientRect(); g.scrollIntoView({ block: 'center' }); b = g.getBoundingClientRect(); var hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return hit && g.contains(hit) ? 'the shield takes the tap' : ''; }, k);
      if (through) fail('A tap passes through a shield (' + k.toUpperCase() + ')', through); else ok('A tap passes through a shield (' + k.toUpperCase() + ')');
      if (k === 'wpc') { const s = await saved('OLMAP', '#olMap-wpc'); if (s) fail('Save image on an outlook map', s); else ok('Save image on an outlook map'); }
    } catch (e) { fail(name, 'nothing after two minutes'); }
  }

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

  // 8. on a phone: radar opens in the narrow frame, zooms, and saves a picture of that shape (v3.93.0)
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
  phone.on('pageerror', e => errors.push('on a phone: ' + String(e && e.message || e)));
  const phoneReady = () => phone.waitForFunction(() => {
    var st = document.querySelector('#hrMap-radar .hr-stage'); if (!st || st.classList.contains('is-loading')) return false;
    if (!st.querySelector('svg.regmap-svg') && /could not be loaded|needs a connection/.test(st.textContent)) return 'down: ' + st.textContent.trim().slice(0, 160);
    return st.querySelectorAll('svg.regmap-svg').length >= 2;
  }, null, { timeout: 120000 }).then(h => h.jsonValue());
  try {
    await phone.goto(link('radar'), { waitUntil: 'domcontentloaded' });
    const pr = await phoneReady();
    if (isDown(pr)) notLoaded('Radar on a phone', pr, 'the radar imagery source');
    else {
      const shape = () => phone.evaluate(() => { var st = document.querySelector('#hrMap-radar .hr-stage'), sv = st.querySelectorAll('svg.regmap-svg'), r = st.getBoundingClientRect(); return { box: sv[sv.length - 1].getAttribute('viewBox'), w: Math.round(r.width), h: Math.round(r.height), half: HRMAP._state('radar').half }; });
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
    const od = await phone.waitForFunction(() => { var st = document.querySelector('#olMap-wpc .ol-stage'); if (!st || st.classList.contains('is-loading')) return false; if (/could not be loaded/.test(st.textContent)) return 'down: ' + st.textContent.trim().slice(0, 160); return !!st.querySelector('svg.regmap-svg'); }, null, { timeout: 120000 }).then(h => h.jsonValue());
    if (isDown(od)) notLoaded('Outlook map on a phone', od, 'the outlook source');
    else {
      const f = await phone.evaluate(() => { var st = document.querySelector('#olMap-wpc .ol-stage'), r = st.getBoundingClientRect(); return { box: st.querySelector('svg').getAttribute('viewBox'), w: Math.round(r.width), h: Math.round(r.height) }; });
      if (f.box === '0 0 620 600' && f.h > f.w * 0.9) ok('Outlook map on a phone', 'the narrow frame, ' + f.w + ' by ' + f.h + ' px'); else fail('Outlook map on a phone', 'not the narrow frame: ' + JSON.stringify(f));
      const size = await phone.evaluate(() => new Promise(function (res) { OLMAP._lastExport = null; var b = document.querySelector('#olMap-wpc [data-save]'); if (!b) return res('no Save image button'); b.click();
        var n = 0, t = setInterval(function () { var cv = OLMAP._lastExport; if (cv) { clearInterval(t); res(cv.width + 'x' + cv.height); } else if (++n > 100) { clearInterval(t); res('no picture after 25 seconds'); } }, 250); }));
      if (size === '1240x1200') ok('Save image on an outlook map on a phone', size); else fail('Save image on an outlook map on a phone', size);
    }
  } catch (e) { fail('Outlook map on a phone', 'nothing after two minutes'); }

  if (errors.length) fail('No script errors', errors.slice(0, 4).join(' | ')); else ok('No script errors');
  await browser.close();
  results.forEach(r => console.log('  ' + (r[0] + '    ').slice(0, 6) + r[1] + (r[2] ? '  (' + r[2] + ')' : '')));
  const bad = results.filter(r => r[0] === 'FAIL').length, skipped = results.filter(r => r[0] === 'skip').length;
  console.log('app: ' + (results.length - bad - skipped) + ' passed, ' + bad + ' failed, ' + skipped + ' skipped (source down)');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error('check_app could not run: ' + (process.env.NWST_DEBUG ? e && e.stack || e : e && e.message || e)); process.exit(2); });
