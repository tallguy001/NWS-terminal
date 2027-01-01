'use strict';
/* Terminal TV's Marquee look (v3.187.0, the end of tv.css), on made-up evenings and mornings.
   The frame is dressed and not moved: the name with TV on a gold tab, the clock on a gold tab, slanted channel tabs, a navy header over a
   gold line. The opening's topper ("Sharply colder this evening") stands on its own line and the words still read the same. An alert's red
   header still wins, and under a tornado warning none of it applies. With the class taken off (&look=classic) the look before it is back.
   On the opening the news bar lies over neither the cards nor the headline (it lay over the Today card on the live site, 24 December 2026).
   v3.188.0, the rest of the package. The cards are in the dress (a blue strip for a card's name, a gold label, a heavy italic figure) and
   everything in a card is still inside it; the words read as they did. The news bar clears Right now's panels. The ident has the frame
   when a round turns over by itself and at no other time: not when the viewer steps on, not while one screen is held, not under a
   warning or a tornado warning, not in the look before; Next takes it off at once.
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
      await step('the news bar lies over neither the cards nor the headline at ' + tag, async () => { await p.waitForTimeout(1500);   // the cards have come to rest
        const hit = await p.evaluate(() => { let el = document.querySelector('#tvEl .tv-moment'); if (!el) { el = document.createElement('div'); el.className = 'tv-moment'; el.innerHTML = '<b></b><span></span>'; document.querySelector('#tvEl .tv-c').insertBefore(el, document.querySelector('#tvEl .tv-crawl')); }
          el.hidden = false; el.classList.add('in'); el.querySelector('b').textContent = '9:14 AM'; el.querySelector('span').textContent = 'Snow on radar at Oconomowoc';
          const m = el.getBoundingClientRect(), over = (s) => [...document.querySelectorAll(s)].filter((x) => { const r = x.getBoundingClientRect(); return r.width && m.left < r.right && r.left < m.right && m.top < r.bottom - 1 && r.top < m.bottom - 1; }).length, top = document.querySelector('#tvEl .tv-top').getBoundingClientRect();
          const out = { cards: over('#tvEl .tv-open-pt'), words: over('#tvEl .tv-open-h, #tvEl .tv-open-note'), header: m.top < top.bottom - 1, inView: m.left >= -1 && m.right <= innerWidth + 1 && m.width > 40 }; el.hidden = true; return out; });
        assert.deepEqual(hit, { cards: 0, words: 0, header: false, inView: true });
      });
      const wide = size.width > size.height;
      await step('the opening\'s cards are in the dress, with everything inside them, at ' + tag, async () => {
        const r = await p.evaluate(() => { document.getAnimations().forEach((a) => { try { a.finish(); } catch (e) {} });   /* the screen is held, and a held screen holds its cards part-way through coming in */
          const g = (e) => getComputedStyle(e), pts = [...document.querySelectorAll('#tvEl .tv-open-pt')], tick = document.querySelector('#tvEl .tv-tick').getBoundingClientRect();
          const inside = (e, box) => { const a = e.getBoundingClientRect(); return a.width > 0 && a.left >= box.left - 1.5 && a.right <= box.right + 1.5 && a.top >= box.top - 1.5 && a.bottom <= box.bottom + 1.5; };
          return { n: pts.length, cards: pts.map((c) => { const box = c.getBoundingClientRect(), b = c.querySelector('b'), t = c.querySelector('.tv-open-t'), i = t.querySelector('i'), v = c.querySelector('.tv-open-v');
            return { strip: g(b).backgroundColor, stripWide: b.getBoundingClientRect().width >= box.width - 2, label: g(i).color, labelOwnLine: g(i).display, figure: g(t).fontStyle + ' ' + g(t).fontWeight, says: t.textContent, ground: g(c).backgroundColor,
              inside: [b, t, v, c.querySelector('.tv-open-ic')].every((e) => inside(e, box)), wordsFit: v.scrollHeight <= v.clientHeight + 1 && v.scrollWidth <= v.clientWidth + 1, aboveTicker: box.bottom <= tick.top + 2, ends: Math.round(box.bottom) + ' against the ticker at ' + Math.round(tick.top) }; }) }; });
        assert.equal(r.n, 3);
        r.cards.forEach((c, k) => { assert.match(c.says, /^(High|Low) -?\d+°$/, 'card ' + k + ' reads as it did: ' + c.says); assert.equal(c.label, GOLD); assert.equal(c.labelOwnLine, 'block'); assert.equal(c.figure, 'italic 800'); assert.ok(c.inside, 'card ' + k + ': something is outside its card'); assert.ok(c.wordsFit, 'card ' + k + ': its words are cut off'); assert.ok(c.aboveTicker, 'card ' + k + ' runs under the ticker: it ends at ' + c.ends);
          if (wide) { assert.equal(c.strip, BLUE); assert.ok(c.stripWide, 'the strip runs the card\'s width'); assert.equal(c.ground, NAVY); } });
        return r.cards.map((c) => c.says).join(', ');
      });
      if (size.width === 1280) {
        const air = async (id) => { await p.evaluate((id) => { TVM._S.paused = false; TVM._CFG.seg = id; TVM._CFG.fast = true; TVM.go(); }, id);
          await p.waitForFunction((id) => { const st = document.querySelector('#tvEl .tv-stage'); return TVM._S.cur && TVM._S.cur.id === id && st && !st.classList.contains('out') && st.textContent.trim().length > 10; }, id, { timeout: 20000 });
          await p.evaluate(() => { TVM._S.paused = true; TVM._CFG.seg = ''; TVM._CFG.fast = false; }); await p.waitForTimeout(700); };
        await step('Right now, the two periods and the week are in the dress, and the news bar clears Right now\'s panels', async () => {
          const g = `const g = (s) => { const e = document.querySelector(s); return e ? getComputedStyle(e) : null; }, fits = (s, boxSel) => [...document.querySelectorAll(s)].every((e) => { const a = e.getBoundingClientRect(), b = e.closest(boxSel).getBoundingClientRect(); return a.left >= b.left - 1.5 && a.right <= b.right + 1.5 && a.bottom <= b.bottom + 1.5; });`;
          await air('now');
          const now = await p.evaluate(`(() => { ${g} let el = document.querySelector('#tvEl .tv-moment'); el.hidden = false; el.classList.add('in'); el.querySelector('b').textContent = '9:14 AM'; el.querySelector('span').textContent = 'Snow on radar at Oconomowoc';
            const m = el.getBoundingClientRect(), over = [...document.querySelectorAll('#tvEl .tv-now-grid, #tvEl .tv-now-next p, #tvEl .tv-now-main')].filter((x) => { const r = x.getBoundingClientRect(); return r.width && m.left < r.right && r.left < m.right && m.top < r.bottom - 1 && r.top < m.bottom; }).length, tick = document.querySelector('#tvEl .tv-tick').getBoundingClientRect();
            const out = { label: g('#tvEl .tv-now-grid .tv-k').color, figure: g('#tvEl .tv-now-grid .tv-v').fontStyle, hero: g('#tvEl .tv-now-t').fontStyle + ' ' + g('#tvEl .tv-now-t').fontWeight, fit: fits('#tvEl .tv-now-grid .tv-v, #tvEl .tv-now-grid .tv-k', '.tv-now-grid'), strip: g('#tvEl .tv-now-next b') ? g('#tvEl .tv-now-next b').backgroundColor : 'none', over, inTicker: m.top >= tick.top - 1 && m.bottom <= tick.bottom + 1 }; el.hidden = true; return out; })()`);
          assert.deepEqual(now, { label: GOLD, figure: 'italic', hero: 'italic 800', fit: true, strip: now.strip === 'none' ? 'none' : BLUE, over: 0, inTicker: true });
          await air('outlook');
          const duo = await p.evaluate(`(() => { ${g} return { strip: g('#tvEl .tv-duo h2').backgroundColor, label: g('#tvEl .tv-duo-temp b').color, figure: g('#tvEl .tv-duo-temp').fontStyle, ground: g('#tvEl .tv-duo section').backgroundColor, fit: fits('#tvEl .tv-duo h2, #tvEl .tv-duo-temp, #tvEl .tv-duo p, #tvEl .tv-duo footer', 'section') }; })()`);
          assert.deepEqual(duo, { strip: BLUE, label: GOLD, figure: 'italic', ground: NAVY, fit: true });
          await air('forecast');
          const week = await p.evaluate(`(() => { ${g} const names = [...document.querySelectorAll('#tvEl .tv-week .tv-day-n')]; return { n: names.length, today: getComputedStyle(names[0]).backgroundColor, rest: getComputedStyle(names[1]).backgroundColor, whole: names.every((e) => e.scrollWidth <= e.clientWidth + 1), fit: fits('#tvEl .tv-week .tv-day > *', '.tv-day') }; })()`);
          assert.deepEqual(week, { n: 7, today: GOLD, rest: BLUE, whole: true, fit: true });
        });
        await step('the ident has the frame when a round turns over by itself, and at no other time', async () => {
          const st = () => p.evaluate(() => { const e = document.querySelector('#tvEl .tv-ident'), v = !e.hidden && getComputedStyle(e).display !== 'none', r = (s) => e.querySelector(s).getBoundingClientRect(), fr = document.querySelector('#tvEl .tv-c').getBoundingClientRect();
            return { on: v, live: TVM._ident.on(), shown: TVM._ident.shown(), cur: TVM._S.cur && TVM._S.cur.id, tab: e.querySelector('.tv-ident-tab span').textContent, fits: !v || [r('.tv-ident-mark'), r('.tv-ident-tab')].every((a) => a.left >= fr.left && a.right <= fr.right && a.width > 60), covers: !v || (e.getBoundingClientRect().width >= fr.width - 1 && e.getBoundingClientRect().height >= fr.height - 1) }; });
          /* the last screen of the round is on air; what comes next is the round's first */
          const last = (auto, pre) => p.evaluate(([auto, pre]) => { TVM._S.paused = false; TVM._CFG.seg = ''; TVM._CFG.fast = false; if (pre) pre = new Function(pre)(); const l = TVM._rundown(); TVM._S.prev = l[l.length - 1]; TVM._S.cur = l[l.length - 1]; const was = TVM._S.cycle || 0; TVM.go(1, auto); return { first: l[0].id, turned: (TVM._S.cycle || 0) === was + 1 }; }, [auto, pre || '']);
          let r = await last(true), a = await st();
          assert.ok(r.turned, 'the round turned over'); assert.ok(a.on && a.live, 'the ident is up'); assert.equal(a.tab, 'My Weather \u00B7 ' + (await p.evaluate(() => TVM._ident.name().split(' \u00B7 ')[1]))); assert.ok(a.fits, 'the mark and the tab are inside the frame'); assert.ok(a.covers, 'it has the whole frame'); assert.notEqual(a.cur, undefined);
          const n0 = a.shown; await p.waitForFunction(() => !TVM._ident.on(), null, { timeout: 8000 }); a = await st(); assert.equal(a.on, false, 'it is gone when the round opens'); assert.equal(a.cur, r.first, 'and the round\'s first screen is on');
          /* Next takes it off at once */
          r = await last(true); assert.ok((await st()).on); await p.evaluate(() => TVM.go(1)); a = await st(); assert.equal(a.on, false, 'a step by hand takes it off');
          /* stepping on by hand, one screen held, a warning, a tornado warning, the look before, and &ident=0: none */
          const none = async (label, auto, pre, post) => { const before = (await st()).shown; await last(auto, pre); const b = await st(); if (post) await p.evaluate(post); assert.equal(b.on, false, label + ': the ident came up'); assert.equal(b.shown, before, label); };
          await none('stepping on by hand', false);
          await none('a warning in effect', true, `TVM._S.alerts = [{ event: 'Winter Storm Warning', status: 'Actual', ends: Date.now() + 6 * 36e5, area: 'Waukesha', desc: '* WHAT...Heavy snow.' }];`, () => { TVM._S.alerts = []; });
          await none('a tornado warning\'s frame', true, `document.getElementById('tvEl').classList.add('tornado');`, () => document.getElementById('tvEl').classList.remove('tornado'));
          await none('the look before', true, `document.getElementById('tvEl').classList.remove('mq');`, () => document.getElementById('tvEl').classList.add('mq'));
          await none('turned off in the link', true, `TVM._CFG.ident = false;`, () => { TVM._CFG.ident = true; });
          await p.evaluate(() => { TVM._CFG.fast = true; }); await none('a test\'s fast clock', true, `TVM._CFG.fast = true;`, () => { TVM._CFG.fast = false; });
          await p.evaluate(() => { TVM._S.paused = true; });
          return 'shown ' + (n0) + ' time, then once more and cut';
        });
        await step('the Why now tab stands clear of the act rail and its bars', async () => {
          /* the whole rundown, so the rail shows every act (a single screen held shows one) */
          await p.evaluate(() => { TVM._S.paused = false; TVM._CFG.seg = ''; TVM._CFG.fast = true; TVM._S.prev = null; TVM.go(); });
          await p.waitForFunction(() => { const st = document.querySelector('#tvEl .tv-stage'); return TVM._S.cur && TVM._S.cur.id === 'open' && TVM._S.dur > 0 && st && !st.classList.contains('out') && document.querySelectorAll('#tvEl .tv-act').length > 1; }, null, { timeout: 20000 });
          const r = await p.evaluate(() => { TVM._S.paused = true; TVM._CFG.fast = false; const w = document.querySelector('#tvEl .tv-why').getBoundingClientRect(), parts = [...document.querySelectorAll('#tvEl .tv-act b, #tvEl .tv-act i')].map((e) => e.getBoundingClientRect());
            return { acts: document.querySelectorAll('#tvEl .tv-act').length, tab: getComputedStyle(document.querySelector('#tvEl .tv-why')).backgroundColor, says: document.querySelector('#tvEl .tv-why').textContent.length > 3, over: parts.filter((a) => a.width && a.left < w.right && w.left < a.right && a.top < w.bottom - 0.5 && w.top + 0.5 < a.bottom).length, title: (() => { const t = document.querySelector('#tvEl .tv-h').getBoundingClientRect(); return w.bottom <= t.top + 1; })() }; });
          assert.ok(r.acts >= 2, 'the rail has its acts'); assert.equal(r.tab, BLUE); assert.ok(r.says); assert.equal(r.over, 0, 'the tab lies over the rail'); assert.ok(r.title, 'the tab lies over the title'); return r.acts + ' acts';
        });
        await step('an alert\'s red header still wins, a tornado warning takes all of it off, and the class off is the look before', async () => {
          const r = await p.evaluate(() => { const root = document.getElementById('tvEl'), g = (s, pe) => getComputedStyle(document.querySelector(s), pe || null), out = {};
            root.classList.add('alerting'); out.alertHeader = g('#tvEl .tv-top').backgroundImage !== 'none'; out.alertClock = g('#tvEl .tv-clock').backgroundColor; root.classList.remove('alerting');
            root.classList.add('tornado'); out.torClock = g('#tvEl .tv-clock').transform; out.torCaps = g('#tvEl .tv-h').textTransform; out.torLine = g('#tvEl .tv-top', '::after').content; out.torTabs = g('#tvEl .tv-modes button').transform; root.classList.remove('tornado');
            root.classList.remove('mq'); out.plainClock = g('#tvEl .tv-clock').transform; out.plainTop = g('#tvEl .tv-top').backgroundImage !== 'none'; out.plainCaps = g('#tvEl .tv-h').textTransform; out.plainTopper = getComputedStyle(document.querySelector('#tvEl .tv-open-k')).display; root.classList.add('mq'); return out; });
          assert.deepEqual(r, { alertHeader: true, alertClock: 'rgb(255, 200, 61)', torClock: 'none', torCaps: 'none', torLine: 'none', torTabs: 'none', plainClock: 'none', plainTop: true, plainCaps: 'none', plainTopper: 'inline' });
        });
      }
      await step('the ident fits the frame at ' + tag, async () => {
        const r = await p.evaluate(() => new Promise((res) => { TVM._ident.play(() => {}); setTimeout(() => { const e = document.querySelector('#tvEl .tv-ident'), fr = document.querySelector('#tvEl .tv-c').getBoundingClientRect(), b = (s) => e.querySelector(s).getBoundingClientRect(), m = b('.tv-ident-mark'), t = b('.tv-ident-tab'), span = e.querySelector('.tv-ident-tab span');
          const out = { up: !e.hidden, mark: m.left >= fr.left && m.right <= fr.right && m.width > 80, tab: t.left >= fr.left && t.right <= fr.right, whole: span.scrollWidth <= span.clientWidth + 1, under: t.top >= m.bottom - 2, says: span.textContent }; TVM._ident.cut(); out.cut = e.hidden; res(out); }, 1500); }));
        assert.deepEqual({ up: r.up, mark: r.mark, tab: r.tab, whole: r.whole, under: r.under, cut: r.cut }, { up: true, mark: true, tab: true, whole: true, under: true, cut: true }); return r.says;
      });
      await p.close();
    }
    await step('no script errors', () => assert.deepEqual(errors, []));
  } finally { await browser.close(); }
  const failed = results.filter((x) => !x).length; console.log(failed ? `${failed} FAILED of ${results.length}` : `PASS: ${results.length} checks`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
