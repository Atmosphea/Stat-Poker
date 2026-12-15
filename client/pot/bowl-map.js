// @ts-check
/**
 * Chalice mode's pointer remap (WP-05 item 103; lane P). Pure, unit tested (unit/wp05-p/bowl-map.test.mjs).
 *
 * the owner: "a function rescales your whole-screen mouse travel into slow, small movement inside the bowl, in
 * proportion to the bowl's size, and keeps it inside the 3D model."
 *
 * The point lives in the bowl's opening as a unit disc: (0, 0) the centre, radius 1 the inner rim.
 * x = toward screen right, y = away from you (screen up); so the NEAR rim (your side, toward your door)
 * is y = −1. Screen deltas are integrated, never absolute: the point does not care where the real
 * pointer is on the screen, so nothing outside the bowl ever has to be drawn.
 *
 *   gain   one screen (its smaller side, px) of travel moves the point `gain` bowl radii: slow and small,
 *          proportional to bowl radius ÷ screen size (the caller turns the disc into cm with the bowl's
 *          own radius, so a bigger bowl means proportionally bigger travel in cm).
 *   soft   a soft wall: past `soft` of the radius the outward part of each step is taken away more and
 *          more (it all but stops at the rim); the inward part is never resisted, so you never stick.
 *          What the wall takes away comes back as `press`: how hard you are pushing into the rim.
 */

/**
 * Integrate one screen-mouse delta into the bowl point.
 * @param {{x: number, y: number}} p   the point now (unit disc)
 * @param {number} dx  screen px (right +)
 * @param {number} dy  screen px (down +)
 * @param {{gain?: number, soft?: number, screenPx?: number}} [o]
 * @returns {{x: number, y: number, r: number, press: number}}
 */
export function mapToBowl(p, dx, dy, o = {}) {
  const gain = o.gain ?? 1.1, soft = Math.min(0.98, Math.max(0, o.soft ?? 0.72));
  const px = Math.max(200, o.screenPx ?? 900);
  let ux = (Number(dx) || 0) * gain / px, uy = -(Number(dy) || 0) * gain / px;
  const x0 = Number.isFinite(p?.x) ? p.x : 0, y0 = Number.isFinite(p?.y) ? p.y : 0;
  const r0 = Math.hypot(x0, y0);
  let press = 0;
  if (r0 > 1e-6) {
    const nx = x0 / r0, ny = y0 / r0;
    const rad = ux * nx + uy * ny; // the outward part of the step
    if (rad > 0 && r0 > soft) {
      const f = Math.pow(Math.max(0, 1 - (r0 - soft) / (1 - soft)), 1.5);
      const lost = rad * (1 - f);
      press += lost;
      ux -= nx * lost; uy -= ny * lost;
    }
  }
  let x = x0 + ux, y = y0 + uy;
  const r = Math.hypot(x, y);
  if (r > 1) { press += r - 1; x /= r; y /= r; }
  return { x, y, r: Math.min(1, r), press };
}

/**
 * How much the point is at the NEAR rim (your side, toward your door): 0 … 1. Pure.
 * 1 = right at the rim, straight toward you; it falls off over ±`spanDeg` round that and inside `soft`.
 * @param {{x: number, y: number}} p @param {{soft?: number, spanDeg?: number}} [o]
 */
export function nearRim(p, o = {}) {
  const soft = o.soft ?? 0.72, span = (o.spanDeg ?? 50) * Math.PI / 180;
  const r = Math.hypot(p.x, p.y);
  if (r <= soft) return 0;
  const off = Math.abs(Math.atan2(p.x, -p.y)); // 0 = straight toward you
  if (off >= span) return 0;
  return Math.min(1, (r - soft) / (1 - soft)) * (1 - off / span);
}

/**
 * The exit pull: sustained pushing past the near rim. Pure step: grows with the push the wall absorbed while you
 * are at the near rim (at any speed); fades with time once you stop pushing or move off. Leave when it reaches 1.
 * @param {number} pull  0 … 1 now
 * @param {number} press the wall's `press` from this step (disc units)
 * @param {number} near  nearRim() of the point after the step
 * @param {number} dtMs  since the last step
 * @param {{need?: number, decayMs?: number}} [o]  need: disc units of push to leave; decayMs: how fast it fades
 */
export function pullStep(pull, press, near, dtMs, o = {}) {
  const need = o.need ?? 0.45, decay = o.decayMs ?? 700;
  const pushing = near > 0.25 && press > 0;
  // while you keep pushing at the near rim nothing is lost, however slowly you push; stop (or move off) and it fades
  const kept = pushing ? pull : pull * Math.exp(-Math.max(0, dtMs) / decay);
  return Math.min(1, kept + (pushing ? press * near / need : 0));
}

/**
 * The unit-disc point → the pot frame (cm), given your view's right and away directions on the table
 * (unit vectors) and the liquid's radius and height.
 * @param {{x: number, y: number}} p @param {{x: number, y: number}} right @param {{x: number, y: number}} away
 * @param {{r: number, z: number}} liquid
 */
export function bowlToPot(p, right, away, liquid) {
  const R = liquid.r * 0.86;
  return { x: (p.x * right.x + p.y * away.x) * R, y: (p.x * right.y + p.y * away.y) * R, z: liquid.z };
}

/**
 * WP-08 item 114: where the pointer is in the screen region round the chalice, 0 at its centre, 1 on its edge. Pure.
 * @param {number} x @param {number} y px @param {{cx: number, cy: number, rx: number, ry: number}} R
 */
export function regionR(x, y, R) {
  return Math.hypot((x - R.cx) / Math.max(1, R.rx), (y - R.cy) / Math.max(1, R.ry));
}
/** Outside the region (past its edge). Pure. @param {number} x @param {number} y @param {{cx: number, cy: number, rx: number, ry: number}} R */
export const outside = (x, y, R) => regionR(x, y, R) > 1;

/**
 * WP-08 item 114 (no pointer capture): the real pointer's ABSOLUTE screen position inside the region → the bowl point
 * (unit disc; x right, y away = screen up). The inner `share` of the region covers the whole bowl; beyond it the
 * point stays on the rim (pointing the way you went) until the pointer leaves the region. Pure.
 * @param {number} x @param {number} y px
 * @param {{cx: number, cy: number, rx: number, ry: number}} R
 * @param {number} [share]
 * @returns {{x: number, y: number}}
 */
export function regionToBowl(x, y, R, share = 0.78) {
  const s = Math.max(0.1, Math.min(1, share));
  let bx = (x - R.cx) / (Math.max(1, R.rx) * s), by = -(y - R.cy) / (Math.max(1, R.ry) * s);
  const r = Math.hypot(bx, by);
  if (r > 1) { bx /= r; by /= r; }
  return { x: bx, y: by };
}
