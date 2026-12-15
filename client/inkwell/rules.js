// @ts-check
/**
 * The inkwell's pure rules (lane B4): default colours, cleaning colours from storage or the
 * network, and the owner’s drag rule. No DOM, no three.js: unit-tested in unit/b4/.
 */
import { GAUNTLET_PIECES, BRIGHTNESS } from '../../shared/config.js';
import G2 from '../config/r2g.js';
import { ALL_PIECES } from '../kit/gauntlet/pieces.js';

/** Default colours: every piece untinted (the Valheim build's look). */
export const defaultColours = () => Object.fromEntries(GAUNTLET_PIECES.map(p => [p, { h: 0, b: BRIGHTNESS.default }]));

/**
 * Clean colours from storage or the network: the 14 pieces (always), plus any of the finger
 * segments and arm pieces it carries (WP-02 items 84, 86: optional; a missing one wears its
 * finger's or the vambrace's colour). h in 0–360, b in the owner’s range.
 * @param {any} c @returns {Record<string, {h: number, b: number}>}
 */
export function cleanColours(c) {
  const out = defaultColours();
  if (!c || typeof c !== 'object') return out;
  for (const p of ALL_PIECES) {
    const v = c[p];
    if (!v || typeof v !== 'object') continue;
    const h = Number(v.h), b = Number(v.b);
    out[p] = {
      h: Number.isFinite(h) ? +(((h % 360) + 360) % 360).toFixed(2) : 0,
      b: Number.isFinite(b) ? +Math.min(BRIGHTNESS.max, Math.max(BRIGHTNESS.min, b)).toFixed(3) : BRIGHTNESS.default,
    };
  }
  return out;
}

/**
 * The drag rule. WP-01 item 25 / WP-02 (the owner: "make the hue movement more granular"): left/right
 * turns the hue at 0.5° a pixel (720 px a turn, wrapping), 0.1° a pixel with `fine` (Shift);
 * up = brighter at 0.0025 a pixel (500 px for the whole 0.35–1.6 range), ×0.2 with `fine`.
 * @param {{h: number, b: number}} start @param {number} dx @param {number} dy px since the press @param {boolean} [fine]
 */
export function dragColour(start, dx, dy, fine = false) {
  const T = G2.ink;
  const turn = fine ? T.finePxPerTurn : T.pxPerTurn, range = T.pxForRange * (fine ? 5 : 1);
  const h = (((start.h + dx / turn * 360) % 360) + 360) % 360;
  const b = Math.min(BRIGHTNESS.max, Math.max(BRIGHTNESS.min, start.b - dy * (BRIGHTNESS.max - BRIGHTNESS.min) / range));
  return { h: +h.toFixed(2), b: +b.toFixed(3) };
}

/** Only the pieces the wire carries today (the 14), for a server whose schema has no segments yet. @param {Record<string, {h: number, b: number}>} c */
export const wireColours = c => Object.fromEntries(GAUNTLET_PIECES.map(p => [p, c[p]]));

