'use strict';
/* Screens that fill the glass and read across a room, and an echo that is really there (v3.224.0), on made-up evenings.
   The faults it comes from, at Oconomowoc on 28 December 2026: "Rain or snow on radar 6 miles south" over a radar map with nothing on it (the damp air
   round the radar, 0 to 10 dBZ, counted as rain); a third of Hour by hour given to an empty chart; bands above and below every map on an iPad and at
   its sides on a television; words of 17 to 19 on a glass 1,920 across.
   What is checked: a faint echo alone is not news, and is with rain or snow due, at the station or at an airport near; 15 dBZ is an echo by itself; a
   map's frame has the shape of its room at each size and no band is left; a dry evening's hours have no empty chart and a wet one's keep theirs;
   nothing on eight screens runs over its stage or into its neighbour, or is set smaller than 20.   node tests/check_tv_fill.cjs <base url> */
const assert=require('node:assert/strict');
const {launch}=require('./lib.cjs');
const {setupTV}=require('./check_tv.cjs');
const {fixture}=require('./check_tv_live.cjs');
const DRY=`(h,i)=>({T:[33,34,33,32,31,31,30,30,31,31,30,30,30,30,30,32,35,38,40,41,41,39,37,36,34][i]??32,pop:2,sf:'Cloudy',w:3})`;
const WET=`(h,i)=>({T:38-i%6,pop:i>3&&i<12?70:5,sf:i>3&&i<12?'Rain Likely':'Cloudy',w:12})`;
const KM='Patchy fog and low clouds will be possible again overnight into early Thursday morning. Some freezing fog may cause slick spots on roads.';
async function fill(browser,base) {
  const p=await browser.newPage({viewport:{width:1376,height:1032},serviceWorkers:'block'}), errors=[]; p.on('pageerror',e=>errors.push(e.message));
  try {
    await p.route('**/*',r=>{ const u=new URL(r.request().url()); return u.origin===new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)?r.continue():r.abort(); });
    await p.goto(base+'/',{waitUntil:'domcontentloaded'}); await p.evaluate(setupTV); await p.evaluate(fixture);
    const run=(f,o)=>p.evaluate(`live(18.45,${f},${o||'{}'})`), OB=`{obs:{tempF:33,desc:'Clear'}}`;

    // 1. what an echo is: a blob of each strength six miles off, in the mosaic's own colours
    const seen=z=>p.evaluate(z=>{ const w=200,h=200,a=new Uint8ClampedArray(w*h*4),c=HRMAP._ink(z); for (let y=110;y<122;y++) for (let x=94;x<106;x++) { const k=(y*w+x)*4; a[k]=c[0]; a[k+1]=c[1]; a[k+2]=c[2]; a[k+3]=255; } const e=HRMAP._echoes(a,w,h,.5,0); return [e.echo&&Math.round(e.echo.mi),e.faint&&Math.round(e.faint.mi)]; },z);
    for (const z of [0,5,10]) assert.deepEqual(await seen(z),[null,5],z+' dBZ is faint'); for (const z of [20,35,50]) assert.deepEqual(await seen(z),[5,5],z+' dBZ is an echo');

    // 2. a faint one is not news alone
    await run(DRY,OB); const near=x=>p.evaluate(x=>{ TVM._nowl._N.fake=Object.assign({at:Date.now(),echo:null,faint:null,ltg:null},x); const e=TVM._nowl.echo(); return [!!e,TVM._nowl.found().filter(m=>/on radar/.test(m[2])).length]; },x), F={faint:{mi:6,deg:180,n:900}};
    assert.deepEqual(await near(F),[false,0],'the damp air round a radar'); assert.deepEqual(await near({echo:{mi:6,deg:180,n:40},faint:{mi:6,deg:180,n:900}}),[true,1],'an echo of 15 dBZ or more');
    const town=(wx,t,la)=>p.evaluate(([wx,t,la])=>{ TVM._S.tick=[{near:true,tf:30,df:29,vis:4,city:'Madison',t:Date.now()-t*60000,la:+currentLat+la,lo:+currentLon,sky:'',wx}]; },[wx,t,la]);
    await town('-SN',10,.5); assert.deepEqual(await near(F),[true,1],'snow at an airport 35 miles off bears it out'); await town('-SN',10,1.5); assert.deepEqual(await near(F),[false,0],'at one 100 miles off it does not'); await town('BR',10,.5); assert.deepEqual(await near(F),[false,0],'nor does mist');
    await p.evaluate(()=>{ TVM._S.tick=[]; }); await run(WET,OB); assert.equal((await near(F))[0],true,'rain due within six hours bears it out');

    // 3. the maps' room
    for (const [width,height,hr,reg] of [[1920,1080,498,542],[1376,1032,730,794],[1180,820,null,null],[820,1180,0,0]]) { await p.setViewportSize({width,height}); await p.waitForTimeout(300);
      const m=await p.evaluate(()=>{ const c=document.getElementById('hrMap-radar'), st=document.querySelector('#tvEl .tv-stage'), mn=document.querySelector('#tvEl .tv-main'), was=mn.getAttribute('data-l'), sg=document.getElementById('tvEl').getAttribute('data-seg'), html=st.innerHTML;
        document.getElementById('tvEl').setAttribute('data-seg','radar'); mn.setAttribute('data-l','map'); st.innerHTML=''; st.appendChild(c); HRMAP.pick('radar',{base:'radar',focus:{la:+currentLat,lo:+currentLon,half:120},tvLoop:{cap:2,minutes:20}}); HRMAP.show('radar'); const s=c.querySelector('.hr-stage'), a=[s.clientWidth/st.clientWidth,s.clientHeight/st.clientHeight].map(x=>Math.round(x*100)), V=HRMAP._state('radar').V;
        HRMAP.leave('radar'); document.querySelector('#tvEl .tv-park').appendChild(c); st.innerHTML=html; mn.setAttribute('data-l',was); if (sg) document.getElementById('tvEl').setAttribute('data-seg',sg); return {a,hr:TVM.mapRoom('hr'),reg:TVM.mapRoom('reg'),north:Math.round(V.mpp*(s.style.aspectRatio.split('/')[1]*1)/1609.344/2)}; });
      if (hr!=null) assert.deepEqual([m.hr,m.reg],[hr,reg],width+'x'+height+': the frame'); if (hr!==0) assert.ok(m.a[0]>=99&&m.a[1]>=99,width+'x'+height+': the radar fills '+m.a.join('% by ')+'% of its room'); assert.ok(m.north>=76,width+'x'+height+': '+m.north+' miles to the north, no less than there was'); }

    // 4. hour by hour, dry and wet
    await p.setViewportSize({width:1376,height:1032}); await p.waitForTimeout(300); const show=id=>p.evaluate(async id=>{ const s=TVM._byId(id), st=document.querySelector('#tvEl .tv-stage'), r=document.querySelector('#tvEl .tv-rail'); st.innerHTML=''; r.innerHTML=''; document.getElementById('tvEl').setAttribute('data-seg',id); const ok=await s.show(st,r); return ok!==false; },id);
    const hours=()=>p.evaluate(()=>{ const st=document.querySelector('#tvEl .tv-stage'), t=st.querySelector('.tv-hr-t'); return {curve:Math.round(t.getBoundingClientRect().height/st.getBoundingClientRect().height*100), chance:!!st.querySelector('.tv-hr-p'), dry:(st.querySelector('.tv-hr-dry')||{}).textContent||''}; });
    await run(DRY,OB); assert.ok(await show('hourly')); let h=await hours(); assert.ok(!h.chance&&h.curve>=45,'dry: the curve has '+h.curve+'%, no empty chart'); assert.equal(h.dry,'No rain or snow expectedThe highest chance in any hour is 2%');
    await run(WET,OB); assert.ok(await show('hourly')); h=await hours(); assert.ok(h.chance&&!h.dry&&h.curve>=30,'wet: both charts'); assert.equal(await p.evaluate(()=>document.querySelectorAll('.tv-hr-p rect').length>=6),true);

    // 5. eight screens at the sizes there are: nothing over its edge or its neighbour, nothing small
    await p.evaluate(k=>{ let b=document.getElementById('nwAfdBody'); if (!b) { b=document.createElement('div'); b.id='nwAfdBody'; document.body.appendChild(b); } b.innerHTML='<ul class="nw-km"><li>'+k+'</li><li>A generally quiet weather pattern and above normal temperatures are expected through this week.</li></ul>'; },KM); await run(DRY,OB); await p.evaluate(()=>{ window._nowObs.x.dewF=32; });
    for (const [width,height] of [[1920,1080],[1376,1032],[1180,820],[1024,768],[844,390]]) { await p.setViewportSize({width,height}); await p.waitForTimeout(300);
      for (const id of ['now','fog','outlook','hourly','forecast','day','forecaster','almanac']) { if (!await show(id)) { assert.equal(id,'almanac',id+' shows'); continue; } await p.waitForTimeout(80); if (process.env.TV_SHOTS) await p.screenshot({path:process.env.TV_SHOTS+'/fill-'+id+'-'+width+'x'+height+'.jpg',type:'jpeg',quality:82});
        const m=await p.evaluate(()=>{ const st=document.querySelector('#tvEl .tv-stage'), c=document.querySelector('#tvEl .tv-c'), k=c.getBoundingClientRect().width/c.offsetWidth, R=st.getBoundingClientRect(), out=[], small=[], B=[]; const w=document.createTreeWalker(st,NodeFilter.SHOW_TEXT); let n;
          while (n=w.nextNode()) { const e=n.parentElement; if (!n.textContent.trim()||!e.getClientRects().length||getComputedStyle(e).visibility==='hidden') continue; const g=document.createRange(); g.selectNodeContents(n); const r=g.getBoundingClientRect(); if (!r.width) continue; const air=r.height*.2; /* a line's box is taller than its ink */ if (r.bottom-air>R.bottom||r.top+air<R.top||r.right>R.right+3||r.left<R.left-3) out.push(n.textContent.trim().slice(0,30));
            const f=parseFloat(getComputedStyle(e).fontSize)*(e.ownerSVGElement?e.getScreenCTM().a/k:1); if (f<20) small.push(Math.round(f)+' '+n.textContent.trim().slice(0,24)); B.push([r,n.textContent.trim().slice(0,20)]); }
          const hit=[]; for (let i=0;i<B.length;i++) for (let j=i+1;j<B.length;j++) { const a=B[i][0], b=B[j][0], x=Math.min(a.right,b.right)-Math.max(a.left,b.left), y=Math.min(a.bottom-a.height*.2,b.bottom-b.height*.2)-Math.max(a.top+a.height*.2,b.top+b.height*.2); if (x>4&&y>Math.min(a.height,b.height)*.35) hit.push(B[i][1]+' / '+B[j][1]); }
          return {out,small,hit:hit.slice(0,4)}; });
        if (process.env.ALL) { if (m.out.length||m.small.length||m.hit.length) console.log(id,width+'x'+height,JSON.stringify(m)); } else assert.deepEqual(m,{out:[],small:[],hit:[]},id+' at '+width+'x'+height); } }
    assert.deepEqual(errors,[]);
  } finally { await p.close(); }
}
if (require.main===module) (async()=>{ const b=await launch(false); try { await fill(b,process.argv[2]); console.log('Terminal TV fills the glass: PASS'); } finally { await b.close(); } })().catch(e=>{ console.error(e); process.exit(1); });
module.exports={fill};
