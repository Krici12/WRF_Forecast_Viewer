// Browser-side checks of the scenario page, evaluated by tools/dev/check_scenario.py.
// Every check returns a plain object; "bad": true marks a failed check.
window.SCCHK = (function(){
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const rect = id => { const el = document.getElementById(id); if(!el) return null; const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; };
  async function settle(){ for(let i = 0; i < 100; i++){ await sleep(30); if(S.painted && S.painted.year === S.year && S.painted.varId === S.varId && S.painted.period === S.period && S.painted.scen === S.scen && S.painted.mode === S.mode && S.painted.smooth === S.smooth) return true; } return false; }
  function frameHash(){ let h = 0; const px = _framePx; for(let i = 0; i < px.length; i += 7) h = (h * 31 + px[i]) | 0; return h; }
  function crStats(f){ let lo = Infinity, hi = -Infinity, c = 0; for(const k of GRID.masks.cr){ const v = f[k]; if(v === v){ c++; lo = Math.min(lo, v); hi = Math.max(hi, v); } } return {n: c, lo: +lo.toFixed(2), hi: +hi.toFixed(2)}; }
  async function to(st){ Object.assign(S, st); await refresh(); await settle(); }

  return {
    LOADED(){
      const f = S.field;
      const st = f ? crStats(f) : null;
      return {bad: !f || !st || st.n < 900, state: {scen: S.scen, varId: S.varId, period: S.period, mode: S.mode, smooth: S.smooth, year: S.year},
        label: document.getElementById('t-display').textContent, sub: document.getElementById('t-sub').textContent,
        legend: document.getElementById('leg-title').textContent + ' | ' + document.getElementById('leg-labs').textContent,
        topbar: rect('topbar'), controls: rect('controls'), legendRect: rect('legend'), canvas: ovCanvas.getBoundingClientRect().width | 0,
        cr: st, cells: {cr: GRID.masks.cr.length, ohre: GRID.masks.ohre.length}};
    },
    // Grid point -> screen -> overlay pixel -> lookup table -> grid point.
    REG(){
      const wp = geom.warp, cr = ovCanvas.getBoundingClientRect(), mr = map.getContainer().getBoundingClientRect();
      let worst = 0, n = 0;
      for(let t = 0; t < GRID.masks.cr.length; t += 9){
        const k = GRID.masks.cr[t], i = k % GRID.nx, j = Math.floor(k / GRID.nx);
        const p = map.latLngToContainerPoint([GRID.lat[k], GRID.lon[k]]);
        const px = Math.floor((mr.left + p.x - cr.left) / cr.width * wp.W), py = Math.floor((mr.top + p.y - cr.top) / cr.height * wp.H);
        if(px < 0 || py < 0 || px >= wp.W || py >= wp.H) continue;
        const q = wp.idx[py * wp.W + px];
        if(q < 0){ worst = 99; continue; }
        const gx = (q % wp.nx) + wp.fu[py * wp.W + px], gy = Math.floor(q / wp.nx) + wp.fv[py * wp.W + px];
        worst = Math.max(worst, Math.hypot(gx - i, gy - j)); n++;
      }
      return {bad: !(worst < 0.6) || n < 50, points: n, worstCells: +worst.toFixed(3), zoom: +map.getZoom().toFixed(2)};
    },
    // Opaque pixels outside the border of Czechia.
    CLIP(){
      const wp = geom.warp, b = wp.bounds, w = b[0][1], e = b[1][1], yS = mercY(b[0][0]), yN = mercY(b[1][0]);
      let outStrong = 0, outAny = 0, inside = 0, insideEmpty = 0;
      // A spike of the border can cross a pixel between its corners: a pixel
      // that holds a vertex of the border is cut by it.
      const vpx = new Set();
      for(const r of CR_RINGS) for(const q of r){
        vpx.add(Math.floor((q[0] - w) / (e - w) * wp.W) + ',' + Math.floor((yN - mercY(q[1])) / (yN - yS) * wp.H));
      }
      const vertexIn = (px, py) => vpx.has(px + ',' + py);
      for(let py = 1; py < wp.H; py += 3) for(let px = 1; px < wp.W; px += 3){
        const a = _framePx[py * wp.W + px] >>> 24;
        const ll = (fx, fy) => [w + fx / wp.W * (e - w), mercLat(yN - fy / wp.H * (yN - yS))];
        const c = ll(px + 0.5, py + 0.5);
        if(pointInRings(c[0], c[1], CR_RINGS)){ if(a > 0) inside++; else insideEmpty++; continue; }
        if(a > 0) outAny++;
        // A pixel that lies wholly outside (all four corners) must be empty;
        // pixels cut by the border are blended.
        const corners = [ll(px, py), ll(px + 1, py), ll(px, py + 1), ll(px + 1, py + 1)];
        if(a > 0 && !corners.some(q => pointInRings(q[0], q[1], CR_RINGS)) && !vertexIn(px, py)) outStrong++;
      }
      return {bad: outStrong > 0 || inside < 1000 || insideEmpty > inside * 0.01, inside: inside, insideEmpty: insideEmpty, outsideAny: outAny, outsideWhollyPainted: outStrong};
    },
    async SWITCH(){
      await to({scen: 'ssp245', varId: 'pr', period: 'jja', mode: 'val', smooth: false, year: 2050});
      const a = Array.from(S.field.slice(0, 50));
      setScen('ssp585'); await settle();
      const ok = S.year === 2050 && S.varId === 'pr' && S.period === 'jja' && S.painted.scen === 'ssp585';
      const differs = a.some((v, i) => v !== S.field[i]);
      const lab = document.getElementById('t-display').textContent;
      return {bad: !ok || !differs || lab !== 'Summer 2050', label: lab, state: S.painted};
    },
    async SMOOTH(){
      await to({scen: 'ssp245', varId: 'tas', period: 'year', mode: 'val', smooth: false, year: 2015});
      setSmooth(true); await settle();
      const on = {year: S.year, label: document.getElementById('t-display').textContent, win: document.getElementById('trk-win').style.display};
      S.year = 2099; await refresh(); await settle();
      const end = {year: S.year, label: document.getElementById('t-display').textContent};
      setSmooth(false); await settle();
      const off = {year: S.year, label: document.getElementById('t-display').textContent};
      await to({period: 'djf', year: 2015});
      const djf = {sub: document.getElementById('t-sub').textContent, n: crStats(S.field).n};
      return {bad: on.year !== 2024 || on.label !== '2015–2034' || end.year !== 2089 || end.label !== '2080–2099' || off.year !== 2089 || djf.n !== 0 || !/No data/.test(djf.sub),
              on: on, end: end, off: off, djf2015: djf};
    },
    // Change over the reference window itself must be zero on average.
    async CHANGE(){
      const out = {};
      for(const [v, p] of [['tas', 'year'], ['pr', 'year'], ['tasmin', 'djf'], ['fd', 'year']]){
        await to({scen: 'ssp245', varId: v, period: p, mode: 'chg', smooth: true, year: 2024});
        out[v + '_' + p] = +regionMean(S.field, GRID.masks.cr).toFixed(4);
      }
      await to({varId: 'tas', period: 'year', mode: 'chg', smooth: true, year: 2089});
      out.tas_2080_2099 = +regionMean(S.field, GRID.masks.cr).toFixed(3);
      out.expect_tas_2080_2099 = +(MAN.cr_check.ssp245.tas_year_end - MAN.cr_check.ssp245.tas_year_ref).toFixed(3);
      out.legend = document.getElementById('leg-title').textContent + ' | ' + document.getElementById('leg-labs').textContent;
      const zeroOk = ['tas_year', 'pr_year', 'tasmin_djf', 'fd_year'].every(k => Math.abs(out[k]) < 0.05);
      out.bad = !zeroOk || Math.abs(out.tas_2080_2099 - out.expect_tas_2080_2099) > 0.06;
      return out;
    },
    // A slow file overtaken by a newer choice must not paint.
    async RACE(){
      await to({scen: 'ssp245', varId: 'tas', period: 'year', mode: 'val', smooth: false, year: 2060});
      const want = frameHash();
      const orig = window.fetch;
      window.fetch = function(url, o){
        if(String(url).indexOf('ssp245/r30_07.json') >= 0) return new Promise(r => setTimeout(r, 1500)).then(() => orig(url, o));
        return orig(url, o);
      };
      try {
        S.varId = 'r30'; S.period = '07'; refresh();
        await sleep(100);
        S.varId = 'tas'; S.period = 'year'; refresh();
        await sleep(2200);
      } finally { window.fetch = orig; }
      return {bad: S.painted.varId !== 'tas' || S.painted.period !== 'year' || frameHash() !== want, painted: S.painted};
    },
    // A file that fails to load must not leave the previous picture under the new labels.
    async FAILLOAD(){
      await to({scen: 'ssp245', varId: 'tas', period: 'year', mode: 'val', smooth: false, year: 2060});
      const orig = window.fetch;
      window.fetch = function(url, o){
        if(String(url).indexOf('ssp245/r10_11.json') >= 0) return Promise.resolve(new Response('', {status: 404}));
        return orig(url, o);
      };
      try { S.varId = 'r10'; S.period = '11'; await refresh(); await sleep(200); }
      finally { window.fetch = orig; }
      let painted = 0; for(let i = 0; i < _framePx.length; i += 13) if(_framePx[i] !== 0) painted++;
      const sub = document.getElementById('t-sub');
      const res = {paintedPixels: painted, field: S.field === null, sub: sub.textContent, warn: sub.classList.contains('warn')};
      await to({varId: 'tas', period: 'year'});
      res.recovered = S.painted.varId === 'tas' && S.field !== null;
      res.bad = painted !== 0 || !res.field || !res.warn || !res.recovered;
      return res;
    },
    async TIP(){
      await to({scen: 'ssp245', varId: 'tas', period: 'jja', mode: 'val', smooth: false, year: 2070});
      const ll = L.latLng(50.08, 14.42);                     // Prague
      const p = map.latLngToContainerPoint(ll), mr = map.getContainer().getBoundingClientRect();
      const oe = {clientX: mr.left + p.x, clientY: mr.top + p.y};
      map.fire('mousemove', {latlng: ll, containerPoint: p, originalEvent: oe});
      const tip = document.getElementById('tip');
      const hover = {shown: tip.style.display === 'block', text: tip.innerText.replace(/\s+/g, ' ')};
      const k = cellAt(ll);
      const expect = fmtVal(S.field[k], 'tas', 'val', false);
      map.fire('click', {latlng: ll, containerPoint: p, originalEvent: oe});
      await sleep(400);
      const pinned = {pinned: pinK === k, cls: tip.className, chart: chartOpen(), region: S.region, sub: document.getElementById('ch-sub').textContent};
      const outside = cellAt(L.latLng(51.2, 12.0));          // Germany, inside the grid
      return {bad: !hover.shown || hover.text.indexOf(expect) < 0 || !pinned.pinned || !pinned.chart || pinned.region !== 'cell' || outside !== -1,
              hover: hover, expect: expect, pinned: pinned, outsideCell: outside};
    },
    async CHART(){
      unpin();
      await to({scen: 'ssp245', varId: 'tas', period: 'year', mode: 'val', smooth: false, year: 2050});
      openChart('cr');
      await sleep(600);
      const res = {};
      for(const s of _chData.series){
        let a = 0, c = 0, b = 0, d = 0;
        for(let y = 2015; y <= 2034; y++){ const v = s.yv[y - s.y0]; if(v === v){ a += v; c++; } }
        for(let y = 2080; y <= 2099; y++){ const v = s.yv[y - s.y0]; if(v === v){ b += v; d++; } }
        res[s.id] = {ref: +(a / c).toFixed(3), end: +(b / d).toFixed(3), check: MAN.cr_check[s.id]};
      }
      const paths = document.querySelectorAll('#ch-svg path').length;
      const ok = Object.keys(res).every(id => Math.abs(res[id].ref - res[id].check.tas_year_ref) < 0.05 && Math.abs(res[id].end - res[id].check.tas_year_end) < 0.05);
      setRegion('ohre'); await sleep(400);
      const ohre = {sub: document.getElementById('ch-sub').textContent, ohreOnMap: map.hasLayer(ohreLayer)};
      await to({varId: 'pr', mode: 'val'});
      await sleep(400);
      setRegion('cr'); await sleep(400);
      let pa = 0, pc = 0;
      const s0 = _chData.series[0];
      for(let y = 2015; y <= 2034; y++){ const v = s0.yv[y - s0.y0]; if(v === v){ pa += v; pc++; } }
      const prRef = +(pa / pc).toFixed(1);
      return {bad: !ok || paths < 6 || !ohre.ohreOnMap || Math.abs(prRef - MAN.cr_check[s0.id].pr_year_ref) > 1,
              series: res, paths: paths, ohre: ohre, prRef: prRef, table: document.getElementById('ch-table').innerText.replace(/\s+/g, ' ').slice(0, 200),
              card: rect('ens')};
    },
  };
})();
