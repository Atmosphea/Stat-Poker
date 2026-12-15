// @ts-check
/**
 * Other players' gauntlets (the owner, table.md "Other players"; a4-table.md item 8). Lane A4.
 *
 * Each other seat gets the build's gauntlet in its light version (LOD1, no reflection cube, no bloom
 * layer), built the first time that seat's cursor arrives and placed in a frame turned to that seat,
 * so its arm comes in from that player's side exactly as yours does from yours. The presence
 * buffer (client/net/presence.js, lane A2) gives each seat's interpolated cursor; the hand follows
 * it while that seat is in gauntlet mode and freezes where it was while their spark is out (the
 * kit's freeze). A seat that goes quiet fades its hand out.
 *
 * Draw calls (a4-table.md: ≤ 180 with 8 seats): the remote hands are drawn together. Each hand's
 * rigid plates ride its bones as usual but are hidden; one InstancedMesh per plate draws that
 * plate for every remote hand from their world matrices (about 20 draws for all seven, instead of
 * ~23 each). The leather sleeve is skinned, so it stays one draw per hand; rivets are left off (the
 * light version); only the hand and forearm shadow proxies cast, instanced the same way. Each
 * instance is tinted from that seat's colours (snapshot `colours`), until B4's shell takes over.
 *
 * Cursors travel in the canonical frame (seat 0 at the bottom, shared/layout.js with you = 0);
 * `toView` / `toCanonical` turn them for this client (your seat at the bottom).
 *
 * WP-02 lane G (item 30, and 31–47, 86 for everyone): this file is lane G's now. Each remote hand
 * reads the cursor's contract extras (curl, palm, phase, u, v) through its own 100 ms interpolation
 * buffer (`net:cursor`), so it moves exactly as that player's own hand does: the wrist from u, v,
 * the half curl, the open palm, the spark's phase (frozen and pointing at the spark off an edge, at
 * its door when going in) with that seat's release animation (`snap.seats[i].release`), and its arm
 * (client/arm createArmPool: every remote arm in two draws). A seat still at the table keeps its
 * hand on the table when its cursor goes quiet (never fades while the seat is there).
 */
import * as THREE from 'three';
import { seatAngle } from '../../shared/layout.js';
import { createGauntlet } from '../kit/gauntlet/index.js';
import { gauntletRig as RIG } from '../kit/config/motion.js';
import { POSES } from '../kit/gauntlet/poses.js';
import { BLOOM_LAYER } from '../kit/scene/placeholders.js';
import { PROXY_LAYER } from '../kit/gauntlet/model.js';
import { SEATS } from '../../shared/config.js';
import A4 from '../config/a4.js';
import G2 from '../config/r2g.js';
import { RING, RELEASES } from '../../shared/config.js';
import { doorPos } from '../../shared/layout.js';
import { createArmPool } from '../arm/index.js';
import { bankOf, regionDepth, nearestInRegion, attachedNow, edgeExit } from '../arm/attach.js';
import { patchRemote, pullForward, leanFade, INST_A, setSections, updateChalice, remoteAlphaAt, SHARED, ctlDist } from '../arm/fade.js';
import { createRelease } from '../kit/gauntlet/release.js';
import { wristFromUV, doorK, edgeCurl, indexCurl, angleDiff, smooth } from '../kit/gauntlet/wristmap.js';
import { tintColour } from '../kit/gauntlet/shell.js';
import { colourOf } from '../kit/gauntlet/pieces.js';
import { createGauntletSteel, createLeather } from '../kit/materials/index.js';
import { gauntlet as GR } from '../kit/config/render.js';
import B4 from '../config/b4.js';
import { on as onBus } from '../kit/bus.js';
import { clock } from '../kit/util/clock.js';
import { vc } from '../kit/debug.js';
import { timed } from '../arm/cost.js';
import { engine } from '../kit/audio/index.js';
import { createSpark } from '../kit/gauntlet/spark.js';
import { spark as MS } from '../kit/config/motion.js';
import { spinPath } from '../kit/gauntlet/release.js';
/** wave 2b (audit rows 4, 5): the poses a remote hand shows (the wire's CURSOR_POSES the kit has) */
const REMOTE_POSES = ['hover', 'point', 'pinch', 'carry', 'tap', 'display', 'stretch'];

/**
 * The contract extras of every remote cursor, kept per seat and played back 100 ms late (as the
 * positions are), so pose and position stay in step. Booleans and the phase switch at their sample.
 */
export function createExtrasBuffer(now = () => performance.now()) {
  /** @type {Map<number, {t: number, curl: number, u: number, v: number, palm: boolean, phase: string, has: boolean}[]>} */
  const by = new Map();
  const off = onBus('net:cursor', (/** @type {{cursors: any[]}} */ d) => {
    const t = now();
    for (const c of d?.cursors ?? []) {
      const a = by.get(c.seat) ?? [];
      const prev = a[a.length - 1];
      const u = c.su ?? c.u, v = c.sv;
      a.push({ t, curl: c.curl ?? prev?.curl ?? 0, u: u ?? prev?.u ?? 0.5, v: v ?? prev?.v ?? 0.5, palm: c.palm ?? prev?.palm ?? false, phase: c.phase ?? (c.mode === 'spark' ? 'out' : 'hand'), has: u !== undefined || c.phase !== undefined });
      if (a.length > G2.remote.keep) a.shift();
      by.set(c.seat, a);
    }
  });
  return {
    /** @param {number} seat @param {number} [t] */
    sample(seat, t = now()) {
      const a = by.get(seat);
      if (!a?.length) return null;
      const at = t - G2.remote.delayMs;
      let i = a.length - 1;
      while (i > 0 && a[i - 1].t > at) i--;
      const b = a[i], p = a[i - 1];
      if (!p || at >= b.t) return { ...b };
      const k = Math.max(0, Math.min(1, (at - p.t) / (b.t - p.t || 1)));
      return { t: at, curl: p.curl + (b.curl - p.curl) * k, u: p.u + (b.u - p.u) * k, v: p.v + (b.v - p.v) * k, palm: k < 0.5 ? p.palm : b.palm, phase: k < 1 ? p.phase : b.phase, has: b.has };
    },
    by, dispose: off,
  };
}

const D = Math.PI / 180;

/** Canonical (seat 0 at the bottom) → this client's view. @param {number} n @param {number} you @param {number} x @param {number} y */
export function toView(n, you, x, y) {
  const r = you * 2 * Math.PI / n, c = Math.cos(r), s = Math.sin(r);
  return { x: c * x - s * y, y: s * x + c * y };
}
/** This client's view → canonical. @param {number} n @param {number} you @param {number} x @param {number} y */
export function toCanonical(n, you, x, y) { return toView(n, -you % n + n, x, y); }

/**
 * @param {{ctx: import('../pot/index.js').StageCtx, presence: {sample(now?: number): {seat: number, x: number, y: number, z: number, pose: string, mode: string}[]}, store: any, anim: import('../fx/animator.js').Animator}} host
 */
export function createOthers(host) {
  const { ctx } = host;
  /** @type {Map<number, any>} */
  const hands = new Map();
  // WP-02 lane G: the extras buffer and every remote arm (two draws for all of them)
  const extras = createExtrasBuffer();
  const armSteel = createGauntletSteel(ctx.tex, { envMapIntensity: GR.envMapIntensity });
  /** @type {any} */ (armSteel).vertexColors = true;
  armSteel.name = 'arms-remote-steel';
  const armLeather = createLeather(ctx.tex);
  const arms = createArmPool({ scene: ctx.scene, steel: armSteel, leather: armLeather, slots: SEATS.max - 1, lod: 1 });
  // WP-03 (checker I-3): remote arms fade to 15 % over any section that isn't theirs and over the
  // chalice; a shoulder leaning in past the arm's reach fades out (client/arm/fade.js)
  arms.root.traverse((/** @type {any} */ m) => { m.renderOrder = G2.fade.renderOrder; });
  const fadeU = patchRemote([armSteel, armLeather], /** @type {any} */ (ctx).camera ?? /** @type {any} */ (vc).stage?.camera);
  pullForward([armSteel, armLeather]); // WP-08 item 111: drawn over everything on the table
  const shW = new THREE.Vector3();
  /** this seat's slot: its axis angle (view frame) and its shoulder (view cm) @param {number} seat @param {number} rot @param {any} L */
  function fadeSlot(seat, rot, L) {
    const a = arms.info(seat);
    if (!a || !fadeU) return;
    fadeU.uVcSeatA.value[a.slot] = seatAngle(L.n, seat, L.you);
    // WP-04: the shoulder always fades out (w ≥ 0), further when leaning in
    shW.set(a.S.x, a.S.y, a.S.z).applyAxisAngle(Z, rot);
    fadeU.uVcSh.value[a.slot].set(shW.x, shW.y, shW.z, leanFade(a.S.lean ?? 0));
  }
  /** WP-04: the chalice's object (the GLB when it shows, else the code-built pot), looked up once a second @param {number} t @param {number} n */
  let chalObj = /** @type {THREE.Object3D|null} */ (null), chalAt = -1e9, chalN = -1;
  /** @param {number} t @param {number} n */
  function chalice(t, n) {
    if (t - chalAt < 1000 && n === chalN && chalObj) return false;
    chalAt = t;
    const glb = ctx.scene.getObjectByName('pot:chalice');
    const o = glb?.visible ? glb : ctx.scene.getObjectByName('pot:model') ?? null;
    chalObj = o; chalN = n;
    return true; // re-measure (cheap, once a second: the GLB may have just loaded)
  }
  /**
   * WP-04 (re-check I-3): a remote hand reaches at most `G2.remote.reachCm` past its own section's
   * edge (at right angles to the edge). Server bots wander the whole table; this keeps their hands
   * (and so their arms) off other players' sections. View frame. @param {THREE.Vector3} p @param {number} seatA @param {number} n
   */
  function capReach(p, seatA, n) {
    const r = Math.hypot(p.x, p.y);
    if (r < 1e-3) return p;
    const a = Math.atan2(p.y, p.x), d = angleDiff(a, seatA), half = Math.PI / n, over = Math.abs(d) - half;
    if (over <= 0) return p;
    const cap = G2.remote.reachCm;
    // distance past the edge ray, at right angles to it (behind the centre: the whole distance)
    const past = over < Math.PI / 2 ? r * Math.sin(over) : r;
    if (past <= cap) return p;
    const keep = half + Math.asin(Math.min(1, cap / r));
    const a2 = seatA + Math.sign(d || 1) * keep;
    p.x = Math.cos(a2) * r; p.y = Math.sin(a2) * r;
    return p;
  }
  // ── wave 2b (audit row 3): every remote spark, live, in every phase ─────────────────────
  // The kit's own spark (core, halo, trail, embers, the leave burst) per remote seat, painted on
  // #fx like yours (2D: no draw calls). hand: in their socket; out: it leaves on their release's
  // spin and follows their pointer; door: it flies straight in; inside: a dim glow at their door;
  // back: from their door to their hand.
  const sparkW = new THREE.Vector3(), sockW = new THREE.Vector3(), spDir = new THREE.Vector3();
  /** @param {number} seat */
  const sparkRng = seat => { let x = (seat + 1) * 2654435761 >>> 0; const next = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; return { next, range: (/** @type {number} */ a, /** @type {number} */ b) => a + (b - a) * next() }; };
  const fxPaint = Object.assign((/** @type {CanvasRenderingContext2D} */ c) => {
    for (const h of hands.values()) {
      if (!h.sp || !h.g.root.visible) continue;
      const a0 = c.globalAlpha;
      c.globalAlpha = a0 * h.spDim;
      h.sp.paint(c);
      c.globalAlpha = a0;
    }
  }, { idle: () => { for (const h of hands.values()) if (h.sp && h.sp.state.alpha > 0.002) return false; return true; } });
  /** the stage's 2D overlays (the stage ctx doesn't carry them; the stage exposes them) */
  const fxSet = () => /** @type {any} */ (ctx).overlays?.fxPainters ?? /** @type {any} */ (vc).stage?.three?.overlays?.fxPainters ?? null;
  let painting = false;
  /** where a remote spark is now (view cm), by phase; also starts its flights @param {any} h @param {number} now @param {number} dt @param {any} L */
  function stepSpark(h, now, dt, L) {
    if (!painting) { const set = fxSet(); if (set) { set.add(fxPaint); painting = true; } }
    h.sp ??= createSpark({ rng: sparkRng(h.seat), emit: () => {}, now: () => clock.now() });
    h.spPhase ??= 'hand'; h.spFrom ??= new THREE.Vector3(); h.spAt ??= new THREE.Vector3(); h.spDim ??= 1;
    if (h.seat === undefined) return;
    if (h.g.model.bones.index3) { (h.g.model.socket ?? h.g.helpers.pointerTip).getWorldPosition(sockW); }
    const door = doorPos(L.n, h.seat, L.you);
    if (h.phase !== h.spPhase) {
      // a new flight from wherever it is now
      h.spFrom.copy(h.spAt.lengthSq() ? h.spAt : sockW); h.spT0 = now; h.spWas = h.spPhase; h.spPhase = h.phase;
      if (h.phase === 'out' || h.phase === 'door') {
        const q = toScreen(sockW), to = h.phase === 'out' ? toScreen(spDir.set(h.spark.x, h.spark.y, 3)) : toScreen(spDir.set(door.x, door.y, 3));
        h.sp.burst(q.x, q.y, Math.atan2(to.y - q.y, to.x - q.x), MS.leaveBurst);
      }
    }
    const at = now - (h.spT0 ?? 0), A = G2.release.anims[h.rel?.kind ?? 0] ?? G2.release.anims[0];
    let dim = 1;
    if (h.phase === 'hand') {
      // back from their door (or caught off an edge): fly to the socket, then sit in it
      const f = h.spWas && h.spWas !== 'hand' ? Math.min(1, at / G2.door.flyMs) : 1;
      sparkW.copy(h.spFrom).lerp(sockW, easeIO(f));
      dim = 0.75;
    } else if (h.phase === 'out') {
      // leaves on their release's matched spin, then rides their pointer
      const f = Math.max(0, Math.min(1, (at - G2.release.sparkAtMs) / Math.max(1, A.ms * 0.6)));
      const to = new THREE.Vector3(h.spark.x, h.spark.y, 3);
      const dir = Math.atan2(to.y - sockW.y, to.x - sockW.x);
      const q = spinPath(A.style, f, A.turns, dir);
      sparkW.copy(sockW).lerp(to, q.g);
      const span = Math.min(14, sockW.distanceTo(to)) * 0.25 * A.radius;
      sparkW.x += q.ox * span; sparkW.y += q.oy * span;
    } else {
      const to = new THREE.Vector3(door.x, door.y, 3);
      const f = Math.min(1, at / G2.door.flyMs);
      sparkW.copy(h.spFrom).lerp(to, easeIO(f));
      if (h.phase === 'inside') dim = 0.45;
    }
    const before = toScreen(h.spAt.lengthSq() ? h.spAt : sparkW), q = toScreen(sparkW);
    const sp = dt > 0 ? h.spAt.distanceTo(sparkW) / (dt / 1000) : 0;
    // WP-04 pass 2 (requests/wp04-p.md 1): a spark sitting at its door / inside is not motion
    h.spMoved = h.spAt.distanceToSquared(sparkW) > G2.remote.stillCm ** 2;
    h.spAt.copy(sparkW); h.spDim = dim;
    h.sp.state.alpha = h.alpha; // the caller owns the spark's visibility (as the controller does for yours)
    h.sp.update(dt, { x: q.x, y: q.y, speedCm: sp, vx: dt > 0 ? (q.x - before.x) / (dt / 1000) : 0, vy: dt > 0 ? (q.y - before.y) / (dt / 1000) : 0, visible: h.g.root.visible });
  }
  /** @param {THREE.Vector3} v */
  const toScreen = v => ctx.project(v.x, v.y, v.z);
  /** tests: every remote spark (view cm, screen px, phase) */
  const sparks = () => [...hands.values()].filter(h => h.sp).map(h => ({ seat: h.seat, phase: h.spPhase, at: h.spAt.toArray().map((/** @type {number} */ x) => +x.toFixed(2)), alpha: +h.sp.state.alpha.toFixed(3), x: Math.round(h.sp.state.x), y: Math.round(h.sp.state.y), dim: h.spDim }));
  const handQ = new THREE.Quaternion(), qa = new THREE.Quaternion();
  const Z = new THREE.Vector3(0, 0, 1), Y = new THREE.Vector3(0, 1, 0);
  const AIM = RIG.hand === 'left' ? RIG.left : RIG;
  let built = 0, lastMove = -1e9;
  /** WP-05: each seat's bank mat (view frame), rebuilt when the layout changes */
  /** @type {Map<number, any>} */ const banks = new Map();
  let bankN = 0, bankYou = -1;

  // ── WP-06 item 5: matrices ───────────────────────────────────────────────────────────────
  let walking = false;
  const UMW = THREE.Object3D.prototype.updateMatrixWorld;
  /** a remote hand's frame: walked only by drawInstances (the scene's automatic walk passes it by) @this {THREE.Object3D} @param {boolean} [force] */
  function walkOwn(force) { if (walking) UMW.call(this, force); }
  const FX = /^release-fx-/;
  /**
   * The parts of a remote hand whose local transform never changes: every mesh (plates, proxies, rivets, the leather's
   * object) hangs rigidly from a bone. Bones move (the pose, the release) and the release animations' own groups move
   * their parts: those stay live. Frozen parts keep their matrix; their world matrix still follows their bone.
   * @param {any} g
   */
  function freezeStatic(g) {
    let n = 0;
    g.root.traverse((/** @type {any} */ o) => {
      if (o === g.root || o.isBone || !o.isMesh) return;
      for (let p = o; p && p !== g.root; p = p.parent) if (FX.test(p.name)) return;
      o.updateMatrix(); o.matrixAutoUpdate = false; n++;
    });
    frozen += n;
  }
  let frozen = 0;
  /** WP-06 item 5 (tests): what the scene's automatic matrix walk visits now, and the remote hands' share */
  function matrixStats() {
    let visited = 0, auto = 0, remoteAll = 0, remoteAuto = 0;
    /** @param {THREE.Object3D} o @param {boolean} skip */
    const walk = (o, skip) => {
      const own = Object.prototype.hasOwnProperty.call(o, 'updateMatrixWorld') && o.updateMatrixWorld === walkOwn;
      if (own) { o.traverse(x => { remoteAll++; if (x.matrixAutoUpdate) remoteAuto++; }); return; }
      visited++; if (o.matrixAutoUpdate) auto++;
      for (const c of o.children) walk(c, skip);
    };
    walk(ctx.scene, false);
    return { sceneWalkVisits: visited, sceneWalkAutoUpdates: auto, remoteHandObjects: remoteAll, remoteHandAutoUpdates: remoteAuto, remoteFrozen: frozen, handsDrawn: [...hands.values()].filter(h => h.g.root.visible).length, hands: hands.size };
  }

  /** @param {number} seat */
  function make(seat) {
    const g = createGauntlet({ scene: ctx.scene, post: ctx.post, tex: ctx.tex, lights: /** @type {any} */ (ctx.lights), tier: /** @type {any} */ (ctx.tier()), seat, remote: true });
    const frame = new THREE.Group();
    frame.name = `others:seat:${seat}`;
    // WP-06 item 5 (requests/wp05-c.md 6: "~890 Object3Ds re-walked every frame, hidden or not"): the scene's own
    // per-frame walk skips every remote hand; drawInstances updates the drawn ones itself (it did already, forced), so
    // a hidden hand costs nothing and a shown one is walked once, not twice
    frame.updateMatrixWorld = walkOwn;
    ctx.scene.add(frame);
    g.root.parent?.remove(g.root);
    frame.add(g.root);
    // the light version: no bloom pass for remote hands (draw calls), their shadow proxy still casts
    g.root.traverse((/** @type {THREE.Object3D} */ o) => { o.layers.disable(BLOOM_LAYER); if (/** @type {any} */ (o).isMesh && !o.layers.isEnabled(0)) return; /** @type {any} */ (o).castShadow = false; });
    const colours = host.store?.snap?.seats?.[seat]?.colours;
    if (colours) try { g.setColours(colours); } catch { /* B4's */ }
    built++;
    register(g);
    freezeStatic(g);
    const L = ctx.layout();
    const rest = L.seats[seat]?.handRest ?? { x: 0, y: 0 };
    // WP-04: this hand's leather fades as its plates and arm do
    if (g.model.leather) /** @type {any} */ (g.model.leather).renderOrder = G2.fade.renderOrder;
    const fadeL = patchRemote([/** @type {any} */ (g.model.leather)?.material].filter(Boolean), /** @type {any} */ (ctx).camera, 'hand');
    pullForward([/** @type {any} */ (g.model.leather)?.material]); // WP-08 item 111
    const h = {
      fadeL, seat, frame, g, tip: new THREE.Vector3(rest.x, rest.y, A4.others.hoverZ), target: new THREE.Vector3(rest.x, rest.y, A4.others.hoverZ), alpha: 0, mode: 'gauntlet', seen: 0,
      // WP-02 lane G
      phase: 'hand', spark: new THREE.Vector3(), yaw: 0, pitch: 0, curl: 0, palmK: 0, pointK: 0, edgeK: 0, side: 'right', u: 0.5, rel: /** @type {any} */ (null), relSeen: '',
    };
    hands.set(seat, h);
    // wave 2b: a hand that appears after the last snapshot takes that seat's colours now (segments
    // and arm plates included), not at the next snapshot, which may be a while off
    const c0 = host.store?.snap?.seats?.[seat]?.colours;
    if (c0) { try { h.g.setColours(c0); } catch { /* B4's */ } colourArm(seat); }
    return h;
  }

  // ── the instancer ─────────────────────────────────────────────────────────────────────────
  /** @type {Map<string, {im: THREE.InstancedMesh, piece: string}>} */
  const slots = new Map();
  /** per gauntlet: key → its hidden part @type {WeakMap<any, Map<string, THREE.Object3D>>} */
  const partsOf = new WeakMap();
  const KEEP_PROXY = /proxy-(hand|forearm)$/;
  /** the inkwell's piece a plate belongs to (for the tint) @param {string} name */
  const pieceOf = name => /thumb/.test(name) ? 'thumb' : /index/.test(name) ? 'index' : /middle/.test(name) ? 'middle' : /ring/.test(name) ? 'ring' : /little/.test(name) ? 'little'
    : /Cap/.test(name) ? 'tipCap' : /knuck/.test(name) ? 'knucklePlate' : /wrist/i.test(name) ? 'wristLames' : /cuff/.test(name) ? 'cuff' : /strap|buckle/.test(name) ? 'leather'
      : /vambrace|forearm/.test(name) ? 'vambrace' : 'backPlate';
  /** @param {any} g */
  /**
   * One copy of each remote hand's geometry (checker stage 3, item 22: GPU memory). Every remote
   * hand is built at the same light LOD from the same rest pose, so its plates, merged plates,
   * proxies, rivets and leather are vertex-for-vertex the first remote hand's. Later hands drop
   * their own copies and point at the first one's (the instancer draws those anyway; the skinned
   * leather shares its geometry and keeps its own skeleton).
   * @type {Map<string, THREE.BufferGeometry>}
   */
  const shared = new Map();
  let sharedBytes = 0;
  /** @param {THREE.BufferGeometry} a @param {THREE.BufferGeometry} b */
  const same = (a, b) => {
    const ka = Object.keys(a.attributes).sort().join(), kb = Object.keys(b.attributes).sort().join();
    return ka === kb && a.attributes.position?.count === b.attributes.position?.count && (a.index?.count ?? -1) === (b.index?.count ?? -1);
  };
  /** @param {THREE.BufferGeometry} g */
  const bytesOf = g => Object.values(g.attributes).reduce((s, a) => s + /** @type {any} */ (a).array.byteLength, 0) + (g.index?.array.byteLength ?? 0);
  /** @param {any} g */
  function share(g) {
    /** @type {Map<string, number>} */ const seen = new Map();
    g.root.traverse((/** @type {any} */ o) => {
      if (!o.isMesh || !o.geometry) return;
      const k0 = o.name || o.type, n0 = seen.get(k0) ?? 0; seen.set(k0, n0 + 1);
      const key = k0 + '#' + n0, t = shared.get(key);
      if (!t) { shared.set(key, o.geometry); return; }
      if (t === o.geometry || !same(t, o.geometry)) return;
      sharedBytes += bytesOf(o.geometry);
      o.geometry.dispose();
      o.geometry = t;
    });
  }

  function register(g) {
    share(g);
    /** @type {Map<string, THREE.Object3D>} */ const parts = new Map();
    /** @type {Map<string, number>} */ const seen = new Map();
    g.root.updateMatrixWorld(true);
    g.root.traverse((/** @type {any} */ o) => {
      if (!o.isMesh) return;
      if (o.isInstancedMesh) { o.visible = false; return; }        // rivets: off in the light version
      if (o.isSkinnedMesh) { o.castShadow = false; return; }        // the leather: its own draw
      const proxy = o.layers.mask === (1 << PROXY_LAYER);
      if (!o.visible && !proxy) return;
      if (proxy && !KEEP_PROXY.test(o.name)) { o.visible = false; o.castShadow = false; return; }
      const k0 = o.name || o.uuid, n0 = seen.get(k0) ?? 0; seen.set(k0, n0 + 1);
      const key = k0 + '#' + n0;
      parts.set(key, o);
      o.visible = false;
      if (!slots.has(key)) {
        const im = new THREE.InstancedMesh(o.geometry, o.material, SEATS.max);
        im.name = 'others:' + key;
        im.count = 0; im.frustumCulled = false; im.renderOrder = G2.fade.renderOrder;
        if (proxy) { im.layers.set(PROXY_LAYER); im.castShadow = true; }
        else {
          im.castShadow = false; im.receiveShadow = true; im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(SEATS.max * 3).fill(1), 3);
          // WP-04 (re-check I-3): the remote hands fade too (WP-03 faded only the arms)
          patchRemote([/** @type {any} */ (o.material)], /** @type {any} */ (ctx).camera, 'hand');
          pullForward([].concat(/** @type {any} */ (o.material))); // WP-08 item 111: over everything on the table
        }
        ctx.scene.add(im);
        slots.set(key, { im, piece: pieceOf(o.name) });
      }
    });
    partsOf.set(g, parts);
  }
  const tint = new THREE.Color(), white = new THREE.Color(1, 1, 1), hue = new THREE.Color();
  /** this seat's tint for a piece @param {number} seat @param {string} piece */
  function tintOf(seat, piece) {
    const c = host.store?.snap?.seats?.[seat]?.colours?.[piece];
    if (!c) return tint.copy(white);
    hue.setHSL(((c.h ?? 0) % 360) / 360, 0.55, 0.6);
    return tint.copy(white).lerp(hue, 0.45).multiplyScalar(Math.max(0.35, Math.min(1.6, c.b ?? 1)));
  }
  /** @type {Set<any>} */ let shadeWas = new Set();
  const awayD = new THREE.Vector3(), awayM = new THREE.Matrix4();
  /** WP-04 pass 2: why the loop kept the table awake (frames per reason), for `wakeWhy()` */
  const WHY0 = () => ({ frames: 0, busy: 0, tip: 0, 'spark hand': 0, 'spark out': 0, 'spark door': 0, 'spark inside': 0, fly: 0, palm: 0, release: 0 });
  /** @type {Record<string, number>} */ let why = WHY0();
  function drawInstances() {
    const vis = [...hands.values()].filter(h => h.g.root.visible);
    walking = true;
    try { for (const h of vis) h.frame.updateMatrixWorld(true); } finally { walking = false; }
    // WP-04: the k-th drawn hand's seat angle, for the fade (every slot draws the hands in this order)
    const L = ctx.layout();
    vis.forEach((h, k) => { if (k < INST_A.value.length) INST_A.value[k] = seatAngle(L.n, h.seat, L.you); });
    // WP-04 (I-3, live 8 seats): the shadow pass cannot fade, and a faded hand's full shadow lay on
    // your Fold ring. A hand casts its (proxy) shadow only while it is drawn solid: its tip and its
    // wrist both in its own section, off the chalice and off your controls.
    // (samples from the tip back along the hand and forearm (the proxy shadow is both), toward the seat's shoulder at the table's edge; view cm)
    const shades = new Set(vis.filter(h => {
      const a = seatAngle(L.n, h.seat, L.you), sx = Math.cos(a) * 55 - h.tip.x, sy = Math.sin(a) * 55 - h.tip.y, l = Math.hypot(sx, sy) || 1;
      for (const b of [0, 5, 10, 15, 20, 25]) {
        const x = h.tip.x + sx / l * b, y = h.tip.y + sy / l * b;
        if (remoteAlphaAt(x, y, a, L.n) < 0.9) return false;
        // its shadow falls a hand's height off to the side: none near your controls either
        for (let i = 0; i < SHARED.uVcCtlN.value; i++) { const c = SHARED.uVcCtl.value[i]; if (ctlDist(x, y, c) < G2.remote.shadowClearCm) return false; }
      }
      return true;
    }));
    // the stage re-renders shadows only when YOUR hand moves: a remote hand's shadow stayed where the
    // hand had been (even after it faded). Refresh them when the casting set changes or a caster moves.
    let dirty = shades.size !== shadeWas.size;
    for (const h of shades) {
      if (!shadeWas.has(h)) dirty = true;
      if (!h.shadowAt) { h.shadowAt = h.tip.clone(); dirty = true; }
      else if (h.shadowAt.distanceToSquared(h.tip) > G2.remote.shadowStepCm ** 2) { h.shadowAt.copy(h.tip); dirty = true; }
    }
    shadeWas = shades;
    if (dirty && /** @type {any} */ (ctx).renderer?.shadowMap) /** @type {any} */ (ctx).renderer.shadowMap.needsUpdate = true;
    for (const [key, slot] of slots) {
      let k = 0;
      const shadowOnly = slot.im.layers.mask === (1 << PROXY_LAYER);
      for (const h of vis) {
        if (shadowOnly && !shades.has(h)) continue;
        const part = partsOf.get(h.g)?.get(key);
        if (!part) continue;
        // WP-09 item 130: an away seat's gauntlet stands open, its plates spread out from the hand's centre
        if (h.awayK > 0.001) {
          const AW = G2.remote.away, e = part.matrixWorld.elements, k2 = easeIO(Math.min(1, h.awayK));
          awayD.set(e[12] - h.awayC.x, e[13] - h.awayC.y, e[14] - h.awayC.z);
          const l = awayD.length();
          if (l > 1e-4) awayD.multiplyScalar((AW.spreadK * l + AW.pushCm) / l * k2); else awayD.set(0, 0, 0);
          awayD.z += AW.liftCm * k2;
          awayM.copy(part.matrixWorld); awayM.elements[12] += awayD.x; awayM.elements[13] += awayD.y; awayM.elements[14] += awayD.z;
          slot.im.setMatrixAt(k, awayM);
        } else slot.im.setMatrixAt(k, part.matrixWorld);
        if (slot.im.instanceColor) slot.im.setColorAt(k, tintOf(h.seat, slot.piece));
        k++;
      }
      slot.im.count = k;
      slot.im.instanceMatrix.needsUpdate = true;
      if (slot.im.instanceColor) slot.im.instanceColor.needsUpdate = true;
    }
  }

  const local = new THREE.Vector3(), V = new THREE.Vector3(), Vup = new THREE.Vector3(), Wr = new THREE.Vector3(), qx = new THREE.Quaternion(), qz = new THREE.Quaternion();
  const X = new THREE.Vector3(1, 0, 0);
  const D2 = Math.PI / 180;
  const easeIO = (/** @type {number} */ x) => x * x * (3 - 2 * x);
  host.anim.loop(timed((dt, t) => {
    const L = ctx.layout();
    setSections(L.n);
    if (hands.size) { const fresh = chalice(t, L.n); updateChalice(chalObj, /** @type {any} */ (ctx).camera, fresh); }
    const live = host.presence.sample();
    const seen = new Set();
    for (const c of live) {
      if (c.seat === L.you || c.seat < 0 || c.seat >= L.n) continue;
      seen.add(c.seat);
      const h = hands.get(c.seat) ?? make(c.seat);
      const v = toView(L.n, L.you, c.x, c.y);
      const ex = extras.sample(c.seat);
      const phase = ex?.phase ?? (c.mode === 'spark' ? 'out' : 'hand');
      // gauntlet mode: follow; spark mode: the hand stays frozen where it was, its finger on the spark
      if (h.away) { /* WP-09 item 130: an away hand holds still */ }
      else if (phase === 'hand' && c.mode !== 'spark') {
        // WP-02 items 28, 35: anywhere; over the chalice it rises
        const r = Math.hypot(v.x, v.y);
        const lk = smooth(G2.reach.liftFromR, G2.reach.liftFullR, r);
        h.target.set(v.x, v.y, Math.max(A4.others.minZ, (c.z || A4.others.hoverZ) + (G2.reach.overPotZ - A4.others.hoverZ) * lk));
        // WP-05 item 99 (the owner: "the hand goes on alone to other players' places"): no reach cap any
        // more; outside its section the hand detaches and its arm stays home (below)
        void capReach;
      } else h.spark.set(v.x, v.y, 0);
      if (phase !== h.phase) {
        // items 45–47: that seat's own release animation, as its spark leaves (off an edge or into its door)
        if ((phase === 'out' || phase === 'door') && h.phase === 'hand') playRelease(h);
        h.phase = phase;
      }
      if (ex) { h.u = ex.u; h.ex = ex; }
      // wave 2b (audit row 4): the pose they sent (hover, point, pinch, carry, tap, display, stretch)
      h.poseWant = REMOTE_POSES.includes(c.pose) ? c.pose : 'hover';
      if (h.mode !== c.mode) h.mode = c.mode;
      h.seen = t;
    }
    let moving = false;
    for (const h of hands.values()) {
      // item 30: a seat still at the table keeps its hand on the table, even when its cursor is quiet
      const atTable = !!host.store?.snap?.seats?.[h.seat] && h.seat < L.n && h.seat !== L.you;
      const on = (seen.has(h.seat) || atTable) && h.seat < L.n;
      h.alpha = Math.max(0, Math.min(1, h.alpha + (on ? 1 : -1) * dt / 400));
      h.g.root.visible = h.alpha > 0.01;
      if (!h.g.root.visible) { arms.hide(h.seat); continue; }
      // WP-09 item 130: not live (left, tab hidden, or no cursor for a while): the gauntlet opens and holds still
      const seatSnap = host.store?.snap?.seats?.[h.seat];
      const P0 = /** @type {any} */ (host.presence);
      const awayNow = !!seatSnap && (!seatSnap.connected || !!P0.away?.(h.seat) || (P0.quietFor?.(h.seat) ?? 0) > G2.remote.away.quietMs);
      const awayWas = h.awayK ?? 0;
      h.awayK = Math.max(0, Math.min(1, awayWas + (awayNow ? 1 : -1) * dt / G2.remote.away.ms));
      h.away = awayNow;
      if (h.awayK !== awayWas) { moving = true; lastMove = t; }
      if (h.awayK > 0 && awayWas === 0) h.target.copy(h.tip); // still: it stops where it was
      const k = 1 - Math.exp(-dt / Math.min(A4.others.followMs, G2.remote.followMs));
      const before = h.tip.clone();
      h.tip.lerp(h.target, k);
      // (pass 2: the ease never quite arrives; within a tenth of a pixel it has, and is still)
      if (h.tip.distanceToSquared(h.target) < G2.remote.stillCm ** 2) h.tip.copy(h.target);
      if (before.distanceToSquared(h.tip) > G2.remote.stillCm ** 2) { moving = true; lastMove = t; why.tip++; }
      // into the seat's own frame: turned so that seat is at the bottom
      const rot = seatAngle(L.n, h.seat, L.you) + Math.PI / 2;
      h.frame.rotation.z = rot;
      local.copy(h.tip).applyAxisAngle(Z, -rot);
      const ex = h.ex ?? { u: 0.5, v: 0.5, curl: 0, palm: false };
      // WP-02: the arm's elbow carries the forearm; the hand carries on from it
      const E = arms.elbow(h.seat);
      let yaw0 = Math.atan2(local.y - AIM.aimFrom.y, local.x - AIM.aimFrom.x) + AIM.yawBiasDeg * D;
      if (E) yaw0 = Math.atan2(local.y - E.y, local.x - E.x) + AIM.yawBiasDeg * D;
      // items 34, 80: the wrist from their screen position
      const w = wristFromUV(ex.u, ex.v);
      const kw = 1 - Math.exp(-dt / 1000 * G2.wrist.followHz * 2 * Math.PI / 4);
      if (!w.card) { h.yaw += (w.yaw - h.yaw) * kw; h.pitch += (w.pitch - h.pitch) * kw; }
      let yaw = h.yaw, pitch = h.pitch;
      // items 40, 41: pointing at their door (in their own section) and while their spark goes in
      const door = doorPos(L.n, h.seat, L.you), dl = new THREE.Vector3(door.x, door.y, 0).applyAxisAngle(Z, -rot);
      const own = Math.abs(angleDiff(Math.atan2(h.tip.y, h.tip.x), seatAngle(L.n, h.seat, L.you))) < Math.PI / L.n;
      const wantK = h.phase === 'door' || h.phase === 'inside' ? 1 : h.phase === 'hand' ? doorK(Math.hypot(h.tip.x, h.tip.y), own, RING) : 0;
      h.pointK += (wantK - h.pointK) * Math.min(1, dt / (wantK > h.pointK ? G2.door.snapMs : G2.door.offMs));
      if (h.pointK > 0.001) { yaw += (angleDiff(Math.atan2(dl.y - local.y, dl.x - local.x), yaw0) / D) * h.pointK; pitch += G2.door.tiltDeg * h.pointK; }
      // item 37: off an edge, the finger points at their spark
      const wantE = h.phase === 'out' ? 1 : 0;
      h.edgeK += (wantE - h.edgeK) * Math.min(1, dt / G2.edge.pointMs);
      const sp = h.spark.clone().applyAxisAngle(Z, -rot);
      if (h.edgeK > 0.001) { h.side = sp.x < local.x ? 'left' : 'right'; yaw += Math.max(-60, Math.min(60, angleDiff(Math.atan2(sp.y - local.y, sp.x - local.x), yaw0) / D)) * h.edgeK; }
      // item 36: the open palm; item 31: the half curl
      h.palmK = Math.max(0, Math.min(1, h.palmK + (ex.palm ? 1 : -1) * dt / G2.palm.ms));
      h.curl += ((ex.curl ?? 0) - h.curl) * Math.min(1, dt / G2.curl.ms);
      // wave 2b: the sent pose (blended), and its wrist (the tap presses down, the carry dips)
      blendPose(h, dt);
      pitch += POSES.tap.wrist.pitch * (h.pw.tap ?? 0) + POSES.carry.wrist.pitch * (h.pw.carry ?? 0) + POSES.display.wrist.pitch * (h.pw.display ?? 0);
      handQ.setFromAxisAngle(Z, yaw0 + yaw * D).multiply(qa.setFromAxisAngle(Y, (RIG.pitchDeg + pitch) * D)).multiply(qx.setFromAxisAngle(X, G2.palm.rollDeg * easeIO(h.palmK) * D));
      poseFingers(h);
      h.g.place(local, handQ, E ? { anchor: E, wristYaw: [-45, 45], wristPitch: [-40, 40] } : undefined);
      // the arm: the forearm bone in the seat frame
      const fb = h.g.model.bones.forearm;
      fb.getWorldPosition(V); h.frame.worldToLocal(V);
      Vup.set(0, 0, 1).transformDirection(fb.matrixWorld).applyQuaternion(qz.setFromAxisAngle(Z, -rot));
      h.g.model.bones.wrist.getWorldPosition(Wr); h.frame.worldToLocal(Wr);
      // WP-05 item 99: the same detach as yours: attached while their pointer is in their section
      // (bank mat included); away, their arm waits at their section's edge with a clean cuff
      if (bankN !== L.n || bankYou !== L.you) { bankN = L.n; bankYou = L.you; banks.clear(); arms.setN(L.n); }
      let bk = banks.get(h.seat);
      if (!bk) { bk = bankOf(L.n, h.seat, L.you); banks.set(h.seat, bk); }
      const bkk = bk, cr = Math.cos(rot), sr = Math.sin(rot);
      // WP-06 item 2: their pointer and their hand's wrist (where their arm ends), as for yours
      if (h.phase === 'hand') h.attached = attachedNow(h.attached ?? true, Math.min(regionDepth(L.n, h.seat, L.you, h.tip.x, h.tip.y, bk), regionDepth(L.n, h.seat, L.you, cr * Wr.x - sr * Wr.y, sr * Wr.x + cr * Wr.y, bk) + (G2.arm.detach?.wristSlackCm ?? 0)), G2.arm.detach?.padCm ?? 1.2);
      const near = (/** @type {number} */ x, /** @type {number} */ y) => {
        const vx = cr * x - sr * y, vy = sr * x + cr * y, p = nearestInRegion(L.n, h.seat, L.you, vx, vy, bkk);
        return { x: cr * p.x + sr * p.y, y: -sr * p.x + cr * p.y };
      };
      // WP-06 item 2: their arm ends where the line from their shoulder to their hand leaves their section
      const exit = (/** @type {number} */ ax, /** @type {number} */ ay, /** @type {number} */ bx, /** @type {number} */ by) => {
        const p = edgeExit(L.n, h.seat, L.you, cr * ax - sr * ay, sr * ax + cr * ay, cr * bx - sr * by, sr * bx + cr * by, bkk, RING.inner + (G2.arm.detach?.ringClearCm ?? 3));
        return { x: cr * p.x + sr * p.y, y: -sr * p.x + cr * p.y };
      };
      const st = arms.step(h.seat, dt, h.u, V, Vup, rot, Wr, { on: h.attached === false, near, exit });
      if (st && st.k > 0 && st.k < 1) { moving = true; lastMove = t; }
      fadeSlot(h.seat, rot, L);
      if (h.fadeL?.uVcSeat1) h.fadeL.uVcSeat1.value = seatAngle(L.n, h.seat, L.you);
      if (h.rel) { const r = h.rel.apply(clock.now()); if (r.cap > 0) { h.g.model.bones.indexCap.quaternion.setFromAxisAngle(Y, -Math.min(1.6, r.cap) * RIG.capOpenDeg * D); } }
      h.g.model.root.updateMatrixWorld(true);
      if (h.awayK > 0) { h.awayC ??= new THREE.Vector3(); h.frame.updateMatrixWorld(true); (h.g.model.bones.hand ?? h.g.model.bones.wrist).getWorldPosition(h.awayC); }
      (h.g.root.userData.tipWorld ??= new THREE.Vector3()).copy(h.tip);
      stepSpark(h, clock.now(), dt, L);
      if (h.spMoved) { moving = true; const k = 'spark ' + h.phase; why[k] = (why[k] ?? 0) + 1; }
      if (h.spT0 && clock.now() - h.spT0 < G2.door.flyMs + 200) { moving = true; why.fly++; }
      if (h.palmK % 1) { moving = true; why.palm++; }
      if (h.rel?.playing) { moving = true; why.release++; }
    }
    why.frames++;
    if (moving || t - lastMove < G2.remote.tailMs) why.busy++;
    if (hands.size) drawInstances();
    return moving || t - lastMove < G2.remote.tailMs;
  }, 'others'));
  /** @param {any} h */
  function playRelease(h) {
    h.rel ??= createRelease(h.g);
    const r = host.store?.snap?.seats?.[h.seat]?.release;
    const k = Number.isInteger(r) ? r : 0; // lane C: snap.seats[i].release
    h.rel.play(k, clock.now());
    // wave 2b task 2: their release's sound, quieter than yours and panned to their side
    try { engine.play(`release.${RELEASES[k]}`, { gainDb: -8, pan: Math.max(-1, Math.min(1, h.tip.x / 60)) }); } catch { /* sound is never fatal */ }
  }
  /** wave 2b: move a hand's pose weights toward the pose it sent @param {any} h @param {number} dt */
  function blendPose(h, dt) {
    h.pw ??= { hover: 1 };
    const want = h.phase === 'hand' ? (h.poseWant ?? 'hover') : 'hover';
    const r = dt / G2.pose.blendMs;
    for (const n of REMOTE_POSES) { const w = Math.max(0, Math.min(1, (h.pw[n] ?? 0) + (n === want ? r : -r))); if (w > 0 || h.pw[n]) h.pw[n] = w; }
  }
  /** Fingers: the sent pose, the curl, the palm's loose curl, the edge pointing. @param {any} h */
  function poseFingers(h) {
    const B = h.g.model.bones;
    // the sent pose first: hover, blended toward each pose by its weight (remote hands have no controller of their own)
    for (const n of REMOTE_POSES) PQS[n] ??= h.g.rig.quats(POSES[n]);
    PQ = PQS.hover; PQp = PQS.point;
    const pw = h.pw ?? { hover: 1 };
    for (const [b, q] of Object.entries(PQ)) {
      if (!B[b] || /^(forearm|wrist|hand)$/.test(b)) continue;
      const bq = B[b].quaternion.copy(q);
      let total = pw.hover ?? 0;
      for (const n of REMOTE_POSES) { const w = n === 'hover' ? 0 : pw[n] ?? 0; if (w <= 0) continue; total += w; bq.slerp(PQS[n][b], w / total); }
      bq.slerp(PQp[b], Math.min(1, h.pointK));
    }
    let idx = indexCurl(h.curl), oth = [0, 0, 0];
    if (h.edgeK > 0.001) { const e = edgeCurl(h.side, h.palmK > 0.5); idx = idx.map((v, j) => v + e.index[j] * h.edgeK); oth = e.others.map(v => v * h.edgeK); }
    const pk = easeIO(h.palmK);
    for (let j = 0; j < 3; j++) {
      const PC = G2.palm.curlDeg; // WP-04: palm up, loosely curled (as your own hand)
      B[`index${j + 1}`].quaternion.multiply(qa.setFromAxisAngle(Y, (idx[j] + PC.index[j] * pk) * D2));
      for (const f of ['middle', 'ring', 'little']) B[`${f}${j + 1}`].quaternion.multiply(qa.setFromAxisAngle(Y, (oth[j] + PC.others[j] * pk) * D2));
      if (pk > 0 && B[`thumb${j + 1}`]) B[`thumb${j + 1}`].quaternion.multiply(qa.setFromAxisAngle(Y, PC.thumb[j] * pk * D2));
    }
  }
  /** @type {Record<string, THREE.Quaternion> | null} */ let PQ = null;
  /** wave 2b: every pose's quaternions (shared by all remote hands) @type {Record<string, Record<string, THREE.Quaternion>>} */ const PQS = {};
  /** @type {Record<string, THREE.Quaternion> | null} */ let PQp = null;
  /** the remote arms' colours: as the steel's tint does (factor = tint ÷ base) @param {number} seat */
  function colourArm(seat) {
    const cs = host.store?.snap?.seats?.[seat]?.colours;
    const base = armSteel.color;
    const out = new THREE.Color();
    arms.colour(seat, piece => { tintColour(base, colourOf(cs, piece), B4.tint.steel, out); return out.setRGB(out.r / Math.max(1e-4, base.r), out.g / Math.max(1e-4, base.g), out.b / Math.max(1e-4, base.b)); });
  }

  const api = {
    hands,
    get built() { return built; },
    /** instanced plate meshes shared by every remote hand */
    get instanced() { return slots.size; },
    /** geometry bytes the later remote hands no longer keep (shared with the first one's), MB */
    get sharedMB() { return +(sharedBytes / 1048576).toFixed(2); },
    /** seats with a visible hand, and where their tips are (view cm) */
    /** WP-04 pass 2: frames this loop kept the table awake, by reason (reset = true starts again) @param {boolean} [reset] */
    /** WP-06 item 5: the matrix walk's size (tests) */
    matrixStats: () => matrixStats(),
    wakeWhy: (reset = false) => { const w = { ...why }; if (reset) why = WHY0(); return w; },
    state: () => [...hands.values()].map(h => { const w = new THREE.Vector3(); h.g.model.bones.wrist.getWorldPosition(w); return { seat: h.seat, visible: h.g.root.visible, mode: h.mode, phase: h.phase, palmK: +(h.palmK ?? 0).toFixed(2), attached: h.attached !== false, tip: h.tip.toArray().map(v => +v.toFixed(2)), target: h.target.toArray().map(v => +v.toFixed(1)), wristWorld: w.toArray().map(v => +v.toFixed(1)) }; }),
    /** colours from a snapshot @param {any[]} seats */
    colours(seats) { for (const h of hands.values()) { const c = seats?.[h.seat]?.colours; if (c) try { h.g.setColours(c); } catch { /* B4's */ } colourArm(h.seat); } },
    /** WP-02 lane G: the remote arms and the extras buffer; WP-03: their fade uniforms (tests) */
    arms, extras, fadeU,
    /** wave 2b: every remote spark (tests) */
    sparks,
    /** per seat: phase, extras, pointing (tests) */
    poses: () => [...hands.values()].map(h => ({ seat: h.seat, phase: h.phase, pose: h.poseWant ?? 'hover', pw: Object.fromEntries(Object.entries(h.pw ?? {}).map(([k, v]) => [k, +(/** @type {number} */ (v)).toFixed(2)])), u: h.u, palmK: +h.palmK.toFixed(2), curl: +h.curl.toFixed(2), pointK: +h.pointK.toFixed(2), edgeK: +h.edgeK.toFixed(2), yaw: +h.yaw.toFixed(1), pitch: +h.pitch.toFixed(1), release: h.rel?.kind ?? -1, elbow: arms.elbow(h.seat) })),
    dispose() { fxSet()?.delete(fxPaint); extras.dispose(); arms.dispose(); for (const h of hands.values()) { h.g.dispose(); ctx.scene.remove(h.frame); } hands.clear(); for (const s of slots.values()) { ctx.scene.remove(s.im); s.im.dispose(); } slots.clear(); },
  };
  /** WP-02 lane G: tests reach the remote hands here (__vc.others) */
  /** @type {any} */ (vc).others = api;
  return api;
}
