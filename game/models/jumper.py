# The jumper (after machin-ridgeline's pilot), in a T pose for ossature: facing forma -y (glTF +Z), arms along x, feet on z=0, about 1.78 m.
suit = 'mat("suit", color=(0.06,0.20,0.55), roughness=0.85)'
vest = 'mat("maewest", color=(0.92,0.36,0.04), roughness=0.8)'
dark = 'mat("boot", color=(0.09,0.09,0.11), roughness=0.7)'
skin = 'mat("skin", color=(0.80,0.58,0.45), roughness=0.7)'
helm = 'mat("helmet", color=(0.93,0.93,0.95), roughness=0.7)'
visor = 'mat("visor", color=(0.08,0.10,0.16), metallic=0.8, roughness=0.1)'
gear = 'mat("gear", color=(0.10,0.10,0.12), roughness=0.9)'
def loft(name, sections, mat):   # (z, half width x, half depth y, centre x, centre y)
    s = []
    for z, w, d, cx, cy in sections:
        pts = [(cx + w*a, cy + d*b) for a, b in ((1,0),(.7,.7),(0,1),(-.7,.7),(-1,0),(-.7,-.7),(0,-1),(.7,-.7))]
        s.append(f"({z}, [{', '.join('(%.3f,%.3f)' % p for p in pts)}])")
    return f"{name} = loft([{', '.join(s)}], segs=8) | {mat}"
L = [loft('torso', [(0.90,.15,.10,0,0), (1.05,.14,.095,0,0), (1.25,.17,.11,0,0), (1.42,.20,.11,0,0), (1.50,.10,.07,0,0)], suit),
     loft('neck', [(1.46,.055,.055,0,0), (1.56,.05,.05,0,0)], skin),
     f'head = sphere(0.105) | move(0, -0.005, 1.65) | {skin}',
     f'helm = sphere(0.135) | scale(1,1.05,1) | move(0, 0.012, 1.675) | {helm}',
     f'visor = box(0.17, 0.04, 0.065, at=(0, -0.125, 1.665)) | {visor}',
     f'vest = box(0.33, 0.26, 0.24, at=(0, -0.005, 1.29)) | {vest}',
     f'goggles = box(0.19, 0.035, 0.035, at=(0, -0.122, 1.725)) | {gear}',
     f'pack = box(0.28, 0.12, 0.36, at=(0, 0.16, 1.24)) | {gear}',
     f'belt = box(0.31, 0.22, 0.06, at=(0, 0, 0.97)) | {dark}']
for s, n in ((1, "l"), (-1, "r")):
    x = s * 0.095
    L.append(loft(f'leg_{n}', [(0.08,.058,.062,x,0), (0.30,.064,.070,x,0), (0.50,.064,.068,x,0), (0.70,.080,.082,x,0), (0.95,.092,.095,x,0)], suit))
    L.append(f'boot_{n} = box(0.12, 0.25, 0.11, at=({x}, -0.045, 0.055)) | {dark}')
    L.append(f'arm_{n} = tube([({s*0.17}, 0, 1.42), ({s*0.46}, 0, 1.42), ({s*0.72}, 0, 1.42)], r=0.052) | {suit}')
    L.append(f'shoulder_{n} = sphere(0.075) | move({s*0.19}, 0, 1.42) | {suit}')
    L.append(f'hand_{n} = box(0.11, 0.085, 0.045, at=({s*0.77}, -0.005, 1.42)) | {dark}')
print("\n".join(L))
