// @ts-check
/**
 * Timed motions on the kit clock (lane A4). Every pot and table effect runs through one animator
 * per owner: it steps in the stage's `physics` phase (global-rules.md "One clock": no rAF of its
 * own) and keeps the render-on-demand loop awake while anything moves.
 *
 * Headless (the contract tests' StageCtx has no renderer and no frame loop) every motion jumps to
 * its end at once, so promises still resolve.
 */
import { clock } from '../kit/util/clock.js';

/** WP-04 (idle ≈ 5 redraws/s): every animator, so `animatorDiag()` names the run or loop that keeps a table awake. */
/** @type {Set<{owner: string, diag: () => any}>} */
const registry = new Set();
/** Which runs / loops kept each animator busy (frames counted since the last reset). @param {boolean} [reset] */
export function animatorDiag(reset = false) {
  return [...registry].map(r => r.diag(reset));
}
/** where a loop was registered (file:line), so a busy loop names itself */
const callerOf = () => (new Error().stack?.split('\n')[3] ?? '').trim().replace(/^at\s+/, '').replace(/\?[^:)]*/, '').replace(/^.*\//, '').replace(/\)$/, '');

/**
 * @param {{onPhase: (phase: any, fn: (dt: number, t: number) => void) => () => void, keepAwake: (fn: () => boolean, label?: string) => () => void, renderer: any}} ctx
 */
export function createAnimator(ctx) {
  const live = !!ctx.renderer;
  /** @type {Set<{t0: number, ms: number, fn: (k: number, t: number) => void, done: () => void, key?: string}>} */
  const runs = new Set();
  /** Steady per-frame updaters (ribbons, flicker…) that say whether they still need frames. @type {Set<(dt: number, t: number) => boolean>} */
  const loops = new Set();
  /** @type {WeakMap<Function, string>} */
  const loopLabel = new WeakMap();
  let loopsBusy = false;
  /** busy frames per label since the last diag reset @type {Record<string, number>} */
  let busyCount = {};
  let steps = 0;
  const owner = callerOf();
  const entry = {
    owner,
    diag(/** @type {boolean} */ reset) {
      const out = { owner, steps, busy: { ...busyCount }, runs: [...runs].map(r => r.key || 'run'), loops: loops.size };
      if (reset) { busyCount = {}; steps = 0; }
      return out;
    },
  };
  registry.add(entry);

  const offPhase = ctx.onPhase('physics', (dt) => {
    const t = clock.now();
    steps++;
    for (const r of [...runs]) {
      busyCount['run ' + (r.key || 'run')] = (busyCount['run ' + (r.key || 'run')] || 0) + 1;
      const k = Math.min(1, (t - r.t0) / Math.max(1, r.ms));
      try { r.fn(k, t); } catch (e) { console.error(e); }
      if (k >= 1) { runs.delete(r); r.done(); }
    }
    let busy = false;
    for (const f of loops) {
      try { if (f(dt, t)) { busy = true; const l = loopLabel.get(f) || 'loop'; busyCount[l] = (busyCount[l] || 0) + 1; } } catch (e) { console.error(e); }
    }
    loopsBusy = busy;
  });
  const offAwake = ctx.keepAwake(() => runs.size > 0 || loopsBusy, 'animator');

  return {
    live,
    /**
     * Run `fn(k)` for k 0…1 over `ms`. A new run with the same `key` replaces the old one (its
     * promise resolves at once, the new one starts from wherever `fn` left things).
     * @param {number} ms @param {(k: number, t: number) => void} fn @param {string} [key] @returns {Promise<void>}
     */
    run(ms, fn, key) {
      if (key) for (const r of runs) if (r.key === key) { runs.delete(r); r.done(); }
      if (!live || ms <= 0) { fn(1, clock.now()); return Promise.resolve(); }
      return new Promise(resolve => { const r = { t0: clock.now(), ms, fn, done: () => resolve(undefined), key }; runs.add(r); fn(0, r.t0); });
    },
    /** @param {(dt: number, t: number) => boolean} f @param {string} [label] @returns {() => void} */
    loop(f, label) { loops.add(f); loopLabel.set(f, label || `${callerOf()} ${String(f).slice(0, 90).replace(/\s+/g, ' ')}`); return () => { loops.delete(f); }; },
    /** Is anything with this key running? @param {string} key */
    running(key) { for (const r of runs) if (r.key === key) return true; return false; },
    get busy() { return runs.size > 0 || loopsBusy; },
    dispose() { registry.delete(entry); offPhase(); offAwake(); for (const r of runs) r.done(); runs.clear(); loops.clear(); },
  };
}

/** @typedef {ReturnType<typeof createAnimator>} Animator */

export const easeOutCubic = (/** @type {number} */ k) => 1 - (1 - k) ** 3;
export const easeInOut = (/** @type {number} */ k) => k * k * (3 - 2 * k);
export const easeOutBack = (/** @type {number} */ k) => { const c = 1.6; return 1 + (c + 1) * (k - 1) ** 3 + c * (k - 1) ** 2; };
