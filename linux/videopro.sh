#!/bin/sh
# Opens VideoPro on this computer, in a window of its own when Chrome or Chromium is here.
#   ./videopro.sh            another port:  VIDEOPRO_PORT=9000 ./videopro.sh
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd) || exit 1
port=${VIDEOPRO_PORT:-8770}
url="http://localhost:$port/"

command -v python3 >/dev/null 2>&1 || { echo "VideoPro needs Python 3. Install the package python3, then try again." >&2; exit 1; }

# is it VideoPro that answers there already?
up() { python3 -c 'import sys, urllib.request as r
try: sys.exit(b"<title>VideoPro" not in r.build_opener(r.ProxyHandler({})).open(sys.argv[1], timeout=2).read(4000))
except Exception: sys.exit(1)' "$url"; }

server=
if ! up; then
    python3 "$here/serve.py" --port "$port" &
    server=$!
    trap 'kill "$server" 2>/dev/null' EXIT
    trap 'exit 130' INT TERM HUP
    n=0
    until up; do
        n=$((n + 1))
        kill -0 "$server" 2>/dev/null || exit 1
        [ "$n" -lt 40 ] || { echo "VideoPro did not start." >&2; exit 1; }
        sleep 0.25
    done
fi

for b in google-chrome google-chrome-stable microsoft-edge microsoft-edge-stable chromium chromium-browser; do
    if command -v "$b" >/dev/null 2>&1; then "$b" --app="$url" >/dev/null 2>&1 & opened=1; break; fi
done
if [ -z "$opened" ]; then
    echo "Google Chrome was not found. VideoPro works best in it."
    command -v xdg-open >/dev/null 2>&1 && xdg-open "$url" >/dev/null 2>&1 &
fi

if [ -n "$server" ]; then
    echo "VideoPro is running at $url"
    echo "Leave this window open while you edit. Ctrl+C ends it."
    wait "$server"
fi
