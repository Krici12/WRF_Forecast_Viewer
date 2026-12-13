// ══════════════════════════════════════════════════════════════════════════
//  SC-CALC: pure computations of the scenario page (no DOM, no globals).
//  Tested by tools/dev/scenario_calc_test.html (tools/dev/check_scenario.py calc).
//
//  A data file holds one variable and period of one scenario for every year:
//  a = Float32Array, a[yi*n + k] (yi = year - y0, k = cell, n = nx*ny),
//  NaN = no value. The same rules are used by wrf-scenario
//  scripts/06_web/build_web.py for the colour scales and the control means.
// ══════════════════════════════════════════════════════════════════════════

const SC_MIN_IN_WINDOW = 15;   // a 20-year mean needs at least 15 years with a value

// Mean over the window [yi-half0, yi+half1] for every cell. null when the
// window does not fit into the run; NaN in a cell with fewer than minCount values.
function windowMean(a, nyears, n, yi, half0 = 9, half1 = 10, minCount = SC_MIN_IN_WINDOW){
  if(yi - half0 < 0 || yi + half1 >= nyears) return null;
  const out = new Float32Array(n);
  for(let k = 0; k < n; k++){
    let s = 0, c = 0;
    for(let y = yi - half0; y <= yi + half1; y++){
      const v = a[y * n + k];
      if(v === v){ s += v; c++; }
    }
    out[k] = c >= minCount ? s / c : NaN;
  }
  return out;
}

// Mean over the reference years [ref0, ref1] (clipped to the run) per cell;
// NaN values are skipped, a cell without any value is NaN.
function refMean(a, y0, n, ref){
  const nyears = Math.floor(a.length / n);
  const i0 = Math.max(0, ref[0] - y0), i1 = Math.min(nyears - 1, ref[1] - y0);
  const out = new Float32Array(n);
  for(let k = 0; k < n; k++){
    let s = 0, c = 0;
    for(let y = i0; y <= i1; y++){
      const v = a[y * n + k];
      if(v === v){ s += v; c++; }
    }
    out[k] = c ? s / c : NaN;
  }
  return out;
}

// Change against the reference: a difference for temperatures and indices,
// percent for precipitation (NaN when the reference is below 0.1 mm).
function changeOf(val, ref, kind){
  if(!(val === val) || !(ref === ref)) return NaN;
  if(kind === 'precip') return ref >= 0.1 ? 100 * (val - ref) / ref : NaN;
  return val - ref;
}

// Mean of a field over the given cell indices, NaN values skipped.
function regionMean(field, idx){
  let s = 0, c = 0;
  for(let i = 0; i < idx.length; i++){
    const v = field[idx[i]];
    if(v === v){ s += v; c++; }
  }
  return c ? s / c : NaN;
}

// One cell over all years.
function cellSeries(a, n, nyears, k){
  const out = new Float32Array(nyears);
  for(let y = 0; y < nyears; y++) out[y] = a[y * n + k];
  return out;
}

// Region mean for every year.
function regionSeries(a, n, nyears, idx){
  const out = new Float32Array(nyears);
  for(let y = 0; y < nyears; y++){
    let s = 0, c = 0;
    const base = y * n;
    for(let i = 0; i < idx.length; i++){
      const v = a[base + idx[i]];
      if(v === v){ s += v; c++; }
    }
    out[y] = c ? s / c : NaN;
  }
  return out;
}

// Centred moving mean of a series with the window rule of windowMean.
function movingMean(series, half0 = 9, half1 = 10, minCount = SC_MIN_IN_WINDOW){
  const n = series.length, out = new Float32Array(n).fill(NaN);
  for(let i = half0; i + half1 < n; i++){
    let s = 0, c = 0;
    for(let j = i - half0; j <= i + half1; j++){
      const v = series[j];
      if(v === v){ s += v; c++; }
    }
    if(c >= minCount) out[i] = s / c;
  }
  return out;
}

// Even-odd point-in-polygon over a list of rings ([[lon, lat], ...]); holes
// are just more rings.
function pointInRings(lon, lat, rings){
  let inside = false;
  for(const r of rings){
    for(let i = 0, j = r.length - 1; i < r.length; j = i++){
      const xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1];
      if((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

// About `count` round tick values covering [lo, hi].
function niceTicks(lo, hi, count){
  if(!(hi > lo)){ hi = lo + 1; }
  const raw = (hi - lo) / Math.max(1, count);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  let step = mag;
  for(const c of [1, 2, 2.5, 5, 10]){ if(c * mag >= raw){ step = c * mag; break; } }
  const t0 = Math.floor(lo / step) * step, t1 = Math.ceil(hi / step) * step;
  const out = [];
  for(let t = t0; t <= t1 + step * 1e-6; t += step) out.push(Math.round(t / step) * step);
  return out;
}
