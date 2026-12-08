(function () {
  'use strict';
  const deck = document.getElementById('deck'); if (!deck) return;
  const slides = Array.from(deck.querySelectorAll('.slide')), n = slides.length, dots = document.getElementById('dots'), bar = document.getElementById('progBar'), cnt = document.getElementById('count');
  let i = 0;
  slides.forEach((s, k) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-label', 'Slide ' + (k + 1) + ': ' + (s.dataset.title || '')); b.title = s.dataset.title || ''; b.addEventListener('click', () => show(k)); dots.appendChild(b); });
  function show(k) {
    k = Math.max(0, Math.min(n - 1, k));
    slides.forEach((s, j) => { s.classList.toggle('active', j === k); s.classList.toggle('prev', j < k); s.setAttribute('aria-hidden', j === k ? 'false' : 'true'); });
    Array.from(dots.children).forEach((b, j) => b.setAttribute('aria-selected', j === k));
    bar.style.width = ((k + 1) / n * 100) + '%'; cnt.textContent = (k + 1) + ' / ' + n; i = k;
    document.getElementById('prev').disabled = k === 0; document.getElementById('next').disabled = k === n - 1;
    try { history.replaceState(null, '', '#' + (k + 1)); } catch (e) { /* ignore */ }
  }
  document.getElementById('prev').addEventListener('click', () => show(i - 1));
  document.getElementById('next').addEventListener('click', () => show(i + 1));
  function fs() { const d = document; if (d.fullscreenElement) d.exitFullscreen(); else if (deck.requestFullscreen) deck.requestFullscreen().catch(() => {}); }
  document.getElementById('fs').addEventListener('click', fs);
  addEventListener('keydown', (e) => {
    if (/INPUT|TEXTAREA|SELECT/.test((e.target.tagName || ''))) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && e.target === deck)) { e.preventDefault(); show(i + 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); show(i - 1); }
    else if (e.key === 'Home') show(0); else if (e.key === 'End') show(n - 1);
    else if (e.key === 'f' || e.key === 'F') fs();
  });
  let x0 = null; deck.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  deck.addEventListener('touchend', (e) => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) show(i + (dx < 0 ? 1 : -1)); x0 = null; }, { passive: true });
  const h = parseInt((location.hash || '').slice(1), 10); show(h >= 1 && h <= n ? h - 1 : 0);
})();
