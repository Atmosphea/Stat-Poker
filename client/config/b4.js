// @ts-check
// Lane B4's tunable numbers, merged by client/config/index.js as `config.lanes.b4`. Owned by lane B4.
// Every value gets a comment saying who asked for it (global-rules.md "Config for numbers").
// Units: cm, ms, degrees. Brightness limits are the owner's (shared/config.js BRIGHTNESS).
export default {
  tint: {
    /** B4: how far a piece moves toward the chosen hue (0 = never, 1 = fully). Steel stays mostly steel (the owner: "still reads as polished steel"). */
    steel: 0.6, leather: 0.75, rivets: 0.6, socket: 0.85,
    /** B4: hue 0 is the untinted metal (the Valheim build's look); colour fades in over this many degrees either side of 0 (see questions/b4.md #1) */
    neutralDeg: 18,
    /** B4: the hover glow on a piece in the inkwell (linear RGB × strength) */
    glow: [1.0, 0.62, 0.3], glowStrength: 0.22,
  },
  drag: {
    /** the owner, table.md "Inkwell": 200 px left/right = one full turn of hue, wrapping */
    pxPerTurn: 200,
    /** B4: px of up/down drag for the whole brightness range (the owner: 0.35–1.6) */
    pxForRange: 260,
    /** the owner, task b4 item 6: at most 4 colour messages a second while dragging */
    sendHz: 4,
    /** B4: the hue ring following the spark: radius and width (px) */
    ringPx: 22, ringWidthPx: 5,
  },
  display: {
    /** the owner, table.md "Inkwell": the hand flexes out at 1.6× */
    scale: 1.6,
    /** B4: where the flat hand lies: distance from the Pot centre along your axis, lateral offset, height above the mat (cm) */
    d: 40, lat: 3, z: 5,
    /** B4: the camera looks at the middle of the flat hand: this far behind the fingertip (d) and to the side (lat), cm */
    focusD: 18, focusLat: -5,
    /** B4: the hand flexing out / back (ms) */
    openMs: 650, closeMs: 520,
    /** B4: the camera eases this fraction of the way toward the hand, over openMs */
    cameraEase: 0.38,
  },
  inkwell: {
    /** B4: glass body radius and height, the quill's length (cm); the owner's anchor is radius 2 (table.md) */
    r: 1.7, h: 2.6, quillLen: 9,
    /** B4: quill sway on hover: degrees and Hz */
    swayDeg: 7, swayHz: 1.3,
  },
  /** B4: localStorage key for your colours ("remembered in your browser") */
  storageKey: 'sp-gauntlet-colours',
};
