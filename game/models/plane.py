#!/usr/bin/env python3
"""plane.py {body|prop}: an original high-wing light plane as a forma script. +x forward, +y left, z up, metres."""
import math, sys
def mat(name, rgb, metal=0.2, rough=0.5): return f'mat("{name}", color=({rgb[0]},{rgb[1]},{rgb[2]}), metallic={metal}, roughness={rough})'
white, red = mat("white", (0.86, 0.87, 0.88)), mat("red", (0.72, 0.07, 0.05))
glass, dark = mat("glass", (0.12, 0.20, 0.30), 0.7, 0.1), mat("dark", (0.04, 0.04, 0.05), 0.4, 0.5)
L = []
if sys.argv[1] == "body":
    def ring(z, w, h, c): return f'({z}, [({c-h},0.0),({c-h*0.7},{w*0.75}),({c},{w}),({c+h*0.7},{w*0.75}),({c+h},0.0),({c+h*0.7},{-w*0.75}),({c},{-w}),({c-h*0.7},{-w*0.75})])'
    secs = [ring(-4.3, 0.07, 0.10, -0.25), ring(-1.8, 0.38, 0.45, -0.1), ring(0.0, 0.58, 0.72, 0.0), ring(1.5, 0.56, 0.64, -0.02), ring(2.7, 0.40, 0.42, -0.08)]
    L.append(f'body = loft([{", ".join(secs)}], segs=8) | rot(0,90,0) | flat() | {white}')
    L.append(f'windows = box(1.5, 1.20, 0.42, at=(0.35, 0, 0.42)) | {glass}')
    L.append(f'wing = box(1.55, 11.0, 0.16, at=(0.30, 0, 0.86)) | {white}')
    L.append(f'stab = box(0.85, 3.6, 0.09, at=(-3.85, 0, -0.18)) | {white}')
    L.append(f'fin = extrude2d([(-3.0,0.0),(-4.0,1.55),(-4.55,1.55),(-4.45,-0.1)], -0.05, 0.05) | rot(90,0,0) | flat() | {red}')
    L.append(f'nose = cyl(0.42, 0.30, segs=16, axis=x, at=(2.80, 0, -0.08)) | {red}')
    for s, n in ((1, "l"), (-1, "r")):
        L.append(f'tip_{n} = box(1.55, 0.5, 0.18, at=(0.30, {s*5.3}, 0.86)) | {red}')
        L.append(f'stripe_{n} = box(3.4, 0.04, 0.14, at=(0.0, {s*0.57}, -0.02)) | {red}')
        L.append(f'strut_{n} = tube([(0.35, {s*0.5}, -0.45), (0.35, {s*2.6}, 0.80)], r=0.05) | {white}')
        L.append(f'leg_{n} = tube([(0.25, {s*0.4}, -0.55), (0.25, {s*1.15}, -1.35)], r=0.06) | {dark}')
        L.append(f'wheel_{n} = cyl(0.26, 0.16, segs=16, axis=y, at=(0.25, {s*1.18}, -1.40)) | {dark}')
    L.append(f'nosegear = tube([(2.2, 0, -0.45), (2.3, 0, -1.40)], r=0.05) | {dark}')
    L.append(f'nosewheel = cyl(0.22, 0.14, segs=16, axis=y, at=(2.3, 0, -1.44)) | {dark}')
else:
    for i in range(2):
        L.append(f'blade{i} = box(0.05, 0.18, 0.95, at=(0, 0, 0.48)) | {dark} | rot({i*180},0,0) | move(3.02, 0, -0.08)')
    L.append(f'hub = sphere(0.14) | scale(1.6,1,1) | move(3.02, 0, -0.08) | {white}')
print("\n".join(L))
