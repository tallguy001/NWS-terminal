#!/usr/bin/env python3
"""Replay service for the 14 December 2026 outbreak (audit harness, not part of the app).

  /alerts?now=<ms>                         the NWS alert feed as it stood at that moment (same shape as /alerts/active)
  /radar5070?bbox=..&size=w,h&time=<ms>    the national radar mosaic of that moment, in the app's projection (EPSG:5070),
                                           made from the Iowa Environmental Mesonet's archive (EPSG:3857) by reprojection
  /cells?now=<ms>                          the radars' storm-cell tables of that moment (IEM archive)
"""
import datetime
import hashlib
import json
import math
import os
import sys
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import cv2
import numpy as np
import requests

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8799
CACHE = os.path.join(HERE, 'replay_cache')
os.makedirs(CACHE, exist_ok=True)
UA = {'User-Agent': 'NWSTerminal-audit (severe replay)'}
ALERTS = json.load(open(os.path.join(HERE, 'replay_alerts.json')))
LOCK = threading.Lock()


def ts(s):
    return datetime.datetime.fromisoformat(s).timestamp() * 1000 if s else None


def alerts_at(now_ms):
    """What /alerts/active held at now_ms: every message sent by then, less those a later message replaced, less the ended."""
    sent = [f for f in ALERTS if ts(f['properties']['sent']) <= now_ms]
    replaced = set()
    for f in sent:
        for r in f['properties'].get('references') or []:
            replaced.add(r.get('identifier') or r.get('@id', '').split('/')[-1])
    out = []
    for f in sent:
        p = f['properties']
        if p['id'] in replaced or p['messageType'] == 'Cancel':
            continue
        end = ts(p.get('ends') or p.get('expires'))
        if end and end <= now_ms:
            continue
        out.append(f)
    return {'type': 'FeatureCollection', 'features': out, 'title': 'replay', 'updated': datetime.datetime.fromtimestamp(now_ms / 1000, datetime.timezone.utc).isoformat()}


# ---- EPSG:5070 inverse (Snyder), vectorised: the same constants as the app's HRMAP ----
A, F = 6378137.0, 1 / 298.257222101
E2 = 2 * F - F * F
E = math.sqrt(E2)
D2R = math.pi / 180


def qf(phi):
    s = np.sin(phi)
    return (1 - E2) * (s / (1 - E2 * s * s) - np.log((1 - E * s) / (1 + E * s)) / (2 * E))


def mf(phi):
    s = math.sin(phi)
    return math.cos(phi) / math.sqrt(1 - E2 * s * s)


P1, P2 = 29.5 * D2R, 45.5 * D2R
N = (mf(P1) ** 2 - mf(P2) ** 2) / (float(qf(np.float64(P2))) - float(qf(np.float64(P1))))
C = mf(P1) ** 2 + N * float(qf(np.float64(P1)))
RHO0 = A * math.sqrt(C - N * float(qf(np.float64(23 * D2R)))) / N
QP = float(qf(np.float64(math.pi / 2)))


def inv_albers(x, y):
    rho = np.sqrt(x * x + (RHO0 - y) ** 2)
    q = (C - (rho * N / A) ** 2) / N
    be = np.arcsin(np.clip(q / QP, -1, 1))
    lat = (be + (E2 / 3 + 31 * E2 * E2 / 180 + 517 * E2 ** 3 / 5040) * np.sin(2 * be) + (23 * E2 * E2 / 360 + 251 * E2 ** 3 / 3780) * np.sin(4 * be) + (761 * E2 ** 3 / 45360) * np.sin(6 * be)) / D2R
    lon = np.arctan2(x, RHO0 - y) / (N * D2R) - 96
    return lon, lat


RM = 20037508.34


def merc(lon, lat):
    return lon * RM / 180, np.log(np.tan((90 + lat) * math.pi / 360)) * RM / math.pi


def fetch_cached(url):
    key = os.path.join(CACHE, hashlib.sha1(url.encode()).hexdigest())
    if os.path.exists(key):
        return open(key, 'rb').read()
    with LOCK:
        if os.path.exists(key):
            return open(key, 'rb').read()
        last = None
        for attempt in range(4):   # the proxy drops a connection now and then
            try:
                r = requests.get(url, headers=UA, timeout=90)
                r.raise_for_status()
                break
            except Exception as e:   # noqa: BLE001
                last = e
                time.sleep(2 + 2 * attempt)
        else:
            raise last
        open(key + '.part', 'wb').write(r.content)
        os.replace(key + '.part', key)
        return r.content


def radar5070(bbox, size, t_ms):
    x0, y0, x1, y1 = bbox
    w, h = size
    t = datetime.datetime.fromtimestamp(t_ms / 1000, datetime.timezone.utc)
    t = t.replace(minute=t.minute - t.minute % 5, second=0, microsecond=0)
    xs = x0 + (np.arange(w) + 0.5) * (x1 - x0) / w
    ys = y1 - (np.arange(h) + 0.5) * (y1 - y0) / h
    X, Y = np.meshgrid(xs, ys)
    lon, lat = inv_albers(X, Y)
    mx, my = merc(lon, lat)
    bx0, bx1, by0, by1 = float(mx.min()), float(mx.max()), float(my.min()), float(my.max())
    padx, pady = (bx1 - bx0) * 0.01, (by1 - by0) * 0.01
    bx0, bx1, by0, by1 = bx0 - padx, bx1 + padx, by0 - pady, by1 + pady
    sw = int(min(2400, max(256, w * 1.5)))
    sh = int(min(2400, max(256, sw * (by1 - by0) / (bx1 - bx0))))
    url = ('https://mesonet.agron.iastate.edu/cgi-bin/wms/nexrad/n0q-t.cgi?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=nexrad-n0q-wmst&STYLES=&SRS=EPSG:3857'
           '&BBOX=%.0f,%.0f,%.0f,%.0f&WIDTH=%d&HEIGHT=%d&FORMAT=image/png&TRANSPARENT=true&TIME=%s' % (bx0, by0, bx1, by1, sw, sh, t.strftime('%Y-%m-%dT%H:%M:00Z')))
    src = cv2.imdecode(np.frombuffer(fetch_cached(url), np.uint8), cv2.IMREAD_UNCHANGED)
    if src is None:
        raise RuntimeError('the archive sent no picture')
    if src.ndim == 2:
        src = cv2.cvtColor(src, cv2.COLOR_GRAY2BGRA)
    elif src.shape[2] == 3:
        src = cv2.cvtColor(src, cv2.COLOR_BGR2BGRA)
    mapx = ((mx - bx0) / (bx1 - bx0) * sw - 0.5).astype(np.float32)
    mapy = ((by1 - my) / (by1 - by0) * sh - 0.5).astype(np.float32)
    out = cv2.remap(src, mapx, mapy, cv2.INTER_NEAREST, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))
    ok, png = cv2.imencode('.png', out)
    return png.tobytes()


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def out(self, code, ctype, body):
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        u = urllib.parse.urlparse(self.path)
        q = dict(urllib.parse.parse_qsl(u.query))
        try:
            if u.path == '/alerts':
                return self.out(200, 'application/geo+json', json.dumps(alerts_at(float(q['now']))).encode())
            if u.path == '/radar5070':
                return self.out(200, 'image/png', radar5070([float(v) for v in q['bbox'].split(',')], [int(v) for v in q['size'].split(',')], float(q['time'])))
            if u.path == '/cells':
                t = datetime.datetime.fromtimestamp(float(q['now']) / 1000, datetime.timezone.utc)
                return self.out(200, 'application/json', fetch_cached('https://mesonet.agron.iastate.edu/geojson/nexrad_attr.geojson?valid=' + t.strftime('%Y-%m-%dT%H:%M:00Z')))
            if u.path == '/ping':
                return self.out(200, 'text/plain', b'ok')
            return self.out(404, 'text/plain', b'no')
        except Exception as e:   # noqa: BLE001
            return self.out(500, 'text/plain', str(e).encode())


if __name__ == '__main__':
    ThreadingHTTPServer(('127.0.0.1', PORT), H).serve_forever()
