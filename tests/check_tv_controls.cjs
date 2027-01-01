'use strict';
/* Terminal TV's controls can be pressed with a finger (v3.190.0), on a made-up evening at six screen sizes.
   (Eleven since v3.249.0: the 2-minute round.) With all ten buttons showing, as on the live site, they had come to 17 px high on an iPad and 8 px on a phone held upright.
   Every button must be at least 44 px high and 100 px wide on the glass, with its words whole and at least 14 px; each can be tapped,
   and so can every channel button while the controls are up; the clock is not covered; the controls stay inside the picture and off the
   ticker. On a television, a laptop and an iPad held on its side they stand over the title and cover nothing below the header; on a phone
   and an iPad held upright they are a sheet under the header. With the narrator's and the writer's buttons away the rows still fill.
     node tests/check_tv_controls.cjs <base url> */
const assert = require('assert');
const results = [], ok = (n, x) => { results.push(true); console.log('  ok    ' + n + (x ? '  (' + x + ')' : '')); }, bad = (n, e) => { results.push(false); console.log('  FAIL  ' + n + ': ' + (e && e.message || e)); };
const step = async (n, f) => { try { ok(n, await f()); } catch (e) { bad(n, e); } };
(async () => {
  const base = (process.argv[2] || '').replace(/\/$/, ''); if (!base) { console.log('usage: node tests/check_tv_controls.cjs <base url>'); process.exit(2); }
  const { launch } = require('./lib.cjs'), { setupTV } = require('./check_tv.cjs'), { fixture, EVENING, BLOCKS } = require('./check_tv_live.cjs');
  const browser = await launch(false), errors = [];
  const SIZES = [[1920, 1080, 'head'], [1280, 720, 'head'], [1180, 820, 'head'], [820, 1180, 'sheet'], [390, 844, 'sheet'], [844, 390, 'sheet']];
  const read = (p) => p.evaluate(async (all) => { const root = document.getElementById('tvEl'), c = root.querySelector('.tv-ctl'), q = (s) => root.querySelector(s), r = (e) => (typeof e === 'string' ? q(e) : e).getBoundingClientRect();
    ['voice', 'writer'].forEach((k) => c.querySelector('[data-tv="' + k + '"]').classList.toggle('hidden', !all));
    q('.tv-stage').click(); await new Promise((res) => setTimeout(res, 450)); for (let i = 0; i < 25 && +getComputedStyle(c).opacity !== 1; i++) await new Promise((res) => setTimeout(res, 60));   // on a busy machine the fade takes longer
    const fr = r('.tv-c'), k = fr.width / q('.tv-c').offsetWidth, box = r(c), bs = [...c.querySelectorAll('button:not(.hidden)')], hit = (b) => { const x = r(b); return document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2) === b; };
    const over = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    return { up: +getComputedStyle(c).opacity === 1, sheet: root.classList.contains('ctl-sheet'), n: bs.length,
      small: bs.filter((b) => r(b).height < 44 || r(b).width < 100).map((b) => b.textContent + ' ' + Math.round(r(b).width) + 'x' + Math.round(r(b).height)),
      cut: bs.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent), type: Math.min(...bs.map((b) => parseFloat(getComputedStyle(b).fontSize) * k)),
      untappable: bs.filter((b) => !hit(b)).map((b) => b.textContent), channels: [...root.querySelectorAll('.tv-modes button')].filter((b) => r(b).width > 0 && !hit(b)).map((b) => b.textContent),
      clock: over(box, r('.tv-clock')), ticker: over(box, r('.tv-tick')), inside: box.left >= fr.left - 1 && box.right <= fr.right + 1 && box.top >= fr.top - 1 && box.bottom <= fr.bottom + 1 && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1,
      belowHeader: box.bottom > r('.tv-top').bottom + 1, underHeader: box.top >= r('.tv-top').bottom - 1, rows: new Set(bs.map((b) => Math.round(r(b).top))).size, ragged: (() => { const rows = {}; bs.forEach((b) => { const t = Math.round(r(b).top); rows[t] = Math.max(rows[t] || 0, r(b).right); }); return Object.values(rows).some((x) => x < box.right - 24); })(), size: Math.round(r(bs[0]).width) + ' by ' + Math.round(r(bs[0]).height) }; }, true);
  try {
    for (const [w, h, want] of SIZES) {
      const p = await browser.newPage({ viewport: { width: w, height: h }, serviceWorkers: 'block', hasTouch: true }); p.on('pageerror', (e) => errors.push(e.message));
      await p.route('**/*', (r) => { const u = new URL(r.request().url()); return u.origin === new URL(base).origin && !/^\/(p|api)\//.test(u.pathname) ? r.continue() : r.abort(); });
      await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); await p.evaluate(setupTV); await p.evaluate(fixture);
      await p.evaluate(`live(17.6,${EVENING},{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS}})`);
      await p.evaluate(() => { TVM._S.paused = false; TVM._CFG.seg = 'open'; TVM._CFG.fast = true; TVM.go(); });
      await p.waitForFunction(() => { const st = document.querySelector('#tvEl .tv-stage'); return TVM._S.cur && TVM._S.cur.id === 'open' && TVM._S.dur > 0 && st && !st.classList.contains('out'); }, null, { timeout: 20000 });
      await p.evaluate(() => { TVM._S.paused = true; return document.fonts.ready; }); await p.waitForTimeout(300);
      await step('eleven buttons a finger can press at ' + w + ' by ' + h, async () => {
        const r = await read(p); assert.ok(r.up, 'the controls came up on a tap'); assert.equal(r.n, 11);
        assert.deepEqual(r.small, [], 'too small to press'); assert.deepEqual(r.cut, [], 'words cut off'); assert.ok(r.type >= 14, 'the words are ' + r.type.toFixed(1) + ' px');
        assert.deepEqual(r.untappable, [], 'cannot be tapped'); assert.deepEqual(r.channels, [], 'a channel button is covered'); assert.equal(r.clock, false, 'the clock is covered'); assert.equal(r.ticker, false, 'the ticker is covered'); assert.ok(r.inside, 'the controls run out of the picture');
        assert.equal(r.sheet ? 'sheet' : 'head', want); if (want === 'head') assert.equal(r.belowHeader, false, 'over the title, nothing below the header is covered'); else assert.ok(r.underHeader, 'the sheet starts under the header');
        assert.equal(r.ragged, false, 'a row stops short'); return r.size + ' px, ' + r.rows + ' rows, ' + (r.sheet ? 'a sheet under the header' : 'over the title');
      });
      if (w === 1180 || w === 390) await step('with nine buttons the rows still fill at ' + w + ' by ' + h, async () => {
        const r = await p.evaluate(async () => { const root = document.getElementById('tvEl'), c = root.querySelector('.tv-ctl'), rr = (e) => e.getBoundingClientRect(); ['voice', 'writer'].forEach((k) => c.querySelector('[data-tv="' + k + '"]').classList.add('hidden'));
          root.querySelector('.tv-stage').click(); await new Promise((res) => setTimeout(res, 450)); const bs = [...c.querySelectorAll('button:not(.hidden)')], box = rr(c), rows = {}; bs.forEach((b) => { const t = Math.round(rr(b).top); rows[t] = Math.max(rows[t] || 0, rr(b).right); });
          return { n: bs.length, small: bs.filter((b) => rr(b).height < 44 || rr(b).width < 100).length, cut: bs.filter((b) => b.scrollWidth > b.clientWidth + 1).length, ragged: Object.values(rows).some((x) => x < box.right - 24), hit: bs.every((b) => { const x = rr(b); return document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2) === b; }) }; });
        assert.deepEqual(r, { n: 9, small: 0, cut: 0, ragged: false, hit: true });
      });
      if (w > 844) await step('on National, with its six channel buttons, at ' + w + ' by ' + h, async () => {   // v3.236.0: the panel ends where the row begins
        await p.evaluate(() => { TVM._CFG.mode = 'national'; TVM._mark(); }); await p.waitForTimeout(300); const r = await read(p); assert.deepEqual(r.small, [], 'too small to press'); assert.deepEqual(r.cut, [], 'words cut off'); assert.deepEqual(r.untappable, []); assert.deepEqual(r.channels, [], 'a channel button is covered'); assert.ok(r.inside); return r.size + ' px, ' + (r.sheet ? 'a sheet under the header' : 'over the title'); });
      await p.close();
    }
    await step('no script errors', () => assert.deepEqual(errors, []));
  } finally { await browser.close(); }
  const failed = results.filter((x) => !x).length; console.log(failed ? `${failed} FAILED of ${results.length}` : `PASS: ${results.length} checks`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
