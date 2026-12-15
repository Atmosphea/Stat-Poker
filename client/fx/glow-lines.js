// @ts-check
/**
 * Glowing strokes (lane A4): the one mesh behind the rough numbers, the lightning, the pour lines
 * and the tally marks. Each stroke is a polyline; every segment is a quad that turns to face the
 * camera, with a soft glow across it, drawn additively and never on the bloom layer (a4-table.md:
 * "outside the bloom"). One draw call per effect, and none while it's hidden.
 *
 * Per-vertex `aU` (0…1 along a stroke, or any value the effect wants) lets the shader show only
 * the part between `uTail` and `uHead` (the pour's running lines, the tally's strokes appearing);
 * `uWobble` / `uTau` tremble the strokes with a smooth noise (the rough numbers' fast-slow-fast).
 */
import * as THREE from 'three';

const VERT = /* glsl */ `
attribute vec3 aA;
attribute vec3 aB;
attribute vec2 aSide;   // x: 0 at A, 1 at B; y: -1 / +1 across
attribute float aU;
attribute float aAlpha;
uniform float uWidth;
uniform float uWobble;
uniform float uTau;
varying float vAcross;
varying float vU;
varying float vAlpha;
vec3 hash3(vec3 p) {
  p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)));
  return fract(sin(p) * 43758.5453) * 2.0 - 1.0;
}
vec3 wobble(vec3 p) {
  if (uWobble <= 0.0) return p;
  vec3 q = p * 0.9 + vec3(uTau * 0.7, uTau * 0.53, uTau * 0.31);
  vec3 i = floor(q), f = fract(q);
  vec3 u = f * f * (3.0 - 2.0 * f);
  vec3 a = mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), u.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), u.x), u.y);
  vec3 b = mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), u.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), u.x), u.y);
  return p + mix(a, b, u.z) * uWobble;
}
void main() {
  vec3 A = wobble(aA), B = wobble(aB);
  vec4 wa = modelMatrix * vec4(A, 1.0), wb = modelMatrix * vec4(B, 1.0);
  vec3 P = mix(wa.xyz, wb.xyz, aSide.x);
  vec3 dir = wb.xyz - wa.xyz;
  vec3 toCam = cameraPosition - P;
  vec3 side = cross(dir, toCam);
  float sl = length(side);
  side = sl > 1e-6 ? side / sl : vec3(0.0, 0.0, 1.0);
  // a little past each end so neighbouring segments overlap at the joins
  float dl = length(dir);
  vec3 along = dl > 1e-6 ? dir / dl : vec3(0.0);
  P += along * (aSide.x * 2.0 - 1.0) * uWidth * 0.5;
  P += side * aSide.y * uWidth;
  vAcross = aSide.y; vU = aU; vAlpha = aAlpha;
  gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0);
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uHead;
uniform float uTail;
uniform float uCore;
varying float vAcross;
varying float vU;
varying float vAlpha;
void main() {
  if (vU > uHead || vU < uTail) discard;
  float x = abs(vAcross);
  float glow = pow(max(0.0, 1.0 - x), 2.2);
  float core = 1.0 - smoothstep(0.0, uCore, x);
  // the head of a running line is brightest
  float head = uHead < 1.5 ? smoothstep(uHead - 0.12, uHead, vU) * 0.8 : 0.0;
  float a = (glow * 0.7 + core * 0.9) * uOpacity * vAlpha * (1.0 + head);
  gl_FragColor = vec4(uColor * a + vec3(core * a * 0.35), a);
}`;

/** @typedef {{x: number, y: number, z: number}} P3 */
/** @typedef {{pts: P3[], u0?: number, u1?: number, alpha?: number}} Stroke */

/**
 * @param {{name: string, capacity?: number, colour: string, widthCm: number, opacity?: number, core?: number}} o
 */
export function createGlowLines(o) {
  const cap = o.capacity ?? 512;
  const g = new THREE.BufferGeometry();
  const aA = new Float32Array(cap * 4 * 3), aB = new Float32Array(cap * 4 * 3), aSide = new Float32Array(cap * 4 * 2);
  const aU = new Float32Array(cap * 4), aAlpha = new Float32Array(cap * 4);
  const idx = new Uint32Array(cap * 6);
  for (let s = 0; s < cap; s++) {
    const v = s * 4;
    aSide.set([0, -1, 0, 1, 1, -1, 1, 1], v * 2);
    idx.set([v, v + 2, v + 1, v + 1, v + 2, v + 3], s * 6);
  }
  const at = (/** @type {Float32Array} */ a, /** @type {number} */ k) => new THREE.BufferAttribute(a, k).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aA', at(aA, 3)); g.setAttribute('aB', at(aB, 3)); g.setAttribute('aSide', new THREE.BufferAttribute(aSide, 2));
  g.setAttribute('aU', at(aU, 1)); g.setAttribute('aAlpha', at(aAlpha, 1));
  // a position attribute so three.js can count vertices; the shader places them from aA / aB
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(cap * 4 * 3), 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.setDrawRange(0, 0);
  const material = new THREE.ShaderMaterial({
    name: o.name,
    vertexShader: VERT, fragmentShader: FRAG,
    uniforms: {
      uColor: { value: new THREE.Color(o.colour) }, uOpacity: { value: o.opacity ?? 1 }, uWidth: { value: o.widthCm },
      uHead: { value: 2 }, uTail: { value: -1 }, uWobble: { value: 0 }, uTau: { value: 0 }, uCore: { value: o.core ?? 0.35 },
    },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.name = o.name;
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  mesh.visible = false;
  let segments = 0;

  return {
    mesh, material, uniforms: material.uniforms,
    get segments() { return segments; },
    /**
     * Replace every stroke. `u0`/`u1` set aU along the stroke (default 0…1).
     * @param {Stroke[]} strokes
     */
    set(strokes) {
      segments = 0;
      for (const st of strokes) {
        const p = st.pts, n = p.length;
        if (n < 2) continue;
        const u0 = st.u0 ?? 0, u1 = st.u1 ?? 1, al = st.alpha ?? 1;
        for (let i = 0; i < n - 1 && segments < cap; i++) {
          const a = p[i], b = p[i + 1];
          const ua = u0 + (u1 - u0) * i / (n - 1), ub = u0 + (u1 - u0) * (i + 1) / (n - 1);
          for (let k = 0; k < 4; k++) {
            const v = segments * 4 + k;
            aA[v * 3] = a.x; aA[v * 3 + 1] = a.y; aA[v * 3 + 2] = a.z;
            aB[v * 3] = b.x; aB[v * 3 + 1] = b.y; aB[v * 3 + 2] = b.z;
            aU[v] = k < 2 ? ua : ub; aAlpha[v] = al;
          }
          segments++;
        }
      }
      for (const k of ['aA', 'aB', 'aU', 'aAlpha']) /** @type {THREE.BufferAttribute} */ (g.getAttribute(k)).needsUpdate = true;
      g.setDrawRange(0, segments * 6);
      return segments;
    },
    dispose() { g.dispose(); material.dispose(); },
  };
}

/**
 * roughjs drawables → polylines (cubic béziers sampled). Lane A4.
 * @param {{sets: {type: string, ops: {op: string, data: number[]}[]}[]}} d  a roughjs Drawable
 * @param {(x: number, y: number) => P3} map  drawing units → 3D
 * @param {number} [steps] samples per curve
 * @returns {P3[][]}
 */
export function roughToPolylines(d, map, steps = 6) {
  /** @type {P3[][]} */
  const out = [];
  for (const set of d.sets) {
    if (set.type !== 'path') continue;
    /** @type {{x: number, y: number}[]} */ let cur = [];
    let x = 0, y = 0;
    const flush = () => { if (cur.length > 1) out.push(cur.map(p => map(p.x, p.y))); cur = []; };
    for (const op of set.ops) {
      if (op.op === 'move') { flush(); x = op.data[0]; y = op.data[1]; cur.push({ x, y }); }
      else if (op.op === 'lineTo') { x = op.data[0]; y = op.data[1]; cur.push({ x, y }); }
      else if (op.op === 'bcurveTo') {
        const [x1, y1, x2, y2, x3, y3] = op.data;
        for (let s = 1; s <= steps; s++) {
          const t = s / steps, mt = 1 - t;
          cur.push({ x: mt * mt * mt * x + 3 * mt * mt * t * x1 + 3 * mt * t * t * x2 + t * t * t * x3, y: mt * mt * mt * y + 3 * mt * mt * t * y1 + 3 * mt * t * t * y2 + t * t * t * y3 });
        }
        x = x3; y = y3;
      }
    }
    flush();
  }
  return out;
}
