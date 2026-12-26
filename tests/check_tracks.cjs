'use strict';
// Rotation and hail tracks: NOAA's files read by the app against ecCodes' reading of the same files, and clutter told from storms.
// mrms-*-storm: the Kankakee, Illinois supercell, 10 March 2026, 23:30Z. mrms-*-clutter: 22 December 2026, 00Z, dry skies:
// rotation of 61 over Toronto and 1-inch "hail" over Wisconsin. Each is a piece cut from the NOAA file, re-packed the same way.
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm'), zlib=require('node:zlib'), assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]||path.join(__dirname,'..')), app=fs.readFileSync(path.join(root,'app.js'),'utf8'), want=JSON.parse(fs.readFileSync(path.join(__dirname,'mrms-expected.json')));
const i=app.indexOf('var MRTRK = '), j=app.indexOf('\n})();',i); assert(i>0&&j>i,'MRTRK is in app.js');
const listed=[], c=vm.createContext({DataView,Uint8Array,Uint32Array,Float32Array,Blob,Response,DecompressionStream,Math,Error,Promise,Date,encodeURIComponent,netFetch:async u=>{ listed.push(decodeURIComponent(u)); return {ok:true,text:async()=>c.answer(decodeURIComponent(u))}; }});
vm.runInContext(app.slice(i,j+6),c);
const T=c.MRTRK._t, file=n=>{ const b=fs.readFileSync(path.join(__dirname,'mrms-'+n+'.grib2.gz')); return T.gunzip(b.buffer.slice(b.byteOffset,b.byteOffset+b.length)); }, WHOLE=[-179,1,-1,89];
(async()=>{
  for (const n of Object.keys(want)) {
    const w=want[n], G=await T.read(await file(n),WHOLE), sum=G.v.reduce((a,b)=>a+b,0), top=G.v.indexOf(Math.max(...G.v)), row=G.v.slice(w.row*G.nx,(w.row+1)*G.nx).reduce((a,b)=>a+b,0);
    assert.deepEqual([G.nx,G.ny],[w.nx,w.ny],n); assert.ok(Math.abs(sum-w.sum)<Math.max(1,Math.abs(w.sum)*1e-4),n+' total '+sum+' '+w.sum); assert.ok(Math.abs(row-w.rowsum)<.2,n+' middle row');
    assert.deepEqual([Math.floor(top/G.nx),top%G.nx],w.at,n+' peak'); assert.ok(Math.abs(G.v[top]-w.max)<.01);
    const part=await T.read(await file(n),[G.lon+20.5*G.dx,G.lat-60.5*G.dy,G.lon+50.5*G.dx,G.lat-30.5*G.dy]);   // a piece of it is the same piece
    const x0=Math.round((part.lon-G.lon)/G.dx), y0=Math.round((G.lat-part.lat)/G.dy); assert.ok(part.nx<=33&&part.ny<=33&&x0>=18&&y0>=28);
    for (let y=0;y<part.ny;y++) for (let x=0;x<part.nx;x++) assert.equal(part.v[y*part.nx+x],G.v[(y0+y)*G.nx+x0+x]);
    const third=await T.read(await file(n),WHOLE,3); assert.deepEqual([third.nx,third.ny],[Math.floor((G.nx-1)/3)+1,Math.floor((G.ny-1)/3)+1]);   // v3.209.0: every third point is those points, each in the middle of its own square
    for (let y=0;y<third.ny;y++) for (let x=0;x<third.nx;x++) { assert.equal(third.v[y*third.nx+x],G.v[y*3*G.nx+x*3]); }
    assert.ok(Math.abs(third.lon+third.dx/2-(G.lon+G.dx/2))<1e-9&&Math.abs(third.lat-third.dy/2-(G.lat-G.dy/2))<1e-9&&Math.abs(third.dx-3*G.dx)<1e-12);
  }
  console.log('PASS four NOAA files read as ecCodes reads them, whole and in part');
  const get=async(k,n)=>T.clean(k,await T.read(await file(k+'-'+n),WHOLE));
  const sr=await get('rot','storm'), sh=await get('hail','storm'); T.vet(sr,sh);
  assert.equal(sr.max,22); assert.ok(Math.abs(sh.max-2.4)<.01); assert.ok(Math.abs(sr.tops[0].lat-41.09)<.02 && Math.abs(sr.tops[0].lon+87.85)<.02);
  const cr=await get('rot','clutter'), raw=cr.max, ch=await get('hail','clutter'), rawH=ch.max, none={...sh,v:new Float32Array(sh.v.length),lon:cr.lon,lat:cr.lat,vet:false};
  T.vet(cr,none); T.vet(null,ch); assert.ok(raw>50&&rawH>1,'the clutter is in the files'); assert.deepEqual([cr.max,cr.tops.length,ch.max,ch.tops.length],[0,0,0,0]);
  console.log('PASS the Kankakee storm stays; clutter over Toronto and Wisconsin goes');
  const st=t=>new Date(t).toISOString().slice(0,19).replace(/[-:]/g,'').replace('T','-'), P='RotationTrack60min_00.50';
  c.answer=u=>[8,4,2].map(m=>'<Key>CONUS/'+P+'/'+st(Date.now()-m*60000).slice(0,8)+'/MRMS_'+P+'_'+st(Date.now()-m*60000)+'.grib2.gz</Key>').join('');
  const k=await T.newest(P,60); assert.ok(Math.abs(Date.now()-k.at-120000)<2000,'the newest of the list'); assert.match(listed[0],/start-after=CONUS\/RotationTrack60min/);
  c.answer=()=>''; await assert.rejects(T.newest(P,60),/behind/);
  await assert.rejects(async()=>T.read(new ArrayBuffer(64),WHOLE),/GRIB2/);
  console.log('PASS the newest file is asked for, and a feed that has stopped is an error, not an empty map');
})().catch(e=>{console.error(e);process.exitCode=1;});
