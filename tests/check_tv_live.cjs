'use strict';
/* My Weather follows the weather (v3.177.0), on made-up evenings.
   The fault it comes from: at Oconomowoc at 5:35 PM on 23 December 2026 a cold front was 50 miles west. It was 51° with drizzle, headed for
   the 20s by morning on wet roads. Terminal TV opened with "Rain now, until about 8 AM tomorrow" (the chance of rain was 8% by 8 PM), said
   "This afternoon" 73 minutes after sunset, said "Rain from about 7:15 PM" under a report of drizzle, gave 0.7 in of snow on one screen and
   0.3 on the next, and showed the map with the front on it after the week ahead.
   What is checked: the opening and its line under it; the rundown (the front, the temperatures either side of it and the fall, straight
   after the radar); the same evening two hours on, when half an inch of snow in the forecast took the opening from the fall (v3.177.1); a clear evening's cooling is not called a fall; what the station has done (a turn of the wind, when rain began or
   stopped, with a flickering report); the next-six-hours line under a report of rain; the time of day by the sun; the forecast office's
   own total for a map's window; the two channels and the detail switch; and that the new lines fit at five screen sizes. */
const assert=require('node:assert/strict');
const {launch}=require('./lib.cjs');
const {setupTV}=require('./check_tv.cjs');
function fixture() {
  const H=3600000, M=60000, real=Date.now;
  /* live(at, hour => ({ T, pop, sf, w, dir }), { obs: { tempF, desc, age }, rows: [[minutes ago, °F, wind from, mph, weather]], blocks: { qpf, snow: [[from hour, hours, mm]] },
     sunset: hour of the day, alerts, mode }): the weather as it stands `at` hours after midnight, Central, on Wednesday 23 December 2026 */
  window.live=(at,f,o={})=>{
    const base=Date.UTC(2026,11,23,6,0)+at*H, off=base-real(); Date.now=()=>real()+off;
    if (!o.keep) TVM._STORY.drop();   // v3.180.0: each call is an evening of its own unless it says it carries on from the last (keep)
    TVM._S.tick=o.tick||[];   // v3.181.0: and has no towns upstream unless it names them (the region's real reports would bring "Upstream" into the rundown on the days they are colder to the west)
    const now=Date.now(), zero=Math.floor(now/H)*H, iso=t=>new Date(t).toISOString(), h0=Math.floor(at);
    window._hourlyPeriods=Array.from({length:60},(_,i)=>{ const t=zero+i*H, x=f((h0+i)%24,i); return {startTime:iso(t),endTime:iso(t+H),temperature:x.T,temperatureUnit:'F',windSpeed:(x.w||8)+' mph',windDirection:x.dir||'SW',probabilityOfPrecipitation:{value:x.pop||0},relativeHumidity:{value:60},shortForecast:x.sf||'Cloudy',isDaytime:(h0+i)%24>=7&&(h0+i)%24<17}; });
    const ser=a=>({uom:'wmoUnit:mm',values:(a||[]).map(b=>({validTime:iso(zero+b[0]*H)+'/PT'+b[1]+'H',value:b[2]}))}), B=o.blocks||{};
    TVM._EX.grid={at:now-(o.gridAge||0)*M,upd:now-14*M,wx:null,snow:ser(B.snow),ice:ser(B.ice),qpf:ser(B.qpf)}; TVM._EX.spc=o.spc||[]; TVM._CFG.evt=null; TVM._CFG.seg=''; TVM._CFG.mode=o.mode||'local';
    TVM._EVT.dirty=true; TVM._S.alerts=o.alerts||[]; TVM._S.cycle=0;
    const ob=o.obs||{}; window.__fp0=window.__fp0||{...window.forecastPeriods[0]}; Object.assign(window.forecastPeriods[0],window.__fp0,o.fp0||{});
    window._nowObs={tempF:ob.tempF==null?f(h0%24,0).T:ob.tempF,desc:ob.desc||'Cloudy',wind:'SW 8 mph',feels:null,x:{station:'Watertown (KRYV)',obsT:now-(ob.age==null?20:ob.age)*M,pressure:29.18,vis:10,rh:90,dewF:40}};
    window.__rows=(o.rows||[]).map(r=>({properties:{timestamp:iso(now-r[0]*M),temperature:{value:(r[1]-32)*5/9},windDirection:{value:r[2]==null?null:r[2]},windSpeed:{value:r[3]==null?null:r[3]/0.621371},windGust:{value:r[5]==null?null:r[5]/0.621371},barometricPressure:{value:98800},textDescription:r[4]||'Cloudy'}}));
    NOWX.rows=()=>window.__rows;
    window._solarToday={sunrise:new Date(Date.UTC(2026,11,23,13,23)),sunset:new Date(Date.UTC(2026,11,23,6,0)+(o.sunset==null?16.37:o.sunset)*H)}; window.climateNormals=null;
    const s=TVM._story(), e=TVM._event(), L=TVM._live;
    return {h:s.h,note:s.note,ids:TVM._rundown().map(x=>x.id),line:e?TVM._evLine(e):'',phase:e&&e.phase,kind:e&&e.kind,trend:L.trend(),words:L.words(L.trend()),since:L.since(L.trend()),crash:!!L.crash(),zero};
  };
}
/* the evening of 23 December: the hour-by-hour forecast as it stood, with the slight chances between the rain and the snow showers that let
   the rain's six-hour total be shared into dry hours */
const EVENING=`(h,i)=>({T:[51,48,45,40,36,32,30,29,28,27,26,25,24,23,22,22,21,21,21,21,22,22,23,23,22][i]??20,pop:[92,88,39,8,8,11,11,23,30,35,45,41,35,30,24,10][i]??5,
  sf:i<2?'Light Rain':i===2?'Chance Light Rain':i<7?'Slight Chance Rain Showers':i===7?'Slight Chance Snow Showers':i<14?'Chance Snow Showers':'Cloudy',dir:i<2?'SW':'W',w:i<2?10:18})`;
const BLOCKS=`{qpf:[[-5,6,5.1],[1,6,5.8],[7,6,0.3],[13,6,0.3]],snow:[[-5,6,0],[1,6,0],[7,6,2.54],[13,6,5.08],[19,6,0],[25,6,0]]}`;
async function live(browser,base) {
  const p=await browser.newPage({viewport:{width:1180,height:820},serviceWorkers:'block'}), errors=[]; p.on('pageerror',e=>errors.push(e.message));
  try {
    await p.route('**/*',r=>{ const u=new URL(r.request().url()); return u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)?r.continue():r.abort(); });
    await p.goto(base+'/',{waitUntil:'domcontentloaded'});
    await p.evaluate(()=>{ const was=REGMAP.tvHome; REGMAP.tvHome=f=>{ window.__tvh=f; was(f); }; });
    await p.evaluate(setupTV); await p.evaluate(fixture);
    const run=(at,f,o)=>p.evaluate(`live(${at},${f},${o||'{}'})`);

    // 1. the evening itself, at 5:36 PM
    let r=await run(17.6,EVENING,`{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS}}`);
    assert.equal(r.kind,'rain'); assert.equal(r.phase,'ongoing','the fixture is the evening it is meant to be: one rain event, under way');
    assert.equal(r.h,'Sharply colder this evening: 51° now, 24° by 5 AM');
    assert.equal(r.note,'Rain ends around 8 PM. Wet roads can freeze once it falls below 32° around 10 PM. Snow showers possible after 1 AM.');
    assert.match(r.line,/^Rain now, .*ending around 8 PM tonight, then snow showers after 1 AM; /); assert.doesNotMatch(r.h+r.note+r.line,/8 AM/); assert.match(r.line,/ in of rain in all$/);
    assert.deepEqual(r.ids.slice(0,9),['open','now','radar','surface','temps','winds','visib','turn','satellite'],'the front, the temperatures either side of it and the fall come straight after the radar');
    assert.ok(r.ids.indexOf('turn')<r.ids.indexOf('forecast')&&r.ids.filter(x=>x==='surface'||x==='temps').length===2,'each once');
    assert.ok(await p.evaluate(()=>{ TVM._S.cycle=1; const a=TVM._rundown().map(s=>s.id); TVM._S.cycle=2; const b=TVM._rundown().map(s=>s.id); TVM._S.cycle=0; return ['surface','temps','turn'].every(x=>a.includes(x)&&b.includes(x)); }),'and come round every time');
    // a Marginal risk with thunder in the forecast is said first, and its screen leads the story's
    r=await run(17.6,EVENING,`{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS},spc:[{n:1,label:'MRGL',words:'Marginal risk, 1 of 5'}],fp0:{shortForecast:'Rain And Slight Chance Thunderstorms',detailedForecast:'',probabilityOfPrecipitation:{value:92}}}`);
    assert.equal(r.note,'Strong storms possible: marginal risk, 1 of 5. Rain ends around 8 PM. Wet roads can freeze once it falls below 32° around 10 PM.');
    assert.deepEqual(r.ids.slice(3,9),['storms','surface','temps','winds','visib','turn']);
    // the same rain and snow showers with no fall: the rain is said to end where its chance does, and what follows is said as what it is
    r=await run(17.6,`(h,i)=>({...(${EVENING})(h,i),T:38})`,`{obs:{tempF:38,desc:'Light Rain'},blocks:${BLOCKS}}`);
    assert.equal(r.h,'Rain until about 8 PM tonight, then snow showers after 1 AM'); assert.equal(r.crash,false); assert.ok(!r.ids.includes('turn'));
    // on More detail the story's screens lead too, and each still comes once
    r=await run(17.6,EVENING,`{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS},mode:'pro'}`);
    assert.deepEqual(r.ids.slice(0,8),['open','now','radar','surface','temps','winds','visib','turn']); assert.equal(new Set(r.ids).size,r.ids.length);

    /* v3.177.1: two hours on, at 7:37 PM. The 6:33 PM forecast had half an inch of snow in it where the 3 PM one had 0.3 in, which makes the
       event a "mix"; the opening went to "Rain now, changing to wintry mix about 9 PM, until about 10 PM tonight" over "0.14 in of water in
       all for the whole storm", with 43° falling to 22° on wet roads unsaid. Half an inch of snow showers does not outrank the fall. */
    const LATER=`(h,i)=>({T:[43,39,35,32,30,29,28,27,26,25,24,22,22,22,22,23,23,24,24,24,23,22,21,20,19][i]??18,pop:[85,75,60,23,15,15,30,35,45,41,35,30,30,10][i]??5,
      sf:i<2?'Light Rain':i===2?'Rain And Snow':i<6?'Slight Chance Snow Showers':i<13?'Chance Snow Showers':'Cloudy',dir:i<2?'SW':'W',w:i<2?16:20})`;
    r=await run(19.62,LATER,`{obs:{tempF:43,desc:'Light Rain'},blocks:{snow:[[-1,6,2.5],[5,6,10.2],[11,6,0],[17,6,0]],qpf:[[-1,6,3],[5,6,0.6],[11,6,0],[17,6,0]]}}`);
    assert.equal(r.kind,'mix'); assert.equal(r.phase,'ongoing','the fixture is the later evening: rain with half an inch of snow behind it, which is a "mix"');
    assert.equal(r.h,'Sharply colder tonight: 43° now, 22° by 6 AM');
    assert.equal(r.note,'Rain changes to a wintry mix about 9 PM and ends around 10 PM. Wet roads can freeze once it falls below 32° around 10 PM. Snow showers possible after 1 AM.');
    assert.deepEqual(r.ids.slice(0,11),['open','now','radar','event','snow','surface','temps','winds','visib','turn','satellite'],'the event keeps its screens, and the front and the fall follow them');
    // an inch and a half of snow behind the same front is a winter storm, and leads; what is falling and when it changes come forward
    r=await run(19.62,LATER,`{obs:{tempF:43,desc:'Light Rain'},blocks:{snow:[[-1,6,7.6],[5,6,30.5],[11,6,0],[17,6,0]],qpf:[[-1,6,3.5],[5,6,2.8],[11,6,0],[17,6,0]]}}`);
    assert.equal(r.kind,'mix'); assert.match(r.h,/^Rain now, changing to (a wintry mix|snow) about (9|10) PM, until about /); assert.doesNotMatch(r.h,/to wintry mix/);
    assert.deepEqual(r.ids.slice(3,7),['event','snow','phase','changeover']);

    /* v3.178.0: an hour later still, 8:45 PM: 36° with 22° to come is no longer a sharp fall, so the rain and its changeover lead again. The
       freeze on wet roads is an hour off and has to stay in the opening; it had gone with the fall's headline. */
    const NINE=`(h,i)=>({T:[36,34,32,30,29,28,27,26,25,24,23,22,22,22,23,23,24,24,24,23,22,21,20,19][i]??18,pop:[75,60,23,15,15,30,35,45,41,35,30,30,10][i]??5,
      sf:i<1?'Light Rain':i===1?'Rain And Snow':i<5?'Slight Chance Snow Showers':i<12?'Chance Snow Showers':'Cloudy',dir:'W',w:18})`, NINE_O=`{obs:{tempF:36,desc:'Light Rain'},blocks:{snow:[[-2,6,2.5],[4,6,10.2],[10,6,0],[16,6,0]],qpf:[[-2,6,3],[4,6,0.6],[10,6,0],[16,6,0]]}}`;
    r=await run(20.75,NINE,NINE_O);
    assert.equal(r.crash,false); assert.equal(r.kind,'mix');
    assert.equal(r.h,'Rain now, changing to a wintry mix about 9 PM, until about 10 PM tonight');
    assert.equal(r.note,'Wet roads can freeze once it falls below 32° around 10 PM. The National Weather Service forecast has about 0.5 inches of snow, 0.14 inches of water in all.');
    assert.match(r.line,/; about 0\.5 inches of snow, 0\.14 in of water in all$/,'v3.178.1: "in all" once (the snow map\u2019s line ended "in all in all")');
    // dry roads, or a freeze more than six hours off, and nothing is said of it
    r=await run(20.75,`(h,i)=>({...(${NINE})(h,i),T:[40,39,38,37,36,35,34,33,32,31,30,29][i]??28})`,`{obs:{tempF:40,desc:'Light Rain'},blocks:{snow:[[-2,6,2.5],[4,6,10.2],[10,6,0],[16,6,0]],qpf:[[-2,6,3],[4,6,0.6],[10,6,0],[16,6,0]]}}`);
    assert.doesNotMatch(r.note,/Wet roads/,'32° is eight hours off');

    // 2. a clear evening cools 21° and is back up tomorrow: not a fall
    r=await run(17.6,`(h)=>({T:h>=11&&h<19?75:h>=19&&h<23?64:54,sf:'Clear'})`,`{obs:{tempF:75,desc:'Clear'}}`);
    assert.equal(r.crash,false); assert.doesNotMatch(r.h,/Sharply colder/); assert.ok(!r.ids.includes('turn'));

    // 3. the front has come through: the station's own reports say so
    r=await run(19.7,`(h,i)=>({T:[42,38,34,31,29,28,27,26,25,24,24,23,22][i]??20,pop:5,dir:'W',w:16})`,
      `{obs:{tempF:42},rows:[[200,51,190,12],[140,51,190,12],[100,51,200,13],[80,50,200,12],[60,49,270,16],[40,46,280,15],[20,42,280,14]]}`);
    assert.match(r.h,/^Sharply colder tonight: 42° now, 2\d° by \d+ AM$/);
    assert.equal(r.note,'The wind turned from south to west about 6:40 PM, and it is down 8° since. Below freezing by 10 PM.');
    assert.equal(r.words,'Down 8° in the past hour');
    // a wind that only wanders is not a turn
    r=await run(19.7,`()=>({T:40})`,`{obs:{tempF:40},rows:[[100,40,190,8],[80,40,230,7],[60,40,180,9],[40,40,220,8],[20,40,200,8]]}`);
    assert.equal(r.trend.shift,undefined); assert.equal(r.words,'Holding steady');

    // 4. when the rain began, and when it stopped; a report that flickers is not a start
    r=await run(17.6,`()=>({T:45,pop:80,sf:'Rain'})`,`{obs:{tempF:45,desc:'Light Rain'},rows:[[200,46,190,8,'Cloudy'],[130,46,190,8,'Cloudy'],[100,46,190,8,'Cloudy'],[70,45,190,8,'Cloudy'],[50,45,190,8,'Light Rain'],[30,45,190,8,'Light Rain and Fog/Mist'],[10,45,190,8,'Light Rain']]}`);
    assert.equal(r.since,'Light rain since about 4:45 PM');
    r=await run(17.6,`()=>({T:45,pop:80,sf:'Rain'})`,`{obs:{tempF:45,desc:'Light Rain'},rows:[[300,46,190,8,'Light Drizzle'],[200,46,190,8,'Light Rain'],[130,46,190,8,'Light Drizzle'],[100,46,190,8,'Light Drizzle'],[60,45,190,8,'Light Drizzle'],[40,45,190,8,'Cloudy'],[20,45,190,8,'Light Rain']]}`);
    assert.equal(r.since,'','drizzle, then "cloudy" for one report, then light rain is one wet spell that began before the reports do');
    r=await run(17.6,`()=>({T:45,pop:10})`,`{obs:{tempF:45,desc:'Cloudy'},rows:[[200,46,190,8,'Light Rain'],[130,46,190,8,'Rain'],[110,46,190,8,'Light Rain'],[90,46,190,8,'Light Rain'],[70,45,190,8,'Light Rain'],[50,45,190,8,'Cloudy'],[30,45,190,8,'Cloudy'],[10,45,190,8,'Cloudy']]}`);
    assert.equal(r.since,'Rain stopped about 4:45 PM');

    // 5. the next-six-hours line under a report of drizzle
    const six=(hx,o)=>p.evaluate(`(()=>{ live(17.6,${EVENING},${o}); NEXTPX.next6=()=>(${hx}); const d=document.createElement('div'); d.innerHTML=NOWX.next6(); return d.textContent.replace(/^Next 6 hours:\\s*/,'').split(' · ')[0]; })()`);
    const HX=`{wet:true,text:'rain from about 7:15 PM to 9:30 PM, turning to rain and snow about 8:15 PM',now:false}`;
    assert.equal(await six(HX,`{obs:{tempF:51,desc:'Light Drizzle'}}`),'Light drizzle now; rain from about 7:15 PM to 9:30 PM, turning to rain and snow about 8:15 PM');
    assert.equal(await six(HX,`{obs:{tempF:51,desc:'Cloudy'}}`),'Rain from about 7:15 PM to 9:30 PM, turning to rain and snow about 8:15 PM');
    assert.equal(await six(HX,`{obs:{tempF:51,desc:'Light Drizzle',age:80}}`),'Rain from about 7:15 PM to 9:30 PM, turning to rain and snow about 8:15 PM','a report 80 minutes old is not now');
    assert.equal(await six(`{wet:true,text:'rain until about 8 PM, then dry',now:true}`,`{obs:{tempF:51,desc:'Light Rain and Fog/Mist'}}`),'Rain until about 8 PM, then dry');
    assert.equal(await six(`{wet:false,text:''}`,`{obs:{tempF:51,desc:'Light Rain'}}`),'Light rain now, which the HRRR does not show; NWS has a 92% chance this hour');
    assert.equal(await six(`{wet:false,text:''}`,`{obs:{tempF:51,desc:'Showers in Vicinity'}}`),'Dry in the HRRR; NWS has a 92% chance this hour');
    assert.equal(await six(`null`,`{obs:{tempF:51,desc:'Light Drizzle'}}`),'Light drizzle now; rain chance up to 92% this hour');

    // 6. under an alert's name, what the alert says to expect, not the list of its zones
    r=await run(17.6,`()=>({T:40})`,`{obs:{tempF:40},alerts:[{event:'Freeze Warning',status:'Actual',ends:Date.now()+12*3600000,area:'Northwest Valley; Buckeye/Avondale; Deer Valley',desc:'* WHAT...Sub-freezing temperatures as low as 28 expected.\\n\\n* WHERE...Portions of south central Arizona.\\n\\n* WHEN...From midnight tonight to 9 AM MST Thursday.'}]}`);
    assert.match(r.h,/^Freeze Warning /); assert.equal(r.note,'Sub-freezing temperatures as low as 28 expected.');
    r=await run(17.6,EVENING,`{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS},alerts:[{event:'Wind Advisory',status:'Actual',ends:Date.now()+6*3600000,area:'Waukesha',desc:'* WHAT...West winds 20 to 30 mph with gusts up to 50 mph expected.'}]}`);
    assert.match(r.h,/^Wind Advisory /); assert.match(r.note,/^Rain now, /,'an event under way keeps the line under an alert');

    // 7. a winter storm under way brings what is falling and when it changes forward, without anyone choosing Storm
    r=await run(17.6,`(h,i)=>({T:28,pop:i<10?90:5,sf:i<10?'Snow':'Cloudy'})`,`{obs:{tempF:28,desc:'Light Snow'},blocks:{snow:[[-5,6,30],[1,6,60],[7,6,25]],qpf:[[-5,6,2],[1,6,5],[7,6,2]]}}`);
    assert.equal(r.kind,'snow'); assert.ok(r.ids.includes('phase')&&r.ids.indexOf('phase')<r.ids.indexOf('hourly')&&r.ids.indexOf('changeover')<r.ids.indexOf('hourly'));
    assert.match(r.h,/^Snow now, until about 3 AM tonight$/); assert.doesNotMatch(r.note,/Wet roads/,'already below freezing');

    // 8. the time of day goes by the sun
    const title=async(at,sunset)=>{ await p.evaluate(`live(${at},()=>({T:40}),{obs:{tempF:40},sunset:${sunset}}); TVM._CFG.seg='open'; TVM._S.paused=true; document.querySelector('.tv-stage').innerHTML=''; TVM.go(0)`); await p.waitForFunction(()=>document.querySelector('.tv-stage:not(.out) .tv-open'),null,{timeout:9000}); return p.locator('#tvEl .tv-h').textContent(); };
    assert.equal(await title(17.6,16.37),'This evening in Oconomowoc'); assert.equal(await title(16.6,16.37),'This afternoon in Oconomowoc','14 minutes after sunset is still the afternoon');
    assert.equal(await title(17.6,20.5),'This afternoon in Oconomowoc'); assert.equal(await title(18.2,20.5),'This evening in Oconomowoc');

    // 9. one figure for the place: the forecast office's total for a map's window, only when its grid is fresh and covers the window
    const own=(o,a,b)=>p.evaluate(`(()=>{ const r=live(17.6,${EVENING},${o}), H=3600000; const v=window.__tvh('sn',r.zero+${a}*H,r.zero+${b}*H); return v==null?null:Math.round(v*100)/100; })()`);
    assert.equal(await own(`{blocks:${BLOCKS}}`,1,25),0.3); assert.equal(await own(`{blocks:${BLOCKS}}`,1,49),null,'the grid stops short of the window');
    assert.equal(await own(`{blocks:${BLOCKS},gridAge:50}`,1,25),null,'a grid read 50 minutes ago');
    assert.equal(await p.evaluate(()=>typeof REGMAP.tvPcp),'function');

    // 10. the channels: My Weather with More detail in the controls, and Storm (National has its own check)
    await p.evaluate(`live(17.6,${EVENING},{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS}}); TVM._S.paused=false; TVM.go(0)`);
    assert.deepEqual(await p.locator('.tv-modes button').allTextContents(),['My Weather','National','Local Cams','Models']);
    const pressed=()=>p.evaluate(()=>[TVM._CFG.mode,document.querySelector('.tv-modes [aria-pressed=true]').dataset.programChoice,document.querySelector('[data-tv="detail"]').textContent,document.querySelector('[data-tv="detail"]').getAttribute('aria-pressed')]);
    const tap=async sel=>{ await p.evaluate(()=>document.getElementById('tvEl').click()); await p.locator('#tvEl '+sel).click(); await p.waitForTimeout(250); };
    assert.deepEqual(await pressed(),['local','local','More detail','false']);
    await tap('[data-tv="detail"]'); assert.deepEqual(await pressed(),['pro','local','Less detail','true']);
    await p.evaluate(()=>TVM._tune('storm')); assert.equal((await pressed())[0],'storm'); assert.equal((await pressed())[1],'storm','a link to Storm brings its button with it'); assert.equal(await p.locator('[data-tv="detail"]').isDisabled(),true);
    await tap('[data-program-choice="local"]'); assert.deepEqual(await pressed(),['pro','local','Less detail','true'],'My Weather comes back from Storm with the detail it had');
    await tap('[data-tv="detail"]'); assert.deepEqual(await pressed(),['local','local','More detail','false']);

    // 11. the new lines fit: the opening with its three sentences, and Right now with the trend and when the rain began
    const SIZES=[[1180,820],[1920,1080],[1024,768],[820,1180],[390,844]];
    for (const [id,sel,scene] of [['open','.tv-open',`live(17.6,${EVENING},{obs:{tempF:51,desc:'Light Drizzle'},blocks:${BLOCKS}})`],
      ['open','.tv-open',`live(19.62,${LATER},{obs:{tempF:43,desc:'Light Rain'},blocks:{snow:[[-1,6,2.5],[5,6,10.2],[11,6,0],[17,6,0]],qpf:[[-1,6,3],[5,6,0.6],[11,6,0],[17,6,0]]}})`],   // the longest line under the fall's headline (153 characters)
      ['open','.tv-open',`live(20.75,${NINE},${NINE_O})`],   // a three-line headline over two sentences
      ['now','.tv-now',`live(19.7,(h,i)=>({T:[42,38,34,31,29,28,27,26,25,24,24,23,22][i]??20,pop:5}),{obs:{tempF:42,desc:'Light Rain and Fog/Mist'},rows:[[200,51,190,12,'Cloudy'],[140,51,190,12,'Cloudy'],[100,51,200,13,'Cloudy'],[80,50,200,12,'Cloudy'],[60,49,270,16,'Light Rain'],[40,46,280,15,'Light Rain'],[20,42,280,14,'Light Rain']]})`]]) {
      await p.evaluate(scene+`; TVM._CFG.seg='${id}'; TVM._S.paused=true; document.querySelector('.tv-stage').innerHTML=''; TVM.go(0)`); await p.waitForFunction(s=>document.querySelector('.tv-stage:not(.out) '+s),sel,{timeout:9000});
      if (id==='now') { assert.equal(await p.locator('.tv-now-tr').textContent(),'Down 8° in the past hour'); assert.match(await p.locator('.tv-now-next').textContent(),/At the stationLight rain since about 6:40 PM/); }
      // measure settled content, not the entrance animation
      await p.evaluate(()=>{ for (const a of document.querySelector('.tv-stage').getAnimations({subtree:true})) if (a.effect.getTiming().iterations===1) a.finish(); });
      for (const [width,height] of SIZES) { await p.setViewportSize({width,height}); await p.waitForTimeout(200);
        if (process.env.TV_SHOTS) { await p.waitForTimeout(600); await p.screenshot({path:process.env.TV_SHOTS+'/live-'+id+'-'+width+'.png'}); }
        assert.deepEqual(await p.evaluate(()=>{ const s=document.querySelector('.tv-stage').getBoundingClientRect(); return [...document.querySelectorAll('.tv-story,.tv-open-note,.tv-open-pt,.tv-now-d,.tv-now-tr,.tv-now-grid,.tv-now-next,.tv-now-next p')].filter(e=>{ const r=e.getBoundingClientRect(); return r.width&&(r.left<s.left-3||r.right>s.right+3||r.top<s.top-3||r.bottom>s.bottom+3||e.scrollWidth>e.clientWidth+3||e.scrollHeight>e.clientHeight+4); }).map(e=>e.className+' '+e.textContent.slice(0,40)); }),[],id+' '+width+'x'+height); }
      await p.setViewportSize({width:1180,height:820});
    }
    assert.deepEqual(errors,[]);
    console.log('PASS My Weather: the opening and its rundown on the evening of 23 December, a clear evening, a front seen passing, when rain began, the next-six-hours line, the time of day, one snow figure, two channels with More detail, at five screen sizes');
  } finally { await p.close(); }
}
module.exports={fixture,EVENING,BLOCKS};
if (require.main===module) (async()=>{ const b=await launch(false); try { await live(b,process.argv[2]); } finally { await b.close(); } })().catch(e=>{console.error(e);process.exitCode=1;});
