#!/bin/sh
# TRIPLE AI: http://127.0.0.1:8721 (Ctrl+C to stop)
cd "$(dirname "$0")" || exit 1
exec python3 -m council3.server --port 8721 --open
