const H = require('./harness.cjs');
(async () => {
  const [base, W, Hh, tag, iso] = process.argv.slice(2);
  const h = await H.open(base, iso || '2026-12-15T00:27:00Z', W, Hh, { live: true }), page = h.page;
  await page.goto(base + '/#severe', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => typeof SEVL !== 'undefined' && SEVL.on() && SEVL._S.d.warn && SEVL._S.d.warn.length && typeof STORMV !== 'undefined', null, { timeout: 90000 });
  await H.sleep(3000); await page.evaluate(() => SEVL.follow(SEVL._S.list[0].key));
  const wait = async () => { for (let i = 0; i < 60; i++) { await H.sleep(1000); if (await page.evaluate(() => STORMV._S.frames.length && !STORMV._S.radBusy)) break; } await H.sleep(2500); };
  const info = () => page.evaluate(() => { var S = STORMV._S; return { key: S.key, V: S.V && [S.V.w, S.V.h, S.V.cw, S.V.ch], panes: Array.prototype.map.call(document.querySelectorAll('.stv-pane'), p => p.hidden ? 'hidden' : Math.round(p.getBoundingClientRect().width) + 'x' + Math.round(p.getBoundingClientRect().height)), path: (document.querySelector('.stv-path') || { innerText: '(none)' }).innerText.replace(/\n/g, ' '), radar: document.querySelector('.stv-radar-age').textContent, labels: document.querySelectorAll('.stv-pane[data-m="REF"] .stv-over text').length, scrollW: document.documentElement.scrollWidth, vw: innerWidth }; });
  await wait(); console.log('1', JSON.stringify(await info())); await h.shot(tag + '_e1');
  for (let n = 2; n <= 3; n++) { await page.evaluate(() => document.querySelector('[data-stv="next"]').click()); await wait(); console.log(String(n), JSON.stringify(await info())); await h.shot(tag + '_e' + n); }
  console.log('errors', JSON.stringify(h.errs.slice(0, 6)));
  await page.unrouteAll({ behavior: 'ignoreErrors' }); await h.b.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
