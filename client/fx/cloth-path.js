// @ts-check
/** The cloth's vertex path for the animated table-material change (WP-02 item 68; lane P). Pure. */

/** WP-03: the tossed bundle's size, cm across */
export const BALL_CM = 14;

export const smooth = (/** @type {number} */ k) => { const t = Math.max(0, Math.min(1, k)); return t * t * (3 - 2 * t); };

/**
 * Where one vertex is. Pure. `r` = its distance from the centre over the mat's reach (0…1).
 * @param {'pull'|'toss'} kind @param {{x: number, y: number, z: number}} p the vertex at rest
 * @param {number} r @param {number} k 0…1 through the phase @param {{x: number, y: number, z: number}} [from] the bundle (toss)
 * @returns {{x: number, y: number, z: number}}
 */
export function clothAt(kind, p, r, k, from = { x: 0, y: 0, z: 0 }) {
  if (kind === 'pull') {
    // the centre goes first, the points last; bunching lifts the cloth in a ripple
    const u = smooth((k * 1.5 - r * 0.5));
    const s = 1 - u;
    const ripple = Math.sin(u * Math.PI) * (1.2 + 2.2 * r) * (0.6 + 0.4 * Math.sin(r * 17 + k * 9));
    return { x: p.x * s, y: p.y * s, z: p.z + ripple - u * 1.5 };
  }
  // toss: the unfold front runs out from the centre; ahead of it the vertex is still in the bundle.
  // WP-03: the bundle is a crumpled ball of cloth (BALL_CM across), not a point: round 2 collapsed every
  // vertex onto one spot, so the tossed cloth had no area and could not be seen in flight.
  const u = smooth((k * 1.4 - r * 0.4));
  const flutter = Math.sin(u * Math.PI) * (2.5 + 3.5 * r) * (0.7 + 0.3 * Math.sin(r * 23 - k * 11));
  const a = Math.atan2(p.y, p.x), rr = Math.sqrt(Math.max(0, r)) * BALL_CM * 0.5;
  const crumple = 1 + 0.28 * Math.sin(a * 5 + r * 31) * Math.cos(r * 13);
  const bx = from.x + Math.cos(a) * rr * crumple, by = from.y + Math.sin(a) * rr * crumple;
  const bz = from.z + Math.sqrt(Math.max(0, 1 - r)) * BALL_CM * 0.42 * crumple;
  return { x: bx + (p.x - bx) * u, y: by + (p.y - by) * u, z: bz * (1 - u) + p.z * u + flutter };
}
