#!/usr/bin/env python3
"""Writes game/houses/*.pig and index.json: the house variants for pignon.
Sizes follow what BD TOPO holds for the 14 communes (houses ~13x9 m, farms ~29x14 m, annexes ~8x6 m);
roof pitches follow the Cœur des Bauges PLUi règlement (modification n°4, 2024): at least 2 pans, 60-70 % minimum
on main buildings, 10 % and more on annexes, roofs in grey tones. pitch = ridge height / half the depth."""
import json, os
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'game', 'houses')
M = 'materials/'
WALL = {'cream': (M + 'plaster_cream.mat', 3), 'ochre': (M + 'plaster_ochre.mat', 3), 'boards': (M + 'planks.mat', 2), 'stone': (M + 'rubble.mat', 2)}
ROOF = {'brown': M + 'tile_brown.mat', 'pale': M + 'slate_pale.mat', 'dark': M + 'slate_dark.mat'}
# name, family, w, d, floors, storey, ground, roof, pitch %, over, wall, roofmat, style
V = [
 ('village_a',    'village', 11, 8.5, 2, 2.8, 2.9, 'gable', 75, 0.45, 'cream', 'brown', 'house'),
 ('village_small','village', 8.5, 7.5, 2, 2.7, 2.8, 'gable', 70, 0.40, 'ochre', 'dark',  'house'),
 ('village_hip',  'village', 9.5, 9.5, 2, 2.8, 2.9, 'hip',   60, 0.45, 'cream', 'brown', 'house'),
 ('village_row',  'village', 16, 9.5, 3, 2.7, 2.8, 'gable', 65, 0.40, 'ochre', 'dark',  'row'),
 ('village_low',  'village', 10, 8,   1, 2.9, 2.9, 'gable', 72, 0.50, 'stone', 'pale',  'low'),
 ('village_block','village', 15, 12,  4, 2.7, 2.8, 'gable', 40, 0.40, 'cream', 'dark',  'block'),
 ('chalet_a',     'chalet',  9,  8,   2, 2.6, 2.6, 'gable', 62, 1.00, 'boards','pale',  'chalet'),
 ('chalet_small', 'chalet',  7,  6.5, 2, 2.5, 2.5, 'gable', 60, 0.90, 'boards','dark',  'chalet'),
 ('chalet_large', 'chalet',  12.5, 9.5, 3, 2.5, 2.6, 'gable', 55, 1.20, 'boards','dark', 'chalet'),
 ('chalet_low',   'chalet',  10, 8,   1, 2.6, 2.6, 'gable', 70, 1.10, 'boards','pale',  'chalet'),
 ('farm_a',       'farm',    17, 10,  2, 2.9, 3.1, 'gable', 72, 0.60, 'stone', 'pale',  'farm'),
 ('farm_barn',    'farm',    24, 12,  1, 4.6, 4.6, 'gable', 55, 0.80, 'boards','dark',  'barn'),
 ('farm_long',    'farm',    30, 13,  2, 2.9, 3.2, 'gable', 52, 0.70, 'stone', 'pale',  'farm'),
 ('farm_hip',     'farm',    14, 11,  2, 2.9, 3.1, 'hip',   60, 0.60, 'stone', 'pale',  'farm'),
 ('farm_hut',     'farm',    8,  6.5, 1, 2.6, 2.6, 'gable', 50, 0.90, 'stone', 'dark',  'hut'),
 ('shed_a',       'shed',    6,  5,   1, 2.6, 2.6, 'gable', 50, 0.50, 'boards','pale',  'shed'),
 ('shed_small',   'shed',    4,  4,   1, 2.4, 2.4, 'gable', 40, 0.40, 'boards','dark',  'shed'),
 ('shed_garage',  'shed',    7,  6,   1, 2.7, 2.7, 'flat',  0,  0.25, 'cream', 'dark',  'garage'),
 ('shed_hangar',  'shed',    11, 6.5, 1, 3.4, 3.4, 'gable', 40, 0.60, 'boards','dark',  'hangar'),
]

def bays(w, per=2.4): return max(1, int(w / per))

def facades(w, d, floors, style):
    n = bays(w); L = []
    def row(first, mid, k, pos): return ' '.join(mid if i != pos else first for i in range(k))
    if style in ('house', 'row', 'low', 'block', 'chalet'):
        door = n // 2 if n % 2 else n // 2 - 1
        up = 'bal' if style in ('chalet', 'house') else 'win'
        L.append('facade front 0 : ' + row('door', 'win', n, door))
        if floors > 1:
            mid = ' '.join(('bal' if (style == 'chalet' or (style == 'house' and i == door)) else 'win') for i in range(n))
            L.append('facade front 1-%d : %s' % (floors - 1, mid))
        L.append('facade back * : ' + ' '.join('small' if i % 2 == 0 else '.' for i in range(max(2, n - 1))))
        L.append('facade left * : . small'); L.append('facade right * : small')
    elif style in ('farm', 'hut'):
        k = max(3, n)
        L.append('facade front 0 : ' + ' '.join(('door' if i in (1, k - 2) else ('small' if i % 2 == 0 else '.')) for i in range(k)))
        if floors > 1: L.append('facade front 1 : ' + ' '.join('small' if i % 3 == 1 else '.' for i in range(k)))
        L.append('facade back * : ' + ' '.join('small' if i % 3 == 0 else '.' for i in range(k)))
        L.append('facade left * : small'); L.append('facade right * : small')
    elif style == 'barn':
        k = max(3, n // 2)
        L.append('facade front 0 : ' + ' '.join(('big' if i in (1, k - 2) else '.') for i in range(k)))
        L.append('facade back * : ' + ' '.join('.' for i in range(k)))
        L.append('facade left * : small')
    elif style == 'shed':
        L.append('facade front 0 : door')
    elif style == 'garage':
        L.append('facade front 0 : big')
    elif style == 'hangar':
        L.append('facade front 0 : big')
        L.append('facade left * : small')
    return L

def write(v):
    name, fam, w, d, fl, st, gr, roof, pitch, over, wall, rm, style = v
    h = round(pitch / 100 * d / 2, 2) if roof != 'flat' else 0.4
    wm, ws = WALL[wall]
    t = ['# %s (%s): %g x %g m, %d floor(s), %s roof%s' % (name, fam, w, d, fl, roof, '' if roof == 'flat' else ' at %d%%' % pitch),
         'size %g %g' % (w, d), 'floors %d %g ground=%g' % (fl, st, gr),
         'roof %s h=%g over=%g' % (roof, h, over),
         'mat wall mat=%s size=%d' % (wm, ws), 'mat roof mat=%s size=2' % ROOF[rm], 'mat core mat=%srubble.mat size=1' % M,
         'mat door color=%s' % ('#7a3b2e' if fam == 'village' else '#6b4a35' if fam == 'chalet' else '#5a4030'),
         'mat trim color=%s' % ('#c8bfa6' if wall in ('cream', 'ochre') else '#8a6a4c'),
         'mat metal color=#5a4332',
         'module door door %s' % ('1.0 1.9' if fam == 'shed' else '1.1 2.2'), 'module win window 1.0 1.4 sill=0.9 shutters',
         'module bal window 1.0 1.9 sill=0.1 shutters balcony', 'module small window 0.6 0.8 sill=1.1',
         'module big door %s' % ('3.2 3.0' if style in ('barn', 'hangar') else '2.6 2.3' if style == 'garage' else '2.2 2.3')]
    t += facades(w, d, fl, style)
    if style in ('house', 'village_a', 'row', 'chalet', 'farm') and roof != 'flat': t.append('chimney %g 0' % round(w * 0.28, 1))
    open(os.path.join(OUT, name + '.pig'), 'w').write('\n'.join(t) + '\n')
    return {'name': name, 'family': fam, 'floors': fl}

index = [write(v) for v in V]
json.dump(index, open(os.path.join(OUT, 'index.json'), 'w'), indent=0)
print(len(index), 'variants')
