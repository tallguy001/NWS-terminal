'use strict';
/* Chase and Cameras, and National's own additions (v3.182.0; Chase built out in v3.220.0), on made-up warnings and storms, and one recorded storm.
   What is checked: the order of danger (a confirmed tornado, then a radar-indicated one, then the rest; of two alike the older keeps its
   place; one that has ended is gone); Chase's rundown with warnings in force and with none; the board's words; the storm on radar (its
   words, the warning's outline and the next hour of its track); National going to the tornado, and only to a tornado; Is it coming here?
   for home and a saved place; Travel from the FAA's status and the interstates under a warning; Cameras going where the weather is; seven
   channels, each by its button and kept in the address; and that the new screens fit at six sizes. Since v3.220.0 also (radar): a warned storm on a
   radar's own sweeps with its time left, its story and its warning's words, the next storm's radar ready before its screen, the country's biggest
   storm when no warning is a serious threat, and the channel going at once to a graver one. */
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), zlib=require('node:zlib');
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
  const p=await browser.newPage({viewport:{width:1180,height:820},serviceWorkers:'block'}), errors=[]; p.on('pageerror',e=>errors.push(e.message+' '+String(e.stack).slice(0,600)));
  try {
    await p.route('**/*',r=>{ const u=new URL(r.request().url()); return u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)?r.continue():r.abort(); });
    await p.goto(base+'/',{waitUntil:'domcontentloaded'}); assert.equal(await p.evaluate(()=>typeof STORMZ.tv.travel),'function','the Storm Zone hands over travel');
    await p.evaluate(setupTV); await p.evaluate(fixture); await p.evaluate(warnings);
    await p.evaluate(()=>{ TVM._S.alerts=[]; TVM._EX.spc=[]; TVM._CFG.evt=null; TVM._EVT.dirty=true; TVM._CFG.seg=''; TVM._S.paused=true; TVM._S.tick=[]; });
    const tap=async sel=>{ await p.evaluate(()=>document.getElementById('tvEl').click()); await p.locator('#tvEl '+sel).click(); await p.waitForTimeout(250); };
    const ids=()=>p.evaluate(()=>TVM._rundown().map(s=>s.id));

    // 1. four channels (v3.223.0), by their buttons, kept in the address; Storm's button only with a storm; Chase and Watches are National's desks
    const names=()=>p.locator('.tv-modes button').allTextContents();
    await p.evaluate(()=>{ delete TVM._CFG.evt; window._hourlyPeriods.forEach(x=>{ x.probabilityOfPrecipitation.value=0; x.shortForecast='Mostly Clear'; x.temperature=42; }); window.forecastPeriods.forEach(x=>{ x.shortForecast='Mostly Clear'; x.detailedForecast=''; x.probabilityOfPrecipitation={value:0}; }); TVM._EX.grid=null; TVM._EVT.dirty=true; TVM._CFG.mode='local'; TVM._mark(); });
    assert.equal(await p.evaluate(()=>TVM._stormOn()),false); assert.deepEqual(await names(),['My Weather','National','Local Cams','Models']);
    await p.evaluate(()=>{ TVM._S.loadedAt=Date.now(); TVM._S.alerts=[{event:'Winter Storm Warning',status:'Actual',ends:Date.now()+36e5,onset:Date.now()-36e5,desc:'',area:'Waukesha'}]; TVM._mark(); }); assert.deepEqual(await names(),['My Weather','National','Storm','Local Cams','Models'],'a storm here brings its button'); await p.evaluate(()=>{ TVM._S.alerts=[]; TVM._mark(); }); assert.equal((await names()).length,4,'and takes it away');
const SIX=['My Weather','National','Chase','Watches','Storm Cams','Models'], pressed=()=>p.evaluate(()=>[TVM._CFG.mode,document.querySelector('.tv-modes [aria-pressed=true]').textContent]);   // v3.236.0: each with its own button while the country is on
    for (const [id,name] of [['national','National'],['chase','Chase'],['watch','Watches'],['stormcams','Storm Cams'],['national','National']]) { await tap(`[data-program-choice="${id}"]`); assert.deepEqual(await names(),SIX); assert.deepEqual(await pressed(),[id,name]); } await tap('[data-program-choice="national"]'); assert.deepEqual(await pressed(),['national','National'],'a second tap stays where it is'); await tap('[data-program-choice="local"]'); assert.deepEqual(await names(),['My Weather','National','Local Cams','Models'],'and home keeps its short row');
    await p.evaluate(`nat(${THREE})`); await tap('[data-program-choice="national"]'); await tap('[data-program-choice="chase"]'); await p.evaluate(`nat(${THREE})`);
    assert.deepEqual(await p.evaluate(()=>[TVM._CFG.mode,document.getElementById('tvEl').dataset.program,document.querySelector('.tv-modes [aria-pressed=true]').dataset.programChoice,new URLSearchParams(location.hash.slice(1)).get('mode'),document.querySelector('[data-tv="detail"]').disabled]),['chase','chase','chase','chase',true]);

    // 2. the order of danger, and a channel that does not jump
    assert.deepEqual(await p.evaluate(()=>chase([W('svr1','Severe Thunderstorm Warning',{tags:['WIND 70 MPH','HAIL 1.75 IN'],at:[41.6,-93.6],area:'Polk, IA',towns:'Des Moines and Ankeny',office:'Des Moines'}),W('tor1','Tornado Warning',{age:9}),W('ff1','Flash Flood Warning',{at:[30.3,-97.7],kt:0,area:'Travis, TX',towns:'Austin',office:'Austin/San Antonio'})])),['tor1','svr1','ff1']);
    assert.deepEqual(await p.evaluate(()=>chase(TVM._chase._C.list.concat([W('tor2','Tornado Warning',{age:1,at:[34.9,-97.0],towns:'Shawnee and Tecumseh',area:'Pottawatomie, OK'})]))),['tor1','tor2','svr1','ff1'],'a new warning no more dangerous goes behind the one on air');
    assert.deepEqual(await p.evaluate(()=>chase(TVM._chase._C.list.concat([W('tor3','Tornado Warning',{age:0,tags:['TORNADO OBSERVED'],at:[33.2,-87.5],towns:'Tuscaloosa and Northport',area:'Tuscaloosa, AL',office:'Birmingham'}),W('old','Tornado Warning',{left:0})]))),['tor3','tor1','tor2','svr1','ff1'],'a confirmed tornado goes first; one that has ended is gone');
    assert.deepEqual(await ids(),['ch-board','ch-live-tor3','ch-words-tor3','ch-live-tor1','ch-live-tor2','nationalRadar']);
    assert.deepEqual(await p.evaluate(()=>TVM._rundown().map(s=>TVM._why(s)).slice(0,3)),['Every warning that cannot wait, by danger','The most dangerous warning in the country now','The warning itself, and what the storm has done']);
    assert.equal(await p.evaluate(()=>TVM._why(TVM._rundown()[3])),'Second most dangerous of 5 warnings in force');
    assert.deepEqual(await p.evaluate(()=>[...new Set(TVM._rundown().map(s=>TVM._actOf(s.id)))]),['nation','stories']);

    // 3. the board, and the storm on radar
    const air=async id=>{ await p.evaluate(id=>{ TVM._CFG.seg=id; TVM._S.paused=true; document.querySelector('.tv-stage').innerHTML=''; TVM.go(0); },id); await p.waitForFunction(id=>TVM._S.cur&&TVM._S.cur.id===id&&TVM._S.dur>0&&!document.querySelector('.tv-stage').classList.contains('out'),id,{timeout:20000});
      await p.evaluate(()=>{ for (const a of document.querySelector('.tv-stage').getAnimations({subtree:true})) if (a.effect.getTiming().iterations===1) a.finish(); }); };
    const fits=sel=>p.evaluate(sel=>{ const s=document.querySelector('.tv-main').getBoundingClientRect(); return [...document.querySelectorAll(sel)].filter(e=>{ const r=e.getBoundingClientRect(); return r.width&&(r.left<s.left-3||r.right>s.right+3||r.top<s.top-3||r.bottom>s.bottom+3||(getComputedStyle(e).whiteSpace==='nowrap'&&getComputedStyle(e).textOverflow!=='ellipsis'&&e.scrollWidth>e.clientWidth+3)); }).map(e=>e.className+' '+e.textContent.slice(0,40)); },sel);
    const sizes=async(name,sel)=>{ for (const [width,height] of SIZES) { await p.setViewportSize({width,height}); await p.waitForTimeout(250); if (process.env.TV_SHOTS) await p.screenshot({path:process.env.TV_SHOTS+'/'+name+'-'+width+'x'+height+'.jpg',type:'jpeg',quality:80});
      assert.deepEqual(await fits(sel),[],name+' '+width+'x'+height); const h=await p.evaluate(()=>{ const e=document.querySelector('#tvEl .tv-h'); return e.scrollWidth<=e.clientWidth+2; }); assert.ok(h,name+' '+width+'x'+height+': the title is whole'); } await p.setViewportSize({width:1180,height:820}); };
    await air('ch-board');
    assert.equal(await p.locator('#tvEl .tv-h').textContent(),'The most dangerous storms now'); assert.equal(await p.locator('#tvEl .tv-lead').textContent(),'3 tornado warnings, 1 severe thunderstorm warning and 1 flash flood warning in force');
    const rows=await p.locator('.ch-row:not(.big)').allTextContents(); assert.equal(rows.length,5); assert.equal(await p.locator('.ch-row.big').count(),1,'the biggest storm fills the board'); assert.match(rows[0],/^1TornadoTuscaloosaTuscaloosa, ALTornado confirmedmoving northeast at 35 mph, until \d+:\d\d [AP]M\d\d minleft/); assert.match(rows[3],/Des MoinesPolk, IA70 mph wind, 1\.75 in hail/); assert.match(rows[4],/Flash FloodAustinTravis, TXFlash floodinguntil /);
    await sizes('board','.ch-row,.ch-row b,.ch-k,.ch-f');
    assert.deepEqual(await p.evaluate(()=>[...document.querySelectorAll('.ch-row')].filter(r=>{ const k=r.querySelector('.ch-k').getBoundingClientRect(), w=r.querySelector('.ch-w').getBoundingClientRect(); return k.right>w.left+1; }).length),0,'a kind\'s name does not run into the place beside it');
    await air('ch-live-tor3');
    assert.equal(await p.locator('#tvEl .tv-h').textContent(),'Tornado Warning near Tuscaloosa, AL'); assert.equal(await p.locator('#tvEl .tv-lead').textContent(),'Near Tuscaloosa, moving northeast at 35 mph: tornado confirmed');
    await p.waitForSelector('.cw-log li');
    assert.match(await p.locator('#tvEl .tv-rail').textContent(),/^Tornado Warning\d\d minleft, until .*TornadoConfirmed.*MovingNortheastAt 35 mph.*(In its path|In the warningTuscaloosa and Northport).*So far\d+:\d\d [AP]M.*\d+ miles south(east)? of Oconomowoc; issued by Birmingham/);
    assert.deepEqual(await p.evaluate(()=>[document.querySelectorAll('.ch-live .ch-poly').length,document.querySelectorAll('.ch-live .ch-track').length,document.querySelectorAll('.ch-live .ch-tt').length]),[1,1,2],'the outline, the track and its two times');
    assert.ok(await p.evaluate(()=>{ const m=document.querySelector('.ch-live svg').getBoundingClientRect(), s=document.querySelector('.chx-map').getBoundingClientRect(); return m.width>s.width*0.9&&m.height>s.height*0.9; }),'the map fills its stage');
    await sizes('live','.ch-live,.ch-cap,.cw-rail,.cw-hero>b,.cw-known b');
    await air('ch-words-tor3'); assert.equal(await p.locator('#tvEl .tv-h').textContent(),'In the forecaster\u2019s words'); assert.match(await p.locator('.cw-two').textContent(),/In the warningTuscaloosa and Northport\..*The storm so farOne warning in \d min/);
    await air('ch-live-tor3');
    assert.doesNotMatch(await p.locator('#tvEl .tv-sub').textContent(),/Service NWS /,'v3.183.1: the office is named once');

    // 4. nothing under a warning: the board says so, and the day's stories follow
    await p.evaluate(()=>{ TVM._CFG.seg=''; chase([]); }); assert.deepEqual(await ids(),['ch-board','nationalRadar','nat-map-A','nat-map-B','nat-map-C','nat-ol-d1cat']);
    await air('ch-board'); assert.equal(await p.locator('#tvEl .tv-h').textContent(),'The biggest storms now'); assert.match(await p.locator('#tvEl .tv-lead').textContent(),/^No tornado, severe thunderstorm, flash flood or snow squall warning is in force/);
    assert.equal(await p.locator('.ch-row.big').count(),3); assert.match(await p.locator('.ch-row.big').first().textContent(),/FloodSignificant Pre-Christmas Winter Storm.*Flood warnings in 68 countiesflash flood warnings in 35; until .*58 mphtop gust now97 miles northwest of Oconomowoc/); await sizes('board-big','.ch-row,.ch-k,.ch-f');
    // 4b. v3.220.0: one ordinary flash flood warning (Guayama, 28 December 2026) does not keep the country's biggest storm off; a serious warning does
    await p.evaluate(()=>{ TVM._CFG.seg=''; chase([W('ff1','Flash Flood Warning',{at:[30.3,-97.7],kt:0,area:'Travis, TX',towns:'Austin'})]); }); assert.deepEqual(await ids(),['ch-board','ch-live-ff1','ch-words-ff1','nat-map-A','nat-cities-A','nat-reports-A','nat-cam-A','nat-map-B','nationalRadar']);
    await p.evaluate(()=>chase([W('ff1','Flash Flood Warning',{fdt:'CONSIDERABLE',at:[30.3,-97.7],kt:0,area:'Travis, TX',towns:'Austin'})])); assert.deepEqual(await ids(),['ch-board','ch-live-ff1','ch-words-ff1','nationalRadar']);

    // 5. National goes to the tornado, and only to a tornado
    await p.evaluate(()=>{ TVM._CFG.seg=''; TVM._CFG.mode='national'; chase([W('svr1','Severe Thunderstorm Warning',{tags:['WIND 70 MPH']})]); }); let L=await ids(); assert.equal(L[1],'nationalRadar');
    await p.evaluate(()=>chase([W('svr1','Severe Thunderstorm Warning',{tags:['WIND 70 MPH']}),W('tor1','Tornado Warning',{})])); L=await ids(); assert.deepEqual(L.slice(0,4),['nat-index','ch-live-tor1','ch-words-tor1','nat-map-A']); assert.ok(!L.includes('ch-live-svr1')||L.indexOf('ch-live-svr1')>0);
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

    // 8. v3.236.0: from My Weather the camera button is this place's cameras and nothing else; Storm Cams is reached from National, says which cameras and why, then airs them
    await p.evaluate(()=>{ TVM._CFG.seg=''; }); await tap('[data-program-choice="local"]'); assert.ok(!(await names()).includes('Storm Cams')); await tap('[data-program-choice="cams"]'); await p.evaluate(`nat(${THREE})`); await p.evaluate(()=>{ window._nowObs.desc='Cloudy'; TVM._nowl._N.fake=null; TVM._S.noCams=0; });
    assert.deepEqual(await ids(),['cams'],'no storm and no country on Local Cams, whatever is in force'); await tap('[data-program-choice="cams"]'); assert.equal(await p.evaluate(()=>TVM._CFG.mode),'cams','a second tap does not go to the storms'); assert.deepEqual(await names(),['My Weather','National','Local Cams','Models']);
    await p.evaluate(()=>{ TVM._S.noCams=Date.now(); }); assert.deepEqual(await ids(),['radar','now','cams'],'none of them plays: the radar and the station hold it'); await p.evaluate(()=>{ TVM._S.noCams=0; });
    await tap('[data-program-choice="national"]'); await tap('[data-program-choice="stormcams"]'); await p.evaluate(`nat(${THREE})`); L=await ids(); assert.deepEqual(L,['nat-picks-A','nat-cam-A','nat-picks-B','nat-cam-B','nat-picks-C','nat-cam-C','nat-index']);
    assert.equal(await p.evaluate(()=>TVM._why(TVM._nat.seg('nat-picks-A'))),'Which cameras, and why: Significant Pre-Christmas Winter Storm');
    assert.equal(await p.evaluate(()=>TVM._why(TVM._nat.seg('nat-cam-A'))),'A camera inside it: Significant Pre-Christmas Winter Storm');
    assert.equal(await p.evaluate(()=>{ window._nowObs.desc='Light Snow'; window._nowObs.x.obsT=Date.now()-600000; return TVM._why(TVM._byId('cams')); }),'It is falling at home: a look outside');
    await tap('[data-program-choice="local"]'); await tap('[data-program-choice="cams"]');
    // 9. on a phone there is room for three buttons: National steps through its desks, the third through Cameras and Models
    await p.setViewportSize({width:390,height:844}); await p.waitForTimeout(300);
    const row=()=>p.evaluate(()=>[...document.querySelectorAll('.tv-modes button')].map(b=>b.textContent+(b.getAttribute('aria-pressed')==='true'?'*':'')+(b.getBoundingClientRect().width>=40?'':' narrow')));
    assert.deepEqual(await row(),['My Weather','National','Local Cams \u203A*']); await tap('[data-rove][aria-pressed=true]'); assert.deepEqual(await row(),['My Weather','National','Models \u203A*']); await tap('[data-rove][aria-pressed=true]'); assert.deepEqual(await row(),['My Weather','National','Local Cams \u203A*'],'no Storm without a storm');
    await tap('[data-program-choice="national"]'); assert.deepEqual(await row(),['My Weather','National \u203A*','Storm Cams \u203A']); await tap('[data-rove][aria-pressed=true]'); assert.deepEqual(await row(),['My Weather','Chase \u203A*','Storm Cams \u203A']); await tap('[data-program-choice="local"]'); assert.deepEqual(await row(),['My Weather*','National','Local Cams \u203A']);
    await p.setViewportSize({width:1180,height:820}); await p.waitForTimeout(300); assert.equal((await row()).length,4,'and four where they fit');
    assert.deepEqual(errors,[]);
    console.log('PASS Chase and Cameras: four channels, Storm\'s button with a storm, National\'s desks, the order of danger, the board and the storm on radar, a quiet country, National going to the tornado, Is it coming here?, Travel, at six sizes');
  } finally { await p.close(); }
}

/* v3.220.0: the storm of Chickasha and Tuttle, Oklahoma, of 22 December 2026 on KTLX's own sweeps (tests/data/sweeps-20261222.json.gz), and a flash flood
   warning in the words of the one for Guayama, Puerto Rico, of 28 December 2026, which had been extended for hours. */
async function radar(browser,base) {
  const p=await browser.newPage({viewport:{width:1920,height:1080},serviceWorkers:'block'}), errors=[]; p.on('pageerror',e=>errors.push(e.message+'\n'+e.stack));
  const SW=JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname,'data','sweeps-20261222.json.gz'))))[0], wait=(f,a)=>p.waitForFunction(f,a,{timeout:25000,polling:200});
  try {
    await p.route('**/*',r=>{ const u=new URL(r.request().url()); return u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)?r.continue():r.abort(); });
    await p.goto(base+'/',{waitUntil:'domcontentloaded'}); await p.evaluate(setupTV); await p.evaluate(fixture); await p.evaluate(`nat(${THREE})`);
    await p.evaluate(SW=>{
      const M=60000, last=SW.sweeps[SW.sweeps.length-1].t, now0=Date.now(), shift=now0-100000-last, F=SW.sweeps.map(w=>{ const b=atob(w.v), v=new Uint8Array(b.length); for (let i=0;i<b.length;i++) v[i]=b.charCodeAt(i); const m={n:w.ng,r0:w.r0,dr:w.dr,sc:w.sc,of:w.of,rads:w.az.map((az,i)=>({az,w:0.5,v:v.subarray(i*w.ng,(i+1)*w.ng)}))}; return {t:w.t+shift,mom:{REF:m,VEL:{...m,sc:2,of:129}}}; });
      HRMAP._pro.times=()=>Promise.resolve(F.map((f,i)=>({url:'fix:'+i,t:f.t}))); HRMAP._pro.live=()=>Promise.resolve([]); L2.num=()=>Promise.resolve(null);
      L2.read=u=>Promise.resolve({lat:SW.lat,lon:SW.lon,cut:{t:F[+u.split(':')[1]].t,mom:Object.assign({},F[+u.split(':')[1]].mom)}});
      const iso=t=>new Date(t).toISOString().slice(0,19)+'-00:00', hm=t=>new Date(t).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/Chicago'}).replace(':','');
      /* one message of a warning, as the feed has it */
      window.msg=o=>{ const [y,x]=o.at, d=o.d||0.3, ring=[[x-d,y-d*.7],[x+d*1.3,y-d*.7],[x+d*1.3,y+d*.8],[x-d,y+d*.8],[x-d,y-d*.7]], ph={'Tornado Warning':'TO','Severe Thunderstorm Warning':'SV','Flash Flood Warning':'FF'}[o.ev], sent=now0-o.age*M, end=now0+o.left*M;
        return {type:'Feature',geometry:{type:'Polygon',coordinates:[ring]},properties:{id:'urn:'+o.n+'.'+o.age,event:o.ev,status:'Actual',messageType:o.refs?'Update':'Alert',references:(o.refs||[]).map(a=>({sent:iso(now0-a*M)})),sent:iso(sent),effective:iso(sent),onset:iso(sent),expires:iso(end),ends:iso(end),senderName:o.office||'NWS Norman OK',areaDesc:o.area||'Grady, OK; McClain, OK',
          description:o.desc||'* At '+hm(sent)+' CST, a severe thunderstorm capable of producing a tornado was\nlocated near Chickasha, moving northeast at 45 mph.\n\nHAZARD...Tornado and golf ball size hail.\n\nSOURCE...Radar indicated rotation.\n\nIMPACT...Flying debris will be dangerous.\n\n* Locations impacted include...\nChickasha, Tuttle, Newcastle, Blanchard and Amber.',instruction:'TAKE COVER NOW! Move to a basement or an interior room.',
          parameters:{VTEC:['/O.'+(o.act||(o.refs?'CON':'NEW'))+'.'+(o.off||'KOUN')+'.'+ph+'.W.'+('000'+o.n).slice(-4)+'.261222T0000Z-261223T0100Z/'],tornadoDetection:o.tor?[o.tor]:undefined,maxHailSize:o.hail?[o.hail]:undefined,maxWindGust:o.gust?[o.gust]:undefined,flashFloodDamageThreat:o.fdt?[o.fdt]:undefined,
            eventMotionDescription:o.kt?[iso(sent)+'...storm...'+o.from+'DEG...'+o.kt+'KT...'+y+','+x]:undefined}}}; };
      window.__msgs=[]; window.__asks=[]; const was=window.netFetch, ok=v=>({ok:true,headers:new Map(),json:async()=>v,text:async()=>JSON.stringify(v)});
      window.netFetch=async(url,...a)=>{ const u=decodeURIComponent(String(url)); if (/api\.weather\.gov\/alerts\?/.test(u)) { const t=Date.parse(/start=([^&]+)/.exec(u)[1]); window.__asks.push((now0-t)/M); return ok({features:window.__msgs.filter(f=>Date.parse(f.properties.sent)>=t)}); } if (/lsr\.geojson|sbw|alerts/.test(u)) return ok({features:[]}); if (/nexrad|storm_attributes|mrms|lightning|iastate/i.test(u)) throw new Error('not in this check'); return was(url,...a); };
      SEVL._lsr=async()=>[{la:SW.at?SW.at[0]:35.02,lo:SW.at?SW.at[1]:-97.93,k:['hail','H','#5AB4FF','Hail'],text:'HAIL',mag:1.75,unit:'INCH',city:'3 W CHICKASHA',st:'OK',remark:'Golf ball size hail reported by a trained spotter.',t:now0-12*M}];
      window.put=l=>{ const C=TVM._chase._C; C.list=l.map(f=>WARNG.one(f)); C.at=Date.now()+3600000; C.err=''; TVM._nat._N.segs={}; return TVM._chase.top(9).map(w=>TVM._chase.key(w)); };
      TVM._S.alerts=[]; TVM._S.paused=true; TVM._S.tick=[]; TVM._CFG.seg=''; TVM._CFG.mode='chase'; delete TVM._CFG.fast; TVM._CFG.nowarm=false;
    },SW);
    /* the storm had a severe thunderstorm warning before its tornado warning, which was then confirmed */
    await p.evaluate(()=>{ const S1=o=>msg(Object.assign({ev:'Tornado Warning',n:120,kt:41,from:247,left:38,hail:'1.75',tor:'RADAR INDICATED'},o));
      const sv=msg({ev:'Severe Thunderstorm Warning',n:396,at:[34.62,-98.55],kt:41,from:247,age:70,left:-20,hail:'1.00',gust:'60 MPH'}), t1=S1({at:[34.78,-98.12],age:34}), t2=S1({at:[34.87,-97.90],age:18,refs:[34],tor:'OBSERVED'});
      const g=[18.02,-66.18], ffd='The National Weather Service in San Juan has extended the\n\n* Flash Flood Warning for...\nGuayama County in Puerto Rico...\n\n* Until 700 PM AST.\n\n* At 521 PM AST, We received multiple reports of flooding and\nadditional rain is approaching the region. Between 3 and 6 inches\nof rain have fallen. Additional rainfall amounts of 1 to 2 inches\nare possible in the warned area. Flash flooding is ongoing or\nexpected to begin shortly.\n\nHAZARD...Flash flooding caused by thunderstorms.\n\nSOURCE...Radar indicated.\n\n* Some locations that will experience flash flooding include...\nGuayama, Salinas, Coqui, Jobos and Coco.';
      const F1=o=>msg(Object.assign({ev:'Flash Flood Warning',n:47,off:'TJSJ',at:g,d:.12,area:'Guayama, PR; Salinas, PR',office:'NWS San Juan PR',desc:ffd},o)), f1=F1({age:390,left:-250}), f2=F1({age:246,left:-45,refs:[390],act:'EXT',fdt:'CONSIDERABLE'}), f3=F1({age:40,left:62,refs:[246],act:'EXT'});
      window.__msgs=[sv,t1,t2,f1,f2,f3]; window.__k=put([t2,f3]); });
    assert.deepEqual(await p.evaluate(()=>__k.length),2); const [K1,K2]=await p.evaluate(()=>__k);
    // 1. the board, then the storm on its radar, whose sweeps were in before its screen was
    await p.evaluate(()=>{ TVM._S.paused=false; TVM.go(1); }); await wait(()=>TVM._S.cur&&TVM._S.cur.id==='ch-board'&&TVM._S.dur>0); await p.evaluate(()=>TVM._pause(true));
    await wait(k=>TVM._chase._deck.some(d=>d.key===k&&d.view._S.frames.length>4),K1); assert.equal(await p.evaluate(()=>TVM._chase._deck.some(d=>d.on)),false,'made ready behind the board');
    await p.evaluate(()=>TVM.go(1)); await wait(k=>TVM._S.cur.id==='ch-live-'+k&&TVM._S.dur>0&&document.querySelector('.tv-stage .chx-stv .stv-cv')&&document.querySelectorAll('.cw-log li').length>1,K1); await p.waitForTimeout(1500);
    const txt=s=>p.evaluate(s=>{ const e=document.querySelector(s); return e?e.innerText.replace(/\s+/g,' ').trim():''; },s), shot=async n=>{ if (process.env.TV_SHOTS) await p.screenshot({path:process.env.TV_SHOTS+'/'+n+'.jpg',type:'jpeg',quality:82}); };
    const ink=()=>p.evaluate(()=>{ const c=document.querySelector('.tv-stage .stv-pane:not([hidden]) .stv-cv'), d=c.getContext('2d').getImageData(0,0,c.width,c.height).data; let n=0; for (let i=3;i<d.length;i+=4) if (d[i]>40) n++; return n/(c.width*c.height); });
    assert.ok(await ink()>0.02,'the radar is drawn'); let r=await txt('.cw-rail'); await shot('chase-live-1920x1080');
    assert.match(r,/^Tornado Warning 3[78] min left, until .* Tornado Confirmed .*Hail 1\.75 inches .*Moving Northeast At 45 mph/i); assert.match(r,/In its path (Tuttle|Newcastle|Blanchard|Amber|Chickasha)/i);
    assert.match(await txt('.chx-say'),/^National Weather Service Norman OK, \d+:\d\d [AP]M At \d+:\d\d [AP]M CST, a severe thunderstorm capable of producing a tornado was located near Chickasha/);
    // 2. what it has done: the earlier warning of the same storm, the change, the report
    const H=await p.evaluate(k=>TVM._chase.log(TVM._chase.find(k)).map(x=>x.h),K1); assert.deepEqual(H,['Hail, 1.75 in','Raised to confirmed tornado','Tornado Warning issued','Severe Thunderstorm Warning issued']); assert.equal(await p.evaluate(k=>TVM._chase._H[k].n,K1),2,'two warnings, one storm'); assert.match(r,/So far: 2 warnings, about \d+ miles/i);
    // 3. everything inside its box, wide and close; then the next storm is ready in the other deck
    const fits=()=>p.evaluate(()=>{ const m=document.querySelector('.tv-main').getBoundingClientRect(), q=[...document.querySelectorAll('.cw-rail > *, .cw-rail b, .chx-say p, .chx-map')]; return q.filter(e=>{ const r=e.getBoundingClientRect(); return r.width&&(r.left<m.left-3||r.right>m.right+3||r.top<m.top-3||r.bottom>m.bottom+3); }).map(e=>e.className+' '+e.textContent.slice(0,40)); });
    assert.deepEqual(await fits(),[]); const rf=await p.evaluate(()=>{ const b=document.querySelector('.cw-rail'); return b.scrollHeight-b.clientHeight; }); assert.ok(rf<=2,'the rail holds what is in it');
    await p.evaluate(()=>{ TVM._S.paused=false; const d=TVM._chase._deck.find(d=>d.on); d.air=Date.now()-60000; }); await wait(()=>TVM._chase._deck.find(d=>d.on).shot==='close'&&document.querySelectorAll('.tv-stage .stv-pane:not([hidden])').length===2); await p.evaluate(()=>TVM._pause(true)); await p.waitForTimeout(900); await shot('chase-close-1920x1080');
    // 4. its warning in the forecaster's words, with the story and the spotter's remark
    await p.evaluate(()=>TVM.go(1)); await wait(k=>TVM._S.cur.id==='ch-words-'+k&&TVM._S.dur>0,K1); await p.waitForTimeout(700); await shot('chase-words-1920x1080'); r=await txt('.cw-two');
    assert.match(r,/Hazard Tornado and golf ball size hail\..*What to do TAKE COVER NOW!.*The storm so far 2 warnings in 1 h \d+ min, about \d+ miles.*Hail, 1\.75 in 3 mi W of Chickasha, OK Golf ball size hail reported by a trained spotter\./i); assert.equal(await p.evaluate(()=>TVM._chase._deck.filter(d=>d.on).length),0,'its radar is off');
    // 5. the flash flood at Guayama: the time there, the rain, the whole story from its first message, 390 minutes back
    await wait(k=>TVM._chase._deck.some(d=>d.key===k&&d.view._S.frames.length>4),K2); await p.evaluate(()=>TVM.go(1)); await wait(k=>TVM._S.cur.id==='ch-live-'+k&&TVM._S.dur>0&&document.querySelectorAll('.cw-log li').length>0,K2); await p.waitForTimeout(700); await shot('chase-flood-1920x1080'); r=await txt('.cw-rail');
    assert.match(r,/^Flash Flood Warning 1 h [12] min left, until .* AST there\).*Flash flooding Under way.*Rain so far 3 to 6 in.*Still to come 1 to 2 in.*In the warning Guayama, Salinas, Coqui, Jobos and Coco/i); assert.match(await txt('.chx-say'),/At 5:21 PM AST, we received multiple reports of flooding/);
    assert.deepEqual(await p.evaluate(k=>TVM._chase.log(TVM._chase.find(k)).map(x=>x.h.replace(/\d+:\d\d [AP]M/,'H:MM')),K2),['Extended to H:MM, now flash flood without the damage tag','Raised to flash flood, considerable damage, extended to H:MM','Flash Flood Warning issued']); assert.ok(await p.evaluate(()=>Math.max(...__asks)>=390),'asked again from its first message');
    // 6. a graver warning than any before: the channel goes there now, and only once
    await p.evaluate(()=>{ TVM._S.paused=false; TVM._chase._C.said={k:'x',r:85}; const e=msg({ev:'Tornado Warning',n:131,at:[34.9,-97.6],kt:35,from:240,age:1,left:40,tor:'OBSERVED'}); e.properties.parameters.tornadoDamageThreat=['CATASTROPHIC']; __msgs.push(e); const l=TVM._chase._C.list; TVM._chase._C.list=[WARNG.one(e)].concat(l); TVM._chase._news(); });
    await wait(()=>/^ch-live-/.test(TVM._S.cur.id)&&/0131$/.test(TVM._S.cur.id)); const at=await p.evaluate(()=>TVM._S.seq); await p.evaluate(()=>TVM._chase._news()); await p.waitForTimeout(500); assert.equal(await p.evaluate(()=>TVM._S.seq),at,'once');
    // 7. another channel: the radars stop
    await p.evaluate(()=>{ TVM._pause(true); document.querySelector('[data-program-choice="local"]').click(); }); await p.waitForTimeout(600); assert.equal(await p.evaluate(()=>TVM._chase._deck.filter(d=>d.view.on()).length),0,'no radar runs on another channel');
    assert.deepEqual(errors,[]); console.log('PASS a warned storm on Chase: its radar ready ahead, two shots, the time left, its story over two warnings, its words; a flood extended for hours; a graver warning goes on at once');
  } finally { await p.close(); }
}
if (require.main===module) (async()=>{ const b=await launch(false); try { if (process.argv[3]!=='radar') await chase(b,process.argv[2]); await radar(b,process.argv[2]); } finally { await b.close(); } })().catch(e=>{console.error(e);process.exitCode=1;});
