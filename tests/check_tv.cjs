'use strict';
// Real TV renderer and stylesheet, with local fixtures for forecast periods, observations,
// models and a delayed alert map. No live feeds, camera streams or audio are requested.
const {launch} = require('./lib.cjs');

async function setupTV() {
  const get = p => new Promise((resolve,reject) => {
    const e = document.createElement(p.endsWith('.js') ? 'script' : 'link');
    if (e.tagName === 'LINK') { e.rel = 'stylesheet'; e.href = p; } else e.src = p;
    e.onload = resolve; e.onerror = () => reject(new Error(p)); document.head.appendChild(e);
  });
  await get('/tv.css');
  history.replaceState({}, '', '#tv&loc=Oconomowoc&music=0&seg=now');
  const base = Date.now(), H=3600000;
  window.currentLat=43.1117;window.currentLon=-88.4993;window.locTimezone='America/Chicago';
  window._lastLoc=window._lastName='Oconomowoc, WI';
  window._nowObs={tempF:45,desc:'Cloudy',wind:'SW 8 mph',feels:42,x:{station:'Waukesha County Airport',rh:63,dewF:33,vis:10,pressure:30.04,obsT:base}};
  window.forecastPeriods=Array.from({length:14},(_,i)=>({name:['Today','Tonight','Monday','Monday Night','Tuesday','Tuesday Night','Wednesday','Wednesday Night','Thursday','Thursday Night','Friday','Friday Night','Saturday','Saturday Night'][i],startTime:new Date(base+i*12*H).toISOString(),endTime:new Date(base+(i+1)*12*H).toISOString(),isDaytime:i%2===0,temperature:[45,31,39,27,37,25,34,24,37,30,44,29,42,25][i],temperatureUnit:'F',probabilityOfPrecipitation:{value:5},windSpeed:'8 mph',windDirection:'SW',shortForecast:i%2?'Partly Cloudy':'Mostly Cloudy',detailedForecast:'Clouds breaking later.'}));
  if(window._secStamp) window._secStamp.hourly={ts:base-1800000};
  window.doFetch=()=>Promise.resolve();
  window.netFetch=async url=>({ok:true,json:async()=>String(url).includes('metar')?USNOW._t.STN.filter(s=>/^K/.test(s[0])).map((s,i)=>({icaoId:s[0],lat:s[1],lon:s[2],name:({KORD:'Chicago',KMKE:'Milwaukee',KMSN:'Madison',KGRR:'Grand Rapids',KGRB:'Green Bay',KJFK:'New York',KLAX:'Los Angeles',KATL:'Atlanta',KDEN:'Denver',KMIA:'Miami',KSEA:'Seattle',KDFW:'Dallas'})[s[0]]||s[3]||'Airport '+i,temp:5+i%6,obsTime:base/1000,cover:'BKN'})):{features:[],properties:{}}});
  const scheduled = [], interval = window.setInterval;
  window.setInterval = function (fn, delay, ...args) {
    const id=interval.call(window,fn,delay,...args);
    if (typeof fn==='function') scheduled.push({fn,delay,id});
    return id;
  };
  await get('/tv.js');
  TVM._CFG.nowarm=true; TVM._CFG.edition='day';   // v3.183.0: the checks run at any hour; the editions have a check of their own
  await get('/tests/tv-storm-fixture.js');
  await document.fonts.ready;
  for(let i=0;i<100 && !TVM._S.tick.length;i++) await new Promise(r=>setTimeout(r,60));
  window.setInterval=interval;
  scheduled.filter(x=>x.delay===15000).forEach(x=>clearInterval(x.id));   // v3.172.0: the looks at the alert lists; a check sets its own alerts and must keep them
  window.__tvIntervals=scheduled;
  window.__storm({start:10,len:16});await window.__models();
  TVM._S.paused=true;TVM._CFG.seg='models';TVM.go(0);
}
async function checkTV(reduced) {
  const S = TVM._S, cfg = TVM._CFG, tv = document.getElementById('tvEl');
  const q = sel => tv.querySelector(sel), rect = el => el.getBoundingClientRect();
  const wait = t => new Promise(r => setTimeout(r,t));
  const until = async f => { for(let n=0;n<168;n++) { if(f()) return; await wait(75); } throw new Error('Waiting for '+f); };
  const failures=[], frames=[], checks=[];
  function assert(ok,label) { (ok?checks:failures).push(label); }
  const tick=q('.tv-tick-track'), initial=tick.innerText;
  const x = () => rect(tick).x;
  await until(()=>q('.md-odds'));
  const capture = async (name,selector) => {
    await until(()=>q(selector) && !q('.tv-stage').classList.contains('out'));
    await wait(410);
    const bar=q('.tv-slab'), h=q('.tv-h'), stage=q('.tv-main'), credit=q('.tv-stage .tv-stamp');
    const text = h.textContent;
    assert(text && getComputedStyle(h).visibility==='visible' && +getComputedStyle(h).opacity===1 &&
      rect(h).width>10 && rect(h).height>10 && rect(h).top>=-1 && h.scrollWidth<=h.clientWidth+1, name+' visible title');
    assert(rect(bar).bottom<=rect(stage).top+1 && rect(bar).right<=rect(q('.tv-bug')).left, name+' header space');   // v3.190.0: the title's block ends where the clock's begins (the controls used to stand there)
    if(credit) assert(rect(credit).bottom<=rect(stage).bottom+1 && rect(credit).top>=rect(stage).top, name+' source fits');
    const lower=q('.tv-crawl.hidden')?q('.tv-tick'):q('.tv-crawl');
    assert(rect(stage).bottom<=rect(lower).top+1,name+' strip clearance');
    frames.push({name,text,lead:q('.tv-lead').textContent,body:[q('.tv-stage').scrollHeight,q('.tv-stage').clientHeight],credit:credit&&Math.round(rect(stage).bottom-rect(credit).bottom)});

  };
  const go=async (id,sel,label=id)=>{cfg.seg=id; TVM.go(0);await wait(475);await capture(label,sel);};
  for (const key of ['readTicker','readExtras','checkVersion']) {
    assert(window.__tvIntervals.some(t=>t.fn.name===key && t.delay===600000),key+' recurring schedule');
  }
  assert(S.tick.length>4 && tick.innerText.length>20,'regional observations');
  await capture('snow-models','.md-odds');
  assert(q('.tv-h').textContent==='Snowfall forecast comparison' && /Oconomowoc/.test(q('.tv-sub').textContent) &&
    q('.md-lab.nws').textContent==='NWS forecast' && q('.md-odds').textContent.includes('51 runs'),'snow context and member count');
  assert(q('.md-bar.nws').nextSibling.textContent.includes('in'),'units');
  const snow=TVM._event(), H=3600000, first=Math.ceil(Date.now()/H)*H+6*H;
  const rain=cfg.evt={...snow,kind:'rain',sn:0,q:0.28,a:first,b:first+12*H,W:[first,first+12*H],phase:'coming'};
  const times=Array.from({length:12},(_,i)=>first+(i+1)*H);
  const rows = total=>times.map((t,i)=>({t,P:i?0:total}));
  const cmp=[['GEM',0.84],['ECMWF',0.63],['GFS',0.41],['ICON',0.40],['NBM',0.38],['UKMO',0.34],['HRRR',0.8]].map(([name,total])=>({m:['',name,'#25c9a5'],rows:rows(total).slice(0,name==='HRRR'?5:12)}));
  const ens=Array.from({length:51},(_,i)=>({P:rows(i<2 ? .18 : i<6 ? .36 : i<14 ? .41 : i<26 ? .62 : i<36 ? .70 : i<47 ? .90 : 1.1).map(p=>p.P)}));
  MODX.cmpData=async()=>({s:cmp}); MODX.ensData=async()=>({t:times,runs:ens});
  const refresh=()=>{ TVM._SPR.key='';return TVM._spread(rain); };
  await refresh();
  await go('models','.md-odds','rain-models');
  assert(q('.tv-h').textContent==='Rainfall forecast comparison' && /0.28 in/.test(q('.tv-lead').textContent) &&
    !/snow/i.test(q('.tv-stamp').textContent),'rain context and official forecast');
  assert([...tv.querySelectorAll('.md-odds b')].map(n=>n.textContent).join('/')==='96/73/8' &&
    q('.md-bar.nws').nextSibling.textContent==='0.28 in' && ![...tv.querySelectorAll('.md-lab')].some(n=>n.textContent==='HRRR'),'screenshot totals and thresholds');
  const g=rect(q('.md-svg'));
  assert([...tv.querySelectorAll('.md-svg text')].every(n=>rect(n).left>=g.left-1 && rect(n).right<=g.right+1),'chart labels contained');
  cmp[0].rows.splice(4,1);ens[0].P[2]=null;
  let d=await refresh();
  assert(d.n===5 && d.ens.n===50,'missing data excluded');
  ens.length=40;d=await refresh();assert(!d.ens,'insufficient complete ensemble suppressed');
  delete cfg.evt; window.__storm({start:10,len:16}); await window.__models();
  // v3.235.0: an advisory stands in the ticker's own bar; a watch or a warning has the bar above it
  S.alerts=[{id:'test',event:'Winter Weather Advisory',ends:Date.now()+H,status:'Test'}];TVM._crawl();
  assert(q('.tv-crawl.hidden') && !q('.tv-adv').hidden && /^Winter Weather Advisory/.test(q('.tv-adv').textContent) && rect(q('.tv-adv')).width>100 &&
    rect(q('.tv-adv')).top>=rect(q('.tv-tick')).top-1 && rect(q('.tv-adv')).right<rect(q('.tv-tick-run')).left+1,'an advisory stands at the head of the ticker');
  S.alerts=[{id:'test',event:'Winter Storm Watch',ends:Date.now()+H,status:'Test'}];TVM._crawl();
  assert(q('.tv-adv').hidden,'a watch takes the bar, not the ticker');
  q('.tv-stage').click();await until(()=>+getComputedStyle(q('.tv-ctl')).opacity===1);
  assert(+getComputedStyle(q('.tv-ctl')).opacity===1 && rect(q('.tv-ctl')).bottom<rect(q('.tv-main')).top,'controls clear data and alert strip');
  const alert=q('.tv-crawl-track'), old=x(), a0=rect(alert).x;
  await wait(640);
  if(!reduced) {
    assert(Math.abs(old-x())>2 && Math.abs(rect(alert).x-a0)>2,'both crawls move');
    assert(rect(alert.lastElementChild).right>=rect(alert.parentNode).right-1,'short alert covers strip');
  } else {
    assert(old===x() && a0===rect(alert).x,'no sliding in reduced motion');
    await until(()=>tick.innerText!==initial && tick.innerText.length>0);
    assert(tick.children.length===1 && rect(tick).right<=rect(tick.parentNode).right+1,'complete reduced motion page');
  }
  S.alerts=[];TVM._crawl();
  assert(!alert.childElementCount && q('.tv-crawl.hidden'),'clear old alerts');
  const jump=x(); window.dispatchEvent(new Event('pageshow')); window.dispatchEvent(new Event('resize'));
  await wait(350); if(!reduced) await until(()=>Math.abs(jump-x())>2);
  if(!reduced) assert(Math.abs(jump-x())>2,'resumes after pageshow and resize');
  cfg.seg='cams';cfg.broadcast=true;
  assert(!TVM._rundown().some(s=>s.id==='cams'),'broadcast exclusion even when pinned');cfg.broadcast=false;
  await go('open','.tv-open');
  await go('now','.tv-now');
  await go('hourly','.tv-hr');
  await go('forecast','.tv-week');
  assert(rect(q('.tv-week')).bottom<=rect(q('.tv-stamp')).top && rect(q('.tv-week')).right<=rect(q('.tv-main')).right,'seven-day content fits');
  await go('event','.tl-big [data-count]');
  await go('winter','.tv-win');
  window.climateNormals={avgHigh:32,avgLow:19};window._solarToday={sunrise:Date.now()-5*H,sunset:Date.now()+3*H};
  await go('almanac','.tv-alm');
  document.getElementById('nwAfdBody').innerHTML='<div class="nw-meta">Milwaukee / Sullivan</div><ul class="nw-km"><li>Clouds break up late this afternoon.</li><li>Colder air arrives overnight.</li></ul>';
  await go('forecaster','.tv-afd');
  S.bul={title:'Local weather update',t:Date.now(),text:'Fixture update',kind:'now',who:'Example station',rel:{over:true}};
  await go('bulletin','.bl');
  assert(!q('.tv-acts .tv-act'),'no stale progress on updates');
  let release;
  WARNG.load=()=>new Promise(r=>{release=r;});
  S.alerts=[{id:'fixture',event:'Severe Thunderstorm Warning',status:'Actual',ends:Date.now()+H,area:'Fixture area',
    desc:'* WHAT...'+'Test only. '.repeat(14)+'\n* WHERE...'+'Test area. '.repeat(15)+'\n* WHEN...'+'Test time. '.repeat(11),
    inst:'Test instruction. '.repeat(13)}];
  TVM._crawl();await go('alert','.tv-warn-do');
  assert(q('.tv-warning-summary') && rect(q('.tv-rail .tv-stamp')).bottom<=rect(q('.tv-crawl')).top &&
    rect(q('.tv-rail .tv-fact')).top>=rect(q('.tv-main')).top,'long warning fits before map');
  assert(q('.tv-h').textContent==='Severe Thunderstorm Warning' && !q('.tv-rail').classList.contains('out') && q('.tv-crawl.hot'),'warning text visible during map delay');
  S.alerts=[];TVM._crawl();
  await go('forecast','.tv-week','return');
  release([]);await wait(300);
  assert(q('.tv-week') && q('.tv-h').textContent==='The week ahead','late warning map cannot overwrite next segment');
  // Simulate a long-running crawl when every observation crosses the age limit.
  tick.style.transform='translateX(-1500px)';
  S.tick.forEach(c=>{c.t=Date.now()-4*H;});TVM._LIVE.news=[];
  window.__tvIntervals.find(t=>t.fn.name==='ticker').fn();
  assert(!tick.querySelector('.tv-run') && /Waiting/.test(tick.innerText),'expired observations cleared');
  const room=rect(tick.parentNode);
  assert(room.height>0 && rect(tick).left>=room.left-1 && rect(tick).right<=room.right+1 &&
    room.width>=.5*rect(q('.tv-c')).width && Math.abs(room.right-rect(q('.tv-c')).right)<2,'waiting message visible across the full strip');
  // half, not .65: the one line beside it may take 36% and is worded by the clock ("Snow from about midnight tonight"), and at 2:30 PM on 26 Dec 2026 it left 64.9%
  await window.__tvIntervals.find(t=>t.fn.name==='readTicker').fn();
  assert(tick.querySelector('.tv-run') && !/Waiting/.test(tick.innerText),'new observations restore strip');
  return {width:innerWidth,height:innerHeight,reduced,passed:checks.length,failures,frames};
}

async function run() {
  const base=process.argv[2], browser=await launch(false);
  try {
    for (const [width,height,reduced] of [[1920,1080,false],[1024,768,true]]) {
      const context=await browser.newContext({viewport:{width,height},reducedMotion:reduced?'reduce':'no-preference',serviceWorkers:'block'});
      const page=await context.newPage(),errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.route('**/*',r=>{
        const u=new URL(r.request().url());
        if (u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)) return r.continue();
        return r.abort();
      });
      await page.goto(base+'/',{waitUntil:'domcontentloaded'});
      await page.evaluate(setupTV);
      const result=await page.evaluate(checkTV,reduced);
      console.log(width+'x'+height+' '+(reduced?'reduced motion':'standard')+' '+result.passed+' passed');
      if (result.failures.length || errors.length) throw new Error([...result.failures,...errors].join(', '));
      await context.close();
    }
  } finally { await browser.close(); }
}
if (require.main===module) run().catch(err=>{console.error(err);process.exitCode=1;});
module.exports={setupTV,checkTV};
