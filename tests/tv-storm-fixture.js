// Terminal TV test fixture (v3.153.0): a made-up snowstorm written into the page, the NWS hourly forecast and grid for the next 96 hours. __storm({ start, len, mixStart }) starts it start hours from now for len hours; it returns TV's event.
window.__storm = function (opt) {
  opt = opt || {};
  var H = 3600e3, t0 = Math.floor(Date.now() / H) * H, start = opt.start == null ? 10 : opt.start, len = opt.len || 16;
  var per = [];
  for (var i = 0; i < 96; i++) {
    var t = t0 + i * H, k = i - start, inEv = k >= 0 && k < len, edge = inEv && (k < 2 || k >= len - 2);
    var temp = Math.round(34 - Math.max(0, i - start + 3) * 0.6); if (temp < 18) temp = 18;
    per.push({ number: i + 1, startTime: new Date(t).toISOString(), endTime: new Date(t + H).toISOString(), isDaytime: true, temperature: temp, temperatureUnit: 'F',
      probabilityOfPrecipitation: { value: inEv ? (edge ? 55 : 95) : (k === -1 || k === len ? 30 : 5) }, windSpeed: '15 mph', windDirection: 'NE',
      shortForecast: inEv ? (k < 2 && opt.mixStart ? 'Rain And Snow' : edge ? 'Light Snow Likely' : 'Snow') : 'Cloudy', detailedForecast: '', relativeHumidity: { value: 85 } });
  }
  window._hourlyPeriods = per;
  var B = 6 * H, b0 = Math.floor(t0 / B) * B, snow = [], qpf = [], ice = [], wx = [];
  for (var j = 0; j < 16; j++) {
    var a = b0 + j * B, e = a + B, s = 0;
    for (var h = Math.max(a, t0); h < e; h += H) { var kk = (h - t0) / H - start; if (kk >= 0 && kk < len) { var mid = 1 - Math.abs((kk + 0.5) - len / 2) / (len / 2); s += 0.12 + 0.5 * mid; } }
    var vt = new Date(a).toISOString().replace('.000Z', '+00:00') + '/PT6H';
    snow.push({ validTime: vt, value: s * 25.4 }); qpf.push({ validTime: vt, value: s / 12 * 25.4 }); ice.push({ validTime: vt, value: 0 });
  }
  for (var m = 0; m < 96; m++) { var tt = t0 + m * H, q = m - start, on = q >= 0 && q < len; wx.push({ validTime: new Date(tt).toISOString().replace('.000Z', '+00:00') + '/PT1H', value: on ? [{ coverage: 'definite', weather: q < 2 && opt.mixStart ? 'rain' : 'snow', intensity: 'moderate' }].concat(q < 2 && opt.mixStart ? [{ coverage: 'definite', weather: 'snow', intensity: 'light' }] : []) : [{ coverage: null, weather: null }] }); }
  var g = TVM._EX.grid || {};
  TVM._EX.grid = { snow: { uom: 'wmoUnit:mm', values: snow }, ice: { uom: 'wmoUnit:mm', values: ice }, qpf: { uom: 'wmoUnit:mm', values: qpf }, wx: { values: wx }, ws: g.ws, wd: g.wd, at: Date.now(), upd: Date.now() - 40 * 60e3 };
  TVM._EVT.dirty = true; TVM._CFG.nofresh = true;
  return TVM._event();
};
// v3.154.0: a made-up SPC discussion over the place, and two made-up ticker items, for the live desk in the demo and tests
window.__bulletin = function () {
  var la = +currentLat, lo = +currentLon;
  TVM._liveAdd({ key: 'demo-md-' + Date.now(), kind: 'md', t: Date.now() - 6 * 6e4, exp: Date.now() + 3 * 36e5, num: 2999, tier: 2, who: 'Storm Prediction Center (demo)', title: 'SPC mesoscale discussion 2999',
    txt: 'Areas affected...southern Wisconsin into northern Illinois\n\nConcerning...Heavy snow\n\nValid 170300Z - 170900Z\n\nSUMMARY...Demo text, not a real discussion. Bands of heavy snow with rates of 1 to 2 inches an hour are possible across southern Wisconsin through the overnight hours, heaviest along and east of a line from Madison to Fond du Lac.\n\n',
    geom: { type: 'Polygon', coordinates: [[[lo - 1.9, la - 0.7], [lo + 0.5, la - 1.0], [lo + 0.9, la + 0.3], [lo - 0.1, la + 1.0], [lo - 2.0, la + 0.5], [lo - 1.9, la - 0.7]]] }, rel: { over: true, mi: 0 } });
  TVM._LIVE.news.unshift({ key: 'demo1', t: Date.now() - 4 * 6e4, text: 'Snow reports (demo): Hartland 2.1 in, Sussex 1.8 in, Delafield 1.5 in' }, { key: 'demo2', t: Date.now() - 9 * 6e4, text: 'Forecaster update (demo): snow rates increased for the overnight hours' });
  TVM._S.sinceB = 2;
};
// v3.155.0: made-up model runs for the storm from __storm, so the "What the models say" segment has something to show in the demo and tests.
// Each model's hourly snow follows the storm's shape, scaled; HRRR stops 6 hours before the storm ends. The ensemble's 51 runs spread around 5.5 in.
window.__models = function (opt) {
  opt = opt || {};
  var e = TVM._event(); if (!e) return null;
  var H = 3600e3, t0 = Math.floor(Date.now() / H) * H, n = 120, a = e.W[0], b = e.W[1], len = (b - a) / H;
  var shape = function (t) { if (t <= a || t > b) return 0; var k = (t - a) / H - 0.5; return 1 - Math.abs(k - len / 2) / (len / 2) + 0.15; };
  var norm = 0; for (var t = a + H; t <= b; t += H) norm += shape(t);
  var mk = function (tot, stop) { var rows = []; for (var i = 0; i < n; i++) { var tt = t0 + i * H; if (stop && tt > stop) break; var s = tot * shape(tt) / norm; rows.push({ t: tt, T: 25, P: s / 10, S: s }); } return rows; };
  var M = [['NBM', '#F5C451', 5.6], ['GFS', '#5BA4FF', 4.1], ['ECMWF', '#7CD992', 6.3], ['GEM', '#E58BFF', 7.4], ['ICON', '#FF8A5C', 5.0], ['UKMO', '#4FD1C5', 4.8], ['HRRR', '#FF5C8A', 6.8]];
  var run = t0 - 3 * H;
  var res = { t: [], s: M.map(function (m) { return { m: ['x', m[0], m[1]], rows: mk(m[2], m[0] === 'HRRR' ? b - 6 * H : 0), src: 'gs', newest: run }; }), now: t0 };
  var et = [], runs = []; for (var j = 0; j < n; j++) et.push(t0 + j * H);
  for (var r = 0; r < 51; r++) { var tot = 5.5 * Math.exp(0.55 * Math.sin(r * 2.399) * Math.sqrt(r / 50 + 0.02) * 1.6) - (r % 9 === 0 ? 4 : 0); if (tot < 0) tot = 0;
    var S = et.map(function (tt) { return tot * shape(tt) / norm; }); runs.push({ T: S.map(function () { return 25; }), P: S.map(function (x) { return x / 10; }), S: S }); }
  var ens = { t: et, runs: runs, now: t0 };
  MODX.cmpData = function () { return Promise.resolve(res); }; MODX.ensData = function () { return Promise.resolve(ens); };
  TVM._SPR.key = ''; TVM._SPR.d = null;
  return TVM._spread(e);
};
