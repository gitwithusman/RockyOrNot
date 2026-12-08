/* cosmos.js — animated space background (canvas) and page effects. No dependencies.
   Layers: nebula glow, 3 star layers with parallax + twinkle, dust, procedural rotating planets, shooting stars.
   Pauses when the tab is hidden, caps pixel ratio, scales particle count to screen size, honours reduced motion. */
(function () {
  'use strict';
  const RM = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rnd = (a, b) => a + Math.random() * (b - a);

  /* ---------------------------------------------------------------- canvas background */
  function cosmos() {
    const cv = document.createElement('canvas'); cv.id = 'cosmos'; cv.setAttribute('aria-hidden', 'true'); document.body.prepend(cv);
    const ctx = cv.getContext('2d'); if (!ctx) return;
    let W = 0, H = 0, dpr = 1, stars = [], dust = [], planets = [], shots = [], neb = null, mx = 0, my = 0, tx = 0, ty = 0, sy = 0, last = 0, run = true, nextShot = rnd(3000, 6000);
    const small = () => innerWidth < 700;

    function nebula() {
      neb = document.createElement('canvas'); neb.width = Math.ceil(W / 2); neb.height = Math.ceil(H / 2); const c = neb.getContext('2d');
      [[.15, .2, .55, '91,141,200', .16], [.85, .35, .5, '155,148,214', .15], [.5, .85, .6, '217,164,65', .08], [.1, .9, .4, '91,189,174', .1]].forEach(([x, y, r, col, a]) => {
        const R = r * Math.max(neb.width, neb.height), g = c.createRadialGradient(x * neb.width, y * neb.height, 0, x * neb.width, y * neb.height, R);
        g.addColorStop(0, 'rgba(' + col + ',' + a + ')'); g.addColorStop(1, 'rgba(' + col + ',0)'); c.fillStyle = g; c.fillRect(0, 0, neb.width, neb.height); });
    }
    function strip(base, bands) { /* seamless horizontal band texture used for the spinning surface */
      const t = document.createElement('canvas'); t.width = 512; t.height = 256; const c = t.getContext('2d'); c.fillStyle = base; c.fillRect(0, 0, 512, 256);
      for (let i = 0; i < 26; i++) { c.fillStyle = bands[i % bands.length]; const y = rnd(0, 256), h = rnd(6, 26); c.globalAlpha = rnd(.25, .6); c.fillRect(0, y, 512, h); }
      for (let i = 0; i < 40; i++) { c.fillStyle = bands[(i + 1) % bands.length]; c.globalAlpha = rnd(.1, .3); c.beginPath(); c.ellipse(rnd(0, 512), rnd(0, 256), rnd(10, 50), rnd(3, 10), 0, 0, 7); c.fill(); }
      c.globalAlpha = 1; return t;
    }
    function build() {
      const area = W * H, k = small() ? .5 : 1;
      stars = []; const n = Math.min(900, Math.round(area / 2600 * k));
      for (let i = 0; i < n; i++) { const z = Math.random(); stars.push({ x: Math.random() * W, y: Math.random() * H, z: z < .6 ? 0 : z < .9 ? 1 : 2, r: 0, p: Math.random() * 6.28, s: rnd(.4, 1.6), c: Math.random() < .12 ? '255,214,160' : Math.random() < .2 ? '170,200,255' : '236,231,219' }); }
      stars.forEach((s) => { s.r = [rnd(.35, .8), rnd(.7, 1.2), rnd(1.1, 1.8)][s.z]; });
      dust = []; for (let i = 0; i < (small() ? 14 : 34); i++) dust.push({ x: Math.random() * W, y: Math.random() * H, r: rnd(1.5, 4), vx: rnd(-.05, .05), vy: rnd(-.12, -.03), a: rnd(.05, .18), p: Math.random() * 6.28 });
      const defs = [['#7f9fb0', ['#a8c1cc', '#5e8294', '#d8e3e6', '#41647a'], .09, 74, .17], ['#b98a5a', ['#e2c08e', '#8a5f35', '#f0dcb8', '#6b4526'], .06, 120, .72], ['#5e7fc0', ['#9db8ea', '#3c5c9c', '#c9d8f5', '#2b457a'], .1, 52, .45]];
      planets = defs.map(([base, bands, spd, r, fx], i) => ({ tex: strip(base, bands), spd, r: r * (small() ? .6 : 1), fx, fy: [.2, .78, .5][i], depth: [.5, .8, .35][i], off: Math.random() * 512, ring: i === 1, ph: Math.random() * 6 }));
    }
    function resize() {
      dpr = Math.min(devicePixelRatio || 1, small() ? 1.25 : 1.5); W = innerWidth; H = innerHeight;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); nebula(); build(); draw(0, true);
    }
    function planet(p, t) {
      const par = p.depth, x = ((p.fx * W + t * 0.006 * (p.depth + .3)) % (W + 2 * p.r + 200)) - p.r - 100, y = p.fy * H + Math.sin(t / 5200 + p.ph) * 14 - sy * par * .25 + my * 14 * par, X = x + mx * 28 * par, r = p.r;
      ctx.save(); ctx.globalAlpha = .42; const gl = ctx.createRadialGradient(X, y, r * .8, X, y, r * 1.7); gl.addColorStop(0, 'rgba(140,180,230,.14)'); gl.addColorStop(1, 'rgba(140,180,230,0)'); ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(X, y, r * 1.7, 0, 7); ctx.fill();
      if (p.ring) { ctx.strokeStyle = 'rgba(226,192,142,.35)'; ctx.lineWidth = r * .16; ctx.beginPath(); ctx.ellipse(X, y, r * 1.75, r * .42, -.35, Math.PI, 0); ctx.stroke(); }
      ctx.beginPath(); ctx.arc(X, y, r, 0, 7); ctx.clip();
      const sw = p.tex.width, o = (p.off + t * p.spd * .02) % sw, h = r * 2, w = h * 2;  /* texture scrolls = rotation */
      for (let k = -1; k < 2; k++) ctx.drawImage(p.tex, 0, 0, sw, 256, X - r - (o / sw) * w + k * w, y - r, w, h);
      const sh = ctx.createRadialGradient(X - r * .45, y - r * .4, r * .1, X, y, r * 1.05); sh.addColorStop(0, 'rgba(255,255,255,.12)'); sh.addColorStop(.55, 'rgba(0,0,0,.15)'); sh.addColorStop(1, 'rgba(0,0,8,.82)'); ctx.fillStyle = sh; ctx.fillRect(X - r, y - r, h, h);
      ctx.restore();
      if (p.ring) { ctx.save(); ctx.strokeStyle = 'rgba(226,192,142,.45)'; ctx.lineWidth = r * .16; ctx.beginPath(); ctx.ellipse(X, y, r * 1.75, r * .42, -.35, 0, Math.PI); ctx.stroke(); ctx.restore(); }
    }
    function draw(t, still) {
      ctx.clearRect(0, 0, W, H); if (neb) { ctx.globalAlpha = .9; ctx.drawImage(neb, 0, 0, W, H); ctx.globalAlpha = 1; }
      mx += (tx - mx) * .04; my += (ty - my) * .04;
      for (const s of stars) {
        const par = [.012, .03, .06][s.z]; let x = s.x + (still ? 0 : mx * par * -300), y = (s.y - sy * [.05, .12, .22][s.z] + (still ? 0 : my * par * -300)) % H; if (y < 0) y += H;
        const tw = still ? .8 : .55 + .45 * Math.sin(t / 1000 * s.s + s.p);
        ctx.fillStyle = 'rgba(' + s.c + ',' + (tw * [.55, .8, 1][s.z]).toFixed(3) + ')'; ctx.beginPath(); ctx.arc(x, y, s.r, 0, 7); ctx.fill();
        if (s.z === 2 && tw > .85) { ctx.fillStyle = 'rgba(' + s.c + ',.12)'; ctx.beginPath(); ctx.arc(x, y, s.r * 3.2, 0, 7); ctx.fill(); }
      }
      if (!still) for (const d of dust) { d.x += d.vx; d.y += d.vy; if (d.y < -10) { d.y = H + 10; d.x = Math.random() * W; } if (d.x < -10) d.x = W + 10; if (d.x > W + 10) d.x = -10;
        const a = d.a * (.6 + .4 * Math.sin(t / 1700 + d.p)), g = ctx.createRadialGradient(d.x, d.y, 0, d.x, d.y, d.r * 3); g.addColorStop(0, 'rgba(255,220,170,' + a + ')'); g.addColorStop(1, 'rgba(255,220,170,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(d.x, d.y, d.r * 3, 0, 7); ctx.fill(); }
      planets.forEach((p) => planet(p, still ? 1000 : t));
      for (let i = shots.length - 1; i >= 0; i--) { const s = shots[i]; s.x += s.vx; s.y += s.vy; s.life -= 1; const a = Math.max(0, s.life / s.max);
        const g = ctx.createLinearGradient(s.x, s.y, s.x - s.vx * 14, s.y - s.vy * 14); g.addColorStop(0, 'rgba(255,255,255,' + a + ')'); g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.strokeStyle = g; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * 14, s.y - s.vy * 14); ctx.stroke(); if (s.life <= 0) shots.splice(i, 1); }
    }
    function frame(now) {
      if (!run) return; requestAnimationFrame(frame);
      const dt = now - last; if (dt < (small() ? 33 : 16)) return; last = now;
      if (!still(dt)) draw(now, false);
    }
    function still(dt) { nextShot -= dt; if (nextShot <= 0) { nextShot = rnd(5000, 11000); const a = rnd(.15, .5) * Math.PI, sp = rnd(11, 16); shots.push({ x: rnd(0, W * .8), y: rnd(0, H * .4), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 42, max: 42 }); } return false; }

    resize(); let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(resize, 200); });
    if (RM()) return;                                   /* reduced motion: a single still frame only */
    addEventListener('pointermove', (e) => { tx = e.clientX / W - .5; ty = e.clientY / H - .5; }, { passive: true });
    addEventListener('scroll', () => { sy = scrollY; }, { passive: true });
    document.addEventListener('visibilitychange', () => { run = !document.hidden; if (run) { last = performance.now(); requestAnimationFrame(frame); } });
    requestAnimationFrame(frame);
  }

  /* ---------------------------------------------------------------- DOM effects */
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  function splitWords(el) {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), nodes = []; while (w.nextNode()) nodes.push(w.currentNode); let i = 0;
    nodes.forEach((n) => { if (!n.nodeValue.trim()) return; const f = document.createDocumentFragment();
      n.nodeValue.split(/(\s+)/).forEach((part) => { if (!part) return; if (/^\s+$/.test(part)) { f.appendChild(document.createTextNode(' ')); return; }
        const s = document.createElement('span'); s.className = 'wd'; s.style.setProperty('--i', i++); s.textContent = part; f.appendChild(s); }); n.parentNode.replaceChild(f, n); });
    el.classList.add('wsplit'); el.setAttribute('data-split', '1');
  }
  function effects() {
    if (RM()) return;
    const heads = $$('.hero h1,.page-hero h1,.sec-head h2,.section h2:not(.no-split)'); heads.forEach((h) => { if (h.textContent.length < 90) splitWords(h); });
    $$('.hero .lead,.hero .sub,.hero .chip,.hero .cta-row,.page-hero p,.page-hero .crumbs').forEach((e, i) => { e.setAttribute('data-reveal', ''); e.style.transitionDelay = (0.25 + i * .08) + 's'; });
    const auto = '.card,.fig,.step,.tl,.lp,.defs>*,.stat,.mission,.kpi,.pillar,.feature,.faq details,.tool';
    $$(auto).forEach((el) => { if (el.hasAttribute('data-reveal') || el.closest('#results,#view-results')) return; el.setAttribute('data-reveal', ''); const sib = Array.from(el.parentNode.children).indexOf(el); el.style.transitionDelay = Math.min(sib, 7) * .07 + 's'; });
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: .12 });
    $$('[data-split],[data-reveal]').forEach((e) => { if (!e.classList.contains('in')) io.observe(e); });
    /* 3D tilt on cards and figures (fine pointers only) */
    if (matchMedia('(hover:hover) and (pointer:fine)').matches) {
      $$('.card,.fig,.hero-art,.step,.lp').forEach((el) => { if (el.closest('#view-results,.dash-results')) return; let raf = 0;
        el.classList.add('tilt');
        el.addEventListener('pointermove', (e) => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5, m = el.classList.contains('hero-art') ? 7 : 5;
          el.style.transform = 'perspective(900px) rotateX(' + (-y * m).toFixed(2) + 'deg) rotateY(' + (x * m).toFixed(2) + 'deg) translateZ(0)'; el.style.setProperty('--gx', (x + .5) * 100 + '%'); el.style.setProperty('--gy', (y + .5) * 100 + '%'); }); });
        el.addEventListener('pointerleave', () => { cancelAnimationFrame(raf); el.style.transform = ''; });
      });
      const art = document.querySelector('.hero-art'); if (art) addEventListener('pointermove', (e) => { const x = e.clientX / innerWidth - .5, y = e.clientY / innerHeight - .5; art.style.setProperty('--px', (x * 18).toFixed(1) + 'px'); art.style.setProperty('--py', (y * 14).toFixed(1) + 'px'); }, { passive: true });
    }
    /* scroll progress bar in the header */
    const bar = document.getElementById('scrollBar'); if (bar) { let t = 0; addEventListener('scroll', () => { if (t) return; t = requestAnimationFrame(() => { t = 0; const h = document.documentElement.scrollHeight - innerHeight; bar.style.transform = 'scaleX(' + (h > 0 ? scrollY / h : 0) + ')'; }); }, { passive: true }); }
    /* page transitions: fade out on same-site link clicks */
    document.addEventListener('click', (e) => { const a = e.target.closest('a[href]'); if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || a.target || a.hasAttribute('download')) return;
      const u = new URL(a.href, location.href); if (u.origin !== location.origin || (u.pathname === location.pathname && u.search === location.search) || /^\/(api|static)\//.test(u.pathname)) return;
      e.preventDefault(); document.documentElement.classList.add('leaving'); setTimeout(() => { location.href = a.href; }, 220); });
    addEventListener('pageshow', (e) => { if (e.persisted) document.documentElement.classList.remove('leaving'); });
  }
  const go = () => { cosmos(); effects(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
