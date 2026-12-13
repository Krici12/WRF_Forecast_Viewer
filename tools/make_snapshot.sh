#!/usr/bin/env bash
# make_snapshot.sh (2026-12-13) - a frozen copy of the whole site for a
# presentation, e.g. https://weather-forecast.fzp.czu.cz/test/
#
# The copy is the frontend of git HEAD (index.html, css/, js/, logo/,
# boundaries/) with the data of ONE past day, built on skirit by
# tools/snapshot_stage.py through the pipeline's own build_web.py (map, original
# datasets, "Compare models" series file). Its manifest.json carries
# "snapshot": {"now": ...}, so the page treats that moment as the present for
# good (controls.js nowMs). Nothing updates it afterwards: the HPC publish job
# writes only public_html/data/ and public_html/manifest.json, and
# deploy_frontend.sh only index.html, css/ and js/ at the top level.
#
# Route: kriciserver -> skirit ($STRG/FORECAST/snapshots/<dir>/) -> cPanel
# public_html/<dir>/ (the cPanel key lives on skirit, as for deploy_frontend.sh).
# The upload goes to <dir>.new first and is then renamed, so the old copy stays
# whole until the new one is complete. A <dir> that exists on the server is
# replaced only if its manifest.json has "snapshot" (i.e. it was made by this
# script); anything else there is refused.
#
# usage:
#   bash tools/make_snapshot.sh --day 2026-12-09 --dir test [--now 2026-12-09T00:00:00Z] [--dry-run]
#     --day   the day whose 00 UTC model runs fill the five-day axis
#     --dir   folder under public_html (lower-case letters, digits, - and _)
#     --now   the frozen present moment (default: --day 00:00 UTC)
#     --dry-run  build and check on skirit, upload nothing
set -euo pipefail

SKIRIT="krici52@skirit.metacentrum.cz"
STRG="/storage/projects-du-praha/czu-fzp-hcv/home/kricnar"
CPANEL="weatherforecastf@89.233.145.252"
SITE="https://weather-forecast.fzp.czu.cz"
RESERVED="data css js logo boundaries cgi-bin manifest.json index.html"   # any other existing folder is refused unless it is a snapshot

say(){ printf '[snapshot] %s\n' "$*"; }
die(){ printf '[snapshot] ERROR: %s\n' "$*" >&2; exit 1; }

DAY="" DIR="" NOW="" DRY=0
while [ $# -gt 0 ]; do
  case "$1" in
    --day) DAY="$2"; shift 2;;
    --dir) DIR="$2"; shift 2;;
    --now) NOW="$2"; shift 2;;
    --dry-run) DRY=1; shift;;
    *) die "unknown argument $1";;
  esac
done
[[ "$DAY" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || die "--day YYYY-MM-DD is required"
[[ "$DIR" =~ ^[a-z0-9][a-z0-9_-]*$ ]] || die "--dir must be lower-case letters, digits, - or _"
for r in $RESERVED; do [ "$DIR" != "$r" ] || die "--dir $DIR is a folder of the live site"; done
[ -z "$NOW" ] || [[ "$NOW" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]] || die "--now must look like 2026-12-09T00:00:00Z"

cd "$(git rev-parse --show-toplevel)"
[ -z "$(git status --porcelain -- index.html css js logo boundaries tools/snapshot_stage.py)" ] \
  || die "uncommitted changes in the frontend; the copy is made from git HEAD, commit first"

SNAP="$STRG/FORECAST/snapshots/$DIR"
say "day $DAY, folder /$DIR/, frontend $(git rev-parse --short HEAD), stage on skirit: $SNAP"

# --- 1. frontend of HEAD, kept from search engines (a duplicate of the real site) ---
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
git archive HEAD -- index.html css js logo boundaries | tar -x -C "$TMP"
grep -q 'name="robots"' "$TMP/index.html" || \
  sed -i '0,/<meta charset[^>]*>/s//&\n<meta name="robots" content="noindex, nofollow">/' "$TMP/index.html"
grep -q 'name="robots"' "$TMP/index.html" || die "could not add the robots tag to index.html"

# --- 2. build the data on skirit (fresh stage dir, hard links into VISUALIZATION) ---
ssh -o BatchMode=yes "$SKIRIT" "rm -rf '$SNAP.build' && mkdir -p '$SNAP.build'"
scp -q -o BatchMode=yes tools/snapshot_stage.py "$SKIRIT:$SNAP.build/.snapshot_stage.py"
SITE_DIR="$SNAP.build/$DIR.new"     # named as the folder it becomes on the server, for sftp put -r
tar -c -C "$TMP" . | ssh -o BatchMode=yes "$SKIRIT" "mkdir -p '$SITE_DIR' && tar -x -C '$SITE_DIR'"
say "building the data on skirit (a few minutes, mostly the series file)..."
ssh -o BatchMode=yes "$SKIRIT" "cd '$SNAP.build' && nice -n 19 python3 .snapshot_stage.py --day '$DAY' --out '$SITE_DIR' ${NOW:+--now '$NOW'} > build.log 2>&1" \
  || { ssh -o BatchMode=yes "$SKIRIT" "tail -30 '$SNAP.build/build.log'"; die "build failed (log: $SNAP.build/build.log)"; }
ssh -o BatchMode=yes "$SKIRIT" "grep -E 'snapshot:|windows from|Series:|Total staged' '$SNAP.build/build.log'; rm -f '$SITE_DIR/.series_meta.json'; du -sh '$SITE_DIR' | cut -f1"
[ "$DRY" -eq 0 ] || { say "dry run: stage left in $SITE_DIR, nothing uploaded"; exit 0; }

# --- 3. upload to public_html/<dir>.new, then swap ---
REMOTE=$(cat <<REMOTE
set -e
KEY="$STRG/.ssh/id_cpanel_czu"
OPTS="-i \$KEY -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=20"
cd "$SNAP.build"
ssh -n \$OPTS "$CPANEL" "cd public_html && if [ -e '$DIR' ] && ! grep -q '\"snapshot\"' '$DIR/manifest.json' 2>/dev/null; then echo 'public_html/$DIR exists and is not a snapshot' >&2; exit 3; fi; rm -rf '$DIR.new'"
printf 'cd public_html\nput -r %s\n' "$DIR.new" > put.bat
sftp \$OPTS -b put.bat "$CPANEL" < /dev/null > sftp.log 2>&1 || { tail -5 sftp.log >&2; exit 4; }
ssh -n \$OPTS "$CPANEL" "cd public_html && find '$DIR.new' -type d -exec chmod 755 {} + && find '$DIR.new' -type f -exec chmod 644 {} + && if [ -e '$DIR' ]; then mv '$DIR' '$DIR.old'; fi && mv '$DIR.new' '$DIR' && rm -rf '$DIR.old' && du -sm '$DIR'"
echo UPLOAD-DONE
REMOTE
)
say "uploading to public_html/$DIR.new on the cPanel host and swapping it in..."
# Every ssh/sftp inside REMOTE reads /dev/null: the script itself comes over stdin,
# and an ssh reading stdin would swallow the rest of it (the first try did).
OUT=$(ssh -o BatchMode=yes "$SKIRIT" "bash -s" <<<"$REMOTE") || die "upload failed: $OUT"
printf '%s\n' "$OUT" | grep -v UPLOAD-DONE | sed 's/^/[snapshot]   MB on the server: /'
[[ "$OUT" == *UPLOAD-DONE* ]] || die "the upload did not run to its end"
ssh -o BatchMode=yes "$SKIRIT" "rm -rf '$SNAP' && mv '$SNAP.build' '$SNAP'"

# --- 4. check what the server now serves ---
say "checking $SITE/$DIR/ ..."
curl -sf "$SITE/$DIR/manifest.json" -o "$TMP/manifest.json" || die "manifest.json not served"
python3 -I - "$TMP/manifest.json" "$SITE/$DIR" <<'PY'
import json, sys, urllib.request
m = json.load(open(sys.argv[1])); base = sys.argv[2]
assert m.get("snapshot", {}).get("now"), "manifest has no snapshot.now"
paths = ["index.html", "logo/logoKV.png", "boundaries/czechia.geojson"]
for d in m["datasets"]:
    paths += [f"{d['path_prefix']}/{d['grid_file']}"] + [f"{d['path_prefix']}/{f}" for f in d["files"]]
bad = []
for p in paths:
    try:
        r = urllib.request.urlopen(urllib.request.Request(f"{base}/{p}", method="HEAD"), timeout=30)
        if r.status != 200: bad.append(f"{p} {r.status}")
    except Exception as e:
        bad.append(f"{p} {e}")
s = m["series"]; k = 12345; n = s["record_bytes"]
r = urllib.request.urlopen(urllib.request.Request(f"{base}/{s['file']}", headers={"Range": f"bytes={k*n}-{k*n+n-1}"}), timeout=30)
body = r.read()
if r.status != 206 or len(body) != n: bad.append(f"series range: {r.status} {len(body)} bytes")
print(f"[snapshot] {len(paths)} files and one series record checked, {len(bad)} problem(s)")
for b in bad: print("[snapshot]   " + b)
print(f"[snapshot] now {m['snapshot']['now']}, axis {m['today_start']} .. {m['horizon']}")
sys.exit(1 if bad else 0)
PY
say "done: $SITE/$DIR/"
