#!/usr/bin/env bash
# Serve web/ over localhost so WebUSB / Web MIDI / File System Access work (secure context).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HOST="${HOST:-127.0.0.1}"
PORT="${PORT:-8080}"
if (($# >= 1)); then
    PORT="$1"
fi

cat <<EOF
Serving $ROOT/web at http://localhost:$PORT/
(Use http://localhost, not the raw LAN IP: browser secure-context APIs need localhost or HTTPS.)
Press Ctrl-C to stop.
EOF

exec python3 -m http.server "$PORT" --bind "$HOST" --directory "$ROOT/web"
