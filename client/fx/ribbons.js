// @ts-check
/**
 * Bowl ribbons (the owner, table.md "Bowl": 40–80 swirling ribbons, violet #7a3cff, airy and stringy;
 * they speed up and brighten as the countdown falls). Lane A4.
 *
 * Instanced: one strip geometry (points × 2 vertices) drawn once per ribbon. Each ribbon's head is
 * advected on the CPU through a curl-noise field plus a swirl round the bowl's axis, held inside
 * the bowl's volume; its trail (the last `points` head positions) lives in a float DataTexture
 * (ribbons × points) that the vertex shader reads by instance and point. One draw call; the CPU
 * work is `count` noise curls a frame.
 *
 * `setEnergy(k)` 0–1: speed and brightness. `setColour(hex)`. `burst()`: the draw — every head
 * shoots up and out of the top, then they drift back down.
 */
import * as THREE from 'three';
import A4 from '../config/a4.js';
import { rng } from '../kit/util/rng.js';
import { COLOURS } from '../../shared/config.js';

const VERT = /* glsl */ `
uniform sampler2D uTrail;
uniform vec2 uTrailSize;      // points, ribbons
uniform float uWidth;
attribute float aRibbon;      // instanced: which ribbon
attribute vec2 aStrip;        // x: point index 0…points-1, y: -1 / +1 across
varying float vAlong;
varying float vAcross;
varying float vSeed;
vec3 trail(float i) {
  return texture2D(uTrail, vec2((i + 0.5) / uTrailSize.x, (aRibbon + 0.5) / uTrailSize.y)).xyz;
}
void main() {
  float i = aStrip.x;
  vec3 p = trail(i);
  vec3 q = trail(min(i + 1.0, uTrailSize.x - 1.0));
  vec3 r = trail(max(i - 1.0, 0.0));
  vec3 dir = q - r;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vec3 wdir = mat3(modelMatrix) * dir;
  vec3 side = cross(wdir, cameraPosition - wp.xyz);
  float sl = length(side);
  side = sl > 1e-6 ? side / sl : vec3(0.0, 0.0, 1.0);
  float along = i / (uTrailSize.x - 1.0);            // 0 = head
  float w = uWidth * (1.0 - along * 0.75) * (0.6 + 0.4 * fract(aRibbon * 0.618));
  wp.xyz += side * aStrip.y * w;
  vAlong = along; vAcross = aStrip.y; vSeed = fract(aRibbon * 0.381);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying float vAlong;
varying float vAcross;
varying float vSeed;
void main() {
  float across = pow(1.0 - abs(vAcross), 1.6);
  float fade = (1.0 - vAlong) * smoothstep(0.0, 0.08, vAlong + 0.02);
  float a = across * fade * uAlpha * (0.55 + 0.45 * vSeed);
  vec3 c = mix(uColor, vec3(1.0), 0.18 * across * (1.0 - vAlong));
  gl_FragColor = vec4(c * a, a);
}`;

/** 3D value noise and its curl (CPU). */
function makeNoise(/** @type {() => number} */ rand) {
  const P = new Uint8Array(512), G = new Float32Array(256);
  for (let i = 0; i < 256; i++) { P[i] = i; G[i] = rand() * 2 - 1; }
  for (let i = 255; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [P[i], P[j]] = [P[j], P[i]]; }
  for (let i = 0; i < 256; i++) P[i + 256] = P[i];
  const h = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) => G[P[P[P[x & 255] + (y & 255)] + (z & 255)]];
  const s = (/** @type {number} */ t) => t * t * (3 - 2 * t);
  /** @param {number} x @param {number} y @param {number} z */
  const n = (x, y, z) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const xf = s(x - xi), yf = s(y - yi), zf = s(z - zi);
    const l = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ t) => a + (b - a) * t;
    return l(l(l(h(xi, yi, zi), h(xi + 1, yi, zi), xf), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), xf), yf),
      l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), xf), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), xf), yf), zf);
  };
  const e = 0.35;
  /** curl of (n(p), n(p+off1), n(p+off2)) @param {number} x @param {number} y @param {number} z @param {number[]} out */
  const curl = (x, y, z, out) => {
    const a = (/** @type {number} */ X, /** @type {number} */ Y, /** @type {number} */ Z) => n(X, Y, Z);
    const b = (/** @type {number} */ X, /** @type {number} */ Y, /** @type {number} */ Z) => n(X + 31.4, Y + 17.2, Z + 9.7);
    const c = (/** @type {number} */ X, /** @type {number} */ Y, /** @type {number} */ Z) => n(X - 12.9, Y + 47.3, Z - 23.1);
    const dcdy = (c(x, y + e, z) - c(x, y - e, z)), dbdz = (b(x, y, z + e) - b(x, y, z - e));
    const dadz = (a(x, y, z + e) - a(x, y, z - e)), dcdx = (c(x + e, y, z) - c(x - e, y, z));
    const dbdx = (b(x + e, y, z) - b(x - e, y, z)), dady = (a(x, y + e, z) - a(x, y - e, z));
    out[0] = (dcdy - dbdz) / (2 * e); out[1] = (dadz - dcdx) / (2 * e); out[2] = (dbdx - dady) / (2 * e);
  };
  return { n, curl };
}

/**
 * @param {{anim: import('./animator.js').Animator, bowl: {centre: number[], innerRadiusCm: number, depthCm: number}}} host
 */
export function createRibbons(host) {
  const R = A4.ribbons;
  const count = Math.max(40, Math.min(80, R.count)), pts = R.points;
  const rand = rng.fork();
  const noise = makeNoise(() => rand.next());
  const data = new Float32Array(pts * count * 4);
  const tex = new THREE.DataTexture(data, pts, count, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;

  // the strip: pts × 2 vertices, instanced per ribbon
  const strip = new THREE.PlaneGeometry(1, 1, pts - 1, 1);
  const base = new THREE.InstancedBufferGeometry();
  const sAttr = new Float32Array(pts * 2 * 2);
  for (let row = 0; row < 2; row++) for (let i = 0; i < pts; i++) { const v = row * pts + i; sAttr[v * 2] = i; sAttr[v * 2 + 1] = row === 0 ? 1 : -1; }
  base.setIndex(strip.getIndex());
  base.setAttribute('position', strip.getAttribute('position'));
  base.setAttribute('aStrip', new THREE.BufferAttribute(sAttr, 2));
  base.setAttribute('aRibbon', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count }, (_, i) => i), 1));
  base.instanceCount = count;
  const material = new THREE.ShaderMaterial({
    name: 'pot:ribbons', vertexShader: VERT, fragmentShader: FRAG,
    uniforms: { uTrail: { value: tex }, uTrailSize: { value: new THREE.Vector2(pts, count) }, uWidth: { value: R.width }, uColor: { value: new THREE.Color(COLOURS.bowlDefault) }, uAlpha: { value: R.alpha0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
  });
  const mesh = new THREE.Mesh(base, material);
  mesh.name = 'pot:ribbons';
  mesh.frustumCulled = false;
  mesh.renderOrder = 15;

  const [cx, cy, cz] = host.bowl.centre;
  const rIn = host.bowl.innerRadiusCm * 0.82, depth = host.bowl.depthCm;
  // heads: position and a little velocity of their own
  const heads = Array.from({ length: count }, () => {
    const a = rand.next() * Math.PI * 2, r = Math.sqrt(rand.next()) * rIn;
    return { x: Math.cos(a) * r, y: Math.sin(a) * r, z: (rand.next() - 0.2) * depth * 0.8, vz: 0, w: 0.6 + rand.next() * 0.8 };
  });
  // fill each trail with its head so it grows out
  for (let r = 0; r < count; r++) for (let i = 0; i < pts; i++) { const o = (r * pts + i) * 4, h = heads[r]; data[o] = cx + h.x; data[o + 1] = cy + h.y; data[o + 2] = cz + h.z; data[o + 3] = 1; }

  let energy = 0, shown = 1, burstK = 0, time = 0, steps = 0;
  const c3 = [0, 0, 0];
  /** @param {number} dt ms */
  function step(dt) {
    const s = dt / 1000;
    time += s;
    const speed = R.speed0 + (R.speed1 - R.speed0) * energy;
    const swirl = R.swirl0 + (R.swirl1 - R.swirl0) * energy;
    const ns = R.noiseScale, drift = time * R.noiseDrift;
    for (let r = 0; r < count; r++) {
      const h = heads[r];
      noise.curl(h.x * ns, h.y * ns, h.z * ns + drift, c3);
      const rr = Math.hypot(h.x, h.y) || 1e-3;
      // swirl round the axis + the curl field
      let vx = c3[0] * speed - h.y / rr * swirl * rr * h.w;
      let vy = c3[1] * speed + h.x / rr * swirl * rr * h.w;
      let vz = c3[2] * speed * 0.6 + h.vz;
      // stay in the bowl: pulled back in past the wall and the floor / rim
      const wall = rIn * Math.sqrt(Math.max(0.15, 1 - Math.max(0, -h.z) / depth));
      if (rr > wall) { vx -= h.x / rr * (rr - wall) * 6; vy -= h.y / rr * (rr - wall) * 6; }
      if (burstK <= 0) { if (h.z > 1.6) vz -= (h.z - 1.6) * 5; if (h.z < -depth * 0.85) vz += (-depth * 0.85 - h.z) * 5; }
      h.x += vx * s; h.y += vy * s; h.z += vz * s;
      h.vz *= Math.exp(-s * 1.4);
    }
    if (burstK > 0) burstK = Math.max(0, burstK - s / 1.4);
    // shift trails (one point a step) and write the heads
    for (let r = 0; r < count; r++) {
      const o = r * pts * 4;
      data.copyWithin(o + 4, o, o + (pts - 1) * 4);
      const h = heads[r];
      data[o] = cx + h.x; data[o + 1] = cy + h.y; data[o + 2] = cz + h.z;
    }
    tex.needsUpdate = true;
    material.uniforms.uAlpha.value = (R.alpha0 + (R.alpha1 - R.alpha0) * energy) * shown;
    steps++;
  }
  let acc = 0;
  host.anim.loop((dt) => {
    if (!mesh.visible) return false;
    // a fixed 30 Hz step keeps the trails the same length at any frame rate
    acc += Math.min(dt, 100);
    while (acc >= 33.3) { step(33.3); acc -= 33.3; }
    // render on demand: at rest the ribbons drift at the idle redraw rate; they ask for every frame
    // only while the countdown energises them or the draw bursts them out
    return energy > 0.001 || burstK > 0;
  }, 'p:ribbons');

  return {
    mesh, count,
    get energy() { return energy; },
    get steps() { return steps; },
    /** @param {number} k 0–1 */
    setEnergy(k) { energy = Math.max(0, Math.min(1, Number(k) || 0)); material.uniforms.uAlpha.value = (R.alpha0 + (R.alpha1 - R.alpha0) * energy) * shown; },
    /** @param {string} hex */
    setColour(hex) { material.uniforms.uColor.value.set(hex || COLOURS.bowlDefault); },
    /** The draw: swirl and shoot up out of the top. @returns {Promise<void>} */
    burst() {
      burstK = 1;
      for (const h of heads) h.vz += 14 + rand.next() * 10;
      return host.anim.run(600, () => {}, 'ribbons-burst');
    },
    /** advance by hand (tests, headless) @param {number} ms */
    advance(ms) { for (let t = 0; t < ms; t += 33.3) step(33.3); },
    dispose() { base.dispose(); strip.dispose(); material.dispose(); tex.dispose(); },
  };
}
