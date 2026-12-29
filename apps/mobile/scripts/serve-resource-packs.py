"""Serve this project's generated resource packs for local device verification."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
from urllib.parse import unquote, urlsplit

MOBILE = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--version", default="v1.11.8-hexrogue-tavern.2")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8791)
    args = parser.parse_args()
    if not re.fullmatch(r"v[\w.-]+", args.version):
        parser.error("Invalid version")
    directory = (MOBILE / "build/resource-packs" / args.version).resolve()
    if not (directory / "resource-packs.json").is_file():
        parser.error(f"Resource packs are missing: {directory}")

    class Handler(BaseHTTPRequestHandler):
        def do_HEAD(self):
            self.send_file(False)

        def do_GET(self):
            self.send_file(True)

        def send_file(self, body):
            name = unquote(urlsplit(self.path).path).lstrip("/")
            if "/" in name or "\\" in name or not (name.endswith(".zip") or name == "resource-packs.json"):
                self.send_error(404)
                return
            target = directory / name
            if not target.is_file():
                self.send_error(404)
                return
            size = target.stat().st_size
            start, end = 0, size - 1
            partial = self.headers.get("Range")
            if partial:
                match = re.fullmatch(r"bytes=(\d+)-(\d*)", partial)
                if not match or int(match[1]) >= size:
                    self.send_response(416)
                    self.send_header("Content-Range", f"bytes */{size}")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                start = int(match[1])
                if match[2]:
                    end = min(end, int(match[2]))
                if end < start:
                    self.send_error(416)
                    return
            self.send_response(206 if partial else 200)
            self.send_header("Content-Type", "application/zip" if name.endswith(".zip") else "application/json")
            self.send_header("Content-Length", str(end - start + 1))
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Cache-Control", "no-cache")
            if partial:
                self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
            self.end_headers()
            if body:
                try:
                    with target.open("rb") as source:
                        source.seek(start)
                        left = end - start + 1
                        while left:
                            block = source.read(min(left, 65536))
                            if not block:
                                break
                            self.wfile.write(block)
                            left -= len(block)
                except (BrokenPipeError, ConnectionResetError):
                    pass

    server = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"Resources: {directory}\nListening: http://{args.host}:{args.port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
