(function () {
  'use strict';
  const { $, $$ } = UI, reduce = UI.reduce(), f = Charts.f, esc = Charts.esc;

  /* Planet data: NASA Planetary Fact Sheet values (rounded). Radius/mass relative to Earth. */
  const P = [
    { id: 'mercury', name: 'Mercury', type: 'Terrestrial', a: 0.387, per: 87.97, r: 0.383, m: 0.0553, g: 3.70, tK: 440, tC: 167, rot: 1407.6, moons: '0', dia: 4879, dens: 5.43, atm: 'Almost none (a thin exosphere)', color: '#b9b3aa',
      desc: 'The smallest planet and the closest to the Sun. Its huge iron core and airless surface swing between extreme heat and cold.', fun: 'Mercury\'s surface temperature ranges from about −180 °C at night to 430 °C by day — yet it has water ice in permanently shadowed polar craters.' },
    { id: 'venus', name: 'Venus', type: 'Terrestrial', a: 0.723, per: 224.7, r: 0.949, m: 0.815, g: 8.87, tK: 737, tC: 464, rot: -5832.5, moons: '0', dia: 12104, dens: 5.24, atm: '96.5% CO₂, ~3.5% N₂; surface pressure ≈ 92 bar', color: '#f3d38f',
      desc: 'Earth\'s size-twin, wrapped in thick clouds. A runaway greenhouse effect makes it the hottest planet.', fun: 'A day on Venus (243 Earth days) is longer than its year (224.7 days), and it spins backwards compared with most planets.' },
    { id: 'earth', name: 'Earth', type: 'Terrestrial', a: 1.0, per: 365.25, r: 1.0, m: 1.0, g: 9.81, tK: 288, tC: 15, rot: 23.93, moons: '1', dia: 12742, dens: 5.51, atm: '78% N₂, 21% O₂, ~0.9% argon', color: '#2a7fc4',
      desc: 'The only world known to host life, with liquid-water oceans, a protective magnetic field and a nitrogen–oxygen atmosphere.', fun: 'Light from the Sun takes about 8 minutes 20 seconds to reach Earth.' },
    { id: 'mars', name: 'Mars', type: 'Terrestrial', a: 1.524, per: 687.0, r: 0.532, m: 0.107, g: 3.71, tK: 210, tC: -65, rot: 24.62, moons: '2', dia: 6779, dens: 3.93, atm: '95% CO₂, thin (≈0.6% of Earth\'s pressure)', color: '#b5532e',
      desc: 'A cold desert world with the tallest volcano and deepest canyon in the Solar System, and ancient river valleys.', fun: 'Olympus Mons on Mars is about 22 km high — roughly 2.5 times the height of Mount Everest.' },
    { id: 'jupiter', name: 'Jupiter', type: 'Gas giant', a: 5.203, per: 4332.6, r: 11.21, m: 317.8, g: 24.79, tK: 165, tC: -110, rot: 9.93, moons: '95+', dia: 139820, dens: 1.33, atm: '~90% H₂, ~10% He', color: '#c98a5a',
      desc: 'The largest planet, a banded giant of hydrogen and helium with a centuries-old storm, the Great Red Spot.', fun: 'Jupiter has more than twice the mass of all the other planets combined.' },
    { id: 'saturn', name: 'Saturn', type: 'Gas giant', a: 9.537, per: 10759, r: 9.45, m: 95.16, g: 10.44, tK: 134, tC: -140, rot: 10.66, moons: '270+', dia: 116460, dens: 0.69, atm: '~96% H₂, ~3% He', color: '#e6cf9a',
      desc: 'Famous for its spectacular ring system made of countless ice and rock particles.', fun: 'Saturn\'s average density (0.69 g/cm³) is lower than water\'s — in a big enough bathtub it would float.' },
    { id: 'uranus', name: 'Uranus', type: 'Ice giant', a: 19.19, per: 30687, r: 4.01, m: 14.54, g: 8.69, tK: 76, tC: -195, rot: -17.24, moons: '28+', dia: 50724, dens: 1.27, atm: '~83% H₂, ~15% He, ~2% CH₄', color: '#7fdde4',
      desc: 'A pale cyan ice giant whose methane-rich atmosphere absorbs red light.', fun: 'Uranus is tipped on its side: its axis is tilted about 98°, so each pole gets 42 years of sunlight, then 42 years of darkness.' },
    { id: 'neptune', name: 'Neptune', type: 'Ice giant', a: 30.07, per: 60190, r: 3.88, m: 17.15, g: 11.15, tK: 72, tC: -200, rot: 16.11, moons: '16', dia: 49244, dens: 1.64, atm: '~80% H₂, ~19% He, ~1.5% CH₄', color: '#5c8cff',
      desc: 'The most distant planet: a deep-blue world with the fastest winds in the Solar System.', fun: 'Winds on Neptune reach roughly 2,100 km/h, faster than the speed of sound on Earth.' }
  ];
  const byId = Object.fromEntries(P.map((p) => [p.id, p]));
  const fmtNum = (v) => (Math.abs(v) >= 1000 ? v.toLocaleString(undefined, { maximumFractionDigits: 0 }) : +v.toPrecision(4) + '');
  const rotTxt = (h) => { const a = Math.abs(h), s = a >= 48 ? (a / 24).toFixed(1) + ' days' : a.toFixed(2) + ' h'; return (h < 0 ? 'retrograde · ' : '') + s; };

  /* ---------- orrery ---------- */
  const cv = $('#orrery'); let sel = 'earth';
  if (cv) {
    const ctx = cv.getContext('2d'); let W, H, dpr, playing = !reduce, days = 0, last = performance.now(), hover = null, vis = true; const phase0 = P.map((_, i) => i * 1.9 + 0.7), TILT = 0.42;
    const speedVal = () => Math.pow(10, parseFloat($('#orrSpeed').value)); // days per second
    function size() { const r = cv.getBoundingClientRect(); dpr = Math.min(devicePixelRatio || 1, 2); W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
    const rad = (a) => { const rmin = 46, rmax = Math.min(W / 2 - 30, (H / 2 - 24) / TILT); return rmin + (Math.log(a / 0.387) / Math.log(30.07 / 0.387)) * (rmax - rmin); };
    const pos = (p, i) => { const ph = phase0[i] + (2 * Math.PI * days) / p.per, R = rad(p.a); return [W / 2 + Math.cos(ph) * R, H / 2 + Math.sin(ph) * R * TILT]; };
    function draw() {
      ctx.clearRect(0, 0, W, H); const cx = W / 2, cy = H / 2;
      // sun
      let g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 60); g.addColorStop(0, 'rgba(255,230,160,1)'); g.addColorStop(0.25, 'rgba(217,164,65,.85)'); g.addColorStop(1, 'rgba(255,140,40,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, 60, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(cx, cy, 13, 0, 7); ctx.fill();
      P.forEach((p, i) => { const R = rad(p.a); ctx.strokeStyle = p.id === sel ? 'rgba(91,189,174,.55)' : 'rgba(180,190,210,.16)'; ctx.lineWidth = p.id === sel ? 1.6 : 1; ctx.beginPath(); ctx.ellipse(cx, cy, R, R * TILT, 0, 0, 7); ctx.stroke(); });
      P.forEach((p, i) => { const [x, y] = pos(p, i), s = 3.5 + Math.sqrt(p.r) * 1.5; g = ctx.createRadialGradient(x, y, 0, x, y, s * 3); g.addColorStop(0, p.color + 'aa'); g.addColorStop(1, p.color + '00'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, s * 3, 0, 7); ctx.fill();
        ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(x, y, s, 0, 7); ctx.fill(); if (p.id === sel || hover === p.id) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, s + 4, 0, 7); ctx.stroke(); }
        if (W > 520 || p.id === sel) { ctx.fillStyle = p.id === sel ? '#fff' : 'rgba(200,210,240,.75)'; ctx.font = (p.id === sel ? '600 ' : '500 ') + '12px Georgia,serif'; ctx.textAlign = 'left'; ctx.fillText(p.name, x + s + 7, y + 4); } });
      $('#orrClock').textContent = 'Simulated time: ' + (days / 365.25).toFixed(2) + ' Earth years';
      $('#orrSpeedVal').textContent = speedVal() >= 365 ? (speedVal() / 365.25).toFixed(1) + ' yr / s' : Math.round(speedVal()) + ' days / s';
    }
    function loop(now) { requestAnimationFrame(loop); const dt = Math.min((now - last) / 1000, 0.05); last = now; if (!vis || document.hidden) return; if (playing) { days += dt * speedVal(); } draw(); }
    size(); new ResizeObserver(() => { size(); draw(); }).observe(cv); new IntersectionObserver((e) => { vis = e[0].isIntersecting; }).observe(cv);
    $('#orrPlay').textContent = playing ? 'Pause' : 'Play';
    $('#orrPlay').addEventListener('click', () => { playing = !playing; $('#orrPlay').textContent = playing ? 'Pause' : 'Play'; });
    $('#orrSpeed').addEventListener('input', () => { if (!playing) draw(); });
    const nearest = (e) => { const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top; let best = null, bd = 22 * 22; P.forEach((p, i) => { const [x, y] = pos(p, i), d = (x - mx) ** 2 + (y - my) ** 2; if (d < bd) { bd = d; best = p; } }); return best; };
    cv.addEventListener('pointermove', (e) => { const p = nearest(e); hover = p ? p.id : null; cv.style.cursor = p ? 'pointer' : 'default'; if (p) { const t = document.getElementById('tt'); t.innerHTML = '<b>' + p.name + '</b><br><span class="k">Distance:</span> ' + p.a + ' AU<br><span class="k">Year:</span> ' + fmtNum(p.per) + ' days<br><span class="k">Click to inspect</span>'; t.classList.add('show'); t.style.left = e.clientX + 14 + 'px'; t.style.top = e.clientY + 14 + 'px'; } else document.getElementById('tt').classList.remove('show'); });
    cv.addEventListener('pointerleave', () => { hover = null; document.getElementById('tt').classList.remove('show'); });
    cv.addEventListener('click', (e) => { const p = nearest(e); if (p) { select(p.id); $('#planets').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }); } });
    requestAnimationFrame(loop);
  }

  /* ---------- planet tabs + 3D viewer ---------- */
  const pimg = (id) => '/static/img/planets/' + (id === 'saturn' ? 'saturnBall' : id);
  const tabs = $('#planetTabs'); let viewer = null; const vimg = $('#viewerImg');
  P.forEach((p) => { const b = document.createElement('button'); b.className = 'ptab'; b.type = 'button'; b.dataset.id = p.id; b.setAttribute('role', 'tab'); b.innerHTML = '<img src="' + pimg(p.id) + '-s.webp" width="112" height="112" alt="" loading="lazy" decoding="async">' + p.name; tabs.appendChild(b); b.addEventListener('click', () => select(p.id)); });
  /* the interactive WebGL viewer is created only when it scrolls into view; until then (and without WebGL) a pre-rendered image is shown */
  const vc = $('#viewerCanvas');
  function startViewer() {
    if (viewer || !vc || !window.Planets) return; const v = new Planets.Planet3D(vc, Planets.SPECS[sel] || 'earth', { interactive: true, maxDpr: 1.5 });
    if (!v.ok) return; viewer = v; v.start(); vc.hidden = false; vimg.hidden = true; $('.hint-drag').hidden = false;
  }
  if (vc && 'IntersectionObserver' in window) { const io = new IntersectionObserver((es) => { if (es[0].isIntersecting) { io.disconnect(); const s = document.createElement('script'); s.src = vc.dataset.src; s.onload = startViewer; document.body.appendChild(s); } }, { rootMargin: '200px' }); io.observe(vc.parentElement); }
  function select(id) {
    sel = id; const p = byId[id]; $$('.ptab', tabs).forEach((t) => { const on = t.dataset.id === id; t.classList.toggle('active', on); t.setAttribute('aria-selected', on); });
    if (viewer && viewer.ok) viewer.setSpec(Planets.SPECS[id]);
    if (vimg) { vimg.src = pimg(id) + '.webp'; vimg.alt = 'Illustration of ' + p.name; }
    $('#vType').textContent = p.type; $('#vName').textContent = p.name; $('#vDesc').textContent = p.desc; $('#vFun').innerHTML = '<b>Did you know?</b> ' + esc(p.fun);
    const facts = [['Radius', p.r + ' R⊕'], ['Diameter', fmtNum(p.dia) + ' km'], ['Mass', fmtNum(p.m) + ' M⊕'], ['Surface gravity', p.g + ' m/s²'], ['Density', p.dens + ' g/cm³'], ['Distance from Sun', p.a + ' AU'],
      ['Orbital period', p.per >= 730 ? (p.per / 365.25).toFixed(1) + ' years' : fmtNum(p.per) + ' days'], ['Rotation', rotTxt(p.rot)], ['Mean temperature', p.tC + ' °C' + (p.type.includes('giant') ? ' (at 1 bar)' : '')], ['Moons', p.moons], ['Light from Sun', (p.a * 8.317).toFixed(1) + ' min'], ['Atmosphere', p.atm]];
    $('#vFacts').innerHTML = facts.map(([k, v]) => '<div class="fact"' + (k === 'Atmosphere' ? ' style="grid-column:1/-1"' : '') + '><span>' + k + '</span><b>' + esc(v) + '</b></div>').join('');
  }
  select('earth');

  /* ---------- metric chart ---------- */
  const METRICS = [
    { k: 'a', t: 'Distance from Sun', u: 'AU', log: true, note: 'Log scale. 1 AU = Earth–Sun distance (about 150 million km).' },
    { k: 'per', t: 'Orbital period', u: 'days', log: true, note: 'Log scale. Neptune takes about 165 Earth years to orbit once.' },
    { k: 'r', t: 'Radius', u: 'R⊕', log: false, note: 'The project\'s "rocky" cutoff of 1.6 R⊕ sits between Earth-like and Neptune-like radii.', cut: true },
    { k: 'm', t: 'Mass', u: 'M⊕', log: true, note: 'Log scale. Jupiter is ~318 Earth masses.' },
    { k: 'tK', t: 'Mean temperature', u: 'K', log: false, note: 'NASA fact-sheet means; giant planets are quoted at the 1-bar level. Hover for °C.' },
    { k: 'g', t: 'Surface gravity', u: 'm/s²', log: false, note: 'At the 1-bar level for the giants.' },
    { k: 'lt', t: 'Light travel time from Sun', u: 'min', log: true, note: 'Distance × 8.317 minutes per AU (derived from the speed of light).' } ];
  let metric = METRICS[0];
  const mt = $('#metricTabs'); METRICS.forEach((m, i) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'mt' + (i ? '' : ' active'); b.textContent = m.t; b.addEventListener('click', () => { metric = m; $$('.mt', mt).forEach((x) => x.classList.toggle('active', x === b)); drawMetric(); }); mt.appendChild(b); });
  function drawMetric() {
    const data = P.map((p) => { const v = metric.k === 'lt' ? p.a * 8.317 : p[metric.k]; return { label: p.name, value: v, color: metric.cut ? (v < 1.6 ? Charts.C.rocky : Charts.C.other) : p.color, text: fmtNum(v) + ' ' + metric.u, tip: fmtNum(v) + ' ' + metric.u + (metric.k === 'tK' ? ' (' + p.tC + ' °C)' : '') }; });
    Charts.bar('#metricChart', { data, horizontal: true, log: metric.log, rowH: 34, fmt: (v) => fmtNum(v), title: metric.t });
    $('#metricNote').textContent = metric.note;
  }
  drawMetric();

  /* ---------- compare ---------- */
  const A = $('#cmpA'), B = $('#cmpB'); P.forEach((p) => { A.add(new Option(p.name, p.id)); B.add(new Option(p.name, p.id)); }); A.value = 'earth'; B.value = 'neptune';
  const ca = $('#orbA img'), cb = $('#orbB img');
  function cmp() {
    const a = byId[A.value], b = byId[B.value], big = Math.max(a.r, b.r), MAX = Math.min(300, Math.max(180, ($('.cmp-stage').clientWidth - 40) / 2));
    const sz = (p) => Math.max(18, Math.round(MAX * (p.r / big))); $('#orbA').style.cssText = 'width:' + sz(a) + 'px;height:' + sz(a) + 'px'; $('#orbB').style.cssText = 'width:' + sz(b) + 'px;height:' + sz(b) + 'px';
    ca.src = pimg(a.id) + '.webp'; ca.alt = a.name; cb.src = pimg(b.id) + '.webp'; cb.alt = b.name;
    $('#nameA').textContent = a.name + ' · ' + a.r + ' R⊕'; $('#nameB').textContent = b.name + ' · ' + b.r + ' R⊕';
    const rows = [['Radius (R⊕)', 'r'], ['Mass (M⊕)', 'm'], ['Surface gravity (m/s²)', 'g'], ['Density (g/cm³)', 'dens'], ['Distance from Sun (AU)', 'a'], ['Orbital period (days)', 'per'], ['Mean temperature (K)', 'tK']];
    const rat = (x, y) => { const q = y / x; return q >= 10 ? '×' + q.toFixed(0) : q >= 1 ? '×' + q.toFixed(2) : '×' + q.toFixed(3); };
    $('#cmpTable').innerHTML = '<tr><th>Property</th><th>' + a.name + '</th><th>' + b.name + '</th><th>' + b.name + ' ÷ ' + a.name + '</th></tr>' + rows.map(([l, k]) => '<tr><td>' + l + '</td><td>' + fmtNum(a[k]) + '</td><td>' + fmtNum(b[k]) + '</td><td class="ratio">' + rat(a[k], b[k]) + '</td></tr>').join('') + '<tr><td>Type</td><td>' + a.type + '</td><td>' + b.type + '</td><td></td></tr>';
  }
  A.addEventListener('change', cmp); B.addEventListener('change', cmp); addEventListener('resize', cmp); cmp();

  /* ---------- transit simulator ---------- */
  const tc = $('#transitCv');
  if (tc) {
    const ctx = tc.getContext('2d'); let W, H, dpr, t0 = performance.now(), vis = true, t = 0.5; const RE_RS = 0.009168, RS_AU = 0.00465047;
    const val = () => ({ rp: +$('#trRp').value, rs: +$('#trRs').value, a: +$('#trA').value });
    function size() { const r = tc.getBoundingClientRect(); dpr = Math.min(devicePixelRatio || 1, 2); W = r.width; H = r.height; tc.width = W * dpr; tc.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
    function info() { const v = val(), k = (v.rp * RE_RS) / v.rs, depth = k * k, prob = Math.min(1, (v.rs * RS_AU) / v.a), per = 365.25 * Math.sqrt(v.a ** 3);
      $('#trRpV').textContent = v.rp.toFixed(1) + ' R⊕'; $('#trRsV').textContent = v.rs.toFixed(2) + ' R☉'; $('#trAV').textContent = v.a.toFixed(2) + ' AU';
      $('#trDepth').textContent = depth >= 0.01 ? (depth * 100).toFixed(2) + ' %' : Math.round(depth * 1e6).toLocaleString() + ' ppm'; $('#trProb').textContent = (prob * 100).toFixed(prob < 0.01 ? 2 : 1) + ' %'; $('#trPer').textContent = per >= 730 ? (per / 365.25).toFixed(1) + ' years' : per.toFixed(1) + ' days';
      $('#trMsg').textContent = (depth < 1e-4 ? 'This dip is smaller than 100 ppm: only extremely precise space telescopes can see it. ' : depth < 1e-3 ? 'A sub-0.1% dip needs space-telescope precision. ' : 'A dip this deep can be seen with modest telescopes. ') + (prob < 0.02 ? 'And only ' + (prob * 100).toFixed(2) + '% of randomly tilted orbits at this distance would ever transit — so surveys miss most such planets.' : 'Close-in orbits are far more likely to line up, which is why transit surveys find so many of them.');
      return { k, depth }; }
    const flux = (x, rs, rp, d) => { const ov = rs + rp; if (d >= ov) return 0; if (d <= Math.abs(rs - rp)) return 1; return Math.max(0, Math.min(1, (ov - d) / (2 * Math.min(rp, rs)))); };
    function draw() {
      const { k, depth } = info(), v = val(); ctx.clearRect(0, 0, W, H); const topH = H * 0.5, rsPx = Math.min(topH * 0.4, 70) * v.rs / 1.2 + 14, rpPx = rsPx * k, cy = topH / 2;
      const span = rsPx * 2.6, px = W / 2 - span + t * span * 2, dx = px - W / 2;
      const sg = ctx.createRadialGradient(W / 2, cy, rsPx * 0.2, W / 2, cy, Math.min(rsPx * 1.5, cy - 4)); sg.addColorStop(0, 'rgba(255,200,100,.18)'); sg.addColorStop(1, 'rgba(255,200,100,0)'); ctx.fillStyle = sg; ctx.fillRect(0, 0, W, topH);
      const g = ctx.createRadialGradient(W / 2 - rsPx * 0.3, cy - rsPx * 0.3, rsPx * 0.1, W / 2, cy, rsPx); g.addColorStop(0, '#fff6d0'); g.addColorStop(0.7, '#ffc24a'); g.addColorStop(1, '#ff9a2e'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(W / 2, cy, rsPx, 0, 7); ctx.fill();
      ctx.fillStyle = '#04050d'; ctx.beginPath(); ctx.arc(px, cy, Math.max(rpPx, 1.1), 0, 7); ctx.fill(); ctx.strokeStyle = 'rgba(155,148,214,.9)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(px, cy, Math.max(rpPx, 1.1) + 1.5, 0, 7); ctx.stroke();
      ctx.fillStyle = '#8a95bb'; ctx.font = '11px Inter,sans-serif'; ctx.textAlign = 'left'; ctx.fillText('Star and planet drawn to true relative size' + (rpPx < 2 ? ' — the planet is nearly invisible' : ''), 14, 18);
      // light curve
      const ml = 56, mr = 16, y0 = topH + 16, y1 = H - 30, X = (u) => ml + u * (W - ml - mr), lo = 0.97, hi = 1.004, Y = (fl) => y1 - ((fl - lo) / (hi - lo)) * (y1 - y0);
      ctx.strokeStyle = 'rgba(180,190,210,.14)'; ctx.fillStyle = '#8a95bb'; ctx.textAlign = 'right'; [0.97, 0.98, 0.99, 1.0].forEach((fl) => { ctx.beginPath(); ctx.moveTo(ml, Y(fl)); ctx.lineTo(W - mr, Y(fl)); ctx.stroke(); ctx.fillText(fl.toFixed(2), ml - 8, Y(fl) + 4); });
      ctx.save(); ctx.translate(12, (y0 + y1) / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.fillText('Relative brightness', 0, 0); ctx.restore(); ctx.textAlign = 'center'; ctx.fillText('Time →', ml + (W - ml - mr) / 2, H - 8);
      const fl = (u) => { const xx = -span + u * span * 2; return 1 - depth * flux(xx, rsPx, rpPx, Math.abs(xx)); };
      ctx.strokeStyle = 'rgba(155,148,214,.35)'; ctx.setLineDash([4, 5]); ctx.beginPath(); for (let i = 0; i <= 160; i++) { const u = i / 160; i ? ctx.lineTo(X(u), Y(fl(u))) : ctx.moveTo(X(u), Y(fl(u))); } ctx.stroke(); ctx.setLineDash([]);
      ctx.strokeStyle = '#5bbdae'; ctx.lineWidth = 2.4; ctx.beginPath(); for (let i = 0; i <= Math.round(t * 160); i++) { const u = i / 160; i ? ctx.lineTo(X(u), Y(fl(u))) : ctx.moveTo(X(u), Y(fl(u))); } ctx.stroke(); ctx.lineWidth = 1;
      ctx.fillStyle = '#5bbdae'; ctx.beginPath(); ctx.arc(X(t), Y(fl(t)), 4, 0, 7); ctx.fill();
    }
    function loop(now) { requestAnimationFrame(loop); const dt = (now - t0) / 1000; t0 = now; if (!vis || document.hidden) return; if (!reduce) { t += dt / 7; if (t > 1) t = 0; } draw(); }
    size(); new ResizeObserver(() => { size(); draw(); }).observe(tc); new IntersectionObserver((e) => { vis = e[0].isIntersecting; }).observe(tc);
    ['#trRp', '#trRs', '#trA'].forEach((s) => $(s).addEventListener('input', () => { const el = $(s); el.style.setProperty('--p', ((el.value - el.min) / (el.max - el.min)) * 100 + '%'); if (reduce) draw(); }));
    ['#trRp', '#trRs', '#trA'].forEach((s) => { const el = $(s); el.style.setProperty('--p', ((el.value - el.min) / (el.max - el.min)) * 100 + '%'); });
    if (reduce) { t = 0.5; draw(); } requestAnimationFrame(loop);
  }

  /* ---------- fun facts ---------- */
  const FACTS = ['Light from the Sun takes about 8 minutes and 20 seconds to reach Earth.', 'A day on Venus is longer than its year.', 'Saturn is less dense than water.', 'Neptune\'s winds reach about 2,100 km/h, the fastest measured on any planet in the Solar System.', 'Voyager 1, launched in 1977, entered interstellar space in August 2012 and is the most distant human-made object.',
    'Mercury has water ice in permanently shadowed craters at its poles, even though its daytime surface reaches about 430 °C.', 'The TRAPPIST-1 system, about 40 light-years away, has seven Earth-sized planets.', '51 Pegasi b, the first exoplanet found around a Sun-like star (1995), orbits its star every 4.2 days.', 'The Kepler space telescope launched in 2009 and found thousands of planets by watching stars dim as planets crossed them.', 'Jupiter\'s Great Red Spot is a storm that has been observed for well over a century.', 'The 2019 Nobel Prize in Physics honoured Michel Mayor and Didier Queloz for discovering an exoplanet around a Sun-like star.'];
  let fi = Math.floor(Math.random() * FACTS.length); const ft = $('#factText'); ft.textContent = FACTS[fi];
  $('#factBtn').addEventListener('click', () => { fi = (fi + 1) % FACTS.length; ft.style.opacity = 0; setTimeout(() => { ft.textContent = FACTS[fi]; ft.style.opacity = 1; }, 220); });

  /* ---------- missions ---------- */
  const M = [
    [1962, 'Mariner 2 — first successful planetary flyby', 'NASA\'s probe passed Venus in December 1962 and measured its extreme heat.', 'solar'],
    [1973, 'Pioneer 10 reaches Jupiter', 'First spacecraft to fly past Jupiter, in December 1973.', 'solar'],
    [1976, 'Viking 1 & 2 land on Mars', 'The first successful Mars landers searched the soil for signs of life.', 'solar'],
    [1977, 'Voyager 1 & 2 launched', 'Voyager 2 is the only spacecraft to have visited Uranus (1986) and Neptune (1989).', 'solar'],
    [1990, 'Hubble Space Telescope launched', 'Decades of deep-space imaging and, later, exoplanet atmosphere studies.', 'tele'],
    [1992, 'First confirmed exoplanets', 'Aleksander Wolszczan and Dale Frail found planets around the pulsar PSR B1257+12.', 'exo'],
    [1995, '51 Pegasi b', 'The first exoplanet found around a Sun-like star (Mayor & Queloz), later honoured with the 2019 Nobel Prize in Physics.', 'exo'],
    [1997, 'Cassini–Huygens launched', 'Orbited Saturn from 2004 to 2017; the Huygens probe landed on Titan in January 2005.', 'solar'],
    [2009, 'Kepler Space Telescope launched', 'A transit survey that found thousands of planets and revealed that small planets are common.', 'tele'],
    [2011, 'MESSENGER orbits Mercury', 'The first spacecraft to orbit Mercury, mapping the whole planet.', 'solar'],
    [2012, 'Curiosity lands on Mars', 'A car-sized rover exploring Gale Crater.', 'solar'],
    [2015, 'New Horizons flies by Pluto', 'First close-up images of Pluto, on July 14, 2015.', 'solar'],
    [2016, 'Proxima Centauri b announced', 'A planet orbiting the closest star to the Sun.', 'exo'],
    [2017, 'TRAPPIST-1: seven Earth-sized planets', 'Announced in February 2017, about 40 light-years away.', 'exo'],
    [2018, 'TESS launched', 'An all-sky transit survey for planets around nearby bright stars.', 'tele'],
    [2021, 'James Webb Space Telescope launched', 'Launched December 25, 2021; studies exoplanet atmospheres in infrared light. Perseverance also landed on Mars in February 2021.', 'tele'],
    [2022, '5,000 confirmed exoplanets', 'NASA announced the 5,000th confirmed exoplanet in March 2022.', 'exo'],
    [2024, 'Europa Clipper launched', 'A mission to study Jupiter\'s ocean-bearing moon Europa.', 'solar'],
    [2025, '6,000 confirmed exoplanets', 'NASA\'s Exoplanet Archive passed 6,000 confirmed planets in September 2025.', 'exo'] ];
  const FILTERS = [['all', 'All'], ['solar', 'Solar System'], ['exo', 'Exoplanets'], ['tele', 'Telescopes']]; let flt = 'all';
  const fr = $('#missionFilter'); FILTERS.forEach(([k, l]) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'chipbtn' + (k === 'all' ? ' active' : ''); b.textContent = l; b.addEventListener('click', () => { flt = k; $$('.chipbtn', fr).forEach((x) => x.classList.toggle('active', x === b)); drawM(); }); fr.appendChild(b); });
  function drawM() { const list = $('#missionList'); list.innerHTML = M.filter((m) => flt === 'all' || m[3] === flt).map((m, i) => '<div class="tl"><span class="yr">' + m[0] + '</span><div><h3>' + esc(m[1]) + '</h3><p>' + esc(m[2]) + ' <span class="dim">(' + { solar: 'Solar System', exo: 'exoplanets', tele: 'telescopes' }[m[3]] + ')</span></p></div></div>').join(''); }
  drawM();
  const h = location.hash.slice(1); if (h && byId[h]) select(h);
})();
