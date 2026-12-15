// @ts-check
// Lane B3's tunable numbers, merged by client/config/index.js as `config.lanes.b3`. Owned by lane B3.
// Every value gets a comment saying who asked for it (global-rules.md "Config for numbers").
export default {
  /** lane B3: when the next hand starts while the last one's ending still plays, its remaining beats run at this fraction of their time */
  hurry: 0.25,
  draw: {
    /** b3-show.md item 1: the bowl's sparks swirl faster (0.6 s) and shoot up out of the top (0.4 s) */
    swirlMs: 600, shootMs: 400,
    /** … the signs swing out on their chains with the stat name (0.8 s) */
    signsMs: 800,
    /** … the stat name presses into every deboss panel (A5's press is 600 ms; the beat is 700) */
    nameMs: 700,
    /** … then the numbers (the press, and the rest of the 3.2 s) */
    numberMs: 700,
    /** item 2: Seek mode, your card rises by itself for 2.5 s with the drawn stat underlined */
    cardMs: 2500,
    /** item 10: reduced motion, the draw is a 0.6 s fade of the signs and the deboss */
    reducedMs: 600,
  },
  void: {
    /** item 3: the engraving burns off the signs and the deboss lifts, 0.9 s */
    ms: 900,
    /** the burn's glow on the sign plates (emissive, kit ember orange) */
    burnColour: '#ff6a1a', burnPeak: 1.6,
  },
  showdown: {
    /** item 4: about 2.4 s; the Pot spins 1.2 s (A4's spin-up is 1.2 s) */
    ms: 2400, spinMs: 1200,
    /** the signs swing harder (A4's swing energy 0–1) */
    swing: 1,
    /** the gilded edge round the winning deboss: cm outside the 16 × 5 cm panel, line width, colour */
    gildPadCm: 0.45, gildWidthCm: 0.28, gildColour: '#e8b64a', gildMs: 450,
  },
  payout: {
    /** item 5: each pot's amount shows over the bowl first (rough number) */
    amountMs: 700,
    /** … every coin on the table slides to the winner in 1.1 s */
    slideMs: 1100,
    /** the slide's stagger between coins (ms; capped so 100 coins still land inside the beat) */
    staggerMs: 12, staggerMaxMs: 450,
    /** a pause between pots */
    gapMs: 250,
    /** reduced motion: the slide is quick */
    reducedSlideMs: 300,
  },
  tally: {
    /** item 6: tally marks for 1.6 s with tally.scratch per mark, at most 12 sounds */
    ms: 1600, maxSounds: 12,
    /** the button crown slides to the next door (700 ms, as A4's crown move: wave 2b row 29) */
    crownMs: 700,
    /** debosses lift (500 ms) and washes clear */
    liftMs: 500,
  },
  cashOut: {
    /** item 7: after 5 minutes (a player gone that long, shared/flow.js FORCE_MS) the host's bar reads "Force" */
    forceAfterMs: 5 * 60_000,
    /** … and needs a 1 s hold */
    holdMs: 1000,
  },
  replay: {
    /** item 8: the whiteboard replay, 10 s, grouped into at most 12 beats */
    ms: 10_000, maxBeats: 12,
    /** the whiteboard slides over the table */
    slideMs: 600,
    /** arrow widths: thinnest and thickest stroke (px), for the smallest and largest transfer */
    minStroke: 1.5, maxStroke: 9,
    /** marker colours (rough.js strokes); one per seat round the circle, then the arrows */
    ink: '#1d3f8f', names: '#222', ghost: 'rgba(60,60,80,0.07)',
  },
  settle: {
    /** item 9: each payment line stamped in huge red ink one after another (the kit's big stamp, 160 + 120 ms) */
    stampGapMs: 420,
    /** at most this many stamp sounds (long lists stay quiet after) */
    maxStampSounds: 10,
  },
};
