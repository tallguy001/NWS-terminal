'use strict';
/* Terminal TV's National channel (v3.178.0), on made-up storms.
   The storms come from the Storm Zone (STORMZ.tv), stood in for here by a list, so nothing is asked of the outside.
   What is checked: the three channels and the address; the rundown that the day's storms make (the nation, the biggest story in four
   screens, the second in two that take turns, the rest by their maps, the outlooks that belong to the stories, and home); a quiet country;
   what a warning at home does (a winter storm warning shows in its turn and the channel can be changed; a severe thunderstorm warning
   under way turns the channel to storm coverage at home); the screens themselves and what they say; a screen with nothing to show steps
   aside; the rundown keeping its place when a storm is renamed; a headline's typing slip is put right; the home recap stays off this channel; and the boards fit at five screen sizes. */
const assert=require('node:assert/strict');
const {launch}=require('./lib.cjs');
const {setupTV}=require('./check_tv.cjs');
function fixture() {
  const H=3600000, M=60000;
  const CITY=(name,st,tf,wx,ev,col,snow,rain,gust)=>({name,st,la:43,lo:-92,alert:ev?{ev,col,end:Date.now()+20*H,warn:/Warning/.test(ev)}:null,more:0,ob:tf==null?null:{tf,wx,cover:'OVC',mph:18,gust:tf<30?33:null,t:Date.now()-20*M},imp:{snow,rain,gust,ice:0}});
  const WINTER=[CITY('Minneapolis','MN',19,'-SN','Winter Storm Warning','#FF69B4',2.8,0.17,40),CITY('Rochester','MN',21,'SN BLSN','Blizzard Warning','#FF5A1F',6.4,0.41,52),CITY('Detroit','MI',54,'-RA','Wind Advisory','#C9AE84',0.7,0.24,41),CITY('Sioux Falls','SD',18,'','Wind Advisory','#C9AE84',0,0,39),CITY('Des Moines','IA',21,'-SN','Winter Weather Advisory','#8A7BF0',0.2,0.01,31)];
  const FLOOD=[CITY('New York City','NY',59,'','Flood Watch','#2E9E66',0,2.91,48),CITY('Philadelphia','PA',64,'','Coastal Flood Warning','#228B22',0,2.5,38),CITY('Nashville','TN',57,'-RA','Wind Advisory','#C9AE84',0,0.01,25),CITY('Boston','MA',48,'','Flood Watch','#2E9E66',0,2.8,48),CITY('Baltimore','MD',61,'RA','Coastal Flood Watch','#66CDAA',0.4,2.12,40)];
  const REP=(key,what,col,mag,unit,type,city,county,st,min,remark)=>({key,what,col,mag,unit,type,city,county,st,t:Date.now()-min*M,remark:remark||''});
  const REPORTS=[REP('snow','Snow','#93C5FD','14.3','in','heavy snow','Winterset','Madison','IA',95),REP('snow','Snow','#93C5FD','11','in','snow','Mason City','Cerro Gordo','IA',130,'Storm total so far, measured on a board cleared at noon.'),REP('snow','Snow','#93C5FD','9.5','in','snow','Albert Lea','Freeborn','MN',40),
    REP('wind','Wind','#FBBF24','61','mph','non-tstm wnd gst','Worthington','Nobles','MN',25,'Semi blown over on Interstate 90 near mile marker 43; no injuries.'),REP('wind','Wind','#FBBF24','58','mph','non-tstm wnd gst','Spencer','Clay','IA',70),REP('ice','Ice','#F0ABFC','0.25','in','freezing rain','La Crosse','La Crosse','WI',200)];
  /* nat(storms, { cities: { key: rows }, reports: { key: rows } }): storms are [key, name, kind, counties under warnings] */
  window.nat=(list,o={})=>{
    const storms=list.map((s,i)=>({key:s[0],name:s[1],kind:s[2],warn:s[3],score:1000-i*100,region:s[4]||'Iowa, Michigan, Minnesota, South Dakota and 4 more states',b:[-104,25,-66,49],la:43,lo:-92}));
    STORMZ.tv={fam:{},famWord:{winter:'Snow and ice',flood:'Flooding',severe:'Severe storms'},storms:async()=>storms,zone:async()=>({}),
      map:stage=>{ stage.innerHTML='<svg class="regmap-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 640" role="img" aria-label="made up"><rect width="1000" height="640" fill="#13283f"/></svg>'; },
      facts:s=>({warn:s.warn,watch:10,adv:34,states:8,warns:s.warn?(s.kind==='flood'?[['Flood Warning',68],['Flash Flood Warning',35]]:[['Winter Storm Warning',118],['Blizzard Warning',20]]):[],others:[['Winter Weather Advisory',34]],
        low:{p:987,where:'50 miles N of Madison, WI',motion:'moving northeast at 30 mph',valid:Date.now()-3*H},gust:{mph:58,name:'Mason City Muni, IA',t:Date.now()-20*M},report:{mag:'14.3',unit:'in',what:'Snow',city:'Winterset',st:'IA',t:Date.now()-2*H},end:Date.now()+30*H}),
      cities:s=>(o.cities&&o.cities[s.key])||(s.kind==='flood'?FLOOD:WINTER),
      reports:s=>(o.reports&&o.reports[s.key])||{rows:REPORTS,counts:{snow:33,wind:20,ice:4,other:7},total:64},
      home:s=>s.key==='B'?{in:true,ev:'Winter Weather Advisory'}:{in:false,mi:97,dir:'NW'}};
    const N=TVM._nat._N; N.storms=storms; N.at=Date.now(); N.err=''; N.segs={}; N.warm={};
    TVM._CFG.seg=''; TVM._S.cycle=0; return TVM._rundown().map(x=>x.id);
  };
  window.natShow=id=>{ const s=TVM._nat.seg(id), d=document.createElement('div'), r=document.createElement('div'); return s?s.show(d,r):null; };
}
const THREE=`[['A','Signficant Pre-Christmas Winter Storm','flood',150,'Georgia, New York, Tennessee, Pennsylvania and 19 more states'],['B','Winter storm, Iowa and Michigan','winter',120],['C','West Coast Precipitation and Snowfall','winter',69,'California, Washington, Oregon, Idaho and 2 more states']]`;
async function national(browser,base) {
  const p=await browser.newPage({viewport:{width:1180,height:820},serviceWorkers:'block'}), errors=[]; p.on('pageerror',e=>errors.push(e.message));
  try {
    await p.route('**/*',r=>{ const u=new URL(r.request().url()); return u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)?r.continue():r.abort(); });
    await p.goto(base+'/',{waitUntil:'domcontentloaded'}); await p.evaluate(setupTV); await p.evaluate(fixture);
    await p.evaluate(()=>{ TVM._S.alerts=[]; TVM._EX.spc=[]; TVM._CFG.evt=null; TVM._EVT.dirty=true; TVM._CFG.seg=''; TVM._S.paused=true; });
    const tap=async sel=>{ await p.evaluate(()=>document.getElementById('tvEl').click()); await p.locator('#tvEl '+sel).click(); await p.waitForTimeout(250); };
    const state=()=>p.evaluate(()=>({mode:TVM._CFG.mode,program:document.getElementById('tvEl').dataset.program,pressed:document.querySelector('.tv-modes [aria-pressed=true]').dataset.programChoice,off:[...document.querySelectorAll('.tv-modes button')].map(b=>b.disabled),detail:document.querySelector('[data-tv="detail"]').disabled,url:new URLSearchParams(location.hash.slice(1)).get('mode'),nat:TVM._rundown().some(s=>/^nat-/.test(s.id))}));

    // 1. three channels; National by its button, kept in the address
    assert.deepEqual(await p.locator('.tv-modes button').allTextContents(),['My Weather','National','Storm','Chase','Watches','Cameras','Models']);
    await p.evaluate(`nat(${THREE})`); await tap('[data-program-choice="national"]'); await p.evaluate(`nat(${THREE})`);
    assert.deepEqual(await state(),{mode:'national',program:'national',pressed:'national',off:[false,false,false,false,false,false,false],detail:true,url:'national',nat:true});

    // 2. the rundown three storms make, and the second story's screens taking turns
    let ids=await p.evaluate(`nat(${THREE})`);
    assert.deepEqual(ids,['nat-index','nationalRadar','nat-map-A','nat-cities-A','nat-reports-A','nat-cam-A','nat-map-B','nat-cities-B','nat-cam-B','nat-map-C','nat-cam-C','nat-here','nat-travel','nat-ol-ero1','nat-ol-win11','nat-ol-610t','nat-home']);
    assert.deepEqual(await p.evaluate(()=>{ TVM._S.cycle=1; const l=TVM._rundown().map(s=>s.id); TVM._S.cycle=0; return l.slice(6,8); }),['nat-map-B','nat-reports-B']);
    assert.deepEqual(await p.evaluate(()=>[...new Set(TVM._rundown().map(s=>TVM._actOf(s.id)))]),['nation','stories','ahead','home']);
    // v3.180.0: every National screen says why it is on, and a story's screens say where the storm ranks
    { const why=await p.evaluate(()=>TVM._rundown().map(s=>[s.id,TVM._why(s)])); assert.deepEqual(why.filter(x=>!x[1]).map(x=>x[0]),[],'National screens with no reason');
      const w=Object.fromEntries(why), maps=why.filter(x=>/^nat-map-/.test(x[0])); assert.equal(maps[0][1],'The most dangerous storm in force now'); assert.match(maps[1][1],/^Second of \d storms, by danger$/);
      assert.equal(w['nat-index'],'Every storm in force, the most dangerous first'); assert.equal(w.nationalRadar,'The country’s radar, every time round'); assert.match(w['nat-home'],/^Back home: the headline for /); }
    assert.deepEqual(await p.evaluate(`nat([['S','Severe storms, Texas and Oklahoma','severe',40]])`),['nat-index','nationalRadar','nat-map-S','nat-cities-S','nat-reports-S','nat-cam-S','nat-here','nat-travel','nat-ol-d1cat','nat-ol-qpf9','nat-ol-610t','nat-home']);
    assert.deepEqual(await p.evaluate(`nat([])`),['nat-index','nationalRadar','nat-ol-d1cat','nat-ol-qpf9','nat-ol-610t','nat-home'],'a quiet country: the nation and the outlooks');
    assert.ok(await p.evaluate(()=>{ history.replaceState(null,'',location.hash+'&broadcast=1'); TVM._CFG.broadcast=true; nat([['A','x','flood',5]]); const l=TVM._rundown().map(s=>s.id); TVM._CFG.broadcast=false; return !l.includes('nat-cam-A')&&l.includes('nat-map-A'); }),'a stream leaves the cameras out');
    // every screen that speaks borrows a line the narrator already has
    assert.deepEqual(await p.evaluate(`(()=>{ nat(${THREE}); return [...new Set(TVM._rundown().map(s=>s.voice).filter(v=>v))].sort(); })()`),['cams','event','national','open','rainOdds','snowOdds']);

    // 3. home comes first: a long warning shows in its turn and the channel stays; a warning that cannot wait takes the channel
    // a new warning goes on air the way the alerts reader puts it there; when the last one ends the reader marks the program again
    const alert=(ev,o)=>p.evaluate(`(()=>{ TVM._S.alerts=${ev?`[{id:'t',event:'${ev}',status:'Actual',ends:Date.now()+6*3600000,onset:Date.now()-600000,headline:'Test',area:'Waukesha'${o||''}}]`:'[]'}; TVM._EVT.dirty=true; nat(${THREE}); TVM._S.warnShown=0; ${ev?'TVM.go(1,false,true)':'TVM._mark()'}; document.getElementById('tvEl').click(); })()`).then(()=>p.waitForTimeout(600)).then(state);
    let s=await alert('Winter Storm Warning'); assert.deepEqual([s.program,s.nat,s.off],['national',true,[false,false,false,false,false,false,false]],'a winter storm warning at home leaves National on');
    s=await alert('Severe Thunderstorm Warning'); assert.deepEqual([s.program,s.nat,s.off],['storm',false,[true,true,true,true,true,true,true]],'a severe thunderstorm warning at home takes it');
    assert.ok(await p.evaluate(()=>TVM._rundown().some(x=>x.id==='radar')));
    s=await alert(''); assert.deepEqual([s.program,s.nat,s.off],['national',true,[false,false,false,false,false,false,false]],'and it comes back when the warning ends');
    // the home recap ("Local update") does not break into this channel
    assert.notEqual(await p.evaluate(()=>{ TVM._S.paused=false; TVM._S.lastLocal=Date.now()-200000; TVM._S.prev=TVM._rundown()[2]; TVM.go(1,true); const id=TVM._S.cur.id; TVM._S.paused=true; return id; }),'update');

    // 4. the screens
    const air=async(id,sel)=>{ await p.evaluate(id=>{ TVM._CFG.seg=id; TVM._S.paused=true; document.querySelector('.tv-stage').innerHTML=''; TVM.go(0); },id); await p.waitForFunction(s=>document.querySelector('.tv-stage:not(.out) '+s),sel,{timeout:9000});
      await p.evaluate(()=>{ for (const a of document.querySelector('.tv-stage').getAnimations({subtree:true})) if (a.effect.getTiming().iterations===1) a.finish(); });
      return p.evaluate(()=>({h:document.querySelector('#tvEl .tv-h').textContent,lead:document.querySelector('#tvEl .tv-lead').textContent,sub:document.querySelector('#tvEl .tv-sub').textContent,facts:[...document.querySelectorAll('#tvEl .tv-rail .tv-fact')].map(f=>f.querySelector('.tv-k').textContent+': '+f.querySelector('.tv-v').textContent),
        head:[...document.querySelectorAll('.nat-head span')].map(x=>x.textContent),rows:[...document.querySelectorAll('.nat-row:not(.nat-head)')].map(r=>r.innerText.replace(/\s*\n\s*/g,' | '))})); };
    await p.evaluate(`nat(${THREE})`);
    let v=await air('nat-map-A','.nat-stage svg');
    assert.equal(v.h,'Significant Pre-Christmas Winter Storm','a typing slip in the summary\u2019s title is put right'); assert.equal(v.sub,'Georgia, New York, Tennessee, Pennsylvania and 19 more states');
    assert.match(v.lead,/^Flood warnings in 68 counties and flash flood warnings in 35; the last warning runs until \d+(:\d\d)? [AP]M \w+$/);
    assert.deepEqual(v.facts,['Under warnings: 150 counties','Strongest gust now: 58 mph','Top report, 24 hours: 14.3 in','From Oconomowoc: 97 mi NW'],'four facts fill the rail of a 16:9 screen; the low, which the map marks, gives way');
    v=await air('nat-map-B','.nat-stage svg'); assert.equal(v.facts.at(-1),'Oconomowoc: In it'); assert.match(v.lead,/^Winter storm warnings in 118 counties and blizzard warnings in 20; /);
    await p.evaluate(`nat([['Q','A clipper','winter',0]])`); v=await air('nat-map-Q','.nat-stage svg');
    assert.equal(v.lead,'Winter weather advisories in 34 counties','with no warning the advisories are named, and spelled'); assert.equal(v.facts[0],'Under warnings: None');
    await p.evaluate(`nat(${THREE})`);
    v=await air('nat-cities-B','.nat-board');
    assert.equal(v.lead,'Most snow in the forecast: Rochester, 6.4 in'); assert.deepEqual(v.head,['City','Now','Strongest alert','Snow','Gusts to','Water']); assert.equal(v.rows.length,5);
    assert.match(v.rows[0],/^Minneapolis \| MN \| 19° \| light snow, gusts 33 mph \| Winter Storm Warning \| until .* \| 2\.8 ?\|? ?in \| 40 ?\|? ?mph \| 0\.17 ?\|? ?in$/);
    assert.match(v.rows[1],/^Rochester \| MN \| 21° \| snow, gusts 33 mph/); assert.match(v.rows[3],/^Sioux Falls \| SD \| 18° \| overcast, gusts 33 mph/);
    v=await air('nat-cities-A','.nat-board'); assert.equal(v.lead,'Most rain in the forecast: New York City, 2.91 in'); assert.deepEqual(v.head,['City','Now','Strongest alert','Rain','Gusts to'],'half an inch of snow in one city is not a column for a flood');
    v=await air('nat-reports-A','.nat-reports'); assert.equal(v.h,'Reports so far'); assert.equal(v.lead,'64 reports in the last 24 hours: 33 snow, 20 wind and 4 ice'); assert.equal(v.rows.length,6);
    assert.match(v.rows[0],/^14\.3 ?\|? ?in \| Winterset \| Madison County, IA \| Heavy snow \| 2 h ago$/); assert.match(v.rows[3],/\| Wind gust \| Semi blown over on Interstate 90/,'a report\u2019s kind is said in words, not "Non-tstm wnd gst"');
    // the camera screen: two cameras in one town name the town once (on 23 December 2026 it said "Buffalo, NY and Buffalo, NY")
    // v3.203.0: one at a time over the whole screen (tests/check_tv_air.cjs has the rest), from the cameras the Storm Zone says have the storm in front of them
    await p.evaluate(()=>{ const c=(vid,title,town,channel)=>({c:{src:'yt',id:vid,vid,title,town,lat:43,lon:-92,channel},ev:'Lake Effect Snow Warning',end:Date.now()+36e5*9,ob:{tf:30,wx:'SN',cover:'OVC',mph:31,gust:51,t:Date.now()}});
      window.CAM2=[c('aaaaaaaaaaa','Buffalo from the roof','Buffalo, NY','BTPM'),c('bbbbbbbbbbb','Theatre District','Buffalo, NY','WIVB')]; STORMZ.tv.cams=async()=>CAM2; TVM._nat._N.cam={}; TVM._S.preps={}; });
    v=await air('nat-cam-A','.tv-cam1'); assert.equal(v.h,'Live from the storm'); assert.equal(v.lead,'Buffalo, NY'); assert.equal(await p.locator('#tvEl .tv-stage iframe').count(),1);
    await p.evaluate(()=>{ CAM2=CAM2.map((x,i)=>i?{...x,c:{...x.c,town:'Rochester, NY'}}:x); TVM._nat._N.cam={}; TVM._nat._N.camRot=0; TVM._S.preps={}; });
    v=await air('nat-cam-A','.tv-cam1'); assert.equal(v.lead,'Buffalo, NY and Rochester, NY');
    // a screen with nothing to show steps aside
    assert.deepEqual(await p.evaluate(`(()=>{ nat([['A','One town','winter',4]],{cities:{A:[]},reports:{A:{rows:[],counts:{},total:0}}}); return [natShow('nat-cities-A'),natShow('nat-reports-A'),natShow('nat-map-Z')]; })()`),[false,false,false]);

    // the nation's own screen: a list of storms that did not load is not called a quiet country
    const index=async(err,list,storms)=>{ await p.evaluate(([err,list])=>{ USNOW.mini=async()=>({W:1000,H:640,V:{proj:()=>[500,320]},landD:'M0 0H1000V640H0Z',sfc:null,radar:null}); EVENTS.load=async()=>list; EVENTS.list=()=>list; EVENTS.err=()=>err; },[err,list||[]]); await p.evaluate(`nat(${storms||'[]'})`); const v=await air('nat-index','.tv-us');
      return [v.lead,await p.evaluate(()=>{ const q=document.querySelector('#tvEl .tv-rail .tv-quiet'); return q?q.textContent:[...document.querySelectorAll('#tvEl .tv-rail .tv-ev b')].map(b=>b.textContent).join(' / '); })]; };
    assert.deepEqual(await index(''),['A quiet map across the country','No warnings or major storms in the country right now.']);
    assert.deepEqual(await index('The warnings and the Storm Zone did not answer.'),['The country\u2019s warnings could not be read just now','The warnings and the Storm Zone did not answer. The radar and the fronts are as the map shows them.']);
    // a warning in force is said first, then the storm the channel goes to next; four stories fit the rail
    const EV=[{live:true,top:true,name:'Tornado warning near Jacksonville',sub:'1 tornado warning',col:'#FF2D2D'},{name:'Signficant Pre-Christmas Winter Storm',sub:'Flood Warning (67 counties)'},{name:'Winter storm, Iowa and Michigan',sub:''},{name:'West Coast Precipitation and Snowfall',sub:''},{name:'Severe storms near Albany',sub:'',live:true}];
    assert.deepEqual(await index('',EV,THREE),['Tornado warning near Jacksonville right now; the biggest storm: Significant Pre-Christmas Winter Storm','Tornado warning near Jacksonville / Significant Pre-Christmas Winter Storm / Winter storm, Iowa and Michigan / West Coast Precipitation and Snowfall']);
    assert.equal((await index('',EV.slice(1),THREE))[0],'4 weather stories across the country; the biggest: Significant Pre-Christmas Winter Storm');

    // 4b. the rundown keeps its place when a storm is renamed between two screens, and starts at the top on coming back from a warning at home
    const step=async want=>{ await p.evaluate(()=>{ TVM._CFG.seg=''; TVM._S.paused=true; TVM.go(1); }); await p.waitForFunction(id=>TVM._S.cur&&TVM._S.cur.id===id&&TVM._S.dur>0,want,{timeout:9000}).catch(async()=>{ throw new Error('expected '+want+' on air, found '+await p.evaluate(()=>TVM._S.cur&&TVM._S.cur.id)); }); };
    await p.evaluate(`(()=>{ nat(${THREE}); const l=TVM._rundown(); TVM._S.i=3; TVM._S.prev=l[3]; TVM._S.since=0; })()`);
    await p.evaluate(`nat(${THREE}.map((s,i)=>i?s:['A2'].concat(s.slice(1))))`); await step('nat-reports-A2');
    await p.evaluate(`(()=>{ TVM._S.alerts=[{id:'t',event:'Severe Thunderstorm Warning',status:'Actual',ends:Date.now()+3600000,onset:Date.now()-600000,headline:'Test',area:'Waukesha'}]; TVM._EVT.dirty=true; const l=TVM._rundown(); TVM._S.i=2; TVM._S.prev=l.find(x=>x.id==='radar')||l[2]; TVM._S.alerts=[]; TVM._EVT.dirty=true; nat(${THREE}); TVM._S.since=0; })()`);
    await step('nat-index');

    // 5. the boards fit
    await p.evaluate(`nat(${THREE})`);
    // the nation's own screen with four stories as long as they come: its heading and its stamp stay on
    await p.evaluate(()=>{ const L=[['Tornado warning near Jacksonville','1 tornado warning · 1 severe thunderstorm warning'],['Significant Pre-Christmas Winter Storm','Tornado Warning (2 counties) · Flash Flood Warning (44 counties) · Lake Effect Snow Warning (6 counties)'],['West Coast Precipitation and Snowfall','Blizzard Warning (2 counties) · Winter Storm Warning (40 counties) · High Wind Warning (23 counties)'],['Severe storms near Albany and Schenectady','1 severe thunderstorm warning · 15 flash flood warnings'],['A fifth','x']].map((x,i)=>({name:x[0],sub:x[1],col:'#f00',live:!i}));
      EVENTS.load=async()=>L; EVENTS.list=()=>L; USNOW.mini=async()=>({W:1000,H:640,V:{proj:()=>[500,320]},landD:'M0 0H1000V640H0Z',sfc:{valid:Date.now()-3*3600000,fronts:[],highs:[],lows:[]},radar:{t:Date.now()-600000}}); });
    for (const [id,sel] of [['nat-index','.tv-us'],['nat-map-B','.nat-stage svg'],['nat-cities-B','.nat-board'],['nat-reports-A','.nat-reports']]) { await air(id,sel);
      if (id==='nat-index') assert.deepEqual(await p.evaluate(()=>[document.querySelectorAll('#tvEl .tv-rail .tv-ev').length,document.querySelector('#tvEl .tv-rail .tv-ev:nth-of-type(2) span').textContent,/^Radar \d/.test(document.querySelector('#tvEl .tv-rail .tv-stamp').textContent)]),[4,'Tornado Warning (2 counties) · Flash Flood Warning (44 counties)',true]);
      for (const [width,height] of [[1180,820],[1920,1080],[1024,768],[820,1180],[390,844]]) { await p.setViewportSize({width,height}); await p.waitForTimeout(200);
        if (process.env.TV_SHOTS) { await p.waitForTimeout(500); await p.screenshot({path:process.env.TV_SHOTS+'/'+id+'-'+width+'.png'}); }
        assert.deepEqual(await p.evaluate(()=>{ const s=document.querySelector('.tv-stage').getBoundingClientRect(), m=document.querySelector('.tv-main').getBoundingClientRect(); return [...document.querySelectorAll('.nat-map,.nat-board,.nat-row,.nat-city b,.nat-num,.nat-alert b,.nat-what b,.tv-rail .tv-fact,.tv-stage .tv-stamp,.tv-rail .tv-stamp,.tv-rail .tv-rail-h,.tv-rail .tv-ev')].filter(e=>{ const r=e.getBoundingClientRect(); if(!r.width||!r.height) return false; const box=e.closest('.tv-rail')?m:s; return r.left<box.left-3||r.right>box.right+3||r.top<box.top-3||r.bottom>box.bottom+3||(/nat-(num|city|alert|what)/.test(e.parentNode.className+e.className)&&e.tagName==='B'&&e.scrollWidth>e.clientWidth+3&&getComputedStyle(e).textOverflow!=='ellipsis'); }).map(e=>(e.className||e.tagName)+' '+e.textContent.slice(0,30)); }),[],id+' '+width+'x'+height); }
      await p.setViewportSize({width:1180,height:820}); }

    // 6. back to My Weather by its button, as it was left
    await p.evaluate(()=>{ TVM._CFG.seg=''; }); await tap('[data-program-choice="local"]'); s=await state(); assert.deepEqual([s.mode,s.pressed,s.nat,s.url],['local','local',false,'local']);
    assert.deepEqual(errors,[]);
    console.log('PASS National: three channels, the rundown the day\u2019s storms make, a quiet country, what a warning at home does, the story map, the cities and the reports, at five screen sizes');
  } finally { await p.close(); }
}
module.exports={fixture,THREE};
if (require.main===module) (async()=>{ const b=await launch(false); try { await national(b,process.argv[2]); } finally { await b.close(); } })().catch(e=>{console.error(e);process.exitCode=1;});
