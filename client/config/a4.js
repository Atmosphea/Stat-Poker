// @ts-check
// Lane A4's tunable numbers, merged by client/config/index.js as `config.lanes.a4`. Owned by lane A4.
// Every value gets a comment saying who asked for it (global-rules.md "Config for numbers").
// Units: cm, ms, degrees (radians only in code). Shared geometry and timings stay in shared/config.js.
export default {
  pot: {
    /** the owner, table.md "Doors": swung 80° when open (not ready) */
    doorOpenDeg: 80,
    /** door size on the door band (lane A4: fits 8 doors round a 8.6 cm band), cm */
    doorW: 2.6, doorH: 3.6, doorT: 0.18,
    /** a door opening takes this long (lane A4; table.md gives only the shut, 240 ms) */
    doorOpenMs: 320,
    /** the owner, table.md: the beam is #ffb347 with a gentle flicker: depth 0–1 and speed, Hz */
    beamFlicker: 0.12, beamFlickerHz: 5.5,
    /** beam brightness (additive) and how far above the mat it floats, cm (lane A4) */
    beamIntensity: 0.55, beamLift: 0.12,
    /** the spark on the spiral: size (px at 1440 × 900) and its glow colour (the build's spark, warm white) */
    sparkPx: 26, sparkColor: '#ffe6b0',
    /** orbit in the bowl after the climb: radius cm, height above bowl centre, turn time ms (lane A4) */
    orbitR: 4.2, orbitZ: 1.2, orbitMs: 2600,
    /** the owner, table.md "Spin": the spin-up time (the handle's promise) and top speed, turns a second */
    spinUpMs: 1200, spinDownMs: 1600, spinTurnsPerS: 0.9,
    /** the crown slides round the door band in this long: 700 ms, the same as B3's tally (wave 2b row 29) */
    crownMs: 700,
  },
  ribbons: {
    /** the owner, table.md "Bowl": 40–80 ribbons, violet #7a3cff, airy and stringy */
    count: 60, points: 24,
    /** ribbon width cm and alpha at energy 0 and 1 (lane A4) */
    width: 0.16, alpha0: 0.22, alpha1: 0.85,
    /** head speed cm/s at energy 0 and 1, and the swirl round the bowl's axis (rad/s) */
    speed0: 2.2, speed1: 9, swirl0: 0.5, swirl1: 2.6,
    /** curl-noise scale (1/cm) and how fast the field drifts (1/s) */
    noiseScale: 0.32, noiseDrift: 0.18,
  },
  rough: {
    /** the owner, table.md: orange-gold glowing strokes, distorting fast-slow-fast over 2.5–4 s */
    heightCm: 5.2, strokeCm: 0.32, roughness: 1.6, wobbleCm: 0.22, fastRate: 3.2, slowRate: 0.35,
  },
  lightning: {
    /** the owner, table.md / A4 task: a branching orange line, 220 ms, additive */
    ms: 220, colour: '#ff8a1e', widthCm: 0.22, branches: 3, jitter: 0.22, depth: 6,
  },
  pour: {
    /** A4 task: glowing lines spill over the pour lip and run to a seat in 0.9 s */
    ms: 900, lines: 5, widthCm: 0.2, tail: 0.35, colour: '#ffb347', toD: 46,
  },
  tally: {
    /** the owner, table.md: groups of five, hand-drawn, in the bowl */
    strokeCm: 0.16, markH: 1.6, markGap: 0.48, groupGap: 0.9, maxPerRow: 25, colour: '#ffcf7a',
  },
  signs: {
    /** the owner, table.md "Signs": two, on chains, engraved with the stat name */
    chainCm: 3.4, w: 4.6, h: 2.4, t: 0.25,
    /** a damped pendulum each: natural period from the chain, damping 1/s, swing kick rad/s per energy */
    damping: 1.1, kick: 2.6, spinLeanDeg: 32,
    /** chain links per chain (lane A4: reads as a chain at the 3.4 cm drop) */
    links: 7,
  },
  table: {
    /** the gilded border's raise above the mat and the divider / ring lines' width, cm (lane A4, mockup) */
    borderRaise: 0.18, dividerW: 0.32, ringW: 0.42, lineRaise: 0.08,
    /** the owner, table.md: check button 7 concentric rings, embossed and gilded at 3% opacity */
    checkRings: 7, ringGildOpacity: 0.03, ringRaise: 0.05,
    /** background plane size, cm (the stage's stand-in) */
    bgW: 420, bgH: 320,
  },
  pedestal: {
    /** the owner, table.md: pedestal 8 × 6 cm at d 55; brass plate with digit wheels; crimson all-in token on top */
    w: 8, d: 6, height: 2.2, corner: 1.2, plateW: 7, plateH: 2.4, plateT: 0.2, wheels: 5, wheelR: 0.42, wheelW: 0.62,
    tokenR: 1.25, tokenT: 0.45, tokenColour: '#8c0f1c',
  },
  coins: {
    /** coin thickness, cm (lane A4: a Galleon 2.8 cm across, about 0.2 thick) */
    thick: { G: 0.4, S: 0.35, K: 0.31 }, // WP-02 48: from shared ROUND2.coinThick (request 3 applied)
    /** tower jitter (each coin's small offset and turn), cm and degrees (lane A4, so towers read as stacked) */
    jitterCm: 0.05, jitterDeg: 14,
  },
  slider: {
    /** the owner, table.md: the build's bars and mechanism at 60% size, four bars, slide right = on */
    scale: 0.6, travel: 4.2, labelPx: 64,
    /** the owner, table.md: the box is 10 × 7 cm; its thickness and the bars' groove depth, cm (lane A4) */
    w: 10, h: 7, t: 1.5, grooveD: 0.32,
  },
  others: {
    /** remote gauntlets glide after the presence buffer with this follow time constant, ms (lane A4) */
    followMs: 90, hoverZ: 4,
    /** a remote fingertip never sinks below this height, cm (lane A4: keeps it out of the mat) */
    minZ: 1.5,
  },
  react: {
    /** checker stage 3 item 24 / table.md "everything is physical": the pieces answer hover, press and
     *  a hand's hit. Each is a damped spring: natural frequency Hz, damping ratio, and the kick per
     *  touch (rad/s added to the spring; a hit's is scaled by the hand's speed). Lane A4's feel. */
    tower: { hz: 2.2, zeta: 0.18, kick: { hover: 0.2, press: 0.7, hit: 1.1 } },
    token: { hz: 3, zeta: 0.2, kick: { hover: 0.95, press: 2.8, hit: 4.7 } },
    /** the digit wheels rattle (rad/s) and a press spins them round this many turns */
    wheel: { hz: 2.5, zeta: 0.35, kick: { hover: 4, press: 0, hit: 8 }, pressTurns: 1 },
    /** the press's spin onto the digit: critically damped, so it rolls forward and stops */
    wheelSpin: { hz: 0.9, zeta: 1 },
    door: { hz: 2, zeta: 0.25, kick: { hover: 0.9, press: 2.6, hit: 4.4 } },
    /** the Pot's bowl rocks on its stem; its ribbons brighten (energy added) and fade per second */
    pot: { hz: 1.6, zeta: 0.3, kick: { hover: 0.08, press: 0.25, hit: 0.5 }, glow: { hover: 0.25, press: 0.6, hit: 0.8 }, glowFadePerS: 1.2 },
    /** a sign's swing kick, rad/s */
    sign: { kick: { hover: 0.8, press: 2, hit: 3 } },
    /** how near counts as touching each piece, cm (reach round its centre), and the Pot's centre and top height */
    towerR: 1.6, tokenR: 1.6, plateR: 2.2, doorR: 2, signR: 2.6, potR: 9, potZ: 16, potTop: 30,
    /** a hand hits when its fingertip enters a piece at ≥ this speed (full kick at hitFull), cm/s; up to this far above its top, cm */
    hitMinCmS: 20, hitFullCmS: 120, hitAboveCm: 1.2,
    /** reduced motion: every reaction this much smaller (global-rules.md "Accessibility") */
    reducedScale: 0.4,
  },
  presence: {
    /** checker stage 3 item 8: after the last real pointer / key input the fingertip is still sent this
     *  long (the glide settling), then nothing, so the idle bob never keeps a seat awake, ms (lane A4) */
    settleMs: 450,
    /** smallest fingertip move worth a message, cm (lane A4) */
    minMoveCm: 0.05,
  },
  bots: {
    /** ?bots=N sandbox: cursor messages a second per bot and how far they wander, cm (lane A4) */
    hz: 15, wanderCm: 7,
  },
};
