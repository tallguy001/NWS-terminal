/* NWS Terminal service worker: push alerts (v3.83.0) and, since v3.197.0, a copy of the app itself for when there is no signal.
   The copy is a fallback and nothing more. Every request still goes to the network first; the copy answers only when the network fails, or has
   given nothing for eight seconds. Three files are kept: the page, app.js and app.css, always of one version (the page names the other two, and is
   kept only once both are in). A file the server marks no-store (an old server answering for a new version, for a few seconds of each release) is
   never kept. No weather goes through here: KEEP in app.js saves the last forecast, with its time.
   A push carries { title, body, tag, url, renotify, sticky, ts }, encrypted for this device. */
var SHELL = 'nwst-shell-1', WAIT = 8000;
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

function keepPage(res) {   // the page just served, kept with the two files it names
  return res.text().then(function (t) {
    var need = (t.match(/\/app\.(?:js|css)\?v=[\d.]+/g) || []).filter(function (x, i, a) { return a.indexOf(x) === i; }); if (need.length !== 2) return;
    return caches.open(SHELL).then(function (c) {
      return Promise.all(need.map(function (u) {
        return c.match(u).then(function (has) { return has || fetch(u).then(function (r) { if (!r.ok || r.redirected || /no-store/.test(r.headers.get('Cache-Control') || '')) throw new Error('not kept'); return c.put(u, r); }); });
      })).then(function () { return c.put('/', new Response(t, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': res.headers.get('Content-Security-Policy') || '', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-NWST-Kept': '1' } })); })
        .then(function () { return c.keys(); }).then(function (K) { return Promise.all(K.map(function (q) { var p = new URL(q.url), n = p.pathname + p.search; return n === '/' || need.indexOf(n) >= 0 ? null : c.delete(q); })); });
    });
  }).catch(function () { /* the copy from before stays */ });
}
function orKept(e, key, after) {   // the network's answer; the copy when it fails or keeps us waiting
  var net = fetch(e.request), kept = function () { return caches.open(SHELL).then(function (c) { return c.match(key); }); };
  var good = net.then(function (r) { if (r.status >= 500) throw new Error('HTTP ' + r.status); return r; });
  if (after) e.waitUntil(good.then(function (r) { return r.ok && !r.redirected ? after(r.clone()) : null; }, function () { return null; }));
  var slow = new Promise(function (go) { setTimeout(go, WAIT); }).then(kept).then(function (c) { return c || net; });
  return Promise.race([good, slow]).catch(function () { return kept().then(function (c) { return c || net; }); });
}
self.addEventListener('fetch', function (e) {
  var r = e.request, u; if (r.method !== 'GET') return; try { u = new URL(r.url); } catch (x) { return; } if (u.origin !== self.location.origin) return;
  if (r.mode === 'navigate' && (u.pathname === '/' || u.pathname === '/index.html')) e.respondWith(orKept(e, '/', keepPage));
  else if (/^\/app\.(js|css)$/.test(u.pathname) && /^\?v=[\d.]+$/.test(u.search)) e.respondWith(orKept(e, u.pathname + u.search));
});

self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'NWS Terminal', {
    body: d.body || '', tag: d.tag || undefined, renotify: !!(d.tag && d.renotify), requireInteraction: !!d.sticky,
    icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', timestamp: d.ts || Date.now(), data: { url: d.url || '/' }
  }));
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin);
  if (url.origin !== self.location.origin) url = new URL('/', self.location.origin);
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (new URL(c.url).origin !== url.origin) continue;
      return c.focus().then(function (w) { (w || c).postMessage({ nwsOpen: url.hash }); return w; });
    }
    return self.clients.openWindow(url.href);
  }));
});
