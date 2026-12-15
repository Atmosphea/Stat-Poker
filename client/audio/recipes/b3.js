// @ts-check
// Lane B3's sound recipes (global-rules.md "Sounds"), merged by client/audio/recipes/index.js. Owned by lane B3.
// pot.spin: the Pot turning at showdown (a brass bearing's hum rising with the spin, chain rattle);
// pour: glowing lines pouring to the winner (a bright liquid shimmer, falling); tally.scratch: one
// tally mark (a short chalky scratch). Built from client/kit/audio/blocks.js; played by
// client/lanes/b3.js (event: null, not the kit's wiring).
import { silence, partial, modal, noiseBand, crackle, expSweep, toBuffer, edges, ms2n, fmBell } from '../../kit/audio/blocks.js';

/** @typedef {import('../../kit/audio/blocks.js').Rng} Rng @typedef {import('../../kit/audio/blocks.js').BufferMaker} Ctx */

export const recipes = {
  /** pot.spin, ~1.3 s: a low hum gliding up as the spin gathers, airy rush, a few chain clinks. @param {Rng} rng @param {Ctx} ctx */
  'pot.spin'(rng, ctx) {
    const sr = ctx.sampleRate, ms = 1300, sig = silence(sr, ms + 60);
    const up = (/** @type {number} */ t) => 70 + 60 * Math.min(1, t / 1.1);
    partial(sig, sr, { hz: up, amp: 0.5, decayMs: ms * 1.6, attackMs: 260 });
    partial(sig, sr, { hz: t => up(t) * 2.01, amp: 0.18, decayMs: ms * 1.4, attackMs: 300 });
    noiseBand(sig, sr, rng, { ms, hz: expSweep(300, 1400), q: 1.4, attackMs: 500, decayMs: ms, amp: 0.4, color: 'pink' });
    for (let i = 0; i < 5; i++) {
      modal(sig, sr, rng, { hz: 2600 * rng.jitter(1, 0.08), ratios: [1, 2.7], amps: [0.4, 0.2], decaysMs: [60, 35], start: ms2n(sr, 250 + i * 190 + rng.next() * 60), amp: 0.22 });
    }
    return toBuffer(ctx, edges(sig, sr, 8), { peak: 0.8 });
  },
  /** pour, ~0.95 s: a falling shimmer of bells over a soft liquid rush. @param {Rng} rng @param {Ctx} ctx */
  pour(rng, ctx) {
    const sr = ctx.sampleRate, ms = 950, sig = silence(sr, ms + 80);
    noiseBand(sig, sr, rng, { ms, hz: expSweep(2400, 700), q: 1.1, attackMs: 80, decayMs: ms, amp: 0.45 });
    crackle(sig, sr, rng, { ratePerSec: 40, ms: ms * 0.8, aboveHz: 4000, amp: 0.25 });
    const notes = [1568, 1319, 1175, 988, 880];
    notes.forEach((hz, i) => fmBell(sig, sr, { hz: hz * rng.jitter(1, 0.01), ratio: 2.4, index: 0.9, decayMs: 420, start: ms2n(sr, 30 + i * 150), amp: 0.22 }));
    return toBuffer(ctx, edges(sig, sr, 8), { peak: 0.75 });
  },
  /** tally.scratch, ~90 ms: a chalky scratch with a little grit. @param {Rng} rng @param {Ctx} ctx */
  'tally.scratch'(rng, ctx) {
    const sr = ctx.sampleRate, ms = 90, sig = silence(sr, ms + 20);
    noiseBand(sig, sr, rng, { ms, hz: expSweep(3200 * rng.jitter(1, 0.1), 1800), q: 2.2, attackMs: 6, decayMs: ms, amp: 0.8, shape: 'hann' });
    crackle(sig, sr, rng, { ratePerSec: 220, ms: ms * 0.8, aboveHz: 2500, amp: 0.3 });
    return toBuffer(ctx, edges(sig, sr, 3), { peak: 0.7 });
  },
};

export const ranges = { 'pot.spin': [1300, 1400], pour: [980, 1060], 'tally.scratch': [100, 120] };

/** audio-mix.json entries: gains are peaks in dB; `event: null` because client/lanes/b3.js plays them. */
export const mix = {
  'pot.spin': { bus: 'magic', gain: -15, gainIsPeak: true, event: null, note: 'B3: the Pot spins at showdown' },
  pour: { bus: 'magic', gain: -14, gainIsPeak: true, event: null, note: 'B3: glowing lines pour to the winner' },
  'tally.scratch': { bus: 'paper', gain: -20, gainIsPeak: true, event: null, note: 'B3: each tally mark, at most 12 a tally' },
};

export default { recipes, ranges, mix };
