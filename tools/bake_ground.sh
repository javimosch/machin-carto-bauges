#!/bin/sh
# web/data/detail.png: three 512 px tiling materials (rock, turf, needles) stacked, from game/terrain/*.mat with machin-texgen.
# Needs TEXGEN=path/to/texgen and python3 with PIL.
set -e
cd "$(dirname "$0")/.."
T=${TEXGEN:-texgen}; W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
for m in rock turf needles; do "$T" render game/terrain/$m.mat --out "$W/$m" --size 512 >/dev/null; done
python3 - "$W" <<'P'
import sys
from PIL import Image
w=sys.argv[1]; out=Image.new('RGB',(512,1536))
for i,m in enumerate(('rock','turf','needles')): out.paste(Image.open(f'{w}/{m}/albedo.png').convert('RGB').resize((512,512)),(0,i*512))
out.save('web/data/detail.png',optimize=True)
P
echo "web/data/detail.png"
