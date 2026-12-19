// Storm view on the played-back live feed: the newest low sweep, then new sweeps as they land
const H = require('./harness.cjs');
(async () => {
  const [base, W, Hh, tag, iso, mins] = process.argv.slice(2);
  const opt = { live: true }, h = await H.open(base, iso || '2026-12-15T00:27:00Z', W, Hh, opt), page = h.page;
  await page.goto(base + '/#severe', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => typeof SEVL !== 'undefined' && SEVL.on() && SEVL._S.d.warn && SEVL._S.d.warn.length && typeof STORMV !== 'undefined', null, { timeout: 90000 });
  await H.sleep(3000);
  const t0 = Date.now(); await page.evaluate(() => SEVL.follow(SEVL._S.list[0].key));
  const st = () => page.evaluate(() => { var S = STORMV._S; return { now: new Date().toISOString().slice(11, 19), site: S.site && S.site.id, frames: S.frames.map(x => new Date(x.t).toISOString().slice(11, 19) + (x.live ? 'L' : 'A')), idx: S.idx, busy: S.radBusy, err: S.radErr, hash: location.hash, time: document.querySelector('.stv-time').textContent,
    vols: Object.keys(S.vols).map(k => { var v = S.vols[k]; return k.split('@')[0] + ': pieces ' + v.urls.length + ' read ' + v.read + ' next ' + v.next + ' regular ' + v.regular + ' cuts ' + v.cuts.map(c => c.e + (c.low ? 'L' : c.low === false ? '' : '?') + (c.done ? '' : '~')).join(',') + (v.err ? ' ERR ' + v.err : ''); }), ctr: S.ctr && S.ctr.map(v => +v.toFixed(3)), pos: S.pos && S.pos.map(v => +v.toFixed(3)) }; });
  let s = null, seen = 0; for (let i = 0; i < 90; i++) { await H.sleep(1000); s = await st(); if (s.frames.length && !seen) { seen = 1; console.log('first sweep after', ((Date.now() - t0) / 1000).toFixed(1), 's:', s.frames.join(' '), '|', s.time); } if (s.frames.length && !s.busy) break; }
  console.log('settled after', ((Date.now() - t0) / 1000).toFixed(1), 's', JSON.stringify(s, null, 0)); console.log('bytes of pieces fetched so far', opt.bytes);
  await H.sleep(1500); await h.shot(tag + '_c1_live');
  const end = Date.now() + (+mins || 3) * 60000; let last = s.frames.join(' ');
  while (Date.now() < end) { await H.sleep(10000); s = await st(); const f = s.frames.join(' '); if (f !== last) { console.log(s.now, 'frames:', f, '|', s.time, '| ctr', JSON.stringify(s.ctr)); last = f; } }
  console.log('end', JSON.stringify(s)); console.log('bytes of pieces fetched', opt.bytes, 'pieces', h.log.filter(x => /^piece/.test(x)).length);
  await h.shot(tag + '_c2_later');
  console.log('errors', JSON.stringify(h.errs.slice(0, 6)));
  await page.unrouteAll({ behavior: 'ignoreErrors' }); await h.b.close();
})().catch(e => { console.error('FAIL', e); process.exit(1); });
