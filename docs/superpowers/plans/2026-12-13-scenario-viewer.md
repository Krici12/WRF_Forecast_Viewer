# Climate scenario page `/test-scenario/` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A gated page at `https://weather-forecast.fzp.czu.cz/test-scenario/` that shows the wrf-scenario CMIP6 downscaling (ssp245, ssp585; 2015–2099) over Czechia as yearly/seasonal/monthly maps, changes vs 2015–2034, climate indices and a time-series chart.

**Architecture:** A build script in `wrf-scenario` turns the daily `SAMPLES/*.nc` into JSON files per scenario × variable × period on skirit; `tools/deploy_scenario.sh` in this repo copies them and the page (`scenario/`) to `public_html/test-scenario/`, behind the hb entry-token gate. The page reuses `css/style.css`, `js/colors.js`, `js/geo.js` of the forecast and adds its own modules; the forecast itself is not changed.

**Tech Stack:** Python 3.12 + numpy + netCDF4 (skirit), vanilla JS + Leaflet 1.9.4, bash, PHP (hb hub).

**Spec:** `docs/superpowers/specs/2026-12-13-scenario-viewer-design.md`

## Global Constraints

- Page language English; hb tile text Czech. No long dashes (—) in any text written for people.
- Remote folder `test-scenario` (one variable in scripts); local source folder `scenario/`.
- Root `index.html`, `css/`, `js/`, `boundaries/`, `logo/` of the forecast are not modified.
- Leaflet 1.9.4 from cdnjs, classic global scripts, `?v=` cache-busters on own files.
- Periods: `year`, `djf`, `mam`, `jja`, `son`, `01`…`12` (DJF = Dec of previous year + Jan + Feb, labelled by the Jan/Feb year; winter 2015 = null).
- Variables: `tas`, `tasmax`, `tasmin` (°C, mean of daily values), `pr` (mm, sum); indices (days): `tx30` Tmax ≥ 30, `su25` Tmax ≥ 25, `fd` Tmin < 0, `id` Tmax < 0, `tr` Tmin ≥ 20, `r10` P ≥ 10, `r30` P ≥ 30.
- Reference 2015–2034 (DJF: 2016–2034). Moving mean: centred window `[Y-9, Y+10]`, 20 values, windows 2015–2034 … 2080–2099.
- Change: difference for temperatures and indices, percent for `pr`.
- Default state: `ssp245`, `tas`, `year`, Values, slider on the current year.
- MetaCentrum: the build reads `SAMPLES/` only and writes only `$STRG/SCENARIO/WEB/`; run with `nice`.
- Gate must be live before any data or page file goes to `public_html/test-scenario/`.

## Review Focus

1. Winter 2015 and other `null` values: map shows nothing there, chart breaks the line, averages and reference skip them.
2. `pr` change in % with a tiny reference (dry month): reference < 0.1 mm gives `null`, not ±∞.
3. A slow file overtaken by a newer switch (scenario, variable, period) must never paint (sequence token).
4. Turning the 20-year mean on at 2015 or 2099 snaps to the nearest valid window; turning it off returns to the window's centre year.
5. A scenario with a shorter year range (ssp126 later): slider spans the union, a year without data says "no data", the chart starts the line where data start.

---

### Task 1: Aggregation core (wrf-scenario)

**Files:**
- Create: `wrf-scenario/scripts/06_web/scen_agg.py`
- Test: `wrf-scenario/scripts/tests/test_scen_agg.py` (plain `python3`, numpy only, runs locally)

**Interfaces:**
- Produces: `PERIODS: list[str]`, `VARS: list[dict]` (`id`, `label`, `unit`, `kind` in `temp|precip|index`, `dec`), `period_masks(dates: np.ndarray[datetime64[D]], year: int) -> dict[str, np.ndarray[bool]]` over `dates` (which may start with the previous December), `aggregate_year(daily: dict[str, ndarray(nd,ny,nx)], dates, year) -> dict[(var, period), ndarray(ny,nx) float32]` (NaN where the period is incomplete), `nice_range(a: ndarray, lo=2, hi=98) -> tuple[float, float]`, `sym_range(a, pct=98) -> float`.

- [ ] Step 1: tests: synthetic 2 years (2015 without previous December, 2016 with), 2×3 grid: `tas_year` equals mean; `pr_jja` equals sum Jun–Aug; `djf` of 2015 is NaN, of 2016 includes Dec 2015; `tx30` counts Tmax ≥ 30 exactly (30.0 counts, 29.99 not); `fd` uses `< 0`; `nice_range` of `[0.3, 9.7]` gives `(0, 10)`.
- [ ] Step 2: run `python3 scripts/tests/test_scen_agg.py`, expect ImportError.
- [ ] Step 3: implement.
- [ ] Step 4: run, expect `OK`.
- [ ] Step 5: commit in wrf-scenario.

### Task 2: Build script and run on skirit (wrf-scenario)

**Files:**
- Create: `wrf-scenario/scripts/06_web/build_web.py`, `wrf-scenario/scripts/06_web/run_build_web.sh`

**Interfaces:**
- Consumes: Task 1.
- Produces (stage `$STRG/SCENARIO/WEB/stage/`): `manifest.json` `{"version":1,"made","source":{gcm,member,wrf,dx_km,samples},"reference":[2015,2034],"window":20,"periods":[{id,label}],"variables":[{id,label,unit,kind,dec}],"scenarios":[{id,label,y0,y1,status}],"scales":{"<var>_<period>":{"v":[lo,hi],"d":D}},"cr_check":{...}}`; `grid.json` `{nx,ny,dx_m,lat[],lon[]}`(row 0 = south); `<ssp>/<var>_<period>.json` `{"scenario","var","period","y0","y1","nx","ny","v":[...]}`, `v[(y-y0)*nx*ny+row*nx+col]`, rounded to `dec`, `null` for NaN.

- [ ] Step 1: `build_web.py --samples <dir> --out <stage> --scenarios ssp245,ssp585 [--planned ssp126,ssp370]`: per scenario read years in order (keep previous December), aggregate, write files into `<out>.tmp`, compute scales over cells with centre in ČR (polygon passed by `--mask-geojson`), then rename atomically. Print ČR means `tas_year` and `pr_year` for 2015–2034 and 2080–2099.
- [ ] Step 2: run on skirit (`nice -n 19`), copy `boundaries/czechia.geojson` there first. Expected: ssp245 2015–2034 `tas` 7.89 °C, `pr` 1012 mm; ssp585 2080–2099 `tas` 11.11 °C (spec §3).
- [ ] Step 3: spot check: three random (cell, var, period, year) recomputed from the NetCDF directly equal the JSON values (to rounding).
- [ ] Step 4: commit, push wrf-scenario.

### Task 3: Page skeleton, data and map (viewer)

**Files:**
- Create: `scenario/index.html`, `scenario/css/scenario.css`, `scenario/js/sc-calc.js`, `scenario/js/sc-data.js`, `scenario/js/sc-map.js`
- Modify: `.gitignore` (`scenario/data/`), `tools/dev/test_server.py` (env `SCEN_STAGE=<dir>` serves `/scenario/data/*` from it)

**Interfaces:**
- Produces: `sc-calc.js`: `windowMean(arr, ycount, cells, yi, half0=9, half1=10) -> Float32Array|null`, `refMean(file, cells) -> Float32Array`, `changeOf(val, ref, kind) -> number|null`, `regionMean(field, mask) -> number|null`, `pointInRings(lon, lat, rings) -> bool`. `sc-data.js`: globals `MAN`, `GRID`, `S` (state `{scen, varId, period, mode, smooth, year}`), `loadFile(scen, varId, period) -> Promise<file>`, `fieldFor(file, year, smooth, mode) -> Float32Array|null` (NaN = none). `sc-map.js`: `initMap()`, `renderField(field)`, `clipCR` canvas mask from `../boundaries/czechia.geojson`.

- [ ] Step 1: calc tests as a page `tools/dev/scenario_calc_test.html` (asserts in the browser, prints `CALC OK` or the failure): window mean of 1..85 at index 9 = mean(1..20); change of `pr` with ref 0.05 is null; `pointInRings` inside/outside a square.
- [ ] Step 2: implement modules; map renders `tas_year` 2026 clipped to ČR with border line.
- [ ] Step 3: local stage: copy stage from skirit to `/var/tmp/scen-stage/`, serve with `SCEN_STAGE`, headless check: `CALC OK`, no JS errors, raster inside ČR only.
- [ ] Step 4: commit.

### Task 4: Header, controls, legend, About

**Files:**
- Create: `scenario/js/sc-controls.js`, `scenario/js/sc-about.js`
- Modify: `scenario/index.html`, `scenario/css/scenario.css`

**Interfaces:**
- Consumes: Task 3 (`S`, `loadFile`, `fieldFor`, `renderField`).
- Produces: `setScen(id)`, `setVarId(id)`, `setPeriod(id)`, `setMode('values'|'change')`, `setSmooth(bool)`, `setYear(y)`, `togglePlay()`, `refresh()` (loads, renders, updates labels, legend, chart), `seq` token against overtaken loads.

- [ ] Step 1: header (logos `../logo/…`, title "Climate scenarios for Czechia", scenario select with planned SSPs disabled, `Mean | Max | Min | Precip | Indices ▾`, period select, `Values | Change`, About chip), panel (play, ±1 year, label "Summer 2063" / "Summer 2054–2073 · 20-year mean", sub-line, slider with decade ticks and current-year mark, "20-year mean" toggle, legend, credit line, compact mode).
- [ ] Step 2: About text: method, caveats with the ČHMÚ comparison, CMIP6 citation and licence from the primary source, Esri credit.
- [ ] Step 3: headless check 1440×900 and 390×700: switching scenario keeps year/var/period; Review Focus 3 and 4.
- [ ] Step 4: commit.

### Task 5: Value box, pin and chart

**Files:**
- Create: `scenario/js/sc-tip.js`, `scenario/js/sc-chart.js`
- Modify: `scenario/index.html`, `scenario/css/scenario.css`

**Interfaces:**
- Consumes: Tasks 3–4. Chart region `{kind:'cr'|'ohre'|'cell', k}`; masks from polygons (cell centre inside).
- Produces: `openChart(region)`, `closeChart()`, chart redraw from `refresh()`.

- [ ] Step 1: hover/pin as in the forecast (LAT, LON, value); "Chart" button in the panel and in the pinned box.
- [ ] Step 2: SVG chart: per scenario thin yearly line + thick 20-year mean, reference band, year line, click sets year, region switch ČR / Ohře / cell; IPCC AR6 SSP colours (verified from the primary source).
- [ ] Step 3: headless check: chart ČR `tas_year` 2015–2034 mean equals the build's `cr_check` within 0.05 °C; Change mode mean over 2015–2034 = 0 ± 0.05; Review Focus 1, 2, 5.
- [ ] Step 4: commit.

### Task 6: Gate, deploy, docs

**Files:**
- Create: `tools/deploy_scenario.sh`
- Modify (hb repo): `config.example.php`, `server-secrets/config.php` (new key, not committed), `tests/config.test.php`, `tests/make-wf.sh`, `app/views/hub.php`, `README.md`
- Modify: `CLAUDE.md` (this repo), wrf-scenario `README.md`/`TODO.md`

- [ ] Step 1: hb app `wf-scenario` (`url` `https://weather-forecast.fzp.czu.cz/test-scenario/`), tile, run hb unit tests, `./deploy.sh`.
- [ ] Step 2: first upload with `deploy-wf-folder.sh wf-scenario <tmp dir with the page>`; it verifies the gate.
- [ ] Step 3: `deploy_scenario.sh [--app] [--data] [--dry-run]`: refuses unless `/test-scenario/` answers `302` to the hub without a cookie; never uploads `.htaccess`; `--data` copies the stage skirit → cPanel, manifest last; verifies with a gate token.
- [ ] Step 4: live check through the gate (token like `verify_gate`): page 200, manifest 200, one data file 200 and compressed; main site 200; forecast root unchanged.
- [ ] Step 5: docs, commit, push all three repos.
