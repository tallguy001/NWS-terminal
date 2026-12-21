'use strict';
// TV 2.1. The real Pro renderer with deterministic hourly forecasts. No live data.
const assert = require('node:assert/strict');
const {launch} = require('./lib.cjs');
const {setupTV} = require('./check_tv.cjs');

async function pro(browser,base) {
  const page=await browser.newPage({viewport:{width:1024,height:725},hasTouch:true,serviceWorkers:'block'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>{
    const u=new URL(r.request().url());
    return u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname) ? r.continue() : r.abort();
  });
  await page.goto(base+'/',{waitUntil:'domcontentloaded'});
  await page.evaluate(setupTV);
  const show=async(id,selector)=>{
    await page.evaluate(id=>{TVM._CFG.seg=id;TVM.go(0);},id);
    await page.waitForFunction(([id,selector])=>TVM._S.cur?.id===id && TVM._S.dur>0 &&
      document.querySelector('.tv-stage:not(.out) '+selector),[id,selector],{timeout:12000});
  };
  const sizes=[[1024,725],[1180,820],[1366,992],[1920,1080],[820,1180],[1024,1366],[390,844]];
  const fit=async id=>{
    for (const [width,height] of sizes) {
      await page.setViewportSize({width,height});
      await page.waitForTimeout(180);
      const bad=await page.evaluate(()=>{
        const s=document.querySelector('.tv-stage'), bounds=s.getBoundingClientRect(), issues=[];
        for (const el of [s,...s.querySelectorAll('.turn-plot text,.turn-side,.turn-side div,.tv-turn,.tv-revision,.rev-row,.rev-row>*')]) {
          const b=el.getBoundingClientRect();
          if (b.left<bounds.left-2 || b.top<bounds.top-2 || b.right>bounds.right+2 || b.bottom>bounds.bottom+2 ||
             (el instanceof HTMLElement && (el.scrollWidth>el.clientWidth+3 || el.scrollHeight>el.clientHeight+3)))
            issues.push(el.className.baseVal || el.className || el.innerText);
        }
        const slice=s.querySelector('.hr-xsec')?.parentElement;
        if (slice) {
          const b=slice.getBoundingClientRect();
          if (Math.abs(b.left+b.right-bounds.left-bounds.right)>3) issues.push('off-center profile');
        }
        return issues;
      });
      assert.deepEqual(bad,[],id+' '+width+'×'+height+' overflow: '+bad);
    }
  };
  await page.waitForSelector('.tv-compare');
  await page.evaluate(()=>{
    const d=TVM._SPR.d;
    d.models.forEach((m,i)=>{m.v=m.short?10:(i===0?.1:0);});
    Object.assign(d,{min:0,max:.1,agree:'close',nws:.1});
  });
  await show('models','.tv-compare');
  assert.match(await page.locator('.tv-compare').innerText(),/All 6 models show 0\.1 in of snow or less/);
  await page.evaluate(()=>{
    const d=TVM._SPR.d;
    let j=0;
    d.models.forEach(m=>{if(!m.short)m.v=j++%2?3:1;});
    Object.assign(d,{min:1,max:3,agree:'some',nws:2});
  });
  await show('models','.tv-compare');
  assert.match(await page.locator('.tv-compare').innerText(),/Model range/);
  console.log('Pro: negligible amounts, split guidance and exclusion of short runs passed');

  const run=await page.evaluate(()=>{
    const H=36e5, t=Math.floor(Date.now()/H)*H;
    const cfg=TVM._CFG;
    cfg.mode='pro';cfg.seg='';delete cfg.evt;TVM._EX.grid=null;TVM._EVT.dirty=true;
    const h=window._hourlyPeriods=Array.from({length:60},(_,i)=>({
      startTime:new Date(t+i*H).toISOString(),endTime:new Date(t+(i+1)*H).toISOString(),
      temperature:53-Math.round(33*Math.max(0,Math.min(1,(i-3)/18))),temperatureUnit:'F',
      shortForecast:'Clear',windDirection:'S',windSpeed:'15 mph',probabilityOfPrecipitation:{value:5}
    }));
    const s=TVM._turn(), ids=()=>TVM._rundown().map(x=>x.id), pro=ids();
    cfg.mode='local';const local=ids();cfg.mode='storm';const storm=ids();
    // Rain within eight hours brings velocity and the cross-section back to Storm.
    const pp=_hourlyPeriods[3].probabilityOfPrecipitation, was=pp.value; pp.value=60; const wet=ids(); pp.value=was; cfg.mode='pro';
    const stamp=(hours,periods)=>TVM.captureHourly({periods,updateTime:new Date(t-hours*H).toISOString()});
    const old=JSON.parse(JSON.stringify(h.slice(1)));
    old[6].temperature-=6;old[9].probabilityOfPrecipitation.value=70;old[15].windSpeed='25 mph';
    old[50].temperature=80;old[2].windSpeed='Unknown';
    const diffs=()=>TVM._changes().map(x=>x.delta);
    stamp(3,old);const first=diffs();stamp(0,h);const changes=diffs();stamp(0,h);const repeat=diffs();
    const lon=window.currentLon;window.currentLon=-71;const other=diffs();window.currentLon=lon;
    cfg.demo=true;const demo=diffs();cfg.demo=false;
    return {diff:s.diff,at:s.cross.temp,hours:(s.to.at-s.from.at)/H,pro,local,storm,wet,first,changes,repeat,other,demo};
  });
  assert.equal(run.diff,-33);assert.ok(run.at<=32);assert.equal(run.hours,18);
  assert.ok(run.pro.includes('turn') && !run.local.includes('turn'));
  for(const id of ['velocity','xsec']) assert.ok(!run.pro.includes(id) && !run.storm.includes(id) && run.wet.includes(id),id+' scheduling');
  for(const name of ['first','other','demo']) assert.deepEqual(run[name],[]);
  assert.deepEqual(run.changes,['+6°','−65 pts','−10 mph']);assert.deepEqual(run.repeat,run.changes);
  await show('turn','.turn-plot');
  assert.match(await page.locator('.tv-lead').innerText(),/below freezing/i);
  await fit('cooldown');
  await show('changes','.tv-revision');
  assert.equal(await page.locator('.rev-row:not(.rev-key)').count(),3);
  await fit('changes');
  console.log('Pro: sharp cooldown, freezing, quiet/Storm scheduling and matched issue comparisons passed');

  const wind=await page.evaluate(()=>{
    const h=window._hourlyPeriods;
    TVM.captureHourly(null);
    const stale=TVM._changes();
    h.forEach((x,i)=>{x.temperature=70;x.windDirection=i<7?'SSE':'WNW';x.windSpeed='4 mph';});
    const calm=TVM._turn();
    h.forEach(x=>x.windSpeed='10 to 15 mph');
    const s=TVM._turn();
    return [stale,calm,s.wind,s.from.dir,s.to.dir];
  });
  assert.deepEqual(wind,[[],null,true,'SSE','WNW']);
  await show('turn','.turn-plot');
  await fit('wind');
  const checks=await page.evaluate(()=>{
    const h=window._hourlyPeriods;
    h.forEach((x,i)=>{x.windDirection='W';x.temperature=i<9?18:40;});
    const up=TVM._turn();
    h[8].temperature=null;const gap=TVM._turn();
    h.splice(8,1);const missing=TVM._turn();
    h.forEach(x=>x.temperature=50);const quiet=TVM._turn();
    return [up.diff,up.cross.temp,gap,missing,quiet];
  });
  assert.deepEqual(checks,[22,40,null,null,null]);
  // Hold the scan fixed while rotating. Include all three facts and a long
  // scan identification so the map cannot crowd the source under the ticker.
  await page.evaluate(()=>{
    const card=document.getElementById('hrMap-radar');
    HRMAP.show=()=>{
      card.innerHTML='<input class="hr-slider" type="range" max="3">'+
        '<div class="regmap-stage hr-stage" style="aspect-ratio:1000/640"><div class="hr-layers"><span></span></div></div>'+
        '<div class="hr-xsec" data-top="5000" data-top45="2500"><div class="hr-xs-head"><b>Cross-section A–B</b>'+
        ' reflectivity, scan of Sun 11:45 PM CST, 30 mi, 9 beams from 0.5° to 6.4°</div>'+
        '<canvas class="hr-xs-cv" width="1800" height="900" style="height:450px"></canvas>'+
        '<div class="hr-xs-foot"><span class="hr-xs-key" style="display:block;height:38px"></span></div></div>';
    };
    HRMAP.strongest=async()=>({peak:47,mi:21,from:0,site:'KMKX',at:Date.now()});
    HRMAP.xsSet=async()=>card.querySelector('.hr-xsec');
  });
  await show('xsec','.tv-xs-facts');
  assert.equal(await page.locator('.tv-xs-facts .tv-fact').count(),3);
  assert.match(await page.locator('.tv-h').innerText(),/Radar cross-section/);
  await fit('cross-section');
  console.log('Pro: all 7 cross-section layouts kept the source above the ticker');
  assert.deepEqual(errors,[]);
  console.log('Pro: warmup, missing hours, wind shift, calm suppression and 21 layouts passed');
}
(async()=>{
  const browser=await launch(false);
  try {await pro(browser,process.argv[2]);} finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
