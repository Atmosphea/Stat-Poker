// @ts-check
/**
 * WP-05 lane G (the owner’s flow rewrite, items 99, 100, 102). Pure: no three.js, no DOM (unit-tested).
 *
 * Item 99: while your pointer is inside your own stellated section (including the bank mat on its
 * left) your shoulder is FIXED at one point off the bottom of the screen and the arm reaches
 * everywhere from there. When the pointer leaves your section the gauntlet hand DETACHES: the arm
 * stays in your section (its end on your section's edge, nearest the hand, a clean cuff on it), the
 * hand goes on alone; coming back, it re-attaches. Remote players' arms do exactly the same.
 *
 * Frames: view cm (your seat at the bottom, x right, y up the screen) for the region tests; the arm's
 * lengths are measured in a seat frame (that seat at the bottom), the same for every seat.
 *
 * The bank mat (lane C, `shared/layout.js bankOf`) is used when it exists; until then a stand-in
 * semicircle on the left edge of the seat's mat (`bankStandIn`).
 */
import * as LAYOUT from '../../shared/layout.js';
import { TABLE, RING } from '../../shared/config.js';

const TAU = Math.PI * 2;
/** @param {number} a */
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * The stand-in bank mat: a semicircle whose flat side lies along the LEFT edge of the seat's mat
 * (the star's edge from the seat's point to its left valley), bulging outward. View frame.
 * @param {number} n @param {number} seat @param {number} [you]
 * @returns {{centre: {x: number, y: number}, radius: number, a0: number, a1: number}}
 */
export function bankStandIn(n, seat, you = 0) {
  const a = LAYOUT.seatAngle(n, seat, you);
  const P = LAYOUT.toTable(a, TABLE.pointR, 0);
  const v = a - Math.PI / n; // the left valley (the player's left, facing the Pot)
  const V = { x: Math.cos(v) * TABLE.valleyR, y: Math.sin(v) * TABLE.valleyR };
  const f = 0.42, c = { x: P.x + (V.x - P.x) * f, y: P.y + (V.y - P.y) * f };
  const len = Math.hypot(V.x - P.x, V.y - P.y);
  // outward normal of that edge (away from the seat's axis)
  let nx = -(V.y - P.y), ny = V.x - P.x;
  const ax = Math.cos(a), ay = Math.sin(a);
  if (nx * -ay + ny * ax > 0) { nx = -nx; ny = -ny; } // the left side is −(right): right = (−sin a, cos a)
  const out = Math.atan2(ny, nx);
  return { centre: c, radius: Math.min(20, len * 0.3), a0: out - Math.PI / 2, a1: out + Math.PI / 2 };
}

/**
 * The seat's bank mat: lane C's `bankOf` (any of its likely signatures) or the stand-in.
 * @param {number} n @param {number} seat @param {number} [you]
 */
export function bankOf(n, seat, you = 0) {
  const f = /** @type {any} */ (LAYOUT).bankOf;
  if (typeof f === 'function') {
    try {
      const b = f.length >= 2 ? f(n, seat, you) : f(seat);
      const c = b?.centre ?? b?.center;
      if (c && Number.isFinite(c.x) && Number.isFinite(b.radius)) return { centre: { x: c.x, y: c.y }, radius: b.radius, a0: b.a0 ?? 0, a1: b.a1 ?? TAU, real: true };
    } catch { /* fall back */ }
  }
  return { ...bankStandIn(n, seat, you), real: false };
}

/**
 * How deep a point is inside a half-disc (+ inside, − outside: distance to it). The half-disc is the
 * part of the disc between angles a0 and a1 (a semicircle: a1 − a0 = π).
 * @param {{centre: {x: number, y: number}, radius: number, a0: number, a1: number}} b @param {number} x @param {number} y
 */
export function bankDepth(b, x, y) {
  const dx = x - b.centre.x, dy = y - b.centre.y, r = Math.hypot(dx, dy);
  const mid = (b.a0 + b.a1) / 2, half = Math.abs(b.a1 - b.a0) / 2;
  const nx = Math.cos(mid), ny = Math.sin(mid);
  if (half >= Math.PI - 1e-6) return b.radius - r;
  // the flat side: along the line through the centre, normal (nx, ny) into the half-disc
  const side = dx * nx + dy * ny;
  const inside = Math.min(b.radius - r, side);
  if (inside >= 0) return inside;
  // outside: distance to the half-disc (clamp onto it)
  let px = dx, py = dy;
  if (side < 0) { px -= nx * side; py -= ny * side; }
  const pr = Math.hypot(px, py);
  if (pr > b.radius) { px *= b.radius / pr; py *= b.radius / pr; }
  return -Math.hypot(dx - px, dy - py);
}

/**
 * How deep a point is inside the seat's section by angle (the slice between its two divider rays from
 * the centre): + inside (distance to the nearer ray), − outside (distance to the slice).
 * @param {number} seatA the seat's axis angle (view frame) @param {number} n @param {number} x @param {number} y
 */
export function sliceDepth(seatA, n, x, y) {
  const half = Math.PI / n, r = Math.hypot(x, y);
  if (r < 1e-6) return 0;
  const d = Math.abs(wrap(Math.atan2(y, x) - seatA));
  if (d <= half) return r * Math.sin(Math.min(half - d, Math.PI / 2));
  const over = d - half;
  return -(over < Math.PI / 2 ? r * Math.sin(over) : r);
}

/**
 * Your section for item 99: the slice by angle, plus the bank mat (+ inside, cm).
 * @param {number} n @param {number} seat @param {number} you @param {number} x @param {number} y @param {ReturnType<typeof bankOf>} [bank]
 */
export function regionDepth(n, seat, you, x, y, bank = bankOf(n, seat, you)) {
  return Math.max(sliceDepth(LAYOUT.seatAngle(n, seat, you), n, x, y), bankDepth(bank, x, y));
}

/**
 * The nearest point of the region to (x, y) (itself when inside). View frame.
 * @param {number} n @param {number} seat @param {number} you @param {number} x @param {number} y @param {ReturnType<typeof bankOf>} [bank]
 */
export function nearestInRegion(n, seat, you, x, y, bank = bankOf(n, seat, you)) {
  const a = LAYOUT.seatAngle(n, seat, you);
  if (sliceDepth(a, n, x, y) >= 0 || bankDepth(bank, x, y) >= 0) return { x, y };
  /** @type {{x: number, y: number}[]} */ const c = [];
  for (const s of [-1, 1]) {
    const b = a + s * Math.PI / n, ux = Math.cos(b), uy = Math.sin(b), t = Math.max(0, x * ux + y * uy);
    c.push({ x: ux * t, y: uy * t });
  }
  // onto the half-disc
  {
    const dx = x - bank.centre.x, dy = y - bank.centre.y, mid = (bank.a0 + bank.a1) / 2, nx = Math.cos(mid), ny = Math.sin(mid);
    let px = dx, py = dy;
    const side = px * nx + py * ny;
    if (side < 0) { px -= nx * side; py -= ny * side; }
    const pr = Math.hypot(px, py);
    if (pr > bank.radius) { px *= bank.radius / pr; py *= bank.radius / pr; }
    c.push({ x: bank.centre.x + px, y: bank.centre.y + py });
  }
  let best = c[0], bd = Infinity;
  for (const p of c) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = p; } }
  return best;
}

/**
 * WP-06 item 2 (check 3 #99: "reaching to the far seat stretches the whole arm through the chalice"): where the arm stops
 * when the hand goes on alone. Walking from `A` (the shoulder's point on the table: inside your section) toward the hand
 * at `B`, the arm ends where that line LEAVES your section: your slice outside the carved ring (r ≥ `rMin`), or your
 * bank mat. Every direction ends at your section's own edge: the divider toward a neighbour, the ring's edge toward the
 * chalice and the seats across it (never inside it, never through it). View frame. When `A` is not in the section
 * (never, with the fixed shoulder) the nearest point to `B` is used.
 * @param {number} n @param {number} seat @param {number} you @param {number} ax @param {number} ay @param {number} bx @param {number} by
 * @param {ReturnType<typeof bankOf>} bank @param {number} rMin
 */
export function edgeExit(n, seat, you, ax, ay, bx, by, bank, rMin) {
  const sa = LAYOUT.seatAngle(n, seat, you);
  const inside = (/** @type {number} */ x, /** @type {number} */ y) => (sliceDepth(sa, n, x, y) >= 0 && Math.hypot(x, y) >= rMin) || bankDepth(bank, x, y) >= 0;
  if (!inside(ax, ay)) { const p = nearestInRegion(n, seat, you, bx, by, bank); return { x: p.x, y: p.y, out: true }; }
  const L = Math.hypot(bx - ax, by - ay);
  if (L < 1e-6) return { x: bx, y: by, out: false };
  const steps = Math.max(2, Math.ceil(L / 1.5));
  let lo = 0, hi = -1;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (inside(ax + (bx - ax) * t, ay + (by - ay) * t)) lo = t; else { hi = t; break; }
  }
  if (hi < 0) return { x: bx, y: by, out: false };
  for (let k = 0; k < 12; k++) { const m = (lo + hi) / 2; if (inside(ax + (bx - ax) * m, ay + (by - ay) * m)) lo = m; else hi = m; }
  return { x: ax + (bx - ax) * lo, y: ay + (by - ay) * lo, out: true };
}

/**
 * Attached or not, with hysteresis: leaves when the pointer is `pad` cm outside, comes back when
 * `pad` cm inside. @param {boolean} was @param {number} depth @param {number} pad
 */
export const attachedNow = (was, depth, pad) => (was ? depth > -pad : depth > pad);

/**
 * Item 99: the arm's two lengths so that a shoulder fixed at `S` (seat frame, seat at the bottom)
 * reaches every point of the section a wrist can be at: the table inside the section (and the bank
 * mat) and the lifted hand over the chalice, less the hand's length. Split upper : fore by `split`.
 * @param {number} n @param {{x: number, y: number, z: number}} S
 * @param {{handBack: number, margin: number, min: number, max: number, split: number, overPotZ: number, liftFromR: number}} o
 */
export function reachFor(n, S, o) {
  const bank = bankOf(n, 0, 0), star = LAYOUT.starOutline(n, 0), a = LAYOUT.seatAngle(n, 0, 0);
  let far = 0;
  for (let r = RING.inner - 4; r <= TABLE.pointR; r += 2) {
    for (let k = -20; k <= 20; k++) {
      const b = a + (k / 20) * Math.PI / n, x = Math.cos(b) * r, y = Math.sin(b) * r;
      if (LAYOUT.signedDistance(star, x, y) < -2) continue;
      const z = r < o.liftFromR ? o.overPotZ : 6;
      far = Math.max(far, Math.hypot(x - S.x, y - S.y, z - S.z));
    }
  }
  for (let k = 0; k < 24; k++) {
    const t = bank.a0 + (bank.a1 - bank.a0) * (k / 23);
    const x = bank.centre.x + Math.cos(t) * bank.radius, y = bank.centre.y + Math.sin(t) * bank.radius;
    far = Math.max(far, Math.hypot(x - S.x, y - S.y, 6 - S.z));
  }
  const total = Math.max(o.min, Math.min(o.max, far - o.handBack + o.margin));
  return { upper: +(total * o.split).toFixed(2), fore: +(total * (1 - o.split)).toFixed(2), far: +far.toFixed(2) };
}
