'use strict';
/* Shared by the checks: finding a browser, opening a build, and the in-page helpers that draw a map frame and read it back.

   The frame checks drive the app's own modules (HRMAP, OLMAP) through the hooks they already export for testing (_state,
   _products), with a place set directly instead of searched for. That keeps them off the network except for the data the
   frames themselves need, which the test server fetches once and keeps. */
const fs = require('fs'), os = require('os'), path = require('path');

/* Places chosen for what they put in the bottom left corner of a regional frame, where the colour key sits, and for their
   road nets. Boston: Baltimore and Columbia beside the "no areas" note. Minneapolis: Chicago at the end of a two-row key.
   Atlanta: Mobile at the note's corner. Dallas: Houston under a two-row key; 35E and 35W. The first five are the quick set. */
const PLACES = [['Oconomowoc, WI', 43.1117, -88.4993], ['Boston, MA', 42.3601, -71.0589], ['Minneapolis, MN', 44.9778, -93.265], ['Dallas, TX', 32.7767, -96.797],
  ['Atlanta, GA', 33.749, -84.388], ['Los Angeles, CA', 34.0522, -118.2437], ['Tampa, FL', 27.9506, -82.4572], ['Seattle, WA', 47.6062, -122.3321], ['Denver, CO', 39.7392, -104.9903],
  ['Miami, FL', 25.7617, -80.1918], ['Phoenix, AZ', 33.4484, -112.074], ['New Orleans, LA', 29.9511, -90.0715], ['Kansas City, MO', 39.0997, -94.5786], ['Brownsville, TX', 25.9017, -97.4975]];
const QUICK = 5;

function playwright() {   // wherever it is installed: beside the tests, on NODE_PATH, in NWST_PLAYWRIGHT, or globally
  const tried = ['playwright', 'playwright-core', process.env.NWST_PLAYWRIGHT];
  for (const root of ['/opt/npm-tools/node_modules', '/usr/local/lib/node_modules', '/usr/lib/node_modules']) tried.push(root + '/playwright', root + '/playwright-core');
  for (const name of tried) { if (!name) continue; try { return require(name); } catch (e) { /* try the next */ } }
  throw new Error('Playwright is not installed. Run "npm i -g playwright-core" (the tests use the Chrome already on the machine), or set NWST_PLAYWRIGHT to its folder.');
}

function chrome() {   // NWST_CHROME, a system Chrome, or the newest Chromium Playwright has downloaded; null leaves it to Playwright
  const list = [process.env.NWST_CHROME, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  for (const root of ['/opt/pw-browsers', path.join(os.homedir(), '.cache', 'ms-playwright')]) {
    try { fs.readdirSync(root).filter(d => /^chromium-\d+$/.test(d)).sort((a, b) => b.split('-')[1] - a.split('-')[1]).forEach(d => list.push(path.join(root, d, 'chrome-linux', 'chrome'))); } catch (e) { /* none there */ }
  }
  return list.find(p => p && fs.existsSync(p)) || null;
}

/* online: the page may reach the outside world (through HTTPS_PROXY when the machine has one). Otherwise it is held to the
   build under test, and only the test server talks to the sources. */
async function launch(online) {
  const exe = chrome(), proxy = process.env.HTTPS_PROXY || process.env.https_proxy, args = ['--no-sandbox'];
  if (!online) args.push('--no-proxy-server'); else if (proxy) args.push('--proxy-server=' + proxy);
  return playwright().chromium.launch(exe ? { executablePath: exe, args } : { args });
}

/* A build with its map cards alone on the page at a given width, no place searched for, nothing asked of the outside. */
async function openBare(browser, base, width, scale) {
  const ctx = await browser.newContext({ viewport: { width: Math.max(width + 80, 420), height: 900 }, deviceScaleFactor: scale || 1 });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(String(e && e.message || e)));
  await page.route('**/*', r => { const u = r.request().url(); return u.startsWith(base) || u.startsWith('data:') || u.startsWith('blob:') ? r.continue() : r.abort(); });
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  try { await page.waitForFunction(() => typeof OLMAP !== 'undefined' && typeof HRMAP !== 'undefined' && typeof REGMAP !== 'undefined', null, { timeout: 30000 }); }
  catch (e) { throw new Error('the app did not start' + (errors.length ? ': ' + errors[0] : ' within 30 seconds')); }
  await page.evaluate(inPage, width);
  await page.evaluate(() => document.fonts && document.fonts.ready);
  return { page, errors };
}

/* Runs in the page. Everything the checks ask of a drawn frame is read here, from the SVG as drawn. */
function inPage(width) {
  var CARDS = ['olMap-spc', 'olMap-wpc', 'olMap-cpc', 'hrMap-radar', 'hrMap-satellite'];
  var host = document.createElement('div'); host.id = 'testHost';
  host.style.cssText = 'position:absolute;left:0;top:0;width:' + width + 'px;padding:20px;z-index:99999;background:#0B0E14';
  CARDS.forEach(function (id) { var el = document.getElementById(id); if (el) { el.style.display = 'none'; host.appendChild(el); } });
  document.body.appendChild(host);
  Array.prototype.forEach.call(document.body.children, function (c) { if (c !== host && c.tagName !== 'SCRIPT') c.style.display = 'none'; });
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  var T = window.__t = {
    place: function (p) { currentLat = p[1]; currentLon = p[2]; locTimezone = 'America/Chicago'; document.getElementById('locName').textContent = p[0]; },
    only: function (id) { CARDS.forEach(function (c) { var el = document.getElementById(c); if (el) el.style.display = c === id ? 'block' : 'none'; }); },
    products: function () { var r = []; ['spc', 'wpc', 'cpc'].forEach(function (k) { OLMAP._products[k].forEach(function (g, gi) { g[1].forEach(function (p, pi) { r.push([k, gi, pi, p.title]); }); }); }); return r; },

    /* What a drawn frame holds. frame is its size in units ("1000x640", or "620x600" for the narrow radar frame) and stagePx
       the width it is shown at. Names are the place names and lake names below the title card; shields are route markers
       (tapShields: those that would take a tap meant for the map under them). underZoom: names and shields under the
       + and - buttons.
       under: every name or shield with more than a unit of its ink under the colour key. A name's ink ends at its baseline,
       or a quarter of its size lower when it has a descender; a shield's at its lower edge. */
    read: function (stage) {
      var svgs = stage.querySelectorAll('svg.regmap-svg:not(.hr-cells)'), svg = svgs[svgs.length - 1]; if (!svg) return null;
      var vb = svg.viewBox.baseVal, kids = svg.children, key = null, i;
      for (i = 0; i < kids.length; i++) { var r = kids[i]; if (r.tagName.toLowerCase() === 'rect' && r.getAttribute('rx') === '4' && +r.getAttribute('x') === 12 && +r.getAttribute('y') > vb.height / 2) key = r; }
      var img = stage.querySelector('img.hr-legend'), box = svg.getBoundingClientRect(), sc = box.width / vb.width, K = null;
      if (key) K = [+key.getAttribute('x'), +key.getAttribute('y'), +key.getAttribute('x') + (+key.getAttribute('width')), +key.getAttribute('y') + (+key.getAttribute('height'))];
      else if (img && img.naturalWidth) { var ib = img.getBoundingClientRect(); K = [(ib.left - box.left) / sc, (ib.top - box.top) / sc, (ib.right - box.left) / sc, (ib.bottom - box.top) / sc]; }
      var zb = stage.querySelector('.hr-zoom'), Z = null;   // the + and - buttons, in frame units
      if (zb) { var zr = zb.getBoundingClientRect(); Z = [(zr.left - box.left) / sc, (zr.top - box.top) / sc, (zr.right - box.left) / sc, (zr.bottom - box.top) / sc]; }
      var out = { cut: [], frame: vb.width + 'x' + vb.height, stagePx: Math.round(box.width), underZoom: [], title: svg.getAttribute('aria-label') || '', key: K, keyIsImage: !key && !!K, keyItems: svg.querySelectorAll(':scope > rect[rx="1.5"]').length, under: [], dotsUnder: 0, tapShields: 0, markBoxes: [], names: [], interstates: [], usRoutes: [], keyXml: '' };
      if (stage.classList.contains('mapf-on')) K = null;   // v3.243.0: the key stands under the map (MAPFRAME); what the drawing keeps of it is out of sight and covers nothing
      for (i = 0; i < kids.length; i++) {
        var el = kids[i]; if (el === key) break;
        var t = el.tagName.toLowerCase(), first = t === 'g' ? el.querySelector('rect') : null, num = t === 'g' ? el.querySelector('text') : null, fill = first ? first.getAttribute('style') || '' : '';
        var shield = !!(first && num && /fill:#(1C4FA1|F8FAFC)/i.test(fill) && /^\s*[0-9]{1,3}[A-Z]?\s*$/.test(num.textContent));
        if (shield) { (/#1C4FA1/i.test(fill) ? out.interstates : out.usRoutes).push(num.textContent); if (!/pointer-events:\s?none/.test(el.getAttribute('style') || '')) out.tapShields++; }
        else if (t === 'text' && +el.getAttribute('y') > 76) out.names.push(el.textContent);
        if (t !== 'text' && t !== 'circle' && !shield) continue;
        var bb = el.getBBox(), foot;
        // Use the drawn SVG, including label halos and marker outlines, independently of placement.
        var pad = (parseFloat(el.style.strokeWidth) || (shield ? 1 : 0)) / 2;
        var id = shield ? 'shield ' + num.textContent : t === 'circle' ? 'dot' : el.textContent;
        out.markBoxes.push({ id: id, l: bb.x - pad, t: bb.y - pad, r: bb.x + bb.width + pad, b: bb.y + bb.height + pad });
        if (Z && t !== 'circle' && bb.y > 76 && Math.min(bb.x + bb.width, Z[2]) - Math.max(bb.x, Z[0]) > 1 && Math.min(bb.y + bb.height, Z[3]) - Math.max(bb.y, Z[1]) > 1) out.underZoom.push(shield ? 'shield ' + num.textContent : el.textContent);
        if (!K) continue;
        if (t === 'text') { var fs = parseFloat((/(\d+(?:\.\d+)?)px/.exec(el.getAttribute('style') || '') || [0, 12])[1]); foot = +el.getAttribute('y') + (/[gjpqy]/.test(el.textContent) ? 0.24 * fs : 0); }
        else if (t === 'circle') foot = +el.getAttribute('cy') + (+el.getAttribute('r')) + 0.5;
        else foot = +first.getAttribute('y') + (+first.getAttribute('height')) + 0.5;
        if (Math.min(bb.x + bb.width, K[2]) - Math.max(bb.x, K[0]) > 1 && foot > K[1] + 1 && bb.y < K[3]) {
          if (t === 'circle') out.dotsUnder++; else out.under.push((shield ? 'shield ' + num.textContent : el.textContent) + ' (' + (foot - K[1]).toFixed(1) + ' deep)');
        }
      }
      if (key) for (i = Array.prototype.indexOf.call(kids, key); i < kids.length; i++) out.keyXml += kids[i].outerHTML;
      /* cut: text that runs past either side of the frame, or past the right edge of the title card it is written in */
      var card = null; for (i = 0; i < kids.length && !card && !stage.classList.contains('mapf-on'); i++) { var c0 = kids[i]; if (c0.tagName.toLowerCase() === 'rect' && +c0.getAttribute('x') === 12 && +c0.getAttribute('y') === 12) card = c0; }
      var cardR = card ? 12 + (+card.getAttribute('width')) : vb.width, cardB = card ? 12 + (+card.getAttribute('height')) : 0;
      out.cut = [];
      Array.prototype.forEach.call(svg.querySelectorAll('text'), function (t) {
        if (!t.textContent.trim()) return; var tb = t.getBBox(); if (!tb.width) return;
        var inCard = card && tb.y < cardB && tb.y + tb.height > 12 && tb.x < cardR;
        if (tb.x < -1 || tb.x + tb.width > vb.width + 1 || (inCard && tb.x + tb.width > cardR + 1)) out.cut.push(t.textContent.trim().slice(0, 40));
      });
      var h = svg.outerHTML;
      out.oldOrange = /#F0915A/i.test(h); out.yellowBorders = /#FFE28A/i.test(h); out.oldTags = (h.match(/>(I-|US )[0-9A-Z]+<\/text>/g) || []).length;
      out.roadLines = (h.match(/stroke:rgba\(255,\s?221,\s?150/g) || []).length;
      return out;
    },

    /* One outlook frame: section k, group g, product p, 'us' or 'region'. Resolves to read() or { failed: why }. */
    outlook: async function (k, g, p, view, place) {
      T.place(place); T.only('olMap-' + k);
      var st = document.querySelector('#olMap-' + k + ' .ol-stage'); if (st) st.innerHTML = '<div class="state-load">Loading the outlook…</div>';
      var s = OLMAP._state(k); s.g = g; s.p = p; s.view = view; OLMAP.show(k);
      for (var n = 0; n < 400; n++) {
        await wait(50); st = document.querySelector('#olMap-' + k + ' .ol-stage');
        if (st && st.querySelector('svg.regmap-svg:not(.hr-cells)')) return T.read(st);
        if (st && /could not be loaded/.test(st.textContent)) return { failed: st.textContent.trim().slice(0, 160) };
      }
      return { failed: 'timeout' };
    },

    /* One radar or satellite frame: base 'radar' (mosaic), 'site', 'ir', 'vis', 'wv', 'geo', 'micro' or 'fire'; view 'loc' with a half-width in miles, or 'us'.
       The imagery is not waited for: the names, roads and key are drawn before it. A single radar's key is an image, and that is. */
    radar: async function (base, view, half, place) {
      T.place(place); T.only('hrMap-radar');
      var s = HRMAP._state('radar'); s.city = (+currentLat).toFixed(3) + ',' + (+currentLon).toFixed(3);   // so a new city's defaults are not put back over the frame asked for
      s.base = base; s.view = view; if (half) s.half = half; s.off = [0, 0]; s.ltg = false; s.overlay = false;
      // the stage is kept from frame to frame and only its drawings are replaced, so the ones in hand are marked as old
      Array.prototype.forEach.call(document.querySelectorAll('#hrMap-radar .hr-stage svg.regmap-svg:not(.hr-cells)'), function (e) { e.setAttribute('data-old', '1'); });
      HRMAP.show('radar');
      for (var n = 0; n < 500; n++) {
        await wait(50); var st = document.querySelector('#hrMap-radar .hr-stage'); if (!st) continue;
        if (st.querySelectorAll('svg.regmap-svg:not(.hr-cells):not([data-old])').length >= 2) { var im = st.querySelector('img.hr-legend'); if (im && !im.complete && n < 300) continue; return T.read(st); }
        if (!st.querySelector('svg.regmap-svg:not(.hr-cells)') && /could not be loaded|needs a connection/.test(st.textContent)) return { failed: st.textContent.trim().slice(0, 160) };
      }
      return { failed: 'timeout' };
    }
  };
}

/* The frames a sweep draws, in order. Outlook maps: every SPC, WPC and CPC product, the national frame (once in quick
   mode, for every place in full mode) and the My region frame for each place. Radar and satellite: the mosaic and the
   single radar at three zooms for each place, then the national mosaic and three satellite frames.
   grp ties a product's frames together, so that one that did not load is skipped once and not once per place. */
function frameList(products, places, mode, only) {
  const list = [];
  if (only !== 'hr') for (const [k, g, p, title] of products) places.forEach((place, i) => {
    const f = { kind: 'outlook', grp: k + '/' + g + '/' + p, title, place, fn: 'outlook' };
    if (i === 0 || mode === 'full') list.push(Object.assign({ view: 'us', first: i === 0, label: title + ' | national | ' + place[0], args: [k, g, p, 'us', place] }, f));
    list.push(Object.assign({ view: 'region', wide: true, local: true, label: title + ' | My region | ' + place[0], args: [k, g, p, 'region', place] }, f));
  });
  if (only !== 'ol') {
    const radar = (f, base, view, half, place) => list.push(Object.assign({ kind: 'radar', base, place, fn: 'radar', args: [base, view, half, place], label: base + ' ' + (view === 'us' ? 'national' : half * 2 + ' mi') + ' | ' + place[0] }, f));
    // needs: a route whose shield that frame must carry. I-41 passes 20 miles east of Oconomowoc and was missing until v3.92.3.
    for (const place of places) for (const [b, half] of [['radar', 380], ['radar', 120], ['radar', 50], ['site', 120], ['site', 50]]) radar({ local: true, wide: half === 380, needs: place[0] === 'Oconomowoc, WI' && half === 120 ? '41' : '' }, b, 'loc', half, place);
    radar({}, 'radar', 'us', 0, places[0]);
    radar({ sat: true }, 'ir', 'us', 0, places[0]);
    radar({ sat: true, local: true }, 'vis', 'loc', 120, places[0]);
    radar({ sat: true, local: true, wide: true }, 'wv', 'loc', 380, places[0]);
    // v3.95.0: NOAA's own pictures (STAR), two of them with a colour key of their own, which names must keep off
    radar({ sat: true }, 'geo', 'us', 0, places[0]);
    radar({ sat: true, local: true, wide: true, starKey: true }, 'micro', 'loc', 380, places[0]);
    radar({ sat: true, local: true, starKey: true }, 'fire', 'loc', 120, places[places.length - 1]);
  }
  return list;
}
/* The app catches its own errors and shows "could not be loaded (why)". When the why is one of the script engine's own
   messages, the source did answer and the app's code tripped over it: that is a fault in the build, not a source being down. */
const codeFault = msg => /Cannot (read|set) propert|is not a function|is not defined|is not iterable|is not a constructor|is not an object|before initialization|Maximum call stack|Invalid array length|Assignment to constant|Invalid regular expression|Cannot convert|Reduce of empty array|is (undefined|null)\b/i.test(String(msg || ''));
const products = page => page.evaluate(() => window.__t.products());
const draw = (page, f) => page.evaluate(a => window.__t[a[0]].apply(null, a[1]), [f.fn, f.args]);

module.exports = { PLACES, QUICK, playwright, chrome, launch, openBare, frameList, products, draw, codeFault };

if (require.main === module) {   // "node tests/lib.cjs": can a browser be started on this machine? run.sh asks before it tests anything
  launch(false).then(b => b.close()).then(() => process.exit(0), e => { console.error(String(e && e.message || e).split('\n')[0]); process.exit(2); });
}
