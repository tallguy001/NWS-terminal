'use strict';
/* Stories that begin and end, and a reason on every screen (v3.180.0), on made-up evenings.
   The faults it comes from, all at Oconomowoc on the evening of 23 December 2026 with a cold front through: the opening went from the
   fall ("Sharply colder tonight") to the rain and back as the fall still to come crossed 15° (36° with 22° to come at 8:45 PM is 14°); it
   said nothing about the freeze once the station was at 32°; "The cooldown" left the rundown as soon as less than 20° of it was left; and
   one screen said "Snow now" in a dry stretch the opening had right.
   What is checked: a fall that has begun is held from where it began until the low is 4° away, across a quiet hour's check and not across
   three hours unseen or another place; its last stretch says how far it has come; below freezing on wet roads is said after the station
   gets there; the cooldown screen stays while the fall is the story; the lead does not change hands until the other story is clearly
   bigger; the event's line agrees with the opening in a dry stretch; and every screen in every rundown, and every screen there is, has a
   reason, shown under the acts at six screen sizes without being cut short or sitting on anything. */
const assert=require('node:assert/strict');
const {launch}=require('./lib.cjs');
const {setupTV}=require('./check_tv.cjs');
const {fixture,EVENING,BLOCKS}=require('./check_tv_live.cjs');
const SIZES=[[1920,1080],[1376,1032],[1180,820],[1024,768],[820,1180],[390,844]];
const at=n=>`(h,i)=>(${EVENING})(h,i+${n})`;   // the same evening's forecast, n hours on
async function story(browser,base) {
  const p=await browser.newPage({viewport:{width:1180,height:820},serviceWorkers:'block'}), errors=[]; p.on('pageerror',e=>errors.push(e.message));
  try {
    await p.route('**/*',r=>{ const u=new URL(r.request().url()); return u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)?r.continue():r.abort(); });
    await p.goto(base+'/',{waitUntil:'domcontentloaded'});
    await p.evaluate(setupTV); await p.evaluate(fixture);
    const run=(t,f,o)=>p.evaluate(`live(${t},${f},${o||'{}'})`), held=()=>p.evaluate(()=>TVM._STORY.get());

    // 1. the fall begins at 5:36 PM, and is the story until the low is close
    let r=await run(17.6,EVENING,`{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS}}`);
    assert.equal(r.h,'Sharply colder this evening: 51° now, 24° by 5 AM'); assert.equal((await held()).t0,51,'the story is held from where it began');
    assert.equal(JSON.parse(await p.evaluate(()=>lsGet('tv_story_1','null'))).t0,51,'and kept for a reload');
    r=await run(19.6,at(2),`{keep:1,obs:{tempF:45,desc:'Light Rain'},blocks:${BLOCKS}}`); assert.match(r.h,/^Sharply colder tonight: 45° now/);
    // 8:45 PM: 36° with 22° to come is a fall of 14°. On its own that is not a sharp fall; as the story already running, it is.
    r=await run(20.75,at(3),`{obs:{tempF:36,desc:'Cloudy'}}`); assert.equal(r.crash,false,'the fixture: seen for the first time, 14° to come is not a sharp fall'); assert.doesNotMatch(r.h,/Sharply/);
    await run(17.6,EVENING,`{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS}}`); await run(19.6,at(2),`{keep:1,obs:{tempF:45,desc:'Light Rain'},blocks:${BLOCKS}}`);
    r=await run(20.75,at(3),`{keep:1,obs:{tempF:36,desc:'Cloudy'}}`);
    assert.equal(r.h,'Sharply colder late tonight: 36° now, 22° by 7 AM','the lead does not change at the 15° line'); assert.match(r.note,/Below freezing by|below 32°/);
    assert.deepEqual(r.ids.slice(0,8),['open','now','radar','surface','temps','winds','visib','turn'],'and its screens stay, the cooldown among them with 14° of it left');
    assert.ok(await p.evaluate(()=>{ const s=TVM._turn(); return s&&!s.wind&&s.diff<=-13&&s.diff>-20; }),'the cooldown is drawn from the fall that is the story');
    // 11:15 PM and 1:30 AM: the last stretch, and the freeze after the station got there
    r=await run(23.25,at(6),`{keep:1,obs:{tempF:30,desc:'Cloudy'}}`); assert.match(r.h,/^Sharply colder|^Still falling/);
    const ROWS=`[[230,36,270,15,'Light Rain'],[170,34,270,15,'Light Rain'],[110,32,270,15,'Cloudy'],[50,30,270,15,'Cloudy'],[20,28,270,15,'Cloudy']]`;
    r=await run(25.5,at(8),`{keep:1,obs:{tempF:28,desc:'Cloudy'},rows:${ROWS}}`);
    assert.equal(r.h,'Still falling: 28° now, 21° by 9 AM'); assert.match(r.note,/^Down 23° since 5:35 PM\. Below freezing since about 11:40 PM: wet roads and walks can be icy\./);
    assert.deepEqual(await p.evaluate(()=>{ const f=TVM._froze(); return f&&f.wet; }),true);
    // the same reports with no rain in them: below freezing is not called a danger on dry roads
    r=await run(25.5,at(8),`{keep:1,obs:{tempF:28,desc:'Cloudy'},rows:${ROWS.replace(/Light Rain/g,'Cloudy')}}`); assert.doesNotMatch(r.note,/icy/);
    // 4 AM: 23° with 21° to come. The story is over, and what it did is kept for "what just happened".
    r=await run(28,at(11),`{keep:1,obs:{tempF:23,desc:'Cloudy'}}`); assert.equal(r.crash,false); assert.doesNotMatch(r.h,/Sharply|Still falling/);
    let h=await held(); assert.equal(h.t0,null); assert.equal(h.fell.from,51); assert.equal(h.fell.to,23);
    // not held across three hours with the screen off, nor for another place
    await run(17.6,EVENING,`{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS}}`);
    r=await run(20.75,at(3),`{keep:1,obs:{tempF:36,desc:'Cloudy'}}`); assert.equal(r.crash,false,'three hours unseen: the story is not carried');
    await run(17.6,EVENING,`{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS}}`);
    assert.equal(await p.evaluate(()=>{ const la=currentLat; currentLat=String(+la+1); const g=TVM._STORY.get(); currentLat=la; return g; }),null,'another place does not inherit it');

    /* 2. which story leads. At 7:37 PM the fall led over half an inch of snow showers (v3.177.1). The forecast raising the snow to 1.2 in
       does not take the lead from a fall already leading; 1.6 in does; and the snow then keeps it until it is clearly the smaller. */
    const LATER=`(h,i)=>({T:[43,39,35,32,30,29,28,27,26,25,24,22,22,22,22,23,23,24,24,24,23,22,21,20,19][i]??18,pop:[85,75,60,23,15,15,30,35,45,41,35,30,30,10][i]??5,
      sf:i<2?'Light Rain':i===2?'Rain And Snow':i<6?'Slight Chance Snow Showers':i<13?'Chance Snow Showers':'Cloudy',dir:i<2?'SW':'W',w:i<2?16:20})`;
    const snow=(mm,keep)=>run(19.62,LATER,`{${keep?'keep:1,':''}obs:{tempF:43,desc:'Light Rain'},blocks:{snow:[[-1,6,2.5],[5,6,${mm}],[11,6,0],[17,6,0]],qpf:[[-1,6,3],[5,6,0.6],[11,6,0],[17,6,0]]}}`);
    const sn=()=>p.evaluate(()=>Math.round(TVM._event().sn*10)/10);
    r=await snow(10.2); assert.match(r.h,/^Sharply colder tonight: 43° now/); assert.equal(await sn(),0.5);
    r=await snow(28,1); assert.equal(await sn(),1.2); assert.match(r.h,/^Sharply colder/,'1.2 in of snow does not take the lead from a fall already leading');
    r=await snow(28); assert.doesNotMatch(r.h,/Sharply/,'the fixture: seen for the first time, 1.2 in of snow leads');
    await snow(10.2); r=await snow(38.2,1); assert.equal(await sn(),1.6); assert.doesNotMatch(r.h,/Sharply/,'1.6 in does');
    r=await snow(23,1); assert.equal(await sn(),1); assert.doesNotMatch(r.h,/Sharply/,'and the snow keeps the lead at an inch');
    r=await snow(10.2,1); assert.match(r.h,/^Sharply colder/,'until it is half an inch again');

    // 3. a dry stretch inside an event: the event's line says what the opening says
    r=await run(21.6,`(h,i)=>({...(${EVENING})(h,i+4),T:38})`,`{obs:{tempF:38,desc:'Cloudy'},blocks:{qpf:[[-9,6,5.1],[-3,6,5.8],[3,6,0.3],[9,6,0.3]],snow:[[-9,6,0],[-3,6,0],[3,6,2.54],[9,6,5.08],[15,6,0]]}}`);
    if (r.phase==='ongoing') { assert.match(r.h,/^Snow showers from about 1 AM/); assert.match(r.line,/^Snow showers from about 1 AM/,'not "now" in a dry stretch'); assert.doesNotMatch(r.line,/ now[,;]/); }
    else assert.fail('the fixture is meant to be an event under way with a dry stretch now: '+JSON.stringify([r.phase,r.h,r.line]));

    // 4. a reason on every screen: in each rundown, and for every screen there is
    const SCENES={ fall:`live(17.6,${EVENING},{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS}})`, detail:`live(17.6,${EVENING},{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS},mode:'pro'})`,
      storm:`live(17.6,${EVENING},{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS},mode:'storm'})`, quiet:`live(13,(h,i)=>({T:40-(i%24>12?6:0),pop:5}),{obs:{tempF:40}})`,
      snow:`live(19.62,${LATER},{obs:{tempF:43,desc:'Light Rain'},blocks:{snow:[[-1,6,2.5],[5,6,60],[11,6,0],[17,6,0]],qpf:[[-1,6,3],[5,6,6],[11,6,0],[17,6,0]]}})`,
      warned:`live(13,(h,i)=>({T:40,pop:5}),{obs:{tempF:40},alerts:[{event:'Winter Storm Warning',status:'Actual',ends:Date.now()+6*3600000,onset:Date.now()-3600000,desc:'',area:'Waukesha'}]})` };
    for (const [name,scene] of Object.entries(SCENES)) {
      const out=await p.evaluate(scene+`; TVM._rundown().map(s=>[s.id,TVM._why(s)])`);
      assert.ok(out.length>=6,name+': a rundown'); assert.deepEqual(out.filter(x=>!x[1]).map(x=>x[0]),[],name+': screens with no reason');
      assert.deepEqual(out.filter(x=>x[1].length>62).map(x=>x.join(' = ')),[],name+': a reason is one short line');
      if (name==='fall') { const w=Object.fromEntries(out); assert.equal(w.open,'The top story: the fall to 24°'); assert.equal(w.surface,'Part of the story: the fall to 24°'); assert.equal(w.turn,'Part of the story: the fall to 24°');
        assert.equal(w.radar,'Rain is falling at the station'); assert.match(w.hourly,/^Down to \d+° by /,'v3.222.0: a reason is what the screen has to say'); if (w.forecaster) assert.equal(w.forecaster,'What the forecasters are watching'); }
      assert.deepEqual(out.filter(x=>/^Every time round|by turns/.test(x[1])).map(x=>x.join(' = ')),[],name+': "every time round" is no reason');
      if (name==='warned') assert.equal(Object.fromEntries(out).open,'Winter Storm Warning in force for Oconomowoc');
    }
    await p.evaluate(SCENES.quiet);
    assert.deepEqual(await p.evaluate(()=>TVM._segs().filter(s=>s.id!=='tornado'&&!TVM._why(s)).map(s=>s.id)),[],'every screen there is has a reason; a new screen without one fails here');

    // 5. the reason is on the screen, whole, and clear of the acts and the title
    for (const [id,scene] of [['open',SCENES.fall],['turn',SCENES.fall],['hourly',SCENES.quiet],['forecast',SCENES.warned]]) {
      await p.evaluate(scene+`; TVM._CFG.seg='${id}'; TVM._S.paused=true; document.querySelector('.tv-stage').innerHTML=''; TVM.go(0)`);
      await p.waitForFunction(id=>TVM._S.cur&&TVM._S.cur.id===id&&TVM._S.dur>0&&!document.querySelector('.tv-stage').classList.contains('out'),id,{timeout:15000});
      assert.equal(await p.locator('#tvEl .tv-why').textContent(),await p.evaluate(()=>TVM._why(TVM._S.cur)),id+': the line on screen is the screen\'s reason');
      for (const [width,height] of SIZES) { await p.setViewportSize({width,height}); await p.waitForTimeout(250);
        if (process.env.TV_SHOTS) await p.screenshot({path:process.env.TV_SHOTS+'/why-'+id+'-'+width+'x'+height+'.jpg',type:'jpeg',quality:80});
        const bad=await p.evaluate(()=>{ const B=s=>{ const e=document.querySelector('#tvEl '+s); return e&&e.getBoundingClientRect(); }, w=document.querySelector('#tvEl .tv-why'), r=w.getBoundingClientRect(), out=[];
          if (!r.width||!r.height) out.push('not shown'); if (w.scrollWidth>w.clientWidth+1) out.push('cut short');
          for (const s of ['.tv-acts','.tv-h','.tv-bug','.tv-modes','.tv-network']) { const b=B(s); if (b&&b.width&&r.left<b.right-1&&r.right>b.left+1&&r.top<b.bottom-1&&r.bottom>b.top+1) out.push('on '+s); }
          const act=document.querySelector('#tvEl .tv-act'); if (!act||!act.getBoundingClientRect().width) out.push('no acts'); return out; });
        assert.deepEqual(bad,[],id+' '+width+'x'+height+': '+bad.join('; ')); }
      await p.setViewportSize({width:1180,height:820});
    }
    assert.deepEqual(errors,[]);
    console.log('PASS a fall held from where it began to where it ends, its last stretch and the freeze behind it; the lead changing hands only for a clearly bigger story; a dry stretch said the same on every screen; a reason on every screen, at six sizes');
  } finally { await p.close(); }
}
if (require.main===module) (async()=>{ const b=await launch(false); try { await story(b,process.argv[2]); } finally { await b.close(); } })().catch(e=>{console.error(e);process.exitCode=1;});
