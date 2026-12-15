// @ts-check
/**
 * Lane G's own JS per frame (WP-02 budget: < 6 ms): the controller, the remote hands and arms, the
 * glint. `timed(fn)` wraps a per-frame callback; `laneCost()` = {last, avg, worst} over 120 frames.
 */
import { clock } from '../kit/util/clock.js';
const ring = new Float64Array(120);
let at = 0, frames = 0, acc = 0, lastFrame = -1;
/** @template {(...a: any[]) => any} F @param {F} fn @returns {F} */
export function timed(fn, label = 'other') {
  return /** @type {F} */ ((...a) => {
    const t0 = performance.now();
    try { return fn(...a); } finally { const ms = performance.now() - t0; add(ms); const p = (parts[label] ??= { sum: 0, n: 0, worst: 0 }); p.sum += ms; p.n++; p.worst = Math.max(p.worst, ms); }
  });
}
/** per part: {sum, n, worst} (ms), for finding which part makes the worst frame @type {Record<string, {sum: number, n: number, worst: number}>} */
export const parts = {};
/** @returns {Record<string, {avg: number, worst: number}>} */
export function partCost() { return Object.fromEntries(Object.entries(parts).map(([k, p]) => [k, { avg: +(p.sum / Math.max(1, p.n)).toFixed(3), worst: +p.worst.toFixed(3) }])); }
export function resetParts() { for (const k of Object.keys(parts)) delete parts[k]; }
/** @param {number} ms */
function add(ms) {
  const f = clock.frameWall(); // one value per frame
  if (f !== lastFrame && lastFrame >= 0) { ring[at] = acc; at = (at + 1) % ring.length; frames++; acc = 0; }
  lastFrame = f; acc += ms;
}
export function laneCost() {
  const n = Math.min(frames, ring.length);
  let sum = 0, worst = 0;
  for (let i = 0; i < n; i++) { sum += ring[i]; worst = Math.max(worst, ring[i]); }
  return { avg: n ? +(sum / n).toFixed(3) : 0, worst: +worst.toFixed(3), frames };
}
