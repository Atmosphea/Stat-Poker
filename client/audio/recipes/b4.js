// @ts-check
// Lane B4's sound recipes (global-rules.md "Sounds"), merged by client/audio/recipes/index.js. Owned by lane B4.
// Shape: { recipes: { 'name': (rng, ctx, p, B) => AudioBuffer }, ranges: { 'name': [minMs, maxMs] }, mix: { 'name': {…audio-mix.json entry} } }
// client/inkwell/index.js plays ink.dip on `ink:dip` (the kit's wiring.js lists only the build's sounds).
import { silence, partial, noiseBand, click, filter, toBuffer, expSweep, ms2n, edges } from '../../kit/audio/blocks.js';

export default {
  recipes: {
    /**
     * ink.dip (lane B4): the quill dipping into the inkwell. A glassy tick of the nib on the rim
     * (5.2 kHz partial, 90 ms ring), then a small wet "plip": a fast falling resonance 1.4 kHz →
     * 520 Hz with a breath of filtered noise, and a quiet second tick as it lifts out.
     * @param {any} rng @param {any} ctx @param {any} p
     */
    'ink.dip'(rng, ctx, p) {
      const sr = ctx.sampleRate, sig = silence(sr, p.ms + 30);
      click(sig, sr, rng, { ms: 1.2, aboveHz: 6000, amp: 0.35 });
      partial(sig, sr, { hz: 5200 * rng.jitter(1, 0.03), amp: 0.28, decayMs: 90, attackMs: 0.3 });
      partial(sig, sr, { hz: 7900 * rng.jitter(1, 0.03), amp: 0.08, decayMs: 50, attackMs: 0.3 });
      const at = ms2n(sr, 70);
      partial(sig, sr, { hz: t => 1400 * Math.pow(520 / 1400, Math.min(1, t / 0.07)), amp: 0.32, decayMs: 70, attackMs: 2, start: at });
      noiseBand(sig, sr, rng, { ms: 90, hz: expSweep(2200, 900), q: 2, attackMs: 4, shape: 'hann', amp: 0.06, start: at });
      const lift = ms2n(sr, p.ms * 0.8);
      click(sig, sr, rng, { ms: 1, aboveHz: 6500, start: lift, amp: 0.12 });
      partial(sig, sr, { hz: 5400, amp: 0.07, decayMs: 40, start: lift });
      filter(sig, sr, 'lowpass', 11000, 0.7);
      return toBuffer(ctx, edges(sig, sr, 2));
    },
  },
  ranges: { 'ink.dip': [220, 380] },
  mix: {
    'ink.dip': { bus: 'ui', gain: -20, event: 'ink:dip', voices: 2, minGapMs: 120, ms: 260 },
  },
};
