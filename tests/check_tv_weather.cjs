'use strict';
// Run the TV deep link through the real app, including doFetch and the edge
// handler. Only the external services are fixtures. No live requests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {launch} = require('./lib.cjs');
const api = 'https://api.weather.gov', point = '/points/43.1117,-88.4993';
const grid = '/gridpoints/MKX/68,67', alerts = '/alerts/active?point=43.1117,-88.4993';
const base = process.argv[2] || 'http://127.0.0.1:8938';
const origin = new URL(base).origin;
const headers = {'X-Terminal-TV':'1', 'Sec-Fetch-Site':'same-origin'};
const stamp = Date.now();
function data(u) {
  const periods = (n,h) => Array.from({length:n}, (_,i) => ({
    number:i+1,name:i%2?'Tonight':'Today',isDaytime:!(i%2),temperature:i%2?32:46,temperatureUnit:'F',
    startTime:new Date(stamp+i*h*3600000).toISOString(),endTime:new Date(stamp+(i+1)*h*3600000).toISOString(),
    windSpeed:'6 mph',windDirection:'SW',probabilityOfPrecipitation:{value:5},
    shortForecast:'Mostly Cloudy', detailedForecast:'Mostly cloudy with a light breeze.'
  }));
  if (u===point) return {properties:{cwa:'MKX',gridId:'MKX',gridX:68,gridY:67,timeZone:'America/Chicago',
    relativeLocation:{properties:{city:'Oconomowoc',state:'WI'}},forecast:api+grid+'/forecast',
    forecastHourly:api+grid+'/forecast/hourly',forecastGridData:api+grid}};
  if (u===grid+'/forecast' || u===grid+'/forecast/hourly') return {properties:{updateTime:new Date(stamp).toISOString(),
    periods:u.endsWith('hourly')?periods(48,1):periods(14,12)}};
  if (u===grid+'/stations') return {features:[{properties:{stationIdentifier:'KUES',name:'Waukesha County Airport'}}]};
  if (u==='/stations/KUES/observations/latest') return {properties:{timestamp:new Date(stamp).toISOString(),
    temperature:{value:5},textDescription:'Cloudy',windSpeed:{value:9},windDirection:{value:270}}};
  return {features:[],properties:{}};
}

async function main() {
  const code=fs.readFileSync(path.join(__dirname,'..','_worker.js'));
  const worker=(await import('data:text/javascript;base64,'+code.toString('base64'))).default;
  const edge=(s,opts={})=>worker.fetch(new Request(origin+'/api/nws'+s,{headers,...opts}),{},{});
  const original=global.fetch;
  let calls=[], down=false, brokenAlerts=false;
  global.fetch=async (url,opts)=>{
    calls.push({url,opts});
    const u=url.slice(api.length);
    if (down) return new Response('<html>Error</html>',{status:503});
    if (brokenAlerts && u===alerts) return Response.json({});
    return Response.json(data(u));
  };
  let browser;
  try {
    for (const s of ['//example.org/',point+'?via=other',alerts+'&test=1','/alerts','/points/%2Fexample.org','/stations/KUES/observations?start=x'])
      assert.equal((await edge(s)).status,400,s);
    assert.equal((await edge(point,{method:'POST'})).status,405);
    assert.equal((await edge(point,{headers:{}})).status,403);
    assert.equal((await edge(point,{headers:{...headers,'Sec-Fetch-Site':'cross-site'}})).status,403);
    assert.equal(calls.length,0);
    for (const s of [point,alerts,grid,grid+'/stations?limit=50','/products/types/AFD/locations/MKX']) {
      const r=await edge(s,{headers:{...headers,Cookie:'test=1',Authorization:'test'}});
      assert.equal(r.status,200,s);
      assert.equal(r.headers.get('cache-control'),'no-store');
      const {url,opts}=calls.at(-1);
      assert.equal(url,api+s);
      assert.equal(opts.redirect,'manual');
      assert.equal(opts.cache,undefined);
      assert.equal(opts.cf.cacheTtlByStatus['100-599'],-1);
      assert.deepEqual(Object.keys(opts.headers).sort(),['Accept','User-Agent']);
      assert.equal(opts.headers.Accept,s.includes('products')?'application/ld+json':'application/geo+json');
    }
    const normal=global.fetch;
    global.fetch=async()=>Response.redirect('https://example.org/');
    const redirect=await edge(point);
    assert.equal(redirect.status,502);
    assert.equal(redirect.headers.has('location'),false);
    assert.equal((await redirect.json()).reason,'redirect');
    global.fetch=async()=>new Response('not weather',{headers:{'Content-Type':'text/html'}});
    assert.equal((await edge(alerts)).status,502);
    global.fetch=async()=>new Response('',{status:429,headers:{'Retry-After':'30'}});
    const limited=await edge(point);
    assert.equal(limited.status,429);
    assert.equal(limited.headers.get('Retry-After'),'30');
    global.fetch=async()=>{throw new DOMException('expired','TimeoutError');};
    assert.equal((await edge(point)).status,504);
    global.fetch=normal;
    console.log('PASS worker route restrictions, data formats, upstream failures and no stale cache');
    browser=await launch(false);
    for (const mode of ['direct','denied','retry']) {
      calls=[];
      down=mode==='retry';
      brokenAlerts=mode==='retry';
      const page=await browser.newPage({hasTouch:true,viewport:{width:1180,height:820},serviceWorkers:'block'});
      const errors=[], direct=[], proxied=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.route('**/*',async route=>{
        const req=route.request(), u=new URL(req.url()), s=u.pathname+u.search;
        if (u.origin===api) {
          direct.push(s);
          if (s===point && mode==='denied') return route.fulfill({status:403,headers:{'Access-Control-Allow-Origin':'*'}});
          if (mode!=='direct') return route.abort();
          return route.fulfill({json:data(s),headers:{'Access-Control-Allow-Origin':'*'}});
        }
        if (u.origin!==origin) return route.abort();
        if (u.pathname==='/p/geo/search') return route.fulfill({json:[{lat:'43.1117',lon:'-88.4993'}]});
        if (u.pathname==='/api/config') return route.fulfill({json:{}});
        if (u.pathname.startsWith('/api/nws/')) {
          proxied.push(s.slice('/api/nws'.length));
          const r=await edge(proxied.at(-1),{headers:req.headers()});
          return route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body:await r.text()});
        }
        if (/^\/(p|api)\//.test(s)) return route.abort();
        return route.continue();
      });
      await page.goto(base+'/#tv&loc=Oconomowoc%2C%20WI&mode=local&edition=day&music=0',{waitUntil:'domcontentloaded'});
      if (down) {
        const retry=page.getByRole('button',{name:'Try again'});
        await retry.waitFor({state:'visible',timeout:7000});
        assert.equal(await page.evaluate(()=>TVM._S.cur),null);
        down=false;
        await retry.tap();
      }
      try {
        await page.waitForFunction(()=>window.TVM && TVM._S.cur && TVM._S.dur>0 && window._nowObs &&
          (TVM._S.alertsAt || document.querySelector('.tv-stage').innerText),null,{timeout:12000});
        if (!brokenAlerts) await page.waitForFunction(()=>TVM._S.alertsAt>0,null,{timeout:4000});
      } catch(e) {
        console.error({mode,direct:direct.slice(0,12),proxied:proxied.slice(0,12),errors,
          status:await page.evaluate(()=>[document.querySelector('#errorEl')?.textContent,document.querySelector('.tv-stage')?.innerText])});
        throw e;
      }
      const state=await page.evaluate(()=>[forecastPeriods.length,_hourlyPeriods.length,_nowObs.tempF,_nowObs.x.station,!!TVM._S.alertsAt]);
      assert.deepEqual(state,[14,48,41,'Waukesha County Airport (KUES)',!brokenAlerts]);
      for (const s of [point,grid+'/forecast',grid+'/forecast/hourly',alerts,grid+'/stations','/stations/KUES/observations/latest']) {
        assert.ok(direct.includes(s),s);
        if (mode!=='direct') assert.ok(proxied.includes(s),s);
      }
      if (mode==='direct') assert.equal(proxied.length,0);
      if (mode==='denied') {
        // WebKit pauses intercepted requests inside the debugger. Stall only
        // the first fetch in the page instead, honoring the actual abort signal.
        const res=await page.evaluate(async url=>{
          const old=window.fetch;
          window.fetch=(target,opts)=>target!==url ? old(target,opts) : new Promise((resolve,reject)=>{
            const t=setTimeout(()=>resolve(new Response('late',{status:400})),9000);
            opts.signal.addEventListener('abort',()=>{clearTimeout(t);reject(opts.signal.reason);},{once:true});
          });
          try { return (await (await netFetch(url)).json()).properties.gridId; }
          finally { window.fetch=old; }
        },api+point);
        assert.equal(res,'MKX');
        assert.equal(proxied.filter(s=>s===point).length,2);
      }
      const before=proxied.filter(s=>s===point).length;
      await page.evaluate(async url=>{
        const c=new AbortController(); c.abort();
        await netFetch(url,{signal:c.signal}).catch(()=>{});
      },api+point);
      assert.equal(proxied.filter(s=>s===point).length,before);
      assert.deepEqual(errors,[]);
      await page.close();
      console.log('PASS TV '+mode+' — daily, hourly, observation, alerts and playback');
    }
  } finally {
    global.fetch=original;
    if (browser) await browser.close();
  }
}
main().catch(e=>{console.error(String(e.stack||e).slice(0,1200));process.exitCode=1;});
