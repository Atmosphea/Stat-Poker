// @ts-check
// Lane B1's tunable numbers, merged by client/config/index.js as `config.lanes.b1`. Owned by lane B1.
// Every value gets a comment saying who asked for it (global-rules.md "Config for numbers").
export default {
  /** Ante-up: coins drop as towers, one after another (the owner, b1-before.md item 4) */
  anteUp: { towerGapMs: 40, towerCoinsMax: 20, hopMs: 170 /* wave 2b row 9: each tower hops in from above in this long */ },
  /** Stat sheet (the owner, b1-before.md item 6) */
  sheet: {
    slideMs: 500,            // Done slides the sheet down into your card
    chunkRows: 60,           // rows drawn per slice so a 5,000-stat save never blocks the page (the owner, item 4 of acceptance)
    searchMaxRows: 300,      // most rows a search shows at once
    longTaskMs: 50,          // the budget the acceptance test checks
  },
  /** Your card (the owner, table.md "Your card") */
  card: { raiseMs: 350, dropMs: 300, bottomShare: 0.25, peekPx: 40, heightShare: 0.46 },
  /** Ready-up (the owner, b1-before.md item 9; flow.md state 5) */
  ready: {
    doorHitPx: 34,           // click radius round the door on screen
    beamHalfDeg: 7,          // click anywhere in the door's light beam (10° wide, a little forgiving)
    beamToCm: 28,            // the beam's length (table.md)
    catchMs: 650,            // after the spark spirals out, the kit's catch: control returns when it ends (the owner, item 9)
    key: 'r',
  },
  /** Countdown (the owner, flow.md state 5; b1-before.md item 10) */
  countdown: { beatGainDbFrom: -9, beatGainDbTo: 0, energyFrom: 0.15, energyTo: 1 },
  /** First-time tour (the owner, b1-before.md item 11) */
  tour: { storageKey: 'stat-poker:tour', steps: 4, targetPadPx: 10 },
  /** What the browser remembers (the owner, b1-before.md item 8: reflections off by default) */
  storage: { name: 'stat-poker:name', reflections: 'stat-poker:reflections' },
  /** Lobby limits shown in the setup prompt (shared/config.js has the real ones) */
  lobby: { hueDefaultStrip: 350, hueDebounceMs: 160 },
};
