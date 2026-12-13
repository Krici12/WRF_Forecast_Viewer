#!/usr/bin/env python3
"""
snapshot_stage.py (2026-12-13) - build the data of a frozen presentation copy of
the site from one past day, on skirit. Called by tools/make_snapshot.sh; it can
also be run by hand there.

It runs the pipeline's own build_web.py (and through it build_series.py) from
$STRG/FORECAST/postprocess, with two things changed:
  * "today" is the given day (00 UTC), so the axis is DAY 00 UTC .. +120 h;
  * the chunks of every model come from that day's 00 UTC cycle. A window the
    00 UTC cycle does not have whole (ARPEGE runs only 102 h, its last chunk
    holds one step) is taken from the newest later cycle of the same day that
    has it whole (ARPEGE 18 UTC from DAY+4 06 UTC on), so no hour is missing.
The map, the original datasets, the grids and the "Compare models" series file
are then exactly what build_web.py would have written. The output directory is
a fresh web stage (manifest.json + data/), never the live web-stage/.

manifest.json gets one more entry, read by the viewer (controls.js nowMs):
    "snapshot": {"now": "<ISO>", "day": "<YYYY-MM-DD>", "made": "<ISO>", "cycles": {...}}
"now" is the moment the copy treats as the present for good (default: DAY 00 UTC).

It refuses (exit 1) when a model lacks a window or its original chunk, unless
--allow-gaps is given. Nothing outside --out is written.

usage (on skirit):
    python3 snapshot_stage.py --day 2026-12-09 --out $STRG/FORECAST/snapshots/test [--now 2026-12-09T00:00:00Z]
"""
import argparse
import json
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

STRG = os.environ.get("STRG", "/storage/projects-du-praha/czu-fzp-hcv/home/kricnar")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--day", required=True, help="YYYY-MM-DD: the day whose 00 UTC cycles are shown")
    p.add_argument("--out", required=True, type=Path, help="new stage directory (must not be web-stage)")
    p.add_argument("--now", default=None, help="frozen present moment, ISO UTC (default: DAY 00 UTC)")
    p.add_argument("--postprocess", default=f"{STRG}/FORECAST/postprocess", help="dir with build_web.py")
    p.add_argument("--allow-gaps", action="store_true", help="build even if a window is missing")
    a = p.parse_args()

    out = a.out.resolve()
    if out.name == "web-stage" or out == (Path(STRG) / "FORECAST" / "web-stage").resolve():
        sys.exit("refusing to write into the live web-stage")
    day = datetime.strptime(a.day, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    now = (datetime.strptime(a.now, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
           if a.now else day)

    sys.path.insert(0, a.postprocess)
    import build_web as bw

    hours = bw.HOURS_AHEAD
    horizon = day + timedelta(hours=hours)
    windows = []
    t = day
    while t <= horizon:
        windows.append((t.strftime("%Y-%m-%d"), t.hour))
        t += timedelta(hours=bw.CHUNK_HOURS)

    # Cycles of the day per model: 00 UTC first, then the later ones newest first,
    # so a window missing in 00 UTC comes from as few other cycles as possible.
    chosen, used, gaps = {}, {}, []
    for model in bw.MODELS:
        cyc = {}
        for hh in ("00", "06", "12", "18"):
            d = bw.VIZ_DIR / f"{model}_AA_{day:%Y%m%d}-{hh}"
            if d.is_dir():
                cyc[hh] = (day.replace(hour=int(hh)), d)
        if "00" not in cyc:
            gaps.append(f"{model}: no {day:%Y%m%d}-00 cycle")
        order = ["00"] + [h for h in ("18", "12", "06") if h in cyc and h != "00"]
        chosen[model] = [cyc[h] for h in order if h in cyc]

    def chunk(d, date_str, hour):
        return d / f"forecast_{d.name}_d{bw.PRIMARY_DOMAIN:02d}_{date_str}T{hour:02d}.json"

    def complete(d, i):
        """The chunk of window i is whole in cycle d: the cycle also has the next
        window. The last chunk of a run holds only its final step (ARPEGE 00 UTC
        ends at +102 h with one step), which would leave a 5 h hole before the
        next cycle's chunk. The last window of the axis is always taken as whole."""
        if not chunk(d, *windows[i]).exists():
            return False
        return i == len(windows) - 1 or chunk(d, *windows[i + 1]).exists()

    def pinned_windows(model, hours_ahead, cycle=None):
        result = {}
        for i, (date_str, hour) in enumerate(windows):
            ranked = ([c for c in chosen[model] if complete(c[1], i)] +
                      [c for c in chosen[model] if not complete(c[1], i)])
            for init, d in ranked:
                f = chunk(d, date_str, hour)
                if f.exists():
                    if not (d / f"forecast_{d.name}_orig_{date_str}T{hour:02d}.json").exists():
                        gaps.append(f"{model}: original {date_str}T{hour:02d} missing in {d.name}")
                    result[(date_str, hour)] = (init, d, f)
                    break
            else:
                gaps.append(f"{model}: no chunk for {date_str}T{hour:02d}")
        names = sorted({e[1].name for e in result.values()})
        used[model] = names
        bw.log(f"  {model}: {len(result)}/{len(windows)} windows from {', '.join(names)}")
        return result, chosen[model]

    # build_web's own code, with "today" and the cycle choice replaced.
    bw.get_today_start = lambda: day
    bw.select_wrf_windows = pinned_windows
    bw.collect_cycles = lambda model, cycle=None: sorted(chosen.get(model, []), key=lambda x: x[0], reverse=True)

    # Dry pass over the windows first, so a gap stops the build before anything is written.
    for model in bw.MODELS:
        pinned_windows(model, hours)
    if gaps and not a.allow_gaps:
        for g in gaps:
            bw.log(f"!! {g}")
        sys.exit(f"{len(gaps)} gap(s) on {a.day}; pick another day or use --allow-gaps")
    gaps.clear()

    rc = bw.build_web(out, hours)
    if rc != 0:
        sys.exit(rc)

    mpath = out / "manifest.json"
    m = json.loads(mpath.read_text())
    if not m.get("series"):
        sys.exit("the series file was not built (Compare models would fall back to the chunks)")
    m["snapshot"] = {
        "now": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "day": a.day,
        "made": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "cycles": used,
    }
    mpath.write_text(json.dumps(m, indent=2))
    bw.log(f"snapshot: now={m['snapshot']['now']} axis {m['today_start']} .. {m['horizon']}")
    for model, names in used.items():
        bw.log(f"  {model}: {', '.join(names)}")


if __name__ == "__main__":
    main()
