'use strict';
/* Terminal TV's Watches channel (v3.220.0), on real products of the Storm Prediction Center and the Weather Prediction Center of 22 and 28 December 2026
   (tests/data/watches-2026-12.json), their times moved to now. No network.
   What is checked: the texts are read right (odds, threats, area, summary, reasoning, peaks) and a file that has moved on to another watch is not taken for this
   one; the order; the rundown with watches out, with discussions only, and with nothing; the national map and its numbers; a watch and a discussion close up;
   the reasoning in whole sentences; the local offices' watches; one just issued is gone to at once, once; a feed that fails keeps what it had; and that
   everything fits at six sizes. */
const assert=require('node:assert/strict'), path=require('node:path');
const {launch}=require('./lib.cjs'), {setupTV}=require('./check_tv.cjs'), {fixture,THREE}=require('./check_tv_national.cjs');
const D=require(path.join(__dirname,'data','watches-2026-12.json')), SIZES=[[1920,1080],[1376,1032],[1180,820],[1024,768],[820,1180],[390,844]];
async function watches(browser,base) {
  const p=await browser.newPage({viewport:{width:1376,height:1032},serviceWorkers:'block'}), errors=[]; p.on('pageerror',e=>errors.push(e.message+'\n'+e.stack)); const wait=(f,a)=>p.waitForFunction(f,a,{timeout:25000,polling:150});
  try {
    await p.route('**/*',r=>{ const u=new URL(r.request().url()); return u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)?r.continue():r.abort(); });
    await p.goto(base+'/',{waitUntil:'domcontentloaded'}); await p.evaluate(setupTV); await p.evaluate(fixture); await p.evaluate(`nat(${THREE})`);
    await p.evaluate(D=>{
      const M=60000, now=Date.now(), iso=t=>new Date(t).toISOString().slice(0,19)+'Z', mv=(fs,age,left)=>fs.map((f,i)=>{ const q=Object.assign({},f.properties), a=iso(now-(age+i*7)*M), b=iso(now+(left+i*20)*M); if (q.type) { q.utc_issued=a; q.utc_expired=b; } else { q.issue=a; q.expire=b; } return {type:'Feature',properties:q,geometry:f.geometry}; });
      window.__desk={watch:mv(D.watch,140,370),md:mv(D.md,40,50),mpd:mv(D.mpd,60,300)}; window.__md28=mv(D.md28,30,280); window.__down={}; window.__texts=[];
      const al=(ev,ugc,a,b,who)=>({properties:{event:ev,onset:iso(now+a*M),ends:iso(now+b*M),senderName:who||'NWS Boston/Norton MA',geocode:{UGC:ugc}}});
      window.__all=[al('Winter Storm Watch',['NYZ030','NYZ031','VTZ001'],600,2400),al('Winter Storm Watch',['NYZ030','NHZ002'],900,3000,'NWS Gray ME'),al('Flood Watch',['MAZ015','RIZ001','CTZ002','NHZ010','MEZ019','NJZ001'],-30,1200),al('Gale Watch',['PZZ450'],200,900),al('Tornado Watch',['OKC017'],-10,300),al('High Wind Warning',['MAZ022'],0,600)];
      ALDESK.desk=async k=>{ if (__down[k]) throw new Error('offline'); return __desk[k]; }; ALDESK.all=async()=>{ if (__down.all) throw new Error('offline'); return __all; }; ALDESK.watches=async()=>[];
      ALDESK.text=async pid=>{ __texts.push(pid); if (!D.txt[pid]) throw new Error('no text'); return D.txt[pid]; };
      const was=window.netFetch, ok=v=>({ok:true,status:200,headers:new Map(),text:async()=>v,json:async()=>JSON.parse(v)}); window.netFetch=async(u,...a)=>{ u=String(u); const m=/pil=(\w+)/.exec(u); if (m) { __texts.push(m[1]); return ok({SEL1:D.sel1,SEL2:D.sel2,WWP2:D.wwp2,WWP1:D.old}[m[1]]||''); } return was(u,...a); };
      window.W=(ev,la,lo)=>({key:'koun-tow-0'+Math.round(100+la*3+lo),ev,col:ev==='Tornado Warning'?'#FF0000':'#FFA500',rings:[[[lo-.2,la-.15],[lo+.3,la-.15],[lo+.3,la+.2],[lo-.2,la+.2],[lo-.2,la-.15]]],b:[lo-.2,la-.15,lo+.3,la+.2],sent:now-6*M,issued:now-6*M,end:now+30*M,office:'NWS Norman OK',area:'Grady, OK',act:'NEW',tdt:'',fdt:'',sdt:'',tags:[],desc:'',mot:null});
      window.__warns=()=>{ const C=TVM._chase._C; C.list=[W('Tornado Warning',35.05,-97.9),W('Severe Thunderstorm Warning',35.6,-97.2),W('Severe Thunderstorm Warning',41,-93)]; C.at=Date.now()+36e5; };
      TVM._S.alerts=[]; TVM._S.tick=[]; TVM._S.paused=true; TVM._CFG.seg=''; TVM._CFG.mode='local';
    },D);
    // 1. the channel, by its button
    await p.evaluate(()=>{ document.getElementById('tvEl').click(); document.querySelector('[data-program-choice="national"]').click(); document.querySelector('[data-program-choice="national"]').click(); document.querySelector('[data-program-choice="chase"]').click(); }); await p.evaluate(`nat(${THREE})`);
    assert.deepEqual(await p.evaluate(()=>[TVM._CFG.mode,new URLSearchParams(location.hash.slice(1)).get('mode'),document.querySelector('.tv-modes [aria-pressed=true]').textContent]),['watch','watch','Watches \u203A']);
    await wait(()=>TVM._watchd._D.items.length===5&&TVM._watchd._D.items.every(x=>(TVM._watchd._D.txt[x.id]||{}).at&&!TVM._watchd._D.txt[x.id].p));
    await p.waitForTimeout(600); await p.evaluate(()=>__warns());
    // 2. the texts
    const T=await p.evaluate(()=>TVM._watchd._D.txt);
    assert.deepEqual(T.w732.odds,{tor:50,strong:30,wind:40,big:20,hail:30,huge:10}); assert.equal(T.w732.gust,70); assert.equal(T.w732.hail,1.5); assert.equal(T.w732.areas,'Southwest Louisiana, Southeast Texas and Coastal Waters'); assert.equal(T.w732.threats[0],'A few tornadoes and a couple intense tornadoes possible'); assert.match(T.w732.sum,/^Thunderstorms are expected to gradually intensify through the afternoon/);
    assert.equal(T.w731.areas,'Southeast Kansas, Western and Central Oklahoma and Western North Texas'); assert.equal(T.w731.odds,undefined,'WWP1 held another watch\u2019s table: no odds are shown');
    assert.deepEqual([T.md2562.conf,T.md2562.tor,T.md2562.gust,T.md2562.hail,T.md2562.areas],[40,'85-110 mph','up to 60 mph','1.00-1.75 in','East-central Kansas into west-central Missouri']); assert.match(T.md2562.why[0],/^Signs of convective development.*need for a watch is uncertain\.$/); assert.equal(T.md2562.why.length,1,'the signature is not a paragraph');
    assert.equal(T.mpd1653.why.length,5); assert.match(T.mpd1653.areas,/^Northern Mid-Atlantic, Southern and Eastern New England$/);
    // 3. the order and the rundown
    const ids=()=>p.evaluate(()=>TVM._rundown().map(s=>s.id));
    assert.deepEqual(await ids(),['wd-board','wd-w732','wd-w731','wd-md2562','wd-say-md2562','wd-md2563','wd-mpd1653','wd-say-mpd1653','wd-nws','nat-ol-ero1','nat-ol-win11','nat-ol-d1cat','nat-home']);
    /* v3.223.0: National's own round has the watches before the stories; with only discussions in force, the first of them after the stories, another each round */
    { const N=await p.evaluate(()=>{ const D=TVM._watchd._D, all=D.items; TVM._CFG.mode='national'; TVM._S.cycle=0; const a=TVM._rundown().map(s=>s.id), acts=[...new Set(TVM._rundown().map(s=>TVM._actOf(s.id)))]; D.items=all.filter(x=>x.kind!=='watch'); const b=[0,1,2].map(c=>{ TVM._S.cycle=c; return TVM._rundown().map(s=>s.id); }); const why=TVM._rundown().filter(s=>!TVM._why(s)).map(s=>s.id); D.items=all; TVM._S.cycle=0; TVM._CFG.mode='watch'; return {a,b,acts,why}; });
      const at=N.a.indexOf('wd-board'); assert.ok(at>0&&at<N.a.findIndex(x=>/^nat-map-/.test(x)),'watches before the stories: '+N.a.join(' ')); assert.deepEqual(N.a.slice(at,at+3),['wd-board','wd-w732','wd-w731']); assert.ok(N.acts.includes('wwat'));
      const one=N.b.map(l=>l.filter(x=>/^wd-(md|mpd)/.test(x))); one.forEach(x=>assert.equal(x.length,1)); assert.equal(new Set(one.flat()).size,3,'a different discussion each round: '+one); assert.ok(N.b[0].indexOf('wd-board')>N.b[0].lastIndexOf(N.b[0].filter(x=>/^nat-map-/.test(x)).pop())); assert.deepEqual(N.why,[]); }
    assert.deepEqual(await p.evaluate(()=>[...new Set(TVM._rundown().map(s=>TVM._actOf(s.id)))]),['wnow','wwat','wdis','woff','ahead','home']); assert.equal(await p.evaluate(()=>TVM._rundown().filter(s=>!TVM._why(s)).length),0,'every screen says why it is on');
    // 4. the screens
    const air=async id=>{ await p.evaluate(id=>{ TVM._CFG.seg=id; TVM._S.paused=true; document.querySelector('.tv-stage').innerHTML=''; TVM.go(0); },id); await wait(id=>TVM._S.cur&&TVM._S.cur.id===id&&TVM._S.dur>0&&!document.querySelector('.tv-stage').classList.contains('out'),id); await p.waitForTimeout(500); await p.evaluate(()=>{ for (const a of document.getElementById('tvEl').getAnimations({subtree:true})) if (a.effect.getTiming().iterations===1) a.finish(); }); };
    const txt=s=>p.evaluate(s=>{ const e=document.querySelector(s); return e?e.innerText.replace(/\s+/g,' ').trim():''; },s);
    const fits=sel=>p.evaluate(sel=>{ const s=document.querySelector('.tv-main').getBoundingClientRect(); return [...document.querySelectorAll(sel)].filter(e=>{ const r=e.getBoundingClientRect(); return r.width&&(r.left<s.left-3||r.right>s.right+3||r.top<s.top-3||r.bottom>s.bottom+3); }).map(e=>e.className+' '+e.textContent.slice(0,50)); },sel);
    const sizes=async(id,sel)=>{ for (const [width,height] of SIZES) { await p.setViewportSize({width,height}); await p.waitForTimeout(200); await air(id); if (process.env.TV_SHOTS) await p.screenshot({path:process.env.TV_SHOTS+'/'+id+'-'+width+'x'+height+'.jpg',type:'jpeg',quality:82});
      assert.deepEqual(await fits(sel),[],id+' '+width+'x'+height); assert.ok(await p.evaluate(()=>{ const e=document.querySelector('#tvEl .tv-h'); return e.scrollWidth<=e.clientWidth+2; }),id+' '+width+'x'+height+': the title is whole');
      const rl=await p.evaluate(()=>{ const b=document.querySelector('.cw-rail'); return b?b.scrollHeight-b.clientHeight:0; }); assert.ok(rl<=3,id+' '+width+'x'+height+': the rail holds what is in it, '+rl); } await p.setViewportSize({width:1376,height:1032}); };
    await sizes('wd-board','.nm-key,.tv-ev,.tv-ev b,.tv-us .nm-pn'); await air('wd-board'); assert.equal(await txt('.tv-h'),'WATCHES AND DISCUSSIONS NOW'); assert.match(await txt('.tv-lead'),/^2 watches, 2 storm discussions and 1 heavy-rain discussion in force$/);
    assert.deepEqual(await p.evaluate(()=>[...document.querySelectorAll('.tv-us .nm-pn')].map(e=>e.textContent).sort()),['1','2','3','4','5']); assert.equal(await p.evaluate(()=>{ const r=[...document.querySelectorAll('.tv-us .nm-pin')].map(e=>e.getBoundingClientRect()); return r.filter((a,i)=>r.some((b,j)=>j>i&&a.left<b.right-2&&a.right>b.left+2&&a.top<b.bottom-2&&a.bottom>b.top+2)).length; }),0,'no number lies on another'); assert.match(await txt('.tv-rail'),/Tornado Watch 732 .*Tornado Watch 731 Southeast Kansas, Western and Central Oklahoma.*2 warnings inside/);
    await sizes('wd-w732','.chx-map,.chx-say p,.cw-rail > *,.cw-rail b,.nm-key'); await air('wd-w732'); assert.equal(await p.locator('#tvEl .tv-h').textContent(),'Tornado Watch 732'); let r=await txt('.cw-rail');
    assert.match(r,/^Tornado Watch 6 h \d+ min left, until .*The chance of Two or more tornadoes 50% A strong tornado 30% Ten or more damaging winds 40%.*Strongest wind 70 mph.*Largest hail 1\.5 in/i); assert.match(r,/Warnings inside it now None yet/i); assert.match(await txt('.chx-say'),/^The forecaster\u2019s summary Thunderstorms are expected/);
    await air('wd-w731'); r=await txt('.cw-rail'); assert.doesNotMatch(r,/chance of/i,'no table, no odds'); assert.match(r,/Warnings inside it now 2 1 tornado, 1 severe thunderstorm/i); assert.ok(await p.evaluate(()=>document.querySelectorAll('.nm-top .nm-shp').length)>=4,'the watch, the other one and its warnings are on the map');
    await sizes('wd-md2562','.chx-map,.chx-say p,.cw-rail > *,.cw-rail b'); await air('wd-md2562'); r=await txt('.cw-rail'); assert.match(r,/^SPC discussion \d\d min left.*The chance of a watch In the next hours 40%.*Severe storms possible, watch possible.*85-110 mph/i);
    await sizes('wd-say-mpd1653','.cw-why,.cw-z'); await air('wd-say-mpd1653'); assert.ok(await p.evaluate(()=>[...document.querySelectorAll('.cw-why p')].every(e=>/[.!?)]$/.test(e.textContent.trim()))),'whole sentences'); assert.ok(await p.evaluate(()=>{ const b=document.querySelector('.cw-why'); return b.scrollWidth<=b.clientWidth+4&&b.textContent.length>900; }));
    await sizes('wd-nws','.nat-row,.nat-row b'); await air('wd-nws'); r=await txt('.cw-off'); assert.match(r,/Winter Storm New York, Vermont and New Hampshire .* 4 Flood .* Now to .* 6 .*Gale At sea/i); assert.doesNotMatch(r,/Tornado|High Wind/,'only watches, and not the center\u2019s own');
    // 5. discussions only, then nothing at all
    await p.evaluate(()=>{ TVM._CFG.seg=''; __desk.watch=[]; __desk.md=__md28; __desk.mpd=[]; return TVM._watchd.load(true); }); assert.deepEqual((await ids()).slice(0,5),['wd-board','wd-md2604','wd-say-md2604','wd-md2605','wd-nws']); await wait(()=>TVM._watchd._D.txt.md2605&&TVM._watchd._D.txt.md2605.ok);
    await air('wd-board'); assert.match(await txt('.tv-lead'),/^2 storm discussions in force; no tornado or severe thunderstorm watch$/); await air('wd-say-md2605'); assert.match(await txt('.cw-z'),/^Times ending in z are UTC: 18z is 12 PM in Oconomowoc\.$/);
    await p.evaluate(()=>{ __down.md=true; return TVM._watchd.load(true); }); assert.equal(await p.evaluate(()=>TVM._watchd.live().length),2,'a feed that fails keeps what it had'); assert.match(await p.evaluate(()=>TVM._watchd._D.err),/Not read just now: discussions/);
    await p.evaluate(()=>{ TVM._CFG.seg=''; __down={}; __desk.md=[]; __all=[]; return TVM._watchd.load(true); }); assert.deepEqual(await ids(),['wd-board','nat-ol-ero1','nat-ol-win11','nat-ol-d1cat','nat-home']); await air('wd-board'); assert.equal(await p.locator('#tvEl .tv-h').textContent(),'No watch or discussion in force');
    // 6. one just issued is gone to at once, and once
    await p.evaluate(()=>{ TVM._CFG.seg=''; TVM._S.paused=false; const f=JSON.parse(JSON.stringify(__md28[0])); f.properties.issue=new Date(Date.now()-60000).toISOString(); __desk.md=[f]; window.__id='md'+f.properties.num; return TVM._watchd.load(true); }); await wait(()=>TVM._S.cur&&TVM._S.cur.id==='wd-'+__id); await p.waitForTimeout(900);
    const sq=await p.evaluate(()=>TVM._S.seq); await p.evaluate(()=>TVM._watchd.load(true)); await p.waitForTimeout(500); assert.equal(await p.evaluate(()=>TVM._S.seq),sq,'once');
    assert.deepEqual(errors,[]); console.log('PASS Watches: the texts read right, the order, the rundown, the national map, a watch and a discussion close up, the reasoning, the local offices, one just issued, six sizes');
  } finally { await p.close(); }
}
if (require.main===module) (async()=>{ const b=await launch(false); try { await watches(b,process.argv[2]); } finally { await b.close(); } })().catch(e=>{console.error(e);process.exitCode=1;});
