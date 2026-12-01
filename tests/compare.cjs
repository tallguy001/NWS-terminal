'use strict';
/* What a change did to the maps: draws every frame of the sweep in two builds and reports the frames that came out different.

   Both builds must be served by tests/server.py from one cache folder, so that they see exactly the same data and imagery
   and any difference is the code's. For each frame that differs it says what changed (place names lost or gained, route
   shields lost or gained, the colour key, the title) and saves a picture of each build's frame, side by side on one page.

   This is a report, not a gate: a change is meant to change something. It answers "did it change only what I meant it to?"

   Usage: node tests/compare.cjs <old base url> <new base url> <out dir> [--mode quick|full] [--width 1100] [--only ol|hr] [--shots 40]
   Exit: 0 when the comparison ran (whatever it found), 2 when it could not. */
const fs = require('fs'), path = require('path');
const { PLACES, QUICK, launch, openBare, frameList, products, draw } = require('./lib.cjs');
const args = process.argv.slice(2), [oldBase, newBase, outDir] = args;
const opt = (name, dflt) => { const i = args.indexOf('--' + name); return i > 0 ? args[i + 1] : dflt; };
const mode = opt('mode', 'quick'), width = +opt('width', 1100), only = opt('only', ''), maxShots = +opt('shots', 40);
if (!oldBase || !newBase || !outDir) { console.error('usage: node tests/compare.cjs <old base url> <new base url> <out dir> [--mode quick|full] [--width 1100] [--only ol|hr] [--shots 40]'); process.exit(2); }
const places = PLACES.slice(0, mode === 'full' ? PLACES.length : QUICK);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function bag(list) { const m = {}; list.forEach(x => { m[x] = (m[x] || 0) + 1; }); return m; }
function lost(a, b) { const B = bag(b), out = []; a.forEach(x => { if (B[x]) B[x]--; else out.push(x); }); return out; }   // in a, not in b (counting repeats)

function differences(o, n) {
  const oOk = o && !o.failed, nOk = n && !n.failed;   // the caller has dropped the frames neither build drew
  if (!oOk || !nOk) return ['drawn in one build only (old: ' + (oOk ? 'drawn' : (o && o.failed) || 'nothing') + '; new: ' + (nOk ? 'drawn' : (n && n.failed) || 'nothing') + ')'];
  const d = [], say = (what, a) => { if (a.length) d.push(what + ': ' + a.slice(0, 8).join(', ') + (a.length > 8 ? ' and ' + (a.length - 8) + ' more' : '')); };
  if (o.frame !== n.frame) d.push('the frame is ' + n.frame + ', was ' + o.frame);
  if (o.title !== n.title) d.push('title "' + o.title + '" became "' + n.title + '"');
  say('names lost', lost(o.names, n.names)); say('names gained', lost(n.names, o.names));
  say('interstate shields lost', lost(o.interstates, n.interstates)); say('interstate shields gained', lost(n.interstates, o.interstates));
  say('US route shields lost', lost(o.usRoutes, n.usRoutes)); say('US route shields gained', lost(n.usRoutes, o.usRoutes));
  if (o.keyXml !== n.keyXml) d.push('the colour key is drawn differently');
  if (o.under.length !== n.under.length) d.push('under the key: ' + o.under.length + ' before, ' + n.under.length + ' after');
  if (o.dotsUnder !== n.dotsUnder) d.push('city dots under the key: ' + o.dotsUnder + ' before, ' + n.dotsUnder + ' after');
  if (o.oldOrange !== n.oldOrange || o.yellowBorders !== n.yellowBorders || o.roadLines !== n.roadLines || o.oldTags !== n.oldTags) d.push('the road or border lines are drawn differently');
  return d.length ? d : null;
}

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await launch(false);
  const A = await openBare(browser, oldBase, width), B = await openBare(browser, newBase, width);
  const list = frameList(await products(B.page), places, mode, only), dead = new Set(), rows = [];
  const stage = f => f.kind === 'outlook' ? '#olMap-' + f.args[0] + ' .ol-stage' : '#hrMap-radar .hr-stage';
  const shoot = async (page, f, file) => {   // the imagery is given a few seconds to arrive, so the two pictures show the same thing
    await page.waitForFunction(sel => { const st = document.querySelector(sel); return st && Array.prototype.every.call(st.querySelectorAll('img'), im => im.complete); }, stage(f), { timeout: 8000 }).catch(() => {});
    await page.locator(stage(f)).screenshot({ path: path.join(outDir, file) });
  };
  let compared = 0, shots = 0;
  for (const f of list) {
    if (f.grp && dead.has(f.grp)) continue;
    const [o, n] = await Promise.all([draw(A.page, f).catch(e => ({ failed: String(e.message || e).slice(0, 80) })), draw(B.page, f)]);
    if (n && n.failed && f.grp) dead.add(f.grp);
    if ((!o || o.failed) && (!n || n.failed)) continue;
    compared++;
    const d = differences(o, n); if (!d) continue;
    const row = { label: f.label, d, img: null };
    if (shots < maxShots && o && !o.failed && n && !n.failed) { const id = String(++shots).padStart(3, '0'); await shoot(A.page, f, id + '-old.png'); await shoot(B.page, f, id + '-new.png'); row.img = id; }
    rows.push(row);
  }
  await browser.close();

  const html = '<!doctype html><meta charset="utf-8"><title>What changed</title><style>body{font:15px/1.45 system-ui,sans-serif;background:#0B0E14;color:#E6EAF2;margin:24px;max-width:1500px}h1{font-size:20px}h2{font-size:16px;margin:28px 0 4px}ul{margin:4px 0 10px;padding-left:20px;color:#B8C0CF}.pair{display:grid;grid-template-columns:1fr 1fr;gap:10px}.pair img{width:100%;border:1px solid #2A3142;border-radius:4px}.cap{font-size:12px;color:#8B95A8;text-transform:uppercase;letter-spacing:.06em}</style>' +
    '<h1>What changed between the two builds</h1><p>' + compared + ' frames drawn in both from the same data at ' + width + ' px; ' + rows.length + ' came out different.</p>' +
    rows.map(r => '<h2>' + esc(r.label) + '</h2><ul>' + r.d.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' + (r.img ? '<div class="pair"><div><div class="cap">Before</div><img src="' + r.img + '-old.png"></div><div><div class="cap">After</div><img src="' + r.img + '-new.png"></div></div>' : '')).join('');
  fs.writeFileSync(path.join(outDir, 'index.html'), html);
  fs.writeFileSync(path.join(outDir, 'changes.json'), JSON.stringify({ oldBase, newBase, mode, width, compared, rows }, null, 1));

  rows.slice(0, 30).forEach(r => console.log('  changed  ' + r.label + ': ' + r.d.join('; ')));
  if (rows.length > 30) console.log('  ... and ' + (rows.length - 30) + ' more');
  [['old', A.errors], ['new', B.errors]].forEach(([w, e]) => e.slice(0, 3).forEach(x => console.log('  script error in the ' + w + ' build: ' + x)));
  console.log('compare at ' + width + ' px (' + mode + '): ' + compared + ' frames drawn in both, ' + rows.length + ' differ' + (rows.length ? '; pictures and the list are in ' + path.join(outDir, 'index.html') : ''));
  process.exit(0);
})().catch(e => { console.error('compare could not run: ' + (process.env.NWST_DEBUG ? e && e.stack || e : e && e.message || e)); process.exit(2); });
