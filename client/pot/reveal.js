// @ts-check
/**
 * The drawn stat's reveal with the kit unfold (WP-01 wave 2b row 10; lane P). reuse.md: "unfold
 * reveals the drawn stat"; the kit's `kit/surfaces/unfold.js` was imported nowhere.
 *
 * After the bowl's sparks shoot up, a parchment slip with the stat's name comes up out of the bowl
 * folded in half (the kit's `letter` style: the print is on its panels), rises over the chalice and
 * opens on its crease; it floats there for a moment (the kit's bob and roll), then folds shut and
 * goes back down into the bowl with the kit's ink puff, and the carve begins.
 *
 * The kit's panel styles were never brought into this project: the rules below are the herder kit's
 * (src/surfaces/surfaces.css, "The unfold engine"), scoped to this module's own layer.
 */
import { createUnfold } from '../kit/surfaces/unfold.js';
import { burnAway } from '../kit/surfaces/burn-away.js';
import { clock } from '../kit/util/clock.js';
import C from '../config/r2p.js';

const CSS = `
.r2p-float { position: fixed; inset: 0; z-index: 30; pointer-events: none; perspective: 1200px; }
.r2p-float .vc-unfold { position: absolute; z-index: 800; transform-style: preserve-3d; pointer-events: none; }
.r2p-float .vc-unfold-pack { position: absolute; inset: 0; transform-style: preserve-3d; transition: opacity 120ms linear; }
.r2p-float .vc-unfold-panel, .r2p-float .r2p-slip {
  background-color: #f1dfbd;
  background-image: radial-gradient(120% 90% at 30% 20%, rgba(255, 250, 235, 0.55), rgba(255, 250, 235, 0) 60%),
    radial-gradient(140% 120% at 80% 100%, rgba(150, 105, 55, 0.16), rgba(150, 105, 55, 0) 65%);
  color: #2b1d14;
}
.r2p-float .vc-unfold-panel { position: absolute; backface-visibility: visible; box-shadow: inset 0 0 0 1px rgba(90, 60, 30, 0.22), inset 0 0 18px rgba(120, 80, 40, 0.12); }
.r2p-float .vc-unfold-flap::after { content: ''; position: absolute; inset: 0; background: rgba(60, 38, 18, var(--vc-turn, 0)); }
.r2p-float .vc-unfold-crease { position: absolute; background: rgba(255, 214, 150, 0.95); box-shadow: 0 0 5px 1px rgba(255, 180, 90, 0.85), 0 0 14px 4px rgba(255, 150, 60, 0.4); transform: translateZ(4px); }
.r2p-float .vc-unfold-crease--fine { background: rgba(120, 80, 40, 0.5); box-shadow: 0 0 2px rgba(80, 50, 20, 0.35); }
.r2p-float .vc-unfold-shadow { position: absolute; background: rgb(28, 16, 6); border-radius: 6px; }
.r2p-float .vc-unfold--handover .vc-unfold-pack { opacity: 0; }
.r2p-float .vc-unfold-panel--faced { transform-style: preserve-3d; background: none !important; box-shadow: none; }
.r2p-float .vc-unfold-panel--faced::after { display: none; }
.r2p-float .vc-unfold-face, .r2p-float .vc-unfold-back { position: absolute; inset: 0; overflow: hidden; backface-visibility: hidden; -webkit-backface-visibility: hidden; }
.r2p-float .vc-unfold-face::after { content: ''; position: absolute; inset: 0; background: rgba(60, 38, 18, var(--vc-turn, 0)); box-shadow: inset 0 0 0 1px rgba(90, 60, 30, 0.16); }
.r2p-float .vc-unfold-back { background-color: #ecd8b3; background-image: radial-gradient(140% 120% at 50% 50%, rgba(255, 250, 235, 0.35), rgba(150, 105, 55, 0.18)); box-shadow: inset 0 0 0 1px rgba(90, 60, 30, 0.22), inset 0 0 14px rgba(120, 80, 40, 0.16); }
.r2p-float .vc-unfold-back--y { transform: rotateX(180deg); }
.r2p-float .vc-unfold-back--x { transform: rotateY(180deg); }
.r2p-float .vc-unfold-puff { position: absolute; width: 12px; height: 12px; margin: -6px 0 0 -6px; border-radius: 50%; background: radial-gradient(circle, rgba(43, 29, 20, 0.55), rgba(43, 29, 20, 0) 70%); animation: r2p-puff var(--d, 750ms) ease-out both; }
@keyframes r2p-puff { from { transform: translate(0, 0) scale(0.4); opacity: 0.9; } to { transform: translate(var(--dx), var(--dy)) scale(2.6); opacity: 0; } }
.r2p-float .vc-float-shadow { position: absolute; pointer-events: none; border-radius: 3px; }
.r2p-float .r2p-slip { position: absolute; box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
  padding: 10px 22px; border-radius: 3px; box-shadow: 0 6px 18px rgba(20, 10, 3, 0.45), inset 0 0 0 1px rgba(90, 60, 30, 0.25);
  font: 700 30px 'Grenze Gotisch', Georgia, serif; text-align: center; line-height: 1.05; }
.r2p-float .r2p-slip small { font: italic 14px Georgia, serif; opacity: 0.7; letter-spacing: 0.04em; }
.r2p-float .r2p-slip.r2p-gone { opacity: 0; }
.vc-unfolding { opacity: 0 !important; }
.r2p-float .vc-burn { position: absolute; inset: 0; z-index: 760; pointer-events: none; perspective: 1200px; }
.r2p-float .vc-burn-dim { position: absolute; inset: 0; opacity: 1; }
.r2p-float .vc-burn-sheet { position: absolute; }
.r2p-float .vc-burn-sheet > .vc-unfold-face { position: absolute; inset: 0; overflow: hidden; }
.r2p-float .vc-burn-sheet > .vc-unfold-face > .vc-face-copy { overflow: hidden !important; }
.r2p-float .vc-burn-edge, .r2p-float .vc-burn-ash { position: absolute; inset: 0; width: 100%; height: 100%; }
.r2p-float .r2p-slip.r2p-engraving { padding: 2px 4px; border-radius: 1px; background-color: #d9bf86; letter-spacing: 0.06em;
  font-family: Georgia, serif; font-weight: 700; white-space: nowrap; overflow: hidden;
  background-image: linear-gradient(180deg, rgba(255, 244, 210, 0.45), rgba(120, 80, 30, 0.22)); color: #4a2e10;
  text-shadow: 0 1px 0 rgba(255, 240, 200, 0.6), 0 -1px 0 rgba(60, 35, 10, 0.5); box-shadow: inset 0 0 0 1px rgba(80, 50, 15, 0.45), inset 0 0 8px rgba(80, 50, 15, 0.3); }
`;

/**
 * @param {{project: (x: number, y: number, z?: number) => {x: number, y: number}, bowl: () => {x: number, y: number, z: number}}} o
 */
export function createStatReveal(o) {
  const style = document.createElement('style');
  style.dataset.r2p = 'reveal';
  style.textContent = CSS;
  document.head.append(style);
  const host = document.createElement('div');
  host.className = 'r2p-float';
  host.setAttribute('aria-hidden', 'true');
  document.body.append(host);
  /** screen px per cm at the bowl (for the kit's float height) */
  const pxPerCm = () => { const b = o.bowl(), a = o.project(b.x, b.y, b.z), c = o.project(b.x + 1, b.y, b.z); return Math.max(1, Math.hypot(c.x - a.x, c.y - a.y)); };
  const unfold = createUnfold({ host, pxPerCm });
  let reveals = 0, burns = 0, lastBurn = 0;
  /** @type {(() => void) | null} */ let off = null;
  /** @type {string[]} */ const log = [];
  // the panels step on the one clock, only while a run is open
  const run = () => {
    if (off) return;
    off = clock.onFrame((/** @type {number} */ dt) => { unfold.update(Math.min(50, dt)); if (!unfold.state().runs.length) { off?.(); off = null; } });
  };
  /** the bowl's rect on screen (where the slip comes out and goes back) */
  const bowlRect = () => {
    const b = o.bowl(), p = o.project(b.x, b.y, b.z), k = pxPerCm();
    return /** @type {DOMRect} */ ({ left: p.x - 3 * k, top: p.y - 1.2 * k, width: 6 * k, height: 2.4 * k, right: p.x + 3 * k, bottom: p.y + 1.2 * k, x: p.x - 3 * k, y: p.y - 1.2 * k, toJSON() { return this; } });
  };
  const wait = (/** @type {number} */ ms) => new Promise(r => setTimeout(r, ms));

  /**
   * Show `label` out of the bowl, hold, fold it back in. Resolves when it is back in the bowl.
   * @param {string} label @param {{holdMs?: number}} [opt]
   */
  async function reveal(label, opt = {}) {
    reveals++; log.push('open'); if (log.length > 20) log.shift();
    const slip = document.createElement('div');
    slip.className = 'r2p-slip';
    const name = document.createElement('div'); name.textContent = label;
    const cap = document.createElement('small'); cap.textContent = 'the draw';
    slip.append(cap, name);
    host.append(slip);
    // WP-03 (checker 15 / 77): over the chalice's stem, between the bowl and its foot, so it never covers
    // the seat across the table (round 2 floated it above the bowl, right over the top seat's section)
    const b = o.bowl(), top = o.project(b.x, b.y, b.z), foot = o.project(b.x, b.y, 0);
    const w = Math.round(Math.min(innerWidth * C.slip.maxW, Math.max(220, label.length * 15 + 56)));
    const h = label.length * 15 + 56 > innerWidth * C.slip.maxW ? C.slip.h + 22 : C.slip.h;
    const cy = top.y + Math.max(h / 2 + 4, (foot.y - top.y) * 0.5);
    Object.assign(slip.style, { left: `${Math.round(top.x - w / 2)}px`, top: `${Math.round(Math.max(12, cy - h / 2))}px`, width: `${w}px`, height: `${h}px` });
    if (label.length > 22) slip.style.fontSize = '24px';
    slip.dataset.cx = String(Math.round(top.x)); slip.dataset.bowlY = String(Math.round(top.y));
    const from = bowlRect();
    await new Promise(resolve => {
      unfold.open({ sheet: slip, origin: from, style: 'letter', float: true, onDone: () => resolve(undefined) });
      run();
      // a safety net: the reveal never holds the show up
      setTimeout(resolve, 2500);
    });
    log.push('open:done');
    await wait(opt.holdMs ?? C.reveal.holdMs);
    // fold shut and back into the bowl
    const r = slip.getBoundingClientRect();
    /** @type {any} */ (slip).__vcUnfloat?.();
    slip.classList.add('r2p-gone');
    await new Promise(resolve => {
      unfold.close({ rect: { x: r.left, y: r.top, w: r.width, h: r.height }, to: bowlRect(), style: 'letter', face: slip, onDone: () => resolve(undefined) });
      run();
      setTimeout(resolve, 2500);
    });
    slip.remove();
    log.push('closed');
  }

  /**
   * Wave 2b row 16 (B3 step 3, "the engraving burns off the signs (kit burn)"): over each sign plate
   * on screen, its engraving as a thin brass-paper slip that the kit's `burnAway` burns off (char
   * front, embers, falling fragments). Resolves when the last fragment is gone.
   * @param {string} label @param {{x: number, y: number, w: number, h: number}[]} rects client px, one per sign
   * @param {{reduced?: boolean}} [opt]
   */
  async function burn(label, rects, opt = {}) {
    burns++; log.push('burn'); if (log.length > 20) log.shift();
    const runs = rects.slice(0, 4).map((r, i) => {
      const slip = document.createElement('div');
      slip.className = 'r2p-slip r2p-engraving';
      slip.textContent = label;
      Object.assign(slip.style, { left: `${Math.round(r.x)}px`, top: `${Math.round(r.y)}px`, width: `${Math.max(60, Math.round(r.w))}px`, height: `${Math.max(26, Math.round(r.h))}px`, fontSize: `${Math.max(10, Math.min(r.h * 0.62, r.w / Math.max(4, label.length) * 1.35)).toFixed(0)}px` });
      host.append(slip);
      const face = (/** @type {HTMLElement} */ src) => { const c = /** @type {HTMLElement} */ (src.cloneNode(true)); c.style.left = '0'; c.style.top = '0'; return c; };
      const run = burnAway({ host, sheet: slip, face, seed: `void:${label}:${i}`, reduced: !!opt.reduced, dim: '#0000' });
      slip.style.visibility = 'hidden';
      return run.done.finally(() => slip.remove());
    });
    lastBurn = runs.length;
    await Promise.all(runs);
    log.push('burn:done');
  }

  return {
    reveal, burn,
    host,
    state: () => ({ reveals, burns, lastBurn, runs: unfold.state().runs.length, burning: host.querySelectorAll('.vc-burn').length, log: log.slice(-6) }),
    dispose() { off?.(); host.remove(); style.remove(); },
  };
}
