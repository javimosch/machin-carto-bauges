#!/usr/bin/env python3
"""The 5 m terrain tiles and the hiking trails. Run after bake.py (it reads meta.json)."""
import array, concurrent.futures as cf, gzip, json, math, os, urllib.parse
from bake import OUT, MNT, FALLBACK, floats, get, lambert93

meta = json.load(open(os.path.join(OUT, 'meta.json')))
nx, ny, step = meta['nx'], meta['ny'], meta['step']
CELLS, FINE = 64, 5                     # a tile: 64 cells of the 20 m grid = 1280 m, 257 samples at 5 m
SIDE = CELLS * step // FINE + 1

def inside(x, z):
    for c in meta['communes']:
        for r in c['rings']:
            hit, j = False, len(r) - 1
            for i in range(len(r)):
                if (r[i][1] > z) != (r[j][1] > z) and x < (r[j][0] - r[i][0]) * (z - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]:
                    hit = not hit
                j = i
            if hit: return True
    return False

def tile(job):
    ci, cj = job
    x = left + ci * CELLS * step
    y = top - cj * CELLS * step                       # north edge
    box = (x - FINE / 2, y - CELLS * step - FINE / 2, x + CELLS * step + FINE / 2, y + FINE / 2)
    a = floats(MNT, box, SIDE, SIDE)
    if any(not (100 < v < 3000) for v in a):
        b = floats(FALLBACK, box, SIDE, SIDE)
        a = array.array('f', [v if 100 < v < 3000 else b[k] for k, v in enumerate(a)])
    h = [round(v * 10) for v in a]
    # deltas along each row (the first of a row against the row above) compress three times better
    d = array.array('h', [h[k] - (h[k - 1] if k % SIDE else h[k - SIDE] if k else 0) for k in range(SIDE * SIDE)])
    with open(os.path.join(OUT, 'fine', f'{ci}_{cj}.gzd'), 'wb') as f:
        f.write(gzip.compress(d.tobytes(), 9, mtime=0))
    return job

def bake_tiles():
    os.makedirs(os.path.join(OUT, 'fine'), exist_ok=True)
    w, d = (nx - 1) * step / 2, (ny - 1) * step / 2
    jobs = [(ci, cj) for cj in range((ny - 1) // CELLS) for ci in range((nx - 1) // CELLS)
            if any(inside(ci * CELLS * step - w + i * 160, cj * CELLS * step - d + j * 160) for i in range(9) for j in range(9))]
    print(f'{len(jobs)} tiles at {FINE} m')
    with cf.ThreadPoolExecutor(4) as pool:
        for k, _ in enumerate(pool.map(tile, jobs)):
            if k % 40 == 39: print(f'  {k + 1}')
    meta['fine'] = dict(cells=CELLS, side=SIDE, tiles=sorted(jobs))

def bake_trails():
    s, w_, n_, e_ = 45.54, 5.97, 45.79, 6.29
    query = (f'[out:json][timeout:120];(relation["route"~"^(hiking|foot)$"]({s},{w_},{n_},{e_});)->.r;'
             f'(way(r.r)({s},{w_},{n_},{e_});way["highway"~"^(path|bridleway)$"]({s},{w_},{n_},{e_});)->.w;.r out body;.w out geom;')
    osm = json.loads(get('https://overpass-api.de/api/interpreter', urllib.parse.urlencode({'data': query}).encode()))
    rels = [e for e in osm['elements'] if e['type'] == 'relation']
    member = {m['ref'] for r in rels for m in r.get('members', []) if m['type'] == 'way'}
    half_w, half_d = (nx - 1) * step / 2, (ny - 1) * step / 2
    ways, of_id = [], {}
    for e in osm['elements']:
        if e['type'] != 'way': continue
        run = []
        def close():
            if len(run) > 1:
                of_id.setdefault(e['id'], []).append(len(ways))
                ways.append(dict(m=int(e['id'] in member), p=[v for q in run for v in q]))
        for g in e['geometry']:
            x, y = lambert93(g['lon'], g['lat'])
            px, pz = x - left - half_w, top - y - half_d
            if abs(px) < half_w and abs(pz) < half_d: run.append((round(px, 1), round(pz, 1)))
            else: close(); run = []
        close()
    length = lambda p: sum(math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]) for i in range(0, len(p) - 2, 2))
    routes = []
    for r in rels:
        t = r.get('tags', {})
        ids = [i for m in r.get('members', []) if m['type'] == 'way' for i in of_id.get(m['ref'], [])]
        km = sum(length(ways[i]['p']) for i in ids) / 1000
        name = t.get('name') or t.get('ref')
        if name and km >= 1 and any(inside(ways[i]['p'][0], ways[i]['p'][1]) for i in ids):
            routes.append(dict(name=name, ref=t.get('ref', ''), km=round(km, 1), ways=ids))
    routes.sort(key=lambda r: r['name'].lower())
    json.dump(dict(ways=ways, routes=routes), open(os.path.join(OUT, 'trails.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    print(f"{len(ways)} trail pieces, {sum(length(w['p']) for w in ways) / 1000:.0f} km, {len(routes)} named routes")

left, top = meta['origin']
bake_trails()
bake_tiles()
json.dump(meta, open(os.path.join(OUT, 'meta.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
