#!/bin/sh
# Serve the map locally (a browser will not load wasm from a file). Usage: ./run.sh [port]
cd "$(dirname "$0")/web"
echo "http://127.0.0.1:${1:-8731}/"
exec python3 -m http.server "${1:-8731}" --bind 127.0.0.1
