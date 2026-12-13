// ══════════════════════════════════════════════════════════════════════════
//  SC-CONTROLS: header and bottom panel of the scenario page, state changes,
//  labels, legend, playback, compact mode, About, keyboard, start-up.
//
//  Every change of the state goes through refresh(). refresh() takes a new
//  sequence number before it waits for a data file; when a newer refresh has
//  started in the meantime, the older one does not paint (a slow file never
//  overwrites a newer choice).
// ══════════════════════════════════════════════════════════════════════════

const IDX_SHORT = {tx30: 'Hot days', su25: 'Summer days', fd: 'Frost days', id: 'Ice days',
                   tr: 'Tropical nights', r10: 'Days ≥ 10 mm', r30: 'Days ≥ 30 mm'};
const VAR_BTNS = ['tas', 'tasmax', 'tasmin', 'pr'];
const SEASON = {djf: 'Winter', mam: 'Spring', jja: 'Summer', son: 'Autumn'};
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
                'September', 'October', 'November', 'December'];
let playTmr = null;


// ── Labels and numbers ──────────────────────────────────────────────────
function yearLabel(period, y){
  if(period === 'djf') return (y - 1) + '/' + String(y).slice(2);
  return String(y);
}
// "Summer 2063", "Winter 2062/63", "July 2063", "2063"; with the 20-year
// mean the window: "Summer 2054–2073".
function timeLabel(period, year, smooth){
  const name = period === 'year' ? '' : SEASON[period] || MONTHS[+period - 1];
  const yrs = smooth ? yearLabel(period, year - 9) + '–' + yearLabel(period, year + 10) : yearLabel(period, year);
  return (name ? name + ' ' : '') + yrs;
}
function refLabel(period){
  const r = MAN.reference;
  return (period === 'djf' ? r[0] + 1 : r[0]) + '–' + r[1];
}
function shortVar(id){
  if(IDX_SHORT[id]) return IDX_SHORT[id];
  return varInfo(id).label;
}

// Value of a variable as text, with its unit. Change of precipitation is in %.
function fmtVal(v, varId, mode, smooth, noUnit){
  if(!(v === v)) return '–';
  const vi = varInfo(varId), kind = vi.kind;
  let d, unit = vi.unit;
  if(mode === 'chg'){
    if(kind === 'precip'){ d = 0; unit = '%'; }
    else d = 1;
  } else if(kind === 'index') d = smooth ? 1 : 0;
  else if(kind === 'precip') d = Math.abs(v) >= 100 ? 0 : 1;
  else d = 1;
  let s = Math.abs(v) < 0.5 * Math.pow(10, -d) ? (0).toFixed(d) : v.toFixed(d);
  if(mode === 'chg' && v > 0 && +s !== 0) s = '+' + s;
  s = s.replace('-', '−');
  if(noUnit) return s;
  return s + (unit === '%' ? ' %' : unit === '°C' ? ' °C' : ' ' + unit);
}
function unitOf(varId, mode){
  const vi = varInfo(varId);
  if(mode === 'chg') return vi.kind === 'precip' ? 'change %' : 'change ' + vi.unit;
  return vi.unit;
}

// ── Building the controls from the manifest ─────────────────────────────
function opt(sel, value, text, disabled){
  const o = document.createElement('option');
  o.value = value; o.textContent = text;
  if(disabled) o.disabled = true;
  sel.appendChild(o);
  return o;
}
function group(sel, label){
  const g = document.createElement('optgroup');
  g.label = label; sel.appendChild(g);
  return g;
}

function buildControls(){
  const ss = $('scen-sel');
  MAN.scenarios.forEach(s => opt(ss, s.id, s.status === 'ready' ? s.label : s.label + ' (coming)', s.status !== 'ready'));
  ss.onchange = () => setScen(ss.value);

  const ix = $('idx-sel');
  const ph = opt(ix, '', 'Indices'); ph.disabled = true; ph.hidden = true;
  MAN.variables.filter(v => v.kind === 'index').forEach(v => { const o = opt(ix, v.id, IDX_SHORT[v.id] || v.label); o.title = v.label; });
  ix.onchange = () => setVarId(ix.value);
  document.querySelectorAll('#layers .lbtn').forEach(b => { b.onclick = () => setVarId(b.dataset.var); });

  const vs = $('var-sel');
  const g1 = group(vs, 'Temperature and precipitation'), g2 = group(vs, 'Indices (days)');
  MAN.variables.forEach(v => opt(v.kind === 'index' ? g2 : g1, v.id, v.kind === 'index' ? IDX_SHORT[v.id] || v.label : v.label));
  vs.onchange = () => setVarId(vs.value);

  const ps = $('period-sel');
  const pg1 = group(ps, 'Year and seasons'), pg2 = group(ps, 'Months');
  MAN.periods.forEach(p => opt(/^\d+$/.test(p.id) ? pg2 : pg1, p.id, p.label));
  ps.onchange = () => setPeriod(ps.value);

  document.querySelectorAll('#mode .lbtn').forEach(b => { b.onclick = () => setMode(b.dataset.mode); });
  document.querySelectorAll('#ch-reg .lbtn').forEach(b => { b.onclick = () => setRegion(b.dataset.reg); });
}

function syncControls(){
  $('scen-sel').value = S.scen;
  $('var-sel').value = S.varId;
  $('period-sel').value = S.period;
  document.querySelectorAll('#layers .lbtn').forEach(b => b.classList.toggle('active', b.dataset.var === S.varId));
  const ix = $('idx-sel'), isIdx = !VAR_BTNS.includes(S.varId);
  ix.value = isIdx ? S.varId : '';
  ix.classList.toggle('active', isIdx);
  document.querySelectorAll('#mode .lbtn').forEach(b => b.classList.toggle('active', b.dataset.mode === S.mode));
  const sm = $('btn-smooth');
  sm.classList.toggle('on', S.smooth); sm.setAttribute('aria-pressed', S.smooth);
}

// ── State changes ───────────────────────────────────────────────────────
function scenRange(){
  const sc = scenInfo(S.scen);
  return S.smooth ? [sc.y0 + 9, sc.y1 - 10] : [sc.y0, sc.y1];
}
function clampYear(y){
  const r = scenRange();
  return Math.max(r[0], Math.min(r[1], y));
}

function setScen(id){ if(scenInfo(id) && scenInfo(id).status === 'ready'){ S.scen = id; refresh(); } }
function setVarId(id){ if(varInfo(id)){ S.varId = id; refresh(); } }
function setPeriod(id){ if(periodInfo(id)){ S.period = id; refresh(); } }
function setMode(m){ S.mode = m === 'chg' ? 'chg' : 'val'; refresh(); }
function setSmooth(on){ S.smooth = !!on; refresh(); }
function setYear(y){ S.year = y; refresh(); }
function stepYear(d){ stopPlay(); setYear(clampYear(S.year + d)); }
function onSlider(v){ stopPlay(); setYear(v); }

async function refresh(){
  const seq = ++S.seq;
  S.year = clampYear(S.year);
  S.scale = scaleFor(S.varId, S.period, S.mode);
  syncControls();
  showTime();
  updateLegend();
  drawTrack();
  const busy = setTimeout(() => $('busy').classList.add('on'), 150);
  let file;
  try {
    file = await loadFile(S.scen, S.varId, S.period);
  } catch(e) {
    clearTimeout(busy);
    if(seq !== S.seq) return;
    // Never leave the previous picture under the new labels.
    $('busy').classList.remove('on');
    S.field = null; S.file = null; S.painted = null;
    renderField(null, S.scale);
    const sub = $('t-sub');
    sub.textContent = 'Could not load the data for this choice; try again or reload the page';
    sub.classList.add('warn');
    toast('Could not load the data: ' + e.message);
    if(typeof refreshTip === 'function') refreshTip();
    if(typeof chartUpdate === 'function') chartUpdate();
    return;
  }
  clearTimeout(busy);
  if(seq !== S.seq) return;                  // overtaken by a newer choice
  $('busy').classList.remove('on');
  S.file = file;
  S.field = fieldFor(file, S.year, S.smooth, S.mode);
  renderField(S.field, S.scale);
  S.painted = {scen: S.scen, varId: S.varId, period: S.period, mode: S.mode, smooth: S.smooth, year: S.year};
  showNoData();
  if(typeof refreshTip === 'function') refreshTip();
  if(typeof chartUpdate === 'function') chartUpdate();
}

// ── Time label, slider, ticks ───────────────────────────────────────────
function showTime(){
  $('t-display').textContent = timeLabel(S.period, S.year, S.smooth);
  const sc = scenInfo(S.scen);
  const parts = [sc.label, S.smooth ? '20-year mean' : 'single year'];
  if(S.mode === 'chg') parts.push('change vs ' + refLabel(S.period));
  const sub = $('t-sub');
  sub.textContent = parts.join(' · ');
  sub.classList.remove('warn');
  const sl = $('slider');
  sl.min = sc.y0; sl.max = sc.y1; sl.value = S.year;
}

function showNoData(){
  const f = S.field;
  let any = false;
  if(f) for(let k = 0; k < f.length; k++){ if(f[k] === f[k]){ any = true; break; } }
  if(any) return;
  const sub = $('t-sub');
  sub.textContent = S.period === 'djf' && S.year === scenInfo(S.scen).y0
    ? 'No data: the winter ' + yearLabel('djf', S.year) + ' needs December ' + (S.year - 1) + ', before the run starts'
    : 'No data for this year';
  sub.classList.add('warn');
}

function yearX(y){
  const sc = scenInfo(S.scen);
  return (y - sc.y0) / (sc.y1 - sc.y0) * 100;
}
function drawTrack(){
  const sc = scenInfo(S.scen);
  const ref = $('trk-ref'), win = $('trk-win'), now = $('trk-now');
  if(S.mode === 'chg'){
    const r0 = Math.max(MAN.reference[0], sc.y0), r1 = Math.min(MAN.reference[1], sc.y1);
    ref.style.display = 'block';
    ref.style.left = yearX(r0) + '%'; ref.style.width = (yearX(r1) - yearX(r0)) + '%';
    ref.title = 'Reference ' + refLabel(S.period);
  } else ref.style.display = 'none';
  if(S.smooth){
    win.style.display = 'block';
    win.style.left = yearX(S.year - 9) + '%'; win.style.width = (yearX(S.year + 10) - yearX(S.year - 9)) + '%';
  } else win.style.display = 'none';
  if(NOW_YEAR >= sc.y0 && NOW_YEAR <= sc.y1){ now.style.display = 'block'; now.style.left = yearX(NOW_YEAR) + '%'; }
  else now.style.display = 'none';
  buildTicks();
}
function buildTicks(){
  const sc = scenInfo(S.scen), t = $('ticks');
  const key = sc.y0 + '-' + sc.y1;
  if(t.dataset.key === key) return;
  t.dataset.key = key;
  t.innerHTML = '';
  for(let y = Math.ceil(sc.y0 / 10) * 10; y <= sc.y1; y += 10){
    const d = document.createElement('div');
    d.className = 'yr' + (y === Math.floor(NOW_YEAR / 10) * 10 ? ' now' : '');
    d.style.left = yearX(y) + '%';
    d.textContent = y;
    t.appendChild(d);
  }
  for(let y = Math.ceil(sc.y0 / 5) * 5; y <= sc.y1; y += 10){
    if(y % 10 === 0) continue;
    const d = document.createElement('div');
    d.className = 'yr5'; d.style.left = yearX(y) + '%';
    t.appendChild(d);
  }
}

// ── Legend ──────────────────────────────────────────────────────────────
function updateLegend(){
  const sc = S.scale;
  $('leg-title').textContent = unitOf(S.varId, S.mode);
  $('leg-bar').style.background = 'linear-gradient(to right,' + sc.cols.join(',') + ')';
  const labs = $('leg-labs');
  labs.innerHTML = '';
  const ticks = niceTicks(sc.lo, sc.hi, 5).filter(t => t >= sc.lo - 1e-9 && t <= sc.hi + 1e-9);
  ticks.forEach((t, i) => {
    const s = document.createElement('span');
    s.style.left = ((t - sc.lo) / (sc.hi - sc.lo) * 100) + '%';
    if(Math.abs(t - sc.lo) < 1e-9) s.className = 'first';
    else if(Math.abs(t - sc.hi) < 1e-9) s.className = 'last';
    s.textContent = fmtTick(t);
    labs.appendChild(s);
  });
  $('legend').title = 'Values outside the scale take its end colours. The scale is the same for every year and scenario.';
}
function fmtTick(t){
  const a = Math.abs(t);
  let s = a >= 10 || a === Math.round(a) ? String(Math.round(t)) : t.toFixed(a < 1 ? 2 : 1).replace(/0+$/, '').replace(/\.$/, '');
  if(S.mode === 'chg' && t > 0) s = '+' + s;
  return s.replace('-', '−');
}

// ── Playback ────────────────────────────────────────────────────────────
function togglePlay(){
  if(playTmr){ stopPlay(); return; }
  const r = scenRange();
  if(S.year >= r[1]) S.year = r[0];
  $('playbtn').classList.add('playing');
  playTmr = setInterval(() => {
    const r2 = scenRange();
    if(S.year >= r2[1]){ stopPlay(); return; }
    setYear(S.year + 1);
  }, 450);
  refresh();
}
function stopPlay(){
  if(playTmr){ clearInterval(playTmr); playTmr = null; }
  $('playbtn').classList.remove('playing');
}

// ── About, toast, compact mode ──────────────────────────────────────────
function toggleAbout(force){
  const el = $('credits');
  const on = force === undefined ? el.style.display !== 'block' : !!force;
  el.style.display = on ? 'block' : 'none';
  if(on) el.scrollTop = 0;
}
let _toastT = 0;
function toast(msg){
  const t = $('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(_toastT);
  _toastT = setTimeout(() => t.classList.remove('show'), 5000);
}

const COMPACT_KEY = 'sc-compact';
function setCompact(on, remember){
  document.body.classList.toggle('compact', on);
  $('compact-btn').setAttribute('aria-expanded', !on);
  if(remember){ try { localStorage.setItem(COMPACT_KEY, on ? '1' : '0'); } catch(e){} }
  syncTop();
  if(typeof ensFitHeight === 'function') ensFitHeight();
}
function toggleCompact(){ setCompact(!document.body.classList.contains('compact'), true); }
function initCompact(){
  let saved = null;
  try { saved = localStorage.getItem(COMPACT_KEY); } catch(e){}
  setCompact(saved === null ? window.innerHeight < 480 : saved === '1', false);
}

// ── Keyboard ────────────────────────────────────────────────────────────
document.addEventListener('keydown', e => {
  const tag = (e.target && e.target.tagName) || '';
  if(tag === 'SELECT' || tag === 'TEXTAREA' || (tag === 'INPUT' && e.target.type !== 'range')) return;
  if(e.key === 'Escape'){
    if($('credits').style.display === 'block'){ toggleAbout(false); return; }
    if($('ens').style.display === 'flex'){ closeChart(); return; }
    if(typeof unpin === 'function') unpin();
    return;
  }
  if(tag === 'INPUT') return;                // the slider moves by itself
  if(e.key === 'ArrowLeft' || e.key === 'ArrowRight'){
    e.preventDefault();
    stepYear((e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1));
  } else if(e.key === ' ' && tag !== 'BUTTON'){
    e.preventDefault();
    togglePlay();
  }
});

// ── Start ───────────────────────────────────────────────────────────────
function fail(msg){
  $('prog').style.display = 'none';
  $('error-msg').textContent = msg;
  $('error').style.display = 'flex';
}

(async function start(){
  try {
    const [m, g, crGeo, ohreGeo] = await Promise.all([
      loadManifest(), loadGrid(),
      fetchJSON('../boundaries/czechia.geojson'),
      fetchJSON('../boundaries/ohre.geojson').catch(() => null),
    ]);
    const first = readyScenarios()[0];
    if(!first) throw new Error('no scenario is ready in the manifest');
    if(!scenInfo(S.scen) || scenInfo(S.scen).status !== 'ready') S.scen = first.id;
    buildControls();
    document.body.classList.add('ready');
    initCompact();
    initMap(crGeo, ohreGeo);
    initTip();
    S.year = clampYear(NOW_YEAR);
    await refresh();
    $('prog').style.display = 'none';
    window.SC_READY = true;
  } catch(e) {
    console.error(e);
    fail(e.message || String(e));
  }
})();
