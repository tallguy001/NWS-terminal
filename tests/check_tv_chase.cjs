'use strict';
/* Chase and Cameras, and National's own additions (v3.182.0), on made-up warnings and storms.
   What is checked: the order of danger (a confirmed tornado, then a radar-indicated one, then the rest; of two alike the older keeps its
   place; one that has ended is gone); Chase's rundown with warnings in force and with none; the board's words; the storm on radar (its
   words, the warning's outline and the next hour of its track); National going to the tornado, and only to a tornado; Is it coming here?
   for home and a saved place; Travel from the FAA's status and the interstates under a warning; Cameras going where the weather is; six
   channels, each by its button and kept in the address; and that the new screens fit at six sizes. */
const assert=require('node:assert/strict');
const {launch}=require('./lib.cjs');
const {setupTV}=require('./check_tv.cjs');
const {fixture,THREE}=require('./check_tv_national.cjs');
const SIZES=[[1920,1080],[1376,1032],[1180,820],[1024,768],[820,1180],[390,844]];
function warnings() {
  const M=60000;
  /* W(key, ev, { tags, tdt, fdt, sdt, at: [lat, lon], to, kt, age (min), left (min), area, towns }) : a warning as the warnings page holds it */
  window.W=(key,ev,o={})=>{ const p=o.at||[35.3,-97.5], now=Date.now();
    return {key,ev,col:ev==='Tornado Warning'?'#FF0000':ev==='Flash Flood Warning'?'#22AA55':'#FFA500',rings:[[[p[1]-0.3,p[0]-0.2],[p[1]+0.4,p[0]-0.2],[p[1]+0.4,p[0]+0.25],[p[1]-0.3,p[0]+0.25],[p[1]-0.3,p[0]-0.2]]],b:[p[1]-0.3,p[0]-0.2,p[1]+0.4,p[0]+0.25],
      sent:now-(o.age||5)*M,issued:now-(o.age||5)*M,end:now+(o.left==null?30:o.left)*M,office:o.office||'Norman',area:o.area||'Cleveland, OK; McClain, OK; Grady, OK',act:'NEW',tdt:o.tdt||'',fdt:o.fdt||'',sdt:o.sdt||'',tags:(o.tags||[]).map(t=>[t]),
      desc:'* Locations impacted include...\n'+(o.towns||'Moore, Norman, Newcastle and Blanchard')+'.',mot:o.kt===0?null:{pts:[[p[1],p[0]]],to:o.to==null?45:o.to,kt:o.kt||30,at:now-2*M}}; };
  window.chase=list=>{ const C=TVM._chase._C; C.list=list; C.at=Date.now(); C.err=''; TVM._nat._N.segs={}; return TVM._chase.top(9).map(w=>w.key); };
  const real=HRMAP.tvMosaic; HRMAP.tvMosaic=async(off,at0)=>{ const d=await real('terrain',at0); return d?{...d,at:Date.now()-3*M,image:null,w:1000,h:640}:null; };   // the map with no radar picture: the network is closed
}
async function chase(browser,base) {
  const p=await browser.newPage({viewport:{width:1180,height:820},serviceWorkers:'block'}), errors=[]; p.on('pageerror',e=>errors.push(e.message));
  try {
    await p.route('**/*',r=>{ const u=new URL(r.request().url()); return u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)?r.continue():r.abort(); });
    await p.goto(base+'/',{waitUntil:'domcontentloaded'}); assert.equal(await p.evaluate(()=>typeof STORMZ.tv.travel),'function','the Storm Zone hands over travel');
    await p.evaluate(setupTV); await p.evaluate(fixture); await p.evaluate(warnings);
    await p.evaluate(()=>{ TVM._S.alerts=[]; TVM._EX.spc=[]; TVM._CFG.evt=null; TVM._EVT.dirty=true; TVM._CFG.seg=''; TVM._S.paused=true; TVM._S.tick=[]; });
    const tap=async sel=>{ await p.evaluate(()=>document.getElementById('tvEl').click()); await p.locator('#tvEl '+sel).click(); await p.waitForTimeout(250); };
    const ids=()=>p.evaluate(()=>TVM._rundown().map(s=>s.id));

    // 1. six channels (Models since v3.206.0), by their buttons, kept in the address
    assert.deepEqual(await p.locator('.tv-modes button').allTextContents(),['My Weather','National','Storm','Chase','Cameras','Models']);
    await p.evaluate(`nat(${THREE})`); await tap('[data-program-choice="chase"]'); await p.evaluate(`nat(${THREE})`);
    assert.deepEqual(await p.evaluate(()=>[TVM._CFG.mode,document.getElementById('tvEl').dataset.program,document.querySelector('.tv-modes [aria-pressed=true]').dataset.programChoice,new URLSearchParams(location.hash.slice(1)).get('mode'),document.querySelector('[data-tv="detail"]').disabled]),['chase','chase','chase','chase',true]);

    // 2. the order of danger, and a channel that does not jump
    assert.deepEqual(await p.evaluate(()=>chase([W('svr1','Severe Thunderstorm Warning',{tags:['WIND 70 MPH','HAIL 1.75 IN'],at:[41.6,-93.6],area:'Polk, IA',towns:'Des Moines and Ankeny',office:'Des Moines'}),W('tor1','Tornado Warning',{age:9}),W('ff1','Flash Flood Warning',{at:[30.3,-97.7],kt:0,area:'Travis, TX',towns:'Austin',office:'Austin/San Antonio'})])),['tor1','svr1','ff1']);
    assert.deepEqual(await p.evaluate(()=>chase(TVM._chase._C.list.concat([W('tor2','Tornado Warning',{age:1,at:[34.9,-97.0],towns:'Shawnee and Tecumseh',area:'Pottawatomie, OK'})]))),['tor1','tor2','svr1','ff1'],'a new warning no more dangerous goes behind the one on air');
    assert.deepEqual(await p.evaluate(()=>chase(TVM._chase._C.list.concat([W('tor3','Tornado Warning',{age:0,tags:['TORNADO OBSERVED'],at:[33.2,-87.5],towns:'Tuscaloosa and Northport',area:'Tuscaloosa, AL',office:'Birmingham'}),W('old','Tornado Warning',{left:0})]))),['tor3','tor1','tor2','svr1','ff1'],'a confirmed tornado goes first; one that has ended is gone');
    assert.deepEqual(await ids(),['ch-board','ch-live-tor3','ch-live-tor1','ch-live-tor2','nationalRadar']);
    assert.deepEqual(await p.evaluate(()=>TVM._rundown().map(s=>TVM._why(s)).slice(0,3)),['Every warning that cannot wait, by danger','The most dangerous warning in the country now','Second most dangerous of 5 warnings in force']);
    assert.deepEqual(await p.evaluate(()=>[...new Set(TVM._rundown().map(s=>TVM._actOf(s.id)))]),['nation','stories']);

    // 3. the board, and the storm on radar
    const air=async id=>{ await p.evaluate(id=>{ TVM._CFG.seg=id; TVM._S.paused=true; document.querySelector('.tv-stage').innerHTML=''; TVM.go(0); },id); await p.waitForFunction(id=>TVM._S.cur&&TVM._S.cur.id===id&&TVM._S.dur>0&&!document.querySelector('.tv-stage').classList.contains('out'),id,{timeout:20000});
      await p.evaluate(()=>{ for (const a of document.querySelector('.tv-stage').getAnimations({subtree:true})) if (a.effect.getTiming().iterations===1) a.finish(); }); };
    const fits=sel=>p.evaluate(sel=>{ const s=document.querySelector('.tv-main').getBoundingClientRect(); return [...document.querySelectorAll(sel)].filter(e=>{ const r=e.getBoundingClientRect(); return r.width&&(r.left<s.left-3||r.right>s.right+3||r.top<s.top-3||r.bottom>s.bottom+3||(getComputedStyle(e).whiteSpace==='nowrap'&&getComputedStyle(e).textOverflow!=='ellipsis'&&e.scrollWidth>e.clientWidth+3)); }).map(e=>e.className+' '+e.textContent.slice(0,40)); },sel);
    const sizes=async(name,sel)=>{ for (const [width,height] of SIZES) { await p.setViewportSize({width,height}); await p.waitForTimeout(250); if (process.env.TV_SHOTS) await p.screenshot({path:process.env.TV_SHOTS+'/'+name+'-'+width+'x'+height+'.jpg',type:'jpeg',quality:80});
      assert.deepEqual(await fits(sel),[],name+' '+width+'x'+height); const h=await p.evaluate(()=>{ const e=document.querySelector('#tvEl .tv-h'); return e.scrollWidth<=e.clientWidth+2; }); assert.ok(h,name+' '+width+'x'+height+': the title is whole'); } await p.setViewportSize({width:1180,height:820}); };
    await air('ch-board');
    assert.equal(await p.locator('#tvEl .tv-h').textContent(),'The most dangerous storms now'); assert.equal(await p.locator('#tvEl .tv-lead').textContent(),'3 tornado warnings, 1 severe thunderstorm warning and 1 flash flood warning in force');
    const rows=await p.locator('.ch-row').allTextContents(); assert.equal(rows.length,5); assert.match(rows[0],/^1TornadoTuscaloosaTuscaloosa, ALTornado confirmedmoving northeast at 35 mph, until \d+:\d\d [AP]M/); assert.match(rows[3],/Des MoinesPolk, IA70 mph wind, 1\.75 in hail/); assert.match(rows[4],/Flash FloodAustinTravis, TXFlash floodinguntil /);
    await sizes('board','.ch-row,.ch-row b,.ch-k,.ch-f');
    assert.deepEqual(await p.evaluate(()=>[...document.querySelectorAll('.ch-row')].filter(r=>{ const k=r.querySelector('.ch-k').getBoundingClientRect(), w=r.querySelector('.ch-w').getBoundingClientRect(); return k.right>w.left+1; }).length),0,'a kind\'s name does not run into the place beside it');
    await air('ch-live-tor3');
    assert.equal(await p.locator('#tvEl .tv-h').textContent(),'Tornado Warning near Tuscaloosa, AL'); assert.equal(await p.locator('#tvEl .tv-lead').textContent(),'Near Tuscaloosa, moving northeast at 35 mph: tornado confirmed');
    assert.match(await p.locator('#tvEl .tv-rail').textContent(),/WhereTuscaloosa, AL.*The dangerTornado confirmed.*MovingNortheast at 35 mph.*In its pathTuscaloosa, Northport.*From home\d+ miles south(east)? of Oconomowoc/);
    assert.deepEqual(await p.evaluate(()=>[document.querySelectorAll('.ch-live .ch-poly').length,document.querySelectorAll('.ch-live .ch-track').length,document.querySelectorAll('.ch-live .ch-tt').length]),[1,1,2],'the outline, the track and its two times');
    assert.ok(await p.evaluate(()=>{ const m=document.querySelector('.ch-live svg').getBoundingClientRect(), s=document.querySelector('.tv-stage').getBoundingClientRect(), k=[...document.querySelectorAll('.ch-row .ch-k')]; return m.width>s.width*0.9&&m.height>s.height*0.9; }),'the map fills its stage');
    await sizes('live','.ch-live,.ch-cap,.tv-rail .tv-fact');
    assert.doesNotMatch(await p.locator('#tvEl .tv-sub').textContent(),/Service NWS /,'v3.183.1: the office is named once');

    // 4. nothing under a warning: the board says so, and the day's stories follow
    await p.evaluate(()=>{ TVM._CFG.seg=''; chase([]); }); assert.deepEqual(await ids(),['ch-board','nationalRadar','nat-map-A','nat-map-B','nat-map-C','nat-ol-d1cat']);
    await air('ch-board'); assert.equal(await p.locator('#tvEl .tv-h').textContent(),'No storm under a warning'); assert.match(await p.locator('#tvEl .tv-lead').textContent(),/^No tornado, severe thunderstorm, flash flood or snow squall warning is in force/);

    // 5. National goes to the tornado, and only to a tornado
    await p.evaluate(()=>{ TVM._CFG.seg=''; TVM._CFG.mode='national'; chase([W('svr1','Severe Thunderstorm Warning',{tags:['WIND 70 MPH']})]); }); let L=await ids(); assert.equal(L[1],'nationalRadar');
    await p.evaluate(()=>chase([W('svr1','Severe Thunderstorm Warning',{tags:['WIND 70 MPH']}),W('tor1','Tornado Warning',{})])); L=await ids(); assert.deepEqual(L.slice(0,3),['nat-index','ch-live-tor1','nationalRadar']);
    assert.ok(L.indexOf('nat-here')>L.indexOf('nat-map-C')&&L.indexOf('nat-travel')===L.indexOf('nat-here')+1&&L.indexOf('nat-travel')<L.indexOf('nat-ol-ero1'),'Is it coming here? and Travel follow the stories: '+L.join(' '));

    // 6. Is it coming here? Home is 97 miles from the nearest story; Boston, a saved place, is inside one
    await p.evaluate(()=>{ chase([]); TVM._places._V.list=[{n:'Boston, MA',la:42.36,lo:-71.06}]; const h=STORMZ.tv.home; STORMZ.tv.home=(s,la,lo)=>Math.abs(la-42.36)<0.1?(s.key==='A'?{in:true,ev:'Winter Storm Warning'}:{in:false,mi:400,dir:'W'}):(s.key==='B'?{in:false,mi:97,dir:'NW'}:{in:false,mi:600,dir:'E'}); });
    assert.deepEqual(await p.evaluate(()=>TVM._nat.here().map(x=>[x.n,x.inn,x.inn?x.ev:x.mi,x.storm])),[['Oconomowoc',false,97,'Winter storm, Iowa and Michigan'],['Boston',true,'Winter Storm Warning','Significant Pre-Christmas Winter Storm']]);
    await air('nat-here'); assert.equal(await p.locator('#tvEl .tv-h').textContent(),'Is it coming here?'); assert.match(await p.locator('#tvEl .tv-lead').textContent(),/Oconomowoc.*\. Of your places, Boston is in a storm$/); assert.match(await p.locator('.nat-here-row').first().textContent(),/97 miles awayThe nearest is Winter storm, Iowa and Michigan, to the northwest$/);
    await sizes('here','.nat-here-row,.nat-here-row b,.nat-here-row span');
    // 7. Travel
    await p.evaluate(()=>{ STORMZ.tv.travel=async()=>({at:Date.now()-9*60000,err:'',air:[{code:'SFO',type:'Ground Delay Programs',text:'Ground delay program, average 45 minutes, up to 2 hours',reason:'low ceilings',storm:null},{code:'MSP',type:'Ground Stop',text:'Ground stop until 9:30 pm CST',reason:'snow and ice',storm:'B'},{code:'SNA',type:'Airport Closures',text:'Closed, reopening Dec 24 at 14:15 UTC.',reason:'SNA AD AP CLSD DLY 0700-1415 2612220700-2612241415',storm:null}],roads:[{key:'B',routes:['35','90','94']},{key:'C',routes:[]}]}); TVM._nat._N.trav=null; });
    await air('nat-travel'); assert.match(await p.locator('#tvEl .tv-h').textContent(),/[Tt]ravel$/); assert.equal(await p.locator('#tvEl .tv-lead').textContent(),'1 airport inside a storm has a ground stop or delays, 1 more elsewhere');
    assert.deepEqual(await p.locator('.nat-trav-air .nat-trav-row b').allTextContents(),['MSP','SFO'],'the airport inside a storm first; a nightly curfew is not travel weather (v3.183.1)'); assert.match(await p.locator('.nat-trav-road').textContent(),/Winter storm, Iowa and MichiganI-35, I-90, I-94/);
    await sizes('travel','.nat-trav-row,.nat-trav-row b,.nat-trav h3');

    // 8. Cameras goes where the weather is: the stories' cameras, and home first when it is falling at home
    await p.evaluate(()=>{ TVM._CFG.seg=''; }); await tap('[data-program-choice="cams"]'); await p.evaluate(`nat(${THREE})`); await p.evaluate(()=>{ window._nowObs.desc='Cloudy'; TVM._nowl._N.fake=null; });
    L=await ids(); assert.deepEqual(L.filter(x=>/^nat-cam-/.test(x)),['nat-cam-A','nat-cam-B','nat-cam-C']); assert.equal(L[L.length-1],'nat-index'); assert.ok(L.indexOf('cams')<0||L.indexOf('cams')>L.indexOf('nat-cam-C'),'home after the storms when it is dry at home');
    assert.equal(await p.evaluate(()=>TVM._why(TVM._nat.seg('nat-cam-A'))),'A camera inside it: Significant Pre-Christmas Winter Storm');
    assert.equal(await p.evaluate(()=>{ window._nowObs.desc='Light Snow'; window._nowObs.x.obsT=Date.now()-600000; return TVM._why(TVM._byId('cams')); }),'It is falling at home: a look outside');
    // 9. on a phone there is room for three buttons: the third is Storm, Chase, Cameras or Models, and steps through them
    await p.setViewportSize({width:390,height:844}); await p.waitForTimeout(300);
    const row=()=>p.evaluate(()=>[...document.querySelectorAll('.tv-modes button')].map(b=>b.textContent+(b.getAttribute('aria-pressed')==='true'?'*':'')+(b.getBoundingClientRect().width>=40?'':' narrow')));
    assert.deepEqual(await row(),['My Weather','National','Cameras \u203A*']); await tap('[data-rove]'); assert.deepEqual(await row(),['My Weather','National','Models \u203A*']); await tap('[data-rove]'); assert.deepEqual(await row(),['My Weather','National','Storm \u203A*']); assert.equal(await p.evaluate(()=>TVM._CFG.mode),'storm');
    await tap('[data-rove]'); assert.deepEqual(await row(),['My Weather','National','Chase \u203A*']); await tap('[data-program-choice="local"]'); assert.deepEqual(await row(),['My Weather*','National','Storm \u203A']);
    await p.setViewportSize({width:1180,height:820}); await p.waitForTimeout(300); assert.equal((await row()).length,6,'and six again where they fit');
    assert.deepEqual(errors,[]);
    console.log('PASS Chase and Cameras: six channels, the order of danger, the board and the storm on radar, a quiet country, National going to the tornado, Is it coming here?, Travel, at six sizes');
  } finally { await p.close(); }
}
if (require.main===module) (async()=>{ const b=await launch(false); try { await chase(b,process.argv[2]); } finally { await b.close(); } })().catch(e=>{console.error(e);process.exitCode=1;});
