/* planet3d.js — dependency-free WebGL planet renderer.
   Each planet is ray-traced analytically in a fragment shader (sphere + procedural noise surface,
   lighting, atmosphere glow, optional rings). No textures or external images are used. */
(function () {
  'use strict';
  const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];

  const SPECS = {
    mercury: { name: 'Mercury', kind: 0, c: ['#8a8580', '#b9b3aa', '#4d4a47', '#6e6a66'], atmo: '#aaaaaa', atmoStr: 0.0, speed: 0.1, seed: 1.3 },
    venus: { name: 'Venus', kind: 1, c: ['#e0b46c', '#f7e5b8', '#b88540', '#f3d38f'], atmo: '#ffd9a0', atmoStr: 0.7, speed: 0.06, seed: 2.1 },
    earth: { name: 'Earth', kind: 2, c: ['#3f7d3a', '#a39060', '#0a2a6b', '#2a7fc4'], atmo: '#6ab4ff', atmoStr: 1.0, speed: 0.16, seed: 3.7 },
    mars: { name: 'Mars', kind: 3, c: ['#b5532e', '#7a3a22', '#e0a070', '#f0d0b0'], atmo: '#ffb089', atmoStr: 0.3, speed: 0.15, seed: 4.2 },
    jupiter: { name: 'Jupiter', kind: 4, c: ['#d9b48a', '#f1e2c8', '#a9683e', '#c98a5a'], atmo: '#f2d9b0', atmoStr: 0.3, speed: 0.3, band: 14, storm: 0.9, seed: 5.5 },
    saturn: { name: 'Saturn', kind: 4, c: ['#e6cf9a', '#f5e8c0', '#cdb078', '#b9a064'], atmo: '#f5e3b0', atmoStr: 0.3, speed: 0.26, band: 11, storm: 0, ring: [1.25, 2.25, '#d8c79a'], tilt: 1.18, scale: 0.4, seed: 6.1 },
    uranus: { name: 'Uranus', kind: 5, c: ['#7fdde4', '#b6f1f2', '#5dbcc6', '#d8ffff'], atmo: '#9ff4ff', atmoStr: 0.6, speed: 0.12, band: 6, seed: 7.7 },
    neptune: { name: 'Neptune', kind: 5, c: ['#2447c8', '#5c8cff', '#1a2f8f', '#9db8ff'], atmo: '#6a9bff', atmoStr: 0.8, speed: 0.14, band: 9, seed: 8.3 },
    sun: { name: 'Sun', kind: 7, scale: 0.6, c: ['#ffcf5a', '#ff8a1f', '#fff1b0', '#ff5a00'], atmo: '#ffb347', atmoStr: 1.4, speed: 0.05, seed: 9.9 },
    moon: { name: 'Moon', kind: 0, c: ['#9a9a9a', '#cfcfcf', '#555555', '#777777'], atmo: '#ffffff', atmoStr: 0.0, speed: 0.1, seed: 11.1 },
    // exoplanet-style worlds used by the website (teal / violet identity of the project)
    hero: { name: 'Exoplanet', kind: 4, c: ['#c8a779', '#efe2c6', '#8c6a4a', '#b9936a'], atmo: '#e9d3a8', atmoStr: 0.5, speed: 0.22, band: 9, storm: 0.6, ring: [1.35, 2.3, '#cdbf9f'], tilt: 1.22, scale: 0.36, seed: 12.4 },
    rockyExo: { name: 'Rocky world', kind: 3, c: ['#9a6a4a', '#5e4332', '#c9a07a', '#ece4da'], atmo: '#d9a77c', atmoStr: 0.7, speed: 0.2, seed: 13.2 },
    oceanExo: { name: 'Ocean world', kind: 2, c: ['#4a7f52', '#a39a68', '#0a2f6b', '#2a7fb8'], atmo: '#8ec3ee', atmoStr: 1.0, speed: 0.18, seed: 14.9 },
    gasExo: { name: 'Gas giant', kind: 4, c: ['#b8855c', '#ead9c0', '#8a5a3c', '#cfa77e'], atmo: '#e6cfaa', atmoStr: 0.6, speed: 0.28, band: 12, storm: 0.5, seed: 15.4 },
    lava: { name: 'Lava world', kind: 6, c: ['#1b1210', '#3a2520', '#ff5a1f', '#ffd24a'], atmo: '#ff6a2a', atmoStr: 0.8, speed: 0.12, seed: 16.8 }
  };

  const VS = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
  const FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uRes; uniform float uTime,uRot,uKind,uTilt,uScale,uBand,uSeed,uAtmoStr,uRingIn,uRingOut,uRing,uStorm,uRoll;
uniform vec3 uC0,uC1,uC2,uC3,uAtmo,uRingCol; uniform vec2 uLt;
float hash(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*noise(p);p=p*2.03+vec3(1.7,9.2,3.1);a*=.5;}return s;}
void main(){
  float px=2./min(uRes.x,uRes.y);
  vec2 p=(gl_FragCoord.xy*2.-uRes)*(1./min(uRes.x,uRes.y));
  float cr=cos(uRoll),sr=sin(uRoll); p=vec2(cr*p.x-sr*p.y,sr*p.x+cr*p.y);
  float R=uScale; float len=length(p);
  vec3 L=normalize(vec3(uLt,.7));
  vec4 col=vec4(0.);
  float edge=1.-smoothstep(R-px*1.2,R,len);
  bool hit=edge>0.;
  float pz=-1e3;
  if(hit){
    float r2=min(dot(p,p),R*R-1e-5);
    float z=sqrt(R*R-r2); pz=z;
    vec3 n=vec3(p,z)/R;
    float c=cos(uRot),s0=sin(uRot);
    vec3 s=vec3(c*n.x+s0*n.z,n.y,-s0*n.x+c*n.z);
    float ct=cos(.3),st=sin(.3); s=vec3(s.x,ct*s.y-st*s.z,st*s.y+ct*s.z);
    s+=uSeed;
    vec3 base=uC0; float emis=0.; float spec=0.; vec3 emc=uC2;
    float k=uKind;
    if(k<.5){
      float h=fbm(s*4.); float cr2=smoothstep(.45,.58,fbm(s*9.));
      base=mix(uC0,uC1,h); base=mix(base,uC2,cr2*.4);
    } else if(k<1.5){
      float w=fbm(s*2.4+vec3(uTime*.02,0.,0.)); float w2=fbm(s*3.+w*2.6);
      base=mix(uC0,uC1,w2); base=mix(base,uC3,smoothstep(.5,.8,fbm(s*vec3(2.,6.,2.)+w))*.45);
    } else if(k<2.5){
      float land=fbm(s*2.1+3.); float isL=smoothstep(.5,.525,land);
      vec3 sea=mix(uC2,uC3,smoothstep(.3,.5,land));
      vec3 ground=mix(uC0,uC1,smoothstep(.35,.7,fbm(s*6.)+(1.-abs(s.y-uSeed))*0.0+(.5-abs(n.y))*.0));
      ground=mix(ground,uC1,smoothstep(.45,.0,abs(s.y-uSeed))*.5);
      base=mix(sea,ground,isL);
      float ice=smoothstep(.8,.9,abs(s.y-uSeed)+.1*fbm(s*5.)); base=mix(base,vec3(.95,.97,1.),ice);
      float cl=smoothstep(.5,.78,fbm(s*3.5+vec3(uTime*.02,0.,0.)+9.));
      base=mix(base,vec3(1.),cl*.85);
      spec=(1.-isL)*(1.-cl)*(1.-ice)*pow(max(dot(reflect(-L,n),vec3(0.,0.,1.)),0.),36.);
    } else if(k<3.5){
      float h=fbm(s*3.); float dk=smoothstep(.45,.6,fbm(s*2.+5.));
      base=mix(uC0,uC1,h); base=mix(base,uC2,dk*.55);
      float ice=smoothstep(.86,.93,abs(s.y-uSeed)+.05*h); base=mix(base,uC3,ice);
    } else if(k<4.5){
      float lat=s.y-uSeed; float warp=fbm(vec3(s.x*3.,s.y*1.5,s.z*3.)+uTime*.01);
      float b=sin((lat+warp*.22)*uBand)*.5+.5; float b2=sin((lat+warp*.12)*uBand*2.3+1.)*.5+.5;
      base=mix(mix(uC0,uC1,b),mix(uC2,uC3,b2),.35+.3*fbm(s*4.));
      vec3 sc=normalize(vec3(.6,-.28,.75)); vec3 sn=normalize(s-vec3(uSeed)); float d=length(sn-sc);
      base=mix(base,uC3*1.15,smoothstep(.24,.1,d)*uStorm);
    } else if(k<5.5){
      float lat=s.y-uSeed; float b=sin(lat*uBand+fbm(s*2.)*.8)*.5+.5;
      base=mix(uC0,uC1,b*.55+.25*fbm(s*3.)); base=mix(base,uC3,smoothstep(.62,.8,fbm(s*vec3(5.,18.,5.)))*.3);
    } else if(k<6.5){
      float f=fbm(s*3.5); float crack=1.-smoothstep(0.,.05,abs(f-.5));
      base=mix(uC0,uC1,fbm(s*8.)); emis=crack*1.3+smoothstep(.62,.8,fbm(s*2.))*.35; emc=mix(uC2,uC3,crack);
    } else {
      float g=fbm(s*8.+uTime*.05); base=mix(uC0,uC1,g);
      base=mix(base,uC2,smoothstep(.55,.8,fbm(s*3.-uTime*.03))*.5);
      base*=.5+.6*pow(n.z,.5);
    }
    float ndl=dot(n,L); float diff=smoothstep(-.12,.7,ndl);
    vec3 lit=base*(.035+1.2*diff);
    if(k>6.5) lit=base*1.35;
    lit+=emc*emis; lit+=vec3(1.,.95,.85)*spec*.8;
    float fr=pow(1.-n.z,2.6);
    lit+=uAtmo*fr*uAtmoStr*(.2+.8*smoothstep(-.3,.5,ndl))*(k>6.5?1.3:1.);
    col=vec4(lit*edge,edge);
  }
  float d=len-R;
  if(d>-px && d<.32 && uAtmoStr>0.){
    float g=exp(-max(d,0.)*(uKind>6.5?9.:16.))*uAtmoStr*.5*(uKind>6.5?1.:smoothstep(-.8,.6,dot(p/max(len,1e-4),L.xy)));
    g*=(1.-edge);
    col=vec4(col.rgb+uAtmo*g,max(col.a,min(g,1.)));
  }
  if(uRing>.5){
    float a=uTilt; float rz=-p.y*tan(a);
    vec3 q=vec3(p.x,p.y,rz); float rho=length(q)/R;
    float t=(rho-uRingIn)/(uRingOut-uRingIn);
    if(t>0. && t<1. && (!hit || rz>pz)){
      float al=smoothstep(0.,.04,t)*smoothstep(1.,.96,t);
      float bands=.5+.5*noise(vec3(t*46.,uSeed,0.))+.25*noise(vec3(t*130.,1.,uSeed));
      al*=clamp(bands*.95,0.,1.)*(1.-.85*smoothstep(.03,0.,abs(t-.62)));
      vec3 rc=uRingCol*(.55+.6*bands);
      float along=dot(q,L); vec3 v=q-along*L; float sh=(along<0. && length(v)<R)?.12:1.;
      rc*=sh;
      float rb=al*.92;
      col=vec4(rc*rb+col.rgb*(1.-rb),rb+col.a*(1.-rb));
    }
  }
  gl_FragColor=col;
}`;

  const NAMES = ['uRes', 'uTime', 'uRot', 'uKind', 'uTilt', 'uScale', 'uBand', 'uSeed', 'uAtmoStr', 'uRingIn', 'uRingOut', 'uRing', 'uStorm', 'uRoll',
    'uC0', 'uC1', 'uC2', 'uC3', 'uAtmo', 'uRingCol', 'uLt'];

  class Planet3D {
    constructor(canvas, spec, opts) {
      this.canvas = canvas; this.opts = opts || {}; this.ok = false; this.rot = 0; this.t = 0; this.vel = 0; this.drag = false;
      this.running = false; this.visible = true; this.speedMul = 1;
      const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: !!this.opts.preserve }) ||
        canvas.getContext('experimental-webgl');
      if (!gl) return;
      this.gl = gl;
      const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn('shader', gl.getShaderInfoLog(s)); return null; } return s; };
      const vs = mk(gl.VERTEX_SHADER, VS), fs = mk(gl.FRAGMENT_SHADER, FS);
      if (!vs || !fs) return;
      const pr = gl.createProgram(); gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return;
      gl.useProgram(pr); this.pr = pr;
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      this.u = {}; NAMES.forEach((n) => (this.u[n] = gl.getUniformLocation(pr, n)));
      this.ok = true; this.setSpec(spec);
      this._loop = this._loop.bind(this);
      if (this.opts.interactive) this._bindDrag();
    }
    setSpec(spec) { this.spec = typeof spec === 'string' ? SPECS[spec] : spec; }
    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, this.opts.maxDpr || 2), r = this.canvas.getBoundingClientRect();
      const w = Math.max(2, Math.round(r.width * dpr)), h = Math.max(2, Math.round(r.height * dpr));
      if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    }
    render(t, rot) {
      if (!this.ok) return; const gl = this.gl, s = this.spec, u = this.u, W = this.canvas.width, H = this.canvas.height;
      gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(u.uRes, W, H); gl.uniform1f(u.uTime, t); gl.uniform1f(u.uRot, rot); gl.uniform1f(u.uKind, s.kind);
      gl.uniform1f(u.uTilt, s.tilt || 0); gl.uniform1f(u.uScale, s.scale || 0.78); gl.uniform1f(u.uBand, s.band || 10);
      gl.uniform1f(u.uSeed, (s.seed || 0) * 0.37); gl.uniform1f(u.uAtmoStr, s.atmoStr || 0); gl.uniform1f(u.uStorm, s.storm || 0);
      gl.uniform1f(u.uRoll, s.ring ? -0.32 : 0); gl.uniform2f(u.uLt, s.light ? s.light[0] : -0.55, s.light ? s.light[1] : 0.45);
      gl.uniform1f(u.uRing, s.ring ? 1 : 0); gl.uniform1f(u.uRingIn, s.ring ? s.ring[0] : 0); gl.uniform1f(u.uRingOut, s.ring ? s.ring[1] : 0);
      gl.uniform3fv(u.uC0, hex(s.c[0])); gl.uniform3fv(u.uC1, hex(s.c[1])); gl.uniform3fv(u.uC2, hex(s.c[2])); gl.uniform3fv(u.uC3, hex(s.c[3]));
      gl.uniform3fv(u.uAtmo, hex(s.atmo)); gl.uniform3fv(u.uRingCol, hex(s.ring ? s.ring[2] : '#ffffff'));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    start() {
      if (this.running) return; this.running = true; this.last = performance.now();
      if (this.opts.pauseOffscreen !== false && 'IntersectionObserver' in window) {
        this.io = new IntersectionObserver((e) => { this.visible = e[0].isIntersecting; }, { threshold: 0 }); this.io.observe(this.canvas);
      }
      if (this.opts.resize !== false) { this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(this.canvas); this.resize(); }
      requestAnimationFrame(this._loop);
    }
    stop() { this.running = false; if (this.io) this.io.disconnect(); if (this.ro) this.ro.disconnect(); }
    _loop(now) {
      if (!this.running) return; requestAnimationFrame(this._loop);
      const dt = Math.min((now - this.last) / 1000, 0.05); this.last = now;
      if (!this.visible || document.hidden) return;
      const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!this.drag) { this.rot += (reduce ? 0 : (this.spec.speed || 0.15) * this.speedMul * dt) + this.vel; this.vel *= 0.94; }
      this.t += reduce ? 0 : dt; this.render(this.t, this.rot);
    }
    _bindDrag() {
      const c = this.canvas; let lx = 0;
      c.addEventListener('pointerdown', (e) => { this.drag = true; lx = e.clientX; c.setPointerCapture(e.pointerId); });
      c.addEventListener('pointermove', (e) => { if (!this.drag) return; const dx = e.clientX - lx; lx = e.clientX; this.rot -= dx * 0.008; this.vel = -dx * 0.0016; });
      const up = () => { this.drag = false; }; c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    }
  }

  /* ---- shared offscreen renderer: draws many small planets into 2D canvases using ONE WebGL context ---- */
  let shared = null, sharedFail = false;
  function getShared() {
    if (shared || sharedFail) return shared;
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const p = new Planet3D(c, 'earth', { preserve: true, resize: false });
    if (!p.ok) { sharedFail = true; return null; } shared = p; return p;
  }
  const thumbs = new Set(); let thumbRaf = 0, lastT = 0, tAcc = 0;
  function fallbackDraw(ctx, w, h, spec) {
    ctx.clearRect(0, 0, w, h); const r = Math.min(w, h) * 0.46;
    const g = ctx.createRadialGradient(w * 0.38, h * 0.34, r * 0.1, w / 2, h / 2, r);
    g.addColorStop(0, spec.c[1]); g.addColorStop(0.6, spec.c[0]); g.addColorStop(1, '#05060f');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(w / 2, h / 2, r, 0, 7); ctx.fill();
  }
  function drawThumb(th, t) {
    const cv = th.canvas, ctx = th.ctx, spec = th.spec, sh = getShared();
    if (!sh) { if (!th.fb) { fallbackDraw(ctx, cv.width, cv.height, spec); th.fb = true; } return; }
    const w = cv.width, h = cv.height;
    if (sh.canvas.width !== w || sh.canvas.height !== h) { sh.canvas.width = w; sh.canvas.height = h; }
    sh.setSpec(spec); sh.render(t, th.rot);
    ctx.clearRect(0, 0, w, h); ctx.drawImage(sh.canvas, 0, 0);
  }
  function thumbLoop(now) {
    thumbRaf = requestAnimationFrame(thumbLoop);
    const dt = Math.min((now - lastT) / 1000, 0.1); if (dt < 1 / 32) return; lastT = now; tAcc += dt;
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    thumbs.forEach((th) => { if (!th.visible) return; if (!reduce) th.rot += (th.spec.speed || 0.15) * dt * 1.4; drawThumb(th, tAcc); });
  }
  const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => es.forEach((e) => { const th = e.target._th; if (th) th.visible = e.isIntersecting; }), { rootMargin: '80px' }) : null;

  function attach(canvas, specName) {
    if (canvas._th) { canvas._th.spec = typeof specName === 'string' ? SPECS[specName] : specName || canvas._th.spec; drawThumb(canvas._th, tAcc); return canvas._th; }
    const spec = typeof specName === 'string' ? SPECS[specName] : (specName || SPECS[canvas.dataset.planet]);
    if (!spec) return null;
    if (!canvas.width || canvas.width < 8) { canvas.width = 240; canvas.height = 240; }
    const th = { canvas, ctx: canvas.getContext('2d'), spec, rot: Math.random() * 6, visible: true }; canvas._th = th; thumbs.add(th);
    if (io) io.observe(canvas);
    drawThumb(th, tAcc);
    if (!thumbRaf) { lastT = performance.now(); thumbRaf = requestAnimationFrame(thumbLoop); }
    return th;
  }
  function detach(canvas) { if (canvas._th) { thumbs.delete(canvas._th); if (io) io.unobserve(canvas); canvas._th = null; } }
  function scan(root) { (root || document).querySelectorAll('canvas[data-planet]').forEach((c) => attach(c, c.dataset.planet)); }
  document.addEventListener('DOMContentLoaded', () => scan());
  window.Planets = { SPECS, Planet3D, attach, detach, scan, hasWebGL: () => !!getShared() };
})();
