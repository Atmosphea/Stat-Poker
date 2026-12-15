// @ts-check
/**
 * Physical reactions (checker stage 3, item 24; table.md: "everything on the table is physical").
 * Lane A4.
 *
 * Towers wobble, the all-in token rocks, the digit wheels rattle (and spin round on a press), the
 * Pot's doors swing on their hinges, the signs swing and the Pot answers: its bowl rocks on the
 * stem and its ribbons brighten. Three things touch them:
 *
 *   hover   the pointer's ray passes over a piece (a small nudge, once as it arrives)
 *   press   a pointer press on the hovered piece (a firm kick)
 *   hit     a hand's fingertip (yours, or another seat's remote hand) enters a piece fast enough;
 *           the kick grows with its speed and goes the way the hand was moving
 *
 * (Thrown coins hitting pieces are B2's: they call `react.hit(point, velocity)` the same way.)
 *
 * Each piece is a damped spring (x'' = −ω²x − 2ζωx', a kick adds to x'); the springs write offsets
 * into the pieces (coins-mesh `tilt`, pedestal `react`, pot `react`), never their state. The loop
 * keeps the render awake only while a spring moves. Every number is in config/a4.js `react`.
 */
import * as THREE from 'three';
import { layoutFor } from '../../shared/layout.js';
import { emit } from '../kit/bus.js';
import A4 from '../config/a4.js';

/** a damped spring, 1 or 2 components */
class Spring {
  /** @param {number} hz @param {number} zeta @param {number} dims */
  constructor(hz, zeta, dims) { this.w = 2 * Math.PI * hz; this.z = zeta; this.x = new Float64Array(dims); this.v = new Float64Array(dims); }
  /** @param {number} dt seconds @returns {boolean} still moving */
  step(dt) {
    let e = 0;
    const h = Math.min(dt, 0.05), w = this.w, z = this.z;
    for (let i = 0; i < this.x.length; i++) {
      // semi-implicit Euler (stable at these rates)
      this.v[i] += (-w * w * this.x[i] - 2 * z * w * this.v[i]) * h;
      this.x[i] += this.v[i] * h;
      e += Math.abs(this.x[i]) + Math.abs(this.v[i]) / w;
    }
    if (e < 1e-4) { this.x.fill(0); this.v.fill(0); return false; }
    return true;
  }
  /** @param {...number} dv */
  kick(...dv) { for (let i = 0; i < this.v.length; i++) this.v[i] += dv[i] ?? 0; }
}

/**
 * @param {{ stage: any, table: any, pot: any, others?: {state(): {seat: number, visible: boolean, tip: number[]}[]}, anim: import('../fx/animator.js').Animator, reduced?: boolean }} host
 */
export function createReactions(host) {
  const R = A4.react;
  const { stage, table, pot } = host;
  const scale = host.reduced ? R.reducedScale : 1;
  const towers = table.pieces.towers, ped = table.pieces.pedestals;
  const camera = stage.three?.camera, dom = stage.three?.renderer?.domElement ?? null;

  /** @type {Map<string, Spring>} */ const springs = new Map();
  /** @param {string} key @param {{hz: number, zeta: number}} c @param {number} dims */
  const spring = (key, c, dims) => { let s = springs.get(key); if (!s) { s = new Spring(c.hz, c.zeta, dims); springs.set(key, s); } return s; };

  /**
   * The touchable pieces this frame (table cm): a centre, a reach radius, a top height, and what a
   * touch does. Rebuilt lazily when the seat count or towers change.
   * @typedef {{key: string, kind: string, seat: number, c: THREE.Vector3, r: number, top: number, touch: (how: 'hover'|'press'|'hit', k: number, dx: number, dy: number) => void}} Target
   */
  /** @type {Target[]} */ let targets = [];
  let builtFor = '';
  function targetsNow() {
    const L = stage.layout(), sig = L.n + ':' + L.you + ':' + JSON.stringify(Array.from({ length: L.n }, (_, i) => towers.get(i).length)) + ':' + (pot.react.signsAt().length);
    if (sig === builtFor) return targets;
    builtFor = sig;
    const lay = layoutFor(L.n, L.you);
    /** @type {Target[]} */ const out = [];
    for (let seat = 0; seat < L.n; seat++) {
      // towers
      towers.get(seat).forEach((/** @type {any} */ t, /** @type {number} */ ti) => {
        const h = (A4.coins.thick[/** @type {'G'|'S'|'K'} */ (t.kind)] + 0.036) * t.count;
        out.push({ key: `tower:${seat}:${ti}`, kind: 'tower', seat, c: new THREE.Vector3(t.x, t.y, h / 2), r: R.towerR, top: h, touch: (how, k, dx, dy) => {
          const a = R.tower.kick[how] * k * scale;
          spring(`tower:${seat}:${ti}`, R.tower, 2).kick(dx * a, dy * a);
        } });
      });
      const rect = lay.seats[seat]?.pedestal;
      if (!rect) continue;
      // into the seat's frame (pedestal.js seatBasis: X right = (−sin, cos), Y toward the Pot = (−cos, −sin))
      const cs = Math.cos(rect.angle), sn = Math.sin(rect.angle);
      const toSeat = (/** @type {number} */ dx, /** @type {number} */ dy) => [-sn * dx + cs * dy, -cs * dx - sn * dy];
      const tok = ped.tokenAt(seat);
      if (tok && ped.get(seat).token) out.push({ key: `token:${seat}`, kind: 'token', seat, c: tok, r: R.tokenR, top: tok.z + 0.4, touch: (how, k, dx, dy) => {
        const [sx, sy] = toSeat(dx, dy), a = R.token.kick[how] * k * scale;
        spring(`token:${seat}`, R.token, 2).kick(sx * a, sy * a);
      } });
      const plate = ped.plateAt(seat);
      if (plate) out.push({ key: `wheels:${seat}`, kind: 'wheels', seat, c: plate, r: R.plateR, top: plate.z + 0.8, touch: (how, k) => {
        // each wheel a little later and the other way than its neighbour: a rattle; a press spins them round
        for (let w = 0; w < A4.pedestal.wheels; w++) {
          // a press: each wheel winds back a full turn and rolls forward onto its digit (critically damped, no rattle)
          if (how === 'press') spring(`wheelspin:${seat}:${w}`, R.wheelSpin, 1).x[0] -= R.wheel.pressTurns * 2 * Math.PI * (1 + w * 0.15) * scale;
          else spring(`wheel:${seat}:${w}`, R.wheel, 1).kick(R.wheel.kick[how] * k * scale * (w % 2 ? -1 : 1) * (1 - w * 0.08));
        }
      } });
      // the Pot's door for this seat
      const door = pot.anchors.door(seat);
      if (door) out.push({ key: `door:${seat}`, kind: 'door', seat, c: door, r: R.doorR, top: door.z + 3, touch: (how, k) => {
        spring(`door:${seat}`, R.door, 1).kick(R.door.kick[how] * k * scale);
      } });
    }
    // the Pot: the bowl rocks on its stem and the ribbons brighten
    out.push({ key: 'pot', kind: 'pot', seat: -1, c: new THREE.Vector3(0, 0, R.potZ), r: R.potR, top: R.potTop, touch: (how, k, dx, dy) => {
      const a = R.pot.kick[how] * k * scale;
      spring('pot', R.pot, 2).kick(dx * a, dy * a);
      glowK = Math.max(glowK, R.pot.glow[how] * k);
      if (how !== 'hover') pot.react.sign(-1, R.sign.kick.hover * k * scale);
    } });
    pot.react.signsAt().forEach((/** @type {THREE.Vector3} */ p, /** @type {number} */ i) => out.push({ key: `sign:${i}`, kind: 'sign', seat: -1, c: p, r: R.signR, top: p.z + 2, touch: (how, k) => {
      pot.react.sign(i, R.sign.kick[how] * k * scale * (i % 2 ? -1 : 1));
    } }));
    targets = out;
    return out;
  }

  // ── the pointer: hover and press ────────────────────────────────────────────────────────
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let pointerAt = /** @type {{x: number, y: number} | null} */ (null), pointerDirty = false, pressed = false;
  /** @type {Target | null} */ let hovered = null;
  const onMove = (/** @type {PointerEvent} */ e) => { pointerAt = { x: e.clientX, y: e.clientY }; pointerDirty = true; };
  const onDown = (/** @type {PointerEvent} */ e) => { if (e.button === 0) { pointerAt = { x: e.clientX, y: e.clientY }; pointerDirty = true; pressed = true; } };
  addEventListener('pointermove', onMove, { passive: true });
  addEventListener('pointerdown', onDown, { passive: true });

  const tmp = new THREE.Vector3();
  /** the piece under the pointer: nearest whose reach the ray passes through @returns {Target | null} */
  function pick() {
    if (!pointerAt || !camera || !dom) return null;
    const rc = dom.getBoundingClientRect();
    ndc.set((pointerAt.x - rc.left) / rc.width * 2 - 1, -((pointerAt.y - rc.top) / rc.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    let best = null, bestT = Infinity;
    for (const t of targetsNow()) {
      const along = tmp.copy(t.c).sub(ray.ray.origin).dot(ray.ray.direction);
      if (along <= 0) continue;
      if (ray.ray.distanceSqToPoint(t.c) > t.r * t.r) continue;
      const front = along - t.r;
      if (front < bestT) { bestT = front; best = t; }
    }
    return best;
  }
  /** the hover's push direction: away from the viewer, along the table @returns {[number, number]} */
  function awayDir() {
    if (!camera) return [0, 1];
    const d = ray.ray.direction, l = Math.hypot(d.x, d.y) || 1;
    return [d.x / l, d.y / l];
  }

  // ── hands: hits ─────────────────────────────────────────────────────────────────────────
  /** last tip and which targets each hand was inside @type {Map<string, {p: THREE.Vector3, inside: Set<string>, t: number}>} */
  const hands = new Map();
  const tipW = new THREE.Vector3();
  /** @param {string} id @param {THREE.Vector3} p @param {number} t */
  function handAt(id, p, t) {
    let h = hands.get(id);
    if (!h) { h = { p: p.clone(), inside: new Set(), t }; hands.set(id, h); return; }
    const dt = Math.max(1, t - h.t) / 1000;
    const vx = (p.x - h.p.x) / dt, vy = (p.y - h.p.y) / dt, vz = (p.z - h.p.z) / dt;
    const speed = Math.hypot(vx, vy, vz);
    const now = new Set();
    for (const tg of targetsNow()) {
      const dx = p.x - tg.c.x, dy = p.y - tg.c.y;
      if (dx * dx + dy * dy > tg.r * tg.r || p.z > tg.top + R.hitAboveCm) continue;
      now.add(tg.key);
      if (h.inside.has(tg.key) || speed < R.hitMinCmS) continue;
      const k = Math.min(1, speed / R.hitFullCmS), l = Math.hypot(vx, vy) || 1;
      tg.touch('hit', k, vx / l, vy / l);
      emit('table:react', { piece: tg.kind, seat: tg.seat, how: 'hit', k: +k.toFixed(2) });
    }
    h.inside = now; h.p.copy(p); h.t = t;
  }

  // ── the loop ────────────────────────────────────────────────────────────────────────────
  let glowK = 0, glowShown = 0;
  /** @type {[number, number, number, number][]} */ const tilts = [];
  host.anim.loop((dt, t) => {
    // pointer: hover arrives / press
    if (pointerDirty) {
      pointerDirty = false;
      const now = pick();
      if (now && now !== hovered) { const [dx, dy] = awayDir(); now.touch('hover', 1, dx, dy); emit('table:react', { piece: now.kind, seat: now.seat, how: 'hover', k: 1 }); }
      if (pressed && now) { const [dx, dy] = awayDir(); now.touch('press', 1, dx, dy); emit('table:react', { piece: now.kind, seat: now.seat, how: 'press', k: 1 }); }
      hovered = now; pressed = false;
      if (hovered?.kind === 'pot') glowK = Math.max(glowK, R.pot.glow.hover);
    }
    // hands: yours (gauntlet mode) and the other seats' remote hands
    if (stage.cursor?.mode === 'gauntlet' && stage.gauntlet?.helpers?.pointerTip) { stage.gauntlet.helpers.pointerTip.getWorldPosition(tipW); handAt('you', tipW, t); }
    else hands.delete('you');
    for (const o of host.others?.state() ?? []) {
      if (!o.visible) { hands.delete('seat' + o.seat); continue; }
      handAt('seat' + o.seat, tipW.set(o.tip[0], o.tip[1], o.tip[2]), t);
    }
    // springs → pieces
    const s = dt / 1000;
    let busy = false;
    tilts.length = 0;
    /** @type {Map<number, {rock?: [number, number], wheels?: number[]}>} */ const ped2 = new Map();
    for (const [key, sp] of springs) {
      const moving = sp.step(s);
      busy ||= moving;
      const [kind, a, b] = key.split(':'), seat = +a;
      if (kind === 'tower') tilts.push([seat, +b, sp.x[0], sp.x[1]]);
      else if (kind === 'token') { const e = ped2.get(seat) ?? {}; e.rock = [sp.x[0], sp.x[1]]; ped2.set(seat, e); }
      else if (kind === 'wheel' || kind === 'wheelspin') { const e = ped2.get(seat) ?? {}; (e.wheels ??= [0, 0, 0, 0, 0])[+b] += sp.x[0]; ped2.set(seat, e); }
      else if (kind === 'door') pot.react.door(seat, sp.x[0] * 180 / Math.PI);
      else if (kind === 'pot') pot.react.rock(sp.x[0], sp.x[1]);
      if (!moving) springs.delete(key);
    }
    if (tilts.length) towers.tilt(tilts);
    for (const [seat, e] of ped2) ped.react(seat, e);
    // the Pot's glow: eases toward the touch and fades
    const want = hovered?.kind === 'pot' ? Math.max(glowK, R.pot.glow.hover) : glowK;
    glowShown += (want - glowShown) * Math.min(1, s * 8);
    glowK = Math.max(0, glowK - s * R.pot.glowFadePerS);
    if (glowShown > 0.002 || want > 0) { pot.react.glow(glowShown); busy = true; }
    else if (glowShown !== 0) { glowShown = 0; pot.react.glow(0); }
    return busy;
  });

  return {
    /** A hit from anything (B2's thrown coins): table cm and cm/s. @param {{x: number, y: number, z: number}} p @param {{x: number, y: number, z?: number}} v */
    hit(p, v) {
      const speed = Math.hypot(v.x, v.y, v.z ?? 0), k = Math.min(1, speed / R.hitFullCmS), l = Math.hypot(v.x, v.y) || 1;
      let n = 0;
      for (const tg of targetsNow()) {
        const dx = p.x - tg.c.x, dy = p.y - tg.c.y;
        if (dx * dx + dy * dy > tg.r * tg.r || p.z > tg.top + R.hitAboveCm) continue;
        tg.touch('hit', k, v.x / l, v.y / l); n++;
        emit('table:react', { piece: tg.kind, seat: tg.seat, how: 'hit', k: +k.toFixed(2) });
      }
      return n;
    },
    /** Touch a piece by key (tests, debug): `tower:0:2`, `token:0`, `wheels:0`, `door:3`, `pot`, `sign:0`. @param {string} key @param {'hover'|'press'|'hit'} how @param {number} [k] */
    touch(key, how, k = 1) { const tg = targetsNow().find(x => x.key === key); if (!tg) return false; tg.touch(how, k, 0, 1); return true; },
    /** the hovered piece's key (tests) */
    get hovered() { return hovered?.key ?? null; },
    /** moving springs (tests) */
    get active() { return springs.size; },
    targets: () => targetsNow().map(t => ({ key: t.key, c: t.c.toArray().map(v => +v.toFixed(2)), r: t.r })),
    dispose() { removeEventListener('pointermove', onMove); removeEventListener('pointerdown', onDown); },
  };
}
