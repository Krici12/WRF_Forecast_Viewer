"""Headless-Chrome check of the scenario page scenario/ (stdlib only, Chrome DevTools protocol).

Needs a Chrome with remote debugging on 127.0.0.1:9222, e.g.
    docker run -d --rm --name viewer-chrome --network host chromedp/headless-shell:latest
and a server for this checkout with a local copy of the scenario stage, e.g.
    SCEN_STAGE=/var/tmp/scen-stage python3 tools/dev/test_server.py . 8765

usage:
  python3 tools/dev/check_scenario.py calc <url of tools/dev/scenario_calc_test.html>
      unit tests of scenario/js/sc-calc.js; prints CALC OK or CALC FAIL: ...
  python3 tools/dev/check_scenario.py page <url of scenario/index.html> <width> <height> <out-prefix>
      loads the page, prints the lines below and writes <out-prefix>_*.png
      (screenshots go to the image-reader subagent, the main model cannot see them).
      LOADED  rectangles of header / panel / legend / raster, state, labels, legend
      REG     registration: largest distance in cells between a grid point and the
              grid point its overlay pixel was painted from (should be < 0.6)
      CLIP    opaque raster pixels outside Czechia (should be 0) and inside (> 0)
      SWITCH  year / variable / period kept across a scenario switch
      SMOOTH  20-year mean on at 2015 snaps to the first window, off returns its centre
      CHANGE  Czechia mean of the change map over the reference windows (about 0)
      CHART   chart lines, Czechia mean 2015-2034 against the build's cr_check
      RACE    a slow file overtaken by a newer switch never paints
      FAILLOAD a file that fails to load empties the map and says so
      TIP     value box and pin
      ERRORS  JS exceptions and console errors (must be none)
"""
import base64, json, os, socket, struct, sys, time, urllib.request


class WS:
    """Minimal websocket client for the DevTools protocol (same as check_page.py)."""
    def __init__(self, url):
        host, rest = url[5:].split("/", 1); h, p = host.split(":")
        self.s = socket.create_connection((h, int(p)), timeout=90)
        key = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall((f"GET /{rest} HTTP/1.1\r\nHost: {host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                        f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n").encode())
        buf = b""
        while b"\r\n\r\n" not in buf: buf += self.s.recv(4096)
        assert b" 101 " in buf.split(b"\r\n")[0], buf[:200]
        self.id = 0
        self.errors = []
    def _recvn(self, n):
        b = b""
        while len(b) < n:
            c = self.s.recv(n - len(b)); assert c; b += c
        return b
    def send(self, obj):
        d = json.dumps(obj).encode(); mask = os.urandom(4)
        hdr = b"\x81"
        if len(d) < 126: hdr += bytes([0x80 | len(d)])
        elif len(d) < 65536: hdr += bytes([0x80 | 126]) + struct.pack(">H", len(d))
        else: hdr += bytes([0x80 | 127]) + struct.pack(">Q", len(d))
        self.s.sendall(hdr + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(d)))
    def recv(self):
        data = b""
        while True:
            b1, b2 = self._recvn(2); n = b2 & 0x7F
            if n == 126: n = struct.unpack(">H", self._recvn(2))[0]
            elif n == 127: n = struct.unpack(">Q", self._recvn(8))[0]
            data += self._recvn(n)
            if b1 & 0x80: return json.loads(data)
    def call(self, method, **params):
        self.id += 1; self.send({"id": self.id, "method": method, "params": params})
        while True:
            m = self.recv()
            if m.get("id") == self.id:
                assert "error" not in m, m
                return m["result"]
            if m.get("method") == "Runtime.exceptionThrown":
                self.errors.append("EXC " + json.dumps(m["params"]["exceptionDetails"])[:400])
            if m.get("method") == "Runtime.consoleAPICalled" and m["params"]["type"] in ("error", "warning"):
                self.errors.append("CONSOLE " + json.dumps(m["params"]["args"])[:300])


def open_tab(url, w=1280, h=800):
    req = urllib.request.Request("http://127.0.0.1:9222/json/new?about:blank", method="PUT")
    tab = json.load(urllib.request.urlopen(req, timeout=20))
    ws = WS(tab["webSocketDebuggerUrl"])
    ws.call("Runtime.enable"); ws.call("Page.enable")
    ws.call("Emulation.setDeviceMetricsOverride", width=w, height=h,
            deviceScaleFactor=2 if w < 800 else 1, mobile=w < 800)
    ws.call("Page.navigate", url=url)
    return ws, tab


def close_tab(tab):
    try:
        urllib.request.urlopen(f"http://127.0.0.1:9222/json/close/{tab['id']}", timeout=10)
    except Exception:
        pass


def evaluate(ws, expr):
    r = ws.call("Runtime.evaluate", expression=expr, returnByValue=True, awaitPromise=True)
    if r.get("exceptionDetails"):
        return "EVAL ERROR: " + json.dumps(r["exceptionDetails"])[:300]
    return r["result"].get("value", r["result"])


def calc(url):
    ws, tab = open_tab(url)
    title = ""
    for _ in range(30):
        time.sleep(0.5)
        title = evaluate(ws, "document.title")
        if isinstance(title, str) and title.startswith("CALC"):
            break
    print(title)
    if not str(title).startswith("CALC OK"):
        print(evaluate(ws, "document.getElementById('out').textContent"))
    for e in ws.errors: print(e)
    close_tab(tab)
    return 0 if str(title).startswith("CALC OK") and not ws.errors else 1


def page(url, w, h, out):
    ws, tab = open_tab(url, w, h)
    ev = lambda e: evaluate(ws, e)
    def shot(name):
        png = ws.call("Page.captureScreenshot", format="png")["data"]
        open(f"{out}_{name}.png", "wb").write(base64.b64decode(png))
    deadline = time.time() + 60
    while time.time() < deadline:
        time.sleep(1)
        if ev("window.SC_READY===true") is True: break
    time.sleep(1.5)
    checks = os.path.join(os.path.dirname(os.path.abspath(__file__)), "check_scenario.js")
    ev(open(checks).read())
    bad = 0
    for name in ("LOADED", "REG", "CLIP"):
        r = ev(f"SCCHK.{name}()")
        print(name.ljust(7), r)
        bad += '"bad":true' in json.dumps(r)
    shot("map")
    for name in ("SWITCH", "SMOOTH", "CHANGE", "RACE", "FAILLOAD", "TIP", "CHART"):
        r = ev(f"SCCHK.{name}()")
        print(name.ljust(7), r)
        bad += '"bad":true' in json.dumps(r)
        if name in ("CHANGE", "TIP", "CHART"): shot(name.lower())
    print("ERRORS ", ws.errors if ws.errors else "none")
    close_tab(tab)
    return 1 if bad or ws.errors else 0


if __name__ == "__main__":
    if sys.argv[1] == "calc":
        sys.exit(calc(sys.argv[2]))
    sys.exit(page(sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]))
