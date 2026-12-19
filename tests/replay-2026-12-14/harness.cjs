/* Shared replay harness: a page of the app with the clock set to a moment of 14 December 2026 and the feeds of that moment. */
const lib = require('/home/claude/nws-terminal/tests/lib.cjs');
const RS = 'http://127.0.0.1:8799';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function local(url) { const r = await fetch(url); return { status: r.status, body: Buffer.from(await r.arrayBuffer()) }; }
async function open(base, iso, W, H, opt) {
  opt = opt || {};
  const b = await lib.launch(true);
  const ctx = await b.newContext({ viewport: { width: +W, height: +H }, hasTouch: opt.touch !== false, serviceWorkers: 'block', bypassCSP: true, deviceScaleFactor: opt.dpr || 1,
    userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
  if (iso) await ctx.clock.install({ time: new Date(iso) });
  const page = await ctx.newPage(), errs = [], log = [];
  page.on('pageerror', e => errs.push(String(e.message || e)));
  page.on('console', m => { if (m.type() === 'error') log.push('console: ' + m.text().slice(0, 160)); });
  const now = () => page.evaluate(() => Date.now());
  if (iso) {
    await page.route(/api\.weather\.gov\/alerts\/active/, async r => { const u = r.request().url(); if (/point=/.test(u)) return r.fulfill({ status: 200, contentType: 'application/geo+json', body: '{"type":"FeatureCollection","features":[]}' }); const t = await now(); const x = await local(RS + '/alerts?now=' + t); r.fulfill({ status: 200, contentType: 'application/geo+json', body: x.body }); });
    await page.route(/radar_base_reflectivity_time\/ImageServer\?f=json/, async r => { const t = await now(); r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ timeInfo: { timeExtent: [t - 4 * 36e5, t - 14 * 60000] } }) }); });
    await page.route(/radar_base_reflectivity_time\/ImageServer\/exportImage/, async r => { const q = new URL(r.request().url()).searchParams; const x = await local(RS + '/radar5070?bbox=' + q.get('bbox') + '&size=' + q.get('size') + '&time=' + q.get('time')); log.push('old mosaic ' + new Date(+q.get('time')).toISOString().slice(11, 16)); r.fulfill({ status: x.status, contentType: 'image/png', body: x.body }); });
    await page.route(/geoserver\/conus\/conus_bref_qcd\/ows/, async r => {
      const q = new URL(r.request().url()).searchParams, t = await now();
      if (/GetCapabilities/i.test(q.get('request'))) { if (opt.ogDown) return r.fulfill({ status: 503, body: 'down' }); const ts = []; for (let k = 59; k >= 0; k--) ts.push(new Date(Math.floor((t - 3 * 60000) / 120000) * 120000 - k * 120000).toISOString());
        return r.fulfill({ status: 200, contentType: 'text/xml', body: '<WMS_Capabilities><Layer><Name>conus_bref_qcd</Name><Dimension name="time" default="x" units="ISO8601">' + ts.join(',') + '</Dimension></Layer></WMS_Capabilities>' }); }
      const x = await local(RS + '/radar5070?bbox=' + q.get('bbox') + '&size=' + q.get('width') + ',' + q.get('height') + '&time=' + Date.parse(q.get('time'))); log.push('fast mosaic ' + q.get('time').slice(11, 16) + ' ' + q.get('width')); r.fulfill({ status: x.status, contentType: 'image/png', body: x.body });
    });
    await page.route(/watch_warn_adv\/MapServer\/1\/query|spc_mesoscale_discussion/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"features":[]}' }));
    await page.route(/nexrad_attr\.geojson/, async r => { const t = await now(); const x = await local(RS + '/cells?now=' + t); r.fulfill({ status: x.status, contentType: 'application/json', body: x.body, headers: { 'Access-Control-Allow-Origin': '*' } }); });
    if (opt.live) {
      /* the live feed, played back from the archived volumes: a piece is "up" 12 seconds after its last radial was made, and the archive lists a volume from its real upload time */
      const fs = require('fs'), IDX = JSON.parse(fs.readFileSync('/home/claude/sevaudit/l2/index.json', 'utf8')), vols = Object.keys(IDX).map(f => ({ f, num: IDX[f].num, recs: IDX[f].recs, stamp: f.slice(4, 12) + '-' + f.slice(13, 19), buf: fs.readFileSync('/home/claude/sevaudit/l2/' + f) }));
      await page.route(/unidata-nexrad-level2\.s3\.amazonaws\.com\/\?list-type/, async r => {
        const t = await now(), resp = await r.fetch(); let x = await resp.text();
        x = x.replace(/<Contents>.*?<\/Contents>/gs, c => { const m = /<LastModified>([^<]+)</.exec(c); return m && Date.parse(m[1]) <= t ? c : ''; });
        r.fulfill({ status: 200, contentType: 'application/xml', body: x, headers: { 'Access-Control-Allow-Origin': '*' } });
      });
      await page.route(/unidata-nexrad-level2-chunks\.s3\.amazonaws\.com\//, async r => {
        const u = new URL(r.request().url()), t = await now(), H2 = { 'Access-Control-Allow-Origin': '*' };
        if (u.searchParams.get('list-type')) {
          const m = /^([A-Z0-9]{4})\/(\d+)\//.exec(u.searchParams.get('prefix') || ''), v = m && m[1] === 'KHTX' ? vols.find(x => x.num === +m[2]) : null; let keys = '';
          if (v) v.recs.forEach((rc, i) => { if (rc[2] + 12000 <= t) keys += '<Contents><Key>KHTX/' + v.num + '/' + v.stamp + '-' + String(i + 1).padStart(3, '0') + '-' + (i === 0 ? 'S' : i === v.recs.length - 1 ? 'E' : 'I') + '</Key></Contents>'; });
          return r.fulfill({ status: 200, contentType: 'application/xml', body: '<?xml version="1.0" encoding="UTF-8"?><ListBucketResult>' + keys + '</ListBucketResult>', headers: H2 });
        }
        const m = /^\/KHTX\/(\d+)\/\d{8}-\d{6}-(\d{3})-[SIE]$/.exec(u.pathname), v = m ? vols.find(x => x.num === +m[1]) : null; if (!v) return r.fulfill({ status: 404, body: 'no', headers: H2 });
        const i = +m[2] - 1, rc = v.recs[i], a = i === 0 ? 0 : rc[0], b = rc[0] + rc[1]; log.push('piece ' + v.num + '/' + (i + 1)); opt.bytes = (opt.bytes || 0) + (b - a);
        r.fulfill({ status: 200, contentType: 'application/octet-stream', body: v.buf.subarray(a, b), headers: H2 });
      });
    } else {
      await page.route(/unidata-nexrad-level2\.s3\.amazonaws\.com\/\?list-type/, async r => {
      const t = await now(), resp = await r.fetch(); let x = await resp.text();
      x = x.replace(/<Contents>.*?<\/Contents>/gs, c => { const m = /<Key>\d{4}\/\d\d\/\d\d\/[A-Z0-9]{4}\/[A-Z0-9]{4}(\d{4})(\d\d)(\d\d)_(\d\d)(\d\d)(\d\d)_V\d\d<\/Key>/.exec(c); if (!m) return ''; const kt = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]); return kt > t - (opt.l2lag || 4) * 60000 ? '' : c; });
      r.fulfill({ status: 200, contentType: 'application/xml', body: x, headers: { 'Access-Control-Allow-Origin': '*' } });
    });
      await page.route(/unidata-nexrad-level2-chunks\.s3\.amazonaws\.com\/\?list-type/, r => r.fulfill({ status: 200, contentType: 'application/xml', body: '<?xml version="1.0" encoding="UTF-8"?><ListBucketResult></ListBucketResult>', headers: { 'Access-Control-Allow-Origin': '*' } }));
    }
  }
  return { b, ctx, page, errs, log, now, sleep, shot: async (name) => { await page.screenshot({ path: 'shots/' + name + '.png' }); console.log('shot', name); } };
}
module.exports = { open, sleep, local, RS };
