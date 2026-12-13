#!/usr/bin/env bash
# Upload the climate-scenario page to public_html/test-scenario/ on the cPanel host,
# where it sits behind the hb.fzp.czu.cz entry-token gate (hb app wf-scenario).
#
#   bash tools/deploy_scenario.sh --app  [--dry-run]   page files of scenario/ from git HEAD
#   bash tools/deploy_scenario.sh --data [--dry-run]   data from wrf-scenario's stage on skirit
#   bash tools/deploy_scenario.sh --app --data         both
#
# The folder must exist and be gated already: the first upload is done by hb's
# tools/deploy-wf-folder.sh wf-scenario <dir>, which also writes the gate's .htaccess.
# This script:
#   - refuses unless /test-scenario/ answers 302 to the hub without a cookie;
#   - never uploads or touches .htaccess, and nothing outside the folder;
#   - --app: index.html, css/, js/ of scenario/ as in git HEAD (scenario/data/ is
#     ignored by git), index.html last;
#   - --data: $STRG/SCENARIO/WEB/stage on skirit (written by wrf-scenario
#     scripts/06_web/run_build_web.sh) goes straight from skirit to data/,
#     manifest.json last; files on the server that the stage no longer has are
#     removed only after the new ones are in place;
#   - checks afterwards with a gate token (made like hb does, key from hb's
#     server-secrets, never printed): page, manifest, one data file (and that it
#     comes compressed), the shared files in ../, and that the main site still
#     answers 200 with the same index.html.
# The page loads ../css/style.css, ../js/colors.js, ../js/geo.js, ../logo/ and
# ../boundaries/ from the main site (deploy_frontend.sh keeps those up to date).
# Cache-busters: bump ?v= in scenario/index.html when a scenario css/js file changes.
set -euo pipefail

REPO=$(cd "$(dirname "$0")/.." && pwd)
HB_REPO="$HOME/CC_Projects/hb.fzp.czu.cz"
APP_ID=wf-scenario
# shellcheck source=/dev/null
source "$HB_REPO/tools/wf-common.sh"      # SKIRIT, STRG, CPANEL, SITE, HUB, on_cpanel, status_of, load_app
load_app "$APP_ID"                         # FOLDER (test-scenario), SECRET
STAGE="$STRG/SCENARIO/WEB/stage"
KEYF="$STRG/.ssh/id_cpanel_czu"

DO_APP=0; DO_DATA=0; DRY=0
for a in "$@"; do
  case "$a" in
    --app) DO_APP=1 ;;
    --data) DO_DATA=1 ;;
    --dry-run) DRY=1 ;;
    *) echo "unknown option: $a" >&2; exit 2 ;;
  esac
done
[ $DO_APP = 1 ] || [ $DO_DATA = 1 ] || { echo "usage: $0 [--app] [--data] [--dry-run]" >&2; exit 2; }

P="$SITE/$FOLDER"
got=$(status_of "$P/")
[ "$got" = "302 $HUB" ] || { echo "REFUSED: $P/ answers '$got', not a redirect to the hub; the gate is not in place." >&2; exit 1; }
echo "Gate in place: $P/ -> $HUB"
main_before=$(curl -s "$SITE/index.html" | md5sum | cut -c1-32)

# Command on skirit that pipes its stdin to a command on the cPanel host.
CP_SSH="ssh -i '$KEYF' -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o ConnectTimeout=20 '$CPANEL'"

if [ $DO_APP = 1 ]; then
  files=$(cd "$REPO" && git ls-files scenario | grep -v '^scenario/data/' | grep -v '/\.htaccess$')
  [ -n "$files" ] || { echo "no files under scenario/ in git" >&2; exit 1; }
  echo "App files (git HEAD $(git -C "$REPO" rev-parse --short HEAD)):"
  echo "$files" | sed 's/^/  /'
  if [ -n "$(cd "$REPO" && git status --porcelain scenario | grep -v '^?? scenario/data/' || true)" ]; then
    echo "note: scenario/ has uncommitted changes; HEAD is uploaded, not the working tree"
  fi
  if [ $DRY = 0 ]; then
    rest=$(echo "$files" | grep -v '^scenario/index.html$' | sed 's|^scenario/||' | tr '\n' ' ')
    # css/ and js/ first, index.html last, so a visitor never gets a page that
    # asks for files that are not there yet.
    (cd "$REPO" && git archive --format=tar HEAD:scenario $rest) \
      | on_cpanel "set -e; cd public_html/$FOLDER; tar -xf - --no-overwrite-dir; chmod 644 $rest; chmod 755 css js"
    (cd "$REPO" && git archive --format=tar HEAD:scenario index.html) \
      | on_cpanel "set -e; cd public_html/$FOLDER; tar -xf -; chmod 644 index.html"
    echo "App uploaded."
  fi
fi

if [ $DO_DATA = 1 ]; then
  # What the stage has (path and size) and what the server has.
  stage_list=$(ssh -o BatchMode=yes "$SKIRIT" "cd '$STAGE' && find . -type f -printf '%P %s\n' | sort")
  [ -n "$stage_list" ] || { echo "stage $STAGE is empty or missing" >&2; exit 1; }
  echo "$stage_list" | grep -q '^manifest.json ' || { echo "stage has no manifest.json" >&2; exit 1; }
  n=$(echo "$stage_list" | wc -l); mb=$(echo "$stage_list" | awk '{s+=$2} END {printf "%.0f", s/1e6}')
  server_list=$(on_cpanel "cd public_html/$FOLDER && mkdir -p data && cd data && find . -type f -printf '%P\n' | sort" </dev/null)
  stale=$(LC_ALL=C comm -13 <(echo "$stage_list" | cut -d' ' -f1 | LC_ALL=C sort) <(echo "$server_list" | grep -v '^$' | LC_ALL=C sort || true) | grep -v '\.htaccess$' || true)
  echo "Data: $n files, $mb MB from skirit:$STAGE to public_html/$FOLDER/data/"
  [ -z "$stale" ] || { echo "Stale on the server (removed after the upload):"; echo "$stale" | sed 's/^/  /'; }
  if [ $DRY = 0 ]; then
    ssh -o BatchMode=yes "$SKIRIT" "set -e; cd '$STAGE'; tar -cf - --exclude=./manifest.json . | $CP_SSH \"set -e; cd public_html/$FOLDER/data; tar -xf - --no-overwrite-dir; find . -mindepth 1 -type d -exec chmod 755 {} +; find . -type f ! -name .htaccess -exec chmod 644 {} +\""
    ssh -o BatchMode=yes "$SKIRIT" "set -e; cat '$STAGE/manifest.json' | $CP_SSH \"set -e; cd public_html/$FOLDER/data; cat > manifest.json.tmp; chmod 644 manifest.json.tmp; mv -f manifest.json.tmp manifest.json\""
    if [ -n "$stale" ]; then
      # shellcheck disable=SC2086
      on_cpanel "cd public_html/$FOLDER/data && rm -f -- $(echo "$stale" | tr '\n' ' ')" </dev/null
    fi
    echo "Data uploaded."
  fi
fi

[ $DRY = 1 ] && { echo "Dry run: nothing uploaded."; exit 0; }

# ── Check through the gate ────────────────────────────────────────────────
exp=$(TZ=Europe/Prague date -d '+10 min' +%Y%m%d%H%M%S)
token="$exp.$(printf '%s' "$exp:$SECRET" | sha1sum | cut -d' ' -f1)"
jar=$(mktemp); trap 'rm -f "$jar"' EXIT
bad=0
check() {  # <label> <expected code> <url> [curl options]
  local lab=$1 want=$2 url=$3; shift 3
  local c; c=$(curl -s -b "$jar" -o /dev/null -w '%{http_code}' "$@" "$url" || true)
  if [ "$c" = "$want" ]; then echo "  ok   $lab ($c)"; else echo "  FAIL $lab: $c, expected $want"; bad=1; fi
}
c=$(curl -s -c "$jar" -o /dev/null -w '%{http_code} %{redirect_url}' "$P/?hbt=$token" || true)
[ "$c" = "302 $P/" ] || { echo "FAIL: token gave '$c'"; exit 1; }
echo "Checks with a gate token:"
check "page" 200 "$P/"
check "manifest" 200 "$P/data/manifest.json"
check "grid" 200 "$P/data/grid.json"
check "data file" 200 "$P/data/ssp245/tas_year.json"
check "css" 200 "$P/css/scenario.css"
for f in css/style.css js/colors.js js/geo.js boundaries/czechia.geojson boundaries/ohre.geojson logo/logoKV.png; do
  check "shared ../$f" 200 "$SITE/$f"
done
enc=$(curl -s -b "$jar" -H 'Accept-Encoding: gzip, br' -o /dev/null -D - "$P/data/ssp245/tas_year.json" | tr -d '\r' | awk -F': ' 'tolower($1)=="content-encoding"{print $2}')
if [ -n "$enc" ]; then echo "  ok   data file compressed ($enc)"; else echo "  FAIL data file not compressed"; bad=1; fi
if [ $DO_DATA = 1 ]; then
  made_stage=$(ssh -o BatchMode=yes "$SKIRIT" "grep -o '\"made\": *\"[^\"]*\"' '$STAGE/manifest.json'")
  made_live=$(curl -s -b "$jar" "$P/data/manifest.json" | grep -o '"made": *"[^"]*"' || true)
  if [ "$made_stage" = "$made_live" ]; then echo "  ok   live manifest is the stage's ($made_live)"; else echo "  FAIL manifest: live $made_live, stage $made_stage"; bad=1; fi
fi
c=$(status_of "$P/data/manifest.json"); [ "${c%% *}" = "403" ] && echo "  ok   data without cookie: 403" || { echo "  FAIL data without cookie: $c"; bad=1; }
c=$(status_of "$SITE/"); [ "${c%% *}" = "200" ] && echo "  ok   main site 200" || { echo "  FAIL main site: $c"; bad=1; }
main_after=$(curl -s "$SITE/index.html" | md5sum | cut -c1-32)
[ "$main_before" = "$main_after" ] && echo "  ok   main index.html unchanged" || { echo "  FAIL main index.html changed"; bad=1; }
[ $bad = 0 ] && echo "All checks passed: $P/" || { echo "SOME CHECKS FAILED"; exit 1; }
