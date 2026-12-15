// @ts-check
/**
 * The eight release animations (WP-02 lane G, items 45–47 and 87): how the index finger's metal
 * lets the spark go. Each seat gets one at random when it joins (`snap.seats[i].release`, 0–7) and
 * keeps it for the game; everyone sees everyone's.
 *
 *   0 pressure     a big hinge: the tip cap swings wide, the plates puff out on mini pistons, float,
 *                  then settle to a fixed gap while the hinge stays open
 *   1 doorway      the cap splits down the middle and both halves swing open like double doors
 *   2 telescope    the last joint slides out on an inner tube and spits the spark, then slides home
 *   3 fallaway     the fingertip drops off and tumbles; the spark comes from the stump; it re-seats
 *   4 knuckleWave  a ripple runs out from the knuckle along the finger, then the cap spits
 *   5 iris         the cap gives way to six blades that turn open like a camera's iris
 *   6 clockwork    the tip ratchets round in four ticks with a tiny escapement wheel, then releases
 *   7 molten       the tip glows white-hot, the plates soften and droop, the spark drips out, the
 *                  metal cools back
 *
 * No delay (item 47): the spark leaves `sparkAtMs` into every animation (a short extra wait only
 * while the mouse spins; the caller decides). `apply(now)` runs after the hand is posed and placed
 * (so the arm solve never chases a moving fingertip) and only touches the index's bones and its own
 * small parts, which exist only while an animation plays (no draw calls otherwise).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RELEASES } from '../../../shared/config.js';
import { FINGERS } from './dims.js';
import G2 from '../../config/r2g.js';

const D = Math.PI / 180;
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Zv = new THREE.Vector3(0, 0, 1);
const clamp01 = (/** @type {number} */ x) => Math.max(0, Math.min(1, x));
const sm = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** up over [a, b], held, down over [c, d] */
const env = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ c, /** @type {number} */ d, /** @type {number} */ x) => sm(a, b, x) * (1 - sm(c, d, x));
/** a damped overshoot from 0 to 1 starting at a, lasting len */
const springIn = (/** @type {number} */ a, /** @type {number} */ len, /** @type {number} */ x) => { const t = clamp01((x - a) / len); return t <= 0 ? 0 : 1 - Math.exp(-6 * t) * Math.cos(9 * t); };
const bump = (/** @type {number} */ c, /** @type {number} */ w, /** @type {number} */ x) => Math.exp(-(((x - c) / w) ** 2));

export const RELEASE_NAMES = RELEASES;
export const RELEASE_COUNT = RELEASES.length;

/**
 * @param {{model: any, steel: THREE.Material, socket: THREE.MeshStandardMaterial, setCap?: (k: number) => void}} G a gauntlet (index.js)
 */
export function createRelease(G) {
  const B = G.model.bones;
  const r3 = G.model.rig.radii.index[2], r2 = G.model.rig.radii.index[1];
  const L = FINGERS.index.len;
  const dl = G.model.rig.distal;
  const rest = {
    i2: B.index2.position.clone(), i3: B.index3.position.clone(), cap: B.indexCap.position.clone(),
  };
  /** @type {Map<number, THREE.Object3D>} */ const fx = new Map();
  let kind = -1, t0 = 0, spinDelay = 0, playing = false;
  const sparkAt = () => G2.release.sparkAtMs + spinDelay;

  // ── the small parts (built the first time each animation plays) ────────────────────────
  /** @param {THREE.BufferGeometry[]} gs @param {string} name @param {THREE.Object3D} parent */
  const part = (gs, name, parent) => {
    const m = new THREE.Mesh(mergeGeometries(gs.map(g => (g.index ? g.toNonIndexed() : g)), false), G.steel);
    m.name = `release-${name}`;
    parent.add(m); // shown and hidden with its animation's group
    return m;
  };
  /** @param {number} k */
  function build(k) {
    if (fx.has(k)) return fx.get(k);
    const grp = new THREE.Group();
    grp.name = `release-fx-${RELEASES[k]}`;
    grp.visible = false;
    if (k === 0) {
      // pistons: six rods round the joint, under the plates
      const gs = [];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const c = new THREE.CylinderGeometry(0.07, 0.07, 0.75, 8);
        c.rotateX(Math.PI / 2); // along z
        c.translate(0, 0, r3 * 0.55);
        c.rotateX(a);
        c.translate(L[2] * 0.35, 0, 0);
        const c2 = c.clone(); c2.translate(-L[2] * 0.25 - L[1] * 0.5, 0, 0);
        gs.push(c, c2);
      }
      grp.add(part(gs, 'pistons', grp));
      B.index3.add(grp);
    } else if (k === 1) {
      // the two halves of the cap (domes split down the middle), hinged at each side
      for (const s of [-1, 1]) {
        const g = new THREE.SphereGeometry(r3 * 0.95, 14, 8, s > 0 ? 0 : Math.PI, Math.PI, 0, Math.PI / 2);
        g.rotateZ(-Math.PI / 2); // dome toward +x
        g.scale(1.1, 1, 1);
        g.translate(0, -s * r3 * 0.95, 0); // hinge line at the half's outer edge → origin
        const h = new THREE.Group();
        h.name = s > 0 ? 'door-left' : 'door-right';
        h.position.set(dl.pivot, s * r3 * 0.95, 0);
        const m = part([g], s > 0 ? 'doorL' : 'doorR', h);
        m.visible = true;
        grp.add(h);
      }
      B.index3.add(grp);
    } else if (k === 2) {
      // the inner tube the last joint slides out on
      const g = new THREE.CylinderGeometry(r2 * 0.62, r2 * 0.66, 2.6, 16, 1, true);
      g.rotateZ(-Math.PI / 2); g.translate(L[1] - 0.2 + 1.3 - 1.0, 0, 0);
      const rings = [0, 1, 2].map(i => { const t = new THREE.TorusGeometry(r2 * 0.66, 0.06, 6, 16); t.rotateY(Math.PI / 2); t.translate(L[1] - 0.6 + i * 0.75, 0, 0); return t; });
      grp.add(part([g, ...rings], 'tube', grp));
      B.index2.add(grp);
    } else if (k === 5) {
      // six iris blades over the tip
      for (let i = 0; i < 6; i++) {
        const sh = new THREE.Shape();
        sh.moveTo(0, 0); sh.quadraticCurveTo(r3 * 0.9, r3 * 0.25, r3 * 1.05, r3 * 0.95); sh.lineTo(r3 * 0.2, r3 * 0.85); sh.lineTo(0, 0);
        const g = new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: false, curveSegments: 6 });
        g.rotateY(Math.PI / 2); // blade in the y–z plane, facing +x
        const piv = new THREE.Group();
        piv.name = `iris-${i}`;
        piv.rotation.x = (i / 6) * Math.PI * 2;
        const m = part([g], `blade${i}`, piv);
        m.visible = true;
        m.position.y = r3 * 0.45;
        piv.position.x = dl.pivot + 0.42;
        grp.add(piv);
      }
      B.index3.add(grp);
    } else if (k === 6) {
      // the escapement: a tiny toothed wheel on the side of the last joint
      const shape = new THREE.Shape();
      const teeth = 10, ro = 0.55, ri = 0.42;
      for (let i = 0; i <= teeth * 2; i++) {
        const a = (i / (teeth * 2)) * Math.PI * 2, r = i % 2 ? ri : ro;
        if (i === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r); else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      const hole = new THREE.Path(); hole.absarc(0, 0, 0.14, 0, Math.PI * 2, true); shape.holes.push(hole);
      const g = new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false });
      g.rotateX(Math.PI / 2);
      const w = new THREE.Group(); w.name = 'escapement';
      w.position.set(0.25, -(r2 + 0.12), 0.1);
      const m = part([g], 'wheel', w); m.visible = true;
      grp.add(w);
      // the pallet: a little anchor that rocks over it
      const pa = new THREE.BoxGeometry(0.9, 0.08, 0.12); pa.translate(0, 0, 0.62);
      const p = new THREE.Group(); p.name = 'pallet'; p.position.copy(w.position);
      const pm = part([pa], 'pallet', p); pm.visible = true;
      grp.add(p);
      B.index2.add(grp);
      grp.position.x = L[1] * 0.8;
    } else {
      B.index3.add(grp);
    }
    fx.set(k, grp);
    return grp;
  }

  function reset() {
    B.index2.position.copy(rest.i2); B.index3.position.copy(rest.i3); B.indexCap.position.copy(rest.cap);
    for (const b of [B.index1, B.index2, B.index3, B.indexCap]) b.scale.set(1, 1, 1);
    for (const g of fx.values()) g.visible = false;
  }
  const _q = new THREE.Quaternion();
  /** multiply a bone's posed rotation @param {THREE.Bone} b @param {THREE.Vector3} axis @param {number} rad */
  const turn = (b, axis, rad) => { if (rad) b.quaternion.multiply(_q.setFromAxisAngle(axis, rad)); };
  let glow = 0;

  const api = {
    get kind() { return kind; },
    get playing() { return playing; },
    get glow() { return glow; },
    /** where the spark leaves from: 'socket' or, for the fall-away, 'stump' (index2's end) */
    get from() { return kind === 3 ? 'stump' : 'socket'; },
    /** @param {number} k 0–7 @param {number} now @param {number} [spin] extra delay (ms) while the mouse spins */
    play(k, now, spin = 0) {
      kind = ((k % RELEASES.length) + RELEASES.length) % RELEASES.length;
      t0 = now; spinDelay = spin; playing = true;
      build(kind);
      return { anim: RELEASES[kind], sparkAtMs: sparkAt(), ms: G2.release.anims[kind].ms };
    },
    stop() { playing = false; kind = -1; reset(); glow = 0; },
    /** ms into the current animation */
    at: (/** @type {number} */ now) => (playing ? now - t0 : -1),
    sparkAtMs: sparkAt,
    /**
     * Pose this frame's extra metal. Call after the pose and the arm solve.
     * @param {number} now @returns {{cap: number, sparkOut: boolean, done: boolean, s: number}} cap = extra opening of the tip cap 0…1.5
     */
    apply(now) {
      reset();
      if (!playing) return { cap: 0, sparkOut: false, done: true, s: 1 };
      const A = G2.release.anims[kind];
      const t = now - t0, s = clamp01(t / A.ms);
      const grp = fx.get(kind);
      if (grp) grp.visible = true;
      let cap = 0;
      glow = 0;
      switch (kind) {
        case 0: { // pressure release
          const puff = env(0.0, 0.12, 0.8, 0.98, s), over = bump(0.2, 0.08, s);
          const k = 1 + 0.32 * puff + 0.28 * over;
          B.index3.scale.set(1, k, k); B.index2.scale.set(1, 1 + 0.18 * puff + 0.16 * over, 1 + 0.18 * puff + 0.16 * over);
          cap = 1.55 * env(0.0, 0.1, 0.78, 0.95, s);
          if (grp) grp.children[0].scale.setScalar(0.4 + 0.9 * (puff + over * 0.6));
          break;
        }
        case 1: { // doorway
          const o = env(0.02, 0.18, 0.7, 0.9, s);
          B.indexCap.scale.setScalar(o > 0.02 ? 0.001 : 1);
          if (grp) { const [l, r] = grp.children; l.rotation.z = -o * 100 * D; r.rotation.z = o * 100 * D; l.visible = r.visible = o > 0.02; }
          break;
        }
        case 2: { // telescope
          const out = springIn(0.0, 0.22, s) * (1 - sm(0.7, 0.92, s));
          B.index3.position.x = rest.i3.x + 2.2 * out;
          cap = env(0.12, 0.2, 0.55, 0.7, s);
          if (grp) grp.visible = out > 0.01;
          break;
        }
        case 3: { // fall-away
          const fall = sm(0.02, 0.32, s) * (1 - springIn(0.58, 0.3, s));
          B.index3.position.z = rest.i3.z - 3.2 * fall;
          B.index3.position.x = rest.i3.x + 0.8 * fall;
          turn(B.index3, Y, 75 * D * fall);
          turn(B.index3, X, 40 * D * fall * Math.sin(s * 9));
          break;
        }
        case 4: { // knuckle wave
          const w = (/** @type {number} */ c) => 0.42 * bump(c, 0.07, s);
          B.index1.scale.set(1, 1 + w(0.08), 1 + w(0.08));
          B.index2.scale.set(1, 1 + w(0.16), 1 + w(0.16));
          B.index3.scale.set(1, 1 + w(0.24), 1 + w(0.24));
          turn(B.index1, Y, -12 * D * bump(0.08, 0.07, s)); turn(B.index2, Y, -12 * D * bump(0.16, 0.07, s));
          cap = 1.3 * env(0.2, 0.28, 0.6, 0.8, s);
          break;
        }
        case 5: { // iris
          const o = env(0.0, 0.16, 0.68, 0.88, s);
          B.indexCap.scale.setScalar(s > 0.9 ? 1 : 0.001);
          if (grp) grp.children.forEach((piv, i) => {
            piv.rotation.x = (i / 6) * Math.PI * 2 + o * 70 * D;
            const blade = piv.children[0];
            blade.position.y = r3 * (0.12 + 0.7 * o);
            blade.rotation.x = -o * 25 * D;
          });
          break;
        }
        case 6: { // clockwork
          const tick = (/** @type {number} */ x, /** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ n) => { const p = clamp01((x - a) / (b - a)) * n; const i = Math.floor(p), f = p - i; return Math.min(n, i + springIn(0, 0.5, f)) / n; };
          const fwd = tick(s, 0.0, 0.3, 4), back = tick(s, 0.62, 0.9, 4);
          const ang = 90 * D * (fwd - back);
          turn(B.index3, X, ang);
          if (grp) { grp.children[0].rotation.y = ang * 2.5; grp.children[1].rotation.y = 0.35 * Math.sin(s * 4 * Math.PI * 4) * (1 - sm(0.3, 0.35, s) + sm(0.6, 0.62, s) * (1 - sm(0.9, 0.95, s))); }
          cap = 1.2 * env(0.3, 0.36, 0.58, 0.66, s);
          break;
        }
        case 7: { // molten
          glow = env(0.0, 0.12, 0.45, 0.95, s);
          const droop = env(0.05, 0.35, 0.6, 0.95, s);
          turn(B.index3, Y, 38 * D * droop); turn(B.index2, Y, 16 * D * droop);
          B.index3.scale.set(1 + 0.08 * droop, 1 + 0.1 * droop, 1 - 0.14 * droop);
          cap = 0.9 * env(0.02, 0.12, 0.5, 0.75, s);
          break;
        }
      }
      if (s >= 1) { const k = kind; api.stop(); return { cap: 0, sparkOut: true, done: true, s: 1, kind: k }; }
      return { cap, sparkOut: t >= sparkAt(), done: false, s };
    },
    dispose() { reset(); for (const g of fx.values()) g.parent?.remove(g); fx.clear(); },
  };
  void Zv;
  return api;
}

/**
 * The spark's way out off a table edge, matched to each animation (item 47: "vary the spin, and
 * match each spin to its animation"). Returns the offset (in loop radii) to add along the way at
 * flight f (0…1), given the direction socket → pointer.
 * @param {string} style @param {number} f @param {number} turns @param {number} dir radians
 */
export function spinPath(style, f, turns, dir) {
  const c = Math.cos(dir), s = Math.sin(dir), nx = -s, ny = c; // along, across
  const g = sm(0.45, 1, f), k = clamp01(f / 0.7), r = Math.sin(Math.PI * Math.min(1, f / 0.96)) ** 0.5;
  let a = 0, b = 0; // along, across
  switch (style) {
    case 'straight': a = 0; b = 0; break;
    case 'corkscrew': { const ang = 2 * Math.PI * turns * k; a = 0.5 * r * Math.sin(ang); b = 0.5 * r * (1 - Math.cos(ang)); break; }
    case 'drop': { a = 0; b = -1.4 * Math.sin(Math.PI * clamp01(f / 0.6)); break; }
    case 'wave': { b = 0.8 * r * Math.sin(2 * Math.PI * turns * f); break; }
    case 'spiral': { const ang = 2 * Math.PI * turns * sm(0, 1, k); const rr = r * (1 - f * 0.6); a = rr * (1 - Math.cos(ang)); b = rr * Math.sin(ang); break; }
    case 'ticks': { const ang = (Math.PI / 2) * Math.floor(4 * turns * k) ; a = r * (1 - Math.cos(ang)); b = r * Math.sin(ang); break; }
    case 'drip': { b = -1.2 * Math.sin(Math.PI * clamp01(f / 0.5)) * (1 - f); a = 0.2 * Math.sin(Math.PI * f); break; }
    default: { const ang = 2 * Math.PI * turns * sm(0, 1, k); a = r * (1 - Math.cos(ang)); b = r * Math.sin(ang); }
  }
  return { g, ox: a * c + b * nx, oy: a * s + b * ny };
}
