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
  const reports=stations.map(([icaoId,lat,lon,wxString],i)=>({icaoId,lat,lon,wxString,obsTime:now/1000-120*i,temp:i===1?4:-2}));
  const names=['Juneau','Milwaukee','Madison','Waukesha','Burlington','West Bend','Janesville','Watertown'];
  const lsr=reports.map((r,i)=>({properties:{lat:r.lat,lon:r.lon,typetext:'SNOW',unit:'IN',city:names[i],
    valid:new Date(now-(20+i*7)*60000).toISOString(),magnitude:[5,1.2,6,2.5,3,4.3,2.7,5.8][i]}}));
  const orig=window.netFetch;
  window.netFetch=async(url,...args)=>{
    const u=decodeURIComponent(String(url));
    const json=v=>({ok:true,json:async()=>v});
    if(u.includes('metar?bbox')) return json(reports);
    if(u.includes('geopotential_height')) return json({hourly:h,elevation:250});
    if(u.includes('rfc_gridded_ffg')) return json({results:[1,3,6].flatMap((hour,i)=>[
      {layerId:2+4*i,attributes:{objectid:String(i),idp_issueddate:zero,idp_fcst_hour:hour}},
      {layerId:3+4*i,attributes:{objectid:String(i),'Service Pixel Value':String([23,38,53][i])}}])});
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
    setHazard(['Winter Weather Advisory']);
    return {cold,flood,severe,w,v,sr,regional,local,missing,stale,n:d.count,mid:d.mid,share:d.share(6),
      mask:f.bandShape(new Uint8Array(6400).fill(1)),column:profile.length,ground:profile[3].cells[0].c,
      stable:!!check(32,36,40)?.eta,away:!!check(40,36,32)?.eta,reversed:check(32,36,31),gap:f.profile({hourly:{time:[]},elevation:0})};
  });
  assert.ok(tests.cold.includes('reports') && tests.cold.includes('changeover') && !tests.cold.includes('velocity'));
  assert.ok(tests.flood.includes('water') && tests.flood.includes('runoff') && !tests.flood.includes('column'));
  assert.ok(tests.severe.includes('xsec') && tests.severe.includes('velocity') && !tests.severe.includes('runoff'));
  assert.deepEqual([tests.w,tests.v,tests.sr,tests.regional].map(v=>[v.cap,v.minutes]),[[12,90],[8,30],[12,45],[10,120]]);
  assert.equal(tests.column,13);assert.ok(Math.abs(tests.ground+.65)<1e-6);
  assert.equal(tests.n,51);assert.ok(Math.abs(tests.mid-5.425)<1e-5);assert.equal(tests.share,43);
  assert.deepEqual([tests.mask,tests.missing,tests.gap,tests.local,tests.stale],[null,null,null,null,[]]);
  assert.deepEqual([tests.stable,tests.away,tests.reversed],[true,false,null]);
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
        }return out;
      });
      assert.deepEqual(issues,[],id+' '+width+' '+JSON.stringify(issues));
    }
    console.log('PASS',id,'7 viewports');
  }
  assert.deepEqual(errors,[]);
  await p.close();
}
(async()=>{ const browser=await launch(false); try{await coverage(browser,process.argv[2]);}finally{await browser.close();} })().catch(e=>{console.error(e);process.exitCode=1;});
