'use strict';
// My places on Terminal TV, on made-up answers from the Weather Service: each place under its own name, clock and alerts, and the home place untouched.
const assert=require('node:assert/strict');
const {launch}=require('./lib.cjs');
const {setupTV}=require('./check_tv.cjs');
function fixture() {
  const H=3600000, ok=v=>({ok:true,status:200,json:async()=>v,text:async()=>''}), was=window.netFetch;
  window.asked=[]; window.warnAt='';
  const P={ '42.3601,-71.0589':['Boston','America/New_York',41,6,'Sunny'], '34.0000,-106.0000':['Mountain Town','America/Denver',19,2600,'Snow'], '25.7743,-80.1937':['Miami','America/New_York',83,2,'Chance T-storms'] };
  window.geocode=async n=>/boston/i.test(n)?{lat:'42.3601',lon:'-71.0589'}:/mountain/i.test(n)?{lat:'34.0000',lon:'-106.0000'}:/miami|33101/i.test(n)?{lat:'25.7743',lon:'-80.1937'}:/oconomowoc/i.test(n)?{lat:'43.1117',lon:'-88.4993'}:Promise.reject(new Error('none'));
  window.netFetch=async(url,...a)=>{
    const u=decodeURIComponent(String(url)), m=/points\/([\d.,-]+)$/.exec(u), al=/active\?point=([\d.,-]+)/.exec(u), f=/test\/([\d.,-]+)\/(\w+)/.exec(u); window.asked.push(u);
    if (m && P[m[1]]) return ok({properties:{forecast:'https://api.weather.gov/test/'+m[1]+'/forecast',observationStations:'https://api.weather.gov/test/'+m[1]+'/stations',timeZone:P[m[1]][1],relativeLocation:{properties:{city:P[m[1]][0],state:'XX'}}}});
    if (al && P[al[1]]) return ok({features:window.warnAt===al[1]?[{properties:{id:'n',event:'Flood Advisory',status:'Actual',onset:new Date(Date.now()-H).toISOString(),ends:new Date(Date.now()+9*H).toISOString()}},{properties:{id:'w',event:'Tornado Warning',status:'Actual',severity:'Extreme',onset:new Date(Date.now()-H/9).toISOString(),ends:new Date(Date.now()+H).toISOString()}}]:[]});
    if (al) throw new Error('offline');
    if (f) { const p=P[f[1]], [la,lo]=f[1].split(',').map(Number);
      if (f[2]==='forecast') return ok({properties:{updateTime:new Date(Date.now()-2*H).toISOString(),elevation:{value:p[3]},periods:Array.from({length:14},(_,i)=>({name:i?'P'+i:'Today',isDaytime:i%2===0,startTime:new Date(Date.now()+(i*12-3)*H).toISOString(),endTime:new Date(Date.now()+(i*12+9)*H).toISOString(),temperature:p[2]-(i%2)*12+i%3,temperatureUnit:'F',shortForecast:p[4],probabilityOfPrecipitation:{value:p[4]==='Sunny'?0:70}}))}});
      if (f[2]==='stations') return ok({features:[{id:'https://api.weather.gov/test/'+f[1]+'/valley',geometry:{coordinates:[lo+.2,la]},properties:{name:'VALLEY AIRPORT',elevation:{value:4}}},{id:'https://api.weather.gov/test/'+f[1]+'/far',geometry:{coordinates:[lo+3,la]},properties:{name:'Far',elevation:{value:p[3]}}}]});
      return ok({properties:{timestamp:new Date(Date.now()-20*60000).toISOString(),temperature:{value:16},windSpeed:{value:20},windDirection:{value:270},textDescription:'Clear',windChill:{},heatIndex:{}}}); }
    return was(url,...a); };
  HRMAP.tvMosaic=async(o,at)=>{ window.asked.push('mosaic '+at); return null; };
}
async function places(browser,base) {
  const p=await browser.newPage({viewport:{width:1180,height:820},serviceWorkers:'block'}), errors=[]; p.on('pageerror',e=>errors.push(e.message));
  try {
    await p.route('**/*',r=>{ const u=new URL(r.request().url()); return u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)?r.continue():r.abort(); });
    await p.goto(base+'/',{waitUntil:'domcontentloaded'}); await p.evaluate(setupTV); await p.evaluate(fixture);
    const none=await p.evaluate(()=>{ TVM._CFG.seg=''; return TVM._rundown().map(s=>s.id).filter(x=>/^visit/.test(x)).length; }); assert.equal(none,0,'no places: the show is as it was');
    // the list: a place by name, one by ZIP, and what is refused
    await p.evaluate(()=>TVM._places.open()); const say=()=>p.locator('.tv-places-msg').innerText(), add=async n=>{ await p.evaluate(n=>TVM._places.put(n),n); return say(); };
    assert.equal(await add('boston, ma'),'Boston, MA added.'); assert.equal(await add('33101'),'Miami, XX added.'); assert.equal(await add('Boston, MA'),'That one is on the list.'); assert.match(await add('Oconomowoc, WI'),/is the place on now/); assert.match(await add('Nowhere'),/Could not find Nowhere/); await add('Mountain Town, NM');
    await p.locator('.tv-places-done').click(); assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('tv_places')).map(x=>x.n)),['Boston, MA','Miami, XX','Mountain Town, NM']);
    const run=await p.evaluate(()=>{ TVM._S.paused=true; return TVM._rundown().map(s=>s.id).filter(x=>x!=='day'); }); { const i=run.indexOf('visit-Boston, MA'); assert.ok(i>run.indexOf('forecaster')); assert.deepEqual(run.slice(i),['visit-Boston, MA','visit-Miami, XX','visit-Mountain Town, NM','cams'],'after the days ahead at home, before the look outside (v3.236.0)'); };
    const before=await p.evaluate(()=>JSON.stringify([currentLat,currentLon,locTimezone,_lastLoc,_nowObs.tempF,forecastPeriods[0].temperature,TVM._S.alerts]));
    for (const [n,want] of [['Boston, MA',/61°[\s\S]*Clear[\s\S]*West wind 12 mph[\s\S]*Valley Airport[\s\S]*41°/],['Mountain Town, NM',/19°[\s\S]*Forecast high today, snow[\s\S]*No current report from a station nearby/]]) {
      await p.evaluate(n=>{ TVM._CFG.seg='visit-'+n; TVM.go(0); },n); await p.waitForFunction(n=>document.querySelector('.tv-visit') && document.querySelector('.tv-h').textContent===n && TVM._S.dur>0,n,{timeout:12000});
      const t=await p.locator('.tv-visit').innerText(); assert.match(t,want,n); assert.ok(!/undefined|NaN|null/.test(t));
      const zone=n[0]==='B'?'America/New_York':'America/Denver', there=await p.evaluate(z=>new Date().toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:z}),zone); assert.ok((await p.locator('.tv-sub').innerText()).includes(there.split(':')[0]+':'),'its own clock');
      for (const [width,height] of [[1180,820],[1920,1080],[820,1180],[390,844]]) { await p.setViewportSize({width,height}); await p.waitForTimeout(150);
        assert.deepEqual(await p.evaluate(()=>{ const s=document.querySelector('.tv-stage').getBoundingClientRect(); return [...document.querySelectorAll('.tv-visit>*,.tv-visit-days>div,.tv-visit-go')].filter(e=>{ const r=e.getBoundingClientRect(); return r.right>s.right+3||r.bottom>s.bottom+3||e.scrollWidth>e.clientWidth+3; }).map(e=>e.className+e.textContent.slice(0,30)); }),[],n+' '+width); }
      await p.setViewportSize({width:1180,height:820});
    }
    assert.equal(await p.evaluate(()=>JSON.stringify([currentLat,currentLon,locTimezone,_lastLoc,_nowObs.tempF,forecastPeriods[0].temperature,TVM._S.alerts])),before,'the home place is untouched');
    // a tornado warning in Miami, issued while Boston's weather is on: Miami is next, under its own name; the home alerts stay empty
    const due=await p.evaluate(async()=>{ const S=TVM._S; TVM._CFG.nofresh=false; TVM._CFG.seg=''; await TVM._places.watch(); window.warnAt='25.7743,-80.1937'; await TVM._places.watch(0); S.cur=TVM._rundown()[1]; S.prev=S.cur; TVM.go(1); const t=Date.now(); while(S.cur?.id!=='visit-Miami, XX'&&Date.now()-t<9000) await new Promise(r=>setTimeout(r,60)); while((document.querySelector('.tv-h').textContent!=='Miami, XX'||!document.querySelector('.tv-visit-al'))&&Date.now()-t<9000) await new Promise(r=>setTimeout(r,60));
      return {id:S.cur.id,al:document.querySelector('.tv-visit-al')?.textContent,mine:S.alerts.length,wire:document.querySelector('.tv-tick').textContent.includes('Miami: Tornado Warning'),again:TVM._places.due()}; });
    assert.equal(due.id,'visit-Miami, XX'); assert.match(due.al,/^Tornado Warning until .*and 1 more$/); assert.deepEqual([due.mine,due.wire,due.again],[0,true,null]);
    await p.evaluate(()=>TVM._places.open()); await p.locator('[data-pl="x"]').first().click(); assert.deepEqual(await p.evaluate(()=>TVM._places.read().map(x=>x.n)),['Miami, XX','Mountain Town, NM']); await p.keyboard.press('Escape'); assert.equal(await p.locator('.tv-places').count(),0);
    assert.deepEqual(errors,[]); console.log('PASS my places: the list, their own clocks, stations and alerts, and a warning that brings its place on next');
  } finally { await p.close(); }
}
if (require.main===module) (async()=>{ const b=await launch(false); try { await places(b,process.argv[2]); } finally { await b.close(); } })().catch(e=>{console.error(e);process.exitCode=1;});
