#!/usr/bin/env python3
"""Buildings of the map from IGN's BD TOPO (WFS, Licence Ouverte): footprint, height, storeys, use, materials.
Each footprint is reduced to its smallest oriented rectangle; web/data/houses.bin holds one record of 12 float32
per building: x z (centre, map metres) w d (rectangle, w the long side) yaw (of the long side) ground wall roof
floors usage wallmat roofmat. Run once; needs the network."""
import json, math, os, struct, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
META = json.load(open(os.path.join(HERE, '..', 'web', 'data', 'meta.json')))
OUT = os.path.join(HERE, '..', 'web', 'data', 'houses.bin')
x0, y1, W, D = META['origin'][0], META['origin'][1], META['width'], META['depth']
CX, CY = x0 + W / 2, y1 - D / 2
URL = ('https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=BDTOPO_V3:batiment'
       '&OUTPUTFORMAT=application/json&SRSNAME=EPSG:2154&COUNT=2000&SORTBY=cleabs')

def fetch(box, start):
    u = f'{URL}&STARTINDEX={start}&BBOX={box[0]},{box[1]},{box[2]},{box[3]},EPSG:2154'
    req = urllib.request.Request(u, headers={'User-Agent': 'carto-bauges-bake/1.0'})
    return json.load(urllib.request.urlopen(req, timeout=120))

def hull(pts):
    pts = sorted(set(pts))
    if len(pts) < 3: return pts
    def half(p):
        h = []
        for q in p:
            while len(h) >= 2 and (h[-1][0]-h[-2][0])*(q[1]-h[-2][1]) - (h[-1][1]-h[-2][1])*(q[0]-h[-2][0]) <= 0: h.pop()
            h.append(q)
        return h[:-1]
    return half(pts) + half(pts[::-1])

def rectangle(ring):
    h = hull([(p[0], p[1]) for p in ring])
    best = None
    for i in range(len(h)):
        a, b = h[i], h[(i + 1) % len(h)]
        t = math.atan2(b[1]-a[1], b[0]-a[0]); c, s = math.cos(t), math.sin(t)
        us = [(p[0]*c + p[1]*s, -p[0]*s + p[1]*c) for p in h]
        u0, u1 = min(u[0] for u in us), max(u[0] for u in us); v0, v1 = min(u[1] for u in us), max(u[1] for u in us)
        area = (u1-u0) * (v1-v0)
        if best is None or area < best[0]: best = (area, t, u0, u1, v0, v1, c, s)
    area, t, u0, u1, v0, v1, c, s = best
    mu, mv = (u0+u1)/2, (v0+v1)/2
    cx, cy = mu*c - mv*s, mu*s + mv*c
    w, d = u1-u0, v1-v0
    if d > w: w, d, t = d, w, t + math.pi/2
    return cx, cy, w, d, t

def area(ring):
    return abs(sum(ring[i][0]*ring[(i+1) % len(ring)][1] - ring[(i+1) % len(ring)][0]*ring[i][1] for i in range(len(ring)))) / 2

USE = {'Résidentiel': 0, 'Agricole': 1, 'Commercial et services': 2, 'Industriel': 3, 'Religieux': 4, 'Sportif': 5, 'Annexe': 6}
def main():
    # four boxes, so no request is too big
    boxes = [(x0 + i*W/2, y1 - D - 0 + j*D/2, x0 + (i+1)*W/2, y1 - D + (j+1)*D/2) for i in range(2) for j in range(2)]
    seen, rows = set(), []
    for box in boxes:
        start = 0
        while True:
            data = fetch(box, start)
            fs = data['features']
            for f in fs:
                if f['properties']['cleabs'] in seen: continue
                seen.add(f['properties']['cleabs'])
                p = f['properties']
                if p.get('etat_de_l_objet') != 'En service' or p.get('construction_legere'): continue
                g = f['geometry']
                polys = g['coordinates'] if g['type'] == 'MultiPolygon' else [g['coordinates']]
                ring = max((q[0] for q in polys), key=area)
                a = area(ring)
                if a < 14: continue
                cx, cy, w, d, t = rectangle(ring)
                if d < 2.5: continue
                height = p.get('hauteur') or 7.0
                ground = p.get('altitude_minimale_sol') or 0
                floors = p.get('nombre_d_etages') or max(1, round(height / 3.0))
                use = USE.get(p.get('usage_1'), 7 if p.get('nature') != 'Annexe' else 6)
                rows.append((cx - CX, CY - cy, w, d, -t, ground, height, floors, use, a / (w*d),
                             int(p.get('materiaux_des_murs') or 0), int(p.get('materiaux_de_la_toiture') or 0)))
            print(f'  box {box[0]:.0f},{box[1]:.0f}: {start + len(fs)} read, {len(rows)} kept', flush=True)
            if len(fs) < 2000: break
            start += 2000
    with open(OUT, 'wb') as f:
        for x, z, w, d, yaw, ground, height, floors, use, fill, wm, rm in rows:
            f.write(struct.pack('<12f', x, z, w, d, yaw, ground, height, floors, use, fill, wm, rm))
    print(len(rows), 'buildings,', os.path.getsize(OUT) // 1024, 'kB')

if __name__ == '__main__': main()
