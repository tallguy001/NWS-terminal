'use strict';
/* Ask's own lookups (ASKT, v3.195.0), with a made-up model and made-up sources: the model asks, the page fetches, the answer goes back whole,
   six lookups at most, and a lookup that fails is said to have failed. And the Worker's side: which tools it passes on with the stored key.
   node tests/check_ask.cjs <base url> <site folder> */
const assert = require('node:assert/strict'), path = require('node:path'), { pathToFileURL } = require('node:url'), { launch } = require('./lib.cjs');
let n = 0; const ok = (name, note) => { n++; console.log('  PASS  ' + name + (note ? '  ' + note : '')); };
const sse = L => L.map(e => 'event: ' + e.type + '\ndata: ' + JSON.stringify(e) + '\n\n').join('');
function reply(blocks, stop) {   // a streamed answer, cut into pieces as the service sends it
  const L = [{ type: 'message_start', message: { content: [] } }];
  blocks.forEach((b, index) => {
    if (b.type === 'text') { L.push({ type: 'content_block_start', index, content_block: { type: 'text', text: '' } }); b.text.match(/[\s\S]{1,17}/g).forEach(text => L.push({ type: 'content_block_delta', index, delta: { type: 'text_delta', text } })); }
    else if (b.type === 'thinking') { L.push({ type: 'content_block_start', index, content_block: { type: 'thinking', thinking: '', signature: '' } }, { type: 'content_block_delta', index, delta: { type: 'thinking_delta', thinking: b.thinking } }, { type: 'content_block_delta', index, delta: { type: 'signature_delta', signature: b.signature } }); }
    else { const s = JSON.stringify(b.input); L.push({ type: 'content_block_start', index, content_block: { type: 'tool_use', id: b.id, name: b.name, input: {} } }); if (s !== '{}') (s.match(/.{1,9}/g) || []).forEach(partial_json => L.push({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json } })); }
    L.push({ type: 'content_block_stop', index });
  });
  L.push({ type: 'message_delta', delta: { stop_reason: stop } }, { type: 'message_stop' }); return sse(L);
}
(async () => {
  const base = process.argv[2], site = path.resolve(process.argv[3] || path.join(__dirname, '..'));
  /* the Worker */
  const W = (await import(pathToFileURL(path.join(site, '_worker.js')).href)).default, sent = [], real = globalThis.fetch;
  globalThis.fetch = async (u, o) => { if (/api\.anthropic\.com/.test(String(u && u.url || u))) { sent.push(JSON.parse(o.body)); return new Response('{"content":[]}', { headers: { 'Content-Type': 'application/json' } }); } return new Response('', { status: 404 }); };
  const ask = async tools => { sent.length = 0; const r = await W.fetch(new Request('https://nws4.pages.dev/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://nws4.pages.dev', 'Sec-Fetch-Site': 'same-origin' }, body: JSON.stringify({ model: 'claude-opus-5-5', max_tokens: 9e4, messages: [{ role: 'user', content: 'x' }], tools }) }), { ANTHROPIC_API_KEY: 'k', ASSETS: { fetch: async () => new Response('') } }, { waitUntil() {} }); return { status: r.status, body: sent[0] }; };
  const browser = await launch(false), p = await browser.newPage({ viewport: { width: 1180, height: 820 }, serviceWorkers: 'block' }), errors = []; p.on('pageerror', e => errors.push(e.message));
  try {
    const bodies = []; let script = [];
    const H = 36e5, now = Math.floor(Date.now() / H) * H, iso = t => new Date(t).toISOString();
    await p.route('**/*', async r => {
      const u = new URL(r.request().url()), J = (o, s) => r.fulfill({ status: s || 200, contentType: 'application/json', body: JSON.stringify(o) });
      if (u.pathname === '/api/chat') { bodies.push(JSON.parse(r.request().postData())); const s = script.shift(); return s ? r.fulfill(s.status ? { status: s.status, contentType: 'application/json', body: s.body } : { contentType: 'text/event-stream', body: s }) : J({ content: [{ type: 'text', text: 'end' }], stop_reason: 'end_turn' }); }
      if (u.hostname === 'api.weather.gov') {
        if (/^\/points/.test(u.pathname)) return J({ properties: { timeZone: 'America/Chicago', cwa: 'MKX', gridId: 'MKX', gridX: 1, gridY: 2, forecast: 'https://api.weather.gov/f', forecastHourly: 'https://api.weather.gov/fh', observationStations: 'https://api.weather.gov/st', relativeLocation: { properties: { city: 'Madison', state: 'WI' } } } });
        if (/alerts/.test(u.pathname)) return J({ features: [{ properties: { event: 'Winter Weather Advisory', ends: iso(now + 9 * H), headline: 'Winter Weather Advisory', description: '* WHAT...Snow. <img src=x onerror=1>' } }] });
        if (u.pathname === '/st') return J({ features: [{ geometry: { coordinates: [-89.35, 43.14] }, properties: { stationIdentifier: 'KMSN', name: 'Madison, Truax Field' } }] });
        if (/observations/.test(u.pathname)) return J({ properties: { timestamp: iso(Date.now() - 6e5), temperature: { value: -5 }, dewpoint: { value: -8 }, windSpeed: { value: 16 }, windDirection: { value: 270 }, windGust: { value: null }, visibility: { value: 8000 }, textDescription: 'Light Snow' } });
        if (u.pathname === '/f') return J({}, 500);
        if (u.pathname === '/fh') return J({ properties: { periods: Array.from({ length: 156 }, (_, i) => ({ startTime: iso(now + i * H), endTime: iso(now + (i + 1) * H), temperature: 20 + i % 9, probabilityOfPrecipitation: { value: i === 5 ? 75 : 10 }, windDirection: 'W', windSpeed: '10 mph', shortForecast: i === 5 ? 'Snow' : 'Cloudy' })) } });
      }
      return u.origin === new URL(base).origin && !/^\/(p|api)\//.test(u.pathname) ? r.continue() : r.abort();
    });
    await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => typeof ASKT !== 'undefined' && typeof NOWX !== 'undefined');
    const tools = await p.evaluate(() => ASKT.TOOLS), web = { type: 'web_search_20260318', name: 'web_search', max_uses: 9, allowed_callers: ['direct'] };
    let r = await ask(tools.concat([web, { name: 'run_code', description: 'x', input_schema: { type: 'object' } }, { type: 'bash_20250124', name: 'bash' }, Object.assign({}, tools[0], { description: 'y'.repeat(4000) })]));
    assert.equal(r.status, 200); assert.deepEqual(r.body.tools.map(t => t.name), tools.map(t => t.name).concat('web_search')); assert.equal(r.body.tools.at(-1).max_uses, 3); assert.equal(r.body.max_tokens, 8000); assert.deepEqual(r.body.tools[0], tools[0]);
    r = await ask([{ name: 'run_code', description: 'x', input_schema: { type: 'object' } }]); assert.equal(r.body.tools, undefined); ok('The Worker passes on the app\'s five lookups and web search, and nothing else', tools.map(t => t.name).join(', '));

    const go = (q) => p.evaluate(async q => { claudeServerKey = true; geocode = async () => ({ lat: '43.0731', lon: '-89.4012' }); currentLat = '43.1117'; currentLon = '-88.4993'; _lastLoc = 'Oconomowoc, WI'; locTimezone = 'America/Chicago'; SCREEN.capture = async () => ({ text: 'THE SCREEN ' + q, images: [] }); const notes = [], el = document.getElementById('chatMessages'), mo = new MutationObserver(() => { const t = (el.lastElementChild || {}).textContent || ''; if (/Looking up/.test(t) && notes.at(-1) !== t) notes.push(t); }); mo.observe(el, { childList: true, subtree: true, characterData: true }); document.getElementById('chatInput').value = q; await sendChatMessage(); await new Promise(z => setTimeout(z, 30)); mo.disconnect(); const m = [...document.querySelectorAll('#chatMessages .chat-msg')].at(-1); return { text: m.innerText || m.textContent, html: m.innerHTML, notes }; }, q);
    script = [reply([{ type: 'thinking', thinking: 'They want Madison.', signature: 'SIG==' }, { type: 'text', text: 'Let me check.' }, { type: 'tool_use', id: 'tu1', name: 'place_weather', input: { place: 'Madison, WI', hours: 8 } }, { type: 'tool_use', id: 'tu2', name: 'no_such', input: {} }], 'tool_use'), reply([{ type: 'text', text: 'Snow in Madison about <b>75%</b> likely.' }], 'end_turn')];
    r = await go('Will it snow in Madison?');
    assert.equal(bodies.length, 2); assert.deepEqual(bodies[0].tools.map(t => t.name), tools.map(t => t.name)); const last = bodies[1].messages.slice(-2);
    assert.deepEqual(last[0], { role: 'assistant', content: [{ type: 'thinking', thinking: 'They want Madison.', signature: 'SIG==' }, { type: 'text', text: 'Let me check.' }, { type: 'tool_use', id: 'tu1', name: 'place_weather', input: { place: 'Madison, WI', hours: 8 } }, { type: 'tool_use', id: 'tu2', name: 'no_such', input: {} }] });
    assert.deepEqual(last[1].content.map(c => [c.type, c.tool_use_id, !!c.is_error]), [['tool_result', 'tu1', false], ['tool_result', 'tu2', true]]); const t = last[1].content[0].content;
    assert.match(t, /Winter Weather Advisory, until /); assert.match(t, /Madison, Truax Field \(KMSN, 5 mi away\).*23°F, dew point 18°F, wind from 270° at 10 mph, visibility 5 mi, Light Snow/); assert.match(t, /The daily forecast could not be read/); assert.match(t, /\| 25 \| 75% \| W 10 mph \| Snow/); assert.equal((t.match(/ \| W 10 mph \| /g) || []).length, 8);
    assert.match(r.html, /Let me check\.(<\/p>\s*<p>|(<br\s*\/?>\s*)+)Snow in Madison about <(b|strong)>75%<\/(b|strong)> likely\./); assert.match(r.text, /Looked up the forecast for Madison, WI$/); assert.ok(r.notes.some(x => /Looking up the forecast for Madison, WI/.test(x)), JSON.stringify(r.notes)); assert.ok(!/<img/.test(r.html)); ok('A question about another place: asked for, fetched, handed back whole and answered; the source that failed is named', t.length + ' characters');

    bodies.length = 0; script = Array.from({ length: 4 }, (_, i) => reply([0, 1].map(j => ({ type: 'tool_use', id: 'u' + i + j, name: 'place_weather', input: { place: 'Madison, WI', hours: 1 } })), 'tool_use')).concat(reply([{ type: 'text', text: 'Done.' }], 'end_turn')); r = await go('Again and again');
    const got = bodies.at(-1).messages.filter(m => Array.isArray(m.content)).flatMap(m => m.content).filter(c => c.type === 'tool_result'); assert.equal(got.length, 8); assert.equal(got.filter(c => c.is_error).length, 2); assert.match(got.at(-1).content, /No more lookups/); assert.equal((r.text.match(/the forecast for Madison/g) || []).length, 1); ok('Six lookups to a question at most, and each named once');

    const first = bodies[0].messages; assert.ok(!first.some((m, i) => i < first.length - 1 && /THE SCREEN/.test(JSON.stringify(m)))); assert.match(first[0].content, /^USER QUESTION: Will it snow in Madison\?/); assert.match(JSON.stringify(first.at(-1)), /THE SCREEN Again/); ok('An earlier question is sent again without the screen it was asked over');

    bodies.length = 0; script = [{ status: 400, body: '{"error":{"message":"tools.0.input_schema: not supported"}}' }, reply([{ type: 'text', text: 'From the screen.' }], 'end_turn')]; r = await go('Old service'); assert.equal(bodies[1].tools, undefined); assert.match(r.text, /From the screen\.[\s\S]*lookups were not accepted/); ok('A service that will not take the lookups still answers from the screen');
    assert.deepEqual(errors, []); console.log('  ' + n + ' checks passed');
  } finally { globalThis.fetch = real; await browser.close(); }
})().catch(e => { console.log('  FAIL  ' + String(e && e.message || e).slice(0, 1200)); process.exit(1); });
