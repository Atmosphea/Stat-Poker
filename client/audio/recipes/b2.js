// @ts-check
// Lane B2's sound recipes (global-rules.md "Sounds"), merged by client/audio/recipes/index.js. Owned by lane B2.
// Shape: { recipes: { 'name': (rng, ctx, p, B) => AudioBuffer }, ranges: { 'name': [minMs, maxMs] }, mix: { 'name': {…audio-mix.json entry} } }
// client/coins/sound.js plays them from their bus events (the kit's wiring.js lists only the build's sounds).
import { silence, partial, noiseBand, click, crackle, filter, toBuffer, expSweep, ms2n, edges } from '../../kit/audio/blocks.js';

export default {
  recipes: {
    /**
     * coin.select (lane B2): one coin lifted off a tower. A short bright metal tick: a thin 3.4 kHz
     * partial with a 55 ms ring over a 1 ms click, and a faint air flick under it.
     * @param {any} rng @param {any} ctx @param {any} p
     */
    'coin.select'(rng, ctx, p) {
      const sr = ctx.sampleRate, sig = silence(sr, p.ms + 20);
      click(sig, sr, rng, { ms: 1.4, aboveHz: 5500, amp: 0.5 });
      partial(sig, sr, { hz: p.hz * rng.jitter(1, 0.04), amp: 0.5, decayMs: p.ringMs, attackMs: 0.4 });
      partial(sig, sr, { hz: p.hz * 2.76 * rng.jitter(1, 0.03), amp: 0.16, decayMs: p.ringMs * 0.5, attackMs: 0.4 });
      noiseBand(sig, sr, rng, { ms: 40, hz: expSweep(2500, 5200), q: 1.4, attackMs: 8, shape: 'hann', amp: 0.08 });
      return toBuffer(ctx, edges(sig, sr, 2));
    },
    /**
     * coin.glide (lane B2): coins sliding one by one off a tower and settling softly: a soft metallic
     * hiss (band-pass 3 → 1.6 kHz, 900 ms) with a trickle of small ticks, ending in two quiet chinks.
     * @param {any} rng @param {any} ctx @param {any} p
     */
    'coin.glide'(rng, ctx, p) {
      const sr = ctx.sampleRate, sig = silence(sr, p.ms + 40);
      noiseBand(sig, sr, rng, { ms: p.ms * 0.85, hz: expSweep(3000, 1600), q: 0.9, attackMs: 120, decayMs: p.ms * 0.8, amp: 0.2, color: 'pink' });
      for (let i = 0; i < p.ticks; i++) {
        const at = ms2n(sr, 40 + i * (p.ms * 0.62 / p.ticks) + rng.range(-8, 8));
        click(sig, sr, rng, { ms: 1.8, aboveHz: 4200, start: at, amp: rng.range(0.1, 0.22) });
        partial(sig, sr, { hz: rng.range(2800, 3900), amp: rng.range(0.05, 0.11), decayMs: 40, start: at });
      }
      for (const t of [p.ms * 0.74, p.ms * 0.86]) {
        const at = ms2n(sr, t);
        partial(sig, sr, { hz: rng.range(3000, 3500), amp: 0.16, decayMs: 120, start: at });
        click(sig, sr, rng, { ms: 2, aboveHz: 4500, start: at, amp: 0.22 });
      }
      filter(sig, sr, 'lowpass', 9000, 0.7);
      return toBuffer(ctx, edges(sig, sr, 5));
    },
    /**
     * coin.fling (lane B2): coins thrown across the cloth: a quick rising whoosh (band-pass 900 → 4.5 kHz,
     * 120 ms), a scatter of 9 ticks and skitters over 380 ms, and a low cloth thud at the start.
     * @param {any} rng @param {any} ctx @param {any} p
     */
    'coin.fling'(rng, ctx, p) {
      const sr = ctx.sampleRate, sig = silence(sr, p.ms + 40);
      noiseBand(sig, sr, rng, { ms: 130, hz: expSweep(900, 4500), q: 1.1, attackMs: 30, decayMs: 110, amp: 0.34 });
      partial(sig, sr, { hz: (/** @type {number} */ t) => 130 - t * 220, amp: 0.3, decayMs: 70 });
      for (let i = 0; i < p.hits; i++) {
        const at = ms2n(sr, 60 + rng.range(0, p.ms * 0.8));
        click(sig, sr, rng, { ms: 2, aboveHz: 3800, start: at, amp: rng.range(0.12, 0.3) });
        partial(sig, sr, { hz: rng.range(2600, 4200), amp: rng.range(0.07, 0.16), decayMs: rng.range(40, 110), start: at });
      }
      return toBuffer(ctx, edges(sig, sr, 4));
    },
    /**
     * lightning (lane B2): a raise's strike. An instant bright crack (crackle burst, 6 kHz up), a short
     * falling zap (3.6 kHz → 400 Hz, 140 ms) and a low rolling rumble (pink noise under 300 Hz, 480 ms).
     * @param {any} rng @param {any} ctx @param {any} p
     */
    'lightning'(rng, ctx, p) {
      const sr = ctx.sampleRate, sig = silence(sr, p.ms + 40);
      click(sig, sr, rng, { ms: 3, aboveHz: 3000, amp: 0.9 });
      crackle(sig, sr, rng, { ratePerSec: 900, ms: 180, aboveHz: 5000, amp: 0.5 });
      partial(sig, sr, { hz: (/** @type {number} */ t) => 3600 * Math.pow(400 / 3600, Math.min(1, t / 0.14)), amp: 0.28, decayMs: 150, attackMs: 1 });
      noiseBand(sig, sr, rng, { ms: p.ms, type: 'lowpass', hz: 300, q: 0.7, attackMs: 40, decayMs: p.ms, amp: 0.5, color: 'pink' });
      return toBuffer(ctx, edges(sig, sr, 3));
    },
  },
  ranges: { 'coin.select': [70, 110], 'coin.glide': [800, 1100], 'coin.fling': [380, 520], 'lightning': [500, 700] },
  mix: {
    'coin.select': { bus: 'coin', gain: -22, event: 'coins:select', minGapMs: 25, voices: 6, ms: 80, ringMs: 55, hz: 3400 },
    'coin.glide': { bus: 'coin', gain: -24, event: 'coins:glide', voices: 3, ms: 900, ticks: 9 },
    'coin.fling': { bus: 'coin', gain: -20, event: 'coins:fling', voices: 3, ms: 380, hits: 9 },
    'lightning': { bus: 'magic', gain: -18, event: 'lightning', voices: 3, minGapMs: 120, ms: 520 },
  },
};
