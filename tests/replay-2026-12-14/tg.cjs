// a warning that ends while Storm view is up
const H = require('./harness.cjs');
(async () => {
  const base = 'http://127.0.0.1:8781';
  const h = await H.open(base, '2026-12-15T00:58:40Z', 1376, 1032, { live: true }), page = h.page;
  await page.goto(base + '/#severe', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof SEVL !== 'undefined' && SEVL.on() && SEVL._S.d.warn && SEVL._S.d.warn.length, null, { timeout: 90000 });
  await H.sleep(2500);
  console.log('list', JSON.stringify(await page.evaluate(() => SEVL._S.list.map(w => w.key + ' ends ' + new Date(w.end).toISOString().slice(11, 16)))));
  const k = await page.evaluate(() => { var w = SEVL._S.list.filter(x => x.key === 'khun-tow-0021')[0] || SEVL._S.list[0]; SEVL.follow(w.key); return w.key; });
  for (let i = 0; i < 6; i++) { await H.sleep(i ? 30000 : 8000);
    console.log(JSON.stringify(await page.evaluate(() => { var S = STORMV._S; return { now: new Date().toISOString().slice(11, 19), on: STORMV.on(), key: S.key, title: document.querySelector('.stv-title').textContent.slice(0, 60), sub: document.querySelector('.stv-sub').textContent.slice(0, 80), note: S.note, follow: SEVL._S.follow && (SEVL._S.follow.key + (SEVL._S.follow.lostAt ? ' lost' : '')), svnote: SEVL._S.note, frames: S.frames.length, path: (document.querySelector('.stv-rail') || {}).textContent.slice(0, 110), hash: location.hash }; })).slice(0, 640)); }
  await h.shot('G_ended');
  console.log('errors', JSON.stringify(h.errs.slice(0, 5)));
  await page.unrouteAll({ behavior: 'ignoreErrors' }); await h.b.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
