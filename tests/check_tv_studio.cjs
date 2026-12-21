'use strict';
// Terminal TV 2.0. Exercise the browser UI, rendering, timing and HRMAP against
// the same deterministic weather as check_tv. No external requests are allowed.
const assert = require('node:assert/strict');
const {launch} = require('./lib.cjs');
const {setupTV} = require('./check_tv.cjs');

async function studio(browser, base) {
  const page = await browser.newPage({viewport:{width:1366,height:992},hasTouch:true,serviceWorkers:'block'});
  const errors = [];
  page.on('pageerror', e=>errors.push(e.message));
  await page.route('**/*', r=>{
    const u = new URL(r.request().url());
    if (u.searchParams.get('request')==='GetMap' || u.href.includes('exportImage'))
      return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="3" fill="green"/></svg>'});
    if (u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)) return r.continue();
    return r.abort();
  });
  await page.goto(base+'/',{waitUntil:'domcontentloaded'});
  await page.evaluate(setupTV);
  const waitFor = fn=>page.waitForFunction(fn,null,{timeout:12000});
  const ready = async id=>page.waitForFunction(id=>TVM._S.cur?.id===id && TVM._S.dur>0 &&
    !document.querySelector('.tv-stage').classList.contains('out'),id,{timeout:12000});
  const show = async id=>{
    await page.evaluate(id=>{TVM._CFG.seg=id;TVM.go(0);},id);
    await ready(id);
  };
  const tune = async mode=>{
    await page.locator('[data-program-choice="'+mode+'"]').tap();
    await ready('open');
    assert.equal(new URLSearchParams(page.url().split('#')[1]).get('mode'),mode);
    assert.equal(await page.locator('.tv-modes [aria-pressed=true]').getAttribute('data-program-choice'),mode);
    assert.equal(await page.evaluate(()=>TVM._CFG.seg),'');
    return page.evaluate(()=>TVM._rundown().map(s=>s.id));
  };
  await ready('models');
  assert.match(await page.locator('.tv-compare').innerText(),/of 6 models/);
  assert.equal(await page.locator('#tvEl').getAttribute('data-program'),'local');
  const pro = await tune('pro');
  assert.deepEqual(pro.slice(0,4),['open','event','snow','models']);
  assert.ok(pro.includes('xsec') && pro.includes('velocity'));
  const storm = await tune('storm');
  assert.deepEqual(storm.slice(0,4),['open','now','radar','future']);
  assert.ok(!storm.includes('almanac'));
  const local = await tune('local');
  assert.deepEqual(local.slice(0,3),['open','event','snow']);
  assert.ok(local.includes('regional') && local.includes('nationalRadar'));
  assert.equal(await page.evaluate(()=>TVM._S.paused),true);
  console.log('TV 2.0: three touch presets, deep links, storm order and model headline passed');

  // Automatic recaps must not consume the next regular item or override manual navigation.
  await page.evaluate(()=>{
    const S=TVM._S;
    S.prev=TVM._rundown().find(s=>s.id==='hourly');S.sinceB=0;S.lastLocal=Date.now()-120000;
    TVM.go(1,true);
  });
  await ready('update');
  await page.evaluate(()=>TVM.go(1));
  await ready('outlook');
  assert.deepEqual(await page.locator('.tv-duo h2').allTextContents(),['Tonight','Monday']);
  await page.evaluate(()=>{
    delete TVM._CFG.evt;
    window._hourlyPeriods.forEach(p=>{p.probabilityOfPrecipitation.value=0;p.shortForecast='Mostly Clear';p.temperature=42;});
    TVM._EX.grid=null;TVM._EVT.dirty=true;
  });
  const starts=await page.evaluate(()=>{
    const t={};let at=0;
    for(const s of TVM._rundown()) {t[s.id]=at;at+=typeof s.len==='function'?s.len():s.len;}
    return t;
  });
  assert.ok(starts.forecast<=90 && starts.outlook<starts.forecast && starts.hourly<starts.outlook);
  assert.match(await page.locator('.tv-tick-track').textContent(),/Oconomowoc forecast/);
  console.log('TV 2.0: recap resumes at outlook, quiet week at '+starts.forecast+'s, local ticker passed');

  // Check the iPad when rotated mid-segment, including the fallback fonts used offline.
  const sizes=[[1920,1080],[1366,992],[1180,820],[1024,768],[820,1180],[1024,1366]];
  const ids=['open','now','hourly','outlook','forecast','models','event'];
  await page.evaluate(async()=>{window.__storm({start:10,len:16});await window.__models();});
  for (const id of ids) {
    await show(id);
    // Measure settled content, excluding the short entrance animation. Keep all loop timers real.
    await page.evaluate(()=>{
      for (const a of document.querySelector(".tv-stage").getAnimations({subtree:true}))
        if (a.effect.getTiming().iterations===1) a.finish();
    });
    for(const [width,height] of sizes) {
      await page.setViewportSize({width,height});
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      const bad=await page.evaluate(()=>{
        const q=s=>document.querySelector('#tvEl '+s),rect=s=>q(s).getBoundingClientRect(),bad=[];
        const stage=rect('.tv-main');
        if(rect('.tv-title').bottom>stage.top+1 || rect('.tv-ctl').bottom>=rect('.tv-modes').top+1 ||
          rect('.tv-slab').right>rect('.tv-ctl').left || stage.bottom>rect('.tv-tick').top+1) bad.push('frame');
        const sel='.tv-story,.tv-open-pt,.tv-now-next,.tv-hours-list,.tv-hr,.tv-duo section,.tv-day,.tv-stage .tv-stamp,.md-facts,.tl-facts';
        for(const el of q('.tv-stage').querySelectorAll(sel)) {
          const b=el.getBoundingClientRect();
          if(!b.width || !b.height) continue;
          if(b.left<-1||b.right>innerWidth+1||b.top<stage.top-1||b.bottom>stage.bottom+1 ||
             el.scrollWidth>el.clientWidth+2 || el.scrollHeight>el.clientHeight+3)
            bad.push([el.className||el.tagName,Math.round(b.bottom-stage.bottom),el.scrollWidth-el.clientWidth,el.scrollHeight-el.clientHeight]);
        }
        if(q('.tv-hr') && (!!rect('.tv-hours-list').width)!==(innerHeight>innerWidth)) bad.push('hourly orientation');
        return bad;
      });
      assert.deepEqual(bad,[],id+' '+width+'x'+height+': '+JSON.stringify(bad));
    }
  }
  console.log('TV 2.0: '+ids.length*sizes.length+' layouts passed');
  await page.setViewportSize({width:1180,height:820});
  await page.evaluate(()=>{
    const m=HRMAP._state('radar'), original=window.netFetch, now=Date.now();
    const times=Array.from({length:13},(_,i)=>new Date(now-(12-i)*300000).toISOString());
    window.netFetch=u=>String(u).includes('GetCapabilities') ?
      Promise.resolve(new Response('<Name>kmkx_sr_bref</Name><Dimension>'+times.join(',')+'</Dimension>')) :
      String(u).includes('ImageServer') ? Promise.resolve(Response.json({timeInfo:{timeExtent:[now-36e5,now]}})) : original(u);
    TVM._CFG.broadcast=true;m.weak=true;m.warn=false;m.long=false;
  });
  for (const [id,view,half] of [['nationalRadar','us'],['regional','loc',380],['radar','loc',120]]) {
    await show(id);
    const m=await page.evaluate(()=>{const {view,half,ltg,base}=HRMAP._state('radar');return {view,half,ltg,base};});
    assert.equal(m.view,view);if (half) assert.equal(m.half,half);
    assert.equal(m.ltg,false);assert.equal(m.base,id==='radar'?'site':'radar');
    assert.equal(await page.locator('.tv-frame').getAttribute('data-type'),'Observed radar');
  }
  console.log('TV 2.0: national, regional and local radar framing, observed timestamps and broadcast restrictions passed');
  await page.locator('.tv-stage').tap();
  await page.locator('[data-tv=music]').tap();
  await waitFor(()=>TVM._music._M.started);
  await page.evaluate(()=>TVM._music._next());
  await waitFor(()=>TVM._music._M.els.length===2 && TVM._music._M.els.every(a=>!a.paused));
  await page.evaluate(()=>{
    window.WARNG.load=()=>new Promise(()=>{});
    TVM._CFG.seg='';TVM._S.alerts=[{id:'sim',event:'Severe Thunderstorm Warning',status:'Actual',ends:Date.now()+36e5,area:'Test only',inst:'Exercise only.'}];
    TVM._crawl();TVM.go(1);
  });
  await ready('alert');
  assert.equal(await page.locator('#tvEl').getAttribute('data-program'),'storm');
  assert.equal(await page.locator('.tv-tick').isVisible(),false);
  assert.ok(await page.evaluate(()=>TVM._music._M.els.every(a=>a.muted && a.paused)));
  await page.evaluate(()=>{TVM._S.alerts=[];TVM._crawl();});
  assert.equal(await page.locator('#tvEl').getAttribute('data-program'),'local');
  assert.equal(await page.locator('.tv-tick').isVisible(),true);
  await waitFor(()=>TVM._music._M.els.filter(a=>!a.muted && !a.paused).length===1);
  assert.deepEqual(errors,[]);
  console.log('TV 2.0: warning interruption, mute during crossfade, channel, audio and ticker recovery passed');
  await page.close();
}
(async()=>{
  const browser=await launch(false);
  try {await studio(browser,process.argv[2]);} finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
