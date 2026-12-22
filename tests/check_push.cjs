'use strict';
/* The phone notifications' timer run (v3.172.0): the Worker's own code with made-up storage, feeds and clock, no network.
   One run is woken by the timer and looks again at 20, 40, 60 and 80 seconds. A warning the weather wire has first is sent once,
   with the office's own words; the NWS feed's copy of it, a look later, is not sent again; a raised one is, once. */
const fs = require('fs'), os = require('os'), path = require('path'), { webcrypto } = require('crypto');
const SITE = path.resolve(process.argv[2] || path.join(__dirname, '..')), results = [], ok = (n, x) => { results.push(true); console.log('  ok    ' + n + (x ? ': ' + x : '')); }, bad = (n, x) => { results.push(false); console.log('  FAIL  ' + n + (x ? ': ' + x : '')); };
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nwst-push-')), file = path.join(dir, 'worker.mjs'); fs.copyFileSync(path.join(SITE, '_worker.js'), file);
  const worker = (await import('file://' + file)).default, real = { now: Date.now, st: globalThis.setTimeout, fetch: globalThis.fetch };
  let clock = Date.UTC(2026, 11, 22, 21, 40, 5); Date.now = () => clock;
  globalThis.setTimeout = (f, ms) => { if (ms > 1000 && ms <= 90000) { return real.st(() => { clock += ms; f(); }, 0); } return real.st(f, 0); };   // a wait passes at once, and the clock with it
  AbortSignal.timeout = () => new AbortController().signal;
  const locks = {}; globalThis.caches = { default: { match: async k => (locks[k.url] > clock ? new Response('1') : undefined), put: async (k, r) => { locks[k.url] = clock + 1000 * +(/max-age=(\d+)/.exec(r.headers.get('Cache-Control')) || [0, 0])[1]; } } };
  const kp = await webcrypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']), b64 = b => Buffer.from(b).toString('base64url');
  const store = {}, env = { PUSH: { get: async (k, t) => (store[k] == null ? null : t === 'json' ? JSON.parse(store[k]) : store[k]), put: async (k, v) => { store[k] = v; writes++; } } };
  let writes = 0;
  const places = [{ n: 'Oconomowoc, WI', la: 43.1117, lo: -88.4993, home: true }, { n: 'Boston, MA', la: 42.3601, lo: -71.0589 }];
  store.subs = JSON.stringify({ dev1: { ep: 'https://web.push.apple.com/x', k: { p256dh: b64(await webcrypto.subtle.exportKey('raw', kp.publicKey)), auth: b64(webcrypto.getRandomValues(new Uint8Array(16))) }, places, on: { warn: true, watch: true, spc: false, rain: false }, tz: 'America/Chicago' } });
  const start = clock, S = { wireAt: start + 25000, feedAt: start + 55000, raisedAt: Infinity }, sentAt = [], bodies = [], asked = { wire: 0, feed: 0, text: 0 };
  let TXT = '000\nWFUS53 KMKX 222140\nTORMKX\nWIC133-222225-\n/O.NEW.KMKX.TO.W.0042.261222T2140Z-261222T2225Z/\n\nThe National Weather Service in Milwaukee/Sullivan has issued a\n\n* Tornado Warning for...\n  Waukesha County in southeastern Wisconsin...\n\n* Until 425 PM CST.\n\n* At 340 PM CST, a tornado was located over Concord, moving east at\n  35 mph.\n\n&&\n\nTORNADO...RADAR INDICATED\n\n$$\n';
  const ring = [[-88.8, 42.95], [-88.8, 43.3], [-88.25, 43.3], [-88.25, 42.95], [-88.8, 42.95]], ends = new Date(Date.UTC(2026, 11, 22, 22, 25)).toISOString();
  const alert = (id, up) => ({ properties: { id, status: 'Actual', messageType: up ? 'Update' : 'Alert', event: 'Tornado Warning', ends, expires: ends, description: TXT, references: up ? [{ identifier: 'urn:a' }].concat(up > 1 ? [{ identifier: 'urn:b' }] : []) : [], parameters: { VTEC: ['/O.' + (up ? 'CON' : 'NEW') + '.KMKX.TO.W.0042.261222T2140Z-261222T2225Z/'], tornadoDetection: [up ? 'OBSERVED' : 'RADAR INDICATED'] } } });
  globalThis.fetch = async (u, o) => { u = String(u && u.url || u); const J = x => new Response(JSON.stringify(x), { headers: { 'Content-Type': 'application/json' } });
    if (/sbw\.geojson/.test(u)) { asked.wire++; return J({ features: clock >= S.wireAt ? [{ properties: { status: 'NEW', phenomena: 'TO', significance: 'W', eventid: S.testOn ? 43 : 42, expire_utc: ends, product_id: S.testOn ? '20261222' + new Date(clock - 60000).toISOString().slice(11, 16).replace(':', '') + '-KMKX-WFUS53-TORMKX' : '202612222140-KMKX-WFUS53-TORMKX' }, geometry: { type: 'MultiPolygon', coordinates: [[ring]] } }] : [] }); }
    if (/nwstext/.test(u)) { asked.text++; return new Response(TXT); }
    if (/alerts\/active\?point=43\.1/.test(u)) { asked.feed++; return J({ features: S.raised2 && clock >= S.raised2 ? [alert('urn:c', 2)] : clock >= S.raisedAt ? [alert('urn:b', 1)] : clock >= S.feedAt ? [alert('urn:a')] : [] }); }
    if (/alerts\/active/.test(u)) { asked.feed++; return J({ features: [] }); }
    if (/web\.push\.apple/.test(u)) { sentAt.push((clock - start) / 1000); bodies.push(o.body.length); return new Response('', { status: 201 }); }
    return new Response('', { status: 404 }); };
  const tick = async () => JSON.parse(await (await worker.fetch(new Request('https://nws4.pages.dev/push/tick', { method: 'POST' }), env, {})).text());
  const a = await tick();
  if (a.ok && a.looks === 4 && sentAt.length === 1 && sentAt[0] <= 45) ok('A warning on the wire is sent at the next look', 'on the wire at 25 s, sent at ' + sentAt[0] + ' s'); else bad('A warning on the wire is sent at the next look', JSON.stringify([a, sentAt]));
  if (asked.wire === 5 && asked.feed === 4 && asked.text === 1) ok('One run asks little', 'the wire 5 times, the feed twice for each of 2 places, one text'); else bad('One run asks little', JSON.stringify(asked));
  const st = JSON.parse(store.sent).dev1.a, keys = Object.keys(st); if (keys.some(k => /^v:KMKX\.TO\.0042@/.test(k)) && keys.some(k => /^urn:a@/.test(k)) && sentAt.length === 1) ok('The feed\'s copy of it is not sent again'); else bad('The feed\'s copy of it is not sent again', JSON.stringify([keys, sentAt]));
  if (!keys.some(k => /42\.36/.test(k))) ok('A place outside the polygon gets nothing'); else bad('A place outside the polygon gets nothing', keys.join());
  const early = await tick(); if (early.skipped) ok('A second run on top of the first is refused'); else bad('A second run on top of the first is refused', JSON.stringify(early));
  clock = start + 120000; S.raisedAt = clock + 5000; await tick(); if (sentAt.length === 2) ok('A tornado then seen on the ground is sent once more', 'at ' + sentAt[1] + ' s'); else bad('A tornado then seen on the ground is sent once more', JSON.stringify(sentAt));
  clock = start + 240000; S.raised2 = clock; await tick(); if (sentAt.length === 2) ok('Its later updates, no stronger, are not'); else bad('Its later updates, no stronger, are not', JSON.stringify(sentAt));
  TXT = TXT.replace('/O.NEW.', '/T.NEW.').replace('0042', '0043'); S.wireAt = 0; S.testOn = true; clock = start + 360000; const n1 = sentAt.length; await tick(); if (sentAt.length === n1) ok('A test on the wire is not sent'); else bad('A test on the wire is not sent', JSON.stringify(sentAt)); S.testOn = false; clock += 40000;
  const w0 = writes; clock = start + 480000; await tick(); if (writes === w0) ok('A run with nothing new writes nothing'); else bad('A run with nothing new writes nothing', (writes - w0) + ' writes');
  globalThis.setTimeout = real.st; Date.now = real.now; globalThis.fetch = real.fetch; fs.rmSync(dir, { recursive: true, force: true });
  if (results.includes(false)) { console.log('FAIL'); process.exitCode = 1; } else console.log(results.length + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
