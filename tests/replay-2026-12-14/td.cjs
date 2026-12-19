// Storm view: other storms, options, portrait, close and reopen
const H = require('./harness.cjs');
(async () => {
  const [base, W, Hh, tag] = process.argv.slice(2);
  const opt = { live: true }, h = await H.open(base, '2026-12-15T00:27:00Z', W, Hh, opt), page = h.page;
  await page.goto(base + '/#severe', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => typeof SEVL !== 'undefined' && SEVL.on() && SEVL._S.d.warn && SEVL._S.d.warn.length && typeof STORMV !== 'undefined', null, { timeout: 90000 });
  await H.sleep(3000);
  await page.evaluate(() => SEVL.follow(SEVL._S.list[0].key));
  const st = () => page.evaluate(() => { var S = STORMV._S; return { key: S.key, site: S.site && S.site.id + ' ' + Math.round(S.site.mi) + 'mi', frames: S.frames.length, newest: S.frames.length ? new Date(S.frames[S.frames.length - 1].t).toISOString().slice(11, 19) : null, busy: S.radBusy, err: S.radErr, V: S.V && [S.V.w, S.V.h, S.V.cw, S.V.ch], hash: location.hash, follow: SEVL._S.follow && SEVL._S.follow.key, panes: Array.prototype.map.call(document.querySelectorAll('.stv-pane'), p => p.hidden ? 'hidden' : Math.round(p.getBoundingClientRect().width) + 'x' + Math.round(p.getBoundingClientRect().height)), path: (document.querySelector('.stv-path') || { innerText: '' }).innerText.replace(/\n/g, ' ') }; });
  const wait = async () => { let s; for (let i = 0; i < 60; i++) { await H.sleep(1000); s = await st(); if (s.frames && !s.busy) break; } return s; };
  console.log('1', JSON.stringify(await wait())); await H.sleep(1500); await h.shot(tag + '_d1');
  // storm-relative
  await page.locator('.stv-srv').click(); await H.sleep(800); console.log('srv caption:', await page.evaluate(() => document.querySelector('.stv-pane[data-m="VEL"] .stv-cap').textContent)); await h.shot(tag + '_d2_srv');
  // zoom in twice
  await page.locator('[data-stv="in"]').click(); await H.sleep(600); await page.locator('[data-stv="in"]').click(); await H.sleep(1500); console.log('zoomed half', await page.evaluate(() => STORMV._S.half)); await h.shot(tag + '_d3_zoom');
  // tap the map for a reading
  const box = await page.locator('.stv-pane[data-m="REF"] .stv-map').boundingBox(); await page.mouse.click(box.x + box.width * 0.42, box.y + box.height * 0.55); await H.sleep(700);
  console.log('tap:', (await page.evaluate(() => { var p = document.querySelector('.stv .map-pop'); return p ? p.innerText.replace(/\n+/g, ' | ') : null; })));
  await h.shot(tag + '_d4_tap'); await page.keyboard.press('Escape'); await H.sleep(300); console.log('after Esc: popup', await page.evaluate(() => !!document.querySelector('.stv .map-pop')), 'on', await page.evaluate(() => STORMV.on()));
  // drag the map
  await page.mouse.move(box.x + 200, box.y + 300); await page.mouse.down(); await page.mouse.move(box.x + 120, box.y + 380, { steps: 6 }); await page.mouse.up(); await H.sleep(1200);
  console.log('after drag: free', await page.evaluate(() => STORMV._S.free), 'home shown', await page.evaluate(() => document.querySelector('.stv-home').style.display !== 'none'));
  await page.locator('.stv-home').click(); await H.sleep(900); console.log('re-centred: free', await page.evaluate(() => STORMV._S.free));
  // the next storm
  await page.locator('[data-stv="next"]').click(); console.log('2', JSON.stringify(await wait())); await H.sleep(2500); await h.shot(tag + '_d5_next');
  console.log('rail 2:', (await page.evaluate(() => document.querySelector('.stv-rail').innerText)).replace(/\n+/g, ' | ').slice(0, 500));
  // loop
  await page.locator('.stv-play').click(); await H.sleep(2500); console.log('looping:', await page.evaluate(() => !!STORMV._S.play), await page.evaluate(() => document.querySelector('.stv-time').textContent)); await page.locator('.stv-play').click();
  // close, and back to the board
  await page.locator('[data-stv="close"]').click(); await H.sleep(1500); console.log('closed:', JSON.stringify(await page.evaluate(() => ({ on: STORMV.on(), hash: location.hash, follow: SEVL._S.follow && SEVL._S.follow.key, sel: SEVL._S.sel, btns: Array.prototype.map.call(document.querySelectorAll('#usnEvents .ev-detail .btn'), b => b.textContent), hidden: document.getElementById('stormView').hidden, scroll: document.documentElement.classList.contains('stv-open') }))));
  await h.shot(tag + '_d6_closed');
  await page.locator('#usnEvents [data-sv-storm]').click(); console.log('3 reopened', JSON.stringify(await wait()));
  console.log('errors', JSON.stringify(h.errs.slice(0, 6)));
  await page.unrouteAll({ behavior: 'ignoreErrors' }); await h.b.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
