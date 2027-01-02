#!/usr/bin/env python3
"""Rebuilds the populations of the cities in geo/us-overlay.json, and of Alaska's and Hawaii's places in
geo/us-places.json, from the Census Bureau, so every city is ranked on the same footing.

    python3 tools/cities.py sub-est2025.csv 2025_Gaz_place_national.txt 2025_Gaz_cousubs_national.txt

The three files (public domain):
  https://www2.census.gov/programs-surveys/popest/datasets/2020-2025/cities/totals/sub-est2025.csv
      Vintage 2025 population estimates (July 1, 2025) for every incorporated place and minor civil division.
  https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2025_Gazetteer/2025_Gaz_place_national.zip
  https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2025_Gazetteer/2025_Gaz_cousubs_national.zip
      Where each of those is (its internal point) and how big it is.
The script also reads every census-designated place (CDP) and its 2020 Census count from TIGERweb's Census2020 layer.
Next year's files have next year in their names. Standard library only. The roads go back byte for byte.

What each city's number is:
  - An incorporated place (a city, town, village or borough; a consolidated city's balance, as Louisville, Nashville,
    Augusta and Lexington are counted): its Vintage 2025 estimate. Kind "p".
  - A town or township with a government of its own (Edison, Cheektowaga, Brookline, Boardman OH): its Vintage 2025
    estimate. Kind "t". Only a town already in the list is counted this way; none is added, since a town can hold
    villages and cities of its own (the Town of Hempstead NY, about 790,000 people, holds the Village of Hempstead).
  - A CDP, a community with no government of its own (Columbia MD, Paradise NV, East Honolulu): its 2020 Census count.
    The Census Bureau publishes no yearly estimate for CDPs; 2020 is the newest official number. Kind "c". A CDP that is
    a whole county (Arlington VA) has its county's Vintage 2025 estimate, and Urban Honolulu has an estimate of its own.
The kind is the sixth item of a city ([name, lat, lon, thousands, state, kind]). The app reads it: a place of any of
these kinds is a city of its own and is never passed over as a neighbourhood of a bigger one (North Las Vegas,
Cambridge MA, North Charleston).

What changes in the list:
  - A city is matched to the Census by state, name (Saint/St., Mount/Mt., "city", "township" and the like set aside)
    and distance (within 20 km, or more for a big place, as far as its internal point can sit from its middle). Where a
    name fits more than one (a township and the CDP of the same name), the one whose size fits the old figure is taken,
    incorporated places first.
  - A city that is not a Census place is taken out: a neighbourhood (Dorchester, Little Havana, Downtown DC), a metro
    area (Tri-Cities WA), a place the Census no longer counts (Meads KY) or one absorbed by a city (Valencia, in Santa
    Clarita). Their old figures were the populations of something bigger (Meads had the Huntington-Ashland urban area's).
  - Two cities that are one Census place become one (Lexington and Lexington-Fayette).
  - A city whose number falls below MIN thousand is taken out (Ironville KY, 782 people in 2020): the list is of
    cities and towns of 7,500 people or more, as the app says.
  - An incorporated place or CDP of MIN thousand or more that was missing is added at its internal point (Culver City,
    Atascocita, Pewaukee), unless a city of the same name is already within NEAR km (the CDP at the middle of a township).
  - RENAME lists Census places the list knows by another name.
The list stays largest first, as the app expects. Alaska and Hawaii are not in the overlay (it covers the lower 48 and
DC); for them the state maps read geo/us-places.json, whose Alaska and Hawaii places are given the same numbers and kinds
here.
The lower 48's places in geo/us-places.json are checked by towns() (v3.250.3). GeoNames has some of them wrong (a Terre Haute
of 2,300 in Missouri, where there are a few houses; Silver Lake WI with 2,500 for 340 or so; Conda ID with 21,300; Summit WI
with none for 5,300), and the maps name the largest town where nothing else stands near. Each place keeps its old number, the
fourth item, which the warning screens' towns in a storm's path go by. The fifth is its kind, as above, or "x" for one the
Census has not by that name near there; the sixth, where it is not the same, the Census number. The maps' names go by the last two.
"""
import collections
import csv
import json
import math
import re
import sys
import unicodedata
import urllib.parse
import urllib.request

MIN = 7.5          # thousand people: the smallest city in the overlay
NEAR = 10.0        # km: a missing Census place this close to a city of the same name is that city
TIGERWEB = 'https://tigerweb.geo.census.gov/arcgis/rest/services/Census2020/Places_CouSub_ConCity_SubMCD/MapServer/5/query'
LOWER48 = lambda st: st not in ('AK', 'HI', 'PR', 'GU', 'VI', 'AS', 'MP')
# a name in the list -> the Census place it is (state, Census name); and, where the list should say it differently, the name
RENAME = {
    ('CA', 'Ventura'): 'San Buenaventura (Ventura) city',
    ('CA', 'Paso Robles'): 'El Paso de Robles (Paso Robles) city',
    ('NJ', 'Orange'): 'City of Orange township',
    ('NJ', 'Jackson'): 'Jackson township',
    ('TX', 'Fort Cavazos'): 'Fort Hood CDP',                 # renamed in 2023; the 2020 count is under the old name
    ('HI', 'Honolulu'): 'Urban Honolulu CDP',
    ('FL', 'Cutler Ridge'): 'Cutler Bay town',
}
DISPLAY = {'Cutler Ridge': 'Cutler Bay'}
FAR = {('CA', 'San Francisco'), ('NJ', 'Jackson')}            # internal point far from the city's middle (the Farallones)

SUFFIX = re.compile(r'\s+(city and borough|consolidated government|metropolitan government|metro government|unified government|'
                    r'urban county|charter township|township|city|town|village|borough|cdp|municipality|plantation|corporation)$', re.I)


def norm(s):
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode().lower()
    s = re.sub(r"[’'`.]", '', s)
    s = re.sub(r'[^a-z0-9/ -]', ' ', s)
    s = re.sub(r'\bsaint\b', 'st', s); s = re.sub(r'\bsainte\b', 'ste', s)
    s = re.sub(r'\bmount\b', 'mt', s); s = re.sub(r'\bfort\b', 'ft', s)
    return re.sub(r'\s+', ' ', s).strip()


def base(name):
    """A Census name without what kind of place it is: 'Lexington-Fayette urban county' -> 'Lexington-Fayette'."""
    return SUFFIX.sub('', re.sub(r'\s*\(balance\)', '', name).strip())


def variants(name):
    b = base(name)
    m = re.match(r'(.*?)\s*\((.*)\)$', b)
    v = [b, SUFFIX.sub('', b)] + ([m.group(1), m.group(2)] if m else [])   # 'Boise City city' is also 'Boise'
    if '/' in b: v.append(b.split('/')[0])
    if '-' in b: v.append(b.split('-')[0])
    if b.lower().endswith(' island'): v.append(b[:-7])
    return list(dict.fromkeys(norm(x) for x in v if x.strip()))


def km(a, b, c, d):
    return math.hypot((a - c) * 111.2, (b - d) * 111.2 * math.cos(math.radians((a + c) / 2)))


def census(est, gaz_place, gaz_cousub):
    rows = lambda f: [{k.strip(): v.strip() for k, v in r.items()} for r in csv.DictReader(open(f, encoding='utf-8'), delimiter='|')]
    gp = {r['GEOID']: r for r in rows(gaz_place)}
    gc = {r['GEOID']: r for r in rows(gaz_cousub)}
    usps = {g[:2]: r['USPS'] for g, r in gp.items()}
    ents = collections.defaultdict(list)

    def add(st, kind, geoid, name, pop, lat, lon, area):
        ents[st].append(dict(kind=kind, geoid=geoid, name=name, pop=pop, lat=lat, lon=lon, area=area, vars=variants(name)))
    for r in csv.DictReader(open(est, encoding='latin-1')):
        if r['SUMLEV'] == '162':
            z = gp.get(r['STATE'] + r['PLACE'])
            if z: add(z['USPS'], 'c' if r['NAME'].endswith(' CDP') else 'p', z['GEOID'], r['NAME'], int(r['POPESTIMATE2025']), float(z['INTPTLAT']), float(z['INTPTLONG']),
                      (float(z['ALAND_SQMI']) + float(z['AWATER_SQMI'])) * 2.59)
        elif r['SUMLEV'] == '061' and r['FUNCSTAT'] in ('A', 'B', 'C'):
            z = gc.get(r['STATE'] + r['COUNTY'] + r['COUSUB'])
            if z:
                add(z['USPS'], 't', z['GEOID'], r['NAME'], int(r['POPESTIMATE2025']), float(z['INTPTLAT']), float(z['INTPTLONG']),
                    (float(z['ALAND_SQMI']) + float(z['AWATER_SQMI'])) * 2.59)
    county = {}
    for r in csv.DictReader(open(est, encoding='latin-1')):
        if r['SUMLEV'] == '050': county[(r['STATE'], re.sub(r' (County|Parish)$', '', r['NAME']))] = r
    have = {e['geoid'] for L in ents.values() for e in L}   # Urban Honolulu, a CDP, has a Vintage 2025 estimate: that one is used
    for r in cdps():
        if r['GEOID'] in have or r['POP100'] is None: continue
        z = gp.get(r['GEOID']); st = z['USPS'] if z else usps.get(r['GEOID'][:2])
        k = county.get((r['GEOID'][:2], base(r['NAME'])))
        if k and abs(int(k['ESTIMATESBASE2020']) - r['POP100']) <= 0.002 * r['POP100']:
            r['POP100'] = int(k['POPESTIMATE2025'])   # a CDP that is a whole county (Arlington VA): the county's estimate
        if st: add(st, 'c', r['GEOID'], r['NAME'], int(r['POP100']), float(r['INTPTLAT']), float(r['INTPTLON']),
                   (float(z['ALAND_SQMI']) + float(z['AWATER_SQMI'])) * 2.59 if z else 10.0)
    return ents


def cdps():
    out, off = [], 0
    while True:
        q = urllib.parse.urlencode({'where': '1=1', 'outFields': 'GEOID,NAME,POP100,INTPTLAT,INTPTLON', 'returnGeometry': 'false',
                                    'f': 'json', 'resultOffset': off, 'resultRecordCount': 2000, 'orderByFields': 'GEOID'})
        d = json.load(urllib.request.urlopen(TIGERWEB + '?' + q, timeout=120))
        f = [x['attributes'] for x in d.get('features', [])]
        out += f; off += len(f)
        if not f or not d.get('exceededTransferLimit'): break
    n = json.load(urllib.request.urlopen(TIGERWEB + '?where=1%3D1&returnCountOnly=true&f=json', timeout=120))['count']
    if len(out) != n: sys.exit('TIGERweb gave %d CDPs of %d; nothing was changed.' % (len(out), n))
    return out


def match(ents, name, lat, lon, st, old):
    """The Census place a city of the list is, or None."""
    want = RENAME.get((st, name))
    pool = ents.get(st, [])
    if want: pool = [e for e in pool if e['name'] == want]
    n = norm(re.sub(r'\s*\(balance\)', '', name)); n = re.sub(r'^(city|town|village|borough|township) of ', '', n)
    keys = {n, re.sub(r' city$', '', n), norm(SUFFIX.sub('', n))}
    cands = []
    for e in pool:
        if not want and not keys & set(e['vars']): continue
        d = km(lat, lon, e['lat'], e['lon'])
        if (st, name) in FAR or d <= max(20, 2.2 * math.sqrt(max(e['area'], 1))): cands.append((e, d))
    if not cands: return None
    pref = {'p': 0, 't': 0.35, 'c': 0.5}
    return min(cands, key=lambda x: abs(math.log(max(x[0]['pop'], 1) / max(old * 1000, 1))) + pref[x[0]['kind']] + x[1] / 200)


def towns(ents, g):
    """The lower 48's places of geo/us-places.json, against every Census place, town and CDP near them by that name."""
    grid = collections.defaultdict(list)
    for L in ents.values():
        for e in L: grid[(round(e['lat'] * 2), round(e['lon'] * 2))].append(e)
    hit = miss = moved = 0; big = []
    pref = {'p': 0, 'c': 0.2, 't': 1.2}
    for p in g['places']:
        if not (24 < p[1] < 50 and -125 < p[2] < -66): continue
        n = norm(p[0]); keys = {n, re.sub(r' city$', '', n), norm(SUFFIX.sub('', n))}
        la, lo = round(p[1] * 2), round(p[2] * 2); c = []
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                for e in grid.get((la + i, lo + j), []):
                    if not keys & set(e['vars']): continue
                    d = km(p[1], p[2], e['lat'], e['lon'])
                    if d <= max(5, min(25, 1.3 * math.sqrt(max(e['area'], 1)))): c.append((e, d))
        if c:   # the nearest, a place of its own before a township that took its name, and the one whose size fits the old figure: Union NJ is the township of 60,000
            e = min(c, key=lambda x: x[1] / 5 + pref[x[0]['kind']] + (0.8 * abs(math.log(max(x[0]['pop'], 1) / (p[3] * 1000))) if p[3] else 0))[0]; new = round(e['pop'] / 1000, 1 if e['pop'] >= 950 else 2)
            if p[3] and abs(math.log(max(new, 0.01) / p[3])) > 0.7: moved += 1; big.append('%s %s %.1f > %.2f' % (p[0], e['geoid'][:2], p[3], new))
            del p[4:]; p.append(e['kind']); hit += 1
            if new != p[3]: p.append(new)
        else:
            del p[4:]; p.append('x'); miss += 1
    print('us-places: %d of the lower 48 given Census numbers, %d changed by more than double or half, %d not Census places' % (hit, moved, miss))
    print('  changed most: ' + '; '.join(big[:60]))


def show(e):
    """A Census place's name as the list writes it: 'St. George city' -> 'St. George', 'Urban Honolulu CDP' stays a CDP's name."""
    b = re.sub(r' Town city$', '', e['name'])   # 'North Attleborough Town city' is the town of North Attleborough
    b = base(b)
    m = re.match(r'(.*?)\s*\((.*)\)$', b)
    if m: b = m.group(2)
    if '/' in b: b = b.split('/')[0]
    return b


def main():
    if len(sys.argv) < 4:
        sys.exit(__doc__)
    ents = census(*sys.argv[1:4])
    path = 'geo/us-overlay.json'
    text = open(path, encoding='utf-8').read()
    cut = text.index(',"cities":')
    cities = json.loads(text)['cities']
    kept, gone, low, used = [], [], [], {}
    for c in cities:
        name, lat, lon, old, st = c[:5]
        m = match(ents, name, lat, lon, st, old)
        if not m: gone.append('%s %s' % (name, st)); continue
        e = m[0]
        if e['geoid'] in used:   # two names for one place: keep the plainer one
            j = used[e['geoid']]
            if len(DISPLAY.get(name, name)) < len(kept[j][0]) and not name.lower().startswith('city of'): kept[j][0] = DISPLAY.get(name, name)
            gone.append('%s %s (one place with %s)' % (name, st, kept[j][0])); continue
        if e['pop'] < MIN * 1000: low.append('%s %s %d' % (name, st, e['pop'])); continue
        if (st, name) == ('NJ', 'Jackson'): lat, lon = round(e['lat'], 3), round(e['lon'], 3)   # the old point was 38 km off
        used[e['geoid']] = len(kept)
        kept.append([DISPLAY.get(name, name), lat, lon, round(e['pop'] / 1000, 1), st, e['kind']])
    added = []
    for st, L in ents.items():
        if not LOWER48(st): continue
        for e in L:
            if e['kind'] == 't' or e['pop'] < MIN * 1000 or e['geoid'] in used: continue
            nm = show(e)
            if any(k[4] == st and norm(k[0]) in e['vars'] + [norm(nm)] and km(k[1], k[2], e['lat'], e['lon']) < NEAR for k in kept): continue
            used[e['geoid']] = len(kept)
            kept.append([nm, round(e['lat'], 3), round(e['lon'], 3), round(e['pop'] / 1000, 1), st, e['kind']])
            added.append('%s %s %.1f' % (nm, st, e['pop'] / 1000))
    kept.sort(key=lambda k: (-k[3], k[0]))
    dump = lambda r: json.dumps(r, separators=(',', ':'), ensure_ascii=False)
    open(path, 'w', encoding='utf-8').write(text[:cut] + ',"cities":[' + ','.join(dump(k) for k in kept) + ']}')
    print('overlay: %d cities (was %d); %d taken out as not Census places, %d below %.1f thousand, %d added' % (
        len(kept), len(cities), len(gone), len(low), MIN, len(added)))
    print('  taken out: ' + '; '.join(gone))
    print('  below the line: ' + '; '.join(low))
    print('  added: ' + '; '.join(added))

    # Alaska and Hawaii, for the state maps
    path = 'geo/us-places.json'
    g = json.load(open(path, encoding='utf-8'))
    n = 0
    for p in g['places']:
        st = 'AK' if 51 < p[1] < 72 and p[2] < -129 else 'HI' if 18 < p[1] < 23 and -161 < p[2] < -154 else None
        if not st: continue
        m = match(ents, p[0], p[1], p[2], st, p[3])
        if not m: continue
        del p[4:]
        p[3] = round(m[0]['pop'] / 1000, 1); p.append(m[0]['kind']); n += 1
    towns(ents, g)
    g['places'].sort(key=lambda p: -p[3])
    if 'Vintage' not in g['source']:
        g['source'] += '; Alaska and Hawaii populations: US Census Bureau Vintage 2025 estimates (2020 Census for CDPs)'
    g['source'] = g['source'].replace('; Alaska and Hawaii populations:', '; populations:')
    open(path, 'w', encoding='utf-8').write(json.dumps(g, separators=(',', ':'), ensure_ascii=False))
    print('us-places: %d Alaska and Hawaii places given Census numbers' % n)


if __name__ == '__main__':
    main()
