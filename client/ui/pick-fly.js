// @ts-check
/**
 * WP-08 item 106 (lane C): when the picks lock, every player's five picks visibly fly into the chalice, and everyone
 * sees every seat's. The server says when (`game:pileIn {seats: [{seat, n}], total}`); each seat's slips leave that
 * seat's place on the table (projected from the layout), arc up and drop into the bowl at the centre, one after another.
 * Your own slips carry your stats' names; other seats' are blank (their picks are never sent to you). A late joiner's
 * picks fly the same way when they join the round.
 *
 * Bus: `picks:fly {seat, n}` when a seat's slips leave, `picks:landed {seat, n}` when its last one is in the bowl.
 * Reduced motion: no flight, only the two events.
 */
import { h, reducedMotion } from './dom.js';
import { on, emit } from '../kit/bus.js';

export const FLY = Object.freeze({ flightMs: 1500, staggerMs: 120, seatGapMs: 260, holdMs: 200, arcPx: 150 });

/** where a seat's slips start: the middle of its section of the mat (world cm) @param {any} L @param {number} seat */
export function seatOrigin(L, seat) {
  const S = L?.seats?.[seat];
  if (!S) return null;
  const c = S.check ?? S.deboss ?? S.door;
  return c ? { x: c.x, y: c.y } : null;
}

/** @param {{host: HTMLElement, stage: any, store: any}} ctx */
export function createPickFly(ctx) {
  /** @type {HTMLElement[]} */ let live = [];
  let flights = 0;
  const project = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) => {
    try { const p = ctx.stage?.project?.(x, y, z); if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) return p; } catch { /* no table */ }
    return null;
  };

  /** my picks' names, in order */
  function myNames() {
    const y = ctx.store?.you;
    return (y?.picks ?? []).map((/** @type {string} */ id) => y?.stats?.find((/** @type {any} */ x) => x.id === id)?.label ?? '');
  }

  /**
   * @param {Array<{seat: number, n: number}>} seats @returns {Promise<void>}
   */
  function fly(seats) {
    const L = ctx.stage?.layout?.();
    const mine = ctx.store?.seat ?? null;
    const bowl = project(0, 0, 6) ?? { x: innerWidth / 2, y: innerHeight / 2 };
    const reduced = reducedMotion();
    const all = seats.map((row, k) => {
      const delay0 = k * FLY.seatGapMs;
      const o = seatOrigin(L, row.seat);
      const from = (o && project(o.x, o.y, 1)) ?? { x: innerWidth / 2, y: innerHeight - 40 };
      setTimeout(() => emit('picks:fly', { seat: row.seat, n: row.n }), delay0);
      if (reduced) { setTimeout(() => emit('picks:landed', { seat: row.seat, n: row.n }), delay0); return Promise.resolve(); }
      const names = row.seat === mine ? myNames() : [];
      const slips = Array.from({ length: row.n }, (_, i) => {
        const text = names[i] ?? '';
        const s = h('div', { class: `sp-throw sp-fly${text ? '' : ' sp-fly-blank'}`, 'aria-hidden': 'true', text: text || ' ', dataset: { seat: String(row.seat) } });
        s.style.opacity = '0';
        ctx.host.append(s); live.push(s);
        const spread = (i - (row.n - 1) / 2) * 26;
        const fx = from.x + spread, fy = from.y;
        const tx = bowl.x + (i - (row.n - 1) / 2) * 6, ty = bowl.y;
        const mx = (fx + tx) / 2, my = Math.min(fy, ty) - FLY.arcPx;
        const rot = (i - (row.n - 1) / 2) * 11;
        const a = s.animate([
          { transform: `translate(${fx}px, ${fy}px) translate(-50%, -50%) rotate(${rot}deg) scale(1)`, opacity: 0, offset: 0 },
          { transform: `translate(${fx}px, ${fy - 20}px) translate(-50%, -50%) rotate(${rot}deg) scale(1.05)`, opacity: 1, offset: 0.1 },
          { transform: `translate(${mx}px, ${my}px) translate(-50%, -50%) rotate(${rot * 4}deg) scale(1)`, opacity: 1, offset: 0.55 },
          { transform: `translate(${tx}px, ${ty - 10}px) translate(-50%, -50%) rotate(${rot * 6}deg) scale(.55)`, opacity: 1, offset: 0.88 },
          { transform: `translate(${tx}px, ${ty + 6}px) translate(-50%, -50%) rotate(${rot * 7}deg) scale(.25)`, opacity: 0, offset: 1 },
        ], { duration: FLY.flightMs + FLY.holdMs, delay: delay0 + i * FLY.staggerMs, fill: 'both', easing: 'cubic-bezier(.3,.1,.4,1)' });
        return a.finished.catch(() => {}).then(() => { s.remove(); live = live.filter(x => x !== s); });
      });
      return Promise.all(slips).then(() => { emit('picks:landed', { seat: row.seat, n: row.n }); });
    });
    flights++;
    return Promise.all(all).then(() => { flights--; });
  }

  const off = on('game:pileIn', (/** @type {any} */ d) => { if (Array.isArray(d?.seats) && d.seats.length) void fly(d.seats); });
  return {
    fly,
    /** kept for older callers (the WP-01 item 14 throw) */
    throwPicks: (/** @type {string[]} */ labels) => fly([{ seat: ctx.store?.seat ?? 0, n: labels.length }]),
    pending: () => live.length,
    flying: () => flights > 0,
    dispose() { off(); for (const s of live) s.remove(); live = []; },
  };
}
