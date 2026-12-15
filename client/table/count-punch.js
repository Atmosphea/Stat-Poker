// @ts-check
/**
 * WP-02 item 52 (lane C): the counting numbers hit harder. The rough number over the chalice (the pot total) counts up
 * tick by tick, each tick a scale kick and a tick sound that speeds up, and lands with a bigger kick and a colour
 * flash; the tally marks (the draw pile's count) pulse as each mark is drawn and land the same way. It works on the
 * groups P's pot already builds (`pot.fx.rough.group`, `pot.fx.tally.group`), so nothing of theirs is edited.
 */
import * as THREE from 'three';
import R2C from '../config/r2c.js';

/**
 * Tick times for a count-up: `n` ticks, the gaps shrinking from `slowMs` to `fastMs` (the tick speeds up).
 * @param {number} n @param {number} slowMs @param {number} fastMs @returns {number[]} ms from the start of each tick
 */
export function tickTimes(n, slowMs, fastMs) {
  const out = []; let t = 0;
  for (let i = 0; i < n; i++) { out.push(Math.round(t)); t += slowMs + (fastMs - slowMs) * (n > 1 ? i / (n - 1) : 1); }
  return out;
}
/**
 * The values shown on the way from `from` to `to`: at most `n` of them, ending exactly on `to`.
 * @param {number} from @param {number} to @param {number} n @returns {number[]}
 */
export function countValues(from, to, n) {
  const d = to - from, steps = Math.max(1, Math.min(n, Math.abs(d)));
  return Array.from({ length: steps }, (_, i) => Math.round(from + d * (1 - (1 - (i + 1) / steps) ** 2)));
}

/**
 * @param {{ctx: any, pot: any, bus: any}} host
 */
export function createCountPunch(host) {
  const C = R2C.count, flash = new THREE.Color(C.flash);
  /** @type {{group: THREE.Object3D, uniforms: any, base: THREE.Color, amp: number, flash: number}[]} */
  const targets = [];
  /** @param {any} part */
  const target = part => {
    if (!part?.group) return null;
    const t = { group: part.group, uniforms: part.lines?.uniforms ?? null, base: part.lines?.uniforms?.uColor?.value?.clone?.() ?? new THREE.Color('#ffa62b'), amp: 0, flash: 0 };
    targets.push(t); return t;
  };
  const rough = target(host.pot?.fx?.rough), tally = target(host.pot?.fx?.tally);
  /** @type {any[]} */ const timers = [];
  const later = (/** @type {number} */ ms, /** @type {() => void} */ fn) => { timers.push(setTimeout(fn, ms)); };

  const off = host.ctx.onPhase?.('physics', (/** @type {number} */ dtMs) => {
    let busy = false;
    for (const t of targets) {
      if (t.amp < 0.002 && t.flash < 0.01) { if (t.group.scale.x !== 1) t.group.scale.setScalar(1); continue; }
      const k = Math.exp(-dtMs / 130), f = Math.exp(-dtMs / 260);
      t.amp *= k; t.flash *= f;
      t.group.scale.setScalar(1 + t.amp);
      if (t.uniforms?.uColor) t.uniforms.uColor.value.copy(t.base).lerp(flash, Math.min(1, t.flash));
      busy = true;
    }
    if (busy) host.ctx.wake('count-punch');
  });
  /** @param {{amp: number, flash: number} | null} t @param {number} amp @param {number} f */
  const kick = (t, amp, f) => { if (!t) return; t.amp = Math.max(t.amp, amp); t.flash = Math.max(t.flash, f); host.ctx.wake('count-punch'); };
  const tick = (/** @type {number} */ semis) => { try { host.bus.emit('plaque:tick', { semis }); } catch { /* sound is never fatal */ } };

  return {
    /** The pot total counts up from `from` to `to` (item 52). Returns how long it takes, ms. @param {number} from @param {number} to */
    up(from, to) {
      const show = (/** @type {number} */ v) => { try { host.pot.rough.show(String(v)); } catch { /* the pot may be a stand-in */ } };
      if (!(to > from)) { show(to); return 0; }
      const vals = countValues(from, to, 22), times = tickTimes(vals.length, C.tickSlowMs, C.tickFastMs);
      vals.forEach((v, i) => later(times[i], () => {
        show(v);
        const last = i === vals.length - 1;
        kick(rough, last ? C.landKick - 1 : (C.tickKick - 1) * (0.7 + 0.3 * i / vals.length), last ? 1 : 0.15);
        tick(i / vals.length * 7);
        if (last) tick(9);
      }));
      return times[times.length - 1] + 200;
    },
    /** The tally marks pulse as they are drawn, then land (item 52). @param {number} marks @param {number} drawMs */
    tally(marks, drawMs) {
      const n = Math.max(0, Math.min(12, marks | 0));
      for (let i = 0; i < n; i++) later(Math.round((i + 0.5) * drawMs / Math.max(1, n)), () => { kick(tally, (C.tickKick - 1) * 0.6, 0.1); tick(i / Math.max(1, n) * 5); });
      later(drawMs + 40, () => { kick(tally, C.landKick - 1.2, 0.9); tick(7); });
    },
    /** tests: the current kick of the rough number */
    state: () => ({ rough: rough ? { amp: +rough.amp.toFixed(3), flash: +rough.flash.toFixed(3), scale: +rough.group.scale.x.toFixed(3) } : null, tally: tally ? { amp: +tally.amp.toFixed(3), scale: +tally.group.scale.x.toFixed(3) } : null }),
    dispose() { off?.(); for (const t of timers) clearTimeout(t); },
  };
}
