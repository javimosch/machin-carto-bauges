#!/bin/sh
# web/pilot.wasm: vacille's core + Jolt compiled with zig. vacille is private and Jolt is large: both are
# used where they are, neither is copied here, and the module is not committed. Without them the jump game
# still flies; there is just no body to see or to hurt.
set -e
cd "$(dirname "$0")"
VACILLE=${VACILLE:?path to the vacille sources (private)}
JOLT=${JOLT:?path to a JoltPhysics checkout}
if [ ! -f "$VACILLE/src/core/character.h" ] || [ ! -d "$JOLT/Jolt" ]; then
    echo "no vacille or Jolt sources (VACILLE, JOLT): no pilot" >&2
    rm -f web/pilot.wasm
    exit 0
fi
mkdir -p build/jolt
FLAGS="-target wasm32-wasi -std=c++17 -O2 -fno-exceptions -fno-rtti -DNDEBUG -DJPH_OBJECT_LAYER_BITS=16 -D__EMSCRIPTEN__ -I$JOLT -include $PWD/game/pilot/nothreads.h -include stdlib.h -include cmath"
if [ ! -f build/jolt/libJolt.a ]; then
    echo "building Jolt for wasm (once, about a minute)"
    export FLAGS
    find "$JOLT/Jolt" -name '*.cpp' ! -name JobSystemThreadPool.cpp |
        xargs -P "$(nproc)" -I{} sh -c 'zig c++ $FLAGS -c {} -o build/jolt/$(echo {} | md5sum | cut -c1-16).o'
    zig ar rcs build/jolt/libJolt.a build/jolt/*.o
fi
# -idirafter: vacille has a math.h of its own, which must not shadow the C one
zig c++ $FLAGS -idirafter "$VACILLE/src/core" -c game/pilot/pilot.cpp -o build/pilot.o
zig c++ -target wasm32-wasi -O2 -mexec-model=reactor -Wl,--strip-all,-z,stack-size=1048576 build/pilot.o build/jolt/libJolt.a -o web/pilot.wasm
cp game/models/jumper.skin web/data/jumper.skin
echo "built web/pilot.wasm"
