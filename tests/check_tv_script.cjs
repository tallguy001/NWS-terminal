'use strict';
/* Terminal TV's script desk (DESK in tv.js, v3.185.0), and My Weather's rundown as it was reworked with it.

   The faults it comes from, each of which reached air: "0.14 in of water in all in all" and "Buffalo, NY and Buffalo, NY" (23 December 2026);
   the forecast office's shorthand read out as it stands, "Chance Light Snow then Chance Snow Showers, 40% chance"; a product's stamp in the
   crawl, "646 AM CST Thu Dec 24 2026 A few wind gusts ..."; and on the morning of 24 December, with light snow at the station, the headline
   "Snow on the way: about 0.2 inches in the next 24 hours" over "Snow now, likely ending around 9 AM today", "snow possible now" on Hour by
   hour, a map and a whole screen for two tenths of an inch, and the forecasters' own words fifteenth of nineteen screens.

   Part 1, no browser: the dictionary (the forecast office's phrases as a person says them), the polish every line gets, and the check that
   names what is still wrong with a line.
   Part 2, made-up mornings and evenings in a browser: that morning as it was; the same with no wind chill to speak of; an evening with
   rain ahead. Every title, lead and line of the screens that are words is put through the check, and the rundown is held to its new order.

     node tests/check_tv_script.cjs <base url>   (part 1 alone when no address is given) */
const assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');

function desk() {
  const tv = fs.readFileSync(path.join(process.env.NWST_SITE || root, 'tv.js'), 'utf8'), i = tv.indexOf('  var DESK = (function () {'), j = tv.indexOf('\n  })();', i);
  assert.ok(i > 0 && j > i, 'tv.js has no script desk'); const c = { console: { warn() {} } }; vm.createContext(c); vm.runInContext(tv.slice(i, j + 8) + '\nthis.DESK = DESK;', c);
  return Object.assign({}, c.DESK, { check: (t, o) => Array.from(c.DESK.check(t, o)) });   // a list made in the other context is not this one's Array
}
function words() {
  const D = desk();
  const WX = [['Chance Light Snow then Chance Snow Showers', 'A chance of light snow, then snow showers'], ['Chance Snow Showers then Mostly Cloudy', 'A chance of snow showers, then mostly cloudy'],
    ['Mostly Sunny', 'Mostly sunny'], ['Slight Chance Rain Showers', 'A slight chance of showers'], ['Rain Likely', 'Rain likely'], ['Showers And Thunderstorms Likely', 'Showers and thunderstorms likely'],
    ['Chance Showers And Thunderstorms then Mostly Clear', 'A chance of showers and thunderstorms, then mostly clear'], ['Rain And Snow Likely then Chance Snow', 'Rain and snow likely, then a chance of snow'],
    ['Partly Sunny then Slight Chance Light Rain', 'Partly sunny, then a slight chance of light rain'], ['Patchy Fog then Sunny', 'Patchy fog, then sunny'], ['Areas Of Dense Fog', 'Areas of dense fog'],
    ['Sunny then Sunny And Breezy', 'Sunny, turning breezy'], ['Chance Rain/Snow', 'A chance of rain or snow'], ['Chance T-storms', 'A chance of thunderstorms'],
    ['Slight Chance Snow Showers then Chance Snow Showers', 'A slight chance of snow showers, then a chance of snow showers'], ['Chance Wintry Mix then Rain', 'A chance of a wintry mix, then rain'],
    ['Mostly Cloudy then Slight Chance Rain And Snow', 'Mostly cloudy, then a slight chance of rain and snow'], ['Chance Rain Showers then Chance Showers And Thunderstorms', 'A chance of showers, then showers and thunderstorms'],
    ['Heavy Snow And Blowing Snow', 'Heavy snow and blowing snow'], ['Chance Freezing Drizzle then Chance Light Snow', 'A chance of freezing drizzle, then light snow'], ['', '']];
  WX.forEach(([a, b]) => assert.equal(D.wx(a), b, 'wx: ' + a));
  WX.forEach(([a]) => assert.deepEqual(D.check(D.wx(a)), [], 'the phrase for "' + a + '" fails the desk\'s own check'));
  assert.equal(D.pct('Chance Light Snow then Chance Snow Showers', 40), 'A chance of light snow, then snow showers (40%)'); assert.equal(D.pct('Snow', 80), 'Snow, 80% chance'); assert.equal(D.pct('Mostly Sunny', 5), 'Mostly sunny');
  [['Chance Light Snow then Chance Snow Showers', 23, 'Chance of snow'], ['Chance Rain Showers', 50, 'Chance of rain'], ['Chance T-storms', 80, 'Chance of storms'], ['Rain And Snow Likely', 34, 'Chance of a wintry mix'],
    ['Chance Freezing Drizzle', 30, 'Chance of a wintry mix'], ['Mostly Sunny', 20, 'Chance of snow'], ['Mostly Sunny', 60, 'Chance of rain']].forEach(([a, t, b]) => assert.equal(D.chanceOf(a, t), b, 'chanceOf: ' + a + ' at ' + t));

  /* what the polish changes, each a line that reached air or would have */
  [['0.14 in of water in all in all', '0.14 inches of water in all'], ['Live from the storm: Buffalo, NY and Buffalo, NY', 'Live from the storm: Buffalo, NY'],
    ['About 0.2 in of snow at Oconomowoc, 6 AM today to 6 AM tomorrow', 'About 0.2 inches of snow at Oconomowoc, 6 AM today to 6 AM tomorrow'],
    ['Snow now, likely ending around 9 AM today, by the National Weather Service forecast.', 'Snow now, likely ending around 9 AM today.'],
    ['646 AM CST Thu Dec 24 2026 A few wind gusts up to 45 mph have been seen.', 'A few wind gusts up to 45 mph have been seen.'],
    ['a 80% chance of rain and a 8% chance later', 'an 80% chance of rain and an 8% chance later'], ['1 in of snow in all', '1 inch of snow in all'], ['About 1 inches in the next 24 hours', 'About 1 inch in the next 24 hours'],
    ['Rain, then rain.', 'Rain.'], ['Tonight tonight', 'Tonight'], ['Madison, WI, Madison, WI', 'Madison, WI'], ['Rain ends at 8 PM .', 'Rain ends at 8 PM.'], ['40 % chance', '40% chance'],
    /* v3.187.1, both on the live site on 24 December 2026 */
    ['Rain, 7 PM tonight to 4 AM tonight', 'Rain, 7 PM to 4 AM tonight'], ['Snow showers now, until about 5 PM tonight', 'Snow showers now, until about 5 PM today'], ['ending around 5:30 PM tonight', 'ending around 5:30 PM today'], ['6 AM Tuesday to 6 PM Tuesday', '6 AM to 6 PM Tuesday']].forEach(([a, b]) => assert.equal(D.polish(a), b, 'polish: ' + a));
  /* and what it leaves alone: lines that are right, a tile's "in", and the same word twice where it is meant */
  const GOOD = ['Sharply colder this evening: 51° now, 24° by 5 AM', 'Rain ends around 8 PM. Wet roads can freeze once it falls below 32° around 10 PM. Snow showers possible after 1 AM.', 'Tonight and Christmas Day',
    'From 6 AM Tuesday to 6 AM Wednesday', '0.5 in at the marker', 'Wind W 15 to 20 mph', 'Light snow now; snow chance up to 40% this hour · steady near 22° · W wind 25 mph', 'The next 12 hours, National Weather Service hourly forecast',
    'No good hours outside today. The least bad: noon to 3 PM', 'More and more clouds, on and on', 'Wind and wind chill', 'Snow and snow showers', 'lows 21° and 21°', 'Rain until about 8 PM tonight, then snow showers after 1 AM',
    'Light snow now, ending around 9 AM today', 'Little more than a dusting: about 0.1 inches still to come.', 'An 80% chance of rain', 'National Weather Service forecast, issued 6:32 AM', 'Snow in each six hours, inches', 'Next 24 hours: 0.2 in · next 72 hours: 0.2 in', 'Dry today then Friday brings rain', 'Monday and Monday Night', 'Rain Thursday, then Christmas Day is dry'];
  GOOD.forEach((t) => { assert.equal(D.polish(t), t, 'polish changed a good line: ' + t); assert.deepEqual(D.check(t), [], 'check faults a good line: ' + t); });
  [...GOOD, 'in all in all', 'a 8% chance, a 8% chance'].forEach((t) => assert.equal(D.polish(D.polish(t)), D.polish(t), 'polish is not settled after one pass: ' + t));
  /* what the check names */
  [['Chance Light Snow then Chance Snow Showers, 40% chance', /shorthand/], ['Rain Likely', /shorthand/], ['Non-tstm wnd gst 58 mph', /shorthand/], ['22° now, down to 20° by 8 AM; snow possible now', /possible/], ['High NaN°', /leaked/], ['undefined at 5 PM', /leaked/],
    ['646 AM CST Thu Dec 24 2026 A few gusts', /stamp/], ['0.2 in of snow by morning', /inches/], ['a 80% chance', /a for an/], ['Rain ends , then snow', /punctuation/], ['in all in all', /said twice/]].forEach(([t, re]) => assert.ok(D.check(t).some((x) => re.test(x)), 'check misses ' + re + ' in: ' + t + ' (' + D.check(t).join('; ') + ')'));
  assert.ok(D.check('Snow on the way: about 0.2 inches in the next 24 hours', { with: 'Snow now, likely ending around 9 AM today.' }).some((x) => /on the way/.test(x)), 'check misses "on the way" beside "now"');
  assert.deepEqual(D.check('Snow on the way: about 3 inches by morning', { with: 'Rain now, changing to snow about 9 PM.' }), [], 'rain now and snow on the way is no clash');
  console.log('PASS the script desk: ' + (WX.length - 1) + ' forecast phrases, the polish (' + GOOD.length + ' good lines left alone), and what the check names');
}

async function scenes(base) {
  const { launch } = require('./lib.cjs'), { setupTV } = require('./check_tv.cjs'), { fixture, EVENING, BLOCKS } = require('./check_tv_live.cjs');
  const browser = await launch(false), p = await browser.newPage({ viewport: { width: 1180, height: 820 }, serviceWorkers: 'block' }), errors = [], said = [];
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (/^\[TV\] script:/.test(m.text())) said.push(m.text()); });
  try {
    await p.route('**/*', (r) => { const u = new URL(r.request().url()); return u.origin === new URL(base).origin && !/^\/(p|api)\//.test(u.pathname) ? r.continue() : r.abort(); });
    await p.goto(base + '/', { waitUntil: 'domcontentloaded' });
    await p.evaluate(setupTV); await p.evaluate(fixture);
    await p.evaluate(() => { let b = document.getElementById('nwAfdBody'); if (!b) { b = document.createElement('div'); b.id = 'nwAfdBody'; b.hidden = true; document.body.appendChild(b); }   // the forecasters' key messages, as the Now page holds them
      b.innerHTML = '<ul class="nw-km"><li>Slick spots through today as rounds of snow showers continue. Less than a half inch of accumulation expected.</li><li>Wind chills in the single digits through Christmas morning.</li></ul><p class="nw-meta">NWS Milwaukee/Sullivan WI, Dec 24, 6:46 AM CST. Read the full discussion.</p>'; });
    const run = (at, f, o) => p.evaluate(`live(${at},${f},${o || '{}'})`);
    /* a screen put on air, and every line of words on it read back with what the desk makes of each */
    const air = async (id) => {
      await p.evaluate((id) => { TVM._CFG.seg = id; TVM._CFG.fast = true; TVM.go(); }, id);
      await p.waitForFunction((id) => { const st = document.querySelector('#tvEl .tv-stage'); return TVM._S.cur && TVM._S.cur.id === id && st && !st.classList.contains('out') && st.textContent.trim().length > 10; }, id, { timeout: 20000 });
      return p.evaluate(() => { const q = (s) => [...document.querySelectorAll(s)].map((e) => e.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean), D = TVM._script;
        const lines = q('#tvEl .tv-h, #tvEl .tv-lead, #tvEl .tv-sub, #tvEl .tv-open-h, #tvEl .tv-open-note, #tvEl .tv-open-pt span, #tvEl .tv-duo p, #tvEl .tv-duo h2, #tvEl .tv-day-c, #tvEl .tv-stage .tv-n, #tvEl .tv-stage .tv-k, #tvEl .tv-stamp, #tvEl .tv-win-sub');
        const all = lines.join(' | '); TVM._CFG.seg = ''; TVM._CFG.fast = false;
        return { lines, bad: lines.map((t) => [t, D.check(t, { with: all }).filter((x) => !/said twice/.test(x) || D.check(t).some((y) => y === x))]).filter((x) => x[1].length), head: (document.querySelector('#tvEl .tv-h') || {}).textContent, lead: (document.querySelector('#tvEl .tv-lead') || {}).textContent,
          open: (document.querySelector('#tvEl .tv-open-h') || {}).textContent, note: (document.querySelector('#tvEl .tv-open-note') || {}).textContent, text: (document.querySelector('#tvEl .tv-stage') || {}).textContent.replace(/\s+/g, ' ') }; });
    };
    const clean = async (label, ids) => { const out = {}; for (const id of ids) { const r = await air(id); assert.deepEqual(r.bad, [], label + ', ' + id + ': ' + JSON.stringify(r.bad)); assert.ok(r.lines.length >= 2, label + ', ' + id + ': nothing was read off the screen'); out[id] = r; } return out; };
    const periods = (list) => p.evaluate((list) => { list.forEach((x, i) => { Object.assign(window.forecastPeriods[i], { shortForecast: x[0], detailedForecast: '', probabilityOfPrecipitation: { value: x[1] }, temperature: x[2] }); }); }, list);

    /* 1. the morning of 24 December 2026 at Oconomowoc, 7:18 AM: light snow at the station, two tenths of an inch in the forecast, wind chill to zero by morning */
    const SNOW = `(h,i)=>({T:[22,20,20,20,21,22,22,21,21,21,20,20,19,18,17,16,15,15,15,15,15,15,15,16][i]??20,pop:[40,30,22,16,15,11,13,11,10,11,11,11][i]??8,sf:i<3?'Chance Light Snow':i<6?'Slight Chance Snow Showers':'Mostly Cloudy',dir:'W',w:i>12?22:20})`;
    const DUST = `{snow:[[-2,6,5.08],[4,6,0],[10,6,0],[16,6,0],[22,6,0],[28,6,0]],qpf:[[-2,6,0.4],[4,6,0]]}`;
    await periods([['Chance Light Snow then Chance Snow Showers', 40, 23], ['Chance Snow Showers then Mostly Cloudy', 11, 15], ['Mostly Sunny', 0, 33], ['Mostly Cloudy', 5, 29]]);
    let r = await run(31.3, SNOW, `{obs:{tempF:22,desc:'Light Snow'},blocks:${DUST},fp0:{shortForecast:'Chance Light Snow then Chance Snow Showers',detailedForecast:'',probabilityOfPrecipitation:{value:40}}}`);
    assert.equal(r.h, 'Light snow now, ending around 9 AM today', 'the headline says what is falling, and until when'); assert.doesNotMatch(r.h + ' ' + r.note, /on the way|by the National Weather Service forecast/);
    assert.match(r.note, /^Little more than a dusting: about 0\.\d inches still to come\.$/);
    assert.ok(!r.ids.includes('snow'), 'two tenths of an inch has no snow map: ' + r.ids.join(' ')); assert.ok(r.ids.includes('winter'), 'a wind chill of zero keeps the cold\'s screen'); assert.ok(!r.ids.includes('xsec'), 'no cross-section on My Weather');
    r.ids = r.ids.filter((x) => !/^(wpc|wpcrisk|spc|haz|cpc|ext-\d|more-\w+)$/.test(x));   // v3.242.0, v3.244.0: the days ahead, the national centers' maps and the other maps of the area are among the week's maps
    assert.ok(r.ids.indexOf('forecaster') > r.ids.indexOf('forecast') && r.ids.indexOf('forecaster') - r.ids.indexOf('forecast') <= 4, 'the forecasters\' words follow the week and its maps: ' + r.ids.join(' '));
    const turns = await p.evaluate(() => { TVM._S.cycle = 1; const a = TVM._rundown().map((s) => s.id); TVM._S.cycle = 2; const b = TVM._rundown().map((s) => s.id); TVM._S.cycle = 0; return { a, b, why: TVM._why(TVM._byId('forecaster')) }; });
    assert.ok(turns.a.includes('forecaster') && turns.b.includes('forecaster'), 'the forecasters\' words come every time round'); assert.ok(turns.a.includes('almanac') !== turns.b.includes('almanac'), 'the extras still take turns');
    assert.equal(turns.why, 'What the forecasters are watching');
    let S = await clean('24 December', ['open', 'now', 'hourly', 'outlook', 'forecast', 'forecaster', 'winter']);
    assert.match(S.open.text, /A chance of light snow, then snow showers \(40%\)/); assert.doesNotMatch(S.open.text, /Chance Light Snow then/);
    assert.match(S.hourly.lead, /; light snow now$/); assert.match(S.outlook.text, /A chance of snow showers, then mostly cloudy/); assert.match(S.outlook.text, /Chance of snow\s*11%/); assert.doesNotMatch(S.outlook.text, /Precipitation/);
    assert.equal(S.winter.head, 'The cold'); assert.match(S.winter.lead, /^Wind chill (near zero|-?\d+°) (now|by )/); assert.match(S.winter.text, /Coldest wind chill, next 24 hours/); assert.match(S.winter.text, /Snow, next 48 hours/);
    assert.match(S.forecast.text, /A chance of light snow, then snow showers/);
    /* "The cold" is a new layout: nothing of it may run off the stage, on a TV, an iPad either way up, or a phone */
    for (const [w, h] of [[1920, 1080], [1180, 820], [820, 1180], [390, 844]]) { await p.setViewportSize({ width: w, height: h }); await air('winter'); await p.waitForTimeout(250);
      const out = await p.evaluate(() => { const st = document.querySelector('#tvEl .tv-stage').getBoundingClientRect(); return [...document.querySelectorAll('#tvEl .tv-win-l, #tvEl .tv-win-r, #tvEl .tv-win-big, #tvEl .tv-win-bars, #tvEl .tv-win-r .tv-fact, #tvEl .tv-stage .tv-stamp')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < st.left - 2 || r.right > st.right + 2 || r.top < st.top - 2 || r.bottom > st.bottom + 2); }).map((e) => e.className); });
      assert.deepEqual(out, [], 'The cold at ' + w + ' by ' + h + ': off the stage: ' + out.join(', ')); }
    await p.setViewportSize({ width: 1180, height: 820 });

    /* 2. the same morning ten degrees warmer and nearly calm: a dusting and no cold to speak of has no winter screen at all */
    r = await run(31.3, `(h,i)=>({...(${SNOW})(h,i),T:33,w:4})`, `{obs:{tempF:33,desc:'Light Snow'},blocks:${DUST},fp0:{shortForecast:'Chance Light Snow then Chance Snow Showers',detailedForecast:'',probabilityOfPrecipitation:{value:40}}}`);
    assert.ok(!r.ids.includes('winter') && !r.ids.includes('snow'), 'a dusting with a wind chill in the 20s: ' + r.ids.join(' '));
    /* and with three inches in the forecast both are back */
    r = await run(31.3, `(h,i)=>({...(${SNOW})(h,i),pop:70,sf:'Snow Likely'})`, `{obs:{tempF:22,desc:'Light Snow'},blocks:{snow:[[-2,6,25.4],[4,6,38.1],[10,6,12.7],[16,6,0]],qpf:[[-2,6,2.5],[4,6,3.8],[10,6,1.3]]},fp0:{shortForecast:'Snow Likely',detailedForecast:'',probabilityOfPrecipitation:{value:70}}}`);
    assert.ok(r.ids.includes('snow') || r.ids.includes('event'), 'three inches of snow has its screens: ' + r.ids.join(' '));

    /* 3. the evening of 23 December, rain ahead of a sharp fall: the lines that were right stay as they were */
    await periods([['Rain then Chance Snow Showers', 92, 24], ['Mostly Cloudy', 20, 30], ['Chance Snow Showers', 35, 18], ['Partly Sunny', 5, 28]]);
    r = await run(17.6, EVENING, `{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS}}`);
    assert.equal(r.h, 'Sharply colder this evening: 51° now, 24° by 5 AM'); assert.ok(!r.ids.includes('xsec'));
    S = await clean('23 December, evening', ['open', 'now', 'hourly', 'forecast']);
    r = await run(17.6, EVENING, `{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS},mode:'pro'}`); assert.ok(!r.ids.includes('xsec') && r.ids.includes('velocity'), 'More detail keeps the velocity and has no cross-section: ' + r.ids.join(' '));

    /* 4. v3.187.1, four lines the live site aired on 24 December 2026.
       Oconomowoc, 9:30 AM: "Snow showers now, until about 5 PM tonight" over "about 0.6 inches of snow for the whole storm", and "Snow showers ends
       about 5 PM" at the head of the ticker. Six tenths of an inch is not a storm, and nobody says "5 PM tonight". */
    const SHOWERS = `(h,i)=>({T:24,pop:h<17?60:h<19?20:8,sf:h<17?'Snow Showers Likely':'Mostly Cloudy',dir:'W',w:12})`;
    r = await run(33.5, SHOWERS, `{obs:{tempF:24,desc:'Light Snow Showers'},blocks:{snow:[[-4,6,7.6],[2,6,7.6],[8,6,0],[14,6,0]],qpf:[[-4,6,0.6],[2,6,0.6],[8,6,0]]},fp0:{shortForecast:'Snow Showers Likely',detailedForecast:'',probabilityOfPrecipitation:{value:60}}}`);
    assert.equal(r.h, 'Snow showers now, until about 5 PM today'); assert.match(r.note, /about 0\.6 inches of snow in all\.$/); assert.doesNotMatch(r.h + r.note + r.line, /5 PM tonight|whole storm/);
    assert.equal((await p.evaluate(() => TVM._nowl.next()))[0], 'Snow showers end about 5 PM', 'showers end; snow ends');
    /* three inches is still a storm */
    r = await run(33.5, SHOWERS.replace("'Snow Showers Likely'", "'Snow'").replace('60', '90'), `{obs:{tempF:24,desc:'Snow'},blocks:{snow:[[-4,6,38.1],[2,6,38.1],[8,6,0]],qpf:[[-4,6,3.8],[2,6,3.8],[8,6,0]]},fp0:{shortForecast:'Snow',detailedForecast:'',probabilityOfPrecipitation:{value:90}}}`);
    assert.match(r.h + ' ' + r.note, /for the whole storm|inches/, 'three inches keeps its storm: ' + r.h + ' / ' + r.note); assert.doesNotMatch(r.note, / in all\.$/);
    /* an evening's rain that runs past midnight said "7 PM tonight to 4 AM tonight" */
    r = await run(15.2, `(h,i)=>({T:44,pop:(h>=19||h<4)?85:15,sf:(h>=19||h<4)?'Rain':'Cloudy',dir:'S',w:10})`, `{obs:{tempF:45,desc:'Cloudy'},blocks:{qpf:[[4,6,9],[10,6,8],[16,6,0]]},fp0:{shortForecast:'Rain',detailedForecast:'',probabilityOfPrecipitation:{value:85}}}`);
    assert.match(r.line, /^Rain, 7 PM to 4 AM tonight/); assert.doesNotMatch(r.h + r.note + r.line, /tonight to \d+ [AP]M tonight/);
    assert.deepEqual(await p.evaluate(() => { const z = Math.floor(Date.now() / 36e5) * 36e5, at = (h) => z + h * 36e5; return [TVM._clockSpan(at(4), at(13)), TVM._clockSpan(at(4), at(20)), TVM._clockSpan(at(4), at(7)), TVM._evWhen(at(2)), TVM._evWhen(at(3))]; }),
      ['7 PM to 4 AM tonight', '7 PM tonight to 11 AM tomorrow', '7 PM to 10 PM tonight', '5 PM today', '6 PM tonight']);
    /* Atlanta, about 5:30 PM: the opening led with tonight's freeze while the station reported a thunderstorm. What is overhead leads; the
       forecast's own story goes under it. A storm in the vicinity is "nearby"; a cloudy sky changes nothing. */
    await periods([['Mostly Clear', 5, 27], ['Sunny', 0, 48], ['Clear', 0, 30], ['Sunny', 0, 52]]);
    const COOL = `(h,i)=>({T:i<4?50:i<9?38:27,pop:3,sf:'Mostly Clear',dir:'NW',w:8})`;
    r = await run(17.6, COOL, `{obs:{tempF:50,desc:'Mostly Cloudy'},blocks:{}}`); const plain = r.h; assert.doesNotMatch(plain, /thunder/i);
    r = await run(17.6, COOL, `{obs:{tempF:50,desc:'Thunderstorm'},blocks:{}}`); assert.equal(r.h, 'Thunderstorm now'); assert.ok(r.note.indexOf(plain + '.') === 0, 'the forecast\'s story goes under it: ' + r.note);
    r = await run(17.6, COOL, `{obs:{tempF:50,desc:'Thunderstorm in Vicinity'},blocks:{}}`); assert.equal(r.h, 'Thunder nearby now');
    r = await run(17.6, COOL, `{obs:{tempF:50,desc:'Thunderstorm',age:120},blocks:{}}`); assert.equal(r.h, plain, 'a report two hours old is not "now"');
    S = await clean('24 December, the four mended lines', ['open']);

    /* 5. v3.189.1, two more lines of 24 December, seen on the live site that evening.
       4:54 PM, half an hour after sunset: "This afternoon's high of 23° is 5° below the normal 28°". Once the day is done the note is
       about the next day's high; at 1 PM it is still about today's. */
    await periods([['Mostly Cloudy', 5, 23], ['Mostly Cloudy', 10, 15], ['Mostly Sunny', 0, 33], ['Mostly Cloudy', 5, 29]]);
    const DRY = `(h,i)=>({T:22,pop:5,sf:'Mostly Cloudy',dir:'W',w:8})`, withNormal = () => p.evaluate(() => { window.climateNormals = { avgHigh: 28, avgLow: 13 }; const s = TVM._story(); window.climateNormals = null; return { h: s.h, note: s.note, part: TVM._dayPart(), day: window.forecastPeriods[0].name, next: window.forecastPeriods[2].name }; });
    await run(37, DRY, `{obs:{tempF:22,desc:'Mostly Cloudy'},blocks:{}}`); let n = await withNormal();
    assert.equal(n.part, 'This afternoon'); assert.equal(n.note, n.day + '\u2019s high of 23° is 5° below the normal 28°.', 'at 1 PM the note is about today: ' + n.note);
    await run(40.9, DRY, `{obs:{tempF:22,desc:'Mostly Cloudy'},blocks:{}}`); n = await withNormal();
    assert.equal(n.part, 'This evening', 'the sun has been down half an hour'); assert.equal(n.note, n.next + '\u2019s high of 33° is 5° above the normal 28°.', 'after sunset the note is about the next day: ' + n.note); assert.doesNotMatch(n.h + ' ' + n.note, new RegExp(n.day + '\u2019s high'));
    /* 5:56 PM: "Snow chance 47% this hour" with light snow at the station. What is falling leads; the chance goes under it. With an
       overcast sky the chance is the headline as before, and a shower only in the vicinity changes nothing. */
    const CHANCE = `(h,i)=>({T:21,pop:i<2?47:i<5?38:10,sf:i<5?'Chance Snow Showers':'Mostly Cloudy',dir:'W',w:18})`;
    await periods([['Scattered Snow Showers', 47, 23], ['Scattered Snow Showers', 38, 15], ['Mostly Sunny', 0, 33], ['Mostly Cloudy', 5, 29]]);
    r = await run(41.9, CHANCE, `{obs:{tempF:21,desc:'Overcast'},blocks:{}}`); assert.equal(r.h, 'Snow chance 47% this hour', 'nothing falling: the chance leads');
    r = await run(41.9, CHANCE, `{obs:{tempF:21,desc:'Light Snow'},blocks:{}}`); assert.equal(r.h, 'Light snow now'); assert.equal(r.note, 'The forecast has a 47% chance of snow this hour.');
    r = await run(41.9, CHANCE, `{obs:{tempF:21,desc:'Light Snow Fog/Mist'},blocks:{}}`); assert.equal(r.h, 'Light snow now', 'the fog is not part of what is falling');
    r = await run(41.9, CHANCE, `{obs:{tempF:21,desc:'Showers in Vicinity'},blocks:{}}`); assert.equal(r.h, 'Snow chance 47% this hour', 'a shower nearby is not falling here');
    r = await run(41.9, CHANCE, `{obs:{tempF:21,desc:'Light Snow',age:120},blocks:{}}`); assert.equal(r.h, 'Snow chance 47% this hour', 'a report two hours old is not "now"');
    S = await clean('24 December, the evening\'s two lines', ['open']);

    assert.deepEqual(said, [], 'the desk logged a fault on air'); assert.deepEqual(errors, []);
    console.log('PASS My Weather with the script desk: the morning of 24 December as it should have read, a dusting with and without the cold, three inches, the evening before, four lines mended in v3.187.1 and two in v3.189.1; every line of ' + 13 + ' screens through the check');
  } finally { await p.close(); await browser.close(); }
}

(async () => { words(); if (process.argv[2]) await scenes(process.argv[2]); })().catch((e) => { console.error(e); process.exitCode = 1; });
