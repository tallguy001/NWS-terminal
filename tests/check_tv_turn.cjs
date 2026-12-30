'use strict';
/* v3.233.1. An iPad that is turned tells the page its new width before its new height, and nothing when the height follows. On 30 December 2026 Terminal TV had made its
   picture for 1376 x 1312 on a glass 1000 high: the ticker and a flood warning's words were below the glass. Here the page is never told of a change of size at all.
     node tests/check_tv_turn.cjs <base url> */
const assert = require('node:assert/strict'), { launch } = require('./lib.cjs'), { setupTV } = require('./check_tv.cjs'), base = (process.argv[2] || '').replace(/\/$/, '');
(async () => {
  const b = await launch(false), p = await (await b.newContext({ viewport: { width: 1376, height: 1312 }, serviceWorkers: 'block' })).newPage(), errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => { for (const t of [window, window.visualViewport]) t.addEventListener('resize', (e) => e.stopImmediatePropagation(), true); });
  await p.route('**/*', (r) => { const u = new URL(r.request().url()); return u.origin === new URL(base).origin && !/^\/(p|api|gs)\//.test(u.pathname) ? r.continue() : r.abort(); });
  await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); await p.evaluate(setupTV); await p.evaluate(() => { TVM._S.paused = false; TVM._CFG.seg = 'forecast'; TVM.go(0); }); await p.waitForTimeout(900);
  const at = () => p.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return { foot: Math.round(r('.tv-tick').bottom), right: Math.round(r('.tv-c').right), high: innerHeight, wide: innerWidth, upright: document.getElementById('tvEl').classList.contains('upright'), seq: TVM._S.seq }; });
  const whole = (x, n) => { assert.ok(Math.abs(x.foot - x.high) <= 2, n + ': the foot of the picture is at ' + x.foot + ' on a glass ' + x.high + ' high'); assert.ok(x.right <= x.wide + 2, n); };
  let x = await at(); whole(x, 'to begin with'); const seq = x.seq;
  await p.setViewportSize({ width: 1376, height: 1000 }); await p.waitForTimeout(2200); x = await at(); whole(x, 'the height follows, unsaid'); assert.ok(x.seq > seq, 'the screen is drawn again for its new shape');
  await p.setViewportSize({ width: 1032, height: 1344 }); await p.waitForTimeout(2200); x = await at(); whole(x, 'upright'); assert.equal(x.upright, true); const s2 = x.seq;
  await p.setViewportSize({ width: 1032, height: 1336 }); await p.waitForTimeout(2200); x = await at(); whole(x, 'a few points less'); assert.equal(x.seq, s2, 'and not drawn again for a few points');
  await p.setViewportSize({ width: 1376, height: 1032 }); await p.waitForTimeout(2200); x = await at(); whole(x, 'on its side again'); assert.equal(x.upright, false); assert.deepEqual(errors, []);
  /* a long name on one line, a long line in the header, a long reason: smaller or shorter, never cut */
  const cut = await p.evaluate(async () => { TVM._S.paused = true; const m = document.querySelector('.tv-stage'); m.innerHTML = '<b id="long" style="display:block;width:480px;font-size:46px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">South Lake Tahoe and Truckee</b>'; document.querySelector('.tv-lead').textContent = 'Wintry mix on and off through Saturday afternoon; about 23.5 inches of snow for the whole storm, most of it on Friday, and 0.1 in of ice'; await new Promise((r) => setTimeout(r, 2300)); return ['#long', '.tv-lead'].map((s) => { const e = document.querySelector(s); return [s, e.scrollWidth - e.clientWidth, parseFloat(getComputedStyle(e).fontSize)]; }); });
  for (const [s, over, size] of cut) assert.ok(over <= 1 && size >= 18, s + ' over by ' + over + ' at ' + size + ' px'); assert.deepEqual(errors, []);
  console.log('PASS the picture is measured again when the glass changes, told or not; long lines are made to fit'); await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
