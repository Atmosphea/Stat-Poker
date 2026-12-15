// @ts-check
/**
 * The loose coins on the table: thrown, staged, sliding and landing (the owner, table.md "Coins, towers
 * and the check button"). Lane B2. One `InstancedMesh` per coin kind for everything at rest or in
 * flight, plus one transparent mesh for the coins being selected or carried (so five draw calls for
 * every coin on the table, however many). Geometry and metals are A4's (`coinGeometry`, `metals.coin`).
 *
 *   entry  {key, seat, kind, x, y, z, rot, tint, mover, phys, thrown}  one coin; table cm and radians
 *   field.add(e) / remove(key) / get(key) / entries() / ofSeat(seat) / clearSeat(seat) / clear()
 *   field.move(entry, {to, ms, delay, arc, spin, ease, onDone})   a timed slide with an arc and a spin
 *   field.fling(entry, {vx, vy, ...})                              launched on the physics world
 *   field.ghost(list)                                              the selected / held coins (clear, orange rim)
 *   field.update(dtMs)                                             per frame (physics phase): moves, drift, draws
 * A coin at rest is flat and its height comes from `stackZ` (the same on every client).
 */
import * as THREE from 'three';
import { COINS, TABLE } from '../../shared/config.js';
import { coinGeometry, COIN_FLAT, coinLook } from '../table/coins-mesh.js';
import { easeOutCubic, easeInOut } from '../fx/animator.js';
import B2 from '../config/b2.js';
import { THICK, DIAM, quantize, driftStep, stackZ, KINDS } from './logic.js';
import { createPhysics } from './physics.js';

/** @typedef {'G'|'S'|'K'} Kind */
/**
 * @typedef {object} Entry
 * @property {string} key          unique: `${seat}:${id}`
 * @property {number} seat
 * @property {string} id           the id on the wire (kind + number)
 * @property {Kind} kind
 * @property {number} x @property {number} y @property {number} z
 * @property {number} rot          yaw about z, radians
 * @property {boolean} [tint]      staged (thrown since the last action): faintly tinted
 * @property {boolean} [thrown]    counts as a thrown coin of the seat (not yet paid in)
 * @property {boolean} [hidden]
 * @property {any} [mover] @property {boolean} [phys] @property {number} [alpha]
 */

const Z = new THREE.Vector3(0, 0, 1);
const TINT = new THREE.Color(0.8, 0.9, 1.04), WHITE = new THREE.Color(1, 1, 1);

/**
 * @param {{ctx: any, table: any, root: THREE.Object3D, layout: () => any, wake: (r: string) => void, live?: boolean}} host
 */
export function createField(host) {
  const CAP = B2.fieldCap;
  const live = host.live !== false;
  /** @type {Record<Kind, THREE.InstancedMesh>} */
  const meshes = /** @type {any} */ ({});
  for (const c of COINS) {
    const k = /** @type {Kind} */ (c.id);
    const m = new THREE.InstancedMesh(coinGeometry(k), coinLook(host.table.metals.coin(k, c.diameterCm / 2)), CAP);
    m.name = 'b2:coins:' + k; m.count = 0; m.visible = false; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
    m.setColorAt(0, WHITE); // allocates instanceColor
    host.root.add(m);
    meshes[k] = m;
  }
  // the clear, orange-rimmed coins being selected or carried
  const ghostMat = new THREE.MeshStandardMaterial({ name: 'b2-ghost', color: '#ffe2b0', metalness: 0.4, roughness: 0.4, transparent: true, opacity: B2.select.opacity, depthWrite: false, emissive: new THREE.Color(B2.select.rim), emissiveIntensity: 0.18 });
  ghostMat.onBeforeCompile = sh => {
    sh.uniforms.uRim = { value: new THREE.Color(B2.select.rim) };
    sh.fragmentShader = 'uniform vec3 uRim;\n' + sh.fragmentShader.replace('#include <opaque_fragment>',
      'float rimF = pow(1.0 - clamp(abs(dot(normalize(vNormal), normalize(vViewPosition))), 0.0, 1.0), 1.6);\n  outgoingLight += uRim * rimF * 2.2;\n  diffuseColor.a = clamp(diffuseColor.a + rimF * 0.5, 0.0, 1.0);\n#include <opaque_fragment>');
  };
  const ghost = new THREE.InstancedMesh(coinGeometry('G'), ghostMat, 160);
  ghost.name = 'b2:ghost'; ghost.count = 0; ghost.visible = false; ghost.frustumCulled = false; ghost.renderOrder = 6;
  host.root.add(ghost);

  const physics = createPhysics();
  /** @type {Map<string, Entry>} */ const entries = new Map();
  /** @type {Set<(e: Entry) => void>} */ const restListeners = new Set();
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), qz = new THREE.Quaternion(), p = new THREE.Vector3(), s1 = new THREE.Vector3(1, 1, 1), s2 = new THREE.Vector3();
  let dirty = true, stackDirty = true, ghostList = /** @type {{kind: Kind, x: number, y: number, z: number, rot?: number}[]} */ ([]), ghostDirty = false;
  /** @type {Map<string, number>} */ let zOf = new Map();
  /** WP-09 item 126: the order coins came to rest in (a stack is built bottom up in that order) */
  let restSeq = 0;
  /** @type {Set<Entry>} */ const moving = new Set();
  /** @type {Set<Entry>} */ const drifting = new Set();
  const bounds = (/** @type {number} */ seat) => host.layout().bounds[seat] ?? null;
  const decide = Object.create(null);
  void decide;

  /** @param {Entry} e @returns {Entry} */
  function add(e) {
    const old = entries.get(e.key);
    if (old) remove(e.key);
    e.z ??= 0; e.rot ??= 0; e.alpha ??= 1;
    entries.set(e.key, e);
    stackDirty = dirty = true;
    if (!e.mover && !e.phys) checkDrift(e);
    host.wake('b2:coin');
    return e;
  }
  /**
   * A slide that is replaced, cut short or removed before its delay ran out still owes its `onStart`
   * (play.js counts a paid coin on its tower until then: `leave`). Fire it once, marked skipped, so no
   * coin is ever drawn on a tower after it has gone (lane Z: phantom Knuts after big all-ins).
   * @param {Entry} e
   */
  function flushStart(e) {
    const m = e.mover;
    if (!m || m.started) return;
    m.started = true;
    try { m.onStart?.(true); } catch (err) { console.error(err); }
  }
  /** @param {string} key */
  function remove(key) {
    const e = entries.get(key);
    if (!e) return;
    flushStart(e);
    if (e.phys) physics.remove(key);
    moving.delete(e); drifting.delete(e);
    entries.delete(key);
    stackDirty = dirty = true;
  }
  /** @param {Entry} e */
  function checkDrift(e) {
    // WP-04 pass 2 (lane P, idle gate): only a coin still on the field drifts. A slide's onDone may remove
    // its coin (a throw into the pot) just before rest() lands here; adding it back left an invisible coin
    // "drifting home" and the stage awake at ~55 redraws/s through the ante step ('b2:coins')
    if (entries.get(e.key) !== e) { drifting.delete(e); return; }
    const b = bounds(e.seat);
    if (b && b.distance(e.x, e.y) < 0) drifting.add(e); else drifting.delete(e);
  }

  /**
   * A timed slide from where the coin is to `to` with an arc (cm) and a spin (rad). A negative `delay`
   * is not allowed; the coin stays hidden until its delay is over when `hideUntil` is set.
   * @param {Entry} e @param {{to: {x: number, y: number, z?: number}, ms: number, delay?: number, arc?: number, spin?: number, rot?: number, ease?: 'out'|'inOut'|'lin'|'in', hideUntil?: boolean, onStart?: (skipped?: boolean) => void, onDone?: () => void}} o
   */
  function move(e, o) {
    const now = performance.now();
    flushStart(e);
    e.mover = { x0: e.x, y0: e.y, z0: e.z, r0: e.rot, to: o.to, rot: o.rot ?? e.rot, ms: Math.max(1, o.ms), t0: now + (o.delay ?? 0), arc: o.arc ?? 0, spin: o.spin ?? 0, ease: o.ease ?? 'inOut', onDone: o.onDone, onStart: o.onStart, started: false };
    if (o.hideUntil) e.hidden = true;
    drifting.delete(e);
    moving.add(e); stackDirty = dirty = true;
    host.wake('b2:move');
    return e;
  }

  /**
   * Launch a coin on the physics world. Returns false when 60 bodies are live already (it is then
   * dropped flat where it stands).
   * @param {Entry} e @param {{vx: number, vy: number, vz?: number, spin?: number, tilt?: [number, number]}} o
   */
  function launch(e, o) {
    flushStart(e);
    e.mover = null; moving.delete(e); drifting.delete(e);
    const ok = physics.add({ id: e.key, kind: e.kind, x: e.x, y: e.y, z: Math.max(e.z, THICK[e.kind]), vx: o.vx, vy: o.vy, vz: o.vz ?? 0, spin: o.spin ?? 0, tilt: o.tilt, angle: e.rot });
    e.phys = ok;
    if (!ok) { rest(e); }
    stackDirty = dirty = true; host.wake('b2:launch');
    return ok;
  }

  /** a coin stops: flat, on the 1 mm / 1° grid @param {Entry} e */
  function rest(e) {
    if (e.phys) { physics.remove(e.key); e.phys = false; }
    // round 3 (lane C): a coin its slide's onDone has already taken off the field (paid to a tower) does not land again
    // here: it used to clink and report a landing at its old owner's seat after the magnet had delivered it
    if (entries.get(e.key) !== e) return;
    // WP-09 item 126 (the owner: "dropping chips onto another stack: they must stack properly"): a coin that comes to rest
    // over a resting coin of the same seat snaps onto that stack's top (its centre), and lands last (`seq`), so it is
    // drawn on top, never inside or under it
    const r = DIAM[e.kind] / 2;
    let under = null, top = -1;
    for (const o of entries.values()) {
      if (o === e || o.seat !== e.seat || o.mover || o.phys || o.hidden) continue;
      if (Math.hypot(o.x - e.x, o.y - e.y) >= (r + DIAM[o.kind] / 2) * B2.rest.stackOverlap) continue;
      const h = zOf.get(o.key) ?? 0;
      if (h > top) { top = h; under = o; }
    }
    if (under) { e.x = under.x; e.y = under.y; }
    /** @type {any} */ (e).seq = ++restSeq;
    const g = quantize(e.x, e.y, e.rot);
    e.x = g.x; e.y = g.y; e.rot = g.a * Math.PI / 180; e.z = 0;
    checkDrift(e);
    stackDirty = dirty = true;
    for (const f of restListeners) f(e);
  }

  /** @param {number} k @param {string} ease */
  const eased = (k, ease) => (ease === 'out' ? easeOutCubic(k) : ease === 'lin' ? k : ease === 'in' ? k * k * k : easeInOut(k));

  /** per-frame: slides, bodies, drift, then the matrices @param {number} dtMs @returns {boolean} still moving */
  function update(dtMs) {
    const now = performance.now();
    let busy = false;
    // slides
    for (const e of [...moving]) {
      const m = e.mover;
      if (!m) { moving.delete(e); continue; }
      if (now < m.t0) { busy = true; continue; }
      if (!m.started) { m.started = true; e.hidden = false; m.x0 = e.x; m.y0 = e.y; m.z0 = e.z; m.r0 = e.rot; m.onStart?.(); }
      const k = Math.min(1, (now - m.t0) / m.ms), f = eased(k, m.ease);
      e.x = m.x0 + (m.to.x - m.x0) * f;
      e.y = m.y0 + (m.to.y - m.y0) * f;
      const zt = m.to.z ?? 0;
      e.z = m.z0 + (zt - m.z0) * f + Math.sin(Math.PI * k) * m.arc + (k > 0.9 ? 0 : 0);
      e.rot = m.r0 + (m.rot - m.r0) * f + m.spin * k;
      dirty = true; busy = true;
      if (k >= 1) {
        e.mover = null; moving.delete(e);
        e.z = 0; e.x = m.to.x; e.y = m.to.y; e.rot = m.rot + m.spin;
        stackDirty = true;
        m.onDone?.();
        rest(e);
      }
    }
    // bodies
    if (physics.count) {
      const asleep = physics.step(dtMs);
      for (const key of physics.ids()) {
        const e = entries.get(key), r = physics.read(key);
        if (!e || !r) { physics.remove(key); continue; }
        e.x = r.x; e.y = r.y; e.z = r.z;
        // yaw of the body (its flat face stays up closely enough; see settle)
        q.set(r.qx, r.qy, r.qz, r.qw);
        const yaw = Math.atan2(2 * (r.qw * r.qz + r.qx * r.qy), 1 - 2 * (r.qy * r.qy + r.qz * r.qz));
        e.rot = yaw; /** @type {any} */ (e).q = [r.qx, r.qy, r.qz, r.qw];
      }
      for (const key of asleep) { const e = entries.get(key); if (e) { /** @type {any} */ (e).q = null; rest(e); } }
      dirty = true; busy = true;
    }
    // drift home
    if (drifting.size) {
      const dt = dtMs / 1000;
      for (const e of [...drifting]) {
        if (entries.get(e.key) !== e) { drifting.delete(e); continue; } // removed meanwhile (see checkDrift)
        const b = bounds(e.seat);
        let nx = b ? driftStep(b, e.x, e.y, dt) : null;
        // a coin that no longer gets closer (or has drifted for 4 s) is home enough: settle it, so a resting field returns false
        const t0 = (/** @type {any} */ (e)).driftT0 ??= performance.now();
        if (nx && (Math.hypot(nx.x - e.x, nx.y - e.y) < 1e-4 || performance.now() - t0 > 4000)) nx = null;
        if (!nx) { /** @type {any} */ (e).driftT0 = undefined; drifting.delete(e); const g = quantize(e.x, e.y, e.rot); e.x = g.x; e.y = g.y; for (const f of restListeners) f(e); continue; }
        e.x = nx.x; e.y = nx.y; dirty = stackDirty = true; busy = true;
      }
    }
    if (stackDirty) {
      zOf = stackZ([...entries.values()].filter(e => !e.mover && !e.phys).map(e => ({ key: e.key, kind: e.kind, x: e.x, y: e.y, seq: /** @type {any} */ (e).seq ?? 0 })));
      stackDirty = false; dirty = true;
    }
    if (dirty) draw();
    if (ghostDirty) drawGhost();
    return busy;
  }

  function draw() {
    /** @type {Record<Kind, number>} */ const n = { G: 0, S: 0, K: 0 };
    for (const e of entries.values()) {
      if (e.hidden) continue;
      const mesh = meshes[e.kind];
      if (n[e.kind] >= CAP) continue;
      const flat = !e.mover && !e.phys;
      const z = flat ? (zOf.get(e.key) ?? THICK[e.kind] / 2) : Math.max(e.z, 0) + THICK[e.kind] / 2 * (e.phys ? 0 : 1);
      p.set(e.x, e.y, e.phys ? e.z : z);
      const tq = /** @type {any} */ (e).q;
      if (e.phys && tq) q.set(tq[0], tq[1], tq[2], tq[3]).multiply(COIN_FLAT);
      else q.setFromAxisAngle(Z, e.rot).multiply(COIN_FLAT);
      const i = n[e.kind]++;
      mesh.setMatrixAt(i, m4.compose(p, q, s1));
      mesh.setColorAt(i, e.tint ? TINT : WHITE);
    }
    for (const k of KINDS) {
      // an empty InstancedMesh still costs a draw call (and a shadow one): hide it (lane Z, draw-call budget)
      const m = meshes[k]; m.count = n[k]; m.visible = n[k] > 0; m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    dirty = false;
    host.wake('b2:coins');
  }
  /** WP-02 items 29, 49–51: other players' lifted coins, drawn in the same clear ghost mesh (key → list) @type {Map<string, {kind: Kind, x: number, y: number, z: number, rot?: number}[]>} */
  const extraGhosts = new Map();
  function drawGhost() {
    let i = 0;
    for (const g of [...ghostList, ...[...extraGhosts.values()].flat()]) {
      if (i >= 160) break;
      const sx = DIAM[g.kind] / DIAM.G, sz = THICK[g.kind] / THICK.G;
      p.set(g.x, g.y, g.z);
      q.setFromAxisAngle(Z, g.rot ?? 0).multiply(COIN_FLAT);
      ghost.setMatrixAt(i++, m4.compose(p, q, s2.set(sx, sz, sx)));
    }
    ghost.count = i; ghost.visible = i > 0; ghost.instanceMatrix.needsUpdate = true; ghostDirty = false;
    host.wake('b2:ghost');
  }

  return {
    meshes, ghostMesh: ghost, physics,
    add, remove, move, launch, rest, update,
    /** @param {string} key */ get: key => entries.get(key) ?? null,
    entries: () => [...entries.values()],
    /** @param {number} seat */ ofSeat: seat => [...entries.values()].filter(e => e.seat === seat),
    /** @param {number} seat */ clearSeat(seat) { for (const e of [...entries.values()]) if (e.seat === seat) remove(e.key); },
    clear() { for (const k of [...entries.keys()]) remove(k); },
    /** The clear, orange coins (selection / carried stack). @param {{kind: Kind, x: number, y: number, z: number, rot?: number}[]} list */
    setGhost(list) { ghostList = list; ghostDirty = true; host.wake('b2:ghost'); },
    /** WP-02: another seat's lifted coins (an empty list clears them). @param {string} key @param {{kind: Kind, x: number, y: number, z: number, rot?: number}[]} list */
    setExtraGhost(key, list) { if (list.length) extraGhosts.set(key, list); else extraGhosts.delete(key); ghostDirty = true; host.wake('b2:ghost'); },
    /** call after a coin's fields changed from outside @param {Entry} e */
    touch(e) { stackDirty = dirty = true; if (!e.mover && !e.phys) checkDrift(e); host.wake('b2:touch'); },
    /** the layout changed (seat count / your seat): coins keep their table position; drift is re-judged */
    relayout() { for (const e of entries.values()) if (!e.mover && !e.phys) checkDrift(e); stackDirty = dirty = true; },
    /** @param {(e: Entry) => void} fn @returns {() => void} */
    onRest(fn) { restListeners.add(fn); return () => { restListeners.delete(fn); }; },
    /** after a WebGL context restore */
    restore() { dirty = true; for (const m of Object.values(meshes)) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; } ghost.instanceMatrix.needsUpdate = true; },
    stats: () => ({ entries: entries.size, bodies: physics.count, moving: moving.size, drifting: drifting.size, drawn: { G: meshes.G.count, S: meshes.S.count, K: meshes.K.count }, ghosts: ghost.count }),
    /** where each resting coin sits in height (tests) */
    heightOf: (/** @type {string} */ key) => zOf.get(key) ?? null,
    zOf: () => zOf,
    dispose() { for (const m of Object.values(meshes)) { m.geometry.dispose(); m.dispose(); host.root.remove(m); } ghost.geometry.dispose(); ghostMat.dispose(); host.root.remove(ghost); physics.clear(); entries.clear(); },
    TABLE,
  };
}
