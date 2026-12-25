/* NWS Terminal edge worker (v3.100.0)
   - serves the app shell from static assets with security + cache headers
   - /p/<kind>/...   same-origin read-only proxy for NOAA hosts without CORS
   - /p/gs/...       GribStream POST proxy (keeps the token off third parties)
   - /api/nws/...    read-only fallback for Terminal TV's NWS weather requests
   - /api/normals    1991-2020 normals + records, computed once per point and cached
   - /api/records    a date's record high and low at the nearest long-running station (v3.191.0)
   - /api/cams       Windy Webcams API v3 near a point (key stays a worker secret)
   - /api/wicams     Wisconsin 511 road cameras near a point (key stays a worker secret)
   - /api/wiroads    Wisconsin 511 winter road conditions in a box (same key)
   - /api/livecams   live-streamed cameras on YouTube near a point, with the stream each is on now (YOUTUBE_API_KEY for channels with long lists);
                     ?st=WI every camera in one state, ?index=1 the count in each state (v3.140.0)
   - /api/avwxcams   AviationWX.org's airport weathercams, read through here because its JSON carries no CORS header (v3.107.0)
   - /api/meso       GOES-19's two 1-minute mesoscale sectors: where each is now and which of STAR's pictures of it there are (v3.141.0)
   - /api/wisconet   Wisconet (UW-Madison's Wisconsin mesonet): every station's newest 5-minute report, soil included; no key, cached 5 minutes (v3.192.0)
   - /api/config     what the server can do for the client
   - /api/health     liveness for uptime checks
   - /api/err        the app reports its own script errors here; /api/errors lists them for the app (same KV, key 'errs') (v3.192.0)
   - /push/...       push alerts: key, sub, unsub, test (the app) and tick (the cron Worker); needs KV bound as PUSH */

const VERSION = '3.198.0';

const ORIGINS = {
  spc: 'https://www.spc.noaa.gov',
  cpc: 'https://www.cpc.ncep.noaa.gov',
  wpc: 'https://www.wpc.ncep.noaa.gov',
  awc: 'https://aviationweather.gov',
  // Regional map layers: NWS point forecasts (no CORS), the rainfall analysis image
  // (same-origin so the map can be saved as a picture), Kalshi public market data.
  ndfd: 'https://digital.weather.gov',
  nwsmap: 'https://mapservices.weather.noaa.gov',
  kalshi: 'https://api.elections.kalshi.com',
  nowcoast: 'https://nowcoast.noaa.gov',
  opengeo: 'https://opengeo.ncep.noaa.gov',
  // Nominatim 403s without a User-Agent, and browsers refuse to set one.
  geo: 'https://nominatim.openstreetmap.org',
  // CoCoRaHS volunteer rain and snow reports (v3.62.0): its public daily export, one state and one day at a time.
  cocorahs: 'https://data.cocorahs.org',
  // The FAA's airport status for the Storm Zone (v3.85.0): one XML document, no CORS.
  faa: 'https://nasstatus.faa.gov',
  // New Mexico DOT's road-camera stills (v3.88.0): served over http only, which an https page cannot show. Snapshot files only.
  nmss: 'http://ss.nmroads.com',
  // NOAA/NESDIS STAR's GOES-19 pictures for the radar screen (v3.95.0): read here so the app can redraw them into its maps and save them.
  star: 'https://cdn.star.nesdis.noaa.gov',
};
// The STAR pictures the app asks for: true colour, cloud type and fire, of the lower 48 or one of ten regions, by scan time, at the sizes it uses.
const STAR_AREA = '(?:CONUS|umv|cgl|ne|se|smv|sp|sr|nr|pnw|psw)', STAR_PROD = '(?:GEOCOLOR|DayNightCloudMicroCombo|FireTemperature)';
const STAR_PATH = new RegExp('^GOES19/ABI/(?:CONUS|SECTOR/(?:umv|cgl|ne|se|smv|sp|sr|nr|pnw|psw))/' + STAR_PROD + '/\\d{11}_GOES19-ABI-' + STAR_AREA + '-' + STAR_PROD + '-(?:625x375|1250x750|2500x1500|600x600|1200x1200)\\.jpg$');
// v3.141.0: the 1-minute mesoscale sectors' pictures, by scan time (to the second) and the sector's place as STAR names it.
const MESO_PROD = '(?:GEOCOLOR|02|09|13|Sandwich)';
const MESO_PATH = new RegExp('^GOES19/ABI/MESO/M[12]/' + MESO_PROD + '/\\d{13}_GOES19-ABI-MESO-' + MESO_PROD + '-\\d{1,2}[NS]-\\d{1,3}[EW]-(?:500x500|1000x1000)\\.jpg$');
const GS_ORIGIN = 'https://gribstream.com';
const UA = 'NWSTerminal/3.0 (NWS Terminal edge)';
const UPSTREAM_TIMEOUT_MS = 20000;

/* Content Security Policy for the document. Inline event handlers are still
   used throughout the markup, so script-src keeps 'unsafe-inline'; scripts can
   only be loaded from this origin and cdnjs (Leaflet, Chart.js). */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https: wss:",
  // Windy's map embed (embed.windy.com) and webcam player (webcams.windy.com).
  // v3.100.0: YouTube's privacy-enhanced player, for the live-streamed cameras on Webcams.
  "frame-src https://*.windy.com https://www.youtube-nocookie.com https://api.wetmet.net",   // wetmet: stations' Weather Vision camera players (v3.108.0)
  // WisDOT's live road-camera video (v3.66.0). Stills are images, which img-src already allows.
  // v3.86.0: the state DOTs' live road-camera streams (HLS) come from many agency and CDN hosts.
  "media-src 'self' https:",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  // No frame-ancestors and no X-Frame-Options: v2.1.1 removed framing limits
  // because they blank the page inside embedded browsers.
].join('; ');

function cacheFor(pathname) {
  if (pathname.startsWith('/snapshots/')) return 60;   // a road camera's newest picture
  if (/\.(png|gif|jpg|jpeg|webp)$/i.test(pathname)) return 600;
  if (pathname.includes('/md/') || pathname.includes('/watch/')) return 30;   // v3.172.0: 120 before
  if (pathname.includes('/WWA/watch_warn_adv/') || pathname.includes('/spc_mesoscale_discussion/')) return 20;   // v3.172.0: its lists go empty for a minute while NOAA replaces them; five minutes of that was "none in force"
  if (pathname.startsWith('/search')) return 86400;
  if (pathname.startsWith('/trade-api/')) return 30;      // market prices
  if (pathname === '/api/airport-status-information') return 60;   // FAA delays change by the minute
  if (pathname.endsWith('/legend')) return 86400;
  if (pathname.endsWith('/ImageServer') || pathname.endsWith('/ImageServer/query') || pathname.startsWith('/geoserver/')) return 120;   // newest-frame times must stay fresh
  return 300;
}

function json(obj, status = 200, extra = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', ...extra },
  });
}

// A small subset of api.weather.gov. Do not use the generic proxy's stale-on-error
// policy here. Old alerts must never count as a new check.
async function tvWeather(request, url) {
  const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  const fail = (status, reason = 'request') => json({ error: 'Weather unavailable', reason }, status, headers);
  if (request.method !== 'GET') return fail(405);
  if (request.headers.get('X-Terminal-TV') !== '1' ||
      ((request.headers.has('Sec-Fetch-Site') || request.headers.has('Origin')) && !isSameOrigin(request))) return fail(403);
  const path = url.pathname.slice('/api/nws'.length), query = url.search;
  const coords = /^-?\d{1,2}(?:\.\d{1,4})?,-?\d{1,3}(?:\.\d{1,4})?$/;
  const product = /^\/products\/(?:types\/(?:AFD|NOW|PNS)\/locations\/[A-Z]{3}|[0-9a-f-]{36})$/i.test(path);
  const allowed = (!query && (product ||
    (path.startsWith('/points/') && coords.test(path.slice(8))) ||
    /^\/gridpoints\/[A-Z]{3}\/\d{1,4},\d{1,4}(?:\/forecast(?:\/hourly)?)?$/.test(path) ||
    /^\/stations\/[A-Z0-9]{3,8}(?:\/observations\/latest)?$/.test(path))) ||
    (/^\/gridpoints\/[A-Z]{3}\/\d{1,4},\d{1,4}\/stations$/.test(path) && (!query || query === '?limit=50')) ||
    (path === '/alerts/active' && query.startsWith('?point=') && coords.test(query.slice(7))) ||
    (/^\/stations\/[A-Z0-9]{3,8}\/observations$/.test(path) &&
      /^\?start=\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(query));
  if (!allowed) return fail(400);
  try {
    const r = await fetch('https://api.weather.gov' + path + query, {
      headers: { 'User-Agent': 'NWSTerminal (https://weatherterminal.net)', Accept: product ? 'application/ld+json' : 'application/geo+json' },
      // Older Pages compatibility dates reject redirect:error or cache:no-store.
      // Stop redirects here and disable edge caching for every response status.
      redirect: 'manual', cf: { cacheTtlByStatus: { '100-599': -1 } }, signal: AbortSignal.timeout(9000)
    });
    if (r.headers.has('Retry-After')) headers['Retry-After'] = r.headers.get('Retry-After');
    if (!r.ok) return r.status >= 400 ? fail(r.status, 'upstream') : fail(502, 'redirect');
    const type = r.headers.get('Content-Type') || '';
    if (r.status !== 200 || !/^application\/(?:geo\+|ld\+)?json(?:;|$)/i.test(type)) return fail(502, 'format');
    return new Response(r.body, { headers: { ...headers, 'Content-Type': type } });
  } catch (err) {
    return err.name === 'TimeoutError' ? fail(504, 'timeout') : fail(502, 'connection');
  }
}

async function proxy(kind, rest, request) {
  const base = ORIGINS[kind];
  if (!base) return new Response('Unknown proxy target', { status: 404 });
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
  // The newer upstreams are opened only as far as the app uses them.
  if (kind === 'kalshi' && !/^trade-api\/v2\/markets$/.test(rest)) return new Response('Unsupported path', { status: 404 });
  if (kind === 'ndfd' && rest !== 'xml/sample_products/browser_interface/ndfdXMLclient.php') return new Response('Unsupported path', { status: 404 });
  if (kind === 'nwsmap' && !/^raster\/rest\/services\/obs\/rfc_qpe\/MapServer\/(export|legend)$/.test(rest) &&
      !/^vector\/rest\/services\/(outlooks|precip|hazards)\/[A-Za-z0-9_]+\/MapServer\/\d+\/query$/.test(rest) &&
      !/^vector\/rest\/services\/(outlooks\/wpc_wssi|outlooks\/wpc_wssi_p|precip\/wpc_prob_winter_precip)\/MapServer\/(export|legend|identify)$/.test(rest) &&
      !/^eventdriven\/rest\/services\/water\/riv_gauges\/MapServer\/(0|15)\/query$/.test(rest) &&
      !/^eventdriven\/rest\/services\/WWA\/watch_warn_adv\/MapServer\/[01]\/query$/.test(rest) &&   // layer 1, the watches by county: Severe live (v3.136.0)
      !/^raster\/rest\/services\/air_quality\/ndgd_smoke_sfc_1hr_avg_time\/ImageServer\/(exportImage|legend)$/.test(rest) &&
      !/^experimental\/rest\/services\/NWS_HeatRisk\/ImageServer\/(exportImage|legend)$/.test(rest) &&
      !/^raster\/rest\/services\/snow\/NOHRSC_Snow_Analysis\/MapServer\/(export|legend)$/.test(rest) &&
      !/^vector\/rest\/services\/obs\/usnic_greatlakes_ice_chart\/MapServer\/(export|legend)$/.test(rest) &&
      !/^eventdriven\/rest\/services\/radar\/radar_base_reflectivity_time\/ImageServer(\/exportImage|\/query)?$/.test(rest) &&   // query: the mosaic's own frame times (v3.91.0)
      !/^tropical\/rest\/services\/tropical\/NHC_tropical_weather\/MapServer(\/\d+\/query)?$/.test(rest)) return new Response('Unsupported path', { status: 404 });   // v3.79.0: the Tropical screen
  if (kind === 'nowcoast' && rest !== 'geoserver/satellite/wms' && rest !== 'geoserver/observations/lightning_detection/ows') return new Response('Unsupported path', { status: 404 });
  if (kind === 'opengeo' && !/^geoserver\/(?:[a-z]{4}|conus\/conus_bref_qcd)\/ows$/.test(rest)) return new Response('Unsupported path', { status: 404 });   // conus_bref_qcd: the national mosaic for the US map and Severe live (v3.159.0)
  if (kind === 'cocorahs' && rest !== 'export/exportreports.aspx') return new Response('Unsupported path', { status: 404 });
  if (kind === 'faa' && rest !== 'api/airport-status-information') return new Response('Unsupported path', { status: 404 });
  if (kind === 'nmss' && !/^snapshots\/[A-Za-z0-9_.-]+\.jpg$/.test(rest)) return new Response('Unsupported path', { status: 404 });
  if (kind === 'star' && !STAR_PATH.test(rest) && !MESO_PATH.test(rest)) return new Response('Unsupported path', { status: 404 });
  const upstream = new URL(base + '/' + rest);
  // The path is appended to a fixed origin; refuse anything that resolved elsewhere.
  if (upstream.origin !== base) return new Response('Bad proxy path', { status: 400 });
  upstream.search = kind === 'star' ? '' : new URL(request.url).search;
  // A STAR picture never changes once published, but one asked for a minute early is a 404 that must not stick (the app looks for the newest by name).
  const ttl = kind === 'star' ? 3600 : cacheFor(upstream.pathname);
  const edgeCache = kind === 'star' ? { cacheTtlByStatus: { '200-299': ttl, '404': 10, '500-599': 0 }, cacheEverything: true } : { cacheTtl: ttl, cacheEverything: true };
  const ask = { method: request.method, headers: { 'User-Agent': UA, Accept: request.headers.get('Accept') || '*/*' } };
  let res = await fetch(upstream.toString(), { ...ask, cf: edgeCache, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  /* Cloudflare may hand back a copy that has outlived its time: marked STALE when the source did not answer the refresh, UPDATING
     while a refresh is under way. For weather that is an old map shown as the current one (v3.42.1: station reports hours old on
     a slow morning). Such a copy is asked for again past the cache, and the old one is used only if that fails. */
  const edge = (res.headers.get('CF-Cache-Status') || '').toUpperCase(), age = +res.headers.get('Age') || 0;
  let served = edge ? edge + (age ? ' ' + age + 's' : '') : '';
  if (res.ok && (edge === 'STALE' || edge === 'UPDATING' || age > ttl + 60)) {
    try {
      const again = await fetch(upstream.toString(), { ...ask, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
      if (again.ok) { res = again; served += ' -> asked again'; }
    } catch (e) { served += ' -> second ask failed'; }
  }
  const headers = new Headers();
  for (const h of ['Content-Type', 'Last-Modified', 'ETag']) {
    const v = res.headers.get(h);
    if (v) headers.set(h, v);
  }
  headers.set('Access-Control-Allow-Origin', '*');
  // Errors are never cached: a 404 during an SPC issuance window must not stick for 10 minutes.
  headers.set('Cache-Control', res.ok ? `public, max-age=${ttl}, stale-if-error=3600` : 'no-store');
  headers.set('X-Proxied-From', upstream.origin);
  if (served) headers.set('X-Edge-Copy', served);
  headers.set('X-Content-Type-Options', 'nosniff');
  return new Response(res.body, { status: res.status, headers });
}

function isSameOrigin(request) {
  const site = request.headers.get('Sec-Fetch-Site');
  if (site) return site === 'same-origin';
  const origin = request.headers.get('Origin');
  return !!origin && origin === new URL(request.url).origin;
}

/* ---- keys held as Cloudflare secrets (v3.14.0) ----
   GS_TOKEN, ANTHROPIC_API_KEY, WETHR_API_KEY, WINDY_WEBCAMS_KEY, WI511_KEY and LIGHTNING_KEY never reach the browser. Each route below
   answers only this site's own pages, and, when APP_PASSCODE is set, only a browser that has entered it. */
async function sha256hex(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function unlocked(request, env) {
  if (!env.APP_PASSCODE) return true;
  const m = /(?:^|;\s*)nwst_k=([a-f0-9]{64})(?:;|$)/.exec(request.headers.get('Cookie') || '');
  return !!m && m[1] === await sha256hex('nwst:' + env.APP_PASSCODE);
}
async function keyGuard(request, env) {
  if (!isSameOrigin(request)) return json({ error: 'This route only answers the app itself.' }, 401, { 'Cache-Control': 'no-store' });
  if (!(await unlocked(request, env))) return json({ error: 'Locked. Enter the access code in Settings.' }, 401, { 'Cache-Control': 'no-store' });
  return null;
}
async function unlock(request, env) {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  if (!isSameOrigin(request)) return json({ error: 'This route only answers the app itself.' }, 401);
  if (!env.APP_PASSCODE) return json({ ok: true }, 200, { 'Cache-Control': 'no-store' });
  let code = ''; try { code = String((await request.json()).code || ''); } catch (e) { code = ''; }
  if (code.length > 200 || (await sha256hex('nwst:' + code)) !== (await sha256hex('nwst:' + env.APP_PASSCODE))) {
    await new Promise((r) => setTimeout(r, 400));   // slows guessing a little; Cloudflare rate limiting is the real control
    return json({ error: 'That code is not right.' }, 401, { 'Cache-Control': 'no-store' });
  }
  return json({ ok: true }, 200, { 'Cache-Control': 'no-store',
    'Set-Cookie': 'nwst_k=' + (await sha256hex('nwst:' + env.APP_PASSCODE)) + '; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Strict' });
}
const ASK_TOOLS = ['place_weather', 'radar_next_90_minutes', 'model_compare', 'sounding', 'forecast_discussion'];   // ASKT's names in app.js
async function chat(request, env) {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  if (!env.ANTHROPIC_API_KEY) return json({ error: { message: 'No Anthropic key on the server. Add the ANTHROPIC_API_KEY secret in Cloudflare.' } }, 401, { 'Cache-Control': 'no-store' });
  const g = await keyGuard(request, env); if (g) return g;
  const text = await request.text();
  if (text.length > 5 * 1024 * 1024) return json({ error: { message: 'Request too large.' } }, 413);
  let b; try { b = JSON.parse(text); } catch (e) { return json({ error: { message: 'Bad request.' } }, 400); }
  if (!b || typeof b.model !== 'string' || !/^claude-[a-z0-9.-]{3,60}$/.test(b.model) || !Array.isArray(b.messages)) return json({ error: { message: 'Bad request.' } }, 400);
  // Only what the assistant uses is passed on, so the stored key cannot be driven as a general-purpose gateway.
  const out = { model: b.model, max_tokens: Math.min(8000, Math.max(1, Math.round(Number(b.max_tokens)) || 4096)), messages: b.messages };
  if (typeof b.system === 'string') out.system = b.system.slice(0, 20000);
  if (b.stream === true) out.stream = true;
  if (b.output_config && typeof b.output_config === 'object') out.output_config = { effort: String(b.output_config.effort || 'medium') };
  if (Array.isArray(b.tools)) {
    const t = b.tools.filter((x) => x && x.name === 'web_search' && /^web_search_\d{8}$/.test(String(x.type)))[0];
    // v3.195.0: the app's own lookups, which the page itself carries out. Their names are fixed here and their descriptions short; anything else is left out
    out.tools = b.tools.filter((x) => x && ASK_TOOLS.includes(x.name) && typeof x.description === 'string' && x.input_schema && x.input_schema.type === 'object' && JSON.stringify(x).length < 2500)
      .slice(0, ASK_TOOLS.length).map((x) => ({ name: x.name, description: x.description, input_schema: x.input_schema }));
    if (t) out.tools.push(Object.assign({}, t, { max_uses: Math.min(3, Math.max(1, Math.round(Number(t.max_uses)) || 3)) }));
    if (!out.tools.length) delete out.tools;
  }
  const res = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal: out.stream ? undefined : AbortSignal.timeout(150000),
    headers: { 'Content-Type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(out) });
  const sse = out.stream && res.ok && /event-stream/i.test(res.headers.get('Content-Type') || '');
  return new Response(res.body, { status: res.status, headers: { 'Content-Type': sse ? 'text/event-stream; charset=utf-8' : 'application/json; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' } });
}
/* v3.186.0: Terminal TV's writer. TV's script desk has already built the opening from the forecast (its headline, the line under it and
   the next three periods). TV sends those words here, a language model words them again as a broadcaster would, and TV checks every figure,
   day, place and kind of weather in the answer against what it sent before a word of it airs; an answer that fails is thrown away and the
   desk's own words stay. So the model chooses wording and nothing else. Never asked under an alert (TV does not send one).
   The key is ANTHROPIC_API_KEY, the one the assistant uses. Two plain variables (not secrets) on the Pages project steer it without a release:
   TV_WRITER=off switches it off for everyone, TV_WRITER_MODEL names another model. An answer is kept 20 minutes for the same words, so many
   screens on one forecast cost one call; a browser gets 30 calls an hour and all of them 240 (a soft count, kept at each Cloudflare location). */
const TVW_VERSION = 3, TVW_MODELS = ['claude-haiku-5-5', 'claude-sonnet-5-6'];
const TVW_SYSTEM = [
  'You write the opening lines of a local weather channel. The user message is a fact sheet in JSON: the place, the part of the day, the desk\'s headline and the line under it (both built by rule from the National Weather Service forecast), what the weather station reports falling right now (empty when nothing is), and the next three forecast periods.',
  'Word the headline and the line again so they read as a calm, experienced broadcast meteorologist would say them: plain words, active verbs, no hype.',
  'Rules:',
  '1. Use only what the sheet says. Never add a number, a clock time, a day or time of day (a weekday, "evening", "overnight", "dawn"), a place, a hazard or a kind of weather that the sheet does not have in so many words.',
  '2. Keep every number and clock time that is in the desk\'s headline or in the desk\'s line, written exactly as the sheet writes it (23\u00B0, 7 AM, 0.5 inches, 40%). Write no number as a word, except "zero" for 0\u00B0. If the desk\'s line gives advice, keep that sentence word for word.',
  '3. Tell the same story as the desk\'s headline. Do not lead with something else. Keep each sky and each temperature with its own period: never give one period another period\'s weather.',
  '4. Say that something is falling now only if "falling" names it. Everything else is a forecast: where the sheet says a chance, slight, possible or likely, or gives a percentage under 55, keep that doubt in your words.',
  '5. No advice or warnings of your own (advice the desk\'s line already gives may stay, in its words), no opinions about the weather, nothing about roads, travel or records, no exclamation marks, no questions, no emoji, no "we", "I", "you" or "our".',
  '6. "headline": one line of at most ten words with no full stop at the end. "line": one or two short sentences, twenty-five words at most in all, that say what comes next, drawn from the desk\'s line and the periods. The three periods are shown on screen under your line, so do not list all three.',
  'Answer with one JSON object and nothing else: {"headline":"...","line":"..."}'
].join('\n');
function tvwSheet(s) {   // only short single lines of plain words are passed on, so the stored key cannot be driven as a general-purpose gateway
  if (!s || typeof s !== 'object') return null;
  const str = (v, n) => (typeof v === 'string' && v.length <= n && !/[\u0000-\u001f<>{}\\`]/.test(v) ? v.replace(/\s+/g, ' ').trim() : null);
  const place = str(s.place, 60), when = str(s.when, 30), h = str(s.desk_headline, 160), l = str(s.desk_line == null ? '' : s.desk_line, 260), fall = str(s.falling == null ? '' : s.falling, 60);
  if (!place || !h || when == null || l == null || fall == null || !Array.isArray(s.periods) || s.periods.length > 3) return null;
  const periods = [];
  for (const p of s.periods) { const n = str(p && p.name, 30), t = str(p && p.temp, 16), w = str(p && p.sky == null ? '' : p && p.sky, 160); if (!n || !t || w == null) return null; periods.push({ name: n, temp: t, sky: w }); }
  return { place, when, desk_headline: h, desk_line: l, falling: fall, periods };
}
async function tvwAllow(name, seconds, max) {   // a soft count at this edge location: true while this window has room
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null; if (!cache) return true;
  const key = new Request('https://cache.nws-terminal/tvw/' + name + '/' + Math.floor(Date.now() / (seconds * 1000)));
  const hit = await cache.match(key), n = hit ? (+(await hit.text()) || 0) : 0;
  if (n >= max) return false;
  await cache.put(key, new Response(String(n + 1), { headers: { 'Cache-Control': 'public, max-age=' + seconds } }));
  return true;
}
function tvWriterOn(env) { return !!env.ANTHROPIC_API_KEY && String(env.TV_WRITER || '').trim().toLowerCase() !== 'off'; }
async function tvscript(request, env, ctx) {
  const NS = { 'Cache-Control': 'no-store' };
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  if (!env.ANTHROPIC_API_KEY) return json({ error: 'No Anthropic key on the server. Add the ANTHROPIC_API_KEY secret in Cloudflare.' }, 401, NS);
  if (!tvWriterOn(env)) return json({ error: 'The writer is switched off (TV_WRITER).' }, 403, NS);
  const g = await keyGuard(request, env); if (g) return g;
  const text = await request.text();
  if (text.length > 6000) return json({ error: 'Request too large.' }, 413, NS);
  let b; try { b = JSON.parse(text); } catch (e) { b = null; }
  const sheet = tvwSheet(b && b.sheet); if (!sheet) return json({ error: 'Bad request.' }, 400, NS);
  const again = b.again === 1;   // TV threw the first answer away and asks once more
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null;
  const key = new Request('https://nws-terminal.internal/tvscript/' + (await sha256hex(TVW_VERSION + '|' + JSON.stringify(sheet))) + (again ? '/2' : ''));
  const head = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  if (cache) { const hit = await cache.match(key); if (hit) return new Response(await hit.text(), { status: 200, headers: { ...head, 'X-TV-Writer': 'kept' } }); }
  const who = (await sha256hex('tvw:' + (request.headers.get('CF-Connecting-IP') || ''))).slice(0, 16);
  if (!(await tvwAllow('ip/' + who, 3600, 30)) || !(await tvwAllow('all', 3600, 240))) return json({ error: 'The writer has had its share of calls for this hour.' }, 429, NS);
  const named = String(env.TV_WRITER_MODEL || '').trim(), models = /^claude-[a-z0-9.-]{3,60}$/.test(named) ? [named].concat(TVW_MODELS.filter((m) => m !== named)) : TVW_MODELS;
  /* v3.186.1: the current small model thinks before it writes unless told not to, and its thinking counts toward max_tokens: v3.186.0 gave
     it 220 and it spent them all before a word of the answer ("The writer sent nothing usable", seen at Dallas on the live site). So thinking
     is switched off for these two lines, with room to spare. A model that will not take that field (HTTP 400) is asked again without it and
     with room to think; so is one that still ran out before its answer. What came back and why it could not be read goes in the error. */
  const call = async (m, think, max) => {
    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal: AbortSignal.timeout(12000),
      headers: { 'Content-Type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify(Object.assign({ model: m, max_tokens: max, system: TVW_SYSTEM, messages: [{ role: 'user', content: JSON.stringify(sheet) }] }, think ? {} : { thinking: { type: 'disabled' } })) });
    let j = null; if (r.ok) { try { j = await r.json(); } catch (e) { j = null; } }
    return { status: r.status, j };
  };
  const clean = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const read = (j) => {
    const blocks = j && Array.isArray(j.content) ? j.content : [], said = blocks.filter((x) => x && x.type === 'text').map((x) => String(x.text || '')).join('');
    const m = /\{[\s\S]*\}/.exec(said); let o = null; try { o = m ? JSON.parse(m[0]) : null; } catch (e) { o = null; }
    return { headline: clean(o && o.headline, 120), line: clean(o && o.line, 260), why: 'stopped: ' + clean(j && j.stop_reason, 30) + '; sent: ' + (blocks.map((x) => clean(x && x.type, 20)).join(', ') || 'nothing') + (said ? '; began: ' + clean(said, 140) : '') };
  };
  let r = null, model = '', think = false;
  for (const m of models) {
    model = m; think = false; r = await call(m, false, 400);
    if (r.status === 400) { think = true; r = await call(m, true, 2000); }
    if (r.status !== 404) break;   // a model this account does not have: the next one
  }
  if (!r || r.status !== 200) return json({ error: 'The writer did not answer (HTTP ' + (r ? r.status : 0) + ').' }, 502, NS);
  let got = read(r.j);
  if (!got.headline && r.j && r.j.stop_reason === 'max_tokens') { r = await call(model, think, 2000); if (r.status === 200) got = read(r.j); }
  const out = { headline: got.headline, line: got.line, model, v: TVW_VERSION };
  if (!out.headline) return json({ error: 'The writer sent nothing usable.', why: got.why }, 502, NS);
  const body = JSON.stringify(out);
  if (cache) { const put = cache.put(key, new Response(body, { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=1200' } })); if (ctx && ctx.waitUntil) ctx.waitUntil(put); else await put; }
  return new Response(body, { status: 200, headers: head });
}
async function wethr(rest, request, env, stream) {
  if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
  if (!env.WETHR_API_KEY) return json({ error: 'No wethr.net key on the server. Add the WETHR_API_KEY secret in Cloudflare.' }, 401, { 'Cache-Control': 'no-store' });
  const g = await keyGuard(request, env); if (g) return g;
  const u = new URL(request.url);
  if (stream) {
    const st = u.searchParams.get('stations') || '';
    if (!/^[A-Za-z0-9,]{3,60}$/.test(st)) return json({ error: 'stations required' }, 400);
    const up = await fetch('https://wethr.net:3443/api/v2/stream?stations=' + st + '&api_key=' + encodeURIComponent(env.WETHR_API_KEY), { headers: { Accept: 'text/event-stream' } });
    if (!up.ok || !up.body) return json({ error: 'wethr.net stream: HTTP ' + up.status }, 502, { 'Cache-Control': 'no-store' });
    return new Response(up.body, { status: 200, headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' } });
  }
  if (!/^[A-Za-z0-9_]+(\.[a-z]{2,4})?(\/[A-Za-z0-9_-]+(\.[a-z]{2,4})?){0,3}$/.test(rest)) return json({ error: 'Unsupported wethr.net path' }, 404);
  u.searchParams.delete('api_key');
  const res = await fetch('https://wethr.net/api/v2/' + rest + (u.search || ''), { signal: AbortSignal.timeout(20000),
    headers: { Authorization: 'Bearer ' + env.WETHR_API_KEY, Accept: 'application/json' } });
  return new Response(res.body, { status: res.status, headers: { 'Content-Type': res.headers.get('Content-Type') || 'application/json', 'Cache-Control': 'no-store' } });
}

/* ---- live lightning flashes (v3.41.0): WarPulse Lightning API (lightningapi.dev), key held as the LIGHTNING_KEY secret ----
   One request shape only: GET /api/lightning/flashes with a latitude/longitude box and a look-back in minutes.
   The API bills one call for every 100 flashes returned (at least one), so the box is limited in size and snapped
   outward to tenths of a degree, and each answer is kept at the edge for 45 seconds: reloading a view inside that
   time is answered from the copy and not billed again. X-Fetched-At tells the page how old a copy is. */
/* GET /api/models (v3.49.0): what GribStream's own catalogue says about each model the app uses: when it runs, how far ahead it
   reaches, its grid. The catalogue is free to read; the server's token rides along and never reaches the browser. The answer is
   the same for everyone and changes rarely, so it is kept at the edge for six hours. */
const MODEL_CODES = ['hrrr', 'hrrrsubh', 'rap', 'rrfs2dfld', 'nbm', 'gfs', 'ifsoper', 'gefsatmos', 'aifsoper', 'aigfssfc', 'aiwpfourcastnet', 'refsct', 'grefs', 'rtmaru', 'urma', 'mrms', 'nwmshortland'];
async function modelCatalogue(request, env, ctx) {
  if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
  if (!isSameOriginRead(request)) return json({ error: 'This route only answers the app itself.' }, 401, { 'Cache-Control': 'no-store' });
  if (!(await unlocked(request, env))) return json({ error: 'Locked. Enter the access code in Settings.' }, 401, { 'Cache-Control': 'no-store' });
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null, key = new Request('https://gribstream.com/api/v2/catalog/datasets?nws-terminal-models=1');
  if (cache) { const hit = await cache.match(key); if (hit) { const h = new Headers(hit.headers); h.set('X-Models-Cache', 'HIT'); h.set('Cache-Control', 'no-store'); return new Response(hit.body, { status: 200, headers: h }); } }
  const headers = { 'User-Agent': UA, Accept: 'application/json' }; if (env.GS_TOKEN) headers.Authorization = 'Bearer ' + env.GS_TOKEN;
  const label = (v) => (v && typeof v === 'object' ? v.label : v) || '';
  // one request for the whole catalogue: asking for sixteen entries at once tripped GribStream's rate limit (HTTP 429)
  const r = await fetch('https://gribstream.com/api/v2/catalog/datasets', { headers, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  if (!r.ok) return json({ error: 'The GribStream catalogue answered HTTP ' + r.status + '.' }, 502, { 'Cache-Control': 'no-store' });
  const all = await r.json(), list = Array.isArray(all) ? all : (all && (all.datasets || all.items)) || [], byCode = {};
  for (const d of list) if (d && d.code) byCode[d.code] = d;
  const got = MODEL_CODES.map((code) => {
    const c = byCode[code]; if (!c) return { code, error: 'not in the catalogue' };
    return { code, name: String(c.full_name || c.name || code).slice(0, 80), runs: String(label(c.run_cadence)).slice(0, 120), step: String(label(c.time_resolution)).slice(0, 120), grid: String(label(c.spatial_resolution)).slice(0, 80),
             leadMin: String(c.min_lead_time || ''), leadMax: String(c.max_lead_time || ''), members: c.is_ensemble ? +c.member_count || null : null, fields: +c.parameter_count || null };
  });
  const okN = got.filter((m) => !m.error).length;
  if (!okN) return json({ error: 'The GribStream catalogue did not answer.' }, 502, { 'Cache-Control': 'no-store' });
  const body = JSON.stringify({ at: new Date().toISOString(), source: 'https://gribstream.com/api/v2/catalog/datasets', models: got });
  const head = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Models-Cache': 'MISS' };
  if (cache && ctx && ctx.waitUntil && okN === got.length) ctx.waitUntil(cache.put(key, new Response(body, { status: 200, headers: { ...head, 'Cache-Control': 'public, max-age=21600' } })));
  return new Response(body, { status: 200, headers: head });
}

/* GET /api/radar/point (v3.51.0): the radar over one spot across the last 15 minutes, from the WarPulse radar service
   (lightningapi.dev). The RADAR_TILES_KEY secret is traded for a short-lived token; neither one reaches the browser.
   A lookup is billed as one radar tile, so each answer is kept at the edge for two minutes, and lookups stop short of the
   month's allowance: on pay-as-you-go the service keeps answering past it and bills each one. The token answer carries the
   month's allowance and the count used, which is what the stop is based on. */
let RADAR_TOK = null;   // { t, until, used, monthly, n }: token, when to renew it, tiles used when it was issued, the allowance, lookups made since
const RADAR_MARGIN = 250, RADAR_TOKEN_KEY = 'https://cache.nws-terminal/radar-token/v1';
async function radarToken(env, ctx, force) {
  const now = Date.now(), cache = typeof caches !== 'undefined' && caches.default ? caches.default : null;
  if (!force && RADAR_TOK && now < RADAR_TOK.until) return RADAR_TOK;
  if (!force && cache) { const hit = await cache.match(new Request(RADAR_TOKEN_KEY)); const j = hit ? await hit.json().catch(() => null) : null; if (j && j.t && now < j.until) { RADAR_TOK = { ...j, n: RADAR_TOK && RADAR_TOK.t === j.t ? RADAR_TOK.n : 0 }; return RADAR_TOK; } }
  const r = await fetch('https://api.lightningapi.dev/v1/radar-tiles/token', { method: 'POST', headers: { 'X-API-Key': env.RADAR_TILES_KEY, 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  if (!r.ok) { const e = new Error('The radar service refused the key (HTTP ' + r.status + ').'); e.status = r.status; throw e; }
  const j = await r.json().catch(() => null);
  if (!j || !j.token) throw new Error('The radar service sent no token.');
  const monthly = Number.isFinite(+j.monthly_tiles) ? +j.monthly_tiles : 0, used = Number.isFinite(+j.tiles_used) ? +j.tiles_used : 0, exp = Number.isFinite(+j.expires_at) ? +j.expires_at * 1000 : now + 36e5;
  // near the allowance the count is re-read every ten minutes; otherwise the token is kept until shortly before it lapses
  RADAR_TOK = { t: String(j.token), until: Math.max(now + 60000, Math.min(exp - 5 * 60000, now + (monthly && used >= monthly - 1000 ? 10 : 50) * 60000)), used, monthly, n: 0 };
  if (cache && ctx && ctx.waitUntil) ctx.waitUntil(cache.put(new Request(RADAR_TOKEN_KEY), new Response(JSON.stringify({ t: RADAR_TOK.t, until: RADAR_TOK.until, used, monthly }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=' + Math.max(60, Math.round((RADAR_TOK.until - now) / 1000)) } })));
  return RADAR_TOK;
}
async function radarPoint(request, env, ctx) {
  const NS = { 'Cache-Control': 'no-store' };
  if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
  if (!env.RADAR_TILES_KEY) return json({ error: 'No radar key on the server. Add the RADAR_TILES_KEY secret in Cloudflare.' }, 401, NS);
  if (!isSameOriginRead(request)) return json({ error: 'This route only answers the app itself.' }, 401, NS);
  if (!(await unlocked(request, env))) return json({ error: 'Locked. Enter the access code in Settings.' }, 401, NS);
  const q = new URL(request.url).searchParams, lat = Number(q.get('lat') || NaN), lon = Number(q.get('lon') || NaN);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return json({ error: 'Give lat and lon.' }, 400, NS);
  if (lat < 24 || lat > 50 || lon < -125 || lon > -66.5) return json({ error: 'This radar covers the continental US only.', outside: true }, 400, NS);
  const la = lat.toFixed(2), lo = lon.toFixed(2), cache = typeof caches !== 'undefined' && caches.default ? caches.default : null, key = new Request('https://cache.nws-terminal/radar-point/v1/' + la + '/' + lo);
  if (cache) { const hit = await cache.match(key); if (hit) { const h = new Headers(hit.headers); h.set('Cache-Control', 'no-store'); h.set('X-Radar-Cache', 'HIT'); return new Response(hit.body, { status: 200, headers: h }); } }
  let tok = await radarToken(env, ctx, false);
  const over = (k) => k.monthly > 0 && k.used + k.n >= k.monthly - RADAR_MARGIN;
  if (over(tok)) return json({ error: 'Radar lookups are paused: this month’s free allowance is nearly used.', paused: true, used: tok.used + tok.n, monthly: tok.monthly }, 429, NS);
  const ask = (k) => fetch('https://tiles.lightningapi.dev/v1/radar/history?lat=' + la + '&lon=' + lo + '&t=' + encodeURIComponent(k.t), { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  let r = await ask(tok);
  if (r.status === 401) { tok = await radarToken(env, ctx, true); if (over(tok)) return json({ error: 'Radar lookups are paused: this month’s free allowance is nearly used.', paused: true, used: tok.used, monthly: tok.monthly }, 429, NS); r = await ask(tok); }   // the token lapsed early: one new one, one more try
  if (!r.ok) return json({ error: 'The radar service answered HTTP ' + r.status + '.' }, r.status === 429 ? 429 : 502, NS);
  tok.n++;
  const j = await r.json().catch(() => null), pts = j && Array.isArray(j.points) ? j.points : null;
  if (!pts) return json({ error: 'The radar service sent an answer this app does not understand.' }, 502, NS);
  const points = pts.slice(-60).map((p) => ({ f: String(p && p.frame || '').slice(0, 12), dbz: p && typeof p.dbz === 'number' && Number.isFinite(p.dbz) ? Math.round(p.dbz * 10) / 10 : null })).filter((p) => /^\d{12}$/.test(p.f));
  const body = JSON.stringify({ at: new Date().toISOString(), lat: +la, lon: +lo, points, used: tok.used + tok.n, monthly: tok.monthly });
  const head = { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff' };
  if (cache && ctx && ctx.waitUntil) ctx.waitUntil(cache.put(key, new Response(body, { status: 200, headers: { ...head, 'Cache-Control': 'public, max-age=120' } })));
  return new Response(body, { status: 200, headers: { ...head, 'Cache-Control': 'no-store', 'X-Radar-Cache': 'MISS' } });
}

async function lightning(request, env, ctx) {
  if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
  if (!env.LIGHTNING_KEY) return json({ error: 'No lightning key on the server. Add the LIGHTNING_KEY secret in Cloudflare.' }, 401, { 'Cache-Control': 'no-store' });
  // a same-origin GET carries no Origin header, and older Safari sends no Sec-Fetch-Site: isSameOriginRead falls back to the Referer
  if (!isSameOriginRead(request)) return json({ error: 'This route only answers the app itself.' }, 401, { 'Cache-Control': 'no-store' });
  if (!(await unlocked(request, env))) return json({ error: 'Locked. Enter the access code in Settings.' }, 401, { 'Cache-Control': 'no-store' });
  const q = new URL(request.url).searchParams, num = (k) => { const v = q.get(k); return v == null || v === '' ? NaN : Number(v); };
  let s = num('min_lat'), n = num('max_lat'), w = num('min_lon'), e = num('max_lon'), m = num('since_minutes');
  if (![s, n, w, e].every(Number.isFinite) || s < -90 || n > 90 || w < -180 || e > 180 || s >= n || w >= e) return json({ error: 'Give min_lat, max_lat, min_lon and max_lon.' }, 400, { 'Cache-Control': 'no-store' });
  s = Math.floor(s * 10) / 10; n = Math.ceil(n * 10) / 10; w = Math.floor(w * 10) / 10; e = Math.ceil(e * 10) / 10;
  if (n - s > 25 || e - w > 40) return json({ error: 'That area is too large for live flashes.' }, 400, { 'Cache-Control': 'no-store' });
  m = Number.isFinite(m) ? Math.max(1, Math.min(15, Math.round(m))) : 15;
  const up = 'https://api.lightningapi.dev/v1/flashes?since_minutes=' + m + '&min_lat=' + s.toFixed(1) + '&max_lat=' + n.toFixed(1) + '&min_lon=' + w.toFixed(1) + '&max_lon=' + e.toFixed(1);
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null, cacheKey = new Request(up);   // the key is a header, so it is not part of what is stored
  const hit = cache ? await cache.match(cacheKey) : null;
  if (hit) { const h = new Headers(hit.headers); h.set('Cache-Control', 'no-store'); h.set('X-Lightning-Cache', 'hit'); return new Response(hit.body, { status: 200, headers: h }); }
  const res = await fetch(up, { signal: AbortSignal.timeout(20000), headers: { 'X-API-Key': env.LIGHTNING_KEY, Accept: 'application/json' } });
  const body = await res.text(), cost = res.headers.get('X-Quota-Cost') || '';
  if (!res.ok) return new Response(body.slice(0, 2000) || JSON.stringify({ error: 'HTTP ' + res.status }), { status: res.status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  const head = { 'Content-Type': 'application/json; charset=utf-8', 'X-Fetched-At': String(Date.now()), 'X-Quota-Cost': cost, 'X-Content-Type-Options': 'nosniff' };
  if (cache && ctx && ctx.waitUntil) ctx.waitUntil(cache.put(cacheKey, new Response(body, { status: 200, headers: { ...head, 'Cache-Control': 'public, max-age=45' } })));
  return new Response(body, { status: 200, headers: { ...head, 'Cache-Control': 'no-store', 'X-Lightning-Cache': 'miss' } });
}

async function proxyGribStream(rest, request, env) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204 });
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  if (!/^api\/v2\/[a-z0-9_]+\/(timeseries|history|forecasts?)$/i.test(rest)) {
    return json({ error: 'Unsupported GribStream path' }, 404);
  }
  const body = await request.text();
  if (body.length > 64 * 1024) return json({ error: 'Request body too large' }, 413);
  let auth = request.headers.get('Authorization');
  if (!auth && env.GS_TOKEN) {
    if (!isSameOrigin(request)) return json({ error: 'No GribStream token supplied' }, 401);
    if (!(await unlocked(request, env))) return json({ error: 'Locked. Enter the access code in Settings.' }, 401);
    auth = 'Bearer ' + env.GS_TOKEN;
  }
  if (!auth) return json({ error: 'No GribStream token. Add one in Settings & keys.' }, 401);
  const res = await fetch(GS_ORIGIN + '/' + rest, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: auth, 'User-Agent': UA },
    body,
    signal: AbortSignal.timeout(30000),
  });
  const headers = new Headers({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  const ct = res.headers.get('Content-Type');
  if (ct) headers.set('Content-Type', ct);
  return new Response(res.body, { status: res.status, headers });
}

/* Same-origin test that also works for GET: browsers send no Origin header
   on a same-origin GET, so fall back to the Referer when Sec-Fetch-Site is
   missing (older Safari). */
function isSameOriginRead(request) {
  const site = request.headers.get('Sec-Fetch-Site');
  if (site) return site === 'same-origin';
  const self = new URL(request.url).origin;
  const origin = request.headers.get('Origin');
  if (origin) return origin === self;
  const ref = request.headers.get('Referer');
  try { return !!ref && new URL(ref).origin === self; } catch { return false; }
}

/* ---- Wisconsin 511 road cameras (v3.66.0) ----
   WisDOT's developer API (511wi.gov). The key is the WI511_KEY secret. The API hands back every camera in the state and allows
   ten calls a minute, so the list is read at most once in ten minutes, trimmed to what the app shows, and kept; each request is
   then answered from that copy by distance. Only two kinds of address are passed on: a still, rebuilt here from the view number
   (511wi.gov/map/Cctv/<n>), and a video playlist on a dot.wi.gov host. */
const WI511 = 'https://511wi.gov', WI_KEEP_MS = 600000;
let wiMem = null;   // { at, list }
function wiVideo(u) {
  u = typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(u) ? u : '';
  if (!u) return '';
  try { const x = new URL(u); return (x.hostname === 'dot.wi.gov' || x.hostname.endsWith('.dot.wi.gov')) && /\.m3u8$/i.test(x.pathname) ? u : ''; } catch { return ''; }
}
function wiTrim(raw) {
  const out = [], seen = new Set();
  for (const c of Array.isArray(raw) ? raw : []) {
    if (!c) continue;
    const lat = Number(c.Latitude), lon = Number(c.Longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) continue;
    const road = String(c.Roadway || c.RoadwayName || '').trim().slice(0, 40);
    const place = String(c.Location || road || 'Road camera').trim().slice(0, 120);
    const dir = String(c.Direction || c.DirectionOfTravel || '').trim();
    // one record per view; an older, flat record carries its one view on the camera itself
    const views = Array.isArray(c.Views) && c.Views.length ? c.Views : [{ Id: c.Id, Url: c.Url, Status: c.Status, Description: '', VideoUrl: c.VideoUrl }];
    for (const v of views) {
      if (!v || /^disabled$/i.test(String(v.Status || '').trim())) continue;
      const m = /\/map\/Cctv\/(\d+)/i.exec(String(v.Url || '')), id = m ? m[1] : (/^\d+$/.test(String(v.Id)) ? String(v.Id) : '');
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const d = String(v.Description || '').trim().slice(0, 60);
      out.push({ id, title: d && d.toLowerCase() !== place.toLowerCase() ? place + ' · ' + d : place, road, dir: /^(none|unknown|)$/i.test(dir) ? '' : dir.slice(0, 20),
                 lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5, county: String(c.County || '').trim().slice(0, 40), video: wiVideo(v.VideoUrl) });
    }
  }
  return out;
}
async function wiList(env, ctx) {
  const now = Date.now();
  if (wiMem && now - wiMem.at < WI_KEEP_MS) return wiMem.list;
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null, cacheKey = new Request(WI511 + '/api/v2/get/cameras?format=json');   // the key is left out of what is stored
  const hit = cache ? await cache.match(cacheKey) : null;
  if (hit) { try { const list = await hit.json(); if (Array.isArray(list)) { wiMem = { at: Number(hit.headers.get('X-Fetched-At')) || now, list }; return list; } } catch { /* read it again below */ } }
  const stop = (status, why) => { const e = new Error(why); e.status = status; return e; };   // never carries the address, which holds the key
  let res;
  const ask = (p) => fetch(WI511 + p + '?key=' + encodeURIComponent(env.WI511_KEY) + '&format=json', { headers: { Accept: 'application/json', 'User-Agent': UA }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  try { res = await ask('/api/v2/get/cameras'); if (res.status === 404) res = await ask('/api/getcameras'); }   // the documented address, then the one it replaced
  catch (err) { if (wiMem) return wiMem.list; throw stop(err && err.name === 'TimeoutError' ? 504 : 502, 'no answer'); }
  if (!res.ok) { if (wiMem && res.status !== 401 && res.status !== 403) return wiMem.list; throw stop(res.status, 'refused'); }
  let raw = null; try { raw = await res.json(); } catch { raw = null; }
  if (!Array.isArray(raw)) { if (wiMem) return wiMem.list; throw stop(502, 'no list'); }
  const list = wiTrim(raw);
  wiMem = { at: now, list };
  if (cache && ctx && ctx.waitUntil) ctx.waitUntil(cache.put(cacheKey, new Response(JSON.stringify(list), { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=600', 'X-Fetched-At': String(now) } })));
  return list;
}
/* v3.89.0: the maps ask for every camera inside a box (w,s,e,n) rather than the nearest few to a point */
function camBox(u) {
  const v = String(u.searchParams.get('box') || '').split(',').map(Number);
  if (v.length !== 4 || !v.every(Number.isFinite) || v[0] >= v[2] || v[1] >= v[3] || v[0] < -180 || v[2] > 180 || v[1] < -90 || v[3] > 90) return null;
  return v;
}
const inCamBox = (c, b) => c.lon >= b[0] && c.lon <= b[2] && c.lat >= b[1] && c.lat <= b[3];
async function wicams(request, env, ctx) {
  const NS = { 'Cache-Control': 'no-store' };
  if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405, NS);
  if (!env.WI511_KEY) return json({ error: 'No Wisconsin 511 key on the server. Add the WI511_KEY secret in Cloudflare.' }, 401, NS);
  if (!isSameOriginRead(request)) return json({ error: 'This route only answers the app itself.' }, 401, NS);
  if (!(await unlocked(request, env))) return json({ error: 'Locked. Enter the access code in Settings.' }, 401, NS);
  const u = new URL(request.url), lat = Number(u.searchParams.get('lat')), lon = Number(u.searchParams.get('lon')), bx = camBox(u);
  if (bx) {   // v3.89.0: every camera in a box, for the maps
    if (bx[2] < -93.0 || bx[0] > -86.6 || bx[3] < 42.4 || bx[1] > 47.4) return json({ total: 0, cams: [] }, 200, NS);
    let all; try { all = await wiList(env, ctx); } catch (err) { return json({ error: 'Wisconsin 511 cameras are unavailable' + (err && err.status ? ' (' + err.status + ').' : '.') }, 502, NS); }
    const inside = all.filter((c) => inCamBox(c, bx));
    return json({ total: inside.length, cams: inside.slice(0, 5000) }, 200, NS);
  }
  if (!u.searchParams.get('lat') || !u.searchParams.get('lon') || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return json({ error: 'lat/lon required' }, 400, NS);
  const r = Math.min(250, Math.max(1, Math.round(Number(u.searchParams.get('r')) || 50)));          // km
  const limit = Math.min(60, Math.max(1, Math.round(Number(u.searchParams.get('limit')) || 24)));
  const rad = Math.PI / 180, dLat = r / 111, dLon = r / (111 * Math.max(0.2, Math.cos(lat * rad)));
  // a place whose circle cannot reach Wisconsin is answered without asking WisDOT
  if (lat < 42.4 - dLat || lat > 47.4 + dLat || lon < -93.0 - dLon || lon > -86.6 + dLon) return json({ radiusKm: r, total: 0, more: false, cams: [] }, 200, NS);
  let list;
  try { list = await wiList(env, ctx); }
  catch (err) {
    const s = err && err.status;
    if (s === 401 || s === 403) return json({ error: 'Wisconsin 511 did not accept the key in WI511_KEY.' }, 401, NS);
    if (s === 429) return json({ error: 'Wisconsin 511 allows ten requests a minute and that was reached. Try again shortly.' }, 429, NS);
    if (s === 504) return json({ error: 'Wisconsin 511 did not answer in time.' }, 504, NS);
    return json({ error: err && err.message === 'no list' ? 'Wisconsin 511 did not send a camera list. The key may not be active yet.' : 'Wisconsin 511 cameras are unavailable' + (s ? ' (' + s + ').' : '.') }, 502, NS);
  }
  const km = (la, lo) => { const a = Math.sin((la - lat) * rad / 2) ** 2 + Math.cos(lat * rad) * Math.cos(la * rad) * Math.sin((lo - lon) * rad / 2) ** 2; return 12742 * Math.asin(Math.sqrt(a)); };
  const near = list.map((c) => ({ c, d: km(c.lat, c.lon) })).filter((x) => x.d <= r).sort((a, b) => a.d - b.d);
  return json({ radiusKm: r, total: near.length, more: near.length > limit, cams: near.slice(0, limit).map((x) => x.c) }, 200, NS);
}

/* ---- State DOT road cameras whose servers do not answer a browser (v3.86.0) ----
   Michigan DOT (MiDrive), ALDOT (ALGO Traffic), ODOT (TripCheck) and South Dakota DOT publish their camera lists openly but
   send no CORS header, so the app asks here. Each list is read at most once in 30 minutes, trimmed to what a camera card
   needs, and kept in memory and in the edge cache; a request is answered with the cameras nearest the point. No keys. */
const DOT_KEEP_MS = 30 * 60000, dotMem = {};
const DOT_SRC = {
  mi: { url: 'https://mdotjboss.state.mi.us/MiDrive/camera/list', attr: 'Michigan DOT', page: 'https://mdotjboss.state.mi.us/MiDrive/map', trim: (raw) => {
    const out = [];
    for (const c of Array.isArray(raw) ? raw : []) {
      const cty = String(c && c.county || ''), img = String(c && c.image || '');
      const ll = /lat=(-?[\d.]+)&(?:amp;)?lon=(-?[\d.]+)/.exec(cty), id = /[?&](?:amp;)?id=(\d+)/.exec(cty), src = /src="([^"]+)"/.exec(img);
      if (!ll || !src) continue;
      out.push({ id: id ? id[1] : src[1].slice(-40), title: (String(c.route || '') + ' ' + String(c.location || '')).replace(/\s+/g, ' ').trim(), road: String(c.route || '').trim(),
                 county: cty.replace(/<[^>]*>[\s\S]*$/, '').replace(/\s*County\s*$/i, '').trim(), dir: '', img: src[1].replace(/&amp;/g, '&'), lat: +ll[1], lon: +ll[2] });
    }
    return out;
  } },
  al: { url: 'https://api.algotraffic.com/v4.0/Cameras', attr: 'ALDOT ALGO Traffic', page: 'https://algotraffic.com/', trim: (raw) => {
    const out = [];
    for (const c of Array.isArray(raw) ? raw : []) {
      if (!c || (c.accessLevel && c.accessLevel !== 'Public')) continue;
      const L = c.location || {};
      out.push({ id: c.id, title: [L.displayRouteDesignator, L.displayCrossStreet ? '@ ' + L.displayCrossStreet : ''].filter(Boolean).join(' ') + (L.city ? ', ' + L.city : ''), road: L.displayRouteDesignator || '',
                 dir: L.direction || '', county: L.county || '', img: c.snapshotImageUrl || c.mapImageUrl || '', video: c.playbackUrls && c.playbackUrls.hls || '', lat: +L.latitude, lon: +L.longitude, page: c.permLink || '' });
    }
    return out;
  } },
  or: { url: 'https://tripcheck.com/Scripts/map/data/cctvinventory.js', text: true, attr: 'ODOT TripCheck', page: 'https://tripcheck.com/', trim: (txt) => {
    const a = txt.indexOf('{'), b = txt.lastIndexOf('}'); if (a < 0 || b < a) return [];
    let j; try { j = JSON.parse(txt.slice(a, b + 1)); } catch { return []; }
    const out = [];
    for (const f of (j && j.features) || []) {
      const x = f && f.attributes || {}; if (!x.filename) continue;
      out.push({ id: x.cameraId + '-' + x.publishedImageId, title: String(x.title || '').trim(), road: String(x.route || '').trim(), img: 'https://tripcheck.com/RoadCams/cams/' + encodeURIComponent(x.filename), lat: +x.latitude, lon: +x.longitude });
    }
    return out;
  } },
  sd: { url: 'https://sd.cdn.iteris-atis.com/geojson/icons/metadata/icons.cameras.geojson', attr: 'South Dakota DOT', page: 'https://sd511.org/', trim: (raw) => {
    const out = [];
    for (const f of (raw && raw.features) || []) {
      const p = f && f.properties || {}, xy = f && f.geometry && f.geometry.coordinates || [];
      for (const c of p.cameras || []) out.push({ id: f.id + '-' + c.id, title: String(c.description || p.name || '').trim(), road: String(p.route || '').trim(), img: c.image || '', lat: +xy[1], lon: +xy[0] });
    }
    return out;
  } }
};
async function dotList(st, ctx) {
  const S = DOT_SRC[st], now = Date.now(), m = dotMem[st], keep = S.keep || DOT_KEEP_MS;
  if (m && now - m.at < keep) return m.list;
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null, cacheKey = new Request('https://nws-terminal.internal/dotcams/' + st);
  const hit = cache ? await cache.match(cacheKey) : null;
  if (hit) { const at = Number(hit.headers.get('X-Fetched-At')) || 0; if (now - at < keep) { try { const list = await hit.json(); dotMem[st] = { at, list }; return list; } catch { /* read it fresh */ } } }
  const one = async (url, text) => {
    let res;
    try { res = await fetch(url, { headers: { Accept: text ? '*/*' : 'application/json', 'User-Agent': UA }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) }); }
    catch (err) { throw Object.assign(new Error('no answer' + (err && err.message ? ': ' + String(err.message).slice(0, 80) : '')), { status: err && err.name === 'TimeoutError' ? 504 : 502 }); }
    if (!res.ok) throw Object.assign(new Error('refused'), { status: res.status });
    try { return text ? await res.text() : await res.json(); } catch { return null; }
  };
  let raw;
  try { raw = S.urls ? await Promise.all(S.urls.map((url, i) => one(url, S.text && S.text[i]))) : await one(S.url, S.text); }   // v3.88.0: a source may need two files
  catch (err) { if (m) return m.list; throw err; }
  const list = (S.trim(raw) || []).filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lon) && Math.abs(c.lat) <= 90 && Math.abs(c.lon) <= 180 && !(c.lat === 0 && c.lon === 0) && /^https?:\/\//i.test(c.img));
  if (!list.length) { if (m) return m.list; throw Object.assign(new Error('no list'), { status: 502 }); }
  dotMem[st] = { at: now, list };
  if (cache && ctx && ctx.waitUntil) ctx.waitUntil(cache.put(cacheKey, new Response(JSON.stringify(list), { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=' + Math.round(keep / 1000), 'X-Fetched-At': String(now) } })));
  return list;
}
async function dotcams(request, env, ctx) {
  const NS = { 'Cache-Control': 'no-store' };
  if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405, NS);
  if (!isSameOriginRead(request)) return json({ error: 'This route only answers the app itself.' }, 401, NS);
  if (!(await unlocked(request, env))) return json({ error: 'Locked. Enter the access code in Settings.' }, 401, NS);
  const u = new URL(request.url), st = u.searchParams.get('st'), lat = Number(u.searchParams.get('lat')), lon = Number(u.searchParams.get('lon')), bx = camBox(u);
  if (!DOT_SRC[st]) return json({ error: 'Unknown camera source' }, 400, NS);
  if (bx) {   // v3.89.0: every camera in a box, for the maps
    let all; try { all = await dotList(st, ctx); }
    catch (err) { return json({ error: DOT_SRC[st].attr + ' cameras are unavailable' + (err && err.status ? ' (' + err.status + ').' : '.') }, 502, NS); }
    const inside = all.filter((c) => inCamBox(c, bx));
    return json({ total: inside.length, cams: inside.slice(0, 5000).map((c) => Object.assign({ attr: DOT_SRC[st].attr, page: c.page || DOT_SRC[st].page }, c)) }, 200, NS);
  }
  if (!u.searchParams.get('lat') || !u.searchParams.get('lon') || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return json({ error: 'lat/lon required' }, 400, NS);
  const r = Math.min(350, Math.max(1, Math.round(Number(u.searchParams.get('r')) || 50))), limit = Math.min(80, Math.max(1, Math.round(Number(u.searchParams.get('limit')) || 40)));
  let list;
  try { list = await dotList(st, ctx); }
  catch (err) { return json({ error: DOT_SRC[st].attr + ' cameras are unavailable' + (err && err.status ? ' (' + err.status + (err.message ? ', ' + err.message : '') + ').' : '.') }, 502, NS); }
  const rad = Math.PI / 180, km = (la, lo) => { const a = Math.sin((la - lat) * rad / 2) ** 2 + Math.cos(lat * rad) * Math.cos(la * rad) * Math.sin((lo - lon) * rad / 2) ** 2; return 12742 * Math.asin(Math.sqrt(a)); };
  const near = list.map((c) => ({ c, d: km(c.lat, c.lon) })).filter((x) => x.d <= r).sort((a, b) => a.d - b.d);
  return json({ radiusKm: r, total: near.length, more: near.length > limit, cams: near.slice(0, limit).map((x) => Object.assign({ attr: DOT_SRC[st].attr, page: x.c.page || DOT_SRC[st].page }, x.c)) }, 200, NS);
}

/* ---- Live-streamed cameras on YouTube (v3.100.0; Hampton Beach and Boston and Maine Live added in v3.101.0) ----
   Channels that stream cameras around the clock: Tavern League of Railfans (railcams at venues in Wisconsin and Illinois),
   Hampton Beach - Official (two cameras on Hampton Beach, NH), Boston and Maine Live (cameras across New England) and, from v3.103.0,
   51 city cameras in 27 metro areas from 26 more channels, from v3.104.0 55 more from 33 more channels, from v3.105.0 49 more
   of Boston and Maine Live's, from v3.106.0 40 more from 19 more channels, from v3.107.0 Salisbury Beach's two, and from v3.198.0
   30 more in Wisconsin from 9 more channels and three carried before. A stream's video id changes whenever it is restarted
   (Oconomowoc moved from InA2ZnPdCz0 to 5O7Q-ksTiP4 in late 2026), so the ids below are only a fallback: this route reads each
   channel's Live tab, a public page that needs no key, at most once in fifteen minutes, and gives each camera the stream
   YouTube marks LIVE whose title names the camera's town, preferring one that names its venue (tag) and never taking one
   that names another camera's venue on the same channel. Replays are left out. When YouTube cannot be read, the last good
   reading is used and its age is given; with none, the ids below (live on 1 December 2026), marked unchecked. Each position
   is the venue's street address (Hampton Beach's own camera: the beach itself, as no address is published), geocoded with
   OpenStreetMap (Nominatim) on 1 December 2026. A new camera on a channel is listed under "unmatched" until it is added here. */
const LIVE_KEEP_MS = 15 * 60000, LIVE_RETRY_MS = 2 * 60000, liveMem = {};
const LIVE_CHANNELS = {
  tlr: { id: 'UCzXQtf59x5F93X8NAUfx1Vw', name: 'Tavern League of Railfans', url: 'https://www.youtube.com/@TavernLeagueOfRailfans', about: 'railcams, each hosted by the business it is named for', kind: 'railcam', also: true },
  hbo: { id: 'UCztcSr39dluY_X0U7Nu2C7A', name: 'Hampton Beach - Official', url: 'https://www.youtube.com/@HamptonNHBeach', about: 'cameras on Hampton Beach, NH', kind: 'webcam', also: true },
  bml: { id: 'UC8gbWbcNNyb5-NIXvFklkOA', name: 'Boston and Maine Live', url: 'https://www.youtube.com/@bostonandmainelive', about: 'webcams across New England', kind: 'webcam', also: true },
  // v3.103.0: city cameras, from the operator's own channel (camera networks, TV stations, cities, universities, venues); 24/7 news, walking tours, one-off events, restreams of others' cameras and street cameras pointed at people's lives are left out
  ec: { id: 'UC6qrG3W8SMK0jior2olka3g', name: 'EarthCam', url: 'https://www.youtube.com/@EarthCam', about: 'city and landmark cameras', kind: 'cam' },
  etv: { id: 'UCRuyAVeVd7oUwh0LWmxxBBQ', name: 'earthTV', url: 'https://www.youtube.com/channel/UCRuyAVeVd7oUwh0LWmxxBBQ', about: 'landmark cameras', kind: 'cam' },
  mke: { id: 'UCgWmWt_zIBk-X4sCk8fgANA', name: 'MKElivecam', url: 'https://www.youtube.com/channel/UCgWmWt_zIBk-X4sCk8fgANA', about: 'MKE.com cameras over downtown Milwaukee', kind: 'cam', also: true },
  axmw: { id: 'UCk27XZ4bnNTtZKz2urL1HmQ', name: 'Axis Midwest Tech Channel', url: 'https://www.youtube.com/channel/UCk27XZ4bnNTtZKz2urL1HmQ', about: 'Axis Communications rooftop cameras', kind: 'cam' },
  axsc: { id: 'UCdiPSngCBBo_6DBbj7oWNow', name: 'Axis Experience Center South Central', url: 'https://www.youtube.com/channel/UCdiPSngCBBo_6DBbj7oWNow', about: 'an Axis Communications rooftop camera', kind: 'cam' },
  camst: { id: 'UCs8QCDKYww0gFmZkJ3JHiBQ', name: 'CamStreamer', url: 'https://www.youtube.com/channel/UCs8QCDKYww0gFmZkJ3JHiBQ', about: 'Axis Experience Center cameras', kind: 'cam' },
  tp: { id: 'UCegzBUd6-PYoO_v7gjJgufg', name: 'Teleport.camera', url: 'https://www.youtube.com/channel/UCegzBUd6-PYoO_v7gjJgufg', about: 'hotel and beach cameras', kind: 'cam' },
  abc7sf: { id: 'UCYUbNjkuE4lsr2v1Id2O1oA', name: 'ABC7 News Bay Area', url: 'https://www.youtube.com/channel/UCYUbNjkuE4lsr2v1Id2O1oA', about: 'station cameras', kind: 'cam' },
  stl: { id: 'UCrtIIVfi-5tMlVXdMDzOMUA', name: 'StreamTime Live', url: 'https://www.youtube.com/channel/UCrtIIVfi-5tMlVXdMDzOMUA', about: 'waterfront cameras', kind: 'cam' },
  uw: { id: 'UCHZoP1Jy-g_h3sqzScrOEwQ', name: 'UW Video', url: 'https://www.youtube.com/channel/UCHZoP1Jy-g_h3sqzScrOEwQ', about: 'University of Washington cameras', kind: 'cam', also: true },
  ptz: { id: 'UCG8-xn6zUbEqmqlnsvrD33Q', name: 'PTZtv', url: 'https://www.youtube.com/channel/UCG8-xn6zUbEqmqlnsvrD33Q', about: 'port and beach cameras', kind: 'cam' },
  hwd: { id: 'UCVtTjaaajzCaWsMxHBmTIsA', name: 'City of Hollywood', url: 'https://www.youtube.com/channel/UCVtTjaaajzCaWsMxHBmTIsA', about: 'the city’s beach camera', kind: 'cam' },
  lvc: { id: 'UCCs9Fy2QlMXah1JPxRs9Xdw', name: 'City of Las Vegas TV', url: 'https://www.youtube.com/channel/UCCs9Fy2QlMXah1JPxRs9Xdw', about: 'the city’s rooftop camera', kind: 'cam' },
  las: { id: 'UCYDCnc3YBEqxfuhvQ4rxqSA', name: 'LAS Vegas Airport LIVE', url: 'https://www.youtube.com/channel/UCYDCnc3YBEqxfuhvQ4rxqSA', about: 'an airport camera', kind: 'cam' },
  wsmv: { id: 'UCW3Vc0gEOccJrQC-a25nGdg', name: 'WSMV 4 Nashville', url: 'https://www.youtube.com/channel/UCW3Vc0gEOccJrQC-a25nGdg', about: 'station cameras', kind: 'cam' },
  onb: { id: 'UCWowQG7UH7CL50ihuJP_J1w', name: 'On Broadway (Nashville)', url: 'https://www.youtube.com/channel/UCWowQG7UH7CL50ihuJP_J1w', about: 'a Lower Broadway camera', kind: 'cam' },
  sdwc: { id: 'UC88QpAaX8sdqm1fWYSjzbSQ', name: 'San Diego Web Cam', url: 'https://www.youtube.com/channel/UC88QpAaX8sdqm1fWYSjzbSQ', about: 'bay cameras', kind: 'cam', also: true },
  abc13: { id: 'UCDmNmxF3ZVMeGyvWE9tOqPQ', name: 'ABC13 Houston', url: 'https://www.youtube.com/channel/UCDmNmxF3ZVMeGyvWE9tOqPQ', about: 'station cameras', kind: 'cam' },
  boesen: { id: 'UCPQHImqkYaf7h3PzfQI9OmA', name: 'Boesen Law', url: 'https://www.youtube.com/channel/UCPQHImqkYaf7h3PzfQI9OmA', about: 'a downtown Denver camera', kind: 'cam' },
  gdyr: { id: 'UCSs1bHCZJ24SIsXnuTeeQOw', name: 'City of Goodyear', url: 'https://www.youtube.com/channel/UCSs1bHCZJ24SIsXnuTeeQOw', about: 'the city’s camera', kind: 'cam' },
  mncam: { id: 'UCGMCIiOelr1UlVNxFXibrgQ', name: 'MNCam', url: 'https://www.youtube.com/channel/UCGMCIiOelr1UlVNxFXibrgQ', about: 'an MSP airport camera', kind: 'cam' },
  boatnerd: { id: 'UCqfPoSUtVhsQp2AmJ4uot1w', name: 'BoatNerd', url: 'https://www.youtube.com/channel/UCqfPoSUtVhsQp2AmJ4uot1w', about: 'a Detroit River camera', kind: 'cam' },
  fox2stl: { id: 'UClMs26ViHFMy7MS897Alcxw', name: 'FOX 2 St. Louis', url: 'https://www.youtube.com/channel/UClMs26ViHFMy7MS897Alcxw', about: 'a station camera', kind: 'cam' },
  cpl: { id: 'UCScr1jPa4ECbP4fI0J6gRyA', name: 'Cleveland Public Library', url: 'https://www.youtube.com/channel/UCScr1jPa4ECbP4fI0J6gRyA', about: 'a weather camera', kind: 'cam' },
  pcw: { id: 'UC23g3NTQJs7sKaBRxeGyDPw', name: 'Portland’s CW', url: 'https://www.youtube.com/channel/UC23g3NTQJs7sKaBRxeGyDPw', about: 'a camera on KOIN Tower', kind: 'cam' },
  ut: { id: 'UCHhQ_iPVCxf_4_wa6YKeoYA', name: 'UTampa Video Channel', url: 'https://www.youtube.com/channel/UCHhQ_iPVCxf_4_wa6YKeoYA', about: 'a University of Tampa camera', kind: 'cam' },
  // v3.104.0: more cities (Wisconsin, Duluth, Buffalo, Cincinnati, Dayton, Raleigh, Charleston, Key West, Honolulu, Reno and others), chosen the same way
  dhc: { id: 'UCzkaQrI9-nSv373EvK5p0SQ', name: 'Duluth Harbor Cam', url: 'https://www.youtube.com/channel/UCzkaQrI9-nSv373EvK5p0SQ', about: 'harbor and city cameras in Duluth and Superior', kind: 'cam', also: true },
  neenah: { id: 'UCt1-zxvKU4YKAqyazdcJEow', name: 'City of Neenah', url: 'https://www.youtube.com/channel/UCt1-zxvKU4YKAqyazdcJEow', about: 'the city’s cameras', kind: 'cam', also: true },
  vsheb: { id: 'UCidgJyUlJHtDx9i-E1ym60g', name: 'Visit Sheboygan', url: 'https://www.youtube.com/channel/UCidgJyUlJHtDx9i-E1ym60g', about: 'lakefront cameras', kind: 'cam', also: true },
  sbay: { id: 'UCHYDlYVS0Lb8M7WCMAlNp4g', name: 'Sturgeon Bay', url: 'https://www.youtube.com/channel/UCHYDlYVS0Lb8M7WCMAlNp4g', about: 'cameras on the Door County Maritime Museum', kind: 'cam', also: true },
  fr24: { id: 'UCcGI_kXwKl_QhyW9jK_8gIA', name: 'Flightradar24', url: 'https://www.youtube.com/channel/UCcGI_kXwKl_QhyW9jK_8gIA', about: 'airport cameras', kind: 'cam' },
  corpx: { id: 'UChuXpVaax2jRcmmGKvJ_cWA', name: 'Corporex Companies', url: 'https://www.youtube.com/channel/UChuXpVaax2jRcmmGKvJ_cWA', about: 'a camera on the Cincinnati skyline', kind: 'cam' },
  wdtn: { id: 'UC659PRLT5K2h7QBLN2Q6Iaw', name: 'WDTN 2 News', url: 'https://www.youtube.com/channel/UC659PRLT5K2h7QBLN2Q6Iaw', about: 'a downtown Dayton camera', kind: 'cam' },
  btpm: { id: 'UCN8tDK98j963MHZ5BJ15CeA', name: 'Buffalo Toronto Public Media', url: 'https://www.youtube.com/channel/UCN8tDK98j963MHZ5BJ15CeA', about: 'a rooftop camera', kind: 'cam' },
  wivb: { id: 'UCENwe4N7FQCfIWY5wEjimNA', name: 'News 4 Buffalo (WIVB)', url: 'https://www.youtube.com/channel/UCENwe4N7FQCfIWY5wEjimNA', about: 'station cameras', kind: 'cam' },
  bnp: { id: 'UCVk_uw6q7L-zjnIeL3VeaCw', name: 'Buffalo and Erie County Naval & Military Park', url: 'https://www.youtube.com/channel/UCVk_uw6q7L-zjnIeL3VeaCw', about: 'a camera on the park', kind: 'cam' },
  csm: { id: 'UCAV73DI_2oWdCWCJvUerUdQ', name: 'Church Street Marketplace', url: 'https://www.youtube.com/channel/UCAV73DI_2oWdCWCJvUerUdQ', about: 'a camera on the marketplace', kind: 'cam' },
  rch: { id: 'UCjBTdlFa28vCjI6m9kIM7gA', name: 'Resorts Casino Hotel', url: 'https://www.youtube.com/channel/UCjBTdlFa28vCjI6m9kIM7gA', about: 'a beach camera', kind: 'cam' },
  ncsu: { id: 'UCpyvIHANW0AIb1BvBLGjorw', name: 'NC State Security Applications', url: 'https://www.youtube.com/channel/UCpyvIHANW0AIb1BvBLGjorw', about: 'NC State campus cameras', kind: 'cam' },
  cary: { id: 'UCFO7o7pWJ05YPZH6-T0hiyw', name: 'Town of Cary', url: 'https://www.youtube.com/channel/UCFO7o7pWJ05YPZH6-T0hiyw', about: 'a downtown camera', kind: 'cam' },
  apex: { id: 'UCqXHHT3ybdTRXMEWuDmtamQ', name: 'Town of Apex', url: 'https://www.youtube.com/channel/UCqXHHT3ybdTRXMEWuDmtamQ', about: 'a downtown camera', kind: 'cam' },
  cofc: { id: 'UC7uz5eStbaIddGGvNUxiP1Q', name: 'College of Charleston', url: 'https://www.youtube.com/channel/UC7uz5eStbaIddGGvNUxiP1Q', about: 'campus cameras', kind: 'cam', also: true },
  mbt: { id: 'UC_fclmrAMo6eXyXCZ9LILew', name: 'Myrtle Beach Today', url: 'https://www.youtube.com/channel/UC_fclmrAMo6eXyXCZ9LILew', about: 'beach cameras', kind: 'cam' },
  s911: { id: 'UCGG6iTf5eFcFY0OeIyjfbVQ', name: '911 Surf Report', url: 'https://www.youtube.com/channel/UCGG6iTf5eFcFY0OeIyjfbVQ', about: 'beach cameras', kind: 'cam' },
  ssa: { id: 'UCznXKvxj3U1dEQDprXBmlQA', name: 'See St. Augustine', url: 'https://www.youtube.com/channel/UCznXKvxj3U1dEQDprXBmlQA', about: 'cameras across St. Augustine', kind: 'cam', also: true },
  wghf: { id: 'UCYCVwMuFBia4usSBbFj2Ycg', name: 'Winter Garden Heritage Foundation', url: 'https://www.youtube.com/channel/UCYCVwMuFBia4usSBbFj2Ycg', about: 'a downtown camera', kind: 'cam' },
  fktv: { id: 'UC_JkC_sNaRfTrbRw9_b2QoA', name: 'FloridaKeysTV', url: 'https://www.youtube.com/channel/UC_JkC_sNaRfTrbRw9_b2QoA', about: 'Florida Keys cameras', kind: 'cam' },
  pim: { id: 'UClcrEBzk8rQWpLhbBu1RLqQ', name: 'Progressive Integrated Marketing', url: 'https://www.youtube.com/channel/UClcrEBzk8rQWpLhbBu1RLqQ', about: 'Key West cameras', kind: 'cam' },
  frch: { id: 'UCUGLW7frBF6Sqe3vDGfd3zg', name: 'Frenchy’s', url: 'https://www.youtube.com/channel/UCUGLW7frBF6Sqe3vDGfd3zg', about: 'a beach camera', kind: 'cam' },
  chat: { id: 'UCxKhdd5yqKzEB-QWXHvjmTw', name: 'City of Chattanooga', url: 'https://www.youtube.com/channel/UCxKhdd5yqKzEB-QWXHvjmTw', about: 'Walnut Street Bridge cameras', kind: 'cam' },
  ozp: { id: 'UCspnu6n44ydqafj6nFIw5hw', name: 'Ozolio Plus', url: 'https://www.youtube.com/channel/UCspnu6n44ydqafj6nFIw5hw', about: 'hotel and resort cameras', kind: 'cam' },
  ozl: { id: 'UC5lNakfSdpqXCW214H5sBgQ', name: 'Ozolio Live', url: 'https://www.youtube.com/channel/UC5lNakfSdpqXCW214H5sBgQ', about: 'hotel and resort cameras', kind: 'cam' },
  waqa: { id: 'UCJW_nwNBvudCacX7c5hR6aA', name: 'Waikiki Aquarium', url: 'https://www.youtube.com/channel/UCJW_nwNBvudCacX7c5hR6aA', about: 'a surf camera', kind: 'cam' },
  rarch: { id: 'UCoMV7FZZNv0qhlyJO-8xqIw', name: 'City of Reno (Reno Arch)', url: 'https://www.youtube.com/channel/UCoMV7FZZNv0qhlyJO-8xqIw', about: 'the city’s Reno Arch camera', kind: 'cam' },
  rplaza: { id: 'UCcDDEzMRly4_FRH3LxOpDNQ', name: 'City of Reno (City Plaza)', url: 'https://www.youtube.com/channel/UCcDDEzMRly4_FRH3LxOpDNQ', about: 'the city’s City Plaza camera', kind: 'cam' },
  unr: { id: 'UCB3qNsuIwrYzb3knkzboSug', name: 'University of Nevada, Reno', url: 'https://www.youtube.com/channel/UCB3qNsuIwrYzb3knkzboSug', about: 'campus cameras', kind: 'cam' },
  tls: { id: 'UCCG1RLmUI06JnYlt08bh7Mw', name: 'Tucson Live Stream', url: 'https://www.youtube.com/channel/UCCG1RLmUI06JnYlt08bh7Mw', about: 'downtown Tucson cameras', kind: 'cam' },
  phl: { id: 'UCefcZWd7iNbBwydSPCOlOTw', name: 'Portland Head Light', url: 'https://www.youtube.com/channel/UCefcZWd7iNbBwydSPCOlOTw', about: 'a camera on Casco Bay', kind: 'cam' },
  lpfa: { id: 'UCMMBk7t5_yJ03OWwHdGTWOw', name: 'Lorain Port and Finance Authority', url: 'https://www.youtube.com/channel/UCMMBk7t5_yJ03OWwHdGTWOw', about: 'harbor cameras', kind: 'cam' },
  uiuc: { id: 'UCzq2rnoZ4iC-30wYZkqRrGw', name: 'University of Illinois Urbana-Champaign', url: 'https://www.youtube.com/channel/UCzq2rnoZ4iC-30wYZkqRrGw', about: 'campus cameras', kind: 'cam', also: true },   // v3.106.0
  jdfc: { id: 'UCjJ007OIJGw5A54sfi94cwQ', name: 'Juan De Fuca Cottages', url: 'https://www.youtube.com/channel/UCjJ007OIJGw5A54sfi94cwQ', about: 'a Dungeness Bay camera', kind: 'cam' },   // v3.106.0
  jdfe: { id: 'UC-kXjkspfh8H_ZttXUt5BnQ', name: 'Juan de Fuca Cottages (east camera)', url: 'https://www.youtube.com/channel/UC-kXjkspfh8H_ZttXUt5BnQ', about: 'a Dungeness Bay camera', kind: 'cam' },   // v3.106.0
  ppa: { id: 'UCGdN7euhQIEeA8F0iX-E5bQ', name: 'Port of Port Angeles', url: 'https://www.youtube.com/channel/UCGdN7euhQIEeA8F0iX-E5bQ', about: 'harbor and marina cameras', kind: 'cam', also: true },   // v3.106.0
  wala: { id: 'UC_B1lpgj2DH_wO8T1jJnSYA', name: 'FOX10 News (Mobile)', url: 'https://www.youtube.com/channel/UC_B1lpgj2DH_wO8T1jJnSYA', about: 'a Mississippi Coast camera', kind: 'cam' },   // v3.106.0
  biloxi: { id: 'UCoA1QcioL4aGra1fPQ6wlGg', name: 'City of Biloxi', url: 'https://www.youtube.com/channel/UCoA1QcioL4aGra1fPQ6wlGg', about: 'the city’s lighthouse camera', kind: 'cam' },   // v3.106.0
  garjen: { id: 'UCwh2Zhuyqstd78pbPiNRe4w', name: 'GarJen Technologies', url: 'https://www.youtube.com/channel/UCwh2Zhuyqstd78pbPiNRe4w', about: 'a Flint weather camera', kind: 'cam' },   // v3.106.0
  mwn: { id: 'UCa9pRBA9OAxj0gPOOX_Xjow', name: 'Michigan Weather Network', url: 'https://www.youtube.com/channel/UCa9pRBA9OAxj0gPOOX_Xjow', about: 'a Burton camera', kind: 'cam' },   // v3.106.0
  warton: { id: 'UCm4RqHlrmcdGCArzxSJpB9A', name: 'Rick Warton', url: 'https://www.youtube.com/channel/UCm4RqHlrmcdGCArzxSJpB9A', about: 'a Pflugerville weather camera', kind: 'cam' },   // v3.106.0
  vrf: { id: 'UCOIkT9bq-1N2BvrsBjhNlag', name: 'Virtual Railfan', url: 'https://www.youtube.com/channel/UCOIkT9bq-1N2BvrsBjhNlag', about: 'railcams', kind: 'railcam' },   // v3.106.0
  mtspk: { id: 'UC5SGIeFEOa6YIOl3lThEzKA', name: 'Mt. Spokane Ski & Snowboard Park', url: 'https://www.youtube.com/channel/UC5SGIeFEOa6YIOl3lThEzKA', about: 'ski-area cameras', kind: 'cam', also: true },   // v3.106.0
  corskie: { id: 'UCV3XQHHmxN0i5KmJp4zw8SQ', name: 'Corskie House Lakeside Suites', url: 'https://www.youtube.com/channel/UCV3XQHHmxN0i5KmJp4zw8SQ', about: 'a Lake Coeur d’Alene camera', kind: 'cam' },   // v3.106.0
  ocl: { id: 'UCaInTXiabNlYe1zreHafFvA', name: 'Ocean City Live', url: 'https://www.youtube.com/channel/UCaInTXiabNlYe1zreHafFvA', about: 'Ocean City, MD cameras', kind: 'cam', also: true },   // v3.106.0
  cib: { id: 'UCaB5aGiO7SXlksQrt18CWVA', name: 'Comfort Inn Boardwalk', url: 'https://www.youtube.com/channel/UCaB5aGiO7SXlksQrt18CWVA', about: 'an Ocean City, MD beach camera', kind: 'cam' },   // v3.106.0
  ginn: { id: 'UC-szBTOZqw5cvTbOtgwy7KA', name: 'Jim Ginn (AtTheShore.com)', url: 'https://www.youtube.com/channel/UC-szBTOZqw5cvTbOtgwy7KA', about: 'Ocean City, NJ cameras', kind: 'cam', also: true },   // v3.106.0
  owx: { id: 'UC51Pk4e13b9ICMb6Obo6fpg', name: 'The Ozarks Weather Network', url: 'https://www.youtube.com/channel/UC51Pk4e13b9ICMb6Obo6fpg', about: 'a Hollister weather camera', kind: 'cam' },   // v3.106.0
  mokan: { id: 'UC4Nv2Ssy45CKx7XWnaUFexQ', name: 'MOKAN Railcams', url: 'https://www.youtube.com/channel/UC4Nv2Ssy45CKx7XWnaUFexQ', about: 'a Springfield railcam', kind: 'railcam' },   // v3.106.0
  shr: { id: 'UCJId-kbfsO5K4kU9cKE_TqA', name: 'Steel Highway Railcams', url: 'https://www.youtube.com/channel/UCJId-kbfsO5K4kU9cKE_TqA', about: 'Springfield railcams', kind: 'railcam' },   // v3.106.0
  bll: { id: 'UCuPitbTiTln7xvauj_DP-Bg', name: 'Branson Lake Lodge', url: 'https://www.youtube.com/channel/UCuPitbTiTln7xvauj_DP-Bg', about: 'a Table Rock Lake camera', kind: 'cam' },   // v3.106.0
  sbp: { id: 'UC1sRvHkvcwUkVipMpCv2mjQ', name: 'Salisbury Beach Pavilion Cameras', url: 'https://www.youtube.com/channel/UC1sRvHkvcwUkVipMpCv2mjQ', about: 'Salisbury Beach cameras', kind: 'cam', also: true },   // v3.107.0
  // v3.198.0: more of Wisconsin, found through SeeTheView.com's directory and read here from each operator's own channel
  wifl: { id: 'UCi10dXWs-pdQ9aIbtH5vAWA', name: 'Michael Street', url: 'https://www.youtube.com/channel/UCi10dXWs-pdQ9aIbtH5vAWA', about: 'Washington Island ferry and Gills Rock cameras', kind: 'cam' },
  edgew: { id: 'UCSq-wlHOJuQDdREUIEvQH2w', name: 'Edgewater Resort', url: 'https://www.youtube.com/channel/UCSq-wlHOJuQDdREUIEvQH2w', about: 'a camera on Eagle Harbor, Ephraim', kind: 'cam' },
  ywks: { id: 'UCf7TNK_AXl40unj4aRY4K6Q', name: 'Yacht Works', url: 'https://www.youtube.com/channel/UCf7TNK_AXl40unj4aRY4K6Q', about: 'a marina camera', kind: 'cam' },
  manm: { id: 'UC2oMNweAfeRUdh4iKV8ms2g', name: 'Manitowoc Marina', url: 'https://www.youtube.com/channel/UC2oMNweAfeRUdh4iKV8ms2g', about: 'a marina camera', kind: 'cam' },
  calp: { id: 'UCjA8FIcqFtzA39Pr15jMRHg', name: 'Calumet County Parks Department', url: 'https://www.youtube.com/channel/UCjA8FIcqFtzA39Pr15jMRHg', about: 'Lake Winnebago cameras', kind: 'cam' },
  bcpk: { id: 'UCogZxGoCauBYc1AmDL3Vw8A', name: 'Brown County Parks', url: 'https://www.youtube.com/channel/UCogZxGoCauBYc1AmDL3Vw8A', about: 'park cameras', kind: 'cam' },
  trks: { id: 'UCvchmSxNOFCgrEECXeZx3rg', name: 'Trackside Trail Cam', url: 'https://www.youtube.com/channel/UCvchmSxNOFCgrEECXeZx3rg', about: 'a snowmobile trail camera', kind: 'cam' },
  grdl: { id: 'UCNmyncaMP2S_BqeW-FuDL2w', name: 'Village of Greendale', url: 'https://www.youtube.com/channel/UCNmyncaMP2S_BqeW-FuDL2w', about: 'the village’s camera', kind: 'cam' },
  etrr: { id: 'UCwqp51x_k5vb4X9KILJG1BA', name: 'East Troy Railroad Museum', url: 'https://www.youtube.com/channel/UCwqp51x_k5vb4X9KILJG1BA', about: 'a depot platform camera', kind: 'cam' },
};
const LIVECAMS = [   // town: the place the stream titles name (match: when they name it more than one way); tag: the venue as titles write it
  { key: 'tlr-oconomowoc', ch: 'tlr', venue: 'Thirsty Bird Saloon', tag: 'Thirsty Bird', town: 'Oconomowoc', st: 'WI', lat: 43.10978, lon: -88.49917, vid: '5O7Q-ksTiP4' },
  { key: 'tlr-waukesha', ch: 'tlr', venue: 'Bulldog Builders', tag: 'Bulldog', town: 'Waukesha', st: 'WI', lat: 43.01073, lon: -88.22261, vid: 'ZEsQbDnAa5w' },
  { key: 'tlr-butler', ch: 'tlr', venue: 'Wash Station', tag: 'Wash Station', town: 'Wauwatosa (Butler)', match: 'Wauwatosa|Butler', st: 'WI', lat: 43.10389, lon: -88.06480, vid: 'MWvINS97MGg' },
  { key: 'tlr-sturtevant', ch: 'tlr', venue: 'Hiawatha Bar & Grill', tag: 'Hiawatha', town: 'Sturtevant', st: 'WI', lat: 42.69787, lon: -87.90526, vid: '-RCPQSPvv3I' },
  { key: 'tlr-fonddulac', ch: 'tlr', venue: 'The Press Box', tag: 'Press Box', town: 'Fond du Lac', st: 'WI', lat: 43.77702, lon: -88.45614, vid: 'oCU7jHkUPmY' },
  { key: 'tlr-greenbay', ch: 'tlr', venue: 'The Depot', tag: 'Depot', town: 'Green Bay', st: 'WI', lat: 44.51944, lon: -88.01786, vid: 'pT7lsBZ-M7w' },
  { key: 'tlr-prairieduchien', ch: 'tlr', venue: 'Frazier’s Old Faithful Inn', tag: 'Frazier', town: 'Prairie du Chien', st: 'WI', lat: 43.05309, lon: -91.14254, vid: 'hz6_oM2q0gU' },
  { key: 'tlr-bangor', ch: 'tlr', venue: 'Village Inn Pub & Eatery', tag: 'Village Inn', town: 'Bangor', st: 'WI', lat: 43.89132, lon: -90.98933, vid: 'KYT-kAUgfkk' },
  { key: 'tlr-lombard', ch: 'tlr', venue: 'Otto’s Tavern', tag: 'Otto', town: 'Lombard', st: 'IL', lat: 41.88476, lon: -88.02917, vid: '4rsRk0MyC4g' },
  { key: 'hbo-beach', ch: 'hbo', venue: 'Hampton Beach', title: 'Hampton Beach webcam', tag: 'Hampton Beach Webcam', town: 'Hampton Beach', st: 'NH', lat: 42.90892, lon: -70.80965, vid: 'jZEvrGZ_8y0' },
  { key: 'hbo-pelham', ch: 'hbo', venue: 'Pelham Resort', title: 'Pelham Resort beach view', tag: 'Pelham', town: 'Hampton Beach', st: 'NH', lat: 42.90796, lon: -70.81140, vid: 'h-e0HcDBnBU' },
  // Boston and Maine Live: the 22 single-place cameras on the first page of its Live tab on 1 December 2026 (its ski snow report,
  // a montage of many resorts, has no one place). Where no venue is published the position is the village (Monson, Rockwood for the
  // Moose River inlet, Greenville Junction). Each tag appears in that camera's stream title and no other's on the channel.
  { key: 'bml-bigmoose', ch: 'bml', venue: 'Big Moose Mountain', title: 'Big Moose Mountain lift cam', match: 'Big Moose', tag: 'Lift Cam', town: 'Big Moose Township', st: 'ME', lat: 45.48406, lon: -69.71150, vid: 'clGmx61V2WQ' },
  { key: 'bml-birches1', ch: 'bml', venue: 'The Birches Resort', title: 'The Birches, Moosehead Lake (cam 1)', match: 'Rockwood', tag: 'CAM 1', town: 'Rockwood', st: 'ME', lat: 45.70049, lon: -69.78709, vid: '9GV-QQMHj48' },
  { key: 'bml-birches2', ch: 'bml', venue: 'The Birches Resort', title: 'The Birches, Moosehead Lake (cam 2)', match: 'Rockwood', tag: 'CAM 2', town: 'Rockwood', st: 'ME', lat: 45.70049, lon: -69.78709, vid: 'SnjIrRvqxjA' },
  { key: 'bml-mooseriver', ch: 'bml', venue: 'Moose River inlet', title: 'Moose River inlet, Moosehead Lake', match: 'Rockwood', tag: 'Moose River', town: 'Rockwood', st: 'ME', lat: 45.67782, lon: -69.74089, vid: 'g1cF-XDb6Zg' },
  { key: 'bml-blairhill', ch: 'bml', venue: 'Blair Hill Inn', title: 'Blair Hill Inn, Moosehead Lake', match: 'Blair Hill', tag: 'Blair Hill', town: 'Greenville', st: 'ME', lat: 45.49131, lon: -69.57989, vid: 'MyOJPk-HSeI' },
  { key: 'bml-greenvillejct', ch: 'bml', venue: 'Greenville Junction depot', title: 'Greenville Junction rail depot', match: 'Greenville', tag: 'Rail Depot', town: 'Greenville Junction', st: 'ME', lat: 45.46088, lon: -69.61617, vid: '1M-B5mPAIy4' },
  { key: 'bml-monson', ch: 'bml', venue: 'Monson', title: 'Monson ice cam', match: 'Monson', tag: 'Ice Cam 2', town: 'Monson', st: 'ME', lat: 45.28745, lon: -69.50157, vid: 'W6RWPWmGOvE' },
  { key: 'bml-sebec', ch: 'bml', venue: 'Merrill’s Marina', title: 'Sebec Lake, Merrill’s Marina', match: 'Sebec', tag: 'Merrill', town: 'Dover-Foxcroft', st: 'ME', lat: 45.25030, lon: -69.23607, vid: '9a9x_6mqa1M' },
  { key: 'bml-5lakes', ch: 'bml', venue: '5 Lakes Lodge', title: '5 Lakes Lodge, Katahdin view', match: '5 Lakes', tag: '5 Lakes Lodge', town: 'Millinocket', st: 'ME', lat: 45.60289, lon: -68.82109, vid: 'QOzzOXbGcMU' },
  { key: 'bml-madawaska', ch: 'bml', venue: 'Four Seasons Trail', title: 'Four Seasons Trail, Madawaska', match: 'Madawaska', tag: 'Four Seasons', town: 'Madawaska', st: 'ME', lat: 47.34257, lon: -68.32532, vid: '380HxwgIq0E' },
  { key: 'bml-barharbor-e', ch: 'bml', venue: 'Bar Harbor Inn', title: 'Bar Harbor Inn, Shore Path east view', match: 'Bar Harbor', tag: 'East view', town: 'Bar Harbor', st: 'ME', lat: 44.39057, lon: -68.20185, vid: 'qgQZF8leh0U' },
  { key: 'bml-barharbor-n', ch: 'bml', venue: 'Bar Harbor Inn', title: 'Bar Harbor Inn, north view', match: 'Bar Harbor', tag: 'North View', town: 'Bar Harbor', st: 'ME', lat: 44.39057, lon: -68.20185, vid: 'AzTvfbTTHIk' },
  { key: 'bml-barharbor-w', ch: 'bml', venue: 'Bar Harbor Inn', title: 'Bar Harbor Inn, west view', match: 'Bar Harbor', tag: 'West View', town: 'Bar Harbor', st: 'ME', lat: 44.39057, lon: -68.20185, vid: 'Qoe4x5Z7P08' },
  { key: 'bml-jordanpond', ch: 'bml', venue: 'Jordan Pond', title: 'Jordan Pond, Acadia', match: 'Jordan Pond', tag: 'Acadia National Park - Live', town: 'Acadia National Park', st: 'ME', lat: 44.33133, lon: -68.25454, vid: 'AylWnPkXd-U' },
  { key: 'bml-jordanstars', ch: 'bml', venue: 'Jordan Pond', title: 'Jordan Pond starcam, Acadia', match: 'Jordan Pond', tag: 'Starcam', town: 'Acadia National Park', st: 'ME', lat: 44.33133, lon: -68.25454, vid: '7wbnENtzZ64' },
  { key: 'bml-sbm', ch: 'bml', venue: 'Strawbery Banke Museum', title: 'Strawbery Banke Museum', match: 'Portsmouth|Strawbery Banke', tag: 'Live from Portsmouth', town: 'Portsmouth', st: 'NH', lat: 43.07596, lon: -70.75338, vid: 'H-JJCDi3HNg' },
  { key: 'bml-sbm-patio', ch: 'bml', venue: 'Strawbery Banke Museum', title: 'Strawbery Banke patio', match: 'Portsmouth|Strawbery Banke', tag: 'Patio Cam', town: 'Portsmouth', st: 'NH', lat: 43.07596, lon: -70.75338, vid: 'sPa16xGC2yI' },
  { key: 'bml-sbm-rink', ch: 'bml', venue: 'Strawbery Banke Museum', title: 'Strawbery Banke skating rink', match: 'Portsmouth|Strawbery Banke', tag: 'Ice Skating', town: 'Portsmouth', st: 'NH', lat: 43.07596, lon: -70.75338, vid: 'nlz3pUoyHgQ' },
  { key: 'bml-loon', ch: 'bml', venue: 'Loon Mountain Resort', title: 'Loon Mountain Resort', match: 'Loon', tag: 'Loon Mountain Resort', town: 'Lincoln', st: 'NH', lat: 44.05492, lon: -71.63496, vid: 'bFd_YvT6Xrw' },
  { key: 'bml-kanc', ch: 'bml', venue: 'The Mountain Club at Loon', title: 'Kancamagus Highway view, Loon', match: 'Loon|Kancamagus', tag: 'Kancamagus', town: 'Lincoln', st: 'NH', lat: 44.05492, lon: -71.63496, vid: 'RTobggJdBhQ' },
  { key: 'bml-kingpine', ch: 'bml', venue: 'King Pine Ski Area', title: 'King Pine summit', match: 'King Pine', tag: 'Summit Cam', town: 'Madison', st: 'NH', lat: 43.86824, lon: -71.08938, vid: 'M0I8-jQAtLA' },
  { key: 'bml-chocorua', ch: 'bml', venue: 'Chocorua Lake', title: 'Chocorua Lake', match: 'Chocorua', tag: 'Chocorua Lake', town: 'Tamworth', st: 'NH', lat: 43.90286, lon: -71.23830, vid: 'NQIT9OOHaQs' },
  // v3.103.0: city cameras. Each matches only by its own label (match = tag), so a camera whose stream is gone never borrows another's.
  // Positions: the camera's building or landmark from its stream description or operator, geocoded with OpenStreetMap (Nominatim) on
  // 1 December 2026; a camera with no published spot (Houston, Denver, downtown Nashville, EarthCam's Milwaukee RiverWalk) sits at the city centre.
  { key: 'bml-boston-charles', ch: 'bml', venue: 'Museum of Science', title: 'Boston, Museum of Science: Charles River view', match: 'Charles River', tag: 'Charles River', town: 'Boston', st: 'MA', lat: 42.36741, lon: -71.07111, vid: 'UZ20XjGsCCs' },
  { key: 'bml-boston-city', ch: 'bml', venue: 'Museum of Science', title: 'Boston, Museum of Science: city view', match: 'City of Boston', tag: 'City of Boston', town: 'Boston', st: 'MA', lat: 42.36741, lon: -71.07111, vid: 'BBlaNNmUJy8' },
  // v3.139.0: the Zakim Bridge streams the channel started from the Museum of Science roof on 3 and 5 Dec 2026, two views (wide 4K over North Point Park; close on the bridge and I-93). The Green Line view they followed was deleted from YouTube and is retired. Each matches only by its own label: both titles name the Zakim, so neither label is the bridge's name.
  { key: 'bml-boston-zakim-wide', ch: 'bml', venue: 'Museum of Science', title: 'Boston, Museum of Science: Zakim Bridge, wide (4K)', match: 'Weather Cam 4K', tag: 'Weather Cam 4K', town: 'Boston', st: 'MA', lat: 42.36741, lon: -71.07111, vid: 'BC5PHegM-HM' },
  { key: 'bml-boston-zakim', ch: 'bml', venue: 'Museum of Science', title: 'Boston, Museum of Science: Zakim Bridge and I-93', match: 'Live Zakim', tag: 'Live Zakim', town: 'Boston', st: 'MA', lat: 42.36741, lon: -71.07111, vid: '3LOrwRt-KnA' },
  { key: 'bml-boston-harbor', ch: 'bml', venue: 'Hyatt Regency Boston Harbor', title: 'Boston Harbor, Hyatt Regency', match: 'Hyatt Regency', tag: 'Hyatt Regency', town: 'East Boston', st: 'MA', lat: 42.35921, lon: -71.02721, vid: '3I_cIS24AfY' },
  { key: 'bml-westfield', ch: 'bml', venue: 'Park Square', title: 'Westfield, Park Square', match: 'Park Square', tag: 'Park Square', town: 'Westfield', st: 'MA', lat: 42.12049, lon: -72.74890, vid: 'JHEmvHrNfJg' },
  { key: 'ec-ts-north', ch: 'ec', venue: 'Times Square', title: 'Times Square (north view)', match: 'Times Square North', tag: 'Times Square North', town: 'New York', st: 'NY', lat: 40.75701, lon: -73.98597, vid: 'ZxCeWQ3Lcig' },
  { key: 'ec-ts-cross', ch: 'ec', venue: 'Times Square', title: 'Times Square Crossroads', match: 'Times Square Crossroads', tag: 'Times Square Crossroads', town: 'New York', st: 'NY', lat: 40.75701, lon: -73.98597, vid: 'KHy_n-EMWY8' },
  { key: 'ec-herald', ch: 'ec', venue: 'Herald Square', title: 'Herald Square', match: 'Herald Square', tag: 'Herald Square', town: 'New York', st: 'NY', lat: 40.75026, lon: -73.98791, vid: 'hWcg3CuCEYA' },
  { key: 'ec-brooklyn', ch: 'ec', venue: 'Brooklyn Bridge', title: 'Brooklyn Bridge', match: 'Brooklyn Bridge', tag: 'Brooklyn Bridge', town: 'New York', st: 'NY', lat: 40.70929, lon: -74.00073, vid: 'tErYxn2UM5Y' },
  { key: 'ec-liberty', ch: 'ec', venue: 'Statue of Liberty', title: 'Statue of Liberty', match: 'Statue of Liberty', tag: 'Statue of Liberty', town: 'New York', st: 'NY', lat: 40.68925, lon: -74.04455, vid: 'o5Ie_LpZ9uk' },
  { key: 'ec-911', ch: 'ec', venue: '9/11 Memorial', title: '9/11 Memorial', match: '9/11 Memorial', tag: '9/11 Memorial', town: 'New York', st: 'NY', lat: 40.71137, lon: -74.01327, vid: 'ZYQlLQHz2Mg' },
  { key: 'ec-lincolnharbor', ch: 'ec', venue: 'Sheraton Lincoln Harbor', title: 'Manhattan from Lincoln Harbor', match: 'Lincoln Harbor', tag: 'Lincoln Harbor', town: 'Weehawken', st: 'NJ', lat: 40.75878, lon: -74.02356, vid: 'b0_xx0YRq3E' },
  { key: 'ec-skydeck', ch: 'ec', venue: 'Willis Tower', title: 'Chicago Skydeck (Willis Tower)', match: 'Skydeck', tag: 'Skydeck', town: 'Chicago', st: 'IL', lat: 41.87874, lon: -87.63596, vid: 'W9ghgZD6Ugw' },
  { key: 'ec-midway', ch: 'ec', venue: 'Midway Airport', title: 'Midway Airport', match: 'Midway Airport', tag: 'Midway Airport', town: 'Chicago', st: 'IL', lat: 41.78551, lon: -87.75172, vid: 'EiUyBIcG4fQ' },
  { key: 'ec-washmon', ch: 'ec', venue: 'Washington Monument', title: 'Washington Monument', match: 'Washington Monument', tag: 'Washington Monument', town: 'Washington', st: 'DC', lat: 38.88948, lon: -77.03524, vid: 'mG2gAWY_Guw' },
  { key: 'ec-philly', ch: 'ec', venue: 'The Franklin Institute', title: 'Philadelphia from the Franklin Institute', match: 'Live: Philadelphia', tag: 'Live: Philadelphia', town: 'Philadelphia', st: 'PA', lat: 39.95824, lon: -75.17308, vid: 'P3sGke9M59o' },
  { key: 'ec-libertybell', ch: 'ec', venue: 'Liberty Bell Center', title: 'Liberty Bell and Independence Hall', match: 'Liberty Bell', tag: 'Liberty Bell', town: 'Philadelphia', st: 'PA', lat: 39.94995, lon: -75.15021, vid: 'F1EQEDL4ddU' },
  { key: 'ec-nola-street', ch: 'ec', venue: 'Cat’s Meow, Bourbon Street', title: 'Bourbon Street (street view)', match: 'New Orleans Street View', tag: 'New Orleans Street View', town: 'New Orleans', st: 'LA', lat: 29.95872, lon: -90.06568, vid: 'xqdukYhcGEU' },
  { key: 'ec-nola-balcony', ch: 'ec', venue: 'Cat’s Meow, Bourbon Street', title: 'Bourbon Street (balcony view)', match: 'New Orleans Balcony View', tag: 'New Orleans Balcony View', town: 'New Orleans', st: 'LA', lat: 29.95872, lon: -90.06568, vid: 'QxFFjXu_zqs' },
  { key: 'ec-portla', ch: 'ec', venue: 'Port of Los Angeles', title: 'Port of Los Angeles, San Pedro', match: 'Port of Los Angeles', tag: 'Port of Los Angeles', town: 'San Pedro', st: 'CA', lat: 33.73881, lon: -118.27870, vid: 'PJnUsRA4HLQ' },
  { key: 'ec-milwaukee', ch: 'ec', venue: 'Milwaukee RiverWalk', title: 'Milwaukee RiverWalk', match: 'Milwaukee, WI', tag: 'Milwaukee, WI', town: 'Milwaukee', st: 'WI', lat: 43.04171, lon: -87.90975, vid: 'MT5Og9gOKuM' },
  { key: 'ec-kc', ch: 'ec', venue: 'National WWI Museum and Memorial', title: 'Kansas City from the WWI Museum', match: 'Kansas City Cam', tag: 'Kansas City Cam', town: 'Kansas City', st: 'MO', lat: 39.08068, lon: -94.58608, vid: '9fzUjSTK5F8' },
  { key: 'ec-terminal', ch: 'ec', venue: 'Terminal Tower', title: 'Terminal Tower', match: 'Terminal Tower', tag: 'Terminal Tower', town: 'Cleveland', st: 'OH', lat: 41.49828, lon: -81.69381, vid: 'iHqqkh_Lths' },
  // v3.112.0: the rest of EarthCam's US streams live on its YouTube channel's Live tab (3 Dec 2026). EarthCam allows its feeds on other
  // sites only under its media terms, so its cameras play here only as it posts them on YouTube. Positions: the landmark named
  // (OpenStreetMap: Anglin's Pier Reef, Greenville Zoo, the Tower of Voices, the World's Largest Buffalo); the town where only that is named.
  { key: 'ec-anglins', ch: 'ec', venue: 'Anglin\u2019s Pier', title: 'Anglin\u2019s Pier', match: 'Anglins Pier|Anglin\u2019s Pier|Anglin\'s Pier', tag: 'Pier', town: 'Lauderdale-By-The-Sea', st: 'FL', lat: 26.18692, lon: -80.09329, vid: 'BcvEo7ML2L4' },
  { key: 'ec-gvlzoo-barn', ch: 'ec', venue: 'Greenville Zoo', title: 'Greenville Zoo giraffe barn', match: 'Giraffe Cam Barn', tag: 'Giraffe Cam Barn', town: 'Greenville', st: 'SC', lat: 34.84690, lon: -82.38783, vid: '3P3238M9rtA' },
  { key: 'ec-gvlzoo-paddock', ch: 'ec', venue: 'Greenville Zoo', title: 'Greenville Zoo giraffe paddock', match: 'Giraffe Paddock', tag: 'Giraffe Paddock', town: 'Greenville', st: 'SC', lat: 34.84690, lon: -82.38783, vid: 'JOMP7iuVvRk' },
  { key: 'ec-wildwood', ch: 'ec', venue: 'The Wildwoods', title: 'The Wildwoods', match: 'Wildwoods', tag: 'Wildwoods', town: 'Wildwood', st: 'NJ', lat: 38.99178, lon: -74.81489, vid: '-Y7U1t8iTgk' },
  { key: 'ec-buffalo', ch: 'ec', venue: 'World\u2019s Largest Buffalo', title: 'World\u2019s Largest Buffalo', match: 'Largest Buffalo', tag: 'Largest Buffalo', town: 'Jamestown', st: 'ND', lat: 46.88929, lon: -98.69858, vid: 'ieIn2xxR6Ho' },
  { key: 'ec-spiritlake', ch: 'ec', venue: 'Spirit Lake', title: 'Spirit Lake', match: 'Spirit Lake', tag: 'Spirit Lake', town: 'Spirit Lake', st: 'IA', lat: 43.42218, lon: -95.10222, vid: 'WHve7zk9jds' },
  { key: 'ec-gaylord', ch: 'ec', venue: 'Gaylord', title: 'Gaylord snowman cam', match: 'Snowman Cam', tag: 'Gaylord', town: 'Gaylord', st: 'MI', lat: 45.02751, lon: -84.67475, vid: 'TPGY7UYzbKw' },
  { key: 'ec-flight93', ch: 'ec', venue: 'Flight 93 National Memorial', title: 'Flight 93 Memorial, Tower of Voices', match: 'Flight 93', tag: 'Tower of Voices', town: 'Shanksville', st: 'PA', lat: 40.07714, lon: -78.88508, vid: 'OSI8qWMoK5E' },
  { key: 'ec-madison-in', ch: 'ec', venue: 'Madison', title: 'Madison, Indiana', match: 'Madison, Indiana', tag: 'Madison, Indiana', town: 'Madison', st: 'IN', lat: 38.73589, lon: -85.37996, vid: 'Ez6xC43MMTQ' },
  { key: 'ec-pigeonriver', ch: 'ec', venue: 'Pigeon River', title: 'Pigeon River', match: 'Pigeon River', tag: 'Pigeon River', town: 'Hartford', st: 'TN', lat: 35.81676, lon: -83.14321, vid: '6tq8S2pp8PQ' },
  { key: 'etv-whitehouse', ch: 'etv', venue: 'White House', title: 'White House', match: 'White House', tag: 'White House', town: 'Washington', st: 'DC', lat: 38.89764, lon: -77.03655, vid: '5p_KGD4fJZs' },
  { key: 'mke-live', ch: 'mke', venue: 'Steinmeyer Building', title: 'Downtown Milwaukee (MKE.com)', match: 'MKE Live Cam', tag: 'MKE Live Cam', town: 'Milwaukee', st: 'WI', lat: 43.04405, lon: -87.91402, vid: '7fZ2JLtv_c8' },
  { key: 'mke-river', ch: 'mke', venue: 'Steinmeyer Building', title: 'Milwaukee River (MKE.com)', match: 'MKE River Cam', tag: 'MKE River Cam', town: 'Milwaukee', st: 'WI', lat: 43.04405, lon: -87.91402, vid: 'JATo2lPJcaE' },
  { key: 'axmw-mke', ch: 'axmw', venue: '833 East Michigan', title: 'Milwaukee harbor and Summerfest grounds', match: 'Summerfest', tag: 'Summerfest', town: 'Milwaukee', st: 'WI', lat: 43.03723, lon: -87.90084, vid: 'ctrwip5GIb0' },
  { key: 'axmw-chi', ch: 'axmw', venue: 'Axis Experience Center, O’Hare', title: 'Chicago O’Hare-area rooftop', match: 'Chicago Axis', tag: 'Chicago Axis', town: 'Chicago', st: 'IL', lat: 41.98275, lon: -87.84343, vid: '2d2axdfZ0nA' },
  { key: 'axsc-frisco', ch: 'axsc', venue: 'The Star', title: 'Frisco, The Star', match: 'Dallas Axis Experience Center', tag: 'Dallas Axis Experience Center', town: 'Frisco', st: 'TX', lat: 33.10940, lon: -96.82498, vid: 'IpSUg5XA2bA' },
  { key: 'camst-atl', ch: 'camst', venue: 'The Pinnacle, Buckhead', title: 'Buckhead, Atlanta', match: 'ATL Axis', tag: 'ATL Axis', town: 'Atlanta', st: 'GA', lat: 33.85093, lon: -84.36073, vid: '7k7RTdANPqM' },
  { key: 'tp-venice', ch: 'tp', venue: 'Venice V Hotel', title: 'Venice Beach', match: 'Venice Beach', tag: 'Venice Beach', town: 'Venice (Los Angeles)', st: 'CA', lat: 33.97996, lon: -118.46877, vid: 'EO_1LWqsCNE' },
  { key: 'abc7sf-baybridge', ch: 'abc7sf', venue: 'ABC7 Broadcast Center', title: 'Bay Bridge from ABC7', match: 'Bay Bridge Live Camera', tag: 'Bay Bridge Live Camera', town: 'San Francisco', st: 'CA', lat: 37.80020, lon: -122.39959, vid: 'CXYr04BWvmc' },
  { key: 'stl-pier23', ch: 'stl', venue: 'Pier 23 Cafe', title: 'Pier 23, San Francisco Bay', match: 'Pier 23', tag: 'Pier 23', town: 'San Francisco', st: 'CA', lat: 37.80332, lon: -122.40087, vid: 'PDKGik7Np88' },
  { key: 'stl-baltimore', ch: 'stl', venue: 'Inner Harbor', title: 'Baltimore', match: 'Baltimore, Maryland', tag: 'Baltimore, Maryland', town: 'Baltimore', st: 'MD', lat: 39.28596, lon: -76.61204, vid: 'fE02qa-Phs0' },
  { key: 'uw-tower', ch: 'uw', venue: 'UW Tower', title: 'Seattle from UW Tower', match: 'Continuum College', tag: 'Continuum College', town: 'Seattle', st: 'WA', lat: 47.66074, lon: -122.31467, vid: '9-hGCRgqMMs' },
  { key: 'uw-lakewa', ch: 'uw', venue: 'Waterfront Activities Center', title: 'Lake Washington from UW', match: 'Lake Washington', tag: 'Lake Washington', town: 'Seattle', st: 'WA', lat: 47.64968, lon: -122.29871, vid: 'NCzKkn0wD30' },
  { key: 'ptz-portmiami', ch: 'ptz', venue: 'PortMiami', title: 'PortMiami', match: 'Port Miami', tag: 'Port Miami', town: 'Miami', st: 'FL', lat: 25.77351, lon: -80.16920, vid: 'DxZziUUr6CY' },
  { key: 'hwd-beach', ch: 'hwd', venue: 'Hollywood Broadwalk', title: 'Hollywood Beach Broadwalk', match: 'Broadwalk', tag: 'Broadwalk', town: 'Hollywood', st: 'FL', lat: 26.01952, lon: -80.11514, vid: 'cmkAbDUEoyA' },
  { key: 'lvc-cityhall', ch: 'lvc', venue: 'Las Vegas City Hall', title: 'Las Vegas City Hall roof', match: 'City Hall Roof', tag: 'City Hall Roof', town: 'Las Vegas', st: 'NV', lat: 36.16730, lon: -115.14850, vid: 'T9me0N2i2M4' },
  { key: 'las-airport', ch: 'las', venue: 'Harry Reid International Airport', title: 'Harry Reid Airport and the Strip', match: 'Vegas Airport', tag: 'Vegas Airport', town: 'Las Vegas', st: 'NV', lat: 36.08610, lon: -115.16110, vid: 'iIUCaiiMmNs' },
  { key: 'wsmv-ne', ch: 'wsmv', venue: 'Downtown Nashville', title: 'Downtown Nashville, northeast view', match: 'Northeast View', tag: 'Northeast View', town: 'Nashville', st: 'TN', lat: 36.16228, lon: -86.77430, vid: 'Gw0FXKfyBno' },
  { key: 'wsmv-nissan', ch: 'wsmv', venue: 'Nissan Stadium', title: 'Downtown from Nissan Stadium', match: 'Nissan Stadium', tag: 'Nissan Stadium', town: 'Nashville', st: 'TN', lat: 36.16652, lon: -86.77131, vid: 'ATbtGvbExP4' },
  { key: 'onb-broadway', ch: 'onb', venue: 'Lower Broadway', title: 'Lower Broadway', match: 'Lower Broadway', tag: 'Lower Broadway', town: 'Nashville', st: 'TN', lat: 36.16089, lon: -86.77828, vid: 'ICva1RPK6Do' },
  { key: 'sdwc-harbor', ch: 'sdwc', venue: 'Harbor Island', title: 'Harbor Island', match: 'Harbor Island Live', tag: 'Harbor Island Live', town: 'San Diego', st: 'CA', lat: 32.72533, lon: -117.20642, vid: 'iaBfYxbmwXA' },
  { key: 'sdwc-shelter', ch: 'sdwc', venue: 'Shelter Island', title: 'Shelter Island', match: 'Shelter Island Live', tag: 'Shelter Island Live', town: 'San Diego', st: 'CA', lat: 32.71131, lon: -117.23003, vid: 'OUB8NDFSmFI' },
  { key: 'abc13-skyline', ch: 'abc13', venue: 'Downtown Houston', title: 'Downtown Houston skyline', match: 'Downtown Skyline', tag: 'Downtown Skyline', town: 'Houston', st: 'TX', lat: 29.75894, lon: -95.36770, vid: 'wUQc3RoLAPs' },
  { key: 'abc13-city', ch: 'abc13', venue: 'Houston', title: 'Houston city camera', match: 'Live City Camera', tag: 'Live City Camera', town: 'Houston', st: 'TX', lat: 29.75894, lon: -95.36770, vid: 'SDK_m1_BVJ4' },
  { key: 'abc13-galveston', ch: 'abc13', venue: 'Galveston Seawall', title: 'Galveston beach', match: 'Live Beach Camera', tag: 'Live Beach Camera', town: 'Galveston', st: 'TX', lat: 29.30771, lon: -94.76997, vid: 'HkHhXsWci7Q' },
  { key: 'boesen-denver', ch: 'boesen', venue: 'Downtown Denver', title: 'Denver city camera', match: 'Denver City Camera', tag: 'Denver City Camera', town: 'Denver', st: 'CO', lat: 39.73924, lon: -104.98486, vid: 'E_VpviMTH9k' },
  { key: 'gdyr-bullard', ch: 'gdyr', venue: 'Bullard Wash', title: 'Bullard Wash, Goodyear', match: 'Bullard Wash', tag: 'Bullard Wash', town: 'Goodyear', st: 'AZ', lat: 33.46041, lon: -112.38369, vid: 'vaPiidcJMr4' },
  { key: 'mncam-msp', ch: 'mncam', venue: 'MSP Airport', title: 'Minneapolis–St. Paul Airport', match: 'MSP Webcam', tag: 'MSP Webcam', town: 'Minneapolis', st: 'MN', lat: 44.87802, lon: -93.22093, vid: 'ChrgcfLhBTU' },
  { key: 'boatnerd-detroit', ch: 'boatnerd', venue: 'Dossin Great Lakes Museum', title: 'Detroit River from the Dossin Museum', match: 'Dossin', tag: 'Dossin', town: 'Detroit', st: 'MI', lat: 42.33462, lon: -82.98545, vid: '1KG2FbTdUAM' },
  { key: 'fox2stl-lambert', ch: 'fox2stl', venue: 'Lambert Airport', title: 'Lambert Airport', match: 'Lambert', tag: 'Lambert', town: 'St. Louis', st: 'MO', lat: 38.74963, lon: -90.37047, vid: 'GzMKaI8NZng' },
  { key: 'cpl-weather', ch: 'cpl', venue: 'Cleveland Public Library', title: 'Cleveland Public Library weather camera', match: 'Weather Camera', tag: 'Weather Camera', town: 'Cleveland', st: 'OH', lat: 41.50117, lon: -81.69180, vid: '7BZp9mivXR8' },
  { key: 'pcw-koin-sw', ch: 'pcw', venue: 'KOIN Tower', title: 'KOIN Tower, southwest view', match: 'Southwest View', tag: 'Southwest View', town: 'Portland', st: 'OR', lat: 45.51314, lon: -122.67773, vid: 'z6EO3VeAg6s' },
  { key: 'ut-river', ch: 'ut', venue: 'University of Tampa', title: 'Hillsborough River, University of Tampa', match: 'Riverfront Webcam', tag: 'Riverfront Webcam', town: 'Tampa', st: 'FL', lat: 27.94735, lon: -82.46542, vid: 'QvNWCIOaB4Y' },
  // v3.104.0: more cities. Matched by their own label as above; positions geocoded with OpenStreetMap (Nominatim) on 2 December 2026.
  // Downtown Dayton, Tucson, Council Bluffs and CamStreamer's Fort Lauderdale camera publish no spot and sit at the city hall.
  { key: 'dhc-canal', ch: 'dhc', venue: 'Duluth Ship Canal', title: 'Duluth Ship Canal and Aerial Lift Bridge', match: 'Duluth Canal Cam', tag: 'Duluth Canal Cam', town: 'Duluth', st: 'MN', lat: 46.77895, lon: -92.09287, vid: 'HPS48TMmNag' },
  { key: 'dhc-aquarium', ch: 'dhc', venue: 'Great Lakes Aquarium', title: 'Harbor Plaza and the Great Lakes Aquarium', match: 'Harbor Plaza', tag: 'Harbor Plaza', town: 'Duluth', st: 'MN', lat: 46.77897, lon: -92.10011, vid: 'bBubIPZYVt0' },
  { key: 'dhc-bayfront', ch: 'dhc', venue: 'Bayfront Festival Park', title: 'Duluth Bayfront', match: 'Bayfront Cam', tag: 'Bayfront Cam', town: 'Duluth', st: 'MN', lat: 46.77780, lon: -92.10243, vid: 'EbVlhVeD3jA' },
  { key: 'dhc-pierb', ch: 'dhc', venue: 'Pier B Resort', title: 'Duluth harbor from Pier B', match: 'Pier B Cam', tag: 'Pier B Cam', town: 'Duluth', st: 'MN', lat: 46.77654, lon: -92.10324, vid: 'c1kfkIoF0k0' },
  { key: 'dhc-wipoint', ch: 'dhc', venue: 'Wisconsin Point', title: 'Wisconsin Point, Superior', match: 'Wisconsin Point', tag: 'Wisconsin Point', town: 'Superior', st: 'WI', lat: 46.70334, lon: -92.00880, vid: 'i2rSgt5t_p4' },
  { key: 'neenah-harbor', ch: 'neenah', venue: 'Neenah Harbor', title: 'Neenah Harbor', match: 'Harbor Cam', tag: 'Harbor Cam', town: 'Neenah', st: 'WI', lat: 44.18212, lon: -88.44835, vid: 'Wb763UMrNxo' },
  { key: 'neenah-rec', ch: 'neenah', venue: 'Recreation Park', title: 'Neenah Recreation Park', match: 'Rec Park Cam', tag: 'Rec Park Cam', town: 'Neenah', st: 'WI', lat: 44.17603, lon: -88.44679, vid: 'PduE4p0YzTo' },
  { key: 'vsheb-beach', ch: 'vsheb', venue: 'Sheboygan lakefront', title: 'Sheboygan beach', match: 'Beach Camera', tag: 'Beach Camera', town: 'Sheboygan', st: 'WI', lat: 43.75303, lon: -87.70320, vid: '13j5iZkMpbE' },
  { key: 'vsheb-blue', ch: 'vsheb', venue: 'Blue Harbor Resort', title: 'Blue Harbor Resort', match: 'Blue Harbor', tag: 'Blue Harbor', town: 'Sheboygan', st: 'WI', lat: 43.74674, lon: -87.70539, vid: 'ABRrwDe5Hho' },
  { key: 'vsheb-marina', ch: 'vsheb', venue: 'Harbor Centre Marina', title: 'Sheboygan marina', match: 'Marina Camera', tag: 'Marina Camera', town: 'Sheboygan', st: 'WI', lat: 43.75262, lon: -87.70038, vid: 'lu-YXDumeps' },
  { key: 'sbay-north', ch: 'sbay', venue: 'Door County Maritime Museum', title: 'Sturgeon Bay from the museum tower, north', match: 'North Tower', tag: 'North Tower', town: 'Sturgeon Bay', st: 'WI', lat: 44.83028, lon: -87.38296, vid: 'ZYKB7IqxMZ4' },
  { key: 'sbay-south', ch: 'sbay', venue: 'Door County Maritime Museum', title: 'Sturgeon Bay from the museum, south', match: 'South View', tag: 'South View', town: 'Sturgeon Bay', st: 'WI', lat: 44.83028, lon: -87.38296, vid: 'bUomNllBJRU' },
  { key: 'fr24-mke', ch: 'fr24', venue: 'Milwaukee Mitchell International Airport', title: 'Milwaukee Mitchell Airport', match: 'MKE Airport', tag: 'MKE Airport', town: 'Milwaukee', st: 'WI', lat: 42.94654, lon: -87.89726, vid: 'sJl7PsdHxWM' },
  { key: 'fr24-msy', ch: 'fr24', venue: 'Louis Armstrong New Orleans International Airport', title: 'New Orleans airport', match: 'MSY Airport', tag: 'MSY Airport', town: 'Kenner', st: 'LA', lat: 29.99420, lon: -90.26430, vid: 'iZRbml7fnXI' },
  { key: 'fr24-rno', ch: 'fr24', venue: 'Reno–Tahoe International Airport', title: 'Reno–Tahoe airport', match: 'RNO Airport', tag: 'RNO Airport', town: 'Reno', st: 'NV', lat: 39.49828, lon: -119.76880, vid: 'fFl0qD108sk' },
  { key: 'corpx-skyline', ch: 'corpx', venue: 'RiverCenter, Covington', title: 'Cincinnati skyline from Covington', match: 'Cincinnati Skyline', tag: 'Cincinnati Skyline', town: 'Covington', st: 'KY', lat: 39.09030, lon: -84.50990, vid: 'hZE_-Jp5JKQ' },
  { key: 'wdtn-downtown', ch: 'wdtn', venue: 'Downtown Dayton', title: 'Downtown Dayton', match: 'Downtown Dayton', tag: 'Downtown Dayton', town: 'Dayton', st: 'OH', lat: 39.75956, lon: -84.19401, vid: 'U-IugjfRLGw' },
  { key: 'btpm-roof', ch: 'btpm', venue: 'Buffalo Toronto Public Media', title: 'Buffalo from the BTPM roof', match: 'Roof Cam', tag: 'Roof Cam', town: 'Buffalo', st: 'NY', lat: 42.88222, lon: -78.87925, vid: 'Mb5uJu-64UA' },
  { key: 'wivb-dyouville', ch: 'wivb', venue: 'D’Youville University', title: 'Buffalo from D’Youville University', match: 'Youville University', tag: 'Youville University', town: 'Buffalo', st: 'NY', lat: 42.90284, lon: -78.89102, vid: 'THhGg3qHP3Y' },
  { key: 'wivb-sheas', ch: 'wivb', venue: 'Shea’s Buffalo Theatre', title: 'Shea’s Buffalo, Theatre District', match: 'Shea', tag: 'Shea', town: 'Buffalo', st: 'NY', lat: 42.89186, lon: -78.87319, vid: 'xf_gG2cfqtc' },
  { key: 'bnp-park', ch: 'bnp', venue: 'Buffalo Naval Park', title: 'Buffalo Naval & Military Park', match: 'Naval Park', tag: 'Naval Park', town: 'Buffalo', st: 'NY', lat: 42.87649, lon: -78.87854, vid: '8HHdLeK4QR0' },
  { key: 'csm-church', ch: 'csm', venue: 'Church Street Marketplace', title: 'Church Street Marketplace', match: 'Church Street', tag: 'Church Street', town: 'Burlington', st: 'VT', lat: 44.47870, lon: -73.21267, vid: 'zl1woMXGGmQ' },
  { key: 'rch-beach', ch: 'rch', venue: 'Resorts Casino Hotel', title: 'Atlantic City beach and Boardwalk', match: 'Beach Camera', tag: 'Beach Camera', town: 'Atlantic City', st: 'NJ', lat: 39.35921, lon: -74.42212, vid: 'vVyBOU9Huvo' },
  { key: 'ncsu-belltower', ch: 'ncsu', venue: 'NC State Memorial Belltower', title: 'NC State Memorial Belltower', match: 'Belltower', tag: 'Belltower', town: 'Raleigh', st: 'NC', lat: 35.78614, lon: -78.66350, vid: 'D9nujG0PUTQ' },
  { key: 'cary-park', ch: 'cary', venue: 'Downtown Cary Park', title: 'Downtown Cary Park', match: 'Downtown Cary Park', tag: 'Downtown Cary Park', town: 'Cary', st: 'NC', lat: 35.78384, lon: -78.77988, vid: 'YVXZk3-kzcI' },
  { key: 'apex-downtown', ch: 'apex', venue: 'Salem Street', title: 'Downtown Apex', match: 'Apex Downtown', tag: 'Apex Downtown', town: 'Apex', st: 'NC', lat: 35.75234, lon: -78.84223, vid: 'AP7LdMGL2yU' },
  { key: 'cofc-ne', ch: 'cofc', venue: 'College of Charleston', title: 'Charleston, northeast from the College of Charleston', match: 'Northeast View', tag: 'Northeast View', town: 'Charleston', st: 'SC', lat: 32.78409, lon: -79.93800, vid: 'Mf_4c_8uVoI' },
  { key: 'cofc-campus', ch: 'cofc', venue: 'College of Charleston', title: 'College of Charleston campus', match: 'Campus View', tag: 'Campus View', town: 'Charleston', st: 'SC', lat: 32.78409, lon: -79.93800, vid: 'ukJdF27YDVg' },
  { key: 'mbt-boardwalk', ch: 'mbt', venue: 'Myrtle Beach Boardwalk', title: 'Myrtle Beach Boardwalk', match: 'Boardwalk Cam', tag: 'Boardwalk Cam', town: 'Myrtle Beach', st: 'SC', lat: 33.68976, lon: -78.88111, vid: 'UKtfCDXhCq0' },
  { key: 's911-jaxbeach', ch: 's911', venue: 'Best Western Oceanfront', title: 'Jacksonville Beach', match: 'Best Western', tag: 'Best Western', town: 'Jacksonville Beach', st: 'FL', lat: 30.29164, lon: -81.38978, vid: 'bZ4uxyLqV-E' },
  { key: 'ssa-lions', ch: 'ssa', venue: 'Bridge of Lions', title: 'Bridge of Lions', match: 'Bridge of Lions LIVE', tag: 'Bridge of Lions LIVE', town: 'St. Augustine', st: 'FL', lat: 29.89291, lon: -81.30738, vid: '0lox0s8zNcU' },
  { key: 'ssa-castillo', ch: 'ssa', venue: 'Castillo de San Marcos', title: 'Castillo de San Marcos', match: 'Castillo de San Marcos', tag: 'Castillo de San Marcos', town: 'St. Augustine', st: 'FL', lat: 29.89790, lon: -81.31174, vid: 'FyGb2TZB344' },
  { key: 'wghf-downtown', ch: 'wghf', venue: 'Downtown Winter Garden', title: 'Downtown Winter Garden', match: 'Winter Garden', tag: 'Winter Garden', town: 'Winter Garden', st: 'FL', lat: 28.56596, lon: -81.58509, vid: 'sKcmQQqzQcM' },
  { key: 'ptz-keywest', ch: 'ptz', venue: 'Key West Harbor', title: 'Key West Harbor', match: 'Key West Harbor', tag: 'Key West Harbor', town: 'Key West', st: 'FL', lat: 24.55919, lon: -81.80675, vid: 'iHJbTrQSZys' },
  { key: 'fktv-bight', ch: 'fktv', venue: 'Key West Bight Marina', title: 'Key West Bight', match: 'Key West Bight', tag: 'Key West Bight', town: 'Key West', st: 'FL', lat: 24.56196, lon: -81.80171, vid: 'Y5ypYTZs-7o' },
  { key: 'pim-duval', ch: 'pim', venue: 'Sloppy Joe’s, Duval Street', title: 'Duval Street', match: 'Live Duval Street', tag: 'Live Duval Street', town: 'Key West', st: 'FL', lat: 24.55911, lon: -81.80496, vid: 'GYEdeLtxz6c' },
  { key: 'pim-southernmost', ch: 'pim', venue: 'Southernmost Point', title: 'Southernmost Point', match: 'Southernmost Point', tag: 'Southernmost Point', town: 'Key West', st: 'FL', lat: 24.54653, lon: -81.79748, vid: '8XeDKZCR9GQ' },
  { key: 'ptz-ftlbeach', ch: 'ptz', venue: 'Fort Lauderdale Beach', title: 'Fort Lauderdale Beach', match: 'Fort Lauderdale Beach', tag: 'Fort Lauderdale Beach', town: 'Fort Lauderdale', st: 'FL', lat: 26.11314, lon: -80.10449, vid: 'pXx3YQVSUGg' },
  { key: 'camst-ftl', ch: 'camst', venue: 'Axis Experience Center', title: 'Fort Lauderdale, Axis Experience Center', match: 'Ft. Lauderdale Axis', tag: 'Ft. Lauderdale Axis', town: 'Fort Lauderdale', st: 'FL', lat: 26.12368, lon: -80.14328, vid: '_tam0-UVAcY' },
  { key: 'ozl-miami', ch: 'ozl', venue: 'MacArthur Causeway', title: 'Miami skyline and Biscayne Bay', match: 'MacArthur Causeway', tag: 'MacArthur Causeway', town: 'Miami', st: 'FL', lat: 25.78312, lon: -80.17449, vid: 'NGkc-2iuhCw' },
  { key: 'frch-beach', ch: 'frch', venue: 'Frenchy’s Rockaway Grill', title: 'Clearwater Beach', match: 'Clearwater Beach Cam', tag: 'Clearwater Beach Cam', town: 'Clearwater', st: 'FL', lat: 27.98354, lon: -82.82779, vid: 'rxBBRLWF0mM' },
  { key: 'chat-north', ch: 'chat', venue: 'Walnut Street Bridge', title: 'Walnut Street Bridge, north', match: 'Walking Bridge North', tag: 'Walking Bridge North', town: 'Chattanooga', st: 'TN', lat: 35.05905, lon: -85.30720, vid: 'qiraUqgVOrs' },
  { key: 'chat-south', ch: 'chat', venue: 'Walnut Street Bridge', title: 'Walnut Street Bridge, south', match: 'Walking Bridge South', tag: 'Walking Bridge South', town: 'Chattanooga', st: 'TN', lat: 35.05905, lon: -85.30720, vid: 'gHLyTuOMoyc' },
  { key: 'ozp-parkshore', ch: 'ozp', venue: 'Park Shore Waikiki', title: 'Waikiki from the Park Shore', match: 'Park Shore Waikiki', tag: 'Park Shore Waikiki', town: 'Honolulu', st: 'HI', lat: 21.27200, lon: -157.82241, vid: 'kCPppYpcY_s' },
  { key: 'ozl-waikiki', ch: 'ozl', venue: 'Waikiki Beach Marriott', title: 'Waikiki Beach', match: 'Waikiki Beach', tag: 'Waikiki Beach', town: 'Honolulu', st: 'HI', lat: 21.27345, lon: -157.82247, vid: 'YN_hKunSIg0' },
  { key: 'waqa-surf', ch: 'waqa', venue: 'Waikiki Aquarium', title: 'South Shore surf, Waikiki', match: 'South Shore Surf Cam', tag: 'South Shore Surf Cam', town: 'Honolulu', st: 'HI', lat: 21.26567, lon: -157.82172, vid: 'WIUg8wzhq1g' },
  { key: 'rarch-arch', ch: 'rarch', venue: 'Reno Arch', title: 'Reno Arch', match: 'Reno Arch', tag: 'Reno Arch', town: 'Reno', st: 'NV', lat: 39.52813, lon: -119.81366, vid: 'laopqyiYlxg' },
  { key: 'rplaza-plaza', ch: 'rplaza', venue: 'Reno City Plaza', title: 'Reno City Plaza', match: 'City Plaza', tag: 'City Plaza', town: 'Reno', st: 'NV', lat: 39.52777, lon: -119.81315, vid: 'Aea4taIIVPE' },
  { key: 'unr-quad', ch: 'unr', venue: 'University of Nevada, Reno', title: 'University of Nevada, Reno Quadrangle', match: 'Quadrangle', tag: 'Quadrangle', town: 'Reno', st: 'NV', lat: 39.54427, lon: -119.81631, vid: '5vsOc_X2XKA' },
  { key: 'tls-tucson', ch: 'tls', venue: 'Downtown Tucson', title: 'Downtown Tucson', match: 'Tucson Live Stream', tag: 'Tucson Live Stream', town: 'Tucson', st: 'AZ', lat: 32.22262, lon: -110.97477, vid: 'T1xu3QXxlDY' },
  { key: 'phl-casco', ch: 'phl', venue: 'Portland Head Light', title: 'Portland Head Light and Casco Bay', match: 'Portland Head Light', tag: 'Portland Head Light', town: 'Cape Elizabeth', st: 'ME', lat: 43.62311, lon: -70.20787, vid: 'rArvNLNmhOo' },
  { key: 'lpfa-light', ch: 'lpfa', venue: 'Lorain Lighthouse', title: 'Lorain Lighthouse', match: 'Lighthouse Cam', tag: 'Lighthouse Cam', town: 'Lorain', st: 'OH', lat: 41.47757, lon: -82.19056, vid: 'AinDIqEXEu4' },
  { key: 'stl-jeff', ch: 'stl', venue: 'Big Four Station', title: 'Ohio River and Louisville from Jeffersonville', match: 'Jeffersonville', tag: 'Jeffersonville', town: 'Jeffersonville', st: 'IN', lat: 38.27087, lon: -85.74212, vid: 'MqzQdTHCTOg' },
  { key: 'stl-lakehood', ch: 'stl', venue: 'Lake Hood Seaplane Base', title: 'Lake Hood Seaplane Base', match: 'Lake Hood', tag: 'Lake Hood', town: 'Anchorage', st: 'AK', lat: 61.18403, lon: -149.97192, vid: '61pi8UjLOlo' },
  { key: 'ec-councilbluffs', ch: 'ec', venue: 'Council Bluffs', title: 'Council Bluffs', match: 'Council Bluffs', tag: 'Council Bluffs', town: 'Council Bluffs', st: 'IA', lat: 41.25805, lon: -95.85085, vid: 'qsrevo5Vdkw' },
  // v3.105.0: Boston and Maine Live's other 49 single-place cameras (83 streams were live on 2 December 2026; three montages, a camera in
  // Italy, one in Canada, an indoor shop camera and one with no published town are left out). Each matches only by its own label, a phrase
  // in its stream title and in no other live title on the channel. Positions: the venue each stream's description names, geocoded with
  // OpenStreetMap (Nominatim) on 2 December 2026; where none is named, the lake or village (Sebec Lake, Shrewsbury, Southwest Harbor,
  // Annisquam, Greenville for the Wildlands Barn, Jackman village for the two Big Wood Lake cabins).
  { key: 'bml-fenway', ch: 'bml', venue: 'New Día Fenway', title: 'Fenway Park, from Lansdowne Street', match: 'Fenway Park', tag: 'Fenway Park', town: 'Boston', st: 'MA', lat: 42.34725, lon: -71.09731, vid: 'McxGia0qxq0' },
  { key: 'bml-monson-lake', ch: 'bml', venue: 'Lakeshore House', title: 'Lake Hebron, Monson', match: 'Monson, Maine US - Live', tag: 'Monson, Maine US - Live', town: 'Monson', st: 'ME', lat: 45.28561, lon: -69.49969, vid: 'Vz3pCfSinek' },
  { key: 'bml-piscataqua', ch: 'bml', venue: 'Piscataqua River', title: 'Piscataqua River tugboats and shipping', match: 'Piscataqua River', tag: 'Piscataqua River', town: 'Portsmouth', st: 'NH', lat: 43.07915, lon: -70.75810, vid: 'BEG9zonwEQ4' },
  { key: 'bml-sebec-sunrise', ch: 'bml', venue: 'Sebec Lake', title: 'Sebec Lake sunrise', match: 'Sunrise Cam', tag: 'Sunrise Cam', town: 'Sebec Lake', st: 'ME', lat: 45.27914, lon: -69.28173, vid: 's_NrnW4FwsU' },
  { key: 'bml-sebec-stars', ch: 'bml', venue: 'Sebec Lake', title: 'Sebec Lake night-sky camera', match: 'Dark Sky Maine', tag: 'Dark Sky Maine', town: 'Sebec Lake', st: 'ME', lat: 45.27914, lon: -69.28173, vid: '11peQay2K8Q' },
  { key: 'bml-bigmoose-ski', ch: 'bml', venue: 'Big Moose Mountain', title: 'Big Moose Mountain ski cam', match: 'Ski Big Moose', tag: 'Ski Big Moose', town: 'Big Moose Township', st: 'ME', lat: 45.49813, lon: -69.70608, vid: '8cGtyN9MiwA' },
  { key: 'bml-jackman-r', ch: 'bml', venue: 'Newton Field', title: 'Jackman airport (right)', match: 'Airport - Cam Right', tag: 'Airport - Cam Right', town: 'Jackman', st: 'ME', lat: 45.63199, lon: -70.24673, vid: 'BkAFEnQBnfg' },
  { key: 'bml-jackman-l', ch: 'bml', venue: 'Newton Field', title: 'Jackman airport (left)', match: 'Newton Field', tag: 'Newton Field', town: 'Jackman', st: 'ME', lat: 45.63199, lon: -70.24673, vid: 'H7NMRkJDp18' },
  { key: 'bml-chester', ch: 'bml', venue: 'Chester Railway Station', title: 'Chester Railway Station (CSX and Amtrak)', match: 'Chester Railway Station', tag: 'Chester Railway Station', town: 'Chester', st: 'MA', lat: 42.28002, lon: -72.97828, vid: 'fWCn2TOopUM' },
  { key: 'bml-shrewsbury', ch: 'bml', venue: 'Shrewsbury', title: 'Shrewsbury pond', match: 'Shrewsbury', tag: 'Shrewsbury', town: 'Shrewsbury', st: 'MA', lat: 42.29602, lon: -71.71351, vid: 'PNJXkOaQD1I' },
  { key: 'bml-marketsq-popovers', ch: 'bml', venue: 'Popovers on the Square', title: 'Market Square, Portsmouth (Popovers)', match: 'Popovers', tag: 'Popovers', town: 'Portsmouth', st: 'NH', lat: 43.07661, lon: -70.75811, vid: 'u_Rui4z-f2A' },
  { key: 'bml-marketsq', ch: 'bml', venue: 'Market Square', title: 'Market Square, Portsmouth', match: 'Market Square, Portsmouth, NH US', tag: 'Market Square, Portsmouth, NH US', town: 'Portsmouth', st: 'NH', lat: 43.07700, lon: -70.75775, vid: 'LkZZTkRHLVQ' },
  { key: 'bml-doverfoxcroft', ch: 'bml', venue: 'Center Theatre', title: 'Main Street, Dover-Foxcroft', match: 'Main St Live', tag: 'Main St Live', town: 'Dover-Foxcroft', st: 'ME', lat: 45.18395, lon: -69.22926, vid: 'KpabZIjvpyY' },
  { key: 'bml-trenton', ch: 'bml', venue: 'Trenton Bridge Lobster', title: 'Trenton Bridge, gateway to Acadia', match: 'Trenton Bridge', tag: 'Trenton Bridge', town: 'Trenton', st: 'ME', lat: 44.43243, lon: -68.36878, vid: 'rYOLAEd-uYw' },
  { key: 'bml-carrabassett', ch: 'bml', venue: 'Carrabassett Valley Airport', title: 'Carrabassett Valley airport', match: 'Carrabassett Valley', tag: 'Carrabassett Valley', town: 'Carrabassett Valley', st: 'ME', lat: 45.08592, lon: -70.21733, vid: 'FGiuprRXSRs' },
  { key: 'bml-swharbor', ch: 'bml', venue: 'Southwest Harbor', title: 'Southwest Harbor, Mount Desert Island', match: 'Southwest Harbor', tag: 'Southwest Harbor', town: 'Southwest Harbor', st: 'ME', lat: 44.27975, lon: -68.32591, vid: 'LwzKzhHb0XM' },
  { key: 'bml-weymouth', ch: 'bml', venue: 'Fore River', title: 'Fore River, Weymouth', match: 'Fore River', tag: 'Fore River', town: 'Weymouth', st: 'MA', lat: 42.24320, lon: -70.94956, vid: 'dtIcEq1itmU' },
  { key: 'bml-turnersfalls', ch: 'bml', venue: 'Turners Falls Airport', title: 'Turners Falls airport', match: 'Turners Falls', tag: 'Turners Falls', town: 'Montague', st: 'MA', lat: 42.59076, lon: -72.52306, vid: 'f5D4lPET76s' },
  { key: 'bml-capeporpoise-outer', ch: 'bml', venue: 'Cape Porpoise Pier', title: 'Cape Porpoise outer harbor', match: 'Outer Harbor', tag: 'Outer Harbor', town: 'Kennebunkport', st: 'ME', lat: 43.36570, lon: -70.43189, vid: 'xROnFN6dIZQ' },
  { key: 'bml-capeporpoise-inner', ch: 'bml', venue: 'Cape Porpoise Pier', title: 'Cape Porpoise inner harbor', match: 'Inner Harbor', tag: 'Inner Harbor', town: 'Kennebunkport', st: 'ME', lat: 43.36570, lon: -70.43189, vid: 'OjVFvL3uH9A' },
  { key: 'bml-capeporpoise', ch: 'bml', venue: 'Cape Porpoise', title: 'Cape Porpoise', match: 'Cape Porpoise, Maine - Live Cam', tag: 'Cape Porpoise, Maine - Live Cam', town: 'Kennebunkport', st: 'ME', lat: 43.37262, lon: -70.43811, vid: 'dWfYJUSiW6w' },
  { key: 'bml-monadnock', ch: 'bml', venue: 'Franklin Pierce University', title: 'Mt Monadnock from Franklin Pierce University', match: 'Monadnock', tag: 'Monadnock', town: 'Rindge', st: 'NH', lat: 42.77754, lon: -72.05400, vid: 'yGLI83HgsMw' },
  { key: 'bml-wildlands', ch: 'bml', venue: 'Wildlands Barn', title: 'Wildlands Barn, Moosehead Lake', match: 'Wildlands Barn', tag: 'Wildlands Barn', town: 'Greenville', st: 'ME', lat: 45.45896, lon: -69.59168, vid: 'InYOVxGg_uI' },
  { key: 'bml-cundy-n', ch: 'bml', venue: 'Cundy Harbor Library', title: 'Cundy Harbor (north), Harpswell', match: 'Cundy Harbor North', tag: 'Cundy Harbor North', town: 'Harpswell', st: 'ME', lat: 43.79151, lon: -69.89286, vid: 'GbpxtPr-aI0' },
  { key: 'bml-cundy-s', ch: 'bml', venue: 'Cundy Harbor Library', title: 'Cundy Harbor (south), Harpswell', match: 'Cundy Harbor South', tag: 'Cundy Harbor South', town: 'Harpswell', st: 'ME', lat: 43.79151, lon: -69.89286, vid: 'NMsh1qyZPXQ' },
  { key: 'bml-barnstable', ch: 'bml', venue: 'Mattakeese Wharf', title: 'Barnstable Harbor', match: 'Barnstable', tag: 'Barnstable', town: 'Barnstable', st: 'MA', lat: 41.70723, lon: -70.29914, vid: 'cCg-J04fSuQ' },
  { key: 'bml-greenville-airport', ch: 'bml', venue: 'Greenville Municipal Airport', title: 'Greenville airport', match: 'Airport Cam Live', tag: 'Airport Cam Live', town: 'Greenville', st: 'ME', lat: 45.46337, lon: -69.55278, vid: '1o39CobYA7Y' },
  { key: 'bml-nubble', ch: 'bml', venue: 'Fox’s Lobster House', title: 'Nubble Lighthouse', match: 'Nubble Lighthouse', tag: 'Nubble Lighthouse', town: 'York', st: 'ME', lat: 43.16601, lon: -70.59402, vid: 'M6LiCaJKfMA' },
  { key: 'bml-conway-rr', ch: 'bml', venue: 'Conway Scenic Railroad', title: 'Conway Scenic Railroad, North Conway', match: 'Conway Scenic Railroad', tag: 'Conway Scenic Railroad', town: 'North Conway', st: 'NH', lat: 44.05193, lon: -71.12874, vid: '3w3tepBwtRI' },
  { key: 'bml-northconway', ch: 'bml', venue: 'Norcross Place', title: 'North Conway Village', match: 'North Conway, New Hampshire - LIVE CAM', tag: 'North Conway, New Hampshire - LIVE CAM', town: 'North Conway', st: 'NH', lat: 44.03778, lon: -71.12382, vid: 'H8bFFw-0ZQE' },
  { key: 'bml-katahdin', ch: 'bml', venue: 'New England Outdoor Center', title: 'Mt Katahdin from Millinocket Lake', match: 'Mt Katahdin, Maine - LIVE', tag: 'Mt Katahdin, Maine - LIVE', town: 'Millinocket', st: 'ME', lat: 45.72635, lon: -68.81822, vid: 'HbM0rE2KGJs' },
  { key: 'bml-katahdin-stars', ch: 'bml', venue: 'New England Outdoor Center', title: 'Mt Katahdin night-sky camera', match: 'Aurora, Meteors', tag: 'Aurora, Meteors', town: 'Millinocket', st: 'ME', lat: 45.72635, lon: -68.81822, vid: 'lzHbycN2CmY' },
  { key: 'bml-annisquam', ch: 'bml', venue: 'Annisquam Yacht Club', title: 'Annisquam River, Gloucester', match: 'Annisquam', tag: 'Annisquam', town: 'Gloucester', st: 'MA', lat: 42.65843, lon: -70.67727, vid: '_j1qgdMnifk' },
  { key: 'bml-yorkbeach-2', ch: 'bml', venue: 'Anchorage Inn', title: 'York Beach (south view)', match: 'Anchorage Inn, Live Cam 2', tag: 'Anchorage Inn, Live Cam 2', town: 'York Beach', st: 'ME', lat: 43.15913, lon: -70.62226, vid: 'V5ZGle1_tAI' },
  { key: 'bml-yorkbeach-1', ch: 'bml', venue: 'Anchorage Inn', title: 'York Beach (north view)', match: 'Anchorage Inn, Live Cam 1', tag: 'Anchorage Inn, Live Cam 1', town: 'York Beach', st: 'ME', lat: 43.15913, lon: -70.62226, vid: 'JhzmoVE_Xag' },
  { key: 'bml-bassriver', ch: 'bml', venue: 'Bass River', title: 'Bass River, Cape Cod', match: 'Bass River', tag: 'Bass River', town: 'Yarmouth', st: 'MA', lat: 41.65289, lon: -70.20363, vid: '-uE-gOt6shs' },
  { key: 'bml-mooselook', ch: 'bml', venue: 'The Dunn Compound', title: 'Mooselookmeguntic Lake', match: 'Mooselookmeguntic', tag: 'Mooselookmeguntic', town: 'Rangeley', st: 'ME', lat: 44.92875, lon: -70.80919, vid: 'MOBWD8WBiD4' },
  { key: 'bml-blockisland', ch: 'bml', venue: 'North Lighthouse', title: 'North Lighthouse, Block Island', match: 'Block Island', tag: 'Block Island', town: 'New Shoreham', st: 'RI', lat: 41.22790, lon: -71.57524, vid: 'ejDld-hWwiU' },
  { key: 'bml-effingham-1', ch: 'bml', venue: 'Effingham Town Hall', title: 'Effingham (cam 1)', match: 'Effingham', tag: 'CAM 1', town: 'Effingham', st: 'NH', lat: 43.79479, lon: -71.04646, vid: 'HERP-WFHLCM' },
  { key: 'bml-effingham-2', ch: 'bml', venue: 'Effingham Town Hall', title: 'Effingham (cam 2)', match: 'Effingham', tag: 'CAM 2', town: 'Effingham', st: 'NH', lat: 43.79479, lon: -71.04646, vid: 'DTlS71DA-es' },
  { key: 'bml-cozycove', ch: 'bml', venue: 'Cozy Cove Cabins', title: 'Big Wood Lake, Jackman (Cozy Cove)', match: 'Cozy Cove', tag: 'Cozy Cove', town: 'Jackman', st: 'ME', lat: 45.62376, lon: -70.25398, vid: 'Sk1vBzY2BjE' },
  { key: 'bml-sallymtn', ch: 'bml', venue: 'Sally Mountain Cabins', title: 'Big Wood Lake, Jackman (Sally Mountain)', match: 'Sally Mountain', tag: 'Sally Mountain', town: 'Jackman', st: 'ME', lat: 45.62376, lon: -70.25398, vid: 'djeIw7J94kY' },
  { key: 'bml-kennebunk', ch: 'bml', venue: 'Seaside Inn', title: 'Kennebunk Beach', match: 'Seaside Inn', tag: 'Seaside Inn', town: 'Kennebunk', st: 'ME', lat: 43.34883, lon: -70.47932, vid: 'MnBqd6bB4Jw' },
  { key: 'bml-indianhill', ch: 'bml', venue: 'Indian Hill Trading Post', title: 'Moosehead Lake from Indian Hill', match: 'Indian Hill', tag: 'Indian Hill', town: 'Greenville', st: 'ME', lat: 45.44951, lon: -69.59008, vid: '2Ack58jjvlE' },
  { key: 'bml-attitash', ch: 'bml', venue: 'Attitash Mountain Village', title: 'Attitash Mountain Village', match: 'Attitash', tag: 'Attitash', town: 'Bartlett', st: 'NH', lat: 44.08339, lon: -71.23104, vid: 'dk8UdsE-BNQ' },
  { key: 'bml-westfield-rail', ch: 'bml', venue: 'Pilgrim Candle', title: 'Westfield railfan cam', match: 'Railfan Cam', tag: 'Railfan Cam', town: 'Westfield', st: 'MA', lat: 42.12988, lon: -72.74453, vid: 'e3AB9nAhqjA' },
  { key: 'bml-kingpine-base', ch: 'bml', venue: 'King Pine Ski Area', title: 'King Pine base', match: 'King Pine Base', tag: 'King Pine Base', town: 'Madison', st: 'NH', lat: 43.86824, lon: -71.08938, vid: '9Ah3utsQXkQ' },
  { key: 'bml-thompsonspoint', ch: 'bml', venue: 'Thompson’s Point', title: 'Thompson’s Point rink, Portland', match: 'Point Rink', tag: 'Point Rink', town: 'Portland', st: 'ME', lat: 43.65148, lon: -70.29213, vid: 'L5PXjssNFqc' },
  { key: 'bml-yorkharbor', ch: 'bml', venue: 'Stage Neck Inn', title: 'York Harbor Beach', match: 'York Harbor Beach', tag: 'York Harbor Beach', town: 'York Harbor', st: 'ME', lat: 43.13093, lon: -70.63855, vid: 'catvjIWNrZg' },
  // v3.106.0: public YouTube cameras in or near 10 cities of FOX 10 Phoenix's "Webcams around the world" that had none (its own feeds are
  // Weather Vision's, not on YouTube): Champaign-Urbana, Sequim and Port Angeles, Biloxi and D'Iberville (Gulfport), Flint, Pflugerville
  // (Austin), Spokane and Mt. Spokane, Harrison (Coeur d'Alene), Ocean City MD and NJ, Springfield, Hollister and Table Rock Lake (Ozark),
  // and Fort Worth. Each is its owner's own stream (no re-streams) and matches only by its own label. Positions: the venue each stream
  // names, geocoded with OpenStreetMap (Nominatim) on 2 December 2026; the city where no spot is published (Burton, Springfield's
  // Thayer North cam, Hollister, Harrison), Dungeness for the Juan de Fuca cottages, Table Rock Dam for the lake, the Mt. Spokane summit
  // for its eight ski-area cameras. Four (Fairchild Airport east and west, Mt. Spokane's Chair 3, the Americana Hotel) were found by the
  // "Also live" list of the preview build.
  { key: 'uiuc-quad', ch: 'uiuc', venue: 'Main Quad', title: 'Main Quad, University of Illinois', match: 'Quad Cam', tag: 'Quad Cam', town: 'Urbana', st: 'IL', lat: 40.10763, lon: -88.22721, vid: 'GsCTrqe8XLY' },
  { key: 'uiuc-morrow', ch: 'uiuc', venue: 'Morrow Plots', title: 'Morrow Plots, University of Illinois', match: 'Morrow Plots', tag: 'Morrow Plots', town: 'Urbana', st: 'IL', lat: 40.10464, lon: -88.22613, vid: '4PMMSI_p7BE' },
  { key: 'uiuc-alma', ch: 'uiuc', venue: 'Alma Mater', title: 'Alma Mater, University of Illinois', match: 'Alma Cam', tag: 'Alma Cam', town: 'Urbana', st: 'IL', lat: 40.10992, lon: -88.22840, vid: 'LOX9hlq6YLQ' },
  { key: 'jdfc-west', ch: 'jdfc', venue: 'Juan de Fuca Cottages', title: 'Dungeness Bay, Sequim', match: 'Dungeness Bay Webcam', tag: 'Dungeness Bay Webcam', town: 'Sequim', st: 'WA', lat: 48.14676, lon: -123.12323, vid: 'L7k3FHk2gCM' },
  { key: 'jdfe-east', ch: 'jdfe', venue: 'Juan de Fuca Cottages', title: 'Dungeness Bay, Sequim (east)', match: 'EAST Dungeness Bay', tag: 'EAST Dungeness Bay', town: 'Sequim', st: 'WA', lat: 48.14676, lon: -123.12323, vid: 'YCgbNaF6VfU' },
  { key: 'ppa-jwm', ch: 'ppa', venue: 'John Wayne Marina', title: 'John Wayne Marina, Sequim', match: 'JWM Main Webcam', tag: 'JWM Main Webcam', town: 'Sequim', st: 'WA', lat: 48.06287, lon: -123.03969, vid: 'o76PCTDyR0Q' },
  { key: 'ppa-jwm2', ch: 'ppa', venue: 'John Wayne Marina', title: 'John Wayne Marina boat launch, Sequim', match: 'JMW Webcam 2', tag: 'JMW Webcam 2', town: 'Sequim', st: 'WA', lat: 48.06287, lon: -123.03969, vid: 'weaRP4GtMW8' },
  { key: 'ppa-harbor', ch: 'ppa', venue: 'Port Angeles Harbor', title: 'Port Angeles Harbor', match: 'Port Angeles Harbor', tag: 'Port Angeles Harbor', town: 'Port Angeles', st: 'WA', lat: 48.12872, lon: -123.43060, vid: 'TXGu1Kv2bao' },
  { key: 'wala-scarletpearl', ch: 'wala', venue: 'Scarlet Pearl Casino Resort', title: 'D’Iberville and Back Bay of Biloxi', match: 'Scarlet Pearl', tag: 'Scarlet Pearl', town: 'D’Iberville', st: 'MS', lat: 30.42466, lon: -88.89021, vid: 'fYsEy6RFskY' },
  { key: 'biloxi-light', ch: 'biloxi', venue: 'Biloxi Lighthouse', title: 'Biloxi Lighthouse', match: 'Biloxi Lighthouse', tag: 'Biloxi Lighthouse', town: 'Biloxi', st: 'MS', lat: 30.39442, lon: -88.90122, vid: 'pQgC_z1AW5M' },
  { key: 'garjen-hurley', ch: 'garjen', venue: 'Hurley Medical Center', title: 'Flint weather camera, Hurley Medical Center', match: 'Hurley Medical Center', tag: 'Hurley Medical Center', town: 'Flint', st: 'MI', lat: 43.02144, lon: -83.70458, vid: 'KxcvJfGipEE' },
  { key: 'mwn-burton', ch: 'mwn', venue: 'Burton', title: 'Burton nature camera', match: 'Burton, MI', tag: 'Burton, MI', town: 'Burton', st: 'MI', lat: 42.98973, lon: -83.63350, vid: 'uq8Zn5HGxXw' },
  { key: 'warton-pflugerville', ch: 'warton', venue: 'Villages of Hidden Lake', title: 'Pflugerville weather camera, toward Austin', match: 'Villages of Hidden Lake', tag: 'Villages of Hidden Lake', town: 'Pflugerville', st: 'TX', lat: 30.44935, lon: -97.57103, vid: 'oHEkMeSQbPw' },
  { key: 'vrf-spokane', ch: 'vrf', venue: 'BNSF Spokane Subdivision, MP 71.9', title: 'Downtown Spokane railcam', match: 'Spokane, Washington', tag: 'Spokane, Washington', town: 'Spokane', st: 'WA', lat: 47.65641, lon: -117.41541, vid: '2blgPhEGUy0' },
  { key: 'vrf-tower55', ch: 'vrf', venue: 'Tower 55', title: 'Tower 55 railcam, Fort Worth', match: 'Tower 55', tag: 'Tower 55', town: 'Fort Worth', st: 'TX', lat: 32.74481, lon: -97.32125, vid: 'blcDjPvPbss' },
  { key: 'mtspk-lodge1', ch: 'mtspk', venue: 'Mt. Spokane, Lodge 1', title: 'Mt. Spokane, Hourglass from Lodge 1', match: 'Hourglass', tag: 'Hourglass', town: 'Mead (Mt. Spokane)', st: 'WA', lat: 47.92129, lon: -117.11409, vid: 'rvY2pHYzMlE' },
  { key: 'mtspk-lodge2', ch: 'mtspk', venue: 'Mt. Spokane, Lodge 2', title: 'Mt. Spokane, Lodge 2', match: 'Lodge 2', tag: 'Lodge 2', town: 'Mead (Mt. Spokane)', st: 'WA', lat: 47.92129, lon: -117.11409, vid: '0i8hMjxhnho' },
  { key: 'mtspk-stake', ch: 'mtspk', venue: 'Mt. Spokane, Lodge 2', title: 'Mt. Spokane snow stake', match: 'Snow Stake', tag: 'Snow Stake', town: 'Mead (Mt. Spokane)', st: 'WA', lat: 47.92129, lon: -117.11409, vid: 'lBgqL-YwCcE' },
  { key: 'mtspk-vista', ch: 'mtspk', venue: 'Mt. Spokane, Vista Cruiser', title: 'Mt. Spokane summit (Vista Cruiser)', match: 'Vista Cruiser', tag: 'Vista Cruiser', town: 'Mead (Mt. Spokane)', st: 'WA', lat: 47.92129, lon: -117.11409, vid: 'r1N4CmHq0RA' },
  { key: 'mtspk-chair4', ch: 'mtspk', venue: 'Mt. Spokane, Chair 4', title: 'Mt. Spokane, Hidden Treasure (Chair 4)', match: 'Hidden Treasure', tag: 'Hidden Treasure', town: 'Mead (Mt. Spokane)', st: 'WA', lat: 47.92129, lon: -117.11409, vid: 'rQnOjOnHrpw' },
  { key: 'mtspk-chair6', ch: 'mtspk', venue: 'Mt. Spokane, Chair 6', title: 'Mt. Spokane, Northwood (Chair 6)', match: 'Northwood', tag: 'Northwood', town: 'Mead (Mt. Spokane)', st: 'WA', lat: 47.92129, lon: -117.11409, vid: 'm1kzBdiTyFU' },
  { key: 'mtspk-park', ch: 'mtspk', venue: 'Mt. Spokane, Half Hitch', title: 'Mt. Spokane terrain park', match: 'Terrain Park', tag: 'Terrain Park', town: 'Mead (Mt. Spokane)', st: 'WA', lat: 47.92129, lon: -117.11409, vid: 'itPwz9u27K4' },
  { key: 'corskie-harrison', ch: 'corskie', venue: 'Corskie House Lakeside Suites', title: 'Lake Coeur d’Alene from Harrison', match: 'Harrison, Idaho', tag: 'Harrison, Idaho', town: 'Harrison', st: 'ID', lat: 47.45430, lon: -116.78602, vid: '6g9eV5ErJJw' },
  { key: 'ocl-dolles', ch: 'ocl', venue: 'Dolle’s', title: 'Ocean City boardwalk at Dolle’s', match: 'Dolle', tag: 'Dolle', town: 'Ocean City', st: 'MD', lat: 38.32810, lon: -75.08679, vid: 'ZuoPcyW1AGM' },
  { key: 'ocl-plim', ch: 'ocl', venue: 'Plim Plaza Hotel', title: 'Ocean City boardwalk at Plim Plaza', match: 'Plim Plaza', tag: 'Plim Plaza', town: 'Ocean City', st: 'MD', lat: 38.33297, lon: -75.08499, vid: 'dayhuMuNKaA' },
  { key: 'ocl-94th', ch: 'ocl', venue: '94th Street', title: 'Coastal Highway at 94th Street', match: '94th Street', tag: '94th Street', town: 'Ocean City', st: 'MD', lat: 38.40990, lon: -75.06496, vid: 'DqeH3ixWD3Q' },
  { key: 'ocl-wedge', ch: 'ocl', venue: 'The Wedge Bar', title: 'Ocean City Inlet', match: 'Wedge Bar', tag: 'Wedge Bar', town: 'Ocean City', st: 'MD', lat: 38.32628, lon: -75.09631, vid: 'FkzL1eZvgAA' },
  { key: 'ocl-flamingo', ch: 'ocl', venue: 'Ocean City Boardwalk', title: 'Ocean City boardwalk (Flamingo Coast)', match: 'Flamingo Coast', tag: 'Flamingo Coast', town: 'Ocean City', st: 'MD', lat: 38.32704, lon: -75.08712, vid: '5p0pRywT1iU' },
  { key: 'cib-beach', ch: 'cib', venue: 'Comfort Inn Boardwalk', title: 'Ocean City beach, 5th Street', match: 'Econolodge', tag: 'Econolodge', town: 'Ocean City', st: 'MD', lat: 38.33632, lon: -75.08311, vid: 'zGima24vRHM' },
  { key: 'ginn-boardwalk', ch: 'ginn', venue: 'Ocean City Boardwalk', title: 'Ocean City, NJ boardwalk', match: 'Boardwalk Pan Cam', tag: 'Boardwalk Pan Cam', town: 'Ocean City', st: 'NJ', lat: 39.27018, lon: -74.58028, vid: 'DFI784Q_S7s' },
  { key: 'ginn-pier', ch: 'ginn', venue: 'Ocean City Fishing Pier', title: 'Ocean City, NJ fishing pier', match: 'Fishing Club PTZ', tag: 'Fishing Club PTZ', town: 'Ocean City', st: 'NJ', lat: 39.26996, lon: -74.57999, vid: '9S4VUEFfo_g' },
  { key: 'owx-hollister', ch: 'owx', venue: 'Hollister', title: 'Hollister and Branson weather camera', match: 'Hollister, MO', tag: 'Hollister, MO', town: 'Hollister', st: 'MO', lat: 36.62333, lon: -93.21632, vid: 'x1oYMViJhQ8' },
  { key: 'mokan-springfield', ch: 'mokan', venue: 'BNSF Thayer North Subdivision', title: 'Springfield railcam (BNSF Thayer North)', match: 'Thayer North', tag: 'Thayer North', town: 'Springfield', st: 'MO', lat: 37.20817, lon: -93.29227, vid: 'BJHCuIJpC2g' },
  { key: 'shr-cid-static', ch: 'shr', venue: 'BNSF North Yard', title: 'Springfield railcam, BNSF North Yard', match: 'Springfield CID', tag: 'Railcam (Static)', town: 'Springfield', st: 'MO', lat: 37.23013, lon: -93.25908, vid: 'qJ0ADUNfEhM' },
  { key: 'shr-cid-ptz', ch: 'shr', venue: 'BNSF North Yard', title: 'Springfield railcam, BNSF North Yard (PTZ)', match: 'Springfield CID', tag: 'Railcam (PTZ)', town: 'Springfield', st: 'MO', lat: 37.23013, lon: -93.25908, vid: '_ml6k80wSVc' },
  { key: 'bll-tablerock', ch: 'bll', venue: 'Table Rock Lake', title: 'Table Rock Lake', match: 'Table Rock Lake', tag: 'Table Rock Lake', town: 'Branson', st: 'MO', lat: 36.59597, lon: -93.31105, vid: 'lAhAHOFOqys' },
  { key: 'ppa-fairchild-e', ch: 'ppa', venue: 'William R. Fairchild International Airport', title: 'Fairchild Airport, Port Angeles (east)', match: 'Fairchild', tag: 'Looking East', town: 'Port Angeles', st: 'WA', lat: 48.12101, lon: -123.50480, vid: 'ObYKq2Ckbqo' },
  { key: 'ppa-fairchild-w', ch: 'ppa', venue: 'William R. Fairchild International Airport', title: 'Fairchild Airport, Port Angeles (west)', match: 'Fairchild', tag: 'Looking West', town: 'Port Angeles', st: 'WA', lat: 48.12101, lon: -123.50480, vid: 'xaZsifjEtws' },
  { key: 'mtspk-chair3', ch: 'mtspk', venue: 'Mt. Spokane, Chair 3', title: 'Mt. Spokane, Parkway Express (Chair 3)', match: 'Parkway Express', tag: 'Parkway Express', town: 'Mead (Mt. Spokane)', st: 'WA', lat: 47.92129, lon: -117.11409, vid: 'KSIuO1ITLlU' },
  { key: 'ocl-americana', ch: 'ocl', venue: 'Americana Hotel', title: 'Ocean City boardwalk at the Americana Hotel', match: 'Americana Hotel', tag: 'Americana Hotel', town: 'Ocean City', st: 'MD', lat: 38.34028, lon: -75.08048, vid: 'Snjh9Q1EGIY' },
  // v3.107.0: Salisbury Beach, MA (the pavilion's two cameras, south and north), at the pavilion on Broadway (OpenStreetMap, 2 Dec 2026).
  { key: 'sbp-south', ch: 'sbp', venue: 'Salisbury Beach Pavilion', title: 'Salisbury Beach, looking south', match: 'Camera South', tag: 'Camera South', town: 'Salisbury Beach', st: 'MA', lat: 42.84247, lon: -70.81656, vid: 'by7PwZvV_CU' },
  { key: 'sbp-north', ch: 'sbp', venue: 'Salisbury Beach Pavilion', title: 'Salisbury Beach, looking north', match: 'Camera North', tag: 'Camera North', town: 'Salisbury Beach', st: 'MA', lat: 42.84247, lon: -70.81656, vid: '870YJO-cr_w' },
  /* v3.198.0: Wisconsin, 30 more. Titles, channels and embedding read from YouTube, and each picture seen, on 25 December 2026.
     SeeTheView's own positions are not used (its Milwaukee RiverWalk is 39 miles north of Milwaukee): each is the venue's, from
     OpenStreetMap or the Census geocoder (Yacht Works: its marina listing); Junction City's is the village's Main Street. Left out:
     nest boxes, feeders, second copies of the Mitchell Airport camera and of Ephraim's Water Street Inn (carried from SkylineWebcams), two that send a black picture (Pikes Bay, Kewaunee) and one
     that does not allow embedding (Stevens Point). */
  { key: 'shr-slinger', ch: 'shr', venue: 'Slinger Depot Museum', title: 'Slinger railcam, Depot Museum', match: 'Slinger', tag: 'Slinger Depot', town: 'Slinger', st: 'WI', lat: 43.33080, lon: -88.28995, vid: 'NDeeYpmuGmI' },
  { key: 'shr-trempealeau', ch: 'shr', venue: 'Trempealeau Hotel', title: 'Mississippi River at the Trempealeau Hotel', match: 'Trempealeau', tag: 'Trempealeau Hotel', town: 'Trempealeau', st: 'WI', lat: 44.00462, lon: -91.44244, vid: 'oTkZxcvOXHQ' },
  { key: 'shr-columbus', ch: 'shr', venue: 'Julie’s Java House', title: 'Columbus railcam, Julie’s Java House', match: 'Columbus, WI', tag: 'Java House', town: 'Columbus', st: 'WI', lat: 43.34082, lon: -89.01176, vid: 'Z8FSWpaaPC4' },
  { key: 'shr-burlington', ch: 'shr', venue: 'Doug’s Auto Service', title: 'Burlington railcam, Doug’s Auto Service', match: 'Burlington, WI', tag: 'Auto Service', town: 'Burlington', st: 'WI', lat: 42.68148, lon: -88.27847, vid: 'c_s61o7j7Kk' },
  { key: 'shr-neenah', ch: 'shr', venue: 'Neenah Yard', title: 'Neenah railcam, Neenah Yard', match: 'Neenah, WI', tag: 'Neenah Live Railcam', town: 'Neenah', st: 'WI', lat: 44.17568, lon: -88.47103, vid: 'aLGC-TnEj6c' },
  { key: 'shr-waupaca', ch: 'shr', venue: 'Nelson’s Strike Zone', title: 'Waupaca railcam, Nelson’s Strike Zone', match: 'Waupaca, WI', tag: 'Strike Zone', town: 'Waupaca', st: 'WI', lat: 44.36105, lon: -89.07717, vid: 'FxPL5cbUGD4' },
  { key: 'shr-waupacaair', ch: 'shr', venue: 'Waupaca Municipal Airport', title: 'Waupaca Airport', match: 'Waupaca, Wisconsin', tag: 'Waupaca Airport', town: 'Waupaca', st: 'WI', lat: 44.33534, lon: -89.01887, vid: 'L80yh_XM7bc' },
  { key: 'shr-junction', ch: 'shr', venue: 'Brian & Wendy’s Hiawatha', title: 'Junction City railcam', match: 'Junction City, WI', tag: 'Hiawatha', town: 'Junction City', st: 'WI', lat: 44.59151, lon: -89.77242, vid: '1ECOB_BQ734' },
  { key: 'shr-prescottw', ch: 'shr', venue: 'Scab’s Place', title: 'St. Croix River lift bridge, Prescott', match: 'Prescott, WI', tag: 'West Train Cam', town: 'Prescott', st: 'WI', lat: 44.74843, lon: -92.80193, vid: 'D30YZmjkP14' },
  { key: 'shr-prescotte', ch: 'shr', venue: 'Scab’s Place', title: 'Prescott railcam, east view', match: 'Prescott, WI', tag: 'Train East Cam', town: 'Prescott', st: 'WI', lat: 44.74843, lon: -92.80193, vid: '2uxnWJSZajo' },
  { key: 'shr-alma', ch: 'shr', venue: 'Alma City Hall', title: 'Mississippi River at Alma', match: 'Alma, WI', tag: 'City of Alma', town: 'Alma', st: 'WI', lat: 44.32492, lon: -91.91782, vid: 'vio6cp536gQ' },
  { key: 'shr-rgncpkc', ch: 'shr', venue: 'Riverside & Great Northern Railway', title: 'Wisconsin Dells railcam, CPKC main line', match: 'Wisconsin Dells', tag: 'Railcam (CPKC)', town: 'Wisconsin Dells', st: 'WI', lat: 43.64199, lon: -89.79086, vid: 'qTxZZ8suziM' },
  { key: 'shr-rgn', ch: 'shr', venue: 'Riverside & Great Northern Railway', title: 'Riverside & Great Northern station grounds', match: 'Wisconsin Dells', tag: 'Narrow Gauge', town: 'Wisconsin Dells', st: 'WI', lat: 43.64199, lon: -89.79086, vid: '8v69iuim8JQ' },
  { key: 'vrf-waupaca', ch: 'vrf', venue: 'Waupaca Depot', title: 'Waupaca railcam, historic depot', match: 'Waupaca, Wisconsin', tag: 'Waupaca, Wisconsin', town: 'Waupaca', st: 'WI', lat: 44.36235, lon: -89.07785, vid: 'KFu4LVTJ4Xk' },
  { key: 'dhc-fairlawn', ch: 'dhc', venue: 'Fairlawn Mansion', title: 'Superior Bay and the SS Meteor from Fairlawn', match: 'Fairlawn Cam', tag: 'Fairlawn Cam', town: 'Superior', st: 'WI', lat: 46.71791, lon: -92.06294, vid: 'lXxV3gkhaBA' },
  { key: 'dhc-connors', ch: 'dhc', venue: 'AMI Consulting Engineers', title: 'Blatnik Bridge from Connors Point', match: 'Connors Point', tag: 'AMI (Connors Point)', town: 'Superior', st: 'WI', lat: 46.74489, lon: -92.09574, vid: '_L0u39B732I' },
  { key: 'wifl-gillsrock', ch: 'wifl', venue: 'Shoreline Resort', title: 'Gills Rock harbor', match: 'Gills Rock', tag: 'Gills Rock', town: 'Gills Rock', st: 'WI', lat: 45.29139, lon: -87.02284, vid: 'aznpm4poXp4' },
  { key: 'wifl-island', ch: 'wifl', venue: 'Washington Island Ferry Line', title: 'Washington Island ferry harbor', match: 'Washington Island', tag: 'Washington Island Ferry', town: 'Washington Island', st: 'WI', lat: 45.33870, lon: -86.93836, vid: 'UmiLYeh8-r8' },
  { key: 'wifl-north1', ch: 'wifl', venue: 'Northport Pier', title: 'Northport ferry pier, toward Death’s Door', match: 'Northport Pier', tag: 'Dock Camera (#1)', town: 'Northport', st: 'WI', lat: 45.29045, lon: -86.97767, vid: 'Zot8ShPuuKg' },
  { key: 'wifl-north2', ch: 'wifl', venue: 'Northport Pier', title: 'Northport ferry pier, toward shore', match: 'Northport Pier', tag: 'Dock Camera (#2)', town: 'Northport', st: 'WI', lat: 45.29103, lon: -86.97664, vid: 'TXQcLxneF5A' },
  { key: 'edgew-ephraim', ch: 'edgew', venue: 'Edgewater Resort', title: 'Eagle Harbor from the Edgewater Resort', match: 'Edgewater Resort', tag: 'Edgewater Resort', town: 'Ephraim', st: 'WI', lat: 45.15578, lon: -87.17112, vid: 'yUZ01qLCNfo' },
  { key: 'ywks-sisterbay', ch: 'ywks', venue: 'Yacht Works', title: 'Sister Bay, Yacht Works marina', match: 'Sister Bay', tag: 'Webcam Sister Bay', town: 'Sister Bay', st: 'WI', lat: 45.20271, lon: -87.12000, vid: '3YPItCN3tpU' },
  { key: 'manm-harbor', ch: 'manm', venue: 'Manitowoc Marina', title: 'Manitowoc Marina', match: 'Manitowoc Marina', tag: 'Harbor Cam', town: 'Manitowoc', st: 'WI', lat: 44.09751, lon: -87.65049, vid: 'lty-_xS_xWA' },
  { key: 'calp-harbor', ch: 'calp', venue: 'Calumet County Park', title: 'Lake Winnebago, Calumet County Park harbor', match: 'Parks Harbor', tag: 'Parks Harbor', town: 'Stockbridge', st: 'WI', lat: 44.10914, lon: -88.32328, vid: 'BT_ZingeCb8' },
  { key: 'calp-brothertown', ch: 'calp', venue: 'Brothertown Harbor', title: 'Lake Winnebago, Brothertown Harbor', match: 'Brothertown', tag: 'Brothertown Boat Harbor', town: 'Brothertown', st: 'WI', lat: 43.96724, lon: -88.32033, vid: 'E9Bf8cavp3U' },
  { key: 'bcpk-bayshore', ch: 'bcpk', venue: 'Bay Shore Park', title: 'Green Bay shore, Bay Shore Park boat launch', match: 'Bay Shore Park', tag: 'Boat Launch', town: 'New Franken', st: 'WI', lat: 44.63586, lon: -87.79718, vid: 'wfGEsNQYAeE' },
  { key: 'bcpk-reforest', ch: 'bcpk', venue: 'Brown County Reforestation Camp', title: 'Reforestation Camp ski trail', match: 'Reforestation Camp', tag: 'Ski Trail', town: 'Suamico', st: 'WI', lat: 44.66688, lon: -88.08035, vid: '7e907u5Bug8' },
  { key: 'trks-eagleriver', ch: 'trks', venue: 'Track Side', title: 'Eagle River snowmobile trail', match: 'Trackside Trail', tag: 'Trackside Trail', town: 'Eagle River', st: 'WI', lat: 45.93767, lon: -89.25767, vid: 'd1KPGm1aWWE' },
  { key: 'grdl-broad', ch: 'grdl', venue: 'Broad Street', title: 'Broad Street, Greendale', match: 'Broad Street', tag: 'Broad Street Live', town: 'Greendale', st: 'WI', lat: 42.94075, lon: -87.99657, vid: 'ADsY4BQWZOU' },
  { key: 'etrr-depot', ch: 'etrr', venue: 'East Troy Railroad Museum', title: 'East Troy depot platform', match: 'East Troy', tag: 'Platform Cam', town: 'East Troy', st: 'WI', lat: 42.78866, lon: -88.40457, vid: '_VsK4S98pj4' },
];
function liveText(raw) { try { return JSON.parse('"' + raw + '"'); } catch { return raw; } }
/* Every stream on a channel's Live tab, newest first: { vid, title, live }. Read from the data the page carries for its
   tiles, with plain searches rather than parsing the whole page. Two layouts: YouTube's current one and the one before. */
function liveParse(html) {
  const out = [], seen = new Set(), s = String(html || '');
  /* v3.101.0: the Live tab shows its first 20 to 30 streams and loads the rest as you scroll. Live streams come first, so the list of
     live streams is whole when the page has no more to load or already reaches streams that have ended.
     v3.138.1: an upcoming (scheduled) stream is not an ended one. YouTube puts scheduled streams at the top of the Live tab, above
     the live ones, so one stale "Scheduled for" tile (Boston and Maine Live's Cape Porpoise, 7 Dec 2026) made a 24-tile first page
     read as the whole list: every camera past it was called off the air and the Data API check was skipped. */
  const more = /"continuationCommand":\{"token"/.test(s);
  Object.defineProperty(out, 'whole', { get() { return !more || out.some((x) => !x.live && !x.upcoming); } });
  const tiles = s.split('"lockupViewModel":{');
  for (let i = 1; i < tiles.length; i++) {
    const p = tiles[i].slice(0, 40000), id = /"contentId":"([\w-]{11})"/.exec(p), t = /"lockupMetadataViewModel":\{"title":\{"content":"((?:[^"\\]|\\.)*)"/.exec(p);
    if (!id || !t || seen.has(id[1])) continue;
    const live = p.includes('THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE');
    seen.add(id[1]); out.push({ vid: id[1], title: liveText(t[1]), live, upcoming: !live && /"text":"Upcoming"|"content":"Scheduled for /.test(p) });
  }
  if (out.length) return out;
  const old = s.split('"videoRenderer":{"videoId":"');
  for (let i = 1; i < old.length; i++) {
    const p = old[i].slice(0, 40000), id = /^([\w-]{11})"/.exec(p), t = /"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/.exec(p);
    if (!id || !t || seen.has(id[1])) continue;
    const live = /BADGE_STYLE_TYPE_LIVE_NOW|"style":"LIVE"/.test(p);
    seen.add(id[1]); out.push({ vid: id[1], title: liveText(t[1]), live, upcoming: !live && /"upcomingEventData"/.test(p) });
  }
  return out;
}
/* The stream a camera is on now: marked LIVE, not a replay, its title naming the town; one naming the venue as well wins, and
   one naming another camera's venue on the same channel is never taken (two Hampton Beach cameras share the town, v3.101.0). */
function livePick(streams, cam) {
  const lit = (t) => new RegExp('\\b' + String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');   // a tag is plain text
  const place = (c) => new RegExp('\\b(?:' + (c.match || c.town) + ')\\b', 'i');
  const town = place(cam), tag = lit(cam.tag);
  const others = LIVECAMS.filter((c) => c.ch === cam.ch && c.key !== cam.key).map((c) => ({ town: place(c), tag: lit(c.tag) }));   // cameras that could claim the same title
  let best = null;
  for (const x of streams) {
    if (!x.live || /\breplay\b/i.test(x.title) || !town.test(x.title)) continue;
    if (tag.test(x.title)) return x;
    if (!best && !others.some((o) => o.town.test(x.title) && o.tag.test(x.title))) best = x;
  }
  return best;
}
/* ---- Every registered camera's stream checked, with the YOUTUBE_API_KEY secret (v3.102.0; v3.103.0 checks each camera directly) ----
   The Live tab's first page holds 20 to 30 streams. For a channel whose first page is not its whole list, each registered camera the
   page did not show is checked by its own stream id with YouTube's videos.list (1 of the key's 10,000 daily units per 50 cameras), so
   a camera past page one is confirmed live, or known to be off the air. v3.102.0 asked YouTube's search for the channel's live
   streams instead; that search proved incomplete (it missed Boston and Maine Live's Boston cameras) and costs 100 units a call, so it
   is gone. The check knows a camera's last-known id only: a camera whose stream restarts under a new id while it is past page one
   reads as off the air until the new stream reaches page one. The key never leaves this file: no error or answer carries the
   address it was sent to. */
const YT_API = 'https://www.googleapis.com/youtube/v3/';
async function ytApi(path, q, env) {
  const u = YT_API + path + '?' + new URLSearchParams(q).toString() + '&key=' + encodeURIComponent(env.YOUTUBE_API_KEY);
  let res;
  try { res = await fetch(u, { headers: { Accept: 'application/json', 'User-Agent': UA }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) }); }
  catch (err) { throw Object.assign(new Error('the YouTube Data API did not answer'), { status: err && err.name === 'TimeoutError' ? 504 : 502 }); }
  let j = null; try { j = await res.json(); } catch { j = null; }
  if (!res.ok) {
    const e = j && j.error, why = e && ((e.errors && e.errors[0] && e.errors[0].reason) || e.status) || '';
    throw Object.assign(new Error('the YouTube Data API answered ' + res.status + (why ? ' (' + String(why).replace(/[^\w .-]/g, '').slice(0, 40) + ')' : '')), { status: res.status });
  }
  return j || {};
}
/* Adds to a first page the registered cameras it did not show that are live under their last-known stream id. Throws the API's error. */
async function liveConfirm(ch, streams, env) {
  const ids = [...new Set(LIVECAMS.filter((c) => c.ch === ch && !liveFind(streams, c)).map((c) => liveMem['seen:' + c.key] || c.vid))].filter((v) => !streams.some((x) => x.vid === v));
  for (let i = 0; i < ids.length && i < 400; i += 50) {
    const j = await ytApi('videos', { part: 'snippet', id: ids.slice(i, i + 50).join(',') }, env);
    for (const it of j.items || []) if (it && /^[\w-]{11}$/.test(it.id || '') && it.snippet && it.snippet.liveBroadcastContent === 'live') streams.push({ vid: it.id, title: String(it.snippet.title || ''), live: true, api: true });
  }
}
/* A camera's stream: by its title (livePick), or else live under the camera's own last-known id, whatever its title now says (v3.103.0). */
function liveFind(streams, cam) {
  const own = liveMem['seen:' + cam.key] || cam.vid;
  return livePick(streams, cam) || streams.find((x) => x.live && x.vid === own) || null;
}
async function liveList(ch, ctx, env) {   // -> { at, streams, whole, kept?, apiErr? }
  const C = LIVE_CHANNELS[ch], now = Date.now(), m = liveMem[ch];
  if (m && now - m.at < LIVE_KEEP_MS) return m;
  /* v3.105.1: a reading made without the YOUTUBE_API_KEY secret (a preview build has none) is stored apart from one made with it.
     Preview and live builds share this cache, and a preview's keyless reading was served on the live site, calling every camera
     past the first page of a Live tab "not confirmed" for fifteen minutes. */
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null, cacheKey = new Request('https://nws-terminal.internal/livecams/' + ch + (env && env.YOUTUBE_API_KEY ? '/key' : '/nokey'));
  let old = m || null;
  const hit = cache ? await cache.match(cacheKey) : null;
  if (hit) {
    const at = Number(hit.headers.get('X-Fetched-At')) || 0;
    const whole = hit.headers.get('X-Whole') !== '0';
    try { const streams = await hit.json(); if (Array.isArray(streams) && streams.length) { if (now - at < LIVE_KEEP_MS) return (liveMem[ch] = { at, streams, whole }); if (!old || at > old.at) old = { at, streams, whole }; } } catch { /* read it fresh */ }
  }
  const kept = () => (old ? Object.assign({}, old, { kept: true }) : null);
  if (liveMem[ch + ':fail'] && now - liveMem[ch + ':fail'] < LIVE_RETRY_MS) { const k = kept(); if (k) return k; throw Object.assign(new Error('YouTube was not answering a moment ago'), { status: 502 }); }
  let streams, whole, apiErr = '';
  try {
    const res = await fetch('https://www.youtube.com/channel/' + C.id + '/streams', { headers: { Accept: 'text/html', 'Accept-Language': 'en-US,en;q=0.9', 'User-Agent': UA }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
    if (!res.ok) throw Object.assign(new Error('YouTube answered ' + res.status), { status: res.status });
    streams = liveParse(await res.text());
    if (!streams.length) throw Object.assign(new Error('no streams were found on the channel page'), { status: 502 });
    whole = streams.whole;
    if (!whole && env && env.YOUTUBE_API_KEY) { try { await liveConfirm(ch, streams, env); whole = true; } catch (err) { apiErr = String(err && err.message || 'the YouTube Data API failed'); } }   // v3.102.0
  } catch (err) {
    liveMem[ch + ':fail'] = now;
    const k = kept(); if (k) return k;
    throw err;
  }
  delete liveMem[ch + ':fail'];
  liveMem[ch] = { at: now, streams, whole, apiErr };
  if (cache && ctx && ctx.waitUntil) ctx.waitUntil(cache.put(cacheKey, new Response(JSON.stringify(streams), { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=86400', 'X-Fetched-At': String(now), 'X-Whole': whole ? '1' : '0' } })));
  return liveMem[ch];
}
async function livecams(request, env, ctx) {
  const NS = { 'Cache-Control': 'no-store' };
  if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405, NS);
  if (!isSameOriginRead(request)) return json({ error: 'This route only answers the app itself.' }, 401, NS);
  if (!(await unlocked(request, env))) return json({ error: 'Locked. Enter the access code in Settings.' }, 401, NS);
  const u = new URL(request.url), lat = Number(u.searchParams.get('lat')), lon = Number(u.searchParams.get('lon'));
  /* v3.140.0: Live cams by state. ?index=1 counts the cameras in each state from this list alone (no YouTube read); ?st=WI answers
     every camera in one state, reading only the channels that have one there (Wisconsin's 20 channels are the most; see liveOwn). */
  if (u.searchParams.get('index')) {
    const states = {}; for (const c of LIVECAMS) states[c.st] = (states[c.st] || 0) + 1;
    return json({ total: LIVECAMS.length, states }, 200, NS);
  }
  const st = u.searchParams.get('st');
  if (st !== null) {
    if (!/^[A-Z]{2}$/.test(st)) return json({ error: 'st must be a two-letter state code' }, 400, NS);
    return liveAnswer(LIVECAMS.filter((c) => c.st === st).sort((a, b) => a.town.localeCompare(b.town) || (a.title || a.venue).localeCompare(b.title || b.venue)).map((c) => ({ c, d: 0 })), { st }, ctx, env, NS);
  }
  if (!u.searchParams.get('lat') || !u.searchParams.get('lon') || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return json({ error: 'lat/lon required' }, 400, NS);
  const r = Math.min(350, Math.max(1, Math.round(Number(u.searchParams.get('r')) || 50)));
  const rad = Math.PI / 180, km = (la, lo) => { const a = Math.sin((la - lat) * rad / 2) ** 2 + Math.cos(lat * rad) * Math.cos(la * rad) * Math.sin((lo - lon) * rad / 2) ** 2; return 12742 * Math.asin(Math.sqrt(a)); };
  const near = LIVECAMS.map((c) => ({ c, d: km(c.lat, c.lon) })).filter((x) => x.d <= r).sort((a, b) => a.d - b.d);
  return liveAnswer(near, { radiusKm: r }, ctx, env, NS);
}
/* v3.198.0: the cameras still live under their own last-known stream ids, asked of YouTube together (videos.list, 50 a call), so their
   channels' pages need no reading. Cloudflare's free plan allows 50 requests for one answer, cache reads and writes included, and a
   channel can take four (cache, page, Data API, cache): Florida's 12 channels came to 48, and Wisconsin has 20 from this release. A
   camera counts here only when the stream's title is still its own; any other camera's channel is read as before. Channels that cover
   one area (also) are always read, for the new streams on them. With no key, or when the Data API fails, every channel is read. */
async function liveOwn(cams, env) {   // -> { key: { vid, title, live, at } }
  const own = {}, now = Date.now(), ask = [];
  for (const c of cams) {
    const m = liveMem['own:' + c.key];
    if (m && now - m.at < LIVE_KEEP_MS) own[c.key] = m; else ask.push(c);
  }
  if (!env || !env.YOUTUBE_API_KEY) return own;
  for (let i = 0; i < ask.length; i += 50) {
    const part = ask.slice(i, i + 50), id = (c) => liveMem['seen:' + c.key] || c.vid;
    let j; try { j = await ytApi('videos', { part: 'snippet', id: part.map(id).join(',') }, env); } catch { return own; }
    for (const it of j.items || []) {
      const c = it && it.snippet && it.snippet.liveBroadcastContent === 'live' && part.find((x) => id(x) === it.id); if (!c) continue;
      const x = { vid: it.id, title: String(it.snippet.title || ''), live: true, at: now };
      if (livePick([x], c)) own[c.key] = liveMem['own:' + c.key] = x;
    }
  }
  return own;
}
/* The cameras given, each with the stream it is on now, and the unplaced streams on their one-area channels (v3.140.0: shared by
   the nearby answer and the by-state answer). */
async function liveAnswer(near, head, ctx, env, NS) {
  if (!near.length) return json(Object.assign({}, head, { total: 0, cams: [] }), 200, NS);
  const read = {}, notes = [];
  const own = await liveOwn(near.map((x) => x.c).filter((c) => !LIVE_CHANNELS[c.ch].also), env);   // v3.198.0
  await Promise.all([...new Set(near.filter((x) => !own[x.c.key]).map((x) => x.c.ch))].map(async (ch) => {
    try { read[ch] = await liveList(ch, ctx, env); }
    catch (err) { read[ch] = null; notes.push('YouTube could not be read (' + String(err && err.message || 'no answer').slice(0, 80) + '), so these are the streams last known to the app and may have moved.'); }
  }));
  for (const ch in read) if (read[ch] && read[ch].kept) notes.push('YouTube could not be read just now; the streams are as of ' + Math.max(1, Math.round((Date.now() - read[ch].at) / 60000)) + ' minutes ago.');
  for (const ch in read) if (read[ch] && read[ch].apiErr && near.some((x) => x.c.ch === ch)) notes.push(LIVE_CHANNELS[ch].name + '\u2019s full list of live streams could not be read (' + read[ch].apiErr + '), so cameras past the first page of its Live tab are unconfirmed.');
  const cams = near.map(({ c }) => {
    const R = own[c.key] ? { at: own[c.key].at, whole: true } : read[c.ch], C = LIVE_CHANNELS[c.ch], s = own[c.key] || (R ? liveFind(R.streams, c) : null);
    if (s) liveMem['seen:' + c.key] = s.vid;
    const unlisted = !!R && !s && R.whole === false;   // not on the first page of a longer list: neither live nor off the air is known
    return { id: c.key, title: c.title || c.venue + ' ' + C.kind, venue: c.venue, town: c.town + ', ' + c.st, lat: c.lat, lon: c.lon,
             vid: s ? s.vid : liveMem['seen:' + c.key] || c.vid, live: s ? true : R && !unlisted ? false : null, unlisted, stream: s ? s.title : '',
             checked: R ? new Date(R.at).toISOString() : null, channel: C.name, channelUrl: C.url + '/streams', about: C.about };
  });
  /* v3.105.0: streams live on a channel carried here that match no camera on the list (a new camera, or one with no single place):
     the app shows them as links under the cameras, so a channel's new camera is never silently missing. A new stream tops its
     channel's Live tab, so it is on the page read here; one past the first page is not seen until it is added to LIVECAMS.
     v3.106.0: only for channels that cover one area (also: true). A network's other streams (EarthCam's 16 worldwide, Flightradar24's
     other airports) were listed under Milwaukee's cameras in v3.105.0. */
  const unmatched = [];
  for (const ch in read) if (read[ch] && LIVE_CHANNELS[ch].also) for (const x of read[ch].streams) if (x.live && !/\breplay\b/i.test(x.title) && !LIVECAMS.some((c) => c.ch === ch && (livePick([x], c) || x.vid === (liveMem['seen:' + c.key] || c.vid)))) {
    if (unmatched.length < 40 && !unmatched.some((u) => u.vid === x.vid)) unmatched.push({ ch, vid: x.vid, title: String(x.title).slice(0, 160), channel: LIVE_CHANNELS[ch].name, channelUrl: LIVE_CHANNELS[ch].url + '/streams' });
  }
  return json(Object.assign({}, head, { total: cams.length, cams, notes: [...new Set(notes)], unmatched }), 200, NS);
}

/* ---- AviationWX.org airport weathercams (v3.107.0) ----
   Its free public API (no key) lists every camera with its latest frame's address in one call. The JSON has no CORS header, so the
   app reads it here; the images themselves are loaded by the viewer straight from api.aviationwx.org (they carry CORS and are public).
   Anonymous use is 50 requests a minute and 2,000 a day per IP, shared by everything leaving the same address, so the list is read at
   most once in ten minutes and kept, and the last good list is served when AviationWX does not answer. Attribution is required:
   "Weather data from AviationWX.org". */
const AVWX_KEEP_MS = 10 * 60000;
let avwxMem = null;   // { at, cams }
function avwxTrim(j) {
  const out = [], img = (u) => { try { const x = new URL(String(u || '')); return x.protocol === 'https:' && x.hostname === 'api.aviationwx.org' ? x.href : ''; } catch { return ''; } };
  for (const a of (j && Array.isArray(j.airports) ? j.airports : [])) {
    if (!a || a.maintenance || !Number.isFinite(+a.lat) || !Number.isFinite(+a.lon)) continue;
    const ident = String(a.faa || a.icao || a.id || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8), name = String(a.name || ident).slice(0, 80);
    let page = ''; try { const u = new URL(String(a.url || '')); if (u.protocol === 'https:' && /(^|\.)aviationwx\.org$/.test(u.hostname)) page = u.href; } catch { /* none */ }
    for (const w of (Array.isArray(a.webcams) ? a.webcams : [])) {
      const v = (w.images || []).find((i) => i && String(i.variant) === '720' && i.format === 'jpg'), u = img(v && v.url) || img(w.image_url);
      if (!u) continue;
      const dir = String(w.name || '').replace(new RegExp('^' + ident + '\\s*-\\s*', 'i'), '').slice(0, 60);
      out.push({ id: String(a.id || ident).toLowerCase().replace(/[^a-z0-9]/g, '') + '-' + (Number(w.index) || 0), airport: name, ident, lat: +a.lat, lon: +a.lon, dir, img: u, page,
                 heading: Number.isFinite(Number(w.approximate_heading)) && w.approximate_heading !== null ? Number(w.approximate_heading) : null,
                 operator: String(w.operator || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 20), at: String(w.captured_at_iso || '').slice(0, 30) });
    }
  }
  return out;
}
async function avwxcams(request, env, ctx) {
  const NS = { 'Cache-Control': 'no-store' };
  if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405, NS);
  if (!isSameOriginRead(request)) return json({ error: 'This route only answers the app itself.' }, 401, NS);
  if (!(await unlocked(request, env))) return json({ error: 'Locked. Enter the access code in Settings.' }, 401, NS);
  const now = Date.now();
  if (avwxMem && now - avwxMem.at < AVWX_KEEP_MS) return json({ at: new Date(avwxMem.at).toISOString(), cams: avwxMem.cams, attribution: 'Weather data from AviationWX.org' }, 200, NS);
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null, cacheKey = new Request('https://nws-terminal.internal/avwxcams');
  const hit = cache ? await cache.match(cacheKey) : null;
  if (hit) { try { const at = Number(hit.headers.get('X-Fetched-At')) || 0, cams = await hit.json(); if (Array.isArray(cams) && now - at < AVWX_KEEP_MS) { avwxMem = { at, cams }; return json({ at: new Date(at).toISOString(), cams, attribution: 'Weather data from AviationWX.org' }, 200, NS); } } catch { /* read it fresh */ } }
  let cams;
  try {
    const res = await fetch('https://api.aviationwx.org/v1/weathercam/bulk', { headers: { Accept: 'application/json', 'User-Agent': UA }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
    if (!res.ok) throw new Error('AviationWX answered ' + res.status);
    cams = avwxTrim(await res.json());
    if (!cams.length) throw new Error('AviationWX listed no cameras');
  } catch (err) {
    if (avwxMem) return json({ at: new Date(avwxMem.at).toISOString(), cams: avwxMem.cams, kept: true, attribution: 'Weather data from AviationWX.org' }, 200, NS);
    return json({ error: 'AviationWX airport cameras are unavailable (' + String(err && err.message || 'no answer').slice(0, 60) + ').' }, 502, NS);
  }
  avwxMem = { at: now, cams };
  if (cache && ctx && ctx.waitUntil) ctx.waitUntil(cache.put(cacheKey, new Response(JSON.stringify(cams), { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=600', 'X-Fetched-At': String(now) } })));
  return json({ at: new Date(now).toISOString(), cams, attribution: 'Weather data from AviationWX.org' }, 200, NS);
}

/* ---- GOES-19's 1-minute mesoscale sectors (v3.141.0) ----
   GOES-19 scans two squares about 1,000 km across (mesoscale sectors 1 and 2) once a minute, placed by NOAA where the
   weather is: storms, hurricanes, fires. NOAA/NESDIS STAR posts pictures of each by scan time. This route says, for each
   sector, where it is now and which pictures there are; the app redraws them into its maps as it does STAR's others.
   - Where: the sector's centre, from the newest file of the scans themselves (NOAA's GOES-19 archive on AWS, product
     ABI-L2-CMIPM, band 13). Only the file's first 96 KB are read: they hold the attributes geospatial_lat_center and
     geospatial_lon_center (HDF5 attribute messages, found by name). Taken to the satellite's scan angles, that centre is
     the sector's own (x_image, y_image), checked against the file's grid on both sectors; the app snaps it to the 2 km grid.
   - Which pictures: STAR's folder of the sector's true colour, the same scan times for every product. STAR names each by
     scan time and the sector's place, truncated to whole degrees (38N-75W). The folder runs ten days, 7 or 8 MB of listing,
     and STAR does not answer part of it, so it is streamed and only its last 256 KB kept and read: the last two hours.
   Kept 55 seconds in this isolate and at this edge, so STAR is asked about once a minute an edge, whoever is looking. */
const MESO_KEEP_MS = 55000, MESO_MAX = 125, GOES_S3 = 'https://noaa-goes19.s3.amazonaws.com/';
let mesoMem = null;   // { at, body }
function h5Float(b, name) {   // the value of a scalar float attribute in an HDF5 header, or null
  const n = new TextEncoder().encode(name), L = n.length;
  outer: for (let i = 9; i + L < b.length; i++) {
    for (let k = 0; k < L; k++) if (b[i + k] !== n[k]) continue outer;
    if (b[i + L] !== 0) continue;   // the name is stored with its closing null
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let nameSz, dtSz, dsSz, at;
    if (b[i - 9] === 3 && dv.getUint16(i - 7, true) === L + 1) {   // attribute message version 3: no padding
      dtSz = dv.getUint16(i - 5, true); dsSz = dv.getUint16(i - 3, true); at = i + L + 1;
    } else if (b[i - 8] === 1 && dv.getUint16(i - 6, true) === L + 1) {   // version 1: each part padded to 8 bytes
      const pad = (x) => (x + 7) & ~7; nameSz = pad(L + 1); dtSz = pad(dv.getUint16(i - 4, true)); dsSz = pad(dv.getUint16(i - 2, true)); at = i + nameSz;
    } else continue;
    if ((b[at] & 0x0f) !== 1) continue;   // not a floating-point datatype
    const size = dv.getUint32(at + 4, true), d = at + dtSz + dsSz;
    if (d + size > b.length) return null;
    const v = size === 4 ? dv.getFloat32(d, true) : size === 8 ? dv.getFloat64(d, true) : NaN;
    return Number.isFinite(v) ? v : null;
  }
  return null;
}
async function mesoWhere(sec, now) {   // -> { lat, lon, scan } for sector 1 or 2, from its newest band-13 file
  let key = null;
  for (const back of [0, 3600000]) {
    const d = new Date(now - back), y = d.getUTCFullYear(), doy = Math.floor((Date.UTC(y, d.getUTCMonth(), d.getUTCDate()) - Date.UTC(y, 0, 1)) / 864e5) + 1;
    const dir = 'ABI-L2-CMIPM/' + y + '/' + String(doy).padStart(3, '0') + '/' + String(d.getUTCHours()).padStart(2, '0') + '/';
    for (const mode of ['M6', 'M3', 'M4']) {
      const r = await fetch(GOES_S3 + '?list-type=2&prefix=' + encodeURIComponent(dir + 'OR_ABI-L2-CMIPM' + sec + '-' + mode + 'C13_G19_'), { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
      if (!r.ok) throw new Error('the GOES archive answered ' + r.status);
      const keys = [...(await r.text()).matchAll(/<Key>([^<]+\.nc)<\/Key>/g)].map((m) => m[1]);
      if (keys.length) { key = keys.sort().pop(); break; }
    }
    if (key) break;
  }
  if (!key) return null;
  const r = await fetch(GOES_S3 + key, { headers: { 'User-Agent': UA, Range: 'bytes=0-98303' }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  if (!r.ok) throw new Error('the GOES archive answered ' + r.status);
  const b = new Uint8Array(await r.arrayBuffer()), lat = h5Float(b, 'geospatial_lat_center'), lon = h5Float(b, 'geospatial_lon_center');
  if (lat == null || lon == null || Math.abs(lat) > 81 || Math.abs(lon) > 180) throw new Error('no centre in the newest scan');
  const s = /_s(\d{4})(\d{3})(\d\d)(\d\d)(\d\d)/.exec(key), scan = s ? Date.UTC(+s[1], 0, +s[2], +s[3], +s[4], +s[5]) : null;
  return { lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5, scan };
}
async function mesoFrames(sec) {   // -> [[13-digit scan time, place tag], ...], oldest first, the last two hours at most
  const r = await fetch('https://cdn.star.nesdis.noaa.gov/GOES19/ABI/MESO/M' + sec + '/GEOCOLOR/', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  if (!r.ok || !r.body) throw new Error('STAR answered ' + r.status);
  const rd = r.body.getReader(), keep = []; let kept = 0;
  for (;;) {   // the chunks are only held, not copied, until the end: the listing's tail is all that is read
    const { done, value } = await rd.read(); if (done) break;
    keep.push(value); kept += value.length;
    while (keep.length > 1 && kept - keep[0].length >= 262144) kept -= keep.shift().length;
  }
  const buf = new Uint8Array(kept); let o = 0; for (const c of keep) { buf.set(c, o); o += c.length; }
  const seen = new Set(), out = [];
  for (const m of new TextDecoder().decode(buf).matchAll(/href="(\d{13})_GOES19-ABI-MESO-GEOCOLOR-(\d{1,2}[NS]-\d{1,3}[EW])-1000x1000\.jpg"/g)) if (!seen.has(m[1])) { seen.add(m[1]); out.push([m[1], m[2]]); }
  out.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return out.slice(-MESO_MAX);
}
async function mesoBody(now) {
  const one = async (sec) => {
    const [w, f] = await Promise.allSettled([mesoWhere(sec, now), mesoFrames(sec)]);
    const out = { id: 'M' + sec };
    if (w.status === 'fulfilled' && w.value) Object.assign(out, w.value); else out.whereErr = w.status === 'rejected' ? String(w.reason && w.reason.message || 'no answer').slice(0, 80) : 'no recent scans';
    if (f.status === 'fulfilled') out.frames = f.value; else out.framesErr = String(f.reason && f.reason.message || 'no answer').slice(0, 80);
    return out;
  };
  return { at: new Date(now).toISOString(), sectors: await Promise.all([one(1), one(2)]), attribution: 'GOES-19 imagery: NOAA/NESDIS STAR. Sector places: NOAA GOES-19 on AWS.' };
}
async function meso(request, env, ctx) {
  const NS = { 'Cache-Control': 'no-store' };
  if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405, NS);
  if (!isSameOriginRead(request)) return json({ error: 'This route only answers the app itself.' }, 401, NS);
  const now = Date.now();
  if (mesoMem && now - mesoMem.at < MESO_KEEP_MS) return json(mesoMem.body, 200, NS);
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null, cacheKey = new Request('https://nws-terminal.internal/meso');
  const hit = cache ? await cache.match(cacheKey) : null;
  if (hit) { try { const at = Number(hit.headers.get('X-Fetched-At')) || 0, body = await hit.json(); if (body && Array.isArray(body.sectors) && now - at < MESO_KEEP_MS) { mesoMem = { at, body }; return json(body, 200, NS); } } catch { /* fetch afresh */ } }
  const body = await mesoBody(now);
  const usable = body.sectors.some((s) => s.lat != null && s.frames && s.frames.length);
  if (!usable) {
    if (mesoMem) return json(Object.assign({}, mesoMem.body, { kept: true }), 200, NS);
    return json({ error: 'The 1-minute satellite sectors are unavailable (' + body.sectors.map((s) => s.id + ': ' + (s.whereErr || s.framesErr || 'no pictures')).join('; ') + ').' }, 502, NS);
  }
  mesoMem = { at: now, body };
  if (cache && ctx && ctx.waitUntil) ctx.waitUntil(cache.put(cacheKey, new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=60', 'X-Fetched-At': String(now) } })));
  return json(body, 200, NS);
}

/* ---- Wisconsin 511 winter road conditions (v3.71.0) ----
   The same developer API and key as the cameras. It hands back every reported segment in the state, each with WisDOT's
   condition (Normal, Partially Covered, Completely Covered, Travel Not Advised, No Report) and its geometry as an encoded
   polyline. Read at most once in ten minutes (the API allows ten calls a minute, shared with the cameras), decoded and
   thinned here, and kept; each request is then answered with the segments that reach a box around the point. */
let wrMem = null;   // { at, list }
function polyDecode(s) {
  const out = []; let i = 0, lat = 0, lon = 0;
  while (i < s.length) {
    let b, sh = 0, r = 0; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32 && i < s.length); lat += r & 1 ? ~(r >> 1) : r >> 1;
    sh = 0; r = 0; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32 && i < s.length); lon += r & 1 ? ~(r >> 1) : r >> 1;
    out.push([lat / 1e5, lon / 1e5]);
  }
  return out;
}
function wrTrim(raw) {
  const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.WinterRoads) ? raw.WinterRoads : raw && typeof raw === 'object' ? [raw] : [], out = [];
  for (const c of list) {
    if (!c || typeof c !== 'object') continue;
    let cond = String(c['Overall Condition'] || c.Condition || c['Primary Condition'] || c.PrimaryCondition || c['Primary-Condition'] || c['Overall Status'] || c.OverallStatus || c.RoadCondition || c.SurfaceCondition || '').trim();
    if (!cond) for (const k of Object.keys(c)) if (/condition|status/i.test(k) && typeof c[k] === 'string' && c[k].trim()) { cond = c[k].trim(); break; }   // whatever this feed calls it
    cond = cond.slice(0, 40);
    const enc = [].concat(c.Polyline || c.EncodedPolyline || []).filter((x) => typeof x === 'string' && x.length > 3);
    const lines = [], b = [180, 90, -180, -90];
    for (const e of enc) {
      let pts; try { pts = polyDecode(e); } catch { continue; }
      const keep = [], rd = (p) => [Math.round(p[0] * 1e4) / 1e4, Math.round(p[1] * 1e4) / 1e4]; let last = null, li = -1;
      pts.forEach((p, k) => { if (!(Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180)) return; if (last && Math.abs(p[0] - last[0]) < 0.002 && Math.abs(p[1] - last[1]) < 0.002) return; keep.push(rd(p)); last = p; li = k; });
      if (li >= 0 && li < pts.length - 1) keep.push(rd(pts[pts.length - 1]));   // the segment still ends where it ends
      if (keep.length < 2) continue;
      for (const p of keep) { b[0] = Math.min(b[0], p[1]); b[1] = Math.min(b[1], p[0]); b[2] = Math.max(b[2], p[1]); b[3] = Math.max(b[3], p[0]); }
      lines.push(keep);
    }
    if (!lines.length) continue;
    out.push({ c: cond, road: String(c.RoadwayName || c.Roadway || '').trim().slice(0, 60), loc: String(c.LocationDescription || c.Location || '').trim().slice(0, 140),
               area: String(c.AreaName || '').trim().slice(0, 40), sf: typeof c.RoadSurface === 'string' ? c.RoadSurface.trim().slice(0, 60) : '', t: Number(c.LastUpdated) || 0, lines, b });
  }
  return out;
}
async function wrList(env, ctx) {
  const now = Date.now();
  if (wrMem && now - wrMem.at < WI_KEEP_MS) return wrMem.list;
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null, cacheKey = new Request(WI511 + '/api/v2/get/winterroads?format=json');   // the key is left out of what is stored
  const hit = cache ? await cache.match(cacheKey) : null;
  if (hit) { try { const list = await hit.json(); if (Array.isArray(list)) { wrMem = { at: Number(hit.headers.get('X-Fetched-At')) || now, list }; return list; } } catch { /* read it again below */ } }
  const stop = (status, why) => { const e = new Error(why); e.status = status; return e; };   // never carries the address, which holds the key
  const ask = (p) => fetch(WI511 + p + '?key=' + encodeURIComponent(env.WI511_KEY) + '&format=json', { headers: { Accept: 'application/json', 'User-Agent': UA }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  let res;
  try { res = await ask('/api/v2/get/winterroads'); if (res.status === 404) res = await ask('/api/getwinterroadconditions'); }   // the newer address, then the documented older one
  catch (err) { if (wrMem) return wrMem.list; throw stop(err && err.name === 'TimeoutError' ? 504 : 502, 'no answer'); }
  if (!res.ok) { if (wrMem && res.status !== 401 && res.status !== 403) return wrMem.list; throw stop(res.status, 'refused'); }
  let raw = null; try { raw = await res.json(); } catch { raw = null; }
  if (!raw) { if (wrMem) return wrMem.list; throw stop(502, 'no list'); }
  const list = wrTrim(raw), first = Array.isArray(raw) ? raw[0] : raw;
  list.fields = first && typeof first === 'object' ? Object.keys(first).slice(0, 30) : [];   // field names only, to tell an empty report from a renamed field
  wrMem = { at: now, list, fields: list.fields };
  if (cache && ctx && ctx.waitUntil) ctx.waitUntil(cache.put(cacheKey, new Response(JSON.stringify(list), { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=600', 'X-Fetched-At': String(now) } })));
  return list;
}
async function wiroads(request, env, ctx) {
  const NS = { 'Cache-Control': 'no-store' };
  if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405, NS);
  if (!env.WI511_KEY) return json({ error: 'No Wisconsin 511 key on the server. Add the WI511_KEY secret in Cloudflare.' }, 401, NS);
  if (!isSameOriginRead(request)) return json({ error: 'This route only answers the app itself.' }, 401, NS);
  if (!(await unlocked(request, env))) return json({ error: 'Locked. Enter the access code in Settings.' }, 401, NS);
  const u = new URL(request.url), q = ['w', 's', 'e', 'n'].map((k) => Number(u.searchParams.get(k)));
  if (q.some((x) => !Number.isFinite(x)) || q[0] >= q[2] || q[1] >= q[3] || q[2] - q[0] > 12 || q[3] - q[1] > 8) return json({ error: 'w, s, e and n (a box up to 12 by 8 degrees) required' }, 400, NS);
  if (q[2] < -93.0 || q[0] > -86.6 || q[3] < 42.4 || q[1] > 47.4) return json({ total: 0, segs: [], at: 0 }, 200, NS);   // the box does not reach Wisconsin
  let list;
  try { list = await wrList(env, ctx); }
  catch (err) {
    const s = err && err.status;
    if (s === 401 || s === 403) return json({ error: 'Wisconsin 511 did not accept the key in WI511_KEY.' }, 401, NS);
    if (s === 429) return json({ error: 'Wisconsin 511 allows ten requests a minute and that was reached. Try again shortly.' }, 429, NS);
    if (s === 504) return json({ error: 'Wisconsin 511 did not answer in time.' }, 504, NS);
    return json({ error: 'Wisconsin 511 road conditions are unavailable' + (s ? ' (' + s + ').' : '.') }, 502, NS);
  }
  const segs = list.filter((x) => !(x.b[2] < q[0] || x.b[0] > q[2] || x.b[3] < q[1] || x.b[1] > q[3]));
  return json({ total: segs.length, segs, at: wrMem ? wrMem.at : 0, fields: wrMem && wrMem.fields ? wrMem.fields : undefined }, 200, NS);
}

/* ════ Wisconet (v3.192.0) ════
   The Wisconsin Environmental Mesonet, run by UW-Madison: about 80 research stations, every 5 minutes, with soil temperature and
   moisture under grass at five depths. Keyless and open, so nothing here is secret; the Worker reads it once for everyone and keeps it
   five minutes, so the app never sends each viewer to UW's server. Its API's traps, found 2026-12-02 and why this code reads as it does:
   one call to /api/v2/stations/map gives every station, but only when every field asked for is a 5-minute one (a 60-minute field in the
   list silently drops the 5-minute ones); a calculated field (dew point) can be null on the newest record, with the previous value
   alongside; every value carries quality flag "Z" (no QC), so values are range-checked here; test stations carry TEST in their id. */
const WISCONET = 'https://api.wisconet.wisc.edu/api/v2/stations/map';
const WN_F = { t: '5min_air_temp_f_avg', td: '5min_dew_point_f_avg', rh: '5min_relative_humidity_pct_avg', w: '5min_wind_speed_mph_avg', dir: '5min_wind_dir_deg_avg',
  g: '5min_wind_gust_mph_max', sol: '5min_solar_radiation_wm2_avg', s5: '5min_soil_temp_5cm_f_avg', s10: '5min_soil_temp_10cm_f_avg', s20: '5min_soil_temp_20cm_f_avg',
  s50: '5min_soil_temp_50cm_f_avg', m5: '5min_soil_moisture_5cm_m3m-3_avg', m10: '5min_soil_moisture_10cm_m3m-3_avg' };
const WN_RANGE = { t: [-60, 120], td: [-80, 90], rh: [0, 100.5], w: [0, 150], dir: [0, 360], g: [0, 200], sol: [-5, 1400], s5: [-40, 110], s10: [-40, 110], s20: [-40, 110], s50: [-40, 110], m5: [0, 0.65], m10: [0, 0.65] };
const WN_KEEP_MS = 5 * 60000;
let wnMem = null;
function wnTrim(raw, now) {
  const out = [];
  for (const f of (raw && raw.features) || []) {
    const p = f && f.properties || {}, c = f && f.geometry && f.geometry.coordinates || [];
    const id = String(p.station_id || '');
    if (!/^[A-Z0-9]{3,8}$/.test(id) || /TEST/.test(id) || !Number.isFinite(+c[0]) || !Number.isFinite(+c[1])) continue;
    const s = { id, name: String(p.station_name || id).slice(0, 40), county: String(p.county || '').replace(/ County$/, '').slice(0, 30), lat: +(+c[1]).toFixed(4), lon: +(+c[0]).toFixed(4), at: 0 };
    for (const k of Object.keys(WN_F)) {
      const o = ((p[WN_F[k]] || {}).observations || [])[0] || {};
      let v = o.value, t = o.timestamp;
      if (v == null && k === 'td' && o.precedingValue != null) { v = o.precedingValue; t = o.precedingTime; }   // calculated: one record behind
      v = typeof v === 'number' && Number.isFinite(v) && v >= WN_RANGE[k][0] && v <= WN_RANGE[k][1] ? v : null;
      s[k] = v == null ? null : +v.toFixed(k[0] === 'm' ? 3 : 1);
      const ms = t ? Date.parse(t) : NaN; if (Number.isFinite(ms) && ms > s.at) s.at = ms;
    }
    if (s.td != null && s.t != null && s.td > s.t + 0.5) s.td = null;   // a dew point above the air temperature is a sensor fault
    if (!s.at || now - s.at > 3 * 3600000) continue;                    // nothing in three hours: the station is down
    out.push(s);
  }
  return out;
}
async function wnList(ctx) {
  const now = Date.now();
  if (wnMem && now - wnMem.at < WN_KEEP_MS) return wnMem;
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null, cacheKey = new Request('https://cache.nws-terminal/wisconet/v1');
  const hit = cache ? await cache.match(cacheKey) : null;
  if (hit) { try { const j = await hit.json(); if (j && Array.isArray(j.list) && now - j.at < WN_KEEP_MS) { wnMem = j; return j; } } catch { /* read it again below */ } }
  const q = '?fieldlist=' + encodeURIComponent(Object.values(WN_F).join(','));
  let res;
  try { res = await fetch(WISCONET + q, { headers: { Accept: 'application/json', 'User-Agent': UA }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) }); }
  catch (err) { if (wnMem) return wnMem; const e = new Error(err && err.name === 'TimeoutError' ? 'Wisconet did not answer in time.' : 'Wisconet did not answer.'); e.status = 504; throw e; }
  if (!res.ok) { if (wnMem) return wnMem; const e = new Error('Wisconet answered ' + res.status + '.'); e.status = 502; throw e; }
  let raw = null; try { raw = await res.json(); } catch { raw = null; }
  const list = wnTrim(raw, now);
  if (!list.length) { if (wnMem) return wnMem; const e = new Error('Wisconet sent no current station reports.'); e.status = 502; throw e; }
  wnMem = { at: now, list };
  if (cache && ctx && ctx.waitUntil) ctx.waitUntil(cache.put(cacheKey, new Response(JSON.stringify(wnMem), { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300' } })));
  return wnMem;
}
async function wisconet(request, ctx) {
  const NS = { 'Cache-Control': 'no-store' };
  if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405, NS);
  try { const r = await wnList(ctx); return json({ at: r.at, total: r.list.length, list: r.list, src: 'Wisconet, UW-Madison' }, 200, NS); }
  catch (err) { return json({ error: err && err.message || 'Wisconet is unavailable.' }, err && err.status || 502, NS); }
}

const WINDY_API = 'https://api.windy.com';
const httpsOnly = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(u) ? u : '');
function windyOnly(u) {
  u = httpsOnly(u);
  if (!u) return '';
  try { const h = new URL(u).hostname; return h === 'windy.com' || h.endsWith('.windy.com') ? u : ''; } catch { return ''; }
}

/* Webcams near a point. The response is trimmed to the fields the app uses.
   Never cached: free-tier image URLs carry a token that expires after 10
   minutes, so a cached list would hand out dead images. */
async function cams(request, env) {
  if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405);
  const u = new URL(request.url);
  const lat = Number(u.searchParams.get('lat'));
  const lon = Number(u.searchParams.get('lon'));
  if (!u.searchParams.get('lat') || !u.searchParams.get('lon') ||
      !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return json({ error: 'lat/lon required' }, 400);
  }
  const r = Math.min(250, Math.max(1, Math.round(Number(u.searchParams.get('r')) || 50)));        // km, API max 250
  const limit = Math.min(50, Math.max(1, Math.round(Number(u.searchParams.get('limit')) || 24))); // API max 50

  let key = request.headers.get('X-Windy-Key');
  if (!key && env.WINDY_WEBCAMS_KEY) {
    // The stored key only serves this app's own pages.
    if (!isSameOriginRead(request)) return json({ error: 'No Windy Webcams key supplied' }, 401);
    if (!(await unlocked(request, env))) return json({ error: 'Locked. Enter the access code in Settings.' }, 401);
    key = env.WINDY_WEBCAMS_KEY;
  }
  if (!key) return json({ error: 'No Windy Webcams API key. Add one in Settings & keys.' }, 401);
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(key)) return json({ error: 'That does not look like a Windy API key.' }, 401);

  const noStore = { 'Cache-Control': 'no-store' };
  const page = async (radius, offset) => {
    const res = await fetch(`${WINDY_API}/webcams/api/v3/webcams?nearby=${lat.toFixed(4)},${lon.toFixed(4)},${radius}` +
      `&limit=50&offset=${offset}&include=images,location,player,urls&lang=en`, {
      headers: { 'x-windy-api-key': key, Accept: 'application/json', 'User-Agent': UA },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!res.ok) { const e = new Error('upstream'); e.status = res.status; throw e; }
    const d = await res.json();
    return { total: Number(d.total) || 0, list: Array.isArray(d.webcams) ? d.webcams : [] };
  };
  /* Windy does not return `nearby` results nearest-first, and one page holds
     50. A wide radius over a metro area would therefore hand back an arbitrary
     50 and miss the closest cameras. So: widen in steps until a ring holds
     enough cameras, read that whole ring (up to 200), and sort it here. */
  const MAX_PAGES = 4;
  const rings = [10, 25, 50, 100].filter((x) => x < r).concat(r);
  let raw = [], total = 0, ring = r;
  try {
    for (const radius of rings) {
      const first = await page(radius, 0);
      ring = radius; total = first.total; raw = first.list;
      if (total >= limit || radius === r) {
        const offsets = [];
        for (let o = 50; o < total && offsets.length < MAX_PAGES - 1; o += 50) offsets.push(o);
        const rest = await Promise.all(offsets.map((o) => page(radius, o)));
        for (const p of rest) raw = raw.concat(p.list);
        break;
      }
    }
  } catch (err) {
    if (!err.status) throw err;
    if (err.status === 401 || err.status === 403) {
      return json({ error: 'Windy did not accept the Webcams API key. Check that it is a Webcams key (keys are per product) and was copied in full.' }, 401, noStore);
    }
    if (err.status === 429) return json({ error: 'Windy rate limit reached. Try again shortly.' }, 429, noStore);
    return json({ error: 'Windy Webcams API returned ' + err.status }, 502, noStore);
  }
  const rad = Math.PI / 180;
  const km = (la, lo) => {
    const a = Math.sin((la - lat) * rad / 2) ** 2 + Math.cos(lat * rad) * Math.cos(la * rad) * Math.sin((lo - lon) * rad / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(a));
  };
  const seen = new Set();
  const active = raw
    .filter((c) => c && c.status === 'active' && c.location && Number.isFinite(c.location.latitude) && Number.isFinite(c.location.longitude))
    .filter((c) => (seen.has(c.webcamId) ? false : seen.add(c.webcamId)))
    .map((c) => ({ c, d: km(c.location.latitude, c.location.longitude) }))
    .sort((a, b) => a.d - b.d);
  const webcams = active.slice(0, limit).map(({ c }) => {
      const cur = (c.images && c.images.current) || {};
      const day = (c.images && c.images.daylight) || {};
      const sz = (c.images && c.images.sizes) || {};
      const which = cur.preview ? 'preview' : cur.thumbnail ? 'thumbnail' : 'icon';
      const p = c.player || {};
      return {
        id: c.webcamId,
        title: String(c.title || '').slice(0, 160),
        lat: c.location.latitude, lon: c.location.longitude,
        city: c.location.city || '', region: c.location.region || '', country: c.location.country_code || '',
        updated: c.lastUpdatedOn || '',
        img: httpsOnly(cur[which]), day: httpsOnly(day[which] || day.preview || day.thumbnail),
        w: (sz[which] && sz[which].width) || 0, h: (sz[which] && sz[which].height) || 0,
        detail: windyOnly(c.urls && c.urls.detail),
        player: { live: windyOnly(p.live), day: windyOnly(p.day), month: windyOnly(p.month), year: windyOnly(p.year) },
      };
    });
  // more: cameras exist inside the asked radius beyond the nearest `limit` returned.
  return json({ radiusKm: r, searchedKm: ring, more: ring < r || active.length > webcams.length || total > raw.length, webcams }, 200, noStore);
}

/* v3.191.0: a day's record high and low at the nearest long-running station, from NOAA's archive through ACIS (Applied Climate Information
   System, no key). lat, lon, md=MM-DD.
   The station: the nearest within 25 miles that has reported this season and began by 1985, with 40 years of the date on file; the three
   nearest are tried in turn. ACIS's own joined records for the big cities (ThreadEx) are among them.
   The day: most small stations are read at 7 AM, and the high read then is the afternoon before's. ACIS gives the hour of each reading, so
   a high read from 1 AM to noon is filed under the day before, and the date's highs are taken from its own evening and midnight readings and
   the next morning's. A low read in the morning is that morning's, so lows stay where they are. */
const REC_MI = 25, REC_YEARS = 40;
async function acis(path, body) {
  const r = await fetch('https://data.rcc-acis.org/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': UA }, body: JSON.stringify(body), signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error('ACIS answered ' + r.status);
  const j = await r.json(); if (!j || j.error) throw new Error('ACIS: ' + String(j && j.error || 'no answer').slice(0, 80));
  return j;
}
function recBest(day, next, sign) {   // day, next: [[date, [value, hour]], ...] for the date and the date after; sign 1 for highs, -1 for lows (next is not used)
  const all = [];
  const num = (v) => { const n = parseFloat(v); return /^-?\d/.test(String(v)) && Number.isFinite(n) && n > -90 && n < 140 ? n : null; };
  for (const [d, c] of day) { const v = num(c && c[0]), h = +(c && c[1]); if (v != null && !(sign > 0 && h >= 1 && h <= 12)) all.push([v, +d.slice(0, 4)]); }
  if (sign > 0) for (const [d, c] of next) { const v = num(c && c[0]), h = +(c && c[1]); if (v != null && h >= 1 && h <= 12) all.push([v, +d.slice(0, 4)]); }
  if (!all.length) return null;
  const top = all.reduce((m, x) => (m == null || sign * x[0] > sign * m ? x[0] : m), null);
  return { v: Math.round(top), years: [...new Set(all.filter((x) => x[0] === top).map((x) => x[1]))].sort((a, b) => b - a).slice(0, 3), n: new Set(all.map((x) => x[1])).size };
}
async function records(request, ctx) {
  const u = new URL(request.url), lat = Number(u.searchParams.get('lat') || NaN), lon = Number(u.searchParams.get('lon') || NaN), md = u.searchParams.get('md') || '';
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 75 || Math.abs(lon) > 180 || !/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(md)) return json({ error: 'lat, lon and md=MM-DD required' }, 400);
  if (md === '02-29') return json({ error: 'No station record is kept here for 29 February.' }, 404, { 'Cache-Control': 'public, max-age=3600' });
  const la = lat.toFixed(2), lo = lon.toFixed(2), cache = caches.default, key = new Request(`https://cache.nws-terminal/records/v1/${la}/${lo}/${md}`), hit = await cache.match(key);
  if (hit) return hit;
  const dLa = REC_MI / 69, dLo = REC_MI / (69 * Math.max(0.2, Math.cos(lat * Math.PI / 180))), year = new Date().getUTCFullYear();
  const meta = await acis('StnMeta', { bbox: [lon - dLo, lat - dLa, lon + dLo, lat + dLa].map((x) => x.toFixed(3)).join(','), elems: 'maxt,mint', meta: 'name,sids,valid_daterange,ll' });
  const since = new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10);
  const long = (s) => s.sids && s.sids.length && (s.valid_daterange || []).length === 2 && s.valid_daterange.every((r) => r && r[0] && r[0] < '1985' && r[1] >= since);
  const near = (meta.meta || []).filter((s) => s.ll && (long(s) || s.sids.some((x) => / 5$/.test(x))))
    .map((s) => ({ s, mi: Math.hypot((s.ll[1] - lat) * 69, (s.ll[0] - lon) * 69 * Math.cos(lat * Math.PI / 180)) })).filter((x) => x.mi <= REC_MI).sort((a, b) => a.mi - b.mi);
  // a station in the town itself comes first; failing one within 3 miles, or when it is the city's own airport, the city's official joined record
  let list = near.filter((x) => long(x.s)).slice(0, 3);
  if (!list.length || list[0].mi > 3 || list[0].s.sids.some((q) => /^[KP][A-Z]{3} 5$/.test(q))) {
    const air = near.map((x) => ({ mi: x.mi, id: (x.s.sids.map((q) => /^([A-Z]{3}) 3$/.exec(q)).filter(Boolean)[0] || [])[1], icao: x.s.sids.some((q) => /^[KP][A-Z]{3} 5$/.test(q)) })).filter((x) => x.id && x.icao).slice(0, 6);
    if (air.length) {
      const t = await acis('StnMeta', { sids: air.map((x) => x.id + 'thr 9').join(','), elems: 'maxt,mint', meta: 'name,sids,valid_daterange' }).catch(() => null);
      const th = ((t && t.meta) || []).filter(long).map((s) => ({ s, thr: true, mi: (air.filter((x) => s.sids.some((q) => q.indexOf(x.id + 'thr') === 0))[0] || { mi: 99 }).mi })).filter((x) => x.mi <= REC_MI).sort((a, b) => a.mi - b.mi);
      list = th.slice(0, 1).concat(list).slice(0, 3);
    }
  }
  const nx = new Date(Date.UTC(2001, +md.slice(0, 2) - 1, +md.slice(3) + 1)).toISOString().slice(5, 10);
  for (const { s, mi, thr } of list) {
    const sid = s.sids[0], first = +s.valid_daterange[0][0].slice(0, 4), E = [{ name: 'maxt', interval: [1, 0, 0], add: 't' }, { name: 'mint', interval: [1, 0, 0], add: 't' }];
    const ask = (d) => acis('StnData', { sid, sdate: Math.max(1870, first) + '-' + d, edate: (year) + '-' + d, elems: E, meta: 'name' });
    const [a, b] = await Promise.all([ask(md), ask(nx)]);
    // this year's own reading of the date is not yet a record of it
    const past = (j, k) => (j.data || []).map((r) => [r[0], r[k]]).filter((r) => +r[0].slice(0, 4) < year);
    const high = recBest(past(a, 1), past(b, 1).map((r) => (md === '12-31' ? [String(+r[0].slice(0, 4) - 1) + r[0].slice(4), r[1]] : r)), 1), low = recBest(past(a, 2), [], -1);
    if (!high || !low || high.n < REC_YEARS || low.n < REC_YEARS) continue;
    const name = String(s.name || '').toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\b(Wwtp|Wfo|Ap|Ne|Nw|Se|Sw|Ssw|Sse|Nnw|Nne|Ene|Ese|Wnw|Wsw|[A-Z]{2}thr)\b/g, (c) => c.toUpperCase()).replace(/ AP$/, ' Airport');
    const out = json({ v: 1, station: name, sid, mi: Math.round(mi * 10) / 10, joined: !!thr, first, n: Math.min(high.n, low.n), md, high: { v: high.v, years: high.years }, low: { v: low.v, years: low.years }, source: 'NOAA station archive through RCC ACIS' }, 200, { 'Cache-Control': 'public, max-age=43200, s-maxage=86400' });
    ctx.waitUntil(cache.put(key, out.clone()));
    return out;
  }
  const none = json({ error: 'No station within ' + REC_MI + ' miles has ' + REC_YEARS + ' years of this date.' }, 404, { 'Cache-Control': 'public, max-age=86400' });
  ctx.waitUntil(cache.put(key, none.clone())); return none;
}

const NORMALS_TTL = 7 * 86400;
async function normals(request, ctx) {
  const u = new URL(request.url);
  const lat = Number(u.searchParams.get('lat'));
  const lon = Number(u.searchParams.get('lon'));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return json({ error: 'lat/lon required' }, 400);
  }
  const la = lat.toFixed(2), lo = lon.toFixed(2);
  const cacheKey = new Request(`https://cache.nws-terminal/normals/v2/${la}/${lo}`);
  const cache = caches.default;
  const hit = await cache.match(cacheKey);
  if (hit) return hit;
  const now = new Date();
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0)).toISOString().slice(0, 10);
  const src = 'https://archive-api.open-meteo.com/v1/archive?latitude=' + la + '&longitude=' + lo +
    '&start_date=1970-01-01&end_date=' + end +
    '&daily=temperature_2m_max,temperature_2m_min&temperature_unit=fahrenheit&timezone=auto';
  const r = await fetch(src, {
    headers: { 'User-Agent': UA },
    cf: { cacheTtl: NORMALS_TTL, cacheEverything: true },
    signal: AbortSignal.timeout(25000),
  });
  if (!r.ok) return json({ error: 'Archive API returned ' + r.status }, 502, { 'Cache-Control': 'no-store' });
  const d = await r.json();
  if (!d.daily || !d.daily.time) return json({ error: 'No archive data' }, 502, { 'Cache-Control': 'no-store' });
  const t = d.daily.time, hi = d.daily.temperature_2m_max, lw = d.daily.temperature_2m_min;
  const acc = {};
  let firstYear = 9999, lastYear = 0;
  for (let i = 0; i < t.length; i++) {
    const yr = +t[i].slice(0, 4), key = t[i].slice(5);
    const a = acc[key] || (acc[key] = { hs: 0, hn: 0, ls: 0, ln: 0, rh: null, rhy: 0, rl: null, rly: 0, n: 0 });
    const h = hi[i], l = lw[i];
    if (h == null && l == null) continue;
    a.n++;
    if (yr < firstYear) firstYear = yr;
    if (yr > lastYear) lastYear = yr;
    const inNormal = yr >= 1991 && yr <= 2020;
    if (h != null) {
      if (inNormal) { a.hs += h; a.hn++; }
      if (a.rh == null || h >= a.rh) { a.rh = h; a.rhy = yr; }
    }
    if (l != null) {
      if (inNormal) { a.ls += l; a.ln++; }
      if (a.rl == null || l <= a.rl) { a.rl = l; a.rly = yr; }
    }
  }
  const days = {};
  for (const k of Object.keys(acc)) {
    const a = acc[k];
    days[k] = [
      a.hn ? Math.round(a.hs / a.hn) : null,
      a.ln ? Math.round(a.ls / a.ln) : null,
      a.rh == null ? null : Math.round(a.rh), a.rhy,
      a.rl == null ? null : Math.round(a.rl), a.rly,
      a.n,
    ];
  }
  const out = json(
    { v: 2, lat: +la, lon: +lo, firstYear, lastYear, normals: '1991-2020', source: 'Open-Meteo ERA5 reanalysis',
      fields: ['avgHigh', 'avgLow', 'recHigh', 'recHighYr', 'recLow', 'recLowYr', 'years'], days },
    200,
    { 'Cache-Control': `public, max-age=86400, s-maxage=${NORMALS_TTL}` },
  );
  ctx.waitUntil(cache.put(cacheKey, out.clone()));
  return out;
}

/* Terminal TV's narrator (v3.166.0): the recordings for the home place, kept on this public repository's narration branch by the task that
   makes them (tools/narrate.cjs). voice.json lists them; each recording is named for a hash of its words, so it never changes. */
const VOICE_SRC = 'https://raw.githubusercontent.com/tallguy001/NWS-terminal/narration/';
async function voice(name, ctx) {
  const clip = /^[0-9a-f]{16}\.mp3$/.test(name);
  if (!clip && name !== 'voice.json') return json({ error: 'not found' }, 404);
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null, key = new Request('https://nws-terminal.internal/voice/' + name);
  const hit = cache ? await cache.match(key).catch(() => null) : null;
  if (hit) return hit;
  let r; try { r = await fetch(VOICE_SRC + name, { cf: { cacheTtl: 0 } }); } catch (e) { return json({ error: 'no answer' }, 502, { 'Cache-Control': 'no-store' }); }
  if (!r.ok) return json({ error: 'not recorded' }, r.status === 404 ? 404 : 502, { 'Cache-Control': 'no-store' });
  const out = new Response(await r.arrayBuffer(), { status: 200, headers: { 'Content-Type': clip ? 'audio/mpeg' : 'application/json; charset=utf-8', 'Cache-Control': clip ? 'public, max-age=86400' : 'public, max-age=120', 'X-Content-Type-Options': 'nosniff' } });
  if (cache && ctx && ctx.waitUntil) ctx.waitUntil(cache.put(key, out.clone()));
  return out;
}

function securityHeaders(res, url) {
  const pathname = url.pathname;
  const h = new Headers(res.headers);
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  h.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  h.set('Permissions-Policy', 'geolocation=(self), microphone=(), camera=(), payment=()');
  const isDoc = pathname === '/' || pathname.endsWith('.html');
  if (isDoc) h.set('Content-Security-Policy', CSP);
  if (res.ok && /\.(css|js)$/.test(pathname) && pathname !== '/sw.js' && url.searchParams.has('v')) {
    /* Versioned by query string from index.html: safe to keep for a year, but only when the version asked for is this one. For a few
       seconds of each release a new page can be answered by the old deployment, whose file would then be kept for a year under the
       new version's name (v3.171.1: seen on the day of v3.171.0, the new page with the old code). That answer is kept by no one. */
    h.set('Cache-Control', url.searchParams.get('v') === VERSION ? 'public, max-age=31536000, immutable' : 'no-store');
  } else if (isDoc || pathname === '/sw.js' || /\.(css|js|webmanifest)$/.test(pathname)) {
    h.set('Cache-Control', 'public, max-age=0, must-revalidate');
  } else if (res.ok && /\.(woff2?|png|svg|ico|webp)$/.test(pathname)) {   // webp: the terrain squares in /geo/relief/ (v3.90.0)
    h.set('Cache-Control', 'public, max-age=604800');
  }
  if (pathname === '/sw.js') h.set('Service-Worker-Allowed', '/');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

/* ---- app error log (v3.192.0) ----
   The page reports its own script errors (an uncaught exception, a promise nobody caught, app.js or app.css failing to load)
   to /api/err; /api/errors lists them, newest first, for Settings and for whoever maintains the app. Kept in the PUSH KV
   namespace under one key, 'errs': { day, w, list: [{ id, k, m, w, p, st, d, v, v0, n, first, last }] }, at most ERR_MAX rows.
   One row per error (kind + message + file); a repeat adds to its count. To stay far inside the free KV allowance a repeat
   seen within the hour is not written again, and no more than ERR_DAY_WRITES writes are made in a day.
   Nothing personal is kept: web addresses lose their query string and long decimals (coordinates) are blanked, here as well
   as in the page; the place on screen is never sent, only the section name. */
const ERR_MAX = 40, ERR_DAY_WRITES = 120, ERR_REPEAT_MS = 3600e3;
const errClean = (v, n) => String(v == null ? '' : v).replace(/(https?:\/\/[^\s)'"?#]+)[?#][^\s)'":]*/g, '$1').replace(/-?\d{1,3}\.\d{3,}/g, '#').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').slice(0, n);
async function errRoute(path, request, env) {
  const NS = { 'Cache-Control': 'no-store' };
  if (path === '/api/errors') {
    if (request.method === 'GET' || request.method === 'HEAD') {
      const no = await keyGuard(request, env); if (no) return no;   // the app's own pages only
      const e = env.PUSH ? ((await env.PUSH.get('errs', 'json')) || {}) : {};
      return json({ version: VERSION, store: !!env.PUSH, day: e.day || null, writes: e.w || 0, list: Array.isArray(e.list) ? e.list : [] }, 200, NS);
    }
    if (request.method === 'DELETE') {
      const bad = await keyGuard(request, env); if (bad) return bad;
      if (env.PUSH) {   // the day's write count carries on, so clearing cannot be used to get round the cap
        const e = (await env.PUSH.get('errs', 'json')) || {}, today = new Date().toISOString().slice(0, 10);
        await env.PUSH.put('errs', JSON.stringify({ day: today, w: (e.day === today ? (e.w || 0) : 0) + 1, list: [] }));
      }
      return json({ ok: true }, 200, NS);
    }
    return json({ error: 'GET or DELETE only' }, 405, NS);
  }
  if (request.method !== 'POST') return json({ error: 'POST only' }, 405, NS);
  const bad = await keyGuard(request, env); if (bad) return bad;
  const raw = await request.text(); if (raw.length > 12288) return json({ error: 'Too large' }, 413, NS);
  let b; try { b = JSON.parse(raw); } catch (e) { return json({ error: 'Bad JSON' }, 400, NS); }
  const v = String(b && b.v || ''); if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(v) || !Array.isArray(b.errs)) return json({ error: 'Bad report' }, 400, NS);
  const dev = /^(ipad|iphone|mac|windows|android|other)$/.test(b.d) ? b.d : 'other', app = b.a ? ' app' : '';
  const now = Date.now(), today = new Date(now).toISOString().slice(0, 10), inc = [];
  for (const x of b.errs.slice(0, 10)) {
    if (!x || typeof x !== 'object') continue;
    const k = /^(error|promise|load|caught)$/.test(x.k) ? x.k : 'error', m = errClean(x.m, 300).trim(); if (!m) continue;
    const w = errClean(x.w, 80).replace(/[^\w.:@-]/g, ''), file = w.split(':')[0];
    inc.push({ id: (await sha256hex(k + '|' + m + '|' + file)).slice(0, 12), k, m, w, p: errClean(x.p, 24).replace(/[^a-z0-9_-]/gi, ''), st: errClean(x.st, 700), n: Math.min(999, Math.max(1, Math.round(Number(x.n)) || 1)) });
  }
  if (!inc.length) return json({ ok: true, stored: 0 }, 200, NS);
  if (!env.PUSH) return json({ ok: true, stored: 0, why: 'storage' }, 200, NS);
  const e = (await env.PUSH.get('errs', 'json')) || {}; let list = Array.isArray(e.list) ? e.list : [], fresh = 0;
  const w = e.day === today ? (e.w || 0) : 0;
  for (const x of inc) {
    const was = list.find((r) => r.id === x.id);
    if (was) {
      if (was.v === v && now - Date.parse(was.last) < ERR_REPEAT_MS) continue;   // the same error again within the hour: not worth a write
      was.n = Math.min(99999, (was.n || 1) + x.n); was.last = new Date(now).toISOString(); was.v = v; was.w = x.w; was.p = x.p; was.d = dev + app; if (x.st) was.st = x.st; fresh++;
    } else { list.push(Object.assign(x, { d: dev + app, v, v0: v, first: new Date(now).toISOString(), last: new Date(now).toISOString() })); fresh++; }
  }
  if (!fresh) return json({ ok: true, stored: 0, why: 'repeat' }, 200, NS);
  if (w >= ERR_DAY_WRITES) return json({ ok: true, stored: 0, why: 'cap' }, 200, NS);
  list.sort((a, c) => Date.parse(c.last) - Date.parse(a.last)); list = list.slice(0, ERR_MAX);
  await env.PUSH.put('errs', JSON.stringify({ day: today, w: w + 1, list }));
  return json({ ok: true, stored: fresh }, 200, NS);
}

/* ---- push alerts (v3.83.0) ----
   Web Push to the installed app for the places a device chooses (home plus saved places): NWS warnings, watches and advisories,
   SPC Slight risk or higher at home on Day 1 or 2, and rain or snow starting within about 30 minutes (HRRR 15-minute steps,
   checked against MRMS radar). Needs one KV namespace bound as PUSH, and a timer that POSTs /push/tick every two minutes
   (a small cron Worker). Storage is kept to a few keys so the free KV allowance (1,000 writes a day) is never near:
     vapid  the server's signing key pair, made on first use (never leaves the server; the public half is the app's key)
     subs   every device: endpoint, its two keys, places, which alerts, time zone
     sent   what each device has been sent (alert ids, SPC level per day, last rain notice per place), written only on a send
     beat   when the timer last ran, written at most every 30 minutes
   v3.196.0: quiet hours, a device's own limits at home (gusts, wind chill, lightning), and "the forecast changed" at home. The last two read the
   Weather Service's forecast grid for the place once an hour, at the end of a run, when every warning has gone out.
   Pages Functions have no timer of their own, hence the cron Worker.
   v3.172.0: one run now lasts 80 seconds. After its checks it looks again every 20: at the storm-based warnings on the weather
   wire (IEM's list, one request for every place), and a minute in at the NWS feed once more. A tornado warning over a place is
   sent within 40 seconds of the wire having it, where it could wait the two minutes for the next run and the feed's own minute
   before that. A warning is known by its office, kind and number, so the feed's copy of one already sent is not sent again. */
const PUSH_LOOKS = [20, 40, 60, 80], PUSH_FEED_AT = 60, PUSH_FEED_MAX = 14;   // seconds into the run; the feed's second reading asks once per place, and a run may make only so many requests
const WIRE_EV = { TO: 'Tornado Warning', EW: 'Extreme Wind Warning', SV: 'Severe Thunderstorm Warning', FF: 'Flash Flood Warning', SQ: 'Snow Squall Warning', DS: 'Dust Storm Warning', MA: 'Special Marine Warning' };
function vtecKey(p) { const m = /\.([A-Z]{4})\.(TO|SV|FF|SQ|EW|DS|MA)\.W\.(\d{4})\./.exec(String((p && p.parameters && p.parameters.VTEC && p.parameters.VTEC[0]) || '')); return m ? m[1] + '.' + m[2] + '.' + m[3] : ''; }
function inShape(lo, la, g) {
  const polys = !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return polys.some((rs) => { let c = false; for (const r of rs) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > la) !== (r[j][1] > la) && lo < (r[j][0] - r[i][0]) * (la - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; });
}
/* The warnings the wire has issued in the last ten minutes, each in the shape the rest of this section reads */
async function wireNew(now) {
  const r = await fetch('https://mesonet.agron.iastate.edu/geojson/sbw.geojson', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return ((await r.json()).features || []).map((f) => {
    const q = f.properties || {}, m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)-([A-Z]{4})-/.exec(q.product_id || ''); if (!m || !WIRE_EV[q.phenomena] || q.significance !== 'W' || q.status !== 'NEW') return null;
    const sent = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]), end = Date.parse(q.expire_utc || q.expire || ''); if (now - sent > 600e3 || !(end > now)) return null;
    return { v: m[6] + '.' + q.phenomena + '.' + ('000' + q.eventid).slice(-4), pid: q.product_id, event: WIRE_EV[q.phenomena], end, g: f.geometry };
  }).filter(Boolean);
}
async function wireAlert(w) {   // with the office's own text, for the message's words and how strong it is
  let t = ''; try { const r = await fetch('https://mesonet.agron.iastate.edu/api/1/nwstext/' + encodeURIComponent(w.pid), { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(5000) }); if (r.ok) t = (await r.text()).replace(/\r/g, ''); } catch (e) { /* sent without it */ }
  const line = (re) => { const m = re.exec(t); return m ? [m[1].trim()] : undefined; };
  return { test: !!t && t.indexOf('/O.NEW.' + w.v.replace(/^(\w+)\.(\w+)\.(\d+)$/, '$1.$2.W.$3') + '.') < 0, properties: { event: w.event, ends: new Date(w.end).toISOString(), description: t, areaDesc: '', parameters: { tornadoDetection: line(/\nTORNADO\.\.\.([^\n]+)/), tornadoDamageThreat: line(/\nTORNADO DAMAGE THREAT\.\.\.([^\n]+)/),
    thunderstormDamageThreat: line(/\nTHUNDERSTORM DAMAGE THREAT\.\.\.([^\n]+)/), flashFloodDamageThreat: line(/\nFLASH FLOOD DAMAGE THREAT\.\.\.([^\n]+)/) } } };
}
const PUSH_HOSTS = /^(([a-z0-9-]+\.)*(googleapis\.com|google\.com)|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/;
const PUSH_MAX_SUBS = 40, PUSH_MAX_PLACES = 16, PUSH_RAIN_COOL = 3 * 3600e3;
const TE = new TextEncoder();
const b64u = (buf) => { const a = new Uint8Array(buf); let s = ''; for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = (s) => { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; const b = atob(s); const o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; };
const cat = (...a) => { const o = new Uint8Array(a.reduce((q, x) => q + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };

async function vapidKeys(env) {
  let v = await env.PUSH.get('vapid', 'json');
  if (v && v.pub && v.jwk) return v;
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  v = { pub: b64u(await crypto.subtle.exportKey('raw', kp.publicKey)), jwk: await crypto.subtle.exportKey('jwk', kp.privateKey), at: new Date().toISOString() };
  await env.PUSH.put('vapid', JSON.stringify(v));
  return v;
}
async function vapidAuth(v, endpoint, origin) {   // RFC 8292: a signed token the push service checks against the app's public key
  const enc = (o) => b64u(TE.encode(JSON.stringify(o)));
  const unsigned = enc({ typ: 'JWT', alg: 'ES256' }) + '.' + enc({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: origin });
  const key = await crypto.subtle.importKey('jwk', v.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, TE.encode(unsigned));
  return 'vapid t=' + unsigned + '.' + b64u(sig) + ', k=' + v.pub;
}
async function hkdf(salt, ikm, info, n) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, n * 8));
}
async function pushEncrypt(keys, text) {   // RFC 8291, aes128gcm: only the device can read the message, not the push service
  const ua = unb64u(keys.p256dh), auth = unb64u(keys.auth);
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, eph.privateKey, 256));
  const ikm = await hkdf(auth, secret, cat(TE.encode('WebPush: info\u0000'), ua, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, TE.encode('Content-Encoding: aes128gcm\u0000'), 16);
  const nonce = await hkdf(salt, ikm, TE.encode('Content-Encoding: nonce\u0000'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, cat(TE.encode(text), new Uint8Array([2]))));
  const head = new Uint8Array(21); head.set(salt, 0); new DataView(head.buffer).setUint32(16, 4096); head[20] = 65;
  return cat(head, asPub, ct);
}
async function pushSend(v, sub, msg, origin) {   // -> HTTP status from the push service
  const body = await pushEncrypt(sub.k, JSON.stringify(msg));
  const r = await fetch(sub.ep, { method: 'POST', body, signal: AbortSignal.timeout(10000),
    headers: { Authorization: await vapidAuth(v, sub.ep, origin), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(msg.ttl || 3600), Urgency: msg.urgent ? 'high' : 'normal' } });
  return r.status;
}
const pushId = async (ep) => (await sha256hex('push:' + ep)).slice(0, 20);
function pushClock(ms, tz, withDay) {
  const o = { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' };
  try { if (tz) o.timeZone = tz; if (withDay) o.weekday = 'short'; return new Date(ms).toLocaleString('en-US', o); }
  catch (e) { delete o.timeZone; return new Date(ms).toLocaleString('en-US', o); }
}
function sameDay(a, b, tz) { const f = (ms) => { try { return new Date(ms).toLocaleDateString('en-US', tz ? { timeZone: tz } : {}); } catch (e) { return new Date(ms).toDateString(); } }; return f(a) === f(b); }
async function cacheLock(name, seconds) {   // true when this call holds the lock (one run per window at this edge location)
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null; if (!cache) return true;
  const key = new Request('https://cache.nws-terminal/push-lock/' + name);
  if (await cache.match(key)) return false;
  await cache.put(key, new Response('1', { headers: { 'Cache-Control': 'public, max-age=' + seconds } }));
  return true;
}
async function cacheNote(name, seconds) { const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null; if (cache) await cache.put(new Request('https://cache.nws-terminal/push-note/' + name), new Response('1', { headers: { 'Cache-Control': 'public, max-age=' + seconds } })); }
async function cacheHas(name) { const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null; return !!(cache && await cache.match(new Request('https://cache.nws-terminal/push-note/' + name))); }
const placeKey = (p) => (+p.la).toFixed(2) + ',' + (+p.lo).toFixed(2);
const placeUrl = (origin, p, s) => origin + '/#loc=' + encodeURIComponent(p.n) + (s ? '&s=' + s : '');

/* ---- NWS alerts ---- */
function alertGroup(ev) { return /(Warning|Emergency)$/i.test(ev) ? 'warn' : /(Watch|Advisory)$/i.test(ev) ? 'watch' : null; }
function alertTag(p) {   // what an update must add to be sent again: tornado seen, a higher damage threat
  const x = (p && p.parameters) || {}, q = (k) => String((x[k] && x[k][0]) || '').toUpperCase();   // v3.172.0: they are in the alert's parameters; looked for beside them until now, so no raised warning was ever sent again
  return [q('tornadoDetection'), q('tornadoDamageThreat'), q('thunderstormDamageThreat'), q('flashFloodDamageThreat')].join('|');
}
const TAG_RANK = { '': 0, POSSIBLE: 1, 'RADAR INDICATED': 1, OBSERVED: 2, BASE: 1, CONSIDERABLE: 2, DESTRUCTIVE: 2, CATASTROPHIC: 3 };
function escalated(was, now) { const a = String(was || '').split('|'), b = now.split('|'); return b.some((x, i) => (TAG_RANK[x] || 0) > (TAG_RANK[a[i] || ''] || 0)); }
function alertText(a, tz, now) {
  const p = a.properties || {}, end = Date.parse(p.ends || p.expires || ''), t = alertTag(p).split('|');
  const lead = t[0] === 'OBSERVED' ? 'Tornado observed. ' : t[1] === 'CATASTROPHIC' ? 'Tornado emergency. ' : t[1] === 'CONSIDERABLE' ? 'Particularly dangerous situation. ' : t[2] === 'DESTRUCTIVE' ? 'Destructive winds or hail. ' : '';
  const until = isFinite(end) ? 'Until ' + pushClock(end, tz, !sameDay(end, now, tz)) + '. ' : '';
  const d = String(p.description || '');
  const m = d.match(/\*\s*(At \d{1,4} [AP]M [A-Z]{3,4},[\s\S]*?)(?:\n\s*\n|$)/) || d.match(/\*\s*WHAT\.\.\.([\s\S]*?)(?:\n\s*\n|\n\s*\*|$)/);
  let say = m ? m[1] : String((p.parameters && p.parameters.NWSheadline && p.parameters.NWSheadline[0]) || '');
  say = say.replace(/\s+/g, ' ').trim();
  if (say && say === say.toUpperCase()) say = say.charAt(0) + say.slice(1).toLowerCase();   // the all-capitals headline, as a sentence
  if (!say) say = String(p.areaDesc || '').slice(0, 160);
  if (say && !/[.!]$/.test(say)) say += '.';
  const all = lead + until + say; return all.length <= 300 ? all : all.slice(0, 297).replace(/\s+\S*$/, '') + '…';
}

/* ---- SPC Day 1 and 2 at a point (the categorical layers' own point query: a few hundred bytes) ---- */
const SPC_SVC = 'https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/SPC_wx_outlks/MapServer/';
const SPC_WORD = { 2: 'thunderstorms', 3: 'Marginal risk', 4: 'Slight risk', 5: 'Enhanced risk', 6: 'Moderate risk', 8: 'High risk' }, SPC_LEVEL = { 3: 1, 4: 2, 5: 3, 6: 4, 8: 5 };
async function spcAt(p, layer) {
  const u = SPC_SVC + layer + '/query?geometry=' + (+p.lo).toFixed(4) + ',' + (+p.la).toFixed(4) + '&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=dn,valid,expire,issue&returnGeometry=false&f=json';
  const r = await fetch(u, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  const j = await r.json(); if (!r.ok || j.error) throw new Error('SPC point query failed');
  let best = null; for (const f of j.features || []) { const a = f.attributes || {}; if (!best || +a.dn > +best.dn) best = a; }
  return best;   // null: outside every area
}
const spcDay = (a) => { const e = String(a.expire || ''); const d = new Date(Date.UTC(+e.slice(0, 4), +e.slice(4, 6) - 1, +e.slice(6, 8)) - 864e5); return d.toISOString().slice(0, 10); };   // the convective day the outlook covers
const spcMs = (s) => { s = String(s || ''); return Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12)); };

/* ---- rain or snow starting: HRRR 15-minute steps, with MRMS radar as the check that it has not already started ---- */
const PX_V = [['PRATE', 'surface', 'pr'], ['REFD', '1000 m above ground', 'd'], ['CSNOW', 'surface', 'sn'], ['CRAIN', 'surface', 'ra'], ['CFRZR', 'surface', 'fz'], ['CICEP', 'surface', 'pl']].map((x) => ({ name: x[0], level: x[1], alias: x[2] }));
async function gsRows(env, model, body) {
  const r = await fetch(GS_ORIGIN + '/api/v2/' + model + '/timeseries', { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(25000),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: 'Bearer ' + env.GS_TOKEN, 'User-Agent': UA } });
  if (!r.ok) throw new Error(model + ' HTTP ' + r.status);
  const j = await r.json(); if (!Array.isArray(j)) throw new Error(model + ' answered no rows'); return j;
}
function pxKind(f) { return f.fz ? 'freezing rain' : f.pl ? 'sleet' : f.sn && f.ra ? 'rain and snow' : f.sn ? 'snow' : f.ra ? 'rain' : 'rain or snow'; }
function pxStart(rows, now) {   // -> { t, kind, peak, run } when the model starts it within about 30 minutes, else null
  const by = {};
  for (const r of rows) { const t = Date.parse(r.forecasted_time); if (!isFinite(t)) continue; const x = by[t] || (by[t] = { t, run: 0 }); for (const v of PX_V) if (r[v.alias] != null && isFinite(+r[v.alias])) x[v.alias] = +r[v.alias]; const ra = Date.parse(r.forecasted_at); if (ra > x.run) x.run = ra; }
  const F = Object.values(by).sort((a, b) => a.t - b.t).filter((x) => x.t >= now - 450e3).map((x) => {
    const r = x.pr != null ? x.pr * 3600 / 25.4 : 0, flag = x.sn || x.ra || x.fz || x.pl;
    return { t: x.t, run: x.run, r, k: pxKind(x), wet: r >= 0.01 || (!!flag && x.d != null && x.d >= 15) };
  });
  if (F.length < 3 || now - Math.max(...F.map((f) => f.run)) > 3 * 3600e3) return null;
  if (F[0].wet && F[0].t <= now) return null;   // the model has it already falling: nothing is starting
  for (let i = 0; i < F.length; i++) {
    const f = F[i]; if (!f.wet) continue;
    if (f.t > now + 2250e3) return null;   // first rain is more than about 37 minutes out
    if (f.r < 0.03 && !(F[i + 1] && F[i + 1].wet)) continue;   // a lone light blip
    const ahead = F.slice(i, i + 4).filter((g) => g.wet), peak = Math.max(...ahead.map((g) => g.r));
    return { t: Math.max(f.t, now), kind: f.k, peak, run: f.run };
  }
  return null;
}
const pxRate = (r) => (r >= 0.3 ? 'heavy' : r >= 0.1 ? 'moderate' : 'light');

/* ---- quiet hours and a device's own limits (v3.196.0) ---- */
function localParts(ms, tz) { let s; try { s = new Date(ms).toLocaleString('en-CA', { timeZone: tz || 'America/Chicago', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch (e) { s = new Date(ms).toISOString().slice(0, 16).replace('T', ', '); } const m = /(\d{4}-\d\d-\d\d)\D+(\d\d):(\d\d)/.exec(s); return m ? { day: m[1], h: +m[2] % 24, m: +m[3] } : { day: '', h: 12, m: 0 }; }
function isQuiet(s, now) { const q = s && s.quiet; if (!q || q[0] === q[1]) return false; const h = localParts(now, s.tz).h; return q[0] < q[1] ? h >= q[0] && h < q[1] : h >= q[0] || h < q[1]; }
/* What comes through all the same: the warnings that wake people. Anything held is not marked as sent, so if it is still in effect when the quiet hours end it goes out then. */
function isLoud(p) { const t = alertTag(p).split('|'); return /^(Tornado Warning|Extreme Wind Warning|Tsunami Warning)$/.test(p.event || '') || t[2] === 'DESTRUCTIVE' || t[3] === 'CATASTROPHIC'; }
const DIR16 = ['north', 'north-northeast', 'northeast', 'east-northeast', 'east', 'east-southeast', 'southeast', 'south-southeast', 'south', 'south-southwest', 'southwest', 'west-southwest', 'west', 'west-northwest', 'northwest', 'north-northwest'];
function milesTo(la, lo, a, o) { const R = Math.PI / 180, x = (o - lo) * R * Math.cos((la + a) / 2 * R), y = (a - la) * R; return { mi: Math.hypot(x, y) * 3958.8, dir: DIR16[Math.round(((Math.atan2(x, y) / R + 360) % 360) / 22.5) % 16] }; }
/* One layer of the forecast grid, cut out of the text: the whole of it is 190 KB, and only a few lists are wanted -> [[from, to, value]] */
function gridLayer(text, name) {
  const i = text.indexOf('"' + name + '":'); if (i < 0) return []; const a = text.indexOf('[', text.indexOf('"values"', i)), b = text.indexOf(']', a); if (a < 0 || b < 0) return [];
  let L; try { L = JSON.parse(text.slice(a, b + 1)); } catch (e) { return []; }
  return L.map((v) => { const m = /^(.+)\/P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(v.validTime || ''), t = m ? Date.parse(m[1]) : NaN; return m && isFinite(t) && v.value != null ? [t, t + ((+m[2] || 0) * 24 + (+m[3] || 0) + (+m[4] || 0) / 60) * 3600e3, +v.value] : null; }).filter(Boolean);
}
/* The place's next three days in four numbers each (high, low by the morning it falls on, best chance of rain or snow, snow in inches), and the day's worst gust and wind chill */
function gridRead(text, tz, now) {
  const n0 = localParts(now, tz), off = Date.parse(n0.day + 'T' + String(n0.h).padStart(2, '0') + ':' + String(n0.m).padStart(2, '0') + ':00Z') - Math.floor(now / 60e3) * 60e3;   // the zone's offset, worked out once: asking the clock for every hour cost 60 ms
  const f = (c) => Math.round(c * 9 / 5 + 32), day = (t) => new Date(t + off).toISOString().slice(0, 10), D = {}, want = [0, 1, 2].map((n) => day(now + n * 864e5)), g = (d) => D[d] || (D[d] = [null, null, 0, 0]);
  for (const v of gridLayer(text, 'maxTemperature')) { const d = day(v[0] + (v[1] - v[0]) / 2); if (want.includes(d)) g(d)[0] = f(v[2]); }
  for (const v of gridLayer(text, 'minTemperature')) { const d = day(v[1] - 3600e3); if (want.includes(d)) g(d)[1] = f(v[2]); }
  for (const v of gridLayer(text, 'probabilityOfPrecipitation')) for (let t = Math.max(v[0], now); t < v[1]; t += 3600e3) { const d = day(t); if (want.includes(d)) g(d)[2] = Math.max(g(d)[2], v[2]); }
  for (const v of gridLayer(text, 'snowfallAmount')) for (let t = v[0], h = (v[1] - v[0]) / 3600e3; t < v[1]; t += 3600e3) { const d = day(t); if (want.includes(d)) g(d)[3] += v[2] / 25.4 / h; }
  for (const d of Object.keys(D)) D[d][3] = Math.round(D[d][3] * 10) / 10;
  const peak = (name, k, low) => gridLayer(text, name).filter((v) => v[1] > now && v[0] < now + 864e5).reduce((m, v) => (m && (low ? m.v <= k(v[2]) : m.v >= k(v[2])) ? m : { v: k(v[2]), t: Math.max(v[0], now) }), null);
  return { days: D, gust: peak('windGust', (x) => Math.round(x * 0.621371)), chill: peak('windChill', f, true), thunder: gridLayer(text, 'probabilityOfThunder').some((v) => v[1] > now && v[0] < now + 75 * 60e3 && v[2] >= 5) };
}
/* What a person would call a changed forecast: 8 degrees, rain or snow now likely that was not (or off that was on), two inches of snow either way */
function gridChange(was, is, first, hour) {   // -> words, or ''
  const out = [], snow = (x) => (x < 0.1 ? 'none' : x < 1 ? 'under an inch' : 'about ' + (x < 3 ? Math.round(x * 2) / 2 : Math.round(x)) + ' in'), ds = is[3] - was[3];
  if (Math.abs(ds) >= 2 || (is[3] >= 1 && was[3] < 0.3) || (was[3] >= 1 && is[3] < 0.3)) out.push('snow ' + snow(is[3]) + ', was ' + snow(was[3]));
  else if ((is[2] >= 60 && was[2] <= 30) || (was[2] >= 60 && is[2] <= 30 && !(first && hour >= 12))) out.push('chance of rain or snow ' + is[2] + '%, was ' + was[2] + '%');
  if (is[0] != null && was[0] != null && Math.abs(is[0] - was[0]) >= 8 && !(first && hour >= 13)) out.push('high ' + is[0] + '\u00b0, was ' + was[0] + '\u00b0');
  if (is[1] != null && was[1] != null && Math.abs(is[1] - was[1]) >= 8 && !first) out.push('low ' + is[1] + '\u00b0, was ' + was[1] + '\u00b0');
  return out.join('; ');
}

async function pushTick(env, origin, force) {
  if (!env.PUSH) return { ok: false, error: 'No PUSH storage bound.' };
  if (!force && !(await cacheLock('tick', 100))) return { ok: true, skipped: 'ran less than 100 seconds ago' };
  const t0 = Date.now(); let now = t0;
  const out = { ok: true, at: new Date(now).toISOString(), subs: 0, places: 0, sent: 0, gone: 0, checks: [] };
  const beat = await env.PUSH.get('beat', 'json');
  if (!beat || now - Date.parse(beat.at) > 30 * 60e3) await env.PUSH.put('beat', JSON.stringify({ at: out.at }));
  const subs = (await env.PUSH.get('subs', 'json')) || {}, ids = Object.keys(subs); out.subs = ids.length;
  if (!ids.length) return out;
  const sent = (await env.PUSH.get('sent', 'json')) || {}, v = await vapidKeys(env);
  let dirtySent = false, dirtySubs = false;
  const P = {};   // every distinct place across devices
  for (const id of ids) for (const p of subs[id].places || []) { const k = placeKey(p); (P[k] || (P[k] = { la: +p.la, lo: +p.lo })); }
  out.places = Object.keys(P).length;
  const queue = [];   // [id, message]
  const st = (id) => sent[id] || (sent[id] = { a: {}, s: {}, r: {} });
  const hush = {}; for (const id of ids) hush[id] = isQuiet(subs[id], now);   // v3.196.0
  const homeOf = (id) => (subs[id].places || []).find((p) => p.home) || null, lim = (id) => subs[id].lim || {};

  // 1. NWS alerts, every run (and again a minute in)
  const wantA = ids.some((id) => subs[id].on && (subs[id].on.warn || subs[id].on.watch));
  const feedPass = async () => {
    await Promise.all(Object.keys(P).map(async (k) => {
      try {
        const r = await fetch('https://api.weather.gov/alerts/active?point=' + P[k].la.toFixed(4) + ',' + P[k].lo.toFixed(4), { headers: { 'User-Agent': UA, Accept: 'application/geo+json' }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        P[k].alertErr = ''; P[k].alerts = ((await r.json()).features || []).filter((f) => f && f.properties && f.properties.status === 'Actual');
      } catch (e) { P[k].alerts = null; P[k].alertErr = String(e.message || e).slice(0, 60); }
    }));
    for (const id of ids) {
      const s = subs[id], on = s.on || {}, me = st(id);
      for (const p of s.places || []) {
        const list = P[placeKey(p)].alerts; if (!list) continue;
        for (const a of list) {
          const pr = a.properties, aid = pr.id || a.id, g = alertGroup(pr.event || ''); if (!aid || !g || !on[g]) continue;
          if (hush[id] && !isLoud(pr)) continue;   // held, and not marked: still in effect in the morning, it goes out then
          const end = Date.parse(pr.ends || pr.expires || ''), tag = alertTag(pr), key = aid + '@' + placeKey(p), v = vtecKey(pr), vk = v && 'v:' + v + '@' + placeKey(p), byWire = vk && me.a[vk];
          if (vk && (!byWire || escalated(byWire.g, tag))) { me.a[vk] = { x: isFinite(end) ? end : now + 6 * 3600e3, g: tag }; dirtySent = true; }
          if (me.a[key]) continue;
          me.a[key] = { x: isFinite(end) ? end : now + 6 * 3600e3, g: tag }; dirtySent = true;
          const hl = String((pr.parameters && pr.parameters.NWSheadline && pr.parameters.NWSheadline[0]) || '');
          if (pr.messageType === 'Cancel' || (isFinite(end) && end < now) || /CANCELL?ED|HAS EXPIRED|WILL EXPIRE/i.test(hl)) continue;
          const refs = (pr.references || []).map((x) => (x.identifier || x['@id'] || '') + '@' + placeKey(p)), prior = refs.map((x) => me.a[x]).filter(Boolean);
          if (byWire ? !escalated(byWire.g, tag) : prior.length && !prior.some((x) => escalated(x.g, tag))) continue;   // an update with nothing new (v3.172.0: against the strongest already sent; every update of a raised warning was sent again)
          queue.push([id, { title: pr.event + ' · ' + p.n, body: alertText(a, s.tz, now), tag: 'a:' + pr.event + ':' + placeKey(p), renotify: true, urgent: g === 'warn', sticky: /Tornado|Extreme Wind|Flash Flood Emergency/.test(pr.event) && g === 'warn',
                               url: placeUrl(origin, p, 'alerts'), ttl: Math.max(600, Math.min(86400, Math.round(((isFinite(end) ? end : now + 3600e3) - now) / 1000))) }]);
        }
      }
    }
  };
  if (wantA) { await feedPass(); out.checks.push('alerts'); }
  // the warnings only the wire has yet: one request, tried against every place
  const A = {};
  const wirePass = async () => {
    const W = await wireNew(now);
    for (const id of ids) {
      const s = subs[id], me = st(id); if (!s || !s.on || !s.on.warn) continue;
      for (const p of s.places || []) for (const w of W) {
        const vk = 'v:' + w.v + '@' + placeKey(p); if (me.a[vk] || !inShape(+p.lo, +p.la, w.g)) continue;
        const a = A[w.pid] || (A[w.pid] = await wireAlert(w)); if (a.test) continue;   // a test on the wire is not a warning
        if (hush[id] && !isLoud(a.properties)) continue;
        me.a[vk] = { x: w.end, g: alertTag(a.properties) }; dirtySent = true; out.wire = (out.wire || 0) + 1;
        queue.push([id, { title: w.event + ' \u00b7 ' + p.n, body: alertText(a, s.tz, now), tag: 'a:' + w.event + ':' + placeKey(p), renotify: true, urgent: true, sticky: /Tornado|Extreme Wind/.test(w.event),
                          url: placeUrl(origin, p, 'alerts'), ttl: Math.max(600, Math.min(86400, Math.round((w.end - now) / 1000))) }]);
      }
    }
  };
  if (wantA) { try { await wirePass(); } catch (e) { out.wireErr = String(e.message || e).slice(0, 60); } }

  // 2. SPC Slight or higher at home, Day 1 and 2, every 15 minutes
  const homes = ids.filter((id) => subs[id].on && subs[id].on.spc).map((id) => [id, (subs[id].places || []).find((p) => p.home)]).filter((x) => x[1]);
  if (homes.length && (force || await cacheLock('spc', 900))) {
    out.checks.push('spc');
    const H = {};
    await Promise.all(homes.map(async ([, p]) => { const k = placeKey(p); if (H[k]) return; H[k] = {}; try { const r = await Promise.all([spcAt(p, 1), spcAt(p, 9)]); H[k] = { d1: r[0], d2: r[1] }; } catch (e) { H[k] = { err: true }; } }));
    for (const [id, p] of homes) {
      if (hush[id]) continue;
      const h = H[placeKey(p)], me = st(id), tz = subs[id].tz;
      for (const [dd, a] of [[1, h.d1], [2, h.d2]]) {
        if (!a || +a.dn < 4 || !SPC_LEVEL[+a.dn]) continue;
        const day = spcDay(a), sk = day + '@' + placeKey(p); if ((me.s[sk] || 0) >= +a.dn) continue;
        me.s[sk] = +a.dn; dirtySent = true;
        const start = spcMs(a.valid), when = sameDay(Math.max(start, now), now, tz) ? 'today' : sameDay(Math.max(start, now), now + 864e5, tz) ? 'tomorrow' : 'Day ' + dd;
        queue.push([id, { title: SPC_WORD[+a.dn] + ' of severe storms ' + when + ' · ' + p.n, body: 'SPC Day ' + dd + ' outlook, level ' + SPC_LEVEL[+a.dn] + ' of 5, issued ' + pushClock(spcMs(a.issue), tz) + '.',
                             tag: 'spc:' + day, renotify: true, urgent: +a.dn >= 5, url: placeUrl(origin, p, 'spc'), ttl: 12 * 3600 }]);
      }
    }
  }

  // 3. rain or snow starting within about 30 minutes, every 10 minutes
  const rainers = ids.filter((id) => subs[id].on && subs[id].on.rain);
  if (rainers.length && env.GS_TOKEN && (force || await cacheLock('rain', 540))) {
    out.checks.push('rain');
    const R = {}; for (const id of rainers) for (const p of subs[id].places || []) { const k = placeKey(p); if (!R[k] && p.la >= 21 && p.la <= 50 && p.lo >= -125 && p.lo <= -66) R[k] = { la: +p.la, lo: +p.lo }; }
    const keys = Object.keys(R).slice(0, 40), coords = keys.map((k) => ({ lat: +R[k].la.toFixed(4), lon: +R[k].lo.toFixed(4), name: k }));
    if (coords.length) {
      try {
        const [hr, mr] = await Promise.all([
          gsRows(env, 'hrrrsubh', { fromTime: new Date(now - 900e3).toISOString(), untilTime: new Date(now + 3600e3).toISOString(), coordinates: coords, variables: PX_V }),
          gsRows(env, 'mrms', { fromTime: new Date(now - 1500e3).toISOString(), untilTime: new Date(now + 300e3).toISOString(), coordinates: coords, variables: [{ name: 'PrecipRate', level: '0 m above mean sea level', alias: 'r' }] }) ]);
        for (const k of keys) {
          const m = mr.filter((x) => x.name === k);
          if (!m.length) continue;   // no radar to check against: say nothing (start stays undefined)
          if (m.some((x) => +x.r >= 0.2)) { R[k].wet = true; continue; }   // already falling there
          R[k].start = pxStart(hr.filter((x) => x.name === k), now);
        }
        out.rain = keys.map((k) => k + ' ' + (R[k].wet ? 'falling' : R[k].start ? 'starting' : R[k].start === null ? 'dry' : 'no radar'));
      } catch (e) { out.rainErr = String(e.message || e).slice(0, 80); }
    }
    for (const id of rainers) {
      if (hush[id]) continue;
      const me = st(id), tz = subs[id].tz;
      for (const p of subs[id].places || []) {
        const k = placeKey(p), x = R[k] && R[k].start; if (!x) continue;
        if (now - (me.r[k] || 0) < PUSH_RAIN_COOL) continue;
        me.r[k] = now; dirtySent = true;
        const k2 = x.kind.charAt(0).toUpperCase() + x.kind.slice(1);
        queue.push([id, { title: k2 + ' starting about ' + pushClock(x.t, tz).replace(/ [A-Z]{2,5}$/, '') + ' · ' + p.n,
                          body: pxRate(x.peak).charAt(0).toUpperCase() + pxRate(x.peak).slice(1) + ' at first, by the HRRR ' + pushClock(x.run, tz).replace(/:00/, '') + ' run. Radar shows none there yet.',
                          tag: 'rain:' + k, renotify: true, url: placeUrl(origin, p, 'forecast'), ttl: 1800 }]);
      }
    }
  }

  // 4. lightning near home, about every four minutes, and only while thunder is in the hour's forecast (the note is left by the forecast reading below)
  const bolts = ids.filter((id) => lim(id).ltg && homeOf(id) && !hush[id]);
  if (bolts.length && env.LIGHTNING_KEY) {
    const Z = {}; for (const id of bolts) { const k = placeKey(homeOf(id)); if (!Z[k]) Z[k] = { p: homeOf(id), r: 0, on: await cacheHas('thunder-' + k) }; Z[k].r = Math.max(Z[k].r, lim(id).ltg); }
    if (Object.values(Z).some((z) => z.on) && (force || await cacheLock('bolts', 200))) {
      out.checks.push('lightning');
      await Promise.all(Object.values(Z).filter((z) => z.on).map(async (z) => {
        try {
          const la = +z.p.la, lo = +z.p.lo, dy = z.r / 69, dx = dy / Math.cos(la * Math.PI / 180), q = (x) => x.toFixed(1);
          const r = await fetch('https://api.lightningapi.dev/v1/flashes?since_minutes=10&min_lat=' + q(Math.floor((la - dy) * 10) / 10) + '&max_lat=' + q(Math.ceil((la + dy) * 10) / 10) + '&min_lon=' + q(Math.floor((lo - dx) * 10) / 10) + '&max_lon=' + q(Math.ceil((lo + dx) * 10) / 10), { headers: { 'X-API-Key': env.LIGHTNING_KEY, Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
          if (!r.ok) throw new Error('HTTP ' + r.status); z.L = flashList(await r.json()).map((f) => ({ t: f.t, ...milesTo(la, lo, f.la, f.lo) })).sort((a, b) => a.mi - b.mi);
        } catch (e) { out.boltErr = String(e.message || e).slice(0, 60); }
      }));
      for (const id of bolts) {
        const p = homeOf(id), k = placeKey(p), n = Z[k].L && Z[k].L[0], me = st(id), l = me.l || (me.l = {}); if (!n || n.mi > lim(id).ltg) continue;
        const fresh = now - (l['t:' + k] || 0) > 3600e3; if (fresh || now - l['t:' + k] > 900e3) { l['t:' + k] = now; dirtySent = true; }   // told once, and not again until an hour has passed with none this near
        if (fresh) queue.push([id, { title: 'Lightning ' + Math.max(1, Math.round(n.mi)) + ' mi away \u00b7 ' + p.n, body: 'The nearest flash in the last ten minutes was to the ' + n.dir + ', at ' + pushClock(n.t, subs[id].tz) + '. Your limit is ' + lim(id).ltg + ' miles.', tag: 'bolt:' + k, renotify: true, urgent: true, url: placeUrl(origin, p, 'radar'), ttl: 900 }]);
      }
    }
  }

  // send, a few per device per run; endpoints the push service has dropped are forgotten
  const flush = async () => {
  const per = {};
  for (const [id, msg] of queue.splice(0)) {
    if ((per[id] = (per[id] || 0) + 1) > 6 || !subs[id]) continue;
    try {
      msg.ts = now; const code = await pushSend(v, subs[id], msg, origin);
      if (code === 404 || code === 410) { delete subs[id]; delete sent[id]; dirtySubs = dirtySent = true; out.gone++; }
      else if (code >= 200 && code < 300) out.sent++;
    } catch (e) { /* the next run tries again only for new items; a missed send is not retried */ }
  }
  };
  await flush();
  // forget expired alert ids and old SPC days
  for (const id of Object.keys(sent)) {
    if (!subs[id]) { delete sent[id]; dirtySent = true; continue; }
    const me = sent[id];
    for (const k of Object.keys(me.a || {})) if (me.a[k].x < now - 3600e3) { delete me.a[k]; dirtySent = true; }
    for (const k of Object.keys(me.l || {})) if ((+me.l[k] || (me.l[k] && me.l[k].x) || 0) < now - 2 * 864e5) { delete me.l[k]; dirtySent = true; }
    for (const k of Object.keys(me.s || {})) if (Date.parse(k.slice(0, 10)) < now - 3 * 864e5) { delete me.s[k]; dirtySent = true; }
  }
  const save = async () => {
    if (dirtySubs) await env.PUSH.put('subs', JSON.stringify(subs));
    if (dirtySent) await env.PUSH.put('sent', JSON.stringify(sent));
    dirtySubs = dirtySent = false;
  };
  await save();
  // the rest of the two minutes: each look keeps what it sent before the next begins, so a run cut short loses nothing
  if (wantA && !force) for (const s of PUSH_LOOKS) {
    const wait = t0 + s * 1000 - Date.now(); if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    now = Date.now();
    try { if (s === PUSH_FEED_AT && out.places <= PUSH_FEED_MAX) await feedPass(); await wirePass(); } catch (e) { out.wireErr = String(e.message || e).slice(0, 60); }
    if (queue.length) await flush();
    if (dirtySubs || dirtySent) await save();
    out.looks = (out.looks || 0) + 1;
  }
  // 5. the forecast at home, once an hour and last of all: a device's own limits, what has changed since it was last told, and whether thunder is near enough to watch for lightning
  const minders = ids.filter((id) => subs[id] && homeOf(id) && (subs[id].on.chg || lim(id).gust || lim(id).chill != null || lim(id).ltg));
  if (minders.length && (force || await cacheLock('grid', 3300))) {
    out.checks.push('forecast'); now = Date.now(); const G = {}, H1 = { headers: { 'User-Agent': UA, Accept: 'application/geo+json' } };
    for (const id of minders) {
      const p = homeOf(id), k = placeKey(p), s = subs[id], me = st(id), l = me.l || (me.l = {}), c = me.f && me.f.k === k ? me.f : (me.f = { k, g: '', z: '', d: {} });
      try {
        if (!c.g) { const r = await fetch('https://api.weather.gov/points/' + (+p.la).toFixed(4) + ',' + (+p.lo).toFixed(4), { ...H1, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) }); if (!r.ok) throw new Error('points HTTP ' + r.status); const q = (await r.json()).properties || {}; if (!/^https:\/\/api\.weather\.gov\/gridpoints\/[A-Z]{3}\/\d+,\d+$/.test(q.forecastGridData || '')) throw new Error('no grid'); c.g = q.forecastGridData; c.z = q.timeZone || s.tz; dirtySent = true; }
        if (!G[k]) { const r = await fetch(c.g, { ...H1, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) }); if (!r.ok) throw new Error('grid HTTP ' + r.status); G[k] = gridRead(await r.text(), c.z, now); if (G[k].thunder) await cacheNote('thunder-' + k, 4200); }
      } catch (e) { out.gridErr = String(e.message || e).slice(0, 60); continue; }
      const g = G[k]; if (isQuiet(s, now)) continue;
      const over = (key, x, yes, worse, title, body) => { if (!x || !yes(x.v)) return; const was = l[key]; if (was && was.x > now && !worse(x.v, was.v)) return; l[key] = { v: x.v, x: x.t + 18 * 3600e3 }; dirtySent = true; queue.push([id, { title: title + ' \u00b7 ' + p.n, body, tag: key, renotify: true, url: placeUrl(origin, p, 'forecast'), ttl: 6 * 3600 }]); };
      const at = (t) => (t <= now + 1800e3 ? 'now' : 'about ' + pushClock(t, c.z, !sameDay(t, now, c.z)).replace(/:00/, '').replace(/ [A-Z]{2,5}$/, ''));
      if (lim(id).gust) over('g:' + k, g.gust, (v) => v >= lim(id).gust, (v, w) => v >= w + 10, 'Gusts to ' + (g.gust && g.gust.v) + ' mph', g.gust && 'The forecast has the strongest ' + at(g.gust.t) + '. Your limit is ' + lim(id).gust + ' mph.');
      if (lim(id).chill != null) over('c:' + k, g.chill, (v) => v <= lim(id).chill, (v, w) => v <= w - 10, 'Wind chill down to ' + (g.chill && g.chill.v) + '\u00b0', g.chill && 'The forecast has the coldest ' + at(g.chill.t) + '. Your limit is ' + lim(id).chill + '\u00b0.');
      const today = localParts(now, c.z), said = [];
      for (const d of Object.keys(c.d)) if (d < today.day) { delete c.d[d]; dirtySent = true; }
      for (const d of Object.keys(g.days).sort()) {
        if (!c.d[d]) { c.d[d] = g.days[d]; dirtySent = true; continue; }
        const w = s.on.chg ? gridChange(c.d[d], g.days[d], d === today.day, today.h) : ''; if (!w) continue;
        said.push((d === today.day ? 'Today' : new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })) + ': ' + w + '.'); c.d[d] = g.days[d]; dirtySent = true;
      }
      if (said.length) queue.push([id, { title: 'The forecast changed \u00b7 ' + p.n, body: said.join(' '), tag: 'chg:' + k, renotify: true, url: placeUrl(origin, p, 'forecast'), ttl: 6 * 3600 }]);
    }
    if (queue.length) await flush();
    if (dirtySubs || dirtySent) await save();
  }
  return out;
}
function flashList(j) {   // the lightning service's answer, as the page reads it (liveRead in app.js); its times are UTC, '2026-11-15 04:38:39.227135'
  return ((j && j.flashes) || []).map((f) => { let t = String(f.flash_timestamp_utc || '').trim().replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1'); if (!/(Z|[+-]\d\d:?\d\d)$/i.test(t)) t += 'Z'; return { la: +f.lat, lo: +f.lon, t: Date.parse(t) }; }).filter((f) => isFinite(f.la) && isFinite(f.lo) && isFinite(f.t));
}

function cleanPlaces(list) {
  const out = [], seen = {};
  for (const p of Array.isArray(list) ? list : []) {
    const la = +p.la, lo = +p.lo, n = String(p.n || '').replace(/[\u0000-\u001f<>]/g, '').slice(0, 60).trim();
    if (!n || !isFinite(la) || !isFinite(lo) || la < 10 || la > 72 || lo < -180 || lo > -60) continue;
    const k = placeKey({ la, lo }); if (seen[k]) { if (p.home) out.find((q) => placeKey(q) === k).home = true; continue; }
    seen[k] = 1; out.push({ n, la: +la.toFixed(4), lo: +lo.toFixed(4), home: !!p.home });
    if (out.length >= PUSH_MAX_PLACES) break;
  }
  if (out.filter((p) => p.home).length > 1) { let f = false; for (const p of out) { if (p.home && f) p.home = false; if (p.home) f = true; } }
  return out;
}
function cleanLimits(b) {   // v3.196.0: numbers in range or nothing
  const l = (b && b.lim) || {}, n = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v) : null), q = b && b.quiet;
  return { lim: { gust: n(l.gust, 20, 100) || 0, chill: n(l.chill, -70, 32), ltg: n(l.ltg, 5, 50) || 0 }, quiet: Array.isArray(q) && n(q[0], 0, 23) != null && n(q[1], 0, 23) != null && Math.round(q[0]) !== Math.round(q[1]) ? [Math.round(q[0]), Math.round(q[1])] : null };
}
async function pushRoute(path, request, env) {
  const NS = { 'Cache-Control': 'no-store' }, origin = new URL(request.url).origin;
  if (path === '/push/tick') {
    if (request.method !== 'POST') return json({ error: 'POST only' }, 405, NS);
    if (!env.PUSH) return json({ ok: false, error: 'No PUSH storage bound to this site yet.' }, 503, NS);
    return json(await pushTick(env, origin, false), 200, NS);
  }
  if (path === '/push/key') {
    if (!isSameOriginRead(request)) return json({ error: 'This route only answers the app itself.' }, 401, NS);
    if (!(await unlocked(request, env))) return json({ error: 'Locked. Enter the access code in Settings.' }, 401, NS);
    if (!env.PUSH) return json({ ready: false, why: 'storage' }, 200, NS);
    const [v, beat] = await Promise.all([vapidKeys(env), env.PUSH.get('beat', 'json')]);
    return json({ ready: true, key: v.pub, beat: beat && beat.at || null, rain: !!env.GS_TOKEN, ltg: !!env.LIGHTNING_KEY }, 200, NS);
  }
  const bad = await keyGuard(request, env); if (bad) return bad;
  if (request.method !== 'POST') return json({ error: 'POST only' }, 405, NS);
  if (!env.PUSH) return json({ ok: false, error: 'No PUSH storage bound to this site yet.' }, 503, NS);
  const raw = await request.text(); if (raw.length > 16384) return json({ error: 'Too large' }, 413, NS);
  let b; try { b = JSON.parse(raw); } catch (e) { return json({ error: 'Bad JSON' }, 400, NS); }
  const ep = String(b && (b.endpoint || (b.sub && b.sub.endpoint)) || '');
  let host = ''; try { const u = new URL(ep); host = u.protocol === 'https:' ? u.hostname : ''; } catch (e) { host = ''; }
  if (!PUSH_HOSTS.test(host)) return json({ error: 'Not a push service address.' }, 400, NS);
  const id = await pushId(ep), subs = (await env.PUSH.get('subs', 'json')) || {};
  if (path === '/push/sub') {
    const k = b.sub && b.sub.keys || {};
    if (!/^[A-Za-z0-9_-]{80,100}$/.test(k.p256dh || '') || !/^[A-Za-z0-9_-]{16,32}$/.test(k.auth || '')) return json({ error: 'Missing subscription keys.' }, 400, NS);
    if (!subs[id] && Object.keys(subs).length >= PUSH_MAX_SUBS) return json({ error: 'Too many devices.' }, 429, NS);
    const on = b.on || {}, tz = /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(b.tz || '') ? b.tz : 'America/Chicago';
    subs[id] = { ep, k: { p256dh: k.p256dh, auth: k.auth }, places: cleanPlaces(b.places), on: { warn: !!on.warn, watch: !!on.watch, spc: !!on.spc, rain: !!on.rain, chg: !!on.chg }, ...cleanLimits(b), tz, at: new Date().toISOString() };
    await env.PUSH.put('subs', JSON.stringify(subs));
    return json({ ok: true, id, places: subs[id].places.length }, 200, NS);
  }
  if (path === '/push/unsub') {
    if (subs[id]) { delete subs[id]; await env.PUSH.put('subs', JSON.stringify(subs)); }
    return json({ ok: true }, 200, NS);
  }
  if (path === '/push/test') {
    const s = subs[id]; if (!s) return json({ error: 'This device is not signed up yet.' }, 404, NS);
    if (!(await cacheLock('test-' + id, 20))) return json({ error: 'One test every 20 seconds.' }, 429, NS);
    const home = s.places.find((p) => p.home) || s.places[0];
    const code = await pushSend(await vapidKeys(env), s, { title: 'NWS Terminal test', body: 'Alerts are on for ' + s.places.length + ' place' + (s.places.length === 1 ? '' : 's') + (home ? ', home ' + home.n : '') + '. Sent ' + pushClock(Date.now(), s.tz) + '.', tag: 'test', url: origin + '/', ttl: 600, ts: Date.now() }, origin);
    if (code === 404 || code === 410) { delete subs[id]; await env.PUSH.put('subs', JSON.stringify(subs)); return json({ error: 'The push service dropped this device. Turn alerts off and on again.' }, 410, NS); }
    return json({ ok: code >= 200 && code < 300, status: code }, code >= 200 && code < 300 ? 200 : 502, NS);
  }
  return json({ error: 'Unknown push route' }, 404, NS);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path.startsWith('/api/nws/')) return tvWeather(request, url);

    const g = path.match(/^\/p\/gs\/(.*)$/);
    if (g) {
      try { return await proxyGribStream(g[1], request, env); }
      catch (err) { return json({ error: 'GribStream proxy failed: ' + err.message }, 502); }
    }

    const m = path.match(/^\/p\/([a-z]+)\/(.*)$/);
    if (m) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method not allowed', { status: 405 });
      }
      try { return await proxy(m[1], m[2], request); }
      catch (err) {
        const status = err.name === 'TimeoutError' ? 504 : 502;
        return new Response('Upstream fetch failed: ' + err.message, { status, headers: { 'Cache-Control': 'no-store' } });
      }
    }

    if (path === '/api/normals') {
      try { return await normals(request, ctx); }
      catch (err) { return json({ error: err.message }, 502, { 'Cache-Control': 'no-store' }); }
    }
    if (path === '/api/records') {   // v3.191.0
      try { return await records(request, ctx); }
      catch (err) { return json({ error: 'The station archive did not answer.' }, err && err.name === 'TimeoutError' ? 504 : 502, { 'Cache-Control': 'no-store' }); }
    }
    if (path === '/api/cams') {
      try { return await cams(request, env); }
      catch (err) {
        const status = err.name === 'TimeoutError' ? 504 : 502;
        return json({ error: 'Webcams request failed: ' + err.message }, status, { 'Cache-Control': 'no-store' });
      }
    }
    if (path === '/api/wicams') {
      try { return await wicams(request, env, ctx); }
      catch (err) { return json({ error: 'Wisconsin 511 request failed.' }, err && err.name === 'TimeoutError' ? 504 : 502, { 'Cache-Control': 'no-store' }); }   // no detail: an upstream address would carry the key
    }
    if (path === '/api/livecams') {   // v3.100.0
      try { return await livecams(request, env, ctx); }
      catch (err) { return json({ error: 'Live camera request failed.' }, err && err.name === 'TimeoutError' ? 504 : 502, { 'Cache-Control': 'no-store' }); }
    }
    if (path === '/api/avwxcams') {   // v3.107.0
      try { return await avwxcams(request, env, ctx); }
      catch (err) { return json({ error: 'AviationWX airport cameras are unavailable.' }, 502, { 'Cache-Control': 'no-store' }); }
    }
    if (path === '/api/meso') {   // v3.141.0
      try { return await meso(request, env, ctx); }
      catch (err) { return json({ error: 'The 1-minute satellite sectors are unavailable (' + String(err && err.message || 'no answer').slice(0, 80) + ').' }, err && err.name === 'TimeoutError' ? 504 : 502, { 'Cache-Control': 'no-store' }); }
    }
    if (path === '/api/wisconet') return wisconet(request, ctx);   // v3.192.0
    if (path === '/api/dotcams') {   // v3.86.0
      try { return await dotcams(request, env, ctx); }
      catch (err) { return json({ error: 'Road cameras are unavailable.' }, 502, { 'Cache-Control': 'no-store' }); }
    }
    if (path === '/api/wiroads') {   // v3.71.0
      try { return await wiroads(request, env, ctx); }
      catch (err) { return json({ error: 'Wisconsin 511 request failed.' }, err && err.name === 'TimeoutError' ? 504 : 502, { 'Cache-Control': 'no-store' }); }
    }
    if (path === '/api/chat') {
      try { return await chat(request, env); }
      catch (err) { return json({ error: { message: 'Assistant request failed: ' + err.message } }, err.name === 'TimeoutError' ? 504 : 502, { 'Cache-Control': 'no-store' }); }
    }
    if (path === '/api/tvscript') {   // v3.186.0
      try { return await tvscript(request, env, ctx); }
      catch (err) { return json({ error: 'The writer request failed.' }, err && err.name === 'TimeoutError' ? 504 : 502, { 'Cache-Control': 'no-store' }); }
    }
    if (path === '/api/wethr-stream' || path.startsWith('/api/wethr/')) {
      try { return await wethr(path.slice('/api/wethr/'.length), request, env, path === '/api/wethr-stream'); }
      catch (err) { return json({ error: 'wethr.net request failed: ' + err.message }, err.name === 'TimeoutError' ? 504 : 502, { 'Cache-Control': 'no-store' }); }
    }
    if (path === '/api/models') {
      try { return await modelCatalogue(request, env, ctx); }
      catch (err) { return json({ error: 'Model catalogue request failed: ' + err.message }, 502, { 'Cache-Control': 'no-store' }); }
    }
    if (path === '/api/radar/point') {
      try { return await radarPoint(request, env, ctx); }
      catch (err) { return json({ error: 'Radar lookup failed: ' + String(err && err.message || err).replace(/([?&]t=)[^&\s]+/g, '$1…').slice(0, 160) }, err && err.name === 'TimeoutError' ? 504 : 502, { 'Cache-Control': 'no-store' }); }
    }
    if (path === '/api/lightning/flashes') {
      try { return await lightning(request, env, ctx); }
      catch (err) { return json({ error: 'Lightning request failed: ' + err.message }, err.name === 'TimeoutError' ? 504 : 502, { 'Cache-Control': 'no-store' }); }
    }
    if (path.startsWith('/push/')) {   // v3.83.0
      try { return await pushRoute(path, request, env); }
      catch (err) { return json({ error: 'Push request failed: ' + String(err && err.message || err).slice(0, 120) }, 502, { 'Cache-Control': 'no-store' }); }
    }
    if (path === '/api/err' || path === '/api/errors') {   // v3.192.0
      try { return await errRoute(path, request, env); }
      catch (err) { return json({ error: 'Error log request failed: ' + String(err && err.message || err).slice(0, 120) }, 502, { 'Cache-Control': 'no-store' }); }
    }
    if (path === '/api/unlock') return unlock(request, env);
    if (path === '/api/config') {
      return json({ gsServerToken: !!env.GS_TOKEN, lightningServerKey: !!env.LIGHTNING_KEY, radarServerKey: !!env.RADAR_TILES_KEY, camsServerKey: !!env.WINDY_WEBCAMS_KEY, wi511ServerKey: !!env.WI511_KEY, youtubeServerKey: !!env.YOUTUBE_API_KEY, claudeServerKey: !!env.ANTHROPIC_API_KEY, tvWriter: tvWriterOn(env), wethrServerKey: !!env.WETHR_API_KEY, pushStore: !!env.PUSH,
                    passcode: !!env.APP_PASSCODE, locked: !(await unlocked(request, env)), version: VERSION }, 200, { 'Cache-Control': 'no-store' });
    }
    if (path.startsWith('/api/voice/')) return voice(path.slice(11), ctx);   // v3.166.0
    if (path === '/api/health') {
      return json({ ok: true, version: VERSION, time: new Date().toISOString() }, 200, { 'Cache-Control': 'no-store' });
    }

    const res = await env.ASSETS.fetch(request);
    return securityHeaders(res, url);
  },
};
