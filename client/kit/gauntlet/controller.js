// @ts-check
/**
 * WP-09: the gauntlet is the pointer over the board; outside it, a spark released from its
 * fingertip is the pointer; the handover is seamless both ways. Values from file 04
 * (src/config/motion.js `gauntlet`, `spark`).
 *
 * The true pointer position always decides hover and clicks (input.js reads it straight from the
 * events); the gauntlet and the spark only draw it.
 *
 *   zones      gauntlet zone = woodblock outline grown by 1 cm (tested on the board's top face),
 *              spark zone = the rest of #desk; 0.6 cm hysteresis across the border
 *   follow     pointerTip sits 4 cm above the board on the pointer's ray (1.2 cm while pinching),
 *              follow spring 220 / 26; it never falls more than 1.2 cm behind (catch-up)
 *   poses      hover ↔ point (within 4 cm of a knob) ↔ pinch-ready (over a knob) → pinch (press)
 *              → drag (pinchPoint rides the knob) → release → hover; stretch after 3 s idle,
 *              every 25–40 s
 *   freeze     the owner, WP-16 item 15: when the spark leaves, the hand stays where it was (no wall
 *              any more) until the spark comes back
 *   catch      item 16: then it moves to the spark with inertia (an underdamped spring), turns to
 *              face it, and the two meet; a little jolt, and the aiming dot spawns
 *   reticle    item 14: a white dot the spark's size on the board under the pointer; the
 *              fingertip hovers just above it (vertically over the point, not on the ray)
 *   twirl      item 17: the spark leaves on 1–3 full turns with a slow-motion burst of sparks
 *   handover   two continuous values, the tip cap's openness and the spark's flight (0 = in the
 *              socket, 1 = on the pointer), run forward or back: reversing never jumps
 *
 * Stat Poker adaptation (lane F, stage 1): the zone is a function, `ctx.zone(x, y)` → signed
 * distance in cm (+ inside), so the table passes "your wedge minus the spark ring"; `ctx.top` is the
 * surface the hand hovers over (the mat, z 0) and `ctx.rest` where it rests. The Valheim board and
 * paper are optional (`ctx.board` / `ctx.paper`); without a board there are no knobs to point at.
 * Lane A4 adds the table's targets (towers, buttons, inkwell, slider box) in stage 2.
 *
 * WP-02 lane G (rounds 2+3, items 28–47, 80, 84–87): once `configure({table, arm, release})` runs
 * (client/lanes/r2g.js), the zone above is gone and the spark has four places to be (`phase`):
 *   hand    the gauntlet goes anywhere over the table, over other sections and the chalice (it rises
 *           over the chalice); no clamp to your velvet (items 28, 35)
 *   out     the pointer went off the table's left / right (or the window's edge): the spark comes out
 *           with this seat's release animation and its matched spin, the hand freezes and its index
 *           points at the spark, the four palm × side cases of item 37; back over the table: caught
 *   door    the pointer entered RING.inner in your own section only: the release plays and the spark
 *           flies straight into your door (no spiral, item 39); the finger stays pointing at it
 *   inside  the Pot has it (lane P's chalice mode, `pot:chalice`); when the Pot lets it go it comes
 *           back out of your door to the resting hand and is caught
 * and the hand itself: the wrist follows the screen position (items 34, 80; the bottom 10 % is the
 * card's), between RING.aim and RING.inner in your section the wrist tilts and the finger points at
 * your door (items 40, 41), the index curls halfway while the mouse is down (31), the open palm (36),
 * the arm's elbow (client/arm) carries the forearm (33, 86). `extras()` is what goes out with every
 * cursor message (curl, palm, phase, u, v).
 */
import * as THREE from 'three';
import './cursor.css';
import { emit, on } from '../bus.js';
import { clock } from '../util/clock.js';
import { rng } from '../util/rng.js';
import { vc, setCursorMode } from '../debug.js';
import { Spring } from '../util/spring.js';
import { STRINGS } from '../strings.js';
import motion, { gauntlet as MG, spark as MS, gauntletRig as RIG, breeze as MBz } from '../config/motion.js';
import { woodblock as WB, board as B, coins as LC } from '../config/layout.js';
import { gauntlet as GR } from '../config/render.js';
import { POSES } from './poses.js';
import { createSpark } from './spark.js';
import { breeze } from '../scene/breeze.js';
import G2 from '../../config/r2g.js';
import { RING } from '../../../shared/config.js';
import { timed } from '../../arm/cost.js';
import { wristFromUV, doorK, edgeCurl, indexCurl, angleDiff, smooth as smoothG } from './wristmap.js';
import { spinPath } from './release.js';
import { STEEL_PIECES } from './shell.js';
import { falloff } from '../scene/impact.js';
import { kelvinToColor } from '../scene/lights.js';
import { attachedNow as attachedNowG } from '../../arm/attach.js';

const D = Math.PI / 180;
const Z = new THREE.Vector3(0, 0, 1), Y = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0);
const SHOW_POINTER_KEY = 'vc-show-pointer';
const CARET_SEL = 'input[type="search"], input[type="number"], textarea, select';
const CONTROL_SEL = 'a[href], button, summary, select, input, textarea, label, [role="button"], [role="tab"], [role="link"], [role="checkbox"], [role="switch"]';

/**
 * @param {object} ctx
 * @param {ReturnType<typeof import('./index.js').createGauntlet>} ctx.gauntlet
 * @param {THREE.PerspectiveCamera} ctx.camera
 * @param {ReturnType<typeof import('../scene/input.js').createInput>} ctx.input
 * @param {any} [ctx.board]  the WP-06 board API (none on the table)
 * @param {any} [ctx.paper]  the WP-07 paper API (glow; none on the table)
 * @param {(x: number, y: number) => number} [ctx.zone]  signed distance into the gauntlet's zone (cm, + inside)
 * @param {number} [ctx.top]  height of the surface the hand hovers over (cm)
 * @param {{x: number, y: number}} [ctx.rest]  where the hand rests when the pointer is away
 * @param {{ spark: THREE.PointLight }} ctx.lights
 * @param {{ fxPainters: Set<(c: CanvasRenderingContext2D, w: number, h: number) => void> }} ctx.overlays
 * @param {(phase: any, fn: (dt: number, t: number) => void) => () => void} ctx.onPhase
 * @param {(x: number, y: number, z?: number) => {x: number, y: number}} ctx.project
 * @param {HTMLElement} ctx.desk
 */
export function createController(ctx) {
  const G = ctx.gauntlet;
  const helpers = G.helpers;
  const fork = rng.fork();
  const now = () => clock.now();
  const boardTop = ctx.top ?? B.thickness;
  // Stat Poker: no board on the table: no knobs, nothing held
  if (!ctx.board) ctx.board = { knobWorld: () => ({ x: 1e6, y: 1e6, z: boardTop }), rows: [], held: () => -1 };
  if (!ctx.paper) ctx.paper = {};

  // ── WP-18P: the spark's hover/caret hit test, in the clock's read phase ──────────────────
  // Re-tested when the pointer moved, or every 250 ms while it rests (content can change under a
  // still pointer: a view change, a dialog), only while the spark is shown.
  const hit = { x: NaN, y: NaN, at: -1e9, stale: true, hover: false, caret: false };
  let hitWanted = false;
  clock.onRead(() => {
    if (!hitWanted) return;
    const p = ctx.input.state, w = clock.wall();
    if (!hit.stale && p.clientX === hit.x && p.clientY === hit.y && w - hit.at < 250) return;
    hit.x = p.clientX; hit.y = p.clientY; hit.at = w; hit.stale = false;
    const el = Number.isFinite(p.clientX) ? document.elementFromPoint(p.clientX, p.clientY) : null;
    hit.caret = !!el?.closest?.(CARET_SEL);
    hit.hover = !hit.caret && !!el?.closest?.(CONTROL_SEL);
  });

  // ── Geometry helpers ────────────────────────────────────────────────────────────────────
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  /** Pointer ray ∩ plane z, for client px. @param {number} cx @param {number} cy @param {number} z @param {THREE.Vector3} out */
  function onPlane(cx, cy, z, out) {
    ndc.set((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, ctx.camera);
    const d = ray.ray.direction, o = ray.ray.origin;
    const t = (z - o.z) / d.z;
    return out.copy(o).addScaledVector(d, t);
  }
  const zone = { x0: WB.x0 - MG.zoneGrow, x1: WB.x1 + MG.zoneGrow, y0: WB.y0 - MG.zoneGrow, y1: WB.y1 + MG.zoneGrow };
  /** Signed distance into the zone (cm, + inside). @param {number} x @param {number} y */
  const inside = ctx.zone ?? ((x, y) => Math.min(x - zone.x0, zone.x1 - x, y - zone.y0, zone.y1 - y));

  // ── State ───────────────────────────────────────────────────────────────────────────────
  const rest = ctx.rest
    ? new THREE.Vector3(ctx.rest.x, ctx.rest.y, boardTop + MG.hoverHeight)
    : new THREE.Vector3(WB.x0 + MG.restAt.x, WB.y0 + MG.restAt.y, boardTop + MG.hoverHeight);
  const tip = rest.clone();
  const sx = new Spring({ ...MG.followSpring, value: tip.x }), sy = new Spring({ ...MG.followSpring, value: tip.y }), sz = new Spring({ ...MG.followSpring, value: tip.z });
  const springs = [sx, sy, sz];
  const lean = { roll: new Spring({ ...MG.leanSpring }), pitch: new Spring({ ...MG.leanSpring }), yaw: new Spring({ ...MG.leanSpring }), wall: new Spring({ ...MG.leanSpring }), watch: new Spring({ ...MG.watchSpring }) };
  const bob = new Spring({ ...MG.bobSpring });
  /** @type {Spring[]} */
  const fingerLag = ['index', 'middle', 'ring', 'little'].map(() => new Spring({ ...MG.fingerSpring }));
  let mode = /** @type {'gauntlet'|'spark'} */ ('gauntlet');
  // ── WP-02 lane G state ──
  /** @type {any} */ let table = null;      // configure(): {dist(x,y), section(x,y), you(), door(), release()}
  /** @type {any} */ let arm = null;        // configure(): client/arm createArm()
  /** @type {any} */ let rel = null;        // configure(): release.js createRelease(G)
  let phase = /** @type {'hand'|'out'|'door'|'inside'} */ ('hand');
  let outSide = /** @type {'left'|'right'} */ ('right'), outWhy = '';
  let lent = false, doorArmed = true, chaliceOn = false, insideAt = 0, fromDoor = false, sparkGone = false;
  /** WP-05 item 99: the hand is on your arm (pointer in your section, bank mat included) */
  let attached = true;
  /** WP-05 item 102: the pointer is over your bank mat (lane C's `bank:hover`, or the geometry) */
  let bankBus = false, onBank = false, bankAt = -1e9;
  /** WP-05 item 101: the inkwell's feather is your cursor (the spark stays in the hand) */
  let quillOn = false;
  /** WP-02 wave 2b: the lane's pose for the table's targets (null = the controller's own) @type {null | (() => string | null)} */
  let poseHint = null;
  /** lane P: where the hand rests while the chalice has the spark, and the arm's sweep then */
  const chaliceHold = new THREE.Vector3();
  let chaliceU = 0.5, chalicePose = 'point';
  // WP-05 pass 2 (item 103, the owner: "you should not see your cursor outside the chalice at all"): while
  // chalice mode is entering or on (lane P's body.dataset.chalice, or pot:chalice), your hand parks at
  // your door (where guests see it resting) and fades out with the spark; it fades back in on the way out
  let veil = false, veilK = 0;
  /** WP-06 item 3: the hand is gliding back from your door after chalice mode (no snaps) */
  let glide = false;
  const glideFrom = new THREE.Vector3();
  /** where the hand rests while the chalice has your spark: just outside your door, on your side */
  function parkAtDoor() {
    if (!table) { chaliceHold.copy(frozen ?? tip); return; }
    const d = table.door(), r = Math.hypot(d.x, d.y) || 1, out = (r + (G2.chalice?.parkOutCm ?? 7)) / r;
    chaliceHold.set(d.x * out, d.y * out, boardTop + MG.hoverHeight);
  }
  /** wave 2b: the arm's sweep held while the inkwell shows your hand (its elbow anchors the display
   * hand: a sweep that followed the pointer dragged the flat hand about under it) @type {number|null} */
  let inkU = null;
  /** the pointer's point on the table (z = 1 once known) */
  const ground = new THREE.Vector3();
  let pointK = 0, edgeK = 0, palm = false, palmK = 0, curl = 0, mouseDown = false;
  let releaseKind = 0, spinStyle = 'burst', spinRadius = 1, sparkAtMs = MG.sparkOutAtMs;
  const wr = { yaw: 0, pitch: 0, tyaw: 0, tpitch: 0, card: false };
  const lastT = new THREE.Vector3(1e9, 0, 0);
  const doorW = new THREE.Vector3(), doorS = { x: 0, y: 0 };
  let uNow = 0.5, vNow = 0.5, turnRate = 0, lastAngle = NaN;
  const armV = new THREE.Vector3(), armUp = new THREE.Vector3(), elbowW = new THREE.Vector3(), wristW = new THREE.Vector3();
  let catching = false;
  let maxLag = 0;
  /** WP-03 I-2: the pointer's recent path on the table, and the last ring crossing's verdict */
  /** @type {{x: number, y: number, r: number, t: number, own?: boolean}[]} */ const trail = [];
  /**
   * WP-04 (re-check: a jiggle at the ring's edge, and a move from the centre outward, both entered):
   * the approach. It starts while the pointer is at or outside RING.aim in your section and stays
   * alive only while the pointer keeps coming in: going back out more than `backCm`, taking longer
   * than `maxMs`, or leaving your section ends it. Resting at the ring's edge (`restMs` with less than
   * `restCm` of movement, within `restNearCm`) pauses it: the next crossing must push `pushCm` inside.
   * No approach, no entry: outward motion never enters.
   * @type {{t: number, minR: number, moveT: number, x: number, y: number, paused?: boolean}|null}
   */
  let approach = null, approachEnd = '';
  /** WP-04: a ring crossing after a pause, waiting for the push in @type {{prev: {x: number, y: number, r: number}}|null} */
  let pending = null;
  let lastEntry = { at: -1, ok: false, why: '' };
  /** pose weights */
  /** @type {Record<string, number>} */
  const weights = { hover: 1 };
  let poseName = 'hover';
  /** the controller's pose → the wire's (protocol CURSOR_POSES) */
  const WIRE_POSE = /** @type {Record<string, string>} */ ({ hover: 'hover', point: 'point', pinchReady: 'point', pinch: 'pinch', carry: 'carry', tap: 'tap', display: 'display', stretch: 'stretch', release: 'hover', receive: 'hover' });
  /** handover */
  let cap = 0, flight = 0, leaving = false;
  /** WP-16: where the hand froze when the spark left; the inertial return; the twirl's turns */
  /** @type {THREE.Vector3|null} */
  let frozen = null;
  let returning = false, turns = 1, metAt = -1e9;
  /** WP-16 item 14: the aiming dot (0…1) and when it last spawned */
  let reticleAlpha = 0, reticleT0 = -1e9, reticleOn = false;
  const reticleAt = new THREE.Vector2();
  /** WP-16 item 17: the socket's screen point when the spark left (the twirl's start) */
  const leaveFrom = { x: -1e9, y: 0 };
  let flightFrom = new THREE.Vector2(), sparkScreen = new THREE.Vector2();
  /** hold (a bar pinched or dragged by the user) */
  let held = -1, holdBlend = 0;
  /** idle and stretch */
  let lastMove = now(), nextStretch = now() + fork.range(MG.stretchIntervalMinMs, MG.stretchIntervalMaxMs), stretchT0 = -1e9;
  /** the owner, WP-18 item 5: the spark is fully out and the hand is not catching it: the hand idles,
   * deaf to the mouse; it stretches now and then */
  let resting = false;
  let touch = false;
  /** @type {{t: number, wall: number, mode: string}[]} */
  const switches = [];
  let windowIn = false, windowAlpha = 0;
  let showPointer = false;
  try { showPointer = localStorage.getItem(SHOW_POINTER_KEY) === '1'; } catch { /* storage blocked */ }
  document.body.classList.toggle('vc-show-pointer', showPointer);

  const spark = createSpark({ rng: fork, emit, now });
  // During the tour its capture layer (z-index 1000) covers #desk, so the spark is painted on a
  // small canvas of its own above it; otherwise on #fx (layer 6).
  const tourOpen = () => document.body.classList.contains('vc-tour-open');
  const fxPaint = Object.assign((/** @type {CanvasRenderingContext2D} */ c) => { if (!tourOpen()) { paintReticle(c); spark.paint(c); } }, {
    /** the owner, WP-17 item 10a: nothing of the spark or the dot is on screen (the 2D layers may idle). */
    idle: () => spark.state.alpha < 0.002 && reticleAlpha < 0.002,
  });
  ctx.overlays.fxPainters.add(fxPaint);
  /** WP-16 item 14: the white aiming dot, the spark's size and shape; it pops in when it spawns. @param {CanvasRenderingContext2D} c */
  function paintReticle(c) {
    if (reticleAlpha <= 0.005) return;
    const k = Math.min(1, (now() - reticleT0) / MS.reticlePopMs);
    const pop = k < 1 ? 1 + MS.reticlePop * Math.sin(Math.PI * k) : 1;
    spark.dot(c, reticleAt.x, reticleAt.y, reticleAlpha * Math.min(1, k * 1.6 + 0.2), pop);
  }
  const top = document.createElement('canvas');
  top.className = 'vc-spark-top';
  top.setAttribute('aria-hidden', 'true');
  document.body.append(top);
  const topCtx = /** @type {CanvasRenderingContext2D} */ (top.getContext('2d'));
  function paintTop() {
    const on = tourOpen();
    if (top.hidden !== !on) top.hidden = !on; // WP-16A: write on change only (each write restyles)
    if (!on) return;
    const pr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.round(innerWidth * pr), h = Math.round(innerHeight * pr);
    if (top.width !== w || top.height !== h) { top.width = w; top.height = h; }
    topCtx.setTransform(1, 0, 0, 1, 0, 0);
    topCtx.clearRect(0, 0, w, h);
    topCtx.setTransform(pr, 0, 0, pr, 0, 0);
    topCtx.globalCompositeOperation = 'lighter';
    spark.paint(topCtx);
  }

  // pose quaternions, computed once per pose (the pinch pose was solved when the model was built)
  /** @type {Record<string, Record<string, THREE.Quaternion>>} */
  const PQ = {};
  for (const n of Object.keys(POSES)) PQ[n] = G.rig.quats(POSES[n]);
  const boneNames = Object.keys(PQ.hover);

  // pointer kind (touch has no spark)
  addEventListener('pointerdown', e => { touch = e.pointerType === 'touch'; if (!touch && mode === 'spark' && spark.state.alpha > 0.2) spark.click(e.clientX, e.clientY); }, true);
  addEventListener('pointermove', e => { if (e.pointerType !== 'touch') touch = false; }, true);
  // WP-02 item 31: the index curls halfway while the mouse is down
  addEventListener('pointerdown', e => { if (e.button === 0) mouseDown = true; }, true);
  addEventListener('pointerup', e => { if (e.button === 0) mouseDown = false; }, true);
  addEventListener('blur', () => { mouseDown = false; });
  // WP-02: lane P's chalice mode (the spark in the Pot) and its end (the spark comes back out of your door)
  on('ink:open', () => { inkU = G2.ink.display?.armU ?? 0.85; });
  on('ink:dip', () => { inkU = G2.ink.display?.armU ?? 0.85; });
  on('ink:close', () => { inkU = null; });
  on('pot:chalice', (/** @type {any} */ d) => {
    // only your own chalice turn moves your hand (another seat's on/off is not yours)
    const you = table?.you?.();
    if (d?.seat != null && you != null && d.seat !== you) return;
    const was = chaliceOn;
    chaliceOn = !!d?.on;
    // WP-05 item 103: no pointer drawn anywhere while the chalice has your spark (cursor.css)
    document.body.dataset.gChalice = chaliceOn ? 'on' : 'off';
    // lane P (requests/wp02-p.md 4): while the chalice has your spark the hand rests: it holds the
    // place and pose it had as the spark went in and ignores the pointer (the arm never reaches
    // over the bowl). `on` fires as soon as the arch receives the spark.
    if (chaliceOn && !was) { if (!veil) parkAtDoor(); chaliceU = uNow; chalicePose = 'point'; }
    if (!chaliceOn && (phase === 'door' || phase === 'inside')) backFromDoor('pot');
  });

  // WP-05 item 102 (lane C): the pointer over your bank mat
  on('bank:hover', (/** @type {any} */ d) => { bankBus = !!d?.on; });
  // impacts: a small bob in the air
  on('impact', (/** @type {any} */ e) => {
    const felt = falloff(e.strength, Math.hypot(tip.x - e.x, tip.y - e.y));
    bob.impulse(-MG.impactBob * Math.sqrt(MG.bobSpring.stiffness) * felt);
  });

  // ── Help switch: "Also show the normal pointer" ────────────────────────────────────────
  const help = document.querySelector('details.help');
  if (help) {
    const label = document.createElement('label');
    label.className = 'vc-pointer-switch';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.id = 'vcShowPointer';
    box.checked = showPointer;
    box.addEventListener('change', () => {
      showPointer = box.checked;
      document.body.classList.toggle('vc-show-pointer', showPointer);
      try { localStorage.setItem(SHOW_POINTER_KEY, showPointer ? '1' : '0'); } catch { /* storage blocked */ }
    });
    label.append(box, ' ', STRINGS.showPointer);
    help.append(label);
  }

  // ── Per frame ───────────────────────────────────────────────────────────────────────────
  const P = new THREE.Vector3(), Q = new THREE.Vector3(), T = new THREE.Vector3(), tmp = new THREE.Vector3();
  const handQ = new THREE.Quaternion(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
  const sparkColor = kelvinToColor(MS.lightKelvin);
  ctx.lights.spark.color.copy(sparkColor);
  ctx.lights.spark.distance = MS.lightRange;
  let lastHover = false;
  let prevTip = tip.clone();
  let knobInfo = { d: Infinity, over: false, i: -1 };

  const off = ctx.onPhase('physics', timed((/** @type {number} */ dt) => {
    const t = now();
    const s = ctx.input.state;
    const pointerIn = s.inside && !touch;
    // WP-05 pass 2: the veil (chalice mode entering / on): park at the door and fade out; fade back in after
    const veilNow = chaliceOn || !!document.body.dataset.chalice;
    if (veilNow && !veil) { parkAtDoor(); chaliceU = uNow; chalicePose = 'point'; }
    // WP-06 item 3 (check 3, wp05.spec 292: "the hand snaps 11.8 cm in one frame when returning from chalice mode"):
    // coming back, the hand GLIDES from your door to the pointer: soft spring, a cap per frame, no catch-up snap
    if (!veilNow && veil) glide = true;
    veil = veilNow;
    veilK = Math.max(0, Math.min(1, veilK + (veil ? 1 : -1) * dt / (veil ? (G2.chalice?.fadeOutMs ?? 280) : (G2.chalice?.fadeInMs ?? 420))));
    // window fade (150 ms)
    windowIn = pointerIn;
    windowAlpha = Math.max(0, Math.min(1, windowAlpha + (windowIn ? 1 : -1) * dt / MS.windowFadeMs));
    if (s.speed > 2) lastMove = t;

    // ── where the pointer is ──
    if (pointerIn) { uNow = clamp01(s.clientX / innerWidth); vNow = clamp01(s.clientY / innerHeight); }
    // how fast the pointer is turning (item 47: a short delay only while the mouse spins)
    // (WP-03: the first sample after the pointer was still sets the heading only: a straight move
    // off from rest is not a spin)
    if (s.speed > 8) {
      const a = Math.atan2(s.vy, s.vx), da = Number.isNaN(lastAngle) ? 0 : Math.abs(angleDiff(a, lastAngle));
      turnRate = turnRate * 0.85 + 0.15 * (da * 1000 / Math.max(1, dt)); lastAngle = a;
    } else { turnRate *= 0.85; lastAngle = NaN; }
    if (table) decide(pointerIn, s, t);
    else {
      // ── the kit's zone with hysteresis (no table configured: the review pages) ──
      let inZone = mode === 'gauntlet';
      if (pointerIn) {
        onPlane(s.clientX, s.clientY, boardTop, P);
        const d = inside(P.x, P.y);
        if (mode === 'gauntlet' && d < -MG.zoneHysteresis / 2) inZone = false;
        else if (mode === 'spark' && d > MG.zoneHysteresis / 2) inZone = true;
      }
      if (!pointerIn) inZone = mode === 'gauntlet';
      if (touch) inZone = true;
      if ((inZone ? 'gauntlet' : 'spark') !== mode) {
        if (inZone) goHand('zone'); else goOut('zone', 'right');
      }
    }

    // ── hold: a bar pinched or dragged by the user ──
    const h = ctx.board.held?.() ?? -1;
    if (h !== held) {
      if (h >= 0) emit('gauntlet:pinch', { bar: h });
      held = h;
    }
    holdBlend = Math.max(0, Math.min(1, holdBlend + (held >= 0 ? 1 : -1) * dt / (touch ? MG.touchGlideMs : MG.pinchMs)));

    // ── target for pointerTip ──
    const height = held >= 0 ? MG.pinchHeight : MG.hoverHeight;
    // the owner, WP-16 item 14: the fingertip stands straight above the point under the pointer (where
    // the aiming dot is), not on the pointer's ray, so the dot shows just below the fingertip
    if ((chaliceOn || veil) && table) T.copy(chaliceHold);
    else if (pointerIn && mode === 'gauntlet' && !touch) {
      onPlane(s.clientX, s.clientY, boardTop, T);
      if (table) {
        // WP-02 items 28, 35: anywhere on the table; over the chalice the hand rises, staying under the pointer
        const lk = smoothG(G2.reach.liftFromR, G2.reach.liftFullR, Math.hypot(T.x, T.y));
        const h = height + (G2.reach.overPotZ - height) * lk;
        T.z += h;
        if (lk > 0) { onPlane(s.clientX, s.clientY, boardTop + h, Q); T.lerp(Q, lk); }
        // items 34, 80: the bottom 10 % is the card's: the hand keeps its last pose
        if (wr.card && lastT.x < 1e8) T.copy(lastT);
        lastT.copy(T);
      } else T.z += height;
    }
    else if (frozen) T.copy(frozen);
    else T.copy(rest);
    // idle breathing bob
    T.z += MG.idleBob * Math.sin(2 * Math.PI * MG.idleBobHz * t / 1000) + bob.step(dt);

    // knob proximity (for the pose machine), on the board's top
    knobInfo = nearestKnob(T);

    // ── follow spring, catch-up, wall ──
    const wallish = false; // WP-16 item 15: no wall any more; the hand freezes instead
    for (const sp of springs) {
      const p = returning || glide ? MG.returnSpring : catching ? MG.catchUpSpring : MG.followSpring;
      sp.stiffness = p.stiffness; sp.damping = p.damping;
    }
    // Stat Poker (lane A4, a4-table.md item 7): the gauntlet never leaves its zone (your wedge
    // minus the spark ring). The aim, the frozen point and the springs' tip are held inside it;
    // past its edge the spark has the pointer and the hand freezes at the edge
    if (ctx.zone && !table && mode === 'gauntlet') clampToZone(T);
    sx.target = T.x; sy.target = T.y; sz.target = T.z;
    for (const sp of springs) sp.step(dt);
    tip.set(sx.value, sy.value, sz.value);
    if (glide) {
      // never more than `glideMaxCm` a frame (the spring's pull, eased in by the cap)
      const d = tip.distanceTo(glideFrom), mx = G2.chalice?.glideMaxCm ?? 2.4;
      if (d > mx) {
        tip.sub(glideFrom).multiplyScalar(mx / d).add(glideFrom);
        sx.value = tip.x; sy.value = tip.y; sz.value = tip.z;
        const k = mx / d; sx.velocity *= k; sy.velocity *= k; sz.velocity *= k;
      }
    }
    if (ctx.zone && !table && clampToZone(tip)) { sx.value = tip.x; sy.value = tip.y; }
    let lag = tip.distanceTo(T);
    if (glide && lag < MG.catchUpStartCm) glide = false;
    if (returning && lag < MG.returnDoneCm && flight <= 0 && Math.hypot(sx.velocity, sy.velocity) < MG.returnDoneSpeed) returning = false;
    // (no catch-up snap while veiled or fading back in: the hand glides to the door and back)
    if (!wallish && !returning && !glide && pointerIn && mode === 'gauntlet' && !veil && veilK <= 0) {
      if (lag > MG.catchUpStartCm) catching = true;
      if (catching && lag < MG.catchUpEndCm) catching = false;
      if (lag > MG.catchUpStartCm) {
        // never more than 1.2 cm behind: pull the tip in along the lag
        tip.sub(T).setLength(MG.catchUpStartCm).add(T);
        sx.value = tip.x; sy.value = tip.y; sz.value = tip.z;
        lag = MG.catchUpStartCm;
      }
      maxLag = Math.max(maxLag, lag);
    }
    if (ctx.zone && !table && clampToZone(tip)) { sx.value = tip.x; sy.value = tip.y; }
    glideFrom.copy(tip);

    // ── handover: cap and spark flight ──
    const wasCap = cap, wasFlight = flight;
    if (touch) { leaving = false; }
    if (leaving) {
      cap = Math.min(1, cap + dt / MG.plateOpenMs);
      // WP-02 item 47: no delay: the spark leaves as soon as the release animation lets it
      const relAt = rel?.playing ? rel.at(t) : -1;
      const go = rel ? relAt >= rel.sparkAtMs() || (!rel.playing && cap > 0.3) : cap >= MG.sparkOutAtMs / MG.plateOpenMs;
      const flyMs = phase === 'door' ? G2.door.flyMs : MG.sparkOutMs + MG.sparkOutPerTurnMs * turns;
      if (go || flight > 0) flight = Math.min(1, flight + dt / flyMs);
      if (phase === 'door' && flight >= 1 && !sparkGone) toInside(t);
    } else if (flight > 0 && fromDoor) {
      // WP-02: back out of your door into the resting hand
      flight = Math.max(0, flight - dt / G2.door.flyMs);
      if (flight <= 0) {
        fromDoor = false; returning = true; metAt = t;
        G.model.socket.getWorldPosition(tmp);
        const sock = ctx.project(tmp.x, tmp.y, tmp.z);
        spark.burst(sock.x, sock.y, Math.atan2(sock.y - doorS.y, sock.x - doorS.x), MS.catchBurst);
        bob.impulse(-MG.catchBob * Math.sqrt(MG.bobSpring.stiffness));
        setPhaseOut('hand');
      }
    } else if (flight > 0) {
      // WP-16 item 16: the spark waits at the pointer until the hand has come most of the way, then
      // the two close on each other and meet
      G.model.socket.getWorldPosition(tmp);
      const sock = ctx.project(tmp.x, tmp.y, tmp.z);
      const gapCm = Math.hypot(sock.x - s.clientX, sock.y - s.clientY) / Math.max(1e-3, pxPerCm(tip));
      if (touch || !pointerIn || !returning || gapCm < MG.catchMeetCm || flight < 1) flight = Math.max(0, flight - dt / MG.sparkInMs);
      if (flight <= 0) {
        // they meet: a small jolt along the spark's way in, the dot spawns
        metAt = t;
        const dx = tip.x - T.x, dy = tip.y - T.y, dl = Math.hypot(dx, dy) || 1;
        sx.velocity += (dx / dl) * MG.catchJolt; sy.velocity += (dy / dl) * MG.catchJolt;
        bob.impulse(-MG.catchBob * Math.sqrt(MG.bobSpring.stiffness));
        spark.burst(sock.x, sock.y, Math.atan2(sock.y - sparkScreen.y, sock.x - sparkScreen.x), MS.catchBurst);
        if (table) setPhaseOut('hand');
      }
    } else cap = Math.max(0, cap - dt / MG.plateCloseMs);
    if (wasCap === 0 && cap > 0) emit('visor:open', {});
    if (wasCap >= 1 && cap < 1 && !leaving) emit('visor:close', {});
    if (wasFlight === 0 && flight > 0) {
      emit('spark:out', { x: Math.round(s.clientX), y: Math.round(s.clientY), turns });
      // item 17: a small burst of sparks as it leaves, like slow-motion gunfire
      G.model.socket.getWorldPosition(tmp);
      const sock = ctx.project(tmp.x, tmp.y, tmp.z);
      spark.burst(sock.x, sock.y, Math.atan2(s.clientY - sock.y, s.clientX - sock.x), MS.leaveBurst);
      leaveFrom.x = sock.x; leaveFrom.y = sock.y;
    }
    if (!leaving) leaveFrom.x = -1e9;
    if (wasFlight > 0 && flight === 0 && !leaving) emit('spark:in', {});
    G.setCap(easeInOut(cap));
    if (rel && !rel.playing && cap <= 0 && !leaving) { /* settled */ }

    // ── pose machine ──
    // the owner, WP-18 item 5: once the spark is fully out the frozen hand settles into the gentle idle
    // (the hover pose with its breathing bob and finger curl) and ignores the mouse
    const wasResting = resting;
    resting = mode === 'spark' && leaving && flight >= 1 && held < 0 && !touch && phase !== 'out';
    if (resting && !wasResting) nextStretch = t + fork.range(MG.sparkStretchFirstMinMs, MG.sparkStretchFirstMaxMs);
    let want = 'hover';
    // the hand is free with the spark in it or once it has gone in through the door (not while the
    // chalice holds it at rest, lane P)
    const hintNow = poseHint && (phase === 'hand' || phase === 'inside') && !chaliceOn && mode === 'gauntlet' && !touch ? poseHint() : null;
    if (held >= 0) want = 'pinch';
    // lane P: while the chalice has the spark the hand rests in the pose it had as the spark went in
    else if (chaliceOn && table) want = chalicePose;
    else if (phase === 'door') want = 'point';
    // inside: the hand is free; on a target it points, taps, pinches or carries, else it points at the door
    else if (phase === 'inside') want = hintNow ?? 'point';
    else if (resting) want = 'hover';
    else if (mode === 'spark' || flight > 0) want = leaving ? 'release' : 'receive';
    // WP-02 wave 2b (audit rows 4, 5): the table's targets (towers, buttons, inkwell, the token)
    // and what the hand is doing with them: point, tap, pinch, carry, display (r2g.js decides)
    else if (hintNow) want = hintNow;
    else if (!touch && pointerIn && knobInfo.over) want = 'pinchReady';
    else if (!touch && pointerIn && knobInfo.d < MG.knobPoseDistance) want = 'point';
    if (want !== poseName) poseName = want;
    const rate = dt / (want === 'pinch' || poseName === 'pinchReady' ? MG.pinchMs : MG.poseBlendMs);
    for (const n of Object.keys(PQ)) {
      if (n === 'stretch') continue;
      weights[n] = Math.max(0, Math.min(1, (weights[n] ?? 0) + (n === want ? rate : -rate)));
    }
    // stretch: the owner, WP-18 item 5: only while the spark is out and the hand rests (the mouse plays
    // no part); was: from hover after 3 s without mouse movement, every 25–40 s
    const idleFor = t - lastMove;
    if (resting && t >= nextStretch && t - stretchT0 > MG.stretchMs) {
      stretchT0 = t;
      nextStretch = t + fork.range(MG.sparkStretchIntervalMinMs, MG.sparkStretchIntervalMaxMs);
      emit('gauntlet:stretch', { idleMs: Math.round(idleFor) });
    }
    applyPose(t, dt);

    // ── hand orientation ──
    const v = ctx.input.state;
    const vel = tmp.subVectors(tip, prevTip).multiplyScalar(1000 / Math.max(1, dt));
    prevTip.copy(tip);
    // the owner, WP-17 item 19: the left hand aims away from its own (bottom-left) shoulder
    // WP-02 (items 33, 86): with the arm, the hand carries on from the forearm (elbow → fingertip)
    const AIM = RIG.hand === 'left' ? RIG.left : RIG;
    let yaw0 = Math.atan2(tip.y - AIM.aimFrom.y, tip.x - AIM.aimFrom.x) + AIM.yawBiasDeg * D;
    if (arm) { const E = arm.elbow; yaw0 = Math.atan2(tip.y - E.y, tip.x - E.x) + AIM.yawBiasDeg * D; }
    const fwd = vel.x * Math.cos(yaw0) + vel.y * Math.sin(yaw0);
    const lat = -vel.x * Math.sin(yaw0) + vel.y * Math.cos(yaw0);
    lean.roll.target = -clamp(lat * MG.leanRollDegPerSpeed, MG.leanRollMaxDeg);
    lean.pitch.target = clamp(fwd * MG.leanPitchDegPerSpeed, MG.leanPitchMaxDeg);
    lean.wall.target = wallish ? MG.wallWristDeg : 0;
    // drag: wrist tilts in the drag direction (up to 10°)
    const dragV = held >= 0 ? (ctx.board.heldVelocity?.() ?? 0) : 0;
    lean.yaw.target = clamp(-dragV * MG.dragWristDegPerSpeed, MG.dragWristTiltDeg);
    // WP-16: frozen while the spark is out (no watching turn); while catching it, turn to face it
    if (returning && flight > 0 && pointerIn) {
      onPlane(s.clientX, s.clientY, 0, Q);
      const to = Math.atan2(Q.y - tip.y, Q.x - tip.x);
      lean.watch.target = clamp(wrapDeg((to - yaw0) / D), MG.catchFaceDeg);
    } else if (!frozen) lean.watch.target = 0;
    for (const sp of Object.values(lean)) sp.step(dt);
    const pose = blendedWrist();
    let extraYaw = 0, extraPitch = 0;
    if (table) {
      // items 34, 80: the wrist from the screen position (held in the card's band)
      // (WP-05 item 103: not while the chalice has your spark: the hand holds still, it is no cursor then)
      if (!chaliceOn && !veil && (phase === 'hand' || (phase === 'out' && outWhy !== 'lend')) && (pointerIn || phase === 'out')) {
        const w = wristFromUV(uNow, vNow);
        wr.card = w.card;
        if (!w.card) { wr.tyaw = w.yaw; wr.tpitch = w.pitch; }
      }
      const kw = 1 - Math.exp(-dt / 1000 * G2.wrist.followHz * 2 * Math.PI / 4);
      wr.yaw += (wr.tyaw - wr.yaw) * kw; wr.pitch += (wr.tpitch - wr.pitch) * kw;
      extraYaw += wr.yaw; extraPitch += wr.pitch;
      // items 40, 41: in your own section, between the aim ring and the threshold, point at your door
      const dp = table.door();
      doorW.set(dp.x, dp.y, boardTop + 2.5);
      // where the pointer is on the table (the hand may ride above it over the chalice)
      const gx = ground.z ? ground.x : tip.x, gy = ground.z ? ground.y : tip.y;
      const rr = Math.hypot(gx, gy);
      const own = table.section(gx, gy) === table.you();
      // WP-03 I-2: no pointing at the door while it can't be entered (your turn, coins, card)
      // (WP-05 item 103: held as it was while the chalice has your spark: the pointer moves nothing here)
      const wantK = (chaliceOn || veil) && phase === 'hand' ? pointK : phase === 'door' || phase === 'inside' ? 1 : phase === 'hand' && !table.blocked?.() ? doorK(rr, own, RING) : 0;
      pointK += (wantK - pointK) * Math.min(1, dt / (wantK > pointK ? G2.door.snapMs : G2.door.offMs));
      if (pointK > 0.001) {
        const toDoor = Math.atan2(doorW.y - tip.y, doorW.x - tip.x);
        extraYaw += (angleDiff(toDoor, yaw0) / D) * pointK;
        extraPitch += G2.door.tiltDeg * pointK;
      }
      // item 37: off an edge, the index points at the spark
      const wantE = phase === 'out' && outWhy !== 'lend' ? 1 : 0;
      edgeK += (wantE - edgeK) * Math.min(1, dt / G2.edge.pointMs);
      if (edgeK > 0.001 && pointerIn) {
        onPlane(sparkScreen.x, sparkScreen.y, boardTop, Q);
        const toSpark = Math.atan2(Q.y - tip.y, Q.x - tip.x);
        extraYaw += clamp(angleDiff(toSpark, yaw0) / D, 60) * edgeK;
      }
      // item 36: the open palm
      palmK = Math.max(0, Math.min(1, palmK + (palm ? 1 : -1) * dt / G2.palm.ms));
    }
    handQ.setFromAxisAngle(Z, yaw0 + (lean.yaw.value + lean.watch.value + pose.yaw + extraYaw) * D)
      .multiply(qa.setFromAxisAngle(Y, (RIG.pitchDeg + lean.pitch.value + lean.wall.value + pose.pitch + extraPitch) * D))
      .multiply(qb.setFromAxisAngle(X, (lean.roll.value - pose.roll + G2.palm.rollDeg * easeInOut(palmK)) * D));
    if (table) fingerExtras(dt);

    // ── place the arm: pointerTip on the tip; while held, pinchPoint on the knob ──
    const wide = table ? { wristYaw: [-45, 45], wristPitch: [-40, 40] } : {};
    const anchor = arm ? { anchor: arm.elbow } : {};
    if (holdBlend > 0 && held >= 0) {
      const k = ctx.board.knobWorld(held);
      const tipL = G.handLocal(helpers.pointerTip), pinL = G.handLocal(helpers.pinchPoint);
      // where pinchPoint is when the hand simply follows, glided onto the knob centre; the arm is
      // solved for pinchPoint itself, so at the end of the glide it sits exactly on the knob
      Q.subVectors(pinL, tipL).applyQuaternion(handQ).add(tip);
      const e = easeInOut(holdBlend);
      Q.lerp(P.set(k.x, k.y, k.z), e);
      G.place(Q, handQ, { helper: helpers.pinchPoint, ...anchor, ...wide });
      if (e >= 1) {
        // keep the follow springs where the fingertip now is, so letting go never jumps
        helpers.pointerTip.getWorldPosition(tip);
        sx.value = tip.x; sy.value = tip.y; sz.value = tip.z; sx.velocity = sy.velocity = sz.velocity = 0;
      }
    } else G.place(tip, handQ, /** @type {any} */ ({ ...anchor, ...wide }));
    // WP-02 items 33, 86: the arm follows the forearm the gauntlet just placed
    if (arm) {
      const fb = G.model.bones.forearm;
      fb.getWorldPosition(armV);
      armUp.set(0, 0, 1).transformDirection(fb.matrixWorld);
      G.model.bones.wrist.getWorldPosition(wristW);
      // the owner: "sweeping the POINTER along an arc swings the forearm" (the same u the others see)
      // WP-05 item 99: the hand detaches from the arm outside your section (the arm stays)
      arm.step(dt, chaliceOn || veil ? chaliceU : inkU ?? uNow, armV, armUp, wristW, { on: !attached, near: table?.near, exit: table?.exit });
    }
    // WP-02 items 45–47: this seat's release animation (after the arm solve: it never chases the tip)
    if (rel) {
      const r = rel.apply(t);
      if (r.cap > 0) {
        const b = G.model.bones.indexCap;
        b.quaternion.setFromAxisAngle(Y, -Math.min(1.6, easeInOut(cap) + r.cap) * RIG.capOpenDeg * D);
        G.model.socket.visible = true;
      }
      if (rel.glow > 0 || moltenWas) { setMolten(rel.glow); moltenWas = rel.glow > 0; }
      G.model.bones.index1.updateMatrixWorld(true);
    }
    // the owner, WP-17 item 16: the burned labels glow like embers near the fingertip
    {
      const burns = ctx.board.objects?.burns;
      if (burns) { helpers.pointerTip.getWorldPosition(P); burns.setEmber(P.x, P.y, mode === 'gauntlet' && !touch && pointerIn, dt, t); }
    }

    // breeze: the hand's own motion
    const hs = vel.length();
    if (hs > 15) breeze.write(tip.x, tip.y, hs * MBz.pointerGain, MBz.pointerRadius);

    // ── the spark ──
    const sparkVisible = !touch && (mode === 'spark' || flight > 0);
    void sparkGone;
    const pxv = { x: s.clientX, y: s.clientY };
    if (flight > 0 && flight < 1) {
      G.model.socket.getWorldPosition(tmp);
      const sock = ctx.project(tmp.x, tmp.y, tmp.z);
      const cm = pxPerCm(tip);
      if (leaving && phase === 'door') {
        // WP-02 items 39, 44: straight into your door, no spiral
        const o0 = leaveFrom.x > -1e8 ? leaveFrom : sock;
        const d0 = ctx.project(doorW.x, doorW.y, doorW.z);
        doorS.x = d0.x; doorS.y = d0.y;
        const e = flight * flight * (3 - 2 * flight);
        sparkScreen.set(o0.x + (d0.x - o0.x) * e, o0.y + (d0.y - o0.y) * e);
      } else if (!leaving && fromDoor) {
        const d0 = ctx.project(doorW.x, doorW.y, doorW.z);
        doorS.x = d0.x; doorS.y = d0.y;
        const e = flight * flight * (3 - 2 * flight);
        sparkScreen.set(sock.x + (d0.x - sock.x) * e, sock.y + (d0.y - sock.y) * e);
      } else if (leaving && table) {
        // WP-02 item 47: out on this release's own spin
        const o0 = leaveFrom.x > -1e8 ? leaveFrom : sock;
        const q = spinPath(spinStyle, flight, turns, Math.atan2(pxv.y - o0.y, pxv.x - o0.x));
        const R = MS.twirlRadiusCm * cm * spinRadius;
        sparkScreen.set(o0.x + (pxv.x - o0.x) * q.g + q.ox * R, o0.y + (pxv.y - o0.y) * q.g + q.oy * R);
      } else if (leaving) {
        // the owner, WP-16 item 17: out on a twirl. It spirals out of the socket through 1–3 full turns
        // (the loops' centre barely moves for the first third), then darts to the pointer while
        // the loops close up. twirlPath() gives the shape.
        // from where the socket was when it left (the hand's release pose moves it a little)
        const o0 = leaveFrom.x > -1e8 ? leaveFrom : sock;
        const q = twirlPath(flight, turns, Math.atan2(pxv.y - o0.y, pxv.x - o0.x));
        sparkScreen.set(o0.x + (pxv.x - o0.x) * q.g + q.ox * MS.twirlRadiusCm * cm, o0.y + (pxv.y - o0.y) * q.g + q.oy * MS.twirlRadiusCm * cm);
      } else {
        const e = flight * flight * (3 - 2 * flight);
        sparkScreen.set(sock.x + (pxv.x - sock.x) * e, sock.y + (pxv.y - sock.y) * e);
      }
      void flightFrom;
    } else if (phase === 'door' || phase === 'inside' || (fromDoor && flight >= 1)) {
      const d0 = ctx.project(doorW.x, doorW.y, doorW.z);
      doorS.x = d0.x; doorS.y = d0.y;
      sparkScreen.set(d0.x, d0.y);
    } else sparkScreen.set(pxv.x, pxv.y);
    // hover / caret from the true pointer
    let hover = false, caret = false;
    if (sparkVisible && pointerIn) {
      hitWanted = true;
      // WP-18P: the hit test ran here, after this frame's style writes, and forced a restyle,
      // layout and a hit test through the 3D page every frame; it now runs in the read phase
      if (hit.x !== s.clientX || hit.y !== s.clientY) hit.stale = true;
      caret = hit.caret; hover = hit.hover;
    } else hitWanted = false;
    if (hover && !lastHover) emit('spark:hover', { on: true });
    lastHover = hover;
    spark.state.hover = hover; spark.state.caret = caret;
    let visibleAlpha = sparkVisible ? (flight > 0 ? 1 : 0) * windowAlpha : 0;
    // WP-02: inside the Pot the spark is lane P's to draw (chalice mode hides ours)
    if (phase === 'inside' || chaliceOn) visibleAlpha = 0;
    if (phase === 'door' || fromDoor) visibleAlpha = flight > 0 ? 1 : 0;
    // WP-05 pass 2: never while the chalice has your spark (entering or on), fading back in after
    // (except its own flight into / out of your door: that is the entry, items 39–40, not a cursor)
    if (!((phase === 'door' || fromDoor) && flight > 0)) {
      visibleAlpha *= 1 - veilK;
      if (veil) visibleAlpha = 0;
    }
    spark.state.alpha = visibleAlpha;
    const speedPx = Math.hypot(s.vx, s.vy) * pxPerCm(P.set(s.x, s.y, 0));
    void speedPx;
    const cmToPx = pxPerCm(Q.set(s.x, s.y, 0));
    spark.update(dt, { x: sparkScreen.x, y: sparkScreen.y, speedCm: s.speed, vx: s.vx * cmToPx, vy: -s.vy * cmToPx, visible: visibleAlpha > 0.05 });
    // ── WP-16 item 14: the aiming dot, at the point under the pointer, once the spark is home ──
    // WP-05 items 101, 103: no aiming dot while the feather is your pointer or the chalice has your spark
    const wantReticle = !touch && pointerIn && mode === 'gauntlet' && flight <= 0 && held < 0 && !quillOn && !chaliceOn && !veil && veilK <= 0;
    if (wantReticle && !reticleOn) { reticleT0 = t; emit('reticle:spawn', {}); }
    reticleOn = wantReticle;
    reticleAlpha = Math.max(0, Math.min(1, reticleAlpha + (wantReticle ? 1 : -1) * dt / (wantReticle ? MS.reticleInMs : MS.reticleOutMs)));
    if (!wantReticle && held >= 0) reticleAlpha = Math.max(0, reticleAlpha - dt / 60);
    reticleAt.set(s.clientX, s.clientY);
    // light: the point light (board, coins, gauntlet) and #glow (paper and text)
    if (visibleAlpha > 0.01) {
      const paperPt = phase === 'door' || fromDoor ? Q.copy(doorW).lerp(tmp.copy(tip), 0) : onPlane(sparkScreen.x, sparkScreen.y, 0, Q);
      const boost = hover ? 1 + MS.hoverLightBoost : 1;
      ctx.lights.spark.position.set(paperPt.x, paperPt.y, GR.sparkLightHeight);
      ctx.lights.spark.intensity = GR.sparkLightIntensity * spark.state.flicker * boost * visibleAlpha;
      ctx.paper.glow?.setSpark({ x: paperPt.x, y: paperPt.y, hover });
      if (s.speed > 15) breeze.write(paperPt.x, paperPt.y, s.speed * MBz.pointerGain, MBz.pointerRadius);
      // coin runes wake near the spark
      for (const c of LC) {
        const d = Math.max(0, Math.hypot(paperPt.x - c.x, paperPt.y - c.y) - c.r);
        ctx.board.setRuneGlow?.(c.id, d < MG.runeWakeCm ? 1 - d / MG.runeWakeCm : 0);
      }
    } else {
      ctx.lights.spark.intensity = 0;
      ctx.paper.glow?.setSpark(null);
      for (const c of LC) ctx.board.setRuneGlow?.(c.id, 0);
    }
    paintTop();
  }, 'controller'));

  // ── WP-02 lane G: phases, fingers, molten glow ──────────────────────────────────────────
  let moltenWas = false;
  /** @param {number} k */
  function setMolten(k) {
    const m = /** @type {any} */ (G.steel);
    const u = m.userData?.vcPatches?.find((/** @type {any} */ p) => p.key === 'vcPieceTint')?.uniforms;
    if (u) { u.uVcGlowPiece.value = k > 0 ? (STEEL_PIECES.indexOf('index3') + 1) : -1; u.uVcGlow.value.setRGB(1.0, 0.55, 0.18).multiplyScalar(6 * k); }
    G.socket.emissiveIntensity = Math.max(G.socket.emissiveIntensity, GR.socketGlow * k * 2);
  }
  /** the phase changes that other code hears about (bus `spark:phase`, contract) @param {'hand'|'out'|'door'|'inside'} p */
  function setPhaseOut(p) {
    phase = p;
    mode = p === 'hand' ? 'gauntlet' : 'spark';
    setCursorMode(mode);
    const sx0 = p === 'door' || p === 'inside' ? doorW : tip;
    emit('spark:phase', { seat: table?.you?.() ?? 0, phase: p, x: +sx0.x.toFixed(2), y: +sx0.y.toFixed(2) });
  }
  /** start a release animation (items 45–47) */
  function startRelease() {
    releaseKind = table?.release?.() ?? 0;
    const A = G2.release.anims[releaseKind] ?? G2.release.anims[0];
    turns = A.turns; spinStyle = A.style; spinRadius = A.radius;
    const spin = turnRate > G2.release.spinRadPerS ? G2.release.spinDelayMs : 0;
    if (rel) {
      const r = rel.play(releaseKind, now(), spin);
      sparkAtMs = r.sparkAtMs;
      emit('release:play', { seat: table?.you?.() ?? 0, anim: r.anim, kind: releaseKind, t: Math.round(now()) });
    }
  }
  /** @param {string} why @param {'left'|'right'} side */
  function goOut(why, side) {
    leaving = true; returning = false; fromDoor = false;
    frozen = tip.clone();
    outSide = side; outWhy = why;
    if (flight <= 0) { if (table) startRelease(); else turns = 1 + Math.floor(fork.next() * 3); }
    emit('gauntlet:wall', { x: +tip.x.toFixed(2), y: +tip.y.toFixed(2) });
    emit('gauntlet:freeze', { x: +tip.x.toFixed(2), y: +tip.y.toFixed(2) });
    switches.push({ t: now(), wall: performance.now(), mode: 'spark' });
    if (switches.length > 50) switches.shift();
    setPhaseOut('out');
  }
  /** @param {string} why */
  function goHand(why) {
    leaving = false;
    if (frozen) { frozen = null; returning = true; emit('gauntlet:catch', { why }); }
    switches.push({ t: now(), wall: performance.now(), mode: 'gauntlet' });
    if (switches.length > 50) switches.shift();
    phase = 'hand'; mode = 'gauntlet'; setCursorMode(mode);
    if (flight <= 0) setPhaseOut('hand');
  }
  function goDoor() {
    leaving = true; returning = false; fromDoor = false; doorArmed = false;
    frozen = tip.clone();
    const dp = table.door();
    doorW.set(dp.x, dp.y, boardTop + 2.5);
    flight = 0;
    startRelease();
    emit('gauntlet:freeze', { x: +tip.x.toFixed(2), y: +tip.y.toFixed(2) });
    setPhaseOut('door');
  }
  /** @param {number} t */
  function toInside(t) { insideAt = t; sparkGone = true; setPhaseOut('inside'); emit('spark:door', { seat: table?.you?.() ?? 0 }); }
  /** @param {string} why */
  function backFromDoor(why) {
    if (phase !== 'door' && phase !== 'inside') return;
    leaving = false; sparkGone = false; fromDoor = true; flight = Math.max(flight, 1);
    phase = 'hand'; mode = 'gauntlet'; setCursorMode(mode);
    // the hand stays where it rests until the spark is home (then the kit's catch, toward the pointer)
    emit('spark:phase', { seat: table?.you?.() ?? 0, phase: 'out', x: +doorW.x.toFixed(2), y: +doorW.y.toFixed(2), why });
  }
  /**
   * The phase machine (WP-02). @param {boolean} pointerIn @param {any} s @param {number} t
   */
  function decide(pointerIn, s, t) {
    if (touch) { if (phase === 'out') goHand('touch'); return; }
    if (lent) { if (phase === 'hand' && !fromDoor) goOut('lend', 'right'); return; }
    if (phase === 'out' && outWhy === 'lend' && !pointerIn) { goHand('unlend'); return; }
    const edgeX = s.clientX <= G2.reach.windowEdgePx ? 'left' : s.clientX >= innerWidth - 1 - G2.reach.windowEdgePx ? 'right' : null;
    if (!pointerIn) {
      // item 35: off the window's left or right edge: as off the table's edge (item 37)
      if (phase === 'hand' && !fromDoor && edgeX && !onBank && !quillOn && !chaliceOn && !veil) goOut('window', edgeX);
      return;
    }
    onPlane(s.clientX, s.clientY, boardTop, P);
    ground.set(P.x, P.y, 1);
    const r = Math.hypot(P.x, P.y), own = table.section(P.x, P.y) === table.you();
    const dist = table.dist(P.x, P.y); // + inside the star
    const side = /** @type {'left'|'right'} */ (P.x < tip.x - 0.5 ? 'left' : P.x > tip.x + 0.5 ? 'right' : (s.clientX < innerWidth / 2 ? 'left' : 'right'));
    if (!doorArmed && (r > RING.inner + 2 || !own)) doorArmed = true;
    // WP-05 item 99: attached while the pointer is in your section (bank mat included), with hysteresis;
    // the hand keeps its arm while it rests (the spark out, in the chalice, at the inkwell)
    const wasAtt = attached;
    if (chaliceOn || veil || inkU !== null || quillOn) attached = true;
    // WP-06 item 2: the pointer AND the hand's wrist (where the arm ends) must both be in your section: the hand lets go
    // before the arm would follow it over a divider (at 8 seats a hand at the edge has its wrist in the next section)
    else if (phase === 'hand' && !fromDoor && table.region) attached = attachedNowG(attached, Math.min(table.region(P.x, P.y), table.region(wristW.x, wristW.y) + (G2.arm.detach?.wristSlackCm ?? 0)), G2.arm.detach?.padCm ?? 1.2);
    if (attached !== wasAtt) emit('gauntlet:detach', { seat: table.you(), on: !attached });
    // WP-05 item 102: over your bank mat the spark never leaves the gauntlet, and no approach to the
    // chalice starts there (the bank's generous space keeps the hand out of spark mode)
    onBank = bankBus || (table.bank ? table.bank(P.x, P.y) > 0 : false);
    if (onBank) { approach = null; approachEnd = 'bank'; pending = null; bankAt = t; }
    // (and none starts until the pointer has been off the bank a moment: a flick from the bank
    // straight at your door is not an approach)
    else if (t - bankAt < (G2.bank?.quietMs ?? 400)) { approach = null; approachEnd = 'bank'; }
    // WP-04: the approach (from at / outside the aim ring, inward all the way)
    else trackApproach(P, r, own, t);
    // WP-03 I-2: the recent path inside the aim ring (for the deliberate entry below)
    trail.push({ x: P.x, y: P.y, r, t, own });
    while (trail.length > 2 && t - trail[0].t > G2.door.approachMs) trail.shift();
    const prev = trail.length > 1 ? trail[trail.length - 2] : null;
    switch (phase) {
      case 'hand':
        if (fromDoor) break;
        // WP-05 item 101: the feather is the cursor: the spark stays in the hand (no door, no edge)
        if (quillOn) { approach = null; pending = null; break; }
        // item 38, 41: the spark leaves only inside the carved ring of your own section; WP-03 I-2:
        // and only on purpose: crossing the ring through the narrow mouth round your door while
        // moving toward the door, never on your turn, with coins in hand or with your card up
        // WP-04: a crossing after a pause at the ring's edge waits for a clear push in (`pushCm`);
        // back out first and it is refused ('push')
        // WP-09 item 134 (the owner: "once the spark passes the central threshold circle … you are a spark now"): the spark is
        // in the moment the pointer crosses the threshold ring inward in your own section (anywhere along it, at any
        // speed); only your turn, coins in your hand or your card up still keep it out. The old approach / mouth /
        // direction / push tests refused real entries.
        if (G2.door.simpleEntry !== false) {
          pending = null;
          if (doorArmed && own && r < RING.inner && prev && !(prev.own && prev.r < RING.inner)) {
            const why = table.blocked?.() ?? null;
            lastEntry = { at: Math.round(t), ok: !why, why: why ?? '' };
            if (!why) { goDoor(); break; }
            emit('spark:refused', { seat: table.you(), why });
            doorArmed = false;
          }
        } else if (pending) {
          if (!own || r >= RING.inner) {
            pending = null; lastEntry = { at: Math.round(t), ok: false, why: 'push' };
            emit('spark:refused', { seat: table.you(), why: 'push' });
          } else if (r < RING.inner - G2.door.approach.pushCm) {
            const why = entryRefusal(P, pending.prev, t);
            pending = null;
            lastEntry = { at: Math.round(t), ok: !why, why: why ?? '' };
            if (!why) { goDoor(); break; }
            emit('spark:refused', { seat: table.you(), why });
          }
        } else if (doorArmed && own && r < RING.inner && prev && prev.r >= RING.inner && approach?.paused && !table.blocked?.()) {
          pending = { prev: { ...prev } };
        } else if (doorArmed && own && r < RING.inner && prev && prev.r >= RING.inner) {
          const why = entryRefusal(P, prev, t);
          lastEntry = { at: Math.round(t), ok: !why, why: why ?? '' };
          if (!why) { goDoor(); break; }
          emit('spark:refused', { seat: table.you(), why });
          if (why === 'turn' || why === 'coins' || why === 'card') doorArmed = false;
        }
        // item 37: only the LEFT or RIGHT table edge sends the spark out (off the top or the bottom
        // the hand just goes on: item 28, anywhere); WP-05 item 102: never over your bank mat; item
        // 101: never while the feather is your cursor
        if (!onBank && !quillOn && !chaliceOn && !veil && (edgeX || (dist < -G2.reach.offTableCm && Math.abs(P.x) > Math.abs(P.y) * G2.reach.sideRatio))) goOut('edge', /** @type {any} */ (edgeX ?? side));
        break;
      case 'out':
        if (outWhy === 'lend') { goHand('unlend'); break; }
        // WP-05 item 102: over your bank mat the spark is always back in the gauntlet
        if (onBank && !edgeX) { goHand('bank'); break; }
        if (!edgeX && dist > -G2.reach.offTableCm + G2.reach.hysteresisCm) goHand('back');
        break;
      case 'inside':
        // stand-in for lane P: with no chalice mode, leaving the aim ring (or your section) brings it back
        if (!chaliceOn && t - insideAt > G2.door.potWaitMs && (r > RING.aim || !own)) backFromDoor('stand-in');
        break;
    }
  }
  /**
   * WP-03 I-2: why this ring crossing is NOT an entry (null = enter). The pointer just crossed
   * RING.inner from `prev` to `P` (view cm). @param {THREE.Vector3} P @param {{x: number, y: number, r: number}} prev @param {number} t
   */
  function entryRefusal(P, prev, t) {
    const b = table.blocked?.();
    if (b) return b;
    // WP-04: only an approach that began at or outside the aim ring and kept coming in
    if (!approach) return 'approach';
    if (prev.r < P.r) return 'approach';
    const dp = table.door();
    // where it crossed the ring (linear along the step), and its angle from your seat's axis
    const k = (prev.r - RING.inner) / Math.max(1e-6, prev.r - Math.hypot(P.x, P.y));
    const cx = prev.x + (P.x - prev.x) * k, cy = prev.y + (P.y - prev.y) * k;
    const off = Math.abs(angleDiff(Math.atan2(cy, cx), dp.angle)) / D;
    if (off > G2.door.mouthDeg) return 'mouth';
    // intent: moving toward the door over the recent path inside the aim ring
    // (not the point just reached: a fast move from the aim ring's edge straight in is one step)
    const first = trail.slice(0, -1).find(q => q.r < RING.aim && t - /** @type {any} */ (q).t <= G2.door.approachMs) ?? prev;
    const mx = P.x - first.x, my = P.y - first.y, ml = Math.hypot(mx, my);
    if (ml < G2.door.minTravelCm) return 'still';
    const tx = dp.x - first.x, ty = dp.y - first.y, tl = Math.hypot(tx, ty) || 1;
    const cos = (mx * tx + my * ty) / (ml * tl);
    if (cos < Math.cos(G2.door.approachDeg * D)) return 'direction';
    return null;
  }
  /**
   * WP-04: keep the approach alive or end it (see `approach`). @param {THREE.Vector3} P @param {number} r @param {boolean} own @param {number} t
   */
  function trackApproach(P, r, own, t) {
    const A = G2.door.approach;
    if (own && r >= RING.aim - A.startSlackCm) { approach = { t, minR: r, moveT: t, x: P.x, y: P.y }; approachEnd = ''; return; }
    if (!approach) return;
    const end = (/** @type {string} */ why) => { approach = null; approachEnd = why; };
    if (!own) return end('section');
    if (r > approach.minR + A.backCm) return end('outward');
    if (t - approach.t > A.maxMs) return end('slow');
    const moved = Math.hypot(P.x - approach.x, P.y - approach.y);
    if (moved >= A.restCm) { approach.moveT = t; approach.x = P.x; approach.y = P.y; }
    // resting AT the ring's edge, then a jiggle in, is the accident: after such a pause the crossing
    // counts only once the pointer is pushed well inside (decide(): `pending`)
    else if (t - approach.moveT > A.restMs && r < RING.inner + A.restNearCm) approach.paused = true;
    approach.minR = Math.min(approach.minR, r);
  }
  /** Item 31 curl, item 36 palm fingers, item 37 edge fingers. @param {number} dt */
  function fingerExtras(dt) {
    const bones = G.rig.bones;
    curl += ((mouseDown && phase === 'hand' ? G2.curl.downCurl : 0) - curl) * Math.min(1, dt / G2.curl.ms);
    /** @type {number[]} */ let idx = indexCurl(curl);
    /** @type {number[]} */ let oth = [0, 0, 0];
    if (edgeK > 0.001) {
      const e = edgeCurl(outSide, palm);
      idx = idx.map((v, j) => v + e.index[j] * edgeK); oth = e.others.map(v => v * edgeK);
    }
    // item 36: palm up, the fingers rest loosely curled
    const pk = easeInOut(palmK);
    for (let j = 0; j < 3; j++) {
      // WP-04: palm up, the fingers curl loosely toward the palm (they used to straighten)
      const PC = G2.palm.curlDeg;
      bones[`index${j + 1}`].quaternion.multiply(qa.setFromAxisAngle(Y, (idx[j] + PC.index[j] * pk) * D));
      for (const f of ['middle', 'ring', 'little']) bones[`${f}${j + 1}`].quaternion.multiply(qa.setFromAxisAngle(Y, (oth[j] + PC.others[j] * pk) * D));
      if (pk > 0 && bones[`thumb${j + 1}`]) bones[`thumb${j + 1}`].quaternion.multiply(qa.setFromAxisAngle(Y, PC.thumb[j] * pk * D));
    }
  }

  /** Blend the pose weights per bone by slerp; stretch ripples index → little; idle micro-curl. @param {number} t @param {number} dt */
  function applyPose(t, dt) {
    const names = Object.keys(weights).filter(n => weights[n] > 0);
    let total = 0;
    /** @type {Record<string, THREE.Quaternion>} */
    const acc = {};
    for (const n of names) {
      const w = weights[n];
      total += w;
      const k = w / total;
      for (const b of boneNames) (acc[b] ??= PQ[n][b].clone()).slerp(PQ[n][b], acc[b] === PQ[n][b] ? 1 : k);
    }
    if (!total) return;
    // stretch overlay, staggered per finger
    const fingers = ['index', 'middle', 'ring', 'little'];
    for (const b of boneNames) {
      const f = fingers.findIndex(n => b.startsWith(n));
      const delay = f >= 0 ? f * MG.stretchFingerStaggerMs : 0;
      const e = stretchEnvelope(t - stretchT0 - delay);
      if (e > 0) acc[b].slerp(PQ.stretch[b], e);
    }
    const bones = G.rig.bones;
    for (const b of boneNames) bones[b].quaternion.copy(acc[b]);
    // idle micro-curl and secondary finger motion (trailing when moving fast)
    // the owner, WP-18 item 5: while the spark is out the fingers don't trail the mouse
    const v = resting ? 0 : ctx.input.state.speed;
    fingers.forEach((n, i) => {
      fingerLag[i].target = Math.min(MG.fingerTrailMaxDeg, v * MG.fingerTrailDegPerSpeed);
      fingerLag[i].step(dt);
      const micro = MG.idleCurlDeg * Math.sin(2 * Math.PI * MG.idleCurlHz * t / 1000 + i * 1.3);
      const add = (micro + fingerLag[i].value) * D;
      for (const j of [1, 2, 3]) bones[`${n}${j}`].quaternion.multiply(qa.setFromAxisAngle(Y, Math.max(-0.02, add) * (j === 1 ? 0.6 : 1)));
    });
  }
  /** 0 → 1 → 0 over stretchMs. @param {number} dt */
  function stretchEnvelope(dt) {
    if (dt <= 0 || dt >= MG.stretchMs) return 0;
    const k = dt / MG.stretchMs;
    return k < 0.3 ? easeInOut(k / 0.3) : k > 0.7 ? easeInOut((1 - k) / 0.3) : 1;
  }
  /** Wrist values of the blended pose (pitch, yaw, roll; stretch included). */
  function blendedWrist() {
    let pitch = 0, yaw = 0, roll = 0, total = 0;
    for (const [n, w] of Object.entries(weights)) {
      if (!w) continue;
      total += w;
      pitch += POSES[n].wrist.pitch * w; yaw += POSES[n].wrist.yaw * w; roll += POSES[n].wrist.roll * w;
    }
    if (total) { pitch /= total; yaw /= total; roll /= total; }
    const e = stretchEnvelope(now() - stretchT0);
    pitch += (POSES.stretch.wrist.pitch - pitch) * e; roll += (POSES.stretch.wrist.roll - roll) * e;
    return { pitch, yaw, roll };
  }
  /** Nearest knob to the hand target (on the board's top), and whether the target is over it. @param {THREE.Vector3} at */
  function nearestKnob(at) {
    const s = ctx.input.state;
    if (!s.inside) return { d: Infinity, over: false, i: -1 };
    // on the plane through the knob centres (the plane the board reads drags on)
    onPlane(s.clientX, s.clientY, ctx.board.knobWorld(0).z, tmp);
    let best = Infinity, bi = -1, over = false;
    const n = ctx.board.rows?.length ?? 0;
    // the owner, WP-17 item 18: the fingers curl over the whole bar (body and knob), not just the knob
    let overBar = false;
    for (let i = 0; i < n; i++) {
      const k = ctx.board.knobWorld(i);
      const dx = Math.max(0, Math.abs(tmp.x - k.x) - B.knob.length / 2), dy = Math.max(0, Math.abs(tmp.y - k.y) - B.knob.drawnHeight / 2);
      const d = Math.hypot(dx, dy);
      if (d < best) { best = d; bi = i; }
      const bx0 = k.x - B.knob.length / 2 - B.bar.length, bx1 = k.x + B.knob.length / 2;
      if (tmp.x >= bx0 && tmp.x <= bx1 && Math.abs(tmp.y - k.y) <= B.groove.height / 2) { overBar = true; if (d > 0.1) { best = Math.min(best, 0.1); bi = i; } }
    }
    // WP-17 item 17: the row-height thumb curls the fingers too
    const rh = ctx.board.rowHeight?.knobWorld?.();
    if (rh && Math.abs(tmp.x - rh.x) <= B.rowSlider.w / 2 + 0.2 && Math.abs(tmp.y - rh.y) <= B.rowSlider.knobH / 2 + 0.2) { overBar = true; best = Math.min(best, 0.1); }
    over = best <= 0.1 || overBar;
    void at;
    return { d: best, over, i: bi };
  }
  /**
   * Lane A4: pull a point back inside the zone (signed distance ≥ 0) along the distance field's
   * gradient. Returns true when it moved. @param {THREE.Vector3} v
   */
  function clampToZone(v) {
    let moved = false;
    for (let k = 0; k < 6; k++) {
      const d = inside(v.x, v.y);
      if (d >= 0) break;
      const e = 0.05;
      const gx = inside(v.x + e, v.y) - inside(v.x - e, v.y), gy = inside(v.x, v.y + e) - inside(v.x, v.y - e);
      const gl = Math.hypot(gx, gy) || 1;
      const step = -d + 0.005;
      v.x += gx / gl * step; v.y += gy / gl * step;
      moved = true;
    }
    return moved;
  }
  /** Screen px per cm near a world point. @param {THREE.Vector3} p */
  function pxPerCm(p) {
    const a = ctx.project(p.x, p.y, p.z), b = ctx.project(p.x + 1, p.y, p.z);
    return Math.max(1e-3, Math.hypot(b.x - a.x, b.y - a.y));
  }

  // ── Debug and test API ──────────────────────────────────────────────────────────────────
  const api = {
    get mode() { return mode; },
    state: () => {
      const a = new THREE.Vector3(), b = new THREE.Vector3();
      helpers.pointerTip.getWorldPosition(a); helpers.pinchPoint.getWorldPosition(b);
      return {
        mode, phase, pose: poseName, weights: Object.fromEntries(Object.entries(weights).map(([k, v]) => [k, +v.toFixed(3)])),
        cap: +cap.toFixed(3), flight: +flight.toFixed(3), leaving, held, holdBlend: +holdBlend.toFixed(3),
        tip: a.toArray().map(x => +x.toFixed(3)), pinch: b.toArray().map(x => +x.toFixed(3)),
        target: [sx.target, sy.target, sz.target].map(x => +x.toFixed(3)),
        lag: +tip.distanceTo(new THREE.Vector3(sx.target, sy.target, sz.target)).toFixed(3), maxLag: +maxLag.toFixed(3), catching,
        knob: { d: +knobInfo.d.toFixed(2), over: knobInfo.over, i: knobInfo.i },
        spark: spark.read(), touch, showPointer, nextStretchIn: Math.round(nextStretch - now()), resting, stretching: now() - stretchT0 < MG.stretchMs,
        frozen: frozen ? frozen.toArray().map(x => +x.toFixed(3)) : null, returning, turns, metAgoMs: Math.round(now() - metAt), watchDeg: +lean.watch.value.toFixed(2),
        reticle: { alpha: +reticleAlpha.toFixed(3), x: Math.round(reticleAt.x), y: Math.round(reticleAt.y), on: reticleOn },
      };
    },
    resetMaxLag() { maxLag = 0; },
    /**
     * WP-02 lane G: hand the controller the table (dist, section, you, door, release), the arm and
     * the release animations. @param {{table?: any, arm?: any, rel?: any}} o
     */
    configure(o) { if (o.table) table = o.table; if (o.arm) arm = o.arm; if (o.rel) rel = o.rel; if (o.pose) poseHint = o.pose; },
    /** WP-02 wave 2b: where the pointer is on the table (view cm), or null before the first move */
    ground: () => (ground.z ? { x: ground.x, y: ground.y } : null),
    get mouseDown() { return mouseDown; },
    get poseName() { return poseName; },
    /** WP-02: lend the pointer to the spark (the inkwell): the hand freezes, the spark is the pointer. @param {boolean} on */
    lend(on) { lent = !!on; },
    get lent() { return lent; },
    get phase() { return phase; },
    /** item 36 @param {boolean} [on] */
    setPalm(on) { palm = on === undefined ? !palm : !!on; emit('gauntlet:palm', { on: palm }); return palm; },
    get palm() { return palm; },
    /** WP-05 item 101: the feather is the cursor (true) or not; the spark stays in the hand @param {boolean} on */
    quill(on) { quillOn = !!on; if (quillOn && lent) lent = false; return quillOn; },
    /** WP-05 pass 2: 0 shown … 1 parked and faded out (chalice mode) */
    get veilK() { return veilK; },
    get veiled() { return veil; },
    /** WP-06 item 3: gliding back from the door after chalice mode */
    get gliding() { return glide; },
    get quillOn() { return quillOn; },
    /** WP-05 item 99: the hand is on its arm */
    get attached() { return attached; },
    /** WP-05 item 102 */
    get onBank() { return onBank; },
    /** What goes out with your cursor (contract): curl, palm, phase, u, v. */
    // (lane C's wire names the screen position su / sv: `v` is the protocol version's key)
    extras: () => ({ curl: +curl.toFixed(3), palm, phase, su: +uNow.toFixed(4), sv: +vNow.toFixed(4), pose: WIRE_POSE[poseName] ?? 'hover' }),
    /** tests: the wrist's current extra yaw / pitch (deg), the door and edge pointing strengths */
    wrist: () => ({ attached, onBank, quillOn, outWhy, lent, yaw: +wr.yaw.toFixed(2), pitch: +wr.pitch.toFixed(2), tyaw: +wr.tyaw.toFixed(2), tpitch: +wr.tpitch.toFixed(2), card: wr.card, pointK: +pointK.toFixed(3), edgeK: +edgeK.toFixed(3), palmK: +palmK.toFixed(3), curl: +curl.toFixed(3), outSide, releaseKind, sparkAtMs, doorArmed, chaliceOn }),
    /** WP-06 item 1: where the hand rests while the pointer is away (view cm, on the mat) @param {{x: number, y: number}} p */
    setRest(p) {
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
      const wx = rest.x, wy = rest.y;
      rest.set(p.x, p.y, boardTop + MG.hoverHeight);
      // the hand waits at the rest from the start (frozen there before the pointer ever came in): move it too
      if (frozen && Math.hypot(frozen.x - wx, frozen.y - wy) < 1) frozen.set(rest.x, rest.y, frozen.z);
    },
    get restAt() { return { x: rest.x, y: rest.y }; },
    /** WP-03 I-2: bring the spark back to the hand (your turn started while it was in): if the chalice
     * has it, lane P walks it out (and says `pot:chalice {on: false}`); else straight back here. @param {string} why */
    recall(why) { if ((phase === 'door' || phase === 'inside') && !chaliceOn) { backFromDoor(why); return true; } return false; },
    /** WP-03 I-2: the last time the pointer crossed your ring: entered, or why not */
    get lastEntry() { return lastEntry; },
    /** WP-04: the approach now (null when none) and why the last one ended */
    get approach() { return approach ? { ...approach, ended: '' } : { ended: approachEnd }; },
    /** tests: simulate lane P's chalice @param {boolean} on */
    chalice(on) { emit('pot:chalice', { seat: table?.you?.() ?? 0, on }); },
    switches,
    /** Screen px of the drawn fingertip. */
    tipScreen() { const a = new THREE.Vector3(); helpers.pointerTip.getWorldPosition(a); return ctx.project(a.x, a.y, a.z); },
    spark,
    dispose: off,
  };
  /** @type {any} */ (vc).cursor = api;
  setCursorMode(mode);
  void motion; void Q;
  return api;
}

/**
 * the owner, WP-16 item 17: the twirl. At flight f (0…1) the spark is at socket + (pointer − socket) × g
 * + (ox, oy) × the loop radius. The angle runs `turns` full turns over the first 62 % while the
 * loops' centre stays put (g = 0 until half way), then it darts to the pointer as the loops close.
 * @param {number} f @param {number} turns @param {number} dir  direction socket → pointer (radians)
 */
export function twirlPath(f, turns, dir) {
  const sm = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const g = sm(0.5, 1, f);
  const k = Math.min(1, f / 0.62), ang = 2 * Math.PI * turns * sm(0, 1, k);
  const r = Math.sin(Math.PI * Math.min(1, f / 0.96)) ** 0.5;
  // the loops lie ahead of the socket, toward the pointer, and start at the socket itself
  return { g, ang, r, ox: r * (Math.cos(dir) + Math.cos(dir + Math.PI + ang)), oy: r * (Math.sin(dir) + Math.sin(dir + Math.PI + ang)) };
}

const clamp = (/** @type {number} */ v, /** @type {number} */ m) => Math.max(-m, Math.min(m, v));
const clamp01 = (/** @type {number} */ v) => Math.max(0, Math.min(1, v));
const wrapDeg = (/** @type {number} */ a) => ((a + 540) % 360) - 180;
const easeInOut = (/** @type {number} */ x) => x * x * (3 - 2 * x);
