'use strict';
/* The snow range and odds map (loadEs in app.js), v3.225.1. It asked GribStream for each of the ECMWF ensemble's 50 members' own column of temperatures: 3,150
   credits for one look at 72 hours. The members now give their snowfall and their 2 m temperature, and one column comes from the main run. Held here, on a made-up
   storm: what a look costs; a colder and a warmer half of the members keep ratios of their own; every hour is from one run while a new one is arriving (a total is
   the end less the start, so hours from two runs give a wrong one); a dry map is not paid for twice; the column's stand-ins, and the map says when there is none.
   No network.
     node tests/check_ens.cjs <base url> */
const assert = require('node:assert/strict'), { launch } = require('./lib.cjs');
let n = 0, bad = 0; const step = async (t, f) => { try { const x = await f(); console.log('  ok    ' + t + (x ? '  (' + x + ')' : '')); } catch (e) { bad++; console.log('  FAIL  ' + t + '\n        ' + String(e && e.message || e).split('\n').slice(0, 6).join('\n        ')); } n++; };
function fixture() {
  const HR = 36e5, old = Math.floor((Date.now() - 9 * HR) / (12 * HR)) * 12 * HR, E = window.EX = { asked: [], old, fresh: 0, dry: false, out: {} };
  currentLat = 43.1117; currentLon = -88.4993; window.locTimezone = 'America/Chicago'; _lastLoc = _lastName = 'Oconomowoc, WI'; window.gsServerToken = true; try { gsServerToken = true; } catch (e) { /* a const elsewhere */ }
  /* A tenth of an inch of water every 12 hours. The main run's warmest air is 268 K, at 850 mb (15.16 to 1); its 2 m temperature is 265 K. The first 25 members agree with it, the
     others are 3 degrees warmer at the ground (12.16 to 1 once the column is moved with them). A run still arriving (E.fresh) has only its first 30 hours, and ten times the snow. */
  window.gsPost = async (m, b) => { const M = b.members || [null], T = b.timesList ? b.timesList.map((x) => Date.parse(x)) : [], P = b.coordinates || []; E.asked.push({ m, vars: b.variables.map((v) => v.name + ' ' + v.level), members: M.length, times: T.length, pts: P.length, asOf: b.asOf || null, cost: T.length * b.variables.length * M.length * Math.ceil(P.length / 500) });
    if (E.out[m]) throw new Error('nothing came back'); const out = []; if (!/^ifs/.test(m)) return out;
    T.forEach((t) => { const run = E.fresh && t <= E.fresh + 30 * HR && !(b.asOf && Date.parse(b.asOf) < E.fresh) ? E.fresh : E.old, at = new Date(run).toISOString().replace('.000Z', 'Z'); M.forEach((k) => { const sf = E.dry ? 0 : 0.00254 * (run === E.fresh ? 10 : 1) * (t - run) / (12 * HR); if (b.filter && sf <= 0.00001) return;
      P.forEach((p) => { const r = { forecasted_at: at, forecasted_time: new Date(t).toISOString().replace('.000Z', 'Z'), lat: p.lat, lon: p.lon, name: p.name }; if (k != null) r.member = k; b.variables.forEach((v) => { r[v.alias] = v.name === 'sf' ? sf : v.name === 'sp' ? 100000 : v.name === '2t' ? (k > 25 ? 268 : 265) : v.level === 'pl 850' ? (k > 25 ? 271 : 268) : 255; }); out.push(r); }); }); });
    return out; };
  E.show = async (es, ek) => { E.asked = []; Object.assign(REGMAP._st, { es, ek }); REGMAP.pick('ecsnow'); REGMAP.load(false); const s = document.getElementById('regMapStage'); await new Promise((ok) => setTimeout(ok, 60)); for (let i = 0; i < 300 && (s.classList.contains('is-loading') || !s.querySelector('svg.regmap-svg')); i++) await new Promise((ok) => setTimeout(ok, 100));
    const v = REGMAP._view(), g = v.field && v.field.grid, q = E.asked.filter((a) => /^ifsenfo/.test(a.m) || a.pts > 100 || a.vars.length > 6); return { title: v.title, sub: v.sub2 || '', empty: v.empty || '', pts: v.pts.map((p) => p.v).filter((x) => x != null), max: g && g.max, asked: q, cost: q.reduce((x, a) => x + a.cost, 0) }; };
  E.again = () => { currentLat += 0.02; };   // another place, so nothing kept is used
}
(async () => {
  const base = (process.argv[2] || '').replace(/\/$/, ''); if (!base) { console.log('usage: node tests/check_ens.cjs <base url>'); process.exit(2); }
  const b = await launch(false), p = await b.newPage({ viewport: { width: 1180, height: 820 }, serviceWorkers: 'block' }), errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => typeof REGMAP !== 'undefined' && typeof EC01 !== 'undefined');
  await p.evaluate(() => { let e = document.getElementById('regMapCard'); while (e && e !== document.body) { e.classList.remove('hidden'); e.style.display = 'block'; e = e.parentElement; } }); await p.evaluate(fixture);
  const show = (es, ek) => p.evaluate(([es, ek]) => EX.show(es, ek), [es, ek]), set = (o) => p.evaluate((o) => { Object.assign(EX, { fresh: 0, dry: false, out: {} }, o); EX.again(); }, o), all = (r, x, m) => { assert.ok(r.pts.length > 5, m + ': ' + r.pts.length + ' places'); r.pts.forEach((v) => assert.ok(Math.abs(v - x) < 0.05, `${m}: ${v}, not ${x}`)); };
  await step('72 hours costs under 800 credits: two fields of the members, one column of the main run', async () => { const r = await show('72', 'p50'); assert.ok(r.cost <= 800, r.cost + ' credits'); const e = r.asked.filter((a) => a.members === 50); assert.equal(e.length, 1); assert.deepEqual(e[0].vars, ['sf sfc', '2t sfc']); assert.equal(r.asked.filter((a) => a.members === 1 && a.pts > 100).length, 1); return r.cost + ' credits'; });
  await step('24 hours under 350, 5 days under 1,250', async () => { await set({}); const a = await show('24', 'p50'), z = await show('120', 'p50'); assert.ok(a.cost <= 350, a.cost + ' for 24 hours'); assert.ok(z.cost <= 1250, z.cost + ' for 5 days'); return a.cost + ' and ' + z.cost; });
  await step('the colder half of the members keeps its fluffier snow, the warmer half its wetter', async () => { await set({}); all(await show('72', 'p90'), 0.6 * 15.16, 'the high end'); all(await show('72', 'p10'), 0.6 * 12.16, 'the low end'); const o = await show('72', 'x8'); all(o, 50, 'the chance of 8 inches'); });
  await step('while a new run is arriving every hour is still from the run before', async () => { const f = await p.evaluate(() => Math.ceil(Date.now() / 216e5) * 216e5 - 12 * 36e5); const was = await p.evaluate(() => EX.old); await set({ fresh: f, old: Math.min(was, f - 12 * 36e5) }); try { all(await show('72', 'p90'), 0.6 * 15.16, 'the high end'); } finally { await p.evaluate((o) => { EX.old = o; }, was); } });   // the run before is the run before: from 21 to 24 UTC, and 9 to 12, the two were one and the same (29 December 2026)
  await step('a dry map says so, and is not paid for twice', async () => { await set({ dry: true }); const r = await show('72', 'p50'); assert.match(r.empty, /No member has measurable snow/); assert.ok(r.cost <= 800, r.cost + ' credits'); });
  await step('with no tenth-degree column the quarter-degree one stands in', async () => { await set({ out: { ifsoper0p1: 1 } }); const r = await show('72', 'p90'); all(r, 0.6 * 15.16, 'the high end'); assert.ok(r.asked.some((a) => a.m === 'ifsoper')); });
  await step('with no tenth-degree members, both are the quarter-degree ones', async () => { await set({ out: { ifsenfo0p1: 1 } }); const r = await show('72', 'p10'); all(r, 0.6 * 12.16, 'the low end'); assert.ok(!r.asked.some((a) => a.m === 'ifsoper0p1' && a.pts > 100)); });
  await step('with no column at all the snow is at 10 to 1, and the map says so', async () => { await set({ out: { ifsoper0p1: 1, ifsoper: 1 } }); const r = await show('72', 'p90'); all(r, 6, 'the high end'); assert.match(r.sub, /10 to 1/); });
  await step('no errors on the page', async () => assert.deepEqual(errors, []));
  await b.close(); console.log((bad ? 'FAIL ' : 'PASS ') + (n - bad) + ' of ' + n + ' checks: the ensemble snow map'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
