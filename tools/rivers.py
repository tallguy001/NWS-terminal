#!/usr/bin/env python3
"""Build geo/rivers/: the named rivers and larger creeks of each state, for the maps close up (v3.233.0).

The U.S. Geological Survey's 1:1,000,000-scale streams (National Atlas, public domain):
    https://prd-tnm.s3.amazonaws.com/StagedProducts/Small-scale/data/Hydrography/streaml010g.shp_nt00885.tar.gz

    python3 tools/rivers.py <folder with streaml010g.shp>

A stream is kept in a state when it is named and at least 12 miles of it are there (three times that in Alaska). Points closer than 90 m to the line are dropped (270 m in Alaska). One file a state, the longest first:
[[name, miles, [west, south, east, north], [lon, lat, step, step, ...]], ...] in ten-thousandths of a degree. Canals and pipelines are left out. Standard library only.
"""
import collections, json, mmap, os, struct, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import roads as R
from roads_close import index
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'geo', 'rivers')
LEAST, TOL, RUN = 12.0, 0.09, 60


def chains(segs):
    """Segments that share an end, made into single lines."""
    at = collections.defaultdict(list)
    for i, s in enumerate(segs):
        at[s[0]].append(i); at[s[-1]].append(i)
    used, out = set(), []
    for i in range(len(segs)):
        if i in used:
            continue
        used.add(i); line = list(segs[i])
        for _ in range(2):
            while True:
                k = next((j for j in at[line[-1]] if j not in used), None)
                if k is None:
                    break
                used.add(k); s = segs[k]
                line += (s if s[0] == line[-1] else s[::-1])[1:]
            line.reverse()
        out.append(line)
    return out


def main(src):
    os.makedirs(OUT, exist_ok=True)
    m = lambda e: mmap.mmap(os.open(os.path.join(src, 'streaml010g.' + e), os.O_RDONLY), 0, prot=mmap.PROT_READ)
    dbf, shp, shx = m('dbf'), m('shp'), m('shx')
    n, head, width = struct.unpack('<IHH', dbf[4:12]); off, at, o = {}, 32, 1
    while dbf[at] != 0x0D:
        off[dbf[at:at + 11].split(b'\0')[0].decode()] = (o, dbf[at + 16]); o += dbf[at + 16]; at += 32
    by, miles = collections.defaultdict(list), collections.Counter()
    for i in range(n):
        base = head + i * width; f = lambda k: dbf[base + off[k][0]: base + off[k][0] + off[k][1]].decode('latin1').strip()
        name = f('Name')
        if not name or 'Canal' in f('Feature') or 'Pipeline' in f('Feature') or 'Canal' in name or 'Ditch' in name:
            continue
        p = struct.unpack('>I', shx[100 + 8 * i:104 + 8 * i])[0] * 2 + 8; parts, count = struct.unpack('<ii', shp[p + 36:p + 44]); starts = list(struct.unpack('<%di' % parts, shp[p + 44:p + 44 + 4 * parts])) + [count]
        xy = struct.unpack('<%dd' % (2 * count), shp[p + 44 + 4 * parts:p + 44 + 4 * parts + 16 * count])
        for st in f('State_FIPS').replace('-', ' ').replace(',', ' ').split():
            if len(st) == 2 and st.isdigit():
                miles[(st, name)] += float(f('Length_mi') or 0)
                for a, b in zip(starts, starts[1:]):
                    if b - a > 1:
                        by[(st, name)].append([(round(xy[2 * j], 5), round(xy[2 * j + 1], 5)) for j in range(a, b)])
    states = collections.defaultdict(list)
    for key, segs in by.items():
        far = 3 if key[0] == '02' else 1   # Alaska: coarser, and only the longer ones
        if miles[key] < LEAST * far:
            continue
        for line in chains(segs):
            pts = []
            for lon, lat in R.thinned(line, TOL * far):
                q = (round(lon * 1e4), round(lat * 1e4))
                if not pts or pts[-1] != q:
                    pts.append(q)
            for i in range(0, len(pts) - 1, RUN - 1):
                run = pts[i:i + RUN]
                if len(run) < 2:
                    continue
                xs, ys, d = [p[0] for p in run], [p[1] for p in run], list(run[0])
                for a, b in zip(run, run[1:]):
                    d += [b[0] - a[0], b[1] - a[1]]
                states[key[0]].append([key[1], round(miles[key]), [min(xs), min(ys), max(xs), max(ys)], d])
    for st, L in sorted(states.items()):
        L.sort(key=lambda r: -r[1]); f = os.path.join(OUT, st + '.json'); json.dump(L, open(f, 'w', encoding='utf-8'), separators=(',', ':'), ensure_ascii=False); print(st, len({r[0] for r in L}), 'streams', os.path.getsize(f), 'bytes')
    index(OUT)


if __name__ == '__main__':
    main(sys.argv[1]) if len(sys.argv) == 2 else sys.exit(__doc__)
