// @ts-check
/** Lane R2P tunables (WP-02 lane P: the Pot, the camera, the surfaces). Every number says who asked for it. */
const C = {
  /** Items 60, 61, 81: the owner's chalice GLBs (assets/build/chalice/, written by tools/process-assets.mjs --chalice). */
  chalice: {
    /** the GLB is 48.3 units tall (metres); scaled so it stands this tall (cm): its bowl (r 11.8) stays inside the carved ring (r 15) (lane P) */
    heightCm: 34,
    /** the GLB's own height in its units (the profile of chalice_<n>p.glb; tests check it) */
    sourceHeight: 0.4831,
    /** the bowl, the stem and the arches in the GLB's units (measured from the mesh; lane P) */
    bowl: { floorY: 0.4335, rimY: 0.483, innerR: 0.097, outerR: 0.169, liquidY: 0.4665, liquidR: 0.092 },
    /** (measured from chalice_4p.glb: a central well to y 0.4335, a dish at 0.461 out to r 0.085, the wall up to the rim at 0.483) */
    stem: { y0: 0.105, y1: 0.355, r: 0.034 },
    /** the door glow's mask (px) rasterised from the arch mesh, and how deep counts as the opening (0 = back wall, 1 = frame face) */
    maskPx: [64, 96], openingDepth: 0.45,
    /** a door with no seat this hand dims its arch (×) instead of leaving a hole in the base */
    noDoorDim: 0.18,
    /** arch i must land within this of its seat's angle (degrees), else it is matched by nearest angle and reported */
    matchTolDeg: 2,
  },
  /** Item 62: your spark into your arch (ms and multipliers; lane P) */
  entry: {
    flyMs: 520, receiveMs: 700, swellMs: 1600, spiralMs: 1500,
    /** the arch's glow while it receives (× its open glow) */
    glowPeak: 3.2,
    /** the beat's lighting: exposure × and bloom strength + at the peak; the door light's intensity */
    exposureX: 1.85, bloomAdd: 1.2, doorLight: 900, doorLightRange: 110,
  },
  /** Item 63: chalice mode (lane P) */
  mode: {
    /** your whole screen maps onto this patch of the bowl's inner wall: angle span (deg) and height span (0 floor … 1 rim) */
    patchDeg: 70, patchH: [0.72, 0.97],
    /** the pointer's ghost while captured */
    cursorOpacity: 0.5,
    /** the way out: hold the pointer in the bottom band of the screen this long (ms) and the spark runs down and out */
    exitBand: 0.1, exitHoldMs: 450,
    /** WP-04 item 4: the screen's bottom edge counts as out (this share of the height, or the pointer leaving
     * the window downward); after leaving, the card's band (bottom `cardShare`) ignores the pointer this long */
    edgeShare: 0.02, cardShare: 0.1, cardQuietMs: 1000,
    /** a stir every this many ms of movement (sent as potTouch; the server allows 15/s) */
    touchGapMs: 90,
    /** WP-05 item 103 (the owner: "rescales your whole-screen mouse travel into slow, small movement inside the bowl,
     *  in proportion to the bowl's size"): one screen (its smaller side) of travel moves the point `gain` bowl
     *  radii; past `soft` of the radius the rim pushes back (pot/bowl-map.js) */
    gain: 1.1, soft: 0.72,
    /** the way out: disc units of sustained push past the NEAR rim to leave, and how fast an unfinished pull fades */
    pullNeed: 0.45, pullDecayMs: 700,
    /** the visible cursor: at `cursorOpacity` while the spark spins up, held this long after, then fades out */
    ghostHoldMs: 1200, ghostFadeMs: 800,
    /** a real pointer pinned at a screen edge keeps moving the point this fast (px/s) for this long */
    edgeDriftPxPerS: 600, edgeDriftMs: 2500,
    /** the entry's camera blend: the view leans in this many zoom units toward the bowl, and back on leaving */
    leanZoom: 14,
    /** WP-08 item 114: no pointer lock, ever. The real pointer stays free; while it is inside this screen region round
     *  the chalice (an ellipse: share of the smaller screen side, centred on the bowl) your spark shows on the liquid
     *  at the matching bowl point; out of it (or Esc, your turn, the ante step, the showdown) the spark comes home.
     *  `mapShare` of the region maps onto the whole bowl (the rest is the rim, so the spark rides the rim first). */
    region: { rx: 0.30, ry: 0.22, minPx: 150, mapShare: 0.78 },
    /** WP-09 item 120 (the owner: "leaving the chalice is only a quick move down"): a flick counts when the pointer, on the
     *  table, travels down at least `minPx` (or `minShare` of the screen height, the larger) within `ms`, at least
     *  `ratio` times as far down as sideways */
    flick: { ms: 150, minPx: 100, minShare: 0.16, ratio: 1.8 },
  },
  /** Item 64: the Pensieve (lane P) */
  pensieve: { motes: 160, touchLife: 2600, touches: 16, clickK: 1, moveK: 0.3,
    /** WP-05 item 103 (the owner: "the liquid reacts much less than now: slow movements"): every touch's whirl, ring and
     *  flash × gain; the ring runs out this much slower; the touch's life × lifeX (a longer, gentler fade) */
    gain: 0.38, ringSpeed: 0.55, lifeX: 1.35, stirGain: 0.45 },
  /** Items 53–55: scroll zoom (lane P) */
  zoom: {
    /** wheel pixels per zoom unit (one mouse notch ≈ 100 px ≈ 6 units) */
    pxPerUnit: 16,
    min: -60, max: 100,
    /** the distance factor at zoom 0 (your whole section), 100 (one coin: ~7 cm in view) and −60 (far out) */
    distAt0: 0.62, distAt100: 0.07, distAtMin: 1.55,
    /** easing toward the target (per second) */
    followPerS: 7,
    /** how far the aim follows the mouse at full zoom (0–1 of the way to the point under it) */
    followMouse: 1,
  },
  /** Items 56–59: hyper zoom (lane P) */
  hyper: {
    holdMs: 3000, gapMs: 260,
    /** WP-09 item 131: zoom units past 100 over which the look-along view comes in (continuous, no strain) */
    spanUnits: 40,
    /** at 100, scrolling only bends the view by this much (visible strain) until it breaks */
    strainUnits: 6,
    pitchDropDeg: 45, orbitDeg: 45,
    /** the look-along camera: distance from the point (cm) and its height (cm) */
    dist: 62, fovDeg: 34, minHeight: 9,
    enterMs: 1100,
    /** the real table edge: the star scaled out (×) past the mat's points; nook depth */
    edgeScale: 1.32, edgeHeightCm: 6,
  },
  /** WP-03 (checker 15 / 77 / I-12): the drawn name's carve: the box's height cap (cm), normal strength
   *  (round 1: 0.55), the lit rim (emissive), and the smallest capital height (cm) a layout aims for */
  carve: { maxHeightCm: 13, arcFrac: 0.92, depth: 1.0, rim: 0.55, minLetterCm: 2.2 },
  /** WP-03 (checker I-10): washes are a rim tint round each section (cm wide; the inner fill 0–1), with a
   *  one-line legend the first few times a player sees one */
  washRim: { widthCm: 4.5, fill: 0, legendTimes: 3, legendMs: 5200,
    /** WP-04 item 5: your own section's rim: this share of the width, this share of the strength (and so of its glow) */
    ownWidth: 0.5, ownStrength: 0.7 },
  /** WP-03 (checker 15 / I-16): the draw slip sits over the chalice's stem, never over the top seat */
  slip: { h: 74, maxW: 0.34 },
  /** Item 67: the blue light on the right (the owner: every 30 s) */
  /** wave 2b row 10: the drawn stat's unfold (pot/reveal.js): how long it floats open, and the most the draw waits for it */
  reveal: { holdMs: 900, maxMs: 4200 },
  blue: { everyMs: 30_000, openMs: 900, holdMs: 2600, closeMs: 1100, intensity: 1.6, colour: '#7fa6ff', firstMs: 6000, wipeFrameMs: 80 }, // WP-06 item 2: the soft wipe at 12.5 fps (was 30): ≈ +0.5 redraws/s over its 30 s cycle
  /** Item 68: switching table material */
  swap: { pullMs: 900, tossMs: 650, unfoldMs: 1100, gridN: 48, /** WP-04 item 6: the longest a change waits for the show */ deferMaxMs: 20_000 },
  /** Items 69–75: the drawable background: the whole background plane (cm; lane A4's 420 × 320) */
  surfaceRect: { x0: -210, y0: -160, w: 420, h: 320 },
  /** a press must move this far (px) before it draws (a plain click stays a click) */
  dragPx: 6,
  /** Items 69–72: black marble */
  marble: {
    /** brighter and slower (69): the stone's churn and its brightness against round 1 */
    churnSpeed: 0.000016, brightness: 1.35,
    /** the four layers: speed (per ms) and strength; lower pair almost still, upper pair mouse-reactive */
    layers: [
      { kind: 'smoke', speed: 0.000006, k: 0.38 },
      { kind: 'outline', speed: 0.000006, k: 0.3 },
      { kind: 'smoke', speed: 0.00003, k: 0.5 },
      { kind: 'outline', speed: 0.00003, k: 0.55 },
    ],
    /** the fluid field (ping-pong, px) and its decay per second */
    fieldPx: 256, fieldDecayPerS: 0.35, pull: 1.0,
    /** drawing: ink canvas (px) over the part of the background the camera can see (`rect`, cm) */
    inkPx: 1280,
  },
  /** Items 73–75: wood carving */
  wood: {
    carvePx: 1280, carveRadiusCm: 0.5,
    /** item 74: held this long on one spot (within holdRadiusCm) the wood parts */
    partAfterMs: 10_000, holdRadiusCm: 1.2,
    /** item 75: the parting's tip follows the mouse with this spring (per s) and max speed (cm/s) */
    followPerS: 2.2, maxCmPerS: 6,
    /** the parting's width (cm) and jaggedness */
    partWidthCm: 0.9, jag: 0.55,
  },
  /** WP-05 item 96: the showdown: each seat's strike (a second flicker after flickerMs), the beat after it,
   *  the churn after the spin-up, the verdict's hold, the scene's kick, and when the magnet starts after the slam */
  showdown: { flickerMs: 260, strikeMs: 620, churnMs: 900, verdictHoldMs: 3400, kickMs: 1100, magnetAfterMs: 650 },
  /** WP-08 (round 4) items 105, 109, 110, pile count: the drawn stat on the chalice, the showdown's numbers, the coins' flight */
  round4: {
    /** the stat's name, big on the chalice: held this long (≥ 2.5 s), then it settles small for the rest of the hand */
    statHoldMs: 2800,
    /** the showdown: sparks out to every seat this far apart, the calculating beat, the numbers this far apart, then the winner */
    sparkGapMs: 110, calcMs: 1100, valueGapMs: 260, winnerAfterMs: 650, magnetAfterMs: 1300,
    /** the coins' flight from the chalice to each winner's bank: per coin, the spread of starts, the most coins drawn */
    flightMs: 1300, flightSpreadMs: 1000, maxCoins: 42, arcCm: 24,
  },
  /** WP-04 item 7: the hidden number panels' edge: a soft shoulder this wide (cm) */
  hiddenPanel: { edgeCm: 1.3 },
  /** WP-04 item 1 (idle ≈ 5 redraws/s): your hand's own motion wakes the stage only once it has moved this many px on screen */
  idle: {
    /** WP-06 item 2: a wake tail that only a game event or a table setter started draws at most every this many ms */
    softTailMs: 33,
    handWakePx: 1.5,
    /** WP-04 item 8: the gauntlet's on-screen test: a sphere this big round the hand bone (cm) */
    handSphereCm: 40,
    /** a spark in the bowl circles this long, then eases to a hover over orbitSettleMs */
    orbitSettleAfterMs: 4000, orbitSettleMs: 1800,
    /** the pot's rough number trembles as a line boil, this many steps a second (fx/rough.js) */
    boilFps: 5, // WP-05 pass 2: idle ≈ 5/s with a number shown (the ante step's countdown)
    /** the signs: a swing under signRestRad (rad) rests; under signTailRad it is damped at signTailDamping /s */
    signRestRad: 0.012, signTailRad: 0.04, signTailDamping: 6,
  },
};
export default C;
