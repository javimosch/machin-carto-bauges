#!/usr/bin/env python3
"""Fetch the open data for the 14 communes of Coeur des Bauges and write web/data/.
Elevation and photos: IGN Géoplateforme. Communes: geo.api.gouv.fr. Places: OpenStreetMap."""
import array, io, json, math, os, sys, time, urllib.parse, urllib.request

OUT = os.path.join(os.path.dirname(__file__), '..', 'web', 'data')
CODES = ['73004', '73005', '73020', '73036', '73090', '73101', '73106', '73139', '73146', '73081', '73178', '73192', '73234', '73277']
STEP, MARGIN, TILE = 20, 1000, 1000
MNT = 'IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93'
FALLBACK = 'ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES'

def get(url, data=None):
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, data=data, headers={'User-Agent': 'machin-carto-bauges'})
            return urllib.request.urlopen(req, timeout=120).read()
        except Exception as e:
            if attempt == 3: raise
            print('  retry:', e, file=sys.stderr); time.sleep(5 * (attempt + 1))

def lambert93(lon, lat):
    """WGS84 -> EPSG:2154 (Lambert conformal conic, GRS80)."""
    a, e = 6378137.0, 0.0818191910428158
    lat1, lat2, lat0, lon0 = map(math.radians, (49.0, 44.0, 46.5, 3.0))
    m = lambda p: math.cos(p) / math.sqrt(1 - (e * math.sin(p)) ** 2)
    t = lambda p: math.tan(math.pi / 4 - p / 2) / ((1 - e * math.sin(p)) / (1 + e * math.sin(p))) ** (e / 2)
    n = math.log(m(lat1) / m(lat2)) / math.log(t(lat1) / t(lat2))
    F = m(lat1) / (n * t(lat1) ** n)
    r, r0 = a * F * t(math.radians(lat)) ** n, a * F * t(lat0) ** n
    th = n * (math.radians(lon) - lon0)
    return 700000 + r * math.sin(th), 6600000 + r0 - r * math.cos(th)

def wms(layer, fmt, box, w, h):
    q = dict(SERVICE='WMS', VERSION='1.3.0', REQUEST='GetMap', STYLES='', CRS='EPSG:2154', LAYERS=layer,
             FORMAT=fmt, BBOX=','.join(map(str, box)), WIDTH=w, HEIGHT=h)
    return get('https://data.geopf.fr/wms-r?' + urllib.parse.urlencode(q))

def floats(layer, box, w, h):
    raw = wms(layer, 'image/x-bil;bits=32', box, w, h)
    if len(raw) < w * h * 4: raise SystemExit(f'short elevation tile: {raw[:200]}')
    a = array.array('f'); a.frombytes(raw[:w * h * 4]); return a

def main():
    os.makedirs(OUT, exist_ok=True)
    communes = []
    for code in CODES:
        c = json.loads(get(f'https://geo.api.gouv.fr/communes/{code}?fields=nom,code,population,contour'))
        g = c['contour']
        rings = [p[0] for p in ([g['coordinates']] if g['type'] == 'Polygon' else g['coordinates'])]
        communes.append(dict(name=c['nom'], code=code, pop=c.get('population', 0), rings=[[lambert93(*p) for p in r] for r in rings]))
    pts = [p for c in communes for r in c['rings'] for p in r]
    snap = lambda v, f: f(v / STEP) * STEP
    x0, x1 = snap(min(p[0] for p in pts) - MARGIN, math.floor), snap(max(p[0] for p in pts) + MARGIN, math.ceil)
    y0, y1 = snap(min(p[1] for p in pts) - MARGIN, math.floor), snap(max(p[1] for p in pts) + MARGIN, math.ceil)
    nx, ny = (x1 - x0) // STEP + 1, (y1 - y0) // STEP + 1
    print(f'{len(communes)} communes, grid {nx} x {ny} at {STEP} m')

    height = array.array('h', bytes(2 * nx * ny))   # decimetres, row 0 = north
    holes = 0
    for j0 in range(0, ny, TILE):
        for i0 in range(0, nx, TILE):
            w, h = min(TILE, nx - i0), min(TILE, ny - j0)
            # pixel centres on the grid points
            box = (x0 + i0 * STEP - STEP / 2, y1 - (j0 + h - 1) * STEP - STEP / 2,
                   x0 + (i0 + w - 1) * STEP + STEP / 2, y1 - j0 * STEP + STEP / 2)
            a = floats(MNT, box, w, h)
            if any(not (100 < v < 3000) for v in a):
                b = floats(FALLBACK, box, w, h)
                for k, v in enumerate(a):
                    if not (100 < v < 3000): a[k] = b[k]; holes += 1
            for k, v in enumerate(a):
                if not (100 < v < 3000): raise SystemExit(f'no elevation at tile {i0},{j0} sample {k}: {v}')
                height[(j0 + k // w) * nx + i0 + k % w] = round(v * 10)
            print(f'  elevation tile {i0},{j0}')
    open(os.path.join(OUT, 'height.bin'), 'wb').write(height.tobytes())

    # photos: 2 x 2 tiles over exactly the grid's extent
    mx, my = (x0 + x1) / 2, (y0 + y1) / 2
    for k, box in enumerate([(x0, my, mx, y1), (mx, my, x1, y1), (x0, y0, mx, my), (mx, y0, x1, my)]):
        w = 2560; h = round(w * (box[3] - box[1]) / (box[2] - box[0]))
        data = wms('ORTHOIMAGERY.ORTHOPHOTOS', 'image/jpeg', box, w, h)
        open(os.path.join(OUT, f'ortho{k}.jpg'), 'wb').write(data)
        print(f'  photo {k}: {w} x {h}, {len(data) // 1024} kB')

    local = lambda x, y: [round(x - mx), round(my - y)]   # metres east, metres south of the centre
    s, w_, n_, e_ = 45.54, 5.97, 45.79, 6.29
    query = f'[out:json][timeout:90];(node["natural"~"^(peak|saddle)$"]["name"]({s},{w_},{n_},{e_});node["place"~"^(town|village|hamlet)$"]["name"]({s},{w_},{n_},{e_});node["tourism"="alpine_hut"]["name"]({s},{w_},{n_},{e_}););out body;'
    osm = json.loads(get('https://overpass-api.de/api/interpreter', urllib.parse.urlencode({'data': query}).encode()))
    places = []
    for el in osm['elements']:
        t = el['tags']
        kind = t.get('natural') or t.get('place') or 'hut'
        if kind == 'alpine_hut': kind = 'hut'
        x, y = lambert93(el['lon'], el['lat'])
        if x0 < x < x1 and y0 < y < y1:
            ele = t.get('ele', '').replace(',', '.')
            try: ele = round(float(ele))
            except ValueError: ele = 0
            places.append(dict(name=t['name'], kind=kind, at=local(x, y), ele=ele))
    places.sort(key=lambda p: ({'town': 0, 'village': 1, 'peak': 2, 'hut': 3, 'saddle': 4, 'hamlet': 5}[p['kind']], -p['ele'], p['name']))

    lon, lat = (6.003 + 6.259) / 2, (45.561 + 45.764) / 2
    meta = dict(nx=nx, ny=ny, step=STEP, width=x1 - x0, depth=y1 - y0, lon=round(lon, 4), lat=round(lat, 4), holes=holes, origin=[x0, y1],
                communes=[dict(name=c['name'], code=c['code'], pop=c['pop'], rings=[[local(*p) for p in r] for r in c['rings']]) for c in communes],
                places=places)
    json.dump(meta, open(os.path.join(OUT, 'meta.json'), 'w'), ensure_ascii=False, separators=(',', ':'))
    print(f'{len(places)} places, {holes} samples from the fallback model, heights {min(height) / 10} to {max(height) / 10} m')

if __name__ == '__main__':
    main()
