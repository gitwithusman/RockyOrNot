/* dashboard.js — the interactive dashboard. Every number shown comes from the Flask API, which runs the
   real scikit-learn pipeline (pipeline_core.py). Nothing here is simulated. */
(function () {
  'use strict';
  const { $, $$, store, toast } = UI, C = Charts, f = C.f, esc = C.esc, view = $('#view');
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const DEF = { cutoff: 1.6, test_size: 0.2, seed: 42, imputer: 'median', scaler: 'StandardScaler', groups: null, model: 'Random Forest', balanced: true, tuning: 'Off', folds: 5, n_iter: 10,
    p: { 'Logistic Regression': { C: 1 }, 'Random Forest': { n_estimators: 300, max_depth: 0, min_samples_leaf: 1 }, 'HistGradientBoosting': { learning_rate: 0.1, max_depth: 0, max_leaf_nodes: 31 } } };
  let S; try { S = Object.assign(clone(DEF), JSON.parse(store.get('exo_cfg') || '{}')); S.p = Object.assign(clone(DEF.p), S.p || {}); } catch (e) { S = clone(DEF); }
  const save = () => store.set('exo_cfg', JSON.stringify(S));
  let ST = null, RES = null, CMP = null, ABL = null, HIST = [], LOG = [], OPTS = null, EX = null, tok = 0, pollT = null;
  const payload = () => ({ cutoff: S.cutoff, test_size: S.test_size, seed: S.seed, imputer: S.imputer, scaler: S.scaler, groups: S.groups, model: S.model, params: S.p[S.model], balanced: S.balanced, tuning: S.tuning, folds: S.folds, n_iter: S.n_iter });
  const dl = (name, rows) => { if (!rows.length) return; const keys = Object.keys(rows[0]), csv = [keys.join(',')].concat(rows.map((r) => keys.map((k) => JSON.stringify(r[k] ?? '')).join(','))).join('\n'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
  const fillRanges = (root) => $$('input[type=range]', root || document).forEach((r) => r.style.setProperty('--p', ((r.value - r.min) / (r.max - r.min)) * 100 + '%'));
  document.addEventListener('input', (e) => { if (e.target.type === 'range') e.target.style.setProperty('--p', ((e.target.value - e.target.min) / (e.target.max - e.target.min)) * 100 + '%'); });
  const ic = (n) => ({ alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>' }[n]);

  /* ---------- status ---------- */
  async function refreshStatus() {
    clearTimeout(pollT);
    try { ST = await api('/api/status'); } catch (e) { ST = { state: 'offline', error: e.message }; }
    if (!S.groups) S.groups = ST.groups ? Object.keys(ST.groups) : [];
    paintStatus(); if (ST.state === 'loading' || ST.state === 'idle') pollT = setTimeout(async () => { await refreshStatus(); if (ST.state === 'ready') route(); }, 2000);
    return ST;
  }
  function paintStatus() {
    const d = ST.state, dl_ = { ready: ['ok', 'Data ready'], loading: ['warn', 'Loading NASA data…'], idle: ['warn', 'Starting…'], error: ['bad', 'Data unavailable'], offline: ['bad', 'Server unreachable'] }[d] || ['bad', d];
    $('#dPills').innerHTML = '<span class="pill ' + dl_[0] + '"><i></i>' + dl_[1] + '</span><span class="pill ' + (RES ? 'ok' : '') + '"><i></i>' + (RES ? RES.cfg.model : 'No model trained') + '</span>';
    $('#dnavStatus').innerHTML = '<div class="row"><span>Catalog</span><b>' + (d === 'ready' ? f.n(ST.rows_raw) + ' rows' : d) + '</b></div><div class="row"><span>Pipeline</span><b>' + (RES ? 'trained' : 'none yet') + '</b></div><div class="row"><span>Cutoff</span><b>' + S.cutoff.toFixed(1) + ' R⊕</b></div><div class="row"><span>Session</span><b class="mono">' + esc(UI.sid.slice(0, 8)) + '</b></div>';
  }
  const gate = () => {
    if (!ST) return '<div class="banner info"><div class="spinner"></div><div><h3>Connecting…</h3><p>Reaching the server.</p></div></div>';
    if (ST.state === 'ready') return null;
    if (ST.state === 'loading' || ST.state === 'idle') return '<div class="banner info"><div class="spinner"></div><div><h3>Downloading NASA\'s exoplanet table…</h3><p>The first run fetches the <code>pscomppars</code> table from the NASA Exoplanet Archive. This page updates automatically when it is ready.</p></div></div>';
    return '<div class="banner bad">' + ic('alert') + '<div><h3>NASA data could not be loaded</h3><p>' + esc(ST.error || 'Unknown error') + '</p><p>Download the <code>pscomppars</code> table from the NASA Exoplanet Archive, save it as <code>pscomppars.csv</code> in the project folder (or set <code>EXO_DATA</code>), then retry. No charts are shown until real data is available.</p><button class="btn btn-ghost btn-sm" data-act="reload">Retry loading data</button></div></div>';
  };
  const needModel = (why) => '<div class="card dcard empty"><div class="planet-ph floaty"><img src="/static/img/planets/rockyExo.webp" width="550" height="560" alt="" decoding="async"></div><h3>Train a pipeline first</h3><p>' + why + '</p><a class="btn btn-primary" href="#train" data-no-transition>Go to Train Pipeline</a></div>';

  /* ---------- views ---------- */
  const VIEWS = {
    overview: { t: 'Overview', s: 'Dataset, class balance, system status and your latest model.', r: vOverview },
    explore: { t: 'Data Explorer', s: 'Filter NASA\'s catalog and plot any two properties.', r: vExplore },
    train: { t: 'Train Pipeline', s: 'Configure the scikit-learn pipeline, train it, and evaluate on held-out planets.', r: vTrain },
    compare: { t: 'Compare Models', s: 'Cross-validated comparison of a baseline and three classifiers.', r: vCompare },
    explain: { t: 'Explain & Bias', s: 'What does the model depend on, and how much is telescope bias?', r: vExplain },
    predict: { t: 'Try a Planet', s: 'Describe a star and orbit and ask your trained model.', r: vPredict },
    history: { t: 'History & Export', s: 'Saved runs, session activity and downloads.', r: vHistory },
    system: { t: 'System', s: 'Versions, configuration and diagnostics.', r: vSystem } };

  async function route() {
    const my = ++tok, id = (location.hash || '#overview').slice(1).split('?')[0], k = VIEWS[id] ? id : 'overview';
    $$('.dn-item').forEach((a) => { const on = a.dataset.view === k; a.classList.toggle('active', on); a.setAttribute('aria-current', on ? 'page' : 'false'); });
    $('#dTitle').textContent = VIEWS[k].t; $('#dSub').textContent = VIEWS[k].s; document.title = VIEWS[k].t + ' — Dashboard — Rocky or Not?';
    view.style.animation = 'none'; void view.offsetWidth; view.style.animation = ''; view.innerHTML = '<div class="banner info"><div class="spinner"></div><div><h3>Loading…</h3></div></div>';
    if (!ST) await refreshStatus();
    try { const out = await VIEWS[k].r(my); if (my !== tok) return; if (out !== undefined) view.innerHTML = out; fillRanges(view); if (VIEWS[k].after) VIEWS[k].after(); }
    catch (e) { if (my !== tok) return; view.innerHTML = '<div class="banner bad">' + ic('alert') + '<div><h3>Something went wrong</h3><p>' + esc(e.message) + '</p><button class="btn btn-ghost btn-sm" data-act="reload">Try again</button></div></div>'; }
    paintStatus();
  }
  addEventListener('hashchange', route);

  /* ===== Overview ===== */
  const OV = {};
  async function vOverview(my) {
    const g = gate(); if (g) return g;
    const key = S.cutoff.toFixed(1); const [o, h] = await Promise.all([OV[key] || api('/api/overview?cutoff=' + S.cutoff), api('/api/history').catch(() => null)]); OV[key] = o; if (my !== tok) return;
    if (h) { HIST = h.history; LOG = h.log; if (h.last && !RES) { RES = h.last; ABL = h.ablation; CMP = h.compare; } }
    const pct = o.rocky / o.n, nf = (S.groups || []).reduce((a, g) => a + ((ST.groups[g] || []).length), 0);
    view.innerHTML = `
    <div class="dgrid c4">
      <div class="card kpi"><span>Planets used</span><b data-n="${o.n}">${f.n(o.n)}</b><small>${f.n(o.n_raw)} in raw table · ${f.n(o.n_no_radius)} without radius</small></div>
      <div class="card kpi teal"><span>Rocky</span><b>${f.n(o.rocky)}</b><small>${f.pct1(pct)} of planets</small><div class="bar-mini"><i style="width:${pct * 100}%"></i></div></div>
      <div class="card kpi violet"><span>Not rocky</span><b>${f.n(o.other)}</b><small>${f.pct1(1 - pct)} of planets</small><div class="bar-mini"><i style="width:${(1 - pct) * 100}%"></i></div></div>
      <div class="card kpi amber"><span>Rocky means</span><b>&lt; ${o.cutoff.toFixed(1)} R⊕</b><small>${nf} features selected · test set ${Math.round(S.test_size * 100)}%</small></div>
    </div>
    <div class="dgrid c-21" style="margin-top:18px">
      <div class="card dcard"><h3>Class balance</h3><p class="sub">Planets with a measured radius, split at your cutoff.</p><div id="ovDonut"></div></div>
      <div class="card dcard"><h3>Missing values by column</h3><p class="sub">Real data has gaps; the pipeline imputes them using training planets only.</p><div id="ovMiss"></div></div>
    </div>
    <div class="card dcard" style="margin-top:18px"><h3>Discoveries per year</h3><p class="sub">Stacked by class. Hover a bar for exact counts.</p><div id="ovYears"></div></div>
    <div class="dgrid c2" style="margin-top:18px">
      <div class="card dcard"><h3>Discovery methods</h3><p class="sub">Each method finds different planets — the source of detection bias.</p><div class="scroll-y"><table class="dtable"><tr><th>Method</th><th class="n">Planets</th><th>Rocky share</th></tr>${o.methods.map((m) => `<tr><td>${esc(m.method)}</td><td class="n">${f.n(m.count)}</td><td><span class="meter"><i style="width:${m.share * 100}%"></i></span>${f.pct(m.share)}</td></tr>`).join('')}</table></div></div>
      <div class="card dcard"><h3>Model information</h3><p class="sub">${RES ? 'Your most recent trained pipeline.' : 'No pipeline has been trained in this session yet.'}</p>${RES ? modelInfo() : '<div class="empty" style="padding:24px 0"><p>Train a pipeline to see real held-out scores here.</p><a class="btn btn-primary btn-sm" href="#train" data-no-transition>Train a pipeline</a></div>'}</div>
    </div>
    <div class="dgrid c-12" style="margin-top:18px">
      <div class="card dcard"><h3>Dataset information</h3><p class="sub">Source: NASA Exoplanet Archive <code>pscomppars</code> · file <code>${esc(ST.source)}</code> · features after label building (radius removed).</p><div class="scroll-y"><table class="dtable"><tr><th>Column</th><th>Type</th><th class="n">Missing</th><th class="n">Min</th><th class="n">Median</th><th class="n">Max</th></tr>${o.columns.map((c) => `<tr><td title="${esc(c.col)}">${esc(c.label)}</td><td>${c.type}</td><td class="n">${c.missing.toFixed(1)}%</td><td class="n">${c.min != null ? f.si(c.min) : '—'}</td><td class="n">${c.median != null ? f.si(c.median) : '—'}</td><td class="n">${c.max != null ? f.si(c.max) : '—'}</td></tr>`).join('')}</table></div></div>
      <div class="card dcard"><h3>Recent activity</h3><p class="sub">Operations in this browser session.</p>${logHtml(LOG.slice(0, 8))}</div>
    </div>`;
    C.donut('#ovDonut', { size: 200, big: f.pct(pct), small: 'rocky', segments: [{ label: 'Rocky', value: o.rocky, color: C.C.rocky }, { label: 'Not rocky', value: o.other, color: C.C.other }] });
    C.bar('#ovMiss', { horizontal: true, rowH: 27, max: 100, data: o.missing.slice().reverse().map((m) => ({ label: m.label, value: m.pct, text: m.pct.toFixed(0) + '%', color: m.pct > 40 ? C.C.amber : C.C.sky })), fmt: (v) => v.toFixed(0) + '%' });
    C.grouped('#ovYears', { cats: o.years.map((y) => y.year), stacked: true, series: [{ name: 'Rocky', color: C.C.rocky, values: o.years.map((y) => y.rocky) }, { name: 'Not rocky', color: C.C.other, values: o.years.map((y) => y.other) }], height: 260 });
    paintStatus();
  }
  const logHtml = (l) => (l.length ? '<ul class="log">' + l.map((x) => `<li><time>${esc(x.t)} UTC</time><div><b>${esc(x.action)}</b><span>${esc(x.detail)}</span></div></li>`).join('') + '</ul>' : '<p class="muted" style="font-size:.9rem">Nothing yet. Train a pipeline or run a comparison and it will appear here.</p>');
  function modelInfo() {
    const t = RES.test; return `<div class="chip-list" style="margin-bottom:14px"><span class="tag teal">${esc(RES.cfg.model)}</span><span class="tag">${RES.cols.length} features</span><span class="tag">tuning: ${esc(RES.cfg.tuning)}</span><span class="tag">cutoff ${RES.cutoff.toFixed(1)} R⊕</span></div>
    <table class="dtable"><tr><td>CV F1 (train)</td><td class="n">${f.d3(RES.cv_f1)}</td></tr><tr><td>Test F1</td><td class="n">${f.d3(t.F1)}</td></tr><tr><td>Test ROC-AUC</td><td class="n">${f.d3(t['ROC-AUC'])}</td></tr><tr><td>Test PR-AUC</td><td class="n">${f.d3(t['PR-AUC'])}</td></tr><tr><td>Test accuracy</td><td class="n">${f.d3(t.Accuracy)}</td></tr></table>
    <a class="btn btn-ghost btn-sm" style="margin-top:14px" href="#train" data-no-transition>Open full results</a>`;
  }

  /* ===== Explorer ===== */
  async function vExplore(my) {
    const g = gate(); if (g) return g;
    EX = EX || { x: 'pl_orbper', y: 'st_teff', methods: null, y0: null, y1: null, logx: true, logy: false };
    const d = await exFetch(); if (my !== tok) return;
    EX.y0 = EX.y0 ?? d.year_min; EX.y1 = EX.y1 ?? d.year_max;
    const opts = (sel) => d.numeric.map((n) => `<option value="${n.col}" ${n.col === sel ? 'selected' : ''}>${esc(n.label)}</option>`).join('');
    view.innerHTML = `<div class="card dcard"><div class="dgrid c4" style="align-items:end"><div class="ctl"><label for="exX">X axis</label><select class="input" id="exX">${opts(EX.x)}</select></div><div class="ctl"><label for="exY">Y axis</label><select class="input" id="exY">${opts(EX.y)}</select></div>
      <div class="ctl"><label>Scale</label><div class="chk-list"><label><input type="checkbox" id="exLx" ${EX.logx ? 'checked' : ''}> Log X</label><label><input type="checkbox" id="exLy" ${EX.logy ? 'checked' : ''}> Log Y</label></div></div>
      <div class="ctl"><label>Discovery year <b id="exYrV">${EX.y0}–${EX.y1}</b></label><div class="two-sl"><input type="range" id="exY0" min="${d.year_min}" max="${d.year_max}" value="${EX.y0}" aria-label="From year"><input type="range" id="exY1" min="${d.year_min}" max="${d.year_max}" value="${EX.y1}" aria-label="To year"></div></div></div>
      <div class="ctl" style="margin-top:6px"><label>Discovery methods</label><div class="chk-list" id="exM">${d.methods.map((m) => `<label><input type="checkbox" value="${esc(m)}" ${!EX.methods || EX.methods.includes(m) ? 'checked' : ''}> ${esc(m)}</label>`).join('')}</div></div></div>
    <div class="card dcard" style="margin-top:18px"><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:baseline"><div><h3>Each dot is a planet</h3><p class="sub" id="exInfo"></p></div><div class="legend" style="margin:0"><span><i style="background:${C.C.rocky}"></i>rocky</span><span><i style="background:${C.C.other}"></i>not rocky</span></div></div><div id="exPlot"></div><p class="muted" style="font-size:.84rem;margin:8px 0 0">Look for regions where one colour dominates: that is what a model can learn. Hover a dot for details.</p></div>
    <div class="card dcard" style="margin-top:18px"><h3>Rocky share by discovery method (selection bias)</h3><p class="sub">Computed on the planets currently shown. A model could cheat by learning the method instead of the physics.</p><div id="exShare"></div><div class="row-btns" style="margin-top:14px"><a class="btn btn-ghost btn-sm" href="/api/download/dataset.csv?cutoff=${S.cutoff}" data-no-transition download>Download prepared dataset (CSV)</a></div></div>`;
    exDraw(d);
    const upd = debounce(async () => { const dd = await exFetch(); exDraw(dd); }, 250);
    view.onchange = view.oninput = (e) => { const t = e.target; if (!t.closest || !t.closest('#view')) return;
      if (t.id === 'exX') EX.x = t.value; else if (t.id === 'exY') EX.y = t.value; else if (t.id === 'exLx') EX.logx = t.checked; else if (t.id === 'exLy') EX.logy = t.checked;
      else if (t.id === 'exY0' || t.id === 'exY1') { EX.y0 = Math.min(+$('#exY0').value, +$('#exY1').value); EX.y1 = Math.max(+$('#exY0').value, +$('#exY1').value); $('#exYrV').textContent = EX.y0 + '–' + EX.y1; }
      else if (t.closest('#exM')) { EX.methods = $$('#exM input:checked').map((i) => i.value); } else return; upd(); };
  }
  const exFetch = () => api('/api/explore?' + new URLSearchParams({ x: EX.x, y: EX.y, cutoff: S.cutoff, logx: EX.logx ? 1 : 0, logy: EX.logy ? 1 : 0, ...(EX.methods ? { methods: EX.methods.join('|') || '__none__' } : {}), ...(EX.y0 ? { y0: EX.y0, y1: EX.y1 } : {}) }));
  function exDraw(d) {
    const p = $('#exPlot'); if (!p) return; $('#exInfo').textContent = f.n(d.total) + ' planets match' + (d.shown < d.total ? ' (showing a random ' + f.n(d.shown) + ')' : '') + (d.spearman != null ? ' · Spearman ρ = ' + d.spearman.toFixed(2) : '');
    C.scatter(p, { points: d.points, xl: d.xl, yl: d.yl, logx: EX.logx, logy: EX.logy, height: 460 });
    C.bar('#exShare', { horizontal: true, rowH: 30, max: 1, data: d.share.sort((a, b) => b.count - a.count).map((s) => ({ label: s.method, value: s.share, text: f.pct(s.share) + ' · n=' + f.n(s.count), color: C.C.rocky, tip: f.pct1(s.share) + ' rocky of ' + f.n(s.count) })), fmt: (v) => f.pct(v) });
  }
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  /* ===== Train ===== */
  const GROUP_HINT = { Orbit: 'period, distance, eccentricity, insolation', Star: 'temperature, size, mass, metals, gravity, class', System: 'stars and planets in the system', 'Detection (bias) features': 'method, facility, year, brightness, distance' };
  function settingsHtml() {
    const m = S.model, p = S.p[m], slider = (k, lab, min, max, step, val, fmt) => `<div class="ctl"><label for="s_${k}">${lab}<b>${fmt ? fmt(val) : val}</b></label><input type="range" id="s_${k}" data-s="${k}" min="${min}" max="${max}" step="${step}" value="${val}"></div>`;
    const sel = (k, lab, opts, val) => `<div class="ctl"><label for="s_${k}">${lab}</label><select class="input" id="s_${k}" data-s="${k}">${opts.map((o) => `<option ${o === val ? 'selected' : ''}>${o}</option>`).join('')}</select></div>`;
    let pm = ''; if (m === 'Logistic Regression') pm = `<div class="ctl"><label for="p_C">C (regularization strength)<b>${p.C}</b></label><input type="range" id="p_C" data-p="C" data-idx="1" min="0" max="4" step="1" value="${[0.01, 0.1, 1, 10, 100].indexOf(p.C)}"></div>`;
    else if (m === 'Random Forest') pm = slider('n_estimators_', 'Trees', 50, 600, 50, p.n_estimators).replace('data-s="n_estimators_"', 'data-p="n_estimators"') + slider('md', 'Max depth (0 = unlimited)', 0, 30, 1, p.max_depth).replace('data-s="md"', 'data-p="max_depth"') + slider('msl', 'Min samples per leaf', 1, 20, 1, p.min_samples_leaf).replace('data-s="msl"', 'data-p="min_samples_leaf"');
    else pm = `<div class="ctl"><label for="p_lr">Learning rate<b>${p.learning_rate}</b></label><input type="range" id="p_lr" data-p="learning_rate" data-idx="2" min="0" max="4" step="1" value="${[0.03, 0.05, 0.1, 0.2, 0.3].indexOf(p.learning_rate)}"></div>` + slider('hmd', 'Max depth (0 = unlimited)', 0, 12, 1, p.max_depth).replace('data-s="hmd"', 'data-p="max_depth"') + slider('hml', 'Max leaves', 8, 128, 1, p.max_leaf_nodes).replace('data-s="hml"', 'data-p="max_leaf_nodes"');
    return `<h4>Data</h4>${slider('test_size', 'Test set size', 0.1, 0.4, 0.05, S.test_size, (v) => Math.round(v * 100) + '%')}<div class="ctl"><label for="s_seed">Random seed</label><input class="input" type="number" id="s_seed" data-s="seed" min="0" max="9999" value="${S.seed}"></div>
    <h4>Preprocessing</h4>${sel('imputer', 'Fill missing numbers with', ST.imputers, S.imputer)}${sel('scaler', 'Scale numbers with', ST.scalers, S.scaler)}
    <div class="ctl"><label>Feature groups</label><div class="checks">${Object.keys(ST.groups).map((g) => `<label class="check"><input type="checkbox" data-group="${esc(g)}" ${S.groups.includes(g) ? 'checked' : ''}><span>${esc(g)}<small>${GROUP_HINT[g] || ''}</small></span></label>`).join('')}</div></div>
    <h4>Model</h4>${sel('model', 'Classifier', ST.models, m)}<label class="check" style="margin-bottom:14px"><input type="checkbox" data-s="balanced" ${S.balanced ? 'checked' : ''}><span>Balance class weights<small>Counteracts rocky / not-rocky imbalance</small></span></label>${pm}
    <h4>Tuning &amp; validation</h4><div class="ctl"><label>Hyper-parameter search</label><div class="radio-row">${ST.tunings.map((t) => `<label class="check"><input type="radio" name="tuning" data-s="tuning" value="${t}" ${S.tuning === t ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div></div>
    ${slider('folds', 'Cross-validation folds', 3, 10, 1, S.folds)}${S.tuning === 'RandomizedSearchCV' ? slider('n_iter', 'Random search iterations', 3, 40, 1, S.n_iter) : ''}`;
  }
  async function vTrain(my) {
    const g = gate(); if (g) return g;
    const h = await api('/api/history').catch(() => null); if (my !== tok) return; if (h && h.last && !RES) { RES = h.last; } if (h) HIST = h.history;
    view.innerHTML = `<div class="train-grid"><div class="card dcard settings" id="settings">${settingsHtml()}<div class="sticky-actions"><button class="btn btn-primary btn-block" data-act="train" id="trainBtn">Train pipeline</button><p class="muted" style="font-size:.74rem;margin:8px 0 0;text-align:center">The test set is locked away before anything is fitted.</p></div></div><div id="results"></div></div>`;
    if (RES) resultsHtml(); else $('#results').innerHTML = '<div class="card dcard empty"><div class="planet-ph floaty"><img src="/static/img/planets/gasExo.webp" width="550" height="560" alt="" decoding="async"></div><h3>Ready when you are</h3><p>Choose your settings on the left, then press <b>Train pipeline</b>. Everything shown after that is computed by the real scikit-learn pipeline on held-out planets.</p></div>';
   
  }
  const problem = () => { if (!S.groups.length) return 'Pick at least one feature group.'; return null; };
  async function train() {
    const pr = problem(); if (pr) return toast(pr, 'bad'); const btn = $('#trainBtn'); btn.classList.add('loading'); btn.disabled = true; btn.textContent = 'Training…';
    const steps = ['Split data', 'Build pipeline', S.tuning === 'Off' ? 'Cross-validate' : S.tuning + ' search', 'Fit on training planets', 'Score held-out test set']; let i = 0, t0 = Date.now();
    $('#results').innerHTML = `<div class="card dcard busy"><div class="scan"><img src="/static/img/planets/rockyExo.webp" width="550" height="560" alt="" decoding="async"></div><h3>Training <span id="bTime">0s</span></h3><div class="bsteps">${steps.map((s, k) => `<span class="bstep ${k === 0 ? 'on' : ''}">${s}</span>`).join('')}</div><p class="muted" style="font-size:.88rem;margin:0">Tuning can take a minute. This is the real pipeline running on the server.</p></div>`;
    const iv = setInterval(() => { i = (i + 1) % steps.length; $$('.bstep').forEach((b, k) => b.classList.toggle('on', k === i)); }, 1300), tv = setInterval(() => { const e = $('#bTime'); if (e) e.textContent = Math.round((Date.now() - t0) / 1000) + 's'; }, 500);
    try { RES = await api('/api/train', { body: payload() }); ABL = null; clearInterval(iv); clearInterval(tv); toast('Pipeline trained in ' + RES.elapsed.toFixed(1) + 's', 'ok'); resultsHtml(); }
    catch (e) { clearInterval(iv); clearInterval(tv); $('#results').innerHTML = '<div class="banner bad">' + ic('alert') + '<div><h3>Training failed</h3><p>' + esc(e.message) + '</p></div></div>'; toast(e.message, 'bad'); }
    finally { const b = $('#trainBtn'); if (b) { b.classList.remove('loading'); b.disabled = false; b.textContent = 'Train pipeline'; } paintStatus(); }
  }
  function auditHtml(r) {
    if (!r.split) return '';
    const sp = r.split, se = r.search, bl = r.baseline, pc = (v) => (v * 100).toFixed(1) + '%';
    const grid = se.grid && Object.keys(se.grid).length ? Object.entries(se.grid).map(([k, v]) => `<code>model__${esc(k.replace('model__', ''))}</code> = [${v.map(esc).join(', ')}]`).join('<br>') : 'no search (fixed settings)';
    return `<div class="card dcard" style="margin-top:18px"><h3>How this result was produced</h3><p class="sub">The exact split, search and baseline behind the scores above, taken from the real run.</p>
      <div class="scroll-y"><table class="dtable">
      <tr><td>Target</td><td>is_rocky = radius &lt; ${r.cutoff.toFixed(1)} R⊕ (classification, 2 classes)</td></tr>
      <tr><td>Split (done first)</td><td>test_size ${sp.test_size}, random_state ${sp.random_state}, stratified · ${f.n(sp.n_train)} train / ${f.n(sp.n_test)} test</td></tr>
      <tr><td>Rocky share</td><td>train ${pc(sp.train_share)} (${f.n(sp.train_rocky)}) · test ${pc(sp.test_share)} (${f.n(sp.test_rocky)})</td></tr>
      <tr><td>Baseline (always “${esc(bl.predicts)}”)</td><td>accuracy ${f.d3(bl.accuracy)} · F1 ${f.d3(bl.f1)} on the test set</td></tr>
      <tr><td>Search</td><td>${esc(se.method)} · scoring = ${esc(se.scoring)} · ${esc(se.cv)}</td></tr>
      <tr><td>Search space</td><td>${grid}</td></tr>
      <tr><td>Model fits</td><td>${se.candidates} candidate${se.candidates === 1 ? '' : 's'} × ${se.folds} folds = <b>${se.cv_fits}</b> cross-validation fits, plus ${se.final_fit} final fit on all training planets = <b>${se.total_fits}</b></td></tr>
      </table></div></div>`;
  }
  function resultsHtml() {
    const r = RES, t = r.test, box = $('#results'); if (!box) return;
    const big = (k, v, s) => `<div class="card kpi"><span>${k}</span><b>${f.d3(v)}</b><small>${s}</small></div>`;
    box.innerHTML = `<div class="dgrid c5">${big('CV F1 (train)', r.cv_f1, 'training planets only')}${big('Test F1', t.F1, `${f.n(r.n_test)} held-out planets`)}${big('Test ROC-AUC', t['ROC-AUC'], '0.5 = chance')}${big('Test PR-AUC', t['PR-AUC'], 'chance ≈ ' + (r.n_test_rocky / r.n_test).toFixed(2))}${big('Test accuracy', t.Accuracy, 'at 0.5 threshold')}</div>
    <div class="callout" style="margin-top:14px"><b>${esc(r.cfg.model)}</b> on <b>${r.cols.length}</b> features · cutoff <b>${r.cutoff.toFixed(1)} R⊕</b> · ${f.n(r.n_train)} train / ${f.n(r.n_test)} test planets · trained in ${r.elapsed.toFixed(1)}s. CV F1 comes from training planets only; test scores come from planets the model never saw — if they are close, the model generalizes.${r.best ? '<div class="chip-list" style="margin-top:10px">' + Object.entries(r.best).map(([k, v]) => `<span class="tag teal">${esc(k)} = ${esc(String(v))}</span>`).join('') + '</div>' : ''}</div>
    ${auditHtml(r)}
    <div class="dgrid c-21" style="margin-top:18px"><div class="card dcard"><h3>Confusion matrix</h3><p class="sub">at threshold <b id="thrV">0.50</b> · F1 <b id="thrF1">${f.d3(r.conf.metrics.F1)}</b></p><div id="cm"></div>
      <div class="ctl" style="margin-top:18px"><label for="thr">Decision threshold<b id="thrB">0.50</b></label><input type="range" id="thr" min="0.05" max="0.95" step="0.05" value="0.5"></div><div class="chip-list" id="thrMetrics"></div><p class="muted" style="font-size:.8rem;margin:10px 0 0">Raise the threshold to be pickier about calling a planet rocky; lower it to catch more rocky planets.</p></div>
      <div class="card dcard"><h3>ROC curve</h3><p class="sub">AUC ${f.d3(t['ROC-AUC'])} · dashed line = random guessing</p><div id="roc"></div></div></div>
    <div class="dgrid c2" style="margin-top:18px"><div class="card dcard"><h3>Precision–recall</h3><p class="sub">Average precision ${f.d3(t['PR-AUC'])} · dashed line = share of rocky planets in the test set</p><div id="prc"></div></div><div class="card dcard"><h3>Prediction confidence</h3><p class="sub">Distribution of predicted rocky-probability on the test set, split by the true class.</p><div id="hist"></div></div></div>
    <div class="card dcard" style="margin-top:18px"><h3>Sample test-set predictions</h3><p class="sub">A random selection of held-out planets: the model's probability next to the truth.</p><div class="scroll-y"><table class="dtable"><tr>${sampleCols().map((c) => `<th>${esc(c.l)}</th>`).join('')}<th>Actual</th><th class="n">P(rocky)</th><th>Verdict</th></tr>${r.samples.map((s) => `<tr>${sampleCols().map((c) => `<td>${s.features[c.k] == null ? '—' : typeof s.features[c.k] === 'number' ? f.si(s.features[c.k]) : esc(s.features[c.k])}</td>`).join('')}<td>${s.actual ? 'rocky' : 'not rocky'}</td><td class="n">${f.pct(s.proba)}</td><td>${(s.proba >= 0.5) === !!s.actual ? '<span class="tag teal">correct</span>' : '<span class="tag amber">missed</span>'}</td></tr>`).join('')}</table></div></div>
    <div class="row-btns" style="margin-top:18px"><button class="btn btn-ghost" data-act="saveRun">Save this run to history</button><a class="btn btn-ghost" href="/api/download/pipeline?sid=${UI.sid}" data-no-transition download>Download trained pipeline (.joblib)</a><a class="btn btn-ghost" href="#explain" data-no-transition>Explain this model →</a></div>`;
    C.confusion('#cm', r.conf.matrix); thrMetrics(r.conf);
    C.line('#roc', { series: [{ name: 'Model', x: r.roc.fpr, y: r.roc.tpr, color: C.C.rocky }], diag: true, xMin: 0, xMax: 1, yMin: 0, yMax: 1, xLabel: 'false positive rate', yLabel: 'true positive rate', fx: f.d2, fy: f.d2, height: 300 });
    C.line('#prc', { series: [{ name: 'Model', x: r.pr.recall, y: r.pr.precision, color: C.C.other }], baseline: r.n_test_rocky / r.n_test, baselineLabel: 'chance', xMin: 0, xMax: 1, yMin: 0, yMax: 1, xLabel: 'recall', yLabel: 'precision', fx: f.d2, fy: f.d2, height: 300 });
    C.grouped('#hist', { cats: r.hist.rocky.map((_, i) => r.hist.bins[i].toFixed(2)), stacked: true, series: [{ name: 'Truly rocky', color: C.C.rocky, values: r.hist.rocky }, { name: 'Truly not rocky', color: C.C.other, values: r.hist.other }], height: 280 });
    const upd = debounce(async () => { const thr = +$('#thr').value; try { const c = await api('/api/threshold?thr=' + thr); C.confusion('#cm', c.matrix); thrMetrics(c); $('#thrV').textContent = thr.toFixed(2); $('#thrB').textContent = thr.toFixed(2); $('#thrF1').textContent = f.d3(c.metrics.F1); } catch (e) { toast(e.message, 'bad'); } }, 120);
    $('#thr').addEventListener('input', () => { $('#thrB').textContent = (+$('#thr').value).toFixed(2); upd(); }); fillRanges(box);
  }
  const sampleCols = () => [{ k: 'pl_orbper', l: 'Period (d)' }, { k: 'st_teff', l: 'Star T (K)' }, { k: 'st_class', l: 'Class' }, { k: 'discoverymethod', l: 'Method' }].filter((c) => RES.samples.some((s) => c.k in s.features));
  function thrMetrics(c) { const m = c.metrics; $('#thrMetrics').innerHTML = ['Precision', 'Recall', 'Specificity', 'F1', 'Accuracy'].map((k) => `<span class="tag ${k === 'F1' ? 'teal' : ''}">${k} ${f.d3(m[k])}</span>`).join(''); }

  /* ===== Compare ===== */
  async function vCompare(my) {
    const g = gate(); if (g) return g;
    view.innerHTML = `<div class="card dcard"><h3>Compare all models</h3><p class="sub">Runs a dummy baseline and all three models with ${S.folds}-fold cross-validation on the training planets, using your current preprocessing, feature groups (${(S.groups || []).length}) and cutoff (${S.cutoff.toFixed(1)} R⊕). Change settings in <a href="#train" data-no-transition>Train Pipeline</a>.</p><button class="btn btn-primary" data-act="compare" id="cmpBtn">Compare all models</button></div><div id="cmpOut" style="margin-top:18px"></div>`;
    if (CMP) cmpDraw();
  }
  async function compare() {
    const pr = problem(); if (pr) return toast(pr, 'bad'); const b = $('#cmpBtn'); b.classList.add('loading'); b.disabled = true; $('#cmpOut').innerHTML = '<div class="card dcard busy"><div class="scan"><img src="/static/img/planets/gasExo.webp" width="550" height="560" alt="" decoding="async"></div><h3>Cross-validating four models…</h3><p class="muted" style="margin:0">Dummy · Logistic Regression · Random Forest · HistGradientBoosting</p></div>';
    try { CMP = await api('/api/compare', { body: payload() }); cmpDraw(); toast('Comparison finished in ' + CMP.elapsed.toFixed(1) + 's', 'ok'); } catch (e) { $('#cmpOut').innerHTML = '<div class="banner bad">' + ic('alert') + '<div><h3>Comparison failed</h3><p>' + esc(e.message) + '</p></div></div>'; toast(e.message, 'bad'); }
    finally { b.classList.remove('loading'); b.disabled = false; }
  }
  function cmpDraw() {
    const rows = CMP.rows, best = rows.reduce((a, b) => (b['ROC-AUC'] > a['ROC-AUC'] ? b : a)); $('#cmpOut').innerHTML = `<div class="card dcard"><h3>Cross-validated scores</h3><p class="sub">${CMP.folds}-fold CV · ${CMP.n_features} features · cutoff ${CMP.cutoff.toFixed(1)} R⊕ · best ROC-AUC highlighted.</p><table class="dtable"><tr><th>Model</th><th class="n">F1</th><th class="n">ROC-AUC</th><th class="n">PR-AUC</th></tr>${rows.map((r) => `<tr class="${r === best ? 'best' : ''}"><td>${esc(r.model)}</td><td class="n">${f.d3(r.F1)}</td><td class="n">${f.d3(r['ROC-AUC'])}</td><td class="n">${f.d3(r['PR-AUC'])}</td></tr>`).join('')}</table><div class="row-btns" style="margin-top:14px"><button class="btn btn-ghost btn-sm" data-act="cmpCsv">Download CSV</button></div></div>
    <div class="card dcard" style="margin-top:18px"><h3>Score comparison</h3><div id="cmpChart"></div><p class="muted" style="font-size:.84rem;margin:10px 0 0">The dummy model always guesses the majority class. Any real model must clearly beat it.</p></div>`;
    C.grouped('#cmpChart', { cats: rows.map((r) => r.model), series: ['F1', 'ROC-AUC', 'PR-AUC'].map((k, i) => ({ name: k, color: [C.C.rocky, C.C.other, C.C.amber][i], values: rows.map((r) => r[k]) })), fmt: f.d2, tipFmt: f.d3, max: 1, height: 300 });
  }

  /* ===== Explain ===== */
  async function vExplain(my) {
    const g = gate(); if (g) return g; if (!RES) { const h = await api('/api/history').catch(() => null); if (h && h.last) { RES = h.last; ABL = h.ablation; } } if (!RES) return needModel('Permutation importance and the bias ablation analyse your trained model.');
    view.innerHTML = `<div class="card dcard"><h3>Permutation importance</h3><p class="sub">Each feature is scrambled on the test planets. A big drop in PR-AUC means the model depends on it. Amber = detection (bias) features.</p><div class="ctl" style="max-width:360px"><label for="reps">Shuffles per feature<b id="repsV">8</b></label><input type="range" id="reps" min="3" max="20" step="1" value="8"></div><button class="btn btn-primary" data-act="importance" id="impBtn">Compute importance</button><div id="impOut" style="margin-top:20px"></div></div>
    <div class="card dcard" style="margin-top:18px"><h3>Bias ablation</h3><p class="sub">Retrain the same model with and without the detection features (method, facility, year, brightness, distance) and compare held-out scores.</p><button class="btn btn-primary" data-act="ablation" id="ablBtn">Run bias ablation</button><div id="ablOut" style="margin-top:20px"></div></div>`;
    $('#reps').addEventListener('input', () => { $('#repsV').textContent = $('#reps').value; }); if (ABL) ablDraw();
  }
  async function importance() {
    const b = $('#impBtn'); b.classList.add('loading'); b.disabled = true;
    try { const d = await api('/api/importance', { body: { reps: +$('#reps').value } }); $('#impOut').innerHTML = '<div id="impChart"></div><div class="legend" style="margin-top:8px"><span><i style="background:' + C.C.rocky + '"></i>physics feature</span><span><i style="background:' + C.C.amber + '"></i>detection (bias) feature</span></div>';
      C.barErr('#impChart', { rows: d.rows.map((r) => ({ label: r.feature, value: r.drop, err: r.std, color: r.bias ? C.C.amber : C.C.rocky, note: r.bias ? 'Detection feature' : '' })), xLabel: 'drop in PR-AUC when shuffled' }); }
    catch (e) { toast(e.message, 'bad'); $('#impOut').innerHTML = '<div class="banner bad">' + ic('alert') + '<div><h3>Could not compute importance</h3><p>' + esc(e.message) + '</p></div></div>'; } finally { b.classList.remove('loading'); b.disabled = false; }
  }
  async function ablation() {
    const b = $('#ablBtn'); b.classList.add('loading'); b.disabled = true;
    try { ABL = await api('/api/ablation', { method: 'POST', body: {} }); ablDraw(); } catch (e) { $('#ablOut').innerHTML = '<div class="callout amber">' + esc(e.message) + '</div>'; } finally { b.classList.remove('loading'); b.disabled = false; }
  }
  function ablDraw() {
    $('#ablOut').innerHTML = `<table class="dtable"><tr><th>Feature set</th><th class="n">Features</th><th class="n">F1</th><th class="n">ROC-AUC</th><th class="n">PR-AUC</th><th class="n">Accuracy</th></tr>${ABL.rows.map((r) => `<tr><td>${esc(r.set)}</td><td class="n">${r.n_features}</td><td class="n">${f.d3(r.F1)}</td><td class="n">${f.d3(r['ROC-AUC'])}</td><td class="n">${f.d3(r['PR-AUC'])}</td><td class="n">${f.d3(r.Accuracy)}</td></tr>`).join('')}</table><div id="ablChart" style="margin-top:16px"></div><div class="callout" style="margin-top:14px">${esc(ABL.message)}</div>`;
    C.grouped('#ablChart', { cats: ABL.rows.map((r) => r.set), series: ['F1', 'ROC-AUC', 'PR-AUC'].map((k, i) => ({ name: k, color: [C.C.rocky, C.C.other, C.C.amber][i], values: ABL.rows.map((r) => r[k]) })), fmt: f.d2, tipFmt: f.d3, max: 1, height: 260 });
  }

  /* ===== Predict ===== */
  async function vPredict(my) {
    const g = gate(); if (g) return g; if (!RES) { const h = await api('/api/history').catch(() => null); if (h && h.last) RES = h.last; } if (!RES) return needModel('The predictor uses the pipeline you trained. Describe a star and orbit and it will estimate whether the planet is rocky.');
    if (!OPTS) OPTS = await api('/api/feature-options'); if (my !== tok) return;
    const field = (c) => { const lab = ST.labels[c] || c;
      if (ST.categorical.includes(c)) return `<div class="ctl"><label for="f_${c}">${esc(lab)}</label><select class="input" id="f_${c}" data-col="${c}"><option value="">unknown</option>${(OPTS.options[c] || []).map((o) => `<option>${esc(o)}</option>`).join('')}</select></div>`;
      const med = OPTS.medians[c] ?? 0; return `<div class="ctl"><label for="f_${c}">${esc(lab)}</label><input class="input" type="number" step="any" id="f_${c}" data-col="${c}" value="${+med.toPrecision(5)}"><label class="unk"><input type="checkbox" data-unk="${c}"> unknown</label></div>`; };
    view.innerHTML = `<div class="card dcard"><h3>Describe a planet</h3><p class="sub">Inputs match the ${RES.cols.length} features your ${esc(RES.cfg.model)} pipeline was trained on. Fields marked unknown are filled in by the pipeline's imputer, exactly as during training. Defaults are catalog medians.</p>
      <div class="row-btns" style="margin-bottom:16px"><span class="muted" style="align-self:center;font-size:.85rem">Quick examples:</span>${Object.keys(ST.presets).map((n) => `<button class="btn btn-ghost btn-sm" data-act="preset" data-name="${esc(n)}">${esc(n)}</button>`).join('')}</div>
      <div class="pred-grid">${RES.cols.map(field).join('')}</div><div style="margin-top:20px"><button class="btn btn-primary" data-act="predict" id="predBtn">Predict</button></div></div><div id="predOut" style="margin-top:18px"></div>`;
  }
  function preset(name) { const p = ST.presets[name]; RES.cols.forEach((c) => { const el = $('#f_' + c); if (!el) return; const u = $('[data-unk="' + c + '"]'); if (c in p) { el.value = p[c]; if (u) u.checked = false; } else if (u) { u.checked = true; } else el.value = ''; }); toast('Loaded "' + name + '"', 'ok'); }
  async function predict() {
    const row = {}; RES.cols.forEach((c) => { const el = $('#f_' + c), u = $('[data-unk="' + c + '"]'); if (u && u.checked) row[c] = null; else if (el.tagName === 'SELECT') row[c] = el.value || null; else row[c] = el.value === '' ? null : parseFloat(el.value); });
    const b = $('#predBtn'); b.classList.add('loading'); b.disabled = true;
    try { const d = await api('/api/predict', { body: { row } }), pct = d.proba; $('#predOut').innerHTML = `<div class="card dcard result"><div class="pl floaty"><img src="/static/img/planets/${d.rocky ? 'rockyExo' : 'gasExo'}.webp" width="550" height="560" alt="" decoding="async"></div><div><span class="eyebrow">Model verdict</span><div class="big-pct grad-text">${(pct * 100).toFixed(0)}%</div><p style="margin:6px 0 0">probability that this planet is <b>rocky</b></p><div class="gauge"><i id="gp"></i></div><div class="gauge-l"><span>not rocky</span><span>rocky</span></div><div class="callout ${d.rocky ? '' : 'amber'}" style="margin-top:16px">The model says this planet is <b>${d.rocky ? 'rocky' : 'not rocky'}</b> (${(pct * 100).toFixed(0)}% rocky, ${((1 - pct) * 100).toFixed(0)}% not rocky). This is a statistical estimate from star and orbit data, not a measurement of the planet.</div></div></div>`;
      requestAnimationFrame(() => requestAnimationFrame(() => { const g = $('#gp'); if (g) g.style.left = pct * 100 + '%'; })); $('#predOut').scrollIntoView({ behavior: UI.reduce() ? 'auto' : 'smooth', block: 'nearest' }); }
    catch (e) { toast(e.message, 'bad'); } finally { b.classList.remove('loading'); b.disabled = false; }
  }

  /* ===== History ===== */
  async function vHistory(my) {
    const h = await api('/api/history'); if (my !== tok) return; HIST = h.history; LOG = h.log; if (h.last && !RES) RES = h.last;
    view.innerHTML = `<div class="card dcard"><h3>Saved runs</h3><p class="sub">Held-out test scores of each run you saved in this session.</p>${HIST.length ? `<div class="scroll-y"><table class="dtable"><tr>${Object.keys(HIST[0]).map((k) => `<th>${esc(k)}</th>`).join('')}</tr>${HIST.map((r) => `<tr>${Object.values(r).map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</table></div><div class="row-btns" style="margin-top:14px"><a class="btn btn-ghost btn-sm" href="/api/history.csv?sid=${UI.sid}" data-no-transition download>Download history (CSV)</a><button class="btn btn-ghost btn-sm" data-act="clearHist">Clear history</button></div>` : '<p class="muted">No saved runs yet. Train a pipeline and press <b>Save this run to history</b>.</p>'}</div>
    <div class="dgrid c2" style="margin-top:18px"><div class="card dcard"><h3>Session activity</h3><p class="sub">Everything you did in this session (kept in server memory only).</p>${logHtml(LOG)}</div>
    <div class="card dcard"><h3>Exports</h3><p class="sub">Download your artifacts.</p><div class="row-btns" style="flex-direction:column;align-items:stretch"><a class="btn btn-ghost ${RES ? '' : 'disabled'}" href="/api/download/pipeline?sid=${UI.sid}" data-no-transition download>Trained pipeline (.joblib)</a><a class="btn btn-ghost ${ST.state === 'ready' ? '' : 'disabled'}" href="/api/download/dataset.csv?cutoff=${S.cutoff}" data-no-transition download>Prepared dataset (CSV, cutoff ${S.cutoff.toFixed(1)})</a><button class="btn btn-ghost ${CMP ? '' : 'disabled'}" data-act="cmpCsv">Model comparison (CSV)</button></div>${RES ? '' : '<p class="muted" style="font-size:.82rem;margin-top:12px">Train a pipeline to enable the .joblib download.</p>'}</div></div>`;
  }

  /* ===== System ===== */
  async function vSystem() {
    const h = await api('/api/history').catch(() => null);
    view.innerHTML = `<div class="dgrid c2"><div class="card dcard"><h3>Server</h3><p class="sub">From <code>/api/status</code></p><table class="dtable"><tr><td>Data state</td><td class="n">${esc(ST.state)}</td></tr><tr><td>Data file</td><td class="n">${esc(ST.source || '—')}</td></tr><tr><td>Rows in raw table</td><td class="n">${ST.rows_raw != null ? f.n(ST.rows_raw) : '—'}</td></tr><tr><td>Rows with a radius</td><td class="n">${ST.rows_with_radius != null ? f.n(ST.rows_with_radius) : '—'}</td></tr>${Object.entries(ST.versions || {}).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="n">${esc(v)}</td></tr>`).join('')}<tr><td>Trained pipeline in session</td><td class="n">${h && h.has_model ? 'yes' : 'no'}</td></tr></table>${ST.error ? `<p class="callout amber" style="margin-top:12px;font-size:.84rem">${esc(ST.error)}</p>` : ''}<div class="row-btns" style="margin-top:14px"><button class="btn btn-ghost btn-sm" data-act="reload">Reload NASA data</button><button class="btn btn-ghost btn-sm" data-act="health">Run health check</button></div><p class="muted" id="healthOut" style="font-size:.84rem;margin:10px 0 0"></p></div>
    <div class="card dcard"><h3>Browser</h3><p class="sub">What this page can use.</p><table class="dtable"><tr><td>Reduced motion</td><td class="n">${UI.reduce() ? 'on (animations minimised)' : 'off'}</td></tr><tr><td>Pixel ratio</td><td class="n">${devicePixelRatio}</td></tr><tr><td>Viewport</td><td class="n">${innerWidth} × ${innerHeight}</td></tr></table></div></div>
    <div class="card dcard" style="margin-top:18px"><h3>Current pipeline configuration</h3><p class="sub">Exactly what would be sent to <code>POST /api/train</code>. Saved in this browser (local storage key <code>exo_cfg</code>).</p><pre class="json">${esc(JSON.stringify(payload(), null, 2))}</pre><div class="row-btns" style="margin-top:14px"><button class="btn btn-ghost btn-sm" data-act="resetCfg">Reset to defaults</button></div></div>`;
  }

  /* ---------- events ---------- */
  view.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return; const a = b.dataset.act;
    if (a === 'train') train(); else if (a === 'compare') compare(); else if (a === 'importance') importance(); else if (a === 'ablation') ablation(); else if (a === 'predict') predict(); else if (a === 'preset') preset(b.dataset.name);
    else if (a === 'reload') { try { await api('/api/reload', { method: 'POST', body: {} }); } catch (er) { /* shown below */ } await refreshStatus(); route(); }
    else if (a === 'saveRun') { try { const d = await api('/api/history/save', { body: {} }); HIST = d.history; toast('Run saved to history (' + HIST.length + ' total)', 'ok'); } catch (er) { toast(er.message, 'bad'); } }
    else if (a === 'clearHist') { await api('/api/history/clear', { body: {} }); toast('History cleared', 'ok'); route(); }
    else if (a === 'cmpCsv') dl('model_comparison.csv', CMP ? CMP.rows : []);
    else if (a === 'resetCfg') { S = clone(DEF); S.groups = Object.keys(ST.groups); save(); syncCut(); toast('Settings reset', 'ok'); route(); }
    else if (a === 'health') { const t0 = performance.now(); try { const d = await fetch('/healthz').then((r) => r.json()); $('#healthOut').textContent = 'Server OK · data ' + d.data + ' · ' + Math.round(performance.now() - t0) + ' ms round trip.'; } catch (er) { $('#healthOut').textContent = 'Health check failed: ' + er.message; } }
  });
  view.addEventListener('input', (e) => { const t = e.target; if (!$('#settings') || !t.closest('#settings')) return;
    if (t.dataset.s) { const k = t.dataset.s; let v = t.type === 'checkbox' ? t.checked : t.type === 'range' || t.type === 'number' ? parseFloat(t.value) : t.value; if (k === 'seed') v = Math.max(0, Math.min(9999, parseInt(t.value || 0, 10))); S[k] = v; save(); if (t.type === 'range') { const b = t.closest('.ctl').querySelector('label b'); if (b) b.textContent = k === 'test_size' ? Math.round(v * 100) + '%' : v; } if (['model', 'tuning', 'imputer', 'scaler'].includes(k) && t.type !== 'range') { if (k === 'model' || k === 'tuning') $('#settings').innerHTML = settingsHtml() + '<div class="sticky-actions"><button class="btn btn-primary btn-block" data-act="train" id="trainBtn">Train pipeline</button></div>', fillRanges($('#settings')); } }
    else if (t.dataset.p) { const k = t.dataset.p, p = S.p[S.model]; let v = parseFloat(t.value); if (t.dataset.idx) { const L = { 1: [0.01, 0.1, 1, 10, 100], 2: [0.03, 0.05, 0.1, 0.2, 0.3] }[t.dataset.idx]; v = L[v]; } p[k] = v; save(); const b = t.closest('.ctl').querySelector('label b'); if (b) b.textContent = v; }
    else if (t.dataset.group) { const g = t.dataset.group; S.groups = t.checked ? Array.from(new Set([...S.groups, g])) : S.groups.filter((x) => x !== g); save(); } });
  view.addEventListener('change', (e) => { const t = e.target; if (t.dataset && t.dataset.s && (t.tagName === 'SELECT' || t.type === 'radio')) { view.dispatchEvent(new Event('input')); const ev = { target: t }; view.dispatchEvent(Object.assign(new Event('input', { bubbles: true }), {})); } });
  // radio/select inputs also fire 'input' natively, so the handler above already ran; the 'change' hook is only a safety net.

  const gc = $('#gCut');
  const syncCut = () => { gc.value = S.cutoff; $('#gCutV').textContent = S.cutoff.toFixed(1) + ' R⊕'; fillRanges(gc.parentElement); };
  gc.addEventListener('input', () => { S.cutoff = parseFloat(gc.value); $('#gCutV').textContent = S.cutoff.toFixed(1) + ' R⊕'; save(); paintStatus(); clearTimeout(gc._t); gc._t = setTimeout(() => { if (['overview', 'explore'].includes((location.hash || '#overview').slice(1))) route(); }, 280); });
  syncCut();
  (async () => { await refreshStatus(); route(); })();
})();
