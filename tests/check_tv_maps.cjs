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
async function run(base) { const browser=await launch(false); try { await week(browser,base); await rainSoFar(browser,base); } finally { await browser.close(); } }
if (require.main===module) run(process.argv[2]).catch(e=>{console.error(e);process.exitCode=1;});
