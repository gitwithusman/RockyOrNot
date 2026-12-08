/* charts.js — small, dependency-free chart library (SVG + canvas) with entrance animations and tooltips.
   Every chart renders real values passed in by the caller; nothing is decorative. */
(function () {
  'use strict';
  const C = { rocky: '#5bbdae', other: '#9b94d6', amber: '#d9a441', rose: '#d9776f', sky: '#7aa7d6', lime: '#a3e635', grid: 'rgba(180,190,210,.13)', axis: '#6f7aa3', text: '#a0aacb' };
  const PAL = [C.rocky, C.other, C.amber, C.sky, C.rose, C.lime, '#f0abfc', '#fb923c'];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f = { n: (v) => Number(v).toLocaleString(undefined, { maximumFractionDigits: 0 }), d3: (v) => Number(v).toFixed(3), d2: (v) => Number(v).toFixed(2),
    pct: (v) => (v * 100).toFixed(0) + '%', pct1: (v) => (v * 100).toFixed(1) + '%',
    si: (v) => { const a = Math.abs(v); if (a >= 1e6) return +(v / 1e6).toPrecision(3) + 'M'; if (a >= 1e4) return +(v / 1e3).toPrecision(3) + 'k'; if (a >= 100) return Math.round(v) + ''; if (a >= 1) return +v.toPrecision(3) + ''; if (a === 0) return '0'; return +v.toPrecision(2) + ''; } };

  function niceTicks(lo, hi, n) {
    if (!isFinite(lo) || !isFinite(hi)) return [0, 1]; if (lo === hi) { hi = lo + 1; }
    const span = hi - lo, step0 = span / Math.max(n, 2), mag = Math.pow(10, Math.floor(Math.log10(step0))), r = step0 / mag;
    const step = (r < 1.5 ? 1 : r < 3 ? 2 : r < 7 ? 5 : 10) * mag, out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(+v.toPrecision(12));
    return out;
  }

  /* ---- mounting / responsive redraw ---- */
  function mount(el, draw, after) {
    if (typeof el === 'string') el = document.querySelector(el); if (!el) return;
    el._draw = draw; el._after = after; el._played = false; el.classList.add('chart');
    const go = () => { const w = el.clientWidth; if (!w) return; el._w = w; el.innerHTML = draw(w); if (el._played) el.classList.add('static'); el._played = true; if (el._after) el._after(el, w); };
    el._go = go;
    if (!el._ro) { el._ro = new ResizeObserver(() => { if (Math.abs(el.clientWidth - (el._w || 0)) > 2) el._go(); }); el._ro.observe(el); }
    el.classList.remove('static'); go();
    return el;
  }
  const legend = (items) => `<div class="legend">${items.map((i) => `<span><i style="background:${i.color}"></i>${esc(i.name)}</span>`).join('')}</div>`;

  /* ---- tooltip (delegated) ---- */
  const tt = () => document.getElementById('tt');
  function placeTT(e, html) {
    const t = tt(); if (!t) return; t.innerHTML = html; t.classList.add('show');
    const w = t.offsetWidth, h = t.offsetHeight; let x = e.clientX + 16, y = e.clientY + 16;
    if (x + w > innerWidth - 8) x = e.clientX - w - 16; if (y + h > innerHeight - 8) y = e.clientY - h - 16; t.style.left = Math.max(8, x) + 'px'; t.style.top = Math.max(8, y) + 'px';
  }
  const hideTT = () => { const t = tt(); if (t) t.classList.remove('show'); };
  document.addEventListener('pointermove', (e) => { const n = e.target.closest && e.target.closest('[data-tt]'); if (n) placeTT(e, n.getAttribute('data-tt')); else if (!e.target.closest || !e.target.closest('canvas[data-hover]')) hideTT(); });
  document.addEventListener('pointerleave', hideTT, true);
  document.addEventListener('scroll', hideTT, { passive: true });

  function axisY(ticks, y, W, ml, mr, fmt) {
    return ticks.map((t) => `<line class="gl" x1="${ml}" x2="${W - mr}" y1="${y(t)}" y2="${y(t)}"/><text class="ax" x="${ml - 8}" y="${y(t) + 4}" text-anchor="end">${fmt(t)}</text>`).join('');
  }

  /* ---- bar chart (vertical / horizontal) ---- */
  function bar(el, o) {
    return mount(el, (W) => {
      const data = o.data || [], fmt = o.fmt || f.si, H = o.horizontal ? Math.max(120, data.length * (o.rowH || 30) + 36) : o.height || 260;
      if (!data.length) return '<div class="empty-chart">No data</div>';
      const max = o.max || Math.max(...data.map((d) => d.value), 1e-9) * 1.08, min = o.min || 0;
      if (o.horizontal) {
        const ml = Math.min(W * 0.42, Math.max(...data.map((d) => d.label.length)) * 6.6 + 14), mr = 54, mt = 6, mb = 24, ih = H - mt - mb, bh = ih / data.length;
        let mn = min, mx = max, T = (v) => v, ticks;
        if (o.log) { const vs = data.map((d) => d.value); mn = Math.floor(Math.log10(Math.min(...vs)) - 0.05); mx = Math.ceil(Math.log10(Math.max(...vs)) + 0.05); T = (v) => Math.log10(Math.max(v, 1e-12)); ticks = []; for (let e = mn; e <= mx; e++) ticks.push(e); }
        else ticks = niceTicks(min, max, Math.max(2, Math.floor((W - ml) / 90)));
        const xt = (t) => ml + ((t - mn) / (mx - mn)) * (W - ml - mr), x = (v) => xt(T(v));
        return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(o.title || 'Bar chart')}">` +
          ticks.map((t) => `<line class="gl" x1="${xt(t)}" x2="${xt(t)}" y1="${mt}" y2="${H - mb}"/><text class="ax" x="${xt(t)}" y="${H - 6}" text-anchor="middle">${o.log ? fmt(Math.pow(10, t)) : fmt(t)}</text>`).join('') +
          data.map((d, i) => { const y = mt + i * bh, w = Math.max(1, x(d.value) - ml); return `<text class="ax lbl" x="${ml - 8}" y="${y + bh / 2 + 4}" text-anchor="end">${esc(d.label)}</text>` +
            `<rect class="bar h" style="--i:${i}" x="${ml}" y="${y + bh * 0.18}" width="${w}" height="${bh * 0.64}" rx="4" fill="${d.color || o.color || C.rocky}" data-tt="<b>${esc(d.label)}</b><br>${esc(d.tip || fmt(d.value))}"/>` +
            `<text class="val" x="${ml + w + 6}" y="${y + bh / 2 + 4}" style="--i:${i}">${esc(d.text || fmt(d.value))}</text>`; }).join('') + '</svg>';
      }
      const ml = 46, mr = 8, mt = 12, rot = data.length * 62 > W, mb = rot ? 70 : 34, iw = W - ml - mr, ih = H - mt - mb, bw = iw / data.length;
      const y = (v) => mt + ih - ((v - min) / (max - min)) * ih, ticks = niceTicks(min, max, 4);
      return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(o.title || 'Bar chart')}">` + axisY(ticks, y, W, ml, mr, fmt) +
        data.map((d, i) => { const x = ml + i * bw, cx = x + bw / 2, h = Math.max(1, mt + ih - y(d.value));
          return `<rect class="bar" style="--i:${i}" x="${x + bw * 0.16}" y="${y(d.value)}" width="${bw * 0.68}" height="${h}" rx="5" fill="${d.color || o.color || PAL[i % PAL.length]}" data-tt="<b>${esc(d.label)}</b><br>${esc(d.tip || fmt(d.value))}"/>` +
            (rot ? `<text class="ax" transform="translate(${cx},${H - mb + 14}) rotate(-38)" text-anchor="end">${esc(d.label)}</text>` : `<text class="ax" x="${cx}" y="${H - 12}" text-anchor="middle">${esc(d.label.length > 14 ? d.label.slice(0, 13) + '…' : d.label)}</text>`); }).join('') + '</svg>';
    });
  }

  /* ---- grouped / stacked columns ---- */
  function grouped(el, o) {
    return mount(el, (W) => {
      const cats = o.cats || [], S = o.series || [], fmt = o.fmt || f.si, H = o.height || 280;
      if (!cats.length) return '<div class="empty-chart">No data</div>';
      const ml = 46, mr = 8, mt = 10, mb = 34, iw = W - ml - mr, ih = H - mt - mb, bw = iw / cats.length;
      const totals = cats.map((_, i) => (o.stacked ? S.reduce((a, s) => a + s.values[i], 0) : Math.max(...S.map((s) => s.values[i]))));
      const max = (o.max || Math.max(...totals, 1e-9)) * (o.max ? 1 : 1.08), y = (v) => mt + ih - (v / max) * ih, ticks = niceTicks(0, max, 4);
      const every = Math.ceil(cats.length / Math.max(1, Math.floor(iw / 54)));
      let svg = legend(S.map((s, i) => ({ name: s.name, color: s.color || PAL[i] }))) + `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(o.title || 'Grouped chart')}">` + axisY(ticks, y, W, ml, mr, fmt);
      cats.forEach((c, i) => {
        const x0 = ml + i * bw; let acc = 0;
        S.forEach((s, k) => { const v = s.values[i], col = s.color || PAL[k], tip = `<b>${esc(c)}</b><br><span class='k'>${esc(s.name)}:</span> ${esc(o.tipFmt ? o.tipFmt(v) : fmt(v))}`;
          if (o.stacked) { const h = (v / max) * ih; svg += `<rect class="bar" style="--i:${i * 0.2}" x="${x0 + bw * 0.1}" y="${y(acc + v)}" width="${bw * 0.8}" height="${Math.max(0, h)}" fill="${col}" data-tt="${tip}"/>`; acc += v; }
          else { const gw = (bw * 0.8) / S.length, h = Math.max(0, (v / max) * ih); svg += `<rect class="bar" style="--i:${i * 0.3 + k * 0.08}" x="${x0 + bw * 0.1 + k * gw}" y="${y(v)}" width="${Math.max(2, gw - 2)}" height="${h}" rx="3" fill="${col}" data-tt="${tip}"/>`; } });
        if (i % every === 0) svg += `<text class="ax" x="${x0 + bw / 2}" y="${H - 12}" text-anchor="middle">${esc(c)}</text>`;
      });
      return svg + '</svg>';
    });
  }

  /* ---- line / area (ROC, PR, curves) ---- */
  function line(el, o) {
    return mount(el, (W) => {
      const S = o.series || [], H = o.height || 300, ml = 52, mr = 14, mt = 12, mb = 44, iw = W - ml - mr, ih = H - mt - mb;
      const xs = S.flatMap((s) => s.x), ys = S.flatMap((s) => s.y);
      const x0 = o.xMin ?? Math.min(...xs), x1 = o.xMax ?? Math.max(...xs), y0 = o.yMin ?? Math.min(...ys), y1 = o.yMax ?? Math.max(...ys);
      const X = (v) => ml + ((v - x0) / (x1 - x0 || 1)) * iw, Y = (v) => mt + ih - ((v - y0) / (y1 - y0 || 1)) * ih, fx = o.fx || f.si, fy = o.fy || f.si;
      let svg = (S.length > 1 ? legend(S.map((s, i) => ({ name: s.name, color: s.color || PAL[i] }))) : '') + `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(o.title || 'Line chart')}"><defs>` +
        S.map((s, i) => `<linearGradient id="lg${i}${el.id || ''}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.color || PAL[i]}" stop-opacity=".32"/><stop offset="1" stop-color="${s.color || PAL[i]}" stop-opacity="0"/></linearGradient>`).join('') + '</defs>';
      niceTicks(y0, y1, 5).forEach((t) => { svg += `<line class="gl" x1="${ml}" x2="${W - mr}" y1="${Y(t)}" y2="${Y(t)}"/><text class="ax" x="${ml - 8}" y="${Y(t) + 4}" text-anchor="end">${fy(t)}</text>`; });
      niceTicks(x0, x1, Math.max(3, Math.floor(iw / 80))).forEach((t) => { svg += `<line class="gl v" x1="${X(t)}" x2="${X(t)}" y1="${mt}" y2="${mt + ih}"/><text class="ax" x="${X(t)}" y="${mt + ih + 18}" text-anchor="middle">${fx(t)}</text>`; });
      if (o.diag) svg += `<line x1="${X(0)}" y1="${Y(0)}" x2="${X(1)}" y2="${Y(1)}" stroke="${C.axis}" stroke-dasharray="5 5" stroke-width="1.2"/>`;
      if (o.baseline != null) svg += `<line x1="${ml}" x2="${W - mr}" y1="${Y(o.baseline)}" y2="${Y(o.baseline)}" stroke="${C.amber}" stroke-dasharray="5 5" stroke-width="1.2"/><text class="ax" x="${W - mr}" y="${Y(o.baseline) - 6}" text-anchor="end" fill="${C.amber}">${esc(o.baselineLabel || 'baseline')}</text>`;
      S.forEach((s, i) => { const col = s.color || PAL[i], pts = s.x.map((v, k) => `${X(v).toFixed(1)},${Y(s.y[k]).toFixed(1)}`);
        if (s.area !== false && o.area !== false) svg += `<path class="area" d="M${X(s.x[0])},${Y(y0)} L${pts.join(' L')} L${X(s.x[s.x.length - 1])},${Y(y0)}Z" fill="url(#lg${i}${el.id || ''})"/>`;
        svg += `<path class="ln" pathLength="1" d="M${pts.join(' L')}" fill="none" stroke="${col}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>`;
        const step = Math.max(1, Math.floor(s.x.length / 40));
        s.x.forEach((v, k) => { if (k % step === 0) svg += `<circle class="hit" cx="${X(v)}" cy="${Y(s.y[k])}" r="7" fill="transparent" data-tt="<b>${esc(s.name || '')}</b><br><span class='k'>${esc(o.xLabel || 'x')}:</span> ${fx(v)}<br><span class='k'>${esc(o.yLabel || 'y')}:</span> ${fy(s.y[k])}"/>`; }); });
      svg += `<text class="axt" x="${ml + iw / 2}" y="${H - 4}" text-anchor="middle">${esc(o.xLabel || '')}</text><text class="axt" transform="translate(13,${mt + ih / 2}) rotate(-90)" text-anchor="middle">${esc(o.yLabel || '')}</text></svg>`;
      return svg;
    });
  }

  /* ---- scatter (canvas, thousands of points, hover) ---- */
  function scatter(el, o) {
    if (typeof el === 'string') el = document.querySelector(el); if (!el) return;
    const H = o.height || 440;
    return mount(el, (W) => `<canvas data-hover="1" width="${W}" height="${H}" style="width:${W}px;height:${H}px" role="img" aria-label="${esc(o.title || 'Scatter plot')}"></canvas>`, (box, W) => {
      const cv = box.querySelector('canvas'), dpr = Math.min(devicePixelRatio || 1, 2); cv.width = W * dpr; cv.height = H * dpr; const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr);
      const P = (o.points || []).filter((p) => isFinite(p[0]) && isFinite(p[1])), ml = 58, mr = 14, mt = 12, mb = 46, iw = W - ml - mr, ih = H - mt - mb;
      if (!P.length) { ctx.fillStyle = C.text; ctx.font = '14px Inter,sans-serif'; ctx.textAlign = 'center'; ctx.fillText('No planets match these filters', W / 2, H / 2); return; }
      const tf = (v, lg) => (lg ? Math.log10(v) : v); let xs = P.map((p) => tf(p[0], o.logx)), ys = P.map((p) => tf(p[1], o.logy));
      const q = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
      let x0 = q(xs, 0.002), x1 = q(xs, 0.998), y0 = q(ys, 0.002), y1 = q(ys, 0.998); const px = (x1 - x0) * 0.05 || 1, py = (y1 - y0) * 0.05 || 1; x0 -= px; x1 += px; y0 -= py; y1 += py;
      const X = (v) => ml + ((v - x0) / (x1 - x0)) * iw, Y = (v) => mt + ih - ((v - y0) / (y1 - y0)) * ih;
      ctx.font = '11px Inter,sans-serif'; ctx.fillStyle = C.axis; ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
      const ticksFor = (a, b, lg, n) => { if (lg) { const t = []; for (let e = Math.ceil(a); e <= Math.floor(b); e++) t.push(e); return t.length > 8 ? t.filter((_, i) => i % 2 === 0) : t; } return niceTicks(a, b, n); };
      const lab = (v, lg) => (lg ? f.si(Math.pow(10, v)) : f.si(v));
      ctx.textAlign = 'end'; ticksFor(y0, y1, o.logy, 6).forEach((t) => { const y = Y(t); ctx.beginPath(); ctx.moveTo(ml, y); ctx.lineTo(W - mr, y); ctx.stroke(); ctx.fillText(lab(t, o.logy), ml - 8, y + 4); });
      ctx.textAlign = 'center'; ticksFor(x0, x1, o.logx, Math.floor(iw / 90)).forEach((t) => { const x = X(t); ctx.beginPath(); ctx.moveTo(x, mt); ctx.lineTo(x, mt + ih); ctx.stroke(); ctx.fillText(lab(t, o.logx), x, mt + ih + 16); });
      ctx.fillStyle = C.text; ctx.font = '12px Inter,sans-serif'; ctx.fillText(o.xl || '', ml + iw / 2, H - 8); ctx.save(); ctx.translate(14, mt + ih / 2); ctx.rotate(-Math.PI / 2); ctx.fillText(o.yl || '', 0, 0); ctx.restore();
      const pos = P.map((p, i) => [X(xs[i]), Y(ys[i])]); const cols = [C.other, C.rocky]; let drawn = 0; const total = pos.length, per = Math.max(250, Math.ceil(total / 22));
      const inB = (x, y) => x >= ml && x <= W - mr && y >= mt && y <= mt + ih;
      function chunk() { ctx.globalAlpha = 0.62; for (let end = Math.min(total, drawn + per); drawn < end; drawn++) { const p = P[drawn], [x, y] = pos[drawn]; if (!inB(x, y)) continue; ctx.fillStyle = cols[p[2]]; ctx.beginPath(); ctx.arc(x, y, 2.9, 0, 6.283); ctx.fill(); } ctx.globalAlpha = 1;
        if (drawn < total) requestAnimationFrame(chunk); }
      const quick = box.classList.contains('static') || matchMedia('(prefers-reduced-motion: reduce)').matches; if (quick) { const o2 = per; drawn = 0; (function all() { ctx.globalAlpha = .62; for (; drawn < total; drawn++) { const p = P[drawn], [x, y] = pos[drawn]; if (!inB(x, y)) continue; ctx.fillStyle = cols[p[2]]; ctx.beginPath(); ctx.arc(x, y, 2.9, 0, 6.283); ctx.fill(); } ctx.globalAlpha = 1; })(); } else chunk();
      const base = document.createElement('canvas'); let hl = null;
      cv.addEventListener('pointermove', (e) => { const r = cv.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top; let best = -1, bd = 140;
        for (let i = 0; i < pos.length; i++) { const dx = pos[i][0] - mx, dy = pos[i][1] - my, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = i; } }
        if (best < 0) { hideTT(); cv.style.cursor = 'default'; return; } cv.style.cursor = 'crosshair'; const p = P[best];
        placeTT(e, `<b>${p[2] ? 'Rocky' : 'Not rocky'}</b><br><span class='k'>${esc(o.xl)}:</span> ${f.si(p[0])}<br><span class='k'>${esc(o.yl)}:</span> ${f.si(p[1])}<br><span class='k'>Method:</span> ${esc(p[3] || '?')}<br><span class='k'>Year:</span> ${p[4] || '?'}`); });
      cv.addEventListener('pointerleave', hideTT);
    });
  }

  /* ---- horizontal bars with error whiskers (permutation importance) ---- */
  function barErr(el, o) {
    return mount(el, (W) => {
      const R = o.rows || [], rowH = 30, H = R.length * rowH + 58, ml = Math.min(W * 0.4, Math.max(...R.map((r) => r.label.length)) * 6.6 + 14), mr = 20, mt = 6, mb = 48;
      const lo = Math.min(0, ...R.map((r) => r.value - (r.err || 0))), hi = Math.max(1e-6, ...R.map((r) => r.value + (r.err || 0))) * 1.05, x = (v) => ml + ((v - lo) / (hi - lo)) * (W - ml - mr), ticks = niceTicks(lo, hi, 5);
      return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(o.title || '')}">` + ticks.map((t) => `<line class="gl" x1="${x(t)}" x2="${x(t)}" y1="${mt}" y2="${H - mb}"/><text class="ax" x="${x(t)}" y="${H - 30}" text-anchor="middle">${t.toFixed(3).replace(/0+$/, '').replace(/\.$/, '') || '0'}</text>`).join('') +
        `<line x1="${x(0)}" x2="${x(0)}" y1="${mt}" y2="${H - mb}" stroke="${C.axis}"/>` + R.map((r, i) => { const y = mt + i * rowH + rowH / 2, c = r.color || C.rocky;
          return `<text class="ax lbl" x="${ml - 8}" y="${y + 4}" text-anchor="end">${esc(r.label)}</text><rect class="bar h" style="--i:${i * 0.5}" x="${Math.min(x(0), x(r.value))}" y="${y - 9}" width="${Math.max(1, Math.abs(x(r.value) - x(0)))}" height="18" rx="4" fill="${c}" data-tt="<b>${esc(r.label)}</b><br><span class='k'>PR-AUC drop:</span> ${r.value.toFixed(4)} ± ${(r.err || 0).toFixed(4)}${r.note ? '<br>' + esc(r.note) : ''}"/>` +
            `<line class="err" x1="${x(r.value - r.err)}" x2="${x(r.value + r.err)}" y1="${y}" y2="${y}" stroke="#fff" stroke-opacity=".6"/><line class="err" x1="${x(r.value + r.err)}" x2="${x(r.value + r.err)}" y1="${y - 4}" y2="${y + 4}" stroke="#fff" stroke-opacity=".6"/>`; }).join('') + `<text class="axt" x="${ml + (W - ml - mr) / 2}" y="${H - 6}" text-anchor="middle">${esc(o.xLabel || '')}</text></svg>`;
    });
  }

  /* ---- donut ---- */
  function donut(el, o) {
    return mount(el, (W) => {
      const S = o.segments, tot = S.reduce((a, s) => a + s.value, 0) || 1, size = Math.min(W, o.size || 220), r = 38, cw = 14; let acc = 0;
      const segs = S.map((s, i) => { const len = (s.value / tot) * 100, c = `<circle class="seg" style="--i:${i}" cx="50" cy="50" r="${r}" pathLength="100" fill="none" stroke="${s.color || PAL[i]}" stroke-width="${cw}" stroke-dasharray="${Math.max(0, len - 0.6)} ${100 - Math.max(0, len - 0.6)}" stroke-dashoffset="${-acc}" transform="rotate(-90 50 50)" data-tt="<b>${esc(s.label)}</b><br>${f.n(s.value)} (${(len).toFixed(1)}%)"/>`; acc += len; return c; }).join('');
      return `<div class="donut-wrap"><svg viewBox="0 0 100 100" width="${size}" height="${size}" role="img" aria-label="${esc(o.title || 'Donut chart')}"><circle cx="50" cy="50" r="${r}" fill="none" stroke="rgba(255,255,255,.05)" stroke-width="${cw}"/>${segs}` +
        `<text x="50" y="49" text-anchor="middle" class="dbig">${esc(o.big || '')}</text><text x="50" y="60" text-anchor="middle" class="dsm">${esc(o.small || '')}</text></svg>` +
        `<div class="legend col">${S.map((s, i) => `<span><i style="background:${s.color || PAL[i]}"></i>${esc(s.label)} <b>${f.n(s.value)}</b></span>`).join('')}</div></div>`;
    });
  }

  /* ---- confusion matrix (html grid) ---- */
  function confusion(el, m, labels) {
    if (typeof el === 'string') el = document.querySelector(el); if (!el) return;
    labels = labels || ['not rocky', 'rocky']; const rows = m.map((r) => r.reduce((a, b) => a + b, 0)); const cell = (v, i, j) => { const share = rows[i] ? v / rows[i] : 0, good = i === j;
      const col = good ? '91,189,174' : '217,119,111'; return `<div class="cm-cell ${good ? 'ok' : 'bad'}" style="--a:${(0.1 + share * 0.6).toFixed(2)};--c:${col}" data-tt="<b>${good ? 'Correct' : 'Wrong'}</b><br>Actually ${labels[i]}, predicted ${labels[j]}<br>${f.n(v)} planets (${(share * 100).toFixed(1)}% of actual ${labels[i]})"><b>${f.n(v)}</b><span>${(share * 100).toFixed(0)}% of row</span></div>`; };
    el.innerHTML = `<div class="cm"><div class="cm-corner"></div><div class="cm-h">Predicted ${labels[0]}</div><div class="cm-h">Predicted ${labels[1]}</div>` +
      `<div class="cm-v">Actually ${labels[0]}</div>${cell(m[0][0], 0, 0)}${cell(m[0][1], 0, 1)}<div class="cm-v">Actually ${labels[1]}</div>${cell(m[1][0], 1, 0)}${cell(m[1][1], 1, 1)}</div>`;
  }

  window.Charts = { C, PAL, f, bar, grouped, line, scatter, barErr, donut, confusion, niceTicks, esc, legend };
})();
