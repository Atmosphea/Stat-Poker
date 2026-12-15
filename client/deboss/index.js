// @ts-check
/**
 * Deboss height maps (the owner, table.md Deboss). Lane A5.
 *
 * One 512 × 160 layer per installation in a WebGL2 array render target (8 layers, one texture
 * unit for the mat shader). Pressing text into a layer:
 *   1. the text is drawn on a canvas: the stat name in Grenze Gotisch, the number in IM Fell
 *      English SC, each shrunk to fit the panel
 *   2. on the GPU, jump flooding finds every pixel's nearest inside and outside pixel (one pass
 *      to seed, nine to flood: 256, 128 … 1 px), giving a signed distance to the letter edges
 *   3. the distance is shaped into pressed fabric: fully down inside the strokes, a rounded
 *      shoulder `shoulderPx` wide, and a faint raised rim of cloth pushed out beside it
 *      (R = pressed 0–1, G = rim 0–1)
 * Hidden panels (other players' numbers) never come here: the mat shader fills the same
 * fixed-size panel with curl noise, so nothing about the number reaches the GPU.
 *
 * Draws are queued and run at most `perFrame` a frame (eight presses at once stay inside the
 * frame budget).
 */
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import A5 from '../config/a5.js';
import { TABLE } from '../../shared/config.js';
import { splitDeboss } from '../materials/timeline.js';

export const PANEL_W = TABLE.debossMapPx[0];
export const PANEL_H = TABLE.debossMapPx[1];
export const LAYERS = 9;
/** WP-01 item 15 (lane R1-S): layer 8 holds the drawn stat's name alone, carved big around the chalice. */
export const NAME_LAYER = 8;
/** Texts for the name layer start with this mark: drawn as one big line, no number. */
export const NAME_MARK = '\u0001';

const QUAD_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// seeds: RG = this pixel if inside a stroke, BA = this pixel if outside (−1 = none)
const SEED_FRAG = /* glsl */ `
uniform sampler2D uText;
varying vec2 vUv;
void main() {
  float a = texture2D(uText, vUv).r;
  vec2 px = floor(gl_FragCoord.xy);
  gl_FragColor = a > 0.5 ? vec4(px, -1.0, -1.0) : vec4(-1.0, -1.0, px);
}
`;

const JFA_FRAG = /* glsl */ `
uniform sampler2D uSrc;
uniform float uStep;
uniform vec2 uSize;
varying vec2 vUv;
void main() {
  vec2 me = floor(gl_FragCoord.xy);
  vec4 best = vec4(-1.0);
  float dIn = 1e9, dOut = 1e9;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 at = me + vec2(float(x), float(y)) * uStep;
    if (at.x < 0.0 || at.y < 0.0 || at.x >= uSize.x || at.y >= uSize.y) continue;
    vec4 s = texture2D(uSrc, (at + 0.5) / uSize);
    if (s.x >= 0.0) { float d = distance(me, s.xy); if (d < dIn) { dIn = d; best.xy = s.xy; } }
    if (s.z >= 0.0) { float d = distance(me, s.zw); if (d < dOut) { dOut = d; best.zw = s.zw; } }
  }
  gl_FragColor = best;
}
`;

const SHAPE_FRAG = /* glsl */ `
uniform sampler2D uSrc;
uniform vec2 uSize;
uniform float uShoulder;
varying vec2 vUv;
void main() {
  vec2 me = floor(gl_FragCoord.xy);
  vec4 s = texture2D(uSrc, (me + 0.5) / uSize);
  // distance to the nearest inside pixel (0 inside) and to the nearest outside pixel (0 outside)
  float toIn = s.x >= 0.0 ? distance(me, s.xy) : 1e4;
  float toOut = s.z >= 0.0 ? distance(me, s.zw) : 1e4;
  float sd = toIn > 0.5 ? toIn - 0.5 : -(toOut - 0.5); // > 0 outside the strokes
  float pressed = 1.0 - smoothstep(-uShoulder * 0.55, uShoulder * 0.45, sd);
  // a rounded floor: the very middle of a thick stroke sinks a little further
  pressed *= 0.9 + 0.1 * smoothstep(0.0, uShoulder * 1.5, -sd);
  float rim = sd > 0.0 ? exp(-pow((sd - uShoulder * 0.7) / (uShoulder * 0.6), 2.0)) : 0.0;
  gl_FragColor = vec4(pressed, rim, 0.0, 1.0);
}
`;

/** Fit a font size so `text` spans at most `maxW` px. @param {CanvasRenderingContext2D} g @param {string} text @param {(px: number) => string} font @param {number} px @param {number} maxW */
function fit(g, text, font, px, maxW) {
  let size = px;
  for (let i = 0; i < 12; i++) { g.font = font(size); const w = g.measureText(text).width; if (w <= maxW) break; size *= Math.max(0.6, maxW / w * 0.98); }
  g.font = font(size);
  return size;
}

/**
 * Draw a deboss text on a 512 × 160 canvas (white strokes on black). Exported for tests.
 * @param {HTMLCanvasElement | OffscreenCanvas} c @param {string} text
 */
export function drawText(c, text) {
  const P = A5.panel;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  g.fillStyle = '#000'; g.fillRect(0, 0, PANEL_W, PANEL_H);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  const maxW = PANEL_W * 0.9;
  if (text.startsWith(NAME_MARK)) { // WP-01 item 15: the stat name alone, as big as it fits
    const name = text.slice(1).trim();
    const nameFont = (/** @type {number} */ px) => P.nameFont.replace('{px}', px.toFixed(1));
    const ns = fit(g, name, nameFont, PANEL_H * 0.78, PANEL_W * 0.94);
    g.fillText(name, PANEL_W / 2, PANEL_H / 2 + ns * 0.3);
    return;
  }
  const { name, number } = splitDeboss(text);
  const numFont = (/** @type {number} */ px) => `${px.toFixed(1)}px ${P.numberFont}`;
  const nameFont = (/** @type {number} */ px) => P.nameFont.replace('{px}', px.toFixed(1));
  if (name) {
    const ns = fit(g, name, nameFont, PANEL_H * P.nameFrac, maxW);
    g.fillText(name, PANEL_W / 2, PANEL_H * 0.06 + ns * 0.8);
    const s = fit(g, number, numFont, PANEL_H * P.numberFrac, maxW);
    g.fillText(number, PANEL_W / 2, PANEL_H * 0.92 - s * 0.05);
  } else {
    const s = fit(g, number, numFont, PANEL_H * 0.78, maxW);
    g.fillText(number, PANEL_W / 2, PANEL_H / 2 + s * 0.33);
  }
}

/**
 * @param {THREE.WebGLRenderer} renderer
 * @param {{perFrame?: number}} [o]
 */
export function createDebossMaps(renderer, o = {}) {
  const perFrame = o.perFrame ?? A5.panel.perFrame ?? 2;
  const target = new THREE.WebGLArrayRenderTarget(PANEL_W, PANEL_H, LAYERS, { depthBuffer: false, type: THREE.UnsignedByteType, format: THREE.RGBAFormat });
  target.texture.minFilter = THREE.LinearFilter; target.texture.magFilter = THREE.LinearFilter;
  target.texture.generateMipmaps = false;
  target.texture.name = 'deboss.height';
  const rtOpts = { depthBuffer: false, type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false };
  let ping = new THREE.WebGLRenderTarget(PANEL_W, PANEL_H, rtOpts);
  let pong = new THREE.WebGLRenderTarget(PANEL_W, PANEL_H, rtOpts);
  const canvas = document.createElement('canvas');
  canvas.width = PANEL_W; canvas.height = PANEL_H;
  const textTex = new THREE.CanvasTexture(canvas);
  textTex.colorSpace = THREE.NoColorSpace; textTex.generateMipmaps = false; textTex.minFilter = THREE.NearestFilter; textTex.magFilter = THREE.NearestFilter;
  const size = new THREE.Vector2(PANEL_W, PANEL_H);
  const seed = new THREE.ShaderMaterial({ vertexShader: QUAD_VERT, fragmentShader: SEED_FRAG, uniforms: { uText: { value: textTex } }, depthTest: false, depthWrite: false });
  const jfa = new THREE.ShaderMaterial({ vertexShader: QUAD_VERT, fragmentShader: JFA_FRAG, uniforms: { uSrc: { value: null }, uStep: { value: 1 }, uSize: { value: size } }, depthTest: false, depthWrite: false });
  const shape = new THREE.ShaderMaterial({ vertexShader: QUAD_VERT, fragmentShader: SHAPE_FRAG, uniforms: { uSrc: { value: null }, uSize: { value: size }, uShoulder: { value: A5.panel.shoulderPx } }, depthTest: false, depthWrite: false });
  const quad = new FullScreenQuad(seed);

  /** @type {Map<number, string>} the text pressed into each layer (redrawn after a context restore) */
  const texts = new Map();
  /** @type {{seat: number, text: string, done: () => void}[]} */
  const queue = [];
  let fontsOk = false, busy = false;
  const stats = { draws: 0, lastMs: 0, maxMs: 0 };

  async function fonts() {
    if (fontsOk || typeof document === 'undefined' || !document.fonts) return;
    try {
      await Promise.race([
        Promise.all([document.fonts.load(`80px ${A5.panel.numberFont}`, '0123456789,'), document.fonts.load(A5.panel.nameFont.replace('{px}', '40'), 'Boars killed')]),
        new Promise(r => setTimeout(r, 1500)),
      ]);
    } catch { /* system fallback fonts */ }
    fontsOk = true;
  }

  /** Render one text into its layer now. @param {number} seat @param {string} text */
  function render(seat, text) {
    const t0 = performance.now();
    drawText(canvas, text);
    textTex.needsUpdate = true;
    const prev = renderer.getRenderTarget();
    const prevAuto = renderer.autoClear;
    renderer.autoClear = false;
    quad.material = seed;
    renderer.setRenderTarget(ping); quad.render(renderer);
    for (let step = A5.panel.floodStartPx ?? 256; step >= 1; step >>= 1) {
      jfa.uniforms.uSrc.value = ping.texture; jfa.uniforms.uStep.value = step;
      quad.material = jfa;
      renderer.setRenderTarget(pong); quad.render(renderer);
      const t = ping; ping = pong; pong = t;
    }
    shape.uniforms.uSrc.value = ping.texture;
    quad.material = shape;
    renderer.setRenderTarget(target, seat); quad.render(renderer);
    renderer.setRenderTarget(prev);
    renderer.autoClear = prevAuto;
    const ms = performance.now() - t0;
    stats.draws++; stats.lastMs = ms; stats.maxMs = Math.max(stats.maxMs, ms);
  }

  return {
    target,
    texture: target.texture,
    stats,
    /** Queue text for a seat's layer; resolves when it is drawn. @param {number} seat @param {string} text */
    draw(seat, text) {
      texts.set(seat, text);
      for (let i = queue.length - 1; i >= 0; i--) if (queue[i].seat === seat) { queue[i].done(); queue.splice(i, 1); }
      return new Promise(resolve => { queue.push({ seat, text, done: () => resolve(undefined) }); });
    },
    /** Whether draws are waiting. */
    pending: () => queue.length > 0,
    /** Run queued draws (call once a frame, before the scene renders). */
    async pump() {
      if (!queue.length || busy) return;
      if (!fontsOk) { busy = true; try { await fonts(); } finally { busy = false; } }
      for (let i = 0; i < perFrame && queue.length; i++) {
        const job = /** @type {{seat: number, text: string, done: () => void}} */ (queue.shift());
        render(job.seat, job.text);
        job.done();
      }
    },
    /** Draw everything again (after a WebGL context restore). */
    restore() { for (const [seat, text] of texts) { if (!queue.some(q => q.seat === seat)) queue.push({ seat, text, done: () => {} }); } },
    /** GPU bytes: the 9 layers (RGBA8) and the two flood targets (RGBA16F). */
    bytes: () => PANEL_W * PANEL_H * (LAYERS * 4 + 2 * 8),
    dispose() { target.dispose(); ping.dispose(); pong.dispose(); textTex.dispose(); seed.dispose(); jfa.dispose(); shape.dispose(); quad.dispose(); },
  };
}
