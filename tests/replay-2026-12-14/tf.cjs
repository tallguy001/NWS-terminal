// the deep link (#storm=<warning>) and a warning that ends while Storm view is up
const H = require('./harness.cjs');
(async () => {
  const base = 'http://127.0.0.1:8781';
  const h = await H.open(base, '2026-12-15T00:27:00Z', 1376, 1032, { live: true }), page = h.page;
  await page.goto(base + '/#storm=khun-tow-0021', { waitUntil: 'domcontentloaded' });
  let ok = false; for (let i = 0; i < 60; i++) { await H.sleep(1000); if (await page.evaluate(() => typeof STORMV !== 'undefined' && STORMV.on() && STORMV._S.frames.length > 0)) { ok = true; break; } }
  console.log('deep link opened:', ok, JSON.stringify(await page.evaluate(() => ({ hash: location.hash, key: STORMV._S.key, follow: SEVL._S.follow && SEVL._S.follow.key, title: document.querySelector('.stv-title').textContent }))));
  // an unknown warning in the link: Severe live, no Storm view, no error
  await page.goto(base + '/#storm=kxxx-tow-9999', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' }); await H.sleep(9000);
  console.log('unknown key:', JSON.stringify(await page.evaluate(() => ({ on: STORMV.on(), sev: SEVL.on(), hash: location.hash, n: SEVL._S.list.length }))));
  console.log('errors', JSON.stringify(h.errs.slice(0, 5)));
  await page.unrouteAll({ behavior: 'ignoreErrors' }); await h.b.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
