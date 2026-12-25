#!/usr/bin/env python3
"""Packs VideoPro for Linux: dist/VideoPro-Linux.tar.gz, with the editor, a small server and what a web server needs to know.

    python linux/build.py          works on Windows and on Linux
"""
import gzip
import os
import sys
import tarfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
WEB = os.path.join(ROOT, "web")
OUT = os.path.join(ROOT, "dist", "VideoPro-Linux.tar.gz")
OWN = ["videopro.sh", "serve.py", "nginx.conf", "videopro.service", "README.txt"]


def main():
    if not os.path.isfile(os.path.join(WEB, "lib", "transformers", "transformers.js")):
        sys.exit("web/lib/transformers/transformers.js is missing. Run tools\\get-ai.ps1 first.")
    files = [(os.path.join(HERE, n), n) for n in OWN] + [(os.path.join(ROOT, "LICENSE"), "LICENSE")]
    for folder, dirs, names in os.walk(WEB):
        dirs.sort()
        files += [(os.path.join(folder, n), os.path.relpath(os.path.join(folder, n), ROOT).replace(os.sep, "/")) for n in sorted(names)]
    for path, name in files[:len(OWN)]:
        with open(path, "rb") as f:
            if b"\r" in f.read():
                sys.exit(name + " has Windows line endings, which Linux can't run.")
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    newest = int(max(os.stat(p).st_mtime for p, _ in files))
    with open(OUT + ".part", "wb") as raw, gzip.GzipFile("", "wb", 6, raw, newest) as z, tarfile.open(fileobj=z, mode="w") as t:
        for path, name in files:
            i = tarfile.TarInfo("videopro/" + name)
            i.size, i.mtime, i.mode = os.path.getsize(path), int(os.stat(path).st_mtime), 0o755 if name.endswith((".sh", "serve.py")) else 0o644
            with open(path, "rb") as f:
                t.addfile(i, f)
    os.replace(OUT + ".part", OUT)
    print("Built %s (%.1f MB, %d files)" % (OUT, os.path.getsize(OUT) / 1048576, len(files)))


if __name__ == "__main__":
    main()
