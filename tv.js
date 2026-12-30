/* ════ Terminal TV 2.2 ════
   The Terminal as a channel that runs itself, for a TV, a spare iPad on a stand, or a stream. Opened at #tv (the place last
   viewed, else the first saved place) or #tv&loc=<place>. Loaded by app.js only when the address asks for it, so the rest of the
   app never pays for it.

   How it works: the place is loaded the normal way (doFetch), so every number is the one the app shows. The TV owns the whole
   screen and steps through segments. Map segments borrow the app's own map cards (the radar's #hrMap-radar and the Weather
   maps' #regMapCard), moved into the TV's stage and drawn by their own code; the rest are drawn here from what the app already
   holds. A 1920 by 1080 canvas is scaled to fit any screen, so a TV, an iPad and a 1080p stream all show the same picture.

   Keeping itself current, with no one touching it:
   - each segment draws from fresh data when it comes up (the radar asks for new frames, a map past its refresh time redraws);
   - the place is reloaded in the background every 10 minutes (observations, forecast, discussion), between map segments;
   - alerts for the place are read every minute; a warning takes over the screen at once and comes back every other segment;
   - the city ticker is re-read every 10 minutes;
   - a new release of the app reloads the page (checked every 10 minutes), and the page reloads itself once a night;
   - the screen is asked to stay awake (Safari supports this; setting Auto-Lock to Never is the sure way on an iPad).

   Options in the address: &mode=local|pro|storm|national|chase|cams, &loc=<place>, &seg=<id> (show one segment only, kept fresh), &music=0 (start with the music off), &broadcast=1 (leaves out anything the
   Terminal has no right to rebroadcast: the camera tour and the paid lightning feed), &fast=1 (short segments, for tests).
   Segment ids: open, confidence, guidance, moisture, tracks, six, update, outlook, turn, changes, regional, nationalRadar, event, event2, models, now, hourly, radar, satellite, snow, rain, velocity, xsec, winter, temps, surface, future, snow, storms, forecast, forecaster, cams, almanac, national, radar2.
   Which run, and in what order, the weather decides (see "the weather sets the rundown").
   v3.177.0: two channels. My Weather (&mode=local; &mode=pro is the same with more detail, the switch in the controls) opens with what is
   happening and what changes next, and brings the screens that show it forward (see "My Weather follows the weather"). Storm is as it was.
   v3.178.0: a third channel, National (&mode=national): the country's storms, a story at a time, built from the storms in force (see
   "the National channel"). Its screens have ids that begin nat-.
   v3.179.0: the warnings that cannot wait take the channel the way a tornado warning does, while the place is inside them: severe
   thunderstorm, extreme wind, snow squall, and a flash flood warning for its first half hour or whenever it is a considerable or
   catastrophic one (see TORN: KIND, covers). A warned storm on a course for a place not yet in the warning breaks in as
   "Heading this way" (id heading) with the time it is nearest.
   v3.180.0: a story is held from when it begins until it ends by its own rule (see "stories that begin and end"), and every screen
   says why it is on, in a line under the acts (see "why this screen is on").
   v3.181.0: the live layer (see NOWL): moments over any screen, the one line at the head of the ticker, the radar in the corner on
   My Weather while echoes are near, and two screens, Upstream (id upstream) and What just happened (id after).
   v3.182.0: two more channels. Chase (&mode=chase) stays on the most dangerous warned storm in the country (see CHASE; its screens have
   ids that begin ch-). Cameras (&mode=cams) goes to a camera inside each of the day's stories, and home when it is falling at home.
   National goes to a tornado warning when one is in force, and has two more screens: Is it coming here? (nat-here) and Travel (nat-travel).
   v3.183.0: My Weather has editions by the time of day (&edition=morning|day|evening|overnight fixes one; see "editions"), an overnight
   screen on a quiet night (id night), and Since you last looked (id since). The narrator says the story's headline.
   v3.183.1: what a first look on real weather showed (24 December 2026): see quietNight, travel and "Is it coming here?".
   v3.184.0: the radar cross-section (xsec) is off My Weather, with or without More detail: it went to the strongest echo within 75 miles, which in
   light snow at Oconomowoc was a wind farm. It stays on the Storm channel, where it is put up only for a storm (xsWorth and segXsec), and a link
   still opens it. Wind farms and the rest of what is not weather are off every radar the channel shows (CLUT in app.js).
   v3.185.0: the script desk (DESK): one dictionary for how the channel words things, a polish every title, lead and note passes through, and a
   check that names what is still wrong with a line. My Weather reworked with it: what is falling is said as falling (the opening and Hour by
   hour), the forecast office's shorthand is put into words, a dusting has no snow map and the Snow and cold screen leads with the cold when that
   is the story (snowWorth, winterWorth), and the forecasters' own words follow the week ahead, every time round. */
var TVM = (function () {
  var MIN = 60000, W = 1920, H = 1080;
  var P = new URLSearchParams(location.hash.replace(/^#/, ''));
  var CFG = { edition: /^(morning|day|evening|overnight)$/.test(P.get('edition') || '') ? P.get('edition') : '', loc: P.get('loc') || '', seg: P.get('seg') || '', demo: P.get('demo') === 'storm', broadcast: P.get('broadcast') === '1', fast: P.get('fast') === '1', look: P.get('look') === 'classic' ? 'classic' : '', ident: P.get('ident') !== '0', writer: P.get('writer') === '0' ? false : lsGet('tv_writer', '1') === '1', xsmin: P.get('xsmin') != null ? +P.get('xsmin') : 35 };
  var MODES = ['local', 'pro', 'storm', 'national', 'chase', 'watch', 'cams', 'models'], CHANNELS = [['local', 'My Weather'], ['national', 'National'], ['storm', 'Storm'], ['chase', 'Chase'], ['watch', 'Watches'], ['cams', 'Cameras'], ['models', 'Models']];
  function away() { return CFG.mode === 'national' || CFG.mode === 'chase' || CFG.mode === 'watch' || CFG.mode === 'cams' || CFG.mode === 'models'; }   // v3.182.0: the channels that look away from home   // v3.177.0: Pro is My Weather with more detail (the switch in the controls); v3.178.0: National
  /* ════ v3.223.0: four channels ════
     Mike, 28 December 2026, on a list that had "fewer channels" in it. Seven buttons, and with no storm at home ten of Storm's eleven screens were My
     Weather's; Chase and Watches were National's stories told in two more places. Now My Weather, National, Cameras and Models are the buttons.
       Storm     has its button while there is a storm to cover here (stormOn), and My Weather turns to that coverage by itself as before;
       National  goes to the warned storms and the watches in its own round (NAT.list). Chase and Watches are its desks: tapped while it is on, the
                 button steps to Chase, then Watches, then National again, for whoever wants to stay on one.
     Every address that worked still does: &mode=storm, chase and watch open what they always opened. Only a channel remembered from last time gives
     way: Storm to My Weather, and the two desks to National. */
  var DESKS = ['national', 'chase', 'watch'];
  function stormOn() { try { return CFG.mode === 'storm' || homeTakes() || (!!S.loadedAt && (coverage('quiet') !== 'local' || /^(storm|wevent|revent)$/.test(mood()))); } catch (e) { return CFG.mode === 'storm'; } }
  function channels() { return CHANNELS.filter(function (c) { return c[0] !== 'chase' && c[0] !== 'watch' && (c[0] !== 'storm' || stormOn()); }); }
  function kept() { var k = lsGet('tv_program', 'local'); return k === 'storm' ? 'local' : DESKS.indexOf(k) > 0 ? 'national' : k; }
  var requested = P.get('mode') || kept();
  CFG.mode = MODES.indexOf(requested) < 0 ? 'local' : requested;
  var detail = CFG.mode === 'pro' || (CFG.mode !== 'local' && lsGet('tv_detail', '0') === '1');   // v3.177.0: kept while another channel is on, so My Weather comes back as it was left
  // A pinned camera cannot override the broadcast exclusion.
  if (CFG.broadcast && CFG.seg === 'cams') CFG.seg = '';
  var S = { on: false, i: -1, cur: null, timer: null, paused: false, at: 0, dur: 0, since: 0, warnShown: 0, alerts: [], alertsAt: 0, tick: [], tickAt: 0,
            loadedAt: 0, started: Date.now(), seq: 0, ctlT: null, lock: null, pageT: null };

  function $(id) { return document.getElementById(id); }
  function q(sel, root) { return (root || document).querySelector(sel); }
  function tz() { return typeof locTimezone !== 'undefined' && locTimezone ? locTimezone : undefined; }
  function clock(ms) { return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz() }); }
  function ago(ms) { var m = Math.round((Date.now() - ms) / MIN); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : Math.floor(m / 60) + ' h ' + (m % 60 ? m % 60 + ' min ' : '') + 'ago'; }
  function strip(h) { var d = document.createElement('div'); d.innerHTML = h || ''; return (d.textContent || '').replace(/\s+/g, ' ').trim(); }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function dur(s) { return CFG.fast ? 5000 : s * 1000; }
  function place() { return (typeof _lastName !== 'undefined' && _lastName) || (typeof _lastLoc !== 'undefined' && _lastLoc) || CFG.loc; }
  function city() { return String(place() || '').split(',')[0]; }
  function tcol(f) { return typeof OBSUI !== 'undefined' ? OBSUI.tcol(f) : '#E8EEF6'; }
  function pop(p) { return p && p.probabilityOfPrecipitation && p.probabilityOfPrecipitation.value ? p.probabilityOfPrecipitation.value : 0; }
  function periodsAll() {   // v3.157.0: a period that has ended is gone ("Sunny this afternoon" at 6 PM)
    var fp = typeof forecastPeriods !== 'undefined' && forecastPeriods ? forecastPeriods : [], now = Date.now();
    var live = fp.filter(function (p) { var e = Date.parse(p.endTime); return !isFinite(e) || e > now; }); return live.length ? live : fp;
  }
  function periods() {
    var live = periodsAll();
    /* v3.204.0: and so is the day once the sun is down (dusk), though the Weather Service's day runs to 6 PM. At Oconomowoc on 25 December 2026, at
       5:34 PM, with the sun down since 4:24 and 33\u00B0 already reached, the opening said "Mostly sunny today, high 31\u00B0" over a night sky.
       What could still happen before 6 PM is not dropped: inForecast, which looks for thunder and the like, reads every period (periodsAll). */
    return live.length > 1 && live[0].isDaytime && dusk() && !live[1].isDaytime ? live.slice(1) : live;
  }


  /* ════ v3.185.0: the script desk ════
     How Terminal TV words things, in one place, so that a line is not at the mercy of whichever function built it. It came from the
     faults that kept reaching air one at a time: "in all in all", "Buffalo, NY and Buffalo, NY", the forecast office's shorthand read out as
     it stands ("Chance Light Snow then Chance Snow Showers, 40% chance"), a raw product stamp in the crawl, "snow possible now" and "Snow on
     the way" while it was snowing.
     - wx(): the forecast office's short phrase as a person would say it; pct() adds the chance; chanceOf() names the chance by what would fall.
     - polish(): every title, line and note passes through it on its way to the screen: a thing said twice is said once, a sentence says
       "inches" where a tile says "in", "a 80%" is "an 80%", a product's stamp and a source named a second time are dropped.
     - check(): what is still wrong with a line once it is polished (a value that leaked, shorthand, a clash of "now" and "on the way").
       The checks in tests/ put every screen of made-up days through it and fail on any; on air a fault is logged once ("[TV] script:").
     A new way of saying something goes here, and its test in tests/check_tv_script.cjs. */
  var DESK = (function () {
    function low(t) { return String(t == null ? '' : t).toLowerCase().replace(/\s+/g, ' ').trim(); }
    function up(t) { t = String(t || ''); return t.charAt(0).toUpperCase() + t.slice(1); }
    /* the dictionary: the forecast office's terms, and ours */
    var TERMS = [[/\bt-?storms?\b/g, 'thunderstorms'], [/\btstms?\b/g, 'thunderstorms'], [/\brain showers\b/g, 'showers'], [/\s*\/\s*/g, ' or '], [/\bfrzg\b/g, 'freezing'],
                 [/\bpcpn\b|\bprecip\b/g, 'precipitation'], [/\bwintry mix\b/g, 'a wintry mix'], [/\bisold\b/g, 'isolated'], [/\bsct\b/g, 'scattered']];
    function wx(short) {
      var t = low(short), last = ''; if (!t) return '';
      TERMS.forEach(function (r) { t = t.replace(r[0], r[1]); });
      var parts = t.split(/\s+then\s+/).map(function (p) {
        var m = /^(slight chance|chance)(?: of)? (.+)$/.exec(p), odds = m ? m[1] : '', what = m ? m[2] : p, out = odds ? (odds === last ? what : 'a ' + odds + ' of ' + what) : what;
        last = odds; return { odds: odds, what: what, out: out };
      });
      for (var i = 1; i < parts.length; i++) if (!parts[i].odds && !parts[i - 1].odds && parts[i].what.indexOf(parts[i - 1].what + ' and ') === 0) parts[i].out = 'turning ' + parts[i].what.slice(parts[i - 1].what.length + 5);   // "sunny then sunny and breezy"
      return up(parts.map(function (p, n) { return (n ? (/^turning /.test(p.out) ? ', ' : ', then ') : '') + p.out; }).join(''));
    }
    function pct(short, pp) { var w = wx(short); return !(pp >= 15) ? w : /chance|likely/.test(w.toLowerCase()) ? w + ' (' + pp + '%)' : w + ', ' + pp + '% chance'; }
    function chanceOf(short, tempF) {
      var t = low(short), snow = /snow|flurr/.test(t), ice = /freezing|sleet|wintry|ice pellets/.test(t), rain = /rain|shower|drizzle/.test(t.replace(/snow showers?/g, 'snow'));
      if (/thunder|t-?storm/.test(t)) return 'Chance of storms'; if (ice || (snow && rain)) return 'Chance of a wintry mix'; if (snow) return 'Chance of snow'; if (rain) return 'Chance of rain';
      return tempF != null && tempF <= 34 ? 'Chance of snow' : 'Chance of rain';
    }
    var TWICE_OK = /^(?:more|on|again|so|very|over|far|up|down|out|round)$/i;   // "more and more", "on and on"
    /* a thing said twice is said once. One word joined to itself by "and" or a comma is only that when the sentence stops there: "Buffalo and
       Buffalo." is, "wind and wind chill" is not. */
    function twice(a, sep, rest) { return !TWICE_OK.test(a) && (/ /.test(a) || sep === ' ' || !/^ ?[A-Za-z]/.test(rest)); }
    function once(m, a, sep, at, all) { return twice(a, sep, all.slice(at + m.length)) ? a : m; }
    var RULES = [
      /* v3.187.1, seen on the live site on 24 December 2026: "Rain, 7 PM tonight to 4 AM tonight" (the day said at both ends of a span) and
         "until about 5 PM tonight" (nobody says that of 5 o'clock). Both are mended where they are made; these catch any other maker. */
      ['a span\u2019s day said twice', /\b(\d{1,2}(?::\d\d)? [AP]M|noon|midnight) (today|tonight|tomorrow|this evening|[A-Z][a-z]+day) to (\d{1,2}(?::\d\d)? [AP]M|noon|midnight) \2\b/g, '$1 to $3 $2'],
      ['tonight twice', /(\b\d{1,2}(?::\d\d)? [AP]M tonight\b[^.;:]*?\b\d{1,2}(?::\d\d)? AM) tonight\b/g, '$1'],   // v3.203.0: "heaviest until 7 PM tonight, ending around 1 AM tonight"
      ['five o\u2019clock tonight', /\b(5(?::\d\d)?) PM tonight\b/g, '$1 PM today'],
      /* v3.221.0: "East wind around 0 mph" (the week ahead, 28 December 2026) is the forecast office's software saying calm */
      ['a wind of nothing', /\b(?:(?:north|south|east|west)(?:north|south|east|west)*\s+)?winds? (?:around|near) 0 mph\b/gi, function (m) { return /^[A-Z]/.test(m) ? 'Calm wind' : 'calm wind'; }],
      ['stamp', /(^|\s)\d{3,4} (?:AM|PM) [A-Z]{2,4} (?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{1,2} \d{4}\s*/g, '$1'],
      ['source twice', /,? by the National Weather Service forecast(?=[.;]|$)/g, ''],
      ['twice', /\b([A-Za-z][\w'\u2019\u00B0%.]*(?:,? [\w'\u2019\u00B0%.]+){0,3}?)((?:,| and|,? then)? )\1(?![\w\u00B0%])/gi, once],
      ['inches', /(\d) in(?= of (?:snow|rain|water|ice|sleet|liquid)\b| (?:in all|more|or (?:more|less))\b)/g, '$1 inches'],
      ['one inch', /(^|[^\d.])1 inches\b/g, '$11 inch'],
      ['an', /\b([Aa]) (?=(?:8|11|18|8\d)(?:[^\d.]|$))/g, '$1n '],
      ['percent', /(\d) %/g, '$1%'],
      ['space before', /[ \t]+([,.;:!?])(?=\s|$)/g, '$1'], ['dots', /([.!?])\.(?!\.)/g, '$1'], ['commas', /,(?:\s*,)+/g, ','], ['spaces', /[ \t]{2,}/g, ' ']
    ];
    function polish(t) {
      var v = String(t == null ? '' : t); if (v.length < 3) return v;
      for (var i = 0; i < RULES.length; i++) v = v.replace(RULES[i][1], RULES[i][2]);
      return v.trim();
    }
    var BAD = [
      ['a value leaked', /\b(?:NaN|undefined|null|Infinity)\b|\[object /],
      ['a product stamp', /\b\d{3,4} (?:AM|PM) [A-Z]{2,4} (?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) [A-Z][a-z]{2} \d/],
      ['the forecast office\u2019s shorthand', /\b(?:Slight )?Chance [A-Z][a-z]|[a-z] then (?:Slight|Chance|Mostly|Partly|Sunny|Cloudy|Clear|Rain|Snow|Showers|Thunderstorms|Fog|Patchy|Areas|Light|Heavy|Isolated|Scattered|Breezy|Windy|Drizzle|Sleet|Freezing|Wintry)\b|[a-z] Likely\b|\bT-?storms?\b|\bTstms?\b|\bwnd\b|\bgst\b/],
      ['possible, of what is falling', /\b(?:possible|likely) now\b/i],
      ['"in" for inches in a sentence', /\d in of (?:snow|rain|water|ice|sleet)\b/],
      ['a for an', /\ba (?:8|11|18|8\d)(?:[^\d.]|$)/i],
      ['a wind of 0 mph', /(?:^|[^\d.])0 mph\b/],
      ['punctuation', /\s[,;:](?=\s|$)|\.\.(?!\.)|,,|\(\s*\)|\s\.(?=\s|$)/]
    ];
    var WET = ['snow', 'rain', 'storms', 'ice', 'sleet', 'a wintry mix', 'freezing rain'];
    /* what is wrong with a line, as a list of names; o.with: the other lines on the screen, for what only shows beside them */
    function check(t, o) {
      var v = String(t == null ? '' : t), out = []; if (!v) return out;
      BAD.forEach(function (b) { if (b[1].test(v)) out.push(b[0]); });
      var tw = /\b([A-Za-z][\w'\u2019\u00B0%.]*(?:,? [\w'\u2019\u00B0%.]+){0,3}?)((?:,| and|,? then)? )\1(?![\w\u00B0%])/i.exec(v); if (tw && twice(tw[1], tw[2], v.slice(tw.index + tw[0].length))) out.push('said twice: ' + tw[1]);
      var all = low(v + ' ' + ((o && o.with) || ''));
      WET.forEach(function (w) { if (new RegExp('\\b' + w + ' (?:is |are )?on the way\\b').test(all) && new RegExp('\\b' + w + ' now\\b').test(all)) out.push('"' + w + ' on the way" beside "' + w + ' now"'); });
      return out;
    }
    var told = {}, toldN = 0;
    function air(t, what) {   // polish, and say once what is still wrong
      var v = polish(t), bad = v ? check(v) : [];
      if (bad.length && !told[v] && toldN < 60) { told[v] = 1; toldN++; try { console.warn('[TV] script: ' + (what || 'a line') + ' has ' + bad.join('; ') + ': \u201C' + v.slice(0, 160) + '\u201D'); } catch (e) { /* no console */ } }
      return v;
    }
    return { wx: wx, pct: pct, chanceOf: chanceOf, polish: polish, check: check, air: air, _rules: RULES, _bad: BAD };
  })();
  /* ════ v3.186.0: the writer ════
     The desk above makes every line correct. It cannot make the opening sound written: "Bitter cold: wind chills near 0° by 7 AM tomorrow"
     is right and reads like a form. Here a language model words the opening again, its headline and the line under it, and nothing it
     writes is trusted. TV sends it only the words the desk has already built (sheetOf), and accept() holds the answer against that sheet:
       every figure with what it measures (23°, 7 AM, 40%, 0.5 inches) must be in the sheet, and every figure of the desk's headline kept;
       no day, time of day, place, kind of weather, hazard, travel or other claim the sheet does not have; nothing said to be falling now
       unless the station reports it; no certainty where the forecast gives a chance; no advice, opinion, "we" or "I"; the desk's own check.
     One fault throws the whole answer away and the desk's words stay on air, so the model can change the wording and nothing else.
     It is never asked under an alert of any kind, or when the opening or the next three periods speak of storms, ice or flooding: there the
     desk's words stand as they are. The opening waits at most a second and a half for an answer; a late one is used the next time round.
     The words are sent to Anthropic by the site's Worker (/api/tvscript, the assistant's key); the source line then says "wording by AI".
     Off with &writer=0, with "AI wording off" in the controls, or for everyone with the TV_WRITER variable in Cloudflare. */
  var WRITER = (function () {
    var KEEP = 'tv_writer_1', TAG = ' \u00B7 wording by AI', got = {}, pend = {}, tried = {}, said = {}, asked = [], kept = null;
    var KINDS = { cold: /\b(cold|colder|coldest|chill\w*|bitter\w*|frigid|arctic)\b/i, warm: /\b(warm|warmer|warmest|warming|warms|warmth|mild|milder|mildest)\b/i, hot: /\b(hot|hotter|hottest|heat|swelter\w*|scorch\w*)\b/i,
      fair: /\b(sun|sunny|sunshine|clear|clears|clearing|clearer|bright|brighter|brightens?)\b/i, cloud: /\b(cloud\w*|overcast|gr[ae]y)\b/i, wind: /\b(wind|winds|windy|windier|breez\w*|gust\w*|blust\w*)\b/i,
      rain: /\b(rain\w*|drizzl\w*|downpour\w*)\b/i, shower: /\bshowers?\b/i, wet: /\b(wet|damp|soggy)\b/i, snow: /\b(snow\w*|flurr\w*)\b/i,
      ice: /\b(ice|icy|sleet|glaze|slick|slippery|freezing rain|freezing drizzle|wintry mix)\b/i, freeze: /\b(freez\w*|frost\w*|froze\w*)\b/i,
      storm: /\b(thunder\w*|storm\w*|lightning)\b/i, fog: /\b(fog|foggy|mist|misty|haze|hazy|smoke|smoky)\b/i, dry: /\b(dry|drier|dries)\b/i, humid: /\b(humid\w*|muggy|sticky)\b/i };
    var DAYS = /\b(today|tonight|tomorrow|yesterday|overnight|morning|afternoon|evening|night|midday|noon|midnight|dawn|daybreak|sunrise|sunup|sunset|sundown|dusk|weekend|week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday|christmas|thanksgiving|easter|halloween|holiday\w*)\b/gi;
    var CLAIMS = /\b(tornado\w*|hail|damaging|severe|flood\w*|blizzard\w*|hurricane\w*|tropical|warning\w*|watch(?:es)?|advisor\w+|alert\w*|emergenc\w+|danger\w*|hazard\w*|life-threatening|record\w*|historic\w*|unprecedented|travel\w*|commut\w+|roads?|driv\w+|power|outage\w*|school\w*|flight\w*|airport\w*|accumulat\w+|whiteout\w*|drift\w*|visibilit\w+)\b/gi;
    var TONE = /[!?]|\b(should|must|need to|needs to|make sure|be sure|don[\u2019']?t forget|remember to|stay (?:home|inside|indoors|safe|tuned|off)|avoid\w*|beware|brace\w*|bundle\w*|grab\w*|umbrellas?|jackets?|coats?|gloves|layers?|sunscreen|enjoy\w*|perfect\w*|beautiful\w*|gorgeous|lovely|nasty|miserable|ugly|dreary|finally|unfortunately|luckily|thankfully|good news|bad news|treat|gift|santa|white christmas)\b/i;
    var HEDGE = /\b(chance|chances|possible|possibly|may|might|could|likely|slight|scattered|isolated|a few|risk|perhaps|potential|spotty|stray)\b/i;
    var OWN = /\b(tornado\w*|warning|watch|advisory|statement|storms?|thunder\w*|lightning|flood\w*|blizzard|hurricane|tropical|ice|icy|freezing rain|freezing drizzle|sleet|wintry mix|severe|hail|squall\w*|dangerous|heat index|excessive)\b/i;
    function unit(u) {
      u = String(u || '').toLowerCase().replace(/\./g, '');
      return u === '\u00B0' || /^degree/.test(u) ? 'deg' : u === '%' || u === 'percent' ? 'pct' : u === 'am' || u === 'pm' ? u : /^inch|^in$/.test(u) ? 'in' : /^mile/.test(u) ? 'mi' :
        /^(feet|ft)$/.test(u) ? 'ft' : /^(hour|hr)/.test(u) ? 'h' : /^minute/.test(u) ? 'min' : /^day/.test(u) ? 'd' : u;
    }
    function figures(t) {   // every figure with what it measures: "23°" is 23|deg, "7 AM" 7|am, "9:15 PM" 9:15|pm, "40%" 40|pct, "0.5 inches" 0.5|in
      var out = [], re = /(-?\d+(?:[.:]\d+)?)(?:\s?(\u00B0|%|a\.?m\.?|p\.?m\.?|inch(?:es)?|in|mph|miles?|feet|ft|degrees?|percent|hours?|hrs?|minutes?|days?)(?![a-z]))?/gi, m,
        s = String(t || '').replace(/\u2212/g, '-').replace(/(\d)\s?[-\u2013]\s?(\d)/g, '$1 to $2');
      while ((m = re.exec(s))) out.push(m[1].replace(/^(\d+):00$/, '$1') + '|' + unit(m[2]));
      return out;
    }
    function show(x) { var p = x.split('|'); return p[0] + ({ deg: '\u00B0', pct: '%', am: ' AM', pm: ' PM', 'in': ' inches', mi: ' miles', ft: ' feet', h: ' hours', min: ' minutes', d: ' days' }[p[1]] || (p[1] ? ' ' + p[1] : '')); }
    function textOf(sh) { return [sh.place, sh.when, sh.desk_headline, sh.desk_line, sh.falling].concat((sh.periods || []).map(function (p) { return p.name + ' ' + p.temp + ' ' + p.sky; })).join(' \n '); }
    /* What is wrong with the writer's two lines, held against the sheet they were written from. An empty list lets them on air. */
    function accept(w, sh) {
      var f = [], h = String(w && w.h || ''), n = String(w && w.note || ''), all = h + ' . ' + n, src = textOf(sh), low = src.toLowerCase(),
        has = function (word) { return low.indexOf(String(word).toLowerCase()) >= 0; }, add = function (x) { if (f.indexOf(x) < 0) f.push(x); };
      if (h.length < 8 || h.length > 64) add('a headline of ' + h.length + ' characters');
      if (n.length > 170) add('a line of ' + n.length + ' characters');
      if (/[\u0000-\u001f<>{}\[\]\\|*_#`~^=]|[\u2190-\u2BFF\u2E80-\uFFFF]/.test(all)) add('marks or pictures that are not words');
      var srcF = figures(src), have = {}, mine = figures(all), wx = all.replace(/\bwind(?:s|ing)? (?:down|up)\b/gi, ' '); srcF.forEach(function (x) { have[x] = 1; });
      if (/\bzero\b/i.test(all) && !/\b(below|sub-?)\s?zero\b/i.test(all)) mine.push('0|deg');   // "near zero" is the desk's 0\u00B0
      mine.forEach(function (x) { if (!have[x]) add('a figure the forecast does not have: ' + show(x)); });
      figures(sh.desk_headline).forEach(function (x) { if (mine.indexOf(x) < 0) add('the headline\u2019s ' + show(x) + ' left out'); });
      (all.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozen|couple|half|quarter|double|twice|teens|twenties|thirties|forties|fifties|sixties|seventies|eighties|nineties|single digits?|hundred)\b/gi) || [])
        .forEach(function (x) { if (!has(x)) add('a number as a word: ' + x.toLowerCase()); });
      if (/\b(below zero|sub-?zero)\b/i.test(all) && !has('below zero') && !srcF.some(function (x) { return /^-\d/.test(x) && /\|deg$/.test(x); })) add('"below zero" with nothing below zero in the forecast');
      (all.match(DAYS) || []).forEach(function (x) { if (!has(x)) add('a day or time the forecast does not name: ' + x.toLowerCase()); });
      /* v3.186.2: "Christmas Day warms to 54°" after a high of 45° is the forecast's own figures said aloud, not new weather. On the first
         afternoon with a real model, four of its five answers that were held back were held for "warms" or "warmer". A word of warming is
         let through when a later high or low in the sheet is above an earlier one, and a word of cooling when one is below. */
      var run = { High: [], Low: [] }; (sh.periods || []).forEach(function (p) { var t = /^(High|Low) (-?\d+)/.exec(p.temp || ''); if (t) run[t[1]].push(+t[2]); });
      var moves = function (up) { return ['High', 'Low'].some(function (k) { return run[k].some(function (v, i) { return run[k].slice(i + 1).some(function (u) { return up ? u > v : u < v; }); }); }); };
      if (moves(true)) wx = wx.replace(/\b(warmer|warms|warming|warm up|warms up|milder)\b/gi, ' ');
      if (moves(false)) wx = wx.replace(/\b(colder|chillier)\b/gi, ' ');
      Object.keys(KINDS).forEach(function (k) { var mm = KINDS[k].exec(wx); if (mm && !KINDS[k].test(src)) add('weather the forecast does not have: ' + mm[0].toLowerCase()); });
      (all.match(CLAIMS) || []).forEach(function (x) { var st = x.toLowerCase().replace(/(ing|ed|es|s)$/, ''); if (!has(st.length >= 4 ? st : x)) add('a claim the forecast does not make: ' + x.toLowerCase()); });
      var tn = TONE.exec(all); if (tn && (/[!?]/.test(tn[0]) || !has(tn[0]))) add('advice or opinion: ' + tn[0].toLowerCase());
      if (/\b(we|we[\u2019']ll|we[\u2019']re|our|ours|us|i|i[\u2019']m|i[\u2019']ll|my|you|your|you[\u2019']ll)\b/i.test(all)) add('a person speaking (we, I, you)');
      if (!sh.falling) { var nowish = /\b(snowing|raining|drizzling|sleeting|pouring|storming)\b|\b(?:snow|rain|drizzle|sleet|flurries|showers|it)\s+(?:is|are|keeps?|continues?)\s+(?:falling|coming down)\b/i.exec(all);
        if (nowish) add('says it is falling now, and the station reports nothing falling: ' + nowish[0].toLowerCase()); }
      (all.match(/\b(now|currently|right now|at the moment|outside|at this hour|as of)\b/gi) || []).forEach(function (x) { if (!has(x)) add('a word about this minute that the desk did not use: ' + x.toLowerCase()); });
      var strings = [sh.desk_headline, sh.desk_line].concat((sh.periods || []).map(function (p) { return p.sky; })).filter(Boolean), parts = [h].concat(n.split(/[.;]\s+/)).filter(Boolean);
      ['rain', 'shower', 'snow', 'ice', 'storm'].forEach(function (k) {
        var re = KINDS[k], where = strings.filter(function (s) { return re.test(s); }); if (!where.length) return;   // not in the forecast at all: said above
        var sure = (sh.falling && re.test(sh.falling)) || where.some(function (s) { var pc = /(\d+)%/.exec(s); return pc ? +pc[1] >= 55 : !HEDGE.test(s); });
        if (!sure) parts.forEach(function (s) { if (re.test(s) && !HEDGE.test(s) && !/\d+%/.test(s)) add('says ' + k + ' for certain where the forecast gives a chance: "' + s + '"'); });
      });
      /* v3.186.3, from the model's first afternoon on air. (1) At Oconomowoc it wrote "Then mostly cloudy, with a high near 33° Christmas
         Day": every word and figure is in the forecast, but the cloud is tonight's and Christmas Day is mostly sunny. A sentence that names
         one period, and only one, may give it no sky and no temperature but its own or the desk's. (2) It left out the desk's snow total
         at Oconomowoc, the normal high at Denver and the freeze advice at Dallas: the figures of the desk's line stay, like the headline's,
         and a line of advice stays word for word. */
      var names = (sh.periods || []).map(function (p) { return String(p.name || '').toLowerCase(); }), deskT = sh.desk_headline + ' ' + sh.desk_line;
      parts.forEach(function (s) {
        var ls = s.toLowerCase(), hit = [];
        names.forEach(function (nm, i) { if (nm && new RegExp('\\b' + nm.replace(/[^a-z0-9 ]/g, '') + '\\b').test(ls)) hit.push(i); });
        hit = hit.filter(function (i) { return !hit.some(function (j) { return j !== i && names[j].length > names[i].length && names[j].indexOf(names[i]) >= 0; }); });   // "friday night" is not also "friday"
        if (hit.length !== 1) return;
        var p = sh.periods[hit[0]], own = p.sky + ' ' + deskT, ownF = figures(p.temp + ' ' + p.sky + ' ' + deskT), body = s.replace(/\bwind(?:s|ing)? (?:down|up)\b/gi, ' ');
        ['fair', 'cloud', 'rain', 'shower', 'snow', 'ice', 'storm', 'fog'].forEach(function (k) { var mm = KINDS[k].exec(body); if (mm && !KINDS[k].test(own)) add('gives ' + p.name + ' another period\u2019s sky: ' + mm[0].toLowerCase()); });
        figures(s).forEach(function (x) { if (/\|deg$/.test(x) && ownF.indexOf(x) < 0) add('gives ' + p.name + ' another period\u2019s temperature: ' + show(x)); });
      });
      figures(sh.desk_line).forEach(function (x) { if (mine.indexOf(x) < 0) add('the ' + show(x) + ' of the desk\u2019s line left out'); });
      if (/^(Cover|Protect|Bring|Allow|Plan|Take|Carry|Watch|Use|Keep|Check|Drink|Limit|Secure)\b/.test(sh.desk_line || '') && n.indexOf(String(sh.desk_line).replace(/\s*[.]\s*$/, '')) < 0) add('the desk\u2019s advice left out');
      var topic = Object.keys(KINDS).filter(function (k) { return KINDS[k].test(sh.desk_headline); }), hf = figures(h), df = figures(sh.desk_headline);
      if (topic.length && !topic.some(function (k) { return KINDS[k].test(h); }) && !(df.length && df.every(function (x) { return hf.indexOf(x) >= 0; }))) add('a headline about something else (the desk\u2019s is about ' + topic.join(', ') + ')');
      [h, n].forEach(function (t) { var first = true; t.split(/\s+/).forEach(function (wd) {
        var c = wd.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '').replace(/[\u2019']s$/, '');
        if (!first && /^[A-Z][a-z]{2,}/.test(c) && src.indexOf(c) < 0) add('a name the forecast does not have: ' + c);
        first = /[.;:]$/.test(wd); }); });
      DESK.check(h, { with: n }).concat(n ? DESK.check(n) : []).forEach(function (x) { add('the desk\u2019s own check: ' + x); });
      return f;
    }
    function tidy(j) {   // the answer as it would air: through the desk's polish, no full stop after the headline, one after the line
      var h = DESK.polish(String(j && j.headline || '')).replace(/\s*[.]\s*$/, ''), n = DESK.polish(String(j && j.line || ''));
      /* v3.186.2: asked for 150 characters, a real model wrote 183 and 188: a sentence for each of the three periods, which the cards under
         the line already show. Whole sentences are dropped from the end until the line is within 150; what is left is checked as usual. */
      var parts = n.replace(/\s*[.]\s*$/, '').split(/\.\s+(?=[A-Z])/);
      while (parts.length > 1 && parts.join('. ').length + 1 > 150) parts.pop();
      n = parts.join('. ');
      if (n && !/[.]$/.test(n)) n += '.';
      return { h: h, note: n };
    }
    function log(t) { try { console.warn('[TV] writer: ' + t); } catch (e) { /* no console */ } }
    function can() { return typeof tvWriterServer !== 'undefined' && !!tvWriterServer; }
    function on() { return CFG.writer !== false && can() && !CFG.demo; }
    function sheetOf(x) {   // the words the desk has built, and nothing else
      if (!x || !x.h || !x.pts || !x.pts.length || S.alerts.length) return null;                      // under any alert the desk's own words stand
      var ps = x.pts.slice(0, 3).map(function (p) { return { name: String(p.k), temp: (p.hi ? 'High ' : 'Low ') + p.t + '\u00B0', sky: String(p.v || '') }; });
      /* v3.186.1: the desk ends a snow total with "for the whole storm" whatever its size, so on 24 December 2026 six tenths of an inch of
         snow showers kept the writer off at Oconomowoc all day. Those words alone are not a storm; an inch or more in the opening is. */
      var mine = x.h + ' ' + (x.note || ''), sky = skyNow(), fall = /snow|flurr|rain|drizzl|shower|sleet|hail|thunder/.test(sky) ? sky : '';
      /* v3.186.3: and what the station reports: at Atlanta the writer was asked with a thunderstorm at the station (its answers were held back) */
      if (OWN.test(mine.replace(/\bfor the whole storm\b/gi, ' ') + ' ' + ps.map(function (p) { return p.sky; }).join(' ') + ' ' + fall)) return null;   // and for storms, ice and flooding
      if (figures(mine).some(function (f) { return /\|in$/.test(f) && parseFloat(f) >= 1; })) return null;                                  // an inch or more is one
      return { place: city(), when: dayPart().toLowerCase(), desk_headline: x.h, desk_line: x.note || '', falling: fall, periods: ps };
    }
    function hash(s) { var a = 5381, i; for (i = 0; i < s.length; i++) a = ((a << 5) + a + s.charCodeAt(i)) >>> 0; return a.toString(36) + '.' + s.length.toString(36); }
    function keyOf(sh) { return hash(JSON.stringify(sh)); }
    function load() { if (kept) return; kept = []; try { kept = (JSON.parse(lsGet(KEEP, '[]')) || []).filter(function (e) { return e && e.k && e.h && Date.now() - e.at < 3 * 36e5; }); } catch (e) { kept = []; }
      kept.forEach(function (e) { got[e.k] = { h: e.h, note: e.note || '' }; }); }
    function keep(k, w) { load(); kept = kept.filter(function (e) { return e.k !== k; }); kept.push({ k: k, h: w.h, note: w.note, at: Date.now() }); kept = kept.slice(-8); lsSet(KEEP, JSON.stringify(kept)); }
    function room() { var now = Date.now(); asked = asked.filter(function (t) { return now - t < 36e5; }); return asked.length < 8; }   // eight asks an hour from one screen
    function ask(sh, again) {
      var k = keyOf(sh); if (pend[k] && !again) return pend[k];
      tried[k] = (tried[k] || 0) + 1; asked.push(Date.now());
      var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null, t = setTimeout(function () { if (ctrl) ctrl.abort(); }, 14000);
      var p = fetch('/api/tvscript', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(again ? { sheet: sh, again: 1 } : { sheet: sh }), signal: ctrl ? ctrl.signal : undefined })
        .then(function (r) { return r.json().then(function (j) { return r.ok ? j : { fault: 'HTTP ' + r.status + (j && j.error ? ': ' + (j.error.message || j.error) : '') + (j && j.why ? ' (' + j.why + ')' : '') }; }, function () { return { fault: 'HTTP ' + r.status }; }); })
        .then(function (j) {
          clearTimeout(t);
          if (!j || !j.headline) { said[k] = 'no answer' + (j && j.fault ? ': ' + j.fault : ''); if (j && j.fault) log(said[k]); return null; }   // v3.186.1: with the route's reason
          var w = tidy(j), faults = accept(w, sh);
          if (faults.length) { said[k] = 'held back: ' + faults.join('; '); log('held back "' + w.h + '" / "' + w.note + '": ' + faults.join('; '));
            return tried[k] < 2 ? ask(sh, true) : null; }   // one more try, then the desk's words for as long as they stand
          got[k] = w; said[k] = 'aired'; keep(k, w); log('"' + w.h + '" / "' + w.note + '" for the desk\u2019s "' + sh.desk_headline + '"'); return w;
        }).catch(function () { clearTimeout(t); said[k] = 'no answer'; return null; });
      pend[k] = p; p.then(function () { if (pend[k] === p) delete pend[k]; });
      return p;
    }
    /* The writer's wording for exactly these words of the desk's, once it has passed; null means the desk's own. Asks when it has not. */
    function lines(x) {
      if (!on()) return null; var sh = sheetOf(x); if (!sh) return null; load();
      var k = keyOf(sh); if (got[k]) return got[k];
      if (!tried[k] && !pend[k] && room()) ask(sh);
      return null;
    }
    function wait(x, ms) {   // the answer on its way for these words, or null after ms; no promise when nothing is on its way
      var sh = on() ? sheetOf(x) : null, k = sh && keyOf(sh); if (!k || !pend[k]) return null;
      return Promise.race([pend[k], new Promise(function (r) { setTimeout(function () { r(null); }, ms); })]);
    }
    function label() {
      var b = q('#tvEl [data-tv="writer"]'); if (!b) return;
      b.classList.toggle('hidden', !can() || !!CFG.demo); b.textContent = CFG.writer !== false ? 'AI wording off' : 'AI wording on'; b.setAttribute('aria-pressed', String(CFG.writer !== false));
      b.title = CFG.writer !== false ? 'The opening is worded by AI from the forecast, every figure checked. Tap for the plain wording' : 'Have AI word the opening from the forecast';
    }
    function toggle() { CFG.writer = CFG.writer === false; lsSet('tv_writer', CFG.writer ? '1' : '0'); label(); }
    return { TAG: TAG, accept: accept, figures: figures, tidy: tidy, sheet: sheetOf, lines: lines, wait: wait, on: on, label: label, toggle: toggle,
      _state: function () { return { got: got, said: said, tried: tried, asked: asked.length, pending: Object.keys(pend).length }; } };
  })();

  /* ════ the frame ════ */
  var LOGO = '<svg viewBox="0 0 72 50" aria-hidden="true"><circle cx="40" cy="22" r="18" fill="#ffcf5f"/>' +
    '<path d="M21 24h47l-6 6H14zm-8 10h45l-6 6H6zM3 44h36l-5 5H0z" fill="#7de8ff"/></svg>';
  function stormOverride() {
    return TORN.lock() || S.alerts.some(stormWarn) || (!!S.loadedAt && mood() === 'storm');
  }
  /* v3.178.0: what takes the channel that is on. My Weather turns to storm coverage as before, for any storm warning or a storm day here.
     National is someone's choice to look away from home, so it gives way only to what cannot wait there: a tornado warning's own coverage,
     or a warning under way for a tornado, severe thunderstorm, flash flood, snow squall or the like. A winter storm warning that runs a
     day still shows in its turn, and the channel can be changed under it. */
  function homeUrgent() { return TORN.lock() || S.alerts.some(urgent); }
  function homeTakes() { return away() ? homeUrgent() : stormOverride(); }
  function markMode() {
    var root = $('tvEl'); if (!root) return; if (S.few != null) modesRow(S.few);   // v3.223.0: Storm's button comes and goes with the storm
    var override = homeTakes(), active = override ? 'storm' : CFG.mode, held = homeUrgent();
    root.dataset.program = active; root.dataset.coverage = active==='storm' ? coverage(mood()) : ''; syncWatch();
    root.querySelectorAll('[data-program-choice]').forEach(function (b) {
      b.setAttribute('aria-pressed', String((active === 'pro' ? 'local' : active) === b.dataset.programChoice));   // v3.177.0: Pro is My Weather with more detail
      b.disabled = held;   // v3.178.0: the channels can be changed under a long warning; not under one that cannot wait
      b.title = held ? 'Automatic storm coverage' : 'Switch to ' + b.textContent;
    });
    var dt = root.querySelector('[data-tv="detail"]');
    if (dt) { var mdl = CFG.mode === 'models', more = mdl ? MDL.deep() : CFG.mode === 'pro'; dt.textContent = more ? 'Less detail' : 'More detail'; dt.setAttribute('aria-pressed', String(more)); dt.disabled = override || CFG.mode === 'storm' || (away() && !mdl);   // v3.226.0: the Models channel has a switch of its own
      dt.title = dt.disabled ? 'This channel sets its own screens' : mdl ? (more ? 'Back to the simpler screens' : 'Every model in full: the tables, every line, four maps at once') : CFG.mode === 'pro' ? 'Leave out the forecaster’s screens' : 'Add the forecaster’s screens: models, confidence, velocity'; }
    WRITER.label(); var pb = q('#tvEl [data-tv="page"]'); if (pb) pb.classList.toggle('hidden', CFG.mode === 'cams');   /* v3.189.0: the cameras have nothing to lay out on a page */   // v3.186.0
  }
  function tune(mode) {
    if (MODES.indexOf(mode) < 0 || homeUrgent()) return;
    CFG.mode = mode; CFG.seg = ''; lsSet('tv_program', mode);
    if (mode === 'local' || mode === 'pro') { detail = mode === 'pro'; lsSet('tv_detail', detail ? '1' : '0'); }
    CHASE.rest(true); if (mode === 'models') MDL.load(); else if (away()) { NAT.load(true); CHASE.load(true); if (mode === 'watch' || mode === 'national') WATCHD.load(true); }   // v3.206.0: the storms of the other channels are not on this one
    P.set('mode', mode); P.delete('seg');
    if (typeof _lastLoc !== 'undefined' && _lastLoc) P.set('loc', _lastLoc);
    address(); modesRow(!!S.few); markMode(); S.cycle = 0; S.prev = null; S.warm = null;
    if (TORN.tuned()) return;   // v3.173.0: a tornado warning within reach of the channel chosen
    if (S.cur) { S.tuned = 1; go(); }
  }
  function address() {
    var args = P.toString().replace(/^tv=/, 'tv');
    try { history.replaceState(null, '', location.pathname + location.search + '#' + args); } catch (e) { /* private browsing */ }
  }
  function build() {
    var el = document.createElement('div'); el.id = 'tvEl'; el.className = (CFG.look === 'classic' ? 'tv' : 'tv mq') + (TAKE.on ? ' take' : ''); /* v3.187.0: the Marquee look (tv.css); &look=classic is the look before it */ el.setAttribute('role', 'application'); el.setAttribute('aria-label', 'Terminal TV');
    el.innerHTML = '<div class="tv-c">' +
      '<div class="tv-bg" aria-hidden="true"></div>' +
      '<header class="tv-top"><div class="tv-slab">' +
          '<div class="tv-network">' + LOGO + '<span>TERMINAL <b>TV</b></span></div><i class="tv-slab-bar" aria-hidden="true"></i><div class="tv-title"><h1 class="tv-h">Tuning in</h1>' +
          '<p class="tv-lead"></p><p class="tv-sub"></p></div><div class="tv-acts" aria-hidden="true"></div><p class="tv-why"></p><div class="wx-monitor" hidden></div></div>' +
        '<div class="tv-bug"><div class="tv-bug-now"><span class="tv-bug-ic" aria-hidden="true"></span><span class="tv-bug-t"></span></div>' +
          '<div class="tv-when"><span class="tv-clock"></span><span class="tv-place"></span><span class="tv-brand"></span></div></div>' +
        '<div class="tv-modes" role="group" aria-label="Channel">' + channels().map(function (c) {
          return '<button type="button" data-tv="channel" data-program-choice="' + c[0] + '">' + c[1] + '</button>';
        }).join('') + '</div></header>' +
      '<main class="tv-main"><div class="tv-stage"><div class="tv-msg">Loading ' + esc(CFG.loc || 'the weather') + '…</div></div><aside class="tv-rail" aria-live="off"></aside></main>' +
      '<div class="tv-next" aria-hidden="true"><span>Coming up</span><b></b></div>' +
      '<div class="tv-demo">Demo: a made-up storm, not a forecast</div>' +
      '<div class="tv-wipe" aria-hidden="true"><i></i><i></i></div>' +
      '<div class="tv-ident" aria-hidden="true" hidden><i></i><i></i><i></i><div class="tv-ident-mark"><span>Terminal</span><b><span>TV</span></b></div><div class="tv-ident-tab"><span></span></div></div>' +
      '<div class="tv-crawl hidden" role="status"><span class="tv-crawl-k"></span><div class="tv-crawl-run"><div class="tv-crawl-track"></div></div></div>' +
      '<footer class="tv-tick"><div class="tv-adv" role="status" hidden><b></b><span></span></div><span class="tv-tick-k">Around the region</span><div class="tv-nextline" hidden><b>Next</b><p></p></div><div class="tv-tick-run"><div class="tv-tick-track"></div></div></footer>' +
      '<div class="tv-ctl" role="group" aria-label="Playback controls"><button type="button" data-tv="prev">Previous</button><button type="button" data-tv="pause">Pause</button>' +
        '<button type="button" data-tv="next">Next</button><button type="button" data-tv="music">Music off</button><button type="button" class="hidden" data-tv="voice">Narrator off</button><button type="button" data-tv="places">My places</button><button type="button" data-tv="detail">More detail</button><button type="button" class="hidden" data-tv="writer">AI wording off</button><button type="button" data-tv="page">Read as a page</button><button type="button" data-tv="leave">Leave TV</button></div><div class="tv-says" role="status"></div>' +
      '<button type="button" class="tv-tap hidden" data-tv="music-start">Tap for sound</button>' +
      '<div class="tv-park" aria-hidden="true"></div></div>';
    document.body.appendChild(el); markMode();
    el.classList.add('tv-fresh'); setTimeout(function () { el.classList.remove('tv-fresh'); }, 20000);   // v3.235.0: the channels, the chapters and the date show for the first 20 seconds, then whenever the screen is touched (tv.css)
    el.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-tv]') : null;
      if (!b && !e.isTrusted && e.target.closest && e.target.closest('button')) return;   // v3.204.0: TV's own press of a radar's Play (startMapLoop) is not somebody's tap. It put the controls over the radar every time round, and ended the overnight screen two seconds after it came up
      if (b && e.isTrusted && b.getAttribute('data-tv') === 'channel' && !el.matches('.ctl-up, .tv-fresh, .upright, .tornado, .classic-head') && getComputedStyle(q('.tv-modes', el)).opacity === '0') b = null;   // v3.235.0: the channel buttons were off the glass: the tap brings them back, it does not choose one
      showCtl(); if (!b && wake()) return;   // v3.183.0: a tap brings the full show back from the overnight screen
      if (!b) return; var a = b.getAttribute('data-tv');
      if (a === 'channel') { var ch = b.dataset.programChoice; if (b.dataset.rove && b.getAttribute('aria-pressed') === 'true') { var rv = DESKS.indexOf(ch) >= 0 ? DESKS : rove(); ch = rv[(rv.indexOf(ch) + 1) % rv.length]; } tune(ch === 'local' && detail ? 'pro' : ch); } else if (a === 'detail') { if (CFG.mode === 'models') { MDL.deep(!MDL.deep()); MDL.load(); address(); markMode(); S.cycle = 0; S.prev = null; S.warm = null; if (S.cur) go(); } else tune(CFG.mode === 'pro' ? 'local' : 'pro'); } else if (a === 'next') go(1); else if (a === 'prev') go(-1); else if (a === 'pause') pause(!S.paused); else if (a === 'leave') leave(); else if (a === 'music') MUSIC.toggle(); else if (a === 'voice') VOICE.toggle(); else if (a === 'writer') WRITER.toggle();
      else if (a === 'page') PAGE.open(); else if (a === 'places') PLACES.open(); else if (a === 'visit') { P.set('loc', b.dataset.place); P.delete('seg'); address(); location.reload(); } else if (a === 'music-start') MUSIC.unlock();
    });
    el.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse') showCtl(); });
    el.addEventListener('focusin', function (e) { if (e.target.closest('.tv-ctl')) showCtl(); });
    document.addEventListener('keydown', function (e) {
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || (e.key === ' ' && e.target.tagName === 'BUTTON')) return;
      if (wake()) return;
      if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1); else if (e.key === ' ') { e.preventDefault(); pause(!S.paused); } else if (e.key === 'Escape') leave(); else if (e.key === 'm' || e.key === 'M') MUSIC.toggle(); else if (e.key === 'ArrowUp') MUSIC.vol(0.1); else if (e.key === 'ArrowDown') MUSIC.vol(-0.1);
    });
    window.addEventListener('resize', fit); window.addEventListener('orientationchange', fit); fit(); watchFit(); watchStrips();
    /* v3.203.0: the picture is measured again once the stylesheet is there. tv.js could arrive before tv.css, and the box it measured was then as high
       as its unstyled words: a picture 495 px high at the top of a phone, or one whose ticker hung off an iPad, until the screen was turned. */
    (function styled(n) { if (getComputedStyle(el).position === 'fixed') { if (n) fit(); return; } if (n < 1200) setTimeout(function () { styled(n + 1); }, 50); })(0);
    return el;
  }
  /* v3.233.1: an iPad that is turned tells the page its new width a moment before its new height, and says nothing when the height follows. The picture was made for
     1376 x 1312 on a glass 1000 high, and the foot of every screen, the ticker and a flood warning's words among it, lay below the glass until something else changed
     (Mike's picture, 30 December 2026). So the glass is measured again as it changes, and once a second whatever the device says. */
  var FITD = { at: '', drawn: '', t: null };
  function glass() { var b = $('tvEl'); return b ? [b.clientWidth, b.clientHeight, window.innerWidth, window.innerHeight].join('x') : ''; }
  function watchFit() {
    var look = function () { if (S.on !== false && $('tvEl') && glass() !== FITD.at) fit(); };
    if (typeof ResizeObserver === 'function') try { new ResizeObserver(look).observe($('tvEl')); } catch (e) { /* the clock below still looks */ }
    if (window.visualViewport && window.visualViewport.addEventListener) window.visualViewport.addEventListener('resize', look);
    setInterval(function () { look(); if (S.on && !document.hidden) squeeze(); }, 1000);
  }
  /* v3.233.1: a name on one line that is longer than its room is set in smaller letters, to two thirds at the least, where it had been cut with dots */
  function squeeze() {
    var hd = ['.tv-h', '.tv-lead', '.tv-sub'].map(function (x) { return q('#tvEl ' + x); }).filter(Boolean), key = hd.map(function (e) { return e.textContent + e.clientWidth; }).join('|');   // the header's lines again, when a line or the room beside the small radar has changed
    if (FITD.head !== key && hd.some(function (e) { return e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 3; })) { FITD.head = key; fitHead(); }
    var m = q('#tvEl .tv-main'), L = m ? m.querySelectorAll('b, i, small, span, p, em, h2, h3, li, div') : [], over = []; for (var i = 0; i < L.length; i++) { var e = L[i]; if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 20 && !e._sq) over.push(e); }
    over.forEach(function (e) { var c = getComputedStyle(e); if (c.textOverflow !== 'ellipsis' || c.overflowX === 'visible') return; e._sq = 1; var f = parseFloat(c.fontSize), k = Math.max(0.66, e.clientWidth / e.scrollWidth * 0.98); e.style.fontSize = (f * k).toFixed(1) + 'px'; });
  }
  function refit(h, w) {   // a screen drawn for another shape is drawn again, once the glass has settled; not a camera, which would start over
    var now = w + 'x' + h; if (!FITD.drawn) { FITD.drawn = now; return; } if (now === FITD.drawn) return; clearTimeout(FITD.t);
    FITD.t = setTimeout(function () { var a = FITD.drawn.split('x'), far = +a[0] !== w || Math.abs(+a[1] - h) > 24; FITD.drawn = now; if (far && S.cur && !S.paused && !document.hidden && !$('tvEl').classList.contains('camfull') && !$('tvEl').classList.contains('tornado')) go(0); }, 600);
  }
  function fit() {
    var c = q('#tvEl .tv-c'); if (!c) return; FITD.at = glass();
    /* v3.172.1: the picture fills what is left under the device's status bar. Opened from the Home Screen, an iPad gives the page the whole
       screen but reports a height without the bar, and the picture was centred on the whole: its top, with the controls, ran 16 points under the clock. */
    var box = $('tvEl'), bar = parseFloat(getComputedStyle(box).paddingTop) || (navigator.standalone ? Math.max(0, box.clientHeight - window.innerHeight) : 0), wide = box.clientWidth || window.innerWidth, high = (box.clientHeight || window.innerHeight) - bar;
    var ratio = high / wide, tall = ratio > 1.08;
    var width = tall ? 1440 : W, h = Math.max(H, Math.min(2400, Math.round(width * ratio)));
    var k = Math.min(wide / width, high / h);
    var changed = $('tvEl').classList.contains('upright') !== tall;
    $('tvEl').classList.toggle('upright', tall);
    c.style.width = width + 'px'; c.style.height = h + 'px'; c.style.top = bar + high / 2 + 'px';
    c.style.transform = 'translate(-50%, -50%) scale(' + k.toFixed(5) + ')';
    if (changed && S.cur && S.dur && stage().querySelector('.wx-chart')) S.cur.show(stage(),rail()); refit(h, width);
    modesRow((tall ? 474 : 560) * k / channels().length < 41);
    fitHead(); fitStory(); fitCtl();
  }
  /* v3.182.0: every channel where each button can be a finger's width. On a phone there is room for three: My Weather, National, and a third that is
     Cameras, Models, or Storm while there is one, whichever is on; tapped while it is on, it steps to the next of them. v3.223.0: National steps through
     its desks the same way, at every size. */
  function rove() { return (stormOn() ? ['storm'] : []).concat(['cams', 'models']); }
  function modesRow(few) {
    var el = q('#tvEl .tv-modes'); if (!el) return; S.few = !!few;
    var cur = CFG.mode === 'pro' ? 'local' : CFG.mode, rv = rove(), third = rv.indexOf(cur) >= 0 ? cur : rv[0], desk = DESKS.indexOf(cur) >= 0 ? cur : 'national', on = desk === cur, name = function (id) { return CHANNELS.filter(function (c) { return c[0] === id; })[0][1]; };
    var list = (few ? [CHANNELS[0], CHANNELS[1], [third, name(third) + ' \u203A', 1]] : channels()).map(function (c) { return c[0] === 'national' ? [desk, name(desk) + (on ? ' \u203A' : ''), 1] : c; });
    var h = list.map(function (c) { return '<button type="button" data-tv="channel" data-program-choice="' + c[0] + '"' + (c[2] ? ' data-rove="1"' : '') + '>' + c[1] + '</button>'; }).join('');
    if (el._h !== h) { el._h = h; el.innerHTML = h; el.classList.toggle('few', !!few); el.style.setProperty('--n', list.length); markMode(); }
  }
  function showCtl() { var c = q('#tvEl .tv-ctl'); if (!c) return; VOICE.status(); fitCtl(); c.classList.add('on'); $('tvEl').classList.add('ctl-up'); clearTimeout(S.ctlT); S.ctlT = setTimeout(function () { c.classList.remove('on'); $('tvEl').classList.remove('ctl-up'); }, 5000); }
  /* v3.190.0: controls a finger can press. Ten buttons in four rows had come to 17 px high on an iPad and 8 on a phone held upright.
     The controls now take the place of the title for as long as they are up (the clock and the channel buttons beside them stay in view and
     in reach, and nothing below the header is covered): two rows of five. Where that would leave a button under 40 px high or its words
     under 14 px (a phone either way up, an iPad held upright), they are a sheet under the header instead, with buttons 46 px high:
     five to a row, three on a narrow phone. The sizes are worked out here from the frame's scale and given to tv.css as --ctl-per,
     --ctl-row and --ctl-f. */
  function fitCtl() {
    var root = $('tvEl'), c = q('#tvEl .tv-ctl'), box = q('#tvEl .tv-c'), slab = q('#tvEl .tv-slab'), top = q('#tvEl .tv-top'); if (!root || !c || !box || !top) return;
    var k = box.getBoundingClientRect().width / (box.offsetWidth || W) || 1, n = c.querySelectorAll('button:not(.hidden)').length || 1, gap = 8, pad = 8;
    var plan = function (w, h, per) { var rows = Math.ceil(n / per), bw = (w - 2 * pad - (per - 1) * gap) / per, row = h == null ? Math.max(60, 46 / k) : (h - 2 * pad - (rows - 1) * gap) / rows; return { per: per, row: row, w: w, f: Math.max(20, Math.min(17 / k, bw / 8.2, row * 0.42)) }; };
    var b1 = q('#tvEl .tv-modes button'), room = slab ? Math.min(slab.offsetWidth, b1 && root.classList.contains('upright') ? Math.floor((b1.getBoundingClientRect().left - slab.getBoundingClientRect().left) / k) - 4 : 9999) : 0;   // v3.227.0: upright, a row of five channel buttons reaches into the title's column
    var head = slab && room > 400 && !root.classList.contains('tornado') ? plan(room, slab.offsetHeight - 8, 5) : null, sheet = !head || head.row * k < 40 || head.f * k < 14, m, left, y;
    if (sheet) { var wide = box.offsetWidth - 2 * (root.classList.contains('upright') ? 27 : 44), says = q('#tvEl .tv-says'), sh = says && says.textContent ? says.offsetHeight + 8 : 0;
      m = plan(wide, null, wide * k < 520 ? 3 : 5); left = (box.offsetWidth - wide) / 2; y = top.offsetHeight + 8 + sh; }
    else { m = head; left = slab.offsetLeft; y = 4; }
    root.classList.toggle('ctl-sheet', sheet);
    c.style.left = left + 'px'; c.style.top = y + 'px'; c.style.width = m.w + 'px';
    c.style.setProperty('--ctl-per', m.per); c.style.setProperty('--ctl-row', m.row.toFixed(1) + 'px'); c.style.setProperty('--ctl-f', m.f.toFixed(1) + 'px');
  }
  function leave() {   // v3.148.0: back to the app. Changing only the address's #part does not load a page, and the app ignores it while TV is on, so the new address is loaded afresh
    var u = location.pathname + (place() ? '#loc=' + encodeURIComponent((typeof _lastLoc !== 'undefined' && _lastLoc) || place()) : '');
    try { history.pushState(null, '', u); } catch (e) { location.href = u; return; }   // pushed, so Back returns to TV
    location.reload();
  }
  function head(title, sub) { q('#tvEl .tv-h').textContent = DESK.air(title, 'a title'); q('#tvEl .tv-sub').textContent = DESK.air(sub || '', 'a source line'); }   // v3.185.0: by way of the script desk
  function lead(t) { var e = q('#tvEl .tv-lead'); if (e) e.textContent = t ? DESK.air(String(t).replace(/\s+/g, ' ').trim(), 'a lead') : ''; }
  function fitHead() {
    ['.tv-h', '.tv-lead', '.tv-sub'].forEach(function (sel) {
      var el = q('#tvEl ' + sel); if (!el || !el.textContent) return;
      el.style.fontSize = '';
      if (el.clientWidth && el.scrollWidth > el.clientWidth) {
        var size = parseFloat(getComputedStyle(el).fontSize);
        el.style.fontSize = Math.max(sel === '.tv-h' ? 38 : sel === '.tv-sub' && $('tvEl').classList.contains('upright') ? 15 : 19, Math.floor(size * el.clientWidth / el.scrollWidth) - 1) + 'px';
      }
      if (sel === '.tv-lead') for (var z = parseFloat(getComputedStyle(el).fontSize); z > 19 && el.clientHeight && el.scrollHeight > el.clientHeight + 3;) el.style.fontSize = --z + 'px';   // two lines on an upright screen
    });
  }
  /* v3.219.0: whose picture is on. A camera inside a storm fills the screen and hides the title, so the place in the header was all there was to read:
     on 28 December 2026 The Wildwoods, New Jersey, aired on the Cameras channel under "Hampton Beach, NH". While such a camera is on, the header says
     where it is. It says so for as long as its picture is on the stage, the wait for the next screen included. */
  function placeLine() { var p = q('#tvEl .tv-place'), t = S.where || (place() ? String(place()).replace(/,\s*US$/, '') : ''); if (p && p.textContent !== t) p.textContent = t; }
  function setWhere(t) { S.where = t || ''; placeLine(); bug(); }   // v3.219.1: home's temperature goes while another place's name is up (43\u00B0 beside St. Michaels, MD, was Hampton Beach's); the camera's own is in its caption
  /* v3.219.0: a channel chosen by the viewer. The lit button changes at once, and the screen before it stayed on until the new channel's first screen was
     ready, up to 20 seconds: one channel's camera under another's name. Now the new channel's name has the screen for that time. Between the screens
     of one channel the picture still stays on (v3.158.0: no blank air). */
  function tuning() {
    if (S.tuned !== 1) return; S.tuned = 2; var tv = q('#tvEl'), st = stage(), r = rail(), n = CHANNELS.filter(function (c) { return c[0] === (CFG.mode === 'pro' ? 'local' : CFG.mode); })[0];
    CAMTV.stop(); tv.classList.remove('camfull'); setWhere(''); park(null); r.innerHTML = ''; r.classList.remove('compact', 'out'); st.classList.remove('out'); layout('full'); hideNext();
    head(n ? n[1] : '', ''); lead(''); var w = q('.tv-why', tv), a = q('.tv-acts', tv); if (w) w.textContent = ''; if (a) a.textContent = '';
    st.innerHTML = '<div class="tv-tune"><b>' + esc(n ? n[1] : '') + '</b><span>Getting the first screen ready</span></div>'; fitHead();
  }
  function tickClock() {
    var c = q('#tvEl .tv-clock'), p = q('#tvEl .tv-place'); if (!c) return;
    c.textContent = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz() });
    var nc = q('#tvEl .tv-night-clock'); if (nc && nc.textContent !== c.textContent) nc.textContent = c.textContent;
    placeLine();
    q('#tvEl .tv-brand').textContent = new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: tz() });
    bug();
    if (S.radarStandby) S.radarStandby();
    var bar = q('#tvEl .tv-act.on u'); if (bar && S.dur && S.actPos && !S.paused) bar.style.width = Math.min(100, (S.actPos.i + Math.min(1, (Date.now() - S.at) / S.dur)) / S.actPos.n * 100).toFixed(2) + '%';
  }

  /* ════ the stage ════ */
  function stage() { return q('#tvEl .tv-stage'); }
  function rail() { return q('#tvEl .tv-rail'); }
  function layout(kind) { q('#tvEl .tv-main').setAttribute('data-l', kind); }
  /* v3.224.0: the room a map has, as the height of a frame 1,000 wide: the picture between the header and the ticker, less the rail beside the map
     (tv.css: 365 beside radar and satellite, 490 beside the weather maps). An alert's crawl is not taken off, so a map keeps its shape, and what was
     fetched for it, when one comes or goes. 0 on an upright screen, where the map keeps the page's own shape. */
  function anA(n) { return /^(8|11$|18$)/.test(String(n)) ? 'An ' : 'A '; }   // An 11° spread, an 84 mph gust
  function mapRoom(kind) {
    var root = $('tvEl'), c = q('#tvEl .tv-c'), m = q('#tvEl .tv-main'); if (!S.on || !root || !c || !m || root.classList.contains('upright') || !c.offsetHeight) return 0;
    var h = (c.offsetHeight - 210 - 96) / (1920 - (kind === 'reg' ? 490 : 365)) * 1000; return Math.max(470, Math.min(860, Math.round(h / 2) * 2));
  }
  function park(next) {   // the borrowed cards go back to the TV's own drawer when another segment takes the stage
    CHASE.leave();   // v3.220.0
    var pk = q('#tvEl .tv-park'); ['hrMap-radar', 'hrMap-satellite', 'regMapCard', 'olMap-spc', 'olMap-wpc', 'olMap-cpc'].forEach(function (id) { var e = $(id); if (e && e.parentNode !== pk && e.closest('#tvEl')) pk.appendChild(e); });
    if (typeof HRMAP !== 'undefined' && !(next && next.id === 'satellite' && S.warm && S.warm.id === 'satellite')) HRMAP.leave('satellite');   // v3.152.0
    if (S.warm && (!next || S.warm.id !== next.id)) S.warm = null;
    var keep = next && RADAR_SEGS[next.id] && S.warm && S.warm.id === next.id;   // v3.150.0: a radar loaded ahead for the next segment is left as it is
    if (typeof HRMAP !== 'undefined' && !keep) { HRMAP.leave('radar'); if (HRMAP.xsSet) HRMAP.xsSet('radar', null); }   // the loop stops while it is not on screen; a cross-section goes with its segment
    var sg = stage(); if (sg) sg.classList.remove('tv-xs');
    rail().classList.remove('tv-map-rail');
    pk.querySelectorAll('.tv-caption-moved').forEach(function (el) { el.classList.remove('tv-caption-moved'); });
    if (typeof REGMAP !== 'undefined' && REGMAP.tvWin) { REGMAP.tvFrPlay(false); if (!(next && REG_SEGS[next.id])) { REGMAP.tvWin(null); REGMAP.tvFr(null); } }   // v3.153.0
  }
  function fact(k, v, note) { return '<div class="tv-fact"><span class="tv-k">' + esc(k) + '</span><span class="tv-v">' + v + '</span>' + (note ? '<span class="tv-n">' + esc(note) + '</span>' : '') + '</div>'; }
  function stamp(t) { return '<p class="tv-stamp">' + esc(t) + '</p>'; }

  /* the next-6-hours line and the next rain or snow, as the Now page words them */
  function next6() { try { return typeof NOWX !== 'undefined' && NOWX.next6 ? strip(NOWX.next6()).replace(/^Next 6 hours:\s*/, '') : ''; } catch (e) { return ''; } }
  function nextPrecip() { try { return typeof NOWX !== 'undefined' && NOWX.nextPrecip ? NOWX.nextPrecip() : ''; } catch (e) { return ''; } }
  function wetSoon(h) {   // rain or snow at 30% or more within h hours, from the NWS hourly forecast
    var hp = typeof _hourlyPeriods !== 'undefined' && _hourlyPeriods ? _hourlyPeriods : null, now = Date.now(); if (!hp) return false;
    return hp.some(function (p) { var t = Date.parse(p.startTime); return t + 36e5 > now && t < now + h * 36e5 && pop(p) >= 30; });
  }
  function wetBefore(t) {   // v3.156.0: rain or snow at 30% or more in any hour from now until t, from the NWS hourly forecast
    var hp = typeof _hourlyPeriods !== 'undefined' && _hourlyPeriods ? _hourlyPeriods : null, now = Date.now(); if (!hp) return true;
    return hp.some(function (p) { var s0 = Date.parse(p.startTime); return s0 + 36e5 > now && s0 < t - 36e5 && pop(p) >= 30; });
  }
  function inForecast(re, n, minPop) { return periodsAll().slice(0, n).some(function (p) { return re.test(p.shortForecast + ' ' + p.detailedForecast) && pop(p) >= (minPop || 0); }); }

  /* ════ v3.149.0: the weather sets the rundown ════
     Three moods. Storm: a tornado or severe thunderstorm warning or watch here, or a Slight risk or more from the Storm
     Prediction Center today with thunder in the forecast; the radar turns to Radar Pro (the radar's own data, minutes old),
     with its velocity and a cross-section through the strongest storm near the place, and the quiet segments step aside.
     Winter: a winter or cold alert, snow, sleet or freezing rain in the next two days, or wind chill at zero or below
     within 24 hours; the snow and cold segment and the cameras (the roads) come forward. Quiet: everything else, with the
     almanac and the country. Each mood has its own order; a segment whose weather is not there (future radar on a dry day)
     still steps aside, as before. */
  var EX = { spc: null, grid: null, wssi: null, at: 0 };
  var SPC_CAT = { TSTM: [0, 'Thunderstorms possible'], MRGL: [1, 'Marginal risk, 1 of 5'], SLGT: [2, 'Slight risk, 2 of 5'], ENH: [3, 'Enhanced risk, 3 of 5'], MDT: [4, 'Moderate risk, 4 of 5'], HIGH: [5, 'High risk, 5 of 5'] };
  function inRing(lo, la, ring) { var c = false; for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) { var a = ring[i], b = ring[j]; if ((a[1] > la) !== (b[1] > la) && lo < (b[0] - a[0]) * (la - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
  function inGeom(lo, la, g) {   // a GeoJSON Polygon or MultiPolygon, holes included
    if (!g) return false; var polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    return polys.some(function (p) { return p.length && inRing(lo, la, p[0]) && !p.slice(1).some(function (h) { return inRing(lo, la, h); }); });
  }
  function getJSON(u, h) { return netFetch(u, h ? { headers: h } : undefined).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }); }
  function readExtras() {   // every 10 minutes: the SPC outlook at the place for today and tomorrow, the NWS grid's snow and ice, and WPC's winter storm severity
    if (!currentLat || !currentLon || CFG.nofresh) return Promise.resolve();   // nofresh: a test's made-up storm stays as it was written
    var la = +currentLat, lo = +currentLon;
    var spc = Promise.all([1, 2].map(function (d) {
      return getJSON('https://www.spc.noaa.gov/products/outlook/day' + d + 'otlk_cat.nolyr.geojson').then(function (j) {
        var best = null; (j.features || []).forEach(function (f) { var p = f.properties || {}, c = SPC_CAT[p.LABEL]; if (c && inGeom(lo, la, f.geometry) && (!best || c[0] > best.n)) best = { n: c[0], label: p.LABEL, words: c[1], valid: p.VALID, issued: p.ISSUE }; });
        return best || { n: -1, words: 'No thunderstorms expected', label: '' };
      }, function () { return null; });
    })).then(function (v) { EX.spc = v; });
    var pts = typeof _nwsPoints !== 'undefined' && _nwsPoints ? _nwsPoints : null;
    var gu = pts && (pts.forecastGridData || (pts.gridId ? 'https://api.weather.gov/gridpoints/' + pts.gridId + '/' + pts.gridX + ',' + pts.gridY : ''));
    var grid = gu ? getJSON(gu, { Accept: 'application/geo+json' }).then(function (j) { var g = j.properties || {}; EX.grid = { snow: g.snowfallAmount, ice: g.iceAccumulation, qpf: g.quantitativePrecipitation, wx: g.weather, ws: g.windSpeed, wd: g.windDirection, gust: g.windGust, at: Date.now(), upd: Date.parse(g.updateTime) || 0 }; EVT.dirty = true; }, function () { EX.grid = EX.grid || null; }) : Promise.resolve();
    var MS = 'https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/wpc_wssi/MapServer/';
    var wq = function (layer) { return getJSON(MS + layer + '/query?geometry=' + lo.toFixed(4) + ',' + la.toFixed(4) + '&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=impact,valid_time&returnGeometry=false&f=json').then(function (j) {
      if (j.error) throw new Error('error');
      var ord = ['WINTER WEATHER AREA', 'MINOR IMPACTS', 'MODERATE IMPACTS', 'MAJOR IMPACTS', 'EXTREME IMPACTS'], best = -1;
      (j.features || []).forEach(function (f) { var i = ord.indexOf(String((f.attributes || {}).impact || '').toUpperCase()); if (i > best) best = i; });
      return best < 0 ? 'none' : ['Winter weather area', 'Minor impacts', 'Moderate impacts', 'Major impacts', 'Extreme impacts'][best];
    }).catch(function () { return null; }); };
    var wssi = Promise.all([wq(1), wq(4)]).then(function (v) { EX.wssi = { d1: v[0], d13: v[1] }; });
    return Promise.all([spc, grid, wssi]).then(function () { EX.at = Date.now(); });
  }
  function hours(n) {   // the NWS hourly forecast from this hour on
    var hp = typeof _hourlyPeriods !== 'undefined' && _hourlyPeriods ? _hourlyPeriods : [], now = Date.now();
    return hp.filter(function (p) { return Date.parse(p.endTime || p.startTime) > now; }).slice(0, n);
  }
  function tF(p) { return p.temperatureUnit === 'C' ? Math.round(p.temperature * 9 / 5 + 32) : p.temperature; }
  function gridAt(ser, t) { var out = null; ((ser && ser.values) || []).some(function (v) { var w = vt(v.validTime); if (w && t >= w[0] && t < w[1]) { out = v.value; return true; } return false; }); return out; }
  /* the wind for an hour: the NWS grid's, which the hourly forecast is made from and which keeps the direction of a light
     wind (the hourly forecast gives "0 mph" and no direction for it). Without the grid, the hourly forecast's own words. */
  function windOf(p) {
    var t = Date.parse(p.startTime) + 1, g = EX.grid;
    if (g && g.ws) { var k = gridAt(g.ws, t), d = gridAt(g.wd, t); if (k != null) { var u = (g.ws.uom || ''); return { mph: Math.round(/km_h/.test(u) ? k * 0.621371 : /m_s/.test(u) ? k * 2.23694 : k), dir: d != null && typeof compass16 === 'function' ? compass16(d) : '' }; } }
    var m = /(\d+)(?:\s*to\s*(\d+))?\s*mph/i.exec(String(p.windSpeed || '')); if (!m) return { mph: null, dir: '' };
    return { mph: +(m[2] || m[1]), dir: p.windDirection || '' };
  }
  function mphOf(p) { return windOf(p).mph; }
  function coldest() {   // the lowest wind chill in the next 24 hours, by the NWS formula
    var best = null; hours(24).forEach(function (p) { var wc = typeof windChillF === 'function' ? windChillF(tF(p), mphOf(p)) : null; if (wc != null && (!best || wc < best.wc)) best = { wc: Math.round(wc), t: Date.parse(p.startTime) }; });
    return best;
  }
  var WINTER_RE = /Winter|Blizzard|Ice Storm|Snow Squall|Wind Chill|Extreme Cold|Cold Weather|Lake Effect|Freezing/;
  /* v3.185.0: is the snow worth a screen? On 24 December 2026 two tenths of an inch had a map of its own and a screen with "0.2 in" a third of the
     way up it. A map wants half an inch at the place in two days, or a winter alert; the Snow and cold screen wants that, any ice, or a wind chill of
     zero or below (and then leads with the cold). With no amounts in hand the answer is yes, as it was. */
  function snowWorth(h) {
    var g = EX.grid, now = Date.now(), sn = g ? total(g.snow, now, now + (h || 48) * 36e5) : null, ice = g ? total(g.ice, now, now + 72 * 36e5) : null;
    return sn == null || sn >= 0.5 || (ice != null && ice >= 0.01) || S.alerts.some(function (a) { return WINTER_RE.test(a.event || ''); });
  }
  function winterWorth() { var c = coldest(), e = event(); return snowWorth(72) || !!(c && c.wc <= 0) || !!(e && evWinter(e) && e.phase !== 'after'); }
  // Coastal and lakeshore flooding come from wind, tide and waves. Neither says anything about rain, runoff or rivers.
  function rainFlood(ev) { return /Flood/.test(ev || '') && !/^(Coastal|Lakeshore) Flood/.test(ev); }
  function mood() {
    var ev = S.alerts.map(function (a) { return a.event; }).join('|'), d1 = EX.spc && EX.spc[0];
    if (/Tornado|Severe Thunderstorm|Extreme Wind/.test(ev)) return 'storm';
    if (d1 && d1.n >= 2 && (inForecast(/thunder|t-storm/i, 2, 20) || wetSoon(12))) return 'storm';
    /* v3.153.0: an event inside 48 hours (or under way, or ended in the last 6) leads the show: wevent for snow and ice,
       revent for half an inch of rain or more (or a flood alert) */
    var e = event(), live = e && evTier(e) === 'lead' && !(e.phase === 'after' && Date.now() - e.b > 6 * 36e5);   // v3.157.0: within 24 hours, not 48
    if (live && evWinter(e)) return 'wevent';
    if (live && e.phase !== 'after' && ((e.q || 0) >= 0.5 || (e.al && rainFlood(e.al.event)))) return 'revent';
    var c = coldest();
    if (WINTER_RE.test(ev) || inForecast(/snow|sleet|freezing/i, 4, 40) || (c && c.wc <= 0)) return 'winter';
    return 'quiet';
  }
  // Keep the core local forecast together. Later products rotate on repeat passes.
  function coverage(m) {
    var names=S.alerts.filter(function (a) { return a.status!=='Test' && (!Number.isFinite(a.ends) || a.ends>Date.now()); }).map(function (a) { return a.event || ''; });
    function on(re) { return names.some(function (n) { return re.test(n); }); }
    if (on(/^(Tornado|Severe Thunderstorm|Extreme Wind) Warning/)) return 'severe';
    if (on(/^Flash Flood Warning/)) return 'flood';
    if (on(/^(Snow Squall|Blizzard|Ice Storm|Winter Storm) Warning/)) return 'winter';
    // A watch means the next few hours. River warnings can run for weeks, and
    // flood watches often accompany tornado watches.
    if (on(/^(Tornado|Severe Thunderstorm) Watch/)) return 'severe';
    if (on(/^Flood Warning/)) return 'flood';
    if (on(WINTER_RE)) return 'winter';
    if (names.some(rainFlood)) return 'flood';
    if (m==='storm' || (watch && nearestTrack(watch,true) && hours(6).some(function (p) { return /thunder|t-storm/i.test(p.shortForecast || '') && pop(p)>=20; }))) return 'severe';
    if (m==='wevent' || m==='winter') return 'winter';
    if (m==='revent') return 'flood';
    return 'local';
  }
  function wetNear() {
    return wetSoon(8) || !!(window._nowObs && /rain|snow|thunder|shower|sleet|drizzle/i.test(_nowObs.desc || '')) || !!(watch && nearestTrack(watch,true));
  }
  /* ════ v3.183.0: editions, and Since you last looked ════
     My Weather by the time of day at the place (&edition=morning|day|evening|overnight fixes one; the checks fix "day"):
       morning (5 to 10 AM)     Plan your day, with the commute, comes before the hours, and the satellite after the week;
       evening (5 to 10 PM)     Tonight and tomorrow comes before the hours;
       overnight (10 PM to 5 AM) when nothing is happening (no alert, no story, nothing falling, no echo inside 30 miles) the channel is
                                one dimmed screen (a storm that leads the show, within a day, counts as happening): the clock, the temperature, what is next and tomorrow, with the radar every four
                                minutes. Anything happening, or a tap or a key, brings the full show back (a tap for 15 minutes).
     Since you last looked: TV keeps a note of what it was showing every five minutes. Opened again 90 minutes to 36 hours later at the
     same place, it first says what changed: the temperature, alerts issued or ended, rain or snow begun or stopped, the headline then,
     and the forecast's snow or rain total. Once, and only when something did change. */
  function edition() {
    if (CFG.edition) return CFG.edition; if (CFG.demo) return 'day';
    var h = +new Date(Date.now()).toLocaleString('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: tz() });
    return h >= 5 && h < 10 ? 'morning' : h >= 17 && h < 22 ? 'evening' : h >= 22 || h < 5 ? 'overnight' : 'day';
  }
  function editionOrder(o) {
    var ed = edition(), mv = function (id, bf) { var i = o.indexOf(id), j; if (i < 0 || o.indexOf(bf) < 0) return; o.splice(i, 1); j = o.indexOf(bf); o.splice(j, 0, id); };
    if (CFG.mode !== 'local' && CFG.mode !== 'pro') return o;
    if (ed === 'morning') { mv('day', 'hourly'); if (storyBlock().indexOf('satellite') < 0) mv('satellite', 'future'); } else if (ed === 'evening') mv('outlook', 'hourly');
    return o;
  }
  function quietNight() {
    if (edition() !== 'overnight' || (CFG.mode !== 'local' && CFG.mode !== 'pro') || CFG.seg || (S.wakeUntil || 0) > Date.now()) return false;
    try { var e = event(); return !stormOverride() && !S.alerts.length && !crashStory() && !(e && evTier(e) === 'lead' && e.phase !== 'after') && !NOWL.echo() && !NOWL.ltg() && !wetWx(skyNow()) && !wetSoon(3) && !NOWL.after() && periods().length > 0;   /* v3.183.1: wetSoon, seen 24 December: light snow all round, a 31% chance this hour, and the screen dimmed */ } catch (er) { return false; }
  }
  var NIGHT = { title: 'Overnight', id: 'night', show: segNight, len: 240, why: function () { return 'A quiet night: dimmed until something changes'; } };   // it has no spoken name on purpose: tests/check_static.cjs
  function segNight(st) {
    var fp = periods(), o = typeof _nowObs !== 'undefined' ? _nowObs : null, day = fp.filter(function (p) { return p.isDaytime; })[0], sd = window._solarToday, L = []; try { L = NOWL.next().filter(function (x) { return !/^(High|Low) /.test(x); }); } catch (er) { L = []; }
    layout('full'); head('Overnight in ' + city(), 'A quiet night. Dimmed until 5 AM or until the weather changes; tap for the full show');
    lead(fp[0] ? DESK.wx(fp[0].shortForecast) + (fp[0].isDaytime ? ', high ' : ', low ') + tF(fp[0]) + '\u00B0' : '');
    st.innerHTML = '<div class="tv-night"><div class="tv-night-clock">' + esc(new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz() })) + '</div>' +
      '<div class="tv-night-now">' + (o && o.tempF != null ? '<b style="color:' + tcol(Math.round(o.tempF)) + '">' + Math.round(o.tempF) + '\u00B0</b>' : '') + '<span>' + esc(cap(skyNow() || '')) + '</span></div>' +
      '<div class="tv-night-rows">' + L.map(function (x) { return '<p><i>Next</i>' + esc(x) + '</p>'; }).join('') + (day ? '<p><i>' + esc(day.name) + '</i>' + esc(DESK.wx(day.shortForecast) + ', high ' + tF(day) + '\u00B0') + '</p>' : '') +
      (sd && +sd.sunrise > Date.now() ? '<p><i>Sunrise</i>' + esc(clock(+sd.sunrise)) + '</p>' : '') + '</div></div>';
  }
  function wake() { if (S.cur !== NIGHT) return false; S.wakeUntil = Date.now() + 15 * MIN; S.prev = null; go(); return true; }
  var SINCE = (function () {
    var K = 'tv_last_1', B = { prev: null, got: false, rows: null, shown: false, at: 0 };
    function snap() {
      var o = typeof _nowObs !== 'undefined' ? _nowObs : null, e = event(), x = story();
      return { key: placeKey(), t: Date.now(), temp: o && o.tempF != null ? Math.round(o.tempF) : null, h: x.h, wet: wetWx(skyNow()), al: S.alerts.filter(function (a) { return a.status !== 'Test'; }).map(function (a) { return a.event; }),
               sn: e && e.sn != null && e.phase !== 'after' ? Math.round(e.sn * 10) / 10 : null, q: e && e.q != null && e.phase !== 'after' ? Math.round(e.q * 100) / 100 : null };
    }
    function load() { if (B.got) return; B.got = true; try { B.prev = JSON.parse(lsGet(K, 'null')); } catch (er) { B.prev = null; } }
    function keep() { if (!S.on || CFG.demo || CFG.seg || document.hidden || !periods().length) return; load(); try { lsSet(K, JSON.stringify(snap())); } catch (er) { /* no storage */ } }
    function diff(p, n) {
      var out = [], inch = function (v) { return v + (v === 1 ? ' inch' : ' inches'); };
      if (p.temp != null && n.temp != null && Math.abs(n.temp - p.temp) >= 5) out.push([(n.temp < p.temp ? 'Down ' : 'Up ') + Math.abs(n.temp - p.temp) + '\u00B0', p.temp + '\u00B0 then, ' + n.temp + '\u00B0 now']);
      n.al.filter(function (a) { return p.al.indexOf(a) < 0; }).slice(0, 2).forEach(function (a) { out.push([a, 'Issued since']); });
      p.al.filter(function (a) { return n.al.indexOf(a) < 0; }).slice(0, 2).forEach(function (a) { out.push([a, 'No longer in force']); });
      if (!p.wet && n.wet) { var tr = obsTrend(); out.push([cap(skyNow()), tr && tr.since ? 'Began about ' + clock5(tr.since) : 'Falling now']); }
      else if (p.wet && !n.wet) { var t2 = obsTrend(); out.push(['It has stopped', t2 && t2.since ? 'About ' + clock5(t2.since) : 'It was falling then']); }
      if (p.sn != null && n.sn != null && Math.abs(n.sn - p.sn) >= Math.max(0.5, 0.3 * p.sn)) out.push(['Snow in the forecast: ' + inch(n.sn), 'It was ' + inch(p.sn)]);
      else if (p.q != null && n.q != null && Math.abs(n.q - p.q) >= Math.max(0.25, 0.3 * p.q)) out.push(['Rain in the forecast: ' + n.q.toFixed(2) + ' in', 'It was ' + p.q.toFixed(2) + ' in']);
      if (out.length && p.h && p.h !== n.h && String(p.h).length <= 70) out.push(['The headline then', p.h]);
      return out.slice(0, 5);
    }
    function check() {   // once the place has loaded: what changed since the note left before this visit
      load(); if (B.rows || B.shown || CFG.seg || CFG.demo || CFG.fast || !periods().length) return; var p = B.prev, n;
      if (!p || p.key !== placeKey() || !isFinite(p.t)) { keep(); return; }
      var gap = Date.now() - p.t; if (gap < 90 * MIN || gap > 36 * HOUR) { keep(); return; }
      try { n = snap(); var r = diff(p, n); if (r.length) { B.rows = r; B.at = p.t; } } catch (er) { B.rows = null; }
      keep();
    }
    function due() { return !!B.rows && !B.shown && !CFG.seg && (CFG.mode === 'local' || CFG.mode === 'pro') && !stormOverride(); }
    function show(st) {
      if (!B.rows) return false; var gap = Date.now() - B.at;
      layout('full'); head('Since you last looked', 'Terminal TV was last up here at ' + evClock(B.at) + (gap > 20 * HOUR ? ' yesterday' : '') + ', ' + (gap < 2 * HOUR ? Math.round(gap / MIN) + ' minutes' : Math.round(gap / HOUR) + ' hours') + ' ago');
      lead(B.rows[0][0] + ': ' + String(B.rows[0][1]).replace(/^./, function (c) { return c.toLowerCase(); }));
      st.innerHTML = '<div class="tv-since">' + B.rows.map(function (r) { return '<div class="tv-since-row"><b>' + esc(r[0]) + '</b><span>' + esc(r[1]) + '</span></div>'; }).join('') + '</div>';
      B.shown = true;
    }
    return { keep: keep, check: check, due: due, show: show, diff: diff, snap: snap, _B: B };
  })();
  var SINCESEG = { id: 'since', title: 'Since you last looked', show: function (st) { return SINCE.show(st); }, len: 14, why: function () { return 'What changed while this screen was off'; } };
  function program(m) {   // the mood's order, with my places after the week ahead (v3.167.0)
    var o = order(m), n = o.indexOf('forecast'); if (n >= 0) o = o.slice(0, n + 1).concat('day', o.slice(n + 1));   // v3.168.0: plan your day, after the week ahead, which stays inside the first 90 seconds
    var v = PLACES.segs().map(function (s) { return s.id; }), i = Math.max(o.indexOf('forecast'), o.indexOf('day'));
    return inARow(editionOrder(v.length ? o.slice(0, i + 1).concat(v, o.slice(i + 1)) : o));
  }
  /* v3.233.0: temperatures, winds and visibility, one after the other, on every round of My Weather: where the story has the temperatures, else after the week ahead, the day's plan and the forecasters' words,
     which still starts inside the first 90 seconds. With a storm's long list, where the week comes late, they follow the radar and the satellite. */
  function inARow(o) {
    if (CFG.mode !== 'local' && CFG.mode !== 'pro') return o; var three = ['temps', 'winds', 'visib'], at = storyBlock().indexOf('temps') >= 0 ? o.indexOf('temps') : -1, l = o.filter(function (id) { return three.indexOf(id) < 0; });
    if (at < 0 && l.indexOf('forecast') >= 0 && l.indexOf('forecast') <= 8) { at = l.indexOf('forecast') + 1; while (/^(day|forecaster|visit-.*)$/.test(l[at] || '')) at++; } else if (at < 0) { at = l.indexOf('hourly'); ['satellite', 'radar', 'now'].some(function (id) { var k = l.indexOf(id); if (k >= 0 && (at < 0 || k < at)) { at = k + 1; return true; } return false; }); }
    return l.slice(0, at).concat(three, l.slice(at));
  }
  function order(m) {
    var first = ['open'], local = ['now', 'radar', 'satellite'], outlook = ['hourly', 'outlook', 'forecast'];
    var eventLead = m === 'wevent' || m === 'revent', pro = CFG.mode === 'pro';
    if (m === 'storm' || S.alerts.some(stormWarn) || CFG.mode === 'storm') {
      var kind=coverage(m);
      if (kind==='winter') return first.concat(['now','radar','future','phase','band','changeover','event','snow','snowOdds','mdl-refs',
        'impacts','reports','regional','winter','hourly','outlook','forecast','column','satellite','models','forecaster']);
      if (kind==='flood') return first.concat(['now','radar','rainfall','rainTiming','future','runoff','water','regional','event',
        'hourly','outlook','rain','rainOdds','mdl-refs','forecast','satellite','models','forecaster']);
      // With no storm and nothing falling or near, velocity and the cross-section are over a minute of empty scan. They come
      // back with the first echo, and a link to either still opens it.
      var idle = kind==='local' && !wetNear();
      /* v3.184.0: the cross-section is the Storm channel's alone, and there only when there is a storm to slice (xsWorth, and the depth test in
         segXsec). On My Weather it went to the strongest echo within 75 miles, which at Oconomowoc in light snow was a wind farm. */
      return first.concat(['now', 'radar', 'future', 'tracks', 'six', 'regional'], idle ? [] : CFG.mode === 'storm' ? ['velocity', 'xsec', 'swaths'] : ['velocity', 'swaths'], ['satellite', 'hourly', 'outlook',
        'storms', 'mdl-refs', 'winter', 'snow', 'forecast', 'event', 'rain', 'models', 'forecaster']);
    }
    if (eventLead) first.push('event', m === 'wevent' ? 'snow' : 'rain');
    var blk = storyBlock(); if (blk.length) local = ['now', 'radar'].concat(blk, ['satellite']);   // v3.177.0
    if (pro) {
      if (eventLead) first.push('models');
      local.push('confidence', 'guidance', 'regional');
      // Keep Storm, warnings and explicit links unconditional. On a quiet Pro
      // loop, skip specialist scans unless precipitation is here or close.
      if (eventLead || wetSoon(8) || (window._nowObs && /rain|snow|thunder|shower|sleet/i.test(_nowObs.desc || '')))
        local.push('velocity');   // v3.184.0: without the cross-section (see the Storm order above)
      local.push('surface');
      outlook.push('turn', 'moisture', 'changes');
    }
    var later = eventLead ? (pro ? [] : ['models']) : ['event', 'snowE', 'rain', 'models'];
    if (!eventLead && m === 'winter') later.push('snow');
    if (m === 'winter' || m === 'wevent') later.push('winter');
    later.push('storms', 'temps');
    if (!pro) { later.push('regional', 'surface'); later.unshift('changes'); }   // v3.177.0: what the forecast changed, when it did, on My Weather too
    /* v3.185.0, My Weather without More detail: the forecasters' own words come straight after the week ahead, every time round (they were fifteenth
       of nineteen screens, and came by turns). */
    if (!pro) outlook = ['hourly', 'outlook', 'forecast', 'forecaster'];
    var all = first.concat(local, outlook, ['future'], later, ['forecaster', 'cams', 'almanac', 'nationalRadar', 'national']);
    return all.filter(function (id, i) { return all.indexOf(id) === i; });   // a screen the story brought forward keeps that place
  }

  /* Terminal TV 2.1 • changes in the NWS point forecast. The last two actual
     issue times for one place are enough. Never compare a re-fetch, a different
     town, a demo or two different valid hours. No history request is needed. */
  var HOUR = 3600000, editions = null, HISTORY = 'tv_hourly_editions_1';
  var bearings = 'N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW'.split(' ');
  function placeKey() { return [+currentLat, +currentLon, tz()].join('/'); }
  function sample(p) {
    var pp = p.probabilityOfPrecipitation && p.probabilityOfPrecipitation.value;
    var m = /(\d+)(?:\s*to\s*(\d+))?\s*mph/i.exec(p.windSpeed || '');
    return { at: Date.parse(p.startTime), temp: Number.isFinite(p.temperature) ? tF(p) : null,
      pop: Number.isFinite(pp) && pp >= 0 && pp <= 100 ? pp : null,
      mph: m ? +(m[2] || m[1]) : null, dir: bearings.indexOf(p.windDirection) < 0 ? '' : p.windDirection };
  }
  function captureHourly(props) {
    if (!S.on || CFG.demo) return;
    var now = Date.now(), at = Date.parse(props && props.updateTime), key = placeKey();
    if (!Number.isFinite(at) || at > now + 5 * MIN || now - at > 24 * HOUR || !Array.isArray(props.periods)) { editions = null; return; }
    var rows = props.periods.slice(0, 80).map(sample).filter(function (h) { return Number.isFinite(h.at); });
    if (!rows.length) { editions = null; return; }
    var old = editions;
    if (!old) { try { old = JSON.parse(lsGet(HISTORY, 'null')); } catch (_) { /* damaged local history */ } }
    var last = old && old.key === key && old.latest;
    // A stale cache response must never become the baseline for the next issue.
    if (last && last.at > at) { editions = null; return; }
    var prev = last && (last.at === at ? old.previous : last);
    if (!prev || !Number.isFinite(prev.at) || prev.at >= at || at - prev.at > 24 * HOUR || !Array.isArray(prev.rows)) prev = null;
    editions = { key: key, latest: { at: at, rows: rows }, previous: prev };
    if (!last || last.at < at) lsSet(HISTORY, JSON.stringify(editions));
  }
  function changes() {
    if (!editions || !editions.previous || editions.key !== placeKey() || CFG.demo) return [];
    var now = Date.now(), prior = new Map(), best = [];
    if (now - editions.latest.at > 12 * HOUR) return [];
    editions.previous.rows.forEach(function (h) { if (h && Number.isFinite(h.at)) prior.set(h.at, h); });
    // Require a visible change, and use percentage points for probabilities.
    [['temp', 'Temperature', 3, '°'], ['pop', 'Precipitation chance', 20, '%'], ['mph', 'Wind speed', 8, ' mph']].forEach(function (rule) {
      var top = null, k = rule[0];
      editions.latest.rows.forEach(function (h) {
        var p = prior.get(h.at);
        if (!p || h.at < now || h.at > now + 48 * HOUR || !Number.isFinite(p[k]) || !Number.isFinite(h[k])) return;
        var diff = h[k] - p[k];
        if (Math.abs(diff) >= rule[2] && (!top || Math.abs(diff) > Math.abs(top.diff))) {
          top = { at: h.at, label: rule[1], before: p[k] + rule[3], after: h[k] + rule[3], diff: diff,
            delta: (diff > 0 ? '+' : '−') + Math.abs(diff) + (k === 'pop' ? ' pts' : rule[3]) };
        }
      });
      if (top) best.push(top);
    });
    return best;
  }
  function localLabel(t, issued) {
    return locDTF({ weekday:'short' }).format(new Date(t)) + ' ' + (issued ? clock(t) : evClock(t));
  }
  function segChanges(st) {
    var rows = changes(); if (!rows.length) return false;
    layout('full'); head('What changed', city() + '  ·  NWS hourly forecasts for the next 48 hours');
    lead('Largest changes since the previous update on this device');
    st.innerHTML = '<div class="tv-revision"><div class="rev-row rev-key"><span>Forecast hour</span><span>Previous<br>' +
      esc(localLabel(editions.previous.at, true)) + '</span><span>Latest<br>' + esc(localLabel(editions.latest.at, true)) +
      '</span><span>Change</span></div>' + rows.map(function (x) {
        return '<div class="rev-row"><span>' + x.label + '<small>' + esc(localLabel(x.at)) + '</small></span><span>' +
          x.before + '</span><strong>' + x.after + '</strong><b>' + x.delta + '</b></div>';
      }).join('') + stamp('Same location and forecast hour in each row. Precipitation changes are in percentage points.') + '</div>';
  }

  /* An 18-hour swing or a sustained wind shift. Keep the series continuous,
     including across local midnight. A directional change alone is not a front. */
  function angle(a, b) {
    if (!a.dir || !b.dir) return 0;
    var d = Math.abs(bearings.indexOf(a.dir) - bearings.indexOf(b.dir));
    return Math.min(d, 16 - d) * 22.5;
  }
  function turn(windOnly) {
    var series = hours(121).map(sample), best = null, shift = null, begin = 0;
    for (var j = 0; j < series.length; j++) {
      var b = series[j];
      if (!Number.isFinite(b.at) || b.temp == null) { begin = j + 1; continue; }
      if (j && b.at - series[j - 1].at !== HOUR) begin = j;
      for (var i = Math.max(begin, j - 18); i <= j - 6; i++) {
        var diff = b.temp - series[i].temp;
        if (Math.abs(diff) >= 20 && (!best || Math.abs(diff) > Math.abs(best.diff))) best = { i:i, j:j, diff:diff, begin:begin };
      }
      if (!shift && j >= begin + 5 && j <= 48) {
        var a = series[j - 5], a2 = series[j - 4], b2 = series[j - 1];
        if ([a,a2,b2,b].every(function (x) { return x.dir && x.mph >= 8; }) &&
            angle(a,a2) <= 22.5 && angle(b2,b) <= 22.5 && angle(a2,b2) >= 67.5) shift = { i:j - 5, j:j, begin:begin };
      }
    }
    if (windOnly) best = null;
    else if (!best) {   // v3.180.0: a fall that is the story keeps its screen when less than 20° of it is left
      var cr0 = crash(), j0 = cr0 ? series.findIndex(function (x) { return x.at === cr0.lo.at; }) : -1, i0 = series.findIndex(function (x) { return Number.isFinite(x.at) && x.temp != null; });
      if (j0 > i0 && i0 >= 0 && series.slice(i0, j0 + 1).every(function (x, n, a) { return x.temp != null && (!n || x.at - a[n - 1].at === HOUR); })) best = { i: i0, j: j0, diff: series[j0].temp - series[i0].temp, begin: i0 };
    }
    var pick = best || shift; if (!pick) return null;
    var start = Math.max(pick.begin, pick.i - 3), end = pick.j;
    while (end + 1 < series.length && end < start + 24 && series[end + 1].temp != null && series[end + 1].at - series[end].at === HOUR) end++;
    start = Math.max(pick.begin, end - 24);
    var rows = series.slice(start,end + 1), from = series[pick.i], to = series[pick.j], cross = null;
    if (best) for (var k = pick.i + 1; k <= pick.j; k++) {
      if (best.diff < 0 ? series[k - 1].temp > 32 && series[k].temp <= 32 : series[k - 1].temp < 32 && series[k].temp >= 32) { cross = series[k]; break; }
    }
    return { rows:rows, from:from, to:to, diff:pick.diff, cross:cross, wind:!best };
  }
  function windText(h) { return h.mph == null ? '' : h.mph ? (h.dir ? h.dir + ' ' : '') + h.mph + ' mph' : 'Calm'; }
  function turnPlot(s) {
    var rows = s.rows, last = rows.length - 1, temps = rows.map(function (r) { return r.temp; });
    var lo = Math.floor((Math.min.apply(null,temps) - 4) / 5) * 5, hi = Math.ceil((Math.max.apply(null,temps) + 5) / 5) * 5;
    var step = hi - lo > 55 ? 15 : hi - lo > 25 ? 10 : 5;
    var x = function (i) { return 97 + i * 1050 / last; }, y = function (t) { return 485 - 360 * (t - lo) / (hi - lo); };
    var txt = function (u, v, value, cls, anchor) { return '<text x="' + u + '" y="' + v + '" text-anchor="' + (anchor || 'middle') + '" class="' + cls + '">' + esc(String(value)) + '</text>'; };
    var path = rows.map(function (h,i) { return x(i) + ',' + y(h.temp); }).join(' ');
    var svg = '<svg class="turn-plot" viewBox="0 0 1240 796" role="img" aria-label="Hourly temperature and precipitation chance">' +
      '<defs><linearGradient id="turn-color" x2="0%" y2="100%"><stop stop-color="#ffcf65"/><stop offset=".48" stop-color="#d4efff"/><stop offset="1" stop-color="#68c1ff"/></linearGradient></defs>' +
      txt(12,42,'HOURLY TEMPERATURE  /  °F','turn-key','start') + txt(1214,42,localLabel(rows[0].at) + ' – ' + localLabel(rows[last].at),'turn-axis','end');
    var freezing = lo <= 32 && hi >= 32;
    for (var t = Math.ceil(lo / step) * step; t < hi; t += step) {
      if (freezing && Math.abs(y(t) - y(32)) < 33) continue;
      svg += txt(72,y(t)+9,t+'°','turn-axis','end') + '<path d="M97 ' + y(t) + 'h1050" stroke="#b4d5ff36" stroke-width="2"/>';
    }
    if (freezing) svg += '<path d="M97 ' + y(32) + 'h1050" stroke="#eef6ffaf" stroke-width="2.5" stroke-dasharray="9 9"/>' + txt(72,y(32)+9,'32°','turn-axis','end');
    svg += '<polygon points="97,485 ' + path + ' 1147,485" fill="#81cafa17"/><polyline points="' + path + '" stroke="url(#turn-color)" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="10"/>';
    var stride = Math.ceil(last / 6);
    for (var i = 0; i <= last; i += stride) {
      var h = rows[i];
      svg += '<circle cx="' + x(i) + '" cy="' + y(h.temp) + '" r="6" fill="white" stroke="#0b203b" stroke-width="2"/>' +
        txt(x(i),538,evClock(h.at),'turn-axis');
    }
    [s.from,s.to].forEach(function (h) {
      var u = x(rows.indexOf(h)), v = y(h.temp);
      svg += '<circle cx="' + u + '" cy="' + v + '" r="12" fill="#07203c" stroke="#fff" stroke-width="5"/>';
      // Put the number on the open side of the curve, away from the grid.
      if (!s.wind) svg += txt(u, v + (h.temp === Math.min(s.from.temp,s.to.temp) && v < 405 ? 73 : -30),h.temp+'°','turn-value');
    });
    if (s.cross && s.cross !== s.to) svg += '<circle cx="' + x(rows.indexOf(s.cross)) + '" cy="' + y(s.cross.temp) + '" r="11" fill="#ffcf65" stroke="#091a33" stroke-width="4"/>';
    svg += txt(12,613,'PRECIPITATION CHANCE','turn-key','start') + txt(1214,613,'WIND  /  MPH','turn-key','end');
    var anchors = Math.min(last + 1, 7);
    for (var n = 0; n < anchors; n++) {
      var r = rows[Math.round(n * last / (anchors - 1))], w = 1210 / anchors, pos = 12 + n * w;
      svg += '<rect x="' + pos + '" y="633" width="' + (w-4) + '" height="156" rx="6" fill="rgba(85,178,254,' + (0.10 + (r.pop || 0) * 0.003) + ')"/>' +
        txt(pos+w/2,672,evClock(r.at),'turn-axis') + txt(pos+w/2,730,r.pop == null ? '–' : r.pop+'%','turn-pop') +
        txt(pos+w/2,771,windText(r).replace(' mph','') || '–','turn-axis');
    }
    return svg + '</svg>';
  }
  function segTurn(st) {
    var s = turn(); if (!s) return false;
    var a = s.from, b = s.to, n = (b.at - a.at) / HOUR, mid = s.cross || s.rows[s.rows.indexOf(a) + Math.floor(n / 2)];
    var line = s.wind ? 'Wind shifts from ' + a.dir + ' to ' + b.dir + ' by ' + evWhen(b.at) :
      s.cross ? 'Forecast ' + (s.diff < 0 ? 'at or below' : 'at or above') + ' freezing around ' + evWhen(mid.at) :
      'From ' + a.temp + '° ' + evWhen(a.at) + ' to ' + b.temp + '° ' + evWhen(b.at);
    layout('full'); head(s.wind ? 'A change in the wind' : s.diff < 0 ? 'The cooldown' : 'The warmup', city() + '  ·  Local time'); lead(line);
    var issued = editions && editions.key === placeKey() && !CFG.demo ? '  ·  Updated ' + localLabel(editions.latest.at,true) : '';
    st.innerHTML = '<div class="tv-turn">' + turnPlot(s) + '<div class="turn-side"' + (s.wind ? ' data-wind' : '') + '><div><small>' +
      esc(localLabel(a.at) + ' – ' + localLabel(b.at)) + '</small><strong>' +
      (s.wind ? a.dir + ' → ' + b.dir : Math.abs(s.diff) + '°') + '</strong><em>' +
      (s.wind ? 'wind shift' : s.diff < 0 ? 'drop' : 'rise') + ' in ' + n + ' hours</em></div>' +
      [a,mid,b].filter(function (h,i,list) { return list.indexOf(h) === i; }).map(function (h) {
        return '<div><small>' + esc(localLabel(h.at)) + '</small><b>' + h.temp + '°</b><span>' + esc(windText(h)) + '</span></div>';
      }).join('') + '</div></div>' + stamp('National Weather Service hourly forecast' + issued);
  }

  /* ---- Hour by hour: the next 12 hours, drawn ---- */
  var PCOL = function (t) { return /snow|flurr/i.test(t) ? '#DDE8F5' : /sleet|freezing (rain|drizzle)|ice|wintry/i.test(t) ? '#C9A0F0' : '#4FA3E8'; };   // the bars' colour says what falls
  function segHourly(st) {
    var hs = hours(12); if (hs.length < 6) return false;
    layout('full'); head('Hour by hour', 'The next ' + hs.length + ' hours, National Weather Service hourly forecast');
    var n = hs.length, Wd = 1824, cw = Wd / n, d = hs.map(function (p, i) {
      var t = tF(p), wi = windOf(p), mph = wi.mph, rh = p.relativeHumidity && p.relativeHumidity.value, fl = typeof feelsLikeF === 'function' ? feelsLikeF(t, rh, mph) : null;
      return { t: t, fl: fl, mph: mph, dir: wi.dir, pp: pop(p), sf: p.shortForecast || '', fc: p.shortForecast || '', night: dark(Math.max(Date.now(), Date.parse(p.startTime) + HOUR / 2)), at: Date.parse(p.startTime), x: cw * (i + 0.5) };
    });
    var no = typeof _nowObs !== 'undefined' ? _nowObs : null;   // v3.156.0: the hour under way is what is observed now, not its forecast (the bug shows the same)
    if (no && no.tempF != null && no.x && no.x.obsT && Date.now() - no.x.obsT <= 90 * MIN && d[0].at <= Date.now()) { d[0].t = Math.round(no.tempF); d[0].obs = true; d[0].fl = no.feels != null ? no.feels : null;
      if (no.desc) d[0].sf = no.desc;
      var w = /([NESW]+)\s+(\d+)\s*mph/i.exec(no.wind || '');
      if (w) { d[0].dir = w[1]; d[0].mph = +w[2]; } }
    var all = d.map(function (x) { return x.t; }).concat(d.filter(function (x) { return x.fl != null; }).map(function (x) { return x.fl; }));
    var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all); if (hi - lo < 8) { var mid = (hi + lo) / 2; lo = mid - 4; hi = mid + 4; }
    /* v3.224.0: the curve takes the room there is. On a dry stretch (no hour at 15%) the chance chart, a third of the screen and empty, gives way to it and
       to a line of figures: what it feels like, or how damp the air is when it feels as it is. */
    var dryRun = !d.some(function (x) { return x.pp >= 15; }), most = Math.max.apply(null, d.map(function (x) { return x.pp; })), SH = st.clientHeight || 722, cq = SH / 100, mid2 = function (a, v, b) { return Math.max(a, Math.min(b, v)); };
    var rowH = mid2(30, 4.2 * cq, 42) * 1.2 + 12 + 34, room = SH - 44 - mid2(31, 4.3 * cq, 46) - 8 - mid2(60, 9 * cq, 112) - rowH - 34 - (dryRun ? 40 + rowH - 34 : 0);   // less the hours, the sky, the rows of figures and their names, and the stamp
    var PH = Math.round(mid2(118, room * 0.34, 330)), TH = Math.round(mid2(200, dryRun ? room : room - PH, 640)), ty = function (v) { return 64 + (hi - v) / (hi - lo) * (TH - 110); };
    d.forEach(function (x, i) { var q0 = hs[i].relativeHumidity; x.rh = q0 && q0.value != null ? Math.round(q0.value) : null; });
    var line = function (key) { return d.filter(function (x) { return x[key] != null; }).map(function (x, i) { return (i ? 'L' : 'M') + x.x.toFixed(1) + ',' + ty(x[key]).toFixed(1); }).join(''); };
    var fls = d.some(function (x) { return x.fl != null && Math.abs(x.fl - x.t) >= 3; });
    var hrName = function (x, i) { return x.obs ? 'Now' : new Date(x.at).toLocaleTimeString('en-US', { hour: 'numeric', timeZone: tz() }); };
    var mn = d.reduce(function (a, b) { return b.t < a.t ? b : a; }), mx = d.reduce(function (a, b) { return b.t > a.t ? b : a; });
    var wet = d.filter(function (x) { return x.pp >= 40; })[0], kind = wet ? (/snow|flurr/i.test(wet.fc) ? 'snow' : /sleet|freezing (rain|drizzle)|ice|wintry/i.test(wet.fc) ? 'a wintry mix' : 'rain') : '';   // the forecast's words: "Mostly cloudy" at the airport does not make the coming snow rain
    if (d[0].obs) { var rest = d.slice(1); mn = rest.reduce(function (a, b) { return b.t < a.t ? b : a; }); mx = rest.reduce(function (a, b) { return b.t > a.t ? b : a; });
      if (mx.t <= d[0].t) mx = d[0]; if (mn.t >= d[0].t) mn = d[0]; }
    var U = function (x, up) { var o = !x.obs && typeof officialTurn === 'function' ? officialTurn(x.at, x.t, up) : null; return o == null ? x : Object.assign({}, x, { t: o }); };   // v3.235.0: the day's own high and low, as the week and the opening say them
    var mn0 = mn, mx0 = mx; if (mx !== d[0]) mx = U(mx, true); if (mn !== d[0]) mn = U(mn, false);
    var hr = evClock;   // v3.157.0: "midnight", "noon", "8 PM", as everywhere else
    var line1 = mx === d[0] && mn !== d[0] && d[0].obs ? d[0].t + '\u00B0 now, down to ' + mn.t + '° by ' + hr(mn.at) : mn === d[0] && mx !== d[0] && d[0].obs ? d[0].t + '\u00B0 now, up to ' + mx.t + '° by ' + hr(mx.at) : mx.t - mn.t < 3 ? 'Holding near ' + Math.round((mx.t + mn.t) / 2) + '°' : mn.at < mx.at ? 'Down to ' + mn.t + '° around ' + hr(mn.at) + ', up to ' + mx.t + '° by ' + hr(mx.at) : 'Up to ' + mx.t + '° around ' + hr(mx.at) + ', down to ' + mn.t + '° by ' + hr(mn.at);
    var lk = wet && wet.pp >= 60 ? ' likely' : ' possible';   // v3.157.0: the NWS's own word for 60% and up; below it, possible
    var obsWet = d[0].obs && /rain|snow|drizzle|shower|sleet|freezing|thunder|flurr|hail/i.test(d[0].sf);   // v3.185.0: "light snow now", not "snow possible now"
    lead(line1 + (obsWet ? '; ' + String(d[0].sf).toLowerCase() + ' now' : wet ? (wet === d[0] ? '; ' + kind + lk + ' this hour' : '; ' + kind + lk + ' from ' + hr(wet.at)) : ''));
    var svgT = '<svg class="tv-hr-t" viewBox="0 0 ' + Wd + ' ' + TH + '" aria-hidden="true"><defs><linearGradient id="tvHrG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFC83D" stop-opacity=".3"></stop><stop offset="1" stop-color="#FFC83D" stop-opacity="0"></stop></linearGradient></defs>' +
      '<path class="tv-hr-area" d="' + line('t') + 'L' + d[n - 1].x.toFixed(1) + ',' + TH + 'L' + d[0].x.toFixed(1) + ',' + TH + 'Z"></path>' +
      (fls ? '<path d="' + line('fl') + '" class="tv-hr-fl"></path>' : '') + '<path d="' + line('t') + '" class="tv-hr-line" pathLength="1"></path>' +
      d.map(function (x) { return '<circle cx="' + x.x.toFixed(1) + '" cy="' + ty(x.t).toFixed(1) + '" r="8" style="fill:' + tcol(x.t) + '"></circle><text x="' + x.x.toFixed(1) + '" y="' + (ty(x.t) - 22).toFixed(1) + '" class="tv-hr-tv" style="fill:' + tcol(x.t) + '">' + (x === mx0 ? mx.t : x === mn0 ? mn.t : x.t) + '°</text>'; }).join('') +
      (fls ? (function () { var z = d.filter(function (x) { return x.fl != null; }).pop(); return '<text x="' + (z.x - 14).toFixed(1) + '" y="' + (ty(z.fl) + 40).toFixed(1) + '" class="tv-hr-fll">Feels like ' + z.fl + '°</text>'; })() : '') + '</svg>';
    var svgP = '<svg class="tv-hr-p" viewBox="0 0 ' + Wd + ' ' + PH + '" aria-hidden="true"><line x1="0" x2="' + Wd + '" y1="' + (PH - 40) + '" y2="' + (PH - 40) + '" class="tv-hr-base"></line>' +
      d.map(function (x) { var h = x.pp / 100 * (PH - 80); return (x.pp >= 5 ? '<rect x="' + (x.x - cw * 0.3).toFixed(1) + '" y="' + (PH - 40 - h).toFixed(1) + '" width="' + (cw * 0.6).toFixed(1) + '" height="' + h.toFixed(1) + '" rx="4" style="fill:' + PCOL(x.fc) + '"></rect>' : '') +
        '<text x="' + x.x.toFixed(1) + '" y="' + (PH - 8) + '" class="tv-hr-pp' + (x.pp >= 15 ? '' : ' dry') + '">' + (x.pp >= 5 ? x.pp + '%' : '') + '</text>'; }).join('') + '</svg>';
    var anyRow = d.some(function (x) { return x.rh != null || (x.fl != null && x.fl !== x.t); });
    st.innerHTML = '<div class="tv-hr" style="--n:' + n + ';--rows:auto auto minmax(0,' + (dryRun ? '1fr) auto' + (anyRow ? ' auto auto' : '') : (TH / PH).toFixed(3) + 'fr) auto minmax(0,1fr)') + ' auto auto">' +
      '<div class="tv-hr-row tv-hr-h">' + d.map(function (x, i) { return '<span>' + esc(hrName(x, i)) + '</span>'; }).join('') + '</div>' +
      '<div class="tv-hr-row tv-hr-ic">' + d.map(function (x) { return '<span aria-hidden="true">' + (typeof wxColor === 'function' ? wxColor(x.sf, x.night, x.pp) : '') + '</span>'; }).join('') + '</div>' +
      svgT + (dryRun ? (function () {
        var fl = d.some(function (x) { return x.fl != null && x.fl !== x.t; }), any = d.some(function (x) { return x.rh != null; });
        return '<p class="tv-hr-dry"><b>No rain or snow expected</b>' + (most >= 1 ? 'The highest chance in any hour is ' + most + '%' : '') + '</p>' +
          (fl || any ? '<p class="tv-hr-k">' + (fl ? 'Feels like' : 'Humidity') + '</p><div class="tv-hr-row tv-hr-w">' + d.map(function (x) { var v = fl ? x.fl : x.rh; return '<span>' + (v == null ? '\u2013' : v + (fl ? '\u00B0' : '%')) + '</span>'; }).join('') + '</div>' : '');
      })() : '<p class="tv-hr-k">' + esc((function () { var wetH = d.filter(function (x) { return x.pp >= 15; }); return wetH.length ? DESK.chanceOf(wetH.map(function (x) { return x.fc; }).join(' '), mn.t) : mn.t <= 34 ? 'Chance of snow' : 'Chance of rain'; })()) + '</p>' + svgP) +
      '<p class="tv-hr-k">Wind, mph</p><div class="tv-hr-row tv-hr-w">' + d.map(function (x) { return '<span>' + esc(x.mph == null ? '\u2013' : x.mph < 3 ? 'Calm' : (x.dir ? x.dir + ' ' : '') + x.mph) + '</span>'; }).join('') + '</div>' +
      '</div>' +
      '<div class="tv-hours-list"><div><b>Hour</b><b>Sky</b><b>Temp</b><b>Feels like</b><b>Precip.</b><b>Wind, mph</b></div>' +
      d.map(function (x, i) {
        var wind = x.mph == null ? '–' : x.mph < 3 ? 'Calm' : [x.dir, x.mph].join(' ');
        var chance = hs[i].probabilityOfPrecipitation && hs[i].probabilityOfPrecipitation.value;
        return '<div><strong>' + esc(hrName(x, i)) + '</strong><span aria-label="' + esc(x.sf) + '">' +
          (typeof wxColor === 'function' ? wxColor(x.sf, x.night, x.pp) : esc(x.sf)) + '</span>' +
          '<strong style="color:' + tcol(x.t) + '">' + x.t + '°</strong><span>' + (x.fl == null ? '–' : x.fl + '°') + '</span>' +
          '<span>' + (chance == null ? '–' : x.pp + '%') + '</span><span>' + esc(wind) + '</span></div>';
      }).join('') + '</div>' +
      (typeof _secStamp !== 'undefined' && _secStamp.hourly ? stamp('National Weather Service hourly forecast, issued ' + clock(_secStamp.hourly.ts) + (d[0].obs ? '. Now: the latest observation' : '') + (fls ? '. Feels like: wind chill or heat index.' : '')) : '');
  }

  /* ---- Snow and cold ---- */
  function vt(s) { var m = /^([^\/]+)\/P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(String(s || '')); if (!m) return null; var a = Date.parse(m[1]); return [a, a + ((+m[2] || 0) * 24 + (+m[3] || 0)) * 36e5 + (+m[4] || 0) * 6e4]; }
  function total(ser, a, b) {   // inches over [a, b), from a grid series in mm (NWS grid units), each block counted for its share of the window
    if (!ser || !ser.values) return null; var s = 0, any = false, u = ser.uom || '';
    ser.values.forEach(function (v) { if (v.value == null) return; var w = vt(v.validTime); if (!w) return; var lo = Math.max(a, w[0]), hi = Math.min(b, w[1]); if (hi <= lo) return; any = true; s += v.value * (hi - lo) / (w[1] - w[0]); });
    if (!any) return null; return /cm$/.test(u) ? s / 2.54 : /:m$/.test(u) ? s / 0.0254 : s / 25.4;
  }
  function inch(v) { return v == null ? '' : v < 0.05 ? 'None' : v < 0.1 ? 'A trace' : v < 1 ? v.toFixed(1) + ' in' : (Math.round(v * 10) / 10).toFixed(1) + ' in'; }
  function snowWhen() {   // when the snow comes and goes, from the hourly forecast
    var hs = hours(36), is = function (p) { return /snow|flurr/i.test(p.shortForecast || '') && pop(p) >= 30; }, at = function (p) { return Date.parse(p.startTime); };
    var fmt = function (t) { return evWhen(t); };   // v3.156.0: "11 PM tonight", not "Thu 11 PM" on a Thursday
    if (!hs.length) return '';
    if (is(hs[0])) { var e = 0; while (e + 1 < hs.length && is(hs[e + 1])) e++; return e + 1 < hs.length ? 'Snow now, likely ending around ' + fmt(at(hs[e + 1])) : 'Snow now, through the next day and a half'; }
    for (var i = 1; i < hs.length; i++) if (is(hs[i])) return 'Snow ' + (pop(hs[i]) >= 60 ? 'likely' : 'possible') + ' from ' + fmt(at(hs[i]));   // v3.158.0: the NWS's words for the chance
    return '';
  }
  /* ════ v3.153.0: events ════
     The finder reads, for the place, the NWS hourly forecast (chance and wording by hour, temperature) and the NWS grid it is
     made from (snow, ice and liquid amounts in 6-hour blocks out to 7 days, and the weather type by hour), with the alerts.
     An hour is wet when the chance is 25% or more and something falls, or the grid puts an amount in it. Wet hours with gaps
     of 3 hours or less are one episode; an episode counts as an event with 0.5 in of snow, any ice, a quarter inch of
     liquid, or a winter alert over it. The event's window is snapped to the grid's 6-hour blocks, so the totals on the
     timeline and on the snow map are the same numbers. Phases: outlook (starts more than 48 hours out), coming (12 to 48),
     imminent (under 12), ongoing, after (up to 12 hours past its end). Nothing here is a model: it is the NWS forecast. */
  var EVT = { dirty: true, at: 0, list: [], cur: null };
  var WXT = { snow: 'snow', snow_showers: 'snow', blowing_snow: 'snow', freezing_rain: 'ice', freezing_drizzle: 'ice', freezing_spray: 'ice', sleet: 'mix', ice_pellets: 'mix', rain: 'rain', rain_showers: 'rain', drizzle: 'rain', thunderstorms: 'thunder' };
  function typeAt(t, p) {   // what falls in the hour at t: the grid's weather, else the hourly forecast's words
    var g = EX.grid, kinds = {};
    ((g && g.wx && g.wx.values) || []).some(function (v) { var w = vt(v.validTime); if (!w || t < w[0] || t >= w[1]) return false;
      (v.value || []).forEach(function (x) { if (x && WXT[x.weather] && x.coverage !== 'slight_chance') kinds[WXT[x.weather]] = 1; }); return true; });
    if (!Object.keys(kinds).length && p) { var sf = String(p.shortForecast || ''); if (/freezing (rain|drizzle|spray)/i.test(sf)) kinds.ice = 1; if (/sleet|wintry/i.test(sf)) kinds.mix = 1; if (/snow|flurr/i.test(sf)) kinds.snow = 1; if (/rain|shower|drizzle/i.test(sf) && !/snow shower/i.test(sf)) kinds.rain = 1; if (/thunder|t-storm/i.test(sf)) kinds.thunder = 1; }
    if (kinds.ice) return 'ice'; if (kinds.mix || (kinds.snow && kinds.rain)) return 'mix'; if (kinds.snow) return 'snow'; if (kinds.thunder) return 'thunder'; if (kinds.rain) return 'rain'; return '';
  }
  function blockEdges(ser, a, b) {   // [a, b] widened to the edges of the grid blocks it touches
    var A = a, B = b; ((ser && ser.values) || []).forEach(function (v) { var w = vt(v.validTime); if (!w || w[1] <= a || w[0] >= b) return; if (w[0] < A) A = w[0]; if (w[1] > B) B = w[1]; }); return [A, B];
  }
  var TYPE_WORD = { snow: 'Snow', ice: 'Freezing rain', mix: 'Wintry mix', rain: 'Rain', thunder: 'Storms' };
  /* Every hour of the NWS hourly forecast, with the grid's 6-hour amounts shared out among the hours of the block where
     something falls (weighted by the hour's chance), not evenly: so the snow starts when the forecast says it starts, not at
     the edge of its block. A block whose hours all read dry is shared evenly. */
  var SHARE = { sn: { snow: 1, mix: 1, ice: 0.5 }, ic: { ice: 1, mix: 1 }, q: { snow: 1, mix: 1, ice: 1, rain: 1, thunder: 1 } };
  function hourRows() {
    var hp = typeof _hourlyPeriods !== 'undefined' && _hourlyPeriods ? _hourlyPeriods : [], g = EX.grid;
    var H = hp.map(function (p) { var t = Date.parse(p.startTime), ty = typeAt(t + 1, p); return { t: t, e: t + 36e5, pp: pop(p), ty: ty, tf: tF(p), sn: 0, ic: 0, q: 0, p: p }; });
    var share = function (ser, key) {
      if (!ser || !ser.values) return;
      ser.values.forEach(function (v) {
        var w = vt(v.validTime); if (!w || !v.value) return; var amt = total(ser, w[0], w[1]); if (!amt) return;
        var inB = H.filter(function (h) { return h.t >= w[0] && h.t < w[1]; }); if (!inB.length) return;
        var wt = inB.map(function (h) { return h.ty && SHARE[key][h.ty] ? Math.max(h.pp, 10) * SHARE[key][h.ty] : 0; }), sum = wt.reduce(function (a, b) { return a + b; }, 0);
        var part = amt * Math.min(1, inB.length / ((w[1] - w[0]) / 36e5));   // a block that began before the forecast's first hour keeps only the part still to come
        inB.forEach(function (h, i) { h[key] += sum ? part * wt[i] / sum : part / inB.length; });
      });
    };
    if (g) { share(g.snow, 'sn'); share(g.ice, 'ic'); share(g.qpf, 'q'); }
    H.forEach(function (h) { if (!h.ty) h.ty = h.sn >= 0.02 ? 'snow' : h.ic > 0 ? 'ice' : h.q >= 0.01 ? 'rain' : ''; h.wet = (h.pp >= 25 && !!h.ty) || h.sn >= 0.05 || h.ic > 0.001 || h.q >= 0.01; });
    return H;
  }
  function findEvents() {
    var g = EX.grid, now = Date.now();
    var H = hourRows().filter(function (h) { return h.e > now - 12 * 36e5; });
    var eps = [], cur = null;
    H.forEach(function (h) { if (!h.wet) return; if (cur && h.t - cur.hrs[cur.hrs.length - 1].e <= 3 * 36e5) cur.hrs.push(h); else eps.push(cur = { hrs: [h] }); });
    var out = eps.map(function (ep) {
      var hs = ep.hrs, a = hs[0].t, b = hs[hs.length - 1].e, W = g ? blockEdges(g.snow, a, b) : [a, b];
      var sn = g ? total(g.snow, W[0], W[1]) : null, ic = g ? total(g.ice, W[0], W[1]) : null, q = g ? total(g.qpf, W[0], W[1]) : null;
      var by = {}; hs.forEach(function (h) { if (h.ty) by[h.ty] = (by[h.ty] || 0) + 1; });
      var al = S.alerts.filter(function (x) { var o = x.onset, e = x.ends; return (rainFlood(x.event) || /Winter|Blizzard|Ice Storm|Snow Squall|Lake Effect|Freezing Rain|Winter Weather/.test(x.event || '')) && (!o || o < b + 6 * 36e5) && (!e || e > a); })[0] || null;
      var kind = (ic || 0) >= 0.01 ? (sn >= 0.5 ? 'mix' : 'ice') : (sn || 0) >= 0.5 || (by.snow && !by.rain && (sn || 0) >= 0.1) ? (by.rain || by.mix ? 'mix' : 'snow') : (by.thunder ? 'thunder' : by.mix && (sn || 0) >= 0.1 ? 'mix' : by.snow && !by.rain ? 'snow' : 'rain');   // v3.157.0: a mix with no snow to speak of is rain
      var big = (sn || 0) >= 0.5 || (ic || 0) >= 0.01 || (q || 0) >= 0.25 || !!al;
      var rate = function (h) { return kind === 'rain' || kind === 'thunder' ? h.q : h.sn; }, mx = Math.max.apply(null, hs.map(rate).concat([0]));
      var pk = mx > 0 ? hs.filter(function (h) { return rate(h) >= mx * 0.6; }) : [], pkA = pk.length ? pk[0].t : null, pkB = pk.length ? pk[pk.length - 1].e : null;
      var runs = []; hs.forEach(function (h) { var ty = h.ty || 'rain'; if (runs.length && runs[runs.length - 1].ty === ty && h.t - runs[runs.length - 1].b <= 3 * 36e5) runs[runs.length - 1].b = h.e; else runs.push({ ty: ty, a: h.t, b: h.e }); });
      var phase = now < a - 48 * 36e5 ? 'outlook' : now < a - 12 * 36e5 ? 'coming' : now < a ? 'imminent' : now < b ? 'ongoing' : 'after';
      return { a: a, b: b, W: W, sn: sn, ic: ic, q: q, kind: kind, big: big, al: al, pk: [pkA, pkB], mx: mx, runs: runs, phase: phase, hrs: hs, maxPop: Math.max.apply(null, hs.map(function (h) { return h.pp; })),
               commutes: commutes(a, b), score: (sn || 0) * 2 + (ic || 0) * 40 + (q || 0) * 2 + (al ? 3 : 0) };
    }).filter(function (ev) { return ev.big && ev.b > now - 12 * 36e5; });
    return out;
  }
  function commutes(a, b) {   // weekday rush hours (6 to 9 AM, 3 to 6 PM, local) inside [a, b]
    var out = [], t = Math.floor(a / 36e5) * 36e5;
    for (; t < b; t += 36e5) {
      var h = +new Date(t).toLocaleString('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: tz() }), wd = new Date(t).toLocaleString('en-US', { weekday: 'short', timeZone: tz() });
      if (/Sat|Sun/.test(wd)) continue; var k = h >= 6 && h < 9 ? 'morning' : h >= 15 && h < 18 ? 'evening' : ''; if (!k) continue;
      var d = evDay(t), lab = d === 'today' ? 'this ' + k + '\u2019s commute' : d === 'tomorrow' ? 'tomorrow ' + k + '\u2019s commute' : d + ' ' + k + '\u2019s commute';   // v3.157.0: "this evening's", not "Thursday evening" on a Thursday
      lab = lab.replace(/^tomorrow (morning|evening)/, 'tomorrow $1'); if (out.indexOf(lab) < 0) out.push(lab);
    }
    return out;
  }
  function eventSpread() { var e = event(); if (e && e.phase !== 'after') spreadFor(e); }
  function event() {   // the event that leads the show: the first within 72 hours (ongoing or just over first), else the biggest in the week
    if (EVT.dirty || Date.now() - EVT.at > 5 * MIN) { try { EVT.list = findEvents(); } catch (e) { console.warn('[TV] events: ' + e.message); EVT.list = []; } EVT.dirty = false; EVT.at = Date.now(); }
    if (CFG.evt) return CFG.evt;   // tests
    var now = Date.now(), L = EVT.list, soon = L.filter(function (e) { return e.a < now + 72 * 36e5; });
    return soon[0] || L.slice().sort(function (x, y) { return y.score - x.score; })[0] || null;
  }
  function evWinter(e) { return e && /snow|ice|mix/.test(e.kind); }
  function evName(e) {
    if (!e) return ''; if (e.al && /Warning|Watch|Advisory/.test(e.al.event || '')) return e.al.event;
    return e.kind === 'snow' && (e.sn || 0) >= 6 ? 'Winter storm' : evWord(e);   // v3.156.0: the same word the lines under it use
  }
  function evAmount(e) {   // the headline amount, as the NWS forecast has it
    if (!e) return ''; var r1 = function (v) { return Math.round(v * 10) / 10; };
    if (e.kind === 'ice' || ((e.ic || 0) >= 0.01 && (e.sn || 0) < 0.5)) return (e.ic || 0).toFixed(2) + ' in of ice';
    if (e.kind === 'mix' && (e.sn || 0) < 0.5 && (e.ic || 0) < 0.01 && e.q != null) return ((e.sn || 0) >= 0.1 ? r1(e.sn) + ' in of snow and ' + e.q.toFixed(2) + ' in of water in all' : e.q.toFixed(2) + ' in of rain and melted snow');
    if (evWinter(e)) return e.sn == null ? '' : (e.sn < 0.1 ? 'a trace of snow' : 'about ' + r1(e.sn) + (r1(e.sn) === 1 ? ' inch' : ' inches') + ' of snow') + ((e.ic || 0) >= 0.01 ? ' and ' + e.ic.toFixed(2) + ' in of ice' : '') + (e.kind === 'mix' && e.q != null && e.q >= 0.1 ? ', ' + e.q.toFixed(2) + ' in of water in all' : '');
    return e.q == null ? '' : e.q.toFixed(2) + ' in of rain';   // v3.156.0: a figure to the hundredth is not 'about'
  }
  function ymd(t) { return locDTF({ year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t)); }
  /* v3.156.0: one way of saying when, everywhere: today, tomorrow, the weekday, and "next Thursday" for the same weekday as today a
     week on (the grid reaches seven days, so no day needs a date). Past that, the date. */
  function farOff(t) { return false; }   // kept for the callers' dated argument; no sentence needs dates now
  function evDay(t) {   // v3.157.0: the weekday out to a week (a span reads forward, "Tuesday through early Thursday"); the date past that
    var k = ymd(t); if (k === ymd(Date.now())) return 'today'; if (k === ymd(Date.now() + 864e5)) return 'tomorrow';
    var days = Math.round((Date.parse(k) - Date.parse(ymd(Date.now()))) / 864e5);
    return days >= 8 ? locDTF({ weekday: 'long', month: 'short', day: 'numeric' }).format(new Date(t)) : locDTF({ weekday: 'long' }).format(new Date(t));
  }
  function evClock(t) { var c = new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz() }).replace(':00', ''); return c === '12 AM' ? 'midnight' : c === '12 PM' ? 'noon' : c; }
  function evWhen(t, dated) {   // "3 AM today", "6 AM Tuesday", "6 AM Thursday, Dec 24"; midnight belongs to the night before ("midnight Tuesday night")
    var c = evClock(t), mid = c === 'midnight', d = evDay(mid ? t - 36e5 : t, dated), h = +new Date(t).toLocaleString('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: tz() });
    if (d === 'today') return mid ? 'midnight tonight' : c + (h >= 18 ? ' tonight' : h < 5 ? ' overnight' : ' today');   // v3.187.1: 5 PM is "5 PM today"; nobody says "5 PM tonight"
    if (d === 'tomorrow') return mid ? 'midnight tomorrow night' : h < 5 ? c + ' tonight' : c + ' tomorrow';
    return mid ? 'midnight ' + d.replace(/(,|$)/, ' night$1') : c + ' ' + d;
  }
  /* v3.157.0: a span is said the way a forecaster says it. Inside a day and a half, by the clock ("11 PM tonight to 9 AM tomorrow");
     beyond, by parts of the day ("Tuesday morning through early Thursday"), since the hour is not known that far out. */
  function evSpan(a, b) {
    if (a - Date.now() > 30 * 36e5) return partSpan(a, b, 'through');
    return clockSpan(a, b);
  }
  function endPhrase(b) {   // where a stretch ends: "early Thursday" for the small hours and early morning, else the part of the day
    var h = +new Date(b).toLocaleString('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: tz() });
    if (h >= 1 && h <= 8) { var d = evDay(b); return d === 'today' ? 'early this morning' : d === 'tomorrow' ? 'early tomorrow' : 'early ' + d; }
    return dayPhrase(b - 1);
  }
  function partSpan(a, b, conn) {
    var pa = dayPhrase(a), pb = endPhrase(b);
    if (pa === pb) return pa;
    if (/^early /.test(pb)) return pa + ' ' + conn + ' ' + pb;
    return joinParts(pa, pb, conn);
  }
  function clockSpan(a, b) {   // "6 AM to 6 PM Tuesday", "11 PM tonight to 9 AM tomorrow"
    var dated = false, wb = evWhen(b, dated);
    var wa0 = evWhen(a, dated), nightBoth = / tonight$/.test(wa0) && / tonight$/.test(wb);   // v3.187.1: "7 PM to 4 AM tonight", not "7 PM tonight to 4 AM tonight" (the night runs past midnight)
    if ((ymd(a) === ymd(b) || nightBoth) && evClock(b) !== 'midnight' && wb.indexOf(evClock(b) + ' ') === 0) { var wa = wa0; if (wa.slice(evClock(a).length) === wb.slice(evClock(b).length)) return evClock(a) + ' to ' + wb; }
    return evWhen(a, dated) + ' to ' + wb;
  }
  function leadUnder(title, line) {   // v3.156.0: a lead does not open with the word its title already says ("Storms and rain" over "Storms and rain, 6 AM Tuesday...")
    var t = String(title || ''); if (t && line.indexOf(t + ', ') === 0) { var r = line.slice(t.length + 2); return r.charAt(0).toUpperCase() + r.slice(1); } return line;
  }
  /* v3.157.0: how soon a storm is decides where it goes in the show. 'lead': under way, ended in the last 6 hours, starting
     within 24 hours (48 for a big one: 4 in of snow, 0.1 in of ice, an inch of rain), or under an alert; it opens the show. 'soon': within 3 days; the opener leads with tonight and tomorrow
     and gives it one line, and its card and the models come after The week ahead. 'far': beyond that; the opener leaves it to
     The week ahead, and its card and the models follow it there. */
  function evTier(e) {
    if (!e) return ''; var now = Date.now();
    var big = (e.sn || 0) >= 4 || (e.ic || 0) >= 0.1 || (!evWinter(e) && (e.q || 0) >= 1);   // a storm worth leading with a day early
    if (e.phase === 'ongoing' || e.phase === 'after' || e.al || e.a - now <= 24 * 36e5 || (big && e.a - now <= 48 * 36e5)) return 'lead';
    return e.a - now <= 72 * 36e5 ? 'soon' : 'far';
  }
  function evWord(e) { return e.kind === 'thunder' ? 'Storms and rain' : TYPE_WORD[e.kind] || 'Rain'; }   // what falls, one word for it everywhere
  function pkPhrase(e) {   // the heaviest stretch: by the clock when near, else the parts of the days; not said when it is over 12 hours (then it is not a peak)
    var a = e.pk[0], b = e.pk[1]; if (!a || !b || b - a > 12 * 36e5) return '';
    if (a - Date.now() <= 30 * 36e5 && b - a <= 12 * 36e5) return clockSpan(a, b);
    return partSpan(a, b, 'into');
  }
  function joinParts(pa, pb, conn) {   // "Tuesday night into Wednesday afternoon"; "Saturday morning into the afternoon"; "tonight into tomorrow morning"
    conn = conn || 'into'; if (pa === pb) return pa;
    var day = function (x) { return /^(late )?tonight$/.test(x) ? 'today' : x.replace(/^early /, '').replace(/^this /, 'today ').replace(/ (morning|afternoon|evening|night)$/, ''); };
    var part = function (x) { return /^(late )?tonight$/.test(x) ? 'night' : /^early /.test(x) ? 'morning' : (x.match(/(morning|afternoon|evening|night)$/) || [''])[0]; };
    return conn === 'into' && day(pa) === day(pb) && part(pb) ? pa + ' into the ' + part(pb) : pa + ' ' + conn + ' ' + pb;   // a span says both ends whole: "Sunday morning through Sunday night"
  }
  function evAmtHead(e) {   // the amount for a headline, rounded as a forecaster says it; the exact figure goes in the line under it
    if (!e) return ''; var win = evWinter(e);
    if (e.kind === 'ice' || (e.kind === 'mix' && (e.sn || 0) < 0.5) || ((e.ic || 0) >= 0.01 && !win)) return evAmount(e);
    if (win) { var sn = e.sn; if (sn == null) return ''; var t = (sn < 0.1 ? 'a trace of snow' : sn < 3 ? 'about ' + (Math.round(sn * 10) / 10) + (Math.round(sn * 10) === 10 ? ' inch' : ' inches') : 'around ' + Math.round(sn) + ' inches') + (e.kind === 'mix' && sn >= 0.1 ? ' of snow' : '');
      return t + ((e.ic || 0) >= 0.01 ? ' and ' + e.ic.toFixed(2) + ' in of ice' : ''); }
    var q = e.q; if (q == null) return '';
    return q < 0.1 ? 'under a tenth of an inch' : q < 0.95 ? 'about ' + q.toFixed(1) + ' inch' : 'around ' + (Math.round(q * 2) / 2) + (Math.round(q * 2) === 2 ? ' inch' : ' inches');
  }
  function evLine(e) {   // the one sentence that says where the event stands; the amount is the NWS forecast's own figure
    if (!e) return ''; var w = evWord(e), amt = evAmount(e);
    var all = amt && !/ in all$/.test(amt) ? amt + ' in all' : amt;   // v3.178.1: a mix's amount ends "in of water in all" already; on 23 December 2026 the snow map's line ended "in all in all"
    if (e.phase === 'ongoing' && e.b - Date.now() > 36 * 36e5) return w + ' on and off through ' + dayPhrase(e.b - 1) + (amt ? '; ' + all : '');   // v3.157.0: a wet spell of days
    if (e.phase === 'ongoing') { var n = evNow(e), endAt = n.cur && n.gap ? n.cur.b : e.b;   // v3.177.0: the spell on now ends where its chance does; what follows a dry stretch is said as what it is
      if (!n.cur && n.nx && n.nx.a > Date.now()) return ongoingHead(e) + (amt ? '; ' + all : '');   // v3.180.0: nothing is falling in a dry stretch inside the event; the opening said so and this line said "now"
      return w + ' now' + (e.pk[1] && e.pk[1] > Date.now() && e.pk[1] < endAt ? ', heaviest until ' + evWhen(e.pk[1]) : '') + ', ending around ' + evWhen(endAt) + (n.cur && n.gap ? ', then ' + (n.nx.kind === n.cur.kind ? 'more ' : '') + spellWord(n.nx) + ' after ' + evClock(n.nx.a) : '') + (amt ? '; ' + all : ''); }
    if (e.phase === 'after') return w + ' ended around ' + evWhen(e.b) + (amt ? '; the forecast had ' + amt : '');
    return w + ', ' + evSpan(e.a, e.b) + (amt ? ': ' + amt : '') + (e.phase === 'outlook' ? '. An early forecast' : '');
  }

  /* ---- v3.153.0: The storm: the event's timeline at the place ----
     From before it starts to after it ends, by the hour: the temperature (with the freezing line), what falls and how
     likely (a ribbon, its strength the chance), how much each hour adds (bars, with each 6-hour block's total over it), the
     heaviest stretch, the weekday commutes, and now. Beside it the totals for the event's window, its times, the alert and
     the winter severity index. All of it the NWS forecast (hourly and its grid); nothing from a model. */
  var TL_COL = { snow: '#DCEBFA', ice: '#E98AD8', mix: '#B79CF2', rain: '#4FA3E8', thunder: '#F2C04E' };
  function dayPhrase(t, dated) {   // "tonight", "tomorrow morning", "Thursday night", "late tonight", "early Sunday"
    var h = +new Date(t).toLocaleString('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: tz() });
    if (h >= 1 && h < 5) { var dd = evDay(t), db = evDay(t - 6 * 36e5); return db === 'today' ? 'late tonight' : 'early ' + dd; }   // v3.157.0: 4 AM Sunday is "early Sunday", not "Saturday night"
    var night = h >= 21 || h < 5, base = night && h < 5 ? t - 6 * 36e5 : t, d = evDay(base, dated);
    var part = night ? 'night' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening';
    if (d === 'today') return part === 'night' ? 'tonight' : 'this ' + part;
    if (d === 'tomorrow') return 'tomorrow ' + part;
    var c = d.indexOf(','); return c < 0 ? d + ' ' + part : d.slice(0, c) + ' ' + part + d.slice(c);
  }
  function segEvent(st) {
    var e = event(); if (!e) return false;
    var now = Date.now(), win = evWinter(e), amtKey = win ? 'sn' : 'q';
    var T0 = Math.floor((e.phase === 'ongoing' || e.phase === 'after' ? Math.max(e.a - 3 * 36e5, now - 12 * 36e5) : e.a - 6 * 36e5) / 36e5) * 36e5;
    var T1 = Math.max(T0 + 24 * 36e5, Math.ceil((e.b + 6 * 36e5) / 36e5) * 36e5); if (T1 - T0 > 72 * 36e5) T1 = T0 + 72 * 36e5;
    var hs = hourRows().filter(function (h) { return h.t >= T0 && h.t < T1; }); if (hs.length < 6) return false;
    layout('full');
    var g = EX.grid, upd = g && g.upd ? ', grid updated ' + clock(g.upd) : '';
    head(evName(e), 'National Weather Service hourly forecast and grid' + upd);
    lead(leadUnder(evName(e), evLine(e)));
    var W = 1300, X = function (t) { return 50 + (t - T0) / (T1 - T0) * (W - 70); }, cw = (W - 70) / ((T1 - T0) / 36e5);
    var tfs = hs.map(function (h) { return h.tf; }), tmin = Math.min.apply(null, tfs), tmax = Math.max.apply(null, tfs), lo = Math.min(tmin, win ? 30 : tmin) - 3, hi = Math.max(tmax, win ? 34 : tmax) + 3;
    var TY = function (v) { return 230 - (v - lo) / (hi - lo) * 150; };
    var amax = Math.max.apply(null, hs.map(function (h) { return h[amtKey]; }).concat([win ? 0.2 : 0.05])), BY = 520, BH = 150;
    var out = [];
    /* commutes and the heaviest stretch, under everything */
    hs.forEach(function (h) { var hh = +new Date(h.t).toLocaleString('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: tz() }), wd = new Date(h.t).toLocaleString('en-US', { weekday: 'short', timeZone: tz() });
      if (!/Sat|Sun/.test(wd) && ((hh >= 6 && hh < 9) || (hh >= 15 && hh < 18))) out.push('<rect class="tl-rush" x="' + X(h.t).toFixed(1) + '" y="40" width="' + cw.toFixed(1) + '" height="' + (BY + 4 - 40) + '"/>'); });
    var rushLab = {}; hs.forEach(function (h) { var hh = +new Date(h.t).toLocaleString('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: tz() }), wd = new Date(h.t).toLocaleString('en-US', { weekday: 'short', timeZone: tz() }), k = wd + (hh < 12 ? 'am' : 'pm');
      if (!/Sat|Sun/.test(wd) && (hh === 6 || hh === 15) && !rushLab[k]) { rushLab[k] = 1; out.push('<text class="tl-rush-t" x="' + (X(h.t) + 1.5 * cw).toFixed(1) + '" y="56" text-anchor="middle">' + (hh === 6 ? 'Morning' : 'Evening') + ' commute</text>'); } });
    if (e.pk[0]) out.push('<rect class="tl-peak" x="' + X(Math.max(T0, e.pk[0])).toFixed(1) + '" y="' + (BY - BH - 8) + '" width="' + (X(Math.min(T1, e.pk[1])) - X(Math.max(T0, e.pk[0]))).toFixed(1) + '" height="' + (BH + 8) + '"/>');
    /* days and hours */
    var step = (T1 - T0) / 36e5 > 40 ? 6 : 3;
    hs.forEach(function (h) { var hh = +new Date(h.t).toLocaleString('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: tz() }), x = X(h.t);
      if (hh === 0) out.push('<line class="tl-day" x1="' + x.toFixed(1) + '" x2="' + x.toFixed(1) + '" y1="0" y2="' + (BY + 40) + '"/><text class="tl-day-t" x="' + (x + 8).toFixed(1) + '" y="22">' + esc(locDTF({ weekday: 'long' }).format(new Date(h.t + 36e5))) + '</text>');
      if (hh % step === 0) out.push('<text class="tl-hr" x="' + (x).toFixed(1) + '" y="' + (BY + 34) + '" text-anchor="middle">' + esc(hr(h.t).replace(' ', '\u2009')) + '</text>');
    });
    if (+new Date(hs[0].t).toLocaleString('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: tz() }) !== 0) out.push('<text class="tl-day-t" x="58" y="22">' + esc(locDTF({ weekday: 'long' }).format(new Date(hs[0].t))) + '</text>');
    /* temperature, with 32 */
    if (lo < 32 && hi > 32) out.push('<line class="tl-32" x1="50" x2="' + (W - 20) + '" y1="' + TY(32).toFixed(1) + '" y2="' + TY(32).toFixed(1) + '"/><text class="tl-32-t" x="' + (W - 22) + '" y="' + (TY(32) - 8).toFixed(1) + '" text-anchor="end">32\u00B0</text>');
    var pth = hs.map(function (h, i) { return (i ? 'L' : 'M') + (X(h.t) + cw / 2).toFixed(1) + ' ' + TY(h.tf).toFixed(1); }).join(' ');
    out.push('<path class="tl-temp" d="' + pth + '" pathLength="1"/>');
    var hiH = hs.reduce(function (a, b) { return b.tf > a.tf ? b : a; }), loH = hs.reduce(function (a, b) { return b.tf < a.tf ? b : a; });
    [hiH, loH].forEach(function (h, k) { if (k && h === hiH) return; out.push('<text class="tl-temp-t" x="' + Math.max(90, X(h.t) + cw / 2).toFixed(1) + '" y="' + (TY(h.tf) + (k ? 30 : -12)).toFixed(1) + '" text-anchor="middle" fill="' + tcol(h.tf) + '">' + h.tf + '\u00B0</text>'); });
    /* what falls: the ribbon, its strength the chance; the words on each run */
    hs.forEach(function (h) { if (!h.wet && h.pp < 15) return; var c = TL_COL[h.ty] || TL_COL.rain;
      out.push('<rect class="tl-rib" x="' + X(h.t).toFixed(1) + '" y="270" width="' + (cw + 0.6).toFixed(1) + '" height="46" fill="' + c + '" fill-opacity="' + (0.18 + Math.min(1, h.pp / 100) * 0.82).toFixed(2) + '"/>'); });
    var runs = [], r = null; hs.forEach(function (h) { var on = (h.wet || h.pp >= 15) && h.ty; if (on && r && r.ty === h.ty) r.b = h.e; else if (on) runs.push(r = { ty: h.ty, a: h.t, b: h.e, pp: 0 }); else r = null; if (on) r.pp = Math.max(r.pp, h.pp); });
    runs.forEach(function (u) { var w = X(u.b) - X(u.a); if (w < 90) return; out.push('<text class="tl-rib-t" x="' + ((X(u.a) + X(u.b)) / 2).toFixed(1) + '" y="300" text-anchor="middle">' + esc((TYPE_WORD[u.ty] || 'Rain') + (w > 220 ? ', up to ' + u.pp + '%' : '')) + '</text>'); });
    /* how much each hour adds, and each block's total over it */
    hs.forEach(function (h) { var v = h[amtKey]; if (v < (win ? 0.01 : 0.002)) return; var bh = Math.max(3, v / amax * BH);
      out.push('<rect class="tl-bar" x="' + (X(h.t) + 1).toFixed(1) + '" y="' + (BY - bh).toFixed(1) + '" width="' + Math.max(2, cw - 2).toFixed(1) + '" height="' + bh.toFixed(1) + '" fill="' + (TL_COL[h.ty] || TL_COL.rain) + '"/>'); });
    var ser = g && (win ? g.snow : g.qpf), nowLeft = false;
    // Most offices issue amounts in 6-hour blocks. Some (Boston) issue them by the hour, and a label on every hour is a smear: add those up to the same 6 hours.
    var blocks = ((ser && ser.values) || []).map(function (v) { return vt(v.validTime); }).filter(function (w) { return w && w[1] > T0 && w[0] < T1; });
    if (blocks.some(function (w) { return w[1] - w[0] < 3 * 36e5; })) { blocks = []; for (var b6 = Math.floor(T0 / 216e5) * 216e5; b6 < T1; b6 += 216e5) blocks.push([b6, b6 + 216e5]); }
    blocks.forEach(function (w) { var amt = total(ser, w[0], w[1]); if (amt == null || amt < (win ? 0.1 : 0.01)) return;
      var x0 = X(Math.max(T0, w[0])), x1 = X(Math.min(T1, w[1])), mx = 0; hs.forEach(function (h) { if (h.t >= w[0] && h.t < w[1]) mx = Math.max(mx, h[amtKey]); });
      if (mx < (win ? 0.01 : 0.002)) return;   // v3.203.0: hours already gone have no bars, and their total ("6.5\u2033") stood over nothing
      var bx = (x0 + x1) / 2, nx = X(now); if (Math.abs(bx - nx) < 74) bx = bx >= nx || nx - 74 < x0 ? nx + 40 : nx - 40;   // and clear of the Now line, whose word it lay on
      if (Math.abs(bx - nx) < 74 && bx > nx) nowLeft = true;
      out.push('<text class="tl-blk" x="' + bx.toFixed(1) + '" y="' + (BY - Math.max(3, mx / amax * BH) - 12).toFixed(1) + '" text-anchor="middle">' + (win ? amt.toFixed(1) : amt.toFixed(2)) + '\u2033</text>'); });
    out.push('<line class="tl-base" x1="50" x2="' + (W - 20) + '" y1="' + BY + '" y2="' + BY + '"/>');
    /* the event's span, and now */
    out.push('<line class="tl-span" x1="' + X(Math.max(T0, e.a)).toFixed(1) + '" x2="' + X(Math.min(T1, e.b)).toFixed(1) + '" y1="252" y2="252"/>');
    if (now > T0 && now < T1) out.push('<line class="tl-now" x1="' + X(now).toFixed(1) + '" x2="' + X(now).toFixed(1) + '" y1="34" y2="' + (BY + 12) + '"/><text class="tl-now-t" x="' + (X(now) + (nowLeft ? -8 : 8)).toFixed(1) + '"' + (nowLeft ? ' text-anchor="end"' : '') + ' y="' + (BY - BH - 20) + '">Now</text>');
    var svg = '<svg class="tl-svg" viewBox="0 0 ' + W + ' ' + (BY + 44) + '" role="img" aria-label="' + esc(evLine(e)) + '">' + out.join('') + '</svg>';
    /* the facts beside it */
    var facts = [], r1 = function (v) { return Math.round(v * 10) / 10; };
    var win0 = 'National Weather Service forecast';   // v3.157.0: the storm's times are beside it; a second span (the grid's 6-hour window) only confused
    if (win && e.sn != null) facts.push('<div class="tl-total"><span class="tv-k">Snow, whole storm</span><span class="tl-big"><span data-count="' + r1(e.sn) + '" data-dec="1" data-unit="">' + r1(e.sn).toFixed(1) + '</span><small>in</small></span><span class="tv-n">' + esc(win0) + '</span></div>');
    else if (!win && e.q != null) facts.push('<div class="tl-total"><span class="tv-k">Rain, whole event</span><span class="tl-big"><span data-count="' + (Math.round(e.q * 100) / 100) + '" data-dec="2" data-unit="">' + e.q.toFixed(2) + '</span><small>in</small></span><span class="tv-n">' + esc(win0) + '</span></div>');
    if ((e.ic || 0) >= 0.01) facts.push(fact('Ice', e.ic.toFixed(2) + ' in', 'Freezing rain, glazing on surfaces'));
    if (win && e.q != null && e.sn >= 0.5) facts.push(fact('Melted down', e.q.toFixed(2) + ' in of water', e.sn > 0 && e.q > 0 ? 'About ' + Math.round(e.sn / e.q) + ' to 1 snow' : ''));
    var tt = [['Starts', e.a], ['Heaviest', e.pk[0] && e.pk[1] - e.pk[0] <= 12 * 36e5 ? e.pk[0] : 0], ['Ends', e.b]].filter(function (x) { return x[1]; });
    var dtd = farOff(e.a) || farOff(e.b), up = function (x) { return cap(x); };
    var pkDays = function () { return joinParts(dayPhrase(e.pk[0]), dayPhrase(e.pk[1] - 1), 'into'); };   // v3.156.0: a stretch across two days names both
    facts.push('<div class="tl-times">' + tt.map(function (x) { return '<div><span class="tv-k">' + x[0] + '</span><b>' + esc((x[0] === 'Heaviest' ? evClock(e.pk[0]) + '\u2013' + evClock(e.pk[1]) : evClock(x[1])).replace(/^./, function (c) { return c.toUpperCase(); })) + '</b><i>' + esc(up(x[0] === 'Heaviest' ? pkDays() : dayPhrase(x[0] === 'Ends' ? x[1] - 1 : x[1], dtd))) + '</i></div>'; }).join('') + '</div>');
    if (e.al) facts.push(fact(e.al.event, esc(until(e.al) || 'In effect'), e.al.area ? clip(e.al.area, 70) : ''));
    if (win && e.a - Date.now() < 72 * 36e5 && EX.wssi && EX.wssi.d13 && EX.wssi.d13 !== 'none') facts.push(fact('Winter Storm Severity', esc(EX.wssi.d13), 'WPC, days 1 to 3'));
    if (e.commutes.length && /coming|imminent|ongoing/.test(e.phase)) facts.push(fact('Commutes in it', '<span class="tv-p">' + esc(cap(andList(e.commutes.slice(0, 2)))) + '</span>'));
    st.innerHTML = '<div class="tl"><div class="tl-chart">' + svg + '<p class="tl-key"><i style="background:' + TL_COL.snow + '"></i>Snow <i style="background:' + TL_COL.mix + '"></i>Mix <i style="background:' + TL_COL.ice + '"></i>Freezing rain <i style="background:' + TL_COL.rain + '"></i>Rain' +
      '<span>Ribbon: the chance by hour. Bars: ' + (win ? 'snow' : 'rain') + ' each hour adds, with each 6-hour total. Shaded: the heaviest stretch and the commutes.</span></p></div><div class="tl-facts">' + facts.join('') + '</div></div>' +
      stamp('National Weather Service hourly forecast and grid' + upd + '. Each 6-hour grid amount is shared among the hours the forecast has it falling.');
  }

  function segWinter(st) {
    layout('full'); head('Snow and cold', 'National Weather Service snow forecast, wind chill and winter alerts');
    var now = Date.now(), g = EX.grid, s24 = g ? total(g.snow, now, now + 24 * 36e5) : null, s48 = g ? total(g.snow, now, now + 48 * 36e5) : null, s72 = g ? total(g.snow, now, now + 72 * 36e5) : null, ice = g ? total(g.ice, now, now + 72 * 36e5) : null;
    var bars = [], DAY = 6 * 36e5, t0 = Math.floor(now / DAY) * DAY;
    if (g) for (var k = 0; k < 12; k++) bars.push({ a: t0 + k * DAY, v: total(g.snow, Math.max(now, t0 + k * DAY), t0 + (k + 1) * DAY) || 0 });
    var mx = Math.max.apply(null, [1].concat(bars.map(function (b) { return b.v; })));
    var al = S.alerts.filter(function (a) { return WINTER_RE.test(a.event || ''); })[0], c = coldest(), o = typeof _nowObs !== 'undefined' ? _nowObs : null, when = snowWhen();
    var evE = event(); if (!(evE && evWinter(evE) && evE.phase !== 'after' && evE.sn != null && evE.sn >= 0.1)) evE = null;   // v3.153.0
    var facts = [];
    /* v3.185.0: with under half an inch on the way and no ice, the cold is the story: the wind chill is the big figure and the snow a line under it */
    var cold = !evE && !al && c && c.wc <= 0 && !(s48 != null && s48 >= 0.5) && !(ice != null && ice >= 0.01);
    if (cold) head('The cold', 'Wind chill by the National Weather Service formula, from its hourly forecast');
    if (al) facts.push(fact(al.event, esc(until(al) || 'In effect'), al.area ? clip(al.area, 90) : ''));
    lead(cold ? 'Wind chill ' + (c.wc === 0 ? 'near zero' : c.wc + '\u00B0') + (c.t <= Date.now() ? ' now' : ' by ' + evWhen(c.t)) + (when ? '. ' + when : '') : when || (c ? 'Coldest wind chill in the next 24 hours: ' + c.wc + '\u00B0, ' + nowOr(c.t) : ''));
    if (o && o.tempF != null) facts.push(fact('Wind chill now', (o.feels != null && o.feels < o.tempF ? o.feels : o.tempF) + '°', o.feels != null && o.feels < o.tempF ? 'Air ' + o.tempF + '°' : 'The air temperature: too little wind for a wind chill'));
    if (c && !cold) facts.push(fact('Coldest wind chill, next 24 hours', c.wc + '°', nowOr(c.t).replace(/^./, function (x) { return x.toUpperCase(); })));
    if (cold && s48 != null) facts.push(fact('Snow, next 48 hours', s48 >= 0.1 ? esc(inch(s48)) : 'None', s48 >= 0.1 ? (when || 'A dusting') : ''));
    if (ice != null && ice >= 0.01) facts.push(fact('Ice, next 72 hours', ice.toFixed(2) + ' in'));
    if (EX.wssi && EX.wssi.d13) facts.push(fact('Winter Storm Severity, days 1 to 3', esc(EX.wssi.d13 === 'none' ? 'No impacts expected' : EX.wssi.d13), 'WPC Winter Storm Severity Index'));
    var coldL = cold ? '<p class="tv-win-k">Coldest wind chill, next 24 hours</p><p class="tv-win-big" style="color:' + tcol(c.wc) + '">' + c.wc + '\u00B0</p><p class="tv-win-sub">' + esc(cap(nowOr(c.t))) + '</p>' +
      (function () { var hs = hours(24), wcs = hs.map(function (p) { var w = typeof windChillF === 'function' ? windChillF(tF(p), mphOf(p)) : null; return { t: Date.parse(p.startTime), v: w == null ? tF(p) : Math.round(w) }; }).filter(function (x, i) { return i % 3 === 0; });
        if (wcs.length < 4) return ''; var lo = Math.min.apply(null, wcs.map(function (x) { return x.v; })), hi = Math.max.apply(null, wcs.map(function (x) { return x.v; })), span = Math.max(6, hi - lo);
        return '<div class="tv-win-bars">' + wcs.map(function (x, k) { return '<span><b>' + x.v + '\u00B0</b><i style="height:' + (12 + (x.v - lo) / span * 80).toFixed(1) + '%;background:' + tcol(x.v) + '"></i><em>' + (k % 2 ? '' : esc(evClock(x.t))) + '</em></span>'; }).join('') + '</div><p class="tv-win-k">Wind chill every three hours</p>'; })() : '';
    st.innerHTML = '<div class="tv-win"><div class="tv-win-l">' +
      (cold ? coldL : g ? (evE ? '<p class="tv-win-k">Snow, the whole storm (' + esc(evSpan(evE.a, evE.b)) + ')</p><p class="tv-win-big"><span data-count="' + (Math.round(evE.sn * 10) / 10) + '" data-dec="1" data-unit=" in">' + esc(inch(evE.sn)) + '</span></p>'
               : '<p class="tv-win-k">Snow expected, next 48 hours</p><p class="tv-win-big">' + (s48 != null && s48 >= 0.1 ? '<span data-count="' + (Math.round(s48 * 10) / 10) + '" data-dec="1" data-unit=" in">' + esc(inch(s48)) + '</span>' : esc(inch(s48))) + '</p>') +
           '<p class="tv-win-sub">Next 24 hours: ' + esc((inch(s24) || '\u2013').toLowerCase()) + ' \u00B7 next 72 hours: ' + esc((inch(s72) || '\u2013').toLowerCase()) + '</p>' +
           '<div class="tv-win-bars">' + bars.map(function (b, k) { var h = b.v / mx * 100; return '<span><b>' + (b.v >= 0.05 ? b.v.toFixed(1) : '') + '</b><i style="height:' + (b.v >= 0.05 ? Math.max(4, h) : 0).toFixed(1) + '%"></i><em>' + (k % 2 ? '' : esc(locDTF({ weekday: 'short', hour: 'numeric' }).format(new Date(b.a)))) + '</em></span>'; }).join('') + '</div>' +
           '<p class="tv-win-k">Snow in each six hours, inches</p>'
         : '<p class="tv-win-k">Snow expected</p><p class="tv-win-big tv-p">The National Weather Service grid did not load; the snow totals are left out rather than guessed.</p>') +
      '</div><div class="tv-win-r">' + facts.join('') + '</div></div>' +
      stamp('Snow and ice: National Weather Service grid forecast' + (g && g.at ? ', read ' + clock(g.at) : '') + '. Wind chill by the NWS formula from the hourly forecast.');
  }

  /* ---- Storm chances: the SPC map, with the risk here and any watch ---- */
  function segStorms(st, r) {
    var p = segReg('tstm'), rows = [], sp = EX.spc || [];
    if (sp[0]) lead('Today: ' + sp[0].words + (sp[1] ? '. Tomorrow: ' + sp[1].words.charAt(0).toLowerCase() + sp[1].words.slice(1) : ''));
    rows.push(['Today here', sp[0] ? sp[0].words : 'The outlook did not load']);
    if (sp[1]) rows.push(['Tomorrow here', sp[1].words]);
    S.alerts.filter(function (a) { return /Watch$/.test(a.event || ''); }).slice(0, 2).forEach(function (a) { rows.push([a.event, until(a) || 'In effect']); });
    rows.push(['Rain and snow', nextPrecip()]);
    railNotes(r, rows);
    return p;
  }

  /* ---- Radar Pro on storm days: velocity, and a slice through the strongest storm ---- */
  function radarPro(st, r, opts, title, sub, notes) {
    if (typeof HRMAP === 'undefined' || !$('hrMap-radar')) return false;
    var card = $('hrMap-radar'); st.appendChild(card);
    if (!warmed(S.cur ? S.cur.id : 'xsec')) { HRMAP.pick('radar', Object.assign(radarWant(S.cur ? S.cur.id : 'xsec'), opts)); HRMAP.show('radar'); }
    railNotes(r, notes);
    var my = S.seq;
    return waitFor(function () { return drawn(card); }, 30000).then(function () { if (my === S.seq) head(title, sub); return card; });
  }
  function warnNotes() { return S.alerts.filter(function (a) { return /Warning$/.test(a.event || ''); }).slice(0, 2).map(function (a) { return [a.event, until(a) || 'In effect']; }); }
  function segVelocity(st, r) {
    var p = radarPro(st, r, { base: 'vel' }, 'Velocity', 'Radar Pro, lowest beam: wind toward the radar in green, away in red',
      warnNotes().concat([['Reading it', 'Green moves toward the radar. Red moves away. Adjacent colors alone cannot confirm rotation.']]));
    if (!p) return false;
    var my = S.seq;
    return p.then(function (card) { if (my === S.seq) return mapPlayback('radar', card, r); });
  }
  /* v3.184.0: is there a storm to slice? Asked before the screen is put up, of the mosaic TV already has: a patch of 45 dBZ within about 60 miles
     (wind farms are off that picture). A link to the screen (&seg=xsec) opens it whatever the answer. */
  function xsWorth() {
    if (CFG.seg === 'xsec') return true;
    if (typeof HRMAP === 'undefined' || !HRMAP.tvStrong) return true;
    return HRMAP.tvStrong(45).then(function (n) { return n == null || n >= 6; }, function () { return true; });   // no answer: the slice decides for itself
  }
  function segXsec(st, r) {
    var la = +currentLat, lo = +currentLon, my = S.seq, pinned = CFG.seg === 'xsec';
    var p = radarPro(st, r, {}, 'Radar cross-section', 'Radar Pro cross-section through the strongest echo near ' + city(), []);
    if (!p) return false;
    layout('full'); st.classList.add('tv-xs');   // the map and the slice side by side, the facts under them
    return p.then(function () { return HRMAP.strongest('radar', la, lo, 75, CFG.xsmin); }).then(function (c) {
      if (my !== S.seq) return false;
      if (!c) return false;   // no storm worth slicing within 75 miles: on to the next
      head('Radar cross-section', 'A vertical slice through the strongest nearby echo');
      var ready = HRMAP.xsSet('radar', c.a, c.b);
      var where = Math.round(c.mi) < 2 ? 'Over ' + city() : Math.round(c.mi) + ' mi ' + (typeof compass16 === 'function' ? compass16(c.from) : '') + ' of ' + city();
      var facts = ready.then(function (x) {
        if (my !== S.seq || !x) return;
        var t45 = +x.getAttribute('data-top45'), top = +x.getAttribute('data-top'), r100 = function (v) { return (Math.round(v / 500) * 500).toLocaleString('en-US'); };
        var storm = top >= 15000 && t45 >= 5000 && c.peak >= 45;
        if (!storm && !pinned) return false;   // v3.184.0: a shallow echo is not worth a screen: on to the next
        if (storm) head('Inside the storm', 'A vertical slice through the strongest nearby echo');
        fitHead();
        st.insertAdjacentHTML('beforeend', '<div class="tv-xs-facts">' + fact('Strongest echo', Math.round(c.peak) + ' dBZ', where) +
          (t45 && c.peak >= 45 ? fact('45 dBZ core reaches', r100(t45) + ' ft', 'Above the radar') : '') + (top ? fact('Echo top', r100(top) + ' ft', 'Above the radar') : '') + '</div>' +
          stamp('The line A to B runs 30 miles along the ' + c.site + ' radar\u2019s beam, through the core. Scan of ' + clock(c.at) + '.'));
      });
      // Keep the existing on-air deadline. A slower read can still add facts while this slice is showing.
      return Promise.race([facts, wait(30000)]).then(function (ok) { return ok === false ? false : undefined; });
    });
  }

  /* ════ v3.151.0: the flow ════
     The show's pieces that are not segments: the sky behind everything, the slab, the wipe between blocks, the build of each
     segment's facts, "Coming up", and the temperature bug. */
  var BLOCK = { radar: 'radar', radar2: 'radar', velocity: 'radar', xsec: 'radar', temps: 'reg', future: 'reg', snow: 'reg', rain: 'reg', storms: 'reg', event2: 'event' };
  function blockOf(seg) { return seg ? (BLOCK[seg.id] || seg.id) : ''; }
  function replay(el, cls) { if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
  function wipe() { replay(q('#tvEl .tv-wipe'), 'go'); }
  /* v3.188.0: the ident. Between one round of the rundown and the next the station's mark has the whole frame for four seconds, with the
     channel and the place under it, and the next round opens from behind it. Only in the Marquee look, and only when the rundown turns over
     by itself: never over a warning or a bulletin, never on the dimmed overnight screens, never while one screen is held, and never when the
     viewer is stepping through by hand. Any move (Next, a channel, a break-in) takes it off at once. &ident=0 turns it off. */
  var IDENT = (function () {
    var t1 = 0, t2 = 0, live = false, shown = 0;
    function box() { return q('#tvEl .tv-ident'); }
    function fits(seg) {
      var tv = q('#tvEl'); if (!tv || !tv.classList.contains('mq') || !CFG.ident || CFG.fast || CFG.seg) return false;
      if (seg === ALERT || seg === TORNADO || seg === BULLETIN || seg === NIGHT || seg === HEADING || seg === UPDATE) return false;
      if (tv.classList.contains('tornado') || tv.classList.contains('demo') || S.alerts.some(isWarn) || quietNight()) return false;
      return true;
    }
    function cut() { clearTimeout(t1); clearTimeout(t2); var e = box(); if (e) { e.hidden = true; e.classList.remove('go', 'out'); } live = false; }
    function name() { var m = CFG.mode === 'pro' ? 'local' : CFG.mode, c = CHANNELS.filter(function (x) { return x[0] === m; })[0], pl = m === 'national' ? '' : city(); return (c ? c[1] : 'Terminal TV') + (pl ? ' \u00B7 ' + pl : ''); }
    function play(then) {
      var e = box(); if (!e) { then(); return; }
      cut(); live = true; shown++;
      var still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
      e.querySelector('.tv-ident-tab span').textContent = name();
      e.hidden = false; void e.offsetWidth; e.classList.add('go');
      t1 = setTimeout(function () { then(); e.classList.add('out'); t2 = setTimeout(cut, still ? 80 : 560); }, still ? 2600 : 3450);
    }
    function hold() { var e = box(), tv = q('#tvEl'); if (!e || !tv || !tv.classList.contains('mq') || tv.classList.contains('tornado')) return false; cut(); live = true; e.querySelector('.tv-ident-tab span').textContent = name(); e.hidden = false; void e.offsetWidth; e.classList.add('go'); return true; }   // v3.189.0: the last picture of a take
    return { fits: fits, play: play, cut: cut, hold: hold, on: function () { return live; }, shown: function () { return shown; }, name: name };
  })();
  function buildIn(st, r) {   // the segment's facts arrive one after another (borrowed map cards are left as they draw themselves)
    [st, r].forEach(function (root) {
      var k = 0;
      root.querySelectorAll('.md-odds, .md-facts .tv-fact, .tl-total, .tl-times, .tl-facts .tv-fact, .tl-key, .tv-open-h, .tv-open-note, .tv-open-pt, .tv-now-main, .tv-now-grid .tv-fact, .tv-now-next p, .tv-fact, .tv-day, .tv-week-lead, .tv-afd p, .tv-cam, .tv-ev, .tv-rail-h, .tv-quiet, .tv-hr-row, .tv-win-l > *, .tv-warn-do').forEach(function (e) {
        if (e.closest('.card') || e.classList.contains('tv-b')) return; e.classList.add('tv-b'); e.style.setProperty('--i', Math.min(k++, 14)); });
      replay(root, 'tv-go');
    });
  }
  function upNext(list, seg) {   // the last seconds of a segment say what comes next, when it is a new block
    clearTimeout(S.nextT); if (list.length < 2 || seg === ALERT) return;
    /* v3.203.0: a screen already found to have nothing to show is not announced: "Coming up: Live from the storm" before a storm with no camera in it */
    var nx = null; for (var j = 1; j < list.length && !nx; j++) { var y = list[(S.i + j) % list.length], pe = y && y.prep && S.preps && S.preps[y.id + '|' + placeKey()]; if (y && !(pe && pe.done && pe.ok === false && Date.now() - pe.at < 4 * MIN)) nx = y; }
    if (!nx || nx === seg || blockOf(nx) === blockOf(seg)) return;
    var my = S.seq; S.nextT = setTimeout(function () { if (my !== S.seq || S.paused) return; var n = q('#tvEl .tv-next'); if (!n) return; q('b', n).textContent = recapDue(list, S.at + S.dur) ? UPDATE.title : tease(nx); n.classList.add('on'); q('#tvEl').classList.add('has-next'); }, Math.max(0, S.dur - 4500 - (S.at ? Math.max(0, Date.now() - S.at) : 0)));
  }
  function tease(nx) {   // v3.158.0: what is coming, in words
    var e = event(), hs = hours(12), fall = hs.length > 6 && tF(hs[hs.length - 1]) < tF(hs[0]) - 4, night = skyFor().night;
    switch (nx.id) {
      case 'open': return 'The story';
      case 'now': return 'Right now in ' + city();
      case 'radar': return wetWx(skyNow()) ? 'Where it is ' + (/snow|flurr/i.test(skyNow()) && !/rain/i.test(skyNow()) ? 'snowing' : 'raining') + ' now' : wetSoon(3) ? 'What is on the way' : 'Radar';   // v3.203.0: it said "raining" whatever was falling, or before anything was
      case 'hourly': return fall && night ? 'How cold it gets tonight' : fall ? 'How cold it gets' : 'Hour by hour';
      case 'future': return 'Where it goes next';
      case 'surface': return 'The fronts and the highs and lows';
      case 'turn': return 'The fall, hour by hour';
      case 'forecast': return 'The week ahead';
      case 'event': return e ? evWord(e) + ' ' + dayPhrase(e.a) + ': the timeline' : nx.title;
      case 'models': return 'What the models say' + (e ? ' about ' + dayPhrase(e.a) : '');
      case 'snow': case 'snowE': return 'How much snow, and where';
      case 'rain': return 'How much rain, and where';
      case 'temps': return 'Temperatures across the region';
      case 'cams': return 'Live cameras';
      default: return nx.title;
    }
  }
  function hideNext() { clearTimeout(S.nextT); var n = q('#tvEl .tv-next'); if (n) { n.classList.remove('on'); q('#tvEl').classList.remove('has-next'); } }
  function bug() {   // the current temperature, on screen all the time (Right now shows it large instead)
    var o = typeof _nowObs !== 'undefined' ? _nowObs : null, t = q('#tvEl .tv-bug-t'), box = q('#tvEl .tv-bug-now'); if (!t) return;
    var ot = o && o.x && o.x.obsT, old = ot && Date.now() - ot > 90 * MIN;
    var key = !S.where && o && o.tempF != null && !old ? o.tempF + '|' + (o.desc || '') + '|' + skyFor().night : '';   // v3.151.0: a stale report is not shown as the temperature now
    if (key === S.bugKey) return; S.bugKey = key; box.classList.toggle('none', !key); if (!key) return;
    t.textContent = o.tempF + '°'; t.style.color = tcol(o.tempF);
    q('#tvEl .tv-bug-ic').innerHTML = typeof wxColor === 'function' ? wxColor(o.desc, skyFor().night) : '';
  }
  function paintSky() {   // the sky behind every segment: the hour (night, the glow around sunrise and sunset, day) and the weather
    var bg = q('#tvEl .tv-bg'); if (!bg) return; var o = skyFor(), key = JSON.stringify(o) + '|' + city();
    if (key === S.skyKey) return; S.skyKey = key;
    q('#tvEl').setAttribute('data-sky', o.night ? 'night' : o.glow ? 'glow' : o.cloud ? 'cloud' : 'day');   // how much glass the graphics need
    var g = o.night ? (o.cloud ? ['#0B1222', '#1D2840', '#44405A'] : ['#050C22', '#12285A', '#2E4C86'])   // a night overcast holds the town's light
          : o.glow ? (o.cloud ? ['#1F2640', '#433F55', '#6E5D63'] : ['#18214A', '#5C4678', '#D88E62'])
          : o.cloud ? ['#243347', '#465669', '#73828F'] : ['#0C447F', '#2A70B4', '#7FB8E0'];
    bg.innerHTML = '<div class="tv-air" style="background:linear-gradient(180deg,' + g[0] + ' 0%,' + g[1] + ' 58%,' + g[2] + ' 100%)"></div>' +
      '<div class="tv-cloud' + (o.cloud ? ' thick' : '') + (o.night ? ' night' : '') + '"><i></i><i></i><i></i></div>' + skyline(place(), o);
  }
  function dusk() {   // the sun has been down 25 minutes, and it is not yet 6 PM
    var h = +new Date(Date.now()).toLocaleString('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: tz() }), sd = window._solarToday, set = sd && +sd.sunset;
    return h >= 15 && h < 18 && isFinite(set) && set > 0 && (Date.now() - set) % (24 * HOUR) >= 25 * MIN;   // the remainder: a sunset still held from the day before is the same clock time
  }
  function dark(t) { try { var s = sunOf(t); return t < s[0] || t > s[1]; } catch (e) { return false; } }   // v3.204.0: is the sun down at that moment: an hour's icon goes by it, not by the Weather Service's 6 to 6
  function dayPart() {   // v3.177.0: evening begins once the sun has been down 25 minutes, when that is before 6 PM ("This afternoon" at 5:35 PM in December, 73 minutes after sunset)
    var h = +new Date(Date.now()).toLocaleString('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: tz() });
    return h < 5 ? 'Overnight' : h < 12 ? 'This morning' : h < 18 && !dusk() ? 'This afternoon' : h < 21 ? 'This evening' : 'Tonight';
  }
  function hr(t) { return new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', timeZone: tz() }); }
  function when(t) { return locDTF({ weekday: 'short', hour: 'numeric' }).format(new Date(t)); }
  function nowOr(t) { return t <= Date.now() ? 'now' : evWhen(t); }   // an hour already under way is now

  /* ---- The story: the cycle opens with what matters most here, now ----
     v3.157.0: the title is about now ("This evening in Dothan"), so the headline is too. In order: an alert in force; a storm
     under way or starting within a day (evTier 'lead'); one that just ended; storms in an SPC risk; snow within a day; bitter
     cold; rain or snow within 12 hours; then what tonight and tomorrow hold that is worth saying (frost, fog, a freeze, wind,
     warmth or cold well off normal, a big swing), and failing all that, the next period in plain words. A storm one to three
     days off gets one line under the headline; one further off is left to The week ahead. */
  /* v3.158.0: the thread. Segments that showed a picture and said nothing now say what it means here, tied to the story where they can */
  /* v3.189.1: what the station reports falling, in its own words without the fog or the wind ("light snow"), or '' when nothing is, when it is
     only nearby, or when the report is old. Thunder has its own rule in story(). */
  function falling() { var d = skyNow(); if (!d || /vicinity|nearby|distant|thunder/.test(d) || !/snow|rain|drizzle|sleet|ice pellets|shower|flurr/.test(d)) return '';
    return d.replace(/\s*(?:and\s+)?(?:fog\/mist|freezing fog|fog|mist|haze|smoke|breezy|windy)\b/g, '').replace(/\s+/g, ' ').trim(); }
  /* a daytime period whose high is behind it: the sun is down (the evening, by dayPart), or the period ends within 90 minutes */
  function dayDone(p) { var part = dayPart(), end = Date.parse(p.endTime); return part === 'This evening' || part === 'Tonight' || (isFinite(end) && end - Date.now() < 90 * MIN); }
  function skyNow() { var o = typeof _nowObs !== 'undefined' ? _nowObs : null, x = o && o.x; return o && o.desc && !(x && x.obsT && Date.now() - x.obsT > 90 * MIN) ? String(o.desc).toLowerCase() : ''; }
  function nextWetLine() {   // "the next rain comes Tuesday morning"
    var e = event();
    if (e && e.phase !== 'after' && e.a > Date.now()) return 'next up: ' + evWord(e).toLowerCase() + ' ' + dayPhrase(e.a);
    var np = nextPrecip(); return /^Next /.test(np) ? np.replace(/^Next (\w+( or \w+)?): /, 'the next $1: ') : '';
  }
  function radarLine() {
    var sky = skyNow(), wetNow = /rain|snow|drizzle|shower|storm|sleet|freezing|thunder/.test(sky), fp = periods(), night = skyFor().night;
    if (wetNow) return cap(sky) + ' at ' + city() + ' now';
    if (wetSoon(3)) return nextPrecip();
    var tail = (S.topic === 'frost' || S.topic === 'freeze') && night && /clear/i.test((fp[0] && fp[0].shortForecast) || sky) ? 'clear skies let it cool quickly tonight' : nextWetLine();
    return tail ? cap(tail) : 'Local radar around ' + city();
  }
  function satLine() {
    var sky = skyNow(), fp = periods()[0];
    var a = sky ? cap(sky) + ' over ' + city() + ' now' : '', b = fp ? DESK.wx(fp.shortForecast).replace(/^./, function (c) { return c.toLowerCase(); }) + ' ' + pname(fp) : '';
    return a && b ? a + '; ' + b : a || cap(b);
  }
  /* v3.163.3: what falls over a run of wet days, from the halves of each day that are likely wet, leaving out what is only a slight chance.
     (Drizzle with a slight chance of thunder went out as "storms and rain".) */
  function wetWord(days) {
    var t = days.map(function (x) { return [x.d, x.n].filter(function (p) { return pop(p) >= 40; }).map(function (p) { return p.shortForecast || ''; }).join(' then '); }).join(' then ');
    var likely = t.split(/\bthen\b|\band\b/i).filter(function (c) { return !/slight chance|isolated/i.test(c); }).join(' '); if (!likely.trim()) likely = t;
    var has = function (re) { return re.test(likely); }, snow = has(/snow|flurr/i);
    return has(/sleet|freezing|wintry|ice pellets/i) ? 'a wintry mix' : snow ? (has(/rain|drizzle/i) ? 'rain and snow' : 'snow') :
      has(/thunder|t-?storm/i) ? 'storms and rain' : has(/drizzle/i) && !has(/rain|shower/i) ? 'drizzle' : 'rain';
  }
  function weekDays(fp) {   // the seven days the board of The week ahead has
    var days = [];
    for (var i = 0; i < fp.length && days.length < 7; i++) {
      var p = fp[i];
      if (p.isDaytime) { var n = fp[i + 1] && !fp[i + 1].isDaytime ? fp[i + 1] : null; days.push({ d: p, n: n, i: i }); if (n) i++; }
      else if (i === 0) days.push({ d: null, n: p, i: 0 });
    }
    return days;
  }
  /* v3.221.0: only of the days the board shows. On the evening of 28 December 2026 the title was "Mostly dry through Sunday, then rain Monday" over a
     board that ended with Sunday. When the first wet day is just past the board's end the line says how far the dry days go, not "all week". */
  function weekLine(all) {
    var B = weekDays(all), on = []; B.forEach(function (x) { if (x.d) on.push(x.d); if (x.n) on.push(x.n); });
    var past = all.filter(function (p) { return on.indexOf(p) < 0 && on.length && Date.parse(p.startTime) > Date.parse(on[on.length - 1].startTime); }).slice(0, 2).some(function (p) { return pop(p) >= 40; });
    return weekLineOf(on.length ? on : all, past);
  }
  function weekLineOf(fp, past) {   // "Dry through Monday, then storms and rain Tuesday and Wednesday; warmest Wednesday at 72°"
    var days = [], seen = {};
    fp.forEach(function (p) { var k = ymd(Date.parse(p.startTime)); if (!seen[k]) { seen[k] = { k: k, t: Date.parse(p.startTime), d: null, n: null }; days.push(seen[k]); } if (p.isDaytime) seen[k].d = p; else seen[k].n = seen[k].n || p; });
    var wet = function (x) { return Math.max(pop(x.d), pop(x.n)) >= 40; }, what = wetWord;
    var dn = function (x) { var d = evDay(x.t); return d === 'today' ? (x.d ? 'today' : 'tonight') : d; };
    var damp = function (l) { return l.some(function (x) { return Math.max(pop(x.d), pop(x.n)) >= 15; }) ? 'Mostly dry' : 'Dry'; };
    var first = -1; for (var i = 0; i < days.length; i++) if (wet(days[i])) { first = i; break; }
    var out;
    if (first < 0) out = damp(days) + (past && days.length > 1 ? ' through ' + dn(days[days.length - 1]) : ' all week');
    else { var last = first; while (last + 1 < days.length && wet(days[last + 1])) last++;
      var span = first === last ? dn(days[first]) : last === first + 1 ? dn(days[first]) + ' and ' + dn(days[last]) : dn(days[first]) + ' through ' + dn(days[last]);
      var w0 = what(days.slice(first, last + 1)); out = first === 0 ? cap(w0) + ' ' + span : damp(days.slice(0, first)) + ' through ' + dn(days[first - 1]) + ', then ' + w0 + ' ' + span; }
    var hd = days.filter(function (x) { return x.d; }); if (hd.length >= 3) { var w = hd.reduce(function (a, b) { return tF(b.d) > tF(a.d) ? b : a; }), c = hd.reduce(function (a, b) { return tF(b.d) < tF(a.d) ? b : a; });
      if (tF(w.d) - tF(c.d) >= 8 && out.length < 52) out += '; warmest ' + dn(w) + ' at ' + tF(w.d) + '\u00B0'; }   // one line: the warmest only, and only when it fits
    return out;
  }
  function pname(p) {   // a period's name as it reads mid-sentence: "tonight", "this afternoon", "Friday night"
    var n = String(p && p.name || ''), a = Date.parse(p && p.startTime || ''), b = Date.parse(p && p.endTime || ''), now = Date.now();
    if (a <= now && now < b && !/^(Today|Tonight|Overnight|This |Late |Rest )/.test(n)) return p.isDaytime ? 'today' : 'tonight';   // v3.203.0: on 25 December the Weather Service calls it "Christmas Day", and TV said "snow showers Christmas Day" that afternoon
    return /^(Today|Tonight|Overnight|This |Late )/.test(n) ? n.toLowerCase() : n.replace(/ Night$/, ' night').replace(/ Afternoon$/, ' afternoon');
  }
  function andList(x) { return x.length < 2 ? x.join('') : x.slice(0, -1).join(', ') + ' and ' + x[x.length - 1]; }
  function cap(x) { x = String(x || ''); return x.charAt(0).toUpperCase() + x.slice(1); }
  /* ════ v3.177.0: My Weather follows the weather ════
     Three readings that the opening, Right now and the rundown share:
     - obsTrend: what the station has done in the last three hours (the change in an hour and in three, a turn of the wind, when rain
       or snow began or stopped), from the reports the Now page already holds;
     - spells: the wet spells ahead by the hour, each with what falls and where it changes, from the same hours the event finder reads
       (a chance of 30% or more, or snow or ice in the hour; a single drier hour between is bridged);
     - crash: a fall in temperature that is more than an evening's cooling: 15° or more in 12 hours and still 15° or more down at this
       hour tomorrow. A clear evening's 25° fall is back up by the next afternoon and is not one.
     Why: at Oconomowoc at 5:35 PM on 23 December 2026 a cold front was 50 miles west. It was 51° and headed for 25° by 4 AM on wet
     roads. The opening said "Rain now, until about 8 AM tomorrow" (the chance was 8% by 8 PM: the rain's own 6-hour total had been
     shared into dry hours), and the map with the front on it came after the week ahead. */
  var WET_RE = /rain|drizzle|snow|sleet|ice pellets|thunderstorm|shower|hail/i;
  function wetWx(s) { return WET_RE.test(String(s || '').replace(/\b(thunderstorms?|showers?|rain|snow|fog) in vicinity\b/ig, ' ')); }
  function clock5(t) { return clock(Math.round(t / (5 * MIN)) * 5 * MIN); }
  function obsRows() {
    var rows = typeof NOWX !== 'undefined' && NOWX.rows ? NOWX.rows() : null, now = Date.now(), out = [];
    (rows || []).forEach(function (r) {
      var p = (r && r.properties) || {}, t = Date.parse(p.timestamp), v = function (k) { return p[k] && p[k].value != null && isFinite(+p[k].value) ? +p[k].value : null; };
      if (!isFinite(t) || t > now + 10 * MIN || t < now - 6 * HOUR) return;
      var c = v('temperature'), ws = v('windSpeed'), pr = v('barometricPressure'), wg = v('windGust');
      out.push({ t: t, f: c == null ? null : c * 9 / 5 + 32, mph: ws == null ? null : ws * 0.621371, gust: wg == null ? null : wg * 0.621371, dir: v('windDirection'), hg: pr == null ? null : pr / 3386.39, wx: String(p.textDescription || '') });
    });
    return out.sort(function (a, b) { return a.t - b.t; });
  }
  function degName(d) { return ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][Math.round(d / 45) % 8]; }
  function degGap(a, b) { var d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; }
  function obsTrend() {
    var R = obsRows(), now = Date.now(), last = R[R.length - 1]; if (!last || R.length < 2 || now - last.t > 90 * MIN) return null;
    var back = function (ms, k) {   // the report nearest ms before the latest one, within a third of ms either way
      var best = null; R.forEach(function (r) { if (r === last || r[k] == null) return; var d = Math.abs(last.t - r.t - ms); if (d <= ms / 3 && (!best || d < best.d)) best = { r: r, d: d }; }); return best && best.r; };
    var out = { at: last.t, wet: wetWx(last.wx), wx: last.wx }, a1 = back(HOUR, 'f'), a3 = back(3 * HOUR, 'f'), p3 = back(3 * HOUR, 'hg');
    if (last.f != null && a1) out.d1 = Math.round(last.f) - Math.round(a1.f);
    if (last.f != null && a3) out.d3 = Math.round(last.f) - Math.round(a3.f);
    if (last.hg != null && p3) out.p3 = last.hg - p3.hg;
    /* when what is falling began, or stopped: the first report of the run the latest belongs to. A station's present weather flickers
       (drizzle, then "cloudy", then light rain), so a run carries on across reports that say otherwise for up to 45 minutes, and a time
       is given only when the reports reach back past the change. */
    var k = R.length - 1, was = null; for (var j = k - 1; j >= 0; j--) { if (wetWx(R[j].wx) === out.wet) k = j; else if (R[k].t - R[j].t > 45 * MIN) { was = R[j]; break; } }
    if (was && now - R[k].t <= 4 * HOUR) { out.since = R[k].t; out.was = was.wx; var fell = R.slice(0, k).filter(function (r) { return wetWx(r.wx); }); if (!out.wet && fell.length) out.was = fell[fell.length - 1].wx; }
    /* a turn of the wind: reports with wind on both sides of it, 60° or more apart, the new direction held since */
    var W = R.filter(function (r) { return r.dir != null && r.mph != null && r.mph >= 6 && last.t - r.t <= 3 * HOUR; });
    for (var i = W.length - 1; i > 0; i--) {
      if (W[i].t - W[i - 1].t > 75 * MIN || degGap(W[i].dir, W[i - 1].dir) < 60) continue;
      if (W.slice(i).some(function (r) { return degGap(r.dir, W[i].dir) > 45; })) continue;
      var from = degName(W[i - 1].dir), to = degName(W[W.length - 1].dir), f0 = W[i - 1].f; if (from === to) continue;
      out.shift = { at: W[i].t, from: from, to: to, drop: f0 != null && last.f != null ? Math.round(f0) - Math.round(last.f) : null }; break;
    }
    return out;
  }
  function trendWords(tr) {   // under the temperature on Right now
    if (!tr) return '';
    if (tr.d1 != null && Math.abs(tr.d1) >= 3) return (tr.d1 < 0 ? 'Down ' : 'Up ') + Math.abs(tr.d1) + '° in the past hour';
    if (tr.d3 != null && Math.abs(tr.d3) >= 5) return (tr.d3 < 0 ? 'Down ' : 'Up ') + Math.abs(tr.d3) + '° in three hours';
    if (tr.d1 != null && Math.abs(tr.d1) <= 1 && (tr.d3 == null || Math.abs(tr.d3) <= 2)) return 'Holding steady';
    return '';
  }
  function sinceWords(tr) {   // "Light drizzle since about 4:55 PM"; "Rain stopped about 5:10 PM"
    if (!tr || !tr.since) return '';
    var fall = function (s) { return String(s || '').replace(/\b(thunderstorms?|showers?|rain|snow|fog) in vicinity\b/ig, ' ').replace(/\s+and\s+(fog\/mist|fog|mist|haze|breezy|windy|smoke)\b.*$/i, '').replace(/\s+(fog\/mist|fog|mist|haze)$/i, '').replace(/\s+/g, ' ').trim().toLowerCase(); };
    return tr.wet ? cap(fall(tr.wx)) + ' since about ' + clock5(tr.since) : cap(fall(tr.was).replace(/^(light|heavy) /, '')) + ' stopped about ' + clock5(tr.since);
  }
  function spells(n) {
    var now = Date.now(), end = now + (n || 36) * HOUR, out = [], cur = null;
    hourRows().forEach(function (h) {
      if (h.e <= now || h.t >= end) return; if (!((h.pp >= 30 && !!h.ty) || h.sn >= 0.05 || h.ic > 0.001)) return;
      if (cur && h.t - cur.b <= HOUR) cur.b = h.e; else out.push(cur = { a: h.t, b: h.e, ty: [], sf: [], max: 0 });
      cur.ty.push([h.ty || 'rain', h.t]); cur.sf.push(String((h.p && h.p.shortForecast) || '')); if (h.pp > cur.max) cur.max = h.pp;
    });
    out.forEach(function (sp) {
      var first = sp.ty[0][0], last = sp.ty[sp.ty.length - 1][0]; sp.kind = first;
      if (last !== first) { var i = sp.ty.length - 1; while (i > 0 && sp.ty[i - 1][0] === last) i--; sp.turn = { to: last, at: sp.ty[i][1] }; }
    });
    return out;
  }
  function spellWord(sp, k) {   // what falls in a spell, as the forecast words it
    var sf = sp.sf.filter(Boolean), all = function (re) { return sf.length > 0 && sf.every(function (t) { return re.test(t); }); };
    k = k || sp.kind;
    if (k === 'snow') return !sp.turn && all(/snow showers?/i) ? 'snow showers' : !sp.turn && all(/flurr/i) ? 'flurries' : 'snow';
    if (k === 'rain') return !sp.turn && all(/drizzle/i) ? 'drizzle' : 'rain';
    return k === 'ice' ? 'freezing rain' : k === 'mix' ? 'a wintry mix' : k === 'thunder' ? 'storms' : 'rain';
  }
  function evNow(e) {   // an event under way, by its spells: the one on now, where it ends, and what follows it inside the event
    var now = Date.now(), sp = spells(Math.max(6, Math.ceil((e.b - now) / HOUR) + 2)).filter(function (s) { return s.a < e.b; });
    var cur = sp[0] && sp[0].a <= now + 30 * MIN ? sp[0] : null, nx = cur ? sp[1] || null : sp[0] || null;
    var gap = !!(cur && nx && nx.a - cur.b >= 2 * HOUR && cur.b <= e.b - 3 * HOUR);
    return { cur: cur, nx: gap || !cur ? nx : null, end: cur ? Math.min(cur.b, e.b) : e.b, gap: gap };
  }
  /* ════ v3.180.0: stories that begin and end ════
     Until now the opening was worked out afresh each time it came round, from rules with hard edges. On the evening of 23 December 2026 at
     Oconomowoc that gave: a lead that went from the fall to the rain and back as the fall still to come crossed 15° (it was 36° with 22° to
     come at 8:45 PM, a fall of 14°, an hour before the roads froze); nothing about the freeze once it was 32°; "The cooldown" gone as soon
     as less than 20° of it was left; and "Snow now" on one screen during a dry stretch the opening had right.
     A story is now held from when it begins until it ends by its own rule, not the rule that started it:
       - a sharp fall begins as before (15° in 12 hours, still 15° down at this hour tomorrow) and is measured from where it began. It
         carries on while the low is still ahead and 4° or more below now; its last stretch says "Still falling" and how far it has come;
       - which story leads (the fall, or the rain or snow with it) stays as it is until the other is clearly bigger, not just over the line
         (an inch of snow takes the lead; once leading, the fall keeps it until an inch and a half);
       - below freezing on wet roads is said for three hours after the station gets there (frozeSince);
       - the story is kept across a reload (localStorage tv_story_1), and dropped for another place or after three hours unseen.
     Every screen then says why it is on (whyOf), and the screens the story brings forward name the story. */
  var STORY = (function () {
    var K = 'tv_story_1', h = null, got = false;
    function keep() { try { lsSet(K, JSON.stringify(h)); } catch (e) { /* no storage: the story lasts as long as the page */ } }
    function get() {
      if (!got) { got = true; try { h = JSON.parse(lsGet(K, 'null')); } catch (e) { h = null; } if (h && typeof h !== 'object') h = null; }
      var now = Date.now();
      if (h && (h.key !== placeKey() || now < h.began - 10 * MIN || now - h.seen > 3 * HOUR || now - h.began > 36 * HOUR)) { h = null; keep(); }
      if (h && now - h.seen > 4 * MIN) { h.seen = now; keep(); }
      return h;
    }
    function set(o) {
      var c = get(), now = Date.now(); if (!c) c = h = { key: placeKey(), began: now, seen: now };
      var ch = false; Object.keys(o).forEach(function (k) { if (JSON.stringify(c[k]) !== JSON.stringify(o[k])) { c[k] = o[k]; ch = true; } });
      if (ch) { c.seen = now; keep(); } return c;
    }
    return { get: get, set: set, drop: function () { got = true; h = null; keep(); } };
  })();
  function crash() {
    var now = Date.now(), hs = hours(27).map(sample).filter(function (h) { return h.temp != null && Number.isFinite(h.at); }); if (hs.length < 20) return null;
    var o = typeof _nowObs !== 'undefined' ? _nowObs : null, fresh = o && o.tempF != null && !(o.x && o.x.obsT && now - o.x.obsT > 90 * MIN), t0 = fresh ? o.tempF : hs[0].temp;
    var in12 = hs.filter(function (h) { return h.at <= now + 12 * HOUR; }), lo = in12.reduce(function (a, b) { return b.temp < a.temp ? b : a; }, in12[0]);
    var t24 = hs.reduce(function (a, b) { return Math.abs(b.at - now - 24 * HOUR) < Math.abs(a.at - now - 24 * HOUR) ? b : a; }, hs[0]);
    if (!lo) return null;
    var held = STORY.get(), was = held && held.t0 != null ? held : null;
    if (!was) {   // it begins
      if (lo.temp - t0 > -15 || Math.abs(t24.at - now - 24 * HOUR) > 2 * HOUR || t24.temp - t0 > -15) return null;
      was = STORY.set({ t0: t0, at0: now, fell: null });
    } else if (lo.temp - Math.max(was.t0, t0) > -15 || lo.temp - t0 > -4 || lo.at + HOUR <= now) {   // it ends: the low is here, or the forecast took the fall back
      STORY.set({ t0: null, lead: '', fell: was.t0 - t0 >= 10 ? { from: was.t0, at0: was.at0, to: t0, at: now } : null }); return null;
    }
    var ten = in12.filter(function (h) { return h.temp <= t0 - 10; })[0] || lo, came = Math.round(was.t0 - t0);
    return { t0: t0, lo: lo, ten: ten, cross: t0 >= 35 ? in12.filter(function (h) { return h.temp <= 32; })[0] || null : null, d24: t24.temp - t0,
             from: came >= 3 && now - was.at0 >= 20 * MIN ? { t: was.t0, at: was.at0, came: came } : null, late: lo.temp - t0 > -10 };
  }
  function frozeSince() {   // the station went below freezing in the last three hours: when, and whether rain or drizzle fell before it did
    var R = obsRows().filter(function (r) { return r.f != null; }), now = Date.now(), last = R[R.length - 1]; if (!last || last.f > 32.4 || now - last.t > 90 * MIN) return null;
    var k = R.length - 1; while (k > 0 && R[k - 1].f <= 32.4) k--;
    if (k === 0 || now - R[k].t > 3 * HOUR) return null;   // the reports do not reach back past the change, or it was long ago
    var g = EX.grid, q = g ? total(g.qpf, now - 6 * HOUR, now) : null;
    var wet = obsRows().some(function (r) { return r.t <= R[k].t + 30 * MIN && wetWx(r.wx) && !/snow|flurr/i.test(r.wx); }) || (q != null && q >= 0.03 && R.slice(0, k).some(function (r) { return r.f > 33; }));
    return { at: R[k].t, wet: wet };
  }
  function frozeLine(fs) { return 'Below freezing since about ' + clock5(fs.at) + ': wet roads and walks can be icy.'; }
  /* The fall is the story unless something bigger is: a winter storm (an inch of snow, any ice), an inch of rain, or an event under an alert.
     v3.177.1: any snow at all had counted as the winter storm. At Oconomowoc at 7:37 PM on 23 December 2026 it was 43° and falling to 22°
     on wet roads, and the forecast's half inch of snow showers after 1 AM took the opening from the fall ("Rain now, changing to wintry mix
     about 9 PM", "0.14 in of water in all for the whole storm"): the 6:33 PM forecast had raised the snow from 0.3 in to 0.5, which
     is where a rain event with snow in it becomes a "mix". */
  function crashStory() {
    var cr = crash(); if (!cr) return null; var ev = event(), held = STORY.get(), lead = !!ev && evTier(ev) === 'lead' && ev.phase !== 'after';
    var over = function (q, sn, ic) { return lead && !!(ev.al || (ev.q || 0) >= q || (evWinter(ev) && ((ev.sn || 0) >= sn || (ev.ic || 0) >= ic))); };
    /* v3.180.0: the one leading keeps the lead until the other is clearly bigger. The forecast's snow going from 0.9 in to 1.0 and back
       between two issues is not a new story. */
    var pick = held && held.lead === 'fall' ? (over(1.25, 1.5, 0.05) ? 'event' : 'fall') : held && held.lead === 'event' ? (over(0.75, 0.7, 0.01) ? 'event' : 'fall') : over(1, 1, 0.01) ? 'event' : 'fall';
    if (!held || held.lead !== pick) STORY.set({ lead: pick });
    return pick === 'event' ? null : cr;
  }
  function freezeUp(cr) {   // wet roads meeting the fall through freezing: rain or drizzle now, or in the hours before it gets to 32°
    if (!cr || !cr.cross || cr.cross.at - Date.now() > 10 * HOUR) return false;
    var now = Date.now(), g = EX.grid, tr = obsTrend();
    if ((tr && tr.wet) || wetWx(skyNow())) return true;
    var q = g ? total(g.qpf, now - 3 * HOUR, cr.cross.at) : null; if (q != null && q >= 0.03) return true;
    return hours(12).some(function (p) { return Date.parse(p.startTime) < cr.cross.at && pop(p) >= 50 && /rain|drizzle|shower/i.test(p.shortForecast || ''); });
  }
  /* v3.178.0: the freeze on wet roads is said for as long as it is ahead. At Oconomowoc on 23 December 2026 the fall stopped being "sharp" about
     8:45 PM (36° with 22° to come is a fall of 14°) and the opening went back to the rain and its changeover, an hour before the roads froze,
     with the freeze unsaid. freezeAhead is the hour the forecast reaches 32° or below within six hours, when it is above freezing now and the
     roads are wet or will be (freezeUp); an event under way says it first in the line under its headline. */
  function freezeAhead() {
    var now = Date.now(), o = typeof _nowObs !== 'undefined' ? _nowObs : null, fresh = o && o.tempF != null && !(o.x && o.x.obsT && now - o.x.obsT > 90 * MIN);
    var hs = hours(8).map(sample).filter(function (h) { return h.temp != null && Number.isFinite(h.at); }); if (hs.length < 4) return null;
    if ((fresh ? o.tempF : hs[0].temp) < 33) return null;
    var x = hs.filter(function (h) { return h.at + HOUR > now && h.at <= now + 6 * HOUR && h.temp <= 32; })[0];
    return x && freezeUp({ cross: x }) ? x : null;
  }
  function stormRisk() {   // a Storm Prediction Center risk here today that is not yet storm coverage (Marginal), with thunder forecast and rain on or near: the highest hazard is said first
    var d1 = EX.spc && EX.spc[0]; return !!(d1 && d1.n >= 1 && mood() !== 'storm' && inForecast(/thunder|t-storm/i, 2, 20) && (wetSoon(8) || wetWx(skyNow())));
  }
  function crashNote(cr, first) {   // under the headline, in the order things happen: what is falling and when it ends, the freeze, what follows
    var now = Date.now(), sp = spells(30), cur = sp[0] && sp[0].a <= now + 30 * MIN ? sp[0] : null, later = cur ? sp[1] : sp[0], tr = obsTrend(), out = first ? [first] : [];
    var fs = cr.cross ? null : frozeSince();
    if (cr.late && cr.from) out.push('Down ' + cr.from.came + '° since ' + clock5(cr.from.at) + '.');   // v3.180.0: the last stretch says how far it has come
    else if (tr && tr.shift && now - tr.shift.at <= 3 * HOUR && tr.shift.drop != null && tr.shift.drop >= 3)
      out.push('The wind turned from ' + tr.shift.from + ' to ' + tr.shift.to + ' about ' + clock5(tr.shift.at) + ', and it is down ' + tr.shift.drop + '° since.');
    else if (cur) out.push(cap(spellWord(cur)) + (cur.turn ? ' changes to ' + spellWord(cur, cur.turn.to) + ' about ' + evClock(cur.turn.at) + ' and' : '') + ' ends around ' + evClock(cur.b) + '.');
    else if (later && later.a - now <= 8 * HOUR && later.a < cr.lo.at) { out.push(cap(spellWord(later)) + ' ' + clockSpan(later.a, later.b) + '.'); later = sp[sp.indexOf(later) + 1]; }
    if (cr.cross) out.push(freezeUp(cr) ? 'Wet roads can freeze once it falls below 32° around ' + evClock(cr.cross.at) + '.' : 'Below freezing by ' + evClock(cr.cross.at) + '.');
    else if (fs && fs.wet) out.push(frozeLine(fs));
    if (later && later.a - now <= 18 * HOUR && /snow|ice|mix/.test(later.kind)) out.push(cap(spellWord(later)) + (later.max >= 55 ? ' likely' : ' possible') + ' after ' + evClock(later.a) + '.');
    while (out.length > 3 || (out.join(' ').length > 190 && out.length > 1)) out.pop();
    return out.join(' ');
  }
  /* The screens that show the story the opening tells, straight after the radar, every time round. A sharp fall: where the front is,
     the temperatures on both sides of it, and the fall by the hour. A winter storm under way or within six hours: what is falling
     where, and when it changes. Heavy rain or a flood alert under way: how much has fallen and when it ends. These are Storm's screens
     and Pro's; My Weather takes them when the weather calls for them, and not otherwise. */
  function storyBlock() {
    try {
      if (crashStory()) return (stormRisk() ? ['storms'] : []).concat(['surface', 'temps', 'upstream', 'turn']);   // v3.181.0: upstream, when towns the colder air has reached are reporting
      if (NOWL.after()) return ['after'];
      var up = NOWL.upstream(); if (up && up.wet.length) return ['upstream'];
      var e = event(), now = Date.now(); if (!e || evTier(e) !== 'lead') return LEAD.fog() ? ['fog'] : [];   // v3.222.0
      var live = e.phase === 'ongoing' || (e.phase === 'imminent' && e.a - now <= 6 * HOUR);
      if (live && evWinter(e)) return ['phase', 'changeover'];
      if (live && ((e.q || 0) >= 0.75 || (e.al && rainFlood(e.al.event)))) return ['rainfall', 'rainTiming'];
    } catch (er) { /* a reading that fails leaves the rundown as it was */ }
    return [];
  }
  /* ════ v3.221.0: the forecasters' own words reach the rest of the show ════
     On the evening of 28 December 2026 the Milwaukee office's key message was "Patchy fog and low clouds will be possible again overnight into early
     Tuesday morning. Some freezing fog may cause slick spots on roads." The station had 33° with a dew point of 32°, clear and calm. TV opened with
     "Cloudy tonight, low 28°", its planner said "Clear going" for the morning commute, and the warning came on the ninth screen. TV looked for fog only
     in the hourly forecast's two or three words for each hour, which had none.
     DISC reads the key messages and the update for fog: which sentence, when (the days and parts of days it names, from the discussion's own time), and
     whether it can freeze or make roads slick. A sentence that says it will lift, end or not form is not fog to come. A sentence with no time of its own
     takes the time of the one before it. fogAhead() puts that beside the hourly forecast and the station's own report; the opening, the planner, the
     ticker's one line and the narrator all ask it, so they say one thing. */
  function atLocal(ref, day, h) {   // the moment it is h o'clock at the place, `day` days after ref's date there
    var base = ref + day * 864e5, k = ymd(base), t = Math.floor(base / HOUR) * HOUR - hzHour(base) * HOUR + (h % 24) * HOUR;
    for (var i = -2; i <= 2; i++) if (hzHour(t + i * HOUR) === h % 24 && ymd(t + i * HOUR) === k) { t += i * HOUR; break; }
    return h >= 24 ? t + 24 * HOUR : t;
  }
  var DISC = (function () {
    var WD = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'], C = { key: '', out: null };
    function when(s, t0) {   // [from, to] of the parts of days a sentence names, or null
      var x = ' ' + s.toLowerCase().replace(/\s+/g, ' ') + ' ', out = [], h0 = hzHour(t0), add = function (a, b) { out.push([Math.max(a, t0 - HOUR), b]); };
      var wd0 = WD.indexOf(locDTF({ weekday: 'long' }).format(new Date(t0)).toLowerCase()), ahead = function (w) { var i = w === 'tomorrow' ? 1 : (WD.indexOf(w) - wd0 + 7) % 7; return i; };
      if (/\bthis morning\b/.test(x)) add(t0, atLocal(t0, h0 >= 12 ? 1 : 0, 10)); if (/\bthis evening\b/.test(x)) add(atLocal(t0, 0, 17), atLocal(t0, 0, 23));
      if (/\b(tonight|overnight|late night)\b/.test(x)) { var n = h0 < 6 ? 0 : 1; add(h0 < 6 ? t0 : atLocal(t0, 0, /\bovernight\b/.test(x) ? 21 : 18), atLocal(t0, n, 7)); }
      x.replace(/\b(early |late )?(tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday)( morning| afternoon| evening| night)?\b/g, function (m, el, w, part) {
        var d = ahead(w), p = (part || '').trim(); el = (el || '').trim(); if (w !== 'tomorrow' && d === 0 && p === 'morning' && h0 >= 12) d = 7;
        if (p === 'morning' || (el === 'early' && !p)) add(atLocal(t0, d, 3), atLocal(t0, d, 9)); else if (p === 'night') add(atLocal(t0, d, 18), atLocal(t0, d + 1, 7)); else if (p === 'evening') add(atLocal(t0, d, 17), atLocal(t0, d, 23)); else if (p === 'afternoon') add(atLocal(t0, d, 12), atLocal(t0, d, 18));
        else add(atLocal(t0, d, 6), atLocal(t0, d, 18)); return m; });
      if (!out.length) return null; return [Math.min.apply(null, out.map(function (o) { return o[0]; })), Math.max.apply(null, out.map(function (o) { return o[1]; }))];
    }
    var NO = /\b(no|not|without|little|unlikely|isn['\u2019]t|won['\u2019]t)\b[^.;]*\bfog\b|\bfog\b[^.;]*\b(not expected|unlikely|dissipat\w*|lift\w*|burn\w* off|erod\w*|diminish\w*|clears?|clearing|end(?:s|ed|ing)?|improv\w*|no longer|over by)\b/i;
    function read(list, t0) {   // list: the texts, in order
      var fog = null, off = false;
      list.forEach(function (txt) {
        var last = null; (String(txt || '').replace(/\s+/g, ' ').match(/[^.!?]+(?:[.!?](?!\s|$)[^.!?]*)*[.!?]*/g) || []).forEach(function (s) {
          s = s.trim(); if (!s) return; var w = when(s, t0) || last; last = w; if (!/\bfog(?:gy)?\b/i.test(s)) return;
          if (NO.test(s)) { if (/no longer|not expected|has (?:ended|lifted|cleared|dissipated)|threat [^.]*(?:over|ended)/i.test(s)) off = true; return; }
          if (!w || w[1] <= w[0]) return; if (fog && (w[0] > fog.b + 6 * HOUR || w[1] < fog.a - 6 * HOUR)) return;   // the first night named
          if (!fog) fog = { a: w[0], b: w[1], freezing: false, dense: false, patchy: false, sure: false, slick: false, text: '' };
          fog.a = Math.min(fog.a, w[0]); fog.b = Math.max(fog.b, w[1]); if (/freezing fog/i.test(s)) fog.freezing = true; if (/dense fog/i.test(s)) fog.dense = true; if (/patchy/i.test(s)) fog.patchy = true;
          if (/\b(slick|slippery|icy|black ice|glaze)\b/i.test(s)) fog.slick = true; if (/\b(likely|expected|will (?:form|develop|spread|continue))\b/i.test(s) && !/\bpossible\b/i.test(s)) fog.sure = true; fog.text += (fog.text ? ' ' : '') + s; });
      });
      return fog && !off ? fog : null;
    }
    function now() {
      if (CFG.demo) return null; var a; try { a = afdItems(); } catch (e) { return null; } var b = $('nwAfdBody'), t0 = +(b && b.dataset.at) || Date.now(), key = placeKey() + '|' + t0 + '|' + a.items.join('|') + '|' + a.upd;
      if (Date.now() - t0 > 30 * HOUR) return null; if (C.key !== key) { C.key = key; try { C.out = read(a.items.concat(a.upd ? [a.upd] : []), t0); } catch (e) { C.out = null; } }
      return C.out && C.out.b > Date.now() ? C.out : null;
    }
    return { now: now, read: read, when: when };
  })();
  /* The fog there is or is to come within `h` hours (18): from when to when, freezing or not, and who says so. Null when nobody does. */
  function fogAhead(h) {
    var now = Date.now(), lim = now + (h || 18) * HOUR, d = DISC.now(), here = /\bfog\b/.test(skyNow()) && !/vicinity/.test(skyNow()), rows = hours(36).filter(function (p) { return /\bfog\b/i.test(p.shortForecast || ''); }), out = null;
    if (rows.length) { var a = Date.parse(rows[0].startTime), b = Date.parse(rows[0].endTime); rows.forEach(function (p) { var s = Date.parse(p.startTime); if (s - b <= 2 * HOUR) b = Date.parse(p.endTime); }); var w = rows.map(function (p) { return p.shortForecast; }).join(' ');
      out = { a: Math.max(a, now), b: b, freezing: /freezing fog/i.test(w), dense: /dense fog/i.test(w), patchy: /patchy/i.test(w), slick: /freezing fog/i.test(w), sure: true, src: 'hourly' }; }
    if (d && d.a <= lim) out = out && out.a <= d.b && out.b >= d.a ? { a: Math.min(out.a, Math.max(d.a, now)), b: Math.max(out.b, d.b), freezing: out.freezing || d.freezing, dense: out.dense || d.dense, patchy: out.patchy || d.patchy, slick: out.slick || d.slick, sure: true, src: 'both', text: d.text }
      : out && out.a < d.a ? out : { a: Math.max(d.a, now), b: d.b, freezing: d.freezing, dense: d.dense, patchy: d.patchy, slick: d.slick, sure: d.sure, src: 'discussion', text: d.text };
    if (here) { var fz = /freezing fog/.test(skyNow()); out = out && out.a <= now + 3 * HOUR ? Object.assign(out, { a: now, here: true, freezing: out.freezing || fz, slick: out.slick || fz, sure: true }) : { a: now, b: now + 2 * HOUR, freezing: fz, dense: false, patchy: false, slick: fz, sure: true, here: true, src: 'station' }; }
    return out && out.a <= lim && out.b > now ? out : null;
  }
  function fogWhen(f) {   // "overnight", "Tuesday morning", "until about 9 AM"
    var now = Date.now(); if (f.here || f.a <= now + 30 * MIN) return f.src === 'station' ? 'now' : 'until about ' + evWhen(f.b).replace(/ today$/, '');
    var h = hzHour(f.a), eh = hzHour(f.b); if ((h >= 18 || h < 3) && eh >= 5 && eh <= 11 && f.b - f.a <= 16 * HOUR) return f.a - now <= 14 * HOUR ? 'overnight' : dayPhrase(f.a);
    return dayPhrase(f.a);
  }
  function fogStory(f) {   // the opening's two lines for it
    var w = f.dense ? 'Dense fog' : f.freezing ? 'Freezing fog' : f.patchy ? 'Patchy fog' : 'Fog', at = fogWhen(f), end = evWhen(f.b).replace(/ today$/, '');
    return { h: w + (f.sure ? '' : ' possible') + ' ' + at, n: f.slick || f.freezing ? 'It could leave slick spots on roads' + (/until|now/.test(at) ? '.' : ' until about ' + end + '.') : /until|now/.test(at) ? '' : 'It can last until about ' + end + '.' };
  }
  function fogIn(a, b) { var f = fogAhead(42); return f && f.a < b && f.b > a ? f : null; }
  function quietLine(fp) {
    var near = fp.slice(0, 3), cn = typeof climateNormals !== 'undefined' ? climateNormals : null, txt = function (p) { return (p.shortForecast || '') + ' ' + (p.detailedForecast || ''); };
    var lows = function (ps) { return ps.length === 1 ? 'low ' + tF(ps[0]) + '\u00B0' : 'lows ' + andList(ps.map(function (p) { return tF(p) + '\u00B0'; })); };
    var fa = fogAhead(18); if (fa) return Object.assign(fogStory(fa), { topic: 'fog' });   // v3.221.0: the discussion's fog as well as the forecast's
    var fog = near.filter(function (p) { return /fog/i.test(p.shortForecast || ''); });
    if (fog.length) { var fw = ((fog[0].shortForecast.match(/(dense |patchy |areas of |widespread )?(freezing )?fog/i) || ['fog'])[0]).toLowerCase(); return { h: cap(fw) + ' ' + andList(fog.slice(0, 2).map(pname)), n: '' }; }
    var fr = near.filter(function (p) { return !p.isDaytime && /frost/i.test(p.shortForecast || ''); });
    if (fr.length) { var w = ((fr[0].shortForecast.match(/(patchy |areas of |widespread )?frost/i) || ['frost'])[0]).toLowerCase(); return { h: cap(w) + ' ' + andList(fr.map(pname)) + ', ' + lows(fr), n: '' }; }
    if (cn && cn.avgLow != null && cn.avgLow > 34) { var fz = near.filter(function (p) { return !p.isDaytime && tF(p) <= 32; }); if (fz.length) return { h: 'A freeze ' + andList(fz.map(pname)) + ': ' + lows(fz), n: 'Cover tender plants and bring pets in.' }; }
    var gust = near.slice(0, 2).map(function (p) { var m = /gusts? (?:as high as|up to|to) (\d+) mph/i.exec(txt(p)), w = String(p.windSpeed || '').match(/\d+/g); return { p: p, g: m ? +m[1] : 0, w: w ? +w[w.length - 1] : 0 }; })
      .filter(function (x) { return x.g >= 35 || x.w >= 25; })[0];
    if (gust) return { h: 'Windy ' + pname(gust.p) + ': ' + (gust.g ? 'gusts to ' + gust.g + ' mph' : 'wind to ' + gust.w + ' mph'), n: '' };
    var days = fp.filter(function (p) { return p.isDaytime; }).slice(0, 2);
    if (cn && cn.avgHigh != null && days[0] && fp.indexOf(days[0]) <= 2) { var dif = tF(days[0]) - cn.avgHigh;
      if (Math.abs(dif) >= 12) return { h: (dif > 0 ? 'Unusually warm ' : 'Unusually cold ') + pname(days[0]) + ': high ' + tF(days[0]) + '\u00B0', n: Math.abs(dif) + '\u00B0 ' + (dif > 0 ? 'above' : 'below') + ' the normal high of ' + cn.avgHigh + '\u00B0.' }; }
    if (days.length === 2 && fp.indexOf(days[0]) <= 1) { var sw = tF(days[1]) - tF(days[0]);
      if (Math.abs(sw) >= 15) return { h: (sw < 0 ? 'Much colder ' : 'Much warmer ') + pname(days[1]) + ': high ' + tF(days[1]) + '\u00B0', n: 'After ' + tF(days[0]) + '\u00B0 ' + pname(days[0]) + '.' }; }
    return null;
  }
  function ongoingHead(ev) {   // v3.177.0: an event under way says what falls now and until when, and what follows a dry stretch inside it
    var w = evWord(ev), n = evNow(ev), cur = n.cur, nx = n.nx;
    var wd = function (s, k) { var x = spellWord(s, k); return (k || s.kind) === ev.kind && /^(rain|snow|storms|freezing rain)$/.test(x) ? w.toLowerCase() : x; };   // "a wintry mix" keeps its article
    if (cur && cur.turn) return cap(wd(cur)) + ' now, changing to ' + wd(cur, cur.turn.to) + ' about ' + evClock(cur.turn.at) + ', until about ' + evWhen(n.end);
    if (cur && n.gap) return cap(wd(cur)) + ' until about ' + evWhen(cur.b) + ', then ' + (nx.kind === cur.kind ? 'more ' : '') + wd(nx) + ' after ' + evClock(nx.a);
    if (cur) return cap(wd(cur)) + ' now, until about ' + evWhen(n.end);
    if (nx && nx.a > Date.now()) return cap(wd(nx)) + ' from about ' + evWhen(nx.a) + ', until about ' + evWhen(Math.min(nx.b, ev.b));
    return w + ' now, until about ' + evWhen(ev.b);
  }
  function story() {
    S.topic = 'plain';
    var fp = periods(), now = Date.now(), al = S.alerts.filter(isWarn)[0] || S.alerts[0], h = '', note = '';
    var g = EX.grid, s24 = g ? total(g.snow, now, now + 24 * 36e5) : null, sw = snowWhen(), c = coldest(), d1 = EX.spc && EX.spc[0];
    var ev = event(), tier = evTier(ev), evLive = ev && !(ev.phase === 'after' && now - ev.b > 6 * 36e5);
    var evExact = function () { var a = evAmount(ev); return a ? ' The National Weather Service forecast has ' + a + (ev.phase === 'outlook' ? ', an early forecast that will change.' : '.') : ''; };
    var evPk = function () { var p = pkPhrase(ev); return p ? ', heaviest ' + p : ''; };
    var crAny = crashStory(), cr = al ? null : crAny, crHead = function (c) { return (c.late && c.from ? 'Still falling' : 'Sharply colder ' + dayPhrase(Math.max(now, c.ten.at))) + ': ' + c.t0 + '\u00B0 now, ' + c.lo.temp + '\u00B0 by ' + evClock(c.lo.at); };
    /* v3.177.0: under an alert's name, what is happening: the storm, else a sharp fall, else what the alert itself says to expect (its WHAT
       line). The list of zones it covers ("Northwest Valley; Buckeye/Avondale; ...") stays for an alert that says nothing else. */
    if (al) { S.topic = 'alert'; h = al.event + (until(al) ? ' ' + until(al) : ''); var what = alertParts(al.desc, al.event).WHAT;
      note = evLive && tier === 'lead' ? evLine(ev) + '.' : crAny ? crHead(crAny) + '.' : what ? clip(what, 150) : al.area ? clip(al.area, 120) : ''; }
    else if (cr) { S.topic = 'turn'; h = crHead(cr); note = crashNote(cr, stormRisk() ? 'Strong storms possible: ' + d1.words.toLowerCase() + '.' : ''); }   // a sharp fall, with what is falling now, the freeze and what follows under it
    else if (evLive && tier === 'lead' && ev.phase !== 'after') { S.topic = 'event';   // the storm, in its own words: when, and how much
      var ah = evAmtHead(ev), w = evWord(ev);
      h = ev.phase === 'ongoing' ? (ev.b - now > 36 * 36e5 ? w + ' on and off through ' + dayPhrase(ev.b - 1) : ongoingHead(ev)) : w + ' ' + dayPhrase(ev.a) + (ah ? ': ' + ah : '');
      var fz = ev.phase === 'ongoing' ? freezeAhead() : null, fz0 = ev.phase === 'ongoing' && !fz ? frozeSince() : null;   // v3.178.0; v3.180.0: and once it is here
      note = ev.phase === 'ongoing' ? [fz ? 'Wet roads can freeze once it falls below 32\u00B0 around ' + evClock(fz.at) + '.' : fz0 && fz0.wet ? frozeLine(fz0) : '',
                                       evAmount(ev) ? 'The National Weather Service forecast has ' + evAmount(ev) + (fz ? '.' : !evWinter(ev) ? ' for the whole event.' : ev.al || (ev.sn || 0) >= 1 || (ev.ic || 0) >= 0.01 ? ' for the whole storm.' : ' in all.') : '']   /* v3.187.1: six tenths of an inch of snow showers is not "the whole storm" (Oconomowoc, 24 December 2026) */.filter(Boolean).join(' ')
           : 'From ' + evSpan(ev.a, ev.b) + evPk() + '.' + evExact();
    }
    else if (evLive && ev.phase === 'after') S.topic = 'after', h = evWord(ev) + ' over: it ended ' + dayPhrase(ev.b).replace(/^tonight$/, 'this evening');
    else if (mood() === 'storm' && d1 && d1.n >= 1) S.topic = 'storms', h = 'Storms possible: ' + d1.words.replace(/,.*/, '').toLowerCase() + ' today';
    else if (sw && s24 != null && s24 >= 0.1) { S.topic = 'snow';
      /* v3.185.0: snow that is falling is not "on the way". On 24 December 2026 the headline was "Snow on the way: about 0.2 inches in the next 24
         hours" over its own line "Snow now, likely ending around 9 AM today", with light snow at the station. */
      var r1 = Math.round(s24 * 10) / 10, amt1 = 'about ' + r1 + (r1 === 1 ? ' inch' : ' inches'), skyS = skyNow(), obsSnow = /snow|flurr/i.test(skyS), endS = /^Snow now, likely ending around (.+)$/.exec(sw);
      if (obsSnow || /^Snow now/.test(sw)) { h = cap(obsSnow ? skyS : 'snow') + ' now' + (endS ? ', ending around ' + endS[1] : ''); note = (r1 < 0.5 ? 'Little more than a dusting: ' + amt1 : cap(amt1)) + ' still to come.' + (endS || /^Snow now/.test(sw) ? '' : ' ' + sw + '.'); }
      else { h = 'Snow on the way: ' + amt1 + ' in the next 24 hours'; note = sw + '.'; }
    }
    else if (c && c.wc <= 0) S.topic = 'cold', h = 'Bitter cold: wind chills near ' + c.wc + '\u00B0 ' + (c.t <= now ? 'now' : 'by ' + evWhen(c.t));
    else if (wetSoon(12) && nextPrecip()) { S.topic = 'wet'; h = nextPrecip();
      /* v3.189.1: a chance for this hour is not the headline while it is falling. At 5:56 PM on 24 December 2026 the opening said "Snow
         chance 47% this hour" with light snow at the station. What the station reports leads, and the forecast's chance goes under it. */
      var fallNow = falling(), chanceNow = /^(Rain or snow|Rain|Snow) chance (\d+)% this hour$/.exec(h);
      if (fallNow && chanceNow && !al) { h = cap(fallNow) + ' now'; note = 'The forecast has a ' + chanceNow[2] + '% chance of ' + chanceNow[1].toLowerCase() + ' this hour.'; } }
    else { var ql = quietLine(fp); if (ql) { h = ql.h; note = ql.n; S.topic = /frost/i.test(ql.h) ? 'frost' : /freeze/i.test(ql.h) ? 'freeze' : /fog/i.test(ql.h) ? 'fog' : /windy/i.test(ql.h) ? 'wind' : 'temp'; }
      else if (fp[0]) h = DESK.wx(fp[0].shortForecast) + ' ' + pname(fp[0]) + (fp[0].isDaytime ? ', high ' : ', low ') + tF(fp[0]) + '\u00B0'; }
    if (evLive && tier === 'soon' && !al && !cr) note = 'Coming up: ' + evWord(ev).toLowerCase() + ' ' + partSpan(ev.a, ev.b, 'into') + (evAmtHead(ev) ? ', ' + evAmtHead(ev) : '') + (ev.phase === 'outlook' ? ' in an early forecast' : '') + '.';
    if (!al && S.topic !== 'fog' && !/fog|freez|\bic[ey]\b/i.test(h + note) && note.length < 100) { var fgN = fogAhead(18); if (fgN && (fgN.freezing || fgN.slick)) note = (note ? note + ' ' : '') + 'Freezing fog could make roads slick ' + fogWhen(fgN) + '.'; }   // v3.221.0
    if (!al && !note && !/32\u00B0|freez/i.test(h)) { var fzN = frozeSince(); if (fzN && fzN.wet) note = frozeLine(fzN); }   // v3.180.0: said under a headline that has no line of its own; a "Coming up" line keeps its place (the ticker's one line carries the freeze then)
    var cn = typeof climateNormals !== 'undefined' ? climateNormals : null, day = fp.slice(0, 2).filter(function (p) { return p.isDaytime; })[0];
    /* v3.189.1: once the day is all but over its high is behind it, and the note speaks of the next day's. At 4:54 PM on 24 December 2026,
       half an hour after sunset, the opening still said "This afternoon's high of 23° is 5° below the normal 28°". */
    if (day && day === fp[0] && dayDone(day)) day = fp.slice(1, 4).filter(function (p) { return p.isDaytime; })[0] || null;
    if (!note && cn && cn.avgHigh != null && day) { var dif = tF(day) - cn.avgHigh; if (Math.abs(dif) >= 3) note = cap(pname(day)) + '\u2019s high of ' + tF(day) + '\u00B0 is ' + Math.abs(dif) + '\u00B0 ' + (dif > 0 ? 'above' : 'below') + ' the normal ' + cn.avgHigh + '\u00B0.'; }
    var pts = fp.slice(0, 3).map(function (p) {
      var pp = pop(p); return { ic: typeof wxColor === 'function' ? wxColor(p.shortForecast, !p.isDaytime, pp) : '', k: p.name, t: tF(p), hi: p.isDaytime,
        v: DESK.pct(p.shortForecast, pp) };   // v3.185.0: "A chance of light snow, then snow showers (40%)", not the forecast office's shorthand
    });
    /* v3.187.1: thunder at the station is the headline, whatever the forecast's own story is. At Atlanta on 24 December 2026 the opening said
       "A freeze tonight: low 27°" while the station reported a thunderstorm. What it would have said goes under it. */
    var thunder = skyNow();
    if (!al && /thunder/.test(thunder) && !/thunder|storm/i.test(h)) { note = h ? h + '.' + (note && (h + note).length < 120 ? ' ' + note : '') : note; h = /vicinity|nearby|distant/.test(thunder) ? 'Thunder nearby now' : 'Thunderstorm now'; }
    h = DESK.air(h, 'the headline'); note = DESK.air(note, 'the line under the headline');   // v3.185.0
    var clash = DESK.check(h, { with: note }).filter(function (x) { return /on the way/.test(x); }); if (clash.length) { try { console.warn('[TV] script: the opening has ' + clash.join('; ')); } catch (er) { /* no console */ } }
    return { h: h, note: note, pts: pts };
  }
  // A stylized horizon, never a live camera. Keep the scene still for Reduce Motion.
  function horizon(sky) {
    var night = sky.night, dusk = sky.glow, cloud = sky.cloud;
    var top = night ? '#08132c' : dusk ? '#3a416e' : cloud ? '#24436a' : '#075198';
    var bottom = night ? '#30538a' : dusk ? '#ffa863' : cloud ? '#c7d7db' : '#86e2fa';
    var light = night ? '#d0f4ff' : dusk ? '#ffd09e' : '#fff3bb';
    var a = ['<svg class="tv-horizon" aria-hidden="true" viewBox="0 0 1800 780" preserveAspectRatio="xMaxYMid slice">',
      '<defs><linearGradient id="tv-dawn" x2="0" y2="1"><stop stop-color="' + top + '"/><stop offset="1" stop-color="' + bottom + '"/></linearGradient>',
      '<radialGradient id="tv-light"><stop stop-color="' + light + '"/><stop offset="1" stop-color="' + light + '" stop-opacity="0"/></radialGradient>',
      '<linearGradient id="tv-water" x2=".12" y2="1"><stop stop-color="' + bottom + '"/><stop offset=".55" stop-color="#185580"/><stop offset="1" stop-color="#071e3e"/></linearGradient>',
      '<path id="tv-fir" d="M0 0l-9 31 5-3-13 23 9-3-14 23 13-5-18 28 24-7v13h6V87l24 7-17-28 13 5L9 48l9 3L4 28l5 3Z"/></defs>',
      '<rect width="1800" height="467" fill="url(#tv-dawn)"/>'];
    var seed = 231;
    function rand() { seed = seed * 16807 % 2147483647; return seed / 2147483647; }
    var i;
    if (night && !cloud) for (i = 0; i < 115; i++) a.push('<circle fill="white" cx="' + Math.round(rand()*1800) + '" cy="' + Math.round(rand()*355) + '" r="' + (rand()+0.35).toFixed(2) + '"/>');
    var moon = night ? sky.moon : null, up = !night || (moon && moon.up && moon.lit >= 0.02), ly = moon && moon.up ? Math.round(385 - Math.min(1, moon.alt / 60) * 235) : 205, shine = moon ? 0.35 + 0.65 * moon.lit : 1;
    a.push('<g opacity="' + (cloud ? .35 : 1) + '">' + (up ? '<circle cx="1435" cy="' + ly + '" r="315" fill="url(#tv-light)" opacity="' + (.66 * shine).toFixed(2) + '"/>' : ''));
    if (!cloud && !night) a.push('<circle cx="1435" cy="205" r="81" fill="' + light + '"/>');
    if (!cloud && night && up) {   // its lit side only, the rest just showing
      var mr = 45, mk = Math.cos(moon.phase * Math.PI / 180), wax = moon.phase < 180, mx = Math.max(.01, Math.abs(mk) * mr).toFixed(2);
      a.push('<g class="tv-moon" data-lit="' + moon.lit.toFixed(2) + '"' + (+currentLat < 0 ? ' transform="translate(2870 0) scale(-1 1)"' : '') + '><circle cx="1435" cy="' + ly + '" r="' + mr + '" fill="' + light + '" opacity=".1"/><path fill="' + light + '" d="M1435 ' + (ly - mr) + 'A' + mr + ' ' + mr + ' 0 0 ' + (wax ? 1 : 0) + ' 1435 ' + (ly + mr) + 'A' + mx + ' ' + mr + ' 0 0 ' + (mk > 0 ? (wax ? 0 : 1) : (wax ? 1 : 0)) + ' 1435 ' + (ly - mr) + 'Z"/></g>');
    }
    a.push('</g><g class="tv-vapor" fill="' + (cloud ? '#dce7ef' : '#fff') + '" opacity="' + (night ? .09 : .29) + '">');
    for (i = 0; i < (cloud ? 11 : 4); i++) {
      var x = Math.round(840+rand()*1020), y = Math.round(45+rand()*280);
      a.push('<path transform="translate(' + x + ' ' + y + ') scale(' + (.4+rand()).toFixed(2) + ')" d="M-280 7Q-225-6-162-6Q-103-39-55-36Q18-115 78-42Q115-44 160-15L275 3Q72 15-280 7"/>');
    }
    a.push('</g><rect y="465" width="1800" height="315" fill="url(#tv-water)"/>');
    for (i = 0; i < 3; i++) {
      var ridge = 'M0 465';
      for (var j = 0; j <= 90; j++) ridge += 'L' + j*20 + ' ' + Math.round(374+i*32 + (13-i*4)*Math.sin(j/2+i) + (32-i*9)*Math.sin(j/7+i*2) - rand()*9);
      a.push('<path fill="' + ['#47628a','#21456c','#102d50'][i] + '" d="' + ridge + 'V466H0Z"/>');
    }
    a.push('<g class="tv-ripples" stroke="' + light + '" stroke-linecap="round">');
    for (i = 0; i < (up ? 100 : 26); i++) {   // no moon, little light on the water
      var v = rand(), px = Math.round(1430 + (rand()-.5)*(190+v*520));
      a.push('<path opacity="' + (.12+rand()*.48).toFixed(2) + '" d="M' + px + ' ' + Math.round(468+v*v*244) + 'h' + Math.round(5+rand()*57) + '"/>');
    }
    a.push('</g><path d="M800 780Q1140 594 1415 587Q1540 589 1800 502V780Z" fill="#071d37"/>');
    for (i = 0; i < 54; i++) {
      var tx = Math.round(1240+rand()*570), scale = (.2+rand()*(tx-1220)/177).toFixed(2);
      a.push('<use href="#tv-fir" fill="#071d37" transform="translate(' + tx + ' ' + Math.round(670-(tx-1240)*.26-scale*91) + ') scale(' + scale + ')"/>');
    }
    return a.join('') + '</svg>';
  }
  function fitStory() {
    var box = q('#tvEl .tv-story'), title = q('#tvEl .tv-open-h');
    if (!box || !title) return;
    title.style.fontSize = '';
    for (var px = parseFloat(getComputedStyle(title).fontSize); px > 42 && box.scrollHeight > box.clientHeight + 1; px -= 4)
      title.style.fontSize = (px - 4) + 'px';
  }
  function nextPair() {
    var fp = periods(), i = fp.findIndex(function (p) { return !p.isDaytime; });
    return i >= 0 && fp[i+1] && fp[i+1].isDaytime ? fp.slice(i, i+2) : [];
  }
  function windSay(p) {   // v3.221.0: a period's wind: "Calm", "N, 5 mph or less", "NW 10 to 15 mph"
    var n = String(p.windSpeed || '').match(/\d+/g); if (!n) return ''; var hi = +n[n.length - 1], lo = +n[0], d = p.windDirection || '';
    return hi === 0 ? 'Calm' : lo === 0 ? (d ? d + ', ' : '') + hi + ' mph or less' : [d, p.windSpeed].filter(Boolean).join(' ');
  }
  function segOutlook(st) {
    var pair = nextPair(); if (!pair.length) return false;
    layout('full');
    head(pair[0].name + ' and ' + pair[1].name, 'National Weather Service forecast for ' + city());
    st.innerHTML = '<div class="tv-duo">' + pair.map(function (p) {
      var pp = p.probabilityOfPrecipitation && p.probabilityOfPrecipitation.value;
      var wind = windSay(p);
      return '<section><h2>' + esc(p.name) + '</h2><div class="tv-duo-temp">' +
        (typeof wxColor === 'function' ? wxColor(p.shortForecast, !p.isDaytime, pop(p)) : '') +
        '<div><b>' + (p.isDaytime ? 'High' : 'Low') + '</b>' + tF(p) + '°</div></div>' +
        '<p>' + esc(DESK.wx(p.shortForecast)) + '</p><footer>' +
        (wind ? fact('Wind', esc(wind)) : '') + (pp != null ? fact(DESK.chanceOf(p.shortForecast, tF(p)), +pp + '%') : '') + '</footer></section>';
    }).join('') + '</div>';
  }
  function comparison(d) {
    var values = d.models.filter(function (m) { return m.v != null && !m.short; });
    if (values.length < 2) return '';
    var amounts = values.map(function (m) { return m.v; });
    var high = Math.max.apply(null, amounts), low = Math.min.apply(null, amounts);
    var kind = d.win ? 'snow' : 'rain';
    if (values.length >= 3 && high <= (d.win ? 0.10 : 0.02)) {
      return '<div class="tv-compare"><b>All ' + values.length + ' models</b> show ' +
        (high === 0 ? 'no ' + kind : (d.win ? '0.1 in' : '0.02 in') + ' of ' + kind + ' or less') + '</div>';
    }
    if (d.nws == null) return '';
    // Only compare amounts that differ at the precision shown on the chart.
    var official = parseFloat(amt(d.nws, d.win)), higher = 0, lower = 0;
    values.forEach(function (m) {
      var v = parseFloat(amt(m.v, d.win)); if (v > official) higher++; else if (v < official) lower++;
    });
    var n = Math.max(higher, lower);
    if (n <= values.length / 2) {
      if (values.length < 3) return '';
      var range = amt(low, d.win) === amt(high, d.win) ? amt(high, d.win) : amt(low, d.win) + ' to ' + amt(high, d.win);
      return '<div class="tv-compare"><b>' + (d.agree === 'close' ? 'Close agreement' : 'Model range') +
        '</b>  ·  ' + range + ' of ' + kind + ' across ' + values.length + ' models</div>';
    }
    return '<div class="tv-compare"><b>' + n + ' of ' + values.length + '</b> models show ' +
      (higher > lower ? 'more ' : 'less ') + (d.win ? 'snow' : 'rain') + ' than the NWS forecast</div>';
  }
  function frameStamp(note, type, label, index, count) {
    note.classList.add('tv-frame');
    note.dataset.type = type;
    note.textContent = label;
    note.style.setProperty('--complete', (count ? 100 * (index + 1) / count : 0) + '%');
  }
  function localTicker() {
    var fp = periods(), sd = window._solarToday, items = [];
    fp.slice(0, 2).forEach(function (p) {
      items.push('<span class="tv-ti"><b>' + esc(p.name) + '</b><span class="tv-tt">' + (p.isDaytime ? 'High ' : 'Low ') +
        tF(p) + '°</span><i>' + esc(DESK.wx(p.shortForecast)) + '</i></span>');
    });
    ['sunrise', 'sunset'].forEach(function (k) {
      if (sd && +sd[k] > Date.now()) items.push('<span class="tv-ti"><b>' + cap(k) + '</b><i>' + esc(clock(+sd[k])) + '</i></span>');
    });
    return items.length ? '<span class="tv-tg">' + esc(city()) + ' forecast</span>' + items.join('') : '';
  }
  function segOpen(st) {
    var fp = periods(); if (!fp.length) return false;
    var x = story(); if (!x.h) return false;
    /* v3.186.0: the writer's wording of these same words, when one has passed its check. When an answer is on its way the words wait for
       it, a second and a half at most, and come up together; a later answer is for the next time round. */
    var w = WRITER.lines(x), hold = w ? null : WRITER.wait(x, 1500), title = (S.cur === UPDATE ? 'Local update' : dayPart()) + ' in ' + city(),
      src = typeof _secStamp !== 'undefined' && _secStamp.hourly ? 'National Weather Service forecast, issued ' + clock(_secStamp.hourly.ts) : 'National Weather Service forecast',
      words = function (o) {   // v3.187.0: what stands before a colon near the start is the headline's topper ("Bitter cold"); the words read the same
        var cut = o.h.indexOf(': '), hh = cut > 2 && cut < 34 ? '<span class="tv-open-k">' + esc(o.h.slice(0, cut)) + '</span><span class="tv-open-c">: </span>' + esc(o.h.slice(cut + 2)) : esc(o.h);
        return '<p class="tv-open-h' + (o.h.length > 60 ? ' long' : '') + '">' + hh + '</p>' + (o.note ? '<p class="tv-open-note">' + esc(o.note) + '</p>' : ''); };
    layout('full');
    head(title, src + (w ? WRITER.TAG : ''));
    if (hold) { var me = S.cur; hold.then(function (w2) {
      var box = q('.tv-story', st); if (!box || !box.classList.contains('tv-hold')) return;
      if (w2 && S.cur === me) { box.innerHTML = words(w2); head(title, src + WRITER.TAG); fitHead(); fitStory(); }
      box.classList.remove('tv-hold'); box.classList.add('tv-in'); }); }
    st.innerHTML = '<div class="tv-open">' + horizon(skyFor()) + '<div class="tv-story' + (hold ? ' tv-hold' : '') + '">' + words(w || x) +
      '</div><div class="tv-open-pts">' + x.pts.map(function (p) {
        return '<div class="tv-open-pt"><span class="tv-open-ic" aria-hidden="true">' + p.ic + '</span><b>' + esc(p.k) + '</b><span class="tv-open-t" style="color:' + tcol(p.t) + '"><i>' + (p.hi ? 'High' : 'Low') + '</i> ' + p.t + '°</span><span class="tv-open-v">' + esc(p.v) + '</span></div>';
      }).join('') + '</div></div>';
  }

  /* ════ v3.154.0: the live desk ════
     Every 2 minutes TV looks for what has just been issued about the place, and how close it is (v3.172.0: the discussions, the watches
     and new alerts every 15 seconds, and one issued for the place itself takes the screen at once):
       SPC mesoscale discussions and WPC heavy-rain discussions (IEM, api/1/nws/spc_mcd and wpc_mpd: outlines, "concerning",
       the chance of a watch; the text from IEM's NWS text service), SPC watch outlines (IEM, api/1/spc_watch_outline),
       storm reports within 50 miles in the last 3 hours (IEM's LSR feed), and from the NWS office: the Short Term Forecast
       (NOW, when its zones take in the place), a discussion UPDATE, and the snowfall and storm report summaries (PNS).
       New alerts other than warnings (watches, advisories, Special Weather Statements) come from the alert feed TV reads anyway.
     Three tiers. A warning takes the screen at once, as before (tier 1). A discussion, watch, Short Term Forecast, new alert or
     significant storm report over the place or within 50 miles breaks in at the next segment change (tier 2), once each, as
     "Just in". The rest (discussions 50 to 100 miles off, snow reports, a discussion update, the SPC risk changing here) run
     in the ticker under "Just in" for 45 minutes (tier 3). Each says how long ago it was issued. */
  var LIVE = { items: {}, at: 0, busy: false, news: [], spcWas: null, afdWas: 0, seen: {} };
  try { LIVE.seen = JSON.parse(lsGet('tv_seen', '{}')) || {}; } catch (e) { LIVE.seen = {}; }
  function liveSeen(k) { return !!LIVE.seen[k]; }
  function liveMark(k) { LIVE.seen[k] = Date.now(); var cut = Date.now() - 2 * 864e5; Object.keys(LIVE.seen).forEach(function (x) { if (LIVE.seen[x] < cut) delete LIVE.seen[x]; }); try { lsSet('tv_seen', JSON.stringify(LIVE.seen)); } catch (e) {} }
  var IEMA = 'https://mesonet.agron.iastate.edu';
  function miles(la1, lo1, la2, lo2) { var R = 3958.8, r = Math.PI / 180, a = Math.sin((la2 - la1) * r / 2), b = Math.sin((lo2 - lo1) * r / 2); return 2 * R * Math.asin(Math.sqrt(a * a + Math.cos(la1 * r) * Math.cos(la2 * r) * b * b)); }
  function relTo(g) {   // where an outline stands from the place: over it, or the miles to its nearest edge point
    var la = +currentLat, lo = +currentLon; if (!g) return { over: false, mi: 1e9 };
    if (inGeom(lo, la, g)) return { over: true, mi: 0 };
    var best = 1e9, polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    polys.forEach(function (p) { (p[0] || []).forEach(function (c, i, ring) { var n = ring[(i + 1) % ring.length]; for (var k = 0; k <= 4; k++) { var x = c[0] + (n[0] - c[0]) * k / 4, y = c[1] + (n[1] - c[1]) * k / 4, d = miles(la, lo, y, x); if (d < best) best = d; } }); });
    return { over: false, mi: best };
  }
  function titleCase(s) { return String(s || '').toLowerCase().replace(/^[\s.]+|[\s.]+$/g, '').replace(/\.\.\./g, ', ').replace(/\s+/g, ' ').trim().replace(/^./, function (c) { return c.toUpperCase(); }); }
  function lsrTown(s) {   // v3.203.0: a report's place, "3 S AKRON", as a person says it: "3 mi S of Akron" (the snow reports read "3 s akron 9.0\u2033" on the air)
    var x = String(s || '').replace(/\s+/g, ' ').trim(), m = /^(\d+(?:\.\d+)?) ([NSEW]{1,3}) (.+)$/i.exec(x), n = m ? m[3] : x;
    if (n === n.toUpperCase() || n === n.toLowerCase()) n = n.toLowerCase().replace(/(^|[\s\-\/(])([a-z])/g, function (a, b, c) { return b + c.toUpperCase(); });
    n = n.replace(/ Basi$/, ' Basin').replace(/ (Mount|Mounta|Mountai)$/, ' Mountain').replace(/ (Springs?|Junct|Junctio|Reservo|Reservoi)$/, function (z, w) { return ' ' + (/^Junct/.test(w) ? 'Junction' : /^Reserv/.test(w) ? 'Reservoir' : w); });   // v3.235.0: the feed cuts long names off
    return m ? m[1] + ' mi ' + m[2].toUpperCase() + ' of ' + n : n;
  }
  function parseDisc(txt) {   // an SPC or WPC discussion's parts
    var t = String(txt || '').replace(/\r/g, ''), g = function (re) { var m = re.exec(t); return m ? m[1].replace(/\s+/g, ' ').trim() : ''; };
    return { areas: g(/Areas affected\.\.\.([\s\S]+?)\n\s*\n/i), concerning: g(/Concerning\.\.\.([\s\S]+?)\n\s*\n/i), summary: g(/SUMMARY\.\.\.([\s\S]+?)\n\s*\n/i),
             watch: g(/Probability of Watch Issuance\.\.\.\s*(\d+)\s*percent/i), valid: g(/Valid\s+(\d{6}Z\s*-\s*\d{6}Z)/i) };
  }
  function ugcHas(txt, codes) {   // whether a product's UGC lines (WIZ046-047-056>060-...) take in any of the codes
    var lines = String(txt || '').split('\n'), on = false, buf = '';
    lines.forEach(function (l) { if (/^[A-Z]{2}[CZ]\d{3}[->]/.test(l) || (on && /^\d{3}[->]/.test(l))) { on = true; buf += l.trim(); } else if (on && !/-\s*$/.test(buf)) on = false; else if (on) on = false; });
    var out = [], st = '', ty = '';
    buf.split('-').forEach(function (p) { var m = /^([A-Z]{2})([CZ])(\d{3})(?:>(\d{3}))?$/.exec(p) || /^(\d{3})(?:>(\d{3}))?$/.exec(p);
      if (!m) return; var a, b; if (m.length === 5 && /^[A-Z]{2}$/.test(m[1])) { st = m[1]; ty = m[2]; a = +m[3]; b = m[4] ? +m[4] : a; } else { a = +m[1]; b = m[2] ? +m[2] : a; }
      for (var k = a; k <= b && st; k++) out.push(st + ty + ('00' + k).slice(-3)); });
    return codes.some(function (c) { return out.indexOf(c) >= 0; });
  }
  function homeCodes() { var p = typeof _nwsPoints !== 'undefined' && _nwsPoints ? _nwsPoints : {}, tail = function (u) { return String(u || '').split('/').pop(); }; return [tail(p.forecastZone), tail(p.county), tail(p.fireWeatherZone)].filter(Boolean); }
  function office() { var p = typeof _nwsPoints !== 'undefined' && _nwsPoints ? _nwsPoints : {}; return p.cwa || p.gridId || ''; }
  function liveAdd(it) {   // keep the newest copy of each item; the break-in queue reads from here
    var o = LIVE.items[it.key]; if (o && o.t >= it.t) { Object.keys(it).forEach(function (k) { if (o[k] == null) o[k] = it[k]; }); return; }
    LIVE.items[it.key] = it;
  }
  function liveNews(key, t, text) { text = DESK.air(text, 'the crawl'); if (liveSeen('n:' + key)) return; liveMark('n:' + key); LIVE.news.unshift({ key: key, t: t, text: text }); LIVE.news = LIVE.news.slice(0, 8); ticker(); }
  var LSR_SEV = /TORNADO|FUNNEL|HAIL|TSTM WND|WIND DMG|NON-TSTM WND|FLASH FLOOD|FLOOD|SNOW SQUALL|BLIZZARD|ICE STORM|FREEZING RAIN/;
  /* v3.172.0: discussions, watch outlines and new alerts: from the alert desk (ALDESK), which every screen shares */
  function liveDisc(kind, who) {
    return ALDESK.desk(kind === 'md' ? 'md' : 'mpd').then(function (l) {
      var now = Date.now();
      l.forEach(function (f) {
        var p = f.properties || {}, exp = Date.parse(p.expire), t = Date.parse(p.issue); if (!t || (exp && exp < now)) return;
        var rel = relTo(f.geometry); if (rel.mi > 100) return;
        liveAdd({ key: kind + p.year + '-' + p.num, kind: kind, t: t, exp: exp, num: p.num, pid: p.product_id, geom: f.geometry, rel: rel, who: who,
                  tier: rel.mi <= 50 ? 2 : 3, title: (kind === 'md' ? 'SPC mesoscale discussion ' : 'WPC heavy-rain discussion ') + p.num, concerning: titleCase(p.concerning), conf: p.watch_confidence });
        if (rel.mi > 50) liveNews(kind + p.num, t, (kind === 'md' ? 'SPC discussion ' : 'WPC heavy-rain discussion ') + p.num + ' (' + titleCase(p.concerning || '') + '), ' + Math.round(rel.mi) + ' mi away');
      });
    }, function () { /* that feed is down; the next pass tries again */ });
  }
  function liveWatches() {
    return ALDESK.desk('watch').then(function (l) {
      var now = Date.now();
      l.forEach(function (f) {
        var p = f.properties || {}, exp = Date.parse(p.utc_expired), t = Date.parse(p.utc_issued); if (!t || (exp && exp < now)) return;
        var rel = relTo(f.geometry); if (rel.mi > 75) return;
        liveAdd({ key: 'w' + p.num + '-' + new Date(t).getUTCFullYear(), kind: 'watch', t: t, exp: exp, num: p.num, geom: f.geometry, rel: rel, tier: 2,
                  title: (p.type === 'TOR' ? 'Tornado Watch ' : 'Severe Thunderstorm Watch ') + p.num, wtype: p.type });
      });
    }, function () {});
  }
  function liveAlerts() {   // alerts other than warnings, new since they were last seen: watches, advisories, statements
    var now = Date.now();
    S.alerts.forEach(function (a) {
      if (isWarn(a) || !a.sent || now - a.sent > 2 * 36e5 || /Tornado Watch|Severe Thunderstorm Watch/.test(a.event || '')) return;   // SPC's watch outline brings those, with the map
      liveAdd({ key: 'al' + a.id, kind: 'alert', t: a.sent, exp: a.ends, tier: 2, title: a.event, alert: a, rel: { over: true, mi: 0 } });
    });
  }
  /* Something that was not there at the last look and was issued in the last quarter of an hour. A watch or a discussion over the place takes
     the screen now, as a warning does; anything else comes at the next change, without waiting its two segments. What was already in force
     when TV came on takes its turn as before. */
  var BREAK = { busy: false };
  function readFast() {
    if (!currentLat || !currentLon || BREAK.busy || !LIVE.at || CFG.demo || CFG.nofresh) return Promise.resolve();
    BREAK.busy = true; var had = {}, key = placeKey(); Object.keys(LIVE.items).forEach(function (k) { had[k] = 1; });
    return Promise.all([liveDisc('md', 'Storm Prediction Center'), liveDisc('mpd', 'Weather Prediction Center'), liveWatches()]).then(function () {
      BREAK.busy = false; if (key !== placeKey()) return; liveAlerts(); ticker();
      var fresh = Object.keys(LIVE.items).map(function (k) { return LIVE.items[k]; }).filter(function (it) { return !had[it.key] && it.tier === 2 && !liveSeen(it.key) && Date.now() - it.t < 15 * MIN; });
      if (!fresh.length || CFG.seg || !S.on) return; S.sinceB = 2;
      if (!S.paused && S.cur !== ALERT && S.cur !== BULLETIN && fresh.some(function (it) { return it.rel && it.rel.over && /^(md|mpd|watch)$/.test(it.kind); })) go(1, false);
    }, function () { BREAK.busy = false; });
  }
  function readLive() {
    if (!currentLat || !currentLon || LIVE.busy || (CFG.nofresh && !CFG.demo)) return Promise.resolve();
    LIVE.busy = true; var la = +currentLat, lo = +currentLon, now = Date.now(), iso = function (x) { return new Date(x).toISOString().slice(0, 16) + 'Z'; };
    var lsrKey=placeKey();
    var lsr = getJSON(IEMA + '/geojson/lsr.geojson?sts=' + iso(now - 3 * 36e5) + '&ets=' + iso(now + 6e4)).then(function (j) {
      var near = (j.features || []).map(function (f) { var p = f.properties || {}, y = +p.lat, x = +p.lon; if (!isFinite(y)) return null; var d = miles(la, lo, y, x); if (d > 50) return null;
        return { t: Date.parse(p.valid), type: String(p.typetext || '').toUpperCase(), mag: p.magnitude, unit: p.unit || '', city: lsrTown(p.city), st: p.st || p.state || '', remark: lsrWords(p.remark), la: y, lo: x, mi: d }; }).filter(Boolean)
        .sort(function (a, b) { return b.t - a.t; });
      if (!near.length) { if (placeKey()===lsrKey) snowLog=null; return; }
      var sev = near.filter(function (r) { return LSR_SEV.test(r.type) && !(/HAIL/.test(r.type) && +r.mag < 1) && !(/WND/.test(r.type) && r.mag && +r.mag < 58); });
      var snow = near.filter(function (r) { return /SNOW/.test(r.type) && !/SQUALL/.test(r.type) && r.mag != null; });
      if (placeKey()===lsrKey) snowLog={key:lsrKey,rows:snow};
      if (sev.length) liveAdd({ key: 'lsr' + sev[0].t + sev.length, kind: 'lsr', t: sev[0].t, rep: sev.slice(0, 8), tier: 2, title: 'Storm reports near you', rel: { over: false, mi: sev[0].mi } });
      if (snow.length) { var top = snow.slice().sort(function (a, b) { return +b.mag - +a.mag; }).slice(0, 3);
        liveNews('snow' + snow[0].t, snow[0].t, 'Snow reports: ' + top.map(function (r) { return r.city + ' ' + (+r.mag).toFixed(1) + ' in'; }).join(', '));
        liveAdd({ key: 'snowrep' + Math.floor(snow[0].t / (3 * 36e5)), kind: 'lsr', t: snow[0].t, rep: snow.slice(0, 8), tier: 3, title: 'Snow reports near you', rel: { over: false, mi: snow[0].mi } }); }
    }, function () {});
    var off = office(), codes = homeCodes();
    var prod = function (type) { return off ? getJSON('https://api.weather.gov/products/types/' + type + '/locations/' + off, { Accept: 'application/ld+json' }).then(function (j) { var g = (j['@graph'] || [])[0]; return g && Date.now() - Date.parse(g.issuanceTime) < 3 * 36e5 ? getJSON('https://api.weather.gov/products/' + g.id, { Accept: 'application/ld+json' }) : null; }, function () { return null; }) : Promise.resolve(null); };
    var now1 = prod('NOW').then(function (p) {
      if (!p || !p.productText || !ugcHas(p.productText, codes)) return;
      var body = p.productText.split(/\n\s*\n/).slice(2).join('\n\n').replace(/\$\$[\s\S]*$/, '').replace(/^\.NOW\.\.\.\s*/m, '').trim();
      liveAdd({ key: 'now' + p.id, kind: 'now', t: Date.parse(p.issuanceTime), tier: 2, title: 'Short Term Forecast', text: body, who: p.issuingOffice });
    });
    var afd = prod('AFD').then(function (p) {
      if (!p || !p.productText) return; var t = Date.parse(p.issuanceTime); if (t <= LIVE.afdWas) return; var first = !LIVE.afdWas; LIVE.afdWas = t; if (first && now - t > 45 * 6e4) return;
      var m = /\n\.UPDATE[^\n]*\n([\s\S]+?)\n\s*(?:&&|\n\.)/i.exec(p.productText); if (!m) return;
      var said = whole(m[1].replace(/^\s*Issued [^\n]*(?:\n|$)/i, ''), 230);   // v3.204.0: whole sentences or none: "...will slowly move east and the..." stood under "Just in" for most of an hour
      liveNews('afd' + p.id, t, said ? 'Forecaster update: ' + said : 'The forecast office has updated its discussion');
    });
    var pns = prod('PNS').then(function (p) {
      if (!p || !p.productText) return; var m = /\.\.\.([A-Z][A-Z ,\-\/]{8,}?)\.\.\./.exec(p.productText); if (!m) return;
      liveNews('pns' + p.id, Date.parse(p.issuanceTime), 'NWS ' + (p.issuingOffice || '').replace(/^K/, '') + ': ' + titleCase(m[1]));
    });
    liveAlerts();
    /* the SPC risk here changing */
    var d1 = EX.spc && EX.spc[0]; if (d1 && LIVE.spcWas != null && d1.n !== LIVE.spcWas && d1.n >= 1) liveNews('spc' + d1.n + (d1.issued || ''), Date.now(), 'SPC ' + (d1.n > LIVE.spcWas ? 'raised' : 'lowered') + ' today\u2019s risk here to ' + d1.words);
    if (d1) LIVE.spcWas = d1.n;
    return Promise.all([liveDisc('md', 'Storm Prediction Center'), liveDisc('mpd', 'Weather Prediction Center'), liveWatches(), lsr, now1, afd, pns]).then(function () {
      Object.keys(LIVE.items).forEach(function (k) { var it = LIVE.items[k]; if ((it.exp && it.exp < Date.now()) || Date.now() - it.t > 6 * 36e5) delete LIVE.items[k]; });
      LIVE.news = LIVE.news.filter(function (n) { return Date.now() - n.t < 45 * 6e4; });
      LIVE.at = Date.now(); LIVE.busy = false; ticker();
    }, function () { LIVE.busy = false; });
  }
  function nextBulletin() {   // the next unseen tier-2 item: over the place first, then nearest, then newest
    return Object.keys(LIVE.items).map(function (k) { return LIVE.items[k]; }).filter(function (it) { return it.tier === 2 && !liveSeen(it.key); })
      .sort(function (a, b) { return (b.rel && b.rel.over ? 1 : 0) - (a.rel && a.rel.over ? 1 : 0) || ((a.rel ? a.rel.mi : 99) - (b.rel ? b.rel.mi : 99)) || b.t - a.t; })[0] || null;
  }
  var BULLETIN = { id: 'bulletin', title: 'Just in', show: segBulletin, len: 20 };

  /* the outline map: the item's area over state and county lines, the place, and the Great Lakes */
  function outlineMap(it) {
    if (typeof REGMAP === 'undefined' || !REGMAP.geo) return Promise.resolve('');
    return Promise.all([REGMAP.geo(), typeof BASEMAP !== 'undefined' && BASEMAP.lakes ? BASEMAP.lakes().catch(function () { return null; }) : null]).then(function (res) {
      var G = res[0], LK = res[1], la = +currentLat, lo = +currentLon, b = [lo, la, lo, la];
      var grow = function (x, y) { if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; };
      var polys = it.geom ? (it.geom.type === 'Polygon' ? [it.geom.coordinates] : it.geom.type === 'MultiPolygon' ? it.geom.coordinates : []) : [];
      polys.forEach(function (p) { (p[0] || []).forEach(function (c) { grow(c[0], c[1]); }); });
      (it.rep || []).forEach(function (r) { grow(r.lo, r.la); });
      var W = 900, H = 640, cy = (b[1] + b[3]) / 2, kx = Math.cos(cy * Math.PI / 180), sp = Math.max((b[2] - b[0]) * kx, (b[3] - b[1]) * W / H, 2.2) * 1.3, cx = (b[0] + b[2]) / 2;
      var s = W / sp, P = function (x, y) { return [W / 2 + (x - cx) * kx * s, H / 2 - (y - cy) * s]; }, box = [cx - sp / 2 / kx, cy - sp * H / W / 2, cx + sp / 2 / kx, cy + sp * H / W / 2];
      var ring = function (r) { return r.map(function (c, i) { var p = P(c[0], c[1]); return (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join('') + 'Z'; };
      var arcPath = function (shape) { return shape.rings.map(function (rg) { var d = ''; rg.forEach(function (ai, n) { var A = G.arcs[ai < 0 ? ~ai : ai].pts, len = A.length / 2; for (var i = 0; i < len; i++) { var j = ai < 0 ? len - 1 - i : i, p = P(A[j * 2], A[j * 2 + 1]); d += (d && (n || i) ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); } }); return d + 'Z'; }).join(''); };
      var inB = function (sh) { return !(sh.b[2] < box[0] || sh.b[0] > box[2] || sh.b[3] < box[1] || sh.b[1] > box[3]); };
      var out = ['<rect width="' + W + '" height="' + H + '" fill="#0B2239"/>'];
      G.states.filter(inB).forEach(function (sh) { out.push('<path d="' + arcPath(sh) + '" class="om-st"/>'); });
      G.counties.filter(inB).forEach(function (sh) { out.push('<path d="' + arcPath(sh) + '" class="om-co"/>'); });
      if (LK && LK.length) LK.forEach(function (l) { (l.rings || [l.ring || l]).forEach(function (r) { if (r && r.length > 2 && r[0].length === 2) out.push('<path d="' + ring(r) + '" class="om-lake"/>'); }); });
      var col = it.kind === 'watch' ? (it.wtype === 'TOR' ? '#FF4D4D' : '#FFD23F') : it.kind === 'mpd' ? '#3DD68C' : '#4FA3FF';
      polys.forEach(function (p) { out.push('<path d="' + ring(p[0]) + '" class="om-area" style="stroke:' + col + ';fill:' + col + '"/>'); });
      (it.rep || []).forEach(function (r) { var p = P(r.lo, r.la), c = /TORNADO|FUNNEL/.test(r.type) ? '#FF4D4D' : /HAIL/.test(r.type) ? '#5AB4FF' : /WND/.test(r.type) ? '#E8C547' : /FLOOD/.test(r.type) ? '#22C55E' : '#DCEBFA';
        out.push('<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="9" fill="' + c + '" stroke="#081222" stroke-width="2"/>'); });
      /* towns for bearings: the regional map's stations, the bigger ones first, none crowding another or the place */
      var D0 = REGMAP._D ? REGMAP._D() : null, used = [P(lo, la)];
      ((D0 && D0.stn) || []).slice().sort(function (a, c) { return (c.tier || 0) - (a.tier || 0); }).forEach(function (o) {
        if (used.length > 9 || !(o.lon > box[0] && o.lon < box[2] && o.lat > box[1] && o.lat < box[3])) return; var p = P(o.lon, o.lat);
        if (p[0] < 40 || p[0] > W - 140 || p[1] < 30 || p[1] > H - 20 || used.some(function (u) { return Math.abs(u[0] - p[0]) < 150 && Math.abs(u[1] - p[1]) < 40; })) return;
        used.push(p); out.push('<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="5" class="om-town"/><text x="' + (p[0] + 10).toFixed(1) + '" y="' + (p[1] + 7).toFixed(1) + '" class="om-town-t">' + esc(o.city) + '</text>');
      });
      var h = P(lo, la); out.push('<circle cx="' + h[0].toFixed(1) + '" cy="' + h[1].toFixed(1) + '" r="10" class="om-home"/><text x="' + (h[0] + 16).toFixed(1) + '" y="' + (h[1] + 8).toFixed(1) + '" class="om-home-t">' + esc(city()) + '</text>');
      return '<svg class="om" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(it.title) + ' and ' + esc(city()) + '">' + out.join('') + '</svg>';
    }).catch(function () { return ''; });
  }
  function segBulletin(st) {
    var it = S.bul; if (!it) return false;
    layout('full'); head(it.title, (it.who ? it.who + ', ' : '') + 'issued ' + clock(it.t) + ' (' + ago(it.t) + ')' + (it.exp ? ', until ' + clock(it.exp) : ''));
    var where = it.rel ? (it.rel.over ? 'Over ' + city() : Math.round(it.rel.mi) + ' miles from ' + city()) : '';
    var facts = [], my = S.seq;
    var text = function (d) {
      var rows = [];
      if (it.kind === 'md' || it.kind === 'mpd') {
        if (it.concerning || d.concerning) rows.push(fact('Concerning', esc(titleCase(d.concerning || it.concerning))));
        if (d.watch) rows.push(fact('Chance of a watch', esc(d.watch + '%')));
        if (d.areas) rows.push(fact('Areas', '<span class="tv-p">' + esc(clip(d.areas, 90)) + '</span>'));
        return { rows: rows, body: d.summary ? clip(d.summary, 420) : '' };
      }
      if (it.kind === 'watch') { rows.push(fact('From here', esc(where))); if (it.exp) rows.push(fact('Until', esc(clock(it.exp)))); return { rows: rows, body: it.rel.over ? 'This watch includes ' + city() + '. Conditions are favorable for ' + (it.wtype === 'TOR' ? 'tornadoes and severe thunderstorms' : 'severe thunderstorms with damaging wind and large hail') + '. Be ready to act if a warning is issued.' : 'The watch is ' + Math.round(it.rel.mi) + ' miles from ' + city() + '.' }; }
      if (it.kind === 'lsr') return { rows: [], list: it.rep };
      if (it.kind === 'now') return { rows: [], body: clip(it.text.replace(/\s+/g, ' '), 520) };
      if (it.kind === 'alert') { var a = it.alert, B = alertParts(a.desc, a.event); if (until(a)) rows.push(fact(started(a) ? 'Until' : 'When', esc(until(a).replace(/^until /, '').replace(/^f/, 'F'))));
        /* v3.203.0: where it is, what it can do and what to do, from the alert's own bullets: a Lakeshore Flood Advisory was "Minor lakeshore flooding" and its hour, twice, on an empty screen */
        var P = function (k, v, n) { v = String(v || '').replace(/\s+/g, ' ').trim(); if (v) rows.push(fact(k, '<span class="tv-p">' + esc(clip(v, n)) + '</span>')); };
        P('Where', B.WHERE, 170); P('What it can do', B.IMPACTS || B.IMPACT, 240); P('What to do', a.inst, 220);
        return { rows: rows, what: clip(String(B.WHAT || a.headline || a.desc || '').replace(/\s+/g, ' '), 380), body: B.WHEN && !until(a) ? clip(B.WHEN.replace(/\s+/g, ' '), 140) : '' }; }
      return { rows: [], body: '' };
    };
    var draw = function (d, svg) {
      if (my !== S.seq) return;
      var x = text(d), list = x.list ? '<ul class="bl-list">' + x.list.map(function (r) { return '<li><b>' + esc(r.city) + (r.st ? ', ' + esc(r.st) : '') + '</b><span>' + esc(titleCase(r.type)) + (r.mag != null && r.mag !== '' ? ', ' + esc(String(r.mag)) + ' ' + esc(String(r.unit).toLowerCase().replace('inch', 'in').replace('mph', 'mph')) : '') + '</span><i>' + esc(clock(r.t)) + ', ' + Math.round(r.mi) + ' mi</i></li>'; }).join('') + '</ul>' : '';
      lead(where && it.kind !== 'lsr' ? where : it.kind === 'lsr' ? it.rep.length + ' report' + (it.rep.length === 1 ? '' : 's') + ' within 50 miles in the last 3 hours' : '');
      st.innerHTML = '<div class="bl' + (svg ? '' : ' nomap') + '">' + (svg ? '<div class="bl-map">' + svg + '</div>' : '') + '<div class="bl-txt"><p class="bl-new">New, ' + esc(ago(it.t)) + '</p>' + (x.what ? '<p class="bl-body bl-what">' + esc(x.what) + '</p>' : '') + x.rows.join('') + (x.body ? '<p class="bl-body">' + esc(x.body) + '</p>' : '') + list + '</div></div>';
      buildIn(st, rail());
    };
    var pd = it.txt ? Promise.resolve(parseDisc(it.txt)) : (it.kind === 'md' || it.kind === 'mpd') && it.pid ? netFetch(IEMA + '/api/1/nwstext/' + it.pid).then(function (r) { return r.ok ? r.text() : ''; }).then(parseDisc, function () { return {}; }) : Promise.resolve({});
    return Promise.all([pd, it.geom || it.rep ? outlineMap(it) : '']).then(function (res) { draw(res[0] || {}, res[1]); });
  }

  /* ════ v3.155.0: the models' spread and the odds ════
     For the storm's own window, each model's total at the place, from the app's Compare data (NBM, GFS, HRRR, ECMWF and UKMO
     from GribStream, run by run; GEM and ICON from Open-Meteo; snow at 10 to 1), beside the NWS forecast, and the ECMWF
     ensemble's 51 runs (Open-Meteo): their middle, their 10th to 90th percentile range, and the share reaching 1, 3 and 6
     inches of snow (or a quarter, half and one inch of rain). A model is shown only if it reaches the window's end; one that
     stops short is named as stopping short, never counted. Model output is never called the forecast: the NWS line is. */
  /* v3.233.0: the Met Office's world model, 10 km, was in My Weather's next-24-hours table. NOAA's RRFS, 3 km, hourly to 84 hours, has its place there in the lower 48, as on the
     Models channel since v3.231.0, and in the storm comparison when it reaches the storm's end; past that the UKMO is asked still. Kept 20 minutes. */
  var RRX = { key: '', at: 0, p: null }, RR_M = ['ncep_rrfs_conus', 'RRFS', '#2DD4BF', 'NOAA', '3 km, to 84 hours'];
  function rrfsHere() {
    if (typeof MODX === 'undefined' || !MODX.rows || !lower48(+currentLat, +currentLon)) return Promise.resolve(null); var k = placeKey(); if (RRX.p && RRX.key === k && Date.now() - RRX.at < 20 * MIN) return RRX.p;
    RRX.key = k; RRX.at = Date.now(); return (RRX.p = Promise.all([MODX.rows(currentLat, currentLon, [RR_M[0]]), getJSON('https://api.open-meteo.com/data/ncep_rrfs_conus/static/meta.json').catch(function () { return null; })]).then(function (x) {
      var r = x[0][RR_M[0]] || [], run = x[1] && x[1].last_run_initialisation_time * 1000 || null; return r.length > 12 ? { m: RR_M, rows: r, ext: [], by: {}, src: 'om', what: RR_M[4], segs: run ? [{ run: run, from: run - 1, to: r[r.length - 1].t }] : null, newest: run } : null;
    }).catch(function (e) { console.warn('[TV] RRFS: ' + ((e && e.message) || e)); RRX.at = Date.now() - 18 * MIN; return null; }));
  }
  function shortModels(force) { return Promise.all([MODX.cmpData(force), rrfsHere()]).then(function (x) { var d = x[0]; if (!d || !d.s || !lower48(+currentLat, +currentLon)) return d; var s = []; d.s.forEach(function (m) { if (m.m[0] !== 'ukmo_seamless') s.push(m); else if (x[1]) s.push(x[1]); }); return Object.assign({}, d, { s: s }); }); }
  var SPR = { key: '', at: 0, d: null, busy: null, was: {} };
  function spreadFor(e) {
    if (!e || typeof MODX === 'undefined' || !MODX.cmpData) return Promise.resolve(null);
    var key = [e.kind, e.sn, e.q, e.W[0], e.W[1], currentLat, currentLon].join(':');
    if (SPR.key === key && SPR.d && Date.now() - SPR.at < 20 * MIN) return Promise.resolve(SPR.d);
    if (SPR.busy && SPR.key === key) return SPR.busy;
    SPR.key = key; SPR.d = null;
    var request = SPR.request = {};
    var win = evWinter(e), a = e.W[0], b = e.W[1], field = win ? 'S' : 'P';
    // A missing hour isn't zero precipitation. Compare only like-for-like hourly windows.
    function covers(times) {
      if (!times.length || times[0] - a > 36e5 || times[times.length - 1] < b) return false;
      return times.every(function (t, i) { return !i || t - times[i - 1] === 36e5; });
    }
    return (SPR.busy = Promise.all([MODX.cmpData(false).catch(function () { return null; }), MODX.ensData(false).catch(function () { return null; }), b < Date.now() + 80 * HOUR ? rrfsHere() : null]).then(function (res) {
      if (SPR.request !== request) return null;
      SPR.busy = null; var cm = res[0], rr = res[2], rrIn = rr ? rr.rows.filter(function (r) { return r.t > a && r.t <= b; }) : [];
      if (cm && cm.s && rrIn.length && rr.rows[rr.rows.length - 1].t >= b && rrIn.every(function (r) { return Number.isFinite(r[field]); })) cm = Object.assign({}, cm, { s: cm.s.map(function (x) { return x.m[0] === 'ukmo_seamless' ? rr : x; }) });   // only with every hour of it there
      var en = res[1], models = [], white = {}; if (win) hourRows().forEach(function (h) { if (h.ty === 'snow') white[h.e] = 1; });
      /* v3.226.0: Open-Meteo reads a world model's snow at the height of that model's own ground, so in the mountains it calls rain what is falling as snow (29 December 2026,
         Truckee under a Blizzard Warning: 7 in from the ECMWF, and "5 of 6 models show less snow than the NWS forecast"). In an hour the official forecast has as snow, its water counts at 10 to 1. */
      var inches1 = function (x, r) { return win && x.src !== 'gs' && !/^(NBM|HRRR|RRFS)$/.test(x.m[1]) && white[r.t] && Number.isFinite(r.P) ? Math.max(r.S, r.P * 10) : r[field]; };
      ((cm && cm.s) || []).forEach(function (x) {
        var rows = x.rows || [], last = rows.length ? rows[rows.length - 1].t : 0, sum = 0, ok = true, times = [];
        rows.forEach(function (r) { if (r.t > a && r.t <= b) { times.push(r.t); if (!Number.isFinite(r[field])) ok = false; else sum += inches1(x, r); } });
        var reach = last >= b; models.push({ name: x.m[1], col: x.m[2], v: reach && ok && covers(times) ? sum : null, short: !reach, last: last, run: x.newest || null, src: x.src });
      });
      var ens = null;
      if (en && en.t && en.runs) {
        var idx = []; en.t.forEach(function (t, i) { if (t > a && t <= b) idx.push(i); });
        if (covers(idx.map(function (i) { return en.t[i]; }))) {
          var tot = en.runs.map(function (r) {
            var values = r[field];
            if (!values || !idx.every(function (i) { return Number.isFinite(values[i]); })) return null;
            return idx.reduce(function (sum, i) { return sum + values[i]; }, 0);
          }).filter(function (v) { return v != null; }).sort(function (x, y) { return x - y; });
          var pc = function (p) { var i = (tot.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return tot[lo] + (tot[hi] - tot[lo]) * (i - lo); };
          var th = win ? [1, 3, 6] : [0.25, 0.5, 1];
          // Same minimum as MODX.ensParse, after filtering incomplete members.
          if (tot.length >= 40) ens = { n: tot.length, p10: pc(0.1), p50: pc(0.5), p90: pc(0.9), odds: th.map(function (x) { return [x, Math.round(100 * tot.filter(function (v) { return v >= x; }).length / tot.length)]; }) };
        }
      }
      var have = models.filter(function (m) { return m.v != null; });
      var d = { win: win, a: a, b: b, models: models, ens: ens, nws: win ? e.sn : e.q, n: have.length, at: Date.now() };
      if (have.length >= 3) { var v = have.map(function (m) { return m.v; }).sort(function (x, y) { return x - y; }), lo = v[Math.floor(v.length / 6)], hi = v[Math.ceil(v.length * 5 / 6) - 1]; d.lo = lo; d.hi = hi; d.min = v[0]; d.max = v[v.length - 1];
        var mid = v[v.length >> 1]; d.agree = d.max - d.min <= (win ? Math.max(1, mid * 0.4) : Math.max(0.25, mid * 0.4)) ? 'close' : d.max - d.min <= (win ? Math.max(3, mid) : Math.max(0.75, mid)) ? 'some' : 'far'; }
      /* a new run that moves its total: into the ticker as "Just in" (0.5 in of snow or 30%, 0.25 in of rain) */
      have.forEach(function (m) { var w = SPR.was[m.name]; if (w && m.run && w.run && m.run > w.run) { var dv = m.v - w.v, big = win ? Math.abs(dv) >= 0.5 && Math.abs(dv) >= 0.3 * Math.max(w.v, 0.5) : Math.abs(dv) >= 0.25;
          if (big) liveNews('run' + m.name + m.run, Date.now(), MODX.zRun(m.run).replace(/ .*/, '') + ' ' + m.name + ': ' + amt(m.v, win) + ' for the storm, ' + (dv > 0 ? 'up' : 'down') + ' from ' + amt(w.v, win)); }
        SPR.was[m.name] = { v: m.v, run: m.run }; });
      SPR.d = d; SPR.at = Date.now(); return d;
    }, function () { if (SPR.request === request) SPR.busy = null; return null; }));
  }
  function modelSrc(L) { return L.some(function (m) { return m.src === 'gs'; }) ? 'GribStream and Open-Meteo' : 'Open-Meteo'; }   // v3.205.0
  function amt(v, win) { return v == null ? '\u2013' : win ? (v < 0.05 ? '0' : v.toFixed(1)) + ' in' : v.toFixed(2) + ' in'; }
  /* ---- NWS and model totals for the same precipitation window ---- */
  function segModels(st) {
    var e = event(); if (!e || e.phase === 'after') return false;
    var my = S.seq;
    return spreadFor(e).then(function (d) {
      if (my !== S.seq) return; if (!d || (d.n < 2 && !d.ens)) return false;
      layout('full');
      var what = d.win ? 'Snowfall' : 'Rainfall';
      head(what + ' forecast comparison', city() + '  ·  ' + evSpan(d.a, d.b) + '  ·  Local time');
      var line = (d.nws == null ? 'NWS total unavailable' : 'NWS forecast ' + amt(d.nws, d.win)) +
        (d.ens ? '  ·  ECMWF ensemble median ' + amt(d.ens.p50, d.win) : d.min != null ? '  ·  Models ' + amt(d.min, d.win) + ' to ' + amt(d.max, d.win) : '');
      if (e.phase === 'outlook' && d.ens) line = 'Days out, so odds: ' + d.ens.odds[0][1] + '% chance of ' +
        (d.win ? '1 inch or more' : 'a quarter inch or more') + ' in the ECMWF ensemble';
      lead(line);
      var rows = (d.nws == null ? [] : [{ name: 'NWS forecast', v: d.nws, nws: true }]).concat(d.models.filter(function (m) { return m.v != null; }).sort(function (x, y) { return y.v - x.v; }));
      var short = d.models.filter(function (m) { return m.short && m.last; }), absent = d.models.filter(function (m) { return !m.last; });   // a model with no hours at all did not load; its run did not "end early"
      var top = Math.max.apply(null, rows.map(function (r) { return r.v || 0; }).concat(d.ens ? [d.ens.p90] : []).concat([d.win ? 0.5 : 0.1])) * 1.08;
      var W = 1180, L = 286, X = function (v) { return L + Math.max(0, Math.min(1, v / top)) * (W - L - 145); }, RH = 54, y0 = d.ens ? 112 : 20, H = y0 + rows.length * RH + 40;
      var o = [];
      var ticks = d.win ? [0, 1, 2, 3, 4, 6, 8, 10, 12, 18, 24].filter(function (t) { return t <= top; }) : [0, 0.25, 0.5, 0.75, 1, 1.5, 2, 3].filter(function (t) { return t <= top; });
      if (top < (d.win ? 1.1 : 0.5)) ticks = (d.win ? [0,0.1,0.2,0.3,0.4,0.5,0.75,1] : [0,0.025,0.05,0.075,0.1,0.15,0.2,0.3,0.4]).filter(function (v) { return v <= top; });
      var edge = -Infinity;
      ticks.filter(function (t) { if (X(t) < edge) return false; edge = X(t) + 74; return true; }).forEach(function (t) { o.push('<line class="md-grid" x1="' + X(t) + '" x2="' + X(t) + '" y1="' + (y0 - 14) + '" y2="' + (H - 30) + '"/><text class="md-tick" x="' + X(t) + '" y="' + (H - 6) + '" text-anchor="middle">' + (d.win ? t : String(t)) + '\u2033</text>'); });
      if (d.ens) { var E2 = d.ens;
        /* the band is the ensemble's 10th to 90th percentile; its words go above it, where they cannot run off the card */
        o.push('<text class="md-lab" x="' + (L - 18) + '" y="72" text-anchor="end">ECMWF ensemble</text><text class="md-band-t" x="' + L + '" y="27">Middle 80% of runs  ·  ' + amt(E2.p10, d.win).replace(' in', '') + '–' + amt(E2.p90, d.win) + '  ·  Median ' + amt(E2.p50, d.win) + '</text>' +
               '<rect class="md-band" x="' + X(E2.p10) + '" y="46" width="' + Math.max(4, X(E2.p90) - X(E2.p10)) + '" height="36" rx="6"/><line class="md-mid" x1="' + X(E2.p50) + '" x2="' + X(E2.p50) + '" y1="40" y2="88"/>'); }
      rows.forEach(function (r, i) { var y = y0 + i * RH, w = Math.max(3, X(r.v || 0) - L);
        o.push('<text class="md-lab' + (r.nws ? ' nws' : '') + '" x="' + (L - 18) + '" y="' + (y + 32) + '" text-anchor="end">' + esc(r.name) + '</text>' +
               '<rect class="md-bar' + (r.nws ? ' nws' : '') + '" x="' + L + '" y="' + (y + 10) + '" width="' + w.toFixed(1) + '" height="32" rx="5"/>' +
               '<text class="md-val" x="' + (L + w + 12).toFixed(1) + '" y="' + (y + 35) + '">' + amt(r.v, d.win) + '</text>'); });
      var svg = '<svg class="md-svg" role="img" aria-label="' + what + ' totals in inches. ' + esc(rows.map(function (r) { return r.name + ' ' + amt(r.v, d.win); }).join(', ')) + '" viewBox="0 0 ' + W + ' ' + H + '">' + o.join('') + '</svg>';
      var facts = [];
      if (d.ens) facts.push('<div class="md-odds"><span class="tv-k">ECMWF ensemble</span>' + d.ens.odds.map(function (x) { return '<div><span><b>' + x[1] + '</b><small>%</small></span><i>' + x[0] + ' in or more' + '</i></div>'; }).join('') + '<p>Share of ' + d.ens.n + ' runs reaching each total</p></div>');
      if (d.agree) facts.push(fact('Individual models', amt(d.min, d.win).replace(' in', '') + '–' + amt(d.max, d.win), d.n + ' models cover the period'));
      if (short.length) facts.push(fact('Excluded from comparison', '<span class="tv-p">' + esc(short.map(function (m) { return m.name; }).join(', ')) + '</span>', 'Run ends before the forecast period closes'));
      if (absent.length) facts.push(fact('Not loaded', '<span class="tv-p">' + esc(absent.length === d.models.length ? 'Individual models' : absent.map(function (m) { return m.name; }).join(', ')) + '</span>', 'No data came this time'));
      st.innerHTML = comparison(d) + '<div class="md"><div class="md-chart">' + svg + '</div><div class="md-facts">' + facts.join('') + '</div></div>' +
        stamp('Official forecast from NWS  ·  Models via ' + modelSrc(d.models) +
          (d.win ? '  ·  Model snow assumes 10:1' : '') + '  ·  Retrieved ' + clock(d.at));
    });
  }

  /* ════ v3.158.0: the surface map, at the scale weather happens ════
     A broadcast surface analysis around the place: a window of the lower 48 about 1,500 miles across, with WPC's fronts drawn in
     their own symbols, the highs and lows with their pressures, isobars every 4 mb from the RAP's sea-level pressure (from the
     airport reports' sea-level pressure when the RAP is not to be had), the radar mosaic, and the big cities' temperatures. Its line
     names the nearest front and the pressure systems, measured from the place. Outside the lower 48 the regional map stands in. */
  var SFCD = { d: null, at: 0, p: null };
  var FRONT_WORD = { COLD: 'cold front', WARM: 'warm front', STNRY: 'stationary front', OCFNT: 'occluded front', TROF: 'trough' };
  var COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
  function bearing(la1, lo1, la2, lo2) { var r = Math.PI / 180, y = Math.sin((lo2 - lo1) * r) * Math.cos(la2 * r), x = Math.cos(la1 * r) * Math.sin(la2 * r) - Math.sin(la1 * r) * Math.cos(la2 * r) * Math.cos((lo2 - lo1) * r); return (Math.atan2(y, x) / r + 360) % 360; }
  function compass(la1, lo1, la2, lo2) { return COMPASS[Math.round(bearing(la1, lo1, la2, lo2) / 45) % 8]; }
  function lower48(la, lo) { return la > 23 && la < 50.5 && lo > -126 && lo < -65; }
  function prepSfc() {
    if (!currentLat || typeof USNOW === 'undefined' || !USNOW.tvSfc) return Promise.resolve(true);   // the regional map stands in
    if (!lower48(+currentLat, +currentLon)) return Promise.resolve(true);
    if (SFCD.d && Date.now() - SFCD.at < 10 * MIN) return Promise.resolve(true);
    return SFCD.p || (SFCD.p = USNOW.tvSfc().then(function (d) { SFCD.p = null; if (d && d.B && d.sfc) { SFCD.d = d; SFCD.at = Date.now(); } return true; }, function () { SFCD.p = null; return true; }));
  }
  function radarURL(rd) {   // the picture the US map already holds, not a second fetch (NOAA's copies can answer one with an empty picture)
    if (!rd || !rd.im || !rd.im.naturalWidth) return '';
    if (SFCD.rk === rd.t && SFCD.ru) return SFCD.ru;
    try { var c = document.createElement('canvas'); c.width = rd.im.naturalWidth; c.height = rd.im.naturalHeight; c.getContext('2d').drawImage(rd.im, 0, 0); SFCD.ru = c.toDataURL('image/png'); SFCD.rk = rd.t; return SFCD.ru; }
    catch (e) { return esc(rd.im.src); }
  }
  function sfcStory(d) {   // the nearest front, high and low, from the place, in words
    var la = +currentLat, lo = +currentLon, out = { front: null, hi: null, lo: null };
    (d.sfc.fronts || []).forEach(function (f) {
      var p = f.pts; for (var i = 0; i < p.length; i++) { var a = p[i], b = p[i + 1] || p[i];
        for (var k = 0; k <= 6; k++) { var y = a[0] + (b[0] - a[0]) * k / 6, x = a[1] + (b[1] - a[1]) * k / 6, m = miles(la, lo, y, x);
          if (!out.front || m < out.front.mi) out.front = { k: f.k, mi: m, la: y, lo: x }; } }
    });
    [['hi', d.sfc.highs], ['lo', d.sfc.lows]].forEach(function (g) { (g[1] || []).forEach(function (c) { var m = miles(la, lo, c.la, c.lo); if (m < 1300 && (!out[g[0]] || m < out[g[0]].mi)) out[g[0]] = { p: c.p, mi: m, la: c.la, lo: c.lo }; }); });
    var where = function (x) {
      if (x.mi < 35) return 'over ' + city();
      var nc = d.nearCity(x.la, x.lo), dir = compass(la, lo, x.la, x.lo), dist = Math.round(x.mi / 10) * 10 + ' miles ' + dir;
      return nc && nc.mi < 45 ? dist + ', near ' + nc.q.split(',')[0] : dist;
    };
    var ph = [];
    if (out.front && out.front.mi < 700) { var fw = FRONT_WORD[out.front.k] || 'front', an = /^[aeiou]/.test(fw) ? 'An ' : 'A '; out.frontTxt = out.front.mi < 35 ? an + fw + ' is over ' + city() + ' now' : an + fw + ' ' + where(out.front); ph.push(out.frontTxt); }
    else ph.push('No front within 700 miles');
    var cen = [out.hi && { w: 'high pressure', c: out.hi }, out.lo && { w: 'low pressure', c: out.lo }].filter(Boolean).sort(function (a, b) { return a.c.mi - b.c.mi; });
    /* one line: the front with its distance; the nearest high or low only by its direction (the rail beside gives its pressure and distance) */
    cen.slice(0, out.front && out.front.mi < 700 ? 1 : 2).forEach(function (x) { ph.push(x.w + (x.c.mi < 35 ? ' over ' + city() : ' to the ' + compass(la, lo, x.c.la, x.c.lo))); });
    out.line = cap(ph.join('; '));
    out.where = where;
    return out;
  }
  function segSfc(st, r) {
    var d = SFCD.d; if (!d || !lower48(+currentLat, +currentLon)) return segReg('sfcmap');
    var U = typeof USNOW !== 'undefined' ? USNOW._t : null; if (!U) return segReg('sfcmap');
    layout('map');
    var B = d.B, V = B.V, proj = V.proj, la = +currentLat, lo = +currentLon, me = proj(lo, la), W = d.W, H = d.H;
    /* v3.224.0: the map takes the shape of its room (the key has a line under it), and on a wide screen it reaches further to each side. */
    var rmS = mapRoom('reg'), asp = rmS ? rmS / 1000 - 0.036 : 0.62, VW = asp < 0.62 ? Math.min(W, Math.round(347 / asp)) : 560, VH = Math.min(H, Math.round(VW * asp)), X0 = Math.max(0, Math.min(W - VW, me[0] - VW / 2)), Y0 = Math.max(0, Math.min(H - VH, me[1] - VH * 0.52)), K = 1200 / VW;   // K: screen pixels to a map unit
    var inV = function (q, m) { return q[0] > X0 + m && q[0] < X0 + VW - m && q[1] > Y0 + m && q[1] < Y0 + VH - m; };
    var px = function (n) { return (n / K).toFixed(2); }, F = 'font-family:var(--tv-cond)', FU = 'font-family:var(--tv-ui)', HALO = ';paint-order:stroke;stroke:rgba(6,10,20,0.9);stroke-linejoin:round';
    var o = ['<svg class="sf-svg" style="aspect-ratio:' + VW + ' / ' + VH + '" viewBox="' + X0.toFixed(1) + ' ' + Y0.toFixed(1) + ' ' + VW + ' ' + VH + '" role="img" aria-label="Surface map around ' + esc(city()) + '">'];
    o.push('<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="' + (B.bm ? B.bm.water : '#0B2239') + '"/>');
    if (B.bm && d.BASEMAP) o.push(d.BASEMAP.under(B.bm));
    o.push('<path d="' + B.landD + '" fill="#172231"/>');
    if (B.bm && d.BASEMAP && d.BASEMAP.top) o.push(d.BASEMAP.top(B.bm));
    var rURL = radarURL(d.radar);
    o.push('<path class="sf-land" d="' + B.landD + '" fill="none" stroke="rgba(255,255,255,0.34)" stroke-width="1" vector-effect="non-scaling-stroke"/>');
    // isobars, every 4 mb: the RAP's sea-level pressure, else the airport reports'
    var iso = '', labs = [], src = '';
    var contourIn = function (z, nx, ny, toXY) {
      var lo0 = 1e9, hi0 = -1e9; z.forEach(function (v) { if (v != null) { if (v < lo0) lo0 = v; if (v > hi0) hi0 = v; } });
      for (var lev = Math.ceil(lo0 / 4) * 4; lev <= hi0; lev += 4) U.contour(z, nx, ny, lev).forEach(function (ln) {
        if (ln.length < 4) return; var sp = U.chaikin(U.chaikin(ln.map(function (g) { return toXY(g[0], g[1]); }))), len = 0, vis = 0;
        for (var i = 1; i < sp.length; i++) { len += Math.hypot(sp[i][0] - sp[i - 1][0], sp[i][1] - sp[i - 1][1]); if (inV(sp[i], 0)) vis++; }
        if (len < 30 || !vis) return; iso += U.pathOf(sp); labs.push({ pts: sp.filter(function (q) { return inV(q, 14); }), lev: lev });
      });
    };
    if (d.rap && d.rap.p) { var G = d.GRID; contourIn(d.rap.p, G.nx, G.ny, function (gx, gy) { return proj(G.lon0 + gx * G.step, G.lat0 + gy * G.step); }); src = 'RAP pressure'; }
    else if (d.obs && d.obs.length) {
      var pts = d.obs.map(function (s) { var v = s.slp != null ? s.slp : s.alt; if (v == null || v < 940 || v > 1060) return null; var q = proj(s.lo, s.la); return { x: q[0], y: q[1], v: v }; }).filter(Boolean);
      if (pts.length > 20) { var nx = 48, ny = 30, z = [], gx0 = X0 - 80, gy0 = Y0 - 60, gw = VW + 160, gh = VH + 120;
        for (var j = 0; j < ny; j++) for (var i2 = 0; i2 < nx; i2++) { var x = gx0 + i2 * gw / (nx - 1), y = gy0 + j * gh / (ny - 1), num = 0, den = 0;
          for (var k2 = 0; k2 < pts.length; k2++) { var dx = x - pts[k2].x, dy = y - pts[k2].y, w = 1 / (dx * dx + dy * dy + 400); w *= w; num += w * pts[k2].v; den += w; } z.push(num / den); }
        contourIn(z, nx, ny, function (gx, gy) { return [gx0 + gx * gw / (nx - 1), gy0 + gy * gh / (ny - 1)]; }); src = 'airport sea-level pressure'; }
    }
    if (iso) o.push('<path class="sf-iso" d="' + iso + '" fill="none" stroke="rgba(255,255,255,0.5)" stroke-width="1.4" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>');
    var used = [];
    var free = function (b) { for (var i = 0; i < used.length; i++) { var u = used[i]; if (b[0] < u[2] && b[2] > u[0] && b[1] < u[3] && b[3] > u[1]) return false; } return true; };
    // fronts, drawn in one after another
    var u = 1.06, fi = 0;
    (d.sfc.fronts || []).forEach(function (f) { var pp = f.pts.map(function (q) { return proj(q[1], q[0]); }); if (!pp.some(function (q) { return inV(q, -30); })) return;
      o.push('<g class="sf-front" style="animation-delay:' + (0.5 + fi++ * 0.18).toFixed(2) + 's">' + U.frontSvg(f.k, U.spline(pp, 8), u, 1.7) + '</g>'); });
    labs.forEach(function (Lb) {   // drawn over the fronts, each where nothing else is
 if (Lb.pts.length < 3) return; var q = Lb.pts[Math.floor(Lb.pts.length / 2)], bx = [q[0] - 9, q[1] - 4, q[0] + 9, q[1] + 4]; if (!free(bx)) return; used.push(bx);
      o.push('<text x="' + q[0].toFixed(1) + '" y="' + (q[1] + 2.2).toFixed(1) + '" text-anchor="middle" style="' + FU + ';font-weight:600;font-size:' + px(15) + 'px;fill:#D9E2EE' + HALO + ';stroke-width:' + px(4) + 'px">' + Lb.lev + '</text>'); });
    // the place
    o.push('<g class="sf-me"><circle cx="' + me[0].toFixed(1) + '" cy="' + me[1].toFixed(1) + '" r="' + px(9) + '" fill="none" stroke="#fff" stroke-width="2.5" vector-effect="non-scaling-stroke"/><circle cx="' + me[0].toFixed(1) + '" cy="' + me[1].toFixed(1) + '" r="' + px(3.5) + '" fill="#fff"/></g>');
    used.push([me[0] - 7, me[1] - 7, me[0] + 7, me[1] + 7]);
    var meLab = city(), mw = meLab.length * 11.5 / K + 8;
    var mlb = [me[0] + 7, me[1] - 6, me[0] + 7 + mw, me[1] + 6]; used.push(mlb);
    o.push('<text x="' + (me[0] + 7).toFixed(1) + '" y="' + (me[1] + 3).toFixed(1) + '" style="' + F + ';font-weight:700;font-size:' + px(24) + 'px;fill:#fff' + HALO + ';stroke-width:' + px(5) + 'px">' + esc(meLab) + '</text>');
    // highs and lows
    [['H', d.sfc.highs, '#5AA7FF'], ['L', d.sfc.lows, '#FF6B6B']].forEach(function (g) { (g[1] || []).forEach(function (c, n) { var q = proj(c.lo, c.la); if (!inV(q, 10)) return;
      var bx = [q[0] - 10, q[1] - 12, q[0] + 10, q[1] + 10]; if (!free(bx)) return; used.push(bx);
      o.push('<g class="sf-cen" style="animation-delay:' + (1.1 + n * 0.12).toFixed(2) + 's;transform-origin:' + q[0].toFixed(1) + 'px ' + q[1].toFixed(1) + 'px"><text x="' + q[0].toFixed(1) + '" y="' + (q[1] + 2).toFixed(1) + '" text-anchor="middle" style="' + F + ';font-weight:800;font-size:' + px(52) + 'px;fill:' + g[2] + HALO + ';stroke-width:' + px(6) + 'px">' + g[0] + '</text>' +
             '<text x="' + q[0].toFixed(1) + '" y="' + (q[1] + 9.5).toFixed(1) + '" text-anchor="middle" style="' + FU + ';font-weight:700;font-size:' + px(17) + 'px;fill:#F1F5FA' + HALO + ';stroke-width:' + px(4) + 'px">' + c.p + '</text></g>'); }); });
    // the big cities' temperatures, spaced out (the list runs from the largest airports down)
    var nc = 0;
    (d.obs || []).forEach(function (s) { if (nc >= 14 || s.tf == null || Date.now() - s.t > 3 * 36e5 || OFFSHORE.test(s.name || '')) return; var q = proj(s.lo, s.la); if (!inV(q, 16)) return;
      var nm = cityName(s.name), t = Math.round(s.tf), w = (nm.length * 10 + 46) / K, bx = [q[0] - 3, q[1] - 7, q[0] + w, q[1] + 6];
      if (bx[2] > X0 + VW - 4 || bx[0] < X0 + 4) return;   // the whole label on the map
      if (Math.hypot(q[0] - me[0], q[1] - me[1]) < 22 || !free([bx[0] - 6, bx[1] - 4, bx[2] + 6, bx[3] + 4])) return; used.push(bx); nc++;
      o.push('<g class="sf-city"><circle cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="' + px(3.2) + '" fill="#E6EDF6"/><text x="' + (q[0] + px(9) * 1).toFixed(1) + '" y="' + (q[1] + 2.4).toFixed(1) + '" style="' + FU + ';font-weight:600;font-size:' + px(17) + 'px;fill:#E6EDF6' + HALO + ';stroke-width:' + px(4) + 'px">' + esc(nm) +
             ' <tspan style="' + F + ';font-weight:700;font-size:' + px(22) + 'px;fill:' + tcol(t) + '">' + t + '\u00B0</tspan></text></g>'); });
    o.push('</svg>');
    var tm = [d.sfc && isFinite(d.sfc.valid) ? 'Fronts and centres: WPC, ' + clock(d.sfc.valid) : '', src ? 'isobars from ' + src : '', d.radar ? 'radar ' + clock(d.radar.t) : ''].filter(Boolean).join(' \u00B7 ');
    st.innerHTML = '<div class="sf-wrap">' + o.join('') + '<div class="sf-key"><span><i class="k-cold"></i>Cold front</span><span><i class="k-warm"></i>Warm front</span><span><i class="k-st"></i>Stationary</span><span><i class="k-oc"></i>Occluded</span><span><i class="k-tr"></i>Trough</span><span><b class="k-h">H</b><b class="k-l">L</b>Pressure, mb</span></div></div>';
    if (rURL) {   // the radar goes in as an element of its own once the map is up: written into the markup, Chrome left it unpainted
      var svgEl = q('.sf-svg', st), ln = q('.sf-land', st), im = document.createElementNS('http://www.w3.org/2000/svg', 'image');
      im.setAttribute('class', 'sf-radar'); im.setAttribute('href', rURL); im.setAttribute('x', 0); im.setAttribute('y', 0); im.setAttribute('width', W); im.setAttribute('height', H); im.setAttribute('preserveAspectRatio', 'none');
      if (svgEl && ln) svgEl.insertBefore(im, ln);
    }
    var sto = sfcStory(d), facts = [];
    head('Surface map', 'Where the fronts and the highs and lows are now');
    lead(sto.line);
    if (sto.front && sto.front.mi < 700) facts.push(fact('Nearest front', cap(FRONT_WORD[sto.front.k] || 'front'), sto.front.mi < 35 ? 'Over ' + city() + ' now' : cap(sto.where(sto.front))));
    // Show the independently forecast wind shift alongside WPC's analyzed
    // position. A shift does not establish when or whether the front arrives.
    var shift = CFG.mode === 'pro' && sto.front && sto.front.mi <= 200 && turn(true);
    if (shift && shift.to.at <= Date.now() + 24 * HOUR) {
      facts.push(fact('Forecast wind shift', shift.from.dir + ' → ' + shift.to.dir,
        localLabel(shift.from.at) + ' – ' + localLabel(shift.to.at)));
    } else shift = null;
    if (sto.hi) facts.push(fact('High pressure', sto.hi.p + ' mb', sto.hi.mi < 35 ? 'Over ' + city() : cap(sto.where(sto.hi))));
    if (sto.lo) facts.push(fact('Low pressure', sto.lo.p + ' mb', sto.lo.mi < 35 ? 'Over ' + city() : cap(sto.where(sto.lo))));
    var ox = typeof _nowObs !== 'undefined' && _nowObs && _nowObs.x; if (!shift && ox && ox.pressure) facts.push(fact('Pressure here', ox.pressure + ' in', ''));
    r.innerHTML = facts.join('') + stamp(tm);
  }

  // Terminal TV · Pro. Match forecasts by valid time. An incomplete product
  // can sit out a rotation without delaying the local NWS forecast.
  var deskCache = {}, trendKey = 'tv_guidance_1';
  function deskPrep(id, load) {
    var key = placeKey();
    if (CFG.demo) return false;
    return load(false).then(function (data) {
      if (key !== placeKey() || !data) return false;
      deskCache[id] = { key: key, at: Date.now(), data: data };
      return true;
    });
  }
  function deskData(id) {
    var d = deskCache[id];
    return !CFG.demo && d && d.key === placeKey() && Date.now() - d.at < 10 * MIN ? d.data : null;
  }
  function deskHours(n) {
    var h = hours(n).map(sample);
    if (!h.length || !Number.isFinite(h[0].at) || h[0].at > Date.now() + HOUR || h[0].at <= Date.now() - HOUR) return [];
    for (var i = 1; i < h.length; i++) if (h[i].at !== h[i-1].at + HOUR) return h.slice(0, i);
    return h;
  }
  function deskFrame(st, title, sub, headline, plot, side, note, type) {
    layout('full'); head(title, city() + '  ·  ' + sub); lead(headline);
    st.innerHTML = '<section class="wx-desk ' + (type || '') + '"><div class="wx-plot">' + plot +
      '</div><aside class="wx-side">' + side + '</aside>' + stamp(note) + '</section>';
  }
  function metric(k, value, text) {
    return '<div class="wx-stat"><span>' + esc(k) + '</span><b>' + esc(value) + '</b><small>' + esc(text) + '</small></div>';
  }
  function wxDeg(n) { return Math.round(n) + '°'; }
  function wxKey(color, text) {
    return '<span><i style="background:' + color + '"></i>' + esc(text) + '</span>';
  }
  // A common time scale for NWS temperature / dew point and the ECMWF plume.
  function wxPlot(rows, focus, plume) {
    var upright = $('tvEl').classList.contains('upright'), bottom = upright ? 712 : 400;
    var gold = '#ffd273', blue = '#5ecbff', teal = '#45e6c2', n = rows.length - 1;
    var lo = Math.min.apply(null, rows.map(function (r) { return Math.min(r.temp, r.lo); }));
    var hi = Math.max.apply(null, rows.map(function (r) { return Math.max(r.temp, r.hi); }));
    var step = [2, 5, 10, 15, 20, 30, 50].find(function (x) { return (hi - lo) / x <= 5; }) || 80;
    lo = Math.floor((lo - 0.4) / step) * step; hi = Math.ceil((hi + 0.4) / step) * step;
    if (hi - lo < step * 2) { lo -= step; hi += step; }
    var X = function (i) { return Math.round(86 + i / n * 994); };
    var Y = function (v) { return Math.round(bottom - (v - lo) * (bottom - 35) / (hi - lo)); };
    var pts = function (k) { return rows.map(function (r, i) { return X(i) + ',' + Y(r[k]); }); };
    var o = '<svg viewBox="0 0 1160 '+(bottom+110)+'" role="img" aria-label="' + (plume ? 'Temperature forecast and ensemble percentiles' : 'Temperature and dew point in Fahrenheit') + '">';
    function line(x,y,u,v,col,dash) {
      o += '<path d="M'+x+' '+y+'L'+u+' '+v+'" stroke="'+col+'" stroke-width="2" '+(dash ? 'stroke-dasharray="7 8"' : '')+'/>';
    }
    function label(x,y,t,col,align) { o += '<text x="'+x+'" y="'+y+'" fill="'+col+'" text-anchor="'+(align||'middle')+'">'+esc(t)+'</text>'; }
    function fill(a,b,color,op) { o += '<polygon fill="'+color+'" opacity="'+op+'" points="'+pts(a).concat(pts(b).reverse()).join(' ')+'"/>'; }
    function trace(k,col,dash) {
      o += '<polyline points="'+pts(k).join(' ')+'" stroke="'+col+'" fill="none" stroke-width="'+(dash?4:6)+'" stroke-linejoin="round" '+(dash?'stroke-dasharray="11 7"':'')+'/>';
      o += '<circle cx="'+X(focus)+'" cy="'+Y(rows[focus][k])+'" r="9" fill="'+col+'" stroke="#05172b" stroke-width="4"/>';
    }
    for (var v = lo; v <= hi; v += step) {
      line(86,Y(v),1080,Y(v),'#365172'); label(70,Y(v)+9,wxDeg(v),'#c9d9ed','end');
    }
    var ticks = n >= 24 ? 6 : 4;
    for (var j = 0; j <= ticks; j++) {
      var i = Math.round(j*n/ticks), x = X(i), at = rows[i].at;
      line(x,35,x,bottom,'#294665'); label(x,bottom+46,clock(at).replace(':00',''),'#eff7ff'); label(x,bottom+82,locDTF({ weekday:'short' }).format(new Date(at)),'#9ebcd8');
    }
    if (lo < 32 && hi > 32) line(86,Y(32),1080,Y(32),'#a7daff',true);
    fill('lo','hi',plume ? blue : teal,plume ? 0.23 : 0.11);
    if (plume) fill('q1','q3',blue,0.42);
    line(X(focus),28,X(focus),bottom+2,'#e6f5ff',true);
    trace(plume?'mid':'lo',plume?'#effaff':teal,plume); trace('temp',gold,false);
    return '<div class="wx-key">' + wxKey(gold,plume?'NWS':'Temperature') + (plume ?
      wxKey('#effaff','Median') + wxKey('#479bce','Middle 50%') + wxKey('#23537c','Middle 80%') :
      wxKey(teal,'Dew point')) + (lo < 32 && hi > 32 ? wxKey('#a7daff','32°F') : '') +
      '</div><div class="wx-chart">' + o + '</svg></div>';
  }
  function plumeRows(h, d) {
    if (!d || !d.runs || !d.t) return [];
    var rows = [];
    for (var i = 0; i < h.length; i++) {
      var j = d.t.indexOf(h[i].at);
      if (j < 0 || h[i].temp == null) break;
      var a = d.runs.map(function (r) { return r.T[j]; }).filter(Number.isFinite).sort(function (a,b) { return a-b; });
      if (a.length < 40) break;
      var percentile = function (p) {
        var f = (a.length-1)*p, k = Math.floor(f);
        return a[k] + (a[k+1] - a[k]) * (f-k);
      };
      rows.push({ at:h[i].at, temp:h[i].temp, lo:percentile(.1), q1:percentile(.25), mid:percentile(.5),
        q3:percentile(.75), hi:percentile(.9), n:a.length });
    }
    return rows;
  }
  function segPlume(st) {
    var rows = plumeRows(deskHours(49),deskData('confidence'));
    if (rows.length < 13) return false;
    var f = 0;
    rows.forEach(function (r,i) { if (r.hi-r.lo > rows[f].hi-rows[f].lo) f = i; });
    var p = rows[f], when = localLabel(p.at), range = wxDeg(p.lo) + ' to ' + wxDeg(p.hi);
    deskFrame(st,'Forecast confidence','Temperature  ·  Next ' + (rows.length-1) + ' hours',
      'Widest spread ' + when + '  ·  Middle 80% from ' + wxDeg(p.lo) + ' to ' + wxDeg(p.hi),
      wxPlot(rows,f,true),metric('Widest range',range,when) + metric('NWS forecast',wxDeg(p.temp),'At the same hour') +
      metric('ECMWF median',wxDeg(p.mid),p.n + ' forecasts at ' + when),
      'NWS hourly forecast  ·  ECMWF ensemble via Open-Meteo  ·  The bands show model spread. Actual temperatures can fall outside them.');
  }
  function moisture() {
    var rows = deskHours(25), src = hours(25);
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i], d = src[i].dewpoint || {}, rh = (src[i].relativeHumidity || {}).value;
      if (!Number.isFinite(d.value) || r.temp == null || !/deg[CF]$/.test(d.unitCode || '')) return rows.slice(0,i);
      r.lo = /degC$/.test(d.unitCode) ? d.value * 1.8 + 32 : d.value;
      r.hi = r.temp;
      r.rh = Number.isFinite(rh) && rh >= 0 && rh <= 100 ? Math.round(rh) : null;
    }
    return rows;
  }
  function segMoisture(st) {
    var rows = moisture();
    if (rows.length < 9) return false;
    var i = 0;
    rows.forEach(function (r,j) { if (r.temp-r.lo < rows[i].temp-rows[i].lo) i = j; });
    var p = rows[i], when = localLabel(p.at);
    deskFrame(st,'Moisture & wind','NWS hourly forecast  ·  Next ' + (rows.length-1) + ' hours',
      'Temperature and dew point come closest ' + when + (p.rh == null ? '' : ', with humidity near ' + p.rh + '%'),
      wxPlot(rows,i,false), metric('Air temperature',wxDeg(p.temp),when) +
      metric('Dew point',wxDeg(p.lo),p.rh == null ? 'At the same hour' : p.rh + '% relative humidity') +
      metric('Wind',p.mph == null ? '—' : ((p.dir ? p.dir + ' ' : '') + p.mph + ' mph'),p.mph == null ? 'No hourly wind available' : when),
      'National Weather Service  ·  A smaller gap means more humid air. The vertical line marks the smallest gap.');
  }

  // Save just two distinct editions for this location. Only attribute a value
  // to a cycle if that cycle actually covers the hour (some series stitch runs).
  function cycleMemory(series, start) {
    var key = placeKey(), store;
    try { store = JSON.parse(lsGet(trendKey,'')); } catch (e) {}
    if (!store || store.key !== key || !store.models || typeof store.models !== 'object') store = { key:key, models:{} };
    series.forEach(function (s) {
      if (!s.segs || !s.segs.length) return;   // v3.205.0: Open-Meteo's models know their run too (cmpFree)
      var name = s.m[0], last = store.models[name], vals = {}, run = s.newest;
      if (!Number.isFinite(run) || run <= start-24*HOUR || run > Date.now() || (last && last.run > run)) return;
      s.rows.forEach(function (r) {
        if (r.t >= start && r.t <= start + 48*HOUR && Number.isFinite(r.T) &&
            s.segs.some(function (sg) { return sg.run === run && r.t > sg.from && r.t <= sg.to; })) vals[r.t] = r.T;
      });
      if (!Object.keys(vals).length) return;
      var prev = last && last.run === run ? last.prev : last;
      if (prev && prev.run < run && run-prev.run <= 24*HOUR && prev.vals) {
        s.previous = { run:prev.run, vals:prev.vals };
      }
      store.models[name] = { run:run, vals:vals, prev:s.previous };
      s.current = vals;
    });
    lsSet(trendKey,JSON.stringify(store));
  }
  function segGuidance(st) {
    var d = deskData('guidance'), h = deskHours(25);
    if (!d || !d.s || h.length < 25) return false;
    var indices = [6,12,18,24], paths = d.s.map(function (s) {
      var by = {}; s.rows.forEach(function (r) { by[r.t] = r.T; });
      return { m:s.m, src:s.src, rows:s.rows, segs:s.segs, newest:s.newest, values:indices.map(function (i) { return by[h[i].at]; }) };
    }).filter(function (s) { return s.values.every(Number.isFinite); });
    var nws = indices.map(function (i) { return h[i].temp; });
    if (paths.length < 2 || !nws.every(Number.isFinite)) return false;
    cycleMemory(paths,h[0].at);
    var focus = 0, max = -1, range;
    indices.forEach(function (i,j) {
      var ts = paths.map(function (s) { return s.values[j]; }), low = Math.min.apply(null,ts), high = Math.max.apply(null,ts);
      if (high-low > max) { max = high-low; focus = j; range = wxDeg(low) + ' to ' + wxDeg(high); }
    });
    var at = h[indices[focus]].at, when = localLabel(at), biggest = null;
    var grid = '<div class="wx-grid"><div><b>Temp °F</b>' + indices.map(function (i,j) {
      return '<b class="'+(focus === j ? 'wx-focus' : '')+'">'+esc(localLabel(h[i].at))+'</b>';
    }).join('') + '<b>Shift</b></div>';
    paths.sort(function (a,b) { return b.values[focus]-a.values[focus]; });
    [{m:['','NWS'],values:nws}].concat(paths).forEach(function (s,k) {
      var delta = s.previous && Number.isFinite(s.current[at]) && Number.isFinite(s.previous.vals[at]) ?
        Math.round(s.current[at])-Math.round(s.previous.vals[at]) : null;
      if (delta != null && (!biggest || Math.abs(delta) > Math.abs(biggest.delta))) biggest = { name:s.m[1], delta:delta };
      grid += '<div><b>'+esc(s.m[1])+'</b>'+s.values.map(function (v,j) {
        var diff = Math.round(v)-Math.round(nws[j]);
        return '<span class="'+(j===focus?'wx-focus':'')+'" style="background-color:rgba('+(diff<0?'54,166,255':'255,133,76')+','+(k?Math.min(.68,Math.abs(diff)*.09):0)+')">'+wxDeg(v)+'</span>';
      }).join('')+'<span>'+(delta==null?'—':(delta>0?'+':'')+wxDeg(delta))+'</span></div>';
    });
    deskFrame(st,'Model guidance','Temperature  ·  Next 24 hours',paths.length + ' models range from ' +
      range + ' at ' + when, grid+'</div><div class="wx-key">'+wxKey('#4f9cdf','Cooler than NWS')+wxKey('#ed976a','Warmer than NWS')+'</div>',
      metric('Widest spread',range,when) + metric('NWS forecast',wxDeg(nws[focus]),'At the highlighted hour') +
      (biggest ? metric('Largest shift',(biggest.delta>0?'+':'')+wxDeg(biggest.delta),biggest.name + ' vs. prior saved run') :
        metric('Compared',paths.length + ' models','Four shared forecast hours')),
      'NWS  ·  Models via ' + modelSrc(paths) + '  ·  Shift compares the highlighted hour with the previous saved run. A dash means no comparison.','wx-models');
  }

  // Terminal TV · Storm. A separate, time-stamped observation stays on air
  // through forecast panels. Never reuse a frame or a track at another place.
  var watch = null;
  function recentScan(t, now) { return Number.isFinite(t) && t <= now && now-t < 12*MIN; }
  function watchMap(d, small, overlay, tag) {
    var V = d.V, proj = V.proj;
    if (!d.base) {
      var near = function (s) {
        var dx = 2.5 / Math.max(.2, Math.cos(V.latC*Math.PI/180));
        return s.b[2] >= V.lonC-dx && s.b[0] <= V.lonC+dx && s.b[3] >= V.latC-2 && s.b[1] <= V.latC+2;
      };
      var bm = BASEMAP.build(proj,1000,640);
      near.fine = true; var land = OLMAP.path(d.geo,d.geo.states,proj,near), counties = OLMAP.path(d.geo,d.geo.counties,proj,near);
      d.base = '<rect width="1000" height="640" fill="#07172c"/>' + (bm ? BASEMAP.under(bm) : '') +
        '<path d="'+land+'" fill="#1b354b"/>' + (bm ? BASEMAP.top(bm) : '') +
        (d.image?'<image href="'+esc(d.image.src)+'" x="'+(500-d.w/2)+'" y="'+(320-d.h/2)+'" width="'+d.w+'" height="'+d.h+
          '" transform="rotate('+(V.rot*180/Math.PI)+' 500 320)" preserveAspectRatio="none"/>':'') +
        '<path d="'+counties+'" fill="none" stroke="#d1e5f9" stroke-width="1.5" opacity=".33"/>' +
        '<path d="'+land+'" fill="none" stroke="#c6ddf4" stroke-width="2.5" opacity=".72"/>';
    }
    // The enlarged, rotated export extends into the SVG letterbox without a
    // clip. The inset and main map can be mounted at the same time.
    var id = tag ? 'wx-edge-' + tag : small ? 'wx-inset-edge' : 'wx-track-edge';
    return '<svg viewBox="0 0 1000 640" aria-label="Observed radar centered on '+esc(city())+'" role="img">' +
      '<defs><clipPath id="'+id+'"><rect width="1000" height="640"/></clipPath></defs><g clip-path="url(#'+id+')">' + d.base +
      '<circle cx="500" cy="320" r="208" fill="none" stroke="#d3eeff" stroke-width="'+(small?5:2)+'" opacity=".6" stroke-dasharray="9 8"/>' +
      (overlay || '') + '<circle cx="500" cy="320" r="'+(small?21:8)+'" fill="#fff" stroke="#071324" stroke-width="'+(small?9:4)+'"/></g></svg>';
  }
  function inStorm() {   // v3.181.0: and on My Weather while echoes are inside 30 miles
    return S.on && !CFG.demo && $('tvEl') && ($('tvEl').dataset.program === 'storm' || NOWL.show()) && currentLat && currentLon;
  }
  function observe() {
    if (!inStorm()) return Promise.resolve(null);
    if (!watch || watch.key !== placeKey()) watch = {key:placeKey(), tried:0};
    var w = watch;
    if (w.pending) return w.pending;
    if (Date.now()-w.tried < MIN) return Promise.resolve(w);
    w.tried = Date.now();
    // Limit the time the rundown waits, not the life of an observation.
    // Even a slow response can still be useful after the next panel starts.
    var request = w.tried;
    function arrived() {
      if (w !== watch || w.key !== placeKey() || !inStorm()) return;
      paintMonitor(w);
      if (CFG.seg === 'tracks' && S.cur && S.cur.id === 'tracks' && !S.dur &&
          stage().querySelector('.tv-msg') && nearestTrack(w,true)) go(0);
    }
    var picture = HRMAP.tvMosaic().then(function (d) {
      if (w !== watch || !d || !recentScan(d.at,Date.now()) || (w.frame && d.at <= w.frame.at)) return;
      w.frame = d; arrived();
    }).catch(function () {});
    if (!w.towns) usPlaces().then(function (g) {
      if (g && g.places && w === watch) w.towns = g.places.filter(function (p) {
        return p[3] >= .4 && Math.abs(p[1]-currentLat)<1.6 && miles(+currentLat,+currentLon,p[1],p[2])<=75;
      });
    }).catch(function () {});
    var tracks = HRMAP._cells.get().then(function (a) {
      if (w !== watch || !a || request < (w.lastCells || 0)) return;
      w.lastCells = request; w.cells = a; arrived();
    }).catch(function () {});
    var limit = new Promise(function (ok) { setTimeout(ok,12000); });
    w.pending = Promise.race([Promise.all([picture,tracks]),limit]).then(function () {
      w.pending = null;
      if (watch === w) paintMonitor(w);
      return w;
    });
    return w.pending;
  }
  function paintMonitor(w) {
    var box = q('#tvEl .wx-monitor');
    if (!box || !inStorm() || w.key !== placeKey()) return;
    var d = w.frame;
    if (!d || !recentScan(d.at,Date.now())) {
      box.removeAttribute('data-at');
      var onRadar = S.cur && (S.cur.id === 'radar' || S.cur.id === 'radar2');
      box.textContent = w.pending && !d ? 'Loading radar' : onRadar ? 'Mosaic unavailable' : 'Radar unavailable';
    } else if (box.dataset.at !== String(d.at)) {
      box.dataset.at = d.at;
      box.innerHTML = watchMap(d,true) + '<span>Radar  ·  ' + esc(clock(d.at)) + '</span>';
    }
  }
  function syncWatch() {
    var box = q('#tvEl .wx-monitor');
    if (!box) return;
    if (!inStorm()) {
      if (watch) { watch = null; clearInterval(S.watchTimer); S.watchTimer = null; }
      box.hidden = true; box.innerHTML = ''; box.removeAttribute('data-at'); return;
    }
    box.hidden = false;
    if (!watch || watch.key !== placeKey()) { box.innerHTML = ''; box.removeAttribute('data-at'); }
    if (!S.watchTimer) S.watchTimer = setInterval(function () {
      syncWatch();
      if (!inStorm()) return;
      if (S.cur && S.cur.id === 'tracks' && S.dur && stage().querySelector('.wx-track')) {
        if (!drawTrack(stage())) {
          stage().innerHTML = '';
          if (segSix(stage()) === false) {
            head('Storm tracking',city()); lead('');
            stage().innerHTML = '<div class="tv-msg">No recent track available</div>';
          }
        }
        fitHead();
      }
    },15000);
    observe(); paintMonitor(watch);
  }

  // Motion is reported FROM true north in knots. Use great-circle along-
  // and cross-track distances to the cell center. Never extend the projection
  // beyond 30 minutes from its scan or interpret it as a warning footprint.
  function cellTrack(c, now, towns, lat, lon) {
    var R = 3958.8, rad = Math.PI/180;
    if (!recentScan(c.t,now) || ![c.lat,c.lon,c.drct,c.sknt].every(Number.isFinite) ||
        Math.abs(c.lat)>90 || Math.abs(c.lon)>180 || c.drct<0 || c.drct>360 || c.sknt<3 || c.sknt>120) return null;
    var speed = c.sknt*1.15078, to = (c.drct+180)%360, bearing = to*rad, start = c.lat*rad;
    function point(min) {
      var d = speed*min/(60*R), y = Math.asin(Math.sin(start)*Math.cos(d)+Math.cos(start)*Math.sin(d)*Math.cos(bearing));
      var dx = Math.atan2(Math.sin(bearing)*Math.sin(d)*Math.cos(start),Math.cos(d)-Math.sin(start)*Math.sin(y));
      return [(c.lon+dx/rad+540)%360-180,y/rad];
    }
    function pass(name,la,lo,home) {
      var delta = miles(c.lat,c.lon,la,lo)/R, dx = (lo-c.lon)*rad, y = la*rad;
      var br = Math.atan2(Math.sin(dx)*Math.cos(y),Math.cos(start)*Math.sin(y)-Math.sin(start)*Math.cos(y)*Math.cos(dx));
      var along = Math.atan2(Math.sin(delta)*Math.cos(br-bearing),Math.cos(delta))*R;
      var across = Math.abs(Math.asin(Math.sin(delta)*Math.sin(br-bearing))*R);
      var min = 60*along/speed, time = c.t + min*MIN;
      if (across>3 || time<=now || min>30) return null;
      return {name:name,lat:la,lon:lo,time:time,home:home,miss:across};
    }
    var dist = miles(c.lat,c.lon,lat,lon);
    if (!(dist <= 34)) return null;
    var home = pass(city(),lat,lon,true), hits = home ? [home] : [];
    towns.forEach(function (p) {
      if (Math.abs(p[1]-lat)>1.6 || p[0]===city() || miles(lat,lon,p[1],p[2])<1.5) return;
      var hit = pass(p[0],p[1],p[2],false);
      if (hit && !hits.some(function (x) { return x.name===hit.name; })) hits.push(hit);
    });
    hits.sort(function (a,b) { return a.time-b.time; });
    if (home && hits.indexOf(home)>=3) hits = [hits[0],hits[1],home];
    return {cell:c,point:point,speed:Math.round(speed),dir:bearings[Math.round(to/22.5)%16],
      dist:dist,home:home,hits:hits.slice(0,3)};
  }
  function nearestTrack(w, quick) {
    var now = Date.now(), d = w && w.frame;
    if (!d || w.key !== placeKey() || !recentScan(d.at,now) || !w.cells || !inStorm()) return null;
    var pick = null;
    w.cells.forEach(function (c) {
      if (Math.abs(c.t-d.at)>6*MIN) return;
      var t = cellTrack(c,now,[],+currentLat,+currentLon);
      if (t && (!pick || (t.home && !pick.home) || (!!t.home===!!pick.home && t.dist<pick.dist))) pick = t;
    });
    if (!pick || quick) return pick;
    return cellTrack(pick.cell,now,w.towns || d.cities,+currentLat,+currentLon);
  }
  function radarNames(d, boxes, t) {
    var proj = d.V.proj, overlay = '';
    var drawnLabel = document.createElement('canvas').getContext('2d');
    function name(n,la,lo,home,highlight) {
      var p = proj(lo,la), x = p[0], y = p[1], fs = home?29:23;
      drawnLabel.font = '700 '+fs+'px "Public Sans", system-ui, Arial, sans-serif';
      var width = drawnLabel.measureText(n).width+20;
      if (x<12 || x>988 || y<12 || y>575) return false;
      function blocked(b) { return boxes.some(function (z) { return z[0]<b[2] && z[1]<b[3] && z[2]>b[0] && z[3]>b[1]; }); }
      if (!home && blocked([x-7,y-7,x+7,y+7])) return false;
      var spots = [[x,y+53],[x,y-30],[x+width/2+24,y+9],[x-width/2-24,y+9],[x,y+81],[x,y-58]];
      return spots.some(function (s) {
        var b = [s[0]-width/2,s[1]-fs-3,s[0]+width/2,s[1]+10];
        if (b[0]<8 || b[1]<8 || b[2]>992 || b[3]>625 || blocked(b)) return false;
        boxes.push(b,[x-8,y-8,x+8,y+8]);
        var color = highlight ? '#ffdb87' : '#f2f7ff';
        if (!home) overlay += '<circle cx="'+x+'" cy="'+y+'" r="5" fill="'+color+'" stroke="#041324" stroke-width="2"/>';
        overlay += '<text x="'+s[0]+'" y="'+s[1]+'" class="wx-place" fill="'+color+'" font-size="'+fs+'" text-anchor="middle">'+esc(n)+'</text>';
        return true;
      });
    }
    name(city(),+currentLat,+currentLon,true,t && t.home);
    var seen = [city()];
    if (t) t.hits.forEach(function (p) { if (!p.home) { name(p.name,p.lat,p.lon,false,true); seen.push(p.name); } });
    d.cities.some(function (p) {
      if (Math.abs(p[1]-currentLat)<1 && seen.indexOf(p[0])<0 && miles(+currentLat,+currentLon,p[1],p[2])>3 && name(p[0],p[1],p[2])) seen.push(p[0]);
      return seen.length >= 13;
    });
    return overlay;
  }
  function drawTrack(st) {
    var t = nearestTrack(watch);
    if (!t) return false;
    var d = watch.frame, c = t.cell, proj = d.V.proj, xy = proj(c.lon,c.lat), end = t.point(30), dest = proj(end[0],end[1]);
    var hit = t.hits.length, label = [c.rad,c.id].filter(Boolean).join(' ') || 'Radar cell';
    var arrow = 'M'+xy.join(' ')+'L'+dest.join(' ');
    var overlay = '<path d="'+arrow+'" stroke="#041424" stroke-width="10"/><path d="'+arrow+'" stroke="#ffd378" stroke-width="6" stroke-dasharray="13 7"/>';
    var a = Math.atan2(dest[1]-xy[1],dest[0]-xy[0])*180/Math.PI;
    overlay += '<path transform="translate('+dest.join(' ')+') rotate('+a+')" d="M0 0L-23 -12L-17 0L-23 12Z" fill="#ffd378" stroke="#051427" stroke-width="3"/>';
    overlay += '<circle cx="'+xy[0]+'" cy="'+xy[1]+'" r="15" fill="none" stroke="#fff" stroke-width="5"/>';
    var boxes = [[xy[0]-19,xy[1]-19,xy[0]+19,xy[1]+19],[482,302,518,338],[0,0,260,54],[0,580,1000,640]];
    for (var j = 1; j <= 15; j++) {
      var xj = xy[0]+(dest[0]-xy[0])*j/15, yj = xy[1]+(dest[1]-xy[1])*j/15;
      if (xj>0 && xj<1000 && yj>0 && yj<640) boxes.push([xj-6,yj-6,xj+6,yj+6]);
    }
    overlay += radarNames(d, boxes, t);
    var side = '<div class="wx-cell"><span>'+esc(label)+'  ·  '+esc(clock(c.t))+'</span><b>'+t.dir+' '+t.speed+' mph</b><small>Center '+Math.round(t.dist)+' mi from '+esc(city())+' at scan</small></div>';
    if (hit) {
      side += '<div class="wx-passes"><h3>Estimated closest passes</h3>'+t.hits.map(function (p) {
        return '<div><b>'+esc(p.name)+'</b><span>~'+esc(clock(p.time))+'</span></div>';
      }).join('')+'<small>Within 3 mi of the projected center line</small></div>';
    } else {
      side += metric('Projection','30 min','From the cell scan, if motion holds') + metric('Peak echo',Number.isFinite(c.dbz)? Math.round(c.dbz)+' dBZ':'—','Radar reflectivity');
    }
    deskFrame(st,'Storm motion','Observed radar  ·  '+clock(d.at)+'  ·  Cell scan  '+clock(c.t),
      'Moving '+t.dir+' at '+t.speed+' mph'+(t.home ? '  ·  Closest to '+city()+' around '+clock(t.home.time)+' if motion holds' : '  ·  Dashed line shows projected motion'),
      '<div class="wx-map">'+watchMap(d,false,overlay)+'</div><div class="wx-key">'+wxKey('#fff','Observed center')+wxKey('#ffd378','30 min projection')+'<span>25 mi ring</span></div>',
      side,'NOAA radar  ·  IEM cell tracks  ·  Times estimate the closest pass of the cell center. Impacts can begin earlier or elsewhere. Follow NWS warnings.','wx-track');
    return true;
  }
  function segSix(st) {
    var rows = deskHours(6), src = hours(6);
    if (rows.length < 6) return false;
    var wind = null, rain = null, thunder = -1;
    var cards = rows.map(function (r,i) {
      var p = src[i], sf = p.shortForecast || '', th = /thunder/i.test(sf);
      if (th && thunder < 0) thunder = i;
      if (r.mph != null && (!wind || r.mph > wind.mph)) wind = r;
      if (r.pop != null && (!rain || r.pop > rain.pop)) rain = r;
      return '<div'+(th?' class="wx-thunder"':'')+'><b>'+esc(evClock(r.at))+'</b><i>'+
        (typeof wxColor==='function' ? wxColor(sf,dark(Math.max(Date.now(),r.at+HOUR/2)),r.pop) : '')+'</i><strong>'+
        (r.temp==null?'—':wxDeg(r.temp))+'</strong><div class="wx-bar"><span style="height:'+(r.pop || 0)+'%"></span><b>'+
        (r.pop==null?'—':r.pop+'%')+'</b></div><small>'+(r.mph==null?'—':esc((r.dir?r.dir+' ':'')+r.mph+' mph'))+'</small></div>';
    }).join('');
    var summary = thunder >= 0 ? 'Thunder in the forecast '+localLabel(rows[thunder].at) :
      rain && rain.pop < 15 ? 'Dry through '+evClock(rows[5].at+HOUR) :
      rain ? 'Precipitation chances peak at '+rain.pop+'% around '+evClock(rain.at) : 'Local temperature, precipitation chances and wind';
    deskFrame(st,'The next six hours','NWS hourly forecast  ·  '+localLabel(rows[0].at)+' to '+evClock(rows[5].at+HOUR),
      summary,'<div class="wx-six">'+cards+'</div><div class="wx-key">'+wxKey('#46baf7','Precipitation chance')+(thunder>=0?wxKey('#ffc062','Thunder mentioned'):'')+'</div>',
      metric('Peak chance',rain ? rain.pop+'%' : '—',rain && rain.pop ? 'Precipitation at '+evClock(rain.at) : 'Precipitation')+
      metric('Peak wind',wind ? wind.mph+' mph' : '—',wind ? ((wind.dir ? wind.dir+'  ·  ' : '')+evClock(wind.at)) : 'No hourly wind available')+
      metric('Thunder',thunder>=0 ? evClock(rows[thunder].at) : '—',thunder>=0?'First NWS mention':'No mention in these hours'),
      'National Weather Service  ·  Hourly chances cover any precipitation. Wind speeds are sustained forecasts, excluding gusts.','wx-timeline');
  }


  /* Storm • amounts keep their native windows. Exclude missing hours, grid
     gaps and partial ensemble members instead of filling them with zeroes. */
  function gridAmount(series,a,b) {
    if (!series || !series.values || !/(mm|cm|:m)$/.test(series.uom || '')) return null;
    var end=a, valid=true;
    series.values.forEach(function (p) {
      var w=vt(p.validTime);
      if (!w || w[1]<=a || w[0]>=b) return;
      if (Math.max(a,w[0])!==end || !Number.isFinite(p.value) || p.value<0) valid=false;
      end=Math.min(b,w[1]);
    });
    return valid && end===b ? total(series,a,b) : null;
  }
  function distribution(data, key, a, n) {
    if (!data || !data.t || !data.runs) return null;
    var start=data.t.indexOf(a+HOUR);
    if (start<0) return null;
    for (var i=0;i<n;i++) if (data.t[start+i]!==a+(i+1)*HOUR) return null;
    var values=[];
    data.runs.forEach(function (r) {
      var x=r[key] && r[key].slice(start,start+n);
      if (x && x.length===n && x.every(function (v) { return Number.isFinite(v) && v>=0; }))
        values.push(x.reduce(function (u,v) { return u+v; },0));
    });
    if (values.length<40) return null;
    values.sort(function (a,b) { return a-b; });
    function pct(p) { return values[Math.round(p*(values.length-1))]; }
    return { lo:pct(.1), mid:pct(.5), hi:pct(.9), count:values.length,
      share:function (inches) { return Math.round(100*values.filter(function (x) { return x+1e-8>=inches; }).length/values.length); } };
  }
  function meter(label, frac, value, tint) {
    return '<div class="wx-meter"><span>'+esc(label)+'</span><div><i style="width:'+Math.min(100,100*frac)+'%;--ink:'+tint+'"></i></div><b>'+esc(value)+'</b></div>';
  }
  function segOdds(st) {
    var snow=S.cur.id==='snowOdds', a=Math.ceil(Date.now()/HOUR)*HOUR, n=24, b=a+n*HOUR;
    var d=distribution(deskData(S.cur.id),snow?'S':'P',a,n);
    if (!d || d.hi<(snow ? .1 : .01)) return false;
    var g=EX.grid, nws=gridAmount(g && (snow ? g.snow : g.qpf),a,b);
    var amount=function (v) { return v.toFixed(snow?1:2)+'″'; };
    // Amounts that divide these runs. Fixed at 2 to 12 inches, a light snow
    // was five empty bars.
    var marks=snow ? (d.hi<1?[.1,.25,.5,1,2]:d.hi<4?[.5,1,2,3,4]:[2,4,6,8,12]) :
      d.hi<.4?[.01,.05,.1,.25,.5]:d.hi<1?[.1,.25,.5,.75,1]:[.5,1,2,3,4];
    var bars=marks.map(function (v,i) {
      var p=d.share(v);
      return meter(v+'″',p/100,p+'%',snow?['#64dfff','#67caff','#889dfa','#aa9aff','#e0b4ff'][i]:'#5ce3c6');
    }).join('');
    var plot='<div class="wx-meters"><h3>Share of runs reaching at least</h3>'+bars+'</div>';
    var side=(nws!=null?metric('NWS forecast',amount(nws),'Grid estimate for this window'):'')+
      metric('Ensemble median',amount(d.mid),d.count+' complete runs')+
      metric('Middle 80%',amount(d.lo)+'–'+amount(d.hi),'10th to 90th percentile');
    deskFrame(st,snow?'Snowfall confidence':'Precipitation outlook',clockSpan(a,b),
      snow?'New snow over 24 hours':'24-hour liquid equivalent',plot,side,
      'ECMWF ensemble via Open-Meteo · '+(snow?'10:1 snow ratio · ':'')+'Model frequencies are separate from the official forecast.','wx-odds');
  }
  // The most hazardous type among the hours that are likely enough to count,
  // so an hour of freezing rain is not hidden behind a slightly likelier hour
  // of snow. Under 15% the forecast is dry, as in The week ahead.
  var HAZARD=['ice','mix','thunder','snow','rain'];
  function periodType(rows) {
    var peak=rows.reduce(function (p,q) { return (q.pop??-1)>(p.pop??-1)?q:p; });
    if (peak.pop==null) return {peak:peak,ty:''};
    if (peak.pop<15) return {peak:peak,ty:'dry'};
    var floor=Math.min(25,peak.pop);
    var ty=HAZARD.find(function (k) { return rows.some(function (r) { return r.ty===k && r.pop>=floor; }); });
    return {peak:peak,ty:ty||peak.ty||''};
  }
  // Local clock hours, even across a daylight-saving change. A window
  // requires three consecutive reports and never borrows the next day's data.
  function commuteWindows() {
    var rows=deskHours(36), hp=hours(36), windows=[];
    var fmt=locDTF({hour:'numeric',hourCycle:'h23'}), day=locDTF({weekday:'short'});
    rows.forEach(function (r,i) {
      var local=+fmt.format(new Date(r.at));
      if ((local!==6 && local!==15) || windows.length===2 || i+3>rows.length) return;
      var part=rows.slice(i,i+3);
      if (!part.every(function (h) { return Number.isFinite(h.temp) && Number.isFinite(h.pop); })) return;
      part.forEach(function (h,j) { h.ty=typeAt(h.at+1,hp[i+j]); });
      var kind=periodType(part), peak=kind.peak;
      var when=day.format(new Date(r.at))+' '+(local===6?'6–9 AM':'3–6 PM');
      var weather=kind.ty==='dry'?'Dry':(TYPE_WORD[kind.ty]||'Precip.')+' '+peak.pop+'%';
      windows.push('<div><span>'+esc(when)+'</span><b>'+esc(weather)+'</b><small>'+wxDeg(r.temp)+' → '+wxDeg(part[2].temp)+'</small></div>');
    });
    return windows.length===2?'<div class="wx-commute">'+windows.join('')+'</div>':'';
  }

  function stormTimeline(st) {
    var winter=S.cur.id==='changeover', h=deskHours(24), g=EX.grid;
    if (h.length<24) return false;
    var hp=hours(24), a=h[0].at, b=a+24*HOUR, blocks=[];
    h.forEach(function (r,i) { r.ty=typeAt(r.at+1,hp[i]); });
    var colors={dry:'#7f95ad',snow:'#8bd8ff',mix:'#c49cff',ice:'#ff8bc3',rain:'#6de0c3',thunder:'#ffd084'};
    var label={dry:'Dry',snow:'Snow',mix:'Mix',ice:'Ice',rain:'Rain',thunder:'Storms'};
    var wet=h.filter(function (r) { return r.ty && r.pop>=25; });
    if (!wet.length || (winter && !wet.some(function (r) { return /snow|mix|ice/.test(r.ty); }))) return false;
    for (var i=0;i<24;i+=3) {
      var x=h.slice(i,i+3), period=periodType(x), best=period.peak;
      var wind=x.map(function (r) { return r.mph; }).filter(Number.isFinite);
      var kind=period.ty, color=colors[kind]||'#a8bbce', mph=wind.length?Math.max.apply(null,wind):null;
      blocks.push('<div style="--phase:'+color+'"><strong>'+esc(hr(x[0].at))+'</strong><div class="wx-vbar"><b>'+
        (best.pop==null?'—':best.pop+'%')+'</b><div><i style="height:'+(best.pop||0)+'%"></i></div></div><span>'+esc(label[kind]||'—')+'</span><b>'+
        (x[0].temp==null?'—':wxDeg(x[0].temp))+'</b><small>'+(mph==null?'—':mph?mph+' mph':'Calm')+'</small></div>');
    }
    var top=wet.reduce(function (p,q) { return q.pop>p.pop?q:p; });
    var snow=gridAmount(g && g.snow,a,b), ice=gridAmount(g && g.ice,a,b), rain=gridAmount(g && g.qpf,a,b);
    var changes=wet.filter(function (r,i) { return !i || wet[i-1].ty!==r.ty; });
    var change=changes[1], focus=change || top;
    var side=metric(change?'Type change':'Highest chance',hr(focus.at),TYPE_WORD[focus.ty]+' · '+focus.pop+'%')+
      (winter && snow!=null?metric('New snow',snow.toFixed(1)+'″','24-hour forecast'):'')+
      (winter && ice>0?metric('Ice accretion',ice.toFixed(2)+'″','24-hour forecast'):
        !winter && rain!=null?metric('Liquid total',rain.toFixed(2)+'″','24-hour forecast'):
        metric('Last '+TYPE_WORD[wet[wet.length-1].ty].toLowerCase()+' hour',hr(wet[wet.length-1].at),'At 25% or more in this window'));
    var first=wet[0];
    deskFrame(st,winter?'Snow & ice timing':'Rain timing',clockSpan(a,b),
      TYPE_WORD[first.ty]+' '+(first===h[0]?'this hour':'possible by '+hr(first.at))+(change?' · '+TYPE_WORD[change.ty]+' by '+hr(change.at):''),
      '<div class="wx-timecols">'+blocks.join('')+'</div>'+commuteWindows(),side,
      'NWS forecast · Each 3-hour period shows the peak chance, the most hazardous type likely, the starting temperature and the strongest sustained wind.','wx-timing');
  }
  // NWS map services return UTC as either epoch milliseconds or US dates
  // without an offset. Match each raster pixel with its own issue record.
  function mapTime(t) {
    if (typeof t==='number') return t;
    var m=/^(\d+)\/(\d+)\/(\d{4})(?: (\d+):(\d+):(\d+) (AM|PM))?$/.exec(t);
    return m ? Date.UTC(+m[3],m[1]-1,+m[2],(+m[4]||0)%12+(m[7]==='PM'?12:0),+m[5]||0,+m[6]||0) : NaN;
  }
  function guidanceRows(d,now) {
    var rows=(d && d.results)||[], out=[], issue=0;
    [1,3,6,12].forEach(function (hour,i) {
      var img=rows.find(function (r) { return r.layerId===3+4*i && r.attributes; });
      if (!img) return;
      var a=img.attributes, mm=Number(a['Service Pixel Value']);
      var footprint=rows.find(function (r) { return r.layerId===2+4*i && r.attributes && r.attributes.objectid &&
        r.attributes.objectid===a.objectid && +r.attributes.idp_fcst_hour===hour; });
      if (!footprint || !Number.isFinite(mm) || mm<=0) return;
      var t=mapTime(footprint.attributes.idp_issueddate);
      if (!(t<=now && now-t<=12*HOUR)) return;
      issue=Math.max(issue,t);
      out.push({hour:hour,ffg_mm:mm,at:t});
    });
    out=out.filter(function (r) { return r.at===issue; });
    return out.length>=2 ? {ffg:out,at:issue} : null;
  }
  // The map service answers from several copies. For the same point some of
  // them return NoData, for one duration or for all, and the next request
  // succeeds. Ask up to four times and keep the fullest answer, then try the
  // Iowa Environmental Mesonet's copy of the same grid.
  function fetchGuidance() {
    var x=+currentLon, y=+currentLat, best=null;
    var url='https://mapservices.weather.noaa.gov/raster/rest/services/precip/rfc_gridded_ffg/MapServer/identify?geometry='+
      x.toFixed(4)+','+y.toFixed(4)+'&geometryType=esriGeometryPoint&sr=4326&layers=all&tolerance=0&mapExtent='+
      [x-1,y-1,x+1,y+1].join(',')+'&imageDisplay=900,800,96&returnGeometry=false&f=json';
    function ask(n) {
      return getJSON(url+'&_='+Date.now()).then(function (j) { return guidanceRows(j,Date.now()); },function () { return null; }).then(function (g) {
        if (g && (!best || g.ffg.length>best.ffg.length)) best=g;
        if ((best && best.ffg.length>=3) || n>=4) return best;
        return wait(500).then(function () { return ask(n+1); });
      });
    }
    return ask(1).then(function (g) {
      return g || getJSON(IEMA+'/api/1/ffg_bypoint.json?lat='+y.toFixed(3)+'&lon='+x.toFixed(3)).then(function (j) { return iemGuidance(j,Date.now()); });
    });
  }
  function iemGuidance(j,now) {
    var raw=String((j && j.forecast_initial_time) || ''), at=Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(raw) ? raw : raw.replace(' ','T')+'Z');
    if (!(at<=now && now-at<=12*HOUR)) return null;
    var out=((j && j.ffg)||[]).filter(function (r) { return Number.isFinite(r.ffg_mm) && r.ffg_mm>0; })
      .map(function (r) { return {hour:+r.hour,ffg_mm:r.ffg_mm,at:at}; });
    return out.length>=2 ? {ffg:out,at:at} : null;
  }
  function snowRows(j,now) {
    return ((j && j.features)||[]).map(function (f) {
      var p=f.attributes||{}, q=f.geometry||{}, t=p.lsr_validtime;
      if (p.descript!=='Snow' || !Number.isFinite(q.x) || !Number.isFinite(q.y) ||
          !Number.isFinite(t) || t>now || t<=now-3*HOUR || !p.loc_desc ||
          miles(+currentLat,+currentLon,q.y,q.x)>50) return null;
      return {t:t,la:q.y,lo:q.x,type:'SNOW',unit:p.units,city:lsrTown(p.loc_desc),mag:p.magnitude};
    }).filter(Boolean).sort(function (a,b) { return b.t-a.t; });
  }
  async function prepareReports() {
    // Reuse the live desk's reports when available. Otherwise query just
    // the surrounding NWS reports, independently of IEM availability.
    var key=placeKey(), x=+currentLon, y=+currentLat;
    if (!recentSnow().length) {
      var url='https://mapservices.weather.noaa.gov/vector/rest/services/obs/nws_local_storm_reports/MapServer/0/query?where='+
        encodeURIComponent("descript='Snow'")+'&geometry='+[x-2,y-1,x+2,y+1].join(',')+
        '&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=lsr_validtime,descript,loc_desc,magnitude,units&returnGeometry=true&outSR=4326&f=json';
      var j=await getJSON(url);
      if (key!==placeKey()) return null;
      if (!recentSnow().length) snowLog={key:key,rows:snowRows(j,Date.now())};
    }
    if (!recentSnow().length) return null;
    return {terrain:await HRMAP.tvMosaic('terrain')};
  }

  function segRunoff(st) {
    var d=deskData('runoff'), by={}, g=EX.grid;
    if (!d || Date.now()-d.at>12*HOUR) return false;
    ((d && d.ffg)||[]).forEach(function (r) {
      if (Number.isFinite(r.ffg_mm) && r.ffg_mm>0) by[r.hour]=r.ffg_mm/25.4;
    });
    // Where two forecast centers' grids meet, a longer period can carry a
    // lower figure than a shorter one. Leave that one out.
    var least=0, periods=[1,3,6,12,24].filter(function (i) { if (!by[i] || by[i]+.005<least) return false; least=by[i]; return true; });
    if (periods.length<2) return false;
    var max=Math.max.apply(null,periods.map(function (i) { return by[i]; }));
    var bars=periods.map(function (i) { return meter(i+' hr',by[i]/max,by[i].toFixed(2)+'″','#58dfc4'); }).join('');
    // Every six hours that start on the hour in the next three days, or before
    // the end of the rain in the forecast if that is later. Some
    // offices issue amounts by the hour, not in six-hour blocks.
    var peak=null, from=Math.ceil(Date.now()/HOUR)*HOUR, e=event();
    var last=Math.max(from+72*HOUR,e && !evWinter(e) ? e.b-6*HOUR : 0);
    for (var t=from;t<=last;t+=HOUR) {
      var q=gridAmount(g && g.qpf,t,t+6*HOUR);
      if (q!=null && (!peak || q>peak.v+.005)) peak={v:q,a:t,b:t+6*HOUR};
    }
    var side=(by[6]?metric('6-hour guidance',by[6].toFixed(2)+'″','Local basin estimate'):'')+
      (peak?metric('NWS forecast',peak.v.toFixed(2)+'″',peak.v<.005?'No rain in the next three days':'Wettest 6 hours · '+clockSpan(peak.a,peak.b)):'')+
      (by[1]?metric('1-hour guidance',by[1].toFixed(2)+'″','Short bursts can overwhelm drainage.'):metric('Guidance issued',clock(d.at),'NWS River Forecast Centers'));
    deskFrame(st,'Flash flood guidance','Estimated rainfall needed for small streams to flood',
      'Rainfall thresholds by duration','<div class="wx-meters"><h3>Guidance at this location</h3>'+bars+'</div>',side,
      'NWS River Forecast Centers · Issued '+evWhen(d.at)+' · Local flooding can occur below these estimates. Follow NWS warnings.','wx-odds');
  }


  var PRESSURE=[1000,975,950,925,900,850,800,750,700,650,600,550,500];
  function fetchColumn() {
    var vars=['temperature_2m','relative_humidity_2m'];
    PRESSURE.forEach(function (p) {
      ['temperature','relative_humidity','geopotential_height'].forEach(function (v) { vars.push(v+'_'+p+'hPa'); });
    });
    return getJSON('https://api.open-meteo.com/v1/forecast?latitude='+(+currentLat).toFixed(4)+
      '&longitude='+(+currentLon).toFixed(4)+'&hourly='+vars.join(',')+'&forecast_days=2&timeformat=unixtime');
  }
  // Sample fixed heights above the model terrain. Keep gaps out of the graphic.
  function profile(d) {
    if (!d || !Number.isFinite(d.elevation) || !d.hourly || !Array.isArray(d.hourly.time)) return null;
    var h=d.hourly, rows=[], a=Math.floor(Date.now()/HOUR)*HOUR;
    h.time.forEach(function (t,i) {
      if (t*1000<a || t*1000>a+12*HOUR) return;
      function get(name) { return (h[name]||[])[i]; }
      var points=[{z:2,c:get('temperature_2m'),rh:get('relative_humidity_2m')}];
      PRESSURE.forEach(function (p) {
        var key=p+'hPa', z=get('geopotential_height_'+key);
        if (Number.isFinite(z) && z-d.elevation>points[points.length-1].z)
          points.push({z:z-d.elevation,c:get('temperature_'+key),rh:get('relative_humidity_'+key)});
      });
      // The chart stops at 12,000 ft. In milder storms the snow growth layer
      // sits higher, so look for it as far up as the data goes.
      var cells=[], growth=null;
      for (var k=0;k<=40;k++) {
        var y=Math.max(2,k*152.4), j=1;
        while (points[j] && y>points[j].z) j++;
        var l=points[j-1], u=points[j];
        if (k>24 && (!u || u.z-l.z>1300 || !Number.isFinite(l.c) || !Number.isFinite(u.c))) break;
        if (!u || u.z-l.z>1300 || !Number.isFinite(l.c) || !Number.isFinite(u.c)) return;
        var f=(y-l.z)/(u.z-l.z), c=l.c+(u.c-l.c)*f;
        var rh=Number.isFinite(l.rh) && Number.isFinite(u.rh) ? l.rh+(u.rh-l.rh)*f : null;
        var moist=c<=-12 && c>=-18 && rh>=85;
        if (moist && growth==null) growth=k*500;
        if (k<=24) cells.push({c:c,moist:moist});
      }
      rows.push({at:t*1000,cells:cells,growth:growth});
    });
    return rows.length===13 && rows.every(function (r,i) { return r.at===a+i*HOUR; }) ? rows : null;
  }
  function segProfile(st) {
    var rows=profile(deskData('column')); if (!rows) return false;
    var warm=rows.filter(function (r) { return r.cells[0].c<=0 && r.cells.slice(1).some(function (s) { return s.c>0; }); });
    var svg='<svg viewBox="0 0 1130 534" role="img" aria-label="Hourly temperature above local ground, in feet">'+
      '<defs><pattern id="wx-hatch" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(34)"><path stroke="#c1f9ff" stroke-width="5" d="M0 0 V12"/></pattern></defs>';
    var edge='', labels='', fills=['#7149ac','#4a5aa9','#2875bb','#399bd3','#68bfd9','#ffbf76','#f88e57','#e9584a'];
    rows.forEach(function (r,i) {
      var x=104+i*78;
      if (!(i%2)) labels+='<text x="'+(x+39)+'" y="518" text-anchor="middle">'+esc(hr(r.at))+'</text>';
      r.cells.forEach(function (v,j) {
        var y=451-j*18, color=fills[[-18,-12,-6,-3,0,3,6].filter(function (n) { return v.c>n; }).length];
        var rect='<rect x="'+x+'" y="'+y+'" width="78.4" height="18.5" fill="';
        svg+=rect+color+'"/>'+(v.moist?rect+'url(#wx-hatch)"/>':'');
        if (j && (v.c>0)!==(r.cells[j-1].c>0)) edge+='M'+x+' '+(y+18)+'h78';
        if (i && (v.c>0)!==(rows[i-1].cells[j].c>0)) edge+='M'+x+' '+y+'v18';
      });
    });
    for (var j=0;j<=12;j+=3) {
      var y=460-36*j;
      labels+='<text x="92" y="'+(y+8)+'" text-anchor="end">'+(j?j+'k ft':'Ground')+'</text>'+
        '<path d="M104 '+y+'h1014" stroke="#fff" opacity=".23" stroke-width="2"/>';
    }
    var temps=rows.map(function (r) { return r.cells[0].c*1.8+32; });
    svg+='<path d="'+edge+'" stroke="#fff" stroke-width="5"/><g font-size="22" fill="#e8f5ff">'+labels+'</g>'+
      '<rect class="wx-scanline" x="104" y="19" width="78" height="450" stroke="#fff" stroke-width="3" fill="#fff" fill-opacity=".1"/></svg>';
    var panel='<div class="wx-chart">'+svg+'</div><div class="wx-key">'+wxKey('#549edc','≤32°F')+wxKey('#ffa25e','Above 32°F')+
      wxKey('#fff','Freezing line')+'<span><i class="wx-hatch"></i>Cold & moist</span></div>';
    var growth=rows.filter(function (r) { return r.growth!=null; }), high=growth.length && growth[0].growth>12000;
    deskFrame(st,'Inside the storm','Temperature above ground · 12-hour forecast',
      warm.length?'A thawing layer above a freezing surface':'How temperature changes with height',panel,
      metric('Surface range',wxDeg(Math.min.apply(null,temps))+'–'+wxDeg(Math.max.apply(null,temps)),'At the forecast point')+
      metric('Warm layer',warm.length?hr(warm[0].at):'None',warm.length?'First above-freezing air over a freezing surface':'No thaw over a freezing surface in these samples')+
      metric('Cold & moist',growth.length?hr(growth[0].at):'None',!growth.length?'No qualifying layer sampled':high?'Snow growth layer near '+Math.round(growth[0].growth/1000)+'k ft, above this chart':'First layer favorable for snow crystal growth'),
      'Open-Meteo model forecast · Hatching marks −18 to −12°C with at least 85% RH. Surface precipitation type can vary.','wx-profile');
  }


  var snowLog=null;
  var SURFACE={SN:['Snow','#a5e2ff'],RA:['Rain','#64e9bc'],PL:['Sleet','#c8a0ff'],FZ:['Freezing rain','#ff91c4'],MX:['Mix','#ffe6aa']};
  function phase(code) {
    var z=String(code||'').toUpperCase().split(/\s+/).filter(function (k) { return !/^(VC|BL|DR)/.test(k.replace(/^[-+]/,'')); }).join(' ');
    if (/FZ(RA|DZ)/.test(z)) return 'FZ';
    var a=/SN|SG/.test(z), b=/RA|DZ/.test(z), c=/PL/.test(z);
    return a+b+c>1?'MX':a?'SN':b?'RA':c?'PL':'';
  }
  // "Reno/Tahoe Intl, NV, US" says where. "KRNO" does not.
  function stationTown(o) {
    var n=String(o.name||'').split(',')[0].replace(/\s+(Intl|Rgnl|Muni|Natl|Regional|Municipal|International|Arpt|Airport|Fld|Field|Exec|Cnty|AFB)\b.*$/i,'').trim();
    if (n.length>22) n=n.split('/')[0];
    return n && n.length<=22 ? n : o.icaoId;
  }
  function surfaceRows(data,now) {
    var seen=new Set();
    return (Array.isArray(data)?data:[]).map(function (o) {
      return {name:o.icaoId, town:stationTown(o), kind:phase(o.wxString), t:o.obsTime*1000, la:o.lat, lo:o.lon, temp:o.temp};
    }).filter(function (r) {
      return r.kind && r.name && Number.isFinite(r.la) && Number.isFinite(r.lo) && r.t<=now && r.t>now-75*MIN;
    }).sort(function (a,b) { return b.t-a.t; }).filter(function (r) {
      if (seen.has(r.name)) return false;
      seen.add(r.name); return true;
    }).sort(function (a,b) { return miles(+currentLat,+currentLon,a.la,a.lo)-miles(+currentLat,+currentLon,b.la,b.lo); });
  }
  async function surfacePrep() {
    var la=+currentLat, lo=+currentLon;
    var bbox=[la-.7,lo-1.8,la+.7,lo+1.8].map(function (x) { return x.toFixed(3); });
    var r=await getJSON(px('https://aviationweather.gov/api/data/metar?bbox='+bbox.join(',')+'&format=json'));
    if (!surfaceRows(r,Date.now()).length) return null;
    return { reports:r, terrain:await HRMAP.tvMosaic('terrain') };
  }
  function recentSnow() {
    var seen=new Set(), now=Date.now();
    if (!snowLog || snowLog.key!==placeKey()) return [];
    return snowLog.rows.filter(function (r) {
      if (r.t>now || !(r.t>now-3*HOUR) || !/^(HEAVY |LAKE EFFECT )?SNOW(FALL)?$/.test(r.type) ||
          !/^(IN|INCH|INCHES)$/i.test(r.unit) || !(+r.mag>0 && +r.mag<200) || !r.city || seen.has(r.city)) return false;
      seen.add(r.city); return true;
    }).sort(function (a,b) { return +b.mag- +a.mag; });
  }
  function observationMap(st) {
    var snow=S.cur.id==='reports', data=deskData(S.cur.id); if (!data) return false;
    var rows=snow?recentSnow():surfaceRows(data.reports,Date.now()), d=data.terrain;
    if (!d || !rows.length) return false;
    var radar=!snow && watch && watch.key===placeKey() && watch.frame;
    if (radar && recentScan(radar.at,Date.now())) d=radar;
    var boxes=[[484,304,516,336]], marks='', shown=[];
    rows.forEach(function (r) {
      var p=d.V.proj(r.lo,r.la), x=Math.round(p[0]), y=Math.round(p[1]);
      if (!(x>=10 && x<=990 && y>=10 && y<=630)) return;
      var value=snow?(+r.mag).toFixed(1)+'″':r.kind, color=snow?'#bbebff':SURFACE[r.kind][1];
      var w=snow?90:66, x0=Math.min(990-w,Math.max(10,x-w/2));
      var y0=y>64?y-54:y+12;
      var b=[Math.min(x-9,x0),Math.min(y-9,y0),Math.max(x+9,x0+w),Math.max(y+9,y0+42)];
      if (boxes.some(function (q) { return b[0]<q[2]+4 && b[2]>q[0]-4 && b[1]<q[3]+4 && b[3]>q[1]-4; })) return;
      shown.push(r); boxes.push(b);
      marks+='<circle cx="'+x+'" cy="'+y+'" r="7" fill="'+color+'" stroke="#062345" stroke-width="3"/>'+
        '<rect x="'+x0+'" y="'+y0+'" width="'+w+'" height="42" rx="7" fill="'+color+'"/>'+
        '<text x="'+(x0+w/2)+'" y="'+(y0+30)+'" fill="#07162f" font-size="25" font-weight="bold" text-anchor="middle">'+esc(value)+'</text>';
    });
    if (!shown.length) return false;
    var side=shown.slice(0,3).map(function (r) {
      return metric(snow?r.city:r.town,snow?(+r.mag).toFixed(1)+'″':SURFACE[r.kind][0],
        (Number.isFinite(r.temp)?wxDeg(r.temp*1.8+32)+' · ':'')+clock(r.t));
    }).join('');
    var key=snow?'':'<div class="wx-key">'+Object.keys(SURFACE).map(function (k) { return wxKey(SURFACE[k][1],k+' '+SURFACE[k][0]); }).join('')+'</div>';
    deskFrame(st,snow?'Snow reports':'What’s falling',snow?'Local storm reports · Last 3 hours':'Weather at reporting stations',
      snow?'Highest report on the map: '+(+shown[0].mag).toFixed(1)+'″, '+shown[0].city:
        (d.image?'Radar '+clock(d.at)+' · ':'')+'Surface observations · Last 75 minutes',
      '<div class="wx-map">'+watchMap(d,false,radarNames(d,boxes)+marks)+'</div>'+key,side,
      snow?'NWS local storm reports · Each total ends at its report time. Measurement periods vary.':
      'Aviation Weather Center · Codes apply only at each station. Radar shows echoes aloft.','wx-points');
  }
  // Find a single, long, coherent return. Never infer snowfall rates from
  // reflectivity. Exclude clipped blobs, broad shields and speckled scans.
  function bandShape(mask) {
    var candidates=[], w=100, h=64, seen=new Uint8Array(w*h);
    for (var i=0;i<w*h;i++) {
      if (!mask[i] || seen[i]) continue;
      var queue=[i], sx=0, sy=0, xx=0, xy=0, yy=0, edge=false;
      seen[i]=1;
      for (var j=0;j<queue.length;j++) {
        var p=queue[j], x=p%w+.5, y=Math.floor(p/w)+.5;
        sx+=x; sy+=y; xx+=x*x; xy+=x*y; yy+=y*y;
        if (x<1 || x>w-1 || y<1 || y>h-1) edge=true;
        for (var k of [p-1,p+1,p-w,p+w]) if (mask[k] && !seen[k] && Math.abs(k%w-p%w)<=1) { seen[k]=1; queue.push(k); }
      }
      var n=queue.length;
      if (edge || n<65 || n>1300) continue;
      x=sx/n; y=sy/n; xx=xx/n-x*x; yy=yy/n-y*y; xy=xy/n-x*y;
      var angle=Math.atan2(2*xy,xx-yy)/2, span=Math.hypot(xx-yy,2*xy);
      var length=Math.sqrt(6*(xx+yy+span)), width=Math.sqrt(6*(xx+yy-span));
      if (length>=24 && width>=3 && length>3.2*width && n>.54*length*width)
        candidates.push({x:x,y:y,u:Math.cos(angle),v:Math.sin(angle),len:length,w:width});
    }
    return candidates.length===1?candidates[0]:null;
  }
  function scanBand(d) {
    var c=document.createElement('canvas'); c.width=100; c.height=64;
    var ctx=c.getContext('2d'); ctx.translate(50,32); ctx.rotate(d.V.rot);
    ctx.drawImage(d.image,-d.w/20,-d.h/20,d.w/10,d.h/10);
    var data=ctx.getImageData(0,0,100,64).data, a=new Uint8Array(6400);
    for (var i=0;i<a.length;i++) a[i]=data[i*4+3]>140?1:0;
    var b=bandShape(a); if (b) b.at=d.at;
    return b;
  }
  function bandMotion(scans) {
    if (!scans || scans.length!==3 || scans.some(function (b) { return !b; })) return null;
    var b=scans[2], nx=-b.v, ny=b.u;
    var cross=function (r) { return (r.x-b.x)*nx+(r.y-b.y)*ny; };
    var along=function (r) { return (r.x-b.x)*b.u+(r.y-b.y)*b.v; };
    if (scans.some(function (r) { return Math.abs(r.u*b.u+r.v*b.v)<.98 || Math.abs(along(r))>.25*b.len ||
      Math.abs(r.len/b.len-1)>.3 || Math.abs(r.w/b.w-1)>.4; })) return null;
    var speeds=[];
    for (var i=1;i<3;i++) {
      var dt=(scans[i].at-scans[i-1].at)/MIN;
      if (!(dt>=4 && dt<=13)) return null;
      speeds.push((cross(scans[i])-cross(scans[i-1]))/dt);
    }
    var v=(speeds[0]+speeds[1])/2, home={x:50,y:32}, distance=cross(home);
    if (Math.abs(v)>.95 || Math.abs(speeds[0]-speeds[1])>Math.max(.075,.45*Math.abs(v))) return null;
    var eta=distance/v;
    var arrival=b.at+eta*MIN;
    var stable=Math.abs(v)>.14 && Math.abs(along(home))<.35*b.len && distance/v>0 && Math.abs(distance)>b.w/2 &&
      eta<=30 && arrival>Date.now()+2*MIN && speeds[0]*speeds[1]>0;
    return {b:b, speed:Math.round(Math.abs(v)*72), eta:stable?arrival:null, dx:nx*v, dy:ny*v};
  }
  async function bandPrep() {
    var frames=await Promise.all([HRMAP.tvMosaic(16),HRMAP.tvMosaic(8),HRMAP.tvMosaic()]);
    if (frames.some(function (d) { return !d; })) return null;
    var scans=frames.map(scanBand), motion=bandMotion(scans);
    return motion?{scans:scans,frame:frames[2]}:null;
  }
  function segBand(st) {
    var data=deskData('band'); if (!data || !recentScan(data.frame.at,Date.now())) return false;
    var m=bandMotion(data.scans); if (!m) return false;
    var d=data.frame, b=m.b;
    var lines=data.scans.map(function (s,i) {
      var x=s.x*10,y=s.y*10,dx=4.7*s.len*s.u,dy=4.7*s.len*s.v;
      return '<path d="M'+(x-dx)+' '+(y-dy)+'L'+(x+dx)+' '+(y+dy)+'" stroke="'+(i===2?'#fff':'#70e8ff')+
        '" stroke-width="5" opacity="'+(.46+i*.27)+'" '+(i===2?'':'stroke-dasharray="10 8"')+'/>';
    }).join('');
    var dir=['E','SE','S','SW','W','NW','N','NE'][(Math.round(Math.atan2(m.dy,m.dx)*4/Math.PI)+8)%8];
    var side=metric('Across the band',m.speed<6?'Slow':dir+' '+m.speed+' mph','Estimated motion')+
      (m.eta?metric('Possible pass',clock(Math.round(m.eta/(5*MIN))*5*MIN),'Band center near '+city()+' if motion holds'):metric('Timing','Uncertain','No clear near-term crossing'))+
      metric('Latest scan',clock(b.at),'Three observed positions');
    deskFrame(st,'Winter band tracker','Radar echoes · '+clock(data.scans[0].at)+' to '+clock(b.at),
      'Solid line now · Dashed lines earlier','<div class="wx-map">'+watchMap(d,false,lines+radarNames(d,[]))+'</div>',side,
      'NOAA mosaic · Estimated band axis and motion. Echoes can develop or fade and do not establish snowfall at the surface.','wx-points');
  }


  /* ════ segments ════ */
  var SEGS = [
    { id:'changeover', title:'Snow & ice timing', show:stormTimeline, len:19, when:function () { return deskHours(24).length===24; } },
    { id:'rainTiming', title:'Rain timing', show:stormTimeline, len:18, when:function () { return deskHours(24).length===24; } },
    { id:'column', title:'Inside the storm', show:segProfile, len:19, prep:function () { return deskPrep('column',fetchColumn); } },
    { id:'snowOdds', title:'Snowfall confidence', show:segOdds, len:17, prep:function () { return deskPrep('snowOdds',MODX.ensData); } },
    { id:'rainOdds', title:'Precipitation outlook', show:segOdds, len:16, prep:function () { return deskPrep('rainOdds',MODX.ensData); } },
    { id:'phase', title:'What’s falling', show:observationMap, len:18, prep:function () { return deskPrep('phase',surfacePrep); } },
    { id:'reports', title:'Snow reports', show:observationMap, len:18, prep:function () { return deskPrep('reports',prepareReports); } },
    { id:'band', title:'Winter band tracker', show:segBand, len:18, prep:function () { return deskPrep('band',bandPrep); } },
    { id:'runoff', title:'Flash flood guidance', show:segRunoff, len:17, prep:function () { return deskPrep('runoff',fetchGuidance); } },
    { id:'water', title:'River levels', show:function () { return segReg('rivers','water'); }, len:16 },
    { id:'rainfall', title:'Rain so far', show:function () { return segReg('mrain','rainfall'); }, len:16 },
    { id:'impacts', title:'Winter storm impacts', show:function () { return segReg('wssi','impacts'); }, len:18 },
    { id:'confidence', title:'Forecast confidence', show:segPlume, len:17, when:function () { return !CFG.demo && hours(13).length>=13; },
      prep:function () { return deskPrep('confidence',MODX.ensData); } },
    { id:'guidance', title:'Model guidance', show:segGuidance, len:18, when:function () { return !CFG.demo && hours(25).length>=25; },
      prep:function () { return deskPrep('guidance',shortModels); } },
    { id:'moisture', title:'Moisture & wind', show:segMoisture, len:14, when:function () { return moisture().length>=9; } },
    { id:'tracks', title:'Storm motion', show:drawTrack, len:18, prep:function () { return observe().then(function (w) { return !!nearestTrack(w,true); }); }, when:function () { return !!nearestTrack(watch,true); } },
    { id:'six', title:'The next six hours', show:segSix, len:16, when:function () { return deskHours(6).length===6; } },
    { id: 'open', title: 'The story', show: segOpen, len: 10 },
    { id: 'outlook', title: 'Tonight and tomorrow', show: segOutlook, len: 12, when: function () { return nextPair().length === 2; } },
    { id: 'day', title: 'Plan your day', show: segDay, len: 18, when: function () { return !!dayPlan(); } },
    { id: 'regional', title: 'Regional radar', show: segRadar, len: 12, when: function () { return lower48(+currentLat, +currentLon); } },
    { id: 'nationalRadar', title: 'U.S. radar', show: segRadar, len: 12 },
    { id: 'now', title: 'Right now', show: segNow, len: 12 },
    { id: 'upstream', title: 'Upstream', show: segUpstream, len: 15, when: function () { return !!NOWL.upstream(); } },
    { title: 'The fog', id: 'fog', show: segFog, len: 18, when: function () { return !!fogAhead(18); } },   // v3.222.0; no spoken name until one is recorded: tests/check_static.cjs
    { id: 'after', title: 'What just happened', show: segAfter, len: 15, when: function () { return !!NOWL.after(); } },
    { id: 'turn', title: 'Temperature and wind', show: segTurn, len: 16, when: function () { return !!turn(); } },
    { id: 'changes', title: 'What changed', show: segChanges, len: 13, when: function () { return changes().length > 0; } },
    { id: 'hourly', title: 'Hour by hour', show: segHourly, len: 14 },
    { id: 'radar', title: 'Radar', show: segRadar, len: function () { return mood() === 'storm' || wetSoon(6) ? 26 : 12; } },   // v3.158.0: an empty radar does not hold the screen
    { id: 'velocity', title: 'Velocity', show: segVelocity, len: 22 },
    { id: 'xsec', title: 'Radar cross-section', show: segXsec, len: 22, prep: xsWorth },
    { id: 'swaths', title: 'Rotation and hail', show: function () { return segReg('swath', 'swaths'); }, len: 18, prep: prepSwaths, when: function () { return typeof MRTRK !== 'undefined' && lower48(+currentLat, +currentLon); } },
    { id: 'winter', title: 'Snow and cold', show: segWinter, len: 18, when: function () { return (/winter|wevent/.test(mood()) || WINTER_RE.test(S.alerts.map(function (a) { return a.event; }).join())) && winterWorth(); } },
    { id: 'satellite', title: 'Satellite', show: segSat, len: function () { return mood() === 'quiet' && !wetSoon(12) ? 14 : 22; } },
    { id: 'temps', title: 'Temperatures across the region', show: function () { return segReg('temp'); }, len: 15 },
    { title: 'Winds across the region', id: 'winds', show: function () { return segReg('wind'); }, len: 14 },   // v3.233.0, Mike: "In My weather, Temp, Winds, Visibility need to be in there, in a row"
    { title: 'Visibility across the region', id: 'visib', show: function () { return segReg('vis'); }, len: 14 },
    { id: 'surface', title: 'Surface map', show: segSfc, prep: prepSfc, len: 18 },
    { id: 'event', title: 'The storm', show: segEvent, len: 14, when: function () { return !!event(); } },
    { id: 'event2', title: 'The storm', show: segEvent, len: 18, when: function () { return !!event(); } },
    { id: 'models', title: 'Forecast comparison', show: segModels, len: 20, when: function () { var e = event(); return !!(e && e.phase !== 'after'); },
      prep: function () { var e = event(); if (!e) return false; return spreadFor(e).then(function (d) { return !!(d && (d.n >= 2 || d.ens)); }); } },
    { id: 'future', title: 'Future radar', show: function () { return segReg('fradar', 'future'); }, len: 20, prep: prepFuture, when: function () { var e = event(); return wetSoon(18) || !!(e && /coming|imminent|ongoing/.test(e.phase) && e.a < Date.now() + 60 * 36e5); } },
    /* v3.157.0: 'snow' is the storm's snow map when the storm leads, else the snow in the next days; 'snowE' is a storm's own map
       after The week ahead when it does not lead yet */
    { id: 'snow', title: 'Snow forecast', show: function () { return segReg('fcsnow', 'snow'); }, len: 16, when: function () { var e = event(); return e && evWinter(e) && evTier(e) === 'lead' ? e.phase !== 'after' && (e.sn || 0) >= 0.1 : inForecast(/snow/i, 3, 40) && snowWorth(48); } },
    { id: 'snowE', title: 'Snow forecast', show: function () { return segReg('fcsnow', 'snowE'); }, len: 16, when: function () { var e = event(); return !!(e && evWinter(e) && evTier(e) !== 'lead' && e.phase !== 'after' && (e.sn || 0) >= 0.1); } },
    { id: 'rain', title: 'Rain forecast', show: function () { return segReg('fcrain', 'rain'); }, len: 16, when: function () { var e = event(); return !!(e && !evWinter(e) && e.phase !== 'after' && (e.q || 0) >= 0.1); } },
    { id: 'storms', title: 'Storm chances', show: segStorms, len: 15, when: function () { return inForecast(/thunder|t-storm/i, 4, 20) || mood() === 'storm' || (EX.spc && EX.spc[0] && EX.spc[0].n >= 1); } },
    { id: 'forecast', title: 'The week ahead', show: segWeek, len: 16 },
    { id: 'forecaster', title: 'From the forecaster', show: segAfd, len: 18, when: function () { return !!afdItems().items.length; } },
    { id: 'cams', title: 'Live cameras', show: segCams, len: function () { return CAMTV._C() ? CAMTV.secs() : 22; }, rights: true },
    { id: 'almanac', title: 'Almanac', show: segAlmanac, len: 14 },
    { id: 'national', title: 'Across the country', show: segNational, len: 18, prep: function () { return NATMAP.load().then(function () { return true; }, function () { return true; }); } },
    { id: 'radar2', title: 'Radar', show: segRadar, len: 26 }
  ];
  var UPDATE = { id: 'update', title: 'Local update', show: segOpen, len: 10 };
  var ALERT = { id: 'alert', title: 'Warning', show: segAlert, len: 20 };
  function byId(id) { return id === 'night' ? NIGHT : id === 'since' ? SINCESEG : id === 'heading' ? HEADING : /^(nat|ch|mdl|wd)-/.test(id) ? NAT.seg(id) : /^visit-/.test(id) ? PLACES.segs().filter(function (s) { return s.id === id; })[0] : id === 'update' ? UPDATE : id === 'alert' ? ALERT : id === 'bulletin' ? BULLETIN : SEGS.filter(function (s) { return s.id === id; })[0]; }
  /* v3.158.0: the acts. A storm day under way or near opens with The storm; then Now (what is happening: conditions, radar,
     satellite, the region, the surface map), Next 24 hours, The week, More. The rail at the top says which act is on. After the
     first full pass the rundown tightens: the core every time, the extras by turns, so the cycle does not repeat itself whole. */
  var ACT_NAME = { analysis: 'Analysis', storm: 'The storm', now: 'Now', next: 'Next 24 hours', week: 'The week', more: 'In depth', places: 'My places', nation: 'The nation', stories: 'The storms', ahead: 'Looking ahead', home: 'Back home', wnow: 'In force', wwat: 'Watches', wdis: 'Discussions', woff: 'Local offices', mlead: 'The weather now', mhere: 'The models here', mmap: 'On the map', msure: 'How sure', mfc: 'The forecast' };
  var EXTRAS = ['surface', 'forecaster', 'cams', 'almanac', 'national', 'regional', 'nationalRadar'];
  function actOf(id) {
    if (/^(nat|ch|wd)-/.test(id) || (/^mdl-/.test(id) && CFG.mode === 'models') || NAT.on()) return NAT.act(id);
    if (/^visit-/.test(id)) return 'places';
    if (/^(confidence|guidance)$/.test(id)) return 'analysis';
    if (id === 'moisture' || id === 'changes' || (id === 'turn' && storyBlock().indexOf('turn') < 0)) return 'more';
    var ids = program(mood()), i = ids.indexOf(id);
    if (i < 0) return 'more';
    var start = ids.indexOf('now'), end = ids.indexOf('hourly'), week = ids.indexOf('forecast');
    if (start > 1 && (i < start || (event() && event().phase === 'ongoing' && /^(now|radar)$/.test(id)))) return 'storm';
    return i < end ? 'now' : i < week ? 'next' : i === week ? 'week' : 'more';
  }
  function rundown() {   // v3.189.0: a take can ask for some of the round's screens (&take=open,now,forecast); they keep the round's order
    var all = rundownAll(); if (!TAKE.ids || CFG.seg) return all; var some = all.filter(function (s) { return TAKE.ids.indexOf(s.id) >= 0; }); return some.length ? some : all;
  }
  function rundownAll() {
    var selected = CFG.seg && byId(CFG.seg);
    if (selected && !(CFG.broadcast && selected.rights)) return [selected];
    if (NAT.on()) return NAT.list().filter(function (s) { if (!s || (CFG.broadcast && s.rights)) return false; try { return !s.when || s.when(); } catch (er) { return false; } });   // v3.178.0
    if (quietNight()) return [NIGHT, byId('radar')].filter(Boolean);   // v3.183.0
    if (SINCE.due()) return [SINCESEG];
    var m = mood(), ord = program(m), e = event();
    if (ord[1] === 'event' && e && e.phase === 'ongoing') ord = ['open', 'now', 'radar'].concat(ord.filter(function (x) { return x !== 'open' && x !== 'now' && x !== 'radar'; }));   // a storm under way: what it is doing, first
    var cyc = S.cycle || 0, big = NAT.homeRound(cyc); if (big.length) { var hi = ord.indexOf('hourly'), bi = 1; ['now', 'radar', 'satellite', 'visib'].forEach(function (x) { var k = ord.indexOf(x); if (k >= bi && (hi < 0 || k < hi)) bi = k + 1; }); ord = ord.slice(0, bi).concat(big, ord.slice(bi)); }   // v3.233.0
    var list = ord.map(byId).filter(function (s) { if (!s || (CFG.broadcast && s.rights)) return false; try { return !s.when || s.when(); } catch (er) { return false; } });
    var blk = storyBlock();   // v3.177.0: the story's own screens come round every time
    if (CFG.mode === 'local' && !stormOverride() && !CFG.demo && !S.alerts.length && !/event$/.test(m)) return LEAD.cut(list, blk, cyc);   // v3.222.0: a screen with nothing to say today is left out
    /* v3.235.0: an advisory switched off the rule that leaves out a second empty radar (LEAD.cut is for days with no alert), so a dry foggy morning had two */
    if (CFG.mode === 'local' && !stormOverride() && !CFG.demo && calm() && !/event$/.test(m) && LEAD.empty() && list.some(function (s) { return s.id === 'radar'; })) list = list.filter(function (s) { return !/^(regional|nationalRadar)$/.test(s.id) || blk.indexOf(s.id) >= 0; });
    if (cyc >= 1 && CFG.mode === 'local' && !stormOverride() && !CFG.fast && list.length > 8) list = list.filter(function (s) { var k = s.id === 'forecaster' ? -1 : EXTRAS.indexOf(s.id); return k < 0 || blk.indexOf(s.id) >= 0 || k % 2 === cyc % 2; });   // v3.185.0: the forecasters' words are no longer one of the extras
    return list;
  }
  function acts(list, seg) {   // the act rail: the acts of this rundown in order, the one on now lit, its bar the way through it
    var el = q('#tvEl .tv-acts'); if (!el || !seg) return;
    if (seg === ALERT || seg === BULLETIN || seg === UPDATE || seg === TORNADO || seg === HEADING || seg === NIGHT || seg === SINCESEG) {
      S.actPos = null; el.textContent = seg === NIGHT ? 'OVERNIGHT' : seg === SINCESEG ? 'WELCOME BACK' : seg === TORNADO ? 'LIVE COVERAGE' : seg === HEADING ? 'HEADING THIS WAY' : seg === ALERT ? 'WEATHER WARNING' : seg === UPDATE ? 'LOCAL UPDATE' : 'WEATHER UPDATE'; return;
    }
    var order = [], mine = list.filter(function (x) { return actOf(x.id) === actOf(seg.id); });
    list.forEach(function (x) { var a = actOf(x.id); if (order.indexOf(a) < 0) order.push(a); });
    var cur = actOf(seg.id), ci = order.indexOf(cur);
    S.actPos = { i: Math.max(0, mine.indexOf(seg)), n: Math.max(1, mine.length) };
    el.innerHTML = order.map(function (a, i) { return '<span class="tv-act' + (i < ci ? ' done' : i === ci ? ' on' : '') + '"><b>' + esc(a==='now' && $('tvEl').dataset.program==='storm' && coverage(mood())!=='local' ? coverage(mood()) : ACT_NAME[a]) + '</b><i><u></u></i></span>'; }).join('');
  }

  /* ════ v3.181.0: the live layer ════
     What is happening now, said as it happens, over whatever screen is on:
       - moments: a line at the foot of the screen for 14 seconds when the station, the radar or the lightning map sees a change (below
         freezing, rain or snow beginning or stopping, a turn of the wind, a gust of 40 mph, 6° in an hour, echoes coming inside 30 miles,
         lightning inside 30 and inside 10). Each once, and kept in the ticker's "Just in" for 45 minutes;
       - the one line: a fixed cell at the head of the ticker that always says what is next ("Rain ends about 8 PM", "Roads can freeze
         about 10 PM", "Dry through Friday"), from the same spells and freeze the opening reads;
       - the radar in the corner on My Weather while echoes are inside 30 miles (Storm has it always): the same monitor, the same picture;
       - Upstream: where the change already is, from the region's airport reports the ticker reads (towns the colder air has reached, towns
         reporting snow or rain when it is dry here);
       - What just happened: after a fall or a spell of rain or snow ends, what it did, for three hours.
     NOWL.look runs every 15 seconds; the radar and lightning are read every 5 minutes (HRMAP.tvNear), every 10 when nothing is forecast. */
  var NOWL = (function () {
    var N = { near: null, nearAt: 0, busy: false, q: [], on: null, onT: null, lastAt: 0, was: {}, fake: null };
    function station() { var o = typeof _nowObs !== 'undefined' ? _nowObs : null, n = o && o.x && o.x.station ? String(o.x.station).replace(/\s*\([A-Z0-9]+\)\s*$/, '') : ''; return n ? cityName(n) : 'the station'; }
    function fallWord() {   // what the echoes are, by the temperature and the forecast for this hour
      var o = typeof _nowObs !== 'undefined' ? _nowObs : null, h = hourRows().filter(function (x) { return x.e > Date.now(); })[0], ty = h && h.ty;
      if (ty === 'snow' || (!ty && o && o.tempF != null && o.tempF <= 31)) return 'Snow'; if (ty === 'mix' || ty === 'ice') return 'A wintry mix'; if (ty === 'thunder') return 'Storms';
      return o && o.tempF != null && o.tempF <= 34 && !ty ? 'Rain or snow' : 'Rain';
    }
    /* v3.224.0: a faint echo (under 15 dBZ) counts only with a second witness: rain or snow at the station, due within six hours, or reported at an
       airport within 60 miles. Without one it is as likely the damp air round the radar, which the radar map leaves out. */
    function witness() { return wetWx(skyNow()) || wetSoon(6) || (S.tick || []).some(function (s) { return s.near && isFinite(s.la) && Date.now() - s.t <= 80 * MIN && miles(+currentLat, +currentLon, s.la, s.lo) <= 60 && (wetWx(s.sky) || /RA|SN|DZ|PL/.test(s.wx || '')); }); }
    function haze() { var x = N.fake || N.near; return x && x.faint && Date.now() - x.at <= 14 * MIN && x.faint.n >= 12 ? x.faint : null; }
    function echo() { var x = N.fake || N.near; if (!x || Date.now() - x.at > 14 * MIN) return null; return x.echo && x.echo.n >= 12 ? x.echo : haze() && witness() ? x.faint : null; }
    function ltg() { var x = N.fake || N.near; return x && x.ltg && Date.now() - (x.ltgAt || x.at) <= 35 * MIN ? x.ltg : null; }
    function where(e) { return rnd(e.mi) + ' ' + degName(e.deg); }
    function rnd(mi) { return mi < 1.5 ? 'a mile' : Math.round(mi) + ' miles'; }
    function readNear() {
      if (N.busy || CFG.demo || CFG.nofresh || !currentLat || typeof HRMAP === 'undefined' || !HRMAP.tvNear) return;
      var quiet = !wetSoon(6) && !wetWx(skyNow()) && !S.alerts.length && !(N.near && (N.near.echo || N.near.faint));
      if (Date.now() - N.nearAt < (quiet ? 10 : 5) * MIN) return;
      N.busy = true; N.nearAt = Date.now(); var key = placeKey();
      HRMAP.tvNear().then(function (x) { N.busy = false; if (x && key === placeKey()) { N.near = x; look(); syncWatch(); } }, function () { N.busy = false; });
    }
    /* the moments there are now: [key, time it happened, words]. A key is seen once (liveSeen), so a moment is said once. */
    function found() {
      var now = Date.now(), out = [], tr = obsTrend(), R = obsRows(), last = R[R.length - 1], st = station();
      var fs = frozeSince(); if (fs && now - fs.at <= 45 * MIN) out.push(['frz:' + Math.round(fs.at / (10 * MIN)), fs.at, 'Below freezing at ' + st + (fs.wet ? ': wet roads and walks can ice' : '')]);
      if (tr && tr.since && now - tr.since <= 45 * MIN) { var w = sinceWords(tr); out.push(['wx:' + Math.round(tr.since / (10 * MIN)), tr.since, tr.wet ? w.replace(/ since about .*$/, '') + ' has begun at ' + st : w.replace(/ stopped about .*$/, '') + ' has stopped at ' + st]); }
      if (tr && tr.shift && now - tr.shift.at <= 50 * MIN) out.push(['shift:' + Math.round(tr.shift.at / (10 * MIN)), tr.shift.at, 'The wind has turned ' + tr.shift.to + (tr.shift.drop != null && tr.shift.drop >= 3 ? ': down ' + tr.shift.drop + '\u00B0 since' : '')]);
      if (tr && tr.d1 != null && Math.abs(tr.d1) >= 6) out.push(['d1:' + (tr.d1 < 0 ? 'd' : 'u') + Math.floor(tr.at / (90 * MIN)), tr.at, (tr.d1 < 0 ? 'Down ' : 'Up ') + Math.abs(tr.d1) + '\u00B0 in the past hour at ' + st]);
      if (last && last.gust != null && last.gust >= 39.5 && now - last.t <= 45 * MIN) out.push(['gust:' + Math.floor(last.t / (60 * MIN)), last.t, anA(Math.round(last.gust)) + Math.round(last.gust) + ' mph gust at ' + st]);
      var e = echo(), x = N.fake || N.near;
      if (e && !wetWx(skyNow())) { if (e.mi <= 6) out.push(['echo5:' + Math.floor(x.at / (3 * HOUR)), x.at, fallWord() + ' on radar ' + (e.mi < 1.5 ? 'at ' + city() : where(e) + ' of ' + city())]);
        else out.push(['echo:' + Math.floor(x.at / (3 * HOUR)), x.at, fallWord() + ' on radar ' + where(e) + ' of ' + city()]); }
      var l = ltg(); if (l) out.push([(l.mi <= 10 ? 'ltg10:' : 'ltg:') + Math.floor((x.ltgAt || x.at) / (2 * HOUR)), x.ltgAt || x.at, 'Lightning ' + (l.mi < 4 ? 'within a few miles of ' + city() : where(l) + ' of ' + city())]);
      return out;
    }
    function box() {
      var el = q('#tvEl .tv-moment'); if (el) return el; var c = q('#tvEl .tv-c'); if (!c) return null;
      el = document.createElement('div'); el.className = 'tv-moment'; el.hidden = true; el.setAttribute('role', 'status'); el.innerHTML = '<b></b><span></span>'; c.insertBefore(el, q('#tvEl .tv-crawl')); return el;
    }
    function show() {
      if (N.on || !N.q.length || TORN.on() || Date.now() - N.lastAt < (CFG.fast ? 300 : 6000)) return;
      var m = N.q.shift(), el = box(); if (!el) return;
      N.on = m; N.lastAt = Date.now(); q('b', el).textContent = clock(m[1]); q('span', el).textContent = m[2]; el.hidden = false; el.classList.remove('in'); void el.offsetWidth; el.classList.add('in');
      clearTimeout(N.onT); N.onT = setTimeout(hide, CFG.fast ? 2500 : 14000);
    }
    function hide() { var el = q('#tvEl .tv-moment'); if (el) { el.hidden = true; el.classList.remove('in'); } N.on = null; N.lastAt = Date.now(); if (N.q.length) setTimeout(show, CFG.fast ? 350 : 6200); }
    function look() {
      if (!S.on || CFG.demo || !currentLat) return;
      try {
        found().forEach(function (m) { if (liveSeen('m:' + m[0])) return; liveMark('m:' + m[0]); if (Date.now() - m[1] > 60 * MIN) return; N.q.push(m); liveNews('m:' + m[0], m[1], m[2]); });
        N.q = N.q.slice(-4); show(); nextCell();
        if (S.cur === NIGHT && !S.paused && !quietNight()) { S.prev = null; go(); }   // v3.183.0: something is happening: the full show
      } catch (er) { console.warn('[TV] live layer: ' + ((er && er.message) || er)); }
      readNear();
    }
    /* the one line: what is next, in the order it happens, two things at most */
    function nextLine() {
      var now = Date.now(), sp = spells(60), cur = sp[0] && sp[0].a <= now + 30 * MIN ? sp[0] : null, nx = cur ? sp[1] : sp[0], out = [], fz = freezeAhead(), cr = crash(), fs = frozeSince();
      var cross = fz || (cr && cr.cross) || null;
      /* v3.224.0: an end is one time on every screen. At Boston on 28 December 2026 the opening had the rain end around 11 AM, where the storm's own hours
         end, and this line about 7 AM, where the chance falls under 30%. While a storm is on it ends where the storm does, unless a dry stretch comes first. */
      var evE = event(), evN = cur && evE && evE.phase === 'ongoing' && evE.b - now <= 36 * HOUR ? evNow(evE) : null; if (evN && evN.cur && !evN.gap && evE.b > cur.b) { cur = Object.assign({}, cur, { b: evE.b }); if (nx && nx.a < cur.b) nx = null; }
      if (cur) out.push([cur.turn ? cur.turn.at : cur.b, cur.turn ? cap(spellWord(cur)) + (/s$/.test(spellWord(cur)) ? ' change to ' : ' changes to ') + spellWord(cur, cur.turn.to) + ' about ' + evClock(cur.turn.at) : cap(spellWord(cur)) + (/s$/.test(spellWord(cur)) ? ' end about ' : ' ends about ') + evClock(cur.b)]);   /* v3.187.1: "Snow showers end", not "ends" */
      if (cross && cross.at > now) out.push([cross.at, (fz || freezeUp({ cross: cross }) ? 'Roads can freeze about ' : 'Below 32\u00B0 about ') + evClock(cross.at)]);
      else if (fs && fs.wet && now - fs.at <= 3 * HOUR) out.push([now, 'Below freezing: wet roads can be icy']);
      if (nx && nx.a - now <= 36 * HOUR) out.push([nx.a, cap(spellWord(nx)) + ' from about ' + evWhen(nx.a)]);
      out.sort(function (a, b) { return a[0] - b[0]; }); out = out.slice(0, 2).map(function (x) { return x[1]; });
      var fgT = fogAhead(18); if (fgT && out.length < 2) { var fsT = fogStory(fgT).h; out.push(fsT); }   // v3.221.0
      if (!out.length || (out.length === 1 && fgT)) { var far = spells(156)[0], fp = periods()[0], hp = hours(156), last = hp[hp.length - 1], dn = last ? Math.floor((Date.parse(last.startTime) + HOUR - now) / 864e5) : 0;
        out.push(far ? 'Dry until ' + dayPhrase(far.a) : dn >= 5 ? (hp.some(function (p) { return pop(p) >= 15; }) ? 'Mostly dry' : 'Dry') + ' the next ' + dn + ' days' : last ? 'Dry through ' + evDay(Date.parse(last.startTime)) : 'Dry');   // v3.204.0: a count, not a weekday: "Dry through Friday" on a Friday meant the one after. "Mostly" when some hour has a slight chance (15% or more), as the opening then says
        if (out.length >= 2) { /* the fog and how long it is dry */ } else if (cr) out.push(cr.lo.temp + '\u00B0 by ' + evClock(cr.lo.at)); else if (fp) out.push((fp.isDaytime ? 'High ' : 'Low ') + tF(fp) + '\u00B0 ' + pname(fp)); }
      else if (out.length === 1 && cr && !/32|freez/i.test(out[0])) out.push(cr.lo.temp + '\u00B0 by ' + evClock(cr.lo.at));
      return out;
    }
    function nextCell() {
      var el = q('#tvEl .tv-nextline'); if (!el) return; var L = []; try { L = periods().length ? nextLine() : []; } catch (er) { L = []; }
      var h = L.map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('');
      if (el._h !== h) { el._h = h; q('p', el).innerHTML = h; } el.hidden = !L.length || NAT.on(); $('tvEl').classList.toggle('has-nextline', !el.hidden);
    }
    /* Upstream: where the change already is. Colder air: towns in the quarter the new wind blows from that are 6° or more colder than here.
       What is falling: towns reporting snow or rain while it is dry here. Nearest first, four at most. */
    function upstream() {
      var now = Date.now(), la = +currentLat, lo = +currentLon, o = typeof _nowObs !== 'undefined' ? _nowObs : null; if (!o || o.tempF == null || !isFinite(la)) return null;
      var st = (S.tick || []).filter(function (s) { return s.near && isFinite(s.la) && isFinite(s.lo) && s.tf != null && now - s.t <= 80 * MIN; }).map(function (s) {
        return { city: s.city, tf: Math.round(s.tf), mi: miles(la, lo, s.la, s.lo), deg: bearing(la, lo, s.la, s.lo), wet: wetWx(s.sky) || /RA|SN|DZ|PL|FZ/.test(s.wx || ''), sky: s.sky, t: s.t }; }).filter(function (s) { return s.mi >= 12 && s.mi <= 220 && s.city !== city(); });
      var cr = crash(), out = { cold: [], wet: [], from: '' };
      if (cr && !cr.late) {
        var hr = hours(14).map(sample).filter(function (h) { return h.at >= cr.ten.at - HOUR && h.dir; })[0], wd = hr ? bearings.indexOf(hr.dir) * 22.5 : null;
        if (wd != null) { out.from = degName(wd); out.cold = st.filter(function (s) { return degGap(s.deg, wd) <= 70 && s.tf <= Math.round(o.tempF) - 6; }); }
      }
      if (!wetWx(skyNow()) && wetSoon(8)) out.wet = st.filter(function (s) { return s.wet && s.mi <= 150; });
      var by = function (a, b) { return a.mi - b.mi; }; out.cold.sort(by); out.wet.sort(by); out.cold = out.cold.slice(0, 4); out.wet = out.wet.slice(0, 4);
      return out.cold.length || out.wet.length ? out : null;
    }
    /* What just happened: for three hours after a fall or a spell ends. Facts from the station's own reports and the storm reports near. */
    function after() {
      var now = Date.now(), R = obsRows(), tr = obsTrend(), h = STORY.get(), facts = [], head = '', o = typeof _nowObs !== 'undefined' ? _nowObs : null;
      var fell = h && h.fell && now - h.fell.at <= 3 * HOUR ? h.fell : null, stopped = tr && !tr.wet && tr.since && now - tr.since <= 2 * HOUR ? tr : null;
      if (!fell && !stopped) return null;
      if (fell) { head = 'Down ' + Math.round(fell.from - fell.to) + '\u00B0 since ' + clock5(fell.at0); facts.push(['The fall', Math.round(fell.from) + '\u00B0 to ' + Math.round(fell.to) + '\u00B0', clock5(fell.at0) + ' to ' + clock5(fell.at)]); }
      if (stopped) { var wetR = R.filter(function (r) { return wetWx(r.wx); }), kind = sinceWords(tr).replace(/ stopped about .*$/, '');
        if (!head) head = kind + ' ended about ' + clock5(tr.since);
        if (wetR.length) facts.push([kind, 'Ended ' + clock5(tr.since), R[0] && wetR[0].t - R[0].t > 20 * MIN ? 'It began about ' + clock5(wetR[0].t) : 'It was falling six hours ago']); }
      var g = R.filter(function (r) { return r.gust != null; }).sort(function (a, b) { return b.gust - a.gust; })[0];
      if (g && g.gust >= 30) facts.push(['Peak gust', Math.round(g.gust) + ' mph', 'At ' + clock5(g.t)]);
      var hi = R.filter(function (r) { return r.f != null; }).sort(function (a, b) { return b.f - a.f; })[0];
      if (!fell && hi && o && o.tempF != null && hi.f - o.tempF >= 8) facts.push(['Temperature', Math.round(hi.f) + '\u00B0 to ' + Math.round(o.tempF) + '\u00B0', 'Since ' + clock5(hi.t)]);
      var fs = frozeSince(); if (fs) facts.push(['Below freezing', 'Since ' + clock5(fs.at), fs.wet ? 'Wet roads and walks can be icy' : '']);
      else if (o && o.tempF != null && o.tempF <= 32 && stopped) facts.push(['On the ground', Math.round(o.tempF) + '\u00B0 now', 'What fell can be icy']);
      var reps = []; Object.keys(LIVE.items).forEach(function (k) { var it = LIVE.items[k]; if (it && it.kind === 'lsr') (it.rep || []).forEach(function (x) { if (now - x.t <= 3 * HOUR && !reps.some(function (y) { return y.t === x.t && y.type === x.type && y.city === x.city; })) reps.push(x); }); });
      reps.sort(function (x, y) { return y.t - x.t; }); reps = reps.slice(0, 3);
      return facts.length >= 2 || reps.length ? { head: head, facts: facts.slice(0, 4), reps: reps } : null;
    }
    return { look: look, echo: echo, haze: haze, ltg: ltg, next: nextLine, upstream: upstream, after: after, found: found, where: where, word: fallWord, _N: N,
             show: function () { return CFG.mode !== 'storm' && !away() && !!echo() && echo().mi <= 30; } };
  })();
  function segUpstream(st, r) {
    var u = NOWL.upstream(); if (!u) return false; var o = _nowObs, c = city(), cold = u.cold.length > 0, rows = cold ? u.cold : u.wet, f = rows[0];
    layout('full'); head(cold ? 'Upstream' : 'Falling nearby', 'Airport reports, ' + (rows.length > 1 ? 'the latest ' + ago(Math.min.apply(null, rows.map(function (s) { return s.t; }))) : ago(f.t)));
    lead(cold ? 'It is ' + f.tf + '\u00B0 in ' + f.city + ', ' + Math.round(f.mi) + ' miles ' + degName(f.deg) + ': ' + (Math.round(o.tempF) - f.tf) + '\u00B0 colder than here'
              : cap(String(f.sky || 'precipitation').split(',')[0]) + ' in ' + f.city + ', ' + Math.round(f.mi) + ' miles ' + degName(f.deg) + '. Dry in ' + c + ' for now');
    st.innerHTML = '<div class="tv-up"><div class="tv-up-here"><span>' + esc(c) + ' now</span><b style="color:' + tcol(Math.round(o.tempF)) + '">' + Math.round(o.tempF) + '\u00B0</b><i>' + esc(cap(skyNow() || '')) + '</i></div>' +
      '<div class="tv-up-rows">' + rows.map(function (s) { return '<div class="tv-up-row"><b>' + esc(s.city) + '</b><span>' + Math.round(s.mi) + ' mi ' + esc(degName(s.deg)) + '</span><em style="color:' + tcol(s.tf) + '">' + s.tf + '\u00B0</em><i>' +
        esc(cold ? (Math.round(o.tempF) - s.tf) + '\u00B0 colder' + (s.wet ? ', ' + String(s.sky).split(',')[0] : '') : cap(String(s.sky || '').split(',')[0])) + '</i></div>'; }).join('') + '</div>' +
      stamp(cold ? 'Towns to the ' + u.from + ', where the wind is forecast to come from, that are 6\u00B0 or more colder than ' + c + ' now.' : 'Towns within 150 miles reporting rain or snow now.') + '</div>';
  }
  function segAfter(st) {
    var a = NOWL.after(); if (!a) return false;
    layout('full'); head('What just happened', 'From the reports at ' + (_nowObs && _nowObs.x && _nowObs.x.station ? _nowObs.x.station : 'the station') + ' over the past six hours'); lead(a.head);
    st.innerHTML = '<div class="tv-after"><div class="tv-after-facts">' + a.facts.map(function (f) { return '<div class="tv-after-f"><span>' + esc(f[0]) + '</span><b>' + esc(f[1]) + '</b><i>' + esc(f[2] || '') + '</i></div>'; }).join('') + '</div>' +
      (a.reps.length ? '<div class="tv-after-reps"><h3>Reported nearby</h3>' + a.reps.map(function (x) { return '<p><b>' + esc(cap(String(x.type || 'report').toLowerCase()) + (x.mag ? ' ' + x.mag + (x.unit ? ' ' + String(x.unit).toLowerCase() : '') : '')) + '</b> ' + esc((x.city ? x.city + ', ' : '') + Math.round(x.mi) + ' miles away, ' + ago(x.t)) + '</p>'; }).join('') + '</div>' : '') + '</div>';
  }

  /* ════ v3.221.0: no two screens disagree ════
     Every screen is held, as it comes on, against what the others say, by the same readings they use. What is wrong is logged once ("[TV] disagree:"); a
     screen that says a road is clear when the forecasters warn of ice on it, or gives another normal than the almanac, is passed over, since a
     screen left out misleads nobody. The opening, an alert and the warnings' own screens are never passed over: for those it is only the log.
     check(id, words) gives the list of faults; tests/check_tv_agree.cjs puts every screen of made-up days through it. */
  var AGREE = (function () {
    var told = {}, names = {}, KEEP = /^(open|update|alert|tornado|heading|bulletin|night|since|now|nat-home)$/;
    function check(id, x) {   // x: { head, lead, body, days: the names on the week's board }
      var out = [], all = [x.head, x.lead, x.body].join(' \n '), cn = typeof climateNormals !== 'undefined' ? climateNormals : null, m, home = !/^(nat|ch|wd|mdl|visit)-/.test(id) || id === 'nat-home';
      if (/(?:^|[^\d.])0 mph\b/.test(id === 'winds' ? [x.head, x.lead].join(' ') : all)) out.push('a wind of 0 mph');
      if (home && cn && cn.avgHigh != null) { var re = /\bnormal(?: high)?(?: of)? (-?\d+)\u00B0/g; while ((m = re.exec(all))) if (+m[1] !== cn.avgHigh && +m[1] !== cn.avgLow) out.push('a normal of ' + m[1] + '\u00B0 where the almanac has ' + cn.avgHigh + '\u00B0'); }
      if (id === 'forecast' && x.days && x.days.length) (String(x.lead).match(/\b(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)\b/g) || []).forEach(function (d) { if (x.days.indexOf(d) < 0) out.push(d + ' in the title and not on the board'); });
      if (id === 'day') { var f = null, D = dayPlan(); if (D && D.am) f = fogIn(D.am.r[0].t, D.am.r[D.am.r.length - 1].t + HOUR); if (f && (f.freezing || f.slick) && D.am.lo <= 34 && /^clear going/i.test((x.first || '').trim())) out.push('a clear commute under a word of freezing fog'); }
      if (id === 'open' || id === 'nat-home' || id === 'update') { var g = fogAhead(18); if (g && (g.freezing || g.slick) && !S.alerts.length && !/fog|freez|\bic[ey]\b|slick/i.test(x.lead + ' ' + x.story)) out.push('the forecasters\u2019 freezing fog is not in the opening'); }
      if (x.key && x.head) { var w = names[x.key]; if (w && w.n !== x.head && Date.now() - w.t < 10 * MIN) out.push('a storm called ' + w.n + ' a moment ago and ' + x.head + ' now'); names[x.key] = { n: x.head, t: Date.now() }; }
      return out;
    }
    function look(seg) {   // the screen that is up: true when it may stay
      var st = stage(), tx = function (s) { var e = q(s, st); return e ? e.textContent : ''; }, faults = [];
      try { faults = check(seg.id, { head: q('#tvEl .tv-h').textContent, lead: q('#tvEl .tv-lead').textContent, body: /^(ch|wd)-|^bulletin$|^alert$|^forecaster$/.test(seg.id) ? '' : st.innerText || '', story: tx('.tv-story'), first: tx('.tv-plan-c b'), key: /^nat-map-/.test(seg.id) ? seg.id : '',
        days: Array.prototype.map.call(st.querySelectorAll('.tv-day-n'), function (e) { return e.textContent; }) }); } catch (e) { return true; }
      faults.forEach(function (f) { var k = seg.id + '|' + f; if (told[k]) return; told[k] = 1; try { console.warn('[TV] disagree: ' + seg.id + ': ' + f); } catch (e) { /* no console */ } });
      return !faults.length || KEEP.test(seg.id) || !!CFG.seg;
    }
    return { check: check, look: look, _told: told };
  })();

  /* ════ v3.222.0: one story, and a round edited around it ════
     Mike, 28 December 2026: TV should be a 10/10. Watching a quiet evening at Oconomowoc that day: sixteen screens in four minutes, eight of them on
     because "Every time round", three radar maps with nothing near on any of them, tonight and tomorrow on two screens running, and the one thing that
     mattered, freezing fog on the morning roads, on the ninth.
     LEAD is the producer. The opening already chooses what leads (story(), S.topic); here
       name()   says it in a few words, on a quiet day as on a stormy one, for the screens that belong to it;
       why(id)  is what a screen has to say today, from the readings themselves ("Down to 30° by midnight", "Rain on radar 12 miles west"), or ''
                when it has nothing beyond its own name;
       cut()    leaves out of My Weather's round what has nothing to say: the local radar when nothing is within 30 miles and nothing is due (the region's
                stands in, so there is always one), a second radar, the country's radar (the map of the country has it drawn), tonight and tomorrow when
                the opening's three cards have said it all, the region's temperatures when they are all alike, the almanac when the day is an ordinary one.
                What is left out comes back by itself when it has something, and by turns every third round, so nothing is gone for good.
     Not under an alert or on a storm day, whose rounds are chosen by the weather already, nor with More detail, which is asked for. */
  var LEAD = (function () {
    var CORE = /^(open|now|hourly|forecast|day|forecaster|since|visit-.*)$/;
    function topic() { try { story(); } catch (e) { return 'plain'; } return S.topic; }
    function fog() { try { return topic() === 'fog' ? fogAhead(18) : null; } catch (e) { return null; } }
    function name() {
      var t = topic(), c; if (t === 'fog') { var f = fogAhead(18); return f ? fogStory(f).h.replace(/^./, function (x) { return x.toLowerCase(); }) : ''; }
      if (t === 'cold') { c = coldest(); return c ? 'wind chills near ' + c.wc + '\u00B0' : 'the cold'; }
      return t === 'snow' ? 'the snow' : t === 'storms' ? 'the storm risk today' : t === 'frost' ? 'frost tonight' : t === 'freeze' ? 'the freeze tonight' : t === 'wind' ? 'the wind' : '';
    }
    function near() { var x = NOWL._N.fake || NOWL._N.near; return x && Date.now() - x.at <= 20 * MIN && !x.echoErr ? x : null; }
    function empty() { return !!near() && !NOWL.echo() && !NOWL.ltg() && !wetWx(skyNow()) && !wetSoon(6); }   // looked, and nothing within 30 miles, nor due
    function spread() { var v = (S.tick || []).filter(function (s) { return s.near && s.tf != null && Date.now() - s.t <= 90 * MIN; }).map(function (s) { return Math.round(s.tf); }); return v.length < 4 ? null : Math.max.apply(null, v) - Math.min.apply(null, v); }
    function off() { var cn = typeof climateNormals !== 'undefined' ? climateNormals : null, d = periods().slice(0, 3).filter(function (p, i) { return p.isDaytime && !(i === 0 && dayDone(p)); })[0]; return cn && cn.avgHigh != null && d ? { p: d, by: tF(d) - cn.avgHigh, rec: cn.recordHigh && cn.recordLow ? Math.min(Math.abs(cn.recordHigh.value - tF(d)), 99) : null, hi: cn.recordHigh && cn.recordHigh.value } : null; }
    function why(id) {
      var o = typeof _nowObs !== 'undefined' ? _nowObs : null, x, f, tr;
      if (id === 'now') {
        f = fog(); if (f && o && o.tempF != null && o.x && o.x.dewF != null && o.tempF - o.x.dewF <= 3) return o.tempF - o.x.dewF <= 0 ? 'The air is saturated: fog can form' : 'The air is ' + (o.tempF - o.x.dewF) + '\u00B0 from saturated: fog can form';
        tr = obsTrend(); x = sinceWords(tr); if (x && tr && tr.wet) return x; x = trendWords(tr); return x && !/steady/.test(x) ? x + ' at the station' : o && o.x && o.x.obsT ? 'The ' + clock(o.x.obsT) + ' report' : ''; }
      if (id === 'radar' || id === 'radar2') { var e = NOWL.echo(); if (wetWx(skyNow())) return ''; if (e) return NOWL.word() + ' on radar ' + (e.mi < 1.5 ? 'over ' + city() : NOWL.where(e)); return wetSoon(6) ? 'Rain or snow is due within six hours' : empty() ? (NOWL.haze() ? 'Nothing falling is reported near' : 'Nothing within 30 miles') : 'What is near, and what is not'; }
      if (id === 'regional') return empty() ? (NOWL.haze() ? 'Nothing falling near: the wider view' : 'Nothing within 30 miles: the wider view') : 'What is upstream';
      if (id === 'hourly') { var hs = hours(12).map(sample).filter(function (h) { return h.temp != null && isFinite(h.at); }); var hs0 = hs; if (hs.length > 6 && o && o.tempF != null && hs[0].at <= Date.now()) hs = hs.slice(1); if (hs.length < 6) return ''; /* v3.235.0: the hour under way is what is observed */ f = o && o.tempF != null ? o.tempF : hs[0].temp; var lo = hs.reduce(function (a, b) { return b.temp < a.temp ? b : a; }), hi = hs.reduce(function (a, b) { return b.temp > a.temp ? b : a; }), ofc = function (h, up) { var v = typeof officialTurn === 'function' ? officialTurn(h.at, h.temp, up) : null; return v == null ? h : Object.assign({}, h, { temp: v }); }; lo = ofc(lo, false); hi = ofc(hi, true); var wet = hs0.filter(function (h) { return h.pop >= 40; })[0];
        if (wet && wet.at > Date.now()) return 'Rain or snow likely from ' + evClock(wet.at); return f - lo.temp >= 4 && f - lo.temp >= hi.temp - f ? 'Down to ' + lo.temp + '\u00B0 by ' + evClock(lo.at) : hi.temp - f >= 4 ? 'Up to ' + hi.temp + '\u00B0 by ' + evClock(hi.at) : 'Little change in the next 12 hours'; }
      if (id === 'outlook') { if (edition() === 'evening') return ''; x = nextPair().filter(function (p) { return pop(p) >= 20; })[0]; return x ? pop(x) + '% chance of rain or snow ' + pname(x) : ''; }
      if (id === 'forecast') { x = spells(156)[0]; return x ? cap(spellWord(x)) + (x.a <= Date.now() ? ' now, and what follows' : ' next, ' + dayPhrase(x.a)) : 'No rain or snow in sight'; }
      if (id === 'forecaster') return DISC.now() ? 'What they say about the fog' : 'What the forecasters are watching';
      if (id === 'day' && edition() !== 'morning') { var P1 = dayPlan(), bad = P1 && [P1.am && P1.am.d.bad ? ['morning', P1.am.d] : null, P1.pm && P1.pm.d.bad ? ['evening', P1.pm.d] : null].filter(Boolean)[0]; return bad ? 'The ' + bad[0] + (P1.work ? ' commute' : ' drive') + ': ' + bad[1].w.toLowerCase() : P1 && P1.best ? 'The commute, and the best hours outside' : ''; }
      if (id === 'satellite') { var fp = periods()[0], now1 = skyNow(), cl = function (s) { return /cloud|overcast|fog/i.test(s) && !/partly|few|mostly clear/i.test(s); }; return fog() ? 'Where the low cloud is' : now1 && fp && cl(now1) !== cl(fp.shortForecast || '') ? (cl(now1) ? 'Cloudy now, clearing ' : 'Clear now, clouding over ') + pname(fp) : ''; }
      if (id === 'temps') { x = spread(); return x != null && x >= 10 ? anA(x) + x + '\u00B0 spread across the region' : ''; }
      if (id === 'visib') { x = (S.tick || []).filter(function (s) { return s.near && s.vis != null && s.vis < 3 && Date.now() - s.t <= 90 * MIN; }); return fog() || x.length ? 'Fog or haze is cutting visibility' : ''; }
      if (id === 'almanac') { x = off(); return !x ? '' : x.rec != null && x.rec <= 4 ? cap(pname(x.p)) + ' is near the record of ' + x.hi + '\u00B0' : Math.abs(x.by) >= 8 ? cap(pname(x.p)) + ' is ' + Math.abs(x.by) + '\u00B0 ' + (x.by > 0 ? 'above' : 'below') + ' normal' : ''; }
      if (id === 'cams') return CFG.mode === 'cams' ? '' : 'A look outside';
      if (id === 'national') { var L = typeof EVENTS !== 'undefined' ? EVENTS.list() || [] : []; return L.length ? 'The biggest weather in the country' : ''; }
      return '';
    }
    function cut(list, blk, cyc) {
      var out = [], third = (cyc || 0) % 3, bare = empty(), haveWide = false, keep = function (s) {
        var id = s.id, k = EXTRAS.indexOf(id); if (blk.indexOf(id) >= 0 || CORE.test(id) || k < 0 && !/^(radar|satellite|outlook)$/.test(id)) return true;
        if (id === 'radar') return !bare || !list.some(function (x) { return x.id === 'regional'; });
        if (id === 'regional') return bare;
        if (id === 'nationalRadar') return false;
        if (id === 'outlook') return edition() === 'evening' || !!why(id);
        if (id === 'satellite') return !!why(id) || third === 1 || !bare;
        if (id === 'surface') return third === 0;
        if (id === 'almanac') return !!why(id) || third === 1;
        if (id === 'cams') return !cyc || cyc % 2 === 1; if (id === 'national') return !cyc || cyc % 2 === 0;   // both on the first round, then one or the other
        return true;
      };
      out = list.filter(keep); var i = out.map(function (s) { return s.id; }).indexOf('regional'); if (bare && i > 2) { var r = out.splice(i, 1)[0], n = out.map(function (s) { return s.id; }).indexOf('now'); out.splice(n + 1 + blk.length, 0, r); }   // the one radar keeps the radar's place
      return out.length >= 6 ? out : list;
    }
    return { topic: topic, name: name, why: why, cut: cut, fog: fog, empty: empty, spread: spread };
  })();
  /* The fog's own screen: how close the air is to it here and at the towns around, and the night's hours it is spoken of for. */
  function segFog(st) {
    var f = fogAhead(18), o = typeof _nowObs !== 'undefined' ? _nowObs : null; if (!f) return false; var x = (o && o.x) || {}, S1 = fogStory(f), rows = hours(30).map(sample).filter(function (h) { return h.temp != null && h.at + HOUR > Date.now() && h.at < Math.max(f.b + 2 * HOUR, Date.now() + 10 * HOUR); }).slice(0, 18);
    layout('full'); head(f.freezing ? 'Freezing fog' : 'Fog', f.src === 'hourly' ? 'National Weather Service hourly forecast, and airport reports' : f.src === 'station' ? 'Airport reports' : (afdItems().meta || 'The forecast office\u2019s discussion') + ', and airport reports'); lead(f.src === 'station' ? 'Fog is reported at ' + (x.station || 'the station') : S1.n || S1.h);
    var gap = o && o.tempF != null && x.dewF != null ? o.tempF - x.dewF : null, cards = [];
    if (gap != null) cards.push(['Air and dew point', gap <= 0 ? 'The same' : gap + '\u00B0 apart', gap <= 3 ? 'Close enough for fog' : gap <= 6 ? 'Closing as it cools' : 'Fog needs them together']);
    if (o && o.wind) cards.push(['Wind', /calm|^\D*0 mph/i.test(o.wind) ? 'Calm' : esc(o.wind), /calm|\b[0-6] mph/i.test(o.wind) ? 'Light wind lets fog form' : 'Wind works against it']);
    if (x.vis != null) cards.push(['Visibility', (+x.vis >= 10 ? '10+' : x.vis) + ' mi', x.obsT ? 'At ' + clock(x.obsT) : '']);
    var T = (S.tick || []).filter(function (s) { return s.near && s.tf != null && s.df != null && Date.now() - s.t <= 90 * MIN; }).map(function (s) { return { c: s.city, g: Math.max(0, Math.round(s.tf) - Math.round(s.df)), v: s.vis, fg: /\bFG\b|FZFG|\bBR\b/.test(s.wx || '') }; }).filter(function (s) { return s.c !== city(); }).sort(function (a, b) { return (b.fg ? 1 : 0) - (a.fg ? 1 : 0) || (a.v == null ? 99 : a.v) - (b.v == null ? 99 : b.v) || a.g - b.g; }).slice(0, 5);
    var lo = Math.min.apply(null, rows.map(function (h) { return h.temp; }));
    st.innerHTML = '<section class="tv-fog"><div class="tv-fog-top"><div class="tv-fog-cs">' + cards.map(function (c) { return '<div class="tv-fog-c"><span>' + esc(c[0]) + '</span><b>' + c[1] + '</b><i>' + esc(c[2]) + '</i></div>'; }).join('') + '</div>' +
      (T.length >= 2 ? '<div class="tv-fog-t"><h3>Around the region now</h3>' + T.map(function (s) { return '<p' + (s.fg ? ' class="on"' : '') + '><b>' + esc(s.c) + '</b><span>' + (s.fg ? 'Fog or mist' : s.g <= 0 ? 'Saturated' : s.g + '\u00B0 from saturated') + '</span><em>' + (s.v == null ? '' : (s.v >= 10 ? '10+' : s.v < 1 ? { 0.25: '\u00BC', 0.5: '\u00BD', 0.75: '\u00BE' }[s.v] || 'Under 1' : Math.round(s.v * 10) / 10) + ' mi') + '</em></p>'; }).join('') + '</div>' : '') + '</div>' +
      (rows.length >= 6 ? '<div class="tv-fog-h"><h3>When</h3><div class="tv-fog-strip">' + rows.map(function (h, i) { var on = h.at < f.b && h.at + HOUR > f.a; return '<div class="' + (on ? 'on' : '') + (h.temp <= 32 ? ' fz' : '') + '"><b>' + h.temp + '\u00B0</b><i></i><span>' + (i === 0 || hzHour(h.at) % 3 === 0 ? esc(evClock(h.at).replace('midnight', '12 AM').replace('noon', '12 PM')) : '') + '</span></div>'; }).join('') + '</div><div class="tv-fog-key"><span class="on">' + (f.sure ? 'Fog in the forecast' : 'Fog possible') + '</span>' + (lo <= 32 ? '<span class="fz">32\u00B0 or below: it can freeze on roads</span>' : '') + '</div></div>' : '') +
      stamp('Hours: ' + (f.src === 'hourly' || f.src === 'both' ? 'the National Weather Service forecast' : f.src === 'station' ? 'the station\u2019s report' : 'read from the forecasters\u2019 discussion') + '. Temperatures: the hourly forecast.') + '</section>';
  }

  /* ════ v3.180.0: why this screen is on ════
     One short line under the acts, on every screen: the story it belongs to, the weather that called for it, or that it comes round every
     time or by turns. A screen with no reason does not belong in a rundown, and tests/check_tv_story.cjs fails on one. */
  function storyName() {   // the story that leads, in a few words
    var cr = crashStory(); if (cr) return 'the fall to ' + cr.lo.temp + '\u00B0';
    var e = event(); if (e && evTier(e) === 'lead' && e.phase !== 'after') return evWord(e).toLowerCase() + ' ' + (e.phase === 'ongoing' ? 'under way' : dayPhrase(e.a));
    return LEAD.name();   // v3.222.0: a quiet day has a lead too
  }
  var WHY_ROUND = { now: 'the latest report from the station', radar: 'the radar', radar2: 'the radar', satellite: 'the clouds from above', hourly: 'the next 12 hours', outlook: 'tonight and tomorrow', forecast: 'the week ahead', day: 'the hours for your plans', future: 'where the radar goes next' };
  var WHY_TURNS = { temps: 'The region\u2019s temperatures', winds: 'The region\u2019s winds', visib: 'How far you can see', surface: 'Fronts and pressure', regional: 'The region\u2019s radar', nationalRadar: 'The country\u2019s radar', national: 'The country\u2019s weather', forecaster: 'The forecasters\u2019 own words', cams: 'A look outside', almanac: 'Records and normals' };
  var WHY_DESK = { tracks: 'where each storm is headed', six: 'the next six hours', velocity: 'the wind inside the storms', xsec: 'a slice through the strongest storm', swaths: 'where rotation and hail have been',
    phase: 'what is falling where', band: 'the heaviest band', changeover: 'when it changes over', snowOdds: 'how sure the snow totals are', impacts: 'how hard the storm hits', reports: 'snow measured so far', column: 'the air the snow falls through',
    rainfall: 'rain measured so far', rainTiming: 'when the rain falls', runoff: 'how much rain the ground can take', water: 'the rivers', rainOdds: 'how sure the rain totals are' };
  function whyOf(seg) {
    if (!seg) return ''; var id = seg.id, c = city();
    try {
      if (typeof seg.why === 'function') { var own = seg.why(); if (own) return own; }
      if (seg === TORNADO) return TORN.why();
      if (seg === HEADING) return 'A warned storm is on a course for ' + c;
      if (seg === ALERT) { var w = S.warnPick || S.alerts.filter(isWarn)[0]; return (w && w.event ? w.event : 'A warning') + ' in force for ' + c; }
      if (seg === BULLETIN) return 'Just issued for ' + c + ' or close by';
      if (seg === UPDATE) return calm() ? 'The headline again' : 'The headline again, every two minutes';
      if (/^visit-/.test(id)) return 'One of your places';
      if (CFG.mode === 'models' && MDL.why(id)) return MDL.why(id);   // v3.206.0
      if (NAT.on() && id === 'nationalRadar') return 'The country\u2019s radar in motion';
      var sn = storyName(), blk = storyBlock(), e = event(), m = mood(), d1 = EX.spc && EX.spc[0], al = S.alerts.filter(isWarn)[0] || S.alerts[0];
      if (id === 'open') return al ? al.event + ' in force for ' + c : sn ? 'The top story: ' + sn : 'The headline for ' + c;
      if (id === 'fog') { var fw = fogAhead(18); return fw && LEAD.topic() === 'fog' ? 'The top story: ' + LEAD.name() : 'The forecasters mention fog'; }
      if (id === 'after') return 'It ended within the past three hours';
      if (id === 'upstream') { var up = NOWL.upstream(); return up && up.cold.length ? 'The colder air has reached towns to the ' + up.from : 'Rain or snow is reported nearby, and none here'; }
      if (blk.indexOf(id) >= 0 && sn) return 'Part of the story: ' + sn;
      if (WHY_DESK[id]) { var k = CFG.mode === 'storm' || stormOverride() ? coverage(m) : ''; return (k === 'winter' ? 'Winter storm coverage: ' : k === 'flood' ? 'Flood coverage: ' : k === 'severe' ? 'Storm coverage: ' : CFG.mode === 'storm' ? 'The Storm channel: ' : 'More detail: ') + WHY_DESK[id]; }
      if (id === 'event' || id === 'event2') return e ? cap(evWord(e).toLowerCase()) + (e.phase === 'ongoing' ? ' is under way' : e.phase === 'after' ? ' has just ended' : ' ' + dayPhrase(e.a)) + ': its hours' : 'The next storm, hour by hour';
      if (id === 'snow' || id === 'snowE') return 'Snow is in the forecast';
      if (id === 'rain') return 'Rain is in the forecast';
      if (id === 'winter') return 'Snow or bitter cold is in the forecast';
      if (id === 'models') return e ? 'How the models see the ' + evWord(e).toLowerCase() : 'Rain or snow is in the forecast';
      if (id === 'storms') return d1 && d1.n >= 0 && d1.words ? 'Today\u2019s storm outlook: ' + d1.words.replace(/,.*/, '').toLowerCase() : 'Thunder is in the forecast';
      if (id === 'changes') return 'The forecast changed at its last update';
      if (id === 'turn') { var s = turn(); return s && s.wind ? 'A turn of the wind is in the forecast' : s ? anA(Math.abs(s.diff)) + Math.abs(s.diff) + '\u00B0 swing is in the forecast' : 'A swing in the forecast'; }
      if (id === 'confidence' || id === 'guidance' || id === 'moisture') return 'More detail is switched on';
      if (id === 'day' && edition() === 'morning') return 'The morning edition: the commute and the day';
      if (id === 'outlook' && edition() === 'evening') return 'The evening edition: tonight and tomorrow';
      var lw = LEAD.why(id); if (lw) return lw;   // v3.222.0
      if (WHY_ROUND[id]) { var wet = wetWx(skyNow()); return id === 'radar' && wet ? cap(/snow|flurr/i.test(skyNow()) ? 'snow' : 'rain') + ' is falling at the station' : id === 'future' && (wet || wetSoon(8)) ? 'Rain or snow is on or near: where it goes' : cap(WHY_ROUND[id]); }
      if (CFG.mode === 'cams' && id === 'cams') return wetWx(skyNow()) ? 'It is falling at home: a look outside' : 'Home, between the storms';
      if (WHY_TURNS[id]) return WHY_TURNS[id];
    } catch (er) { /* a reading that fails leaves the screen without a line; the test is on the readings that work */ }
    return '';
  }
  function showWhy(seg) { var el = q('#tvEl .tv-why'), t = whyOf(seg); S.why = t; if (!el) return; el.textContent = t; var i = t.lastIndexOf(': '); if (i > 12 && el.scrollWidth > el.clientWidth + 1) el.textContent = S.why = t.slice(0, i); }   // v3.233.1: too long for its line, it gives up the storm's name, which the title has

  // Interrupt only between finished segments. A recap never consumes a slot or a manual tap.
  function calm() { if (S.alerts.some(function (a) { return isWarn(a) || /Watch$/.test(a.event || ''); })) return false; var e = event(); return !(e && /ongoing|imminent/.test(e.phase)); }   // v3.235.0: no warning, no watch, no storm: the opening came back every two minutes with the same words
  function recapDue(list, at) {
    var nx = list[(S.i + 1) % list.length];
    return !CFG.seg && !CFG.fast && !NAT.on() && S.lastLocal && at - S.lastLocal >= (calm() ? 290000 : 110000) && nx && nx.id !== 'open' &&
      S.cur !== UPDATE && S.cur !== ALERT && !S.alerts.some(urgent) && periods().length && list[0] !== NIGHT && list[0] !== SINCESEG;
  }
  function go(step, automatic, interrupt) {
    if (S.on && TORN.take()) {   // v3.173.0: a tornado warning has the channel: Next and Previous change its shot, and nothing breaks in
      if (PAGE.up()) PAGE.close(true);   // v3.189.0: and the page edition comes off
      if (S.cur === TORNADO && TORN.on()) { if (!automatic && !interrupt && step) TORN.next(step); return; }
      clearTimeout(S.timer); IDENT.cut(); VOICE.stop(); S.dur = 0; if (S.loopWatch) { S.loopWatch.disconnect(); S.loopWatch = null; } S.radarStandby = null; S.loopPending = false; S.loopProgress = 0;
      airSeg(TORNADO, rundown(), ++S.seq); return;
    }
    clearTimeout(S.timer); IDENT.cut(); if (!S.on) return;
    if (interrupt && PAGE.up()) PAGE.close(true);   // v3.189.0: a break-in has TV back from the page edition
    VOICE.stop(); S.dur = 0;   // Play during a transition must not arm the previous segment's timer.
    if (S.loopWatch) { S.loopWatch.disconnect(); S.loopWatch = null; }
    S.radarStandby = null;
    S.loopPending = false; S.loopProgress = 0;
    var list = rundown(), my = ++S.seq, seg, turned = false;
    var warns = S.alerts.filter(isWarn);
    /* How often a warning comes back after its first showing. Tornado, thunderstorm, flash flood and squall warnings last an
       hour or a few: every third segment. One that runs for a day or more (river, coast, wind, winter): every seventh. One that
       has not started: every eleventh. With several, the urgent ones go first and the rest take turns. */
    var gap = warns.some(urgent) ? 2 : warns.some(started) ? 6 : 10;
    var bul = !CFG.seg && step > 0 && S.cur !== BULLETIN && S.cur !== ALERT && (S.sinceB == null || S.sinceB >= 2) ? nextBulletin() : null;
    if (warns.length && !CFG.seg && step > 0 && (interrupt || S.cur !== ALERT) && (S.warnShown === 0 || S.since >= gap)) { seg = ALERT; S.since = 0; S.warnShown = Date.now(); S.warnPick = nextWarn(warns); }
    else if (!CFG.seg && step > 0 && S.cur !== ALERT && S.cur !== HEADING && TORN.headDue()) seg = HEADING;   // v3.179.0: a warned storm on a course for the place
    else if (bul) { seg = BULLETIN; S.bul = bul; liveMark(bul.key); S.sinceB = 0; }   // v3.154.0: the live desk breaks in
    else if (!CFG.seg && step > 0 && S.cur !== ALERT && (seg = PLACES.due())) { /* v3.167.0: a warning just issued for another of my places */ }
    else if (automatic && recapDue(list, Date.now())) seg = UPDATE;
    else {
      /* where the rundown stands: the last regular segment shown (a warning is not a place in it). A segment that has dropped out
         of the rundown since (the rain ended) counts as the one before it, so the order carries on. */
      var cur = S.prev, at = cur ? list.indexOf(cur) : -1;
      var ord = program(mood());   // v3.149.0: the mood's order (a segment not in it, after the mood changed, starts the rundown over)
      /* v3.178.0: on National a story's screens go by the storm's key, and a storm can change its key (two states' names) or drop out of the
         first four between one screen and the next. The rundown carries on from where it stood; it starts over only on coming to the channel. */
      if (at < 0 && cur && NAT.on()) at = /^(nat|ch|mdl|wd)-/.test(cur.id) && S.i != null ? Math.min(S.i, list.length - 1) : -1;
      else if (at < 0 && cur) at = ord.indexOf(cur.id) < 0 ? -1 : list.filter(function (s) { return ord.indexOf(s.id) < ord.indexOf(cur.id); }).length - 1;
      if (CFG.mode === 'models' && !CFG.seg && step > 0 && MDL.turned()) at = -1;   // v3.212.0: something new leads the Models channel (an alert just issued, or the alerts read after the first screen): to its act now, not at the end of the round
      var ni = ((at + (step == null ? 1 : step)) % list.length + list.length) % list.length; if ((step == null || step > 0) && at >= 0 && ni <= at && (list.length > 1 || TAKE.live())) { S.cycle = (S.cycle || 0) + 1; turned = !!automatic; if (TAKE.live()) { TAKE.end(); return; } }   // v3.158.0: a pass round the rundown; v3.189.0: which is where a take ends
      var now1 = !CFG.seg && step > 0 && (CHASE.due(list) || WATCHD.due(list)); if (now1) ni = list.indexOf(now1);   // v3.220.0: a graver warning than any before it, or a watch or discussion just issued
      S.i = ni; seg = list[S.i]; S.prev = seg; S.since++; S.sinceB = (S.sinceB == null ? 2 : S.sinceB + 1);
    }
    /* v3.158.0: no blank air. A segment that fetches (the surface map, Future radar, the models) is made ready first, while the one
       on air stays on; one that cannot be made ready is passed over without its title ever showing. */
    /* v3.188.0: a round that turned over by itself opens from behind the ident */
    var first = TAKE.live() && TAKE.roll();   // v3.189.0: a take opens from behind the ident too
    var air = function () { if ((turned || first) && IDENT.fits(seg)) IDENT.play(function () { if (my === S.seq && S.on) airSeg(seg, list, my); }); else airSeg(seg, list, my); };
    if (seg !== ALERT && seg !== BULLETIN && seg.prep) {
      if (S.tuned && !((S.preps || {})[seg.id + '|' + placeKey()] || {}).done) tuning();   // v3.219.0: before the preparing begins, which may load a map
      var pe = prepOf(seg); if (S.tuned && !pe.done) tuning();
      if (!pe.done) { pe.p.then(function () { if (my !== S.seq) return; if (pe.ok === false && list.length > 1) { go(1); return; } air(); }); return; }
      if (pe.ok === false && list.length > 1) { S.timer = setTimeout(function () { if (my === S.seq) go(1); }, 30); return; }
    }
    air();
  }
  function prepOf(seg) {
    S.preps = S.preps || {}; var k = seg.id + '|' + placeKey(), e = S.preps[k];
    if (e && (!e.done || (seg.id !== 'tracks' && Date.now() - e.at < (seg.id==='band'?1:4) * MIN))) return e;
    e = S.preps[k] = { done: false, ok: null, at: Date.now() };
    var to = new Promise(function (res) { setTimeout(function () { res(false); }, CFG.fast ? 9000 : 20000); });
    e.p = Promise.race([Promise.resolve().then(seg.prep), to]).then(function (ok) { e.done = true; e.ok = ok !== false; e.at = Date.now(); return e.ok; },
                                                                function () { e.done = true; e.ok = false; e.at = Date.now(); return false; });
    return e;
  }
  function airSeg(seg, list, my) {
    var tv = q('#tvEl'); tv.classList.toggle('alerting', seg === ALERT || seg === TORNADO); if (seg !== TORNADO) TORN.hide();
    tv.classList.toggle('night', seg === NIGHT || (seg.id === 'radar' && quietNight()));   // v3.183.0: the overnight screen and its radar are dimmed
    markMode(); MUSIC.duck(seg === ALERT || seg === TORNADO || S.alerts.some(urgent));
    if (seg === list[0] && seg.id !== 'alert') maybeReload();
    /* v3.151.0: segments that share a picture (the radar's, or the Weather maps') are one block: inside a block the picture stays
       and only what is on it changes; a new block comes in behind a wipe, with the title slab drawn afresh. */
    var soft = !!S.cur && S.cur !== ALERT && seg !== ALERT && seg !== BULLETIN && S.cur !== BULLETIN && blockOf(S.cur) === blockOf(seg) && S.cur !== seg;
    S.cur = seg; hideNext();
    tv.setAttribute('data-mood', seg === ALERT || seg === TORNADO ? 'alert' : seg === BULLETIN ? 'bulletin' : mood()); tv.setAttribute('data-seg', seg.id);
    paintSky();
    var st = stage(), r = rail();
    if (!soft) wipe();
    st.classList.add('out'); r.classList.add('out');
    setTimeout(function () {
      if (my !== S.seq) return;
      S.tuned = 0; setWhere(''); CAMTV.stop(); tv.classList.remove('camfull'); park(seg); st.innerHTML = ''; r.innerHTML = ''; r.classList.remove('compact'); layout('map');
      head(seg.title, ''); lead('');
      var latest = rundown(); acts(latest.indexOf(seg) < 0 ? list : latest, seg);   // the alerts can load between choosing a segment and drawing the rail over it
      showWhy(seg);
      fitHead();
      var p; try { p = Promise.resolve(seg.show(st, r)); } catch (e) { p = Promise.reject(e); }
      p.then(function (ok) {
        if (my !== S.seq) return;
        st.classList.remove('out'); r.classList.remove('out');
        if (seg === TORNADO && ok !== false) { S.at = Date.now(); S.dur = dur(seg.len); hideNext(); return; }   // it runs until the warning ends
        if (ok === false) {   // nothing to show: on to the next (a single segment asked for says so and tries again in a minute)
          if (list.length === 1) { park(null); layout('full'); st.innerHTML = '<div class="tv-msg">Nothing to show here for ' + esc(city()) + ' right now. Trying again in a minute.</div>'; }
          S.timer = setTimeout(function () { go(list.length > 1 ? 1 : 0); }, list.length > 1 ? 400 : 60000); return; }
        if (!AGREE.look(seg) && list.length > 1) { S.timer = setTimeout(function () { if (my === S.seq) go(1); }, 30); return; }   // v3.221.0
        S.at = Date.now(); S.dur = dur(typeof seg.len === 'function' ? seg.len() : seg.len); S.dur = Math.max(S.dur, VOICE.cue(seg)); TAKE.mark(seg);
        if (seg === UPDATE || seg.id === 'open') S.lastLocal = S.at;
        fitHead(); fitStory(); buildIn(st, r);
        if (!S.paused) { scheduleAdvance(); upNext(list, seg); }
        if (!CFG.seg && !CFG.nowarm) prewarm(list);   // v3.150.0
      }, function (e) {
        if (my !== S.seq) return;
        console.warn('[TV] ' + seg.id + ': ' + ((e && e.message) || e));
        st.classList.remove('out'); r.classList.remove('out');
        S.timer = setTimeout(function () { go(list.length > 1 ? 1 : 0); }, list.length > 1 ? 400 : 60000);
      });
    }, soft ? 300 : 420);   // a wipe covers the frame at 420 ms
  }
  function scheduleAdvance() {
    var my = S.seq, due = S.at + S.dur;
    function advance() {
      if (my !== S.seq || S.paused) return;
      // End on the last frame. Extend the grace period only for genuine progress,
      // so a slow renderer can finish and a frozen one cannot hold the channel.
      if (S.loopPending && (document.hidden || Date.now() < Math.max(due, S.loopProgress) + 15000)) {
        S.timer = setTimeout(advance, document.hidden ? 1000 : 100); return;
      }
      go(1, true);
    }
    /* v3.207.0: what is left of the screen's time, not all of it. The cameras set their screen's length again as each comes on, and from v3.203.0 each time
       started the whole length over: the last camera of three stayed for 51 seconds in place of 15, and the last of ten would have for two minutes. */
    S.timer = setTimeout(advance, Math.max(0, due - Date.now()));
  }
  function pause(v) {
    S.paused = v; if (v) VOICE.stop(); var b = q('#tvEl [data-tv="pause"]'); if (b) b.textContent = v ? 'Play' : 'Pause';
    clearTimeout(S.timer); hideNext();
    if (!v && S.dur && S.cur !== TORNADO) { S.at = Date.now(); if (!CAMTV.play()) scheduleAdvance(); }
  }

  /* ---- Right now ---- */
  function segNow(st, r) {
    var o = typeof _nowObs !== 'undefined' ? _nowObs : null;
    if (!o || o.tempF == null) { if (Date.now() - S.loadedAt > 90000) refreshPlace(); return false; }   // v3.151.0: the observation did not load: ask again now, not in 10 minutes
    layout('now'); var x = o.x || {};
    head('Right now', x.station ? 'Observed at ' + x.station : '');
    var n6 = next6(); lead(x.obsT ? 'Latest observation  ·  ' + clock(x.obsT) : 'Latest observation');
    var tiles = [];
    if (o.feels != null && o.feels !== o.tempF) tiles.push(['Feels like', o.feels + '°', x.feelsWhy || '']);
    if (o.wind) tiles.push(['Wind', esc(o.wind), '']);
    if (x.dewF != null) tiles.push(['Dew point', x.dewF + '°', '']);
    if (x.rh != null) tiles.push(['Humidity', x.rh + '%', '']);
    if (x.pressure) tiles.push(['Pressure', x.pressure + ' in', '']);
    if (x.vis != null) tiles.push(['Visibility', (+x.vis >= 10 ? '10+' : x.vis) + ' mi', '']);
    var sd = window._solarToday, now = Date.now();
    if (sd && sd.sunrise && sd.sunset) { var ev = now < +sd.sunrise ? ['Sunrise', sd.sunrise] : now < +sd.sunset ? ['Sunset', sd.sunset] : null;
      if (!ev && typeof solarTimes === 'function' && isFinite(+currentLat)) try { var dm = new Date(now + 24 * HOUR).toLocaleDateString('en-CA', { timeZone: tz() }).split('-').map(Number), st1 = solarTimes(dm[0], dm[1], dm[2], +currentLat, +currentLon); if (st1 && st1.sunrise) ev = ['Sunrise', st1.sunrise]; } catch (er) { ev = null; }   // v3.224.0: after dark, tomorrow's
      if (ev) tiles.push([ev[0], clock(+ev[1]), '']); }
    var np = nextPrecip();
    var stale = x.obsT && Date.now() - x.obsT > 90 * MIN;
    var tr = stale ? null : obsTrend(), tw = trendWords(tr), sw = tr && tr.since && Date.now() - tr.since <= 3 * HOUR ? sinceWords(tr) : '';   // v3.177.0
    st.innerHTML = '<div class="tv-now' + (stale ? ' stale' : '') + '">' +
      '<div class="tv-now-main"><div class="tv-now-t" style="color:' + tcol(o.tempF) + '"><span data-count="' + o.tempF + '">' + o.tempF + '</span><sup>°</sup></div>' +
        '<div class="tv-now-d"><span class="tv-now-ic" aria-hidden="true">' + (typeof wxColor === 'function' ? wxColor(o.desc, x.night || skyFor().night) : '') + '</span><span>' + esc(o.desc || '') + (tw ? '<em class="tv-now-tr' + (/^Down/.test(tw) ? ' down' : /^Up/.test(tw) ? ' up' : '') + '">' + esc(tw) + '</em>' : '') + '</span></div></div>' +
      '<div class="tv-now-grid">' + tiles.slice(0, 6).map(function (t) { return fact(t[0], t[1], t[2]); }).join('') + '</div>' +
      '<div class="tv-now-next">' + (n6 ? '<p><b>Forecast · Next 6 hours</b>' + esc(n6) + '</p>' : '') + (sw ? '<p><b>At the station</b>' + esc(sw) + '</p>' : np ? '<p><b>Rain and snow</b>' + esc(np) + '</p>' : '') + '</div>' +
      (x.obsT ? (Date.now() - x.obsT > 90 * MIN ? '<p class="tv-stamp tv-stale">' + esc('This is the latest report from ' + (x.station || 'the nearest station') + ', made ' + ago(x.obsT) + ' (' + clock(x.obsT) + '). The station has not reported since.') + '</p>' : stamp('Observed ' + clock(x.obsT) + ', ' + ago(x.obsT))) : '') + '</div>';
  }

  /* ---- Radar: the app's own radar card, looping ---- */
  // Both map players update the DOM after drawing each frame. Count consecutive
  // frames on the visible stage, never a pass that started off screen.
  function watchLoop(target, read, stop, passes) {
    var completed = 0;
    var my = S.seq, last = -1, best = -1, series;
    function reset() { completed = 0; last = best = -1; S.loopPending = true; S.loopProgress = Date.now(); }
    function frame() {
      if (my !== S.seq || document.hidden) return;
      var f = read();
      if (!f || f.series !== series) { reset(); series = f && f.series; }
      if (!f) { S.loopPending = true; return; }
      var prev = last;
      if (f.index === 0 && last === f.count - 1) best = -1;   // another pass started before the slot ended
      if (f.index === 0 || f.index === last + 1) last = f.index;
      else if (f.index !== last) last = -1;
      if (last > best) { best = last; S.loopProgress = Date.now(); }
      if (last === f.count-1 && prev !== last) completed++;
      // Keep the final scan on stage through a render opportunity too.
      S.loopPending = true;
      if (completed >= (passes || 1) && last === f.count - 1) {
        requestAnimationFrame(function () {
          if (my === S.seq && !document.hidden && series === f.series && last === f.count - 1)
            S.loopPending = false;
        });
      }
    }
    var observer = new MutationObserver(frame);
    observer.observe(target, {childList: true});
    document.addEventListener('visibilitychange', reset);
    S.loopWatch = { disconnect: function () {
      observer.disconnect(); document.removeEventListener('visibilitychange', reset);
      // go() may leave this picture on screen while the next segment prepares.
      stop();
    } };
    reset(); frame();
  }

  function startMapLoop(kind, card) {
    var s = HRMAP._state(kind), play = q('[data-play]', card);
    if (play && !s.timer && !s.loading && (kind !== 'radar' || (!s.stillFailed && !s.tvStillOnly)) && drawn(card)) play.click();
  }

  // HRMAP draws the newest still first. Play then loads a separate set of smaller
  // frames. Only runLoop installs the frame timer and advances the map timestamp.
  // The player remains the time source. Only the TV stage moves this
  // information off the map, and only after it has a frame to show.
  function tvMapReadout(kind, card, r, note, map) {
    var wide = map.base === 'radar', satellite = kind === 'satellite';
    var meta = document.createElement('div'); meta.className = 'tv-map-info';
    r.classList.add('tv-map-rail'); r.prepend(note); note.after(meta);
    meta.innerHTML = '<div class="tv-source"></div>' +
      (wide ? '<div class="tv-map-scale"><small>Reflectivity</small><i></i><span>Light</span><span>Intense</span></div>' : '') +
      '<div class="tv-lightning"></div>';
    var source = q('.tv-source',meta), bolt = q('.tv-lightning',meta);
    function sync() {
      var sub = q('.hr-sub',card), title = q('.hr-title',card), lightning = q('.hr-ltg-txt',card);
      if (!sub || !sub.textContent) return;
      source.textContent = wide ? 'NOAA MRMS mosaic' : satellite ? sub.textContent.split(' · ')[0] :
        sub.textContent.split(' · ')[0] + (title ? '  ·  ' + title.textContent.replace(/^Radar Pro: /,'') : '');
      bolt.textContent = !CFG.broadcast && lightning ? lightning.textContent : '';
      card.classList.add('tv-caption-moved');
    }
    sync();
    return sync;
  }

  function mapPlayback(kind, card, r) {
    var my = S.seq, map = HRMAP._state(kind), t = q('.hr-time', card);
    var note = document.createElement('p'); note.className = 'tv-stamp'; r.appendChild(note);
    stage().classList.remove('out'); r.classList.remove('out'); fitHead();
    startMapLoop(kind, card);
    return waitFor(function () {
      if (my !== S.seq || map.timer) return true;
      note.textContent = t.textContent + ' · ' + (map.prog || 'Loading loop…');
      return !map.loading;
    }, 30000).catch(function () { /* Keep the still if a download stalls. */ }).then(function () {
      if (my !== S.seq) return;
      // A failed GOES download leaves an empty frame in the player. Use the
      // newest still instead of counting the empty frame as a satellite image.
      if (kind === 'satellite' && map.timer && card.querySelectorAll('.hr-frame .hr-sat').length < map.frames.length) {
        var slider = q('.hr-slider', card);
        slider.value = slider.max; slider.dispatchEvent(new Event('input'));
      }
      if (!map.timer) {
        if (map.loading) HRMAP.leave(kind);
        q('#tvEl .tv-sub').textContent = kind === 'satellite' ? 'GOES-19 GeoColor · Latest image only'
          : (map.base === 'radar' ? 'NOAA mosaic' : map.base === 'vel' ? 'Velocity' : 'Reflectivity') + ' · Latest scan only';
        note.textContent = t.textContent;
        if (kind === 'satellite') return waitFor(function () {
          return my !== S.seq || (drawn(card, true) && q('.hr-layers .hr-sat', card));
        }, 10000).then(function () {}, function () { return false; });
        return;
      }
      if (kind === 'radar' && map.base !== 'vel') {
        q('#tvEl .tv-sub').textContent = radarCaption(map);
      }
      var previous, syncCaption = tvMapReadout(kind,card,r,note,map);
      watchLoop(t, function () {
        syncCaption();
        if (kind==='radar' && map.base!=='vel' && previous!==map.frames) {
          previous=map.frames; q('#tvEl .tv-sub').textContent=radarCaption(map); fitHead();
        }
        frameStamp(note, kind === 'satellite' ? 'Satellite image' : 'Observed radar', t.textContent, map.idx, map.frames.length);
        if (map.timer) return { series: map.frames, index: map.idx, count: map.frames.length };
      }, function () { HRMAP.leave(kind); }, kind === 'radar' ? 2 : 1);
    });
  }

  // Keep the borrowed player laid out while it loads. The inset is a separate
  // observed product, so identify its source, time and tighter framing explicitly.
  function radarStandby(st, title) {
    var my = S.seq, key = placeKey(), d, last, finished = false, mosaic = false;
    var panel = document.createElement('div'); panel.className = 'wx-reserve';
    st.appendChild(panel); st.classList.remove('out');
    function paint() {
      if (my !== S.seq || !panel.isConnected) return;
      if (watch && watch.key === key && watch.frame) d = watch.frame;
      if (key !== placeKey() || !d || !recentScan(d.at, Date.now())) d = null;
      var status = finished ? 'Latest image only' : mosaic ? 'Loading mosaic loop…' : 'Loading local radar…';
      var token = status + (d ? d.at : '');
      if (token === last) return;
      last = token;
      if (d) {
        panel.innerHTML = watchMap(d, false, radarNames(d, [[482,302,518,338]]));
        head(title, 'NOAA mosaic · ' + clock(d.at) + ' · ' + status);
      } else {
        head(title, finished ? 'Radar unavailable' : status);
        panel.innerHTML = '<div role="status"><b>' + esc(city()) + '</b>' +
          (finished ? 'No current radar image available' : 'Waiting for a radar image…') + '</div>';
      }
      fitHead();
    }
    paint();
    // In Storm the monitor is already fetching this image. Avoid another
    // request in Local and Pro when the station responds promptly.
    if (!inStorm() && !CFG.demo) setTimeout(function () {
      if (my !== S.seq || !panel.isConnected || key !== placeKey()) return;
      HRMAP.tvMosaic().then(function (frame) { d = frame; paint(); }).catch(function () {});
    }, 1200);
    S.radarStandby = paint;   // retire a stale picture even when TV is paused
    return {
      fallback: function () { mosaic = true; paint(); },
      finish: function () { finished = true; paint(); },
      remove: function () { S.radarStandby = null; panel.remove(); }
    };
  }


  function radarCaption(map) {
    return (map.base === 'radar' ? 'NOAA mosaic · ' : map.pro ? 'Radar Pro · ' : '') +
      (map.tvLoop && map.tvLoop.winter && map.pro && map.base==='site' ? 'Winter reflectivity · ' : 'Reflectivity · ') +
      map.frames.length + ' scans · ' + Math.round((map.frames[map.frames.length-1].at-map.frames[0].at)/MIN) + ' min';
  }
  function segRadar(st, r) {
    if (typeof HRMAP === 'undefined' || !$('hrMap-radar')) return false;
    var card = $('hrMap-radar'); st.appendChild(card);
    var id = S.cur.id, warning = S.cur === ALERT, my = S.seq;
    if (!warmed(id)) { HRMAP.pick('radar', radarWant(id)); HRMAP.show('radar'); }
    var wide = id === 'regional' || id === 'nationalRadar', title = wide ? S.cur.title : 'Radar';
    if (!warning) {
      railNotes(r, id === 'nationalRadar' && NAT.on() ? NAT.radarNotes() : [['Next 6 hours', next6()]]); lead(wide ? (id === 'nationalRadar' ? 'Contiguous United States' : 'Multi-radar mosaic around ' + city()) : radarWant(id).tvLoop.winter && !/rain|snow|drizzle|shower|storm|sleet|freezing|thunder|flurr/.test(skyNow()) ? 'Snow on radar is aloft: not all of it reaches the ground' : radarLine());   // v3.185.0: with snow at the station it says so ("Light snow at Oconomowoc now"); it had said "Radar echoes aloft" either way
      head(title, 'Loading the latest scan…'); r.classList.remove('out'); fitHead();
    }
    var map = HRMAP._state('radar'), local = !warning && !wide;
    function ready() { return !map.stillFailed && drawn(card, true); }
    var standby = local && !ready() ? radarStandby(st, title) : null;
    function attempt(fallback) {
      return waitFor(function () {
        return my !== S.seq || map.stillFailed || ready();
      }, fallback ? 12000 : 20000).catch(function () { /* deadline */ }).then(function () {
        if (my !== S.seq) return;
        // The latest mosaic must be current. Earlier frames are loop history.
        var newest = map.frames[map.frames.length - 1];
        if (ready() && (!fallback || (newest && recentScan(newest.at, Date.now())))) {
          if (warning) { startMapLoop('radar', card); return; }
          if (standby) standby.remove();
          head(title, radarCaption(map));
          return mapPlayback('radar', card, r);
        }
        if (standby && !fallback) {
          // show() invalidates late station responses. Keep the same local
          // extent and drop optional lightning for the recovery request.
          standby.fallback();
          HRMAP.pick('radar', {base:'radar', focus:radarWant(id).focus, tvLoop:radarWant(id).tvLoop, ltg:false, xs:false});
          HRMAP.show('radar');
          return attempt(true);
        }
        if (!warning) q('#tvEl .tv-park').appendChild(card);
        if (standby) { standby.finish(); return; }
        return false;
      });
    }
    return attempt(false);
  }

  /* ---- v3.152.0: Satellite: the app's own satellite card, GOES-19 GeoColor over the region, looping ----
     GeoColor is NOAA's (made by CIRA): true colour by day; at night, clouds from infrared over the lights of the towns. A frame
     about 600 miles across, centred on the place. A loop that has not drawn in 25 seconds is skipped, not put on air blank. */
  function satWant() { return { base: 'geo', focus: currentLat ? { la: +currentLat, lo: +currentLon, half: 300 } : null }; }
  function segSat(st, r) {
    if (typeof HRMAP === 'undefined' || !$('hrMap-satellite')) return false;
    var card = $('hrMap-satellite'); st.appendChild(card);
    if (!warmed('satellite', 'hrMap-satellite')) { HRMAP.pick('satellite', satWant()); HRMAP.show('satellite'); }
    railNotes(r, [['Next 6 hours', next6()]]);
    var night = skyFor().night, my = S.seq;
    head('Satellite', 'Loading the latest GOES-19 image…'); r.classList.remove('out'); fitHead();
    return waitFor(function () { return my !== S.seq || (drawn(card, true) && q('.hr-layers .hr-sat', card)); }, 25000).then(function () {
      if (my !== S.seq) return;
      head('Satellite', night ? 'GOES-19 GeoColor: clouds by infrared over the lights of the towns' : 'GOES-19 GeoColor: the clouds as they look from space'); lead(satLine());
      return mapPlayback('satellite', card, r);
    }, function () { return my === S.seq ? false : undefined; });
  }

  /* ---- the Weather maps: temperatures, surface map, future radar, snow, storms ---- */
  var REG_SUB = { swath:'Estimated by NOAA\u2019s radars', wssi:'WPC Winter Storm Severity Index · Days 1–3', rivers:'Latest river gauge reports', mrain:'Radar and gauge estimates · Past 24 hours', temp: 'Observed at stations near you', wind: 'Miles an hour, observed at stations near you; G is the gust', vis: 'Miles, observed at stations near you', sfcmap: 'Fronts, pressure and station plots', fradar: 'HRRR forecast radar, not observed',
                  fcsnow: 'National Weather Service snow forecast', tstm: 'Storm Prediction Center outlook' };
  /* v3.153.0: what a Weather map segment asks of the map before it is shown (and the warm-up asks the same, a segment ahead).
     Snow and rain cover the event's window. Future radar plays the event: of the HRRR every 15 minutes (only for a short
     event), the HRRR hourly and the RRFS hourly, the first whose freshest run reaches the event's end, else the one reaching
     furthest into it, from an hour before it starts (or now) to an hour after it ends, 24 frames at most (every second hour
     past that). With no event, the HRRR's next three hours, as before, but now playing. */
  function evWindowed(id, e) {   // v3.157.0: which snow and rain maps cover the storm's own window
    return !!(e && e.phase !== 'after' && (id === 'rain' || id === 'snowE' || (id === 'snow' && evWinter(e) && evTier(e) === 'lead')));
  }
  function regSetup(id) {
    var layer = REG_SEGS[id], e = event(); if (!layer || typeof REGMAP === 'undefined') return Promise.resolve(null);
    REGMAP.tvWin(null); REGMAP.tvFr(null);
    if (evWindowed(id, e)) REGMAP.tvWin({ a: e.W[0], b: e.W[1] });
    if (id==='impacts') { REGMAP._st.wc='all'; REGMAP._st.wd='13'; }
    if (id==='rainfall') REGMAP._st.mh='24';
    if (id==='swaths') REGMAP._st.tk=String(S.sw && S.sw.mins || 60);
    REGMAP.pick(layer);
    if (id !== 'future') { REGMAP.ensure(); return Promise.resolve(null); }
    var my = S.seq;
    var fp0 = S.fut && Date.now() - S.fut.at < 5 * MIN ? Promise.resolve(S.fut.pl) : futurePlan(e);   // v3.158.0: the plan made while the segment before was on air
    return fp0.then(function (pl) { if (my !== S.seq) return pl; if (pl) REGMAP.tvFr(pl); REGMAP.ensure(); return pl; });
  }
  /* v3.158.0: Future radar is a loop or it is not on: the plan is made and every frame fetched while the segment before is on air;
     with no plan (no GribStream, no run reaching ahead) or frames that did not come, the show goes on to the next segment. */
  /* ---- Rotation and hail (v3.165.0): where storms near the place have carried rotation or hail in the past hour, or the past six when the hour has none ----
     It goes on only when there is a track worth showing within 110 miles: rotation of 7 thousandths per second or more, or hail of ¾ inch. */
  function prepSwaths() {
    if (typeof MRTRK === 'undefined') return Promise.resolve(false);
    var la = +currentLat, lo = +currentLon, k = Math.cos(la * Math.PI / 180), box = [lo - 1.6 / k, la - 1.6, lo + 1.6 / k, la + 1.6];
    var look = function (mins) { return MRTRK.both(mins, box).then(function (T) {
      var pick = function (G, cut) { return ((G && G.tops) || []).filter(function (t) { t.mi = haversine(la, lo, t.lat, t.lon); return t.v >= cut && t.mi < 110; }).sort(function (a, b) { return b.v - a.v; })[0] || null; };
      var r = pick(T.rot, 7), h = pick(T.hail, 0.75); return r || h ? { mins: mins, r: r, h: h, at: (T.rot || T.hail).at, key: placeKey() } : null; }); };
    return look(60).then(function (x) { return x || look(360); }).then(function (x) { S.sw = x; return !!x; }, function () { S.sw = null; return false; });
  }
  function swathSpot(t) { return t.mi < 6 ? 'Over ' + city() : rnd(t.mi) + ' miles ' + compass(+currentLat, +currentLon, t.lat, t.lon) + ' of ' + city(); }
  function hailWord(v) { return [[2.7, 'baseball'], [2.4, 'tennis ball'], [1.95, 'hen egg'], [1.7, 'golf ball'], [1.45, 'ping pong ball'], [1.2, 'half dollar'], [0.95, 'quarter'], [0.85, 'nickel']].reduce(function (w, x) { return w || (v >= x[0] ? x[1] : ''); }, '').replace(/^$/, 'penny') + ' size'; }
  function swathLead() { var x = S.sw; if (!x || x.key !== placeKey()) return ''; var span = x.mins === 60 ? 'in the past hour' : 'in the past ' + x.mins / 60 + ' hours';
    return x.r ? (x.r.v >= 12 ? 'Strong rotation ' : 'Rotation ') + swathSpot(x.r).replace(/^Over/, 'over') + ' ' + span : 'Hail to ' + MRTRK.size(x.h.v) + ' ' + swathSpot(x.h).replace(/^Over/, 'over') + ' ' + span; }
  function swathNotes() { var x = S.sw && S.sw.key === placeKey() ? S.sw : {};
    return [x.r ? ['Strongest rotation', swathSpot(x.r)] : null, x.h ? ['Largest hail', MRTRK.size(x.h.v) + ', ' + hailWord(x.h.v) + '. ' + swathSpot(x.h)] : null,
      ['How to read it', 'A line of color is the path a storm took. These are radar estimates: warnings and reports say what happened on the ground.']].filter(Boolean); }
  function prepFuture() {
    if (typeof REGMAP === 'undefined' || !REGMAP.tvFrPlan) return Promise.resolve(false);
    return futurePlan(event()).then(function (pl) {
      if (!pl || pl.i1 - pl.i0 < 3) return false;
      S.fut = { pl: pl, at: Date.now() };
      if (!REGMAP.tvFrLoadAll) return true;
      return REGMAP.tvFrLoadAll(pl).then(function (r) { return r !== false; });   // Recheck after layout before starting playback.
    });
  }
  function futurePlan(e) {
    var now = Date.now(), wet = !!(e && /coming|imminent|ongoing/.test(e.phase));
    var A = wet ? Math.max(now, e.a - 36e5) : now, B = wet ? e.b + 36e5 : now + 3 * 36e5;
    var cands = wet ? (B - A <= 6 * 36e5 ? ['q', 'h', 'r'] : ['h', 'r']) : ['q'];
    return Promise.all(cands.map(function (c) { return REGMAP.tvFrPlan(c); })).then(function (ps) {
      var best = null;
      ps.forEach(function (p) { if (!p) return; var end = p.t0 + p.max * p.step; if (A > end - p.step) return; var full = end >= B - p.step, cov = Math.min(B, end) - A;
        if (!best || (full && !best.full) || (!full && !best.full && cov > best.cov)) best = { p: p, full: full, cov: cov }; });
      if (!best) return null;
      var p = best.p, i0 = Math.max(0, Math.round((A - p.t0) / p.step)), i1 = Math.min(p.max, wet ? Math.round((B - p.t0) / p.step) : i0 + 11);
      var capped = i1 > i0 + 23; i1 = Math.min(i1, i0 + 23);   // v3.158.0: a loop of at most 24 frames, every one of them shown (a long storm loops its next day)
      best.full = p.t0 + i1 * p.step >= B - p.step;
      return { src: p.src, i0: i0, i1: i1, stride: 1, full: best.full, capped: capped, wet: wet, short: p.short, label: p.label, a: p.t0 + i0 * p.step, b: p.t0 + i1 * p.step, evB: wet ? e.b : null };
    });
  }
  function forecastPlayback(pl, r) {
    var my = S.seq, target = $('regMapStage'), count = Math.floor((pl.i1 - pl.i0) / pl.stride) + 1;
    var note = document.createElement('p'); note.className = 'tv-stamp'; r.appendChild(note);
    var model = document.createElement('div'); model.className = 'tv-model-frame'; r.appendChild(model);
    note.textContent = 'Preparing ' + count + ' forecast frames…';
    stage().classList.remove('out'); r.classList.remove('out'); fitHead();
    // The early fetch can return 'nolayout' on the first visit. With a map now drawn,
    // fetch any outstanding blocks of twelve before starting either clock.
    var ready = REGMAP.tvFrLoadAll(pl);
    return Promise.race([ready, wait(30000).then(function () { return false; })]).then(function (ok) {
      if (my !== S.seq) return;
      if (ok !== true || !REGMAP._view() || !REGMAP._view().field) return false;
      watchLoop(target, function () {
        var st = REGMAP._st, view = REGMAP._view();
        if (st.layer !== 'fradar' || !view || !view.field || target.classList.contains('is-loading') || !q('svg.regmap-svg', target)) return;
        var index = (st.fb * 12 + st.ff - pl.i0) / pl.stride;
        var valid = pl.a + index * (pl.b - pl.a) / Math.max(1, count - 1);
        frameStamp(note, 'Model forecast', evWhen(valid) + '  ·  ' + (index + 1) + ' of ' + count, index, count);
        model.textContent = view.subText || pl.short + ' simulated radar';
        return { series: pl, index: index, count: count };
      }, function () { REGMAP.tvFrPlay(false); });
      REGMAP.tvFrPlay(true);
    }, function () { return false; });
  }
  function segReg(layer, id) {
    if (typeof REGMAP === 'undefined' || !$('regMapCard')) return false;
    var st = stage(), r = rail(), card = $('regMapCard'); st.appendChild(card);
    var setup = id ? regSetup(id) : (REGMAP.pick(layer), REGMAP.ensure(), Promise.resolve(null)), e = event();
    head(q('#tvEl .tv-h').textContent, REG_SUB[layer] || '');
    if (evWindowed(id, e)) { head(q('#tvEl .tv-h').textContent, 'National Weather Service forecast for the whole ' + (evWinter(e) ? 'storm' : 'event') + ', ' + evSpan(e.a, e.b)); lead(leadUnder(evWord(e), evLine(e))); }
    var notes = [];
    if (/^(temp|sfcmap|wind|vis)$/.test(layer)) notes = regionNotes(layer);
    else notes = [['Next 6 hours', next6()]];
    if (layer === 'temp') notes.push(['Next 6 hours', next6()]);
    else if (layer === 'fradar') notes = [];
    else if (layer==='wssi') {
      notes=[['At '+city(),!EX.wssi || !EX.wssi.d13 ? '' : EX.wssi.d13==='none' ? 'No winter impacts expected through day 3.' : EX.wssi.d13],
        ['What it shows','Combined effects of snow, ice, wind and other winter hazards.']];
    } else if (layer==='swath') { notes=swathNotes(); lead(swathLead()); }
    else if (layer==='rivers') notes=[['River gauges','Each marker shows conditions at one gauge. Flood stages vary by site.'],['Next 6 hours',next6()]];
    else if (layer==='mrain') notes=[['Past 24 hours','Estimated precipitation from radar and rain gauges.'],['Next 6 hours',next6()]];
    else if ((layer === 'fradar' || layer === 'fcsnow' || layer === 'fcrain') && !evWindowed(id, e) && !(id === 'future' && e && e.phase !== 'after')) lead(nextPrecip());
    railNotes(r, notes);
    var my = S.seq, plan = null;
    setup.then(function (pl) {
      plan = pl; if (my !== S.seq || id !== 'future') return;
      if (!pl) return;
      head('Future radar', pl.short + ' forecast radar, not observed: ' + pl.label.replace(/^HRRR |^RRFS /, '').toLowerCase() + ' frames, ' + evSpan(pl.a, pl.b));
      if (pl.wet) lead(pl.full ? 'The whole ' + (evWinter(e) ? 'storm' : 'event') + ' as the ' + pl.short + ' sees it, ' + evSpan(e.a, e.b)
                               : pl.capped ? 'The first ' + Math.round((pl.b - pl.a) / 36e5) + ' hours as the ' + pl.short + ' sees them; the ' + (evWinter(e) ? 'snow' : 'rain') + ' goes on to about ' + evWhen(e.b)   // v3.205.0: the loop stops at 24 frames, not the run
                               : 'The ' + pl.short + '\u2019s newest run reaches ' + evWhen(pl.b) + '; the ' + (evWinter(e) ? 'snow' : 'rain') + ' goes on to about ' + evWhen(e.b));
    });
    /* v3.151.0: a map that fails (a source down, a key missing) or has not drawn in 15 seconds (25 to v3.163.2) is skipped, not left on air blank
       or showing its error; and an answer that arrives after its segment has gone writes nothing into the next one */
    return setup.then(function (pl) { if (my !== S.seq) return; if (id === 'future' && !pl) return false; return waitFor(function () {
      var s = $('regMapStage'); if (!s || s.classList.contains('is-loading')) return false;
      if (q('svg.regmap-svg', s)) return 'ok';
      var m = q('.state-load', s); return m && !/^Loading/.test(m.textContent.trim()) ? 'fail' : false;
    }, layer === 'fradar' ? 25000 : 15000).then(function (res) {
      if (my !== S.seq) return;
      if (res === 'fail') { console.warn('[TV] ' + layer + ' map: ' + q('#regMapStage .state-load').textContent.trim()); return false; }
      if (layer === 'fradar') return forecastPlayback(pl, r);
      var sv = q('#regMapStage svg.regmap-svg'), lab = sv && sv.getAttribute('aria-label');
      var sub = q('#regMapStage .regmap-title-sub') || null;
      // The gridded amounts reach only about three days. Early in a watch the map can hold just the first hours of a long event.
      var part = evWindowed(id, e) && REGMAP.tvShown && REGMAP.tvShown(layer === 'fcrain' ? 'q' : 'sn');
      if (evWindowed(id, e) && REGMAP.tvShown && !part) return false;   // the event starts past the last of them: an empty map under its total helps no one
      if (layer === 'fcsnow' || layer === 'fcrain') {   // v3.177.0
        var pc = REGMAP.tvPcp ? REGMAP.tvPcp() : null, snow = layer === 'fcsnow', g = EX.grid;
        if (pc && pc.own != null && pc.key === (snow ? 'sn' : 'q')) {
          var amt = snow ? (pc.own < 0.05 ? 'No snow' : pc.own < 0.1 ? 'A trace of snow' : 'About ' + (Math.round(pc.own * 10) / 10) + ' in of snow') : (pc.own < 0.005 ? 'No rain' : pc.own.toFixed(2) + ' in of rain');
          var gapv = pc.ndfd == null ? 0 : Math.abs(pc.ndfd - pc.own), off = gapv >= (snow ? 0.2 : 0.1) && gapv >= 0.25 * Math.max(pc.ndfd, pc.own);
          var their = pc.ndfd == null ? '' : snow ? (pc.ndfd < 0.05 ? 'no snow' : pc.ndfd.toFixed(1) + ' in') : pc.ndfd.toFixed(2) + ' in';
          if (!evWindowed(id, e)) lead(amt + ' at ' + city() + ', ' + clockSpan(pc.a, pc.b));
          railNotes(r, [['At ' + city(), amt + ', by the forecast office' + (g && g.upd ? ', updated ' + clock(g.upd) : '') + '.' +
            (off ? ' The shading is the national grid, which has ' + their + ' here' + (g && g.upd && Date.now() - g.upd < 2 * HOUR ? ' and has not yet taken in that update.' : '.') : '')], ['Next 6 hours', next6()]]);
          fitHead();
        }
      }
      if (part && part.short) {
        head(q('#tvEl .tv-h').textContent, 'National Weather Service amounts, ' + clockSpan(part.a, part.b));
        lead('First part of the ' + (evWinter(e) ? 'storm' : 'event') + ' only. ' + (evAmount(e) ? cap(evAmount(e)) + ' at ' + city() + ' by the end' : 'It goes on until ' + evWhen(e.b))); fitHead();
      }
      var stamps = sv ? Array.prototype.map.call(sv.querySelectorAll('text'), function (t) { return t.textContent; }).filter(function (t) { return /^(Observed|Valid|Issued|Forecast|From|Stations)\s.*\d/.test(t); }) : [];
      if (layer === 'temp' && sv) {
        var visible = Array.from(sv.querySelectorAll('.regmap-stn[data-tv-temp]')).map(function (el) {
          return { name: el.dataset.tvTown, f: +el.dataset.tvTemp };
        }).sort(function (a,b) { return b.f - a.f; });
        var warm = visible[0], cold = visible[visible.length - 1], title = (REGMAP._view() || {}).title || '';
        if (visible.length > 1 && warm.f !== cold.f)
          lead('On this map  ·  ' + warm.name + ' ' + warm.f + '°  to  ' + cold.name + ' ' + cold.f + '°');
        if (/wind chill|heat index/i.test(title)) head('Temperatures across the region', 'Smaller numbers show ' + (/wind chill/i.test(title) ? 'wind chill' : 'heat index'));
        fitHead();
      }
      if ((layer === 'wind' || layer === 'vis') && sv) {   // v3.233.0: the map's own extremes, in words
        var V2 = Array.from(sv.querySelectorAll('.regmap-stn[data-tv-v]')).map(function (el) { return { n: el.dataset.tvTown, v: +el.dataset.tvV, g: +el.dataset.tvG || 0 }; });
        if (layer === 'wind') { var top2 = V2.slice().sort(function (a, b) { return Math.max(b.v, b.g) - Math.max(a.v, a.g); })[0]; if (top2) lead(Math.max(top2.v, top2.g) < 8 ? 'Light winds everywhere on this map' : 'Strongest on this map: ' + top2.n + ', ' + Math.round(top2.v) + ' mph' + (top2.g > top2.v ? ', gusts to ' + top2.g : '')); }
        else { V2.sort(function (a, b) { return a.v - b.v; }); var low = V2.filter(function (a) { return a.v < 3; }); if (V2.length) lead(V2[0].v >= 9.5 ? 'Clear air: 10 miles everywhere on this map' : (low.length > 2 ? low.length + ' of ' + V2.length + ' stations are under 3 miles. ' : '') + 'Lowest: ' + V2[0].n + ', ' + milesOf(V2[0].v).toLowerCase()); }
        fitHead();
      }
      if (stamps[0]) r.insertAdjacentHTML('beforeend', stamp(stamps[0]));
    }, function () { if (my === S.seq) return false; }); });
  }
  function regionNotes(layer) {
    var o = typeof _nowObs !== 'undefined' ? _nowObs : null, x = (o && o.x) || {}, out = [];
    if (o && o.tempF != null && !(x.obsT && Date.now() - x.obsT > 90 * MIN)) out.push([city() + ' now', o.tempF + '°' + (o.desc ? ', ' + o.desc.toLowerCase() : '')]);   // v3.151.0: not a stale report
    if (layer === 'wind') { out = []; if (o && o.wind && !(x.obsT && Date.now() - x.obsT > 90 * MIN)) out.push([city() + ' now', o.wind]);
      var hw = hours(24).map(sample).filter(function (h) { return h.mph != null && h.at + HOUR > Date.now(); }), pk = hw.reduce(function (a, b) { return !a || b.mph > a.mph ? b : a; }, null); if (pk) out.push(['Windiest in the next 24 hours', (pk.dir ? pk.dir + ' ' : '') + pk.mph + ' mph, ' + evWhen(pk.at)]); }
    if (layer === 'vis') { out = []; if (x.vis != null && !(x.obsT && Date.now() - x.obsT > 90 * MIN)) out.push([city() + ' now', (+x.vis >= 10 ? '10 miles or more' : milesOf(+x.vis)) + (o && /fog|mist|haze|snow|smoke/i.test(o.desc || '') ? ', ' + o.desc.toLowerCase() : '')]);
      var fa = fogAhead(18), ad = S.alerts.filter(function (a) { return /Fog|Smoke|Dust|Ashfall/.test(a.event || ''); })[0]; if (ad) out.push(['In force', ad.event + (alertEnd(ad) ? ' until ' + evWhen(alertEnd(ad)) : '')]); else if (fa) out.push(['Fog', cap(fogStory(fa).h)]); }
    if (layer === 'sfcmap') { if (x.pressure) out.push(['Pressure here', x.pressure + ' in']); if (o && o.wind) out.push(['Wind here', o.wind]); out.push(['Next 6 hours', next6()]); }
    return out;
  }
  function milesOf(v) { var q4 = Math.round(v * 4) / 4, f = ['', '\u00BC', '\u00BD', '\u00BE'][Math.round((q4 % 1) * 4)], w = Math.floor(q4); return q4 < 0.25 ? 'Under \u00BC mile' : v >= 3 ? Math.round(v) + ' miles' : (w || '') + f + (q4 > 1 ? ' miles' : ' mile'); }
  function alertEnd(a) { return !a.open && Number.isFinite(a.ends) ? a.ends : 0; }
  function railNotes(r, rows) { r.innerHTML = rows.filter(function (x) { return x[1]; }).map(function (x) { x = [x[0], DESK.air(x[1], 'a note beside the map')]; var f = fact(x[0], esc(x[1])); return String(x[1]).length > 26 ? f.replace('class="tv-v"', 'class="tv-v tv-p"') : f; }).join(''); }

  /* ---- The week ahead ---- */
  function segWeek(st) {
    var fp = periods(); if (!fp.length) return false;
    layout('full');
    var days = weekDays(fp);
    var first = fp[0], hiDays = days.filter(function (x) { return x.d; });
    if (hiDays.length >= 3) {
      var nm = function (x) { return days.indexOf(x) === 0 ? 'today' : locDTF({ weekday: 'long' }).format(new Date(x.d.startTime)); };
      var cold = hiDays.reduce(function (a, b) { return b.d.temperature < a.d.temperature ? b : a; }), warm = hiDays.reduce(function (a, b) { return b.d.temperature > a.d.temperature ? b : a; });
      var wetD = days.map(function (x) { return { x: x, pp: Math.max(pop(x.d), pop(x.n)) }; }).reduce(function (a, b) { return b.pp > a.pp ? b : a; });
      var ln = 'Coldest ' + nm(cold) + ' (' + cold.d.temperature + '\u00B0), warmest ' + nm(warm) + ' (' + warm.d.temperature + '\u00B0)';
      if (wetD.pp >= 40) ln += ', wettest ' + (days.indexOf(wetD.x) === 0 ? (wetD.x.d ? 'today' : 'tonight') : locDTF({ weekday: 'long' }).format(new Date((wetD.x.d || wetD.x.n).startTime))) + ' (' + wetD.pp + '%)';
      lead(weekLine(periods()) || (cold === warm ? '' : ln.charAt(0).toUpperCase() + ln.slice(1)));   // v3.158.0: the week as a story, not a list of extremes
    }
    st.innerHTML = '<div class="tv-week">' + days.map(function (x, k) {
      var m = x.d || x.n, when = new Date(m.startTime), day = pop(x.d), night = pop(x.n), pp = Math.max(day, night);
      // The number is the wetter period. The icon belongs to the period described below it.
      var chance = x.d && x.n && day !== night ? (night > day ? 'Night ' : 'Day ') + pp + '%' : pp + '% chance';
      var name = k === 0 ? (x.d ? 'Today' : 'Tonight') : locDTF({ weekday: 'long' }).format(when);
      var hi = x.d ? x.d.temperature : null, lo = x.n ? x.n.temperature : null;
      return '<div class="tv-day' + (k === 0 ? ' first' : '') + '"><span class="tv-day-n">' + esc(name) + '</span><span class="tv-day-dt">' + esc(locDTF({ month: 'short', day: 'numeric' }).format(when)) + '</span>' +
        '<span class="tv-day-ic" aria-hidden="true">' + (typeof wxColor === 'function' ? wxColor(m.shortForecast, !x.d, pop(m)) : '') + '</span>' +
        '<span class="tv-day-hi" style="color:' + (hi != null ? tcol(hi) : 'inherit') + '">' + (hi != null ? hi + '°' : '') + '</span>' +
        '<span class="tv-day-lo">' + (lo != null ? 'Low ' + lo + '°' : '') + '</span>' +
        '<span class="tv-day-p' + (pp >= 15 ? '' : ' dry') + '">' + (pp >= 15 ? chance : 'Dry') + '</span>' +
        '<span class="tv-day-c">' + esc(DESK.wx(m.shortForecast)) + '</span></div>';
    }).join('') + '</div>' +
      (first && first.detailedForecast ? '<p class="tv-week-lead"><b>' + esc(first.name) + '</b>' + esc(DESK.air(clip(first.detailedForecast, 230), 'the first period')) + '</p>' : '') +
      (typeof _secStamp !== 'undefined' && _secStamp.hourly ? stamp('National Weather Service forecast, issued ' + clock(_secStamp.hourly.ts)) : stamp('National Weather Service forecast'));
  }
  /* v3.204.0: as many whole sentences from the start as fit in n characters, or '' when the first one does not. A point after "St" or "Mt" ends
     nothing. (No look-behind in the pattern: an iPad older than 16.4 would refuse this whole file.) */
  function whole(t, n) {
    var L = String(t || '').replace(/\s+/g, ' ').trim().match(/\S.*?[a-z0-9%)][.!?](?=\s+[A-Z0-9]|\s*$)/g) || [], out = '', cur = '';
    for (var i = 0; i < L.length; i++) { cur += (cur ? ' ' : '') + L[i]; if (/\b(St|Mt|Ft|Dr|Jr|No|vs|approx)\.$/.test(cur)) continue; if ((out + ' ' + cur).trim().length > n) break; out += (out ? ' ' : '') + cur; cur = ''; }
    return out;
  }
  function clip(t, n) { t = String(t || ''); if (t.length <= n) return t; var c = t.lastIndexOf('. ', n); return c > n * 0.5 ? t.slice(0, c + 1) : t.slice(0, n).replace(/\s+\S*$/, '') + '…'; }

  /* ---- From the forecaster: the discussion's key messages, as the Now page shows them ---- */
  function afdItems() {
    var b = $('nwAfdBody'); if (!b) return { items: [], meta: '' };
    var items = Array.prototype.map.call(b.querySelectorAll('.nw-km li'), function (li) { return li.textContent.trim(); }).filter(Boolean);
    var upd = q('.nw-upd', b), ut = upd ? upd.textContent.replace(/^Update:\s*/, '').trim() : '';
    if (!items.length && ut) { items = [ut]; ut = ''; }
    var tidy = function (t) { return t.replace(/\b(the|a|an|of|to|in|and|by|at|on|for|is|are|with|will|be|that|this|from)\s+\1\b/gi, '$1'); }; items = items.map(tidy); ut = tidy(ut);   // v3.235.0: "by the the afternoon" went out as typed
    var meta = q('.nw-meta', b); return { items: items, upd: ut, meta: meta ? meta.textContent.replace(/Read the full discussion\.?/, '').trim().replace(/[.,]\s*$/, '') : '' };
  }
  function segAfd(st) {
    var a = afdItems(); if (!a.items.length) return false;
    layout('full');
    var list = a.items.slice(0, 3), long = list.join(' ').length > 520;
    head('From the forecaster', a.meta);
    st.innerHTML = '<div class="tv-afd' + (long ? ' long' : '') + '">' + list.map(function (t) { return '<p>' + esc(clip(t, 300)) + '</p>'; }).join('') +
      (a.upd && list.join(' ').length < 420 ? '<p class="tv-afd-u"><b>Latest update</b>' + esc(clip(a.upd, 300)) + '</p>' : '') + '</div>';
    fillType(q('.tv-afd', st), st, 66, long ? 36 : 40);
  }
  /* v3.224.0: words set as large as the room allows, for a screen that is only words. */
  function fillType(el, box, most, least) {
    if (!el || !box || !box.clientHeight || $('tvEl').classList.contains('upright')) return;
    for (var f = most; f >= least; f -= 2) { el.style.setProperty('--f', f + 'px'); if (el.scrollHeight <= box.clientHeight + 1) return; }
    el.style.removeProperty('--f');
  }

  /* ---- Cameras near you: still cameras only (road, airport and rooftop), four at a time ---- */
  /* ════ v3.203.0: cameras, one at a time over the whole screen ════
     Two cameras used to sit side by side in the middle of the stage. Now one fills the screen, edge to edge above the ticker, with its name in
     the lower third and the station's mark, clock and temperature over its top corners; the next one starts under it a few seconds early and is
     cut to when its picture is moving. A tap brings the header and the controls back over it.
     CAMTV.show(stage, list, o): list = [{ c: the camera, at: where it is, now: what the nearest report says }], the ones wanted first and
     spares after them; o.want = how many to air, o.each = seconds each, o.air and o.lost are told of each camera that comes on and each that would not play. A YouTube player says when it plays and when it cannot (an ended stream, a video that
     may not be embedded): one that cannot is never shown, a spare takes its place, and with no camera left the show moves on. Weather Vision's
     frame says nothing, so it is given four seconds. The controls' Pause holds the camera on air. */
  var CAMTV = (function () {
    var EACH = 15, LEAD = 10, C = null, YT = 'https://www.youtube-nocookie.com';
    function src(c) {
      return c.src === 'yt' ? YT + '/embed/' + encodeURIComponent(c.vid) + '?autoplay=1&mute=1&playsinline=1&rel=0&controls=0&iv_load_policy=3&disablekb=1&fs=0&enablejsapi=1&origin=' + encodeURIComponent(location.origin)
        : c.src === 'ipc' ? 'https://g1.ipcamlive.com/player/player.php?alias=' + encodeURIComponent(c.alias) + '&autoplay=1&mute=1'   // v3.213.0
        : 'https://api.wetmet.net/widgets/stream/frame.php?uid=' + encodeURIComponent(c.uid);
    }
    function credit(c) { return c.src === 'yt' ? (c.channel || 'YouTube') + ' on YouTube' : (c.owner || 'Live camera'); }
    function secs() { return C ? C.want * C.each / 1000 : EACH * 2; }
    function mount(k) {   // a camera's player, under the one on air until its turn
      var x = C.list[k], d = document.createElement('div'); if (!x) return null;
      d.className = 'cam-f'; d.innerHTML = '<iframe title="' + esc('Live camera: ' + (x.c.title || '')) + '" src="' + esc(src(x.c)) + '" allow="autoplay; encrypted-media" referrerpolicy="strict-origin-when-cross-origin"' + (x.c.src !== 'yt' ? ' sandbox="allow-scripts allow-same-origin"' : '') + ' tabindex="-1"></iframe>';
      C.box.insertBefore(d, C.box.firstChild); return { k: k, x: x, d: d, f: d.firstChild, at: Date.now(), play: 0, dead: false, said: false };
    }
    function tell(p, o) { try { p.f.contentWindow.postMessage(JSON.stringify(o), YT); } catch (e) { /* not ready */ } }
    function hear(e) {   // what a YouTube player says: state 1 is playing, and any error means there is nothing to show
      if (!C || e.origin !== YT) return; var p = [C.on, C.next].filter(function (x) { return x && x.f.contentWindow === e.source; })[0], m = null; if (!p) return;
      try { m = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch (x) { return; } if (!m || !m.event) return;
      if (!p.said) { p.said = true; ['onStateChange', 'onError'].forEach(function (n) { tell(p, { event: 'command', func: 'addEventListener', args: [n], id: 1, channel: 'widget' }); }); }
      var st = m.event === 'onStateChange' ? m.info : m.info && typeof m.info === 'object' ? m.info.playerState : null;
      if (st === 1 && !p.play) p.play = Date.now();
      if (m.event === 'onError' || st === 0) p.dead = true;   // 0: the stream has ended
    }
    function ready(p) { return !p.dead && (p.play ? Date.now() - p.play > (C.on ? 3500 : 2500) : p.x.c.src !== 'yt' ? Date.now() - p.at > 4000 : !p.said && Date.now() - p.at > 9000); }   // YouTube lays the video's name over the first three seconds or so; a player that says nothing at all is taken at its word after nine
    function caption(p) {
      var x = p.x, c = x.c, el = C.box.querySelector('.cam-cap'), t = c.title || 'Camera', tn = c.town || '';
      var lk = CAMS.look ? CAMS.look(c) : null; if (lk && lk.turns) lk = null;   // v3.211.0: which way it looks
      el.innerHTML = '<p class="cam-t"><em class="tv-live">Live</em><b>' + esc(t) + '</b></p><p class="cam-w">' + (lk ? '<strong class="cam-lk">' + CAMS.dial(lk) + esc(lk.text) + '</strong>' : '') + (x.no ? '<i class="cam-no">Storm ' + x.no + '</i>' : '') + (x.at || tn ? '<span>' + esc(x.at || tn) + '</span>' : '') + (x.now ? '<b>' + esc(x.now) + '</b>' : '') + '</p>'; C.box.querySelector('.cam-by').textContent = credit(c);
      el.classList.remove('in'); void el.offsetWidth; el.classList.add('in');
    }
    function air(p) {
      var was = C.on; C.on = p; C.next = null; C.left = C.each; C.aired++; if (p.x.c.src === 'yt') C.bad = 0; p.d.classList.add('on'); C.box.classList.add('live'); caption(p); C.box.setAttribute('data-cam', p.x.c.id || p.x.c.vid || p.x.c.uid || ''); if (C.o.away) setWhere(p.x.c.town || C.o.away);   // v3.219.0
      if (was) { was.d.classList.remove('on'); was.d.classList.add('off'); setTimeout(function () { was.d.remove(); }, 900); }   // the new one stands whole under the old, which fades off it
      clock(); if (C.o.air) C.o.air(p.x);
    }
    function clock() {   // the screen's length follows the cameras left to air
      if (C.my !== S.seq || !S.dur) return; S.dur = Date.now() - S.at + C.left + Math.max(0, C.want - C.aired) * C.each; clearTimeout(S.timer); if (!S.paused) { scheduleAdvance(); upNext(rundown(), S.cur); }
    }
    /* v3.207.0: nine YouTube cameras in a row that will not play is YouTube itself refusing this browser, and the rest of a long list would keep the
       slate up for half a minute: only the others are tried after that. Nine was the whole list until then. */
    function spare() { while (C.bad >= 9 && C.used < C.list.length && C.list[C.used].c.src === 'yt') C.used++; return C.used < C.list.length ? mount(C.used++) : null; }
    function drop(p) { p.d.remove(); C.lost++; if (p.x.c.src === 'yt' && !p.play) C.bad++; if (C.o.lost) C.o.lost(p.x); }
    function tick() {
      if (!C || C.my !== S.seq || !C.box.isConnected) { stop(); return; }
      var dt = Math.min(1000, Date.now() - C.t); C.t = Date.now();
      [C.on, C.next].forEach(function (p) { if (p && p.x.c.src === 'yt' && !p.said) tell(p, { event: 'listening', id: 1, channel: 'widget' }); });
      if (C.next && document.hidden) C.next.at = Date.now();   // v3.207.0: a browser starts no video on a page out of sight, which is not the camera's fault: its time to start begins when the page is back
      if (C.next && (C.next.dead || (Date.now() - C.next.at > 14000 && !ready(C.next)))) { drop(C.next); C.next = spare(); }
      if (C.on && C.on.dead) C.left = 0;   // the one on air has gone off: the next as soon as it plays
      if (!C.on) {   // the first: its slate stays up until its picture moves
        if (!C.next) C.next = spare(); if (C.next && ready(C.next)) air(C.next); else if (!C.next) fail(); return;
      }
      if (!S.paused) C.left -= dt;
      if (C.aired < C.want && !C.next && C.left < LEAD * 1000) { C.next = spare(); if (!C.next) { C.want = C.aired; clock(); } }
      if (C.next && C.left <= 0 && !S.paused && ready(C.next)) air(C.next);
      else if (C.next && C.left <= 0 && !S.paused) { C.want = Math.max(C.want, C.aired + 1); S.dur = Math.max(S.dur, Date.now() - S.at + 2000); clearTimeout(S.timer); scheduleAdvance(); }   // hold on the last one until the next has a picture
      else if (C.on.dead && !C.next) fail();
    }
    function fail() { var my = C.my, aired = C.aired; stop(); if (my !== S.seq || S.paused) return; clearTimeout(S.timer); if (aired || rundown().length > 1) go(1, true); }
    function stop() { if (C) { clearInterval(C.iv); C = null; } window.removeEventListener('message', hear); }
    function show(st, list, o) {
      stop(); o = o || {}; layout('full'); q('#tvEl').classList.add('camfull');
      st.innerHTML = '<div class="tv-cam1"><div class="cam-slate"><em class="tv-live">Live</em><b>' + esc(o.slate || 'Going to the camera') + '</b><span>' + esc(list[0] ? (list[0].c.title || '') : '') + '</span></div><div class="cam-cap"></div><p class="cam-by"></p></div>';
      C = { my: S.seq, box: st.firstChild, list: list, o: o, want: Math.min(o.want || 2, list.length), each: dur(o.each || EACH), used: 0, aired: 0, lost: 0, bad: 0, on: null, next: null, left: 0, t: Date.now(), iv: 0 };
      setWhere(o.away); window.addEventListener('message', hear); C.next = spare(); C.iv = setInterval(tick, 250);
    }
    function play() { if (!C || C.my !== S.seq || !C.on) return false; clock(); return true; }   // v3.207.0: Play after Pause gives a camera the time it had left, not the whole screen's
    return { show: show, stop: stop, play: play, secs: function () { return secs() + 6; }, _C: function () { return C; } };   // six seconds for the first to start; the screen's length is set again when each comes on
  })();
  function camNow(o) {   // "Snow, 30°, gusts 51 mph" from an airport's report
    if (!o) return ''; return [cap(NAT._wx(o)), o.tf != null ? o.tf + '\u00B0' : '', o.gust ? 'gusts ' + o.gust + ' mph' : o.mph >= 15 ? 'wind ' + o.mph + ' mph' : ''].filter(Boolean).join(', ');
  }
  /* v3.207.0: how many cameras one visit airs goes by how many there are around the place. It was three on the Cameras channel and two elsewhere, for New York
     (16 within 15 miles, and only the nearest nine ever took a turn, so Times Square was never on) as for a town with three.
       camArea   the place's own area: 15 miles, or as much wider (25, 40, then all of them) as it takes to have three
       camCount  the Cameras channel: all of up to four, then half of the rest, ten at most (5: 5, 7: 6, 11: 8, 16: 10). The other channels, where the
                 cameras are one stop in a round: two, and one more for every four (6: 3, 9: 4), five at most
       camPick   which ones, and in what order: those that have been on the least, nearest first, two at one spot kept apart; so every camera of a big
                 city has its turn before one comes round again. A town's only camera of its own always leads
     Past four, each is on for 12 seconds in place of 15. */
  var CAMSEEN = {};
  function camKey(c) { return c.id || c.vid || c.uid || c.title; }
  function camSeen(x) { var k = camKey(x.c); CAMSEEN[k] = (CAMSEEN[k] || 0) + 1; }
  function camArea(live) { var R = [15, 25, 40]; for (var i = 0; i < R.length; i++) { var L = live.filter(function (x) { return x.d <= R[i]; }); if (L.length >= 3) return L; } return live; }
  function camCount(a) { return CFG.mode === 'cams' ? (a <= 4 ? a : Math.min(10, 4 + Math.ceil((a - 4) / 2))) : a <= 2 ? a : Math.min(5, 2 + Math.floor((a - 1) / 4)); }
  /* v3.217.0: a storm's cameras. Until then only the first story had any on National, three at most, whatever its size.
       camCountStorm  how many: a = its cameras with its weather in front of them, k = its place among the stories (0 first), of = how many stories.
                      National: the first story all of up to three, then one more for every four, six at most, or eight when it is the only story;
                      the second up to three; the third and fourth up to two. The Cameras channel: the first as many as a place gets (camCount, ten
                      at most), the others up to six
       camPickStorm   which: the strongest first (STORMZ.tv.cams says how strong), then each next one weighed down by how near it is to those already
                      chosen and by how often it has been on, so a round goes across the storm and the next round shows other places. The rest stand by */
  function camCountStorm(a, k, of) {
    if (CFG.mode === 'cams') return a <= 3 ? a : k ? Math.min(6, 3 + Math.ceil((a - 3) / 2)) : camCount(a);
    return k ? Math.min(k === 1 ? 3 : 2, a) : a <= 3 ? a : Math.min(of === 1 ? 8 : 6, 3 + Math.ceil((a - 3) / 4));
  }
  function camPickStorm(L, n) {
    var out = [], left = L.slice(), worth = function (x) {
      var v = x.s - 6 * (CAMSEEN[camKey(x.c)] || 0);
      out.forEach(function (y) { var d = haversine(x.c.lat, x.c.lon, y.c.lat, y.c.lon); v -= (d < 5 ? 8 : d < 40 ? 5 : d < 100 ? 2 : 0) + (x.c.town && x.c.town === y.c.town ? 4 : 0); }); return v; };
    while (out.length < n && left.length) { var b = 0, bv = -1e9; left.forEach(function (x, i) { var v = worth(x); if (v > bv) { bv = v; b = i; } }); out.push(left.splice(b, 1)[0]); }
    var w = left.map(function (x) { return [worth(x), x]; }).sort(function (p, q) { return q[0] - p[0]; }); return out.concat(w.map(function (p) { return p[1]; }));
  }
  function camEach(n) { return n > 4 ? 12 : 15; }
  function camAt(x) {   // "In New York, 2.6 mi away", "Weehawken, 3.3 mi from New York"; until v3.207.0 the first was "New York, 2.6 mi from New York"
    var town = String(x.c.town || '').replace(/,\s*[A-Z]{2}$/, ''), mi = (x.d < 10 ? x.d.toFixed(1) : Math.round(x.d)) + ' mi ';
    if (town ? town === city() : x.d < 1) return 'In ' + city() + (x.d < 1 ? '' : ', ' + mi + 'away');
    return (town ? town + ', ' : '') + mi + 'from ' + city();
  }
  function camPick(area, live, n) {
    var times = function (x) { return CAMSEEN[camKey(x.c)] || 0; }, out = [], has = function (x) { return out.indexOf(x) >= 0; }, beside = function (x) { return out.some(function (y) { return haversine(x.c.lat, x.c.lon, y.c.lat, y.c.lon) < 0.2; }); };
    var pool = area.slice().sort(function (a, b) { return times(a) - times(b) || a.d - b.d; });
    if (area[0] && area[0].d <= 3 && area.filter(function (x) { return x.d <= 5; }).length <= 2) out.push(area[0]);
    while (out.length < n) { var free = pool.filter(function (x) { return !has(x); }); if (!free.length) break; out.push(free.filter(function (x) { return !beside(x); })[0] || free[0]); }
    return out.concat(pool.filter(function (x) { return !has(x); }), live.filter(function (x) { return area.indexOf(x) < 0; }));   // the rest stand by, for one that will not play
  }
  function segCams(st) {
    /* v3.150.0: live cameras first: the nearest live camera always (a local one, whenever there is one), then others that take turns,
       all muted (which and how many: camPick, v3.207.0). Road cameras never: they are traffic stills. With no live camera within 60 miles, the stills
       of rooftop, airport and Windy cameras stand in. v3.203.0: one at a time (CAMTV). */
    if (typeof CAMS === 'undefined' || !CAMS.tvLive || !currentLat) return false;
    var my = S.seq, la = +currentLat, lo = +currentLon;
    return CAMS.tvLive(la, lo, 100).then(function (live) {
      if (my !== S.seq) return false;
      if (live.length) {
        var area = camArea(live), n = camCount(area.length), order = camPick(area, live, n), wide = area[area.length - 1].d;
        head('Live cameras', live.length === 1 ? 'The nearest live camera to ' + city() : area.length > n ? n + ' of the ' + area.length + ' live cameras ' + (wide <= 15 ? 'in and around ' : 'within ' + Math.ceil(wide / 5) * 5 + ' miles of ') + city() : 'The nearest live cameras to ' + city());
        var o = typeof _nowObs !== 'undefined' ? _nowObs : null, near = o && o.tempF != null ? [o.desc, o.tempF + '\u00B0'].filter(Boolean).join(', ') : '';
        CAMTV.show(st, order.map(function (x) { return { c: x.c, at: camAt(x), now: x.d < 12 ? near : '' }; }), { want: n, each: camEach(n), slate: 'Live near ' + city(), air: camSeen, lost: camSeen });
        return;
      }
      if (typeof CAMS === 'undefined' || !CAMS._data) return false;
      CAMS.ensure();
      return waitFor(function () { return CAMS._data() && CAMS._data().length; }, 12000).then(function () {
        if (my !== S.seq) return false;
        var pic = function (c) { var u = /^(avwx|ssec|windy)$/.test(c.src) ? c.img : ''; return typeof u === 'string' && /^https:\/\//.test(u) ? u : ''; };
        var list = CAMS._data().filter(function (c) { return pic(c) && isFinite(+c.lat) && isFinite(+c.lon); })
          .map(function (c) { return { c: c, d: haversine(la, lo, c.lat, c.lon), u: pic(c) }; }).sort(function (a, b) { return a.d - b.d; }).slice(0, 4);
        if (list.length < 2) return false;
        layout('full'); head('Cameras near you', 'No live camera within 60 miles: the latest pictures from cameras nearby');
        var t = Date.now();
        st.innerHTML = '<div class="tv-cams n' + list.length + '">' + list.map(function (x) {
          var c = x.c, lk = CAMS.look ? CAMS.look(c) : null, who = c.src === 'avwx' ? 'AviationWX.org' : c.src === 'ssec' ? 'UW-Madison SSEC/AOS' : 'Windy.com webcams';
          return '<figure class="tv-cam"><img alt="" src="' + esc(x.u + (x.u.indexOf('?') >= 0 ? '&' : '?') + 't=' + Math.floor(t / 60000)) + '" onerror="this.closest(\'.tv-cam\').classList.add(\'dead\')">' +
            '<figcaption><b>' + esc(c.title || 'Camera') + '</b><span>' + (x.d < 10 ? x.d.toFixed(1) : Math.round(x.d)) + ' mi from ' + esc(city()) + (lk ? ', ' + esc(lk.text.charAt(0).toLowerCase() + lk.text.slice(1)) : '') + '</span><i>' + esc(who) + '</i></figcaption></figure>';
        }).join('') + '</div>';
      }, function () { return false; });   // the camera list did not come: on to the next segment
    });
  }

  /* v3.150.0: a skyline behind Right now. Not a picture of the place: a town of its own, drawn from the place's name (so it
     stays the same for that place), under a sky that follows the hour (night, the glow around sunrise and sunset, day) and the
     weather (grey under cloud, snow or rain falling). */
  function rng(seed) { var h = 2166136261; for (var i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
    return function () { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; }; }
  function skyline(name, o) {
    var R = rng(String(name || 'town').toLowerCase()), Wd = 1920, Ht = 520, f = function (n) { return n.toFixed(1); };
    var pal = o.night ? { top: '#0B1628', hz: o.glow ? '#3A2A3E' : '#132A4A', far: '#132645', near: '#0A162C', win: '#F5C46B' }
            : o.cloud ? { top: '#0B1628', hz: o.glow ? '#4A3A44' : '#2A3B52', far: '#22344E', near: '#15253D', win: '' }
            : { top: '#0B1628', hz: o.glow ? '#6A4434' : '#2B4C72', far: '#203A5C', near: '#132744', win: '' };
    var out = '<defs><linearGradient id="tvSkyG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + pal.top + '" stop-opacity="0"></stop><stop offset="1" stop-color="' + pal.hz + '"></stop></linearGradient></defs>' +
      '<rect x="0" y="0" width="' + Wd + '" height="' + Ht + '" fill="url(#tvSkyG)"></rect>';
    if (o.night && !o.cloud) for (var k = 0; k < 40; k++) out += '<circle cx="' + f(R() * Wd) + '" cy="' + f(R() * 220) + '" r="' + f(0.8 + R() * 1.4) + '" fill="#DDE8F5" opacity="' + f(0.25 + R() * 0.5) + '"></circle>';
    var wins = '', bld = function (x, w, h, col, lit) {   // a building: a block, sometimes a setback or a mast; at night a few lit windows
      var y = Ht - h, s = '<rect x="' + f(x) + '" y="' + f(y) + '" width="' + f(w) + '" height="' + f(h) + '" fill="' + col + '"></rect>';
      if (h > 200 && R() < 0.4) s += '<rect x="' + f(x + w * 0.2) + '" y="' + f(y - h * 0.12) + '" width="' + f(w * 0.6) + '" height="' + f(h * 0.12 + 1) + '" fill="' + col + '"></rect>';
      if (h > 240 && R() < 0.35) s += '<rect x="' + f(x + w / 2 - 2) + '" y="' + f(y - h * 0.12 - 60) + '" width="4" height="62" fill="' + col + '"></rect>';
      if (lit && pal.win) for (var gy = y + 16; gy < Ht - 14; gy += 22) for (var gx = x + 10; gx < x + w - 12; gx += 18) if (R() < 0.12) wins += '<rect x="' + f(gx) + '" y="' + f(gy) + '" width="7" height="10" fill="' + pal.win + '" opacity="' + f(0.25 + R() * 0.35) + '"></rect>';
      return s;
    };
    var far = '', near = '', x = -20;
    while (x < Wd) { var w = 60 + R() * 90, h = 110 + Math.pow(R(), 1.6) * 300; far += bld(x, w, h, pal.far, true); x += w + R() * 14; }
    x = -10; var tower = 200 + R() * 1400, steeples = [300 + R() * 500, 1100 + R() * 600];
    while (x < Wd) {
      var r = R();
      if (r < 0.22) { var tr = 26 + R() * 30, ty = Ht - 34 - R() * 30; near += '<circle cx="' + f(x + tr) + '" cy="' + f(ty) + '" r="' + f(tr) + '" fill="' + pal.near + '"></circle><rect x="' + f(x) + '" y="' + f(ty) + '" width="' + f(tr * 2) + '" height="' + f(Ht - ty) + '" fill="' + pal.near + '"></rect>'; x += tr * 1.7; continue; }
      var w2 = 50 + R() * 110, h2 = 40 + R() * 120;
      near += bld(x, w2, h2, pal.near, true);
      if (Math.abs(x - tower) < 60) { var cx = x + w2 / 2, top = Ht - h2 - 150; near += '<rect x="' + f(cx - 30) + '" y="' + f(top + 40) + '" width="4" height="110" fill="' + pal.near + '"></rect><rect x="' + f(cx + 26) + '" y="' + f(top + 40) + '" width="4" height="110" fill="' + pal.near + '"></rect><ellipse cx="' + f(cx) + '" cy="' + f(top + 28) + '" rx="46" ry="30" fill="' + pal.near + '"></ellipse>'; tower = -999; }
      steeples.forEach(function (sx, i) { if (Math.abs(x - sx) < 70) { var cx2 = x + w2 / 2, base = Ht - h2; near += '<rect x="' + f(cx2 - 16) + '" y="' + f(base - 70) + '" width="32" height="72" fill="' + pal.near + '"></rect><path d="M' + f(cx2 - 18) + ',' + f(base - 70) + 'L' + f(cx2) + ',' + f(base - 160) + 'L' + f(cx2 + 18) + ',' + f(base - 70) + 'Z" fill="' + pal.near + '"></path>'; steeples[i] = -999; } });
      x += w2 + R() * 10;
    }
    var fall = '';
    if (o.snow || o.rain) for (var n2 = 0; n2 < (o.snow ? 70 : 90); n2++) fall += '<i style="left:' + (R() * 100).toFixed(2) + '%;animation-delay:-' + (R() * 6).toFixed(2) + 's;animation-duration:' + ((o.snow ? 5 : 1.1) + R() * (o.snow ? 4 : 0.6)).toFixed(2) + 's;opacity:' + (0.35 + R() * 0.45).toFixed(2) + '"></i>';
    return '<div class="tv-sky' + (o.snow ? ' snow' : o.rain ? ' rain' : '') + '" aria-hidden="true"><svg viewBox="0 0 ' + Wd + ' ' + Ht + '" preserveAspectRatio="xMidYMax slice">' + out +
      '<g opacity="0.55">' + far + '</g>' + (o.night ? '<g>' + wins + '</g>' : '') + '<g>' + near + '</g></svg>' + (fall ? '<div class="tv-fall">' + fall + '</div>' : '') + '</div>';
  }
  function skyFor() {
    var o = typeof _nowObs !== 'undefined' ? _nowObs : null, x = (o && o.x) || {}, d = String((o && o.desc) || ''), sd = window._solarToday, now = Date.now(), M30 = 30 * 60000;
    var rise = sd && +sd.sunrise, set = sd && +sd.sunset, night = rise && set ? (now < rise - M30 || now > set + M30) : !!x.night;
    var glow = rise && set ? (Math.abs(now - rise) < 50 * 60000 || Math.abs(now - set) < 50 * 60000) : false;
    var mo = null;   // v3.221.0: the moon in the picture is the moon there is: where it is up, how high and how much of it is lit. It was always full and always up
    try { if (night && typeof ASTRO !== 'undefined' && isFinite(+currentLat) && isFinite(+currentLon)) { var mp = ASTRO.moonPosition(now, +currentLat, +currentLon), mi = ASTRO.moonIllumination(now); mo = { up: mp.alt > 2, alt: mp.alt, lit: mi.fraction, phase: mi.phaseAngle }; } } catch (e) { mo = null; }
    return { moon: mo, night: night, glow: glow, cloud: /cloud|overcast|fog|mist|haze|snow|rain|drizzle|storm|sleet/i.test(d) && !/partly|few|mostly clear/i.test(d), snow: /snow|flurr/i.test(d), rain: !/snow/i.test(d) && /rain|drizzle|shower|storm/i.test(d) };
  }

  /* v3.150.0: the radar and the Weather maps load before their turn. While the segment before them is on air, the card that the
     next segment shows is set up in the TV's drawer (laid out off screen, so it draws), and arrives drawn. */
  var RADAR_SEGS = { regional: 1, nationalRadar: 1, radar: 1, radar2: 1, velocity: 1, xsec: 1 }, REG_SEGS = { swaths:'swath', impacts:'wssi', water:'rivers', rainfall:'mrain', temps: 'temp', winds: 'wind', visib: 'vis', surface: 'sfcmap', future: 'fradar', snow: 'fcsnow', snowE: 'fcsnow', rain: 'fcrain', storms: 'tstm' };
  function radarWant(id) {
    var w = { base: 'site', ltg: !CFG.broadcast, tilt: 0, xs: false };   // broadcast: no lightning (the live strikes are a paid feed)
    var wide = id==='regional' || id==='nationalRadar', velocity=id==='velocity', kind=coverage(mood());
    var winter = kind==='winter' && !velocity && !wide;
    if (id!=='xsec') w.tvLoop = { cap:wide ? 10 : velocity ? 8 : 12,
      minutes:wide ? 120 : velocity ? 30 : winter ? 90 : kind==='severe' ? 45 : 60, winter:winter };
    if (id === 'nationalRadar') return Object.assign(w, { base: 'radar', view: 'us', ltg: false });
    w.focus = { la: +currentLat, lo: +currentLon, half: id === 'regional' ? 380 : 120 };
    if (id === 'regional') return Object.assign(w, { base: 'radar' });
    if (id === 'velocity') return Object.assign(w, { base: 'vel', pro: true });
    if (id === 'xsec') return Object.assign(w, { pro: true, fullVolume: true });
    return Object.assign(w, { pro: mood() === 'storm' || CFG.mode !== 'local' ? true : 'saved' });   // storm days get Radar Pro; other days the setting kept for the app
  }
  function drawn(card, allowStill) {   // the radar card with its first picture drawn (not only its base map)
    var sl = q('.hr-slider', card), hs = q('.hr-stage', card), ly = hs && q('.hr-layers', hs);
    return sl && (allowStill || +sl.max > 0) && hs && !hs.classList.contains('is-loading') && ly && ly.children.length;
  }
  function warmed(id, cardId) {
    var w = S.warm, c = $(cardId || 'hrMap-radar'); S.warm = null;
    if (!w || w.id !== id || !c || Date.now() - w.at >= 3 * MIN) return false;
    // An in-flight still is useful too. Calling show again would cancel the work.
    if (w.loop) return w.city === city() && (id === 'satellite' || (w.pro === radarWant(id).pro && w.kind === coverage(mood())));
    return !!drawn(c);
  }
  function prewarm(list) {
    var cur = S.cur, nx = list[(S.i + 1) % list.length]; if (!nx || !cur || cur === ALERT || nx === cur) return;
    var my = S.seq;
    [nx, list[(S.i + 2) % list.length]].forEach(function (x) { if (x && x.prep) prepOf(x); });   // v3.158.0: the next two get ready while this one plays
    setTimeout(function () {
      if (my !== S.seq) return;
      var pk = q('#tvEl .tv-park'); ['hrMap-radar', 'hrMap-satellite', 'regMapCard'].forEach(function (id) { var e = $(id); if (e && pk && !e.closest('#tvEl')) pk.appendChild(e); });   // a card still in the app's own page, the first time round
      var sat = nx.id === 'satellite', kind = sat ? 'satellite' : 'radar', card = $('hrMap-' + kind);
      if ((sat || (RADAR_SEGS[nx.id] && !RADAR_SEGS[cur.id])) && typeof HRMAP !== 'undefined' && card && card.closest('.tv-park')) {
        var want = sat ? satWant() : radarWant(nx.id);
        HRMAP.pick(kind, want); HRMAP.show(kind);
        var w = S.warm = { id: nx.id, at: Date.now(), loop: nx.id !== 'xsec', pro: want.pro, kind: coverage(mood()), city: city() };
        if (w.loop) waitFor(function () { return my !== S.seq || drawn(card); }, sat ? 25000 : 20000).then(function () {
          if (my === S.seq && S.warm === w && card.closest('.tv-park')) startMapLoop(kind, card);
        }, function () { /* The on-air segment has its own deadline. */ });
      }
      else if (REG_SEGS[nx.id] && !REG_SEGS[cur.id] && typeof REGMAP !== 'undefined' && $('regMapCard') && $('regMapCard').closest('.tv-park')) regSetup(nx.id);   // v3.153.0: the event's window and frames, as the segment will ask
    }, 1500);
  }

  /* ---- Almanac: the day's normals and records, and the sun ---- */
  function segAlmanac(st) {
    var cn = typeof climateNormals !== 'undefined' ? climateNormals : null, sd = window._solarToday;
    if (!cn && !(sd && sd.sunrise)) return false;
    layout('full');
    var today = locDTF({ weekday: 'long', month: 'long', day: 'numeric' }).format(new Date());
    head('Almanac', today);
    var dp = periods().slice(0, 2).filter(function (p) { return p.isDaytime; })[0];
    if (cn && cn.avgHigh != null && dp) { var df = dp.temperature - cn.avgHigh; lead(cap(String(dp.name).replace(/ (Morning|Afternoon|Evening)$/, function (x) { return x.toLowerCase(); })) + '\u2019s forecast high of ' + dp.temperature + '\u00B0 is ' + (Math.abs(df) < 2 ? 'right about normal' : Math.abs(df) + '\u00B0 ' + (df > 0 ? 'above' : 'below') + ' normal')); }
    var rows = [];
    if (cn && cn.avgHigh != null) rows.push(['Normal high', '<span style="color:' + tcol(cn.avgHigh) + '">' + cn.avgHigh + '°</span>', '1991 to 2020']);
    if (cn && cn.avgLow != null) rows.push(['Normal low', '<span style="color:' + tcol(cn.avgLow) + '">' + cn.avgLow + '°</span>', '1991 to 2020']);
    if (cn && cn.recordHigh) rows.push(['Record high', '<span style="color:' + tcol(cn.recordHigh.value) + '">' + cn.recordHigh.value + '°</span>', 'In ' + cn.recordHigh.year]);
    if (cn && cn.recordLow) rows.push(['Record low', '<span style="color:' + tcol(cn.recordLow.value) + '">' + cn.recordLow.value + '°</span>', 'In ' + cn.recordLow.year]);
    var sun = [];
    if (sd && sd.sunrise) sun.push(['Sunrise', clock(+sd.sunrise), '']);
    if (sd && sd.sunset) sun.push(['Sunset', clock(+sd.sunset), '']);
    if (sd && sd.sunrise && sd.sunset) { var m = Math.round((+sd.sunset - +sd.sunrise) / MIN); sun.push(['Daylight', Math.floor(m / 60) + ' h ' + (m % 60) + ' min', '']); }
    st.innerHTML = '<div class="tv-alm"><div class="tv-alm-col">' + rows.map(function (x) { return fact(x[0], x[1], x[2]); }).join('') + '</div>' +
      '<div class="tv-alm-col sun">' + sun.map(function (x) { return fact(x[0], x[1], x[2]); }).join('') + '</div></div>' +
      (cn && cn.recStation ? stamp('Records: ' + cn.recStation.name + ' weather station, since ' + cn.recStation.first + ' (NOAA). Normals: 1991 to 2020, ' + (cn.normStation ? 'the same station' : 'this spot, from ERA5 reanalysis')) : cn && cn.firstYear ? stamp('Normals and records for this spot from ERA5 reanalysis (Open-Meteo), ' + cn.firstYear + ' to ' + (cn.lastYear || 'now') + '. Official station records can differ.') : '');
  }

  /* ════ NATMAP (v3.209.0): the map of Across the country ════
     Mike, 26 December 2026, with a picture of the one before it: "fix this map that runs. It looks amateurish." It was a flat outline of the states
     in a black box, with the radar and the fronts hanging in the air round it, bare letters for the highs and lows, and nothing on it that said
     where the storms in the list were. Now:
     - the ground: the country, its neighbours and the seas shaded from real heights (geo/us-base.webp, tools/us_base.py), to the edges of whatever
       shape the screen gives it, so a front runs off the picture and not into nothing;
     - the storms: each on the ground its alerts hold, warnings stronger than the rest, with the number it has in the list beside the map; rivers in
       flood hatched;
     - the radar: NOAA's mosaic read back into dBZ and drawn again, rain in greens to red, snow in blue to white, by NOAA's own reckoning of what
       reaches the ground (MRTRK.flag); an echo that reckoning says reaches nothing is left out. Without it the picture is NOAA's as sent, and the key says radar;
     - the fronts, the highs and lows with their pressure (of two alike side by side, the stronger), the temperature at the cities, and home;
     - a key that shows only what is on the map. Every source is free. */
  var NATMAP = (function () {
    var BOX = [-300, -310, 1300, 960], CORE = [78, 76, 914, 606];   // the ground picture's box, and what always has to show, in the national frame's units (1000 x 640)
    var CITY = [['KJFK', 'New York', 40.71, -74.01, 'KEWR'], ['KLAX', 'Los Angeles', 34.05, -118.24], ['KORD', 'Chicago', 41.88, -87.63], ['KDFW', 'Dallas', 32.78, -96.8], ['KDEN', 'Denver', 39.74, -104.99], ['KSEA', 'Seattle', 47.61, -122.33], ['KMIA', 'Miami', 25.76, -80.19], ['KATL', 'Atlanta', 33.75, -84.39],
      ['KMSP', 'Minneapolis', 44.98, -93.27], ['KPHX', 'Phoenix', 33.45, -112.07], ['KSFO', 'San Francisco', 37.77, -122.42], ['KBOS', 'Boston', 42.36, -71.06], ['KIAH', 'Houston', 29.76, -95.37], ['KMCI', 'Kansas City', 39.1, -94.58], ['KSLC', 'Salt Lake City', 40.76, -111.89], ['KBWI', 'Baltimore', 39.29, -76.61], ['KBIL', 'Billings', 45.78, -108.5],
      ['KMSY', 'New Orleans', 29.95, -90.07], ['KDTW', 'Detroit', 42.33, -83.05], ['KBNA', 'Nashville', 36.16, -86.78], ['KELP', 'El Paso', 31.76, -106.49], ['KBIS', 'Bismarck', 46.81, -100.78], ['KLAS', 'Las Vegas', 36.17, -115.14], ['KSTL', 'St. Louis', 38.63, -90.2], ['KCLT', 'Charlotte', 35.23, -80.84], ['KBOI', 'Boise', 43.62, -116.2],
      ['KOKC', 'Oklahoma City', 35.47, -97.52], ['KTPA', 'Tampa', 27.95, -82.46], ['KABQ', 'Albuquerque', 35.08, -106.65], ['KOMA', 'Omaha', 41.26, -95.93], ['KSAT', 'San Antonio', 29.42, -98.49], ['KPDX', 'Portland', 45.52, -122.68], ['KRAP', 'Rapid City', 44.08, -103.23], ['KBUF', 'Buffalo', 42.89, -78.88], ['KPWM', 'Portland', 43.66, -70.26]];
    var RAIN = [[7, 30, 120, 74, 0.2], [14, 38, 158, 84, 0.78], [24, 62, 205, 88, 0.95], [33, 176, 226, 70, 0.97], [39, 250, 218, 72, 1], [46, 248, 146, 42, 1], [53, 236, 62, 48, 1], [62, 190, 30, 110, 1], [75, 236, 150, 240, 1]];
    var SNOW = [[2, 96, 150, 214, 0.22], [9, 120, 176, 236, 0.72], [18, 166, 208, 250, 0.92], [27, 216, 234, 255, 0.98], [35, 255, 255, 255, 1], [75, 255, 255, 255, 1]];
    var FLOOD = '#2DD4BF', A = [], LAST = null;
    function ramp(L) { var o = new Float32Array(76 * 4); for (var z = 0; z < 76; z++) { if (z < L[0][0]) continue; for (var i = 1; i < L.length; i++) if (z <= L[i][0]) { var a = L[i - 1], b = L[i], k = (z - a[0]) / (b[0] - a[0]); for (var c = 0; c < 4; c++) o[z * 4 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * k; break; } } return o; }
    function css(L) { var a = L[0][0], n = Math.min(60, L[L.length - 1][0]); if (L === SNOW) n = 36; return 'linear-gradient(90deg,' + L.filter(function (x) { return x[0] <= n + 2; }).map(function (x) { return 'rgb(' + x.slice(1, 4).join(',') + ') ' + Math.min(100, Math.round(100 * (x[0] - a) / (n - a))) + '%'; }).join(',') + ')'; }
    /* the radar drawn again: rd is the picture the US map holds, G the reckoning of rain and snow (or null) */
    function art(rd, G, box) {   // box: the picture's own, in the frame's metres; the national frame's when there is none
      if (!rd || !rd.im || !rd.im.naturalWidth) return null; if (G && Math.abs(G.at - rd.t) > 20 * MIN) G = null;
      var key = rd.t + '|' + (G ? G.at : 0) + '|' + (box ? box.join() : ''); for (var a0 = 0; a0 < A.length; a0++) if (A[a0].k === key) return A[a0].v;
      var w = rd.im.naturalWidth, h = rd.im.naturalHeight, c = document.createElement('canvas'); c.width = w; c.height = h; var x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(rd.im, 0, 0);
      var out = { cv: c, kinds: false }, geom = typeof HRMAP !== 'undefined' && HRMAP._geom; A.unshift({ k: key, v: out }); A.length = Math.min(A.length, 4);
      if (!G || rd.src !== 'og' || !geom || !geom.invAlbers || !geom.usView) return out;
      var im, d; try { im = x.getImageData(0, 0, w, h); d = im.data; } catch (e) { return out; }
      var b = box || geom.usView().bbox, S0 = 16, nx = Math.ceil(w / S0) + 1, ny = Math.ceil(h / S0) + 1, LO = new Float32Array(nx * ny), LA = new Float32Array(nx * ny), i, j, q, n = w * h;
      for (j = 0; j < ny; j++) for (i = 0; i < nx; i++) { var ll = geom.invAlbers(b[0] + (b[2] - b[0]) * i * S0 / w, b[3] - (b[3] - b[1]) * j * S0 / h); LO[j * nx + i] = ll[0]; LA[j * nx + i] = ll[1]; }
      var at = function (F, px, py) { var gx = px / S0, gy = py / S0, a = gx | 0, e = gy | 0, fx = gx - a, fy = gy - e, p = e * nx + a; return (F[p] * (1 - fx) + F[p + 1] * fx) * (1 - fy) + (F[p + nx] * (1 - fx) + F[p + nx + 1] * fx) * fy; };
      var look = function (gi, gj) { if (gi < 0 || gj < 0 || gi >= G.nx || gj >= G.ny) return -3; return G.v[gj * G.nx + gi]; };
      var P = new Float32Array(n), Z = new Float32Array(n), W = new Float32Array(n);   // there, its dBZ, and how much of it is snow
      for (j = 0; j < h; j++) for (i = 0; i < w; i++) { q = j * w + i; if (d[q * 4 + 3] < 9) continue; var z = NATRAD.rank(d[q * 4], d[q * 4 + 1], d[q * 4 + 2]); if (z == null || z < 2) continue;
        var gi = Math.floor((at(LO, i + 0.5, j + 0.5) - G.lon) / G.dx), gj = Math.floor((G.lat - at(LA, i + 0.5, j + 0.5)) / G.dy), t = look(gi, gj);
        if (t <= 0) for (var r = 1; r <= 2 && t <= 0; r++) t = Math.max(look(gi - r, gj), look(gi + r, gj), look(gi, gj - r), look(gi, gj + r));   // an edge of the picture can lie a step outside the reckoning's
        if (t <= 0) continue; P[q] = 1; Z[q] = z; W[q] = Math.round(t) === 3 ? 1 : 0; }
      var RR = ramp(RAIN), SS = ramp(SNOW), K = [1, 2, 1]; d.fill(0);
      for (j = 1; j < h - 1; j++) for (i = 1; i < w - 1; i++) { q = j * w + i; var p = 0, zz = 0, ww = 0; if (!P[q] && !P[q - 1] && !P[q + 1] && !P[q - w] && !P[q + w]) continue;
        for (var v = -1; v <= 1; v++) for (var u = -1; u <= 1; u++) { var o = q + v * w + u; if (P[o]) { var k = K[u + 1] * K[v + 1]; p += k; zz += k * Z[o]; ww += k * W[o]; } }
        if (p < 5) continue; zz = Math.min(75, Math.round(zz / p)); ww /= p; var a1 = zz * 4, f = Math.min(1, p / 12), aa = (RR[a1 + 3] * (1 - ww) + SS[a1 + 3] * ww) * f; if (aa <= 0.02) continue; var l = q * 4;
        for (var ch = 0; ch < 3; ch++) d[l + ch] = SS[a1 + 3] <= 0 ? RR[a1 + ch] : RR[a1 + 3] <= 0 ? SS[a1 + ch] : RR[a1 + ch] * (1 - ww) + SS[a1 + ch] * ww; d[l + 3] = aa * 255; }
      x.putImageData(im, 0, 0); out.kinds = true; return out;
    }
    /* what the map needs, all of it kept by the modules it comes from. The reckoning of rain and snow gets five seconds; the map does not wait longer for it */
    function load() {
      var G = null, fl = typeof MRTRK !== 'undefined' && MRTRK.flag ? MRTRK.flag().then(function (g) { G = g; }).catch(function () {}) : Promise.resolve();
      return Promise.all([USNOW.mini(), Promise.race([fl, new Promise(function (r) { setTimeout(r, 5000); })])]).then(function (r) { return (LAST = { m: r[0], G: G }); });
    }
    function apart(L, taken, gap, other) {   // the centres to draw, the strongest first; a weaker one beside one already taken adds nothing
      return L.filter(function (c) { if (taken.some(function (t) { return Math.hypot(t.x - c.x, t.y - c.y) < (t.k === c.k ? gap : other); })) return false; taken.push(c); return true; });
    }
    /* the view: what always has to show (core), in the shape of the stage and clear of the key along its foot; and the tools to draw in it in the stage's own pixels */
    function frame(st, core, KEY, least) {
      var cw = st.clientWidth || 1430, ch = st.clientHeight || 830, asp = Math.max(0.62, Math.min(2.4, cw / ch));
      var up = 1 - KEY / ch, VW = Math.max(core[2] - core[0], (core[3] - core[1]) / up * asp, least || 0), VH = VW / asp, mx = (core[0] + core[2]) / 2, my = (core[1] + core[3]) / 2, k = Math.min(1, (BOX[2] - BOX[0]) / VW, (BOX[3] - BOX[1]) / VH); VW *= k; VH *= k;
      var X0 = Math.max(BOX[0], Math.min(BOX[2] - VW, mx - VW / 2)), Y0 = Math.max(BOX[1], Math.min(BOX[3] - VH, my - VH * up / 2)), K = cw / VW, u = function (px) { return px / K; }, f1 = function (n) { return n.toFixed(1); };
      var pos = function (b) { return 'left:' + (100 * (b[0] - X0) / VW).toFixed(3) + '%;top:' + (100 * (b[1] - Y0) / VH).toFixed(3) + '%;width:' + (100 * (b[2] - b[0]) / VW).toFixed(3) + '%;height:' + (100 * (b[3] - b[1]) / VH).toFixed(3) + '%'; };
      var svg = function (cls, inner) { return '<svg class="' + cls + '" xmlns="http://www.w3.org/2000/svg" viewBox="' + [X0, Y0, VW, VH].map(f1).join(' ') + '" preserveAspectRatio="none" aria-hidden="true">' + inner + '</svg>'; };
      var foot = u(KEY + 8), inV = function (x, y, p) { return x > X0 + p && x < X0 + VW - p && y > Y0 + p && y < Y0 + VH - foot - p; };
      var used = [], hit = function (b) { return used.some(function (o) { return b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]; }); }, take = function (b) { used.push(b); return b; };
      var txt = function (x, y, cls, px, s, more) { return '<text x="' + f1(x) + '" y="' + f1(y) + '" class="' + cls + '" style="font-size:' + u(px).toFixed(2) + 'px;stroke-width:' + u(px > 40 ? 7 : 5).toFixed(2) + 'px' + (more || '') + '">' + s + '</text>'; };
      return { x: X0, y: Y0, w: VW, h: VH, cw: cw, ch: ch, asp: asp, K: K, u: u, f1: f1, pos: pos, svg: svg, inV: inV, used: used, hit: hit, take: take, txt: txt };
    }
    var GLOW = [['H', '#3B82F6'], ['L', '#EF4444']];
    function draw(st, m, G, stories, rivers) {
      var T = USNOW._t, proj = m.V.proj, F = frame(st, CORE, 56), asp = F.asp, X0 = F.x, VW = F.w, u = F.u, f1 = F.f1, pos = F.pos, svg = F.svg, inV = F.inV, used = F.used, hit = F.hit, take = F.take, txt = F.txt;
      /* under the radar: the storms' ground */
      var ar = typeof STORMZ !== 'undefined' && STORMZ.tv && STORMZ.tv.areas ? STORMZ.tv.areas(proj) : null, by = {}, low = ''; if (ar) ar.storms.forEach(function (s) { by[s.key] = s; });
      if (ar && rivers && ar.rivers) low += '<defs><pattern id="nmHatch" width="' + f1(u(9)) + '" height="' + f1(u(9)) + '" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="' + f1(u(3.4)) + '" height="' + f1(u(9)) + '" fill="' + FLOOD + '"/></pattern></defs><g class="nm-riv"><path d="' + ar.rivers.d + '" fill="url(#nmHatch)"/><path d="' + ar.rivers.edge + '" fill="none" stroke="' + FLOOD + '" stroke-width="' + u(1.6).toFixed(2) + '"/></g>';
      stories.slice().reverse().forEach(function (e) { var s = e.key && by[e.key]; if (!s) return;
        if (s.rest) low += '<path d="' + s.rest.d + '" fill="' + e.c + '" fill-opacity=".2"/>'; if (s.warn) low += '<path d="' + s.warn.d + '" fill="' + e.c + '" fill-opacity=".46"/>';
        low += '<path d="' + s.all.edge + '" fill="none" stroke="' + e.c + '" stroke-opacity=".9" stroke-width="' + u(2.4).toFixed(2) + '" stroke-linejoin="round" stroke-linecap="round"/>'; });
      /* over it: the states, the fronts, the centres, the numbers, home, the cities */
      var o = ['<path d="' + m.landD + '" class="nm-st" style="stroke-width:' + u(1.7).toFixed(2) + '"/>'], kinds = {}, sfc = m.sfc, fi = 0;
      if (sfc) sfc.fronts.forEach(function (f) {
        if (f.k === 'TROF') return; var pl = T.spline(f.pts.map(function (p) { return proj(p[1], p[0]); }), 8); if (!pl.some(function (q) { return inV(q[0], q[1], -20); })) return; kinds[f.k] = 1;
        o.push('<g class="sf-front" style="animation-delay:' + (0.4 + 0.12 * fi++).toFixed(2) + 's">' + T.frontSvg(f.k, pl, u(2.55)) + '</g>');
        pl.forEach(function (q, i) { if (i % 3 === 0) used.push([q[0] - u(15), q[1] - u(15), q[0] + u(15), q[1] + u(15)]); }); });
      var pins = []; stories.forEach(function (e, i) { var s = e.key && by[e.key], q = s ? proj(s.at[0], s.at[1]) : e.lo != null ? proj(e.lo, e.la) : null; if (!q || !inV(q[0], q[1], 0)) return;
        var w = u(25), h = u(22), y = q[1]; while (pins.some(function (p) { return Math.abs(p[0] - q[0]) < 2.2 * w && Math.abs(p[1] - y) < 2.2 * h; })) y += 2.4 * h; pins.push([q[0], y, i, e]); take([q[0] - 1.4 * w, y - 1.4 * h, q[0] + 1.4 * w, y + 1.4 * h]); });
      if (sfc) { var taken = [], C = []; [['H', sfc.highs, 1], ['L', sfc.lows, -1]].forEach(function (g) { (g[1] || []).forEach(function (c) { var q = proj(c.lo, c.la); if (inV(q[0], q[1], u(54))) C.push({ k: g[0], p: c.p, x: q[0], y: q[1], s: (c.p - 1013) * g[2] }); }); });
        apart(C.sort(function (a, b) { return b.s - a.s; }), taken, u(230), u(78)).slice(0, 10).forEach(function (c, i) { var b = [c.x - u(36), c.y - u(40), c.x + u(36), c.y + u(44)]; if (pins.some(function (p) { return p[0] > b[0] && p[0] < b[2] && p[1] > b[1] && p[1] < b[3]; })) return; take(b);
          o.push('<g class="sf-cen nm-c nm-' + c.k + '" style="animation-delay:' + (0.9 + 0.08 * i).toFixed(2) + 's;transform-origin:' + f1(c.x) + 'px ' + f1(c.y) + 'px"><circle cx="' + f1(c.x) + '" cy="' + f1(c.y) + '" r="' + f1(u(62)) + '" fill="url(#nm' + c.k + ')"/>' + txt(c.x, c.y + u(17), 'nm-hl', 72, c.k) + txt(c.x, c.y + u(41), 'nm-mb', 21, c.p) + '</g>'); }); }
      if (currentLat && lower48(+currentLat, +currentLon)) { var me = proj(+currentLon, +currentLat); if (inV(me[0], me[1], 0)) { var hn = city(), hw = u(hn.length * 11 + 22), side = me[0] + hw < X0 + VW ? 1 : -1; take([me[0] - u(13), me[1] - u(13), me[0] + u(13), me[1] + u(13)]);
        var hy = [0, -26, 26].map(u).filter(function (dy) { return !hit([side > 0 ? me[0] + u(14) : me[0] - hw, me[1] + dy - u(13), side > 0 ? me[0] + hw : me[0] - u(14), me[1] + dy + u(13)]); })[0] || 0; take([side > 0 ? me[0] : me[0] - hw, me[1] + hy - u(14), side > 0 ? me[0] + hw : me[0], me[1] + hy + u(14)]);
        o.push('<g class="nm-me"><circle cx="' + f1(me[0]) + '" cy="' + f1(me[1]) + '" r="' + f1(u(10)) + '" style="stroke-width:' + u(3.4).toFixed(2) + '"/><circle cx="' + f1(me[0]) + '" cy="' + f1(me[1]) + '" r="' + f1(u(3.6)) + '" class="in"/>' + txt(me[0] + side * u(17), me[1] + hy + u(8), 'nm-home', 25, esc(hn), ';text-anchor:' + (side > 0 ? 'start' : 'end')) + '</g>'); } }
      var ob = {}; (m.obs || []).forEach(function (x) { if (x.tf != null && Date.now() - x.t < 100 * MIN) ob[x.id] = x; }); var nc = 0;
      CITY.forEach(function (c) { var x = ob[c[0]] || ob[c[4]]; if (!x || nc >= 24) return; var q = proj(c[3], c[2]), w = u(Math.max(c[1].length * 4.9, 27)), box = function (dx, dy) { return [q[0] + dx - w, q[1] + dy - u(27), q[0] + dx + w, q[1] + dy + u(25)]; };
        var s = [[0, 0], [30, 0], [-30, 0], [0, -26], [0, 26], [44, 18], [-44, 18]].map(function (a) { return [u(a[0]), u(a[1])]; }).filter(function (a) { var b = box(a[0], a[1]); return inV(b[0], b[1], 0) && inV(b[2], b[3], 0) && !hit([b[0] - u(7), b[1] - u(4), b[2] + u(7), b[3] + u(4)]); })[0]; if (!s) return; take(box(s[0], s[1])); nc++; var t = Math.round(x.tf);
        o.push('<g class="nm-city">' + txt(q[0] + s[0], q[1] + s[1] + u(3), 'nm-t', 37, t + '\u00B0', ';fill:' + tcol(t)) + txt(q[0] + s[0], q[1] + s[1] + u(21), 'nm-n', 17, esc(c[1])) + '</g>'); });
      pins.forEach(function (p) { var w = u(24), h = u(20), sk = u(5); o.push('<g class="sf-cen" style="animation-delay:1.5s;transform-origin:' + f1(p[0]) + 'px ' + f1(p[1]) + 'px"><path class="nm-pin" d="M' + f1(p[0] - w + sk) + ',' + f1(p[1] - h) + 'H' + f1(p[0] + w + sk) + 'L' + f1(p[0] + w - sk) + ',' + f1(p[1] + h) + 'H' + f1(p[0] - w - sk) + 'Z" style="stroke-width:' + u(4).toFixed(2) + '"/><text class="nm-pn" x="' + f1(p[0]) + '" y="' + f1(p[1] + u(12)) + '" style="font-size:' + u(35).toFixed(2) + 'px">' + (p[2] + 1) + '</text></g>'); });
      var glow = '<defs>' + [['H', '#3B82F6'], ['L', '#EF4444']].map(function (g) { return '<radialGradient id="nm' + g[0] + '"><stop offset="0" stop-color="' + g[1] + '" stop-opacity=".5"/><stop offset=".55" stop-color="' + g[1] + '" stop-opacity=".16"/><stop offset="1" stop-color="' + g[1] + '" stop-opacity="0"/></radialGradient>'; }).join('') + '</defs>';
      var R = m.radar ? art(m.radar, G) : null, NM = [['COLD', 'Cold front'], ['WARM', 'Warm front'], ['STNRY', 'Stationary'], ['OCFNT', 'Occluded']], key = '';
      var bars = ''; if (R) bars = R.kinds ? '<span><i class="bar" style="background:' + css(RAIN) + '"></i>Rain</span><span><i class="bar" style="background:' + css(SNOW) + '"></i>Snow</span>' : '<span><i class="bar nws"></i>Radar, light to heavy</span>';
      NM.forEach(function (f) { if (kinds[f[0]]) key += '<span><svg viewBox="0 0 70 24" aria-hidden="true">' + T.frontSvg(f[0], [[3, 17], [67, 17]], 1.55) + '</svg>' + f[1] + '</span>'; });
      key += bars && '<span class="nm-gap"></span>' + bars;   // at the right: the news bar, when it is up, lies over the left
      st.innerHTML = '<div class="tv-us" role="img" aria-label="Weather map of the country" style="--asp:' + asp.toFixed(4) + '"><img class="nm-base" alt="" src="/geo/us-base.webp" style="' + pos(BOX) + '">' + svg('nm-low', low) + '<div class="nm-radar" style="' + pos([0, 0, m.W, m.H]) + '"></div>' + svg('nm-top', glow + o.join('')) + '</div>' + (key ? '<div class="nm-key">' + key + '</div>' : '');
      if (R) q('.nm-radar', st).appendChild(R.cv); SIZE = { clientWidth: st.clientWidth, clientHeight: st.clientHeight };
      return { radar: R, cities: nc, kinds: Object.keys(kinds) };
    }
    /* ════ one storm, close up (v3.210.0) ════
       Mike, 26 December 2026, after the country's map was drawn again: "redo and push immediately." Until now National's map of a storm was the Storm Zone's own,
       borrowed: a flat outline with bare strips above and below it, NOAA's radar at half strength, the reports as heaps of lettered dots one on another, dashed troughs,
       and no word of what its colours stood for. Now it is the country's map gone in to the storm:
       - the same ground four and a half times as fine (geo/us-close, the tiles in view only), to every edge of the stage, whatever its shape, the storm clear of the key;
       - each alert's ground in one piece, its county lines left out, the strongest alert's colour where two meet; a warning with an outline of its own over the radar;
       - the radar asked for again for this box, a kilometre to the point, rain and snow told apart (MRTRK.flagIn). Until it is in, the country's own picture stands in;
       - the largest reports as figures, set apart from each other, and the rest as dots; temperatures at the cities; the fronts, the centres, the low's path;
       - a key of all of it. What the Storm Zone's page draws is as it was. A storm this ground does not reach (Alaska, Hawaii) keeps the Storm Zone's map. */
    var TILES = { x: -40, y: 20, w: 135, h: 124, cols: 8, rows: 5 }, SIZE = null, NEAR = [], ROW = 31;
    var LEAST = { snow: 1, ice: 0.1, hail: 0.75, rain: 1, wind: 45 }, FIRST = { winter: ['snow', 'ice', 'wind', 'rain', 'hail'], wind: ['wind', 'snow', 'rain', 'ice', 'hail'], flood: ['rain', 'wind', 'snow', 'hail', 'ice'], severe: ['hail', 'wind', 'rain', 'snow', 'ice'], tropical: ['wind', 'rain', 'hail', 'snow', 'ice'], coastal: ['wind', 'rain', 'snow', 'ice', 'hail'] };
    function metres(m, x, y) { var b = m.V.bbox; return [b[0] + (b[2] - b[0]) * x / m.W, b[3] - (b[3] - b[1]) * y / m.H]; }
    function around(m, F, pad) {   // the view's box in longitude and latitude
      var ll = [180, 90, -180, -90]; [0, 0.25, 0.5, 0.75, 1].forEach(function (i) { [0, 0.5, 1].forEach(function (j) { var q = metres(m, F.x + i * F.w, F.y + j * F.h), p = HRMAP._geom.invAlbers(q[0], q[1]); ll = [Math.min(ll[0], p[0]), Math.min(ll[1], p[1]), Math.max(ll[2], p[0]), Math.max(ll[3], p[1])]; }); });
      return [ll[0] - pad, ll[1] - pad, ll[2] + pad, ll[3] + pad];
    }
    function fig(r) { return r.u === 'mph' ? Math.round(r.v) + ' mph' : (r.v >= 10 ? Math.round(r.v) : +r.v.toFixed(r.k === 'ice' || r.k === 'hail' ? 2 : 1)) + ' in'; }
    /* the view, what is in it, and its key, in as many rows as it takes (three at most) */
    function plan(st, s, m) {
      var proj = m.V.proj, b = STORMZ.tv.box(s, proj); if (!b || b[0] < BOX[0] || b[1] < BOX[1] || b[2] > BOX[2] || b[3] > BOX[3] || !lower48(s.la, s.lo)) return null;
      var px = 0.07 * (b[2] - b[0]), py = 0.07 * (b[3] - b[1]), core = [b[0] - px, b[1] - py, b[2] + px, b[3] + py], F = frame(st, core, 52, 84), ten = function (lo, la) { var q = proj(lo, la); return [q[0] * 10, q[1] * 10]; };
      var D = STORMZ.tv.close(s, ten, around(m, F, 1), F.w < 170, m.obs), chip = function (c, t) { return ['<span><i class="nm-sw" style="--c:' + c + '"></i>' + esc(t) + '</span>', 30 + t.length * 9.9]; };
      var ev = D.evs.map(function (e) { return chip(e[1], e[0]); }), kinds = [], tail = [];
      D.reports.forEach(function (r) { if (r.k !== 'other' && !kinds.some(function (k) { return k[0] === r.k; })) kinds.push([r.k, r.col, r.what]); });
      if (kinds.length) tail.push(['<span class="nm-reps"><b>Reports, 24 hours</b>' + kinds.map(function (k) { return '<i class="' + (k[0] === 'tor' ? 'nm-tri' : 'nm-dot') + '" style="--c:' + k[1] + '"></i>' + esc(k[2]); }).join('') + '</span>', 170 + kinds.reduce(function (a, k) { return a + 34 + k[2].length * 9.9; }, 0)]);
      if (D.track && D.track.past.length + D.track.fut.length > 1) tail.push(['<span><i class="nm-path"></i>The low\u2019s path</span>', 180]);
      var bars = 290, room = F.cw - 80, rows = function () { var n = 1, x = 0; ev.concat(tail, [['', bars]]).forEach(function (e) { if (x && x + e[1] > room) { n++; x = 0; } x += e[1] + 28; }); return n; }, cut = 0;
      while (rows() > 3 && ev.length > 3) { if (cut) ev.pop(); ev.pop(); cut = D.evs.length - ev.length; ev.push(['<span>and ' + cut + ' more</span>', 110]); }
      var KEY = 22 + ROW * rows(); return { F: frame(st, core, KEY, 84), D: D, KEY: KEY, key: ev.concat(tail).map(function (e) { return e[0]; }).join('') };
    }
    /* the radar for the view: { cv, kinds, box }, or null. A picture already here is used again when it holds the whole view and is no older than the country's */
    function near(F, m) {
      var rd = m.radar; if (!rd || rd.src !== 'og') return Promise.resolve(null);
      var has = NEAR.filter(function (n) { return n.t === rd.t && n.box[0] <= F.x + 0.01 && n.box[1] <= F.y + 0.01 && n.box[2] >= F.x + F.w - 0.01 && n.box[3] >= F.y + F.h - 0.01 && n.box[2] - n.box[0] < 1.3 * F.w; })[0]; if (has) return has.p;
      var g = 0.02 * F.w, box = [F.x - g, F.y - g, F.x + F.w + g, F.y + F.h + g], a = metres(m, box[0], box[3]), c = metres(m, box[2], box[1]), mb = [a[0], a[1], c[0], c[1]].map(Math.round), per = Math.max((mb[2] - mb[0]) / Math.min(1600, F.cw), 800), size = [Math.round((mb[2] - mb[0]) / per), Math.round((mb[3] - mb[1]) / per)];
      var n = { t: rd.t, box: box }, G = null; NEAR.unshift(n); NEAR.length = Math.min(NEAR.length, 4);
      var kind = typeof MRTRK !== 'undefined' && MRTRK.flagIn ? Promise.race([MRTRK.flagIn(around(m, F, 0.3)).then(function (x) { G = x; }).catch(function () {}), new Promise(function (r) { setTimeout(r, 6000); })]) : Promise.resolve();
      var pic = new Promise(function (res, rej) { var im = new Image(); im.decoding = 'async'; im.onload = function () { res(im); }; im.onerror = function () { rej(new Error('the radar close up did not load')); }; im.src = NATRAD.url('og', mb.join(','), size, rd.t); });
      n.p = Promise.all([pic, kind]).then(function (r) { var o = art({ im: r[0], t: rd.t, src: 'og' }, G || (LAST && LAST.G), mb); return o ? { cv: o.cv, kinds: o.kinds, box: box, t: rd.t } : null; }).catch(function (e) { NEAR = NEAR.filter(function (x) { return x !== n; }); console.warn('[TV] ' + e.message); return null; });
      return n.p;
    }
    /* asked for ahead of its turn, in the size of the map before it */
    function closeLoad(s) { return load().then(function (l) { if (!SIZE || !STORMZ.tv.close || !s) return; var P = plan(SIZE, s, l.m); return P && near(P.F, l.m); }).catch(function () {}); }
    function closeUp(st, s) {   // null when this ground does not reach the storm, or nothing is loaded; else a promise of the map
      if (!LAST || typeof STORMZ === 'undefined' || !STORMZ.tv.close) return null; var m = LAST.m, P = plan(st, s, m); if (!P) return null;
      var far = function () { var o = m.radar ? art(m.radar, LAST.G) : null; return o ? { cv: o.cv, kinds: o.kinds, box: [0, 0, m.W, m.H], t: m.radar.t, far: true } : null; }, late = near(P.F, m);
      return Promise.race([late, new Promise(function (r) { setTimeout(function () { r(undefined); }, 3500); })]).then(function (R) {
        var out = paintClose(st, s, m, P, R || far());
        if (R === undefined) late.then(function (N) { var h = N && out.el.isConnected && q('.nm-radar', out.el); if (!h) return; radarIn(h, P.F, N); var k = q('.nm-bars', st); if (k) k.outerHTML = barsHtml(N); });
        return out; });
    }
    /* v3.232.0: the same ground, with room for a picture of the forecast on it (STORMZ.tv.aheadPaint) and the storm's places by name, each with a light that comes on when it is in it */
    function aheadMap(st, s, spots) {
      if (!LAST || !lower48(s.la, s.lo)) return null; var m = LAST.m, proj = m.V.proj, b = STORMZ.tv.box(s, proj); if (!b || b[0] < BOX[0] || b[1] < BOX[1] || b[2] > BOX[2] || b[3] > BOX[3]) return null;
      var px = 0.08 * (b[2] - b[0]), py = 0.07 * (b[3] - b[1]), KEY = 54, F = frame(st, [b[0] - px, b[1] - py, b[2] + px, b[3] + py], KEY, 150), u = F.u, X1 = F.x + F.w, ground = '', ten = function (lo, la) { var q1 = proj(lo, la); return [q1[0] * 10, q1[1] * 10]; };
      if (F.K > 2.2) for (var r = 0; r < TILES.rows; r++) for (var c = 0; c < TILES.cols; c++) { var tx = TILES.x + c * TILES.w, ty = TILES.y + r * TILES.h; if (tx < X1 && tx + TILES.w > F.x && ty < F.y + F.h && ty + TILES.h > F.y) ground += '<img class="nm-tile" alt="" src="/geo/us-close/' + c + '-' + r + '.webp" style="' + F.pos([tx, ty, tx + TILES.w, ty + TILES.h]) + '">'; }
      var o = '<path d="' + m.landD + '" class="nm-st" style="stroke-width:' + u(1.9).toFixed(3) + '"/>', G = STORMZ.tv.ground(s.alerts.filter(function (a) { return a.w >= 3; }), ten), e = ''; if (G) Object.keys(G).forEach(function (ev) { e += G[ev].edge; });
      if (e) o += '<g transform="scale(.1)"><path d="' + e + '" fill="none" stroke="#FFD273" stroke-opacity=".75" stroke-width="' + (u(1.8) * 10).toFixed(2) + '" stroke-linecap="round"/></g>';
      spots.slice().sort(function (a, b2) { return b2.pop - a.pop; }).forEach(function (t) { var p = proj(t.lo, t.la), w = u(t.name.length * 11.4 + 34), at = [[1, 0], [-1, 0], [1, -1], [-1, -1], [1, 1], [-1, 1]].map(function (d) { return { s: d[0], y: p[1] + u(26) * d[1], b: [d[0] > 0 ? p[0] - u(10) : p[0] - w, p[1] + u(26) * d[1] - u(16), d[0] > 0 ? p[0] + w : p[0] + u(10), p[1] + u(26) * d[1] + u(16)] }; }).filter(function (d) { return F.inV(d.b[0], d.b[1], 0) && F.inV(d.b[2], d.b[3], 0) && !F.hit(d.b); })[0]; if (!at) return; F.take(at.b);
        o += '<g class="nx-spot" data-spot="' + esc(t.name) + '"><circle cx="' + F.f1(p[0]) + '" cy="' + F.f1(p[1]) + '" r="' + u(7).toFixed(2) + '" style="stroke-width:' + u(2.6).toFixed(3) + '"/>' + F.txt(p[0] + at.s * u(15), at.y + u(8), 'nm-n', 24, esc(t.name), ';text-anchor:' + (at.s > 0 ? 'start' : 'end')) + '</g>'; });
      st.innerHTML = '<div class="tv-us nat-stage nm-close" role="img" aria-label="' + esc('The forecast for ' + s.name + ', six hours at a time') + '" style="--asp:' + F.asp.toFixed(4) + '"><img class="nm-base" alt="" src="/geo/us-base.webp" style="' + F.pos(BOX) + '">' + ground + '<canvas class="nx-cv"></canvas>' + F.svg('nm-top', o) + '</div><div class="nm-key" style="height:' + KEY + 'px"><span><i class="bar" style="background:' + STORMZ.tv.aheadBar('rain') + '"></i>Rain, light to heavy</span><span><i class="bar" style="background:' + STORMZ.tv.aheadBar('snow') + '"></i>Snow, light to heavy</span>' + (e ? '<span><i class="nx-line"></i>Under a warning now</span>' : '') + '</div>';
      var cv = q('.nx-cv', st), W1 = 720; cv.width = W1; cv.height = Math.round(W1 * F.h / F.w); return { cv: cv, F: F, inv: function (x, y) { var z = metres(m, F.x + F.w * x / cv.width, F.y + F.h * y / cv.height); return HRMAP._geom.invAlbers(z[0], z[1]); } };
    }
    function barsHtml(R) { return '<span class="nm-bars">' + (!R ? '' : R.kinds ? '<i class="bar" style="background:' + css(RAIN) + '"></i>Rain<i class="bar" style="background:' + css(SNOW) + '"></i>Snow' : '<i class="bar nws"></i>Radar, light to heavy') + '</span>'; }
    function radarIn(h, F, R) { h.setAttribute('style', F.pos(R.box)); h.textContent = ''; h.appendChild(R.cv); }
    function paintClose(st, s, m, P, R) {
      SIZE = { clientWidth: st.clientWidth, clientHeight: st.clientHeight };
      var T = USNOW._t, F = P.F, D = P.D, proj = m.V.proj, u = F.u, f1 = function (n) { return n.toFixed(2); }, inV = F.inV, hit = F.hit, take = F.take, w10 = function (px) { return (u(px) * 10).toFixed(2); }, X1 = F.x + F.w;
      var txt = function (x, y, cls, px, t, more) { return '<text x="' + f1(x) + '" y="' + f1(y) + '" class="' + cls + '" style="font-size:' + u(px).toFixed(3) + 'px;stroke-width:' + u(px > 40 ? 7 : 5).toFixed(3) + 'px' + (more || '') + '">' + t + '</text>'; };
      /* the ground: the fine tiles over the wide picture, wherever the view is close enough to show the difference */
      var ground = ''; if (F.K > 2.2) for (var r = 0; r < TILES.rows; r++) for (var c = 0; c < TILES.cols; c++) { var tx = TILES.x + c * TILES.w, ty = TILES.y + r * TILES.h; if (tx < X1 && tx + TILES.w > F.x && ty < F.y + F.h && ty + TILES.h > F.y) ground += '<img class="nm-tile" alt="" src="/geo/us-close/' + c + '-' + r + '.webp" style="' + F.pos([tx, ty, tx + TILES.w, ty + TILES.h]) + '">'; }
      /* under the radar: the alerts */
      var low = '<g transform="scale(.1)" class="nm-areas">' + D.areas.slice().reverse().map(function (a) { return '<path d="' + a.d + '" fill="' + a.col + '" fill-opacity="' + (a.w >= 3 ? 0.46 : a.w === 2 ? 0.36 : 0.25) + '"/>'; }).join('') + (D.lines ? '<path d="' + D.lines + '" class="nm-cty" style="stroke-width:' + w10(1) + '"/>' : '') +
        D.areas.slice().reverse().map(function (a) { return '<path d="' + a.edge + '" fill="none" stroke="' + a.col + '" stroke-opacity="' + (a.w >= 3 ? 0.95 : 0.7) + '" stroke-width="' + w10(a.w >= 3 ? 2.6 : 1.7) + '" stroke-linejoin="round" stroke-linecap="round"/>'; }).join('') + '</g>';
      /* over it */
      var o = ['<g transform="scale(.1)"><path d="' + D.states + '" class="nm-st" style="stroke-width:' + w10(1.9) + '"/>' + D.polys.map(function (a) { return '<path d="' + a.d + '" class="nm-poly" fill="' + a.col + '" fill-opacity=".2" stroke="' + a.col + '" stroke-width="' + w10(a.w >= 3 ? 3.4 : 2.4) + '" stroke-linejoin="round"/>'; }).join('') + '</g>'], sfc = m.sfc, fi = 0;
      if (sfc) sfc.fronts.forEach(function (f) { if (f.k === 'TROF') return; var pl = T.spline(f.pts.map(function (p) { return proj(p[1], p[0]); }), 14), some = false; pl.forEach(function (p) { if (inV(p[0], p[1], 0)) { some = true; take([p[0] - u(13), p[1] - u(13), p[0] + u(13), p[1] + u(13)]).soft = true; } }); if (!some) return;
        o.push('<g class="sf-front" style="animation-delay:' + (0.3 + 0.12 * fi++).toFixed(2) + 's">' + T.frontSvg(f.k, pl, u(2.55)) + '</g>'); });
      /* the reports that are only dots: one to a spot, the rarer kind on top; a tornado is a triangle, and keeps its place */
      var rank = ['other', 'rain', 'wind', 'flood', 'snow', 'ice', 'hail'], spots = {}, dots = '', tor = '';
      D.reports.slice().sort(function (a, b) { return rank.indexOf(b.k) - rank.indexOf(a.k); }).forEach(function (e) { var p = proj(e.lo, e.la), g; if (e.k === 'other' || !inV(p[0], p[1], u(6))) return;
        if (e.k === 'tor') { g = u(13); take([p[0] - g, p[1] - g, p[0] + g, p[1] + g]); tor += '<path class="nm-tor" d="M' + f1(p[0] - g) + ',' + f1(p[1] - g * 0.8) + 'H' + f1(p[0] + g) + 'L' + f1(p[0]) + ',' + f1(p[1] + g) + 'Z" style="stroke-width:' + u(3).toFixed(3) + '"/>'; return; }
        g = Math.round(p[0] / u(15)) + ':' + Math.round(p[1] / u(15)); if (spots[g]) return; spots[g] = 1; dots += '<circle cx="' + f1(p[0]) + '" cy="' + f1(p[1]) + '" r="' + f1(u(6)) + '" fill="' + e.col + '"/>'; });
      if (dots) o.push('<g class="nm-dots" style="stroke-width:' + u(2.4).toFixed(3) + '">' + dots + '</g>'); if (tor) o.push(tor);
      /* the low's path: where it has been, and where WPC's charts take it, by day */
      var tr = D.track; if (tr && tr.past.length + tr.fut.length > 1) {
        var pp = tr.past.map(function (p) { return proj(p.lo, p.la); }), fp = [pp[pp.length - 1]].concat(tr.fut.map(function (p) { return proj(p.lo, p.la); })), line = function (a) { return a.map(function (p, i) { return (i ? 'L' : 'M') + f1(p[0]) + ',' + f1(p[1]); }).join(''); }, two = function (d, cls, px) { return '<path d="' + d + '" class="' + cls + ' un" style="stroke-width:' + u(px + 4).toFixed(3) + '"/><path d="' + d + '" class="' + cls + '" style="stroke-width:' + u(px).toFixed(3) + (cls === 'nm-fut' ? ';stroke-dasharray:' + u(13).toFixed(2) + ' ' + u(9).toFixed(2) : '') + '"/>'; };
        o.push('<g>' + (pp.length > 1 ? two(line(pp), 'nm-past', 4) : '') + (fp.length > 1 ? two(line(fp), 'nm-fut', 4) : '') + '</g>');
        if (pp.length > 1 && inV(pp[0][0], pp[0][1], u(30))) { o.push('<circle class="nm-pt" cx="' + f1(pp[0][0]) + '" cy="' + f1(pp[0][1]) + '" r="' + f1(u(6)) + '" style="stroke-width:' + u(2.4).toFixed(3) + '"/>' + txt(pp[0][0], pp[0][1] - u(13), 'nm-when', 18, esc(locDTF({ weekday: 'short', hour: 'numeric' }).format(new Date(tr.past[0].t)) + ', ' + tr.past[0].p))); take([pp[0][0] - u(62), pp[0][1] - u(32), pp[0][0] + u(62), pp[0][1] + u(8)]); }
        tr.fut.forEach(function (p, i) { var a = fp[i + 1]; if (!inV(a[0], a[1], u(20))) return; o.push('<circle class="nm-pt f" cx="' + f1(a[0]) + '" cy="' + f1(a[1]) + '" r="' + f1(u(8)) + '" style="stroke-width:' + u(2.4).toFixed(3) + '"/>' + txt(a[0], a[1] - u(15), 'nm-when f', 20, esc(p.label))); take([a[0] - u(26), a[1] - u(34), a[0] + u(26), a[1] + u(10)]); }); }
      if (sfc) { var taken = [], C = []; [['H', sfc.highs, 1], ['L', sfc.lows, -1]].forEach(function (g) { (g[1] || []).forEach(function (e) { var p = proj(e.lo, e.la); if (inV(p[0], p[1], u(48))) C.push({ k: g[0], p: e.p, x: p[0], y: p[1], s: (e.p - 1013) * g[2] }); }); });
        apart(C.sort(function (a, b) { return b.s - a.s; }), taken, u(230), u(78)).slice(0, 6).forEach(function (e, i) { take([e.x - u(36), e.y - u(40), e.x + u(36), e.y + u(44)]);
          o.push('<g class="sf-cen nm-c nm-' + e.k + '" style="animation-delay:' + (0.7 + 0.08 * i).toFixed(2) + 's;transform-origin:' + f1(e.x) + 'px ' + f1(e.y) + 'px"><circle cx="' + f1(e.x) + '" cy="' + f1(e.y) + '" r="' + f1(u(62)) + '" fill="url(#nm' + e.k + ')"/>' + txt(e.x, e.y + u(17), 'nm-hl', 72, e.k) + txt(e.x, e.y + u(41), 'nm-mb', 21, e.p) + '</g>'); }); }
      if (currentLat && lower48(+currentLat, +currentLon)) { var me = proj(+currentLon, +currentLat); if (inV(me[0], me[1], u(14))) { var hn = city(), hw = u(hn.length * 11 + 22), side = me[0] + hw < X1 ? 1 : -1; take([side > 0 ? me[0] - u(13) : me[0] - hw, me[1] - u(15), side > 0 ? me[0] + hw : me[0] + u(13), me[1] + u(15)]);
        o.push('<g class="nm-me"><circle cx="' + f1(me[0]) + '" cy="' + f1(me[1]) + '" r="' + f1(u(10)) + '" style="stroke-width:' + u(3.4).toFixed(3) + '"/><circle cx="' + f1(me[0]) + '" cy="' + f1(me[1]) + '" r="' + f1(u(3.6)) + '" class="in"/>' + txt(me[0] + side * u(17), me[1] + u(8), 'nm-home', 25, esc(hn), ';text-anchor:' + (side > 0 ? 'start' : 'end')) + '</g>'); } }
      /* cities and the reports' figures, by turns: the storm's largest city, the largest figure, its next three cities, six more figures, then the rest of each while there is room */
      var open = function (b) { return !F.used.some(function (o) { return !o.soft && b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]; }); };   // nothing there but, at most, a front
      var nc = 0, nf = 0, figs = [], town = function (e, sure) { if (nc >= 16) return; var p = proj(e.lo, e.la), t = e.tf != null, w = u(Math.max(e.name.length * 5.4, 27)), up = u(t ? 27 : 12), dn = u(27);
        var spot = function (L, clear) { return L.map(function (z) { return [u(z[0]), u(z[1])]; }).filter(function (z) { var b = [p[0] + z[0] - w, p[1] + z[1] - up, p[0] + z[0] + w, p[1] + z[1] + dn]; return inV(b[0], b[1], 0) && inV(b[2], b[3], 0) && clear([b[0] - u(6), b[1] - u(3), b[2] + u(6), b[3] + u(3)]); })[0]; };
        var by1 = [[0, 0], [30, 0], [-30, 0], [0, -26], [0, 26], [44, 18], [-44, 18], [40, -22], [-40, -22]], a = spot(by1, function (b) { return !hit(b); });
        /* v3.210.1: the storm's largest cities are never left off for want of room (Seattle was, on the first day of this map): over a front if they must, or a little farther out */
        if (!a && sure) { a = spot(by1, open) || spot([[70, 0], [-70, 0], [0, -50], [0, 50], [70, 30], [-70, 30], [70, -34], [-70, -34], [0, -76], [0, 76], [105, 0], [-105, 0]], open); }
        if (!a) return;
        var x = p[0] + a[0], y = p[1] + a[1]; take([x - w, y - up, x + w, y + dn]); nc++; o.push('<g class="nm-city">' + (t ? txt(x, y + u(3), 'nm-t', 37, Math.round(e.tf) + '\u00B0', ';fill:' + tcol(Math.round(e.tf))) : '<circle class="nm-spot" cx="' + f1(x) + '" cy="' + f1(y - u(3)) + '" r="' + f1(u(5)) + '" style="stroke-width:' + u(2.4).toFixed(3) + '"/>') + txt(x, y + u(22), 'nm-n', 19, esc(e.name)) + '</g>'); };
      var by = {}; D.reports.forEach(function (e) { if (e.v && e.u && e.v >= (LEAST[e.k] || 1e9)) (by[e.k] || (by[e.k] = [])).push(e); }); Object.keys(by).forEach(function (k) { by[k].sort(function (a, b) { return b.v - a.v; }); });
      var figure = function (e, sure) { var p = proj(e.lo, e.la), t = fig(e), w = u(t.length * 5.6 + 9), h = u(14); if (!inV(p[0], p[1], w) || figs.some(function (g) { return g[2] === e.k && Math.hypot(g[0] - p[0], g[1] - p[1]) < u(135); })) return false; var at = [[0, 0], [0, -1.6], [0, 1.6], [1, -1.2], [-1, -1.2], [1, 1.2], [-1, 1.2], [1.4, 0], [-1.4, 0], [0, -3.4], [0, 3.4], [1.6, -2.4], [-1.6, -2.4], [1.6, 2.4], [-1.6, 2.4]].map(function (d) { return [p[0] + d[0] * w, p[1] + d[1] * h]; })   /* the last six: clear of a city's label on the same spot */
          .filter(function (d) { return inV(d[0] - w, d[1] - h, 0) && inV(d[0] + w, d[1] + h, 0); }), room = function (free) { return at.filter(function (d) { return free([d[0] - w - u(3), d[1] - h - u(3), d[0] + w + u(3), d[1] + h + u(3)]); })[0]; }, z = room(function (b) { return !hit(b); }) || (sure && room(open)); if (!z) return false;
        var x = z[0], y = z[1]; take([x - w, y - h, x + w, y + h]); figs.push([p[0], p[1], e.k]); o.push('<g class="nm-fig"><rect x="' + f1(x - w) + '" y="' + f1(y - h) + '" width="' + f1(2 * w) + '" height="' + f1(2 * h) + '" rx="' + f1(u(4)) + '" fill="' + e.col + '" style="stroke-width:' + u(2.6).toFixed(3) + '"/><text x="' + f1(x) + '" y="' + f1(y + u(8)) + '" style="font-size:' + u(23).toFixed(3) + 'px">' + t + '</text></g>'); return true; };
      var some = function (n) { var L = (FIRST[D.kind] || FIRST.winter).filter(function (k) { return by[k]; }), i = 0; while (n > 0 && L.some(function (k) { return by[k].length; }) && i < 400) { var k = L[i++ % L.length]; while (by[k].length) if (figure(by[k].shift(), !figs.length)) { n--; break; } } };
      var mine = D.cities.filter(function (e) { return e.own; }), rest = D.cities.filter(function (e) { return !e.own; }); var big = mine.slice().sort(function (a, b) { return b.pop - a.pop; }).slice(0, 4); if (big[0]) town(big[0], true); some(1); big.slice(1).forEach(function (e) { town(e, true); }); some(6); mine.concat(rest).forEach(function (e) { if (big.indexOf(e) < 0) town(e); }); some(4); nf = figs.length;
      var glow = '<defs>' + GLOW.map(function (g) { return '<radialGradient id="nm' + g[0] + '"><stop offset="0" stop-color="' + g[1] + '" stop-opacity=".5"/><stop offset=".55" stop-color="' + g[1] + '" stop-opacity=".16"/><stop offset="1" stop-color="' + g[1] + '" stop-opacity="0"/></radialGradient>'; }).join('') + '</defs>';
      st.innerHTML = '<div class="tv-us nat-stage nm-close" role="img" aria-label="' + esc('Map of ' + s.name) + '" style="--asp:' + F.asp.toFixed(4) + '"><img class="nm-base" alt="" src="/geo/us-base.webp" style="' + F.pos(BOX) + '">' + ground + F.svg('nm-low', low) + '<div class="nm-radar"></div>' + F.svg('nm-top', glow + o.join('')) + '</div><div class="nm-key nm-rows" style="height:' + P.KEY + 'px">' + P.key + barsHtml(R) + '</div>';
      if (R) radarIn(q('.nm-radar', st), F, R);
      return { el: q('.tv-us', st), radar: R, cities: nc, figures: nf, evs: D.evs, F: F };
    }
    /* v3.220.0: watches, discussions and warnings on the same ground, the country's or gone in to one of them (fit). Each shape: { rings, or sets (many
       outlines filled as one ground: a watch's counties); c its colour; n a number to put on it; w how thick its line is; dash; bare: the line alone }.
       False where this ground does not reach (Alaska, Hawaii, Puerto Rico), so the caller can draw it another way. */
    function shapes(st, o) {
      var my = S.seq;
      return Promise.all([LAST ? Promise.resolve(LAST) : load(), REGMAP.geo()]).then(function (z) {
        if (my !== S.seq) return true; var m = z[0].m, geo = z[1], proj = m.V.proj, core = CORE, KEY = 54;
        if (!o.us) { var f = o.fit, b = [1e9, 1e9, -1e9, -1e9]; if (!lower48((f[1] + f[3]) / 2, (f[0] + f[2]) / 2)) return false;
          for (var i = 0; i <= 4; i++) for (var j = 0; j <= 4; j++) { var p = proj(f[0] + (f[2] - f[0]) * i / 4, f[1] + (f[3] - f[1]) * j / 4); b = [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])]; }
          if (b[0] < BOX[0] || b[1] < BOX[1] || b[2] > BOX[2] || b[3] > BOX[3]) return false; var px = 0.12 * (b[2] - b[0]) + 3, py = 0.12 * (b[3] - b[1]) + 3; core = [b[0] - px, b[1] - py, b[2] + px, b[3] + py]; }
        var F = frame(st, core, KEY, o.us ? 0 : 96), far = function () { var a = m.radar ? art(m.radar, z[0].G) : null; return a ? { cv: a.cv, kinds: a.kinds, box: [0, 0, m.W, m.H], t: m.radar.t } : null; };
        if (o.us) { paintShapes(st, o, m, geo, F, far()); return true; }
        var late = near(F, m); return Promise.race([late, new Promise(function (r) { setTimeout(function () { r(undefined); }, 3500); })]).then(function (R) {
          if (my !== S.seq) return true; paintShapes(st, o, m, geo, F, R || far()); if (R === undefined) late.then(function (N) { var h = N && q('.nm-radar', st); if (h && my === S.seq) radarIn(h, F, N); }); return true; });
      });
    }
    function paintShapes(st, o, m, geo, F, R) {
      var proj = m.V.proj, u = F.u, f1 = function (n) { return n.toFixed(2); }, ten = function (lo, la) { var p = proj(lo, la); return [p[0] * 10, p[1] * 10]; }, X1 = F.x + F.w, ground = '', low = '', top = [], pins = '';
      if (F.K > 2.2) for (var r = 0; r < TILES.rows; r++) for (var c = 0; c < TILES.cols; c++) { var tx = TILES.x + c * TILES.w, ty = TILES.y + r * TILES.h; if (tx < X1 && tx + TILES.w > F.x && ty < F.y + F.h && ty + TILES.h > F.y) ground += '<img class="nm-tile" alt="" src="/geo/us-close/' + c + '-' + r + '.webp" style="' + F.pos([tx, ty, tx + TILES.w, ty + TILES.h]) + '">'; }
      var ll = o.us ? null : around(m, F, 1), inV = function (sh) { return !ll || !(sh.b[2] < ll[0] || sh.b[0] > ll[2] || sh.b[3] < ll[1] || sh.b[1] > ll[3]); }, line = function (g) { return g.map(function (p, i) { var a = proj(p[0], p[1]); return (i ? 'L' : 'M') + f1(a[0]) + ',' + f1(a[1]); }).join('') + 'Z'; };
      if (!o.us && F.w < 190) low += '<g transform="scale(.1)"><path d="' + OLMAP.path(geo, geo.counties, ten, inV) + '" class="nm-cty" style="stroke-width:' + (u(1) * 10).toFixed(2) + '"/></g>';
      var over = o.us ? '<path d="' + m.landD + '" class="nm-st" style="stroke-width:' + u(1.7).toFixed(2) + '"/>' : '<g transform="scale(.1)"><path d="' + OLMAP.path(geo, geo.states, ten, inV) + '" class="nm-st" style="stroke-width:' + (u(1.9) * 10).toFixed(2) + '"/></g>';
      (o.shapes || []).forEach(function (s) {
        if (s.sets) { low += '<path d="' + s.sets.map(function (x) { return x.map(line).join(''); }).join('') + '" fill="' + s.c + '" fill-opacity=".34" stroke="' + s.c + '" stroke-opacity=".5" stroke-width="' + f1(u(1)) + '"/>'; return; }
        var d = s.rings.map(line).join(''), w = s.w || 3.4; if (!s.bare) low += '<path d="' + d + '" fill="' + s.c + '" fill-opacity="' + (o.us ? '.34' : '.2') + '"/>';
        top.push('<path class="nm-shp" d="' + d + '" fill="none" stroke="#06112B" stroke-opacity=".75" stroke-width="' + f1(u(w + 3)) + '" stroke-linejoin="round"/><path d="' + d + '" fill="none" stroke="' + s.c + '" stroke-width="' + f1(u(w)) + '" stroke-linejoin="round"' + (s.dash ? ' stroke-dasharray="' + f1(u(12)) + ' ' + f1(u(8)) + '"' : '') + '/>');
        if (s.n) { var big = s.rings.slice().sort(function (a, b) { return b.length - a.length; })[0], x = 0, y = 0, A = 0; big.forEach(function (p, i) { var a = proj(p[0], p[1]), n = big[(i + 1) % big.length], b = proj(n[0], n[1]), k = a[0] * b[1] - b[0] * a[1]; A += k; x += (a[0] + b[0]) * k; y += (a[1] + b[1]) * k; }); x /= 3 * A; y /= 3 * A;
          if (A && isFinite(x)) { var pw = u(22), ph = u(19), sk = u(5), g = 0, wide1 = Math.sqrt(Math.abs(A) / 2); if (wide1 < u(120)) { var x0 = x, y0 = y, best = null, dd, k2; for (k2 = 0; k2 < 36 && !best; k2++) { dd = u(86 + 46 * Math.floor(k2 / 12)); var an = (-150 + 30 * (k2 % 12)) * Math.PI / 180, qx = x0 + dd * Math.cos(an), qy = y0 + dd * Math.sin(an); if (F.inV(qx, qy, u(26)) && !F.hit([qx - pw, qy - ph, qx + pw, qy + ph])) best = [qx, qy]; }
            if (best) { x = best[0]; y = best[1]; pins += '<path d="M' + f1(x0) + ',' + f1(y0) + 'L' + f1(x) + ',' + f1(y) + '" stroke="#FFC83D" stroke-width="' + f1(u(3)) + '" fill="none"/><circle cx="' + f1(x0) + '" cy="' + f1(y0) + '" r="' + f1(u(4.5)) + '" fill="#FFC83D"/>'; } }   /* a number on a small area would hide it: it stands beside, with a line to it */
            while (F.hit([x - pw, y - ph, x + pw, y + ph]) && g++ < 6) y += 2.2 * ph; F.take([x - 1.2 * pw, y - 1.2 * ph, x + 1.2 * pw, y + 1.2 * ph]);
            pins += '<path class="nm-pin" d="M' + f1(x - pw + sk) + ',' + f1(y - ph) + 'H' + f1(x + pw + sk) + 'L' + f1(x + pw - sk) + ',' + f1(y + ph) + 'H' + f1(x - pw - sk) + 'Z" style="stroke-width:' + u(4).toFixed(2) + '"/><text class="nm-pn" x="' + f1(x) + '" y="' + f1(y + u(11)) + '" style="font-size:' + u(32).toFixed(2) + 'px">' + s.n + '</text>'; } } });
      if (currentLat && lower48(+currentLat, +currentLon)) { var me = proj(+currentLon, +currentLat); if (F.inV(me[0], me[1], u(14))) { var hn = city(), hw = u(hn.length * 11 + 22), sd = me[0] + hw < X1 ? 1 : -1; F.take([sd > 0 ? me[0] - u(13) : me[0] - hw, me[1] - u(15), sd > 0 ? me[0] + hw : me[0] + u(13), me[1] + u(15)]);
        pins += '<g class="nm-me"><circle cx="' + f1(me[0]) + '" cy="' + f1(me[1]) + '" r="' + f1(u(10)) + '" style="stroke-width:' + u(3.4).toFixed(3) + '"/><circle cx="' + f1(me[0]) + '" cy="' + f1(me[1]) + '" r="' + f1(u(3.6)) + '" class="in"/>' + F.txt(me[0] + sd * u(17), me[1] + u(8), 'nm-home', 25, esc(hn), ';text-anchor:' + (sd > 0 ? 'start' : 'end')) + '</g>'; } }
      /* the largest cities, where there is room */
      var ov = typeof STORMZ !== 'undefined' && STORMZ._S && STORMZ._S.base && STORMZ._S.base.ov, C = (ov && ov.cities && !o.us ? ov.cities.slice().sort(function (a, b) { return b[3] - a[3]; }) : CITY.map(function (c) { return [c[1], c[2], c[3], 1]; })), nc = 0;
      C.forEach(function (e) { if (nc >= (o.us ? 18 : 15) || (ll && (e[2] < ll[0] || e[2] > ll[2] || e[1] < ll[1] || e[1] > ll[3]))) return; var p = proj(e[2], e[1]), w = u(e[0].length * 9.6 + 14), side = p[0] + w < X1 - u(8) ? 1 : -1, b = side > 0 ? [p[0] - u(8), p[1] - u(13), p[0] + w, p[1] + u(13)] : [p[0] - w, p[1] - u(13), p[0] + u(8), p[1] + u(13)]; if (!F.inV(p[0], p[1], u(12)) || F.hit(b)) return; F.take(b); nc++;
        pins += '<g class="nm-city"><circle class="nm-spot" cx="' + f1(p[0]) + '" cy="' + f1(p[1]) + '" r="' + f1(u(4.6)) + '" style="stroke-width:' + u(2.2).toFixed(3) + '"/>' + F.txt(p[0] + side * u(11), p[1] + u(7), 'nm-n', 20, esc(e[0]), ';text-anchor:' + (side > 0 ? 'start' : 'end')) + '</g>'; });
      st.innerHTML = '<div class="tv-us nat-stage nm-close nm-shapes" role="img" aria-label="Map of the watches and discussions" style="--asp:' + F.asp.toFixed(4) + '"><img class="nm-base" alt="" src="/geo/us-base.webp" style="' + F.pos(BOX) + '">' + ground + F.svg('nm-low', low) + '<div class="nm-radar"></div>' + F.svg('nm-top', over + top.join('') + pins) + '</div>' +
        '<div class="nm-key">' + (o.key || []).map(function (k) { return '<span><i class="nm-sw" style="--c:' + k[0] + '"></i>' + esc(k[1]) + '</span>'; }).join('') + '<span class="nm-gap"></span>' + barsHtml(R) + '</div>';
      if (R) radarIn(q('.nm-radar', st), F, R);
    }
    return { load: load, draw: draw, art: art, shapes: shapes, closeUp: closeUp, ahead: aheadMap, closeLoad: closeLoad, TILES: TILES, FLOOD: FLOOD, BOX: BOX, CORE: CORE, _ramp: ramp, RAIN: RAIN, SNOW: SNOW };
  })();

  /* ---- Across the country: radar, fronts and the events the US map lists ---- */
  function segNational(st, r) {
    if (typeof USNOW === 'undefined' || !USNOW.mini) return false;
    var my = S.seq;
    return Promise.all([NATMAP.load(), typeof EVENTS !== 'undefined' ? EVENTS.load().catch(function () { return []; }) : []]).then(function (res) {
      if (my !== S.seq) return;
      var m = res[0].m, ev = (typeof EVENTS !== 'undefined' ? EVENTS.list() : res[1]) || [];
      var all = ev.filter(function (e) { return e && e.name; }), top = all.slice(0, 4), nat1 = NAT.on() ? NAT.first() : '';
      /* v3.204.0: river flood warnings are no storm (v3.203.1), but they are news: on 25 December 2026 about 140 counties were under one, most of them
         from Florida to Maine, and nothing on National said so. */
      var rv = typeof STORMZ !== 'undefined' && STORMZ.tv && STORMZ.tv.rivers ? STORMZ.tv.rivers() : null, rvRow = rv && rv.n >= 10 ? '<div class="tv-ev"><i class="nm-hatch"></i><b>Rivers in flood</b><span>Flood warnings on rivers in ' + rv.n + ' counties' + (rv.top.length ? ', most in ' + esc(andList(rv.top)) : '') + '</span></div>' : '';
      if (rvRow) top = top.slice(0, 3);
      var stories = top.map(function (e) { return { key: e.key || '', la: e.la, lo: e.lo, c: /^#2FD34F$/i.test(e.col || '') ? NATMAP.FLOOD : e.col || '#7CC0EE' }; });   // flooding's green is the radar's green here
      var room = st.clientHeight, drawn = NATMAP.draw(st, m, res[0].G, stories, !!rvRow);
      var evErr = !all.length && typeof EVENTS !== 'undefined' && EVENTS.err ? EVENTS.err() : '';   // v3.178.0: a list that did not load is not a quiet country
      lead(all.length && all[0].live && nat1 ? NAT.fix(all[0].name) + ' right now; the biggest storm: ' + nat1 : all.length ? (all.length === 1 ? 'One big weather story across the country: ' + NAT.fix(all[0].name) : all.length + ' weather stories across the country; the biggest: ' + NAT.fix(all[0].name)) : evErr ? 'The country\u2019s warnings could not be read just now' : rvRow ? 'No major storm in the country; rivers are in flood in ' + rv.n + ' counties' : 'A quiet map across the country');
      r.innerHTML = '<h2 class="tv-rail-h">Happening now</h2>' + (top.length ? top.map(function (e, i) {
        return '<div class="tv-ev"><i class="nm-no" style="--c:' + esc(stories[i].c) + '"><u>' + (i + 1) + '</u></i><b>' + esc(NAT.fix(e.name)) + '</b>' + (e.sub ? '<span>' + esc(e.sub.split(' \u00B7 ').slice(0, 2).join(' \u00B7 ')) + '</span>' : '') + '</div>'; }).join('') + rvRow : rvRow ? rvRow :   // v3.178.0: four stories, each with its two strongest alerts, fit the rail of a 16:9 screen (five with three pushed its heading and stamp off)
        '<p class="tv-quiet">' + (evErr ? esc(evErr) + ' The radar and the fronts are as the map shows them.' : 'No warnings or major storms in the country right now.') + '</p>') +
        stamp([m.radar && m.radar.t ? 'Radar ' + clock(+m.radar.t) : '', m.sfc && isFinite(m.sfc.valid) ? 'fronts from WPC, ' + clock(m.sfc.valid) : '', drawn.cities ? 'temperatures from airport reports' : ''].filter(Boolean).join(', '));
      if (Math.abs(st.clientHeight - room) > 2) NATMAP.draw(st, m, res[0].G, stories, !!rvRow);   // v3.210.0: on an upright screen the list takes room from the map, and the map was drawn for the room before it
    });
  }

  /* ════ a tornado warning: nothing else is on (v3.173.0) ════
     Why: at Purcell, Oklahoma, on 22 December 2026, with a tornado warning in force and the storm nine miles off, TV gave the warning
     twenty seconds in every minute or so. The rest was the temperature ("61°, Partly Cloudy"), a discussion over half of Oklahoma,
     future radar and the week ahead, and the warning's own screen did not say where the storm was from the place or when it would get there.
     Now a tornado warning takes the whole channel for as long as it is in force, on Local and Pro as on Storm:
     - the storm on the nearest radar's own data, sweep by sweep, all the time (Storm view's engine, STORMV.make). Two shots take turns:
       the storm, the warning and the place in one frame, looping; and close in on the storm, its rain beside its rotation;
     - how far the storm is from the place and which way, when it comes nearest on the warning's own motion, and on which side it passes;
     - the towns in its path with times, what the warning says is known (seen or on radar, hail, wind), the reports from the storm;
     - what to do, always on screen; the minutes left; and the office's own words along the foot, in place of the region's temperatures.
     No other screen, bulletin, place, ticker, narration or music comes on until it ends. When another warning takes over the storm the
     coverage goes with it. At the end it says so, for twenty seconds, with what is still in force, and the channel carries on.
     Which warning: one the place is in, else one within 10 miles of the place, else, on the Storm channel, one within 60 miles. A place
     that is near and not in it is told so, in amber, with what to have ready. The storm's spot is measured on each radar sweep (v3.176.0,
     SYNC) and drawn at that sweep's own time, so it lies on its echo; the distance and the arrival time carry it on from the newest sweep to
     now at the warning's motion. Until a sweep has placed it, it is where the warning put it, carried on the same way. The words say which. */
  var TORNADO = { id: 'tornado', title: 'Tornado Warning', show: function () { return TORN.show(); }, len: 3600 };
  var TORN = (function () {
    var NEAR = 10, REACH = 60, SHOTS = [['track', 26], ['rotation', 20]], D2R = Math.PI / 180;
    var C = { w: null, mi: 0, raw: [], all: [], lsr: [], lsrAt: 0, on: false, el: null, view: null, shot: 0, shotAt: 0, tick: null, ended: null, note: '', noteAt: 0, sig: '' };
    var SEV = { _S: { list: [], d: { warn: [], lsr: [] }, follow: null, note: '' } };
    function ready() { return typeof STORMV !== 'undefined' && STORMV.make && typeof SEVL !== 'undefined' && typeof WARNG !== 'undefined'; }
    /* v3.179.0: the other warnings that cannot wait have the channel too, where the place is in them: a severe thunderstorm, an extreme
       wind and a snow squall warning for as long as they hold; a flash flood warning for its first half hour, and all the while when its
       damage threat is considerable or it is an emergency (one can run six hours; after the half hour the flood coverage carries on in
       the rundown). Only a tornado warning is covered from outside it. Each says what it is in its own words; the engine is the tornado's. */
    var KIND = { 'Tornado Warning': { k: 'tor', ph: 'TO', a: 'tornado warning', T: 'Tornado Warning' }, 'Severe Thunderstorm Warning': { k: 'svr', ph: 'SV', a: 'severe thunderstorm warning', T: 'Severe Thunderstorm Warning' },
                 'Extreme Wind Warning': { k: 'ew', ph: 'EW', a: 'extreme wind warning', T: 'Extreme Wind Warning' }, 'Snow Squall Warning': { k: 'sq', ph: 'SQ', a: 'snow squall warning', T: 'Snow Squall Warning' },
                 'Flash Flood Warning': { k: 'ff', ph: 'FF', a: 'flash flood warning', T: 'Flash Flood Warning' } };
    var PH = {}; Object.keys(KIND).forEach(function (e) { PH[KIND[e].ph] = 1; });
    function K(w) { return KIND[(w && w.ev) || ''] || KIND['Tornado Warning']; }
    function kd(w) { return K(w).k; }
    function cur() { return C.w || (C.ended && C.ended.w) || null; }
    function tor(a) { var w = cur(); return !!w && a.event === w.ev && a.status !== 'Test'; }   // the alert that is the warning on screen
    function any(a) { return !!KIND[a.event] && a.status !== 'Test'; }
    /* miles from the place to a warning: 0 inside it, else to its nearest edge */
    function edge(w) {
      var la = +currentLat, lo = +currentLon, kx = 69.05 * Math.cos(la * D2R), best = Infinity;
      if ((w.rings || []).some(function (r) { return inRing(lo, la, r); })) return 0;
      (w.rings || []).forEach(function (r) { for (var i = 0, j = r.length - 1; i < r.length; j = i++) {
        var ax = (r[j][0] - lo) * kx, ay = (r[j][1] - la) * 69.05, bx = (r[i][0] - lo) * kx, by = (r[i][1] - la) * 69.05, dx = bx - ax, dy = by - ay, n = dx * dx + dy * dy, t = n ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / n)) : 0;
        best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy)); } });
      return best;
    }
    /* A town's point can be just outside a warning that takes in part of the town. Where the warning's own list of places names it ("Southwestern
       Norman, Newcastle, Blanchard..."), it is in the warning, and is told to take cover. */
    function listed(w) {
      var t = city().toLowerCase(); return !!t && STORMV._t.named(w).some(function (n) { var x = n.name.toLowerCase(); return x === t || (x.slice(-t.length - 1) === ' ' + t && /^(?:(?:far |extreme )?(?:north|south|east|west|central|downtown)[a-z]*|portions? of|parts? of) /.test(x)); });
    }
    /* where the storm is at a time (now): measured on the radar for the one on screen, else as its warning states it */
    function spotOf(w, t) { return (C.view && C.view.spot(w, t)) || SEVL._stormNow(w, t); }
    /* The storm from the place: how far and which way, and, when the warning gives its motion, when it is nearest, how far off and on which side. */
    function approach(w, la, lo, now) {
      var p = spotOf(w, now || Date.now()); if (!p) return null;
      var kx = 69.05 * Math.cos((la + p[1]) / 2 * D2R), x = (p[0] - lo) * kx, y = (p[1] - la) * 69.05, o = { mi: Math.hypot(x, y), dir: compass16(Math.atan2(x, y) / D2R + 360), pos: p }, m = w.mot;
      if (!m || !m.kt) return o;
      var v = m.kt * 1.15078, ux = Math.sin(m.to * D2R), uy = Math.cos(m.to * D2R), along = -(x * ux + y * uy), cx = x + along * ux, cy = y + along * uy;
      o.v = v; o.to = m.to; o.along = along; o.off = Math.hypot(cx, cy); o.side = compass8(Math.atan2(cx, cy) / D2R + 360); o.min = along / v * 60; o.past = along < -5; return o;
      /* Past only when it is well past. An update carries the figures of the message before it, so the spot is carried on 12 minutes or more; against the
         next message's own figures that came out 0.6 mile off at the median and up to 3.7 in nine of ten (18 updates, 15 to 22 December 2026; the places
         named in the words were farther off, 2.7 and 5.6). At Buna, Texas, that evening it was three miles beyond the town when the office said "over Buna". */
    }
    function compass8(d) { return ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][Math.round(((d % 360) + 360) % 360 / 45) % 8]; }
    var WORD = { N: 'north', S: 'south', E: 'east', W: 'west' };
    function longDir(c) { return c.length === 1 ? WORD[c] : c.length === 2 ? WORD[c[0]] + WORD[c[1]] : WORD[c[0]] + '-' + WORD[c[1]] + WORD[c[2]]; }
    function rankAll() {
      var now = Date.now();
      return C.all = C.raw.filter(function (w) { return KIND[w.ev] && w.end > now; }).map(function (w) { var a = approach(w, +currentLat, +currentLon); var mi = edge(w), inn = mi === 0 || (mi <= NEAR && listed(w)), k = kd(w);
          return { w: w, k: k, mi: mi, 'in': inn, tier: k === 'tor' ? (inn ? 3 : 2) : inn ? 1 : 0, rank: w.act === 'EXP' ? 5 : SEVL._rankOf(w), a: a, coming: !a || !a.past, far: a ? a.mi + (a.past ? 40 : 0) : 99 }; })
        .sort(function (a, b) { return b.tier - a.tier || b['in'] - a['in'] || (!a['in'] ? b.coming - a.coming || a.mi - b.mi : b.rank - a.rank || a.far - b.far); });   // a tornado warning first, in it or beside it
    }
    function covers(x) {   // which warnings take the channel
      if (x.k === 'tor') return x['in'] || (x.w.act !== 'EXP' && ((x.mi <= NEAR && x.coming) || (CFG.mode === 'storm' && x.mi <= REACH)));
      if (!x['in']) return false;
      if (x.k === 'ff') return /CONSIDERABLE|CATASTROPHIC/.test(x.w.fdt || '') || Date.now() - x.w.issued < 30 * MIN;
      return true;
    }
    /* The one to cover. The one on screen is kept unless the place comes under another, or a graver or much nearer one is out. */
    function pick() {   // a warning that is being let run out (EXP) is shown only where it still holds
      var ok = rankAll().filter(covers), top = ok[0] || null, cur = C.w && ok.filter(function (x) { return x.w.key === C.w.key; })[0];
      if (!cur || !top || top === cur) return top;
      if (top.tier > cur.tier || top['in'] !== cur['in'] || (top.rank > cur.rank && top.mi < cur.mi + 10) || (top.coming && !cur.coming) || (!cur['in'] && cur.mi - top.mi > 8)) return top;
      return cur;
    }
    function settle() {
      if (!S.on || !currentLat || !ready()) return;
      var was = C.w, x = CFG.seg ? null : pick(); SEV._S.list = C.all.map(function (y) { return y.w; }); SEV._S.d.warn = SEV._S.list;
      if (x) {
        C.w = x.w; C.mi = x.mi; C.hit = x['in']; C.coming = x.coming; C.ended = null;
        if (was && was.key !== x.w.key && C.on) { C.note = 'Now on the warning issued at ' + clock(x.w.issued); C.noteAt = Date.now(); C.view.open(x.w.key); }
        else if (was && C.on && x.w.sent > was.sent) { C.note = 'Warning updated at ' + clock(x.w.sent); C.noteAt = Date.now(); }
        if (!C.on) { if (S.cur !== TORNADO) go(1, false, true); } else { C.view.data(); draw(); }
      } else {
        var hit = C.hit, still = was && kd(was) !== 'tor' && C.all.some(function (y) { return y.w.key === was.key && y['in']; });   // a flood warning past its half hour holds; the rundown has it from here
        C.w = null; C.hit = false; if (was && C.on && hit && !CFG.seg && !still) end(was); else if (C.on && !C.ended) go(1);
      }
      markMode(); if (C.on) { crawl(); MUSIC.duck(true); }
    }
    /* Asked at every look at the alerts (15 seconds): the list of warnings, when one could matter here. */
    function look() {
      if (!ready() || CFG.nofresh || !currentLat) return Promise.resolve();
      var la = +currentLat, lo = +currentLon, wire = ALDESK._t && ALDESK._t.W.rows || {}, nearBy = function (ph) { return Object.keys(wire).some(function (k) { var g = wire[k].g; if (!ph[wire[k].ph] || !g) return false; var c = g.type === 'MultiPolygon' ? g.coordinates[0][0] : g.coordinates[0]; return c && Math.abs(c[0][1] - la) < 1.8 && Math.abs(c[0][0] - lo) < 2.4; }); }, close = nearBy({ TO: 1 });
      if (!C.w && !close && !S.alerts.some(any) && Date.now() - (C.at || 0) < (nearBy(PH) ? 28000 : 55000)) return Promise.resolve();
      C.at = Date.now(); reports();
      return WARNG.load(true).then(function (l) { if (l) C.raw = l; settle(); });
    }
    function reports() {
      if (!C.w && !C.on) return; if (Date.now() - C.lsrAt < MIN) return; C.lsrAt = Date.now();
      SEVL._lsr().then(function (l) { C.lsr = l; SEV._S.d.lsr = l; if (C.on) draw(); }, function () { /* the storm is still covered without them */ });
    }
    /* v3.179.0, "Heading this way": a warned storm that does not cover the place yet and is on a course for it: within 8 miles of it at
       its nearest, 2 to 90 minutes off, by the warning's own motion. It gets a screen of its own with an arrival clock, at once and
       then every minute and a quarter, until a warning covers the place (which has the channel) or the storm turns or dies. */
    function heading() {
      if (C.w) return null; var best = null;
      C.all.forEach(function (x) { var a = x.a; if (x['in'] || x.k === 'ff' || x.w.act === 'EXP' || !a || !a.v || a.past || a.off > 8 || a.min == null || a.min < 2 || a.min > 90) return; if (!best || a.min < best.a.min) best = x; });
      return best;
    }
    function headDue() {
      var x = heading(); if (!x) { C.hdKey = ''; return false; }
      if (C.hdKey !== x.w.key || Date.now() - (C.hdAt || 0) >= (CFG.fast ? 8000 : 75000)) { C.hdKey = x.w.key; C.hdAt = Date.now(); return true; }
      return false;
    }
    function tuned() {   // another channel: Storm looks farther than Local and Pro. True when a warning has this one
      if (!ready() || !C.raw.length || !pick()) { C.w = null; C.ended = null; return false; }
      settle(); return true;
    }
    function take() { return !!C.w && !CFG.seg; }
    /* the channel buttons are held only where the place is in the warning or beside it, as for a storm's other warnings */
    function lock() { return !!C.w && (C.hit || (C.mi <= NEAR && C.coming)); }

    /* ---------- the picture ---------- */
    function build() {
      if (C.el) return C.el;
      var e = document.createElement('section'); e.className = 'tor'; e.hidden = true; e.setAttribute('aria-label', 'Warning coverage');
      e.innerHTML = '<div class="tor-left" role="timer"></div><div class="tor-map"><div class="tor-stv"></div><div class="tor-note" role="status"></div></div><aside class="tor-rail"></aside><div class="tor-do" role="alert"></div>';
      q('#tvEl .tv-c').insertBefore(e, q('#tvEl .tv-crawl')); C.el = e;
      // no lightning here: over a warned storm it is hundreds of marks, on the very part that matters
      C.view = STORMV.make({ root: q('.tor-stv', e), sev: SEV, opt: { panes: 'ref', srv: true, cells: true, lsr: true, ltg: false, others: true, trk: true },
        k: function () { return $('tvEl').classList.contains('upright') ? 2.5 : 2.1; }, res: function () { return fitScale() * Math.min(window.devicePixelRatio || 1, 2); }, skip: city, frame: frame, mark: mark, link: link, place: function () { return [+currentLon, +currentLat]; }, cap: capOf, changed: function () { if (C.on && !C.ended) draw(); } });
      return e;
    }
    function fitScale() { var c = q('#tvEl .tv-c'), r = c && c.getBoundingClientRect(); return r && c.offsetWidth ? r.width / c.offsetWidth : 1; }
    /* The two shots. track: the storm, the warning and the place, as close as they all fit. rotation: the storm, 22 miles across. */
    function frame(w, pos) {
      pos = pos || [(w.b[0] + w.b[2]) / 2, (w.b[1] + w.b[3]) / 2];   // a flash flood warning names no storm: its own middle
      if (SHOTS[C.shot][0] === 'rotation') return { ctr: pos, half: 11 };
      var la = +currentLat, lo = +currentLon, m = q('.stv-pane:not([hidden]) .stv-map', C.el), asp = m && m.clientHeight ? m.clientWidth / m.clientHeight : 1.3, b = [Math.min(w.b[0], lo, pos[0]), Math.min(w.b[1], la, pos[1]), Math.max(w.b[2], lo, pos[0]), Math.max(w.b[3], la, pos[1])];
      var c = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], kx = 69.05 * Math.cos(c[1] * D2R); return { ctr: c, half: Math.max(K(w).k === 'ff' ? 30 : 9, Math.min(75, Math.max((b[2] - b[0]) / 2 * kx, (b[3] - b[1]) / 2 * 69.05 * asp) * 1.2)) };
    }
    /* On the map: the line from the storm to the place, with the miles and the minute they are for: the sweep on show, which in the loop goes back and
       forth in time. The panel beside it has the distance now. */
    function link(V, T) {
      var g = V.proj(+currentLon, +currentLat), o = '', NP = ';pointer-events:none', mi = STORMV.miles(T.pos, [+currentLon, +currentLat]); if (mi < 1.5 || !T.inV(g, -6)) return '';
      var p = V.proj(T.pos[0], T.pos[1]), mx = (p[0] + g[0]) / 2, my = (p[1] + g[1]) / 2, len = Math.hypot(p[0] - g[0], p[1] - g[1]), t = Math.round(mi) + ' mi at ' + clock(T.t).replace(/ [AP]M$/, ''), tw = t.length * 7.2 + 10, d = 'M' + p[0].toFixed(1) + ',' + p[1].toFixed(1) + 'L' + g[0].toFixed(1) + ',' + g[1].toFixed(1);
      o = '<path d="' + d + '" style="fill:none;stroke:rgba(7,11,20,.8);stroke-width:4' + NP + '"></path><path d="' + d + '" style="fill:none;stroke:#ffcf5f;stroke-width:1.8;stroke-dasharray:3 4' + NP + '"></path>';
      if (len > tw + 22 && T.inV([mx, my], -20)) { o += '<rect x="' + (mx - tw / 2).toFixed(1) + '" y="' + (my - 9).toFixed(1) + '" width="' + tw.toFixed(1) + '" height="18" rx="4" style="fill:#ffcf5f' + NP + '"></rect><text x="' + mx.toFixed(1) + '" y="' + (my + 4.6).toFixed(1) + '" style="font:800 13px Inter,system-ui,sans-serif;fill:#0b1526;text-anchor:middle' + NP + '">' + t + '</text>'; T.boxes.push([mx - tw / 2, my - 9, mx + tw / 2, my + 9]); }
      return o;
    }
    /* and the place itself, larger than any town */
    function mark(V, T) {
      var g = V.proj(+currentLon, +currentLat), o = '', name = city(), NP = ';pointer-events:none'; if (!T.inV(g, -6)) return '';
      /* its name on the side away from the storm; where there is no room there, under it (or over it), never across the storm */
      var nw = wide(name) + 18, away = T.pos && V.proj(T.pos[0], T.pos[1])[0] > g[0] + 4 ? -1 : 1, room = away > 0 ? g[0] + nw + 18 < V.w : g[0] - nw - 18 > 0;
      var nx = room ? (away > 0 ? g[0] + 13 : g[0] - 13 - nw) : Math.max(4, Math.min(V.w - nw - 4, g[0] - nw / 2)), ny = room ? g[1] - 11 : g[1] + 36 < V.h - 34 ? g[1] + 14 : g[1] - 36;
      T.boxes.push([Math.min(nx, g[0] - 11), Math.min(ny, g[1] - 11), Math.max(nx + nw, g[0] + 11), Math.max(ny + 22, g[1] + 11)]);
      return o + '<circle cx="' + g[0].toFixed(1) + '" cy="' + g[1].toFixed(1) + '" r="9.5" style="fill:rgba(255,207,95,.25);stroke:#ffcf5f;stroke-width:2.6' + NP + '"></circle><circle cx="' + g[0].toFixed(1) + '" cy="' + g[1].toFixed(1) + '" r="3.6" style="fill:#fff' + NP + '"></circle>' +
        '<rect x="' + nx.toFixed(1) + '" y="' + ny.toFixed(1) + '" width="' + nw.toFixed(1) + '" height="22" rx="4" style="fill:#ffcf5f' + NP + '"></rect><text x="' + (nx + nw / 2).toFixed(1) + '" y="' + (ny + 16.6).toFixed(1) + '" style="font:800 16px Inter,system-ui,sans-serif;fill:#0b1526;text-anchor:middle' + NP + '">' + esc(name) + '</text>';
    }
    var pen = null; function wide(t) { pen = pen || document.createElement('canvas').getContext('2d'); pen.font = '800 16px Inter,system-ui,sans-serif'; return pen.measureText(t).width; }
    function old(s) { return s < 90 ? s + ' seconds ago' : s < 5400 ? Math.round(s / 60) + ' minutes ago' : s < 172800 ? Math.round(s / 3600) + ' hours ago' : Math.round(s / 86400) + ' days ago'; }
    function capOf(el, name, f, V) {
      var last = V.frames[V.frames.length - 1], live = f && f === last, age = f ? Math.round((Date.now() - f.t) / 1000) : 0;
      var tk = !C.w || kd(C.w) === 'tor';
      el.innerHTML = '<b>' + (name === 'REF' ? 'Radar' : tk ? 'Rotation' : 'Wind') + '</b>' + (f ? '<i class="' + (live && age < 420 ? 'on' : '') + '">' + (!live ? 'Loop' : age < 420 ? 'Latest' : 'Delayed') + '</i><span>' + clock(f.t) + (live ? ', ' + old(age) : '') + '</span>' : '<span>Loading the newest sweep</span>') +
        (name === 'REF' ? '' : f && !f.mom.VEL ? '<small>No wind data in this sweep</small>' : !tk ? '<small>Green blows toward the radar, red away. The brighter, the faster.</small>' : '<small>Green blows toward the radar, red away. Side by side, they are rotation.' + (V.cells && V.pos && V.cells.some(function (c) { return (c.meso || c.tvs) && STORMV.miles(V.pos, [c.lon, c.lat]) < 14; }) ? ' A pink ring is rotation the radar has flagged.' : '') + '</small>');
    }
    function caps() { if (!C.view) return; var V = C.view._S, f = V.frames[V.idx]; qa('.stv-pane:not([hidden])', C.el).forEach(function (p) { capOf(q('.stv-cap', p), p.getAttribute('data-m'), f, V); }); }
    function qa(sel, r) { return Array.prototype.slice.call(r.querySelectorAll(sel)); }

    /* ---------- the words ---------- */
    function said(w, k) { var m = new RegExp('(?:^|\\n)\\s*' + k + '\\.\\.\\.([\\s\\S]*?)(?:\\n\\s*\\n|$)').exec(String(w.desc || '')); return m ? m[1].replace(/\s+/g, ' ').trim() : ''; }
    function times(t) { return String(t).replace(/\b(\d{1,2})(\d\d) ([AP]M)\b/g, '$1:$2 $3'); }
    function place1(w) { var m = /(?:^|\n)\s*\*?\s*(At \d{3,4} [AP]M[\s\S]*?)(?:\n\s*\n|$)/.exec(String((w || C.w).desc || '')); return m ? times(m[1].replace(/\s+/g, ' ').trim()).replace(/^(At [^,]{4,16}, )(We|The|An|A|Local|Emergency) /, function (z, a, b) { return a + b.toLowerCase() + ' '; }) : ''; }
    function kind(w) { return w.tdt === 'CATASTROPHIC' ? 'emergency' : w.tdt === 'CONSIDERABLE' ? 'pds' : (w.tags || []).some(function (t) { return /TORNADO OBSERVED/.test(t[0]); }) ? 'seen' : 'radar'; }
    function rnd(v) { return v < 1 ? 'less than a mile' : Math.round(v) === 1 ? '1 mile' : Math.round(v) + ' miles'; }
    /* the office's own latest sentence, when it puts the storm over or near this place: "At 651 PM CST, a confirmed ... tornado was located over Buna" */
    function here(w) {
      var x = /(?:^|\n)\s*\*?\s*At (\d{1,2})(\d\d) ([AP]M)[^,]*,[\s\S]{0,260}?\b(?:was|were) located\s+(over|near)\s+([\s\S]{2,60}?)(?:,|\s+moving\b|\.\s)/.exec(String(w.desc || '')); if (!x || Date.now() - w.sent > 10 * MIN) return '';
      return x[5].replace(/\s+/g, ' ').trim().toLowerCase() === city().toLowerCase() ? 'At ' + x[1] + ':' + x[2] + ' ' + x[3] + ' the Weather Service had it ' + x[4].toLowerCase() + ' ' + city() + '.' : '';
    }
    function where(w) {   // the storm from the place, in words
      if (kd(w) === 'ff') { var R = rainSaid(w); return { lab: R.fell ? 'Rain so far' : 'Flash flooding', big: R.fell ? R.fell + ' <span>in</span>' : R.going ? 'Under way' : 'Expected', of: R.fell ? 'has fallen in the warned area' + (R.more ? ', and ' + R.more + ' more is possible' : '') : 'in the warned area, by the warning\u2019s own words', eta: '<p><b>' + (R.going ? 'Flooding is under way or about to begin.' : 'Flooding is expected to begin shortly.') + '</b> Creeks, underpasses and low roads go first.</p>' }; }
      var a = approach(w, +currentLat, +currentLon), t = esc(city()), now = Date.now(), S1 = C.view && C.view.seen(w), from = (S1 ? 'Measured on the ' + clock(S1.t) + ' radar scan and carried on from there.' : 'Worked out from where the warning put it at ' + clock((w.mot && w.mot.at) || w.sent) + '.') + ' It can be a few miles off.'; if (!a) return { big: 'On the radar', of: 'This warning does not say where in it the storm is, or which way it is moving.', eta: '' };
      var own = /moving ([a-z]+(?:-[a-z]+)?) at (\d+) mph/i.exec(String(w.desc || ''));   // the office's own words for its motion, where it wrote them: it rounds them
      var o = { big: a.mi < 1.5 ? 'Here now' : rnd(a.mi) + ' <span>' + longDir(a.dir) + '</span>', long: rnd(a.mi).length + longDir(a.dir).length > 14, of: (a.mi < 1.5 ? 'At or beside ' + t : 'of ' + t) + (a.v ? ', moving ' + (own ? own[1].toLowerCase() + ' at ' + own[2] : longDir(compass16(a.to)) + ' at ' + Math.round(a.v)) + ' mph' : ''), eta: '', now: a.mi < 1.5 || (a.min != null && !a.past && a.min <= 5 && a.off < 6) };   // red while it could be over the place
      var hr = here(w); if (hr && a.mi < 10 && a.along < 1) { o.now = true; o.eta = '<p><b>' + esc(hr) + '</b> It may not be clear yet. The spot here is carried on from ' + (S1 ? 'the ' + clock(S1.t) + ' radar scan' : clock((w.mot && w.mot.at) || w.sent)) + ' and can be a few miles off.</p>'; return o; }
      if (!a.v) o.eta = '<p>This warning gives no direction of travel, so no arrival time.</p>';
      else if (a.past) o.eta = C.hit ? '<p><b>It has moved past ' + t + '.</b> Stay sheltered until the warning ends.</p>' : '<p><b>It is moving away from ' + t + '.</b> Other storms may follow it.</p>';
      else if (a.along < 0.7) o.eta = '<p><b>' + (a.off < 5 ? (a.along < -1 ? 'It may not be clear of ' + t + ' yet.' : 'It may be over ' + t + ' now.') : 'It is passing about ' + rnd(a.off) + ' to the ' + a.side + ' now.') + '</b> ' + from + '</p>';
      else if (a.off > 25 || a.min > 90) o.eta = '<p>On its present course it stays more than ' + (a.off > 25 ? '25 miles' : 'an hour and a half') + ' away.</p>';
      else o.eta = '<div class="tor-eta"><span>Nearest ' + t + ' about</span><b>' + clock(now + Math.max(0, a.min) * MIN) + '</b><i>' + (a.min < 1.5 ? 'any moment' : 'in ' + Math.round(a.min) + ' minutes') + (a.off < 1.5 ? ', on a course straight for ' + t : ', passing about ' + rnd(a.off) + ' to the ' + a.side) + '</i></div><p>' + from + '</p>';
      return o;
    }
    /* what a flash flood warning says of the rain: "Between 2 and 4 inches of rain have fallen", "Additional rainfall amounts of 1 to 2 inches are possible" */
    function rainSaid(w) {
      var d = String(w.desc || '').replace(/\s+/g, ' '), a = /(?:between|up to) ([\d.]+(?: (?:and|to) [\d.]+)?) inch(?:es)? of rain (?:have|has) fallen/i.exec(d), b = /additional rainfall (?:amounts? )?of (?:up to )?([\d.]+(?: to [\d.]+)?) inch/i.exec(d), r = /expected rainfall rate[^.]*?([\d.]+(?: to [\d.]+)?) inch(?:es)? in (\d+ (?:hour|minute)s?|an hour)/i.exec(d);
      return { fell: a ? a[1].replace(' and ', ' to ') : '', more: b ? b[1] : '', rate: r ? r[1] + ' in in ' + r[2] : '', going: /flash flooding is (ongoing|already occurring)/i.test(d) };
    }
    function known(w) {
      var k = kind(w), kn = kd(w), src = said(w, 'SOURCE').replace(/\.$/, ''), hail = 0, gust = '', o = [];
      (w.tags || []).forEach(function (t) { var h = /^HAIL ([\d.]+) IN(?: · (.+))?/.exec(t[0]), g = /^WIND (.+)/.exec(t[0]); if (h) hail = [+h[1], (h[2] || '').toLowerCase()]; if (g) gust = g[1].replace(/\s*MPH/i, ' mph'); });
      var seen = (w.tags || []).some(function (t) { return /TORNADO OBSERVED/.test(t[0]); });
      if (kn === 'tor') { o.push(['Tornado', seen ? 'Confirmed' : 'Rotation on radar', src ? times(src) : seen ? 'Observed' : 'Radar indicated', seen]);
        if (w.tdt) o.push(['Damage threat', cap(w.tdt.toLowerCase()), w.tdt === 'CATASTROPHIC' ? 'The highest there is' : 'From the tornado', true]); }
      else if (kn === 'svr' || kn === 'ew') {
        if (kn === 'ew' && !gust) gust = 'Over 115 mph';
        if (gust) o.push(['Wind', gust, kn === 'ew' ? 'As in a hurricane\u2019s eyewall' : src ? times(src) : 'Gusts', kn === 'ew' || parseInt(gust, 10) >= 80]);
        if (w.sdt) o.push(['Damage threat', cap(w.sdt.toLowerCase()), w.sdt === 'DESTRUCTIVE' ? 'The highest for a thunderstorm' : 'From wind and hail', true]);
        if (/POSSIBLE/.test(w.tor || '')) o.push(['Tornado', 'Possible', 'One can form with little warning', true]);
        gust = ''; }
      else if (kn === 'sq') { o.push(['Visibility', 'Near zero', said(w, 'HAZARD') ? clip(said(w, 'HAZARD'), 70) : 'Heavy snow and blowing snow']);
        var imp = (w.tags || []).filter(function (t) { return /^IMPACT /.test(t[0]); })[0]; if (imp) o.push(['Impact', cap(imp[0].replace(/^IMPACT /, '').toLowerCase()), 'On travel', /SIGNIFICANT/.test(imp[0])]); }
      else if (kn === 'ff') { var R = rainSaid(w), det = (w.tags || []).filter(function (t) { return /^FLASH FLOOD /.test(t[0]); })[0];
        o.push(['Flash flooding', R.going ? 'Under way' : det && /OBSERVED/.test(det[0]) ? 'Observed' : 'Expected soon', src ? times(src) : det ? cap(det[0].replace(/^FLASH FLOOD /, '').toLowerCase()) : '', R.going]);
        if (w.fdt) o.push(['Damage threat', cap(w.fdt.toLowerCase()), w.fdt === 'CATASTROPHIC' ? 'The highest there is' : 'From the flooding', true]);
        if (R.fell) o.push(['Rain so far', R.fell + ' in', 'In the warned area']); if (R.more) o.push(['Still to come', R.more + ' in', 'Possible']); else if (R.rate) o.push(['Rain rate', R.rate.replace(' in in ', ' in / '), 'Expected']); }
      if (kn !== 'ff' && kn !== 'sq' && hail) o.push(['Hail', hail[0] + ' inch' + (hail[0] === 1 ? '' : 'es'), hail[1] ? 'Size of a ' + hail[1] : '']); if (gust) o.push(['Wind', gust, 'Gusts']);
      return o.map(function (x) { return '<div class="' + (x[3] ? 'hot' : '') + '"><span>' + esc(x[0]) + '</span><b>' + esc(x[1]) + '</b>' + (x[2] ? '<i>' + esc(x[2]) + '</i>' : '') + '</div>'; }).join('');
    }
    /* Where the radar's own software has a tornado signature in this storm. Scans up to 12 minutes old. */
    function signature(w) {
      var p = spotOf(w), l = (C.view && C.view._S.cells) || [], now = Date.now(), b = null; if (!p) return '';
      l.forEach(function (c) { var d = STORMV.miles(p, [c.lon, c.lat]); if (c.tvs && now - c.t < 12 * MIN && d < 12 && (!b || d < b.d)) b = { c: c, d: d }; }); if (!b) return '';
      var la = +currentLat, lo = +currentLon, x = (b.c.lon - lo) * 69.05 * Math.cos(la * D2R), y = (b.c.lat - la) * 69.05, mi = Math.hypot(x, y);
      return '<div class="hot sig"><span>Tornado signature on the radar</span><b>' + (mi < 1 ? 'At ' + esc(city()) : rnd(mi) + ' ' + longDir(compass16(Math.atan2(x, y) / D2R + 360))) + '</b><i>' + (mi < 1 ? '' : 'of ' + esc(city()) + ', ') + clock(b.c.t) + ' scan, the pink triangle</i></div>';
    }
    function near2(w) {   // the reports from this storm in the past hour and a half, a tornado first
      var p = spotOf(w), now = Date.now(); return C.lsr.filter(function (r) { return now - r.t < 90 * MIN && p && STORMV.miles(p, [r.lo, r.la]) < 25; }).sort(function (a, b) { return (b.k[1] === 'T') - (a.k[1] === 'T') || b.t - a.t; }).slice(0, 2);
    }
    /* "The tornado threat has diminished and the Tornado Warning will be allowed to expire": the office's last message (EXP), five or ten minutes before the
       end. The warning still holds, so nobody is told to come out; but the storm's distance, its arrival and "take cover now" are no longer what it says. */
    function ending() {
      var e = C.el, w = C.w, t = esc(city()), at = clock(w.end), own = String(w.desc || '').split(/\n\s*\n/)[0].replace(/\s+/g, ' ').trim(), r = q('.tor-rail', e), d = q('.tor-do', e), more = C.all.filter(function (x) { return x.w.key !== w.key && x.w.act !== 'EXP' && x.mi <= REACH && (x.k === 'tor' || x.k === kd(w)); });
      $('tvEl').classList.add('tor-near'); $('tvEl').classList.remove('tor-emer'); head(K(w).T + ' ending', 'From ' + String(w.office).replace(/^NWS /, 'the National Weather Service in ').replace(/ [A-Z]{2}$/, '')); lead('Still in force for ' + city() + ' until ' + at); fitHead();
      var h = '<div class="tor-where"><span>The warning ends at</span><b>' + at + '</b><i>' + esc(clip(own || 'The Weather Service is letting this warning run out.', 330)) + '</i></div>' + (more.length ? '<div class="tor-rep tor-more"><h3>Still out nearby</h3><p>' + more.slice(0, 3).map(function (x) { return esc(x.w.area.split(';').slice(0, 2).join(' and ').replace(/, [A-Z]{2}/g, '')) + ', ' + rnd(x.mi) + ' away, until ' + clock(x.w.end); }).join('; ') + '</p></div>' : '');
      var a = '<h2>Stay sheltered</h2><ul><li><b>Until ' + at + '</b>The warning still holds. Stay where you are until it ends.</li><li><b>After that</b>' + (kd(w) === 'ff' ? 'Water stays over roads after the rain. Do not drive into it.' : kd(w) === 'sq' ? 'Roads can be icy behind a squall. Slow down on bridges and ramps.' : 'Hail, wind or flooding can go on. Look at the other alerts first.') + '</li><li><b>If ' + t + ' is warned again</b>This screen will say so at once.</li></ul>';
      if (r._h !== h) { r.innerHTML = h; r._h = h; } if (d._h !== a) { d.innerHTML = a; d._h = a; } left(); note();
    }
    function draw() {
      var e = C.el, w = C.w; if (!e || !C.on || !w) return; if (w.act === 'EXP') { ending(); return; }
      var k = kind(w), kn = kd(w), inIt = C.hit, t = esc(city()), W = where(w), pt = kn === 'ff' ? [] : C.view.pathTowns(w).filter(function (x) { return x.name !== city(); }), rep = near2(w), more = C.all.filter(function (x) { return x.w.key !== w.key && x.mi <= REACH && (x.k === 'tor' || x.k === kn); });
      var emer = kn === 'tor' ? k === 'emergency' : kn === 'ff' && w.fdt === 'CATASTROPHIC', inW = kn === 'ff' ? STORMV._t.named(w).map(function (n) { return n.name; }).filter(function (n) { return n.toLowerCase() !== city().toLowerCase(); }).slice(0, 6) : [];
      $('tvEl').classList.toggle('tor-near', !inIt); $('tvEl').classList.toggle('tor-emer', emer); $('tvEl').setAttribute('data-cover', kn); TORNADO.title = K(w).T;
      head(kn === 'tor' ? (emer ? 'Tornado Emergency' : 'Tornado Warning') : kn === 'ff' && emer ? 'Flash Flood Emergency' : K(w).T, 'Until ' + clock(w.end) + ', from ' + String(w.office).replace(/^NWS /, 'the National Weather Service in ').replace(/ [A-Z]{2}$/, ''));
      lead(inIt ? city() + (C.mi === 0 ? ' is in this warning' : ' is named in this warning') + (kn === 'tor' ? (k === 'pds' ? '. This is a particularly dangerous situation' : '') : kn === 'svr' ? (w.sdt === 'DESTRUCTIVE' ? '. This is a destructive storm' : /POSSIBLE/.test(w.tor || '') ? '. A tornado is possible' : '') : kn === 'ff' && w.fdt === 'CONSIDERABLE' ? '. Damage could be considerable' : '') : city() + ' is not in this warning. Its edge is ' + rnd(C.mi) + ' away');
      fitHead();
      var html = '<div class="tor-where' + (W.now ? ' now' : '') + '"><span>' + (W.lab || (kn === 'sq' ? 'The squall is' : 'The storm is')) + '</span><b class="' + (W.long ? 'long' : '') + '">' + W.big + '</b><i>' + W.of + '</i>' + W.eta + '</div><div class="tor-known">' + known(w) + (kn === 'tor' || kn === 'svr' ? signature(w) : '') + '</div>' +
        (inW.length ? '<div class="tor-path"><h3>Also in the warning</h3><ol>' + inW.map(function (n) { return '<li><b>' + esc(n) + '</b></li>'; }).join('') + '</ol></div>' : '') +
        (pt.length ? '<div class="tor-path"><h3>In its path</h3><ol>' + pt.map(function (x) { return '<li><b>' + esc(x.name) + '</b><span>' + (x.eta <= 1 ? 'Now' : clock(Date.now() + x.eta * MIN)) + '</span></li>'; }).join('') + '</ol></div>' : '') +
        (rep.length ? '<div class="tor-rep"><h3>Reported from this storm</h3>' + rep.map(function (r) { return '<p><b style="color:' + r.k[2] + '">' + esc(cap(String(r.text).toLowerCase())) + (r.mag ? ', ' + esc(String(r.mag)) + ' ' + esc(String(r.unit).toLowerCase()) : '') + '</b> ' + esc(r.city) + ', ' + clock(r.t) + '</p>'; }).join('') + '</div>' : '') +
        (more.length ? '<div class="tor-rep tor-more"><h3>' + (kn !== 'tor' ? 'Also warned nearby' : more.length === 1 ? 'Another tornado warning' : more.length + ' more tornado warnings') + '</h3><p>' + more.slice(0, 2).map(function (x) { return (kn !== 'tor' ? esc(K(x.w).T.replace(/ Warning$/, '')) + ': ' : '') + esc(x.w.area.split(';').slice(0, 2).join(' and ').replace(/, [A-Z]{2}/g, '')) + ', ' + (x['in'] ? 'here too' : rnd(x.mi) + ' away') + ', until ' + clock(x.w.end); }).join('; ') + '</p></div>' : '');
      var c = q('#tvEl .tv-c'), size = c.offsetHeight < 1250 && c.offsetWidth > 1500 ? 'low' : c.offsetHeight > 2100 ? 'tall' : ''; if (e.getAttribute('data-size') !== size) { e.setAttribute('data-size', size); q('.tor-rail', e)._h = ''; }
      var r = q('.tor-rail', e), was = html + r.clientWidth + 'x' + r.clientHeight; if (r._h !== was) { r.innerHTML = html; r._h = was; trim(r); }   // drawn again when its room changes too
      var HOW = { svr: '<h2>Get inside now</h2><ul><li><b>Indoors</b>An inside room on the lowest floor, away from windows.</li><li><b>' + (w.sdt === 'DESTRUCTIVE' ? 'Mobile home' : 'Outside') + '</b>' + (w.sdt === 'DESTRUCTIVE' ? 'Leave it for a sturdy building. Wind this strong can roll it.' : 'Get into a sturdy building. Trees and hail are the danger.') + '</li><li><b>' + (/POSSIBLE/.test(w.tor || '') ? 'A tornado is possible' : 'Driving') + '</b>' + (/POSSIBLE/.test(w.tor || '') ? 'Be ready to take cover in seconds if one is warned.' : 'Pull off away from trees and wires. Stay in the car in hail.') + '</li></ul>',
        ew: '<h2>Take cover now</h2><ul><li><b>Indoors</b>Treat this as a tornado: lowest floor, a small inside room, no windows.</li><li><b>Mobile home</b>Leave it. Get to a sturdy building or shelter at once.</li><li><b>Driving or outside</b>Get to the nearest sturdy building now.</li></ul>',
        sq: '<h2>Slow down now</h2><ul><li><b>Driving</b>Slow down, lights on, leave room. The road can vanish in seconds.</li><li><b>On the highway</b>Do not stop in a travel lane. Exit if you can.</li><li><b>Not on the road yet</b>Wait. A squall is usually past within half an hour.</li></ul>',
        ff: '<h2>Stay out of the water</h2><ul><li><b>Driving</b>Turn around. Do not drive into water over a road.</li><li><b>Low ground</b>Move to higher ground if water is rising near you.</li><li><b>At night</b>Flooded roads are hard to see. Most flood deaths are in vehicles.</li></ul>' };
      var how = inIt && HOW[kn] ? HOW[kn] : inIt ? '<h2>Take cover now</h2><ul><li><b>Indoors</b>Lowest floor, a small inside room, away from windows. Cover your head.</li><li><b>Mobile home</b>Leave it. Get to a sturdy building or shelter at once.</li><li><b>Driving or outside</b>Get to the nearest sturdy building. Do not shelter under a bridge.</li></ul>'
        : '<h2>Be ready</h2><ul><li><b>Now</b>Decide where you will shelter: lowest floor, a small inside room, no windows.</li><li><b>Mobile home</b>Go to a sturdy building now, before a warning.</li><li><b>If ' + t + ' is warned</b>Take cover at once. This screen will say so.</li></ul>';
      var d = q('.tor-do', e); if (d._h !== how) { d.innerHTML = how; d._h = how; }
      left(); note();
    }
    function trim(r) {   // on a wide, low screen the list gives up its last towns, then the other warnings, before anything is cut
      var full = function () { return r.scrollHeight > r.clientHeight + 1; }, li;
      while (full() && (li = qa('.tor-path li', r)).length > 4) li[li.length - 1].remove();
      var mo = q('.tor-more', r); if (mo && full()) mo.remove(); while (full() && (li = qa('.tor-path li', r)).length > 2) li[li.length - 1].remove();
      ['.tor-where p', '.tor-rep:not(.tor-more)', '.tor-path'].forEach(function (s) { var x = q(s, r); if (x && full()) x.remove(); });
    }
    function left() {
      var e = q('.tor-left', C.el), w = C.w; if (!e || !w) return; var s = Math.max(0, Math.round((w.end - Date.now()) / 1000)), m = Math.ceil(s / 60);
      var h = '<b>' + (m >= 60 ? Math.floor(m / 60) + ':' + ('0' + m % 60).slice(-2) : m) + '</b><span>' + (m >= 60 ? 'hours' : m === 1 ? 'minute' : 'minutes') + '<br>left</span>'; if (e._h !== h) { e.innerHTML = h; e._h = h; }
    }
    function note() { var n = q('.tor-note', C.el), on = C.note && Date.now() - C.noteAt < 25000; n.textContent = on ? C.note : ''; n.classList.toggle('on', !!on); }
    function strip() {   // the foot of the screen: the office's own words, then whatever else is in force
      var A = K(cur()).a;
      if (C.ended) return { k: cap(A) + ' over', html: ['The ' + A + ' for ' + city() + ' is over, as of ' + clock(C.ended.at)].concat(S.alerts.filter(function (a) { return !tor(a); }).map(function (a) { return a.event + ' ' + until(a); })).map(function (x) { return '<span class="tv-ci">' + esc(x) + '</span>'; }).join('') };   // v3.173.1: said here too, so the strip is never empty
      var w = C.w; if (!w) return null; if (w.act === 'EXP') return { k: cap(A) + ' ending', html: [String(w.desc || '').replace(/\s+/g, ' ').trim()].concat(S.alerts.filter(function (a) { return !tor(a); }).map(function (a) { return a.event + ' ' + until(a); })).filter(Boolean).map(function (x) { return '<span class="tv-ci">' + esc(x) + '</span>'; }).join('') };
      var p = [place1(), said(w, 'HAZARD') && 'Hazard: ' + said(w, 'HAZARD'), said(w, 'IMPACT') && 'Impact: ' + said(w, 'IMPACT')], loc = /locations (?:impacted|that will experience flash flooding)[^\n]*?include\.{0,3}\s*([\s\S]*?)\.\s*(?:\n\s*\n|$)/i.exec(String(w.desc || ''));
      if (loc) p.push('In the warning: ' + loc[1].replace(/\s+/g, ' ')); if (w.instr) p.push((C.hit ? '' : 'For anyone in the warning: ') + w.instr.replace(/\s+/g, ' ').trim());
      var also = S.alerts.filter(function (a) { return !tor(a); }).map(function (a) { return a.event + ' ' + until(a); }); if (also.length) p.push('Also in force for ' + city() + ': ' + also.join('; '));
      p = p.filter(Boolean); if (!p.length) p = [w.area]; return { k: C.hit ? cap(A) : cap(A) + ' nearby', html: p.map(function (x) { return '<span class="tv-ci">' + esc(x) + '</span>'; }).join('') };
    }

    /* ---------- running it ---------- */
    function show() {
      if (!C.w) return false; var tv = $('tvEl'); build(); C.on = true; C.ended = null; C.shot = 0; C.shotAt = Date.now(); C.el.hidden = false; C.el.classList.remove('ended'); tv.classList.add('tornado');
      head(K(C.w).T, ''); TORNADO.title = K(C.w).T; tv.setAttribute('data-cover', kd(C.w)); C.view._S.opt.panes = 'ref'; C.view.open(C.w.key); draw(); crawl(); MUSIC.duck(true); reports(); shot(0);
      clearInterval(C.tick); C.tick = setInterval(beat, 1000); return true;
    }
    function beat() {
      if (!C.on || document.hidden) return;
      if (C.w && C.w.end <= Date.now()) { settle(); return; }
      if (C.ended) return; left(); note(); caps();
      if (!S.paused && Date.now() - C.shotAt >= (CFG.fast ? 6 : SHOTS[C.shot][1]) * 1000) next(1);
      if (Math.floor(Date.now() / 1000) % 10 === 0) draw();
    }
    function shot(i) { var n = C.w && kd(C.w) === 'ff' ? 1 : SHOTS.length; C.shot = (i % n + n) % n;   /* a flood has no storm to close in on */ C.shotAt = Date.now(); var id = SHOTS[C.shot][0]; C.el.setAttribute('data-shot', id); C.view.shot(id === 'rotation' ? 'both' : 'ref', id === 'track'); caps(); }
    function next(d) { if (C.on && !C.ended) shot(C.shot + (d || 0)); }
    function end(was) {   // said, with what is still in force, before anything else comes on
      C.ended = { w: was, at: Date.now() }; C.note = ''; S.alerts = S.alerts.filter(function (a) { return !isFinite(a.ends) || a.ends > Date.now(); });   // one that ran out this minute is not still in force
      var also = S.alerts.filter(function (a) { return !tor(a) && a.status !== 'Test' && started(a) && (isWarn(a) || /^(Tornado|Severe Thunderstorm) Watch$/.test(a.event)) && !(a.ends < Date.now() + MIN); }), t = esc(city());
      $('tvEl').classList.add('tor-near'); $('tvEl').classList.remove('tor-emer'); C.el.classList.add('ended'); var on = C.all.filter(function (x) { return x.w.key === was.key; })[0], run = Date.now() >= was.end - 45000; var A = K(was).a, kn = kd(was); head(cap(A) + (on ? ' moves on' : ' over'), ''); lead('For ' + city() + ', as of ' + clock(Date.now())); q('.tor-left', C.el).innerHTML = ''; q('.tor-left', C.el)._h = '';
      var r = q('.tor-rail', C.el), d = q('.tor-do', C.el); r._h = d._h = '';
      r.innerHTML = '<div class="tor-where"><span>The ' + A + '</span><b class="long">' + (on ? 'no longer covers ' + t : run ? 'has expired' : 'was lifted') + '</b><i>' + (on ? 'It goes on ' + rnd(on.mi) + ' away, until ' + clock(on.w.end) : run ? 'It ran until ' + clock(was.end) : 'It had been due to run until ' + clock(was.end)) + '.</i></div>' +
        (also.length ? '<div class="tor-rep"><h3>Still in force here</h3>' + also.slice(0, 4).map(function (a) { return '<p><b>' + esc(a.event) + '</b> ' + esc(until(a)) + '</p>'; }).join('') + '</div>' : '');
      d.innerHTML = (kn === 'ff' ? '<h2>The water is still out</h2><ul><li><b>Roads</b>Do not drive into water over a road, warned or not.</li><li><b>Creeks and rivers</b>They can keep rising after the rain stops.</li>' : kn === 'sq' ? '<h2>Roads may be icy</h2><ul><li><b>Driving</b>A flash freeze can follow a squall. Slow down on bridges and ramps.</li><li><b>More squalls</b>Another can follow. Keep a way to hear it.</li>'
        : '<h2>Look out for damage</h2><ul><li><b>Outside</b>Stay clear of downed lines and broken trees.</li><li><b>More storms</b>Another warning can follow. Keep a way to hear it.</li>') + '<li><b>' + t + '</b>' + (also.some(isWarn) ? 'Other warnings are still in force here.' : also.length ? 'The watch is still in force here.' : 'No other warning is in force here now.') + '</li></ul>';
      crawl(); clearTimeout(S.timer); S.timer = setTimeout(function () { if (C.ended && S.cur === TORNADO) go(1); }, CFG.fast ? 6000 : 20000);
    }
    function hide() { if (!C.on) return; C.on = false; C.ended = null; clearInterval(C.tick); C.view.close(); C.el.hidden = true; $('tvEl').classList.remove('tornado', 'tor-near', 'tor-emer'); $('tvEl').removeAttribute('data-cover'); TORNADO.title = 'Tornado Warning'; crawl(); }
    return { look: look, tuned: tuned, take: take, lock: lock, show: show, hide: hide, next: next, on: function () { return C.on; }, settle: settle, strip: strip, heading: heading, headDue: headDue, why: function () { var w = cur(); return !w ? '' : C.hit ? city() + ' is inside this ' + K(w).a : 'A ' + K(w).a + ' ' + rnd(C.mi) + ' away and coming'; }, kindOf: K, rnd: rnd, longDir: longDir, known: known, latest: place1, times: times, said: said, rain: rainSaid, _C: C, _t: { approach: approach, edge: edge, pick: pick, said: said, where: where } };
  })();

  /* "Heading this way" (v3.179.0): the arrival clock, the storm and the place drawn to scale with the warning and rings 10 miles apart, and
     what the warning says the storm carries. No radar: the radar screen follows in the rundown, and this one has to be right at a glance. */
  var HEADING = { id: 'heading', title: 'Heading this way', show: segHeading, len: 18 };
  function segHeading(st, r) {
    var x = TORN.heading(); if (!x) return false;
    var w = x.w, a = x.a, K = TORN.kindOf(w), t = city(), la = +currentLat, lo = +currentLon, D2R = Math.PI / 180, now = Date.now();
    var what = K.k === 'tor' ? 'tornado-warned storm' : K.k === 'sq' ? 'snow squall' : K.k === 'ew' ? 'storm with extreme wind' : 'severe thunderstorm';
    layout('map'); head('Heading this way', K.T + ' until ' + clock(w.end) + ', for ' + String(w.area || '').split(';').slice(0, 2).join(' and ').replace(/, [A-Z]{2}/g, ''));
    lead(cap((/^[aeiou]/.test(what) ? 'an ' : 'a ') + what) + ' ' + TORN.rnd(a.mi) + ' ' + TORN.longDir(a.dir) + ' is on a course for ' + t);
    /* the picture: miles east and north of the place, north up */
    var kx = 69.05 * Math.cos(la * D2R), P = function (p) { return [(p[0] - lo) * kx, (p[1] - la) * 69.05]; }, s = P(a.pos), ux = Math.sin(a.to * D2R), uy = Math.cos(a.to * D2R), c = [s[0] + a.along * ux, s[1] + a.along * uy];
    var ring = (w.rings || []).map(function (rg) { return rg.map(P); }), xs = [0, s[0], c[0]], ys = [0, s[1], c[1]];
    var half = Math.max(12, Math.max.apply(null, xs.map(Math.abs).concat(ys.map(Math.abs))) * 1.25), W = 1000, H = 640, k = Math.min(W, H) / 2 / half, X = function (m) { return W / 2 + m[0] * k; }, Y = function (m) { return H / 2 - m[1] * k; };
    var d = function (pts) { return pts.map(function (m, i) { return (i ? 'L' : 'M') + X(m).toFixed(1) + ',' + Y(m).toFixed(1); }).join('') + 'Z'; }, o = ['<svg class="hd-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc('The storm ' + TORN.rnd(a.mi) + ' ' + TORN.longDir(a.dir) + ' of ' + t) + '">'];
    for (var m = 10; m <= half * 1.6; m += 10) o.push('<circle class="hd-ring" cx="' + W / 2 + '" cy="' + H / 2 + '" r="' + (m * k).toFixed(1) + '"></circle><text class="hd-rt" x="' + (W / 2 + m * k * 0.7071 + 6).toFixed(1) + '" y="' + (H / 2 + m * k * 0.7071 + 4).toFixed(1) + '">' + m + ' mi</text>');
    ring.forEach(function (rg) { o.push('<path class="hd-warn" style="fill:' + esc(w.col || '#FFA500') + '33;stroke:' + esc(w.col || '#FFA500') + '" d="' + d(rg) + '"></path>'); });
    var far = [s[0] + (a.along + half * 0.6) * ux, s[1] + (a.along + half * 0.6) * uy];
    o.push('<path class="hd-track" d="M' + X(s).toFixed(1) + ',' + Y(s).toFixed(1) + 'L' + X(far).toFixed(1) + ',' + Y(far).toFixed(1) + '"></path>');
    o.push('<circle class="hd-near" cx="' + X(c).toFixed(1) + '" cy="' + Y(c).toFixed(1) + '" r="7"></circle>');
    o.push('<circle class="hd-storm" cx="' + X(s).toFixed(1) + '" cy="' + Y(s).toFixed(1) + '" r="16" style="fill:' + esc(w.col || '#FFA500') + '"></circle><text class="hd-lab" x="' + X(s).toFixed(1) + '" y="' + (Y(s) - 26).toFixed(1) + '" text-anchor="middle">' + esc('Now, ' + Math.round(a.mi) + ' mi ' + a.dir) + '</text>');
    o.push('<circle class="hd-home" cx="' + W / 2 + '" cy="' + H / 2 + '" r="11"></circle><text class="hd-lab hd-here" x="' + W / 2 + '" y="' + (H / 2 + 38) + '" text-anchor="middle">' + esc(t) + '</text><text class="hd-n" x="' + (W - 34) + '" y="44" text-anchor="middle">N</text><path class="hd-n" d="M' + (W - 34) + ',52v26"></path>');
    st.innerHTML = '<div class="hd"><div class="hd-eta"><span>Nearest ' + esc(t) + ' about</span><b>' + clock(now + a.min * MIN) + '</b><i>in ' + Math.round(a.min) + ' minutes' + (a.off < 1.5 ? ', on a course straight for ' + esc(t) : ', passing about ' + TORN.rnd(a.off) + ' to the ' + a.side) + '</i></div><div class="hd-map">' + o.join('') + '</svg></div></div>';
    var hail = 0, gust = '', rows = [fact('Moving', TORN.longDir(compass16(a.to)) + ' at ' + Math.round(a.v) + ' mph', 'By the warning, as of ' + clock((w.mot && w.mot.at) || w.sent))];
    (w.tags || []).forEach(function (g) { var h = /^HAIL ([\d.]+) IN(?: \u00B7 (.+))?/.exec(g[0]), q2 = /^WIND (.+)/.exec(g[0]); if (h) hail = [+h[1], (h[2] || '').toLowerCase()]; if (q2) gust = q2[1].replace(/\s*MPH/i, ' mph'); });
    if (K.k === 'tor') rows.push(fact('Tornado', (w.tags || []).some(function (g) { return /TORNADO OBSERVED/.test(g[0]); }) ? 'Confirmed' : 'Rotation on radar', 'A warning here would take the whole channel'));
    if (gust) rows.push(fact('Wind', esc(gust), 'Gusts')); if (hail) rows.push(fact('Hail', hail[0] + ' in', hail[1] ? 'Size of a ' + hail[1] : ''));
    if (K.k === 'sq') rows.push(fact('Visibility', 'Near zero', 'In heavy snow and blowing snow'));
    r.innerHTML = rows.slice(0, 4).join('') + stamp(t + ' is not in a warning now. Storms change speed and course; the time is from this warning\u2019s own motion.');
  }

  /* ════ alerts ════ */
  function isWarn(a) { return /Warning$/.test(a.event || '') && a.status !== 'Test'; }
  function started(a) { return !isFinite(a.onset) || a.onset <= Date.now(); }
  function urgent(a) { return isWarn(a) && started(a) && /^(Tornado|Severe Thunderstorm|Extreme Wind|Flash Flood|Snow Squall|Dust Storm|Tsunami) /.test(a.event); }
  // A warning that turns every program to Storm: storm weather, under way or within 12 hours. The rest still take the screen in
  // their turn, and leave Local and Pro as they were.
  function stormWarn(a) {
    return isWarn(a) && !(a.onset > Date.now() + 12 * HOUR) &&
      !/^(Coastal Flood|Lakeshore Flood|High Surf|Red Flag|Freeze|Avalanche|Extreme Cold|Gale|Storm|Hazardous Seas|Heavy Freezing Spray|Extreme Heat|Excessive Heat|Radiological Hazard|Hazardous Materials) Warning/.test(a.event);
  }
  function nextWarn(warns) {
    var seen = S.warnSeen = S.warnSeen || {}, pool = warns.some(urgent) ? warns.filter(urgent) : warns;
    var pick = pool.reduce(function (a, b) { return (seen[b.id] || 0) < (seen[a.id] || 0) ? b : a; });   // the one shown longest ago, a new one first
    seen[pick.id] = Date.now(); return pick.id;
  }
  /* v3.172.0: looked at every 15 seconds: the wire each time, the NWS feed every half minute (ALDESK). A warning only the wire has yet takes the
     screen then and there; when the feed's copy of it comes, with the same words, it takes that one's place and is not announced again. */
  var AL = { key: '', fs: null, at: 0, mem: {}, p: null };
  function readAlerts(look) {
    if (!currentLat || !currentLon) return Promise.resolve();
    var key = (+currentLat).toFixed(4) + ',' + (+currentLon).toFixed(4); if (AL.key !== key) AL = { key: key, fs: null, at: 0, mem: {}, p: null };
    var F = AL; if (F.p) return F.p; var asked = look !== true || !F.fs || Date.now() - F.at >= 28000;
    var feed = !asked ? Promise.resolve() : netFetch('https://api.weather.gov/alerts/active?point=' + key, { headers: { Accept: 'application/geo+json' } }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (j) {
      if (!Array.isArray(j.features)) throw new Error('Incomplete alerts response'); F.fs = j.features; F.at = Date.now();
    }).catch(function (e) { if (!F.fs) throw e; console.warn('[TV] alerts: ' + e.message); });
    return F.p = Promise.all([feed, Promise.race([ALDESK.wire(), new Promise(function (r) { setTimeout(r, 2500); })])]).then(function () {
      F.p = null; if (F !== AL) return;
      var was = {}; S.alerts.filter(isWarn).forEach(function (a) { was[a.id] = 1; });
      EVT.dirty = true; S.alerts = ALDESK.over(F.fs, F.mem, currentLat, currentLon).map(function (f) { var p = f.properties || {}; return { id: ALDESK.id(p), event: p.event, headline: p.headline, ends: Date.parse(p.ends || p.expires), onset: Date.parse(p.onset || p.effective), open: !p.ends && /^Flood (Warning|Advisory)$/.test(p.event || ''), sent: Date.parse(p.sent), sev: p.severity, area: p.areaDesc, desc: p.description, inst: p.instruction, status: p.status, geom: f.geometry }; })
        .filter(function (a) { return a.event && (!isFinite(a.ends) || a.ends > Date.now()); })
        .sort(function (a, b) { return (isWarn(b) - isWarn(a)) || ((b.sev === 'Extreme') - (a.sev === 'Extreme')); });
      S.alertsAt = F.at; crawl(); TORN.look();
      var now = S.alerts.filter(isWarn), gone = S.cur === ALERT && !now.some(function (a) { return a.id === S.warnPick; });
      if (now.some(function (a) { return !was[a.id]; }) || (now.length && gone)) { if (!CFG.seg) { S.warnShown = 0; go(1, false, true); } }
      else if (!now.length && Object.keys(was).length && S.cur === ALERT && !CFG.seg) go(1);
    }).catch(function (e) { F.p = null; console.warn('[TV] alerts: ' + e.message); });
  }
  // "open": a river warning with no end. Its expiry is only when the next statement is due. One that has not started says when it does.
  function until(a) {
    var end = a.open ? 'until further notice' : isFinite(a.ends) ? 'until ' + evWhen(a.ends) : '';
    return started(a) ? end : 'from ' + evWhen(a.onset) + (end ? ' ' + end : '');
  }   // v3.156.0: "until 6 AM tomorrow", in the words used everywhere else
  var ADV = (function () {   // the advisories in force, one at a time, eight seconds each
    var L = [], i = 0, t = 0;
    function put() { var el = q('#tvEl .tv-adv'); if (!el) return; el.hidden = !L.length; if (!L.length) return; var a = L[i % L.length]; q('b', el).textContent = a.event; q('span', el).textContent = until(a) + (L.length > 1 ? ' \u00B7 ' + (i % L.length + 1) + ' of ' + L.length : ''); }
    return { set: function (list) { L = list.slice(); i = 0; clearInterval(t); t = 0; if (L.length > 1) t = setInterval(function () { i++; put(); }, 8000); put(); } };
  })();
  function crawl() {
    var el = q('#tvEl .tv-crawl'); if (!el) return;
    var warning = S.alerts.some(isWarn);
    $('tvEl').classList.toggle('warning-feed', warning); markMode(); MUSIC.duck((warning && S.cur === ALERT) || S.alerts.some(urgent) || TORN.on());
    var ts = TORN.on() && TORN.strip(); if (ts) { ADV.set([]); $('tvEl').classList.add('warning-feed', 'has-crawl'); el.classList.remove('hidden'); el.classList.add('hot'); q('.tv-crawl-k', el).textContent = ts.k; run(q('.tv-crawl-track', el), ts.html, 110); return; }
    /* v3.235.0: an advisory is told in the ticker's own bar, its name and its hours standing still at the left. It had a bar of its own above the Weather Wire, where one
       phrase ("Dense Fog Advisory until noon today") went by again and again; the two took a sixth of the screen. Warnings and watches keep theirs. */
    var soft = S.alerts.length && !S.alerts.some(function (a) { return isWarn(a) || urgent(a) || /Watch$|Emergency/.test(a.event || ''); }); ADV.set(soft ? S.alerts : []);
    if (!S.alerts.length || soft) { run(q('.tv-crawl-track', el), '', 90); el.classList.add('hidden'); el.classList.remove('hot'); q('#tvEl').classList.remove('has-crawl'); return; }
    var hot = S.alerts.some(isWarn);
    el.classList.remove('hidden'); el.classList.toggle('hot', hot); q('#tvEl').classList.add('has-crawl');
    q('.tv-crawl-k', el).textContent = S.alerts.length === 1 ? 'Alert for ' + city() : S.alerts.length + ' alerts for ' + city();
    var items = S.alerts.map(function (a) { return '<span class="tv-ci"><b>' + esc(a.event) + '</b> ' + esc(until(a)) + '</span>'; }).join('');
    run(q('.tv-crawl-track', el), items, 90);
  }
  /* ════ a warning, shown as the hazard it is for (v3.164.0) ════
     Until now every warning but a storm's own came up over the radar: a coastal flood two days out, a hard freeze, a red flag day,
     all beside an empty map. Each now has the chart that says what the warning is about, from the source that measures it. The
     words of the warning stay in the rail. Where its numbers are not to be had, the radar comes up as before. */
  var HZ = [[/^(Coastal Flood|Storm Surge|Lakeshore Flood|High Surf) /, 'water'], [/^Flood /, 'river'], [/^(High Wind|Hurricane|Typhoon|Tropical Storm|Hurricane Force Wind|Dust Storm) /, 'wind'],
    [/^(Winter Storm|Blizzard|Ice Storm|Lake Effect Snow) /, 'snow'], [/^(Extreme Cold|Wind Chill|Freeze|Hard Freeze|Frost) /, 'cold'], [/^(Extreme Heat|Excessive Heat) /, 'heat'], [/^(Red Flag|Extreme Red Flag|Fire Weather) /, 'fire']];
  function hazardOf(event) { var h = HZ.filter(function (x) { return x[0].test(event || ''); })[0]; return h ? h[1] : ''; }
  function mph(ser, v) { var u = (ser && ser.uom) || ''; return v == null ? null : /km_h/.test(u) ? v * 0.621371 : /m_s/.test(u) ? v * 2.23694 : /kn/.test(u) ? v * 1.15078 : v; }
  /* The hours a warning's chart covers: from now to six hours past its end, a day at least and five days at most. */
  function hzHours(w) {
    var now = Date.now(), end = isFinite(w.ends) && !w.open ? w.ends + 6 * HOUR : now + 48 * HOUR;
    return deskHours(Math.round(Math.max(24, Math.min(120, (end - now) / HOUR))) + 1);
  }
  function hzPeak(rows, k, low) { var b = null; rows.forEach(function (r) { if (r[k] != null && (!b || (low ? r[k] < b[k] : r[k] > b[k]))) b = r; }); return b; }
  function hzDuring(rows, w) { var a = started(w) ? 0 : w.onset - HOUR / 2, b = isFinite(w.ends) && !w.open ? w.ends : Infinity, x = rows.filter(function (r) { return r.at >= a && r.at <= b; }); return x.length ? x : rows; }
  function rnd(v) { return Math.round(v); }
  function hzStat(k, v, t) { return '<div><span>' + esc(k) + '</span><b>' + esc(v) + '</b><small>' + esc(t || '') + '</small></div>'; }
  function hzCount(rows, test) { return rows.filter(test).length; }
  function hzN(n) { return n ? n + (n === 1 ? ' hour' : ' hours') : 'None'; }
  /* One chart for all of them: lines over time, the levels that matter, and the hours of the warning shaded.
     c: { a, b, series: [{ pts: [[t, v]], c, w, dash, area }], levels: [{ v, t, c }], mark: [t, v, words], fmt, min, max, w } */
  function hzChart(c, box) {
    var W = 1160, H = Math.max(360, Math.min(1000, Math.round(W * box))), L = 92, R0 = 1130, T = 46, hrs = (c.b - c.a) / HOUR, every = hrs <= 30 ? 6 : hrs <= 60 ? 12 : 24, B = H - (every < 24 ? 88 : 58), all = [];
    c.series.forEach(function (s) { s.pts.forEach(function (p) { if (p[1] != null) all.push(p[1]); }); });
    if (all.length < 2) return '';
    var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all), span = Math.max(hi - lo, c.least || 1);
    c.levels.forEach(function (l) { if (l.must || (l.v > lo - span * 0.6 && l.v < hi + span * 0.6)) { lo = Math.min(lo, l.v - (l.must ? span * 0.08 : 0)); hi = Math.max(hi, l.v); } });
    if (hi - lo < (c.least || 0)) hi = lo + c.least;
    if (c.min != null) lo = Math.min(c.min, lo); if (c.max != null) hi = Math.min(Math.max(hi, c.top || hi), c.max);
    var step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 25, 50].filter(function (x) { return (hi - lo) / x <= 6; })[0] || 100;
    lo = Math.floor((lo - (c.mark && c.mark[3] ? span * 0.12 : 0)) / step + 1e-6) * step; hi = Math.ceil((hi + span * 0.08) / step) * step; if (c.max != null) hi = Math.min(hi, c.max); if (c.min != null) lo = Math.max(lo, c.min);
    var X = function (t) { return Math.round((L + (t - c.a) / (c.b - c.a) * (R0 - L)) * 10) / 10; }, Y = function (v) { return Math.round((B - (v - lo) / (hi - lo) * (B - T)) * 10) / 10; };
    var clampX = function (t) { return Math.max(L, Math.min(R0, X(t))); }, o = '<svg class="hz-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(c.label) + '">';
    var text = function (x, y, t, col, al, cls) { o += '<text x="' + x + '" y="' + y + '" fill="' + col + '" text-anchor="' + (al || 'middle') + '"' + (cls ? ' class="' + cls + '"' : '') + '>' + esc(t) + '</text>'; };
    var sa = clampX(Math.max(Date.now(), started(c.w) ? 0 : c.w.onset)), sb = clampX(c.w.open || !isFinite(c.w.ends) ? c.b : c.w.ends), nx = c.now && Date.now() > c.a + (c.b - c.a) * 0.04 ? X(Date.now()) : -999;
    if (sb - sa > 3) { o += '<rect x="' + sa + '" y="' + T + '" width="' + (sb - sa) + '" height="' + (B - T) + '" fill="#ED5158" opacity=".17"/>'; var from = Math.max(sa, nx + 45); if (sb - from > 230) text((from + sb) / 2, T - 14, 'Warning in effect', '#FFB3B7', 'middle', 'hz-win'); }
    for (var v = lo; v <= hi + 1e-6; v += step) { o += '<path d="M' + L + ' ' + Y(v) + 'H' + R0 + '" stroke="#365172" stroke-width="2"/>'; text(L - 14, Y(v) + 9, (c.axis || c.fmt)(+v.toFixed(2)), '#c9d9ed', 'end'); }
    var last = '';
    for (var t = Math.ceil(c.a / HOUR) * HOUR; t <= c.b; t += HOUR) {
      var h = hzHour(t); if (h % every) continue;
      o += '<path d="M' + X(t) + ' ' + T + 'V' + B + '" stroke="#294665" stroke-width="2"/>';
      if (X(t) < L + 24 || X(t) > R0 - 24) continue;
      if (every < 24) text(X(t), B + 38, clock(t).replace(':00', ''), '#eff7ff');
      var d = locDTF({ weekday: every < 24 || hrs > 110 ? 'short' : 'long' }).format(new Date(t)); if (d !== last || every === 24) text(X(t), B + (every < 24 ? 74 : 44), d, '#9ebcd8', every < 24 ? 'middle' : 'start'); last = d;
    }
    c.levels.forEach(function (l) { if (l.v < lo || l.v > hi) return;
      o += '<path d="M' + L + ' ' + Y(l.v) + 'H' + R0 + '" stroke="' + l.c + '" stroke-width="4" stroke-dasharray="14 9"/>'; });
    c.series.forEach(function (s) {
      var seg = [], flush = function () { if (seg.length > 1) { if (s.area) o += '<polygon points="' + seg[0][0] + ',' + B + ' ' + seg.map(String).join(' ') + ' ' + seg[seg.length - 1][0] + ',' + B + '" fill="' + s.c + '" opacity=".2"/>'; o += '<polyline points="' + seg.map(String).join(' ') + '" fill="none" stroke="' + s.c + '" stroke-width="' + (s.w || 6) + '" stroke-linejoin="round" stroke-linecap="round"' + (s.dash ? ' stroke-dasharray="3 12"' : '') + '/>'; } seg = []; };
      s.pts.forEach(function (p) { if (p[1] == null || p[0] < c.a || p[0] > c.b) { flush(); return; } seg.push([X(p[0]), Y(p[1])]); }); flush();
    });
    if (nx > 0) { o += '<path d="M' + nx + ' ' + T + 'V' + B + '" stroke="#e6f5ff" stroke-width="3"/>'; text(nx, T - 14, 'Now', '#e6f5ff', 'middle', 'hz-win'); }
    /* A level's name goes at the end of its line that the curves leave clearer, and under the line when another level is just above. */
    c.levels.filter(function (l) { return l.v >= lo && l.v <= hi; }).forEach(function (l, i, all) {
      var under = all.some(function (m) { return m !== l && Y(m.v) < Y(l.v) && Y(l.v) - Y(m.v) < 40; }), y = Y(l.v) + (under ? 31 : -11), wd = l.t.length * 14.5;
      var room = function (x0, x1) { var best = 1e9; c.series.forEach(function (s) { s.pts.forEach(function (p) { var x = X(p[0]); if (p[1] != null && x >= x0 && x <= x1) best = Math.min(best, Math.abs(Y(p[1]) - (y - 9))); }); }); return best; };
      var left = room(L, L + wd + 20) > room(R0 - wd - 20, R0) + 12; text(left ? L + 10 : R0 - 8, y, l.t, l.c, left ? 'start' : 'end', 'hz-lv'); });
    if (c.mark) { var mx = X(c.mark[0]), my = Y(c.mark[1]), al = mx > R0 - 150 ? 'end' : mx < L + 150 ? 'start' : 'middle', below = !!c.mark[3];
      o += '<circle cx="' + mx + '" cy="' + my + '" r="11" fill="#fff" stroke="#05172b" stroke-width="5"/>'; text(mx + (al === 'end' ? 8 : al === 'start' ? -8 : 0), below ? Math.min(B - 10, my + 46) : Math.max(T + 26, my - 24), c.mark[2], '#fff', al, 'hz-mk'); }
    return o + '</svg>';
  }
  function hzHour(t) { return +new Date(t).toLocaleString('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: tz() }); }
  function hzKey(items) { return '<div class="wx-key hz-key">' + items.map(function (x) { return wxKey(x[0], x[1]); }).join('') + '</div>'; }

  /* From the NWS forecast for the place. Each answers { stats, chart, key, note }, or null when its numbers are not there. */
  var HZF = {
    wind: function (w) {
      var g = EX.grid, rows = hzHours(w), src = hours(rows.length); if (rows.length < 12) return null;
      rows.forEach(function (r, i) { r.g = g && g.gust ? mph(g.gust, gridAt(g.gust, r.at + 1)) : null; r.s = mphOf(src[i]); });
      var top = hzPeak(hzDuring(rows, w), 'g'), st = hzPeak(hzDuring(rows, w), 's'); if (!top || top.g < 25) return null;
      return { stats: hzStat('Peak gust', rnd(top.g) + ' mph', cap(evWhen(top.at))) + hzStat('Steady wind', st ? rnd(st.s) + ' mph' : '–', st ? cap(evWhen(st.at)) : '') + hzStat('This hour', rows[0].g != null ? rnd(rows[0].g) + ' mph' : '–', 'Forecast gust'),
        chart: { label: 'Forecast wind gusts in miles per hour', fmt: String, min: 0, least: 30, series: [{ pts: rows.map(function (r) { return [r.at, r.g]; }), c: '#ffd273', area: 1 }, { pts: rows.map(function (r) { return [r.at, r.s]; }), c: '#7fd0ff', w: 4 }],
          levels: [{ v: 58, t: '58 mph: damaging', c: '#ff8f7a' }], mark: [top.at, top.g, rnd(top.g) + ' mph'] },
        key: [['#ffd273', 'Gusts, mph'], ['#7fd0ff', 'Steady wind']], note: 'National Weather Service forecast for ' + city() + '. Ridges, bridges and shorelines can be windier.' };
    },
    snow: function (w) {
      var g = EX.grid; if (!g) return null;
      var ice = /^Ice Storm/.test(w.event), rows = hzHours(w), a = Math.floor(Date.now() / HOUR) * HOUR; if (rows.length < 12) return null;
      var end = isFinite(w.ends) ? Math.max(w.ends, a + 6 * HOUR) : rows[rows.length - 1].at, amt = function (ser, x, y) { return total(ser, x, y) || 0; };
      var snow = amt(g.snow, a, end), glaze = amt(g.ice, a, end); if (ice || (snow < 0.1 && glaze >= 0.01)) ice = glaze >= 0.01; if (ice ? glaze < 0.01 : snow < 0.1) return null;
      var ser = ice ? g.ice : g.snow, sum = ice ? glaze : snow, say = function (v) { return ice ? v.toFixed(2) + ' in' : (v < 0.95 ? v.toFixed(1) : String(Math.round(v * 10) / 10)) + ' in'; }, best = null;
      for (var t = a; t + 6 * HOUR <= Math.max(end, a + 6 * HOUR); t += HOUR) { var q = amt(ser, t, t + 6 * HOUR); if (!best || q > best.v + 0.02) best = { v: q, a: t }; }
      var gust = null; if (g.gust) { rows.forEach(function (r) { r.g = mph(g.gust, gridAt(g.gust, r.at + 1)); }); gust = hzPeak(hzDuring(rows, w), 'g'); }
      return { stats: hzStat(started(w) ? 'Still to come' : ice ? 'Ice' : 'Snow', say(sum), 'By ' + evWhen(end)) + hzStat('Heaviest 6 hours', say(best.v), cap(clockSpan(best.a, best.a + 6 * HOUR))) +
          (gust && gust.g >= 20 ? hzStat('Peak gust', rnd(gust.g) + ' mph', cap(evWhen(gust.at))) : !ice && glaze >= 0.01 ? hzStat('Ice', glaze.toFixed(2) + ' in', 'On top of the snow') : hzStat('Coldest', wxDeg(hzPeak(hzDuring(rows, w), 'temp', true).temp), cap(evWhen(hzPeak(hzDuring(rows, w), 'temp', true).at)))),
        chart: { label: (ice ? 'Ice' : 'Snow') + ' adding up, in inches', fmt: function (v) { return String(v); }, axis: function (v) { return v + '″'; }, min: 0, least: ice ? 0.1 : 1, series: [{ pts: rows.map(function (r) { return [r.at, amt(ser, a, r.at)]; }), c: ice ? '#ff9bd2' : '#9adcff', area: 1 }], levels: ice ? [{ v: 0.25, t: '¼ inch: branches and lines come down', c: '#ff8f7a' }] : [] },
        key: [[ice ? '#ff9bd2' : '#9adcff', (ice ? 'Ice' : 'Snow') + ' adding up from now. The steeper the line, the harder it falls']], note: 'National Weather Service forecast for ' + city() + '. The warning covers a wider area, where amounts vary.' };
    },
    cold: function (w) {
      var frz = /Freeze|Frost/.test(w.event), rows = hzHours(w), src = hours(rows.length); if (rows.length < 12) return null;
      rows.forEach(function (r, i) { var c = windChillF(r.temp, mphOf(src[i])); r.c = c == null || r.temp == null ? r.temp : Math.min(r.temp, c); });
      var d = hzDuring(rows, w), t = hzPeak(d, 'temp', true), c = hzPeak(d, 'c', true); if (!t) return null;
      var under = frz ? 32 : 0, n = hzCount(d, function (r) { return (frz ? r.temp : r.c) <= under; });
      return { stats: frz ? hzStat('Coldest', wxDeg(t.temp), cap(evWhen(t.at))) + hzStat('At or below 32°', hzN(n), 'While the warning is in effect') + hzStat('Below 28°', hzN(hzCount(d, function (r) { return r.temp < 28; })), 'A hard freeze')
                          : hzStat('Lowest wind chill', wxDeg(c.c), cap(evWhen(c.at))) + hzStat('Coldest air', wxDeg(t.temp), cap(evWhen(t.at))) + (n ? hzStat('Wind chill below 0°', hzN(n), 'While the warning is in effect') : hzStat('This hour', wxDeg(rows[0].c), 'Wind chill')),
        chart: { label: frz ? 'Forecast temperature' : 'Forecast wind chill and temperature', fmt: wxDeg, least: 12, series: (frz ? [] : [{ pts: rows.map(function (r) { return [r.at, r.c]; }), c: '#8fd8ff' }]).concat([{ pts: rows.map(function (r) { return [r.at, r.temp]; }), c: '#ffd273', w: frz ? 6 : 4 }]),
          levels: frz ? [{ v: 32, t: '32°: freezing', c: '#a7daff', must: 1 }, { v: 28, t: '28°: hard freeze', c: '#ff8f7a' }] : [{ v: 32, t: '32°: freezing', c: '#a7daff' }, { v: -19, t: 'Frostbite in 30 minutes', c: '#ff8f7a' }], mark: frz ? [t.at, t.temp, wxDeg(t.temp), 1] : [c.at, c.c, wxDeg(c.c), 1] },
        key: frz ? [['#ffd273', 'Temperature']] : [['#8fd8ff', 'Wind chill'], ['#ffd273', 'Temperature']], note: 'National Weather Service forecast for ' + city() + '. ' + (frz ? 'Low ground and open country run colder than the forecast point.' : 'Wind chill is what exposed skin feels.') };
    },
    heat: function (w) {
      var rows = hzHours(w), src = hours(rows.length); if (rows.length < 12) return null;
      rows.forEach(function (r, i) { var rh = (src[i].relativeHumidity || {}).value, h = heatIndexF(r.temp, rh); r.h = h == null ? r.temp : Math.max(h, r.temp); });
      var d = hzDuring(rows, w), t = hzPeak(d, 'temp'), h = hzPeak(d, 'h'), lo = hzPeak(d, 'temp', true); if (!h) return null;
      return { stats: hzStat('Feels like', wxDeg(h.h), cap(evWhen(h.at))) + hzStat('High', wxDeg(t.temp), cap(evWhen(t.at))) + hzStat('Coolest hour', wxDeg(lo.temp), lo.temp >= 75 ? 'Little relief at night' : cap(evWhen(lo.at))),
        chart: { label: 'Forecast heat index and temperature', fmt: wxDeg, least: 15, series: [{ pts: rows.map(function (r) { return [r.at, r.h]; }), c: '#ff8f5a', area: 1 }, { pts: rows.map(function (r) { return [r.at, r.temp]; }), c: '#ffd273', w: 4 }],
          levels: [{ v: 103, t: '103°: danger', c: '#ff8f7a' }, { v: 125, t: '125°: extreme danger', c: '#ff5f9e' }], mark: [h.at, h.h, wxDeg(h.h)] },
        key: [['#ff8f5a', 'Feels like'], ['#ffd273', 'Temperature']], note: 'National Weather Service forecast for ' + city() + ', in the shade. Full sun can feel up to 15° hotter.' };
    },
    fire: function (w) {
      var g = EX.grid, rows = hzHours(w), src = hours(rows.length); if (rows.length < 12) return null;
      rows.forEach(function (r, i) { var rh = (src[i].relativeHumidity || {}).value; r.rh = Number.isFinite(rh) ? rh : null; r.g = g && g.gust ? mph(g.gust, gridAt(g.gust, r.at + 1)) : mphOf(src[i]); });
      var d = hzDuring(rows, w), lo = hzPeak(d, 'rh', true), top = hzPeak(d, 'g'); if (!lo || !top) return null;
      return { stats: hzStat('Driest air', rnd(lo.rh) + '%', cap(evWhen(lo.at))) + hzStat(g && g.gust ? 'Peak gust' : 'Peak wind', rnd(top.g) + ' mph', cap(evWhen(top.at))) + hzStat('Below 25% humidity', hzN(hzCount(d, function (r) { return r.rh != null && r.rh < 25; })), 'While the warning is in effect'),
        chart: { label: 'Forecast humidity in percent and wind gusts in miles per hour', fmt: String, min: 0, max: 100, least: 40, series: [{ pts: rows.map(function (r) { return [r.at, r.rh]; }), c: '#7fd0ff' }, { pts: rows.map(function (r) { return [r.at, r.g]; }), c: '#ffb04f', area: 1 }], levels: [] },
        key: [['#7fd0ff', 'Humidity, %'], ['#ffb04f', (g && g.gust ? 'Gusts' : 'Wind') + ', mph']], note: 'National Weather Service forecast for ' + city() + '. Dry air and wind together are what spread a fire.' };
    },
    rain: function (w) {
      var g = EX.grid, rows = hzHours(w), a = Math.floor(Date.now() / HOUR) * HOUR; if (!g || rows.length < 12) return null;
      var end = rows[rows.length - 1].at, amt = function (x, y) { return total(g.qpf, x, y) || 0; }, sum = amt(a, end); if (sum < 0.1) return null;
      var best = null; for (var t = a; t + 6 * HOUR <= end; t += HOUR) { var q = amt(t, t + 6 * HOUR); if (!best || q > best.v + 0.01) best = { v: q, a: t }; }
      return { stats: hzStat('Rain to come', sum.toFixed(2) + ' in', 'By ' + evWhen(end)) + hzStat('Wettest 6 hours', best.v.toFixed(2) + ' in', cap(clockSpan(best.a, best.a + 6 * HOUR))) + hzStat('Next 6 hours', amt(a, a + 6 * HOUR).toFixed(2) + ' in', 'Forecast rain'),
        chart: { label: 'Rain adding up, in inches', fmt: String, axis: function (v) { return v + '″'; }, min: 0, least: 0.5, series: [{ pts: rows.map(function (r) { return [r.at, amt(a, r.at)]; }), c: '#58dfc4', area: 1 }], levels: [] },
        key: [['#58dfc4', 'Rain adding up from now']], note: 'National Weather Service forecast for ' + city() + '. Rivers can keep rising after the rain ends.' };
    }
  };
  /* The nearest NOAA tide gauge with a flood level set for it. Heights are above the average lowest tide of the day (MLLW), as tide tables
     give them; on the Great Lakes, above the lake's own datum. The gauge's flood levels come on its private datum and are moved over. */
  var TIDES = null, COOP = 'https://api.tidesandcurrents.noaa.gov';
  function tideGauge(la, lo) {
    TIDES = TIDES || getJSON(COOP + '/mdapi/prod/webapi/stations.json?type=waterlevels&expand=floodlevels').catch(function (e) { TIDES = null; throw e; });
    return TIDES.then(function (j) {
      var best = null; ((j && j.stations) || []).forEach(function (s) {
        var f = s.floodlevels || {}, minor = f.nws_minor != null ? f.nws_minor : f.nos_minor, mi = haversine(la, lo, +s.lat, +(s.lng != null ? s.lng : s.lon)); if (!isFinite(+minor) || minor == null || !(mi < 45)) return;
        if (!best || mi < best.mi) best = { id: String(s.id), name: s.name, mi: mi, lake: !!s.greatlakes, minor: +minor, mod: f.nws_moderate != null ? +f.nws_moderate : f.nos_moderate != null ? +f.nos_moderate : null, major: f.nws_major != null ? +f.nws_major : f.nos_major != null ? +f.nos_major : null }; });
      return best;
    });
  }
  function hzWater(w) {
    var now = Date.now(), end = Math.max(now + 24 * HOUR, Math.min(now + 6 * 24 * HOUR, isFinite(w.ends) ? w.ends + 6 * HOUR : now + 48 * HOUR)), surf = /Surf/.test(w.event);
    return tideGauge(+currentLat, +currentLon).then(function (g) {
      if (!g) return null;
      var ymdh = function (t) { return encodeURIComponent(new Date(t).toISOString().slice(0, 16).replace(/-/g, '').replace('T', ' ')); }, a = now - 24 * HOUR;
      var base = COOP + '/api/prod/datagetter?station=' + g.id + '&units=english&time_zone=gmt&format=json&application=NWS_Terminal&datum=';
      var hrs = Math.ceil((end - a) / HOUR), read = function (j, k) { return ((j && j[k]) || []).map(function (x) { return [Date.parse(x.t.replace(' ', 'T') + 'Z'), x.v === '' || x.v == null ? null : +x.v]; }).filter(function (p) { return isFinite(p[0]) && (p[1] == null || isFinite(p[1])); }); };
      return Promise.all([getJSON(base + (g.lake ? 'IGLD' : 'MLLW') + '&product=water_level&begin_date=' + ymdh(a) + '&range=25'),
        g.lake ? null : getJSON(base + 'MLLW&product=predictions&interval=6&begin_date=' + ymdh(a) + '&range=' + hrs),
        getJSON(COOP + '/mdapi/prod/webapi/stations/' + g.id + '/datums.json')]).then(function (r) {
        var obs = read(r[0], 'data').filter(function (p, i) { return i % 3 === 0 || p[1] == null; }), pred = read(r[1], 'predictions'), D = {}; ((r[2] && r[2].datums) || []).forEach(function (d) { D[d.name] = +d.value; });
        var zero = g.lake ? (isFinite(D.IGLD85) ? D.IGLD85 : 0) : D.MLLW, minor = g.minor - zero, last = obs.filter(function (p) { return p[1] != null; }).pop();
        if (!isFinite(minor) || !last || now - last[0] > 3 * HOUR) return null;
        var from = started(w) ? now : w.onset, hi = null; pred.forEach(function (p) { if (p[1] != null && p[0] >= from && p[0] <= (isFinite(w.ends) ? w.ends : end) && (!hi || p[1] > hi[1])) hi = p; });
        var ft = function (v) { return v.toFixed(1) + ' ft'; }, lv = [{ v: minor, t: 'Flooding begins, ' + ft(minor), c: '#ffb04f', must: 1 }];
        if (g.mod != null) lv.push({ v: g.mod - zero, t: 'Moderate flooding', c: '#ff8f7a' }); if (g.major != null) lv.push({ v: g.major - zero, t: 'Major flooding', c: '#ff5f9e' });
        var off = null, near = pred.reduce(function (x, p) { return !x || Math.abs(p[0] - last[0]) < Math.abs(x[0] - last[0]) ? p : x; }, null); if (near && near[1] != null && Math.abs(near[0] - last[0]) <= 20 * MIN) off = last[1] - near[1];
        return { stats: hzStat('Water level now', ft(last[1]), last[1] >= minor ? 'Above flood level' : ft(minor - last[1]) + ' below flood level') +
            (hi ? hzStat('Highest normal tide', ft(hi[1]), cap(evWhen(hi[0]))) : '') +
            (off != null ? hzStat('Against normal', (Math.abs(off) < 0.05 ? 'Even' : (off > 0 ? '+' : '−') + ft(Math.abs(off))), Math.abs(off) < 0.05 ? 'With the tide table' : off > 0 ? 'Higher than the tide table' : 'Lower than the tide table') : hzStat('Flooding begins', ft(minor), 'At this gauge')),
          chart: { a: a, b: end, now: 1, label: 'Water level at ' + g.name + ' in feet', fmt: ft, axis: String, least: 2, series: (pred.length ? [{ pts: pred.filter(function (p, i) { return i % 4 === 0; }), c: '#7fd0ff', w: 4 }] : []).concat([{ pts: obs, c: '#ffd273' }]), levels: lv },
          key: [['#ffd273', 'Measured, feet']].concat(pred.length ? [['#7fd0ff', 'Normal tide']] : []),
          note: 'NOAA gauge at ' + g.name + (g.mi >= 1 ? ', ' + rnd(g.mi) + ' miles away' : '') + '. ' + (g.lake ? 'Wind piles the lake up against one shore.' : surf ? 'Surf reaches farthest up the beach near high tide.' : 'The normal tide leaves out wind, waves and runoff, which is what the warning is for.') };
      });
    });
  }
  /* The gauge a river warning is about: in flood or forecast to be, on a river the warning names, the nearest of those. */
  function riverPick(gauges, w, la, lo) {
    var said = ((w.desc || '') + ' ' + (w.headline || '')).toLowerCase(), F = /^(action|minor|moderate|major)$/, wet = function (x) { return x && F.test(x.floodCategory); }, best = null;
    (gauges || []).forEach(function (g) {
      var s = g.status || {}; if (!wet(s.observed) && !wet(s.forecast)) return;
      var m = /^(.*?\b(?:River|Creek|Bayou|Fork|Brook|Branch|Run|Slough|Lake))\b/i.exec(g.name || ''), mi = haversine(la, lo, +g.latitude, +g.longitude); if (!m || said.indexOf(m[1].toLowerCase()) < 0 || !(mi < 60)) return;
      if (!best || mi < best.mi) best = { lid: g.lid, name: g.name.replace(/\s*\(.*?\)\s*$/, ''), mi: mi };
    });
    return best;
  }
  function hzRiver(w) {
    var NW = 'https://api.water.noaa.gov/nwps/v1/gauges', la = +currentLat, lo = +currentLon, now = Date.now();
    return getJSON(NW + '?bbox.xmin=' + (lo - 0.9).toFixed(2) + '&bbox.ymin=' + (la - 0.7).toFixed(2) + '&bbox.xmax=' + (lo + 0.9).toFixed(2) + '&bbox.ymax=' + (la + 0.7).toFixed(2) + '&srid=EPSG_4326').then(function (j) {
      var g = riverPick(j && j.gauges, w, la, lo); if (!g) return null;
      return Promise.all([getJSON(NW + '/' + g.lid), getJSON(NW + '/' + g.lid + '/stageflow')]).then(function (r) {
        var cat = (r[0].flood && r[0].flood.categories) || {}, lev = function (k) { var v = cat[k] && +cat[k].stage; return isFinite(v) && v > -900 ? v : null; }, a = now - 48 * HOUR;
        var read = function (o, x, y) { return ((o && /ft/.test(o.primaryUnits || '') && o.data) || []).map(function (p) { return [Date.parse(p.validTime), +p.primary]; }).filter(function (p) { return p[0] >= x && p[0] <= y && p[1] > -900; }); };
        var obs = read(r[1].observed, a, now), fc = read(r[1].forecast, now - 6 * HOUR, now + 6 * 24 * HOUR), last = obs[obs.length - 1], minor = lev('minor'); if (!last || minor == null || now - last[0] > 12 * HOUR) return null;
        if (obs.length > 200) obs = obs.filter(function (p, i) { return i % Math.ceil(obs.length / 200) === 0 || i === obs.length - 1; });
        fc = fc.filter(function (p) { return p[0] > last[0]; }); if (fc.length) fc.unshift(last);
        var crest = fc.reduce(function (x, p) { return !x || p[1] > x[1] ? p : x; }, null), day = obs.filter(function (p) { return p[0] >= last[0] - 25 * HOUR; })[0], dv = day && last[0] - day[0] > 12 * HOUR ? last[1] - day[1] : null, ft = function (v) { return v.toFixed(1) + ' ft'; };
        var lv = [{ v: minor, t: 'Flood stage, ' + ft(minor), c: '#ffb04f', must: 1 }]; if (lev('moderate') != null) lv.push({ v: lev('moderate'), t: 'Moderate flooding', c: '#ff8f7a' }); if (lev('major') != null) lv.push({ v: lev('major'), t: 'Major flooding', c: '#ff5f9e' });
        return { stats: hzStat('River now', ft(last[1]), last[1] >= minor ? ft(last[1] - minor) + ' above flood stage' : ft(minor - last[1]) + ' below flood stage') +
            (crest ? hzStat('Forecast crest', ft(crest[1]), crest === fc[0] ? 'Now, then falling' : cap(evWhen(crest[0]))) : hzStat('Flood stage', ft(minor), 'At this gauge')) +
            (dv != null ? hzStat('Past day', (Math.abs(dv) < 0.05 ? 'Steady' : (dv > 0 ? '+' : '−') + ft(Math.abs(dv))), Math.abs(dv) < 0.05 ? 'Little change' : dv > 0 ? 'Rising' : 'Falling') : ''),
          chart: { a: a, b: fc.length ? Math.max(now + 24 * HOUR, fc[fc.length - 1][0]) : now + 6 * HOUR, now: 1, label: 'River level at ' + g.name + ' in feet', fmt: ft, axis: String, least: 2, series: [{ pts: obs, c: '#ffd273' }].concat(fc.length ? [{ pts: fc, c: '#7fd0ff' }] : []), levels: lv },
          key: [['#ffd273', 'Measured, feet']].concat(fc.length ? [['#7fd0ff', 'Forecast']] : []), note: g.name + (g.mi >= 1 ? ', ' + rnd(g.mi) + ' miles from ' + city() : '') + '. National Water Prediction Service' + (fc.length ? '.' : '; no forecast is issued for this gauge right now.') };
      });
    });
  }
  function hazardFor(w) {
    var k = hazardOf(w.event); if (!k) return Promise.resolve(null);
    var go2 = k === 'water' ? hzWater(w) : k === 'river' ? hzRiver(w).catch(function () { return null; }).then(function (v) { return v || HZF.rain(w); }) :
      (EX.grid || k === 'cold' || k === 'heat' ? Promise.resolve() : waitFor(function () { return EX.grid; }, 7000).catch(function () {})).then(function () { return HZF[k](w); });
    return Promise.race([go2, new Promise(function (r) { setTimeout(function () { r(null); }, 12000); })]).catch(function (e) { console.warn('[TV] ' + w.event + ' chart: ' + e.message); return null; });
  }
  function hzDraw(st, w, h) {
    var rows = h.chart.series[0].pts, c = Object.assign({ a: rows[0][0], b: rows[rows.length - 1][0], w: w }, h.chart), el = document.createElement('section');
    el.className = 'hz'; el.innerHTML = '<div class="hz-stats">' + h.stats + '</div>' + hzKey(h.key) + '<div class="hz-chart"></div><p class="hz-note">' + esc(h.note) + '</p>';
    st.innerHTML = ''; st.appendChild(el);
    var b = q('.hz-chart', el), box = b.clientHeight / Math.max(1, b.clientWidth), svg = hzChart(c, isFinite(box) && box > 0 ? box : 0.6); b.innerHTML = svg; return !!svg;
  }
  function segAlert(st, r) {
    var ws = S.alerts.filter(isWarn), w = ws.filter(function (a) { return a.id === S.warnPick; })[0] || ws[0]; if (!w) return false;
    head(w.event, until(w) ? until(w).replace(/^until/, 'In effect until').replace(/^from/, 'In effect from') : '');
    warnRail(r, w);
    r.classList.toggle('compact', r.textContent.length > 430);
    var stormBased = typeof WARNG !== 'undefined' && WARNG.paint && /Tornado|Severe Thunderstorm|Flash Flood|Snow Squall|Extreme Wind/.test(w.event);
    // Show the warning immediately. A slow background map may only update its own segment.
    var my = S.seq;
    r.classList.remove('out'); fitHead();
    st.innerHTML = '<div class="tv-warning-summary"><strong>' + esc(w.event) + '</strong>' +
      '<p>' + esc(w.headline || w.area || city()) + '</p></div>';
    var radar = function () {
      if (my !== S.seq) return;
      var card = $('hrMap-radar');
      if (!card || typeof HRMAP === 'undefined') return;
      // Start the radar under the summary. Remove the summary once there is a frame.
      var summary = q('.tv-warning-summary', st);
      Promise.resolve().then(function () { if (my === S.seq) return segRadar(st, r); })
        .then(function () { if (my === S.seq && summary && drawn(card)) summary.remove(); })
        .catch(function (e) { console.warn('[TV] warning map: ' + e.message); });
    };
    if (!stormBased) {
      hazardFor(w).then(function (h) {
        if (my !== S.seq) return;
        if (!h || !hzDraw(st, w, h)) radar();
      });
      return;
    }
    Promise.resolve().then(function () { return WARNG.load(true); }).then(function (list) {
      if (my !== S.seq) return;
      var g = (list || []).filter(function (x) { return x.id === w.id; })[0] || (list || []).filter(function (x) { return WARNG._inside(x, +currentLon, +currentLat); })[0];
      if (!g) return radar();
      var figure = document.createElement('figure'); figure.className = 'tv-wg';
      figure.innerHTML = '<canvas width="' + WARNG.CW + '" height="' + WARNG.CH + '"></canvas>';
      WARNG.paint(figure, g);
      return waitFor(function () { return my !== S.seq || figure.hasAttribute('data-drawn'); }, 10000).then(function () {
        if (my !== S.seq) return;
        st.innerHTML = ''; st.appendChild(figure);
      });
    }).catch(radar);
  }
  /* One statement can carry several alerts: "For the Coastal Flood Advisory, until noon PST Wednesday. For the Coastal Flood
     Warning, from noon Wednesday to 3 PM PST Saturday." Under one alert's name go only its own words. */
  function clauseFor(text, event) {
    if (!event) return text;
    var name = '(?:[A-Z][a-z]+ )+(?:Warning|Watch|Advisory|Statement)', re = new RegExp('(?:^|[.;] )(?:For the |For )?(' + name + '), ?', 'g'), at = [], m;
    while ((m = re.exec(text))) at.push({ ev: m[1], a: m.index, b: re.lastIndex });
    var i = at.findIndex(function (x) { return x.ev === event; }); if (i < 0 || (at.length < 2 && !new RegExp('(^|[.;] )(For the |For )?' + event + ', ').test(text))) return text;
    var t = text.slice(at[i].b, i + 1 < at.length ? at[i + 1].a + 1 : text.length).trim(); return t ? cap(t) : text;
  }
  function alertParts(desc, event) { var B = {}; String(desc || '').split(/(?:^|\n)\s*\*\s+/).forEach(function (part) { var m = part.match(/^([A-Z][A-Z ]+?)\.\.\.([\s\S]*)$/); if (m) B[m[1].trim()] = m[2].replace(/\s+/g, ' ').trim(); }); ['WHAT', 'WHEN'].forEach(function (k) { if (B[k]) B[k] = clauseFor(B[k], event); }); return B; }
  /* Fire weather warnings name their bullets differently: what is dry and windy, and where. */
  function warnRail(r, w) {   // the warning's own words: its WHAT (or HAZARD), WHERE and WHEN bullets, and what to do
    var B = alertParts(w.desc, w.event);
    var what = B.WHAT || B.HAZARD || [B.WINDS || B.WIND, B['RELATIVE HUMIDITY'] && 'Humidity ' + B['RELATIVE HUMIDITY'].replace(/^As/, 'as')].filter(Boolean).join(' '), where = B.WHERE || (B['AFFECTED AREA'] ? w.area : ''), when = B.WHEN || B.TIMING;
    r.innerHTML = (what ? fact('What', esc(clip(what, 150))).replace('class="tv-v"', 'class="tv-v tv-p"') : '') +
      fact('Where', esc(clip(where || w.area || '', 160))).replace('class="tv-v"', 'class="tv-v tv-p"') +
      (when ? fact('When', esc(clip(when, 120))).replace('class="tv-v"', 'class="tv-v tv-p"') : '') +
      (w.inst ? '<p class="tv-warn-do">' + esc(clip(String(w.inst).replace(/\s+/g, ' '), 220)) + '</p>' : '') + stamp('Issued by the National Weather Service');
  }

  /* ════ the ticker: the region's airports, then a few big cities ════ */
  /* v3.157.0: offshore oil platforms report as K stations ("Viosca Knoll 786A", "Main Pass 140B"); they are not the region's towns */
  var OFFSHORE = /\b(Knoll|Canyon|Bank|Banks|Pass|Timbalier|Shoal|Vermilion|Cameron|Block|Platform|Buoy|Ewing|Garden|Mississippi Canyon|Eugene Island|South Marsh|Ship Shoal|Brazos|Matagorda Island|Galveston \d)\b.*\d|\d{2,}[A-Z]?\s*$/i;
  var FAR = ['KJFK', 'KORD', 'KLAX', 'KDFW', 'KATL', 'KDEN', 'KSEA', 'KMIA', 'KBOS', 'KPHX'];
  function readTicker() {
    if (typeof USNOW === 'undefined' || !USNOW._t || !currentLat) return Promise.resolve();
    var T = USNOW._t, la = +currentLat, lo = +currentLon;
    var request = S.tickRequest = {};
    var near = T.STN.filter(function (s) { return /^K/.test(s[0]) && haversine(la, lo, s[1], s[2]) < 200; }).slice(0, 12).map(function (s) { return s[0]; });
    var far = FAR.filter(function (id) { return near.indexOf(id) < 0; }).slice(0, 8);
    var ids = near.concat(far);
    return netFetch(px('https://aviationweather.gov/api/data/metar?ids=' + ids.join(',') + '&format=json'), { headers: { Accept: 'application/json' } }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (j) {
      var by = {}; (j || []).forEach(function (x) { var o = T.obsOf(x); if (o && (!by[o.id] || o.t > by[o.id].t)) by[o.id] = o; });
      /* v3.151.0: when aviationweather.gov's reports are behind (on 2026-12-16 most stations there were three hours old), a
         station's own latest observation from api.weather.gov stands in, under the name the airport report gives it */
      var late = ids.filter(function (id) { return !by[id] || Date.now() - by[id].t > 90 * MIN; }).slice(0, 12);
      return Promise.all(late.map(function (id) {
        return getJSON('https://api.weather.gov/stations/' + id + '/observations/latest', { Accept: 'application/geo+json' }).then(function (k) {
          var pr = k.properties || {}, t = Date.parse(pr.timestamp), c = pr.temperature && pr.temperature.value;
          if (c == null || !isFinite(t) || (by[id] && by[id].t >= t)) return;
          by[id] = { id: id, name: by[id] ? by[id].name : id, t: t, tf: c * 9 / 5 + 32, nwsSky: String(pr.textDescription || '').toLowerCase() };
        }, function () { /* that station stays as it was */ });
      })).then(function () {
        if (request !== S.tickRequest) return;
        S.tick = ids.map(function (id) { var o = by[id]; if (!o || !isFinite(o.t) || Date.now() - o.t > 3 * 36e5 || o.name === id || OFFSHORE.test(o.name || '')) return null;
          return { id: id, t: o.t, city: cityName(o.name), tf: o.tf, sky: o.nwsSky != null ? o.nwsSky : T.skyText(o), near: near.indexOf(id) >= 0, df: o.df == null ? null : o.df, vis: visOf(o.raw), la: o.la, lo: o.lo, dir: o.dir, kt: o.kt, wx: o.wx || '' }; }).filter(Boolean);
        S.tickAt = Date.now(); ticker();
      });
    }).catch(function (e) { ticker(); console.warn('[TV] ticker: ' + e.message); });
  }
  function visOf(raw) {   // miles, from the report as sent: "10SM", "1 1/2SM", "M1/4SM"
    var m = /\s(M|P)?(?:(\d+) )?(\d+)(?:\/(\d+))?SM\b/.exec(' ' + String(raw || '')); if (!m) return null;
    return m[4] ? (m[2] ? +m[2] : 0) + +m[3] / +m[4] : m[2] && +m[2] > 24 ? +m[3] : +m[3];   // "20 10SM" cannot be miles and a fraction
  }
  function cityName(n) {   // "Milwaukee/Mitchell Intl, WI" -> "Milwaukee"
    var s = String(n || '').split(',')[0].split('/')[0].replace(/\bInternational Falls\b/i, 'International_Falls').replace(/\b(Intl|International|Regional|Rgnl|Municipal|Muni|Airport|Arpt|Field|County|Co)\b\.?/gi, '').replace(/\s+/g, ' ').trim();
    return s.replace(/_/g, ' ').replace(/\b([A-Z])([A-Z]+)\b/g, function (m, a, b) { return a + b.toLowerCase(); }) || n;
  }
  function ticker() {
    var tr = q('#tvEl .tv-tick-track'); if (!tr) return;
    var news = LIVE.news.filter(function (n) { return Date.now() - n.t < 45 * 6e4; }), key = q('#tvEl .tv-tick-k');
    S.tick = S.tick.filter(function (o) { return Date.now() - o.t <= 3 * 36e5; });
    var section = S.tick.length && !S.tick[0].near ? 'Around the country' : 'Around the region';
    if (key) { key.textContent = news.length ? 'Just in' : 'Weather wire'; key.classList.toggle('news', !!news.length); }
    q('#tvEl .tv-tick').classList.toggle('tv-waiting', !S.tick.length && !news.length);
    if (!S.tick.length && !news.length) {
      run(tr, '', 70);
      tr.textContent = 'Waiting for current observations'; return;
    }
    var nhtml = news.map(function (n) { return '<span class="tv-ti tv-news"><b>' + esc(n.text) + '</b><i>' + esc(ago(n.t)) + '</i></span>'; }).join('') + (news.length && S.tick.length ? '<span class="tv-tg">' + section + '</span>' : '');
    if (!news.length && S.tick.length) nhtml = '<span class="tv-tg">' + section + '</span>';
    var html = nhtml + S.tick.map(function (c, i) {
      var gap = i > 0 && !c.near && S.tick[i - 1].near ? '<span class="tv-tg">Around the country</span>' : '';
      return gap + '<span class="tv-ti"><b>' + esc(c.city) + '</b><span class="tv-tt" style="color:' + tcol(c.tf) + '">' + Math.round(c.tf) + '°</span>' + (c.sky ? '<i>' + esc(c.sky) + '</i>' : '') + '</span>';
    }).join('');
    run(tr, html + localTicker(), 70);
  }
  // Both strips share one clock. Measure in the unscaled 1920px canvas, including the
  // gap at the seam. Never depend on CSS animation iteration counts or initial font metrics.
  var strips = [], motion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)');
  var stripFrame = 0, stripPage = 0;
  function advanceStrips(t) {
    stripFrame = 0;
    if (document.hidden || (motion && motion.matches)) return;
    var moving = false;
    strips.forEach(function (s) {
      if (!s.width) return;
      moving = true;
      var dt = s.last ? Math.max(0, Math.min(500, t - s.last)) : 0;
      s.last = t;
      s.x = (s.x + dt * s.speed / 1000) % s.width;
      s.el.style.transform = 'translateX(' + (-s.x).toFixed(2) + 'px)';
    });
    if (moving) stripFrame = requestAnimationFrame(advanceStrips);
  }
  function pageStrip(s) {
    // With Reduce Motion, rotate complete groups instead of moving text across the screen.
    var i = s.page, used = 40, end = i;
    while (end < s.items.length) {
      var item = s.items[end], w = s.widths[end];
      if (end > i && (used + w > s.room || item.classList.contains('tv-tg'))) break;
      used += w; end++;
    }
    s.items.forEach(function (n, j) { n.style.display = j >= i && j < end ? '' : 'none'; });
    s.page = end < s.items.length ? end : 0;
  }
  function measureStrip(s) {
    var el = s.el, row = el.firstElementChild;
    s.width = 0; s.last = 0; s.items = null;
    // A static fallback must start inside the strip even after a long crawl.
    el.style.transform = '';
    if (!row) return;
    while (el.lastElementChild !== row) el.lastElementChild.remove();
    s.room = el.parentNode.clientWidth;
    var pages = motion && motion.matches;
    el.classList.toggle('pages', !!pages);
    var items = Array.from(row.children);
    items.forEach(function (n) { n.style.display = ''; });
    if (!s.room || !row.offsetWidth) return;
    if (pages) {
      s.items = items; s.page = 0;
      s.widths = items.map(function (item) { return item.offsetWidth + parseFloat(getComputedStyle(item).marginRight || 0); });
      pageStrip(s); return;
    }
    s.width = row.offsetWidth;
    for (var i = 0; i < Math.ceil(s.room / s.width); i++) {
      var copy = row.cloneNode(true); copy.setAttribute('aria-hidden', 'true'); el.appendChild(copy);
    }
  }
  function startStrips() {
    cancelAnimationFrame(stripFrame); clearInterval(stripPage);
    stripFrame = stripPage = 0;
    if (document.hidden) return;
    if (motion && motion.matches) {
      stripPage = setInterval(function () {
        strips.forEach(function (s) { if (s.items) pageStrip(s); });
      }, 8000);
    } else if (strips.some(function (s) { return s.width; })) stripFrame = requestAnimationFrame(advanceStrips);
  }
  function resumeStrips() { strips.forEach(measureStrip); startStrips(); }
  function run(track, html, pxPerSec) {
    var s = strips.find(function (x) { return x.el === track; });
    if (!s) { s = { el: track, speed: pxPerSec }; strips.push(s); }
    if (s.html === html && (s.width || s.items || !html)) return;
    s.html = html; s.x = 0;
    track.innerHTML = html ? '<div class="tv-run">' + html + '</div>' : '';
    measureStrip(s); startStrips();
  }
  function watchStrips() {
    var ready = function () { resumeStrips(); fitHead(); };
    window.addEventListener('pageshow', ready);
    window.addEventListener('resize', ready);
    document.addEventListener('visibilitychange', ready);
    if (motion && motion.addEventListener) motion.addEventListener('change', ready);
    else if (motion && motion.addListener) motion.addListener(ready);
    if (document.fonts) {
      document.fonts.ready.then(ready);
      if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', ready);
    }
    if (typeof ResizeObserver === 'function') {
      var ro = new ResizeObserver(ready);
      ro.observe(q('#tvEl .tv-tick-run')); ro.observe(q('#tvEl .tv-crawl-run'));
    }
  }

  /* ════ staying current ════ */
  function refreshPlace() {   // the Refresh button's soft reload: observations, forecast, discussion, keeping the place
    if (!_lastLoc) return; S.loadedAt = Date.now();
    try { $('locationInput').value = _lastLoc; doFetch({ soft: true, section: 'forecast' }); } catch (e) { /* the next try is in 10 minutes */ }
  }
  function maybeReload() {
    if (TAKE.on || PAGE.up()) return;   // v3.189.0: never in the middle of a film or under the page edition   // between segments, at the top of the rundown, never under a borrowed map
    if (CFG.nofresh) return;
    if (Date.now() - S.loadedAt > 10 * MIN) refreshPlace();
    var h = new Date().getHours();
    if (Date.now() - S.started > 6 * 36e5 && h === 3) location.reload();   // a quiet reload once a night keeps a browser left on for days healthy
  }
  function checkVersion() {
    fetch('/api/health', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (j && j.version && typeof APP_VERSION !== 'undefined' && j.version !== APP_VERSION) location.reload();   // a new release: load it
    }).catch(function () { /* offline or not on the live site */ });
  }
  function awake() {
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    navigator.wakeLock.request('screen').then(function (l) { S.lock = l; }).catch(function () { /* the device said no: Auto-Lock decides */ });
  }
  function waitFor(test, ms) {
    var t0 = Date.now();
    return new Promise(function (res, rej) { (function poll() { var ok; try { ok = test(); } catch (e) { ok = false; }
      if (ok) res(ok); else if (Date.now() - t0 > ms) rej(new Error('timed out')); else setTimeout(poll, 250); })(); });
  }


  /* ════ music ════
     The owner's own songs and nothing else (v3.168.2, at his word): "Warm Rhodes Ballad" and, from v3.203.0, "In No Rush". To add a song, put
     the MP3 (192 kb/s, under 25 MB) in music/ and its name in TRACKS; nothing else changes. They play shuffled with a crossfade: every song
     once in a new order each time round, never the same one twice running, and a visit does not start with the song the last one started with.
     A song alone comes round again. A warning immediately silences both sides of the crossfade, even on iPad.
     v3.219.2: two players take turns, and an iPad lets a script start only a player that a finger has started once. The second had never been,
     so the music stopped after one song. The first tap now makes both ready (prime), the second with the next song in it. A player refused all
     the same leaves the song to the one that is playing, which takes it up at its end, without a crossfade. */
  var MUSIC = (function () {
    var TRACKS = ['/music/tv-jazz-2.mp3', '/music/in-no-rush.mp3'];
    var FADE = 4, M = { on: P.get('music') === '0' ? false : lsGet('tv_music', '1') === '1', vol: Math.max(0.05, Math.min(1, +lsGet('tv_vol', '0.55') || 0.55)), ducked: false,
      els: [], cur: 0, order: [], at: 0, started: false, fadeT: null, level: 0 };
    function el(i) {
      if (!M.els[i]) { var a = new Audio(); a.preload = 'auto'; a.volume = 0; a.addEventListener('timeupdate', function () { if (M.els[M.cur] === a && a.duration && a.duration - a.currentTime < FADE && !a._handed) { a._handed = true; next(); } });
        a.addEventListener('ended', function () { if (M.els[M.cur] !== a) return; if (a._again) play(a, take()); else if (!a._handed) next(); }); a.addEventListener('error', function () { setTimeout(function () { if (M.els[M.cur] === a && a.error) next(); }, 3000); }); M.els[i] = a; }
      return M.els[i];
    }
    function pick() {
      if (!M.order.length) {
        var L = TRACKS.slice(), i, j, t; for (i = L.length - 1; i > 0; i--) { j = Math.floor(Math.random() * (i + 1)); t = L[i]; L[i] = L[j]; L[j] = t; }
        var not = M.last || lsGet('tv_first', ''); if (L.length > 1 && L[0] === not) L.push(L.shift());
        if (!M.last) lsSet('tv_first', L[0]); M.order = L;
      }
      return M.last = M.order.shift();
    }
    function cue() { return M.next || (M.next = pick()); }   // the song that comes next
    function take() { var t = cue(); M.next = null; return t; }
    function prime() {   // inside a tap: start and stop, without a sound, each player the browser has not let us start yet
      [M.cur, 1 - M.cur].forEach(function (i) {
        var a = el(i); if (a._ok || !a.paused) return;
        if (!a.src) { a.src = i === M.cur ? take() : cue(); a._cued = i !== M.cur; }
        a._ok = true; a.muted = true; var p = a.play(); a.pause();
        if (p && p.catch) p.catch(function (e) { if (e && e.name === 'NotAllowedError') a._ok = false; });   // not an event it accepts: at the next one
      });
    }
    // iOS may ignore HTMLMediaElement.volume. Connect both decks to their own
    // gain nodes on the first gesture. Keep native playback if Web Audio is unavailable.
    function connect(a) {
      if (!M.context || M.context.state !== 'running' || a._gain) return;   // through a sleeping context there would be no sound at all
      try {
        var gain = M.context.createGain(); gain.gain.value = a._level || 0; gain.connect(M.context.destination);
        var source = M.context.createMediaElementSource(a); source.connect(gain); a._gain = gain; a.volume = 1;
      } catch (e) { /* native volume */ }
    }
    function silence() {
      M.els.forEach(function (deck) {
        clearInterval(deck._ramp); deck.muted = true; deck.pause(); deck._level = 0;
        if (deck._gain) deck._gain.gain.value = 0;
      });
    }
    function target() { return M.on && !M.ducked ? M.vol * (M.talking ? 0.22 : 1) : 0; }
    function talk(v) { v = !!v; if (v === !!M.talking) return; M.talking = v; var a = M.els[M.cur]; if (a && M.on && !M.ducked && M.started) ramp(a, target(), v ? 0.7 : 1.6); }   // under the narrator
    /* The page's one audio context, for the music's level and the narrator. A browser lets it run only from a gesture, and which events count
       differs: a mouse's pointerdown does, a finger's does not (only its pointerup, touchend or click). Until v3.168.1 TV asked on
       pointerdown and only once, so on an iPad it was refused and the narrator never spoke. unlock() now runs on every such event until sound
       is on, and again whenever the system has taken it away (a call, another app). */
    function context(user) {
      var C = window.AudioContext || window.webkitAudioContext;
      try {
        if (user && C && !M.context) { M.context = new C(); M.context.onstatechange = running; }
        if (user && M.context && M.context.state !== 'running') { if (navigator.audioSession) navigator.audioSession.type = 'playback'; M.context.resume().then(running, function () {}); }   // playback: heard with the iPad on silent, as the music is
      } catch (e) { /* no Web Audio */ }
      return M.context || null;
    }
    function running() { prompt(); if (!M.context || M.context.state !== 'running') return; var a = M.els[M.cur]; if (a && a.src) connect(a); VOICE.wake(true); VOICE.greet(); }
    function unlock() {
      if (!M.on && !VOICE.wanted()) return;
      if (!M.context || M.context.state !== 'running') context(true);
      if (!M.on) return;
      if (!M.ducked && !going()) start(true); else prime();
    }
    function going() { var a = M.els[M.cur]; return !!(M.started && a && !a.paused); }
    function back() { if (M.on && M.started && !M.ducked && !going()) play(M.els[M.cur]); }   // the page is looked at again, and the system had stopped the music
    function prompt() { var b = q('#tvEl .tv-tap'); if (b) b.classList.toggle('hidden', !((M.blocked && M.on && !M.ducked) || VOICE.waiting())); }
    function ramp(a, to, secs, then) {
      var from = a._level || 0, t0 = Date.now(), ms = secs * 1000; clearInterval(a._ramp);
      a._ramp = setInterval(function () { var k = Math.min(1, (Date.now() - t0) / ms); a._level = Math.max(0, Math.min(1, from + (to - from) * k));
        if (a._gain) a._gain.gain.setTargetAtTime(a._level, M.context.currentTime, .035);
        else try { a.volume = a._level; } catch (e) { /* device volume */ }
        if (k >= 1) { clearInterval(a._ramp); if (then) then(); } }, 100);
    }
    function play(a, src, refused) {
      connect(a); a.muted = false; a._handed = a._again = a._cued = false; if (src) a.src = src;
      var p = a.play();
      if (p && p.then) p.then(function () { a._ok = true; ask(false); M.started = true; }, function (e) { if (!e || e.name !== 'NotAllowedError') return; a._ok = false; if (refused) refused(); else ask(true); });   // no sound until the page is touched
      ramp(a, target(), FADE);
    }
    function next() {
      if (!M.on || M.ducked) return;
      var old = M.els[M.cur]; M.cur = 1 - M.cur; var a = el(M.cur), song = take();
      if (old) ramp(old, 0, FADE, function () { old.pause(); });
      play(a, a._cued && !a.error ? null : song, old && function () {
        if (M.els[M.cur] !== a || !M.on || M.ducked) return;
        M.cur = 1 - M.cur; M.next = song; clearInterval(a._ramp); a._level = 0;
        if (old.paused || old.ended || old.error) play(old, take()); else { old._again = true; ramp(old, target(), 0.5); }
      });
    }
    function ask(v) { M.blocked = !!v; prompt(); }
    function label() { var b = q('#tvEl [data-tv="music"]'); if (b) b.textContent = M.on ? 'Music off' : 'Music on'; }
    function start(user) {   // user: a tap, which lets the browser play sound
      label(); if (!M.on && !user) return;
      if (user && !M.on) { M.on = true; lsSet('tv_music', '1'); label(); }
      if (user) context(true);
      var a = el(M.cur); if (!a.src) a.src = take();
      if (!M.ducked) play(a); else ask(false);
      if (user) prime();
    }
    function toggle() {
      M.on = !M.on; lsSet('tv_music', M.on ? '1' : '0'); label();
      if (M.on) start(true); else { ask(false); silence(); }
    }
    function duck(v) {
      if (v === M.ducked) return; M.ducked = v; var a = M.els[M.cur]; if (!a || !M.on) return;
      if (v) { silence(); ask(false); } else play(a);
    }
    function vol(d) { M.vol = Math.max(0.05, Math.min(1, M.vol + d)); lsSet('tv_vol', M.vol.toFixed(2)); var a = M.els[M.cur]; if (a && M.on && !M.ducked) ramp(a, target(), 0.3); }
    return { start: start, toggle: toggle, duck: duck, vol: vol, talk: talk, context: context, unlock: unlock, back: back, prompt: prompt, _M: M, _tracks: TRACKS, _next: next, _pick: pick };
  })();

  /* ════ my places (v3.167.0) ════
     Up to six other places, kept on this device (or given in the address: &places=Boston, MA|Miami, FL). Each gets one screen a show, after the
     week ahead: its latest observation, the radar round it, its next days and any alert. A warning issued for one of them brings its
     screen on next, and goes in the ticker. Everything is asked for by the place itself, beside the home place's own data and never in
     place of it, so nothing of one place can end up under another's name. A place's times are its own. */
  var PLACES = (function () {
    var KEY = 'tv_places', MAX = 6, V = { list: null, d: {}, segs: [], warned: {}, first: true, due: null };
    function read() {
      if (V.list) return V.list; var u = P.get('places'), a = [];
      if (u) a = u.split('|').map(function (n) { return { n: n.trim() }; }); else try { a = JSON.parse(lsGet(KEY, '[]')) || []; } catch (e) { a = []; }
      return V.list = (Array.isArray(a) ? a : []).filter(function (p) { return p && p.n; }).slice(0, MAX);
    }
    function save(l) { V.list = l.slice(0, MAX); if (P.get('places')) { P.delete('places'); address(); } lsSet(KEY, JSON.stringify(V.list.map(function (p) { return { n: p.n, la: p.la, lo: p.lo }; }))); V.segs = []; }
    function withTz(z, fn) { var was = locTimezone; locTimezone = z || was; try { return fn(); } finally { locTimezone = was; } }   // for the length of one call: a place's own clock and days
    function find(p) { return p.la != null ? Promise.resolve(p) : geocode(p.n).then(function (g) { p.la = +g.lat; p.lo = +g.lon; return p; }); }
    var GEO = { Accept: 'application/geo+json' }, API = 'https://api.weather.gov';
    function short(p) { return String(p.n).split(',')[0]; }
    function alertsOf(p, ttl) {   // v3.172.0: the feed when it is older than ttl, and any warning over the place only the wire has yet
      var A = p.al || (p.al = { fs: null, at: 0, mem: {} });
      return (A.fs && ttl && Date.now() - A.at < ttl ? Promise.resolve() : getJSON(API + '/alerts/active?point=' + (+p.la).toFixed(4) + ',' + (+p.lo).toFixed(4), GEO).then(function (j) { A.fs = j.features || []; A.at = Date.now(); })).then(function () { return Promise.race([ALDESK.wire(), new Promise(function (r) { setTimeout(r, 2500); })]); }).then(function () {
        return ALDESK.over(A.fs, A.mem, p.la, p.lo).map(function (f) { var x = f.properties || {}; return { id: x.id, event: x.event || '', status: x.status, ends: Date.parse(x.ends || x.expires), onset: Date.parse(x.onset || x.effective), open: !x.ends && /^Flood (Warning|Advisory)$/.test(x.event || ''), sev: x.severity }; })
          .filter(function (a) { return a.status !== 'Test' && !/^Test/.test(a.event); }).sort(function (a, b) { return rank(b) - rank(a) || (started(b) - started(a)) || a.onset - b.onset; }); });
    }
    function stationName(n) { n = String(n || ''); return n === n.toUpperCase() ? n.toLowerCase().replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); }) : n; }
    function rank(a) { return (isWarn(a) ? 8 : /Watch$/.test(a.event) ? 4 : /Advisory$/.test(a.event) ? 2 : 1) + (urgent(a) ? 8 : 0); }
    function load(p) {   // everything for one screen; kept ten minutes
      var c = V.d[p.n]; if (c && (c.p || Date.now() - c.at < 8 * MIN)) return c.p || Promise.resolve(c.d);
      c = V.d[p.n] = { at: 0, d: c ? c.d : null, p: null };
      return (c.p = find(p).then(function () {
        var grid = p.grid && 'z' in p.grid ? Promise.resolve(p.grid) : getJSON(API + '/points/' + (+p.la).toFixed(4) + ',' + (+p.lo).toFixed(4), GEO).then(function (j) { var x = j.properties || {}; return getJSON(x.forecast, GEO).then(function (f) { var e = (f.properties || {}).elevation; return p.grid = { fc: x.forecast, st: x.observationStations, tz: x.timeZone, z: e && e.value }; }); });
        return grid.then(function (g) {
          var ob = getJSON(g.st, GEO).then(function (j) { var ids = (j.features || []).slice(0, 8).map(function (f) { var x = f.properties || {}, g = f.geometry && f.geometry.coordinates; return { id: f.id, n: stationName(x.name), z: x.elevation && x.elevation.value, mi: g ? haversine(+p.la, +p.lo, g[1], g[0]) : 0 }; })
              .filter(function (s) { return s.mi < 40; });
            /* A valley's airport does not speak for a town 4,000 feet above it (Cloudcroft, New Mexico: 62 at Holloman with a high of 43 in the forecast) */
            var next = function (i) { if (i >= Math.min(ids.length, 6)) return null; if (p.grid.z != null && ids[i].z != null && Math.abs(ids[i].z - p.grid.z) > 300) return next(i + 1); return getJSON(ids[i].id + '/observations/latest', GEO).then(function (o) { var x = o.properties || {}, t = Date.parse(x.timestamp), k = x.temperature && x.temperature.value; if (k == null || !(Date.now() - t < 2.5 * HOUR)) return next(i + 1);
              var w = x.windSpeed && x.windSpeed.value, c2 = (x.windChill && x.windChill.value), h = (x.heatIndex && x.heatIndex.value), f = c2 != null ? c2 : h;
              return { t: t, f: Math.round(k * 1.8 + 32), feels: f == null ? null : Math.round(f * 1.8 + 32), sky: x.textDescription || '', mph: w == null ? null : Math.round(w * 0.621371), dir: x.windDirection && x.windDirection.value, at: ids[i].n }; }, function () { return next(i + 1); }); }; return next(0); }).catch(function () { return null; });
          return Promise.all([getJSON(g.fc, GEO), ob, alertsOf(p).catch(function () { return null; }), HRMAP.tvMosaic ? HRMAP.tvMosaic(0, [+p.la, +p.lo]).catch(function () { return null; }) : null]).then(function (r) {
            var x = r[0].properties || {}, now = Date.now(), fp = (x.periods || []).filter(function (q0) { return Date.parse(q0.endTime) > now; }); if (fp.length < 4) throw new Error('no forecast');
            c.d = { fp: fp, upd: Date.parse(x.updateTime), ob: r[1], al: r[2], map: r[3], tz: g.tz }; c.at = Date.now(); c.p = null; return c.d; });
        });
      }).catch(function (e) { c.p = null; console.warn('[TV] ' + p.n + ': ' + e.message); if (c.d && Date.now() - c.d.upd < 18 * HOUR) return c.d; throw e; }));
    }
    function days(fp) { var out = []; for (var i = 0; i < fp.length && out.length < 6; i++) { var p = fp[i]; if (p.isDaytime) { var n = fp[i + 1] && !fp[i + 1].isDaytime ? fp[i + 1] : null; out.push({ d: p, n: n }); if (n) i++; } else if (!i) out.push({ d: null, n: p }); } return out; }
    function towns(d, p) {   // the largest cities on the map, clear of one another and of the place itself
      var out = '', put = [[500, 320, 60]]; (d.cities || []).some(function (c) { if (put.length > 8) return true; if (!(c[3] >= 8) || Math.abs(c[1] - p.la) > 1.2) return false; var q0 = d.V.proj(c[2], c[1]), x = q0[0], y = q0[1], w = c[0].length * 7.5 + 14;
        if (x < w + 16 || x > 984 - w || y < 40 || y > 590 || put.some(function (o) { return Math.abs(o[0] - x) < o[2] + w && Math.abs(o[1] - y) < 52; })) return false; put.push([x, y, w]);
        out += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="4.5" fill="#fff"/><text x="' + x.toFixed(1) + '" y="' + (y - 14).toFixed(1) + '" text-anchor="middle" class="tv-visit-town">' + esc(c[0]) + '</text>'; return false; }); return out; }
    function show(st, p) {
      var d = V.d[p.n] && V.d[p.n].d; if (!d) return false; layout('full');
      return withTz(d.tz, function () {
        var o = d.ob, al = (d.al || [])[0], now = d.fp[0], night = !now.isDaytime, sky = o && o.sky || now.shortForecast, facts = [];
        head(p.n, 'My places  ·  ' + clock(Date.now()) + ' there'); lead(weekLine(d.fp).split(';')[0]);
        if (o) { if (o.feels != null && Math.abs(o.feels - o.f) >= 3) facts.push('Feels like ' + o.feels + '°'); if (o.mph != null) facts.push(o.mph < 3 ? 'Calm' : (o.dir == null ? 'Wind ' : cap(COMPASS[Math.round(o.dir / 45) % 8]) + ' wind ') + o.mph + ' mph'); }
        var map = d.map && recentScan(d.map.at, Date.now() - 6 * MIN < d.map.at ? Date.now() : d.map.at + 11 * MIN) ? d.map : null;
        st.innerHTML = '<section class="tv-visit' + (al && isWarn(al) ? ' warn' : '') + (map ? '' : ' nomap') + '"><div class="tv-visit-now">' +
          (al ? '<p class="tv-visit-al' + (isWarn(al) ? ' hot' : '') + '"><b>' + esc(al.event) + '</b> ' + esc(until(al)) + (d.al.length > 1 ? '<i>and ' + (d.al.length - 1) + ' more</i>' : '') + '</p>' : d.al ? '' : '<p class="tv-visit-al">Alerts could not be read just now</p>') +
          '<div class="tv-visit-t"><b style="color:' + tcol(o ? o.f : tF(now)) + '">' + (o ? o.f : tF(now)) + '°</b><span class="tv-visit-ic" aria-hidden="true">' + (typeof wxColor === 'function' ? wxColor(sky, night) : '') + '</span></div>' +
          '<p class="tv-visit-sky">' + esc(o ? sky : 'Forecast ' + (now.isDaytime ? 'high ' : 'low ') + pname(now) + ', ' + sky.toLowerCase()) + '</p><p class="tv-visit-f">' + esc(facts.join('  ·  ') || (o ? '' : 'No current report from a station nearby')) + '</p>' + (o ? '<p class="tv-visit-s">' + esc((o.at || 'Nearest station') + ', ' + clock(o.t)) + '</p>' : '') + '</div>' +
          (map ? '<figure class="tv-visit-map">' + watchMap(map, false, towns(map, p), 'visit') + '<figcaption>Radar  ·  ' + esc(clock(map.at)) + '</figcaption></figure>' : '') +
          '<div class="tv-visit-days">' + days(d.fp).map(function (x, i) { var m = x.d || x.n, pp = Math.max(pop(x.d), pop(x.n));
            return '<div><b>' + esc(i ? locDTF({ weekday: 'short' }).format(new Date(m.startTime)) : x.d ? 'Today' : 'Tonight') + '</b><span class="tv-visit-ic" aria-hidden="true">' + (typeof wxColor === 'function' ? wxColor(m.shortForecast, !x.d, pop(m)) : '') + '</span><span class="tv-visit-hl">' + (x.d ? '<em style="color:' + tcol(tF(x.d)) + '">' + tF(x.d) + '°</em>' : '') + (x.n ? '<i>' + tF(x.n) + '°</i>' : '') + '</span><small' + (pp >= 15 ? '' : ' class="dry"') + '>' + (pp >= 15 ? (x.d && x.n && pop(x.n) > pop(x.d) ? 'Night ' : '') + pp + '%' : 'Dry') + '</small></div>'; }).join('') + '</div>' +
          '<p class="tv-stamp">National Weather Service forecast, issued ' + esc(clock(d.upd)) + '<button type="button" class="tv-visit-go" data-tv="visit" data-place="' + esc(p.n) + '">Watch ' + esc(short(p)) + '</button></p></section>';
        return true;
      });
    }
    function segs() {   // one segment a place, the same object from show to show
      var l = read().filter(function (p) { return p.la == null || !currentLat || haversine(+currentLat, +currentLon, p.la, p.lo) > 6; });
      return l.map(function (p, i) { var s = V.segs.filter(function (x) { return x.place === p; })[0]; if (!s) { s = { id: 'visit-' + p.n, title: p.n, place: p, len: 16, prep: function () { return load(p); }, show: function (st) { return show(st, p); } }; V.segs.push(s); } return s; });
    }
    /* Every 15 seconds (v3.172.0; the NWS feed once a minute for each, the wire for all of them at once), the alerts of the other places. One seen for the first time since TV came on goes in the ticker, and a warning brings its place on next. */
    function watchThem(ttl) {
      if (!S.on || CFG.demo || CFG.nofresh || V.looking || !read().length) return Promise.resolve(); V.looking = true;
      return Promise.all(segs().map(function (s) { var p = s.place; return find(p).then(function () { return alertsOf(p, ttl == null ? 55000 : ttl); }).then(function (l) {
        var c = V.d[p.n]; if (c && c.d) c.d.al = l;
        l.filter(function (a) { return isWarn(a) || /Watch$/.test(a.event); }).forEach(function (a) { var k = p.n + '|' + a.event + '|' + (a.ends || ''); if (V.warned[k]) return; V.warned[k] = 1; if (V.first) return;
          withTz(p.grid && p.grid.tz, function () { liveNews('place:' + k, Date.now(), short(p) + ': ' + a.event + ' ' + until(a)); }); if (isWarn(a)) { V.due = s; if (c) c.at = 0; } });
      }).catch(function () { /* asked again at the next look */ }); })).then(function () { V.first = false; V.looking = false; });
    }
    function due() { var s = V.due; if (!s) return null; V.due = null; return segs().indexOf(s) < 0 ? null : s; }
    /* The list, over TV: the places in it, one box to add another, and the app's own saved places to pick from. */
    function open() {
      var tv = q('#tvEl'), el = q('.tv-places', tv); if (el) { close(); return; } var was = S.paused; pause(true);
      el = document.createElement('div'); el.className = 'tv-places'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'My places'); el._was = was; q('.tv-c', tv).appendChild(el); paint('');
      el.addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; e.stopPropagation(); if (b.dataset.pl === 'x') { save(read().filter(function (p, i) { return i !== +b.dataset.i; })); paint(''); } else if (b.dataset.pl === 'add') put(b.dataset.n); else if (b.dataset.pl === 'done') close(); });
      el.addEventListener('submit', function (e) { e.preventDefault(); put(q('input', el).value); });
      el.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Escape') close(); });
    }
    function paint(msg) {
      var el = q('#tvEl .tv-places'), l = read(), fav = (typeof getFavorites === 'function' ? getFavorites() : []).filter(function (n) { return typeof n === 'string' && !l.some(function (p) { return p.n.toLowerCase() === n.toLowerCase(); }) && n !== place(); }).slice(0, 8); if (!el) return;
      el.innerHTML = '<h2>My places</h2><p>Each gets one screen in every show. A warning for any of them comes on next.</p>' + (l.length ? '<ul>' + l.map(function (p, i) { return '<li><span>' + esc(p.n) + '</span><button type="button" data-pl="x" data-i="' + i + '" aria-label="Remove ' + esc(p.n) + '">Remove</button></li>'; }).join('') + '</ul>' : '') +
        (l.length < MAX ? '<form><input type="text" placeholder="City and state, or ZIP" aria-label="Add a place" autocomplete="off"><button type="submit">Add</button></form>' + (fav.length ? '<div class="tv-places-fav"><span>Saved in the app</span>' + fav.map(function (n) { return '<button type="button" data-pl="add" data-n="' + esc(n) + '">' + esc(n) + '</button>'; }).join('') + '</div>' : '') : '<p>Six is the most.</p>') +
        '<p class="tv-places-msg" role="status">' + esc(msg) + '</p><button type="button" class="tv-places-done" data-pl="done">Done</button>';
      var i = q('input', el); if (i && msg !== 'Finding it…') try { i.focus(); } catch (e) { /* no keyboard */ }
    }
    function put(n) {
      n = String(n || '').trim(); if (!n) return Promise.resolve(); var l = read(); paint('Finding it…');
      return geocode(n).then(function (g) { var la = +g.lat, lo = +g.lon; if (!isFinite(la) || !isFinite(lo)) throw new Error('not found');
        if (haversine(+currentLat, +currentLon, la, lo) < 6) { paint(n + ' is the place on now.'); return; } if (l.some(function (p) { return p.la != null && haversine(p.la, p.lo, la, lo) < 6; })) { paint('That one is on the list.'); return; }
        return getJSON(API + '/points/' + la.toFixed(4) + ',' + lo.toFixed(4), GEO).then(function (j) { var x = j.properties || {}, r = (x.relativeLocation || {}).properties || {}, nice = /^\d{5}$|^-?\d/.test(n) || n.indexOf(',') < 0 ? [r.city, r.state].filter(Boolean).join(', ') || n : n.split(',').map(function (w, i) { w = w.trim(); return i && w.length === 2 ? w.toUpperCase() : w === w.toLowerCase() ? w.replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); }) : w; }).join(', ');
          save(l.concat([{ n: nice, la: la, lo: lo, grid: { fc: x.forecast, st: x.observationStations, tz: x.timeZone } }])); paint(nice + ' added.'); });
      }).catch(function () { paint('Could not find ' + n + '. Try a city and state.'); });
    }
    function close() { var el = q('#tvEl .tv-places'); if (!el) return; var was = el._was; el.remove(); if (!was) pause(false); if (S.cur && !S.dur) go(1); }
    return { list: function () { return read().filter(function (p) { return isFinite(+p.la) && isFinite(+p.lo); }); }, read: read, segs: segs, load: load, watch: watchThem, due: due, open: open, close: close, put: put, save: save, _V: V };
  })();

  /* ════ the narrator (v3.166.0) ════
     A recorded voice (Higgsfield, the voice of Mike's forecast videos) reads the main screens at the home place, over the music turned down.
     The words are written here, by script(), from the same forecast the screen is drawn from. A task a few times a day asks this
     same code for the words, records the ones it has not recorded yet and puts them on the repository's narration branch; the Worker
     hands them out at /api/voice/. Each recording is filed under a hash of its exact words, and TV plays one only when the words it
     would say right now have that hash. So a recording can never say what the screen does not: when the forecast changes, or an alert is
     issued, that screen goes without a voice until it is recorded again. Temperatures are said in words that hold through small changes ("in the
     middle 30s"). Nothing is read while a tornado, thunderstorm, flash flood or squall warning is up. */
  var HOME = [43.1117, -88.4993];
  var SAY = {
    deg: function (n) { if (n < 0) return n > -3 ? 'near zero' : 'near ' + Math.round(-n / 5) * 5 + ' below zero'; if (n < 10) return n < 3 ? 'near zero' : 'in the single digits'; if (n < 20) return 'in the teens'; var d = Math.floor(n / 10) * 10, r = n - d;
      return n >= 100 ? 'near ' + Math.round(n / 5) * 5 : 'in the ' + (r <= 3 ? 'lower ' : r <= 6 ? 'middle ' : 'upper ') + d + 's'; },
    sky: function (t) { return String(t || '').toLowerCase().replace(/t-storms?/g, 'thunderstorms').replace(/\bslight chance\b/g, 'a slight chance of').replace(/(^|then |and )chance\b/g, '$1a chance of').replace(/ then /g, ', then ').replace(/\s*\/\s*/g, ' and ').replace(/ and a (slight )?chance of/g, ' and a $1chance of').trim(); },
    rain: function (q) { if (q < 0.1) return 'less than a tenth of an inch'; if (q < 0.2) return 'a tenth or two of an inch'; if (q < 0.29) return 'about a quarter of an inch'; if (q < 0.42) return 'about a third of an inch'; if (q < 0.63) return 'about half an inch'; if (q < 0.88) return 'about three quarters of an inch'; if (q < 1.13) return 'about an inch'; if (q < 1.38) return 'about one and a quarter inches';
      var w = Math.floor(q + 0.25), f = q - w, n = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'][w] || String(w); return 'about ' + (f >= 0.25 ? n + ' and a half' : n) + (w === 1 && f < 0.25 ? ' inch' : ' inches'); },
    snow: function (s) { if (s < 0.1) return 'a dusting at most'; if (s < 0.8) return 'less than an inch'; if (s < 1.5) return 'about an inch'; var a = Math.max(1, Math.floor(s - 0.3)), b = Math.max(a + 1, Math.ceil(s + 0.3)); return a + ' to ' + b + ' inches'; },
    list: function (a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  };
  function periodSay(p) { return p.name + ', ' + SAY.sky(p.shortForecast) + ', with a ' + (p.isDaytime ? 'high ' : 'low ') + SAY.deg(tF(p)) + '.'; }
  function script(id) {   // the words for one screen, or '' when it has none
    var fp = periods(), t = ''; if (!fp.length) return '';
    if (id === 'open') {
      var al = S.alerts.slice(0, 2).map(function (a) { var u = until(a); return (/^[AEIOU]/.test(a.event) ? 'An ' : 'A ') + a.event + ' is in effect' + (u ? ' ' + u : '') + '.'; });
      /* v3.183.0: when there is a story, the narrator says its headline before the forecast: "Sharply colder this evening, 24 degrees by 5 AM."
         Without the temperature now, so the words last as long as the forecast does and a recording can fit them. */
      var hs = ''; try { var e0 = event(), isStory = !!crashStory() || (!!e0 && evTier(e0) === 'lead' && e0.phase !== 'after'); if (isStory && !S.alerts.length) hs = String(story().h || '').replace(/-?\d+\u00B0 now, /, '').replace(/(-?\d+)\u00B0/g, '$1 degrees').replace(/:\s+/, ', ').replace(/\s+/g, ' ').trim(); } catch (er) { hs = ''; }
      if (!hs && !S.alerts.length) { try { var fgV = fogAhead(18), fsV = fgV && fogStory(fgV); if (fsV) hs = (fsV.h + '. ' + fsV.n).replace(/\.\s*$/, ''); } catch (er2) { hs = ''; } }   // v3.221.0
      t = 'Here is your local forecast. ' + al.concat(hs ? [hs + '.'] : [], fp.slice(0, 2).map(periodSay)).join(' ');
    } else if (id === 'forecast') {
      var wk = weekLine(fp).split(';')[0], wb = weekDays(fp), day = wb.map(function (x) { return x.d; }).filter(Boolean), ngt = wb.map(function (x) { return x.n; }).filter(Boolean);   /* v3.221.0: of the days on the board */
      if (day.length < 3 || ngt.length < 3) return '';
      var hi = day.reduce(function (a, b) { return tF(b) > tF(a) ? b : a; }), lo = ngt.reduce(function (a, b) { return tF(b) < tF(a) ? b : a; });
      t = 'The week ahead. ' + cap(wk) + '. The warmest day is ' + pname(hi).replace(/^this .*/, 'today') + ', ' + SAY.deg(tF(hi)) + '. The coldest night is ' + pname(lo) + ', ' + SAY.deg(tF(lo)) + '.';
    } else if (id === 'event' || id === 'event2') {
      var e = event(); if (!e || e.phase === 'after') return ''; var w = evWord(e), am = evWinter(e) ? (e.kind === 'ice' || !(e.sn > 0) ? '' : SAY.snow(e.sn) + ' of snow') : e.q == null ? '' : SAY.rain(e.q) + ' of rain';
      am = am.replace(' at most of snow', ' of snow at most'); var pk = pkPhrase(e);
      t = (e.phase === 'ongoing' ? w + ' now, ending ' + endPhrase(e.b) : cap(w.toLowerCase()) + (/ and /.test(w) ? ' are' : ' is') + ' on the way, ' + evSpan(e.a, e.b)) + '.' + (pk && e.phase !== 'outlook' ? ' It is heaviest ' + pk + '.' : '') + (am ? ' The forecast is for ' + am + (e.phase === 'outlook' ? ', and that is an early number.' : '.') : '');
    } else if (typeof SCRIPT_MORE[id] === 'function') t = SCRIPT_MORE[id]() || '';
    return t.replace(/\s+/g, ' ').trim();
  }
  var SCRIPT_MORE = {};   // screens that write their own
  var VOICED = ['open', 'event', 'forecast'];
  function voiceKey(t) { var a = 0xdeadbeef, b = 0x41c6ce57; for (var i = 0; i < t.length; i++) { var c = t.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ a >>> 16, 2246822507) ^ Math.imul(b ^ b >>> 13, 3266489909); b = Math.imul(b ^ b >>> 16, 2246822507) ^ Math.imul(a ^ a >>> 13, 3266489909); return ('0000000' + (b >>> 0).toString(16)).slice(-8) + ('0000000' + (a >>> 0).toString(16)).slice(-8); }
  /* Every screen's name, said once as it comes on, at every place (v3.169.0). The words never change, so the recordings are part of the site
     (voice/<the words, dashed>.mp3) and need no task and no forecast. A new screen needs a line here and a file there; tests/check_static.cjs
     says so. At home the opening, the storm, the week and the day plan are read in full instead when a recording fits their words. */
  var TITLES = {
    open:'Your local forecast.', update:'Local update.', now:'Current conditions.', radar:'Local radar.', radar2:'Local radar.', regional:'Regional radar.',
    nationalRadar:'National radar.', satellite:'Satellite view.', velocity:'Radar velocity.', xsec:'Radar cross-section.', swaths:'Rotation and hail tracks.',
    hourly:'Hour by hour.', outlook:'Your short-term forecast.', forecast:'The week ahead.', day:'Plan your day.', future:'Future radar.', event:'The big weather story.',
    event2:'The big weather story.', rain:'Rain forecast.', snow:'Snow forecast.', snowE:'Snow forecast.', models:'Forecast comparison.', winter:'Snow and cold.',
    storms:'Storm chances.', temps:'Regional temperatures.', surface:'Surface map.', forecaster:'From the forecaster.', cams:'Area cameras.', almanac:'The almanac.',
    national:'Across the country.', visit:'Checking in on your places.', turn:'Temperature and wind.', changes:'What changed in the forecast.',
    confidence:'Forecast confidence.', guidance:'Model guidance.', moisture:'Moisture and wind.', changeover:'Snow and ice timing.', rainTiming:'Rain timing.',
    column:'Inside the storm.', snowOdds:'Snowfall confidence.', rainOdds:'Precipitation outlook.', phase:'What is falling now.', reports:'Snow reports.',
    band:'Snow band tracker.', runoff:'Flash flood guidance.', water:'River levels.', rainfall:'Rain so far.', impacts:'Winter storm impacts.', tracks:'Storm motion.',
    six:'The next six hours.', upstream:'Local update.', after:'Local update.', since:'Local update.', alert:'Weather alert.', bulletin:'Just in.', heading:'Weather alert.'   /* v3.179.0: a warned storm on its way is announced as an alert is */
  };
  function titleFile(id) { var t = TITLES[/^visit-/.test(id) ? 'visit' : id]; return t ? '/voice/' + t.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '') + '.mp3' : ''; }
  var VOICE = (function () {
    var V = { on: P.get('voice') !== '0' && lsGet('tv_voice', '1') === '1', clips: {}, at: 0, buf: {}, src: null, gain: null };
    function here() { return !!currentLat && haversine(+currentLat, +currentLon, HOME[0], HOME[1]) < 6; }
    function button() { var b = q('#tvEl [data-tv="voice"]'); if (b) { b.classList.remove('hidden'); b.textContent = V.on ? 'Narrator off' : 'Narrator on'; } MUSIC.prompt(); status(); }
    function wanted() { return V.on && !CFG.demo && P.get('voice') !== '0'; }
    function waiting() { var x = MUSIC.context(); return wanted() && (!x || x.state !== 'running'); }   // the browser has not allowed sound
    function load() {   // what has been recorded, looked at every five minutes
      if (!here() || CFG.demo || P.get('voice') === '0' || Date.now() - V.at < 5 * MIN) { button(); return Promise.resolve(); }
      V.at = Date.now();
      return fetch('/api/voice/voice.json').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (j) { V.clips = (j && j.v === 1 && j.clips) || {}; V.loaded = true; V.err = ''; button(); warm(); wake(); }, function () { V.loaded = true; V.err = 'its full readings could not be loaded'; V.at = Date.now() - 4 * MIN; button(); });
    }
    function warm() {   // the recordings for the screens as they stand now, ready before their turn
      var x = MUSIC.context(); if (!x || !V.on || !here()) return;
      VOICED.forEach(function (id) { var t = script(id), k = t && voiceKey(t); if (k && V.clips[k]) buffer(k, x); });
      Object.keys(V.buf).forEach(function (k) { if (k.charAt(0) !== '/' && !V.clips[k]) delete V.buf[k]; });
    }
    function buffer(k, x) { return V.buf[k] || (V.buf[k] = fetch(k.charAt(0) === '/' ? k : '/api/voice/' + k + '.mp3').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
      .then(function (b) { return new Promise(function (ok, no) { x.decodeAudioData(b, ok, no); }); }).catch(function (e) { delete V.buf[k]; throw e; })); }
    function stop() { V.seq = (V.seq || 0) + 1; if (!V.src) return; var s = V.src, g = V.gain, x = MUSIC.context(); V.src = null; try { g.gain.setTargetAtTime(0, x.currentTime, 0.06); s.stop(x.currentTime + 0.35); } catch (e) { /* already over */ } MUSIC.talk(false); }
    function speak(b, wait) {
      var x = MUSIC.context(), s = x.createBufferSource(), g = x.createGain(); s.buffer = b; g.gain.value = 1; s.connect(g); g.connect(x.destination); MUSIC.talk(true); s.start(x.currentTime + wait); V.src = s; V.gain = g; status();
      s.onended = function () { if (V.src === s) { V.src = null; MUSIC.talk(false); status(); } };
    }
    /* What the narrator is doing, or why it is quiet, in words under the controls (v3.168.2). It used to say nothing, which looked the same as broken. */
    function why() {
      if (!V.on) return 'The narrator is off.';
      if (waiting()) return 'Narrator: tap the screen once to allow sound.';
      if (V.src) return 'Narrator: reading now.';
      if (S.alerts.some(urgent) || TORN.on()) return 'Narrator: quiet during an urgent warning.';
      if (V.err) return 'Narrator: ' + V.err + '. Trying again.';
      if (S.paused) return 'Narrator: waiting while TV is paused.';
      if (!here()) return 'Narrator: naming each screen.';
      var l = rundown(), at = S.cur ? l.indexOf(S.cur) : -1, has = function (g) { var t = VOICED.indexOf(g.id) >= 0 && script(g.id); return !!(t && V.clips[voiceKey(t)]); };
      var n = l.slice(at + 1).concat(l.slice(0, at + 1)).filter(has)[0];
      return n ? 'Narrator: on. Next full reading at \u201C' + n.title + '\u201D.' : 'Narrator: naming each screen. Full readings return about ' + nextTake() + '.';
    }
    function nextTake() { var h = new Date().toLocaleString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).split(':'), m = +h[0] * 60 + +h[1]; return m < 375 || m >= 1095 ? '6:15 AM' : m < 735 ? '12:15 PM' : '6:15 PM'; }
    function status() { var e = q('#tvEl .tv-says'); if (e) { var t = why(); if (e.textContent !== t) e.textContent = t; } }
    function name(seg, x, my, turn) {   // the screen's name; late, it is left out, and it never holds a screen
      var f = titleFile(seg.voice != null ? seg.voice : seg.id), t0 = Date.now(); if (!f) return 0; V.named = true;
      buffer(f, x).then(function (b) { if (my !== V.seq || turn !== S.seq || S.paused || Date.now() - t0 > 4000) return; V.err = ''; speak(b, Math.max(0, 0.7 - (Date.now() - t0) / 1000)); V.said = seg.id; })
        .catch(function (e) { V.err = 'a recording could not be loaded'; status(); console.warn('[TV] narrator: ' + e.message); });
      var l = rundown(), nx = l[(l.indexOf(seg) + 1) % (l.length || 1)]; if (nx && titleFile(nx.voice != null ? nx.voice : nx.id)) buffer(titleFile(nx.voice != null ? nx.voice : nx.id), x).catch(function () { /* asked for again at its turn */ });
      return 1;
    }
    /* A screen has come on. Its recording, if there is one for exactly these words, starts a beat later; the answer is how long the screen must stay. */
    function cue(seg) {
      stop(); V.named = false; load();
      var x = MUSIC.context(); if (!wanted() || !x || x.state !== 'running' || S.paused || document.hidden || (S.alerts.some(urgent) && seg.id !== 'alert')) return 0;
      var t = here() && VOICED.indexOf(seg.id) >= 0 ? script(seg.id) : '', k = t && voiceKey(t), c = k && V.clips[k], my = V.seq, turn = S.seq;
      // At home, just after TV starts, the recordings or the forecast are still on their way: give them a moment before settling for the name.
      if (!c && here() && VOICED.indexOf(seg.id) >= 0 && !(V.loaded && EX.grid) && V.held !== turn) { V.held = turn; V.heldAt = Date.now(); setTimeout(function () { if (turn === S.seq) wake(true); }, 3500); return 0; }
      if (!c && V.held === turn && Date.now() - V.heldAt < 3400 && !(V.loaded && EX.grid)) return 0;
      V.turn = turn; if (!c) return name(seg, x, my, turn);
      buffer(k, x).then(function (b) {
        if (my !== V.seq || turn !== S.seq || S.paused) return; V.err = '';
        if (Date.now() - S.at > 2500) { S.at = Date.now(); S.dur = Math.max(S.dur, (c.d + 2.3) * 1000); clearTimeout(S.timer); scheduleAdvance(); }   // a slow line: the screen waits for its reading (until v3.168.2 the reading was dropped)
        speak(b, Math.max(0, 0.9 - (Date.now() - S.at) / 1000)); V.said = seg.id;
      }).catch(function (e) { if (my === V.seq && turn === S.seq && !S.paused) name(seg, x, my, turn); console.warn('[TV] narrator: ' + e.message); });
      return (c.d + 0.9 + 1.4) * 1000;
    }
    /* Sound, the recordings or the forecast grid came after the screen did (v3.168.1): read it now, once, and start its time again so it
       stays for the whole reading. Without a touch behind it, only in a screen's first seconds. */
    function wake(user) {
      if (!V.on || !S.cur || !S.dur || S.paused || V.src || V.turn === S.seq || (!user && Date.now() - S.at > 6000)) return;
      var at = S.at; S.at = Date.now(); var n = cue(S.cur); if (!n || V.named) { S.at = at; return; }   // a name does not start the screen again
      S.dur = Math.max(S.dur, n); clearTimeout(S.timer); scheduleAdvance();
    }
    function toggle() { V.on = !V.on; lsSet('tv_voice', V.on ? '1' : '0'); button(); if (V.on) { V.turn = null; V.hello = true; MUSIC.context(true); warm(); greet(); } else stop(); status(); }
    function greet() {   // turned on: this screen's reading, or a word to show that it can be heard
      var x = MUSIC.context(); if (!V.hello || !x || x.state !== 'running') return; V.hello = false; wake(true); if (V.turn === S.seq || S.alerts.some(urgent)) return;
      var my = V.seq; fetch('/voice/the-narrator-is-on.mp3').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); }).then(function (b) { return new Promise(function (ok, no) { x.decodeAudioData(b, ok, no); }); })
        .then(function (b) { if (my === V.seq && V.on && !V.src) speak(b, 0.05); }).catch(function (e) { console.warn('[TV] narrator: ' + e.message); });
    }
    /* For the recording task: every voiced screen of the show as it stands, with its words and their key. */
    function lines() { var ids = rundown().map(function (s) { return s.id; }); return VOICED.filter(function (id) { return ids.indexOf(id) >= 0; }).map(function (id) { var t = script(id); return t ? { id: id, text: t, key: voiceKey(t) } : null; }).filter(Boolean); }
    return { load: load, cue: cue, stop: stop, toggle: toggle, wake: wake, greet: greet, status: status, why: why, wanted: wanted, waiting: waiting, warm: warm, lines: lines, button: button, _V: V };
  })();

  /* ════ plan your day (v3.168.0) ════
     One screen in plain words from the National Weather Service hourly forecast: the way to work and home, the best hours to be outside, and
     when to shovel, or carry an umbrella, or what to wear. Until 5 PM it is about today (and what is left of it); after that, tomorrow.
     An hour outside is Good when it is dry, light enough in wind and feels between 35 and 88; Poor when it is likely wet, icy, thundery,
     over 28 mph or feels below 10 or above 98; Fair between. Best hours are the best the day has, said as they are. */
  function dayHours() {
    var now = Date.now(), fg = fogAhead(42), all = hours(42).map(function (p) { var t = Date.parse(p.startTime), w = mphOf(p), T = tF(p), rh = (p.relativeHumidity || {}).value, wc = windChillF(T, w), hi = T >= 80 ? heatIndexF(T, rh) : null, ty = pop(p) >= 15 ? typeAt(t + 1, p) : '';
      return { t: t, h: hzHour(t), k: ymd(t), T: T, f: Math.round(wc != null ? Math.min(T, wc) : hi != null ? Math.max(T, hi) : T), pop: pop(p), w: w || 0, ty: ty, sf: p.shortForecast || '', fog: /fog/i.test(p.shortForecast || '') || !!(fg && fg.a < t + HOUR && fg.b > t), slick: !!(fg && (fg.freezing || fg.slick) && fg.a < t + HOUR && fg.b > t) }; });   // v3.221.0: the discussion's fog too
    if (all.length < 24) return null; var tomorrow = hzHour(now) >= 17, key = tomorrow ? ymd(now + 864e5) : ymd(now), day = all.filter(function (x) { return x.k === key; });
    return day.length < 4 ? null : { all: all, day: day, key: key, tomorrow: tomorrow, noon: day[Math.floor(day.length / 2)].t };
  }
  function outside(x) {   // 0 to 100: how good an hour is to be outside
    var s = 100; s -= x.f < 35 ? (35 - x.f) * 1.7 : x.f < 55 ? (55 - x.f) * 0.5 : x.f > 88 ? (x.f - 88) * 4 : x.f > 80 ? (x.f - 80) * 1.2 : 0; s -= x.pop >= 15 ? (x.pop - 10) * (x.ty === 'snow' ? 0.55 : 0.85) : 0; s -= x.w > 12 ? (x.w - 12) * 2 : 0; if (x.ty === 'thunder' && x.pop >= 20) s -= 45; if (x.ty === 'ice' && x.pop >= 15) s -= 60; return Math.max(0, Math.round(s)); }
  function outWord(x) { return (x.pop >= 50 && x.ty) || (x.ty === 'thunder' && x.pop >= 30) || (x.ty === 'ice' && x.pop >= 20) || x.w > 28 || x.f < 10 || x.f > 98 ? 'Poor' : x.pop < 25 && x.w <= 18 && x.f >= 35 && x.f <= 88 ? 'Good' : 'Fair'; }
  function dayClock(h) { return h === 12 ? 'noon' : h === 0 || h === 24 ? 'midnight' : (h % 12) + (h < 12 ? ' AM' : ' PM'); }
  function span2(a, b) { return a < 12 === b < 12 && b !== 12 && b !== 24 && a !== 0 && a !== 12 ? (a % 12 || 12) + ' to ' + dayClock(b) : dayClock(a) + ' to ' + dayClock(b); }
  function drive(rows) {   // what a commute meets, worst first; the hours before it count for snow and ice on the road
    var p = Math.max.apply(null, rows.map(function (x) { return x.pop; })), wet = rows.filter(function (x) { return x.pop >= 40 && x.ty; }).map(function (x) { return x.ty; }), a = rows[0].t - 6 * HOUR, b = rows[rows.length - 1].t + HOUR, g = EX.grid || {}, sn = total(g.snow, Math.max(a, Date.now() - HOUR), b) || 0, ic = total(g.ice, Math.max(a, Date.now() - HOUR), b) || 0, lo = Math.min.apply(null, rows.map(function (x) { return x.T; }));
    if (ic >= 0.01 || wet.indexOf('ice') >= 0) return { w: 'Icy roads', n: 'Leave much more time, or wait', bad: 2 };
    if (sn >= 2) return { w: 'Snow-covered roads', n: 'Leave much more time', bad: 2 }; if (wet.indexOf('snow') >= 0 || wet.indexOf('mix') >= 0 || sn >= 0.3) return { w: 'Slick in spots', n: 'Leave some extra time', bad: 1 };
    if (wet.indexOf('thunder') >= 0) return { w: 'Storms', n: 'Downpours can slow things', bad: 1 }; if (rows.some(function (x) { return x.slick; }) && lo <= 34) return { w: 'Slick in spots', n: 'Freezing fog possible', bad: 1 };
    if (rows.some(function (x) { return x.fog; })) return { w: 'Fog', n: p >= 40 ? 'And wet roads' : 'Leave some extra time', bad: 1 };
    if (lo <= 31 && (total(g.qpf, rows[0].t - 12 * HOUR, rows[0].t) || 0) >= 0.02) return { w: 'Watch for ice', n: 'Wet roads can freeze', bad: 1 };
    if (wet.length) return { w: p >= 60 ? 'Wet roads' : 'Could be wet', n: p + '% chance of rain', bad: p >= 60 || lo <= 32 ? 1 : 0 }; if (rows.some(function (x) { return x.w > 28; })) return { w: 'Windy', n: 'Gusts across open roads', bad: 1 };
    return p >= 25 ? { w: 'Mostly dry', n: p + '% chance of ' + (rows.some(function (x) { return x.ty === 'snow'; }) ? 'snow' : 'rain'), bad: 0 } : { w: 'Clear going', n: 'No rain or snow expected', bad: 0 }; }
  function dayPlan() {
    var D = dayHours(); if (!D) return null; var now = Date.now(), at = function (a, b) { return D.day.filter(function (x) { return x.h >= a && x.h < b && x.t + HOUR > now; }); };
    var wd = locDTF({ weekday: 'short' }).format(new Date(D.noon)), work = !/Sat|Sun/.test(wd), L = sunOf(D.noon), am = at(6, 9), pm = at(16, 19), out = { D: D, work: work, name: D.tomorrow ? locDTF({ weekday: 'long' }).format(new Date(D.noon)) : 'today' };
    var trip = function (r, need) { return r.length >= need ? { r: r, d: drive(r), lo: Math.min.apply(null, r.map(function (x) { return x.f; })), hi: Math.max.apply(null, r.map(function (x) { return x.f; })) } : null; };
    out.am = trip(am, 2); out.pm = trip(pm, 1);
    var light = D.day.filter(function (x) { return x.t + HOUR > now && x.t >= L[0] - 30 * MIN && x.t + HOUR <= L[1] + 40 * MIN && x.h >= 6 && x.h < 21; }), best = null; [3, 2].forEach(function (n) { if (best) return; for (var i = 0; i + n <= light.length; i++) { var s = light.slice(i, i + n), v = s.reduce(function (a, x) { return a + outside(x) + { Good: 40, Fair: 0, Poor: -40 }[outWord(x)]; }, 0) / n; if (!best || v > best.v + 0.5) best = { v: v, r: s }; } });
    if (best) { var ws = best.r.map(outWord); best.w = ws.indexOf('Poor') >= 0 ? 'Poor' : ws.indexOf('Fair') >= 0 ? 'Fair' : 'Good'; out.best = best; } out.light = light;
    /* snow to move: once it is over, or in two goes when it is deep; else rain to dodge; else what to wear */
    var e = event(), g = EX.grid, start = Math.floor(now / HOUR) * HOUR, sn = e && evWinter(e) && e.kind !== 'ice' && e.sn >= 1 && e.a < now + 40 * HOUR && e.b > now ? e : null;
    if (sn) { var end = sn.b, h = hzHour(end), go2 = h >= 21 || h < 6 ? 'by ' + (h >= 21 || h < 1 ? '7 AM ' + evDay(end + 9 * HOUR) : '7 AM ' + evDay(end)) : evWhen(end); out.last = { k: 'Shovel', w: sn.sn >= 6 ? 'Twice' : (/^by/.test(go2) ? 'Start ' : 'After ') + go2, n: sn.sn >= 6 ? 'Once partway, and again ' + (/^by/.test(go2) ? go2 : 'after ' + go2) + '. ' + cap(SAY.snow(sn.sn)) + ' in all' : cap(SAY.snow(sn.sn)) + ' by then', say: 'Plan to shovel ' + (sn.sn >= 6 ? 'twice, once partway through and again ' : '') + (/^by/.test(go2) ? go2 : 'after ' + go2) + ', with ' + SAY.snow(sn.sn) + ' of snow.' }; }
    else { var wet = D.day.filter(function (x) { return x.t + HOUR > now && x.h >= 6 && x.pop >= 40 && /rain|thunder|mix|ice/.test(x.ty); });
      if (wet.length) { var a = wet[0], z = wet[wet.length - 1], solid = wet.length >= (z.t - a.t) / HOUR * 0.6, mx = Math.max.apply(null, wet.map(function (x) { return x.pop; })), all = wet.length >= 12; out.last = { k: 'Umbrella', w: all ? 'All day' : wet.length === 1 ? 'Around ' + dayClock(a.h) : span2(a.h, z.h + 1), n: (solid ? '' : 'On and off. ') + mx + '% chance at most', say: 'Carry an umbrella' + (all ? ' all day.' : wet.length === 1 ? ' around ' + dayClock(a.h) + '.' : ' from ' + span2(a.h, z.h + 1) + '.') }; }
      else { var on = D.day.filter(function (x) { return x.t + HOUR > now && x.h >= 6 && x.h < 21; }), lo = on.reduce(function (p, x) { return !p || x.f < p.f ? x : p; }, null), hi = on.reduce(function (p, x) { return !p || x.f > p.f ? x : p; }, null); if (lo) { var coat = lo.f < 5 ? 'Every layer' : lo.f < 20 ? 'Heavy coat' : lo.f < 38 ? 'Winter coat' : lo.f < 52 ? 'A jacket' : lo.f < 64 ? 'A light layer' : hi.f >= 90 ? 'As little as you can' : 'Short sleeves'; out.last = { k: 'Wear', w: coat, n: (function (p, q1) { return 'Feels like ' + p.f + '° at ' + dayClock(p.h) + (hi.f - lo.f >= 8 ? ', ' + q1.f + '° by ' + dayClock(q1.h) : ''); })(lo.h <= hi.h || hi.f - lo.f < 8 ? lo : hi, lo.h <= hi.h ? hi : lo), say: (/^(Every|As)/.test(coat) ? cap(coat.toLowerCase()) + ' is what to wear' : coat === 'Short sleeves' ? 'Short sleeves will do' : 'You will want ' + (/^A /.test(coat) ? coat.toLowerCase() : 'a ' + coat.toLowerCase())) + (hi.f - lo.f >= 12 && lo.h < hi.h ? ' early on.' : '.') }; } } }
    return out;
  }
  function sunOf(t) { var k = ymd(t).split(/[-/]/).map(Number), y = k[0] > 31 ? k[0] : k[2], m = k[0] > 31 ? k[1] : k[0], d = k[0] > 31 ? k[2] : k[1]; try { var s = ASTRO.solarDay(y, m, d, +currentLat, +currentLon); if (s.sunrise && s.sunset) return [+s.sunrise, +s.sunset]; } catch (e) { /* fall back to 7 to 7 */ } return [t - 6 * HOUR, t + 6 * HOUR]; }
  function bestLine(b) { var r = b.r, f = Math.round(r.reduce(function (a, x) { return a + x.f; }, 0) / r.length), p = Math.max.apply(null, r.map(function (x) { return x.pop; })), w = Math.max.apply(null, r.map(function (x) { return x.w; })); return { f: f, pop: p, w: w }; }
  function segDay(st) {
    var P1 = dayPlan(); if (!P1 || (!P1.best && !P1.pm)) return false; layout('full'); var D = P1.D, b = P1.best, bl = b && bestLine(b), day = D.tomorrow ? P1.name : 'Today';
    head(D.tomorrow ? 'Plan your ' + P1.name : 'Plan your day', city() + '  ·  ' + locDTF({ weekday: 'long', month: 'long', day: 'numeric' }).format(new Date(D.noon)));
    lead(b ? (b.w === 'Poor' ? 'No good hours outside' + (D.tomorrow ? ' ' + P1.name : ' today') + '. The least bad: ' : 'Best outside: ') + span2(b.r[0].h, b.r[b.r.length - 1].h + 1) : 'What is left of the day');
    var card = function (k, w, n, m, cls) { return '<div class="tv-plan-c ' + (cls || '') + '"><span>' + esc(k) + '</span><b>' + esc(w) + '</b><p>' + esc(n) + '</p><small>' + esc(m) + '</small></div>'; }, feel = function (t) { return 'Feels like ' + (t.hi - t.lo >= 3 ? t.lo + '° to ' + t.hi + '°' : Math.round((t.lo + t.hi) / 2) + '°'); }, lv = ['ok', 'mid', 'bad'], c = [];
    if (P1.am) c.push(card(P1.work ? 'Morning commute' : 'Morning drive', P1.am.d.w, P1.am.d.n, '6 to 9 AM  ·  ' + feel(P1.am), lv[P1.am.d.bad]));
    if (b) c.push(card(b.w === 'Poor' ? 'Least bad outside' : 'Best hours outside', cap(span2(b.r[0].h, b.r[b.r.length - 1].h + 1)), 'Feels like ' + bl.f + '°, ' + (bl.pop >= 15 ? bl.pop + '% chance of ' + (b.r.some(function (x) { return x.ty === 'snow'; }) ? 'snow' : 'rain') : 'dry'), (bl.w < 4 ? 'Calm' : 'Wind ' + bl.w + ' mph') + '  ·  ' + b.w, { Good: 'ok', Fair: 'mid', Poor: 'bad' }[b.w]));
    if (P1.pm) c.push(card(P1.work ? 'Evening commute' : 'Evening drive', P1.pm.d.w, P1.pm.d.n, '4 to 7 PM  ·  ' + feel(P1.pm), lv[P1.pm.d.bad]));
    if (P1.last) c.push(card(P1.last.k, P1.last.w, P1.last.n, '', 'last'));
    var strip = D.day.filter(function (x) { return x.h >= 6 && x.h <= 21 && x.t + HOUR > Date.now(); });
    st.innerHTML = '<section class="tv-plan"><div class="tv-plan-cs n' + c.length + '">' + c.join('') + '</div><div class="tv-plan-h"><h3>Hour by hour outside</h3><div class="tv-plan-strip">' + strip.map(function (x) { var w = outWord(x), on = b && x.t >= b.r[0].t && x.t <= b.r[b.r.length - 1].t; return '<div class="' + w.toLowerCase() + (on ? ' on' : '') + '"><b>' + x.f + '°</b><i></i><span>' + esc(x.h === 12 ? 'Noon' : (x.h % 12 || 12) + (x === strip[0] || x.h === 13 || x.h === 6 ? (x.h < 12 ? ' AM' : ' PM') : '')) + '</span></div>'; }).join('') + '</div>' +
      '<div class="tv-plan-key"><span class="good">Good</span><span class="fair">Fair</span><span class="poor">Poor</span><em>Feels-like temperature, rain or snow, and wind</em></div></div>' + stamp('From the National Weather Service hourly forecast' + (typeof _secStamp !== 'undefined' && _secStamp.hourly ? ', issued ' + clock(_secStamp.hourly.ts) : '') + '. Road conditions here are what the weather suggests, not reports') + '</section>';
  }
  SCRIPT_MORE.day = function () {
    var p = dayPlan(); if (!p || !p.D.tomorrow && !p.am && !p.pm) return ''; var t = ['Planning ' + p.name + '.'], road = { 'Icy roads': 'looks icy, so leave much more time', 'Snow-covered roads': 'will be on snow-covered roads, so leave much more time', 'Slick in spots': 'could be slick in spots', 'Watch for ice': 'could have icy spots where wet roads freeze', 'Storms': 'runs into storms', 'Fog': 'may be slowed by fog', 'Wet roads': 'looks wet', 'Could be wet': 'could be wet', 'Windy': 'will be windy', 'Mostly dry': 'looks mostly dry', 'Clear going': 'looks clear' };
    var A = p.am && road[p.am.d.w], E = p.pm && road[p.pm.d.w], kind = p.work ? 'commute' : 'drive'; if (A && E && A === E) t.push('Both the morning and evening ' + kind + (/^looks/.test(A) ? 's look' + A.slice(5) : /^will/.test(A) ? 's ' + A : /^runs/.test(A) ? 's run' + A.slice(4) : 's ' + A) + '.'); else { if (A) t.push('The morning ' + kind + ' ' + A + '.'); if (E) t.push('The evening ' + kind + ' ' + E + '.'); }
    if (p.best) { var l = bestLine(p.best); t.push((p.best.w === 'Poor' ? 'It is not much of a day to be outside. The least bad hours are ' : 'The best hours to be outside are ') + span2(p.best.r[0].h, p.best.r[p.best.r.length - 1].h + 1) + ', feeling like it is ' + SAY.deg(l.f) + '.'); } if (p.last) t.push(p.last.say); return t.join(' ');
  };
  VOICED.push('day');

  /* ════ v3.182.0: Chase; built out in v3.220.0 ════
     A channel that stays on the most dangerous warned storm in the country. The warnings are the five kinds that cannot wait (tornado,
     extreme wind, severe thunderstorm, flash flood, snow squall), read every quarter minute and put in order of danger by the rule the Severe
     page uses (SEVL._rankOf: a tornado emergency first, then a considerable tornado, an observed one, a radar-indicated one, extreme wind,
     a catastrophic flash flood, a destructive thunderstorm, and so on). Of two equally dangerous, the older keeps its place, so the
     channel does not jump to every new warning: it goes at once to one that is graver than any before it (due), and else moves when the
     storm it is on ends.
     Mike, 28 December 2026, with a picture of the severe page on a flash flood at Guayama, Puerto Rico: "Cant we get the info shown here? I
     want Chase built out." Until then a storm here was a national radar picture round a dot, with five short facts; and at Guayama, which that
     picture does not reach, nothing at all. Now:
       ch-board     the six most dangerous: what, where, how long is left, how far from home. Under them, or in their place, the country's
                    biggest storms (a blizzard is no less a storm for not being one of the five kinds)
       ch-live-     one storm on the nearest radar's own data, sweep by sweep (Storm view's engine), then its rain beside its wind when it is a
                    thunderstorm; beside it the time left, what the warning says is known, where it is going, the towns in its path with times or
                    the places inside it, and what it has done so far; under it the office's own latest words
       ch-words-    the most dangerous one's warning in the forecaster's words, with every warning, change and report of the storm (the severe
                    page's own reckoning of which warnings are one storm: severe.js)
       then, when none of the five is a serious threat (serious), the biggest storm in the country: its map, cities, reports and a camera.
     Two decks of radar take turns (DECK), so the next storm's sweeps are in before its screen is. Where a radar does not answer, the
     national picture stands in as before. National goes to the first of these when it is a tornado warning ("go to the tornado"). */
  /* what both Chase and Watches put at the head of their rail: the kind, the time left and the bar it runs along */
  function evCol(ev) {   // an alert's colour where it stands beside words
    var L = [[/Hurricane|Typhoon|Storm Surge/, '#E0418F'], [/Tropical Storm/, '#C0504D'], [/Blizzard/, '#FF7A45'], [/Ice Storm|Freezing/, '#D06CF0'], [/Winter|Snow|Lake Effect/, '#6FB8FF'], [/Flash Flood/, '#3DD68C'], [/Coastal|Lakeshore|Surf/, '#5FBFE0'], [/Flood/, '#2DD4BF'], [/Wind|Gale|Storm W/, '#E8C547'], [/Fire|Red Flag/, '#FF8FA3'], [/Cold|Chill|Freeze|Frost/, '#8FD8FF'], [/Heat/, '#FF9A5A'], [/Tornado/, '#FF4D4D'], [/Thunderstorm/, '#FFD23F']];
    var x = L.filter(function (l) { return l[0].test(ev || ''); })[0]; return x ? x[1] : '#9FB9D3';
  }
  function leftText(ms) { var m = Math.max(0, Math.ceil(ms / MIN)); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + m % 60 + ' min' : ''); }
  function there(ms, z) {   // the same time where the storm is, when its clocks are not home's
    if (!z || z.off == null || !/^[A-Z]/i.test(z.ab || '')) return ''; var d = new Date(ms + z.off * HOUR), h = d.getUTCHours(), m = d.getUTCMinutes(), t = (h % 12 || 12) + ':' + (m < 10 ? '0' : '') + m + ' ' + (h < 12 ? 'AM' : 'PM');
    return t === clock(ms) ? '' : t + ' ' + z.ab + ' there';
  }
  function hero(o) {
    var now = Date.now(), d = o.b - o.a, w = d > 0 ? Math.max(0, Math.min(1, (now - o.a) / d)) * 100 : 0, th = there(o.b, o.z);
    return '<div class="cw-hero" style="--c:' + esc(o.col || '#ffcf5f') + '"><span class="ch-k" data-k="' + esc(o.k) + '">' + esc(o.tag) + '</span><b>' + esc(leftText(o.b - now)) + '</b><i>left, until ' + esc(evWhen(o.b).replace(/ today$/, '')) + (th ? ' (' + esc(th) + ')' : '') + '</i><u><s style="width:' + w.toFixed(1) + '%"></s></u></div>';
  }
  function cell(k, v, n, hot, cls) { return '<div class="' + (hot ? 'hot' : '') + (cls ? ' ' + cls : '') + '"><span>' + esc(k) + '</span><b>' + esc(v) + '</b>' + (n ? '<i>' + esc(n) + '</i>' : '') + '</div>'; }
  function trimTo(box, sel) {   // the last of these go until the rest fit
    var n = 0; while (box && box.scrollHeight > box.clientHeight + 2 && n++ < 40) { var l = box.querySelectorAll(sel); if (!l.length) break; var x = l[l.length - 1], p = x.parentNode; x.remove(); if (p && p !== box && !p.children.length && p.parentNode) { var sec = p.closest('section'); (sec && box.contains(sec) ? sec : p).remove(); } }
  }
  var CHASE = (function () {
    var C = { list: [], at: 0, p: null, err: '', said: null, on: null }, D2R = Math.PI / 180, SERIOUS = 40;
    function ok() { return typeof WARNG !== 'undefined' && typeof SEVL !== 'undefined' && !!WARNG.load && !!SEVL._rankOf; }
    function rank(l) { var now = Date.now(); return (l || []).filter(function (w) { return w && w.end > now + MIN && w.act !== 'EXP' && w.act !== 'CAN' && (w.rings || []).length; })
      .map(function (w) { return { w: w, r: SEVL._rankOf(w) }; }).sort(function (a, b) { return b.r - a.r || a.w.sent - b.w.sent; }).map(function (x) { return x.w; }); }
    function load(force) {
      if (!ok()) return Promise.resolve([]); if (C.p) return C.p; if (!force && C.at && Date.now() - C.at < 13000) return Promise.resolve(C.list);
      C.p = WARNG.load(true).then(function (l) { C.list = rank(l || C.list); C.at = Date.now(); C.err = ''; C.p = null; news(); return C.list; }, function (e) { C.err = (e && e.message) || 'no answer'; C.p = null; C.at = Date.now() - 5000; C.list = rank(C.list); return C.list; });
      return C.p;
    }
    function top(n) { return rank(C.list).slice(0, n || 3); }
    function serious(w) { return SEVL._rankOf(w) >= SERIOUS; }
    function key(w) { return String(w.key || '').replace(/[^A-Za-z0-9]/g, '').slice(-40); }
    function find(k) { var l = rank(C.list); for (var i = 0; i < l.length; i++) if (key(l[i]) === k) return l[i]; return null; }
    function spot(w) { var s = SEVL._stormNow(w, Date.now()); if (s && isFinite(s[0]) && isFinite(s[1])) return [s[1], s[0]]; var b = w.b; return b ? [(b[1] + b[3]) / 2, (b[0] + b[2]) / 2] : null; }
    function dest(la, lo, deg, mi) { var d = mi / 3958.8, b = deg * D2R, a = la * D2R, la2 = Math.asin(Math.sin(a) * Math.cos(d) + Math.cos(a) * Math.sin(d) * Math.cos(b)); return [la2 / D2R, lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(a), Math.cos(d) - Math.sin(a) * Math.sin(la2)) / D2R]; }
    function moving(w) { var m = w.mot; return m && m.kt ? 'moving ' + degName(m.to) + ' at ' + Math.round(m.kt * 1.15078 / 5) * 5 + ' mph' : ''; }
    function place(w) { var n = typeof STORMV !== 'undefined' && STORMV._t ? STORMV._t.named(w) : [], a = String(w.area || '').split(';').map(function (x) { return x.trim(); }).filter(Boolean);
      return { town: n[0] ? n[0].name : '', area: a.slice(0, 2).join(' and ') + (a.length > 2 ? ' and ' + (a.length - 2) + ' more' : ''), towns: n.slice(0, 5).map(function (x) { return x.name; }) }; }
    var COL = { tor: '#FF3B3B', svr: '#FFB02E', ew: '#E05AD6', ff: '#35D07F', sq: '#A99BFF' };   // each kind's colour, the same on the radar, in the rail and on the severe page
    function col(w) { return COL[TORN.kindOf(w).k] || w.col; }
    function office(w) { return String(w.office || '').replace(/^NWS\s+/, ''); }
    function what(w) {   // the hazard in a few words, from the warning's own tags
      var hail = '', gust = '', seen = false; (w.tags || []).forEach(function (t) { var h = /^HAIL ([\d.]+) IN/.exec(t[0]), g = /^WIND (.+)/.exec(t[0]); if (h) hail = h[1] + ' in hail'; if (g) gust = g[1].replace(/\s*MPH/i, ' mph'); if (/TORNADO OBSERVED/.test(t[0])) seen = true; });
      var k = TORN.kindOf(w).k;
      if (k === 'tor') return (w.tdt === 'CATASTROPHIC' ? 'Tornado emergency' : seen ? 'Tornado confirmed' : 'Rotation on radar') + (w.tdt === 'CONSIDERABLE' ? ', considerable damage threat' : '');
      if (k === 'ff') { var R = TORN.rain(w); return (w.fdt === 'CATASTROPHIC' ? 'Flash flood emergency' : w.fdt === 'CONSIDERABLE' ? 'Considerable flash flooding' : 'Flash flooding') + (R.fell ? ', ' + R.fell + ' in of rain so far' : ''); }
      if (k === 'sq') return 'Whiteout in a burst of snow';
      return [gust ? gust + ' wind' : k === 'ew' ? 'Wind over 115 mph' : '', hail, w.sdt === 'DESTRUCTIVE' ? 'destructive' : ''].filter(Boolean).join(', ') || 'Damaging wind or hail';
    }
    function from(w) { var p = spot(w); return p ? off(p[0], p[1]) : ''; }
    function off(a, o) { var la = +currentLat, lo = +currentLon; if (!isFinite(la) || !currentLat) return ''; var mi = miles(la, lo, a, o); return mi < 15 ? 'at ' + city() : Math.round(mi / (mi > 100 ? 10 : 1)) * (mi > 100 ? 10 : 1) + ' miles ' + degName(bearing(la, lo, a, o)) + ' of ' + city(); }
    function counts() { var by = {}, l = rank(C.list); l.forEach(function (w) { by[w.ev] = (by[w.ev] || 0) + 1; });
      return ['Tornado Warning', 'Extreme Wind Warning', 'Severe Thunderstorm Warning', 'Flash Flood Warning', 'Snow Squall Warning'].filter(function (e) { return by[e]; }).map(function (e) { return by[e] + ' ' + e.toLowerCase() + (by[e] === 1 ? '' : 's'); }); }

    /* ---------- something graver than anything before it: the channel goes there now ---------- */
    function news() {
      var t = top(1)[0], r = t ? SEVL._rankOf(t) : 0, was = C.said; C.said = { k: t ? key(t) : '', r: r };
      if (was && t && r >= SERIOUS && r > was.r && was.k !== C.said.k) { C.go = C.said.k; if (S.on && /^(chase|national)$/.test(CFG.mode) && !CFG.seg && !S.paused && !homeUrgent() && S.cur !== ALERT && S.cur !== TORNADO && C.on !== C.go) go(1, false); }
    }
    function due(list) { var k = C.go; C.go = ''; return k && /^(chase|national)$/.test(CFG.mode) && find(k) && C.on !== k ? list.filter(function (s) { return s.id === 'ch-live-' + k; })[0] || null : null; }

    /* ---------- the board ---------- */
    function showBoard(st) {
      var l = rank(C.list), six = l.slice(0, 6), c = counts(), big = NAT.big(l.length ? Math.min(3, 6 - six.length) : 4), b0 = big[0]; layout('full');
      head(l.length ? 'The most dangerous storms now' : big.length ? 'The biggest storms now' : 'No storm under a warning', 'National Weather Service warnings, read ' + (C.at ? ago(C.at) : 'now') + (C.err ? '. The last reading failed: ' + C.err : ''));
      lead(l.length ? cap(SAY.list(c)) + ' in force' + (b0 && !l.some(serious) ? '. The biggest storm: ' + b0.name : '') : 'No tornado, severe thunderstorm, flash flood or snow squall warning is in force anywhere in the country');
      st.innerHTML = '<div class="ch-board' + (six.length + big.length < 4 ? ' few' : '') + '">' + six.map(function (w, i) { var P = place(w), K = TORN.kindOf(w), hot = i === 0 && serious(w);
        return '<div class="ch-row' + (hot ? ' top' : '') + '"><span class="ch-n">' + (i + 1) + '</span><span class="ch-k" data-k="' + K.k + '">' + esc(K.T.replace(/ Warning$/, '')) + '</span><span class="ch-w"><b>' + esc(P.town || P.area || w.office || '') + '</b><small>' + esc(P.town && P.area ? P.area : 'National Weather Service ' + office(w)) + '</small></span>' +
          '<span class="ch-h"><b>' + esc(what(w)) + '</b><small>' + esc([moving(w), 'until ' + clock(w.end)].filter(Boolean).join(', ')) + '</small></span><span class="ch-t"><b>' + esc(leftText(w.end - Date.now())) + '</b><small>left</small></span><span class="ch-f">' + esc(cap(from(w))) + '</span></div>'; }).join('') +
        (l.length > 6 ? stamp('And ' + (l.length - 6) + ' more. The order is by danger; of two alike, the one issued first.') : '') +
        (big.length ? (six.length ? '<h3 class="ch-sub">The biggest storms in the country</h3>' : '') + big.map(function (s) {
          return '<div class="ch-row big' + (s.gust ? '' : ' nog') + '"><span class="ch-n"><i style="--c:' + esc(s.col) + '"></i></span><span class="ch-k" data-k="big" style="--c:' + esc(s.col) + '">' + esc(s.ev.replace(/ Warning$/, '')) + '</span><span class="ch-w"><b>' + esc(s.name) + '</b><small>' + esc(s.region) + '</small></span><span class="ch-h"><b>' + esc(s.say) + '</b><small>' + esc(s.also) + '</small></span>' + (s.gust ? '<span class="ch-t"><b>' + s.gust + ' mph</b><small>top gust now</small></span>' : '') + '<span class="ch-f">' + esc(s.from) + '</span></div>'; }).join('')
        : six.length ? '' : '<div class="tv-msg">When a warning is issued, this channel goes to it within a minute.</div>') + '</div>';
      trimTo(q('.ch-board', st), '.ch-row.big');
    }

    /* ---------- the radar: two decks of Storm view's engine, one on air and one getting ready ---------- */
    var DECK = [], SEV = { _S: { list: [], d: { warn: [], lsr: [] }, follow: null, note: '' } }, LS = { at: 0 };
    function scaleNow() { var c = q('#tvEl .tv-c'), r = c && c.getBoundingClientRect(); return r && c.offsetWidth ? r.width / c.offsetWidth : 1; }
    function mk1() {
      var box = document.createElement('div'), d = { el: box, key: '', at: 0, on: false, shot: 'wide' }; box.className = 'chx-stv';
      d.view = STORMV.make({ root: box, sev: SEV, opt: { panes: 'ref', srv: true, cells: true, lsr: true, ltg: false, others: true, trk: true },
        k: function () { return $('tvEl').classList.contains('upright') ? 2.4 : 2; }, res: function () { return scaleNow() * Math.min(window.devicePixelRatio || 1, 2); }, skip: function () { return ''; },
        frame: function (w, pos) { return frame(d, w, pos); }, cap: function (el, name, f, V) { caption(d, el, name, f, V); }, changed: function () { if (d.on) side(); } });
      return d;
    }
    function wait() { var w = q('#tvEl .chx-wait'); if (!w) { w = document.createElement('div'); w.className = 'chx-wait'; w.setAttribute('aria-hidden', 'true'); q('#tvEl .tv-c').appendChild(w); } return w; }
    function deck(k, make) {   // the deck that has this storm; else one that is free: not on air, and not holding a storm that is about to be
      var i, now = Date.now(); for (i = 0; i < DECK.length; i++) if (DECK[i].key === k && DECK[i].view.on()) return DECK[i]; if (!make) return null;
      if (DECK.length < 2) { DECK.push(mk1()); return DECK[DECK.length - 1]; }
      var free = DECK.filter(function (d) { return !d.on && (make === 'now' || !d.key || now - d.at > 100000 || !find(d.key)); })[0]; return free || null;
    }
    function feed() { var l = C.list.map(function (w) { var x = Object.assign({}, w); x.col = col(w); return x; }); SEV._S.list = l; SEV._S.d.warn = l; DECK.forEach(function (d) { if (d.view.on()) d.view.data(); }); }
    function reports() { if (Date.now() - LS.at < MIN) return; LS.at = Date.now(); SEVL._lsr().then(function (l) { SEV._S.d.lsr = l || []; feed(); side(); }, function () { /* the storm is shown without them */ }); }
    function open(d, w) { d.key = key(w); d.at = Date.now(); d.shot = 'wide'; if (!d.on) wait().appendChild(d.el); feed(); d.view._S.opt.panes = 'ref'; d.view.open(w.key); }
    function rest(all) { DECK.forEach(function (d) { if (all || !d.on) { if (d.view.on()) d.view.close(); d.key = ''; } }); }
    function frame(d, w, pos) {
      var b = w.b, half = TORN.kindOf(w).k === 'tor' ? 14 : 22, c = pos || [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; if (d.shot === 'close') return { ctr: c, half: 13 };
      if (pos && w.mot && w.mot.kt) { var a = dest(pos[1], pos[0], w.mot.to, Math.min(22, w.mot.kt * 1.15078 * 0.4)); b = [Math.min(b[0], a[1], pos[0]), Math.min(b[1], a[0], pos[1]), Math.max(b[2], a[1], pos[0]), Math.max(b[3], a[0], pos[1])]; }   // where it is and where it will be in 25 minutes
      var m = q('.stv-pane:not([hidden]) .stv-map', d.el), asp = m && m.clientHeight ? m.clientWidth / m.clientHeight : 1.7, ctr = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], kx = 69.05 * Math.cos(ctr[1] * D2R);
      return { ctr: ctr, half: Math.max(half, Math.min(110, Math.max((b[2] - b[0]) / 2 * kx, (b[3] - b[1]) / 2 * 69.05 * asp) * 1.22)) };
    }
    function old(s) { return s < 90 ? s + ' seconds ago' : Math.round(s / 60) + ' minutes ago'; }
    function caption(d, el, name, f, V) {
      var last = V.frames[V.frames.length - 1], live = f && f === last, age = f ? Math.round((Date.now() - f.t) / 1000) : 0, id = V.site ? V.site.id.toUpperCase() : '';
      el.innerHTML = '<b>' + (name === 'REF' ? 'Rain' : 'Wind') + '</b>' + (f ? '<i class="' + (live && age < 420 ? 'on' : '') + '">' + (!live ? 'Loop' : age < 420 ? 'Latest' : 'Delayed') + '</i><span>' + esc(id + ', ' + clock(f.t) + (live ? ', ' + old(age) : '')) + '</span>' : '<span>' + esc(id) + '</span>') + (name === 'REF' ? '' : '<small>Green blows toward the radar, red away</small>');
    }
    function prep(k) {
      return load().then(function () {
        var w = find(k); if (!w) return false; hist(w); reports(); if (isFF(w) && flOk(w)) return Promise.race([flLoad(w).then(function () { return true; }, function () { return true; }), new Promise(function (r) { setTimeout(function () { r(true); }, 15000); })]); if (typeof STORMV === 'undefined' || !STORMV.make) return true; var d = deck(k, true);
        if (!d) { setTimeout(function () { if (S.preps) delete S.preps['ch-live-' + k + '|' + placeKey()]; }, 50); return true; }   // both decks are spoken for: asked again when the screen before it is on
        if (d.key !== k || !d.view.on()) open(d, w);
        return new Promise(function (res) { var t0 = Date.now(), lim = CFG.fast ? 1500 : 12000; (function look() { var V = d.view._S; if (d.key !== k || V.frames.length > 1 || (V.frames.length && Date.now() - t0 > 5000) || Date.now() - t0 > lim) { res(true); return; } setTimeout(look, 200); })(); });
      });
    }

    /* ---------- what the storm has done: its warnings, their changes, and the reports ---------- */
    var H = {}, js = null;
    function portal() {   // severe.js holds the rule for which warnings are one storm; only the file is fetched, nothing of it opens
      if (typeof SEVERE !== 'undefined') return Promise.resolve(); return js || (js = new Promise(function (res, rej) { var s = document.createElement('script'); s.src = '/severe.js?v=' + APP_VERSION; s.onload = res; s.onerror = function () { js = null; rej(new Error('severe.js')); }; document.head.appendChild(s); }));
    }
    function hist(w) {
      var k = key(w), h = H[k] || (H[k] = { at: 0, sent: 0, p: null, l: null, n: 1 }); if (h.p || (h.sent === w.sent && Date.now() - h.at < 4 * MIN)) return h.p || Promise.resolve(h);
      Object.keys(H).forEach(function (x) { if (x !== k && Date.now() - H[x].at > 2 * HOUR && !H[x].p) delete H[x]; });
      if (!h.l) read(h, w, []);   // its own message at once; the rest when it comes
      var sts = {}; String(w.area || '').split(';').forEach(function (a) { var m = /,\s*([A-Z]{2})\s*$/.exec(a); if (m) sts[m[1]] = 1; });
      var t0 = Math.min(w.issued, h.back || Infinity, Date.now() - 3 * HOUR) - 10 * MIN, iso = function (t) { return new Date(t).toISOString().slice(0, 19) + 'Z'; };
      var kinds = /Tornado|Thunderstorm/.test(w.ev) ? 'Tornado Warning,Severe Thunderstorm Warning' : w.ev;
      var u = 'https://api.weather.gov/alerts?status=actual&limit=500&event=' + encodeURIComponent(kinds) + (Object.keys(sts).length ? '&area=' + Object.keys(sts).join(',') : '') + '&start=' + iso(t0) + '&end=' + iso(Date.now() + 5 * MIN);
      h.p = Promise.all([netFetch(u, { headers: { Accept: 'application/geo+json' } }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }), portal()]).then(function (r) { read(h, w, (r[0] && r[0].features) || []); }, function (e) { console.warn('[TV] the storm\u2019s earlier warnings: ' + ((e && e.message) || e)); read(h, w, []); })
        .then(function () { h.p = null; h.at = Date.now(); h.sent = w.sent; if (h.first && h.first < t0 && !h.back) { h.back = h.first; h.at = 0; return hist(w); } side(); return h; });   // a warning extended for hours names only its last messages: asked again from its first
      return h.p;
    }
    function read(h, w, fs) {
      var T = typeof SEVERE !== 'undefined' && /^[a-z]{4}-[a-z]{2}w-\d+$/.test(w.key) ? SEVERE._t : null, out = [], keys = [w.key], by = {}; by[w.key] = { ms: [w] };
      if (T) { var B = T.book(); fs.forEach(function (f) { try { T.take(B, f); } catch (e) { /* one it cannot read is left out */ } }); T.put(B, w); T.link(B); by = B.by; var s = B.own[w.key]; if (s) { keys = s.keys; h.t0 = s.t0; var P = s.nodes || [], mi = 0; for (var i = 1; i < P.length; i++) mi += T.miles(P[i - 1].p, P[i].p); h.mi = mi; } }
      keys.forEach(function (k) {
        var e = by[k], was = null, last = null; if (!e) return;
        e.ms.forEach(function (x, i) {
          if (k === w.key && x.issued && (!h.first || x.issued < h.first)) h.first = x.issued;
          var hd = T ? T.threat(x).head : TORN.kindOf(x).T, r = SEVL._rankOf(x), ar = String(x.area || '').split(';').slice(0, 2).join(' and ').trim(), longer = was && x.end - was.end > 5 * MIN, ext = longer ? 'extended to ' + clock(x.end) : '', row = { t: x.sent, col: col(x), k: TORN.kindOf(x).k, s: ar };
          if (!i) { row.h = x.ev + (x.upd ? '' : ' issued'); row.t = x.issued || x.sent; }
          else if (r > was.r + 4) row.h = 'Raised to ' + hd.toLowerCase() + (ext ? ', ' + ext : ''); else if (r < was.r - 4) row.h = cap(ext || 'updated') + ', now ' + (/^Tornado/.test(hd) ? hd.toLowerCase() : hd.toLowerCase() + ' without the damage tag'); else if (ext) row.h = cap(ext); else { was = { r: r, end: x.end }; last = { t: x.sent, col: col(x), k: row.k, h: 'Still in force: updated', s: ar }; return; }
          was = { r: r, end: x.end }; last = null; out.push(row); });
        if (last && k === w.key) out.push(last);
        if (e.can && e.ms.length && e.can > e.ms[e.ms.length - 1].sent && e.can < e.ms[e.ms.length - 1].end) out.push({ t: e.can, col: '#8FA1B8', h: e.ms[0].ev + ' cancelled', s: '' }); });
      h.n = keys.length; h.l = out.sort(function (a, b) { return b.t - a.t; });
    }
    function lsrOf(w) {   // the reports from inside the warning since a little before it was issued
      return (SEV._S.d.lsr || []).filter(function (r) { return r.t > w.issued - 25 * MIN && (w.rings || []).some(function (g) { return inRing(r.lo, r.la, g); }); }).map(function (r) {
        return { t: r.t, col: r.k[2], rep: r.k[1], h: cap(String(r.text || '').toLowerCase().replace(/\btstm\b/g, 'thunderstorm').replace(/\bwnd\b/g, 'wind').replace(/\bgst\b/g, 'gust').replace(/\bdmg\b/g, 'damage')) + (+r.mag ? ', ' + r.mag + ' ' + String(r.unit || '').toLowerCase().replace(/^inch.*/, 'in') : ''), s: [lsrTown(r.city), r.st].filter(Boolean).join(', '), more: r.remark || '' }; });
    }
    function since(w) { var h = H[key(w)]; return Math.min(w.issued, (h && h.first) || Infinity); }
    function log(w) { var h = H[key(w)]; return ((h && h.l) || []).concat(lsrOf(w)).sort(function (a, b) { return b.t - a.t; }); }
    function logHtml(l, more) { return '<ol class="cw-log">' + l.map(function (x) { return '<li style="--c:' + esc(x.col || '#fff') + '"><time>' + esc(clock(x.t)) + '</time><i' + (x.rep ? ' class="rep"' : '') + '>' + esc(x.rep || '') + '</i><div><b>' + esc(x.h) + '</b>' + (x.s ? '<span>' + esc(x.s) + '</span>' : '') + (more && x.more ? '<em>' + esc(clip(String(x.more).replace(/\s+/g, ' '), 150)) + '</em>' : '') + '</div></li>'; }).join('') + '</ol>'; }

    /* ════ v3.233.0: a flash flood warning, shown for what it is ════
       Mike, 30 December 2026, with a picture of the one for the Timber burn area at Big Sur: "Flash Flooding showing a very close look that really doesn't show
       anything - doesn't even show the warning text, etc. Storms really need to be improved." It had one radar's sweep 18 miles across, one town, and one sentence.
       Its warning told of debris flows off a burn scar, Highway 1, the campground at Pfeiffer Big Sur, and to get away from burned ground: none of it was on air.
       Rain that floods is told by where it is and how much has come down, not by a storm's shape, so this kind has a screen of its own:
         the ground    about 80 miles of it: roads with their numbers, towns, coast, this warning in bold and every flash flood warning round it
         two pictures  the last hour of radar, then the rain of the last six hours by radar and gauges (NOAA's MRMS, 1 km), by turns
         in the way    the danger, what is in the way and what to do, from the warning's own text
         beside it     the time left, the most rain measured inside it, how it is known, the warnings near it
       Warnings within 75 miles of a graver one are told on its screen, not on one each. */
    function isFF(w) { return TORN.kindOf(w).k === 'ff'; }
    function mid(w) { return [(w.b[1] + w.b[3]) / 2, (w.b[0] + w.b[2]) / 2]; }
    function nearFF(w) { var a = mid(w); return rank(C.list).filter(function (x) { if (x === w || x.key === w.key || !isFF(x)) return false; var b = mid(x); return miles(a[0], a[1], b[0], b[1]) <= 75; }); }
    function told(list) {   // the warnings that get a screen: a flash flood warning near one already in the list is on that one's
      var o = []; list.forEach(function (w) { if (isFF(w) && o.some(function (x) { var a = mid(w), b = mid(x); return isFF(x) && miles(a[0], a[1], b[0], b[1]) <= 75; })) return; o.push(w); }); return o;
    }
    function flat(t) { return String(t || '').replace(/\s+/g, ' ').trim(); }
    function sents(t) { return flat(t).replace(/\b(St|Mt|Ft|Hwy|Rd|Dr|Jr|No|Co)\. /g, '$1.\u00A0').split(/(?<=[.!?])\s+(?=[A-Z])/).map(function (s) { return s.trim(); }).filter(Boolean); }
    function floodText(w) {   // the warning's own text, taken apart: { danger, runs, way, act, where, burn }
      var d = String(w.desc || '').replace(/\r/g, ''), one = flat(d), S1 = sents(w.instr), pick = function (re, L) { return L.filter(function (s) { return re.test(s); }); };
      var forP = /Warning for\.\.\.\s*([\s\S]*?)(?:\n\s*\n|$)/i.exec(d), where = forP ? forP[1].split(/\.\.\.|\n/).map(function (x) { return x.replace(/\s+in$/i, '').trim(); }).filter(Boolean) : [], burn = /\b(?:the\s+)?([A-Z][\w'-]*(?:\s+[A-Z][\w'-]*){0,3})\s+burn\s+(?:area|scar)/i.exec(where.join('. ') || one);
      var burned = !!burn || /burn (?:area|scar)/i.test(one), name = burn ? burn[1].replace(/^the\s+/i, '') : '', hz = TORN.said(w, 'HAZARD'), dam = /\bdam\b[^.]*\b(?:fail|breach)/i.test(one);
      var life = /life[- ]threatening|particularly dangerous|catastrophic/i.test(hz + ' ' + TORN.said(w, 'IMPACT')) || /CONSIDERABLE|CATASTROPHIC/.test(w.fdt || ''), flow = /debris flow|mudslide|mud slide/i.test(one);
      var danger = (w.fdt === 'CATASTROPHIC' ? 'Flash flood emergency' : life ? 'Life-threatening flash flooding' : 'Flash flooding') + (dam ? ' below a failing dam' : '') + (flow ? ', with debris flows' + (burned ? ' off burned ground' : '') : burned ? ' on burned ground' : '');
      var runs = pick(/debris flow (?:moving|can|will)|will result in debris|moving through/i, sents(one.replace(/HAZARD\.\.\.[\s\S]*/, ''))).slice(0, 2).join(' ');
      var way = pick(/^(?:Impacted areas|Other areas|Areas (?:impacted|affected)|Locations? )|\b(?:include|including)\b.*\b(?:Highway|Road|Route|Interstate|Campground|Creek|Canyon|River)/i, S1).map(function (s) { return s.replace(/^(?:Impacted areas include|Other areas impacted include|Areas impacted include)\s*/i, '').replace(/^(?:locations along|areas near)\s+/i, '').replace(/\bmaker\b/g, 'marker').replace(/\.$/, ''); });
      var act = pick(/^(?:Move|Turn|Do not|Don't|Avoid|Stay|Seek|Get|Evacuate|Leave|Be especially|If you|Climb|This is a)/i, S1);
      return { danger: danger, runs: runs, way: way, act: act, where: where, burn: burned ? (name ? name + ' burn area' : 'burn area') : '', life: life };
    }
    function townsOf(w) { return ((typeof STORMV !== 'undefined' && STORMV._t && STORMV._t.named(w)) || []).map(function (x) { return x.name; }).filter(function (n) { return !/^(?:mainly|mostly|portions|rural|some)\b/i.test(n); }); }
    function ffName(w) { var T = floodText(w), n = townsOf(w); return T.burn ? T.burn : n[0] ? andList(n.slice(0, 2)) : String(w.area || '').split(';')[0].trim(); }
    function bigCity(p) { var ov = typeof STORMZ !== 'undefined' && STORMZ._S && STORMZ._S.base && STORMZ._S.base.ov, b = null; ((ov && ov.cities) || []).forEach(function (c) { if (c[3] < 90) return; var d = miles(p[0], p[1], c[1], c[2]), s = d - Math.min(40, c[3] / 25); if (d < 160 && (!b || s < b.s)) b = { s: s, d: d, c: c }; }); return b; }
    function bigNear(p) {   // where it is, from a city people know: "35 miles south of Salinas"
      var b = bigCity(p); return !b ? '' : b.d < 8 ? 'in the ' + b.c[0] + ' area' : Math.round(b.d / (b.d < 30 ? 1 : 5)) * (b.d < 30 ? 1 : 5) + ' miles ' + degName(bearing(b.c[1], b.c[2], p[0], p[1])) + ' of ' + b.c[0];
    }
    function flFrame(w, H) {   // the ground to show: the warning, the ones near it and the nearest city people know, as far as they fit in 92 miles to either side
      var b = w.b.slice(), half = function (x) { var kx = Math.cos((x[1] + x[3]) / 2 * D2R) * 69.05; return Math.max((x[2] - x[0]) / 2 * kx * 1.16, (x[3] - x[1]) / 2 * 69.05 * 1000 / H * 1.3); }, add = function (x) { var n = [Math.min(b[0], x[0]), Math.min(b[1], x[1]), Math.max(b[2], x[2]), Math.max(b[3], x[3])]; if (half(n) <= 92) b = n; }, c = bigCity(mid(w)), a = mid(w);
      if (c) add([c.c[2] - 0.08, c.c[1] - 0.09, c.c[2] + 0.08, c.c[1] + 0.09]); nearFF(w).map(function (x) { var m = mid(x); return [miles(a[0], a[1], m[0], m[1]), x.b]; }).sort(function (x, y) { return x[0] - y[0]; }).forEach(function (x) { add(x[1]); }); return { la: (b[1] + b[3]) / 2, lo: (b[0] + b[2]) / 2, mi: Math.round(Math.max(30, Math.min(90, half(b)))) };
    }
    var FL = { m: {} };
    function flOk(w) { var p = mid(w); return typeof STORMZ !== 'undefined' && !!(STORMZ.tv && STORMZ.tv.rainIn) && p[0] > 24 && p[0] < 50 && p[1] > -126 && p[1] < -66; }   // the lower 48: elsewhere (Puerto Rico, Hawaii) the nearest radar, as before
    function flRoom() { var st = stage(), w = (st && st.clientWidth) || 1430, h = (st && st.clientHeight) || 780, say = $('tvEl').classList.contains('upright') ? 330 : Math.min(330, Math.round(h * 0.38)); return { w: w, h: h, say: say, H: Math.round(1000 * (h - say) / w) }; }
    function flLoad(w, R1) {
      R1 = R1 || flRoom(); var N1 = nearFF(w), fr = flFrame(w, R1.H), mi = fr.mi, k = key(w) + '|' + R1.H, c = FL.m[k];
      if (c && c.sent === w.sent && Date.now() - c.at < 4 * MIN) return c.p; Object.keys(FL.m).forEach(function (x) { if (Date.now() - FL.m[x].at > 10 * MIN) delete FL.m[x]; });
      var sts = {}; [w].concat(N1).forEach(function (x) { String(x.area || '').split(';').forEach(function (s) { var m = /,\s*([A-Z]{2})\s*$/.exec(s); if (m) sts[m[1]] = 1; }); });
      var st0 = { key: 'ff', stList: Object.keys(sts), alerts: [], counties: [] }, m0 = { la: fr.la, lo: fr.lo, name: '\u00A0' };
      c = FL.m[k] = { at: Date.now(), sent: w.sent }; c.p = STORMZ.tv.placeLoad(st0, m0, R1.H, mi).then(function (X) {
        var late = new Promise(function (r) { setTimeout(function () { r(null); }, 11000); }), rn = function (n) { return Promise.race([STORMZ.tv.rainIn(n, X.box, w.rings).catch(function (e) { console.warn('[TV] flood rain, ' + n + ' h: ' + (e && e.message || e)); return null; }), late]); };
        return Promise.all([rn(6), rn(1)]).then(function (r) { return { X: X, st: st0, m: m0, six: r[0], one: r[1], H: R1.H }; }); });
      c.p.catch(function () { delete FL.m[k]; }); return c.p;
    }
    function inch1(v) { return v < 0.095 ? v.toFixed(2) : v.toFixed(1); }
    function flRail(w, d) {
      var T = floodText(w), R1 = TORN.rain(w), N1 = nearFF(w), a = [], six = d && d.six, one = d && d.one, src = TORN.said(w, 'SOURCE').replace(/\.$/, ''), g = [], L = log(w).filter(function (x) { return x.rep || !/^Still in force/.test(x.h); });
      a.push(hero({ k: 'ff', tag: 'Flash Flood Warning', col: col(w), a: since(w), b: w.end, z: w.z }));
      if (six && six.most >= 0.05) g.push(cell('Most rain in 6 hours', inch1(six.most) + ' in', 'Inside, to ' + clock(six.at), six.most >= 2)); else if (R1.fell) g.push(cell('Rain so far', R1.fell + ' in', 'By the warning'));
      if (one && one.most >= 0.02) g.push(cell('Heaviest in one hour', inch1(one.most) + ' in', 'To ' + clock(one.at), one.most >= 0.75)); else if (R1.rate) g.push(cell('Rain rate', R1.rate.replace(' in in ', ' in / '), 'Expected'));
      if (w.fdt) g.push(cell('Damage threat', cap(w.fdt.toLowerCase()), w.fdt === 'CATASTROPHIC' ? 'The highest there is' : 'By the warning', true)); g.push(cell('Flooding', R1.going || /ongoing/i.test(w.desc || '') ? 'Under way or near' : 'Expected soon', src, R1.going)); if (R1.more) g.push(cell('Still to come', R1.more + ' in', 'Possible'));
      a.push('<div class="tor-known cw-known">' + g.slice(0, 4).join('') + '</div>');
      if (N1.length) a.push('<section class="fl-near"><h3>' + (N1.length === 1 ? 'Also under a warning here' : N1.length + ' more flood warnings here') + '</h3><ol>' + N1.slice(0, 4).map(function (x) { return '<li><b>' + esc(ffName(x)) + '</b><span>until ' + esc(clock(x.end)) + '</span></li>'; }).join('') + '</ol></section>');
      if (L.length) a.push('<section><h3>So far</h3>' + logHtml(L.slice(0, 4)) + '</section>'); a.push('<p class="tv-stamp">' + esc(cap(from(w))) + '</p>'); return a.join('');
    }
    function flSay(w) {
      var T = floodText(w), n = townsOf(w), way = T.way.length ? T.way : n.length ? [andList(n.slice(0, 9)) + (n.length > 9 ? ' and ' + (n.length - 9) + ' more' : '')] : T.where.length ? [T.where.join(', ')] : [], act = T.act.length ? T.act : ['Turn around at a flooded road. Move to higher ground.'];
      var ul = function (L) { return '<ul>' + L.map(function (x) { return '<li>' + esc(cap(TORN.times(x))) + '</li>'; }).join('') + '</ul>'; }, latest = T.runs || TORN.latest(w) || TORN.said(w, 'IMPACT');
      return '<div class="fl-danger">' + esc(T.danger) + '</div><div class="fl-cols"><section><h3>The warning</h3><p>' + esc(clip(latest, 460)) + '</p></section><section><h3>In the way</h3>' + ul(way.slice(0, 4)) + '</section><section class="act"><h3>What to do</h3>' + ul(act.slice(0, 4)) + '</section></div>';
    }
    function flSide() { var w = C.on && find(C.on), b = q('.cw-rail', rail()), c = FL.now; if (!w || !b) return; var h = flRail(w, c && c.k === C.on ? c.d : null); if (b._h !== h) { b._h = h; b.innerHTML = h; trimTo(b, '.cw-log li'); trimTo(b, '.fl-near li'); trimTo(b, '.cw-known > div'); } }
    function showFlood(k, st, r) {
      var w = find(k); if (!w) return false; var my = S.seq, p = mid(w), N1 = nearFF(w), T = floodText(w), n = townsOf(w), at = bigNear(p); layout('map'); hist(w); C.on = k; FL.now = null;
      var stt = (/,\s*([A-Z]{2})\s*$/.exec(String(w.area || '').split(';')[0]) || [])[1] || ''; head('Flash Flood Warning: ' + ffName(w) + (stt ? ', ' + stt : ''), ['Issued by ' + office(w) + ' at ' + clock(w.sent), 'until ' + clock(w.end)].join('; ')); lead([cap(at), N1.length ? (N1.length === 1 ? 'one more flood warning nearby' : N1.length + ' more flood warnings nearby') : ''].filter(Boolean).join(', with '));
      r.innerHTML = '<div class="cw-rail"></div>'; var R1 = flRoom(); st.innerHTML = '<div class="fl" style="grid-template-rows:minmax(0,1fr) ' + R1.say + 'px"><div class="fl-map"><div class="state-load">Loading the map\u2026</div></div><div class="fl-say">' + flSay(w) + '</div></div>'; flSide(); fitSay(q('.fl-say', st));
      clearInterval(C.tick); C.tick = setInterval(function () { if (my !== S.seq || C.on !== k) { clearInterval(C.tick); return; } flSide(); }, 5000);
      return flLoad(w, R1).then(function (d) {
        if (my !== S.seq) return; FL.now = { k: k, d: d }; flSide(); var sy = q('.fl-say', st); sy.innerHTML = flSay(w); fitSay(sy); var box = q('.fl-map', st), polys = N1.map(function (x) { return { rings: x.rings, col: col(x), name: ffName(x) }; }).concat([{ rings: w.rings, col: col(w), main: true, name: ffName(w) }]), px = Math.min(2400, box.clientWidth * (window.devicePixelRatio || 1)), V = [];
        box.innerHTML = '';
        var add = function (o) { var el = document.createElement('div'); el.className = 'regmap-stage fl-view'; box.appendChild(el); STORMZ.tv.placeDraw(el, d.st, d.m, Object.assign({}, d.X, o.radar ? {} : { radar: null }), Object.assign({ px: px, polys: polys, bare: true }, o)); V.push(el); };
        if (d.X.radar) add({ radar: true, said: function (t, last) { return '<b>' + (last ? 'Radar now' : 'Radar') + '</b> ' + esc(clock(t)); } });
        if (d.six && d.six.most >= 0.05) add({ sample: d.six.at2, pin: d.six.pin ? { la: d.six.pin[0], lo: d.six.pin[1], text: inch1(d.six.most) + ' in' } : null, title: '<b>Rain, last 6 hours</b> to ' + esc(clock(d.six.at)) + ', inches' });
        if (!V.length) add({ title: '<b>Radar</b> not available' });
        V.forEach(function (e, i) { e.classList.toggle('on', !i); }); if (V.length > 1) { var i = 0, turn = function () { if (my !== S.seq || !V[0].isConnected) return; if (!S.paused) { i = (i + 1) % V.length; V.forEach(function (e, j) { e.classList.toggle('on', j === i); }); } setTimeout(turn, 9000); }; setTimeout(turn, CFG.fast ? 2500 : 10000); }
      }, function (e) { console.warn('[TV] flood map: ' + (e && e.message || e)); if (my === S.seq) q('.fl-map', st).innerHTML = '<div class="tv-msg">The map did not load. The warning is below.</div>'; });
    }
    function fitSay(b) {   // the type as large as its text allows; then the longest column gives way, a little at a time. What to do goes last, and its first line never
      if (!b) return; var over = function () { return b.scrollHeight > b.clientHeight + 2; }, k = 0, fs = 28; do { b.style.setProperty('--fs', --fs + 'px'); } while (over() && fs > 22);
      var cut = function (e, n) { var t = e.textContent; if (t.length < n + 60) return false; e.textContent = t.slice(0, t.length - n).replace(/[\s,.;\u2026]+\S*$/, '') + '\u2026'; return true; };
      while (over() && k++ < 60) { var S1 = [].slice.call(b.querySelectorAll('section')).map(function (x) { var l = x.lastElementChild; return { x: x, h: l.getBoundingClientRect().height, L: x.querySelectorAll('li') }; }).sort(function (a, c) { return c.h - a.h; });
        if (!S1.some(function (o) { var last = o.L[o.L.length - 1]; if (!last) return cut(q('p', o.x), 24); if (o.x.classList.contains('act')) { if (o.L.length < 2) return false; last.remove(); return true; } if (cut(last, 24)) return true; if (o.L.length > 1) { last.remove(); return true; } return false; })) break; }
    }

    /* ---------- one storm ---------- */
    function people(d, w) {
      var A = d && d.view._S.A; if (!A || !A.places || !A.places.length) return null; if (d.pop && d.pop.k === w.key + w.sent) return d.pop.n; var n = 0, b = w.b;
      A.places.forEach(function (c) { if (c[2] >= b[0] && c[2] <= b[2] && c[1] >= b[1] && c[1] <= b[3] && w.rings.some(function (g) { return inRing(c[2], c[1], g); })) n += (+c[3] || 0) * 1000; }); d.pop = { k: w.key + w.sent, n: n }; return n;
    }
    function round2(n) { if (n < 1000) return String(Math.round(n / 10) * 10); var p = Math.pow(10, Math.floor(Math.log(n) / Math.LN10) - 1); return (Math.round(n / p) * p).toLocaleString('en-US'); }
    function sideHtml(w, d) {
      var K = TORN.kindOf(w), P = place(w), mv = moving(w), n = people(d, w), path = d && K.k !== 'ff' && d.view.on() ? d.view.pathTowns(w).slice(0, 4) : [], L = log(w), h = H[key(w)], a = [];
      a.push(hero({ k: K.k, tag: K.T, col: col(w), a: since(w), b: w.end, z: w.z }));
      a.push('<div class="tor-known cw-known">' + TORN.known(w) + (mv ? cell('Moving', cap(degName(w.mot.to)), 'At ' + Math.round(w.mot.kt * 1.15078 / 5) * 5 + ' mph') : '') + (n ? cell('Towns inside', 'About ' + round2(n), 'People') : '') + '</div>');
      if (path.length) a.push('<section class="cw-path"><h3>In its path</h3><ol>' + path.map(function (x) { return '<li><b>' + esc(x.name) + '</b><span>' + (x.eta <= 1 ? 'Now' : esc(clock(Date.now() + x.eta * MIN))) + '</span></li>'; }).join('') + '</ol></section>');
      else if (P.towns.length > 1) a.push('<section class="cw-in"><h3>In the warning</h3><p>' + esc(andList(P.towns)) + '</p></section>');
      if (L.length) a.push('<section><h3>So far' + (h && h.n > 1 ? ': ' + h.n + ' warnings' + (h.mi > 15 ? ', about ' + Math.round(h.mi / 5) * 5 + ' miles' : '') : '') + '</h3>' + logHtml(L.slice(0, 6)) + '</section>');
      a.push('<p class="tv-stamp">' + esc([cap(from(w)), 'issued by ' + office(w)].filter(Boolean).join('; ')) + '</p>'); return a.join('');
    }
    function side() {   // the rail and the words under the radar, drawn again when something in them has changed
      if (q('.fl', stage())) { flSide(); return; } var w = C.on && find(C.on), r = rail(), b = r && q('.cw-rail', r); if (!w || !b) return; var d = deck(C.on), h = sideHtml(w, d); if (b._h === h) return; b._h = h; b.innerHTML = h;
      trimTo(b, '.cw-log li, .cw-in'); trimTo(b, '.cw-path li, .cw-in'); trimTo(b, '.cw-known > div');
      var s = q('.chx-say', stage()), t = words(w), td = todo(w); if (s && s._h !== t + td) { s._h = t + td; s.innerHTML = !t ? '' : '<b>' + esc('National Weather Service ' + office(w) + ', ' + clock(w.sent)) + '</b><p>' + esc(t) + '</p>' + (td ? '<p class="chx-do"><b>What to do</b> ' + esc(td) + '</p>' : ''); }
    }
    function todo(w) { return clip(sents(w.instr).filter(function (s) { return !/^(?:This is|This storm|For your|Repeat)/i.test(s); })[0] || '', 150); }   // v3.233.0: every kind of warning says what to do
    function words(w) { var t = TORN.latest(w) || TORN.said(w, 'HAZARD') || (String(w.desc || '').split(/\n\s*\n/).map(function (x) { return x.replace(/\s+/g, ' ').trim(); }).filter(function (x) { return x.length > 40 && !/^\*|locations impacted|^[A-Z]{6}$/i.test(x); })[0] || ''); return clip(t, 430); }
    function titleOf(w) {   // a warning far from home says where in its title: "Tornado Warning" alone reads as home's
      var P = place(w), st2 = (/,\s*([A-Z]{2})\s*$/.exec(String(w.area || '').split(';')[0]) || [])[1] || ''; return TORN.kindOf(w).T + (P.town ? ' near ' + P.town + (st2 ? ', ' + st2 : '') : P.area ? ' for ' + String(w.area).split(';')[0].trim() : '');
    }
    function names(w) { var P = place(w), mv = moving(w); head(titleOf(w), 'Until ' + clock(w.end) + ', National Weather Service ' + office(w) + '. Times are ' + city() + '\u2019s'); lead(cap((P.town ? 'Near ' + P.town : P.area) + (mv ? ', ' + mv : '') + ': ' + what(w).charAt(0).toLowerCase() + what(w).slice(1))); }
    function twoShots(w) { return /^(tor|svr|ew)$/.test(TORN.kindOf(w).k); }
    function showLive(k, st, r) {
      var w = find(k), p = w && spot(w); if (!p) return false; if (isFF(w) && flOk(w)) return showFlood(k, st, r); var my = S.seq, d = typeof STORMV !== 'undefined' && STORMV.make ? deck(k, 'now') : null, V = d && d.view._S;
      layout('map'); names(w); hist(w); C.on = k; r.innerHTML = '<div class="cw-rail"></div>'; st.innerHTML = '<div class="chx"><div class="chx-map"></div><div class="chx-say"></div></div>';
      var beat = function () { if (my !== S.seq || C.on !== k) { clearInterval(C.tick); return; } var x = find(k), hr = q('.cw-hero', r); if (!x) return; if (hr) { var H2 = hero({ k: TORN.kindOf(x).k, tag: TORN.kindOf(x).T, col: col(x), a: since(x), b: x.end, z: x.z }); if (hr._h !== H2) { hr.insertAdjacentHTML('afterend', H2); hr.nextSibling._h = H2; hr.remove(); } }
        if (d && d.on && twoShots(x) && !S.paused && d.shot === 'wide' && V.frames.some(function (f) { return f.mom && f.mom.VEL; }) && Date.now() - d.air > (CFG.fast ? 3000 : 25000)) shoot(d, 'close');
        if (d && d.on) [].forEach.call(d.el.querySelectorAll('.stv-pane:not([hidden])'), function (e) { var c = e.querySelector('.stv-cap'); if (c) caption(d, c, e.getAttribute('data-m'), V.frames[V.idx], V); }); };
      clearInterval(C.tick); C.tick = setInterval(beat, 1000);
      if (d && (d.key !== k || !d.view.on())) { d.on = true; open(d, w); }   // it was not made ready: its sweeps come in while it is on
      var go1 = function () { q('.chx-map', st).appendChild(d.el); d.on = true; d.at = d.air = Date.now(); shoot(d, 'wide'); side(); };
      if (d && (V.frames.length || !HRMAP.tvMosaic)) { go1(); return true; }
      return mosaic(k, st, w, p).then(function (ok) { if (my !== S.seq) return; if (ok === false) { if (d) { go1(); return; } C.on = null; return false; } side(); });
    }
    function shoot(d, kind) { d.shot = kind; d.el.setAttribute('data-shot', kind); d.view.shot(kind === 'close' ? 'both' : 'ref', true); }
    /* the national picture, 120 miles across: for a storm whose radars do not answer */
    function mosaic(k, st, w, p) {
      if (typeof HRMAP === 'undefined' || !HRMAP.tvMosaic) return Promise.resolve(false); var my = S.seq;
      return HRMAP.tvMosaic(0, p).then(function (d) {
        if (my !== S.seq) return; if (!d) return false;
        var pr = d.V.proj, path = (w.rings || []).map(function (ring) { return ring.map(function (c, i) { var q2 = pr(c[0], c[1]); return (i ? 'L' : 'M') + q2[0].toFixed(1) + ',' + q2[1].toFixed(1); }).join('') + 'Z'; }).join(''), tr = '';
        if (w.mot && w.mot.kt) { var mph = w.mot.kt * 1.15078, a30 = dest(p[0], p[1], w.mot.to, mph / 2), a60 = dest(p[0], p[1], w.mot.to, mph), q0 = pr(p[1], p[0]), q3 = pr(a30[1], a30[0]), q6 = pr(a60[1], a60[0]);
          tr = '<path d="M' + q0[0].toFixed(1) + ',' + q0[1].toFixed(1) + 'L' + q6[0].toFixed(1) + ',' + q6[1].toFixed(1) + '" class="ch-track"/>' + [[q3, 30], [q6, 60]].map(function (x) { return '<circle cx="' + x[0][0].toFixed(1) + '" cy="' + x[0][1].toFixed(1) + '" r="7" class="ch-tick"/><text x="' + (x[0][0] + 12).toFixed(1) + '" y="' + (x[0][1] - 10).toFixed(1) + '" class="ch-tt">' + esc(clock(Date.now() + x[1] * MIN)) + '</text>'; }).join(''); }
        q('.chx-map', st).innerHTML = '<div class="ch-live">' + watchMap(d, false, '<path d="' + path + '" class="ch-poly" style="stroke:' + esc(w.col || '#ff5a5a') + '"/>' + tr + radarNames(d, [[482, 302, 518, 338]]), 'chase') + '<p class="ch-cap">Radar ' + esc(clock(d.at)) + ' \u00B7 the ring is 25 miles from ' + (w.mot && w.mot.kt ? 'where the warning puts the storm' : 'the middle of the warning') + '</p></div>';
      }, function () { if (my === S.seq) return false; });
    }
    function leave() { if (!C.on) return; C.on = null; clearInterval(C.tick); DECK.forEach(function (d) { if (!d.on) return; d.on = false; if (S.preps) delete S.preps['ch-live-' + d.key + '|' + placeKey()]; d.key = ''; d.view.close(); wait().appendChild(d.el); }); }   // the screen comes down: its radar stops, and is made ready anew next time

    /* ---------- the warning's own words, and the storm's whole story ---------- */
    function paras(w) {
      var t = String(w.desc || '').replace(/\r/g, ''), o = [], L = TORN.latest(w); if (L) o.push(['', L, 1]);
      [['HAZARD', 'Hazard'], ['SOURCE', 'How it is known'], ['IMPACT', 'What it can do']].forEach(function (x) { var s = TORN.said(w, x[0]); if (s) o.push([x[1], s.replace(/\s+/g, ' ')]); });
      var n = STORMV._t.named(w).map(function (x) { return x.name; }); if (n.length) o.push(['In the warning', andList(n.slice(0, 14)) + (n.length > 14 ? ', and ' + (n.length - 14) + ' more' : '') + '.']);
      var ins = String(w.instr || '').split(/\n\s*\n/).map(function (x) { return x.replace(/\s+/g, ' ').trim(); }).filter(function (x) { return x && !/^&&|^\$\$/.test(x); }); ins.slice(0, 2).forEach(function (x, i) { o.push([i ? '' : 'What to do', x]); });
      if (!o.length && t) o.push(['', t.replace(/\s+/g, ' '), 1]); return o;
    }
    function showWords(k, st) {
      var w = find(k); if (!w || typeof STORMV === 'undefined') return false; var h = H[k], P = place(w), L = log(w); layout('full');
      head('In the forecaster\u2019s words', TORN.kindOf(w).T + ' from the National Weather Service ' + office(w) + ', ' + clock(w.sent) + ', until ' + clock(w.end)); lead((P.town ? 'Near ' + P.town + ', ' : '') + P.area + ': ' + leftText(w.end - Date.now()) + ' left');
      var t0 = Math.min(h && h.t0 ? h.t0 : Infinity, since(w));
      st.innerHTML = '<div class="cw-two"><div class="cw-text">' + paras(w).map(function (p) { return '<p' + (p[2] ? ' class="big"' : '') + '>' + (p[0] ? '<b>' + esc(p[0]) + '</b>' : '') + esc(p[1]) + '</p>'; }).join('') + '</div><div class="cw-story"><h3>The storm so far</h3><p class="cw-sum">' + esc((h && h.n > 1 ? h.n + ' warnings' : 'One warning') + ' in ' + leftText(Date.now() - t0) + (h && h.mi > 15 ? ', about ' + Math.round(h.mi / 5) * 5 + ' miles' : '')) + '</p>' + (L.length ? logHtml(L.slice(0, 12), true) : '') + '</div></div>';
      trimTo(q('.cw-text', st), 'p'); trimTo(q('.cw-story', st), '.cw-log li');
    }

    function list() {
      var t = told(top(6)).slice(0, 3), big = NAT.big(2), grave = t.some(serious), L = ['ch-board'], live = function (w) { L.push('ch-live-' + key(w)); };
      if (t[0]) { live(t[0]); L.push('ch-words-' + key(t[0])); }
      if (!grave && t.length) big.forEach(function (s, i) { ((i ? ['map'] : ['map', 'cities', 'reports', 'cam'])).forEach(function (p) { L.push('nat-' + p + '-' + s.key); }); });
      t.slice(1).forEach(live); L.push('nationalRadar');
      if (!t.length) L = L.concat(NAT.quiet());
      return L.map(function (id) { return /^(nat|ch|mdl|wd)-/.test(id) ? NAT.seg(id) : byId(id); }).filter(Boolean);
    }
    function mk(id) {
      if (id === 'ch-board') return { id: id, title: 'The most dangerous storms now', voice: '', show: showBoard, len: 18, prep: function () { return Promise.all([load(), NAT.load().catch(function () {})]).then(function () { return true; }); }, why: function () { var n = rank(C.list).length; return n ? 'Every warning that cannot wait, by danger' : 'Nothing is under a warning: the day\u2019s stories follow'; } };
      var m = /^ch-(live|words)-(.+)$/.exec(id); if (!m) return null; var k = m[2];
      if (m[1] === 'words') return { id: id, title: 'In the forecaster\u2019s words', voice: '', show: function (st) { return showWords(k, st); }, len: 26, when: function () { return !!find(k); }, prep: function () { var w = find(k); return w ? Promise.race([hist(w), new Promise(function (r) { setTimeout(r, 6000); })]).then(function () { return true; }) : false; }, why: function () { return 'The warning itself, and what the storm has done'; } };
      return { id: id, title: 'Live on the storm', voice: '', show: function (st, r) { return showLive(k, st, r); }, len: function () { var w = find(k); return w && twoShots(w) ? 46 : 34; }, prep: function () { return prep(k); }, when: function () { return !!find(k); },
        why: function () { var l = rank(C.list), i = l.map(key).indexOf(k); return i < 0 ? '' : i === 0 ? 'The most dangerous warning in the country now' : ['Second', 'Third', 'Fourth'][i - 1] + ' most dangerous of ' + l.length + ' warnings in force'; } };
    }
    return { load: load, top: top, key: key, find: find, list: list, mk: mk, told: told, text: floodText, what: what, from: from, off: off, counts: counts, round: round2, leave: leave, rest: rest, due: due, serious: serious, log: log, _C: C, _H: H, _deck: DECK, _rank: rank, _hist: hist, _read: read, _news: news };
  })();

  /* ════ v3.220.0: the Watches channel ════
     Mike, 28 December 2026: "Could we also build a channel for watches, mesoscale discussions". What the national centers and the local offices
     expect in the next hours and days, before the warnings: Chase has those.
       wd-board     every tornado and severe thunderstorm watch and every mesoscale discussion in force, numbered on the country's radar
       wd-w         a watch close up: its counties, the warnings inside it now, the odds the Storm Prediction Center gives it (its probability
                    table), the largest hail and strongest wind it expects, the time left and the forecaster's summary
       wd-md, wd-mpd  a discussion close up: the Storm Prediction Center's (severe storms, heavy snow, ice, blizzards) and the Weather Prediction
                    Center's (heavy rain and flash flooding): what it is about, the area, the chance of a watch, its summary
       wd-say       the forecaster's reasoning, in full, for the two that matter most
       wd-nws       the watches of the local offices: winter storm, flood, high wind, fire weather, tropical and the rest, with where and when
       then the outlooks the day calls for, and home.
     Outlines and numbers from the shared reader (ALDESK, IEM), looked at every quarter minute here; the texts from IEM's archive of NWS text. One just
     issued is gone to at once, once. A number or a chance the text does not give is not shown. */
  var WATCHD = (function () {
    var D = { items: [], at: 0, p: null, err: '', nws: [], had: null, go: '', txt: {}, segs: {}, on: '' };
    var AFOS = IEMA + '/cgi-bin/afos/retrieve.py?fmt=text&limit=1&pil=', KIND = { watch: 0, md: 1, mpd: 2 };
    function stamp1(s) { return Date.parse(s) || 0; }
    function ringsOf(g) { return !g ? [] : g.type === 'MultiPolygon' ? g.coordinates.map(function (c) { return c[0]; }) : g.type === 'Polygon' ? [g.coordinates[0]] : []; }
    function severeMd(x) { return /SEVERE|TORNADO|HAIL|WIND/i.test(x.about || '') && !/WINTER|SNOW|BLIZZARD/i.test(x.about || ''); }
    function load(force) {
      if (typeof ALDESK === 'undefined') return Promise.resolve([]); if (D.p) return D.p; if (!force && D.at && Date.now() - D.at < 13000) return Promise.resolve(D.items);
      var none = function (k) { return function (e) { bad.push(k); return null; }; }, bad = [];
      D.p = Promise.all([ALDESK.desk('watch').catch(none('watches')), ALDESK.desk('md').catch(none('discussions')), ALDESK.desk('mpd').catch(none('heavy-rain discussions')), ALDESK.all().catch(none('the local offices\u2019 watches')), ALDESK.watches().catch(function () { return []; })]).then(function (r) {
        var out = [], keep = function (k) { return D.items.filter(function (x) { return x.kind === k; }); };
        if (r[0]) r[0].forEach(function (f) { var p = f.properties, b = stamp1(p.utc_expired); if (!f.geometry || b < Date.now() + MIN) return; out.push({ id: 'w' + p.num, kind: 'watch', num: +p.num, tor: p.type === 'TOR', sel: p.sel || 'SEL' + (+p.num % 10), t: stamp1(p.utc_issued), exp: b, rings: ringsOf(f.geometry), col: p.type === 'TOR' ? '#FF4D4D' : '#FFD23F' }); }); else out = out.concat(keep('watch'));
        [['md', r[1], '#4FA3FF'], ['mpd', r[2], '#D59BFF']].forEach(function (k) { if (!k[1]) { out = out.concat(keep(k[0])); return; }
          k[1].forEach(function (f) { var p = f.properties, b = stamp1(p.expire); if (!f.geometry || b < Date.now() + MIN) return; out.push({ id: k[0] + p.num, kind: k[0], num: +p.num, pid: p.product_id, t: stamp1(p.issue), exp: b, about: p.concerning || '', conf: p.watch_confidence, rings: ringsOf(f.geometry), col: k[2] }); }); });
        out.forEach(function (x) { if (x.kind === 'watch') x.cty = (r[4] || []).filter(function (w) { return w.num === x.num && !w.outline; }).map(function (w) { return w.rings; }); box(x); });
        if (r[3]) D.nws = offices(r[3]); D.err = bad.length ? 'Not read just now: ' + andList(bad) : ''; D.items = order(out); D.at = Date.now(); D.p = null; D.items.slice(0, 8).forEach(text); fresh(); return D.items;
      }, function (e) { D.err = (e && e.message) || 'no answer'; D.p = null; return D.items; });
      return D.p;
    }
    function box(x) { var b = [180, 90, -180, -90]; x.rings.forEach(function (g) { g.forEach(function (c) { b = [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[0]), Math.max(b[3], c[1])]; }); }); x.b = b; }
    /* tornado watches, the ones called particularly dangerous first; severe thunderstorm watches; then discussions, those likeliest to end in a watch
       first, then severe weather, then the newest */
    function order(l) {
      var v = function (x) { var T = D.txt[x.id] || {}; return x.kind === 'watch' ? 1000 + (T.pds ? 300 : 0) + (x.tor ? 200 : 0) + (T.odds && T.odds.tor || 0) : x.kind === 'md' ? 300 + (x.conf || 0) + (severeMd(x) ? 50 : 0) : 300; };
      return l.slice().sort(function (a, b) { return v(b) - v(a) || b.t - a.t; });
    }
    function find(id) { return D.items.filter(function (x) { return x.id === id && x.exp > Date.now(); })[0] || null; }
    function live() { return order(D.items.filter(function (x) { return x.exp > Date.now() + MIN; })); }
    /* one that was not there at the last look and was issued in the last quarter hour */
    function fresh() {
      var ids = {}, was = D.had; D.items.forEach(function (x) { ids[x.id] = 1; }); D.had = ids; if (!was) return;
      var n = live().filter(function (x) { return !was[x.id] && Date.now() - x.t < 15 * MIN; })[0]; if (!n) return; D.go = n.id;
      if (S.on && (CFG.mode === 'watch' || (CFG.mode === 'national' && n.kind === 'watch')) && !CFG.seg && !S.paused && !homeUrgent() && S.cur !== ALERT && S.cur !== TORNADO) text(n).then(function () { if (D.go === n.id && (CFG.mode === 'watch' || CFG.mode === 'national') && !S.paused) go(1, false); });
    }
    function due(list) { var k = D.go; D.go = ''; return k && (CFG.mode === 'watch' || CFG.mode === 'national') ? list.filter(function (s) { return s.id === 'wd-' + k; })[0] || null : null; }

    /* ---------- the texts ---------- */
    function get(u) { return netFetch(u).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); }); }
    function flat(t) { return String(t || '').replace(/\s+/g, ' ').trim(); }
    function text(x) {
      var T = D.txt[x.id]; if (T && (T.p || T.ok || Date.now() - T.at < 45000)) return T.p || Promise.resolve(T); T = D.txt[x.id] = { at: Date.now(), p: null, ok: false };
      T.p = (x.kind !== 'watch' ? ALDESK.text(x.pid).then(function (t) { disc(T, t); T.ok = !!T.sum; })
        : Promise.all([get(AFOS + x.sel).catch(function () { return ''; }), get(AFOS + 'WWP' + (x.num % 10)).catch(function () { return ''; })]).then(function (r) { watchText(T, r[0], x.num); odds(T, r[1], x.num); T.ok = !!(T.sum && T.odds); }))
        .catch(function (e) { console.warn('[TV] ' + x.id + ': ' + e.message); }).then(function () { T.p = null; T.at = Date.now(); return T; });
      return T.p;
    }
    function disc(T, t) {
      t = String(t || '').replace(/\r/g, ''); var P = parseDisc(t), m = /DISCUSSION\.\.\.([\s\S]+?)(?=\n\s*\.\.[A-Z]|\n\s*\.\.\.Please see|\n\s*ATTN|\n\s*LAT\.\.\.LON|$)/i.exec(t), pk = function (n) { var z = new RegExp('MOST PROBABLE PEAK ' + n + '\\.\\.\\.(.+)').exec(t); return z ? flat(z[1]).toLowerCase().replace(/\bmph\b/, 'mph').replace(/\bin$/, 'in') : ''; };
      T.areas = titleArea(P.areas); T.about = P.concerning; T.sum = P.summary; T.conf = P.watch ? +P.watch : null; T.tor = pk('TORNADO INTENSITY'); T.gust = pk('WIND GUST'); T.hail = pk('HAIL SIZE');
      T.why = m ? m[1].split(/\n\s*\n/).map(flat).filter(function (p) { return p && (/[.!?)]$/.test(p) || p.length > 60); }) : [];
    }
    function titleArea(s) { var x = flat(s).replace(/\.\.\./g, ', ').replace(/\s*[-\u2013]\s+/g, ', ').replace(/[.\s]+$/, '').replace(/^(?:portions|parts) of (?:the )?/i, ''); return x.charAt(0).toUpperCase() + x.slice(1); }
    function watchText(T, t, num) {
      t = String(t || '').replace(/\r/g, ''); if (!new RegExp('Watch Number 0*' + num + '\\b').test(t)) return;   // the file is named by the number's last figure, so the newest one can be another watch's
      var a = /Watch for portions of\s*\n([\s\S]+?)\n\s*\n/i.exec(t), th = /Primary threats include\.*\s*\n([\s\S]+?)\n\s*\n/i.exec(t), s = /SUMMARY\.\.\.([\s\S]+?)\n\s*\n/i.exec(t);
      T.areas = a ? andList(a[1].split('\n').map(flat).filter(Boolean)) : ''; T.threats = th ? th[1].replace(/\n {3,}/g, ' ').split('\n').map(flat).filter(Boolean) : []; T.sum = s ? flat(s[1]) : ''; T.pds = /PARTICULARLY DANGEROUS SITUATION/i.test(t);
    }
    function odds(T, t, num) {
      t = String(t || ''); if (!new RegExp('W[ST] 0*' + num + '\\b').test(t)) return; var g = function (re) { var m = new RegExp(re + '[^:\\n]*:\\s*([<>]?)\\s*(\\d+)').exec(t); return m ? (m[1] === '<' ? Math.max(1, +m[2] - 1) : +m[2]) : null; };
      T.odds = { tor: g('2 OR MORE TORNADOES'), strong: g('1 OR MORE STRONG'), wind: g('10 OR MORE SEVERE WIND'), big: g('WIND EVENTS >= 65'), hail: g('10 OR MORE SEVERE HAIL'), huge: g('HAIL EVENTS >= 2') };
      var h = /MAX HAIL \/INCHES\/\s*:\s*([\d.]+)/.exec(t), w = /MAX WIND GUSTS SURFACE \/KNOTS\/\s*:\s*(\d+)/.exec(t); if (h) T.hail = +h[1]; if (w) T.gust = Math.round(+w[1] * 1.15078 / 5) * 5; if (/PARTICULARLY DANGEROUS SITUATION\s*:\s*YES/.test(t)) T.pds = true;
    }

    /* ---------- the local offices' watches ---------- */
    var ABBR = null;
    function offices(fs) {
      var by = {}, now = Date.now(); fs.forEach(function (f) { var p = f.properties || {}, ev = p.event || ''; if (!/ Watch$/.test(ev) || /^(Tornado|Severe Thunderstorm) Watch$/.test(ev) || p.messageType === 'Cancel') return;
        var e = by[ev] || (by[ev] = { ev: ev, z: {}, st: {}, a: Infinity, b: 0, off: {} }), on = stamp1(p.onset || p.effective), end = stamp1(p.ends || p.expires);
        ((p.geocode && p.geocode.UGC) || []).forEach(function (u) { if (e.z[u]) return; e.z[u] = 1; var s = u.slice(0, 2); e.st[s] = (e.st[s] || 0) + 1; }); if (on && on < e.a) e.a = on; if (end > e.b) e.b = end; if (p.senderName) e.off[p.senderName] = 1; });
      var RK = [/Hurricane|Typhoon|Storm Surge/, /Tropical Storm/, /Blizzard|Ice Storm/, /Winter Storm|Lake Effect/, /Flash Flood/, /High Wind/, /Flood/, /Fire/, /Cold|Heat|Freeze/];
      return Object.keys(by).map(function (k) { var e = by[k], r = RK.findIndex(function (x) { return x.test(k); }); return { ev: k, n: Object.keys(e.z).length, st: Object.keys(e.st).sort(function (a, b) { return e.st[b] - e.st[a]; }), a: Math.max(now, e.a), going: e.a <= now, b: e.b, off: Object.keys(e.off).length, r: r < 0 ? 20 : r }; }).sort(function (a, b) { return a.r - b.r || b.n - a.n; });
    }
    var NAMES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'Washington, DC', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', PR: 'Puerto Rico', VI: 'the Virgin Islands', GU: 'Guam', AS: 'American Samoa' };
    function wheres(l) { var n = l.map(function (s) { return NAMES[s]; }).filter(Boolean), sea = l.length - n.length; return n.length ? (n.length > 6 ? n.slice(0, 5).join(', ') + ' and ' + (n.length - 5) + ' more' : andList(n)) + (sea ? ', and at sea' : '') : 'At sea'; }

    /* ---------- in words ---------- */
    function name(x) { return x.kind === 'watch' ? (x.tor ? 'Tornado Watch ' : 'Severe Thunderstorm Watch ') + x.num : x.kind === 'md' ? 'Mesoscale Discussion ' + x.num : 'Heavy-rain Discussion ' + x.num; }
    function about(x) { var t = titleCase((D.txt[x.id] || {}).about || x.about); return t.replace(/^Severe potential, (.+)$/i, function (m, a) { return 'Severe storms possible, ' + a; }).replace(/^(tornado|severe thunderstorm) watch (\d.*)$/i, function (m, a, n) { return 'Update on ' + (/^t/i.test(a) ? 'Tornado' : 'Severe Thunderstorm') + ' Watch ' + n; }); }
    function shortOf(x) { var T = D.txt[x.id] || {}; return x.kind === 'watch' ? T.areas || '' : T.areas || ''; }
    function whose(x) { return x.kind === 'mpd' ? 'Weather Prediction Center' : 'Storm Prediction Center'; }
    function mid(x) { return [(x.b[1] + x.b[3]) / 2, (x.b[0] + x.b[2]) / 2]; }
    function homeRel(x) { if (!currentLat) return ''; var r = relTo({ type: 'MultiPolygon', coordinates: x.rings.map(function (g) { return [g]; }) }); if (r.over) return city() + ' is in it'; var m = mid(x); return CHASE.off(m[0], m[1]).replace(/^at /, 'near ') + (r.mi < 200 ? ', ' + Math.round(r.mi) + ' to its edge' : ''); }
    function warnsIn(x) { return CHASE._rank(CHASE._C.list).filter(function (w) { var b = w.b, lo = (b[0] + b[2]) / 2, la = (b[1] + b[3]) / 2; return x.rings.some(function (g) { return inRing(lo, la, g); }); }); }
    /* the towns inside it: the largest, and how many people live in all of them */
    function towns(x) {
      if (x.pl) return Promise.resolve(x.pl); if (typeof usPlaces !== 'function') return Promise.resolve(null);
      return usPlaces().then(function (r) { var n = 0, t = [], b = x.b; ((r && r.places) || []).forEach(function (c) { if (c[2] < b[0] || c[2] > b[2] || c[1] < b[1] || c[1] > b[3] || !x.rings.some(function (g) { return inRing(c[2], c[1], g); })) return; n += (+c[3] || 0) * 1000; t.push(c); });
        t.sort(function (a, c) { return c[3] - a[3]; }); return (x.pl = { n: n, top: t.slice(0, 6).map(function (c) { return c[0]; }) }); }, function () { return null; });
    }
    function meter(k, v) { return v == null ? '' : '<li><span>' + esc(k) + '</span><b>' + esc(v + '%') + '</b><u><s style="width:' + Math.min(100, v) + '%"></s></u></li>'; }

    /* ---------- the screens ---------- */
    function showBoard(st, r) {
      var l = live(), my = S.seq, n = { watch: 0, md: 0, mpd: 0 }; l.forEach(function (x) { n[x.kind]++; }); var pl = function (v, a) { return v + ' ' + a + (v === 1 ? '' : /tch$/.test(a) ? 'es' : 's'); };
      layout('map'); head(l.length ? 'Watches and discussions now' : 'No watch or discussion in force', 'Storm Prediction Center and Weather Prediction Center, read ' + (D.at ? ago(D.at) : 'now') + (D.err ? '. ' + D.err : ''));
      lead(l.length ? cap(andList([n.watch ? pl(n.watch, 'watch') : '', n.md ? pl(n.md, 'storm discussion') : '', n.mpd ? pl(n.mpd, 'heavy-rain discussion') : ''].filter(Boolean))) + ' in force' + (n.watch ? '' : '; no tornado or severe thunderstorm watch') : D.nws.length ? 'The local offices have ' + D.nws.length + ' kinds of watch out' : 'The next hours look quiet across the country');
      r.innerHTML = '<h2 class="tv-rail-h">In force</h2>' + (l.length ? l.slice(0, 6).map(function (x, i) { var w = warnsIn(x), a = shortOf(x);
        return '<div class="tv-ev"><i class="nm-no" style="--c:' + x.col + '"><u>' + (i + 1) + '</u></i><b>' + esc(x.kind === 'watch' ? name(x) : about(x) || name(x)) + '</b><span>' + esc([a ? clip(a, 70) : '', 'until ' + clock(x.exp), w.length ? w.length + (w.length === 1 ? ' warning' : ' warnings') + ' inside' : ''].filter(Boolean).join('; ')) + '</span></div>'; }).join('') + (l.length > 6 ? stamp('And ' + (l.length - 6) + ' more.') : '') : '<p class="tv-quiet">When a watch or a discussion is issued, this channel goes to it within a minute.</p>');
      trimTo(r, '.tv-ev');
      return NATMAP.shapes(st, { us: true, shapes: l.map(function (x, i) { return { rings: x.rings, c: x.col, n: i < 6 ? i + 1 : '' }; }).reverse(), key: keyOf(l) }).then(function (ok) { if (my === S.seq && !ok) return false; });
    }
    function keyOf(l) { var k = []; if (l.some(function (x) { return x.kind === 'watch' && x.tor; })) k.push(['#FF4D4D', 'Tornado watch']); if (l.some(function (x) { return x.kind === 'watch' && !x.tor; })) k.push(['#FFD23F', 'Severe thunderstorm watch']); if (l.some(function (x) { return x.kind === 'md'; })) k.push(['#4FA3FF', 'Storm Prediction Center discussion']); if (l.some(function (x) { return x.kind === 'mpd'; })) k.push(['#D59BFF', 'Heavy-rain discussion']); return k; }
    function sideHtml(x) {
      var T = D.txt[x.id] || {}, o = T.odds || {}, W = warnsIn(x), a = [hero({ k: x.kind, tag: x.kind === 'watch' ? (T.pds ? 'Dangerous situation' : x.tor ? 'Tornado watch' : 'Severe storm watch') : x.kind === 'md' ? 'SPC discussion' : 'Heavy-rain discussion', col: x.col, a: x.t, b: x.exp })], c = [];
      if (x.kind === 'watch') {
        var m = meter('Two or more tornadoes', o.tor) + meter('A strong tornado', o.strong) + meter('Ten or more damaging winds', o.wind) + meter('Wind of 75 mph or more', o.big) + meter('Ten or more reports of large hail', o.hail) + meter('Hail of 2 inches or more', o.huge); if (m) a.push('<section><h3>The chance of</h3><ul class="cw-odds">' + m + '</ul></section>');
        if (T.gust) c.push(cell('Strongest wind', T.gust + ' mph', 'Gusts')); if (T.hail) c.push(cell('Largest hail', T.hail + ' in', ''));
      } else {
        var cf = T.conf != null ? T.conf : x.conf; if (cf != null) a.push('<section><h3>The chance of a watch</h3><ul class="cw-odds">' + meter('In the next hours', cf) + '</ul></section>');
        c.push(cell('It is about', about(x), '', false, 'wide')); if (T.areas) c.push(cell('Where', clip(T.areas, 110), '', false, 'wide'));
        if (T.tor) c.push(cell('Peak tornado wind', T.tor, 'If one forms')); if (T.gust) c.push(cell('Peak gust', cap(T.gust), 'Most likely')); if (T.hail) c.push(cell('Largest hail', T.hail, 'Most likely'));
      }
      if (W.length || x.kind === 'watch') { var g = {}; W.forEach(function (w) { var k = TORN.kindOf(w).T.replace(/ Warning$/, '').toLowerCase(); g[k] = (g[k] || 0) + 1; }); c.push(cell('Warnings inside it now', W.length ? String(W.length) : 'None yet', Object.keys(g).map(function (k) { return g[k] + ' ' + k; }).join(', '), W.length > 0)); }
      if (x.pl && x.pl.n >= 1000) c.push(cell('In its towns', 'About ' + CHASE.round(x.pl.n), 'People'));
      a.push('<div class="tor-known cw-known">' + c.join('') + '</div>'); if (x.pl && x.pl.top.length) a.push('<section class="cw-in"><h3>The largest towns in it</h3><p>' + esc(andList(x.pl.top)) + '</p></section>');
      var other = live().filter(function (y) { return y !== x; }).slice(0, 4); if (other.length) a.push('<section class="cw-also"><h3>Also in force</h3><ul>' + other.map(function (y) { return '<li style="--c:' + y.col + '"><b>' + esc(y.kind === 'watch' ? name(y) : about(y)) + '</b><span>' + esc([clip(shortOf(y), 60), 'until ' + clock(y.exp)].filter(Boolean).join('; ')) + '</span></li>'; }).join('') + '</ul></section>');
      a.push('<p class="tv-stamp">' + esc(cap(homeRel(x))) + '</p>'); return a.join('');
    }
    function showOne(id, st, r) {
      var x = find(id); if (!x) return false; var T = D.txt[id] || {}, my = S.seq; layout('map'); D.on = id;
      head(x.kind === 'watch' ? name(x) : about(x) || name(x), (x.kind === 'watch' ? '' : name(x) + ', ') + whose(x) + ', issued ' + clock(x.t) + ' (' + ago(x.t) + ')'); lead(T.areas ? clip(T.areas, 130) : homeRel(x));
      r.innerHTML = '<div class="cw-rail">' + sideHtml(x) + '</div>'; trimTo(q('.cw-rail', r), '.cw-also li'); trimTo(q('.cw-rail', r), '.cw-in'); trimTo(q('.cw-rail', r), '.cw-known > div'); trimTo(q('.cw-rail', r), '.cw-odds li');
      var say = x.kind === 'watch' && T.threats && T.threats.length ? '<ul>' + T.threats.slice(0, 3).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' : '';
      st.innerHTML = '<div class="chx"><div class="chx-map"></div>' + (T.sum || say ? '<div class="chx-say">' + (T.sum ? '<b>The forecaster\u2019s summary</b><p>' + esc(clip(T.sum, say ? 330 : 460)) + '</p>' : '<b>What it can do</b>' + say) + '</div>' : '') + '</div>';
      var W = warnsIn(x), shapes = (x.cty && x.cty.length ? [{ sets: x.cty, c: x.col }] : []).concat([{ rings: x.rings, c: x.col, w: 6, bare: !!(x.cty && x.cty.length) }], live().filter(function (y) { return y !== x; }).map(function (y) { return { rings: y.rings, c: y.col, w: 2, dash: true, bare: true }; }), W.map(function (w) { return { rings: w.rings, c: w.col, w: 3 }; }));
      var fallback = function () { return outlineMap({ kind: x.kind, wtype: x.tor ? 'TOR' : 'SVR', title: name(x), geom: { type: 'MultiPolygon', coordinates: x.rings.map(function (g) { return [g]; }) } }).then(function (svg) { if (my === S.seq) q('.chx-map', st).innerHTML = '<div class="bl-map">' + svg + '</div>'; }); };
      return NATMAP.shapes(q('.chx-map', st), { shapes: shapes, fit: x.b, key: [[x.col, x.kind === 'watch' ? (x.tor ? 'Tornado watch' : 'Severe thunderstorm watch') : 'The area it is about']].concat(W.length ? [['#FF5A5A', 'Warnings']] : []) }).then(function (ok) { if (my === S.seq && !ok) return fallback(); }, fallback);
    }
    function showSay(id, st) {
      var x = find(id), T = D.txt[id]; if (!x || !T || !T.why || !T.why.length) return false; layout('full');
      head('The forecaster\u2019s reasoning', name(x) + ', ' + whose(x) + ', ' + clock(x.t)); lead(about(x) + (T.areas ? ': ' + clip(T.areas, 120) : ''));
      st.innerHTML = '<div class="cw-why">' + T.why.map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('') + '</div>'; var b = q('.cw-why', st), n = b.textContent.length;
      b.setAttribute('data-long', n > 2300 ? '3' : n > 1300 ? '2' : '1');
      var z = /\b(\d\d)(?:-\d\d)?z\b/i.exec(b.textContent); if (z) { var d0 = new Date(); d0.setUTCHours(+z[1], 0, 0, 0); st.insertAdjacentHTML('beforeend', '<p class="tv-stamp cw-z">' + esc('Times ending in z are UTC: ' + z[1] + 'z is ' + clock(+d0).replace(':00', '') + ' in ' + city() + '.') + '</p>'); b.classList.add('z'); }
      var guard = 0; while ((b.scrollWidth > b.clientWidth + 4 || b.scrollHeight > b.clientHeight + 4) && guard++ < 60) { var l = b.lastElementChild; if (!l) break; var s = l.textContent.replace(/\u2026$/, ''), c = s.lastIndexOf('. ', s.length - 2); if (c > 40) l.textContent = s.slice(0, c + 1); else l.remove(); }   // whole sentences go from its end until it fits
    }
    function showOffices(st) {
      var l = D.nws; if (!l.length) return false; layout('full'); var n = l.reduce(function (a, x) { return a + x.n; }, 0);
      head('The local offices\u2019 watches', 'National Weather Service offices, read ' + ago(D.at) + '. A watch means it could happen; a warning, that it is happening or about to'); lead(l.length === 1 ? l[0].ev + ' in ' + l[0].n + ' counties and zones' : l.length + ' kinds of watch, over ' + n + ' counties and zones');
      st.innerHTML = '<div class="nat-board cw-off"><div class="nat-row nat-head"><span>Watch</span><span>Where</span><span>When</span><span class="num">Zones</span></div>' + l.slice(0, 7).map(function (x) { var col = evCol(x.ev);
        return '<div class="nat-row"><span class="nat-alert"><i style="background:' + esc(col) + '"></i><span><b>' + esc(x.ev.replace(/ Watch$/, '')) + '</b></span></span><span class="cw-w">' + esc(cap(wheres(x.st))) + '</span><span class="cw-w">' + esc((x.going ? 'Now' : cap(evWhen(x.a))) + (x.b ? ' to ' + evWhen(x.b) : '')) + '</span><span class="nat-num">' + x.n + '</span></div>'; }).join('') + '</div>';
      trimTo(q('.nat-board', st), '.nat-row');
    }

    function ids() {
      var l = live(), w = l.filter(function (x) { return x.kind === 'watch'; }).slice(0, 4), d = l.filter(function (x) { return x.kind !== 'watch'; }), md = d.filter(function (x) { return x.kind === 'md'; }).slice(0, 4), mp = d.filter(function (x) { return x.kind === 'mpd'; }).slice(0, 2), L = ['wd-board'], said = 0;
      w.forEach(function (x) { L.push('wd-' + x.id); });
      md.concat(mp).forEach(function (x) { L.push('wd-' + x.id); if (said < 2 && (x === md[0] || x === mp[0]) && !(D.txt[x.id] && D.txt[x.id].ok && !D.txt[x.id].why.length)) { said++; L.push('wd-say-' + x.id); } });
      if (D.nws.length) L.push('wd-nws'); NAT._outlooks(NAT._N.storms.slice(0, 4)).filter(function (o) { return o !== '610t'; }).forEach(function (o) { L.push('nat-ol-' + o); }); if (L.indexOf('nat-ol-d1cat') < 0) L.push('nat-ol-d1cat'); L.push('nat-home'); return L;
    }
    function list() { return ids().map(function (id) { return NAT.seg(id); }).filter(Boolean); }
    function mk(id) {
      if (id === 'wd-board') return { id: id, title: 'Watches and discussions now', voice: '', show: showBoard, len: 20, prep: function () { return Promise.all([load(), NATMAP.load().catch(function () {}), CHASE.load().catch(function () {}), NAT.load().catch(function () {})]).then(function () { return Promise.race([Promise.all(live().slice(0, 6).map(text)), new Promise(function (r) { setTimeout(r, 5000); })]); }).then(function () { return true; }); }, why: function () { return live().length ? 'What the national centers are watching now' : 'Nothing is in force: the outlooks follow'; } };
      if (id === 'wd-nws') return { id: id, title: 'The local offices\u2019 watches', voice: '', show: showOffices, len: 19, prep: load, when: function () { return D.nws.length > 0; }, why: function () { return 'Watches in force from the local offices'; } };
      var m = /^wd-(say-)?((?:w|mpd|md)\d+)$/.exec(id); if (!m) return null; var k = m[2], ready = function () { var x = find(k); return x ? Promise.all([text(x), towns(x)]).then(function () { return true; }) : false; };
      if (m[1]) return { id: id, title: 'The forecaster\u2019s reasoning', voice: '', show: function (st) { return showSay(k, st); }, len: 34, prep: ready, when: function () { return !!find(k); }, why: function () { return 'Why it was issued, in the forecaster\u2019s own words'; } };
      return { id: id, title: 'In force', voice: '', show: function (st, r) { return showOne(k, st, r); }, len: 28, prep: ready, when: function () { return !!find(k); }, why: function () { var x = find(k); return x ? (x.kind === 'watch' ? 'A watch in force' : 'A discussion in force') + ', issued ' + ago(x.t) : ''; } };
    }
    function act(id) { return id === 'wd-board' ? 'wnow' : id === 'wd-nws' ? 'woff' : /^wd-w\d/.test(id) ? 'wwat' : /^wd-/.test(id) ? 'wdis' : /^nat-ol-/.test(id) ? 'ahead' : id === 'nat-home' ? 'home' : 'wnow'; }
    return { load: load, list: list, mk: mk, act: act, due: due, find: find, live: live, text: text, _D: D, _t: { disc: disc, watchText: watchText, odds: odds, offices: offices, order: order, ids: ids } };
  })();

  /* ════ v3.178.0: the National channel ════
     The country's weather, a story at a time, for someone who wants to follow a storm that is not theirs.
     The stories are the Storm Zone's storms (STORMZ: every alert in force, joined into systems and ranked by how much is under warning),
     read again every two minutes, so the order is always today's and a storm that grows moves up. The rundown is built from them:
       The nation      the country's radar with the fronts and the list of what is happening; then the radar in motion
       The storms      the biggest story gets its map (the counties under each alert, the radar, the fronts and the low, the reports),
                       the cities in it with what each has now and what the forecast gives it, the reports so far, and live cameras
                       inside it; the second its map, by turns its cities or its reports, and cameras; the third and fourth their maps and cameras
       Looking ahead   the outlooks that belong to today's stories (where severe storms, flooding rain or heavy snow are expected next),
                       then the 6 to 10 day temperature outlook
       Back home       the opening screen for the place, so the channel never loses sight of it
     A screen with nothing to show (a storm with no city of 20,000 under an alert, no measured report, no camera) is left out, and a quiet
     country gets the nation and the outlooks alone. Nothing is on because it is its turn: every screen is there for a storm in force.
     Home still comes first: a tornado warning takes this channel as it takes the others, a warning under way that cannot wait turns it to
     storm coverage (homeUrgent), and any other warning shows in its turn. */
  var NAT = (function () {
    var N = { storms: [], at: 0, p: null, err: '', segs: {}, warm: {}, cam: {} };
    function ok() { return typeof STORMZ !== 'undefined' && !!STORMZ.tv; }
    function on() { return away() && !homeUrgent(); }
    function find(key) { for (var i = 0; i < N.storms.length; i++) if (N.storms[i].key === key) return N.storms[i]; return null; }
    /* A storm with a Weather Prediction Center summary carries the summary's own title. On 23 December 2026 that was "Signficant Pre-Christmas
       Winter Storm". A headline is not the place to pass a typing slip on, so a few common ones are put right; nothing else is changed. */
    var SLIPS = [[/\bSignficant\b/g, 'Significant'], [/\bSignifcant\b/g, 'Significant'], [/\bPrecipiation\b/g, 'Precipitation'], [/\bPrecipitaton\b/g, 'Precipitation'], [/\bSnowfal\b/g, 'Snowfall'], [/\bSevere Weahter\b/g, 'Severe Weather'], [/\bNorthest\b/g, 'Northeast']];
    function nm(s) { var t = String((s && s.name) || ''); SLIPS.forEach(function (x) { t = t.replace(x[0], x[1]); }); return t; }
    function top() { return N.storms.slice(0, 4); }
    function load(force) {
      if (!ok()) return Promise.resolve([]);
      if (N.p) return N.p; if (!force && N.at && Date.now() - N.at < 2 * MIN) return Promise.resolve(N.storms);
      N.p = STORMZ.tv.storms(!!force).then(function (L) { N.storms = L || []; N.at = Date.now(); N.err = ''; N.p = null; warm(); return N.storms; },
        function (e) { N.err = (e && e.message) || 'no answer'; N.p = null; N.at = Date.now() - 90000; return N.storms; });
      return N.p;
    }
    function zone(s) {   // a storm's reports and airports; the forecast for its cities only where they are shown (the first two stories)
      var n = top().indexOf(s) < 2 ? 5 : 0, w = N.warm[s.key]; if (w && w.n >= n && Date.now() - w.at < 5 * MIN) return w.p;
      w = N.warm[s.key] = { at: Date.now(), n: n, p: STORMZ.tv.zone(s, n).then(function () { return true; }, function () { return true; }) }; return w.p;
    }
    function warm() { top().slice(0, 2).forEach(zone); top().slice(0, 2).forEach(function (s) { tour(s.key); }); }   // the first two stories' reports and cities are asked for as soon as the stories are known
    /* beside the country's radar on this channel: the stories that follow it, by name, and home's next six hours under home's name */
    function radarNotes() {
      var names = top().map(nm).filter(Boolean);
      return [[names.length === 1 ? 'The story on it' : 'The stories on it', names.join('; ')], ['At ' + city(), next6().split(' \u00B7 ').slice(0, 2).join(' \u00B7 ')]];
    }
    function act(id) { return CFG.mode === 'models' ? MDL.act(id) : CFG.mode === 'national' && /^wd-/.test(id) ? 'wwat' : CFG.mode === 'watch' || /^wd-/.test(id) ? WATCHD.act(id) : id === 'nat-index' || id === 'nationalRadar' || id === 'ch-board' ? 'nation' : /^nat-ol-/.test(id) ? 'ahead' : id === 'nat-home' ? 'home' : 'stories'; }
    function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); }
    function low(ev) { return String(ev).toLowerCase(); }
    function agoShort(t) { var m = Math.round((Date.now() - t) / MIN); return m < 60 ? Math.max(1, m) + ' min ago' : Math.round(m / 60) + ' h ago'; }
    /* the two alerts a story is told by: the most dangerous in force, then the most widespread of the rest. The warnings come most
       dangerous first; on 23 December 2026 that order alone gave "flash flood warnings in 44 counties and lake effect snow warnings in 6"
       and left out the flood warnings in 67. */
    function two(F) {
      var L = F.warns.length ? F.warns : F.others; if (L.length < 3) return L.slice(0, 2);
      return [L[0], L.slice(1).reduce(function (a, b) { return b[1] > a[1] ? b : a; })];
    }
    function mapLead(s, F) {   // "Blizzard warnings in 43 counties and winter storm warnings in 118; the last runs until 6 AM Friday"
      var many = function (ev) { return low(ev).replace(/y$/, 'ie').replace(/ch$/, 'che') + 's'; };   // warnings, watches, advisories
      var t = two(F).map(function (x, i) { return many(x[0]) + ' in ' + (i ? x[1] : plural(x[1], 'county', 'counties')); }).join(' and ');
      if (!t) return s.region || '';
      return cap(t) + (F.warns.length && F.end ? '; the last warning runs until ' + evWhen(F.end) : '');
    }
    function homeFact(s) {
      if (!currentLat || !STORMZ.tv.home) return '';
      var h = STORMZ.tv.home(s, +currentLat, +currentLon); if (!h) return '';
      return h.in ? fact(city(), 'In it', h.ev) : fact('From ' + city(), h.mi + ' mi ' + esc(h.dir), 'To the nearest county under one of its alerts');
    }
    function showMap(key, st, r) {
      var s = find(key); if (!s) return false;
      var F = STORMZ.tv.facts(s), rows = [];
      layout('map'); head(nm(s), s.region || ''); lead(mapLead(s, F));
      rows.push(fact('Under warnings', F.warn ? plural(F.warn, 'county', 'counties') : 'None', F.warn ? two(F).map(function (x) { return x[0] + ' (' + x[1] + ')'; }).join(', ') : plural(F.watch, 'county', 'counties') + ' under watches, ' + F.adv + ' under advisories'));
      /* four facts fill the rail of a 16:9 screen. The warnings and where the storm is from home always show; of the rest the
         measured report comes first, then the gust, then the low, which the map already marks. */
      var hf = homeFact(s), opt = [];
      if (F.low) opt.push([3, fact('Low pressure', F.low.p + ' mb', cap(F.low.where) + (F.low.motion ? ', ' + F.low.motion : ''))]);
      if (F.gust && F.gust.mph >= 25) opt.push([2, fact('Strongest gust now', F.gust.mph + ' mph', F.gust.name + ', ' + clock(F.gust.t))]);
      if (F.report) opt.push([1, fact('Top report, 24 hours', esc(F.report.mag + ' ' + F.report.unit), [F.report.what, lsrTown(F.report.city), F.report.st].filter(Boolean).join(', '))]);
      while (opt.length > (hf ? 2 : 3)) opt.splice(opt.indexOf(opt.reduce(function (a, b) { return b[0] > a[0] ? b : a; })), 1);
      rows = rows.concat(opt.map(function (x) { return x[1]; }), hf ? [hf] : []);
      var say = function (R) { var t = R && R.radar && R.radar.t, el = q('.tv-stamp', r), h = stamp('Alerts read ' + clock(N.at) + (t ? ', radar ' + clock(+t) : '') + '. Alerts are drawn where they were issued for, the strongest on top.'); if (el) el.outerHTML = h; else r.insertAdjacentHTML('beforeend', h); };
      r.innerHTML = rows.join(''); say(null);   // before the map is measured: on an upright screen the stage has the room the rail leaves it
      var mine = S.seq, up = null; try { up = NATMAP.closeUp(st, s); } catch (e) { console.warn('[TV] the storm close up: ' + e.message); up = null; }   // v3.210.0
      var plain = function () {   // Alaska and Hawaii, or nothing loaded: the Storm Zone's own map, as before
        st.innerHTML = '<div class="nat-map"><div class="regmap-stage nat-stage" style="aspect-ratio:1000 / 640"></div></div>';
        try { STORMZ.tv.map(q('.nat-stage', st), s, 1.45); } catch (e) { console.warn('[TV] national map: ' + e.message); return false; }
        return !!q('.nat-stage svg', st); };
      if (!up && !plain()) return false;
      if (up) return up.then(function (R) { if (mine === S.seq) say(R); }, function (e) { console.warn('[TV] the storm close up: ' + e.message); return mine === S.seq ? plain() : undefined; });
    }
    var WX = [[/\+?TS|VCTS/, 'thunderstorm'], [/FZRA|FZDZ/, 'freezing rain'], [/PL/, 'sleet'], [/\+SN/, 'heavy snow'], [/-SN/, 'light snow'], [/SN|SG/, 'snow'], [/\+RA/, 'heavy rain'], [/-RA/, 'light rain'], [/RA|SH/, 'rain'], [/DZ/, 'drizzle'], [/FG/, 'fog'], [/BR/, 'mist'], [/HZ|FU/, 'haze']];
    function wxWords(o) {
      var w = String(o.wx || ''); for (var i = 0; i < WX.length; i++) if (WX[i][0].test(w)) return WX[i][1] + (/BLSN/.test(w) && !/SN/.test(WX[i][0].source) ? ', blowing snow' : '');
      if (/BLSN/.test(w)) return 'blowing snow';
      return { CLR: 'clear', SKC: 'clear', CAVOK: 'clear', FEW: 'mostly clear', SCT: 'partly cloudy', BKN: 'mostly cloudy', OVC: 'overcast', OVX: 'sky hidden' }[String(o.cover || '').toUpperCase()] || '';
    }
    function amt(v, d) { return v == null ? '\u2013' : v < (d === 2 ? 0.005 : 0.05) ? '0' : v.toFixed(d === 2 && v < 10 ? 2 : 1); }
    function showCities(key, st) {
      var s = find(key); if (!s) return false; var C = STORMZ.tv.cities(s, 5); if (C.length < 2) return false;
      var has = function (k, min) { return C.some(function (c) { return c.imp && c.imp[k] != null && c.imp[k] >= min; }); };
      /* the columns follow the kind of storm: snow first for a winter storm, rain for flooding, wind for a wind storm */
      var want = s.kind === 'winter' ? [['snow', 'Snow', 'in', 1, 0.1], ['ice', 'Ice', 'in', 2, 0.01], ['gust', 'Gusts to', 'mph', 0, 25], ['rain', 'Water', 'in', 2, 0.05]]
               : s.kind === 'wind' ? [['gust', 'Gusts to', 'mph', 0, 25], ['snow', 'Snow', 'in', 1, 1], ['rain', 'Rain', 'in', 2, 0.05]]
               : [['rain', has('snow', 1) ? 'Water' : 'Rain', 'in', 2, 0.05], ['gust', 'Gusts to', 'mph', 0, 25], ['snow', 'Snow', 'in', 1, 1]];
      var cols = want.filter(function (c) { return has(c[0], c[4]); }).slice(0, 3); if (!cols.length && !C.some(function (c) { return c.ob; })) return false;
      layout('full'); head('The cities in it', nm(s));
      var best = cols[0] ? C.filter(function (c) { return c.imp && c.imp[cols[0][0]] != null; }).sort(function (a, b) { return b.imp[cols[0][0]] - a.imp[cols[0][0]]; })[0] : null;
      lead(best ? (cols[0][0] === 'gust' ? 'Strongest gusts in the forecast: ' + best.name + ', ' + Math.round(best.imp.gust) + ' mph' : 'Most ' + low(cols[0][1]) + ' in the forecast: ' + best.name + ', ' + amt(best.imp[cols[0][0]], cols[0][3]) + ' in') : 'The cities under its strongest alerts');
      st.innerHTML = '<div class="nat-board" style="--n:' + cols.length + '"><div class="nat-row nat-head"><span>City</span><span>Now</span><span>Strongest alert</span>' + cols.map(function (c) { return '<span class="num">' + c[1] + '</span>'; }).join('') + '</div>' +
        C.map(function (c) {
          var o = c.ob, a = c.alert;
          return '<div class="nat-row"><span class="nat-city"><b>' + esc(c.name) + '</b><small>' + esc(c.st) + '</small></span>' +
            '<span class="nat-now">' + (o && o.tf != null ? '<b style="color:' + tcol(o.tf) + '">' + o.tf + '°</b>' : '<b>\u2013</b>') + '<small>' + esc(o ? [wxWords(o), o.gust ? 'gusts ' + o.gust + ' mph' : o.mph != null && o.mph >= 15 ? 'wind ' + o.mph + ' mph' : ''].filter(Boolean).join(', ') : 'No report nearby') + '</small></span>' +
            '<span class="nat-alert">' + (a ? '<i style="background:' + esc(a.col) + '"></i><span><b>' + esc(a.ev) + '</b>' + (a.end ? '<small>until ' + esc(evWhen(a.end)) + '</small>' : '') + '</span>' : '') + '</span>' +
            cols.map(function (k) { var v = c.imp ? c.imp[k[0]] : null; return '<span class="nat-num">' + (k[0] === 'gust' ? (v == null ? '\u2013' : Math.round(v)) : amt(v, k[3])) + '<small>' + k[2] + '</small></span>'; }).join('') + '</div>';
        }).join('') + stamp('Totals: the National Weather Service forecast for the next 72 hours at each city. Now: the nearest airport report within 25 miles, under 90 minutes old. Times are ' + city() + ' time.') + '</div>';
    }
    /* a report's kind as the Weather Service abbreviates it, in words */
    var LSRW = { 'non-tstm wnd gst': 'Wind gust', 'non-tstm wnd dmg': 'Wind damage', 'tstm wnd gst': 'Thunderstorm wind gust', 'tstm wnd dmg': 'Thunderstorm wind damage', 'marine tstm wind': 'Thunderstorm wind over water',
                 'high sust winds': 'Sustained wind', 'flood': 'Flooding', 'debris flow': 'Debris flow', 'lakeshore flood': 'Lakeshore flooding', 'coastal flood': 'Coastal flooding', 'wnd gst': 'Wind gust' };
    function fitRows(st) {   // v3.235.0: as many rows as the screen has room for: with an alert's bar on, the last report was cut through the middle
      var b = q('.nat-board', st), r; if (!b) return; for (var n = 0; n < 6; n++) { r = b.querySelectorAll('.nat-row:not(.nat-head)'); if (r.length <= 3 || b.scrollHeight <= b.clientHeight + 1 && b.getBoundingClientRect().bottom <= st.getBoundingClientRect().bottom + 1) return; r[r.length - 1].remove(); }
    }
    function showReports(key, st) {
      var s = find(key); if (!s) return false; var R = STORMZ.tv.reports(s, 6); if (R.rows.length < 3) return false;
      layout('full'); head('Reports so far', nm(s));
      var names = { snow: 'snow', ice: 'ice', wind: 'wind', rain: 'rain', flood: 'flooding', tor: 'tornado', hail: 'hail' }, ks = Object.keys(R.counts).filter(function (k) { return names[k]; }).sort(function (a, b) { return R.counts[b] - R.counts[a]; }).slice(0, 3);
      lead(plural(R.total, 'report') + ' in the last 24 hours' + (ks.length ? ': ' + andList(ks.map(function (k) { return R.counts[k] + ' ' + names[k]; })) : ''));
      st.innerHTML = '<div class="nat-board nat-reports">' + R.rows.map(function (x) {
        return '<div class="nat-row"><span class="nat-num" style="color:' + esc(x.col) + '">' + (x.mag !== '' ? esc(x.mag) + '<small>' + esc(x.unit) + '</small>' : esc(x.what)) + '</span>' +
          '<span class="nat-city"><b>' + esc(lsrTown(x.city) || x.county || '') + '</b><small>' + esc([x.county && x.county !== x.city ? x.county + ' County' : '', x.st].filter(Boolean).join(', ')) + '</small></span>' +
          '<span class="nat-what"><b>' + esc(LSRW[x.type] || cap(x.type || x.what)) + '</b><small>' + esc(clip(x.remark, 110)) + '</small></span><span class="nat-when">' + esc(agoShort(x.t)) + '</span></div>';
      }).join('') + stamp('Local storm reports sent to the National Weather Service by spotters, the public and its own offices; preliminary.') + '</div>'; fitRows(st);
    }
    /* v3.203.0: cameras with the storm's weather in front of them, one at a time over the whole screen (STORMZ.tv.cams says which; CAMTV airs them).
       A storm with none is passed over: its calm edge is not the storm. */
    function camsOf(key) {
      var s = find(key), k = N.cam[key]; if (!s || !STORMZ.tv.cams) return Promise.resolve([]);
      if (k && Date.now() - k.at < 8 * MIN) return k.p;
      k = N.cam[key] = { at: Date.now(), n: null, p: STORMZ.tv.cams(s, 200).then(function (L) { k.n = L.length; return L; }, function () { k.n = 0; return []; }) }; return k.p;
    }
    function camReady(key) { var s = find(key); return s ? zone(s).then(function () { return camsOf(key); }).then(function (L) { return L.length > 0; }) : false; }
    function number(key) {   // v3.217.0: the storm's number on the map of the country, which has at most four (segNational); 0 when it has none
      var L = typeof EVENTS !== 'undefined' ? EVENTS.list() || [] : [], rv = STORMZ.tv.rivers ? STORMZ.tv.rivers() : null, most = rv && rv.n >= 10 ? 3 : 4; for (var i = 0, n = 0; i < L.length && n < most; i++) if (L[i] && L[i].name) { n++; if (L[i].key === key) return n; } return 0;
    }
    function camLine(x) { return [camNow(x.ob), x.ev ? cap(low(x.ev)) + (x.end ? ' until ' + evWhen(x.end) : '') : ''].filter(Boolean).join(' \u00B7 '); }
    function showCam(key, st) {
      var s = find(key); if (!s) return false; var my = S.seq;
      return camsOf(key).then(function (L) {
        if (my !== S.seq || !L.length) return false;
        var t4 = top().map(function (x) { return x.key; }), k = Math.max(0, t4.indexOf(key)), no = number(key), n = camCountStorm(L.length, k, t4.length), order = camPickStorm(L, n);   // v3.217.0
        var towns = []; order.slice(0, n).forEach(function (x) { var t = x.c.town || x.c.title; if (t && towns.indexOf(t) < 0) towns.push(t); });   // v3.178.1: two cameras in one town said "Buffalo, NY and Buffalo, NY"
        head('Live from the storm', nm(s) + (L.length > n ? ': ' + n + ' of the ' + L.length + ' live cameras in its weather now' : '')); lead(towns.length > 4 ? towns.slice(0, 3).join(', ') + ' and ' + (towns.length - 3) + ' more' : andList(towns));
        CAMTV.show(st, order.map(function (x) { return { c: x.c, no: no, at: x.c.town || '', now: camLine(x) }; }), { want: n, each: camEach(n), slate: no ? 'Live from storm ' + no : 'Live from the storm', away: no ? 'Storm ' + no : 'Inside the storm', air: camSeen, lost: function (x) { camSeen(x); camSeen(x); } });
      }, function () { return false; });
    }
    /* ════ v3.232.0: a large storm, followed ════
       Mike, 29 December 2026: "Storms need to be better handled - difficult to follow a large storm. Also, should be in TV, checking in on multiple locations in the
       storm. All of it. TV should have closeups of metro areas in the storm. Think big." That night one winter storm lay over eight states, and National told it in
       four screens that could have been any storm's. A large one (STORMZ.tv.large) is now followed, by what the Storm Zone knows of it place by place:
         nat-next-<storm>      the whole storm moving, six hours at a time for three days: the Weather Service's own forecast, and who is in the worst of it as it goes
         nat-when-<storm>      who gets it when: its places in the order it is at its worst there, each with its next 72 hours as a strip
         nat-part-<storm>!<n>  one part of it close up (the Sierra Nevada), with each place's story beside it
         nat-spot-<storm>!<n>  one metro close up: its roads and towns, its own alerts, the last hour of radar, what it reports now, what comes next and how much
         nat-spotcam-...!<n>   a live camera there, where there is one
       n counts along the tour (the storm's parts by turns, the largest place of each first), three places a round, so each round looks in somewhere else.
       A smaller storm keeps the screens it had, with one place looked in on. */
    N.tour = {}; N.hit = {};
    /* evWhen, but just after midnight tomorrow's small hours are given their day: at 12:07 AM on a Wednesday, "1 AM tonight" was Thursday's */
    function when1(t, dated) { var w = evWhen(t, dated); return /tonight/.test(w) && t - Date.now() > 12 * 36e5 && +new Date(Date.now()).toLocaleString('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: tz() }) < 5 ? hrOf(t) + ' ' + (hrOf(t) === 'midnight' ? dayOf(t - 36e5) + ' night' : dayOf(t)) : w; }
    function tour(key) {   // -> a promise of { M: places in the tour's order, by: { id: place } }
      var s = find(key); if (!s || !STORMZ.tv.metros) return Promise.resolve(null); var t = N.tour[key]; if (t && Date.now() - t.at < 8 * MIN) return t.p;
      t = N.tour[key] = { at: Date.now(), v: t && t.v }; t.p = STORMZ.tv.metros(s, 20).then(function (L) {
        var P = STORMZ.tv.regions(s).map(function (p) { return p.name; }), by = {}, out = [], i = 0, left = L.filter(function (x) { return x.H; }); left.forEach(function (x) { (by[x.m.part] || (by[x.m.part] = [])).push(x); });
        Object.keys(by).forEach(function (k) { by[k].sort(function (a, b) { return b.m.s - a.m.s; }); if (P.indexOf(k) < 0) P.push(k); }); P.sort(function (a, b) { return ((by[b] || [])[0] ? by[b][0].m.s : -1) - ((by[a] || [])[0] ? by[a][0].m.s : -1); });
        while (out.length < left.length && i < 99) { P.forEach(function (p) { var x = (by[p] || [])[i]; if (x) out.push(x); }); i++; }
        t.v = out.filter(comes).concat(out.filter(function (x) { return !comes(x); })); return t.v; }, /* a place it is done with waits behind those it is not */ function (e) { console.warn('[TV] the storm\u2019s places: ' + e.message); return t.v || []; }); return t.p;
    }
    function comes(x) { return x.falling || !!(x.sum && (x.sum.on || x.sum.gust >= 40)); }
    function boardOf(T, most) {   // the first of each part, then the towns under the strongest alerts, then down the tour
      var o = [], put = function (x) { if (o.length < most && o.indexOf(x) < 0) o.push(x); }, n = {}; T.forEach(function (x) { if (!n[x.m.part] && comes(x)) { n[x.m.part] = 1; put(x); } }); T.forEach(function (x) { if (x.m.heart) put(x); }); T.forEach(put); return o;
    }
    function fresh(key, x) { var s = find(key), L = s ? STORMZ.tv.metrosNow(s) : []; return L.filter(function (y) { return y.m.id === x.m.id && y.H; })[0] || x; }
    function stop1(key, n) { var t = N.tour[key], L = (t && t.v) || []; return L.length ? fresh(key, L[n % L.length]) : null; }
    var KW = { snow: 'Snow', rain: 'Rain', ice: 'Ice' };
    function turns(H) {   // what falls, by turns: a kind that lasts three hours or more
      var o = []; (H || []).forEach(function (h) { var l = o[o.length - 1]; if (!h.k) return; if (l && l.k === h.k && h.t - l.b <= 7 * 36e5) { l.b = h.t + 36e5; l.n++; } else o.push({ k: h.k, a: h.t, b: h.t + 36e5, n: 1 }); });
      o = o.filter(function (x, i) { return x.n >= 3 || (o.length === 1); }); return o.filter(function (x, i) { return !i || x.k !== o[i - 1].k; });
    }
    function inches(v, k) { return v < 0.05 && k !== 'rain' ? 'a trace' : k === 'snow' ? (v >= 3 ? Math.max(1, Math.floor(v)) + ' to ' + Math.ceil(v * 1.12 + 0.5) + ' in' : (Math.round(v * 2) / 2 || 0.5) + ' in') : v.toFixed(v >= 10 ? 0 : k === 'ice' ? 2 : 1) + ' in'; }
    function amounts(x) {   // the totals worth saying, the storm's own first
      var s = x.sum, o = []; if (!s) return o; if (s.snow >= 0.3) o.push([inches(s.snow, 'snow'), 'snow']); if (s.ice >= 0.02) o.push([s.ice.toFixed(2) + ' in', 'ice']); if (s.kind === 'rain' ? s.water >= 0.05 : s.water >= 0.4 && s.snow < 3) o.push([inches(s.water, 'rain'), s.snow >= 0.3 ? 'water' : 'rain']); if (s.gust >= 35) o.push([Math.round(s.gust) + ' mph', 'gusts']); return o;
    }
    function dayOf(t) { return new Date(t).toLocaleDateString('en-US', { weekday: 'long', timeZone: tz() }); }
    function story(x, short) {   // one place's next three days in a line
      var s = x.sum, T = turns(x.H), a = T[0], b = T[1], w, at = Date.now(); if (!s) return ''; if (!s.on || !a) return s.gust >= 40 ? 'Gusts to ' + Math.round(s.gust) + ' mph, strongest around ' + when1(s.gustT) : 'Little more in the forecast';
      var seen = x.falling ? low(wxWords(x.ob) || KW[a.k]).replace(/,.*$/, '') : '', is = !seen ? '' : /snow/.test(seen) ? 'snow' : /freezing|sleet/.test(seen) ? 'ice' : /rain|drizzle|thunder/.test(seen) ? 'rain' : a.k, now = x.falling || a.a <= at + 36e5, mixed = T.length >= 3, end = s.open ? ' through ' + dayOf(s.off - 36e5) : ' until ' + when1(s.off);
      if (now) w = cap(seen || KW[a.k]) + ' now' + (mixed || (is && is !== a.k && b) ? ', then ' + andList([low(KW[a.k]), low(KW[b.k])].sort()) + ' by turns' + end : is && is !== a.k ? ', then ' + low(KW[a.k]) + end : b ? ', then ' + low(KW[b.k]) + ' from ' + when1(b.a) : ', lasting' + end);
      else w = (mixed ? cap(andList([low(KW[a.k]), low(KW[b.k])].sort())) + ' by turns' : KW[a.k]) + ' from ' + when1(a.a) + (b && !mixed ? ', then ' + low(KW[b.k]) + ' from ' + when1(b.a) : s.open ? end : ' to ' + when1(s.off));
      if (short || !s.peak) return w; return w + (s.peak - at < 3 * 36e5 ? (now ? ', heaviest in the next few hours' : '') : ', heaviest around ' + when1(s.peak));
    }
    function hrOf(t) { return new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', timeZone: tz() }).replace(/^12 AM$/, 'midnight').replace(/^12 PM$/, 'noon'); }
    function dayMarks(t0, hrs, long) {   // the days along a strip that starts at t0: a line at each midnight, the name in the middle of its day
      var o = '', cuts = [], i, d = function (t) { return new Date(t).toLocaleDateString('en-US', { weekday: long ? 'long' : 'short', timeZone: tz() }); }; for (i = 1; i < hrs; i++) if (d(t0 + i * 36e5) !== d(t0 + (i - 1) * 36e5)) cuts.push(i); cuts = [0].concat(cuts, [hrs]);
      for (i = 0; i + 1 < cuts.length; i++) { var a = cuts[i], b = cuts[i + 1]; if (i) o += '<i style="left:' + (100 * a / hrs).toFixed(2) + '%"></i>'; if (b - a >= (long ? 9 : 7)) o += '<b style="left:' + (100 * (a + b) / 2 / hrs).toFixed(2) + '%">' + esc(d(t0 + (a + 0.5) * 36e5)) + '</b>'; } return o;
    }
    function kindKey(list) { var k = {}; list.forEach(function (x) { (x.H || []).forEach(function (h) { if (h.k) k[h.k] = 1; if (h.gust >= 40) k.w = 1; }); }); return ['rain', 'snow', 'ice'].filter(function (x) { return k[x]; }).map(function (x) { return '<span><i style="background:' + STORMZ.tv.kcol[x] + '"></i>' + KW[x] + '</span>'; }).join('') + (k.w ? '<span><i class="w"></i>Gusts of 40 mph or more</span>' : '') + '<span class="dim">The taller the bar, the heavier. Shaded hours are night.</span>'; }

    /* who gets it when */
    function showWhen(key, st) {
      var s = find(key); if (!s) return false; return tour(key).then(function (T) {
        if (!T || T.length < 3) return false; layout('full'); var up = q('#tvEl').classList.contains('upright'), most = up ? 11 : (st.clientHeight || 700) > 880 ? 10 : 8, L = boardOf(T, most).map(function (x) { return fresh(key, x); }), at = function (x) { return x.sum && x.sum.peak ? x.sum.peak : x.sum && x.sum.gust >= 40 ? x.sum.gustT : 9e15; };
        L.sort(function (a, b) { return at(a) - at(b); }); var t0 = Math.floor(Date.now() / 36e5) * 36e5, hrs = 72; head('Who gets it when', nm(s));
        var here = L.filter(function (x) { return x.falling; }), nx = L.filter(function (x) { return x.sum && x.sum.peak && x.sum.peak > Date.now() + 2 * 36e5 && here.slice(0, 3).indexOf(x) < 0; }); lead(nx[0] ? (here.length ? andList(here.slice(0, 3).map(function (x) { return x.m.name; })) + (here.length > 1 ? ' have' : ' has') + ' it now. ' : '') + 'Worst next in ' + nx[0].m.name + ', around ' + when1(nx[0].sum.peak) + (nx.length > 1 ? '; last in ' + nx[nx.length - 1].m.name + ', ' + when1(nx[nx.length - 1].sum.peak) : '') : 'The next three days at the places in it');
        st.innerHTML = '<div class="sw-board"><div class="sw-row sw-head"><span>Now</span><span class="sw-days">' + dayMarks(t0, hrs, !up) + '</span><span class="num">Still to come</span></div>' + L.map(function (x) {
          var o = x.ob, am = amounts(x), pk = x.sum && x.sum.peak; return '<div class="sw-row"><span class="sw-city"><b>' + esc(x.m.name) + '</b><small>' + (o && o.tf != null ? '<em style="color:' + tcol(o.tf) + '">' + o.tf + '\u00B0</em> ' : '') + esc([o ? wxWords(o) : '', o && o.gust >= 30 ? 'gusts ' + o.gust : ''].filter(Boolean).join(', ') || x.m.st) + '</small></span>' +
            '<span class="sw-strip">' + STORMZ.tv.strip(x.H, hrs, tz()) + (x.alert ? alertSpan(x, t0, hrs) : '') + (pk ? '<i class="sw-pk" style="left:' + (100 * (pk + 18e5 - t0) / (hrs * 36e5)).toFixed(2) + '%"></i>' : '') + '</span><span class="sw-amt">' + (am.length ? am.slice(0, 2).map(function (a) { return '<b>' + esc(a[0]) + '<small>' + esc(a[1]) + '</small></b>'; }).join('') : '<b class="no">Little more</b>') + '</span></div>'; }).join('') +
          '<div class="sw-key">' + kindKey(L) + '<span><i class="al"></i>Its own alert</span><span><i class="pk"></i>The worst of it</span></div>' + stamp('National Weather Service forecast for each city, by the hour. Now: the nearest airport within 25 miles. Times are ' + city() + ' time.') + '</div>'; 
        /* no row half off the glass: with less room than reckoned, the ones that come last on the tour give way */
        var bd = q('.sw-board', st), tall = function () { return Array.prototype.reduce.call(bd.children, function (n, e) { return n + e.offsetHeight; }, 0); }, last = L.slice().sort(function (a, b) { return a.m.s - b.m.s; }); while (last.length > 4 && tall() > st.clientHeight - 6) { var go1 = last.shift(), i = L.indexOf(go1); bd.children[i + 1].remove(); L.splice(i, 1); } });
    }
    function alertSpan(x, t0, hrs) { var a = x.alert, l = Math.max(0, ((a.on || t0) - t0) / 36e5), r = Math.min(hrs, ((a.end || t0 + hrs * 36e5) - t0) / 36e5); return r <= l ? '' : '<u style="left:' + (100 * l / hrs).toFixed(2) + '%;width:' + (100 * (r - l) / hrs).toFixed(2) + '%;background:' + esc(a.col) + '"></u>'; }

    /* where it goes next */
    function partOfDay(a) { var h = +new Date(a + 3 * 36e5).toLocaleString('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: tz() }), d = new Date(a + 3 * 36e5), day = function (t) { return new Date(t).toLocaleDateString('en-US', { weekday: 'long', timeZone: tz() }); }; return h < 5 ? day(d - 6 * 36e5) + ', overnight' : day(d) + (h < 12 ? ' morning' : h < 17 ? ' afternoon' : h < 21 ? ' evening' : ' night'); }
    function showNext(key, st, r) {
      var s = find(key); if (!s) return false; var my = S.seq; layout('map'); head('Where it goes next', nm(s)); return Promise.all([STORMZ.tv.ahead(s), tour(key)]).then(function (X) {
        if (my !== S.seq) return; var A = X[0], T = X[1] || [], sum = function (x, f) { var k = 0, o = { snow: 0, ice: 0, water: 0 }; (x.H || []).forEach(function (h) { if (h.t >= f.s && h.t < f.e) { o.snow += h.snow; o.ice += h.ice; o.water += h.water; k++; } }); return k ? o : null; };
        /* a frame with next to nothing on it at the end of the run is not waited for */
        var F = A.frames, n = F.length; while (n > 6 && F[n - 1].much < 0.02) n--; var i = 0, tm; r.innerHTML = '<div class="sx-rail"><div class="sx-when"><small>Forecast for</small><b></b><span></span></div><div class="sx-bar"><i></i></div><div class="sx-list"></div></div>' + stamp('National Weather Service forecast, six hours at a time. Times are ' + city() + ' time.');
        q('.sx-list', r).innerHTML = [1, 2, 3, 4, 5].map(function () { return '<p><i></i><span>\u00A0</span><b>\u00A0</b></p>'; }).join(''); q('.sx-list', r).style.minHeight = q('.sx-list', r).offsetHeight + 'px'; q('.sx-when b', r).textContent = partOfDay(F[0].s); q('.sx-when span', r).textContent = cap(hrOf(F[0].s)) + ' to ' + hrOf(F[0].e);   // full height, and kept, before the map is measured: on an upright screen it stands under it
        var P = NATMAP.ahead(st, s, T.map(function (x) { return { name: x.m.name, la: x.m.la, lo: x.m.lo, pop: x.m.s + (x.m.heart ? 2 : 0) }; })); if (!P) return false;
        var draw = function () {
          var f = F[i]; STORMZ.tv.aheadPaint(P.cv, A, i, P.inv); q('.sx-when b', r).textContent = partOfDay(f.s); q('.sx-when span', r).textContent = cap(hrOf(f.s)) + ' to ' + hrOf(f.e); q('.sx-bar i', r).style.width = (100 * (i + 1) / n).toFixed(1) + '%';
          var L = T.map(function (x) { var o = sum(x, f); if (!o) return null; var k = o.ice >= 0.03 ? 'ice' : o.snow >= 0.3 ? 'snow' : o.water >= 0.04 ? 'rain' : ''; return k ? { x: x, k: k, v: k === 'snow' ? o.snow : k === 'ice' ? o.ice : o.water, w: k === 'snow' ? o.snow : k === 'ice' ? 20 * o.ice : 2.4 * o.water } : null; }).filter(Boolean).sort(function (a, b) { return b.w - a.w; }), on = {}; L.forEach(function (e) { on[e.x.m.name] = e.k; });
          Array.prototype.forEach.call(st.querySelectorAll('[data-spot]'), function (g) { g.setAttribute('data-k', on[g.getAttribute('data-spot')] || ''); });
          q('.sx-list', r).innerHTML = L.length ? L.slice(0, 5).map(function (e) { return '<p><i style="background:' + STORMZ.tv.kcol[e.k] + '"></i><span>' + esc(e.x.m.name) + '</span><b>' + (e.k === 'snow' ? (e.v < 1 ? 'under 1 in' : Math.round(e.v) + ' in') : e.v.toFixed(e.k === 'ice' ? 2 : 1) + ' in') + '<small>' + e.k + '</small></b></p>'; }).join('') : '<p class="no">None of its larger places are in it in these hours</p>'; };
        var step = function () { if (my !== S.seq || !st.contains(P.cv)) return; if (!S.paused) { i = (i + 1) % n; draw(); } tm = setTimeout(step, i === n - 1 ? 3200 : 1700); };
        draw(); tm = setTimeout(step, 2600); var most = function (k, least, say) { var x = T.filter(function (y) { return y.sum && y.sum[k] >= least; }).sort(function (a, b) { return b.sum[k] - a.sum[k]; })[0]; return x ? inches(x.sum[k], say) + ' of ' + say + ' at ' + x.m.name : ''; }, bits = [most('snow', 1, 'snow'), most('water', 0.75, 'rain')].filter(Boolean); lead(bits.length ? 'Most at its larger places over three days: ' + andList(bits) : 'The next three days');
      }, function (e) { console.warn('[TV] where it goes next: ' + e.message); return false; });
    }

    /* one part of it */
    function partKey(key, n) { var x = stop1(key, n), s = find(key), p = x && STORMZ.tv.regions(s).filter(function (y) { return y.name === x.m.part; })[0]; return p || null; }
    function showPart(key, n, st, r) {
      var s = find(key); if (!s) return false; var my = S.seq; return tour(key).then(function (T) {
        if (my !== S.seq) return; var p = partKey(key, n); if (!p) return false; var L = (T || []).filter(function (x) { return x.m.part === p.name; }).slice(0, 3).map(function (x) { return fresh(key, x); }), F = STORMZ.tv.facts(p);
        layout('map'); head(p.name, nm(s)); var U = STORMZ.tv.under((T || []).filter(function (x) { return x.m.part === p.name; })).slice(0, 2); lead(U.length ? cap(U.map(function (g) { return low(g[0]) + ' at ' + andList(g[1].slice(0, 3)); }).join('; ')) : mapLead(p, F));
        r.innerHTML = '<div class="sp-list">' + L.map(function (x) { var am = amounts(x); return '<section><h3>' + esc(x.m.name) + (x.ob && x.ob.tf != null ? '<em style="color:' + tcol(x.ob.tf) + '">' + x.ob.tf + '\u00B0</em>' : '') + '</h3><p>' + esc(story(x, true)) + '</p>' + (am.length ? '<b>' + am.slice(0, 2).map(function (a) { return esc(a[0]) + ' <small>' + esc(a[1]) + '</small>'; }).join(' ') + '</b>' : '') + '</section>'; }).join('') + '</div>' + (F.report && L.length < 3 ? fact('Top report, 24 hours', esc(F.report.mag + ' ' + F.report.unit), [F.report.what, lsrTown(F.report.city), F.report.st].filter(Boolean).join(', ')) : '') + stamp('National Weather Service forecast, next 72 hours.');
        var up = NATMAP.closeUp(st, p); return up ? up.then(function () {}, function () { return false; }) : false; });
    }

    /* one metro */
    function spotRoom(st) { var w = st.clientWidth || 1430, h = st.clientHeight || 830, foot = 128, k = w + 'x' + h; N.room = { w: w, h: h, H: Math.round(1000 * (h - foot) / w), k: k }; N.room.mi = Math.max(26, Math.min(58, N.room.H > 1000 ? 30 : 46)); return N.room; }
    function spotLoad(key, n) { var s = find(key), x = stop1(key, n); if (!s || !x) return Promise.resolve(null); var R = N.room || { H: 520, mi: 46 }; return STORMZ.tv.placeLoad(s, x.m, R.H, R.mi); }
    function showSpot(key, n, st, r) {
      var s = find(key); if (!s) return false; var my = S.seq; layout('map'); return tour(key).then(function () {
        var x = stop1(key, n); if (!x) return false; if (my !== S.seq) return; spotRoom(st); head(x.m.name + ', ' + x.m.st, (x.m.part ? x.m.part + '. ' : '') + nm(s)); lead(story(x)); var here = spotLoad(key, n);
        var o = x.ob, am = amounts(x), rows = []; if (o) rows.push(fact('Now', (o.tf != null ? '<span style="color:' + tcol(o.tf) + '">' + o.tf + '\u00B0</span> ' : '') + '<span class="so-wx">' + esc(cap(wxWords(o) || '')) + '</span>', [o.gust >= 20 ? 'Gusts ' + o.gust + ' mph' : o.mph != null ? (o.mph < 3 ? 'Calm' : 'Wind ' + o.mph + ' mph') : '', clock(o.t)].filter(Boolean).join(', ')));
        if (x.alert) rows.push('<div class="tv-fact so-al" style="--c:' + esc(x.alert.col) + '"><span class="tv-k">In force here</span><span class="tv-v">' + esc(x.alert.ev) + '</span><span class="tv-n">' + esc((x.alert.later ? 'From ' + when1(x.alert.on) + (x.alert.end ? ' to ' + when1(x.alert.end) : '') : x.alert.end ? 'Until ' + when1(x.alert.end) : '') + (x.more.length ? '; also ' + andList(x.more.map(low)) : '')) + '</span></div>');
        rows.push('<div class="tv-fact so-sum"><span class="tv-k">Still to come, 72 hours</span>' + (am.length ? '<span class="so-am">' + am.slice(0, 3).map(function (a) { return '<b>' + esc(a[0]) + '<small>' + esc(a[1]) + '</small></b>'; }).join('') + '</span>' : '<span class="tv-v">Little more</span>') + '</div>');
        if (x.rep) rows.push(fact('Nearest report', (x.rep.unit === 'mph' ? Math.round(x.rep.mag) : +(+x.rep.mag).toFixed(2)) + ' ' + x.rep.unit + ' <span class="so-wx">' + esc(low(x.rep.what)) + '</span>', [lsrTown(x.rep.city), x.rep.mi > 2 ? x.rep.mi + ' mi ' + x.rep.dir : '', clock(x.rep.t)].filter(Boolean).join(', ')));
        r.innerHTML = rows.join(''); var hrs = 72, t0 = Math.floor(Date.now() / 36e5) * 36e5; st.innerHTML = '<div class="so"><div class="so-map"><div class="state-load">Loading ' + esc(x.m.name) + '\u2026</div></div><div class="so-foot"><div class="so-key"></div><div class="so-strip"><div class="so-days">' + dayMarks(t0, hrs, st.clientWidth > 900) + '</div>' + STORMZ.tv.strip(x.H, hrs, tz()) + '</div></div></div>';
        return here.then(function (X) { if (my !== S.seq || !X) return; var el = document.createElement('div'); el.className = 'regmap-stage so-stage'; var h = q('.so-map', st); h.innerHTML = ''; h.appendChild(el);
          var D = STORMZ.tv.placeDraw(el, s, x.m, X, { px: Math.min(2400, h.clientWidth * (window.devicePixelRatio || 1)), said: function (t, last) { return '<b>' + (last ? 'Radar now' : 'Radar') + '</b> ' + esc(clock(t)); } });
          q('.so-key', st).innerHTML = D.evs.slice(0, 3).map(function (e) { return '<span><i style="background:' + esc(e[1]) + '"></i>' + esc(e[0]) + '</span>'; }).join('') + (D.radar ? '<span><i class="bar" style="background:' + STORMZ.tv.echoBar('rain') + '"></i>Rain</span>' + (D.radar.kinds ? '<span><i class="bar" style="background:' + STORMZ.tv.echoBar('snow') + '"></i>Snow</span>' : '') : '') + '<span class="so-nx">The next three days, by the hour' + (x.H.some(function (h1) { return h1.gust >= 40; }) ? '; gold is gusts of 40 mph or more' : '') + '</span>'; }); });
    }
    function spotCams(key, n) { return tour(key).then(function () { var x = stop1(key, n), s = find(key); if (!x || !s) return []; return zone(s).then(function () { return camsOf(key); }).then(function (L) { return L.map(function (c) { return { x: c, d: haversine(x.m.la, x.m.lo, +c.c.lat, +c.c.lon) }; }).filter(function (c) { return c.d <= 32; }).sort(function (a, b) { return a.d - 3 * a.x.s - b.d + 3 * b.x.s; }).map(function (c) { return c.x; }); }); }); }
    function showSpotCam(key, n, st) {
      var s = find(key); if (!s) return false; var my = S.seq; return spotCams(key, n).then(function (L) { if (my !== S.seq) return; if (!L.length) return false; var x = stop1(key, n), want = Math.min(L.length, 3), order = camPickStorm(L, want), no = number(key); N.hit[key] = S.cycle || 0;
        head('Live near ' + x.m.name, nm(s)); lead(story(x)); CAMTV.show(st, order.map(function (c) { return { c: c.c, no: no, at: c.c.town || '', now: camLine(c) }; }), { want: want, each: camEach(want), slate: 'Live near ' + x.m.name, away: 'Inside the storm', air: camSeen, lost: function (c) { camSeen(c); camSeen(c); } }); });
    }
    function followed(s) { return !!(STORMZ.tv.large && STORMZ.tv.ahead && STORMZ.tv.large(s)); }
    /* v3.233.0, Mike's "Sure": a storm of this size over home is followed on My Weather and Storm too: where it is, where it goes next, when, and the cities in it by turns */
    function overHome() { if (CFG.mode !== 'local' && CFG.mode !== 'pro' && CFG.mode !== 'storm' || homeUrgent() || !ok() || !STORMZ.tv.home) return null; return N.storms.filter(function (s) { if (!followed(s)) return false; try { var h = STORMZ.tv.home(s, +currentLat, +currentLon); return !!(h && h.in); } catch (e) { return false; } })[0] || null; }
    function homeRound(cyc) { var s = overHome(), a = 2 * (cyc || 0), at = function (p, n) { return 'nat-' + p + '-' + s.key + '!' + n; }; return !s ? [] : ['nat-map-' + s.key, 'nat-next-' + s.key, 'nat-when-' + s.key, at('spot', a), at('spotcam', a), at('spot', a + 1), at('spotcam', a + 1)]; }
    function watchHome() { if (away() || CFG.mode === 'cams') return; if (S.alerts.length) load(); }   // asked for only while something is in force at home
    function roundOf(s, k, cyc, odd) {   // one storm's screens for this round of the channel
      var a = (k ? 2 : 3) * cyc, at = function (p, n) { return p + '-' + s.key + '!' + n; }, of = function (p) { return p + '-' + s.key; };
      if (!STORMZ.tv.metros) return (k === 0 ? ['map', 'cities', 'reports', 'cam'] : k === 1 ? ['map', odd ? 'reports' : 'cities', 'cam'] : ['map', 'cam']).map(of);
      if (!followed(s)) return k === 0 ? [of('map'), of('cities'), at('spot', cyc), of('reports'), of('cam')] : k === 1 ? [of('map'), of(odd ? 'reports' : 'cities'), at('spot', cyc), of('cam')] : [of('map'), of('cam')];
      if (k === 0) return [of('map'), of('next'), of('when'), at('part', a), at('spot', a), at('spotcam', a), at('spot', a + 1), at('spotcam', a + 1), at('part', a + 2), at('spot', a + 2), at('spotcam', a + 2), of('reports'), of('cam')];
      return k === 1 ? [of('map'), of('next'), of('when'), at('spot', a), at('spotcam', a), at('spot', a + 1), of(odd ? 'reports' : 'cam')] : [of('map'), at('spot', cyc), of('cam')];
    }
    /* the outlooks, on the app's own outlook maps (OLMAP's cards, borrowed like the radar's and put back) */
    var OL = { d1cat: ['spc', 'Severe storm outlook', 'Storm Prediction Center', 'Where severe thunderstorms are possible today and tonight', 'storms'],
               ero1: ['wpc', 'Flooding rain outlook', 'Weather Prediction Center', 'Where rain could bring flash flooding today and tonight', 'rainOdds'],
               win11: ['wpc', 'Heavy snow outlook', 'Weather Prediction Center', 'The chance of 4 inches of snow or more in the next day', 'snowOdds'],
               qpf9: ['wpc', 'Rain and snow, next 3 days', 'Weather Prediction Center', 'Rain and melted snow expected over the next three days', 'rainOdds'],
               '610t': ['cpc', 'The 6 to 10 day outlook', 'Climate Prediction Center', 'Where it leans warmer or colder than normal, six to ten days out', ''] };
    function showOutlook(pid, st, r) {
      var o = OL[pid], card = o && $('olMap-' + o[0]); if (!card || typeof OLMAP === 'undefined') return false;
      var my = S.seq, sv0 = OLMAP._state(o[0]); if (sv0) sv0.view = 'us';   // the whole country; TV runs in a page of its own, so the app's own choice of view is not touched
      st.appendChild(card); layout('map'); head(o[1], o[2]); lead(o[3]); OLMAP.pick(o[0], pid); OLMAP.show(o[0]);
      railNotes(r, [['On this map', o[3] + '.']]);
      var say = function (l) { l = String(l || '').replace(/\(At Least/i, '(at least'); return o[0] === 'cpc' ? l.replace(/^Above (\d+)%\+?$/, 'Leaning warmer, $1% or more').replace(/^Below (\d+)%\+?$/, 'Leaning colder, $1% or more') : pid === 'qpf9' ? 'At least ' + l.replace('"', ' in') : pid === 'd1cat' && !/thunder/i.test(l) ? l + ' risk' : l; };
      return waitFor(function () { var sg = q('.ol-stage', card); if (!sg || sg.classList.contains('is-loading')) return false; if (q('svg', sg)) return 'ok'; var m = q('.state-load', sg); return m && !/^Loading/.test(m.textContent.trim()) ? 'fail' : false; }, 15000).then(function (res) {
        if (my !== S.seq) return; if (res !== 'ok') return false;
        var sv = q('.ol-stage svg', card), stamps = sv ? Array.prototype.map.call(sv.querySelectorAll('text'), function (t) { return t.textContent; }).filter(function (t) { return /^(Valid|Issued|Updated|Forecast)\b.*\d/.test(t); }) : [];
        var its = (OLMAP._state(o[0]) || {}).tvItems || [], here = '', la = +currentLat, lo = +currentLon;
        if (isFinite(la) && isFinite(lo)) its.forEach(function (it) { if (it.label && inGeom(lo, la, it.g)) here = it.label; });   // the areas are drawn lowest first: the last one that holds the place is its own
        railNotes(r, [['At ' + city(), here ? say(here) : o[0] === 'cpc' ? 'Equal chances: no lean either way' : 'Outside every area on this map'],
                      o[0] === 'cpc' ? ['On this map', o[3] + '.'] : ['Highest on the map', its.length ? say(its[its.length - 1].label) : 'No areas today']]);
        if (stamps[0]) r.insertAdjacentHTML('beforeend', stamp(stamps[0]));
      }, function () { if (my === S.seq) return false; });
    }
    function outlooks(st4) {   // the outlooks that belong to today's stories, then the look ahead; the usual three on a quiet day
      var kinds = {}, out = []; st4.forEach(function (s) { kinds[s.kind] = 1; });
      if (kinds.severe) out.push('d1cat'); if (kinds.flood || kinds.tropical || kinds.coastal) out.push('ero1'); if (kinds.winter) out.push('win11');
      if (!out.length) out.push('d1cat', 'qpf9'); else if (out.length < 2) out.push('qpf9');
      return out.slice(0, 2).concat(['610t']);
    }
    /* v3.182.0: Is it coming here? Home, then each saved place, against the day's stories: inside one (and under which alert), or how far
       from the nearest. Under it, what home's own forecast has: the same kind of weather within three days, or nothing like it. */
    function hereRows() {
      var st = top(), la = +currentLat, lo = +currentLon; if (!st.length || !isFinite(la) || !STORMZ.tv.home) return null;
      var who = [{ n: city(), la: la, lo: lo, home: true }].concat(PLACES.list().slice(0, 5).map(function (p) { return { n: String(p.n).split(',')[0], la: +p.la, lo: +p.lo }; }));
      return who.map(function (p) {
        var best = null; st.forEach(function (s) { var h = null; try { h = STORMZ.tv.home(s, p.la, p.lo); } catch (e) { h = null; } if (!h) return; if (h['in'] ? !(best && best.h['in']) : !best || (!best.h['in'] && h.mi < best.h.mi)) best = { s: s, h: h }; });
        return best ? { n: p.n, home: !!p.home, inn: !!best.h['in'], ev: best.h.ev || '', mi: best.h.mi, dir: best.h.dir, storm: nm(best.s), kind: best.s.kind } : null; }).filter(Boolean);
    }
    function showHere(st) {
      var R = hereRows(); if (!R || !R.length) return false; var h = R[0], e = event(), c = city(), mine = R.slice(1).filter(function (x) { return x.inn; });
      var verdict = h.inn ? c + ' is in it: ' + low(h.ev) : e && e.phase !== 'after' && e.a - Date.now() < 72 * HOUR ? 'For ' + c + ': ' + evLine(e).replace(/^./, function (x) { return x.toLowerCase(); }) : c + ' is ' + h.mi + ' miles from the nearest, with no storm in its own forecast for the next three days';
      layout('full'); head(h.inn ? 'It is here' : 'Is it coming here?', 'Against the storms in force now, and the National Weather Service forecast for ' + c);
      lead(verdict + (mine.length ? '. Of your places, ' + SAY.list(mine.map(function (x) { return x.n; })) + (mine.length === 1 ? ' is' : ' are') + ' in a storm' : ''));
      st.innerHTML = '<div class="nat-here' + (R.length === 1 ? ' one' : '') + '">' + R.map(function (x) { return '<div class="nat-here-row' + (x.inn ? ' in' : '') + '"><b>' + esc(x.n) + (x.home ? '<small>Home</small>' : '') + '</b><span>' + esc(x.inn ? 'In it' : x.mi + ' miles away') + '</span><i>' +
        esc(x.inn ? cap(low(x.ev)) + ', ' + x.storm : 'The nearest is ' + x.storm + (x.dir ? ', to the ' + TORN.longDir(String(x.dir).toUpperCase()) : '')) + '</i></div>'; }).join('') +
        (R.length <= 2 ? '<div class="nat-here-next">' + periods().slice(0, 4).map(function (p) { return '<section><h3>' + esc(p.name) + '</h3>' + (typeof wxColor === 'function' ? wxColor(p.shortForecast, !p.isDaytime, pop(p)) : '') + '<b style="color:' + tcol(tF(p)) + '">' + tF(p) + '\u00B0</b><p>' + esc(DESK.wx(p.shortForecast)) + '</p></section>'; }).join('') + '</div>' : '') +   // v3.224.0: what the answer rests on, and the room it left empty
        stamp('Distances are to the nearest county under one of the storm\u2019s alerts.') + '</div>';
    }
    /* Travel: the FAA's ground stops, delay programs, closures and delays (those at airports inside a storm first), and the interstates
       that run through each storm's counties under a warning. Around a holiday it says so. */
    function holiday() { var x = new Date(Date.now()).toLocaleDateString('en-US', { timeZone: tz(), month: 'numeric', day: 'numeric' }).split('/'), m = +x[0], n = +x[1]; return (m === 12 && n >= 20) || (m === 1 && n <= 2) ? 'Holiday travel' : m === 11 && n >= 21 ? 'Thanksgiving travel' : m === 7 && n <= 6 ? 'July Fourth travel' : 'Travel'; }
    function travelLoad() {
      if (!STORMZ.tv.travel) return Promise.resolve(false); if (N.trav && Date.now() - N.trav.got < 5 * MIN && N.trav.key === top().map(function (s) { return s.key; }).join('|')) return Promise.resolve(true);
      var k = top().map(function (s) { return s.key; }).join('|'); return STORMZ.tv.travel(top()).then(function (t) { N.trav = t; t.got = Date.now(); t.key = k; return true; }, function () { return false; });
    }
    function travel() {
      var t = N.trav; if (!t) return null; var rank = function (x) { return (x.storm ? 0 : 10) + (/Closure/i.test(x.type) ? 0 : /Ground Stop/i.test(x.type) ? 1 : /Ground Delay/i.test(x.type) ? 2 : 3); };
      /* v3.183.1: the FAA lists every closure, and most are not weather: on 24 December 2026 the only entry was John Wayne Airport's nightly
         curfew ("SNA AD AP CLSD DLY 0700-1415"), shown as the day's travel news. A closure is kept when it is inside a storm or its reason names weather. */
      var wx = /SNOW|ICE|ICING|WX|WEATHER|FLOOD|WIND|TSTM|THUNDER|STORM|HURRICANE|VOLCAN|FOG|VISIB/i;
      var air = t.air.filter(function (x) { return !/Closure/i.test(x.type) || x.storm || wx.test(x.reason || ''); }).sort(function (a, b) { return rank(a) - rank(b); }), roads = t.roads.filter(function (r) { return r.routes.length && find(r.key); });
      return air.length || roads.length ? { air: air, roads: roads, at: t.at, err: t.err } : null;
    }
    function showTravel(st) {
      var t = travel(); if (!t) return false; var inS = t.air.filter(function (x) { return x.storm; }), r0 = t.roads[0];
      layout('full'); head(holiday(), 'Federal Aviation Administration airport status' + (t.at ? ', ' + clock(t.at) : '') + ', and the interstates under a warning. Cancellations are not in it');
      lead(inS.length ? plural(inS.length, 'airport') + ' inside a storm ' + (inS.length === 1 ? 'has' : 'have') + ' a ground stop or delays' + (t.air.length > inS.length ? ', ' + (t.air.length - inS.length) + ' more elsewhere' : '')
        : t.air.length ? plural(t.air.length, 'airport') + ' with a ground stop or delays, none inside a storm' : r0 && find(r0.key) ? 'No airport delays reported. I-' + r0.routes.slice(0, 3).join(', I-') + ' run' + (r0.routes.length === 1 ? 's' : '') + ' through ' + nm(find(r0.key)) : '');
      st.innerHTML = '<div class="nat-trav"><div class="nat-trav-air"><h3>Airports</h3>' + (t.air.length ? t.air.slice(0, 6).map(function (x) { var s = x.storm && find(x.storm);
          return '<div class="nat-trav-row' + (s ? ' in' : '') + '"><b>' + esc(x.code) + '</b><span>' + esc(x.text) + '<small>' + esc(s ? 'In ' + nm(s) : /^[A-Z0-9 \/.-]+$/.test(x.reason || '') ? '' : clip(cap(String(x.reason || '').replace(/^[a-z]+:/i, '')), 60)) + '</small></span></div>'; }).join('') : '<p class="nat-trav-none">' + esc(t.err ? 'The FAA\u2019s status did not load.' : 'No ground stops or delays reported.') + '</p>') + '</div>' +
        '<div class="nat-trav-road"><h3>Interstates under a warning</h3>' + (t.roads.length ? t.roads.slice(0, 4).map(function (r) { return '<div class="nat-trav-row"><span>' + esc(nm(find(r.key))) + '<small>' + esc('I-' + r.routes.slice(0, 6).join(', I-') + (r.routes.length > 6 ? ' and ' + (r.routes.length - 6) + ' more' : '')) + '</small></span></div>'; }).join('') : '<p class="nat-trav-none">None run through a county under a warning.</p>') + '</div></div>';
    }
    /* v3.220.0: the biggest storms, for Chase's board and rundown */
    function big(n) {
      if (typeof STORMZ === 'undefined' || !STORMZ.tv) return [];
      return top().slice(0, n).map(function (s) {
        var F = STORMZ.tv.facts(s), t = two(F), many = function (ev) { return low(ev).replace(/y$/, 'ie').replace(/ch$/, 'che') + 's'; }, h = currentLat && STORMZ.tv.home ? STORMZ.tv.home(s, +currentLat, +currentLon) : null; if (!t.length) return null;
        return { key: s.key, name: nm(s), region: s.region || '', ev: t[0][0], col: evCol(t[0][0]), say: cap(many(t[0][0])) + ' in ' + plural(t[0][1], 'county', 'counties'), also: [t[1] ? many(t[1][0]) + ' in ' + t[1][1] : '', F.end ? 'until ' + evWhen(F.end) : ''].filter(Boolean).join('; '),
          gust: F.gust && F.gust.mph >= 40 ? F.gust.mph : 0, from: !h ? '' : h.in ? city() + ' is in it' : h.mi + ' miles ' + TORN.longDir(h.dir) + ' of ' + city() }; }).filter(Boolean);
    }
    function quiet() { return top().map(function (s) { return 'nat-map-' + s.key; }).concat(['nat-ol-d1cat']); }
    function camList() {   // v3.182.0: Cameras goes where the weather is: home when it is falling here, then a camera inside each of the day's stories
      var L = [], wet = wetWx(skyNow()) || !!NOWL.echo(); if (wet) L.push('cams'); top().forEach(function (s) { L.push('nat-cam-' + s.key); }); if (!wet) L.push('cams'); L.push('nat-index');
      return L.map(function (id) { return /^nat-/.test(id) ? seg(id) : byId(id); }).filter(Boolean);
    }
    function mk(id) {
      if (/^ch-/.test(id)) return CHASE.mk(id);
      if (/^wd-/.test(id)) return WATCHD.mk(id);   // v3.220.0
      if (/^mdl-/.test(id)) return MDL.seg(id);   // v3.206.0
      if (id === 'nat-here') return { id: id, title: 'Is it coming here?', voice: '', show: showHere, len: 16, when: function () { var R = hereRows(); return !!(R && R.length); }, why: function () { return 'Where ' + city() + ' and your places stand to the storms'; } };
      if (id === 'nat-travel') return { id: id, title: 'Travel', voice: '', show: showTravel, len: 17, prep: travelLoad, when: function () { return !N.trav || !!travel(); }, why: function () { return 'Airports and interstates inside the storms'; } };
      var m = /^nat-(map|cities|reports|cam|next|when|part|spotcam|spot)-([^!]+)(?:!(\d+))?$/.exec(id), o = /^nat-ol-(\w+)$/.exec(id);
      if (id === 'nat-index') return { id: id, why: function () { return 'Every storm in force, the most dangerous first'; }, title: 'Across the country', voice: 'national', show: segNational, len: 18, prep: function () { return Promise.all([load(), NATMAP.load().catch(function () {})]).then(function () { return true; }); } };
      if (id === 'nat-home') return { id: id, why: function () { return 'Back home: the headline for ' + city(); }, title: 'Back home', voice: 'open', show: segOpen, len: 10 };
      if (o && OL[o[1]]) return { id: id, why: function () { return o[1] === '610t' ? 'Looking past the week' : 'The outlook that goes with today\u2019s storms'; }, title: OL[o[1]][1], voice: OL[o[1]][4], show: function (st, r) { return showOutlook(o[1], st, r); }, len: 15 };
      if (!m) return null;
      var key = m[2], need = function () { var s = find(key); return s ? zone(s) : false; }, ahead = function () { var s = find(key); return s ? zone(s).then(function (ok) { return NATMAP.closeLoad(s).then(function () { return ok; }); }) : false; };
      var rank = function () { var t = top(), k = t.map(function (s) { return s.key; }).indexOf(key); return k < 0 ? '' : k === 0 ? 'The most dangerous storm in force now' : ['Second', 'Third', 'Fourth'][k - 1] + ' of ' + t.length + ' storms, by danger'; };
      var part = function (what) { return function () { var s = find(key); return s ? what + nm(s) : ''; }; };
      if (m[1] === 'map') return { id: id, why: rank, nat: key, title: nm(find(key)) || 'The storm', voice: 'event', show: function (st, r) { return showMap(key, st, r); }, len: 20, prep: ahead, when: function () { return !!find(key); } };
      if (m[1] === 'next') return { id: id, why: part('The next three days of it: '), nat: key, title: 'Where it goes next', voice: '', show: function (st, r) { return showNext(key, st, r); }, len: 24, prep: function () { var s = find(key); return s ? Promise.all([STORMZ.tv.ahead(s), NATMAP.load(), tour(key)]).then(function () { return true; }) : false; }, when: function () { return !!find(key); } };
      if (m[1] === 'when') return { id: id, why: part('Its places, in the order it is worst there: '), nat: key, title: 'Who gets it when', voice: '', show: function (st) { return showWhen(key, st); }, len: 21, prep: function () { return tour(key).then(function (T) { return !!T && T.length >= 3; }); }, when: function () { return !!find(key); } };
      var n = +(m[3] || 0), said = function () { var x = stop1(key, n); return x ? x.m : null; };
      if (m[1] === 'part') return { id: id, why: part('One part of it: '), nat: key, title: 'One part of the storm', tell: function () { var p = partKey(key, n); return p ? p.name : ''; }, voice: '', show: function (st, r) { return showPart(key, n, st, r); }, len: 19, prep: function () { return Promise.all([tour(key), NATMAP.load()]).then(function () { var p = partKey(key, n); return p ? NATMAP.closeLoad(p).then(function () { return true; }) : false; }); }, when: function () { return !!find(key); } };
      if (m[1] === 'spot') return { id: id, why: part('Looking in on one place in it: '), nat: key, title: 'A city in the storm', tell: function () { var x = said(); return x ? x.name : ''; }, voice: '', show: function (st, r) { return showSpot(key, n, st, r); }, len: 21, prep: function () { return tour(key).then(function (T) { return T && T.length ? spotLoad(key, n).then(function () { return true; }) : false; }); }, when: function () { return !!find(key); } };
      if (m[1] === 'spotcam') return { id: id, why: part('A camera in that place: '), nat: key, title: 'Live from there', tell: function () { var x = said(); return x ? 'Live near ' + x.name : ''; }, voice: 'cams', rights: true, show: function (st) { return showSpotCam(key, n, st); }, len: function () { return CAMTV._C() ? CAMTV.secs() : 20; }, prep: function () { return spotCams(key, n).then(function (L) { return L.length > 0; }); }, when: function () { return !!find(key); } };
      if (m[1] === 'cities') return { id: id, why: part('Who is in it: '), nat: key, title: 'The cities in it', voice: '', show: function (st) { return showCities(key, st); }, len: 18, prep: need, when: function () { return !!find(key); } };
      if (m[1] === 'reports') return { id: id, why: part('What it has done: '), nat: key, title: 'Reports so far', voice: '', show: function (st) { return showReports(key, st); }, len: 17, prep: need, when: function () { return !!find(key); } };
      return { id: id, why: part('A camera inside it: '), nat: key, title: 'Live from the storm', voice: 'cams', rights: true, show: function (st) { return showCam(key, st); }, len: function () { return CAMTV._C() ? CAMTV.secs() : 22; }, prep: function () { return camReady(key); }, when: function () { return !!find(key) && !(N.hit[key] === (S.cycle || 0) && !CFG.seg); } };   // v3.232.0: not in a round that has already looked through a camera at one of the storm's places
    }
    function seg(id) {   // a story's map carries the story's name; the narrator's "The big weather story" is said once a pass, for the first
      var s = N.segs[id] || (N.segs[id] = mk(id)); if (s && s.nat && /^nat-map-/.test(id)) { var st = find(s.nat), t0 = top()[0]; if (st) s.title = nm(st); s.voice = t0 && t0.key === s.nat ? 'event' : ''; } if (s && s.tell) s.title = s.tell() || s.title; return s;
    }
    function list() {
      if (CFG.mode === 'chase') return CHASE.list();
      if (CFG.mode === 'watch') return WATCHD.list();
      if (CFG.mode === 'cams') return camList();
      if (CFG.mode === 'models') return MDL.list();   // v3.206.0
      /* v3.223.0: Chase's and Watches' best is in National's own round. A serious warning (a tornado first) comes straight after the country's map, two at
         most; then the stories; then what the centers are watching: a tornado or severe thunderstorm watch close up, before the stories when there is one,
         else the discussion that comes first. The country's radar gives its place up on those rounds (the map of the country has the radar on it), and after the
         first round Is it coming here? and Travel take turns. */
      var L = ['nat-index'], st4 = top(), odd = (S.cycle || 0) % 2, cyc = S.cycle || 0, hot = CHASE.told(CHASE.top(6).filter(function (w) { return w.ev === 'Tornado Warning' || CHASE.serious(w); })).slice(0, 2), wl = WATCHD.live(), ww = wl.filter(function (x) { return x.kind === 'watch'; }), wd = [];
      hot.forEach(function (w) { L.push('ch-live-' + CHASE.key(w)); }); if (hot[0]) L.splice(2, 0, 'ch-words-' + CHASE.key(hot[0]));   // v3.233.0: the gravest warning's own text, whatever its kind
      if (wl.length) { wd.push('wd-board'); (ww.length ? ww.slice(0, 2) : [wl[cyc % wl.length]]).forEach(function (x) { wd.push('wd-' + x.id); }); }
      if (!wd.length && !hot.length || odd) L.push('nationalRadar'); if (ww.length) L = L.concat(wd);
      st4.forEach(function (s, k) { roundOf(s, k, cyc, odd).forEach(function (p) { L.push('nat-' + p); }); });
      if (!ww.length) L = L.concat(wd);
      if (st4.length) { if (!cyc || odd) L.push('nat-here'); if (!cyc || !odd) L.push('nat-travel'); }   // v3.182.0
      outlooks(st4).forEach(function (p) { L.push('nat-ol-' + p); });
      L.push('nat-home');
      return L.map(function (id) { return /^(nat|ch|mdl|wd)-/.test(id) ? seg(id) : byId(id); }).filter(Boolean);
    }
    return { quiet: quiet, homeRound: homeRound, overHome: overHome, watchHome: watchHome, _tour: tour, _story: story, _turns: turns, _round: roundOf, big: big, here: hereRows, travel: travel, on: on, load: load, list: list, seg: seg, act: act, radarNotes: radarNotes, first: function () { var s = top()[0]; return s ? nm(s) : ''; }, fix: function (t) { return nm({ name: t }); }, _N: N, _cams: camsOf, _wx: wxWords, _outlooks: outlooks, _lead: mapLead };
  })();

  /* ════ v3.206.0: the Models channel ════
     The computer models against each other and against the National Weather Service forecast, for a place. Everything on it is free: Open-Meteo for
     the figures at the place, the models' own files for the maps (GRIBF in app.js), the Iowa Environmental Mesonet for what the thermometer read.
     v3.212.0: the channel turns to the weather (scene, plan). A storm within two days or any other hazard opens it with an act of its own; on a quiet
     day it runs as it first did.
     v3.226.0: the round is made of simpler screens ("read from across a room", further down), the bottom line (mdl-brief) first; what is described here is what
     "More detail" shows. The screens:
       mdl-hrrr, mdl-near  the two close-ups: NOAA's 2-mile HRRR, hour by hour, in the fields the weather calls for (EL): temperature, wind chill, heat
                           index, gusts, snow, ice, rain, visibility, cloud, fuel for storms, rotating storms, smoke
       mdl-refs            v3.227.0: the odds of it, from NOAA's fourteen 2-mile forecasts
       mdl-four            the storm's own total from the NBM (every 1.6 miles), HRRR, RRFS, GFS and ECMWF, one map each
       mdl-lines           hour by hour at the place, a line for each model and the official forecast's, of the thing that matters most
       mdl-highs           four days of highs (of lows, when the cold leads) by the NBM
       mdl-jet             the jet stream and the ridges and troughs, evening by evening, by the GFS
       mdl-week            the week's highs and rain or snow from seven models under the official forecast
       models, future      (My Weather's own screens) a storm's totals; the HRRR's radar, when something is on the way
       mdl-rain, mdl-snow  the week's rain and melted snow, GFS beside ECMWF; snow in the area when no close-up has it. Left out when there is none
       mdl-temps           the afternoon of the week on which the GFS and the ECMWF differ most around the place
       mdl-duel            the whole country by the same two, evening by evening, and the day they part
       mdl-odds, mdl-moved, mdl-score   the ECMWF run 51 times; what the runs of the past three days said; two weeks against the nearest station
       forecaster, forecast             what the forecasters make of it, and the official week, last
     Maps are drawn as fine as the glass they are on (tvStill's px, shade), and a run of them is kept as pictures.
     A model's figure is never called the forecast. A screen whose source does not answer, or with nothing on its map, is passed over. The channel
     sets its own screens as National does: only a warning that cannot wait takes it (homeTakes).
     The maps were first all of the lower 48 (25 December 2026, before it aired). The owner's word for them was marginal: the place was a dot, on
     fields read every 35 miles. They are drawn now by the regional map itself (REGMAP.tvStill), at the files' full detail. */
  var MDL = (function () {
    var HR = 36e5, DAY = 864e5, C = {}, OM = 'https://api.open-meteo.com/v1/forecast', PR = 'https://previous-runs-api.open-meteo.com/v1/forecast', NOTE = 'Models are guidance, not the forecast';
    var LIST = [['ncep_nbm_conus', 'NBM', '#E6EAF2', 'NOAA, a blend of many', 'the NBM'], ['gfs_global', 'GFS', '#7CC0EE', 'NOAA', 'the GFS'], ['ecmwf_ifs', 'Euro', '#F87171', 'Europe (ECMWF)', 'the Euro'],
                ['ecmwf_aifs025_single', 'Euro AI', '#F9A8D4', 'Europe, AI-based', 'the Euro\u2019s AI model'], ['gem_seamless', 'GEM', '#C9A27A', 'Canada', 'the GEM'],
                ['icon_seamless', 'ICON', '#4ADE80', 'Germany', 'the ICON'], ['ukmo_seamless', 'UKMO', '#A78BFA', 'United Kingdom', 'the UKMO'], ['ncep_hrrr_conus', 'HRRR', '#FB923C', 'NOAA, next 2 days', 'the HRRR']];
    /* v3.231.0: the RRFS, NOAA's 2-mile model out to 84 hours (in the NAM's place since 3 November 2026). It stands where the UKMO stood for as long as it reaches: the hours,
       tomorrow's high, the first days of the week. Both were scored on 18 runs of 4 November to 25 December 2026 at 167 airports: a day ahead the RRFS missed the high by 3.0 degrees and the
       low by 2.9, the UKMO by 3.4 and 3.7, its days too flat (highs 2.7 too cold, lows 2.8 too warm); from the third day they are even, and past 84 hours the UKMO beats the GFS (3.8 against 4.2
       on days 4 and 5), so it keeps the rest of the week. For heavy rain the UKMO was the better, so it stays in My Weather's storm totals. The lower 48 only. */
    var RR = ['ncep_rrfs_conus', 'RRFS', '#2DD4BF', 'NOAA, next 3 days', 'the RRFS'], ALL = LIST.concat([RR]);
    if (typeof GRIBF !== 'undefined' && GRIBF.SRC.rrfs0 && !GRIBF.SRC.rrfs) GRIBF.SRC.rrfs = Object.assign({}, GRIBF.SRC.rrfs0, { back: 24, reach: function () { return 84; } });   // the same files as the REFS's first forecast, which are read to 60 hours there
    function ids(L) { return L.map(function (m) { return m[0]; }).join(','); }
    function withRR(L, url) {   // what Open-Meteo has for the models of L and the RRFS; without it when it will not take that name, so a new name can never cost the others their screen
      if (!onMap()) return js(url(ids(L))); return js(url(ids(L.concat([RR])))).catch(function (e) { if (/limit|HTTP 429|HTTP 5/i.test(e && e.message || '')) throw e; console.warn('[TV] models: without the RRFS: ' + (e && e.message || e)); return js(url(ids(L))); }); }
    var TWO = [['gfs', 'GFS', 'NOAA'], ['ec', 'Euro', 'Europe (ECMWF)']];
    var DEEP = P.get('detail') === '1' || lsGet('tv_mdl_detail', '0') === '1';   // v3.226.0
    function deep(on) { if (on != null) { DEEP = !!on; lsSet('tv_mdl_detail', DEEP ? '1' : '0'); if (DEEP) P.set('detail', '1'); else P.delete('detail'); } return DEEP; }
    function kind1(id) { return DEEP ? id : id + '1'; }   // what is drawn for one map at a time is kept apart from what is drawn side by side

    /* ---- fetching, each thing once for a while; what is held stands in for up to six hours when a new one does not come ---- */
    function js(u) { return netFetch(u).then(function (r) { return r.json().then(function (j) { if (!r.ok || (j && j.error)) throw new Error((j && j.reason) || 'HTTP ' + r.status); return j; }, function () { throw new Error('HTTP ' + r.status); }); }); }
    function idOf(id) { return /^us-/.test(id) ? id : id + '|' + placeKey(); }
    function once(id, ttl, load) {
      var k = idOf(id), c = C[k]; if (c && c.p) return c.p; if (c && c.d && Date.now() - c.at < ttl) return Promise.resolve(c.d);
      c = C[k] = { d: c ? c.d : null, at: c ? c.at : 0, p: null };
      return (c.p = load(c.d).then(function (d) { c.d = d; c.at = Date.now(); c.p = null; return d; },
        function (e) { c.p = null; console.warn('[TV] models, ' + id + ': ' + (e && e.message || e)); if (c.d && Date.now() - c.at < 6 * HR) return c.d; throw e; }));
    }
    function got(id) { var c = C[idOf(id)]; return c ? c.d : null; }
    function at(la, lo) { return '?latitude=' + (+la).toFixed(4) + '&longitude=' + (+lo).toFixed(4) + '&timezone=auto&timeformat=unixtime&temperature_unit=fahrenheit&precipitation_unit=inch'; }

    /* ---- days, in the place's own time ---- */
    function key(ms) { return locDTF({ year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms)); }
    function wd(ms, how) { return locDTF({ weekday: how || 'long' }).format(new Date(ms)); }
    function dayName(ms) { var n = Date.now(); return key(ms) === key(n) ? 'today' : key(ms) === key(n + DAY) ? 'tomorrow' : wd(ms); }
    function noons(n) {   // the days to show: from today before noon, else from tomorrow
      var h = +locDTF({ hour: 'numeric', hourCycle: 'h23' }).format(new Date()), a = Date.now() + (12 - h) * HR, out = []; for (var i = h < 12 ? 0 : 1; out.length < n; i++) out.push(a + i * DAY); return out;
    }
    function byDay(t) { var o = {}; t.forEach(function (x, i) { var k = key(x); (o[k] || (o[k] = [])).push(i); }); return o; }
    function inches(v) { return v >= 9.95 ? Math.round(v) + '' : v >= 1 ? v.toFixed(1) : v.toFixed(2).replace(/0$/, ''); }
    function from(a, b, f) { var x = f(a), y = f(b); return x === y ? x : x + ' to ' + y; }
    function deg(v) { return Math.round(v) + '\u00B0'; }
    function many(n) { return ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen'][n] || String(n); }
    function runOf(t) { return clock(t) + ' ' + wd(t, 'short'); }

    /* ════ the week by model ════ */
    var WET = 0.05, SN = 0.2;
    function weekLoad() {
      return once('week', 30 * MIN, function () { var L = LIST.slice(0, 7);
        return withRR(L, function (M) { return OM + at(currentLat, currentLon) + '&forecast_days=9&daily=temperature_2m_max,precipitation_sum,snowfall_sum&models=' + M; }).then(function (j) {
          var D = j.daily, t = D.time.map(function (s) { return s * 1000 + 12 * HR; });
          return { t: t, rows: L.concat([RR]).map(function (m) { var g = function (k) { return D[k + '_' + m[0]] || []; }; return { m: m, hi: g('temperature_2m_max'), q: g('precipitation_sum'), sn: g('snowfall_sum').map(function (v) { return v == null ? null : v * 10 / 7; }) }; }) }; }); });   // Open-Meteo makes snow at 7 to 1; the app's comparisons are at 10 to 1
    }
    function nwsDays(N) {
      var by = {}; periodsAll().forEach(function (p) { var k = key(Date.parse(p.startTime) + (p.isDaytime ? 0 : -6 * HR)), o = by[k] || (by[k] = { hi: null, pop: null }), c = pop(p); if (p.isDaytime) o.hi = tF(p); if (o.pop == null || c > o.pop) o.pop = c; });
      hourRows().forEach(function (h) { var o = by[key(h.t)]; if (!o) return; o.sn = (o.sn || 0) + h.sn; o.q = (o.q || 0) + h.q; if (h.wet && h.ty) o[/snow|mix/.test(h.ty) ? 'cold' : 'mild'] = (o[/snow|mix/.test(h.ty) ? 'cold' : 'mild'] || 0) + 1; });
      return N.map(function (n) { return by[key(n)] || { hi: null, pop: null }; });
    }
    function week() {   // -> the table: the days, a row for the official forecast and one for each model, and what they add up to
      var d = got('week'); if (!d) return null; var ix = {}; d.t.forEach(function (t, i) { ix[key(t)] = i; });
      var N = noons(6).filter(function (n) { return ix[key(n)] != null; }); if (N.length < 3) return null;
      var rows = d.rows.map(function (r) { return { m: r.m, c: N.map(function (n) { var i = ix[key(n)], hi = r.hi[i], q = r.q[i], sn = r.sn[i]; return hi == null ? null : { m: r.m, hi: hi, q: q == null ? null : q, sn: sn == null ? 0 : sn }; }) }; });
      /* v3.231.0: the RRFS's whole days, then the UKMO's: one row and one voice in every count, so each day has as many models as the next */
      var rr = rows.pop(), uk = rows.filter(function (r) { return r.m[1] === 'UKMO'; })[0], n3 = rr.c.filter(Boolean).length;
      if (n3 && uk) { var past = uk.c.some(function (x, i) { return x && !rr.c[i]; }), lastR = N.filter(function (n, i) { return rr.c[i]; }).pop(); uk.c = uk.c.map(function (x, i) { return rr.c[i] || x; }); uk.m = past ? ['', 'RRFS, UKMO', RR[2], 'NOAA to ' + wd(lastR, 'short') + ', then the UK', 'the RRFS'] : RR; }
      rows = rows.filter(function (r) { return r.c.filter(Boolean).length >= 2; });
      if (rows.length < 3) return null;
      var nw = nwsDays(N), days = N.map(function (n, i) { var c = rows.map(function (r) { return r.c[i]; }).filter(Boolean), h = c.map(function (x) { return x.hi; }), w = c.filter(function (x) { return x.q >= WET || x.sn >= SN; }), sn = w.filter(function (x) { return x.sn >= SN; });
        var o = nw[i], snow = o.cold || o.mild ? (o.cold || 0) > (o.mild || 0) : sn.length * 2 > w.length;   // v3.226.0: whether it is snow is the official forecast's to say, and the amounts are water, melted: Open-Meteo counts snow in the mountains as rain where its own ground is lower (29 December 2026, Truckee: 7 to 9 in of snow from the ECMWF there, 52 in its own files)
        return { n: n, of: c.length, lo: Math.min.apply(null, h), hi: Math.max.apply(null, h), mid: h.slice().sort(function (a, b) { return a - b; })[h.length >> 1], wet: w.length, snow: snow, amt: w.map(function (x) { return x.q; }).sort(function (a, b) { return a - b; }) }; }).map(function (x) { x.gap = Math.round(x.hi) - Math.round(x.lo); return x; });
      return { N: N, rows: rows, nws: nw, days: days };
    }
    function sayWeek(w) {
      var D = w.days.filter(function (x) { return x.of >= 3; }), last = D[D.length - 1], best = D.reduce(function (a, b) { return b.wet / b.of > a.wet / a.of ? b : a; }), wide = D.reduce(function (a, b) { return b.gap > a.gap ? b : a; }), a, b;
      var what = best.snow ? 'snow' : 'rain', amt1 = best.amt.length ? from(best.amt[0], best.amt[best.amt.length - 1], inches) + (best.snow ? ' in of water' : ' in') : '';
      if (!best.wet) a = 'No model has rain or snow here through ' + wd(last.n);
      else if (best.wet === best.of) a = 'Every model has ' + what + ' ' + dayName(best.n) + ', ' + amt1;
      else a = cap(many(best.wet)) + ' of the ' + many(best.of) + ' models ' + (best.wet === 1 ? 'has ' : 'have ') + what + ' ' + dayName(best.n) + (best.wet * 2 >= best.of ? ', ' + amt1 : '');
      b = wide.gap >= 6 ? 'They are furthest apart on ' + wd(wide.n) + '\u2019s high: ' + deg(wide.lo) + ' to ' + deg(wide.hi) : 'Their highs are within ' + deg(Math.max(2, wide.gap)) + ' of each other every day';
      return a + '. ' + b;
    }
    function segWeekly(st) {
      var w = week(); if (!w) return false; if (!DEEP) return weekPlain(st, w); layout('full'); head('What the models say', city() + '  \u00B7  Highs, and rain or snow, day by day'); lead(sayWeek(w));
      var wide = w.days.reduce(function (a, b) { return b.gap > a.gap ? b : a; }), cell = function (i, h, s, wet) { return '<span class="' + (w.days[i] === wide && wide.gap >= 6 ? 'far' : '') + '">' + (h == null ? '<b>\u2013</b>' : '<b style="color:' + tcol(Math.round(h)) + '">' + deg(h) + '</b>') + '<small' + (wet ? ' class="wet"' : '') + '>' + s + '</small></span>'; };
      st.innerHTML = '<div class="md2" style="--n:' + w.N.length + '"><div class="md2-row md2-head"><span></span>' + w.N.map(function (n) { return '<span>' + esc(cap(wd(n, 'short'))) + ' ' + locDTF({ day: 'numeric' }).format(new Date(n)) + '</span>'; }).join('') + '</div>' +
        '<div class="md2-row md2-nws"><span class="who"><b>NWS forecast</b><small>The official forecast</small></span>' + w.nws.map(function (x, i) { return cell(i, x.hi, x.pop == null ? '' : x.pop < 10 ? 'dry' : x.pop + '% chance', x.pop >= 10); }).join('') + '</div>' +
        w.rows.map(function (r) { return '<div class="md2-row"><span class="who"><i style="background:' + r.m[2] + '"></i><b>' + esc(r.m[1]) + '</b><small>' + esc(r.m[3]) + '</small></span>' + r.c.map(function (x, i) { return !x ? cell(i, null, '') : x.q >= 0.01 ? cell(i, x.hi, inches(x.q) + ' in', x.q >= WET) : cell(i, x.hi, 'dry'); }).join('') + '</div>'; }).join('') +
        stamp(NOTE + '  \u00B7  Models via Open-Meteo, a calendar day\u2019s high, and its rain or melted snow. The shaded day is where they differ most') + '</div>';
    }

    /* ════ the maps: two models at the same hours ════
       Seven evenings, 00 UTC (6 or 7 PM in the middle and east of the country), from the first that both runs give 24 hours to. For each: sea-level
       pressure, the temperature near the ground, and the rain and melted snow of the 24 hours before (an amount since the run began, less the one a day
       earlier). The GFS on NOAA's half-degree files, every point this map draws (v3.225.0; the 1-degree ones to then), its rain on the quarter-degree ones (1.1 MB a day in all), the ECMWF on its open quarter-degree ones (1.5 MB a day); read again only
       when a newer run is in. */
    var LA = { lon0: -156, lat0: 11, step: 0.5, nx: 229, ny: 105 }, LQ = { lon0: -156, lat0: 11, step: 0.25, nx: 457, ny: 209 };   // the whole of the national map's picture, corners and all; rain on twice the detail
    function fld(src, r, h, want, span, L) { return GRIBF.get(src, r, h, want, { grid: L || LA }, span).then(function (a) { return a.v; }); }
    function acc(h) { return h % 24 ? '0-' + h + ' hour acc fcst' : '0-' + h / 24 + ' day acc fcst'; }
    function smooth(p) { var o = new Float32Array(p.length), n = LA.nx; for (var j = 0; j < LA.ny; j++) for (var i = 0; i < n; i++) { var s = 0, c = 0; for (var b = -1; b <= 1; b++) for (var a = -1; a <= 1; a++) { var x = i + a, y = j + b; if (x < 0 || y < 0 || x >= n || y >= LA.ny) continue; var v = p[y * n + x]; if (v === v) { s += v; c++; } } o[j * n + i] = c ? s / c : NaN; } return o; }
    function vals(v, f) { var o = new Float32Array(v.length); for (var i = 0; i < v.length; i++) o[i] = f(v[i], i); return o; }
    var RD = { gfs: { p: function (r, h) { return fld('gfs5', r, h, 'PRMSL:mean sea level'); }, t: function (r, h) { return fld('gfs5', r, h, 'TMP:2 m above ground'); }, q: function (r, h, L) { return fld('gfs', r, h, 'APCP:surface', acc(h), L); }, k: 1 / 25.4 },
               ec: { p: function (r, h) { return fld('ecmwf', r, h, { param: 'msl' }); }, t: function (r, h) { return fld('ecmwf', r, h, { param: '2t' }); }, q: function (r, h, L) { return fld('ecmwf', r, h, { param: 'tp' }, null, L); }, k: 1000 / 25.4 } };
    function runs() {
      return Promise.all([GRIBF.run('gfs5', 192), GRIBF.run('ecmwf', 192)]).then(function (x) {
        var a = Math.ceil(Math.max(x[0] + DAY, x[1] + DAY, Date.now() + 3 * HR) / DAY) * DAY, T = []; for (var i = 0; i < 7; i++) T.push(a + i * DAY); return { gfs: x[0], ec: x[1], T: T, id: x[0] + '|' + x[1] + '|' + a }; });
    }
    function mapsLoad() {
      return once('us-maps', 20 * MIN, function (old) { return Promise.all([runs(), USNOW.base(), REGMAP.tvReady({ mi: 200, H: 620 })]).then(function (x) {
        var R = x[0]; if (old && old.R.id === R.id) return old;
        return Promise.all(TWO.map(function (m) { var s = RD[m[0]], r = R[m[0]], h = R.T.map(function (t) { return (t - r) / HR; }), h0 = h[0] - 24;
          return Promise.all([Promise.all(h.map(function (n) { return s.p(r, n); })), Promise.all(h.map(function (n) { return s.t(r, n); })), Promise.all([h0 > 0 ? s.q(r, h0, LQ) : null].concat(h.map(function (n) { return s.q(r, n, LQ); })))]).then(function (f) {
            var q = f[2], less = function (a, b) { return vals(a, function (v, i) { return Math.max(0, (v - (b ? b[i] : 0)) * s.k); }); };
            return { run: r, f: R.T.map(function (t, i) { return { t: t, p: smooth(vals(f[0][i], function (v) { return v / 100; })), c: vals(f[1][i], function (v) { return (v - 273.15) * 1.8 + 32; }), q: less(q[i + 1], q[i]) }; }) }; }); })).then(function (m) { return { R: R, B: x[1], gfs: m[0], ec: m[1], like: R.T.map(function (t, i) { return alike(m[0].f[i].p, m[1].f[i].p); }) }; }); }); });
    }
    function alike(a, b) {   // how alike two pressure maps are over the country, 1 the same pattern, 0 nothing in common
      var n = 0, A = 0, B = 0, i, j, k, ab = 0, aa = 0, bb = 0, I = []; for (j = 0; j < LA.ny; j++) { var la = LA.lat0 + (LA.ny - 1 - j) * LA.step; if (la < 25 || la > 50) continue; for (i = 0; i < LA.nx; i++) { var lo = LA.lon0 + i * LA.step; if (lo < -126 || lo > -66) continue; k = j * LA.nx + i; I.push(k); A += a[k]; B += b[k]; n++; } }
      A /= n; B /= n; I.forEach(function (x) { ab += (a[x] - A) * (b[x] - B); aa += (a[x] - A) * (a[x] - A); bb += (b[x] - B) * (b[x] - B); }); return ab / Math.sqrt(aa * bb || 1);
    }
    function val(v, la, lo) { return REGMAP.tvVal(v.length === LQ.nx * LQ.ny ? LQ : LA, v, la, lo); }
    function onMap() { return lower48(+currentLat, +currentLon); }
    function centres(p) {   // the highs and lows: the highest or lowest point within 5 degrees, standing clear of its surroundings; the clearest first
      var R = 10, n = LA.nx, out = [];
      for (var j = R; j < LA.ny - R; j++) for (var i = R; i < n - R; i++) { var v = p[j * n + i], hi = true, lo = true, ring = 0, c = 0;
        for (var b = -R; b <= R && (hi || lo); b++) for (var a = -R; a <= R; a++) { if (!a && !b) continue; var w = p[(j + b) * n + i + a]; if (w >= v) hi = false; if (w <= v) lo = false; if (Math.abs(a) === R || Math.abs(b) === R) { ring += w; c++; } }
        if (!hi && !lo) continue; var d = Math.abs(ring / c - v); if (d >= 3) out.push({ k: hi ? 'H' : 'L', p: Math.round(v), la: LA.lat0 + (LA.ny - 1 - j) * LA.step, lo: LA.lon0 + i * LA.step, d: d }); }
      return out.sort(function (a, b) { return b.d - a.d; }).slice(0, 7);
    }
    /* ---- a map: the ground in one drawing, the shading in a canvas over it, the lines and names in a second drawing on top ---- */
    var RAIN = [[0.02, 26, 92, 60], [0.1, 38, 140, 78], [0.25, 88, 191, 91], [0.5, 210, 216, 78], [1, 240, 166, 58], [2, 224, 86, 58], [4, 192, 75, 208]], COLD = [[0.02, 49, 81, 127], [0.1, 74, 122, 184], [0.25, 116, 169, 224], [0.5, 169, 208, 245], [1, 220, 236, 251], [2, 255, 255, 255]];
    function twice2(v, g, signed) {   // a field on twice the detail, along a smooth curve through its points: its steps then have no corners
      var n = g.nx, m = g.ny, N = 2 * n - 1, M = 2 * m - 1, o = new Float32Array(N * M), cl = function (a, z) { return a < 0 ? 0 : a > z ? z : a; }, i, j, x; for (j = 0; j < m; j++) for (i = 0; i < N; i++) { x = i >> 1; o[2 * j * N + i] = i & 1 ? (9 * (v[j * n + x] + v[j * n + x + 1]) - v[j * n + cl(x - 1, n - 1)] - v[j * n + cl(x + 2, n - 1)]) / 16 : v[j * n + x]; }
      for (j = 1; j < M; j += 2) for (i = 0; i < N; i++) o[j * N + i] = (9 * (o[(j - 1) * N + i] + o[(j + 1) * N + i]) - o[cl(j - 3, M - 1) * N + i] - o[cl(j + 3, M - 1) * N + i]) / 16; if (!signed) for (i = 0; i < o.length; i++) if (o[i] < 0) o[i] = 0; return { v: o, nx: N, ny: M, step: g.step / 2 }; }
    function grid(B, w, vb) {   // where each point of a canvas w wide falls, in degrees: worked out every eighth point and filled in between
      var id = w + '|' + vb.join(); if (B.md && B.md.id === id) return B.md; var h = Math.round(w * vb[3] / vb[2]), S0 = 8, nx = Math.ceil(w / S0) + 1, ny = Math.ceil(h / S0) + 1, U = new Float32Array(nx * ny), V = new Float32Array(nx * ny), X = new Float32Array(w * h), Y = new Float32Array(w * h), k = vb[2] / w;
      for (var j = 0; j < ny; j++) for (var i = 0; i < nx; i++) { var g = B.inv(vb[0] + i * S0 * k, vb[1] + j * S0 * k); U[j * nx + i] = g[0]; V[j * nx + i] = g[1]; }
      for (var y = 0; y < h; y++) { var b = y / S0, jj = b | 0; b -= jj; for (var x = 0; x < w; x++) { var a = x / S0, ii = a | 0; a -= ii; var p = jj * nx + ii, q0 = (1 - a) * (1 - b), q1 = a * (1 - b), q2 = (1 - a) * b, q3 = a * b, o = y * w + x; X[o] = U[p] * q0 + U[p + 1] * q1 + U[p + nx] * q2 + U[p + nx + 1] * q3; Y[o] = V[p] * q0 + V[p + 1] * q1 + V[p + nx] * q2 + V[p + nx + 1] * q3; } }
      return (B.md = { id: id, w: w, h: h, X: X, Y: Y });
    }
    function shade(B, v, lv, cold, tc, el, vb) {   // -> a canvas as fine as the glass; the amounts in steps, the cold ones in blue
      var W1 = Math.max(1000, Math.min(2000, Math.round(el.getBoundingClientRect().width * (window.devicePixelRatio || 1) / 8) * 8)), G = grid(B, W1, vb || VB0), c = document.createElement('canvas'), Q = twice2(v, v.length === LQ.nx * LQ.ny ? LQ : LA), t2 = tc ? twice2(twice2(tc, LA, true).v, { nx: 2 * LA.nx - 1, ny: 2 * LA.ny - 1, step: LA.step / 2 }, true) : null, n = Q.nx, m = Q.ny; c.width = G.w; c.height = G.h; var x = c.getContext('2d'), im = x.createImageData(G.w, G.h), d = im.data, top = LA.lat0 + (LA.ny - 1) * LA.step, is = 1 / Q.step, least = lv[0][0];
      for (var k = 0, z = G.X.length; k < z; k++) { var gx = (G.X[k] - LA.lon0) * is, gy = (top - G.Y[k]) * is, i = gx | 0, j = gy | 0; if (gx < 0 || gy < 0 || i >= n - 1 || j >= m - 1) continue; var a = gx - i, b = gy - j, o = j * n + i, V = Q.v, w = (V[o] * (1 - a) + V[o + 1] * a) * (1 - b) + (V[o + n] * (1 - a) + V[o + n + 1] * a) * b;
        if (!(w >= least)) continue; var L = lv; if (t2) { var tv = t2.v, t = (tv[o] * (1 - a) + tv[o + 1] * a) * (1 - b) + (tv[o + n] * (1 - a) + tv[o + n + 1] * a) * b; if (t <= 33) L = cold; }
        var s = L.length - 1; while (s && w < L[s][0]) s--; var p = k * 4; d[p] = L[s][1]; d[p + 1] = L[s][2]; d[p + 2] = L[s][3]; d[p + 3] = 212; }
      x.putImageData(im, 0, 0); return c;
    }
    function lines(B, v, step, css, least) { var U = USNOW._t, lo = 1e9, hi = -1e9, o = '', i; for (i = 0; i < v.length; i++) { if (v[i] < lo) lo = v[i]; if (v[i] > hi) hi = v[i]; } var L = Array.isArray(step) ? step : []; if (!L.length) for (var l = Math.ceil(lo / step) * step; l <= hi; l += step) L.push(l);
      L.forEach(function (lev) { U.contour(v, LA.nx, LA.ny, lev).forEach(function (ln) { if (ln.length < (least || 6)) return; o += U.pathOf(U.chaikin(ln.map(function (g) { return B.V.proj(LA.lon0 + g[0] * LA.step, LA.lat0 + (LA.ny - 1 - g[1]) * LA.step); }))); }); }); return o ? '<path d="' + o + '" class="' + css + '"/>' : ''; }
    function inside(q, m) { return q[0] > m && q[0] < 1000 - m && q[1] > m && q[1] < 640 - m; }
    function marks(B, p) { var used = []; return centres(p).map(function (c) { var q = B.V.proj(c.lo, c.la); if (!inside(q, 26) || used.some(function (u) { return Math.hypot(u[0] - q[0], u[1] - q[1]) < 62; })) return ''; used.push(q);
      return '<text x="' + q[0].toFixed(1) + '" y="' + (q[1] + 8).toFixed(1) + '" class="mdp-' + c.k + '">' + c.k + '</text><text x="' + q[0].toFixed(1) + '" y="' + (q[1] + 31).toFixed(1) + '" class="mdp-mb">' + c.p + '</text>'; }).join(''); }
    function me(B, tx) { if (!onMap()) return ''; var q = B.V.proj(+currentLon, +currentLat), end = q[0] > 760; return '<circle cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="9" class="mdp-ring"/><circle cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="3.6" fill="#fff"/><text x="' + (q[0] + (end ? -15 : 15)).toFixed(1) + '" y="' + (q[1] + 8).toFixed(1) + '" text-anchor="' + (end ? 'end' : 'start') + '" class="mdp-me">' + esc(tx || city()) + '</text>'; }
    var VB0 = [0, 0, 1000, 640];   // v3.212.0: the part of the national frame a map shows; one that has the screen to itself takes the screen's shape
    function SVG(vb) { return '<svg viewBox="' + (vb || VB0).map(function (n) { return Math.round(n * 10) / 10; }).join(' ') + '" preserveAspectRatio="none" aria-hidden="true">'; }
    function shapeOf(st) { var a = (st.clientWidth || 1430) / (st.clientHeight || 780), w = Math.min(1500, Math.max(1000, 640 * a)), h = Math.min(860, w / a); return [500 - w / 2, 320 - h / 2, w, h]; }
    function ground(B, vb) { vb = vb || VB0; var bm = typeof BASEMAP !== 'undefined' && B.bm ? BASEMAP : null; return SVG(vb) + '<rect x="-300" y="-310" width="1600" height="1270" fill="' + (B.bm ? B.bm.water : '#0B2239') + '"/>' + (bm ? bm.under(B.bm) : '') + '<path d="' + B.landD + '" fill="#172231"/></svg><img class="mdp-base" alt="" src="/geo/us-base.webp" style="left:' + ((-300 - vb[0]) / vb[2] * 100).toFixed(3) + '%;top:' + ((-310 - vb[1]) / vb[3] * 100).toFixed(3) + '%;width:' + (160000 / vb[2]).toFixed(3) + '%;height:' + (127000 / vb[3]).toFixed(3) + '%">'; }
    function box(B, vb) { return '<div class="mdp-map"' + (vb ? ' style="aspect-ratio:' + vb[2].toFixed(1) + ' / ' + vb[3].toFixed(1) + '"' : '') + '>' + ground(B, vb) + '<canvas width="1000" height="640"></canvas><div class="mdp-top"></div></div>'; }
    function put(el, c, top, B, vb) { var cv = q('canvas', el), x; if (c) { cv.width = c.width; cv.height = c.height; } x = cv.getContext('2d'); x.clearRect(0, 0, cv.width, cv.height); if (c) x.drawImage(c, 0, 0); q('.mdp-top', el).innerHTML = SVG(vb) + '<path d="' + B.landD + '" class="mdp-land"/>' + top + '</svg>'; }
    function pair(B, foot) { return '<div class="mdp-two">' + TWO.map(function (m) { return '<section data-m="' + m[0] + '"><header><b>' + m[1] + '</b><small>' + m[2] + '</small><em></em></header>' + (B ? box(B) : '<div class="mdp-map reg"></div>') + '</section>'; }).join('') + '</div>' + foot; }
    function tabs(T, under) { return '<div class="mdp-days' + (under ? ' two' : '') + '">' + T.map(function (t, i) { return '<span><b>' + esc(wd(t - HR, 'short')) + '</b>' + (under ? '<small>' + esc(under(i)) + '</small>' : '') + '</span>'; }).join('') + '</div>'; }
    function play(st, n, each, f) { var my = S.seq, k = 0, iv; f(0); iv = setInterval(function () { if (my !== S.seq || !st.firstChild) { clearInterval(iv); return; } k = (k + 1) % n; f(k); }, CFG.fast ? 700 : each); }
    function mark(st, k) { Array.prototype.forEach.call(st.querySelectorAll('.mdp-days span'), function (e, i) { e.classList.toggle('on', i === k); }); }
    function key2(lv, tail) { return '<span class="mdp-key">' + lv.map(function (l) { return '<i style="background:rgb(' + l.slice(1, 4).join(',') + ')">' + String(l[0]).replace(/^0\./, '.') + '</i>'; }).join('') + (tail || '') + '</span>'; }

    /* ════ the two side by side ════ */
    function parts(d) { for (var i = 0; i < d.like.length; i++) if (d.like[i] < 0.75) return i; return -1; }   // the first day their maps no longer look alike
    function sayDuel(d) { var i = parts(d), T = d.R.T, day = function (k) { return dayName(T[k] - HR); }; return i < 0 ? 'The two tell much the same story through ' + wd(T[6] - HR) : i === 0 ? 'The two do not agree even on ' + day(0) + '\u2019s weather map' : 'Much the same map through ' + day(i - 1) + '. From ' + wd(T[i] - HR) + ' their highs and lows are in different places'; }
    function deepest(m) {   // the week's lowest pressure on or near the country, and where
      var b = null; m.f.forEach(function (f) { centres(f.p).forEach(function (c) { if (c.k !== 'L' || c.la < 25 || c.la > 50 || c.lo < -128 || c.lo > -65) return; if (!b || c.p < b.p) b = { p: c.p, la: c.la, lo: c.lo, t: f.t }; }); }); if (!b) return null;
      var c = null, x = 1e9; REGMAP.tvTowns().forEach(function (t) { if (t[3] < 100) return; var d = miles(t[1], t[2], b.la, b.lo); if (d < x) { x = d; c = t; } }); return [b.p + ' mb', cap(wd(b.t - HR)) + ' evening' + (c ? ', ' + (x < 60 ? 'near ' + c[0] + (c[4] ? ', ' + c[4] : '') : Math.round(x / 10) * 10 + ' miles ' + compass(c[1], c[2], b.la, b.lo) + ' of ' + c[0] + (c[4] ? ', ' + c[4] : '')) : '')];
    }
    function segDuel(st) {
      var d = got('us-maps'); if (!d) return false; var B = d.B, i0 = parts(d), art = {};
      layout('full'); head('The big picture, by two models', 'The whole country: pressure, rain and snow, evening by evening' + (!DEEP ? '' : onMap() ? '  \u00B7  Under each day, what falls in ' + city() + ': GFS / Euro' : '  \u00B7  The lower 48 states')); lead(sayDuel(d));
      st.innerHTML = '<div class="mdp' + (DEEP ? '' : ' big') + '">' + tabs(d.R.T, !DEEP ? function (i) { return d.like[i] >= 0.75 ? 'alike' : 'different'; } : onMap() ? function (i) { var a = val(d.gfs.f[i].q, +currentLat, +currentLon), b = val(d.ec.f[i].q, +currentLat, +currentLon), w = function (v) { return v < 0.01 ? 'dry' : inches(v) + ' in'; }; return a < 0.01 && b < 0.01 ? 'dry in both' : w(a) + ' / ' + w(b); } : null) + pair(B, '<div class="mdp-foot">' + key2(RAIN, ' in, rain') + key2(COLD, ' cold enough for snow') + '<span class="mdp-dash">32\u00B0 at the ground</span></div>' + (!DEEP ? '' : cards([['gfs', 'GFS'], ['ec', 'Euro']].map(function (m) { var x = deepest(d[m[0]]); return x && ['Deepest low, ' + m[1], x[0], x[1]]; })).replace('mdp-cards', 'mdp-cards tall'))) + '</div>';
      if (i0 >= 0) st.querySelectorAll('.mdp-days span')[i0].classList.add('split');
      play(st, 7, 3200, function (k) { mark(st, k); TWO.forEach(function (m) { var f = d[m[0]].f[k], el = q('section[data-m="' + m[0] + '"]', st), a = art[m[0] + k] || (art[m[0] + k] = lines(B, smooth(f.c), [32], 'mdp-32', 26) + lines(B, f.p, 4, 'mdp-iso') + marks(B, f.p) + me(B));   // v3.212.0: the lines are kept, the shading drawn each time (as fine as the glass, fourteen of them would fill a tablet's memory)
        put(el, shade(B, f.q, RAIN, COLD, f.c, q('.mdp-map', el)), a, B); q('header em', el).textContent = cap(wd(f.t - HR)) + ' evening'; }); });
    }

    /* ════ around the place ════
       The regional map's own drawing (REGMAP.tvStill: terrain, roads, towns with their values) with a model's field on it. The two world models on a frame
       400 miles across; the HRRR on one of 240, a point every 2 miles. v3.225.0: the ECMWF at a tenth of a degree, a point every 7 miles (EC01, about 6 GribStream
       credits a field, or its own open files), and the GFS's temperature on its own 13 km grid, a point every 8. The GFS's rain is published every 15 miles and no finer. While
       the finer ECMWF is not in for the run on show (it is two hours behind) its quarter-degree file stands in, and it is looked for again. */
    var MI = { far: 200, near: 120 };
    function shape(two) {   // the frame's height for its width of 1,000: the room this screen has, side by side or alone beside the notes
      var m = q('#tvEl .tv-main'), up = $('tvEl').classList.contains('upright'), w = m ? m.offsetWidth : 1920, h = m ? m.offsetHeight : 780, k = up ? (two ? (h - 500) / 2 / (w - 72) : (h - 330) / w) : two ? (h - 262) / ((w - 104) / 2) : h / (w - 490); return Math.round(Math.max(two ? 520 : 480, Math.min(940, 1000 * k)) / 20) * 20;
    }
    function region(two, n, far) { var F = { mi: two || far ? MI.far : MI.near, H: shape(two) }; return REGMAP.tvReady(F).then(function () { var L = REGMAP.tvLattice(F, n); L.F = F; return L; }); }
    function gridOf(L) { return { lon0: L.lon0, lat0: L.lat0, step: L.step, nx: L.nx, ny: L.ny }; }
    function rd(src, r, h, want, span, L, near) { return GRIBF.get(src, r, h, want, { grid: gridOf(L), near: !!near }, span).then(function (a) { return a.v; }); }
    function ecAt(r, hs, name, L, k) {   // a field of the ECMWF at each hour of a run at a tenth of a degree: from GribStream (Mike, 28 December 2026: "We can use Grib"; about 6 credits a field), then its own open files; while neither has the run, all of it from the quarter-degree files. k.fine says which
      var of = function (src) { return Promise.all(hs.map(function (h) { return h > 0 ? rd(src, r, h, { param: name }, null, L) : null; })); }, on = hs.filter(function (h) { return h > 0; });
      return EC01.get(on.map(function (h) { return r + h * HR; }), [{ name: name, level: 'sfc' }], L, r).then(function (a) { var i = 0; return hs.map(function (h) { return h > 0 ? a.v[i++][0] : null; }); })
        .catch(function (e) { console.warn('[TV] models: the finer ECMWF from GribStream: ' + (e && e.message || e) + '; its own files stand in'); return of('ecmwf1'); }).then(function (v) { k.fine = k.fine !== false; return v; }, function () { k.fine = false; return of('ecmwf'); });
    }
    function settled(old) { return old.fine !== false || Date.now() - old.at < 40 * MIN; }   // drawn from the coarser files: worth another look after 40 minutes
    function hereOf(L, v) { return REGMAP.tvVal(L, v, +currentLat, +currentLon); }
    function topOf(v) { var m = -1e9; for (var i = 0; i < v.length; i++) if (v[i] > m) m = v[i]; return m; }
    function still(el, o) { o.px = el.getBoundingClientRect().width * (window.devicePixelRatio || 1); var b = REGMAP.tvStill(o.L.F, o); el.style.aspectRatio = '1000 / ' + o.L.F.H; el.innerHTML = ''; while (b.firstChild) el.appendChild(b.firstChild); }
    function towns() { return REGMAP.tvTowns(); }
    function townMost(L, v) {   // the town of the frame with the most, of those the map would name
      return townOver(L, v, 15) || townOver(L, v, 1);   // v3.212.0: where there is no town of 15,000 in the frame (Montana), any town
    }
    function townOver(L, v, least) {
      var best = null, b = L.b; towns().forEach(function (c) { if (c[3] < least || c[1] < b[1] || c[1] > b[3] || c[2] < b[0] || c[2] > b[2]) return; var x = REGMAP.tvVal(L, v, c[1], c[2]); if (x != null && (!best || x > best.v)) best = { v: x, at: c[0] }; }); return best;
    }

    /* ---- the week's rain and melted snow, GFS beside Euro ---- */
    function rainLoad() {
      return once(kind1('rain'), 20 * MIN, function (old) { return Promise.all([runs(), region(DEEP, DEEP ? 9000 : 16000, true), USNOW.base()]).then(function (x) {
        var R = x[0], L = x[1], a = R.T[0] - DAY, z = R.T[6]; if (old && old.id === R.id && old.L.F.H === L.F.H && settled(old)) return old; var K = {};
        return Promise.all(TWO.map(function (m) { var S = RD[m[0]], r = R[m[0]], h0 = (a - r) / HR, G = gridOf(L); return (m[0] === 'ec' ? ecAt(r, [(z - r) / HR, h0], 'tp', L, K) : Promise.all([S.q(r, (z - r) / HR, G), h0 > 0 ? S.q(r, h0, G) : null])).then(function (q) { return vals(q[0], function (v, i) { return Math.max(0, (v - (q[1] ? q[1][i] : 0)) * S.k); }); }); })).then(function (q) { return reel({ id: R.id, a: Math.max(a, R.gfs, R.ec), z: z, L: L, gfs: q[0], ec: q[1], fine: K.fine, at: Date.now() }, 'rain', old); }); }); });
    }
    function rainWorth() {   // a map of hundredths says nothing: a twentieth of an inch at the place, or a quarter at one of the towns
      var d = got(kind1('rain')); if (!d) return false; if (Math.max(hereOf(d.L, d.gfs), hereOf(d.L, d.ec)) >= 0.05) return true; return [d.gfs, d.ec].some(function (v) { var m = townMost(d.L, v); return !!m && m.v >= 0.25; }); }
    function amtOf(v) { return v == null ? '\u2013' : v < 0.01 ? 'none' : inches(v) + ' in'; }
    function sayRain(d) {
      var a = hereOf(d.L, d.gfs), b = hereOf(d.L, d.ec), thru = wd(d.z - HR); if (a == null || b == null) return ''; if (a < 0.02 && b < 0.02) { var A = townMost(d.L, d.gfs), E = townMost(d.L, d.ec); return 'Both keep ' + city() + ' dry through ' + thru + (A && E && Math.max(A.v, E.v) >= 0.1 ? '. The most nearby is around ' + (A.v > E.v ? A : E).at + ', ' + from(Math.min(A.v, E.v), Math.max(A.v, E.v), inches) + ' in' : ''); }
      if (Math.abs(a - b) <= Math.max(0.05, 0.15 * Math.max(a, b))) return 'The two agree on ' + city() + ': about ' + inches((a + b) / 2) + ' in through ' + thru; return (a > b ? 'The GFS is the wetter for ' : 'The Euro is the wetter for ') + city() + ' through ' + thru + ': ' + inches(Math.max(a, b)) + ' in, against ' + (Math.min(a, b) < 0.01 ? 'none' : inches(Math.min(a, b))) + ' from the ' + (a > b ? 'Euro' : 'GFS');
    }
    function cards(L) { return '<div class="mdp-cards">' + L.filter(Boolean).map(function (c) { return '<div><span>' + esc(c[0]) + '</span><b>' + c[1] + '</b><small>' + esc(c[2] || '') + '</small></div>'; }).join('') + '</div>'; }
    function segRain(st) {
      var d = got(kind1('rain')); if (!d) return false; if (!DEEP) return rainPlain(st, rail(), d); layout('full'); head('The week\u2019s rain and snow', city() + ' and 200 miles around  \u00B7  ' + cap(evWhen(d.a)) + ' to ' + wd(d.z - HR) + ' evening  \u00B7  Rain and melted snow, inches'); lead(sayRain(d));
      var A = townMost(d.L, d.gfs), E = townMost(d.L, d.ec); st.innerHTML = '<div class="mdp has-cards" style="--ar:' + d.L.F.H / 1000 + '">' + pair(null, cards([['At ' + city(), amtOf(hereOf(d.L, d.gfs)) + ' <i>/</i> ' + amtOf(hereOf(d.L, d.ec)), 'GFS / Euro'], A && ['Most in the GFS', inches(A.v) + ' in', 'Near ' + A.at], E && ['Most in the Euro', inches(E.v) + ' in', 'Near ' + E.at]]) + stamp(NOTE)) + '</div>';
      TWO.forEach(function (m) { still(q('section[data-m="' + m[0] + '"] .mdp-map', st), { kind: 'rain', L: d.L, v: d[m[0]] }); });
    }

    /* ---- the afternoon on which the two differ most around the place ----
       The evenings of the national map say which day; that day's mid-afternoon (21 UTC: 3 PM in the middle of the country) is then read at full detail. */
    function tempsLoad() {
      return once(kind1('temps'), 20 * MIN, function (old) { return Promise.all([mapsLoad(), region(DEEP, DEEP ? 9000 : 16000, true)]).then(function (x) {
        var M = x[0], R = M.R, L = x[1], b = L.b, best = null, K = {}; if (old && old.id === R.id && old.L.F.H === L.F.H && settled(old)) return old;
        for (var k = 0; k < 6; k++) { var t = R.T[k] - 3 * HR; if ((t - R.ec) / HR > 144 || (t - R.gfs) / HR > 144) break; var s = 0, n = 0; for (var i = 0; i <= 8; i++) for (var j = 0; j <= 6; j++) { var la = b[1] + (b[3] - b[1]) * j / 6, lo = b[0] + (b[2] - b[0]) * i / 8, g = val(M.gfs.f[k].c, la, lo), e = val(M.ec.f[k].c, la, lo); if (g != null && e != null) { s += Math.abs(g - e); n++; } } if (n && (!best || s / n > best.d + 0.3)) best = { k: k, t: t, d: s / n }; }
        if (!best) throw new Error('outside the maps'); var F = function (v) { return vals(v, function (c) { return (c - 273.15) * 1.8 + 32; }); };
        var hg = (best.t - R.gfs) / HR; return Promise.all([rd('gfs13', R.gfs, hg, 'TMP:2 m above ground', null, L).catch(function () { return rd('gfs', R.gfs, hg, 'TMP:2 m above ground', null, L); }), ecAt(R.ec, [(best.t - R.ec) / HR], '2t', L, K)]).then(function (v) { return reel({ id: R.id, t: best.t, L: L, gfs: F(v[0]), ec: F(v[1][0]), fine: K.fine, at: Date.now() }, 'temp', old); }); }); });
    }
    function sayTemps(d) {
      var a = Math.round(hereOf(d.L, d.gfs)), b = Math.round(hereOf(d.L, d.ec)), when = dayName(d.t), n = 0, w = 0, i; for (i = 0; i < d.gfs.length; i++) { w += d.gfs[i] - d.ec[i]; n++; } w /= n; var most = 0; for (i = 0; i < d.gfs.length; i++) most = Math.max(most, Math.abs(d.gfs[i] - d.ec[i]));
      if (most < 5) return 'Little to choose between them this week: even ' + when + ' they are within ' + deg(Math.max(2, most)) + ' everywhere here'; return cap(when) + ' afternoon in ' + city() + ': ' + (a === b ? deg(a) + ' in both' : deg(a) + ' in the GFS, ' + deg(b) + ' in the Euro') + (Math.abs(w) >= 2 ? '. The ' + (w > 0 ? 'GFS' : 'Euro') + ' is the warmer across the region, by ' + deg(Math.abs(w)) + ' on average' : '');
    }
    function apart(d) {   // the named town where they are furthest apart
      var best = null, b = d.L.b; towns().forEach(function (c) { if (c[3] < 40 || c[1] < b[1] || c[1] > b[3] || c[2] < b[0] || c[2] > b[2]) return; var g = REGMAP.tvVal(d.L, d.gfs, c[1], c[2]), e = REGMAP.tvVal(d.L, d.ec, c[1], c[2]); if (g == null || e == null) return; var x = Math.abs(g - e); if (!best || x > best.x) best = { x: x, g: g, e: e, at: c[0] }; }); return best;
    }
    function segTemps(st) {
      var d = got(kind1('temps')); if (!d) return false; if (!DEEP) return tempsPlain(st, rail(), d); layout('full'); head('Where the two differ most', city() + ' and 200 miles around  \u00B7  Temperature, ' + wd(d.t) + ' at ' + clock(d.t)); lead(sayTemps(d)); var X = apart(d), N = nwsDays([d.t])[0];
      st.innerHTML = '<div class="mdp has-cards" style="--ar:' + d.L.F.H / 1000 + '">' + pair(null, cards([['At ' + city(), deg(hereOf(d.L, d.gfs)) + ' <i>/</i> ' + deg(hereOf(d.L, d.ec)), 'GFS / Euro'], N.hi != null && ['NWS forecast high', deg(N.hi), city() + ', ' + wd(d.t)], X && ['Furthest apart', deg(X.g) + ' <i>/</i> ' + deg(X.e), X.at]]) + stamp(NOTE)) + '</div>';
      TWO.forEach(function (m) { still(q('section[data-m="' + m[0] + '"] .mdp-map', st), { kind: 'temp', L: d.L, v: d[m[0]] }); });
    }

    /* ---- snowfall of the next two days by the HRRR ---- */
    function snowLoad() {
      if (!onMap()) return Promise.reject(new Error('outside the HRRR\u2019s area'));
      return once('snow', 60 * MIN, function (old) { return Promise.all([GRIBF.run('hrrr', 48), region(false, 24000)]).then(function (x) { var r = x[0], L = x[1]; if (old && old.r === r && old.L.F.H === L.F.H) return old; var h0 = Math.max(0, Math.floor((Date.now() - r) / HR)), W = 'ASNOW:surface';
        return Promise.all([rd('hrrr', r, 48, W, acc(48), L), h0 ? rd('hrrr', r, h0, W, acc(h0), L) : null]).then(function (v) { return { r: r, L: L, a: r + h0 * HR, z: r + 48 * HR, v: vals(v[0], function (s, i) { return Math.max(0, s - (v[1] ? v[1][i] : 0)) * 39.37; }) }; }); }); });
    }
    function snowWorthIt() { if (scene().els.some(function (x) { return x.el === 'snow'; })) return false; var d = got('snow'), m = d && townMost(d.L, d.v); return !!d && (hereOf(d.L, d.v) >= 0.1 || (!!m && m.v >= 1)); }
    function segSnow(st, r) {
      var d = got('snow'); if (!d) return false; var h = hereOf(d.L, d.v), M = townMost(d.L, d.v); layout('map'); head('Snow around here in two days', 'New snow by NOAA\u2019s HRRR model, a point every 2 miles  \u00B7  Its run of ' + runOf(d.r)); lead((h < 0.05 ? 'No new snow at ' + city() : 'About ' + inches(h) + ' in at ' + city()) + ' by ' + evWhen(d.z) + (M && M.v >= Math.max(0.5, h * 1.5) ? '. The most is around ' + M.at + ', ' + inches(M.v) + ' in' : ''));
      st.innerHTML = '<div class="mdp-one" style="--ar:' + d.L.F.H / 1000 + '"><div class="mdp-map reg"></div></div>'; still(q('.mdp-map', st), { kind: 'snow', L: d.L, v: d.v }); railNotes(r, [['At ' + city(), h < 0.05 ? 'None' : inches(h) + ' in'], M && M.at !== city() && ['Most in a town here', inches(M.v) + ' in, ' + M.at], ['Through', evWhen(d.z)]].filter(Boolean)); r.insertAdjacentHTML('beforeend', stamp(NOTE));
    }

    /* ════ v3.212.0: the channel turns to the weather ════
       What the forecast holds for the place decides what leads, which of the detailed model's fields are drawn, for which hours, and what the lines
       chart. The reading is the National Weather Service's (its alerts, hourly forecast and grid, the Storm Prediction Center's outlook), never a
       model's: the models are then asked about that. Each thing that is on has a weight, the most dangerous first; the first leads and gives the
       channel its opening act, the next gives the second close-up. &topic=snow (or severe, ice, rain, wind, cold, heat, swing, fog, smoke, ahead,
       quiet) in the address shows the channel as it would be for that, on whatever the models have. */
    var TOPICS = { severe: 'The storms', snow: 'The snow', ice: 'The ice', mix: 'The wintry mix', rain: 'The rain', wind: 'The wind', cold: 'The cold', heat: 'The heat', swing: 'The temperature swing', fog: 'The fog', smoke: 'The smoke', ahead: 'The next storm', quiet: '' };
    var FORCED = TOPICS[P.get('topic')] != null ? P.get('topic') : '', SC = null;
    function inForce(re, h) { var now = Date.now(); return S.alerts.some(function (a) { return a.status !== 'Test' && re.test(a.event || '') && !(a.ends <= now) && !(a.onset > now + (h || 48) * HR); }); }
    function gridGust(t) { var g = EX.grid && EX.grid.gust, v = g ? gridAt(g, t) : null, u = (g && g.uom) || ''; return v == null ? null : /km_h/.test(u) ? v * 0.621371 : /m_s/.test(u) ? v * 2.23694 : v; }
    function outside() {   // the next 48 hours as the official forecast has them
      return hours(48).map(function (p) { var t = Date.parse(p.startTime), f = tF(p), w = mphOf(p), rh = p.relativeHumidity && p.relativeHumidity.value; return { t: t, f: f, wc: windChillF(f, w), hi: rh == null ? null : heatIndexF(f, rh), gust: gridGust(t + 1), sf: String(p.shortForecast || '') }; }).filter(function (h) { return isFinite(h.t) && isFinite(h.f); });
    }
    function most(L, k, least) { return L.reduce(function (a, b) { return b[k] == null || (a && (least ? b[k] >= a[k] : b[k] <= a[k])) ? a : b; }, null); }
    function scene() {
      var now = Date.now(), k = [placeKey(), EX.at, S.alertsAt, S.alerts.length, S.loadedAt, Math.floor(now / (2 * MIN)), CFG.evt ? CFG.evt.kind + CFG.evt.a : '', FORCED].join('|'); if (SC && SC.k === k) return SC.v;
      var A = [], H = outside(), e = event(), near = e && e.phase !== 'after' && e.a < now + 48 * HR, day = [now, Math.ceil(now / HR) * HR + 24 * HR], add = function (id, n, els, a, b) { A.push({ id: id, n: n, els: els, a: a, b: b }); }, F = function (id) { return FORCED === id; };
      var th = H.filter(function (h) { return /thunder|t-storm/i.test(h.sf); }), d1 = EX.spc && EX.spc[0], d2 = EX.spc && EX.spc[1], pk, cold = most(H.slice(0, 36), 'wc', true), hot = most(H.slice(0, 36), 'hi'), gu = most(H, 'gust');
      var risk = Math.max(d1 ? d1.n : -1, d2 ? d2.n : -1), hasTo = /^(Tornado|Severe Thunderstorm) (Watch|Warning)/;
      if (F('severe') || inForce(hasTo) || risk >= 1) { var sa = Math.max(now, inForce(hasTo, 1) || !th.length ? now : th[0].t - HR), sb = th.length ? Math.max(sa + 6 * HR, Math.min(th[th.length - 1].t + 2 * HR, sa + 18 * HR)) : sa + 18 * HR; add('severe', 90 + risk, ['cape', 'rot'], sa, sb); }
      if (near) {
        var kd = e.kind === 'thunder' ? 'rain' : e.kind, al = !!e.al, breezy = gu && gu.gust >= 30, el = kd === 'snow' ? ['snow', breezy ? 'gust' : cold && cold.wc <= 5 ? 'chill' : 'temp'] : kd === 'ice' ? ['ice', 'temp'] : kd === 'mix' ? [(e.sn || 0) >= 0.5 ? 'snow' : (e.ic || 0) >= 0.01 ? 'ice' : 'rain', 'temp'] : ['rain', gu && gu.gust >= 35 ? 'gust' : 'temp'];
        add(kd, (kd === 'ice' ? 80 : kd === 'snow' || kd === 'mix' ? 70 : 55) + (al ? 14 : 0), el, e.a, Math.max(e.b, now + 12 * HR));   // a storm nearly over still gets half a day of maps: what follows it is the question then
      }
      if (!near) ['snow', 'ice', 'mix', 'rain'].forEach(function (id) { if (F(id)) add(id, 70, [id === 'mix' ? 'snow' : id, 'temp'], day[0], day[1]); });
      var blow = inForce(/^(High Wind|Extreme Wind|Hurricane|Tropical Storm|Red Flag|Blizzard|Dust Storm|Gale|Storm) (Warning|Watch)|Extremely Critical/), adv = inForce(/^(Wind|Lake Wind|Blowing Dust) Advisory|^Fire Weather Watch/);
      if (F('wind') || blow || adv || (gu && gu.gust >= 40)) { pk = gu ? gu.t : now + 9 * HR; add('wind', blow ? 78 : adv ? 60 : 50, ['gust', 'temp'], Math.max(now, pk - 9 * HR), Math.max(now, pk - 9 * HR) + 18 * HR); }
      if (F('cold') || inForce(/Wind Chill|Extreme Cold|Cold Weather/) || (cold && cold.wc <= 0)) add('cold', inForce(/(Wind Chill|Extreme Cold) Warning/) ? 76 : inForce(/Wind Chill|Extreme Cold|Cold Weather/) ? 62 : 45, ['chill', 'temp'], day[0], Math.max(day[1], cold ? Math.min(cold.t + 3 * HR, now + 36 * HR) : 0));
      if (F('heat') || inForce(/^(Extreme|Excessive) Heat|^Heat Advisory/) || (hot && hot.hi >= 95)) add('heat', inForce(/(Extreme|Excessive) Heat Warning/) ? 76 : inForce(/Heat/) ? 62 : 45, ['heat', 'temp'], day[0], day[1]);
      var sw = null; H.slice(0, 24).forEach(function (h, i) { var z = H[i + 24]; if (z && Math.abs(z.f - h.f) >= 20 && (!sw || Math.abs(z.f - h.f) > Math.abs(sw.d))) sw = { d: z.f - h.f, a: h.t, b: z.t }; });
      if (F('swing') || sw || crash()) add('swing', 48, ['temp', 'gust'], sw && !crash() ? Math.max(now, sw.a) : now, sw && !crash() ? Math.min(sw.b, Math.max(now, sw.a) + 24 * HR) : day[1]);
      var fog = H.slice(0, 18).filter(function (h) { return /fog/i.test(h.sf); });
      if (F('fog') || inForce(/Fog/) || fog.length >= 3) add('fog', inForce(/Fog/) ? 58 : 46, ['vis', 'temp'], now, Math.max(now + 12 * HR, fog.length ? Math.min(fog[fog.length - 1].t + 3 * HR, now + 18 * HR) : 0));
      if (F('smoke') || inForce(/Smoke|Air Quality/) || H.slice(0, 24).filter(function (h) { return /smoke/i.test(h.sf); }).length >= 3) add('smoke', 47, ['smoke', 'vis'], day[0], day[1]);
      if (F('ahead') || (e && e.phase !== 'after' && !near)) add('ahead', 30, [], e ? e.a : now + 60 * HR, e ? e.b : now + 84 * HR);
      add('quiet', 0, ['temp', 'cloud'], day[0], day[1]);
      A.sort(function (x, y) { return (F(y.id) - F(x.id)) || y.n - x.n; });
      /* the two close-ups: the leader's first field, then the next topic's first, or the leader's second */
      var els = [], put2 = function (T, i) { var el = T && T.els[i]; if (el && els.length < 2 && !els.some(function (x) { return x.el === el; })) els.push({ el: el, a: T.a, b: T.b, of: T.id }); };
      put2(A[0], 0); A.slice(1).forEach(function (T) { if (T.n >= 44) put2(T, 0); }); put2(A[0], 1); put2(A[A.length - 1], 0); put2(A[A.length - 1], 1);
      SC = { k: k, v: { id: A[0].id, name: TOPICS[A[0].id], a: A[0].a, b: A[0].b, all: A, els: els, e: e && e.phase !== 'after' ? e : null, near: !!near } }; return SC.v;
    }

    /* ---- the stills, as wide as they are on the glass; a run of them kept as pictures, not canvases, which a tablet has little room for ---- */
    function glass(units) { var c = q('#tvEl .tv-c'), w = c ? c.getBoundingClientRect().width : 1920, full = $('tvEl').classList.contains('upright') ? 1440 : W; return Math.round(w * (window.devicePixelRatio || 1) * units / full); }
    function film(L, kind, v, px, tag) {
      var b = REGMAP.tvStill(L.F, { kind: kind, L: L, v: v, px: Math.min(2400, px), tag: tag }), c = b.querySelector('canvas');
      return new Promise(function (ok, no) { if (!c || !c.toBlob) { no(new Error('no picture')); return; } c.toBlob(function (bl) { if (!bl) { no(new Error('no picture')); return; } var w = c.width; c.remove(); c.width = c.height = 0; ok({ svg: b.innerHTML, src: URL.createObjectURL(bl), w: w }); }, 'image/jpeg', 0.93); });
    }
    function inTurn(L, f) { var out = []; return L.reduce(function (p, x, i) { return p.then(function () { return f(x, i); }).then(function (r) { out.push(r); return new Promise(function (g) { setTimeout(g, 0); }); }); }, Promise.resolve()).then(function () { return out; }); }
    function spool(F) { (F || []).forEach(function (f) { try { URL.revokeObjectURL(f.src); } catch (e) { /* gone */ } }); }
    function run2(st, F, each, f) {   // the frames in turn, each decoded before it takes the last one's place
      var el = q('.mdp-map', st), my = S.seq, k = 0, go2 = function () { var d = document.createElement('div'), n = k; d.className = 'mdf'; d.innerHTML = '<img alt="" src="' + F[n].src + '">' + F[n].svg; var im = d.firstChild, on = function () { if (my !== S.seq || !st.contains(el)) return; while (el.firstChild) el.firstChild.remove(); el.appendChild(d); f(n); }; (im.decode ? im.decode() : Promise.resolve()).then(on, on); };
      go2(); if (F.length < 2) return; var iv = setInterval(function () { if (my !== S.seq || !st.contains(el)) { clearInterval(iv); return; } k = (k + 1) % F.length; go2(); }, CFG.fast ? 700 : each);
    }

    /* ════ close up: NOAA's 2-mile HRRR, the field the weather calls for, over the hours it matters ════ */
    function toF(k) { return (k - 273.15) * 1.8 + 32; }
    function rhOf(t, d) { var g = function (x) { x -= 273.15; return Math.exp(17.625 * x / (243.04 + x)); }; return Math.min(100, 100 * g(d) / g(t)); }
    var KMH = 2.23694, one = function (f) { return function (a) { return vals(a[0], f); }; };
    function atMost(d) { var H = d.h, i = H.indexOf(Math.max.apply(null, H)); return { v: H[i], t: d.T[i], i: i }; }
    function atLeast(d) { var H = d.h, i = H.indexOf(Math.min.apply(null, H)); return { v: H[i], t: d.T[i], i: i }; }
    function tops(d) { var m = null; d.v.forEach(function (v, i) { var x = townMost(d.L, v); if (x && (!m || x.v > m.v)) m = { v: x.v, at: x.at, t: d.T[i] }; }); return m; }
    function topV(d) { var m = tops(d); return m ? m.v : -1e9; }
    function nearBy(d, n, f) { var m = tops(d); return m && m.at !== city() && m.v >= n ? '. The most nearby: ' + f(m.v) + ' around ' + m.at : ''; }
    function total2(what, f, least) { return function (d) { var v = d.h[d.h.length - 1], end = evWhen(d.T[d.T.length - 1]); return (v < least ? 'No ' + what.replace(/^new /, '') + ' at ' + city() : 'About ' + f(v) + ' of ' + what + ' at ' + city()) + ' by ' + end + nearBy(d, Math.max(least * 5, v * 1.5), f); }; }
    function sayT(d, feel) { var lo = atLeast(d), hi = atMost(d), c = city(); if (feel) return 'It feels like ' + (feel > 0 ? deg(hi.v) + ' in ' + c + ' around ' + evWhen(hi.t) + ', at its hottest' : deg(lo.v) + ' in ' + c + ' around ' + evWhen(lo.t) + ', at its coldest'); return c + ' ' + (lo.i < hi.i ? 'falls to about ' + deg(lo.v) + ' by ' + evWhen(lo.t) + ', then reaches ' + deg(hi.v) + ' around ' + evWhen(hi.t) : 'reaches about ' + deg(hi.v) + ' around ' + evWhen(hi.t) + ', then falls to ' + deg(lo.v) + ' by ' + evWhen(lo.t)); }
    var T2 = 'TMP:2 m above ground', inS = function (v) { return (v < 0.05 ? '0' : inches(v)) + ' in'; }, inQ = function (v) { return (v < 0.005 ? '0' : v < 9.95 ? v.toFixed(2) : v.toFixed(1)) + ' in'; }, miS = function (v) { return v >= 9.5 ? '10 miles or more' : v < 0.375 ? 'a quarter of a mile' : v < 0.625 ? 'half a mile' : v < 0.875 ? 'three quarters of a mile' : v < 1.25 ? 'a mile' : Math.round(v) + ' miles'; };
    var EL = {
      temp: { kind: 'temp', t: 'The next hours, close up', what: 'Temperature', w: [T2], f: one(toF), num: deg, col: tcol, say: function (d) { return sayT(d); }, why: 'NOAA\u2019s most detailed model, a point every two miles', n: 9 },
      chill: { kind: 'temp', t: 'How cold it will feel', what: 'Wind chill, with each hour\u2019s strongest wind', w: [T2, 'WIND:10 m above ground|max'], f: function (a) { return vals(a[0], function (t, i) { var f = toF(t); return windChillF(f, a[1][i] * KMH); }); }, num: deg, col: tcol, say: function (d) { return sayT(d, -1); }, why: 'Bitter wind chills are in the forecast' },
      heat: { kind: 'temp', t: 'How hot it will feel', what: 'Heat index', w: [T2, 'DPT:2 m above ground'], f: function (a) { return vals(a[0], function (t, i) { var f = toF(t); return f < 80 ? f : heatIndexF(f, rhOf(t, a[1][i])); }); }, num: deg, col: tcol, say: function (d) { return sayT(d, 1); }, why: 'Dangerous heat is in the forecast' },
      gust: { kind: 'gust', t: 'The wind, hour by hour', what: 'Peak gusts, mph', w: ['GUST:surface'], f: one(function (v) { return v * KMH; }), num: function (v) { return Math.round(v) + '<i>mph</i>'; }, say: function (d) { var p = atMost(d); return 'Gusts in ' + city() + ' peak near ' + Math.round(p.v) + ' mph around ' + evWhen(p.t) + nearBy(d, p.v + 8, function (v) { return Math.round(v) + ' mph'; }); }, why: 'Strong wind is in the forecast', ok: function (d) { return Math.max(atMost(d).v, topV(d)) >= 20; } },
      snow: { kind: 'snow', acc: 1, t: 'The snow, hour by hour', what: 'New snow, inches', w: ['ASNOW:surface'], f: one(function (v) { return v * 39.37; }), num: inS, say: total2('new snow', inS, 0.1), why: 'Snow is on the way: where it piles up, and when', ok: function (d) { return d.h[d.h.length - 1] >= 0.1 || topV(d) >= 0.5; } },
      ice: { kind: 'ice', acc: 1, t: 'The ice, hour by hour', what: 'Freezing rain, inches', w: ['FRZR:surface'], f: one(function (v) { return v / 25.4; }), num: inQ, say: total2('freezing rain', inQ, 0.01), why: 'Freezing rain is in the forecast', ok: function (d) { return topV(d) >= 0.01; } },
      rain: { kind: 'rain', acc: 1, t: 'The rain, hour by hour', what: 'Rain and melted snow, inches', w: ['APCP:surface'], f: one(function (v) { return v / 25.4; }), num: inQ, say: total2('rain', inQ, 0.02), why: 'Rain is on the way: how much, and when', ok: function (d) { return d.h[d.h.length - 1] >= 0.02 || topV(d) >= 0.1; } },
      vis: { kind: 'vis', t: 'The fog, hour by hour', what: 'How far you can see, miles', w: ['VIS:surface'], f: one(function (v) { return Math.min(10, v / 1609.34); }), num: function (v) { return v >= 9.5 ? '10+' : v < 2.95 ? String(Math.round(v * 4) / 4).replace(/^0\./, '.') : String(Math.round(v)); }, say: function (d) { var p = atLeast(d), fa = S.alerts.filter(function (a) { return /Fog/.test(a.event || '') && started(a); })[0], fn = /\bfog\b/.test(skyNow()) && !/vicinity/.test(skyNow());
        if (p.v >= 3 && (fa || fn)) return 'The model is missing the fog: ' + (fa ? (/^[AEIOU]/.test(fa.event) ? 'an ' : 'a ') + fa.event + ' is in force' : 'fog is reported now') + ', and it has ' + miS(p.v) + ' or better';   // v3.235.0: this led with "The model keeps the fog out" while the advisory said a quarter mile
        return p.v >= 3 ? 'The model keeps the fog out of ' + city() + ': no worse than ' + miS(p.v) + ' of visibility' : 'You could see only ' + miS(p.v) + ' in ' + city() + ' around ' + evWhen(p.t); }, why: 'Fog is in the forecast', ok: function (d) { return d.v.some(function (v) { return towns().some(function (c) { if (c[3] < 15) return false; var x = REGMAP.tvVal(d.L, v, c[1], c[2]); return x != null && x < 3; }); }); } },
      cloud: { kind: 'cloud', t: 'Clouds and sunshine', what: 'How much of the sky is covered, percent', w: ['TCDC:entire atmosphere'], f: one(function (v) { return Math.max(0, Math.min(100, v)); }), num: function (v) { return Math.round(v / 5) * 5 + '%'; }, say: function (d) { var a = atMost(d), b = atLeast(d), p = function (v) { return v >= 90 ? 'overcast' : v >= 60 ? 'mostly cloudy' : v >= 30 ? 'partly cloudy' : 'mostly clear'; }; return p(a.v) === p(b.v) ? cap(p(a.v)) + ' in ' + city() + ' throughout' : a.t < b.t ? cap(p(a.v)) + ' in ' + city() + ' around ' + evWhen(a.t) + ', ' + p(b.v) + ' by ' + evWhen(b.t) : cap(p(b.v)) + ' in ' + city() + ' around ' + evWhen(b.t) + ', ' + p(a.v) + ' by ' + evWhen(a.t); }, why: 'A quiet stretch: when the sky clears and when it clouds over', n: 9 },
      cape: { kind: 'cape', t: 'Fuel for storms', what: 'Energy for thunderstorms (CAPE), J/kg', w: ['CAPE:90-0 mb above ground'], f: one(function (v) { return v; }), num: function (v) { return Math.round(v / 50) * 50; }, say: function (d) { var p = atMost(d), w = p.v >= 2500 ? 'a great deal of fuel for storms' : p.v >= 1000 ? 'plenty of fuel for storms' : p.v >= 250 ? 'some fuel for storms' : 'little fuel for storms'; return cap(w) + ' over ' + city() + (p.v >= 250 ? ', the most around ' + evWhen(p.t) + ' (' + Math.round(p.v / 50) * 50 + ' J/kg)' : ' in this run') + nearBy(d, Math.max(500, p.v * 1.5), function (v) { return Math.round(v / 50) * 50 + ' J/kg'; }); }, why: 'A severe weather risk is in the outlook: where the fuel is', ok: function (d) { return topV(d) >= 100; } },
      rot: { kind: 'rot', swath: 1, t: 'Where storms could rotate', what: 'Paths of rotating storms in the model (updraft helicity)', w: ['MXUPHL:5000-2000 m above ground|max'], f: one(function (v) { return Math.max(0, v); }), num: function (v) { return v < 25 ? 'none' : Math.round(v); }, say: function (d) { var v = d.h[d.h.length - 1], m = tops(d); return (v >= 25 ? 'The model takes a rotating storm over or beside ' + city() : m && m.v >= 25 ? 'The model has a rotating storm near ' + m.at : 'The model has rotating storms in the region, none over a town here') + '. One run\u2019s storms, not a forecast of where they will be'; }, why: 'A severe weather risk is in the outlook: whether the model\u2019s storms rotate', ok: function (d) { return topOf(d.v[d.v.length - 1]) >= 25; } },
      smoke: { kind: 'smoke', t: 'Smoke near the ground', what: 'Smoke, micrograms in a cubic meter of air', w: ['MASSDEN:8 m above ground'], f: one(function (v) { return Math.max(0, v * 1e9); }), num: function (v) { return Math.round(v); }, say: function (d) { var p = atMost(d); return 'Smoke in ' + city() + ' is thickest around ' + evWhen(p.t) + ', near ' + Math.round(p.v) + ' micrograms' + nearBy(d, p.v * 1.5 + 5, function (v) { return Math.round(v); }); }, why: 'Smoke is in the forecast', ok: function (d) { return topV(d) >= 5; } }
    };
    function wants(E, h) { return E.w.map(function (w) { var x = w.split('|'); return x[1] ? [x[0], h - 1 + '-' + h + ' hour max fcst'] : E.acc ? [x[0], acc(h)] : [x[0], null]; }); }
    function closeKey(i) { var x = scene().els[i]; return x ? 'close|' + x.el + '|' + (x.of === 'quiet' ? 0 : Math.round(x.a / (6 * HR))) : ''; }
    function closeLoad(i) {
      if (!onMap()) return Promise.reject(new Error('outside the HRRR\u2019s area')); var x = scene().els[i], E = x && EL[x.el], id = closeKey(i); if (!E) return Promise.reject(new Error('no field'));
      return once(id, 20 * MIN, function (old) { return Promise.all([region(false, 24000), GRIBF.run('hrrr', 18)]).then(function (y) { return x.b <= y[1] + 18 * HR ? y : GRIBF.run('hrrr', 48).then(function (r) { return r + 48 * HR <= y[1] + 18 * HR || r === y[1] ? y : [y[0], y[1], r]; }, function () { return y; }); }).then(function (y) {
        /* v3.226.0: the next 18 hours from the newest run, which is an hour or two old, and only what is past its end from the last of the six-hourly runs that go on to 48 (all of it came from that one, up to eight hours old) */
        var L = y[0], r = y[1], r2 = y[2] || null, S = r + 18 * HR, now = Math.ceil(Date.now() / HR) * HR, z = Math.min(Math.floor(x.b / HR) * HR, r2 ? r2 + 48 * HR : r + (new Date(r).getUTCHours() % 6 ? 18 : 48) * HR), a = Math.max(Math.floor(x.a / HR) * HR, E.acc || E.swath ? r : now), T = [], n = E.n || 13, px = glass(oneWide(L)); if (z - a < 3 * HR) throw new Error('its hours are past the end of the run');
        if (E.acc || E.swath) a = Math.max(a, now - HR); var step = E.swath ? 1 : Math.max(1, Math.ceil((z - a) / HR / (n - 1))); for (var t = E.acc || E.swath ? a + step * HR : a; t <= z; t += step * HR) T.push(t); if (T[T.length - 1] < z && E.acc) T.push(z);
        if (r2 && T[T.length - 1] <= S) r2 = null; if (old && old.r === r && old.r2 === r2 && old.L.F.H === L.F.H && old.px === px && Math.abs(old.T[0] - T[0]) <= step * HR) return old;
        var get0 = function (t, R1) { var h = (t - R1) / HR; return Promise.all(wants(E, h).map(function (w) { return rd('hrrr', R1, h, w[0], w[1], L, E.swath); })); }, get = function (t) { return get0(t, r2 && t > S ? r2 : r); };
        /* an amount past the newest run's end: what that run has to its end, and what the longer one adds after it */
        var seam = E.acc && r2 ? Promise.all([a < S ? get0(S, r) : null, get0(Math.max(S, a), r2)]) : Promise.resolve(null);
        return Promise.all([seam, E.acc && a > r && (!r2 || a < S) ? get0(a, r) : null].concat(T.map(get))).then(function (g) { var sm = g.shift(); if (sm) { var s1 = sm[0] ? E.f(sm[0]) : null, s2 = E.f(sm[1]), f0 = E.f; g = [g[0]].concat(g.slice(1).map(function (q, k) { if (T[k] <= S) return q; return { v: vals(f0(q), function (s, i) { return Math.max(0, s - s2[i]) + (s1 ? s1[i] : 0); }) }; })); }
          var v0 = g[0] ? E.f(g[0]) : null, v = g.slice(1).map(function (q) { var o = q.v && !Array.isArray(q) ? q.v : E.f(q); return v0 ? vals(o, function (s, k) { return Math.max(0, s - v0[k]); }) : o; });
          if (E.swath) v.forEach(function (o, k) { if (k) for (var j = 0; j < o.length; j++) o[j] = Math.max(o[j], v[k - 1][j]); });
          if (hereOf(L, v[0]) == null) throw new Error('outside the HRRR\u2019s area'); var d = { el: x.el, r: r, r2: r2, L: L, T: T, a: a, v: v, px: px, h: v.map(function (o) { return hereOf(L, o); }), F: null };
          if (E.ok && !E.ok(d)) return d; return inTurn(v, function (o) { return film(L, E.kind, o, px); }).then(function (F) { d.F = F; if (old) spool(old.F); return d; }); }); }); }).then(function (d) { var keep = [idOf(closeKey(0)), idOf(closeKey(1)), idOf(id)]; Object.keys(C).forEach(function (k) { if (/^close\|/.test(k) && keep.indexOf(k) < 0 && C[k].d) { spool(C[k].d.F); delete C[k]; } }); return d; });
    }
    function oneWide(L) { var m = q('#tvEl .tv-main'), up = $('tvEl').classList.contains('upright'), w = m ? m.offsetWidth : 1920, h = m ? m.offsetHeight : 780; return up ? w : Math.min(w - 490, h / (L.F.H / 1000)); }
    function segClose(i) { return function (st, r) {
      var d = got(closeKey(i)), E = d && EL[d.el]; if (!d || !d.F || d.T[d.T.length - 1] < Date.now() + 2 * HR) return false; layout('map'); head(E.t, E.what + '  \u00B7  NOAA\u2019s HRRR model, a point every 2 miles  \u00B7  Its newest run, ' + agoRun(d.r) + (d.r2 ? ', and from ' + evWhen(d.r + 18 * HR) + ' the ' + agoRun(d.r2) + ' run' : '')); lead(E.say(d));
      st.innerHTML = '<div class="mdp-one" style="--ar:' + d.L.F.H / 1000 + '"><div class="mdp-map reg" style="aspect-ratio:1000 / ' + d.L.F.H + '"></div><b class="mdp-clock"></b>' + pin() + '</div>';
      r.innerHTML = '<div class="mdh' + (d.T.length > 9 ? ' many' : '') + '"><span class="tv-k">' + esc(city()) + (E.acc ? ', so far' : '') + '</span>' + d.T.map(function (t, k) { return '<p><span>' + esc(wd(t, 'short')) + ' ' + clock(t).replace(':00', '') + '</span><b' + (E.col ? ' style="color:' + E.col(Math.round(d.h[k])) + '"' : '') + '>' + E.num(d.h[k]) + '</b></p>'; }).join('') + '</div>' + stamp(NOTE);
      run2(st, d.F, d.F.length > 10 ? 1700 : 2300, function (k) { pinSay(st, E.num(d.h[k])); q('.mdp-clock', st).textContent = (E.acc || E.swath ? 'By ' : '') + wd(d.T[k], 'short') + ' ' + clock(d.T[k]).replace(':00', ''); r.querySelectorAll('.mdh p').forEach(function (p, n) { p.classList.toggle('on', n === k); }); });
    }; }
    function closeOk(i) { return function () { var d = got(closeKey(i)); return !!(d && d.F); }; }

    /* ════ one storm, model by model (four to v3.230.0; the RRFS makes five) ════
       The storm's own hours, on the six-hour marks every model has, from the newest of the runs. Snow is each model's own where it has one (the NBM and the HRRR)
       and worked out from its melted snow by the temperature of each six hours where it has not (the GFS, ECMWF: ten to one had
       made 11 inches of the GFS's inch of water at 33 degrees at Lexington, Virginia, on the evening this was written, where its own snow depth was 3); freezing rain the GFS's rain in the hours it has it freezing. */
    function fluff(k) { return Math.max(1, Math.min(20, k > 271.16 ? 12 + 2 * (271.16 - k) : 12 + (271.16 - k))); }   // Kuchera's inches of snow to one of water, by the air at the ground, which is the warmest of the column in most snow near freezing
    function fourOf() { var s = scene(), e = s.e; if (!e) return null; var kd = e.kind === 'ice' || (e.kind === 'mix' && (e.ic || 0) >= 0.01 && (e.sn || 0) < 0.5) ? 'ice' : evWinter(e) && ((e.sn || 0) >= 0.1 || e.kind === 'snow') ? 'snow' : 'rain'; return { kind: kd, a: Math.floor(e.a / (6 * HR)) * 6 * HR, b: Math.ceil(e.b / (6 * HR)) * 6 * HR, nws: kd === 'snow' ? e.sn : kd === 'ice' ? e.ic : e.q }; }
    function fourKey() { var f = fourOf(); return f ? kind1('four') + '|' + [f.kind, f.a, f.b].join() : 'four|'; }
    function one1() { var H = shape(false); return { mi: 150, H: H, w: oneWide({ F: { H: H } }) }; }   // v3.226.0: one map with the screen to itself
    function nwsIn(kind, a, b) {   // the official forecast's amount between two hours, or null where its amounts do not reach the end
      var g = EX.grid && (kind === 'snow' ? EX.grid.snow : kind === 'ice' ? EX.grid.ice : EX.grid.qpf), V = (g && g.values) || [], z = 0, sum = 0; V.forEach(function (v) { var w = vt(v.validTime); if (w && w[1] > z) z = w[1]; }); if (z < b - HR) return null;
      hourRows().forEach(function (h) { if (h.t >= a - 1 && h.e <= b + 1) sum += kind === 'snow' ? h.sn : kind === 'ice' ? h.ic : h.q; }); return sum;
    }
    function panel(n) { var m = q('#tvEl .tv-main'), up = $('tvEl').classList.contains('upright'), c = n > 4 && !up ? 3 : 2, k = n > 4 && up ? 3 : 2, w = m ? m.offsetWidth : 1920, h = m ? m.offsetHeight : 780, cw = (w - 72 - 20 * (c - 1)) / c, ch = (h - 40 - 44 - 20 * (k - 1)) / k; return { mi: 150, H: Math.round(Math.max(360, Math.min(1100, 1000 * ch / cw)) / 20) * 20, w: cw, c: c, k: k }; }   // v3.231.0: five maps and the figures, three across (two on an upright screen)
    function fourLoad() {
      var f = fourOf(); if (!f || !onMap()) return Promise.reject(new Error('no storm to compare')); var H6 = 6 * HR;
      return once(fourKey(), 20 * MIN, function (old) { var P2, need = Math.min(264, Math.max(24, Math.ceil((f.b - Date.now()) / H6) * 6 + 12)), none = function () { return null; };
        return Promise.all([GRIBF.run('nbm', need).catch(none), GRIBF.run('gfs', need).catch(none), GRIBF.run('ecmwf', Math.min(240, need > 144 ? Math.ceil(need / 12) * 12 : need)).catch(none), GRIBF.run('hrrr', 48).catch(none), f.kind === 'ice' || f.a >= Date.now() + 78 * HR ? null : GRIBF.run('rrfs', Math.min(84, need)).catch(none)]).then(function (R) { var z = Math.min(f.b, Math.max(f.a, Date.now()) + 72 * HR); P2 = DEEP ? panel(R.slice(0, 3).filter(Boolean).length + (R[3] && z <= R[3] + 48 * HR ? 1 : 0) + (R[4] && z <= R[4] + 84 * HR ? 1 : 0)) : one1(); return REGMAP.tvReady({ mi: P2.mi, H: P2.H }).then(function () { return R; }); }).then(function (R) {
          /* v3.232.0: nor from a six hours wholly past. A storm nine hours old, with the newest run older still, had its first six hours left out and the hour or more since counted whole */
          var a = Math.max.apply(null, [f.a, Math.floor(Date.now() / H6) * H6].concat(R.slice(0, 3).filter(Boolean).map(function (r) { return Math.ceil(r / H6) * H6; }))), b = Math.min(f.b, a + 72 * HR), L = REGMAP.tvLattice({ mi: P2.mi, H: P2.H }, DEEP ? 14000 : 22000), key4 = [R, a, b, P2.H].join(); L.F = { mi: P2.mi, H: P2.H }; if (b - a < H6) throw new Error('the storm is nearly over');
          /* v3.227.0: in a storm under way the models counted from the six-hour mark behind, up to six hours before the official forecast's first hour, and read that much higher than it. The first
             six hours now count only for the hours still ahead, their share of the amount, as the official forecast's own six-hour amounts are cut (hourRows); every hour that goes by takes its share off, with nothing read again. */
          var s0 = Math.max(a, Math.floor(Date.now() / HR) * HR), left = Math.max(0, (a + H6 - s0) / H6), same4 = old && old.key === key4 && settled(old); if (same4 && old.a === s0) return old;
          var K4 = {}, blocks = []; for (var t = a + H6; t <= b; t += H6) blocks.push(t);
          /* v3.226.0: every model six hours at a time, so what it has by each mark is known as well as its total: the chart of how it adds up (ownLines) and the maps are then one set of figures */
          var K1 = 1 / 25.4, hrs = function (r) { return blocks.map(function (t) { return (t - r) / HR; }); }, six = function (h, w) { return h - 6 + '-' + h + ' hour ' + w + ' fcst'; };
          var steps = function (src, r, w, k, to) { return Promise.all([(a - r) / HR].concat(hrs(r).filter(function (h) { return !to || h <= to; })).map(function (h) { return h > 0 ? rd(src, r, h, w, acc(h), L) : null; })).then(function (z) { return z.slice(1).map(function (v, n) { return vals(v, function (x, i) { return Math.max(0, x - (z[n] ? z[n][i] : 0)) * k; }); }); }); };   // from amounts since the run began
          var J = [
            ['NBM', 'NOAA\u2019s blend, every 1.6 miles', R[0], function (r) { return Promise.all(hrs(r).map(function (h) { return rd('nbm', r, h, f.kind === 'snow' ? 'ASNOW:surface' : f.kind === 'ice' ? 'FICEAC:surface' : 'APCP:surface', six(h, 'acc'), L).then(function (v) { return vals(v, function (x) { return x * (f.kind === 'snow' ? 39.37 : K1); }); }); })); }],
            ['HRRR', 'NOAA, every 2 miles', R[3] && b <= R[3] + 48 * HR && a >= R[3] ? R[3] : null, function (r) { return steps('hrrr', r, f.kind === 'snow' ? 'ASNOW:surface' : f.kind === 'ice' ? 'FRZR:surface' : 'APCP:surface', f.kind === 'snow' ? 39.37 : K1); }],
            ['RRFS', 'NOAA, every 2 miles', R[4] && b <= R[4] + 84 * HR && a >= R[4] ? R[4] : null, function (r) { return steps('rrfs', r, f.kind === 'snow' ? 'ASNOW:surface' : 'APCP:surface', f.kind === 'snow' ? 39.37 : K1); }],   // v3.231.0: its files have no total of freezing rain
            ['GFS', 'NOAA, every 15 miles', R[1], function (r) { return Promise.all(hrs(r).map(function (h) { return Promise.all([rd('gfs', r, h, 'APCP:surface', six(h, 'acc'), L), f.kind === 'rain' ? null : rd('gfs', r, h, (f.kind === 'snow' ? 'CSNOW' : 'CFRZR') + ':surface', six(h, 'ave'), L), f.kind === 'snow' ? rd('gfs', r, h, T2, null, L) : null]).then(function (z) { return vals(z[0], function (v, i) { return v * (z[1] ? z[1][i] : 1) * (z[2] ? fluff(z[2][i]) : 1) * K1; }); }); })); }],
            ['Euro', 'Europe, every 7 miles', f.kind === 'ice' ? null : R[2], function (r) { var hs = [(a - r) / HR].concat(hrs(r));
              return Promise.all([ecAt(r, hs, f.kind === 'snow' ? 'sf' : 'tp', L, K4), f.kind === 'snow' ? ecAt(r, hs.slice(1), '2t', L, K4) : null]).then(function (y) { return y[0].slice(1).map(function (v, n) { return vals(v, function (x, i) { return Math.max(0, x - (y[0][n] ? y[0][n][i] : 0)) * (y[1] ? fluff(y[1][n][i]) : 1) * 1000 / 25.4; }); }); }); }]];
          var some = R[3] && b > R[3] + 48 * HR && a >= R[3] && a + 2 * H6 <= R[3] + 48 * HR ? steps('hrrr', R[3], f.kind === 'snow' ? 'ASNOW:surface' : f.kind === 'ice' ? 'FRZR:surface' : 'APCP:surface', f.kind === 'snow' ? 39.37 : K1, 48).then(function (q) { var n = 0; return { m: 'HRRR', r: R[3], part: true, c: [0].concat(q.map(function (o, i) { return (n += hereOf(L, o) * (i ? 1 : left)); })) }; }).catch(function () { return null; }) : Promise.resolve(null);   // a run that ends before the storm does: on the chart as far as it goes, never in a total
          var put = function (m, by, r, q) { var v = new Float32Array(q[0].length), c = [0]; q.forEach(function (o, n) { var w = n ? 1 : left; for (var i = 0; i < v.length; i++) v[i] += o[i] * w; c.push(hereOf(L, v)); }); return { m: m, by: by, r: r, q: q, v: v, c: c, h: hereOf(L, v), top: townMost(L, v) }; };
          if (same4) { K4.fine = old.fine; L = old.L; }
          return some.then(function (part) { return Promise.all(same4 ? old.M.map(function (m) { return put(m.m, m.by, m.r, m.q); }) : J.map(function (j) { return j[2] == null ? null : j[3](j[2]).then(function (q) { return put(j[0], j[0] === 'Euro' && K4.fine === false ? 'Europe, every 15 miles' : j[1], j[2], q); }).catch(function (e) { console.warn('[TV] models, four, ' + j[0] + ': ' + (e && e.message || e)); return null; }); })).then(function (M) { M = M.filter(function (m) { return m && m.h != null; }); if (M.length < 2) throw new Error('fewer than two models'); if (M.length === 2 && f.kind !== 'ice') throw new Error('fewer than three models');
            var px = glass(P2.w), any = M.some(function (m) { return m.h >= (f.kind === 'snow' ? 0.1 : 0.01) || (m.top && m.top.v >= (f.kind === 'snow' ? 0.5 : f.kind === 'ice' ? 0.01 : 0.1)); }), d = { key: key4, fine: K4.fine, at: same4 ? old.at : Date.now(), kind: f.kind, a: s0, b: b, L: L, M: M, T: [s0].concat(blocks), nws: f.a >= a && b >= f.b ? f.nws : nwsIn(f.kind, s0, b), grid: [P2.c, P2.k], cut: b < f.b, any: any, part: part }; if (!any) return d;
            return inTurn(M, function (m) { return DEEP ? film(L, f.kind, m.v, px, [560 / P2.w * 1000, 58 / P2.w * 1000]) : film(L, f.kind, m.v, px); }).then(function (F) { M.forEach(function (m, i) { m.F = F[i]; }); if (old) spool(old.M.map(function (m) { return m.F || {}; })); return d; }); }); }); }); }).then(function (d) { var mine = idOf(fourKey()); Object.keys(C).forEach(function (k) { if (/^four1?\|/.test(k) && k !== mine && C[k].d) { spool(C[k].d.M.map(function (m) { return m.F || {}; })); delete C[k]; } }); return d; });
    }
    function sayFour(d) {
      var f = d.kind === 'snow' ? inS : inQ, w = d.kind === 'snow' ? 'snow' : d.kind === 'ice' ? 'freezing rain' : 'rain', V = d.M.slice().sort(function (x, y) { return x.h - y.h; }), a = V[0], z = V[V.length - 1], tight = z.h - a.h <= (d.kind === 'snow' ? Math.max(0.6, z.h * 0.25) : Math.max(0.05, z.h * 0.25));
      return (z.h < (d.kind === 'snow' ? 0.05 : 0.005) ? 'None of the ' + many(V.length) + ' has ' + w + ' at ' + city() + ', though all is not dry nearby' : tight ? 'The ' + many(V.length) + ' models agree on ' + city() + ': ' + from(a.h, z.h, function (v) { return f(v).replace(' in', ''); }) + ' in of ' + w : 'The ' + z.m + ' has the most ' + w + ' for ' + city() + ', ' + f(z.h) + '; the ' + a.m + ' the least, ' + f(a.h)) + (d.nws != null ? '. The NWS forecast: ' + f(d.nws) : '');
    }
    function segFour(st) {
      var d = got(fourKey()); if (!d || !d.any) return false; if (!DEEP) return fourPlain(st, rail(), d); var f = d.kind === 'snow' ? inS : inQ, w = d.kind === 'snow' ? 'Snow' : d.kind === 'ice' ? 'Freezing rain' : 'Rain and melted snow'; layout('full'); head(many(d.M.length).replace(/^./, function (c) { return c.toUpperCase(); }) + ' models, one storm', w + ', inches  \u00B7  ' + evSpan(d.a, d.b) + '  \u00B7  ' + city() + ' and 150 miles around'); lead(sayFour(d));
      var P2 = d.L.F, G2 = d.M.length > d.grid[0] * d.grid[1] ? [3, 2] : d.grid; st.innerHTML = '<div class="mdq" style="--ar:' + P2.H / 1000 + ';--c:' + G2[0] + ';--k:' + G2[1] + '"><div class="mdq-g">' + d.M.map(function (m) { return '<section><div class="mdp-map reg" style="aspect-ratio:1000 / ' + P2.H + '"><img alt="" src="' + m.F.src + '">' + m.F.svg + '</div><header><b>' + m.m + '</b><small>' + esc(m.by) + '</small><em>' + f(m.h) + '</em></header></section>'; }).join('') +
        (d.M.length > 2 && d.M.length < G2[0] * G2[1] ? '<section class="mdq-t' + (d.M.length > 3 ? ' many' : '') + '"><span class="tv-k">At ' + esc(city()) + '</span>' + (d.nws == null ? '' : '<p class="nws"><span>NWS forecast</span><b>' + f(d.nws) + '</b></p>') + d.M.slice().sort(function (x, y) { return y.h - x.h; }).map(function (m) { return '<p><span>' + m.m + '</span><b>' + f(m.h) + '</b></p>'; }).join('') + '</section>' : '') + '</div>' + stamp(NOTE + (d.kind === 'snow' ? '  \u00B7  GFS and Euro snow worked out from water by temperature (Kuchera)' : '') + (d.cut ? '  \u00B7  The storm\u2019s first three days' : '')) + '</div>';
    }

    /* ════ hour by hour, line by line: what each model has at the place, for the thing the weather turns on ════ */
    var LN = { temp: { v: ['temperature_2m'], u: '\u00B0', t: 'Temperature' }, chill: { v: ['temperature_2m', 'wind_speed_10m'], f: function (a, b) { return windChillF(a, b); }, u: '\u00B0', t: 'Wind chill' }, heat: { v: ['temperature_2m', 'relative_humidity_2m'], f: function (a, b) { return a < 80 ? a : heatIndexF(a, b); }, u: '\u00B0', t: 'Heat index' },
      gust: { v: ['wind_gusts_10m'], u: ' mph', t: 'Wind gusts' }, snow: { v: ['snowfall', 'temperature_2m'], f: function (s, t) { return s / 7 * fluff((t - 32) / 1.8 + 273.15); }, cum: 1, u: ' in', t: 'Snow so far' }, rain: { v: ['precipitation'], cum: 1, u: ' in', t: 'Rain and melted snow so far' }, cape: { v: ['cape'], u: ' J/kg', t: 'Energy for storms' } };
    function lineOf() {
      var s = scene(), e = s.e, now = Math.floor(Date.now() / HR) * HR, id = s.id === 'severe' ? 'cape' : s.id === 'snow' ? 'snow' : s.id === 'mix' ? e && (e.sn || 0) >= 0.5 ? 'snow' : 'rain' : s.id === 'rain' ? 'rain' : s.id === 'wind' ? 'gust' : s.id === 'cold' ? 'chill' : s.id === 'heat' ? 'heat' : s.id === 'ahead' ? e && evWinter(e) ? 'snow' : 'rain' : 'temp', cum = !!LN[id].cum;
      var a = cum ? Math.max(now, Math.floor(s.a / HR) * HR - 3 * HR) : now, b = cum ? Math.min(a + 96 * HR, s.b + 3 * HR) : now + 48 * HR; return { id: id, a: a, b: Math.max(b, a + 12 * HR) };
    }
    function linesLoad() { var l = lineOf(); if ((LN[l.id].cum || scene().id === 'ice') && fourOf() && onMap()) return fourLoad().then(function (d) { if (!d.any || !ownLines()) throw new Error('nothing to draw'); return d; }).catch(linesOM); return linesOM(); }
    function linesOM() { var l = lineOf(); return once('lines|' + l.id, 30 * MIN, function () { return withRR(LIST, function (M) { return OM + at(currentLat, currentLon) + '&wind_speed_unit=mph&forecast_days=9&hourly=' + LN[l.id].v.join(',') + '&models=' + M; }).then(function (j) { return { id: l.id, t: j.hourly.time.map(function (s) { return s * 1000; }), h: j.hourly }; }); }); }
    function lines2() {   // -> the series over the window: each model's, and the official forecast's
      var l = lineOf(), d = got('lines|' + l.id), D = LN[l.id], O = LN[l.id].cum || scene().id === 'ice' ? ownLines() : null; if (O) return O; if (!d) return null; var I = []; d.t.forEach(function (t, i) { if (t >= l.a && t <= l.b) I.push(i); }); if (I.length < 8) return null;
      var M = ALL.filter(function (m) { return !(l.id === 'snow' && m[0] === 'gfs_global'); }).map(function (m) {   // Open-Meteo's GFS has rain where the GFS's own files have wet snow (26 December 2026, Virginia): it is on the storm's maps, from NOAA's files
        var g = D.v.map(function (v) { return d.h[v + '_' + m[0]] || []; }), sum = 0, P = []; for (var k = 0; k < I.length; k++) { var i = I[k], x = g.map(function (a) { return a[i]; }); if (x.some(function (v) { return v == null; })) break; var y = D.f ? D.f(x[0], x[1]) : x[0]; if (D.cum) { if (k) sum += Math.max(0, y) * D.cum; y = sum; } P.push([d.t[i], y]); }
        return { n: m[1], c: m[2], say: m[4], P: P, full: P.length === I.length }; }).filter(function (m) { return m.P.length >= 8 && !(l.id === 'gust' && m.P.every(function (p) { return !p[1]; })); }); 
      var rr = M.filter(function (m) { return m.n === 'RRFS'; })[0]; if (rr) M = M.filter(function (m) { return m.n !== (rr.full && !D.cum ? 'UKMO' : rr.full ? '' : 'RRFS'); });   // v3.231.0: in the UKMO's place where it reaches the end; beside it for rain and snow
      if (M.filter(function (m) { return m.full; }).length < 3) return null;
      var N = [], ns = 0; if (D.cum) hourRows().forEach(function (h) { if (h.t >= l.a - 1 && h.e <= l.b + 1) { if (!N.length) N.push([h.t, 0]); ns += l.id === 'snow' ? h.sn : h.q; N.push([h.e, ns]); } }); else if (l.id !== 'cape') outside().forEach(function (h) { var y = l.id === 'temp' ? h.f : l.id === 'chill' ? h.wc : l.id === 'heat' ? (h.f < 80 ? h.f : h.hi) : h.gust; if (y != null && h.t >= l.a && h.t <= l.b) N.push([h.t, y]); });
      return { l: l, D: D, M: M, N: N.length >= 6 ? N : null };
    }
    function unit2(id, v) { return id === 'snow' ? inS(v) : id === 'rain' || id === 'ice' ? inQ(v) : id === 'gust' ? Math.round(v) + ' mph' : id === 'cape' ? Math.round(v / 50) * 50 + ' J/kg' : deg(v); }
    function sayLines(x) {
      var F = x.M.filter(function (m) { return m.full; }), id = x.l.id, u = function (v) { return unit2(id, v); }, n = F[0].P.length;
      if (x.D.cum) { var V = F.map(function (m) { return { m: m, v: m.P[n - 1][1] }; }).sort(function (p, q) { return p.v - q.v; }), lo = V[0], hi = V[V.length - 1], tr = id === 'snow' ? 0.1 : 0.02, st = F.map(function (m) { var p = m.P.filter(function (p) { return p[1] >= tr; })[0]; return p && p[0]; }).filter(Boolean).sort(), w = id === 'snow' ? 'snow' : id === 'ice' ? 'freezing rain' : 'rain';
        if (x.own && hi.v >= tr) return 'By ' + evWhen(x.l.b) + ' the models have ' + u(lo.v) + ' (' + lo.m.n + ') to ' + u(hi.v) + ' (' + hi.m.n + ')' + (x.N ? '. The NWS forecast: ' + u(x.N[x.N.length - 1][1]) : '');
        return hi.v < tr ? 'No model has ' + w + ' here through ' + evWhen(x.l.b) : 'By ' + evWhen(x.l.b) + ' the models have ' + u(lo.v) + ' (' + lo.m.n + ') to ' + u(hi.v) + ' (' + hi.m.n + ')' + (st.length >= 3 ? st[st.length - 1] - st[0] <= 2 * HR ? '. All start it around ' + evWhen(st[0]) : '. The first starts it around ' + evWhen(st[0]) + ', the last around ' + evWhen(st[st.length - 1]) : ''); }
      if (id === 'gust' || id === 'cape' || id === 'chill' || id === 'heat') { var least = id === 'chill', K = F.map(function (m) { var b = m.P.reduce(function (p, q) { return (least ? q[1] < p[1] : q[1] > p[1]) ? q : p; }); return { m: m, v: b[1], t: b[0] }; }).sort(function (p, q) { return p.v - q.v; }), mid = K[K.length >> 1]; return (id === 'gust' ? 'Gusts peak' : id === 'cape' ? 'The fuel for storms peaks' : id === 'chill' ? 'Wind chills bottom out' : 'The heat index peaks') + ' between ' + u(K[0].v) + ' (' + K[0].m.n + ') and ' + u(K[K.length - 1].v) + ' (' + K[K.length - 1].m.n + '), most likely around ' + evWhen(mid.t); }
      var b = null; for (var i = 0; i < n; i++) { var Q = F.map(function (m) { return { m: m, v: m.P[i][1] }; }).sort(function (p, q) { return p.v - q.v; }), g = Q[Q.length - 1].v - Q[0].v; if (!b || g > b.g + 0.5) b = { g: g, lo: Q[0], hi: Q[Q.length - 1], t: F[0].P[i][0] }; }
      return b.g < 6 ? 'The models run close together for two days, never more than ' + deg(Math.max(2, b.g)) + ' apart' : 'The models are furthest apart around ' + evWhen(b.t) + ': ' + deg(b.lo.v) + ' in ' + b.lo.m.say + ', ' + deg(b.hi.v) + ' in ' + b.hi.m.say;
    }
    function segLines(st) {
      var x = lines2(); if (!x) return false; var id = x.l.id, cum = !!x.D.cum, band = !DEEP && !cum ? bandOf(x) : null; layout('full'); head(cum ? 'How fast it adds up, by model' : band ? 'Where the models put it, hour by hour' : 'Hour by hour, by model', city() + '  \u00B7  ' + x.D.t + '  \u00B7  ' + evWhen(x.l.a) + ' to ' + evWhen(x.l.b)); lead(band ? sayBand(x, band) : sayLines(x));
      var w = Math.max(900, st.clientWidth || 1840), h = Math.max(420, (st.clientHeight || 780) - 44), L0 = DEEP ? 96 : 116, R0 = DEEP ? 250 : 330, T0 = 22, B0 = 58, all = []; x.M.forEach(function (m) { m.P.forEach(function (p) { all.push(p[1]); }); }); if (x.N) x.N.forEach(function (p) { all.push(p[1]); });
      var lo = cum || id === 'gust' || id === 'cape' ? 0 : Math.min.apply(null, all), hi = Math.max.apply(null, all), sp = Math.max(hi - lo, id === 'snow' ? 1 : id === 'rain' ? 0.2 : id === 'ice' ? 0.1 : id === 'cape' ? 500 : 12), S2 = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100, 250, 500, 1000].filter(function (s) { return sp / s <= 6; })[0] || 2000; if (!(cum || id === 'gust' || id === 'cape')) lo = Math.floor(lo / S2) * S2; hi = Math.ceil((lo + sp) / S2 - 1e-6) * S2; while (hi < Math.max.apply(null, all)) hi += S2;
      var X = function (t) { return L0 + (t - x.l.a) / (x.l.b - x.l.a) * (w - L0 - R0); }, Y = function (v) { return T0 + (hi - v) / (hi - lo) * (h - T0 - B0); }, o = [], hr2 = (x.l.b - x.l.a) / HR, every = hr2 <= 18 ? 3 : hr2 <= 54 ? 6 : 12, tz2 = function (t) { return +locDTF({ hour: 'numeric', hourCycle: 'h23' }).format(new Date(t)); };
      for (var v = lo; v <= hi + 1e-9; v += S2) o.push('<line class="gl" x1="' + L0 + '" x2="' + (w - R0) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '"/><text class="ax" x="' + (L0 - 14) + '" y="' + (Y(v) + 9).toFixed(1) + '" text-anchor="end">' + (cum ? String(+v.toFixed(2)) : Math.round(v)) + (/temp|chill|heat/.test(id) ? '\u00B0' : '') + '</text>');
      for (var t = x.l.a; t <= x.l.b; t += HR) { var q0 = tz2(t); if (q0 === 0) o.push('<line class="dy" x1="' + X(t).toFixed(1) + '" x2="' + X(t).toFixed(1) + '" y1="' + T0 + '" y2="' + (h - B0) + '"/>'); if (q0 % every === 0 && X(t) < w - R0 + 4) o.push('<text class="ax" x="' + X(t).toFixed(1) + '" y="' + (h - 18) + '" text-anchor="middle">' + (q0 === 0 ? esc(wd(t, 'short')) : clock(t).replace(':00', '')) + '</text>'); }
      if (/temp|chill/.test(id) && lo < 32 && hi > 32) o.push('<line class="fz" x1="' + L0 + '" x2="' + (w - R0) + '" y1="' + Y(32).toFixed(1) + '" y2="' + Y(32).toFixed(1) + '"/><text class="fzt" x="' + (L0 + 10) + '" y="' + (Y(32) - 9).toFixed(1) + '">Freezing</text>');
      var pa = function (P2) { return P2.map(function (p, i) { return (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1); }).join(''); }, E = [];
      if (band) drawBand(o, E, band, x, X, Y, pa); else x.M.forEach(function (m, i) { o.push('<path class="ml' + (DEEP ? '' : ' few') + '" pathLength="1" style="stroke:' + m.c + ';animation-delay:' + (0.1 * i).toFixed(1) + 's" d="' + pa(m.P) + '"/>'); var z = m.P[m.P.length - 1]; if (m.full) E.push({ n: m.n, c: m.c, y: Y(z[1]), v: z[1] }); else o.push('<circle cx="' + X(z[0]).toFixed(1) + '" cy="' + Y(z[1]).toFixed(1) + '" r="7" fill="' + m.c + '"/><text class="end" x="' + X(z[0]).toFixed(1) + '" y="' + (Y(z[1]) - 16).toFixed(1) + '" fill="' + m.c + '" text-anchor="middle">' + m.n + '</text>'); });
      if (x.N) { o.push('<path class="nl" pathLength="1" d="' + pa(x.N) + '"/>'); var nz = x.N[x.N.length - 1]; E.push({ n: 'NWS', c: '#ffd273', y: Y(nz[1]), v: nz[1], b: 1 }); }
      E.sort(function (p, q) { return p.y - q.y; }); var gap = Math.min(DEEP ? 38 : 58, (h - T0 - B0) / Math.max(1, E.length)), y = T0 + 10; E.forEach(function (e) { e.at = Math.max(e.y, y); y = e.at + gap; }); var over = y - gap - (h - B0 + 8); if (over > 0) for (var i = E.length - 1, lim = h - B0 + 8; i >= 0; i--) { E[i].at = Math.min(E[i].at, lim); lim = E[i].at - gap; }
      E.forEach(function (e) { o.push('<path class="tie" d="M' + (w - R0 + 3) + ',' + e.y.toFixed(1) + 'L' + (w - R0 + 24) + ',' + e.at.toFixed(1) + '" style="stroke:' + e.c + '"/><text class="end' + (e.b ? ' nws' : '') + '" x="' + (w - R0 + 32) + '" y="' + (e.at + 10).toFixed(1) + '" fill="' + e.c + '">' + e.n + ' <tspan>' + unit2(id, e.v) + '</tspan></text>'); });
      st.innerHTML = '<div class="mdl2' + (DEEP ? '' : ' plain') + '"><svg viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' + esc(x.D.t + ' by model. ' + sayLines(x)) + '">' + o.join('') + '</svg>' + (band ? bandKey(band) : '') + stamp(NOTE + (x.own ? '  \u00B7  From the models\u2019 own files, six hours at a time' + (x.N ? '. Gold: the NWS forecast' : '') + (id === 'snow' ? '. GFS and Euro snow worked out from water by temperature (Kuchera)' : '') : '  \u00B7  Models via Open-Meteo' + (x.N ? '. Gold: the NWS forecast' : '')) + (x.own ? '' : id === 'snow' ? '. Snow worked out from water by temperature (Kuchera); the GFS is on the maps' : '')) + '</div>';
    }

    /* ════ the days ahead at a point every 1.6 miles: NOAA's blend ════ */
    function lowsNow() { return scene().id === 'cold'; }
    function highsKey() { return lowsNow() ? 'lows' : 'highs'; }
    function highsLoad() {
      if (!onMap()) return Promise.reject(new Error('outside the blend\u2019s area')); var lows = lowsNow();
      return once(highsKey(), 60 * MIN, function (old) { return Promise.all([GRIBF.run('nbm', 108), region(false, 30000)]).then(function (y) {
        var r = y[0], L = y[1], px = glass(oneWide(L)), t = Math.ceil((Date.now() + 4 * HR) / DAY) * DAY + (lows ? 12 * HR : 0), T = []; if (lows && t - DAY > Date.now() + 4 * HR) t -= DAY; while (t - r < 12 * HR) t += DAY; for (var i = 0; i < 4 && t + i * DAY - r <= 108 * HR; i++) T.push(t + i * DAY);
        if (old && old.r === r && old.T[0] === T[0] && old.L.F.H === L.F.H && old.px === px) return old;
        return Promise.all(T.map(function (z) { var h = (z - r) / HR; return rd('nbm', r, h, (lows ? 'TMIN' : 'TMAX') + ':2 m above ground', h - 12 + '-' + h + ' hour ' + (lows ? 'min' : 'max') + ' fcst', L).then(function (v) { return vals(v, toF); }); })).then(function (v) { if (hereOf(L, v[0]) == null) throw new Error('outside the blend\u2019s area'); return inTurn(v, function (o) { return film(L, 'temp', o, px); }).then(function (F) { if (old) spool(old.F); return { r: r, L: L, T: T, v: v, px: px, F: F, lows: lows, h: v.map(function (o) { return hereOf(L, o); }) }; }); }); }); });
    }
    function sayHighs(d) {   // the widest range between the towns of the map, and the day
      var b = null; d.v.forEach(function (v, i) { var lo = null, hi = null, B = d.L.b; towns().forEach(function (c) { if (c[3] < 15 || c[1] < B[1] || c[1] > B[3] || c[2] < B[0] || c[2] > B[2]) return; var x = REGMAP.tvVal(d.L, v, c[1], c[2]); if (x == null) return; if (!lo || x < lo.v) lo = { v: x, at: c[0] }; if (!hi || x > hi.v) hi = { v: x, at: c[0] }; }); if (lo && (!b || hi.v - lo.v > b.g + 1)) b = { g: hi.v - lo.v, lo: lo, hi: hi, i: i }; });
      var W2 = d.h.indexOf(Math.max.apply(null, d.h)), C2 = d.h.indexOf(Math.min.apply(null, d.h)), dn = function (i) { return dayName(d.T[i] - (d.lows ? 0 : 6 * HR)); }, a = d.lows ? 'The coldest morning in ' + city() + ' is ' + dn(C2) + ', ' + deg(d.h[C2]) : 'The warmest day in ' + city() + ' is ' + dn(W2) + ', ' + deg(d.h[W2]);
      return a + (b && b.g >= 6 ? '. ' + cap(dn(b.i)) + ' runs from ' + deg(b.lo.v) + ' at ' + b.lo.at + ' to ' + deg(b.hi.v) + ' at ' + b.hi.at : '');
    }
    function segHighs(st, r) {
      var d = got(highsKey()); if (!d || !d.F) return false; var day = d.T.map(function (t) { return t - (d.lows ? 0 : 6 * HR); }), N = nwsDays(day), by = {}; if (d.lows) periodsAll().forEach(function (p) { if (!p.isDaytime) by[key(Date.parse(p.endTime) - HR)] = tF(p); });
      layout('map'); head(d.lows ? 'The coldest of each morning, close up' : 'The highs ahead, close up', (d.lows ? 'Lows' : 'Highs') + '  \u00B7  NOAA\u2019s National Blend of Models, a point every 1.6 miles, its run of ' + runOf(d.r)); lead(sayHighs(d));
      st.innerHTML = '<div class="mdp-one" style="--ar:' + d.L.F.H / 1000 + '"><div class="mdp-map reg" style="aspect-ratio:1000 / ' + d.L.F.H + '"></div><b class="mdp-clock"></b>' + pin() + '</div>';
      r.innerHTML = '<div class="mdh days"><span class="tv-k">' + esc(city()) + '</span><p class="mdhd"><span></span><b>Blend</b><b>NWS</b></p>' + day.map(function (t, i) { var n = d.lows ? by[key(t)] : N[i].hi; return '<p><span>' + esc(wd(t)) + '</span><b style="color:' + tcol(Math.round(d.h[i])) + '">' + deg(d.h[i]) + '</b><b>' + (n == null ? '\u2013' : deg(n)) + '</b></p>'; }).join('') + '</div>' + stamp(NOTE);
      run2(st, d.F, 4600, function (k) { pinSay(st, deg(d.h[k])); q('.mdp-clock', st).textContent = wd(day[k]); r.querySelectorAll('.mdh p:not(.mdhd)').forEach(function (p, n) { p.classList.toggle('on', n === k); }); });
    }

    /* ════ the jet stream: why the week goes the way it does ════ */
    var JET = [[70, 46, 92, 150], [90, 48, 140, 178], [110, 72, 186, 150], [130, 214, 206, 88], [150, 240, 150, 62], [175, 224, 76, 96]];
    function jetLoad() {
      return once('us-jet', 60 * MIN, function (old) { return Promise.all([runs(), USNOW.base()]).then(function (x) { var R = x[0], r = R.gfs; if (old && old.id === R.id) return old; var g = function (t, w) { return fld('gfs5', r, (t - r) / HR, w); };
        return Promise.all(R.T.map(function (t) { return Promise.all([g(t, 'UGRD:250 mb'), g(t, 'VGRD:250 mb'), g(t, 'HGT:500 mb')]).then(function (f) { return { t: t, w: vals(f[0], function (u, i) { return Math.hypot(u, f[1][i]) * KMH; }), z: smooth(vals(f[2], function (v) { return v / 10; })) }; }); })).then(function (f) { return { id: R.id, r: r, T: R.T, B: x[1], f: f }; }); }); });
    }
    function bend(d) {   // how far the height over the place stands above (a ridge) or below (a trough) that 750 miles to its west and east, evening by evening, in tens of meters
      var la = +currentLat, lo = +currentLon, w = 750 / (69.17 * Math.cos(la * Math.PI / 180)); return d.f.map(function (f) { var a = val(f.z, la, lo - w), b = val(f.z, la, lo + w), h = val(f.z, la, lo); return a == null || b == null || h == null ? null : h - (a + b) / 2; });
    }
    function sayJet(d) {
      if (!onMap()) return 'Where the jet stream runs, evening by evening'; var A = bend(d), hi = A.indexOf(Math.max.apply(null, A)), lo = A.indexOf(Math.min.apply(null, A)), dn = function (i) { return dayName(d.T[i] - HR); }, R1 = 'a ridge (usually milder, quieter weather)', T1 = 'a trough (usually colder, more unsettled)';
      var up = A.filter(function (x) { return x >= 3; }).length, down = A.filter(function (x) { return x <= -3; }).length; if (A.some(function (x) { return x == null; })) return 'Where the jet stream runs, evening by evening';
      if (A[hi] >= 5 && A[lo] <= -5) return hi < lo ? cap(R1) + ' is over ' + city() + ' ' + dn(hi) + '; ' + T1 + ' takes its place by ' + dn(lo) : cap(T1) + ' is over ' + city() + ' ' + dn(lo) + '; ' + R1 + ' takes its place by ' + dn(hi);
      return A[hi] >= 5 ? cap(R1) + (up >= 5 ? ' is over ' + city() + ' most of the week, strongest ' + dn(hi) : ' is over ' + city() + ' around ' + dn(hi)) : A[lo] <= -5 ? cap(T1) + (down >= 5 ? ' is over ' + city() + ' most of the week, deepest ' + dn(lo) : ' passes over ' + city() + ' around ' + dn(lo)) : 'The flow high over ' + city() + ' is nearly straight all week: systems pass quickly, none of them deep';
    }
    function segJet(st, r) {
      var d = got('us-jet'); if (!d) return false; var B = d.B, art = {}, o = onMap() ? d.f.map(function (f) { return val(f.w, +currentLat, +currentLon); }) : null; layout('map'); head('The jet stream', 'Wind six to seven miles up, and the ridges and troughs that steer the weather  \u00B7  GFS run of ' + runOf(d.r)); lead(sayJet(d));
      var vb = shapeOf(st); st.innerHTML = '<div class="mdp-one us" style="--ar:' + (vb[3] / vb[2]).toFixed(4) + '">' + box(B, vb) + '<b class="mdp-clock"></b><div class="mdp-jk">' + key2(JET, ' mph') + '</div></div>'; r.innerHTML = '<div class="mdh days1"><span class="tv-k">' + (o ? 'Overhead at ' + esc(city()) : 'Each evening') + '</span>' + d.T.map(function (t, i) { return '<p><span>' + esc(wd(t - HR)) + '</span><b>' + (o ? Math.round(o[i] / 5) * 5 + '<i>mph</i>' : '') + '</b></p>'; }).join('') + '</div>' + stamp(NOTE);
      play(st, 7, 3000, function (k) { var f = d.f[k], el = q('.mdp-map', st), a = art[k] || (art[k] = lines(B, f.z, 6, 'mdp-z') + me(B)); put(el, shade(B, f.w, JET, null, null, el, vb), a, B, vb); q('.mdp-clock', st).textContent = wd(f.t - HR) + ' evening'; r.querySelectorAll('.mdh p').forEach(function (p, i) { p.classList.toggle('on', i === k); }); });
    }

    /* ════ how sure: the Euro run 51 times ════ */
    function odds() {
      var e = typeof MODX !== 'undefined' && got('ens'); if (!e) return null; var by = byDay(e.t), pc = function (a, p) { var x = (a.length - 1) * p, i = Math.floor(x); return a[i] + ((a[i + 1] == null ? a[i] : a[i + 1]) - a[i]) * (x - i); };
      var N = noons(7).filter(function (n) { var I = by[key(n)]; return I && I.length >= 23; }); if (N.length < 3) return null; var nws = nwsDays(N);
      var days = N.map(function (n, k) { var I = by[key(n)], hi = [], wet = 0, sn = 0, of = 0; e.runs.forEach(function (r) { var T = I.map(function (i) { return r.T[i]; }), P = I.map(function (i) { return r.P[i]; }); if (T.some(function (v) { return v == null; }) || P.some(function (v) { return v == null; })) return; of++; hi.push(Math.max.apply(null, T)); var q = P.reduce(function (a, b) { return a + b; }, 0), s = I.reduce(function (a, i) { return a + (r.S[i] || 0); }, 0); if (q >= WET) wet++; if (q >= WET && s >= SN) sn++; }); if (of < 40) return null;
        hi.sort(function (a, b) { return a - b; }); return { n: n, of: of, lo: pc(hi, 0.1), mid: pc(hi, 0.5), hi: pc(hi, 0.9), wet: wet, snow: sn * 2 > wet, nws: nws[k].hi }; }).filter(Boolean); return days.length >= 3 ? days : null;
    }
    function sayOdds(D) {
      var gap = function (x) { return Math.round(x.hi) - Math.round(x.lo); }, a = D[0], z = D.reduce(function (p, q) { return gap(q) > gap(p) ? q : p; }), w = D.reduce(function (p, q) { return q.wet > p.wet ? q : p; }), t = w.wet >= w.of * 0.9 ? cap(w.snow ? 'snow' : 'rain') + ' ' + dayName(w.n) + ' is in ' + (w.wet === w.of ? 'every run' : w.wet + ' of the ' + w.of + ' runs') : w.wet >= 5 ? cap(w.snow ? 'snow' : 'rain') + ' ' + dayName(w.n) + ' is in only ' + w.wet + ' of the ' + w.of + ' runs' : 'Almost every run stays dry';
      if (w.wet >= w.of * 0.5 && w.wet < w.of * 0.9) t = cap(w.snow ? 'snow' : 'rain') + ' ' + dayName(w.n) + ' is in ' + w.wet + ' of the ' + w.of + ' runs'; return t + '. ' + (gap(z) >= gap(a) + 4 ? cap(dayName(a.n)) + '\u2019s high is settled within ' + deg(Math.max(2, gap(a))) + ', ' + wd(z.n) + '\u2019s only within ' + deg(gap(z)) : 'The highs are about equally settled all week, within ' + deg(Math.max(2, gap(z))));
    }
    function segOddsWeek(st) {
      var D = odds(); if (!D) return false; layout('full'); head('How sure is the model?', city() + '  \u00B7  The Euro run ' + D[0].of + ' times, each from a slightly different start'); lead(sayOdds(D));
      var lo = Math.min.apply(null, D.map(function (d) { return Math.min(d.lo, d.nws == null ? 999 : d.nws); })), hi = Math.max.apply(null, D.map(function (d) { return Math.max(d.hi, d.nws == null ? -999 : d.nws); })), pad = Math.max(3, (hi - lo) * 0.14); lo -= pad; hi += pad; var Y = function (v) { return ((hi - v) / (hi - lo) * 100).toFixed(1); };
      st.innerHTML = '<div class="mdo"><div class="mdo-cols">' + D.map(function (d) { return '<div class="mdo-day"><b>' + esc(wd(d.n, 'short')) + '</b><div class="mdo-plot"><i class="rng" style="top:' + Y(d.hi) + '%;height:' + (Y(d.lo) - Y(d.hi)).toFixed(1) + '%"></i><u style="top:' + Y(d.mid) + '%"></u>' + (d.nws == null ? '' : '<s style="top:' + Y(d.nws) + '%"></s>') + '<em class="hi" style="top:' + Y(d.hi) + '%">' + deg(d.hi) + '</em><em class="lo" style="top:' + Y(d.lo) + '%">' + deg(d.lo) + '</em></div>' +
        '<div class="mdo-wet"><p><i style="height:' + Math.round(d.wet / d.of * 100) + '%" class="' + (d.snow ? 'snow' : '') + '"></i></p><b>' + Math.round(d.wet / d.of * 100) + '%</b><small>' + (d.wet ? d.snow ? 'of runs have snow' : 'of runs have rain' : 'dry in every run') + '</small></div></div>'; }).join('') + '</div><div class="mdp-foot"><span class="mdo-k"><i class="rng"></i>High, the middle 80% of runs</span><span class="mdo-k"><u></u>The middle run</span><span class="mdo-k"><s></s>NWS forecast high</span></div>' + stamp(NOTE + '  \u00B7  Euro ensemble (ECMWF) via Open-Meteo. Rain or snow: 0.05 inch or more in the day') + '</div>';
    }

    /* ════ what changed from run to run ════
       Open-Meteo keeps what each model said about an hour so many days before it. For a day L days off, the run of A days ago is the one L + A days
       before it. */
    function movedLoad() {
      return once('moved', 60 * MIN, function () { var V = ['temperature_2m', 'precipitation'], q = []; V.forEach(function (v) { q.push(v); for (var n = 2; n <= 7; n++) q.push(v + '_previous_day' + n); });
        return js(PR + at(currentLat, currentLon) + '&forecast_days=6&models=gfs_global,ecmwf_ifs&hourly=' + q.join(',')).then(function (j) { return { t: j.hourly.time.map(function (s) { return s * 1000; }), h: j.hourly }; }); });
    }
    function moved() {
      var d = got('moved'); if (!d) return null; var by = byDay(d.t), n0 = noons(1)[0], T0 = key(n0) === key(Date.now()) ? n0 : n0 - DAY, out = [];
      [['gfs_global', 'GFS', 'the GFS'], ['ecmwf_ifs', 'Euro', 'the Euro']].forEach(function (m) { var rows = [];
        for (var L = 1; L <= 4; L++) { var n = T0 + L * DAY, I = by[key(n)]; if (!I || I.length < 23) continue; var c = [3, 2, 1, 0].map(function (A) { var g = function (v) { return d.h[v + (A ? '_previous_day' + (L + A) : '') + '_' + m[0]] || []; }, T = I.map(function (i) { return g('temperature_2m')[i]; }), P = I.map(function (i) { return g('precipitation')[i]; }); return T.some(function (x) { return x == null; }) ? null : { hi: Math.max.apply(null, T), q: P.some(function (x) { return x == null; }) ? null : P.reduce(function (a, b) { return a + b; }, 0) }; });
          if (c[3] && c.filter(Boolean).length >= 3) rows.push({ n: n, c: c, by: Math.round(c[3].hi) - Math.round((c[0] || c[1]).hi), ago: c[0] ? 3 : 2 }); }
        if (rows.length >= 2) out.push({ name: m[1], say: m[2], rows: rows }); });
      return out.length ? out : null;
    }
    function sayMoved(M) {
      var A = []; M.forEach(function (m) { m.rows.forEach(function (r) { A.push({ m: m, r: r }); }); }); var b = A.reduce(function (x, y) { return Math.abs(y.r.by) > Math.abs(x.r.by) ? y : x; }), o = M.filter(function (m) { return m !== b.m; })[0], s = o && o.rows.filter(function (r) { return r.n === b.r.n; })[0];
      if (Math.abs(b.r.by) < 4) return 'Steady: neither model has moved a high by more than ' + deg(Math.max(2, Math.abs(b.r.by))) + ' in three days'; var w = function (r) { return (r.by > 0 ? 'warmed ' : 'cooled ') + wd(r.n) + ' by ' + deg(Math.abs(r.by)); };
      return cap(b.m.say) + ' has ' + w(b.r) + ' in ' + many(b.r.ago) + ' days' + (!s ? '' : s.by * b.r.by > 0 && Math.abs(s.by) >= 3 ? '; ' + o.say + ' has gone the same way, by ' + deg(Math.abs(s.by)) : Math.abs(s.by) < 3 ? '; ' + o.say + ' has hardly moved' : '; ' + o.say + ' has gone the other way, by ' + deg(Math.abs(s.by)));
    }
    function segMoved(st) {
      var M = moved(); if (!M) return false; if (!DEEP) return movedPlain(st, rail(), M); layout('full'); head('How the models have changed', city() + '  \u00B7  Each day\u2019s high, as the runs of the past three days had it'); lead(sayMoved(M));
      st.innerHTML = '<div class="mdm' + (M.length === 1 ? ' one' : '') + '">' + M.map(function (m) { return '<section><h3>' + m.name + '</h3><div class="mdm-row mdm-head"><span></span><span>3 days ago</span><span>2 days ago</span><span>Yesterday</span><span>Now</span><span>Change</span></div>' + m.rows.map(function (r) {
        return '<div class="mdm-row"><b>' + esc(wd(r.n, 'short')) + '</b>' + r.c.map(function (x, i) { return '<span class="' + (i === 3 ? 'now' : '') + '">' + (x ? '<b style="color:' + tcol(Math.round(x.hi)) + '">' + deg(x.hi) + '</b><small>' + (x.q == null ? '' : x.q >= 0.01 ? inches(x.q) + ' in' : 'dry') + '</small>' : '<b>\u2013</b>') + '</span>'; }).join('') + '<span class="by ' + (r.by >= 3 ? 'up' : r.by <= -3 ? 'down' : '') + '">' + (r.by ? (r.by > 0 ? '+' : '\u2212') + deg(Math.abs(r.by)) : 'same') + '</span></div>'; }).join('') + '</section>'; }).join('') + stamp(NOTE + '  \u00B7  Earlier runs kept by Open-Meteo. Under each high, the day\u2019s rain or melted snow') + '</div>';
    }

    /* ════ who has been right here ════ */
    function station() { var x = typeof _nowObs !== 'undefined' && _nowObs && _nowObs.x && String(_nowObs.x.station || ''), m = x && (/\(([A-Z][A-Z0-9]{3})\)\s*$/.exec(x) || /^([A-Z][A-Z0-9]{3})$/.exec(x)); return m ? { id: m[1].charAt(0) === 'K' ? m[1].slice(1) : m[1], name: x === m[1] ? '' : cityName(x.replace(/\s*\([A-Z0-9]{4}\)\s*$/, '')) } : null; }
    var IEM = 'https://mesonet.agron.iastate.edu/api/1/';
    function scoreLoad() {
      var s = station(); if (!s) return Promise.reject(new Error('no station yet'));
      return once('score', 3 * HR, function () { return js(IEM + 'station/' + s.id + '.json').then(function (j) {
        var g = (j.data || []).filter(function (x) { return /ASOS$/.test(x.network); })[0]; if (!g) throw new Error('no daily record for ' + s.id); var d = new Date(), mo = [[d.getUTCFullYear(), d.getUTCMonth() + 1]]; if (d.getUTCDate() < 17) mo.unshift(mo[0][1] === 1 ? [mo[0][0] - 1, 12] : [mo[0][0], mo[0][1] - 1]);
        return Promise.all([withRR(LIST, function (M) { return PR + at(g.latitude, g.longitude) + '&past_days=14&forecast_days=1&hourly=temperature_2m_previous_day1&models=' + M; })].concat(mo.map(function (m) { return js(IEM + 'daily.json?station=' + s.id + '&network=' + encodeURIComponent(g.network) + '&year=' + m[0] + '&month=' + m[1]); }))).then(function (x) {
          var ob = {}; x.slice(1).forEach(function (o) { (o.data || []).forEach(function (r) { if (r.max_tmpf != null && r.min_tmpf != null) ob[r.date] = r; }); }); return { s: s, off: x[0].utc_offset_seconds * 1000, h: x[0].hourly, ob: ob }; }); }); });
    }
    function score() {
      var d = got('score'); if (!d) return null; var by = {}, today = new Date(Date.now() + d.off).toISOString().slice(0, 10); d.h.time.forEach(function (t, i) { var k = new Date(t * 1000 + d.off).toISOString().slice(0, 10); (by[k] || (by[k] = [])).push(i); });
      var D = Object.keys(by).filter(function (k) { return k < today && by[k].length >= 23 && d.ob[k]; }), rows = ALL.map(function (m) { var T = d.h['temperature_2m_previous_day1_' + m[0]] || [], e = [], w = null;
        D.forEach(function (k) { var v = by[k].map(function (i) { return T[i]; }); if (v.some(function (x) { return x == null; })) return; [[Math.max.apply(null, v) - d.ob[k].max_tmpf, 'high'], [Math.min.apply(null, v) - d.ob[k].min_tmpf, 'low']].forEach(function (x) { e.push(x[0]); if (!w || Math.abs(x[0]) > Math.abs(w.v)) w = { v: x[0], k: k, of: x[1] }; }); });
        return e.length < 16 ? null : { m: m, miss: e.reduce(function (a, b) { return a + Math.abs(b); }, 0) / e.length, lean: e.reduce(function (a, b) { return a + b; }, 0) / e.length, w: w, n: e.length / 2 }; }).filter(Boolean).sort(function (a, b) { return a.miss - b.miss; });
      return rows.length >= 3 ? { s: d.s, days: Math.max.apply(null, rows.map(function (r) { return r.n; })), rows: rows } : null;
    }
    function sayScore(x) {
      var R = x.rows, t = function (r) { return r.miss.toFixed(1); }, top = R.filter(function (r) { return t(r) === t(R[0]); }), z = R[R.length - 1], where = x.s.name ? 'at ' + x.s.name : 'here';
      if (z.miss - R[0].miss < 0.4) return 'Little between them ' + where + ' these two weeks: all are off by ' + from(R[0].miss, z.miss, function (v) { return v.toFixed(1); }) + '\u00B0 on average';
      return cap(SAY.list(top.map(function (r) { return r.m[4]; }))) + (top.length === 1 ? ' has' : ' have') + ' been closest ' + where + ' these two weeks, off by ' + t(R[0]) + '\u00B0 on average. ' + cap(z.m[4]) + ' has missed by ' + t(z) + '\u00B0';
    }
    function segScore(st) {
      var x = score(); if (!x) return false; if (!DEEP) return scorePlain(st, x); var top = Math.max.apply(null, x.rows.map(function (r) { return r.miss; })); layout('full'); head('Who has been right here?', 'Each model\u2019s highs and lows, a day ahead, against the thermometer' + (x.s.name ? ' at ' + x.s.name : '') + '  \u00B7  The last ' + x.days + ' days'); lead(sayScore(x));
      st.innerHTML = '<div class="mds"><div class="mds-row mds-head"><span></span><span>Average miss</span><span>Leans</span><span>Biggest miss</span></div>' + x.rows.map(function (r, i) { var L = Math.round(r.lean * 10) / 10; return '<div class="mds-row' + (i ? '' : ' first') + '"><span class="who"><b>' + esc(r.m[1]) + '</b><small>' + esc(r.m[3]) + '</small></span><span class="bar"><i style="width:' + (r.miss / top * 78).toFixed(1) + '%;background:' + r.m[2] + '"></i><b>' + r.miss.toFixed(1) + '\u00B0</b></span><span>' + (Math.abs(L) < 0.5 ? 'neither way' : Math.abs(L).toFixed(1) + '\u00B0 ' + (L > 0 ? 'warm' : 'cold')) + '</span><span>' + esc(deg(Math.abs(r.w.v)) + (r.w.v > 0 ? ' too warm' : ' too cold') + ', ' + new Date(r.w.k + 'T12:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }) + '\u2019s ' + r.w.of) + '</span></div>'; }).join('') +
        stamp('Forecasts made the day before, kept by Open-Meteo; station highs and lows from the Iowa Environmental Mesonet. Temperature only: a model can be good at one thing and poor at another') + '</div>';
    }

    /* ════ v3.226.0: read from across a room ════
       Mike, 29 December 2026: "Some of it is tough to read (8 lines of charts). I want it thorough, timely and easy to read with great info." Seen that day on the
       live channel: nine lines on one chart, a hundred figures in one table, pairs of maps whose town names were 5 to 8 px high on an iPad; and at Truckee, in a
       blizzard, 7, 9 and 52 inches of snow from the same ECMWF on three screens of one round.
       Each screen now says one thing. The bottom line comes first: the official forecast, how far apart the models are, and how new they are. The week and the hours
       show the range of the models and not each of them; a storm, the week's rain and the afternoon they differ are one map at a time, with the figures beside it.
       A storm's figures come from the models' own files on every screen (fourLoad). All that was there before is kept behind "More detail" (DEEP; &detail=1). */
    var COL = {}; ALL.forEach(function (m) { COL[m[1]] = m[2]; }); LN.ice = { v: [], cum: 1, u: ' in', t: 'Freezing rain so far' };
    function reel(d, kind, old) { if (DEEP) return d; var px = glass(oneWide(d.L)); return inTurn(TWO, function (m) { return film(d.L, kind, d[m[0]], px); }).then(function (F) { d.F = F; if (old && old.F) spool(old.F); return d; }); }
    function one2(d, say) { return '<div class="mdp-one plain" style="--ar:' + d.L.F.H / 1000 + '"><div class="mdp-map reg" style="aspect-ratio:1000 / ' + d.L.F.H + '"></div><b class="mdp-clock"></b>' + pin(say) + '</div>'; }
    function pin(say) { return '<div class="mdp-pin"><i></i><span><b>' + esc(city()) + '</b><em>' + (say || '') + '</em></span></div>'; }
    function pinSay(st, t) {   // the place's own figure, on whichever side of it hides the least of what the map says
      var p = q('.mdp-pin', st), e = p && q('em', p), g = p && q('span', p), best = null; if (!e) return; e.innerHTML = t;
      var T = Array.prototype.map.call(st.querySelectorAll('.mdf .regmap-stn text, .mdf .map-shield text'), function (x) { return x.getBoundingClientRect(); }), hit = function () { var a = g.getBoundingClientRect(), n = 0; T.forEach(function (b) { var w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); if (w > 0 && h > 0) n += w * h; }); return n; };
      ['up', 'left', 'down', 'right', 'ul', 'dl', 'ur', 'dr'].some(function (k) { g.className = k; var n = hit(); if (!best || n < best.n - 1) best = { k: k, n: n }; return !n; }); g.className = best.k;
    }
    function agoRun(t) { return clock(t).replace(':00', '') + (key(t) === key(Date.now()) ? '' : key(t) === key(Date.now() - DAY) ? ' yesterday' : ' ' + wd(t, 'short')); }
    function rows2(r, title, L, more) {   // the notes beside one map at a time: a row for each picture, lit with it, and what else there is to say
      r.innerHTML = '<div class="mdr' + (L.length > 5 ? ' many' : '') + '"><span class="tv-k">' + esc(title) + '</span>' + L.map(function (x) { return '<p class="' + (x.nws ? 'nws' : '') + '"' + (x.k == null ? '' : ' data-k="' + x.k + '"') + '><span>' + esc(x.n) + (x.by ? '<small>' + esc(x.by) + '</small>' : '') + '</span><b' + (x.c ? ' style="color:' + x.c + '"' : '') + '>' + x.v + '</b></p>'; }).join('') + (more || []).filter(Boolean).map(function (m) { return '<div class="mdr-n"><span class="tv-k">' + esc(m[0]) + '</span><b>' + m[1] + '</b>' + (m[2] ? '<small>' + esc(m[2]) + '</small>' : '') + '</div>'; }).join('') + '</div>' + stamp(NOTE);
    }
    function lit(r, k) { r.querySelectorAll('.mdr p').forEach(function (p) { p.classList.toggle('on', p.dataset.k === String(k)); }); }

    /* ---- a storm, one model at a time ---- */
    function fourPlain(st, r, d) {
      var f = d.kind === 'snow' ? inS : inQ, w = d.kind === 'snow' ? 'Snow' : d.kind === 'ice' ? 'Freezing rain' : 'Rain and melted snow'; layout('map'); head(cap(many(d.M.length)) + ' models, one storm', w + '  \u00B7  ' + evSpan(d.a, d.b) + (d.cut ? ', the storm\u2019s first three days' : '')); lead(sayFour(d));
      st.innerHTML = one2(d); var O = d.M.map(function (m, i) { return { n: m.m, by: 'Run of ' + agoRun(m.r), v: f(m.h), k: i, h: m.h }; }).sort(function (a, b) { return b.h - a.h; }), top = d.M.reduce(function (a, m) { return m.top && (!a || m.top.v > a.v) ? { v: m.top.v, at: m.top.at, m: m.m } : a; }, null);
      rows2(r, 'At ' + city(), (d.nws == null ? [] : [{ n: 'NWS forecast', v: f(d.nws), nws: 1 }]).concat(O), [top && top.at !== city() && ['The most on these maps', f(top.v), 'Near ' + top.at + ', in the ' + top.m]]);
      run2(st, d.M.map(function (m) { return m.F; }), d.M.length > 3 ? 4600 : 5600, function (k) { q('.mdp-clock', st).textContent = d.M[k].m; pinSay(st, f(d.M[k].h)); lit(r, k); });
    }
    /* ---- the week's rain, and the afternoon they differ: GFS, then Euro, then again ---- */
    function rainPlain(st, r, d) {
      var A = townMost(d.L, d.gfs), E = townMost(d.L, d.ec), h = [hereOf(d.L, d.gfs), hereOf(d.L, d.ec)], T = A && E && (A.v >= E.v ? [A, 'GFS'] : [E, 'Euro']); layout('map'); head('The week\u2019s rain and snow', cap(evWhen(d.a)) + ' to ' + wd(d.z - HR) + ' evening  \u00B7  Rain and melted snow, inches of water'); lead(sayRain(d)); st.innerHTML = one2(d);
      rows2(r, 'At ' + city(), TWO.map(function (m, i) { return { n: m[1], by: 'Run of ' + agoRun(+d.id.split('|')[i]), v: amtOf(h[i]), k: i }; }), [T && ['The most on these maps', inches(T[0].v) + ' in', 'Near ' + T[0].at + ', in the ' + T[1]]]);
      run2(st, d.F, 4600, function (k) { q('.mdp-clock', st).textContent = TWO[k][1]; pinSay(st, amtOf(h[k])); lit(r, k); });
    }
    function tempsPlain(st, r, d) {
      var X = apart(d), N = nwsDays([d.t])[0], h = [hereOf(d.L, d.gfs), hereOf(d.L, d.ec)]; layout('map'); head('Where the two differ most', 'Temperature, ' + wd(d.t) + ' at ' + clock(d.t)); lead(sayTemps(d)); st.innerHTML = one2(d);
      rows2(r, 'At ' + city(), (N.hi == null ? [] : [{ n: 'NWS forecast high', v: deg(N.hi), nws: 1 }]).concat(TWO.map(function (m, i) { return { n: m[1], by: 'Run of ' + agoRun(+d.id.split('|')[i]), v: deg(h[i]), c: tcol(Math.round(h[i])), k: i }; })), [X && ['Furthest apart', X.at, deg(X.g) + ' in the GFS, ' + deg(X.e) + ' in the Euro']]);
      run2(st, d.F, 4600, function (k) { q('.mdp-clock', st).textContent = TWO[k][1]; pinSay(st, deg(h[k])); lit(r, k); });
    }

    /* ---- the week: the official high, the range of the models round it, and the chance of rain or snow ---- */
    function gapOf(x) { return Math.round(x.hi) - Math.round(x.lo); }
    function weekPlain(st, w) {
      var D = w.days, O = odds() || [], lo = 999, hi = -999; D.forEach(function (d, i) { var n = w.nws[i].hi; lo = Math.min(lo, d.lo, n == null ? 999 : n); hi = Math.max(hi, d.hi, n == null ? -999 : n); }); var pad = Math.max(3, (hi - lo) * 0.16); lo -= pad; hi += pad; var Y = function (v) { return ((hi - v) / (hi - lo) * 100).toFixed(1); };
      layout('full'); head('The week, by the models', city() + '  \u00B7  The official high for each day, and where ' + many(w.rows.length) + ' models put it'); lead(sayWeek(w));
      st.innerHTML = '<div class="mdw"><div class="mdw-cols">' + D.map(function (d, i) { var n = w.nws[i], o = O.filter(function (x) { return key(x.n) === key(d.n); })[0], g = gapOf(d), wet, note, sn = n.sn >= 0.1, yh = +Y(d.hi), yl = +Y(d.lo), sq = Math.max(0, 13 - (yl - yh)) / 2;   // the two figures beside a short bar are kept a line apart
        if (sn) { wet = inS(n.sn); note = 'snow, NWS'; } else if (o) { wet = Math.round(o.wet / o.of * 100) + '%'; note = d.snow ? 'chance of snow' : 'chance of rain'; if (!o.wet) { wet = 'Dry'; note = 'in all ' + o.of + ' runs'; } } else { wet = d.wet ? d.wet + ' of ' + d.of : 'Dry'; note = d.wet ? 'models have ' + (d.snow ? 'snow' : 'rain') : 'in every model'; }
        return '<div class="mdw-day"><b class="d">' + esc(wd(d.n, 'short')) + '</b><b class="n" style="color:' + (n.hi == null ? '' : tcol(n.hi)) + '">' + (n.hi == null ? '\u2013' : deg(n.hi)) + '</b><div class="mdo-plot"><i class="rng" style="top:' + Y(d.hi) + '%;height:' + Math.max(1.5, Y(d.lo) - Y(d.hi)).toFixed(1) + '%"></i>' + (n.hi == null ? '' : '<s style="top:' + Y(n.hi) + '%"></s>') + '<em class="hi" style="top:' + (yh - sq).toFixed(1) + '%">' + deg(d.hi) + '</em><em class="lo" style="top:' + (yl + sq).toFixed(1) + '%">' + deg(d.lo) + '</em></div><p class="g ' + (g <= 5 ? 'ok' : g >= 10 ? 'far' : '') + '">' + (g <= 5 ? 'They agree' : g >= 10 ? 'Far apart' : 'Some spread') + '</p><p class="w' + (wet === 'Dry' ? ' dry' : sn || d.snow ? ' snow' : '') + '"><b>' + wet + '</b><small>' + note + '</small></p></div>'; }).join('') + '</div>' +
        '<div class="mdp-foot"><span class="mdo-k"><s></s>NWS forecast high</span><span class="mdo-k"><i class="rng"></i>Where the models put the high</span></div>' + stamp(NOTE + '  \u00B7  Models via Open-Meteo' + (O.length ? '. Chances: the share of the Euro\u2019s ' + O[0].of + ' runs' : '')) + '</div>';
    }

    /* ---- the hours: the range of the models, not each of them ---- */
    function bandOf(x) {
      var F = x.M.filter(function (m) { return m.full; }), n = F[0].P.length, B = [], pc = function (a, p) { var y = (a.length - 1) * p, i = Math.floor(y); return a[i] + ((a[i + 1] == null ? a[i] : a[i + 1]) - a[i]) * (y - i); }, w = null;
      for (var i = 0; i < n; i++) { var Q = F.map(function (m) { return { n: m.n, v: m.P[i][1] }; }).sort(function (a, b) { return a.v - b.v; }), V = Q.map(function (a) { return a.v; }), b = { t: F[0].P[i][0], lo: Q[0], hi: Q[Q.length - 1], a: pc(V, 0.25), z: pc(V, 0.75) }; B.push(b); if (!w || b.hi.v - b.lo.v > w.hi.v - w.lo.v + 0.5) w = b; }
      return { B: B, wide: w, n: F.length };
    }
    function nwsNear(x, t) { var b = null; (x.N || []).forEach(function (p) { if (!b || Math.abs(p[0] - t) < Math.abs(b[0] - t)) b = p; }); return b && Math.abs(b[0] - t) <= 2 * HR ? b[1] : null; }
    function sayBand(x, b) {
      if (!/^temp$/.test(x.l.id)) return sayLines(x); var g = b.wide.hi.v - b.wide.lo.v, n = nwsNear(x, b.wide.t);
      return g < 6 ? 'The models run close together for two days, never more than ' + deg(Math.max(2, g)) + ' apart' : 'The models are furthest apart around ' + evWhen(b.wide.t) + ': ' + deg(b.wide.lo.v) + ' in ' + sayOf(b.wide.lo.n) + ', ' + deg(b.wide.hi.v) + ' in ' + sayOf(b.wide.hi.n) + (n == null ? '' : '. The NWS forecast has ' + deg(n));
    }
    function sayOf(n) { var m = ALL.filter(function (x) { return x[1] === n; })[0]; return m ? m[4] : 'the ' + n; }
    function drawBand(o, E, b, x, X, Y, pa) {
      var B = b.B, area = function (hi, lo) { return pa(B.map(function (p) { return [p.t, hi(p)]; })) + pa(B.slice().reverse().map(function (p) { return [p.t, lo(p)]; })).replace('M', 'L') + 'Z'; }, z = B[B.length - 1], W1 = b.wide, u = function (v) { return unit2(x.l.id, v); };
      o.push('<path class="bo" d="' + area(function (p) { return p.hi.v; }, function (p) { return p.lo.v; }) + '"/><path class="bi" d="' + area(function (p) { return p.z; }, function (p) { return p.a; }) + '"/>');
      E.push({ n: 'Highest', c: '#9cc9ee', y: Y(z.hi.v), v: z.hi.v }, { n: 'Lowest', c: '#9cc9ee', y: Y(z.lo.v), v: z.lo.v });
      if (Math.abs(Y(W1.lo.v) - Y(W1.hi.v)) >= 90 && W1.t > x.l.a + 3 * HR && W1.t < x.l.b - 4 * HR) { var q0 = X(W1.t).toFixed(1); o.push('<line class="wd" x1="' + q0 + '" x2="' + q0 + '" y1="' + Y(W1.hi.v).toFixed(1) + '" y2="' + Y(W1.lo.v).toFixed(1) + '"/>'); [[W1.hi, -16], [W1.lo, 40]].forEach(function (p) { o.push('<text class="wt" text-anchor="middle" x="' + q0 + '" y="' + (Y(p[0].v) + p[1]).toFixed(1) + '">' + p[0].n + ' ' + u(p[0].v) + '</text>'); }); }
    }
    function bandKey(b) { return '<div class="mdp-foot big"><span class="mdo-k"><i class="ln"></i>NWS forecast</span><span class="mdo-k"><i class="bi"></i>Half of the models</span><span class="mdo-k"><i class="bo"></i>All ' + many(b.n) + '</span></div>'; }
    function ownLines() {   // a storm's hours from the models' own files: the same figures as its maps
      var d = got(fourKey()); if (!d || !d.any || !d.T || !d.M[0].c || d.T.length < 3) return null; var ns = 0, N = [], M = d.M.concat(d.part ? [d.part] : []).map(function (m) { return { n: m.m, c: COL[m.m] || '#fff', say: sayOf(m.m), P: m.c.map(function (v, i) { return [d.T[i], v]; }), full: !m.part }; });
      if (d.nws != null && nwsIn(d.kind, d.a, d.b) != null) { N.push([d.a, 0]); hourRows().forEach(function (h) { if (h.t >= d.a - 1 && h.e <= d.b + 1) { ns += d.kind === 'snow' ? h.sn : d.kind === 'ice' ? h.ic : h.q; N.push([h.e, ns]); } }); }
      return { l: { id: d.kind, a: d.a, b: d.b }, D: LN[d.kind], M: M, N: N.length >= 6 ? N : null, own: true };
    }

    /* ---- the day the models have changed their minds on most: two lines, four runs ---- */
    function movedPlain(st, r, M) {
      var A = []; M.forEach(function (m) { m.rows.forEach(function (x) { A.push(x); }); }); var n = A.reduce(function (x, y) { return Math.abs(y.by) > Math.abs(x.by) ? y : x; }).n, R = M.map(function (m) { return { m: m, r: m.rows.filter(function (x) { return x.n === n; })[0] }; }).filter(function (x) { return x.r; }), N = nwsDays([n])[0].hi, V = N == null ? [] : [N]; R.forEach(function (x) { x.r.c.forEach(function (c) { if (c) V.push(c.hi); }); });
      layout('map'); head('How the forecast has moved', cap(wd(n)) + '\u2019s high at ' + city() + ', as each run of the past three days had it'); lead(sayMoved(M));
      var w = Math.max(700, st.clientWidth || 1390), h = Math.max(420, (st.clientHeight || 780) - 16), lo = Math.min.apply(null, V), hi = Math.max.apply(null, V), p = Math.max(3, (hi - lo) * 0.3), T0 = 40, B0 = 80, X = function (i) { return 130 + i * (w - 430) / 3; }, Y = function (v) { return T0 + (hi + p - v) / (hi - lo + 2 * p) * (h - T0 - B0); }, o = [], E = [];
      ['3 days ago', '2 days ago', 'Yesterday', 'Now'].forEach(function (t, i) { o.push('<line class="dy" x1="' + X(i) + '" x2="' + X(i) + '" y1="' + T0 + '" y2="' + (h - B0) + '"/><text class="ax" text-anchor="middle" x="' + X(i) + '" y="' + (h - 26) + '">' + t + '</text>'); });
      var at = R.map(function (x) { return x.r.c.map(function (c) { return c ? Y(c.hi) : null; }); }); R.forEach(function (x, k) { var c = COL[x.m.name] || '#fff', pts = x.r.c.map(function (v, i) { return v ? [X(i), Y(v.hi), v.hi] : null; }).filter(Boolean); o.push('<path class="ml few" pathLength="1" style="stroke:' + c + '" d="' + pts.map(function (v, i) { return (i ? 'L' : 'M') + v[0].toFixed(1) + ',' + v[1].toFixed(1); }).join('') + '"/>');
        x.r.c.forEach(function (v, i) { if (!v) return; var y = at[k][i], z = at[1 - k] && at[1 - k][i], up = z == null ? true : z === y ? k === 0 : y < z; o.push('<circle cx="' + X(i).toFixed(1) + '" cy="' + y.toFixed(1) + '" r="10" fill="' + c + '"/>'); if (i < 3) o.push('<text class="wt" text-anchor="middle" x="' + X(i).toFixed(1) + '" y="' + (y + (up ? -22 : 52)).toFixed(1) + '" style="fill:' + c + '">' + deg(v.hi) + '</text>'); }); E.push({ n: x.m.name, c: c, y: at[k][3], v: x.r.c[3].hi }); });
      if (N != null) E.push({ n: 'NWS', c: '#ffd273', y: Y(N), v: N, b: 1 }); E.sort(function (a, b) { return a.y - b.y; }); var y = 0; E.forEach(function (e) { e.at = Math.max(e.y, y); y = e.at + 58; }); E.forEach(function (e) { if (e.b) o.push('<path fill="#ffd273" d="M' + X(3) + ',' + (e.y - 15) + 'l15,15l-15,15l-15,-15z"/>'); o.push('<path class="tie" style="stroke:' + e.c + '" d="M' + (X(3) + 18) + ',' + e.y.toFixed(1) + 'L' + (X(3) + 48) + ',' + e.at.toFixed(1) + '"/><text class="end" x="' + (X(3) + 58) + '" y="' + (e.at + 14).toFixed(1) + '" fill="' + e.c + '">' + e.n + ' <tspan>' + deg(e.v) + '</tspan></text>'); });
      st.innerHTML = '<div class="mdl2 plain"><svg viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' + esc(sayMoved(M)) + '">' + o.join('') + '</svg></div>';
      var days = {}; M.forEach(function (m) { m.rows.forEach(function (x) { if (x.n !== n) (days[x.n] || (days[x.n] = [])).push([m.name, x.by]); }); });
      r.innerHTML = '<div class="mdr"><span class="tv-k">The other days</span>' + Object.keys(days).sort().map(function (k) { var L = days[k], big = L.filter(function (x) { return Math.abs(x[1]) >= 3; }); return '<p><span>' + esc(wd(+k)) + '<small>' + (big.length ? big.map(function (x) { return x[0] + ' ' + deg(Math.abs(x[1])) + (x[1] > 0 ? ' warmer' : ' colder'); }).join(', ') : 'Within ' + deg(Math.max(1, Math.max.apply(null, L.map(function (x) { return Math.abs(x[1]); })))) + ' all along') + '</small></span><b class="wd2 ' + (big.length ? 'far' : 'ok') + '">' + (big.length ? 'Moved' : 'Steady') + '</b></p>'; }).join('') + '</div>' + stamp(NOTE + '  \u00B7  Earlier runs kept by Open-Meteo');
    }

    /* ---- who has been right: the five closest ---- */
    function scorePlain(st, x) {
      var R = x.rows.slice(0, 5), rest = x.rows.slice(5), top = Math.max.apply(null, R.map(function (r) { return r.miss; })); layout('full'); head('Who has been right here?', 'How far off each model\u2019s highs and lows were, a day ahead' + (x.s.name ? ', at ' + x.s.name : '') + '  \u00B7  The last ' + x.days + ' days'); lead(sayScore(x));
      st.innerHTML = '<div class="mds plain">' + R.map(function (r, i) { var L = Math.round(r.lean * 10) / 10; return '<div class="mds-row' + (i ? '' : ' first') + '"><span class="who"><b>' + esc(r.m[1]) + '</b><small>' + esc(r.m[3]) + '</small></span><span class="bar"><i style="width:' + (r.miss / top * 74).toFixed(1) + '%;background:' + (i ? '#5b87b5' : 'var(--tv-gold, #ffd273)') + '"></i><b>' + r.miss.toFixed(1) + '\u00B0 off</b></span><span>' + (Math.abs(L) < 0.5 ? 'Leans neither way' : 'Leans ' + (L > 0 ? 'warm' : 'cold')) + '</span></div>'; }).join('') +
        stamp((rest.length ? SAY.list(rest.map(function (r) { return r.m[1]; })).replace(/^./, function (c) { return c.toUpperCase(); }) + ': ' + from(rest[0].miss, rest[rest.length - 1].miss, function (v) { return v.toFixed(1); }) + '\u00B0 off  \u00B7  ' : '') + 'Temperature only. Forecasts kept by Open-Meteo; station readings from the Iowa Environmental Mesonet') + '</div>';
    }

    /* ════ v3.227.0: the odds, from fourteen forecasts ════
       NOAA's REFS (REFSO in app.js has the files, and how far round a place a percentage reaches). What leads picks the hazard. Snow and rain: the 24 hours with the most of
       it in the official forecast, one map an amount, from the largest that is likely at the place to the next two, with the whole ladder beside them. Storms, wind and freezing
       rain come an hour at a time: up to three six-hour stretches, one map each, by their likeliest hour. Every figure says how many miles round the place it covers (none, for snow and rain). With
       nothing worth showing (under 10% here and under 30% at any town) the screen is passed over. Free; 1 to 3 MB, snow 5 to 11, once a run. */
    var ODS = { snow: 'heavy snow', rain: 'heavy rain', storm: 'strong storms', wind: 'high wind', ice: 'freezing rain' };
    function refsOf() {
      var s = scene(), f = fourOf(), g = most(outside(), 'gust'), k = s.id === 'severe' ? 'storm' : s.id === 'wind' ? 'wind' : f ? f.kind : null; if (!k) return null;
      return { kind: k, a: Math.max(Date.now(), k === 'storm' || k === 'wind' ? s.a : f.a), b: k === 'storm' || k === 'wind' ? s.b : f.b, amt: k === 'storm' ? 'z50' : k === 'ice' ? 'zr' : k === 'wind' ? (g && g.gust >= 72 ? 'w58' : g && g.gust >= 56 ? 'w46' : 'w35') : '' };
    }
    function refsKey() { var o = refsOf(); return kind1('refs') + '|' + (o ? [o.kind, o.amt, Math.floor(o.a / (6 * HR)), Math.ceil(o.b / (6 * HR))].join() : ''); }
    function refsLen(o, run) { return o.kind === 'snow' && Math.min(o.b, run + 60 * HR) - o.a > 30 * HR ? 48 : 24; }   // a snowstorm longer than a day: two days of it
    function refsWins(run, o) {   // the periods to show: a day or two of a snow or rain storm, up to three stretches of the rest
      var W1 = REFSO.windows(run, o.kind, refsLen(o, run)), lap = function (w) { return Math.min(w.b, o.b) - Math.max(w.a, o.a); }; W1 = W1.filter(function (w) { return lap(w) > 0; }); if (!W1.length) return []; if (o.kind === 'snow') { var full = W1.filter(function (w) { return w.h1 <= 54; }); if (full.length) W1 = full; }   // past hour 54 half of the forecasts have ended
      if (REFSO.K[o.kind].hourly) return W1.slice(0, 3); var best = null; W1.forEach(function (w) { var n = nwsIn(o.kind, Math.max(w.a, Math.floor(Date.now() / HR) * HR), w.b), v = [n == null ? -1 : n, lap(w)]; if (!best || v[0] > best.v[0] + 0.005 || (Math.abs(v[0] - best.v[0]) <= 0.005 && v[1] > best.v[1])) best = { w: w, v: v }; }); return [best.w];
    }
    function refsLoad() {
      var o = refsOf(); if (!o || !onMap()) return Promise.reject(new Error('nothing to give odds of'));
      return once(refsKey(), 20 * MIN, function (old) { var P2 = one1(); return Promise.all([REFSO.run(), REGMAP.tvReady({ mi: P2.mi, H: P2.H })]).then(function (x) {
        var run = x[0], W1 = refsWins(run, o), px = glass(P2.w), key5 = [run, W1.map(function (w) { return w.id; }), P2.H, px].join(); if (!W1.length) throw new Error('the storm is past the sixty hours'); if (old && old.key === key5) return old;
        var L = REGMAP.tvLattice({ mi: P2.mi, H: P2.H }, 22000), K5 = REFSO.K[o.kind], me = { pts: [[+currentLat, +currentLon]] }, none = function () { return null; }; L.F = { mi: P2.mi, H: P2.H };
        var extra = o.kind === 'storm' ? ['spin', 'u75'] : o.kind === 'rain' ? ['flood', 'ffg'] : null, XW = !extra ? [] : extra[0] === 'spin' ? W1 : REFSO.windows(run, 'flood', 6).filter(function (w) { return w.b > o.a && w.a < o.b; });
        return Promise.all([Promise.all(W1.map(function (w) { return REFSO.load(run, o.kind, refsLen(o, run), w, L, o.amt || K5.def); })), Promise.all(XW.map(function (w) { return REFSO.load(run, extra[0], 6, w, me, extra[1]).then(function (z) { return z.v[extra[1]][0]; }, none); }))]).then(function (z) {
          var R = [], d = { key: key5, run: run, kind: o.kind, L: L, w: W1, near: K5.near, n: z[0][z[0].length - 1].n }, row = function (v, w, a) { var t = townMost(L, v); return { v: v, w: w, a: a, h: hereOf(L, v) || 0, top: topOf(v), t: t }; };
          if (K5.hourly) R = W1.map(function (w, i) { return row(z[0][i].v[o.amt], w, o.amt); }); else R = REFSO.amounts(o.kind, refsLen(o, run)).filter(function (a) { return z[0][0].v[a]; }).map(function (a) { return row(z[0][0].v[a], W1[0], a); });
          if (z[0][0].m) { var G5 = REFSO.range(z[0][0].m.map(function (m) { return hereOf(L, m); })); d.g = [G5.lo, G5.mid, G5.hi]; }
          var ok = R.some(function (r) { return r.h >= 10 || (r.t && r.t.v >= 30); }), I = [], k = 0; d.R = R; d.any = ok; if (!ok) return d;
          if (K5.hourly) I = R.map(function (r, i) { return i; }); else { R.forEach(function (r, i) { if (r.h >= 50) k = i; }); I = [k, k + 1, k + 2].filter(function (i) { return R[i] && (i === k || R[i].top >= 10); }); if (I.length < 2 && k) I.unshift(k - 1); d.lo = Math.max(0, Math.min(R.length - 4, I[0] === k ? k - 1 : k - 2)); }
          d.I = I; if (extra && z[1].some(function (v) { return v != null; })) d.x = [extra[0], Math.max.apply(null, z[1].map(function (v) { return v == null ? 0 : v; }))];
          return inTurn(I, function (i) { return film(L, 'odds', R[i].v, px, [(K5.hourly ? 460 : 300) / P2.w * 1000, 100 / P2.w * 1000]); }).then(function (F) { d.F = F; R.forEach(function (r) { r.v = null; }); if (old && old.F) spool(old.F); return d; }); }); }); })
        .then(function (d) { var mine = idOf(refsKey()); Object.keys(C).forEach(function (k) { if (/^refs1?\|/.test(k) && k !== mine && C[k].d) { spool(C[k].d.F); delete C[k]; } }); return d; });
    }
    function stretch(w) { var h = function (t) { return clock(t).replace(':00', '').replace(/^12 AM$/, 'midnight').replace(/^12 PM$/, 'noon'); }; return (key(w.a) === key(Date.now()) ? 'Today' : wd(w.a, 'short')) + ' ' + h(w.a) + ' to ' + h(w.b); }   // "Wed 10 PM to 4 AM"
    function sayPc(v) { var t = REFSO.say(v); return t === '0%' ? 'next to nothing' : t.replace('<', 'under ').replace('>', 'over '); }
    function amtName(kind, a) { return REFSO.K[kind].amt[a][1].replace(/ of (snow|rain or melted snow)/, '').replace(/^half an inch/, '\u00BD inch').replace(/^a quarter inch/, '\u00BC inch'); }   // "12 inches or more"
    function sayRefs(d, nws) {
      var where = d.near ? ' within ' + d.near + ' miles of ' + city() : ' at ' + city(), R = d.R;
      if (REFSO.K[d.kind].hourly) { var b = R.reduce(function (p, q) { return q.h > p.h + 2 ? q : p; }), what = REFSO.K[d.kind].amt[b.a][1]; return 'The chance of ' + what + where + (b.h < 4 ? ': ' + sayPc(b.h) + (b.t ? '; better around ' + b.t.at : '') : ': up to ' + sayPc(b.h) + ', ' + stretch(b.w).replace('Today', 'today')); }
      var i = d.I[d.I.length > 1 && R[d.I[0]].h > 96 && R[d.I[1]].h >= 50 ? 1 : 0], n = R[i + 1]; return 'The chance of ' + amtName(d.kind, R[i].a) + where + ': ' + sayPc(R[i].h) + (n ? '; of ' + amtName(d.kind, n.a).replace(/ (inch|inches) or more$/, '') + ', ' + sayPc(n.h) : '') + (nws == null ? '' : '. The NWS forecast: ' + (d.kind === 'snow' ? inS : inQ)(nws));
    }
    function segRefs(st, r) {
      var d = got(refsKey()); if (!d || !d.any || !d.F) return false; r = r || rail(); var H1 = REFSO.K[d.kind].hourly, R = d.R, w = d.w[0], sp = evSpan(w.a, d.w[d.w.length - 1].b), nws = H1 ? null : nwsIn(d.kind, Math.max(w.a, Math.floor(Date.now() / HR) * HR), w.b), f = d.kind === 'snow' ? inS : inQ;
      layout('map'); head('The odds of ' + ODS[d.kind], (d.near ? 'Within ' + d.near + ' miles' : 'At each spot') + '  \u00B7  ' + sp + '  \u00B7  ' + d.n + ' forecasts'); lead(sayRefs(d, nws)); st.innerHTML = one2(d);
      var L1 = R.map(function (x, i) { return { n: H1 ? stretch(x.w) : cap(amtName(d.kind, x.a)), v: esc(REFSO.say(x.h)), k: i }; }); if (d.lo != null) L1 = L1.slice(d.lo, d.lo + 4); if (nws != null) L1.unshift({ n: 'NWS forecast', v: f(nws), nws: 1 });   // four of the ladder: with the official amount and one note that is what the panel holds on a wide screen
      rows2(r, (d.near ? 'Within ' + d.near + ' miles of ' : 'At ') + city(), L1, [d.g && ['The ' + many(d.n) + ' forecasts', from(d.g[0], d.g[2], function (v) { return inS(v).replace(' in', ''); }) + ' in', 'The middle one ' + inS(d.g[1]) + '; lowest and highest tenth left out'], d.x && [d.x[0] === 'spin' ? 'Rotating storms' : 'Flash-flood rain', REFSO.say(d.x[1]), d.x[0] === 'spin' ? 'Within 25 miles; most make no tornado' : 'Within 25 miles, by ' + evWhen(d.run + 18 * HR)]]);
      var sm = q('.tv-stamp', r); if (sm) sm.textContent = NOTE + (d.g ? '  \u00B7  NOAA\u2019s REFS, run of ' : '  \u00B7  Counted by NOAA (REFS), run of ') + agoRun(d.run) + (H1 ? '. The likeliest hour of each stretch' : '');
      run2(st, d.F, d.F.length > 2 ? 5600 : 7000, function (k) { var x = R[d.I[k]], a = REFSO.K[d.kind].amt[x.a]; q('.mdp-clock', st).textContent = H1 ? stretch(x.w) : a[0].replace('+', ' or more'); pinSay(st, esc(REFSO.say(x.h))); lit(r, d.I[k]); });
    }

    /* ════ the bottom line ════
       The official forecast of the thing that matters most, where each model puts it, whether they agree, and three facts: the chance of rain or snow, the
       least certain day of the week, and how new the runs are. */
    function runsLoad() { return once('us-runs', 10 * MIN, function () { var none = function () { return null; }; return Promise.all([GRIBF.run('hrrr', 18).catch(none), GRIBF.run('nbm', 36).catch(none), GRIBF.run('gfs', 120).catch(none), GRIBF.run('ecmwf', 120).catch(none)]).then(function (r) { return { HRRR: r[0], NBM: r[1], GFS: r[2], Euro: r[3] }; }); }); }
    function ensLoad() { return once('ens', 30 * MIN, function () { return MODX.ensData(false).then(function (d) { if (!d) throw new Error('no ensemble'); return d; }); }); }
    function briefLoad() { var no = function () { return null; }, l = lineOf(), s = scene(), f = fourOf() && onMap(); return Promise.all([runsLoad().catch(no), weekLoad().catch(no), ensLoad().catch(no), f ? fourLoad().catch(no) : null, !LN[l.id].cum && l.id !== 'temp' ? linesLoad().catch(no) : null, f ? spreadFor(s.e).catch(no) : null]); }
    var CLOSE = { snow: [0.3, 0.8, 2], rain: [0.3, 0.8, 0.5], ice: [0.3, 0.8, 0.1] }, NEAR2 = { temp: [4, 8], gust: [10, 20], chill: [6, 12], heat: [4, 8], cape: [500, 1500] };
    function agreeOf(id, lo, hi) { var c = CLOSE[id], g = hi - lo, m = NEAR2[id]; if (c) { g = g / Math.max(c[2], (lo + hi) / 2); m = c; } return g <= m[0] ? 0 : g <= m[1] ? 1 : 2; }
    function brief() {
      var d = got(fourKey()), s = scene(), w = week(), l = lineOf(), b = null, c0 = C[idOf(fourKey())]; if (!d && fourOf() && onMap() && (!c0 || c0.p)) return null;   // a storm whose figures are still on their way is waited for, not passed over for tomorrow's high
      if (d && d.any && d.M.length >= 2) { var f = d.kind === 'snow' ? inS : inQ; b = { id: d.kind, k: (d.kind === 'snow' ? 'Snow' : d.kind === 'ice' ? 'Freezing rain' : 'Rain') + ' at ' + city(), span: evSpan(d.a, d.b), nws: d.nws, f: f, D: d.M.map(function (m) { return { n: m.m, v: m.h, c: COL[m.m] }; }), say: sayFour(d) }; }
      else if (!LN[l.id].cum && l.id !== 'temp') { var x = lines2(); if (x) { var least = l.id === 'chill', top = function (P2) { return P2.reduce(function (p, q) { return (least ? q[1] < p[1] : q[1] > p[1]) ? q : p; })[1]; }; b = { id: l.id, k: ({ gust: 'Strongest gust', chill: 'Lowest wind chill', heat: 'Highest heat index', cape: 'Most fuel for storms' })[l.id] + ' at ' + city(), span: evWhen(x.l.a) + ' to ' + evWhen(x.l.b), nws: x.N ? top(x.N) : null, f: function (v) { return unit2(l.id, v); }, D: x.M.filter(function (m) { return m.full; }).map(function (m) { return { n: m.n, v: top(m.P), c: m.c }; }), say: sayLines(x) }; } }
      if (!b && w) { var c = w.rows.map(function (r) { return r.c[0] && { n: r.c[0].m[1], v: r.c[0].hi, c: r.c[0].m[2] }; }).filter(Boolean); if (c.length >= 3) b = { id: 'temp', k: cap(dayName(w.N[0])) + '\u2019s high at ' + city(), span: wd(w.N[0]), nws: w.nws[0].hi, f: deg, D: c, day: dayName(w.N[0]) }; }
      if (!b) return null; b.D.sort(function (p, q) { return p.v - q.v; }); b.lo = b.D[0]; b.hi = b.D[b.D.length - 1]; b.a = agreeOf(b.id, b.lo.v, b.hi.v);
      if (!b.say) b.say = (b.a === 0 ? 'The models agree on ' : b.a === 1 ? 'The models are a little apart on ' : 'The models disagree on ') + b.day + '\u2019s high: ' + from(b.lo.v, b.hi.v, deg) + (b.nws == null ? '' : '. The NWS forecast: ' + deg(b.nws));
      var C3 = [], O = odds(), e = SPR.d && SPR.d.ens, R = got('us-runs');
      if (CLOSE[b.id] && e && SPR.d.win === (b.id !== 'rain')) { var best = e.odds.filter(function (o) { return o[1] >= 10; }).pop() || e.odds[0]; C3.push(['Chance of ' + best[0] + ' in or more', best[1] + '%', 'The share of the Euro\u2019s ' + e.n + ' runs']); }
      else if (O) { var y = O.reduce(function (p, q) { return q.wet > p.wet ? q : p; }); C3.push(y.wet ? ['Best chance of ' + (y.snow ? 'snow' : 'rain'), cap(wd(y.n)) + ', ' + Math.round(y.wet / y.of * 100) + '%', 'The share of the Euro\u2019s ' + y.of + ' runs'] : ['Rain or snow', 'None', 'All ' + y.of + ' runs of the Euro are dry through ' + wd(O[O.length - 1].n)]); }
      if (w) { var g = w.days.reduce(function (p, q) { return gapOf(q) > gapOf(p) ? q : p; }); C3.push(gapOf(g) <= 5 ? ['The week\u2019s highs', 'Settled', 'The models are within ' + deg(Math.max(2, gapOf(g))) + ' every day'] : ['The least certain day', cap(wd(g.n)), 'Highs from ' + deg(g.lo) + ' to ' + deg(g.hi)]); }
      if (R) { var N1 = ['HRRR', 'NBM', 'GFS', 'Euro'].filter(function (n) { return R[n]; }).sort(function (p, q) { return R[q] - R[p]; }); if (N1.length) C3.push(['Newest run', N1[0] + ', ' + agoRun(R[N1[0]]), N1.slice(1).map(function (n) { return n + ' ' + agoRun(R[n]); }).join('  \u00B7  ')]); }
      b.cards = C3; return b;
    }
    var AGREE = ['They agree', 'Some spread', 'Far apart'];
    function segBrief(st) {
      var b = brief(); if (!b) return false; layout('full'); head('The bottom line', b.k + '  \u00B7  ' + b.span); lead(b.say); var V = b.D.map(function (d) { return d.v; }).concat(b.nws == null ? [] : [b.nws]), lo = Math.min.apply(null, V), hi = Math.max.apply(null, V), up = $('tvEl').classList.contains('upright'), w = up ? 1040 : 1120, h = 300, pd = Math.max((hi - lo) * 0.08, 1e-6), X = function (v) { return hi === lo ? w / 2 : 130 + (v - lo + pd) / (hi - lo + 2 * pd) * (w - 260); }, o = [], y = 150, few = b.D.length <= 4;
      o.push('<line class="ln" x1="60" x2="' + (w - 60) + '" y1="' + y + '" y2="' + y + '"/><line class="rg" x1="' + X(b.lo.v).toFixed(1) + '" x2="' + X(b.hi.v).toFixed(1) + '" y1="' + y + '" y2="' + y + '"/>');
      b.D.forEach(function (d) { o.push('<circle cx="' + X(d.v).toFixed(1) + '" cy="' + y + '" r="15" fill="' + d.c + '"/>'); });
      if (b.nws != null) { var q0 = X(b.nws); o.push('<path class="nw" d="M' + q0.toFixed(1) + ',' + (y - 24) + 'l24,24l-24,24l-24,-24z"/><text class="nt" x="' + q0.toFixed(1) + '" y="' + (y - 46) + '" text-anchor="middle">NWS ' + String(b.f(b.nws)).replace(/<[^>]+>/g, '') + '</text>'); }
      var T = (few ? b.D : [b.lo, b.hi]).map(function (d) { return { d: d, x: X(d.v) }; }), gap = few ? 235 : 300, k; for (k = 1; k < T.length; k++) T[k].x = Math.max(T[k].x, T[k - 1].x + gap); var over = T[T.length - 1].x - (w - 100); if (over > 0) { T[T.length - 1].x -= over; for (k = T.length - 2; k >= 0; k--) T[k].x = Math.min(T[k].x, T[k + 1].x - gap); }
      T.forEach(function (t) { o.push('<path class="tie" d="M' + X(t.d.v).toFixed(1) + ',' + (y + 20) + 'L' + t.x.toFixed(1) + ',' + (y + 48) + '"/><text class="mn" x="' + t.x.toFixed(1) + '" y="' + (y + 84) + '" text-anchor="middle">' + t.d.n + '</text><text class="mv" x="' + t.x.toFixed(1) + '" y="' + (y + 134) + '" text-anchor="middle">' + String(b.f(t.d.v)).replace(/<[^>]+>/g, '') + '</text>'); });
      st.innerHTML = '<div class="mdb"><div class="mdb-top"><section class="nws"><span class="tv-k">NWS forecast</span><b>' + (b.nws == null ? '\u2013' : b.f(b.nws)) + '</b><small>' + esc(b.nws == null ? 'No amount for all of it yet' : b.k) + '</small></section><section class="rng"><header><span class="tv-k">Where ' + many(b.D.length) + ' models put it</span><em class="a' + b.a + '">' + AGREE[b.a] + '</em></header><svg viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' + esc(b.D.map(function (d) { return d.n + ' ' + b.f(d.v); }).join(', ')) + '">' + o.join('') + '</svg></section></div><div class="mdb-c">' + b.cards.map(function (c) { return '<section><span class="tv-k">' + esc(c[0]) + '</span><b>' + esc(c[1]) + '</b><small>' + esc(c[2]) + '</small></section>'; }).join('') + '</div>' + stamp(NOTE) + '</div>';
    }

    /* ════ the rundown ════ */
    function has(load, ok) { return function () { return load().then(function () { return !ok || !!ok(); }, function () { return false; }); }; }
    var SEG = [
      { id: 'mdl-brief', title: 'The bottom line', voice: 'models', show: segBrief, len: 20, prep: has(briefLoad, brief), why: function () { return 'Whether the models agree, and how new they are'; } },
      { id: 'mdl-week', title: 'What the models say', voice: 'models', show: segWeekly, len: 22, prep: has(function () { return Promise.all([weekLoad(), ensLoad().catch(function () { return null; })]); }, week), why: function () { return DEEP ? 'The week, model by model, under the official forecast' : 'How settled each day of the week is'; } },
      { id: 'mdl-duel', title: 'The big picture, by two models', voice: 'national', show: segDuel, len: 24, prep: has(mapsLoad), why: function () { return 'Where each model has the country\u2019s storms'; } },
      { id: 'mdl-rain', title: 'The week\u2019s rain and snow', voice: 'rainOdds', show: segRain, len: 20, prep: has(rainLoad, rainWorth), why: function () { return 'How much each has for ' + city() + ' and the towns around it'; } },
      { id: 'mdl-snow', title: 'Snow in the next two days', voice: 'snow', show: segSnow, len: 18, prep: has(snowLoad, snowWorthIt), when: function () { return onMap(); }, why: function () { return 'Snow is in NOAA\u2019s most detailed model'; } },
      { id: 'mdl-hrrr', title: 'Close up', voice: '', show: segClose(0), len: 24, prep: has(function () { return closeLoad(0); }, closeOk(0)), when: function () { return onMap() && !!scene().els[0]; }, why: function () { return closeWhy(0); } },
      { id: 'mdl-near', title: 'Close up', voice: '', show: segClose(1), len: 22, prep: has(function () { return closeLoad(1); }, closeOk(1)), when: function () { return onMap() && !!scene().els[1]; }, why: function () { return closeWhy(1); } },
      { id: 'mdl-four', title: 'One storm, model by model', voice: 'models', show: segFour, len: function () { var d = got(fourKey()); return !DEEP && d && d.M && d.M.length > 4 ? 25 : 22; }, prep: has(fourLoad, function () { var d = got(fourKey()); return !!d && d.any; }), when: function () { return onMap() && !!fourOf(); }, why: function () { return 'The same storm in NOAA\u2019s detailed models and the two world models'; } },
      { id: 'mdl-refs', title: 'The odds', voice: '', show: segRefs, len: 22, prep: has(refsLoad, function () { var d = got(refsKey()); return !!(d && d.any && d.F); }), when: function () { return onMap() && !!refsOf(); }, why: function () { return 'How many of NOAA\u2019s detailed forecasts have it'; } },   // v3.227.0
      { id: 'mdl-lines', title: 'Hour by hour, by model', voice: 'guidance', show: segLines, len: 20, prep: has(linesLoad, lines2), why: function () { var id = lineOf().id; return id === 'temp' ? 'Each model at ' + city() + ', hour by hour' : 'What matters most here now, model by model: ' + LN[id].t.replace(/ so far$/, '').toLowerCase(); } },
      { id: 'mdl-highs', title: 'The highs ahead, close up', voice: '', show: segHighs, len: 20, prep: has(highsLoad, function () { var d = got(highsKey()); return !!(d && d.F); }), when: function () { return onMap(); }, why: function () { return 'The sharpest model there is for the days ahead, a point every 1.6 miles'; } },
      { id: 'mdl-jet', title: 'The jet stream', voice: '', show: segJet, len: 22, prep: has(jetLoad), why: function () { return 'What steers the week\u2019s weather'; } },
      { id: 'mdl-temps', title: 'Where the two differ most', voice: 'guidance', show: segTemps, len: 20, prep: has(tempsLoad), why: function () { return 'The afternoon the two models disagree on most around here'; } },
      { id: 'mdl-odds', title: 'How sure is the model?', voice: 'confidence', show: segOddsWeek, len: 20, prep: has(ensLoad, function () { return !!odds() && (DEEP || !week()); }), why: function () { return 'One model run 51 times shows what is settled and what is not'; } },
      { id: 'mdl-moved', title: 'How the models have changed', voice: 'changes', show: segMoved, len: 18, prep: has(movedLoad, moved), why: function () { return 'A model that holds steady from run to run is easier to trust'; } },
      { id: 'mdl-score', title: 'Who has been right here?', voice: '', show: segScore, len: 20, prep: has(scoreLoad, score), when: function () { return !!station(); }, why: function () { return 'Two weeks of the models against the thermometer'; } }];
    function seg(id) { return SEG.filter(function (s) { return s.id === id; })[0] || null; }
    function closeWhy(i) { var s = scene(), x = s.els[i], E = x && EL[x.el]; return !E ? '' : x.of === s.id || s.id === 'quiet' ? x.el === 'temp' && s.id === 'swing' ? 'A sharp change of temperature is in the forecast' : E.why : TOPICS[x.of] + (x.of === 'quiet' ? '' : ' too') === '' ? E.why : TOPICS[x.of] ? cap(TOPICS[x.of].replace(/^The /, '')) + ' is in the forecast too' : E.why; }
    /* ---- the order, by what leads ----
       A storm within two days, or any other hazard, opens the channel with an act of its own; a storm further off opens with what the models make of it
       and leaves the close-ups for later; a quiet spell runs as the channel first did. From the second time round, half of the lesser screens sit out each pass. */
    /* the bottom line opens the round; when its figures are still on their way as the round begins (a storm's take 10 to 40 seconds to read), it comes second. Settled once a round, so it is neither passed over nor aired twice */
    var BP = { k: '', at: 0 };
    function briefAt() { var k = [S.cycle || 0, placeKey(), scene().id, DEEP].join('|'); if (BP.k !== k) BP = { k: k, at: brief() ? 0 : 1 }; return BP.at; }
    var LESSER = ['mdl-temps', 'mdl-score', 'mdl-jet', 'mdl-moved', 'mdl-highs', 'mdl-duel'];
    function plan() {
      var s = scene(), id = s.id, wet = /^(snow|ice|mix|rain)$/.test(id), P1, sure = ['msure', ['mdl-odds', 'mdl-moved', 'mdl-score']], last = ['mfc', ['forecaster', 'forecast']];
      if (id === 'quiet') P1 = [['mhere', ['mdl-week', 'mdl-lines', 'models']], ['mmap', ['mdl-hrrr', 'mdl-near', 'mdl-highs', 'mdl-rain', 'mdl-snow', 'future', 'mdl-temps', 'mdl-jet', 'mdl-duel']]];
      else if (id === 'ahead') P1 = [['mlead', ['models', 'mdl-four', 'mdl-refs', 'mdl-lines']], ['mhere', ['mdl-week']], ['mmap', ['mdl-duel', 'mdl-jet', 'mdl-rain', 'mdl-snow', 'future', 'mdl-hrrr', 'mdl-near', 'mdl-highs', 'mdl-temps']]];
      else if (wet) P1 = [['mlead', ['models', 'mdl-hrrr', 'mdl-four', 'mdl-refs', 'mdl-lines', 'future']], ['mhere', ['mdl-week']], ['mmap', ['mdl-near', 'mdl-snow', 'mdl-rain', 'mdl-duel', 'mdl-jet', 'mdl-highs', 'mdl-temps']]];
      else if (id === 'severe') P1 = [['mlead', ['mdl-hrrr', 'mdl-refs', 'mdl-near', 'future', 'mdl-lines']], ['mhere', ['mdl-week', 'models']], ['mmap', ['mdl-four', 'mdl-duel', 'mdl-jet', 'mdl-rain', 'mdl-highs', 'mdl-temps']]];
      else P1 = [['mlead', ['mdl-hrrr', 'mdl-lines', 'mdl-near'].concat(id === 'wind' ? ['mdl-refs'] : [])], ['mhere', ['mdl-week', 'models']], ['mmap', ['mdl-four', 'future'].concat(id === 'wind' ? [] : ['mdl-refs'], id === 'cold' || id === 'heat' ? ['mdl-highs'] : [], ['mdl-snow', 'mdl-rain', 'mdl-jet', 'mdl-duel'], id === 'cold' || id === 'heat' ? [] : ['mdl-highs'], ['mdl-temps'])]];
      P1[0][1].splice(briefAt(), 0, 'mdl-brief'); if (!DEEP) P1.forEach(function (a) { if (onMap()) a[1] = a[1].filter(function (x) { return x !== 'models'; }); });   // v3.226.0: its totals are the storm's own maps and the bottom line now; where there are no such maps (Alaska, Hawaii) it stays
      return P1.concat([sure, last]);
    }
    function list() {
      if (CFG.demo) return [byId('forecaster'), byId('forecast')]; ACT_NAME.mlead = scene().name || 'The models here'; var cyc = S.cycle || 0, out = [];
      plan().forEach(function (a) { a[1].forEach(function (id) { var k = LESSER.indexOf(id); if (cyc >= 1 && k >= 0 && k % 2 === cyc % 2 && !CFG.seg && !CFG.fast) return; var g = seg(id) || byId(id); if (g) out.push(g); }); }); return out;
    }
    var opened = null;
    function turned() { var s = scene(), was = opened; opened = s.id; return was !== null && was !== s.id && s.id !== 'quiet' && s.id !== 'ahead'; }   // whether another hazard has come to lead since the last screen was chosen
    function act(id) { var a = plan().filter(function (x) { return x[1].indexOf(id) >= 0; })[0]; return a ? a[0] : 'mfc'; }
    function why(id) { return id === 'forecaster' ? 'What the forecasters make of the models' : id === 'forecast' ? 'The official forecast, after the models have had their say' : ''; }
    function load() { [briefLoad, linesLoad, function () { return closeLoad(0); }].forEach(function (f) { f().catch(function () { /* said in the console */ }); }); }   // the first two screens' figures, asked for on coming to the channel
    return { deep: deep, list: list, seg: seg, act: act, why: why, load: load, plan: plan, scene: scene, turned: turned, _C: C, _t: { closeSay: function (k, d) { return EL[k].say(d); }, brief: brief, bandOf: bandOf, sayBand: sayBand, ownLines: ownLines, nwsIn: nwsIn, agreeOf: agreeOf, EL: EL, closeKey: closeKey, fourOf: fourOf, fourKey: fourKey, refsOf: refsOf, refsKey: refsKey, refsLoad: refsLoad, sayRefs: sayRefs, sayFour: sayFour, lines: lines2, lineOf: lineOf, sayLines: sayLines, sayHighs: sayHighs, sayJet: sayJet, bend: bend, twice: twice2, force: function (t) { FORCED = t || ''; SC = null; }, week: week, sayWeek: sayWeek, sayDuel: sayDuel, sayRain: sayRain, sayTemps: sayTemps, odds: odds, sayOdds: sayOdds, moved: moved, sayMoved: sayMoved, score: score, sayScore: sayScore, alike: alike, centres: centres, val: val, LA: LA, LQ: LQ, MI: MI, station: station } };
  })();

  /* ════ start ════ */
  /* ════ v3.189.0: one engine ════
     TV's rundown is the one account of the weather at a place: what leads, which screens, in what order, in what words. Three things
     now read it, in place of each working the day out again for itself:
       - SHOW.data(): the show as data (the opening, and each screen's name, reason, length and words), for anything that wants it;
       - the page edition (PAGE): every screen of the round on one page to scroll, read or print. Each is a still of the screen itself as
         TV drew it, with its words under it where it has them. "Read as a page" in the controls, or &page=1 in the link;
       - the take (TAKE; &take=1, or &take=open,now,forecast for those screens): one round with nothing on the glass but the programme,
         the ident at each end, and a log of what was on when with the words for each, so a film of it can be cut and voiced.
         tools/take.cjs films one.
     None of them changes what TV airs, and none runs under a tornado warning. */
  var SHOW = (function () {
    function said(id) { return TITLES[/^visit-/.test(id) ? 'visit' : id] || ''; }
    function words(id) { try { return script(id) || ''; } catch (e) { return ''; } }
    function secs(s) { var n = typeof s.len === 'function' ? s.len() : s.len; return Math.round(+n || 0); }
    function screen(s) { var why = ''; try { why = whyOf(s) || ''; } catch (e) { why = ''; } return { id: s.id, title: s.title, announced: said(s.id), why: why, seconds: secs(s), words: words(s.id) }; }
    function data() {
      var st = null, m = CFG.mode === 'pro' ? 'local' : CFG.mode, ch = CHANNELS.filter(function (x) { return x[0] === m; })[0]; try { st = story(); } catch (e) { st = null; }
      return { v: 1, made: new Date().toISOString(), place: city(), channel: ch ? ch[1] : '', mode: CFG.mode,
        opening: st ? { headline: st.h || '', line: st.note || '', periods: (st.pts || []).map(function (x) { return { name: x.k, temp: x.t, high: !!x.hi, sky: x.v }; }) } : null,
        screens: rundown().map(screen) };
    }
    return { data: data, screen: screen, words: words };
  })();
  var TAKE = (function () {
    var raw = P.get('take') || '', on = !!raw && raw !== '0', ids = on && raw !== '1' ? raw.split(',').filter(Boolean) : null, t0 = 0, log = [], state = on ? 'waiting' : '';
    function r1(ms) { return Math.round(ms / 100) / 10; }
    function flag() { if (on) document.documentElement.setAttribute('data-tv-take', state); }
    function shut(now) { var l = log[log.length - 1]; if (l && l.seconds == null) l.seconds = r1(now - t0 - l.at * 1000); }
    function roll() { if (!on || t0) return false; t0 = Date.now(); state = 'rolling'; flag(); return true; }   // true the once, as the film starts
    function mark(seg) { if (!on || !t0 || state !== 'rolling') return; var now = Date.now(); shut(now); var x = SHOW.screen(seg); x.at = r1(now - t0); x.seconds = null; x.onScreen = (q('#tvEl .tv-h') || {}).textContent || seg.title; log.push(x); }
    function end() {
      if (!on || state === 'done' || state === 'ending') return; var now = Date.now(); shut(now); state = 'ending'; flag();
      S.paused = true; clearTimeout(S.timer); VOICE.stop(); hideNext();
      var card = !CFG.fast && IDENT.hold();   // the station's mark stays up as the last picture
      setTimeout(function () { state = 'done'; flag(); }, card ? 3000 : 150);
    }
    flag();
    function again() { if (!on) return; t0 = 0; log = []; state = 'waiting'; flag(); IDENT.cut(); S.paused = false; S.prev = null; S.i = -1; }   // the next screen put on air starts a new take
    return { on: on, ids: ids, roll: roll, mark: mark, end: end, again: again, live: function () { return on && state !== 'done' && state !== 'ending'; }, state: function () { return state; },
      log: function () { return { v: 1, place: city(), mode: CFG.mode, began: t0 ? new Date(t0).toISOString() : '', seconds: log.reduce(function (a, x) { return a + (x.seconds || 0); }, 0) ? r1(log.reduce(function (a, x) { return Math.max(a, (x.at + (x.seconds || 0)) * 1000); }, 0)) : 0, screens: log.slice() }; } };
  })();
  var PAGE = (function () {
    var G = { el: null, busy: false, seq: 0, n: 0, was: false, back: null, watch: 0, made: 0 };
    var OFF = ['.tv-tick', '.tv-wipe', '.tv-ident', '.tv-ctl', '.tv-says', '.tv-tap', '.tv-next', '.tv-moment', '.tv-crawl', '.tv-modes', '.tv-demo', '.tv-places', 'iframe', 'video', 'audio'];
    function still() {   // the frame as it stands, as a picture made of the same parts: nothing in it runs, loads or can be pressed
      var tv = $('tvEl'), c = q('#tvEl .tv-c'), w = parseFloat(c.style.width) || W, h = parseFloat(c.style.height) || H, tick = q('#tvEl .tv-tick'), foot = tick ? tick.offsetHeight : 0;
      var copy = c.cloneNode(true), a = c.querySelectorAll('canvas'), b = copy.querySelectorAll('canvas'), n = ++G.n, i;
      for (i = 0; i < a.length && i < b.length; i++) { try { b[i].width = a[i].width; b[i].height = a[i].height; b[i].getContext('2d').drawImage(a[i], 0, 0); } catch (e) { /* a picture that cannot be copied is left blank */ } }
      OFF.forEach(function (sel) { [].forEach.call(copy.querySelectorAll(sel), function (e) { e.remove(); }); });
      /* A still keeps its own gradients and clips: inside its drawings their names are made its own, so one still's sky is not drawn with
         another's. The names of the map cards themselves are left alone: tv.css sizes those cards by name. */
      var ids = {}; [].forEach.call(copy.querySelectorAll('svg [id]'), function (e) { var nid = e.id + '-p' + n; ids[e.id] = nid; e.id = nid; });
      if (Object.keys(ids).length) [].forEach.call(copy.querySelectorAll('*'), function (e) { for (var k = 0; k < e.attributes.length; k++) { var at = e.attributes[k], v = at.value; if (v.indexOf('#') < 0 || at.name === 'id') continue;
        var nv = v.replace(/#([A-Za-z][\w:.-]*)/g, function (m, id) { return ids[id] ? '#' + ids[id] : m; }); if (nv !== v) e.setAttribute(at.name, nv); } });
      [].forEach.call(copy.querySelectorAll('button, a, [tabindex]'), function (e) { e.setAttribute('tabindex', '-1'); });
      var box = document.createElement('div'); box.className = tv.className.replace(/\btake\b/g, '').trim() + ' tvp-frame';
      ['data-mood', 'data-seg'].forEach(function (k) { if (tv.hasAttribute(k)) box.setAttribute(k, tv.getAttribute(k)); });
      box.style.cssText = 'position:relative;inset:auto;z-index:auto;padding:0;width:100%;aspect-ratio:' + w + ' / ' + (h - foot) + ';';
      copy.style.cssText = 'position:absolute;left:0;top:0;width:' + w + 'px;height:' + h + 'px;transform-origin:0 0;'; box._w = w; box.appendChild(copy); return box;
    }
    function size() { if (!G.el) return; [].forEach.call(G.el.querySelectorAll('.tvp-frame'), function (b) { var c = b.firstElementChild; if (c && b._w) c.style.transform = 'scale(' + (b.clientWidth / b._w).toFixed(5) + ')'; }); }
    function airOne(seg, list) {   // one screen put up and left to settle; false when it has nothing to show
      return new Promise(function (res) {
        var my = ++S.seq, t0 = Date.now(); clearTimeout(S.timer); IDENT.cut(); VOICE.stop(); S.dur = 0;
        var run = function () { if (my !== S.seq) { res(false); return; } airSeg(seg, list, my); (function poll() {
          if (my !== S.seq) { res(false); return; } var st = stage(), wait = Date.now() - t0;
          if (S.cur === seg && S.dur > 0 && st && !st.classList.contains('out')) { settle(st, my, res); return; }
          if (wait > 18000) { res(false); return; } setTimeout(poll, 120); })(); };
        if (seg.prep) { var pe = prepOf(seg); if (!pe.done) { pe.p.then(function () { if (pe.ok === false) res(false); else run(); }); return; } if (pe.ok === false) { res(false); return; } }
        run();
      });
    }
    /* A screen is ready for its still when its maps have drawn: nothing on it is marked as loading and every large canvas has a picture.
       A map is given nine seconds; one that has not drawn by then is taken as it stands. A screen of words needs only its words up. */
    function painted(st) {
      if (st.querySelector('.is-loading')) return false;
      return [].every.call(st.querySelectorAll('canvas'), function (c) {
        if (c.width * c.height < 120000 || !c.offsetParent) return true;
        try { var x = c.getContext('2d'); if (!x) return true; var hit = 0; for (var i = 1; i < 6; i++) for (var j = 1; j < 6; j++) if (x.getImageData(Math.floor(c.width * i / 6), Math.floor(c.height * j / 6), 1, 1).data[3] > 0) hit++; return hit >= 3; } catch (e) { return true; }
      });
    }
    function settle(st, my, res) {
      var map = !!st.querySelector('canvas, .regmap-stage, .hr-stage, .hm-world'), t0 = Date.now(), least = CFG.fast ? 250 : map ? 1500 : S.cur && S.cur.id === 'open' ? 1800 : 1100;   /* the opening can hold its words a second and a half for the writer */
      (function wait() { if (my !== S.seq) { res(false); return; } var w = Date.now() - t0; if (w >= least && (!map || CFG.fast || w > 9000 || painted(st))) { setTimeout(function () { res(my === S.seq); }, map && !CFG.fast ? 500 : 0); return; } setTimeout(wait, 200); })();
    }
    function card(seg, k) {
      var li = document.createElement('li'); li.className = 'tvp-card'; li.setAttribute('data-id', seg.id);
      var why = ''; try { why = whyOf(seg) || ''; } catch (e) { why = ''; } var w = SHOW.words(seg.id), onScreen = (q('#tvEl .tv-h') || {}).textContent || seg.title;
      li.innerHTML = '<h2><b>' + k + '</b><span>' + esc(onScreen) + '</span>' + (why ? '<i>' + esc(why) + '</i>' : '') + '</h2>'; li.appendChild(still());
      if (w) { var pw = document.createElement('p'); pw.className = 'tvp-words'; pw.innerHTML = '<b>In words</b>' + esc(w); li.appendChild(pw); }
      return li;
    }
    function msg(t) { var m = G.el && G.el.querySelector('.tvp-msg'); if (m) m.textContent = t; }
    function open() {
      if (G.el || !S.on || !S.cur || TORN.take() || TAKE.on) return Promise.resolve(0);
      var my = ++G.seq, list = rundown().filter(function (s) { return s && !s.rights && s !== TORNADO && s !== ALERT && s !== BULLETIN; }); if (!list.length) return Promise.resolve(0);
      G.was = S.paused; G.back = S.prev; G.busy = true; G.n = 0; pause(true); hideCtl();
      var el = G.el = document.createElement('div'); el.className = 'tvp'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Terminal TV, the page edition'); el.tabIndex = -1;
      el.innerHTML = '<header class="tvp-top"><div class="tvp-mark">Terminal <b><span>TV</span></b></div><div class="tvp-t"><h1>The page edition</h1><p>' + esc(IDENT.name()) + ' \u00B7 as of ' + esc(clock(Date.now())) + '</p></div>' +
        '<div class="tvp-do"><button type="button" data-tvp="print">Print or save</button><button type="button" data-tvp="back">Back to TV</button></div></header>' +
        '<p class="tvp-msg" role="status"></p><ol class="tvp-list"></ol><p class="tvp-foot">Each picture is the screen as Terminal TV drew it at the time above. Maps are stills; cameras are left out. TV carries on from where it was when you go back.</p>';
      el.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-tvp]'); if (!b) return; if (b.dataset.tvp === 'back') close(false); else if (b.dataset.tvp === 'print' && !G.busy) window.print(); });
      el.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(false); });
      document.body.appendChild(el); document.documentElement.classList.add('tvpage'); try { el.focus({ preventScroll: true }); } catch (e) { /* no focus to give */ }
      window.addEventListener('resize', size);
      var seenUrgent = S.alerts.filter(urgent).length;
      G.watch = setInterval(function () { if (TORN.take() || S.alerts.filter(urgent).length > seenUrgent) close(false); }, 3000);   // a new warning has TV back on at once
      var ol = el.querySelector('.tvp-list'), k = 0, done = 0;
      var step = function () {
        if (my !== G.seq || !G.el) return Promise.resolve(done);
        if (TORN.take()) { close(false); return Promise.resolve(done); }
        if (k >= list.length) { G.busy = false; G.made = Date.now(); msg(done + (done === 1 ? ' screen' : ' screens') + ', top to bottom in the order TV airs them.'); el.classList.add('ready'); return Promise.resolve(done); }
        var seg = list[k++]; msg('Putting the page together: ' + k + ' of ' + list.length);
        return airOne(seg, list).then(function (ok) { if (my !== G.seq || !G.el) return done; if (ok) { ol.appendChild(card(seg, ++done)); size(); } return step(); });
      };
      return step();
    }
    function close(taken) {   // taken: something else is about to put a screen on (a break-in), so TV is only let go of
      if (!G.el) return; var el = G.el; G.el = null; G.seq++; G.busy = false; clearInterval(G.watch); window.removeEventListener('resize', size); el.remove(); document.documentElement.classList.remove('tvpage');
      if (G.back) S.prev = G.back;
      if (!G.was && S.on) { pause(false); if (!taken) go(1); }
    }
    return { open: open, close: function (taken) { close(taken === true); }, up: function () { return !!G.el; }, busy: function () { return G.busy; } };
  })();
  function hideCtl() { var c = q('#tvEl .tv-ctl'); if (c) c.classList.remove('on'); }
  function start() {
    if (S.on) return; S.on = true;
    document.documentElement.classList.add('tvmode'); document.documentElement.classList.remove('landing');
    if (!document.querySelector('link[data-tvfont]')) { var f = document.createElement('link'); f.rel = 'stylesheet'; f.setAttribute('data-tvfont', '1');
      f.href = 'https://fonts.googleapis.com/css2?family=Barlow+Condensed:ital,wght@0,400;0,500;0,600;0,700;0,800;1,700;1,800&display=swap'; /* v3.187.0: the heavy and slanted cuts Marquee uses */ document.head.appendChild(f); }
    build(); if (document.fonts) document.fonts.ready.then(function () { fitHead(); fitStory(); }); tickClock();
    if (P.get('page') === '1') { var pg = setInterval(function () { if (!S.on || PAGE.up()) { clearInterval(pg); return; } if (S.loadedAt && S.cur && S.dur) { clearInterval(pg); PAGE.open(); } }, 500); }   // v3.189.0: a link straight to the page edition
    if (typeof _serverCfgP !== 'undefined' && _serverCfgP && _serverCfgP.then) _serverCfgP.then(function () { WRITER.label(); }, function () { /* no server settings: the desk's words */ });   // v3.186.0
    /* v3.177.0: the forecast office's own total at the place for a map's window, when its grid covers the window (REGMAP.tvHome) */
    if (typeof REGMAP !== 'undefined' && REGMAP.tvHome) REGMAP.tvHome(function (key, a, b) {
      var g = EX.grid, ser = g && (key === 'sn' ? g.snow : g.qpf); if (!ser || !ser.values || !g.at || Date.now() - g.at > 45 * MIN) return null;
      var cov = 0; ser.values.forEach(function (v) { var w = vt(v.validTime); if (!w || v.value == null) return; var lo = Math.max(a, w[0]), hi = Math.min(b, w[1]); if (hi > lo) cov += hi - lo; });
      return cov >= 0.95 * (b - a) ? total(ser, a, b) : null;
    }); setInterval(tickClock, 1000); MUSIC.start(false);
    ['pointerup', 'touchend', 'click', 'keydown'].forEach(function (t) { document.addEventListener(t, MUSIC.unlock, { capture: true, passive: true }); });   // v3.168.1: the events a browser accepts from a finger as well as a mouse
    document.addEventListener('visibilitychange', function () { var x = MUSIC.context(); if (document.hidden) return; if (x && x.state !== 'running') MUSIC.context(true); MUSIC.back(); });
    var loc = CFG.loc || lsGet('nws_last', '') || (typeof getFavorites === 'function' && getFavorites()[0]) || '';
    if (!loc) { pickPlace(); return; }
    CFG.loc = loc; tuneWeather(loc);
  }
  async function tuneWeather(loc) {
    stage().innerHTML = '<div class="tv-msg">Loading ' + esc(loc) + '…</div>';
    $('locationInput').value = loc;
    S.loadedAt = Date.now();
    // doFetch settles after the forecast. Observations load independently.
    await doFetch({ section: 'forecast' });
    if (!currentLat || !_lastLoc || !periods().length) {
      stage().innerHTML = '<div class="tv-pick"><div role="status">Could not load the forecast for ' + esc(loc) +
        '.</div><button type="button">Try again</button></div>';
      q('#tvEl .tv-pick button').onclick = function () { tuneWeather(loc); };
      return;
    }
    return waitFor(function () { return typeof _nowObs !== 'undefined' && _nowObs; }, 15000)
      .catch(function () { /* start with the forecast while the station catches up */ })
      .then(function () {
        P.set('loc', _lastLoc); EVT.dirty = true; address(); markMode();
        readTicker(); readAlerts();
        // Independent of the rundown, including long holds and a pinned segment.
        setInterval(readTicker, 10 * MIN);
        setInterval(ticker, MIN);
        /* v3.153.0: #tv&demo=storm plays a made-up snowstorm (tests/tv-storm-fixture.js) through event mode, for a look at it on
           a dry day. Every segment carries a "Demo" label, and the storm's numbers are not a forecast. */
        if (CFG.demo) readExtras().then(function () { var sc = document.createElement('script'); sc.src = 'tests/tv-storm-fixture.js?v=' + APP_VERSION; sc.onload = function () { try { window.__storm({ start: 10, len: 16 }); if (window.__models) window.__models(); if (window.__bulletin) window.__bulletin(); q('#tvEl').classList.add('demo'); ticker(); go(0); } catch (e) { console.warn('[TV] demo: ' + e.message); } }; document.head.appendChild(sc); });
        else readExtras().then(function () { VOICE.warm(); VOICE.wake(); }, function () { /* the next look, in ten minutes */ });
        setTimeout(PLACES.watch, 20000); setInterval(PLACES.watch, 15000);   // v3.167.0
        setInterval(function () { readAlerts(true); }, 15000); setTimeout(readLive, 8000); setInterval(readLive, 2 * MIN); setInterval(readFast, 15000);   // v3.154.0: the live desk
        setTimeout(NOWL.look, 6000); setInterval(NOWL.look, 15000);   // v3.181.0: the live layer
        setTimeout(function () { SINCE.check(); if (SINCE.due() && S.cur && !S.paused) { S.prev = null; go(); } }, 9000); setInterval(SINCE.keep, 5 * MIN);   // v3.183.0
        setTimeout(eventSpread, 15000); setInterval(eventSpread, 10 * MIN);
        setInterval(readExtras, 10 * MIN); setInterval(checkVersion, 10 * MIN);
        if (CFG.mode === 'models') MDL.load(); else if (away()) { NAT.load(); CHASE.load(); if (CFG.mode === 'watch' || CFG.mode === 'national') WATCHD.load(); } setInterval(function () { if (away() && CFG.mode !== 'models') NAT.load(); }, 2 * MIN); setTimeout(NAT.watchHome, 25000); setInterval(NAT.watchHome, 5 * MIN);   // v3.178.0
        setInterval(function () { if (CFG.mode === 'national' && !document.hidden) { CHASE.load(); WATCHD.load(); } }, 30000);   // v3.182.0; v3.223.0: the watches too, twice as often
        setInterval(function () { if (document.hidden) return; if (CFG.mode === 'chase') CHASE.load(); else if (CFG.mode === 'watch') { WATCHD.load(); CHASE.load(); } }, 15000);   // v3.220.0
        if (CFG.seg) setInterval(function () { if (CFG.seg && !S.paused) go(0); }, 5 * MIN);   // one segment only: drawn afresh every 5 minutes
        awake(); document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') { awake(); readAlerts(); readFast(); ticker(); if (Date.now() - S.tickAt > 10 * MIN) readTicker(); } });
        go(1);
      });
  }
  function pickPlace() {
    stage().innerHTML = '<form class="tv-pick"><label for="tvPlace">Which place should Terminal TV show?</label><input id="tvPlace" type="text" placeholder="City and state, or ZIP" autocomplete="off"><button type="submit">Start</button></form>';
    q('.tv-pick').addEventListener('submit', function (e) { e.preventDefault(); var v = $('tvPlace').value.trim(); if (v) { P.set('loc', v); address(); location.reload(); } });
  }

  return { _shortModels:shortModels, mapRoom:mapRoom, _natmap:NATMAP, _agree:AGREE, _channels:channels, _stormOn:stormOn, _tune:tune, _lead:LEAD, _visOf:visOf, _disc:DISC, _fog:fogAhead, _fogStory:fogStory, _weekLine:weekLine, _day0:dayPlan, _windSay:windSay, _pause:pause, _camsOf:{ at:camAt, area:camArea, count:camCount, storm:camCountStorm, pickStorm:camPickStorm, pick:camPick, seen:camSeen, _seen:CAMSEEN }, _models:MDL, _cam:CAMTV, _words:{ pname:pname, tease:tease, town:lsrTown, whole:whole, sat:satLine, icon:function (t) { return HOURLY.wkIcon(t); } }, _script:DESK, _writer:WRITER, _since:SINCE, _edition:edition, _quietNight:quietNight, _byId:byId, _chase:CHASE, _watchd:WATCHD, _nowl:NOWL, _STORY:STORY, _why:whyOf, _segs:function () { return SEGS.concat([UPDATE, ALERT, BULLETIN, HEADING, TORNADO]); }, _froze:frozeSince, _turn:turn, _nat:NAT, _mark:markMode, _live:{ trend:obsTrend, words:trendWords, since:sinceWords, crash:crash, spells:spells, block:storyBlock }, _torn:TORN, _day:{ plan:dayPlan, word:outWord, score:outside, span:span2 }, _places:PLACES, _voice:{ lines:VOICE.lines, script:script, key:voiceKey, say:SAY, V:VOICE }, _haz:{ swaths:prepSwaths, of:hazardOf, river:riverPick, chart:hzChart, F:HZF }, _storm:{ coverage:coverage, weekLine:weekLine, guidanceRows:guidanceRows, snowRows:snowRows, stationTown:stationTown, iemGuidance:iemGuidance, periodType:periodType, typeAt:typeAt, profile:profile, gridAmount:gridAmount, distribution:distribution, surfaceRows:surfaceRows, bandShape:bandShape, bandMotion:bandMotion, clause:clauseFor, until:until, urgent:urgent, stormWarn:stormWarn, want:radarWant }, _desk:{ plume:plumeRows, track:cellTrack, memory:cycleMemory, sync:syncWatch }, captureHourly: captureHourly, _turn: turn, _changes: changes, start: start, on: function () { return S.on; }, go: go, _S: S, _CFG: CFG, _spread: spreadFor, _SPR: SPR, _evSpan: evSpan, _evWhen: evWhen, _clockSpan: clockSpan, _dayPart: dayPart, _ident: IDENT, _page: PAGE, _take: TAKE, show: SHOW.data, take: TAKE.log, _story: story, _prepFuture: prepFuture, _actOf: actOf, _SFCD: SFCD, _LIVE: LIVE, _readLive: readLive, _liveAdd: liveAdd, _parseDisc: parseDisc, _ugcHas: ugcHas, _nextBulletin: nextBulletin, _rundown: rundown, _mood: mood, _EX: EX, _EVT: EVT, _event: event, _evLine: evLine, _plan: futurePlan, _extras: readExtras, _cityName: cityName, _crawl: crawl, _music: MUSIC };
})();
TVM.start();
