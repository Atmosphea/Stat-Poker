// @ts-check
/** Chalice mode's wall mapping and potTouch wire coordinates (WP-02 items 63, 64; lane P). Pure. */
import C from '../config/r2p.js';

const M = C.mode;

/**
 * Where the pointer lands on the bowl's far wall. Pure. u, v 0…1 (screen), farAngle radians.
 * @param {number} u @param {number} v @param {number} farAngle
 * @param {{floorZ: number, rimZ: number, innerR: number}} bowl
 * @returns {{x: number, y: number, z: number, angle: number, h: number}}
 */
export function wallPoint(u, v, farAngle, bowl) {
  const [h0, h1] = M.patchH;
  const h = h1 - Math.max(0, Math.min(1, v)) * (h1 - h0);
  const angle = farAngle + (0.5 - Math.max(0, Math.min(1, u))) * M.patchDeg * Math.PI / 180;
  // the wall above the liquid: it flares a little toward the rim
  const r = bowl.innerR * (0.88 + 0.1 * h);
  return { x: Math.cos(angle) * r, y: Math.sin(angle) * r, z: bowl.floorZ + h * (bowl.rimZ - bowl.floorZ), angle, h };
}

/** potTouch's wire coordinates for a wall point, seat-relative so every client can place it. Pure. @param {number} angle @param {number} h @param {number} seatA */
export function touchWire(angle, h, seatA) {
  const rel = Math.atan2(Math.sin(angle - seatA), Math.cos(angle - seatA));
  return { x: +(rel / Math.PI).toFixed(3), y: +(h * 2 - 1).toFixed(3) };
}
/** …and back, for a seat's axis on this client. Pure. @param {number} x @param {number} y @param {number} seatA */
export function touchFromWire(x, y, seatA) { return { angle: seatA + x * Math.PI, h: (y + 1) / 2 }; }
