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
