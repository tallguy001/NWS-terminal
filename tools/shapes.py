#!/usr/bin/env python3
"""Build geo/shapes/: one file a state of its counties and its own outline, for the regional weather maps (v3.228.0).

geo/us-counties-10m.json is drawn for a map of the country: up close Tampa Bay is a dozen straight lines. These are the Census Bureau's cartographic boundaries
at 1:500,000 (public domain), cut to the shoreline, the Great Lakes' included:
    https://www2.census.gov/geo/tiger/GENZ2021/shp/cb_2021_us_county_500k.zip

    python3 tools/shapes.py cb_2021_us_county_500k.zip

The 2021 file, not a later one: from 2022 the Census Bureau has Connecticut's planning regions in place of its counties, and the Weather Service still warns by the counties.

Needs mapshaper (npm install mapshaper@0.6.121, run through npx). Points closer than 90 m are dropped (350 m in Alaska), all states at once, so that neighbours still
meet; then one TopoJSON a state: objects "counties" (id: FIPS, name) and "states" (id: the state's FIPS). geo/shapes/index.json has each file's bounding box.
"""
import json, os, shutil, subprocess, sys, tempfile, zipfile
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'geo', 'shapes')
def main(src):
    t = tempfile.mkdtemp(); zipfile.ZipFile(src).extractall(t); shp = [os.path.join(t, f) for f in os.listdir(t) if f.endswith('.shp')][0]
    shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT); box = {}
    for where, gap in (('STATEFP != "02"', 90), ('STATEFP == "02"', 350)):
        d = tempfile.mkdtemp()
        subprocess.run(['npx', 'mapshaper', shp, '-filter', where, '-simplify', 'interval=%d' % gap, 'keep-shapes', '-clean', '-each', 'id=GEOID,name=NAME', '-filter-fields', 'STATEFP,id,name', '-split', 'STATEFP', '-o', d, 'format=shapefile'], check=True, stderr=subprocess.DEVNULL)
        for f in sorted(f for f in os.listdir(d) if f.endswith('.shp')):
            st = f.split('.')[0]; out = os.path.join(OUT, st + '.json')
            subprocess.run(['npx', 'mapshaper', os.path.join(d, f), '-rename-layers', 'counties', '-dissolve', 'STATEFP', '+', 'name=states', '-each', 'id=STATEFP', 'target=states', '-o', out, 'target=counties,states', 'format=topojson', 'quantization=60000', 'bbox', 'id-field=id', 'drop-table'][:-1], check=True, stderr=subprocess.DEVNULL)
            j = json.load(open(out)); box[st] = [round(v, 2) for v in j['bbox']]
            for o in j['objects'].values():
                for g in o['geometries']: g['properties'] = {'name': g['properties']['name']} if 'name' in g.get('properties', {}) else {}
            json.dump(j, open(out, 'w'), separators=(',', ':'))
    json.dump(box, open(os.path.join(OUT, 'index.json'), 'w'), separators=(',', ':'))
    print(len(box), 'files,', sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT)) // 1000, 'KB')
main(sys.argv[1])
