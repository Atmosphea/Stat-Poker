// @ts-check
// Lane R2G's sound recipes (WP-02 wave 2b, task 2): one per spark release (shared/config.js
// RELEASES), each its own character, and about as long as its animation (client/config/r2g.js
// release.anims). Played by client/lanes/r2g.js on `release:play` (its `anim`), so `event: null`.
//
//   release.pressure     a held breath of steam, then a sharp pop and a ring of air
//   release.doorway      a latch clicks, a door swings (a short airy glide), a soft knock shut
//   release.telescope    brass tubes sliding out: three rising detent clicks over a whirr
//   release.fallaway     a long falling whistle and a distant thump
//   release.knuckleWave  five knuckle taps rippling left to right on plate, a little brighter each
//   release.iris         a shutter: a fast whirring spiral up, closing on a tiny bell
//   release.clockwork    an escapement: even ticks and tocks, a spring winding, a chime
//   release.molten       a low bubbling glow, hiss, and a slow heavy drip
import { silence, partial, noiseBand, crackle, filter, toBuffer, expSweep, ms2n, edges, modal, fmBell, click } from '../../kit/audio/blocks.js';

/** @type {Record<string, (rng: any, ctx: any) => AudioBuffer>} */
export const recipes = {
  /** ~0.9 s. @param {any} rng @param {any} ctx */
  'release.pressure'(rng, ctx) {
    const sr = ctx.sampleRate, sig = silence(sr, 900);
    noiseBand(sig, sr, rng, { ms: 520, hz: expSweep(900, 2600), q: 1.4, attackMs: 380, decayMs: 160, amp: 0.4, color: 'pink' });
    click(sig, sr, rng, { start: ms2n(sr, 520), amp: 0.9, aboveHz: 1800, ms: 8 });
    partial(sig, sr, { hz: t => 140 - 60 * Math.min(1, t / 0.15), amp: 0.7, decayMs: 220, attackMs: 2, start: ms2n(sr, 520) });
    noiseBand(sig, sr, rng, { ms: 340, hz: expSweep(3200, 600), q: 0.8, attackMs: 2, decayMs: 340, amp: 0.35, start: ms2n(sr, 524) });
    return toBuffer(ctx, edges(sig, sr, 6), { peak: 0.7 });
  },
  /** ~0.82 s. @param {any} rng @param {any} ctx */
  'release.doorway'(rng, ctx) {
    const sr = ctx.sampleRate, sig = silence(sr, 820);
    modal(sig, sr, rng, { hz: 2100, ratios: [1, 2.7, 4.1], amps: [0.6, 0.3, 0.15], decaysMs: [60, 40, 25], amp: 0.5 });
    noiseBand(sig, sr, rng, { ms: 460, hz: expSweep(500, 1400), q: 2.2, attackMs: 120, decayMs: 460, amp: 0.35, color: 'pink', start: ms2n(sr, 60) });
    partial(sig, sr, { hz: t => 220 + 90 * Math.min(1, t / 0.4), amp: 0.12, decayMs: 420, attackMs: 80, start: ms2n(sr, 60) });
    partial(sig, sr, { hz: 95, amp: 0.6, decayMs: 160, attackMs: 2, start: ms2n(sr, 600) });
    noiseBand(sig, sr, rng, { ms: 120, hz: 380, q: 1, attackMs: 1, decayMs: 120, amp: 0.3, start: ms2n(sr, 600), color: 'pink' });
    return toBuffer(ctx, edges(sig, sr, 6), { peak: 0.65 });
  },
  /** ~0.86 s. @param {any} rng @param {any} ctx */
  'release.telescope'(rng, ctx) {
    const sr = ctx.sampleRate, sig = silence(sr, 860);
    noiseBand(sig, sr, rng, { ms: 700, hz: expSweep(1200, 3800), q: 4, attackMs: 40, decayMs: 700, amp: 0.25 });
    for (const [i, hz] of [1320, 1760, 2350].entries())
      modal(sig, sr, rng, { hz, ratios: [1, 2.4, 3.8], amps: [0.6, 0.25, 0.1], decaysMs: [90, 50, 30], start: ms2n(sr, 140 + i * 210), amp: 0.45 });
    fmBell(sig, sr, { hz: 2637, ratio: 1.41, index: 0.5, decayMs: 260, start: ms2n(sr, 600), amp: 0.18 });
    return toBuffer(ctx, edges(sig, sr, 6), { peak: 0.65 });
  },
  /** ~1.1 s. @param {any} rng @param {any} ctx */
  'release.fallaway'(rng, ctx) {
    const sr = ctx.sampleRate, sig = silence(sr, 1100);
    partial(sig, sr, { hz: t => 1900 * Math.pow(0.18, Math.min(1, t / 0.85)), amp: 0.3, decayMs: 900, attackMs: 30 });
    noiseBand(sig, sr, rng, { ms: 850, hz: expSweep(3000, 500), q: 3, attackMs: 30, decayMs: 850, amp: 0.2 });
    partial(sig, sr, { hz: t => 62 - 18 * Math.min(1, t / 0.2), amp: 0.75, decayMs: 240, attackMs: 3, start: ms2n(sr, 860) });
    noiseBand(sig, sr, rng, { ms: 200, hz: 240, q: 0.9, attackMs: 2, decayMs: 200, amp: 0.3, start: ms2n(sr, 860), color: 'pink' });
    filter(sig, sr, 'lowpass', 4200, 0.7);
    return toBuffer(ctx, edges(sig, sr, 8), { peak: 0.6 });
  },
  /** ~0.94 s. @param {any} rng @param {any} ctx */
  'release.knuckleWave'(rng, ctx) {
    const sr = ctx.sampleRate, sig = silence(sr, 940);
    for (let i = 0; i < 5; i++)
      modal(sig, sr, rng, { hz: 880 * Math.pow(1.12, i) * rng.jitter(1, 0.02), ratios: [1, 2.76, 5.4], amps: [0.7, 0.3, 0.12], decaysMs: [140, 70, 35], start: ms2n(sr, 60 + i * 110), amp: 0.32 + 0.05 * i });
    noiseBand(sig, sr, rng, { ms: 600, hz: 2400, q: 1.6, attackMs: 200, decayMs: 600, amp: 0.08, start: ms2n(sr, 60) });
    return toBuffer(ctx, edges(sig, sr, 6), { peak: 0.6 });
  },
  /** ~0.86 s. @param {any} rng @param {any} ctx */
  'release.iris'(rng, ctx) {
    const sr = ctx.sampleRate, sig = silence(sr, 860);
    partial(sig, sr, { hz: t => 300 + 2200 * Math.min(1, t / 0.55) ** 2, amp: 0.2, decayMs: 600, attackMs: 40 });
    crackle(sig, sr, rng, { ratePerSec: 160, ms: 560, aboveHz: 2500, amp: 0.25 });
    noiseBand(sig, sr, rng, { ms: 560, hz: expSweep(700, 5000), q: 5, attackMs: 60, decayMs: 560, amp: 0.2 });
    fmBell(sig, sr, { hz: 3136, ratio: 2.76, index: 0.9, decayMs: 300, start: ms2n(sr, 570), amp: 0.3 });
    return toBuffer(ctx, edges(sig, sr, 6), { peak: 0.6 });
  },
  /** ~1.0 s. @param {any} rng @param {any} ctx */
  'release.clockwork'(rng, ctx) {
    const sr = ctx.sampleRate, sig = silence(sr, 1000);
    for (let i = 0; i < 6; i++)
      click(sig, sr, rng, { start: ms2n(sr, 40 + i * 120), amp: 0.55, aboveHz: i % 2 ? 2400 : 3400, ms: 5 });
    crackle(sig, sr, rng, { ratePerSec: 220, ms: 300, aboveHz: 4000, amp: 0.12, start: ms2n(sr, 120) });
    fmBell(sig, sr, { hz: 1568, ratio: 3.01, index: 1.2, decayMs: 260, start: ms2n(sr, 760), amp: 0.3 });
    fmBell(sig, sr, { hz: 2093, ratio: 3.01, index: 1.0, decayMs: 220, start: ms2n(sr, 790), amp: 0.2 });
    return toBuffer(ctx, edges(sig, sr, 5), { peak: 0.6 });
  },
  /** ~1.3 s. @param {any} rng @param {any} ctx */
  'release.molten'(rng, ctx) {
    const sr = ctx.sampleRate, sig = silence(sr, 1300);
    partial(sig, sr, { hz: t => 48 + 6 * Math.sin(t * 9), amp: 0.5, decayMs: 1200, attackMs: 300 });
    for (let i = 0; i < 6; i++)
      partial(sig, sr, { hz: t => (160 + rng.range(0, 140)) * (1 + 1.4 * t), amp: 0.18, decayMs: 90, attackMs: 6, start: ms2n(sr, 80 + i * 130 + rng.range(0, 40)) });
    noiseBand(sig, sr, rng, { ms: 900, hz: 5200, q: 0.7, type: 'highpass', attackMs: 200, decayMs: 900, amp: 0.12 });
    partial(sig, sr, { hz: t => 420 - 260 * Math.min(1, t / 0.12), amp: 0.5, decayMs: 200, attackMs: 3, start: ms2n(sr, 1020) });
    filter(sig, sr, 'lowpass', 3000, 0.7);
    return toBuffer(ctx, edges(sig, sr, 10), { peak: 0.6 });
  },
};

/** expected take length, ms */
export const ranges = {
  'release.pressure': [900, 950], 'release.doorway': [820, 870], 'release.telescope': [860, 910], 'release.fallaway': [1100, 1150],
  'release.knuckleWave': [940, 990], 'release.iris': [860, 910], 'release.clockwork': [1000, 1050], 'release.molten': [1300, 1350],
};

/** audio-mix.json entries: `event: null` because client/lanes/r2g.js plays them on `release:play`. */
export const mix = Object.fromEntries(Object.keys(recipes).map(k => [k, { bus: 'magic', gain: -18, gainIsPeak: true, event: null, voices: 2, minGapMs: 200, note: `G wave 2b: the spark's ${k.slice(8)} release` }]));

export default { recipes, ranges, mix };
