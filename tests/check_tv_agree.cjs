'use strict';
/* No two screens disagree (v3.221.0), on made-up evenings.
   The faults it comes from, all on the live site on the evening of 28 December 2026 at Oconomowoc. The forecast office's key message was "Some freezing
   fog may cause slick spots on roads"; the opening said "Cloudy tonight, low 28°" and the planner "Clear going" for the morning commute. The normal high
   was 33° from a grid where the town's own station has 30°. The week was titled "then rain Monday" over a board that ended with Sunday. "East wind around
   0 mph" was on air. The moon was full and high while the real one was below the horizon. National's top report was 3.5 in of rain beside 27 in of snow.
   What is checked: what the discussion reader takes from real sentences, and when; that the opening, the planner, the ticker's line and the narrator
   then say the same; that fog that will lift is not fog to come; the week's title against its board; calm; the station's normals; the moon; the top report
   of a storm; and that a screen that does disagree is caught and passed over.   node tests/check_tv_agree.cjs <base url> */
const assert=require('node:assert/strict');
const {launch}=require('./lib.cjs');
const {setupTV}=require('./check_tv.cjs');
const {fixture}=require('./check_tv_live.cjs');
const KM='Patchy fog and low clouds will be possible again overnight into early Thursday morning. Some freezing fog may cause slick spots on roads.';
const QUIET='A generally quiet weather pattern and above normal temperatures are expected through this week.';
const NIGHT=`(h,i)=>({T:[33,34,33,32,31,31,30,30,31,31,30,30,30,30,30,32,35,38,40,41,41,39,37,36,34][i]??32,pop:2,sf:'Cloudy',w:3})`;
async function agree(browser,base) {
  const p=await browser.newPage({viewport:{width:1180,height:820},serviceWorkers:'block'}), errors=[]; p.on('pageerror',e=>errors.push(e.message)); const said=[]; p.on('console',m=>{ if (/disagree/.test(m.text())) said.push(m.text()); });
  try {
    await p.route('**/*',r=>{ const u=new URL(r.request().url()); return u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)?r.continue():r.abort(); });
    await p.goto(base+'/',{waitUntil:'domcontentloaded'}); await p.evaluate(setupTV); await p.evaluate(fixture);
    await p.evaluate(()=>{ window.disc=(items,upd,agoH)=>{ let b=document.getElementById('nwAfdBody'); if (!b) { b=document.createElement('div'); b.id='nwAfdBody'; document.body.appendChild(b); }
      b.innerHTML='<ul class="nw-km">'+items.map(t=>'<li>'+t+'</li>').join('')+'</ul>'+(upd?'<p class="nw-upd"><b>Update:</b> '+upd+'</p>':'')+'<p class="nw-meta">NWS Milwaukee/Sullivan WI</p>'; b.dataset.ok='1'; b.dataset.at=String(Date.now()-(agoH||0)*3600000); }; });
    const run=(at,f,o)=>p.evaluate(`live(${at},${f},${o||'{}'})`), disc=(a,u,h)=>p.evaluate(([a,u,h])=>disc(a,u,h),[a,u||'',h||0]);
    const hhmm=t=>new Date(t).toLocaleString('en-US',{weekday:'short',hour:'numeric',timeZone:'America/Chicago'}).replace(/^(\w+) (?=\d)/,'$1, ').replace(/\s([AP]M)/,' $1');

    // 1. the reader, on sentences offices write (the made-up day is Wednesday 23 December 2026, 6:27 PM)
    await run(18.45,NIGHT,`{obs:{tempF:33,desc:'Clear'}}`);
    const read=list=>p.evaluate(l=>TVM._disc.read(l,Date.now()),list);
    let f=await read([KM,QUIET]); assert.ok(f.freezing&&f.slick&&f.patchy&&!f.dense&&!f.sure); assert.equal(hhmm(f.a),'Wed, 9 PM'); assert.equal(hhmm(f.b),'Thu, 9 AM');
    f=await read(['Areas of dense fog are expected to develop Thursday night, mainly inland.']); assert.ok(f.dense&&f.sure&&!f.freezing); assert.equal(hhmm(f.a),'Thu, 6 PM'); assert.equal(hhmm(f.b),'Fri, 7 AM');
    for (const no of ['Fog will lift by mid morning Thursday.','No fog is expected tonight.','Fog is no longer expected tonight.','Fog dissipates Thursday morning.',QUIET,'Lake effect snow showers continue tonight.']) assert.equal(await read([no]),null,no);
    assert.equal(await read([KM,'Fog is no longer expected overnight, with a steady wind.']),null,'an update takes it back');
    assert.equal(await read(['Fog may be dense in spots.']),null,'no time given and none before it: not placed');

    // 2. the evening itself: every screen says it
    await disc([KM,QUIET]); let r=await run(18.45,NIGHT,`{obs:{tempF:33,desc:'Clear'}}`);
    assert.equal(r.h,'Freezing fog possible overnight'); assert.equal(r.note,'It could leave slick spots on roads until about 9 AM tomorrow.');
    let d=await p.evaluate(()=>{ const D=TVM._day0(), L=TVM._nowl.next(); return { am:D.am.d, pm:D.pm.d, next:L, say:TVM._voice.lines().filter(x=>/open|day/.test(x.id)).map(x=>x.text).join(' ') }; });
    assert.equal(d.am.w,'Slick in spots'); assert.equal(d.am.n,'Freezing fog possible'); assert.equal(d.pm.w,'Clear going','the evening after it is clear, and is called so');
    assert.equal(d.next[0],'Freezing fog possible overnight'); assert.match(d.next[1],/^(Mostly )?[Dd]ry/);
    assert.match(d.say,/Freezing fog possible overnight\. It could leave slick spots on roads until about 9 AM tomorrow\./); assert.match(d.say,/morning commute could be slick in spots/i);
    // the same evening without the message: as it was
    await disc([QUIET]); r=await run(18.45,NIGHT,`{obs:{tempF:33,desc:'Clear'}}`); assert.doesNotMatch(r.h+r.note,/fog/i); assert.equal(await p.evaluate(()=>TVM._day0().am.d.w),'Clear going');
    // an old discussion says nothing about tonight, and under a bigger story the fog is the line below it
    await disc([KM],'',31); r=await run(18.45,NIGHT,`{obs:{tempF:33,desc:'Clear'}}`); assert.doesNotMatch(r.h,/fog/i);
    await disc([KM]); r=await run(18.45,`(h,i)=>({...(${NIGHT})(h,i),T:20,w:25})`,`{obs:{tempF:20,desc:'Clear'}}`); if (!/fog/i.test(r.h)) assert.match(r.note,/Freezing fog could make roads slick overnight\./);

    // 3. the week's title and its board
    const W=await p.evaluate(()=>{ const z=Date.UTC(2026,11,24,0,0), mk=(i,day,pp,T)=>({name:'p'+i,startTime:new Date(z+i*12*36e5).toISOString(),endTime:new Date(z+(i+1)*12*36e5).toISOString(),isDaytime:day,temperature:T,temperatureUnit:'F',probabilityOfPrecipitation:{value:pp},shortForecast:pp>=40?'Light Rain Likely':'Cloudy'});
      const a=[]; for (let i=0;i<15;i++) a.push(mk(i,i%2===1,i>=13?70:i===12?38:i===11?20:0,i%2?42:28)); return [TVM._weekLine(a),TVM._weekLine(a.slice(0,9))]; });
    assert.match(W[0],/^Mostly dry through Tuesday/,'the wet day past the board is not in the title: '+W[0]); assert.doesNotMatch(W[0],/rain|Wednesday/); assert.match(W[1],/all week/);

    // 4. calm is calm; the moon is where it is
    assert.deepEqual(await p.evaluate(()=>[TVM._windSay({windSpeed:'0 mph',windDirection:'E'}),TVM._windSay({windSpeed:'0 to 5 mph',windDirection:'N'}),TVM._windSay({windSpeed:'10 to 15 mph',windDirection:'NW'}),TVM._script.air('Cloudy, with a low around 28. East wind around 0 mph.','x')]),
      ['Calm','N, 5 mph or less','NW 10 to 15 mph','Cloudy, with a low around 28. Calm wind.']);
    const moon=async at=>{ await run(at,NIGHT,`{obs:{tempF:33,desc:'Clear'}}`); return p.evaluate(()=>{ TVM._CFG.seg='open'; TVM._S.paused=true; TVM.go(0); return new Promise(k=>setTimeout(()=>{ const m=document.querySelector('.tv-moon'); k(m?+m.dataset.lit:null); },1200)); }); };
    assert.ok(await moon(19)>0.95,'23 December 2026, 7 PM: the moon is full and up');   // full on the evening of the 23rd
    assert.equal(await moon(18.45+24*5),null,'28 December, 6:27 PM: it does not rise until 10:24');

    // 5. the station's normals take the place of the grid's
    const N=await p.evaluate(async()=>{ window.climateNormals=climateNormals={date:'12/28',avgHigh:33,avgLow:18,recordHigh:{value:54,year:2023},recordLow:{value:-10,year:1983},years:56}; Object.keys(localStorage).filter(k=>/nws_rec/.test(k)).forEach(k=>localStorage.removeItem(k)); const was=netFetch;
      netFetch=async()=>new Response(JSON.stringify({station:'Oconomowoc WWTP',mi:1,first:1893,n:120,high:{v:62,years:[1984]},low:{v:-13,years:[2000]},normal:{high:30,low:15}}),{headers:{'Content-Type':'application/json'}}); await stationRecords(43.11,-88.5,'12-28',null); netFetch=was; return [climateNormals.avgHigh,climateNormals.avgLow,climateNormals.normStation]; });
    assert.deepEqual(N,[30,15,'Oconomowoc WWTP']);

    // 6. the report a storm is told by
    const top=await p.evaluate(()=>{ const r=(k,m)=>({k:['',k],mag:m,magnitude:String(m)}), T=(kind,l)=>{ const x=STORMZ._top({kind},l); return x?x.k[1]+x.mag:null; };
      return [T('flood',[r('rain',3.5),r('snow',27),r('wind',76)]),T('flood',[r('rain',6),r('snow',4)]),T('winter',[r('snow',0.5),r('wind',82)]),T('winter',[r('snow',9),r('wind',70)]),T('wind',[]),T('winter',[r('ice',0.75),r('snow',6)])]; });
    assert.deepEqual(top,['snow27','rain6','wind82','snow9',null,'ice0.75']);

    // 7. a screen that disagrees is caught, and passed over; the opening never is
    await run(18.45,NIGHT,`{obs:{tempF:33,desc:'Clear'}}`); await disc([KM]);   // the clock first: the moon's part left it five days on
    const C=await p.evaluate(()=>{ climateNormals={avgHigh:30,avgLow:15}; const c=(id,x)=>TVM._agree.check(id,Object.assign({head:'',lead:'',body:'',story:'',days:[]},x)); return {
      ok:c('open',{story:'Freezing fog possible overnight'}), open:c('open',{story:'Cloudy tonight, low 28°'}), day:c('day',{first:'Clear going'}), dayOk:c('day',{first:'Slick in spots'}), norm:c('almanac',{lead:'8° above the normal 33°'}), normOk:c('open',{story:'Freezing fog. 11° above the normal 30°'}),
      week:c('forecast',{lead:'Mostly dry through Sunday, then rain Monday',days:['Tonight','Saturday','Sunday']}), calm:c('outlook',{body:'Wind 0 mph'}), ten:c('outlook',{body:'Wind 10 mph'}), a:c('nat-map-X',{key:'nat-map-X',head:'Flooding, New York and Pennsylvania'}), b:c('nat-map-X',{key:'nat-map-X',head:"New England Nor'easter"}) }; });
    assert.deepEqual([C.ok,C.dayOk,C.normOk,C.ten,C.a],[[],[],[],[],[]]); for (const k of ['open','day','norm','week','calm','b']) assert.equal(C[k].length,1,k+': '+JSON.stringify(C[k]));
    await p.evaluate(()=>{ TVM._CFG.seg=''; TVM._S.paused=false; TVM._CFG.nowarm=true; TVM._CFG.mode='local'; const s=TVM._segs().find(x=>x.id==='hourly'); window.__was=s.show; s.show=st=>{ st.innerHTML='<p>Wind 0 mph</p>'; }; const L=TVM._rundown(), i=L.findIndex(x=>x.id==='hourly'); TVM._S.prev=L[i-1]; TVM.go(1); });
    await p.waitForFunction(()=>TVM._S.cur&&TVM._S.cur.id!=='hourly'&&TVM._S.dur>0,null,{timeout:15000}); assert.ok(said.some(x=>/hourly: a wind of 0 mph/.test(x)),'and logged'); await p.evaluate(()=>{ TVM._segs().find(x=>x.id==='hourly').show=window.__was; });

    // 8. rain that is on ends at one time, in the opening and in the ticker's line (Boston, 28 December 2026: around 11 AM in one, about 7 AM in the other)
    const RAIN=`(h,i)=>({T:46-(i>>2),pop:[79,86,91,76,70,62,62,59,53,40,22,18,18,16][i]??4,sf:i<14?'Light Rain':'Cloudy',w:9})`;
    const E=await p.evaluate(`(()=>{ const x=live(21.95,${RAIN},{obs:{tempF:46,desc:'Light Rain'},blocks:{qpf:[[-4,6,6],[2,6,5],[8,6,1.5]]}}); return {phase:x.phase,line:x.line,next:TVM._nowl.next()}; })()`);
    assert.equal(E.phase,'ongoing'); const at=t=>(/(?:around|about) (\d+ [AP]M|noon|midnight)/.exec(t)||[])[1]; assert.ok(at(E.line),E.line); assert.equal(at(E.next.find(x=>/ends about/.test(x))||''),at(E.line),JSON.stringify(E));

    assert.deepEqual(errors,[]);
    console.log('PASS the forecasters\' fog on every screen that touches it, and not when it will lift; the week\'s title on its board; calm; the station\'s normals; the moon; a storm\'s top report; a screen that disagrees passed over');
  } finally { await p.close(); }
}
if (require.main===module) (async()=>{ const b=await launch(false); try { await agree(b,process.argv[2]); } finally { await b.close(); } })().catch(e=>{console.error(e);process.exitCode=1;});
