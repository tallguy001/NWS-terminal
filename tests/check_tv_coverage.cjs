'use strict';
// Local fixtures only. No sample report, track, amount or forecast ships in the app.
const assert=require('node:assert/strict');
const {launch}=require('./lib.cjs');
const {setupTV}=require('./check_tv.cjs');

async function winterFixture() {
  const H=3600000, now=Date.now(), zero=Math.floor(now/H)*H;
  window.__storm({start:2,len:14,mixStart:true});
  const t=Array.from({length:49},(_,i)=>zero+i*H);
  const runs=Array.from({length:51},(_,j)=>({S:t.map((_,i)=>i>1&&i<17?(.8+j*.185)/15:0),
    P:t.map((_,i)=>i>1&&i<17?(.5+j*.06)/15:0)}));
  MODX.ensData=async()=>({t,runs});
  const h={time:t.map(t=>t/1000),temperature_2m:t.map((_,i)=>1-i*.55),relative_humidity_2m:t.map(()=>80)};
  for(let p=1000;p>=500;p-=25) {
    const z=(1000-p)*11;
    h['geopotential_height_'+p+'hPa']=t.map(()=>z);
    h['temperature_'+p+'hPa']=t.map((_,i)=>1-(z-250)*.005-i*.55+6*Math.exp(-(((z-1150)/500)**2))*(.55+.5*Math.cos(i/4)));
    h['relative_humidity_'+p+'hPa']=t.map((_,i)=>i>2&&i<10?91:76);
  }
  const stations=[
    ['KUNU',43.43,-88.70,'SN'],['KMKE',42.95,-87.90,'RA'],['KMSN',43.14,-89.34,'-SN'],
    ['KUES',43.04,-88.24,'FZRA'],['KBUU',42.69,-88.30,'PL'],['KETB',43.42,-88.13,'SN'],
    ['KJVL',42.68,-89.04,'SN'],['KRYV',43.17,-88.72,'-RASN']];
  const towns=['Juneau/Dodge Cnty, WI, US','Milwaukee/Mitchell Intl, WI, US','Madison/Dane Cnty Rgnl, WI, US'];
  const reports=stations.map(([icaoId,lat,lon,wxString],i)=>({icaoId,name:towns[i],lat,lon,wxString,obsTime:now/1000-120*i,temp:i===1?4:-2}));
  const names=['Juneau','Milwaukee','Madison','Waukesha','Burlington','West Bend','Janesville','Watertown'];
  const lsr=reports.map((r,i)=>({properties:{lat:r.lat,lon:r.lon,typetext:'SNOW',unit:'IN',city:names[i],
    valid:new Date(now-(20+i*7)*60000).toISOString(),magnitude:[5,1.2,6,2.5,3,4.3,2.7,5.8][i]}}));
  const orig=window.netFetch;
  let ffgAsked=0;
  window.netFetch=async(url,...args)=>{
    const u=decodeURIComponent(String(url));
    const json=v=>({ok:true,json:async()=>v});
    if(u.includes('metar?bbox')) return json(reports);
    if(u.includes('geopotential_height')) return json({hourly:h,elevation:250});
    if(u.includes('rfc_gridded_ffg')) return json({results:[1,3,6].flatMap((hour,i)=>[
      {layerId:2+4*i,attributes:{objectid:String(i),idp_issueddate:zero,idp_fcst_hour:hour}},
      // NOAA's copies of this grid do not all answer: for the same point some return NoData. The first two asks here do.
      {layerId:3+4*i,attributes:{objectid:String(i),'Service Pixel Value':ffgAsked<2?'NoData':String([23,38,53][i])}}]),
      asked:++ffgAsked});
    if(u.includes('nws_local_storm_reports')) return json({features:lsr.map(({properties:k})=>({
      attributes:{lsr_validtime:Date.parse(k.valid),descript:'Snow',units:'inch',magnitude:k.magnitude,loc_desc:k.city},
      geometry:{x:k.lon,y:k.lat}}))});
    if(u.includes('lsr.geojson')) throw new Error('IEM offline');
    if(u.includes('idp_validtime')) return json({features:Array.from({length:10},(_,i)=>({attributes:{idp_validtime:now-(1+2*i)*60000}}))});
    return orig(url,...args);
  };
  HRMAP._cells.get=async()=>[];
  const c=TVM._CFG,s=TVM._S;
  c.mode='storm'; c.seg='';c.nofresh=false;s.paused=true;s.alerts=[];
  await TVM._readLive(); c.nofresh=true;
  window.testForecast={t,runs,h,zero};
  window.setHazard=events=>{
    s.alerts=events.map(event=>({event,status:'Actual',ends:Date.now()+2*H,headline:'Exercise'}));
    c.seg=''; TVM._crawl();return TVM._rundown().map(s=>s.id);
  };
}
async function coverage(browser,base) {
  const p=await browser.newPage({viewport:{width:1180,height:820},hasTouch:true,serviceWorkers:'block'});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{ if(m.text().startsWith('[TV]')) console.log(m.text().slice(0,190)); });
  await p.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(decodeURIComponent(u.href).includes('exportImage')) {
      const ms=Number(new URL(decodeURIComponent(u.href)).searchParams.get('time'));
      const age=Math.round((Date.now()-ms)/60000), y=223-Math.min(age,20)*4;
      return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 640" width="1000" height="640"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#326aca"/><stop offset=".52" stop-color="#88e5fc"/><stop offset="1" stop-color="#3472a9"/></linearGradient></defs><path transform="rotate(-7 500 320) translate(0 '+y+')" fill="url(#g)" d="M165 8 L240 2 300 10 352 0 464 7 570 5 620 8 780 5 820 26 759 63 602 59 523 70 305 58 210 65 164 38Z"/></svg>'});
    }
    return u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)?r.continue():r.abort();
  });
  await p.goto(base+'/',{waitUntil:'domcontentloaded'});
  await p.evaluate(setupTV); await p.evaluate(winterFixture);
  const tests=await p.evaluate(()=>{
    const f=TVM._storm, {t,runs,h,zero}=testForecast;
    const d=f.distribution({t,runs},'S',zero,24);
    const profile=f.profile({hourly:h,elevation:250});
    const b=(x,t)=>({x,y:32,u:0,v:1,w:6,len:38,at:Date.now()+t*60000});
    const check=(a,c,d)=>f.bandMotion([b(a,-16),b(c,-8),b(d,0)]);
    const missing=f.distribution({t,runs:runs.map((r,i)=>i<12?{S:[null]}:r)},'S',zero,24);
    const stale=f.surfaceRows([{lat:43,lon:-88,icaoId:'KOLD',obsTime:Date.now()/1000-5000,wxString:'SN'}],Date.now());
    const stamp=Date.UTC(2026,11,21,18);
    const raw={results:[1,3,6,12].flatMap((hour,i)=>[
      {layerId:2+4*i,attributes:{objectid:'g'+i,idp_fcst_hour:String(hour),idp_issueddate:'12/21/2026 6:00:00 PM'}},
      {layerId:3+4*i,attributes:{objectid:'g'+i,'Service Pixel Value':['36.0007','43.9989','51.9993','NoData'][i]}}])};
    const parsed=f.guidanceRows(raw,stamp+3600000);
    if (parsed?.ffg.length!==3 || parsed.at!==stamp || (parsed.ffg[0].ffg_mm/25.4).toFixed(2)!=='1.42' ||
        f.guidanceRows(raw,stamp+13*3600000) || f.guidanceRows(raw,stamp-1)) throw Error('Guidance units, UTC or age');
    raw.results[1].attributes.objectid='other';
    if(f.guidanceRows(raw,stamp).ffg.length!==2) throw Error('mismatched image and source');
    const cold=setHazard(['Winter Storm Warning']), w=f.want('radar').tvLoop;
    const flood=setHazard(['Winter Storm Warning','Flash Flood Warning']);
    const severe=setHazard(['Tornado Warning','Flash Flood Warning','Winter Storm Warning']), v=f.want('velocity').tvLoop;
    const sr=f.want('radar').tvLoop, regional=f.want('regional').tvLoop;
    const local=f.gridAmount({uom:'wmoUnit:mm',values:[{value:25.4,validTime:new Date(zero).toISOString()+'/PT6H'}]},zero,zero+24*3600000);
    // Which edition, from which alerts.
    const edition=(...events)=>{ setHazard(events); return f.coverage('quiet'); };
    const editions=[edition('Tornado Watch','Flood Watch'),edition('Severe Thunderstorm Watch','Flood Warning'),
      edition('Tornado Watch','Flash Flood Warning'),edition('Coastal Flood Warning'),edition('Lakeshore Flood Advisory','Winter Weather Advisory'),
      edition('Coastal Flood Warning','Flood Watch'),edition('Flood Advisory')].join();
    // Warnings. San Francisco, 21 December 2026: a Coastal Flood Warning two days before it began, in one statement with an advisory.
    const now=Date.now(), HR=3600000;
    const what='For the Coastal Flood Advisory, Up to 2 ft of inundation is possible. For the Coastal Flood Warning, Significant coastal flooding with up to 2.5 feet of inundation is possible in low- lying areas.';
    const sea='Hazardous Seas Warning, until 4 AM PST Tuesday. Small Craft Advisory, from 4 AM to 7 PM PST Tuesday. Storm Watch, from Wednesday afternoon.';
    const clause=[f.clause(what,'Coastal Flood Warning'),f.clause(what,'Coastal Flood Advisory'),f.clause(sea,'Small Craft Advisory'),f.clause('Heavy snow. Up to 3 inches.','Winter Storm Warning')];
    const mk=(event,x)=>({event,status:'Actual',ends:now+90*HR,...x});
    const when=[f.until(mk('Coastal Flood Warning',{onset:now+44*HR})).replace(/ .* until .*/,' … until'),f.until(mk('Flood Warning',{open:true})),f.until(mk('High Wind Warning',{onset:now-HR})).slice(0,5)];
    const takes=[mk('Coastal Flood Warning'),mk('Winter Storm Warning',{onset:now+44*HR}),mk('Winter Storm Warning'),mk('Red Flag Warning'),mk('Tornado Warning'),mk('Flood Warning')].map(f.stormWarn).join();
    const rush=[mk('Tornado Warning'),mk('Flash Flood Warning'),mk('Flood Warning'),mk('Coastal Flood Warning')].map(f.urgent).join();
    // Freezing fog is not freezing rain. A likely hour of ice is not hidden by a likelier hour of snow. A 3% chance is dry.
    const grid=TVM._EX.grid; TVM._EX.grid=null;
    const words=['Areas Of Freezing Fog','Patchy Freezing Drizzle','Chance Freezing Rain','Light Snow'].map(s=>f.typeAt(Date.now(),{shortForecast:s})).join();
    TVM._EX.grid=grid;
    const kinds=[[['snow',80],['ice',70],['snow',75]],[['snow',80],['ice',10],['snow',75]],[['ice',3],['ice',1],['',0]],[['',null],['',null],['',null]]]
      .map(p=>f.periodType(p.map(([ty,pop])=>({ty,pop}))).ty).join();
    const iem=f.iemGuidance({forecast_initial_time:new Date(Date.now()-3*3600000).toISOString().slice(0,19),ffg:[{hour:1,ffg_mm:30},{hour:3,ffg_mm:40},{hour:6,ffg_mm:null}]},Date.now());
    const deep=structuredClone(h);   // a mild storm: the snow growth layer sits above the chart's 12,000 ft
    for(const p of [1000,975,950,925,900,850,800,750,700,650,600,550,500]) {
      const z=[250,480,700,920,1150,1600,2050,2550,3080,3650,4270,4940,5660][[1000,975,950,925,900,850,800,750,700,650,600,550,500].indexOf(p)];
      deep['geopotential_height_'+p+'hPa']=deep.time.map(()=>z);
      deep['temperature_'+p+'hPa']=deep.time.map(()=>-1-(z-250)*.0028);
      deep['relative_humidity_'+p+'hPa']=deep.time.map(()=>95);
    }
    const high=f.profile({hourly:deep,elevation:250})[0];
    setHazard(['Winter Weather Advisory']);
    return {clause,when,takes,rush,editions,words,kinds,iem:iem&&iem.ffg.map(r=>r.hour).join(),iemOld:f.iemGuidance({forecast_initial_time:'2020-01-01T00:00:00',ffg:[{hour:1,ffg_mm:30},{hour:3,ffg_mm:40}]},Date.now()),
      high:high.growth>12000 && !high.cells.some(c=>c.moist), town:f.stationTown({name:'Benton Harbor/SW Michigan Rgnl, MI, US',icaoId:'KBEH'}),cold,flood,severe,w,v,sr,regional,local,missing,stale,n:d.count,mid:d.mid,share:d.share(6),
      mask:f.bandShape(new Uint8Array(6400).fill(1)),column:profile.length,ground:profile[3].cells[0].c,
      stable:!!check(32,36,40)?.eta,away:!!check(40,36,32)?.eta,reversed:check(32,36,31),gap:f.profile({hourly:{time:[]},elevation:0})};
  });
  assert.ok(tests.cold.includes('reports') && tests.cold.includes('changeover') && !tests.cold.includes('velocity'));
  assert.ok(tests.flood.includes('water') && tests.flood.includes('runoff') && !tests.flood.includes('column'));
  assert.ok(tests.severe.includes('xsec') && tests.severe.includes('velocity'));
  // v3.250.0: all three warnings at once: the storm's own screens first, then the flood's, then the winter storm's, before the hours
  { const L=tests.severe, i=x=>L.indexOf(x); assert.ok(i('velocity')<i('runoff') && i('runoff')<i('phase') && i('phase')<i('hourly'), L.join(' ')); assert.equal(new Set(L).size,L.length); }
  assert.deepEqual([tests.w,tests.v,tests.sr,tests.regional].map(v=>[v.cap,v.minutes]),[[12,90],[8,30],[12,45],[10,120]]);
  assert.equal(tests.column,13);assert.ok(Math.abs(tests.ground+.65)<1e-6);
  assert.equal(tests.n,51);assert.ok(Math.abs(tests.mid-5.425)<1e-5);assert.equal(tests.share,43);
  assert.deepEqual([tests.mask,tests.missing,tests.gap,tests.local,tests.stale],[null,null,null,null,[]]);
  assert.deepEqual([tests.stable,tests.away,tests.reversed],[true,false,null]);
  assert.deepEqual(tests.clause,['Significant coastal flooding with up to 2.5 feet of inundation is possible in low- lying areas.','Up to 2 ft of inundation is possible.','From 4 AM to 7 PM PST Tuesday.','Heavy snow. Up to 3 inches.']);
  assert.deepEqual(tests.when,['from … until','until further notice','until']);
  assert.equal(tests.takes,'false,false,true,false,true,true'); assert.equal(tests.rush,'true,true,false,false');
  assert.equal(tests.editions,'severe,severe,flood,local,winter,flood,flood');
  assert.equal(tests.words,',ice,ice,snow');
  assert.equal(tests.kinds,'ice,snow,dry,');
  assert.deepEqual([tests.iem,tests.iemOld,tests.high,tests.town],['1,3',null,true,'Benton Harbor']);
  console.log('PASS alert priority, frame windows, missing inputs, member counts, ground masking and band motion');
  for(const id of ['changeover','snowOdds','column','phase','reports','band','runoff','rainTiming','rainOdds']) {
    await p.evaluate(id=>{
      if(id==='runoff') {
        setHazard(['Flood Watch']);
        TVM._EX.grid.wx=null;TVM._EX.grid.snow=null;
        _hourlyPeriods.forEach(h=>{if(h.probabilityOfPrecipitation.value>=55) h.shortForecast='Rain';});
      }
      TVM._CFG.seg=id; TVM.go(0);
    },id);
    try { await p.waitForFunction(id=>TVM._S.cur?.id===id && TVM._S.dur>0 && document.querySelector('.tv-stage:not(.out) .wx-desk'),id,{timeout:10000}); }
    catch(e) { console.log('failed',id,errors,await p.locator('.tv-stage').innerText()); throw e; }
    for(const [width,height] of [[1180,820],[1024,725],[1366,992],[1920,1080],[820,1180],[1024,1366],[390,844]]) {
      await p.setViewportSize({width,height});await p.waitForTimeout(160);
      if(process.env.TV_SHOTS && [1180,820,390,1920].includes(width)) {
        await p.waitForTimeout(710);
        await p.screenshot({path:process.env.TV_SHOTS+'/'+id+'-'+width+'.png'});
      }
      const issues=await p.evaluate(()=>{
        const out=[], box=document.querySelector('.tv-stage').getBoundingClientRect();
        for(const el of document.querySelectorAll('.wx-desk,.wx-plot,.wx-side,.wx-stat,.wx-desk .tv-stamp,.wx-meter,.wx-commute>div,.wx-timecols>div,.wx-key,.tv-title>*')) {
          const r=el.getBoundingClientRect();
          if(el.scrollWidth>el.clientWidth+3 || (!el.closest('.tv-title') && el.scrollHeight>el.clientHeight+3) ||
             (!el.closest('.tv-title') && (r.left<box.left-2 || r.right>box.right+2 || r.bottom>box.bottom+2 || r.top<box.top-2))) out.push(el.className+':'+el.innerText.slice(0,45));
        }
        // The title clips what overflows it. It needs room under the line for g, p and y.
        const t=document.querySelector('.tv-h');
        if(t.clientHeight<1.12*parseFloat(getComputedStyle(t).fontSize)) out.push('title cuts descenders');
        return out;
      });
      assert.deepEqual(issues,[],id+' '+width+' '+JSON.stringify(issues));
    }
    console.log('PASS',id,'7 viewports');
  }
  // A long warning takes its turn; a tornado warning comes straight back. Count the segments between showings.
  const gaps=await p.evaluate(async()=>{
    const S=TVM._S, H=3600000, out=[];
    for(const [event,onset] of [['Tornado Warning',-H],['Flood Warning',-H],['Winter Storm Warning',40*H]]) {
      S.alerts=[{id:event,event,status:'Actual',onset:Date.now()+onset,ends:Date.now()+60*H,area:'Exercise'}];
      TVM._CFG.seg='';S.warnShown=1;S.since=0;S.sinceB=0;S.cur=null;S.prev=TVM._rundown()[0];let most=0,at=0;
      /* a screen with nothing to show passes itself over, sometimes only once its source has failed, and the warning may be the next: so TV's own count is watched as it is set, not read now and then */
      Object.defineProperty(S,'since',{configurable:true,enumerable:true,get:()=>at,set:(v)=>{at=v;most=Math.max(most,v);}});
      for(let n=0;n<18;n++) { TVM.go(1); await new Promise(r=>setTimeout(r,20)); if(S.since===0) break; }
      out.push(most); Object.defineProperty(S,'since',{configurable:true,enumerable:true,writable:true,value:0});
    }
    S.alerts=[];return out;
  });
  assert.deepEqual(gaps,[2,6,10],'segments between showings of a warning');
  console.log('PASS warnings: own words, start times, turns and takeover');
  // Some offices issue amounts by the hour. The storm's chart still totals six hours at a time.
  const labels=await p.evaluate(async()=>{
    const g=TVM._EX.grid; TVM._S.alerts=[]; window.__storm({start:4,len:14});
    const hourly=s=>({uom:s.uom,values:s.values.flatMap(v=>{ const a=Date.parse(v.validTime.split('/')[0]);
      return Array.from({length:6},(_,i)=>({validTime:new Date(a+i*3600000).toISOString()+'/PT1H',value:v.value/6})); })});
    TVM._EX.grid={...TVM._EX.grid,snow:hourly(TVM._EX.grid.snow),qpf:hourly(TVM._EX.grid.qpf)};
    TVM._EVT.dirty=true; TVM._CFG.seg='event'; TVM.go(0);
    for(let i=0;i<60 && !(TVM._S.cur?.id==='event' && document.querySelector('.tl-blk'));i++) await new Promise(r=>setTimeout(r,100));
    return document.querySelectorAll('.tl-blk').length;
  });
  assert.ok(labels>=2 && labels<=5,'six-hour totals on the storm chart: '+labels);
  // Snow in this hour's forecast under an airport that reports only cloud is snow, not rain.
  const words=await p.evaluate(async()=>{
    window.__storm({start:0,len:10}); window._nowObs={...window._nowObs,desc:'Mostly Cloudy',tempF:30,x:{...window._nowObs.x,obsT:Date.now()}};
    TVM._CFG.seg='hourly'; TVM.go(0);
    for(let i=0;i<60 && TVM._S.cur?.id!=='hourly' || !/likely|possible/.test(document.querySelector('.tv-lead').textContent) && i<60;i++) await new Promise(r=>setTimeout(r,100));
    return document.querySelector('.tv-lead').textContent;
  });
  assert.match(words,/snow (likely|possible) this hour/);   // v3.185.0: "this hour" for what is only forecast; "now" is kept for what the station reports falling ("light snow now")
  console.log('PASS hourly grids total by six hours ('+labels+' labels)');
  assert.deepEqual(errors,[]);
  await p.close();
}
(async()=>{ const browser=await launch(false); try{await coverage(browser,process.argv[2]);}finally{await browser.close();} })().catch(e=>{console.error(e);process.exitCode=1;});
