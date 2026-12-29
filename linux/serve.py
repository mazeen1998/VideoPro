#!/usr/bin/env python3
"""Hosts VideoPro. Needs Python 3.8 or newer and nothing else.

    python3 serve.py                                            only for this computer: http://localhost:8770
    python3 serve.py --host 0.0.0.0 --cert c.pem --key k.pem    for other computers: https://<this computer>:8770
    python3 serve.py --root /srv/videopro/web --port 9000       another folder, another port

Browsers only let a page work with video when it comes over https or from the same computer. So for other computers
there has to be a certificate, here or in a web server in front of this one (see nginx.conf).

The videos never come here. They stay in the browser of whoever is editing; this only hands out the editor.
"""
import argparse
import gzip
import http.server
import os
import ssl
import sys
import threading
import urllib.parse
from email.utils import formatdate

HERE = os.path.dirname(os.path.abspath(__file__))
LOCAL = ("127.0.0.1", "localhost", "::1")

TYPES = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".json": "application/json",
    ".webmanifest": "application/manifest+json", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".png": "image/png",
}
SQUEEZE = {".html", ".js", ".mjs", ".css", ".txt", ".json", ".webmanifest", ".wasm", ".svg"}

# Nothing may be loaded from or sent to another place. The same as in the Windows and Android apps.
POLICY = ("default-src 'self' blob: data:; script-src 'self' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline' blob:; "
          "connect-src 'self' blob: data:; worker-src 'self' blob:; object-src 'none'; frame-src 'none'; base-uri 'self'; form-action 'none'")

squeezed = {}
gate = threading.Lock()


def packed(path, stamp):
    """The file made smaller for the way, done once and then remembered."""
    with gate:
        old = squeezed.get(path)
        if old and old[0] == stamp:
            return old[1]
        with open(path, "rb") as f:
            data = gzip.compress(f.read(), 6)
        squeezed[path] = (stamp, data)
        return data


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "VideoPro"
    sys_version = ""
    timeout = 60
    root = ""

    def do_GET(self):
        self.answer(True)

    def do_HEAD(self):
        self.answer(False)

    def find(self):
        """The file that is asked for, or None. Nothing outside the folder, and nothing hidden."""
        name = urllib.parse.unquote(self.path.split("?", 1)[0].split("#", 1)[0]).lstrip("/") or "index.html"
        if "\\" in name or "\0" in name or ":" in name or any(p.startswith(".") for p in name.split("/")):
            return None
        path = os.path.realpath(os.path.join(self.root, *name.split("/")))
        inside = path.startswith(self.root + os.sep)
        return path if inside and os.path.isfile(path) else None

    def answer(self, body):
        path = self.find()
        if not path:
            return self.plain(404, b"Not found", body)
        ext, st = os.path.splitext(path)[1].lower(), os.stat(path)
        stamp = (st.st_mtime_ns, st.st_size)
        small = ext in SQUEEZE and "gzip" in self.headers.get("Accept-Encoding", "")
        tag = '"%x-%x%s"' % (st.st_mtime_ns, st.st_size, "-z" if small else "")
        if tag in [t.strip() for t in self.headers.get("If-None-Match", "").split(",")]:
            self.send_response(304)
            self.common(tag)
            self.end_headers()
            return
        data = packed(path, stamp) if small else None
        self.send_response(200)
        self.send_header("Content-Type", TYPES.get(ext, "application/octet-stream"))
        self.send_header("Content-Length", str(len(data) if small else st.st_size))
        self.send_header("Last-Modified", formatdate(st.st_mtime, usegmt=True))
        if small:
            self.send_header("Content-Encoding", "gzip")
        if ext == ".html":
            self.send_header("Content-Security-Policy", POLICY)
        self.common(tag)
        self.end_headers()
        if not body:
            return
        if small:
            self.wfile.write(data)
            return
        left = st.st_size
        with open(path, "rb") as f:
            while left > 0:
                block = f.read(min(1 << 20, left))
                if not block:                       # the file became shorter meanwhile
                    self.close_connection = True
                    return
                self.wfile.write(block)
                left -= len(block)

    def common(self, tag):
        self.send_header("ETag", tag)
        self.send_header("Vary", "Accept-Encoding")
        self.send_header("Cache-Control", "no-cache")   # kept by the browser, but it asks whether there is a newer one
        self.always()

    def always(self):
        # the first two let the speech model use several processor cores
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")

    def plain(self, code, text, body=True):
        self.send_response(code)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(text)))
        self.always()
        self.end_headers()
        if body:
            self.wfile.write(text)

    def log_message(self, fmt, *args):
        if len(args) > 1 and str(args[1]).startswith(("4", "5")):
            super().log_message(fmt, *args)


class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = os.name != "nt"       # on Windows this would let two programs share the port
    tls = None

    def finish_request(self, request, address):
        # the greeting of https is done here, in the visitor's own thread, so a slow one doesn't hold up the others
        if self.tls:
            request.settimeout(20)
            request = self.tls.wrap_socket(request, server_side=True)
        try:
            super().finish_request(request, address)
        finally:
            if self.tls:
                request.close()

    def handle_error(self, request, address):
        if not isinstance(sys.exc_info()[1], OSError):
            super().handle_error(request, address)      # somebody who closes the page early is not an error


def main():
    a = argparse.ArgumentParser(description="Hosts VideoPro.")
    a.add_argument("--host", default="127.0.0.1", help="0.0.0.0 lets other computers in (default: only this one)")
    a.add_argument("--port", type=int, default=8770)
    a.add_argument("--root", help="the folder with index.html (default: web, next to this file)")
    a.add_argument("--cert", help="certificate for https, a .pem file")
    a.add_argument("--key", help="its key, if that is a file of its own")
    o = a.parse_args()

    root = o.root or next((p for p in (os.path.join(HERE, "web"), os.path.join(HERE, "..", "web")) if os.path.isdir(p)), "")
    if not os.path.isfile(os.path.join(root, "index.html")):
        sys.exit("The web folder was not found. Say where it is with --root")
    Handler.root = os.path.realpath(root)
    tls = None
    if o.cert:
        tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        try:
            tls.load_cert_chain(o.cert, o.key)
        except (OSError, ssl.SSLError) as e:
            sys.exit("The certificate could not be used: %s" % (e.strerror or e))
    try:
        s = Server((o.host, o.port), Handler)
    except OSError as e:
        sys.exit("Port %d can't be used (%s). Choose another one with --port" % (o.port, e.strerror or e))
    s.tls = tls
    local = o.host in LOCAL
    print("VideoPro on %s://%s:%d/" % ("https" if o.cert else "http", "localhost" if local or o.host == "0.0.0.0" else o.host, o.port), flush=True)
    if not local and not o.cert:
        print("Other computers can open this, but their browsers will not let it edit video without https. "
              "Give a certificate with --cert, or put a web server with https in front (see nginx.conf).", flush=True)
    try:
        s.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
