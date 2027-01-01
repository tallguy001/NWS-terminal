'use strict';
/* One story, and a round edited around it (v3.222.0), on made-up evenings.
   The fault it comes from, at Oconomowoc on 28 December 2026: sixteen screens in four minutes on a quiet evening, eight of them on because "Every time
   round", three radar maps with nothing near on any, tonight and tomorrow on two screens running, and freezing fog on the morning roads on the ninth.
   What is checked: fog leads, with a screen of its own straight after what the station reports, and every screen that touches it says so; the round is
   shorter, holds one radar and no more, and leaves out what has nothing to say; what is left out comes back when it has something, and by turns
   otherwise; an echo, rain, an alert, a storm and More detail each bring the full round back; no reason is "every time round"; the fog's screen reads
   the towns' reports and fits at six screen sizes.   node tests/check_tv_lead.cjs <base url> */
const assert=require('node:assert/strict');
const {launch}=require('./lib.cjs');
const {setupTV}=require('./check_tv.cjs');
const {fixture}=require('./check_tv_live.cjs');
const SIZES=[[1920,1080],[1376,1032],[1180,820],[1024,768],[820,1180],[390,844]];
const KM='Patchy fog and low clouds will be possible again overnight into early Thursday morning. Some freezing fog may cause slick spots on roads.';
const NIGHT=`(h,i)=>({T:[33,34,33,32,31,31,30,30,31,31,30,30,30,30,30,32,35,38,40,41,41,39,37,36,34][i]??32,pop:2,sf:'Cloudy',w:3})`;
async function lead(browser,base) {
  const p=await browser.newPage({viewport:{width:1376,height:1032},serviceWorkers:'block'}), errors=[]; p.on('pageerror',e=>errors.push(e.message));
  try {
    await p.route('**/*',r=>{ const u=new URL(r.request().url()); return u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)?r.continue():r.abort(); });
    await p.goto(base+'/',{waitUntil:'domcontentloaded'}); await p.evaluate(setupTV); await p.evaluate(fixture);
    await p.evaluate(()=>{ window.disc=items=>{ let b=document.getElementById('nwAfdBody'); if (!b) { b=document.createElement('div'); b.id='nwAfdBody'; document.body.appendChild(b); } b.innerHTML='<ul class="nw-km">'+items.map(t=>'<li>'+t+'</li>').join('')+'</ul><p class="nw-meta">NWS Milwaukee/Sullivan WI, Dec 23, 6:15 PM CST.</p>'; b.dataset.at=String(Date.now()); };
      window.nearby=echo=>{ TVM._nowl._N.fake={at:Date.now(),echo:echo||null,ltg:null}; }; window.round=c=>{ TVM._S.cycle=c||0; const L=TVM._rundown().map(s=>s.id); TVM._S.cycle=0; return L; }; });
    const run=(f,o)=>p.evaluate(`live(18.45,${f},${o||'{}'})`), OB=`obs:{tempF:33,desc:'Clear'}`, round=c=>p.evaluate(c=>round(c),c), why=id=>p.evaluate(id=>TVM._why(TVM._byId(id)),id);

    // 1. fog leads
    await run(NIGHT,`{${OB}}`); await p.evaluate(k=>disc([k]),KM); await run(NIGHT,`{${OB}}`); await p.evaluate(()=>{ window._nowObs.x.dewF=32; nearby(); });
    let ids=await round(); assert.equal(await p.evaluate(()=>TVM._lead.topic()),'fog'); assert.deepEqual(ids.slice(0,4),['open','now','fog','regional'],'the story\'s screen comes after what the station reports, then the one radar: '+ids.join(' '));
    assert.equal(await why('open'),'The top story: freezing fog possible overnight'); assert.equal(await why('fog'),'The top story: freezing fog possible overnight'); assert.equal(await why('now'),'The air is 1° from saturated: fog can form');
    assert.equal(await why('forecaster'),'What they say about the fog'); assert.equal(await why('day'),'The morning commute: slick in spots'); assert.equal(await why('satellite'),'Where the low cloud is');

    // 2. a quiet evening: shorter, one radar, nothing twice
    await p.evaluate(()=>disc(['A quiet week.'])); await run(NIGHT,`{${OB}}`); await p.evaluate(()=>nearby()); ids=await round();
    const own=ids.filter(x=>!/^(wpc|wpcrisk|spc|haz|cpc|ext-\d|more-\w+)$/.test(x)); /* v3.242.0 and v3.244.0: the days ahead, the national centers' maps and the site's other maps, asked for on every round, are over and above it */ assert.ok(own.length<=16&&own.length>=10&&ids.length-own.length<=14,'a quiet round is '+ids.length+': '+ids.join(' ')); assert.equal(ids.filter(x=>/^(radar|regional|nationalRadar)$/.test(x)).length,1,'one radar'); assert.ok(!ids.includes('outlook')&&!ids.includes('fog')); assert.deepEqual(ids.slice(ids.indexOf('temps'),ids.indexOf('temps')+3),['temps','winds','visib'],'temperatures, winds and visibility in a row (v3.233.0)');
    for (const c of [0,1,2,3,4,5]) { const L=await round(c); assert.equal(L.filter(x=>/^(radar|regional|nationalRadar)$/.test(x)).length,1); for (const k of ['open','now','temps','winds','visib','hourly','forecast','day']) assert.ok(L.includes(k),'round '+c+' has '+k); }
    const six=new Set((await Promise.all([0,1,2,3,4,5].map(round))).flat()); for (const k of ['satellite','temps','surface','almanac','cams']) assert.ok(six.has(k),k+' comes round by turns');
    assert.deepEqual(await p.evaluate(()=>TVM._rundown().map(s=>[s.id,TVM._why(s)]).filter(x=>!x[1]||/every time round|by turns/i.test(x[1]))),[],'a reason on each, and none of them "every time round"');

    // 3. what brings a screen back
    await p.evaluate(()=>nearby({mi:12,deg:270,n:40})); ids=await round(); assert.ok(ids.includes('radar')&&!ids.includes('regional'),'an echo 12 miles off: the local radar'); assert.match(await why('radar'),/on radar 12 miles west$/);
    await p.evaluate(()=>{ nearby(); TVM._S.tick=[24,30,33,38].map((t,i)=>({near:true,tf:t,df:t-8,vis:10,city:'T'+i,t:Date.now(),la:43,lo:-88,sky:'',wx:''})); }); assert.ok((await round(1)).includes('temps')); assert.equal(await why('temps'),'A 14° spread across the region');
    await p.evaluate(()=>{ climateNormals={avgHigh:TVM.show().opening.periods.filter(x=>x.high).pop().temp-11,avgLow:15,recordHigh:{value:62,year:1984},recordLow:{value:-13,year:2000}}; }); assert.match(await why('almanac'),/ is \d+° above normal$/); assert.ok((await round(2)).includes('almanac'));
    await run(NIGHT,`{${OB},mode:'pro'}`); assert.ok((await round()).includes('outlook'),'More detail is the whole round');
    await run(NIGHT,`{${OB},alerts:[{event:'Winter Weather Advisory',status:'Actual',ends:Date.now()+6*3600000,onset:Date.now()-3600000,desc:'',area:'Waukesha'}]}`); assert.ok((await round()).length>11,'and so it is under an alert');

    // 4. the fog's screen: the towns, the hours, at six sizes
    assert.deepEqual(await p.evaluate(()=>['KRYV 290015Z 00000KT 10SM CLR','X 1 1/2SM BR','X M1/4SM FG','X 1/2SM FG','X 27005KT','X P6SM'].map(TVM._visOf)),[10,1.5,0.25,0.5,null,6]);
    await p.evaluate(k=>disc([k]),KM); await run(NIGHT,`{${OB}}`);
    await p.evaluate(()=>{ window._nowObs.x.dewF=32; window._nowObs.wind='Calm'; TVM._S.tick=[['Fond du Lac',31,31,0.25,'FZFG'],['Madison',32,31,4,'BR'],['Milwaukee',33,30,10,''],['Janesville',32,32,7,''],['West Bend',28,27,9,''],['Sheboygan',32,27,10,'']].map(x=>({near:true,city:x[0],tf:x[1],df:x[2],vis:x[3],wx:x[4],sky:'',t:Date.now()-600000,la:43,lo:-88}));
      TVM._CFG.seg='fog'; TVM._S.paused=true; TVM.go(0); });
    await p.waitForFunction(()=>TVM._S.cur&&TVM._S.cur.id==='fog'&&TVM._S.dur>0&&document.querySelector('.tv-fog'),null,{timeout:15000});
    const F=await p.evaluate(()=>({t:[...document.querySelectorAll('.tv-fog-t p')].map(e=>e.innerText.replace(/\s+/g,' ')),on:document.querySelectorAll('.tv-fog-strip .on').length,n:document.querySelectorAll('.tv-fog-strip div').length,c:document.querySelector('.tv-fog-cs').innerText,h:document.querySelector('.tv-h').textContent}));
    assert.equal(F.h,'Freezing fog'); assert.match(F.t[0],/Fond du Lac Fog or mist ¼ mi/); assert.equal(F.t.length,5); assert.ok(F.on>=10&&F.on<F.n,'the hours it is spoken of for: '+F.on+' of '+F.n); assert.match(F.c,/1° apart/);
    for (const [width,height] of SIZES) { await p.setViewportSize({width,height}); await p.waitForTimeout(300); if (process.env.TV_SHOTS) await p.screenshot({path:process.env.TV_SHOTS+'/fog-'+width+'x'+height+'.jpg',type:'jpeg',quality:82});
      const bad=await p.evaluate(()=>{ const s=document.querySelector('.tv-stage'), R=s.getBoundingClientRect(), out=[]; if (s.scrollHeight>s.clientHeight+3) out.push('runs over by '+(s.scrollHeight-s.clientHeight)); document.querySelectorAll('.tv-fog b,.tv-fog i,.tv-fog span,.tv-fog em').forEach(e=>{ const r=e.getBoundingClientRect(); if (r.width&&(r.right>R.right+2||r.bottom>R.bottom+2||r.left<R.left-2)) out.push('off the stage: '+e.textContent.slice(0,30)); if (e.scrollWidth>e.clientWidth+2&&e.clientWidth&&getComputedStyle(e).display!=='inline') out.push('cut: '+e.textContent.slice(0,30)); }); return out; });
      assert.deepEqual(bad,[],width+'x'+height+': '+bad.join('; ')); }
    assert.deepEqual(errors,[]);
    console.log('PASS fog leads with a screen of its own; a quiet round of 8 to 11 screens with one radar; what is left out comes back when it has something to say; the full round under an alert, a storm or More detail; the fog\'s screen at six sizes');
  } finally { await p.close(); }
}
if (require.main===module) (async()=>{ const b=await launch(false); try { await lead(b,process.argv[2]); } finally { await b.close(); } })().catch(e=>{console.error(e);process.exitCode=1;});
