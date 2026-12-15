// @ts-check
/**
 * The black marble's live layers (WP-02 items 71, 72; lane P): the fluid and the drawing.
 *
 *   fluid  a 256-px ping-pong field over the background plane (rg = displacement in cm, ba = velocity
 *          in cm/s). A drag splats the pointer's velocity in; each step the velocity carries itself
 *          and the displacement along (semi-Lagrangian), the displacement gathers the velocity and both
 *          relax back. The upper smoke and outline layers read the displacement, so the turbulence is
 *          pulled after the pointer like a fluid and slowly settles. It steps only while it holds
 *          something (`active`): no passes when nobody touches the marble.
 *   ink    a canvas over the plane, drawn like the old wood burning (click and drag; strokes kept in
 *          this browser only): r = the etched line, g = its fresh glow, which cools away.
 */
import * as THREE from 'three';
import C from '../config/r2p.js';
import { marbleFx } from './background.js';

const MB = C.marble;
const KEY = 'stat-poker:marble-ink';
/** WP-09 item 122 (the owner): drawn lines fade over 5 minutes, thinner and thinner; redrawn this often while any is left */
export const INK_LIFE_MS = 5 * 60_000, INK_FADE_EVERY_MS = 3000;

const QUAD_VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const STEP_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uPrev; uniform vec2 uTexel; uniform float uDt; uniform vec2 uCmPerUv;
uniform vec4 uSplat;   // x, y (uv), radius (uv), on
uniform vec2 uSplatV;  // velocity cm/s
uniform float uRelax;
varying vec2 vUv;
void main() {
  vec4 here = texture2D(uPrev, vUv);
  // carry everything back along the velocity (semi-Lagrangian)
  vec2 back = vUv - here.ba * uDt / uCmPerUv;
  vec4 s = texture2D(uPrev, back);
  vec2 vel = s.ba, disp = s.rg;
  if (uSplat.w > 0.5) {
    vec2 d = (vUv - uSplat.xy) * vec2(uCmPerUv.x / uCmPerUv.y, 1.0);
    float k = exp(-dot(d, d) / (uSplat.z * uSplat.z));
    vel += uSplatV * k;
  }
  disp += vel * uDt * 0.6;
  vel *= exp(-uDt * 2.2);
  disp *= exp(-uDt * uRelax);
  gl_FragColor = vec4(disp, vel);
}`;

/**
 * @param {{renderer: THREE.WebGLRenderer, rect: {x0: number, y0: number, w: number, h: number}, wake: (r: string) => void, keepAwake: (fn: () => boolean) => void}} o
 */
export function createMarbleFx(o) {
  const R = o.renderer, rect = o.rect;
  const W = MB.fieldPx, H = Math.round(MB.fieldPx * rect.h / rect.w);
  const opts = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping };
  let a = new THREE.WebGLRenderTarget(W, H, opts), b = new THREE.WebGLRenderTarget(W, H, opts);
  const stepMat = new THREE.ShaderMaterial({
    vertexShader: QUAD_VERT, fragmentShader: STEP_FRAG, depthTest: false, depthWrite: false,
    uniforms: { uPrev: { value: a.texture }, uTexel: { value: new THREE.Vector2(1 / W, 1 / H) }, uDt: { value: 1 / 60 }, uCmPerUv: { value: new THREE.Vector2(rect.w, rect.h) }, uSplat: { value: new THREE.Vector4(0, 0, 0.03, 0) }, uSplatV: { value: new THREE.Vector2() }, uRelax: { value: MB.fieldDecayPerS } },
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), stepMat);
  const qScene = new THREE.Scene(); qScene.add(quad);
  const qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  marbleFx.uFluidRect.value.set(rect.x0, rect.y0, rect.w, rect.h);
  /** @type {{x: number, y: number, vx: number, vy: number}|null} */ let splat = null;
  let energy = 0, steps = 0, clearNext = true;

  function clear() {
    const prev = R.getRenderTarget(), clr = R.getClearColor(new THREE.Color()), ca = R.getClearAlpha();
    for (const t of [a, b]) { R.setRenderTarget(t); R.setClearColor(0x000000, 0); R.clear(true, false, false); }
    R.setRenderTarget(prev); R.setClearColor(clr, ca);
  }
  /** @param {number} dt seconds */
  function step(dt) {
    if (clearNext) { clear(); clearNext = false; }
    const U = stepMat.uniforms;
    U.uPrev.value = a.texture; U.uDt.value = Math.min(0.05, dt);
    if (splat) {
      U.uSplat.value.set((splat.x - rect.x0) / rect.w, (splat.y - rect.y0) / rect.h, 9 / rect.h, 1);
      U.uSplatV.value.set(splat.vx * MB.pull, splat.vy * MB.pull);
      energy = 1; splat = null;
    } else U.uSplat.value.w = 0;
    const prev = R.getRenderTarget(), clr = R.getClearColor(new THREE.Color()), ca = R.getClearAlpha();
    const auto = R.autoClear; R.autoClear = false;
    R.setRenderTarget(b); R.render(qScene, qCam);
    R.setRenderTarget(prev); R.autoClear = auto; R.setClearColor(clr, ca);
    [a, b] = [b, a];
    marbleFx.uFluid.value = a.texture;
    marbleFx.uFluidOn.value = 1;
    steps++;
    // the field relaxes to nothing in a few seconds: stop stepping (and sampling) then
    energy *= Math.exp(-dt * MB.fieldDecayPerS * 0.9);
    if (energy < 0.01) { energy = 0; marbleFx.uFluidOn.value = 0; clearNext = true; }
  }

  // ── ink ───────────────────────────────────────────────────────────────────────────────
  const ppc = MB.inkPx / rect.w;
  const canvas = document.createElement('canvas');
  canvas.width = MB.inkPx; canvas.height = Math.round(rect.h * ppc);
  const g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  g.fillStyle = '#000'; g.fillRect(0, 0, canvas.width, canvas.height);
  const ink = new THREE.CanvasTexture(canvas);
  ink.colorSpace = THREE.NoColorSpace; ink.flipY = false; ink.minFilter = THREE.LinearFilter; ink.generateMipmaps = false;
  // WP-03 (GPU budget): the 5 MB ink canvas goes to the GPU only once something is drawn on it;
  // until then the shader is handed a 1 × 1 blank
  const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1); blank.needsUpdate = true;
  let inkLive = false;
  const liveInk = () => { if (inkLive) return; inkLive = true; marbleFx.uInk.value = ink; ink.needsUpdate = true; };
  marbleFx.uInk.value = blank;
  marbleFx.uInkRect.value.set(rect.x0, rect.y0 + rect.h, rect.w, rect.h);
  /** @type {{p: number[], t?: number}[]} */ let strokes = load();
  let fresh = 0, dirty = false;
  const px = (/** @type {number} */ x, /** @type {number} */ y) => [(x - rect.x0) * ppc, (rect.y0 + rect.h - y) * ppc];
  function load() { try { const d = JSON.parse(localStorage.getItem(KEY) || 'null'); return d && d.v === 1 && Array.isArray(d.s) ? d.s : []; } catch { return []; } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify({ v: 1, s: strokes.slice(-200) })); } catch { /* storage blocked */ } }
  /** WP-09 item 122: a stroke's life left (1 fresh … 0 gone over INK_LIFE_MS); strokes saved before had no time: gone */
  const lifeOf = (/** @type {{t?: number}} */ st, now = Date.now()) => (st.t ? Math.max(0, 1 - (now - st.t) / INK_LIFE_MS) : 0);
  /** @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1 @param {boolean} glow @param {number} [life] */
  function seg(x0, y0, x1, y1, glow, life = 1) {
    const [a1, b1] = px(x0, y0), [c1, d1] = px(x1, y1);
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.globalCompositeOperation = 'lighter';
    // WP-09 item 122: half as thick as before (0.32 → 0.16 cm), and thinner and fainter as it fades
    g.strokeStyle = `rgba(255,0,0,${(0.85 * (0.25 + 0.75 * life)).toFixed(3)})`; g.lineWidth = Math.max(0.5, 0.16 * ppc * (0.15 + 0.85 * life));
    g.beginPath(); g.moveTo(a1, b1); g.lineTo(c1, d1); g.stroke();
    if (glow) { g.strokeStyle = 'rgba(0,255,0,0.9)'; g.lineWidth = Math.max(1, 0.35 * ppc); g.beginPath(); g.moveTo(a1, b1); g.lineTo(c1, d1); g.stroke(); }
    g.globalCompositeOperation = 'source-over';
    dirty = true;
  }
  /** WP-09 item 122: redraw every stroke at its age (old ones dropped); every INK_FADE_EVERY_MS while any is drawn */
  function redraw() {
    const now = Date.now();
    strokes = strokes.filter(st => st === cur || lifeOf(st, now) > 0);
    g.globalCompositeOperation = 'source-over'; g.fillStyle = '#000'; g.fillRect(0, 0, canvas.width, canvas.height);
    for (const st of strokes) { const life = lifeOf(st, now); for (let i = 2; i < st.p.length; i += 2) seg(st.p[i - 2] / 10, st.p[i - 1] / 10, st.p[i] / 10, st.p[i + 1] / 10, false, life); }
    dirty = true;
    if (!strokes.length) marbleFx.uInkOn.value = 0;
  }
  /** @type {{p: number[], t?: number}|null} */ let cur = null;
  redraw();
  marbleFx.uInkOn.value = strokes.length ? 1 : 0;
  const fadeTimer = setInterval(() => { if (!strokes.length || cur) return; redraw(); if (inkLive) ink.needsUpdate = true; dirty = false; o.wake('marble:ink-fade'); if (!strokes.length) save(); }, INK_FADE_EVERY_MS);
  if (strokes.length) liveInk();
  /** cool the fresh glow: fade the green channel */
  function cool(/** @type {number} */ dt) {
    if (fresh <= 0) return;
    fresh = Math.max(0, fresh - dt);
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = `rgb(255, ${Math.round(255 * Math.exp(-dt * 1.6))}, 255)`;
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.globalCompositeOperation = 'source-over';
    dirty = true;
  }

  let lastT = performance.now();
  o.keepAwake(() => energy > 0 || fresh > 0 || !!splat);
  return {
    canvas,
    /** Per frame (the stage's scene phase). */
    update() {
      const t = performance.now(), dt = Math.min(0.05, (t - lastT) / 1000); lastT = t;
      if (energy > 0 || splat) step(dt);
      cool(dt);
      if (dirty) { if (inkLive) ink.needsUpdate = true; dirty = false; }
      return energy > 0 || fresh > 0;
    },
    /** A drag over the marble: splat its velocity (cm/s) into the fluid. @param {number} x @param {number} y @param {number} vx @param {number} vy */
    pull(x, y, vx, vy) { splat = { x, y, vx, vy }; o.wake('marble:pull'); },
    /** The pointer over the marble (the upper layers turn a little round it). @param {number} x @param {number} y @param {number} k */
    hover(x, y, k) { marbleFx.uMouse.value.set(x, y, k); },
    /** Drawing. @param {number} x @param {number} y */
    begin(x, y) { cur = { p: [Math.round(x * 10), Math.round(y * 10)], t: Date.now() }; strokes.push(cur); marbleFx.uInkOn.value = 1; liveInk(); },
    /** @param {number} x @param {number} y */
    to(x, y) {
      if (!cur) return;
      const n = cur.p.length, lx = cur.p[n - 2] / 10, ly = cur.p[n - 1] / 10;
      if (Math.hypot(x - lx, y - ly) < 0.15) return;
      seg(lx, ly, x, y, true); fresh = 2.5;
      cur.p.push(Math.round(x * 10), Math.round(y * 10));
      o.wake('marble:ink');
    },
    end() { if (cur && cur.p.length < 4) strokes.pop(); cur = null; save(); },
    clearInk() { strokes = []; save(); g.fillStyle = '#000'; g.fillRect(0, 0, canvas.width, canvas.height); dirty = true; marbleFx.uInkOn.value = 0; },
    /** GPU bytes (pass 3 accounting): the ink canvas texture and the two half-float fluid targets */
    bytes: () => (inkLive ? canvas.width * canvas.height * 4 : 4) + (steps > 0 ? 2 * W * H * 8 : 0),
    state: () => ({ energy: +energy.toFixed(3), steps, strokes: strokes.length, fresh: +fresh.toFixed(2), fluidOn: marbleFx.uFluidOn.value, field: [W, H] }),
    restore() { clearNext = true; if (inkLive) ink.needsUpdate = true; },
    dispose() { clearInterval(fadeTimer); a.dispose(); b.dispose(); stepMat.dispose(); quad.geometry.dispose(); ink.dispose(); blank.dispose(); },
  };
}
