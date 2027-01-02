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
  // v3.177.0: two channels, My Weather and Storm. Pro is My Weather with more detail: its switch is in the controls, and My Weather
  // comes back from Storm with the detail it had.
  const detail = async ()=>{ await page.evaluate(()=>document.getElementById('tvEl').click()); await page.locator('#tvEl [data-tv="detail"]').tap(); };
  const tune = async mode=>{
    if (mode==='pro') await detail();
    else { await page.locator('[data-program-choice="'+mode+'"]').tap(); if (mode==='local' && await page.evaluate(()=>TVM._CFG.mode==='pro')) { await ready('open'); await detail(); } }
    await ready('open');
    assert.equal(new URLSearchParams(page.url().split('#')[1]).get('mode'),mode);
    assert.equal(await page.locator('.tv-modes [aria-pressed=true]').getAttribute('data-program-choice'),mode==='pro'?'local':mode);
    assert.equal(await page.locator('#tvEl [data-tv="detail"]').getAttribute('aria-pressed'),String(mode==='pro'));
    assert.deepEqual(await page.locator('.tv-modes button').allTextContents(),['My Weather','National','Storm','Local Cams','Models']);
    assert.equal(await page.evaluate(()=>TVM._CFG.seg),'');
    return page.evaluate(()=>TVM._rundown().map(s=>s.id));
  };
  await ready('models');
  assert.match(await page.locator('.tv-compare').innerText(),/of 6 models/);
  assert.equal(await page.locator('#tvEl').getAttribute('data-program'),'local');
  const pro = await tune('pro');
  assert.deepEqual(pro.slice(0,4),['open','event','snow','models']);
  assert.ok(!pro.includes('xsec') && pro.includes('velocity'),'More detail has the velocity and, since v3.184.0, no cross-section');
  const storm = await tune('storm');
  // v3.250.0: this storm is ten hours off: when and how much first, then now, the radar and future radar
  assert.deepEqual(storm.slice(0,3),['open','event','snow']); { const n=storm.indexOf('now'); assert.ok(n>2); assert.deepEqual(storm.slice(n,n+3),['now','radar','future']); }
  assert.ok(!storm.includes('almanac'));
  const local = await tune('local');
  assert.deepEqual(local.slice(0,3),['open','event','snow']);
  assert.ok(local.includes('regional') && !local.includes('nationalRadar') && !local.includes('national'));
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
  /* v3.236.0: told in the order it happens, the week comes after now and the next 24 hours: a little over two minutes in, where it had to start within 90 seconds. The opening has the next three periods */
  assert.ok(starts.hourly<=110 && starts.forecast<=165 && starts.hourly<starts.forecast && (starts.outlook==null || (starts.outlook<starts.forecast && starts.hourly<starts.outlook)), JSON.stringify(starts));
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
        /* v3.190.0: the controls stand over the title or under the header, never over the channel buttons or the clock */
        const over=(a,b)=>a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1;
        if(rect('.tv-title').bottom>stage.top+1 || over(rect('.tv-ctl'),rect('.tv-modes')) || over(rect('.tv-ctl'),rect('.tv-bug')) ||
          rect('.tv-slab').right>rect('.tv-bug').left || stage.bottom>rect('.tv-tick').top+1) bad.push('frame');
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
  // v3.172.1: with the controls up, Local, Pro and Storm are in full view (the narrator's line lay on them), and nothing lies under an iPad's
  // status bar. The bar is given both ways a device reports it: as an inset, and only as a height that is short of the page.
  const cdp=await page.context().newCDPSession(page), LONG='Narrator: naming each screen. Full readings return about 12:15 PM.';
  const inset=top=>cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{top}});
  const covered=async(name,bar)=>{
    await page.evaluate(()=>{ window.dispatchEvent(new Event('resize')); document.querySelector('#tvEl .tv-stage').click(); });
    await page.waitForFunction(()=>+getComputedStyle(document.querySelector('.tv-ctl')).opacity===1&&+getComputedStyle(document.querySelector('.tv-says')).opacity===1,null,{timeout:4000});
    const bad=await page.evaluate(([text,bar])=>{
      const bad=[], r=e=>(typeof e==='string'?document.querySelector('#tvEl '+e):e).getBoundingClientRect(), says=document.querySelector('.tv-says'), was=says.textContent; says.textContent=text;
      const over=[...document.querySelectorAll('.tv-ctl button:not(.hidden)'),says], c=r('.tv-c');
      for(const m of document.querySelectorAll('.tv-modes button')) for(const o of over){ const x=r(m), y=r(o); if(x.width<40||x.height<20||(y.left<x.right-1&&y.right>x.left+1&&y.top<x.bottom-1&&y.bottom>x.top+1)) bad.push(m.textContent+' under '+(o===says?'the narrator line':o.textContent)); }
      for(const b of document.querySelectorAll('.tv-ctl button:not(.hidden),.tv-modes button')){ const x=r(b), at=document.elementFromPoint(x.left+x.width/2,x.top+x.height/2); if(at!==b) bad.push(b.textContent+' cannot be tapped'); }
      for(const m of document.querySelectorAll('.tv-modes button')){ const g=document.createRange(); g.selectNodeContents(m); const t=g.getBoundingClientRect().width, w=r(m).width; if(m.scrollWidth>m.clientWidth+1||t>w+1) bad.push(m.textContent+' is cut'); }   // v3.220.0: seven names, each whole
      if(says.scrollWidth>says.clientWidth+1||r(says).right>innerWidth+1) bad.push('the narrator line is cut');
      if(c.top<bar-1||c.bottom>document.getElementById('tvEl').clientHeight+1||c.left<-1||c.right>innerWidth+1) bad.push('picture '+[c.top,c.bottom].map(Math.round)+' with a bar of '+bar);
      says.textContent=was; return bad;
    },[LONG,bar]);
    assert.deepEqual(bad,[],name+': '+bad.join(', '));
  };
  let n=0;
  for(const [width,height] of [...sizes,[1376,1032],[1032,1376],[390,844]]) for(const bar of [0,32]) { await page.setViewportSize({width,height}); await inset(bar); await covered(width+'x'+height+', bar '+bar,bar); n++; }
  await inset(0); await page.setViewportSize({width:1376,height:1032});
  await page.evaluate(()=>{ window.__ih=Object.getOwnPropertyDescriptor(window,'innerHeight'); Object.defineProperty(navigator,'standalone',{value:true,configurable:true}); Object.defineProperty(window,'innerHeight',{get:()=>1000,configurable:true}); });
  await covered('Home Screen, a short height and no inset',32);
  await page.evaluate(()=>{ delete navigator.standalone; Object.defineProperty(window,'innerHeight',window.__ih); window.dispatchEvent(new Event('resize')); });
  console.log('TV 2.0: Local, Pro and Storm in view with the controls up, clear of the status bar ('+(n+1)+' set-ups)');
  // A long Thursday and a night-only first column used to shift all seven rows.
  const original=await page.evaluate(()=>{
    const original=window.forecastPeriods;
    window.forecastPeriods=original.slice(1).map(p=>({...p}));
    const day=window.forecastPeriods;
    day[1].shortForecast='Mostly Sunny';
    day[1].probabilityOfPrecipitation={value:2};
    day[2].probabilityOfPrecipitation={value:27};
    day[3].shortForecast='Chance Light Rain';
    day[3].probabilityOfPrecipitation={value:37};
    day[4].probabilityOfPrecipitation={value:60};
    day[7].shortForecast='Slight Chance Light Snow then Mostly Cloudy';
    day[7].probabilityOfPrecipitation={value:15};
    return original;
  });
  await show('forecast');
  for (const [width,height] of [...sizes,[1024,725]]) {
    await page.setViewportSize({width,height});
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const issues=await page.evaluate(()=>{
      const days=[...document.querySelectorAll('.tv-week .tv-day')], issues=[];
      if (days.length!==7) return ['missing days'];
      for (const a of document.querySelector('.tv-stage').getAnimations({subtree:true}))
        if (a.effect.getTiming().iterations===1) a.finish();
      for (const part of ['n','dt','ic','hi','lo','p','c']) {
        const cells=days.map(el=>el.querySelector('.tv-day-'+part));
        const boxes=cells.map(el=>el.getBoundingClientRect());
        if (innerWidth>innerHeight && boxes.some(b=>Math.abs(b.top-boxes[1].top)>1)) issues.push(part+' row');
        cells.forEach((el,i)=>{
          const box=boxes[i], card=days[i].getBoundingClientRect();
          if(box.top<card.top-1 || box.bottom>card.bottom+1 || box.right>card.right+1 ||
             (part==='c' && (el.scrollWidth>el.clientWidth+2 || el.scrollHeight>el.clientHeight+2))) issues.push(part+' overflow '+i);
        });
      }
      return issues;
    });
    assert.deepEqual(issues,[],width+'x'+height+' '+issues.join(', '));
  }
  const days=page.locator('.tv-week .tv-day');
  assert.equal(await days.first().locator('.tv-day-hi').textContent(),'');
  assert.match(await days.first().locator('.tv-day-lo').textContent(),/Low 31°/);
  assert.equal(await days.nth(1).locator('.tv-day-p').textContent(),'Night 27%');
  assert.equal(await days.nth(2).locator('.tv-day-p').textContent(),'Night 60%');
  assert.equal(await days.nth(4).locator('.tv-day-p').textContent(),'Day 15%');
  assert.ok(await days.nth(2).locator('.tv-day-ic').evaluate(el=>{
    const expected=document.createElement('span');
    expected.innerHTML=wxColor('Chance Light Rain',false,37);
    return el.firstElementChild.isEqualNode(expected.firstElementChild);
  }),'the day icon must use the day chance');
  await page.evaluate(fp=>{window.forecastPeriods=fp;},original);
  console.log('TV 2.0: week rows, night-only low, wrapped conditions and day/night chances passed');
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
    if (id==='regional') {
      const names=await page.locator('.tv-stage .tv-map-town text').allTextContents();
      for (const name of ['Chicago','Milwaukee','Madison']) assert.ok(names.includes(name),name+' missing in '+names);
      /* v3.250.3: Mike, 2 January 2027: "Places still seem sparce." The cities used up the one limit, and the north of Wisconsin and the Upper Peninsula had no name */
      for (const name of ['Green Bay','La Crosse','Wausau','Traverse City','Mason City']) assert.ok(names.includes(name),name+' missing in '+names);
      assert.ok(names.length>=40&&names.length<=60,names.length+' names');
      const over=await page.evaluate(()=>{const T=[...document.querySelectorAll('.tv-stage .tv-map-town text')].map(t=>[t.textContent,t.getBoundingClientRect()]),o=[];T.forEach((a,i)=>T.slice(i+1).forEach(b=>{if(a[1].left<b[1].right-2&&a[1].right>b[1].left+2&&a[1].top<b[1].bottom-3&&a[1].bottom>b[1].top+3)o.push(a[0]+' over '+b[0]);}));return o;});
      assert.deepEqual(over,[]);
      assert.equal(await page.locator('.tv-map-scale').count(),1);
      await waitFor(()=>document.querySelector('.tv-map-info .tv-source')?.textContent.includes('MRMS'));
      assert.equal(await page.locator('.tv-map-info .tv-lightning').textContent(),'');
    }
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
