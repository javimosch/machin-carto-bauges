#!/usr/bin/env python3
"""Flatten a forma .glb into the game's .mesh: little-endian u32 vertex count, then per vertex
9 float32: position, normal, linear rgb. Node translation/rotation/scale are applied (raylib 5.0 ignores them).
Emissive materials get rgb above 1, which the shader draws unlit."""
import json, struct, sys

def rotate(q, v):
    x, y, z, w = q
    tx, ty, tz = 2*(y*v[2]-z*v[1]), 2*(z*v[0]-x*v[2]), 2*(x*v[1]-y*v[0])
    return [v[0]+w*tx+y*tz-z*ty, v[1]+w*ty+z*tx-x*tz, v[2]+w*tz+x*ty-y*tx]

def main(src, dst, ox=0, oy=0, oz=0):   # origin: moved to (0,0,0), game axes
    b = open(src, 'rb').read()
    n = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20:20+n]); blob = b[28+n:]
    def read(i):
        a = j['accessors'][i]; view = j['bufferViews'][a['bufferView']]
        fmt = {5126: 'f', 5123: 'H', 5125: 'I', 5121: 'B'}[a['componentType']]
        width = {'SCALAR': 1, 'VEC3': 3}[a['type']]
        size = struct.calcsize(fmt)*width
        start = view.get('byteOffset', 0) + a.get('byteOffset', 0); stride = view.get('byteStride', size)
        return [struct.unpack_from('<%d%s' % (width, fmt), blob, start+k*stride) for k in range(a['count'])]
    out = []
    def walk(node, chain):
        nd = j['nodes'][node]
        assert 'matrix' not in nd, 'matrix nodes not handled'
        chain = [(nd.get('scale', [1,1,1]), nd.get('rotation', [0,0,0,1]), nd.get('translation', [0,0,0]))] + chain
        if 'mesh' in nd:
            for p in j['meshes'][nd['mesh']]['primitives']:
                pos, nor = read(p['attributes']['POSITION']), read(p['attributes']['NORMAL'])
                m = j['materials'][p['material']]
                rgb = m.get('pbrMetallicRoughness', {}).get('baseColorFactor', [0.5]*3)[:3]
                if any(m.get('emissiveFactor', [0])): rgb = [c*3 + 0.05 for c in rgb]
                for (k,) in read(p['indices']):
                    v, nn = list(pos[k]), list(nor[k])
                    for s, q, t in chain:
                        v = [c+d for c, d in zip(rotate(q, [v[i]*s[i] for i in range(3)]), t)]
                        nn = rotate(q, nn)
                    out.append(struct.pack('<9f', v[0] - float(ox), v[1] - float(oy), v[2] - float(oz), *nn, *rgb))
        for c in nd.get('children', []): walk(c, chain)
    for root in j['scenes'][j.get('scene', 0)]['nodes']: walk(root, [])
    open(dst, 'wb').write(struct.pack('<I', len(out)) + b''.join(out))
    print(dst, len(out)//3, 'triangles')

main(*sys.argv[1:])
