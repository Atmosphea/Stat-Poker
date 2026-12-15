// @ts-check
/**
 * The Pensieve in the bowl (WP-02 item 64; lane P): richer, deeper, and it reacts hard to touch.
 *
 *   surface  one disc across the bowl: three layers of slow current (domain-warped noise) seen at
 *            three depths (parallax along the view), silver wisps over a deep violet, a slow
 *            whirlpool round the centre. Every touch punches into it: a bright flash, a ring that
 *            runs out, a local whirl that drags the currents round, and a splash of colour.
 *   motes    160 points drifting in slow currents in the bowl's volume (all on the GPU: no CPU
 *            per mote); a touch blows them outward and lights them.
 *
 * Touches come from your stirring in chalice mode and from everyone else's (`potTouch`, relayed by
 * the server), so everyone sees everyone's. Two draws; it asks for frames only while a touch is
 * alive or someone is stirring (otherwise the stage's idle redraws carry the slow currents).
 */
import * as THREE from 'three';
import C from '../config/r2p.js';

const P = C.pensieve;
const N = P.touches;
/** WP-05 item 103: the gentler liquid (config r2p.pensieve gain / ringSpeed / lifeX / stirGain) */
const LIFE_MS = P.touchLife * (P.lifeX ?? 1), GAIN = P.gain ?? 1, RING = (1.3 * (P.ringSpeed ?? 1)).toFixed(3);

const COMMON = /* glsl */ `
uniform float uTime;
uniform vec4 uTouch[${N}];     // x, y (bowl cm), born (s), strength
uniform vec3 uTouchCol[${N}];
uniform float uR;              // the surface's radius (cm)
uniform float uLife;           // a touch's life (s)
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), u.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), u.x), u.y); }
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * n2(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
// every live touch: its age 0…1 and its pull at p
vec3 touchAt(vec2 p, out vec2 swirl, out float ring) {
  vec3 col = vec3(0.0); swirl = vec2(0.0); ring = 0.0;
  for (int i = 0; i < ${N}; i++) {
    vec4 t = uTouch[i];
    float age = (uTime - t.z) / uLife;
    if (t.w <= 0.0 || age < 0.0 || age > 1.0) continue;
    vec2 d = p - t.xy; float r = length(d);
    float fade = (1.0 - age) * (1.0 - age);
    // a whirl round the touch that drags the currents
    float w = exp(-r * r / (uR * uR * 0.05)) * fade * t.w;
    swirl += vec2(-d.y, d.x) / max(r, 0.3) * w * 2.2;
    // the ring that runs out from it
    // pass 2: only a click (a strong touch) sends a ring across the bowl; a move leaves a wake where it is
    float click = smoothstep(${(0.5 * GAIN).toFixed(3)}, ${(0.8 * GAIN).toFixed(3)}, t.w);
    float front = age * uR * ${RING};
    float rr = exp(-((r - front) * 2.2) * ((r - front) * 2.2)) * fade * t.w * click;
    ring += rr;
    // the flash and the colour splash
    float glow = exp(-r * r / (uR * uR * (0.012 + age * 0.06))) * t.w * t.w * (1.0 - age); // a click lights
    // the wake: a small soft light where the point passed, fading as it ages; the chain of them draws your path
    float wake = exp(-r * r / (uR * uR * (0.006 + age * 0.008))) * fade * min(t.w, ${(0.15 * GAIN).toFixed(3)}) * ${(2.0 / GAIN).toFixed(3)};
    col += uTouchCol[i] * (glow * 3.0 + wake + rr * 0.8);
  }
  return col;
}
`;

const SURF_VERT = /* glsl */ `
varying vec2 vP;
varying vec3 vView;
void main() {
  vP = position.xy;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vView = normalize(w.xyz - cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const SURF_FRAG = /* glsl */ `
${COMMON}
uniform vec3 uDeep; uniform vec3 uMist; uniform float uEnergy; uniform float uStir;
varying vec2 vP;
varying vec3 vView;
void main() {
  float r = length(vP) / uR;
  if (r > 1.0) discard;
  vec2 swirl; float ring;
  // pass 2 fix: the surface is a unit circle scaled to the liquid, so vP is in radii; touches are in cm. Measured in
  // radii, every touch was 'near' every pixel: one stir lit and ringed the whole bowl (the wash and white-outs).
  vec3 tc = touchAt(vP * uR, swirl, ring);
  float t = uTime * (0.05 + 0.12 * uEnergy + 0.1 * uStir);
  // the slow whirlpool: points turn round the centre, faster near it
  float ang = t * 1.6 / (0.35 + r);
  mat2 rot = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
  vec2 base = rot * vP / uR + swirl * 0.06;
  // three layers at three depths: each is seen shifted along the view (parallax), deeper = dimmer, slower
  vec3 col = uDeep * (0.55 + 0.25 * (1.0 - r));
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    float depth = 0.6 + fk * 0.9;
    vec2 q = base * (1.6 + fk * 0.7) + vView.xy / max(0.25, -vView.z) * depth * 0.12;
    vec2 warp = vec2(fbm(q + vec2(t * (0.7 - fk * 0.2), 1.3 * fk)), fbm(q + vec2(5.2, t * (0.5 - fk * 0.15))));
    float f = fbm(q * 1.4 + warp * 2.4 + swirl * 0.25);
    float wisp = smoothstep(0.52, 0.86, f) * (1.0 - fk * 0.28);
    float thread = pow(1.0 - abs(sin(f * 11.0 + warp.x * 4.0)), 18.0) * (0.5 - fk * 0.12);
    col += uMist * (wisp * 0.55 + thread * 0.9) * (0.45 + 0.55 * uEnergy + 0.1 * uStir); // pass 2: stirring moves the currents (t), it does not light the whole bowl
  }
  // WP-05 103: touches add light and colour locally, softly saturating (many stirs never wash the bowl out white)
  col += tc / (1.0 + 0.8 * length(tc)) + uMist * ring * 0.35 / (1.0 + ring);
  // the rim of the liquid catches the light; the centre is deepest
  col *= 0.8 + 0.4 * smoothstep(0.6, 1.0, r);
  float a = smoothstep(1.0, 0.94, r);
  gl_FragColor = vec4(col, a * 0.94);
}`;

const MOTE_VERT = /* glsl */ `
${COMMON}
attribute vec4 aSeed;   // angle, radius 0…1, height 0…1, speed
uniform float uDepth; uniform float uScale; uniform float uEnergy; uniform float uStir;
varying float vA; varying vec3 vC;
void main() {
  float t = uTime * (0.08 + 0.18 * aSeed.w) * (1.0 + 1.5 * uEnergy + uStir);
  float a = aSeed.x + t;
  float rr = (0.15 + 0.8 * aSeed.y) * uR * (0.92 + 0.08 * sin(t * 1.3 + aSeed.z * 9.0));
  vec3 p = vec3(cos(a) * rr, sin(a) * rr, aSeed.z * uDepth + 0.6 * sin(t * 0.7 + aSeed.y * 12.0));
  // touches blow motes outward and light them
  vec3 lit = vec3(0.0);
  for (int i = 0; i < ${N}; i++) {
    vec4 tt = uTouch[i];
    float age = (uTime - tt.z) / uLife;
    if (tt.w <= 0.0 || age < 0.0 || age > 1.0) continue;
    vec2 d = p.xy - tt.xy; float r = length(d);
    float push = exp(-r * r / (uR * uR * 0.12)) * (1.0 - age) * tt.w;
    p.xy += d / max(r, 0.2) * push * uR * 0.35 * sqrt(age);
    p.z += push * 2.2;
    lit += uTouchCol[i] * push * 1.1;
  }
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vA = 0.35 + 0.65 * aSeed.w + length(lit);
  vC = lit;
  gl_PointSize = (0.35 + 0.5 * aSeed.w) * uScale / max(1.0, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const MOTE_FRAG = /* glsl */ `
uniform vec3 uMist;
varying float vA; varying vec3 vC;
void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0; float r = dot(d, d);
  if (r > 1.0) discard;
  float a = exp(-r * 4.0) * vA * 0.8;
  gl_FragColor = vec4((uMist + vC) * a, a);
}`;

/**
 * @param {{parent: THREE.Object3D, now: () => number, wake: (r: string) => void}} host
 */
export function createPensieve(host) {
  const touches = Array.from({ length: N }, () => new THREE.Vector4(0, 0, -100, 0));
  const touchCol = Array.from({ length: N }, () => new THREE.Vector3());
  let next = 0;
  const uniforms = {
    uTime: { value: 0 }, uTouch: { value: touches }, uTouchCol: { value: touchCol }, uR: { value: 6 }, uLife: { value: LIFE_MS / 1000 },
    uDeep: { value: new THREE.Color('#1a0b3a') }, uMist: { value: new THREE.Color('#c9b8ff') }, uEnergy: { value: 0 }, uStir: { value: 0 },
    uDepth: { value: 3 }, uScale: { value: 400 },
  };
  const surfMat = new THREE.ShaderMaterial({ name: 'pot:pensieve', vertexShader: SURF_VERT, fragmentShader: SURF_FRAG, uniforms, transparent: true, depthWrite: false, toneMapped: false });
  const surface = new THREE.Mesh(new THREE.CircleGeometry(1, 72), surfMat);
  surface.name = 'pot:pensieve'; surface.renderOrder = 12; surface.frustumCulled = false;
  const seeds = new Float32Array(P.motes * 4);
  for (let i = 0; i < P.motes; i++) { const h = (k = 0) => { const x = Math.sin((i + 1) * (12.9898 + k * 7.13)) * 43758.5453; return x - Math.floor(x); }; seeds.set([h(0) * Math.PI * 2, h(1), h(2), h(3)], i * 4); }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P.motes * 3), 3));
  moteGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  const moteMat = new THREE.ShaderMaterial({ name: 'pot:motes', vertexShader: MOTE_VERT, fragmentShader: MOTE_FRAG, uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const motes = new THREE.Points(moteGeo, moteMat);
  motes.name = 'pot:motes'; motes.frustumCulled = false; motes.renderOrder = 16;
  const group = new THREE.Group(); group.name = 'pot:pensieve-group';
  group.add(surface, motes);
  host.parent.add(group);
  let stir = 0, stirT = 0, lastTouch = -1e9;

  const api = {
    group,
    /** Fit to a bowl: the surface at `z` (cm) with radius r; the motes fill `depth` above it. @param {number} z @param {number} r @param {number} depth */
    fit(z, r, depth) { surface.position.z = z; surface.scale.set(r, r, 1); motes.position.z = z + 0.2; uniforms.uR.value = r; uniforms.uDepth.value = depth; },
    /**
     * A touch at a bowl point (pot frame cm, x / y), strength k 0–1, in a colour.
     * @param {number} x @param {number} y @param {number} k @param {THREE.ColorRepresentation} [colour]
     */
    touch(x, y, k, colour = '#ffd59a') {
      const t = host.now() / 1000;
      touches[next].set(x, y, t, Math.max(0.03, Math.min(1.5, k)) * GAIN);
      const c = new THREE.Color(colour);
      touchCol[next].set(c.r, c.g, c.b);
      next = (next + 1) % N;
      lastTouch = host.now();
      host.wake('pensieve:touch');
    },
    /** Stirring 0–1 (chalice mode's movement) speeds the currents. @param {number} k */
    stir(k) { stirT = Math.max(0, Math.min(1, k)) * (P.stirGain ?? 1); },
    /** @param {number} k */
    energy(k) { uniforms.uEnergy.value = k; },
    /** @param {THREE.ColorRepresentation} hex */
    colour(hex) { const c = new THREE.Color(hex); uniforms.uDeep.value.copy(c).multiplyScalar(0.22); uniforms.uMist.value.copy(c).lerp(new THREE.Color('#ffffff'), 0.62); },
    /** Advance. @param {number} dt @param {{camera: THREE.PerspectiveCamera, height: number, pr: number}} v @returns {boolean} asks for frames */
    update(dt, v) {
      uniforms.uTime.value = host.now() / 1000;
      stir += (stirT - stir) * (1 - Math.exp(-dt / 700)); // WP-05 103: more damping
      uniforms.uStir.value = stir;
      uniforms.uScale.value = v.height * v.camera.projectionMatrix.elements[5] * 0.5 * v.pr;
      return host.now() - lastTouch < LIFE_MS || stir > 0.02;
    },
    /** tests */
    state: () => ({ touches: touches.filter(t => t.w > 0 && host.now() / 1000 - t.z < LIFE_MS / 1000).length, stir: +stir.toFixed(3), z: +surface.position.z.toFixed(2), r: +surface.scale.x.toFixed(2) }),
    dispose() { host.parent.remove(group); surface.geometry.dispose(); surfMat.dispose(); moteGeo.dispose(); moteMat.dispose(); },
  };
  return api;
}
