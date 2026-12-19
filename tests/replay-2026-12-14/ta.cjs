const H = require('./harness.cjs');
(async () => {
  const [base, W, Hh, tag, og] = process.argv.slice(2);
  const h = await H.open(base, '2026-12-15T00:27:00Z', W, Hh, { ogDown: og === 'down' }), page = h.page;
  await page.goto(base + '/#severe', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => typeof SEVL !== 'undefined' && SEVL.on() && SEVL._S.d.warn && USNOW._state.d.radar, null, { timeout: 90000 });
  await H.sleep(5000);
  const st = () => page.evaluate(() => { var S = SEVL._S, U = USNOW._state; var stg = document.querySelector('#homeEl .usn-stage').getBoundingClientRect(); return { now: new Date().toISOString().slice(11, 19), warn: S.d.warn.length, lsr: (S.d.lsr || []).length, lsrKinds: (S.d.lsr || []).reduce((a, r) => { a[r.text] = (a[r.text] || 0) + 1; return a; }, {}), radar: U.d.radar && [U.d.radar.src, new Date(U.d.radar.t).toISOString().slice(11, 16)], stage: [Math.round(stg.width), Math.round(stg.height)], status: document.querySelector('.usn-status').textContent }; });
  console.log(JSON.stringify(await st())); await h.shot(tag + '_a1_arrive');
  await page.locator('#usnEvents .sv-card').first().click(); await H.sleep(5000);
  console.log('detail has text:', await page.evaluate(() => { var d = document.querySelector('#usnEvents details.sv-txt'); return d ? d.querySelector('pre').textContent.slice(0, 90) : null; }));
  await page.evaluate(() => { var d = document.querySelector('#usnEvents details.sv-txt'); if (d) d.open = true; });
  await h.shot(tag + '_a2_picked');
  // 65 seconds on: the warnings were asked for again, the radar too, and the open text stayed open
  await H.sleep(process.env.QUICK ? 3000 : 65000);
  console.log(JSON.stringify(await st()));
  console.log('text still open:', await page.evaluate(() => { var d = document.querySelector('#usnEvents details.sv-txt'); return d ? d.open : null; }), 'sharp:', await page.evaluate(() => { var U = USNOW._state; return !!(U.rz && U.d.radar && U.rz.t === U.d.radar.t); }));
  await h.shot(tag + '_a3_later');
  console.log('errors', JSON.stringify(h.errs.slice(0, 5))); console.log('log', h.log.join(' | ').slice(0, 900));
  await h.b.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
