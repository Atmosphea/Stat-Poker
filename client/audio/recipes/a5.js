// @ts-check
// Lane A5's sound recipes (global-rules.md "Sounds"), merged by client/audio/recipes/index.js. Owned by lane A5.
// Shape: { recipes: { 'name': (rng, ctx, p, B) => AudioBuffer }, ranges: { 'name': [minMs, maxMs] }, mix: { 'name': {…audio-mix.json entry} } }
import { silence, partial, noiseBand, filter, toBuffer, expSweep, ms2n, edges } from '../../kit/audio/blocks.js';

export default {
  recipes: {
    /**
     * deboss.press (lane A5): a deboss pressing into the mat. A soft, low cloth thump (sine
     * 110 → 70 Hz over 90 ms), a muffled pressing rustle (pink noise 500 → 250 Hz, 420 ms, slow
     * attack as the press spreads from the centre) and a faint fibre crush (noise 2–4 kHz, 60 ms).
     * @param {any} rng @param {any} ctx @param {any} p
     */
    'deboss.press'(rng, ctx, p) {
      const sr = ctx.sampleRate, sig = silence(sr, p.ms + 40);
      const glide = (/** @type {number} */ t) => p.thumpHzFrom * Math.pow(p.thumpHzTo / p.thumpHzFrom, Math.min(1, t / 0.09));
      partial(sig, sr, { hz: glide, amp: 0.8, decayMs: 160, attackMs: 6 });
      noiseBand(sig, sr, rng, { ms: p.ms, hz: expSweep(p.rustleHzFrom, p.rustleHzTo), q: 0.8, color: 'pink', attackMs: 120, decayMs: p.ms, amp: 0.55 });
      noiseBand(sig, sr, rng, { ms: 60, hz: 3000, q: 1.2, start: ms2n(sr, 30), amp: 0.12 });
      filter(sig, sr, 'lowpass', 3500, 0.7);
      return toBuffer(ctx, edges(sig, sr, 4));
    },
  },
  ranges: { 'deboss.press': [380, 520] },
  mix: {
    'deboss.press': {
      bus: 'paper', gain: -24, event: 'mat:deboss', minGapMs: 60,
      ms: 440, thumpHzFrom: 110, thumpHzTo: 70, rustleHzFrom: 500, rustleHzTo: 250,
    },
  },
};
