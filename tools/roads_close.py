#!/usr/bin/env python3
"""Build geo/roads/: the numbered highways of each state, for the maps close up (v3.233.0).

geo/us-overlay.json has the interstates and the longer US routes, drawn for a map of the country: around Big Sur there was no Highway 1. These are the Census Bureau's
TIGER/Line primary and secondary roads (public domain), one zip a state:
    https://www2.census.gov/geo/tiger/TIGER2025/PRISECROADS/tl_2025_06_prisecroads.zip

    python3 tools/roads_close.py <folder with the zips>

Interstates, US routes and state routes are kept, each once (tools/roads.py says how the two directions of a divided road become one line); a road known only by its street
or county name is not. Lines are thinned to 60 m. One file a state: [["i"|"u"|"s", number, [west, south, east, north], [lon, lat, step, step, ...]], ...] in
ten-thousandths of a degree. A business, spur or old alignment is a line without a number. Standard library only.
"""
import collections, glob, json, multiprocessing, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import roads as R
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'geo', 'roads')
TOL, GAP, RUN, LEAST = 0.06, 5.0, 40, 0.8   # km the thinning may move a line; km between points; points in one entry; km, the shortest line kept
DIR = r'(?:[NSEW]|NE|NW|SE|SW)'


def number(cls, name):
    """'US Hwy 101' -> '101'; 'State Rte 9A' -> '9A'; 'State Hwy 67 N' -> '67'; 'US Hwy 18 Bus' -> '~18' (a line, no marker); no number -> None."""
    if cls == 'i':
        n = R.route(name)
        return n if not n or not n.startswith('BUS') else '~' + n[3:]
    m = re.match(r'^((?:Old|Hst) )?(?:%s )?(?:US|State|St|Hst State)\b[A-Za-z ]*? ?(\d{1,4})([A-Za-z])?(?:[ /&(-](.*))?$' % DIR, name)
    if not m:
        return None
    old, num, letter, rest = m.group(1), str(int(m.group(2))), (m.group(3) or '').upper(), m.group(4) or ''
    if letter in 'NSEW':
        letter = ''
    side = old or re.search(r'\b(Bus|Byp|Alt|Spur|Loop|Trk|Truck|Scn|Conn|Old|Hst)\b', name)
    return ('~' if side else '') + num + letter


def state(path):
    st = re.search(r'_(\d\d)_prisecroads', path).group(1)
    by, every = collections.defaultdict(list), []
    for row, parts in R.read_polylines(path):
        parts = [p for p in parts if len(p) > 1]
        cls = {'I': 'i', 'U': 'u', 'S': 's'}.get(row.get('RTTYP'))
        n = cls and number(cls, row['FULLNAME'])
        for p in parts:
            xs, ys = [q[0] for q in p], [q[1] for q in p]
            every.append((n and (cls, n), (min(xs), min(ys), max(xs), max(ys), p)))
        if n:
            by[(cls, n)].extend(parts)
    out = []
    for key in sorted(by, key=lambda k: ('ius'.index(k[0]), k[1][0] == '~', int(re.sub(r'\D', '', k[1]) or 0), k[1])):
        lines = R.joined(R.one_direction(by[key]))
        if key[1][0] != '~' and len(lines) > 1:
            lines = R.filled(lines, [o for k, o in every if k != key])
        for line in lines:
            line = R.stepped(R.thinned(line, TOL), GAP)
            pts = []
            for lon, lat in line:
                q = (round(lon * 1e4), round(lat * 1e4))
                if not pts or pts[-1] != q:
                    pts.append(q)
            if len(pts) < 2 or R.length([(x / 1e4, y / 1e4) for x, y in pts]) < LEAST:
                continue
            for i in range(0, len(pts) - 1, RUN - 1):
                run = pts[i:i + RUN]
                if len(run) < 2:
                    continue
                xs, ys, d = [p[0] for p in run], [p[1] for p in run], list(run[0])
                for a, b in zip(run, run[1:]):
                    d += [b[0] - a[0], b[1] - a[1]]
                out.append([key[0], '' if key[1][0] == '~' else key[1], [min(xs), min(ys), max(xs), max(ys)], d])
    if not out:
        return st, 0, 0
    f = os.path.join(OUT, st + '.json')
    json.dump(out, open(f, 'w'), separators=(',', ':'))
    return st, len(out), os.path.getsize(f)


def index(folder):
    """index.json: each file's own box, so a map asks only for the states it shows."""
    box = {}
    for f in sorted(glob.glob(os.path.join(folder, '[0-9][0-9].json'))):
        b = [r[2] for r in json.load(open(f, encoding='utf-8'))]
        box[os.path.basename(f)[:2]] = [round(g(x[i] for x in b) / 1e4, 2) for i, g in enumerate((min, min, max, max))]
    json.dump(box, open(os.path.join(folder, 'index.json'), 'w'), separators=(',', ':'))


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    os.makedirs(OUT, exist_ok=True)
    z = sorted(glob.glob(os.path.join(sys.argv[1], 'tl_*_prisecroads.zip')), key=os.path.getsize)
    if len(sys.argv) > 2:
        z = [f for f in z if re.search(r'_(\d\d)_prisec', f).group(1) in sys.argv[2:]]
    with multiprocessing.Pool() as pool:
        for st, n, size in pool.imap_unordered(state, z):
            print(st, n, 'runs', size, 'bytes', flush=True)
    index(OUT)


if __name__ == '__main__':
    main()
