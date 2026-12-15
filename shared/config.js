// @ts-check
/**
 * Stat Poker's shared numbers: money, the charts, picks, seats, the table's geometry and every
 * timing from the herder kit's flow.md, money.md and table.md. Pure data, no DOM; read by the
 * server (worker/), the client and the tests. FROZEN after stage 1 (global-rules.md): only the
 * orchestrator changes this file, between stages.
 *
 * Units: cm, ms, degrees here (radians only in code); money in whole Knuts.
 * Every value says who asked for it ("the owner, <file>": the herder kit spec the owner wrote).
 */

/** Protocol version (the owner, backend.md "Messages are small JSON with a protocol version"). */
export const PROTOCOL_VERSION = 1;

// ── Money (the owner, money.md) ────────────────────────────────────────────────────────────────
/**
 * Coins, largest first. `knuts` = value in Knuts. Names and ratios live here only; Galleon, Sickle
 * and Knut come from the Harry Potter books, so rename them here before promoting the site widely.
 * `diameterCm` and `edge` from table.md "Coins, towers and the check button"; WP-02 item 48: coins
 * about 1.9 × bigger (Galleon 2.8 → 5.3 cm, Sickle 2.3 → 4.4, Knut 1.8 → 3.4) on a table 1.14 × bigger, so
 * 1.66 × bigger against the mat.
 */
export const COINS = Object.freeze([
  // round 3 item 94: 1.5 × bigger again (Galleon 5.3 → 7.95, Sickle 4.4 → 6.6, Knut 3.4 → 5.1); they live in the bank mat now
  Object.freeze({ id: 'G', name: 'Galleon', plural: 'Galleons', metal: 'gold', knuts: 493, diameterCm: 7.95, edge: 'reeded' }),
  Object.freeze({ id: 'S', name: 'Sickle', plural: 'Sickles', metal: 'silver', knuts: 29, diameterCm: 6.6, edge: 'notched8' }),
  Object.freeze({ id: 'K', name: 'Knut', plural: 'Knuts', metal: 'bronze', knuts: 1, diameterCm: 5.1, edge: 'knotwork' }),
]);
/** Knuts per coin by id. */
export const KNUTS = Object.freeze({ G: 493, S: 29, K: 1 });
/** A Galleon is $25 (the owner, money.md): cents per Galleon. Dollars = Knuts × 2500 ÷ 493 cents. */
export const CENTS_PER_GALLEON = 2500;

/**
 * Buy-in chart (the owner, money.md). One Galleon of every buy-in always comes broken into 15 Sickles
 * and 58 Knuts (15 × 29 + 58 = 493), so everyone has change from the first hand.
 */
export const BUY_INS = Object.freeze([
  Object.freeze({ id: 'g1', galleons: 1, knuts: 493, dollars: 25, coins: Object.freeze({ G: 0, S: 15, K: 58 }) }),
  Object.freeze({ id: 'g2', galleons: 2, knuts: 986, dollars: 50, coins: Object.freeze({ G: 1, S: 15, K: 58 }) }),
  Object.freeze({ id: 'g4', galleons: 4, knuts: 1972, dollars: 100, coins: Object.freeze({ G: 3, S: 15, K: 58 }) }),
  Object.freeze({ id: 'g8', galleons: 8, knuts: 3944, dollars: 200, coins: Object.freeze({ G: 7, S: 15, K: 58 }) }),
]);
export const DEFAULT_BUY_IN = 'g2';

/** Ante chart (the owner, money.md); fixed for the game. Default 1 Sickle. */
export const ANTES = Object.freeze([
  Object.freeze({ id: 'k5', knuts: 5, label: '5 Knuts' }),
  Object.freeze({ id: 's1', knuts: 29, label: '1 Sickle' }),
  Object.freeze({ id: 's3', knuts: 87, label: '3 Sickles' }),
  Object.freeze({ id: 'g1', knuts: 493, label: '1 Galleon' }),
]);
export const DEFAULT_ANTE = 's1';

/** Tallest tower of one coin kind (the owner, table.md "towers of up to 20"); at most 6 towers. */
export const TOWER_MAX_COINS = 20;
export const TOWERS_MAX = 6;

// ── Lobby and players (the owner, flow.md and backend.md) ─────────────────────────────────────
export const SEATS = Object.freeze({ min: 2, max: 8, default: 4 });
export const PICKS = Object.freeze({ min: 3, max: 10, default: 5 });
/** Names: 2–20 letters, numbers and spaces; no links (the owner, backend.md). */
export const NAME = Object.freeze({ min: 2, max: 20, pattern: '^[\\p{L}\\p{N} ]{2,20}$' });
export const MATS = Object.freeze(['velvet', 'lox', 'jute', 'paper']);
export const BACKGROUNDS = Object.freeze(['marble', 'wood']);
export const MODES = Object.freeze(['seek', 'reveal']);
/** Velvet hue chosen by the host, degrees (0–360). Default a deep crimson. */
export const VELVET_HUE_DEFAULT = 350;
/** Stats per save (the owner, ports.md "At most 5,000 stats per save"). */
export const MAX_STATS = 5000;
/** Gauntlet pieces coloured at the inkwell (the owner, table.md "Pieces (14)"). */
export const GAUNTLET_PIECES = Object.freeze(['vambrace', 'cuff', 'wristLames', 'backPlate', 'knucklePlate', 'thumb', 'index', 'middle', 'ring', 'little', 'tipCap', 'rivets', 'leather', 'emberSocket']);
/** WP-02 lane G: 18 finer gauntlet pieces a player may colour (optional in `colours`, kept and echoed in snap.seats[i].colours). */
export const GAUNTLET_SUBPIECES = Object.freeze(['thumb1', 'thumb2', 'index1', 'index2', 'index3', 'middle1', 'middle2', 'middle3', 'ring1', 'ring2', 'ring3', 'little1', 'little2', 'little3', 'pauldron', 'upperArm', 'elbow', 'forearm']);
/** Brightness range for a piece (the owner, table.md: 0.35–1.6). */
export const BRIGHTNESS = Object.freeze({ min: 0.35, max: 1.6, default: 1 });
/** Slider-box bars (the owner, table.md "Slider box"). */
export const SLIDER_BARS = Object.freeze(['cashOut', 'sitOut', 'sound', 'reflections']);
/** WP-08 item 113: the switches on the wooden settings box (lane G), top to bottom */
export const BOX_BARS = Object.freeze(['sound', 'reflections', 'spotlight', 'sitOut', 'cashOut']);
/** The eight server states, in order (the owner, flow.md). */
export const STATES = Object.freeze(['lobby', 'anteUp', 'sheet', 'waiting', 'countdown', 'hand', 'tally', 'end']);
/** Steps inside `hand` (the owner, flow.md "One hand, in order"). */
export const HAND_STEPS = Object.freeze(['ante', 'draw', 'bet', 'showdown', 'payout']);
/** Betting actions (the owner, table.md and flow.md). */
export const ACTIONS = Object.freeze(['check', 'call', 'raise', 'allIn', 'fold']);
/** Mat washes on every action (the owner, table.md "Washes"). */
export const WASHES = Object.freeze({ check: 'green', call: 'green', raise: 'orangeGreen', allIn: 'orangeGreen', fold: 'red' });

// ── Server safeguards (the owner, backend.md) ─────────────────────────────────────────────────
export const LIMITS = Object.freeze({
  messageBytes: 16 * 1024,
  messagesPerSecond: 60,
  /** cursor positions are sent only while moving; WP-02 item 30 raises the cap from 15 to 30 a second (relay ≥ 20 Hz) */
  cursorPerSecond: 30,
  lobbyCreatesPerHour: 10,
  joinsPerHour: 300, // a household shares one address, and every reload or reconnect counts
  /** WP-02 contract: pot touches (item 64), per seat */
  potTouchPerSecond: 15,
  /** WP-02 contract: coin lifts / drops (items 29, 49–51), per seat */
  liftPerSecond: 20,
  codeLength: 6,
  tokenLength: 32,
});

// ── Timings, ms (the owner, flow.md, money.md, table.md) ──────────────────────────────────────
export const TIMING = Object.freeze({
  /** flow.md `countdown`: the first spark in starts 10 s */
  countdownMs: 10_000,
  /** flow.md `tally`: the pile count flashes as tally marks for 1.6 s */
  tallyMs: 1_600,
  /** flow.md `end`: 10 s whiteboard replay, then the settle-up screen */
  replayMs: 10_000,
  /** flow.md "Disconnects": a disconnected player's turn auto-checks (or folds) after 60 s */
  disconnectTurnMs: 60_000,
  /** … and their seat is held 10 minutes */
  seatHoldMs: 10 * 60_000,
  /** backend.md: lobbies close after 2 hours with nobody in them */
  idleCloseMs: 2 * 60 * 60_000,
  /** global-rules.md Privacy / flow.md `end`: lobby data deleted 7 days after the game ends */
  deleteAfterMs: 7 * 24 * 60 * 60_000,
  /** table.md: the spark rides the spiral up (and back down) in 0.9 s */
  sparkSpiralMs: 900,
  /** table.md: ready shuts the door (240 ms) and pulls the beam back (300 ms) */
  doorShutMs: 240,
  beamPullMs: 300,
  /** table.md Deboss: press 600 ms, lift 500 ms */
  debossPressMs: 600,
  debossLiftMs: 500,
  /** table.md Your card: raise 350 ms, drop 300 ms */
  cardRaiseMs: 350,
  cardDropMs: 300,
  /** table.md Fold: press and hold 0.6 s */
  foldHoldMs: 600,
  /** table.md check button, centre click: coins 80 ms apart, glide 1.1 s */
  coinGlideGapMs: 80,
  coinGlideMs: 1_100,
  /** table.md throwing: the mouse's momentum over the last 80 ms */
  throwWindowMs: 80,
  /** table.md rough numbers: the distortion cycle runs 2.5–4 s */
  roughPeriodMinMs: 2_500,
  roughPeriodMaxMs: 4_000,
});

// ── WP-01 Round 1 flow (lane R1-S; the owner’s play-test feedback, spec/wp-01-feedback.md) ──────
export const ROUND1 = Object.freeze({
  /** item 18: the ante-up (buy-in) countdown, from the first player who antes; whoever has not anted when it ends sits out and spectates */
  anteUpMs: 20_000,
  /** item 18: once two players have picked, the others have this long before the table moves on without them */
  sheetMs: 45_000, // WP-03 I-6: was 30 s; the visible countdown on the sheet gives a human time to load a save
  /** item 17: after the game's last hand the tally waits this much longer, so the payout plays out on the table
   *  (showdown 2.4 s + about 3 s a pot + the tally) before the end screen covers it */
  finalHoldMs: 7_000,
});

// ── Table geometry, cm and degrees (the owner, table.md "Layout") ─────────────────────────────
export const TABLE = Object.freeze({
  /** star points at 70 cm from the centre, valleys at 44 cm */
  /** WP-02 item 65: the mat is bigger (was 70 / 44) */
  pointR: 80,
  valleyR: 50,
  /** a 2.5 cm gilded border round the outline */
  borderCm: 2.5,
  /** Pot 0–9 cm */
  potR: 9,
  /** spark ring (gold line) at 15 cm: inside it only the spark can go */
  sparkRingR: 15,
  /** door light beam: door to 28 cm, 10° wide */
  beamToR: 28,
  beamWidthDeg: 10,
  /** throw zone (your open table) 17–30 cm, full wedge */
  throwR0: 17,
  throwR1: 30,
  /** coins outside your bounds drift back in at 0.3 cm/s */
  driftCmPerS: 0.3,
  /** throwing: up to 140 cm/s, at most 60 coins in physics at once */
  throwMaxCmPerS: 140,
  maxBodies: 60,
  /** edge-click fling 70–140 cm/s, ±25° */
  flingMinCmPerS: 70,
  flingMaxCmPerS: 140,
  flingSpreadDeg: 25,
  /** the check button's click distance bands (0 = centre, 1 = edge) */
  clickCentre: 0.2,
  clickEdge: 0.85,
  /** selecting coins: one per 0.35 cm of drag */
  selectCmPerCoin: 0.35,
  /**
   * Anchors along your seat's axis (distance from centre, lateral offset: + is to your right).
   * They fit the narrowest wedge (8 seats); wider wedges use the same positions.
   * `w`×`h` are rectangles (w across the seat axis, h along it), `r` circles.
   */
  anchors: Object.freeze({
    deboss: Object.freeze({ d: 33, lat: 0, w: 18, h: 6 }),
    /** WP-02 item 78: Call / Check / Fold physically big and debossed into the mat (was r 4.5 and 3) */
    /** round 3 item 91: the mat buttons in a row across your mat, left to right All in · Check/Call/Raise (also Ante up) · Fold */
    /** fix wave 3 item 4: the main button bigger (was r 5.6); All in and Fold stay r 4.4 (the 8-seat arm has no more room): their size now comes from the lit inlay filling the ring */
    check: Object.freeze({ d: 46, lat: 0, r: 6.2 }),
    fold: Object.freeze({ d: 46, lat: 11.3, r: 4.4 }),
    allIn: Object.freeze({ d: 46, lat: -11.3, r: 4.4 }),
    /**
     * coin towers, WP-02 item 48 (coins 1.9 × bigger): r 2.7 = the Galleon's radius, 5.5 cm apart. Four in the
     * near row (d 52.3), two in the far row (d 58.5): the near row clears the check button's 5.2 cm ring, the
     * far row stays inside the narrowest star arm (8 seats) less the gilded border. `slots` = [d, lat] per
     * tower, near row first.
     */
    /** round 3 item 93: the towers stand in the bank mat now (shared/layout.js bankSlots); these mat slots are the old layout, kept for reference */
    towers: Object.freeze({ d: 55, lat0: -11, lat1: 11, r: 2.7, slots: Object.freeze([[52.3, -8.25], [52.3, -2.75], [52.3, 2.75], [52.3, 8.25], [58.5, -5.5], [58.5, 0]].map(p => Object.freeze(p))) }),
    inkwell: Object.freeze({ d: 58.5, lat: 6.6, r: 2.2 }),
    pedestal: Object.freeze({ d: 67, lat: 0, w: 6, h: 4.5 }),
    /**
     * off the mat, on the background, at your right hand; turned to face you. With 2–5 seats the
     * star's arm is wider there, so the box moves out (0.25 cm steps) until every corner clears the
     * star's outline by `clearCm` (lane F, DECISIONS). WP-02 item 24: no longer drawn (its controls live
     * above the settings wheel); the anchor stays so the layout tests and the camera framing keep working.
     */
    slider: Object.freeze({ d: 52, lat: 18, w: 10, h: 7, offMat: true, clearCm: 0.5 }),
  }),
  /** the deboss height map over each panel (the owner, table.md Deboss) */
  debossMapPx: Object.freeze([512, 160]),
});

// ── WP-02 (round 2 + 3, lane C): the ring, release animations, coins, spotlight, doors ─────
/**
 * The threshold ring (items 38–44, WP-02 contract). `inner` is the carved circle round the chalice and
 * the spark threshold (it is the old `TABLE.sparkRingR`); `aim` is the second, invisible radius
 * (~1.6 × inner) where the wrist starts to tilt and the finger to point at the door.
 */
export const RING = Object.freeze({ inner: TABLE.sparkRingR, aim: Math.round(TABLE.sparkRingR * 1.6 * 10) / 10, widthCm: 0.55, depthCm: 0.18 });
/** Eight release animations (items 45–47, 87); `snap.seats[i].release` is 0–7. */
export const RELEASES = Object.freeze(['pressure', 'doorway', 'telescope', 'fallaway', 'knuckleWave', 'iris', 'clockwork', 'molten']);
/** Where a cursor's spark is (contract `phase`). */
export const SPARK_PHASES = Object.freeze(['hand', 'out', 'door', 'inside']);
/** The round-2 lane C numbers; each says who asked for it. */
export const ROUND2 = Object.freeze({
  /** item 48: coins a lot bigger (about 1.7 × on every denomination) */
  /** wave 2b row 8: the server waits for the client's showdown (2.4 s) and each pot's payout (0.7 + 1.1 + 0.25 s) before the tally begins, so a fast ready never fast-forwards the ending */
  endingBaseMs: 2400 + 500, endingPerPotMs: 2050,
  /** pass 3: the ante step between every hand (Ante up / Spectate / Fold for everyone, late joiners too): its countdown */
  anteStepMs: 8000,
  coinScale: 1.9,
  /** thickness per kind, cm (was G .22 S .19 K .17; client/config/r2c.js writes these over A4's) */
  /** round 3 item 94: × 1.5 with the diameters (was G .4 S .35 K .31) */
  coinThick: Object.freeze({ G: 0.6, S: 0.52, K: 0.46 }),
  /** items 49–51: lifted coins follow the hand at this height (cm), land with the pointer's momentum */
  liftHeightCm: 3.2,
  /** item 51: below this speed (cm/s) a drop is a plain 3D stack */
  dropStackBelowCmPerS: 12,
  /** item 29: reach into another player's stack: up and down only, at most this far above its top (cm) */
  stackReachCm: 4,
  /** item 85: money → spotlight brightness; an average stack gives 0.5, this multiple of the average (or more) gives 1 */
  spotFullAtMultiple: 2,
  /** item 85: a seat with no money left has no spotlight; below this the light is off */
  spotMin: 0.04,
  /** WP-03 I-5: a turn lasts the host's hand timer, but never less than this (stand-in, questions/wp03-c.md); then auto-check, else fold */
  turnMinMs: 20_000,
  /** WP-04 C1, fix wave 3 (cap 90 s): the ante clock does not run while a human's tour is open, at most this long */
  tourCapMs: 90_000,
  /** WP-04 C3: the ante step's clock starts when its buttons are visible: the client may hold the bar this long (UI.showHoldMaxMs + a margin) after the step begins, so the server adds it */
  anteStepLeadMs: 4_000,
  /** WP-04 C3: a player who lands during the step still has at least this long to choose */
  joinerMinMs: 6_000,
});

// ── WP-05 (round 3, the owner’s flow rewrite, spec/wp-01-feedback.md Addendum 2), lane C ──────────
/**
 * Snapshot `phase`, in table order (round 3 contract). 'sheet' = loading a save / picking five; 'anteUp' =
 * the ante step before every hand; 'ready' = waiting for sparks; 'countdown' = the last seconds before the
 * draw; 'draw' = the stat is revealed and carved (nobody may bet yet); 'bet' = turns; 'showdown' and
 * 'payout' = the chalice reads every value and the coins fly to the winner.
 */
export const PHASES = Object.freeze(['lobby', 'sheet', 'anteUp', 'ready', 'countdown', 'draw', 'bet', 'showdown', 'payout', 'end']);
export const ROUND3 = Object.freeze({
  /** item 92: no turn deadline; a seat whose socket has been gone this long is folded when it is (or becomes) its turn */
  goneFoldMs: 45_000,
  /** item 89: the ante step's own time (Ante up on the mat; the host's dialogue) */
  anteStepMs: 20_000,
  /** items 89–90: after the step the antes fly at once, then this short countdown before the draw */
  preDrawMs: 3_000,
  /** fix wave 3 item 3: a late joiner (join paper up, loading a save or picking) counts as undecided in the ante step, at most this long */
  joinHoldMs: 45_000,
  /** fix wave 3 items 2–3: when a hold (a tour, a joiner) ends, the step's clock resumes with at least this long left */
  resumeMinMs: 12_000,
  /** item 90: the stat is revealed and its name carved before the first turn */
  drawShowMs: 6_000,
  /** item 96: the showdown on the client: the chalice strikes each seat still in, churns, reveals the highest */
  showdownBaseMs: 2_400, showdownPerSeatMs: 1_100, revealMs: 2_200,
  /** item 96: every coin on the table is magnetised to the winner (per pot) */
  magnetMs: 2_400,
  /** item 95: `stage` messages per second per seat (the final one always goes) */
  stagePerSecond: 12,
  /** item 94: coins 1.5 × bigger again (on top of ROUND2.coinScale) */
  coinScale: 1.5,
  /**
   * item 93: the bank mat, a semicircle on the left edge of your arm (the edge from your point to the valley on your left),
   * bulging outward. `t` = where its centre sits along that edge (0 = valley, 1 = point; never nearer the valley than its
   * radius); `r` = its radius, shrunk where the next arm is close (`clearCm` from it).
   */
  bank: Object.freeze({ t: 0.6, r: 24, clearCm: 0.3 }),
  /**
   * item 93: what stands in the bank, in its own frame (u along the mat's edge, + toward your point; h outward from the
   * edge), for a bank of radius `ref`; scaled by radius ÷ ref. Six tower spots (near row first) of radius `towerR`
   * (a Galleon), and the big Knuts counter, a round plaque of radius `counter.r`, between the outer two.
   */
  bankSlots: Object.freeze({ ref: 24, towerR: 4.05, towers: Object.freeze([[-4.25, 4.8], [4.25, 4.8], [-12.75, 4.8], [12.75, 4.8], [-11.4, 12.95], [11.4, 12.95]].map(p => Object.freeze(p))), counter: Object.freeze({ u: 0, h: 14.7, r: 6.2 }) }),
});

/** WP-08 (round 4, the owner’s night play-test, Addendum 3). */
export const ROUND4 = Object.freeze({
  /** item 108: once every seated, non-sitting-out player has anted, the countdown to the draw is exactly this */
  allInCountdownMs: 5_000,
});

// ── Camera (the owner, table.md "Camera") ─────────────────────────────────────────────────────
export const CAMERA = Object.freeze({
  fovDeg: 30,
  pitchDeg: 55,
  /** eases 8% toward your installation while your card is up */
  cardEase: 0.08,
  /** framing margin around the star's points, cm */
  marginCm: 6,
});

// ── Colours (the owner, table.md) ─────────────────────────────────────────────────────────────
export const COLOURS = Object.freeze({
  doorBeam: '#ffb347',
  bowlDefault: '#7a3cff',
  selectRim: '#ff8a2a',
  roughNumber: '#ffa62b',
});

const config = { PHASES, ROUND3, GAUNTLET_SUBPIECES, PROTOCOL_VERSION, COINS, KNUTS, CENTS_PER_GALLEON, BUY_INS, DEFAULT_BUY_IN, ANTES, DEFAULT_ANTE, TOWER_MAX_COINS, TOWERS_MAX, SEATS, PICKS, NAME, MATS, BACKGROUNDS, MODES, VELVET_HUE_DEFAULT, MAX_STATS, GAUNTLET_PIECES, BRIGHTNESS, SLIDER_BARS, STATES, HAND_STEPS, ACTIONS, WASHES, LIMITS, TIMING, ROUND1, RING, RELEASES, SPARK_PHASES, ROUND2, TABLE, CAMERA, COLOURS };
export default config;
