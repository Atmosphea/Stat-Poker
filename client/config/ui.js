// @ts-check
// Lane R1-U's tunable numbers (WP-01 round 1). Imported directly (client/config/index.js is frozen).
// Every value gets a comment saying who asked for it (global-rules.md "Config for numbers").
export default {
  /** the owner, WP-01 items 3–4 + 80: the card's hover zone is the bottom 10 % of the screen (WP-03: was 5 %), at every size */
  card: { hoverShare: 0.10, peekShare: 0.05, heightShare: 0.4, widthPx: 640, minHeightShare: 0.22, coinPadPx: 10 },
  /** the owner, WP-01 item 8: groups in this order, everything else is the plain-number group */
  groupOrder: ['Level', 'Hours', 'Meters', 'Eaten', 'Built', 'Crafted', 'Numbers'],
  /** the owner, WP-01 item 13: "Pick for me" scrolls through the card, then lands on each pick */
  pickForMe: { scrollMs: 520, landMs: 260, flickerRows: 5 },
  /** the owner, WP-01 item 14: your five picks fly to the middle of the screen */
  /** WP-03 pass 3: the between-hands ante bar waits for the show to go idle, plus this long for the result line to be read (ms); never longer than the max after the step reaches you (ms) */
  showHoldMs: 1600, showHoldMaxMs: 3500,
  throwPicks: { flightMs: 700, staggerMs: 90, holdMs: 500 },
  /** the owner, WP-01 item 2: a black dot with a short trail and a faint black glow */
  cursor: { dotPx: 12, trail: 6, trailStepMs: 28, glowPx: 10, glowAlpha: 0.35 },
  /** the owner, WP-01 item 23: the settings box grows 30 % with a small shake, click again to shrink */
  settings: { gearPx: 64, grow: 1.3, shakeMs: 380, shakePx: 4 },
  /** the owner, WP-01 item 25: finer hue steps (degrees; 0.25 is 1,440 steps round the ring) */
  hueStep: 0.25,
  /** the owner, WP-01 item 1: how long "Joining…" may run before we say it failed (ms) */
  joinTimeoutMs: 12000,
  /** the owner, WP-01 item 20: what the host sees of "Next round" */
  storage: { pickedBefore: 'stat-poker:picked-before:' },
};
