'use strict';
// Terminal TV's music under the rule an iPad keeps: every <audio> has to be started once by a finger before a script may start it. (WebKit's
// MediaElementSession: a play() outside a gesture is refused, element by element.) Until v3.214.1 the second song was put on a player no
// finger had touched, so the music stopped after one song, and a tap did not bring it back. Made-up songs of a few seconds, no network.
const assert=require('node:assert/strict');
const {launch}=require('./lib.cjs');
const {setupTV}=require('./check_tv.cjs');
const wav=secs=>{ const n=8000*secs, b=Buffer.alloc(44+n*2); b.write('RIFF',0); b.writeUInt32LE(36+n*2,4); b.write('WAVEfmt ',8); b.writeUInt32LE(16,16); b.writeUInt16LE(1,20); b.writeUInt16LE(1,22); b.writeUInt32LE(8000,24); b.writeUInt32LE(16000,28); b.writeUInt16LE(2,32); b.writeUInt16LE(16,34); b.write('data',36); b.writeUInt32LE(n*2,40);
  for(let i=0;i<n;i++) b.writeInt16LE(Math.round(3000*Math.sin(i/8000*2*Math.PI*220)),44+i*2); return b; };
/* rule 'each': as WebKit. rule 'one': the second player is never let through, whatever is done (the worst case the player must still get past). */
function ipad(rule) {
  let g=false, first=null; localStorage.setItem('tv_music','1'); localStorage.setItem('tv_voice','0'); window.LOG=[]; window.REFUSED=0;
  ['pointerup','touchend','click','keydown'].forEach(t=>window.addEventListener(t,()=>{ g=true; setTimeout(()=>{ g=false; },0); },true));
  const M=HTMLMediaElement.prototype, go=M.play;
  M.play=function(){ if (!(this instanceof HTMLAudioElement)) return go.call(this);
    if (g&&!(rule==='one'&&first&&first!==this)) { first=first||this; this.ok=true; }
    if (!this.ok&&!this.muted) { window.REFUSED++; return Promise.reject(new DOMException('not from a gesture','NotAllowedError')); }
    if (!this.muted&&this.paused) window.LOG.push(new URL(this.src).pathname); return go.call(this); };
  const A=AudioContext.prototype, re=A.resume, st=Object.getOwnPropertyDescriptor(BaseAudioContext.prototype,'state').get;
  A.resume=function(){ if (!g) return Promise.reject(new DOMException('not from a gesture','NotAllowedError')); this.ok=true; return re.call(this); };
  Object.defineProperty(A,'state',{configurable:true,get(){ return this.ok?st.call(this):'suspended'; }});
}
async function run(browser,base,rule) {
  const c=await browser.newContext({viewport:{width:1180,height:820},hasTouch:true,serviceWorkers:'block'}), p=await c.newPage(), errors=[]; p.on('pageerror',e=>errors.push(e.message));
  try {
    await p.addInitScript(ipad,rule);
    await p.route('**/*',r=>{ const u=new URL(r.request().url());
      if (/^\/music\//.test(u.pathname)) return r.fulfill({contentType:'audio/wav',body:wav(8)});
      return u.origin===new URL(base).origin&&!/^\/(p|api)\//.test(u.pathname)?r.continue():r.abort(); });
    await p.goto(base+'/',{waitUntil:'domcontentloaded'}); await p.evaluate(setupTV);
    await p.evaluate(()=>{ const M=TVM._music._M; TVM._S.alerts=[]; if (!M.on) M.on=true; TVM._music.start(false); }); await p.waitForTimeout(300);
    const heard=()=>p.evaluate(()=>TVM._music._M.els.filter(a=>!a.paused&&!a.muted&&!a.ended).length), log=()=>p.evaluate(()=>LOG);
    assert.equal(await heard(),0,'silent before a tap');
    await p.touchscreen.tap(500,480); await p.waitForFunction(()=>LOG.length===1,null,{timeout:4000}); assert.equal(await heard(),1,'one tap, one song: the other player is made ready without a sound');
    // three changes of song with no second tap
    await p.waitForFunction(()=>LOG.length>=4,null,{timeout:32000}).catch(()=>{}); const l=await log(), n=new Set(l);
    assert.ok(l.length>=4,'the songs go round by themselves (rule '+rule+'): '+l.length+' started, '+l.join(' ')); for (let i=1;i<l.length;i++) assert.notEqual(l[i],l[i-1],'never the same song twice running: '+l.join(' '));
    assert.equal(n.size,await p.evaluate(()=>TVM._music._tracks.length),'every song is played'); assert.ok(await p.locator('.tv-tap').isHidden(),'and no tap is asked for');
    if (rule==='each') assert.equal(await p.evaluate(()=>REFUSED),1,'nothing refused after the tap');
    // the system stops the music (a call, another app): it comes back with the page, and with a tap
    const stop=()=>p.evaluate(()=>{ TVM._music._M.els.forEach(a=>a.pause()); }); await stop(); assert.equal(await heard(),0);
    await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(300); assert.ok(await heard()>=1,'back when the page is looked at again');
    await stop(); await p.touchscreen.tap(500,480); await p.waitForTimeout(300); assert.ok(await heard()>=1,'back with a tap');
    // off is off, and a tap elsewhere does not undo it
    await p.evaluate(()=>TVM._music.toggle()); await p.touchscreen.tap(500,480); await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(300); assert.equal(await heard(),0,'Music off stays off');
    // a warning silences it; neither a tap nor coming back does otherwise until it is over
    await p.evaluate(()=>TVM._music.toggle()); await p.evaluate(()=>{ TVM._S.alerts=[{id:'t',event:'Tornado Warning',status:'Actual',onset:Date.now()-1e5,ends:Date.now()+1e6,area:'x'}]; TVM._crawl(); }); assert.equal(await p.evaluate(()=>TVM._music._M.ducked),true); await p.touchscreen.tap(500,480); await p.evaluate(()=>TVM._music.back()); await p.waitForTimeout(300); assert.equal(await p.evaluate(()=>TVM._music._M.ducked),true); assert.equal(await heard(),0,'silent under a warning');
    await p.evaluate(()=>{ TVM._S.alerts=[]; TVM._crawl(); }); await p.waitForTimeout(300); assert.ok(await heard()>=1,'and back after it');
    assert.deepEqual(errors,[]);
  } finally { await c.close(); }
}
(async()=>{
  const browser=await launch(false);
  try { await run(browser,process.argv[2],'each'); console.log('PASS after one tap of a finger the songs change by themselves, every one of them'); await run(browser,process.argv[2],'one'); console.log('PASS and still do when the second player is refused'); } finally { await browser.close(); }
})().catch(e=>{ console.error(e); process.exitCode=1; });
