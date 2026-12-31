// The Worker's live-camera code (/api/livecams), run in Node with YouTube and the YouTube Data API played by this script: no
// network, no key. Added in v3.103.0 after a fault that reached the live site in v3.102.0: YouTube's search was trusted to list
// every live stream on a channel, it missed cameras past the first page of a Live tab (Boston and Maine Live's Boston cameras),
// and a camera it missed would have been called off the air. Each registered camera is now checked by its own stream id.
//
//   node tests/check_livecams.cjs [site folder]
const fs = require('fs'), os = require('os'), path = require('path');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const KEY = 'test-key-1';   // a stand-in: the Data API here is this script
const results = [];
const check = async (name, fn) => { try { const note = await fn(); results.push([true, name, note || '']); } catch (e) { results.push([false, name, String(e.message || e).split('\n')[0].slice(0, 300)]); } };
const must = (ok, why) => { if (!ok) throw new Error(why); };

// A Live tab as YouTube serves it, reduced to what the Worker reads: one tile per stream, and a continuation when there is more.
const tile = (s) => '"lockupViewModel":{"contentImage":{},"contentId":"' + s.vid + '","lockupMetadataViewModel":{"title":{"content":' + JSON.stringify(s.title) + '}}' + (s.live ? ',"badge":"THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE"' : '') +
  (s.upcoming ? ',"badges":[{"thumbnailBadgeViewModel":{"text":"Upcoming","badgeStyle":"THUMBNAIL_OVERLAY_BADGE_STYLE_DEFAULT"}}],"metadataParts":[{"text":{"content":"Scheduled for 12/6/26, 8:55 AM"}}]' : '') + '},';
const page = (streams, more) => '<html><script>var ytInitialData = {' + streams.map(tile).join('') + (more ? '"continuationCommand":{"token":"next"}' : '') + '};</script></html>';

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nwst-livecams-'));
  const mod = path.join(tmp, 'worker.mjs');
  fs.writeFileSync(mod, fs.readFileSync(path.join(root, '_worker.js'), 'utf8') + '\nexport { LIVECAMS, LIVE_CHANNELS, livePick, liveMem, avwxTrim };\n');
  const pages = {}, calls = { search: 0, videos: 0, ids: [] }, api = { mode: 'ok', live: new Set() };
  globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
  globalThis.fetch = async (u) => {
    u = String(u);
    const m = /youtube\.com\/channel\/([\w-]+)\/streams/.exec(u);
    if (m) return pages[m[1]] ? new Response(pages[m[1]], { status: 200 }) : new Response('', { status: 404 });
    if (u.startsWith('https://www.googleapis.com/youtube/v3/')) {
      must(u.includes('key=' + KEY), 'the Data API was called without the key');
      if (api.mode === 'quota') return new Response(JSON.stringify({ error: { code: 403, message: 'quota exceeded for ' + u, errors: [{ reason: 'quotaExceeded' }] } }), { status: 403 });
      if (u.includes('/search?')) { calls.search++; return new Response('{"items":[]}'); }   // what v3.102.0 relied on: a search that finds nothing
      if (u.includes('/videos?')) {
        calls.videos++; const ids = new URL(u).searchParams.get('id').split(','); calls.ids.push(...ids);
        return new Response(JSON.stringify({ items: ids.map((id) => ({ id, snippet: { title: 'stream ' + id, liveBroadcastContent: api.live.has(id) ? 'live' : 'none' } })) }));
      }
    }
    throw new Error('unexpected request: ' + u.replace(/key=[^&]*/, 'key=…'));
  };
  const W = await import('file://' + mod);
  const { LIVECAMS, LIVE_CHANNELS, livePick, liveMem, avwxTrim } = W;
  const reset = () => { for (const k of Object.keys(liveMem)) delete liveMem[k]; calls.search = calls.videos = 0; calls.ids = []; api.mode = 'ok'; };
  const ask = async (lat, lon, r, env) => {
    const res = await W.default.fetch(new Request(`https://nws.test/api/livecams?lat=${lat}&lon=${lon}&r=${r}`, { headers: { 'Sec-Fetch-Site': 'same-origin' } }), env, { waitUntil: (p) => p });
    const text = await res.text(); must(res.status === 200, '/api/livecams answered ' + res.status + ': ' + text.slice(0, 120));
    return { text, d: JSON.parse(text) };
  };
  const cam = (d, key) => { const c = d.cams.find((x) => x.id === key); must(c, key + ' is missing from the answer'); return c; };

  /* v3.211.0: which way a camera looks. Nothing on the screen without evidence on file (tools/cam-look.json), and nothing on file that the screen does not say. */
  await check('every direction the app gives a camera has its evidence on file, and none is at odds with the camera\u2019s own name (v3.211.0)', () => {
    const E = JSON.parse(fs.readFileSync(path.join(root, 'tools', 'cam-look.json'), 'utf8')), app = fs.readFileSync(path.join(root, 'app.js'), 'utf8'), from = app.indexOf('var WVCAMS = [');
    const wv = [...app.slice(from, app.indexOf('].map(', from)).matchAll(/\{ id: '(wv-[\w-]+)'[^\n]*?title: '((?:[^'\\]|\\.)*)'[^\n]*?lon: [-\d.]+(?:, look: '([^']*)')?/g)].map((m) => ({ key: m[1], title: m[2], look: m[3] }));
    const wvn = (app.slice(from, app.indexOf('].map(', from)).match(/\{ id:/g) || []).length, uids = [...app.slice(from, app.indexOf('].map(', from)).matchAll(/ uid: '([0-9a-f]{32})'/g)].map((m) => m[1]);
    must(wv.length === wvn && wvn >= 89 && uids.length === wvn && new Set(uids).size === wvn && new Set(wv.map((c) => c.key)).size === wvn, wv.length + ' of ' + wvn + ' station cameras read, or one is listed twice');
    const at = app.indexOf('var IPCCAMS = ['), ipc = [...app.slice(at, app.indexOf('].map(', at)).matchAll(/\{ id: '(ipc-[\w-]+)', alias: '([0-9a-f]{13})', title: '([^']*)', town: '[^']+, [A-Z]{2}', lat: [\d.]+, lon: -[\d.]+(?:, look: '([^']*)')?, owner: '[^']+', ownerUrl: 'https:\/\/[^']+' \}/g)].map((m) => ({ key: m[1], alias: m[2], title: m[3], look: m[4] }));   // v3.213.0: ipcamlive cameras
    must(ipc.length === (app.slice(at, app.indexOf('].map(', at)).match(/\{ id:/g) || []).length && ipc.length >= 3 && new Set(ipc.map((c) => c.alias)).size === ipc.length, 'an ipcamlive camera is malformed or listed twice');
    const all = LIVECAMS.concat(wv, ipc), K = 'N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW'.split(' '), say = { north: 0, northeast: 2, east: 4, southeast: 6, south: 8, southwest: 10, west: 12, northwest: 14 };
    for (const c of all) {
      const e = E[c.key], v = c.look; must(v === undefined ? !e : e && e.look === v, c.key + ': the list says ' + v + ', the evidence ' + (e && e.look)); if (v === undefined) continue;
      must(v === 'turns' || K.includes(v.replace(/^~/, '')), c.key + ': ' + v); must(['seen', 'sun', 'said'].includes(e.by) && e.note.length > 5, c.key + ' has no evidence');
      const m = /\b(?:looking|toward the) (north|south)?(east|west)?\b|\b(north|south)?(east|west)? view\b|\((north|south)?(east|west)?\)$/i.exec(c.title || ''), w = m && m.slice(1).filter(Boolean).join('').toLowerCase();
      if (w && v !== 'turns') { const d = Math.abs(say[w] - K.indexOf(v.replace(/^~/, ''))); must(Math.min(d, 16 - d) <= 2, c.key + ' (' + c.title + ') is said to look ' + v); }
    }
    must(Object.keys(E).every((k) => all.some((c) => c.key === k)), 'evidence for a camera that is not listed'); return Object.keys(E).length + ' of ' + all.length + ' cameras';
  });
  await check('the page may show every camera player the app and Terminal TV open (v3.213.0)', () => {
    const csp = /"frame-src ([^"]+)"/.exec(fs.readFileSync(path.join(root, '_worker.js'), 'utf8'))[1].split(' '), hosts = new Set();
    for (const f of ['app.js', 'tv.js']) for (const m of fs.readFileSync(path.join(root, f), 'utf8').matchAll(/(https:\/\/[\w.]+)\/(?:widgets\/stream\/frame|player\/player)\.php/g)) hosts.add(m[1]);
    must(hosts.size === 2, 'players read: ' + [...hosts]); for (const h of hosts) must(csp.includes(h), h + ' is not in frame-src'); return [...hosts].join(', ');
  });
  await check('/api/livecams passes the direction on, and an empty one where it is not settled (v3.211.0)', async () => {
    reset(); const { d } = await ask(43.05, -87.95, 60, { YOUTUBE_API_KEY: KEY }); let n = 0, no = 0;
    for (const x of d.cams) { const c = LIVECAMS.find((y) => y.key === x.id); must(x.look === (c.look || ''), x.id + ': ' + x.look); if (x.look) n++; else no++; }
    must(n && no, n + ' with, ' + no + ' without'); return n + ' with, ' + no + ' without, around Milwaukee';
  });
  await check('every camera is whole and in the United States, with its own key and stream id', () => {
    const keys = new Set(), vids = new Set();
    for (const c of LIVECAMS) {
      must(LIVE_CHANNELS[c.ch], c.key + ' names no known channel (' + c.ch + ')');
      must(!keys.has(c.key), 'two cameras have the key ' + c.key); keys.add(c.key);
      must(/^[\w-]{11}$/.test(c.vid) && !vids.has(c.vid), c.key + ': stream id ' + c.vid + ' is malformed or used twice'); vids.add(c.vid);
      must(c.lat > 17 && c.lat < 72 && c.lon > -180 && c.lon < -64, c.key + ' sits outside the United States (' + c.lat + ', ' + c.lon + ')');
      must(c.tag && c.town && c.st && c.venue, c.key + ' lacks a tag, town, state or venue');
    }
    for (const [k, C] of Object.entries(LIVE_CHANNELS)) must(/^UC[\w-]{22}$/.test(C.id) && /^https:\/\/www\.youtube\.com\//.test(C.url), k + ': malformed channel');
    return LIVECAMS.length + ' cameras on ' + Object.keys(LIVE_CHANNELS).length + ' channels';
  });

  await check('no camera takes another camera’s stream: each finds its own title on a page of all its channel’s cameras', () => {
    const wrong = [];
    for (const ch of Object.keys(LIVE_CHANNELS)) {
      const cams = LIVECAMS.filter((c) => c.ch === ch);
      const streams = cams.map((c, i) => ({ vid: 'T' + String(i).padStart(10, '0'), title: (c.match ? c.match.split('|')[0] : c.town) + ' ' + c.tag + ' - live cam', live: true, of: c.key }));
      for (const c of cams) { const s = livePick(streams, c); if (!s || s.of !== c.key) wrong.push(c.key + ' took ' + (s ? s.of : 'nothing')); }
    }
    must(!wrong.length, wrong.slice(0, 6).join('; '));
  });

  // EarthCam's Live tab as it was on 2 Dec 2026: page one all live, more to load, and registered cameras past it.
  const EC = LIVE_CHANNELS.ec, ecCams = LIVECAMS.filter((c) => c.ch === 'ec'), PAST = ['ec-kc', 'ec-terminal'];
  const kc = LIVECAMS.find((c) => c.key === 'ec-kc'), terminal = LIVECAMS.find((c) => c.key === 'ec-terminal');
  const pageOne = ecCams.filter((c) => !PAST.includes(c.key)).map((c) => ({ vid: c.vid, title: 'EarthCam Live: ' + c.tag, live: true }));
  const ecPage = (more, extra) => { pages[EC.id] = page(pageOne.concat(extra || []), more); };

  await check('a camera past the first page of its channel’s Live tab is confirmed live by its own stream id (the v3.102.0 fault)', async () => {
    reset(); ecPage(true); api.live = new Set([kc.vid]);
    const { d } = await ask(kc.lat, kc.lon, 5, { YOUTUBE_API_KEY: KEY });
    must(cam(d, 'ec-kc').live === true, 'Kansas City came back live=' + cam(d, 'ec-kc').live);
    must(calls.search === 0, 'YouTube’s search was used (' + calls.search + ' calls, 100 units each)');
    const past = calls.ids.slice(-PAST.length);   // v3.198.0: first one call for the cameras asked for, then, as its titles are not theirs here, the channel is read and one more call for those past page one
    must(calls.videos === 2 && PAST.every((k) => past.includes(LIVECAMS.find((c) => c.key === k).vid)), 'expected the batched check, then one videos.list call for the ' + PAST.length + ' cameras past page one: ' + JSON.stringify(calls));
    return 'two calls, ' + calls.ids.length + ' ids, 2 units';
  });

  await check('a camera past the first page that the Data API says is not live is called off the air', async () => {
    reset(); ecPage(true); api.live = new Set([kc.vid]);
    const { d } = await ask(terminal.lat, terminal.lon, 1, { YOUTUBE_API_KEY: KEY });
    must(cam(d, 'ec-terminal').live === false, 'Terminal Tower came back live=' + cam(d, 'ec-terminal').live);
  });

  await check('without the key, a camera past the first page is "not checked", never "off the air"', async () => {
    reset(); ecPage(true);
    const { d } = await ask(kc.lat, kc.lon, 5, {});
    must(cam(d, 'ec-kc').live === null, 'Kansas City came back live=' + cam(d, 'ec-kc').live);
    must(calls.videos + calls.search === 0, 'the Data API was called without a key');
  });

  await check('when the Data API refuses, the camera is "not checked", a note says why, and no answer carries the key', async () => {
    reset(); ecPage(true); api.mode = 'quota';
    const { d, text } = await ask(kc.lat, kc.lon, 5, { YOUTUBE_API_KEY: KEY });
    must(cam(d, 'ec-kc').live === null, 'Kansas City came back live=' + cam(d, 'ec-kc').live);
    must((d.notes || []).some((n) => /quotaExceeded/.test(n) && n.includes(EC.name)), 'no note names the refusal: ' + JSON.stringify(d.notes));
    must(!text.includes(KEY), 'the key is in the answer');
  });

  await check('a whole first page needs no Data API call of its own, and a camera missing from it is off the air', async () => {
    reset(); ecPage(true, [{ vid: 'ENDEDstream', title: 'EarthCam Live: an ended stream', live: false }]); api.live = new Set([kc.vid]);
    const { d } = await ask(kc.lat, kc.lon, 5, { YOUTUBE_API_KEY: KEY });
    must(cam(d, 'ec-kc').live === false, 'Kansas City came back live=' + cam(d, 'ec-kc').live);
    must(calls.videos <= 1 && calls.search === 0, 'the Data API was called for a whole page, beyond the one batched check: ' + JSON.stringify(calls));
  });

  await check('a scheduled stream at the top of the Live tab does not make page one the whole list (the v3.138.0 fault: Boston and Maine Live’s Boston cameras called off the air)', async () => {
    reset(); api.live = new Set([kc.vid]);
    pages[EC.id] = page([{ vid: 'UPCOMING001', title: 'EarthCam Live: a stream scheduled days ago', live: false, upcoming: true }].concat(pageOne), true);
    const { d } = await ask(kc.lat, kc.lon, 5, { YOUTUBE_API_KEY: KEY });
    must(cam(d, 'ec-kc').live === true, 'Kansas City, past page one and live, came back live=' + cam(d, 'ec-kc').live);
    must(calls.videos === 2, 'the Data API was not asked about the cameras past page one: ' + JSON.stringify(calls));
    reset(); pages[EC.id] = page([{ vid: 'UPCOMING001', title: 'EarthCam Live: a stream scheduled days ago', live: false, upcoming: true }].concat(pageOne), true);
    const k = await ask(kc.lat, kc.lon, 5, {});
    must(cam(k.d, 'ec-kc').live === null, 'without the key, Kansas City came back live=' + cam(k.d, 'ec-kc').live + ', not "not checked"');
  });

  await check('a camera whose stream restarted under a new id on page one is found by its title', async () => {
    reset(); const ts = LIVECAMS.find((c) => c.key === 'ec-ts-north');
    pages[EC.id] = page(pageOne.map((s) => (s.vid === ts.vid ? { vid: 'NEWstream01', title: s.title, live: true } : s)), true);
    const { d } = await ask(ts.lat, ts.lon, 1, { YOUTUBE_API_KEY: KEY });
    must(cam(d, 'ec-ts-north').vid === 'NEWstream01' && cam(d, 'ec-ts-north').live === true, 'Times Square North came back ' + JSON.stringify({ vid: cam(d, 'ec-ts-north').vid, live: cam(d, 'ec-ts-north').live }));
  });

  // v3.105.0: Boston and Maine Live's Live tab as it was on 2 Dec 2026, scrolled to its end (83 live streams, then ended ones). Its
  // Fenway Park camera was live and on no list, so the app did not show it; 49 of the channel's cameras were added.
  const BML = LIVE_CHANNELS.bml, bmlReal = JSON.parse(fs.readFileSync(path.join(__dirname, 'livecams-bml-2026-12-02.json'), 'utf8')).streams;
  const AFTER_1202 = ['bml-boston-zakim-wide', 'bml-boston-zakim', 'bml-copeland'];   // v3.139.0: cameras whose streams began after this list was read
  const RETIRED = ['exkU6Rjn0vM'];   // v3.139.0: the Museum of Science Green Line view, deleted from YouTube by 7 Dec and its camera retired
  const NOT_PLACED = ['3PQQIMKVxKU', 'AiNCbGzabVo', 'x_ruIH2UmjQ', 'hZJLS6Fu1JE', 'BIno8_T0uKc', 'gzUonydhf7E'];   // montages, abroad, no town

  await check('on Boston and Maine Live’s real list every camera finds its own stream, and losing any one stream lets no other camera take a stream', () => {
    const cams = LIVECAMS.filter((c) => c.ch === 'bml' && !AFTER_1202.includes(c.key)), find = (s, c) => livePick(s, c) || s.find((x) => x.live && x.vid === c.vid) || null, wrong = [];
    for (const c of cams) { const s = find(bmlReal, c); if (!s || s.vid !== c.vid) wrong.push(c.key + ' found ' + (s ? s.vid : 'nothing')); }
    for (const gone of cams) {
      const rest = bmlReal.filter((x) => x.vid !== gone.vid), took = livePick(rest, gone);
      if (took) wrong.push(gone.key + ', its stream gone, took ' + took.vid);
    }
    must(!wrong.length, wrong.slice(0, 6).join('; '));
    return cams.length + ' cameras, ' + bmlReal.filter((x) => x.live).length + ' live streams';
  });

  // v3.139.0: the Live tab of 7 Dec 2026, with the two Zakim Bridge streams begun on 3 and 5 Dec from the Museum of Science roof.
  // Both titles name the Zakim, so each camera matches by a label only its own title carries.
  const bml1207 = JSON.parse(fs.readFileSync(path.join(__dirname, 'livecams-bml-2026-12-07.json'), 'utf8')).streams;
  await check('the Museum of Science cameras on Boston and Maine Live’s list of 7 Dec 2026: each finds its own stream, and with either Zakim stream gone no camera takes the other', () => {
    const mos = LIVECAMS.filter((c) => c.ch === 'bml' && c.venue === 'Museum of Science'), wrong = [];
    must(mos.some((c) => c.key === 'bml-boston-zakim-wide') && mos.some((c) => c.key === 'bml-boston-zakim'), 'the Zakim Bridge cameras are not registered');
    for (const c of mos) { const s = livePick(bml1207, c); if (!s || s.vid !== c.vid) wrong.push(c.key + ' found ' + (s ? s.vid : 'nothing')); }
    for (const gone of mos) {
      const rest = bml1207.filter((x) => x.vid !== gone.vid);
      for (const c of LIVECAMS.filter((x) => x.ch === 'bml')) { const s = livePick(rest, c); if (s && s.vid !== c.vid && mos.some((m) => m.vid === s.vid)) wrong.push(c.key + ' took ' + s.vid); }
      const took = livePick(rest, gone); if (took) wrong.push(gone.key + ', its stream gone, took ' + took.vid);
    }
    must(!wrong.length, wrong.slice(0, 6).join('; '));
    return mos.length + ' cameras';
  });

  await check('a live stream that matches no camera comes back under "unmatched" with its channel, so the app can list it (the Fenway Park camera, v3.105.0)', async () => {
    reset(); const fen = LIVECAMS.find((c) => c.key === 'bml-fenway');
    pages[BML.id] = page(bmlReal.filter((x) => x.vid !== fen.vid && !RETIRED.includes(x.vid)).concat([{ vid: 'NEWcamera01', title: 'Somewhere New, Maine - Live Cam', live: true }]), false);
    const { d } = await ask(fen.lat, fen.lon, 5, { YOUTUBE_API_KEY: KEY });
    const un = d.unmatched || [], vids = un.map((u) => u.vid);
    must(vids.includes('NEWcamera01'), 'the new stream is not in unmatched: ' + JSON.stringify(vids));
    must(un.every((u) => u.channel === BML.name && u.channelUrl === BML.url + '/streams'), 'an unmatched stream lacks its channel: ' + JSON.stringify(un[0]));
    must(NOT_PLACED.every((v) => vids.includes(v)) && vids.length === NOT_PLACED.length + 1, 'unmatched should be the ' + NOT_PLACED.length + ' unplaced streams and the new one: ' + JSON.stringify(vids));
    must(cam(d, 'bml-fenway').live === false, 'Fenway Park, its stream gone from a whole page, came back live=' + cam(d, 'bml-fenway').live);
  });

  await check('a network’s other streams are not listed under "unmatched": EarthCam’s worldwide cameras under Milwaukee (the v3.105.0 fault)', async () => {
    reset(); ecPage(false, [{ vid: 'ECworld0001', title: 'EarthCam Live: Somewhere Far Away', live: true }]);
    const mke = LIVECAMS.find((c) => c.key === 'ec-milwaukee');
    const { d } = await ask(mke.lat, mke.lon, 5, { YOUTUBE_API_KEY: KEY });
    must(!(d.unmatched || []).some((u) => u.ch === 'ec'), 'EarthCam streams listed: ' + JSON.stringify((d.unmatched || []).map((u) => u.title)));
    must(Object.entries(LIVE_CHANNELS).filter(([, C]) => C.also).length >= 10 && LIVE_CHANNELS.bml.also && !LIVE_CHANNELS.ec.also, 'the one-area channels are not marked');
  });

  await check('a reading made without the key (a preview build) is never served where the key is set (the v3.105.0 fault)', async () => {
    const real = globalThis.caches.default, store = new Map();   // one cache shared by both builds, as Cloudflare's is
    globalThis.caches.default = { match: async (r) => (store.has(r.url) ? store.get(r.url).clone() : undefined), put: async (r, res) => { store.set(r.url, res); } };
    try {
      reset(); ecPage(true); api.live = new Set([kc.vid]);
      const pre = await ask(kc.lat, kc.lon, 5, {});   // the preview: no key, Kansas City past page one is "not checked"
      must(cam(pre.d, 'ec-kc').live === null, 'the keyless reading came back live=' + cam(pre.d, 'ec-kc').live);
      for (const k of Object.keys(liveMem)) delete liveMem[k];   // the live build runs in its own isolate: only the shared cache carries over
      const { d } = await ask(kc.lat, kc.lon, 5, { YOUTUBE_API_KEY: KEY });
      must(cam(d, 'ec-kc').live === true, 'the live build served the keyless reading: Kansas City came back live=' + cam(d, 'ec-kc').live);
    } finally { globalThis.caches.default = real; }
  });

  await check('Live cams by state (v3.140.0): ?index=1 counts every camera by state without reading YouTube; ?st= answers exactly that state’s cameras, reading only its channels', async () => {
    reset(); const seen = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (u) => { seen.push(String(u)); const m = /youtube\.com\/channel\/([\w-]+)\/streams/.exec(String(u)); if (m) return new Response(page(LIVECAMS.filter((c) => LIVE_CHANNELS[c.ch].id === m[1]).map((c) => ({ vid: c.vid, title: c.town + ' ' + c.tag + ' live', live: true }))), { status: 200 }); return realFetch(u); };
    try {
      const get = async (q) => { const res = await W.default.fetch(new Request('https://nws.test/api/livecams?' + q, { headers: { 'Sec-Fetch-Site': 'same-origin' } }), {}, { waitUntil: (p) => p }); return { status: res.status, d: await res.json() }; };
      const ix = await get('index=1');
      must(ix.status === 200 && seen.length === 0, 'the index answered ' + ix.status + ' after ' + seen.length + ' requests');
      const want = {}; for (const c of LIVECAMS) want[c.st] = (want[c.st] || 0) + 1;
      must(JSON.stringify(ix.d.states) === JSON.stringify(want) && ix.d.total === LIVECAMS.length, 'the index counts are wrong: ' + JSON.stringify(ix.d));
      for (const st of ['WI', 'ME', 'FL']) {
        seen.length = 0; reset();
        const { status, d } = await get('st=' + st);
        const mine = LIVECAMS.filter((c) => c.st === st), chans = new Set(mine.map((c) => LIVE_CHANNELS[c.ch].id));
        must(status === 200 && d.st === st && d.cams.length === mine.length, st + ': expected ' + mine.length + ' cameras, got ' + (d.cams && d.cams.length) + ' (' + status + ')');
        must(d.cams.every((c) => c.town.endsWith(', ' + st)), st + ': a camera from another state came back');
        const read = new Set(seen.map((u) => (/channel\/([\w-]+)\/streams/.exec(u) || [])[1]).filter(Boolean));
        must([...read].every((id) => chans.has(id)) && read.size === chans.size, st + ': read ' + read.size + ' channels, expected its own ' + chans.size);
        must(d.cams.every((c) => c.live === true), st + ': a camera on its own channel page was not found live');
      }
      const bad = await get('st=wisconsin');
      must(bad.status === 400, 'a malformed state answered ' + bad.status);
      const none = await get('st=' + 'KS AR WY SD NE'.split(' ').concat('GU').find((x) => !want[x]));   // v3.218.0: one with none, whichever that is (it was WY until WY had 14)
      must(none.status === 200 && none.d.total === 0 && none.d.cams.length === 0, 'a state with no cameras answered ' + JSON.stringify(none.d));
      return Object.keys(want).length + ' states';
    } finally { globalThis.fetch = realFetch; }
  });

  // v3.198.0: 30 Wisconsin cameras, with the titles their channels carried on 25 Dec 2026 (Steel Highway's list holds only its first page and its Wisconsin cameras).
  for (const [file, name, sts, least] of [['livecams-wi-2026-12-25.json', 'Wisconsin (v3.198.0)', ['WI'], 30], ['livecams-ne-2026-12-25.json', 'New England (v3.199.0)', ['MA', 'NH', 'ME', 'VT', 'RI', 'CT'], 111], ['livecams-nyfl-2026-12-25.json', 'New York and Florida (v3.200.0)', ['NY', 'FL'], 116], ['livecams-us-2026-12-28.json', 'the rest of the country (v3.218.0; titles of 28 Dec)', null, 235], ['livecams-us-2026-12-30.json', 'the second nationwide search (v3.234.0; titles of 30 Dec)', null, 366], ['livecams-plan-2026-12-31.json', 'channels already carried (v3.238.0; titles of 31 Dec)', null, 11], ['livecams-pgh-2026-12-31.json', 'Pittsburgh and State College (v3.241.0)', ['PA'], 4]])
  await check('on their channels’ real titles of 25 Dec 2026 each new camera in ' + name + ' finds its own stream, and losing any one stream lets no other camera take a stream', () => {
    const real = JSON.parse(fs.readFileSync(path.join(__dirname, file), 'utf8')); let n = 0; const wrong = [];
    for (const [k, C] of Object.entries(LIVE_CHANNELS)) {
      const list = (real[C.id] || []).map((s) => ({ ...s, live: true })), cams = LIVECAMS.filter((c) => c.ch === k && (!sts || sts.includes(c.st)) && list.some((s) => s.vid === c.vid));
      for (const c of cams) {
        const s = livePick(list, c); if (!s || s.vid !== c.vid) wrong.push(c.key + ' took ' + (s ? s.title : 'nothing')); else n++;
        const t = livePick(list.filter((x) => x.vid !== c.vid), c); if (t) wrong.push(c.key + ' with its stream gone took ' + t.title);
      }
    }
    must(!wrong.length, wrong.slice(0, 12).join('; ')); must(n >= least, 'only ' + n + ' cameras were tried');
    return n + ' cameras';
  });

  await check('a cold answer stays inside Cloudflare’s 50 requests, cache reads and writes included, in every state and around home (v3.198.0: Wisconsin’s 20 channels would have taken up to 80)', async () => {
    const realFetch = globalThis.fetch, realCaches = globalThis.caches; let n = 0, worst = [0, ''], moved = null;
    globalThis.caches = { default: { match: async () => { n++; return undefined; }, put: async () => { n++; } } };
    globalThis.fetch = async (u) => {
      n++; u = String(u);
      const titleOf = (c) => (c.match ? c.match.split('|')[0] : c.town) + ' ' + c.tag + ' live';
      const m = /youtube\.com\/channel\/([\w-]+)\/streams/.exec(u);
      if (m) return new Response(page(LIVECAMS.filter((c) => LIVE_CHANNELS[c.ch].id === m[1]).map((c) => ({ vid: moved === c.key ? 'MOVEDSTREAM' : moved === '*' ? 'Z' + c.vid.slice(1) : c.vid, title: titleOf(c), live: true })), true), { status: 200 });
      const ids = new URL(u).searchParams.get('id').split(','); must(ids.length <= 50, ids.length + ' ids in one Data API call');
      return new Response(JSON.stringify({ items: LIVECAMS.filter((c) => ids.includes(c.vid) && c.key !== moved && moved !== '*').map((c) => ({ id: c.vid, snippet: { title: titleOf(c), liveBroadcastContent: 'live' } })) }));
    };
    const get = async (q) => { reset(); n = 0; const res = await W.default.fetch(new Request('https://nws.test/api/livecams?' + q, { headers: { 'Sec-Fetch-Site': 'same-origin' } }), { YOUTUBE_API_KEY: KEY }, { waitUntil: (p) => p }); const d = await res.json(); if (n > worst[0]) worst = [n, q]; return d; };
    try {
      for (const st of [...new Set(LIVECAMS.map((c) => c.st))]) { const d = await get('st=' + st); must(n <= 50, st + ' took ' + n + ' requests'); must(d.cams.every((c) => c.live === true), st + ': a live camera was not found live'); }
      for (const [la, lo] of [[43.1117, -88.4993], [42.36, -71.06], [40.71, -74.01], [28.5, -81.4]]) { await get(`lat=${la}&lon=${lo}&r=350`); must(n <= 50, la + ', ' + lo + ' took ' + n + ' requests'); }
      // v3.199.0: every stream in a state restarted under a new id at once (they do move: 14 of Boston and Maine Live's 17 in three weeks)
      const was = moved; moved = '*'; for (const st of ['MA', 'NH', 'VT', 'NY', 'FL']) { const d = await get('st=' + st); must(n <= 50, st + ', every stream moved, took ' + n + ' requests'); must(d.cams.length && d.cams.every((c) => c.live !== false), st + ': a camera not yet checked was called off the air'); } moved = was;
      moved = 'manm-harbor'; const d = await get('st=WI'), c = d.cams.find((x) => x.id === moved);
      must(c.live === true && c.vid === 'MOVEDSTREAM', 'a stream restarted under a new id was not found: ' + JSON.stringify(c));
      return 'at most ' + worst[0] + ' (' + worst[1] + ')';
    } finally { globalThis.fetch = realFetch; globalThis.caches = realCaches; }
  });

  await check('a stream id once found is remembered for the next cold start, so its channel’s page is not read again (v3.199.0)', async () => {
    const realFetch = globalThis.fetch, realCaches = globalThis.caches, store = new Map(), seen = []; const c = LIVECAMS.find((x) => x.key === 'manm-harbor'), C = LIVE_CHANNELS[c.ch];
    globalThis.caches = { default: { match: async (r) => { const h = store.get(r.url); return h && r.url.includes('livecams-seen') ? new Response(h) : undefined; }, put: async (r, res) => { store.set(r.url, await res.text()); } } };
    globalThis.fetch = async (u) => { u = String(u); seen.push(u); if (u.includes('/streams')) return new Response(page([{ vid: 'NEWSTREAM01', title: 'Manitowoc Marina Harbor Cam', live: true }])); const ids = new URL(u).searchParams.get('id').split(','); return new Response(JSON.stringify({ items: ids.includes('NEWSTREAM01') ? [{ id: 'NEWSTREAM01', snippet: { title: 'Manitowoc Marina Harbor Cam', liveBroadcastContent: 'live' } }] : [] })); };
    const go = async () => { reset(); seen.length = 0; const waits = []; const res = await W.default.fetch(new Request(`https://nws.test/api/livecams?lat=${c.lat}&lon=${c.lon}&r=1`, { headers: { 'Sec-Fetch-Site': 'same-origin' } }), { YOUTUBE_API_KEY: KEY }, { waitUntil: (p) => { waits.push(p); return p; } }); const d = await res.json(); await Promise.all(waits); return d.cams.find((x) => x.id === c.key); };
    try {
      const a = await go(); must(a.live === true && a.vid === 'NEWSTREAM01' && seen.some((u) => u.includes(C.id)), 'the new stream was not found: ' + JSON.stringify(a));
      const b = await go(); must(b.live === true && b.vid === 'NEWSTREAM01', 'the remembered stream was lost: ' + JSON.stringify(b)); must(!seen.some((u) => u.includes('/streams')), 'the channel page was read again');
    } finally { globalThis.fetch = realFetch; globalThis.caches = realCaches; }
  });

  await check('/api/livepics tells a frame from a picture the channel chose by YouTube’s ETag, stays inside 50 requests for 40 streams, and is kept an hour (v3.202.0)', async () => {
    const realFetch = globalThis.fetch, realCaches = globalThis.caches, store = new Map(), T = 1688000000; let n = 0;
    const ids = Array.from({ length: 40 }, (_, i) => 'PIC' + String(i).padStart(8, '0')), tag = { [ids[1]]: '"' + T + '"', [ids[2]]: 'W/"' + T + '"', [ids[3]]: '', [ids[4]]: '"9999999999"' };
    globalThis.caches = { default: { match: async (r) => { n++; const h = store.get(r.url); return h ? h.clone() : undefined; }, put: async (r, res) => { n++; store.set(r.url, res); } } };
    globalThis.fetch = async (u, o) => { n++; const v = (/^https:\/\/i\.ytimg\.com\/vi\/([\w-]{11})\/hqdefault_live\.jpg$/.exec(String(u)) || [])[1]; must(v && o && o.method === 'HEAD', 'asked for ' + u + ' ' + (o && o.method));
      return v === ids[5] ? new Response(null, { status: 404 }) : v === ids[6] ? new Response(null, { status: 503 }) : new Response(null, { status: 200, headers: v in tag ? (tag[v] ? { ETag: tag[v] } : {}) : { ETag: '"1234"' } }); };
    const get = async (v, h) => { const waits = []; const res = await W.default.fetch(new Request('https://nws.test/api/livepics?v=' + v, { headers: h || { 'Sec-Fetch-Site': 'same-origin' } }), { YOUTUBE_API_KEY: KEY }, { waitUntil: (p) => { waits.push(p); return p; } }); const j = await res.json(); await Promise.all(waits); return { status: res.status, pics: j.pics }; };
    try {
      reset(); const a = await get(ids.join(','));
      must(a.status === 200 && a.pics[ids[0]] === 0 && a.pics[ids[1]] === T && a.pics[ids[2]] === T, 'frame, dated, weakly tagged: ' + JSON.stringify([a.pics[ids[0]], a.pics[ids[1]], a.pics[ids[2]]]));
      must(a.pics[ids[3]] === null && a.pics[ids[4]] === null && a.pics[ids[5]] === null && !(ids[6] in a.pics), 'no tag, a date to come, no picture, no answer: ' + JSON.stringify(ids.slice(3, 7).map((v) => a.pics[v])));
      must(n <= 50, '40 streams took ' + n + ' requests'); const first = n;
      n = 0; await get(ids[0] + ',' + ids[1]); must(n === 0, 'asked again within the hour: ' + n);
      const good = ids.filter((v) => v !== ids[6]); reset(); await get(good.join(',')); reset(); n = 0; const c = await get(good.slice().reverse().join(',')); must(n === 1 && c.pics[ids[1]] === T, 'the kept answer was not used on a cold start: ' + n + ' requests');
      for (const bad of ['', 'short', ids.concat('PIC99999999').join(','), '../../etc/x']) must((await get(bad)).status === 400, 'took v=' + bad.slice(0, 20));
      must((await get(ids[0], { 'Sec-Fetch-Site': 'cross-site' })).status >= 400, 'answered another site');
      return first + ' requests for 40 streams';
    } finally { globalThis.fetch = realFetch; globalThis.caches = realCaches; }
  });

  await check('AviationWX airport cameras: each listed camera keeps its airport, position and an api.aviationwx.org still; other hosts and maintenance airports are dropped (v3.107.0)', () => {
    const j = JSON.parse(fs.readFileSync(path.join(__dirname, 'avwx-bulk-sample.json'), 'utf8')), cams = avwxTrim(j);
    const good = j.airports.filter((a) => !a.maintenance && a.id !== 'evil1').reduce((n, a) => n + a.webcams.length, 0);
    must(cams.length === good, 'expected ' + good + ' cameras, got ' + cams.length);
    must(cams.every((c) => /^https:\/\/api\.aviationwx\.org\//.test(c.img) && Number.isFinite(c.lat) && Number.isFinite(c.lon) && c.airport && /^[a-z0-9]+-\d+$/.test(c.id)), 'a camera is malformed: ' + JSON.stringify(cams[0]));
    must(!cams.some((c) => /evil|maint1/.test(c.id + c.img)), 'a foreign image or a maintenance airport got through');
    return cams.length + ' cameras';
  });

  fs.rmSync(tmp, { recursive: true, force: true });
  const bad = results.filter((r) => !r[0]);
  results.forEach((r) => console.log((r[0] ? '  ok    ' : '  FAIL  ') + r[1] + (r[2] ? '  (' + r[2] + ')' : '')));
  console.log(bad.length ? 'livecams: ' + bad.length + ' of ' + results.length + ' failed' : 'livecams: all ' + results.length + ' pass');
  process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.log('  FAIL  the check itself broke: ' + (e && e.stack || e)); process.exit(1); });
