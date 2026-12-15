// @ts-check
/**
 * WP-03 fix wave (lane P, checker 15 / 77 / I-12): the drawn stat's name, carved big around the chalice.
 *
 * Round 1 pressed the name into the deboss array's 512 × 160 layer as one line shrunk to fit: a long
 * name ("Kills where you landed the last hit") came out small and faint. The name now has its own
 * height map, laid out for the real shape of one section's slice of the band:
 *   - the slice's width and the band's height (cm) give the box; the text is laid out in a sub-rect of
 *     the map with that same aspect, so letters are never squashed
 *   - one, two or three lines, whichever gives the biggest letters (balanced at word breaks)
 *   - never below `minLetterCm` while a wider layout can reach it
 *   - a soft shoulder (canvas blur) so the carve reads as cut, not printed
 * The map is single-channel (R8, 0.5 MB) and is uploaded only when a name is carved.
 * WP-04 item 8: it is drawn on a GPU canvas and uploaded from the canvas itself (texImage2D, RED/R8,
 * flipped); the old CPU canvas + getImageData blurred 1024 × 512 in software (~12 ms in the draw show).
 */
import * as THREE from 'three';

export const NAME_PX = [1024, 512];

/**
 * The carve box for one section: width along the arc and height across the band (cm).
 * @param {number} n seats @param {{r0: number, r1: number, arcFrac: number, maxHeightCm: number}} c
 */
export function nameBox(n, c) {
  const h = Math.PI / Math.max(2, n);
  const rc = 0.5 * (c.r0 + c.r1);
  const W = 2 * h * rc * c.arcFrac;
  const H = Math.min(c.r1 - c.r0, c.maxHeightCm, W * 0.95);
  return { W, H, rc };
}

/**
 * Split words into `k` lines with the longest line as short as possible.
 * @param {string[]} words @param {number} k @param {(s: string) => number} width
 * @returns {string[]}
 */
export function balance(words, k, width) {
  if (k <= 1 || words.length <= 1) return [words.join(' ')];
  if (k >= words.length) return words.slice();
  /** @type {string[]} */ let best = [words.join(' ')]; let bestW = Infinity;
  const go = (/** @type {number} */ from, /** @type {number} */ left, /** @type {string[]} */ acc) => {
    if (left === 1) {
      const line = words.slice(from).join(' ');
      const lines = [...acc, line];
      const w = Math.max(...lines.map(width));
      if (w < bestW) { bestW = w; best = lines; }
      return;
    }
    for (let i = from + 1; i <= words.length - left + 1 - 0; i++) {
      if (words.length - i < left - 1) break;
      go(i, left - 1, [...acc, words.slice(from, i).join(' ')]);
    }
  };
  go(0, k, []);
  return best;
}

/**
 * Lay the name out in a box of wpx × hpx pixels.
 * @param {string} text @param {number} wpx @param {number} hpx @param {(s: string, px: number) => number} measure  text width at font px
 * @returns {{lines: string[], px: number}}
 */
export function layoutName(text, wpx, hpx, measure) {
  const words = String(text).trim().split(/\s+/).filter(Boolean);
  let best = { lines: [words.join(' ')], px: 0 };
  for (let k = 1; k <= Math.min(3, Math.max(1, words.length)); k++) {
    const lines = balance(words, k, s => measure(s, 100));
    const lineH = (hpx * 0.92) / (k * 1.08);       // font px per line from the height
    const widest = Math.max(...lines.map(l => measure(l, 100))) / 100;
    const px = Math.min(lineH, (wpx * 0.94) / Math.max(1e-3, widest));
    // more lines only when it really helps (a long single line reads more easily than a broken one)
    if (px > best.px * (k === 1 ? 1 : 1.12)) best = { lines, px };
  }
  return best;
}

/**
 * @param {{font: (px: number) => string}} o
 */
export function createNameCarve(o) {
  const [CW, CH] = NAME_PX;
  /** @type {HTMLCanvasElement | null} */ const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  if (canvas) { canvas.width = CW; canvas.height = CH; }
  /** @type {THREE.Texture} */ const tex = canvas
    ? new THREE.Texture(canvas, undefined, undefined, undefined, undefined, undefined, THREE.RedFormat, THREE.UnsignedByteType)
    : new THREE.DataTexture(new Uint8Array(CW * CH), CW, CH, THREE.RedFormat, THREE.UnsignedByteType);
  // rows bottom-up (v = 0 is the canvas bottom, as the deboss layers were)
  tex.flipY = !!canvas; tex.premultiplyAlpha = false;
  tex.name = 'r2p:name-carve';
  tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  let uploaded = false;
  /** @type {{text: string, lines: string[], px: number, letterCm: number, box: any, u: number, v: number}} */
  let last = { text: '', lines: [], px: 0, letterCm: 0, box: null, u: 1, v: 1 };

  return {
    tex,
    /**
     * Draw `text` for a box of W × H cm. Returns the used share of the map (u, v) for the shader.
     * @param {string} text @param {{W: number, H: number}} box
     */
    draw(text, box) {
      if (!canvas) return { u: 1, v: 1 };
      const g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
      const A = box.W / Math.max(1e-3, box.H);
      const wpx = A >= CW / CH ? CW : Math.round(CH * A);
      const hpx = A >= CW / CH ? Math.round(CW / A) : CH;
      const measure = (/** @type {string} */ s, /** @type {number} */ px) => { g.font = o.font(px); return g.measureText(s).width; };
      const L = layoutName(text, wpx, hpx, measure);
      g.fillStyle = '#000'; g.fillRect(0, 0, CW, CH);
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      // the soft shoulder of a cut: a blurred pass under a sharper one
      const lineH = L.px * 1.08, y0 = CH - hpx + hpx / 2 - (L.lines.length - 1) * lineH / 2;
      for (const [blur, alpha] of [[Math.max(2, L.px * 0.06), 0.85], [Math.max(1, L.px * 0.02), 1]]) {
        g.filter = `blur(${blur.toFixed(1)}px)`; g.globalAlpha = alpha;
        g.font = o.font(L.px);
        L.lines.forEach((l, i) => g.fillText(l, wpx / 2, y0 + i * lineH));
      }
      g.filter = 'none'; g.globalAlpha = 1;
      // uploaded from the canvas at the next render (its red channel → R8)
      tex.needsUpdate = true; uploaded = true;
      // the letters' height on the cloth (cm): a capital is ~0.68 of the font size
      const letterCm = L.px * 0.68 * (box.H / hpx);
      last = { text, lines: L.lines, px: +L.px.toFixed(1), letterCm: +letterCm.toFixed(2), box: { W: +box.W.toFixed(1), H: +box.H.toFixed(1) }, u: wpx / CW, v: hpx / CH };
      return { u: wpx / CW, v: hpx / CH };
    },
    state: () => ({ ...last }),
    /** GPU bytes (R8, no mips), only once a name was carved */
    bytes: () => (uploaded ? CW * CH : 0),
    dispose() { tex.dispose(); },
  };
}
