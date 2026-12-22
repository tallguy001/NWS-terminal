'use strict';
// Terminal TV's borrowed maps and the week's headline, on local fixtures.
const assert=require('node:assert/strict');
const {launch}=require('./lib.cjs');
const {setupTV}=require('./check_tv.cjs');

async function rainSoFar(browser,base) {
  const p=await browser.newPage({viewport:{width:1180,height:820},serviceWorkers:'block'}), errors=[]; let asked=0;
  p.on('pageerror',e=>errors.push(e.message));
  try {
    await p.route('**/*',r=>{
      const u=new URL(r.request().url());
      if (/asos\.py/.test(decodeURIComponent(u.href))) { asked++; return; }   // Iowa State's archive takes the question and never answers
      return u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)?r.continue():r.abort();
    });
    await p.goto(base+'/',{waitUntil:'domcontentloaded'});
    await p.evaluate(setupTV);
    await p.evaluate(()=>{
      const real=window.__net=(url)=>fetch(url), was=window.netFetch;
      window.netFetch=(url,...a)=>/asos\.py/.test(decodeURIComponent(String(url)))?real(url):was(url,...a);
      const d=REGMAP._D(), H=3600000;
      d.key=currentLat.toFixed(3)+','+currentLon.toFixed(3)+','+REGMAP._st.range;
      const s=(id,city,lat,lon,tier,k)=>({id,city,alt:city,lat,lon,tier,k,rec:{at:Date.now()-1200000}});
      d.stn=[s('KMKE','Milwaukee',42.95,-87.9,3,['KXHIGHTMKE']),s('KMSN','Madison',43.14,-89.34,3),s('KRYV','Watertown',43.17,-88.72,1)]; d.at=Date.now();
      window.gsAvailable=()=>true;
      window.gsPost=async(model,body)=>(body.coordinates||[]).flatMap(c=>Array.from({length:24},(_,i)=>({name:c.name,lat:c.lat,lon:c.lon,forecasted_time:new Date(Math.floor(Date.now()/H)*H-(i+1)*H).toISOString(),q:c.name==='KMKE'?1.2:.4})));
      window.t0=Date.now(); TVM._S.paused=true; TVM._CFG.seg='rainfall'; TVM.go(0);
    });
    await p.waitForFunction(()=>TVM._S.cur?.id==='rainfall' && document.querySelector('.tv-stage #regMapStage:not(.is-loading) svg.regmap-svg'),null,{timeout:12000});
    const got=await p.evaluate(()=>({ms:Date.now()-t0,text:document.querySelector('.tv-stage #regMapStage').textContent}));
    assert.ok(asked>0,'the fixture must reach the station archive');
    assert.ok(/Milwaukee/.test(got.text),'the map names its cities');
    assert.ok(!/Kalshi/i.test(got.text),'no market tag on Terminal TV');
    assert.deepEqual(errors,[]);
    console.log('PASS Rain so far draws in',(got.ms/1000).toFixed(1),'s while the station archive hangs, with no market tags');
  } finally { await p.close(); }
}
async function week(browser,base) {
  const p=await browser.newPage({viewport:{width:1180,height:820},serviceWorkers:'block'});
  try {
    await p.route('**/*',r=>{ const u=new URL(r.request().url()); return u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)?r.continue():r.abort(); });
    await p.goto(base+'/',{waitUntil:'domcontentloaded'}); await p.evaluate(setupTV);
    const got=await p.evaluate(()=>{
      const D=864e5, at=(d,h)=>{ const x=new Date(Date.now()+d*D).toLocaleDateString('en-CA',{timeZone:'America/Chicago'}); return x+'T'+String(h).padStart(2,'0')+':00:00-06:00'; };
      const make=rows=>rows.flatMap(([d,n],i)=>[[d,true],[n,false]].filter(([x])=>x).map(([[t,pop],day])=>({name:'x',isDaytime:day,temperature:40,startTime:at(i,day?12:19),shortForecast:t,probabilityOfPrecipitation:{value:pop}})));
      const f=TVM._storm.weekLine, dry=[['Sunny',0],['Clear',0]];
      // Oconomowoc, 21 December 2026, in the evening: drizzle and a slight chance of thunder went out as "Dry through today, then storms and rain"
      return [f(make([[null,['Mostly Cloudy then Patchy Drizzle',16]],[['Areas Of Drizzle',45],['Chance Light Rain then Slight Chance T-storms',88]],[['Light Rain',100],['Slight Chance Snow Showers',20]],dry,dry])),
        f(make([dry,[['Thunderstorms',80],['Clear',5]],dry,dry])), f(make([dry,[['Rain And Snow',80],['Snow',70]],dry,dry])),
        f(make([dry,[['Patchy Drizzle',50],['Cloudy',10]],dry])), f(make([dry,dry,dry])), f(make([dry,[['Slight Chance Rain',20],['Clear',0]],dry])),
        f(make([dry,[['Chance Freezing Rain then Snow',60],['Snow',60]],dry]))].map(s=>s.split(';')[0]);
    });
    assert.deepEqual(got,['Mostly dry through tonight, then rain tomorrow and '+new Date(Date.now()+2*864e5).toLocaleDateString('en-US',{weekday:'long',timeZone:'America/Chicago'}),
      'Dry through today, then storms and rain tomorrow','Dry through today, then rain and snow tomorrow','Dry through today, then drizzle tomorrow','Dry all week','Mostly dry all week','Dry through today, then a wintry mix tomorrow']);
    console.log('PASS the week’s headline: likely weather only, drizzle and damp nights in their own words');
  } finally { await p.close(); }
}
async function swaths(browser,base) {
  const fs=require('node:fs'), path=require('node:path'), p=await browser.newPage({viewport:{width:1180,height:820},serviceWorkers:'block'}), errors=[]; let kind='storm';
  p.on('pageerror',e=>errors.push(e.message));
  try {
    await p.route('**/*',r=>{
      const u=decodeURIComponent(r.request().url()), h={'access-control-allow-origin':'*'}, m=/(RotationTrack|MESH_Max_)(\d+)min_00\.50/.exec(u);
      if (/noaa-mrms-pds/.test(u) && m) {
        const t=new Date(Date.now()-240000).toISOString().slice(0,19).replace(/[-:]/g,'').replace('T','-');
        if (/list-type/.test(u)) return r.fulfill({headers:h,contentType:'application/xml',body:'<L><Key>CONUS/'+m[0]+'/'+t.slice(0,8)+'/MRMS_'+m[0]+'_'+t+'.grib2.gz</Key></L>'});
        return r.fulfill({headers:h,contentType:'binary/octet-stream',body:fs.readFileSync(path.join(__dirname,'mrms-'+(m[1]==='RotationTrack'?'rot':'hail')+'-'+kind+'.grib2.gz'))});
      }
      const x=new URL(r.request().url()); return x.origin===new URL(base).origin && !/^\/(p|api)\//.test(x.pathname)?r.continue():r.abort(); });
    await p.goto(base+'/',{waitUntil:'domcontentloaded'}); await p.evaluate(setupTV);
    const tv=await p.evaluate(async()=>{
      const real=window.netFetch; window.netFetch=(u,...a)=>/noaa-mrms/.test(String(u))?fetch(u):real(u,...a);
      const rec=()=>({at:Date.now(),raw:'',t:60,d:55,rh:80,w:10,g:null,dir:180,vis:10,ceil:null,alt:29.9});
      currentLat=41.12; currentLon=-87.86; window._lastName=window._lastLoc='Kankakee, IL';
      const d=REGMAP._D(); d.key=currentLat.toFixed(3)+','+currentLon.toFixed(3)+','+REGMAP._st.range; d.stn=[{id:'KIKK',city:'Kankakee',alt:'Kankakee',lat:41.07,lon:-87.85,tier:1,rec:rec()},{id:'KMDW',city:'Chicago Midway',alt:'Chicago',lat:41.78,lon:-87.75,tier:3,rec:rec()}]; d.at=Date.now();
      const seen=TVM._haz.swaths; const on=await seen(); TVM._S.paused=true; TVM._CFG.seg='swaths'; TVM.go(0); return on;
    });
    assert.equal(tv,true,'a storm with rotation is worth the screen');
    await p.waitForFunction(()=>TVM._S.cur?.id==='swaths' && document.querySelector('.tv-stage #regMapStage:not(.is-loading) svg.regmap-svg'),null,{timeout:12000}).catch(async()=>{ throw new Error(errors.join()+await p.evaluate(()=>TVM._S.cur?.id+' '+JSON.stringify(TVM._S.sw)+document.querySelector('.tv-stage').innerHTML.slice(0,300))); });
    const words=await p.locator('#tvEl').innerText(); assert.match(words,/Strong rotation over Kankakee in the past hour/); assert.match(words,/2\.5 in, tennis ball size\. Over Kankakee/);
    kind='clutter';
    const q=await p.evaluate(async()=>{ const was=Date.now; Date.now=()=>was()+16*60000; currentLat=44.72; currentLon=-88.5; try { return await TVM._haz.swaths(); } finally { Date.now=was; } });
    assert.equal(q,false,'clutter on a dry day is not'); assert.deepEqual(errors,[]);
    console.log('PASS rotation and hail: on air for a storm, passed over for clutter');
  } finally { await p.close(); }
}
async function run(base) { const browser=await launch(false); try { await week(browser,base); await rainSoFar(browser,base); await swaths(browser,base); } finally { await browser.close(); } }
if (require.main===module) run(process.argv[2]).catch(e=>{console.error(e);process.exitCode=1;});
