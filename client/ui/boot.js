// @ts-check
/**
 * WP-09 item 116 (the owner: "loading screen baked in on open, so there is no lag"). The black boot screen lives in
 * client/index.html: it shows before any module loads, and its slider counts the files as they arrive (to 30 %).
 * This file moves it on through the rest of the real preloading:
 *   30–80 %  the textures being baked (the table's texture run reports each step)
 *   92 %     shaders warmed and the first frame drawn (`stage:ready`)
 *   100 %    the fonts loaded: then the darkness burns away and the menus deal in like cards.
 * Without a table (no WebGL2, a phone) the screen finishes at once. A 25 s cap finishes it anyway, so a slow machine
 * is never stuck behind it. It never blocks the pointer (pointer-events: none).
 */
import { on } from '../kit/bus.js';

/** @typedef {{to: (k: number) => void, done: () => void, shown: number, target: number, finished: boolean}} Boot */

export const BOOT = Object.freeze({ filesTo: 0.3, texFrom: 0.3, texTo: 0.8, readyAt: 0.92, fadeMs: 550, capMs: 25_000, dealMs: 1600 });

/** @param {{stage: any}} app */
export function startBoot(app) {
  const B = /** @type {Boot|undefined} */ (/** @type {any} */ (globalThis).__spBoot);
  if (!B || B.finished) return;
  const cap = setTimeout(() => B.done(), BOOT.capMs);
  document.addEventListener('sp-boot-done', () => {
    clearTimeout(cap);
    // the menus come in like cards being dealt
    document.body.classList.add('sp-boot-in');
    setTimeout(() => document.body.classList.remove('sp-boot-in'), BOOT.dealMs);
  }, { once: true });
  const stage = app.stage;
  if (!stage) { B.done(); return; }
  B.to(BOOT.filesTo);
  try { stage.ctx?.tex?.onProgress?.((/** @type {number} */ p) => B.to(BOOT.texFrom + (BOOT.texTo - BOOT.texFrom) * p)); } catch { /* no texture run: the next stage moves it */ }
  const finish = () => {
    B.to(BOOT.readyAt);
    const fonts = /** @type {any} */ (document).fonts?.ready ?? Promise.resolve();
    // …and the table's own fade-in (#scene, --vc-boot-ms 450 ms) is over, so the burn uncovers the table, not black
    Promise.race([fonts, new Promise(r => setTimeout(r, 3000))]).then(() => setTimeout(() => B.done(), BOOT.fadeMs));
  };
  const off = on('stage:ready', () => { off(); finish(); });
  // already ready (a lane started late)
  const r = typeof stage.ready === 'function' ? stage.ready() : stage.ready;
  r?.then?.(() => { off(); finish(); });
}
