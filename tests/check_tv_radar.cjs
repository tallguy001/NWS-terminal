'use strict';
// Exercise real HRMAP loading, frame changes and TV navigation without contacting NOAA.
// Hold the oldest of 25 local KMKX images longer than a quiet radar slot.
const assert = require('node:assert/strict');
const {launch} = require('./lib.cjs');
const {setupTV} = require('./check_tv.cjs');

async function radarPage(browser, base, warm) {
  const page = await browser.newPage({viewport:{width:1366,height:992}, serviceWorkers:'block'});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let release, requested = 0;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.searchParams.get('request') === 'GetMap') {
      // The first request is the full-resolution still. Only the next 25 are the loop.
      if (++requested === 2) await held;
      return route.fulfill({contentType:'image/svg+xml', body:'<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><circle cx="20" cy="20" r="6" fill="green"/></svg>'});
    }
    if (u.origin === new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)) return route.continue();
    return route.abort();
  });
  await page.goto(base+'/',{waitUntil:'domcontentloaded'});
  await page.evaluate(setupTV);
  await page.evaluate(warm => {
    const S = TVM._S, cfg = TVM._CFG, map = HRMAP._state('radar');
    // Observe the real decodes, without substituting an onload for a paint.
    const decode = HTMLImageElement.prototype.decode;
    window.readyImages = new WeakSet();
    HTMLImageElement.prototype.decode = async function () {
      await decode.call(this);
      window.readyImages.add(this);
    };
    const times = Array.from({length:25}, (_,i) => new Date(Date.now() - (24-i)*300000).toISOString());
    const original = window.netFetch;
    window.netFetch = u => String(u).includes('GetCapabilities')
      ? Promise.resolve(new Response('<Name>kmkx_sr_bref</Name><Dimension>'+times.join(',')+'</Dimension>'))
      : original(u);
    map.weak = true; map.warn = false;
    cfg.broadcast = true; cfg.seg = ''; cfg.nowarm = !warm; S.paused = false;
    S.prev = TVM._rundown().find(s => s.id === (warm ? 'now' : 'radar'));
    TVM.go(0);
  }, warm);
  await page.waitForFunction(() => /Loading 24 of 25/.test(document.querySelector('#hrMap-radar [data-play]')?.textContent));
  return {page, release, errors};
}

async function slowLoop(browser, base) {
  const {page, release, errors} = await radarPage(browser,base,false);
  try {
    const seq = await page.evaluate(() => TVM._S.seq);
    await page.waitForTimeout(14000);
    assert.equal(await page.evaluate(() => TVM._S.seq),seq,'TV left before the images arrived');
    assert.equal(await page.locator('.tv-next.on').count(),0,'no next card during buffering');
    assert.match(await page.locator('.tv-rail .tv-stamp').innerText(),/24 of 25/);
    await page.evaluate(() => {
      const card = document.querySelector('#hrMap-radar');
      window.shown = []; window.unready = [];
      new MutationObserver(() => {
        if (TVM._S.cur.id !== 'radar' || !card.closest('.tv-stage:not(.out)')) return;
        const index = [...card.querySelectorAll('.hr-frame')].findIndex(f => f.style.visibility === 'visible' && f.firstElementChild);
        if (index >= 0) {
          window.shown.push(index);
          const im = card.querySelectorAll('.hr-frame')[index].querySelector('img.hr-rad');
          if (!im || !window.readyImages.has(im) || im.decoding !== 'sync') window.unready.push(index);
        }
      }).observe(card.querySelector('.hr-time'),{childList:true});
    });
    const released = Date.now();
    release();
    await page.waitForFunction(n => TVM._S.seq !== n,seq,{timeout:30000});
    const shown = await page.evaluate(() => window.shown);
    assert.ok(Date.now()-released >= 11900,'a full quiet slot after loading');
    assert.deepEqual(await page.evaluate(()=>window.unready),[],'each visible radar image finished decoding');
    assert.deepEqual(shown.slice(0,25), Array.from({length:25},(_,i)=>i),'one full visible pass');
    assert.equal(shown.at(-1),24,'end on newest scan');
    assert.deepEqual(errors,[]);
    console.log('TV radar: 14 s load, '+shown.length+' frames shown, last scan 25 of 25');
  } finally { release(); await page.close(); }
}

async function prewarm(browser, base) {
  const {page,release,errors} = await radarPage(browser,base,true);
  try {
    assert.equal(await page.evaluate(() => TVM._S.cur.id),'now','buffer while Now is on screen');
    const seq = await page.evaluate(() => HRMAP._state('radar').seq);
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('.tv-rail .tv-stamp')?.textContent.includes('24 of 25'));
    assert.equal(await page.evaluate(() => HRMAP._state('radar').seq),seq,'reuse the pending load');
    await page.keyboard.press('Space');
    await page.keyboard.press('Space');
    assert.equal(await page.evaluate(() => TVM._S.dur),0,'resume cannot start a countdown while loading');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => TVM._S.cur.id === 'satellite');
    release();
    await page.waitForTimeout(800);
    assert.equal(await page.evaluate(() => !!HRMAP._state('radar').timer),false,'skip stops radar');
    assert.equal(await page.locator('.tv-h').innerText(),'Satellite','late load cannot overwrite the next title');
    assert.deepEqual(errors,[]);
    console.log('TV radar: preload, resume during loading, manual skip and delayed response passed');
  } finally { release(); await page.close(); }
}

async function run(base) {
  const browser = await launch(false);
  try { await slowLoop(browser,base); await prewarm(browser,base); }
  finally { await browser.close(); }
}
if (require.main === module) run(process.argv[2]).catch(e => {console.error(e);process.exitCode=1;});
