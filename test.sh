#!/bin/sh
set -e
cd "$(dirname "$0")"
MACHIN=${MACHIN:-$(command -v machin || echo "$HOME/.local/bin/machin")}
mkdir -p build
"$MACHIN" encode src/core.src src/flight.src tests/core_test.src > build/test.mfl
"$MACHIN" build build/test.mfl -o build/core_test
timeout 25 build/core_test
./build.sh
if command -v node >/dev/null; then timeout 25 node tests/wasm_test.js; fi
node tests/pilot_test.js
