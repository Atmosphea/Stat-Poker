// @ts-check
/**
 * Lane R1-S (WP-01 Round 1) tunables. Every number says who asked for it.
 */
const R1S = Object.freeze({
  /** item 15 (the owner: "the drawn stat's name carves into the velvet, big, as the main event of the draw") */
  carve: Object.freeze({
    /** the carved band around the chalice: from just outside the spark ring to before the deboss panel, cm */
    r0: 16.5,
    r1: 30.5,
    /** share of each section's arc the name may use (the rest keeps it off the brass dividers) */
    arcFrac: 0.86,
    /** the carve spreads from the middle out over this long, and lifts over liftMs */
    pressMs: 1_100,
    liftMs: 700,
    /** how deep it reads (normal strength) vs the small panel's 0.35: bigger letters, deeper cut */
    depth: 0.55,
    /** how long the draw dwells on the carve before the numbers press (the main beat) */
    beatMs: 1_400,
  }),
  /** item 78 (the owner, addendum: "call, check and fold are big, obvious and debossed into the mat") */
  buttons: Object.freeze({
    /** the rings' gilding: 3 % (table.md) was invisible; now plainly gold */
    gildOpacity: 0.55,
    /** ridge height, cm (was 0.05) */
    raise: 0.14,
    /** the fold ring: a wide, deep ridge (was 0.3 cm wide) */
    foldWidth: 0.55,
    /** the labels: pressed-in, near black, filling the button (check: × r across; fold: its own "Fold") */
    labelOpacity: 0.88,
    checkLabelW: 1.85,
    foldLabelW: 1.7,
    labelColour: '#140806',
    /** the gilt glows a little so it reads on dark cloth */
    gildGlow: '#4a2e06',
  }),
  /** addendum item 76 (the owner: "the circle around the chalice is the physical threshold; your part of it is a slice
   *  the size of your star section. Keep it visible through the payout") */
  threshold: Object.freeze({
    /** the lit band over the gold spark ring, cm either side of it */
    halfWidthCm: 0.45,
    colour: '#ffcf6a',
    /** always faintly there; full through the showdown, the payout and the tally */
    restOpacity: 0.28,
    showOpacity: 0.95,
    fadeMs: 400,
  }),
  /** item 17 (the owner: keep the ring and velvet on screen through the payout) */
  payout: Object.freeze({
    /** the settle-up whiteboard waits for the last payout to finish, plus this long on the table */
    tableHoldMs: 2_500,
  }),
  /** item 27 (the owner: a spotlight over a seat's section; gauntlets in it shimmer; brighter with more money) */
  spotlight: Object.freeze({
    /** cm above the table, and the cone's half-angle */
    heightCm: 140,
    angleDeg: 13,
    /** WP-03 item 27: how much of the lamp-to-mat height the visible beam covers (it ends in the air above the table) */
    beamShare: 0.55,
    /** intensity range: the poorest seat at the table → min, the richest → max */
    minIntensity: 70_000,
    maxIntensity: 240_000,
    /** warm stage-light colour */
    colour: '#ffe2a8',
    /** gauntlet shimmer: emissive pulse strength and period */
    shimmer: 0.35,
    shimmerMs: 900,
    /** fade in/out */
    fadeMs: 350,
  }),
});
export default R1S;
