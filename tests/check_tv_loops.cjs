'use strict';
// Exercise the real satellite and regional renderers with delayed local images and model data.
const assert = require('node:assert/strict');
const {launch} = require('./lib.cjs');
const {setupTV} = require('./check_tv.cjs');

async function exercise(browser, base, id) {
  const sat = id === 'satellite';
  const page = await browser.newPage({viewport:{width:1366,height:992},serviceWorkers:'block'});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let release;
  const held = new Promise(resolve => {release = resolve;});
  try {
    await page.route('**/*',async route=>{
      const u = new URL(route.request().url());
      const dims = u.pathname.match(/_GOES19-ABI-.*-(\d+)x(\d+)\.jpg$/);
      if (dims) {
        if (await page.evaluate(()=>!!HRMAP._state('satellite').loading)) await held;
        return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="'+dims[1]+'" height="'+dims[2]+'"><rect width="100%" height="100%" fill="#d0d5dd"/></svg>'});
      }
      if (u.origin === new URL(base).origin && !/^\/(p|api)\//.test(u.pathname)) return route.continue();
      return route.abort();
    });
    await page.goto(base+'/',{waitUntil:'domcontentloaded'});
    await page.evaluate(setupTV);
    const seq = await page.evaluate(id=>{
      const S = TVM._S, cfg = TVM._CFG;
      cfg.seg = ''; cfg.broadcast = true; S.paused = false;
      if (id === 'satellite') {
        window._hourlyPeriods = []; TVM._EX.grid = null; TVM._EVT.dirty = true;
        HRMAP._state(id).warn = false;
      } else {
        // The 24-hour forecast begins partway through a 12-frame block.
        window.__storm({start:10,len:28});
        const d = REGMAP._D();
        d.key = currentLat.toFixed(3)+','+currentLon.toFixed(3)+','+REGMAP._st.range;
        d.stn = []; d.at = Date.now();
        window.gsAvailable = () => true;
        GSFRESH.need = () => false; GSFRESH.steps = () => 47;
        const held = new Promise(resolve => { window.releaseForecast = resolve; });
        let blocks = 0;
        window.gsPost = async (model, body) => {
          if (body.grid) {
            if (++blocks===2) {window.blockWaiting = true; await held;}
            return []; // a valid forecast with no echoes
          }
          const hour = 3600000, first = Math.ceil(Date.parse(body.fromTime)/hour)*hour;
          return Array.from({length:12},(_,i)=>({forecasted_time:new Date(first+i*hour).toISOString(),forecasted_at:new Date().toISOString(),c:0}));
        };
      }
      const list = TVM._rundown();
      S.prev = list.find(s=>s.id===id);
      if (!S.prev) throw new Error('Fixture did not schedule '+id);
      // During preparation the old picture stays on air. It must not wrap again.
      const next = list[(list.indexOf(S.prev)+1)%list.length];
      next.prep = () => new Promise(resolve => setTimeout(()=>resolve(true),2500));
      TVM.go(0);
      const seq = S.seq;
      window.shown = [];
      const read = () => {
        if (S.cur?.id!==id || document.querySelector('.tv-stage.out')) return;
        const card = document.querySelector('.tv-stage');
        let index;
        if (id==='satellite') {
          index = [...card.querySelectorAll('.hr-frame')].findIndex(f=>f.style.visibility==='visible' && f.querySelector('canvas.hr-sat'));
        } else {
          if (!card.querySelector('#regMapStage:not(.is-loading) svg.regmap-svg') || !REGMAP._view()?.field) return;
          index = REGMAP._st.fb*12 + REGMAP._st.ff - S.fut.pl.i0;
        }
        if (index>=0 && window.shown.at(-1)!==index) window.shown.push(index);
      };
      new MutationObserver(read).observe(document.querySelector('.tv-stage'),{attributes:true,childList:true,subtree:true});
      return seq;
    },id);
    await page.waitForFunction(id=>id==='satellite'?HRMAP._state(id).loading:window.blockWaiting,id,{timeout:30000});
    await page.waitForTimeout(sat?16000:10500);
    const buffering = await page.evaluate(()=>[TVM._S.seq,TVM._S.dur,TVM._S.cur.id,window.shown.slice()]);
    console.log(id,'buffering',buffering);
    release();
    if (!sat) await page.evaluate(()=>window.releaseForecast());
    await page.waitForFunction(n=>TVM._S.seq!==n,seq,{timeout:50000});
    await page.waitForFunction(id=>TVM._S.cur.id!==id,id,{timeout:6000});
    const shown = await page.evaluate(()=>window.shown);
    console.log(id, 'visible frames',shown.join(','));
    assert.equal(buffering[0],seq,'left before release');
    assert.equal(buffering[1],0,'countdown started while buffering');
    const n = sat ? 13 : 24;
    assert.ok(shown.length>=n,'an entire loop was visible');
    assert.deepEqual(shown,Array.from({length:shown.length},(_,i)=>i%n),'frames stayed in order');
    assert.equal(shown.at(-1),n-1,'finish on the final frame');
    assert.deepEqual(errors,[]);
  } finally {
    release(); await page.close();
  }
}

async function run(base) {
  const browser = await launch(false);
  try {
    const tests = await Promise.allSettled(['satellite','future'].map(id=>exercise(browser,base,id)));
    const failures = tests.filter(r=>r.status==='rejected');
    if (failures.length) throw new AggregateError(failures.map(r=>r.reason),'TV loop playback');
  } finally { await browser.close(); }
}
if (require.main===module) run(process.argv[2]).catch(e=>{console.error(e);process.exitCode=1;});
