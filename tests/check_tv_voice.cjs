'use strict';
// Terminal TV's narrator, on made-up recordings: it speaks only when a recording's words are the words the screen would say now.
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const {launch}=require('./lib.cjs');
const {setupTV}=require('./check_tv.cjs');
const wav=secs=>{ const n=8000*secs, b=Buffer.alloc(44+n*2); b.write('RIFF',0); b.writeUInt32LE(36+n*2,4); b.write('WAVEfmt ',8); b.writeUInt32LE(16,16); b.writeUInt16LE(1,20); b.writeUInt16LE(1,22); b.writeUInt32LE(8000,24); b.writeUInt32LE(16000,28); b.writeUInt16LE(2,32); b.writeUInt16LE(16,34); b.write('data',36); b.writeUInt32LE(n*2,40);
  for(let i=0;i<n;i++) b.writeInt16LE(Math.round(3000*Math.sin(i/8000*2*Math.PI*220)),44+i*2); return b; };
async function voice(browser,base) {
  const p=await browser.newPage({viewport:{width:1180,height:820},serviceWorkers:'block'}), errors=[], asked=[]; let clips={};
  p.on('pageerror',e=>errors.push(e.message));
  try {
    await p.route('**/*',r=>{ const u=new URL(r.request().url());
      if (u.pathname==='/api/voice/voice.json') { asked.push('list'); return r.fulfill({contentType:'application/json',body:JSON.stringify({v:1,clips})}); }
      if (/^\/api\/voice\/[0-9a-f]{16}\.mp3$/.test(u.pathname)) { asked.push(u.pathname.slice(11,27)); return r.fulfill({contentType:'audio/wav',body:wav(26)}); }
      return u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)?r.continue():r.abort(); });
    await p.goto(base+'/',{waitUntil:'domcontentloaded'}); await p.evaluate(setupTV);
    const L=await p.evaluate(()=>{ TVM._S.alerts=[]; TVM._CFG.seg=''; const v=TVM._voice; return {list:['open','forecast','event','now','radar'].map(id=>({id,t:v.script(id),k:v.key(v.script(id))})),
      deg:[-14,-1,5,14,31,35,38,71,101].map(v.say.deg).join('|'), sky:['Slight Chance Snow Showers then Mostly Cloudy','Chance T-storms','Rain Likely And Patchy Fog','Sunny'].map(v.say.sky).join('|'), rain:[.04,.15,.25,.36,.5,1,1.3,1.6,2.59].map(v.say.rain).join('|'), snow:[.05,.5,1,4,5.9].map(v.say.snow).join('|')}; });
    assert.equal(L.deg,'near 15 below zero|near zero|in the single digits|in the teens|in the lower 30s|in the middle 30s|in the upper 30s|in the lower 70s|near 100');
    assert.equal(L.sky,'a slight chance of snow showers, then mostly cloudy|a chance of thunderstorms|rain likely and patchy fog|sunny');
    assert.equal(L.rain,'less than a tenth of an inch|a tenth or two of an inch|about a quarter of an inch|about a third of an inch|about half an inch|about an inch|about one and a quarter inches|about one and a half inches|about two and a half inches');
    assert.equal(L.snow,'a dusting at most|less than an inch|about an inch|3 to 5 inches|5 to 7 inches');
    assert.match(L.list[0].t,/^Here is your local forecast\. Snow this morning, around 6 inches\. Today, /,'v3.183.0: the story\'s headline is said before the forecast'); assert.match(L.list[1].t,/^The week ahead\. .+ The warmest day is .+ The coldest night is /); assert.equal(L.list[3].t+L.list[4].t,'','an observation and a radar are never recorded');
    for (const l of L.list) assert.ok(!/undefined|null|NaN|°|″|\bin of\b/.test(l.t),l.t);
    clips={[L.list[1].k]:{id:'forecast',d:26,t:L.list[1].t}};
    // no touch yet: the browser would refuse sound, so nothing is asked of it and the screen keeps its own length
    await p.evaluate(async()=>{ await TVM._voice.V.load(); TVM._CFG.seg='forecast'; TVM.go(0); }); await p.waitForFunction(()=>TVM._S.cur?.id==='forecast'&&TVM._S.dur>0);
    assert.equal(await p.evaluate(()=>TVM._S.dur),16000); assert.ok(!(await p.locator('[data-tv="voice"]').evaluate(b=>b.classList.contains('hidden'))));
    await p.mouse.click(400,400); await p.waitForTimeout(500);
    const play=seg=>p.evaluate(async seg=>{ const S=TVM._S; S.paused=false; TVM._CFG.seg=seg; TVM.go(0); const t=Date.now(); while((S.cur?.id!==seg||!S.dur||Date.now()-S.at<1100)&&Date.now()-t<9000) await new Promise(r=>setTimeout(r,50)); return {dur:S.dur,on:!!TVM._voice.V._V.src&&!TVM._voice.V._V.named,named:!!TVM._voice.V._V.src&&TVM._voice.V._V.named,secs:TVM._voice.V._V.src?.buffer.duration}; },seg);
    let r=await play('forecast'); assert.ok(r.on,'its words are on file, so it is read'); assert.equal(Math.round(r.dur),28300,'the screen stays for the whole reading');
    r=await play('now'); assert.deepEqual([r.on,r.named,r.dur],[false,true,12000],'and stops with its screen; the next is named, and stays its own time');
    await play('forecast'); assert.equal(await p.evaluate(()=>{ TVM._voice.V.toggle(); return !!TVM._voice.V._V.src; }),false,'Narrator off'); await p.evaluate(()=>TVM._voice.V.toggle());
    // the forecast changes by six degrees: the old recording is not played
    r=await (await p.evaluate(()=>{ window.keep=forecastPeriods.map(x=>x.temperature); forecastPeriods.forEach(x=>{x.temperature+=11;}); }),play('forecast')); assert.deepEqual([r.on,r.named,r.dur],[false,true,16000],'words that are no longer true are not said: the screen is named instead');
    await p.evaluate(()=>forecastPeriods.forEach((x,i)=>{x.temperature=keep[i];}));
    r=await p.evaluate(async()=>{ const S=TVM._S; TVM._CFG.seg='forecast'; S.alerts=[{id:'t',event:'Tornado Warning',status:'Actual',onset:Date.now()-1e5,ends:Date.now()+1e6,area:'x'}]; TVM._crawl(); TVM.go(0); await new Promise(r=>setTimeout(r,2600)); const on=!!TVM._voice.V._V.src; S.alerts=[]; TVM._crawl(); return on; });
    assert.equal(r,false,'nothing is read during a tornado warning');
    const al=await p.evaluate(()=>{ TVM._S.alerts=[{id:'w',event:'Winter Storm Watch',status:'Actual',onset:Date.now()-1e5,ends:Date.now()+9e7,area:'x'}]; const t=TVM._voice.script('open'); TVM._S.alerts=[]; return t; }); assert.match(al,/A Winter Storm Watch is in effect until /);
    // another place: nothing is asked of the recordings kept for home, and every screen is named
    asked.length=0; await p.evaluate(async()=>{ currentLat=41.88; currentLon=-87.63; TVM._voice.V._V.at=0; await TVM._voice.V.load(); }); r=await play('forecast'); assert.deepEqual([r.on,r.named],[false,true]); assert.ok(r.secs>.5&&r.secs<2.5); r=await play('hourly'); assert.ok(r.named);
    assert.deepEqual(asked,[],'another place asks for nothing'); assert.ok(!(await p.locator('[data-tv="voice"]').evaluate(b=>b.classList.contains('hidden')))); assert.equal(await p.evaluate(()=>{ TVM._voice.V.stop(); return TVM._voice.V.why(); }),'Narrator: naming each screen.');
    assert.deepEqual(errors,[]); console.log('PASS the narrator reads its own words only, over lowered music, at the home place');
  } finally { await p.close(); }
}
/* A finger, under the rule an iPad keeps: sound may start only inside an event the browser counts as a gesture, and a finger's pointerdown is
   not one. Until v3.168.1 that was the only event TV asked on, so the narrator never spoke on an iPad and nothing said why. */
async function finger(browser,base) {
  for (const music of ['1','0']) {
    const c=await browser.newContext({viewport:{width:1180,height:820},hasTouch:true,serviceWorkers:'block'}), p=await c.newPage(), errors=[]; let clips={}, slow=0; p.on('pageerror',e=>errors.push(e.message));
    try {
      await p.addInitScript(m=>{ localStorage.setItem('tv_music',m); const A=AudioContext.prototype, go=A.resume, st=Object.getOwnPropertyDescriptor(BaseAudioContext.prototype,'state').get;
        A.resume=function(){ if (!navigator.userActivation.isActive) return Promise.reject(new DOMException('not from a gesture','NotAllowedError')); this.ok=true; return go.call(this); };
        Object.defineProperty(A,'state',{configurable:true,get(){ return this.ok?st.call(this):'suspended'; }}); },music);
      await p.route('**/*',r=>{ const u=new URL(r.request().url());
        if (u.pathname==='/api/voice/voice.json') return r.fulfill({contentType:'application/json',body:JSON.stringify({v:1,clips})});
        if (/^\/api\/voice\/[0-9a-f]{16}\.mp3$/.test(u.pathname)) return void setTimeout(()=>r.fulfill({contentType:'audio/wav',body:wav(26)}).catch(()=>{}),slow);
        return u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)?r.continue():r.abort(); });
      await p.goto(base+'/',{waitUntil:'domcontentloaded'}); await p.evaluate(setupTV);
      const l=await p.evaluate(()=>{ TVM._S.alerts=[]; const v=TVM._voice, t=v.script('forecast'); return {t,k:v.key(t)}; }); clips={[l.k]:{id:'forecast',d:26,t:l.t}};
      await p.evaluate(async()=>{ await TVM._voice.V.load(); TVM._S.paused=false; TVM._CFG.seg='forecast'; TVM.go(0); }); await p.waitForFunction(()=>TVM._S.cur?.id==='forecast'&&TVM._S.dur>0&&Date.now()-TVM._S.at>1200);
      const tap=()=>p.locator('.tv-tap'), saying=()=>p.evaluate(()=>!!TVM._voice.V._V.src);
      assert.equal(await saying(),false); assert.ok(await tap().isVisible(),'it says that sound needs a tap'); assert.equal(await tap().textContent(),'Tap for sound');
      await p.touchscreen.tap(500,480); await p.waitForFunction(()=>TVM._voice.V._V.src,null,{timeout:4000}).catch(()=>{}); assert.ok(await saying(),'one tap anywhere, and the screen that is on is read (music '+music+')');
      assert.ok(await tap().isHidden()); assert.equal(Math.round(await p.evaluate(()=>TVM._S.dur)),28300,'and stays for all of it');
      // the system takes the sound away (another app): the next tap brings it back
      await p.evaluate(()=>{ TVM._voice.V.stop(); const x=TVM._music.context(); x.ok=false; x.onstatechange(); }); assert.ok(await tap().isVisible(),'sound lost');
      await p.waitForTimeout(5200); await p.touchscreen.tap(500,480); await p.waitForTimeout(500); assert.ok(await tap().isHidden(),'and found again');
      // the button is still a button: a first tap on it is not undone by the unlocking
      await tap().waitFor({state:'hidden'}); await p.locator('[data-tv="voice"]').tap(); await p.waitForTimeout(300); assert.equal(await p.evaluate(()=>TVM._voice.V._V.on),false); assert.equal(await saying(),false);
      await p.locator('[data-tv="voice"]').tap(); await p.waitForFunction(()=>TVM._voice.V._V.src,null,{timeout:4000}); assert.ok(await p.evaluate(()=>TVM._voice.V._V.src.buffer.duration)>25,'this screen, read');
      // v3.168.2: it says what it is doing, and turning it on is always heard, even on a screen it does not read
      const says=()=>p.locator('.tv-says').textContent(), look=js=>p.evaluate(js+';TVM._voice.V.status()'); assert.equal(await says(),'Narrator: reading now.');
      await p.locator('[data-tv="voice"]').tap(); assert.equal(await says(),'The narrator is off.');
      await p.evaluate(()=>{ TVM._CFG.seg=''; const r=TVM._rundown(); TVM._S.cur=r.find(s=>s.id==='now'); TVM._S.seq++; }); await p.locator('[data-tv="voice"]').tap();
      await p.waitForFunction(()=>TVM._voice.V._V.src,null,{timeout:4000}); assert.ok(await p.evaluate(()=>TVM._voice.V._V.named&&TVM._voice.V._V.said==='now'),'it names this screen'); await p.waitForFunction(()=>!TVM._voice.V._V.src,null,{timeout:5000});
      assert.match(await says(),/^Narrator: on\. Next full reading at \u201C.*week.*\u201D\.$/i);
      await look('window._c=TVM._voice.V._V.clips;TVM._voice.V._V.clips={x:{}}'); assert.match(await says(),/^Narrator: naming each screen\. Full readings return about (6:15 AM|12:15 PM|6:15 PM)\.$/);
      await look('TVM._voice.V._V.err="a recording could not be loaded"'); assert.match(await says(),/could not be loaded\. Trying again/); await look('TVM._voice.V._V.err="";TVM._voice.V._V.clips=_c');
      // another name for the same place (a ZIP code, a nearby town) says the same words
      assert.equal(await p.evaluate(()=>{ const a=TVM._voice.script('open'), n=window.currentCity; window.currentCity='53066'; const b=TVM._voice.script('open'); window.currentCity=n; return a===b&&!/Oconomowoc|53066/.test(a); }),true);
      // a recording that comes slowly is still read, and the screen waits for it
      slow=4500; await p.evaluate(()=>{ const V=TVM._voice.V._V; V.buf={}; TVM._CFG.seg='forecast'; TVM.go(0); }); await p.waitForFunction(()=>TVM._voice.V._V.src&&TVM._voice.V._V.said==='forecast',null,{timeout:14000});
      assert.ok(await p.evaluate(()=>TVM._S.at+TVM._S.dur-Date.now())>26000,'there is time left for all of it'); slow=0;
      const box=await p.evaluate(()=>{ TVM._voice.V.status(); const r=s=>document.querySelector(s).getBoundingClientRect(), a=r('.tv-says'), m=r('.tv-modes'); return [Math.round(a.top-m.bottom),a.right<=innerWidth]; }); assert.ok(box[0]>=-1&&box[0]<20&&box[1],'under Local, Pro and Storm: '+box);
      assert.deepEqual(errors,[]);
    } finally { await c.close(); }
  }
  console.log('PASS one tap of a finger starts the narrator, with the music on or off, and brings sound back');
}
async function worker(site) {   // the address the recordings come from
  const os=require('node:os'), f=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'voice-')),'w.mjs'); fs.copyFileSync(path.join(site,'_worker.js'),f); const w=(await import('file://'+f)).default, was=global.fetch, urls=[];
  global.fetch=async u=>{ urls.push(String(u.url||u)); return /voice\.json$/.test(String(u))?new Response('{"v":1,"clips":{}}'):/a{16}/.test(String(u))?new Response('mp3'):new Response('no',{status:404}); };
  const get=n=>w.fetch(new Request('https://x.test/api/voice/'+n),{ASSETS:{fetch:()=>new Response('')}},{waitUntil(){}});
  try { const a=await get('voice.json'), b=await get('a'.repeat(16)+'.mp3'), c=await get('secrets.txt'), d=await get('b'.repeat(16)+'.mp3');
    assert.deepEqual([a.status,b.status,b.headers.get('content-type'),c.status,d.status],[200,200,'audio/mpeg',404,404]); assert.ok(urls.length===3 && urls.every(u=>u.startsWith('https://raw.githubusercontent.com/tallguy001/NWS-terminal/narration/'))); console.log('PASS the Worker hands out recordings and nothing else'); }
  finally { global.fetch=was; }
}
if (require.main===module) (async()=>{ await worker(path.join(__dirname,'..')); const b=await launch(false); try { await voice(b,process.argv[2]); await finger(b,process.argv[2]); } finally { await b.close(); } })().catch(e=>{console.error(e);process.exitCode=1;});
