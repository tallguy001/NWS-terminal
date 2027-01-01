'use strict';
// Run with node tests/check_app_cases.cjs [site]. No browser, weather data or credentials.
// Real app handlers, local geography and simulated browser events. check_app.cjs covers native history and paint.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const assert = require('node:assert/strict'), { test } = require('node:test');
const { forecastReady, wisconsinReady, stormWords, matchesBeam } = require('./app_cases.cjs');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const app = read('app.js');
function part(start, end, after = '') {
  const i = app.indexOf(start, app.indexOf(after)), j = app.indexOf(end, i);
  assert(i >= 0 && j > i, 'Cannot find ' + start);
  return app.slice(i, j);
}
const mod = name => part('var ' + name + ' = (function () {', '\n})();') + '\n})();\n';
const noop = () => {};
const run = (context, fn, ...args) => vm.runInContext('(' + fn.toString() + ')', context)(...args);
const settle = () => new Promise(resolve => setImmediate(resolve));

function mapPage(place, hash) {
  const location = new URL('https://test.invalid/' + hash), writes = [], events = {};
  let hidden = !place;
  const results = { classList: { contains: () => hidden, remove: () => { hidden = false; } } };
  const stage = { clientWidth: 706, clientHeight: 610 };
  const map = { scrollIntoView: noop, addEventListener: noop, setAttribute: noop,
    classList: { add: noop, remove: noop, contains: () => false }, querySelector: q => q === '.hm-stage' ? stage : null };
  const elements = { hmMap: map, resultsEl: results, locName: { textContent: place } };
  const el = id => elements[id] || null;
  const record = (s, t, url) => { location.href = new URL(url, location).href; writes.push(location.hash); };
  const c = vm.createContext({
    location, URLSearchParams, console, Event, history: { replaceState: record, pushState: record },
    addEventListener: (k, fn) => { events[k] = fn; }, scrollTo: noop,
    setInterval: noop, setTimeout: noop, clearInterval: noop, clearTimeout: noop,
    document: { readyState: 'complete', getElementById: el, addEventListener: noop, querySelector: () => null },
    el, hide: id => { if (id === 'resultsEl') hidden = true; }, html: () => ({ classList: { add: noop } }),
    nStorms: 0, seed: noop, setBusy: noop, say: noop, word: noop, fit: noop, places: noop, storms: noop,
    _lastLoc: place, _lastName: place, _currentSection: 'forecast', switchSection(sec) { c._currentSection = sec; c.writeHash(); },
    BASEMAP: { load: async () => null }, GROUND: { wide: () => '', tags: () => '', cut: () => '' }, OLMAP: { path: () => '' }, usOverlay: async () => null,
    usPlaces: async () => null, nws: async () => ({ features: [] }), ALDESK: { all: async () => [], rev: () => 0 },
    fetch: async url => ({ ok: true, json: async () => JSON.parse(read(url.split('?')[0])) })
  });
  c.window = c;
  const land = part('  function open(opts) {', '  function off()', 'var LAND = (function () {');
  const projection = part('var A = 6378137, F = 1 / 298.257222101,', '  function viewOf(s)');
  vm.runInContext(part('function esc(v) {', '\n}') + '\n}\n' +
    'var HRMAP = {_geom:(function(){' + projection + 'return {albers,invAlbers};})()};\n' +
    mod('STATEPLACES') + mod('ROADLOOK') + mod('ZONEMAP') + mod('BACK') +
    part('function writeHash() {', '/* v3.142.0: Terminal TV') +
    'var geo, geoP;' + part('  function topo(t) {', '  /* equirectangular') + 'var REGMAP={geo:loadGeo};' +
    'var isOn=false, intent, warm=true, _fetchSeq=1;' + land +
    'var LAND={on:()=>isOn,off(){ZONEMAP.off(); isOn=false;},open};', c);
  async function navigate(url) {
    const oldURL = location.href;
    location.href = new URL(url, location).href;
    events.popstate(); events.hashchange({ oldURL }); await settle();
  }
  return { c, writes, events, navigate };
}

for (const place of ['Boston, MA', 'Oconomowoc, WI']) {
  test(place + ' → WI → Back → WI → repeat event → reload', async () => {
    const { c, writes, events, navigate } = mapPage(place, '#loc=' + encodeURIComponent(place) + '&s=forecast');
    const previous = c.location.href, destination = { place, display: place };
    assert(run(c, forecastReady, destination));
    assert(!run(c, forecastReady, { ...destination, place: 'Other city, WI' }));
    c.document.getElementById('locName').textContent = 'Other city';
    assert(!run(c, forecastReady, destination));
    c.document.getElementById('locName').textContent = place;
    await navigate('#state=WI');
    assert(run(c, wisconsinReady));
    assert.deepEqual(writes, ['#state=WI']);
    assert.equal(c.BACK._stack().at(-1).href, previous);
    await navigate(previous);
    assert(run(c, forecastReady, destination));
    await navigate('#state=WI');
    assert(run(c, wisconsinReady));
    events.popstate();
    assert(run(c, wisconsinReady));
    const cold = mapPage('', c.location.hash).c;
    assert(cold.ZONEMAP.bootHash()); cold.ZONEMAP.fromHash(); await settle();
    assert(run(cold, wisconsinReady));
    assert.equal(cold.ZONEMAP._S.datas[0].zones.length, 74);
    cold.LAND.open(); await settle();
    assert.equal(cold.location.hash, '');
    assert.equal(cold.ZONEMAP._S.view, 'us');
  });
}

function tvPage(zone) {
  const c = vm.createContext({ URLSearchParams, location: { hash: '#tv&fast=1&edition=day' }, console, lsGet: (k, v) => v,
    _dtfCache: {}, locTimezone: zone, document: { getElementById: () => null },
    climateNormals: { avgHigh: 80 }, currentLat: 43, currentLon: -88, forecastPeriods: [{ name: 'Monday', shortForecast: 'Sunny' }] });
  c.window = c;
  vm.runInContext(part('function locDTF(opts) {', '\n}') + '\n}\n' + read('tv.js').split('\nTVM.start();')[0], c);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'tv-storm-fixture.js'), 'utf8'), c);
  return c;
}

for (const zone of ['America/Chicago', 'America/New_York']) {
  test(zone + ' simulated storm remains independent of local advisories and day names', () => {
    const c = tvPage(zone), tv = c.TVM, original = c.forecastPeriods;
    const alerts = tv._S.alerts = [{ event: 'Wind Advisory', status: 'Actual' }];
    c.__storm({ start: 10, len: 16 });
    assert.match(tv._story().h, /Wind Advisory/);
    const r = run(c, stormWords);
    assert.match(r.nearH, /Snow .*: (around|about) /);
    assert.equal(r.nearRun, 'open,event,snow');
    assert.match(r.soonNote, /^Coming up: snow /);
    assert.doesNotMatch(r.soonH + r.farText, /snow|inch|Coming up/i);
    assert(r.soonOrder && r.farOrder);
    assert.match(r.span, /through/); assert.match(r.near, /\d (AM|PM)|midnight|noon/);
    assert.equal(c.forecastPeriods, original); assert.equal(tv._S.alerts, alerts);
    assert.match(tv._story().h, /Wind Advisory/);
  });
}

test('Beam controls and title follow the active frame, even when a different frame finishes last', async () => {
  const c = vm.createContext({ isSite: () => true, bar: noop,
    L2: { read: async angles => ({ angles, cut: null }) } });
  vm.runInContext(part('  var PRO = { site:', '  PAL.L2REF') + part('  function proOn(s)', '  function l2Times(') +
    part('  function l2Layer(', '  function proNote(') + part('  function syncBeam(', '  function label(k)'), c);
  const s = { pro: true, tilt: 0, base: 'site' }, nodes = {};
  const el = { querySelector: q => nodes[q] || (nodes[q] = {}) };
  const f = { l2: [0.3, 0.8, 1.2, 1.7, 2.1] }, other = { l2: [0.5, 0.9, 1.4, 1.8, 2.4] };
  await c.l2Layer(s, {}, f); await c.l2Layer(s, {}, other);
  for (const frame of [f, other, f]) {
    c.syncBeam(s, frame, el);
    const sample = { title: nodes['.hr-stage .hr-title'].textContent, beam: nodes['.hr-beam-v'].textContent,
      tilt: s.tilt, angles: frame.l2, chips: s.proAngles.map(a => a.toFixed(1) + '°'), canvas: true, key: true };
    assert(matchesBeam(sample, 0));
    for (const bad of [{ tilt: 1 }, { beam: '1.5°' }, { title: 'Radar Pro: reflectivity, 1.5° beam' },
      { chips: [] }, { canvas: false }, { key: false }]) assert(!matchesBeam({ ...sample, ...bad }, 0));
  }
});

test('TV pairs the map and slice on the same complete scan, leaving normal radar on the latest beam', () => {
  const c = vm.createContext({});
  vm.runInContext(part('  function xsFrame(', '  function xsDraw('), c);
  const s = { frames: [{l2:'file'}, {l2:{end:true}}, {l2:{end:false}}], idx:2 };
  assert.equal(c.tvSliceIndex(s,{fullVolume:true}),1);
  assert.equal(c.tvSliceIndex(s,{pro:true}),2);
  assert.equal(c.tvSliceIndex(s),2);
  s.frames[2].l2.end=true;
  assert.equal(c.tvSliceIndex(s,{fullVolume:true}),2);
});

test('TV slice selects a coherent echo, ignores an isolated spike and returns no line for a clear volume', async () => {
  const rays = [0, 0.5, 1].map(az => ({ az, v: new Uint8Array(90) }));
  const cut = { mom: { REF: { rads: rays, of: 0, sc: 1, r0: 0, dr: 1000 } } };
  const c = vm.createContext({ D2R: Math.PI / 180, state: () => ({ frames: [{ l2: 'fixture', at: 123 }], idx: 0 }),
    siteOf: () => ({ id: 'KMKX', lat: 43, lon: -88 }), proOn: () => true, L2: { read: async () => ({ cut }) } });
  vm.runInContext(part('  function xsFrame(', '  function xsDraw(') + part('  function strongest(k,', '\n  }\n') + '\n}', c);
  const find = () => c.strongest('radar', 43, -88, 75, 35);
  assert.equal(await find(), null);
  rays[1].v[70] = 95;
  assert.equal(await find(), null);
  for (const r of rays) r.v.fill(50, 39, 42);
  const found = await find();
  assert.equal(found.peak, 50); assert.equal(found.dbz, 50); assert.equal(found.site, 'KMKX');
  assert(Math.abs(found.mi - 40 / 1.609344) < 0.01);
  assert(Math.abs((found.b[1] - found.a[1]) * 111.195 / 1.609344 - 30) < 0.01);
});

test('Reusing a TV card discards old heights and cancels an in-flight slice', async () => {
  const attrs = new Map([['data-top', '12000'], ['data-top45', '8000'], ['data-beams', '11']]);
  const box = { isConnected: true, classList: { add: noop, remove: noop }, querySelector: () => null,
    hasAttribute: k => attrs.has(k), removeAttribute: k => attrs.delete(k) };
  const s = { base: 'site', frames: [{ l2: 'fixture', at: 123 }], idx: 0 }, pending = [];
  const c = vm.createContext({ state: () => s, document: { getElementById: () => ({ querySelector: () => box }) },
    PRO: { site: ['REF'] }, proOn: () => true, xsT: null, clearTimeout: noop,
    xsPlace: noop, clock: () => 'now', esc: x => x, L2: { read: () => new Promise(resolve => pending.push(resolve)) },
    xsSync: k => c.xsDraw(k, 'line'), xsRender: (k, b, volume) => attrs.set('data-beams', volume.beams) });
  vm.runInContext(part('  function xsFrame(', '  function xsFmt(') +
    part('  function finishSlice(', '  /* The strongest echo in the newest'), c);
  const old = c.xsSet('radar', [1, 2], [3, 4]);
  assert.equal(attrs.size, 0);
  const current = c.xsSet('radar', [3, 4], [5, 6]);
  assert.equal(await old, null);
  pending[0]({ beams: 11 }); await settle();
  assert.equal(attrs.size, 0);
  pending[1]({ beams: 7 });
  assert.equal(await current, box); assert.equal(attrs.get('data-beams'), 7);
  await c.xsSet('radar', null); assert.equal(attrs.size, 0);
});

test('TV accepts a late slice only while its own segment remains on air', async () => {
  const tv = read('tv.js'), start = tv.indexOf('  function segXsec(');
  const segment = tv.slice(start, tv.indexOf('\n  }\n', start) + 5);
  for (const moved of [false, true]) {
    let finish, deadline, facts = '';
    const stage = { classList: { add: noop }, insertAdjacentHTML: (where, text) => { facts += text; } };
    const c = vm.createContext({ S: { seq: 1 }, CFG: { xsmin: 0, seg: 'xsec' }, currentLat: 43, currentLon: -88,   // opened by its link, which shows a shallow echo too
      layout: noop, head: noop, fitHead: noop, radarPro: () => Promise.resolve(), city: () => 'Oconomowoc', clock: () => 'now',
      stamp: x => x, fact: (key, value) => key + ' ' + value,
      wait: ms => new Promise(resolve => { assert.equal(ms, 30000); deadline = resolve; }),
      HRMAP: { strongest: async () => ({ peak: 37, mi: 1, site: 'KMKX', at: 123 }),
        xsSet: () => new Promise(resolve => { finish = resolve; }) } });
    vm.runInContext(segment, c);
    const shown = c.segXsec(stage, {}); await settle();
    deadline(); await shown; assert.equal(facts, '');
    if (moved) c.S.seq++;
    finish({ getAttribute: () => '7000' }); await settle();
    if (moved) assert.equal(facts, '');
    else { assert.match(facts, /Strongest echo 37 dBZ/); assert.doesNotMatch(facts, /45 dBZ core/); }
  }
});

test('TV passes over a shallow echo, shows a storm, and shows either when the cross-section is opened by its link (v3.184.0)', async () => {
  const tv = read('tv.js'), start = tv.indexOf('  function segXsec('), segment = tv.slice(start, tv.indexOf('\n  }\n', start) + 5);
  for (const [seg, top, top45, peak, shown] of [['', '7000', '0', 37, false], ['', '32000', '21000', 58, true], ['xsec', '7000', '0', 37, true]]) {
    let facts = '', title = '';
    const c = vm.createContext({ S: { seq: 1 }, CFG: { xsmin: 40, seg }, currentLat: 43, currentLon: -88, layout: noop, head: t => { title = t; }, fitHead: noop,
      radarPro: () => Promise.resolve(), city: () => 'Oconomowoc', clock: () => 'now', stamp: x => x, fact: (key, value) => key + ' ' + value, wait: () => new Promise(() => {}),
      HRMAP: { strongest: async () => ({ peak, mi: 12, from: 0, site: 'KMKX', at: 123 }), xsSet: async () => ({ getAttribute: a => a === 'data-top' ? top : top45 }) } });
    vm.runInContext(segment, c);
    const answer = await c.segXsec({ classList: { add: noop }, insertAdjacentHTML: (where, text) => { facts += text; } }, {});
    assert.equal(answer !== false, shown, 'top ' + top + ' ft, ' + peak + ' dBZ, link ' + (seg || 'none')); assert.equal(/Strongest echo/.test(facts), shown);
    if (shown) assert.equal(title, peak >= 45 ? 'Inside the storm' : 'Radar cross-section');
  }
});

test('TV radar tiles preserve gate range, north, rotation and palette without reusing another site', () => {
  const c = vm.createContext({document:{ createElement() {return {getContext() { return {
    createImageData(w,h) {return {data:new Uint8ClampedArray(w*h*4)};},
    putImageData(image) {c.output = image.data;}
  }; }}; }}});
  vm.runInContext(part('var A = 6378137, F = 1 / 298.257222101,','  function viewOf(s)')+
    part('  function stops(S) { var c = S.map','  function l3Layer(', 'var HRMAP = '), c);
  const rays=[0,90,180,270].map((angle,i)=>({a0:angle-6,a1:angle+6,
    v:Array.from({length:101},(_,r)=>r>=37 && r<44?i+1:0)}));
  const d={rads:rays,code:'winter',lut:[NaN,0,10,20,30],first:0,gate:1};
  for (const [lat,lon] of [[43,-88],[44,-76],[61,-150],[22,-158],[47,-121]]) {
    d.lat=lat;d.lon=lon;
    const [cx,cy]=c.albers(lon,lat);
    const V={bbox:[cx-100000,cy-100000,cx+100000,cy+100000]};
    c.tvPolar(V,d,[400,400]);
    const at=(e,n)=>{
      // the point e km east and n km north along the great circle from the radar
      const D=Math.PI/180, d=Math.hypot(e,n)/6371, z=Math.atan2(e,n), la=Math.asin(Math.sin(lat*D)*Math.cos(d)+Math.cos(lat*D)*Math.sin(d)*Math.cos(z));
      const [x,y]=c.albers(lon+Math.atan2(Math.sin(z)*Math.sin(d)*Math.cos(lat*D),Math.cos(d)-Math.sin(lat*D)*Math.sin(la))/D,la/D);
      const i=4*(400*Math.floor((cy+100000-y)/500)+Math.floor((x-cx+100000)/500));
      return Array.from(c.output.slice(i,i+4));
    };
    assert.deepEqual(at(0,40),[53,75,146,255]);
    assert.deepEqual(at(40,0),[69,154,230,255]);
    assert.deepEqual(at(0,-40),[114,235,255,255]);
    assert.deepEqual(at(-40,0),[237,249,255,255]);
    for(const p of [[0,34],[0,46],[20,35],[0,0]]) assert.equal(at(...p)[3],0);
    // Far from the radar the Earth's curve matters: 200 km out to the northeast the flat-earth spot is miles off.
    const far={bbox:[cx-300000,cy-300000,cx+300000,cy+300000]};
    const ring={...d,rads:[{a0:44,a1:46,v:Array.from({length:230},(_,r)=>r>=198 && r<202?3:0)}]};
    c.tvPolar(far,ring,[1200,1200]);
    const D=Math.PI/180, dd=200/6371, la=Math.asin(Math.sin(lat*D)*Math.cos(dd)+Math.cos(lat*D)*Math.sin(dd)*Math.cos(45*D));
    const [fx,fy]=c.albers(lon+Math.atan2(Math.sin(45*D)*Math.sin(dd)*Math.cos(lat*D),Math.cos(dd)-Math.sin(lat*D)*Math.sin(la))/D,la/D);
    assert.equal(c.output[4*(1200*Math.floor((cy+300000-fy)/500)+Math.floor((fx-cx+300000)/500))+3],255,'an echo 200 km out sits where the globe puts it');
    c.tvPolar(V,d,[400,400]);
    const old=V.tvGrid;
    c.tvPolar(V,d,[400,400]);assert.equal(V.tvGrid,old);
    c.tvPolar(V,{...d,lat:lat+.15},[400,400]);assert.notEqual(V.tvGrid,old);
  }
});

test('TV scan windows use only real times including irregular endpoints', () => {
  const c=vm.createContext({});
  vm.runInContext(part('  function tvSample(', '  function playTV('),c);
  const times=[0,1,2,20,20,24,27,30,47,50,60,63,64,69,70,71,90,94,97,100];
  for (const [cap,minutes] of [[12,90],[12,60],[8,30],[10,120]]) {
    const picked=c.tvSample(times,t=>60000*t,{cap,minutes});
    assert.equal(picked.length,Math.min(cap,new Set(times.filter(t=>100-t<=minutes)).size));
    assert.equal(picked[0],times.find(t=>100-t<=minutes));
    assert.equal(picked.at(-1),100);
    assert.ok(picked.every((t,i)=>times.includes(t) && (!i || t>picked[i-1])));
  }
});
