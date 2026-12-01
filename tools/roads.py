#!/usr/bin/env python3
"""Rebuilds the interstates in geo/us-overlay.json from the Census Bureau's TIGER/Line primary roads file.

    python3 tools/roads.py tl_2025_us_primaryroads.zip [geo/us-overlay.json]

The zip is https://www2.census.gov/geo/tiger/TIGER2025/PRIMARYROADS/tl_2025_us_primaryroads.zip (public domain, 38 MB;
next year's file has next year in its name). Only the roads of class "i" are rebuilt. The cities are written back exactly
as they were, and so are the US routes, less any stretch that has become an interstate since the file was last built:
a freeway that was US 41 and is now I-41 is drawn once, as I-41. Standard library only.

What the Census file holds and what the maps need are not the same thing, so:
  - A divided highway is two lines there, one for each direction. One is kept: lines are taken longest first, and the
    stretches of a later line that run beside one already kept for the same route are dropped (within NEAR, or within
    WIDE where the two directions part company for a while and come back together, as on a mountain grade).
  - A stretch that carries two routes is there once under each name, which is what the maps want (I-41 and I-94 both
    get the road between Milwaukee and the Illinois line).
  - HOV lanes, express lanes and the like carry their route's number with a word after it ("I- 95 Hov"). They are read
    as the route itself, so the ones beside the main road drop out as its second line, and the ones that are the main
    road under another label stay ("I- 5 Scn" is the only I-5 there is north of Redding, California).
  - Business loops are kept as lines without a number a shield could carry ("BUS85"), as they were before.
  - Here and there a stretch of an interstate is in the file only under its other name (I-840 west of Nashville is
    "State Rte 840", the Baltimore Harbor Tunnel is "Harbor Tunnel Throughway"). Where a route's line stops and starts
    again within FILL, and a road of another name runs from one end to the other, that road fills the break.
  - The lines are thinned to TOLERANCE, then given a point at least every MAX_GAP: the app places a route's shield at one
    of its points, and decides whether a stretch is in the picture by its points, so a long straight road needs them.
  - Each route is cut into runs of at most RUN points, so a map draws the runs near it and not a whole coast-to-coast road.
"""
import collections
import json
import math
import re
import struct
import sys
import zipfile

NEAR = 0.40        # km: two lines for one route closer than this are the two directions of one road
WIDE = 1.20        # km: ... or this, where the second line leaves the first and comes back to it. Not more: the two
                   # legs of the New Jersey Turnpike are both I-95 and run about 2 km apart
FILL = 8.0         # km: a break in a route up to this long is looked for under the road's other name
BRIDGE = 1.0       # km: a break up to this long with nothing to fill it is an interchange, and is drawn straight across
STEP = 0.10        # km: spacing of the points lines are compared at
SLACK = 0.05       # km: how far past the end of a kept line still counts as beside it
JOIN = 0.60        # km: stretches of a route whose ends are this close are one line
TOLERANCE = 0.25   # km: the thinning may move a line this far (the file's own grid is 0.001 degrees, about 0.1 km)
MAX_GAP = 6.0      # km between points on a straight road
RUN = 12           # points in one entry of the file
MIN_ROAD = 1.0     # km: a finished line shorter than this is left out
SAME_ROAD = 1.5    # km: a US route this close to a new interstate, with no interstate there before, has become that interstate


def read_polylines(zip_path):
    """(attributes, [[(lon, lat), ...], ...]) for each record of the polyline shapefile in the zip."""
    z = zipfile.ZipFile(zip_path)
    dbf = z.read(next(n for n in z.namelist() if n.endswith('.dbf')))
    shp = z.read(next(n for n in z.namelist() if n.endswith('.shp')))
    count, header, width = struct.unpack('<IHH', dbf[4:12])
    fields, at = [], 32
    while dbf[at] != 0x0D:
        fields.append((dbf[at:at + 11].split(b'\0')[0].decode(), dbf[at + 16]))
        at += 32
    pos = 100
    for i in range(count):
        rec, o, row = dbf[header + i * width: header + (i + 1) * width], 1, {}
        for name, n in fields:
            row[name] = rec[o:o + n].decode('utf-8', 'replace').strip()
            o += n
        words = struct.unpack('>I', shp[pos + 4:pos + 8])[0]
        body = shp[pos + 8: pos + 8 + words * 2]
        pos += 8 + words * 2
        if struct.unpack('<i', body[:4])[0] != 3:
            continue
        parts, points = struct.unpack('<ii', body[36:44])
        starts = list(struct.unpack('<%di' % parts, body[44:44 + 4 * parts])) + [points]
        xy = struct.unpack('<%dd' % (2 * points), body[44 + 4 * parts: 44 + 4 * parts + 16 * points])
        yield row, [[(xy[2 * j], xy[2 * j + 1]) for j in range(starts[p], starts[p + 1])] for p in range(parts)]


def route(fullname):
    """'I- 94' -> '94'; 'I- 35 E' -> '35E'; 'E I- 10' -> '10'; 'I- 85 Bus' -> 'BUS85'; 'I- 95 Hov' -> '95'; unreadable -> None."""
    m = re.match(r'^(?:[NSEW] )?I- -?(H-?\d+|\d{1,3})(?: ?([A-Z]))?(?: (.*))?$', fullname)
    if not m:
        return None
    num, letter, rest = m.group(1).replace('-', ''), m.group(2) or '', m.group(3) or ''
    if re.match(r'^Bus\b', rest) and not letter:
        return 'BUS' + num
    if letter and not rest and ((num == '35' and letter in 'EW') or (num == '69' and letter in 'ECW')):
        return num + letter                     # the routes that split in two
    return num                                  # a direction of travel, a lane, a spur: the route itself


def km(a, b):
    return math.hypot((b[0] - a[0]) * math.cos(math.radians((a[1] + b[1]) / 2)) * 111.32, (b[1] - a[1]) * 110.57)


def length(line):
    return sum(km(a, b) for a, b in zip(line, line[1:]))


def stepped(line, step):
    """The line with points added so that none are more than step apart."""
    out = [line[0]]
    for a, b in zip(line, line[1:]):
        n = int(km(a, b) / step)
        for k in range(1, n + 1):
            f = k / (n + 1)
            out.append((a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f))
        out.append(b)
    return out


class Kept:
    """The points of the lines kept so far for one route, on a grid. Each point knows how far along its line it is from
    the line's nearer end, because "beside a kept line" must not include "past the end of one": a road that carries on
    where a kept line stops is new road, however close to that end it starts. A place past the end of a line is further
    from every point of the line than that point is from the end; a place beside the line is not. That is the test."""
    CELL = 0.01   # degrees: at least 0.7 km across anywhere in the country

    def __init__(self):
        self.cells = collections.defaultdict(list)

    def add(self, line):
        along = [0.0]
        for a, b in zip(line, line[1:]):
            along.append(along[-1] + km(a, b))
        for p, d in zip(line, along):
            self.cells[(int(p[0] // self.CELL), int(p[1] // self.CELL))].append((p[0], p[1], min(d, along[-1] - d)))

    def beside(self, p, reach):
        span = int(reach / 0.7) + 1
        cx, cy = int(p[0] // self.CELL), int(p[1] // self.CELL)
        for i in range(cx - span, cx + span + 1):
            for j in range(cy - span, cy + span + 1):
                for q in self.cells.get((i, j), ()):
                    d = km(p, q)
                    if d <= reach and d <= q[2] + SLACK:
                        return True
        return False


def one_direction(lines):
    """The lines of one route with the second direction of each divided stretch taken out."""
    kept, seen = [], Kept()
    for line in sorted(lines, key=length, reverse=True):
        pts = stepped(line, STEP)
        new = [not seen.beside(p, NEAR) for p in pts]
        i, n, runs = 0, len(pts), []
        while i < n:
            if not new[i]:
                i += 1
                continue
            j = i
            while j + 1 < n and new[j + 1]:
                j += 1
            run = pts[i:j + 1]
            # a stretch that left the kept line and came back to it is the other direction on its own alignment
            if length(run) > SLACK and not all(seen.beside(p, WIDE) for p in run[::3]):
                runs.append(run)
            i = j + 1
        for r in runs:
            seen.add(r)
            kept.append(r)
    return kept


def joined(lines):
    """Stretches whose ends meet, made into single lines."""
    lines = [list(x) for x in lines]
    merged = True
    while merged:
        merged = False
        for i in range(len(lines)):
            for j in range(len(lines)):
                if i == j:
                    continue
                a, b = lines[i], lines[j]
                if km(a[-1], b[0]) <= JOIN:
                    lines[i] = a + b
                elif km(a[-1], b[-1]) <= JOIN:
                    lines[i] = a + b[::-1]
                elif km(a[0], b[0]) <= JOIN:
                    lines[i] = a[::-1] + b
                else:
                    continue
                del lines[j]
                merged = True
                break
            if merged:
                break
    return lines


def other_name(a, b, gap, others):
    """The road from a to b among those without an interstate's name, when one runs from the one to the other."""
    path = None
    for west, south, east, north, pts in others:
        if not (west - 0.01 <= a[0] <= east + 0.01 and south - 0.01 <= a[1] <= north + 0.01 and
                west - 0.01 <= b[0] <= east + 0.01 and south - 0.01 <= b[1] <= north + 0.01):
            continue
        ia = min(range(len(pts)), key=lambda k: km(a, pts[k]))
        ib = min(range(len(pts)), key=lambda k: km(b, pts[k]))
        if km(a, pts[ia]) > 0.15 or km(b, pts[ib]) > 0.15:
            continue
        cand = pts[ia:ib + 1] if ia <= ib else pts[ib:ia + 1][::-1]
        if length(cand) <= 1.3 * gap + 0.3 and (path is None or length(cand) < length(path)):
            path = cand
    return path


def filled(lines, others):
    """Breaks in a route closed: with the road under its other name where the file has one, straight across a short one."""
    lines = [list(x) for x in lines]
    while True:
        breaks = sorted((km(lines[i][a], lines[j][b]), i, j, a, b) for i in range(len(lines)) for j in range(i + 1, len(lines))
                        for a in (0, -1) for b in (0, -1) if JOIN < km(lines[i][a], lines[j][b]) <= FILL)
        for gap, i, j, a, b in breaks:              # the closest pair of ends that something fills
            path = other_name(lines[i][a], lines[j][b], gap, others)
            if path is None and gap <= BRIDGE:
                path = []
            if path is not None:
                first = lines[i] if a == -1 else lines[i][::-1]      # first ends at the break, second starts at it
                second = lines[j] if b == 0 else lines[j][::-1]
                lines[i] = first + path + second
                del lines[j]
                break
        else:
            return lines


def thinned(line, tol):
    """Douglas-Peucker: the fewest of the line's points that keep it within tol of where it was."""
    c = math.cos(math.radians(sum(p[1] for p in line) / len(line)))
    xy = [(p[0] * c * 111.32, p[1] * 110.57) for p in line]
    keep, stack = [False] * len(line), [(0, len(line) - 1)]
    keep[0] = keep[-1] = True
    while stack:
        a, b = stack.pop()
        if b <= a + 1:
            continue
        (ax, ay), (bx, by) = xy[a], xy[b]
        dx, dy = bx - ax, by - ay
        d2 = dx * dx + dy * dy
        far, at = -1.0, -1
        for i in range(a + 1, b):
            px, py = xy[i]
            if d2 == 0:
                d = math.hypot(px - ax, py - ay)
            else:
                t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / d2))
                d = math.hypot(px - ax - t * dx, py - ay - t * dy)
            if d > far:
                far, at = d, i
        if far > tol:
            keep[at] = True
            stack.append((a, at))
            stack.append((at, b))
    return [p for p, k in zip(line, keep) if k]


def build(zip_path):
    by_route = collections.defaultdict(list)
    left_out = collections.Counter()
    others = []                                 # the roads without an interstate's name: (west, south, east, north, points)
    for row, parts in read_polylines(zip_path):
        if row.get('RTTYP') != 'I':
            for p in parts:
                if len(p) > 1:
                    xs, ys = [q[0] for q in p], [q[1] for q in p]
                    others.append((min(xs), min(ys), max(xs), max(ys), p))
            continue
        r = route(row['FULLNAME'])
        if r is None:
            left_out[row['FULLNAME']] += 1
            continue
        by_route[r].extend(p for p in parts if len(p) > 1)
    roads = []
    order = lambda r: (not r[0].isdigit(), int(re.sub(r'\D', '', r) or 0), r)
    for r in sorted(by_route, key=order):
        for line in filled(joined(one_direction(by_route[r])), others):
            line = stepped(thinned(line, TOLERANCE), MAX_GAP)
            ints = []
            for lon, lat in line:
                q = (round(lon * 1000), round(lat * 1000))
                if not ints or ints[-1] != q:
                    ints.append(q)
            if len(ints) < 2 or length([(x / 1000, y / 1000) for x, y in ints]) < MIN_ROAD:
                continue
            for i in range(0, len(ints) - 1, RUN - 1):       # runs share their end points, so the line has no breaks
                run = ints[i:i + RUN]
                if len(run) > 1:
                    roads.append(['i', r, [v for q in run for v in q]])
    return roads, left_out


def spread(roads, step=0.3):
    """The points of the roads' lines, on a grid, to ask how far a place is from them."""
    cells = collections.defaultdict(list)
    for r in roads:
        line = [(r[2][i] / 1000, r[2][i + 1] / 1000) for i in range(0, len(r[2]), 2)]
        for p in stepped(line, step):
            cells[(int(p[0] // 0.03), int(p[1] // 0.03))].append(p)
    return cells


def close(cells, p, reach):
    cx, cy = int(p[0] // 0.03), int(p[1] // 0.03)
    return any(km(p, q) <= reach for i in (cx - 1, cx, cx + 1) for j in (cy - 1, cy, cy + 1) for q in cells.get((i, j), ()))


def still_us(us, new, was):
    """The US routes, less the stretches that now lie under an interstate where the file had none."""
    now, before, out, gone = spread(new), spread(was), [], 0.0
    for c, n, co in us:
        pts = [(co[i] / 1000, co[i + 1] / 1000) for i in range(0, len(co), 2)]
        taken = [close(now, p, SAME_ROAD) and not close(before, p, SAME_ROAD) for p in pts]
        run = []
        for k in range(len(pts) - 1):
            mid = ((pts[k][0] + pts[k + 1][0]) / 2, (pts[k][1] + pts[k + 1][1]) / 2)
            if taken[k] and taken[k + 1] and close(now, mid, SAME_ROAD):
                gone += km(pts[k], pts[k + 1])
                if len(run) > 1:
                    out.append([c, n, [v for q in run for v in (round(q[0] * 1000), round(q[1] * 1000))]])
                run = []
            else:
                run = run or [pts[k]]
                run.append(pts[k + 1])
        if len(run) > 1:
            out.append([c, n, [v for q in run for v in (round(q[0] * 1000), round(q[1] * 1000))]])
    return out, gone


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    path = sys.argv[2] if len(sys.argv) > 2 else 'geo/us-overlay.json'
    text = open(path, encoding='utf-8').read()
    cut = text.index(',"cities":')              # the cities go back byte for byte
    old = json.loads(text)['roads']
    dump = lambda r: json.dumps(r, separators=(',', ':'), ensure_ascii=False)
    if '{"roads":[' + ','.join(dump(r) for r in old) + ']' != text[:cut]:
        sys.exit('The file is not laid out as this script writes it; nothing was changed.')
    new, left_out = build(sys.argv[1])
    was = [r for r in old if r[0] == 'i']
    us, gone = still_us([r for r in old if r[0] != 'i'], new, was)
    open(path, 'w', encoding='utf-8').write('{"roads":[' + ','.join(dump(r) for r in new + us) + ']' + text[cut:])
    points = lambda rs: sum(len(r[2]) // 2 for r in rs)
    print('interstates: %d routes, %d runs, %d points (was %d routes, %d runs, %d points)' % (
        len({r[1] for r in new}), len(new), points(new), len({r[1] for r in was}), len(was), points(was)))
    print('US routes: %d runs kept; %.0f km taken out where the road is now an interstate' % (len(us), gone))
    print('left out of the Census file: ' + ', '.join(sorted(left_out)))


if __name__ == '__main__':
    main()
