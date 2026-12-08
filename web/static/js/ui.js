/* ui.js — shared behaviour: navigation menu, scroll reveal, counters, copy buttons, TOC highlight, toasts, API helper. */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const reduce = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } } };

  function toast(msg, type) {
    const box = $('#toasts'); if (!box) return; const t = document.createElement('div'); t.className = 'toast ' + (type || 'ok'); t.textContent = msg; box.appendChild(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, 4200);
  }

  /* session id lives in localStorage; it contains no personal data */
  let sid = store.get('exo_sid'); if (!sid) { sid = 's' + Math.random().toString(36).slice(2, 12) + Date.now().toString(36); store.set('exo_sid', sid); }
  async function api(path, opt) {
    opt = opt || {}; const init = { method: opt.method || (opt.body ? 'POST' : 'GET'), headers: { 'X-Session': sid } };
    if (opt.body) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opt.body); }
    let r; try { r = await fetch(path, init); } catch (e) { const err = new Error('Could not reach the server. Is it running?'); err.code = 'network'; throw err; }
    let d = null; try { d = await r.json(); } catch (e) { /* not JSON */ }
    if (!r.ok) { const err = new Error((d && d.message) || 'Request failed (' + r.status + ')'); err.code = (d && d.error) || r.status; err.data = d; throw err; }
    return d;
  }

  function header() {
    const btn = $('#menuBtn'), scrim = $('#menuScrim'); if (!btn) return;
    const close = () => { document.body.classList.remove('menu-open'); btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-label', 'Open menu'); };
    btn.addEventListener('click', () => { const o = document.body.classList.toggle('menu-open'); btn.setAttribute('aria-expanded', o); btn.setAttribute('aria-label', o ? 'Close menu' : 'Open menu'); });
    scrim.addEventListener('click', close);
    addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); $$('.has-dd.open').forEach((d) => d.classList.remove('open')); } });
    $$('.has-dd > button').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); const li = b.parentElement, o = !li.classList.contains('open'); $$('.has-dd.open').forEach((d) => d.classList.remove('open')); li.classList.toggle('open', o); b.setAttribute('aria-expanded', o); }));
    document.addEventListener('click', (e) => { if (!e.target.closest('.has-dd')) $$('.has-dd.open').forEach((d) => d.classList.remove('open')); if (e.target.closest('.nav-links a')) close(); });
  }

  function countUp(el) {
    const to = parseFloat(el.dataset.count), dec = +(el.dataset.dec || 0), pre = el.dataset.prefix || '', suf = el.dataset.suffix || ''; if (isNaN(to)) return;
    const fmt = (v) => pre + v.toLocaleString(undefined, { minimumFractionDigits: dec, maximumFractionDigits: dec }) + suf;
    if (reduce()) { el.textContent = fmt(to); return; } const t0 = performance.now(), dur = 900;
    (function step(now) { const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(to * e); if (k < 1) requestAnimationFrame(step); })(t0);
  }
  function reveal() {
    const els = $$('[data-reveal]');
    if (!('IntersectionObserver' in window)) { els.forEach((e) => e.classList.add('in')); return; }
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.08, rootMargin: '0px 0px -4% 0px' });
    els.forEach((e) => io.observe(e));
  }

  function misc() {
    $$('.prose pre').forEach((p) => { const b = document.createElement('button'); b.className = 'copy-btn'; b.type = 'button'; b.textContent = 'Copy'; b.addEventListener('click', async () => { try { await navigator.clipboard.writeText($('code', p).innerText); b.textContent = 'Copied'; } catch (e) { b.textContent = 'Press Ctrl+C'; } setTimeout(() => (b.textContent = 'Copy'), 1600); }); p.appendChild(b); });
    const toc = $$('.toc a'); if (toc.length) { const map = toc.map((a) => ({ a, el: document.getElementById(a.getAttribute('href').slice(1)) })).filter((x) => x.el);
      const upd = () => { let cur = map[0]; map.forEach((m) => { if (m.el.getBoundingClientRect().top < 140) cur = m; }); toc.forEach((a) => a.classList.toggle('active', cur && a === cur.a)); }; addEventListener('scroll', upd, { passive: true }); upd(); }
  }

  window.UI = { $, $$, toast, api, store, reduce, countUp, sid };
  window.toast = toast; window.api = api;
  /* logo intro: shown once per browser session, never longer than about a second */
  function intro() {
    const el = $('#logoIntro'); if (!el) return; const t0 = performance.now();
    const hide = () => { el.classList.add('out'); setTimeout(() => el.remove(), 450); try { sessionStorage.setItem('exo_intro', '1'); } catch (e) { /* storage blocked */ } document.documentElement.classList.remove('intro'); };
    const go = () => setTimeout(hide, Math.max(0, 900 - (performance.now() - t0)));
    if (document.readyState === 'complete') go(); else addEventListener('load', go, { once: true }); setTimeout(hide, 2500);
  }
  const init = () => { intro(); header(); reveal(); misc(); if (location.hash && $(location.hash)) setTimeout(() => $(location.hash).scrollIntoView(), 150); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
