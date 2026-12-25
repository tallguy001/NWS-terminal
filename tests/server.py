#!/usr/bin/env python3
"""A local stand-in for the live site, for tests.

Serves a folder as the site and answers /p/<kind>/... the way the Worker's read-only proxy does, from the same origins
(read out of that folder's _worker.js, so the two cannot drift). Every upstream answer is kept on disk by its address, so:
  - a "before" build and an "after" build drawn from the same cache folder see exactly the same data and imagery, even
    when two servers share the folder at the same moment (the first to ask fetches, the other waits and reads its copy);
  - a run asks NOAA for each thing once, however many frames use it.
Everything else the Worker does (/api/..., /push/..., GribStream) answers 404 here; the app treats that as a source being down.
The exception is a keyless Worker route listed in WORKER_ROUTES (v3.192.0: /api/wisconet, /api/records): the site's own _worker.js is run in Node
for it, once per run, and its answer is kept like any upstream one. A build whose _worker.js lacks the route gets the 404.

Usage: server.py <site root> <port> <cache dir>
"""
import fcntl
import hashlib
import json
import mimetypes
import os
import re
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import requests

ROOT, PORT, CACHE = os.path.abspath(sys.argv[1]), int(sys.argv[2]), os.path.abspath(sys.argv[3])
os.makedirs(CACHE, exist_ok=True)


def origins(root):
    """The Worker's ORIGINS table: kind -> origin."""
    src = open(os.path.join(root, '_worker.js'), encoding='utf-8').read()
    block = re.search(r'const ORIGINS = \{(.*?)\n\};', src, re.S)
    if not block:
        raise SystemExit('tests/server.py: no ORIGINS table found in _worker.js')
    return dict(re.findall(r"^\s*(\w+):\s*'(https?://[^']+)'", block.group(1), re.M))


ORIGINS = origins(ROOT)
GATE = threading.Semaphore(4)          # at most four requests to the outside at once
LOCKS, LOCKS_GUARD = {}, threading.Lock()
UA = 'NWSTerminal/3.0 (test harness)'


def upstream(url):
    key = hashlib.sha1(url.encode()).hexdigest()
    body_p, meta_p = os.path.join(CACHE, key + '.bin'), os.path.join(CACHE, key + '.json')
    with LOCKS_GUARD:
        lock = LOCKS.setdefault(key, threading.Lock())
    # two pages asking for the same thing wait for one fetch: the thread lock within this server, the file lock across servers
    with lock, open(os.path.join(CACHE, key + '.lock'), 'w') as held:
        fcntl.flock(held, fcntl.LOCK_EX)
        if os.path.exists(meta_p):
            meta = json.load(open(meta_p))
            return meta['status'], meta['type'], open(body_p, 'rb').read()
        last = None
        for attempt in range(2):        # one retry: NOAA's map servers time out now and then
            try:
                with GATE:
                    r = requests.get(url, timeout=60, headers={'User-Agent': UA})
                if r.status_code >= 500 and attempt == 0:
                    time.sleep(1.5)
                    continue
                ctype = r.headers.get('Content-Type', 'application/octet-stream')
                if r.status_code == 200:    # the body first, the note last and in one move: a reader never sees half of either
                    open(body_p, 'wb').write(r.content)
                    json.dump({'status': 200, 'type': ctype, 'url': url}, open(meta_p + '.part', 'w'))
                    os.replace(meta_p + '.part', meta_p)
                return r.status_code, ctype, r.content
            except Exception as e:      # noqa: BLE001 - any failure to reach the source is the same answer
                last = e
                time.sleep(1.5)
        raise last


WORKER_ROUTES = ('/api/wisconet', '/api/records')   # keyless routes the Worker computes; answered by running the site's own _worker.js
WORKER_JS = r"""
const fs = require('fs'), os = require('os'), path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nwst-route-')), mod = path.join(tmp, 'worker.mjs');
fs.writeFileSync(mod, fs.readFileSync(process.argv[1], 'utf8'));
globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
import('file://' + mod).then(async (W) => {
  const r = await W.default.fetch(new Request('https://nws.test' + process.argv[2]), {}, { waitUntil() {} });
  process.stdout.write(JSON.stringify({ status: r.status, body: await r.text() }));
  fs.rmSync(tmp, { recursive: true, force: true });
}).catch((e) => { process.stdout.write(JSON.stringify({ status: 502, body: JSON.stringify({ error: String(e && e.message || e).slice(0, 200) }) })); });
"""


def worker_route(path, query=''):
    """The site's own Worker answers a keyless route, once per run (the same file lock as upstream())."""
    src = open(os.path.join(ROOT, '_worker.js'), encoding='utf-8').read()
    if "'" + path + "'" not in src:
        return 404, 'application/json', b'{"error":"not available in the test server"}'
    full = path + ('?' + query if query else '')
    key = hashlib.sha1(('worker:' + full).encode()).hexdigest()
    body_p, meta_p = os.path.join(CACHE, key + '.bin'), os.path.join(CACHE, key + '.json')
    with LOCKS_GUARD:
        lock = LOCKS.setdefault(key, threading.Lock())
    with lock, open(os.path.join(CACHE, key + '.lock'), 'w') as held:
        fcntl.flock(held, fcntl.LOCK_EX)
        if os.path.exists(meta_p):
            meta = json.load(open(meta_p))
            return meta['status'], 'application/json', open(body_p, 'rb').read()
        import subprocess
        out = subprocess.run(['node', '-e', WORKER_JS, os.path.join(ROOT, '_worker.js'), full], capture_output=True, text=True, timeout=90,
                             env=dict(os.environ, NODE_USE_ENV_PROXY='1'))   # Node reads the machine's proxy only when told to
        try:
            r = json.loads(out.stdout)
        except ValueError:
            return 502, 'application/json', json.dumps({'error': (out.stderr or 'no answer')[:200]}).encode()
        body = r['body'].encode()
        if r['status'] == 200:
            open(body_p, 'wb').write(body)
            json.dump({'status': 200, 'url': path}, open(meta_p + '.part', 'w'))
            os.replace(meta_p + '.part', meta_p)
        return r['status'], 'application/json', body


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, ctype, body):
        try:
            self.send_response(code)
            self.send_header('Content-Type', ctype)
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            if self.command != 'HEAD':
                self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass                        # the page moved on to the next frame before this answer arrived

    def do_GET(self):
        path, _, query = self.path.partition('?')
        if path == '/__ping':
            return self.send(200, 'text/plain', b'ok')
        if path.startswith('/p/'):
            kind, _, rest = path[3:].partition('/')
            if kind not in ORIGINS:
                return self.send(404, 'application/json', b'{"error":"not proxied in the test server"}')
            try:
                code, ctype, body = upstream(ORIGINS[kind] + '/' + rest + ('?' + query if query else ''))
            except Exception as e:      # noqa: BLE001
                return self.send(502, 'application/json', json.dumps({'error': str(e)[:200]}).encode())
            return self.send(code, ctype, body)
        if path in WORKER_ROUTES:
            try:
                return self.send(*worker_route(path, query))
            except Exception as e:      # noqa: BLE001
                return self.send(502, 'application/json', json.dumps({'error': str(e)[:200]}).encode())
        if path == '/':
            path = '/index.html'
        f = os.path.normpath(os.path.join(ROOT, path.lstrip('/')))
        if not f.startswith(ROOT + os.sep) or not os.path.isfile(f):
            return self.send(404, 'application/json', b'{"error":"not found"}')
        self.send(200, mimetypes.guess_type(f)[0] or 'application/octet-stream', open(f, 'rb').read())

    def do_HEAD(self):                  # the app asks this way whether a picture is published yet (NOAA STAR, v3.95.0)
        self.do_GET()

    def do_POST(self):
        self.send(404, 'application/json', b'{"error":"not available in the test server"}')


ThreadingHTTPServer(('127.0.0.1', PORT), Handler).serve_forever()
