// @ts-check
// Lane B2's tunable numbers, merged by client/config/index.js as `config.lanes.b2`. Owned by lane B2.
// Every value gets a comment saying who asked for it (global-rules.md "Config for numbers").
// Units: cm, ms, degrees. Numbers the owner gave live in shared/config.js (TABLE, TIMING); they are used from there.
export default {
  select: {
    /** the owner, table.md "Selecting": selected coins turn 50% clear with an orange rim (#ff8a2a) */
    opacity: 0.5, rim: '#ff8a2a',
    /** B2: a press must land within this of a tower's standing column, measured along the pointer's ray (cm) to pick it up; and the drag must start going down by this much (px) before it counts */
    pickReachCm: 1.7, dragStartPx: 3,
    /** B2: held coins float this high above the mat (cm), stacked from the hand's fingertip */
    holdLiftCm: 1.6,
  },
  gauntlet: {
    /** the owner, table.md "Selecting": the pinch gap = stack height + 0.4 cm, up to 6 cm */
    gapExtraCm: 0.4, gapMaxCm: 6,
    /** the owner, table.md "Holding": the wrist dips 0.5° a coin, up to 10° */
    dipDegPerCoin: 0.5, dipMaxDeg: 10,
    /** B2: how much the index finger uncurls per cm of gap (deg of curl per cm) — the pinch pose's thumb stays put */
    openDegPerCm: 14,
    /** B2: how quickly the hand follows the stack (1/s) */
    follow: 14,
  },
  throw: {
    /** B2: a thrown coin leaves the hand this high (cm), tilted a little, spinning */
    releaseZ: 2.6, tiltDeg: 12, spinRadS: 14,
    /** B2: stacks thrown at once fan out sideways by this much (cm) so they do not start inside each other */
    fanCm: 0.9, stackGapCm: 0.12,
    /** B2: a released stack with almost no speed is set down gently instead of thrown (cm/s) */
    setDownBelowCmS: 6,
  },
  physics: {
    /** B2: cm/s² (9.8 m/s²) */
    gravity: 980,
    /** B2: bronze/silver/gold on cloth: friction and bounce, linear/angular damping, and when a coin counts as asleep */
    friction: 0.55, restitution: 0.28, linearDamping: 0.45, angularDamping: 0.7, sleepSpeed: 3.5, sleepTimeS: 0.22,
    /** B2: fixed step (s) and sub-steps per frame at most */
    step: 1 / 60, maxSub: 1,
    /** B2: sides of the coin cylinders (cheap, still round enough) */
    sides: 6,
    /** B2: constraint-solver passes a step (cannon's default is 10; coins only need to stack and settle) */
    solverIterations: 6,
    /** B2: a coin still moving after this long is put to rest where it is (ms) */
    maxFlightMs: 3800,
    /** B2: a coin falls off the table when below this (cm) and is put back on the mat */
    floorZ: -5,
  },
  rest: {
    /** the owner, table.md "positions are sent at 1 mm and 1°": the grid every resting coin snaps to */
    stepCm: 0.1, stepDeg: 1,
    /** B2: sending resting positions waits this long after the last change (ms) */
    sendDebounceMs: 160,
    /** B2: coins of the same seat that overlap stack up: they count as touching when closer than this share of their radii */
    stackOverlap: 0.82,
    /** B2: a short drop for coins that other players threw (ms) and how high they fall from (cm) */
    dropMs: 220, dropFromCm: 2.2,
  },
  click: {
    /** the owner, table.md Check button: the glide takes 1.1 s, arcs 2 cm, coins 80 ms apart; blend is faster, wider, shorter delays */
    glideMs: 1100, glideArcCm: 2, glideGapMs: 80, glideSpreadCm: 1.2,
    blendMs: 700, blendArcCm: 2.6, blendGapMs: 40, blendSpreadCm: 3.2,
    /** the owner, table.md edge click: all at once, 70–140 cm/s, ±25°, spinning (shared/config.js TABLE) */
    flingSpinRadS: 22, flingMs: 520,
    /** B2: paid coins settle in front of the check button: at this distance from the Pot and this far to the side (cm), spread in a spiral (1.25 cm × √n, at most 9 cm out) so every client puts the same coin in the same place */
    settleD: 27.5, settleLat: -6, settlePerRingCm: 1.25, settleMaxR: 9,
    /** B2: a coin never starts a glide from a tower holding fewer than this many (lets 1-coin towers go) */
    minTower: 0,
  },
  change: {
    /** the owner, flow/task "Making change": change coins arc back from the pot to your towers in 0.6 s */
    ms: 600, arcCm: 5, gapMs: 45,
  },
  fold: {
    /** the owner, table.md "Fold": hold 0.6 s (shared/config.js TIMING.foldHoldMs); the keyboard hold is the same */
    holdMs: 600,
  },
  token: {
    /** B2: the all-in token, picked off the pedestal and thrown: it needs this many cm of drag to count as picked up; it lands anywhere in your throw zone */
    pickCm: 3.2,
    /** B2: how far above the pedestal the token floats while held (cm) */
    holdLiftCm: 1.8,
  },
  turn: {
    /** the owner, task item 11: the acting player's gilded border pulses warm, a 1.2 s cycle (shared/config.js has no entry) */
    cycleMs: 1200, breatheCycles: 2, colour: '#ffb347', minOpacity: 0.15, maxOpacity: 0.85, widthCm: 2.5, liftCm: 0.07,
  },
  payout: {
    /** B2: loose coins nobody collected (B3's payout) fade away this long after the payout event (ms) */
    clearAfterMs: 5200, fadeMs: 600,
    /** B2: the slide to a winner's towers (ms) when B2's own fallback does it */
    slideMs: 900,
  },
  keyboard: {
    /** B2: a held Space or Enter on the fold button counts as the 0.6 s hold */
    foldHoldMs: 600,
    /** B2: staging by keyboard glides the coins like a centre click */
    clickK: 0,
  },
  sound: {
    /** B2: coin.select pitch rises this many semitones per coin selected (up to the cap) */
    selectSemisPerCoin: 0.35, selectSemisMax: 6,
    /** B2: sounds for loose coins landing: at most this many a second */
    landPerSecond: 14,
  },
  hits: {
    /** B2 (orchestrator note, checker stage 3 item 24): a thrown coin moving faster than this (cm/s) when it reaches a tower, the token, a door, a sign or the Pot makes it react like a gauntlet hit */
    minCmS: 14,
  },
  /** B2 (task 4): at most this many live physics bodies (shared/config.js TABLE.maxBodies is the source, 60) */
  maxBodies: 60,
  /** B2: the table's loose coins: per kind, at most this many instances (every seat's thrown and staged coins) */
  fieldCap: 420,
};
