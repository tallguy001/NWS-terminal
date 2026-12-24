'use strict';
/* One engine (v3.189.0): TV's rundown read three ways, on a made-up evening (23 December 2026, rain ahead of a sharp fall).
   - The show as data: TVM.show() gives the opening TV airs and the rundown TV airs, screen for screen, with each screen's words.
   - The page edition: a still of every screen on one page, in the rundown's order, the opening's headline word for word; cameras left out;
     nothing in a still can be pressed; each still's drawings keep names of their own; the page fits a phone's width and scrolls; TV waits
     behind it and carries on when the page is closed; a break-in closes it.
   - The take: with &take=open,now,forecast in the link, one round of those screens and no more, with nothing on the glass but the
     programme, a log of what was on when with the words, and the page marked done at the end.
     node tests/check_tv_engine.cjs <base url> */
const assert = require('assert');
const results = [], ok = (n, x) => { results.push(true); console.log('  ok    ' + n + (x ? '  (' + x + ')' : '')); }, bad = (n, e) => { results.push(false); console.log('  FAIL  ' + n + ': ' + (e && e.message || e)); };
const step = async (n, f) => { try { ok(n, await f()); } catch (e) { bad(n, e); } };
(async () => {
  const base = (process.argv[2] || '').replace(/\/$/, ''); if (!base) { console.log('usage: node tests/check_tv_engine.cjs <base url>'); process.exit(2); }
  const { launch } = require('./lib.cjs'), { setupTV } = require('./check_tv.cjs'), { fixture, EVENING, BLOCKS } = require('./check_tv_live.cjs');
  const browser = await launch(false), errors = [];
  const DAY = `live(17.6,${EVENING},{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS}})`;
  /* TV set up as the other checks set it up; `link` is what stands in the address when tv.js loads (a take is asked for there) */
  const open = async (size, link) => { const p = await browser.newPage({ viewport: size, serviceWorkers: 'block' }); p.on('pageerror', (e) => errors.push(e.message));
    await p.route('**/*', (r) => { const u = new URL(r.request().url()); return u.origin === new URL(base).origin && !/^\/(p|api)\//.test(u.pathname) ? r.continue() : r.abort(); });
    await p.goto(base + '/', { waitUntil: 'domcontentloaded' });
    const src = setupTV.toString(), was = '#tv&loc=Oconomowoc&music=0&seg=now'; assert.ok(src.includes(was), 'check_tv.cjs no longer sets the address this check rewrites');
    await p.evaluate('(' + (link ? src.replace(was, link) : src) + ')()'); await p.evaluate(fixture);
    const day = await p.evaluate(DAY); return { p, day }; };
  const onAir = (p, id) => p.waitForFunction((id) => { const st = document.querySelector('#tvEl .tv-stage'); return TVM._S.cur && TVM._S.cur.id === id && TVM._S.dur > 0 && st && !st.classList.contains('out'); }, id, { timeout: 20000 });
  try {
    const { p, day } = await open({ width: 1180, height: 820 });
    await p.evaluate(() => { TVM._S.paused = false; TVM._CFG.seg = ''; TVM._CFG.fast = true; TVM._S.prev = null; TVM.go(); }); await onAir(p, 'open');

    await step('the show as data is the show TV airs', async () => {
      const r = await p.evaluate(() => { const d = TVM.show(); return { d, again: JSON.parse(JSON.stringify(d)), ids: TVM._rundown().map((s) => s.id), onScreen: document.querySelector('#tvEl .tv-open-h').textContent, pts: [...document.querySelectorAll('#tvEl .tv-open-pt')].map((c) => c.querySelector('b').textContent + '|' + c.querySelector('.tv-open-t').textContent) }; });
      const d = r.d; assert.deepEqual(r.again, d, 'it is plain data'); assert.equal(d.v, 1); assert.equal(d.channel, 'My Weather'); assert.equal(d.place, 'Oconomowoc');
      assert.equal(d.opening.headline, day.h); assert.equal(d.opening.headline, r.onScreen, 'the headline on the screen'); assert.equal(d.opening.periods.length, 3);
      assert.deepEqual(d.opening.periods.map((x) => x.name + '|' + (x.high ? 'High ' : 'Low ') + x.temp + '°'), r.pts, 'the three periods on the screen');
      assert.deepEqual(d.screens.map((s) => s.id), r.ids, 'screen for screen'); assert.ok(d.screens.length >= 6, 'a rundown of ' + d.screens.length);
      d.screens.forEach((s) => { assert.ok(s.title && s.seconds > 0, s.id + ' has a name and a length'); assert.doesNotMatch(s.words + s.why + s.title, /undefined|NaN|\[object/, s.id); });
      const first = d.screens[0]; assert.equal(first.id, 'open'); assert.match(first.words, /^Here is your local forecast\. /); assert.equal(first.announced, 'Your local forecast.');
      return d.screens.length + ' screens; ' + d.screens.filter((s) => s.words).length + ' with words';
    });

    let made = 0;
    await step('the page edition: a still of every screen, in order, the opening word for word', async () => {
      const was = await p.evaluate(() => ({ cur: TVM._S.cur.id, list: TVM._rundown().filter((s) => !s.rights).map((s) => s.id), all: TVM._rundown().map((s) => s.id) }));
      made = await p.evaluate(() => TVM._page.open());
      const r = await p.evaluate(() => { const el = document.querySelector('.tvp'), cards = [...el.querySelectorAll('.tvp-card')], ids = [...el.querySelectorAll('svg [id]')].map((e) => e.id);
        return { up: TVM._page.up(), busy: TVM._page.busy(), paused: TVM._S.paused, ready: el.classList.contains('ready'), n: cards.length, ids: cards.map((c) => c.dataset.id), msg: el.querySelector('.tvp-msg').textContent, when: el.querySelector('.tvp-t p').textContent,
          head: cards[0].querySelector('.tv-open-h').textContent, words: (cards[0].querySelector('.tvp-words') || {}).textContent || '', numbers: cards.map((c) => c.querySelector('h2 b').textContent).join(''),
          frames: cards.map((c) => { const f = c.querySelector('.tvp-frame'), a = f.getBoundingClientRect(), b = f.firstElementChild.getBoundingClientRect(); return a.height > 100 && Math.abs(b.width - a.width) < 2 && b.height >= a.height - 1 && a.width <= c.getBoundingClientRect().width + 1; }),
          left: el.querySelectorAll('.tvp-frame .tv-tick, .tvp-frame .tv-ctl, .tvp-frame .tv-modes, .tvp-frame .tv-ident, .tvp-frame iframe, .tvp-frame video').length, pressable: [...el.querySelectorAll('.tvp-frame button, .tvp-frame a')].filter((b) => b.tabIndex >= 0).length,
          dupes: ids.length - new Set(ids).size, sideways: el.scrollWidth <= el.clientWidth + 1, stage: document.querySelectorAll('#tvEl .tv-stage').length, look: cards.every((c) => c.querySelector('.tvp-frame').classList.contains('mq')) }; });
      assert.equal(made, r.n); assert.ok(r.up && !r.busy && r.ready, 'the page is up and finished'); assert.ok(r.paused, 'TV waits behind it'); assert.ok(r.n >= 5, 'only ' + r.n + ' stills');
      assert.equal(r.ids[0], 'open'); assert.equal(r.head, day.h, 'the opening\'s headline, word for word'); assert.match(r.words, /^In wordsHere is your local forecast\./);
      assert.deepEqual(r.ids, was.list.filter((id) => r.ids.includes(id)), 'in the rundown\'s order'); assert.ok(!r.ids.includes('cams'), 'cameras are left out');
      assert.equal(r.numbers, r.ids.map((_, k) => k + 1).join(''), 'numbered as they stand'); assert.ok(r.frames.every(Boolean), 'a still does not fill its card: ' + r.frames.join(' '));
      assert.equal(r.left, 0, 'the ticker, the controls or a player is in a still'); assert.equal(r.pressable, 0, 'something in a still can be pressed'); assert.equal(r.dupes, 0, 'two stills share a drawing\'s name');
      assert.ok(r.sideways, 'the page scrolls sideways'); assert.equal(r.stage, 1, 'TV\'s own stage is the only one inside TV'); assert.ok(r.look, 'the stills wear the look'); assert.match(r.when, /^My Weather · Oconomowoc · as of \d/);
      return r.n + ' stills: ' + r.ids.join(' ');
    });
    await step('on a phone the page fits the width and scrolls down', async () => {
      await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(400);
      const r = await p.evaluate(() => { const el = document.querySelector('.tvp'), f = [...el.querySelectorAll('.tvp-frame')]; return { sideways: el.scrollWidth <= el.clientWidth + 1, down: el.scrollHeight > el.clientHeight * 2, fit: f.every((x) => { const a = x.getBoundingClientRect(), b = x.firstElementChild.getBoundingClientRect(); return a.right <= innerWidth + 1 && Math.abs(b.width - a.width) < 2; }), back: (() => { const b = el.querySelector('[data-tvp="back"]').getBoundingClientRect(); return b.width >= 44 && b.height >= 44 && b.right <= innerWidth; })() }; });
      assert.deepEqual(r, { sideways: true, down: true, fit: true, back: true }); await p.setViewportSize({ width: 1180, height: 820 }); await p.waitForTimeout(300);
    });
    await step('Back to TV: the page is gone and TV carries on from where it was', async () => {
      await p.click('.tvp [data-tvp="back"]');
      const r = await p.evaluate(() => ({ up: TVM._page.up(), el: !!document.querySelector('.tvp'), paused: TVM._S.paused, pinned: TVM._CFG.seg, cls: document.documentElement.classList.contains('tvpage') }));
      assert.deepEqual(r, { up: false, el: false, paused: false, pinned: '', cls: false }); await onAir(p, 'now');   // it stood at the opening; the next screen is Right now
    });
    await step('a break-in closes the page, and the control opens it', async () => {
      await p.evaluate(() => { document.querySelector('#tvEl [data-tv="page"]').click(); }); await p.waitForFunction(() => TVM._page.up() && document.querySelectorAll('.tvp-card').length >= 1, null, { timeout: 15000 });
      const r = await p.evaluate(() => { TVM.go(1, true, true); return { up: TVM._page.up(), el: !!document.querySelector('.tvp') }; }); assert.deepEqual(r, { up: false, el: false });
      const label = await p.evaluate(() => document.querySelector('#tvEl [data-tv="page"]').textContent); assert.equal(label, 'Read as a page');
    });
    await p.close();

    await step('a take: the screens asked for, once, with nothing else on the glass, and a log with the words', async () => {
      const t = await open({ width: 1280, height: 720 }, '#tv&loc=Oconomowoc&music=0&take=forecast,open,now');
      await t.p.evaluate(() => { TVM._CFG.fast = true; TVM._take.again(); });   /* setting TV up put a screen on air, which began a take: this one begins here */
      const before = await t.p.evaluate(() => ({ state: document.documentElement.getAttribute('data-tv-take'), on: TVM._take.on, cls: document.getElementById('tvEl').classList.contains('take'), list: TVM._rundown().map((s) => s.id) }));
      assert.deepEqual(before, { state: 'waiting', on: true, cls: true, list: ['open', 'now', 'forecast'] }, 'the round\'s own order, whatever order they were asked in: ' + JSON.stringify(before));
      await t.p.evaluate(() => { TVM._CFG.seg = ''; TVM.go(1, true); }); await onAir(t.p, 'open');
      const glass = await t.p.evaluate(() => { const g = (s) => getComputedStyle(document.querySelector(s)).display; return { state: document.documentElement.getAttribute('data-tv-take'), ctl: g('#tvEl .tv-ctl'), tabs: g('#tvEl .tv-modes'), sound: g('#tvEl .tv-tap'), cursor: getComputedStyle(document.getElementById('tvEl')).cursor, clock: g('#tvEl .tv-clock') !== 'none', ticker: g('#tvEl .tv-tick') !== 'none' }; });
      assert.deepEqual(glass, { state: 'rolling', ctl: 'none', tabs: 'none', sound: 'none', cursor: 'none', clock: true, ticker: true });
      await t.p.waitForFunction(() => document.documentElement.getAttribute('data-tv-take') === 'done', null, { timeout: 60000 });
      const r = await t.p.evaluate(() => ({ log: TVM.take(), paused: TVM._S.paused, cur: TVM._S.cur.id, state: TVM._take.state() }));
      assert.deepEqual(r.log.screens.map((s) => s.id), ['open', 'now', 'forecast'], 'one round and no more'); assert.ok(r.paused, 'it stops at the end'); assert.equal(r.state, 'done');
      r.log.screens.forEach((s, k) => { assert.ok(s.seconds >= 3 && s.seconds <= 12, s.id + ' was on ' + s.seconds + ' s'); assert.ok(k === 0 || s.at >= r.log.screens[k - 1].at + r.log.screens[k - 1].seconds - 0.2, s.id + ' came on at ' + s.at); assert.ok(s.onScreen, s.id + ' has its title'); });
      assert.match(r.log.screens[0].words, /^Here is your local forecast\. /); assert.equal(r.log.screens[1].announced, 'Current conditions.'); assert.ok(r.log.seconds >= 9 && r.log.seconds <= 40, 'the take ran ' + r.log.seconds + ' s'); assert.equal(r.log.place, 'Oconomowoc');
      await t.p.close(); return r.log.screens.map((s) => s.id + ' ' + s.seconds + ' s').join(', ');
    });
    await step('without &take, TV is not a take', async () => {
      const t = await open({ width: 1280, height: 720 });
      const r = await t.p.evaluate(() => ({ on: TVM._take.on, mark: document.documentElement.hasAttribute('data-tv-take'), cls: document.getElementById('tvEl').classList.contains('take'), log: TVM.take().screens.length, ctl: getComputedStyle(document.querySelector('#tvEl .tv-ctl')).display }));
      assert.deepEqual(r, { on: false, mark: false, cls: false, log: 0, ctl: r.ctl }); assert.notEqual(r.ctl, 'none'); await t.p.close();
    });
    await step('no script errors', () => assert.deepEqual(errors, []));
  } finally { await browser.close(); }
  const failed = results.filter((x) => !x).length; console.log(failed ? `${failed} FAILED of ${results.length}` : `PASS: ${results.length} checks`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
