"""Local test server for the viewer: frontend files (index.html, css/, js/) come
from this checkout; manifest.json, data/ and logo/ are proxied read-only from
the live site, so the page runs on today's real data without a local copy.

usage: python3 tools/dev/test_server.py <repo-root> <port>
       FAKE_IFS=1 ...   adds ifs_* datasets that reuse the GFS files (preview
                        of a driver that is not published yet)
       SCEN_STAGE=<dir> ...  serves scenario/data/ (the scenario page) from a local
                        copy of wrf-scenario's web stage (SCENARIO/WEB/stage on skirit)
       STAGE=<dir> ...  serves manifest.json and data/ from a local web-stage
                        instead (e.g. one built with wrf-forecast
                        postprocess/build_series.py --stage <dir>), with HTTP
                        range requests like the cPanel server (206 Partial Content)
"""
import http.server, json, os, sys, urllib.request
ROOT = sys.argv[1]; PORT = int(sys.argv[2]); LIVE = "https://weather-forecast.fzp.czu.cz"
FAKE = os.environ.get("FAKE_IFS") == "1"
STAGE = os.environ.get("STAGE")
SCEN_STAGE = os.environ.get("SCEN_STAGE")
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def log_message(self, *a): pass
    def send_local(self, fpath):
        """A file of the local stage; honours 'Range: bytes=a-b'."""
        try:
            size = os.path.getsize(fpath)
        except OSError:
            self.send_error(404); return
        ctype = "application/json" if fpath.endswith(".json") else "application/octet-stream"
        rng = self.headers.get("Range", "")
        a, b, code = 0, size - 1, 200
        if rng.startswith("bytes="):
            lo, _, hi = rng[6:].partition("-")
            a = int(lo) if lo else 0
            b = min(int(hi), size - 1) if hi else size - 1
            if a > b or a >= size:
                self.send_response(416); self.send_header("Content-Range", f"bytes */{size}"); self.end_headers(); return
            code = 206
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(b - a + 1))
        if code == 206:
            self.send_header("Content-Range", f"bytes {a}-{b}/{size}")
        self.end_headers()
        with open(fpath, "rb") as f:
            f.seek(a)
            left = b - a + 1
            while left > 0:
                buf = f.read(min(left, 1 << 20))
                if not buf: break
                self.wfile.write(buf); left -= len(buf)

    def do_GET(self):
        path = self.path.split("?")[0]
        if SCEN_STAGE and path.startswith("/scenario/data/"):
            fpath = os.path.normpath(os.path.join(SCEN_STAGE, path[len("/scenario/data/"):]))
            if not fpath.startswith(os.path.normpath(SCEN_STAGE) + os.sep):
                self.send_error(403); return
            self.send_local(fpath); return
        if STAGE and (path == "/manifest.json" or path.startswith("/data/")):
            fpath = os.path.normpath(os.path.join(STAGE, path.lstrip("/")))
            if not fpath.startswith(os.path.normpath(STAGE) + os.sep):
                self.send_error(403); return
            self.send_local(fpath); return
        if path == "/manifest.json" or path.startswith(("/data/", "/logo/")):
            src = path.replace("/data/ifs_", "/data/gfs_") if FAKE else path
            try:
                body = urllib.request.urlopen(LIVE + src, timeout=60).read()
            except Exception as e:
                self.send_error(502, str(e)); return
            if path == "/manifest.json" and FAKE:
                m = json.loads(body)
                for d in list(m["datasets"]):
                    if d["model"] == "GFS":
                        n = dict(d); n["id"] = d["id"].replace("gfs", "ifs"); n["model"] = "IFS"
                        n["label"] = d["label"].replace("GFS", "IFS"); n["path_prefix"] = d["path_prefix"].replace("gfs_", "ifs_")
                        m["datasets"].append(n)
                m["default_dataset"] = "ifs_wrf"
                body = json.dumps(m).encode()
            self.send_response(200); self.send_header("Content-Type", "image/png" if path.endswith(".png") else "application/json")
            self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
        else:
            super().do_GET()
http.server.ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
