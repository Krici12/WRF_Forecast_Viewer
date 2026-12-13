// ══════════════════════════════════════════════════════════════════════════
//  SC-MAP: map, colour ramps and the raster of the scenario page.
//
//  The raster is resampled onto the Mercator map exactly as on the forecast
//  page (../js/geo.js makeLocator + buildWarp, bilinear between the four grid
//  points around a pixel) and clipped to the border of Czechia: a mask of the
//  same size as the overlay canvas is drawn from ../boundaries/czechia.geojson
//  and multiplies the alpha of every pixel.
//  CanvasOverlay and initSmoothZoom are copies of ../js/map.js (that file also
//  holds the forecast's own render and cannot be loaded here).
// ══════════════════════════════════════════════════════════════════════════

const SC_OVERLAY_W = 1200;    // overlay canvas width (about 0.45 km per pixel over Czechia)
const SC_OPACITY = 0.85;

// Colour ramps from the IPCC AR6 WGI colour maps
// (https://github.com/IPCC-WG1/colormaps, continuous_colormaps_rgb_0-1,
// resampled to evenly spaced stops; the sequential ones are cut before
// their near-black end so the border line stays visible).
const RAMPS = {
  temp_seq: ['#ffffcc', '#fcee9e', '#f6d470', '#eeb257', '#e79452', '#de754f', '#c2554a', '#95423d', '#68352a'],
  cryo_seq: ['#ffffff', '#d5d7dc', '#aeb9cb', '#8da3c9', '#6c8ec8', '#4270b1', '#245387', '#163a5d'],
  prec_seq: ['#ffffe5', '#d5e9d3', '#abd4c1', '#81beaf', '#57a89d', '#329189', '#21756b', '#11584e', '#003c30'],
  temp_div: ['#053061', '#246292', '#4393c3', '#80b5d5', '#bcd7e7', '#f8f8f8', '#edc6c0', '#e29386', '#d6604d', '#9e3036', '#67001f'],
  prec_div: ['#543005', '#8a5819', '#bf812d', '#d2a971', '#e6d1b5', '#f8f8f8', '#b8d8d6', '#76b8b2', '#35978f', '#1b6a60', '#003c30'],
};
const COLD_INDEX = {fd: 1, id: 1};       // more days = colder: blue ramp, and a rise is drawn blue
const WET = {pr: 1, r10: 1, r30: 1};

// Ramp name, reversed?, for a variable and mode.
function rampFor(varId, mode){
  if(mode === 'chg'){
    if(WET[varId]) return ['prec_div', false];
    return ['temp_div', !!COLD_INDEX[varId]];
  }
  if(WET[varId]) return ['prec_seq', false];
  if(COLD_INDEX[varId]) return ['cryo_seq', false];
  return ['temp_seq', false];
}

function hexRGB(h){ return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }

// Colour scale of the state: range [lo, hi] (fixed per variable and period
// across years and scenarios, from the manifest), stops for colors.js.
function scaleFor(varId, period, mode){
  const sc = MAN.scales[varId + '_' + period];
  let lo, hi;
  if(mode === 'chg'){ hi = sc.d; lo = -sc.d; } else { lo = sc.v[0]; hi = sc.v[1]; }
  if(!(hi > lo)) hi = lo + 1;
  const rf = rampFor(varId, mode);
  let cols = RAMPS[rf[0]].slice();
  if(rf[1]) cols.reverse();
  const stops = cols.map((c, i) => {
    const rgb = hexRGB(c);
    return {v: lo + (hi - lo) * i / (cols.length - 1), r: rgb[0], g: rgb[1], b: rgb[2], a: 255};
  });
  return {lo: lo, hi: hi, stops: stops, cols: cols};
}

// ── Leaflet pieces copied from ../js/map.js ─────────────────────────────
const CanvasOverlay = L.ImageOverlay.extend({
  _initImage: function(){
    const el = this._image = this._url;
    L.DomUtil.addClass(el, 'leaflet-image-layer');
    if(this._zoomAnimated) L.DomUtil.addClass(el, 'leaflet-zoom-animated');
    el.onselectstart = L.Util.falseFn;
    el.onmousemove = L.Util.falseFn;
  }
});

function initSmoothZoom(map){
  const el = map.getContainer();
  let active = false, goal = 0, raf = 0, anchor = null, anchorLL = null, pinch0 = 0;
  function finish(){
    if(!active) return;
    active = false;
    cancelAnimationFrame(raf);
    map._moveEnd(true);
  }
  function frame(){
    if(!active) return;
    if(map._animatingZoom){ active = false; return; }
    const z = map.getZoom(), d = goal - z;
    const nz = Math.abs(d) < 0.004 ? goal : z + d * 0.3;
    const half = map.getSize().divideBy(2);
    const c = map.unproject(map.project(anchorLL, nz).subtract(anchor.subtract(half)), nz);
    map._move(c, nz);
    if(nz === goal){ finish(); return; }
    raf = requestAnimationFrame(frame);
  }
  function aim(e, newGoal){
    if(!active){
      if(map._animatingZoom) return false;
      map._stop();
      goal = map.getZoom();
      active = true;
      map._moveStart(true, false);
      raf = requestAnimationFrame(frame);
    }
    anchor = map.mouseEventToContainerPoint(e);
    anchorLL = map.containerPointToLatLng(anchor);
    goal = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), newGoal(goal)));
    return true;
  }
  el.addEventListener('wheel', function(e){
    e.preventDefault();
    let dy = e.deltaY;
    if(e.deltaMode === 1) dy *= 33; else if(e.deltaMode === 2) dy *= 300;
    if(!dy) return;
    dy = Math.max(-240, Math.min(240, dy));
    const perLevel = e.ctrlKey ? 50 : 240;
    aim(e, g => g - dy / perLevel);
  }, {passive: false});
  if(!navigator.maxTouchPoints){
    el.addEventListener('gesturestart', function(e){ e.preventDefault(); pinch0 = map.getZoom(); });
    el.addEventListener('gesturechange', function(e){ e.preventDefault(); if(e.scale > 0) aim(e, () => pinch0 + Math.log2(e.scale)); });
    el.addEventListener('gestureend', function(e){ e.preventDefault(); });
  }
  el.addEventListener('mousedown', finish, {capture: true});
  el.addEventListener('touchstart', finish, {capture: true, passive: true});
}

// ── Map ─────────────────────────────────────────────────────────────────
let map = null, geom = null, overlay = null, ovCanvas = null;
let CR_RINGS = [];         // [[lon, lat], ...] rings of Czechia (holes included)
let crLayer = null, ohreLayer = null, CR_BOUNDS = null;
let _frame = null, _framePx = null, _clip = null;

function ringsOf(gj){
  const out = [];
  function geomRings(g){
    if(!g) return;
    if(g.type === 'Polygon') g.coordinates.forEach(r => out.push(r));
    else if(g.type === 'MultiPolygon') g.coordinates.forEach(p => p.forEach(r => out.push(r)));
    else if(g.type === 'GeometryCollection') g.geometries.forEach(geomRings);
  }
  if(gj.type === 'FeatureCollection') gj.features.forEach(f => geomRings(f.geometry));
  else if(gj.type === 'Feature') geomRings(gj.geometry);
  else geomRings(gj);
  return out;
}

// Alpha mask (0..255) of Czechia on the overlay canvas: the canvas is
// linear in longitude and in the Mercator ordinate (geo.js buildWarp).
function buildClip(wp, rings){
  const W = wp.W, H = wp.H, b = wp.bounds;
  const w = b[0][1], e = b[1][1], yS = mercY(b[0][0]), yN = mercY(b[1][0]);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.beginPath();
  for(const r of rings){
    for(let i = 0; i < r.length; i++){
      const x = (r[i][0] - w) / (e - w) * W, y = (yN - mercY(r[i][1])) / (yN - yS) * H;
      if(i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.closePath();
  }
  ctx.fill('evenodd');
  const d = ctx.getImageData(0, 0, W, H).data, m = new Uint8Array(W * H);
  for(let p = 0; p < W * H; p++) m[p] = d[p * 4 + 3];
  return m;
}

function initMap(crGeo, ohreGeo){
  map = L.map('map', {center: [49.8, 15.5], zoom: 7, zoomControl: false, zoomSnap: 0.1,
                      minZoom: 5, maxZoom: 12, scrollWheelZoom: false});
  L.control.zoom({position: 'topright'}).addTo(map);
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
    attribution: 'Powered by <a href="https://www.esri.com" target="_blank" rel="noopener">Esri</a> | Sources: Esri, HERE, Garmin, &copy; OpenStreetMap contributors, and the GIS User Community',
    maxZoom: 16,
  }).addTo(map);
  initSmoothZoom(map);

  const loc = makeLocator(GRID, GRID.nx, GRID.ny);
  const bounds = loc.bounds();
  geom = {loc: loc, bounds: bounds, warp: buildWarp(loc, GRID.nx, GRID.ny, bounds, SC_OVERLAY_W)};
  ovCanvas = document.createElement('canvas');
  ovCanvas.width = geom.warp.W; ovCanvas.height = geom.warp.H;
  overlay = new CanvasOverlay(ovCanvas, bounds, {opacity: SC_OPACITY, interactive: false}).addTo(map);

  CR_RINGS = ringsOf(crGeo);
  _clip = buildClip(geom.warp, CR_RINGS);

  map.createPane('borderPane');
  map.getPane('borderPane').style.zIndex = 650;
  map.getPane('borderPane').style.pointerEvents = 'none';
  const ll = rings => rings.map(r => r.map(p => [p[1], p[0]]));
  crLayer = L.polyline(ll(CR_RINGS), {color: '#1c2128', weight: 1.6, opacity: 0.9, pane: 'borderPane', interactive: false}).addTo(map);
  if(ohreGeo) ohreLayer = L.polyline(ll(ringsOf(ohreGeo)), {color: '#1c2128', weight: 2.2, opacity: 0.9, dashArray: '6 5', pane: 'borderPane', interactive: false});
  CR_BOUNDS = crLayer.getBounds();
  fitMap(false);
  window.addEventListener('resize', () => { syncTop(); });
}

// Fit Czechia into the free area of the map: under the header, above the
// bottom panel, and right of the chart card when it is open on a desktop.
function fitMap(animate){
  if(!map || !CR_BOUNDS) return;
  syncTop();
  const tb = document.getElementById('topbar'), cp = document.getElementById('controls'), ch = document.getElementById('ens');
  const H = window.innerHeight;
  const topH = shown(tb) ? tb.getBoundingClientRect().bottom : 0;
  const botH = shown(cp) ? H - cp.getBoundingClientRect().top : 0;
  let left = 0;
  if(ch && ch.style.display === 'flex' && window.innerWidth > 768) left = ch.getBoundingClientRect().right;
  map.fitBounds(CR_BOUNDS, {paddingTopLeft: [left + 10, topH + 10], paddingBottomRight: [10, botH + 10], animate: !!animate});
}

function showOhre(on){
  if(!ohreLayer) return;
  if(on && !map.hasLayer(ohreLayer)) ohreLayer.addTo(map);
  if(!on && map.hasLayer(ohreLayer)) map.removeLayer(ohreLayer);
}

// Is an element on screen? (offsetParent is null for every position: fixed
// element, so it cannot tell.)
function shown(el){ return !!el && getComputedStyle(el).display !== 'none'; }

// Height of the header for the stylesheet (--top-real), as in ../js/map.js.
function syncTop(){
  const tb = document.getElementById('topbar');
  if(!tb) return;
  const h = shown(tb) ? tb.getBoundingClientRect().bottom : 0;
  document.documentElement.style.setProperty('--top-real', Math.round(h) + 'px');
}

// Paint a field (Float32Array of nx*ny, NaN = none) with a colour scale.
// Pixels outside Czechia, outside the grid or next to missing values stay empty.
function renderField(field, scale){
  const wp = geom.warp, W = wp.W, H = wp.H, nx = wp.nx, idx = wp.idx, fu = wp.fu, fv = wp.fv, cov = wp.cov;
  const ctx = ovCanvas.getContext('2d');
  if(!_frame){ _frame = ctx.createImageData(W, H); _framePx = new Uint32Array(_frame.data.buffer); }
  const px = _framePx;
  if(!field){ px.fill(0); ctx.putImageData(_frame, 0, 0); return; }
  const shade = makeShader(scale.stops, false);
  for(let p = 0, n = W * H; p < n; p++){
    const k = idx[p], cl = _clip[p];
    if(k < 0 || cl === 0){ px[p] = 0; continue; }
    const u = fu[p], v = fv[p];
    const v00 = field[k], v10 = field[k + 1], v01 = field[k + nx], v11 = field[k + nx + 1];
    let val = (1 - v) * ((1 - u) * v00 + u * v10) + v * ((1 - u) * v01 + u * v11);
    if(!(val === val)){
      val = v < 0.5 ? (u < 0.5 ? v00 : v10) : (u < 0.5 ? v01 : v11);   // a missing neighbour: nearest point
      if(!(val === val)){ px[p] = 0; continue; }
    }
    let c = shade(val);
    const a = cl * cov[p] / 255;
    if(a < 255) c = ((c & 0x00ffffff) | (Math.round((c >>> 24) * a / 255) << 24)) >>> 0;
    px[p] = c;
  }
  ctx.putImageData(_frame, 0, 0);
}
