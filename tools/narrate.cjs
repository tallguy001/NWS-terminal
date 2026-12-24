#!/usr/bin/env node
'use strict';
/* Terminal TV's narrator: keeps the recordings on the repository's `narration` branch in step with the home forecast.
     node tools/narrate.cjs lines <work> [--site https://nws4.pages.dev]   ask TV for its words, print the ones that still need recording
     node tools/narrate.cjs add <work> <n>=<audio address or file> ...      level each new recording, file it, rewrite voice.json
     node tools/narrate.cjs push <work>                                     put the branch online (one commit, replacing the last)
   Recording itself is done elsewhere (Higgsfield, text2speech_v2, ElevenLabs engine, preset voice "Mark"): this file holds no key and
   spends nothing. The words come from tv.js (script), so what is recorded is what TV will look for. Recordings no longer in use are
   kept for three days, since a forecast often returns to words it had before. Pushes to this branch carry [CI Skip]: it is not a build. */
const fs=require('node:fs'), path=require('node:path'), {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'), [cmd,work,...rest]=process.argv.slice(2), KEEP=72*3600000, BRANCH='narration';
if (!cmd || !work) { console.error('usage: narrate.cjs lines|add|push <work folder>'); process.exit(2); }
const W=path.resolve(work), dir=path.join(W,'branch'), git=(...a)=>execFileSync('git',['-C',dir,...a],{encoding:'utf8'}).trim();
function branch() {   // the branch as it is online, in its own small clone
  if (fs.existsSync(path.join(dir,'.git'))) return;
  fs.mkdirSync(W,{recursive:true}); const url=execFileSync('git',['-C',root,'remote','get-url','origin'],{encoding:'utf8'}).trim();
  try { execFileSync('git',['clone','-q','--depth','1','--single-branch','-b',BRANCH,url,dir],{stdio:'pipe'}); }
  catch (e) { if (!/not found in upstream|Could not find remote branch/i.test(String(e.stderr))) throw e; execFileSync('git',['init','-q','-b',BRANCH,dir]); git('remote','add','origin',url); }
}
const manifest=()=>{ try { return JSON.parse(fs.readFileSync(path.join(dir,'voice.json'),'utf8')); } catch (e) { return {v:1,clips:{}}; } };
async function lines() {
  const site=rest.includes('--site')?rest[rest.indexOf('--site')+1]:'https://nws4.pages.dev', {launch}=require(path.join(root,'tests','lib.cjs')), b=await launch(true);
  try {
    const p=await (await b.newContext({viewport:{width:1180,height:820},ignoreHTTPSErrors:true,serviceWorkers:'block'})).newPage(); let alerts=false;
    p.on('response',r=>{ if (/alerts\/active\?point=/.test(decodeURIComponent(r.url())) && r.ok()) alerts=true; });
    await p.goto(site+'/#tv&loc='+encodeURIComponent('Oconomowoc, WI')+'&mode=local&edition=day&music=0&voice=0');
    // The forecast, the grid and the alerts must all be in: words without an alert that is in force would be wrong, and are not recorded.
    await p.waitForFunction(()=>window.TVM && TVM._voice && TVM._S.loadedAt && TVM._EX.grid && window.forecastPeriods && forecastPeriods.length>10 && document.querySelector('.tv-h')?.textContent,null,{timeout:90000});
    for (let i=0;i<30 && !alerts;i++) await p.waitForTimeout(1000); if (!alerts) throw new Error('the alerts did not load, so nothing is recorded');
    await p.waitForTimeout(3000); const got=await p.evaluate(()=>({v:APP_VERSION,lines:TVM._voice.lines()})); if (!got.lines.length) throw new Error('TV has no words to read');
    branch(); const have=manifest().clips, todo=got.lines.filter(l=>!have[l.key] || !fs.existsSync(path.join(dir,l.key+'.mp3')));
    fs.writeFileSync(path.join(W,'lines.json'),JSON.stringify({at:Date.now(),version:got.v,lines:got.lines,todo},null,1));
    console.log('Terminal '+got.v+': '+got.lines.length+' screens, '+todo.length+' to record'); got.lines.forEach(l=>console.log((todo.includes(l)?'NEW  ':'have ')+l.id+' '+l.key+'\n     '+l.text));
    console.log('REQUESTS '+JSON.stringify(todo.map((l,i)=>({index:i,params:{model:'text2speech_v2',variant:'elevenlabs',voice_type:'preset',voice_id:'27c04473-84a9-4b60-a41f-c8e8458bd4f1',prompt:l.text}}))));
  } finally { await b.close(); }
}
function add() {
  branch(); const L=JSON.parse(fs.readFileSync(path.join(W,'lines.json'),'utf8')), M=manifest(), now=Date.now();
  for (const a of rest) {
    const m=/^(\d+)=(.+)$/.exec(a), l=m && L.todo[+m[1]]; if (!l) throw new Error('no line '+a);
    const raw=path.join(W,'raw-'+l.key), out=path.join(dir,l.key+'.mp3'); if (/^https:/.test(m[2])) execFileSync('curl',['-sSfL','-m','60','-o',raw,m[2]]); else fs.copyFileSync(m[2],raw);
    execFileSync('ffmpeg',['-v','error','-y','-i',raw,'-af','silenceremove=start_periods=1:start_threshold=-50dB,loudnorm=I=-17:TP=-1.5:LRA=8','-ac','1','-ar','44100','-b:a','80k','-map_metadata','-1',out]);
    const d=+execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',out],{encoding:'utf8'}), words=l.text.split(/\s+/).length;
    if (!(d>words*0.2 && d<words*0.75+4)) { fs.unlinkSync(out); throw new Error(l.id+': '+d.toFixed(1)+' s for '+words+' words is not a whole reading'); }
    M.clips[l.key]={id:l.id,d:+d.toFixed(2),t:l.text,at:now}; console.log('filed '+l.id+' '+l.key+' '+d.toFixed(1)+' s, '+Math.round(fs.statSync(out).size/1024)+' KB');
  }
  L.lines.forEach(l=>{ if (M.clips[l.key]) M.clips[l.key].at=now; });
  Object.keys(M.clips).forEach(k=>{ if (now-M.clips[k].at>KEEP) { delete M.clips[k]; } }); fs.readdirSync(dir).forEach(f=>{ if (/\.mp3$/.test(f) && !M.clips[f.slice(0,-4)]) fs.unlinkSync(path.join(dir,f)); });
  M.v=1; M.at=new Date(now).toISOString(); fs.writeFileSync(path.join(dir,'voice.json'),JSON.stringify(M,null,1)); console.log(Object.keys(M.clips).length+' recordings on file');
}
function push() {
  branch(); if (!Object.keys(manifest().clips).length) throw new Error('nothing recorded');
  git('add','-A'); const tree=git('write-tree'), c=git('-c','user.name=Terminal TV narrator','-c','user.email=noreply@anthropic.com','commit-tree',tree,'-m','[CI Skip] Terminal TV narration, '+manifest().at);
  git('update-ref','refs/heads/'+BRANCH,c); console.log(execFileSync('git',['-C',dir,'push','--force','origin',BRANCH],{encoding:'utf8',stdio:['ignore','pipe','pipe']})||'pushed '+c.slice(0,7));
}
(async()=>{ await ({lines,add,push}[cmd]||(()=>{ throw new Error('lines, add or push'); }))(); })().catch(e=>{ console.error('narrate: '+e.message); process.exit(1); });
