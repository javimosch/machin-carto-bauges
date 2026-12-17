#!/usr/bin/env python3
"""Houses for the map: game/houses/*.pig are built with pignon (buildings from text) and machin-texgen (their materials),
then flattened into web/data/arch.bin.gz (+ arch.json, atlas.png) for the page. Needs `pignon` and `texgen` (TEXGEN=...).
Vertex: x y z  nx ny nz  u v  r g b  tile   (12 float32). tile >= 0: sample atlas tile with fract(uv); else flat colour."""
import gzip, hashlib, io, json, os, struct, subprocess, sys, tempfile
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, '..', 'game', 'houses')
OUT = os.path.join(HERE, '..', 'web', 'data')
PIGNON = os.environ.get('PIGNON', 'pignon')
TILE = 256
INDEX = json.load(open(os.path.join(SRC, 'index.json')))   # written by tools/gen_houses.py
SKIP = {'lit', 'lit2', 'neon', 'neon2'}

def glb(path):
    b = open(path, 'rb').read()
    n = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20:20 + n])
    off = 20 + n + 8
    return j, b[off:]

def acc(j, bin_, i):
    a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]
    cnt = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[a['type']]
    fmt = {5126: 'f', 5125: 'I', 5123: 'H'}[a['componentType']]
    o = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    return list(struct.unpack('<%d%s' % (a['count'] * cnt, fmt), bin_[o:o + a['count'] * cnt * struct.calcsize(fmt)])), cnt

def main():
    tiles, tile_of, verts, meta = [], {}, [], []
    with tempfile.TemporaryDirectory() as tmp:
        for ent in INDEX:
            name = ent['name']
            g = os.path.join(tmp, name + '.glb')
            r = subprocess.run([PIGNON, 'make', os.path.join(SRC, name + '.pig'), '-o', g], capture_output=True, text=True)
            info = json.loads(r.stdout)
            if not info.get('ok'): sys.exit(name + ': ' + r.stdout)
            j, bin_ = glb(g)
            mats = j['materials']
            tile_for = {}
            for mi, m in enumerate(mats):
                bc = m['pbrMetallicRoughness'].get('baseColorTexture')
                if bc is None: continue
                img = j['images'][j['textures'][bc['index']]['source']]
                bv = j['bufferViews'][img['bufferView']]
                raw = bin_[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
                h = hashlib.md5(raw).hexdigest()
                if h not in tile_of:
                    tile_of[h] = len(tiles)
                    tiles.append(Image.open(io.BytesIO(raw)).convert('RGB').resize((TILE, TILE), Image.LANCZOS))
                tile_for[mi] = tile_of[h]
            start = len(verts) // 12
            for p in j['meshes'][0]['primitives']:
                mi = p['material']
                if mats[mi]['name'] in SKIP: continue
                pos, _ = acc(j, bin_, p['attributes']['POSITION']); nor, _ = acc(j, bin_, p['attributes']['NORMAL'])
                uv, _ = acc(j, bin_, p['attributes']['TEXCOORD_0'])
                idx = acc(j, bin_, p['indices'])[0] if 'indices' in p else range(len(pos) // 3)
                f = mats[mi]['pbrMetallicRoughness'].get('baseColorFactor', [1, 1, 1, 1])
                lin = [c ** (1 / 2.2) for c in f[:3]]          # glTF factors are linear
                t = tile_for.get(mi, -1)
                for i in idx:
                    verts += [pos[i*3], pos[i*3+1], pos[i*3+2], nor[i*3], nor[i*3+1], nor[i*3+2], uv[i*2], uv[i*2+1],
                              lin[0], lin[1], lin[2], float(t)]
            xs = verts[start*12:][0::12]; ys = verts[start*12:][1::12]; zs = verts[start*12:][2::12]
            meta.append({'name': name, 'family': ent['family'], 'floors': ent['floors'], 'start': start, 'count': len(verts) // 12 - start,
                         'w': max(xs) - min(xs), 'h': max(ys), 'd': max(zs) - min(zs),
                         'x0': min(xs), 'x1': max(xs), 'z0': min(zs), 'z1': max(zs)})
            print(name, info['triangles'], 'triangles', meta[-1]['w'], meta[-1]['h'], meta[-1]['d'])
    atlas = Image.new('RGB', (TILE * len(tiles), TILE))
    for i, t in enumerate(tiles): atlas.paste(t, (i * TILE, 0))
    atlas.save(os.path.join(OUT, 'atlas.png'), optimize=True)
    open(os.path.join(OUT, 'arch.bin.gz'), 'wb').write(gzip.compress(struct.pack('<%df' % len(verts), *verts), 9, mtime=0))
    json.dump({'tiles': len(tiles), 'arch': meta}, open(os.path.join(OUT, 'arch.json'), 'w'))
    print(len(verts) // 12, 'vertices,', len(tiles), 'tiles,', os.path.getsize(os.path.join(OUT, 'arch.bin.gz')) // 1024, 'kB')

if __name__ == '__main__': main()
