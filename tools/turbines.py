#!/usr/bin/env python3
"""Build geo/turbines.json: where the country's wind turbines stand, for taking them off the radar (v3.184.0).

A wind farm's turning blades look like weather to a radar: its own clutter filter removes what stands still, and blades do
not. The U.S. Geological Survey keeps every utility-scale turbine in the country, with its position, in the U.S. Wind
Turbine Database (public domain, a new version about four times a year):
    https://energy.usgs.gov/uswtdb/   (the file in use: uswtdb_V9_1_20260928.csv, 28 September 2026: 77,839 turbines)

    python3 tools/turbines.py uswtdbCSV.zip        (or the .csv itself)

What it writes: the squares of a 0.01 degree grid (about 1.1 km north to south, 0.8 km east to west at 45 N) that hold at
least one turbine, as rows of latitude. Turbines under 40 m to the blade tip (a few hundred, at schools and farms) are left
out: a radar's lowest beam clears them. A square is named by floor(latitude / 0.01) and floor(longitude / 0.01).

    { "source": "...", "step": 0.01, "turbines": 77547, "squares": 43000,
      "rows": [[4341, [-8848, 1, 1, 3]], ...] }   each row: its latitude number, then the first longitude number and the
                                                  steps from each square to the next one east of it

tests/check_static.cjs holds the file to this shape and to a size, and tests/check_clutter.cjs to the wind farms it must hold.
"""
import csv, io, json, math, os, sys, zipfile

STEP = 0.01
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'geo', 'turbines.json')


def rows_of(path):
    if path.lower().endswith('.zip'):
        z = zipfile.ZipFile(path)
        name = [n for n in z.namelist() if n.lower().endswith('.csv')][0]
        return name, list(csv.DictReader(io.TextIOWrapper(z.open(name), encoding='utf-8-sig')))
    return os.path.basename(path), list(csv.DictReader(open(path, encoding='utf-8-sig')))


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    name, rows = rows_of(sys.argv[1])
    cells, kept = {}, 0
    for r in rows:
        try:
            la, lo = float(r['ylat']), float(r['xlong'])
        except (KeyError, ValueError):
            continue
        try:
            if float(r.get('t_ttlh') or 'nan') < 40:
                continue
        except ValueError:
            pass
        kept += 1
        cells.setdefault(math.floor(la / STEP), set()).add(math.floor(lo / STEP))
    out_rows = []
    for la in sorted(cells):
        xs = sorted(cells[la])
        out_rows.append([la, [xs[0]] + [b - a for a, b in zip(xs, xs[1:])]])
    doc = {'source': 'U.S. Geological Survey, U.S. Wind Turbine Database (' + name + '), public domain',
           'step': STEP, 'turbines': kept, 'squares': sum(len(v) for v in cells.values()), 'rows': out_rows}
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(doc, f, separators=(',', ':'))
    print('%s: %d turbines in %d squares, %d rows, %.0f KB' % (os.path.relpath(OUT), kept, doc['squares'], len(out_rows), os.path.getsize(OUT) / 1024))


if __name__ == '__main__':
    main()
