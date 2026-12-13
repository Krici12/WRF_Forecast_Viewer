# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this repo is

A static, single-page WRF/GFS weather forecast viewer. There is no build system, package manager, or test suite — `index.html` is a self-contained vanilla-JS/Leaflet app, and the rest of the repo is the forecast data it reads.

This repo is **not** where forecasts are generated, and — since the cPanel migration — it is **not** where forecast data is published either. A pipeline on Metacentrum HPC (repo `wrf-forecast`) computes the WRF run, postprocesses it into JSON chunks + `manifest.json`, stages them under `web-stage/`, and that `data/` + `manifest.json` tree is uploaded to the **cPanel** host's `public_html/` automatically at the end of every postprocess job. This repo holds the **frontend app** (`index.html`/`css`/`js`/`logo`); the `data/` files committed here are samples/placeholders, not the live feed. GitHub Pages is no longer used.

## Previewing locally

Opening `index.html` directly via `file://` will fail — its `fetch('manifest.json')` calls need an HTTP origin. Serve it locally instead:

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

There's no linter or test command; verify UI changes by loading the page in a browser and checking the map renders, the time slider/playback works, and hovering the map shows the tooltip. For a scripted check with today's live data and screenshots at phone and desktop sizes use `tools/dev/test_server.py` and `tools/dev/check_page.py` (see their headers).

## Deploying

The site is hosted on the university **cPanel** host only (GitHub Pages retired). Two independent concerns, kept separate on purpose:

1. **Frontend app** (this repo: `index.html`/`css`/`js`) — deployed with `tools/deploy_frontend.sh` (since 2026-11-10; the old manual `rclone` way below is kept only as a fallback for a machine that has the `czuweb` remote):

```bash
bash tools/deploy_frontend.sh --dry-run   # list what would be uploaded
bash tools/deploy_frontend.sh             # upload + verify, then: git push origin main && git push -f origin frontend-live
```

   The script uploads only git-tracked files under `index.html`, `css/`, `js/` that changed since the git tag `frontend-live` (content of `HEAD`, `index.html` last), through skirit (the cPanel key lives on MetaCentrum at `$STRG/.ssh/id_cpanel_czu`). It never touches `data/`, `manifest.json`, `logo/`, `boundaries/`, `.htaccess`, `cgi-bin/`, `.well-known/` and deletes nothing. It refuses to upload when the live site differs from `frontend-live`, and moves the tag only after the uploaded files were downloaded again and matched `HEAD`. Bump the `?v=` cache-busters in `index.html` when a css/js file changes.

   Fallback (manual `rclone`, the cPanel host has no `rsync` binary). **Exclude `data/**` and `manifest.json`** so a frontend deploy never clobbers the live forecast data the HPC uploads. Use `rclone copy`, never `rclone sync`: `public_html` also holds folders this repo does not know about (published there by other jobs), and `sync` would delete them.

```bash
rclone copy --progress \
  --exclude ".git/**" --exclude ".github/**" --exclude ".gitignore" \
  --exclude ".htaccess" --exclude ".ftpquota" \
  --exclude "cgi-bin/**" --exclude ".well-known/**" \
  --exclude "data/**" --exclude "manifest.json" \
  . czuweb:public_html
```

2. **Forecast data** (`data/<dataset_id>/` + `manifest.json`) — produced by the HPC pipeline into `web-stage/` and uploaded to `public_html/` **automatically** at the end of every `postprocess_job.sh` (`wrf-forecast`'s `scripts/common/publish_cpanel.sh`, SSH/SFTP to the help-desk IP `89.233.145.252` as `weatherforecastf`; `manifest.json` goes last, stale `data/*.json` are removed). Web builds of all models are serialized by `state/web_build.lock` on Metacentrum. Never deploy `data/` or `manifest.json` from this repo.

3. **Server settings** (`public_html/.htaccess`) — since 2026-11-13 the file carries, after the university's own block (HTTPS redirect, `Options -Indexes`; both must stay, Ing. Tomáš Kotek, Ph.D. of the help desk agreed to our additions by e-mail on 2026-11-13): compression of text files (`AddOutputFilterByType DEFLATE`, brotli if the server has it) and `Cache-Control: no-cache` for `index.html` and `manifest.json`. Measured after the change: `grid.json` 3.1 MB → 0.95 MB, a WRF chunk 8.1 MB → 1.5 MB, `index.html` 13 kB → 4 kB on the wire. A copy of the live file is `tools/server/htaccess`, the file as it was before is `tools/server/htaccess.orig-2026-11-13` and, on the cPanel account, `~/htaccess.backup-2026-11-13` (outside `public_html`). No script uploads `.htaccess`; change it by hand through skirit (the route of `deploy_frontend.sh`), test every page for HTTP 200 right after and put the backup back if anything fails.

4. **Presentation snapshots** (`public_html/<dir>/`, since 2026-12-13: https://weather-forecast.fzp.czu.cz/test/): a frozen copy of the whole site for presentations, made by `tools/make_snapshot.sh --day YYYY-MM-DD --dir <dir> [--now ISO] [--dry-run]`. The frontend is git HEAD (plus `<meta name="robots" content="noindex, nofollow">`), the data are ONE past day built on skirit by `tools/snapshot_stage.py` through the pipeline's own `build_web.py` (that day's 00 UTC cycles; a window the 00 UTC cycle lacks or holds only in part comes from a later cycle of the same day, which for ARPEGE (102 h) is 18 UTC from day+4 06 UTC on), so map, originals and the "Compare models" series file are complete for the whole five-day axis. Its `manifest.json` has `"snapshot": {"now", "day", "made", "cycles"}`; `controls.js nowMs()` then returns `snapshot.now` for good (opening hour, present-moment line, bold day, the "now" line of Compare models). Nothing updates it: the publish job writes only `public_html/data/` and `public_html/manifest.json`, `deploy_frontend.sh` only the top-level `index.html`/`css`/`js`. The script uploads to `<dir>.new` and swaps, replaces an existing `<dir>` only if its manifest has `"snapshot"`, refuses the live site's folder names, and checks every file (HTTP 200) and one series record (206) afterwards. Stage on skirit: `$STRG/FORECAST/snapshots/<dir>/` (hard links into VISUALIZATION plus the 478 MB series file). `/test/` = 9 Dec 2026 (all five models 00 UTC, ARPEGE tail 18 UTC; the most recent day with all ten datasets complete, and a wet one), frozen at 2026-12-09 00:00 UTC, 1.3 GB on the cPanel account. To remove it: `rm -rf public_html/test` on the cPanel host (through skirit, as in the script). Since 2026-12-13 `/test/` sits behind the hb.fzp.czu.cz entry-token gate: `public_html/test/.htaccess` lets a visitor in only with a valid 24 h token from https://hb.fzp.czu.cz/go.php?app=wf-test (cookie `hbwf`, path `/test/`), pages without it redirect to the hb hub (the token is issued only by clicking the hub tile, so a direct URL always goes through the hub), other files get 403; the main site is untouched. Template without the key: `tools/server/test-gate.htaccess`; the real file (with the key from hb's server-secrets) is generated, uploaded, checked live and rolled back on failure only by `bash ~/CC_Projects/hb.fzp.czu.cz/tools/deploy-gate.sh` (`--off` disables it). `make_snapshot.sh` swaps in a fresh folder without that file, so after re-making `/test/` rerun `deploy-gate.sh`, or the copy is public again. Since 2026-12-13 there is also `public_html/test-misa/`: Míša's static page "Ohře Basin Hydrological Network" (the source of https://ohre-hydrology-fzp.netlify.app: one 47 MB `index.html` with the data embedded, plus her source CSV/JSON), behind the same kind of gate with its own key (hb app `ohre-test`, hub tile no. 2). It is not built by this repo: her files sit in `test_Misa/` (excluded locally via `.git/info/exclude`, never commit them) and are uploaded with the gate by `bash ~/CC_Projects/hb.fzp.czu.cz/tools/deploy-wf-folder.sh ohre-test <dir>`; the publish job and `deploy_frontend.sh` never touch the folder.

- `czuweb` is a preconfigured rclone SFTP remote (`~/.config/rclone/rclone.conf`) pointing at the `czu-web` SSH alias (`srv.cpanel-czu.cz`, domain `weather-forecast.fzp.czu.cz`).
- **Always keep the `.htaccess` / `.ftpquota` / `cgi-bin/**` / `.well-known/**` excludes** (they are cPanel/SSL-validation infrastructure; overwriting them breaks HTTPS redirects and future cert renewal). Never use `rclone sync` against `public_html`: it mirrors exactly and deletes everything on the remote that isn't in the local tree, including folders other jobs publish there (changed from `sync` to `copy` on 2026-12-10). Always run with `--dry-run` first when changing the exclude list.

5. **Climate scenario page** (`public_html/test-scenario/`, since 2026-12-14, behind the hb gate, hb app `wf-scenario`, hub tile no. 3): the page is `scenario/` of this repo, its data come from wrf-scenario. Upload: `bash tools/deploy_scenario.sh --app` (page files of `scenario/` from git HEAD, `index.html` last) and/or `--data` (the stage `$STRG/SCENARIO/WEB/stage` straight from skirit to `test-scenario/data/`, `manifest.json` last, files the stage no longer has are removed afterwards); `--dry-run` lists. It refuses unless `/test-scenario/` answers 302 to the hub, never uploads `.htaccess`, and checks afterwards with a gate token (page, data, compression, the shared `../` files, main site unchanged). The folder was created once by `bash ~/CC_Projects/hb.fzp.czu.cz/tools/deploy-wf-folder.sh wf-scenario <dir>` (which writes the gate); going public later means `bash ~/CC_Projects/hb.fzp.czu.cz/tools/deploy-gate.sh --off wf-scenario` (or a new public folder) and dropping the script's gate check, which today refuses an ungated folder. Neither the forecast publish job nor `deploy_frontend.sh` nor `make_snapshot.sh` touches the folder. 212 MB on the cPanel account (2026-12-14).

## Data-source credits (licence requirement)

`js/credits.js` holds the attribution each data provider's licence requires, keyed by the dataset's `model` in `manifest.json` (GFS, ARPEGE, ICON, GEM, IFS). The wording was copied from the providers' licence pages on 2026-11-10 (URLs in the file header); do not reword it. Three places show it: the `Data: <provider>` chip in the header (`#m-src`; phones show only the provider), the About panel it opens (`#credits`, all providers + base map + logos), and the always-visible credit line at the bottom of the control panel (`#credit-text`, the provider's full statement for the driver on the map, on phones too). In compact mode (see Layout) the full line is replaced by the one-line `#credit-short` ("Data: <provider> · Base map © Esri", opens the About panel), so a credit is on screen in every state. The Leaflet attribution line carries only the Esri tile credit and is hidden below 1240 px, where the panel would cover it (Esri is in the credit line). `updateCredits()` runs from `initApp()` after every dataset switch. A new driver needs a new `CREDITS` entry before its data go public; ECMWF (IFS) in particular requires the sentence "This service is based on data and products of the European Centre for Medium-Range Weather Forecasts (ECMWF)", the source, the CC BY 4.0 statement and the disclaimer.

## Climate scenario page (scenario/, 2026-12-13/14)

The user asked for a page like the forecast that shows wrf-scenario (WRF 4.7.1 at 9 km driven by CMIP6 MPI-ESM1-2-HR r1i1p1f1, each year a separate run with a 3-month spin-up from 1 October, 2015 without it) for Czechia: daily temperature and precipitation, aggregated for the web. Design and plan: `docs/superpowers/specs/2026-12-13-scenario-viewer-design.md`, `docs/superpowers/plans/2026-12-13-scenario-viewer.md`. Decisions of the user: English page, address `/test-scenario/` behind the hb gate (public later), ssp245 and ssp585 now (ssp126, ssp370 "coming" in the select), each scenario over its whole run, default view ssp245 / mean temperature / year / **Values** (not Change) / the present year.

- **Data** (wrf-scenario `scripts/06_web/build_web.py` + `scen_agg.py`, run on skirit by `run_build_web.sh`, reads `SCENARIO/SAMPLES`, writes `SCENARIO/WEB/stage`): `manifest.json` (scenarios with status and years, 11 variables, 17 periods, reference `[2015, 2034]`, fixed colour `scales` per variable and period, `cr_check`), `grid.json` (36 x 59 cells of 9 km, `lat`/`lon`/`hgt`, `masks.cr` 973 and `masks.ohre` 64 cell indices = cells whose centre lies in the polygon), and `<ssp>/<var>_<period>.json` with every year (`v[(y-y0)*nx*ny + row*nx + col]`, null = none). 187 files per scenario, 212 MB for two, gzip by the server's `.htaccess`. Variables: `tas`, `tasmax`, `tasmin` (mean of hourly T2 / mean of daily max / min of hourly values), `pr` (period total), indices `tx30`, `su25`, `fd`, `id`, `tr`, `r10`, `r30` (days, ČHMÚ thresholds). Periods: year, DJF (December of Y-1), MAM, JJA, SON, 01..12; an incomplete period is null (winter 2014/15).
- **Page**: `index.html` loads `../css/style.css`, `../js/colors.js`, `../js/geo.js`, `../logo/`, `../boundaries/` from the main site (a change there reaches this page too), then `css/scenario.css` and `js/sc-calc.js` (pure maths, tested), `sc-data.js` (manifest, grid, file cache, state `S`, `fieldFor`, `seriesFor`), `sc-map.js` (Leaflet, IPCC AR6 colour ramps, raster through `buildWarp` clipped to Czechia by an alpha mask drawn from the border polygon, copies of `CanvasOverlay`/`initSmoothZoom`), `sc-tip.js` (hover box and pin, only inside Czechia, values straight from the cell), `sc-chart.js` (the `#ens` card of Compare models: Czech Republic / Ohře basin / point, thin line per year and thick 20-year mean per scenario in IPCC SSP colours, hatched reference, direct labels in the right margin, table that toggles scenarios), `sc-controls.js` (header, slider 2015-2099 with decade ticks, playback, 20-year mean, Values/Change, legend, compact mode, About, keyboard, start-up). Every state change goes through `refresh()` with a sequence number, so a slow file never paints over a newer choice. 20-year mean = window Y-9..Y+10, at least 15 years with data; with it on the slider snaps to 2024..2089 and stays there when it is switched off. Change = difference (°C, days) or % of the cell's 2015-2034 mean (winter 2016-2034); the chart's change is that of the region mean. Header: variable buttons from 1400 px, one select below; two header rows at <= 1240 px, three on phones.
- **Checks**: `tools/dev/scenario_calc_test.html` (open via `test_server.py`, or `python3 tools/dev/check_scenario.py calc <url>`), and `python3 tools/dev/check_scenario.py page <url> <w> <h> <png-prefix>` with `tools/dev/check_scenario.js`: LOADED, REG (grid point vs painted pixel, 0.07 cells), CLIP (no pixel wholly outside the border painted), SWITCH, SMOOTH, CHANGE (change over the reference window averages 0; 2080-2099 equals `cr_check`), RACE (slow file overtaken), FAILLOAD (a file that fails to load empties the map and says so), TIP, CHART (Czech mean 2015-2034 and 2080-2099 against `cr_check` within 0.05). Locally: copy the stage to `/var/tmp/scen-stage` and run `SCEN_STAGE=/var/tmp/scen-stage python3 tools/dev/test_server.py . 8765`, page at `http://127.0.0.1:8765/scenario/`. Live (behind the gate): open `?hbt=<token>` first in the same headless Chrome (token as in hb's `verify_gate`), then run `page` on the live URL. Passed at 1440x900, 1024x700, 390x700, 360x640 and live on 2026-12-14.
- **Known limits, written in About**: one model, one member, no bias correction; over Czechia the model is much wetter than observed (2015-2034: 1,012 mm and 7.9 °C for SSP2-4.5, ČHMÚ normal 1991-2020: 684 mm and 8.3 °C); no historical run, so change is measured from 2015-2034. Data citation (verified on WDC Climate 2026-12-13): Schupfner et al. (2019), doi:10.22033/ESGF/CMIP6.2450, CC BY 4.0, plus the CMIP6 acknowledgement sentence from the CMIP6 Terms of Use 6.2.

## All models at one point (js/ensemble.js, 2026-11-14)

- The pinned value box has a **Compare models** button (`.tip-more`). It opens `#ens`: two SVG charts (2 m temperature, precipitation) over the fixed time axis, one line per dataset of the manifest, and a table with the values at the time under the cursor or on the map. Colour = global model (`ENS_COL`: GFS teal, ARPEGE red, ICON amber, GEM violet, IFS slate; checked for colour-blind vision, numbers in the file header), line style = stage (WRF solid, global model dashed), the dataset on the map is thicker and its table cells are highlighted. A row of the table toggles a model; a click on a chart calls `setTime()`.
- **Nothing is interpolated.** WRF lines are the 3 km cell that contains `pinLL`; a global model's line is its own grid cell that contains the centre of that 3 km cell (the global model on the map keeps its pinned point from `allTimesteps`, so the panel agrees with the map). The table gives the member's own step nearest to the time (temperature) or the step whose interval holds it (precipitation, drawn as a step line because the value is a mean rate over the step ending at that time).
- **Loading, series file (since 2026-11-17, the normal way).** The pipeline (`wrf-forecast` `postprocess/build_series.py`, called by `build_web.py`) writes `data/series/series_<YYYYMMDDHH>_<hash>.bin`, one record of 3,240 bytes per 3 km WRF cell with all ten datasets (int16 little-endian; WRF hourly 121 values, global models 3-hourly 41 values; temperature x10, precipitation x100; -32768 = none), described by `manifest.json` `series` (`blocks` give each dataset's offset, step and slots). `ensFromSeries()` finds the WRF cell (`pinInfo.k` on a WRF map, else the WRF grid's locator), `ensFetchRecord()` reads `bytes=k*3240-…` and requires 206 with exactly that length (a 200 would be the whole 478 MB file, so it aborts). One request of about 3.5 kB per click, phones included; records are kept in `_ensRec` for the page visit. The server must not compress `.bin` (the `.htaccess` compression list has text types only; checked: 206 with the raw bytes). Outside the WRF domain the panel says so (`ens.notice = 'outside'`); a 404 means the server has a newer forecast than the page (`'stale'`, reload button); any other error or a manifest without `series` falls back to the chunk files.
- **Loading, chunk files (fallback).** The dataset on the map comes from `allTimesteps` (`ensMergeLive`, called from `timesChanged`). The others are read file by file in `js/series-worker.js`, which keeps one grid point and drops the rest; results live in `ensStore` (`dataset|k`) for the page visit. Global models are small (about 12 kB per file on the wire) and always load. The other WRF runs are about 1.5 MB per file on the wire, some 110 MB for four runs: on phones (≤ 768 px) and with the browser's data saver they wait for the button "Load the other WRF runs (about N MB)" at the top of the panel (`#ens-ask`, `ensLoadWrf`), elsewhere they load by themselves, four files at a time, the files around the time on screen first. Closing the panel stops new downloads.
- **Layout.** Desktop: card on the left under the header, ending above the bottom panel; `ensFit()` gives the charts the height that is left (in a window too low for it, class `tight` hides the note), `ensMakeRoom()` pans the map so the pinned point is not under the card. Phones: full screen. Esc closes the panel first, then releases the pin; releasing the pin closes the panel; a new pin or a dataset switch rebuilds it (`ensPinChanged` from `setPin`).
- **Design history:** tiles of 16 x 16 cells per dataset were proposed first; the user wanted the exact 3 km cell and rejected them (they would have lost nothing, but downloaded 255 foreign cells). A file per cell (147,456 files) was rejected because every publish re-uploads `data/` file by file and the cleanup runs `grep` per file; one file read by range request gives the same single cell with one file on the server. cPanel quota checked 2026-11-17 (`uapi Quota get_quota_info`): 10,000 MB, 649 MB used, no file-count limit.

## Header and panel, slimmer (2026-11-14)

- The **model run** left the bottom panel: `showRun()` (controls.js) writes "13 Nov 00 UTC" to every `.run-txt`: next to the dataset select (`#run-chip`, windows wider than 1240 px) and under the title (`.brand-run`, narrower windows and phones). The full run time, the resolution (`resLabel`, from data.js `resText`) and the time step are in its tooltip.
- The line under the time is "00:00 UTC · +24 h" (UTC hour and lead time; the date and the word "run" were dropped).
- The **legend** is a slim strip (unit label, 8 px bar, small numbers), 300 px wide on desktop with the credit line beside it in `.panel-foot`, full width above the credit on phones. The variable name is not repeated (it is on the switch in the header). The `.runinfo` row is gone.

## Time axis, loading order, location (2026-11-13)

- **Fixed time axis** (controls.js): the slider is one axis for every dataset, `axis` = `today_start` .. `horizon` of `manifest.json` (today's 00 UTC + 5 days), one position per hour. `wantTime` is the moment the user asked for and survives a dataset switch; `step` is the loaded step nearest to it, and the thumb sits on that step's time. A 3-hourly driver dataset therefore snaps to its own steps and going back to an hourly dataset returns to the chosen hour. The page opens at the present hour.
- **Track** (`#track`): grey = axis, striped blue `#trk-data` = where the dataset has a forecast (from the chunk file names, before anything is loaded), solid blue `.trk-seg` = loaded, dark line `#trk-now` = the present moment. `.track` and `.ticks` are inset by half a thumb (`--thumb`), so a time has the same x on the track, under the thumb centre and on the ticks. Ticks: one cell per local (Prague) day, labels "Fri 13 Nov" ("Fri 13" on phones), today bold, a short tick at local noon.
- **Buttons**: `go(±6)` moves by hours (first step at or beyond the target), `stepBy(±1)` by one step of the dataset; the small buttons are relabelled to the dataset's step (`−1h` / `−3h`). Before this the buttons moved by step index, so on a 3-hourly dataset "+1h" jumped 3 h and "+6h" 18 h.
- **Loading order** (data.js `loadOrder`): the chunk that holds `wantTime` first, then the later ones, then the earlier ones. Chunks are placed by their start time (`chunkStartMs` from the file name; one dataset can hold chunks of two runs, so the name order is not the time order). Every step carries `ms` and `run` (the run of its own chunk); the lead time and "Run" in the panel follow the step on screen.
- **ELEV** (tooltip.js `elevAt`): the grid's own `hgt` for WRF and for a driver grid with `hgt_model: true` in `grid.json` (the driver's own orography, exported by `wrf-forecast` since 2026-11-13). A driver grid without the flag (older cycles) falls back to the 3 km WRF terrain and the value is marked "WRF".
- **Margin around map buttons**: `nearMapControl()` keeps the value box away, and ignores clicks, within `CTL_MARGIN` = 30 px of the zoom and location buttons.
- **My location** (js/locate.js): button under the zoom buttons (the only map button on phones). The browser's position gets a blue dot (`mePane`, z-index 730, above the pin ring), the map moves there and the grid point of the place is pinned. Second click removes it. `myPos` survives dataset switches; nothing is sent or stored. `toast()` shows errors.
- `syncTop()` (map.js) writes the measured header height to `--top-real`; the map buttons and the toast sit under it (the header has two rows on phones).
- **Provider name tiles, not logos** (js/credits.js `badge`): the providers' terms do not allow their logos without consent (NOAA, ECCC, Météo-France; ECMWF only as a link; DWD not found). Sources are in the file header. Add a real logo only with the provider's written consent.
- **Base map credit**: "Powered by Esri | Sources: Esri, HERE, Garmin, © OpenStreetMap contributors, and the GIS User Community" (the text Esri gives for World Light Gray Base; the earlier "Maxar, Earthstar Geographics" belonged to the imagery layer). The layer is a legacy basemap that Esri retires in **December 2029**; it is licensed under the Esri Master License Agreement and whether use without an account is covered was not established.
- The About panel has a sticky title bar (`.cr-bar`), so the close button no longer covers text.

## Layout (redesign 2026-11-11)

- **Header `#topbar`** (full width, solid white): ČZU logo (link to https://www.fzp.czu.cz/en) and Chytrá krajina 2030+ logo (`.brand-kv`, link to https://www.chytra-krajina.cz) + title, dataset select, variable switch `#layers` (segmented, short labels on phones), credit chip (inline SVG "i" icon, centred by geometry). Two rows on phones (≤ 768 px). The header is solid white because `logo/logoKV.png` has an opaque white background.
- **Compact mode** (`body.compact`, `setCompact()` / `toggleCompact()` / `initCompact()` in controls.js): the chevron button `#compact-btn` in the bottom panel hides the header and everything in the panel except play, the time, the slider with its day ticks and the one-line credit. The button exists on phones (≤ 768 px) and in low windows (height ≤ 560 px), and always while compact mode is on. The choice is kept in `localStorage`; a window lower than 480 px (phone held sideways) starts compact unless the user chose otherwise.
- **Bottom panel `#controls`**: local time (Europe/Prague, CET/CEST by date) with a UTC / lead sub-line, playback buttons, the time axis (see above), then a foot with the slim legend `#legend` and the credit line (see "Header and panel, slimmer"). Floating card on desktop, full-width sheet on phones.
- **Map fit**: `initApp()` measures the header and the panel and passes them to `fitBounds` as padding (`zoomSnap: 0.1`), so the domain fills the free area on any screen.
- **Dataset switch keeps the time**: since 2026-11-13 through `wantTime` on the fixed axis (see above).
- **Lead time** is counted from the run of the step's own chunk (`ts.run`), not from the step index.
- **Value box and pinned point** (tooltip.js): hovering shows the box at the cursor and a ring on the grid point the numbers come from, with the outline of its cell. A click or tap pins the point: ring and box stay, follow the map, the time slider and the dataset (`pinLL` survives `initApp()`). Click the same cell, the ✕ or Esc to release; a double click (zoom) leaves the pin alone. Rows: LAT, LON, ELEV, then TEMP, PRECIP. No box over map controls (zoom buttons).
- **ELEV**: see "Time axis, loading order, location" above. `terrain` in data.js (the `hgt` of the 3 km WRF grid) is now only the fallback for a driver grid without its own orography.
- **Grid in memory** (`loadGrid()` in data.js): one grid object per dataset for the page visit; all WRF datasets share one object (the five `grid.json` are byte-identical, 3.1 MB, the server does not compress), so it downloads once. `loadSeq` stops a dataset load that was overtaken by a newer switch.
- **Dataset switch keeps the map view** (centre and zoom), like it keeps the time; `fitBounds` runs on the first load only.
- **Zoom**: Leaflet's wheel zoom is off; `initSmoothZoom()` in map.js moves a goal zoom on every wheel event and the map glides to it with the cursor point fixed (240 px of scroll per level, pinch = wheel + ctrlKey 50 px per level, Safari gesture events on a Mac). It uses Leaflet internals `_moveStart` / `_move` / `_moveEnd` (Leaflet is pinned to 1.9.4). Zoom range 3–13.
- **Precipitation scale** (`PREC_STOPS` in index.html): nothing below 0.1 mm/h, then light blue, blue, green, yellow, orange, red, magenta at 0.1, 0.5, 1, 2, 5, 10, 20, 50 mm/h; overlay opacity 0.92 for precipitation, 0.65 for temperature. The precipitation legend gives every stop the same width (a linear bar would squeeze 0.1–2 mm/h into its first 4 %).
- **Stale-page guard** (inline script in `index.html`): the page asks for its own `Last-Modified` and reloads once when the copy in the browser is older. Since 2026-11-13 the server also sends `Cache-Control: no-cache` for `index.html` (see "Deploying", point 3); the guard stays as a second line of defence.
- Every script the redesign touched has a `?v=` cache-buster; bump it whenever the file changes.

## Work log 2026-11-10 / 11 (start here next time)

Done in a session run from the `wrf-forecast` project while adding the IFS driver:

1. **Data-source credits** (2026-11-10, commit `6403b94`): `js/credits.js` with the licence wording of NOAA, Météo-France, DWD, ECCC and ECMWF; the About panel; `tools/deploy_frontend.sh`.
2. **Redesign** (2026-11-11, commit `725270b`), after the user saw the phone page and called it poor, then gave a free hand: header bar, single bottom panel, phone layout, always-visible provider statement, map fitted to the free area. Details in "Layout" above.
3. **Bugs fixed on the way**: local time was hard-coded UTC+2 and labelled CEST all year (now real Europe/Prague time); after a dataset switch the time label stayed on the old dataset (the switch now keeps the valid time); lead time was the step index (now counted from the run).
4. **Stale pages**: the user's phone showed a days-old copy because the server sends no `Cache-Control` for `index.html`. The cPanel `.htaccess` carries a note from university IT not to overwrite it, so it was left alone; `index.html` has a reload guard instead.

**How the page is checked** (no test runner in this repo): `tools/dev/test_server.py` serves this checkout with live data, `tools/dev/check_page.py` drives a headless Chrome, prints element rectangles and texts and saves screenshots (usage in the file headers). Its `LOADED.reg` number is the registration check (see "Georeferencing"). Screenshots go to the `image-reader` subagent, the main model cannot see them. Sizes used: 390x700, 360x640, 844x390, 1440x900.

## Work log 2026-11-11, second session (user's list of ten points)

The user praised the redesign and sent ten requests; all were done in one pass:

1. Click shows where the data come from: ring on the grid point + cell outline, the point stays pinned.
2. Chytrá krajina 2030+ logo in the header next to ČZU; the copy in the map corner (`#logo-container`) was removed.
3. ELEV = 0: cause was `hgt = 0` in every "original" `grid.json`; fixed with the fixed terrain layer. ELEV moved under LAT/LON.
4. Both logos are links (header and About panel).
5. Touchpad zoom: own smooth zoom handler.
6. No value box over the zoom buttons.
7. Projection: the raster is now resampled exactly onto the Mercator map (see "Georeferencing"); variant A of 2026-08-20 is gone.
8. Compact mode button for phones.
9. New precipitation colours and legend.
10. Info chip: SVG icon instead of a serif letter in a CSS circle.

Also fixed on the way: a dataset switch during loading mixed the time steps of two datasets (`loadSeq`); the view jumped back to the whole domain on every dataset switch; "-0.0 °C".

Open items, all the user's call:
- ELEV of the "original" datasets is the 3 km WRF terrain at the cell centre. The drivers' own orography would need an export in `wrf-forecast` (`hgt` in the original `grid.json`).
- `Cache-Control: no-cache` for `index.html` in `.htaccess` would be the clean fix for stale pages; needs the user (or IT) to agree to touch that file.
- On phones the About panel's close button covers the end of a text line while scrolling.
- The server sends `grid.json` (3.1 MB) uncompressed; gzip in `.htaccess` or a smaller grid file from the pipeline would speed up the first load.
- Two logo files show as deleted in the working tree (`logo/CZU_logo_cerna.png`, `logo/logoKV.png`). That was so before this work and was left alone; both still exist in git and on the server, and the page uses them.

## Work log 2026-11-13 (user's debug list)

Done, in `wrf-forecast` (commit `e796f8a`, deployed on skirit) and here:

1. GFS original precipitation was wrong in every second step (two APCP messages per file, the 6 h bucket first) and the first 3 h of GFS and ARPEGE were always zero. Fixed in `original_postprocess.py` by pairing messages on their step ranges; details and measured differences in the `wrf-forecast` CHANGELOG. Applies to cycles postprocessed from 2026-11-13 on.
2. Margin around the map buttons for the value box.
3. Fixed time axis with a loaded-data bar; the time is kept across dataset switches; loading starts at the time on screen.
4. Driver orography exported by the pipeline (`hgt_model`) and shown as ELEV.
5. Device location.
6. Provider name tiles instead of logos; resolution given in degrees and km everywhere (dataset labels come from `build_web.py`; WRF stays "3 km", its Lambert grid has no step in degrees).
7. Licence check of all sources: wording on the page matches the providers' pages; the Esri credit text was corrected.

Open, the user's call:
- (done 2026-11-13: the help desk agreed, `.htaccess` now compresses and sends `Cache-Control`, see "Deploying", point 3)
- Base map: Esri retires World Light Gray Base in December 2029, and the terms for use without an account are unclear. A base map with clear open terms would settle both.
- Credit text in compact mode is small (11 px).

## Work log 2026-11-13 evening / 14 (help-desk answer, slimmer panel, all models at a point)

1. `.htaccess`: backup, compression, `Cache-Control: no-cache` for `index.html` and `manifest.json`; verified (HTTP 200 on every kind of file, HTTPS redirect, 403 on a directory, 304 on a conditional request).
2. The user found the panel overloaded ("2026-11-13 08:00 UTC · run +20 h", "Run … · 3 km · every 1 h", a huge legend): run moved to the header, sub-line shortened, legend slimmed, run-info row removed.
3. "Compare models": the ensemble view of all ten datasets at the pinned point, which the user called one of the most important features.

`tools/dev/check_page.py` got the lines ENS / ENS2 / ENSCHK / ENSSER / ENSOFF (ENS shows `mode` and the sizes of the `/series/` requests; ENSSER compares the arpege_wrf, ifs_original and gem_original lines with their chunk files). `tools/dev/test_server.py` with `STAGE=<dir>` serves a local web-stage (manifest, chunks and series file, with HTTP range requests) instead of the live data, e.g. one built with `python3 postprocess/build_series.py --stage <dir>` in `wrf-forecast`. The other lines check the panel rectangle, the state of every member, the line of the dataset on the map against the map's own numbers, hover, click and toggling a model. A browser keeps `js/*.js?v=N` in its cache: bump the number in `index.html` before re-running the check after an edit.

## Work log 2026-11-17 (series file for "Compare models")

The user wanted the exact 3 km cell compared across all ten datasets without the 110 MB download. Done in both repos: `wrf-forecast` writes the series file (see "All models at one point"), `publish_cpanel.sh` uploads and cleans `*.bin` too, the viewer reads one record per click and falls back to the chunk files. Verified locally on the 17.11. data (19,888 values equal the chunks; in the browser one 3.5 kB request, all ten lines on a phone at once) and with a test job on MetaCentrum before deploying.

## Work log 2026-12-13 (presentation copy at /test)

The user asked for a frozen copy of the page for a presentation at `/test`, with all features, nothing updating, the five-day axis full and the page opening at 00:00 UTC ("any day is fine, ideally all five days"). The live feed then showed runs of 10/11 Dec only (MetaCentrum outage, see `wrf-forecast` `docs/FAILED_JOBS.md` P15-P17), so the copy was rebuilt from the archive: 27 days since 8 Nov have every model complete from its 00 UTC run; 9 Dec is the newest and had precipitation over a third of the domain (1-3 Dec were dry). Details in "Deploying", point 4. Checked with `check_page.py` at 1440x900 and 390x700: opens at Wed 9 Dec 01:00 CET (+0 h), all 21 chunks of every dataset, Compare models in `series` mode with one 3.5 kB request, ENSSER bad 0, no JS errors. (`LOADED.onNow` is false there by design: the checker compares with the real clock.) The `nowMs()` change is in HEAD but not yet on the main site; it is neutral without `snapshot` in the manifest and goes out with the next `deploy_frontend.sh`.

## Data flow & file format

1. The HPC pipeline produces, per cycle: N chunk files named `forecast_<TAG2>_d<DOMAIN>_<CHUNK_START_ISO>.json` for WRF (6-hour chunks, e.g. `forecast_GFS_AA_20260815-18_d02_2026-08-17T00.json`) and `forecast_<TAG2>_orig_<CHUNK_START_ISO>.json` for the raw-driver "original" (~25 km) view, organized on the host into `data/<dataset_id>/` folders — 10 datasets since 2026-11-11 (8 from 2026-09-28): `gfs_wrf`, `arpege_wrf`, `icon_wrf`, `gem_wrf`, `ifs_wrf` (3 km WRF) and `gfs_original`, `arpege_original`, `icon_original`, `gem_original`, `ifs_original` (drivers sampled onto the same 0.25° 71×42 crop). Plus `manifest.json` listing the datasets. (`last_run.txt` is no longer used — triggering is cron on skirit.)
2. Each chunk JSON has `grid` (flattened `lat`/`lon`/`hgt` arrays), `metadata` (`run_time`, `domain`, `dx_m`, `nx`, `ny`), and `timesteps[]` (each with `time` plus flattened row-major `temp_c`/`precip_mm` arrays). Precip is **`mm/h` in every dataset** — the original stream de-accumulates the raw GRIB and divides by its 3 h step so it is directly comparable to WRF. `z700_m` was removed from the pipeline entirely (the pressure layer stays disabled client-side).
3. `index.html` on load fetches `manifest.json` and the grid, initializes the map immediately, then fetches the chunks one by one in the background, the one with the time on screen first (see "Time axis, loading order, location"). No drag-drop fallback — removed.
4. Rendering: the overlay is a `<canvas>` placed on the Leaflet map (`CanvasOverlay` in map.js). For every canvas pixel a lookup table (`geom.warp`, js/geo.js) names the four grid points around it; the value is interpolated between them and coloured with the linear colour ramps `TEMP_STOPS`/`PREC_STOPS`, so the raster is exact on the Mercator base map (see "Georeferencing"). The grid itself comes from `data/<dataset_id>/grid.json` (`nx`, `ny`, `dx_m`, `lat`, `lon`, `hgt`), not from the chunks. A marching-squares isoline implementation exists for pressure (`z700_m`) but is fully disabled — `renderIsolinesSVG()` is a no-op and the pipeline no longer writes `z700_m`.

## GitHub Actions workflow (removed)

The legacy `.github/workflows/gfs_trigger.yml` — a dead SSH-trigger-to-HPC that referenced long-deleted `scripts/check_gfs.py` / `extract_run.py` / `config.env` — has been **removed** as part of the cPanel migration. Triggering is cron on skirit (`trigger_gfs.sh` / `trigger_arpege.sh` / `trigger_icon.sh` / `trigger_gem.sh` / `trigger_ifs.sh`) in the `wrf-forecast` repo. Don't re-add a GitHub Actions trigger.

## Architektura: rozdělení do modulů — HOTOVO (ověřeno funkční 2026-08-18, aktualizováno 2026-08-18)

Původní jednodílný `index.html` (895 řádků) je rozdělen na HTML + CSS + 7 JS modulů. Mapa, přehrávání, slider, vrstvy, klávesnice i tooltip fungují beze změny chování; `index.html` má nyní ~130 řádků (loader odstraněn).

### Struktura
```
index.html            ← HTML + STATE + COLORMAPS (TEMP_STOPS/PREC_STOPS) + toggleIsolines (mrtvá) + propojení modulů
css/style.css         ← veškeré CSS
data/                 ← složková struktura pro datasety
  gfs_wrf/            ← GFS + WRF chunks (forecast_*_d02_*.json)
  arpege_wrf/         ← ARPEGE + WRF chunks (forecast_*_d02_*.json)
  icon_wrf/           ← ICON + WRF chunks (od 2026-09-28)
  gem_wrf/            ← GEM + WRF chunks (od 2026-09-28)
  ifs_wrf/            ← IFS + WRF chunks (od 2026-11-11)
  gfs_original/       ← GFS ~25 km chunks (forecast_*_orig_*.json, stejný cyklus jako gfs_wrf)
  arpege_original/    ← ARPEGE ~25 km chunks (forecast_*_orig_*.json, stejný cyklus jako arpege_wrf)
  icon_original/      ← ICON (13 km ikosaedrická síť remapovaná na 0.25°) ~25 km chunks
  gem_original/       ← GEM (0.15°) vzorkovaný na stejnou 0.25° síť ~25 km chunks
  ifs_original/       ← IFS (ECMWF open data, 0.25°) ~25 km chunks (od 2026-11-11)
  czechia_boundary.geojson  ← Hranice ČR pro overlay (zatím nepoužito)
logo/                 ← Loga a branding
  CZU_logo_cerna.png  ← Logo univerzity (pro overlay v pravém dolním rohu)
js/
  colors.js           ← lerp, colorAt, getColor, makeShader (rychlá tabulka barev pro render)
  data.js             ← tryLoadManifest, autoLoadFromManifest (progresivní), switchDataset (140+)
  datasets.js         ← initDatasetSwitcher, updateDatasetSwitcher (45)
  layers.js           ← initBoundaryLayer, initLogoOverlay, toggleBoundary (hranice ČR + logo) (85)
  geo.js              ← makeLocator (síť ↔ zeměpisná poloha, Newtonova inverze), mercY/mercLat, buildWarp (tabulka pixel → 4 body sítě)
  map.js              ← initApp, gridGeomFor, CanvasOverlay, initSmoothZoom, render (+ mrtvé marchingSquares/smooth/renderIsolinesSVG)
  controls.js         ← initAxis, setTime, showTime, go, stepBy, setStep, timesChanged, drawCover, buildTicks, pragueTime, subText, leadHours, fmtRun, togglePlay, cycleSpeed, setVar, updateLegend, setCompact/toggleCompact/initCompact
  tooltip.js          ← probe, elevAt, nearMapControl, onHover, onMapClick, setPin/unpin/restorePin, refreshTip, placePinnedTip
  ensemble.js         ← openEnsemble/closeEnsemble, ensBuild, ensPrepare/ensRead, ensChart, ensTable (všechny modely v připnutém bodě)
  series-worker.js    ← worker: přečte jeden chunk a vrátí hodnoty jednoho bodu sítě (není v <script>, spouští ho ensemble.js)
  locate.js           ← initLocate, toggleLocate, drawMyPos, toast (poloha zařízení)
  app.js              ← keyboard listener (15)
```

### Pořadí `<script>` v index.html — KRITICKÉ, zachovat
`leaflet CDN → colors → data → datasets → layers → boundaries → geo → map → controls → tooltip → ensemble → locate → credits → hlavní <script> (STATE/COLORMAPS/toggleIsolines) → app.js (poslední)`. `map.js` volá `L.ImageOverlay.extend` už při načtení, takže Leaflet musí být načten před ním.

Důvod: všechny moduly **sdílejí globální stav z hlavního `<script>` bloku** a odkazují na sebe navzájem. Nepoužívají ES moduly (`type="module"`), ale **klasické globální funkce** — každý modul je `<script src="...">` načtený jako globál a volá ostatní **až za běhu**, takže stačí, aby definice existovaly dřív, než se daná funkce skutečně zavolá. `app.js` je záměrně **poslední** (za hlavním blokem), protože registruje keyboard listener volající funkce všech modulů.

### Sdílený stav (zůstává v hlavním `<script>` bloku v index.html)
Globální `let`: `allTimesteps`, `gridData`, `metadata`, `map`, `imgOv`, `isoSvg`, `offCanvas`, `step`, `varName`, `showIso`, `playing`, `playTmr`, `spdIdx`. Konstanty: `SPEEDS`, `TEMP_STOPS`, `PREC_STOPS` (poslední dvě používá i `updateLegend` v controls.js). Mrtvá funkce `toggleIsolines` tu také zůstává (viz níže).

Další globály z data.js: `currentDataset`, `currentManifest`, `terrain` (pevná vrstva terénu), `loadSeq`. Z map.js: `geom` (lokátor, bounds a tabulka `warp` sítě na obrazovce). Z tooltip.js: `pinLL`, `pinInfo`.

### Zápisky k modulům
- **data.js** volá `initApp()` (map.js) po načtení PRVNÍHO chunku (progresivní načítání); čte/píše `allTimesteps`, `gridData`, `metadata`. Obsahuje `switchDataset(datasetId)` pro přepínání mezi datasety a `buildFilePath()` pro skládání cest z `path_prefix`.
- **datasets.js** — `initDatasetSwitcher(manifest)` buduje select element dynamicky z `manifest.datasets`; `updateDatasetSwitcher()` refreshne po změně datasetu.
- **map.js** — `initApp` (spouští ho data.js po načtení gridu) vytváří `map`/`offCanvas`/`imgOv`/`isoSvg`/`geom` a volá `updateLegend`/`restorePin`/`showTime`/`drawCover`/`initLocate`; `offCanvas` je přímo element překryvné vrstvy (`CanvasOverlay`), `render` do něj maluje přes `putImageData` (žádné `toDataURL`), barvy bere z `makeShader` (colors.js) a polohu z `geom.warp` (geo.js).
- **controls.js** čte/píše `step`/`varName`/`playing`/`playTmr`/`spdIdx` a `TEMP_STOPS`/`PREC_STOPS`; volá `render()` (map.js). Drží pevnou časovou osu (`axis`, `wantTime`, `stepTimes`, `cover`); `timesChanged()` volá data.js po každém načteném chunku.
- **tooltip.js** čte `allTimesteps`/`gridData`/`step`/`map`/`geom`/`terrain`; `initApp` registruje `onHover` (mousemove), `onMapClick` (click), `onMapDblClick`, `hideHover` (mouseout) a `placePinnedTip` (move/zoom). `setStep` volá `refreshTip`.
- **app.js** (keyboard) odkazuje na `allTimesteps` + `go`/`togglePlay`/`setVar`/`toggleIsolines`.

### Dataset switcher (nově 2026-08-18)
Manifest.json podporuje novou strukturu s polem `datasets`. Každý dataset má:
- `id`: unikátní identifikátor (gfs_wrf, arpege_wrf, icon_wrf, gem_wrf, ifs_wrf, gfs_original, arpege_original, icon_original, gem_original, ifs_original — pořadí v manifestu = pořadí v přepínači)
- `label`: zobrazovaný text
- `model`: "GFS", "ARPEGE", "ICON" nebo "GEM"
- `stage`: "wrf" nebo "original"
- `path_prefix`: cesta ke složce (např. "data/gfs_wrf")
- `grid`: {nx, ny, dx_m} — gridové parametry
- `files`: pole filenames (bez cesty — skládá se z `path_prefix` + filename)

`default_dataset` určuje který dataset se načte při startu. Dataset switcher v topbar se postará o UI — datasety bez files jsou zašedlé a neaktivní.

Zpětná kompatibilita: starý manifest bez `datasets` pole se automaticky obalí do defaultního `gfs_wrf` datasetu.

### Progresivní načítání (nově 2026-08-18)
- Mapa se inicializuje PO PRVNÍM CHUNKU — uživatel okamžitě vidí něco na mapě.
- Zbývající chunky se stahují na pozadí a průběžně se přidávají do `allTimesteps`.
- Od 2026-11-13 je osa pevná: po každém chunku se volá `timesChanged()` a `drawCover()` (pruh načtení), chunky se stahují od času na obrazovce.
- Loader (#prog) se skryje po první inicializaci mapy.

### Odstraněno (2026-08-18)
- Úvodní loader obrazovka (#loader) s drop-zone byla odstraněna.
- Drag-drop wiring (loadFiles, processJSONs) byl odstraněn z data.js.
- Nyní se mapa rovnou zobrazí s progress spinnerem uprostřed během načítání.

### Grafické vrstvy (nově 2026-08-18)
- **Hranice ČR**: Černá čárkovaná čára přes území ČR pro lepší orientaci na mapě. Vykresleno pomocí L.polyline s manuálně definovanými souřadnicemi hranic.
- **Loga**: ČZU (`.brand-logo`, CSS ořez průhledných okrajů souboru `logo/CZU_logo_cerna.png`) a Chytrá krajina 2030+ (`.brand-kv`) vedle sebe v hlavičce, obě jako odkazy; obě jsou i na konci panelu About.
- **Zarovnání rastru s mapou**: viz „Georeferencing" níže (`getGridBounds()`/`computeCrop()` už neexistují).

### Georeferencing — rastr se převzorkovává přesně do Mercatoru (2026-11-11)
Do 2026-11-11 se rastr položil na mapu jako `L.imageOverlay` ukotvený čtyřmi rohy a vnitřek se lineárně natáhl („varianta A" z 2026-08-20). To je správně jen pro síť, která je v Mercatoru obdélník. Síť WRF taková není: je to **Lambertova konformní síť** (jižní okraj pokrývá 7,3–21,8° v. d., severní 5,8–23,7° v. d.; starší zápis ji mylně nazýval „rotated pole"). Změřená chyba starého postupu (skutečná buňka vs. místo, kam ji Leaflet položil): Praha 6 km, střed západního a východního okraje 63 a 82 km, jižní rohy 120 a 150 km. Ani pravidelné lat/lon sítě „originálů" neseděly: Mercator není lineární v zeměpisné šířce a rastr se navíc kotvil na středy krajních buněk místo na jejich hrany.

Od 2026-11-11 (uživatel si opravu výslovně vyžádal a rozhodnutí nechal na mně):
- `geo.js makeLocator()` řeší inverzi (lat, lon) → (sloupec, řádek) numericky z polí `lat`/`lon` v `grid.json` (Newtonova iterace na bilineárním zobrazení buňky). Projekce se nikde nepředpokládá, takže funguje Lambert, rotovaná i pravidelná síť bez parametrů z `namelist.wps`.
- `buildWarp()` připraví pro plátno 768 px široké (lineární v délce a v Mercatorově souřadnici, přesně jak Leaflet natahuje overlay) tabulku: ke každému pixelu čtyři okolní body sítě a váhy. `render()` hodnotu bilineárně interpoluje a obarví. Okraj domény má vyhlazenou průhlednost (`cov`).
- Buňka má plochu: doména sahá půl kroku za krajní body sítě.
- Kontrola: `tools/dev/check_page.py` tiskne `LOADED.reg`, největší vzdálenost v buňkách mezi skutečnou polohou bodu sítě na obrazovce a bodem, ze kterého byl jeho pixel vykreslen. Naměřeno: WRF do 1 buňky (3 km) při oddálení a do 0,5 buňky při přiblížení, originály do 0,1 buňky.
- Jeden snímek trvá kolem 9 ms (dřív se každý snímek kódoval do PNG).

Orientace pole: grid je row-major `index = row * nx + col`, `row = 0` je jižní okraj (SW → SE), `row = ny-1` severní.

### Mrtvá izobarová funkcionalita — NEožívat
Tlak (`z700_m`) je zcela disabled: tlačítko vrstvy neexistuje, `renderIsolinesSVG()` je no-op a `toggleIsolines` je no-op (žije v hlavním bloku). `marchingSquares`/`smooth`/`renderIsolinesSVG` sedí v map.js jen pro úplnost. Nepoužívat, netrávit čas jejich oživováním.
