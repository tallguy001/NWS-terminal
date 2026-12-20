'use strict';
/* Draws the app's map frames and checks what is on them.

   Outlook maps: every SPC, WPC and CPC product, the national frame and the My region frame for each test place.
   Radar and satellite: the mosaic and the single-radar frames at three zooms for each place, plus the national and satellite frames.

   What is checked on each frame (each of these is a fault that reached the live site at least once):
     - nothing under the colour key: no place name or route shield with its ink under the key or the "no areas" note (v3.92.2)
     - the highways carry the regional maps' look: no orange lines, no "I-94" tags, shields on the wide frames, and no
       shield in the way of a tap on the map under it (v3.92.1)
     - satellite state lines are not the highways' colour (v3.92.1)
     - the national outlook frame still names the Gulf of Mexico, and a regional frame names the loaded place
     - the interstates are current: I-41 has its shield on the 240-mile radar frame at Oconomowoc (v3.92.3)
     - on a phone, radar and satellite (v3.93.0) and the outlook maps (v3.93.1) use the narrow frame, and nothing sits
       under radar's zoom buttons
     - no text runs off the frame or out of the title card
     - the frame drew at all, with its title and its key, and no script error was thrown on the way

   A product or frame whose source did not answer is counted as skipped, not failed: that is NOAA's server, not the app.
   Two guards keep a broken build from hiding behind that: a frame the app says it could not load for a reason that is
   the script engine's own (a fault in the app's code) fails; and a run with more than 15% of its frames skipped is not a
   pass but "could not be tested" (exit 3).

   Usage: node tests/check_frames.cjs <base url> [--mode quick|full] [--width 1100] [--only ol|hr] [--json file]
   Exit: 0 all drawn frames pass, 1 a check failed, 3 too little could be drawn to say. */
const fs = require('fs');
const { PLACES, QUICK, launch, openBare, frameList, products, draw, codeFault } = require('./lib.cjs');
const args = process.argv.slice(2), base = args[0];
const opt = (name, dflt) => { const i = args.indexOf('--' + name); return i > 0 ? args[i + 1] : dflt; };
const mode = opt('mode', 'quick'), width = +opt('width', 1100), only = opt('only', ''), jsonOut = opt('json', '');
const places = PLACES.slice(0, mode === 'full' ? PLACES.length : QUICK), short = p => p[0].split(',')[0];
if (!base) { console.error('usage: node tests/check_frames.cjs <base url> [--mode quick|full] [--width 1100] [--only ol|hr] [--json file]'); process.exit(2); }

function judge(f, r) {   // the problems with one drawn frame
  const bad = [];
  if (r.under.length) bad.push('under the key: ' + r.under.join(', '));
  if (r.cut.length) bad.push('text cut off: ' + r.cut.join(', '));
  if (r.tapShields) bad.push(r.tapShields + ' route shields would take a tap meant for the map');
  if (r.oldOrange) bad.push('orange road lines');
  if (r.oldTags) bad.push(r.oldTags + ' old-style route tags');
  if (!r.roadLines) bad.push('no highways drawn');
  if (f.wide && !r.interstates.length) bad.push('no interstate shield on a 760-mile frame');
  if (f.local && r.names.indexOf(short(f.place)) < 0) bad.push('the loaded place is not named');
  if (f.needs && r.interstates.indexOf(f.needs) < 0) bad.push('no I-' + f.needs + ' shield');
  /* A narrow frame for a phone, as the regional maps have: radar and satellite since v3.93.0, the outlook maps since
     v3.93.1. Before, a phone was given the wide frame at a third of its size, with names about 4 pixels high. */
  const narrow = r.stagePx < 560, want = narrow ? '620x600' : '1000x640';
  if (r.frame !== want) bad.push('drawn as a ' + r.frame + ' frame at ' + r.stagePx + ' px wide, where ' + want + ' is expected');
  if (narrow && r.underZoom.length) bad.push('under the zoom buttons: ' + r.underZoom.join(', '));
  if (f.kind === 'outlook') {
    if (r.title !== f.title) bad.push('titled "' + r.title + '"');
    if (!r.key) bad.push('no colour key or note');
    if (f.view === 'us' && f.first && r.names.indexOf('Gulf of Mexico') < 0) bad.push('the Gulf of Mexico is not named');
    if (f.view === 'region' && r.names.length < 6) bad.push('only ' + r.names.length + ' names');
    // Dallas on the wide outlook. An unrelated interstate cannot stand in for either branch.
    if (f.view === 'region' && !narrow && f.place[0] === 'Dallas, TX') {
      for (const n of ['35E', '35W']) if (!r.interstates.includes(n)) bad.push('missing I-' + n);
      for (const city of ['Fort Worth', 'Midlothian', 'Waxahachie', 'Celina']) {
        if (!r.names.includes(city)) bad.push('missing ' + city);
      }
      for (const a of r.markBoxes) {
        if (a.id !== 'Midlothian' && a.id !== 'shield 35W') continue;
        for (const b of r.markBoxes) {
          if (a !== b && a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t) bad.push(a.id + ' overlaps ' + b.id);
        }
      }
    }
  } else {
    if (f.sat && r.yellowBorders) bad.push('yellow state lines on satellite');
    if (f.base === 'radar' && !r.key) bad.push('the mosaic has no colour key');
    if (f.starKey && !r.key) bad.push('no colour key on ' + f.base);
  }
  return bad;
}

(async () => {
  const browser = await launch(false), { page, errors } = await openBare(browser, base, width), frames = [], dead = new Set();
  for (const f of frameList(await products(page), places, mode, only)) {
    if (f.grp && dead.has(f.grp)) continue;
    const r = await draw(page, f); f.res = r;
    if (r && !r.failed) f.bad = judge(f, r);
    else {
      if (r && codeFault(r.failed)) f.bad = ['not drawn, and the reason is a fault in the app\'s own code: ' + r.failed]; else f.skipped = (r && r.failed) || 'no drawing';
      if (f.grp) dead.add(f.grp);
    }
    frames.push(f);
  }
  await browser.close();

  const drawn = frames.filter(f => !f.skipped), failed = drawn.filter(f => f.bad.length), skipped = frames.filter(f => f.skipped);
  const tooFew = !drawn.length || skipped.length > 0.15 * frames.length;
  if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ base, mode, width, frames: frames.map(f => ({ label: f.label, kind: f.kind, view: f.view || '', skipped: f.skipped || '', bad: f.bad || [], names: f.res && f.res.names || [], interstates: f.res && f.res.interstates || [], usRoutes: f.res && f.res.usRoutes || [], keyXml: f.res && f.res.keyXml || '', dotsUnder: f.res && f.res.dotsUnder || 0 })), errors }, null, 1));
  const tag = 'frames at ' + width + ' px (' + mode + ')';
  failed.slice(0, 25).forEach(f => console.log('  FAIL  ' + f.label + ': ' + f.bad.join('; ')));
  if (failed.length > 25) console.log('  ... and ' + (failed.length - 25) + ' more');
  const why = {}; skipped.forEach(f => { const w = f.skipped.replace(/\s+/g, ' ').slice(0, 70); why[w] = (why[w] || 0) + 1; });
  Object.keys(why).forEach(w => console.log('  skip  ' + why[w] + ' frame' + (why[w] > 1 ? 's' : '') + ': ' + w));
  errors.slice(0, 5).forEach(e => console.log('  FAIL  script error: ' + e));
  console.log(tag + ': ' + drawn.length + ' drawn, ' + failed.length + ' failed, ' + skipped.length + ' skipped (source down), ' + errors.length + ' script errors');
  if (tooFew && !failed.length && !errors.length) console.log('  Too many frames could not be drawn to call this a pass. Run it again when the sources answer.');
  process.exit(failed.length || errors.length ? 1 : tooFew ? 3 : 0);
})().catch(e => { console.error('check_frames could not run: ' + (process.env.NWST_DEBUG ? e && e.stack || e : e && e.message || e)); process.exit(2); });
