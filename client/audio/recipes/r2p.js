// @ts-check
// Lane R2P's sound recipes (WP-02 lane P). Shape: { recipes, ranges, mix } like every lane's file;
// played by lane P's modules (event: null). Merged by client/audio/recipes/index.js.
//
//   door.far.open / door.far.close  item 67: a heavy door somewhere off to the right, far away
//                                   (low creak glide, latch, the room's tail); the blue light's wipe
//   chalice.receive                 item 62: the arch taking your spark (a deep swell, a bright bloom)
//   chalice.stir                    items 63, 64: a touch in the Pensieve (a soft liquid shimmer)
//   cloth.pull / cloth.toss         item 68: the old cloth dragged in, the new one thrown and unfolding
//   wood.carve / wood.split         items 73–75: a blade in wood; the grain giving way
import { silence, partial, noiseBand, crackle, filter, toBuffer, expSweep, ms2n, edges, modal, fmBell, room } from '../../kit/audio/blocks.js';

const BL = { roomSmallMs: 380, roomHallMs: 1600 };

export const recipes = {
  /** item 67, ~1.6 s: a far door swinging open: a low wooden creak gliding up, a latch, a big room. @param {any} rng @param {any} ctx */
  'door.far.open'(rng, ctx) {
    const sr = ctx.sampleRate, sig = silence(sr, 1500);
    // wave 2b (listened): the hinge's creak carries it (a laptop speaker drops everything under ~150 Hz);
    // the door's low body is only under it
    partial(sig, sr, { hz: t => 110 + 50 * Math.min(1, t / 0.9) + 5 * Math.sin(t * 40), amp: 0.1, decayMs: 1100, attackMs: 180 });
    partial(sig, sr, { hz: t => 300 + 160 * Math.min(1, t / 0.9) + 14 * Math.sin(t * 31), amp: 0.07, decayMs: 950, attackMs: 200 });
    noiseBand(sig, sr, rng, { ms: 1100, hz: expSweep(480, 1050), q: 3, attackMs: 200, decayMs: 1100, amp: 1.0, color: 'pink' });
    crackle(sig, sr, rng, { ratePerSec: 42, ms: 1000, aboveHz: 500, amp: 0.22 }); // the hinge's stick-slip
    modal(sig, sr, rng, { hz: 1350, ratios: [1, 2.3, 3.9], amps: [0.5, 0.25, 0.1], decaysMs: [90, 50, 30], start: ms2n(sr, 60), amp: 0.3 });
    filter(sig, sr, 'lowpass', 2600, 0.7);
    filter(sig, sr, 'highpass', 45, 0.7);
    return toBuffer(ctx, room(sig, sr, rng, 'hall', 0.7, BL), { peak: 0.6 });
  },
  /** item 67, ~1.4 s: the far door closing: a shorter creak down and a soft heavy thud. @param {any} rng @param {any} ctx */
  'door.far.close'(rng, ctx) {
    const sr = ctx.sampleRate, sig = silence(sr, 1200);
    // wave 2b (listened): a creak down and a wooden knock you hear on a laptop, a soft low thump under it
    partial(sig, sr, { hz: t => 420 - 150 * Math.min(1, t / 0.6), amp: 0.1, decayMs: 600, attackMs: 80 });
    noiseBand(sig, sr, rng, { ms: 600, hz: expSweep(950, 420), q: 3, attackMs: 60, decayMs: 600, amp: 0.9, color: 'pink' });
    crackle(sig, sr, rng, { ratePerSec: 40, ms: 560, aboveHz: 500, amp: 0.2 });
    partial(sig, sr, { hz: t => 75 - 20 * Math.min(1, t / 0.2), amp: 0.14, decayMs: 240, attackMs: 4, start: ms2n(sr, 640) });
    modal(sig, sr, rng, { hz: 300, ratios: [1, 2.15, 3.6], amps: [0.6, 0.35, 0.15], decaysMs: [160, 90, 50], start: ms2n(sr, 640), amp: 0.55 });
    noiseBand(sig, sr, rng, { ms: 200, hz: 420, q: 0.9, start: ms2n(sr, 640), attackMs: 2, decayMs: 200, amp: 0.55, color: 'pink' });
    filter(sig, sr, 'lowpass', 2200, 0.7);
    filter(sig, sr, 'highpass', 45, 0.7);
    return toBuffer(ctx, room(sig, sr, rng, 'hall', 0.75, BL), { peak: 0.6 });
  },
  /** item 62, ~1.1 s: a deep swell under a bright bloom as the arch takes the spark. @param {any} rng @param {any} ctx */
  'chalice.receive'(rng, ctx) {
    const sr = ctx.sampleRate, sig = silence(sr, 1100);
    // wave 2b (listened): the swell is heard in its octaves (220–340 Hz) with the deep one under it
    partial(sig, sr, { hz: t => 55 + 30 * Math.min(1, t / 0.7), amp: 0.11, decayMs: 1200, attackMs: 420 });
    partial(sig, sr, { hz: t => 220 + 120 * Math.min(1, t / 0.7), amp: 0.16, decayMs: 1100, attackMs: 420 });
    partial(sig, sr, { hz: t => 330 + 180 * Math.min(1, t / 0.7), amp: 0.08, decayMs: 1000, attackMs: 450 });
    noiseBand(sig, sr, rng, { ms: 900, hz: expSweep(400, 3200), q: 1.2, attackMs: 500, decayMs: 900, amp: 0.45, color: 'pink' });
    for (const [i, hz] of [988, 1319, 1976].entries()) fmBell(sig, sr, { hz, ratio: 2.01, index: 0.6, decayMs: 600, start: ms2n(sr, 420 + i * 70), amp: 0.22 });
    filter(sig, sr, 'highpass', 40, 0.7);
    return toBuffer(ctx, edges(sig, sr, 10), { peak: 0.7 });
  },
  /** items 63, 64, ~0.45 s: a soft liquid shimmer. @param {any} rng @param {any} ctx */
  'chalice.stir'(rng, ctx) {
    const sr = ctx.sampleRate, sig = silence(sr, 450);
    noiseBand(sig, sr, rng, { ms: 420, hz: expSweep(2600 * rng.jitter(1, 0.15), 900), q: 2.5, attackMs: 20, decayMs: 420, amp: 0.4 });
    fmBell(sig, sr, { hz: 1568 * rng.jitter(1, 0.05), ratio: 1.5, index: 0.4, decayMs: 300, amp: 0.15 });
    crackle(sig, sr, rng, { ratePerSec: 60, ms: 300, aboveHz: 5000, amp: 0.12 });
    return toBuffer(ctx, edges(sig, sr, 6), { peak: 0.6 });
  },
  /** item 68, ~0.9 s: cloth dragged across the table. @param {any} rng @param {any} ctx */
  'cloth.pull'(rng, ctx) {
    const sr = ctx.sampleRate, sig = silence(sr, 900);
    noiseBand(sig, sr, rng, { ms: 880, hz: expSweep(700, 1800), q: 0.9, attackMs: 120, decayMs: 880, amp: 0.6, color: 'pink', shape: 'hann' });
    crackle(sig, sr, rng, { ratePerSec: 90, ms: 700, aboveHz: 3000, amp: 0.1 });
    return toBuffer(ctx, edges(sig, sr, 8), { peak: 0.6 });
  },
  /** item 68, ~1.1 s: a cloth thrown, a whump as it lands, a flutter as it unfolds. @param {any} rng @param {any} ctx */
  'cloth.toss'(rng, ctx) {
    const sr = ctx.sampleRate, sig = silence(sr, 1100);
    // wave 2b (listened): the throw's whoosh, the cloth's soft slap and its flutter carry it; the whump is under
    noiseBand(sig, sr, rng, { ms: 380, hz: expSweep(600, 2200), q: 0.8, attackMs: 60, decayMs: 380, amp: 0.6, color: 'pink' });
    partial(sig, sr, { hz: 90, amp: 0.14, decayMs: 160, attackMs: 3, start: ms2n(sr, 380) });
    noiseBand(sig, sr, rng, { ms: 160, hz: 650, q: 0.7, start: ms2n(sr, 380), attackMs: 2, decayMs: 160, amp: 0.6, color: 'pink' });
    for (let i = 0; i < 6; i++) noiseBand(sig, sr, rng, { ms: 70, hz: 1500 * rng.jitter(1, 0.3), q: 1.5, start: ms2n(sr, 520 + i * 85), attackMs: 5, decayMs: 70, amp: 0.4 * (1 - i / 8), color: 'pink' });
    filter(sig, sr, 'highpass', 50, 0.7);
    return toBuffer(ctx, edges(sig, sr, 8), { peak: 0.6 });
  },
  /** items 73, 74, ~0.25 s: a blade cutting a groove in wood. @param {any} rng @param {any} ctx */
  'wood.carve'(rng, ctx) {
    const sr = ctx.sampleRate, sig = silence(sr, 250);
    noiseBand(sig, sr, rng, { ms: 230, hz: expSweep(2200 * rng.jitter(1, 0.1), 1500), q: 3, attackMs: 8, decayMs: 230, amp: 0.5 });
    crackle(sig, sr, rng, { ratePerSec: 260, ms: 200, aboveHz: 2500, amp: 0.25 });
    return toBuffer(ctx, edges(sig, sr, 4), { peak: 0.55 });
  },
  /** item 74, ~0.5 s: the grain splitting: dry cracks over a low groan. @param {any} rng @param {any} ctx */
  'wood.split'(rng, ctx) {
    const sr = ctx.sampleRate, sig = silence(sr, 520);
    // wave 2b (listened): dry cracks on top (the groan is a low bed, not the level)
    partial(sig, sr, { hz: t => 160 - 60 * Math.min(1, t / 0.4), amp: 0.08, decayMs: 420, attackMs: 20 });
    noiseBand(sig, sr, rng, { ms: 420, hz: expSweep(500, 260), q: 2, attackMs: 20, decayMs: 420, amp: 0.25, color: 'pink' });
    for (let i = 0; i < 5; i++) modal(sig, sr, rng, { hz: 1100 * rng.jitter(1, 0.3), ratios: [1, 2.6], amps: [0.6, 0.3], decaysMs: [40, 25], start: ms2n(sr, i * 70 + rng.next() * 40), amp: 0.5 });
    crackle(sig, sr, rng, { ratePerSec: 120, ms: 420, aboveHz: 1800, amp: 0.4 });
    filter(sig, sr, 'highpass', 50, 0.7);
    return toBuffer(ctx, edges(sig, sr, 6), { peak: 0.6 });
  },
  /** WP-05 item 96, ~1.8 s: the chalice reveals the highest number: a low boom, a rising shimmer, a bright bell chord, a long hall. @param {any} rng @param {any} ctx */
  'show.verdict'(rng, ctx) {
    const sr = ctx.sampleRate, sig = silence(sr, 1800);
    partial(sig, sr, { hz: t => 70 - 25 * Math.min(1, t / 0.5), amp: 0.2, decayMs: 900, attackMs: 6 });
    partial(sig, sr, { hz: t => 140 - 40 * Math.min(1, t / 0.5), amp: 0.1, decayMs: 700, attackMs: 6 });
    noiseBand(sig, sr, rng, { ms: 500, hz: expSweep(300, 4200), q: 1.1, attackMs: 8, decayMs: 500, amp: 0.55, color: 'pink' });
    for (const [i, hz] of [659, 988, 1319, 1760].entries()) fmBell(sig, sr, { hz: hz * rng.jitter(1, 0.004), ratio: 2.0, index: 0.7, decayMs: 1300, start: ms2n(sr, 40 + i * 35), amp: 0.2 });
    crackle(sig, sr, rng, { ratePerSec: 70, ms: 300, aboveHz: 2500, amp: 0.25 });
    filter(sig, sr, 'highpass', 38, 0.7);
    return toBuffer(ctx, room(sig, sr, rng, 'hall', 0.6, BL), { peak: 0.7 });
  },
};

export const ranges = { 'door.far.open': [1500, 4200], 'door.far.close': [1200, 4000], 'chalice.receive': [1100, 1200], 'chalice.stir': [450, 500], 'cloth.pull': [900, 950], 'cloth.toss': [1100, 1150], 'wood.carve': [250, 300], 'wood.split': [520, 600], 'show.verdict': [1800, 3400] };

/** audio-mix.json entries: gains are peaks in dB; `event: null` because lane P's modules play them. */
export const mix = {
  'door.far.open': { bus: 'ambience', gain: -26, gainIsPeak: true, event: null, note: 'P item 67: the blue light opens (a far door)' },
  'door.far.close': { bus: 'ambience', gain: -27, gainIsPeak: true, event: null, note: 'P item 67: the blue light closes' },
  'chalice.receive': { bus: 'magic', gain: -14, gainIsPeak: true, event: null, note: 'P item 62: your arch receives your spark' },
  'chalice.stir': { bus: 'magic', gain: -24, gainIsPeak: true, event: null, minGapMs: 120, voices: 3, note: 'P items 63–64: a touch in the Pensieve' },
  'cloth.pull': { bus: 'paper', gain: -18, gainIsPeak: true, event: null, note: 'P item 68: the old cloth pulled in' },
  'cloth.toss': { bus: 'paper', gain: -17, gainIsPeak: true, event: null, note: 'P item 68: the new cloth tossed in' },
  'wood.carve': { bus: 'paper', gain: -24, gainIsPeak: true, event: null, minGapMs: 90, voices: 2, note: 'P item 73: carving the wood' },
  'wood.split': { bus: 'paper', gain: -20, gainIsPeak: true, event: null, minGapMs: 400, note: 'P item 74: the wood parts' },
  'show.verdict': { bus: 'magic', gain: -13, gainIsPeak: true, event: null, note: 'P WP-05 item 96: the chalice reveals the highest number' },
};

export default { recipes, ranges, mix };
