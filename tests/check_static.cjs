'use strict';
/* Checks that need no browser and no network: the files a release is made of agree with each other.
   Usage: node tests/check_static.cjs [site root]   -> exit 0 when all pass, 1 otherwise */
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const results = [];
const check = (name, fn) => { try { const note = fn(); results.push([true, name, note || '']); } catch (e) { results.push([false, name, String(e.message || e).split('\n')[0].slice(0, 300)]); } };
const must = (ok, why) => { if (!ok) throw new Error(why); };

check('app.js parses', () => { execFileSync(process.execPath, ['--check', path.join(root, 'app.js')], { stdio: 'pipe' }); });
check('_worker.js parses as a module', () => { execFileSync(process.execPath, ['--check', '--input-type=module'], { input: read('_worker.js'), stdio: 'pipe' }); });
check('sw.js parses', () => { execFileSync(process.execPath, ['--check', path.join(root, 'sw.js')], { stdio: 'pipe' }); });

/* A release carries its number in four places, bumped by hand. A page that asks for app.js?v=<old> can be handed a cached
   older script, and /api/health would name a version the page is not running. */
check('the version is the same in all four places', () => {
  const app = (/var APP_VERSION = '([^']+)'/.exec(read('app.js')) || [])[1], worker = (/const VERSION = '([^']+)'/.exec(read('_worker.js')) || [])[1];
  const html = read('index.html'), css = (/href="\/app\.css\?v=([^"]+)"/.exec(html) || [])[1], js = (/src="\/app\.js\?v=([^"]+)"/.exec(html) || [])[1];
  must(app && worker && css && js, 'a version stamp is missing: app.js ' + app + ', _worker.js ' + worker + ', index.html css ' + css + ' and js ' + js);
  must(app === worker && app === css && app === js, 'they differ: app.js ' + app + ', _worker.js ' + worker + ', index.html app.css?v=' + css + ' and app.js?v=' + js);
  return app;
});
/* v3.171.1: a file asked for by version is kept for a year, so it must be that version. While a release goes out the new page can be answered by the
   old deployment for a few seconds; on the day of v3.171.0 that put the old code under the new version's name, where a browser would have kept it. */
check('a file is kept for a year only under its own version', () => {
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'worker-')), f = path.join(dir, 'w.mjs'); fs.writeFileSync(f, read('_worker.js'));
  const v = /const VERSION = '([^']+)'/.exec(read('_worker.js'))[1];
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', `import w from ${JSON.stringify('file://' + f)}; const ask = async p => (await w.fetch(new Request('https://x.test' + p), { ASSETS: { fetch: async () => new Response('x') } }, { waitUntil() {} })).headers.get('cache-control'); console.log(JSON.stringify([await ask('/app.js?v=${v}'), await ask('/app.css?v=${v}'), await ask('/app.js?v=99.0.0'), await ask('/app.css?v=99.0.0')]));`], { encoding: 'utf8' });
  const [a, b, c, d] = JSON.parse(out.trim().split('\n').pop());
  must(/immutable/.test(a) && /immutable/.test(b), 'its own version is not kept: ' + a + ' / ' + b); must(c === 'no-store' && d === 'no-store', 'another version is kept: ' + c + ' / ' + d);
});

/* v3.159.0: the US map and Severe live draw NOAA's national radar mosaic from opengeo, through the Worker, which passes only
   the paths it names. If its rule loses this one the map falls back to the slower mosaic and says only that the radar is old. */
check('the Worker passes the national radar mosaic, and only named radar paths', () => {
  const m = /kind === 'opengeo' && !\/(.+?)\/\.test\(rest\)/.exec(read('_worker.js')); must(m, 'the opengeo rule is not where it was in _worker.js');
  const re = new RegExp(m[1]);
  must(re.test('geoserver/conus/conus_bref_qcd/ows'), 'the national mosaic is refused');
  must(re.test('geoserver/kmkx/ows'), 'a single radar is refused');
  ['geoserver/conus/conus_cref_qcd/ows', 'geoserver/conus/ows', 'geoserver/web/', 'geoserver/kmkx/ows/x', 'geoserver/rest/workspaces'].forEach((p) => must(!re.test(p), 'the rule now passes ' + p));
  must(read('app.js').indexOf('/geoserver/conus/conus_bref_qcd/ows') >= 0, 'app.js no longer asks for the national mosaic');
});

/* v3.159.0: the Radar and Satellite screens look for a newer scan every minute. The Worker and the browser each keep a map
   server's answer for two minutes, so the list of scan times is asked for with the half-minute in its address; without it
   the screen learns of a scan up to four minutes late. */
check('the lists of radar and satellite times are asked for fresh', () => {
  const n = (read('app.js').match(/request=GetCapabilities&_=' \+ Math\.floor\(Date\.now\(\) \/ \d+\)/g) || []).length;
  must(n >= 3, 'only ' + n + ' of the three lists (one radar, the satellite, the national mosaic) carry the time in their address');
});

check('the radar worker unpacks with the page\'s own code', () => {   // v3.175.0
  const cut = f => { const s = read(f), i = s.indexOf('var BZ2 = (function () {'); return i < 0 ? '' : s.slice(i, s.indexOf('\n})();', i) + 6); }, a = cut('app.js'), w = cut('radar-worker.js');
  must(a.length > 3000 && a === w, 'BZ2 in radar-worker.js is not the same as in app.js: copy it over'); must(read('app.js').indexOf("new Worker('/radar-worker.js?v=' + APP_VERSION)") >= 0, 'app.js no longer asks for radar-worker.js with its version');
});
check('grib-worker.js parses, and app.js asks for it with its version', () => { execFileSync(process.execPath, ['--check', path.join(root, 'grib-worker.js')], { stdio: 'pipe' }); must(read('app.js').indexOf("new Worker('/grib-worker.js?v=' + APP_VERSION)") >= 0, 'app.js no longer asks for grib-worker.js with its version'); });
/* v3.174.0: the severe portal's files and the map library are fetched by app.js and severe.js, with the version, only when the portal opens. */
check('severe.js parses, and the portal\'s files and map library are where they are asked for', () => {
  execFileSync(process.execPath, ['--check', path.join(root, 'severe.js')], { stdio: 'pipe' }); ['vendor/maplibre-gl.js', 'vendor/maplibre-gl-worker.js'].forEach(f => execFileSync(process.execPath, ['--check', '--input-type=module'], { input: read(f), stdio: 'pipe', maxBuffer: 1 << 26 }));
  const a = read('app.js'), s = read('severe.js'), lib = (/maplibre-gl-js\/blob\/v([\d.]+)\//.exec(read('vendor/maplibre-gl.js')) || [])[1]; must(a.indexOf("'/severe.css' + v") >= 0 && a.indexOf("'/severe.js' + v") >= 0 && read('severe.css').length > 5000, 'app.js no longer loads /severe.js and /severe.css with its version');
  must(s.indexOf("'/vendor/maplibre-gl.js' + v") >= 0 && s.indexOf("'/vendor/maplibre-gl-worker.js' + v") >= 0, 'severe.js no longer loads the map library from /vendor/'); must(lib && s.indexOf('MapLibre GL JS ' + lib) >= 0, 'severe.js names another version of the map library than the one in /vendor/ (' + lib + ')');
  must(/Redistribution/.test(read('vendor/maplibre-gl-LICENSE.txt')), 'the map library\'s licence is missing'); must(!/sourceMappingURL/.test(read('vendor/maplibre-gl.js').slice(-300)), 'the map library points at a source map that is not here'); return 'MapLibre GL JS ' + lib;
});
/* v3.142.0: Terminal TV's two files are not named in index.html: app.js fetches them, with its version, only for #tv. */
check('tv.js parses, and Terminal TV\'s files are where app.js asks for them', () => {
  execFileSync(process.execPath, ['--check', path.join(root, 'tv.js')], { stdio: 'pipe' });
  must(fs.existsSync(path.join(root, 'tv.css')), 'tv.css is missing');
  const a = read('app.js'); must(a.indexOf("'/tv.js?v=' + APP_VERSION") >= 0 && a.indexOf("'/tv.css?v=' + APP_VERSION") >= 0, 'app.js no longer loads /tv.js and /tv.css with its version');
});
/* v3.143.0: every music track Terminal TV lists is in the repository, and is an MP3 of a sane size (Cloudflare Pages serves files up to 25 MiB). */
check('Terminal TV\'s music tracks are all there', () => {
  const list = (/var TRACKS = \[([^\]]*)\]/.exec(read('tv.js')) || [])[1]; must(list, 'no TRACKS list in tv.js');
  const files = (list.match(/'\/music\/[^']+'/g) || []).map(x => x.slice(1, -1)); must(files.length, 'the TRACKS list is empty');
  files.forEach(f => { const p = path.join(root, f); must(fs.existsSync(p), f + ' is missing'); const st = fs.statSync(p), head = fs.readFileSync(p).subarray(0, 3).toString('latin1');
    must(st.size > 100000 && st.size < 25 * 1048576, f + ' is ' + st.size + ' bytes'); must(head === 'ID3' || (head.charCodeAt(0) === 0xFF), f + ' does not look like an MP3'); });
  // v3.168.2: only what is listed is there. Two synthesised themes and a generated track had come in that the owner had not asked to keep, and everything in the folder is public.
  fs.readdirSync(path.join(root, 'music')).forEach(f => must(files.includes('/music/' + f), 'music/' + f + ' is played by nothing'));
  return files.length + ' track' + (files.length === 1 ? '' : 's');
});

/* v3.169.0: every screen Terminal TV can show has a spoken name, the file for it is there, and no other file is. */
check('every Terminal TV screen has its spoken name', () => {
  const src = read('tv.js'), body = (/var TITLES = \{([\s\S]*?)\n  \};/.exec(src) || [])[1]; must(body, 'no TITLES in tv.js');
  const T = Function('return {' + body + '}')(), ids = new Set([...src.matchAll(/id: *'([a-zA-Z0-9]+)', *title: *'/g)].map(m => m[1])); must(ids.size > 45, 'only ' + ids.size + ' screens found');
  /* v3.173.0: the tornado coverage has none on purpose: the narrator is quiet under an urgent warning, and must stay so. */
  must(/TORN\.on\(\)\) return 'Narrator: quiet during an urgent warning\.'/.test(src), 'the narrator is not held quiet during the tornado coverage'); must(!T.tornado, 'the tornado coverage has a spoken name'); ids.delete('tornado');
  must(!T.night && /var NIGHT = \{ title: 'Overnight', id: 'night'/.test(src), 'the overnight screen has a spoken name, or is not where it was');   // v3.183.0: nothing is read aloud on a quiet night
  must(!T.fog === /\{ title: 'The fog', id: 'fog'/.test(src), 'the fog screen (v3.222.0) has a spoken name now: list it like the others');   // silent until its name is recorded
  ids.forEach(id => must(T[id], id + ' has no spoken name'));
  const want = new Set(['the-narrator-is-on.mp3', ...Object.values(T).map(t => t.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '') + '.mp3')]), have = fs.readdirSync(path.join(root, 'voice'));
  want.forEach(f => { must(have.includes(f), 'voice/' + f + ' is missing'); const b = fs.readFileSync(path.join(root, 'voice', f)); must(b.length > 4000 && b.length < 60000 && (b.subarray(0, 3).toString('latin1') === 'ID3' || b[0] === 0xFF), 'voice/' + f + ' is not a short MP3'); });
  have.forEach(f => must(want.has(f), 'voice/' + f + ' is played by nothing'));
  return ids.size + ' screens, ' + have.length + ' recordings';
});

check('every local file index.html asks for exists', () => {
  const html = read('index.html'), want = new Set();
  html.replace(/(?:src|href)="(\/[^"#?]+)(?:\?[^"]*)?"/g, (m, p) => { if (!/^\/(p|api|push)\//.test(p)) want.add(p); return m; });
  const missing = [...want].filter(p => p !== '/' && !fs.existsSync(path.join(root, p)));
  must(!missing.length, 'missing: ' + missing.join(', '));
  return want.size + ' files';
});

check('the map data files are whole', () => {
  const ov = JSON.parse(read('geo/us-overlay.json'));
  must(Array.isArray(ov.roads) && ov.roads.length > 1000, 'geo/us-overlay.json has ' + (ov.roads || []).length + ' roads');
  must(Array.isArray(ov.cities) && ov.cities.length > 1000, 'geo/us-overlay.json has ' + (ov.cities || []).length + ' cities');
  must(ov.roads.some(r => r[0] === 'i' && r[1] === '94') && ov.roads.some(r => r[0] === 'u'), 'no I-94 or no US routes in the road data');
  const man = JSON.parse(read('manifest.webmanifest')); must(man.name && man.icons && man.icons.length, 'the web manifest has no name or icons');
  return ov.roads.length + ' roads, ' + ov.cities.length + ' cities';
});

/* v3.184.0: the radar takes the wind farms off by where the turbines stand: geo/turbines.json, built by tools/turbines.py from the U.S. Geological
   Survey's turbine database. And the mosaic's colours, by which a picture's pixels are read as dBZ, are written twice (the severe portal's own copy in
   severe.js is loaded only when the portal is): the two must be the same list. */
check('the wind turbine map is whole, and the mosaic\'s colours are the same in both places', () => {
  const raw = read('geo/turbines.json'), t = JSON.parse(raw); let n = 0, last = -1e9;
  must(t.step === 0.01 && Array.isArray(t.rows) && /Wind Turbine Database/.test(t.source || ''), 'geo/turbines.json: step ' + t.step + ', source ' + t.source);
  t.rows.forEach((r) => { must(Number.isInteger(r[0]) && r[0] > last && Array.isArray(r[1]) && r[1].length, 'row ' + r[0] + ' is out of order or empty'); last = r[0]; must(r[1].every((x, i) => Number.isInteger(x) && (!i || x > 0)), 'row ' + r[0] + ' has a step that is not a whole number over 0'); n += r[1].length; });
  must(n === t.squares && n > 30000 && t.turbines > 70000, n + ' squares counted, ' + t.squares + ' claimed, ' + t.turbines + ' turbines');
  must(raw.length < 200 * 1024, 'geo/turbines.json is ' + Math.round(raw.length / 1024) + ' KB');
  const a = /var SCALE = '([0-9a-f]+)'/.exec(read('app.js')), s = /var SCALE = \{ og: '([0-9a-f]+)'/.exec(read('severe.js'));
  must(a && s && a[1] === s[1] && a[1].length === 1200, 'the mosaic\'s colour list in app.js (NATRAD) and in severe.js differ, or are not 200 colours');
  return n + ' squares, ' + Math.round(raw.length / 1024) + ' KB';
});

/* v3.161.0: the zone maps read one file a state under geo/zones/, built by tools/zones.py from the Weather Service's zone file.
   A state the start page offers must have its file, every zone code must be one the Weather Service uses (two letters, Z,
   three digits) and the index must agree with the files, or the state's map opens empty. */
check('the forecast-zone files are whole', () => {
  const dir = path.join(root, 'geo/zones'), idx = JSON.parse(read('geo/zones/index.json')), sts = Object.keys(idx);
  const need = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR'.split(' ');
  need.forEach((s) => must(idx[s] && fs.existsSync(path.join(dir, s + '.json')), 'no zone file for ' + s));
  let n = 0, bytes = 0;
  sts.forEach((s) => {
    const raw = fs.readFileSync(path.join(dir, s + '.json'), 'utf8'), t = JSON.parse(raw), g = t.objects && t.objects.zones && t.objects.zones.geometries; bytes += raw.length;
    must(t.type === 'Topology' && t.transform && Array.isArray(t.arcs) && Array.isArray(g) && t.bbox, s + '.json is not a whole topology');
    must(g.length === idx[s].n, s + '.json has ' + g.length + ' zones, the index says ' + idx[s].n);
    g.forEach((z) => { must(new RegExp('^' + s + 'Z\\d{3}$').test(z.id), s + '.json has a zone named ' + z.id); must(z.properties && z.properties.n && z.arcs && z.arcs.length, z.id + ' has no name or no shape'); });
    n += g.length;
  });
  const wi = JSON.parse(read('geo/zones/WI.json')).objects.zones.geometries.filter((z) => z.id === 'WIZ065')[0];
  must(wi && wi.properties.n === 'Waukesha' && wi.properties.w.indexOf('MKX') >= 0, 'WIZ065 is not Waukesha under MKX');
  must(bytes < 4.5e6, 'the zone files have grown to ' + Math.round(bytes / 1024) + ' KB');
  return sts.length + ' files, ' + n + ' zones, ' + Math.round(bytes / 1024) + ' KB';
});

/* v3.162.0: the home page's map of the country reads geo/zones/us.json, every zone of the states, DC, Puerto Rico and the Virgin
   Islands in one coarse file (tools/zones.py writes it with the state files). Each state's zones must all be in it, under the same
   codes, or a tap there lands on nothing; and it is the first thing the home page loads, so it must stay small. */
check('the national zone file matches the state files', () => {
  const raw = read('geo/zones/us.json'), t = JSON.parse(raw), g = t.objects && t.objects.zones && t.objects.zones.geometries, idx = JSON.parse(read('geo/zones/index.json'));
  must(t.type === 'Topology' && t.transform && Array.isArray(t.arcs) && Array.isArray(g) && t.bbox, 'us.json is not a whole topology');
  const have = {}; g.forEach((z) => { must(/^[A-Z]{2}Z\d{3}$/.test(z.id) && z.arcs && z.arcs.length, 'us.json has a zone ' + z.id + ' with no shape'); have[z.id] = 1; });
  let want = 0;
  Object.keys(idx).filter((s) => !/^(GU|AS|MP|FM|MH|PW)$/.test(s)).forEach((s) => { JSON.parse(read('geo/zones/' + s + '.json')).objects.zones.geometries.forEach((z) => { want++; must(have[z.id], z.id + ' is missing from us.json'); }); });
  must(g.length === want, 'us.json has ' + g.length + ' zones, the state files ' + want);
  must(raw.length < 800e3, 'us.json has grown to ' + Math.round(raw.length / 1024) + ' KB');
  return g.length + ' zones, ' + Math.round(raw.length / 1024) + ' KB';
});

/* Until v3.92.3 the highways came from a 2010 map and lacked every interstate opened since, I-41 through Wisconsin among
   them. tools/roads.py builds them from the Census Bureau's current file; this is the check that it was run and kept. */
check('the interstates are current', () => {
  const roads = JSON.parse(read('geo/us-overlay.json')).roads, have = new Set(roads.filter(r => r[0] === 'i').map(r => r[1]));
  const missing = ['41', '2', '11', '14', '22', '73', '269', '840', '894', '69E'].filter(n => !have.has(n));
  must(!missing.length, 'not in the road data: I-' + missing.join(', I-'));
  must(have.size >= 220, 'only ' + have.size + ' interstate routes in the road data');
  must(roads.every(r => r[2].length >= 4 && r[2].length % 2 === 0 && r[2].every(Number.isInteger)), 'a road in the data is not a list of whole-number points');
  return have.size + ' interstate routes';
});

/* Keys belong in Cloudflare as secrets, never in the repository (the whole of it is served as the site). */
check('no key or token is written into a tracked file', () => {
  let files;
  try { files = execFileSync('git', ['-C', root, 'ls-files'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter(Boolean); }
  catch (e) {   // not a git checkout (a build unpacked to a folder): read every file in it
    files = []; const walk = d => fs.readdirSync(path.join(root, d), { withFileTypes: true }).forEach(x => { const f = path.join(d, x.name); if (x.isDirectory()) { if (!/^(\.git|node_modules)$/.test(x.name)) walk(f); } else files.push(f); }); walk('');
  }
  const hits = [];
  files.filter(f => /\.(js|cjs|mjs|html|css|md|py|sh|json|webmanifest|txt)$/.test(f) && !/^geo\//.test(f)).forEach(f => {
    let text; try { text = read(f); } catch (e) { return; }
    const re = /(key|token|secret|authorization|password)['"]?\s*[:=]\s*['"][A-Za-z0-9_\-]{24,}['"]/gi; let m;
    while ((m = re.exec(text))) hits.push(f + ': ' + m[0].slice(0, 28) + '…');
  });
  must(!hits.length, hits.slice(0, 5).join('; '));
  return files.length + ' files read';
});

const bad = results.filter(r => !r[0]);
results.forEach(r => console.log((r[0] ? '  ok    ' : '  FAIL  ') + r[1] + (r[2] ? '  (' + r[2] + ')' : '')));
console.log(bad.length ? 'static: ' + bad.length + ' of ' + results.length + ' failed' : 'static: all ' + results.length + ' pass');
process.exit(bad.length ? 1 : 0);
