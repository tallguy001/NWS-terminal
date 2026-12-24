#!/usr/bin/env node
'use strict';
/* Film one take of Terminal TV (v3.189.0): the rundown the channel airs, once through, as a video file with the words to go with it.

     node tools/take.cjs <site> "<place>" <out folder> [screens] [size] [channel]

     site      the site to film: https://nws4.pages.dev, a preview, or a local tests/server.py
     place     as it would be typed into the Terminal: "Oconomowoc, WI"
     screens   "all" (the whole round, the default) or some of it by id, in any order: open,now,radar,hourly,forecast
     size      the picture's size, 1280x720 by default
     channel   local (My Weather, the default) or national

   What it does: opens TV with &take in the link, which airs one round with nothing on the glass but the programme (no controls, no
   channel tabs, no sound prompt), the ident at each end, and keeps a log of what was on when. Screens that need a licence to rebroadcast
   (the cameras, the live lightning) are left out (&broadcast=1), as on the YouTube channel.

   What it leaves in <out folder>:
     take.webm   the film as the browser recorded it, from the page's first moment
     take.mp4    the same cut to the take itself (first ident to last), when ffmpeg is on the machine
     take.json   place, length, and for each screen: its id, the title on screen, when it came on (seconds into take.mp4), how long it
                 stayed, the line the narrator announces it with, and the words for it where the screen has words

   The film has no sound: a voice is laid over it from take.json's words, each at its screen's time.
   Needs Playwright (the tests' own copy does: see tests/README.md). Nothing here holds a key; the site's own keys stay on the site. */
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const { launch } = require(path.join(__dirname, '..', 'tests', 'lib.cjs'));

(async () => {
  const [site, place, out, screens, size, channel] = process.argv.slice(2);
  if (!site || !place || !out) { console.log('usage: node tools/take.cjs <site> "<place>" <out folder> [screens|all] [1280x720] [local|national]'); process.exit(2); }
  const [w, h] = (size || '1280x720').split('x').map(Number), take = !screens || screens === 'all' ? '1' : screens;
  if (!(w >= 320 && h >= 240)) { console.log('the size is written like 1280x720'); process.exit(2); }
  fs.mkdirSync(out, { recursive: true });
  const browser = await launch(true), ctx = await browser.newContext({ viewport: { width: w, height: h }, recordVideo: { dir: out, size: { width: w, height: h } }, serviceWorkers: 'block' });
  const page = await ctx.newPage(), born = Date.now(), errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
  const url = site.replace(/\/$/, '') + '/#tv&loc=' + encodeURIComponent(place) + '&mode=' + (channel === 'national' ? 'national' : 'local') + '&take=' + encodeURIComponent(take) + '&broadcast=1&music=0&voice=0';
  let log = null, trim = 0, failed = '';
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    const state = (s, ms) => page.waitForFunction((s) => document.documentElement.getAttribute('data-tv-take') === s, s, { timeout: ms });
    await state('rolling', 150000); trim = (Date.now() - born) / 1000;
    console.log('rolling after ' + trim.toFixed(1) + ' s of loading');
    await state('done', 20 * 60000);
    await page.waitForTimeout(400);
    log = await page.evaluate(() => TVM.take());
  } catch (e) { failed = String(e && e.message || e).split('\n')[0]; }
  const video = page.video(); await ctx.close(); await browser.close();
  const raw = video ? await video.path() : '', webm = path.join(out, 'take.webm');
  if (raw && fs.existsSync(raw)) fs.renameSync(raw, webm);
  if (failed || !log || !log.screens.length) { console.log('no take: ' + (failed || 'nothing was aired') + (errors.length ? '; the page said: ' + errors[0] : '')); process.exit(1); }
  log.trimmed = +trim.toFixed(2); log.size = w + 'x' + h; log.site = site; log.pageErrors = errors;
  let mp4 = '';
  const ff = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
  if (!ff.error && ff.status === 0) {
    mp4 = path.join(out, 'take.mp4');
    const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', trim.toFixed(2), '-i', webm, '-an', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '30', '-movflags', '+faststart', mp4], { encoding: 'utf8' });
    if (r.status !== 0) { console.log('ffmpeg could not cut the film: ' + String(r.stderr || '').trim().split('\n').pop()); mp4 = ''; }
  }
  log.film = mp4 ? 'take.mp4' : 'take.webm (not cut: the take begins ' + trim.toFixed(1) + ' s in)';
  fs.writeFileSync(path.join(out, 'take.json'), JSON.stringify(log, null, 2));
  console.log(log.place + ': ' + log.screens.length + ' screens, ' + log.seconds + ' s');
  log.screens.forEach((s) => console.log('  ' + String(s.at).padStart(6) + ' s  ' + s.id.padEnd(14) + (s.seconds == null ? '' : String(s.seconds).padStart(5) + ' s  ') + (s.words ? s.words.slice(0, 90) + (s.words.length > 90 ? '…' : '') : '(' + (s.announced || 'no words') + ')')));
  console.log('in ' + out + ': ' + ['take.json', 'take.webm', mp4 && 'take.mp4'].filter(Boolean).join(', ') + (errors.length ? '\nthe page reported ' + errors.length + ' error(s); the first: ' + errors[0] : ''));
})().catch((e) => { console.error(e && e.message || e); process.exit(1); });
