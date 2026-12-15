// @ts-check
/**
 * Pure timing for the washes, the deboss press/lift and the fold fill (lane A5). No three.js, no
 * DOM: unit tests drive these with plain numbers (unit/a5/timeline.test.mjs).
 *
 * Washes (the owner, table.md "Washes"; numbers in client/config/a5.js `wash`):
 *   green   (check, call)     rises 600 ms (the ink front sweeps out from the spark ring), holds
 *                             1.2 s, fades 800 ms
 *   orange  (raise, all in)   flashes orange 250 ms (full cover), bleeds to green over 900 ms,
 *                             then holds and fades as green does
 *   red     (fold)            flashes red 300 ms, fades over 1.4 s
 * Any other kind (e.g. 'win') washes gold with the green timing.
 *
 * Deboss (the owner, table.md Deboss): press 600 ms, easing out from the centre; lift 500 ms.
 */
import { WASHES } from '../../shared/config.js';

/** @typedef {{r: number, g: number, b: number}} RGB */
/** @typedef {{kind: string, at: number}} WashState */
/** @typedef {{mode: 0|1|2, pressAt: number, liftAt: number, text: string}} DebossState  mode 0 none, 1 text, 2 hidden */

/** @param {number} t */
export const clamp01 = t => (t < 0 ? 0 : t > 1 ? 1 : t);
/** ease out cubic @param {number} t */
export const easeOut = t => 1 - Math.pow(1 - clamp01(t), 3);
/** ease in-out (smoothstep) @param {number} t */
export const easeInOut = t => { const u = clamp01(t); return u * u * (3 - 2 * u); };

/** '#rrggbb' → 0–1 channels. @param {string} hex @returns {RGB} */
export function hexRGB(hex) {
  const v = parseInt(hex.replace('#', ''), 16);
  return { r: ((v >> 16) & 255) / 255, g: ((v >> 8) & 255) / 255, b: (v & 255) / 255 };
}
/** @param {RGB} a @param {RGB} b @param {number} t @returns {RGB} */
const mixRGB = (a, b, t) => ({ r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t });

/** The colour family for a wash kind. @param {string} kind @returns {'green'|'orangeGreen'|'red'|'gold'} */
export function washFamily(kind) {
  const f = /** @type {Record<string, string>} */ (WASHES)[kind];
  return f === 'green' || f === 'orangeGreen' || f === 'red' ? f : 'gold';
}

/** How long a wash lasts. @param {string} kind @param {any} W config.wash */
export function washDuration(kind, W) {
  switch (washFamily(kind)) {
    case 'red': return W.redFlashMs + W.redFadeMs;
    case 'orangeGreen': return W.orangeFlashMs + W.orangeBleedMs + W.greenHoldMs + W.greenFadeMs;
    default: return W.greenRiseMs + W.greenHoldMs + W.greenFadeMs;
  }
}

/**
 * A wash at `t` ms after it started: colour, strength (0–1) and how far its front has swept
 * across the installation (0–1; flashes cover it at once).
 * @param {string} kind @param {number} t @param {any} W config.wash
 * @returns {{color: RGB, intensity: number, front: number, done: boolean}}
 */
export function washAt(kind, t, W) {
  const green = hexRGB(W.green), orange = hexRGB(W.orange), red = hexRGB(W.red), gold = hexRGB(W.gold);
  const done = t >= washDuration(kind, W) || t < 0;
  if (done) return { color: green, intensity: 0, front: 0, done: true };
  const fam = washFamily(kind);
  if (fam === 'red') {
    if (t < W.redFlashMs) return { color: red, intensity: 1, front: 1, done };
    const k = (t - W.redFlashMs) / W.redFadeMs;
    return { color: red, intensity: 1 - easeInOut(k), front: 1, done };
  }
  if (fam === 'orangeGreen') {
    if (t < W.orangeFlashMs) return { color: orange, intensity: 1, front: 1, done };
    const tb = t - W.orangeFlashMs;
    if (tb < W.orangeBleedMs) return { color: mixRGB(orange, green, easeInOut(tb / W.orangeBleedMs)), intensity: 1 - 0.25 * Math.sin(Math.PI * tb / W.orangeBleedMs), front: 1, done };
    const th = tb - W.orangeBleedMs;
    if (th < W.greenHoldMs) return { color: green, intensity: 1, front: 1, done };
    return { color: green, intensity: 1 - easeInOut((th - W.greenHoldMs) / W.greenFadeMs), front: 1, done };
  }
  const col = fam === 'gold' ? gold : green;
  if (t < W.greenRiseMs) { const k = t / W.greenRiseMs; return { color: col, intensity: easeOut(k * 1.6), front: easeOut(k), done }; }
  const th = t - W.greenRiseMs;
  if (th < W.greenHoldMs) return { color: col, intensity: 1, front: 1, done };
  return { color: col, intensity: 1 - easeInOut((th - W.greenHoldMs) / W.greenFadeMs), front: 1, done };
}

/**
 * A deboss panel's animation at `now`: `press` is how far the press has spread from the centre
 * (0–1, easing out over pressMs), `depth` the pressed depth (1, falling to 0 over liftMs after a
 * lift). `active` is false once a lift has finished.
 * @param {DebossState} s @param {number} now @param {{pressMs: number, liftMs: number}} T
 */
export function debossAt(s, now, T) {
  if (!s || s.mode === 0) return { press: 0, depth: 0, active: false, moving: false };
  const press = easeOut((now - s.pressAt) / T.pressMs);
  if (s.liftAt < 0) return { press, depth: 1, active: true, moving: press < 1 };
  const k = (now - s.liftAt) / T.liftMs;
  return { press, depth: 1 - easeInOut(k), active: k < 1, moving: k < 1 };
}

/**
 * Split a deboss text into the stat name and the number: the last line is the number, any lines
 * before it the name ("Boars killed\n1,204"). One line is a number alone.
 * @param {string} text @returns {{name: string, number: string}}
 */
export function splitDeboss(text) {
  const lines = String(text).split('\n').map(s => s.trim()).filter(Boolean);
  if (!lines.length) return { name: '', number: '' };
  if (lines.length === 1) return { name: '', number: lines[0] };
  return { name: lines.slice(0, -1).join(' '), number: lines[lines.length - 1] };
}
