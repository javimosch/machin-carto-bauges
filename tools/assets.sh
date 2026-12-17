#!/bin/sh
# Rebuild game/models/*.mesh and jumper.skin: forma models, ossature rigs, elan moves. Only needed to change them.
set -e
cd "$(dirname "$0")/.."
FORMA=${FORMA:?path to og_forma.sh (forma)}
OSSATURE=${OSSATURE:?path to the ossature binary}
ELAN=${ELAN:?path to the elan binary}
W=$(mktemp -d /tmp/bauges-assets.XXXXXX)
trap 'rm -rf "$W"' EXIT
for part in body prop; do
    python3 game/models/plane.py $part > "$W/$part.forma"
    "$FORMA" "$W" eval --strict --scene --out $part.glb $part.forma >/dev/null
    python3 tools/glb2mesh.py "$W/$part.glb" game/models/plane_$part.mesh
done
python3 game/models/jumper.py > "$W/jumper.forma"
"$FORMA" "$W" eval --strict --scene --out jumper.glb jumper.forma >/dev/null
"$OSSATURE" rig "$W/jumper.glb" -o "$W/rigged.glb" >/dev/null
for p in arch track dive turnl turnr glide brake; do "$ELAN" make --no-weight game/poses/$p.pose:0.7 -o "$W/$p" >/dev/null; done
"$ELAN" make --no-weight game/poses/sit.pose:1.2 -o "$W/sit" >/dev/null
"$ELAN" make --from lie_back stand -o "$W/back" >/dev/null
"$ELAN" make --from lie_front stand -o "$W/front" >/dev/null
"$ELAN" make stride_l@0.5:0.6 stride_r@1.1:0.6 stride_l@1.7:0.6 stride_r@2.3:0.6 stride_l@2.9:0.6 -o "$W/walk" >/dev/null
"$ELAN" make wave_out wave_in:0.6 wave_out:0.6 wave_in:0.6 stand -o "$W/wave" >/dev/null
clips=
for c in arch track dive turnl turnr glide brake back front wave walk sit; do
    "$ELAN" retarget "$W/$c" "$W/rigged.glb" -o "$W/p_$c" >/dev/null
    if [ $c = walk ]; then clips="$clips $c=$W/p_$c.glb:loop"; else clips="$clips $c=$W/p_$c.glb"; fi
done
python3 tools/glb2skin.py game/models/jumper.skin "$W/rigged.glb" $clips
