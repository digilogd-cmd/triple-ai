#!/bin/sh
# TRIPLE AI: http://127.0.0.1:8721 (Ctrl+C to stop)
cd "$(dirname "$0")" || exit 1
if ! python3 -c "import sys; sys.exit(sys.version_info < (3, 9))" 2>/dev/null; then
  echo "Python 3.9 or newer is needed. Install it, then try again."
  echo "https://www.python.org/downloads/"
  exit 1
fi
exec python3 -m council3.server --port 8721 --open
