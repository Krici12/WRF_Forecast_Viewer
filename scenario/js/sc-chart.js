// ══════════════════════════════════════════════════════════════════════════
//  SC-CHART: the variable over the whole run for Czechia, the Ohře basin or
//  the pinned cell, one colour per scenario: thin line = single years, thick
//  line = 20-year mean (window Y-9..Y+10, as on the map), hatched band = the
//  reference, solid vertical line = the year on the map. A table under the
//  chart gives the numbers (and is the legend: a row hides its scenario).
//  Uses the panel and the styles of "Compare models" (#ens, .ens-*, .eg-*).
//
//  Scenario colours: IPCC AR6 WGI Visual Style Guide (2022), table of SSP
//  line colours (RGB): SSP1-2.6 23/60/102, SSP2-4.5 247/148/32,
//  SSP3-7.0 231/29/37, SSP5-8.5 149/27/30.
//  https://www.ipcc.ch/site/assets/uploads/2022/09/IPCC_AR6_WGI_VisualStyleGuide_2022.pdf
// ══════════════════════════════════════════════════════════════════════════

const SSP_COL = {ssp126: '#173c66', ssp245: '#f79420', ssp370: '#e71d25', ssp585: '#951b1e'};
S.region = 'cr';
let _chSeq = 0, _chData = null, _chHoverYear = null;
const _chOff = {};

function chartOpen(){ return $('ens').style.display === 'flex'; }
function toggleChart(){ if(chartOpen()) closeChart(); else openChart(pinK >= 0 ? 'cell' : 'cr'); }

function openChart(reg){
  S.region = reg === 'cell' && pinK < 0 ? 'cr' : reg;
  $('ens').style.display = 'flex';
  const b = $('btn-chart'); b.classList.add('on'); b.setAttribute('aria-pressed', 'true');
  ensFitHeight();
  showOhre(S.region === 'ohre');
  if(window.innerWidth > 768) fitMap(true);
  chartUpdate();
  refreshTip();
}
function closeChart(){
  if(!chartOpen()) return;
  $('ens').style.display = 'none';
  const b = $('btn-chart'); b.classList.remove('on'); b.setAttribute('aria-pressed', 'false');
  showOhre(false);
  if(window.innerWidth > 768) fitMap(true);
  refreshTip();
}
function setRegion(r){
  if(r === 'cell' && pinK < 0){ toast('Click a place in Czechia on the map to see its chart.'); return; }
  S.region = r;
  showOhre(r === 'ohre');
  chartUpdate();
  refreshTip();
}

// Desktop: the card ends above the bottom panel. Phones: full screen (CSS).
function ensFitHeight(){
  const el = $('ens');
  if(window.innerWidth <= 768){ el.style.maxHeight = ''; return; }
  const tb = $('topbar'), cp = $('controls');
  const top = shown(tb) ? tb.getBoundingClientRect().bottom + 10 : 10;
  const bot = cp.getBoundingClientRect().top - 10;
  el.style.top = top + 'px';
  el.style.maxHeight = Math.max(200, bot - top) + 'px';
}
window.addEventListener('resize', () => { if(chartOpen()){ ensFitHeight(); drawChart(); } });

function regionCells(region){
  if(region === 'cr') return GRID.masks.cr;
  if(region === 'ohre') return GRID.masks.ohre;
  return [pinK];
}

function chartHead(){
  const vi = varInfo(S.varId);
  $('ch-title').textContent = vi.label + ' · ' + periodInfo(S.period).label;
  let sub;
  if(S.region === 'cr') sub = 'Czech Republic, mean of ' + GRID.masks.cr.length + ' cells of 9 km';
  else if(S.region === 'ohre') sub = 'Ohře basin, mean of ' + GRID.masks.ohre.length + ' cells of 9 km';
  else sub = 'Point ' + latTxt(GRID.lat[pinK]) + ', ' + lonTxt(GRID.lon[pinK]) + (GRID.hgt ? ' · ' + Math.round(GRID.hgt[pinK]) + ' m' : '');
  $('ch-sub').textContent = sub;
  document.querySelectorAll('#ch-reg .lbtn').forEach(b => {
    b.classList.toggle('active', b.dataset.reg === S.region);
    b.classList.toggle('dis', b.dataset.reg === 'cell' && pinK < 0);
  });
  $('ch-ctitle').innerHTML = (S.mode === 'chg' ? 'Change vs ' + refLabel(S.period) : 'Values') +
    ' <span>' + (S.mode === 'chg' && vi.kind === 'precip' ? '%' : vi.unit) + '</span>';
}

async function chartUpdate(){
  if(!chartOpen()) return;
  const seq = ++_chSeq;
  chartHead();
  const st = {varId: S.varId, period: S.period, mode: S.mode, region: S.region, k: pinK};
  const scens = readyScenarios();
  let files;
  try {
    files = await Promise.all(scens.map(s => loadFile(s.id, st.varId, st.period)));
  } catch(e) {
    if(seq === _chSeq) $('ch-when').textContent = 'Could not load the data: ' + e.message;
    return;
  }
  if(seq !== _chSeq) return;
  const cells = regionCells(st.region);
  _chData = {st: st, series: scens.map((s, i) => {
    const yv = seriesFor(files[i], cells, st.mode);
    return {id: s.id, label: s.label, col: SSP_COL[s.id] || '#4d5761', y0: files[i].y0, y1: files[i].y1, yv: yv, mm: movingMean(yv)};
  })};
  drawChart();
}

function pathOf(s, arr, X, Y){
  let d = '', pen = false;
  for(let i = 0; i < arr.length; i++){
    const v = arr[i];
    if(!(v === v)){ pen = false; continue; }
    d += (pen ? 'L' : 'M') + X(s.y0 + i).toFixed(1) + ' ' + Y(v).toFixed(1);
    pen = true;
  }
  return d;
}

function drawChart(){
  const d = _chData, svg = $('ch-svg');
  if(!d || !chartOpen()) return;
  const W = svg.clientWidth || 500, H = svg.clientHeight || 230;
  const m = {l: 44, r: 82, t: 10, b: 22};
  const vis = d.series.filter(s => !_chOff[s.id]);
  let x0 = Infinity, x1 = -Infinity, lo = Infinity, hi = -Infinity;
  d.series.forEach(s => { x0 = Math.min(x0, s.y0); x1 = Math.max(x1, s.y1); });
  vis.forEach(s => s.yv.forEach(v => { if(v === v){ if(v < lo) lo = v; if(v > hi) hi = v; } }));
  if(!(hi >= lo)){ lo = 0; hi = 1; }
  if(d.st.mode === 'chg'){ lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  if(hi - lo < 1e-6){ hi += 1; lo -= 1; }
  const ticks = niceTicks(lo, hi, H < 200 ? 4 : 5), ylo = ticks[0], yhi = ticks[ticks.length - 1];
  const X = y => m.l + (y - x0) / (x1 - x0) * (W - m.l - m.r);
  const Y = v => m.t + (yhi - v) / (yhi - ylo) * (H - m.t - m.b);
  const r0 = Math.max(MAN.reference[0], x0), r1 = MAN.reference[1];
  let h = '<defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">' +
    '<rect width="6" height="6" fill="#f3f5f8"/><line x1="0" y1="0" x2="0" y2="6" stroke="#cfd6de" stroke-width="2"/></pattern></defs>';
  h += '<rect x="' + X(r0 - 0.5).toFixed(1) + '" y="' + m.t + '" width="' + (X(r1 + 0.5) - X(r0 - 0.5)).toFixed(1) +
    '" height="' + (H - m.t - m.b) + '" fill="url(#hatch)"><title>Reference ' + refLabel(d.st.period) + '</title></rect>';
  ticks.forEach(t => {
    const y = Y(t).toFixed(1);
    h += '<line class="eg-grid' + (t === 0 && d.st.mode === 'chg' ? ' zero' : '') + '" x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + y + '" y2="' + y + '"/>';
    h += '<text class="eg-yl" x="' + (m.l - 6) + '" y="' + (+y + 3.5) + '">' + fmtTick(t) + '</text>';
  });
  const xstep = (W - m.l - m.r) / (x1 - x0) * 10 < 34 ? 20 : 10;      // narrow chart: every 20 years
  for(let y = Math.ceil(x0 / xstep) * xstep; y <= x1; y += xstep){
    const x = X(y).toFixed(1);
    h += '<line class="eg-day" x1="' + x + '" x2="' + x + '" y1="' + (H - m.b) + '" y2="' + (H - m.b + 4) + '"/>';
    h += '<text class="eg-xl' + (y === Math.floor(NOW_YEAR / 10) * 10 ? ' today' : '') + '" x="' + x + '" y="' + (H - 6) + '">' + y + '</text>';
  }
  if(NOW_YEAR >= x0 && NOW_YEAR <= x1){
    const x = X(NOW_YEAR).toFixed(1);
    h += '<line class="eg-now" x1="' + x + '" x2="' + x + '" y1="' + m.t + '" y2="' + (H - m.b) + '"><title>This year</title></line>';
  }
  vis.forEach(s => {
    h += '<path class="eg-line" d="' + pathOf(s, s.yv, X, Y) + '" stroke="' + s.col + '" stroke-width="1.2" stroke-opacity="0.55"/>';
  });
  // Thick lines over the thin ones, each with a white edge so crossings read.
  vis.forEach(s => {
    const p = pathOf(s, s.mm, X, Y);
    h += '<path class="eg-line" d="' + p + '" stroke="#fff" stroke-width="5"/>';
    h += '<path class="eg-line" d="' + p + '" stroke="' + s.col + '" stroke-width="2.6"/>';
  });
  // Direct labels in the right margin, at the height where each thick line
  // ends, kept 15 px apart; a dotted leader joins label and line end.
  const xr = X(x1) + 8;
  const labs = vis.map(s => {
    let i = s.mm.length - 1;
    while(i >= 0 && !(s.mm[i] === s.mm[i])) i--;
    return i < 0 ? null : {s: s, x: X(s.y0 + i), y0: Y(s.mm[i]), y: Y(s.mm[i])};
  }).filter(Boolean).sort((a, b) => a.y - b.y);
  for(let i = 1; i < labs.length; i++) if(labs[i].y - labs[i - 1].y < 15) labs[i].y = labs[i - 1].y + 15;
  const over = labs.length ? labs[labs.length - 1].y - (H - m.b - 4) : 0;
  if(over > 0) labs.forEach(l => { l.y -= over; });
  labs.forEach(l => {
    h += '<path d="M' + (l.x + 3).toFixed(1) + ' ' + l.y0.toFixed(1) + 'L' + (xr - 2).toFixed(1) + ' ' + l.y.toFixed(1) + '" stroke="' + l.s.col + '" stroke-width="1" stroke-dasharray="1 2" fill="none"/>';
    h += '<line x1="' + xr + '" x2="' + (xr + 8) + '" y1="' + l.y.toFixed(1) + '" y2="' + l.y.toFixed(1) + '" stroke="' + l.s.col + '" stroke-width="2.6" stroke-linecap="round"/>';
    h += '<text class="eg-lab" x="' + (xr + 11) + '" y="' + (l.y + 3.5).toFixed(1) + '">' + l.s.label + '</text>';
  });
  const xs = X(S.year).toFixed(1);
  h += '<line class="eg-sel" x1="' + xs + '" x2="' + xs + '" y1="' + m.t + '" y2="' + (H - m.b) + '"/>';
  h += '<g id="ch-hover"></g>';
  svg.innerHTML = h;
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  d.geo = {X: X, Y: Y, x0: x0, x1: x1, m: m, W: W, H: H};
  drawHover();
  chartTable();
}

function drawHover(){
  const d = _chData, g = $('ch-hover');
  if(!d || !g || !d.geo) return;
  const y = _chHoverYear;
  if(y === null){ g.innerHTML = ''; return; }
  const G = d.geo, x = G.X(y).toFixed(1);
  let h = '<line class="eg-hover" x1="' + x + '" x2="' + x + '" y1="' + G.m.t + '" y2="' + (G.H - G.m.b) + '"/>';
  d.series.forEach(s => {
    if(_chOff[s.id]) return;
    const v = s.yv[y - s.y0];
    if(v === v) h += '<circle class="eg-dot" cx="' + x + '" cy="' + G.Y(v).toFixed(1) + '" r="4" fill="' + s.col + '"/>';
  });
  g.innerHTML = h;
}

function chartTable(){
  const d = _chData;
  if(!d) return;
  const y = _chHoverYear !== null ? _chHoverYear : S.year;
  const p = d.st.period, mode = d.st.mode, vid = d.st.varId;
  const w0 = y - 9, w1 = y + 10;
  const e0 = 2080, e1 = 2099;
  const mean = (s, a, b) => {
    let sum = 0, c = 0;
    for(let t = a; t <= b; t++){ const v = s.yv[t - s.y0]; if(v === v){ sum += v; c++; } }
    return c >= Math.min(SC_MIN_IN_WINDOW, b - a + 1) ? sum / c : NaN;
  };
  $('ch-when').innerHTML = timeLabel(p, y, false) + (_chHoverYear !== null && _chHoverYear !== S.year ? ' <span>(under the cursor; click to show it on the map)</span>' : ' <span>(year on the map)</span>');
  let h = '<table class="ens-tab sc-tab"><thead><tr><th>Scenario</th><th>' + yearLabel(p, y) + '</th>' +
    '<th title="20-year mean around the year">' + yearLabel(p, w0) + '–' + yearLabel(p, w1) + '</th>' +
    '<th title="Mean of the last 20 years">' + yearLabel(p, e0) + '–' + yearLabel(p, e1) + '</th></tr></thead><tbody>';
  d.series.forEach(s => {
    const off = !!_chOff[s.id];
    const v1 = s.yv[y - s.y0];
    const v2 = w0 >= s.y0 && w1 <= s.y1 ? s.mm[y - s.y0] : NaN;
    const v3 = e1 <= s.y1 ? mean(s, e0, e1) : NaN;
    const cell = (v, sm) => '<td' + (v === v ? '' : ' class="na"') + '>' + fmtVal(v, vid, mode, sm) + '</td>';
    h += '<tr class="' + (off ? 'off' : '') + '"><th><button class="ens-key" onclick="toggleScen(\'' + s.id + '\')" title="Hide or show">' +
      '<i style="background:' + s.col + '"></i>' + s.label + '</button></th>' + cell(v1, false) + cell(v2, true) + cell(v3, true) + '</tr>';
  });
  h += '</tbody></table>';
  $('ch-table').innerHTML = h;
}

function toggleScen(id){
  _chOff[id] = !_chOff[id];
  drawChart();
}

// Hover and click on the chart.
(function(){
  const svg = $('ch-svg');
  function yearAt(e){
    const d = _chData;
    if(!d || !d.geo) return null;
    const r = svg.getBoundingClientRect(), G = d.geo;
    const x = (e.clientX - r.left) * G.W / r.width;
    const y = Math.round(G.x0 + (x - G.m.l) / (G.W - G.m.l - G.m.r) * (G.x1 - G.x0));
    return Math.max(G.x0, Math.min(G.x1, y));
  }
  svg.addEventListener('mousemove', e => {
    const y = yearAt(e);
    if(y === _chHoverYear) return;
    _chHoverYear = y; drawHover(); chartTable();
  });
  svg.addEventListener('mouseleave', () => { _chHoverYear = null; drawHover(); chartTable(); });
  svg.addEventListener('click', e => {
    const y = yearAt(e);
    if(y === null) return;
    stopPlay();
    _chHoverYear = null;
    setYear(clampYear(y));
  });
})();
