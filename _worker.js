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
   - /api/livepics   for up to 40 of those streams, whether YouTube's picture is a recent frame or one the channel chose, and when (v3.202.0)
   - /api/avwxcams   AviationWX.org's airport weathercams, read through here because its JSON carries no CORS header (v3.107.0)
   - /api/meso       GOES-19's two 1-minute mesoscale sectors: where each is now and which of STAR's pictures of it there are (v3.141.0)
   - /api/wisconet   Wisconet (UW-Madison's Wisconsin mesonet): every station's newest 5-minute report, soil included; no key, cached 5 minutes (v3.192.0)
   - /api/config     what the server can do for the client
   - /api/health     liveness for uptime checks
   - /api/perf       how smoothly the app ran on a device, as the app measured it; GET lists the reports (same KV, key 'perf') (v3.245.0)
   - /api/err        the app reports its own script errors here; /api/errors lists them for the app (same KV, key 'errs') (v3.192.0)
   - /push/...       push alerts: key, sub, unsub, test (the app) and tick (the cron Worker); needs KV bound as PUSH */

const VERSION = '3.249.0';

const ORIGINS = {
  ndbc: 'https://www.ndbc.noaa.gov',   // v3.235.0: the newest report of every buoy, and the stations' names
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
const STAR_PATH = new RegExp('^(?:GOES19/ABI/(?:CONUS|SECTOR/(?:umv|cgl|ne|se|smv|sp|sr|nr|pnw|psw))/' + STAR_PROD + '/\\d{11}_GOES19-ABI-' + STAR_AREA + '-' + STAR_PROD + '|GOES18/ABI/(?:CONUS|SECTOR/(?:pnw|psw))/GEOCOLOR/\\d{11}_GOES18-ABI-(?:CONUS|pnw|psw)-GEOCOLOR)-(?:625x375|1250x750|2500x1500|600x600|1200x1200)\\.jpg$');   // v3.244.0: the West's true colour from GOES-18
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
  "frame-src https://*.windy.com https://www.youtube-nocookie.com https://api.wetmet.net https://g1.ipcamlive.com",   // wetmet: stations' Weather Vision camera players (v3.108.0); ipcamlive: businesses' cameras (v3.213.0)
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
  if (kind === 'nwsmap' && !/^raster\/rest\/services\/obs\/rfc_qpe\/MapServer\/(export|legend)$/.test(rest) && !/^raster\/rest\/services\/precip\/rfc_gridded_ffg\/MapServer\/export$/.test(rest) &&   // the second: flash flood guidance (v3.246.0)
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
  if (kind === 'ndbc' && rest !== 'data/latest_obs/latest_obs.txt' && rest !== 'activestations.xml') return new Response('Unsupported path', { status: 404 });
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
const MODEL_CODES = ['hrrr', 'hrrrsubh', 'rap', 'rrfs2dfld', 'nbm', 'gfs', 'ifsoper', 'ifsoper0p1', 'gefsatmos', 'aifsoper', 'aigfssfc', 'aiwpfourcastnet', 'refsct', 'grefs', 'rtmaru', 'urma', 'mrms', 'nwmshortland'];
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
   30 more in Wisconsin from 9 more channels and three carried before, from v3.199.0 112 more in New England
   from 52 more channels, and from v3.200.0 116 more in New York and Florida from 66 more channels. A stream's video id changes whenever it is restarted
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
  fox2stl: { id: 'UClMs26ViHFMy7MS897Alcxw', name: 'FOX 2 St. Louis', url: 'https://www.youtube.com/channel/UClMs26ViHFMy7MS897Alcxw', about: 'station cameras', kind: 'cam' },
  cpl: { id: 'UCScr1jPa4ECbP4fI0J6gRyA', name: 'Cleveland Public Library', url: 'https://www.youtube.com/channel/UCScr1jPa4ECbP4fI0J6gRyA', about: 'a weather camera', kind: 'cam' },
  pcw: { id: 'UC23g3NTQJs7sKaBRxeGyDPw', name: 'Portland’s CW', url: 'https://www.youtube.com/channel/UC23g3NTQJs7sKaBRxeGyDPw', about: 'station cameras in Oregon and Washington', kind: 'cam' },
  ut: { id: 'UCHhQ_iPVCxf_4_wa6YKeoYA', name: 'UTampa Video Channel', url: 'https://www.youtube.com/channel/UCHhQ_iPVCxf_4_wa6YKeoYA', about: 'a University of Tampa camera', kind: 'cam' },
  // v3.104.0: more cities (Wisconsin, Duluth, Buffalo, Cincinnati, Dayton, Raleigh, Charleston, Key West, Honolulu, Reno and others), chosen the same way
  dhc: { id: 'UCzkaQrI9-nSv373EvK5p0SQ', name: 'Duluth Harbor Cam', url: 'https://www.youtube.com/channel/UCzkaQrI9-nSv373EvK5p0SQ', about: 'harbor and city cameras in Duluth and Superior', kind: 'cam', also: true },
  neenah: { id: 'UCt1-zxvKU4YKAqyazdcJEow', name: 'City of Neenah', url: 'https://www.youtube.com/channel/UCt1-zxvKU4YKAqyazdcJEow', about: 'the city’s cameras', kind: 'cam', also: true },
  vsheb: { id: 'UCidgJyUlJHtDx9i-E1ym60g', name: 'Visit Sheboygan', url: 'https://www.youtube.com/channel/UCidgJyUlJHtDx9i-E1ym60g', about: 'lakefront cameras', kind: 'cam', also: true },
  sbay: { id: 'UCHYDlYVS0Lb8M7WCMAlNp4g', name: 'Sturgeon Bay', url: 'https://www.youtube.com/channel/UCHYDlYVS0Lb8M7WCMAlNp4g', about: 'cameras on the Door County Maritime Museum', kind: 'cam', also: true },
  fr24: { id: 'UCcGI_kXwKl_QhyW9jK_8gIA', name: 'Flightradar24', url: 'https://www.youtube.com/channel/UCcGI_kXwKl_QhyW9jK_8gIA', about: 'airport cameras', kind: 'cam' },
  corpx: { id: 'UChuXpVaax2jRcmmGKvJ_cWA', name: 'Corporex Companies', url: 'https://www.youtube.com/channel/UChuXpVaax2jRcmmGKvJ_cWA', about: 'a camera on the Cincinnati skyline', kind: 'cam' },
  wdtn: { id: 'UC659PRLT5K2h7QBLN2Q6Iaw', name: 'WDTN 2 News', url: 'https://www.youtube.com/channel/UC659PRLT5K2h7QBLN2Q6Iaw', about: 'station cameras around Dayton', kind: 'cam' },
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
  wala: { id: 'UC_B1lpgj2DH_wO8T1jJnSYA', name: 'FOX10 News (Mobile)', url: 'https://www.youtube.com/channel/UC_B1lpgj2DH_wO8T1jJnSYA', about: 'station cameras on the Gulf Coast', kind: 'cam' },   // v3.106.0
  biloxi: { id: 'UCoA1QcioL4aGra1fPQ6wlGg', name: 'City of Biloxi', url: 'https://www.youtube.com/channel/UCoA1QcioL4aGra1fPQ6wlGg', about: 'the city’s lighthouse camera', kind: 'cam' },   // v3.106.0
  garjen: { id: 'UCwh2Zhuyqstd78pbPiNRe4w', name: 'GarJen Technologies', url: 'https://www.youtube.com/channel/UCwh2Zhuyqstd78pbPiNRe4w', about: 'a Flint weather camera', kind: 'cam' },   // v3.106.0
  mwn: { id: 'UCa9pRBA9OAxj0gPOOX_Xjow', name: 'Michigan Weather Network', url: 'https://www.youtube.com/channel/UCa9pRBA9OAxj0gPOOX_Xjow', about: 'weather cameras in Michigan', kind: 'cam' },   // v3.106.0
  warton: { id: 'UCm4RqHlrmcdGCArzxSJpB9A', name: 'Rick Warton', url: 'https://www.youtube.com/channel/UCm4RqHlrmcdGCArzxSJpB9A', about: 'a Pflugerville weather camera', kind: 'cam' },   // v3.106.0
  vrf: { id: 'UCOIkT9bq-1N2BvrsBjhNlag', name: 'Virtual Railfan', url: 'https://www.youtube.com/channel/UCOIkT9bq-1N2BvrsBjhNlag', about: 'railcams', kind: 'railcam' },   // v3.106.0
  mtspk: { id: 'UC5SGIeFEOa6YIOl3lThEzKA', name: 'Mt. Spokane Ski & Snowboard Park', url: 'https://www.youtube.com/channel/UC5SGIeFEOa6YIOl3lThEzKA', about: 'ski-area cameras', kind: 'cam', also: true },   // v3.106.0
  corskie: { id: 'UCV3XQHHmxN0i5KmJp4zw8SQ', name: 'Corskie House Lakeside Suites', url: 'https://www.youtube.com/channel/UCV3XQHHmxN0i5KmJp4zw8SQ', about: 'a Lake Coeur d’Alene camera', kind: 'cam' },   // v3.106.0
  ocl: { id: 'UCaInTXiabNlYe1zreHafFvA', name: 'Ocean City Live', url: 'https://www.youtube.com/channel/UCaInTXiabNlYe1zreHafFvA', about: 'Ocean City, MD cameras', kind: 'cam', also: true },   // v3.106.0
  cib: { id: 'UCaB5aGiO7SXlksQrt18CWVA', name: 'Comfort Inn Boardwalk', url: 'https://www.youtube.com/channel/UCaB5aGiO7SXlksQrt18CWVA', about: 'an Ocean City, MD beach camera', kind: 'cam' },   // v3.106.0
  ginn: { id: 'UC-szBTOZqw5cvTbOtgwy7KA', name: 'Jim Ginn (AtTheShore.com)', url: 'https://www.youtube.com/channel/UC-szBTOZqw5cvTbOtgwy7KA', about: 'Ocean City, NJ cameras', kind: 'cam', also: true },   // v3.106.0
  owx: { id: 'UC51Pk4e13b9ICMb6Obo6fpg', name: 'The Ozarks Weather Network', url: 'https://www.youtube.com/channel/UC51Pk4e13b9ICMb6Obo6fpg', about: 'weather cameras in the Ozarks', kind: 'cam' },   // v3.106.0
  mokan: { id: 'UC4Nv2Ssy45CKx7XWnaUFexQ', name: 'MOKAN Railcams', url: 'https://www.youtube.com/channel/UC4Nv2Ssy45CKx7XWnaUFexQ', about: 'a Springfield railcam', kind: 'railcam' },   // v3.106.0
  shr: { id: 'UCJId-kbfsO5K4kU9cKE_TqA', name: 'Steel Highway Railcams', url: 'https://www.youtube.com/channel/UCJId-kbfsO5K4kU9cKE_TqA', about: 'railcams', kind: 'railcam' },   // v3.106.0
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
  // v3.199.0: New England, found through SeeTheView.com's directory and read from each operator's own channel
  mma: { id: 'UCiKd90Y9P2dH3QR_AecBYaA', name: 'Massachusetts Maritime Academy', url: 'https://www.youtube.com/channel/UCiKd90Y9P2dH3QR_AecBYaA', about: 'a Cape Cod Canal camera', kind: 'cam' },
  gomv: { id: 'UCGfre1YJATN850wNq-jzgEw', name: 'GoMV.com', url: 'https://www.youtube.com/channel/UCGfre1YJATN850wNq-jzgEw', about: 'Martha’s Vineyard and Woods Hole cameras', kind: 'cam' },
  tpa: { id: 'UC7SuJuqGTzT1s0R5gtNum2w', name: 'Third Polar Arch', url: 'https://www.youtube.com/channel/UC7SuJuqGTzT1s0R5gtNum2w', about: 'a camera over Boston Common', kind: 'cam' },
  motb: { id: 'UC3b3L3SaUWNr5f38zzrxyNA', name: 'Mission on the Bay', url: 'https://www.youtube.com/channel/UC3b3L3SaUWNr5f38zzrxyNA', about: 'a Swampscott camera', kind: 'cam' },
  nbpt: { id: 'UCvB8asb1Wbc-Mur7oIZ3TxA', name: 'Newburyport.com', url: 'https://www.youtube.com/channel/UCvB8asb1Wbc-Mur7oIZ3TxA', about: 'Newburyport and Plum Island cameras', kind: 'cam' },
  dfww: { id: 'UCBSHxOqblGfqOM-HlHHeUTQ', name: 'Dolphin Fleet Whale Watch', url: 'https://www.youtube.com/channel/UCBSHxOqblGfqOM-HlHHeUTQ', about: 'a Provincetown pier camera', kind: 'cam' },
  fshr: { id: 'UCjFOQEQim_JbQt7pjSZ_FzA', name: 'Fisher Nantucket', url: 'https://www.youtube.com/channel/UCjFOQEQim_JbQt7pjSZ_FzA', about: 'downtown Nantucket cameras', kind: 'cam' },
  stss: { id: 'UC0rJhAKP1lwheT7-1ScnFOg', name: 'Sea Tow South Shore', url: 'https://www.youtube.com/channel/UC0rJhAKP1lwheT7-1ScnFOg', about: 'a Green Harbor camera', kind: 'cam' },
  jyc: { id: 'UCdEfImN2pVE1bfdiC1Dy0hw', name: 'Jubilee Yacht Club', url: 'https://www.youtube.com/channel/UCdEfImN2pVE1bfdiC1Dy0hw', about: 'Beverly Harbor cameras', kind: 'cam' },
  ohss: { id: 'UC63DzolfFVwuHFrM_w2ULTw', name: 'Ocean House Surf & Skate', url: 'https://www.youtube.com/channel/UC63DzolfFVwuHFrM_w2ULTw', about: 'a Nahant Beach surf camera', kind: 'cam' },
  sonic: { id: 'UCeH7H3WhT7J7VHmdEMGbYTw', name: 'sonictrout', url: 'https://www.youtube.com/channel/UCeH7H3WhT7J7VHmdEMGbYTw', about: 'a Cahoon Hollow Beach camera', kind: 'cam' },
  winst: { id: 'UCOuon1wAskHRf0z-MiU3auw', name: 'Winstead Inn and Beach Resort', url: 'https://www.youtube.com/channel/UCOuon1wAskHRf0z-MiU3auw', about: 'a Harwich beach camera', kind: 'cam' },
  witch: { id: 'UC9VDHKvbqFXWMwdUfQd9l2w', name: 'Salem, Ma - The Witch City', url: 'https://www.youtube.com/channel/UC9VDHKvbqFXWMwdUfQd9l2w', about: 'a downtown Salem camera', kind: 'cam' },
  cfp: { id: 'UCOEhuDuNnPYdYAhFHjgqllw', name: 'Town of Chatham', url: 'https://www.youtube.com/channel/UCOEhuDuNnPYdYAhFHjgqllw', about: 'a fish pier camera', kind: 'cam' },
  wbtv: { id: 'UCHFvwz9nuv_nRPjzN5u4e3w', name: 'Westborough TV', url: 'https://www.youtube.com/channel/UCHFvwz9nuv_nRPjzN5u4e3w', about: 'a downtown Westborough camera', kind: 'cam' },
  fatv: { id: 'UCEZ7PO6RObVv2kTT1D6zibQ', name: 'Fitchburg Access TV', url: 'https://www.youtube.com/channel/UCEZ7PO6RObVv2kTT1D6zibQ', about: 'a downtown Fitchburg camera', kind: 'cam' },
  rsl: { id: 'UC7jnOYmUBKhtHOhg5keoZRw', name: 'Railside Live', url: 'https://www.youtube.com/channel/UC7jnOYmUBKhtHOhg5keoZRw', about: 'railcams', kind: 'railcam' },
  star: { id: 'UCJeo7rxqzDHRYyYqfm-tOZg', name: 'Star Island Corporation', url: 'https://www.youtube.com/channel/UCJeo7rxqzDHRYyYqfm-tOZg', about: 'an Isles of Shoals camera', kind: 'cam' },
  loon: { id: 'UCGtdI1KTGu-p1g1fOaMS7nQ', name: 'Loon Mountain Resort', url: 'https://www.youtube.com/channel/UCGtdI1KTGu-p1g1fOaMS7nQ', about: 'ski-area cameras', kind: 'cam' },
  mwobs: { id: 'UCq-cqqXchflIRPLsf_n3wlg', name: 'Mount Washington Observatory', url: 'https://www.youtube.com/channel/UCq-cqqXchflIRPLsf_n3wlg', about: 'Mount Washington and White Mountains cameras', kind: 'cam' },
  dart: { id: 'UCXOxm77Xc6PlqPe13WyxYxw', name: 'Dartmouth College', url: 'https://www.youtube.com/channel/UCXOxm77Xc6PlqPe13WyxYxw', about: 'campus cameras', kind: 'cam' },
  ypi: { id: 'UC-gNcwQ6K6vyJjwqG-2zhNw', name: 'Yankee Publishing', url: 'https://www.youtube.com/channel/UC-gNcwQ6K6vyJjwqG-2zhNw', about: 'a Dublin, NH camera', kind: 'cam' },
  wbre: { id: 'UC3DCb0LxBCMkMHbu9f6P4sQ', name: 'Wolfeboro Bay Real Estate', url: 'https://www.youtube.com/channel/UC3DCb0LxBCMkMHbu9f6P4sQ', about: 'a downtown Wolfeboro camera', kind: 'cam' },
  winni: { id: 'UCzyk9oZTEzpFgS50jN-voRw', name: 'Winnisquam Marine', url: 'https://www.youtube.com/channel/UCzyk9oZTEzpFgS50jN-voRw', about: 'Lakes Region cameras', kind: 'cam' },
  sharx: { id: 'UCy7ycbTd1HFIFtM66u4A0lA', name: 'Sharx Security', url: 'https://www.youtube.com/channel/UCy7ycbTd1HFIFtM66u4A0lA', about: 'a Derry traffic circle camera', kind: 'cam' },
  rdc: { id: 'UCsxou1s_G1UR0mMkHrkm_Hg', name: 'Rockywold Deephaven Camps', url: 'https://www.youtube.com/channel/UCsxou1s_G1UR0mMkHrkm_Hg', about: 'a Squam Lake camera', kind: 'cam' },
  highc: { id: 'UCzOpKQXAdFutgfbRHEVIdiA', name: 'TheHighCabin', url: 'https://www.youtube.com/channel/UCzOpKQXAdFutgfbRHEVIdiA', about: 'a Lake Winnipesaukee camera', kind: 'cam' },
  khie: { id: 'UCnBf22VdFOtL3dD44Ls4jHg', name: 'Nhlife', url: 'https://www.youtube.com/channel/UCnBf22VdFOtL3dD44Ls4jHg', about: 'an airport camera', kind: 'cam' },
  blueb: { id: 'UCEN8Phmf9eHMShtcX6nAzEg', name: 'Bluebird Self Storage', url: 'https://www.youtube.com/channel/UCEN8Phmf9eHMShtcX6nAzEg', about: 'roadside cameras', kind: 'cam' },
  slmnh: { id: 'UCfaKeWDWyKNUbvH2eZ2sZUA', name: 'Town of Salem, NH', url: 'https://www.youtube.com/channel/UCfaKeWDWyKNUbvH2eZ2sZUA', about: 'the town’s traffic cameras', kind: 'cam' },
  sugrl: { id: 'UCNWXkj9xILCTHfn7dwbdkgg', name: 'Sugarloaf', url: 'https://www.youtube.com/channel/UCNWXkj9xILCTHfn7dwbdkgg', about: 'ski-area cameras', kind: 'cam' },
  higg: { id: 'UCZ63kVFT7hf1K-Mx82MxFnQ', name: 'Higgins Beach Properties', url: 'https://www.youtube.com/channel/UCZ63kVFT7hf1K-Mx82MxFnQ', about: 'a Higgins Beach camera', kind: 'cam' },
  mwpf: { id: 'UCALmdjIUxpKqyUTxg5QOSMQ', name: 'Marginal Way Preservation Fund', url: 'https://www.youtube.com/channel/UCALmdjIUxpKqyUTxg5QOSMQ', about: 'an Ogunquit shore camera', kind: 'cam' },
  rkpt: { id: 'UCBBhX1w0RYyd2tqxNNl_O4g', name: 'Town of Rockport, Maine', url: 'https://www.youtube.com/channel/UCBBhX1w0RYyd2tqxNNl_O4g', about: 'a harbor camera', kind: 'cam' },
  ells: { id: 'UCAoSufogSQbl5N5AtUIid4Q', name: 'City of Ellsworth, Maine', url: 'https://www.youtube.com/channel/UCAoSufogSQbl5N5AtUIid4Q', about: 'the city’s cameras', kind: 'cam' },
  abel: { id: 'UCgKZLRv6-2iPbILfeOwrxAw', name: 'Abellona Inn', url: 'https://www.youtube.com/channel/UCgKZLRv6-2iPbILfeOwrxAw', about: 'an Old Orchard Beach camera', kind: 'cam' },
  flmth: { id: 'UCHeGX1GVbkUOB-KSASNDvQw', name: 'Town of Falmouth, Maine', url: 'https://www.youtube.com/channel/UCHeGX1GVbkUOB-KSASNDvQw', about: 'a Casco Bay weather camera', kind: 'cam' },
  bwhrf: { id: 'UCo-_DEaY6mb6vYspHgmqgXw', name: 'OneConnect', url: 'https://www.youtube.com/channel/UCo-_DEaY6mb6vYspHgmqgXw', about: 'Brown’s Wharf cameras, Boothbay Harbor', kind: 'cam' },
  eust: { id: 'UCXsq3UMxZfFSnlVDvBlFltA', name: 'EustisME.com', url: 'https://www.youtube.com/channel/UCXsq3UMxZfFSnlVDvBlFltA', about: 'Eustis and Stratton cameras', kind: 'cam' },
  wcax: { id: 'UCn7285bO_vEziJ9brPtkFMA', name: 'WCAX Channel 3 News', url: 'https://www.youtube.com/channel/UCn7285bO_vEziJ9brPtkFMA', about: 'SkyWatch 3 cameras across Vermont', kind: 'cam' },
  strtn: { id: 'UCyfwtHcdx3e3Ia4Fuv72BQA', name: 'Stratton Mountain', url: 'https://www.youtube.com/channel/UCyfwtHcdx3e3Ia4Fuv72BQA', about: 'ski-area cameras', kind: 'cam' },
  boltn: { id: 'UCt4OsVKOxvyMKxqlAzXDgkg', name: 'Bolton Valley', url: 'https://www.youtube.com/channel/UCt4OsVKOxvyMKxqlAzXDgkg', about: 'ski-area cameras', kind: 'cam' },
  midd: { id: 'UCUaG2a8xRbkmFF0a6fLEh1Q', name: 'Middlebury College', url: 'https://www.youtube.com/channel/UCUaG2a8xRbkmFF0a6fLEh1Q', about: 'Snow Bowl and Rikert cameras', kind: 'cam' },
  bayhv: { id: 'UCmbY7c4YtCVUDzzM-ySizsw', name: 'Bay Harbor Marina', url: 'https://www.youtube.com/channel/UCmbY7c4YtCVUDzzM-ySizsw', about: 'a Malletts Bay camera', kind: 'cam' },
  chmar: { id: 'UC9uLh_yOzgtsoOEUUeYmzcA', name: 'Champlain Marina', url: 'https://www.youtube.com/channel/UC9uLh_yOzgtsoOEUUeYmzcA', about: 'a Malletts Bay camera', kind: 'cam' },
  smug: { id: 'UCrAloHbA_PX8bZsMDPfqawA', name: 'Smugglers’ Notch Resort', url: 'https://www.youtube.com/channel/UCrAloHbA_PX8bZsMDPfqawA', about: 'a ski-area camera', kind: 'cam' },
  mrglen: { id: 'UC__gz-lrAjVFlfXlzxQo8tQ', name: 'Mad River Glen', url: 'https://www.youtube.com/channel/UC__gz-lrAjVFlfXlzxQo8tQ', about: 'ski-area cameras', kind: 'cam' },
  sbush: { id: 'UC7qxHJr8ExfFJHrAMILPTzw', name: 'Sugarbush Resort', url: 'https://www.youtube.com/channel/UC7qxHJr8ExfFJHrAMILPTzw', about: 'ski-area cameras', kind: 'cam' },
  xcmed: { id: 'UCHUwZr9Ii9RkPtOdb3ijUIg', name: 'XC Media Design', url: 'https://www.youtube.com/channel/UCHUwZr9Ii9RkPtOdb3ijUIg', about: 'a downtown Westerly camera', kind: 'cam' },
  ssail: { id: 'UCzjR7slpURQjzqxPP5FVowQ', name: 'Sightsailing', url: 'https://www.youtube.com/channel/UCzjR7slpURQjzqxPP5FVowQ', about: 'a Newport harbor camera', kind: 'cam' },
  sundn: { id: 'UCSutMQhcQ50aVHAiNp9AkTw', name: 'Ski Sundown', url: 'https://www.youtube.com/channel/UCSutMQhcQ50aVHAiNp9AkTw', about: 'a ski-area camera', kind: 'cam' },
  quinn: { id: 'UC51FYxRBp6vOW6Q03sVLa4A', name: 'Quinnipiac University', url: 'https://www.youtube.com/channel/UC51FYxRBp6vOW6Q03sVLa4A', about: 'campus cameras', kind: 'cam' },
  // v3.200.0: New York and Florida, found through SeeTheView.com's directory and read from each operator's own channel
  hbch: { id: 'UC0ZZNq6f8khQvqBSnNFQV4g', name: 'Hamptons Beach Cams', url: 'https://www.youtube.com/channel/UC0ZZNq6f8khQvqBSnNFQV4g', about: 'ocean beach cameras across the Hamptons', kind: 'cam' },
  hmpt: { id: 'UCp2wwvvhIxKlh44p7tH-s_w', name: 'Hamptons.com', url: 'https://www.youtube.com/channel/UCp2wwvvhIxKlh44p7tH-s_w', about: 'Hamptons beach and harbor cameras', kind: 'cam' },
  hbay: { id: 'UCx7zzwIrKhGT3ybapASPXAQ', name: 'Hamptons Bay & Harbor Cams', url: 'https://www.youtube.com/channel/UCx7zzwIrKhGT3ybapASPXAQ', about: 'Hampton Bays and Montauk cameras', kind: 'cam' },
  erdm: { id: 'UCZcwNw0XY08aump35U1UDkw', name: 'Erdman Video Systems', url: 'https://www.youtube.com/channel/UCZcwNw0XY08aump35U1UDkw', about: 'an East Hampton beach camera', kind: 'cam' },
  ptnk: { id: 'UC1cKxKlsgtRVEZI7VVNBTTQ', name: 'Potunk Point', url: 'https://www.youtube.com/channel/UC1cKxKlsgtRVEZI7VVNBTTQ', about: 'a Moriches Bay camera', kind: 'cam' },
  tide: { id: 'UChPf56ZJZFIYB7jbxTmf3Zw', name: 'Tides Beach', url: 'https://www.youtube.com/channel/UChPf56ZJZFIYB7jbxTmf3Zw', about: 'a Long Island Sound beach camera', kind: 'cam' },
  pjwi: { id: 'UCFwyYFVlW5y8X0sy_-f-0yw', name: 'pjwinstalls', url: 'https://www.youtube.com/channel/UCFwyYFVlW5y8X0sy_-f-0yw', about: 'a Great South Bay camera', kind: 'cam' },
  toby: { id: 'UCQY024kp7zb5Ejogq2dhWUg', name: 'Town of Oyster Bay', url: 'https://www.youtube.com/channel/UCQY024kp7zb5Ejogq2dhWUg', about: 'the town’s Tobay Beach camera', kind: 'cam' },
  frpt: { id: 'UC5c-kvOiOreC3Hn-thkqspw', name: 'Village of Freeport', url: 'https://www.youtube.com/channel/UC5c-kvOiOreC3Hn-thkqspw', about: 'the Nautical Mile camera', kind: 'cam' },
  gwbt: { id: 'UC0oDhoZzlJOQ7ABv3alrJEQ', name: 'GWB Live Traffic Cam', url: 'https://www.youtube.com/channel/UC0oDhoZzlJOQ7ABv3alrJEQ', about: 'a George Washington Bridge camera', kind: 'cam' },
  stgt: { id: 'UCp1ojgNJ8mNWdMDsdcMRA2Q', name: 'St. George Tower', url: 'https://www.youtube.com/channel/UCp1ojgNJ8mNWdMDsdcMRA2Q', about: 'a Lower Manhattan skyline camera', kind: 'cam' },
  bkwf: { id: 'UCVPMAdvP_2BvrBr3JnB1gPw', name: 'Brooklyn Waterfront Cams', url: 'https://www.youtube.com/channel/UCVPMAdvP_2BvrBr3JnB1gPw', about: 'East River skyline cameras', kind: 'cam' },
  romn: { id: 'UCnaT3HmPZJcBdIhNh1H3EWQ', name: 'RomNYC', url: 'https://www.youtube.com/channel/UCnaT3HmPZJcBdIhNh1H3EWQ', about: 'a Manhattan skyline camera from Queens', kind: 'cam' },
  cnev: { id: 'UCTtqzzGVBuwkACkLPau0GTQ', name: 'Craig Nevill-Manning', url: 'https://www.youtube.com/channel/UCTtqzzGVBuwkACkLPau0GTQ', about: 'a Hudson River camera', kind: 'cam' },
  oswg: { id: 'UCjT8M8obAxha1gSyAxLSaqw', name: 'SUNY Oswego', url: 'https://www.youtube.com/channel/UCjT8M8obAxha1gSyAxLSaqw', about: 'a Lake Ontario camera', kind: 'cam' },
  wfld: { id: 'UC6G-n9iN-lXSOSVmYwC52dQ', name: 'Town of Westfield, NY', url: 'https://www.youtube.com/channel/UC6G-n9iN-lXSOSVmYwC52dQ', about: 'the Barcelona Harbor camera', kind: 'cam' },
  pbrg: { id: 'UCQYD2m67h_Y85VD6t3LHcsQ', name: 'Peace Bridge Authority', url: 'https://www.youtube.com/channel/UCQYD2m67h_Y85VD6t3LHcsQ', about: 'Peace Bridge traffic cameras', kind: 'cam' },
  bsls: { id: 'UC9Vpdl7WbXchXZRt5tXPjkg', name: 'Buffalo Stadium Live', url: 'https://www.youtube.com/channel/UC9Vpdl7WbXchXZRt5tXPjkg', about: 'a Highmark Stadium camera', kind: 'cam' },
  yyc: { id: 'UCF9xjtBWPmI9vLNRGbdmtJQ', name: 'Youngstown Yacht Club', url: 'https://www.youtube.com/channel/UCF9xjtBWPmI9vLNRGbdmtJQ', about: 'a lower Niagara River camera', kind: 'cam' },
  axby: { id: 'UCSJ2YAapD9w3rYhDKgp9GeA', name: 'Alexandria Bay Chamber of Commerce', url: 'https://www.youtube.com/channel/UCSJ2YAapD9w3rYhDKgp9GeA', about: 'Thousand Islands cameras', kind: 'cam' },
  nnyl: { id: 'UCr7fDhVsKZw-Gayfgdl0jfg', name: 'nny.live', url: 'https://www.youtube.com/channel/UCr7fDhVsKZw-Gayfgdl0jfg', about: 'North Country cameras', kind: 'cam' },
  ausa: { id: 'UCMtmjdcTIEvVkhQbSlBKJ-A', name: 'Ausable Freshwater Center', url: 'https://www.youtube.com/channel/UCMtmjdcTIEvVkhQbSlBKJ-A', about: 'a Mirror Lake camera', kind: 'cam' },
  asrc: { id: 'UCJv09ORElZRBW_2upBAW0Ig', name: 'UAlbany Atmospheric Sciences Research Center', url: 'https://www.youtube.com/channel/UCJv09ORElZRBW_2upBAW0Ig', about: 'the Whiteface Mountain Field Station camera', kind: 'cam' },
  psmc: { id: 'UCQOdoPBIWtEfSkHnIBymb7A', name: 'Paul Smith’s College', url: 'https://www.youtube.com/channel/UCQOdoPBIWtEfSkHnIBymb7A', about: 'Adirondack cameras', kind: 'cam' },
  bhmr: { id: 'UCc8I291isx67uwolejV0lwA', name: 'Bridgeview Harbour Marina', url: 'https://www.youtube.com/channel/UCc8I291isx67uwolejV0lwA', about: 'a Lake Champlain camera', kind: 'cam' },
  tase: { id: 'UC3tMdjhsqPmxmIF92ECuWZw', name: 'TAS Electronics', url: 'https://www.youtube.com/channel/UC3tMdjhsqPmxmIF92ECuWZw', about: 'Mohawk Valley and Old Forge cameras', kind: 'cam' },
  ithc: { id: 'UCSbIZgyP9jW_3LK86oRSx5g', name: 'Ithaca College', url: 'https://www.youtube.com/channel/UCSbIZgyP9jW_3LK86oRSx5g', about: 'a campus camera', kind: 'cam' },
  pkog: { id: 'UCyjj52L85ExcToCfCup__Jg', name: 'Perdido Key OG', url: 'https://www.youtube.com/channel/UCyjj52L85ExcToCfCup__Jg', about: 'a Perdido Key beach camera', kind: 'cam' },
  sria: { id: 'UCC04nMAlJcTwsNUP4F3h2gw', name: 'Santa Rosa Island Authority', url: 'https://www.youtube.com/channel/UCC04nMAlJcTwsNUP4F3h2gw', about: 'Pensacola Beach cameras', kind: 'cam' },
  nvbp: { id: 'UClhCuebiP1AXXMxsYreHibw', name: 'Navarre Beach Pier Live', url: 'https://www.youtube.com/channel/UClhCuebiP1AXXMxsYreHibw', about: 'Navarre Beach Pier cameras', kind: 'cam' },
  wynd: { id: 'UClInMt1BNl9iBLl8HCLvcKA', name: 'Wyndham Garden Fort Walton Beach', url: 'https://www.youtube.com/channel/UClInMt1BNl9iBLl8HCLvcKA', about: 'an Okaloosa Island beach camera', kind: 'cam' },
  w850: { id: 'UCDkaIU5WY1sBMrFFb8BIHyw', name: 'CybernautsIT', url: 'https://www.youtube.com/channel/UCDkaIU5WY1sBMrFFb8BIHyw', about: 'a Boggy Bayou camera', kind: 'cam' },
  dbch: { id: 'UC-G2YE1oV4v4Fk9Sr2odxaQ', name: 'Destin Beach Cams', url: 'https://www.youtube.com/channel/UC-G2YE1oV4v4Fk9Sr2odxaQ', about: 'Destin and Miramar Beach cameras', kind: 'cam' },
  btpc: { id: 'UC9-7NK79k1yRDvY6w2QHw8w', name: 'Beach TV Panama City Beach', url: 'https://www.youtube.com/channel/UC9-7NK79k1yRDvY6w2QHw8w', about: 'Panhandle beach and harbor cameras', kind: 'cam' },
  sv1: { id: 'UCdoZbBQo4_TaCTRFHn_qSog', name: 'Secure Vision', url: 'https://www.youtube.com/channel/UCdoZbBQo4_TaCTRFHn_qSog', about: 'Panhandle beach cameras', kind: 'cam' },
  ldv: { id: 'UCzdWPo-cHlPs4DPvpIH9Z3w', name: 'La Dolce Vita Beach Service', url: 'https://www.youtube.com/channel/UCzdWPo-cHlPs4DPvpIH9Z3w', about: 'Destin-area beach cameras', kind: 'cam' },
  enco: { id: 'UCAGUjQZXddG8ZVBBCNKP70Q', name: 'ENCO Electronic Systems', url: 'https://www.youtube.com/channel/UCAGUjQZXddG8ZVBBCNKP70Q', about: 'Gulf Coast beach cameras', kind: 'cam' },
  lbcr: { id: 'UCI-kn_qBWAwygzm5P5DCxNA', name: 'Laguna Beach Christian Retreat', url: 'https://www.youtube.com/channel/UCI-kn_qBWAwygzm5P5DCxNA', about: 'a beach camera', kind: 'cam' },
  surf: { id: 'UCGKOoJhHZiQhDyfvaZ8aAYw', name: 'The Surf Station', url: 'https://www.youtube.com/channel/UCGKOoJhHZiQhDyfvaZ8aAYw', about: 'St. Augustine surf cameras', kind: 'cam' },
  fa1a: { id: 'UC_0XgSLP4kJWRtrHfaikZyg', name: 'FlaglerA1A', url: 'https://www.youtube.com/channel/UC_0XgSLP4kJWRtrHfaikZyg', about: 'a Flagler Beach Pier camera', kind: 'cam' },
  vol: { id: 'UCjYc5xAEWCYIcqG1-KC9nZQ', name: 'Volusia Beaches', url: 'https://www.youtube.com/channel/UCjYc5xAEWCYIcqG1-KC9nZQ', about: 'Volusia County’s beach cameras', kind: 'cam' },
  hfxr: { id: 'UCCcAoE2qKUbbX5d_cuTURXw', name: 'Daytona Beach Live Cam', url: 'https://www.youtube.com/channel/UCCcAoE2qKUbbX5d_cuTURXw', about: 'a Halifax River camera', kind: 'cam' },
  lpad: { id: 'UCFwMITSkc1Fms6PoJoh1OUQ', name: 'Avid Space (LabPadre)', url: 'https://www.youtube.com/channel/UCFwMITSkc1Fms6PoJoh1OUQ', about: 'spaceport cameras', kind: 'cam' },
  afar: { id: 'UCaG0IHN1RMOZ4-U3wDXAkwA', name: 'afarTV', url: 'https://www.youtube.com/channel/UCaG0IHN1RMOZ4-U3wDXAkwA', about: 'an Indian River camera', kind: 'cam' },
  mycf: { id: 'UCh1g9b_eadGAAax9z6iWUjg', name: 'Melbourne Yacht Club', url: 'https://www.youtube.com/channel/UCh1g9b_eadGAAax9z6iWUjg', about: 'a yacht basin camera', kind: 'cam' },
  stua: { id: 'UCL_Pe20HICTxJsTB5O5g8Yg', name: 'Stuart WebCam', url: 'https://www.youtube.com/channel/UCL_Pe20HICTxJsTB5O5g8Yg', about: 'a downtown Stuart camera', kind: 'cam' },
  jrc2: { id: 'UC905qvq_oFNH70BlYYqS1Lg', name: 'Jupiter Reef Club', url: 'https://www.youtube.com/channel/UC905qvq_oFNH70BlYYqS1Lg', about: 'a Jupiter beach camera', kind: 'cam' },
  brea: { id: 'UCuCOIvZ4KJKEIDnQL3AloNw', name: 'B Realtors', url: 'https://www.youtube.com/channel/UCuCOIvZ4KJKEIDnQL3AloNw', about: 'a Lake Wyman camera', kind: 'cam' },
  dfbl: { id: 'UCGOxU-8iNOeoG3a337shXoA', name: 'Deerfield Beach Live', url: 'https://www.youtube.com/channel/UCGOxU-8iNOeoG3a337shXoA', about: 'the city’s beach and pier cameras', kind: 'cam' },
  mias: { id: 'UCdsEwfQo1T490ZHYmWVSClQ', name: 'Marine Industries Association of South Florida', url: 'https://www.youtube.com/channel/UCdsEwfQo1T490ZHYmWVSClQ', about: 'New River cameras', kind: 'cam' },
  dnia: { id: 'UCpJ4goz4R_g2GqQHfixq3Xw', name: 'City of Dania Beach', url: 'https://www.youtube.com/channel/UCpJ4goz4R_g2GqQHfixq3Xw', about: 'the city’s pier camera', kind: 'cam' },
  rbh: { id: 'UCHJlV7Tx2J2-hrpzgt6N2pg', name: 'rbhalla01', url: 'https://www.youtube.com/channel/UCHJlV7Tx2J2-hrpzgt6N2pg', about: 'a Brickell skyline camera', kind: 'cam' },
  mrc: { id: 'UC_9dsRFZiS87yepdO4Qc9Ng', name: 'Miami River Camera', url: 'https://www.youtube.com/channel/UC_9dsRFZiS87yepdO4Qc9Ng', about: 'a Miami River camera', kind: 'cam' },
  snok: { id: 'UCSFrrg7k1zpt5JvQ96KjRqg', name: 'Snook’s Bayside', url: 'https://www.youtube.com/channel/UCSFrrg7k1zpt5JvQ96KjRqg', about: 'a Florida Bay camera', kind: 'cam' },
  lazy: { id: 'UCPdDNVBL_WBd6X2Wt8DuIDA', name: 'Lazy Days Islamorada', url: 'https://www.youtube.com/channel/UCPdDNVBL_WBd6X2Wt8DuIDA', about: 'an oceanside camera', kind: 'cam' },
  smk: { id: 'UCKqPos9_Fe58ZvDXzVPzFDQ', name: 'Seek Middle Keys', url: 'https://www.youtube.com/channel/UCKqPos9_Fe58ZvDXzVPzFDQ', about: 'Marathon cameras', kind: 'cam' },
  sfk: { id: 'UC-KS6AGW3J43aFF-KOQ6VAw', name: 'Seek Florida Keys', url: 'https://www.youtube.com/channel/UC-KS6AGW3J43aFF-KOQ6VAw', about: 'Florida Keys cameras', kind: 'cam' },
  skw: { id: 'UCL9JWWZ_e6D-cUNVP4mAtRw', name: 'Seek Key West', url: 'https://www.youtube.com/channel/UCL9JWWZ_e6D-cUNVP4mAtRw', about: 'Key West cameras', kind: 'cam' },
  pikw: { id: 'UC6LtdFfeq_8pnrnhiLgYOvw', name: 'Party In Key West', url: 'https://www.youtube.com/channel/UC6LtdFfeq_8pnrnhiLgYOvw', about: 'Key West cameras', kind: 'cam' },
  blcs: { id: 'UC6RbL0ZAyA_rc__Acbqh2mw', name: 'BLC Streams', url: 'https://www.youtube.com/channel/UC6RbL0ZAyA_rc__Acbqh2mw', about: 'Florida port and waterway cameras', kind: 'cam' },
  cpwx: { id: 'UCaC0jy_4ICZAkG-v596FfHg', name: 'Cape Weather', url: 'https://www.youtube.com/channel/UCaC0jy_4ICZAkG-v596FfHg', about: 'Pine Island cameras', kind: 'cam' },
  vfm: { id: 'UCFwcRt5FpEFCx8lcw4EIN2w', name: 'Visit Fort Myers', url: 'https://www.youtube.com/channel/UCFwcRt5FpEFCx8lcw4EIN2w', about: 'Fort Myers and Sanibel cameras', kind: 'cam' },
  mvfm: { id: 'UCeYgipfMsfisw0XxXVzbyOA', name: 'Margaritaville Fort Myers Beach', url: 'https://www.youtube.com/channel/UCeYgipfMsfisw0XxXVzbyOA', about: 'Fort Myers Beach cameras', kind: 'cam' },
  sbl: { id: 'UCgPDwePWls1uuZx0109bWzg', name: 'Siesta Beach Live', url: 'https://www.youtube.com/channel/UCgPDwePWls1uuZx0109bWzg', about: 'a Siesta Beach camera', kind: 'cam' },
  scam: { id: 'UCUpFHGasL2cNAo2w70vwrSQ', name: 'Siesta Cam', url: 'https://www.youtube.com/channel/UCUpFHGasL2cNAo2w70vwrSQ', about: 'a Little Sarasota Bay camera', kind: 'cam' },
  clwb: { id: 'UCO2GE8hSiTUd96q5ER17bMA', name: 'Clearwater Beach Live', url: 'https://www.youtube.com/channel/UCO2GE8hSiTUd96q5ER17bMA', about: 'a Pier 60 camera', kind: 'cam' },
  // v3.218.0: the rest of the country, found through SeeTheView.com’s directory, each stream then checked on its operator’s own channel
  bsky: { id: 'UCU9B-ElyehvxMqNYbNWrvFQ', name: 'Big Sky Resort', url: 'https://www.youtube.com/channel/UCU9B-ElyehvxMqNYbNWrvFQ', about: 'Big Sky cameras', kind: 'cam' },
  sjh: { id: 'UCEpDjqeFIGTqHwk-uULx72Q', name: 'See Jackson Hole', url: 'https://www.youtube.com/channel/UCEpDjqeFIGTqHwk-uULx72Q', about: 'cameras across Jackson Hole and the Tetons', kind: 'cam' },
  udrv: { id: 'UCTkxSTO0A1d5_6_Nc4sVYtg', name: 'UDrive Tech LIVE Streaming', url: 'https://www.youtube.com/channel/UCTkxSTO0A1d5_6_Nc4sVYtg', about: 'Sturgis cameras', kind: 'cam' },
  katy: { id: 'UCTuEAr2E3-931Nw9hbRu1vg', name: 'Watertown Airport', url: 'https://www.youtube.com/channel/UCTuEAr2E3-931Nw9hbRu1vg', about: 'a Watertown camera', kind: 'cam' },
  dvr: { id: 'UCTqz2P_u5ewpc7ICo9p-TMg', name: 'Deer Valley Resort', url: 'https://www.youtube.com/channel/UCTqz2P_u5ewpc7ICo9p-TMg', about: 'Park City cameras', kind: 'cam' },
  stein: { id: 'UChcvCfBBcQBnMGets8Efn7g', name: 'Stein Eriksen Lodge', url: 'https://www.youtube.com/channel/UChcvCfBBcQBnMGets8Efn7g', about: 'a Park City camera', kind: 'cam' },
  gtnp: { id: 'UCIT3ldurhJKtHFQgXCf74AQ', name: 'Grand Teton National Park Foundation', url: 'https://www.youtube.com/channel/UCIT3ldurhJKtHFQgXCf74AQ', about: 'a Grand Teton National Park camera', kind: 'cam' },
  knbn: { id: 'UC0nPmL_egF5bW2oCeyjGIxw', name: 'NewsCenter1', url: 'https://www.youtube.com/channel/UC0nPmL_egF5bW2oCeyjGIxw', about: 'KNBN weather cameras', kind: 'cam' },
  sbt: { id: 'UCckNylOqeMamgtEpna8Osuw', name: 'Steamboat Resort', url: 'https://www.youtube.com/channel/UCckNylOqeMamgtEpna8Osuw', about: 'Steamboat Springs cameras', kind: 'cam' },
  bfc: { id: 'UC5MAh4oaj-qaComesvK88QQ', name: 'Boulder Flatiron Cam', url: 'https://www.youtube.com/channel/UC5MAh4oaj-qaComesvK88QQ', about: 'Boulder and Nederland cameras', kind: 'cam' },
  drgo: { id: 'UCp2al315554jIMEx0RBZBVA', name: 'City of Durango', url: 'https://www.youtube.com/channel/UCp2al315554jIMEx0RBZBVA', about: 'a Durango camera', kind: 'cam' },
  cslc: { id: 'UCebk6ysVXWjDs8U-T2PIUng', name: 'Colorado Springs Live Cam', url: 'https://www.youtube.com/channel/UCebk6ysVXWjDs8U-T2PIUng', about: 'a Falcon camera', kind: 'cam' },
  nvrs: { id: 'UCdqoCtm_6GM9_Vpd4YCFzEg', name: 'Never Summer Mountain Products', url: 'https://www.youtube.com/channel/UCdqoCtm_6GM9_Vpd4YCFzEg', about: 'a Grand Lake camera', kind: 'cam' },
  clc: { id: 'UCos7NZG5vxtRGtuAJeweKag', name: 'Colorado Live Cams', url: 'https://www.youtube.com/channel/UCos7NZG5vxtRGtuAJeweKag', about: 'a Pikes Peak camera', kind: 'cam' },
  glsn: { id: 'UCg8YZAknY6MY1bj1fa6oG6Q', name: 'Gilson TV', url: 'https://www.youtube.com/channel/UCg8YZAknY6MY1bj1fa6oG6Q', about: 'a Breckenridge camera', kind: 'cam' },
  tam: { id: 'UCgB-CdnRTkjbDx8HMkgVidw', name: 'Tamarack Resort', url: 'https://www.youtube.com/channel/UCgB-CdnRTkjbDx8HMkgVidw', about: 'Donnelly cameras', kind: 'cam' },
  wkdz: { id: 'UC2tCVaVLQb9Y143c_GqM2Dw', name: 'WKDZNEWS', url: 'https://www.youtube.com/channel/UC2tCVaVLQb9Y143c_GqM2Dw', about: 'Cadiz cameras', kind: 'cam' },
  und: { id: 'UCGHb2e0YrnQ6k9ZFxCLCRSQ', name: 'UND Atmospheric Sciences', url: 'https://www.youtube.com/channel/UCGHb2e0YrnQ6k9ZFxCLCRSQ', about: 'a Grand Forks camera', kind: 'cam' },
  mbch: { id: 'UC-swZgNLttjSb8yMRFCSmCg', name: 'Mt. Bachelor', url: 'https://www.youtube.com/channel/UC-swZgNLttjSb8yMRFCSmCg', about: 'Bend cameras', kind: 'cam' },
  afn: { id: 'UC4AoiIN2ErfWcE5-YyjDDIg', name: 'Ashland Fiber Network', url: 'https://www.youtube.com/channel/UC4AoiIN2ErfWcE5-YyjDDIg', about: 'Ashland cameras', kind: 'cam' },
  cnu: { id: 'UCxovy5qTcwjsyl3ETKAOgdg', name: 'Public Webcam', url: 'https://www.youtube.com/channel/UCxovy5qTcwjsyl3ETKAOgdg', about: 'a Newport News camera', kind: 'cam' },
  kiva: { id: 'UC6_6cFeaqaXe3y7P53ndSPA', name: 'Kiva Dunes Resort and Golf', url: 'https://www.youtube.com/channel/UC6_6cFeaqaXe3y7P53ndSPA', about: 'a Fort Morgan camera', kind: 'cam' },
  mspn: { id: 'UCJTTzETV9AfJYvTmCWO-3rQ', name: 'Alisa Collins', url: 'https://www.youtube.com/channel/UCJTTzETV9AfJYvTmCWO-3rQ', about: 'a Panama City Beach camera', kind: 'cam' },
  psav: { id: 'UCngk9QvbWSa3Gto7zD9xt2A', name: 'Patrick Malloy', url: 'https://www.youtube.com/channel/UCngk9QvbWSa3Gto7zD9xt2A', about: 'a Savannah camera', kind: 'cam' },
  lvsc: { id: 'UCdr9cCd_WQPlLCAUjNaoACg', name: 'LV Strip Cam', url: 'https://www.youtube.com/channel/UCdr9cCd_WQPlLCAUjNaoACg', about: 'a Las Vegas camera', kind: 'cam' },
  brdg: { id: 'UC0BAl7aBqi6PkNY9jfwWgxw', name: 'The Bridge Guy', url: 'https://www.youtube.com/channel/UC0BAl7aBqi6PkNY9jfwWgxw', about: 'a Honolulu camera', kind: 'cam' },
  ujph: { id: 'UCgexA0gpQd9I_Y3eHGwJDKw', name: 'uberjeph', url: 'https://www.youtube.com/channel/UCgexA0gpQd9I_Y3eHGwJDKw', about: 'a Honolulu camera', kind: 'cam' },
  cws: { id: 'UCYP2o52KVpbcd8Y23moa2KA', name: 'Carolina Webcam Streaming', url: 'https://www.youtube.com/channel/UCYP2o52KVpbcd8Y23moa2KA', about: 'Brunswick County beach cameras', kind: 'cam' },
  crow: { id: 'UC9THKyF-k-CYReVjc4rGDSQ', name: 'Crow’s Nest Live Cams', url: 'https://www.youtube.com/channel/UC9THKyF-k-CYReVjc4rGDSQ', about: 'cameras in Ohio and the Carolinas', kind: 'cam' },
  rdsv: { id: 'UCylkVzaYTj-_jzEafsTr7rg', name: 'City of Reidsville NC', url: 'https://www.youtube.com/channel/UCylkVzaYTj-_jzEafsTr7rg', about: 'a Reidsville camera', kind: 'cam' },
  bunc: { id: 'UCbLf80mjuSlo7UkGmsNqduQ', name: 'Buncombe County Government', url: 'https://www.youtube.com/channel/UCbLf80mjuSlo7UkGmsNqduQ', about: 'an Asheville camera', kind: 'cam' },
  lnyc: { id: 'UCl-jE-EBdE2z6KZ8ty9A0uA', name: 'Lake Norman Yacht Club', url: 'https://www.youtube.com/channel/UCl-jE-EBdE2z6KZ8ty9A0uA', about: 'a Mooresville camera', kind: 'cam' },
  sboh: { id: 'UCyCEeUC3SHdsMP_3bLaYv4w', name: 'Surfside Beach Oceanfront Hotel', url: 'https://www.youtube.com/channel/UCyCEeUC3SHdsMP_3bLaYv4w', about: 'a Surfside Beach camera', kind: 'cam' },
  vmb: { id: 'UCUqP3f8JxvTVfAv-2L5NE6g', name: 'Vacation Myrtle Beach', url: 'https://www.youtube.com/channel/UCUqP3f8JxvTVfAv-2L5NE6g', about: 'Myrtle Beach resort cameras', kind: 'cam' },
  gsp: { id: 'UC5XztD8QaQwqkrBb-RyGvbQ', name: 'Gatlinburg SkyPark', url: 'https://www.youtube.com/channel/UC5XztD8QaQwqkrBb-RyGvbQ', about: 'a Gatlinburg camera', kind: 'cam' },
  putn: { id: 'UC2D4OD-kL2jUOtpY0KHktFA', name: 'Putnam County TN Government', url: 'https://www.youtube.com/channel/UC2D4OD-kL2jUOtpY0KHktFA', about: 'Cookeville cameras', kind: 'cam' },
  prow: { id: 'UCtYsvC0X0heHxF-IUtsQzTQ', name: 'ProwatercraftCOM', url: 'https://www.youtube.com/channel/UCtYsvC0X0heHxF-IUtsQzTQ', about: 'Lake Havasu cameras', kind: 'cam' },
  xins: { id: 'UCpb2CEZ66mLTsqIgLY-bgqg', name: 'XINSURANCE Sports', url: 'https://www.youtube.com/channel/UCpb2CEZ66mLTsqIgLY-bgqg', about: 'a Page camera', kind: 'cam' },
  benw: { id: 'UCBzSn68wGn7qYlWjLgjB7MA', name: 'Benny', url: 'https://www.youtube.com/channel/UCBzSn68wGn7qYlWjLgjB7MA', about: 'an Arizona mountain camera', kind: 'cam' },
  swrc: { id: 'UCxaKME3e34j3aTESZZ3h7Sg', name: 'SouthWest RailCams', url: 'https://www.youtube.com/channel/UCxaKME3e34j3aTESZZ3h7Sg', about: 'railcams', kind: 'cam' },
  srbc: { id: 'UCHUUeq9SuSyKN6pkVh0Gk7A', name: 'Susquehanna River Basin Commission', url: 'https://www.youtube.com/channel/UCHUUeq9SuSyKN6pkVh0Gk7A', about: 'a Harrisburg camera', kind: 'cam' },
  york: { id: 'UCHJ2d4ZB9Jil1FBXrXmqxoQ', name: 'Connecting the Drops', url: 'https://www.youtube.com/channel/UCHJ2d4ZB9Jil1FBXrXmqxoQ', about: 'a York camera', kind: 'cam' },
  fall: { id: 'UC8fK-SBpN1jaSGDV7a8gdLw', name: 'Fallingwater', url: 'https://www.youtube.com/channel/UC8fK-SBpN1jaSGDV7a8gdLw', about: 'a Mill Run camera', kind: 'cam' },
  stv: { id: 'UCgdlk7PQsIV1sjW8QYCKEDQ', name: 'SeeThisView-Battleship NJ', url: 'https://www.youtube.com/channel/UCgdlk7PQsIV1sjW8QYCKEDQ', about: 'shore and island cameras', kind: 'cam' },
  stmc: { id: 'UCiSI6H9qABMMGIO1pmzjEFg', name: 'St. Michaels Cam Live Stream', url: 'https://www.youtube.com/channel/UCiSI6H9qABMMGIO1pmzjEFg', about: 'a St. Michaels camera', kind: 'cam' },
  rehp: { id: 'UCvb1J8D2T6ZlOnbLbAZ0YOA', name: 'Rehoboth Boardwalk Cam', url: 'https://www.youtube.com/channel/UCvb1J8D2T6ZlOnbLbAZ0YOA', about: 'a Rehoboth Beach camera', kind: 'cam' },
  irsh: { id: 'UCNwgTch6iHI1LcM5Nt4xlDg', name: 'Irish Eyes Weather Camera', url: 'https://www.youtube.com/channel/UCNwgTch6iHI1LcM5Nt4xlDg', about: 'a Lewes camera', kind: 'cam' },
  pofh: { id: 'UCwYQ0fEcfhpVdmzVF2jr2gA', name: 'Port of Friday Harbor', url: 'https://www.youtube.com/channel/UCwYQ0fEcfhpVdmzVF2jr2gA', about: 'a Friday Harbor camera', kind: 'cam' },
  pobl: { id: 'UCjNJAPY2b_AvIuRwCrufI0A', name: 'Port of Bellingham', url: 'https://www.youtube.com/channel/UCjNJAPY2b_AvIuRwCrufI0A', about: 'a Bellingham camera', kind: 'cam' },
  pvty: { id: 'UCb4tPLSxud920NTu_Ox3oIg', name: 'Poverty Bay Live Cam', url: 'https://www.youtube.com/channel/UCb4tPLSxud920NTu_Ox3oIg', about: 'a Federal Way camera', kind: 'cam' },
  msnr: { id: 'UCGfvmaJaYd2tKs-mtkZswpg', name: 'Mission Ridge (Ski Area)', url: 'https://www.youtube.com/channel/UCGfvmaJaYd2tKs-mtkZswpg', about: 'ski-area cameras', kind: 'cam' },
  vchl: { id: 'UC4v5XLnIUGVk2mDrXYbkI-w', name: 'Visit Chelan County', url: 'https://www.youtube.com/channel/UC4v5XLnIUGVk2mDrXYbkI-w', about: 'cameras in Chelan County', kind: 'cam' },
  snoq: { id: 'UCKEFryZlrSRBFJ_EyPEOI6A', name: 'The Summit at Snoqualmie', url: 'https://www.youtube.com/channel/UCKEFryZlrSRBFJ_EyPEOI6A', about: 'ski-area cameras', kind: 'cam' },
  mvr: { id: 'UCjhw-jbFajkJTGCDDlXCZ3Q', name: 'USACE Rock Island District', url: 'https://www.youtube.com/channel/UCjhw-jbFajkJTGCDDlXCZ3Q', about: 'a Rock Island camera', kind: 'cam' },
  glv: { id: 'UCTprn7AEnBMwRwkhs9jUFTg', name: 'Galveston TV', url: 'https://www.youtube.com/channel/UCTprn7AEnBMwRwkhs9jUFTg', about: 'Galveston cameras', kind: 'cam' },
  spi: { id: 'UC7KUFEpqlSDLWewaBjr6a8w', name: 'South Padre Island', url: 'https://www.youtube.com/channel/UC7KUFEpqlSDLWewaBjr6a8w', about: 'South Padre Island beach cameras', kind: 'cam' },
  spsc: { id: 'UCDkP5NWUhfHXZNhcGr2G2pQ', name: 'South Padre Surf Company', url: 'https://www.youtube.com/channel/UCDkP5NWUhfHXZNhcGr2G2pQ', about: 'a South Padre Island camera', kind: 'cam' },
  drio: { id: 'UCKggdk4rcwVhzSdhEEhmaNw', name: 'Live Cam Del Rio-Acuña', url: 'https://www.youtube.com/channel/UCKggdk4rcwVhzSdhEEhmaNw', about: 'a Del Rio camera', kind: 'cam' },
  fpfc: { id: 'UCfulDPjKRU81YWWdtFpivEg', name: 'Fideicomiso de Puentes Fronterizos de Chihuahua', url: 'https://www.youtube.com/channel/UCfulDPjKRU81YWWdtFpivEg', about: 'an El Paso border bridge camera', kind: 'cam' },
  stah: { id: 'UCHhmOa8h4O5V4VZPJSRuxJQ', name: 'SeeTahoe', url: 'https://www.youtube.com/channel/UCHhmOa8h4O5V4VZPJSRuxJQ', about: 'South Lake Tahoe cameras', kind: 'cam' },
  bvmr: { id: 'UCUkUYwxBPVcWKUQSQLldbqA', name: 'Bear Valley Mountain Resort', url: 'https://www.youtube.com/channel/UCUkUYwxBPVcWKUQSQLldbqA', about: 'a Bear Valley camera', kind: 'cam' },
  dodg: { id: 'UCNyP8dBvXyHFKI_NxNWgBSg', name: 'Dodge Ridge Mountain Resort', url: 'https://www.youtube.com/channel/UCNyP8dBvXyHFKI_NxNWgBSg', about: 'ski-area cameras', kind: 'cam' },
  mthi: { id: 'UChP_bnv9cDFZWfVKw3iBwRQ', name: 'Mountain High', url: 'https://www.youtube.com/channel/UChP_bnv9cDFZWfVKw3iBwRQ', about: 'ski-area cameras', kind: 'cam' },
  pali: { id: 'UCaoot-UaT_POsnUQ7MXnq8w', name: 'Palisades Tahoe', url: 'https://www.youtube.com/channel/UCaoot-UaT_POsnUQ7MXnq8w', about: 'Palisades Tahoe cameras', kind: 'cam' },
  mmth: { id: 'UC1zpFX74WEG2b7xa7fD22kw', name: 'Mammoth Mountain', url: 'https://www.youtube.com/channel/UC1zpFX74WEG2b7xa7fD22kw', about: 'Mammoth Lakes cameras', kind: 'cam' },
  mmlc: { id: 'UCXFsZ8ehn7Mr12fGhEhc1aw', name: 'Mammoth Live Cams', url: 'https://www.youtube.com/channel/UCXFsZ8ehn7Mr12fGhEhc1aw', about: 'a June Lake camera', kind: 'cam' },
  trin: { id: 'UCNYdL7-9PEk0rhCHzquQP8Q', name: 'Trinidad Harbor Live Webcam', url: 'https://www.youtube.com/channel/UCNYdL7-9PEk0rhCHzquQP8Q', about: 'a Trinidad camera', kind: 'cam' },
  cohb: { id: 'UCqaosllyy3vU5eHadlDShpg', name: 'City of Huntington Beach', url: 'https://www.youtube.com/channel/UCqaosllyy3vU5eHadlDShpg', about: 'a Huntington Beach camera', kind: 'cam' },
  ewl: { id: 'UCdMUgj9aXg5rBjw3ep8R7Pg', name: 'Earth Watch Live', url: 'https://www.youtube.com/channel/UCdMUgj9aXg5rBjw3ep8R7Pg', about: 'San Diego County beach cameras', kind: 'cam' },
  horn: { id: 'UCTIuhsbotXQGmhLgmcRYVCQ', name: 'Tristan Horn', url: 'https://www.youtube.com/channel/UCTIuhsbotXQGmhLgmcRYVCQ', about: 'a Daly City camera', kind: 'cam' },
  c20: { id: 'UC5VszwtxcvKXiXfNXRMI70Q', name: 'CODE 20 LIVE CAMS', url: 'https://www.youtube.com/channel/UC5VszwtxcvKXiXfNXRMI70Q', about: 'a Seal Beach camera', kind: 'cam' },
  angl: { id: 'UCpRhUdXVlkq-444rwmLu3nQ', name: 'Angel Island', url: 'https://www.youtube.com/channel/UCpRhUdXVlkq-444rwmLu3nQ', about: 'an Angel Island camera', kind: 'cam' },
  strw: { id: 'UCqsvqJ5glbznXUMs1_XxeXg', name: 'Strawberry General Store', url: 'https://www.youtube.com/channel/UCqsvqJ5glbznXUMs1_XxeXg', about: 'a Strawberry camera', kind: 'cam' },
  rwyr: { id: 'UCJefXtw4TX35_4Nt-HJcINw', name: 'Ready When You’re Ready', url: 'https://www.youtube.com/channel/UCJefXtw4TX35_4Nt-HJcINw', about: 'a Los Angeles camera', kind: 'cam' },
  srfv: { id: 'UCb9l_tMje_158WFOEkQ_bcA', name: 'The Surfers View', url: 'https://www.youtube.com/channel/UCb9l_tMje_158WFOEkQ_bcA', about: 'a Manhattan Beach camera', kind: 'cam' },
  exbs: { id: 'UCJRuk-FJ6dzX0MOpnd0UDCg', name: 'explore.org Big Surf', url: 'https://www.youtube.com/channel/UCJRuk-FJ6dzX0MOpnd0UDCg', about: 'explore.org’s Pacific coast cameras', kind: 'cam' },
  calac: { id: 'UCZvXaNYIcapCEcaJe_2cP7A', name: 'California Academy of Sciences', url: 'https://www.youtube.com/channel/UCZvXaNYIcapCEcaJe_2cP7A', about: 'a Farallon Islands camera', kind: 'cam' },
  sdnc: { id: 'UCC9wu1Ye9n-QtTDXVCAVudQ', name: 'SkyDance SkyDiving', url: 'https://www.youtube.com/channel/UCC9wu1Ye9n-QtTDXVCAVudQ', about: 'a Davis camera', kind: 'cam' },
  dtla: { id: 'UCuGJHbJLvVW2JqKNzhBSu6g', name: 'DTLA Live Feed', url: 'https://www.youtube.com/channel/UCuGJHbJLvVW2JqKNzhBSu6g', about: 'a Los Angeles camera', kind: 'cam' },
  lmb: { id: 'UCfE8Al-UWpwUFwa78mrYPVQ', name: 'Linda Mar Beach Cam', url: 'https://www.youtube.com/channel/UCfE8Al-UWpwUFwa78mrYPVQ', about: 'a Pacifica camera', kind: 'cam' },
  rrph: { id: 'UCYiCCZin0P_evnq3y1TOjzQ', name: 'RRphotographer', url: 'https://www.youtube.com/channel/UCYiCCZin0P_evnq3y1TOjzQ', about: 'railcams in California and Nevada', kind: 'cam' },
  stim: { id: 'UC1ia-zIvH6uuHAEfdNUEVqA', name: 'seethisview-italianmarket', url: 'https://www.youtube.com/channel/UC1ia-zIvH6uuHAEfdNUEVqA', about: 'Jersey Shore and Philadelphia cameras', kind: 'cam' },
  prom: { id: 'UCZCbSzf7EN3mpOSbMlaEHrA', name: 'Promenade Beach Club', url: 'https://www.youtube.com/channel/UCZCbSzf7EN3mpOSbMlaEHrA', about: 'a Sea Bright camera', kind: 'cam' },
  sicb: { id: 'UC0BaUi4Ob9uA1qKsF6N8D6Q', name: 'Sea Isle City Beach Patrol', url: 'https://www.youtube.com/channel/UC0BaUi4Ob9uA1qKsF6N8D6Q', about: 'a Sea Isle City camera', kind: 'cam' },
  abvh: { id: 'UCm2r0stvVekWQtvFtHVdCeQ', name: 'Above the Hook', url: 'https://www.youtube.com/channel/UCm2r0stvVekWQtvFtHVdCeQ', about: 'a Highlands camera', kind: 'cam' },
  sohv: { id: 'UCODo53NEfcGzaUkCJ_spvuA', name: 'City of South Haven', url: 'https://www.youtube.com/channel/UCODo53NEfcGzaUkCJ_spvuA', about: 'a South Haven camera', kind: 'cam' },
  boyn: { id: 'UC7VttfYTuBOxttd6r3imwIQ', name: 'Boyne Mountain Resort', url: 'https://www.youtube.com/channel/UC7VttfYTuBOxttd6r3imwIQ', about: 'Boyne Falls cameras', kind: 'cam' },
  hlnd: { id: 'UCxHjCizYKfcdm11CXs-LDIQ', name: 'The Highlands at Harbor Springs', url: 'https://www.youtube.com/channel/UCxHjCizYKfcdm11CXs-LDIQ', about: 'a Harbor Springs camera', kind: 'cam' },
  chvx: { id: 'UCVcXIDytvkhJibfTwqwwzNQ', name: 'CharlevoixCam', url: 'https://www.youtube.com/channel/UCVcXIDytvkhJibfTwqwwzNQ', about: 'Charlevoix cameras', kind: 'cam' },
  cove: { id: 'UCWtwhsqQXogkkQEFBrFwwRA', name: 'The Cove', url: 'https://www.youtube.com/channel/UCWtwhsqQXogkkQEFBrFwwRA', about: 'a Leland camera', kind: 'cam' },
  ibh: { id: 'UCQVAUXooxxt622jagBUqaSA', name: 'Inn at Bay Harbor', url: 'https://www.youtube.com/channel/UCQVAUXooxxt622jagBUqaSA', about: 'a Bay Harbor camera', kind: 'cam' },
  rivm: { id: 'UCfNWUHvOsckqB-h6OMZBUMg', name: 'Riviera Motel of Mackinaw City', url: 'https://www.youtube.com/channel/UCfNWUHvOsckqB-h6OMZBUMg', about: 'Mackinaw City cameras', kind: 'cam' },
  mbl: { id: 'UCntuVbxEMepzIVIBwZkjx0g', name: 'Mackinac Bridge Live', url: 'https://www.youtube.com/channel/UCntuVbxEMepzIVIBwZkjx0g', about: 'a Mackinaw City camera', kind: 'cam' },
  ocpr: { id: 'UCdBLVYYj9tA6YPmPOA9vXAg', name: 'Ottawa County Parks and Recreation', url: 'https://www.youtube.com/channel/UCdBLVYYj9tA6YPmPOA9vXAg', about: 'a Ferrysburg camera', kind: 'cam' },
  lscg: { id: 'UCpo6z15yPIZBiTbzTyr-3fA', name: 'Lake St. Clair Guide', url: 'https://www.youtube.com/channel/UCpo6z15yPIZBiTbzTyr-3fA', about: 'a Fair Haven camera', kind: 'cam' },
  mskg: { id: 'UCThT8gLH1awh16W6S1IYyqg', name: 'Muskegon Waterfront', url: 'https://www.youtube.com/channel/UCThT8gLH1awh16W6S1IYyqg', about: 'a North Muskegon camera', kind: 'cam' },
  vccm: { id: 'UCLOLrH5D-s7SxemqXgtoAgw', name: 'Visit Cook County MN', url: 'https://www.youtube.com/channel/UCLOLrH5D-s7SxemqXgtoAgw', about: 'a Grand Marais camera', kind: 'cam' },
  vwm: { id: 'UC5UwWocd9b4F-GdEyJ4SKxA', name: 'Vibe with Mike', url: 'https://www.youtube.com/channel/UC5UwWocd9b4F-GdEyJ4SKxA', about: 'a Duluth camera', kind: 'cam' },
  cidl: { id: 'UCkiqDO1CTcCyxlsGXnC8WvA', name: 'Camp Idlewood Live Cam', url: 'https://www.youtube.com/channel/UCkiqDO1CTcCyxlsGXnC8WvA', about: 'an International Falls camera', kind: 'cam' },
  vctk: { id: 'UCr7fjSFuXw19j04X2kE4z6A', name: 'VC Tech', url: 'https://www.youtube.com/channel/UCr7fjSFuXw19j04X2kE4z6A', about: 'a Grand Rapids camera', kind: 'cam' },
  gvl: { id: 'UCvdHcBZvpKUkdEkjvIajfCA', name: 'Grand View Lodge', url: 'https://www.youtube.com/channel/UCvdHcBZvpKUkdEkjvIajfCA', about: 'a Nisswa camera', kind: 'cam' },
  trp: { id: 'UC1rns9F-g8PDChqPc17U-Xw', name: 'Three Rivers Parks', url: 'https://www.youtube.com/channel/UC1rns9F-g8PDChqPc17U-Xw', about: 'a Hyland Hills camera', kind: 'cam' },
  exnl: { id: 'UCUtGnX65osNPQ98Y3-SSgpg', name: 'explore.org Nature Cams', url: 'https://www.youtube.com/channel/UCUtGnX65osNPQ98Y3-SSgpg', about: 'explore.org’s Mission Mountains camera', kind: 'cam' },
  velk: { id: 'UCaSixdqfePfEB9vCUhv0ZEQ', name: 'Visit Elk City OK', url: 'https://www.youtube.com/channel/UCaSixdqfePfEB9vCUhv0ZEQ', about: 'Elk City cameras', kind: 'cam' },
  vldz: { id: 'UCDdKMhG5rebdT_PmpTdAm2w', name: 'City of Valdez, Alaska', url: 'https://www.youtube.com/channel/UCDdKMhG5rebdT_PmpTdAm2w', about: 'a Valdez camera', kind: 'cam' },
  alco: { id: 'UCuUN9emeGbnhV-UrrSEQ8mA', name: 'Access LaPorte County Media', url: 'https://www.youtube.com/channel/UCuUN9emeGbnhV-UrrSEQ8mA', about: 'a Michigan City camera', kind: 'cam' },
  irc: { id: 'UCrDi5CITB3O5yTK_9hi7smw', name: 'Iron Rail Cams', url: 'https://www.youtube.com/channel/UCrDi5CITB3O5yTK_9hi7smw', about: 'railcams in the South and Pennsylvania', kind: 'cam' },
  rstm: { id: 'UC-bPJdfIq5zqIP_PQ7rUJaA', name: 'Railstream', url: 'https://www.youtube.com/channel/UC-bPJdfIq5zqIP_PQ7rUJaA', about: 'an Atlanta camera', kind: 'cam' },
  ltrn: { id: 'UCWe6K8h_5sXGCnzvt-exu8Q', name: 'LIVE Trains', url: 'https://www.youtube.com/channel/UCWe6K8h_5sXGCnzvt-exu8Q', about: 'railcams', kind: 'cam' },
  // v3.234.0: a second nationwide search, by state and by the metro areas that had no live camera within 25 miles; each stream read on its operator’s own channel
  blz: { id: 'UCyKiMMruDhKyvkDpn-i8JZA', name: 'BlazeCams', url: 'https://www.youtube.com/channel/UCyKiMMruDhKyvkDpn-i8JZA', about: 'weather and sky cameras in Arkansas', kind: 'cam' },
  eoa: { id: 'UClvUWpwNe1flZNx2_vxrjHA', name: 'EOAliveTV', url: 'https://www.youtube.com/channel/UClvUWpwNe1flZNx2_vxrjHA', about: 'a weather camera in La Grande', kind: 'cam' },
  stjk: { id: 'UCqExEuOdzJWStrExSmv8d-g', name: 'Startup Junkie', url: 'https://www.youtube.com/channel/UCqExEuOdzJWStrExSmv8d-g', about: 'a camera on the Fayetteville square', kind: 'cam' },
  omra: { id: 'UCvDRnpw1mGL2MX0RM1Hwa2Q', name: 'Oklahoma Model Railroad Association', url: 'https://www.youtube.com/channel/UCvDRnpw1mGL2MX0RM1Hwa2Q', about: 'a camera in Oklahoma City', kind: 'cam' },
  wdwd: { id: 'UCxciwKaHwvKJ6DbgxeLfqxg', name: 'Visit Woodward', url: 'https://www.youtube.com/channel/UCxciwKaHwvKJ6DbgxeLfqxg', about: 'a camera on downtown Woodward', kind: 'cam' },
  kfdx: { id: 'UC1_tbS2W2Pn2cAhnxiDAa2w', name: 'KFDX and KJTL', url: 'https://www.youtube.com/channel/UC1_tbS2W2Pn2cAhnxiDAa2w', about: 'TV station cameras in Texoma', kind: 'cam' },
  tabr: { id: 'UC5hEYiIzYABiMThMhPj12tQ', name: 'Tabor College', url: 'https://www.youtube.com/channel/UC5hEYiIzYABiMThMhPj12tQ', about: 'a campus camera in Hillsboro', kind: 'cam' },
  wsut: { id: 'UC71j6am53VXXteMIBsHpPbQ', name: 'Wichita State University', url: 'https://www.youtube.com/channel/UC71j6am53VXXteMIBsHpPbQ', about: 'a campus camera in Wichita', kind: 'cam' },
  ops: { id: 'UCrQheYs90sSYlhNv4fs21ug', name: 'OPS Live!', url: 'https://www.youtube.com/channel/UCrQheYs90sSYlhNv4fs21ug', about: 'a weather camera in Lincoln', kind: 'cam' },
  eldn: { id: 'UCiXwL9RtQKDlsPXngR_8NWQ', name: 'Eldon’s Automotive Repair', url: 'https://www.youtube.com/channel/UCiXwL9RtQKDlsPXngR_8NWQ', about: 'a camera in Hastings', kind: 'cam' },
  pbt: { id: 'UCy-1jm9HHoHhwgDssiwe0aQ', name: 'Platte Basin Timelapse', url: 'https://www.youtube.com/channel/UCy-1jm9HHoHhwgDssiwe0aQ', about: 'cameras along the Platte River', kind: 'cam' },
  range: { id: 'UCZN_xkkEPhr15LSQoVVg9sA', name: 'Range', url: 'https://www.youtube.com/channel/UCZN_xkkEPhr15LSQoVVg9sA', about: 'town and pass cameras in Wyoming and Montana', kind: 'cam' },
  knb2: { id: 'UCnDO6CQkMmYg4IFsMlU3xRA', name: 'NewsCenter1 (Black Hills)', url: 'https://www.youtube.com/channel/UCnDO6CQkMmYg4IFsMlU3xRA', about: 'TV station cameras in the Black Hills', kind: 'cam' },
  tomw: { id: 'UCjSraaazRdxu83cdnuYwBZQ', name: 'Tom Warner', url: 'https://www.youtube.com/channel/UCjSraaazRdxu83cdnuYwBZQ', about: 'a camera in the Black Hills', kind: 'cam' },
  boon: { id: 'UCrrkptlW7UtbiUHFjdsfKPg', name: 'Boone and Crockett Club', url: 'https://www.youtube.com/channel/UCrrkptlW7UtbiUHFjdsfKPg', about: 'a ranch camera on the Rocky Mountain Front', kind: 'cam' },
  mtww: { id: 'UC_eKLgQF8-EBKRFhAtIVM3w', name: 'Montana Whitewater', url: 'https://www.youtube.com/channel/UC_eKLgQF8-EBKRFhAtIVM3w', about: 'a camera on the Gallatin River', kind: 'cam' },
  cook: { id: 'UCj6SYxnysC3Vbt522AdqKOw', name: 'Cooke City Sinclair', url: 'https://www.youtube.com/channel/UCj6SYxnysC3Vbt522AdqKOw', about: 'a camera in Cooke City', kind: 'cam' },
  ndml: { id: 'UC7K1aTMIDpukifVG-U8lgVw', name: 'North Dakota Mill', url: 'https://www.youtube.com/channel/UC7K1aTMIDpukifVG-U8lgVw', about: 'a camera in Grand Forks', kind: 'cam' },
  todm: { id: 'UCumkA5KQo6UIQJtFC1nBczw', name: 'Trains On Demand', url: 'https://www.youtube.com/channel/UCumkA5KQo6UIQJtFC1nBczw', about: 'railcams in Iowa', kind: 'cam' },
  dmtv: { id: 'UCuAa7DaemcOS_q6Ql9Qo5Yg', name: 'City of Des Moines', url: 'https://www.youtube.com/channel/UCuAa7DaemcOS_q6Ql9Qo5Yg', about: 'a camera on the Des Moines skyline', kind: 'cam' },
  bett: { id: 'UCDDsYIl-_S2mtI1wlVU1VFw', name: 'City of Bettendorf', url: 'https://www.youtube.com/channel/UCDDsYIl-_S2mtI1wlVU1VFw', about: 'a camera by I-80', kind: 'cam' },
  pella: { id: 'UC_h7GXlackTPlIaxMASI2_g', name: 'Spirit Of Pella', url: 'https://www.youtube.com/channel/UC_h7GXlackTPlIaxMASI2_g', about: 'cameras in downtown Pella', kind: 'cam' },
  iwn: { id: 'UC87ryYqjxb9sLK36I5mdO8w', name: 'Indiana Weather Network', url: 'https://www.youtube.com/channel/UC87ryYqjxb9sLK36I5mdO8w', about: 'weather cameras in Indiana', kind: 'cam' },
  gosh: { id: 'UCUlMZnbZ7DUBbALpfSsh68w', name: 'City of Goshen', url: 'https://www.youtube.com/channel/UCUlMZnbZ7DUBbALpfSsh68w', about: 'city cameras in Goshen', kind: 'cam' },
  wnin: { id: 'UCvvb_1jR0ppH4YfdvQzrfew', name: 'WNIN', url: 'https://www.youtube.com/channel/UCvvb_1jR0ppH4YfdvQzrfew', about: 'a camera on the Ohio River at Evansville', kind: 'cam' },
  nalb: { id: 'UCjiwCzOiWupkwdc6kh2TX1w', name: 'City of New Albany', url: 'https://www.youtube.com/channel/UCjiwCzOiWupkwdc6kh2TX1w', about: 'a camera on the Ohio River', kind: 'cam' },
  indnr: { id: 'UCSIcyI6c9I57XehZ6Y5124Q', name: 'Indiana DNR', url: 'https://www.youtube.com/channel/UCSIcyI6c9I57XehZ6Y5124Q', about: 'a camera at Goose Pond', kind: 'cam' },
  symr: { id: 'UCvck47Zubf6ZdGNCGk2U8IQ', name: 'Seymour Trains', url: 'https://www.youtube.com/channel/UCvck47Zubf6ZdGNCGk2U8IQ', about: 'railcams in Seymour', kind: 'cam' },
  f56: { id: 'UCqH_TI67yWOokRzZi5g1fMg', name: 'FOX 56 News', url: 'https://www.youtube.com/channel/UCqH_TI67yWOokRzZi5g1fMg', about: 'TV station weather cameras in Kentucky', kind: 'cam' },
  wku: { id: 'UCFGOGGNIXfAlP6eMwyM0JLg', name: 'White Squirrel Weather (WKU)', url: 'https://www.youtube.com/channel/UCFGOGGNIXfAlP6eMwyM0JLg', about: 'a university weather camera in Bowling Green', kind: 'cam' },
  stgr: { id: 'UClccigYDxUr9aaJCEkCSfzw', name: 'Solutions Technology Group', url: 'https://www.youtube.com/channel/UClccigYDxUr9aaJCEkCSfzw', about: 'cameras in western Kentucky', kind: 'cam' },
  mbsk: { id: 'UCset4iLjhuBFBUPNwTPGZrg', name: 'Murfreesboro Sky Cam', url: 'https://www.youtube.com/channel/UCset4iLjhuBFBUPNwTPGZrg', about: 'a sky camera in Murfreesboro', kind: 'cam' },
  jbor: { id: 'UCvlbHxXi0WRtKeX3nLEUZzw', name: 'Town of Jonesborough', url: 'https://www.youtube.com/channel/UCvlbHxXi0WRtKeX3nLEUZzw', about: 'cameras on Main Street', kind: 'cam' },
  tlaw: { id: 'UCKzR4QsCJrfnCIVQqxEGJOg', name: 'The Terry Law Firm', url: 'https://www.youtube.com/channel/UCKzR4QsCJrfnCIVQqxEGJOg', about: 'a camera on downtown Morristown', kind: 'cam' },
  rbsn: { id: 'UCjMg6-pLOLcKJ4x8jaTUC5A', name: 'Robertson County Chamber', url: 'https://www.youtube.com/channel/UCjMg6-pLOLcKJ4x8jaTUC5A', about: 'a camera in Springfield', kind: 'cam' },
  lebn: { id: 'UCSUv9EglJhWrY-3JyiXm0Jw', name: 'City of Lebanon, TN', url: 'https://www.youtube.com/channel/UCSUv9EglJhWrY-3JyiXm0Jw', about: 'city traffic cameras', kind: 'cam' },
  etsu: { id: 'UCvX17dQp6KTTPSi4lDKIZdQ', name: 'ETSU', url: 'https://www.youtube.com/channel/UCvX17dQp6KTTPSi4lDKIZdQ', about: 'a campus camera in Johnson City', kind: 'cam' },
  prnt: { id: 'UCgrwcVSkW2L6rKCaRmLNfrw', name: 'Spectrum Resorts', url: 'https://www.youtube.com/channel/UCgrwcVSkW2L6rKCaRmLNfrw', about: 'a beach camera at Orange Beach', kind: 'cam' },
  tbcr: { id: 'UCOmgpmAnXKSPVEWWK_5Cd-Q', name: 'The Beach Club', url: 'https://www.youtube.com/channel/UCOmgpmAnXKSPVEWWK_5Cd-Q', about: 'a beach camera at Fort Morgan', kind: 'cam' },
  aubn: { id: 'UCcbzs8WNAZ_UOp21fJzSHfA', name: 'City of Auburn', url: 'https://www.youtube.com/channel/UCcbzs8WNAZ_UOp21fJzSHfA', about: 'cameras at Toomer’s Corner', kind: 'cam' },
  auun: { id: 'UC5BE7kfbJPu9-AnZR9G4FKA', name: 'Auburn University', url: 'https://www.youtube.com/channel/UC5BE7kfbJPu9-AnZR9G4FKA', about: 'campus cameras', kind: 'cam' },
  aufm: { id: 'UCzmWqxLV9jVoxvmrbiuBUMw', name: 'Auburn University Facilities', url: 'https://www.youtube.com/channel/UCzmWqxLV9jVoxvmrbiuBUMw', about: 'campus and airport cameras', kind: 'cam' },
  denh: { id: 'UC-ZN-snnGQ7QvfUy8noWGpQ', name: 'Ben Manda', url: 'https://www.youtube.com/channel/UC-ZN-snnGQ7QvfUy8noWGpQ', about: 'a weather camera in Denham Springs', kind: 'cam' },
  fcam: { id: 'UCsqb_tTzpWSOYgcoTlLiZRg', name: 'Matthew Reeves', url: 'https://www.youtube.com/channel/UCsqb_tTzpWSOYgcoTlLiZRg', about: 'a bay camera in Galveston', kind: 'cam' },
  mdyg: { id: 'UCKDM9GYy91kKpNOGZVS0ZFg', name: 'Moody Gardens', url: 'https://www.youtube.com/channel/UCKDM9GYy91kKpNOGZVS0ZFg', about: 'a camera in Galveston', kind: 'cam' },
  f44: { id: 'UCzsavUS_jn2fXbc9yHkFCfA', name: 'FOX 44', url: 'https://www.youtube.com/channel/UCzsavUS_jn2fXbc9yHkFCfA', about: 'TV station sky cameras in Central Texas', kind: 'cam' },
  waco: { id: 'UCKrqzzVXvjuLcIlGF-VuAVA', name: 'City of Waco', url: 'https://www.youtube.com/channel/UCKrqzzVXvjuLcIlGF-VuAVA', about: 'a camera on downtown Waco', kind: 'cam' },
  i35w: { id: 'UCIqPtCuuN0_4p8BfYJb7i2A', name: 'I-35 Waco South', url: 'https://www.youtube.com/channel/UCIqPtCuuN0_4p8BfYJb7i2A', about: 'highway cameras at Waco', kind: 'cam' },
  ketk: { id: 'UCKQo5ORhXZTs48SPk8tcAeQ', name: 'KETK', url: 'https://www.youtube.com/channel/UCKQo5ORhXZTs48SPk8tcAeQ', about: 'TV station sky cameras in East Texas', kind: 'cam' },
  pack: { id: 'UCrxFWEsUjk4f5YPfmahOs8Q', name: 'Packery Surf Cam', url: 'https://www.youtube.com/channel/UCrxFWEsUjk4f5YPfmahOs8Q', about: 'a surf camera on North Padre Island', kind: 'cam' },
  aran: { id: 'UCjsinVxslvRLtiZy2Exgmmw', name: 'City of Aransas Pass', url: 'https://www.youtube.com/channel/UCjsinVxslvRLtiZy2Exgmmw', about: 'a harbor camera', kind: 'cam' },
  smtx: { id: 'UCjasbMOPUeXxvKeqzTmq6SA', name: 'City of San Marcos', url: 'https://www.youtube.com/channel/UCjasbMOPUeXxvKeqzTmq6SA', about: 'city traffic cameras', kind: 'cam' },
  ctx6: { id: 'UCauPP7JTD2eXM_EDe0QPZYw', name: 'CenTex66', url: 'https://www.youtube.com/channel/UCauPP7JTD2eXM_EDe0QPZYw', about: 'a weather camera in Bell County', kind: 'cam' },
  dgat: { id: 'UCulXQkX9w4sxWwr8kUIPqXw', name: 'DesertGate Internet', url: 'https://www.youtube.com/channel/UCulXQkX9w4sxWwr8kUIPqXw', about: 'cameras in Las Vegas, New Mexico', kind: 'cam' },
  uacs: { id: 'UCoJmJjKcSaol6dUhhzTNlcw', name: 'University of Arizona Computer Science', url: 'https://www.youtube.com/channel/UCoJmJjKcSaol6dUhhzTNlcw', about: 'a camera on Tucson and the Catalinas', kind: 'cam' },
  azdc: { id: 'UCMS9Cn3rrAm7Sg_Ku5aWTCA', name: 'Jimwest1980', url: 'https://www.youtube.com/channel/UCMS9Cn3rrAm7Sg_Ku5aWTCA', about: 'a desert camera at Arizona City', kind: 'cam' },
  sgut: { id: 'UCp_3rU-21SEZrCYFM0a1zbw', name: 'See.Cam', url: 'https://www.youtube.com/channel/UCp_3rU-21SEZrCYFM0a1zbw', about: 'scenic cameras in the West', kind: 'cam' },
  brtn: { id: 'UC3NvXJeIa_dBZ2ygCKrfCCQ', name: 'Brighton Resort', url: 'https://www.youtube.com/channel/UC3NvXJeIa_dBZ2ygCKrfCCQ', about: 'ski area cameras in Big Cottonwood Canyon', kind: 'cam' },
  soli: { id: 'UCsG59EVXq_OZatwq299yThg', name: 'Solitude Mountain Resort', url: 'https://www.youtube.com/channel/UCsG59EVXq_OZatwq299yThg', about: 'ski area cameras in Big Cottonwood Canyon', kind: 'cam' },
  hyrm: { id: 'UCkQLEETY_FjNyS9pkWWLWQA', name: 'Hyrum Dam Cam', url: 'https://www.youtube.com/channel/UCkQLEETY_FjNyS9pkWWLWQA', about: 'a camera at Hyrum Reservoir', kind: 'cam' },
  brun: { id: 'UCpk5LScdXwbNIU506WRWOEA', name: 'Brundage Mountain', url: 'https://www.youtube.com/channel/UCpk5LScdXwbNIU506WRWOEA', about: 'ski area cameras near McCall', kind: 'cam' },
  kely: { id: 'UCQVZ2Vrf5EAlQupxw_dBlqA', name: 'Kelly Canyon', url: 'https://www.youtube.com/channel/UCQVZ2Vrf5EAlQupxw_dBlqA', about: 'ski area cameras near Ririe', kind: 'cam' },
  schw: { id: 'UCY1jnkFfzv09-Eg9OehwJJw', name: 'Schweitzer', url: 'https://www.youtube.com/channel/UCY1jnkFfzv09-Eg9OehwJJw', about: 'ski area cameras above Sandpoint', kind: 'cam' },
  cdal: { id: 'UChALplq8PX-VrLKA6Lef1Iw', name: 'Momentumwx', url: 'https://www.youtube.com/channel/UChALplq8PX-VrLKA6Lef1Iw', about: 'a camera on Lake Coeur d’Alene', kind: 'cam' },
  tell: { id: 'UCSAF80kTDcFOxEUrx0lsrmw', name: 'Alpine Lodging Telluride', url: 'https://www.youtube.com/channel/UCSAF80kTDcFOxEUrx0lsrmw', about: 'a camera on downtown Telluride', kind: 'cam' },
  aspn: { id: 'UC2dJ3xw6ueNyvbvoXDSnUew', name: 'Aspen Snowmass', url: 'https://www.youtube.com/channel/UC2dJ3xw6ueNyvbvoXDSnUew', about: 'snow stake cameras', kind: 'cam' },
  brek: { id: 'UCjbAN-tITumcvNbCfsbAgWg', name: 'Breckenridge Associates', url: 'https://www.youtube.com/channel/UCjbAN-tITumcvNbCfsbAgWg', about: 'cameras in Breckenridge', kind: 'cam' },
  dill: { id: 'UC2FGmqUsOm8pXc-w9GB_ntQ', name: 'Town of Dillon', url: 'https://www.youtube.com/channel/UC2FGmqUsOm8pXc-w9GB_ntQ', about: 'a camera at Dillon Reservoir', kind: 'cam' },
  bbar: { id: 'UCYytMc-l8dVNPevxjj388YQ', name: 'billy barr', url: 'https://www.youtube.com/channel/UCYytMc-l8dVNPevxjj388YQ', about: 'weather cameras at Gothic', kind: 'cam' },
  wprk: { id: 'UCfGg4QKTWmRGaV6iIUFofTA', name: 'Winter Park Resort', url: 'https://www.youtube.com/channel/UCfGg4QKTWmRGaV6iIUFofTA', about: 'ski area cameras', kind: 'cam' },
  ccol: { id: 'UC9R44wrrPtxumh835Sw3IzQ', name: 'Colorado College', url: 'https://www.youtube.com/channel/UC9R44wrrPtxumh835Sw3IzQ', about: 'a campus camera in Colorado Springs', kind: 'cam' },
  pikp: { id: 'UCRj7u6fmW8RYQl98hcwbwng', name: 'Joseph Shenouda', url: 'https://www.youtube.com/channel/UCRj7u6fmW8RYQl98hcwbwng', about: 'a camera on Pikes Peak', kind: 'cam' },
  crcs: { id: 'UC34uH6oqZB7CEeQFWZwQaXA', name: 'Colorado Railcams', url: 'https://www.youtube.com/channel/UC34uH6oqZB7CEeQFWZwQaXA', about: 'a railcam in Colorado Springs', kind: 'cam' },
  glnw: { id: 'UCED0EjiTpphqDS4GnLimLyQ', name: 'Colorado Mountain College', url: 'https://www.youtube.com/channel/UCED0EjiTpphqDS4GnLimLyQ', about: 'a camera in Glenwood Springs', kind: 'cam' },
  k21: { id: 'UC-excOuNV0q1_H72C1qaYcg', name: 'FOX21 News', url: 'https://www.youtube.com/channel/UC-excOuNV0q1_H72C1qaYcg', about: 'TV station cameras in southern Colorado', kind: 'cam' },
  ftmg: { id: 'UCo7J2v3KqEOx45rG-GxlJOg', name: 'City of Fort Morgan', url: 'https://www.youtube.com/channel/UCo7J2v3KqEOx45rG-GxlJOg', about: 'cameras in Fort Morgan', kind: 'cam' },
  jeff: { id: 'UCcKAyqh5Xism4bJ-1p75ewg', name: 'Jefferson Real Estate', url: 'https://www.youtube.com/channel/UCcKAyqh5Xism4bJ-1p75ewg', about: 'a camera on US 285 in South Park', kind: 'cam' },
  sbel: { id: 'UC8Jq3tDIApgFHuhwEdXHrUQ', name: 'Elevated Properties', url: 'https://www.youtube.com/channel/UC8Jq3tDIApgFHuhwEdXHrUQ', about: 'a camera in Steamboat Springs', kind: 'cam' },
  bbmr: { id: 'UCMwJH25UoaHPM4OAoMRDdjQ', name: 'Big Bear Mountain Resort', url: 'https://www.youtube.com/channel/UCMwJH25UoaHPM4OAoMRDdjQ', about: 'ski area cameras in the San Bernardino Mountains', kind: 'cam' },
  sata: { id: 'UC4ick7ZNtg1nN8ICY9jwesQ', name: 'Sierra-at-Tahoe', url: 'https://www.youtube.com/channel/UC4ick7ZNtg1nN8ICY9jwesQ', about: 'ski area cameras near Echo Summit', kind: 'cam' },
  teha: { id: 'UC6RIkXobtXWJElbwEHIC-sg', name: 'Tehachapi Live Train Cams', url: 'https://www.youtube.com/channel/UC6RIkXobtXWJElbwEHIC-sg', about: 'a camera at the Tehachapi Depot', kind: 'cam' },
  fres: { id: 'UCIu-QM-IMr42-td6Tpw33zw', name: 'Fresno Walleyes', url: 'https://www.youtube.com/channel/UCIu-QM-IMr42-td6Tpw33zw', about: 'a camera in Fresno', kind: 'cam' },
  aubu: { id: 'UCycdLbuODd-iBKVR13zfPsg', name: 'Andy SixPilot', url: 'https://www.youtube.com/channel/UCycdLbuODd-iBKVR13zfPsg', about: 'an airport camera at Auburn', kind: 'cam' },
  redo: { id: 'UCixOCrY4J6zCwJ2xP2TO1Mw', name: 'City of Redondo Beach', url: 'https://www.youtube.com/channel/UCixOCrY4J6zCwJ2xP2TO1Mw', about: 'a camera on the pier', kind: 'cam' },
  orng: { id: 'UCLdB_nQzuawWis5zdOCtx6Q', name: 'City of Orange', url: 'https://www.youtube.com/channel/UCLdB_nQzuawWis5zdOCtx6Q', about: 'a camera on the Orange plaza', kind: 'cam' },
  latm: { id: 'UC4Rrzu44rIpYtuVit90Kl5w', name: 'LA Times Studios', url: 'https://www.youtube.com/channel/UC4Rrzu44rIpYtuVit90Kl5w', about: 'cameras around Los Angeles', kind: 'cam' },
  faire: { id: 'UCEMhczv_dO9laSO9_oXQ6rw', name: 'FaireFilm', url: 'https://www.youtube.com/channel/UCEMhczv_dO9laSO9_oXQ6rw', about: 'a high-rise camera on downtown Los Angeles', kind: 'cam' },
  cham: { id: 'UC029bcZGqxOsRkvWrZLhgKQ', name: 'Chamberlin Nature', url: 'https://www.youtube.com/channel/UC029bcZGqxOsRkvWrZLhgKQ', about: 'coast cameras at Pacifica', kind: 'cam' },
  carc: { id: 'UCa64_XYisp7cgRrHwkKSi5w', name: 'Carson City Live Webcam', url: 'https://www.youtube.com/channel/UCa64_XYisp7cgRrHwkKSi5w', about: 'a camera in Carson City', kind: 'cam' },
  rwwp: { id: 'UCpEI57WDSAu7ZjRvIV04fIw', name: 'City of Reno', url: 'https://www.youtube.com/channel/UCpEI57WDSAu7ZjRvIV04fIw', about: 'a camera on the Truckee River', kind: 'cam' },
  rgnf: { id: 'UCsDU8TKp0yzyVggxWlLQlDQ', name: 'City of Reno (Greater Nevada Field)', url: 'https://www.youtube.com/channel/UCsDU8TKp0yzyVggxWlLQlDQ', about: 'a camera on downtown Reno', kind: 'cam' },
  koin: { id: 'UCXN7rPhZK6Rp8lMhvpSri_Q', name: 'KOIN 6', url: 'https://www.youtube.com/channel/UCXN7rPhZK6Rp8lMhvpSri_Q', about: 'TV station cameras in Oregon', kind: 'cam' },
  jons: { id: 'UCbYEclgC6VW_mV2UJGyvYfg', name: 'City of Sandy', url: 'https://www.youtube.com/channel/UCbYEclgC6VW_mV2UJGyvYfg', about: 'a camera at Jonsrud Viewpoint', kind: 'cam' },
  hmsc: { id: 'UCaDA_XCVZk50L94M1F-JdeQ', name: 'Hatfield Marine Science Center', url: 'https://www.youtube.com/channel/UCaDA_XCVZk50L94M1F-JdeQ', about: 'cameras on Yaquina Bay', kind: 'cam' },
  osu: { id: 'UCnmNJZKDl9GJP3eSuEoNRbg', name: 'Oregon State University', url: 'https://www.youtube.com/channel/UCnmNJZKDl9GJP3eSuEoNRbg', about: 'campus cameras in Corvallis', kind: 'cam' },
  osuc: { id: 'UC4uWEt7bk1HdBx7WKENQFcQ', name: 'Oregon State University Cascades', url: 'https://www.youtube.com/channel/UC4uWEt7bk1HdBx7WKENQFcQ', about: 'campus cameras in Bend', kind: 'cam' },
  rosb: { id: 'UCQHhOc4QU2Nn-IeWWh2RopQ', name: 'The Roseburg Receiver', url: 'https://www.youtube.com/channel/UCQHhOc4QU2Nn-IeWWh2RopQ', about: 'a camera on Mount Nebo', kind: 'cam' },
  cgro: { id: 'UCBR64DpIcipn01XDe-hH4EA', name: 'Cottage Grove Cameras', url: 'https://www.youtube.com/channel/UCBR64DpIcipn01XDe-hH4EA', about: 'cameras in Cottage Grove', kind: 'cam' },
  leav: { id: 'UCza48nR27_AEYbIbwMCOoFQ', name: 'Visit Leavenworth', url: 'https://www.youtube.com/channel/UCza48nR27_AEYbIbwMCOoFQ', about: 'cameras in Leavenworth', kind: 'cam' },
  kenn: { id: 'UCsobfgLIaLdJxLsvXa-n3Aw', name: 'Columbia Park Camera', url: 'https://www.youtube.com/channel/UCsobfgLIaLdJxLsvXa-n3Aw', about: 'a camera on the Columbia River', kind: 'cam' },
  krsp: { id: 'UC0qNcVrYSA15lsA2GJLr0vw', name: 'Raspberry Island Remote Lodge', url: 'https://www.youtube.com/channel/UC0qNcVrYSA15lsA2GJLr0vw', about: 'a camera in the Kodiak Archipelago', kind: 'cam' },
  kona: { id: 'UCcEbG_5-7DiV_sZLD8p_y5w', name: 'Kona Vista Paradise', url: 'https://www.youtube.com/channel/UCcEbG_5-7DiV_sZLD8p_y5w', about: 'a camera at Kailua-Kona', kind: 'cam' },
  cfht: { id: 'UCiN7OwV8g8dMm_E0xphBVig', name: 'Asahi Astro LIVE', url: 'https://www.youtube.com/channel/UCiN7OwV8g8dMm_E0xphBVig', about: 'sky cameras on Maunakea', kind: 'cam' },
  usgs: { id: 'UCeXH8GZyV3sVqAr45AvupOA', name: 'USGS', url: 'https://www.youtube.com/channel/UCeXH8GZyV3sVqAr45AvupOA', about: 'Hawaiian Volcano Observatory cameras', kind: 'cam' },
  palm: { id: 'UCY8GbkBPydIe7HqMmYNxf_A', name: 'Vin Forbes', url: 'https://www.youtube.com/channel/UCY8GbkBPydIe7HqMmYNxf_A', about: 'a weather camera at Palmas del Mar', kind: 'cam' },
  wtst: { id: 'UCeunW_050lqjYtDwGatMFvw', name: 'Water Street Inn', url: 'https://www.youtube.com/channel/UCeunW_050lqjYtDwGatMFvw', about: 'a camera on the Stillwater Lift Bridge', kind: 'cam' },
  wdio: { id: 'UC9OMgljDyqBZjzKe6i0dk8A', name: 'WDIO', url: 'https://www.youtube.com/channel/UC9OMgljDyqBZjzKe6i0dk8A', about: 'TV station cameras in northern Minnesota', kind: 'cam' },
  bemi: { id: 'UC4NMEr_XgcI8Wgxzq71RdHA', name: 'Lake Bemidji Webcam', url: 'https://www.youtube.com/channel/UC4NMEr_XgcI8Wgxzq71RdHA', about: 'a camera on Lake Bemidji', kind: 'cam' },
  prap: { id: 'UCEuNOh-fPCXEkMJmfkV6JgQ', name: 'Park Rapids Downtown', url: 'https://www.youtube.com/channel/UCEuNOh-fPCXEkMJmfkV6JgQ', about: 'a camera on downtown Park Rapids', kind: 'cam' },
  alp: { id: 'UCpk-_vm5_NrQIV5CsEsTHgg', name: 'ALP Utilities', url: 'https://www.youtube.com/channel/UCpk-_vm5_NrQIV5CsEsTHgg', about: 'a camera on Big Ole in Alexandria', kind: 'cam' },
  noqb: { id: 'UCJfBClnssf9nQdzBEYpvQWQ', name: 'Lake Noquebay', url: 'https://www.youtube.com/channel/UCJfBClnssf9nQdzBEYpvQWQ', about: 'a camera on Lake Noquebay', kind: 'cam' },
  radc: { id: 'UCYWJbeYvOMDm6avN5GaRa3Q', name: 'Radio Centre', url: 'https://www.youtube.com/channel/UCYWJbeYvOMDm6avN5GaRa3Q', about: 'cameras in northern Michigan', kind: 'cam' },
  hcjc: { id: 'UClM8y_09sJqTEwKPeI9ZFkA', name: 'Holy Childhood of Jesus', url: 'https://www.youtube.com/channel/UClM8y_09sJqTEwKPeI9ZFkA', about: 'a steeple camera over Harbor Springs', kind: 'cam' },
  cher: { id: 'UCg5ZnIgwgOPCFvQxzPV4sCA', name: 'Cherry Republic', url: 'https://www.youtube.com/channel/UCg5ZnIgwgOPCFvQxzPV4sCA', about: 'a camera in Glen Arbor', kind: 'cam' },
  cold: { id: 'UCv9D0xATZ18lnDzhWVEtnIA', name: 'City of Coldwater', url: 'https://www.youtube.com/channel/UCv9D0xATZ18lnDzhWVEtnIA', about: 'cameras in downtown Coldwater', kind: 'cam' },
  bang: { id: 'UCpz46a3Pgmox93DscIm3Ryg', name: 'City of Bangor, MI', url: 'https://www.youtube.com/channel/UCpz46a3Pgmox93DscIm3Ryg', about: 'a camera on downtown Bangor', kind: 'cam' },
  sagr: { id: 'UCnSGfI4rqRvjIAh2POvy4Kw', name: 'Saginaw River Cam', url: 'https://www.youtube.com/channel/UCnSGfI4rqRvjIAh2POvy4Kw', about: 'a camera on the Saginaw River', kind: 'cam' },
  altn: { id: 'UCHlCDqT8sU5zD6xdc8NEzKA', name: 'City of Alton', url: 'https://www.youtube.com/channel/UCHlCDqT8sU5zD6xdc8NEzKA', about: 'cameras on the Mississippi River', kind: 'cam' },
  nauv: { id: 'UCKGxqSCFougrA2ZlMlDzeBg', name: 'Nauvoo Temple Gallery', url: 'https://www.youtube.com/channel/UCKGxqSCFougrA2ZlMlDzeBg', about: 'a camera at Nauvoo', kind: 'cam' },
  irm: { id: 'UCF-ZXdKznuR8USRwfru222Q', name: 'Illinois Railway Museum', url: 'https://www.youtube.com/channel/UCF-ZXdKznuR8USRwfru222Q', about: 'cameras at the museum in Union', kind: 'cam' },
  lkfr: { id: 'UCKrTulUx22nWscKWpQarAOQ', name: 'Lakefront Live', url: 'https://www.youtube.com/channel/UCKrTulUx22nWscKWpQarAOQ', about: 'a camera on Chicago’s lakefront', kind: 'cam' },
  tilt: { id: 'UCKrTMnwCN8B0DzFnBH3ViXw', name: 'Village of Tilton', url: 'https://www.youtube.com/channel/UCKrTMnwCN8B0DzFnBH3ViXw', about: 'a camera at Route 1', kind: 'cam' },
  cinp: { id: 'UCQc7Ol2itgbnMXPjZmPdRRQ', name: 'Aaron Preslin', url: 'https://www.youtube.com/channel/UCQc7Ol2itgbnMXPjZmPdRRQ', about: 'a Cincinnati skyline camera', kind: 'cam' },
  byha: { id: 'UCAIqTROGZzS72zQC9vBMIZg', name: 'Byhalia.net', url: 'https://www.youtube.com/channel/UCAIqTROGZzS72zQC9vBMIZg', about: 'a tower camera at Byhalia', kind: 'cam' },
  avlk: { id: 'UC-LVQpFPPRNL9lNUSK-YUXA', name: 'REMAX Consultant Group', url: 'https://www.youtube.com/channel/UC-LVQpFPPRNL9lNUSK-YUXA', about: 'a camera on Apple Valley Lake', kind: 'cam' },
  hurn: { id: 'UCE_U9b4XNvPO09zYX96xZUQ', name: 'Main Street Railfan', url: 'https://www.youtube.com/channel/UCE_U9b4XNvPO09zYX96xZUQ', about: 'a railcam in Huron', kind: 'cam' },
  ely: { id: 'UCXGJiwin7ztBh9Q_ITQRhwA', name: 'City of Elyria', url: 'https://www.youtube.com/channel/UCXGJiwin7ztBh9Q_ITQRhwA', about: 'cameras in Elyria', kind: 'cam' },
  neb: { id: 'UCPREJLFvWTbUxUP0eTNayTw', name: 'North East Borough', url: 'https://www.youtube.com/channel/UCPREJLFvWTbUxUP0eTNayTw', about: 'a sunset camera near Lake Erie', kind: 'cam' },
  lsrm: { id: 'UCqSQ9AVlzZKiQjmHorIurTw', name: 'Lake Shore Railway Museum', url: 'https://www.youtube.com/channel/UCqSQ9AVlzZKiQjmHorIurTw', about: 'cameras at North East', kind: 'cam' },
  lit: { id: 'UCsKhyExYOeYgUwC_WvI_j2Q', name: 'Lititz Farm and Weather Camera', url: 'https://www.youtube.com/channel/UCsKhyExYOeYgUwC_WvI_j2Q', about: 'a farm and weather camera', kind: 'cam' },
  adam: { id: 'UCemCqagOBxvR7sZkgvsuNOg', name: 'Adamstown Sky Cam', url: 'https://www.youtube.com/channel/UCemCqagOBxvR7sZkgvsuNOg', about: 'a sky camera at Adamstown', kind: 'cam' },
  margt: { id: 'UC-caLIi1HspXkq2Dwh-kC9A', name: 'seethisview (Margate)', url: 'https://www.youtube.com/channel/UC-caLIi1HspXkq2Dwh-kC9A', about: 'pier cameras at Margate', kind: 'cam' },
  bayh: { id: 'UCvwD9iFGrczibZwfJPB6iXg', name: 'Bayhealth Sussex Campus', url: 'https://www.youtube.com/channel/UCvwD9iFGrczibZwfJPB6iXg', about: 'a camera in Milford', kind: 'cam' },
  lewy: { id: 'UCrAwwBuYH74O6JzUNlh--jA', name: 'Tunnell & Raysor', url: 'https://www.youtube.com/channel/UCrAwwBuYH74O6JzUNlh--jA', about: 'a camera at the Lewes Yacht Club', kind: 'cam' },
  viol: { id: 'UCwDUAHry5FJsKK0QLCSdNyg', name: 'Jacob C.', url: 'https://www.youtube.com/channel/UCwDUAHry5FJsKK0QLCSdNyg', about: 'a railcam at Viola', kind: 'cam' },
  sals: { id: 'UCEN33wpVA7bspxCWNJ6ODuA', name: 'TidalHealth Peninsula Regional', url: 'https://www.youtube.com/channel/UCEN33wpVA7bspxCWNJ6ODuA', about: 'a camera on downtown Salisbury', kind: 'cam' },
  nbmd: { id: 'UC8Fpm9HJuO0ucbnCqp5H60w', name: 'Town of North Beach', url: 'https://www.youtube.com/channel/UC8Fpm9HJuO0ucbnCqp5H60w', about: 'a camera on Chesapeake Bay', kind: 'cam' },
  lngo: { id: 'UC46ziFcErdWkKVNZXWVBx_g', name: 'Lingo Networks', url: 'https://www.youtube.com/channel/UC46ziFcErdWkKVNZXWVBx_g', about: 'cameras in downtown Staunton', kind: 'cam' },
  vtec: { id: 'UCVq6pcRSD2Mago-iR3N34rw', name: 'Virginia Tech', url: 'https://www.youtube.com/channel/UCVq6pcRSD2Mago-iR3N34rw', about: 'a campus camera in Blacksburg', kind: 'cam' },
  rva: { id: 'UCAxaUDesN6mzAnjrF8WvvEg', name: 'RVA Weather Network', url: 'https://www.youtube.com/channel/UCAxaUDesN6mzAnjrF8WvvEg', about: 'a weather camera at Chester', kind: 'cam' },
  roak: { id: 'UCZCSgaZ7tH_DRqbHsykKqeg', name: 'RoanokeRailcam', url: 'https://www.youtube.com/channel/UCZCSgaZ7tH_DRqbHsykKqeg', about: 'cameras at the Hotel Roanoke', kind: 'cam' },
  buck: { id: 'UCUR4UEcOoNIfMLjpqxqSKwQ', name: 'Gauthier Live Feeds', url: 'https://www.youtube.com/channel/UCUR4UEcOoNIfMLjpqxqSKwQ', about: 'a beach camera at Buckroe Beach', kind: 'cam' },
  tayl: { id: 'UCROYv-P7pqmMxR3jCCJQSmw', name: 'Alexander County, NC', url: 'https://www.youtube.com/channel/UCROYv-P7pqmMxR3jCCJQSmw', about: 'a camera on downtown Taylorsville', kind: 'cam' },
  john: { id: 'UCB7ob4yc62yZAs24KYh3IjQ', name: 'Johnnie Mercers Fishing Pier', url: 'https://www.youtube.com/channel/UCB7ob4yc62yZAs24KYh3IjQ', about: 'cameras at Wrightsville Beach', kind: 'cam' },
  twid: { id: 'UCpbcJuD_QkFkS3lEPuEi6oA', name: 'Twiddy & Company', url: 'https://www.youtube.com/channel/UCpbcJuD_QkFkS3lEPuEi6oA', about: 'a camera on the Outer Banks', kind: 'cam' },
  silv: { id: 'UCcISj1EEVFEUN-92YN7Xntg', name: 'Tony Silvagni Surf School', url: 'https://www.youtube.com/channel/UCcISj1EEVFEUN-92YN7Xntg', about: 'a surf camera at Carolina Beach', kind: 'cam' },
  nags: { id: 'UCrn0oLlqBp1z5sh_wdqMqIg', name: 'Sunnyside Up Weather', url: 'https://www.youtube.com/channel/UCrn0oLlqBp1z5sh_wdqMqIg', about: 'an oceanfront camera at Nags Head', kind: 'cam' },
  whir: { id: 'UCRapzDHUryKzcb9rJJGfxqg', name: 'Whirligig Park', url: 'https://www.youtube.com/channel/UCRapzDHUryKzcb9rJJGfxqg', about: 'a camera at the Whirligig Park', kind: 'cam' },
  wake: { id: 'UCAX4J7sz94rCXgM0OwkCJRg', name: 'Wake Forest University', url: 'https://www.youtube.com/channel/UCAX4J7sz94rCXgM0OwkCJRg', about: 'a campus camera in Winston-Salem', kind: 'cam' },
  lexr: { id: 'UCublBLi0qGvLa4sJ8SC9NMw', name: 'Railfan Restoration', url: 'https://www.youtube.com/channel/UCublBLi0qGvLa4sJ8SC9NMw', about: 'a railcam in Lexington', kind: 'cam' },
  unio: { id: 'UCVfn64CYJDkwBCnmE8i1ENw', name: 'Union County, NC', url: 'https://www.youtube.com/channel/UCVfn64CYJDkwBCnmE8i1ENw', about: 'cameras at Cane Creek Park', kind: 'cam' },
  bech: { id: 'UCRAcDPcYAOdafFeAD80kwjA', name: 'Town of Beech Mountain', url: 'https://www.youtube.com/channel/UCRAcDPcYAOdafFeAD80kwjA', about: 'a camera at the resort entrance', kind: 'cam' },
  spjc: { id: 'UC0EbwS-zZhIBFI4678RfMwA', name: 'CamTeck', url: 'https://www.youtube.com/channel/UC0EbwS-zZhIBFI4678RfMwA', about: 'a construction camera in Spartanburg', kind: 'cam' },
  i26c: { id: 'UCX1QTUluCHrv6Pqo6RAGTmg', name: 'I-26 Live Cam', url: 'https://www.youtube.com/channel/UCX1QTUluCHrv6Pqo6RAGTmg', about: 'a highway camera near Columbia', kind: 'cam' },
  surfs: { id: 'UCOkHmC8gMrifs24PrPmTumg', name: 'Town of Surfside Beach', url: 'https://www.youtube.com/channel/UCOkHmC8gMrifs24PrPmTumg', about: 'a camera at the pier', kind: 'cam' },
  chrv: { id: 'UCGp7IvfAE4zq2Cyg_0II8Ag', name: 'RiverView Campgrounds', url: 'https://www.youtube.com/channel/UCGp7IvfAE4zq2Cyg_0II8Ag', about: 'a camera on the Chattahoochee River', kind: 'cam' },
  mcam: { id: 'UCCYcJFt-xUFheJKoK6eDD3g', name: 'Camp Mack', url: 'https://www.youtube.com/channel/UCCYcJFt-xUFheJKoK6eDD3g', about: 'cameras on Lake Kissimmee', kind: 'cam' },
  tarp: { id: 'UCixXo9pQ1FhJdyOeN_VTbwQ', name: 'Tarpon Springs', url: 'https://www.youtube.com/channel/UCixXo9pQ1FhJdyOeN_VTbwQ', about: 'a camera on downtown Tarpon Springs', kind: 'cam' },
  wroc: { id: 'UCzocYTD8J3ezkaoND4iQPGA', name: 'News 8 WROC', url: 'https://www.youtube.com/channel/UCzocYTD8J3ezkaoND4iQPGA', about: 'a rooftop camera in Rochester', kind: 'cam' },
  utic: { id: 'UCOhpAdUHqn3l7pbBLSjj1gQ', name: 'Central NY and Mohawk Rails', url: 'https://www.youtube.com/channel/UCOhpAdUHqn3l7pbBLSjj1gQ', about: 'a railcam in Utica', kind: 'cam' },
  albi: { id: 'UCUfqp0Rm3HM1R6jHDzZSBSg', name: 'Pratt Event Center', url: 'https://www.youtube.com/channel/UCUfqp0Rm3HM1R6jHDzZSBSg', about: 'a camera on Main Street and the Erie Canal', kind: 'cam' },
  aesg: { id: 'UC1Rp_0bp86QEUt9TlMN5tlQ', name: 'AE Signage', url: 'https://www.youtube.com/channel/UC1Rp_0bp86QEUt9TlMN5tlQ', about: 'cameras on Times Square', kind: 'cam' },
  tilc: { id: 'UCt4iHGrOKMI9B5JNMyz9JDQ', name: 'Stamford CT Live Cam', url: 'https://www.youtube.com/channel/UCt4iHGrOKMI9B5JNMyz9JDQ', about: 'a camera on Stamford', kind: 'cam' },
  wfma: { id: 'UCpPGZstptNanGmdbo0LHFVg', name: 'Westfield Community Programming', url: 'https://www.youtube.com/channel/UCpPGZstptNanGmdbo0LHFVg', about: 'a weather camera in Westfield', kind: 'cam' },
  marl: { id: 'UC5CYAISsuVfTiKqYg3qilfw', name: 'WMCT-TV', url: 'https://www.youtube.com/channel/UC5CYAISsuVfTiKqYg3qilfw', about: 'a camera in Marlborough', kind: 'cam' },
  pats: { id: 'UCe5pvOdykmiDAYsLct9lq1g', name: 'Pats Peak', url: 'https://www.youtube.com/channel/UCe5pvOdykmiDAYsLct9lq1g', about: 'ski area cameras in Henniker', kind: 'cam' },
  cogr: { id: 'UC9diDJiKGl6K0TuugYZxNkQ', name: 'Mount Washington Cog Railway', url: 'https://www.youtube.com/channel/UC9diDJiKGl6K0TuugYZxNkQ', about: 'a camera at the base station', kind: 'cam' },
  lops: { id: 'UCkuFk0kYYrst1pewv5uCeQw', name: 'Lopstick', url: 'https://www.youtube.com/channel/UCkuFk0kYYrst1pewv5uCeQw', about: 'a camera on First Connecticut Lake', kind: 'cam' },
  crft: { id: 'UCJt9TWinR17Bw4yZ1Hlkefg', name: 'Craftsbury Outdoor Center', url: 'https://www.youtube.com/channel/UCJt9TWinR17Bw4yZ1Hlkefg', about: 'cameras at Craftsbury', kind: 'cam' },
  smgv: { id: 'UCwH2utPZMAkEyLqVgFZJc6Q', name: 'Smugglers’ Notch', url: 'https://www.youtube.com/channel/UCwH2utPZMAkEyLqVgFZJc6Q', about: 'a village camera', kind: 'cam' },
  sgbv: { id: 'UCAOLnxrstEVaTZeWu_jIZWQ', name: 'Sugarbush', url: 'https://www.youtube.com/channel/UCAOLnxrstEVaTZeWu_jIZWQ', about: 'lift and snow stake cameras', kind: 'cam' },
  mmar: { id: 'UC8u7RX4BZD_lqHepHEHSZTA', name: 'Maine Maritime Academy', url: 'https://www.youtube.com/channel/UC8u7RX4BZD_lqHepHEHSZTA', about: 'a waterfront camera at Castine', kind: 'cam' },
  sdm: { id: 'UCOlB4c8jh9f2T6u3A08T9mA', name: 'South Dakota Mines', url: 'https://www.youtube.com/channel/UCOlB4c8jh9f2T6u3A08T9mA', about: 'a campus camera in Rapid City', kind: 'cam' },
  pixc: { id: 'UC5lMzpZvCLpwyvu348B8zYw', name: 'PixCams', url: 'https://www.youtube.com/@PixCams', about: 'eagle nest and river cameras around Pittsburgh', kind: 'cam' },
  scdc: { id: 'UCwVDgj8EMN8ZAPOqxynbaeg', name: 'StateCollege.com', url: 'https://www.youtube.com/@StateCollegeDotCom', about: 'a downtown camera in State College', kind: 'cam' },
};
const LIVECAMS = [   // town: the place the stream titles name (match: when they name it more than one way); tag: the venue as titles write it; look: the way it looks (v3.211.0; app.js, lookOf; the evidence is in tools/cam-look.json)
  { key: 'tlr-oconomowoc', ch: 'tlr', venue: 'Thirsty Bird Saloon', tag: 'Thirsty Bird', town: 'Oconomowoc', st: 'WI', lat: 43.10978, lon: -88.49917, vid: '5O7Q-ksTiP4', look: '~SW' },
  { key: 'tlr-waukesha', ch: 'tlr', venue: 'Bulldog Builders', tag: 'Bulldog', town: 'Waukesha', st: 'WI', lat: 43.01073, lon: -88.22261, vid: 'ZEsQbDnAa5w', look: '~NW' },
  { key: 'tlr-butler', ch: 'tlr', venue: 'Wash Station', tag: 'Wash Station', town: 'Wauwatosa (Butler)', match: 'Wauwatosa|Butler', st: 'WI', lat: 43.10389, lon: -88.06480, vid: 'MWvINS97MGg', look: '~E' },
  { key: 'tlr-sturtevant', ch: 'tlr', venue: 'Hiawatha Bar & Grill', tag: 'Hiawatha', town: 'Sturtevant', st: 'WI', lat: 42.69787, lon: -87.90526, vid: '-RCPQSPvv3I' },
  { key: 'tlr-fonddulac', ch: 'tlr', venue: 'The Press Box', tag: 'Press Box', town: 'Fond du Lac', st: 'WI', lat: 43.77702, lon: -88.45614, vid: 'oCU7jHkUPmY' },
  { key: 'tlr-greenbay', ch: 'tlr', venue: 'The Depot', tag: 'Depot', town: 'Green Bay', st: 'WI', lat: 44.51944, lon: -88.01786, vid: 'pT7lsBZ-M7w' },
  { key: 'tlr-prairieduchien', ch: 'tlr', venue: 'Frazier’s Old Faithful Inn', tag: 'Frazier', town: 'Prairie du Chien', st: 'WI', lat: 43.05309, lon: -91.14254, vid: 'hz6_oM2q0gU', look: '~NE' },
  { key: 'tlr-bangor', ch: 'tlr', venue: 'Village Inn Pub & Eatery', tag: 'Village Inn', town: 'Bangor', st: 'WI', lat: 43.89132, lon: -90.98933, vid: 'KYT-kAUgfkk' },
  { key: 'tlr-lombard', ch: 'tlr', venue: 'Otto’s Tavern', tag: 'Otto', town: 'Lombard', st: 'IL', lat: 41.88476, lon: -88.02917, vid: '4rsRk0MyC4g' },
  { key: 'hbo-beach', ch: 'hbo', venue: 'Hampton Beach', title: 'Hampton Beach webcam', tag: 'Hampton Beach Webcam', town: 'Hampton Beach', st: 'NH', lat: 42.90892, lon: -70.80965, vid: 'jZEvrGZ_8y0', look: 'turns' },
  { key: 'hbo-pelham', ch: 'hbo', venue: 'Pelham Resort', title: 'Pelham Resort beach view', tag: 'Pelham', town: 'Hampton Beach', st: 'NH', lat: 42.90796, lon: -70.81140, vid: 'h-e0HcDBnBU', look: '~N' },
  // Boston and Maine Live: the 22 single-place cameras on the first page of its Live tab on 1 December 2026 (its ski snow report,
  // a montage of many resorts, has no one place). Where no venue is published the position is the village (Monson, Rockwood for the
  // Moose River inlet, Greenville Junction). Each tag appears in that camera's stream title and no other's on the channel.
  { key: 'bml-bigmoose', ch: 'bml', venue: 'Big Moose Mountain', title: 'Big Moose Mountain lift cam', match: 'Big Moose', tag: 'Lift Cam', town: 'Big Moose Township', st: 'ME', lat: 45.48406, lon: -69.71150, vid: 'clGmx61V2WQ' },
  { key: 'bml-birches1', ch: 'bml', venue: 'The Birches Resort', title: 'The Birches, Moosehead Lake (cam 1)', match: 'Rockwood', tag: 'CAM 1', town: 'Rockwood', st: 'ME', lat: 45.70049, lon: -69.78709, vid: '9GV-QQMHj48' },
  { key: 'bml-birches2', ch: 'bml', venue: 'The Birches Resort', title: 'The Birches, Moosehead Lake (cam 2)', match: 'Rockwood', tag: 'CAM 2', town: 'Rockwood', st: 'ME', lat: 45.70049, lon: -69.78709, vid: 'SnjIrRvqxjA' },
  { key: 'bml-mooseriver', ch: 'bml', venue: 'Moose River inlet', title: 'Moose River inlet, Moosehead Lake', match: 'Rockwood', tag: 'Moose River', town: 'Rockwood', st: 'ME', lat: 45.67782, lon: -69.74089, vid: 'g1cF-XDb6Zg' },
  { key: 'bml-blairhill', ch: 'bml', venue: 'Blair Hill Inn', title: 'Blair Hill Inn, Moosehead Lake', match: 'Blair Hill', tag: 'Blair Hill', town: 'Greenville', st: 'ME', lat: 45.49131, lon: -69.57989, vid: 'MyOJPk-HSeI', look: '~W' },
  { key: 'bml-greenvillejct', ch: 'bml', venue: 'Greenville Junction depot', title: 'Greenville Junction rail depot', match: 'Greenville', tag: 'Rail Depot', town: 'Greenville Junction', st: 'ME', lat: 45.46088, lon: -69.61617, vid: '1M-B5mPAIy4' },
  { key: 'bml-monson', ch: 'bml', venue: 'Monson', title: 'Monson ice cam', match: 'Monson', tag: 'Ice Cam 2', town: 'Monson', st: 'ME', lat: 45.28745, lon: -69.50157, vid: 'W6RWPWmGOvE' },
  { key: 'bml-sebec', ch: 'bml', venue: 'Merrill’s Marina', title: 'Sebec Lake, Merrill’s Marina', match: 'Sebec', tag: 'Merrill', town: 'Dover-Foxcroft', st: 'ME', lat: 45.25030, lon: -69.23607, vid: '9a9x_6mqa1M', look: '~N' },
  { key: 'bml-5lakes', ch: 'bml', venue: '5 Lakes Lodge', title: '5 Lakes Lodge, Katahdin view', match: '5 Lakes', tag: '5 Lakes Lodge', town: 'Millinocket', st: 'ME', lat: 45.60289, lon: -68.82109, vid: 'QOzzOXbGcMU' },
  { key: 'bml-madawaska', ch: 'bml', venue: 'Four Seasons Trail', title: 'Four Seasons Trail, Madawaska', match: 'Madawaska', tag: 'Four Seasons', town: 'Madawaska', st: 'ME', lat: 47.34257, lon: -68.32532, vid: '380HxwgIq0E' },
  { key: 'bml-barharbor-e', ch: 'bml', venue: 'Bar Harbor Inn', title: 'Bar Harbor Inn, Shore Path east view', match: 'Bar Harbor', tag: 'East view', town: 'Bar Harbor', st: 'ME', lat: 44.39057, lon: -68.20185, vid: 'qgQZF8leh0U', look: 'E' },
  { key: 'bml-barharbor-n', ch: 'bml', venue: 'Bar Harbor Inn', title: 'Bar Harbor Inn, north view', match: 'Bar Harbor', tag: 'North View', town: 'Bar Harbor', st: 'ME', lat: 44.39057, lon: -68.20185, vid: 'AzTvfbTTHIk', look: 'N' },
  { key: 'bml-barharbor-w', ch: 'bml', venue: 'Bar Harbor Inn', title: 'Bar Harbor Inn, west view', match: 'Bar Harbor', tag: 'West View', town: 'Bar Harbor', st: 'ME', lat: 44.39057, lon: -68.20185, vid: 'Qoe4x5Z7P08', look: 'W' },
  { key: 'bml-jordanpond', ch: 'bml', venue: 'Jordan Pond', title: 'Jordan Pond, Acadia', match: 'Jordan Pond', tag: 'Acadia National Park - Live', town: 'Acadia National Park', st: 'ME', lat: 44.33133, lon: -68.25454, vid: 'AylWnPkXd-U', look: '~N' },
  { key: 'bml-jordanstars', ch: 'bml', venue: 'Jordan Pond', title: 'Jordan Pond starcam, Acadia', match: 'Jordan Pond', tag: 'Starcam', town: 'Acadia National Park', st: 'ME', lat: 44.33133, lon: -68.25454, vid: '7wbnENtzZ64', look: '~N' },
  { key: 'bml-sbm', ch: 'bml', venue: 'Strawbery Banke Museum', title: 'Strawbery Banke Museum', match: 'Portsmouth|Strawbery Banke', tag: 'Live from Portsmouth', town: 'Portsmouth', st: 'NH', lat: 43.07596, lon: -70.75338, vid: 'H-JJCDi3HNg' },
  { key: 'bml-sbm-patio', ch: 'bml', venue: 'Strawbery Banke Museum', title: 'Strawbery Banke patio', match: 'Portsmouth|Strawbery Banke', tag: 'Patio Cam', town: 'Portsmouth', st: 'NH', lat: 43.07596, lon: -70.75338, vid: 'sPa16xGC2yI' },
  { key: 'bml-sbm-rink', ch: 'bml', venue: 'Strawbery Banke Museum', title: 'Strawbery Banke skating rink', match: 'Portsmouth|Strawbery Banke', tag: 'Ice Skating', town: 'Portsmouth', st: 'NH', lat: 43.07596, lon: -70.75338, vid: 'nlz3pUoyHgQ' },
  { key: 'bml-loon', ch: 'bml', venue: 'Loon Mountain Resort', title: 'Loon Mountain Resort', match: 'Loon', tag: 'Loon Mountain Resort', town: 'Lincoln', st: 'NH', lat: 44.05492, lon: -71.63496, vid: 'bFd_YvT6Xrw' },
  { key: 'bml-kanc', ch: 'bml', venue: 'The Mountain Club at Loon', title: 'Kancamagus Highway view, Loon', match: 'Loon|Kancamagus', tag: 'Kancamagus', town: 'Lincoln', st: 'NH', lat: 44.05492, lon: -71.63496, vid: 'RTobggJdBhQ' },
  { key: 'bml-kingpine', ch: 'bml', venue: 'King Pine Ski Area', title: 'King Pine summit', match: 'King Pine', tag: 'Summit Cam', town: 'Madison', st: 'NH', lat: 43.86824, lon: -71.08938, vid: 'M0I8-jQAtLA' },
  { key: 'bml-chocorua', ch: 'bml', venue: 'Chocorua Lake', title: 'Chocorua Lake', match: 'Chocorua', tag: 'Chocorua Lake', town: 'Tamworth', st: 'NH', lat: 43.90286, lon: -71.23830, vid: 'NQIT9OOHaQs', look: '~NW' },
  // v3.103.0: city cameras. Each matches only by its own label (match = tag), so a camera whose stream is gone never borrows another's.
  // Positions: the camera's building or landmark from its stream description or operator, geocoded with OpenStreetMap (Nominatim) on
  // 1 December 2026; a camera with no published spot (Houston, Denver, downtown Nashville, EarthCam's Milwaukee RiverWalk) sits at the city centre.
  { key: 'bml-boston-charles', ch: 'bml', venue: 'Museum of Science', title: 'Boston, Museum of Science: Charles River view', match: 'Charles River', tag: 'Charles River', town: 'Boston', st: 'MA', lat: 42.36741, lon: -71.07111, vid: 'UZ20XjGsCCs', look: '~SW' },
  { key: 'bml-boston-city', ch: 'bml', venue: 'Museum of Science', title: 'Boston, Museum of Science: city view', match: 'City of Boston', tag: 'City of Boston', town: 'Boston', st: 'MA', lat: 42.36741, lon: -71.07111, vid: 'BBlaNNmUJy8', look: '~S' },
  // v3.139.0: the Zakim Bridge streams the channel started from the Museum of Science roof on 3 and 5 Dec 2026, two views (wide 4K over North Point Park; close on the bridge and I-93). The Green Line view they followed was deleted from YouTube and is retired. Each matches only by its own label: both titles name the Zakim, so neither label is the bridge's name.
  { key: 'bml-boston-zakim-wide', ch: 'bml', venue: 'Museum of Science', title: 'Boston, Museum of Science: Zakim Bridge, wide (4K)', match: 'Weather Cam 4K', tag: 'Weather Cam 4K', town: 'Boston', st: 'MA', lat: 42.36741, lon: -71.07111, vid: 'BC5PHegM-HM', look: 'E' },
  { key: 'bml-boston-zakim', ch: 'bml', venue: 'Museum of Science', title: 'Boston, Museum of Science: Zakim Bridge and I-93', match: 'Live Zakim', tag: 'Live Zakim', town: 'Boston', st: 'MA', lat: 42.36741, lon: -71.07111, vid: '3LOrwRt-KnA', look: 'NE' },
  { key: 'bml-boston-harbor', ch: 'bml', venue: 'Hyatt Regency Boston Harbor', title: 'Boston Harbor, Hyatt Regency', match: 'Hyatt Regency', tag: 'Hyatt Regency', town: 'East Boston', st: 'MA', lat: 42.35921, lon: -71.02721, vid: '3I_cIS24AfY', look: '~W' },
  { key: 'bml-westfield', ch: 'bml', venue: 'Park Square', title: 'Westfield, Park Square', match: 'Park Square', tag: 'Park Square', town: 'Westfield', st: 'MA', lat: 42.12049, lon: -72.74890, vid: 'JHEmvHrNfJg' },
  { key: 'ec-ts-north', ch: 'ec', venue: 'Times Square', title: 'Times Square (north view)', match: 'Times Square North', tag: 'Times Square North', town: 'New York', st: 'NY', lat: 40.75701, lon: -73.98597, vid: 'ZxCeWQ3Lcig', look: 'N' },
  { key: 'ec-ts-cross', ch: 'ec', venue: 'Times Square', title: 'Times Square Crossroads', match: 'Times Square Crossroads', tag: 'Times Square Crossroads', town: 'New York', st: 'NY', lat: 40.75701, lon: -73.98597, vid: 'KHy_n-EMWY8', look: '~N' },
  { key: 'ec-herald', ch: 'ec', venue: 'Herald Square', title: 'Herald Square', match: 'Herald Square', tag: 'Herald Square', town: 'New York', st: 'NY', lat: 40.75026, lon: -73.98791, vid: 'hWcg3CuCEYA', look: '~W' },
  { key: 'ec-brooklyn', ch: 'ec', venue: 'Brooklyn Bridge', title: 'Brooklyn Bridge', match: 'Brooklyn Bridge', tag: 'Brooklyn Bridge', town: 'New York', st: 'NY', lat: 40.70929, lon: -74.00073, vid: 'tErYxn2UM5Y', look: '~E' },
  { key: 'ec-liberty', ch: 'ec', venue: 'Statue of Liberty', title: 'Statue of Liberty', match: 'Statue of Liberty', tag: 'Statue of Liberty', town: 'New York', st: 'NY', lat: 40.68925, lon: -74.04455, vid: 'o5Ie_LpZ9uk' },
  { key: 'ec-911', ch: 'ec', venue: '9/11 Memorial', title: '9/11 Memorial', match: '9/11 Memorial', tag: '9/11 Memorial', town: 'New York', st: 'NY', lat: 40.71137, lon: -74.01327, vid: 'ZYQlLQHz2Mg', look: '~N' },
  { key: 'ec-lincolnharbor', ch: 'ec', venue: 'Sheraton Lincoln Harbor', title: 'Manhattan from Lincoln Harbor', match: 'Lincoln Harbor', tag: 'Lincoln Harbor', town: 'Weehawken', st: 'NJ', lat: 40.75878, lon: -74.02356, vid: 'vYedsV6r2l0', look: '~E' },
  { key: 'ec-skydeck', ch: 'ec', venue: 'Willis Tower', title: 'Chicago Skydeck (Willis Tower)', match: 'Skydeck', tag: 'Skydeck', town: 'Chicago', st: 'IL', lat: 41.87874, lon: -87.63596, vid: 'W9ghgZD6Ugw', look: '~E' },
  { key: 'ec-midway', ch: 'ec', venue: 'Midway Airport', title: 'Midway Airport', match: 'Midway Airport', tag: 'Midway Airport', town: 'Chicago', st: 'IL', lat: 41.78551, lon: -87.75172, vid: 'EiUyBIcG4fQ' },
  { key: 'ec-washmon', ch: 'ec', venue: 'Washington Monument', title: 'Washington Monument', match: 'Washington Monument', tag: 'Washington Monument', town: 'Washington', st: 'DC', lat: 38.88948, lon: -77.03524, vid: 'mG2gAWY_Guw' },
  { key: 'ec-philly', ch: 'ec', venue: 'The Franklin Institute', title: 'Philadelphia from the Franklin Institute', match: 'Live: Philadelphia', tag: 'Live: Philadelphia', town: 'Philadelphia', st: 'PA', lat: 39.95824, lon: -75.17308, vid: 'EE0L-iPdoeU', look: '~NE' },
  { key: 'ec-libertybell', ch: 'ec', venue: 'Liberty Bell Center', title: 'Liberty Bell and Independence Hall', match: 'Liberty Bell', tag: 'Liberty Bell', town: 'Philadelphia', st: 'PA', lat: 39.94995, lon: -75.15021, vid: 'F1EQEDL4ddU', look: '~S' },
  { key: 'ec-nola-street', ch: 'ec', venue: 'Cat’s Meow, Bourbon Street', title: 'Bourbon Street (street view)', match: 'New Orleans Street View', tag: 'New Orleans Street View', town: 'New Orleans', st: 'LA', lat: 29.95872, lon: -90.06568, vid: 'xqdukYhcGEU' },
  { key: 'ec-nola-balcony', ch: 'ec', venue: 'Cat’s Meow, Bourbon Street', title: 'Bourbon Street (balcony view)', match: 'New Orleans Balcony View', tag: 'New Orleans Balcony View', town: 'New Orleans', st: 'LA', lat: 29.95872, lon: -90.06568, vid: 'QxFFjXu_zqs' },
  { key: 'ec-portla', ch: 'ec', venue: 'Port of Los Angeles', title: 'Port of Los Angeles, San Pedro', match: 'Port of Los Angeles', tag: 'Port of Los Angeles', town: 'San Pedro', st: 'CA', lat: 33.73881, lon: -118.27870, vid: 'PJnUsRA4HLQ', look: '~N' },
  { key: 'ec-milwaukee', ch: 'ec', venue: 'Milwaukee RiverWalk', title: 'Milwaukee RiverWalk', match: 'Milwaukee, WI', tag: 'Milwaukee, WI', town: 'Milwaukee', st: 'WI', lat: 43.04171, lon: -87.90975, vid: 'MT5Og9gOKuM' },
  { key: 'ec-kc', ch: 'ec', venue: 'National WWI Museum and Memorial', title: 'Kansas City from the WWI Museum', match: 'Kansas City Cam', tag: 'Kansas City Cam', town: 'Kansas City', st: 'MO', lat: 39.08068, lon: -94.58608, vid: '9fzUjSTK5F8', look: '~N' },
  { key: 'ec-terminal', ch: 'ec', venue: 'Terminal Tower', title: 'Terminal Tower', match: 'Terminal Tower', tag: 'Terminal Tower', town: 'Cleveland', st: 'OH', lat: 41.49828, lon: -81.69381, vid: 'iHqqkh_Lths', look: '~NW' },
  // v3.112.0: the rest of EarthCam's US streams live on its YouTube channel's Live tab (3 Dec 2026). EarthCam allows its feeds on other
  // sites only under its media terms, so its cameras play here only as it posts them on YouTube. Positions: the landmark named
  // (OpenStreetMap: Anglin's Pier Reef, Greenville Zoo, the Tower of Voices, the World's Largest Buffalo); the town where only that is named.
  { key: 'ec-anglins', ch: 'ec', venue: 'Anglin\u2019s Pier', title: 'Anglin\u2019s Pier', match: 'Anglins Pier|Anglin\u2019s Pier|Anglin\'s Pier', tag: 'Pier', town: 'Lauderdale-By-The-Sea', st: 'FL', lat: 26.18692, lon: -80.09329, vid: 'BcvEo7ML2L4' },
  { key: 'ec-gvlzoo-barn', ch: 'ec', venue: 'Greenville Zoo', title: 'Greenville Zoo giraffe barn', match: 'Giraffe Cam Barn', tag: 'Giraffe Cam Barn', town: 'Greenville', st: 'SC', lat: 34.84690, lon: -82.38783, vid: '3P3238M9rtA' },
  { key: 'ec-gvlzoo-paddock', ch: 'ec', venue: 'Greenville Zoo', title: 'Greenville Zoo giraffe paddock', match: 'Giraffe Paddock', tag: 'Giraffe Paddock', town: 'Greenville', st: 'SC', lat: 34.84690, lon: -82.38783, vid: 'JOMP7iuVvRk' },
  { key: 'ec-wildwood', ch: 'ec', venue: 'The Wildwoods', title: 'The Wildwoods', match: 'Wildwoods', tag: 'Wildwoods', town: 'Wildwood', st: 'NJ', lat: 38.99178, lon: -74.81489, vid: '-Y7U1t8iTgk', look: '~SE' },
  { key: 'ec-buffalo', ch: 'ec', venue: 'World\u2019s Largest Buffalo', title: 'World\u2019s Largest Buffalo', match: 'Largest Buffalo', tag: 'Largest Buffalo', town: 'Jamestown', st: 'ND', lat: 46.88929, lon: -98.69858, vid: 'ieIn2xxR6Ho' },
  { key: 'ec-spiritlake', ch: 'ec', venue: 'Spirit Lake', title: 'Spirit Lake', match: 'Spirit Lake', tag: 'Spirit Lake', town: 'Spirit Lake', st: 'IA', lat: 43.42218, lon: -95.10222, vid: 'WHve7zk9jds' },
  { key: 'ec-gaylord', ch: 'ec', venue: 'Gaylord', title: 'Gaylord snowman cam', match: 'Snowman Cam', tag: 'Gaylord', town: 'Gaylord', st: 'MI', lat: 45.02751, lon: -84.67475, vid: 'TPGY7UYzbKw' },
  { key: 'ec-flight93', ch: 'ec', venue: 'Flight 93 National Memorial', title: 'Flight 93 Memorial, Tower of Voices', match: 'Flight 93', tag: 'Tower of Voices', town: 'Shanksville', st: 'PA', lat: 40.07714, lon: -78.88508, vid: 'OSI8qWMoK5E', look: 'S' },
  { key: 'ec-madison-in', ch: 'ec', venue: 'Madison', title: 'Madison, Indiana', match: 'Madison, Indiana', tag: 'Madison, Indiana', town: 'Madison', st: 'IN', lat: 38.73589, lon: -85.37996, vid: 'Ez6xC43MMTQ' },
  { key: 'ec-pigeonriver', ch: 'ec', venue: 'Pigeon River', title: 'Pigeon River', match: 'Pigeon River', tag: 'Pigeon River', town: 'Hartford', st: 'TN', lat: 35.81676, lon: -83.14321, vid: '6tq8S2pp8PQ' },
  { key: 'etv-whitehouse', ch: 'etv', venue: 'White House', title: 'White House', match: 'White House', tag: 'White House', town: 'Washington', st: 'DC', lat: 38.89764, lon: -77.03655, vid: '5p_KGD4fJZs', look: '~S' },
  { key: 'mke-live', ch: 'mke', venue: 'Steinmeyer Building', title: 'Downtown Milwaukee (MKE.com)', match: 'MKE Live Cam', tag: 'MKE Live Cam', town: 'Milwaukee', st: 'WI', lat: 43.04405, lon: -87.91402, vid: '7fZ2JLtv_c8' },
  { key: 'mke-river', ch: 'mke', venue: 'Steinmeyer Building', title: 'Milwaukee River (MKE.com)', match: 'MKE River Cam', tag: 'MKE River Cam', town: 'Milwaukee', st: 'WI', lat: 43.04405, lon: -87.91402, vid: 'JATo2lPJcaE', look: 'SSE' },
  { key: 'axmw-mke', ch: 'axmw', venue: '833 East Michigan', title: 'Milwaukee harbor and Summerfest grounds', match: 'Summerfest', tag: 'Summerfest', town: 'Milwaukee', st: 'WI', lat: 43.03723, lon: -87.90084, vid: 'ctrwip5GIb0', look: 'S' },
  { key: 'axmw-chi', ch: 'axmw', venue: 'Axis Experience Center, O’Hare', title: 'Chicago O’Hare-area rooftop', match: 'Chicago Axis', tag: 'Chicago Axis', town: 'Chicago', st: 'IL', lat: 41.98275, lon: -87.84343, vid: '2d2axdfZ0nA' },
  { key: 'axsc-frisco', ch: 'axsc', venue: 'The Star', title: 'Frisco, The Star', match: 'Dallas Axis Experience Center', tag: 'Dallas Axis Experience Center', town: 'Frisco', st: 'TX', lat: 33.10940, lon: -96.82498, vid: 'IpSUg5XA2bA' },
  { key: 'camst-atl', ch: 'camst', venue: 'The Pinnacle, Buckhead', title: 'Buckhead, Atlanta', match: 'ATL Axis', tag: 'ATL Axis', town: 'Atlanta', st: 'GA', lat: 33.85093, lon: -84.36073, vid: '7k7RTdANPqM' },
  { key: 'tp-venice', ch: 'tp', venue: 'Venice V Hotel', title: 'Venice Beach', match: 'Venice Beach', tag: 'Venice Beach', town: 'Venice (Los Angeles)', st: 'CA', lat: 33.97996, lon: -118.46877, vid: 'EO_1LWqsCNE' },
  { key: 'abc7sf-baybridge', ch: 'abc7sf', venue: 'ABC7 Broadcast Center', title: 'Bay Bridge from ABC7', match: 'Bay Bridge Live Camera', tag: 'Bay Bridge Live Camera', town: 'San Francisco', st: 'CA', lat: 37.80020, lon: -122.39959, vid: 'CXYr04BWvmc', look: '~NE' },
  { key: 'stl-pier23', ch: 'stl', venue: 'Pier 23 Cafe', title: 'Pier 23, San Francisco Bay', match: 'Pier 23', tag: 'Pier 23', town: 'San Francisco', st: 'CA', lat: 37.80332, lon: -122.40087, vid: 'PDKGik7Np88' },
  { key: 'stl-baltimore', ch: 'stl', venue: 'Inner Harbor', title: 'Baltimore', match: 'Baltimore, Maryland', tag: 'Baltimore, Maryland', town: 'Baltimore', st: 'MD', lat: 39.28596, lon: -76.61204, vid: 'fE02qa-Phs0' },
  { key: 'uw-tower', ch: 'uw', venue: 'UW Tower', title: 'Seattle from UW Tower', match: 'Continuum College', tag: 'Continuum College', town: 'Seattle', st: 'WA', lat: 47.66074, lon: -122.31467, vid: '9-hGCRgqMMs', look: '~SE' },
  { key: 'uw-lakewa', ch: 'uw', venue: 'Waterfront Activities Center', title: 'Lake Washington from UW', match: 'Lake Washington', tag: 'Lake Washington', town: 'Seattle', st: 'WA', lat: 47.64968, lon: -122.29871, vid: 'NCzKkn0wD30', look: '~SE' },
  { key: 'ptz-portmiami', ch: 'ptz', venue: 'PortMiami', title: 'PortMiami', match: 'Port Miami', tag: 'Port Miami', town: 'Miami', st: 'FL', lat: 25.77351, lon: -80.16920, vid: 'DxZziUUr6CY' },
  { key: 'hwd-beach', ch: 'hwd', venue: 'Hollywood Broadwalk', title: 'Hollywood Beach Broadwalk', match: 'Broadwalk', tag: 'Broadwalk', town: 'Hollywood', st: 'FL', lat: 26.01952, lon: -80.11514, vid: 'cmkAbDUEoyA' },
  { key: 'lvc-cityhall', ch: 'lvc', venue: 'Las Vegas City Hall', title: 'Las Vegas City Hall roof', match: 'City Hall Roof', tag: 'City Hall Roof', town: 'Las Vegas', st: 'NV', lat: 36.16730, lon: -115.14850, vid: 'T9me0N2i2M4' },
  { key: 'las-airport', ch: 'las', venue: 'Harry Reid International Airport', title: 'Harry Reid Airport and the Strip', match: 'Vegas Airport', tag: 'Vegas Airport', town: 'Las Vegas', st: 'NV', lat: 36.08610, lon: -115.16110, vid: 'iIUCaiiMmNs' },
  { key: 'wsmv-ne', ch: 'wsmv', venue: 'Downtown Nashville', title: 'Downtown Nashville, northeast view', match: 'Northeast View', tag: 'Northeast View', town: 'Nashville', st: 'TN', lat: 36.16228, lon: -86.77430, vid: 'Gw0FXKfyBno' },
  { key: 'wsmv-nissan', ch: 'wsmv', venue: 'Nissan Stadium', title: 'Downtown from Nissan Stadium', match: 'Nissan Stadium', tag: 'Nissan Stadium', town: 'Nashville', st: 'TN', lat: 36.16652, lon: -86.77131, vid: 'ATbtGvbExP4', look: '~SW' },
  { key: 'onb-broadway', ch: 'onb', venue: 'Lower Broadway', title: 'Lower Broadway', match: 'Lower Broadway', tag: 'Lower Broadway', town: 'Nashville', st: 'TN', lat: 36.16089, lon: -86.77828, vid: 'viULePW19AE', look: 'E' },
  { key: 'sdwc-harbor', ch: 'sdwc', venue: 'Harbor Island', title: 'Harbor Island', match: 'Harbor Island Live', tag: 'Harbor Island Live', town: 'San Diego', st: 'CA', lat: 32.72533, lon: -117.20642, vid: 'iaBfYxbmwXA', look: 'turns' },
  { key: 'sdwc-shelter', ch: 'sdwc', venue: 'Shelter Island', title: 'Shelter Island', match: 'Shelter Island Live', tag: 'Shelter Island Live', town: 'San Diego', st: 'CA', lat: 32.71131, lon: -117.23003, vid: 'OUB8NDFSmFI', look: 'turns' },
  { key: 'abc13-skyline', ch: 'abc13', venue: 'Downtown Houston', title: 'Downtown Houston skyline', match: 'Downtown Skyline', tag: 'Downtown Skyline', town: 'Houston', st: 'TX', lat: 29.75894, lon: -95.36770, vid: 'wUQc3RoLAPs' },
  { key: 'abc13-city', ch: 'abc13', venue: 'Houston', title: 'Houston city camera', match: 'Live City Camera', tag: 'Live City Camera', town: 'Houston', st: 'TX', lat: 29.75894, lon: -95.36770, vid: 'SDK_m1_BVJ4' },
  { key: 'abc13-galveston', ch: 'abc13', venue: 'Galveston Seawall', title: 'Galveston beach', match: 'Live Beach Camera', tag: 'Live Beach Camera', town: 'Galveston', st: 'TX', lat: 29.30771, lon: -94.76997, vid: 'HkHhXsWci7Q', look: '~SW' },
  { key: 'boesen-denver', ch: 'boesen', venue: 'Downtown Denver', title: 'Denver city camera', match: 'Denver City Camera', tag: 'Denver City Camera', town: 'Denver', st: 'CO', lat: 39.73924, lon: -104.98486, vid: 'E_VpviMTH9k' },
  { key: 'gdyr-bullard', ch: 'gdyr', venue: 'Bullard Wash', title: 'Bullard Wash, Goodyear', match: 'Bullard Wash', tag: 'Bullard Wash', town: 'Goodyear', st: 'AZ', lat: 33.46041, lon: -112.38369, vid: 'vaPiidcJMr4' },
  { key: 'mncam-msp', ch: 'mncam', venue: 'MSP Airport', title: 'Minneapolis–St. Paul Airport', match: 'MSP Webcam', tag: 'MSP Webcam', town: 'Minneapolis', st: 'MN', lat: 44.87802, lon: -93.22093, vid: 'ChrgcfLhBTU' },
  { key: 'boatnerd-detroit', ch: 'boatnerd', venue: 'Dossin Great Lakes Museum', title: 'Detroit River from the Dossin Museum', match: 'Dossin', tag: 'Dossin', town: 'Detroit', st: 'MI', lat: 42.33462, lon: -82.98545, vid: '1KG2FbTdUAM', look: 'turns' },
  { key: 'fox2stl-lambert', ch: 'fox2stl', venue: 'Lambert Airport', title: 'Lambert Airport', match: 'Lambert', tag: 'Lambert', town: 'St. Louis', st: 'MO', lat: 38.74963, lon: -90.37047, vid: 'GzMKaI8NZng' },
  { key: 'cpl-weather', ch: 'cpl', venue: 'Cleveland Public Library', title: 'Cleveland Public Library weather camera', match: 'Weather Camera', tag: 'Weather Camera', town: 'Cleveland', st: 'OH', lat: 41.50117, lon: -81.69180, vid: '7BZp9mivXR8', look: 'NW' },
  { key: 'pcw-koin-sw', ch: 'pcw', venue: 'KOIN Tower', title: 'KOIN Tower, southwest view', match: 'Southwest View', tag: 'Southwest View', town: 'Portland', st: 'OR', lat: 45.51314, lon: -122.67773, vid: 'z6EO3VeAg6s', look: 'SW' },
  { key: 'ut-river', ch: 'ut', venue: 'University of Tampa', title: 'Hillsborough River, University of Tampa', match: 'Riverfront Webcam', tag: 'Riverfront Webcam', town: 'Tampa', st: 'FL', lat: 27.94735, lon: -82.46542, vid: 'QvNWCIOaB4Y', look: 'E' },
  // v3.104.0: more cities. Matched by their own label as above; positions geocoded with OpenStreetMap (Nominatim) on 2 December 2026.
  // Downtown Dayton, Tucson, Council Bluffs and CamStreamer's Fort Lauderdale camera publish no spot and sit at the city hall.
  { key: 'dhc-canal', ch: 'dhc', venue: 'Duluth Ship Canal', title: 'Duluth Ship Canal and Aerial Lift Bridge', match: 'Duluth Canal Cam', tag: 'Duluth Canal Cam', town: 'Duluth', st: 'MN', lat: 46.77895, lon: -92.09287, vid: 'HPS48TMmNag', look: '~NE' },
  { key: 'dhc-aquarium', ch: 'dhc', venue: 'Great Lakes Aquarium', title: 'Harbor Plaza and the Great Lakes Aquarium', match: 'Harbor Plaza', tag: 'Harbor Plaza', town: 'Duluth', st: 'MN', lat: 46.77897, lon: -92.10011, vid: 'bBubIPZYVt0', look: '~E' },
  { key: 'dhc-bayfront', ch: 'dhc', venue: 'Bayfront Festival Park', title: 'Duluth Bayfront', match: 'Bayfront Cam', tag: 'Bayfront Cam', town: 'Duluth', st: 'MN', lat: 46.77780, lon: -92.10243, vid: 'EbVlhVeD3jA', look: '~E' },
  { key: 'dhc-pierb', ch: 'dhc', venue: 'Pier B Resort', title: 'Duluth harbor from Pier B', match: 'Pier B Cam', tag: 'Pier B Cam', town: 'Duluth', st: 'MN', lat: 46.77654, lon: -92.10324, vid: 'c1kfkIoF0k0', look: '~E' },
  { key: 'dhc-wipoint', ch: 'dhc', venue: 'Wisconsin Point', title: 'Wisconsin Point, Superior', match: 'Wisconsin Point', tag: 'Wisconsin Point', town: 'Superior', st: 'WI', lat: 46.70334, lon: -92.00880, vid: 'i2rSgt5t_p4' },
  { key: 'neenah-harbor', ch: 'neenah', venue: 'Neenah Harbor', title: 'Neenah Harbor', match: 'Harbor Cam', tag: 'Harbor Cam', town: 'Neenah', st: 'WI', lat: 44.18212, lon: -88.44835, vid: 'Wb763UMrNxo' },
  { key: 'neenah-rec', ch: 'neenah', venue: 'Recreation Park', title: 'Neenah Recreation Park', match: 'Rec Park Cam', tag: 'Rec Park Cam', town: 'Neenah', st: 'WI', lat: 44.17603, lon: -88.44679, vid: 'PduE4p0YzTo', look: '~SE' },
  { key: 'vsheb-beach', ch: 'vsheb', venue: 'Sheboygan lakefront', title: 'Sheboygan beach', match: 'Beach Camera', tag: 'Beach Camera', town: 'Sheboygan', st: 'WI', lat: 43.75303, lon: -87.70320, vid: '13j5iZkMpbE', look: 'turns' },
  { key: 'vsheb-blue', ch: 'vsheb', venue: 'Blue Harbor Resort', title: 'Blue Harbor Resort', match: 'Blue Harbor', tag: 'Blue Harbor', town: 'Sheboygan', st: 'WI', lat: 43.74674, lon: -87.70539, vid: 'ABRrwDe5Hho', look: 'turns' },
  { key: 'vsheb-marina', ch: 'vsheb', venue: 'Harbor Centre Marina', title: 'Sheboygan marina', match: 'Marina Camera', tag: 'Marina Camera', town: 'Sheboygan', st: 'WI', lat: 43.75262, lon: -87.70038, vid: 'lu-YXDumeps', look: 'turns' },
  { key: 'sbay-north', ch: 'sbay', venue: 'Door County Maritime Museum', title: 'Sturgeon Bay from the museum tower, north', match: 'North Tower', tag: 'North Tower', town: 'Sturgeon Bay', st: 'WI', lat: 44.83028, lon: -87.38296, vid: 'ZYKB7IqxMZ4', look: 'N' },
  { key: 'sbay-south', ch: 'sbay', venue: 'Door County Maritime Museum', title: 'Sturgeon Bay from the museum, south', match: 'South View', tag: 'South View', town: 'Sturgeon Bay', st: 'WI', lat: 44.83028, lon: -87.38296, vid: 'bUomNllBJRU', look: 'S' },
  { key: 'fr24-mke', ch: 'fr24', venue: 'Milwaukee Mitchell International Airport', title: 'Milwaukee Mitchell Airport', match: 'MKE Airport', tag: 'MKE Airport', town: 'Milwaukee', st: 'WI', lat: 42.94654, lon: -87.89726, vid: 'sJl7PsdHxWM' },
  { key: 'fr24-msy', ch: 'fr24', venue: 'Louis Armstrong New Orleans International Airport', title: 'New Orleans airport', match: 'MSY Airport', tag: 'MSY Airport', town: 'Kenner', st: 'LA', lat: 29.99420, lon: -90.26430, vid: 'iZRbml7fnXI' },
  { key: 'fr24-rno', ch: 'fr24', venue: 'Reno–Tahoe International Airport', title: 'Reno–Tahoe airport', match: 'RNO Airport', tag: 'RNO Airport', town: 'Reno', st: 'NV', lat: 39.49828, lon: -119.76880, vid: 'fFl0qD108sk' },
  { key: 'corpx-skyline', ch: 'corpx', venue: 'RiverCenter, Covington', title: 'Cincinnati skyline from Covington', match: 'Cincinnati Skyline', tag: 'Cincinnati Skyline', town: 'Covington', st: 'KY', lat: 39.09030, lon: -84.50990, vid: 'OC0Ujemc4S4' },
  { key: 'wdtn-downtown', ch: 'wdtn', venue: 'Downtown Dayton', title: 'Downtown Dayton', match: 'Downtown Dayton', tag: 'Downtown Dayton', town: 'Dayton', st: 'OH', lat: 39.75956, lon: -84.19401, vid: 'U-IugjfRLGw', look: '~N' },
  { key: 'btpm-roof', ch: 'btpm', venue: 'Buffalo Toronto Public Media', title: 'Buffalo from the BTPM roof', match: 'Roof Cam', tag: 'Roof Cam', town: 'Buffalo', st: 'NY', lat: 42.88222, lon: -78.87925, vid: 'Mb5uJu-64UA', look: '~NE' },
  { key: 'wivb-dyouville', ch: 'wivb', venue: 'D’Youville University', title: 'Buffalo from D’Youville University', match: 'Youville University', tag: 'Youville University', town: 'Buffalo', st: 'NY', lat: 42.90284, lon: -78.89102, vid: 'THhGg3qHP3Y', look: '~SE' },
  { key: 'wivb-sheas', ch: 'wivb', venue: 'Shea’s Buffalo Theatre', title: 'Shea’s Buffalo, Theatre District', match: 'Shea', tag: 'Shea', town: 'Buffalo', st: 'NY', lat: 42.89186, lon: -78.87319, vid: 'xf_gG2cfqtc' },
  { key: 'bnp-park', ch: 'bnp', venue: 'Buffalo Naval Park', title: 'Buffalo Naval & Military Park', match: 'Naval Park', tag: 'Naval Park', town: 'Buffalo', st: 'NY', lat: 42.87649, lon: -78.87854, vid: '8HHdLeK4QR0', look: '~SE' },
  { key: 'csm-church', ch: 'csm', venue: 'Church Street Marketplace', title: 'Church Street Marketplace', match: 'Church Street', tag: 'Church Street', town: 'Burlington', st: 'VT', lat: 44.47870, lon: -73.21267, vid: 'zl1woMXGGmQ', look: 'turns' },
  { key: 'rch-beach', ch: 'rch', venue: 'Resorts Casino Hotel', title: 'Atlantic City beach and Boardwalk', match: 'Beach Camera', tag: 'Beach Camera', town: 'Atlantic City', st: 'NJ', lat: 39.35921, lon: -74.42212, vid: 'vVyBOU9Huvo', look: 'NE' },
  { key: 'ncsu-belltower', ch: 'ncsu', venue: 'NC State Memorial Belltower', title: 'NC State Memorial Belltower', match: 'Belltower', tag: 'Belltower', town: 'Raleigh', st: 'NC', lat: 35.78614, lon: -78.66350, vid: 'D9nujG0PUTQ', look: 'S' },
  { key: 'cary-park', ch: 'cary', venue: 'Downtown Cary Park', title: 'Downtown Cary Park', match: 'Downtown Cary Park', tag: 'Downtown Cary Park', town: 'Cary', st: 'NC', lat: 35.78384, lon: -78.77988, vid: 'YVXZk3-kzcI' },
  { key: 'apex-downtown', ch: 'apex', venue: 'Salem Street', title: 'Downtown Apex', match: 'Apex Downtown', tag: 'Apex Downtown', town: 'Apex', st: 'NC', lat: 35.75234, lon: -78.84223, vid: 'AP7LdMGL2yU' },
  { key: 'cofc-ne', ch: 'cofc', venue: 'College of Charleston', title: 'Charleston, northeast from the College of Charleston', match: 'Northeast View', tag: 'Northeast View', town: 'Charleston', st: 'SC', lat: 32.78409, lon: -79.93800, vid: 'Mf_4c_8uVoI', look: 'NE' },
  { key: 'cofc-campus', ch: 'cofc', venue: 'College of Charleston', title: 'College of Charleston campus', match: 'Campus View', tag: 'Campus View', town: 'Charleston', st: 'SC', lat: 32.78409, lon: -79.93800, vid: 'ukJdF27YDVg', look: 'S' },
  { key: 'mbt-boardwalk', ch: 'mbt', venue: 'Myrtle Beach Boardwalk', title: 'Myrtle Beach Boardwalk', match: 'Boardwalk Cam', tag: 'Boardwalk Cam', town: 'Myrtle Beach', st: 'SC', lat: 33.68976, lon: -78.88111, vid: 'UKtfCDXhCq0', look: 'NE' },
  { key: 's911-jaxbeach', ch: 's911', venue: 'Best Western Oceanfront', title: 'Jacksonville Beach', match: 'Best Western', tag: 'Best Western', town: 'Jacksonville Beach', st: 'FL', lat: 30.29164, lon: -81.38978, vid: 'bZ4uxyLqV-E', look: 'E' },
  { key: 'ssa-lions', ch: 'ssa', venue: 'Bridge of Lions', title: 'Bridge of Lions', match: 'Bridge of Lions LIVE', tag: 'Bridge of Lions LIVE', town: 'St. Augustine', st: 'FL', lat: 29.89291, lon: -81.30738, vid: '0lox0s8zNcU', look: 'E' },
  { key: 'ssa-castillo', ch: 'ssa', venue: 'Castillo de San Marcos', title: 'Castillo de San Marcos', match: 'Castillo de San Marcos', tag: 'Castillo de San Marcos', town: 'St. Augustine', st: 'FL', lat: 29.89790, lon: -81.31174, vid: 'FyGb2TZB344' },
  { key: 'wghf-downtown', ch: 'wghf', venue: 'Downtown Winter Garden', title: 'Downtown Winter Garden', match: 'Winter Garden', tag: 'Winter Garden', town: 'Winter Garden', st: 'FL', lat: 28.56596, lon: -81.58509, vid: 'sKcmQQqzQcM', look: 'turns' },
  { key: 'ptz-keywest', ch: 'ptz', venue: 'Key West Harbor', title: 'Key West Harbor', match: 'Key West Harbor', tag: 'Key West Harbor', town: 'Key West', st: 'FL', lat: 24.55919, lon: -81.80675, vid: 'iHJbTrQSZys' },
  { key: 'fktv-bight', ch: 'fktv', venue: 'Key West Bight Marina', title: 'Key West Bight', match: 'Key West Bight', tag: 'Key West Bight', town: 'Key West', st: 'FL', lat: 24.56196, lon: -81.80171, vid: 'Y5ypYTZs-7o', look: '~NE' },
  { key: 'pim-duval', ch: 'pim', venue: 'Sloppy Joe’s, Duval Street', title: 'Duval Street', match: 'Live Duval Street', tag: 'Live Duval Street', town: 'Key West', st: 'FL', lat: 24.55911, lon: -81.80496, vid: 'GYEdeLtxz6c' },
  { key: 'pim-southernmost', ch: 'pim', venue: 'Southernmost Point', title: 'Southernmost Point', match: 'Southernmost Point', tag: 'Southernmost Point', town: 'Key West', st: 'FL', lat: 24.54653, lon: -81.79748, vid: '8XeDKZCR9GQ', look: 'S' },
  { key: 'ptz-ftlbeach', ch: 'ptz', venue: 'Fort Lauderdale Beach', title: 'Fort Lauderdale Beach', match: 'Fort Lauderdale Beach', tag: 'Fort Lauderdale Beach', town: 'Fort Lauderdale', st: 'FL', lat: 26.11314, lon: -80.10449, vid: 'pXx3YQVSUGg' },
  { key: 'camst-ftl', ch: 'camst', venue: 'Axis Experience Center', title: 'Fort Lauderdale, Axis Experience Center', match: 'Ft. Lauderdale Axis', tag: 'Ft. Lauderdale Axis', town: 'Fort Lauderdale', st: 'FL', lat: 26.12368, lon: -80.14328, vid: '_tam0-UVAcY', look: 'E' },
  { key: 'ozl-miami', ch: 'ozl', venue: 'MacArthur Causeway', title: 'Miami skyline and Biscayne Bay', match: 'MacArthur Causeway', tag: 'MacArthur Causeway', town: 'Miami', st: 'FL', lat: 25.78312, lon: -80.17449, vid: 'NGkc-2iuhCw', look: 'S' },
  { key: 'frch-beach', ch: 'frch', venue: 'Frenchy’s Rockaway Grill', title: 'Clearwater Beach', match: 'Clearwater Beach Cam', tag: 'Clearwater Beach Cam', town: 'Clearwater', st: 'FL', lat: 27.98354, lon: -82.82779, vid: 'rxBBRLWF0mM', look: 'W' },
  { key: 'chat-north', ch: 'chat', venue: 'Walnut Street Bridge', title: 'Walnut Street Bridge, north', match: 'Walking Bridge North', tag: 'Walking Bridge North', town: 'Chattanooga', st: 'TN', lat: 35.05905, lon: -85.30720, vid: 'qiraUqgVOrs', look: 'SW' },
  { key: 'chat-south', ch: 'chat', venue: 'Walnut Street Bridge', title: 'Walnut Street Bridge, south', match: 'Walking Bridge South', tag: 'Walking Bridge South', town: 'Chattanooga', st: 'TN', lat: 35.05905, lon: -85.30720, vid: 'gHLyTuOMoyc', look: 'turns' },
  { key: 'ozp-parkshore', ch: 'ozp', venue: 'Park Shore Waikiki', title: 'Waikiki from the Park Shore', match: 'Park Shore Waikiki', tag: 'Park Shore Waikiki', town: 'Honolulu', st: 'HI', lat: 21.27200, lon: -157.82241, vid: 'kCPppYpcY_s', look: '~SW' },
  { key: 'ozl-waikiki', ch: 'ozl', venue: 'Waikiki Beach Marriott', title: 'Waikiki Beach', match: 'Waikiki Beach', tag: 'Waikiki Beach', town: 'Honolulu', st: 'HI', lat: 21.27345, lon: -157.82247, vid: 'YN_hKunSIg0', look: '~W' },
  { key: 'waqa-surf', ch: 'waqa', venue: 'Waikiki Aquarium', title: 'South Shore surf, Waikiki', match: 'South Shore Surf Cam', tag: 'South Shore Surf Cam', town: 'Honolulu', st: 'HI', lat: 21.26567, lon: -157.82172, vid: 'WIUg8wzhq1g', look: '~W' },
  { key: 'rarch-arch', ch: 'rarch', venue: 'Reno Arch', title: 'Reno Arch', match: 'Reno Arch', tag: 'Reno Arch', town: 'Reno', st: 'NV', lat: 39.52813, lon: -119.81366, vid: 'laopqyiYlxg' },
  { key: 'rplaza-plaza', ch: 'rplaza', venue: 'Reno City Plaza', title: 'Reno City Plaza', match: 'City Plaza', tag: 'City Plaza', town: 'Reno', st: 'NV', lat: 39.52777, lon: -119.81315, vid: 'Aea4taIIVPE' },
  { key: 'unr-quad', ch: 'unr', venue: 'University of Nevada, Reno', title: 'University of Nevada, Reno Quadrangle', match: 'Quadrangle', tag: 'Quadrangle', town: 'Reno', st: 'NV', lat: 39.54427, lon: -119.81631, vid: '5vsOc_X2XKA', look: 'N' },
  { key: 'tls-tucson', ch: 'tls', venue: 'Downtown Tucson', title: 'Downtown Tucson', match: 'Tucson Live Stream', tag: 'Tucson Live Stream', town: 'Tucson', st: 'AZ', lat: 32.22262, lon: -110.97477, vid: 'T1xu3QXxlDY', look: 'NE' },
  { key: 'phl-casco', ch: 'phl', venue: 'Portland Head Light', title: 'Portland Head Light and Casco Bay', match: 'Portland Head Light', tag: 'Portland Head Light', town: 'Cape Elizabeth', st: 'ME', lat: 43.62311, lon: -70.20787, vid: 'rArvNLNmhOo', look: 'N' },
  { key: 'lpfa-light', ch: 'lpfa', venue: 'Lorain Lighthouse', title: 'Lorain Lighthouse', match: 'Lighthouse Cam', tag: 'Lighthouse Cam', town: 'Lorain', st: 'OH', lat: 41.47757, lon: -82.19056, vid: 'AinDIqEXEu4', look: 'turns' },
  { key: 'stl-jeff', ch: 'stl', venue: 'Big Four Station', title: 'Ohio River and Louisville from Jeffersonville', match: 'Jeffersonville', tag: 'Jeffersonville', town: 'Jeffersonville', st: 'IN', lat: 38.27087, lon: -85.74212, vid: 'MqzQdTHCTOg' },
  { key: 'stl-lakehood', ch: 'stl', venue: 'Lake Hood Seaplane Base', title: 'Lake Hood Seaplane Base', match: 'Lake Hood', tag: 'Lake Hood', town: 'Anchorage', st: 'AK', lat: 61.18403, lon: -149.97192, vid: '61pi8UjLOlo' },
  { key: 'ec-councilbluffs', ch: 'ec', venue: 'Council Bluffs', title: 'Council Bluffs', match: 'Council Bluffs', tag: 'Council Bluffs', town: 'Council Bluffs', st: 'IA', lat: 41.25805, lon: -95.85085, vid: 'qsrevo5Vdkw', look: '~W' },
  // v3.105.0: Boston and Maine Live's other 49 single-place cameras (83 streams were live on 2 December 2026; three montages, a camera in
  // Italy, one in Canada, an indoor shop camera and one with no published town are left out). Each matches only by its own label, a phrase
  // in its stream title and in no other live title on the channel. Positions: the venue each stream's description names, geocoded with
  // OpenStreetMap (Nominatim) on 2 December 2026; where none is named, the lake or village (Sebec Lake, Shrewsbury, Southwest Harbor,
  // Annisquam, Greenville for the Wildlands Barn, Jackman village for the two Big Wood Lake cabins).
  { key: 'bml-fenway', ch: 'bml', venue: 'New Día Fenway', title: 'Fenway Park, from Lansdowne Street', match: 'Fenway Park', tag: 'Fenway Park', town: 'Boston', st: 'MA', lat: 42.34725, lon: -71.09731, vid: 'McxGia0qxq0' },
  { key: 'bml-monson-lake', ch: 'bml', venue: 'Lakeshore House', title: 'Lake Hebron, Monson', match: 'Monson, Maine US - Live', tag: 'Monson, Maine US - Live', town: 'Monson', st: 'ME', lat: 45.28561, lon: -69.49969, vid: 'Vz3pCfSinek', look: '~SW' },
  { key: 'bml-piscataqua', ch: 'bml', venue: 'Piscataqua River', title: 'Piscataqua River tugboats and shipping', match: 'Piscataqua River', tag: 'Piscataqua River', town: 'Portsmouth', st: 'NH', lat: 43.07915, lon: -70.75810, vid: 'BEG9zonwEQ4', look: '~NW' },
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
  { key: 'bml-monadnock', ch: 'bml', venue: 'Franklin Pierce University', title: 'Mt Monadnock from Franklin Pierce University', match: 'Monadnock', tag: 'Monadnock', town: 'Rindge', st: 'NH', lat: 42.77754, lon: -72.05400, vid: 'yGLI83HgsMw', look: '~NW' },
  { key: 'bml-wildlands', ch: 'bml', venue: 'Wildlands Barn', title: 'Wildlands Barn, Moosehead Lake', match: 'Wildlands Barn', tag: 'Wildlands Barn', town: 'Greenville', st: 'ME', lat: 45.45896, lon: -69.59168, vid: 'InYOVxGg_uI' },
  { key: 'bml-cundy-n', ch: 'bml', venue: 'Cundy Harbor Library', title: 'Cundy Harbor (north), Harpswell', match: 'Cundy Harbor North', tag: 'Cundy Harbor North', town: 'Harpswell', st: 'ME', lat: 43.79151, lon: -69.89286, vid: 'GbpxtPr-aI0' },
  { key: 'bml-cundy-s', ch: 'bml', venue: 'Cundy Harbor Library', title: 'Cundy Harbor (south), Harpswell', match: 'Cundy Harbor South', tag: 'Cundy Harbor South', town: 'Harpswell', st: 'ME', lat: 43.79151, lon: -69.89286, vid: 'NMsh1qyZPXQ' },
  { key: 'bml-barnstable', ch: 'bml', venue: 'Mattakeese Wharf', title: 'Barnstable Harbor', match: 'Barnstable', tag: 'Barnstable', town: 'Barnstable', st: 'MA', lat: 41.70723, lon: -70.29914, vid: 'cCg-J04fSuQ', look: '~N' },
  { key: 'bml-greenville-airport', ch: 'bml', venue: 'Greenville Municipal Airport', title: 'Greenville airport', match: 'Airport Cam Live', tag: 'Airport Cam Live', town: 'Greenville', st: 'ME', lat: 45.46337, lon: -69.55278, vid: '1o39CobYA7Y' },
  { key: 'bml-nubble', ch: 'bml', venue: 'Fox’s Lobster House', title: 'Nubble Lighthouse', match: 'Nubble Lighthouse', tag: 'Nubble Lighthouse', town: 'York', st: 'ME', lat: 43.16601, lon: -70.59402, vid: 'M6LiCaJKfMA', look: '~E' },
  { key: 'bml-conway-rr', ch: 'bml', venue: 'Conway Scenic Railroad', title: 'Conway Scenic Railroad, North Conway', match: 'Conway Scenic Railroad', tag: 'Conway Scenic Railroad', town: 'North Conway', st: 'NH', lat: 44.05193, lon: -71.12874, vid: '3w3tepBwtRI' },
  { key: 'bml-northconway', ch: 'bml', venue: 'Norcross Place', title: 'North Conway Village', match: 'North Conway, New Hampshire - LIVE CAM', tag: 'North Conway, New Hampshire - LIVE CAM', town: 'North Conway', st: 'NH', lat: 44.03778, lon: -71.12382, vid: 'H8bFFw-0ZQE' },
  { key: 'bml-katahdin', ch: 'bml', venue: 'New England Outdoor Center', title: 'Mt Katahdin from Millinocket Lake', match: 'Mt Katahdin, Maine - LIVE', tag: 'Mt Katahdin, Maine - LIVE', town: 'Millinocket', st: 'ME', lat: 45.72635, lon: -68.81822, vid: 'HbM0rE2KGJs' },
  { key: 'bml-katahdin-stars', ch: 'bml', venue: 'New England Outdoor Center', title: 'Mt Katahdin night-sky camera', match: 'Aurora, Meteors', tag: 'Aurora, Meteors', town: 'Millinocket', st: 'ME', lat: 45.72635, lon: -68.81822, vid: 'lzHbycN2CmY' },
  { key: 'bml-annisquam', ch: 'bml', venue: 'Annisquam Yacht Club', title: 'Annisquam River, Gloucester', match: 'Annisquam', tag: 'Annisquam', town: 'Gloucester', st: 'MA', lat: 42.65843, lon: -70.67727, vid: '_j1qgdMnifk' },
  { key: 'bml-yorkbeach-2', ch: 'bml', venue: 'Anchorage Inn', title: 'York Beach (south view)', match: 'Anchorage Inn, Live Cam 2', tag: 'Anchorage Inn, Live Cam 2', town: 'York Beach', st: 'ME', lat: 43.15913, lon: -70.62226, vid: 'V5ZGle1_tAI', look: 'S' },
  { key: 'bml-yorkbeach-1', ch: 'bml', venue: 'Anchorage Inn', title: 'York Beach (north view)', match: 'Anchorage Inn, Live Cam 1', tag: 'Anchorage Inn, Live Cam 1', town: 'York Beach', st: 'ME', lat: 43.15913, lon: -70.62226, vid: 'JhzmoVE_Xag', look: 'N' },
  { key: 'bml-bassriver', ch: 'bml', venue: 'Bass River', title: 'Bass River, Cape Cod', match: 'Bass River', tag: 'Bass River', town: 'Yarmouth', st: 'MA', lat: 41.65289, lon: -70.20363, vid: '-uE-gOt6shs' },
  { key: 'bml-mooselook', ch: 'bml', venue: 'The Dunn Compound', title: 'Mooselookmeguntic Lake', match: 'Mooselookmeguntic', tag: 'Mooselookmeguntic', town: 'Rangeley', st: 'ME', lat: 44.92875, lon: -70.80919, vid: 'MOBWD8WBiD4' },
  { key: 'bml-blockisland', ch: 'bml', venue: 'North Lighthouse', title: 'North Lighthouse, Block Island', match: 'Block Island', tag: 'Block Island', town: 'New Shoreham', st: 'RI', lat: 41.22790, lon: -71.57524, vid: 'ejDld-hWwiU', look: '~N' },
  { key: 'bml-effingham-1', ch: 'bml', venue: 'Effingham Town Hall', title: 'Effingham (cam 1)', match: 'Effingham', tag: 'CAM 1', town: 'Effingham', st: 'NH', lat: 43.79479, lon: -71.04646, vid: 'HERP-WFHLCM' },
  { key: 'bml-effingham-2', ch: 'bml', venue: 'Effingham Town Hall', title: 'Effingham (cam 2)', match: 'Effingham', tag: 'CAM 2', town: 'Effingham', st: 'NH', lat: 43.79479, lon: -71.04646, vid: 'DTlS71DA-es' },
  { key: 'bml-cozycove', ch: 'bml', venue: 'Cozy Cove Cabins', title: 'Big Wood Lake, Jackman (Cozy Cove)', match: 'Cozy Cove', tag: 'Cozy Cove', town: 'Jackman', st: 'ME', lat: 45.62376, lon: -70.25398, vid: 'Sk1vBzY2BjE' },
  { key: 'bml-sallymtn', ch: 'bml', venue: 'Sally Mountain Cabins', title: 'Big Wood Lake, Jackman (Sally Mountain)', match: 'Sally Mountain', tag: 'Sally Mountain', town: 'Jackman', st: 'ME', lat: 45.62376, lon: -70.25398, vid: 'djeIw7J94kY' },
  { key: 'bml-kennebunk', ch: 'bml', venue: 'Seaside Inn', title: 'Kennebunk Beach', match: 'Seaside Inn', tag: 'Seaside Inn', town: 'Kennebunk', st: 'ME', lat: 43.34883, lon: -70.47932, vid: 'MnBqd6bB4Jw', look: '~S' },
  { key: 'bml-indianhill', ch: 'bml', venue: 'Indian Hill Trading Post', title: 'Moosehead Lake from Indian Hill', match: 'Indian Hill', tag: 'Indian Hill', town: 'Greenville', st: 'ME', lat: 45.44951, lon: -69.59008, vid: '2Ack58jjvlE', look: '~N' },
  { key: 'bml-attitash', ch: 'bml', venue: 'Attitash Mountain Village', title: 'Attitash Mountain Village', match: 'Attitash', tag: 'Attitash', town: 'Bartlett', st: 'NH', lat: 44.08339, lon: -71.23104, vid: 'dk8UdsE-BNQ', look: '~S' },
  { key: 'bml-westfield-rail', ch: 'bml', venue: 'Pilgrim Candle', title: 'Westfield railfan cam', match: 'Railfan Cam', tag: 'Railfan Cam', town: 'Westfield', st: 'MA', lat: 42.12988, lon: -72.74453, vid: 'e3AB9nAhqjA', look: '~W' },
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
  { key: 'jdfc-west', ch: 'jdfc', venue: 'Juan de Fuca Cottages', title: 'Dungeness Bay, Sequim', match: 'Dungeness Bay Webcam', tag: 'Dungeness Bay Webcam', town: 'Sequim', st: 'WA', lat: 48.14676, lon: -123.12323, vid: 'L7k3FHk2gCM', look: 'W' },
  { key: 'jdfe-east', ch: 'jdfe', venue: 'Juan de Fuca Cottages', title: 'Dungeness Bay, Sequim (east)', match: 'EAST Dungeness Bay', tag: 'EAST Dungeness Bay', town: 'Sequim', st: 'WA', lat: 48.14676, lon: -123.12323, vid: 'YCgbNaF6VfU', look: 'E' },
  { key: 'ppa-jwm', ch: 'ppa', venue: 'John Wayne Marina', title: 'John Wayne Marina, Sequim', match: 'JWM Main Webcam', tag: 'JWM Main Webcam', town: 'Sequim', st: 'WA', lat: 48.06287, lon: -123.03969, vid: 'o76PCTDyR0Q' },
  { key: 'ppa-jwm2', ch: 'ppa', venue: 'John Wayne Marina', title: 'John Wayne Marina boat launch, Sequim', match: 'JMW Webcam 2', tag: 'JMW Webcam 2', town: 'Sequim', st: 'WA', lat: 48.06287, lon: -123.03969, vid: 'weaRP4GtMW8' },
  { key: 'ppa-harbor', ch: 'ppa', venue: 'Port Angeles Harbor', title: 'Port Angeles Harbor', match: 'Port Angeles Harbor', tag: 'Port Angeles Harbor', town: 'Port Angeles', st: 'WA', lat: 48.12872, lon: -123.43060, vid: 'TXGu1Kv2bao', look: 'SE' },
  { key: 'wala-scarletpearl', ch: 'wala', venue: 'Scarlet Pearl Casino Resort', title: 'D’Iberville and Back Bay of Biloxi', match: 'Scarlet Pearl', tag: 'Scarlet Pearl', town: 'D’Iberville', st: 'MS', lat: 30.42466, lon: -88.89021, vid: 'fYsEy6RFskY', look: 'W' },
  { key: 'biloxi-light', ch: 'biloxi', venue: 'Biloxi Lighthouse', title: 'Biloxi Lighthouse', match: 'Biloxi Lighthouse', tag: 'Biloxi Lighthouse', town: 'Biloxi', st: 'MS', lat: 30.39442, lon: -88.90122, vid: 'pQgC_z1AW5M', look: 'W' },
  { key: 'garjen-hurley', ch: 'garjen', venue: 'Hurley Medical Center', title: 'Flint weather camera, Hurley Medical Center', match: 'Hurley Medical Center', tag: 'Hurley Medical Center', town: 'Flint', st: 'MI', lat: 43.02144, lon: -83.70458, vid: 'KxcvJfGipEE' },
  { key: 'mwn-burton', ch: 'mwn', venue: 'Burton', title: 'Burton nature camera', match: 'Burton, MI', tag: 'Burton, MI', town: 'Burton', st: 'MI', lat: 42.98973, lon: -83.63350, vid: 'uq8Zn5HGxXw' },
  { key: 'warton-pflugerville', ch: 'warton', venue: 'Villages of Hidden Lake', title: 'Pflugerville weather camera, toward Austin', match: 'Villages of Hidden Lake', tag: 'Villages of Hidden Lake', town: 'Pflugerville', st: 'TX', lat: 30.44935, lon: -97.57103, vid: 'oHEkMeSQbPw' },
  { key: 'vrf-spokane', ch: 'vrf', venue: 'BNSF Spokane Subdivision, MP 71.9', title: 'Downtown Spokane railcam', match: 'Spokane, Washington', tag: 'Spokane, Washington', town: 'Spokane', st: 'WA', lat: 47.65641, lon: -117.41541, vid: '2blgPhEGUy0', look: 'E' },
  { key: 'vrf-tower55', ch: 'vrf', venue: 'Tower 55', title: 'Tower 55 railcam, Fort Worth', match: 'Tower 55', tag: 'Tower 55', town: 'Fort Worth', st: 'TX', lat: 32.74481, lon: -97.32125, vid: 'blcDjPvPbss' },
  { key: 'mtspk-lodge1', ch: 'mtspk', venue: 'Mt. Spokane, Lodge 1', title: 'Mt. Spokane, Hourglass from Lodge 1', match: 'Hourglass', tag: 'Hourglass', town: 'Mead (Mt. Spokane)', st: 'WA', lat: 47.92129, lon: -117.11409, vid: 'rvY2pHYzMlE' },
  { key: 'mtspk-lodge2', ch: 'mtspk', venue: 'Mt. Spokane, Lodge 2', title: 'Mt. Spokane, Lodge 2', match: 'Lodge 2', tag: 'Lodge 2', town: 'Mead (Mt. Spokane)', st: 'WA', lat: 47.92129, lon: -117.11409, vid: '0i8hMjxhnho' },
  { key: 'mtspk-stake', ch: 'mtspk', venue: 'Mt. Spokane, Lodge 2', title: 'Mt. Spokane snow stake', match: 'Snow Stake', tag: 'Snow Stake', town: 'Mead (Mt. Spokane)', st: 'WA', lat: 47.92129, lon: -117.11409, vid: 'lBgqL-YwCcE' },
  { key: 'mtspk-vista', ch: 'mtspk', venue: 'Mt. Spokane, Vista Cruiser', title: 'Mt. Spokane summit (Vista Cruiser)', match: 'Vista Cruiser', tag: 'Vista Cruiser', town: 'Mead (Mt. Spokane)', st: 'WA', lat: 47.92129, lon: -117.11409, vid: 'r1N4CmHq0RA' },
  { key: 'mtspk-chair4', ch: 'mtspk', venue: 'Mt. Spokane, Chair 4', title: 'Mt. Spokane, Hidden Treasure (Chair 4)', match: 'Hidden Treasure', tag: 'Hidden Treasure', town: 'Mead (Mt. Spokane)', st: 'WA', lat: 47.92129, lon: -117.11409, vid: 'rQnOjOnHrpw' },
  { key: 'mtspk-chair6', ch: 'mtspk', venue: 'Mt. Spokane, Chair 6', title: 'Mt. Spokane, Northwood (Chair 6)', match: 'Northwood', tag: 'Northwood', town: 'Mead (Mt. Spokane)', st: 'WA', lat: 47.92129, lon: -117.11409, vid: 'm1kzBdiTyFU' },
  { key: 'mtspk-park', ch: 'mtspk', venue: 'Mt. Spokane, Half Hitch', title: 'Mt. Spokane terrain park', match: 'Terrain Park', tag: 'Terrain Park', town: 'Mead (Mt. Spokane)', st: 'WA', lat: 47.92129, lon: -117.11409, vid: 'itPwz9u27K4' },
  { key: 'corskie-harrison', ch: 'corskie', venue: 'Corskie House Lakeside Suites', title: 'Lake Coeur d’Alene from Harrison', match: 'Harrison, Idaho', tag: 'Harrison, Idaho', town: 'Harrison', st: 'ID', lat: 47.45430, lon: -116.78602, vid: '6g9eV5ErJJw', look: 'NW' },
  { key: 'ocl-dolles', ch: 'ocl', venue: 'Dolle’s', title: 'Ocean City boardwalk at Dolle’s', match: 'Dolle', tag: 'Dolle', town: 'Ocean City', st: 'MD', lat: 38.32810, lon: -75.08679, vid: 'ZuoPcyW1AGM', look: 'N' },
  { key: 'ocl-plim', ch: 'ocl', venue: 'Plim Plaza Hotel', title: 'Ocean City boardwalk at Plim Plaza', match: 'Plim Plaza', tag: 'Plim Plaza', town: 'Ocean City', st: 'MD', lat: 38.33297, lon: -75.08499, vid: 'dayhuMuNKaA', look: '~S' },
  { key: 'ocl-94th', ch: 'ocl', venue: '94th Street', title: 'Coastal Highway at 94th Street', match: '94th Street', tag: '94th Street', town: 'Ocean City', st: 'MD', lat: 38.40990, lon: -75.06496, vid: 'DqeH3ixWD3Q' },
  { key: 'ocl-wedge', ch: 'ocl', venue: 'The Wedge Bar', title: 'Ocean City Inlet', match: 'Wedge Bar', tag: 'Wedge Bar', town: 'Ocean City', st: 'MD', lat: 38.32628, lon: -75.09631, vid: 'FkzL1eZvgAA' },
  { key: 'ocl-flamingo', ch: 'ocl', venue: 'Ocean City Boardwalk', title: 'Ocean City boardwalk (Flamingo Coast)', match: 'Flamingo Coast', tag: 'Flamingo Coast', town: 'Ocean City', st: 'MD', lat: 38.32704, lon: -75.08712, vid: '5p0pRywT1iU', look: 'S' },
  { key: 'cib-beach', ch: 'cib', venue: 'Comfort Inn Boardwalk', title: 'Ocean City beach, 5th Street', match: 'Econolodge', tag: 'Econolodge', town: 'Ocean City', st: 'MD', lat: 38.33632, lon: -75.08311, vid: 'zGima24vRHM', look: 'E' },
  { key: 'ginn-boardwalk', ch: 'ginn', venue: 'Ocean City Boardwalk', title: 'Ocean City, NJ boardwalk', match: 'Boardwalk Pan Cam', tag: 'Boardwalk Pan Cam', town: 'Ocean City', st: 'NJ', lat: 39.27018, lon: -74.58028, vid: 'DFI784Q_S7s' },
  { key: 'ginn-pier', ch: 'ginn', venue: 'Ocean City Fishing Pier', title: 'Ocean City, NJ fishing pier', match: 'Fishing Club PTZ', tag: 'Fishing Club PTZ', town: 'Ocean City', st: 'NJ', lat: 39.26996, lon: -74.57999, vid: '9S4VUEFfo_g', look: 'N' },
  { key: 'owx-hollister', ch: 'owx', venue: 'Hollister', title: 'Hollister and Branson weather camera', match: 'Hollister, MO', tag: 'Hollister, MO', town: 'Hollister', st: 'MO', lat: 36.62333, lon: -93.21632, vid: 'x1oYMViJhQ8' },
  { key: 'mokan-springfield', ch: 'mokan', venue: 'BNSF Thayer North Subdivision', title: 'Springfield railcam (BNSF Thayer North)', match: 'Thayer North', tag: 'Thayer North', town: 'Springfield', st: 'MO', lat: 37.20817, lon: -93.29227, vid: 'BJHCuIJpC2g' },
  { key: 'shr-cid-static', ch: 'shr', venue: 'BNSF North Yard', title: 'Springfield railcam, BNSF North Yard', match: 'Springfield CID', tag: 'Railcam (Static)', town: 'Springfield', st: 'MO', lat: 37.23013, lon: -93.25908, vid: 'qJ0ADUNfEhM' },
  { key: 'shr-cid-ptz', ch: 'shr', venue: 'BNSF North Yard', title: 'Springfield railcam, BNSF North Yard (PTZ)', match: 'Springfield CID', tag: 'Railcam (PTZ)', town: 'Springfield', st: 'MO', lat: 37.23013, lon: -93.25908, vid: '_ml6k80wSVc' },
  { key: 'bll-tablerock', ch: 'bll', venue: 'Table Rock Lake', title: 'Table Rock Lake', match: 'Table Rock Lake', tag: 'Table Rock Lake', town: 'Branson', st: 'MO', lat: 36.59597, lon: -93.31105, vid: 'lAhAHOFOqys' },
  { key: 'ppa-fairchild-e', ch: 'ppa', venue: 'William R. Fairchild International Airport', title: 'Fairchild Airport, Port Angeles (east)', match: 'Fairchild', tag: 'Looking East', town: 'Port Angeles', st: 'WA', lat: 48.12101, lon: -123.50480, vid: 'ObYKq2Ckbqo', look: 'E' },
  { key: 'ppa-fairchild-w', ch: 'ppa', venue: 'William R. Fairchild International Airport', title: 'Fairchild Airport, Port Angeles (west)', match: 'Fairchild', tag: 'Looking West', town: 'Port Angeles', st: 'WA', lat: 48.12101, lon: -123.50480, vid: 'xaZsifjEtws', look: 'W' },
  { key: 'mtspk-chair3', ch: 'mtspk', venue: 'Mt. Spokane, Chair 3', title: 'Mt. Spokane, Parkway Express (Chair 3)', match: 'Parkway Express', tag: 'Parkway Express', town: 'Mead (Mt. Spokane)', st: 'WA', lat: 47.92129, lon: -117.11409, vid: 'KSIuO1ITLlU' },
  { key: 'ocl-americana', ch: 'ocl', venue: 'Americana Hotel', title: 'Ocean City boardwalk at the Americana Hotel', match: 'Americana Hotel', tag: 'Americana Hotel', town: 'Ocean City', st: 'MD', lat: 38.34028, lon: -75.08048, vid: 'Snjh9Q1EGIY', look: 'E' },
  // v3.107.0: Salisbury Beach, MA (the pavilion's two cameras, south and north), at the pavilion on Broadway (OpenStreetMap, 2 Dec 2026).
  { key: 'sbp-south', ch: 'sbp', venue: 'Salisbury Beach Pavilion', title: 'Salisbury Beach, looking south', match: 'Camera South', tag: 'Camera South', town: 'Salisbury Beach', st: 'MA', lat: 42.84247, lon: -70.81656, vid: 'by7PwZvV_CU', look: 'S' },
  { key: 'sbp-north', ch: 'sbp', venue: 'Salisbury Beach Pavilion', title: 'Salisbury Beach, looking north', match: 'Camera North', tag: 'Camera North', town: 'Salisbury Beach', st: 'MA', lat: 42.84247, lon: -70.81656, vid: '870YJO-cr_w', look: 'N' },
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
  { key: 'shr-prescottw', ch: 'shr', venue: 'Scab’s Place', title: 'St. Croix River lift bridge, Prescott', match: 'Prescott, WI', tag: 'West Train Cam', town: 'Prescott', st: 'WI', lat: 44.74843, lon: -92.80193, vid: 'D30YZmjkP14', look: '~W' },
  { key: 'shr-prescotte', ch: 'shr', venue: 'Scab’s Place', title: 'Prescott railcam, east view', match: 'Prescott, WI', tag: 'Train East Cam', town: 'Prescott', st: 'WI', lat: 44.74843, lon: -92.80193, vid: '2uxnWJSZajo' },
  { key: 'shr-alma', ch: 'shr', venue: 'Alma City Hall', title: 'Mississippi River at Alma', match: 'Alma, WI', tag: 'City of Alma', town: 'Alma', st: 'WI', lat: 44.32492, lon: -91.91782, vid: 'vio6cp536gQ', look: '~NW' },
  { key: 'shr-rgncpkc', ch: 'shr', venue: 'Riverside & Great Northern Railway', title: 'Wisconsin Dells railcam, CPKC main line', match: 'Wisconsin Dells', tag: 'Railcam (CPKC)', town: 'Wisconsin Dells', st: 'WI', lat: 43.64199, lon: -89.79086, vid: 'qTxZZ8suziM' },
  { key: 'shr-rgn', ch: 'shr', venue: 'Riverside & Great Northern Railway', title: 'Riverside & Great Northern station grounds', match: 'Wisconsin Dells', tag: 'Narrow Gauge', town: 'Wisconsin Dells', st: 'WI', lat: 43.64199, lon: -89.79086, vid: '8v69iuim8JQ' },
  { key: 'vrf-waupaca', ch: 'vrf', venue: 'Waupaca Depot', title: 'Waupaca railcam, historic depot', match: 'Waupaca, Wisconsin', tag: 'Waupaca, Wisconsin', town: 'Waupaca', st: 'WI', lat: 44.36235, lon: -89.07785, vid: 'KFu4LVTJ4Xk' },
  { key: 'dhc-fairlawn', ch: 'dhc', venue: 'Fairlawn Mansion', title: 'Superior Bay and the SS Meteor from Fairlawn', match: 'Fairlawn Cam', tag: 'Fairlawn Cam', town: 'Superior', st: 'WI', lat: 46.71791, lon: -92.06294, vid: 'lXxV3gkhaBA', look: '~N' },
  { key: 'dhc-connors', ch: 'dhc', venue: 'AMI Consulting Engineers', title: 'Blatnik Bridge from Connors Point', match: 'Connors Point', tag: 'AMI (Connors Point)', town: 'Superior', st: 'WI', lat: 46.74489, lon: -92.09574, vid: '_L0u39B732I' },
  { key: 'wifl-gillsrock', ch: 'wifl', venue: 'Shoreline Resort', title: 'Gills Rock harbor', match: 'Gills Rock', tag: 'Gills Rock', town: 'Gills Rock', st: 'WI', lat: 45.29139, lon: -87.02284, vid: 'aznpm4poXp4', look: 'W' },
  { key: 'wifl-island', ch: 'wifl', venue: 'Washington Island Ferry Line', title: 'Washington Island ferry harbor', match: 'Washington Island', tag: 'Washington Island Ferry', town: 'Washington Island', st: 'WI', lat: 45.33870, lon: -86.93836, vid: 'UmiLYeh8-r8', look: 'E' },
  { key: 'wifl-north1', ch: 'wifl', venue: 'Northport Pier', title: 'Northport ferry pier, toward Death’s Door', match: 'Northport Pier', tag: 'Dock Camera (#1)', town: 'Northport', st: 'WI', lat: 45.29045, lon: -86.97767, vid: 'Zot8ShPuuKg', look: 'NE' },
  { key: 'wifl-north2', ch: 'wifl', venue: 'Northport Pier', title: 'Northport ferry pier, toward shore', match: 'Northport Pier', tag: 'Dock Camera (#2)', town: 'Northport', st: 'WI', lat: 45.29103, lon: -86.97664, vid: 'TXQcLxneF5A', look: 'SW' },
  { key: 'edgew-ephraim', ch: 'edgew', venue: 'Edgewater Resort', title: 'Eagle Harbor from the Edgewater Resort', match: 'Edgewater Resort', tag: 'Edgewater Resort', town: 'Ephraim', st: 'WI', lat: 45.15578, lon: -87.17112, vid: 'yUZ01qLCNfo', look: 'turns' },
  { key: 'ywks-sisterbay', ch: 'ywks', venue: 'Yacht Works', title: 'Sister Bay, Yacht Works marina', match: 'Sister Bay', tag: 'Webcam Sister Bay', town: 'Sister Bay', st: 'WI', lat: 45.20271, lon: -87.12000, vid: '3YPItCN3tpU' },
  { key: 'manm-harbor', ch: 'manm', venue: 'Manitowoc Marina', title: 'Manitowoc Marina', match: 'Manitowoc Marina', tag: 'Harbor Cam', town: 'Manitowoc', st: 'WI', lat: 44.09751, lon: -87.65049, vid: 'lty-_xS_xWA' },
  { key: 'calp-harbor', ch: 'calp', venue: 'Calumet County Park', title: 'Lake Winnebago, Calumet County Park harbor', match: 'Parks Harbor', tag: 'Parks Harbor', town: 'Stockbridge', st: 'WI', lat: 44.10914, lon: -88.32328, vid: 'BT_ZingeCb8' },
  { key: 'calp-brothertown', ch: 'calp', venue: 'Brothertown Harbor', title: 'Lake Winnebago, Brothertown Harbor', match: 'Brothertown', tag: 'Brothertown Boat Harbor', town: 'Brothertown', st: 'WI', lat: 43.96724, lon: -88.32033, vid: 'E9Bf8cavp3U' },
  { key: 'bcpk-bayshore', ch: 'bcpk', venue: 'Bay Shore Park', title: 'Green Bay shore, Bay Shore Park boat launch', match: 'Bay Shore Park', tag: 'Boat Launch', town: 'New Franken', st: 'WI', lat: 44.63586, lon: -87.79718, vid: 'wfGEsNQYAeE' },
  { key: 'bcpk-reforest', ch: 'bcpk', venue: 'Brown County Reforestation Camp', title: 'Reforestation Camp ski trail', match: 'Reforestation Camp', tag: 'Ski Trail', town: 'Suamico', st: 'WI', lat: 44.66688, lon: -88.08035, vid: '7e907u5Bug8' },
  { key: 'trks-eagleriver', ch: 'trks', venue: 'Track Side', title: 'Eagle River snowmobile trail', match: 'Trackside Trail', tag: 'Trackside Trail', town: 'Eagle River', st: 'WI', lat: 45.93767, lon: -89.25767, vid: 'd1KPGm1aWWE' },
  { key: 'grdl-broad', ch: 'grdl', venue: 'Broad Street', title: 'Broad Street, Greendale', match: 'Broad Street', tag: 'Broad Street Live', town: 'Greendale', st: 'WI', lat: 42.94075, lon: -87.99657, vid: 'ADsY4BQWZOU', look: 'S' },
  { key: 'etrr-depot', ch: 'etrr', venue: 'East Troy Railroad Museum', title: 'East Troy depot platform', match: 'East Troy', tag: 'Platform Cam', town: 'East Troy', st: 'WI', lat: 42.78866, lon: -88.40457, vid: '_VsK4S98pj4', look: 'ENE' },
  /* v3.199.0: New England, 112 more, found and checked the same way on 25 December 2026. Positions are the venue's, from OpenStreetMap
     or the Census geocoder; for the interstate cameras, Bob Copeland's (Littleton) and TheHighCabin's (Gilford) they are the town's,
     as no address is published. Railcams and street cameras are taken only where a town has no better view. Left out: ones that would not play
     that day (Castine, Wood Island, Hartford, Falmouth Heights, Mad River Glen mid-station), two with no signal (Katama, Menemsha
     Beach), four that do not allow embedding, and cameras carried already under Boston and Maine Live. */
  { key: 'mma-canal', ch: 'mma', venue: 'Massachusetts Maritime Academy', title: 'Cape Cod Canal and the railroad bridge', match: 'Cape Cod Canal', tag: 'Cape Cod Canal', town: 'Buzzards Bay', st: 'MA', lat: 41.74034, lon: -70.62416, vid: '_OeFhA2XqqA', look: 'E' },
  { key: 'gomv-vhocean', ch: 'gomv', venue: 'Vineyard Haven Harbor', title: 'Vineyard Haven Harbor', match: 'Ocean View', tag: 'Vineyard Ocean View', town: 'Vineyard Haven', st: 'MA', lat: 41.45728, lon: -70.60243, vid: 'Y0BRntF3178' },
  { key: 'gomv-vhferry', ch: 'gomv', venue: 'Vineyard Haven ferry dock', title: 'Vineyard Haven ferry dock', match: 'Vineyard Ferry', tag: 'Vineyard Ferry', town: 'Vineyard Haven', st: 'MA', lat: 41.45535, lon: -70.60105, vid: 'bdjXsDufCQY' },
  { key: 'gomv-oakbluffs', ch: 'gomv', venue: 'Circuit Avenue', title: 'Circuit Avenue, Oak Bluffs', match: 'Oak Bluffs', tag: 'Oak Bluffs Circuit', town: 'Oak Bluffs', st: 'MA', lat: 41.45326, lon: -70.56088, vid: 'UEKbeFKVUEg' },
  { key: 'gomv-edgartown', ch: 'gomv', venue: 'Edgartown Harbor', title: 'Edgartown Harbor and the lighthouse', match: 'Edgartown Harbor & Lighthouse', tag: 'Edgartown Harbor & Lighthouse', town: 'Edgartown', st: 'MA', lat: 41.39088, lon: -70.50306, vid: 'FoAvYeGRjU4' },
  { key: 'gomv-menemsha', ch: 'gomv', venue: 'Menemsha Harbor', title: 'Menemsha Harbor fishing dock', match: 'Menemsha Harbor', tag: 'Menemsha Harbor Fishing', town: 'Chilmark', st: 'MA', lat: 41.35178, lon: -70.76420, vid: 'MAuXQgZsq3Y' },
  { key: 'gomv-woodshole', ch: 'gomv', venue: 'Woods Hole ferry terminal', title: 'Woods Hole harbor and the Vineyard ferry', match: 'Woods Hole Harbor', tag: 'Woods Hole Harbor', town: 'Woods Hole', st: 'MA', lat: 41.52295, lon: -70.66957, vid: '5-ClAzUV2UA' },
  { key: 'tpa-common', ch: 'tpa', venue: 'Boston Common', title: 'Boston Common and the skyline', match: 'Boston Common', tag: 'Boston Common', town: 'Boston', st: 'MA', lat: 42.35504, lon: -71.06607, vid: 'wPCrbAjyl6U', look: 'W' },
  { key: 'motb-swampscott', ch: 'motb', venue: 'Mission on the Bay', title: 'Nahant Bay and the Boston skyline from Swampscott', match: 'Mission on the Bay', tag: 'Mission on the Bay', town: 'Swampscott', st: 'MA', lat: 42.46781, lon: -70.91719, vid: 'qiwULE-3wL4' },
  { key: 'nbpt-pisouth', ch: 'nbpt', venue: 'Plum Island Beach', title: 'Plum Island beach, looking south', match: 'Plum Island Beach', tag: 'Plum Island Beach South', town: 'Newbury', st: 'MA', lat: 42.75904, lon: -70.79696, vid: 'ZPbgf9jLD4E', look: 'S' },
  { key: 'nbpt-pipoint', ch: 'nbpt', venue: 'Plum Island Point', title: 'Plum Island Point', match: 'Plum Island Point', tag: 'Plum Island Point', town: 'Newburyport', st: 'MA', lat: 42.81712, lon: -70.81903, vid: 'pB_QZmfKZd0', look: 'N' },
  { key: 'nbpt-mouth', ch: 'nbpt', venue: 'Plum Island Point', title: 'Mouth of the Merrimack', match: 'Mouth of the Merrimack', tag: 'Mouth of the Merrimack', town: 'Newburyport', st: 'MA', lat: 42.81512, lon: -70.81899, vid: 'L1eldowVJ1Y', look: 'E' },
  { key: 'nbpt-river', ch: 'nbpt', venue: 'Newburyport waterfront', title: 'Merrimack River at Newburyport', match: 'Merrimack River', tag: 'Merrimack River Live', town: 'Newburyport', st: 'MA', lat: 42.81238, lon: -70.87024, vid: 'dHq4oTSyiVg', look: 'NE' },
  { key: 'nbpt-light', ch: 'nbpt', venue: 'Rear Range Light', title: 'Newburyport harbor and range light', match: 'Newburyport Lighthouse', tag: 'Boat Traffic', town: 'Newburyport', st: 'MA', lat: 42.81125, lon: -70.86607, vid: 'ZQWFvFkjoJs', look: 'E' },
  { key: 'nbpt-boats', ch: 'nbpt', venue: 'Newburyport riverfront', title: 'Newburyport riverfront', match: 'Riverfront Boating', tag: 'Riverfront Boating', town: 'Newburyport', st: 'MA', lat: 42.81199, lon: -70.87272, vid: 'IMUXzqo75Sk', look: 'N' },
  { key: 'dfww-ptown', ch: 'dfww', venue: 'MacMillan Pier', title: 'Provincetown Harbor, MacMillan Pier', match: 'Provincetown', tag: 'Whale Watch Pier', town: 'Provincetown', st: 'MA', lat: 42.04929, lon: -70.18165, vid: 'Yy-Eo5NMkVE', look: 'S' },
  { key: 'fshr-lower', ch: 'fshr', venue: 'Main Street', title: 'Lower Main Street, Nantucket', match: 'Lower Main Street', tag: 'Lower Main Street', town: 'Nantucket', st: 'MA', lat: 41.28235, lon: -70.10134, vid: 'sp-FHZY95QM' },
  { key: 'stss-green', ch: 'stss', venue: 'Green Harbor', title: 'Green Harbor, Marshfield', match: 'Harborcam', tag: 'Harborcam', town: 'Marshfield', st: 'MA', lat: 42.08485, lon: -70.65108, vid: 'qjgslTtqcOk', look: 'turns' },
  { key: 'jyc-south', ch: 'jyc', venue: 'Jubilee Yacht Club', title: 'Beverly Harbor, yacht club dock', match: 'Dockside South', tag: 'Dockside South', town: 'Beverly', st: 'MA', lat: 42.53978, lon: -70.87898, vid: '5Vf5cSVHtQA', look: 'S' },
  { key: 'jyc-se', ch: 'jyc', venue: 'Jubilee Yacht Club', title: 'Beverly Harbor, looking southeast', match: 'Webcam South East', tag: 'Webcam South East', town: 'Beverly', st: 'MA', lat: 42.53978, lon: -70.87898, vid: 'DI9laE9ufAM', look: 'SE' },
  { key: 'ohss-nahant', ch: 'ohss', venue: 'Nahant Beach', title: 'Nahant Beach surf', match: 'Nahant, MA', tag: 'Nahant, MA', town: 'Nahant', st: 'MA', lat: 42.44564, lon: -70.93848, vid: 'KziwCV7db9s' },
  { key: 'sonic-wellfleet', ch: 'sonic', venue: 'Wellfleet Beachcomber', title: 'Cahoon Hollow Beach, Wellfleet', match: 'Live Camera Axis M1145', tag: 'Live Camera Axis M1145', town: 'Wellfleet', st: 'MA', lat: 41.94359, lon: -69.98680, vid: '_3LjfzI7EIM' },
  { key: 'winst-harwich', ch: 'winst', venue: 'Winstead Beach Resort', title: 'Nantucket Sound at Harwich Port', match: 'Winstead Inn Beach', tag: 'Winstead Inn Beach', town: 'Harwich Port', st: 'MA', lat: 41.66501, lon: -70.07282, vid: 'REpNAzupM9Y' },
  { key: 'witch-essex', ch: 'witch', venue: 'Essex Street', title: 'Essex Street, Salem', match: 'Salem, MA', tag: 'Essex Street', town: 'Salem', st: 'MA', lat: 42.52181, lon: -70.89288, vid: 'KKKIEtYowNk' },
  { key: 'cfp-pier', ch: 'cfp', venue: 'Chatham Fish Pier', title: 'Chatham Fish Pier', match: 'Fish Pier Live Stream', tag: 'Fish Pier Live Stream', town: 'Chatham', st: 'MA', lat: 41.68822, lon: -69.95125, vid: 'KfELrHrocmQ' },
  { key: 'wbtv-rotary', ch: 'wbtv', venue: 'Westborough rotary', title: 'Downtown Westborough', match: 'Westborough TV Rotary', tag: 'Westborough TV Rotary', town: 'Westborough', st: 'MA', lat: 42.26839, lon: -71.61373, vid: 'v3cuH_7swWQ' },
  { key: 'fatv-downtown', ch: 'fatv', venue: 'First Parish Church', title: 'Upper Common, Fitchburg', match: 'Downtown Fitchburg', tag: 'Downtown Fitchburg', town: 'Fitchburg', st: 'MA', lat: 42.58711, lon: -71.80595, vid: 'liNviF0C_Bc', look: 'SE' },
  { key: 'rsl-worcester', ch: 'rsl', venue: 'Union Station', title: 'Worcester railcam, Union Station', match: 'Worcester, MA', tag: 'Worcester, MA', town: 'Worcester', st: 'MA', lat: 42.26039, lon: -71.79483, vid: 'wAdG49iCyfI' },
  { key: 'rsl-ayer', ch: 'rsl', venue: 'Ayer station', title: 'Ayer railcam', match: 'Ayer, MA', tag: 'Ayer, MA', town: 'Ayer', st: 'MA', lat: 42.55984, lon: -71.58985, vid: 'mwZwcV0Enm4' },
  { key: 'vrf-springfield', ch: 'vrf', venue: 'Union Station', title: 'Springfield railcam, Union Station', match: 'Springfield, Massachusetts', tag: 'Springfield, Massachusetts', town: 'Springfield', st: 'MA', lat: 42.10654, lon: -72.59376, vid: '8U0M_mionOs' },
  { key: 'star-sunset', ch: 'star', venue: 'Star Island', title: 'Isles of Shoals from Star Island', match: 'Star Island', tag: 'Star Island Sunset', town: 'Star Island', st: 'NH', lat: 42.97585, lon: -70.61270, vid: '_-D6YQjAtAM' },
  { key: 'loon-octagon', ch: 'loon', venue: 'Octagon Lodge', title: 'Loon Mountain, Octagon base', match: 'Octagon Base Area', tag: 'Octagon Base Area', town: 'Lincoln', st: 'NH', lat: 44.05654, lon: -71.62947, vid: '2CvA9SJAEYM' },
  { key: 'loon-kanc8', ch: 'loon', venue: 'Kancamagus 8', title: 'Loon Mountain, Kancamagus 8 summit', match: 'Kancamagus 8', tag: 'Kancamagus 8 Summit', town: 'Lincoln', st: 'NH', lat: 44.05013, lon: -71.63299, vid: '1ulgeNTlFJc' },
  { key: 'loon-peak', ch: 'loon', venue: 'Loon Peak', title: 'Loon Peak', match: 'Loon Peak', tag: 'Loon Peak', town: 'Lincoln', st: 'NH', lat: 44.03487, lon: -71.62069, vid: 'qaKsuZF9ZT8' },
  { key: 'loon-camp3', ch: 'loon', venue: 'Camp III', title: 'Loon Mountain, Camp III', match: 'Camp III', tag: 'Camp III', town: 'Lincoln', st: 'NH', lat: 44.04700, lon: -71.62232, vid: 'Hlu86D572fM' },
  { key: 'mwobs-tower', ch: 'mwobs', venue: 'Mount Washington Observatory', title: 'Mount Washington summit, tower', match: 'Observatory Tower', tag: 'Observatory Tower Cam', town: 'Mount Washington', st: 'NH', lat: 44.27084, lon: -71.30346, vid: 'qFuFV3qrVho', look: '~SW' },
  { key: 'mwobs-deck', ch: 'mwobs', venue: 'Mount Washington Observatory', title: 'Mount Washington summit, observation deck', match: 'Observation Deck', tag: 'Observation Deck Cam', town: 'Mount Washington', st: 'NH', lat: 44.27084, lon: -71.30346, vid: 'XLP41GH-amE' },
  { key: 'mwobs-grill', ch: 'mwobs', venue: 'Mount Washington Observatory', title: 'Mount Washington summit buildings', match: 'Observatory Grill', tag: 'Observatory Grill', town: 'Mount Washington', st: 'NH', lat: 44.27084, lon: -71.30346, vid: 'J3S_x_PfKk8', look: 'WSW' },
  { key: 'mwobs-north', ch: 'mwobs', venue: 'Mount Washington Observatory', title: 'Mount Washington summit, looking north', match: 'Observatory North View', tag: 'Observatory North View', town: 'Mount Washington', st: 'NH', lat: 44.27084, lon: -71.30346, vid: 'PD9-QyHwK9Q', look: 'N' },
  { key: 'mwobs-west', ch: 'mwobs', venue: 'Mount Washington Observatory', title: 'Mount Washington summit, looking west', match: 'Observatory West View', tag: 'Observatory West View', town: 'Mount Washington', st: 'NH', lat: 44.27084, lon: -71.30346, vid: 'jJNYgv-jQfw', look: 'W' },
  { key: 'mwobs-bretton', ch: 'mwobs', venue: 'Omni Mount Washington Resort', title: 'Bretton Woods and the Presidential Range', match: 'Bretton Woods', tag: 'Bretton Woods Ski Area', town: 'Bretton Woods', st: 'NH', lat: 44.25735, lon: -71.43945, vid: 'lszYWqVLg9w', look: 'turns' },
  { key: 'mwobs-cogdown', ch: 'mwobs', venue: 'Waumbek Station', title: 'Mount Washington Cog Railway, down the tracks', match: 'Waumbek Station', tag: 'Waumbek Station Cam (Down', town: 'Mount Washington', st: 'NH', lat: 44.27377, lon: -71.33300, vid: 'EKyk-hS9Pd4', look: '~W' },
  { key: 'mwobs-cogup', ch: 'mwobs', venue: 'Waumbek Station', title: 'Mount Washington Cog Railway, up the tracks', match: 'Waumbek Station', tag: 'Waumbek Station Cam (Up', town: 'Mount Washington', st: 'NH', lat: 44.27377, lon: -71.33300, vid: '1jiuJY7McAU', look: '~E' },
  { key: 'mwobs-cranmore', ch: 'mwobs', venue: 'Meister Hut', title: 'Mount Washington Valley from Cranmore', match: 'Cranmore', tag: 'Cranmore Mountain', town: 'North Conway', st: 'NH', lat: 44.05691, lon: -71.09322, vid: 'bt-MB6GF7e8', look: '~W' },
  { key: 'dart-baker', ch: 'dart', venue: 'Baker Library', title: 'Dartmouth Green from Baker Tower', match: 'Baker Tower', tag: 'Baker Tower', town: 'Hanover', st: 'NH', lat: 43.70528, lon: -72.28868, vid: 'Vz1K8n-WiGw', look: 'S' },
  { key: 'ypi-dublin', ch: 'ypi', venue: 'Yankee Publishing', title: 'Dublin village', match: 'Dublin, NH', tag: 'Dublin, NH', town: 'Dublin', st: 'NH', lat: 42.90642, lon: -72.06137, vid: 'PJR_aGTEcgs', look: 'SE' },
  { key: 'wbre-wolfeboro', ch: 'wbre', venue: 'Wolfeboro Bay Real Estate', title: 'Downtown Wolfeboro', match: 'Wolfeboro', tag: 'Wolfeboro Real Estate', town: 'Wolfeboro', st: 'NH', lat: 43.58479, lon: -71.21026, vid: '5r8fLrwuqoU' },
  { key: 'winni-weirs', ch: 'winni', venue: 'Weirs Beach', title: 'Lake Winnipesaukee at Weirs Beach', match: 'Winni Marine Weirs', tag: 'Winni Marine Weirs', town: 'Laconia', st: 'NH', lat: 43.60826, lon: -71.45998, vid: 'IKvxz3QmWaw', look: 'N' },
  { key: 'winni-paugus', ch: 'winni', venue: 'Winni Marine', title: 'Paugus Bay, Lake Winnipesaukee', match: 'Winni Marine Live', tag: 'Winni Marine Live', town: 'Laconia', st: 'NH', lat: 43.60223, lon: -71.45678, vid: 'ohJeIx8vqZo' },
  { key: 'winni-winnisquam', ch: 'winni', venue: 'Winnisquam Marine', title: 'Lake Winnisquam', match: 'Winnisquam Marine Gas Dock', tag: 'Winnisquam Marine Gas Dock', town: 'Belmont', st: 'NH', lat: 43.50097, lon: -71.51020, vid: 'SAv-i7SNu9E' },
  { key: 'winni-ossipee', ch: 'winni', venue: 'Winnisquam Marine of Ossipee', title: 'Center Ossipee, Route 16B', match: 'Winnisquam Marine Ossipee', tag: 'Winnisquam Marine Ossipee', town: 'Ossipee', st: 'NH', lat: 43.77425, lon: -71.16119, vid: 'g1r6SF_yQHQ' },
  { key: 'sharx-derry', ch: 'sharx', venue: 'Derry traffic circle', title: 'Derry traffic circle', match: 'Derry NH', tag: 'Derry NH', town: 'Derry', st: 'NH', lat: 42.88594, lon: -71.32619, vid: '9XBOVvgc4G4' },
  { key: 'rdc-squam', ch: 'rdc', venue: 'Rockywold Deephaven Camps', title: 'Squam Lake', match: 'Squam Lake', tag: 'RDC Squam Lake', town: 'Holderness', st: 'NH', lat: 43.77553, lon: -71.54222, vid: 'sipT6Vatl64' },
  { key: 'highc-winni', ch: 'highc', venue: 'Gilford', title: 'Lake Winnipesaukee from above Gilford', match: 'Lake Winnipesaukee', tag: 'Lake Winnipesaukee Live', town: 'Gilford', st: 'NH', lat: 43.54805, lon: -71.40701, vid: 'LQkCmrOsKVk' },
  { key: 'khie-whitefield', ch: 'khie', venue: 'Mount Washington Regional Airport', title: 'Whitefield airport and the White Mountains', match: 'Whitefield NH', tag: 'Whitefield NH', town: 'Whitefield', st: 'NH', lat: 44.36682, lon: -71.54874, vid: '71BcLoompSY' },
  { key: 'bml-copeland', ch: 'bml', venue: 'Bob Copeland’s weather camera', title: 'Franconia Notch from Bob Copeland’s', match: 'Bob Copeland', tag: 'Bob Copeland', town: 'Littleton', st: 'NH', lat: 44.30639, lon: -71.77107, vid: '8TvRhVwTEo4', look: 'S' },
  { key: 'blueb-londonderry', ch: 'blueb', venue: 'Bluebird Self Storage', title: 'Interstate 93 at Londonderry', match: 'Londonderry NH', tag: 'Londonderry NH', town: 'Londonderry', st: 'NH', lat: 42.86852, lon: -71.34407, vid: 'k_kMnjDraTw', look: 'NE' },
  { key: 'blueb-greenland', ch: 'blueb', venue: 'Bluebird Self Storage', title: 'Interstate 95 at Greenland', match: 'Greenland NH', tag: 'Greenland NH', town: 'Greenland', st: 'NH', lat: 43.03620, lon: -70.83283, vid: 'LsR7g7_Q6Fg', look: 'NE' },
  { key: 'blueb-epping', ch: 'blueb', venue: 'Bluebird Self Storage', title: 'Route 125 at Epping', match: 'Epping NH', tag: 'Epping NH', town: 'Epping', st: 'NH', lat: 43.03876, lon: -71.06621, vid: 'D2tqr5ekXO8', look: 'N' },
  { key: 'slmnh-main', ch: 'slmnh', venue: 'Route 28 at Main Street', title: 'Route 28 at Main Street, Salem', match: 'Route 28 at Main', tag: 'Route 28 at Main', town: 'Salem', st: 'NH', lat: 42.78133, lon: -71.23960, vid: 'fL2RDy-TsrM' },
  { key: 'sugrl-beach', ch: 'sugrl', venue: 'Sugarloaf base', title: 'Sugarloaf base, The Beach', match: 'The Beach', tag: 'The Beach', town: 'Carrabassett Valley', st: 'ME', lat: 45.05367, lon: -70.30778, vid: 'j8VVBhJdyqY', look: 'SSW' },
  { key: 'sugrl-narrow', ch: 'sugrl', venue: 'Sugarloaf', title: 'Sugarloaf, Narrow Gauge', match: 'Narrow', tag: 'Narrow G', town: 'Carrabassett Valley', st: 'ME', lat: 45.05367, lon: -70.30778, vid: '3INg_0i89WU', look: 'SSW' },
  { key: 'sugrl-stake', ch: 'sugrl', venue: 'Sugarloaf', title: 'Sugarloaf snow stake', match: 'Snow Stake', tag: 'Snow Stake', town: 'Carrabassett Valley', st: 'ME', lat: 45.05367, lon: -70.30778, vid: '6fhCC_0q_as' },
  { key: 'sugrl-skyline', ch: 'sugrl', venue: 'Skyline lift', title: 'Sugarloaf, top of Skyline', match: 'Top of Skyline', tag: 'Top of Skyline', town: 'Carrabassett Valley', st: 'ME', lat: 45.03981, lon: -70.31455, vid: '4yNO6-W-n2A', look: 'N' },
  { key: 'higg-beach', ch: 'higg', venue: 'Higgins Beach', title: 'Higgins Beach, Scarborough', match: 'Higgins Beach', tag: 'Higgins Beach', town: 'Scarborough', st: 'ME', lat: 43.56129, lon: -70.27288, vid: 'CNjJze-S_R4', look: 'SE' },
  { key: 'mwpf-ogunquit', ch: 'mwpf', venue: 'Marginal Way', title: 'Marginal Way, Ogunquit', match: 'Marginal Way', tag: 'Marginal Way Ogunquit', town: 'Ogunquit', st: 'ME', lat: 43.24380, lon: -70.59011, vid: 'RLIRtD89O7g', look: 'turns' },
  { key: 'rkpt-harbor', ch: 'rkpt', venue: 'Rockport Marine Park', title: 'Rockport Harbor', match: 'Rockport Harbor', tag: 'Rockport Harbor', town: 'Rockport', st: 'ME', lat: 44.18607, lon: -69.07433, vid: 'v9NWddwu8rw', look: 'SE' },
  { key: 'ells-harbor', ch: 'ells', venue: 'Harbor Park', title: 'Ellsworth Harbor Park, Union River', match: 'Harbor Park', tag: 'Harbor Park', town: 'Ellsworth', st: 'ME', lat: 44.53610, lon: -68.42101, vid: 'Xvkhe3T4b30', look: '~S' },
  { key: 'ells-tower', ch: 'ells', venue: 'North Ellsworth tower', title: 'North Ellsworth tower', match: 'North Ellsworth', tag: 'North Ellsworth Tower', town: 'Ellsworth', st: 'ME', lat: 44.61535, lon: -68.52447, vid: 'sNXf9fjU0EY' },
  { key: 'ells-branch', ch: 'ells', venue: 'Branch Lake', title: 'Branch Lake, Ellsworth', match: 'Branch Lake', tag: 'Branch Lake Weather', town: 'Ellsworth', st: 'ME', lat: 44.59652, lon: -68.56713, vid: 'fUr1JX4fUV4' },
  { key: 'ells-cupola', ch: 'ells', venue: 'Ellsworth City Hall', title: 'Downtown Ellsworth from City Hall', match: 'City Hall Cupola', tag: 'City Hall Cupola', town: 'Ellsworth', st: 'ME', lat: 44.54261, lon: -68.42428, vid: 'j7R2NxYpGZ8' },
  { key: 'abel-oob', ch: 'abel', venue: 'Abellona Inn', title: 'Old Orchard Beach', match: 'Old Orchard', tag: 'Old Orchard Maine', town: 'Old Orchard Beach', st: 'ME', lat: 43.50756, lon: -70.35616, vid: 'HSQpqIWLViI', look: '~NE' },
  { key: 'flmth-landing', ch: 'flmth', venue: 'Falmouth Town Landing', title: 'Casco Bay from Falmouth Town Landing', match: 'Town Landing', tag: 'Town Landing Weather', town: 'Falmouth', st: 'ME', lat: 43.73229, lon: -70.20448, vid: '3NjeXF2dvBM', look: 'SE' },
  { key: 'bwhrf-marina', ch: 'bwhrf', venue: 'Brown’s Wharf', title: 'Boothbay Harbor, Brown’s Wharf', match: 'Marina View', tag: 'Wharf Inn Marina', town: 'Boothbay Harbor', st: 'ME', lat: 43.84471, lon: -69.62582, vid: 'I3a0RBaB4ew' },
  { key: 'bwhrf-cove', ch: 'bwhrf', venue: 'Brown’s Wharf', title: 'Boothbay Harbor, the cove', match: 'Cove Camera', tag: 'Cove Camera', town: 'Boothbay Harbor', st: 'ME', lat: 43.84471, lon: -69.62582, vid: 'fcN0MHcUN_o' },
  { key: 'eust-lake', ch: 'eust', venue: 'Flagstaff Landing', title: 'Flagstaff Lake', match: 'Flagstaff Landing', tag: 'Flagstaff Landing', town: 'Eustis', st: 'ME', lat: 45.18599, lon: -70.45948, vid: 'fl6wudmsprU' },
  { key: 'eust-ridge', ch: 'eust', venue: 'Caldwell Farm', title: 'Eustis Ridge', match: 'Eustis Ridge', tag: 'Eustis Ridge', town: 'Eustis', st: 'ME', lat: 45.18263, lon: -70.51407, vid: '9VNoCV4eq2s', look: 'SE' },
  { key: 'eust-store', ch: 'eust', venue: 'Flagstaff General Store', title: 'Main Street, Stratton village', match: 'Main Street Rt', tag: 'LIVE Cam at Flagstaff', town: 'Stratton', st: 'ME', lat: 45.14017, lon: -70.43907, vid: 'injKQarU6BU' },
  { key: 'wcax-mansfield', ch: 'wcax', venue: 'Mount Mansfield', title: 'Mount Mansfield', match: 'Mount Mansfield', tag: 'Mount Mansfield', town: 'Underhill', st: 'VT', lat: 44.54395, lon: -72.81431, vid: '55JpgptjSkw', look: '~S' },
  { key: 'wcax-rutland', ch: 'wcax', venue: 'Rutland', title: 'Rutland', match: 'Rutland, VT', tag: 'Rutland, VT', town: 'Rutland', st: 'VT', lat: 43.60848, lon: -72.97248, vid: '0fJeJeIoaTM' },
  { key: 'wcax-lyndon', ch: 'wcax', venue: 'Lyndon Institute', title: 'Lyndon Institute', match: 'Lyndon, VT', tag: 'Lyndon Institute', town: 'Lyndon', st: 'VT', lat: 44.53870, lon: -72.01629, vid: 'GWMEipj_Rr0', look: '~SE' },
  { key: 'wcax-newport', ch: 'wcax', venue: 'Goodrich Memorial Library', title: 'Downtown Newport', match: 'Newport, VT', tag: 'Goodrich Memorial', town: 'Newport', st: 'VT', lat: 44.93583, lon: -72.21019, vid: 'c6N5C6Ifxys' },
  { key: 'wcax-middlebury', ch: 'wcax', venue: 'G. Stone Motors', title: 'Middlebury, toward the Green Mountains', match: 'Middlebury, VT', tag: 'G. Stone Motors', town: 'Middlebury', st: 'VT', lat: 44.00048, lon: -73.14838, vid: 'Jv2qVHojYqY' },
  { key: 'wcax-quechee', ch: 'wcax', venue: 'VINS Nature Center', title: 'Quechee, VINS Nature Center', match: 'Quechee, VT', tag: 'VINS Nature Center', town: 'Quechee', st: 'VT', lat: 43.64362, lon: -72.41110, vid: 'iEydCtwQy6g', look: '~E' },
  { key: 'wcax-echo', ch: 'wcax', venue: 'ECHO Leahy Center', title: 'Burlington waterfront sky, ECHO Center', match: 'ECHO Center', tag: 'ECHO Center', town: 'Burlington', st: 'VT', lat: 44.47656, lon: -73.22102, vid: 'JIE0vE51OKU', look: '~SW' },
  { key: 'wcax-studio', ch: 'wcax', venue: 'WCAX studio', title: 'South Burlington, WCAX studio', match: 'South Burlington, VT', tag: 'WCAX Studio', town: 'South Burlington', st: 'VT', lat: 44.45041, lon: -73.20049, vid: 'e7ff5Yvt5Jk', look: '~E' },
  { key: 'strtn-summit', ch: 'strtn', venue: 'Stratton Mountain', title: 'Stratton Mountain summit', match: 'Summit Cam', tag: 'Summit Cam', town: 'Stratton', st: 'VT', lat: 43.08626, lon: -72.92489, vid: '9E00W9R_Cnc', look: 'turns' },
  { key: 'strtn-mid', ch: 'strtn', venue: 'Mid Mountain Lodge', title: 'Stratton, mid-mountain', match: 'Mid Mountain Cam', tag: 'Mid Mountain Cam', town: 'Stratton', st: 'VT', lat: 43.10570, lon: -72.91088, vid: 'AhcH03HwuH0', look: 'SW' },
  { key: 'strtn-base', ch: 'strtn', venue: 'Stratton Mountain Resort', title: 'Stratton base', match: 'Base Cam', tag: 'Base Cam', town: 'Stratton', st: 'VT', lat: 43.10266, lon: -72.90484, vid: 'H-_sGi4Sbtk', look: 'turns' },
  { key: 'strtn-sun', ch: 'strtn', venue: 'Sun Bowl', title: 'Stratton, Sun Bowl', match: 'Sun Bowl', tag: 'Sun Bowl Base', town: 'Stratton', st: 'VT', lat: 43.10302, lon: -72.89073, vid: 'ATM2utwOLOE' },
  { key: 'strtn-golf', ch: 'strtn', venue: 'Stratton golf course', title: 'Stratton Mountain from the golf course', match: 'Golf/Mtn', tag: 'Golf/Mtn', town: 'Winhall', st: 'VT', lat: 43.12502, lon: -72.90461, vid: 'SqWPtm63rJc', look: 'S' },
  { key: 'boltn-base', ch: 'boltn', venue: 'Bolton Valley base', title: 'Bolton Valley base', match: 'Main Base Area', tag: 'Main Base Area', town: 'Bolton', st: 'VT', lat: 44.41759, lon: -72.84158, vid: 'VX9ANOUYO1k' },
  { key: 'boltn-vista', ch: 'boltn', venue: 'Vista Peak', title: 'Bolton Valley, Vista Peak', match: 'Vista Peak', tag: 'Vista Peak', town: 'Bolton', st: 'VT', lat: 44.42054, lon: -72.82804, vid: 'xWdZHDUHjv8', look: 'W' },
  { key: 'midd-worth', ch: 'midd', venue: 'Middlebury Snow Bowl', title: 'Middlebury Snow Bowl, Worth Mountain lift', match: 'Worth Mtn', tag: 'Snow Bowl Worth', town: 'Hancock', st: 'VT', lat: 43.93449, lon: -72.95694, vid: 'zittSTsKYNs' },
  { key: 'midd-rikert', ch: 'midd', venue: 'Rikert Outdoor Center', title: 'Rikert Nordic Center, Bread Loaf', match: 'Rikert Nordic', tag: 'Rikert Nordic', town: 'Ripton', st: 'VT', lat: 43.96849, lon: -72.99051, vid: '8BqjxaC2fzg' },
  { key: 'bayhv-malletts', ch: 'bayhv', venue: 'Bay Harbor Marina', title: 'Malletts Bay, Bay Harbor Marina', match: 'Bay Harbor Marina', tag: 'Bay Harbor Marina', town: 'Colchester', st: 'VT', lat: 44.54770, lon: -73.21907, vid: 'QAL1w9-zfWU', look: 'N' },
  { key: 'chmar-malletts', ch: 'chmar', venue: 'Champlain Marina', title: 'Malletts Bay, Champlain Marina', match: 'Champlain Marina', tag: 'Champlain Marina', town: 'Colchester', st: 'VT', lat: 44.55131, lon: -73.23281, vid: 'WYgjhPHIw1k' },
  { key: 'smug-base', ch: 'smug', venue: 'Smugglers’ Notch base lodge', title: 'Smugglers’ Notch base', match: 'Base Lodge Webcam', tag: 'Base Lodge Webcam', town: 'Jeffersonville', st: 'VT', lat: 44.57270, lon: -72.76765, vid: 'kTgqKDE1Sx8', look: 'turns' },
  { key: 'mrglen-birdcage', ch: 'mrglen', venue: 'Mad River Glen', title: 'Mad River Glen, Birdcage', match: 'Birdcage', tag: 'Mad River Glen Birdcage', town: 'Waitsfield', st: 'VT', lat: 44.19757, lon: -72.92380, vid: 'JViQ_cai7aQ', look: 'turns' },
  { key: 'mrglen-base', ch: 'mrglen', venue: 'Mad River Glen', title: 'Mad River Glen, Single Chair base', match: 'Single Chair Base', tag: 'Single Chair Base', town: 'Waitsfield', st: 'VT', lat: 44.19757, lon: -72.92380, vid: 'wVOqgmbvCrY', look: 'turns' },
  { key: 'sbush-allyns', ch: 'sbush', venue: 'Allyn’s Lodge', title: 'Sugarbush from Allyn’s Lodge', match: 'Lodge Scenic', tag: 'Allyns Lodge', town: 'Warren', st: 'VT', lat: 44.12834, lon: -72.91574, vid: 'dR2pY9L3md8', look: 'turns' },
  { key: 'sbush-heaven', ch: 'sbush', venue: 'Heaven’s Gate', title: 'Sugarbush, Heaven’s Gate', match: 'Gate Scenic', tag: 'Heaven', town: 'Warren', st: 'VT', lat: 44.13254, lon: -72.91367, vid: 'F5m1Ac9ZvKc', look: 'turns' },
  { key: 'sbush-ellen', ch: 'sbush', venue: 'Mount Ellen', title: 'Sugarbush, Mount Ellen base', match: 'Mt Ellen Base', tag: 'Mt Ellen Base', town: 'Fayston', st: 'VT', lat: 44.17822, lon: -72.89402, vid: 'PtDf8UtNe6Q' },
  { key: 'sbush-gate', ch: 'sbush', venue: 'Gate House Lodge', title: 'Sugarbush, Lincoln Peak village', match: 'Gate House Plaza', tag: 'Gate House Plaza', town: 'Warren', st: 'VT', lat: 44.13592, lon: -72.89569, vid: 'jhCh3dsEv-M', look: 'S' },
  { key: 'xcmed-westerly', ch: 'xcmed', venue: 'Dixon Square', title: 'Dixon Square, Westerly', match: 'Westerly, RI', tag: 'Downtown Westerly', town: 'Westerly', st: 'RI', lat: 41.37670, lon: -71.82971, vid: '2bFF8HrWKdg' },
  { key: 'ssail-newport', ch: 'ssail', venue: 'Bannister’s Wharf', title: 'Newport Harbor, Bannister’s Wharf', match: 'Newport, Rhode Island', tag: 'Sightsailing - Newport', town: 'Newport', st: 'RI', lat: 41.48627, lon: -71.31596, vid: 'yvJlIBJ5m1o' },
  { key: 'vrf-davisville', ch: 'vrf', venue: 'Davisville', title: 'Davisville railcam, Northeast Corridor', match: 'Davisville, Rhode Island', tag: 'Davisville, Rhode Island', town: 'North Kingstown', st: 'RI', lat: 41.61339, lon: -71.47513, vid: '9uAn-VdurrE', look: 'S' },
  { key: 'rsl-egreenwich', ch: 'rsl', venue: 'East Greenwich', title: 'East Greenwich railcam', match: 'East Greenwich, RI', tag: 'East Greenwich, RI', town: 'East Greenwich', st: 'RI', lat: 41.66038, lon: -71.45589, vid: '13wF7DSSJqg' },
  { key: 'rsl-newlondon', ch: 'rsl', venue: 'Union Station', title: 'New London waterfront railcam', match: 'New London, CT', tag: 'New London, CT', town: 'New London', st: 'CT', lat: 41.35420, lon: -72.09307, vid: 'c6P0_rRyisE' },
  { key: 'sundn-hill', ch: 'sundn', venue: 'Ski Sundown', title: 'Ski Sundown', match: 'Ski Sundown', tag: 'Ski Sundown Live', town: 'New Hartford', st: 'CT', lat: 41.88307, lon: -72.94210, vid: '2zVEuh_7rKk' },
  { key: 'vrf-norwalk', ch: 'vrf', venue: 'SoNo Switch Tower Museum', title: 'South Norwalk railcam, SoNo Tower', match: 'South Norwalk, Connecticut', tag: 'SoNo Tower', town: 'Norwalk', st: 'CT', lat: 41.09917, lon: -73.41847, vid: 'Dv2XxhsWqWY', look: 'E' },
  { key: 'quinn-north', ch: 'quinn', venue: 'Mount Carmel Campus', title: 'Sleeping Giant from Quinnipiac University', match: 'Quad North', tag: 'Quad North', town: 'Hamden', st: 'CT', lat: 41.41819, lon: -72.89310, vid: 'wfxpziLab8g', look: 'N' },
  /* v3.200.0: New York (50 more) and Florida (66 more), found and checked the same way on 25 December 2026. Positions are the venue's, from
     OpenStreetMap or the Census geocoder, except where no address is published: Forest Hills, Bayport, Titusville, Sanibel, Davis Shores,
     Seagrove and Little Sarasota Bay are the place's own. Left out: streams that only repeat another operator's camera, ones
     that would not play or showed no picture that day (LaGuardia, Shelter Island's South Ferry, Ponquogue Bridge, East 34th Street
     ferry landing, Seascape, a Lake Erie house), ten that do not allow embedding, bars, pools, stages and wildlife, and further views of a
     beach carried already. */
  { key: 'hbch-ponquogue', ch: 'hbch', venue: 'Ponquogue Beach Pavilion', title: 'Ponquogue Beach', match: 'Ponquogue Beach', tag: 'Ponquogue Beach', town: 'Hampton Bays', st: 'NY', lat: 40.83781, lon: -72.48866, vid: 'etCrL04QgsM', look: '~S' },
  { key: 'hbch-coopers', ch: 'hbch', venue: 'Coopers Beach', title: 'Coopers Beach', match: 'Coopers Beach', tag: 'Coopers Beach', town: 'Southampton', st: 'NY', lat: 40.86546, lon: -72.40433, vid: 'zCDf2lxCXuU', look: '~S' },
  { key: 'hbch-atlantic', ch: 'hbch', venue: 'Atlantic Avenue Beach', title: 'Atlantic Avenue Beach', match: 'Atlantic Avenue Beach', tag: 'Atlantic Avenue Beach', town: 'Amagansett', st: 'NY', lat: 40.97040, lon: -72.12529, vid: 'jE1_s-QzUfc', look: '~SE' },
  { key: 'hbch-sunset', ch: 'hbch', venue: 'Sunset Beach', title: 'Sunset Beach and Montauk Inlet', match: 'Sunset Beach', tag: 'Sunset Beach', town: 'Montauk', st: 'NY', lat: 41.07503, lon: -71.94299, vid: 'syUwhlkKI5Y', look: '~NE' },
  { key: 'hbch-tiana', ch: 'hbch', venue: 'Tiana Beach', title: 'Tiana Beach', match: 'Tiana Beach', tag: 'Tiana Beach', town: 'Hampton Bays', st: 'NY', lat: 40.82944, lon: -72.51879, vid: 'iGTvyIVB8ys', look: '~S' },
  { key: 'hbch-sagg', ch: 'hbch', venue: 'Sagg Main Beach', title: 'Sagg Main Beach', match: 'Sagg Main Beach', tag: 'Sagg Main Beach', town: 'Sagaponack', st: 'NY', lat: 40.93324, lon: -72.27912, vid: 'eLOmV1GDEnQ', look: '~SW' },
  { key: 'hbch-pikes', ch: 'hbch', venue: 'Pike’s Beach', title: 'Pike’s Beach', match: 'Pike.s Beach', tag: 'Pike\'s Beach', town: 'Westhampton', st: 'NY', lat: 40.77758, lon: -72.70831, vid: 'sbTGxt_e7fo', look: '~S' },
  { key: 'hbch-flying', ch: 'hbch', venue: 'Flying Point Beach', title: 'Flying Point Beach', match: 'Flying Point Beach', tag: 'Flying Point Beach', town: 'Water Mill', st: 'NY', lat: 40.88925, lon: -72.33857, vid: 'UrObwg-ZzCs', look: '~S' },
  { key: 'hmpt-main', ch: 'hmpt', venue: 'Main Beach', title: 'Main Beach, East Hampton', match: 'Main Beach, East Hampton', tag: 'Main Beach', town: 'East Hampton', st: 'NY', lat: 40.94421, lon: -72.19466, vid: 'OgLPkaf2FRA', look: '~S' },
  { key: 'hmpt-rogers', ch: 'hmpt', venue: 'Rogers Beach', title: 'Rogers Beach', match: 'Rogers Beach', tag: 'Rogers Beach', town: 'Westhampton Beach', st: 'NY', lat: 40.79899, lon: -72.62651, vid: 'oWKwLIixxjE', look: '~S' },
  { key: 'hmpt-wharf', ch: 'hmpt', venue: 'Long Wharf', title: 'Sag Harbor from Long Wharf', match: 'Long Wharf', tag: 'Long Wharf', town: 'Sag Harbor', st: 'NY', lat: 41.00289, lon: -72.29622, vid: '3lGDD0Ji7LI' },
  { key: 'hmpt-sagbay', ch: 'hmpt', venue: 'Marine Park', title: 'Sag Harbor Bay', match: 'Sag Harbor Bay', tag: 'Sag Harbor Bay', town: 'Sag Harbor', st: 'NY', lat: 41.00210, lon: -72.29356, vid: 'WU2QHNNAN_M' },
  { key: 'hmpt-cameron', ch: 'hmpt', venue: 'W. Scott Cameron Beach', title: 'W. Scott Cameron Beach', match: 'Scott Cameron Beach', tag: 'Scott Cameron Beach', town: 'Bridgehampton', st: 'NY', lat: 40.89425, lon: -72.32429, vid: 'L4Iu2Vgd9Ro', look: '~S' },
  { key: 'hmpt-conscience', ch: 'hmpt', venue: 'Conscience Point Marina', title: 'North Sea Harbor, Conscience Point', match: 'Conscience Point', tag: 'Conscience Point Marina', town: 'Southampton', st: 'NY', lat: 40.94177, lon: -72.41985, vid: 'KcBk48n54O0' },
  { key: 'hmpt-foster', ch: 'hmpt', venue: 'Foster Memorial Beach', title: 'Noyack Bay, Foster Memorial Beach', match: 'Foster Memorial Beach', tag: 'Foster Memorial Beach', town: 'Sag Harbor', st: 'NY', lat: 41.00000, lon: -72.32162, vid: 'gdWlJ86taqU', look: '~NW' },
  { key: 'hbay-shinnecock', ch: 'hbay', venue: 'Shinnecock Commercial Dock', title: 'Shinnecock Bay, fishing dock', match: 'Shinnecock Fishing Dock', tag: 'Shinnecock Fishing Dock', town: 'Hampton Bays', st: 'NY', lat: 40.84152, lon: -72.48294, vid: 'aXP358s9ngU' },
  { key: 'hbay-gin', ch: 'hbay', venue: 'Gin Beach', title: 'Gin Beach and Montauk Inlet', match: 'Gin Beach', tag: 'Gin Beach', town: 'Montauk', st: 'NY', lat: 41.07283, lon: -71.92756, vid: 'G2muZjynPq8' },
  { key: 'erdm-georgica', ch: 'erdm', venue: 'Georgica Beach', title: 'Georgica Jetty surf', match: 'Georgica Jetty', tag: 'Georgica Jetty', town: 'East Hampton', st: 'NY', lat: 40.94105, lon: -72.20379, vid: 'HgW5AaEYv0A', look: '~S' },
  { key: 'ptnk-bay', ch: 'ptnk', venue: 'Potunk Point', title: 'Moriches Bay from Potunk Point', match: 'Potunk Point', tag: 'Potunk Point LIVE', town: 'Westhampton Beach', st: 'NY', lat: 40.79715, lon: -72.64611, vid: 'QKJ0kPxCXoo', look: 'W' },
  { key: 'tide-rocky', ch: 'tide', venue: 'Tides Beach', title: 'Long Island Sound at Rocky Point', match: 'Tides Beach', tag: 'Tides Beach', town: 'Rocky Point', st: 'NY', lat: 40.96513, lon: -72.95552, vid: 'MyP7-oQ-89Q', look: '~W' },
  { key: 'pjwi-bayport', ch: 'pjwi', venue: 'Bayport waterfront', title: 'Great South Bay at Bayport', match: 'Great South Bay', tag: 'Great South Bay', town: 'Bayport', st: 'NY', lat: 40.73015, lon: -73.05316, vid: 'ffEAlQlLXFY', look: 'S' },
  { key: 'toby-beach', ch: 'toby', venue: 'Tobay Beach', title: 'Tobay Beach', match: 'Tobay Beach', tag: 'Tobay Beach', town: 'Massapequa', st: 'NY', lat: 40.60904, lon: -73.42859, vid: 'Qzcvhq34p6w', look: 'SW' },
  { key: 'frpt-mile', ch: 'frpt', venue: 'Nautical Mile', title: 'Freeport Nautical Mile', match: 'Nautical Mile', tag: 'Nautical Mile', town: 'Freeport', st: 'NY', lat: 40.63534, lon: -73.58265, vid: '0XLe09u_PBw', look: 'S' },
  { key: 'gwbt-nyc', ch: 'gwbt', venue: 'George Washington Bridge', title: 'George Washington Bridge', match: 'George Washington Bridge', tag: 'GWB NYC Side', town: 'New York', st: 'NY', lat: 40.85083, lon: -73.94800, vid: 'pW_SagxMXVs', look: 'NW' },
  { key: 'stl-redhook', ch: 'stl', venue: 'Red Hook', title: 'New York Harbor from Red Hook', match: 'New York City Harbor', tag: 'New York City Harbor', town: 'New York', st: 'NY', lat: 40.67510, lon: -74.00958, vid: 'l7b5RFAkKhY' },
  { key: 'ec-summit', ch: 'ec', venue: 'SUMMIT One Vanderbilt', title: 'Midtown from One Vanderbilt', match: 'One Vanderbilt', tag: 'SUMMIT One Vanderbilt', town: 'New York', st: 'NY', lat: 40.75297, lon: -73.97854, vid: '2_PDaUJbfuI', look: '~NE' },
  { key: 'ec-coney', ch: 'ec', venue: 'Coney Island', title: 'Coney Island', match: 'Coney Island', tag: 'Coney Island', town: 'New York', st: 'NY', lat: 40.57651, lon: -73.99294, vid: 'H67j7H-7QD0', look: '~SW' },
  { key: 'stgt-skyline', ch: 'stgt', venue: 'St. George Tower', title: 'Manhattan from Brooklyn Heights', match: 'Lower Manhattan', tag: 'Lower Manhattan', town: 'New York', st: 'NY', lat: 40.69821, lon: -73.99406, vid: '1kvGNR_A3DY', look: 'turns' },
  { key: 'bkwf-navyyard', ch: 'bkwf', venue: 'Brooklyn Navy Yard', title: 'Brooklyn and Lower Manhattan from the Navy Yard', match: 'New York Harbor', tag: 'New York Harbor, Brooklyn', town: 'New York', st: 'NY', lat: 40.69933, lon: -73.97556, vid: 'obqnslJKrxc', look: 'SW' },
  { key: 'romn-queens', ch: 'romn', venue: 'Forest Hills', title: 'Manhattan skyline from Queens', match: 'Manhattan Skyline from Queens', tag: 'Manhattan Skyline from Queens', town: 'New York', st: 'NY', lat: 40.72141, lon: -73.84383, vid: '1k6N-KC--K4', look: '~W' },
  { key: 'cnev-hudson', ch: 'cnev', venue: 'West 17th Street', title: 'Hudson River from Chelsea', match: 'Hudson River from 17th', tag: 'Hudson River from 17th Street', town: 'New York', st: 'NY', lat: 40.74349, lon: -74.00632, vid: 'kE_N1WY7UAY', look: 'SW' },
  { key: 'oswg-hart', ch: 'oswg', venue: 'Hart Hall, SUNY Oswego', title: 'Lake Ontario at Oswego', match: 'Hart Hall', tag: 'Hart Hall', town: 'Oswego', st: 'NY', lat: 43.45243, lon: -76.54279, vid: 'wfhQTU0HrpY' },
  { key: 'wfld-barcelona', ch: 'wfld', venue: 'Barcelona Harbor', title: 'Barcelona Harbor, Lake Erie', match: 'Barcelona Harbor', tag: 'Barcelona Harbor', town: 'Westfield', st: 'NY', lat: 42.34226, lon: -79.59570, vid: 'BAR1A2puitI', look: 'N' },
  { key: 'pbrg-canada', ch: 'pbrg', venue: 'Peace Bridge', title: 'Peace Bridge, Canada bound', match: 'Canada Bound(?! Truck)', tag: 'Peace Bridge - Canada Bound', town: 'Buffalo', st: 'NY', lat: 42.90657, lon: -78.90293, vid: 'DnUFAShZKus', look: 'W' },
  { key: 'bsls-stadium', ch: 'bsls', venue: 'Highmark Stadium', title: 'Highmark Stadium', match: 'Buffalo Bills Stadium', tag: 'Buffalo Bills Stadium', town: 'Orchard Park', st: 'NY', lat: 42.77304, lon: -78.79120, vid: 'WKKNAyl4eI8' },
  { key: 'yyc-river', ch: 'yyc', venue: 'Youngstown Yacht Club', title: 'Lower Niagara River at Lake Ontario', match: 'YYC Webcam', tag: 'YYC Webcam', town: 'Youngstown', st: 'NY', lat: 43.25184, lon: -79.05093, vid: 'Qpn0svIbyNs', look: 'NW' },
  { key: 'axby-docks', ch: 'axby', venue: 'Alexandria Bay docks', title: 'Alexandria Bay docks', match: 'Docks Cam', tag: 'Docks Cam', town: 'Alexandria Bay', st: 'NY', lat: 44.33665, lon: -75.91812, vid: 'axLKjpzRcsI' },
  { key: 'axby-river', ch: 'axby', venue: 'Scenic View Park', title: 'St. Lawrence River at Alexandria Bay', match: 'River View Stream', tag: 'River View Stream', town: 'Alexandria Bay', st: 'NY', lat: 44.33701, lon: -75.92178, vid: 'kO0yI7PA1yA', look: '~NW' },
  { key: 'nnyl-blacklake', ch: 'nnyl', venue: 'McLear’s Cottage Colony', title: 'Black Lake', match: 'Black Lake', tag: 'Black Lake, NY', town: 'Hammond', st: 'NY', lat: 44.48367, lon: -75.64627, vid: 'QgDBnyWY84Y', look: '~SE' },
  { key: 'nnyl-square', ch: 'nnyl', venue: 'Public Square', title: 'Public Square, Watertown', match: 'Jake Johnson Properties', tag: 'Jake Johnson Properties', town: 'Watertown', st: 'NY', lat: 43.97460, lon: -75.90956, vid: 'Zz9hMrxl20I' },
  { key: 'nnyl-dryhill', ch: 'nnyl', venue: 'Dry Hill Ski Area', title: 'Dry Hill Ski Area', match: 'Dry Hill', tag: 'Dry Hill Ski Area', town: 'Watertown', st: 'NY', lat: 43.93104, lon: -75.90164, vid: 'd3QkaaLkUHg' },
  { key: 'ausa-mirror', ch: 'ausa', venue: 'Golden Arrow Resort', title: 'Mirror Lake, Lake Placid', match: 'Mirror Lake', tag: 'Mirror Lake Livestream', town: 'Lake Placid', st: 'NY', lat: 44.28631, lon: -73.98415, vid: 'jB4Iwn2GJS4', look: 'NE' },
  { key: 'asrc-whiteface', ch: 'asrc', venue: 'Whiteface Field Station', title: 'Whiteface Field Station sky', match: 'Whiteface', tag: 'Whiteface Mtn. Field Station', town: 'Wilmington', st: 'NY', lat: 44.39366, lon: -73.85858, vid: 'JJ_i7HDqf9Y' },
  { key: 'psmc-stregis', ch: 'psmc', venue: 'Paul Smith’s College', title: 'Lower St. Regis Lake', match: 'St Regis Lake', tag: 'St Regis Lake', town: 'Paul Smiths', st: 'NY', lat: 44.42903, lon: -74.25302, vid: 'jlBhEhN0W1w', look: 'W' },
  { key: 'bhmr-champlain', ch: 'bhmr', venue: 'Bridgeview Harbour Marina', title: 'Lake Champlain at Port Henry', match: 'Port Henry', tag: 'Port Henry, NY', town: 'Port Henry', st: 'NY', lat: 44.04135, lon: -73.45785, vid: 'Bf7ewHyVP5I' },
  { key: 'tase-oldforge', ch: 'tase', venue: 'Old Forge Hardware', title: 'Main Street, Old Forge', match: 'Old Forge Hardware', tag: 'Old Forge Hardware', town: 'Old Forge', st: 'NY', lat: 43.70992, lon: -74.97291, vid: 'kGMOVb0IABs' },
  { key: 'tase-sauquoit', ch: 'tase', venue: 'Sauquoit Creek', title: 'Sauquoit Creek at Whitesboro', match: 'Village of Whitesboro', tag: 'Village of Whitesboro Sauquoit', town: 'Whitesboro', st: 'NY', lat: 43.06823, lon: -75.27537, vid: 'KJ8C2vz7I70' },
  { key: 'tase-winfield', ch: 'tase', venue: 'Scenic View Campground', title: 'Hills at West Winfield', match: 'Scenicview Campground', tag: 'Scenicview Campground', town: 'West Winfield', st: 'NY', lat: 42.87052, lon: -75.17334, vid: 'W4QNM5kdE3M' },
  { key: 'ithc-dillingham', ch: 'ithc', venue: 'Dillingham Center', title: 'Ithaca College fountains', match: 'Dillingham', tag: 'Dillingham Webcam', town: 'Ithaca', st: 'NY', lat: 42.41970, lon: -76.49833, vid: 'VuaBJpMLkRc' },
  { key: 'vrf-fairport', ch: 'vrf', venue: 'Fairport', title: 'Fairport railcam', match: 'Fairport, New York', tag: 'Fairport, New York', town: 'Fairport', st: 'NY', lat: 43.09930, lon: -77.44301, vid: 'XWxyuL9dctA', look: 'W' },
  { key: 'pkog-beach', ch: 'pkog', venue: 'Perdido Key', title: 'Perdido Key beach', match: 'Perdido Key', tag: 'Perdido Key OG', town: 'Perdido Key', st: 'FL', lat: 30.29951, lon: -87.42925, vid: 'LpVZ5KRemAo', look: '~S' },
  { key: 'sria-south', ch: 'sria', venue: 'Pensacola Beach Pier', title: 'Pensacola Beach and the Gulf pier', match: 'South Cam', tag: 'South Cam', town: 'Pensacola Beach', st: 'FL', lat: 30.32968, lon: -87.14246, vid: 'Gmsn2Js2V4Q', look: 'S' },
  { key: 'sria-east', ch: 'sria', venue: 'Pensacola Beach Pier', title: 'Pensacola Beach, looking east', match: 'East Cam', tag: 'East Cam', town: 'Pensacola Beach', st: 'FL', lat: 30.32968, lon: -87.14246, vid: '890WmHX7h6U', look: 'E' },
  { key: 'nvbp-beach', ch: 'nvbp', venue: 'Navarre Beach Fishing Pier', title: 'Navarre Beach and the pier', match: 'Beach Cam', tag: 'Beach Cam', town: 'Navarre', st: 'FL', lat: 30.37806, lon: -86.86341, vid: 'kYmjVj2yZ3k', look: 'S' },
  { key: 'wynd-okaloosa', ch: 'wynd', venue: 'Wyndham Garden', title: 'Okaloosa Island beach', match: 'Okaloosa Island', tag: 'Okaloosa Island', town: 'Fort Walton Beach', st: 'FL', lat: 30.39685, lon: -86.61450, vid: 'Z5tHF5asP4A', look: 'turns' },
  { key: 'w850-niceville', ch: 'w850', venue: 'The Wharf 850', title: 'Boggy Bayou at Niceville', match: 'Wharf 850', tag: 'Wharf 850 Sunset', town: 'Niceville', st: 'FL', lat: 30.51323, lon: -86.48226, vid: 'W5HL34aerZA' },
  { key: 'dbch-backporch', ch: 'dbch', venue: 'The Back Porch', title: 'Destin beach at the Back Porch', match: 'Back Porch', tag: 'Back Porch', town: 'Destin', st: 'FL', lat: 30.38405, lon: -86.45836, vid: 'EU2uQH0jGxI', look: 'S' },
  { key: 'btpc-harborwalk', ch: 'btpc', venue: 'HarborWalk Village', title: 'Destin Harbor and East Pass', match: 'HarborWalk Village', tag: 'HarborWalk Village', town: 'Destin', st: 'FL', lat: 30.39470, lon: -86.51223, vid: 'w_ol0TmMWKY', look: 'W' },
  { key: 'sv1-eastpass', ch: 'sv1', venue: 'East Pass', title: 'East Pass and the Marler Bridge', match: 'East Pass Cam 2', tag: 'East Pass Cam 2', town: 'Destin', st: 'FL', lat: 30.39470, lon: -86.51223, vid: 'Q3pDjBM_xu8', look: 'N' },
  { key: 'ldv-crab', ch: 'ldv', venue: 'Crab Island', title: 'Crab Island, Choctawhatchee Bay', match: 'Crab Island Destin', tag: 'Crab Island Destin', town: 'Destin', st: 'FL', lat: 30.39651, lon: -86.52131, vid: 'BFn4D3uOK88' },
  { key: 'enco-leeward', ch: 'enco', venue: 'Leeward Key', title: 'Miramar Beach from Leeward Key', match: 'Leeward Key', tag: 'Leeward Key', town: 'Miramar Beach', st: 'FL', lat: 30.37644, lon: -86.37337, vid: 'CVgBM39TOh8' },
  { key: 'dbch-pompano', ch: 'dbch', venue: 'Pompano Joe’s', title: 'Miramar Beach at Pompano Joe’s', match: 'Pompano Joe', tag: 'Pompano Joe\'s', town: 'Miramar Beach', st: 'FL', lat: 30.37793, lon: -86.38524, vid: '3_KtEEN8swo', look: 'turns' },
  { key: 'sv1-seagrove', ch: 'sv1', venue: 'Dunes of Seagrove', title: 'Seagrove Beach', match: 'Dunes of Seagrove', tag: 'Dunes of Seagrove', town: 'Seagrove Beach', st: 'FL', lat: 30.31802, lon: -86.13126, vid: '3yYDyUsuUis', look: 'SSW' },
  { key: 'btpc-willys', ch: 'btpc', venue: 'Pineapple Willy’s', title: 'Beach at Pineapple Willy’s', match: 'Pineapple Willy', tag: 'Pineapple Willy\'s', town: 'Panama City Beach', st: 'FL', lat: 30.17512, lon: -85.80517, vid: '0pLm61T8qCU', look: 'SW' },
  { key: 'btpc-shell', ch: 'btpc', venue: 'St. Andrews State Park', title: 'Shell Island and St. Andrews Pass', match: 'Shell Island', tag: 'Shell Island', town: 'Panama City Beach', st: 'FL', lat: 30.13116, lon: -85.73595, vid: 'Z27rB-CvPag', look: 'turns' },
  { key: 'btpc-schooners', ch: 'btpc', venue: 'Schooners', title: 'Beach at Schooners', match: 'Schooners', tag: 'Schooners', town: 'Panama City Beach', st: 'FL', lat: 30.14111, lon: -85.75449, vid: 'pzWkmPxhW6I', look: 'SW' },
  { key: 'lbcr-laguna', ch: 'lbcr', venue: 'Laguna Beach Christian Retreat', title: 'Laguna Beach', match: 'Laguna Beach', tag: 'Laguna Beach Christian Retreat', town: 'Panama City Beach', st: 'FL', lat: 30.24374, lon: -85.93354, vid: 'nT8aBQx8OS4' },
  { key: 'btpc-mexico', ch: 'btpc', venue: 'Toucan’s', title: 'Mexico Beach', match: 'Mexico Beach', tag: 'Mexico Beach', town: 'Mexico Beach', st: 'FL', lat: 29.94848, lon: -85.41940, vid: 'YPPzwDP5Mk8', look: 'SW' },
  { key: 'surf-pier', ch: 'surf', venue: 'St. Johns County Ocean Pier', title: 'St. Augustine Beach Pier', match: 'North Pier', tag: 'North Pier Cam', town: 'St. Augustine Beach', st: 'FL', lat: 29.85707, lon: -81.26713, vid: 'Q6eZVkUKFxo' },
  { key: 'surf-nvilano', ch: 'surf', venue: 'North Vilano Beach', title: 'North Vilano Beach surf', match: 'North Vilano', tag: 'North Vilano', town: 'Vilano Beach', st: 'FL', lat: 29.93923, lon: -81.30013, vid: 'o4BJ-eDgYrM' },
  { key: 'ssa-vilano', ch: 'ssa', venue: 'Vilano Beach Pier', title: 'Vilano Beach Pier, Tolomato River', match: 'Vilano Pier', tag: 'Vilano Pier', town: 'Vilano Beach', st: 'FL', lat: 29.91666, lon: -81.29905, vid: 'mYbn_umeenk' },
  { key: 'ssa-light', ch: 'ssa', venue: 'St. Augustine Lighthouse', title: 'St. Augustine Lighthouse', match: 'Augustine Lighthouse', tag: 'Augustine Lighthouse LIVE', town: 'St. Augustine', st: 'FL', lat: 29.88545, lon: -81.28854, vid: 'ORNGtJ7WB_8' },
  { key: 'ssa-skyline', ch: 'ssa', venue: 'Davis Shores', title: 'St. Augustine skyline, Matanzas Bay', match: 'Florida Skyline', tag: 'Florida Skyline', town: 'St. Augustine', st: 'FL', lat: 29.89634, lon: -81.30064, vid: 'ZTk5cIbXH2g', look: 'W' },
  { key: 'fa1a-pier', ch: 'fa1a', venue: 'Flagler Beach Pier', title: 'Flagler Beach Pier and A1A', match: 'FlaglerA1A', tag: 'FlaglerA1A Pier', town: 'Flagler Beach', st: 'FL', lat: 29.48016, lon: -81.12557, vid: 'iv7n8iufcVM', look: 'E' },
  { key: 'vol-ormond', ch: 'vol', venue: 'Ormond-by-the-Sea', title: 'Ormond-by-the-Sea beach, 180°', match: 'Ormond-By-The-Sea', tag: 'Ormond-By-The-Sea', town: 'Ormond Beach', st: 'FL', lat: 29.34519, lon: -81.06838, vid: 'P3UsFFhbko0', look: 'E' },
  { key: 'vol-dunlawton', ch: 'vol', venue: 'Dunlawton Avenue', title: 'Daytona Beach Shores, 180°', match: 'Dunlawton', tag: 'Dunlawton Beach Cam', town: 'Daytona Beach Shores', st: 'FL', lat: 29.15080, lon: -80.97026, vid: '3hwTkO_5KXo' },
  { key: 'vol-ponce', ch: 'vol', venue: 'Lighthouse Point Park', title: 'Ponce Inlet beach, 180°', match: 'Ponce Inlet', tag: 'Ponce Inlet Beach Cam', town: 'Ponce Inlet', st: 'FL', lat: 29.07946, lon: -80.92256, vid: 'ZCozdEGwkDI', look: 'E' },
  { key: 'vol-nsb', ch: 'vol', venue: 'Flagler Avenue Park', title: 'New Smyrna Beach, 180°', match: 'New Smyrna', tag: 'New Smyrna Beach Cam', town: 'New Smyrna Beach', st: 'FL', lat: 29.03853, lon: -80.89605, vid: '550p9smwjPM', look: 'E' },
  { key: 'hfxr-river', ch: 'hfxr', venue: 'Halifax River', title: 'Halifax River at Daytona Beach', match: 'Halifax River', tag: 'Halifax River', town: 'Daytona Beach', st: 'FL', lat: 29.20413, lon: -81.01256, vid: 'r3sB0O2zAIA' },
  { key: 'lpad-ksc', ch: 'lpad', venue: 'Kennedy Space Center', title: 'Kennedy Space Center turn basin', match: 'Cape Cam', tag: 'Cape Cam', town: 'Kennedy Space Center', st: 'FL', lat: 28.58582, lon: -80.65093, vid: 'XTNRGKHiZNg' },
  { key: 'afar-indian', ch: 'afar', venue: 'Indian River', title: 'Cape Canaveral, Indian River', match: 'Indian River', tag: 'Cape Canaveral Rocket Launch View', town: 'Titusville', st: 'FL', lat: 28.61262, lon: -80.80795, vid: 'Ox2pInnlhMg', look: '~E' },
  { key: 'mycf-basin', ch: 'mycf', venue: 'Melbourne Yacht Club', title: 'Melbourne yacht basin', match: 'Live Camera Axis P5655', tag: 'Live Camera Axis P5655', town: 'Melbourne', st: 'FL', lat: 28.07591, lon: -80.60184, vid: 'LjGdR366xpE' },
  { key: 'stua-haney', ch: 'stua', venue: 'Haney Circle', title: 'Haney Circle, downtown Stuart', match: 'Haney Circle', tag: 'Haney Circle', town: 'Stuart', st: 'FL', lat: 27.19954, lon: -80.25369, vid: 'k_JEkbHuVxk' },
  { key: 'jrc2-beach', ch: 'jrc2', venue: 'Jupiter Reef Club', title: 'Jupiter beach', match: 'Jupiter Reef Club', tag: 'Jupiter Reef Club', town: 'Jupiter', st: 'FL', lat: 26.91763, lon: -80.07098, vid: '4y7kDbwBuh0', look: 'N' },
  { key: 'brea-wyman', ch: 'brea', venue: 'Lake Wyman', title: 'Lake Wyman and the Intracoastal', match: 'Lake Wyman', tag: 'Lake Wyman Live', town: 'Boca Raton', st: 'FL', lat: 26.37103, lon: -80.07241, vid: 'kARqotF-LOo' },
  { key: 'dfbl-surf', ch: 'dfbl', venue: 'Deerfield Beach Fishing Pier', title: 'Deerfield Beach surf', match: 'Surf Camera', tag: 'Surf Camera', town: 'Deerfield Beach', st: 'FL', lat: 26.31756, lon: -80.07599, vid: '6djsNqXc-7Q' },
  { key: 'dfbl-beach', ch: 'dfbl', venue: 'Deerfield Beach Fishing Pier', title: 'Deerfield Beach', match: 'Beach Camera', tag: 'Beach Camera', town: 'Deerfield Beach', st: 'FL', lat: 26.31756, lon: -80.07599, vid: 'rdeoEeJ00xA' },
  { key: 'mias-newriver', ch: 'mias', venue: 'Riverwalk', title: 'New River, downtown Fort Lauderdale', match: 'New River Live', tag: 'New River Live Feed', town: 'Fort Lauderdale', st: 'FL', lat: 26.11924, lon: -80.14702, vid: 'G9T99T97gJ8', look: 'E' },
  { key: 'dnia-pier', ch: 'dnia', venue: 'Dania Beach Fishing Pier', title: 'Dania Beach from the pier', match: 'Dania Beach', tag: 'Dania Beach Pier', town: 'Dania Beach', st: 'FL', lat: 26.05820, lon: -80.11019, vid: 'o1eTLR7Degs', look: 'turns' },
  { key: 'rbh-brickell', ch: 'rbh', venue: 'Brickell', title: 'Brickell skyline and Biscayne Bay', match: 'Miami Skyline', tag: 'Miami Skyline', town: 'Miami', st: 'FL', lat: 25.76735, lon: -80.18501, vid: 'ychZ7GLisbA' },
  { key: 'mrc-river', ch: 'mrc', venue: 'Brickell Point', title: 'Mouth of the Miami River', match: 'Vice City Camera', tag: 'Vice City Camera', town: 'Miami', st: 'FL', lat: 25.76936, lon: -80.18916, vid: 'FHzIIYECzmM' },
  { key: 'ozl-mia', ch: 'ozl', venue: 'Embassy Suites Miami Airport', title: 'Miami International Airport', match: 'Miami International Airport', tag: 'Miami International Airport (MIA', town: 'Miami', st: 'FL', lat: 25.80744, lon: -80.26179, vid: 'q2Dxx5704fQ' },
  { key: 'snok-bayside', ch: 'snok', venue: 'Snook’s Bayside', title: 'Florida Bay at Snook’s Bayside', match: 'Snook.s Bayside', tag: 'Snook\'s Bayside', town: 'Key Largo', st: 'FL', lat: 25.09315, lon: -80.44240, vid: 'A5xJCVIU3Go', look: 'NW' },
  { key: 'fktv-jewfish', ch: 'fktv', venue: 'Gilbert’s Resort', title: 'Jewfish Creek', match: 'Jewfish Creek', tag: 'Jewfish Creek Bridge', town: 'Key Largo', st: 'FL', lat: 25.18349, lon: -80.38888, vid: 'W01huIwqSEo', look: '~S' },
  { key: 'lazy-ocean', ch: 'lazy', venue: 'Lazy Days', title: 'Atlantic side at Lazy Days', match: 'Lazy Days', tag: 'Lazy Days Islamorada', town: 'Islamorada', st: 'FL', lat: 24.89901, lon: -80.65738, vid: '5pFDytRb4Qc', look: 'turns' },
  { key: 'fktv-littlebasin', ch: 'fktv', venue: 'Lorelei', title: 'Little Basin, Florida Bay', match: 'Little Basin', tag: 'Little Basin', town: 'Islamorada', st: 'FL', lat: 24.92162, lon: -80.63321, vid: 'HfSOXLUtYmA', look: '~NW' },
  { key: 'fktv-sombrero', ch: 'fktv', venue: 'Sombrero Beach', title: 'Sombrero Beach', match: 'Sombrero Beach', tag: 'Sombrero Beach', town: 'Marathon', st: 'FL', lat: 24.69169, lon: -81.08580, vid: 'jE4og3o_SXs', look: '~S' },
  { key: 'smk-bootkey', ch: 'smk', venue: 'Boot Key Harbor City Marina', title: 'Boot Key Harbor', match: 'Boot Key Harbor', tag: 'Boot Key Harbor City Marina', town: 'Marathon', st: 'FL', lat: 24.70934, lon: -81.09157, vid: '2GlyYNmrp5k', look: 'turns' },
  { key: 'smk-pigeon', ch: 'smk', venue: 'Pigeon Key', title: 'Pigeon Key and the Seven Mile Bridge', match: 'Pigeon Key', tag: 'Pigeon Key', town: 'Marathon', st: 'FL', lat: 24.70389, lon: -81.15522, vid: 'ncDrUEgiQSA', look: '~NE' },
  { key: 'sfk-faro', ch: 'sfk', venue: 'Faro Blanco Marina', title: 'Faro Blanco Marina, Florida Bay', match: 'Faro Blanco', tag: 'Faro Blanco Marina', town: 'Marathon', st: 'FL', lat: 24.71076, lon: -81.10461, vid: '3XJOcSvIM0E' },
  { key: 'fktv-bahia', ch: 'fktv', venue: 'Bahia Honda State Park', title: 'Bahia Honda', match: 'Bahia Honda', tag: 'Bahia Honda', town: 'Big Pine Key', st: 'FL', lat: 24.66473, lon: -81.26152, vid: '_RxQuhI8_TY', look: '~W' },
  { key: 'skw-waterside', ch: 'skw', venue: 'Southernmost Beach Resort', title: 'Atlantic side of Key West', match: 'Resort - Waterside', tag: 'Resort - Waterside', town: 'Key West', st: 'FL', lat: 24.54713, lon: -81.79490, vid: 'UyfDBDRwPeI', look: '~S' },
  { key: 'pikw-beachside', ch: 'pikw', venue: 'Beachside Resort', title: 'Gulf side of Key West', match: 'Beachside Resort', tag: 'Beachside Resort', town: 'Key West', st: 'FL', lat: 24.57227, lon: -81.75640, vid: 'S4hEEbmJpsw', look: '~N' },
  { key: 'blcs-kwport', ch: 'blcs', venue: 'Mallory Square', title: 'Key West cruise port', match: 'Cruise Port Key West', tag: 'Cruise Port Key West', town: 'Key West', st: 'FL', lat: 24.55919, lon: -81.80675, vid: 'XMkYRPGr600', look: '~NW' },
  { key: 'cpwx-bokeelia', ch: 'cpwx', venue: 'Four Winds Marina', title: 'Four Winds Marina, Bokeelia', match: 'Four Winds Marina', tag: 'Four Winds Marina', town: 'Bokeelia', st: 'FL', lat: 26.70013, lon: -82.15430, vid: '-mIBjngu2cI' },
  { key: 'cpwx-stjames', ch: 'cpwx', venue: 'St. James City', title: 'Pine Island Sound at St. James City', match: 'St. James City', tag: 'St. James City', town: 'St. James City', st: 'FL', lat: 26.49758, lon: -82.07843, vid: 'cYvIot1LQsc' },
  { key: 'cpwx-matlacha', ch: 'cpwx', venue: 'D and D Bait and Tackle', title: 'Matlacha marina', match: 'Matlacha', tag: 'D and D Bait', town: 'Matlacha', st: 'FL', lat: 26.63971, lon: -82.05721, vid: 'kVdPBQxflIQ' },
  { key: 'ec-sanibel', ch: 'ec', venue: 'Sanibel Island', title: 'Sanibel Island beach', match: 'Sanibel Island', tag: 'Sanibel Island', town: 'Sanibel', st: 'FL', lat: 26.42621, lon: -82.06517, vid: '4LTSTw4jnZc', look: '~S' },
  { key: 'vfm-sanibel', ch: 'vfm', venue: 'Sanibel Lighthouse', title: 'Sanibel Lighthouse', match: 'Sanibel Lighthouse', tag: 'Sanibel Lighthouse Beach', town: 'Sanibel', st: 'FL', lat: 26.45295, lon: -82.01423, vid: 'ZtrNffrXPdw', look: 'turns' },
  { key: 'ec-ftmyers', ch: 'ec', venue: 'Centennial Park', title: 'Caloosahatchee River, Fort Myers', match: 'Fort Myers, FL', tag: 'Fort Myers, FL', town: 'Fort Myers', st: 'FL', lat: 26.64314, lon: -81.87390, vid: 'oDHhffUOgWM', look: '~NW' },
  { key: 'mvfm-pier', ch: 'mvfm', venue: 'Margaritaville Beach Resort', title: 'Fort Myers Beach', match: 'Beach Pier Rebuild', tag: 'Beach Pier Rebuild', town: 'Fort Myers Beach', st: 'FL', lat: 26.45447, lon: -81.95386, vid: 'v-t7uryGcgI', look: 'NW' },
  { key: 'blcs-nokomis', ch: 'blcs', venue: 'Pop’s Sunset Grill', title: 'Intracoastal Waterway at Nokomis', match: 'Nokomis', tag: 'Nokomis Florida', town: 'Nokomis', st: 'FL', lat: 27.12307, lon: -82.46839, vid: 'vKZK_tYUDy8' },
  { key: 'sbl-siesta', ch: 'sbl', venue: 'Siesta Beach', title: 'Siesta Beach', match: 'Siesta Key Beach', tag: 'Siesta Key Beach', town: 'Siesta Key', st: 'FL', lat: 27.26501, lon: -82.55301, vid: 'NLhxcyzXQxM' },
  { key: 'scam-bay', ch: 'scam', venue: 'Little Sarasota Bay', title: 'Little Sarasota Bay', match: 'Siesta Key Live', tag: 'Siesta Key Live', town: 'Siesta Key', st: 'FL', lat: 27.23061, lon: -82.51176, vid: '5ia5lKulTk4' },
  { key: 'clwb-pier60', ch: 'clwb', venue: 'Pier 60', title: 'Clearwater Beach and Pier 60', match: 'Live Camera Axis Q6075', tag: 'Live Camera Axis Q6075', town: 'Clearwater', st: 'FL', lat: 27.97721, lon: -82.82890, vid: '2jgXAQTOAlw', look: 'turns' },
  { key: 'vrf-plantcity', ch: 'vrf', venue: 'Robert W. Willaford Railroad Museum', title: 'Plant City railcam', match: 'Plant City, Florida', tag: 'Plant City, Florida', town: 'Plant City', st: 'FL', lat: 28.01549, lon: -82.12234, vid: 'IVSoVgGXDoU' },
  // v3.218.0: a nationwide search, for the states with few cameras first. Positions: the street address of the camera’s building (US Census geocoder), or the harbor, peak or lake it names (USGS names); the town where no spot is published.
  { key: 'bsky-everetts', ch: 'bsky', venue: 'Everett’s 8800', title: 'Everett’s 8800, Big Sky Resort', match: 'Everett\'s 8800 Cam', tag: 'Everett\'s 8800 Cam', town: 'Big Sky', st: 'MT', lat: 45.28465, lon: -111.36829, vid: 'dMr-Jt_K3Cc' },
  { key: 'bsky-tram', ch: 'bsky', venue: 'Lone Peak', title: 'Lone Peak Tram, Big Sky Resort', match: 'Lone Peak Tram Cam', tag: 'Lone Peak Tram Cam', town: 'Big Sky', st: 'MT', lat: 45.27801, lon: -111.45043, vid: '6iW7bdSavUo' },
  { key: 'bsky-golf', ch: 'bsky', venue: 'Big Sky Resort Golf Course', title: 'Big Sky Resort Golf Course', match: 'Golf Course Cam', tag: 'Golf Course Cam', town: 'Big Sky', st: 'MT', lat: 45.26686, lon: -111.29617, vid: 'jbp_LHziu3E' },
  { key: 'sjh-gardiner', ch: 'sjh', venue: 'Montana Whitewater', title: 'Yellowstone River, Gardiner', match: 'Montana Whitewater', tag: 'Montana Whitewater', town: 'Gardiner', st: 'MT', lat: 45.03443, lon: -110.70929, vid: 'IvZ22jZgvOI' },
  { key: 'udrv-hotel', ch: 'udrv', venue: 'Hotel Sturgis', title: 'Main Street from Hotel Sturgis', match: 'Hotel Sturgis', tag: 'Hotel Sturgis', town: 'Sturgis', st: 'SD', lat: 44.41439, lon: -103.51094, vid: 'uu82CI54eJU' },
  { key: 'udrv-museum', ch: 'udrv', venue: 'Sturgis Motorcycle Museum', title: 'Junction and Main, Sturgis', match: 'Sturgis Motorcycle Museum', tag: 'Sturgis Motorcycle Museum', town: 'Sturgis', st: 'SD', lat: 44.41445, lon: -103.50897, vid: '3UHlTcL3L_Y' },
  { key: 'katy-airport', ch: 'katy', venue: 'Watertown Regional Airport', title: 'Watertown Regional Airport', match: 'Watertown International Airport', tag: 'Watertown International Airport', town: 'Watertown', st: 'SD', lat: 44.92313, lon: -97.16367, vid: 'K6qxmXyjWxg' },
  { key: 'dvr-silverlake', ch: 'dvr', venue: 'Silver Lake Lodge', title: 'Silver Lake Lodge, Deer Valley', match: 'Silver Lake Lodge', tag: 'Silver Lake Lodge', town: 'Park City', st: 'UT', lat: 40.64606, lon: -111.49797, vid: 'uE_ent5rC3Y' },
  { key: 'dvr-keetley', ch: 'dvr', venue: 'Keetley Point', title: 'Keetley Point, Deer Valley', match: 'Keetley Point', tag: 'Keetley Point', town: 'Park City', st: 'UT', lat: 40.63551, lon: -111.41465, vid: '0shWeR7Fvpg' },
  { key: 'stein-ski', ch: 'stein', venue: 'Stein Eriksen Lodge', title: 'Stein Eriksen Lodge ski run', match: 'Steinlodge SkiCam', tag: 'Steinlodge SkiCam', town: 'Park City', st: 'UT', lat: 40.62241, lon: -111.49099, vid: 'Y2VfyLoTO0c' },
  { key: 'sjh-targhee', ch: 'sjh', venue: 'Grand Targhee Resort', title: 'Grand Targhee Resort, Dreamcatcher lift', match: 'Grand Targhee Resort Dreamcatcher', tag: 'Grand Targhee Resort Dreamcatcher', town: 'Alta', st: 'WY', lat: 43.78498, lon: -110.94699, vid: 'h5l7GbpXV_U' },
  { key: 'sjh-rodeo', ch: 'sjh', venue: 'Teton County Fairgrounds', title: 'Jackson Hole Rodeo grounds', match: 'Jackson Hole Rodeo', tag: 'Jackson Hole Rodeo', town: 'Jackson', st: 'WY', lat: 43.47319, lon: -110.77128, vid: 'AUWLHXqzhRA' },
  { key: 'sjh-palisades', ch: 'sjh', venue: 'The Lodge at Palisades Creek', title: 'South Fork of the Snake River, Palisades Creek', match: 'Lodge at Palisades Creek', tag: 'Lodge at Palisades Creek', town: 'Irwin', st: 'ID', lat: 43.37388, lon: -111.24269, vid: 'kmkH60um3YM' },
  { key: 'sjh-golf', ch: 'sjh', venue: 'Jackson Hole Golf & Tennis Club', title: 'Jackson Hole Golf & Tennis Club', match: 'Jackson Hole Golf', tag: 'Jackson Hole Golf', town: 'Jackson', st: 'WY', lat: 43.47993, lon: -110.76243, vid: '3mE_mpsx_nU' },
  { key: 'sjh-dornans', ch: 'sjh', venue: 'Dornan’s', title: 'Grand Teton from Dornan’s', match: 'Dornan\'s', tag: 'Dornan\'s', town: 'Moose', st: 'WY', lat: 43.65577, lon: -110.71828, vid: '0oBe5v9g2ok' },
  { key: 'sjh-egv', ch: 'sjh', venue: 'East Gros Ventre Butte', title: 'Grand Teton from East Gros Ventre Butte', match: 'EGVB', tag: 'EGVB', town: 'Jackson', st: 'WY', lat: 43.48465, lon: -110.77965, vid: 'MOldFKZlU0M' },
  { key: 'sjh-snowking', ch: 'sjh', venue: 'Snow King Mountain', title: 'Snow King Mountain base', match: 'Snow King Mountain Base Chairs', tag: 'Snow King Mountain Base Chairs', town: 'Jackson', st: 'WY', lat: 43.47334, lon: -110.75761, vid: '559auZoPvyI' },
  { key: 'sjh-snowkingtop', ch: 'sjh', venue: 'Snow King Mountain', title: 'Jackson from the Snow King summit', match: 'Snow King Mountain - Summit Gondola', tag: 'Snow King Mountain - Summit Gondola', town: 'Jackson', st: 'WY', lat: 43.46164, lon: -110.75332, vid: 'qT6o6mtIjxg' },
  { key: 'sjh-tetonvillage', ch: 'sjh', venue: 'Teton Village', title: 'Teton Village', match: 'Teton Village, WY', tag: 'Teton Village, WY', town: 'Teton Village', st: 'WY', lat: 43.58799, lon: -110.82800, vid: 'LAqSVD2PN3M' },
  { key: 'sjh-alpine', ch: 'sjh', venue: 'Alpine', title: 'Alpine', match: 'Alpine, Wyoming', tag: 'Alpine, Wyoming', town: 'Alpine', st: 'WY', lat: 43.16354, lon: -111.01803, vid: 'IlFpEw6xwag' },
  { key: 'sjh-swanvalley', ch: 'sjh', venue: 'River Retreat Lodge', title: 'Swan Valley, River Retreat Lodge', match: 'Swan Valley Idaho', tag: 'Swan Valley Idaho', town: 'Swan Valley', st: 'ID', lat: 43.45603, lon: -111.34163, vid: '5Ei9RjFDf5M' },
  { key: 'sjh-driggs', ch: 'sjh', venue: 'Thistle Dew Cabin', title: 'Teton Valley, Idaho', match: 'Thistle Dew Cabin', tag: 'Thistle Dew Cabin', town: 'Driggs', st: 'ID', lat: 43.72325, lon: -111.11133, vid: 'r-7zA9fAg1c' },
  { key: 'gtnp-teton', ch: 'gtnp', venue: 'Grand Teton National Park', title: 'Grand Teton National Park', match: 'Live from Grand Teton National Park', tag: 'Live from Grand Teton National Park', town: 'Moose', st: 'WY', lat: 43.65577, lon: -110.71828, vid: 'XhBUrjhJm1A' },
  { key: 'knbn-warren', ch: 'knbn', venue: 'Warren Peak', title: 'Warren Peak, Bear Lodge Mountains', match: 'Warren Peak Cam', tag: 'Warren Peak Cam', town: 'Sundance', st: 'WY', lat: 44.47606, lon: -104.44377, vid: 'VecPgG6raNY' },
  { key: 'knbn-sheridan', ch: 'knbn', venue: 'Sheridan tower', title: 'Sheridan and the Bighorns', match: 'Sheridan Tower Cam', tag: 'Sheridan Tower Cam', town: 'Sheridan', st: 'WY', lat: 44.79719, lon: -106.95618, vid: 'iqMYy_bkuhI' },
  { key: 'sbt-square', ch: 'sbt', venue: 'Steamboat Square', title: 'Steamboat Square', match: 'Steamboat Square Cam', tag: 'Steamboat Square Cam', town: 'Steamboat Springs', st: 'CO', lat: 40.45968, lon: -106.80695, vid: '2UJDLWcSADk' },
  { key: 'sbt-gondola', ch: 'sbt', venue: 'Steamboat Resort', title: 'Steamboat Gondola', match: 'Steamboat Gondola Cam', tag: 'Steamboat Gondola Cam', town: 'Steamboat Springs', st: 'CO', lat: 40.45968, lon: -106.80695, vid: 'oKKj_upaoCI' },
  { key: 'sbt-wildblue', ch: 'sbt', venue: 'Steamboat Resort', title: 'Christie Peak Express and Wild Blue Gondola', match: 'Christie Peak Express', tag: 'Christie Peak Express', town: 'Steamboat Springs', st: 'CO', lat: 40.45968, lon: -106.80695, vid: 'nfTQNv3jdSQ' },
  { key: 'bfc-boulder', ch: 'bfc', venue: 'Pearl Street', title: 'Boulder and the Flatirons', match: 'Boulder Cam', tag: 'Boulder Cam', town: 'Boulder', st: 'CO', lat: 40.01765, lon: -105.28190, vid: 'yImwm-Wc8NA', look: 'turns' },
  { key: 'bfc-nederland', ch: 'bfc', venue: 'Busey Brews', title: 'Nederland, Busey Brews', match: 'Busey Brews', tag: 'Busey Brews', town: 'Nederland', st: 'CO', lat: 39.96181, lon: -105.50918, vid: 'KrPhJprw_s8' },
  { key: 'drgo-nighthorse', ch: 'drgo', venue: 'Lake Nighthorse', title: 'Lake Nighthorse', match: 'Lake Nighthorse Live Cam', tag: 'Lake Nighthorse Live Cam', town: 'Durango', st: 'CO', lat: 37.22500, lon: -107.91477, vid: 'wZw3nhiI63A' },
  { key: 'cslc-falcon', ch: 'cslc', venue: 'Falcon', title: 'Pikes Peak from Falcon', match: 'Colorado Springs Live Cam', tag: 'Colorado Springs Live Cam', town: 'Falcon', st: 'CO', lat: 38.93305, lon: -104.60858, vid: 'n6AVXDs0WS8' },
  { key: 'nvrs-grandlake', ch: 'nvrs', venue: 'Never Summer Mountain Products', title: 'Grand Lake Town Park and Mount Craig', match: 'Grand Lake Town Park', tag: 'Grand Lake Town Park', town: 'Grand Lake', st: 'CO', lat: 40.25198, lon: -105.82112, vid: 'aeXcD3U1AdE' },
  { key: 'clc-pikespeak', ch: 'clc', venue: 'Pikes Peak Summit Visitor Center', title: 'Pikes Peak summit', match: 'Pikes Peak Summit Webcam', tag: 'Pikes Peak Summit Webcam', town: 'Pikes Peak', st: 'CO', lat: 38.84059, lon: -105.04491, vid: 'zYmS-c8aZ_w' },
  { key: 'glsn-breck', ch: 'glsn', venue: 'Main Street', title: 'Breckenridge Main Street and Peak 8', match: 'Breckenridge Colorado Live Cam', tag: 'Breckenridge Colorado Live Cam', town: 'Breckenridge', st: 'CO', lat: 39.48039, lon: -106.04594, vid: 'M0B75QEesEU', look: 'W' },
  { key: 'ozp-frisco', ch: 'ozp', venue: 'Frisco', title: 'Interstate 70 at Frisco', match: 'Colorado LIVE Webcam', tag: 'Colorado LIVE Webcam', town: 'Frisco', st: 'CO', lat: 39.57443, lon: -106.09752, vid: 'BnvvbPU-524' },
  { key: 'tam-midmtn', ch: 'tam', venue: 'Tamarack Resort', title: 'Tamarack Resort, Mid Mountain Lodge', match: 'Mid Mountain Lodge', tag: 'Mid Mountain Lodge', town: 'Donnelly', st: 'ID', lat: 44.67100, lon: -116.12300, vid: 't-kCPs2Epms' },
  { key: 'tam-summit', ch: 'tam', venue: 'Tamarack Resort', title: 'Tamarack Resort summit', match: 'Summit', tag: 'Summit', town: 'Donnelly', st: 'ID', lat: 44.67100, lon: -116.12300, vid: '3fJt-3O3bec' },
  { key: 'wkdz-gocadiz', ch: 'wkdz', venue: 'Main Street', title: 'Cadiz', match: 'GoCadiz', tag: 'GoCadiz', town: 'Cadiz', st: 'KY', lat: 36.86259, lon: -87.83639, vid: 'nNK_Ks6XAfU' },
  { key: 'wkdz-studio', ch: 'wkdz', venue: 'WKDZ studio', title: 'Cadiz from the WKDZ studio', match: 'WKDZ Studio Cam', tag: 'WKDZ Studio Cam', town: 'Cadiz', st: 'KY', lat: 36.86505, lon: -87.83530, vid: 'qbAMePGp0ks' },
  { key: 'ec-scottsville', ch: 'ec', venue: 'Public Square', title: 'Scottsville public square', match: 'Scottsville Main Street', tag: 'Scottsville Main Street', town: 'Scottsville', st: 'KY', lat: 36.75338, lon: -86.19054, vid: 'MsiHVaomJ04' },
  { key: 'und-west', ch: 'und', venue: 'Clifford Hall', title: 'UND skycam, west view', match: 'Skycam - West', tag: 'Skycam - West', town: 'Grand Forks', st: 'ND', lat: 47.92222, lon: -97.08734, vid: 'mpcvRHLGBRw', look: 'W' },
  { key: 'mbch-mid', ch: 'mbch', venue: 'Mt. Bachelor', title: 'Mt. Bachelor, mid-mountain', match: 'Mt Bachelor - Mid Mountain', tag: 'Mt Bachelor - Mid Mountain', town: 'Bend', st: 'OR', lat: 43.97937, lon: -121.68879, vid: 'lyN2JG7zowo' },
  { key: 'mbch-west', ch: 'mbch', venue: 'Mt. Bachelor', title: 'Mt. Bachelor, West Village', match: 'Mt Bachelor - West Village', tag: 'Mt Bachelor - West Village', town: 'Bend', st: 'OR', lat: 43.97937, lon: -121.68879, vid: 'jLeTcNuyjVc' },
  { key: 'afn-airport', ch: 'afn', venue: 'Ashland Municipal Airport', title: 'Ashland Municipal Airport', match: 'Ashland Municipal Airport', tag: 'Ashland Municipal Airport', town: 'Ashland', st: 'OR', lat: 42.18854, lon: -122.65449, vid: '1fqGCuZUYhQ' },
  { key: 'afn-columbia', ch: 'afn', venue: 'Columbia Hotel', title: 'Grizzly Peak from the Columbia Hotel', match: 'Columbia Hotel', tag: 'Columbia Hotel', town: 'Ashland', st: 'OR', lat: 42.19553, lon: -122.71182, vid: 'cJg57DfzptM' },
  { key: 'cnu-lawn', ch: 'cnu', venue: 'Christopher Newport University', title: 'Christopher Newport University Great Lawn', match: 'CNU Great Lawn', tag: 'CNU Great Lawn', town: 'Newport News', st: 'VA', lat: 37.06372, lon: -76.49557, vid: '1j-V9OAVQN0' },
  { key: 'wala-admiral', ch: 'wala', venue: 'The Admiral Hotel', title: 'Downtown Mobile from the Admiral Hotel', match: 'Admiral Hotel', tag: 'Admiral Hotel', town: 'Mobile', st: 'AL', lat: 30.68909, lon: -88.04332, vid: 'rjASdnpfONo' },
  { key: 'wala-dauphins', ch: 'wala', venue: 'Dauphin’s', title: 'Downtown Mobile from Dauphin’s', match: 'AL from Dauphin', tag: 'AL from Dauphin', town: 'Mobile', st: 'AL', lat: 30.69313, lon: -88.04134, vid: 'mNlMCr5eeXs' },
  { key: 'kiva-beach', ch: 'kiva', venue: 'Kiva Dunes', title: 'Kiva Dunes beach', match: 'Kiva Dunes', tag: 'Kiva Dunes', town: 'Fort Morgan', st: 'AL', lat: 30.23498, lon: -87.88878, vid: 'GvbhY-EaPJg' },
  { key: 'mspn-pcb', ch: 'mspn', venue: 'Moonspinner', title: 'Moonspinner beach', match: 'Moonspinner', tag: 'Moonspinner', town: 'Panama City Beach', st: 'FL', lat: 30.13964, lon: -85.74977, vid: '03Q1t-czp1M' },
  { key: 'psav-river', ch: 'psav', venue: 'Upper East River', title: 'Savannah River, Upper East River', match: 'Savannah River View', tag: 'Savannah River View', town: 'Savannah', st: 'GA', lat: 32.08354, lon: -81.09983, vid: 'Nto6QNZZnQ0' },
  { key: 'lvsc-strip', ch: 'lvsc', venue: 'Las Vegas Strip', title: 'Las Vegas Strip', match: 'Las Vegas Strip Stream', tag: 'Las Vegas Strip Stream', town: 'Las Vegas', st: 'NV', lat: 36.11374, lon: -115.17294, vid: 'i_zHnBgVPeQ' },
  { key: 'brdg-honolulu', ch: 'brdg', venue: 'Honolulu Harbor', title: 'Honolulu Harbor', match: 'Honolulu Harbor Webcam', tag: 'Honolulu Harbor Webcam', town: 'Honolulu', st: 'HI', lat: 21.30737, lon: -157.86891, vid: '2SUGvUIeoUU' },
  { key: 'ujph-waikiki', ch: 'ujph', venue: 'Waikiki', title: 'Diamond Head from Waikiki', match: 'Waikiki Live Cam', tag: 'Waikiki Live Cam', town: 'Honolulu', st: 'HI', lat: 21.28550, lon: -157.83594, vid: 'cU5qRVlQVOs' },
  { key: 'cws-sunsetpier', ch: 'cws', venue: 'Sunset Beach Pier', title: 'Sunset Beach Pier', match: 'Sunset Beach Pier Webcam', tag: 'Sunset Beach Pier Webcam', town: 'Sunset Beach', st: 'NC', lat: 33.86868, lon: -78.50712, vid: 'XrYV0wKDCMo' },
  { key: 'cws-sunset', ch: 'cws', venue: 'Sunset Beach', title: 'Sunset Beach', match: 'Sunset Beach Webcam', tag: 'Sunset Beach Webcam', town: 'Sunset Beach', st: 'NC', lat: 33.88073, lon: -78.51223, vid: 'Js4oV-8iADs' },
  { key: 'cws-sunsetbridge', ch: 'cws', venue: 'The Sunset Inn', title: 'Sunset Beach waterway and bridge', match: 'Sunset Beach Waterway', tag: 'Sunset Beach Waterway', town: 'Sunset Beach', st: 'NC', lat: 33.87142, lon: -78.50806, vid: '8e3gfzRQNqA' },
  { key: 'cws-holden', ch: 'cws', venue: 'Holden Beach', title: 'Holden Beach', match: 'Holden Beach Webcam', tag: 'Holden Beach Webcam', town: 'Holden Beach', st: 'NC', lat: 33.91351, lon: -78.30389, vid: 'sBtvpwKH2BE' },
  { key: 'cws-jinks', ch: 'cws', venue: 'Jinks Creek Waterfront Grille', title: 'Jinks Creek', match: 'Jinks Creek', tag: 'Jinks Creek', town: 'Ocean Isle Beach', st: 'NC', lat: 33.87860, lon: -78.49282, vid: '9kBHbE8Y7uc' },
  { key: 'crow-sharkys', ch: 'crow', venue: 'Sharky’s', title: 'Intracoastal Waterway at Sharky’s', match: 'Sharky', tag: 'Sharky', town: 'Ocean Isle Beach', st: 'NC', lat: 33.89258, lon: -78.43871, vid: 'rt44Ybhzd9g' },
  { key: 'rdsv-lake', ch: 'rdsv', venue: 'Lake Reidsville', title: 'Lake Reidsville', match: 'Lake Reidsville', tag: 'Lake Reidsville', town: 'Reidsville', st: 'NC', lat: 36.28014, lon: -79.66114, vid: '3w0EDlmhnrE' },
  { key: 'bunc-courthouse', ch: 'bunc', venue: 'Buncombe County Courthouse', title: 'Downtown Asheville from the courthouse', match: 'Buncombe County Courthouse', tag: 'Buncombe County Courthouse', town: 'Asheville', st: 'NC', lat: 35.60095, lon: -82.55402, vid: 'UxUU3Fc1vBw' },
  { key: 'lnyc-lake', ch: 'lnyc', venue: 'Lake Norman Yacht Club', title: 'Lake Norman', match: 'Lake Norman Yacht Club', tag: 'Lake Norman Yacht Club', town: 'Mooresville', st: 'NC', lat: 35.51845, lon: -80.91926, vid: 'O4GOdXlhYkA' },
  { key: 'sboh-beach', ch: 'sboh', venue: 'Surfside Beach Oceanfront Hotel', title: 'Surfside Beach and pier', match: 'P5654', tag: 'P5654', town: 'Surfside Beach', st: 'SC', lat: 33.60548, lon: -78.97253, vid: 'EaYwBsJERv0' },
  { key: 'mbt-arcadian', ch: 'mbt', venue: 'Arcadian', title: 'Myrtle Beach from the Arcadian', match: 'Arcadian One', tag: 'Arcadian One', town: 'Myrtle Beach', st: 'SC', lat: 33.77030, lon: -78.77389, vid: 'C3UaeQ-kD0Q' },
  { key: 'vmb-crownreef', ch: 'vmb', venue: 'Crown Reef Resort', title: 'Myrtle Beach from Crown Reef', match: 'Crown Reef', tag: 'Crown Reef', town: 'Myrtle Beach', st: 'SC', lat: 33.66147, lon: -78.91552, vid: 'yTfNMKMnK2Y' },
  { key: 'vmb-captains', ch: 'vmb', venue: 'Captain’s Quarters Resort', title: 'Myrtle Beach from Captain’s Quarters', match: 'Captain\'s Quarters', tag: 'Captain\'s Quarters', town: 'Myrtle Beach', st: 'SC', lat: 33.67805, lon: -78.89609, vid: 'GKOyGoRE0Tg' },
  { key: 'vmb-oceancreek', ch: 'vmb', venue: 'Ocean Creek Resort', title: 'White Point Swash from Ocean Creek', match: 'Ocean Creek Resort', tag: 'Ocean Creek Resort', town: 'Myrtle Beach', st: 'SC', lat: 33.79619, lon: -78.74673, vid: 'lsD46RnvUiw' },
  { key: 'vmb-seawatch', ch: 'vmb', venue: 'Sea Watch Resort', title: 'Myrtle Beach from Sea Watch', match: 'Sea Watch Resort', tag: 'Sea Watch Resort', town: 'Myrtle Beach', st: 'SC', lat: 33.77192, lon: -78.76957, vid: 'MAPDh0XDtZs' },
  { key: 'onb-sunset', ch: 'onb', venue: 'Downtown Nashville', title: 'Nashville sunset cam, northwest view', match: 'Nashville Sunset Cam', tag: 'Nashville Sunset Cam', town: 'Nashville', st: 'TN', lat: 36.16105, lon: -86.77730, vid: 'V8_ZfOSqNtA', look: 'NW' },
  { key: 'gsp-bridge', ch: 'gsp', venue: 'Gatlinburg SkyPark', title: 'Gatlinburg SkyPark', match: 'Gatlinburg Skypark Live', tag: 'Gatlinburg Skypark Live', town: 'Gatlinburg', st: 'TN', lat: 35.71205, lon: -83.51751, vid: 'EVK9iNnARh8' },
  { key: 'putn-courthouse', ch: 'putn', venue: 'Putnam County Courthouse', title: 'Putnam County Courthouse, Cookeville', match: 'Putnam County Courthouse', tag: 'Putnam County Courthouse', town: 'Cookeville', st: 'TN', lat: 36.16206, lon: -85.50014, vid: 'z8HYmP_gOhY' },
  { key: 'prow-main', ch: 'prow', venue: 'Lake Havasu', title: 'Lake Havasu, main lake', match: 'Lake Havasu Main Lake', tag: 'Lake Havasu Main Lake', town: 'Lake Havasu City', st: 'AZ', lat: 34.48390, lon: -114.32245, vid: 'kAoONk-ikAY' },
  { key: 'xins-powell', ch: 'xins', venue: 'Antelope Point Marina', title: 'Lake Powell, Antelope Point Marina', match: 'Lake Powell Marina Cam', tag: 'Lake Powell Marina Cam', town: 'Page', st: 'AZ', lat: 36.91472, lon: -111.45583, vid: 'IgpX-u9fen0' },
  { key: 'vrf-flagstaff', ch: 'vrf', venue: 'Flagstaff', title: 'Flagstaff railcam', match: 'Flagstaff, Arizona', tag: 'Flagstaff, Arizona', town: 'Flagstaff', st: 'AZ', lat: 35.19807, lon: -111.65127, vid: '7xdHH9KMSVk' },
  { key: 'benw-tucson', ch: 'benw', venue: 'Tucson', title: 'Santa Catalina Mountains from Tucson', match: 'Tucson, AZ', tag: 'Tucson, AZ', town: 'Tucson', st: 'AZ', lat: 32.22174, lon: -110.92648, vid: 'nYf3gt9BI3Q' },
  { key: 'swrc-kingman', ch: 'swrc', venue: 'Kingman', title: 'Kingman railcam', match: 'Kingman, AZ', tag: 'Kingman, AZ', town: 'Kingman', st: 'AZ', lat: 35.18854, lon: -114.05299, vid: 'h8-J3JGU7g4' },
  { key: 'srbc-river', ch: 'srbc', venue: 'Susquehanna River Basin Commission', title: 'Susquehanna River and the Rockville Bridge', match: 'Q6315', tag: 'Q6315', town: 'Harrisburg', st: 'PA', lat: 40.32537, lon: -76.89919, vid: 'DvNICOlbQ0M', look: 'NW' },
  { key: 'york-kiwanis', ch: 'york', venue: 'Kiwanis Lake', title: 'Kiwanis Lake, York', match: 'Kiwanis SmartLake', tag: 'Kiwanis SmartLake', town: 'York', st: 'PA', lat: 39.96880, lon: -76.74166, vid: '8d_fOfBa93Y' },
  { key: 'fall-water', ch: 'fall', venue: 'Fallingwater', title: 'Fallingwater', match: 'Iconic View of Fallingwater', tag: 'Iconic View of Fallingwater', town: 'Mill Run', st: 'PA', lat: 39.90626, lon: -79.46793, vid: '7ucskwkESko' },
  { key: 'vrf-horseshoe', ch: 'vrf', venue: 'Horseshoe Curve', title: 'Horseshoe Curve railcam', match: 'Horseshoe Curve', tag: 'Horseshoe Curve', town: 'Altoona', st: 'PA', lat: 40.49764, lon: -78.48417, vid: 'ssuM6NJQ2no' },
  { key: 'vrf-johnstown', ch: 'vrf', venue: 'Johnstown station', title: 'Johnstown railcam', match: 'Johnstown, Pennsylvania', tag: 'Johnstown, Pennsylvania', town: 'Johnstown', st: 'PA', lat: 40.32950, lon: -78.92159, vid: 'lUMGsNe-R9Q', look: 'W' },
  { key: 'stv-smith-inn', ch: 'stv', venue: 'Jack and Pickles', title: 'Smith Island, the Bayside Inn', match: 'The Bayside Inn', tag: 'The Bayside Inn', town: 'Smith Island', st: 'MD', lat: 37.99569, lon: -76.03327, vid: 'EQe5-5k4m8c' },
  { key: 'stv-smith-north', ch: 'stv', venue: 'Jack and Pickles', title: 'Smith Island, looking north at Goat Island', match: 'Smith Island, MD Pano Cam', tag: 'Smith Island, MD Pano Cam', town: 'Smith Island', st: 'MD', lat: 37.99569, lon: -76.03327, vid: 'KhSTl86Tl-o', look: 'N' },
  { key: 'stmc-harbor', ch: 'stmc', venue: 'Chesapeake Bay Maritime Museum', title: 'St. Michaels harbor, Chesapeake Bay Maritime Museum', match: 'Gaudreau Law Camera', tag: 'Gaudreau Law Camera', town: 'St. Michaels', st: 'MD', lat: 38.78751, lon: -76.22475, vid: 'BRqjnu385GQ' },
  { key: 'vrf-cumberland', ch: 'vrf', venue: 'Cumberland', title: 'Cumberland railcam, downtown', match: 'Cumberland, Maryland', tag: 'Cumberland, Maryland', town: 'Cumberland', st: 'MD', lat: 39.64789, lon: -78.76194, vid: 'LqPsNV_b-uc' },
  { key: 'rehp-boardwalk', ch: 'rehp', venue: 'Boardwalk Plaza Hotel', title: 'Rehoboth Beach boardwalk, Boardwalk Plaza Hotel', match: 'Rehoboth Boardwalk Plaza Hotel', tag: 'Rehoboth Boardwalk Plaza Hotel', town: 'Rehoboth Beach', st: 'DE', lat: 38.71915, lon: -75.07677, vid: 'lq15dNFXISw' },
  { key: 'irsh-lewes', ch: 'irsh', venue: 'Irish Eyes', title: 'Lewes and Rehoboth Canal, Irish Eyes', match: 'Irish Eyes in Lewes', tag: 'Irish Eyes in Lewes', town: 'Lewes', st: 'DE', lat: 38.77856, lon: -75.13967, vid: '3G10c_ege1E' },
  { key: 'pofh-harbor', ch: 'pofh', venue: 'Port of Friday Harbor', title: 'Port of Friday Harbor', match: 'Port of Friday Harbor', tag: 'Port of Friday Harbor', town: 'Friday Harbor', st: 'WA', lat: 48.53595, lon: -123.01617, vid: 'pr2p_uvmXh8' },
  { key: 'pobl-bay', ch: 'pobl', venue: 'Zuanich Point Park', title: 'Bellingham Bay, Zuanich Point Park', match: 'Bellingham Bay', tag: 'Bellingham Bay', town: 'Bellingham', st: 'WA', lat: 48.75525, lon: -122.50012, vid: '6j0aasCRk_k' },
  { key: 'pvty-bay', ch: 'pvty', venue: 'Poverty Bay', title: 'Poverty Bay, Puget Sound', match: 'Poverty Bay', tag: 'Poverty Bay', town: 'Federal Way', st: 'WA', lat: 47.34846, lon: -122.34066, vid: 'BWCcr37OFOM' },
  { key: 'msnr-midway', ch: 'msnr', venue: 'Mission Ridge', title: 'Mission Ridge, Midway Lodge south view', match: 'Midway Webcam', tag: 'Midway Webcam', town: 'Wenatchee', st: 'WA', lat: 47.29449, lon: -120.39786, vid: 'AlJPPPl1yIw', look: 'S' },
  { key: 'vchl-wenatchee', ch: 'vchl', venue: 'Residence Inn', title: 'Columbia River at Walla Walla Point', match: 'Residence Inn', tag: 'Residence Inn', town: 'Wenatchee', st: 'WA', lat: 47.44103, lon: -120.31900, vid: 'mbJoGzY3KR8' },
  { key: 'snoq-central', ch: 'snoq', venue: 'Summit at Snoqualmie', title: 'Summit Central base, Snoqualmie Pass', match: 'Summit Central - Base Area', tag: 'Summit Central - Base Area', town: 'Snoqualmie Pass', st: 'WA', lat: 47.39234, lon: -121.40011, vid: 'fXXy6_HGi0c' },
  { key: 'vrf-skykomish', ch: 'vrf', venue: 'Cascadia Inn', title: 'Skykomish railcam, Cascadia Inn', match: 'Skykomish, Washington', tag: 'Skykomish, Washington', town: 'Skykomish', st: 'WA', lat: 47.70944, lon: -121.35942, vid: 'jxvalaix3K0' },
  { key: 'shr-ritzville', ch: 'shr', venue: 'Ritzville Railroad Depot Museum', title: 'Ritzville railcam, depot museum', match: 'Ritzville Railroad Depot', tag: 'Ritzville Railroad Depot', town: 'Ritzville', st: 'WA', lat: 47.12606, lon: -118.38028, vid: 'PKziYjWf00Q' },
  { key: 'mvr-ld15', ch: 'mvr', venue: 'Locks and Dam 15', title: 'Mississippi River, Lock and Dam 15', match: 'LD 15', tag: 'LD 15', town: 'Rock Island', st: 'IL', lat: 41.50948, lon: -90.57875, vid: 'FFD2rjFhwOM' },
  { key: 'vrf-galesburg', ch: 'vrf', venue: 'Galesburg', title: 'Galesburg railcam', match: 'Galesburg, Illinois', tag: 'Galesburg, Illinois', town: 'Galesburg', st: 'IL', lat: 40.94492, lon: -90.36461, vid: 'On1MRt0NqFs' },
  { key: 'glv-murdochs', ch: 'glv', venue: 'Murdoch’s', title: 'Galveston Seawall, Murdoch’s', match: 'MURDOCHS CAM', tag: 'MURDOCHS CAM', town: 'Galveston', st: 'TX', lat: 29.29039, lon: -94.78762, vid: 'aZ0tx7eeLYU' },
  { key: 'glv-cruise', ch: 'glv', venue: 'Harbor House at Pier 21', title: 'Galveston cruise terminals', match: 'CRUISE CAM', tag: 'CRUISE CAM', town: 'Galveston', st: 'TX', lat: 29.30854, lon: -94.79300, vid: 'Mnj84qrUbXc' },
  { key: 'glv-marina', ch: 'glv', venue: 'Galveston Yacht Basin', title: 'Galveston Yacht Basin', match: 'MARINA CAM', tag: 'MARINA CAM', town: 'Galveston', st: 'TX', lat: 29.30832, lon: -94.77119, vid: 'YIkt_L2YFPY' },
  { key: 'glv-strand', ch: 'glv', venue: 'The Strand', title: 'The Strand, downtown Galveston', match: 'STRAND CAM', tag: 'STRAND CAM', town: 'Galveston', st: 'TX', lat: 29.30750, lon: -94.79331, vid: 'QIBmMEbLtKw' },
  { key: 'glv-surf', ch: 'glv', venue: 'Galveston Seawall', title: 'Galveston Seawall surf', match: 'SURF CAM', tag: 'SURF CAM', town: 'Galveston', st: 'TX', lat: 29.28860, lon: -94.78993, vid: 'r9PwbZwEFas' },
  { key: 'glv-babes', ch: 'glv', venue: 'Babe’s Beach', title: 'Babe’s Beach, Galveston', match: 'BABE\'S BEACH CAM', tag: 'BABE\'S BEACH CAM', town: 'Galveston', st: 'TX', lat: 29.26167, lon: -94.83528, vid: 'yWMBJHyKp2E' },
  { key: 'spi-courtyard', ch: 'spi', venue: 'Courtyard by Marriott', title: 'South Padre Island beach, Courtyard', match: 'Courtyard by Marriott', tag: 'Courtyard by Marriott', town: 'South Padre Island', st: 'TX', lat: 26.13695, lon: -97.17185, vid: 'dzylsC0KcOE' },
  { key: 'spi-sandrose', ch: 'spi', venue: 'Sand Rose Beach Resort', title: 'South Padre Island, north beach', match: 'Sand Rose Beach Resort', tag: 'Sand Rose Beach Resort', town: 'South Padre Island', st: 'TX', lat: 26.13795, lon: -97.17197, vid: 'kJ_EXhKsH30' },
  { key: 'spi-causeway', ch: 'spi', venue: 'Queen Isabella Memorial Causeway', title: 'Queen Isabella Causeway', match: 'Queen Isabella Memorial Causeway', tag: 'Queen Isabella Memorial Causeway', town: 'South Padre Island', st: 'TX', lat: 26.10369, lon: -97.16469, vid: 'bvL_3W7F4Fk' },
  { key: 'spi-lacopa', ch: 'spi', venue: 'La Copa Inn', title: 'South Padre Island beach, La Copa Inn', match: 'La Copa Inn', tag: 'La Copa Inn', town: 'South Padre Island', st: 'TX', lat: 26.08467, lon: -97.16396, vid: '0Y9Du5nVWWA' },
  { key: 'spsc-isla', ch: 'spsc', venue: 'Isla Blanca Beach Park', title: 'Isla Blanca Beach Park surf', match: 'South Padre Surf Cam', tag: 'South Padre Surf Cam', town: 'South Padre Island', st: 'TX', lat: 26.07174, lon: -97.16025, vid: '0FaRaPPTS8M' },
  { key: 'drio-veterans', ch: 'drio', venue: 'Veterans Boulevard', title: 'Del Rio, Veterans Boulevard', match: 'Del Rio TX', tag: 'Del Rio TX', town: 'Del Rio', st: 'TX', lat: 29.37598, lon: -100.90245, vid: 'kXve34XzLc8' },
  { key: 'vrf-quanah', ch: 'vrf', venue: 'Quanah', title: 'Quanah railcam', match: 'Quanah, Texas', tag: 'Quanah, Texas', town: 'Quanah', st: 'TX', lat: 34.29785, lon: -99.74037, vid: 'LInPY_D1Ln4' },
  { key: 'fpfc-pdn', ch: 'fpfc', venue: 'Paso del Norte Bridge', title: 'Paso del Norte International Bridge', match: 'Paso del Norte', tag: 'Paso del Norte', town: 'El Paso', st: 'TX', lat: 31.74967, lon: -106.48682, vid: '0Pg3S6s76IE' },
  { key: 'sdwc-otay', ch: 'sdwc', venue: 'Otay Lakes', title: 'Lower Otay Lake', match: 'Lake Otay', tag: 'Lake Otay', town: 'Chula Vista', st: 'CA', lat: 32.60812, lon: -116.93029, vid: 'zScdt7Z839s' },
  { key: 'sdwc-oceanside', ch: 'sdwc', venue: 'The Rooftop Bar', title: 'Oceanside beach, the Rooftop Bar', match: 'Rooftop Bar', tag: 'Rooftop Bar', town: 'Oceanside', st: 'CA', lat: 33.19357, lon: -117.38160, vid: 'cvP_F-c2Upw' },
  { key: 'sdwc-harbors', ch: 'sdwc', venue: 'Tom Ham’s Lighthouse', title: 'Harbor Island, south view', match: 'Harbor Island', tag: 'Harbor Island (S', town: 'San Diego', st: 'CA', lat: 32.72537, lon: -117.20632, vid: 'fc58f5x18-w', look: 'S' },
  { key: 'stah-airport', ch: 'stah', venue: 'Lake Tahoe Airport', title: 'Lake Tahoe Airport, south view', match: 'South Lake Tahoe Airport', tag: 'South Lake Tahoe Airport', town: 'South Lake Tahoe', st: 'CA', lat: 38.89117, lon: -119.99910, vid: 'Gq1kM9PqNg4', look: 'S' },
  { key: 'stah-johnson', ch: 'stah', venue: 'Johnson Meadow', title: 'Johnson Meadow, South Lake Tahoe', match: 'Johnson Meadow', tag: 'Johnson Meadow', town: 'South Lake Tahoe', st: 'CA', lat: 38.93324, lon: -119.98435, vid: '0m_laVpVw0k' },
  { key: 'bvmr-base', ch: 'bvmr', venue: 'Bear Valley Resort', title: 'Bear Valley base area', match: 'Bear Valley Mountain Resort Base Area', tag: 'Bear Valley Mountain Resort Base Area', town: 'Bear Valley', st: 'CA', lat: 38.46464, lon: -120.03992, vid: 'gB2fWpBXbBw' },
  { key: 'dodg-summit', ch: 'dodg', venue: 'Dodge Ridge', title: 'Dodge Ridge summit', match: 'Dodge Ridge Mountain Resort - Summit', tag: 'Dodge Ridge Mountain Resort - Summit', town: 'Pinecrest', st: 'CA', lat: 38.16479, lon: -119.97552, vid: 'RjXOWYVMqA0' },
  { key: 'mthi-borderline', ch: 'mthi', venue: 'Mountain High', title: 'Mountain High, Borderline', match: 'Mountain High Borderline', tag: 'Mountain High Borderline', town: 'Wrightwood', st: 'CA', lat: 34.36083, lon: -117.63339, vid: 'mHH2fvPGE6E' },
  { key: 'pali-base', ch: 'pali', venue: 'Palisades Tahoe', title: 'Palisades Tahoe base area', match: 'Palisades Base Area', tag: 'Palisades Base Area', town: 'Olympic Valley', st: 'CA', lat: 39.19718, lon: -120.23480, vid: 'f6utX07SR7s' },
  { key: 'pali-highcamp', ch: 'pali', venue: 'Palisades Tahoe', title: 'Palisades Tahoe, High Camp', match: 'High Camp', tag: 'High Camp', town: 'Olympic Valley', st: 'CA', lat: 39.19718, lon: -120.23480, vid: '5RjktR2YRNw' },
  { key: 'mmth-mccoy', ch: 'mmth', venue: 'McCoy Station', title: 'Mammoth Mountain, McCoy Station', match: 'McCoy Station', tag: 'McCoy Station', town: 'Mammoth Lakes', st: 'CA', lat: 37.63063, lon: -119.03263, vid: 'jFK8bVYad0M' },
  { key: 'mmth-summit', ch: 'mmth', venue: 'Mammoth Mountain', title: 'Mammoth Mountain summit', match: 'Summit', tag: 'Summit', town: 'Mammoth Lakes', st: 'CA', lat: 37.63063, lon: -119.03263, vid: 'awxz_oIlJE0' },
  { key: 'mmlc-june', ch: 'mmlc', venue: 'June Mountain', title: 'June Mountain, June Chalet', match: 'June Chalet', tag: 'June Chalet', town: 'June Lake', st: 'CA', lat: 37.73993, lon: -119.07014, vid: 'N_LHs73UJjs' },
  { key: 'trin-harbor', ch: 'trin', venue: 'Trinidad Harbor', title: 'Trinidad Harbor', match: 'Trinidad Harbor', tag: 'Trinidad Harbor', town: 'Trinidad', st: 'CA', lat: 41.05430, lon: -124.14092, vid: 'aMMm13H46eM' },
  { key: 'cohb-pier', ch: 'cohb', venue: 'Huntington Beach Pier', title: 'Huntington Beach from the pier', match: 'Huntington Beach Pier', tag: 'Huntington Beach Pier', town: 'Huntington Beach', st: 'CA', lat: 33.66030, lon: -117.99923, vid: 'mhQjsLBfOoY' },
  { key: 'ewl-carlsbad', ch: 'ewl', venue: 'Carlsbad Beach', title: 'Carlsbad beach', match: 'Carlsbad Beach', tag: 'Carlsbad Beach', town: 'Carlsbad', st: 'CA', lat: 33.15809, lon: -117.35059, vid: 'dyX57HKeckg' },
  { key: 'ewl-lajolla', ch: 'ewl', venue: 'La Jolla', title: 'La Jolla beach', match: 'La Jolla Beach', tag: 'La Jolla Beach', town: 'San Diego', st: 'CA', lat: 32.85534, lon: -117.25732, vid: 'Hs1bzxJe-oc' },
  { key: 'ewl-ob', ch: 'ewl', venue: 'Ocean Beach', title: 'Ocean Beach', match: 'Ocean Beach', tag: 'Ocean Beach', town: 'San Diego', st: 'CA', lat: 32.74587, lon: -117.24934, vid: '1SbYsth6VQY' },
  { key: 'horn-mussel', ch: 'horn', venue: 'Mussel Rock Park', title: 'Mussel Rock', match: 'Mussel Rock Park', tag: 'Mussel Rock Park', town: 'Daly City', st: 'CA', lat: 37.66688, lon: -122.49721, vid: 'vZEINdmawdc' },
  { key: 'c20-sealbeach', ch: 'c20', venue: 'Alamitos Bay entrance', title: 'Alamitos Bay entrance, Seal Beach', match: 'Seal Beach Live Cam', tag: 'Seal Beach Live Cam', town: 'Seal Beach', st: 'CA', lat: 33.74141, lon: -118.10479, vid: 'Te_PdDBTr-g' },
  { key: 'angl-ayala', ch: 'angl', venue: 'Ayala Cove', title: 'Ayala Cove, Angel Island', match: 'Ayala Cove', tag: 'Ayala Cove', town: 'Angel Island', st: 'CA', lat: 37.86771, lon: -122.43776, vid: 'OIyy1ZmRryM' },
  { key: 'strw-108', ch: 'strw', venue: 'Strawberry General Store', title: 'Highway 108 at Strawberry', match: 'Strawberry General Store', tag: 'Strawberry General Store', town: 'Strawberry', st: 'CA', lat: 38.19826, lon: -120.00936, vid: 'p-Z2z1DJ3Fw' },
  { key: 'rwyr-venice', ch: 'rwyr', venue: 'Venice Beach', title: 'Venice Beach, north boardwalk', match: 'North Boardwalk', tag: 'North Boardwalk', town: 'Los Angeles', st: 'CA', lat: 33.98897, lon: -118.47541, vid: '98jOtUeM3m8' },
  { key: 'srfv-elporto', ch: 'srfv', venue: 'El Porto', title: 'El Porto, Manhattan Beach', match: 'Manhattan Beach Cam', tag: 'Manhattan Beach Cam', town: 'Manhattan Beach', st: 'CA', lat: 33.90480, lon: -118.41957, vid: 'tBEIYdw1HeM' },
  { key: 'tp-mersea', ch: 'tp', venue: 'Mersea', title: 'San Francisco from Treasure Island', match: 'Mersea Restaurant', tag: 'Mersea Restaurant', town: 'San Francisco', st: 'CA', lat: 37.82104, lon: -122.37516, vid: 'BSWhGNXxT9A' },
  { key: 'exbs-santamonica', ch: 'exbs', venue: 'Santa Monica Pier', title: 'Santa Monica Pier', match: 'Santa Monica Beach', tag: 'Santa Monica Beach', town: 'Santa Monica', st: 'CA', lat: 34.01890, lon: -118.50647, vid: 'v97JpT3ZA0w' },
  { key: 'exbs-catalina', ch: 'exbs', venue: 'West End', title: 'Catalina Island, West End', match: 'Catalina Island West End', tag: 'Catalina Island West End', town: 'Santa Catalina Island', st: 'CA', lat: 33.47920, lon: -118.60648, vid: 'TCGyi19a6J4' },
  { key: 'exbs-pipeline', ch: 'exbs', venue: 'Banzai Pipeline', title: 'Banzai Pipeline', match: 'Banzai Pipeline', tag: 'Banzai Pipeline', town: 'Pupukea', st: 'HI', lat: 21.66078, lon: -158.05536, vid: 'Fp7l8XASb9Y' },
  { key: 'calac-farallon', ch: 'calac', venue: 'Southeast Farallon Island', title: 'Farallon Islands', tag: 'Farallon Islands', town: 'Farallon Islands', st: 'CA', lat: 37.69716, lon: -123.00307, vid: 'fHb0eB9RUgA' },
  { key: 'sdnc-davis', ch: 'sdnc', venue: 'Yolo County Airport', title: 'Yolo County Airport, SkyDance', match: 'SkyDance SkyCam', tag: 'SkyDance SkyCam', town: 'Davis', st: 'CA', lat: 38.56846, lon: -121.85578, vid: 'eNEpzjowcHs' },
  { key: 'dtla-skyline', ch: 'dtla', venue: 'East Los Angeles', title: 'Los Angeles skyline from the east', match: 'DTLA Skyline Cam', tag: 'DTLA Skyline Cam', town: 'Los Angeles', st: 'CA', lat: 34.02390, lon: -118.17202, vid: '3_RU1HjRnms' },
  { key: 'lmb-beach', ch: 'lmb', venue: 'Pacifica State Beach', title: 'Linda Mar Beach, Pacifica', match: 'Linda Mar Beach Cam', tag: 'Linda Mar Beach Cam', town: 'Pacifica', st: 'CA', lat: 37.59762, lon: -122.50335, vid: 'TDcKozRHlKs' },
  { key: 'ptz-morganhill', ch: 'ptz', venue: 'Morgan Hill', title: 'Santa Clara Valley from Morgan Hill', tag: 'Morgan Hill', town: 'Morgan Hill', st: 'CA', lat: 37.13050, lon: -121.65439, vid: 'mU0nL6JvwbM', look: '~W' },
  { key: 'rrph-norden', ch: 'rrph', venue: 'East Norden', title: 'Donner Summit railcam, East Norden', match: 'East Norden', tag: 'East Norden', town: 'Donner Summit', st: 'CA', lat: 39.31797, lon: -120.35605, vid: 'CnYi4FWPLTo' },
  { key: 'rrph-cajon', ch: 'rrph', venue: 'Cajon Pass', title: 'Cajon Pass railcam, Silverwood', match: 'Cajon Pass', tag: 'Cajon Pass', town: 'Hesperia', st: 'CA', lat: 34.34945, lon: -117.44645, vid: 'gTeDtR-ppWA', look: 'N' },
  { key: 'vrf-barstow', ch: 'vrf', venue: 'Barstow', title: 'Barstow railcam, BNSF yard', match: 'Barstow, California', tag: 'Barstow, California', town: 'Barstow', st: 'CA', lat: 34.90510, lon: -117.02646, vid: '_DUQnPjPC_8' },
  { key: 'ginn-capemay', ch: 'ginn', venue: 'Cape May Cove', title: 'Cape May Cove', match: 'Cape May Cove', tag: 'Cape May Cove', town: 'Cape May', st: 'NJ', lat: 38.98344, lon: -74.95969, vid: 'gV2Lj_a-IoQ' },
  { key: 'stv-ocnj15', ch: 'stv', venue: 'Ocean City Fishing Pier', title: 'Ocean City, NJ, toward 15th Street', match: 'Looking South towards 15th', tag: 'Looking South towards 15th', town: 'Ocean City', st: 'NJ', lat: 39.26996, lon: -74.57999, vid: 'IzB63bzWPFg', look: 'S' },
  { key: 'stv-glenwood', ch: 'stv', venue: 'Glenwood Drive', title: 'Ocean City, NJ, bay side', match: '1904 Glenwood', tag: '1904 Glenwood', town: 'Ocean City', st: 'NJ', lat: 39.27567, lon: -74.60062, vid: 'ccuD34uNZyU' },
  { key: 'stim-farley', ch: 'stim', venue: 'Farley State Marina', title: 'Atlantic City, Farley Marina', match: 'Golden Nugget Casino Pano', tag: 'Golden Nugget Casino Pano', town: 'Atlantic City', st: 'NJ', lat: 39.37998, lon: -74.42495, vid: 'a_MXl26OiLo' },
  { key: 'stim-seaisle', ch: 'stim', venue: '40th and Central', title: 'Sea Isle City flood cam', match: 'Sea Isle City Flood Cam', tag: 'Sea Isle City Flood Cam', town: 'Sea Isle City', st: 'NJ', lat: 39.15345, lon: -74.69294, vid: 'HCh8RsR1V50' },
  { key: 'prom-beach', ch: 'prom', venue: 'Promenade Beach Club', title: 'Sea Bright, Promenade Beach Club', match: 'Promenade Live Stream', tag: 'Promenade Live Stream', town: 'Sea Bright', st: 'NJ', lat: 40.36150, lon: -73.97403, vid: '4ICZWsqnuP8' },
  { key: 'sicb-patrol', ch: 'sicb', venue: 'Beach Patrol', title: 'Sea Isle City beach', match: 'Sea Isle City Beach Patrol', tag: 'Sea Isle City Beach Patrol', town: 'Sea Isle City', st: 'NJ', lat: 39.15345, lon: -74.69294, vid: 'FYOGiFH60uM' },
  { key: 'abvh-harbor', ch: 'abvh', venue: 'Highlands', title: 'New York Harbor from the Highlands', match: 'New York Harbor Live', tag: 'New York Harbor Live', town: 'Highlands', st: 'NJ', lat: 40.40372, lon: -73.99153, vid: 'xIxvTSVeHGk' },
  { key: 'ec-seasidehts', ch: 'ec', venue: 'Seaside Heights boardwalk', title: 'Seaside Heights boardwalk, north view', match: 'Seaside Heights, NJ - North View', tag: 'Seaside Heights, NJ - North View', town: 'Seaside Heights', st: 'NJ', lat: 39.94429, lon: -74.07291, vid: 'V71MwYtM6OY', look: 'N' },
  { key: 'sohv-southbeach', ch: 'sohv', venue: 'South Beach', title: 'South Beach, South Haven', match: 'Live South Beach Camera', tag: 'Live South Beach Camera', town: 'South Haven', st: 'MI', lat: 42.40309, lon: -86.27364, vid: 'G-tlKF32_p4' },
  { key: 'boatnerd-stclair', ch: 'boatnerd', venue: 'Voyageur Restaurant', title: 'St. Clair River at St. Clair', match: 'Voyageur Restaurant', tag: 'Voyageur Restaurant', town: 'St. Clair', st: 'MI', lat: 42.82224, lon: -82.48601, vid: 'yu0pKQSvYX8' },
  { key: 'boatnerd-porthuron', ch: 'boatnerd', venue: 'Great Lakes Maritime Center', title: 'St. Clair River at Port Huron', match: 'Port Huron Live Cam', tag: 'Port Huron Live Cam', town: 'Port Huron', st: 'MI', lat: 42.97086, lon: -82.42491, vid: 'SrL74LPoXF8', look: 'turns' },
  { key: 'mwn-houghton', ch: 'mwn', venue: 'Back Door Saloon', title: 'Houghton Lake', match: 'Houghton Lake, MI', tag: 'Houghton Lake, MI', town: 'Houghton Lake', st: 'MI', lat: 44.31474, lon: -84.76475, vid: 'Ss2qPBniGfM' },
  { key: 'mwn-lewiston', ch: 'mwn', venue: 'Eagle Point Real Estate', title: 'Lewiston', match: 'Lewiston, MI', tag: 'Lewiston, MI', town: 'Lewiston', st: 'MI', lat: 44.88390, lon: -84.30557, vid: 'iJMmRwg_u6Y' },
  { key: 'mwn-cadillac', ch: 'mwn', venue: 'Northern Steel Sales & Design', title: 'Cadillac', match: 'Cadillac, MI', tag: 'Cadillac, MI', town: 'Cadillac', st: 'MI', lat: 44.25195, lon: -85.40116, vid: 'jEhd_i6Ex7M' },
  { key: 'mwn-petoskey', ch: 'mwn', venue: 'Little Traverse Bay Ferry', title: 'Little Traverse Bay ferry', match: 'Petoskey, MI', tag: 'Petoskey, MI', town: 'Petoskey', st: 'MI', lat: 45.37505, lon: -84.96064, vid: 'MSgc4eKzLhk' },
  { key: 'boyn-ramshead', ch: 'boyn', venue: 'Boyne Mountain', title: 'Boyne Mountain, Ramshead', match: 'Ramshead', tag: 'Ramshead', town: 'Boyne Falls', st: 'MI', lat: 45.16109, lon: -84.92619, vid: '7ZJyX7imL1M' },
  { key: 'boyn-victor', ch: 'boyn', venue: 'Boyne Mountain', title: 'Boyne Mountain, Victor', match: 'Victor Glacier Cam', tag: 'Victor Glacier Cam', town: 'Boyne Falls', st: 'MI', lat: 45.16109, lon: -84.92619, vid: 'XWyDmTPBN6g' },
  { key: 'hlnd-lodge', ch: 'hlnd', venue: 'The Highlands', title: 'The Highlands, main lodge', match: 'Main Lodge', tag: 'Main Lodge', town: 'Harbor Springs', st: 'MI', lat: 45.47122, lon: -84.93512, vid: '1U6JaO6gr6c' },
  { key: 'chvx-bridge', ch: 'chvx', venue: 'Charlevoix Bridge', title: 'Charlevoix drawbridge', match: 'BridgeCam', tag: 'BridgeCam', town: 'Charlevoix', st: 'MI', lat: 45.31870, lon: -85.25859, vid: 'yWIHgMW2yVQ' },
  { key: 'chvx-round', ch: 'chvx', venue: 'Round Lake', title: 'Round Lake, Charlevoix', match: 'Round Lake Cam', tag: 'Round Lake Cam', town: 'Charlevoix', st: 'MI', lat: 45.31870, lon: -85.25859, vid: 'AvO984goDHQ' },
  { key: 'chvx-channel', ch: 'chvx', venue: 'Pine River Channel', title: 'Pine River Channel, Charlevoix', match: 'Channel Cam', tag: 'Channel Cam', town: 'Charlevoix', st: 'MI', lat: 45.31806, lon: -85.25840, vid: 'HeZbPbqO-6M' },
  { key: 'cove-leland', ch: 'cove', venue: 'The Cove', title: 'Fishtown, Leland', match: 'Leland Fishtown', tag: 'Leland Fishtown', town: 'Leland', st: 'MI', lat: 45.02305, lon: -85.75981, vid: 's7sY1waeOf4' },
  { key: 'ibh-bay', ch: 'ibh', venue: 'Inn at Bay Harbor', title: 'Little Traverse Bay from Bay Harbor', match: 'Inn at Bay Harbor', tag: 'Inn at Bay Harbor', town: 'Bay Harbor', st: 'MI', lat: 45.36903, lon: -85.01294, vid: 'VwTFodAY_aE' },
  { key: 'rivm-freighter', ch: 'rivm', venue: 'Riviera Motel', title: 'Mackinac Bridge freighter cam', match: 'LIVE Freighter Cam', tag: 'LIVE Freighter Cam', town: 'Mackinaw City', st: 'MI', lat: 45.78655, lon: -84.72768, vid: 'oDDBvHSIBcA', look: 'turns' },
  { key: 'rivm-bridge', ch: 'rivm', venue: 'Riviera Motel', title: 'Mackinac Bridge from Mackinaw City', match: 'Mackinac Bridge Camera', tag: 'Mackinac Bridge Camera', town: 'Mackinaw City', st: 'MI', lat: 45.78655, lon: -84.72768, vid: 'Mf_qId_7mlM' },
  { key: 'mbl-bridge', ch: 'mbl', venue: 'Mackinac Bridge', title: 'Mackinac Bridge', match: 'Mackinac Bridge Live Bridge Cam', tag: 'Mackinac Bridge Live Bridge Cam', town: 'Mackinaw City', st: 'MI', lat: 45.77770, lon: -84.72982, vid: 'PHX4uK9Dilc' },
  { key: 'ocpr-northbeach', ch: 'ocpr', venue: 'North Beach Park', title: 'Lake Michigan, North Beach Park', match: 'North Beach Park', tag: 'North Beach Park', town: 'Ferrysburg', st: 'MI', lat: 43.08101, lon: -86.25299, vid: '9DKPJMm3ug4' },
  { key: 'stl-marinecity', ch: 'stl', venue: 'Marine City', title: 'St. Clair River at Marine City', match: 'Marine City HomeTown', tag: 'Marine City HomeTown', town: 'Marine City', st: 'MI', lat: 42.71648, lon: -82.49200, vid: 'QHclJVKPLqM' },
  { key: 'stl-soo', ch: 'stl', venue: 'Soo Locks', title: 'Soo Locks', match: 'Soo Locks', tag: 'Soo Locks', town: 'Sault Ste. Marie', st: 'MI', lat: 46.50126, lon: -84.34905, vid: 'TkY4BzCikQ4' },
  { key: 'stl-algonac', ch: 'stl', venue: 'Algonac', title: 'St. Clair River at Algonac', match: 'Algonac, Michigan', tag: 'Algonac, Michigan', town: 'Algonac', st: 'MI', lat: 42.61858, lon: -82.53230, vid: 'g4mpc2I5lhc' },
  { key: 'lscg-anchor', ch: 'lscg', venue: 'Anchor Bay', title: 'Lake St. Clair at Fair Haven', match: 'Lake St\\. Clair', tag: 'Lake St. Clair', town: 'Fair Haven', st: 'MI', lat: 42.67920, lon: -82.65380, vid: 'fKnJf2X2k_Y' },
  { key: 'mskg-lake', ch: 'mskg', venue: 'North Muskegon lakefront', title: 'Muskegon Lake from North Muskegon', match: 'Muskegon Lake', tag: 'Muskegon Lake', town: 'North Muskegon', st: 'MI', lat: 43.25613, lon: -86.26756, vid: 'itIkc0INogQ' },
  { key: 'dhc-2hlaunch', ch: 'dhc', venue: 'Two Harbors boat launch', title: 'Two Harbors boat launch', match: 'Two Harbors Boat Launch', tag: 'Two Harbors Boat Launch', town: 'Two Harbors', st: 'MN', lat: 47.01411, lon: -91.67268, vid: 'sThx7mQM3Uc' },
  { key: 'dhc-2hdepot', ch: 'dhc', venue: 'Two Harbors Depot', title: 'Agate Bay from the Two Harbors depot', match: 'Two Harbors Depot', tag: 'Two Harbors Depot', town: 'Two Harbors', st: 'MN', lat: 47.01898, lon: -91.66955, vid: 'rCec9HDbFwA' },
  { key: 'dhc-bridge', ch: 'dhc', venue: 'Lake Superior Maritime Visitor Center', title: 'Aerial Lift Bridge', match: 'Bridge Cam', tag: 'Bridge Cam', town: 'Duluth', st: 'MN', lat: 46.77994, lon: -92.09348, vid: '36MiI7NltHk' },
  { key: 'dhc-lights', ch: 'dhc', venue: 'Duluth Ship Canal', title: 'Duluth ship canal lighthouses', match: 'Lighthouse Cam', tag: 'Lighthouse Cam', town: 'Duluth', st: 'MN', lat: 46.77895, lon: -92.09287, vid: 'GybnCsEkx-E' },
  { key: 'dhc-beach', ch: 'dhc', venue: 'Solglimt', title: 'Park Point beach, Solglimt', match: 'Beach Cam', tag: 'Beach Cam', town: 'Duluth', st: 'MN', lat: 46.77680, lon: -92.09135, vid: 'm2wWzo9GmwY' },
  { key: 'dhc-harborcam', ch: 'dhc', venue: 'Duluth hillside', title: 'Duluth harbor from the hillside', match: 'Duluth Harborcam', tag: 'Duluth Harborcam', town: 'Duluth', st: 'MN', lat: 46.78327, lon: -92.10658, vid: '05WivhRmKq4' },
  { key: 'dhc-hillside', ch: 'dhc', venue: 'Duluth hillside', title: 'Lake Superior and the Lift Bridge from the hillside', match: 'Duluth Hillside Cam', tag: 'Duluth Hillside Cam', town: 'Duluth', st: 'MN', lat: 46.78327, lon: -92.10658, vid: 'DzJb26edNjs' },
  { key: 'dhc-splitrock', ch: 'dhc', venue: 'Split Rock Lighthouse', title: 'Split Rock Lighthouse', match: 'Split Rock Lighthouse', tag: 'Split Rock Lighthouse', town: 'Two Harbors', st: 'MN', lat: 47.20278, lon: -91.37222, vid: '9EnmgL3fXW8' },
  { key: 'vccm-harbor', ch: 'vccm', venue: 'Grand Marais harbor', title: 'Grand Marais harbor', match: 'Grand Marais, Minnesota Harbor', tag: 'Grand Marais, Minnesota Harbor', town: 'Grand Marais', st: 'MN', lat: 47.75045, lon: -90.33427, vid: 'n0H5FkWkjjs', look: 'turns' },
  { key: 'vwm-canalpark', ch: 'vwm', venue: 'Canal Park', title: 'Canal Park, Duluth', match: 'Duluth Ship Cam', tag: 'Duluth Ship Cam', town: 'Duluth', st: 'MN', lat: 46.78281, lon: -92.09411, vid: 'H6cm5Hf-yFY' },
  { key: 'shr-newport', ch: 'shr', venue: 'Mississippi River', title: 'Mississippi River at Newport', match: 'Newport, MN', tag: 'Newport, MN', town: 'Newport', st: 'MN', lat: 44.86636, lon: -93.00049, vid: 'q7BULhEj0D4' },
  { key: 'shr-moorhead', ch: 'shr', venue: 'Moorhead Junction', title: 'Moorhead railcam', match: 'Moorhead, MN', tag: 'Moorhead, MN', town: 'Moorhead', st: 'MN', lat: 46.87386, lon: -96.76951, vid: 'A1PoDybhDQs' },
  { key: 'shr-detroitlakes', ch: 'shr', venue: 'Detroit Lakes', title: 'Detroit Lakes railcam', match: 'Detroit Lakes, MN', tag: 'Detroit Lakes, MN', town: 'Detroit Lakes', st: 'MN', lat: 46.81718, lon: -95.84533, vid: '9HsbGHDFuqM' },
  { key: 'cidl-rainy', ch: 'cidl', venue: 'Camp Idlewood', title: 'Rainy Lake, Camp Idlewood', match: 'Camp Idlewood', tag: 'Camp Idlewood', town: 'International Falls', st: 'MN', lat: 48.60871, lon: -93.29889, vid: 'RjVZXgl_PdE' },
  { key: 'vctk-central', ch: 'vctk', venue: 'Old Central School', title: 'Grand Rapids, Old Central School', match: 'Old Central School', tag: 'Old Central School', town: 'Grand Rapids', st: 'MN', lat: 47.23690, lon: -93.52849, vid: 'b7lsZ-0KiJw' },
  { key: 'gvl-gull', ch: 'gvl', venue: 'Grand View Lodge', title: 'Gull Lake, Grand View Lodge', match: 'Grand View Lodge', tag: 'Grand View Lodge', town: 'Nisswa', st: 'MN', lat: 46.49586, lon: -94.31378, vid: '5W830XD9Mmw' },
  { key: 'trp-hyland', ch: 'trp', venue: 'Hyland Hills', title: 'Minneapolis skyline from Hyland Hills', match: 'LIVE Skyline Cam', tag: 'LIVE Skyline Cam', town: 'Bloomington', st: 'MN', lat: 44.84413, lon: -93.36277, vid: 's1kj1JB6P6M' },
  { key: 'exnl-mission', ch: 'exnl', venue: 'Ninepipes Lodge', title: 'Mission Mountains from Ninepipes', match: 'Mission Mountain Range', tag: 'Mission Mountain Range', town: 'Charlo', st: 'MT', lat: 47.43777, lon: -114.09687, vid: 'wDgZkzkOP-s' },
  { key: 'shr-northplatte', ch: 'shr', venue: 'Golden Spike Tower', title: 'Bailey Yard from the Golden Spike Tower', match: 'North Platte Golden Spike Tower', tag: 'North Platte Golden Spike Tower (East', town: 'North Platte', st: 'NE', lat: 41.14236, lon: -100.82994, vid: 'Ff3q24jAnuM', look: 'E' },
  { key: 'shr-grandisland', ch: 'shr', venue: 'Grand Island', title: 'Grand Island railcam', match: 'Grand Island, NE', tag: 'Grand Island, NE', town: 'Grand Island', st: 'NE', lat: 40.93236, lon: -98.33810, vid: '4qMslMOlZE4' },
  { key: 'ec-ruidoso', ch: 'ec', venue: 'Midtown Ruidoso', title: 'Midtown Ruidoso', match: 'Ruidoso, New Mexico', tag: 'Ruidoso, New Mexico', town: 'Ruidoso', st: 'NM', lat: 33.33088, lon: -105.66752, vid: 'XoANQufSSXY' },
  { key: 'ec-roswell', ch: 'ec', venue: 'Roswell', title: 'Roswell', match: 'Roswell, New Mexico', tag: 'Roswell, New Mexico', town: 'Roswell', st: 'NM', lat: 33.39437, lon: -104.52491, vid: 'kLoFxVhRWtQ' },
  { key: 'vrf-belen', ch: 'vrf', venue: 'Belen Harvey House', title: 'Belen railcam, BNSF yard', match: 'Belen, New Mexico', tag: 'Belen, New Mexico', town: 'Belen', st: 'NM', lat: 34.66065, lon: -106.76820, vid: 'EKohXgHGCj8' },
  { key: 'velk-downtown', ch: 'velk', venue: 'Downtown Elk City', title: 'Downtown Elk City', match: 'Elk City, Oklahoma - Downtown', tag: 'Elk City, Oklahoma - Downtown', town: 'Elk City', st: 'OK', lat: 35.41199, lon: -99.40426, vid: 'pXPVFYzxe3s' },
  { key: 'velk-southeast', ch: 'velk', venue: 'Interstate 40', title: 'Elk City, southeast view', match: 'Elk City, Oklahoma - Southeast', tag: 'Elk City, Oklahoma - Southeast', town: 'Elk City', st: 'OK', lat: 35.41199, lon: -99.40426, vid: 'uYSHeOIj9zM', look: 'SE' },
  { key: 'vrf-stmarys', ch: 'vrf', venue: 'St. Marys', title: 'St. Marys railcam', match: 'Saint Marys, West Virginia', tag: 'Saint Marys, West Virginia', town: 'St. Marys', st: 'WV', lat: 39.39175, lon: -81.20512, vid: '-IqCofAp-yI' },
  { key: 'vrf-cheyenne', ch: 'vrf', venue: 'Cheyenne Depot Museum', title: 'Cheyenne railcam, west view', match: 'Cheyenne, Wyoming', tag: 'Cheyenne, Wyoming', town: 'Cheyenne', st: 'WY', lat: 41.13179, lon: -104.81474, vid: 'p9CJkmVgxp0', look: 'W' },
  { key: 'vrf-laramie', ch: 'vrf', venue: 'Laramie Depot', title: 'Laramie railcam', match: 'Laramie, Wyoming', tag: 'Laramie, Wyoming', town: 'Laramie', st: 'WY', lat: 41.30827, lon: -105.59603, vid: 'LRTTZdNTW_0' },
  { key: 'ec-sitka', ch: 'ec', venue: 'Sitka', title: 'Sitka', match: 'Sitka, Alaska', tag: 'Sitka, Alaska', town: 'Sitka', st: 'AK', lat: 57.05315, lon: -135.33089, vid: 'sF5hFDGN20Y' },
  { key: 'vrf-anchorage', ch: 'vrf', venue: 'Ship Creek', title: 'Anchorage railcam, Ship Creek', match: 'Anchorage, Alaska', tag: 'Anchorage, Alaska', town: 'Anchorage', st: 'AK', lat: 61.22506, lon: -149.86684, vid: 'WMSiw_Hyac8', look: 'N' },
  { key: 'vldz-harbor', ch: 'vldz', venue: 'Valdez harbor', title: 'Valdez harbor, Kelsey Dock', match: 'City of Valdez, Alaska', tag: 'City of Valdez, Alaska', town: 'Valdez', st: 'AK', lat: 61.13083, lon: -146.34833, vid: '6WRsoxYDOC0' },
  { key: 'alco-michcity', ch: 'alco', venue: 'Washington Park Beach', title: 'Washington Park Beach, Michigan City', match: 'BeachCam', tag: 'BeachCam', town: 'Michigan City', st: 'IN', lat: 41.72648, lon: -86.89097, vid: 'Y2VkN45kj_0' },
  { key: 'vrf-elkhart', ch: 'vrf', venue: 'Elkhart station', title: 'Elkhart railcam', match: 'Elkhart, Indiana', tag: 'Elkhart, Indiana', town: 'Elkhart', st: 'IN', lat: 41.68100, lon: -85.97102, vid: 'YR1PdWaSxgk' },
  { key: 'stl-keokuk', ch: 'stl', venue: 'Lock and Dam 19', title: 'Mississippi River, Lock and Dam 19', match: 'Mississippi River Lock 19', tag: 'Mississippi River Lock 19', town: 'Keokuk', st: 'IA', lat: 40.39222, lon: -91.37844, vid: 'GXsEbZaj0bU' },
  { key: 'shr-clinton', ch: 'shr', venue: 'Clinton County Historical Society', title: 'Mississippi River and railcam, Clinton', match: 'Clinton, IA', tag: 'Clinton, IA', town: 'Clinton', st: 'IA', lat: 41.84003, lon: -90.18562, vid: 'oIZcm3amp3A' },
  { key: 'shr-movalley', ch: 'shr', venue: 'Missouri Valley', title: 'Missouri Valley railcam', match: 'Missouri Valley, IA', tag: 'Missouri Valley, IA', town: 'Missouri Valley', st: 'IA', lat: 41.55638, lon: -95.88779, vid: 'r_3rVPwg2jg' },
  { key: 'vrf-burlington', ch: 'vrf', venue: 'Burlington station', title: 'Burlington, Iowa railcam', match: 'Burlington, Iowa', tag: 'Burlington, Iowa', town: 'Burlington', st: 'IA', lat: 40.80600, lon: -91.10230, vid: 'L_xBQqGzNzY' },
  { key: 'vrf-ftmadison', ch: 'vrf', venue: 'Kingsley Inn', title: 'Mississippi River and railcam, Fort Madison', match: 'Fort Madison, Iowa', tag: 'Fort Madison, Iowa', town: 'Fort Madison', st: 'IA', lat: 40.63004, lon: -91.30993, vid: 'L6eG4ahJc_Q' },
  { key: 'vrf-roanoke', ch: 'vrf', venue: 'Virginia Museum of Transportation', title: 'Roanoke railcam, transportation museum', match: 'Roanoke, Virginia', tag: 'Roanoke, Virginia', town: 'Roanoke', st: 'VA', lat: 37.27281, lon: -79.94593, vid: 'UhP0rMfgjJ8' },
  { key: 'irc-bridgeport', ch: 'irc', venue: 'Tennessee River bridge', title: 'Tennessee River railroad bridge', match: 'TN River Bridge', tag: 'TN River Bridge', town: 'Bridgeport', st: 'AL', lat: 34.94758, lon: -85.71442, vid: 'oSVroy5lN30' },
  { key: 'vrf-decatur', ch: 'vrf', venue: 'Decatur depot', title: 'Decatur railcam', match: 'Decatur, Alabama', tag: 'Decatur, Alabama', town: 'Decatur', st: 'AL', lat: 34.61324, lon: -86.98653, vid: '5YG01nZOygQ', look: 'W' },
  { key: 'rstm-atlanta', ch: 'rstm', venue: 'Howell Wye', title: 'Atlanta railcam, Howell Wye', match: 'Atlanta, Georgia', tag: 'Atlanta, Georgia', town: 'Atlanta', st: 'GA', lat: 33.74900, lon: -84.38798, vid: 'LemV6ybaims' },
  { key: 'vrf-waycross', ch: 'vrf', venue: 'Waycross depot', title: 'Waycross railcam', match: 'Waycross, Georgia', tag: 'Waycross, Georgia', town: 'Waycross', st: 'GA', lat: 31.20968, lon: -82.35881, vid: 'bCIIn4c5LrM' },
  { key: 'lpfa-port', ch: 'lpfa', venue: 'Port of Lorain', title: 'Lake Erie at Lorain, port', match: 'PORT LORAIN', tag: 'PORT LORAIN', town: 'Lorain', st: 'OH', lat: 41.45282, lon: -82.18237, vid: '1MVB3fgg7kg' },
  { key: 'lpfa-landing', ch: 'lpfa', venue: 'Black River Landing', title: 'Black River Landing, Lorain', match: 'BLACK RIVER LANDING', tag: 'BLACK RIVER LANDING', town: 'Lorain', st: 'OH', lat: 41.46019, lon: -82.16881, vid: 'ZZevIUr2cTk' },
  { key: 'afar-napili', ch: 'afar', venue: 'Napili Bay', title: 'Napili Bay', match: 'Napili Bay Beach', tag: 'Napili Bay Beach', town: 'Lahaina', st: 'HI', lat: 20.99385, lon: -156.66596, vid: 'EyBALr3Z2iw' },
  { key: 'ozl-kaanapali', ch: 'ozl', venue: 'Sheraton Maui', title: 'Kaanapali Beach, Sheraton Maui', match: 'Sheraton Maui', tag: 'Sheraton Maui', town: 'Lahaina', st: 'HI', lat: 20.92702, lon: -156.69341, vid: 'YXji6UQ0bwY' },
  { key: 'ozl-napilikai', ch: 'ozl', venue: 'Napili Kai Beach Resort', title: 'Napili Kai Beach Resort', match: 'Napili Kai', tag: 'Napili Kai', town: 'Lahaina', st: 'HI', lat: 20.99385, lon: -156.66596, vid: 'fwX04Gsb8W4' },
  { key: 'ozp-napilisunset', ch: 'ozp', venue: 'Napili Sunset', title: 'Napili Sunset beachfront', match: 'Napili Sunset', tag: 'Napili Sunset', town: 'Lahaina', st: 'HI', lat: 20.99385, lon: -156.66596, vid: 'iKA2o36ldeQ' },
  { key: 'ozp-kalapaki', ch: 'ozp', venue: 'Royal Sonesta Kauai', title: 'Kalapaki Beach, Kauai', match: 'Kalapaki Beach', tag: 'Kalapaki Beach', town: 'Lihue', st: 'HI', lat: 21.96203, lon: -159.35290, vid: 'YAJx8kQfpDo' },
  { key: 'ltrn-stlouis', ch: 'ltrn', venue: 'St. Louis', title: 'St. Louis railcam', match: 'LIVE Trains Railcam \\| St Louis, Missouri \\(PTZ', tag: 'LIVE Trains Railcam | St Louis, Missouri (PTZ', town: 'St. Louis', st: 'MO', lat: 38.62486, lon: -90.20372, vid: 'rgbz-vJsaGg' },
  { key: 'vrf-laplata', ch: 'vrf', venue: 'La Plata station', title: 'La Plata railcam', match: 'La Plata, Missouri', tag: 'La Plata, Missouri', town: 'La Plata', st: 'MO', lat: 40.02337, lon: -92.49158, vid: 'X-ir2KfXMX0', look: 'E' },
  { key: 'vrf-parkville', ch: 'vrf', venue: 'Parkville', title: 'Parkville railcam', match: 'Parkville, Missouri', tag: 'Parkville, Missouri', town: 'Parkville', st: 'MO', lat: 39.19500, lon: -94.68218, vid: 'nO81bQFql7M', look: 'E' },
  // v3.234.0: 366 more, each picture looked at on 30 December 2026. Positions: OpenStreetMap (Nominatim) for the venue, station or resort named; the town where no spot is published.
  { key: 'krsp-beach', ch: 'krsp', venue: 'Raspberry Island, Kodiak', title: 'Raspberry Island, Kodiak', match: 'Live Beach Webcam', tag: 'Live Beach Webcam', town: 'Kodiak', st: 'AK', lat: 58.06262, lon: -153.33792, vid: 'L1n0mYDDdmI' },
  { key: 'aubn-toomers', ch: 'aubn', venue: 'Toomer’s Corner', title: 'Toomer’s Corner', match: 'City of Auburn Toomer\'s Corner Webcam', tag: 'City of Auburn Toomer\'s Corner Webcam', town: 'Auburn', st: 'AL', lat: 32.66746, lon: -85.48929, vid: 'uWk6lWUwFjo' },
  { key: 'aufm-airport', ch: 'aufm', venue: 'Auburn University Regional Airport', title: 'Auburn University Regional Airport', match: 'Auburn University Regional Airport Air Traffic Control Tower', tag: 'Auburn University Regional Airport Air Traffic Control Tower', town: 'Auburn', st: 'AL', lat: 32.61181, lon: -85.43694, vid: 'FlopNQxA6sk' },
  { key: 'auun-samford', ch: 'auun', venue: 'Samford Lawn, Auburn University', title: 'Samford Lawn, Auburn University', match: 'Samford Lawn', tag: 'Samford Lawn', town: 'Auburn', st: 'AL', lat: 32.60476, lon: -85.48279, vid: 'u3wKvDCh3tg' },
  { key: 'ltrn-birmingham', ch: 'ltrn', venue: 'Birmingham skyline and railroad crossing', title: 'Birmingham skyline and railroad crossing', match: 'Birmingham, Alabama \\(CSX/NS Diamond', tag: 'Birmingham, Alabama (CSX/NS Diamond', town: 'Birmingham', st: 'AL', lat: 33.51231, lon: -86.80718, vid: 'KUM6HBnv_fw' },
  { key: 'tbcr-beach', ch: 'tbcr', venue: 'Gulf beach at The Beach Club', title: 'Gulf beach at The Beach Club', match: 'LIVE from The Beach Club', tag: 'LIVE from The Beach Club', town: 'Fort Morgan', st: 'AL', lat: 30.23453, lon: -87.87637, vid: 'l2em7gqBj00' },
  { key: 'wala-bankhead', ch: 'wala', venue: 'Downtown Mobile, Bankhead Tunnel', title: 'Downtown Mobile, Bankhead Tunnel', match: 'Bankhead Tunnel in Downtown Mobile, AL', tag: 'Bankhead Tunnel in Downtown Mobile, AL', town: 'Mobile', st: 'AL', lat: 30.69163, lon: -88.03566, vid: 'QkBL9SJI8iM' },
  { key: 'prnt-turquoise', ch: 'prnt', venue: 'Gulf beach at Turquoise Place', title: 'Gulf beach at Turquoise Place', match: 'Live from Turquoise Place', tag: 'Live from Turquoise Place', town: 'Orange Beach', st: 'AL', lat: 30.27155, lon: -87.57492, vid: 'pJqrjIuvGFE' },
  { key: 'wala-orangebeach', ch: 'wala', venue: 'Orange Beach and the Gulf', title: 'Orange Beach and the Gulf', match: 'Orange Beach, Alabama and the Gulf', tag: 'Orange Beach, Alabama and the Gulf', town: 'Orange Beach', st: 'AL', lat: 30.29437, lon: -87.57359, vid: '5Ijk8QsR-nw' },
  { key: 'irc-stevenson', ch: 'irc', venue: 'Stevenson Depot Museum', title: 'Stevenson Depot Museum', match: 'Stevenson, AL Depot Museum RailCam', tag: 'Stevenson, AL Depot Museum RailCam', town: 'Stevenson', st: 'AL', lat: 34.86808, lon: -85.83394, vid: 'afcrxCV3kq0' },
  { key: 'swrc-decatur', ch: 'swrc', venue: 'Decatur railcam', title: 'Decatur railcam', match: 'CPKC Heavener Sub MP 217\\.1', tag: 'CPKC Heavener Sub MP 217.1', town: 'Decatur', st: 'AR', lat: 36.33591, lon: -94.46077, vid: 'gQJzzwqyEsg' },
  { key: 'stjk-square', ch: 'stjk', venue: 'Fayetteville square', title: 'Fayetteville square', match: 'Startup Junkie Square Cam', tag: 'Startup Junkie Square Cam', town: 'Fayetteville', st: 'AR', lat: 36.06276, lon: -94.16046, vid: 'JzQrXoGDk_Y' },
  { key: 'owx-harrison', ch: 'owx', venue: 'Harrison weather camera', title: 'Harrison weather camera', match: 'Sponsored by Estes Ace Hardware', tag: 'Sponsored by Estes Ace Hardware', town: 'Harrison', st: 'AR', lat: 36.22979, lon: -93.10768, vid: 'ybYFXd87bFI' },
  { key: 'owx-jasper', ch: 'owx', venue: 'Jasper weather camera', title: 'Jasper weather camera', match: 'Jasper, AR', tag: 'Jasper, AR', town: 'Jasper', st: 'AR', lat: 36.00806, lon: -93.18690, vid: '9Hs0__6pPMM' },
  { key: 'blz-kcgs', ch: 'blz', venue: 'North-central Arkansas skycam', title: 'North-central Arkansas skycam', match: 'PJE / KCGS 88\\.1 FM', tag: 'PJE / KCGS 88.1 FM', town: 'Marshall', st: 'AR', lat: 35.90896, lon: -92.63127, vid: '-kyHlE-Gfno' },
  { key: 'blz-perryville', ch: 'blz', venue: 'Perryville weather camera', title: 'Perryville weather camera', match: 'Perryville, Arkansas', tag: 'Perryville, Arkansas', town: 'Perryville', st: 'AR', lat: 35.00482, lon: -92.80269, vid: 'c9Xy1Ww0x3g' },
  { key: 'vrf-russellville', ch: 'vrf', venue: 'Russellville railcam', title: 'Russellville railcam', match: 'Russellville, Arkansas', tag: 'Russellville, Arkansas', town: 'Russellville', st: 'AR', lat: 35.27842, lon: -93.13379, vid: 'ya36dX89dGU' },
  { key: 'vrf-texarkana', ch: 'vrf', venue: 'Texarkana railcam', title: 'Texarkana railcam', match: 'Texarkana, Arkansas', tag: 'Texarkana, Arkansas', town: 'Texarkana', st: 'AR', lat: 33.43346, lon: -93.99096, vid: '6s1KTevqrNY' },
  { key: 'azdc-desert', ch: 'azdc', venue: 'Desert at Arizona City', title: 'Desert at Arizona City', match: 'Wildlife & Weather', tag: 'Wildlife & Weather', town: 'Arizona City', st: 'AZ', lat: 32.74840, lon: -111.67591, vid: '5ht_F2PDzPs' },
  { key: 'swrc-benson', ch: 'swrc', venue: 'Benson railcam', title: 'Benson railcam', match: 'UPRR Lordsburg Sub MP 1032 - PTZ', tag: 'UPRR Lordsburg Sub MP 1032 - PTZ', town: 'Benson', st: 'AZ', lat: 31.96799, lon: -110.29433, vid: '7KCnwGgb7OM' },
  { key: 'swrc-josephcity', ch: 'swrc', venue: 'Joseph City railcam', title: 'Joseph City railcam', match: 'BNSF Gallup Sub MP 269\\.8', tag: 'BNSF Gallup Sub MP 269.8', town: 'Joseph City', st: 'AZ', lat: 34.95586, lon: -110.33400, vid: 'WOLXumVbRic' },
  { key: 'prow-bodybeach', ch: 'prow', venue: 'Body Beach, Lake Havasu', title: 'Body Beach, Lake Havasu', match: 'Real-Time Water Action', tag: 'Real-Time Water Action', town: 'Lake Havasu City', st: 'AZ', lat: 34.43585, lon: -114.28551, vid: 'IhN-3G_ASUs' },
  { key: 'swrc-tucson', ch: 'swrc', venue: 'Wilmot railcam, southeast of Tucson', title: 'Wilmot railcam, southeast of Tucson', match: 'Wilmot-Tucson, AZ', tag: 'Wilmot-Tucson, AZ', town: 'Tucson', st: 'AZ', lat: 32.10502, lon: -110.85800, vid: 'UzAxO6ZAvYE' },
  { key: 'uacs-catalinas', ch: 'uacs', venue: 'University of Arizona, Tucson', title: 'University of Arizona, Tucson', match: 'Live Tucson, AZ Webcam', tag: 'Live Tucson, AZ Webcam', town: 'Tucson', st: 'AZ', lat: 32.22288, lon: -110.97485, vid: 'XiP2ZZohPIc' },
  { key: 'vrf-tucson', ch: 'vrf', venue: 'Historic depot, Tucson', title: 'Historic depot, Tucson', match: 'Tucson, Arizona', tag: 'Tucson, Arizona', town: 'Tucson', st: 'AZ', lat: 32.22313, lon: -110.96671, vid: 'q5BQRwSh41Q' },
  { key: 'swrc-wellton', ch: 'swrc', venue: 'Wellton railcam', title: 'Wellton railcam', match: 'UPRR Gila Sub MP 780\\.9', tag: 'UPRR Gila Sub MP 780.9', town: 'Wellton', st: 'AZ', lat: 32.67282, lon: -114.14643, vid: 'KjMredj1k1g' },
  { key: 'swrc-willcox', ch: 'swrc', venue: 'Willcox railcam', title: 'Willcox railcam', match: 'UPRR Lordsburg Sub MP 1074\\.7', tag: 'UPRR Lordsburg Sub MP 1074.7', town: 'Willcox', st: 'AZ', lat: 32.25291, lon: -109.83158, vid: '-oANkOqJj8E' },
  { key: 'swrc-winslow', ch: 'swrc', venue: 'Winslow railcam', title: 'Winslow railcam', match: 'BNSF Seligman Sub MP 285\\.3 - East', tag: 'BNSF Seligman Sub MP 285.3 - East', town: 'Winslow', st: 'AZ', lat: 35.02122, lon: -110.69510, vid: 'YeWwU0McfaA' },
  { key: 'aubu-airport', ch: 'aubu', venue: 'Auburn Municipal Airport', title: 'Auburn Municipal Airport', match: 'Auburn Airport Camera', tag: 'Auburn Airport Camera', town: 'Auburn', st: 'CA', lat: 38.95412, lon: -121.08213, vid: 't0J6D3XAVh8' },
  { key: 'bbmr-summit', ch: 'bbmr', venue: 'Snow Summit slopes', title: 'Snow Summit slopes', match: 'Snow Summit Slopeside Cam', tag: 'Snow Summit Slopeside Cam', town: 'Big Bear Lake', st: 'CA', lat: 34.22826, lon: -116.89141, vid: 'SOo3NBmvJQI' },
  { key: 'swrc-colfax', ch: 'swrc', venue: 'Colfax railcam', title: 'Colfax railcam', match: 'UPRR Roseville Sub MP 141\\.9', tag: 'UPRR Roseville Sub MP 141.9', town: 'Colfax', st: 'CA', lat: 39.09934, lon: -120.95309, vid: 'Vj9EmEZMJhg' },
  { key: 'swrc-daggett', ch: 'swrc', venue: 'Daggett railcam', title: 'Daggett railcam', match: 'BNSF Needles Sub MP 737\\.8', tag: 'BNSF Needles Sub MP 737.8', town: 'Daggett', st: 'CA', lat: 34.85815, lon: -116.84304, vid: 'ECfBCFozPlM' },
  { key: 'latm-hollywood', ch: 'latm', venue: 'Hollywood', title: 'Hollywood', match: 'Hollywood 24/7', tag: 'Hollywood 24/7', town: 'Hollywood', st: 'CA', lat: 34.09800, lon: -118.32952, vid: 'YHWJd_DNgKY' },
  { key: 'swrc-indio', ch: 'swrc', venue: 'Indio railcam', title: 'Indio railcam', match: 'UPRR Yuma Sub MP 610\\.75', tag: 'UPRR Yuma Sub MP 610.75', town: 'Indio', st: 'CA', lat: 33.71928, lon: -116.21881, vid: 'Ed34e7YLqoM' },
  { key: 'faire-dtla', ch: 'faire', venue: 'Downtown Los Angeles from the 57th floor', title: 'Downtown Los Angeles from the 57th floor', match: '4K Skyline Cam, Sunsets & City Lights', tag: '4K Skyline Cam, Sunsets & City Lights', town: 'Los Angeles', st: 'CA', lat: 34.04318, lon: -118.23281, vid: '5OQkDgsIhHk' },
  { key: 'latm-malibu', ch: 'latm', venue: 'Malibu beach', title: 'Malibu beach', match: 'Malibu Beach 24/7', tag: 'Malibu Beach 24/7', town: 'Malibu', st: 'CA', lat: 34.03559, lon: -118.68942, vid: 'E0TZTmTK-Ws' },
  { key: 'swrc-marysville', ch: 'swrc', venue: 'Marysville railcam', title: 'Marysville railcam', match: 'UPRR Valley Sub MP 140\\.85', tag: 'UPRR Valley Sub MP 140.85', town: 'Marysville', st: 'CA', lat: 39.14572, lon: -121.59135, vid: 'JUf1rHtQAEc' },
  { key: 'sgut-morrobay', ch: 'sgut', venue: 'Morro Bay Yacht Club', title: 'Morro Bay Yacht Club', match: 'Morro Bay Yacht Club', tag: 'Morro Bay Yacht Club', town: 'Morro Bay', st: 'CA', lat: 35.36285, lon: -120.85257, vid: 'jpTWh9bKULw' },
  { key: 'swrc-needles', ch: 'swrc', venue: 'Needles railcam', title: 'Needles railcam', match: 'BNSF Needles Sub MP 578 - PTZ', tag: 'BNSF Needles Sub MP 578 - PTZ', town: 'Needles', st: 'CA', lat: 34.84075, lon: -114.60586, vid: 'sg3kp4pn9fU' },
  { key: 'pali-fareast', ch: 'pali', venue: 'Palisades Tahoe, top of Far East', title: 'Palisades Tahoe, top of Far East', match: 'Far East Top', tag: 'Far East Top', town: 'Olympic Valley', st: 'CA', lat: 39.19662, lon: -120.23455, vid: 'ri_zOU5hpiY' },
  { key: 'orng-plaza', ch: 'orng', venue: 'Orange plaza', title: 'Orange plaza', match: 'City of Orange Plaza Camera', tag: 'City of Orange Plaza Camera', town: 'Orange', st: 'CA', lat: 33.69023, lon: -117.80871, vid: 'AShvF9ILGkc' },
  { key: 'cham-mori', ch: 'cham', venue: 'Mori Point, Pacifica', title: 'Mori Point, Pacifica', match: 'Mori Point, Pacifica CA 4K Live', tag: 'Mori Point, Pacifica CA 4K Live', town: 'Pacifica', st: 'CA', lat: 37.61890, lon: -122.49178, vid: '0NYS-pFW2Y0' },
  { key: 'cham-pier', ch: 'cham', venue: 'Pacifica pier and beach', title: 'Pacifica pier and beach', match: 'Pacifica Pier and Beach, Pacifica CA 4k Live', tag: 'Pacifica Pier and Beach, Pacifica CA 4k Live', town: 'Pacifica', st: 'CA', lat: 37.63337, lon: -122.49696, vid: '4IxmhpXr8QI' },
  { key: 'dodg-waystation', ch: 'dodg', venue: 'Dodge Ridge, Waystation', title: 'Dodge Ridge, Waystation', match: 'Waystation Webcam', tag: 'Waystation Webcam', town: 'Pinecrest', st: 'CA', lat: 38.18953, lon: -119.95604, vid: 'DMVtrxOK-JM' },
  { key: 'swrc-redding', ch: 'swrc', venue: 'Redding railcam', title: 'Redding railcam', match: 'UPRR Valley Sub MP 257\\.7', tag: 'UPRR Valley Sub MP 257.7', town: 'Redding', st: 'CA', lat: 40.58373, lon: -122.39336, vid: 'fKakDFoyBeM' },
  { key: 'redo-pier', ch: 'redo', venue: 'Redondo Beach pier', title: 'Redondo Beach pier', match: 'City of Redondo Beach Pier', tag: 'City of Redondo Beach Pier', town: 'Redondo Beach', st: 'CA', lat: 33.83973, lon: -118.39266, vid: 'TuVOKRP7IBA' },
  { key: 'vrf-sjc', ch: 'vrf', venue: 'San Juan Capistrano depot', title: 'San Juan Capistrano depot', match: 'San Juan Capistrano', tag: 'San Juan Capistrano', town: 'San Juan Capistrano', st: 'CA', lat: 33.50155, lon: -117.66392, vid: '-g1qAvXyIyQ' },
  { key: 'swrc-slo', ch: 'swrc', venue: 'San Luis Obispo railcam', title: 'San Luis Obispo railcam', match: 'San Luis Obispo, CA', tag: 'San Luis Obispo, CA', town: 'San Luis Obispo', st: 'CA', lat: 35.27632, lon: -120.65468, vid: 'S2YHshIN0F8' },
  { key: 'swrc-stockton', ch: 'swrc', venue: 'Stockton Diamond railcam', title: 'Stockton Diamond railcam', match: 'BNSF / UP Stockton Diamond', tag: 'BNSF / UP Stockton Diamond', town: 'Stockton', st: 'CA', lat: 37.95770, lon: -121.29078, vid: 'Fbc8zmqrhn8' },
  { key: 'teha-depot', ch: 'teha', venue: 'Tehachapi Depot', title: 'Tehachapi Depot', match: 'Tehachapi Live Train Cams at the Tehachapi Depot Railroad Museum', tag: 'Tehachapi Live Train Cams at the Tehachapi Depot Railroad Museum', town: 'Tehachapi', st: 'CA', lat: 35.13242, lon: -118.44778, vid: 'Inq-RVJLb_o' },
  { key: 'rrph-truckee', ch: 'rrph', venue: 'Truckee Railroad Museum', title: 'Truckee Railroad Museum', match: 'Truckee, California / Truckee Railroad Museum Cam', tag: 'Truckee, California / Truckee Railroad Museum Cam', town: 'Truckee', st: 'CA', lat: 39.32735, lon: -120.18592, vid: 'MyJxqpNHdUM' },
  { key: 'sata-grandview', ch: 'sata', venue: 'Sierra-at-Tahoe, Grandview', title: 'Sierra-at-Tahoe, Grandview', match: 'Sierra-at-Tahoe Grandview Live Cam', tag: 'Sierra-at-Tahoe Grandview Live Cam', town: 'Twin Bridges', st: 'CA', lat: 38.81024, lon: -120.08106, vid: 'adxDs4z-y34' },
  { key: 'sata-plaza', ch: 'sata', venue: 'Sierra-at-Tahoe plaza', title: 'Sierra-at-Tahoe plaza', match: 'Sierra-at-Tahoe Plaza Live Stream', tag: 'Sierra-at-Tahoe Plaza Live Stream', town: 'Twin Bridges', st: 'CA', lat: 38.81024, lon: -120.08106, vid: '1-FFKHkaYJE' },
  { key: 'rrph-victorville', ch: 'rrph', venue: 'Victorville railcam', title: 'Victorville railcam', match: 'Victorville, California', tag: 'Victorville, California', town: 'Victorville', st: 'CA', lat: 34.53696, lon: -117.29255, vid: 'B0rP3FaVvMg' },
  { key: 'mthi-east', ch: 'mthi', venue: 'Mountain High, East summit', title: 'Mountain High, East summit', match: 'Mountain High East Summit Live', tag: 'Mountain High East Summit Live', town: 'Wrightwood', st: 'CA', lat: 34.36083, lon: -117.63339, vid: 'pyMunW9iHq4' },
  { key: 'vrf-arvada', ch: 'vrf', venue: 'Big 10 Curve, northwest of Arvada', title: 'Big 10 Curve, northwest of Arvada', match: 'Big 10 Curve at Arvada, Colorado', tag: 'Big 10 Curve at Arvada, Colorado', town: 'Arvada', st: 'CO', lat: 39.86082, lon: -105.24749, vid: 'nUdVtKcprJU' },
  { key: 'aspn-stake', ch: 'aspn', venue: 'Aspen Mountain snow stake', title: 'Aspen Mountain snow stake', match: 'Aspen Mountain Live Snow Stake', tag: 'Aspen Mountain Live Snow Stake', town: 'Aspen', st: 'CO', lat: 39.15187, lon: -106.82018, vid: 'vcc6yoSu3-U' },
  { key: 'brek-main', ch: 'brek', venue: 'Main Street, Breckenridge', title: 'Main Street, Breckenridge', match: 'Breckenridge Main Street Cam by Breckenridge Associates', tag: 'Breckenridge Main Street Cam by Breckenridge Associates', town: 'Breckenridge', st: 'CO', lat: 39.48571, lon: -106.04620, vid: 'SH63YaIWyK0' },
  { key: 'ccol-campus', ch: 'ccol', venue: 'Colorado College', title: 'Colorado College', match: 'Campus Webcam Livestream', tag: 'Campus Webcam Livestream', town: 'Colorado Springs', st: 'CO', lat: 38.84804, lon: -104.82395, vid: '3Yaho-uceGw' },
  { key: 'crcs-cs', ch: 'crcs', venue: 'Colorado Springs railcam', title: 'Colorado Springs railcam', match: 'Colorado Springs, CO', tag: 'Colorado Springs, CO', town: 'Colorado Springs', st: 'CO', lat: 38.83396, lon: -104.82535, vid: 'n3wB6JtyiEA' },
  { key: 'pikp-pikes', ch: 'pikp', venue: 'Pikes Peak and Prospect Lake', title: 'Pikes Peak and Prospect Lake', match: 'Live Colorado Springs Webcam', tag: 'Live Colorado Springs Webcam', town: 'Colorado Springs', st: 'CO', lat: 38.82509, lon: -104.79848, vid: '75K1IfdF2MM' },
  { key: 'k21-cripple', ch: 'k21', venue: 'Cripple Creek', title: 'Cripple Creek', match: 'Chamonix Cripple Creek Cam', tag: 'Chamonix Cripple Creek Cam', town: 'Cripple Creek', st: 'CO', lat: 38.74666, lon: -105.17831, vid: 'oNpNy2UPP5Q' },
  { key: 'dill-lake', ch: 'dill', venue: 'Dillon Reservoir', title: 'Dillon Reservoir', match: 'Dillon Colorado Webcam', tag: 'Dillon Colorado Webcam', town: 'Dillon', st: 'CO', lat: 39.62559, lon: -106.04328, vid: 'NeKZVw6-EGg' },
  { key: 'swrc-ftcollins', ch: 'swrc', venue: 'Fort Collins railcam', title: 'Fort Collins railcam', match: 'Fort Collins, CO', tag: 'Fort Collins, CO', town: 'Fort Collins', st: 'CO', lat: 40.58718, lon: -105.07701, vid: 'LObvUcMIqOM' },
  { key: 'ftmg-downtown', ch: 'ftmg', venue: 'Downtown Fort Morgan', title: 'Downtown Fort Morgan', match: 'Eye on Downtown Fort Morgan', tag: 'Eye on Downtown Fort Morgan', town: 'Fort Morgan', st: 'CO', lat: 40.25869, lon: -103.80149, vid: 'R3nGpwWDAHg' },
  { key: 'glnw-bridge', ch: 'glnw', venue: 'Grand Avenue Bridge, Glenwood Springs', title: 'Grand Avenue Bridge, Glenwood Springs', match: 'Grand Avenue Bridge in Glenwood Springs Live Camera', tag: 'Grand Avenue Bridge in Glenwood Springs Live Camera', town: 'Glenwood Springs', st: 'CO', lat: 39.54887, lon: -107.32459, vid: 'SNvppiU1-IM' },
  { key: 'bbar-gothic', ch: 'bbar', venue: 'Upper East River valley, Gothic', title: 'Upper East River valley, Gothic', match: 'upper East River valley, north camera', tag: 'upper East River valley, north camera', town: 'Gothic', st: 'CO', lat: 38.95915, lon: -106.99033, vid: 'gsq6eUddqTE' },
  { key: 'swrc-granby', ch: 'swrc', venue: 'Granby railcam', title: 'Granby railcam', match: 'Granby, CO', tag: 'Granby, CO', town: 'Granby', st: 'CO', lat: 40.08414, lon: -105.93566, vid: 'azr-_DtCHl4' },
  { key: 'vrf-greeley', ch: 'vrf', venue: 'Greeley railcam', title: 'Greeley railcam', match: 'Greeley, Colorado', tag: 'Greeley, Colorado', town: 'Greeley', st: 'CO', lat: 40.42331, lon: -104.70913, vid: 'DDHWS4i4eTo' },
  { key: 'jeff-us285', ch: 'jeff', venue: 'US 285 at Jefferson, South Park', title: 'US 285 at Jefferson, South Park', match: 'Jefferson, Colorado', tag: 'Jefferson, Colorado', town: 'Jefferson', st: 'CO', lat: 39.37736, lon: -105.80053, vid: 'yv35xKW_yIY' },
  { key: 'sbel-cam', ch: 'sbel', venue: 'Steamboat Springs', title: 'Steamboat Springs', match: 'SteamboatElevated\\.com', tag: 'SteamboatElevated.com', town: 'Steamboat Springs', st: 'CO', lat: 40.48480, lon: -106.83173, vid: '0GKH_DSg_v0' },
  { key: 'tell-downtown', ch: 'tell', venue: 'Downtown Telluride', title: 'Downtown Telluride', match: 'Downtown Telluride Live Camera', tag: 'Downtown Telluride Live Camera', town: 'Telluride', st: 'CO', lat: 37.93749, lon: -107.81229, vid: '8Et9fVZld7E' },
  { key: 'wprk-base', ch: 'wprk', venue: 'Winter Park Resort base', title: 'Winter Park Resort base', match: 'Base Cam @ Winter Park Resort', tag: 'Base Cam @ Winter Park Resort', town: 'Winter Park', st: 'CO', lat: 39.87161, lon: -105.78271, vid: 'vyWAzJAWv4w' },
  { key: 'wprk-stake', ch: 'wprk', venue: 'Winter Park snow stake', title: 'Winter Park snow stake', match: 'Snow Stake @ Winter Park Resort', tag: 'Snow Stake @ Winter Park Resort', town: 'Winter Park', st: 'CO', lat: 39.87161, lon: -105.78271, vid: 'yj-5Q1vBMaA' },
  { key: 'quinn-quadwest', ch: 'quinn', venue: 'Quinnipiac University, quad looking west', title: 'Quinnipiac University, quad looking west', match: 'Quinnipiac University Mount Carmel Campus Quad West', tag: 'Quinnipiac University Mount Carmel Campus Quad West', town: 'Hamden', st: 'CT', lat: 41.41819, lon: -72.89310, vid: 'ag9dxkFXUt0' },
  { key: 'tilc-cam', ch: 'tilc', venue: 'Stamford', title: 'Stamford', match: 'Stamford CT Live Cam', tag: 'Stamford CT Live Cam', town: 'Stamford', st: 'CT', lat: 41.05349, lon: -73.53868, vid: 'eeeNoor7adA' },
  { key: 'lewy-yacht', ch: 'lewy', venue: 'Lewes Yacht Club, Delaware Bay', title: 'Lewes Yacht Club, Delaware Bay', match: 'Tunnell & Raysor Camera at the Lewes Yacht Club', tag: 'Tunnell & Raysor Camera at the Lewes Yacht Club', town: 'Lewes', st: 'DE', lat: 38.78902, lon: -75.15839, vid: 'tXVF9ssb55w' },
  { key: 'bayh-milford', ch: 'bayh', venue: 'Bayhealth Sussex Campus, Milford', title: 'Bayhealth Sussex Campus, Milford', match: 'Bayhealth Sussex Campus Camera', tag: 'Bayhealth Sussex Campus Camera', town: 'Milford', st: 'DE', lat: 38.91305, lon: -75.42787, vid: '26UKfo8te2Q' },
  { key: 'viol-rail', ch: 'viol', venue: 'Viola railcam', title: 'Viola railcam', match: 'Viola Delaware, RailCam LIVE', tag: 'Viola Delaware, RailCam LIVE', town: 'Viola', st: 'DE', lat: 39.04289, lon: -75.57187, vid: 'PVS7J5lsgQc' },
  { key: 'mcam-river', ch: 'mcam', venue: 'Camp Mack, near Lake Kissimmee', title: 'Camp Mack, near Lake Kissimmee', match: 'Camp Mack River View', tag: 'Camp Mack River View', town: 'Lake Wales', st: 'FL', lat: 27.94157, lon: -81.36357, vid: '-6wauXwcqi4' },
  { key: 'tarp-downtown', ch: 'tarp', venue: 'Downtown Tarpon Springs', title: 'Downtown Tarpon Springs', match: 'Downtown Tarpon Springs', tag: 'Downtown Tarpon Springs', town: 'Tarpon Springs', st: 'FL', lat: 28.14624, lon: -82.74900, vid: '5hJAeI3dDTw' },
  { key: 'vrf-austell', ch: 'vrf', venue: 'Austell railcam', title: 'Austell railcam', match: 'Austell, Georgia', tag: 'Austell, Georgia', town: 'Austell', st: 'GA', lat: 33.81261, lon: -84.63438, vid: 'Ux0rtJXPPQ0' },
  { key: 'chrv-river', ch: 'chrv', venue: 'Chattahoochee River at the Alabama line', title: 'Chattahoochee River at the Alabama line', match: 'Chattahoochee River Cam', tag: 'Chattahoochee River Cam', town: 'Columbia', st: 'GA', lat: 33.53131, lon: -82.25640, vid: 'JYkGdolylK8' },
  { key: 'vrf-cordele', ch: 'vrf', venue: 'Cordele railcam', title: 'Cordele railcam', match: 'Cordele, Georgia, USA \\| LIVE Train Camera \\(PTZ', tag: 'Cordele, Georgia, USA | LIVE Train Camera (PTZ', town: 'Cordele', st: 'GA', lat: 31.96916, lon: -83.78272, vid: 'Sj-TMZX_4_s' },
  { key: 'swrc-cornelia', ch: 'swrc', venue: 'Cornelia railcam', title: 'Cornelia railcam', match: 'Cornelia, GA', tag: 'Cornelia, GA', town: 'Cornelia', st: 'GA', lat: 34.51149, lon: -83.52712, vid: 'QwbkUOoiTKs' },
  { key: 'vrf-dalton', ch: 'vrf', venue: 'Dalton railcam', title: 'Dalton railcam', match: 'Dalton, Georgia', tag: 'Dalton, Georgia', town: 'Dalton', st: 'GA', lat: 34.76919, lon: -84.97025, vid: 'DofPCzEUlXk' },
  { key: 'vrf-folkston', ch: 'vrf', venue: 'Folkston Funnel depot', title: 'Folkston Funnel depot', match: 'Folkston, Georgia', tag: 'Folkston, Georgia', town: 'Folkston', st: 'GA', lat: 30.83058, lon: -82.00978, vid: 'FHYqepozgiQ' },
  { key: 'vrf-jesup', ch: 'vrf', venue: 'Jesup railcam', title: 'Jesup railcam', match: 'Jesup, Georgia', tag: 'Jesup, Georgia', town: 'Jesup', st: 'GA', lat: 31.60579, lon: -81.88201, vid: 'g1GgLCfImSE' },
  { key: 'kona-kona', ch: 'kona', venue: 'Kailua-Kona', title: 'Kailua-Kona', match: 'Kailua-Kona Live Webcam', tag: 'Kailua-Kona Live Webcam', town: 'Kailua-Kona', st: 'HI', lat: 19.64194, lon: -155.99693, vid: 'zI3RHc2hTPs' },
  { key: 'cfht-west', ch: 'cfht', venue: 'Maunakea summit, looking west', title: 'Maunakea summit, looking west', match: 'MaunaKea West view & Meteor shower LIVE from CFHT, hawaii', tag: 'MaunaKea West view & Meteor shower LIVE from CFHT, hawaii', town: 'Maunakea', st: 'HI', lat: 19.82067, lon: -155.46807, vid: 'Q3UhCgsWDw8' },
  { key: 'ozp-poipu', ch: 'ozp', venue: 'Poipu Beach, Kauai', title: 'Poipu Beach, Kauai', match: 'Stunning Poipu Beach', tag: 'Stunning Poipu Beach', town: 'Poipu', st: 'HI', lat: 21.87708, lon: -159.46192, vid: 'tuj4OvU6UZI' },
  { key: 'usgs-v1', ch: 'usgs', venue: 'Kilauea crater, from the west', title: 'Kilauea crater, from the west', match: 'V1cam', tag: 'V1cam', town: 'Volcano', st: 'HI', lat: 19.40649, lon: -155.28210, vid: 'HggWKlZv9yk' },
  { key: 'usgs-v2', ch: 'usgs', venue: 'Kilauea crater, from the east', title: 'Kilauea crater, from the east', match: 'V2cam', tag: 'V2cam', town: 'Volcano', st: 'HI', lat: 19.40649, lon: -155.28210, vid: 'JH8npQ8FhjA' },
  { key: 'ozl-kealani', ch: 'ozl', venue: 'Fairmont Kea Lani, Maui', title: 'Fairmont Kea Lani, Maui', match: 'Hawaii Beach View', tag: 'Hawaii Beach View', town: 'Wailea', st: 'HI', lat: 20.67578, lon: -156.44191, vid: 'G1zgkkguCyc' },
  { key: 'shr-belleplaine', ch: 'shr', venue: 'Belle Plaine railcam', title: 'Belle Plaine railcam', match: 'Belle Plaine, IA #SteelHighway', tag: 'Belle Plaine, IA #SteelHighway', town: 'Belle Plaine', st: 'IA', lat: 41.89692, lon: -92.27732, vid: 'w6OiGEdUuY0' },
  { key: 'bett-gateway', ch: 'bett', venue: 'Gateway pedestrian bridge at I-80', title: 'Gateway pedestrian bridge at I-80', match: 'View of the Gateway Pedestrian Bridge near I-80', tag: 'View of the Gateway Pedestrian Bridge near I-80', town: 'Bettendorf', st: 'IA', lat: 41.52538, lon: -90.50986, vid: '1a_LPTTnb9U' },
  { key: 'shr-cedarfalls', ch: 'shr', venue: 'Cedar Falls Junction', title: 'Cedar Falls Junction', match: 'Cedar Falls, IA #SteelHighway', tag: 'Cedar Falls, IA #SteelHighway', town: 'Cedar Falls', st: 'IA', lat: 42.53618, lon: -92.44776, vid: 'LRSenubMCdo' },
  { key: 'swrc-councilbluffs', ch: 'swrc', venue: 'Council Bluffs railcam', title: 'Council Bluffs railcam', match: 'Council Bluffs, IA', tag: 'Council Bluffs, IA', town: 'Council Bluffs', st: 'IA', lat: 41.25884, lon: -95.85195, vid: 'QerYTIciDxU' },
  { key: 'shr-creston', ch: 'shr', venue: 'Creston railcam', title: 'Creston railcam', match: 'Creston, IA #steelhighway', tag: 'Creston, IA #steelhighway', town: 'Creston', st: 'IA', lat: 41.05859, lon: -94.36140, vid: 'thzzLfgdgSQ' },
  { key: 'dmtv-skyline', ch: 'dmtv', venue: 'Des Moines skyline', title: 'Des Moines skyline', match: 'City of Des Moines Skyline Camera', tag: 'City of Des Moines Skyline Camera', town: 'Des Moines', st: 'IA', lat: 41.58571, lon: -93.62418, vid: 'nZ0yxYtUj1o' },
  { key: 'shr-mtpleasant', ch: 'shr', venue: 'Mount Pleasant railcam', title: 'Mount Pleasant railcam', match: 'Mount Pleasant Live Railcam', tag: 'Mount Pleasant Live Railcam', town: 'Mount Pleasant', st: 'IA', lat: 40.97124, lon: -91.55067, vid: 'OUjOpBzczcQ' },
  { key: 'todm-nevada', ch: 'todm', venue: 'Nevada, Iowa railcam', title: 'Nevada, Iowa railcam', match: 'Clinton Subdivision', tag: 'Clinton Subdivision', town: 'Nevada', st: 'IA', lat: 42.02277, lon: -93.45243, vid: '3tUUgBe7Nxg' },
  { key: 'shr-ottumwa', ch: 'shr', venue: 'Ottumwa railcam', title: 'Ottumwa railcam', match: 'Live Railcam \\(BNSF\\) - Ottumwa', tag: 'Live Railcam (BNSF) - Ottumwa', town: 'Ottumwa', st: 'IA', lat: 41.01856, lon: -92.41479, vid: '_V9WuCJxeeg' },
  { key: 'pella-franklin', ch: 'pella', venue: 'Franklin Place, Pella', title: 'Franklin Place, Pella', match: 'Spirit Of Pella Franklin Place LIVE Cam', tag: 'Spirit Of Pella Franklin Place LIVE Cam', town: 'Pella', st: 'IA', lat: 41.40673, lon: -92.92169, vid: 'k1K6jgVsdRI' },
  { key: 'shr-statecenter', ch: 'shr', venue: 'State Center railcam', title: 'State Center railcam', match: 'State Center, IA', tag: 'State Center, IA', town: 'State Center', st: 'IA', lat: 42.01671, lon: -93.16369, vid: 'zQb8GRAkGOU' },
  { key: 'cdal-lake', ch: 'cdal', venue: 'Lake Coeur d’Alene', title: 'Lake Coeur d’Alene', match: 'CDA Lake Live Stream', tag: 'CDA Lake Live Stream', town: 'Coeur d’Alene', st: 'ID', lat: 47.67430, lon: -116.78115, vid: 'uHfF9sDCbVc' },
  { key: 'tam-marina', ch: 'tam', venue: 'Lake Cascade at Tamarack', title: 'Lake Cascade at Tamarack', match: 'Tamarack Marina', tag: 'Tamarack Marina', town: 'Donnelly', st: 'ID', lat: 44.67001, lon: -116.12250, vid: 'AjWJk4x5mGw' },
  { key: 'brun-summit', ch: 'brun', venue: 'Brundage Mountain summit', title: 'Brundage Mountain summit', match: 'Summit Cam', tag: 'Summit Cam', town: 'McCall', st: 'ID', lat: 45.00479, lon: -116.15536, vid: 'tb1p-VdL774' },
  { key: 'kely-top', ch: 'kely', venue: 'Kelly Canyon, top of the mountain', title: 'Kelly Canyon, top of the mountain', match: 'Top of the mountain', tag: 'Top of the mountain', town: 'Ririe', st: 'ID', lat: 43.63913, lon: -111.62165, vid: 'tHrldu8CqCs' },
  { key: 'schw-outback', ch: 'schw', venue: 'Schweitzer, Outback', title: 'Schweitzer, Outback', match: 'Schweitzer Webcam: Outback', tag: 'Schweitzer Webcam: Outback', town: 'Sandpoint', st: 'ID', lat: 48.37870, lon: -116.61308, vid: 'B6k3gfxXxLc' },
  { key: 'schw-village', ch: 'schw', venue: 'Schweitzer village', title: 'Schweitzer village', match: 'The Village', tag: 'The Village', town: 'Sandpoint', st: 'ID', lat: 48.37870, lon: -116.61308, vid: 'aanmce5KMZI' },
  { key: 'altn-river', ch: 'altn', venue: 'Mississippi River at Alton', title: 'Mississippi River at Alton', match: 'City of Alton Riverfront Live Stream', tag: 'City of Alton Riverfront Live Stream', town: 'Alton', st: 'IL', lat: 38.89086, lon: -90.18431, vid: '-oVegQdoPLk' },
  { key: 'fox2stl-belleville', ch: 'fox2stl', venue: 'Eckert’s, Belleville', title: 'Eckert’s, Belleville', match: 'Eckert\'s Belleville', tag: 'Eckert\'s Belleville', town: 'Belleville', st: 'IL', lat: 38.51358, lon: -89.98416, vid: 'AMrGYDsVWwI' },
  { key: 'lkfr-navypier', ch: 'lkfr', venue: 'Chicago lakefront and Navy Pier', title: 'Chicago lakefront and Navy Pier', match: '4K Chicago Lakefront 24/7 LIVE', tag: '4K Chicago Lakefront 24/7 LIVE', town: 'Chicago', st: 'IL', lat: 41.90298, lon: -87.62288, vid: 'zGla0pmB7rA' },
  { key: 'shr-cnw', ch: 'shr', venue: 'Chicago & North Western Power House, looking north', title: 'Chicago & North Western Power House, looking north', match: 'Power House Live Webcam \\(North', tag: 'Power House Live Webcam (North', town: 'Chicago', st: 'IL', lat: 41.88628, lon: -87.64109, vid: 'InQ0-b4DkCw' },
  { key: 'stl-midway', ch: 'stl', venue: 'Midway Airport', title: 'Midway Airport', match: 'Chicago, IL USA', tag: 'Chicago, IL USA', town: 'Chicago', st: 'IL', lat: 41.78551, lon: -87.75172, vid: '67BCsiW-1Io' },
  { key: 'shr-mendota', ch: 'shr', venue: 'Union Depot, Mendota', title: 'Union Depot, Mendota', match: 'Mendota, IL #SteelHighway', tag: 'Mendota, IL #SteelHighway', town: 'Mendota', st: 'IL', lat: 41.54972, lon: -89.11787, vid: 'f8u6iNqQ8u8' },
  { key: 'nauv-temple', ch: 'nauv', venue: 'Nauvoo, Mississippi River', title: 'Nauvoo, Mississippi River', match: 'Nauvoo Temple Live Stream', tag: 'Nauvoo Temple Live Stream', town: 'Nauvoo', st: 'IL', lat: 40.55048, lon: -91.38438, vid: 'cmn_2BnK2xM' },
  { key: 'shr-portbyron', ch: 'shr', venue: 'Port Byron, Mississippi River', title: 'Port Byron, Mississippi River', match: 'Port Byron Live Railcam', tag: 'Port Byron Live Railcam', town: 'Port Byron', st: 'IL', lat: 41.60632, lon: -90.33578, vid: 'm92kC6lH5u4' },
  { key: 'vrf-quincy', ch: 'vrf', venue: 'Quincy railcam', title: 'Quincy railcam', match: 'Quincy, Illinois', tag: 'Quincy, Illinois', town: 'Quincy', st: 'IL', lat: 39.93560, lon: -91.40987, vid: 'a__yfG4PnxY' },
  { key: 'vrf-rochelle', ch: 'vrf', venue: 'Rochelle Railroad Park', title: 'Rochelle Railroad Park', match: 'Rochelle, Illinois', tag: 'Rochelle, Illinois', town: 'Rochelle', st: 'IL', lat: 41.92037, lon: -89.07204, vid: 'LhNpn9L5ndM' },
  { key: 'tilt-rt1', ch: 'tilt', venue: 'Route 1, Tilton', title: 'Route 1, Tilton', match: 'Village of Tilton Rt1 & Ramp Road', tag: 'Village of Tilton Rt1 & Ramp Road', town: 'Tilton', st: 'IL', lat: 40.09531, lon: -87.64752, vid: 'auWahQLydIk' },
  { key: 'irm-tower', ch: 'irm', venue: 'Illinois Railway Museum', title: 'Illinois Railway Museum', match: 'Illinois Railway Museum Tower Webcam Live Stream', tag: 'Illinois Railway Museum Tower Webcam Live Stream', town: 'Union', st: 'IL', lat: 42.22675, lon: -88.52677, vid: 'HLbtd83VL3U' },
  { key: 'iwn-dyer', ch: 'iwn', venue: 'Dyer weather camera', title: 'Dyer weather camera', match: 'Dyer, IN - Weather Camera', tag: 'Dyer, IN - Weather Camera', town: 'Dyer', st: 'IN', lat: 41.49420, lon: -87.52171, vid: 'KujkE2C43BU' },
  { key: 'wnin-river', ch: 'wnin', venue: 'Ohio River at Evansville', title: 'Ohio River at Evansville', match: 'WNIN Ohio River Cam', tag: 'WNIN Ohio River Cam', town: 'Evansville', st: 'IN', lat: 37.95911, lon: -87.56789, vid: 'wXRzRnh1Zlk' },
  { key: 'iwn-franklin', ch: 'iwn', venue: 'Franklin weather camera', title: 'Franklin weather camera', match: 'Essex Solutions', tag: 'Essex Solutions', town: 'Franklin', st: 'IN', lat: 39.41490, lon: -85.05632, vid: 'KUC-JixCqyE' },
  { key: 'iwn-gary', ch: 'iwn', venue: 'Wells Street Beach, Lake Michigan', title: 'Wells Street Beach, Lake Michigan', match: 'Wells Street Beach', tag: 'Wells Street Beach', town: 'Gary', st: 'IN', lat: 41.59818, lon: -87.22315, vid: 'foVd0uAK3Fg' },
  { key: 'gosh-violett', ch: 'gosh', venue: 'Violett Cemetery, Goshen', title: 'Violett Cemetery, Goshen', match: 'Violett Cemetery', tag: 'Violett Cemetery', town: 'Goshen', st: 'IN', lat: 41.54659, lon: -85.83319, vid: 'bPunP0y_eWU' },
  { key: 'shr-griffith', ch: 'shr', venue: 'Griffith Tower railcam', title: 'Griffith Tower railcam', match: 'Griffith, IN #SteelHighway', tag: 'Griffith, IN #SteelHighway', town: 'Griffith', st: 'IN', lat: 41.53451, lon: -87.42553, vid: 'IO9TSD3USTA' },
  { key: 'indnr-goosepond', ch: 'indnr', venue: 'Goose Pond Fish & Wildlife Area', title: 'Goose Pond Fish & Wildlife Area', match: 'Goose Pond Fish & Wildlife Area Visitor\'s Center Camera', tag: 'Goose Pond Fish & Wildlife Area Visitor\'s Center Camera', town: 'Linton', st: 'IN', lat: 38.97129, lon: -87.16749, vid: 'caO25rPhMOg' },
  { key: 'nalb-river', ch: 'nalb', venue: 'Ohio River at New Albany', title: 'Ohio River at New Albany', match: 'New Albany Live Riverfront', tag: 'New Albany Live Riverfront', town: 'New Albany', st: 'IN', lat: 38.28562, lon: -85.82413, vid: 'MIViwQvW6Dg' },
  { key: 'symr-north', ch: 'symr', venue: 'Seymour, looking north', title: 'Seymour, looking north', match: 'Seymour Trains North Facing Livestream', tag: 'Seymour Trains North Facing Livestream', town: 'Seymour', st: 'IN', lat: 38.95922, lon: -85.89025, vid: '3gJCE_sdXbk' },
  { key: 'tabr-campus', ch: 'tabr', venue: 'Tabor College campus', title: 'Tabor College campus', match: 'BEC Construction Cam', tag: 'BEC Construction Cam', town: 'Hillsboro', st: 'KS', lat: 38.34565, lon: -97.19974, vid: 'j2-CuNIYF8I' },
  { key: 'vrf-wichita', ch: 'vrf', venue: 'Wichita railcam', title: 'Wichita railcam', match: 'Wichita, Kansas', tag: 'Wichita, Kansas', town: 'Wichita', st: 'KS', lat: 37.68526, lon: -97.32955, vid: 'iN7u2jKbDm0' },
  { key: 'wsut-crossland', ch: 'wsut', venue: 'Wichita State University', title: 'Wichita State University', match: 'Wichita State University', tag: 'Wichita State University', town: 'Wichita', st: 'KS', lat: 37.71934, lon: -97.28989, vid: 'tRXZ-T3nBj8' },
  { key: 'wku-dsoc', ch: 'wku', venue: 'Western Kentucky University weather camera', title: 'Western Kentucky University weather camera', match: 'Weather Camera', tag: 'Weather Camera', town: 'Bowling Green', st: 'KY', lat: 36.98453, lon: -86.45765, vid: '_PUdkBjyV2A' },
  { key: 'stgr-barkley', ch: 'stgr', venue: 'Lake Barkley marina', title: 'Lake Barkley marina', match: 'Lake Barkley Marina', tag: 'Lake Barkley Marina', town: 'Cadiz', st: 'KY', lat: 36.85001, lon: -87.93213, vid: 's9TGniEsTk4' },
  { key: 'cinp-skyline', ch: 'cinp', venue: 'Cincinnati skyline and Ohio River from Covington', title: 'Cincinnati skyline and Ohio River from Covington', match: 'Cincinnati Skyline LIVE', tag: 'Cincinnati Skyline LIVE', town: 'Covington', st: 'KY', lat: 39.07996, lon: -84.53511, vid: '-_WRIkACBzo' },
  { key: 'vrf-covington', ch: 'vrf', venue: 'Covington railcam', title: 'Covington railcam', match: 'Covington, Kentucky', tag: 'Covington, Kentucky', town: 'Covington', st: 'KY', lat: 39.08317, lon: -84.51075, vid: 'Kfnq9KUBQng' },
  { key: 'stgr-hopkinsville', ch: 'stgr', venue: 'Hopkinsville skyline', title: 'Hopkinsville skyline', match: 'Hopkinsville Skyline', tag: 'Hopkinsville Skyline', town: 'Hopkinsville', st: 'KY', lat: 36.86579, lon: -87.48941, vid: 'iRRbBcI01LY' },
  { key: 'vrf-lagrange', ch: 'vrf', venue: 'Main Street, La Grange', title: 'Main Street, La Grange', match: 'Trains in the Street at La Grange, Kentucky', tag: 'Trains in the Street at La Grange, Kentucky', town: 'La Grange', st: 'KY', lat: 38.40755, lon: -85.37882, vid: '9SLt3AT0rXk' },
  { key: 'f56-lexington', ch: 'f56', venue: 'Chevy Chase, Lexington', title: 'Chevy Chase, Lexington', match: 'Chevy Chase \\| FOX 56 News', tag: 'Chevy Chase | FOX 56 News', town: 'Lexington', st: 'KY', lat: 38.02152, lon: -84.48913, vid: 'xPkAE8iCvLw' },
  { key: 'f56-paris', ch: 'f56', venue: 'Paris weather camera', title: 'Paris weather camera', match: 'Dan Cummins Auto Group', tag: 'Dan Cummins Auto Group', town: 'Paris', st: 'KY', lat: 38.21321, lon: -84.24921, vid: 'VZYVr9GfBu0' },
  { key: 'f56-richmond', ch: 'f56', venue: 'Richmond weather camera', title: 'Richmond weather camera', match: 'Richmond, KY Live Weather Cam', tag: 'Richmond, KY Live Weather Cam', town: 'Richmond', st: 'KY', lat: 37.74786, lon: -84.29465, vid: 'OJNdrfKVcGM' },
  { key: 'f56-somerset', ch: 'f56', venue: 'Somerset weather camera', title: 'Somerset weather camera', match: 'Somerset, KY Live Weather Cam', tag: 'Somerset, KY Live Weather Cam', town: 'Somerset', st: 'KY', lat: 37.08498, lon: -84.62104, vid: 'kftWkGLh1Bw' },
  { key: 'denh-cam', ch: 'denh', venue: 'Denham Springs weather camera', title: 'Denham Springs weather camera', match: 'Denham Springs, Louisiana Weather Cam', tag: 'Denham Springs, Louisiana Weather Cam', town: 'Denham Springs', st: 'LA', lat: 30.48686, lon: -90.95621, vid: 'FGqqsseL0rE' },
  { key: 'swrc-shreveport', ch: 'swrc', venue: 'Shreveport railcam', title: 'Shreveport railcam', match: 'Shreveport, LA', tag: 'Shreveport, LA', town: 'Shreveport', st: 'LA', lat: 32.51354, lon: -93.74778, vid: '9C9UqvCLnxA' },
  { key: 'marl-city', ch: 'marl', venue: 'Downtown Marlborough', title: 'Downtown Marlborough', match: 'Marlborough, MA- LIVE STREAM', tag: 'Marlborough, MA- LIVE STREAM', town: 'Marlborough', st: 'MA', lat: 42.34707, lon: -71.54642, vid: '-xH-9TxpRY8' },
  { key: 'wfma-weather', ch: 'wfma', venue: 'Westfield weather camera', title: 'Westfield weather camera', match: 'Westfield Technical Academy Weather Cam', tag: 'Westfield Technical Academy Weather Cam', town: 'Westfield', st: 'MA', lat: 42.12447, lon: -72.76206, vid: 'L-upK-GhNdw' },
  { key: 'stl-baltimore2', ch: 'stl', venue: 'Baltimore shipping channel', title: 'Baltimore shipping channel', match: 'Baltimore, MD USA', tag: 'Baltimore, MD USA', town: 'Baltimore', st: 'MD', lat: 39.26371, lon: -76.58033, vid: 't_VfYNtprYE' },
  { key: 'nbmd-beach', ch: 'nbmd', venue: 'North Beach, Chesapeake Bay', title: 'North Beach, Chesapeake Bay', match: 'North Beach Cam', tag: 'North Beach Cam', town: 'North Beach', st: 'MD', lat: 38.70488, lon: -76.53317, vid: 'okvpMgdpLHM' },
  { key: 'sals-downtown', ch: 'sals', venue: 'Downtown Salisbury, Maryland', title: 'Downtown Salisbury, Maryland', match: 'TidalHealth Peninsula Regional Downtown Salisbury Cam', tag: 'TidalHealth Peninsula Regional Downtown Salisbury Cam', town: 'Salisbury', st: 'MD', lat: 38.36302, lon: -75.59445, vid: 'RYSbw1kVXPU' },
  { key: 'mmar-castine', ch: 'mmar', venue: 'Castine waterfront', title: 'Castine waterfront', match: 'Maine Maritime Academy Waterfront Webcam', tag: 'Maine Maritime Academy Waterfront Webcam', town: 'Castine', st: 'ME', lat: 44.38830, lon: -68.80302, vid: 'eR3fIV5jxWA' },
  { key: 'radc-alpena', ch: 'radc', venue: 'Thunder Bay marina, Alpena', title: 'Thunder Bay marina, Alpena', match: 'Thunder Bay Marina Camera', tag: 'Thunder Bay Marina Camera', town: 'Alpena', st: 'MI', lat: 45.05907, lon: -83.42853, vid: 'FGu8xYGLOGA' },
  { key: 'bang-downtown', ch: 'bang', venue: 'Downtown Bangor, Michigan', title: 'Downtown Bangor, Michigan', match: 'Downtown Live Stream', tag: 'Downtown Live Stream', town: 'Bangor', st: 'MI', lat: 42.31254, lon: -86.11308, vid: '6WZcy07GsGc' },
  { key: 'vrf-battlecreek', ch: 'vrf', venue: 'Battle Creek railcam', title: 'Battle Creek railcam', match: 'Battle Creek, Michigan', tag: 'Battle Creek, Michigan', town: 'Battle Creek', st: 'MI', lat: 42.31834, lon: -85.18767, vid: 'fTkOmPbSXBg' },
  { key: 'sagr-river', ch: 'sagr', venue: 'Saginaw River', title: 'Saginaw River', match: 'Saginaw River Cam', tag: 'Saginaw River Cam', town: 'Bay City', st: 'MI', lat: 43.59621, lon: -83.88817, vid: 'zWohYnhiBpg' },
  { key: 'chvx-ferry', ch: 'chvx', venue: 'Beaver Island ferry dock, Charlevoix', title: 'Beaver Island ferry dock, Charlevoix', match: 'FerryCam LIVE', tag: 'FerryCam LIVE', town: 'Charlevoix', st: 'MI', lat: 45.31821, lon: -85.25789, vid: 'D90I8AeLyp4' },
  { key: 'shr-charlotte', ch: 'shr', venue: 'Charlotte railcam', title: 'Charlotte railcam', match: 'Charlotte Live Railcam', tag: 'Charlotte Live Railcam', town: 'Charlotte', st: 'MI', lat: 42.56374, lon: -84.83558, vid: 'LlJjXwCHNUw' },
  { key: 'cold-corners', ch: 'cold', venue: 'Four Corners, Coldwater', title: 'Four Corners, Coldwater', match: '4 Corners Camera Downtown', tag: '4 Corners Camera Downtown', town: 'Coldwater', st: 'MI', lat: 41.94109, lon: -85.00306, vid: '1H0iTzv2jiQ' },
  { key: 'cher-glenarbor', ch: 'cher', venue: 'Glen Arbor', title: 'Glen Arbor', match: 'Cherry Republic Glen Arbor Garden Cam', tag: 'Cherry Republic Glen Arbor Garden Cam', town: 'Glen Arbor', st: 'MI', lat: 44.89630, lon: -85.98930, vid: '-P1eKWBVk7k' },
  { key: 'hcjc-steeple', ch: 'hcjc', venue: 'Harbor Springs from the steeple', title: 'Harbor Springs from the steeple', match: 'Steeple Cam LIVE View of Downtown Harbor Springs, MI', tag: 'Steeple Cam LIVE View of Downtown Harbor Springs, MI', town: 'Harbor Springs', st: 'MI', lat: 45.43168, lon: -84.99200, vid: 'u13ItW40TDw' },
  { key: 'mwn-hillsdale', ch: 'mwn', venue: 'Hillsdale weather camera', title: 'Hillsdale weather camera', match: 'Hillsdale, MI', tag: 'Hillsdale, MI', town: 'Hillsdale', st: 'MI', lat: 41.87791, lon: -84.59844, vid: 'tdEHf0oOAAE' },
  { key: 'stl-marysville', ch: 'stl', venue: 'St. Clair River at Marysville', title: 'St. Clair River at Marysville', match: 'Marysville, Michigan USA', tag: 'Marysville, Michigan USA', town: 'Marysville', st: 'MI', lat: 42.91086, lon: -82.48617, vid: 'utGfq6AkxiM' },
  { key: 'shr-owosso', ch: 'shr', venue: 'Steam Railroading Institute, Owosso', title: 'Steam Railroading Institute, Owosso', match: 'Owosso, MI #SteelHighway', tag: 'Owosso, MI #SteelHighway', town: 'Owosso', st: 'MI', lat: 42.99440, lon: -84.17027, vid: 'E9pwzeNauUk' },
  { key: 'stl-porthuron', ch: 'stl', venue: 'St. Clair River at Port Huron', title: 'St. Clair River at Port Huron', match: 'Port Huron, Michigan USA', tag: 'Port Huron, Michigan USA', town: 'Port Huron', st: 'MI', lat: 42.97609, lon: -82.43337, vid: 'AwP_Q6IGwFs' },
  { key: 'mwn-stjohns', ch: 'mwn', venue: 'St. Johns weather camera', title: 'St. Johns weather camera', match: 'St Johns, MI', tag: 'St Johns, MI', town: 'St. Johns', st: 'MI', lat: 43.00093, lon: -84.55851, vid: 'zk2x_PdlNXc' },
  { key: 'radc-westbay', ch: 'radc', venue: 'West Grand Traverse Bay', title: 'West Grand Traverse Bay', match: 'West Bay Camera', tag: 'West Bay Camera', town: 'Traverse City', st: 'MI', lat: 44.77015, lon: -85.63566, vid: 'fxxrpMphW8c' },
  { key: 'mwn-williamston', ch: 'mwn', venue: 'Williamston weather camera', title: 'Williamston weather camera', match: 'Williamston, MI', tag: 'Williamston, MI', town: 'Williamston', st: 'MI', lat: 42.68915, lon: -84.28328, vid: 'pXxaFoOIcvE' },
  { key: 'alp-bigole', ch: 'alp', venue: 'Big Ole, downtown Alexandria', title: 'Big Ole, downtown Alexandria', match: 'Big Ole Live', tag: 'Big Ole Live', town: 'Alexandria', st: 'MN', lat: 45.89105, lon: -95.37726, vid: 'Yw8CZCEOdXE' },
  { key: 'shr-barrett', ch: 'shr', venue: 'Barrett railcam', title: 'Barrett railcam', match: 'Fixed Train Cam LIVE', tag: 'Fixed Train Cam LIVE', town: 'Barrett', st: 'MN', lat: 45.91052, lon: -95.89033, vid: 'ENsZTariVY4' },
  { key: 'bemi-lake', ch: 'bemi', venue: 'Lake Bemidji', title: 'Lake Bemidji', match: 'Lake Bemidji', tag: 'Lake Bemidji', town: 'Bemidji', st: 'MN', lat: 47.50329, lon: -94.84895, vid: 'Au4Z29o0lR8' },
  { key: 'wdio-bemidji', ch: 'wdio', venue: 'Bemidji', title: 'Bemidji', match: 'BemidjiCam, Bemidji, Minnesota', tag: 'BemidjiCam, Bemidji, Minnesota', town: 'Bemidji', st: 'MN', lat: 47.47231, lon: -94.88328, vid: 'xmpArJmdeSs' },
  { key: 'shr-brainerd', ch: 'shr', venue: 'Brainerd railcam', title: 'Brainerd railcam', match: 'BNSF Brainerd Sub', tag: 'BNSF Brainerd Sub', town: 'Brainerd', st: 'MN', lat: 46.35802, lon: -94.20083, vid: 'LAnjFc4d0YY' },
  { key: 'wdio-tower', ch: 'wdio', venue: 'Duluth tower camera', title: 'Duluth tower camera', match: 'TowerCam, Duluth, Minnesota', tag: 'TowerCam, Duluth, Minnesota', town: 'Duluth', st: 'MN', lat: 46.77612, lon: -92.12496, vid: 'GSL6ltzi5vE' },
  { key: 'wdio-hibbing', ch: 'wdio', venue: 'Hibbing', title: 'Hibbing', match: 'RangeCam, Hibbing, Minnesota', tag: 'RangeCam, Hibbing, Minnesota', town: 'Hibbing', st: 'MN', lat: 47.42715, lon: -92.93769, vid: 'w1oGXuc_S_Y' },
  { key: 'shr-littlefalls', ch: 'shr', venue: 'Little Falls railcam', title: 'Little Falls railcam', match: 'Northern Transcon Railcams', tag: 'Northern Transcon Railcams', town: 'Little Falls', st: 'MN', lat: 45.97635, lon: -94.36250, vid: '0R1rkGsWaUU' },
  { key: 'prap-south', ch: 'prap', venue: 'Downtown Park Rapids', title: 'Downtown Park Rapids', match: 'Park Rapids Downtown South View', tag: 'Park Rapids Downtown South View', town: 'Park Rapids', st: 'MN', lat: 46.91846, lon: -95.05992, vid: 'C1uivrcaOG8' },
  { key: 'shr-perham', ch: 'shr', venue: 'Perham railcam', title: 'Perham railcam', match: 'Mile Post 189\\.3', tag: 'Mile Post 189.3', town: 'Perham', st: 'MN', lat: 46.59440, lon: -95.57254, vid: 'bfuxxXT2GLE' },
  { key: 'shr-stcloud', ch: 'shr', venue: 'St. Cloud railcam', title: 'St. Cloud railcam', match: 'St\\. Cloud, MN', tag: 'St. Cloud, MN', town: 'St. Cloud', st: 'MN', lat: 45.56797, lon: -94.14882, vid: 'iAUH8Cy5kVQ' },
  { key: 'vrf-stpaul', ch: 'vrf', venue: 'Union Depot, St. Paul', title: 'Union Depot, St. Paul', match: 'St\\. Paul, Minnesota', tag: 'St. Paul, Minnesota', town: 'St. Paul', st: 'MN', lat: 44.94821, lon: -93.08674, vid: 'u5dt2mHDuxQ' },
  { key: 'wtst-liftbridge', ch: 'wtst', venue: 'Stillwater Lift Bridge, St. Croix River', title: 'Stillwater Lift Bridge, St. Croix River', match: 'Stillwater, Minnesota USA', tag: 'Stillwater, Minnesota USA', town: 'Stillwater', st: 'MN', lat: 45.05674, lon: -92.80224, vid: 'OTE8imkhouM' },
  { key: 'swrc-dexter', ch: 'swrc', venue: 'Dexter railcam', title: 'Dexter railcam', match: 'UPRR Hoxie Sub MP 141\\.2', tag: 'UPRR Hoxie Sub MP 141.2', town: 'Dexter', st: 'MO', lat: 36.79372, lon: -89.95598, vid: 'e4YOLMOrEy8' },
  { key: 'shr-pacific', ch: 'shr', venue: 'Pacific railcam', title: 'Pacific railcam', match: 'BNSF Cuba Sub MP 34\\.6', tag: 'BNSF Cuba Sub MP 34.6', town: 'Pacific', st: 'MO', lat: 38.48181, lon: -90.74159, vid: 'JK1MSt_8xBg' },
  { key: 'shr-sedalia', ch: 'shr', venue: 'Sedalia railcam', title: 'Sedalia railcam', match: 'Sedalia, MO #SteelHighway', tag: 'Sedalia, MO #SteelHighway', town: 'Sedalia', st: 'MO', lat: 38.70983, lon: -93.22955, vid: '93V7K_Gr3y4' },
  { key: 'irc-corinth', ch: 'irc', venue: 'Crossroads Museum, Corinth', title: 'Crossroads Museum, Corinth', match: 'Corinth, MS Crossroads Museum RailCam', tag: 'Corinth, MS Crossroads Museum RailCam', town: 'Corinth', st: 'MS', lat: 34.93371, lon: -88.52228, vid: 's1j4VctQDMk' },
  { key: 'irc-newalbany', ch: 'irc', venue: 'New Albany railcam', title: 'New Albany railcam', match: 'BNSF Birmingham Sub', tag: 'BNSF Birmingham Sub', town: 'New Albany', st: 'MS', lat: 34.49427, lon: -89.00784, vid: '3gC5hlDyRH4' },
  { key: 'bsky-andesite', ch: 'bsky', venue: 'Andesite Mountain snow stake', title: 'Andesite Mountain snow stake', match: 'Andesite Snow Stake', tag: 'Andesite Snow Stake', town: 'Big Sky', st: 'MT', lat: 45.27351, lon: -111.39502, vid: 'usL8La5W0Fw' },
  { key: 'range-broadus', ch: 'range', venue: 'Broadus', title: 'Broadus', match: 'Range Broadus, MT', tag: 'Range Broadus, MT', town: 'Broadus', st: 'MT', lat: 45.44388, lon: -105.40749, vid: 'HbxRw7ED3dE' },
  { key: 'cook-cookecity', ch: 'cook', venue: 'Cooke City, Beartooth Highway', title: 'Cooke City, Beartooth Highway', match: 'Upper Yellowstone Snowmobile Club Webcam at Cooke City Sinclair', tag: 'Upper Yellowstone Snowmobile Club Webcam at Cooke City Sinclair', town: 'Cooke City', st: 'MT', lat: 45.02004, lon: -109.93360, vid: 'hzcsPl8MtXU' },
  { key: 'boon-ranch', ch: 'boon', venue: 'Rocky Mountain Front, Roosevelt Memorial Ranch', title: 'Rocky Mountain Front, Roosevelt Memorial Ranch', match: 'Boone and Crockett Club\'s Theodore Roosevelt Memorial Ranch', tag: 'Boone and Crockett Club\'s Theodore Roosevelt Memorial Ranch', town: 'Dupuyer', st: 'MT', lat: 48.19177, lon: -112.50053, vid: 'EVs4CG-eSto' },
  { key: 'ltrn-essex', ch: 'ltrn', venue: 'Essex, by Glacier National Park', title: 'Essex, by Glacier National Park', match: 'LIVE Trains Railcam \\| Essex, Montana', tag: 'LIVE Trains Railcam | Essex, Montana', town: 'Essex', st: 'MT', lat: 48.27525, lon: -113.61017, vid: 'AspLvGaVG-4' },
  { key: 'range-forsyth', ch: 'range', venue: 'Downtown Forsyth', title: 'Downtown Forsyth', match: 'Range Forsyth, MT Downtown', tag: 'Range Forsyth, MT Downtown', town: 'Forsyth', st: 'MT', lat: 46.26638, lon: -106.67781, vid: 'MA5BTAmKdiY' },
  { key: 'mtww-gallatin', ch: 'mtww', venue: 'Gallatin River at Karst Camp', title: 'Gallatin River at Karst Camp', match: 'Montana Whitewater', tag: 'Montana Whitewater', town: 'Gallatin Gateway', st: 'MT', lat: 45.34468, lon: -111.17331, vid: 'tbEMXuucXAU' },
  { key: 'fres-reservoir', ch: 'fres', venue: 'Fresno Reservoir', title: 'Fresno Reservoir', match: 'Fresno Cam Live Stream', tag: 'Fresno Cam Live Stream', town: 'Havre', st: 'MT', lat: 48.66056, lon: -109.98253, vid: 'mVxDTetC6is' },
  { key: 'bech-resort', ch: 'bech', venue: 'Beech Mountain Resort entrance', title: 'Beech Mountain Resort entrance', match: 'Copy', tag: 'Copy', town: 'Beech Mountain', st: 'NC', lat: 36.19144, lon: -81.87812, vid: 'nkMzeg5QbgY' },
  { key: 'silv-hamlet', ch: 'silv', venue: 'Hamlet Avenue surf, Carolina Beach', title: 'Hamlet Avenue surf, Carolina Beach', match: 'Ave\\. Surf Cam', tag: 'Ave. Surf Cam', town: 'Carolina Beach', st: 'NC', lat: 34.03331, lon: -77.90021, vid: 'cVRG4zYdUP0' },
  { key: 'twid-obx', ch: 'twid', venue: 'Outer Banks at Duck', title: 'Outer Banks at Duck', match: 'Live Outer Banks, NC Webcam from Twiddy & Company', tag: 'Live Outer Banks, NC Webcam from Twiddy & Company', town: 'Duck', st: 'NC', lat: 36.17001, lon: -75.75593, vid: 'WEhuDqlxHmM' },
  { key: 'lexr-rail', ch: 'lexr', venue: 'Lexington, North Carolina railcam', title: 'Lexington, North Carolina railcam', match: 'Lexington, NC Railcam', tag: 'Lexington, NC Railcam', town: 'Lexington', st: 'NC', lat: 35.82403, lon: -80.25338, vid: 'a0nCU_TepyE' },
  { key: 'nags-ocean', ch: 'nags', venue: 'Nags Head oceanfront', title: 'Nags Head oceanfront', match: 'LIVE 4k Nags Head Beach Cam', tag: 'LIVE 4k Nags Head Beach Cam', town: 'Nags Head', st: 'NC', lat: 35.95739, lon: -75.62406, vid: 'nqzBqUyaWiM' },
  { key: 'ncsu-poole', ch: 'ncsu', venue: 'Lonnie Poole Golf Course, toward downtown Raleigh', title: 'Lonnie Poole Golf Course, toward downtown Raleigh', match: 'Lonnie Poole Golf Course', tag: 'Lonnie Poole Golf Course', town: 'Raleigh', st: 'NC', lat: 35.75791, lon: -78.67909, vid: 'bEZByG4nP-A' },
  { key: 'tayl-taylorsville', ch: 'tayl', venue: 'Downtown Taylorsville', title: 'Downtown Taylorsville', match: 'Live Camera Downtown Taylorsville, NC', tag: 'Live Camera Downtown Taylorsville, NC', town: 'Taylorsville', st: 'NC', lat: 35.92194, lon: -81.17634, vid: 'Cwdc47FqVyE' },
  { key: 'vrf-thomasville', ch: 'vrf', venue: 'Thomasville railcam', title: 'Thomasville railcam', match: 'Thomasville, North Carolina', tag: 'Thomasville, North Carolina', town: 'Thomasville', st: 'NC', lat: 35.88318, lon: -80.08182, vid: 'JPdUQtZcuk8' },
  { key: 'unio-cane', ch: 'unio', venue: 'Cane Creek Park lake', title: 'Cane Creek Park lake', match: 'Lakeside Live Camera', tag: 'Lakeside Live Camera', town: 'Waxhaw', st: 'NC', lat: 34.83801, lon: -80.67622, vid: 'zGNFPuGS6SM' },
  { key: 'whir-wilson', ch: 'whir', venue: 'Whirligig Park, Wilson', title: 'Whirligig Park, Wilson', match: 'Wilson NC Whirligig Park', tag: 'Wilson NC Whirligig Park', town: 'Wilson', st: 'NC', lat: 35.72254, lon: -77.91279, vid: 'maJessq4rMU' },
  { key: 'wake-campus', ch: 'wake', venue: 'Wake Forest University', title: 'Wake Forest University', match: 'Wake Forest University Live View', tag: 'Wake Forest University Live View', town: 'Winston-Salem', st: 'NC', lat: 36.13389, lon: -80.27556, vid: 'a89gExUKAu4' },
  { key: 'john-north', ch: 'john', venue: 'Johnnie Mercers Pier, looking north', title: 'Johnnie Mercers Pier, looking north', match: 'Johnnie Mercers Fishing Pier North View', tag: 'Johnnie Mercers Fishing Pier North View', town: 'Wrightsville Beach', st: 'NC', lat: 34.21432, lon: -77.78857, vid: 'yQG1M1GU_pI' },
  { key: 'ndml-gf', ch: 'ndml', venue: 'North Dakota Mill, Grand Forks', title: 'North Dakota Mill, Grand Forks', match: 'North Dakota Mill', tag: 'North Dakota Mill', town: 'Grand Forks', st: 'ND', lat: 47.93903, lon: -97.05663, vid: 'JoCDauvoMmQ' },
  { key: 'rsl-cozad', ch: 'rsl', venue: 'Cozad railcam', title: 'Cozad railcam', match: 'LIVE Cozad, NE Railcam', tag: 'LIVE Cozad, NE Railcam', town: 'Cozad', st: 'NE', lat: 40.85958, lon: -99.98585, vid: 'QyIjK87c9Eo' },
  { key: 'pbt-rowe', ch: 'pbt', venue: 'Platte River at Rowe Sanctuary', title: 'Platte River at Rowe Sanctuary', match: 'Rowe Sanctuary Live Stream', tag: 'Rowe Sanctuary Live Stream', town: 'Gibbon', st: 'NE', lat: 40.66979, lon: -98.88643, vid: '3qLd2-m5dc4' },
  { key: 'eldn-hastings', ch: 'eldn', venue: 'Hastings roundabout', title: 'Hastings roundabout', match: 'Hastings, NE Roundabout Live View', tag: 'Hastings, NE Roundabout Live View', town: 'Hastings', st: 'NE', lat: 40.58613, lon: -98.38989, vid: 'dTYMFNqEtjk' },
  { key: 'vrf-kearney', ch: 'vrf', venue: 'Kearney railcam', title: 'Kearney railcam', match: 'Kearney, Nebraska', tag: 'Kearney, Nebraska', town: 'Kearney', st: 'NE', lat: 40.49062, lon: -98.94723, vid: '23tmCNeFh7A' },
  { key: 'ops-lincoln', ch: 'ops', venue: 'Lincoln weather camera', title: 'Lincoln weather camera', match: 'OPS Live! 1', tag: 'OPS Live! 1', town: 'Lincoln', st: 'NE', lat: 40.80889, lon: -96.70778, vid: 'NyubQIJxvDs' },
  { key: 'vrf-lincoln', ch: 'vrf', venue: 'Lincoln railcam', title: 'Lincoln railcam', match: 'Lincoln, Nebraska', tag: 'Lincoln, Nebraska', town: 'Lincoln', st: 'NE', lat: 40.81400, lon: -96.71110, vid: 'DhoVf4-0Zt4' },
  { key: 'pbt-mcconaughy', ch: 'pbt', venue: 'Lake McConaughy and Lake Ogallala', title: 'Lake McConaughy and Lake Ogallala', match: 'Lake McConaughy and Lake Ogallala Live Stream', tag: 'Lake McConaughy and Lake Ogallala Live Stream', town: 'Ogallala', st: 'NE', lat: 41.22440, lon: -101.67231, vid: 'VunVedweJ5E' },
  { key: 'cogr-base', ch: 'cogr', venue: 'Mount Washington from the Cog Railway base', title: 'Mount Washington from the Cog Railway base', match: 'Mount Washington Cog Railway Live Webcam', tag: 'Mount Washington Cog Railway Live Webcam', town: 'Bretton Woods', st: 'NH', lat: 44.27410, lon: -71.32386, vid: 'Bf9P31HpR7g' },
  { key: 'pats-base', ch: 'pats', venue: 'Pats Peak', title: 'Pats Peak', match: 'Pats Peak Web Cam', tag: 'Pats Peak Web Cam', town: 'Henniker', st: 'NH', lat: 43.15681, lon: -71.79449, vid: '1sZh5sKGcJg' },
  { key: 'lops-lake', ch: 'lops', venue: 'First Connecticut Lake', title: 'First Connecticut Lake', match: 'First Connecticut Lake LIVE', tag: 'First Connecticut Lake LIVE', town: 'Pittsburg', st: 'NH', lat: 45.09372, lon: -71.24797, vid: 'wNxk-XC8Z5s' },
  { key: 'margt-pier', ch: 'margt', venue: 'Margate pier, toward Atlantic City', title: 'Margate pier, toward Atlantic City', match: 'Margate Fishing Pier PTZ Cam looking Northwest towards Atlantic City', tag: 'Margate Fishing Pier PTZ Cam looking Northwest towards Atlantic City', town: 'Margate', st: 'NJ', lat: 39.33211, lon: -74.49940, vid: 'Rhuvo5nXpdI' },
  { key: 'stim-seaisle2', ch: 'stim', venue: 'Sea Isle City skyline', title: 'Sea Isle City skyline', match: 'Sea Isle City City Skyline Cam from the Spinnaker Condos', tag: 'Sea Isle City City Skyline Cam from the Spinnaker Condos', town: 'Sea Isle City', st: 'NJ', lat: 39.15484, lon: -74.68978, vid: 'wOpwdbFCw_A' },
  { key: 'swrc-gallup', ch: 'swrc', venue: 'Gallup railcam', title: 'Gallup railcam', match: 'BNSF Gallup Sub MP 157\\.5 - East', tag: 'BNSF Gallup Sub MP 157.5 - East', town: 'Gallup', st: 'NM', lat: 35.52927, lon: -108.74017, vid: 'hbmeqWdDLjk' },
  { key: 'swrc-grants', ch: 'swrc', venue: 'Grants railcam', title: 'Grants railcam', match: 'BNSF Gallup Sub MP 96\\.2', tag: 'BNSF Gallup Sub MP 96.2', town: 'Grants', st: 'NM', lat: 35.15412, lon: -107.85910, vid: 'MYfMV_WR3s4' },
  { key: 'dgat-plaza', ch: 'dgat', venue: 'Historic plaza, Las Vegas, New Mexico', title: 'Historic plaza, Las Vegas, New Mexico', match: 'The Historic Plaza Park in Las Vegas NM from the rooftop of JCNYPD check out', tag: 'The Historic Plaza Park in Las Vegas NM from the rooftop of JCNYPD check out', town: 'Las Vegas', st: 'NM', lat: 35.59277, lon: -105.22685, vid: 'ljFzPY6rmgQ' },
  { key: 'swrc-melrose', ch: 'swrc', venue: 'Melrose railcam', title: 'Melrose railcam', match: 'BNSF Clovis Sub MP 680\\.7', tag: 'BNSF Clovis Sub MP 680.7', town: 'Melrose', st: 'NM', lat: 34.42833, lon: -103.62713, vid: 'dteUSXY5zW0' },
  { key: 'ltrn-caliente', ch: 'ltrn', venue: 'Caliente depot', title: 'Caliente depot', match: 'LIVE Trains Railcam \\| Caliente, Nevada \\(PTZ', tag: 'LIVE Trains Railcam | Caliente, Nevada (PTZ', town: 'Caliente', st: 'NV', lat: 37.61226, lon: -114.51506, vid: 'RVLqQtrbCT8' },
  { key: 'carc-cam', ch: 'carc', venue: 'Carson City', title: 'Carson City', match: 'Carson City Live Webcam', tag: 'Carson City Live Webcam', town: 'Carson City', st: 'NV', lat: 39.16633, lon: -119.76704, vid: 'dA0R00HYNlY' },
  { key: 'rgnf-field', ch: 'rgnf', venue: 'Greater Nevada Field, Reno', title: 'Greater Nevada Field, Reno', match: 'Live Greater Nevada Field Camera', tag: 'Live Greater Nevada Field Camera', town: 'Reno', st: 'NV', lat: 39.52877, lon: -119.80910, vid: 'V-ERTb6JXrc' },
  { key: 'rwwp-whitewater', ch: 'rwwp', venue: 'Truckee River at Whitewater Park', title: 'Truckee River at Whitewater Park', match: 'Whitewater Park Camera', tag: 'Whitewater Park Camera', town: 'Reno', st: 'NV', lat: 39.52418, lon: -119.81648, vid: '664D0xxTqRc' },
  { key: 'rrph-sparks', ch: 'rrph', venue: 'Reno and Sparks railcam', title: 'Reno and Sparks railcam', match: 'Reno/Sparks, Nevada', tag: 'Reno/Sparks, Nevada', town: 'Sparks', st: 'NV', lat: 39.53490, lon: -119.75428, vid: 'bug6rJlw5Bk' },
  { key: 'albi-canal', ch: 'albi', venue: 'Erie Canal lift bridge, Albion', title: 'Erie Canal lift bridge, Albion', match: '24/7 Live View', tag: '24/7 Live View', town: 'Albion', st: 'NY', lat: 43.56413, lon: -76.04866, vid: 'XYYGyNQ445U' },
  { key: 'aesg-duffy', ch: 'aesg', venue: 'Duffy Square, Times Square', title: 'Duffy Square, Times Square', match: 'Duffy Square 4K View Live', tag: 'Duffy Square 4K View Live', town: 'New York', st: 'NY', lat: 40.75874, lon: -73.98518, vid: 'pv-2pVViNwc' },
  { key: 'tase-pavilion', ch: 'tase', venue: 'Old Forge', title: 'Old Forge', match: 'OLD FORGE NY NORTH STREET PAVILION', tag: 'OLD FORGE NY NORTH STREET PAVILION', town: 'Old Forge', st: 'NY', lat: 43.70790, lon: -74.96909, vid: 'f4Ma-tx708w' },
  { key: 'psmc-vic', ch: 'psmc', venue: 'Paul Smith’s marsh, Adirondacks', title: 'Paul Smith’s marsh, Adirondacks', match: 'Marsh Cam', tag: 'Marsh Cam', town: 'Paul Smiths', st: 'NY', lat: 44.43813, lon: -74.25240, vid: 'qpue1F6xGes' },
  { key: 'wroc-roof', ch: 'wroc', venue: 'Rochester rooftop camera', title: 'Rochester rooftop camera', match: 'WROC Rooftop Camera', tag: 'WROC Rooftop Camera', town: 'Rochester', st: 'NY', lat: 43.15345, lon: -77.56277, vid: 'gCenbnRznoI' },
  { key: 'utic-rail', ch: 'utic', venue: 'Union Station, Utica', title: 'Union Station, Utica', match: 'Utica, NY Railcam', tag: 'Utica, NY Railcam', town: 'Utica', st: 'NY', lat: 43.10421, lon: -75.22321, vid: 'Inps1N-cAqQ' },
  { key: 'vrf-amherst', ch: 'vrf', venue: 'Amherst railcam', title: 'Amherst railcam', match: 'LIVE Train Feed', tag: 'LIVE Train Feed', town: 'Amherst', st: 'OH', lat: 41.39782, lon: -82.22238, vid: 'jBOcskBbC5A' },
  { key: 'wdtn-beavercreek', ch: 'wdtn', venue: 'Beavercreek', title: 'Beavercreek', match: 'Beavercreek - Jeff Schmitt', tag: 'Beavercreek - Jeff Schmitt', town: 'Beavercreek', st: 'OH', lat: 39.70923, lon: -84.06327, vid: 'N93VRaFZIbw' },
  { key: 'byha-tower', ch: 'byha', venue: 'Byhalia tower camera', title: 'Byhalia tower camera', match: 'Byhalia\\.net Ohio Live Tower Camera', tag: 'Byhalia.net Ohio Live Tower Camera', town: 'Byhalia', st: 'OH', lat: 40.45367, lon: -83.45548, vid: '6EsE05EaVA4' },
  { key: 'wdtn-dayton', ch: 'wdtn', venue: 'North Dayton', title: 'North Dayton', match: 'Poe Avenue - Re', tag: 'Poe Avenue - Re', town: 'Dayton', st: 'OH', lat: 39.84368, lon: -84.18921, vid: 'bB0yzEJPQZ4' },
  { key: 'vrf-deshler', ch: 'vrf', venue: 'Deshler railcam', title: 'Deshler railcam', match: 'Deshler, Ohio, USA \\| LIVE Train Camera \\(PTZ', tag: 'Deshler, Ohio, USA | LIVE Train Camera (PTZ', town: 'Deshler', st: 'OH', lat: 41.20766, lon: -83.90564, vid: 'TjMwpB8JRw8' },
  { key: 'ely-eastfalls', ch: 'ely', venue: 'East Falls, Elyria', title: 'East Falls, Elyria', match: 'The City of Elyria East Falls', tag: 'The City of Elyria East Falls', town: 'Elyria', st: 'OH', lat: 41.37754, lon: -82.10895, vid: 'S2Ed-0niiig' },
  { key: 'vrf-fostoria', ch: 'vrf', venue: 'Iron Triangle, Fostoria', title: 'Iron Triangle, Fostoria', match: 'The Iron Triangle in Fostoria, Ohio', tag: 'The Iron Triangle in Fostoria, Ohio', town: 'Fostoria', st: 'OH', lat: 41.15305, lon: -83.40859, vid: '05MkbHUuVNM' },
  { key: 'vrf-glendale', ch: 'vrf', venue: 'Glendale railcam', title: 'Glendale railcam', match: 'Glendale, Ohio', tag: 'Glendale, Ohio', town: 'Glendale', st: 'OH', lat: 39.27220, lon: -84.45842, vid: 'vF4ZdG-_6FE' },
  { key: 'avlk-lake', ch: 'avlk', venue: 'Apple Valley Lake', title: 'Apple Valley Lake', match: 'Apple Valley Lake Ohio Live Stream Lake Cam! www\\.AVLakecam\\.com', tag: 'Apple Valley Lake Ohio Live Stream Lake Cam! www.AVLakecam.com', town: 'Howard', st: 'OH', lat: 40.43827, lon: -82.34516, vid: 'X3s2scQY_Vs' },
  { key: 'hurn-rail', ch: 'hurn', venue: 'Huron railcam', title: 'Huron railcam', match: 'LIVE Train Camera', tag: 'LIVE Train Camera', town: 'Huron', st: 'OH', lat: 41.13053, lon: -82.59183, vid: 'HVvtIkCqgbs' },
  { key: 'crow-kent', ch: 'crow', venue: 'Lake in Kent', title: 'Lake in Kent', match: 'Lake House Kitchen & Bar', tag: 'Lake House Kitchen & Bar', town: 'Kent', st: 'OH', lat: 41.15131, lon: -81.35780, vid: '1bydhcrDaoM' },
  { key: 'swrc-piqua', ch: 'swrc', venue: 'Piqua railcam', title: 'Piqua railcam', match: 'CSX Toledo Sub MP 87\\.2', tag: 'CSX Toledo Sub MP 87.2', town: 'Piqua', st: 'OH', lat: 40.14477, lon: -84.24244, vid: 'Vt9sIV-tPeQ' },
  { key: 'wdtn-springfield', ch: 'wdtn', venue: 'Springfield, Ohio', title: 'Springfield, Ohio', match: 'Springfield, Ohio', tag: 'Springfield, Ohio', town: 'Springfield', st: 'OH', lat: 39.92340, lon: -83.81014, vid: 'AG3Ence_UIE' },
  { key: 'omra-okc', ch: 'omra', venue: 'Oklahoma City railcam', title: 'Oklahoma City railcam', match: 'LIVE PTZ Railcam', tag: 'LIVE PTZ Railcam', town: 'Oklahoma City', st: 'OK', lat: 35.47299, lon: -97.51705, vid: 'jdUc9qYuFHw' },
  { key: 'wdwd-main', ch: 'wdwd', venue: 'Downtown Woodward', title: 'Downtown Woodward', match: 'Downtown Woodward, Oklahoma', tag: 'Downtown Woodward, Oklahoma', town: 'Woodward', st: 'OK', lat: 36.23137, lon: -99.17105, vid: 'bBhZoLZBmNs' },
  { key: 'mbch-sunrise', ch: 'mbch', venue: 'Mt. Bachelor, Sunrise', title: 'Mt. Bachelor, Sunrise', match: 'Mt Bachelor - Sunrise', tag: 'Mt Bachelor - Sunrise', town: 'Bend', st: 'OR', lat: 43.97937, lon: -121.68879, vid: 'qWKldmEMpbo' },
  { key: 'osuc-bend', ch: 'osuc', venue: 'OSU-Cascades campus, Bend', title: 'OSU-Cascades campus, Bend', match: 'Cascades Innovation District', tag: 'Cascades Innovation District', town: 'Bend', st: 'OR', lat: 44.04441, lon: -121.33795, vid: 'nw5bCD_ixCQ' },
  { key: 'pcw-coosbay', ch: 'pcw', venue: 'Coos Bay', title: 'Coos Bay', match: 'Ko-Kwel Casino Resort in Coos Bay, Oregon', tag: 'Ko-Kwel Casino Resort in Coos Bay, Oregon', town: 'Coos Bay', st: 'OR', lat: 43.38014, lon: -124.24042, vid: 'RxEybOmBD7o' },
  { key: 'osu-mu', ch: 'osu', venue: 'Memorial Union, Oregon State University', title: 'Memorial Union, Oregon State University', match: 'Memorial Union', tag: 'Memorial Union', town: 'Corvallis', st: 'OR', lat: 44.56498, lon: -123.27890, vid: '4vr0IHk3YGg' },
  { key: 'cgro-main', ch: 'cgro', venue: 'Main Street, Cottage Grove', title: 'Main Street, Cottage Grove', match: 'Main Street East', tag: 'Main Street East', town: 'Cottage Grove', st: 'OR', lat: 43.79741, lon: -123.04663, vid: 'MjJOcjyeOBc' },
  { key: 'pcw-dayton', ch: 'pcw', venue: 'Willamette Valley vineyards, Dayton', title: 'Willamette Valley vineyards, Dayton', match: 'Stoller Family Estate in Dayton OR', tag: 'Stoller Family Estate in Dayton OR', town: 'Dayton', st: 'OR', lat: 45.22069, lon: -123.07614, vid: 'u-Sibl3mo7Q' },
  { key: 'shr-gervais', ch: 'shr', venue: 'Gervais railcam', title: 'Gervais railcam', match: 'Gervais Live Railcam', tag: 'Gervais Live Railcam', town: 'Gervais', st: 'OR', lat: 45.10847, lon: -122.89789, vid: '_tVVj-4-Zn4' },
  { key: 'koin-hood', ch: 'koin', venue: 'Mount Hood', title: 'Mount Hood', match: 'Oregon\'s Mt\\. Hood Territory', tag: 'Oregon\'s Mt. Hood Territory', town: 'Government Camp', st: 'OR', lat: 45.30410, lon: -121.75476, vid: '-CXU5UhysBE' },
  { key: 'eoa-lagrande', ch: 'eoa', venue: 'La Grande weather camera', title: 'La Grande weather camera', match: 'EOA Weather Cam', tag: 'EOA Weather Cam', town: 'La Grande', st: 'OR', lat: 45.32461, lon: -118.08787, vid: 'WjL1LgtIhXs' },
  { key: 'koin-lincolncity', ch: 'koin', venue: 'Lincoln City beach', title: 'Lincoln City beach', match: 'Chinook Winds Casino Resort in Lincoln City, OR', tag: 'Chinook Winds Casino Resort in Lincoln City, OR', town: 'Lincoln City', st: 'OR', lat: 44.99798, lon: -124.00944, vid: 'XzT1aQ-YLeg' },
  { key: 'hmsc-yaquina', ch: 'hmsc', venue: 'Yaquina Bay, Newport', title: 'Yaquina Bay, Newport', match: 'Newport - Yaquina Bay', tag: 'Newport - Yaquina Bay', town: 'Newport', st: 'OR', lat: 44.62208, lon: -124.04446, vid: 'sRPP5b3J_VY' },
  { key: 'koin-tower', ch: 'koin', venue: 'Downtown Portland from the KOIN Tower', title: 'Downtown Portland from the KOIN Tower', match: 'Subaru of Portland\'s KOIN Tower Northeast view', tag: 'Subaru of Portland\'s KOIN Tower Northeast view', town: 'Portland', st: 'OR', lat: 45.51314, lon: -122.67773, vid: 'Ur8NnhdXfUE' },
  { key: 'rosb-nebo', ch: 'rosb', venue: 'Roseburg from Mount Nebo', title: 'Roseburg from Mount Nebo', match: 'Project Skywatch', tag: 'Project Skywatch', town: 'Roseburg', st: 'OR', lat: 43.20623, lon: -123.36424, vid: 'fWfPvcwBnec' },
  { key: 'pcw-salem', ch: 'pcw', venue: 'Salem', title: 'Salem', match: 'The Gatti Law Firm in Salem, OR', tag: 'The Gatti Law Firm in Salem, OR', town: 'Salem', st: 'OR', lat: 44.93916, lon: -123.03312, vid: '-WxnrWTPWEA' },
  { key: 'jons-viewpoint', ch: 'jons', venue: 'Mount Hood from Jonsrud Viewpoint', title: 'Mount Hood from Jonsrud Viewpoint', match: 'LIVE Jonsrud Viewpoint Camera', tag: 'LIVE Jonsrud Viewpoint Camera', town: 'Sandy', st: 'OR', lat: 45.41029, lon: -122.27353, vid: 'uO_CCmjj8Ww' },
  { key: 'koin-seaside', ch: 'koin', venue: 'Seaside beach', title: 'Seaside beach', match: 'City of Seaside', tag: 'City of Seaside', town: 'Seaside', st: 'OR', lat: 45.99325, lon: -123.92021, vid: '0gkDCyID4qg' },
  { key: 'adam-sky', ch: 'adam', venue: 'Adamstown sky camera', title: 'Adamstown sky camera', match: 'Adamstown Sky Cam', tag: 'Adamstown Sky Cam', town: 'Adamstown', st: 'PA', lat: 40.24136, lon: -76.05684, vid: 'xf1bTmXrC84' },
  { key: 'vrf-cresson', ch: 'vrf', venue: 'Cresson railcam', title: 'Cresson railcam', match: 'Cresson, Pennsylvania', tag: 'Cresson, Pennsylvania', town: 'Cresson', st: 'PA', lat: 40.45979, lon: -78.59168, vid: 'KHNgcx8AMQ0' },
  { key: 'vrf-greencastle', ch: 'vrf', venue: 'Greencastle railcam', title: 'Greencastle railcam', match: 'Greencastle, Pennsylvania', tag: 'Greencastle, Pennsylvania', town: 'Greencastle', st: 'PA', lat: 39.79037, lon: -77.72777, vid: 'Q5eSocWD-4c' },
  { key: 'lit-farm', ch: 'lit', venue: 'Lititz farm and weather camera', title: 'Lititz farm and weather camera', match: 'Lititz, PA Farm/Weather Camera', tag: 'Lititz, PA Farm/Weather Camera', town: 'Lititz', st: 'PA', lat: 40.15713, lon: -76.30716, vid: 'Y54W6eQ1YgY' },
  { key: 'lsrm-west', ch: 'lsrm', venue: 'Lake Shore Railway Museum', title: 'Lake Shore Railway Museum', match: 'West Camera', tag: 'West Camera', town: 'North East', st: 'PA', lat: 42.20980, lon: -79.83850, vid: 'DFOARJuSfwQ' },
  { key: 'neb-sunset', ch: 'neb', venue: 'North East Borough, near Lake Erie', title: 'North East Borough, near Lake Erie', match: 'North East Borough', tag: 'North East Borough', town: 'North East', st: 'PA', lat: 42.21504, lon: -79.83584, vid: 'Hg56IYpaF2A' },
  { key: 'stim-rittenhouse', ch: 'stim', venue: 'Rittenhouse Square', title: 'Rittenhouse Square', match: 'Rittenhouse Square Philadelphia PA Pano Cam looking South', tag: 'Rittenhouse Square Philadelphia PA Pano Cam looking South', town: 'Philadelphia', st: 'PA', lat: 39.94947, lon: -75.17189, vid: '1MiCfyIk7hQ' },
  { key: 'irc-phoenixville', ch: 'irc', venue: 'Phoenixville railcam', title: 'Phoenixville railcam', match: 'Phoenixville, PA NS Harrisburg Line', tag: 'Phoenixville, PA NS Harrisburg Line', town: 'Phoenixville', st: 'PA', lat: 40.13388, lon: -75.51728, vid: 'F1lNwIEAXJU' },
  { key: 'palm-cam', ch: 'palm', venue: 'Palmas del Mar weather camera', title: 'Palmas del Mar weather camera', match: 'Palmas Weather Cam', tag: 'Palmas Weather Cam', town: 'Humacao', st: 'PR', lat: 18.08499, lon: -65.80341, vid: 'KvC4XEElK8k' },
  { key: 'i26c-exit101', ch: 'i26c', venue: 'I-26 at exit 101, Columbia', title: 'I-26 at exit 101, Columbia', match: 'Columbia, SC \\| Exit 101', tag: 'Columbia, SC | Exit 101', town: 'Columbia', st: 'SC', lat: 34.12432, lon: -81.23732, vid: 'VIsEnUtsqZg' },
  { key: 'ltrn-moncks', ch: 'ltrn', venue: 'Moncks Corner railcam', title: 'Moncks Corner railcam', match: 'Moncks Corner, SC', tag: 'Moncks Corner, SC', town: 'Moncks Corner', st: 'SC', lat: 33.19600, lon: -80.01314, vid: 'Z95XWJpTW68' },
  { key: 'spjc-center', ch: 'spjc', venue: 'Downtown Spartanburg', title: 'Downtown Spartanburg', match: 'Spartanburg Joint Government Center', tag: 'Spartanburg Joint Government Center', town: 'Spartanburg', st: 'SC', lat: 34.94980, lon: -81.93202, vid: '8DPoL9Uo7E8' },
  { key: 'vrf-spartanburg', ch: 'vrf', venue: 'Spartanburg railcam', title: 'Spartanburg railcam', match: 'Spartanburg, South Carolina', tag: 'Spartanburg, South Carolina', town: 'Spartanburg', st: 'SC', lat: 34.95352, lon: -81.93753, vid: 'xJMJegqnl8Y' },
  { key: 'surfs-pier', ch: 'surfs', venue: 'Surfside Beach pier', title: 'Surfside Beach pier', match: 'Pier Camera', tag: 'Pier Camera', town: 'Surfside Beach', st: 'SC', lat: 33.60718, lon: -78.97473, vid: 'hXqjUfQJf9U' },
  { key: 'knb2-deadwood', ch: 'knb2', venue: 'Deadwood', title: 'Deadwood', match: 'Deadwood Cam', tag: 'Deadwood Cam', town: 'Deadwood', st: 'SD', lat: 44.37438, lon: -103.72907, vid: 'p9-dnA-u4fA' },
  { key: 'knbn-keystone', ch: 'knbn', venue: 'Keystone', title: 'Keystone', match: 'Keystone Cam', tag: 'Keystone Cam', town: 'Keystone', st: 'SD', lat: 43.89287, lon: -103.42572, vid: '0XzNRaLVBqE' },
  { key: 'knbn-tower', ch: 'knbn', venue: 'Rapid City tower camera', title: 'Rapid City tower camera', match: 'NewsCenter1 Tower Cam', tag: 'NewsCenter1 Tower Cam', town: 'Rapid City', st: 'SD', lat: 44.08060, lon: -103.22802, vid: 'VCstDVViEJc' },
  { key: 'sdm-quad', ch: 'sdm', venue: 'South Dakota Mines quad', title: 'South Dakota Mines quad', match: 'South Dakota Mines Quad Cam', tag: 'South Dakota Mines Quad Cam', town: 'Rapid City', st: 'SD', lat: 44.08060, lon: -103.22802, vid: 'BXIlwGtLPTc' },
  { key: 'tomw-hills', ch: 'tomw', venue: 'Black Hills', title: 'Black Hills', match: 'South Dakota Black Hills', tag: 'South Dakota Black Hills', town: 'Rapid City', st: 'SD', lat: 44.08060, lon: -103.22802, vid: 'BCxK1QV0kzM' },
  { key: 'knbn-rockerville', ch: 'knbn', venue: 'Highway 16 at Rockerville', title: 'Highway 16 at Rockerville', match: 'Rockerville Hwy 16 Cam', tag: 'Rockerville Hwy 16 Cam', town: 'Rockerville', st: 'SD', lat: 43.95772, lon: -103.35842, vid: 'aPI6MqPSoD0' },
  { key: 'knb2-spearfish', ch: 'knb2', venue: 'Spearfish', title: 'Spearfish', match: 'Spearfish Cam', tag: 'Spearfish Cam', town: 'Spearfish', st: 'SD', lat: 44.48939, lon: -103.86096, vid: 'kHKxtjHS-_k' },
  { key: 'knb2-buffalochip', ch: 'knb2', venue: 'Buffalo Chip, near Bear Butte', title: 'Buffalo Chip, near Bear Butte', match: 'Buffalo Chip North Cam', tag: 'Buffalo Chip North Cam', town: 'Sturgis', st: 'SD', lat: 44.41410, lon: -103.41143, vid: 'r25xTwdnOqk' },
  { key: 'vrf-chattanooga', ch: 'vrf', venue: 'Tennessee Valley Railroad, Chattanooga', title: 'Tennessee Valley Railroad, Chattanooga', match: 'Steam Trains in Chattanooga, Tennessee', tag: 'Steam Trains in Chattanooga, Tennessee', town: 'Chattanooga', st: 'TN', lat: 35.06718, lon: -85.20583, vid: 'HSZDWRE5m2o' },
  { key: 'irc-cowan', ch: 'irc', venue: 'Cowan Railroad Museum', title: 'Cowan Railroad Museum', match: 'Cowan, TN Railroad Museum Railcam', tag: 'Cowan, TN Railroad Museum Railcam', town: 'Cowan', st: 'TN', lat: 35.16453, lon: -86.01054, vid: 'eXJxatxnf7k' },
  { key: 'etsu-fields', ch: 'etsu', venue: 'East Tennessee State University fields', title: 'East Tennessee State University fields', match: 'Side Yard', tag: 'Side Yard', town: 'Johnson City', st: 'TN', lat: 36.30242, lon: -82.36928, vid: 'C_Yyb2OhMd0' },
  { key: 'jbor-west', ch: 'jbor', venue: 'Main Street, Jonesborough, looking west', title: 'Main Street, Jonesborough, looking west', match: 'Historic Jonesborough, TN', tag: 'Historic Jonesborough, TN', town: 'Jonesborough', st: 'TN', lat: 36.28966, lon: -82.48160, vid: 'UNREng1viJc' },
  { key: 'vrf-jonesborough', ch: 'vrf', venue: 'Jonesborough railcam', title: 'Jonesborough railcam', match: 'Jonesborough, Tennessee', tag: 'Jonesborough, Tennessee', town: 'Jonesborough', st: 'TN', lat: 36.29449, lon: -82.47341, vid: 'geu9bc_M-kA' },
  { key: 'lebn-cumberland', ch: 'lebn', venue: 'South Cumberland Street, Lebanon', title: 'South Cumberland Street, Lebanon', match: 'S Cumberland St @ Holloway Dr', tag: 'S Cumberland St @ Holloway Dr', town: 'Lebanon', st: 'TN', lat: 36.20609, lon: -86.29141, vid: 'JxAeRK743fg' },
  { key: 'lebn-i40', ch: 'lebn', venue: 'I-40 at Highway 109', title: 'I-40 at Highway 109', match: 'I-40 WB Ramp', tag: 'I-40 WB Ramp', town: 'Lebanon', st: 'TN', lat: 36.20798, lon: -86.29109, vid: 'k3ZpqfybsQE' },
  { key: 'tlaw-morristown', ch: 'tlaw', venue: 'Downtown Morristown', title: 'Downtown Morristown', match: 'Downtown Morristown, TN', tag: 'Downtown Morristown, TN', town: 'Morristown', st: 'TN', lat: 36.21398, lon: -83.29489, vid: '3gOv-CBoq_g' },
  { key: 'mbsk-sky', ch: 'mbsk', venue: 'Murfreesboro sky camera', title: 'Murfreesboro sky camera', match: 'Murfreesboro, TN Sky Cam LIVE 24/7', tag: 'Murfreesboro, TN Sky Cam LIVE 24/7', town: 'Murfreesboro', st: 'TN', lat: 35.84604, lon: -86.39211, vid: 'LIMf-uRd6nc' },
  { key: 'wsmv-south', ch: 'wsmv', venue: 'Downtown Nashville, south view', title: 'Downtown Nashville, south view', match: 'Downtown South View', tag: 'Downtown South View', town: 'Nashville', st: 'TN', lat: 36.16224, lon: -86.78317, vid: 's3ObT04gzlo' },
  { key: 'wsmv-west', ch: 'wsmv', venue: 'West Nashville', title: 'West Nashville', match: 'West Nashville', tag: 'West Nashville', town: 'Nashville', st: 'TN', lat: 36.14978, lon: -86.88484, vid: '802ZoL3nrg8' },
  { key: 'wsmv-nolensville', ch: 'wsmv', venue: 'Nolensville', title: 'Nolensville', match: 'Nolensville', tag: 'Nolensville', town: 'Nolensville', st: 'TN', lat: 35.95229, lon: -86.66944, vid: 'jDZSTsuyzoc' },
  { key: 'vrf-rockwood', ch: 'vrf', venue: 'Rockwood railcam', title: 'Rockwood railcam', match: 'Rockwood, Tennessee, USA \\| LIVE Train Camera \\(PTZ', tag: 'Rockwood, Tennessee, USA | LIVE Train Camera (PTZ', town: 'Rockwood', st: 'TN', lat: 35.86563, lon: -84.68494, vid: 'eXlEXXP1hzU' },
  { key: 'swrc-springcity', ch: 'swrc', venue: 'Spring City railcam', title: 'Spring City railcam', match: 'Spring City, TN', tag: 'Spring City, TN', town: 'Spring City', st: 'TN', lat: 35.69201, lon: -84.86078, vid: 'hLRke9fexGs' },
  { key: 'rbsn-springfield', ch: 'rbsn', venue: 'Springfield, Robertson County', title: 'Springfield, Robertson County', match: 'Robertson County', tag: 'Robertson County', town: 'Springfield', st: 'TN', lat: 36.50921, lon: -86.88500, vid: '6zatGKz2BKk' },
  { key: 'vrf-sweetwater', ch: 'vrf', venue: 'Sweetwater railcam', title: 'Sweetwater railcam', match: 'Sweetwater, Tennessee', tag: 'Sweetwater, Tennessee', town: 'Sweetwater', st: 'TN', lat: 35.60146, lon: -84.46104, vid: 'pmhfmUrxGfY' },
  { key: 'aran-harbor', ch: 'aran', venue: 'Aransas Pass Harbor Park', title: 'Aransas Pass Harbor Park', match: 'Aransas Pass Harbor Park', tag: 'Aransas Pass Harbor Park', town: 'Aransas Pass', st: 'TX', lat: 27.91030, lon: -97.13332, vid: 'Mn3vY8bordE' },
  { key: 'f44-bryan', ch: 'f44', venue: 'Bryan and College Station sky camera', title: 'Bryan and College Station sky camera', match: 'Bryan/College Station SkyTracker', tag: 'Bryan/College Station SkyTracker', town: 'College Station', st: 'TX', lat: 30.61839, lon: -96.34560, vid: '-B_KV8strdQ' },
  { key: 'abc13-conroe', ch: 'abc13', venue: 'Lake Conroe', title: 'Lake Conroe', match: '24/7 Live Lake Camera', tag: '24/7 Live Lake Camera', town: 'Conroe', st: 'TX', lat: 30.46254, lon: -95.58804, vid: 'UqrwUKSkMEE' },
  { key: 'pack-surf', ch: 'pack', venue: 'Packery Channel surf, North Padre Island', title: 'Packery Channel surf, North Padre Island', match: 'Packery Surf Cam LIVE', tag: 'Packery Surf Cam LIVE', town: 'Corpus Christi', st: 'TX', lat: 27.62792, lon: -97.21952, vid: 'CS2mznoY0VM' },
  { key: 'swrc-flatonia', ch: 'swrc', venue: 'Flatonia railcam', title: 'Flatonia railcam', match: 'UPRR Glidden/Cuero Subs Diamond', tag: 'UPRR Glidden/Cuero Subs Diamond', town: 'Flatonia', st: 'TX', lat: 29.68680, lon: -97.10710, vid: 'wILgVj0pWEE' },
  { key: 'fcam-rail', ch: 'fcam', venue: 'Galveston Bay rail bridge at Bayou Vista', title: 'Galveston Bay rail bridge at Bayou Vista', match: '24/7 Live Camera', tag: '24/7 Live Camera', town: 'Galveston', st: 'TX', lat: 29.38723, lon: -94.99274, vid: 'R6mgkdG33Do' },
  { key: 'mdyg-pyramid', ch: 'mdyg', venue: 'Moody Gardens', title: 'Moody Gardens', match: 'Moody Gardens Pyramid Cam LIVE', tag: 'Moody Gardens Pyramid Cam LIVE', town: 'Galveston', st: 'TX', lat: 29.27464, lon: -94.85241, vid: 'HUauVl81j7E' },
  { key: 'swrc-grandsaline', ch: 'swrc', venue: 'Grand Saline railcam', title: 'Grand Saline railcam', match: 'Grand Saline, TX', tag: 'Grand Saline, TX', town: 'Grand Saline', st: 'TX', lat: 32.67679, lon: -95.71104, vid: 'lOs44mZMMF4' },
  { key: 'swrc-hearne', ch: 'swrc', venue: 'Hearne railcam', title: 'Hearne railcam', match: 'UPRR Diamond/Hearne Yard', tag: 'UPRR Diamond/Hearne Yard', town: 'Hearne', st: 'TX', lat: 30.87888, lon: -96.59624, vid: 'qzCDW6w9ayM' },
  { key: 'ctx6-bell', ch: 'ctx6', venue: 'Southeast Bell County weather camera', title: 'Southeast Bell County weather camera', match: 'SE Bell County Texas Live Weather Cam', tag: 'SE Bell County Texas Live Weather Cam', town: 'Holland', st: 'TX', lat: 30.87928, lon: -97.40489, vid: 'snXgGSbwY0Y' },
  { key: 'ltrn-houston', ch: 'ltrn', venue: 'Sampson Street, Houston', title: 'Sampson Street, Houston', match: 'Sampson Street South', tag: 'Sampson Street South', town: 'Houston', st: 'TX', lat: 29.73824, lon: -95.34935, vid: 'OmWt0efvmNQ' },
  { key: 'f44-killeen', ch: 'f44', venue: 'Killeen sky camera', title: 'Killeen sky camera', match: 'Killeen SkyTracker', tag: 'Killeen SkyTracker', town: 'Killeen', st: 'TX', lat: 31.11714, lon: -97.72780, vid: 'oDBGj6fvPhU' },
  { key: 'swrc-lagrange', ch: 'swrc', venue: 'La Grange railcam', title: 'La Grange railcam', match: 'La Grange, TX', tag: 'La Grange, TX', town: 'La Grange', st: 'TX', lat: 29.90800, lon: -96.87304, vid: 'o1cacf0-118' },
  { key: 'ketk-longview', ch: 'ketk', venue: 'Longview sky camera', title: 'Longview sky camera', match: 'KETK Longview SkyView A/C Contractors', tag: 'KETK Longview SkyView A/C Contractors', town: 'Longview', st: 'TX', lat: 32.50070, lon: -94.74049, vid: 'aT534VHozhY' },
  { key: 'swrc-longview', ch: 'swrc', venue: 'Longview railcam', title: 'Longview railcam', match: 'Longview, TX', tag: 'Longview, TX', town: 'Longview', st: 'TX', lat: 32.49418, lon: -94.72765, vid: 't2TdOxloIvo' },
  { key: 'swrc-marshall', ch: 'swrc', venue: 'Marshall railcam', title: 'Marshall railcam', match: 'UP Little Rock', tag: 'UP Little Rock', town: 'Marshall', st: 'TX', lat: 32.55198, lon: -94.36751, vid: 'xeCphUbUgGk' },
  { key: 'swrc-newbraunfels', ch: 'swrc', venue: 'New Braunfels railcam', title: 'New Braunfels railcam', match: 'UPRR Austin Sub MP 227\\.43', tag: 'UPRR Austin Sub MP 227.43', town: 'New Braunfels', st: 'TX', lat: 29.70283, lon: -98.12573, vid: 'sZtDyjaEl70' },
  { key: 'swrc-rockdale', ch: 'swrc', venue: 'Rockdale railcam', title: 'Rockdale railcam', match: 'UPRR Austin Sub MP 119\\.25', tag: 'UPRR Austin Sub MP 119.25', town: 'Rockdale', st: 'TX', lat: 30.65494, lon: -97.00582, vid: 'GgmBURmqNbg' },
  { key: 'smtx-aquarena', ch: 'smtx', venue: 'Aquarena Springs Drive, San Marcos', title: 'Aquarena Springs Drive, San Marcos', match: 'Aquarena Springs Drive @ Post Road', tag: 'Aquarena Springs Drive @ Post Road', town: 'San Marcos', st: 'TX', lat: 29.89307, lon: -97.91383, vid: 'MYNXvJGw0NE' },
  { key: 'kfdx-seymour', ch: 'kfdx', venue: 'Seymour weather camera', title: 'Seymour weather camera', match: 'Seymour, TX', tag: 'Seymour, TX', town: 'Seymour', st: 'TX', lat: 33.59424, lon: -99.26031, vid: 'Rm5POBbRGDc' },
  { key: 'swrc-tornillo', ch: 'swrc', venue: 'Tornillo railcam', title: 'Tornillo railcam', match: 'Tornillo, TX', tag: 'Tornillo, TX', town: 'Tornillo', st: 'TX', lat: 31.44539, lon: -106.08830, vid: 'Eueyp1gwF-A' },
  { key: 'ketk-tower', ch: 'ketk', venue: 'Tyler tower camera', title: 'Tyler tower camera', match: 'KETK\\.com Tower SkyView', tag: 'KETK.com Tower SkyView', town: 'Tyler', st: 'TX', lat: 32.35126, lon: -95.30106, vid: 's1l0KmpRsVo' },
  { key: 'i35w-sh6', ch: 'i35w', venue: 'I-35 at Highway 6, Waco', title: 'I-35 at Highway 6, Waco', match: 'I-35 @ SH-6 Interchange', tag: 'I-35 @ SH-6 Interchange', town: 'Waco', st: 'TX', lat: 31.50863, lon: -97.15686, vid: 'EkCSbFG_RGE' },
  { key: 'waco-downtown', ch: 'waco', venue: 'Downtown Waco', title: 'Downtown Waco', match: 'Downtown Waco 24/7', tag: 'Downtown Waco 24/7', town: 'Waco', st: 'TX', lat: 31.55278, lon: -97.12595, vid: 'oWOF4DPD-Ww' },
  { key: 'swrc-weimar', ch: 'swrc', venue: 'Weimar railcam', title: 'Weimar railcam', match: 'UPRR Glidden Sub MP 98\\.9', tag: 'UPRR Glidden Sub MP 98.9', town: 'Weimar', st: 'TX', lat: 29.70301, lon: -96.78054, vid: '0P_NgJxBDRQ' },
  { key: 'kfdx-bigblue', ch: 'kfdx', venue: 'Downtown Wichita Falls', title: 'Downtown Wichita Falls', match: 'Wichita Falls, TX', tag: 'Wichita Falls, TX', town: 'Wichita Falls', st: 'TX', lat: 33.91260, lon: -98.49215, vid: '3fL6VfNSr_Q' },
  { key: 'brtn-crest', ch: 'brtn', venue: 'Brighton, top of the Crest lift', title: 'Brighton, top of the Crest lift', match: 'Top of Crest Lift', tag: 'Top of Crest Lift', town: 'Brighton', st: 'UT', lat: 40.59834, lon: -111.58374, vid: 'Zv8HYwaXjBg' },
  { key: 'hyrm-dam', ch: 'hyrm', venue: 'Hyrum Dam', title: 'Hyrum Dam', match: 'Hyrum Dam Live Stream by www\\.HyrumDamCam\\.com', tag: 'Hyrum Dam Live Stream by www.HyrumDamCam.com', town: 'Hyrum', st: 'UT', lat: 41.62599, lon: -111.87217, vid: 'uHoSkxG2Ch4' },
  { key: 'dvr-parkpeak', ch: 'dvr', venue: 'Deer Valley, Park Peak snow stake', title: 'Deer Valley, Park Peak snow stake', match: 'Park Peak Snow Stake Livestream', tag: 'Park Peak Snow Stake Livestream', town: 'Park City', st: 'UT', lat: 40.63740, lon: -111.47825, vid: 'k8NiVrlQACQ' },
  { key: 'dvr-snowpark', ch: 'dvr', venue: 'Deer Valley, Snow Park Lodge', title: 'Deer Valley, Snow Park Lodge', match: 'Snow Park Lodge Livestream', tag: 'Snow Park Lodge Livestream', town: 'Park City', st: 'UT', lat: 40.63729, lon: -111.47833, vid: 'nJ54gJejVu4' },
  { key: 'vrf-slc', ch: 'vrf', venue: 'Salt Lake City railcam', title: 'Salt Lake City railcam', match: 'Salt Lake City, Utah', tag: 'Salt Lake City, Utah', town: 'Salt Lake City', st: 'UT', lat: 40.76373, lon: -111.90960, vid: 'NP-bvAcswIM' },
  { key: 'soli-honeycomb', ch: 'soli', venue: 'Honeycomb Canyon, Solitude', title: 'Honeycomb Canyon, Solitude', match: 'Honeycomb Canyon', tag: 'Honeycomb Canyon', town: 'Solitude', st: 'UT', lat: 40.62311, lon: -111.59763, vid: 'ta-4QZbfMXc' },
  { key: 'sgut-redhills', ch: 'sgut', venue: 'Red Hills, St. George', title: 'Red Hills, St. George', match: 'St\\. George Utah Red Hills Webcam', tag: 'St. George Utah Red Hills Webcam', town: 'St. George', st: 'UT', lat: 37.11389, lon: -113.57449, vid: '08UBMud58ZE' },
  { key: 'vrf-ashland', ch: 'vrf', venue: 'Ashland railcam', title: 'Ashland railcam', match: 'Ashland, Virginia, USA \\| LIVE Train Camera \\(PTZ', tag: 'Ashland, Virginia, USA | LIVE Train Camera (PTZ', town: 'Ashland', st: 'VA', lat: 37.75962, lon: -77.48123, vid: '4XYbh4Pegzw' },
  { key: 'vtec-burruss', ch: 'vtec', venue: 'Burruss Hall, Virginia Tech', title: 'Burruss Hall, Virginia Tech', match: 'Burruss Hall Webcam', tag: 'Burruss Hall Webcam', town: 'Blacksburg', st: 'VA', lat: 37.22906, lon: -80.42372, vid: '0nHBtKyTYSc' },
  { key: 'rva-chester', ch: 'rva', venue: 'Chester weather camera, south of Richmond', title: 'Chester weather camera, south of Richmond', match: 'RVA Weather Network', tag: 'RVA Weather Network', town: 'Chester', st: 'VA', lat: 37.34895, lon: -77.43838, vid: 'aqp3VNK0gGA' },
  { key: 'buck-buckroe', ch: 'buck', venue: 'Buckroe Beach, Hampton', title: 'Buckroe Beach, Hampton', match: 'Welcome to the Gauthier Buckroe Beach Live Feed presented by Safe&Sound\\. Enjoy', tag: 'Welcome to the Gauthier Buckroe Beach Live Feed presented by Safe&Sound. Enjoy', town: 'Hampton', st: 'VA', lat: 37.04293, lon: -76.29328, vid: 'ifQDjgVC2jI' },
  { key: 'roak-hotel', ch: 'roak', venue: 'Downtown Roanoke from the Hotel Roanoke', title: 'Downtown Roanoke from the Hotel Roanoke', match: 'Hotel Roanoke RailCam - West', tag: 'Hotel Roanoke RailCam - West', town: 'Roanoke', st: 'VA', lat: 37.31041, lon: -79.97952, vid: 'cV3kP5FSUDk' },
  { key: 'lngo-beverley', ch: 'lngo', venue: 'East Beverley Street, Staunton', title: 'East Beverley Street, Staunton', match: 'East Beverley Street & South New Street', tag: 'East Beverley Street & South New Street', town: 'Staunton', st: 'VA', lat: 38.15846, lon: -79.05649, vid: '2ywP2Zzs6Qs' },
  { key: 'crft-boathouse', ch: 'crft', venue: 'Great Hosmer Pond', title: 'Great Hosmer Pond', match: 'Boathouse Webcam', tag: 'Boathouse Webcam', town: 'Craftsbury', st: 'VT', lat: 44.68032, lon: -72.36349, vid: '2loZlwTctmI' },
  { key: 'smgv-village', ch: 'smgv', venue: 'Smugglers’ Notch village', title: 'Smugglers’ Notch village', match: 'Smugglers\' Notch Resort', tag: 'Smugglers\' Notch Resort', town: 'Jeffersonville', st: 'VT', lat: 44.57270, lon: -72.76765, vid: '5paOwJfXRJU' },
  { key: 'mrglen-mid', ch: 'mrglen', venue: 'Mad River Glen, mid-station', title: 'Mad River Glen, mid-station', match: 'Mad River Glen Single Chair Mid-Station', tag: 'Mad River Glen Single Chair Mid-Station', town: 'Waitsfield', st: 'VT', lat: 44.19757, lon: -72.92380, vid: 'm31OIfdFY_c' },
  { key: 'sgbv-heavens', ch: 'sgbv', venue: 'Heaven’s Gate, Sugarbush', title: 'Heaven’s Gate, Sugarbush', match: 'Heaven\'s Gate Lift Camera', tag: 'Heaven\'s Gate Lift Camera', town: 'Warren', st: 'VT', lat: 44.15152, lon: -72.90847, vid: 'phmhwM0XWDw' },
  { key: 'vrf-chehalis', ch: 'vrf', venue: 'Chehalis railcam', title: 'Chehalis railcam', match: 'Chehalis, Washington', tag: 'Chehalis, Washington', town: 'Chehalis', st: 'WA', lat: 46.65997, lon: -122.96343, vid: 'wSZCdFJNkR4' },
  { key: 'vchl-grandview', ch: 'vchl', venue: 'Lake Chelan', title: 'Lake Chelan', match: 'Chelan Washington Live from Grandview On the Lake', tag: 'Chelan Washington Live from Grandview On the Lake', town: 'Chelan', st: 'WA', lat: 47.83910, lon: -120.02281, vid: 'T4-d271kEXM' },
  { key: 'shr-kelso', ch: 'shr', venue: 'Kelso railcam', title: 'Kelso railcam', match: 'City of Kelso Live Railcam', tag: 'City of Kelso Live Railcam', town: 'Kelso', st: 'WA', lat: 46.14219, lon: -122.91324, vid: 'VNa9LZjlas8' },
  { key: 'kenn-bluebridge', ch: 'kenn', venue: 'Columbia River and Blue Bridge', title: 'Columbia River and Blue Bridge', match: 'LIVE Columbia River Cam', tag: 'LIVE Columbia River Cam', town: 'Kennewick', st: 'WA', lat: 46.22801, lon: -119.18260, vid: 'untcx1igBXM' },
  { key: 'shr-lacey', ch: 'shr', venue: 'Olympia-Lacey Centennial Station', title: 'Olympia-Lacey Centennial Station', match: 'Olympia-Lacey, Washington #steelhighway', tag: 'Olympia-Lacey, Washington #steelhighway', town: 'Lacey', st: 'WA', lat: 46.99145, lon: -122.79387, vid: 'PftkGaoFl_0' },
  { key: 'leav-kringl', ch: 'leav', venue: 'Leavenworth, Front Street', title: 'Leavenworth, Front Street', match: 'Leavenworth Washington Live Webcam from Kris Kringl', tag: 'Leavenworth Washington Live Webcam from Kris Kringl', town: 'Leavenworth', st: 'WA', lat: 47.59797, lon: -120.65611, vid: 'TmtVbezZaqg' },
  { key: 'leav-rhein', ch: 'leav', venue: 'Leavenworth from the Rhein Haus', title: 'Leavenworth from the Rhein Haus', match: 'Leavenworth Washington Live Webcam from The Rhein Haus', tag: 'Leavenworth Washington Live Webcam from The Rhein Haus', town: 'Leavenworth', st: 'WA', lat: 47.59524, lon: -120.66281, vid: 'yHH8EWIR01Y' },
  { key: 'uw-redsquare', ch: 'uw', venue: 'Red Square, University of Washington', title: 'Red Square, University of Washington', match: 'UW Red Square Cam', tag: 'UW Red Square Cam', town: 'Seattle', st: 'WA', lat: 47.66074, lon: -122.31467, vid: 'xbx61YpBlgc' },
  { key: 'snoq-alpental', ch: 'snoq', venue: 'Alpental, top', title: 'Alpental, top', match: 'Alpental - Top', tag: 'Alpental - Top', town: 'Snoqualmie Pass', st: 'WA', lat: 47.44087, lon: -121.43284, vid: 'gaBx5htRO9U' },
  { key: 'snoq-west', ch: 'snoq', venue: 'Snoqualmie Pass, Summit West', title: 'Snoqualmie Pass, Summit West', match: 'Summit West', tag: 'Summit West', town: 'Snoqualmie Pass', st: 'WA', lat: 47.42429, lon: -121.41616, vid: 'vhO8nNqg9iw' },
  { key: 'msnr-sunspot', ch: 'msnr', venue: 'Mission Ridge, Sunspot', title: 'Mission Ridge, Sunspot', match: 'Sunspot Webcam', tag: 'Sunspot Webcam', town: 'Wenatchee', st: 'WA', lat: 47.29449, lon: -120.39786, vid: '28Vhz4mcM64' },
  { key: 'shr-winlock', ch: 'shr', venue: 'Winlock railcam', title: 'Winlock railcam', match: 'Winlock Liquidation Warehouse', tag: 'Winlock Liquidation Warehouse', town: 'Winlock', st: 'WA', lat: 46.49240, lon: -122.93884, vid: 'aPovioXWvTs' },
  { key: 'noqb-lake', ch: 'noqb', venue: 'Lake Noquebay', title: 'Lake Noquebay', match: 'Lake Noquebay Live From Timberline Resort', tag: 'Lake Noquebay Live From Timberline Resort', town: 'Crivitz', st: 'WI', lat: 45.25521, lon: -87.90610, vid: '_8uhgXIZ_vQ' },
  { key: 'range-baggs', ch: 'range', venue: 'Baggs, looking north', title: 'Baggs, looking north', match: 'Range Baggs, WY North', tag: 'Range Baggs, WY North', town: 'Baggs', st: 'WY', lat: 41.03580, lon: -107.65757, vid: 'qzNgK27jXK0' },
  { key: 'range-dubois', ch: 'range', venue: 'Dubois', title: 'Dubois', match: 'Range Dubois, WY Town Camera', tag: 'Range Dubois, WY Town Camera', town: 'Dubois', st: 'WY', lat: 43.53364, lon: -109.63097, vid: 'cavcN9tRJzE' },
  { key: 'range-dunoir', ch: 'range', venue: 'DuNoir, west of Dubois', title: 'DuNoir, west of Dubois', match: 'Range DuNoir Pass, WY', tag: 'Range DuNoir Pass, WY', town: 'Dubois', st: 'WY', lat: 43.56579, lon: -109.81572, vid: 'JNVTH8R58Lk' },
  { key: 'range-lava', ch: 'range', venue: 'Lava Mountain Lodge, Togwotee Pass road', title: 'Lava Mountain Lodge, Togwotee Pass road', match: 'Range Lava Mountain, WY', tag: 'Range Lava Mountain, WY', town: 'Dubois', st: 'WY', lat: 43.66887, lon: -109.94633, vid: 'i5aqpgo31AE' },
  { key: 'knbn-gillette', ch: 'knbn', venue: 'Gillette', title: 'Gillette', match: 'Gillette camera', tag: 'Gillette camera', town: 'Gillette', st: 'WY', lat: 44.29064, lon: -105.50188, vid: 'p22vtnqPfa8' },
  { key: 'range-thermopolis', ch: 'range', venue: 'Hot Springs State Park terraces', title: 'Hot Springs State Park terraces', match: 'Range Hot Springs State Park Lower Terrace Thermopolis, WY', tag: 'Range Hot Springs State Park Lower Terrace Thermopolis, WY', town: 'Thermopolis', st: 'WY', lat: 43.65587, lon: -108.19260, vid: 'lrkKxtHV70E' },
  // v3.238.0: 11 more on channels already carried, each watched playing on 31 December 2026. Positions: OpenStreetMap for the venue; Glidden, Monument and Woodland Park the town; Battle Creek's the road it is on, to about half a mile.
  { key: 'k21-pueblo', ch: 'k21', venue: 'Pueblo from CSU Pueblo', title: 'Pueblo from CSU Pueblo', match: 'CSU Pueblo Cam', tag: 'CSU Pueblo Cam', town: 'Pueblo', st: 'CO', lat: 38.30874, lon: -104.57685, vid: 'LRMlbGn2ugg' },
  { key: 'k21-monument', ch: 'k21', venue: 'Interstate 25 at Monument', title: 'Interstate 25 at Monument', match: 'Monument Cam', tag: 'Monument Cam', town: 'Monument', st: 'CO', lat: 39.09166, lon: -104.87276, vid: 'Ser61JnI_Ds' },
  { key: 'k21-switchbacks', ch: 'k21', venue: 'Pikes Peak from the Switchbacks’ stadium', title: 'Pikes Peak from the Switchbacks’ stadium', match: 'Switchbacks Cam', tag: 'Switchbacks Cam', town: 'Colorado Springs', st: 'CO', lat: 38.82625, lon: -104.82839, vid: '23caSKNG44A', look: '~W' },
  { key: 'k21-woodland', ch: 'k21', venue: 'Woodland Park', title: 'Woodland Park', match: 'Woodland Park Cam', tag: 'Woodland Park Cam', town: 'Woodland Park', st: 'CO', lat: 38.99380, lon: -105.05704, vid: 'k2LK6EwdlBI' },
  { key: 'todm-glidden', ch: 'todm', venue: 'Glidden, Iowa, west view', title: 'Glidden, Iowa, west view', match: 'Glidden Iowa - Cam 1', tag: 'Glidden Iowa - Cam 1', town: 'Glidden', st: 'IA', lat: 42.05693, lon: -94.72887, vid: 'WLIU_mJyHuw', look: 'W' },
  { key: 'wdtn-trotwood', ch: 'wdtn', venue: 'Trotwood', title: 'Trotwood', match: 'Trotwood, Ohio', tag: 'Trotwood, Ohio', town: 'Trotwood', st: 'OH', lat: 39.79755, lon: -84.29812, vid: 'USjowslKeZs' },
  { key: 'pcw-ridgefield', ch: 'pcw', venue: 'Ridgefield from ilani', title: 'Ridgefield from ilani', match: 'ilani in Ridgefield', tag: 'ilani in Ridgefield', town: 'Ridgefield', st: 'WA', lat: 45.85339, lon: -122.70724, vid: 'lIl5SV7oICk' },
  { key: 'radc-downtown', ch: 'radc', venue: 'Downtown Traverse City', title: 'Downtown Traverse City', match: 'Downtown Camera', tag: 'Downtown Camera', town: 'Traverse City', st: 'MI', lat: 44.76399, lon: -85.61775, vid: 'mbRCkg-G_vU' },
  { key: 'mwn-battlecreek', ch: 'mwn', venue: 'Battle Creek sky camera', title: 'Battle Creek sky camera', match: 'Battle Creek, MI', tag: 'Battle Creek, MI', town: 'Battle Creek', st: 'MI', lat: 42.41000, lon: -85.12000, vid: 'JNEYL12xeIg' },
  { key: 'cham-sharppark', ch: 'cham', venue: 'Sharp Park Beach, Pacifica', title: 'Sharp Park Beach, Pacifica', match: 'Sharp Park Beach', tag: 'Sharp Park Beach', town: 'Pacifica', st: 'CA', lat: 37.62896, lon: -122.49474, vid: 'GBI9sDz71nY' },
  { key: 'leav-park', ch: 'leav', venue: 'Leavenworth from the Adventure Park', title: 'Leavenworth from the Adventure Park', match: 'Leavenworth Adventure Park', tag: 'Leavenworth Adventure Park', town: 'Leavenworth', st: 'WA', lat: 47.58697, lon: -120.67642, vid: 's869fYS-TGY' },
  // v3.241.0: Pittsburgh and State College. EarthCam's own Pittsburgh camera is not among its YouTube streams (31 Dec 2026). PixCams' are
  // eagle-nest cameras that can be moved; these three look over the river.
  { key: 'pixc-usriver', ch: 'pixc', venue: 'U.S. Steel Irvin Plant', title: 'Monongahela River at West Mifflin', match: 'Bald Eagle Camera Live view cam 1', tag: 'Bald Eagle Camera Live view cam 1', town: 'West Mifflin', st: 'PA', lat: 40.33229, lon: -79.90208, vid: '2CP8QA_xKx4' },
  { key: 'pixc-usriver4', ch: 'pixc', venue: 'U.S. Steel Irvin Plant, river view', title: 'Monongahela River at West Mifflin, river view', match: 'USS Bald Eagle Cam 4', tag: 'USS Bald Eagle Cam 4', town: 'West Mifflin', st: 'PA', lat: 40.33229, lon: -79.90208, vid: 'a83Y5shllLg' },
  { key: 'pixc-glenhazel', ch: 'pixc', venue: 'Glen Hazel', title: 'Monongahela River at Glen Hazel, Pittsburgh', match: 'Bald Eagle Top View', tag: 'Bald Eagle Top View', town: 'Pittsburgh', st: 'PA', lat: 40.40729, lon: -79.92922, vid: '5DlywACQ9qM' },
  { key: 'scdc-allen', ch: 'scdc', venue: 'Beaver Avenue and Allen Street', title: 'Downtown State College, Beaver and Allen', match: 'Beaver Ave and Allen St', tag: 'Beaver Ave and Allen St', town: 'State College', st: 'PA', lat: 40.79370, lon: -77.86030, vid: 'kGB1z-KVcy0' },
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
/* v3.202.0: what YouTube's picture of a live stream is. Where the channel has set none, the picture at i.ytimg.com is a frame YouTube
   takes from the stream about every five minutes, and its ETag is a small number that goes up by one with each. Where the channel has
   set its own, the picture never changes and the ETag is the Unix time it was set. Found 25 December 2026 on the 504 cameras here: 212
   small numbers, whose frames carried the clock of the last few minutes, and 291 times, half of them over four months old and the oldest
   over seven years; four and a half minutes on, 151 of the 212 had moved and none of the 291. The page cannot read an ETag from another site, so it asks here:
   ?v= up to 40 stream ids -> { pics: { id: 0 for a frame, seconds for a picture set then, null when neither can be told } }. One
   request a stream and two for the cache, inside Cloudflare's 50. Kept an hour. */
const LIVE_PIC_MAX = 40, LIVE_PIC_KEEP_MS = 60 * 60000;
async function livepics(request, env, ctx) {
  const NS = { 'Cache-Control': 'no-store' };
  if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405, NS);
  if (!isSameOriginRead(request)) return json({ error: 'This route only answers the app itself.' }, 401, NS);
  if (!(await unlocked(request, env))) return json({ error: 'Locked. Enter the access code in Settings.' }, 401, NS);
  const ids = [...new Set(String(new URL(request.url).searchParams.get('v') || '').split(','))].sort(), now = Date.now(), pics = {};
  if (ids.length > LIVE_PIC_MAX || !ids.every((v) => /^[\w-]{11}$/.test(v))) return json({ error: 'v must be 1 to ' + LIVE_PIC_MAX + ' stream ids' }, 400, NS);
  const take = (o, at) => { for (const v of ids) if (!(v in pics) && o && v in o && (o[v] === null || Number.isFinite(o[v]))) { pics[v] = o[v]; liveMem['pic:' + v] = { at, t: o[v] }; } };
  for (const v of ids) { const m = liveMem['pic:' + v]; if (m && now - m.at < LIVE_PIC_KEEP_MS) pics[v] = m.t; }
  const cache = typeof caches !== 'undefined' && caches.default ? caches.default : null, key = new Request('https://nws-terminal.internal/livepics/1/' + ids.join(','));
  if (cache && ids.some((v) => !(v in pics))) {
    const hit = await cache.match(key);
    if (hit) { const at = Number(hit.headers.get('X-Fetched-At')) || 0; if (now - at < LIVE_PIC_KEEP_MS) try { take(await hit.json(), at); } catch { /* ask afresh */ } }
  }
  const ask = ids.filter((v) => !(v in pics)), got = {};
  await Promise.all(ask.map(async (v) => {
    try {
      const res = await fetch('https://i.ytimg.com/vi/' + v + '/hqdefault_live.jpg', { method: 'HEAD', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
      if (!res.ok && res.status !== 404) return;   // not an answer about the picture: ask again next time
      const n = res.ok ? Number((/\d+/.exec(res.headers.get('ETag') || '') || [])[0]) : NaN;
      got[v] = !Number.isFinite(n) ? null : n < 1e9 ? 0 : n <= now / 1000 + 86400 ? n : null;
    } catch { /* the same */ }
  }));
  take(got, now);
  if (ask.length && cache && ctx && ctx.waitUntil && ids.every((v) => v in pics)) ctx.waitUntil(cache.put(key, new Response(JSON.stringify(pics), { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'X-Fetched-At': String(now) } })));
  return json({ pics }, 200, NS);
}
async function livecams(request, env, ctx) {
  const NS = { 'Cache-Control': 'no-store' };
  if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405, NS);
  if (!isSameOriginRead(request)) return json({ error: 'This route only answers the app itself.' }, 401, NS);
  if (!(await unlocked(request, env))) return json({ error: 'Locked. Enter the access code in Settings.' }, 401, NS);
  const u = new URL(request.url), lat = Number(u.searchParams.get('lat')), lon = Number(u.searchParams.get('lon'));
  /* v3.140.0: Live cams by state. ?index=1 counts the cameras in each state from this list alone (no YouTube read); ?st=WI answers
     every camera in one state, reading only the channels that have one there (Florida's channels are the most; see liveOwn). */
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
/* v3.199.0: the stream ids last seen, kept between visits (one cache read, and one write when something moved), so a camera whose
   stream has been restarted is asked for by its new id and its channel's page is not read again on every cold start. */
const LIVE_SEEN = 'https://nws-terminal.internal/livecams-seen/1', LIVE_COLD_MAX = 10;
async function liveSeenLoad() {
  if (liveMem.seenRead || typeof caches === 'undefined' || !caches.default) return;
  liveMem.seenRead = true;
  try {
    const hit = await caches.default.match(new Request(LIVE_SEEN)), j = hit ? await hit.json() : null;
    if (j) for (const c of LIVECAMS) if (/^[\w-]{11}$/.test(j[c.key] || '') && !liveMem['seen:' + c.key]) liveMem['seen:' + c.key] = j[c.key];
  } catch { /* the ids in this file serve */ }
}
function liveSeenSave(ctx) {
  if (typeof caches === 'undefined' || !caches.default || !ctx || !ctx.waitUntil) return;
  const o = {}; for (const c of LIVECAMS) { const v = liveMem['seen:' + c.key]; if (v && v !== c.vid) o[c.key] = v; }
  const t = JSON.stringify(o); if (t === (liveMem.seenText || '{}')) return;
  liveMem.seenText = t;
  ctx.waitUntil(caches.default.put(new Request(LIVE_SEEN), new Response(t, { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=2592000' } })));
}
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
  await liveSeenLoad();
  const own = await liveOwn(near.map((x) => x.c).filter((c) => !LIVE_CHANNELS[c.ch].also), env);   // v3.198.0
  /* v3.199.0: at most ten channels are read afresh for one answer (40 requests at most), nearest first; the rest keep their
     last-known stream, marked unchecked, and are read on a later visit, when these ten come from the cache. */
  let chans = [...new Set(near.filter((x) => !own[x.c.key]).map((x) => x.c.ch))], later = [];
  if (env && env.YOUTUBE_API_KEY) { let cold = 0; const now = Date.now(); chans = chans.filter((ch) => { if ((liveMem[ch] && now - liveMem[ch].at < LIVE_KEEP_MS) || ++cold <= LIVE_COLD_MAX) return true; later.push(ch); return false; }); }
  await Promise.all(chans.map(async (ch) => {
    try { read[ch] = await liveList(ch, ctx, env); }
    catch (err) { read[ch] = null; notes.push('YouTube could not be read (' + String(err && err.message || 'no answer').slice(0, 80) + '), so these are the streams last known to the app and may have moved.'); }
  }));
  for (const ch in read) if (read[ch] && read[ch].kept) notes.push('YouTube could not be read just now; the streams are as of ' + Math.max(1, Math.round((Date.now() - read[ch].at) / 60000)) + ' minutes ago.');
  for (const ch in read) if (read[ch] && read[ch].apiErr && near.some((x) => x.c.ch === ch)) notes.push(LIVE_CHANNELS[ch].name + '\u2019s full list of live streams could not be read (' + read[ch].apiErr + '), so cameras past the first page of its Live tab are unconfirmed.');
  const cams = near.map(({ c }) => {
    const R = own[c.key] ? { at: own[c.key].at, whole: true } : read[c.ch], C = LIVE_CHANNELS[c.ch], s = own[c.key] || (R ? liveFind(R.streams, c) : null);
    if (s) liveMem['seen:' + c.key] = s.vid;
    const unlisted = !!R && !s && R.whole === false;   // not on the first page of a longer list: neither live nor off the air is known
    return { id: c.key, title: c.title || c.venue + ' ' + C.kind, venue: c.venue, town: c.town + ', ' + c.st, lat: c.lat, lon: c.lon, look: c.look || '',
             vid: s ? s.vid : liveMem['seen:' + c.key] || c.vid, live: s ? true : R && !unlisted ? false : null, unlisted, stream: s ? s.title : '',
             checked: R ? new Date(R.at).toISOString() : null, channel: C.name, channelUrl: C.url + '/streams', about: C.about };
  });
  liveSeenSave(ctx);
  if (later.length) notes.push('Some cameras have not been checked yet and show the stream last known; Refresh checks more of them.');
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
  const la = lat.toFixed(2), lo = lon.toFixed(2), cache = caches.default, key = new Request(`https://cache.nws-terminal/records/v2/${la}/${lo}/${md}`), hit = await cache.match(key);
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
    /* v3.221.0: the station's own 1991 to 2020 normals for the date (NOAA's, which ACIS holds). The grid's, averaged day by day with nothing smoothed, gave
       Oconomowoc a normal high of 33 on 28 December 2026 and 28 four days before; the town's station has 30. A station without them says nothing here. */
    const nrm = acis('StnData', { sid, date: year + '-' + md, elems: [{ name: 'maxt', normal: '91' }, { name: 'mint', normal: '91' }], meta: 'name' }).then((j) => ((j.data || [])[0] || []).slice(1).map((v) => (/^-?\d+(\.\d+)?$/.test(String(v)) ? Math.round(+v) : null)), () => []);
    const [a, b, n91] = await Promise.all([ask(md), ask(nx), nrm]);
    // this year's own reading of the date is not yet a record of it
    const past = (j, k) => (j.data || []).map((r) => [r[0], r[k]]).filter((r) => +r[0].slice(0, 4) < year);
    const high = recBest(past(a, 1), past(b, 1).map((r) => (md === '12-31' ? [String(+r[0].slice(0, 4) - 1) + r[0].slice(4), r[1]] : r)), 1), low = recBest(past(a, 2), [], -1);
    if (!high || !low || high.n < REC_YEARS || low.n < REC_YEARS) continue;
    const name = String(s.name || '').toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\b(Wwtp|Wfo|Ap|Ne|Nw|Se|Sw|Ssw|Sse|Nnw|Nne|Ene|Ese|Wnw|Wsw|[A-Z]{2}thr)\b/g, (c) => c.toUpperCase()).replace(/ AP$/, ' Airport');
    const out = json({ v: 1, station: name, sid, mi: Math.round(mi * 10) / 10, joined: !!thr, first, n: Math.min(high.n, low.n), md, high: { v: high.v, years: high.years }, low: { v: low.v, years: low.years }, normal: n91[0] != null && n91[1] != null ? { high: n91[0], low: n91[1] } : null, source: 'NOAA station archive through RCC ACIS' }, 200, { 'Cache-Control': 'public, max-age=43200, s-maxage=86400' });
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
/* ---- how smoothly it runs (v3.245.0) ----
   PERF in app.js reports once a day from a browser for the app opening and for Terminal TV. Kept as the last PERF_MAX reports, PERF_DAY writes a day at most. Every field is a number or a short known word; the place is
   never sent, and a screen's name is cut to letters, digits and a dash here as well. */
const PERF_MAX = 40, PERF_DAY = 60;
async function perfRoute(request, env) {
  const NS = { 'Cache-Control': 'no-store' }, bad = await keyGuard(request, env); if (bad) return bad;
  if (request.method === 'GET' || request.method === 'HEAD') { const e = env.PUSH ? ((await env.PUSH.get('perf', 'json')) || {}) : {}; return json({ store: !!env.PUSH, list: Array.isArray(e.list) ? e.list : [] }, 200, NS); }
  if (request.method !== 'POST') return json({ error: 'GET or POST only' }, 405, NS);
  const raw = await request.text(); if (raw.length > 4096) return json({ error: 'Too large' }, 413, NS);
  let b; try { b = JSON.parse(raw); } catch (e) { return json({ error: 'Bad JSON' }, 400, NS); }
  const num = (x, hi) => Math.min(hi, Math.max(0, Math.round(Number(x)) || 0)), word = (x) => String(x || '').replace(/[^\w-]/g, '').slice(0, 20);
  if (!b || !/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(String(b.v || '')) || !/^(tv|page)$/.test(b.k)) return json({ error: 'Bad report' }, 400, NS);
  const r = { at0: new Date().toISOString(), k: b.k, v: b.v, d: /^(ipad|iphone|mac|windows|android|other)$/.test(b.d) ? b.d : 'other', sw: num(b.sw, 9999), sh: num(b.sh, 9999), r: Math.min(9, Math.max(0, Number(b.r) || 0)), t: num(b.t, 36e5), s: num(b.s, 36e5), w: num(b.w, 36e5), at: word(b.at), fcp: num(b.fcp, 6e5),
    scr: (Array.isArray(b.scr) ? b.scr : []).slice(0, 12).filter(Array.isArray).map((x) => [word(x[0]), num(x[1], 36e5), num(x[2], 36e5), num(x[3], 36e5)]) };
  if (!env.PUSH) return json({ ok: true, stored: 0, why: 'storage' }, 200, NS);
  const e = (await env.PUSH.get('perf', 'json')) || {}, today = r.at0.slice(0, 10), w = e.day === today ? (e.w || 0) : 0; if (w >= PERF_DAY) return json({ ok: true, stored: 0, why: 'cap' }, 200, NS);
  await env.PUSH.put('perf', JSON.stringify({ day: today, w: w + 1, list: [r].concat(Array.isArray(e.list) ? e.list : []).slice(0, PERF_MAX) }));
  return json({ ok: true, stored: 1 }, 200, NS);
}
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
    if (path === '/api/livepics') {   // v3.202.0
      try { return await livepics(request, env, ctx); }
      catch (err) { return json({ error: 'The cameras\u2019 pictures could not be looked up.' }, 502, { 'Cache-Control': 'no-store' }); }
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
    if (path === '/api/perf') {   // v3.245.0
      try { return await perfRoute(request, env); }
      catch (err) { return json({ error: 'The speed report failed: ' + String(err && err.message || err).slice(0, 120) }, 502, { 'Cache-Control': 'no-store' }); }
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
