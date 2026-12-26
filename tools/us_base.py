#!/usr/bin/env python3
"""
The ground of Terminal TV's national map (v3.209.0).

One picture of the lower 48 with southern Canada, Mexico and the seas round them, shaded from real heights, in the same
projection and scale as the app's national frame (HRMAP._geom.usView: EPSG:5070, 1000 x 640 units), so the app lays its
states, fronts and radar straight on it. The picture reaches well past that frame on every side: the map fills whatever
shape the screen is, a wide television or an upright iPad.

  geo/us-base.webp     the picture; the box it covers, in the frame's own units, is BOX below and NATMAP.BOX in tv.js

Heights: NOAA's ETOPO1 (ice surface, one arc-minute; public domain), read once from NOAA NCEI's image service.
Outlines and lakes: the app's own geo/na-base.json (Natural Earth, public domain) and geo/us-counties-10m.json (US Census).
Quiet on purpose. The country is lit a little brighter than its neighbours, and nothing on it is bright enough to be
taken for radar.

Run from the repository root:  python3 tools/us_base.py          (needs numpy, opencv-python and Pillow)
The heights are kept outside the repository (BASE_CACHE, default ../us-base-cache).
"""
import json, math, os, urllib.request
import cv2
import numpy as np
from PIL import Image

BOX = (-300, -310, 1300, 960)      # x0, y0, x1, y1 in the national frame's units
SCALE = 1.75                       # picture pixels to a unit
OUT = os.path.join('geo', 'us-base.webp')
CACHE = os.environ.get('BASE_CACHE', os.path.join('..', 'us-base-cache'))
LON0, LAT0, LON1, LAT1 = -180, 2, -10, 82
SRC = 'https://gis.ngdc.noaa.gov/arcgis/rest/services/DEM_mosaics/ETOPO1_ice_surface/ImageServer/exportImage'

# ---- EPSG:5070, as in app.js ----
A, F = 6378137.0, 1 / 298.257222101
E2 = 2 * F - F * F; E = math.sqrt(E2); D2R = math.pi / 180
def qf(p):
    s = np.sin(p); return (1 - E2) * (s / (1 - E2 * s * s) - np.log((1 - E * s) / (1 + E * s)) / (2 * E))
def mf(p): return math.cos(p) / math.sqrt(1 - E2 * math.sin(p) ** 2)
P1, P2 = 29.5 * D2R, 45.5 * D2R
N = (mf(P1) ** 2 - mf(P2) ** 2) / (qf(P2) - qf(P1)); C = mf(P1) ** 2 + N * qf(P1); RHO0 = A * math.sqrt(C - N * qf(23 * D2R)) / N
def albers(lon, lat):
    rho = A * np.sqrt(np.maximum(0, C - N * qf(np.asarray(lat) * D2R))) / N; th = N * (np.asarray(lon) + 96) * D2R
    return rho * np.sin(th), RHO0 - rho * np.cos(th)
def inverse(x, y):
    rho = np.sqrt(x * x + (RHO0 - y) ** 2); q = (C - (rho * N / A) ** 2) / N; be = np.arcsin(np.clip(q / qf(math.pi / 2), -1, 1))
    return np.arctan2(x, RHO0 - y) / (N * D2R) - 96, (be + (E2 / 3 + 31 * E2 * E2 / 180) * np.sin(2 * be) + (23 * E2 * E2 / 360) * np.sin(4 * be)) / D2R

# ---- the national frame, as viewFor() makes it for 1000 x 640 ----
W, H = 1000, 640
a, b, t, l = albers(-124.8, 24.5), albers(-66.9, 24.5), albers(-96, 49.4), albers(-124.8, 49)
minX, maxX, maxY, minY = min(a[0], l[0]), b[0], t[1], min(a[1], b[1])
mpp = max((maxX - minX) / (W - 30), (maxY - minY) / (H - 96)); cx = round((minX + maxX) / 2); cy = round((minY + maxY) / 2 + 14 * mpp)
PW, PH = round((BOX[2] - BOX[0]) * SCALE), round((BOX[3] - BOX[1]) * SCALE)
def to_px(lon, lat):
    x, y = albers(lon, lat); return ((x - cx) / mpp + W / 2 - BOX[0]) * SCALE, (H / 2 - (y - cy) / mpp - BOX[1]) * SCALE

def heights():
    os.makedirs(CACHE, exist_ok=True); path = os.path.join(CACHE, 'etopo1.npy')
    if os.path.exists(path): return np.load(path)
    rows = []   # in bands, from the north: the service sends at most 4,100 rows at a time
    for top in range(LAT1, LAT0, -40):
        raw = os.path.join(CACHE, f'etopo1-{top}.tif')
        if not os.path.exists(raw):
            urllib.request.urlretrieve(SRC + f'?bbox={LON0},{top - 40},{LON1},{top}&bboxSR=4326&imageSR=4326&size={(LON1 - LON0) * 60},2400&format=tiff&pixelType=S16&interpolation=RSP_BilinearInterpolation&f=image', raw)
        z = cv2.imread(raw, cv2.IMREAD_UNCHANGED); assert z is not None and z.shape == (2400, (LON1 - LON0) * 60), 'the heights did not come back whole'
        rows.append(z.astype(np.float32))
    z = np.concatenate(rows); np.save(path, z); return z

def mask(polys):   # antialiased, even-odd: drawn at 16 sub-steps a pixel
    m = np.zeros((PH * 2, PW * 2), np.uint8)
    for rings in polys:
        pts = [np.round(np.stack(to_px(np.array(r)[:, 0], np.array(r)[:, 1]), 1) * 2 * 16).astype(np.int32) for r in rings if len(r) > 2]
        one = np.zeros_like(m); cv2.fillPoly(one, pts, 255, cv2.LINE_AA, 4); m = np.maximum(m, one)
    return cv2.resize(m, (PW, PH), interpolation=cv2.INTER_AREA).astype(np.float32) / 255

def states():
    j = json.load(open(os.path.join('geo', 'us-counties-10m.json'))); s, tr = j['transform']['scale'], j['transform']['translate']; arcs = []
    for arc in j['arcs']:
        q = np.cumsum(np.array(arc), 0); arcs.append(q * s + tr)
    out = []
    for g in j['objects']['states']['geometries']:
        if g['id'] in ('02', '15') or int(g['id']) >= 57 or not g.get('arcs'): continue
        for poly in (g['arcs'] if g['type'] == 'MultiPolygon' else [g['arcs']]):
            out.append([np.concatenate([(arcs[~k][::-1] if k < 0 else arcs[k])[1 if n else 0:] for n, k in enumerate(ring)]) for ring in poly])
    return out

def hexc(h): return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], np.float32)
def ramp(v, stops):   # v -> colour, straight lines between the stops
    xs = [s[0] for s in stops]; cs = np.stack([hexc(s[1]) for s in stops]); return np.stack([np.interp(v, xs, cs[:, k]) for k in range(3)], -1).astype(np.float32)

def main():
    z = heights(); base = json.load(open(os.path.join('geo', 'na-base.json')))
    X, Y = np.meshgrid((np.arange(PW) + 0.5) / SCALE + BOX[0], (np.arange(PH) + 0.5) / SCALE + BOX[1])
    lon, lat = inverse((X - W / 2) * mpp + cx, (H / 2 - Y) * mpp + cy)
    e = cv2.remap(z, ((lon - LON0) * 60 - 0.5).astype(np.float32), ((LAT1 - lat) * 60 - 0.5).astype(np.float32), cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    foreign = mask([[np.array(r).reshape(-1, 2) / 100] for c in base['land'] for r in c[1]]); us = mask(states())
    big = []   # a reservoir a pixel or two wide is a speck at this scale: only lakes of about 250 square miles or more
    for k in base['lakes']:
        rings = [np.array(r).reshape(-1, 2) / 1000 for r in k[4]]; x, y = to_px(rings[0][:, 0], rings[0][:, 1])
        if abs(np.dot(x, np.roll(y, 1)) - np.dot(y, np.roll(x, 1))) / 2 * (mpp / SCALE / 1609.34) ** 2 >= 250: big.append(rings)
    lakes = mask(big)
    # na-base.json has Canada, Mexico, Cuba and the Bahamas. Alaska, Central America, the other islands and Greenland are taken from the heights themselves
    far = ((lat < 24.2) | ((lon < -129.5) & (lat > 54)) | ((lon > -75) & (lat > 59.5))) & (foreign < 0.5)
    foreign = np.maximum(foreign, cv2.GaussianBlur((far & (e > 0)).astype(np.float32), (0, 0), 0.6))
    land = np.maximum(us, foreign) * (1 - lakes); home = np.clip(us * (1 - lakes), 0, 1)
    # light from the north-west, and a softer one from the west and the north so that no range goes flat; heights drawn 14 times up
    cell = mpp / SCALE; h = np.where(land > 0.5, np.maximum(e, 0), 0).astype(np.float32); h = cv2.GaussianBlur(h, (0, 0), 0.7)
    gx = cv2.Sobel(h, cv2.CV_32F, 1, 0, ksize=3) / (8 * cell) * 14; gy = cv2.Sobel(h, cv2.CV_32F, 0, 1, ksize=3) / (8 * cell) * 14
    n = np.sqrt(gx * gx + gy * gy + 1); shade = 0
    for az, alt, w in ((315, 45, 0.6), (270, 50, 0.2), (0, 50, 0.2)):
        r, s = math.radians(az), math.radians(alt); lx, ly, lz = math.sin(r) * math.cos(s), -math.cos(r) * math.cos(s), math.sin(s); shade = shade + w * ((-gx * lx - gy * ly + lz) / n) / lz
    lit = shade - 1   # 0 where flat, up on the lit side, down on the dark
    ground = ramp(h, [(0, '#263B52'), (300, '#2B4157'), (900, '#32485C'), (1800, '#3D5265'), (3000, '#4E6273'), (4200, '#687A88')])
    abroad = ramp(h, [(0, '#16243A'), (900, '#1A2A40'), (2400, '#223247'), (4200, '#2E3E52')])
    ground = ground * (1 + np.where(lit > 0, lit * 0.74, lit * 0.66)[..., None]); abroad = abroad * (1 + (lit * 0.34)[..., None])
    sea = ramp(np.where(land > 0.5, 0, np.minimum(e, 0)), [(-5500, '#071427'), (-3000, '#081830'), (-1000, '#0A1D39'), (-200, '#0C2342'), (0, '#0E2849')]); sea = cv2.GaussianBlur(sea, (0, 0), 2.2)
    out = sea * (1 - land[..., None]) + (abroad * (1 - home[..., None]) + ground * home[..., None]) * land[..., None]
    # a little depth where the land meets the water
    edge = cv2.GaussianBlur(land, (0, 0), 5.0); out = out * (1 - (0.30 * edge * (1 - land))[..., None])
    out = out + np.random.default_rng(1).normal(0, 0.55, out.shape[:2])[..., None]   # a trace of grain, so that the deep water does not band
    Image.fromarray(np.clip(out + 0.5, 0, 255).astype(np.uint8)).save(OUT, quality=93, method=6)
    print(OUT, PW, 'x', PH, os.path.getsize(OUT) // 1024, 'KB', 'frame', cx, cy, round(mpp, 2))

if __name__ == '__main__': main()
