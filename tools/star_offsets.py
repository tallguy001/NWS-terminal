#!/usr/bin/env python3
"""Measures how far NOAA STAR's GOES-19 cloud-type and fire pictures sit from where they belong, for app.js (ST_FIX).

    python3 tools/star_offsets.py [YYYYDDDHHMM]            measure one scan (default: about an hour ago) and print the table
    python3 tools/star_offsets.py --check [YYYYDDDHHMM]    measure and compare with the table in app.js; exit 1 on drift

Needs Pillow and numpy (pip install pillow numpy), and reaches cdn.star.nesdis.noaa.gov directly.

The radar screen redraws STAR's pictures from the satellite's own scan grid (the GOES-R fixed grid). True colour (GeoColor)
lands where it should, to well under a kilometre. The cloud-type (DayNightCloudMicroCombo) and fire (FireTemperature)
pictures do not: each regional crop and each size of them is shifted by its own amount, up to about 3 km, the same at
every scan. The borders NOAA draws into each picture move with it, so they show the shift: for each straight stretch of
state line (a meridian or a parallel), this finds the drawn line across it and compares where it is with where the grid
says it should be. The same is done on the true-colour picture of the same crop and size, and the difference is the
shift of the picture itself, free of how NOAA happens to draw a line onto pixels. The table gives it in that picture's
own pixels, right and down; the app adds it when it reads a pixel.
"""
import io, os, re, sys, time, math, urllib.request
import numpy as np
from PIL import Image

X0, Y0, D = -0.10136, 0.12824, 28e-6          # the lower 48's picture, full size: top-left corner (radians) and pixel
REQ, RPOL, H, E2 = 6378137.0, 6356752.31414, 42164160.0, 0.0066943800229
SEC = {'umv': (1540, 44), 'cgl': (2338, 58), 'ne': (3000, 52), 'se': (2425, 900), 'smv': (1743, 824), 'sp': (1015, 845),
       'sr': (299, 653), 'nr': (837, 79), 'pnw': (201, 128), 'psw': (66, 378)}
SIZES = {'CONUS': (1250, 2500), 'sector': (600, 1200)}
PRODS = ('DayNightCloudMicroCombo', 'FireTemperature')
# straight state lines: (longitude, lat from, lat to) and (latitude, lon from, lon to)
MER = [(-87.5266, 38.0, 41.7), (-94.6086, 37.1, 39.0), (-80.5195, 40.7, 41.9), (-109.0452, 31.4, 36.9), (-111.0467, 42.1, 44.9),
       (-103.064, 32.1, 36.4), (-114.04, 37.1, 41.9), (-117.04, 46.5, 48.9), (-109.05, 37.1, 40.9), (-75.79, 38.5, 39.7),
       (-100.0, 34.6, 36.4), (-120.0, 39.1, 41.9), (-94.043, 31.2, 32.9), (-104.05, 41.1, 44.9), (-102.05, 37.1, 39.9)]
PAR = [(42.4925, -90.5, -87.9), (43.5, -96.3, -91.3), (40.0, -101.9, -95.4), (37.0, -113.9, -94.7), (39.722, -80.4, -75.9),
       (42.0, -123.9, -111.1), (45.935, -103.9, -96.7), (45.0, -110.9, -104.1), (34.995, -90.2, -84.4), (41.0, -111.0, -102.1),
       (42.0, -79.7, -75.4), (31.0, -91.6, -85.1), (33.0, -94.0, -91.2), (36.5, -94.6, -90.2), (32.0, -106.6, -103.1),
       (36.54, -83.6, -76.0), (43.0, -104.0, -98.5), (49.0, -122.0, -95.2)]


def fixed(lat, lon):
    """Longitude and latitude to GOES-East fixed-grid scan angles (the grid is centred on 75.0 W)."""
    la, lo = math.radians(lat), math.radians(lon + 75.0)
    pc = math.atan((RPOL ** 2 / REQ ** 2) * math.tan(la))
    rc = RPOL / math.sqrt(1 - E2 * math.cos(pc) ** 2)
    sx, sy, sz = H - rc * math.cos(pc) * math.cos(lo), -rc * math.cos(pc) * math.sin(lo), rc * math.sin(pc)
    return math.asin(-sy / math.sqrt(sx * sx + sy * sy + sz * sz)), math.atan(sz / sx)


def fetch(prod, area, w, stamp):
    h = w * 3 // 5 if area == 'CONUS' else w
    path = ('CONUS/' if area == 'CONUS' else 'SECTOR/%s/' % area) + '%s/%s_GOES19-ABI-%s-%s-%dx%d.jpg' % (prod, stamp, area, prod, w, h)
    req = urllib.request.Request('https://cdn.star.nesdis.noaa.gov/GOES19/ABI/' + path, headers={'User-Agent': 'NWSTerminal tools/star_offsets.py'})
    with urllib.request.urlopen(req, timeout=90) as r:
        return np.asarray(Image.open(io.BytesIO(r.read())).convert('RGB')).astype(float).sum(axis=2)


def line_offset(s, area, w):
    """Median (right, down) of the drawn state lines from where the grid puts them, in this picture's pixels, and how many were found."""
    hh, ww = s.shape
    xl, yt, full = (X0, Y0, 5000) if area == 'CONUS' else (X0 + SEC[area][0] * D, Y0 - SEC[area][1] * D, 1200)
    d = full * D / w
    def peak(seg):
        i = int(np.argmax(seg)); base = np.median(seg)
        if seg[i] < max(560, base + 200): return None
        lo, hi = max(0, i - 1), min(len(seg), i + 2); q = np.clip(seg[lo:hi] - base, 0, None)
        return lo + (q * np.arange(len(q))).sum() / q.sum() if q.sum() > 0 else None
    dx, dy = [], []
    for lon, a, b in MER:
        for lat in np.linspace(a, b, 8):
            x, y = fixed(lat, lon); u, v = (x - xl) / d - 0.5, (yt - y) / d - 0.5
            if 8 < u < ww - 8 and 8 < v < hh * 0.95:
                c0, r = int(round(u)), int(round(v)); p = peak(s[r, c0 - 5:c0 + 6])
                if p is not None: dx.append(c0 - 5 + p - u)
    for lat, a, b in PAR:
        for lon in np.linspace(a, b, 10):
            x, y = fixed(lat, lon); u, v = (x - xl) / d - 0.5, (yt - y) / d - 0.5
            if 8 < u < ww - 8 and 8 < v < hh * 0.95:
                r0, c = int(round(v)), int(round(u)); p = peak(s[r0 - 5:r0 + 6, c])
                if p is not None: dy.append(r0 - 5 + p - v)
    return (float(np.median(dx)) if len(dx) >= 4 else None, len(dx)), (float(np.median(dy)) if len(dy) >= 4 else None, len(dy))


def measure(stamp):
    out = {}
    for area in ['CONUS'] + list(SEC):
        for w in SIZES['CONUS' if area == 'CONUS' else 'sector']:
            ref = line_offset(fetch('GEOCOLOR', area, w, stamp), area, w)
            for prod in PRODS:
                m = line_offset(fetch(prod, area, w, stamp), area, w)
                fx = round(m[0][0] - ref[0][0], 1) if m[0][0] is not None and ref[0][0] is not None else None
                fy = round(m[1][0] - ref[1][0], 1) if m[1][0] is not None and ref[1][0] is not None else None
                out.setdefault(prod, {})['%s%d' % (area, w)] = [fx, fy, min(m[0][1], ref[0][1]), min(m[1][1], ref[1][1])]
                print('%-24s %-6s %5d  right %5s  down %5s   (lines found: %d/%d across, %d/%d up and down)' % (prod, area, w, fx, fy, m[0][1], ref[0][1], m[1][1], ref[1][1]), file=sys.stderr)
    return out


def table(out):
    """The JS table, one for both products (they come out of one pipeline): for each crop and size, the product whose
    measurement rests on more lines; 0 where neither found enough."""
    cells = []
    for k in out[PRODS[0]]:
        best = []
        for i in (0, 1):
            cand = [out[p][k] for p in PRODS if out[p][k][i] is not None]
            best.append(max(cand, key=lambda v: v[2 + i])[i] if cand else 0)
        cells.append('%s: [%s, %s]' % (k, best[0], best[1]))
    return '  var ST_FIX = { ' + ', '.join(cells) + ' };'


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    stamp = args[0] if args else time.strftime('%Y%j%H', time.gmtime(time.time() - 3600)) + '%02d' % (5 * ((time.gmtime(time.time() - 3600).tm_min) // 5) + 1)
    out = measure(stamp)
    if '--check' not in sys.argv:
        print(table(out)); return
    src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'app.js'), encoding='utf-8').read()
    bad = 0
    m = re.search(r'var ST_FIX = \{([^}]*)\}', src)
    have = dict((k, (float(a), float(b))) for k, a, b in re.findall(r'(\w+): \[(-?[\d.]+), (-?[\d.]+)\]', m.group(1)))
    for prod in PRODS:
        for k, v in out[prod].items():
            for i in (0, 1):
                if v[i] is not None and v[2 + i] >= 8 and abs(v[i] - have[k][i]) > 0.75:
                    bad += 1; print('drift: %s %s %s now %s, table %s' % (prod, k, 'right' if i == 0 else 'down', v[i], have[k][i]))
    print('star offsets: %s' % ('%d drifted' % bad if bad else 'as in app.js'))
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
