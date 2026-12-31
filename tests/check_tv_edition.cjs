'use strict';
/* Terminal TV's editions, the overnight screen, Since you last looked, and the narrator's headline (v3.183.0), on made-up days.
   What is checked: the edition by the clock at the place; the morning rundown (the day plan before the hours, the satellite after the
   week) and the evening one (tonight and tomorrow before the hours), with the story's screens where they were; a quiet night as one
   dimmed screen and the radar, and the full show when anything is happening (a fall, rain at the station, an alert, echoes near) or on
   a tap; National and Storm untouched; what changed since the last visit (temperature, an alert, rain begun, the snow total, the
   headline then), said once, and not after 20 minutes away or two days; the narrator saying the headline of a story and nothing new on
   a plain day; and that the new screens fit at six sizes. */
const assert=require('node:assert/strict');
const {launch}=require('./lib.cjs');
const {setupTV}=require('./check_tv.cjs');
const {fixture,EVENING,BLOCKS}=require('./check_tv_live.cjs');
const SIZES=[[1920,1080],[1376,1032],[1180,820],[1024,768],[820,1180],[390,844]];
const QUIET=`(h,i)=>({T:34-(i%24>12?4:0),pop:5})`;
async function editions(browser,base) {
  const p=await browser.newPage({viewport:{width:1180,height:820},serviceWorkers:'block'}), errors=[]; p.on('pageerror',e=>errors.push(e.message));
  try {
    await p.route('**/*',r=>{ const u=new URL(r.request().url()); return u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)?r.continue():r.abort(); });
    await p.goto(base+'/',{waitUntil:'domcontentloaded'}); await p.evaluate(setupTV); await p.evaluate(fixture);
    await p.evaluate(()=>{ TVM._CFG.edition=''; TVM._S.wakeUntil=0; window.scene=(at,f,o)=>{ TVM._nowl._N.fake=null; TVM._S.wakeUntil=0; const r=live(at,f,o||{}); TVM._CFG.edition=''; return {...r,ed:TVM._edition(),night:TVM._quietNight(),ids:TVM._rundown().map(s=>s.id)}; }; });
    const run=(t,f,o)=>p.evaluate(`scene(${t},${f},${o||'{}'})`);

    // 1. the edition by the clock, and what each moves
    let r=await run(13,QUIET,`{obs:{tempF:34}}`); assert.equal(r.ed,'day'); const day=r.ids; assert.ok(!day.includes('outlook')&&day.indexOf('day')<day.indexOf('forecast')&&day.indexOf('satellite')<day.indexOf('hourly'));
    r=await run(7.5,QUIET,`{obs:{tempF:30}}`); assert.equal(r.ed,'morning'); assert.ok(r.ids.indexOf('day')>0&&r.ids.indexOf('day')<r.ids.indexOf('hourly'),'the day plan before the hours: '+r.ids.join(' ')); assert.ok(r.ids.indexOf('satellite')<r.ids.indexOf('hourly'),'the satellite with what is happening now (v3.236.0)');
    assert.deepEqual(r.ids.slice().sort(),day.slice().sort(),'the same screens, in another order'); /* v3.222.0: tonight and tomorrow is left out while the opening's cards have said it all; the evening edition has it */ assert.equal(await p.evaluate(()=>TVM._why(TVM._byId('day'))),'The morning edition: the commute and the day');
    r=await run(18.5,QUIET,`{obs:{tempF:33}}`); assert.equal(r.ed,'evening'); assert.ok(r.ids.indexOf('outlook')<r.ids.indexOf('hourly'),'tonight and tomorrow before the hours'); assert.equal(await p.evaluate(()=>TVM._why(TVM._byId('outlook'))),'The evening edition: tonight and tomorrow');
    r=await run(17.6,EVENING,`{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS}}`); assert.deepEqual(r.ids.slice(0,8),['open','now','radar','surface','temps','winds','visib','turn'],'the story\'s screens keep their place in the evening');
    assert.equal(await p.evaluate(()=>{ TVM._CFG.edition='day'; const e=TVM._edition(); TVM._CFG.edition=''; return e; }),'day','the address can fix the edition');

    // 2. a quiet night: one dimmed screen and the radar. Anything happening, or a tap, brings the full show back.
    r=await run(26,QUIET,`{obs:{tempF:31}}`); assert.equal(r.ed,'overnight'); assert.equal(r.night,true); assert.deepEqual(r.ids,['night','radar']);
    assert.equal((await run(26,QUIET,`{obs:{tempF:31,desc:'Light Snow'}}`)).night,false,'snow at the station: the full show');
    assert.equal((await run(26,QUIET,`{obs:{tempF:31},alerts:[{event:'Wind Chill Advisory',status:'Actual',ends:Date.now()+6*3600000,onset:Date.now()-3600000,desc:'',area:'Waukesha'}]}`)).night,false,'an alert: the full show');
    assert.equal((await run(25.5,`(h,i)=>(${EVENING})(h,i+8)`,`{obs:{tempF:45}}`)).night,false,'a sharp fall under way: the full show');
    r=await run(26,`(h,i)=>({T:28,pop:i>=10&&i<20?85:5,sf:i>=10&&i<20?'Snow':'Cloudy'})`,`{obs:{tempF:28},blocks:{snow:[[10,6,60],[16,6,40]],qpf:[[10,6,6],[16,6,4]]}}`); assert.equal(r.night,false,'four inches of snow ten hours off: the full show, with the storm leading'); assert.equal(r.ids[1],'event');
    assert.equal((await run(26,`(h,i)=>({T:26,pop:i<3?31:5,sf:i<3?'Chance Light Snow':'Cloudy'})`,`{obs:{tempF:26}}`)).night,false,'v3.183.1: a 31% chance of snow this hour is not a quiet night');
    await run(26,QUIET,`{obs:{tempF:31}}`); assert.equal(await p.evaluate(()=>{ TVM._nowl._N.fake={at:Date.now(),echo:{mi:18,deg:260,n:50}}; return TVM._quietNight(); }),false,'echoes 18 miles off: the full show');
    assert.equal(await p.evaluate(()=>{ TVM._nowl._N.fake=null; TVM._CFG.mode='national'; const n=TVM._quietNight(); TVM._CFG.mode='storm'; const s=TVM._quietNight(); TVM._CFG.mode='local'; return n||s; }),false,'National and Storm have no overnight screen');
    await p.evaluate(()=>{ TVM._S.paused=false; TVM._S.prev=null; TVM.go(); }); await p.waitForFunction(()=>TVM._S.cur&&TVM._S.cur.id==='night'&&TVM._S.dur>0&&!document.querySelector('.tv-stage').classList.contains('out'),null,{timeout:15000});
    assert.equal(await p.evaluate(()=>document.getElementById('tvEl').classList.contains('night')),true,'dimmed'); assert.match(await p.locator('.tv-night-clock').textContent(),/^\d+:\d\d (AM|PM)$/); assert.equal(await p.locator('#tvEl .tv-why').textContent(),'A quiet night: dimmed until something changes');
    assert.match(await p.locator('.tv-night-rows').textContent(),/NextDry /); assert.equal(await p.evaluate(()=>TVM._S.dur>=200000),true,'it stays four minutes');
    for (const [width,height] of SIZES) { await p.setViewportSize({width,height}); await p.waitForTimeout(250); if (process.env.TV_SHOTS) await p.screenshot({path:process.env.TV_SHOTS+'/night-'+width+'x'+height+'.jpg',type:'jpeg',quality:80});
      assert.deepEqual(await p.evaluate(()=>{ const s=document.querySelector('.tv-stage').getBoundingClientRect(); return [...document.querySelectorAll('.tv-night-clock,.tv-night-now,.tv-night-rows p')].filter(e=>{ const r=e.getBoundingClientRect(); return r.width&&(r.left<s.left-3||r.right>s.right+3||r.top<s.top-3||r.bottom>s.bottom+3); }).map(e=>e.className+' '+e.textContent.slice(0,30)); }),[],'overnight '+width+'x'+height); }
    await p.setViewportSize({width:1180,height:820});
    await p.locator('#tvEl .tv-stage').click(); await p.waitForFunction(()=>TVM._S.cur&&TVM._S.cur.id==='open',null,{timeout:15000});
    assert.equal(await p.evaluate(()=>[TVM._quietNight(),document.getElementById('tvEl').classList.contains('night'),TVM._rundown().length>6].join()),'false,false,true','a tap: the full show, not dimmed');
    await p.evaluate(()=>{ TVM._S.paused=true; });

    // 3. Since you last looked
    const D=await p.evaluate(()=>{ const S=TVM._since, was={key:'k',t:0,temp:45,h:'Rain this afternoon: about 0.3 inch',wet:false,al:['Wind Advisory'],sn:2.1,q:null}, now={key:'k',t:1,temp:33,h:'Snow tonight: around 4 inches',wet:false,al:['Winter Weather Advisory'],sn:4,q:null};
      return [S.diff(was,now),S.diff(was,{...was,temp:43}),S.diff(was,{...was,h:'Something else'})]; });
    assert.deepEqual(D[0],[['Down 12°','45° then, 33° now'],['Winter Weather Advisory','Issued since'],['Wind Advisory','No longer in force'],['Snow in the forecast: 4 inches','It was 2.1 inches'],['The headline then','Rain this afternoon: about 0.3 inch']]);
    assert.deepEqual([D[1],D[2]],[[],[]],'two degrees is not a change, and a new headline alone is not said');
    const visit=(ago,temp)=>p.evaluate(([ago,temp])=>{ const B=TVM._since._B, n=TVM._since.snap(); B.prev={...n,t:Date.now()-ago*60000,temp}; B.got=true; B.rows=null; B.shown=false; TVM._CFG.fast=false; TVM._since.check(); return [TVM._since.due(),TVM._rundown().map(s=>s.id).join()]; },[ago,temp]);
    await run(13,QUIET,`{obs:{tempF:34}}`); assert.deepEqual((await visit(20,50))[0],false,'20 minutes away is not "since you last looked"'); assert.deepEqual((await visit(50*60,50))[0],false,'nor two days');
    assert.deepEqual(await visit(300,50),[true,'since']);
    await p.evaluate(()=>{ TVM._S.paused=true; TVM._S.prev=null; TVM.go(); }); await p.waitForFunction(()=>TVM._S.cur&&TVM._S.cur.id==='since'&&TVM._S.dur>0&&!document.querySelector('.tv-stage').classList.contains('out'),null,{timeout:15000});
    assert.equal(await p.locator('#tvEl .tv-h').textContent(),'Since you last looked'); assert.equal(await p.locator('#tvEl .tv-lead').textContent(),'Down 16°: 50° then, 34° now'); assert.match(await p.locator('#tvEl .tv-sub').textContent(),/^Terminal TV was last up here at \d+ (AM|PM), 5 hours ago$/);
    for (const [width,height] of SIZES) { await p.setViewportSize({width,height}); await p.waitForTimeout(250); if (process.env.TV_SHOTS) await p.screenshot({path:process.env.TV_SHOTS+'/since-'+width+'x'+height+'.jpg',type:'jpeg',quality:80});
      assert.deepEqual(await p.evaluate(()=>{ const s=document.querySelector('.tv-stage').getBoundingClientRect(); return [...document.querySelectorAll('.tv-since-row')].filter(e=>{ const r=e.getBoundingClientRect(); return r.left<s.left-3||r.right>s.right+3||r.top<s.top-3||r.bottom>s.bottom+3; }).length; }),0,'since '+width+'x'+height); }
    await p.setViewportSize({width:1180,height:820});
    assert.deepEqual(await p.evaluate(()=>[TVM._since.due(),TVM._rundown()[0].id]),[false,'open'],'said once, then the show');

    // 4. the narrator says the headline of a story, and nothing new on a plain day
    await run(17.6,EVENING,`{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS}}`);
    assert.match(await p.evaluate(()=>TVM._voice.script('open')),/^Here is your local forecast\. Sharply colder this evening, 24 degrees by 5 AM\. \S/);
    await run(13,QUIET,`{obs:{tempF:34}}`); assert.match(await p.evaluate(()=>TVM._voice.script('open')),/^Here is your local forecast\. (Today|This Afternoon|Tonight|[A-Z][a-z]+day)/);
    assert.deepEqual(errors,[]);
    console.log('PASS editions by the clock, a quiet night dimmed and woken, Since you last looked said once, the narrator\'s headline, at six sizes');
  } finally { await p.close(); }
}
if (require.main===module) (async()=>{ const b=await launch(false); try { await editions(b,process.argv[2]); } finally { await b.close(); } })().catch(e=>{console.error(e);process.exitCode=1;});
