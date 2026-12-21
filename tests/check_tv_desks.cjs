'use strict';
// Synthetic forecasts and cell reports. Exercise the real projection, local
// geography, rendering, warning priority and scheduler with external HTTP blocked.
const assert = require('node:assert/strict');
const {launch} = require('./lib.cjs');
const {setupTV} = require('./check_tv.cjs');

function inputs() {
  const H=3600000, base=Math.floor(Date.now()/H)*H, t=Array.from({length:49},(_,i)=>base+i*H);
  const temp=i=>48+9*Math.sin((i-3)*Math.PI/12)-Math.max(0,i-14)*.63;
  window._hourlyPeriods=t.map((at,i)=>({
    startTime:new Date(at).toISOString(),endTime:new Date(at+H).toISOString(),
    temperature:Math.round(temp(i)),temperatureUnit:'F',isDaytime:i%24<12,
    shortForecast:['Cloudy','Rain Showers','Chance Thunderstorms','Thunderstorms','Rain','Mostly Cloudy'][i]||'Cloudy',
    windSpeed:([8,12,14,21,17,12][i]||12)+' mph',windDirection:i<4?'SW':'NW',
    probabilityOfPrecipitation:{value:[10,30,55,90,70,25][i]??5},
    dewpoint:{unitCode:'wmoUnit:degC',value:(temp(i)-32-1.3-12*(.5+.5*Math.cos((i-4)/4)))/1.8},
    relativeHumidity:{value:Math.round(76-17*Math.cos((i-4)/4))}
  }));
  const runs=Array.from({length:51},(_,j)=>({T:t.map((_,i)=>temp(i)+2*Math.sin(i/5)+(j-25)/25*(2+i*.16+4*Math.sin(i/7)**2))}));
  window.__plume={runs,t};
  MODX.ensData=async()=>window.__plume;
  const models=MODX._CMP.map((m,i)=>({m,src:i===3||i===4?'om':'gs',newest:base-2*H,
    segs:[{run:base-2*H,from:base-H,to:base+48*H}],
    rows:t.map((at,j)=>({t:at,T:temp(j)+Math.sin(i*4+j/3)*(1+j*.26)}))}));
  MODX.cmpData=async()=>({s:models});
  TVM._desk.memory(models.map((s,i)=>({...s,newest:base-8*H,segs:[{...s.segs[0],run:base-8*H}],
    rows:s.rows.map(r=>({...r,T:r.T+[-2,1,4,1,-1,0,-3][i]}))})),base);
  const scan=Date.now()-120000;
  window.__cells=[{lat:43.112,lon:-88.84,sknt:41,drct:270,t:scan,dbz:51,id:'B4',rad:'KMKX'}];
  HRMAP._cells.get=async()=>window.__cells;
  const old=window.netFetch;
  window.netFetch=async (url,...args)=>decodeURIComponent(String(url)).includes('idp_validtime') ?
    {ok:true,json:async()=>({features:[3,2,1,0].map(i=>({attributes:{idp_validtime:scan-i*300000}}))})} : old(url,...args);
  TVM._S.alerts=[];TVM._S.paused=true;TVM._CFG.seg='';TVM._CFG.mode='pro';
}
function unitChecks() {
  const {track,plume,memory}=TVM._desk, now=Date.now(), c=window.__cells[0], key='tv_guidance_1';
  const tr=x=>track({...c,...x},now,[],43.1117,-88.4993);
  const good=tr({});
  const invalid=[{t:now-12*60000},{t:now+1},{sknt:null},{sknt:0},{drct:null},{drct:-1},{lat:55},{sknt:135}];
  const periods=window.__plume.t.map(at=>({at,temp:32}));
  const missing=structuredClone(window.__plume);
  missing.runs.slice(0,12).forEach(r=>r.T[3]=null);
  const rows=plume(periods,window.__plume);
  const original=localStorage.getItem(key);
  const model=(run,val)=>({m:['test'],src:'gs',newest:run,segs:[{run,from:now-1,to:now+1}],rows:[{t:now,T:val}]});
  const m1=model(now-7*3600000,21), m2=model(now-3600000,25), m3=model(now-3600000,25);
  memory([m1],now);memory([m2],now);memory([m3],now);
  const lat=window.currentLat;window.currentLat=lat+.5;
  const m4=model(now,30);memory([m4],now);window.currentLat=lat;
  localStorage.setItem(key,original);
  return {direction:good.dir,motion:good.point(30)[0]>c.lon,pass:good.home.time>now && good.home.time<=c.t+1800000,
    invalid:invalid.every(x=>!tr(x)),receding:!tr({drct:90}).home,late:!tr({sknt:5}).home,
    past:!tr({lon:-88.5}).home,off:!tr({lat:43.21}).home,missing:plume(periods,missing).length,
    rows:rows.length,ordered:rows.every(r=>r.lo<=r.q1 && r.q1<=r.mid && r.mid<=r.q3 && r.q3<=r.hi),
    previous:!m1.previous && m2.previous.vals[now]===21 && m3.previous.vals[now]===21 && !m4.previous};
}
async function desks(browser,base,opts={}) {
  const page=await browser.newPage({viewport:{width:1024,height:725},hasTouch:true,serviceWorkers:'block'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',msg=>{if(msg.text().startsWith('[TV]')) console.log(msg.text().slice(0,170));});
  await page.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(decodeURIComponent(u.href).includes('exportImage')) return r.fulfill({contentType:'image/svg+xml',body:opts.echo||
      '<svg xmlns="http://www.w3.org/2000/svg" width="1050" height="720"><circle cx="370" cy="360" r="40" fill="#41bf60"/></svg>'});
    if(opts.fonts && u.hostname.startsWith('fonts.'))return opts.fonts(r);
    return u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname) ? r.continue() : r.abort();
  });
  await page.goto(base+'/',{waitUntil:'domcontentloaded'});
  await page.evaluate(setupTV);
  await page.evaluate(inputs);
  const test=await page.evaluate(unitChecks);
  assert.deepEqual(test,{direction:'E',motion:true,pass:true,invalid:true,receding:true,late:true,past:true,off:true,missing:3,rows:49,ordered:true,previous:true});
  const list=async mode=>page.evaluate(mode=>{TVM._CFG.mode=mode;TVM._CFG.seg='';return TVM._rundown().map(s=>s.id);},mode);
  const local=await list('local'), pro=await list('pro');
  for(const id of ['confidence','guidance','moisture'])assert.ok(pro.includes(id)&&!local.includes(id),id);
  const show=async(id,selector)=>{
    await page.evaluate(id=>{TVM._CFG.seg=id;TVM.go(0);},id);
    try {
      await page.waitForFunction(([id,sel])=>TVM._S.cur?.id===id && TVM._S.dur>0 &&
        document.querySelector('.tv-stage:not(.out) '+sel),[id,selector],{timeout:9000});
    } catch(e) {
      console.log(id,errors,await page.evaluate(()=>[TVM._S.cur?.id,document.querySelector('.tv-stage').innerText.slice(0,110)]));
      throw e;
    }
  };
  const sizes=[[1024,725],[1180,820],[1366,992],[1920,1080],[820,1180],[1024,1366],[390,844]];
  const fit=async id=>{
    for(const [width,height] of sizes){
      await page.setViewportSize({width,height});await page.waitForTimeout(180);
      const errors=await page.evaluate(()=>{
        const stage=document.querySelector('.tv-stage'), b=stage.getBoundingClientRect(), problems=[];
        for(const el of stage.querySelectorAll('.wx-desk,.wx-plot,.wx-side,.wx-side>div,.wx-key,.wx-grid>div>*,.wx-six>div,.wx-passes>div,.wx-desk .tv-stamp,.wx-desk svg text')){
          const r=el.getBoundingClientRect();
          if(r.left<b.left-3||r.right>b.right+3||r.top<b.top-3||r.bottom>b.bottom+3||
            (el instanceof HTMLElement && (el.scrollWidth>el.clientWidth+4||el.scrollHeight>el.clientHeight+4)))
            problems.push([el.className.baseVal||el.className||el.textContent.slice(0,22),el.clientWidth,el.scrollWidth,el.clientHeight,el.scrollHeight]);
        }
        for(const el of document.querySelectorAll('.tv-title>*')){
          if(el.scrollWidth>el.clientWidth+3)problems.push([el.className,el.scrollWidth,el.clientWidth]);
        }
        return problems;
      });
      assert.deepEqual(errors,[],id+' '+width+' '+JSON.stringify(errors));
      if(opts.snap)await opts.snap(page,id,width);
    }
    console.log('PASS',id,sizes.length,'viewports');
  };
  await show('confidence','.wx-chart');
  assert.match(await page.locator('.wx-side').innerText(),/51 forecasts/);
  await fit('confidence');
  await show('guidance','.wx-grid');await fit('guidance');
  assert.match(await page.locator('.wx-side').innerText(),/previous|prior saved/i);
  await show('moisture','.wx-chart');await fit('moisture');
  // Simulate a slow image, without a 12-second pause in the test. Expire
  // only the observation wait. The independent cell report can arrive first.
  await page.evaluate(()=>{
    const get=HRMAP.tvMosaic, timer=window.setTimeout;
    window.setTimeout=function(cb,ms,...a){return timer.call(window,cb,ms===12000?25:ms,...a);};
    HRMAP.tvMosaic=()=>new Promise(resolve=>{window.sendRadar=()=>{window.setTimeout=timer;HRMAP.tvMosaic=get;resolve(get());};});
  });
  await list('storm');
  await show('six','.wx-six');
  await page.waitForFunction(()=>document.querySelector('.wx-monitor').textContent==='Radar unavailable',null,{timeout:4000});
  await page.evaluate(()=>window.sendRadar());
  await page.waitForSelector('.wx-monitor[data-at] svg',{timeout:8000});
  assert.equal(await page.locator('.wx-monitor image').evaluate(i=>i.parentElement.getAttribute('clip-path')),'url(#wx-inset-edge)');
  await fit('six');
  const storm=await list('storm');
  assert.ok(storm.includes('tracks')&&storm.includes('six')&&!storm.includes('guidance'));
  await show('tracks','.wx-map');await fit('tracks');
  assert.equal(await page.locator('.wx-map image').evaluate(i=>i.parentElement.getAttribute('clip-path')),'url(#wx-track-edge)');
  assert.match(await page.locator('.wx-passes').innerText(),/Oconomowoc/);
  const clean=await page.evaluate(()=>{
    const s=TVM._S, cfg=TVM._CFG;
    cfg.seg='';window.__cells[0].t=Date.now()-13*60000;
    const expired=!TVM._rundown().some(x=>x.id==='tracks');
    cfg.mode='local';TVM._desk.sync();
    return expired;
  });
  assert.ok(clean);
  await list('local');await show('now','.tv-now');
  assert.equal(await page.locator('.wx-monitor').isVisible(),false);
  await page.evaluate(()=>{
    TVM._CFG.mode='pro';TVM._CFG.seg='';TVM._S.alerts=[{event:'Severe Thunderstorm Warning',status:'Actual',ends:Date.now()+600000,headline:'Test fixture'}];
    TVM._S.warnShown=0;TVM.go(1,false,true);
  });
  await page.waitForSelector('#tvEl.alerting[data-program="storm"]',{timeout:9000});
  assert.equal(await page.locator('.wx-monitor').isVisible(),false);
  assert.deepEqual(errors,[]);
  console.log('PASS slow radar recovery, map clipping, projection, scan limits, valid-hour matching, unavailable members, saved cycles, mode isolation and warning override');
  await page.close();
}
module.exports={desks,inputs};
if(require.main===module)(async()=>{
  const b=await launch(false);try{await desks(b,process.argv[2]);}finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
