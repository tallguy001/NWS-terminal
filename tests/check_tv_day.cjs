'use strict';
// Plan your day, on made-up forecasts at made-up times of day.
const assert=require('node:assert/strict');
const {launch}=require('./lib.cjs');
const {setupTV}=require('./check_tv.cjs');
/* scene: { at: the hour it is (Central), wd: its weekday, h: hour of the show -> { T, pop, w, sf }, snow/ice/qpf: mm by hour from now } */
function fixture() {
  const H=3600000, real=Date.now;
  window.scene=(at,f,g={})=>{
    // the coming Tuesday at that hour, Central standard time
    const d=new Date(Date.UTC(2026,11,22,6+at,20)), base=+d; const off=base-real(); Date.now=()=>real()+off; const zero=Math.floor(base/H)*H, iso=t=>new Date(t).toISOString();
    window._hourlyPeriods=Array.from({length:60},(_,i)=>{ const t=zero+i*H, h=(at+i)%24, x=f(h,i); return {startTime:iso(t),endTime:iso(t+H),temperature:x.T,temperatureUnit:'F',windSpeed:(x.w||5)+' mph',windDirection:'S',probabilityOfPrecipitation:{value:x.pop||0},relativeHumidity:{value:x.rh||50},shortForecast:x.sf||'Sunny'}; });
    const grid=a=>a?{uom:'wmoUnit:mm',values:Array.from({length:60},(_,i)=>({validTime:iso(zero+i*H)+'/PT1H',value:a(i)}))}:{uom:'wmoUnit:mm',values:[]};
    TVM._EX.grid={at:Date.now(),upd:Date.now(),wx:null,snow:grid(g.snow),ice:grid(g.ice),qpf:grid(g.qpf)}; TVM._CFG.evt=g.evt?g.evt(zero,H):null; TVM._EVT.dirty=true; TVM._S.alerts=[];
    const p=TVM._day.plan(); return p&&{name:p.name,am:p.am&&[p.am.d.w,p.am.d.bad],pm:p.pm&&[p.pm.d.w,p.pm.d.bad],best:p.best&&[TVM._day.span(p.best.r[0].h,p.best.r.at(-1).h+1),p.best.w],last:p.last&&[p.last.k,p.last.w,p.last.n],say:TVM._voice.script('day')}; };
}
async function day(browser,base) {
  const p=await browser.newPage({viewport:{width:1180,height:820},serviceWorkers:'block'}), errors=[]; p.on('pageerror',e=>errors.push(e.message));
  try {
    await p.route('**/*',r=>{ const u=new URL(r.request().url()); return u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)?r.continue():r.abort(); });
    await p.goto(base+'/',{waitUntil:'domcontentloaded'}); await p.evaluate(setupTV); await p.evaluate(fixture);
    const run=(at,f,g)=>p.evaluate(`scene(${at},${f},${g||'{}'})`);
    let r=await run(5,'(h)=>({T:h<9?30:h<17&&h>=12?48:38})');   // a dry day, seen at 5 in the morning
    assert.deepEqual([r.name,r.am,r.pm,r.best,r.last],['today',['Clear going',0],['Clear going',0],['noon to 3 PM','Good'],['Wear','Winter coat','Feels like 25° at 6 AM, 46° by noon']]);
    assert.match(r.say,/^Planning today\. Both the morning and evening commutes look clear\. The best hours to be outside are noon to 3 PM, feeling like it is in the middle 40s\. You will want a winter coat early on\.$/);
    r=await run(5,'(h)=>({T:45,pop:h>=6&&h<9?80:h>=16&&h<18?45:0,sf:h>=6&&h<9||h>=16&&h<18?"Rain":"Cloudy"})');
    assert.deepEqual([r.am,r.pm,r.last.slice(0,3)],[['Wet roads',1],['Could be wet',0],['Umbrella','6 AM to 6 PM','On and off. 80% chance at most']]);
    r=await run(5,'(h,i)=>({T:24,pop:i<8?90:5,sf:i<8?"Snow":"Cloudy"})','{snow:i=>i<8?13:0,evt:(z,H)=>({kind:"snow",sn:4.1,a:z,b:z+8*H,pk:[],phase:"ongoing",W:[z,z+8*H]})}');
    assert.deepEqual([r.am,r.last.slice(0,2)],[['Snow-covered roads',2],['Shovel','After 1 PM today']]); assert.match(r.last[2],/^3 to 5 inches by then$/); assert.match(r.say,/Plan to shovel after 1 PM today, with 3 to 5 inches of snow\./);
    r=await run(5,'(h,i)=>({T:26,pop:90,sf:"Snow"})','{snow:i=>13,evt:(z,H)=>({kind:"snow",sn:9,a:z,b:z+22*H,pk:[],phase:"ongoing",W:[z,z+22*H]})}'); assert.equal(r.last[1],'Twice'); assert.match(r.last[2],/Once partway, and again by 7 AM tomorrow\. 8 to 10 inches in all/); assert.equal(r.best[1],'Poor');
    r=await run(3,'(h,i)=>({T:h<9?27:36})','{qpf:i=>0}'); assert.equal(r.am[0],'Clear going'); r=await run(3,'(h,i)=>({T:h<9?27:36,pop:0})','{qpf:i=>i<2?2:0}'); assert.deepEqual(r.am,['Watch for ice',1],'wet, then below freezing');
    r=await run(5,'(h)=>({T:31,pop:60,sf:"Freezing Rain"})','{ice:i=>.3}'); assert.deepEqual([r.am[0],r.am[1],r.best[1]],['Icy roads',2,'Poor']);
    r=await run(13,'(h)=>({T:92,rh:60})'); assert.equal(r.am,null,'the morning is over'); assert.equal(r.best[1],'Poor','heat index over 98'); assert.deepEqual(r.last.slice(0,2),['Wear','As little as you can']);
    r=await run(18,'(h)=>({T:60})'); assert.equal(r.name,'Wednesday','from 5 PM it is about tomorrow'); assert.ok(r.am&&r.pm); assert.match(r.say,/^Planning Wednesday\./);
    for (const x of [r]) assert.ok(!/undefined|NaN|null|°/.test(x.say));
    assert.ok(await p.evaluate(()=>{ TVM._CFG.seg=''; const l=TVM._rundown().map(s=>s.id); return l.indexOf('day')>l.indexOf('hourly')&&l.indexOf('day')<l.indexOf('forecast')&&TVM._actOf('day')==='next'; }),'it belongs to the next 24 hours, before the week (v3.236.0)');
    for (const [name,s] of [['wet','scene(5,(h)=>({T:45,pop:h<9?80:0,sf:h<9?"Rain":"Cloudy"}))'],['deep','scene(5,(h,i)=>({T:26,pop:90,sf:"Snow"}),{snow:i=>13,evt:(z,H)=>({kind:"snow",sn:9,a:z,b:z+22*H,pk:[],phase:"ongoing",W:[z,z+22*H]})})'],['late','scene(15,(h)=>({T:20}))']]) {
      await p.evaluate(s+'; TVM._CFG.seg="day"; TVM._S.paused=true; document.querySelector(".tv-stage").innerHTML=""; TVM.go(0)'); await p.waitForFunction(()=>document.querySelector('.tv-stage:not(.out) .tv-plan'),null,{timeout:9000});
      for (const [width,height] of [[1180,820],[1920,1080],[1024,768],[820,1180],[390,844]]) { await p.setViewportSize({width,height}); await p.waitForTimeout(150);
        if (process.env.TV_SHOTS) { await p.waitForTimeout(700); await p.screenshot({path:process.env.TV_SHOTS+'/day-'+name+'-'+width+'.png'}); }
        assert.deepEqual(await p.evaluate(()=>{ const s=document.querySelector('.tv-stage').getBoundingClientRect(); return [...document.querySelectorAll('.tv-plan>*,.tv-plan-c,.tv-plan-strip>div,.tv-plan-key')].filter(e=>{ const r=e.getBoundingClientRect(); return r.right>s.right+3||r.bottom>s.bottom+3||e.scrollWidth>e.clientWidth+3||e.scrollHeight>e.clientHeight+4; }).map(e=>e.className+' '+e.textContent.slice(0,40)); }),[],name+' '+width); }
      await p.setViewportSize({width:1180,height:820});
    }
    assert.deepEqual(errors,[]); console.log('PASS plan your day: commutes, best hours, shovel, umbrella and coat, today and tomorrow, at five screen sizes');
  } finally { await p.close(); }
}
if (require.main===module) (async()=>{ const b=await launch(false); try { await day(b,process.argv[2]); } finally { await b.close(); } })().catch(e=>{console.error(e);process.exitCode=1;});
