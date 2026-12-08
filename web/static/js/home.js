(function () {
  'use strict';
  const { $, $$ } = UI, f = Charts.f;

  // ---- live catalog numbers (only real values; stays "—" when data is unavailable) ----
  async function live() {
    let st; try { st = await api('/api/status'); } catch (e) { return setLive(null, e.message); }
    if (st.state === 'loading' || st.state === 'idle') { setTimeout(live, 2500); return setLive(null, 'loading'); }
    setLive(st.state === 'ready' ? st : null, st.error);
  }
  function setLive(st, msg) {
    $$('[data-live="rows"]').forEach((e) => { if (st) { e.dataset.count = st.rows_raw; UI.countUp(e); } else e.textContent = '—'; });
    const l = $('#heroLiveLbl'); if (l) l.textContent = st ? 'planets in the NASA catalogue' : msg === 'loading' ? 'catalogue loading…' : 'catalogue not loaded';
    if (st) refreshLab(); else labOffline(msg);
  }

  // ---- Rocky Cutoff Lab ----
  const SOLAR = [['mercury', 'Mercury', 0.383], ['venus', 'Venus', 0.949], ['earth', 'Earth', 1.0], ['mars', 'Mars', 0.532], ['jupiter', 'Jupiter', 11.21], ['saturn', 'Saturn', 9.45], ['uranus', 'Uranus', 4.01], ['neptune', 'Neptune', 3.88]];
  const box = $('#labPlanets'), cut = $('#cut'); let cutoff = 1.6;
  if (box) {
    SOLAR.forEach(([k, n, r]) => { const d = 36 + 46 * (Math.log(r + 0.5) - Math.log(0.88)) / (Math.log(11.7) - Math.log(0.88)); const el = document.createElement('div'); el.className = 'lp'; el.dataset.r = r;
      const file = k === 'saturn' ? 'saturnBall' : k;
      el.innerHTML = '<span class="orb" style="width:' + d.toFixed(0) + 'px;height:' + d.toFixed(0) + 'px"><img src="/static/img/planets/' + file + '-s.webp" width="160" height="160" alt="" loading="lazy" decoding="async"></span><b>' + n + '</b><span>' + r + ' R⊕</span><span class="verdict"></span>'; box.appendChild(el); });
  }
  function upd() {
    cutoff = parseFloat(cut.value); $('#cutVal').textContent = cutoff.toFixed(1) + ' R⊕'; cut.style.setProperty('--p', ((cutoff - 1) / 3) * 100 + '%');
    $$('.lp').forEach((el) => { const rocky = parseFloat(el.dataset.r) < cutoff; el.classList.toggle('rocky', rocky); el.classList.toggle('other', !rocky); $('.verdict', el).textContent = rocky ? 'rocky' : 'not rocky'; });
    clearTimeout(upd.t); upd.t = setTimeout(refreshLab, 220);
  }
  let haveData = false, offMsg = '';
  async function refreshLab() {
    const d = $('#labDonut'); if (!d) return;
    try { const o = await api('/api/overview?cutoff=' + cutoff); haveData = true;
      Charts.donut(d, { size: 190, big: f.pct(o.rocky / o.n), small: 'rocky', segments: [{ label: 'Rocky', value: o.rocky, color: Charts.C.rocky }, { label: 'Not rocky', value: o.other, color: Charts.C.other }] });
      $('#labTitle').textContent = 'NASA catalogue at ' + cutoff.toFixed(1) + ' R⊕'; $('#labMsg').textContent = f.n(o.n) + ' planets have a measured radius. ' + f.n(o.rocky) + ' fall below your cutoff.';
      $$('[data-live="rocky"]').forEach((e) => { e.textContent = f.pct(o.rocky / o.n); }); const s = $('#statRockySub'); if (s) s.textContent = 'at the ' + cutoff.toFixed(1) + ' R⊕ cutoff · live data';
    } catch (e) { labOffline(e.message); }
  }
  function labOffline(msg) {
    const d = $('#labDonut'); if (!d || haveData) return; d.innerHTML = '<div class="empty-chart" style="min-width:200px">Catalogue not loaded</div>';
    $('#labTitle').textContent = 'NASA catalogue'; $('#labMsg').textContent = (msg === 'loading' ? 'The catalogue is still downloading…' : 'The catalogue could not be loaded on this server, so no chart is shown. The Solar System planets above work without it.');
  }
  if (cut) { cut.addEventListener('input', upd); upd(); }
  live();
})();
