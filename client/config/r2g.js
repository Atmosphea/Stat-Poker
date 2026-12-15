// @ts-check
/**
 * Lane R2G tunables (WP-02 lane G: gauntlet, arm, spark, inkwell). Every number says who asked for it.
 * Units: cm (table), ms, degrees, screen fractions 0..1 (u left → right, v top → bottom).
 */
const C = {
  /** Items 28, 35: the gauntlet goes anywhere; over the chalice it rises (cm above the mat by radius). */
  reach: {
    /** lane G: over the chalice the fingertip rides this high (the chalice's rim is ~32 cm) */
    overPotZ: 36,
    /** lane G: the lift starts this far out (cm from the centre: inside the carved ring, so the door is reachable) and is full over the chalice */
    liftFromR: 13.5, liftFullR: 8,
    /** item 37: off the table = beyond the star's outline (signed cm) by this much; hysteresis either way */
    offTableCm: 6, hysteresisCm: 2,
    /** item 37 ("the left or right table edge"): off the table counts as a side only where |x| > |y| × this (view frame) */
    sideRatio: 0.55,
    /** item 35: the pointer this close to the window's left/right edge (px) counts as off the edge */
    windowEdgePx: 2,
  },
  /** Items 34, 80: the wrist from the pointer's screen position. */
  wrist: {
    /** the owner: left 25 % turns left, right 25 % turns right, centred between (smooth blends) */
    yawZone: 0.25, yawDeg: 18,
    /** the owner: up in the top 50 %, flat 20–50 % up, down 10–20 % up, bottom 10 % is the card */
    pitchUpDeg: -32, pitchDownDeg: 30,
    /** lane G: the blend width at each band edge (screen fraction), so nothing steps */
    blend: 0.06,
    /** the owner: the bottom 10 % of the screen belongs to your card (the hand keeps its last pose) */
    cardBand: 0.10,
    /** lane G: the wrist spring (per second) */
    followHz: 7,
  },
  /** Item 31: the index curls halfway while the mouse is down. */
  curl: { downCurl: 0.5, deg: [34, 40, 26], ms: 90 },
  /** Item 36: the open palm (the whole hand rolls over; fingers loosely curled). */
  palm: { rollDeg: 180, ms: 380, dblMs: 380, dblPx: 6,
    /** WP-04 (re-check: "fingers not loosely curled"): palm up, each joint curls toward the palm this
     * much (deg; index, then middle / ring / little, then the thumb), on top of the pose */
    curlDeg: { index: [16, 22, 14], others: [24, 32, 22], thumb: [6, 14, 10] } },
  /** Item 37: off the left / right table edge, the index points at the spark. */
  edge: { pointMs: 220, curlLeftDeg: [40, 48, 30], extendRightDeg: [-6, -4, -2], palmLeftCurl: [62, 70, 50], palmRightExtend: [-4, -3, -2] },
  /** Items 38–44: the ring thresholds (RING.inner / RING.aim from shared/config.js). */
  door: {
    /** item 40: the wrist tilt toward the door at full strength (deg) */
    tiltDeg: 16,
    /** item 41: entering your section snaps the pointing on in this long; it fades off slower */
    snapMs: 70, offMs: 240,
    /** item 40: strength at RING.aim (it grows to 1 at RING.inner) */
    minK: 0.35,
    /** WP-03 I-2 (deliberate entry): the ring counts only within ± this of your seat's axis (deg)
     * where the pointer crosses it, ... */
    mouthDeg: 12,
    /** ... while moving toward the door: over the last `approachMs` inside the aim ring, at least
     * `minTravelCm`, within `approachDeg` of straight at the door */
    approachMs: 260, minTravelCm: 1.5, approachDeg: 35,
    /** WP-04: the approach must start at or outside RING.aim in your section and keep coming in: it
     * ends on going back out more than `backCm` or taking longer than `maxMs`. Resting `restMs`
     * (moving less than `restCm`) within `restNearCm` of the ring pauses it: the crossing then counts
     * only `pushCm` inside the ring (a jiggle at the edge never gets there) */
    approach: { backCm: 0.8, restMs: 350, restCm: 0.35, restNearCm: 4, pushCm: 2, maxMs: 4000,
      /** "at the aim ring": on its drawn line counts (cm inside it) */
      startSlackCm: 0.5 },
    /** item 44: the spark flies straight into the door this fast (ms), no spiral */
    flyMs: 420,
    /** lane G stand-in: with no `pot:chalice` from lane P within this long, the spark comes back when the pointer leaves the aim ring */
    potWaitMs: 1500,
  },
  /** Items 45–47, 87: the eight releases. */
  release: {
    /** item 47: no delay; the spark leaves this soon into the animation (ms) */
    sparkAtMs: 90,
    /** item 47: a short extra delay only while the mouse spins (rad/s of the pointer's turning) */
    spinRadPerS: 9, spinDelayMs: 140,
    /** each animation's whole length (ms) and its spark spin (turns, radius scale, style) */
    anims: [
      { name: 'pressure', ms: 900, turns: 1.0, radius: 1.0, style: 'burst' },
      { name: 'doorway', ms: 820, turns: 0.5, radius: 0.6, style: 'straight' },
      { name: 'telescope', ms: 860, turns: 3.0, radius: 0.35, style: 'corkscrew' },
      { name: 'fallaway', ms: 1100, turns: 0.75, radius: 0.8, style: 'drop' },
      { name: 'knuckleWave', ms: 940, turns: 1.5, radius: 0.7, style: 'wave' },
      { name: 'iris', ms: 860, turns: 2.0, radius: 0.55, style: 'spiral' },
      { name: 'clockwork', ms: 1000, turns: 1.0, radius: 0.8, style: 'ticks' },
      { name: 'molten', ms: 1300, turns: 0.5, radius: 0.6, style: 'drip' },
    ],
    /** the review page: one animation every this long */
    reviewEveryMs: 2200,
  },
  /** Items 33, 86: the arm. Seat frame: your seat at the bottom (axis −y), cm. */
  arm: {
    /** the owner: the shoulder is fixed at the bottom left of your view. WP-03 (I-3): just below the
     * screen's bottom edge, left of your section's point, so the arm can reach the chalice; it sways
     * along the bottom with the sweep, to xLeft at the far left (solve.js shoulderHome) */
    shoulder: { x: -24, y: -90, z: 18, xLeft: -60, yLeft: -110, xRight: 0, yRight: -76 },
    /** WP-03 pass 2: the shoulder sways on to xRight, yRight from sweepU1 to sweepU2 */
    sweepU2: 0.97,
    /** WP-03 (I-3): a real arm's lengths, no telescoping: shoulder → elbow, elbow → wrist; with the
     * 18 cm hand that is 76 cm at most: about your seat → the chalice, under half the table (80) */
    upperLen: 30, foreLen: 28, handLen: 18,
    /** WP-05 item 99 (the owner: "your shoulder is fixed at one point off screen at the bottom, so you reach
     * everywhere from a seat"): the one shoulder point (seat frame), below the screen's bottom edge at
     * every seat count; the arm's two lengths are set per seat count so it reaches the whole section
     * (and the bank mat, and the lifted hand over the chalice) from there (attach.js reachFor) */
    fixedShoulder: { x: -14, y: -112, z: 8 },
    reach: { handBack: 13, margin: 3, min: 70, max: 140, split: 0.52 },
    /** WP-05: the elbow's height band (cm over the mat) and its side (−1: a left arm's elbow goes left) */
    elbowMaxZ: 45, sideX: -1,
    /** WP-05 pass 2: a seated arm keeps its elbow low (cost per cm above elbowMinZ = 1/lowPerCm) and never flips branch */
    lowPerCm: 60, contDeg: 240, swivelDegPerS: 240,
    /** WP-05 item 99: the hand detaches when the pointer is this far outside your section (bank mat
     * included) and re-attaches this far inside; the arm's end pulls back `gapCm` from the hand's
     * wrist and the clean cuff closes it; both blend over `blendMs` */
    detach: { padCm: 1.2, gapCm: 7, blendMs: 170,
      /** WP-06 item 2: the arm's end stays this far outside the carved ring (cm past RING.inner), and rides between
       * these heights over the mat (cm) while the hand is away */
      ringClearCm: 3, endZ: 6, endMaxZ: 14,
      /** WP-06 item 2: the hand's wrist may lie this far past your section's edge before the hand lets go (cm) */
      wristSlackCm: 0,
      /** WP-09 item 133: the arm parts at the elbow: the whole forearm goes on with the gauntlet, the upper arm stays (cuffed) */
      atElbow: true },
    /** WP-05 item 100 ("forearm and upper arm much thicker and bigger"): the pauldron, couter and
     * elbow joint scale by `bulk`; the lames by `plateScale` along the arm (radii below) */
    bulk: 1.6, plateScale: 1.45,
    /** lane G: the elbow rides this high above the mat at least (cm) */
    elbowMinZ: 9,
    /** the owner: the soft hinge: an underdamped spring (stiffness, damping per s²/s) */
    spring: { stiffness: 90, damping: 11 },
    /** the owner: the forearm's screen angle from 180° (along the bottom) to ~110° in the far-left 10 % */
    sweepFromDeg: 180, sweepToDeg: 110, sweepU0: 0.1, sweepU1: 0.75,
    /** CAMERA.pitchDeg foreshortening for the screen angle → table angle */
    pitchDeg: 55,
    /** lane G: the plates: overlapping lames on the upper arm and the forearm (muscles in metal) */
    upperPlates: 5, forePlates: 7,
    /** the owner: forearm plates twist with the wrist's roll (pronation spread along the forearm) */
    twistShare: 1,
    /** WP-03 (I-3): plate radii, about half the old arm's (upper arm shoulder → elbow, forearm elbow → vambrace) */
    /** WP-05 item 100: much thicker (was [3.55, 3.05] and [2.95, 2.7]); the forearm tapers to just
     * over the gauntlet's vambrace (r 3.42 × 1.12) so it still slides into the cuff */
    rUpper: [5.7, 4.9], rFore: [4.9, 3.95],
    /** WP-03 (I-3): leaning in past the arm's reach fades it out near the shoulder: from this lean (cm) to full */
    leanFade: [4, 16],
    /** WP-03 pass 2: the forearm follows the sweep exactly while the shoulder stays within
     * `leanSlack` cm of home; beyond that each cm costs `offDegPerCm` degrees of the sweep (a far
     * reach turns the forearm before it moves the body). The elbow sits `elbowRise` cm over the wrist. */
    leanSlack: 14, offDegPerCm: 2.5, elbowRise: 1.5,
  },
  /** WP-03 (I-3): who fades where (alpha 0..1). Remote arms over a section that isn't theirs or
   * over the chalice; your own arm and hand over your own Check / Call / Fold, towers and token
   * (the lit fingertip stays). Measured where each fragment covers the table (along the view ray). */
  fade: {
    /** WP-08 item 111 (the owner: "the gauntlet is above everything, always"): remote hands and arms are only lightly
     * translucent over sections that are not theirs and over the chalice, and clearly on top (was 0.15) */
    remote: 1, ghost: 0.22, // WP-09 the owner 2026-11-24: hands and arms over the chalice and other sections are solid (was 0.8)
    /** WP-04: a remote arm or hand over YOUR controls (Check / Call / Fold ring, towers, token, counter,
     * inkwell). Per layer: an arm is 3–5 layers deep (plates over the sleeve, front and back), so 0.02 a layer stays
     * under 10 % seen through all of them */
    mine: 1, // WP-09 the owner 2026-11-24: solid (was 0.8); WP-08 item 111: was 0.02 (the remote hand vanished over your controls); now on top, lightly see-through
    /** WP-04: remote arms fade out near their shoulder: none within shoulder[0] cm, full past shoulder[1]
     * (+ shoulderLean × the lean fade when leaning in), so no pauldron floats off the table */
    shoulder: [9, 24], shoulderLean: 12,
    /** WP-04: the chalice on screen: the bowl above chaliceSplit[1] of its height, the stem (stemShare of
     * its width) between, the foot below chaliceSplit[0]; edges soft over chalSoftNdc (NDC) */
    chaliceSplit: [0.16, 0.58], stemShare: 0.32, chalSoftNdc: 0.025,
    /** WP-04 (live, 8 seats: your Fold label vanished under a faded neighbour's arm): faded arms and
     * hands are transparent but write depth; drawn first (renderOrder 0) they hid the table's labels and
     * rings (renderOrder 3–6) behind them. They draw after those (and the chalice's surface, 12–20). */
    renderOrder: 25,
    /** the chalice region (cm from the centre): fully faded inside r0, none past r1 */
    chaliceR: [11, 14],
    /** section edges blend over this many degrees */
    edgeDeg: 4,
    /** your controls count this far beyond their edge (cm), blended over `soft` */
    ctlPad: 1.2, soft: 1.5,
    /** the fingertip stays lit within this radius (cm) */
    tipKeep: 2.2,
    /** WP-06 item 1 (check 3 #100 FAIL: "your own arm hides your own All in, Ante up and bank coins"): over
     * your own controls your arm and hand fade to this (per layer; ≤ 10 % seen through every layer), keeping
     * only the fingertip (`tipKeepOwn` cm), and their shadow is left out there (`shadowPad` cm round each) */
    ghostOwn: 0.03, tipKeepOwn: 1.1, shadowPad: 1.5,
    /** WP-08 item 111: the ghost over your own controls is switched off (your hand is drawn over everything) */
    ownGhostOn: 0,
    /** WP-06: your own controls count this far past their edge for YOUR arm (its bright plates and their bloom
     * stay clear of the button), blended over `softOwn` */
    ctlPadOwn: 2.4, softOwn: 2.0,
  },
  /** WP-08 item 111: every gauntlet and arm (yours and the others') is drawn over everything on the table. Each of
   * their fragments writes its view distance mapped linearly from [nearCm, farCm] into [0, maxDepth] (gl_FragDepth):
   * the nearest table point is ~60 cm away (window depth ≈ 0.92), so the hand always wins the depth test against the mat,
   * bank, coins, towers and mat buttons, while its own plates still sort among themselves at full precision
   * (a plain z × 0.03 lost so much precision that the plates z-fought into a see-through shell). */
  onTop: { nearCm: 5, farCm: 1200, maxDepth: 0.5 },
  /** WP-08 item 113: the wooden settings box on its black marble plinth, off your mat (client/table/slider-box.js).
   * Box frame: X = your right, Y = away from you, Z = up; cm. */
  box: {
    /** the five bars, top (far) to bottom (near): Sound, Reflections, Spotlight, Sit out, Cash out */
    bars: ['sound', 'reflections', 'spotlight', 'sitOut', 'cashOut'],
    labels: { sound: 'Sound', reflections: 'Reflections', spotlight: 'Spotlight', sitOut: 'Sit out', cashOut: 'Cash out' },
    /** the walnut block: width, depth, thickness; the label column's width */
    w: 27, h: 17, t: 3, labelW: 10.5, // WP-09: the kit woodblock's width and thickness (27, 3 cm)
    /** the build's bars and knobs at this scale; the groove depth */
    k: 1.15, grooveD: 0.6, barL: 4.6, // WP-09: the kit's groove depth (0.6)
    /** row centres (Y, far → near) and the host's "Game settings" plate (centre Y, size) */
    rowsY: [6.7, 4.0, 1.3, -1.4, -4.1], pitch: 2.7, plate: { y: -7.3, w: 11, h: 1.8 },
    /** the black marble plinth: margin round the box, height above the mat plane (its foot is on the background) */
    plinth: { margin: 1.6, top: 1.2 },
    /** label canvas px per cm, the letters' height in cm */
    pxPerCm: 48, letterCm: 1.95,
    /** placement (client/lanes/r2g.js): the box's centre is searched on your right, clear of the star by `clearCm`,
     * on screen with `screenPx` margin, above the card bar (`bottomPx`); `pref` = (d along your axis, lateral) */
    place: { clearCm: 4, screenPx: 10, matPx: 4, bottomPx: 64, pref: { d: 70, lat: 58 }, dRange: [30, 110], latRange: [20, 130], stepCm: 2.5,
      /** the box's scale: the biggest that fits is used (legible at 1280 × 720) */
      scales: [2.2, 2, 1.8, 1.6, 1.4, 1.2, 1] },
    /** a hand that sweeps through the box at ≥ `hitSpeed` cm/s knocks it: the bars rattle, the box jolts (spring) */
    hitSpeed: 60, hitMax: 400,
    /** …and so does the pointer sweeping across it faster than this (px/s) */
    sweepPx: 1500, jolt: { hz: 4.5, zeta: 0.22, deg: 2.4, liftCm: 0.25 },
  },
  /** Item 85: the glint under a lit spotlight. */
  glint: { min: 0.04, strength: 2.4, power: 90, flickerHz: 2.3 },
  /** Item 25: the inkwell's fine steps. */
  ink: {
    /** wave 2b: the flat hand at the inkwell, overriding client/config/b4.js display (cm from the Pot) */
    /** armU: the arm's sweep while the flat hand is shown (its elbow anchors the hand; fixed, so the hand
     * lies in the same place wherever the pointer was when the inkwell opened) */
    display: { d: 22, armU: 0.85 },
    /** ≤ 1°: 0.5° a pixel (720 px a turn); Shift for 0.1° a pixel */
    pxPerTurn: 720, finePxPerTurn: 3600,
    /** brightness: 0.0025 a pixel over the range (500 px), Shift ×0.2 */
    pxForRange: 500,
    /** keyboard: 1° and 0.01 brightness a press, Shift ×10 */
    keyHueDeg: 1, keyBright: 0.01,
  },
  /** Wave 2b (audit rows 4, 5): the hand's targets. */
  pose: {
    /** point when the pointer is this close to a tower, button, inkwell or the token (cm outside its edge) */
    pointCm: 3,
    /** a press this close (or inside) is a pinch (tower) or a tap (button) */
    pressCm: 1,
    /** remote hands blend between poses in this long (ms) */
    blendMs: 160,
  },
  /** Item 30: remote hands. */
  remote: { delayMs: 100, keep: 12, quietMs: 2000, followMs: 60,
    /** WP-09 item 130: a seat that is not here (left, tab hidden, no cursor for `quietMs`): its gauntlet opens, every
     *  plate moved out from the hand's centre by `spreadK` of its distance plus `pushCm`, lifted `liftCm`, over `ms` */
    away: { spreadK: 0.32, pushCm: 1.1, liftCm: 0.9, ms: 700, quietMs: 6500 },
    /** WP-04: how far a remote hand may reach past its own section's edge into another (cm, at right
     * angles to the edge); server bots wander the whole table, a person may too */
    reachCm: 5,
    /** WP-04: a remote hand casts no shadow while within this of your controls (its shadow falls a
     * hand's height to the side, across the divider, onto your Fold ring) or while it is faded (cm) */
    shadowClearCm: 12,
    /** WP-04: a casting remote hand's shadow is re-rendered each time it has moved this far (cm) */
    shadowStepCm: 0.15,
    /** WP-04 pass 2 (requests/wp04-p.md 1): a remote hand or spark that moved less than this in a frame
     * is still (cm; ≈ 0.1 px at 1440 wide), and the loop keeps the table awake `tailMs` after the last
     * real move (was 300) */
    stillCm: 0.01, tailMs: 120 },
  /** WP-06 item 1: the hand's rest (pointer away): `inCm` in from your seat's point, `outCm` past your arm's RIGHT
   * edge (off the mat, beside you; the bank is on your left), so it lies outside the button row and the bank */
  rest: { inCm: 10, outCm: 9 },
  /** WP-05 pass 2 (item 103) chalice mode: the hand parks `parkOutCm` outside your door and fades out / in. WP-06 item 3:
   * coming back it glides, at most `glideMaxCm` a frame (check 3: an 11.8 cm one-frame snap) */
  /** WP-09 item 134: `keepVisible`: while your spark is in the chalice your gauntlet stays where it rests outside the
   *  threshold ring, still and attached (no fade: you are the spark now; the hand just waits) */
  chalice: { parkOutCm: 7, fadeOutMs: 280, fadeInMs: 420, glideMaxCm: 2.4, keepVisible: true },
  /** WP-05 item 102: after the pointer leaves your bank mat no chalice approach may start for this long (ms) */
  bank: { quietMs: 400 },
  /** Lane G stand-in bots (?gbots=N): wander, curl, flip, send the spark out. */
  bots: { hz: 20 },
};
export default C;
