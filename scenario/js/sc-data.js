// ══════════════════════════════════════════════════════════════════════════
//  SC-DATA: manifest, grid and data files of the scenario page, page state.
//
//  Files (written by wrf-scenario scripts/06_web/build_web.py):
//    data/manifest.json             scenarios, variables, periods, colour scales
//    data/grid.json                 nx, ny, lat, lon, hgt, masks {cr, ohre}
//    data/<scenario>/<var>_<period>.json
//        {"scenario","var","period","y0","y1","nx","ny","v":[...]}
//        v[(year - y0)*nx*ny + row*nx + col], row 0 = south, null = no value
//  A file holds every year of one variable and period, so the slider and
//  playback need no further downloads once it is loaded.
// ══════════════════════════════════════════════════════════════════════════

const DATA_BASE = 'data/';
const $ = id => document.getElementById(id);
let MAN = null;            // manifest.json
let GRID = null;           // grid.json, plus n = nx*ny
const NOW_YEAR = new Date().getFullYear();

// Page state. year is the year on the slider; with smooth on it is the
// centre of the window [year-9, year+10].
const S = {scen: 'ssp245', varId: 'tas', period: 'year', mode: 'val', smooth: false, year: NOW_YEAR, seq: 0};

const _files = new Map();  // "scen/var_period" -> Promise of a file object

function fetchJSON(url){
  return fetch(url, {cache: 'no-cache'}).then(r => {
    if(!r.ok) throw new Error(url + ': HTTP ' + r.status);
    return r.json();
  });
}

function loadManifest(){
  return fetchJSON(DATA_BASE + 'manifest.json').then(m => { MAN = m; return m; });
}

function loadGrid(){
  return fetchJSON(DATA_BASE + 'grid.json').then(g => {
    g.n = g.nx * g.ny;
    GRID = g;
    return g;
  });
}

function varInfo(id){ return MAN.variables.find(v => v.id === id); }
function scenInfo(id){ return MAN.scenarios.find(s => s.id === id); }
function periodInfo(id){ return MAN.periods.find(p => p.id === id); }
function readyScenarios(){ return MAN.scenarios.filter(s => s.status === 'ready'); }

// One data file, loaded once per page visit. Resolves to
// {scen, varId, period, y0, y1, ny (years), n (cells), a (Float32Array, NaN = none)}.
function loadFile(scen, varId, period){
  const key = scen + '/' + varId + '_' + period;
  let p = _files.get(key);
  if(!p){
    p = fetchJSON(DATA_BASE + scen + '/' + varId + '_' + period + '.json').then(j => {
      const v = j.v, a = new Float32Array(v.length);
      for(let i = 0; i < v.length; i++){ const x = v[i]; a[i] = x === null ? NaN : x; }
      const n = j.nx * j.ny;
      if(j.nx !== GRID.nx || j.ny !== GRID.ny) throw new Error(key + ': grid ' + j.nx + 'x' + j.ny + ' differs from grid.json');
      return {scen: scen, varId: varId, period: period, y0: j.y0, y1: j.y1, ny: j.y1 - j.y0 + 1, n: n, a: a, _ref: null};
    });
    p.catch(() => _files.delete(key));          // a failed load can be tried again
    _files.set(key, p);
  }
  return p;
}

// Reference years of a file: MAN.reference clipped to the run. A winter
// (DJF) value needs the December before, so the first winter of a run that
// starts in January is missing and its reference starts a year later.
function refYears(file){
  const r0 = Math.max(MAN.reference[0], file.y0), r1 = Math.min(MAN.reference[1], file.y1);
  return [file.period === 'djf' && r0 === file.y0 ? r0 + 1 : r0, r1];
}

function fileRef(file){
  if(!file._ref) file._ref = refMean(file.a, file.y0, file.n, MAN.reference);
  return file._ref;
}

// First and last valid centre of a 20-year window in a file.
function smoothRange(file){
  return [file.y0 + 9, file.y1 - 10];
}

// The field shown on the map for a year: one year or the 20-year mean,
// as values or as change against the reference. null when the year is
// outside the run (or the window does not fit).
function fieldFor(file, year, smooth, mode){
  const n = file.n, yi = year - file.y0;
  if(yi < 0 || yi >= file.ny) return null;
  let f;
  if(smooth){
    f = windowMean(file.a, file.ny, n, yi);
    if(!f) return null;
  } else {
    f = file.a.slice(yi * n, yi * n + n);
  }
  if(mode === 'chg'){
    const ref = fileRef(file), kind = varInfo(file.varId).kind;
    for(let k = 0; k < n; k++) f[k] = changeOf(f[k], ref[k], kind);
  }
  return f;
}

// Yearly series of a region (cell indices) or of one cell, as values or as
// change of the region mean against the region's reference mean.
function seriesFor(file, cells, mode){
  const s = cells.length === 1 ? cellSeries(file.a, file.n, file.ny, cells[0]) : regionSeries(file.a, file.n, file.ny, cells);
  if(mode === 'chg'){
    const ry = refYears(file);
    let sum = 0, c = 0;
    for(let y = ry[0]; y <= ry[1]; y++){ const v = s[y - file.y0]; if(v === v){ sum += v; c++; } }
    const ref = c ? sum / c : NaN, kind = varInfo(file.varId).kind;
    for(let i = 0; i < s.length; i++) s[i] = changeOf(s[i], ref, kind);
  }
  return s;
}
