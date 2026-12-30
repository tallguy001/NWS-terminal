#!/usr/bin/env python3
"""Build geo/lakes/: the inland lakes and reservoirs of each state, for the maps close up (v3.230.0).

geo/na-base.json has Natural Earth's lakes, drawn for a map of the continent: up close Florida's were blobs and most of Wisconsin's were not there. These are the
U.S. Geological Survey's 1:1,000,000-scale waterbodies (National Atlas, public domain):
    https://prd-tnm.s3.amazonaws.com/StagedProducts/Small-scale/data/Hydrography/wtrbdyp010g.shp_nt00886.tar.gz

    python3 tools/lakes.py <folder with wtrbdyp010g.shp>

Needs mapshaper (run through npx). Lakes and reservoirs of 0.6 square miles or more, the Great Lakes left out; points closer than 60 m dropped. One file a state:
[[name, square miles, [west, south, east, north], [ring, ...]], ...], the largest first, a ring being whole numbers of a thousandth of a degree: lon, lat, then steps.
"""
import json, os, re, shutil, subprocess, sys, tempfile
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'geo', 'lakes')
GREAT = ('Lake Superior', 'Lake Michigan', 'Lake Huron', 'Lake Erie', 'Lake Ontario', 'Lake Saint Clair', 'Green Bay', 'Georgian Bay')
def main(src):
    tmp = os.path.join(tempfile.mkdtemp(), 'l.json'); shp = os.path.join(src, 'wtrbdyp010g.shp')
    subprocess.run(['npx', '--yes', 'mapshaper@0.6.121', shp, '-filter', 'Area_sq_mi >= 0.6 && /^(Lake|Reservoir)/.test(Feature) && !/Dry|Intermittent/.test(Feature)', '-simplify', 'interval=60', 'keep-shapes', '-filter-fields', 'Name,Area_sq_mi,State_FIPS', '-o', tmp, 'format=geojson', 'precision=0.00001'], check=True)
    by = {}
    for f in json.load(open(tmp))['features']:
        p, g = f['properties'], f['geometry']
        if not g or p['Name'] in GREAT or not p['State_FIPS']: continue
        rings = []; W, S, E, N = 1e9, 1e9, -1e9, -1e9
        for poly in (g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]):
            for r in poly:
                q = [(round(x * 1000), round(y * 1000)) for x, y in r]; q = [a for i, a in enumerate(q) if not i or a != q[i - 1]]
                if len(q) < 4: continue
                o = [q[0][0], q[0][1]]
                for a, b in zip(q, q[1:]): o += [b[0] - a[0], b[1] - a[1]]
                rings.append(o); W = min(W, *[a[0] for a in q]); E = max(E, *[a[0] for a in q]); S = min(S, *[a[1] for a in q]); N = max(N, *[a[1] for a in q])
        for st in (set(re.findall(r'\d\d', p['State_FIPS'])) if rings else ()): by.setdefault(st, []).append([   # a lake on a border is in both states' files
            (p['Name'] or '').strip(), round(p['Area_sq_mi'], 1), [W, S, E, N], rings])
    shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT); tot = 0
    for st, l in sorted(by.items()):
        l.sort(key=lambda x: -x[1]); t = json.dumps(l, separators=(',', ':')); open(os.path.join(OUT, st + '.json'), 'w').write(t); tot += len(t)
    json.dump(sorted(by), open(os.path.join(OUT, 'index.json'), 'w'), separators=(',', ':')); print(len(by), 'states', sum(map(len, by.values())), 'lakes', tot // 1024, 'KB')
main(sys.argv[1])
