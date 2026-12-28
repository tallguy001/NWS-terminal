'use strict';
/* May this build go to main on the short tests? Only when everything it changes, against origin/main, is camera code:
     node tests/check_scope.cjs cams [ref]      (ref: what to compare with, default origin/main)
     node tests/check_scope.cjs tv [ref]        the same for Terminal TV: tv.js and tv.css, which the app loads only on TV's own address (loadTV in app.js)
   Every changed line, as it was and as it is, has to lie in one of the blocks below or be the release's version number. Anything
   else needs the full run. Uncommitted changes count. Exit 0 when it may, 1 when it may not. */
const { execFileSync } = require('child_process'), fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
const git = (...a) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8', maxBuffer: 1 << 28 });
/* file -> blocks, each [its first line, its last line]; the last line is the first match after the first */
const CAMS = {
  'app.js': [[/^var CAMS = \(function/, /^\}\)\(\);/]],
  'tv.js': [[/^  var CAMTV = \(function/, /^  \}\)\(\);/]],
  '_worker.js': [[/^const LIVE_CHANNELS = \{/, /^\};/], [/^const LIVECAMS = \[/, /^\];/]],
  'index.html': [[/^    <div id="section-cams"/, /^    <\/div>/], [/^    <!-- LIVE CAMS SECTION/, /^    <\/div>/]],
};
const LINES = {   // single lines a camera release changes elsewhere
  'app.js': [/^var APP_VERSION = '[\d.]+';/], '_worker.js': [/^const VERSION = '[\d.]+';/, /^  "frame-src [^"]*",/], 'index.html': [/^<link rel="stylesheet" href="\/app\.css\?v=[\d.]+">$/, /^<script src="\/app\.js\?v=[\d.]+" defer><\/script>$/],
};
const TV = /^tv\.(js|css)$/;
const FREE = [/^tests\//, /^tools\/cam-look\.json$/, /^(README|CLAUDE)\.md$/];   // not part of the app

const WHAT = { cams: 'camera code', tv: 'Terminal TV' };
function spans(lines, blocks) {
  return blocks.map(([a, z]) => { const s = lines.findIndex(l => a.test(l)); if (s < 0) throw new Error('a camera block was not found: ' + a); const e = lines.findIndex((l, i) => i > s && z.test(l)); if (e < 0) throw new Error('a camera block has no end: ' + a); return [s + 1, e + 1]; });
}
function outside(file, was, is, diff, kind) {   // the changed lines of one file that are not camera code
  const out = [], side = [was.split('\n'), is.split('\n')], sp = side.map(l => kind === 'tv' ? [] : spans(l, CAMS[file]));
  for (const m of diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)) [[+m[1], m[2] === undefined ? 1 : +m[2]], [+m[3], m[4] === undefined ? 1 : +m[4]]].forEach(([from, n], s) => {
    for (let i = from; i < from + n; i++) { const t = side[s][i - 1]; if (!sp[s].some(([a, z]) => i > a && i < z) && !(LINES[file] || []).some(r => r.test(t))) out.push(file + ':' + i + (s ? '' : ' (as it was)') + '  ' + t.trim().slice(0, 90)); }
  });
  return out;
}
function check(ref, kind) {
  const names = git('diff', '--name-only', '--no-renames', ref).split('\n').concat(git('ls-files', '--others', '--exclude-standard').split('\n')).filter(Boolean), bad = [];
  for (const f of new Set(names)) {
    if (FREE.some(r => r.test(f)) || (kind === 'tv' && TV.test(f) && fs.existsSync(path.join(root, f)))) continue;
    if (!CAMS[f] || !fs.existsSync(path.join(root, f))) { bad.push(f + ' is not ' + WHAT[kind]); continue; }
    bad.push(...outside(f, git('show', ref + ':' + f), fs.readFileSync(path.join(root, f), 'utf8'), git('diff', '-U0', '--no-ext-diff', '--no-color', ref, '--', f), kind));
  }
  return { names, bad };
}
if (require.main === module) {
  const kind = process.argv[2]; if (!WHAT[kind]) { console.error('usage: node tests/check_scope.cjs cams|tv [ref]'); process.exit(2); }
  let r; const ref = process.argv[3] || 'origin/main'; try { r = check(ref, kind); } catch (e) { console.log('  FAIL  ' + String(e.message).split('\n')[0]); process.exit(1); }
  if (r.bad.length) { console.log('  FAIL  this build changes more than ' + WHAT[kind] + ', so it needs the full tests/run.sh:\n        ' + r.bad.slice(0, 12).join('\n        ') + (r.bad.length > 12 ? '\n        and ' + (r.bad.length - 12) + ' more' : '')); process.exit(1); }
  console.log('  ok    against ' + ref + ' only ' + WHAT[kind] + ' changed  (' + (r.names.length ? [...new Set(r.names)].join(', ') : 'no files') + ')');
}
