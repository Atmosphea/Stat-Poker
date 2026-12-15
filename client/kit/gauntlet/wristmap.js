// @ts-check
/**
 * WP-02 lane G: the hand's pure mappings (no three.js, unit-tested), shared by your hand
 * (controller.js) and everyone else's (client/table/others.js), so all hands move alike.
 */
import G from '../../config/r2g.js';

const smooth = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ x) => {
  if (a === b) return x < a ? 0 : 1;
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export { smooth };

/**
 * Items 34 and 80: the wrist from the pointer's screen position (u: 0 left → 1 right, v: 0 top →
 * 1 bottom). Yaw: left in the left 25 %, centred, right in the right 25 % (degrees, + = turned left,
 * counter-clockwise seen from above). Pitch: up in the top 50 %, flat from 20 % to 50 % up, down
 * from 10 % to 20 % up (degrees, + = fingers down). The bottom 10 % is the card's: `card` is true
 * and the caller keeps the last pose. Every band edge blends over `blend` (no steps).
 * @param {number} u @param {number} v @param {typeof G.wrist} [W]
 * @returns {{yaw: number, pitch: number, card: boolean}}
 */
export function wristFromUV(u, v, W = G.wrist) {
  const b = W.blend / 2;
  const left = smooth(W.yawZone + b, W.yawZone - b, u), right = smooth(1 - W.yawZone - b, 1 - W.yawZone + b, u);
  const up = 1 - v; // 0 at the bottom, 1 at the top
  const kUp = smooth(0.5 - b, 0.5 + b, up);
  // down between 10 % and 20 % up: on below 20 % (blended across it), and held at the card band's edge
  const kDown = smooth(0.2 + b, 0.2 - b, up);
  return { yaw: W.yawDeg * (left - right), pitch: W.pitchUpDeg * kUp + W.pitchDownDeg * kDown, card: up < W.cardBand };
}

/**
 * Items 40 and 41: how strongly the hand points at your door (0…1). Only in your own section;
 * from `minK` at the aim ring to 1 at the inner ring; none outside the aim ring.
 * @param {number} r distance from the centre @param {boolean} own in your own section
 * @param {{inner: number, aim: number}} ring @param {number} [minK]
 */
export function doorK(r, own, ring, minK = G.door.minK) {
  if (!own || r >= ring.aim) return 0;
  const k = Math.max(0, Math.min(1, (ring.aim - r) / Math.max(1e-6, ring.aim - ring.inner)));
  return minK + (1 - minK) * k;
}

/**
 * Item 37: the index (and, palm up on the left, every finger) as the spark leaves off an edge.
 * Extra curl per joint (degrees, + = toward the palm) for index and for the others.
 * @param {'left'|'right'} side @param {boolean} palm
 * @returns {{index: number[], others: number[]}}
 */
export function edgeCurl(side, palm) {
  const E = G.edge;
  if (!palm) return side === 'left' ? { index: E.curlLeftDeg, others: [0, 0, 0] } : { index: E.extendRightDeg, others: [0, 0, 0] };
  return side === 'left' ? { index: [E.palmLeftCurl[0] * 0.55, E.palmLeftCurl[1] * 0.5, E.palmLeftCurl[2] * 0.5], others: E.palmLeftCurl } : { index: E.palmRightExtend, others: [0, 0, 0] };
}

/** Item 31: extra index curl per joint (degrees) for a curl of 0…1 (0.5 = halfway while the mouse is down). @param {number} curl */
export function indexCurl(curl) {
  const full = [G.curl.deg[0] * 2, G.curl.deg[1] * 2, G.curl.deg[2] * 2];
  return full.map(d => d * Math.max(0, Math.min(1, curl)));
}

/** Shortest signed angle a − b (radians). @param {number} a @param {number} b */
export const angleDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
