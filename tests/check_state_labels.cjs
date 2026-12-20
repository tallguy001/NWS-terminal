'use strict';
// node tests/check_state_labels.cjs http://127.0.0.1:8000
// Every state's map at 12 sizes: its three largest cities named first, no two names or dots sharing a painted pixel, none
// cut off by the edge. No geocoding or live weather. check_app.cjs runs the same inspector on five maps. In run.sh full.
const { launch } = require('./lib.cjs');
const sizes = [[320,568],[360,800],[375,667],[390,844],[430,932],[844,390],
               [768,1024],[820,1180],[1024,768],[1180,820],[1180,900],[1440,900]];

// Independent snapshot of the first three eligible places in the shipped population order, after neighbourhood exclusions
// (a Census place is never one; tools/cities.py): Census Vintage 2025 estimates, 2020 Census counts for CDPs. DC has one
// city. Eight other maps have no ranked city list. Rebuild the city data and these lists change together.
const expected = {
  AK: ['Anchorage', 'Juneau', 'Fairbanks'],
  AL: ['Huntsville', 'Mobile', 'Birmingham'],
  AR: ['Little Rock', 'Fayetteville', 'Fort Smith'],
  AS: [],
  AZ: ['Phoenix', 'Tucson', 'Mesa'],
  CA: ['Los Angeles', 'San Diego', 'San Jose'],
  CO: ['Denver', 'Colorado Springs', 'Aurora'],
  CT: ['Bridgeport', 'Stamford', 'New Haven'],
  DC: ['Washington'],
  DE: ['Wilmington', 'Dover', 'Newark'],
  FL: ['Jacksonville', 'Miami', 'Tampa'],
  FM: [],
  GA: ['Atlanta', 'Columbus', 'Augusta'],
  GU: [],
  HI: ['Honolulu', 'East Honolulu', 'Pearl City'],
  IA: ['Des Moines', 'Cedar Rapids', 'Davenport'],
  ID: ['Boise', 'Meridian', 'Nampa'],
  IL: ['Chicago', 'Aurora', 'Naperville'],
  IN: ['Indianapolis', 'Fort Wayne', 'Evansville'],
  KS: ['Wichita', 'Overland Park', 'Kansas City'],
  KY: ['Louisville', 'Lexington', 'Bowling Green'],
  LA: ['New Orleans', 'Baton Rouge', 'Shreveport'],
  MA: ['Boston', 'Worcester', 'Springfield'],
  MD: ['Baltimore', 'Columbia', 'Frederick'],
  ME: ['Portland', 'Lewiston', 'Bangor'],
  MH: [],
  MI: ['Detroit', 'Grand Rapids', 'Warren'],
  MN: ['Minneapolis', 'Saint Paul', 'Rochester'],
  MO: ['Kansas City', 'St. Louis', 'Springfield'],
  MP: [],
  MS: ['Jackson', 'Gulfport', 'Southaven'],
  MT: ['Billings', 'Missoula', 'Great Falls'],
  NC: ['Charlotte', 'Raleigh', 'Greensboro'],
  ND: ['Fargo', 'Bismarck', 'Grand Forks'],
  NE: ['Omaha', 'Lincoln', 'Bellevue'],
  NH: ['Manchester', 'Nashua', 'Concord'],
  NJ: ['Newark', 'Jersey City', 'Paterson'],
  NM: ['Albuquerque', 'Las Cruces', 'Rio Rancho'],
  NV: ['Las Vegas', 'Henderson', 'North Las Vegas'],
  NY: ['New York City', 'Buffalo', 'Yonkers'],
  OH: ['Columbus', 'Cleveland', 'Cincinnati'],
  OK: ['Oklahoma City', 'Tulsa', 'Norman'],
  OR: ['Portland', 'Salem', 'Eugene'],
  PA: ['Philadelphia', 'Pittsburgh', 'Allentown'],
  PR: [],
  PW: [],
  RI: ['Providence', 'Cranston', 'Warwick'],
  SC: ['Charleston', 'Columbia', 'North Charleston'],
  SD: ['Sioux Falls', 'Rapid City', 'Aberdeen'],
  TN: ['Nashville', 'Memphis', 'Knoxville'],
  TX: ['Houston', 'San Antonio', 'Dallas'],
  UT: ['Salt Lake City', 'West Valley City', 'West Jordan'],
  VA: ['Virginia Beach', 'Chesapeake', 'Arlington'],
  VI: [],
  VT: ['Burlington', 'South Burlington', 'Colchester'],
  WA: ['Seattle', 'Spokane', 'Tacoma'],
  WI: ['Milwaukee', 'Madison', 'Green Bay'],
  WV: ['Charleston', 'Huntington', 'Morgantown'],
  WY: ['Cheyenne', 'Casper', 'Gillette'],
};

// Runs in the page. Get geometry from the SVG itself, including the stroke, independently
// of the placement estimates. Compare in viewBox coordinates, even when the page scrolls.
function inspect({ st, want, count, only }) {
  // Runs in the page. Every text, dot and shield of the overlay drawn on its own, at twice the CSS size, with the page's own
  // fonts and the overlay's halo (the stroke under the letters): a pixel counts as painted at half coverage or more. Two items
  // that both paint one pixel touch; a painted pixel outside the stage (its rounded corners included) is clipped. This is
  // what the eye sees, not the boxes the app reserved, so a check with it holds whatever height a name reserves.
  function paint(svg, opt) {
    opt = opt || {};
    const K = 2, R = 13, vb = svg.viewBox.baseVal, w = vb.width, h = vb.height, items = [];
    for (const el of svg.children) {
      const tag = el.tagName.toLowerCase();
      if (tag !== 'text' && tag !== 'circle' && tag !== 'g') continue;
      const bb = el.getBBox(), x0 = Math.floor(bb.x - 4), y0 = Math.floor(bb.y - 4);
      const cw = (Math.ceil(bb.x + bb.width + 4) - x0) * K, ch = (Math.ceil(bb.y + bb.height + 4) - y0) * K;
      const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
      const c = cv.getContext('2d'); c.scale(K, K); c.translate(-x0, -y0); c.fillStyle = c.strokeStyle = '#000';
      let name;
      if (tag === 'text') {
        const cs = getComputedStyle(el); name = el.textContent;
        c.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
        c.textAlign = { middle: 'center', end: 'right' }[cs.textAnchor] || 'left'; c.textBaseline = 'alphabetic';
        if (cs.letterSpacing && cs.letterSpacing !== 'normal') c.letterSpacing = cs.letterSpacing;
        const x = el.x.baseVal[0].value, y = el.y.baseVal[0].value, sw = cs.stroke === 'none' ? 0 : parseFloat(cs.strokeWidth);
        if (sw) { c.lineWidth = sw; c.lineJoin = 'round'; c.strokeText(el.textContent, x, y); }
        c.fillText(el.textContent, x, y);
      } else if (tag === 'circle') {
        const cs = getComputedStyle(el), r = el.r.baseVal.value, sw = cs.stroke === 'none' ? 0 : parseFloat(cs.strokeWidth);
        name = 'dot ' + el.cx.baseVal.value.toFixed(1) + ',' + el.cy.baseVal.value.toFixed(1);
        c.beginPath(); c.arc(el.cx.baseVal.value, el.cy.baseVal.value, r + sw / 2, 0, 2 * Math.PI); c.fill();
      } else { name = 'shield ' + el.textContent; c.fillRect(bb.x - 0.5, bb.y - 0.5, bb.width + 1, bb.height + 1); }
      const a = c.getImageData(0, 0, cw, ch).data, m = new Uint8Array(cw * ch);
      let n = 0; for (let i = 0; i < m.length; i++) if (a[i * 4 + 3] >= 128) { m[i] = 1; n++; }
      items.push({ name, kind: tag, X: x0 * K, Y: y0 * K, cw, ch, m, n });
    }
    const pairs = [], clipped = [];
    const off = (X, Y) => { const x = (X + 0.5) / K, y = (Y + 0.5) / K; if (x < 0 || y < 0 || x > w || y > h) return true;
      const cx = x < R ? R : x > w - R ? w - R : x, cy = y < R ? R : y > h - R ? h - R : y; return Math.hypot(x - cx, y - cy) > R; };
    for (const it of items) {
      if (it.kind === 'g') continue;
      let out = 0;
      for (let j = 0; j < it.ch; j++) for (let i = 0; i < it.cw; i++) if (it.m[j * it.cw + i] && off(it.X + i, it.Y + j)) out++;
      if (out) clipped.push(it.name + ' (' + out + ' px)');
    }
    for (let p = 0; p < items.length; p++) for (let q = p + 1; q < items.length; q++) {
      const A = items[p], B = items[q]; if (A.kind === 'g' && B.kind === 'g') continue;
      const xa = Math.max(A.X, B.X), xb = Math.min(A.X + A.cw, B.X + B.cw), ya = Math.max(A.Y, B.Y), yb = Math.min(A.Y + A.ch, B.Y + B.ch);
      if (xa >= xb || ya >= yb) continue;
      let k = 0;
      for (let Y = ya; Y < yb; Y++) for (let X = xa; X < xb; X++) if (A.m[(Y - A.Y) * A.cw + X - A.X] && B.m[(Y - B.Y) * B.cw + X - B.X]) k++;
      if (k) pairs.push(A.name + ' / ' + B.name + ' (' + k + ' px)');
    }
    if (opt.masks) return { pairs, clipped, items };
    return { pairs, clipped, n: items.length };
  }
  if (only === 'paint') return paint(document.querySelector('#hmMap .hm-over'));
  if (only === 'union') {   // every item's painted pixels in one mask, kept on the page: for checking the painter against a screenshot
    const r = paint(document.querySelector('#hmMap .hm-over'), { masks: true }), v = document.querySelector('#hmMap .hm-over').viewBox.baseVal;
    const W = v.width * 2, H = v.height * 2, u = new Uint8Array(W * H);
    for (const it of r.items) for (let j = 0; j < it.ch; j++) for (let i = 0; i < it.cw; i++) {
      const X = it.X + i, Y = it.Y + j; if (it.m[j * it.cw + i] && X >= 0 && Y >= 0 && X < W && Y < H) u[Y * W + X] = 1;
    }
    window.__paintUnion = { W, H, u }; return { W, H, items: r.items.length };
  }
  const S = ZONEMAP._S, T = ZONEMAP._t, D = S.datas[0], svg = document.querySelector('#hmMap .hm-over');
  const vb = svg.viewBox.baseVal, w = vb.width, h = vb.height, stage = svg.parentElement;
  const labs = T.labs(), errors = [], objects = [];
  if (S.view !== 'state' || S.st !== st || D.st !== st || (count && D.zones.length !== count) ||
      location.hash !== '#state=' + st) errors.push('wrong map, zone count or hash');
  if (!w || !h || w !== stage.clientWidth || h !== stage.clientHeight ||
      +getComputedStyle(svg).opacity === 0) errors.push('empty, stale or hidden overlay');
  const inside = b => b.every(Number.isFinite) && b[2] > b[0] && b[3] > b[1] &&
    b[0] >= 1.99 && b[1] >= 1.99 && b[2] <= w - 1.99 && b[3] <= h - 1.99;
  const reserved = [];
  for (const lab of [...labs.cities, ...labs.zones]) {
    const b = lab.box;
    if (reserved.some(a => b[0] < a[2] && b[2] > a[0] && b[1] < a[3] && b[3] > a[1]))
      errors.push('reserved boxes overlap: ' + (lab.name || lab.id));
    reserved.push(b);
    if (!inside(lab.box)) errors.push('reserved box outside: ' + (lab.name || lab.id));
  }
  const text = [...svg.querySelectorAll('text')], dots = [...svg.querySelectorAll('circle')];
  if (text.length !== labs.cities.length + labs.zones.length) errors.push('SVG and label counts differ');
  const names = labs.cities.map(c => c.name), cap = Math.max(4, Math.min(12, Math.round(w*h/55000)));
  if (names.length > cap || new Set(names).size !== names.length) errors.push('cap or duplicate: ' + names);
  if (want.some((n,i) => names[i] !== n) || names.some((n,i) => text[i]?.textContent !== n))
    errors.push('expected ' + want + ' first, saw ' + names);
  if (st === 'MA' && names.includes('Dorchester')) errors.push('Dorchester beside Boston');
  if (st === 'WI' && names.includes('La Crosse') && names.includes('North La Crosse')) errors.push('duplicate La Crosse');
  if (st === 'NM' && innerWidth === 390 && innerHeight === 844 &&
      !text.some(el => el.textContent === 'SOUTHWEST MOUNTAINS')) errors.push('lost Southwest Mountains');
  if (st === 'UT' && innerWidth === 390 && innerHeight === 844 &&
      !labs.zones.some(z => z.id === 'UTZ101')) errors.push('lost UTZ101');
  const markers = new Set();
  for (const c of labs.cities) {
    const d = dots.find(el => c.point && Math.abs(el.cx.baseVal.value - c.point[0]) < .06 &&
      Math.abs(el.cy.baseVal.value - c.point[1]) < .06);
    if (!d) errors.push('unmarked city: ' + c.name);
    else markers.add(d);
  }
  if (markers.size !== dots.length) errors.push('stray or stacked markers');
  for (const el of [...text, ...dots]) {
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || +style.opacity === 0)
      errors.push('hidden: ' + (el.textContent || 'dot ' + el.getAttribute('cx') + ',' + el.getAttribute('cy')));
  }
  const px = paint(svg);
  for (const p of px.pairs) errors.push('overlap: ' + p);
  for (const c of px.clipped) errors.push('clipped: ' + c);
  const [west,south,east,north] = D.b, lon = (west+east)/2, lat = (south+north)/2;
  const f = T.screenOf, l = f(lon-1.5,lat), r = f(lon+1.5,lat), u = f(lon,lat+1), d = f(lon,lat-1);
  if (!(r[0] > l[0] && d[1] > u[1] && Math.abs(r[1]-l[1]) <= 1.5 && Math.abs(d[0]-u[0]) <= 1.5))
    errors.push('orientation');
  return { errors, names, zones: labs.zones.length };
}

async function run(url) {
  // Online only for the site's fonts (Google Fonts, as index.html asks for them): every name is measured and painted in
  // the font people see. Everything else outside the build is refused.
  const base = new URL(url).origin, browser = await launch(true), errors = [];
  let total = 0, font = null;
  try {
    const ctx = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(String(e)));
    await page.route('**/*', route => {
      const u = new URL(route.request().url());
      if (u.origin === base && (u.pathname === '/' || /^\/(app\.(css|js)|geo\/)/.test(u.pathname))) return route.continue();
      if (u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com') return route.continue();
      return route.abort();
    });
    await page.goto(base + '/#state=WI', { waitUntil:'domcontentloaded' });
    const ready = st => page.waitForFunction(st => {
      const S = window.ZONEMAP && ZONEMAP._S;
      return S && S.st === st && S.view === 'state' && S.datas[0]?.st === st &&
        S.cityLabs && S.ov?.cities && !document.querySelector('#hmMap.is-moving, .hm-world.is-loading');
    }, st, { timeout:15000 });
    await ready('WI');
    const index = await page.evaluate(async () => (await fetch('/geo/zones/index.json')).json());
    const keys = Object.keys(index).sort();
    const menu = await page.locator('#hmPick option').evaluateAll(els => els.map(e=>e.value).filter(Boolean).sort());
    if (keys.join() !== menu.join() || keys.join() !== Object.keys(expected).sort().join())
      throw Error('check menu, zone files and city expectations for coverage changes');
    for (const [width,height] of sizes) {
      await page.setViewportSize({ width, height });
      // A fresh first state at each size also covers direct hash navigation.
      await page.reload({ waitUntil:'domcontentloaded' });
      await ready(await page.evaluate(() => location.hash.split('=')[1]));
      await page.evaluate(() => document.fonts.ready.then(() => true));
      if (font == null) font = await page.evaluate(() => document.fonts.check("700 12px 'Public Sans'"));
      for (const st of keys) {
        await page.selectOption('#hmPick', st);
        await ready(st);
        const r = await page.evaluate(inspect, { st, want:expected[st], count:index[st].n });
        if (r.errors.length) errors.push(width + 'x' + height + ' ' + st + ': ' + r.errors.join(', '));
        total++;
      }
    }
    if (errors.length || total !== keys.length*sizes.length)
      throw Error(errors.length + ' failures in ' + total + ' layouts\n' + errors.slice(0,20).join('\n'));
    console.log(total + ' state layouts passed (' + keys.length + ' maps, ' + sizes.length + ' viewports, ' +
      (font ? 'Public Sans' : 'the fallback font: Google Fonts did not answer') + ')');
  } finally { await browser.close(); }
}
module.exports = { inspect, expected, sizes };
if (require.main === module) {
  if (!process.argv[2]) { console.error('usage: node tests/check_state_labels.cjs <base url>'); process.exitCode = 2; }
  else run(process.argv[2]).catch(e => { console.error(e); process.exitCode = 1; });
}
