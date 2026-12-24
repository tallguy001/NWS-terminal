'use strict';
/* Terminal TV's Marquee look (v3.187.0, the end of tv.css), on made-up evenings and mornings.
   The frame is dressed and not moved: the name with TV on a gold tab, the clock on a gold tab, slanted channel tabs, a navy header over a
   gold line. The opening's topper ("Sharply colder this evening") stands on its own line and the words still read the same. An alert's red
   header still wins, and under a tornado warning none of it applies. With the class taken off (&look=classic) the look before it is back.
   On the opening the news bar lies over neither the cards nor the headline (it lay over the Today card on the live site, 24 December 2026).
     node tests/check_tv_marquee.cjs <base url> */
const assert = require('assert');
const results = [], ok = (n, x) => { results.push(true); console.log('  ok    ' + n + (x ? '  (' + x + ')' : '')); }, bad = (n, e) => { results.push(false); console.log('  FAIL  ' + n + ': ' + (e && e.message || e)); };
const step = async (n, f) => { try { ok(n, await f()); } catch (e) { bad(n, e); } };
(async () => {
  const base = (process.argv[2] || '').replace(/\/$/, ''); if (!base) { console.log('usage: node tests/check_tv_marquee.cjs <base url>'); process.exit(2); }
  const { launch } = require('./lib.cjs'), { setupTV } = require('./check_tv.cjs'), { fixture, EVENING, BLOCKS } = require('./check_tv_live.cjs');
  const browser = await launch(false), errors = [];
  const GOLD = 'rgb(255, 200, 61)', NAVY = 'rgb(6, 17, 43)', BLUE = 'rgb(29, 78, 216)';
  const open = async (size) => { const p = await browser.newPage({ viewport: size, serviceWorkers: 'block' }); p.on('pageerror', (e) => errors.push(e.message));
    await p.route('**/*', (r) => { const u = new URL(r.request().url()); return u.origin === new URL(base).origin && !/^\/(p|api)\//.test(u.pathname) ? r.continue() : r.abort(); });
    await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); await p.evaluate(setupTV); await p.evaluate(fixture);
    const day = await p.evaluate(`live(17.6,${EVENING},{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS}})`);
    await p.evaluate(() => { TVM._CFG.seg = 'open'; TVM._CFG.fast = true; TVM.go(); });
    await p.waitForFunction(() => { const st = document.querySelector('#tvEl .tv-stage'); return TVM._S.cur && TVM._S.cur.id === 'open' && st && !st.classList.contains('out') && document.querySelector('#tvEl .tv-open-h'); }, null, { timeout: 20000 });
    await p.evaluate(() => { TVM._S.paused = true; TVM._CFG.seg = ''; TVM._CFG.fast = false; return document.fonts.ready; }); await p.waitForTimeout(600);
    return { p, day }; };
  const look = (p) => p.evaluate(() => { const g = (s, pe) => getComputedStyle(document.querySelector(s), pe || null), root = document.getElementById('tvEl'), h = document.querySelector('#tvEl .tv-h'), k = document.querySelector('#tvEl .tv-open-k');
    return { mq: root.classList.contains('mq'), clock: g('#tvEl .tv-clock').backgroundColor, clockSkew: g('#tvEl .tv-clock').transform !== 'none', top: g('#tvEl .tv-top').backgroundColor, topImg: g('#tvEl .tv-top').backgroundImage, line: g('#tvEl .tv-top', '::after').content,
      on: g('#tvEl .tv-modes button[aria-pressed="true"]').backgroundColor, off: g('#tvEl .tv-modes button[aria-pressed="false"]').backgroundColor, tv: g('#tvEl .tv-network b').backgroundColor, caps: g('#tvEl .tv-h').textTransform, slant: g('#tvEl .tv-h').fontStyle,
      fitsHead: h.scrollWidth <= h.clientWidth + 1, head: h.textContent, topper: k ? k.textContent : '', topperOwnLine: k ? getComputedStyle(k).display : '', openH: document.querySelector('#tvEl .tv-open-h').textContent,
      story: (function () { const b = document.querySelector('#tvEl .tv-story'); return b.scrollHeight <= b.clientHeight + 1; })() }; });
  try {
    for (const size of [{ width: 1280, height: 720 }, { width: 1180, height: 820 }, { width: 820, height: 1180 }, { width: 390, height: 844 }]) {
      const { p, day } = await open(size), tag = size.width + ' by ' + size.height;
      await step('the frame is dressed, and the opening\'s topper stands alone, at ' + tag, async () => {
        const r = await look(p); assert.ok(r.mq, 'Marquee is the look TV opens in'); assert.equal(r.clock, GOLD); assert.ok(r.clockSkew); assert.equal(r.top, NAVY); assert.notEqual(r.line, 'none'); assert.equal(r.on, GOLD); assert.equal(r.off, BLUE); assert.equal(r.tv, GOLD); assert.equal(r.slant, 'italic');
        assert.equal(day.h, 'Sharply colder this evening: 51° now, 24° by 5 AM'); assert.equal(r.openH, day.h, 'the words read the same'); assert.equal(r.topper, 'Sharply colder this evening'); assert.equal(r.topperOwnLine, 'block');
        assert.ok(r.fitsHead, 'the title fits: ' + r.head); assert.ok(r.story, 'the opening\'s words fit their box'); return r.head + (r.caps === 'uppercase' ? ', in capitals' : '');
      });
      await step('the news bar lies over neither the cards nor the headline at ' + tag, async () => {
        const hit = await p.evaluate(() => { let el = document.querySelector('#tvEl .tv-moment'); if (!el) { el = document.createElement('div'); el.className = 'tv-moment'; el.innerHTML = '<b></b><span></span>'; document.querySelector('#tvEl .tv-c').insertBefore(el, document.querySelector('#tvEl .tv-crawl')); }
          el.hidden = false; el.classList.add('in'); el.querySelector('b').textContent = '9:14 AM'; el.querySelector('span').textContent = 'Snow on radar at Oconomowoc';
          const m = el.getBoundingClientRect(), over = (s) => [...document.querySelectorAll(s)].filter((x) => { const r = x.getBoundingClientRect(); return r.width && m.left < r.right && r.left < m.right && m.top < r.bottom && r.top < m.bottom; }).length, top = document.querySelector('#tvEl .tv-top').getBoundingClientRect();
          const out = { cards: over('#tvEl .tv-open-pt'), words: over('#tvEl .tv-open-h, #tvEl .tv-open-note'), header: m.top < top.bottom - 1, inView: m.left >= -1 && m.right <= innerWidth + 1 && m.width > 40 }; el.hidden = true; return out; });
        assert.deepEqual(hit, { cards: 0, words: 0, header: false, inView: true });
      });
      if (size.width === 1280) {
        await step('an alert\'s red header still wins, a tornado warning takes all of it off, and the class off is the look before', async () => {
          const r = await p.evaluate(() => { const root = document.getElementById('tvEl'), g = (s, pe) => getComputedStyle(document.querySelector(s), pe || null), out = {};
            root.classList.add('alerting'); out.alertHeader = g('#tvEl .tv-top').backgroundImage !== 'none'; out.alertClock = g('#tvEl .tv-clock').backgroundColor; root.classList.remove('alerting');
            root.classList.add('tornado'); out.torClock = g('#tvEl .tv-clock').transform; out.torCaps = g('#tvEl .tv-h').textTransform; out.torLine = g('#tvEl .tv-top', '::after').content; out.torTabs = g('#tvEl .tv-modes button').transform; root.classList.remove('tornado');
            root.classList.remove('mq'); out.plainClock = g('#tvEl .tv-clock').transform; out.plainTop = g('#tvEl .tv-top').backgroundImage !== 'none'; out.plainCaps = g('#tvEl .tv-h').textTransform; out.plainTopper = getComputedStyle(document.querySelector('#tvEl .tv-open-k')).display; root.classList.add('mq'); return out; });
          assert.deepEqual(r, { alertHeader: true, alertClock: 'rgb(255, 200, 61)', torClock: 'none', torCaps: 'none', torLine: 'none', torTabs: 'none', plainClock: 'none', plainTop: true, plainCaps: 'none', plainTopper: 'inline' });
        });
      }
      await p.close();
    }
    await step('no script errors', () => assert.deepEqual(errors, []));
  } finally { await browser.close(); }
  const failed = results.filter((x) => !x).length; console.log(failed ? `${failed} FAILED of ${results.length}` : `PASS: ${results.length} checks`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
