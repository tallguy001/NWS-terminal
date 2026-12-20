'use strict';
// Page functions are also exercised with controlled inputs in check_app_cases.cjs.
// Playwright serializes them, so each uses only its arguments and the app in the page.
function forecastReady({ place, display }) {
  const name = document.getElementById('locName').textContent.trim();
  const requested = place.trim().toLowerCase();
  return !ZONEMAP.on() && !document.getElementById('resultsEl').classList.contains('hidden') &&
    _currentSection === 'forecast' && String(_lastLoc).toLowerCase() === requested &&
    (new URLSearchParams(location.hash.slice(1)).get('loc') || '').toLowerCase() === requested &&
    !!name && name === display;
}

function wisconsinReady() {
  const z = window.ZONEMAP, s = z && z._S;
  return !!(location.hash === '#state=WI' && z && z.on() && s.view === 'state' && s.st === 'WI' &&
    s.datas[0]?.st === 'WI' && s.datas[0].by.WIZ065 && s.geo && !document.getElementById('hmMap').classList.contains('is-moving'));
}

function mapStatus() {
  const z = window.ZONEMAP, s = z && z._S;
  return { hash: location.hash, on: !!z && z.on(), view: s?.view, state: s?.st, loaded: s?.datas[0]?.st,
    geo: !!s?.geo, moving: document.getElementById('hmMap')?.classList.contains('is-moving'),
    name: document.getElementById('locName')?.textContent, status: document.getElementById('hmStatus')?.textContent?.slice(0, 140) };
}

function stormWords() {
  // Exercise the real event finder and rundown. Live warnings have their own takeover test.
  const S = TVM._S, E = TVM._EX, C = TVM._CFG;
  const old = { alerts: S.alerts, topic: S.topic, spc: E.spc, grid: E.grid, seg: C.seg, nofresh: C.nofresh,
    periods: window.forecastPeriods, hours: window._hourlyPeriods, normals: window.climateNormals };
  try {
    const H = 36e5, now = Date.now(), r = {};
    S.alerts = []; E.spc = []; C.seg = ''; window.climateNormals = null;
    window.forecastPeriods = [{ name: 'Tonight', isDaytime: false, shortForecast: 'Cloudy', temperature: 34,
      temperatureUnit: 'F', startTime: new Date(now - H).toISOString(), endTime: new Date(now + 9 * H).toISOString() }];
    for (const start of [10, 60, 84]) {
      const ev = __storm({ start, len: start === 84 ? 8 : 16 });
      if (!ev || ev.kind !== 'snow') throw new Error('Snow fixture missing at ' + start + ' hours');
      const story = TVM._story(), ids = TVM._rundown().map(s => s.id);
      const later = ids.includes('forecast') && ids.indexOf('event') > ids.indexOf('forecast');
      if (start === 10) { r.nearH = story.h; r.nearRun = ids.slice(0, 3).join(','); }
      if (start === 60) { r.soonH = story.h; r.soonNote = story.note; r.soonOrder = later; }
      if (start === 84) { r.farText = story.h + ' | ' + story.note; r.farOrder = later; }
    }
    const d = new Date(now); d.setHours(6, 0, 0, 0);
    r.span = TVM._evSpan(+d + 96 * H, +d + 144 * H);
    r.near = TVM._evSpan(now + 5 * H, now + 15 * H);
    return r;
  } finally {
    S.alerts = old.alerts; S.topic = old.topic; E.spc = old.spc; E.grid = old.grid;
    C.seg = old.seg; C.nofresh = old.nofresh; window.forecastPeriods = old.periods;
    window._hourlyPeriods = old.hours; window.climateNormals = old.normals; TVM._EVT.dirty = true;
  }
}

function radarSample() {
  const root = document.getElementById('hrMap-radar'), stage = root.querySelector('.hr-stage');
  const s = HRMAP._state('radar'), f = s.frames[s.idx];
  const title = [...stage.querySelectorAll('svg.regmap-svg text')].map(x => x.textContent).find(x => /^Radar Pro:/.test(x));
  return { title, beam: stage.querySelector('.hr-beam-v')?.textContent, tilt: s.tilt || 0, angles: f?.proAngles || [],
    chips: [...root.querySelectorAll('[data-tilt]')].map(el => el.textContent.trim()),
    canvas: !!stage.querySelector('.hr-layers canvas, .hr-layers span'), key: !!stage.querySelector('img.hr-legend') };
}
function matchesBeam(sample, index) {
  const { title, beam, tilt, angles, chips, canvas, key } = sample;
  if (!canvas || !key || tilt !== index || angles.length < 5 || chips.length !== angles.length ||
      !angles.every((a, i) => Number.isFinite(a) && chips[i] === a.toFixed(1) + '°')) return false;
  const wanted = angles[index].toFixed(1) + '°';
  return beam === wanted && title === 'Radar Pro: reflectivity, ' + wanted + ' beam';
}
module.exports = { forecastReady, wisconsinReady, mapStatus, stormWords, radarSample, matchesBeam };
