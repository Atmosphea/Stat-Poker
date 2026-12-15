// @ts-check
/**
 * Rough numbers and tally marks (the owner, table.md "Rough numbers", "Tally marks"; a4-table.md item 4).
 * Lane A4. Both are drawn with roughjs (hand-drawn strokes) and shown as glowing orange-gold lines
 * (fx/glow-lines.js) that float over the bowl, turned to face the camera.
 *
 *   Rough numbers tremble on a fast-slow-fast cycle whose period is drawn afresh each cycle from
 *   2.5–4 s (shared TIMING.roughPeriodMinMs/MaxMs): the noise runs fast at the start and end of a
 *   cycle and slows in the middle; at each cycle's start the strokes are re-drawn with a new seed.
 *   Tally marks: groups of five (four uprights and a slash), stroke by stroke over the tally time.
 */
import * as THREE from 'three';
import rough from 'roughjs';
import { createGlowLines, roughToPolylines } from './glow-lines.js';
import { TIMING, COLOURS } from '../../shared/config.js';
import A4 from '../config/a4.js';
import { rng } from '../kit/util/rng.js';
import { clock } from '../kit/util/clock.js';
import R2P from '../config/r2p.js';

/**
 * Stroke glyphs in a 0.62 × 1 box (y up), as polylines; drawn rough by roughjs. Digits plus the
 * few characters a pot total or a countdown needs.
 * @type {Record<string, number[][][]>}
 */
export const GLYPHS = {
  '0': [[[0.31, 1], [0.08, 0.86], [0.02, 0.5], [0.08, 0.14], [0.31, 0], [0.54, 0.14], [0.6, 0.5], [0.54, 0.86], [0.31, 1]]],
  '1': [[[0.14, 0.78], [0.34, 1], [0.34, 0]], [[0.12, 0], [0.54, 0]]],
  '2': [[[0.05, 0.8], [0.2, 0.97], [0.42, 0.98], [0.57, 0.8], [0.52, 0.58], [0.04, 0.02], [0.6, 0.02]]],
  '3': [[[0.06, 0.92], [0.32, 1], [0.54, 0.86], [0.5, 0.64], [0.24, 0.54]], [[0.24, 0.54], [0.54, 0.42], [0.58, 0.18], [0.36, 0], [0.04, 0.08]]],
  '4': [[[0.46, 0], [0.46, 1], [0.02, 0.32], [0.62, 0.32]]],
  '5': [[[0.56, 1], [0.1, 1], [0.06, 0.56], [0.36, 0.62], [0.58, 0.42], [0.54, 0.12], [0.3, 0], [0.04, 0.1]]],
  '6': [[[0.52, 0.96], [0.24, 0.9], [0.06, 0.6], [0.06, 0.2], [0.3, 0], [0.54, 0.14], [0.56, 0.4], [0.32, 0.56], [0.08, 0.4]]],
  '7': [[[0.02, 1], [0.6, 1], [0.24, 0]], [[0.16, 0.5], [0.5, 0.5]]],
  '8': [[[0.31, 0.54], [0.08, 0.72], [0.14, 0.94], [0.31, 1], [0.5, 0.94], [0.54, 0.72], [0.31, 0.54], [0.04, 0.32], [0.1, 0.06], [0.31, 0], [0.54, 0.06], [0.58, 0.32], [0.31, 0.54]]],
  '9': [[[0.54, 0.6], [0.3, 0.44], [0.06, 0.6], [0.1, 0.9], [0.32, 1], [0.54, 0.86], [0.56, 0.5], [0.44, 0.1], [0.12, 0.02]]],
  'G': [[[0.56, 0.86], [0.34, 1], [0.1, 0.86], [0.02, 0.5], [0.1, 0.12], [0.34, 0], [0.56, 0.12], [0.58, 0.44], [0.32, 0.44]]],
  'S': [[[0.56, 0.88], [0.32, 1], [0.08, 0.86], [0.12, 0.6], [0.5, 0.42], [0.56, 0.14], [0.3, 0], [0.04, 0.12]]],
  'K': [[[0.06, 0], [0.06, 1]], [[0.56, 1], [0.08, 0.44]], [[0.22, 0.56], [0.58, 0]]],
  ',': [[[0.22, 0.08], [0.16, -0.14]]],
  '.': [[[0.2, 0.02], [0.24, 0.06]]],
  '/': [[[0.06, 0], [0.56, 1]]],
  '-': [[[0.1, 0.5], [0.52, 0.5]]],
  ':': [[[0.28, 0.72], [0.3, 0.74]], [[0.28, 0.24], [0.3, 0.26]]],
  // WP-06 item 4: lowercase for the coin words ("4 Sickles", never "4 S", which read as a countdown "45")
  'a': [[[0.5, 0.6], [0.5, 0]], [[0.5, 0.42], [0.32, 0.6], [0.1, 0.5], [0.05, 0.22], [0.22, 0], [0.5, 0.16]]],
  'c': [[[0.52, 0.5], [0.32, 0.6], [0.1, 0.5], [0.05, 0.28], [0.12, 0.06], [0.32, 0], [0.54, 0.1]]],
  'e': [[[0.06, 0.3], [0.54, 0.3], [0.5, 0.52], [0.3, 0.6], [0.1, 0.5], [0.05, 0.28], [0.12, 0.06], [0.32, 0], [0.54, 0.1]]],
  'i': [[[0.22, 0], [0.22, 0.6]], [[0.21, 0.82], [0.24, 0.86]]],
  'k': [[[0.1, 0], [0.1, 1]], [[0.5, 0.6], [0.12, 0.26]], [[0.24, 0.36], [0.54, 0]]],
  'l': [[[0.2, 1], [0.2, 0.1], [0.32, 0]]],
  'n': [[[0.1, 0], [0.1, 0.6]], [[0.1, 0.4], [0.3, 0.6], [0.48, 0.54], [0.52, 0.38], [0.52, 0]]],
  'o': [[[0.31, 0.6], [0.1, 0.5], [0.05, 0.3], [0.1, 0.1], [0.31, 0], [0.52, 0.1], [0.57, 0.3], [0.52, 0.5], [0.31, 0.6]]],
  's': [[[0.48, 0.52], [0.28, 0.6], [0.1, 0.52], [0.12, 0.36], [0.44, 0.24], [0.48, 0.08], [0.28, 0], [0.06, 0.08]]],
  't': [[[0.24, 0.92], [0.24, 0.1], [0.34, 0], [0.5, 0.04]], [[0.06, 0.6], [0.48, 0.6]]],
  'u': [[[0.1, 0.6], [0.1, 0.14], [0.24, 0], [0.42, 0.04], [0.52, 0.18]], [[0.52, 0.6], [0.52, 0]]],
};
const ADV = 0.74, SPACE = 0.42;
/** WP-06 item 4: narrower advance for the lowercase letters (i and l narrower still) */
const advOf = (/** @type {string} */ c) => c === ' ' ? SPACE : c === 'i' || c === 'l' ? 0.44 : c >= 'a' && c <= 'z' ? 0.66 : ADV;
/** the line height (in glyph heights) between the lines of a multi-line text */
export const LINE = 1.22;

/**
 * WP-06 item 4 (check 3 #92, P2 #7): a pot amount in words, one coin kind a line, largest first:
 * "4 Sickles", "1 Galleon\n2 Sickles\n4 Knuts", "0 Knuts". Never a bare letter that reads as a digit.
 * @param {number} knuts
 */
export function potWords(knuts) {
  const k = Math.max(0, Math.floor(Number(knuts) || 0));
  const G = Math.floor(k / 493), r = k - G * 493, S = Math.floor(r / 29), K = r - S * 29;
  const word = (/** @type {number} */ n, /** @type {string} */ one, /** @type {string} */ many) => `${n} ${n === 1 ? one : many}`;
  const parts = [G && word(G, 'Galleon', 'Galleons'), S && word(S, 'Sickle', 'Sickles'), K && word(K, 'Knut', 'Knuts')].filter(Boolean);
  return parts.length ? parts.join('\n') : '0 Knuts';
}
/** the width of one line, in glyph heights @param {string} line */
const lineW = line => { const ch = [...line].filter(c => GLYPHS[c] || c === ' '); return ch.reduce((w, c) => w + advOf(c), 0) - (ch.length && ch[ch.length - 1] !== ' ' ? advOf(ch[ch.length - 1]) - 0.62 : 0); };

/**
 * Lay out text as strokes (cm, centred on 0,0, in the billboard's x/y plane).
 * @param {string} text @param {number} h glyph height cm @param {number} seed @param {number} roughness
 */
export function roughText(text, h, seed, roughness) {
  const gen = rough.generator();
  /** @type {{x: number, y: number, z: number}[][]} */
  const lines = [];
  let s = seed;
  // WP-06 item 4: several lines (a pot in words), each centred, the block centred on 0
  const rows = String(text).split('\n');
  rows.forEach((row, ri) => {
    const chars = [...row].filter(c => GLYPHS[c] || c === ' ');
    const oy = ((rows.length - 1) / 2 - ri) * LINE;
    let x = -lineW(row) / 2;
    for (const c of chars) {
      if (c === ' ') { x += SPACE; continue; }
      for (const poly of GLYPHS[c]) {
        const d = gen.linearPath(poly.map(([px, py]) => /** @type {[number, number]} */ ([(x + px) * 100, (py - 0.5 + oy) * 100])), { roughness, bowing: 1.2, seed: (s++ % 2147483646) + 1, disableMultiStroke: false });
        for (const pl of roughToPolylines(/** @type {any} */ (d), (u, v) => ({ x: u / 100 * h, y: v / 100 * h, z: 0 }), 5)) lines.push(pl);
      }
      x += advOf(c);
    }
  });
  return lines;
}

/**
 * Tally marks for `count` (groups of five), centred, as strokes in drawing order.
 * @param {number} count @param {number} seed
 */
export function tallyStrokes(count, seed) {
  const T = A4.tally, gen = rough.generator();
  const n = Math.max(0, Math.min(T.maxPerRow * 3, Math.floor(count)));
  /** @type {{x: number, y: number, z: number}[][][]} */
  const strokes = [];
  const groups = Math.ceil(n / 5);
  const groupW = 4 * T.markGap + T.groupGap;
  const perRow = Math.max(1, Math.floor(T.maxPerRow / 5));
  const rows = Math.ceil(groups / perRow);
  let s = seed;
  for (let gi = 0; gi < groups; gi++) {
    const row = Math.floor(gi / perRow), col = gi % perRow;
    const inRow = Math.min(perRow, groups - row * perRow);
    const x0 = (col - (inRow - 1) / 2) * groupW - 1.5 * T.markGap;
    const y0 = ((rows - 1) / 2 - row) * (T.markH + 0.7);
    const marks = Math.min(5, n - gi * 5);
    for (let m = 0; m < marks; m++) {
      const pts = m < 4
        ? [[x0 + m * T.markGap, y0 - T.markH / 2], [x0 + m * T.markGap + 0.05, y0 + T.markH / 2]]
        : [[x0 - 0.35, y0 - T.markH * 0.3], [x0 + 3 * T.markGap + 0.35, y0 + T.markH * 0.3]];
      const d = gen.linearPath(pts.map(([a, b]) => /** @type {[number, number]} */ ([a * 100, b * 100])), { roughness: 1.2, bowing: 2, seed: (s++ % 2147483646) + 1 });
      strokes.push(roughToPolylines(/** @type {any} */ (d), (u, v) => ({ x: u / 100, y: v / 100, z: 0 }), 5));
    }
  }
  return strokes;
}

/**
 * The rough numbers over the bowl.
 * @param {{anim: import('./animator.js').Animator, camera: THREE.Camera, at: () => THREE.Vector3, redraw?: (reason: string) => void}} host
 */
export function createRoughNumbers(host) {
  const R = A4.rough;
  const lines = createGlowLines({ name: 'pot:rough', capacity: 2600, colour: COLOURS.roughNumber, widthCm: R.strokeCm, core: 0.3 });
  const group = new THREE.Group();
  group.name = 'pot:rough-numbers';
  group.add(lines.mesh);
  const rand = rng.fork();
  let text = '', shown = false, fade = 0;
  let tau = 0, cycleT0 = 0, period = TIMING.roughPeriodMinMs;
  const newCycle = (/** @type {number} */ t) => { cycleT0 = t; period = TIMING.roughPeriodMinMs + rand.next() * (TIMING.roughPeriodMaxMs - TIMING.roughPeriodMinMs); };
  // WP-02 wave 2b row 7: a long amount ("12 G 28 S 492 K") shrinks to about four digits' width (never below half height)
  // WP-06 item 4: words fit about six digits' width; several lines shrink so the block stays about two digits tall
  const fitH = (/** @type {string} */ t) => {
    const rows = t.split('\n'), w = Math.max(...rows.map(lineW)), words = /[a-z]/.test(t);
    const byW = (words ? 6 : 4) * ADV / Math.max(w, 1e-6), byRows = rows.length > 1 ? 2.2 / (1 + (rows.length - 1) * LINE) : 1;
    return R.heightCm * Math.max(words ? 0.42 : 0.5, Math.min(1, byW, byRows));
  };
  const draw = () => { lines.set(roughText(text, fitH(text), Math.floor(rand.next() * 1e6), R.roughness).map(pts => ({ pts }))); };
  /** The trembling speed now: fast at a cycle's ends, slow in its middle. @param {number} phase 0…1 */
  const rate = phase => R.slowRate + (R.fastRate - R.slowRate) * (0.5 + 0.5 * Math.cos(2 * Math.PI * phase)) ** 2;

  // WP-04 item 1 (idle ≈ 5 redraws/s): the tremble is a hand-drawn line boil, stepped `boilFps` times a
  // second (asked for with redraw: no 60 fps tail); only the 250 ms fade in / out keeps the stage awake
  const BOIL_MS = 1000 / R2P.idle.boilFps;
  let lastBoil = -Infinity;
  const camQ = new THREE.Quaternion(), atNow = new THREE.Vector3();
  host.anim.loop((dt, t) => {
    if (!shown && fade <= 0) { lines.mesh.visible = false; return false; }
    const fading = shown ? fade < 1 : fade > 0;
    fade = Math.max(0, Math.min(1, fade + (shown ? 1 : -1) * dt / 250));
    let phase = (t - cycleT0) / period;
    if (phase >= 1) { newCycle(t); phase = 0; if (text) draw(); }
    tau += rate(phase) * dt / 1000;
    lines.uniforms.uOpacity.value = fade;
    lines.mesh.visible = fade > 0;
    // the camera or the pot moved (the stage is drawing anyway): follow at once
    atNow.copy(host.at());
    const followed = !group.position.equals(atNow) || !group.quaternion.equals(camQ.copy(host.camera.quaternion));
    group.position.copy(atNow); group.quaternion.copy(camQ);
    // WP-06 item 2: the boil rides the stage's own idle tick (5 a second, the boil rate): it changes the strokes and
    // asks for no frame of its own (it used to add ~5 redraws a second, doubling an idle table's rate)
    if (fading || followed || t - lastBoil >= BOIL_MS || !host.redraw) {
      lastBoil = t;
      lines.uniforms.uTau.value = tau;
      lines.uniforms.uWobble.value = R.wobbleCm * (0.4 + 0.6 * rate(phase) / R.fastRate);
    }
    return fading || !host.redraw;
  }, 'p:rough');

  return {
    group, lines,
    get text() { return text; },
    get shown() { return shown; },
    /** The current cycle's period, ms (tests read it). */
    get period() { return period; },
    /** @param {string|number} t */
    show(t) {
      text = String(t);
      if (!host.anim.live) { draw(); shown = true; fade = 1; lines.mesh.visible = true; return; }
      if (!shown) newCycle(clock.now());
      draw(); shown = true; lines.mesh.visible = true;
      lastBoil = clock.now(); // WP-05 pass 2: a new number is itself a boil frame (the countdown stays at the boil rate)
    },
    hide() { shown = false; if (!host.anim.live) { fade = 0; lines.mesh.visible = false; } },
    dispose() { lines.dispose(); },
  };
}

/**
 * Tally marks in the bowl.
 * @param {{anim: import('./animator.js').Animator, camera: THREE.Camera, at: () => THREE.Vector3}} host
 */
export function createTally(host) {
  const T = A4.tally;
  const lines = createGlowLines({ name: 'pot:tally', capacity: 1200, colour: T.colour, widthCm: T.strokeCm, core: 0.4 });
  const group = new THREE.Group();
  group.name = 'pot:tally';
  group.add(lines.mesh);
  let count = 0, visible = false;
  host.anim.loop(() => {
    if (!visible) return false;
    group.position.copy(host.at());
    group.quaternion.copy(host.camera.quaternion);
    return false;
  });
  return {
    group, lines,
    get count() { return count; },
    /** Draw `remaining` marks stroke by stroke over `ms`. @param {number} remaining @param {number} [ms] */
    show(remaining, ms = TIMING.tallyMs) {
      count = Math.max(0, Math.floor(remaining));
      const strokes = tallyStrokes(count, 7 + count);
      const n = strokes.length || 1;
      // each mark's aU = its index, so the head uniform reveals them one by one
      lines.set(strokes.flatMap((st, i) => st.map(pts => ({ pts, u0: i / n, u1: (i + 0.95) / n }))));
      visible = true; lines.mesh.visible = true;
      group.position.copy(host.at()); group.quaternion.copy(host.camera.quaternion);
      lines.uniforms.uTail.value = -1; lines.uniforms.uOpacity.value = 1;
      return host.anim.run(ms * 0.75, k => { lines.uniforms.uHead.value = k * 1.0001; }, 'tally');
    },
    hide() {
      return host.anim.run(300, k => { lines.uniforms.uOpacity.value = 1 - k; if (k >= 1) { visible = false; lines.mesh.visible = false; } }, 'tally');
    },
    dispose() { lines.dispose(); },
  };
}
