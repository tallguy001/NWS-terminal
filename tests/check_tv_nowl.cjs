'use strict';
/* Terminal TV's live layer (v3.181.0), on made-up evenings: what is happening now, said as it happens.
   What is checked: the reader that finds the nearest echo and lightning in a picture (a block of echo is found with its distance and
   bearing, a lone speck is not, a turned picture gives the true bearing); the moments (below freezing on wet roads, rain beginning, a
   gust, echoes and lightning coming near), each said once, on screen over whatever is on and in the ticker's "Just in"; the one line at
   the head of the ticker ("Rain ends about 8 PM", "Roads can freeze about 10 PM"; "Dry until ..." on a quiet day); the radar in the
   corner on My Weather while echoes are inside 30 miles, and not otherwise; Upstream (towns the colder air has reached, in the quarter
   the new wind comes from, and not towns the other way); What just happened (after a fall, and after rain with a gust in it); and that
   all of it fits at six screen sizes. */
const assert=require('node:assert/strict');
const {launch}=require('./lib.cjs');
const {setupTV}=require('./check_tv.cjs');
const {fixture,EVENING,BLOCKS}=require('./check_tv_live.cjs');
const SIZES=[[1920,1080],[1376,1032],[1180,820],[1024,768],[820,1180],[390,844]];
async function nowl(browser,base) {
  const p=await browser.newPage({viewport:{width:1180,height:820},serviceWorkers:'block'}), errors=[]; p.on('pageerror',e=>errors.push(e.message));
  try {
    await p.route('**/*',r=>{ const u=new URL(r.request().url()); return u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)?r.continue():r.abort(); });
    await p.goto(base+'/',{waitUntil:'domcontentloaded'});
    await p.evaluate(setupTV); await p.evaluate(fixture);
    await p.evaluate(()=>{ window.fresh=()=>{ const N=TVM._nowl._N; N.q=[]; N.on=null; N.lastAt=0; N.fake=null; clearTimeout(N.onT); const m=document.querySelector('#tvEl .tv-moment'); if (m) m.hidden=true; TVM._LIVE.seen={}; TVM._LIVE.news=[]; TVM._S.tick=[]; };
      window.words=()=>TVM._nowl.found().map(m=>m[2]); });
    const run=(t,f,o)=>p.evaluate(`fresh(); live(${t},${f},${o||'{}'})`);

    // 1. the reader: a block of echo 20 squares west of the middle, half a mile a square
    assert.deepEqual(await p.evaluate(()=>{ const S=HRMAP._nearScan, blk=(i,j)=>i>=28&&i<=32&&j>=48&&j<=52, w=101, h=101;
      const a=S(blk,w,h,0.5,0), b=S((i,j)=>i===30&&j===50,w,h,0.5,0), c=S(blk,w,h,0.5,Math.PI/2), d=S((i,j)=>i<=4,w,h,1,0);
      return [Math.round(a.mi),Math.round(a.deg),a.n,b,Math.round(c.deg),d]; }),[9,270,25,null,0,null],'9 miles west, 25 squares; a speck is nothing; turned a quarter it is north; past 30 miles is not near');

    // 2. moments
    const ROWS=`[[230,36,270,15,'Light Rain'],[170,34,270,15,'Light Rain'],[110,33,270,15,'Cloudy'],[50,33,270,15,'Cloudy'],[20,31,270,15,'Cloudy']]`;
    await run(25.5,`(h,i)=>({T:30-i%6,pop:5})`,`{obs:{tempF:31,desc:'Cloudy'},rows:${ROWS}}`);
    assert.deepEqual(await p.evaluate('words()'),['Below freezing at Watertown: wet roads and walks can ice']);
    await run(19,`(h,i)=>({T:45,pop:60,sf:'Light Rain'})`,`{obs:{tempF:44,desc:'Light Rain'},rows:[[200,46,200,10,'Cloudy'],[140,46,200,10,'Cloudy'],[80,45,200,10,'Cloudy'],[25,44,200,12,'Light Rain'],[5,44,200,12,'Light Rain',47]]}`);
    assert.deepEqual(await p.evaluate('words()'),['Light rain has begun at Watertown','A 47 mph gust at Watertown']);
    // echoes and lightning, from the pictures: a dry station with rain on the radar 14 miles west, then lightning 8 miles southwest
    await run(15,`(h,i)=>({T:60,pop:40,sf:'Chance Showers And Thunderstorms'})`,`{obs:{tempF:60,desc:'Cloudy'}}`);
    await p.evaluate(()=>{ TVM._nowl._N.fake={at:Date.now()-120000,echo:{mi:14.2,deg:268,n:60},ltg:{mi:8.3,deg:221},ltgAt:Date.now()-300000}; });
    assert.deepEqual(await p.evaluate('words()'),['Storms on radar 14 miles west of Oconomowoc','Lightning 8 miles southwest of Oconomowoc']);
    assert.equal(await p.evaluate(()=>{ TVM._nowl._N.fake.echo.n=5; return words().length; }),1,'five half-mile squares of echo are not rain on the way');
    await run(15,`(h,i)=>({T:28,pop:40,sf:'Chance Snow Showers'})`,`{obs:{tempF:28,desc:'Cloudy'}}`); await p.evaluate(()=>{ TVM._nowl._N.fake={at:Date.now(),echo:{mi:4,deg:10,n:60}}; });
    assert.deepEqual(await p.evaluate('words()'),['Snow on radar 4 miles north of Oconomowoc']);
    assert.equal(await p.evaluate(()=>{ window._nowObs.desc='Light Snow'; return words().length; }),0,'not said once it is snowing at the station');
    // said once, on screen and in the ticker
    await run(25.5,`(h,i)=>({T:30-i%6,pop:5})`,`{obs:{tempF:31,desc:'Cloudy'},rows:${ROWS}}`);
    await p.evaluate(()=>{ TVM._CFG.fast=true; TVM._CFG.seg='hourly'; TVM._S.paused=true; TVM.go(0); TVM._nowl.look(); TVM._nowl.look(); });
    await p.waitForSelector('#tvEl .tv-moment:not([hidden])',{timeout:5000});
    assert.equal(await p.locator('#tvEl .tv-moment span').textContent(),'Below freezing at Watertown: wet roads and walks can ice'); assert.match(await p.locator('#tvEl .tv-moment b').textContent(),/^\d+:\d\d (AM|PM)$/);
    assert.equal(await p.evaluate(()=>TVM._nowl._N.q.length),0,'one moment, once'); assert.equal(await p.evaluate(()=>TVM._LIVE.news.filter(n=>/Below freezing/.test(n.text)).length),1,'and in the ticker\'s Just in');
    for (const [width,height] of SIZES) { await p.setViewportSize({width,height}); await p.evaluate(()=>{ const N=TVM._nowl._N; clearTimeout(N.onT); }); await p.waitForTimeout(700);
      if (process.env.TV_SHOTS) await p.screenshot({path:process.env.TV_SHOTS+'/moment-'+width+'x'+height+'.jpg',type:'jpeg',quality:80});
      const bad=await p.evaluate(()=>{ const m=document.querySelector('#tvEl .tv-moment'), r=m.getBoundingClientRect(), c=document.querySelector('#tvEl .tv-c').getBoundingClientRect(), t=document.querySelector('#tvEl .tv-tick').getBoundingClientRect(), s=m.querySelector('span'), out=[];
        if (!r.width) out.push('not shown'); if (r.left<c.left-1||r.right>c.right+1) out.push('off the side'); if (r.top<t.top-1||r.bottom>t.bottom+1) out.push('outside the ticker\'s place'); /* v3.245.0: it lay over the maps\' keys and the warnings\' words */ if (s.scrollWidth>s.clientWidth+1) out.push('cut short'); return out; });
      assert.deepEqual(bad,[],'moment '+width+'x'+height+': '+bad.join('; '));
      /* with a warning's text rolling in the whole foot, the two share it: neither covers the other, nor the map above */
      const two=await p.evaluate(()=>{ const T=document.getElementById('tvEl'), had=T.className, k=T.querySelector('.tv-crawl'), hid=k.classList.contains('hidden'); T.classList.add('has-crawl','warning-feed'); k.classList.remove('hidden'); const R=s=>T.querySelector(s).getBoundingClientRect(), m=R('.tv-moment'), c=R('.tv-crawl'), a=R('.tv-main'), f=R('.tv-c'), out=[];
        if (m.top<c.bottom-1) out.push('on the warning'); if (c.top<a.bottom-1) out.push('the warning on the map'); if (m.bottom>f.bottom+1||m.height<8) out.push('off the foot'); T.className=had; k.classList.toggle('hidden',hid); return out; });
      assert.deepEqual(two,[],'under a warning '+width+'x'+height+': '+two.join('; ')); }
    await p.setViewportSize({width:1180,height:820}); await p.evaluate(()=>{ TVM._CFG.fast=false; });

    // 3. the one line
    await run(17.6,EVENING,`{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS}}`);
    assert.deepEqual(await p.evaluate(()=>TVM._nowl.next()),['Rain ends about 8 PM','Roads can freeze about 10 PM']);
    await run(13,`(h,i)=>({T:40,pop:5})`,`{obs:{tempF:40}}`); let L=await p.evaluate(()=>TVM._nowl.next()); assert.equal(L.length,2); assert.match(L[0],/^Dry through /); assert.match(L[1],/^(High|Low) \d+° /);
    await run(13,`(h,i)=>({T:40,pop:i>=30&&i<36?70:5,sf:i>=30&&i<36?'Snow':'Cloudy'})`,`{obs:{tempF:40}}`); L=await p.evaluate(()=>TVM._nowl.next()); assert.match(L[0],/^Snow from about 7 PM (tomorrow|Thursday)/);
    await run(17.6,EVENING,`{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS}}`); await p.evaluate(()=>{ TVM._CFG.seg='hourly'; TVM._S.paused=true; TVM.go(0); TVM._nowl.look(); });
    await p.waitForSelector('#tvEl .tv-nextline:not([hidden])',{timeout:5000}); assert.deepEqual(await p.locator('#tvEl .tv-nextline span').allTextContents(),['Rain ends about 8 PM','Roads can freeze about 10 PM']);
    for (const [width,height] of SIZES) { await p.setViewportSize({width,height}); await p.waitForTimeout(250);
      if (process.env.TV_SHOTS) await p.screenshot({path:process.env.TV_SHOTS+'/next-'+width+'x'+height+'.jpg',type:'jpeg',quality:80});
      const bad=await p.evaluate(()=>{ const n=document.querySelector('#tvEl .tv-nextline'), r=n.getBoundingClientRect(), k=document.querySelector('#tvEl .tv-tick-k').getBoundingClientRect(), run=document.querySelector('#tvEl .tv-tick-run').getBoundingClientRect(), t=document.querySelector('#tvEl .tv-tick').getBoundingClientRect(), out=[];
        if (!r.width) out.push('not shown'); if (r.left<k.right-1) out.push('on the ticker\'s name'); if (r.top<t.top-1||r.bottom>t.bottom+1) out.push('outside the ticker'); if (run.width<t.width*0.3) out.push('no room left for the ticker');
        n.querySelectorAll('span').forEach(s=>{ if (s.scrollWidth>s.clientWidth+1) out.push('cut short: '+s.textContent); }); return out; });
      assert.deepEqual(bad,[],'the one line '+width+'x'+height+': '+bad.join('; ')); }
    await p.setViewportSize({width:1180,height:820});

    // 4. the radar in the corner on My Weather, only while echoes are inside 30 miles
    const mon=()=>p.evaluate(()=>{ TVM._mark(); const b=document.querySelector('#tvEl .wx-monitor'); return !b.hidden; });
    await run(15,`(h,i)=>({T:60,pop:40,sf:'Chance Showers'})`,`{obs:{tempF:60,desc:'Cloudy'}}`); assert.equal(await mon(),false,'no echoes: no monitor on My Weather');
    await p.evaluate(()=>{ TVM._nowl._N.fake={at:Date.now(),echo:{mi:22,deg:250,n:80}}; }); assert.equal(await mon(),true,'echoes 22 miles off: the radar is in the corner');
    await p.evaluate(()=>{ TVM._nowl._N.fake.at=Date.now()-20*60000; }); assert.equal(await mon(),false,'a picture 20 minutes old is not "now"');
    await p.evaluate(()=>{ TVM._nowl._N.fake=null; });

    // 5. Upstream: the colder air is at Madison and Dubuque to the west; Milwaukee, to the east, is not upstream
    const TICK=`[{id:'KMSN',city:'Madison',tf:38,sky:'overcast',la:43.14,lo:-89.34},{id:'KDBQ',city:'Dubuque',tf:33,sky:'light snow, overcast',la:42.40,lo:-90.71},{id:'KMKE',city:'Milwaukee',tf:40,sky:'overcast',la:42.95,lo:-87.90},{id:'KJVL',city:'Janesville',tf:49,sky:'light rain',la:42.62,lo:-89.04}].map(s=>({...s,near:true,t:Date.now()-20*60000,wx:''}))`;
    let r=await run(17.6,EVENING,`{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS}}`); await p.evaluate(`TVM._S.tick=${TICK}`);
    const up=await p.evaluate(()=>{ const u=TVM._nowl.upstream(); return u&&{from:u.from,cold:u.cold.map(s=>s.city+' '+s.tf+' '+Math.round(s.mi)),wet:u.wet.length}; });
    assert.deepEqual(up,{from:'west',cold:['Madison 38 42','Dubuque 33 122'],wet:0});
    assert.deepEqual(await p.evaluate(()=>TVM._rundown().map(s=>s.id).slice(2,9)),['radar','surface','temps','winds','visib','upstream','turn']);
    assert.equal(await p.evaluate(()=>TVM._why(TVM._rundown().find(s=>s.id==='upstream'))),'The colder air has reached towns to the west');
    // 6. What just happened: after the fall, and after rain with a gust in it
    const AFT=`[[300,40,270,15,'Light Rain',44],[230,36,270,15,'Light Rain'],[170,34,270,15,'Cloudy'],[110,32,270,15,'Cloudy'],[50,30,270,15,'Cloudy'],[20,23,270,15,'Cloudy']]`;
    await run(28,`(h,i)=>({T:23-(i<4?i/2:2),pop:5})`,`{obs:{tempF:23,desc:'Cloudy'},rows:${AFT}}`); await p.evaluate(()=>{ TVM._STORY.set({t0:null,fell:{from:51,at0:Date.now()-10.4*3600000,to:23,at:Date.now()-30*60000}}); });
    const af=await p.evaluate(()=>{ const a=TVM._nowl.after(); return a&&{head:a.head,facts:a.facts.map(f=>f[0]+': '+f[1])}; });
    assert.equal(af.head,'Down 28° since 5:35 PM'); assert.deepEqual(af.facts,['The fall: 51° to 23°','Peak gust: 44 mph','Below freezing: Since 2:10 AM']);
    assert.deepEqual(await p.evaluate(()=>TVM._rundown().map(s=>s.id).slice(0,4)),['open','now','radar','after']);
    await p.evaluate(()=>{ const h=TVM._STORY.get(); h.fell.at=Date.now()-4*3600000; }); assert.equal(await p.evaluate(()=>TVM._nowl.after()),null,'for three hours, not all day');

    // 7. the two new screens fit
    for (const [id,sel,scene] of [['upstream','.tv-up',`fresh(); live(17.6,${EVENING},{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS}}); TVM._S.tick=${TICK}`],
      ['after','.tv-after',`fresh(); live(28,(h,i)=>({T:23-(i<4?i/2:2),pop:5}),{obs:{tempF:23,desc:'Cloudy'},rows:${AFT}}); TVM._STORY.set({t0:null,fell:{from:51,at0:Date.now()-10.4*3600000,to:23,at:Date.now()-30*60000}})`]]) {
      await p.evaluate(scene+`; TVM._CFG.seg='${id}'; TVM._S.paused=true; document.querySelector('.tv-stage').innerHTML=''; TVM.go(0)`); await p.waitForFunction(s=>document.querySelector('.tv-stage:not(.out) '+s),sel,{timeout:9000});
      if (id==='upstream') assert.equal(await p.locator('#tvEl .tv-lead').textContent(),'It is 38° in Madison, 42 miles west: 13° colder than here');
      await p.evaluate(()=>{ for (const a of document.querySelector('.tv-stage').getAnimations({subtree:true})) if (a.effect.getTiming().iterations===1) a.finish(); });
      for (const [width,height] of SIZES) { await p.setViewportSize({width,height}); await p.waitForTimeout(250);
        if (process.env.TV_SHOTS) await p.screenshot({path:process.env.TV_SHOTS+'/'+id+'-'+width+'x'+height+'.jpg',type:'jpeg',quality:80});
        assert.deepEqual(await p.evaluate(()=>{ const s=document.querySelector('.tv-stage').getBoundingClientRect(); return [...document.querySelectorAll('.tv-up-here,.tv-up-row,.tv-up-row b,.tv-up-row i,.tv-up .tv-stamp,.tv-after-f,.tv-after-f b,.tv-after-reps')].filter(e=>{ const r=e.getBoundingClientRect(); return r.width&&(r.left<s.left-3||r.right>s.right+3||r.top<s.top-3||r.bottom>s.bottom+3||e.scrollWidth>e.clientWidth+3); }).map(e=>e.className+' '+e.textContent.slice(0,40)); }),[],id+' '+width+'x'+height); }
      await p.setViewportSize({width:1180,height:820});
    }
    assert.deepEqual(errors,[]);
    console.log('PASS the live layer: the echo and lightning reader, moments said once on screen and in the ticker, the one line, the radar in the corner, Upstream and What just happened, at six sizes');
  } finally { await p.close(); }
}
if (require.main===module) (async()=>{ const b=await launch(false); try { await nowl(b,process.argv[2]); } finally { await b.close(); } })().catch(e=>{console.error(e);process.exitCode=1;});
