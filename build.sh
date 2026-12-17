#!/bin/sh
# src/core.src -> web/core.wasm (needs machin and zig)
set -e
cd "$(dirname "$0")"
MACHIN=${MACHIN:-$(command -v machin || echo "$HOME/.local/bin/machin")}
mkdir -p build
"$MACHIN" encode src/core.src src/flight.src > build/app.mfl
"$MACHIN" build build/app.mfl --target wasm -o web/core.wasm

cp game/models/plane_body.mesh game/models/plane_prop.mesh web/data/
./build-pilot.sh
