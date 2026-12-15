// @ts-check
/**
 * Arms on the table (WP-02 lane G, items 33 and 86): yours and everyone else's.
 *
 *   createArm({scene, steel, leather, pieceIndex})   your arm: one skinned steel draw (tinted per
 *       piece through the gauntlet steel's `vcPiece` texture) and one leather draw
 *   createArmPool({scene, steel, leather, slots})     the other seats' arms: every remote arm in the
 *       same two draws (copies of one arm, bones per copy; colours as vertex colours)
 *
 * Each frame, per arm: `step(dt, u, V, Vup, W)` with V the gauntlet's forearm bone (where the
 * vambrace starts), Vup that bone's top and W the wrist, all in the seat frame (your seat at the
 * bottom). The elbow (`elbow`, seat frame) is what the gauntlet's arm solve hangs its forearm from
 * (index.js `place(…, {anchor})`); this module springs it toward solve.js's two-bone target (fixed
 * lengths, WP-03) and lays the plates: upper arm shoulder → elbow, the couter at the elbow, the
 * forearm elbow → vambrace with the wrist's roll spread along it (the owner: "the forearm plates twist
 * around"). The shoulder is home unless the hand is out of reach, when it leans in (`lean`, cm).
 */
import * as THREE from 'three';
import A from '../config/r2g.js';
import { armParts, skinnedGeometry, armSkeleton, ARM_BONES, NB, UPPER_PLATE, FORE_PLATE } from './model.js';
import { stepElbow, platesAlong, twistShareAt, screenDeg, fixedElbow } from './solve.js';
import { reachFor } from './attach.js';

const AR = A.arm;
const X = new THREE.Vector3(1, 0, 0), UP = new THREE.Vector3(0, 0, 1);
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4();
const _q = new THREE.Quaternion(), _qt = new THREE.Quaternion(), _p = new THREE.Vector3(), _d = new THREE.Vector3();
const _u = new THREE.Vector3(), _f = new THREE.Vector3(), _w = new THREE.Vector3();
const BI = Object.fromEntries(ARM_BONES.map((n, i) => [n, i]));
const dist = (/** @type {{x: number, y: number, z: number}} */ a, /** @type {{x: number, y: number, z: number}} */ b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** A frame with x along `dir` and z as close to `up` as it can be. @param {THREE.Vector3} dir @param {THREE.Vector3} up @param {THREE.Quaternion} out */
function frameQ(dir, up, out) {
  _x.copy(dir).normalize();
  _z.copy(up).addScaledVector(_x, -up.dot(_x));
  if (_z.lengthSq() < 1e-6) _z.set(0, 1, 0).addScaledVector(_x, -_x.y);
  _z.normalize();
  _y.crossVectors(_z, _x);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}

/**
 * The arm's state and its pose maths (seat frame), shared by your arm and the remote ones.
 */
export function createArmState() {
  // WP-05 item 99: ONE shoulder point, fixed, off the bottom of the screen (seat frame)
  const S0 = { ...AR.fixedShoulder };
  /** the shoulder now: always S0 (`lean` stays 0: kept for the fade's uniforms) */
  const S = { ...S0, lean: 0 };
  const e = { x: S0.x - 20, y: S0.y + 30, z: AR.elbowMinZ + 8, vx: 0, vy: 0, vz: 0 };
  let primed = false, theta = /** @type {number|undefined} */ (undefined);
  /** the last wrist (seat frame) */
  const W = { x: 0, y: 0, z: 0 };
  /** the two lengths for this seat count (setN) */
  const L = { upper: AR.upperLen, fore: AR.foreLen, n: 0 };
  /** @type {any} */ let A2 = { ...AR, upperLen: L.upper, foreLen: L.fore };
  return {
    S, S0, e, W, L,
    /** shoulder → elbow, elbow → wrist (cm, as drawn: the spring may lag a little) */
    get lens() { return { upper: dist(S, e), fore: dist(e, W) }; },
    /** the elbow the gauntlet hangs its forearm from (seat frame) */
    get elbow() { return { x: e.x, y: e.y, z: e.z }; },
    /** WP-05: the lengths that reach the whole section from the fixed shoulder at n seats @param {number} n */
    setN(n) {
      if (n === L.n || !(n >= 2)) return;
      const r = reachOf(n);
      L.upper = r.upper; L.fore = r.fore; L.n = n;
      A2 = { ...AR, upperLen: L.upper, foreLen: L.fore };
      primed = false;
    },
    /** spring the elbow toward its target for this wrist @param {number} dt @param {number} u @param {{x: number, y: number, z: number}} W */
    spring(dt, u, W) {
      Object.assign(this.W, { x: W.x, y: W.y, z: W.z });
      // WP-05 pass 2: the swivel turns at most this fast, so a change of solution is a glide, never a flip
      A2.maxStepRad = primed ? (AR.swivelDegPerS ?? 240) * Math.PI / 180 * Math.min(dt, 50) / 1000 : 0;
      const t = fixedElbow(S0, W, u, A2, theta);
      theta = t.theta;
      if (!primed) { Object.assign(e, { x: t.x, y: t.y, z: t.z, vx: 0, vy: 0, vz: 0 }); primed = true; }
      else { stepElbow(e, t, dt, AR.spring); keepLengths(e, S, t.short > 0 ? { x: S.x + (W.x - S.x) * (1 - t.short / dist(S, W)), y: S.y + (W.y - S.y) * (1 - t.short / dist(S, W)), z: S.z + (W.z - S.z) * (1 - t.short / dist(S, W)) } : W, L.upper, L.fore); }
      return { ...t, S: { ...S }, upper: L.upper, fore: L.fore };
    },
    /** WP-05 item 99: how far the hand is detached (0 attached … 1 away), eased toward `on` @param {number} dt @param {boolean} on */
    blend(dt, on) { this.k = Math.max(0, Math.min(1, this.k + (on ? 1 : -1) * dt / (AR.detach?.blendMs ?? 170))); return this.k; },
    k: 0,
    /** snap to the target (a new seat, a teleport) */
    reset() { primed = false; theta = undefined; },
  };
}

const _Wt = new THREE.Vector3(), _Vt = new THREE.Vector3(), _e2 = new THREE.Vector3();
/**
 * WP-05 item 99: where this arm's wrist goes and where its forearm ends, attached or detached (seat
 * frame). Detached, the wrist target is the nearest point of the seat's own section to the hand's
 * wrist, pulled `gapCm` back toward the elbow (a clean gap opens at once), blended by k; the forearm
 * then ends where the gauntlet's vambrace would have started, under the cuff.
 * @param {ReturnType<typeof createArmState>} st @param {number} dt @param {THREE.Vector3} W the hand's wrist @param {THREE.Vector3} V the hand's forearm bone
 * @param {{on: boolean, near?: (x: number, y: number) => {x: number, y: number}, exit?: (ax: number, ay: number, bx: number, by: number) => {x: number, y: number}}|undefined} det
 */
function detachTarget(st, dt, W, V, det) {
  const k = st.blend(dt, !!det?.on);
  _Wt.copy(W);
  if (k > 0 && det?.exit) {
    // WP-06 item 2: the arm ends where the line from your shoulder to the hand leaves your section (any direction,
    // across the chalice too: at the carved ring's edge, never in it), pulled back `gapCm` toward the shoulder
    const S = st.S0, N = det.exit(S.x, S.y, W.x, W.y);
    const z = Math.max(AR.detach?.endZ ?? 6, Math.min(W.z, AR.detach?.endMaxZ ?? 14));
    _e2.set(N.x, N.y, z);
    const sx = S.x - _e2.x, sy = S.y - _e2.y, sl = Math.hypot(sx, sy) || 1, g = Math.min(AR.detach?.gapCm ?? 4, sl * 0.3);
    _e2.x += sx / sl * g; _e2.y += sy / sl * g;
    _Wt.lerp(_e2, k);
  } else if (k > 0 && det?.near) {
    const N = det.near(W.x, W.y);
    _e2.set(N.x, N.y, W.z);
    // pull back toward the elbow
    const ex = st.e.x - _e2.x, ey = st.e.y - _e2.y, ez = st.e.z - _e2.z, el = Math.hypot(ex, ey, ez) || 1, g = Math.min(AR.detach?.gapCm ?? 4, el * 0.3);
    _e2.x += ex / el * g; _e2.y += ey / el * g; _e2.z += ez / el * g;
    // the elbow may lie outside your section (over a neighbour's bank mat): keep the end inside it
    const M = det.near(_e2.x, _e2.y);
    _e2.x = M.x; _e2.y = M.y;
    _Wt.lerp(_e2, k);
  }
  return { k, Wt: _Wt };
}
/** the forearm's end when detached (k blends from the gauntlet's V to the arm's own wrist point) @param {ReturnType<typeof createArmState>} st @param {THREE.Vector3} W @param {THREE.Vector3} V @param {THREE.Vector3} Wt @param {number} k */
function detachEnd(st, W, V, Wt, k) {
  _Vt.copy(V);
  if (k <= 0) return _Vt;
  // the arm alone runs all the way to its wrist point (as long as arm + gauntlet forearm were), the cuff there
  void W;
  return _Vt.lerp(Wt, k);
}
/** @type {Map<number, {upper: number, fore: number, far: number}>} */
const REACH = new Map();
/** WP-05: the arm's lengths at n seats (cached) @param {number} n */
export function reachOf(n) {
  let r = REACH.get(n);
  if (!r) { r = reachFor(n, AR.fixedShoulder, { ...AR.reach, overPotZ: A.reach.overPotZ, liftFromR: A.reach.liftFromR }); REACH.set(n, r); }
  return r;
}

/**
 * WP-03 I-3: the spring's soft hinge may lag and overshoot, but the bones never change length: put
 * the elbow back on the two fixed lengths from the shoulder and the wrist (a few alternating
 * projections; the spring keeps its velocity, so the lag still shows as a swing, not a stretch).
 * @param {{x: number, y: number, z: number}} e @param {{x: number, y: number, z: number}} S
 * @param {{x: number, y: number, z: number}} W @param {number} Lu @param {number} Lf
 */
export function keepLengths(e, S, W, Lu, Lf) {
  for (let i = 0; i < 4; i++) {
    for (const [P, L] of /** @type {const} */ ([[S, Lu], [W, Lf]])) {
      const dx = e.x - P.x, dy = e.y - P.y, dz = e.z - P.z, d = Math.hypot(dx, dy, dz) || 1e-6, k = L / d;
      e.x = P.x + dx * k; e.y = P.y + dy * k; e.z = P.z + dz * k;
    }
  }
}

/**
 * Lay one arm's bones (seat frame → world by `rot` about z, and the copy's bone offset).
 * @param {THREE.Bone[]} bones @param {number} base @param {{x: number, y: number, z: number}} S @param {{x: number, y: number, z: number}} E
 * @param {THREE.Vector3} V seat frame @param {THREE.Vector3} Vup seat frame unit (the vambrace's top) @param {number} rot
 */
export function layArm(bones, base, S, E, V, Vup, rot, cuffK = 0, Ef = null) {
  // WP-09 item 133 (the owner: "the detachable gauntlet includes the arm above the wrist, not only the hand"): with `Ef` (the
  // forearm's own elbow, travelling with the hand) the arm parts at the ELBOW: the upper arm stays home, closed by the
  // cuff at its end, and the whole forearm (lames and couter) goes on with the gauntlet, blended by cuffK
  const split = !!Ef && cuffK > 0;
  const qr = _qt.setFromAxisAngle(UP, rot);
  const put = (/** @type {string} */ name, /** @type {THREE.Vector3} */ p, /** @type {THREE.Quaternion} */ q, /** @type {number} */ sx = 1) => {
    const b = bones[base + BI[name]];
    b.position.copy(p).applyQuaternion(qr);
    b.quaternion.copy(qr).multiply(q);
    b.scale.set(sx, 1, 1);
  };
  // upper arm: shoulder → elbow
  const s = new THREE.Vector3(S.x, S.y, S.z), el = new THREE.Vector3(E.x, E.y, E.z);
  _u.subVectors(el, s);
  const Lu = Math.max(1, _u.length());
  _u.divideScalar(Lu);
  const qU = frameQ(_u, UP, new THREE.Quaternion());
  put('pauldron', s, qU);
  // the lames run from under the pauldron's last lame to under the couter, overlapping like shingles
  const u0 = 8.6 * (AR.bulk ?? 1), uLen = Math.max(UPPER_PLATE, Lu - u0 - 1.2 * (AR.bulk ?? 1));
  platesAlong(AR.upperPlates, uLen, UPPER_PLATE).forEach((at, k) => put(`upper${k}`, _p.copy(s).addScaledVector(_u, u0 + at), qU));
  put('upperCore', _p.copy(s).addScaledVector(_u, 2), qU, Math.max(0.1, Lu - 2));
  // forearm: elbow → a little past where the vambrace starts (split: from the travelling elbow)
  const fe = split && Ef ? _fe.set(el.x + (Ef.x - el.x) * cuffK, el.y + (Ef.y - el.y) * cuffK, el.z + (Ef.z - el.z) * cuffK) : el;
  _f.subVectors(V, fe);
  const Lf = Math.max(1, _f.length());
  _f.divideScalar(Lf);
  // the couter: along the bisector, its cup out at the elbow's point
  _d.copy(_u).add(_f);
  if (split) _d.copy(_f).lerp(_d.normalize(), 1 - cuffK); // WP-09 133: the travelling couter follows its own forearm
  if (_d.lengthSq() < 1e-6) _d.copy(_f);
  _w.copy(_u).sub(_f);
  if (split) _w.multiplyScalar(1 - cuffK);
  if (_w.lengthSq() < 1e-4) _w.copy(UP).addScaledVector(_f, -UP.dot(_f));
  put('elbow', fe, frameQ(_d, _w.normalize(), new THREE.Quaternion()));
  // the twist: the vambrace's top against the forearm's neutral top, spread plate by plate
  const qF = frameQ(_f, UP, new THREE.Quaternion());
  _z.copy(UP).addScaledVector(_f, -UP.dot(_f)).normalize();
  _w.copy(Vup).addScaledVector(_f, -Vup.dot(_f));
  let twist = 0;
  if (_w.lengthSq() > 1e-6) { _w.normalize(); twist = Math.atan2(_d.crossVectors(_z, _w).dot(_f), _z.dot(_w)); }
  // from just past the couter into the vambrace (2.6 cm under it); WP-05: detached, it ends at V
  // under the clean cuff instead
  const ext = split ? 2.6 : 2.6 * (1 - cuffK) - 1.2 * cuffK;
  const f0 = 1.9 * (AR.bulk ?? 1), fLen = Math.max(FORE_PLATE, Lf - f0 + ext);
  const q = new THREE.Quaternion();
  platesAlong(AR.forePlates, fLen, FORE_PLATE).forEach((at, k) => {
    q.copy(qF).multiply(_q.setFromAxisAngle(X, twist * twistShareAt(k, AR.forePlates, AR.twistShare)));
    put(`fore${k}`, _p.copy(fe).addScaledVector(_f, f0 + at), q);
  });
  put('foreCore', _p.copy(fe).addScaledVector(_f, 2), q.copy(qF).multiply(_q.setFromAxisAngle(X, twist * 0.5)), Math.max(0.1, Lf + 1 - (split ? 0 : 2.2 * cuffK)));
  // WP-05 item 99: the clean cuff over the arm's end while the hand is away (collapsed otherwise)
  {
    const b = bones[base + BI.cuff];
    if (split) { b.position.copy(_p.copy(el).addScaledVector(_u, -1.2)).applyQuaternion(qr); b.quaternion.copy(qr).multiply(qU); }
    else {
      b.position.copy(_p.copy(el).addScaledVector(_f, Lf)).applyQuaternion(qr);
      b.quaternion.copy(qr).multiply(q.copy(qF).multiply(_q.setFromAxisAngle(X, twist)));
    }
    b.scale.setScalar(cuffK > 0.02 ? Math.min(1, 0.6 + 0.4 * cuffK) : 0);
  }
  return { upper: Lu, fore: Lf, twist };
}
const _W = new THREE.Vector3(), _fe = new THREE.Vector3(), _Ef = new THREE.Vector3(), _ax = new THREE.Vector3();
/** WP-09 item 133: the forearm's own elbow when it travels with the hand: back from V along the hand's forearm axis
 * (wrist → V) by the arm's forearm length. @param {THREE.Vector3} V @param {THREE.Vector3} W @param {number} fore */
function freeElbow(V, W, fore) {
  _ax.subVectors(V, W); const l = _ax.length();
  if (l < 1e-4) _ax.set(0, -1, 0.3).normalize(); else _ax.divideScalar(l);
  return _Ef.copy(V).addScaledVector(_ax, Math.max(8, fore - l));
}

/** Collapse one copy's bones (an empty slot draws nothing). @param {THREE.Bone[]} bones @param {number} base */
function hideArm(bones, base) { for (let i = 0; i < NB; i++) bones[base + i].scale.setScalar(0); }

/**
 * Your arm. @param {{scene: THREE.Object3D, steel: THREE.Material, leather: THREE.Material, pieceIndex: (p: string) => number, lod?: number, layers?: number[]}} o
 */
export function createArm(o) {
  const root = new THREE.Group();
  root.name = 'arm';
  o.scene.add(root);
  const parts = armParts({ lod: o.lod ?? 0 });
  const skeleton = armSkeleton(root, 1);
  const steel = new THREE.SkinnedMesh(skinnedGeometry(parts.steel, 1, { pieceIndex: o.pieceIndex }), o.steel);
  steel.name = 'arm-steel';
  const leather = new THREE.SkinnedMesh(skinnedGeometry(parts.leather, 1), o.leather);
  leather.name = 'arm-leather';
  for (const m of [steel, leather]) { m.bind(skeleton, new THREE.Matrix4()); m.frustumCulled = false; root.add(m); for (const l of o.layers ?? []) m.layers.enable(l); }
  steel.castShadow = true; steel.receiveShadow = true; leather.receiveShadow = true;
  const st = createArmState();
  const V = new THREE.Vector3(), Vup = new THREE.Vector3(), wrist = new THREE.Vector3();
  let last = { upper: 0, fore: 0, twist: 0 }, target = /** @type {any} */ (null);
  return {
    root, steel, leather, skeleton, state: st,
    get elbow() { return st.elbow; },
    /**
     * @param {number} dt @param {number} u pointer's screen x 0..1
     * @param {THREE.Vector3} v the forearm bone (seat frame = world for your seat) @param {THREE.Vector3} vup its top
     */
    step(dt, u, v, vup, w, det) {
      V.copy(v); Vup.copy(vup); _W.copy(w ?? v);
      // WP-05 item 99: attached, or detached (the arm stays in your section, the hand goes on)
      const { k, Wt } = detachTarget(st, dt, _W, V, det);
      target = st.spring(dt, u, Wt);
      const Ve = AR.detach?.atElbow ? V : detachEnd(st, _W, V, Wt, k);
      last = layArm(skeleton.bones, 0, st.S, st.e, Ve, Vup, 0, k, AR.detach?.atElbow ? freeElbow(V, _W, st.L.fore) : null);
      wrist.copy(Wt);
      return last;
    },
    /** WP-05: 0 attached … 1 detached */
    get detachK() { return st.k; },
    /** @param {number} n */
    setN(n) { st.setN(n); },
    /** the shoulder now (view cm) and how far it leans in */
    get shoulder() { return st.S; },
    read: () => ({ shoulder: { ...st.S }, home: { ...st.S0 }, elbow: st.elbow, wrist: wrist.toArray(), target, ...last, detachK: +st.k.toFixed(3), L: { ...st.L },
      /** WP-03: shoulder → elbow, elbow → wrist, and the whole reach to the fingertip-side wrist (cm) */
      lens: { upper: dist(st.S, st.e), fore: dist(st.e, wrist), screenDeg: screenDeg(st.e, wrist, AR.pitchDeg) } }),
    dispose() { root.parent?.remove(root); steel.geometry.dispose(); leather.geometry.dispose(); },
  };
}

/**
 * Every other seat's arm in two draws. @param {{scene: THREE.Object3D, steel: THREE.Material, leather: THREE.Material, slots: number, lod?: number}} o
 */
export function createArmPool(o) {
  const root = new THREE.Group();
  root.name = 'arms-remote';
  o.scene.add(root);
  const parts = armParts({ lod: o.lod ?? 1 });
  const skeleton = armSkeleton(root, o.slots);
  const geo = skinnedGeometry(parts.steel, o.slots, { colours: true });
  const steel = new THREE.SkinnedMesh(geo, o.steel);
  steel.name = 'arms-remote-steel';
  const leather = new THREE.SkinnedMesh(skinnedGeometry(parts.leather, o.slots, { slots: true }), o.leather);
  leather.name = 'arms-remote-leather';
  for (const m of [steel, leather]) { m.bind(skeleton, new THREE.Matrix4()); m.frustumCulled = false; root.add(m); }
  // WP-04 (I-3, live 8 seats 1280 × 720): a remote arm fades to 15 % (3.5 % over your controls), but
  // its shadow stayed at full strength and lay across your Fold ring. The shadow pass cannot fade, so
  // remote arms cast none (their hands keep their small proxy shadows).
  steel.castShadow = false; steel.receiveShadow = true;
  for (let c = 0; c < o.slots; c++) hideArm(skeleton.bones, c * NB);
  /** @type {Map<number, {slot: number, st: ReturnType<typeof createArmState>, end: number[]}>} */ const bySeat = new Map();
  const free = Array.from({ length: o.slots }, (_, i) => i);
  let nNow = 0;
  return {
    root, steel, leather, skeleton,
    /** @param {number} seat */
    slotOf(seat) {
      let a = bySeat.get(seat);
      if (!a) { const slot = free.shift(); if (slot === undefined) return null; a = { slot, st: createArmState(), end: [0, 0, 0] }; if (nNow) a.st.setN(nNow); bySeat.set(seat, a); }
      return a;
    },
    /** @param {number} seat @param {number} dt @param {number} u @param {THREE.Vector3} V @param {THREE.Vector3} Vup @param {number} rot @param {THREE.Vector3} [W] */
    step(seat, dt, u, V, Vup, rot, W, det) {
      const a = this.slotOf(seat);
      if (!a) return null;
      const W0 = W ?? V;
      const { k, Wt } = detachTarget(a.st, dt, W0, V, det);
      a.st.spring(dt, u, Wt);
      const Ve = AR.detach?.atElbow ? V : detachEnd(a.st, W0, V, Wt, k);
      // the arm's wrist end in the world (view) frame, for checks and tests (no allocation)
      const c = Math.cos(rot), sn = Math.sin(rot);
      a.end[0] = c * Ve.x - sn * Ve.y; a.end[1] = sn * Ve.x + c * Ve.y; a.end[2] = Ve.z;
      return { ...layArm(skeleton.bones, a.slot * NB, a.st.S, a.st.e, Ve, Vup, rot, k, AR.detach?.atElbow ? freeElbow(V, W0, a.st.L.fore) : null), k };
    },
    /** WP-05 @param {number} n */
    setN(n) { for (const a of bySeat.values()) a.st.setN(n); nNow = n; },
    /** @param {number} seat the slot and the shoulder (seat frame) */
    info(seat) { const a = bySeat.get(seat); return a ? { slot: a.slot, S: a.st.S, elbow: a.st.elbow, lens: a.st.lens, k: a.st.k, L: { ...a.st.L }, wrist: [...a.end] } : null; },
    /** @param {number} seat */
    elbow(seat) { return bySeat.get(seat)?.st.elbow ?? null; },
    /** @param {number} seat */
    hide(seat) { const a = bySeat.get(seat); if (a) hideArm(skeleton.bones, a.slot * NB); },
    /**
     * A seat's colours as vertex colours (factor = tint ÷ base, as the steel's tint texture does).
     * @param {number} seat @param {(piece: string) => THREE.Color} factor
     */
    colour(seat, factor) {
      const a = bySeat.get(seat);
      if (!a) return;
      const col = /** @type {THREE.BufferAttribute} */ (geo.attributes.color);
      for (const r of geo.userData.ranges) {
        if (r.copy !== a.slot) continue;
        const c = factor(r.piece);
        for (let i = r.start; i < r.start + r.count; i++) col.setXYZ(i, c.r, c.g, c.b);
      }
      col.needsUpdate = true;
    },
    seats: () => [...bySeat.keys()],
    dispose() { root.parent?.remove(root); geo.dispose(); leather.geometry.dispose(); },
  };
}
