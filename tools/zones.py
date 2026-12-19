#!/usr/bin/env python3
"""Build geo/zones/: one file a state of the Weather Service's public forecast zones, for the zone maps (v3.161.0).

The Weather Service publishes its forecast zones as a shapefile, replaced a few times a year:
    https://www.weather.gov/gis/PublicZones   (the file in use: z_16ap26.zip, 16 April 2026)

    python3 tools/zones.py z_16ap26.zip

Needs pyshp (pip install pyshp) and mapshaper (npm install mapshaper@0.6.121, run through npx; the files in geo/zones were made with 0.6.121).

What it does:
  1. Joins the parts of a zone that the file lists more than once (a zone shared by two offices is two records) into one.
  2. Simplifies the lines with mapshaper, keeping the border between two zones one line (so the simplified zones still meet
     with no gap or overlap): points closer than 250 m dropped, 400 m in Alaska (its coast alone is most of a megabyte).
  3. Splits by state and writes each as TopoJSON, quantised to 20,000 steps across the state.
  4. Gives each zone its id (WIZ065), name (n), short name where the file has a different one (s), offices (w: every office
     the file lists for it), label point (c: the file's own) and time-zone letters (tz), and each file its bounding box.
  5. Writes geo/zones/index.json: per state, the number of zones (n), the bounding box (b) and the size in KB (kb).
  6. Writes geo/zones/us.json (v3.162.0): every zone of the 50 states, DC, Puerto Rico and the Virgin Islands in one coarse file
     (points closer than 6 km dropped), for the home page's map of the country. Ids only; no names.
"""
import collections, json, os, shutil, subprocess, sys, tempfile, zipfile

import shapefile  # pyshp

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'geo', 'zones')


def mapshaper(shp, interval, outdir):
    os.makedirs(outdir, exist_ok=True)
    subprocess.run(['npx', 'mapshaper', '-i', shp, '-proj', 'wgs84',
                    '-dissolve2', 'STATE_ZONE', 'copy-fields=STATE,NAME,SHORTNAME,TIME_ZONE',
                    '-simplify', 'interval=%d' % interval, 'keep-shapes',
                    '-filter-fields', 'STATE_ZONE,STATE,NAME,SHORTNAME,TIME_ZONE',
                    '-split', 'STATE', '-o', outdir + '/', 'format=topojson', 'singles', 'quantization=20000'], check=True)


def national(shp, work):
    out = os.path.join(work, 'us')
    os.makedirs(out, exist_ok=True)
    subprocess.run(['npx', 'mapshaper', '-i', shp, '-proj', 'wgs84',
                    '-filter', '["GU","AS","MP","FM","MH","PW"].indexOf(STATE) < 0',
                    '-dissolve2', 'STATE_ZONE',
                    '-simplify', 'interval=6000', 'keep-shapes',
                    '-o', out + '/us.json', 'format=topojson', 'quantization=20000'], check=True)
    t = json.load(open(os.path.join(out, 'us.json')))
    o = list(t['objects'].values())[0]
    for g in o['geometries']:
        z = g['properties']['STATE_ZONE']
        g['id'] = z[:2] + 'Z' + z[2:]
        del g['properties']
    t['objects'] = {'zones': {'type': 'GeometryCollection', 'geometries': o['geometries']}}
    t['source'] = 'NWS public forecast zones; coarse, for the map of the country (topology kept)'
    sx, sy = t['transform']['scale']
    tx, ty = t['transform']['translate']
    xs, ys = [], []
    for a in t['arcs']:
        x = y = 0
        for q in a:
            x += q[0]; y += q[1]
            xs.append(x * sx + tx); ys.append(y * sy + ty)
    t['bbox'] = [round(min(xs), 3), round(min(ys), 3), round(max(xs), 3), round(max(ys), 3)]
    s = json.dumps(t, separators=(',', ':'))
    open(os.path.join(OUT, 'us.json'), 'w').write(s)
    return len(o['geometries']), len(s)


def main(src):
    work = tempfile.mkdtemp(prefix='zones-')
    try:
        with zipfile.ZipFile(src) as z:
            z.extractall(work)
        shp = [os.path.join(work, f) for f in os.listdir(work) if f.endswith('.shp')][0]
        stem = os.path.basename(shp)[:-4]
        r = shapefile.Reader(shp[:-4])
        cwa, ctr = collections.defaultdict(set), {}
        for x in r.records():
            k = x['STATE'] + 'Z' + x['ZONE']
            for c in str(x['CWA']).split():
                cwa[k].add(c.strip()[:3])
            ctr.setdefault(k, (round(x['LON'], 3), round(x['LAT'], 3)))
        mapshaper(shp, 250, os.path.join(work, '250'))
        mapshaper(shp, 400, os.path.join(work, '400'))
        os.makedirs(OUT, exist_ok=True)
        idx = {}
        for fn in sorted(os.listdir(os.path.join(work, '250'))):
            st = fn[:-5]
            t = json.load(open(os.path.join(work, '400' if st == 'AK' else '250', fn)))
            o = list(t['objects'].values())[0]
            geoms = []
            for g in o['geometries']:
                p = g.get('properties') or {}
                z = p['STATE_ZONE']
                zid = z[:2] + 'Z' + z[2:]
                nm, sh = (p.get('NAME') or '').strip(), (p.get('SHORTNAME') or '').strip()
                props = {'n': nm, 's': sh if sh and sh != nm else None, 'w': sorted(cwa.get(zid, [])), 'c': ctr.get(zid), 'tz': p.get('TIME_ZONE')}
                g['id'] = zid
                g['properties'] = {k: v for k, v in props.items() if v}
                geoms.append(g)
            t['objects'] = {'zones': {'type': 'GeometryCollection', 'geometries': geoms}}
            t['source'] = 'NWS public forecast zones, %s; simplified for NWS Terminal (topology kept)' % stem
            sx, sy = t['transform']['scale']
            tx, ty = t['transform']['translate']
            xs, ys = [], []
            for a in t['arcs']:
                x = y = 0
                for q in a:
                    x += q[0]; y += q[1]
                    xs.append(x * sx + tx); ys.append(y * sy + ty)
            t['bbox'] = [round(min(xs), 3), round(min(ys), 3), round(max(xs), 3), round(max(ys), 3)]
            s = json.dumps(t, separators=(',', ':'))
            open(os.path.join(OUT, st + '.json'), 'w').write(s)
            idx[st] = {'n': len(geoms), 'b': t['bbox'], 'kb': round(len(s) / 1024)}
        idx = {k: idx[k] for k in sorted(idx)}
        json.dump(idx, open(os.path.join(OUT, 'index.json'), 'w'), separators=(',', ':'))
        n, size = national(shp, work)
        print('us.json: %d zones, %d KB' % (n, round(size / 1024)))
        print('%d files, %d zones' % (len(idx), sum(v['n'] for v in idx.values())))
    finally:
        shutil.rmtree(work, ignore_errors=True)


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
