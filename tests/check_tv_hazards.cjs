'use strict';
// A warning comes on air as the hazard it is for. Local fixtures: made-up forecasts, tides and rivers.
const assert=require('node:assert/strict');
const {launch}=require('./lib.cjs');
const {setupTV}=require('./check_tv.cjs');

function fixture() {
  const H=3600000, S=TVM._S, zero=Math.floor(Date.now()/H)*H, iso=t=>new Date(t).toISOString();
  const grid=(uom,f)=>({uom,values:Array.from({length:150},(_,i)=>({validTime:iso(zero+i*H)+'/PT1H',value:f(i)}))});
  window.scene=kind=>{
    const temp=i=>kind==='cold'?8-14*Math.sin(i/7.6):kind==='frz'?38-12*Math.sin(i/7.6):kind==='heat'?92+9*Math.sin(i/3.8):28, rh=i=>kind==='heat'?58:kind==='fire'?30-18*Math.sin(i/7.6):60;
    window._hourlyPeriods=Array.from({length:150},(_,i)=>({startTime:iso(zero+i*H),endTime:iso(zero+(i+1)*H),temperature:Math.round(temp(i)),temperatureUnit:'F',windSpeed:'20 mph',windDirection:'W',
      probabilityOfPrecipitation:{value:80},relativeHumidity:{value:rh(i)},dewpoint:{value:-3,unitCode:'wmoUnit:degC'},shortForecast:'Snow'}));
    const wx=i=>i>3&&i<27;
    TVM._EX.grid={at:Date.now(),upd:Date.now(),wx:null,ws:grid('wmoUnit:km_h-1',()=>45),wd:grid('wmoUnit:degree_(angle)',()=>270),gust:kind==='nogrid'?null:grid('wmoUnit:km_h-1',i=>40+70*Math.exp(-(((i-20)/8)**2))),
      snow:grid('wmoUnit:mm',i=>kind==='snow'&&wx(i)?8:0),ice:grid('wmoUnit:mm',i=>kind==='ice'&&wx(i)?.4:0),qpf:grid('wmoUnit:mm',i=>wx(i)?2:0)};
  };
  const was=window.netFetch, ok=v=>({ok:true,json:async()=>v}), z=t=>iso(t).slice(0,16).replace('T',' ');
  window.gauge='';
  window.netFetch=async(url,...a)=>{
    const u=decodeURIComponent(String(url));
    if(u.includes('/alerts/active')) throw new Error('offline');   // the minute's look must not clear the exercise
    if(u.includes('type=waterlevels')) return ok({stations:[{id:'1',name:'No Levels',lat:currentLat,lng:currentLon,floodlevels:{}},{id:'2',name:'Test Harbor',lat:currentLat+.1,lng:currentLon,floodlevels:{nws_minor:13,nos_minor:14,nws_moderate:null,nos_moderate:14.6,nos_major:16}}]});
    if(u.includes('datums.json')) return ok({datums:[{name:'STND',value:0},{name:'MLLW',value:6}]});
    if(u.includes('product=water_level')) return ok({data:Array.from({length:240},(_,i)=>{const t=Date.now()-24*H+i*360000;return {t:z(t),v:(3+3.2*Math.sin(t/H/12.42*2*Math.PI)+.5).toFixed(3)};})});
    if(u.includes('product=predictions')) return ok({predictions:Array.from({length:1600},(_,i)=>{const t=Date.now()-24*H+i*360000;return {t:z(t),v:(3+3.2*Math.sin(t/H/12.42*2*Math.PI)).toFixed(3)};})});
    if(u.includes('/gauges?')) return ok({gauges:window.gauge==='dry'?[]:[
      {lid:'NEAR1',name:'Bark River at Hartland',latitude:currentLat,longitude:currentLon,status:{observed:{floodCategory:'minor'},forecast:{}}},
      {lid:'ROCK1',name:'Rock River at Watertown (Test)',latitude:currentLat+.1,longitude:currentLon-.2,status:{observed:{floodCategory:'action'},forecast:{floodCategory:'minor'}}},
      {lid:'ROCK2',name:'Rock River at Afton',latitude:currentLat+.01,longitude:currentLon,status:{observed:{floodCategory:'no_flooding'},forecast:{floodCategory:'no_flooding'}}}]});
    if(u.endsWith('/ROCK1/stageflow')) return ok({observed:{primaryUnits:'ft',data:Array.from({length:60},(_,i)=>({validTime:iso(Date.now()-(60-i)*H),primary:3+i*.03}))},forecast:{primaryUnits:'ft',data:Array.from({length:16},(_,i)=>({validTime:iso(Date.now()+(i+1)*6*H),primary:4.8+1.1*Math.sin(i/5)}))}});
    if(u.endsWith('/ROCK1')) return ok({flood:{categories:{action:{stage:4.5},minor:{stage:5.5},moderate:{stage:6.5},major:{stage:-9999}}}});
    return was(url,...a);
  };
  window.warn=(event,x)=>{
    S.alerts=[{id:event+Math.random(),event,status:'Actual',onset:Date.now()-H,ends:Date.now()+30*H,area:'Exercise County',headline:event+' until tomorrow',desc:'* WHAT...Exercise.\n* WHERE...Exercise County.\n* WHEN...Until tomorrow.',inst:'This is an exercise.',...x}];
    TVM._crawl(); S.paused=true; TVM._CFG.seg='alert'; TVM.go(0);
  };
}
const SCENES=[ // scene, event, extra, what must be on screen
  ['wind','High Wind Warning',{},/Peak gust[\s\S]*68 mph/i],
  ['snow','Winter Storm Warning',{},/Still to come[\s\S]*7\.2 in/i],
  ['snow','Blizzard Warning',{onset:12},/Snow[\s\S]*7\.2 in[\s\S]*Peak gust/i],
  ['ice','Ice Storm Warning',{},/Still to come[\s\S]*0\.36 in/i],
  ['cold','Extreme Cold Warning',{},/Lowest wind chill[\s\S]*-33°[\s\S]*Coldest air/i],
  ['frz','Freeze Warning',{},/Coldest[\s\S]*26°[\s\S]*At or below 32°/i],
  ['heat','Extreme Heat Warning',{},/Feels like[\s\S]*131°[\s\S]*High/i],
  ['fire','Red Flag Warning',{desc:'* AFFECTED AREA...Zones 1 and 2.\n* WINDS...West 25 mph.\n* RELATIVE HUMIDITY...As low as 12 percent.'},/Driest air[\s\S]*12%[\s\S]*Peak gust/i],
  ['tide','Coastal Flood Warning',{onset:44,ends:90},/Water level now[\s\S]*Highest normal tide[\s\S]*6\.2 ft[\s\S]*\+0\.5 ft/i],
  ['river','Flood Warning',{open:true,desc:'The Flood Warning continues for the Rock River at Watertown.\n* WHAT...Minor flooding.\n* WHERE...Rock River.\n* WHEN...Until further notice.'},/River now[\s\S]*4\.8 ft[\s\S]*Forecast crest[\s\S]*5\.9 ft/i],
  ['dry','Flood Warning',{},/Rain to come[\s\S]*Wettest 6 hours/i]
];
async function hazards(browser,base) {
  const p=await browser.newPage({viewport:{width:1180,height:820},serviceWorkers:'block'}), errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  try {
    await p.route('**/*',r=>{ const u=new URL(r.request().url()); return u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)?r.continue():r.abort(); });
    await p.goto(base+'/',{waitUntil:'domcontentloaded'}); await p.evaluate(setupTV); await p.evaluate(fixture);
    for (const [kind,event,extra,want] of SCENES) {
      await p.evaluate(([kind,event,x])=>{ scene(kind); window.gauge=kind; const H=3600000, y={...x}; if(x.onset) y.onset=Date.now()+x.onset*H; if(x.ends) y.ends=Date.now()+x.ends*H; document.querySelector('.tv-stage').innerHTML=''; warn(event,y); },[kind,event,extra]);
      await p.waitForFunction(e=>document.querySelector('.tv-h').textContent===e && document.querySelector('.tv-stage .hz-svg'),event,{timeout:12000}).catch(e=>{ throw new Error(event+' drew no chart: '+errors); });
      assert.match(await p.locator('.hz-stats').innerText(),want,event);
      assert.ok(!/NaN|undefined|null|Infinity/.test(await p.locator('.hz').textContent()),event+' has a hole in it');
      if (kind==='fire') assert.match(await p.locator('.tv-rail').innerText(),/West 25 mph\. Humidity as low as 12 percent/);
      for (const [width,height] of [[1180,820],[1920,1080],[1024,768],[820,1180],[390,844]]) {
        await p.setViewportSize({width,height}); await p.evaluate(()=>{ document.querySelector('.tv-stage').innerHTML=''; TVM.go(0); }); await p.waitForFunction(()=>document.querySelector('.tv-stage:not(.out) .hz-svg'),null,{timeout:12000}).catch(async()=>{ throw new Error(event+' '+width+': '+await p.evaluate(()=>TVM._S.cur?.id+' '+document.querySelector('.tv-stage').className+' '+document.querySelector('.tv-stage').innerHTML.slice(0,200))); }); await p.waitForTimeout(process.env.TV_SHOTS?1100:250);
        if (process.env.TV_SHOTS) await p.screenshot({path:process.env.TV_SHOTS+'/hz-'+kind+'-'+event.split(' ')[0]+'-'+width+'.png'});
        const bad=await p.evaluate(()=>{
          const out=[], st=document.querySelector('.tv-stage').getBoundingClientRect();
          for (const e of document.querySelectorAll('.hz,.hz-stats>div,.hz-chart,.hz-note,.hz-key')) { const r=e.getBoundingClientRect(); if(r.left<st.left-2||r.right>st.right+2||r.bottom>st.bottom+2||e.scrollWidth>e.clientWidth+3) out.push(e.className+':'+e.textContent.slice(0,40)); }
          const b=document.querySelector('.hz-svg').getBoundingClientRect(); if(b.height<120) out.push('chart too short');
          const T=[...document.querySelectorAll('.hz-svg text')].map(t=>({t:t.textContent,r:t.getBoundingClientRect()}));
          for (const x of T) if(x.r.left<b.left-3||x.r.right>b.right+3) out.push('off the chart: '+x.t);
          T.forEach((x,i)=>T.slice(i+1).forEach(y=>{ if(Math.min(x.r.right,y.r.right)-Math.max(x.r.left,y.r.left)>3 && Math.min(x.r.bottom,y.r.bottom)-Math.max(x.r.top,y.r.top)>(x.r.height*.45)) out.push('overlap: '+x.t+' / '+y.t); }));
          return out;
        });
        assert.deepEqual(bad,[],event+' '+width);
      }
      console.log('PASS',event,'('+kind+')','5 viewports');
    }
    // No gauge near: the radar comes up as before, never an empty chart. A storm's own warning keeps its own graphic.
    const more=await p.evaluate(async()=>{
      const f=TVM._haz, c=TVM._storm.clause; currentLat=+currentLat+5; scene('wind'); const st=document.querySelector('.tv-stage'); st.innerHTML=''; warn('Coastal Flood Warning'); await new Promise(r=>setTimeout(r,1500));
      return {chart:!!st.querySelector('.hz'),kinds:['Tornado Warning','Severe Thunderstorm Warning','Flash Flood Warning','Snow Squall Warning','Avalanche Warning','Storm Surge Warning','Lakeshore Flood Warning','High Wind Warning'].map(f.of).join(),
        words:c('West winds 20 to 30 mph with gusts to 50 mph. For the Extreme Cold Warning, dangerously cold wind chills as low as 19 expected.','Extreme Cold Warning'),
        plain:c('Heavy snow expected. Winds gusting to 50 mph.','Winter Storm Warning')};
    });
    assert.deepEqual(more,{chart:false,kinds:',,,,,water,water,wind',words:'Dangerously cold wind chills as low as 19 expected.',plain:'Heavy snow expected. Winds gusting to 50 mph.'});
    assert.deepEqual(errors,[]);
    console.log('PASS the radar stands in where there is no gauge; storm warnings keep their own graphic');
  } finally { await p.close(); }
}
if (require.main===module) (async()=>{ const b=await launch(false); try { await hazards(b,process.argv[2]); } finally { await b.close(); } })().catch(e=>{console.error(e);process.exitCode=1;});
