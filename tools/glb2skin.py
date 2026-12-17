#!/usr/bin/env python3
"""glb2skin.py OUT.skin RIGGED.glb name=CLIP.glb ...  (skinned mesh, skeleton and clips for src/pilot)

Layout, little endian: 'SKN1', u32 bones, verts, clips; per bone: char[32] name, i32 parent (parents first),
f32 rest t3 q4; per vertex: f32 pos3 nor3 rgb3, u8 joint[4], f32 weight[4]; per clip: char[16] name,
u32 frames, f32 fps, f32 frames*bones*(t3 q4).
"""
import json, struct, sys

FMT = {5120: 'b', 5121: 'B', 5122: 'h', 5123: 'H', 5125: 'I', 5126: 'f'}
WIDTH = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

def load(path):
    d = open(path, 'rb').read()
    n = struct.unpack_from('<I', d, 12)[0]
    j = json.loads(d[20:20 + n])
    return j, d[20 + n + 8:]

def read(j, blob, i):
    a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]
    w = WIDTH[a['type']]; f = FMT[a['componentType']]; size = struct.calcsize(f) * w
    at = v.get('byteOffset', 0) + a.get('byteOffset', 0); step = v.get('byteStride', size)
    return [struct.unpack_from('<%d%s' % (w, f), blob, at + k * step) for k in range(a['count'])]

def cycle(data, frames, fps):
    """One walk cycle out of a clip: the two frames, about a second apart, whose joint turns match best."""
    rot = [v for (n, p), v in data.items() if p == 'rotation']
    def gap(a, b):
        return sum(1 - abs(sum(x * y for x, y in zip(r[min(a, len(r) - 1)], r[min(b, len(r) - 1)]))) for r in rot)
    pairs = [(gap(a, b), a, b) for a in range(int(0.4 * fps), frames) for b in range(a + int(0.9 * fps), min(a + int(1.5 * fps), frames - int(0.2 * fps)))]
    d, a, b = min(pairs)
    print('walk cycle: frames %d..%d of %d, mismatch %.4f' % (a, b, frames, d))
    return a, b

def main(out, rigged, clips):
    j, blob = load(rigged)
    skin = j['skins'][0]; joints = skin['joints']; nodes = j['nodes']
    up = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}
    order = []
    def visit(n):
        order.append(n)
        for c in nodes[n].get('children', []):
            if c in joints: visit(c)
    for n in joints:
        if up.get(n) not in joints: visit(n)
    assert len(order) == len(joints) and all(up.get(n) in joints or n not in up for n in order), 'skeleton has other ancestors'
    index = {n: k for k, n in enumerate(order)}
    bones = b''
    for n in order:
        nd = nodes[n]
        assert 'matrix' not in nd and nd.get('scale', [1, 1, 1]) == [1, 1, 1]
        bones += struct.pack('<32si7f', nd['name'].encode(), index.get(up.get(n), -1),
                             *nd.get('translation', [0, 0, 0]), *nd.get('rotation', [0, 0, 0, 1]))
    verts = b''; count = 0
    for nd in nodes:
        if 'mesh' not in nd: continue
        for p in j['meshes'][nd['mesh']]['primitives']:
            pbr = j['materials'][p['material']].get('pbrMetallicRoughness', {})
            rgb = pbr.get('baseColorFactor', [0.8, 0.8, 0.8, 1])[:3]
            at = p['attributes']
            pos, nor = read(j, blob, at['POSITION']), read(j, blob, at['NORMAL'])
            jn, wt = read(j, blob, at['JOINTS_0']), read(j, blob, at['WEIGHTS_0'])
            scale = {5121: 255.0, 5123: 65535.0, 5126: 1.0}[j['accessors'][at['WEIGHTS_0']]['componentType']]
            for (k,) in read(j, blob, p['indices']):
                verts += struct.pack('<9f4B4f', *pos[k], *nor[k], *rgb,
                                     *[index[joints[x]] for x in jn[k]], *[x / scale for x in wt[k]])
                count += 1
    anims = b''
    for spec in clips:
        name, path = spec.split('=', 1)
        loop = path.endswith(':loop')
        cj, cb = load(path[:-5] if loop else path)
        by_name = {n.get('name'): i for i, n in enumerate(cj['nodes'])}
        a = cj['animations'][0]
        track = {(c['target']['node'], c['target']['path']): a['samplers'][c['sampler']] for c in a['channels']}
        times = max((read(cj, cb, s['input']) for s in a['samplers']), key=len)
        frames = len(times); fps = (frames - 1) / times[-1][0]
        data = {}
        for key, s in track.items():
            v = read(cj, cb, s['output']); data[key] = v
        first, last = cycle(data, frames, fps) if loop else (0, frames - 1)
        anims += struct.pack('<16sIf', name.encode(), last - first + 1, fps)
        for f in range(first, last + 1):
            for n in order:
                i = by_name[nodes[n]['name']]
                t = data.get((i, 'translation')); r = data.get((i, 'rotation'))
                anims += struct.pack('<7f', *(t[min(f, len(t) - 1)] if t else cj['nodes'][i].get('translation', [0, 0, 0])),
                                     *(r[min(f, len(r) - 1)] if r else cj['nodes'][i].get('rotation', [0, 0, 0, 1])))
    open(out, 'wb').write(b'SKN1' + struct.pack('<3I', len(order), count, len(clips)) + bones + verts + anims)
    print('%s: %d bones, %d vertices, %d clips' % (out, len(order), count, len(clips)))

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3:])
