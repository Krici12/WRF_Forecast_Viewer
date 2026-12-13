// ══════════════════════════════════════════════════════════════════════════
//  SC-TIP: value under the cursor and the pinned place (as ../js/tooltip.js).
//  The box and the ring show the 9 km cell the value comes from (no
//  interpolation); only cells inside Czechia, where the map is coloured,
//  answer. A click pins the cell and opens the chart for it.
// ══════════════════════════════════════════════════════════════════════════

const TIP_KEY = {tas: 'MEAN TEMP', tasmax: 'MAX TEMP', tasmin: 'MIN TEMP', pr: 'PRECIP',
                 tx30: 'HOT DAYS', su25: 'SUMMER DAYS', fd: 'FROST DAYS', id: 'ICE DAYS',
                 tr: 'TROP. NIGHTS', r10: 'DAYS ≥10mm', r30: 'DAYS ≥30mm'};
let pinK = -1;                 // pinned cell, -1 = none
let hoverK = -1;
let _ring = null, _ringHover = null, _cellLine = null, _lastPt = null;

function initTip(){
  map.on('mousemove', onHover);
  map.on('mouseout', hideHover);
  map.on('click', onMapClick);
  map.on('move zoom', placePinnedTip);
}

// Cell under a map point, or -1 outside Czechia / the grid.
function cellAt(ll){
  if(!pointInRings(ll.lng, ll.lat, CR_RINGS)) return -1;
  const c = geom.loc.nearest(ll.lat, ll.lng);
  return c ? c.k : -1;
}

function ringIcon(cls){ return L.divIcon({className: 'probe-dot ' + cls, iconSize: [14, 14], iconAnchor: [7, 7]}); }

function drawProbe(k, hover){
  const ll = [GRID.lat[k], GRID.lon[k]];
  const i = k % GRID.nx, j = Math.floor(k / GRID.nx);
  const outline = geom.loc.cell(i, j);
  if(!_cellLine) _cellLine = L.polygon(outline, {color: '#101418', weight: 1.2, opacity: 0.8, fill: false, dashArray: '3 3', interactive: false, pane: 'borderPane'}).addTo(map);
  else _cellLine.setLatLngs(outline);
  if(hover){
    if(!_ringHover) _ringHover = L.marker(ll, {icon: ringIcon('hover'), interactive: false, keyboard: false, pane: 'borderPane'}).addTo(map);
    else _ringHover.setLatLng(ll);
  } else {
    if(_ringHover){ map.removeLayer(_ringHover); _ringHover = null; }
    if(!_ring) _ring = L.marker(ll, {icon: ringIcon(''), interactive: false, keyboard: false, pane: 'borderPane'}).addTo(map);
    else _ring.setLatLng(ll);
  }
}
function clearProbe(){
  if(_ringHover){ map.removeLayer(_ringHover); _ringHover = null; }
  if(pinK < 0){
    if(_ring){ map.removeLayer(_ring); _ring = null; }
    if(_cellLine){ map.removeLayer(_cellLine); _cellLine = null; }
  } else drawProbe(pinK, false);
}

// Value of one cell for the state on the map (and the value itself in
// Change mode), straight from the file.
function cellValues(k){
  const f = S.file;
  if(!f || !S.painted) return null;
  const n = f.n, yi = S.year - f.y0;
  let val;
  if(S.smooth){
    let s = 0, c = 0;
    for(let y = yi - 9; y <= yi + 10; y++){ if(y < 0 || y >= f.ny) continue; const v = f.a[y * n + k]; if(v === v){ s += v; c++; } }
    val = c >= SC_MIN_IN_WINDOW ? s / c : NaN;
  } else val = f.a[yi * n + k];
  const chg = S.mode === 'chg' ? changeOf(val, fileRef(f)[k], varInfo(f.varId).kind) : NaN;
  return {val: val, chg: chg};
}

function latTxt(v){ return Math.abs(v).toFixed(2) + '° ' + (v >= 0 ? 'N' : 'S'); }
function lonTxt(v){ return Math.abs(v).toFixed(2) + '° ' + (v >= 0 ? 'E' : 'W'); }

function tipHTML(k, pinned){
  const cv = cellValues(k) || {val: NaN, chg: NaN};
  const row = (a, b) => '<div class="tr"><span class="tk">' + a + '</span><span class="tv">' + b + '</span></div>';
  let h = '';
  if(pinned) h += '<div class="tip-head"><span>' + timeLabel(S.period, S.year, S.smooth).toUpperCase() + '</span>' +
    '<button class="tip-close" onclick="unpin()" title="Release (Esc)" aria-label="Release">&#x2715;</button></div>';
  h += row('LAT', latTxt(GRID.lat[k])) + row('LON', lonTxt(GRID.lon[k]));
  if(GRID.hgt) h += row('ELEV', Math.round(GRID.hgt[k]) + ' m');
  h += '<div class="tsep"></div>';
  h += row(TIP_KEY[S.varId] || S.varId.toUpperCase(), fmtVal(cv.val, S.varId, 'val', S.smooth));
  if(S.mode === 'chg') h += row('CHANGE', fmtVal(cv.chg, S.varId, 'chg', S.smooth));
  if(pinned && !(chartOpen() && S.region === 'cell')) h += '<button class="tip-more" onclick="openChart(\'cell\')">Chart for this place</button>';
  return h;
}

function placeTip(x, y){
  const t = $('tip');
  const W = window.innerWidth, H = window.innerHeight;
  const r = t.getBoundingClientRect();
  let left = x + 16, top = y + 16;
  if(left + r.width > W - 8) left = x - r.width - 16;
  if(top + r.height > H - 8) top = y - r.height - 16;
  t.style.left = Math.max(8, left) + 'px';
  t.style.top = Math.max(8, top) + 'px';
}

function onHover(e){
  if(pinK >= 0) return;
  const k = cellAt(e.latlng);
  const t = $('tip');
  if(k < 0){ hideHover(); return; }
  hoverK = k;
  _lastPt = e.containerPoint;
  t.className = '';
  t.innerHTML = tipHTML(k, false);
  t.style.display = 'block';
  placeTip(e.originalEvent.clientX, e.originalEvent.clientY);
  drawProbe(k, true);
}
function hideHover(){
  hoverK = -1;
  if(pinK >= 0) return;
  $('tip').style.display = 'none';
  clearProbe();
}

function onMapClick(e){
  const k = cellAt(e.latlng);
  if(k < 0) return;
  if(k === pinK){ unpin(); return; }
  setPin(k);
  openChart('cell');
}

function setPin(k){
  pinK = k;
  hoverK = -1;
  drawProbe(k, false);
  const t = $('tip');
  t.className = 'pinned';
  t.innerHTML = tipHTML(k, true);
  t.style.display = 'block';
  placePinnedTip();
}
function unpin(){
  if(pinK < 0) return;
  pinK = -1;
  const t = $('tip');
  t.style.display = 'none'; t.className = '';
  clearProbe();
  if(chartOpen() && S.region === 'cell') setRegion('cr');
}
function placePinnedTip(){
  if(pinK < 0) return;
  const p = map.latLngToContainerPoint([GRID.lat[pinK], GRID.lon[pinK]]);
  const rc = map.getContainer().getBoundingClientRect();
  placeTip(rc.left + p.x, rc.top + p.y);
}
function refreshTip(){
  const t = $('tip');
  if(pinK >= 0){ t.innerHTML = tipHTML(pinK, true); placePinnedTip(); }
  else if(hoverK >= 0 && t.style.display === 'block') t.innerHTML = tipHTML(hoverK, false);
}
