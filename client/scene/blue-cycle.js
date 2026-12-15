// @ts-check
/** The blue light's cycle (WP-02 item 67; lane P): pure, so it is unit tested without audio. */
import C from '../config/r2p.js';

const B = C.blue;

/**
 * Where the cycle is at `t` ms after an opening began. Pure.
 * @param {number} t @returns {{phase: 'opening'|'open'|'closing'|'shut', k: number}}  k 0 = shut … 1 = open
 */
export function blueAt(t) {
  if (t < 0) return { phase: 'shut', k: 0 };
  if (t < B.openMs) { const u = t / B.openMs; return { phase: 'opening', k: u * u * (3 - 2 * u) }; }
  if (t < B.openMs + B.holdMs) return { phase: 'open', k: 1 };
  const c = t - B.openMs - B.holdMs;
  if (c < B.closeMs) { const u = c / B.closeMs; return { phase: 'closing', k: 1 - u * u * (3 - 2 * u) }; }
  return { phase: 'shut', k: 0 };
}
