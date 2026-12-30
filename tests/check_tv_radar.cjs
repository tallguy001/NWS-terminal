'use strict';
// Exercise real HRMAP loading, frame changes and TV navigation without contacting NOAA.
// Hold the newest of 12 local KMKX images longer than a quiet radar slot.
const assert = require('node:assert/strict');
const {launch} = require('./lib.cjs');
const {setupTV} = require('./check_tv.cjs');

async function radarPage(browser, base, warm, older=false) {
  const page = await browser.newPage({viewport:{width:1366,height:992}, serviceWorkers:'block'});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let release, requested = 0;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/*', async route => {
    const u = new URL(route.request().url());
    // Iowa State's storm-cell feed never answers here. The radar picture must not wait for it.
    if (u.href.includes('nexrad_attr')) return;
    if (u.searchParams.get('request') === 'GetMap') {
      // The first request is the full-resolution still. Only the next 12 are the loop.
      ++requested;
      if (older ? requested>=8 : requested===2) await held;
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
  if (older) await page.waitForFunction(()=>HRMAP._state('radar').timer && HRMAP._state('radar').frames.length===6);
  else await page.waitForFunction(() => /Loading 11 of 12/.test(document.querySelector('#hrMap-radar [data-play]')?.textContent));
  return {page, release, errors};
}

async function slowLoop(browser, base) {
  const {page, release, errors} = await radarPage(browser,base,false);
  try {
    const seq = await page.evaluate(() => TVM._S.seq);
    await page.waitForTimeout(14000);
    assert.equal(await page.evaluate(() => TVM._S.seq),seq,'TV left before the images arrived');
    assert.equal(await page.locator('.tv-next.on').count(),0,'no next card during buffering');
    assert.match(await page.locator('.tv-rail .tv-stamp').innerText(),/11 of 12/);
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
    assert.deepEqual(shown.slice(-24), Array.from({length:24},(_,i)=>i%12),'two full visible passes');
    assert.equal(shown.at(-1),11,'end on newest scan');
    assert.deepEqual(errors,[]);
    console.log('TV radar: 14 s load, '+shown.length+' frames shown, last scan 12 of 12');
  } finally { release(); await page.close(); }
}

async function progressive(browser,base) {
  const {page,release,errors}=await radarPage(browser,base,false,true);
  try {
    const state=()=>page.evaluate(()=>HRMAP._state('radar').frames.map(f=>f.at));
    const first=await state();
    assert.equal(first.length,6);
    assert.ok(first.every((t,i)=>!i||t>first[i-1]));
    await page.evaluate(()=>{
      const s=HRMAP._state('radar');
      window.visible=[];
      new MutationObserver(()=>{
        const last=window.visible.at(-1);
        if (!last || last[0]!==s.frames.length || last[1]!==s.idx) window.visible.push([s.frames.length,s.idx]);
      }).observe(document.querySelector('#hrMap-radar .hr-time'),{childList:true});
    });
    await page.waitForFunction(()=>HRMAP._state('radar').idx>0);
    // The app looks for a newer scan every minute, and when it comes back to the front. On TV that look used to redraw the
    // map as an ordinary radar: the winter colours went, and the scans still downloading never joined the loop.
    const look=await page.evaluate(async()=>{
      const m=HRMAP._state('radar'), seq=m.seq, rules=JSON.stringify(m.tvLoop), old=window.netFetch;
      const times=Array.from({length:26},(_,i)=>new Date(Date.now()-(25-i)*300000+120000).toISOString());
      window.netFetch=u=>String(u).includes('GetCapabilities')?Promise.resolve(new Response('<Name>kmkx_sr_bref</Name><Dimension>'+times.join(',')+'</Dimension>')):old(u);
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise(r=>setTimeout(r,1700));
      window.netFetch=old;
      return {same:m.seq===seq,rules:JSON.stringify(m.tvLoop)===rules && rules!=='null'};
    });
    assert.deepEqual(look,{same:true,rules:true},'a look for newer scans leaves the TV loop alone');
    release();
    await page.waitForFunction(()=>HRMAP._state('radar').frames.length===12);
    const full=await state();
    assert.equal(first[0],full[0]);assert.equal(first.at(-1),full.at(-1));
    const history=await page.evaluate(()=>window.visible);
    const i=history.findIndex(x=>x[0]===12);
    assert.deepEqual(history.slice(i-1,i+1),[[6,5],[12,0]],'add frames at a pass boundary');
    await page.waitForFunction(()=>TVM._S.cur.id!=='radar',null,{timeout:30000});
    const end=await page.evaluate(()=>window.visible.filter(x=>x[0]===12).map(x=>x[1]));
    assert.deepEqual(end.slice(-24),Array.from({length:24},(_,i)=>i%12));
    assert.deepEqual(errors,[]);
    console.log('PASS six scans while the rest download, 12 at a boundary, two full passes finishing on newest');
  } finally { release(); await page.close(); }
}

async function prewarm(browser, base) {
  const {page,release,errors} = await radarPage(browser,base,true);
  try {
    assert.equal(await page.evaluate(() => TVM._S.cur.id),'now','buffer while Now is on screen');
    const seq = await page.evaluate(() => HRMAP._state('radar').seq);
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('.tv-rail .tv-stamp')?.textContent.includes('11 of 12'));
    assert.equal(await page.evaluate(() => HRMAP._state('radar').seq),seq,'reuse the pending load');
    await page.keyboard.press('Space');
    await page.keyboard.press('Space');
    assert.equal(await page.evaluate(() => TVM._S.dur),0,'resume cannot start a countdown while loading');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => TVM._S.cur.id === 'satellite');
    release();
    await page.waitForTimeout(800);
    assert.equal(await page.evaluate(() => !!HRMAP._state('radar').timer),false,'skip stops radar');
    assert.equal(await page.locator('.tv-h').textContent(),'Satellite','late load cannot overwrite the next title');   // v3.187.0: as written; Marquee shows titles in capitals
    assert.deepEqual(errors,[]);
    console.log('TV radar: preload, resume during loading, manual skip and delayed response passed');
  } finally { release(); await page.close(); }
}

// At iPad size the Storm monitor and the on-air radar are independent.
// Use the application's KTYX lookup, projection, map player and TV scheduler.
async function recovery(browser, base, scenario) {
  const page = await browser.newPage({viewport:{width:1024,height:768},deviceScaleFactor:1.5,
    hasTouch:true,serviceWorkers:'block'});
  const errors=[];
  page.on('pageerror', e=>errors.push(e.message));
  try {
    let missing, inset=Infinity;
    await page.route('**/*', route=>{
      const u=new URL(route.request().url());
      if (decodeURIComponent(u.href).includes('exportImage')) {
        const image=new URL(decodeURIComponent(u.href));
        const width=parseInt(image.searchParams.get('size'),10);
        // The 1,000-unit inset is the narrowest picture asked for. The player's still (1,200) and 4-frame loop (1,400) are wider.
        inset=Math.min(inset,width);
        if ((scenario==='still' && width>1.1*inset) || (scenario==='gap' && width>1260 && width<1650 &&
            image.searchParams.get('time')===String(missing))) return route.abort();
        return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><circle cx="200" cy="150" r="80" fill="#53cf90"/></svg>'});
      }
      if (u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)) return route.continue();
      return route.abort();
    });
    await page.goto(base+'/',{waitUntil:'domcontentloaded'});
    await page.evaluate(setupTV);
    missing=await page.evaluate(scenario=>{
      currentLat=44.067; currentLon=-76.1302; locTimezone='America/New_York';
      window._lastName=window._lastLoc='Chaumont, NY';
      const cfg=TVM._CFG, S=TVM._S, map=HRMAP._state('radar');
      const end=Date.now()-(scenario==='stale'?14:2)*60000;
      window.times=[3,2,1,0].map(i=>end-i*300000);
      const orig=window.netFetch;
      window.station=new Promise(resolve=>window.failStation=()=>resolve({ok:false,status:503}));
      window.netFetch=async (url,...args)=>{
        const u=decodeURIComponent(String(url));
        if (u.includes('nexrad-level2')) {
          window.stationURL=u;
          return window.station;
        }
        if (u.includes('idp_validtime')) return {ok:true,json:async()=>({
          features:window.times.map(idp_validtime=>({attributes:{idp_validtime}}))
        })};
        return orig(url,...args);
      };
      HRMAP._cells.get=async()=>[];
      map.warn=false; map.cells=false; map.long=true; map.fast=true;
      cfg.mode=scenario==='gap'?'pro':'storm'; cfg.seg=''; cfg.broadcast=true; cfg.fast=true;
      S.alerts=[{event:'Winter Weather Advisory',ends:Date.now()+3600000}]; TVM._crawl();
      cfg.nowarm=scenario!=='warm';
      S.paused=true; S.prev=TVM._rundown().find(s=>s.id===(cfg.nowarm?'radar':'now'));
      TVM.go(0);
      return window.times[1];
    },scenario);
    if (scenario==='warm') {
      await page.waitForFunction(()=>window.stationURL && TVM._S.warm?.id==='radar');
      await page.evaluate(()=>window.failStation());
      await page.waitForFunction(()=>HRMAP._state('radar').stillFailed && document.querySelector('.wx-monitor image'));
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(()=>document.querySelector('.tv-stage .hr-frame img.hr-rad') && HRMAP._state('radar').timer);
      assert.match(await page.locator('.tv-sub').textContent(),/NOAA mosaic.*4 scans/);
      assert.equal(await page.locator('.wx-reserve').count(),0);
      assert.deepEqual(errors,[]);
      console.log('TV radar Chaumont: failed preload recovered');
      return;
    }
    await page.waitForFunction(()=>window.stationURL && document.querySelector('.wx-reserve'));
    assert.match(await page.evaluate(()=>window.stationURL),/KTYX/);
    if (scenario==='stale') {
      await page.evaluate(()=>window.failStation());
      await page.waitForFunction(()=>document.querySelector('.tv-sub').textContent==='Radar unavailable');
      assert.equal(await page.locator('.wx-reserve image').count(),0);
      assert.equal(await page.locator('.tv-stage #hrMap-radar').count(),0);
    } else {
      await page.waitForFunction(()=>{
        const panel=document.querySelector('.tv-stage .wx-reserve');
        return panel?.querySelector('image') && getComputedStyle(panel.parentNode).opacity==='1' &&
          panel.querySelector('svg').getBoundingClientRect().width>600;
      });
      assert.match(await page.locator('.wx-reserve').textContent(),/Chaumont/);
      assert.match(await page.locator('.tv-sub').textContent(),/NOAA mosaic · \d+:\d\d/);
      assert.match(await page.locator('.tv-adv').textContent(),/Winter Weather Advisory/); assert.ok(await page.locator('.tv-adv').isVisible()); assert.equal(await page.locator('.tv-crawl').isVisible(),false);   // v3.235.0: an advisory stands in the ticker, not in a bar of its own
      assert.equal(await page.evaluate(()=>TVM._S.dur),0,'loading time is not airtime');
      if (scenario==='interrupt') {
        await page.evaluate(()=>{
          WARNG.load=()=>new Promise(()=>{});
          TVM._S.alerts=[{event:'Severe Thunderstorm Warning',ends:Date.now()+3600000,
            area:'Fixture area',desc:'Test warning',inst:'Test instruction'}];
          TVM._S.warnShown=0; TVM._crawl(); TVM.go(1,false,true);
        });
        await page.waitForSelector('.tv-warning-summary');
        await page.evaluate(()=>window.failStation());
        await page.waitForTimeout(1200);
        assert.equal(await page.locator('.wx-reserve').count(),0);
        assert.equal(await page.locator('.tv-h').textContent(),'Severe Thunderstorm Warning');
      } else {
        if (scenario!=='timeout') await page.evaluate(()=>window.failStation());
        if (scenario==='still') {
          await page.waitForFunction(()=>document.querySelector('.tv-sub').textContent.includes('Latest image only'));
          assert.equal(await page.locator('.wx-reserve image').count(),1);
          assert.equal(await page.locator('.tv-stage #hrMap-radar').count(),0);
        } else {
          await page.waitForFunction(()=>HRMAP._state('radar').timer && document.querySelector('.tv-frame'));
          await page.evaluate(()=>window.failStation()); // a late response cannot replace the loop
          const expected=scenario==='gap'?3:4;
          if (scenario==='gap') {
            // Simulate a busy tablet. Timers still fire while the browser is
            // waiting to render. No second scan may replace an unseen scan.
            const beforePaint=await page.evaluate(async()=>{
              const raf=window.requestAnimationFrame, held=[];
              const map=HRMAP._state('radar'), times=document.querySelector('.tv-stage .hr-time');
              const sequence=[];
              const ob=new MutationObserver(()=>sequence.push(map.idx));
              ob.observe(times,{childList:true});
              window.requestAnimationFrame=fn=>held.push(fn);
              try {
                await new Promise(resolve=>setTimeout(resolve,2750));
                return sequence;
              } finally {
                ob.disconnect();
                window.requestAnimationFrame=raf;
                held.forEach(fn=>raf.call(window,fn));
              }
            });
            assert.equal(beforePaint.length,1,'hold each scan until the browser can paint it');
            console.log('TV radar: held the visible frame across delayed paints');
          }
          await page.waitForFunction(n=>{
            const s=HRMAP._state('radar'), frame=document.querySelectorAll('.tv-stage .hr-frame')[s.idx];
            if (!s.timer || frame?.style.visibility!=='visible' || !frame.querySelector('img.hr-rad')?.naturalWidth) return false;
            (window.seen ||= new Set()).add(s.idx); return window.seen.size===n;
          },expected,{timeout:6000});
          assert.equal(await page.locator('.wx-reserve').count(),0);
          assert.equal(await page.locator('.tv-stage .hr-frame').count(),expected);
          assert.match(await page.locator('.tv-sub').textContent(),new RegExp('NOAA mosaic.*'+expected+' scans'));
          assert.deepEqual(await page.evaluate(()=>HRMAP._state('radar').frames.map(f=>f.at)),
            await page.evaluate(skip=>window.times.filter(t=>t!==skip),scenario==='gap'?missing:null));
        }
      }
    }
    assert.deepEqual(errors,[]);
    console.log('TV radar Chaumont: '+scenario+' passed');
  } finally { await page.close(); }
}


async function run(base) {
  const browser = await launch(false);
  try {
    await slowLoop(browser,base);
    await progressive(browser,base);
    await prewarm(browser,base);
    for (const scenario of ['warm','timeout','gap','still','stale','interrupt']) await recovery(browser,base,scenario);
  }
  finally { await browser.close(); }
}
if (require.main === module) run(process.argv[2]).catch(e => {console.error(e);process.exitCode=1;});
