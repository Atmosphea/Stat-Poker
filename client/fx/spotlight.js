// @ts-check
/**
 * The Spotlight, redrawn (WP-05 item 104; lane P). the owner: "it comes from behind you, with no circle in the
 * centre, onto your mat slice, from two almond-shaped sources that open into two big overlapping (Venn) rays
 * on the mat, like two eyes you can't quite see: two cones."
 *
 * Per lit seat, ONE mesh holds everything, in two draws (the beams and sources; the pools, which lighten the cloth):
 *   - two almond (vesica) sources, high up and behind the seat, side by side like a pair of eyes, faint;
 *   - two cones of light from them, soft at their edges, brightening toward the mat;
 *   - on the mat slice, two long overlapping pools (the Venn), the lens where they overlap the brightest;
 *     no disc in the middle of the section.
 * Brightness follows the seat's money: the server's `snap.seats[i].spot` (item 85) when it has one, else your
 * share of the richest seat's money (as lane R1-S's light did). Other seats whose `spot` is on get theirs.
 *
 * Cost: when no light is on and none is fading, the frame hook returns at once and nothing is drawn (the
 * meshes are hidden; no lights are added: the old light's SpotLight and glint PointLight are kept at the same
 * count so no material recompiles). A light never keeps the stage awake except while it fades.
 *
 * Same API as client/table/spotlight.js (`createSpotlight(ctx, o)` → {spot, glint, state, tick, dispose}),
 * so lane C can switch its import; until then client/lanes/r2p.js swaps it in.
 */
import * as THREE from 'three';
import { KNUTS, TABLE } from '../../shared/config.js';
import { toTable } from '../../shared/layout.js';
import R1S from '../config/r1s.js';

const value = (/** @type {any} */ c) => (c ? (c.G ?? 0) * KNUTS.G + (c.S ?? 0) * KNUTS.S + (c.K ?? 0) * KNUTS.K : 0);

/** Money → 0–1: this seat's money over the richest seat's (none / all zero → 1). Pure. @param {any[]} seats @param {number} seat */
export function moneyShare(seats, seat) {
  const money = (seats ?? []).map(s => (s ? value(s.towers) + value(s.staged) : 0));
  const top = Math.max(0, ...money);
  if (!(top > 0)) return 1;
  return Math.max(0, Math.min(1, (money[seat] ?? 0) / top));
}

/** The light's shape for a seat axis (table cm). Pure: tested. */
export const SHAPE = Object.freeze({
  /** the two sources: this far out along the seat's axis (behind the seat), this high, this far apart (each side) */
  srcD: TABLE.pointR + 48, srcZ: 96, srcLat: 13,
  /** the almonds' size (cm): long axis across, short axis up */
  almondW: 9, almondH: 4.2,
  /** the pools on the mat: their centres along the axis and to each side; radii along / across the axis */
  // WP-06 item 5: the pools sit further apart, so the two circles and their lens read as two, not one blob
  poolD: 40, poolLat: 10.5, poolAlong: 23, poolAcross: 13,
  /** the cones' radius at the source */
  apexR: 2.2,
});

/**
 * Where a seat's sources and pools are (table cm). Pure.
 * @param {number} axis the seat's angle (radians)
 * @returns {{src: {x: number, y: number, z: number}[], pool: {x: number, y: number}[], along: {x: number, y: number}, across: {x: number, y: number}}}
 */
export function lightShape(axis) {
  const S = SHAPE;
  const along = { x: Math.cos(axis), y: Math.sin(axis) }, across = { x: -Math.sin(axis), y: Math.cos(axis) };
  const src = [-1, 1].map(side => ({ ...toTable(axis, S.srcD, side * S.srcLat), z: S.srcZ }));
  const pool = [-1, 1].map(side => toTable(axis, S.poolD, side * S.poolLat));
  return { src, pool, along, across };
}

/** @param {number} share 0–1 */
// WP-06 item 5 (check 3 #104 "faint"): the poorest seat's light is still clearly there; money only adds to it
export function levelFor(share) { return 0.7 + 0.3 * Math.max(0, Math.min(1, share)); }

const VERT = /* glsl */ `
attribute float aKind;   // 0 cone, 1 pool, 2 almond
attribute vec2 aUv;
varying float vKind; varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec2 vMat;
void main() {
  vKind = aKind; vUv = aUv;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vMat = w.xy;
  vN = normalize(mat3(modelMatrix) * normal);
  vV = normalize(cameraPosition - w.xyz);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const FRAG = /* glsl */ `
uniform float uLevel; uniform vec3 uColour;
uniform vec2 uP0; uniform vec2 uP1; uniform vec2 uAlong; uniform vec2 uR;
varying float vKind; varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying vec2 vMat;
float poolR(vec2 c) {
  vec2 d = vMat - c; vec2 across = vec2(-uAlong.y, uAlong.x);
  vec2 q = vec2(dot(d, uAlong) / uR.x, dot(d, across) / uR.y);
  return length(q);
}
// WP-06 item 5: a full body with a fairly firm edge, and a lit rim, so each cone's footprint reads as a circle
float pool(float r) { return smoothstep(1.0, 0.8, r) * (0.8 + 0.2 * smoothstep(1.0, 0.0, r)); }
float rim(float r) { return smoothstep(0.8, 0.94, r) * smoothstep(1.04, 0.95, r); }
void main() {
  float a = 0.0;
  if (vKind < 0.5) {
    // a cone: soft at its silhouette, faint near the source, fuller toward the mat
    float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.8);
    a = 0.62 * edge * (0.18 + 0.82 * vUv.y * vUv.y) * (1.0 - 0.6 * smoothstep(0.8, 1.0, vUv.y)); // the foot melts into the pool
  } else if (vKind < 1.5) {
    // the pools: two long ellipses; where they overlap (the Venn's lens) is the brightest
    float r0 = poolR(uP0), r1 = poolR(uP1);
    float p0 = pool(r0), p1 = pool(r1);
    a = 1.9 * (p0 + p1) + 2.2 * p0 * p1 + 1.6 * (rim(r0) + rim(r1));
  } else {
    // an almond (vesica): the overlap of two circles, a soft glow you can only just see
    vec2 q = vUv * 2.0 - 1.0;
    float d1 = length(q - vec2(0.0, -0.62)), d2 = length(q - vec2(0.0, 0.62));
    float v = smoothstep(1.05, 0.7, max(d1, d2));
    a = 0.9 * v * (0.6 + 0.4 * smoothstep(0.8, 0.0, length(q * vec2(1.0, 2.2))));
  }
  gl_FragColor = vec4(uColour * a * uLevel, 1.0);
}`;

/** One seat's geometry: two cones, the pool quad, two almonds (table cm). @param {number} axis */
function buildGeometry(axis) {
  const S = SHAPE, L = lightShape(axis);
  /** @type {number[]} */ const pos = [], nor = [], kind = [], uv = [], idx = [];
  const push = (/** @type {number[]} */ p, /** @type {number[]} */ n, /** @type {number} */ k, /** @type {number} */ u, /** @type {number} */ v) => { pos.push(...p); nor.push(...n); kind.push(k); uv.push(u, v); return pos.length / 3 - 1; };
  const seg = 28;
  for (let c = 0; c < 2; c++) {
    const A = new THREE.Vector3(L.src[c].x, L.src[c].y, L.src[c].z);
    const B = new THREE.Vector3(L.pool[c].x, L.pool[c].y, 0.08);
    const dir = new THREE.Vector3().subVectors(B, A).normalize();
    const u = new THREE.Vector3(L.across.x, L.across.y, 0).normalize();
    const w = new THREE.Vector3().crossVectors(dir, u).normalize();
    u.crossVectors(w, dir).normalize();
    const base = pos.length / 3;
    for (let i = 0; i <= seg; i++) {
      const t = i / seg * Math.PI * 2, ct = Math.cos(t), st = Math.sin(t);
      const n = new THREE.Vector3().addScaledVector(u, ct).addScaledVector(w, st).normalize();
      // the cone's far end: the pool's ellipse (across / along on the mat), lifted to the cone's slant
      const ra = S.apexR;
      const top = new THREE.Vector3().copy(A).addScaledVector(u, ct * ra).addScaledVector(w, st * ra * 0.55);
      const bot = new THREE.Vector3(B.x + (L.across.x * ct * S.poolAcross + L.along.x * st * S.poolAlong) * 0.92, B.y + (L.across.y * ct * S.poolAcross + L.along.y * st * S.poolAlong) * 0.92, 0.08);
      push(top.toArray(), n.toArray(), 0, i / seg, 0);
      push(bot.toArray(), n.toArray(), 0, i / seg, 1);
    }
    for (let i = 0; i < seg; i++) { const a = base + i * 2, b = a + 2; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  }
  // the almonds: upright, facing the table's centre (the way the light goes)
  for (let c = 0; c < 2; c++) {
    const P = L.src[c], hw = S.almondW / 2, hh = S.almondH / 2;
    const out = [-L.along.x, -L.along.y, 0];
    const b = pos.length / 3;
    const q = (/** @type {number} */ sx, /** @type {number} */ sz) => [P.x + L.across.x * sx * hw, P.y + L.across.y * sx * hw, P.z + sz * hh];
    push(q(-1, -1), out, 2, 0, 0); push(q(1, -1), out, 2, 0, 1); push(q(1, 1), out, 2, 1, 1); push(q(-1, 1), out, 2, 1, 0);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  // the pool quad last (its own group: it lightens the cloth under it rather than laying light over it)
  let poolStart = 0;
  // the pool quad: covers both ellipses, lying on the mat
  {
    const c = { x: (L.pool[0].x + L.pool[1].x) / 2, y: (L.pool[0].y + L.pool[1].y) / 2 };
    const ha = S.poolAlong + 2, hc = S.poolAcross + S.poolLat + 2;
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sa, sc]) => [c.x + L.along.x * sa * ha + L.across.x * sc * hc, c.y + L.along.y * sa * ha + L.across.y * sc * hc, 0.07]);
    const b = pos.length / 3;
    corners.forEach((p, i) => push(p, [0, 0, 1], 1, i === 1 || i === 2 ? 1 : 0, i >= 2 ? 1 : 0));
    poolStart = idx.length;
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
  g.setAttribute('aUv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.addGroup(0, poolStart, 0); g.addGroup(poolStart, 6, 1);
  g.computeBoundingSphere();
  return { geometry: g, shape: L };
}

/**
 * @param {any} ctx the stage ctx (scene, onPhase, wake, keepAwake, layout)
 * @param {{store?: () => any}} [o]
 */
export function createSpotlight(ctx, o = {}) {
  const C = R1S.spotlight;
  // the old light's two lights, kept (at 0) so the scene's light count, and so every material's program, stays the same
  const spot = new THREE.SpotLight(C.colour, 0, 1, 0.3, 0.5, 2); spot.name = 'r2p:spotlight:keep'; spot.castShadow = false;
  const glint = new THREE.PointLight('#fff4dc', 0, 18, 2); glint.name = 'r2p:spotlight:glint';
  ctx.scene.add(spot, spot.target, glint);
  const mat = new THREE.ShaderMaterial({
    name: 'r2p:spotlight', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uLevel: { value: 0 }, uColour: { value: new THREE.Color(C.colour) }, uP0: { value: new THREE.Vector2() }, uP1: { value: new THREE.Vector2() }, uAlong: { value: new THREE.Vector2(1, 0) }, uR: { value: new THREE.Vector2(SHAPE.poolAlong, SHAPE.poolAcross) } },
    vertexShader: VERT, fragmentShader: FRAG,
  });
  // the pools: the cloth under them is brightened, warm (result = cloth × (1 + light)), so it reads as light on the
  // velvet, not as a grey wash laid over it
  const poolMat = mat.clone();
  poolMat.name = 'r2p:spotlight:pool';
  poolMat.blending = THREE.CustomBlending; poolMat.blendEquation = THREE.AddEquation;
  poolMat.blendSrc = THREE.DstColorFactor; poolMat.blendDst = THREE.OneFactor;
  /** @typedef {{mesh: THREE.Mesh, mat: THREE.ShaderMaterial, pmat: THREE.ShaderMaterial, level: number, goal: number, share: number, key: string, shape: ReturnType<typeof lightShape>|null}} Light */
  /** @type {Map<number, Light>} */ const lights = new Map();
  /** @param {number} seat @returns {Light} */
  const lightOf = seat => {
    let L = lights.get(seat);
    if (L) return L;
    const m = mat.clone(), pm = poolMat.clone();
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), [m, pm]);
    mesh.name = `r2p:spotlight:seat${seat}`; mesh.renderOrder = 6; mesh.visible = false; mesh.frustumCulled = false;
    ctx.scene.add(mesh);
    L = { mesh, mat: m, pmat: pm, level: 0, goal: 0, share: 1, key: '', shape: null };
    lights.set(seat, L);
    return L;
  };
  /** (re)build a seat's light for the layout's axis */
  const place = (/** @type {Light} */ L, /** @type {number} */ axis) => {
    const key = axis.toFixed(4);
    if (key === L.key) return;
    L.key = key;
    const b = buildGeometry(axis);
    L.mesh.geometry.dispose(); L.mesh.geometry = b.geometry; L.shape = b.shape;
    for (const u of [L.mat.uniforms, L.pmat.uniforms]) {
      u.uP0.value.set(b.shape.pool[0].x, b.shape.pool[0].y); u.uP1.value.set(b.shape.pool[1].x, b.shape.pool[1].y);
      u.uAlong.value.set(b.shape.along.x, b.shape.along.y);
    }
  };

  let snapFn = o.store ?? null;
  if (!snapFn) import('../net/store.js').then(m => { snapFn = () => m.store.snap; }).catch(() => { /* tests */ });
  const mine = () => { const s = /** @type {any} */ (globalThis).__vc?.spotlight; return s && s.on && Number.isInteger(s.seat) ? s.seat : -1; };
  /** @type {THREE.Object3D[]} */ let hands = [];
  let lastFind = -1e9, inLight = /** @type {string|null} */ (null), seatNow = -1, last = performance.now(), fading = false;
  const p = new THREE.Vector3();

  const frame = () => {
    const t = performance.now(), dt = Math.min(100, t - last); last = t;
    const me = mine();
    const snap = snapFn?.();
    const seats = snap?.seats ?? [];
    // who wants a light now: yours (local switch) and every seat the server says has one on
    let any = me >= 0;
    if (!any) for (let i = 0; i < seats.length; i++) if ((seats[i]?.spot ?? 0) > 0) { any = true; break; }
    if (!any) { let lit = false; for (const L of lights.values()) if (L.level > 0) { lit = true; break; } if (!lit) { glint.intensity = 0; inLight = null; fading = false; return; } } // off and dark: nothing to do
    const lay = ctx.layout();
    fading = false;
    for (let i = 0; i < (lay?.seats?.length ?? 0); i++) {
      const sv = seats[i]?.spot ?? 0;
      const want = i === me || sv > 0;
      const L = want ? lightOf(i) : lights.get(i);
      if (!L) continue;
      L.goal = want ? 1 : 0;
      if (want) L.share = sv > 0 ? sv : moneyShare(seats, i);
      L.level += Math.sign(L.goal - L.level) * Math.min(Math.abs(L.goal - L.level), dt / C.fadeMs);
      if (L.level !== L.goal) fading = true;
      const on = L.level > 0.005;
      if (!on) L.level = L.goal === 0 && L.level <= 0.005 ? 0 : L.level;
      L.mesh.visible = on;
      if (on) { place(L, lay.seats[i].axis); L.mat.uniforms.uLevel.value = L.pmat.uniforms.uLevel.value = L.level * levelFor(L.share); }
    }
    seatNow = me;
    // a gauntlet in your pools glints (as before; lane G's shader glint reads snap.seats[i].spot itself)
    inLight = null; glint.intensity = 0;
    const Lm = me >= 0 ? lights.get(me) : null;
    if (Lm && Lm.level > 0.01 && Lm.shape) {
      if (t - lastFind > 1000) { lastFind = t; hands = []; ctx.scene.traverse((/** @type {any} */ x) => { if (x.name === 'gauntlet' || x.name.startsWith('gauntlet-remote-')) hands.push(x); }); }
      const sh = Lm.shape;
      for (const h of hands) {
        if (!h.visible) continue;
        h.getWorldPosition(p);
        const inPool = sh.pool.some(c => { const dx = p.x - c.x, dy = p.y - c.y; const a = (dx * sh.along.x + dy * sh.along.y) / SHAPE.poolAlong, b = (dx * sh.across.x + dy * sh.across.y) / SHAPE.poolAcross; return a * a + b * b <= 1; });
        if (!inPool) continue;
        inLight = h.name;
        const k = 0.5 + 0.5 * Math.sin((t / C.shimmerMs) * Math.PI * 2) * Math.sin((t / C.shimmerMs) * 5.3);
        glint.position.set(p.x + 3, p.y - 3, p.z + 9);
        glint.intensity = Lm.level * C.shimmer * 600 * levelFor(Lm.share) * (0.3 + 0.7 * k);
        break;
      }
    }
    if (fading) ctx.wake('spotlight');
  };
  const offFrame = ctx.onPhase?.('scene', frame);
  const offAwake = ctx.keepAwake?.(() => fading || inLight !== null, 'spotlight');

  return {
    spot, glint,
    /** tests: what is drawn now */
    state: () => {
      const L = seatNow >= 0 ? lights.get(seatNow) : null;
      return {
        on: !!L && L.level > 0.01, level: +(L?.level ?? 0).toFixed(3), seat: seatNow, share: +(L?.share ?? 1).toFixed(3),
        intensity: Math.round((L?.level ?? 0) * levelFor(L?.share ?? 1) * 1000), inLight, glint: +glint.intensity.toFixed(1),
        sources: L?.shape?.src.map(s => [+s.x.toFixed(1), +s.y.toFixed(1), +s.z.toFixed(1)]) ?? [],
        pools: L?.shape?.pool.map(s => [+s.x.toFixed(1), +s.y.toFixed(1)]) ?? [],
        drawn: [...lights.values()].filter(x => x.mesh.visible).length,
        seats: [...lights].filter(([i, l]) => i !== seatNow && l.level > 0.01).map(([i, l]) => ({ seat: i, level: +l.level.toFixed(3), intensity: Math.round(l.level * levelFor(l.share) * 1000) })),
        kind: 'two-eyes',
      };
    },
    tick: frame,
    dispose() {
      offFrame?.(); offAwake?.();
      for (const L of lights.values()) { ctx.scene.remove(L.mesh); L.mesh.geometry.dispose(); L.mat.dispose(); L.pmat.dispose(); }
      lights.clear(); mat.dispose(); poolMat.dispose();
      ctx.scene.remove(spot, spot.target, glint); spot.dispose(); glint.dispose();
    },
  };
}
