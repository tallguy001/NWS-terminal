'use strict';
/* The maps carry weather only (v3.216.0): no Kalshi tag, frame or price at any station, none in a tapped station's report, and no
   request to Kalshi from a map. Boston's airport is one of the stations that had a tag. The station reports and the market prices
   are made up here; an older build, given the same answers, draws the tags and fails.

     node tests/check_map_tags.cjs <base url> */
const assert = require('node:assert/strict');
const { launch } = require('./lib.cjs');
const STN = [['KBOS', 'Boston/Logan Intl, MA, US', 42.36, -71.01]].concat('Bedford,Norwood,Beverly,Lawrence,Worcester,Plymouth,Providence,Nashua,Manchester,Concord,Fitchburg,Taunton,Hyannis,Portsmouth,Orange,Westfield,Willimantic,Keene,Rochester,Newport'.split(',')
  .map((c, i) => ['KZ' + String.fromCharCode(65 + (i % 26)) + 'Q', c + ' Muni, MA, US', 41.5 + (i % 5) * 0.42, -72.4 + Math.floor(i / 5) * 0.55]));

(async () => {
  const base = process.argv[2], browser = await launch(false), errors = [], asked = [];
  try {
    for (const [width, height] of [[1180, 820], [390, 844]]) {
      const p = await browser.newPage({ viewport: { width, height }, serviceWorkers: 'block' });
      p.on('pageerror', e => errors.push(e.message));
      await p.route('**/*', r => {
        const u = decodeURIComponent(r.request().url()), x = new URL(r.request().url()), send = o => r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
        if (/kalshi/i.test(u)) { asked.push(u); return send({ markets: [{ event_ticker: 'KXHIGHTBOS-26DEC28', yes_bid_dollars: '0.60', yes_ask_dollars: '0.64', yes_sub_title: '40° to 41°', floor_strike: 40, cap_strike: 41 }] }); }
        if (/data\/metar\?/.test(u)) { const t = Math.floor(Date.now() / 1000) - 600;
          return send(STN.map(([icaoId, name, lat, lon], i) => ({ icaoId, name, lat, lon, obsTime: t, rawOb: icaoId + ' 281254Z 18008KT 10SM OVC040 0' + (1 + i % 8) + '/M02 A3001 RMK AO2' }))); }
        return x.origin === new URL(base).origin && !/^\/(p|api)\//.test(x.pathname) ? r.continue() : r.abort();
      });
      await p.goto(base + '/', { waitUntil: 'domcontentloaded' });
      await p.waitForFunction(() => typeof REGMAP !== 'undefined');
      await p.evaluate(() => { window.currentLat = 42.36; window.currentLon = -71.06; window._lastName = window._lastLoc = 'Boston, MA'; window.locTimezone = 'America/New_York';
        document.querySelectorAll('.section-panel').forEach(e => e.classList.add('hidden')); let e = document.getElementById('section-regional'); while (e && e !== document.body) { e.classList.remove('hidden'); e = e.parentElement; }
        REGMAP.pick('temp'); REGMAP.load(); });
      await p.waitForFunction(() => { const s = document.querySelector('#regMapStage:not(.is-loading) svg.regmap-svg'); return s && s.querySelectorAll('.regmap-stn').length > 5; }, null, { timeout: 30000 });
      await p.waitForTimeout(1500);   // time for a price to come and the map to be drawn again with it
      const got = await p.evaluate(() => { const s = document.querySelector('#regMapStage svg.regmap-svg'), v = REGMAP._view(), b = v.pts.find(q => q.o.id === 'KBOS');
        return { text: s.textContent, amber: /#F2B33D/i.test(s.innerHTML), detail: b ? String(b.detail || '') + JSON.stringify(b) : '', page: document.getElementById('section-regional').textContent, n: s.querySelectorAll('.regmap-stn').length }; });
      assert.ok(got.detail, 'Boston is on the map'); assert.ok(got.n > 5, 'the map has its stations');
      assert.ok(!/kalshi|¢/i.test(got.text), 'a market tag on the map at ' + width + ' px'); assert.ok(!got.amber, 'a station in the market frame at ' + width + ' px');
      assert.ok(!/kalshi|¢/i.test(got.detail), 'market prices in a station\'s report'); assert.ok(!/kalshi/i.test(got.page), 'Kalshi in the words around the map');
      console.log('PASS weather only on the regional map at ' + width + ' px (' + got.n + ' stations)'); await p.close();
    }
    assert.equal(asked.length, 0, 'a map asked Kalshi for prices'); assert.deepEqual(errors, []);
    console.log('PASS no request to Kalshi from a map');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
