#!/usr/bin/env python3
"""
Terrain shading for the regional maps (v3.90.0).

The maps lay a grey hillshade over the land so that a field of colour reads as country, not as a flat fill. The shading
is the USGS National Map's "Shaded Relief Only" layer (public domain). The app does not ask USGS for it live: a map would
then depend on a tile server that was found to have holes at its closer zooms (zoom 9 and up, west of 90 W, Nov 2026).
This script reads the zoom-8 tiles for the lower 48 once and writes the shading into the repository in the app's own
projection, as small tiles the app draws straight onto the map:

  geo/relief/<south>_<west>.webp   one 2 x 2 degree square, 360 x 360 pixels, grey, mid-grey where the land is flat
  geo/relief/index.json            { deg, px, tiles: ["42_-90", ...] }: the squares that exist (open water has none)

Mid-grey is the neutral value of the "overlay" blend the map uses, so flat land keeps its colour exactly and only slopes
are lit or shaded. Alaska, Hawaii and Puerto Rico are not covered; maps there stay flat, as before.

Run from the repository root:  python3 tools/relief.py            (fetch what is missing from the cache, then build)
                               python3 tools/relief.py --build    (build from the cache only)
The tile cache is kept outside the repository (RELIEF_CACHE, default ../relief-cache). About 1,100 small requests.
"""
import io, json, math, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image

UA = 'NWS-Terminal terrain build (personal weather app; one pass over zoom 8)'
SRC = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSShadedReliefOnly/MapServer/tile/{z}/{y}/{x}'
CACHE = os.environ.get('RELIEF_CACHE', os.path.join('..', 'relief-cache'))
OUT = os.path.join('geo', 'relief')
Z = 8
W, S, E, N = -126, 24, -66, 50      # the lower 48, on even degrees
DEG, PPD = 2, 180                   # square size in degrees; pixels per degree (zoom 8 is about 182 a degree of longitude)
LIGHT, DEPTH, REACH = 4.0, 96, 45   # the source is nearly white where flat (252 of 255): lit slopes have 3 steps of room and are
                                    # stretched; shadow runs deep, so it is eased in: gentle hills still show, mountains do not go black
QUALITY = 58


def mx(lon): return (lon + 180) / 360 * 2 ** Z * 256
def my(lat):
    r = math.radians(lat)
    return (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * 2 ** Z * 256


X0, X1 = int(mx(W) // 256), int((mx(E) - 1e-6) // 256)
Y0, Y1 = int(my(N) // 256), int((my(S) - 1e-6) // 256)


def fetch_one(t):
    x, y = t
    path = os.path.join(CACHE, f'{Z}_{y}_{x}.jpg'); miss = path + '.404'
    if os.path.exists(path) or os.path.exists(miss): return 0
    for attempt in range(3):
        try:
            req = urllib.request.Request(SRC.format(z=Z, y=y, x=x), headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=30) as r: data = r.read()
            with open(path, 'wb') as f: f.write(data)
            return 1
        except urllib.error.HTTPError as e:
            if e.code == 404:
                open(miss, 'w').close(); return 0      # open water: the cache has no tile there
            time.sleep(1.5 * (attempt + 1))
        except Exception:
            time.sleep(1.5 * (attempt + 1))
    return -1


def fetch():
    os.makedirs(CACHE, exist_ok=True)
    todo = [(x, y) for y in range(Y0, Y1 + 1) for x in range(X0, X1 + 1)]
    with ThreadPoolExecutor(6) as ex: res = list(ex.map(fetch_one, todo))
    print(f'tiles: {len(todo)} wanted, {res.count(1)} fetched now, {res.count(-1)} failed')
    return res.count(-1) == 0


def build():
    cols, rows = X1 - X0 + 1, Y1 - Y0 + 1
    mos = np.zeros((rows * 256, cols * 256), np.uint8); have = np.zeros((rows * 256, cols * 256), bool); n = 0
    for y in range(Y0, Y1 + 1):
        for x in range(X0, X1 + 1):
            p = os.path.join(CACHE, f'{Z}_{y}_{x}.jpg')
            if not os.path.exists(p): continue
            a = np.asarray(Image.open(p).convert('L').resize((256, 256)))
            mos[(y - Y0) * 256:(y - Y0 + 1) * 256, (x - X0) * 256:(x - X0 + 1) * 256] = a
            have[(y - Y0) * 256:(y - Y0 + 1) * 256, (x - X0) * 256:(x - X0 + 1) * 256] = True; n += 1
    if not n: sys.exit('no tiles in the cache: run without --build first')
    hist = np.bincount(mos[have], minlength=256); flat = int(hist.argmax())     # flat land is the commonest grey by far
    print(f'mosaic {mos.shape[1]} x {mos.shape[0]} from {n} tiles; flat land is grey {flat}')
    # Web Mercator rows and columns to plain latitude and longitude (the regional maps are linear in both)
    ow, oh = (E - W) * PPD, (N - S) * PPD
    sy = np.array([my(N - (j + 0.5) / PPD) - Y0 * 256 - 0.5 for j in range(oh)]); sx = np.array([mx(W + (i + 0.5) / PPD) - X0 * 256 - 0.5 for i in range(ow)])
    y0 = np.clip(np.floor(sy).astype(int), 0, mos.shape[0] - 2); fy = np.clip(sy - y0, 0, 1)[:, None].astype(np.float32)
    x0 = np.clip(np.floor(sx).astype(int), 0, mos.shape[1] - 2); fx = np.clip(sx - x0, 0, 1)[None, :].astype(np.float32)
    out = np.empty((oh, ow), np.float32); ok = np.empty((oh, ow), bool)
    for a in range(0, oh, 600):                                                  # in bands, to keep the memory small
        b = min(oh, a + 600); r0, r1 = mos[y0[a:b]].astype(np.float32), mos[y0[a:b] + 1].astype(np.float32)
        band = r0 * (1 - fy[a:b]) + r1 * fy[a:b]
        out[a:b] = band[:, x0] * (1 - fx) + band[:, x0 + 1] * fx
        ok[a:b] = have[y0[a:b]][:, x0] & have[y0[a:b] + 1][:, x0 + 1]
    d = out - flat
    d = np.sign(d) * np.maximum(np.abs(d) - 1, 0)                                # one grey step either side of flat is the source's JPEG grain, not terrain
    g = np.where(d >= 0, 128 + d * LIGHT, 128 - DEPTH * (1 - np.exp(d / REACH)))
    g = np.where(ok, np.clip(g, 0, 255), 128).astype(np.uint8)
    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        if f.endswith('.webp'): os.remove(os.path.join(OUT, f))
    names, size, px = [], 0, DEG * PPD
    for lat in range(S, N, DEG):
        for lon in range(W, E, DEG):
            r, c = (N - lat - DEG) * PPD, (lon - W) * PPD
            sq, k = g[r:r + px, c:c + px], ok[r:r + px, c:c + px]
            if k.mean() < 0.02 or sq[k].std() < 1.2: continue                    # open water, or land with no relief to draw
            buf = io.BytesIO(); Image.fromarray(sq, 'L').save(buf, 'WEBP', quality=QUALITY, method=6)
            name = f'{lat}_{lon}'
            with open(os.path.join(OUT, name + '.webp'), 'wb') as f: f.write(buf.getvalue())
            names.append(name); size += buf.tell()
    json.dump({'source': 'USGS The National Map, Shaded Relief Only (public domain), zoom 8', 'deg': DEG, 'px': px, 'west': W, 'south': S, 'east': E, 'north': N, 'tiles': names},
              open(os.path.join(OUT, 'index.json'), 'w'), separators=(',', ':'))
    print(f'wrote {len(names)} squares, {size / 1e6:.1f} MB, to {OUT}')


if __name__ == '__main__':
    if '--build' not in sys.argv and not fetch(): sys.exit('some tiles failed: run again to retry them')
    build()
