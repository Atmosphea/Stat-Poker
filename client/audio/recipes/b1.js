// @ts-check
// Lane B1's sound recipes (global-rules.md "Sounds"), merged by client/audio/recipes/index.js. Owned by lane B1.
// door.shut / door.open: a wooden-and-brass door; spark.spiral: the spark climbing the Pot (rising whoosh;
// spark.spiral.down is the same spark falling); countdown.beat: one second of the countdown.
// Built from client/kit/audio/blocks.js; played by client/ui/sounds.js (bus events pot:door, pot:spark).
import { silence, partial, modal, click, noiseBand, expSweep, toBuffer, mix as mixInto, filter, white, envelope, edges, ms2n, fmBell } from '../../kit/audio/blocks.js';

/** @typedef {import('../../kit/audio/blocks.js').Rng} Rng @typedef {import('../../kit/audio/blocks.js').BufferMaker} Ctx */

/** A whoosh: band-passed noise whose centre sweeps from `a` to `b` Hz over `ms`. */
function whoosh(rng, ctx, ms, a, b, peak) {
  const sr = ctx.sampleRate, sig = silence(sr, ms + 40);
  // three slightly offset sweeps make it airy rather than a single whistle
  for (const [da, k] of [[1, 1], [0.82, 0.7], [1.22, 0.5]]) {
    const n = ms2n(sr, ms), src = filter(white(rng, n), sr, 'bandpass', expSweep(a * da, b * da), 2.2);
    for (let i = 0; i < n; i++) sig[i] += src[i] * k;
  }
  // swell then fade; the tail is a soft sparkle
  const env = new Float32Array(sig.length);
  const n = ms2n(sr, ms);
  for (let i = 0; i < sig.length; i++) { const t = i / n; env[i] = t < 1 ? Math.pow(Math.sin(Math.min(1, t) * Math.PI / 2), 1.6) : Math.exp(-(t - 1) * 14); }
  for (let i = 0; i < sig.length; i++) sig[i] *= env[i];
  // a thin shimmer of tones that follows the sweep
  partial(sig, sr, { hz: t => expSweep(a * 2, b * 2)(Math.min(1, t * 1000 / ms)), amp: 0.12, decayMs: ms, attackMs: ms * 0.5 });
  edges(sig, sr, 6);
  return toBuffer(ctx, sig, { peak });
}

export const recipes = {
  /** door.shut: a heavy clunk: low thump, wood knock and a brass latch. @param {Rng} rng @param {Ctx} ctx */
  'door.shut'(rng, ctx) {
    const sr = ctx.sampleRate, sig = silence(sr, 420);
    partial(sig, sr, { hz: t => 95 - 28 * Math.min(1, t * 9), amp: 0.9, decayMs: 160, attackMs: 1 });
    noiseBand(sig, sr, rng, { ms: 90, type: 'lowpass', hz: 700, q: 0.7, decayMs: 55, amp: 0.7 });
    click(sig, sr, rng, { ms: 2, aboveHz: 3000, amp: 0.5, start: ms2n(sr, 2) });
    modal(sig, sr, rng, { hz: 1850 * rng.jitter(1, 0.04), ratios: [1, 2.3, 3.9], amps: [0.5, 0.3, 0.15], decaysMs: [180, 110, 70], start: ms2n(sr, 18), amp: 0.35 });
    return toBuffer(ctx, sig, { peak: 0.9 });
  },
  /** door.open: a short creak and a lighter knock. @param {Rng} rng @param {Ctx} ctx */
  'door.open'(rng, ctx) {
    const sr = ctx.sampleRate, sig = silence(sr, 520);
    // the creak: a gliding saw-ish tone with noise, 260 ms
    const n = ms2n(sr, 260), creak = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) { const t = i / n, hz = 150 + 120 * Math.sin(t * 7) * (1 - t) + 40 * t; ph += 2 * Math.PI * hz / sr; creak[i] = (Math.sin(ph) + 0.5 * Math.sin(2.02 * ph) + 0.3 * Math.sin(3.1 * ph)) * (rng.next() * 0.35 + 0.65); }
    filter(creak, sr, 'bandpass', 520, 1.2);
    envelope(creak, sr, 30, 200, 'hann');
    mixInto(sig, creak, 0, 0.8);
    noiseBand(sig, sr, rng, { ms: 70, type: 'lowpass', hz: 600, decayMs: 40, amp: 0.5, start: ms2n(sr, 5) });
    partial(sig, sr, { hz: 120, amp: 0.45, decayMs: 120, start: ms2n(sr, 240) });
    return toBuffer(ctx, sig, { peak: 0.8 });
  },
  /** spark.spiral: the spark climbing the tower, rising. @param {Rng} rng @param {Ctx} ctx */
  'spark.spiral'(rng, ctx) { return whoosh(rng, ctx, 880, 500, 5200, 0.85); },
  /** spark.spiral.down: the spark falling back out, the same whoosh, falling. @param {Rng} rng @param {Ctx} ctx */
  'spark.spiral.down'(rng, ctx) { return whoosh(rng, ctx, 880, 5200, 500, 0.85); },
  /** countdown.beat: one second: a wooden tick with a soft bell. @param {Rng} rng @param {Ctx} ctx */
  'countdown.beat'(rng, ctx) {
    const sr = ctx.sampleRate, sig = silence(sr, 360);
    click(sig, sr, rng, { ms: 2, aboveHz: 2500, amp: 0.6 });
    partial(sig, sr, { hz: 210, amp: 0.7, decayMs: 120, attackMs: 1 });
    fmBell(sig, sr, { hz: 880 * rng.jitter(1, 0.01), ratio: 2.76, index: 1.4, decayMs: 300, amp: 0.35 });
    return toBuffer(ctx, sig, { peak: 0.9 });
  },
};

export const ranges = {
  'door.shut': [380, 440], 'door.open': [500, 540], 'spark.spiral': [900, 960], 'spark.spiral.down': [900, 960], 'countdown.beat': [340, 380],
};

/** audio-mix.json entries: gains are peaks in dB; `event: null` because client/ui/sounds.js plays them (not the kit's wiring). */
export const mix = {
  'door.shut': { bus: 'mech', gain: -9, gainIsPeak: true, event: null, note: 'B1: your door (or another seat\'s) shuts on ready' },
  'door.open': { bus: 'mech', gain: -14, gainIsPeak: true, event: null, note: 'B1: a door opens when its player pulls out' },
  'spark.spiral': { bus: 'magic', gain: -16, gainIsPeak: true, event: null, note: 'B1: the spark rises up the Pot' },
  'spark.spiral.down': { bus: 'magic', gain: -16, gainIsPeak: true, event: null, note: 'B1: the spark falls back out' },
  'countdown.beat': { bus: 'ui', gain: -10, gainIsPeak: true, event: null, note: 'B1: each second of the countdown; client/pot/countdown.js makes it louder toward 1' },
};

export default { recipes, ranges, mix };
