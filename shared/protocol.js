// @ts-check
/**
 * The wire protocol, version 1 (the owner, backend.md "Messages are small JSON with a protocol version";
 * the message table in the herder kit's agents/f-foundation.md). Pure code, no DOM; the server
 * (worker/) and the client (client/net/) both validate with these functions. FROZEN after stage 1.
 *
 * Every message is one JSON object `{v: 1, t: '<type>', …}`. One validator per type checks the
 * shape, string lengths and number ranges; unknown keys are rejected on client → server messages
 * (the server never trusts a client) and on every server → client message except inside the
 * snapshot's `seats[]` and `ev.d` bodies, whose extra keys are allowed so the server can add detail
 * without a protocol bump (the hidden-value test still reads every frame).
 *
 *   parse(text, 'c2s' | 's2c')   → {ok: true, msg} | {ok: false, code, error}   (size limit, JSON, shape)
 *   validate(msg, dir)           → same, for an already parsed object
 *   encode(t, body)              → the JSON text of {v: 1, t, …body} (throws if it doesn't validate)
 *   C2S / S2C                    the type names by direction
 *   ERR                          error codes for `err` messages
 *   GAME_EVENTS                  the `ev` event types (the cinematics' cues), in game order
 */
import C, { PHASES, RELEASES, SPARK_PHASES, PROTOCOL_VERSION, LIMITS, SEATS, PICKS, NAME, MATS, BACKGROUNDS, MODES, MAX_STATS, GAUNTLET_PIECES, GAUNTLET_SUBPIECES, BRIGHTNESS, SLIDER_BARS, STATES, HAND_STEPS, ACTIONS, BUY_INS, ANTES } from './config.js';

export const VERSION = PROTOCOL_VERSION;

/** Client → server types. */
export const C2S = Object.freeze(['hello', 'setup', 'open', 'anteUp', 'stats', 'picks', 'ready', 'unready', 'cursor', 'colours', 'slider', 'action', 'coins', 'rebuy', 'newGame', 'setAnte', 'nextRound', 'gameSettings', 'anteChoice', 'lift', 'potTouch', 'spotlight', 'tour', 'stage', 'act', 'ante', 'cashOut']);
/** Server → client types. */
export const S2C = Object.freeze(['welcome', 'snap', 'you', 'cursor', 'ev', 'err', 'error']);

/** Join failures (`error.code`, WP-01 item 1): sent instead of a seat, then the socket closes with 4404. */
export const JOIN_ERRORS = Object.freeze(['no-table', 'table-full', 'table-ended']);
/** Host game settings (WP-01 items 21, 26): limits for `setAnte` / `gameSettings`. */
/** WP-01 items 82–83: what each player chooses at every ante-up. */
export const ANTE_CHOICES = Object.freeze(['ante', 'spectate', 'fold']);
export const GAME_SETTINGS = Object.freeze({ anteMin: 1, anteMax: 3944, handTimerMin: 5, handTimerMax: 60 });

/** Error codes (`err.code`). */
export const ERR = Object.freeze({
  BAD_JSON: 'bad-json', TOO_BIG: 'too-big', BAD_VERSION: 'bad-version', BAD_TYPE: 'bad-type', BAD_SHAPE: 'bad-shape',
  RATE: 'rate-limited', NOT_HOST: 'not-host', WRONG_STATE: 'wrong-state', NOT_YOUR_TURN: 'not-your-turn',
  BAD_ACTION: 'bad-action', BAD_NAME: 'bad-name', LOBBY_FULL: 'lobby-full', NO_LOBBY: 'no-lobby', BAD_TOKEN: 'bad-token',
  WRONG_GAME: 'wrong-game', BAD_PICKS: 'bad-picks', NO_REBUY: 'no-rebuy', SERVER: 'server',
});

/**
 * Game events (`ev.e`), the cues the cinematics follow, with their data (`ev.d`):
 *   joined {seat, name}  left {seat}  reconnected {seat}  hosted {seat}
 *   setup {game, buyIn, ante, picks, hue, seats}  opened {}
 *   antedUp {seat, coins: {G,S,K}}  votes {mat, background, mode}  statsLoaded {seat, count}  picked {seat}
 *   ready {seat}  unready {seat}  countdown {endsAt, ms}  countdownCancel {}  sitOut {seat, on}  cashOutVote {seat, on, yes, needed}
 *   votesLocked {mat, background, mode}  handStart {hand, button, dealtIn: seat[]}
 *   ante {seat, knuts, coins: {G,S,K}}  draw {stat: {id, name, label, group, unit}, remaining, total}  (WP-08: no `void` any more; every draw has numbers)
 *   turn {seat, toCall, minRaise}  action {seat, kind, to?, paid, coins: {G,S,K}}  change {seat, coins: {G,S,K}}
 *   showdown {seats: seat[]}  reveal {seat, value}  winner {winners: seat[], value}  (WP-08: after the reveals)  payout {pots: [{amount, winners: seat[], shares: knuts[]}]}
 *   tally {remaining}  button {seat}  rebuy {seat, knuts}  colours {seat}  coinsRest {seat}  end {why: 'pile'|'cashOut'}  settle {settle}
 *   newGame {seats: seat[]}  (host, at the end: same seats and colours, fresh ledger and pile; then `opened`)
 *   settings {anteKnuts, ante, handTimerS, pending}  (WP-01 21/26: host settings applied, or queued for the end of the hand)
 *   anteChoice {seat, choice}  (WP-01 83)
 *   potTouch {seat, x, y, k}  coinDrop {seat, tower, n, vx, vy}  (WP-02, transient: ev.n = 0, never stored)
 *   pileIn {seats: [{seat, n}], total}  (WP-08 item 106: picks locked and flown into the chalice; a late joiner's own picks too)
 *   antesFly {seats: seat[], amount}  (round 3 item 89: once, when the ante step ends; every seat's ante flies at once)
 *   stage {seat, amount}  (round 3 item 95: a seat's live bet total on its mat, Knuts; also in snap.seats[i].stagedLive)
 *   nextRound {seat, ready}   (WP-01 20)   countdown/countdownCancel may carry {phase: 'anteUp'|'sheet'} (WP-01 18)
 */
export const GAME_EVENTS = Object.freeze([
  'joined', 'left', 'reconnected', 'hosted', 'setup', 'opened', 'antedUp', 'votes', 'statsLoaded', 'picked',
  'ready', 'unready', 'countdown', 'countdownCancel', 'sitOut', 'cashOutVote', 'votesLocked', 'handStart',
  'ante', 'draw', 'void', 'turn', 'action', 'change', 'showdown', 'reveal', 'payout', 'tally', 'button',
  'rebuy', 'colours', 'coinsRest', 'end', 'settle', 'newGame',
  'settings', 'nextRound', 'anteChoice',
  'potTouch', 'coinDrop',
  'antesFly', 'stage',
  'winner', 'pileIn',
]);

// ── A tiny schema kit ─────────────────────────────────────────────────────────────────────
/** @typedef {(v: any, path: string) => string | null} Check  null = fine, else an error */

/** @param {number} min @param {number} max @param {RegExp} [re] @returns {Check} */
const str = (min, max, re) => (v, p) => {
  if (typeof v !== 'string') return `${p}: expected a string`;
  if (v.length < min || v.length > max) return `${p}: length ${v.length} outside ${min}–${max}`;
  if (re && !re.test(v)) return `${p}: bad characters`;
  return null;
};
/** @param {number} min @param {number} max @returns {Check} */
const int = (min, max) => (v, p) => (Number.isInteger(v) && v >= min && v <= max ? null : `${p}: expected an integer ${min}–${max}`);
/** @param {number} min @param {number} max @returns {Check} */
const num = (min, max) => (v, p) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? null : `${p}: expected a number ${min}–${max}`);
/** @type {Check} */
const bool = (v, p) => (typeof v === 'boolean' ? null : `${p}: expected true or false`);
/** @param {readonly any[]} list @returns {Check} */
const oneOf = list => (v, p) => (list.includes(v) ? null : `${p}: expected one of ${list.join(', ')}`);
/** @param {Check} c @returns {Check} */
const nullable = c => (v, p) => (v === null ? null : c(v, p));
/** @param {Check} item @param {number} min @param {number} max @param {{unique?: boolean}} [o] @returns {Check} */
const arr = (item, min, max, o = {}) => (v, p) => {
  if (!Array.isArray(v)) return `${p}: expected a list`;
  if (v.length < min || v.length > max) return `${p}: ${v.length} items, expected ${min}–${max}`;
  for (let i = 0; i < v.length; i++) { const e = item(v[i], `${p}[${i}]`); if (e) return e; }
  if (o.unique && new Set(v.map(x => JSON.stringify(x))).size !== v.length) return `${p}: items must be different`;
  return null;
};
const OPT = Symbol('optional');
/** @param {Check} c @returns {Check & {[OPT]: true}} */
const opt = c => Object.assign((/** @type {any} */ v, /** @type {string} */ p) => c(v, p), { [OPT]: /** @type {true} */ (true) });
/**
 * @param {Record<string, Check>} shape @param {{extra?: boolean}} [o]  extra = allow unknown keys
 * @returns {Check}
 */
const obj = (shape, o = {}) => (v, p) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return `${p}: expected an object`;
  for (const [k, c] of Object.entries(shape)) {
    if (!(k in v) || v[k] === undefined) { if (/** @type {any} */ (c)[OPT]) continue; return `${p}.${k}: missing`; }
    const e = c(v[k], `${p}.${k}`);
    if (e) return e;
  }
  if (!o.extra) for (const k of Object.keys(v)) if (!(k in shape)) return `${p}.${k}: unknown key`;
  return null;
};
/** @param {Check} c @returns {Check} any plain JSON object (bounded depth by the size limit) */
const anyObj = c => (v, p) => (v && typeof v === 'object' && !Array.isArray(v) ? c(v, p) : `${p}: expected an object`);

// ── Shared pieces ─────────────────────────────────────────────────────────────────────────
const seat = int(0, SEATS.max - 1);
const knuts = int(0, 1e9);
const coinCount = int(0, 100_000);
const coinSet = obj({ G: coinCount, S: coinCount, K: coinCount });
const NAME_RE = new RegExp(NAME.pattern, 'u');
/** names: letters, numbers and spaces; no links (backend.md) */
const name = (/** @type {any} */ v, /** @type {string} */ p) => str(NAME.min, NAME.max, NAME_RE)(v, p) ?? (/(https?:|www\.|\.\w{2,}\/)/i.test(v) ? `${p}: no links` : null);
const token = str(16, 64, /^[A-Za-z0-9_-]+$/);
const id = (/** @type {number} */ max) => str(1, max, /^[A-Za-z0-9_.:\-/ ]+$/);
const gameId = str(1, 32, /^[a-z0-9][a-z0-9-]*$/);
const label = str(1, 128);
const tableCm = num(-500, 500);
const ms = num(0, 1e13);
export const STAT = obj({ id: id(160), group: id(64), label, value: num(0, Number.MAX_SAFE_INTEGER), unit: str(0, 32) });
/** The public half of a stat (the name, never the value). */
export const STAT_NAME = obj({ id: id(160), group: id(64), label, unit: str(0, 32), name: opt(label) }); // WP-08: `name` = what the chalice shows
const colour = obj({ h: num(0, 360), b: num(BRIGHTNESS.min, BRIGHTNESS.max) });
const colours = obj({ ...Object.fromEntries(GAUNTLET_PIECES.map(k => [k, colour])), ...Object.fromEntries(GAUNTLET_SUBPIECES.map(k => [k, opt(colour)])) });
/** WP-02 contract: what a cursor carries besides x, y, pose, mode (every field optional; G fills, C relays at ≥ 20 Hz). */
const cursorExtra = {
  /** index curl 0..1 (0.5 while the mouse is down) */ curl: opt(num(0, 1)),
  /** open-palm flip */ palm: opt(bool),
  /** where the spark is */ phase: opt(oneOf(SPARK_PHASES)),
  /** coins held 0..1 */ lift: opt(num(0, 1)),
  /** screen position 0..1, for wrist and arm pose; `su`/`sv` on the wire because `v` is the protocol-version key (the contract's u,v) */ su: opt(num(0, 1)), sv: opt(num(0, 1)),
  /** camera zoom 0..200 (item 53–59) */ zoom: opt(num(-100, 200)),
  /** WP-09 item 130: the player is not here (tab hidden): their gauntlet opens and waits */ away: opt(bool),
};
const POSES = ['hover', 'point', 'pinch', 'drag', 'carry', 'display', 'tap', 'flat', 'stretch', 'rest'];
const votes = obj({ mat: oneOf(MATS), background: oneOf(BACKGROUNDS), mode: oneOf(MODES) });
const tally = (/** @type {readonly string[]} */ keys) => obj(Object.fromEntries(keys.map(k => [k, int(0, SEATS.max)])));

/** A seat in the public snapshot (null = empty chair). Never holds stats, picks or values. */
export const SNAP_SEAT = nullable(obj({
  seat, name, connected: bool, host: bool,
  anted: bool, picked: bool, ready: bool, sittingOut: bool, cashOut: bool,
  inHand: bool, folded: bool, allIn: bool,
  /** coins on the towers and staged on the table, by kind */
  towers: coinSet, staged: coinSet,
  /** everything this player bought in (buy-in plus rebuys), Knuts */
  bought: knuts,
  colours: nullable(colours),
  /** WP-01 83: this seat's choice for the next hand ('spectate' stays until changed; the others reset after each hand) */
  choice: opt(nullable(oneOf(ANTE_CHOICES))),
  /** WP-01 82: watching, not playing: not bought in yet (e.g. joined mid-game), spectating, folded out, or not dealt into the hand on */
  spectator: opt(bool),
  /** WP-02 contract: this seat's release animation, 0–7, drawn by the server when the seat joins and kept for the game */
  release: opt(int(0, RELEASES.length - 1)),
  /** WP-02 item 85: spotlight brightness 0..1 from this seat's money, computed by the server */
  spot: opt(num(0, 1)),
  /** round 3 item 95: the Knuts this seat has thrown onto its mat this turn, live while coins move (display; the money moves on `act`) */
  stagedLive: opt(knuts),
  /** round 3 item 89: pressed Ante up in the current ante step */
  anteIn: opt(bool),
}, { extra: true }));

/** {ante?, handTimerS?, mat?, background?}: host game settings (WP-01 26). */
const gameSettingsBody = obj({
  ante: opt(int(GAME_SETTINGS.anteMin, GAME_SETTINGS.anteMax)),
  handTimerS: opt(int(GAME_SETTINGS.handTimerMin, GAME_SETTINGS.handTimerMax)),
  mat: opt(oneOf(MATS)), background: opt(oneOf(BACKGROUNDS)),
});
/** {"0": true, "3": false}: a flag per seat. @type {Check} */
const seatFlags = (v, p) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return `${p}: expected an object`;
  for (const [k, b] of Object.entries(v)) {
    if (!/^[0-7]$/.test(k)) return `${p}.${k}: not a seat`;
    if (typeof b !== 'boolean') return `${p}.${k}: expected true or false`;
  }
  return null;
};

/** The public snapshot: the same for every seat (the owner, flow.md; hidden numbers never in it). */
export const SNAPSHOT = obj({
  code: str(4, 12, /^[A-Z0-9]+$/),
  state: oneOf(STATES),
  /** round 3: where the table is, in the owner’s order (shared/config.js PHASES) */
  phase: oneOf(PHASES),
  step: nullable(oneOf(HAND_STEPS)),
  hand: int(0, 1e6),
  n: int(SEATS.min, SEATS.max),
  game: nullable(gameId),
  buyIn: nullable(oneOf(BUY_INS.map(b => b.id))),
  ante: nullable(oneOf(ANTES.map(a => a.id))),
  picks: int(PICKS.min, PICKS.max),
  hue: num(0, 360),
  host: nullable(seat),
  button: nullable(seat),
  turn: nullable(seat),
  /** WP-03 I-5: server time (ms) when the current turn is auto-played (check, else fold); null when nobody is on turn */
  turnEndsAt: nullable(ms),
  seats: arr(SNAP_SEAT, SEATS.min, SEATS.max),
  votes: obj({ mat: tally(MATS), background: tally(BACKGROUNDS), mode: tally(MODES) }),
  locked: nullable(votes),
  pot: obj({ total: knuts, pots: arr(obj({ amount: knuts, seats: arr(seat, 0, SEATS.max) }), 0, SEATS.max) }),
  toCall: knuts,
  minRaise: knuts,
  pile: obj({ remaining: int(0, PICKS.max * SEATS.max * 4), total: opt(int(0, PICKS.max * SEATS.max * 4)) }), // WP-08: the round = the pile; `total` = how many went in at the lock
  /** WP-08 item 115: in the ante step, who the table still waits for and why (empty outside it) */
  anteWait: opt(arr(obj({ seat, why: oneOf(['ante', 'rebuy', 'pick', 'join', 'tour']) }), 0, SEATS.max)),
  drawn: nullable(STAT_NAME),
  revealed: arr(obj({ seat, value: num(0, Number.MAX_SAFE_INTEGER) }), 0, SEATS.max),
  countdown: nullable(obj({ endsAt: ms, ms: num(0, 120_000), hold: opt(oneOf(['tour', 'join'])), who: opt(arr(seat, 0, SEATS.max)), resumeMs: opt(num(0, 120_000)) })), // fix wave 3: a held ante step says why (a tour, a joiner) and who
  cashOut: obj({ yes: int(0, SEATS.max), needed: int(0, SEATS.max) }),
  /** the settle-up result, once the game ends (shared/settle.js's output) */
  settle: nullable(anyObj(() => null)),
  /** the number of the last `ev` sent */
  ev: int(0, 1e9),
  /** server time of this snapshot (ms since epoch), for countdowns */
  now: ms,
  // ── WP-01 Round 1 (lane R1-S) ──
  /** the ante in Knuts (WP-01 16/21): set from the moment the table opens; `ante` above stays the chart id, or null for a custom amount */
  anteKnuts: knuts,
  /** seconds of the countdown before each hand (WP-01 26, "hand timer") */
  handTimerS: int(GAME_SETTINGS.handTimerMin, GAME_SETTINGS.handTimerMax),
  /** host settings waiting for the end of the current hand, or null */
  pending: nullable(gameSettingsBody),
  /** the host's mat / background over the votes (WP-03 pass 2), or null */
  forced: nullable(obj({ mat: opt(oneOf(MATS)), background: opt(oneOf(BACKGROUNDS)) })),
  /** end screen: who pressed "Next round" (WP-01 20), keyed by seat */
  nextRound: seatFlags,
  /** WP-02 contract: seat indices that have a door this hand; changes only at ante-up (items 81–82) */
  doors: arr(seat, 0, SEATS.max),
  /** pass 3: true while state 'anteUp' is the short ante step between two hands (everyone chooses; the table is already playing) */
  between: bool,
  /** YOUR last picks (only ever your own seat's; [] in everyone else's copy) (WP-01 12) */
  lastPicks: arr(id(160), 0, PICKS.max),
});

// ── One validator per type ─────────────────────────────────────────────────────────────────
const body = {
  c2s: {
    hello: obj({ name, token: opt(token) }),
    setup: obj({ game: gameId, buyIn: oneOf(BUY_INS.map(b => b.id)), ante: oneOf(ANTES.map(a => a.id)), picks: int(PICKS.min, PICKS.max), hue: num(0, 360), seats: int(SEATS.min, SEATS.max) }),
    open: obj({}),
    anteUp: votes,
    stats: obj({ adapter: gameId, stats: arr(STAT, 1, MAX_STATS) }),
    picks: obj({ ids: arr(id(160), PICKS.min, PICKS.max, { unique: true }) }),
    ready: obj({}),
    unready: obj({}),
    cursor: obj({ x: tableCm, y: tableCm, z: opt(num(-50, 200)), pose: oneOf(POSES), mode: oneOf(['gauntlet', 'spark']), ...cursorExtra }),
    /** WP-02 items 29, 49–51: coins held / put down. tower = coin kind id, n = how many; display only, never money */
    lift: obj({ tower: oneOf(['G', 'S', 'K']), n: int(0, 100), on: bool, owner: opt(seat), bet: opt(bool), vx: opt(num(-400, 400)), vy: opt(num(-400, 400)), x: opt(tableCm), y: opt(tableCm) }),
    /** WP-02 item 85: your spotlight's light switch; its brightness (snap.seats[i].spot) is computed from your money on the server */
    spotlight: obj({ on: bool }),
    /** WP-04 C1: your first-time tour is open (on) or over (off): the first hand's countdown waits for it (at most ROUND2.tourCapMs) */
    tour: obj({ on: bool }),
    /** WP-02 item 64: a touch on the chalice's surface, chalice coordinates, k = strength */
    potTouch: obj({ x: num(-1, 1), y: num(-1, 1), k: num(0, 1) }),
    colours: obj({ pieces: colours }),
    slider: obj({ bar: oneOf(SLIDER_BARS), on: bool }),
    action: obj({ kind: oneOf(ACTIONS), to: opt(knuts), coins: coinSet }),
    coins: obj({ coins: arr(obj({ id: id(32), x: tableCm, y: tableCm, a: num(-720, 720) }), 0, 200) }),
    rebuy: obj({}),
    /** host only, state `end`: a new game at the same table (requests/b3.md 2, lane Z) */
    newGame: obj({}),
    /** host only, any time before the game ends; applied at once outside a hand, else at its end (WP-01 21) */
    setAnte: obj({ ante: int(GAME_SETTINGS.anteMin, GAME_SETTINGS.anteMax) }),
    /** a non-host's "I'm in" on the end screen; controls nothing (WP-01 20) */
    nextRound: obj({ ready: bool }),
    /** host only; applied at the end of the current hand (at once outside a hand) (WP-01 26) */
    gameSettings: gameSettingsBody,
    /** at every ante-up: Ante up (= ready; in the buy-in phase too, with the votes), Spectate, or Fold (out for the next hand only) (WP-01 83) */
    anteChoice: obj({ choice: oneOf(ANTE_CHOICES), mat: opt(oneOf(MATS)), background: opt(oneOf(BACKGROUNDS)), mode: opt(oneOf(MODES)) }),
    /** round 3 item 95: the Knuts now on your mat (coins thrown from your bank), live; relayed as snap.seats[i].stagedLive */
    stage: obj({ amount: knuts }),
    /** round 3 item 91: a mat button: Raise (bets your staged total), Call, Check, Fold or All in */
    act: obj({ kind: oneOf(ACTIONS), coins: opt(coinSet) }), // coins: the ones thrown on the mat, paid first (a hint)
    /** round 3 item 89: the Ante up button on your mat (the host's dialogue sends the same) */
    ante: obj({}),
    /** round 3 item 97: your Cash out slider; the game ends after the hand once every seated player has it on */
    cashOut: obj({ on: bool }),
  },
  s2c: {
    welcome: obj({ seat, token, host: bool, snap: SNAPSHOT }),
    snap: obj({ snap: SNAPSHOT }),
    you: obj({ adapter: nullable(gameId), stats: arr(STAT, 0, MAX_STATS), picks: arr(id(160), 0, PICKS.max) }),
    cursor: obj({ cursors: arr(obj({ seat, x: tableCm, y: tableCm, z: opt(num(-50, 200)), pose: oneOf(POSES), mode: oneOf(['gauntlet', 'spark']), ...cursorExtra }), 1, SEATS.max) }),
    /** n = 0 marks a transient event (potTouch, coinDrop): relayed, never stored or replayed */
    ev: obj({ n: int(0, 1e9), e: oneOf(GAME_EVENTS), d: anyObj(() => null), at: ms }),
    err: obj({ code: oneOf(Object.values(ERR)), msg: str(0, 200) }),
    /** a join that cannot happen (WP-01 1); the socket closes right after with code 4404 */
    error: obj({ code: oneOf(JOIN_ERRORS), msg: str(0, 200) }),
  },
};

/** Validators by direction and type: `validators.c2s.hello(msg)` → null | error. */
export const validators = Object.freeze({
  c2s: Object.freeze(Object.fromEntries(C2S.map(t => [t, (/** @type {any} */ m) => check('c2s', t, m)]))),
  s2c: Object.freeze(Object.fromEntries(S2C.map(t => [t, (/** @type {any} */ m) => check('s2c', t, m)]))),
});

/** @param {'c2s'|'s2c'} dir @param {string} t @param {any} m */
function check(dir, t, m) {
  const { v, t: _t, ...rest } = m;
  void v; void _t;
  return /** @type {any} */ (body[dir])[t](rest, t);
}

/** @typedef {{ok: true, msg: any} | {ok: false, code: string, error: string}} Result */

/**
 * Validate a parsed message.
 * @param {any} msg @param {'c2s'|'s2c'} dir @returns {Result}
 */
export function validate(msg, dir) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return { ok: false, code: ERR.BAD_SHAPE, error: 'not an object' };
  if (msg.v !== VERSION) return { ok: false, code: ERR.BAD_VERSION, error: `protocol version ${msg.v}, expected ${VERSION}` };
  const types = dir === 'c2s' ? C2S : S2C;
  if (!types.includes(msg.t)) return { ok: false, code: ERR.BAD_TYPE, error: `unknown type ${String(msg.t).slice(0, 20)}` };
  const e = check(dir, msg.t, msg);
  return e ? { ok: false, code: ERR.BAD_SHAPE, error: e } : { ok: true, msg };
}

/**
 * Parse and validate one frame.
 * @param {string} text @param {'c2s'|'s2c'} dir @returns {Result}
 */
export function parse(text, dir) {
  if (typeof text !== 'string') return { ok: false, code: ERR.BAD_JSON, error: 'not text' };
  if (byteLength(text) > LIMITS.messageBytes && dir === 'c2s') return { ok: false, code: ERR.TOO_BIG, error: `over ${LIMITS.messageBytes} bytes` };
  let msg;
  try { msg = JSON.parse(text); } catch { return { ok: false, code: ERR.BAD_JSON, error: 'not JSON' }; }
  return validate(msg, dir);
}

/**
 * Build one message's text. Throws on a message that wouldn't validate (a bug in the sender).
 * The direction is the type's own (types shared by both directions, `cursor`, need `dir`).
 * @param {string} t @param {object} [b] @param {'c2s'|'s2c'} [dir]
 */
export function encode(t, b = {}, dir) {
  const d = dir ?? (C2S.includes(t) && !S2C.includes(t) ? 'c2s' : S2C.includes(t) && !C2S.includes(t) ? 's2c' : null);
  if (!d) throw new Error(`encode('${t}'): say which direction`);
  const msg = { v: VERSION, t, ...b };
  const r = validate(msg, d);
  if (!r.ok) throw new Error(`encode('${t}'): ${r.error}`);
  return JSON.stringify(msg);
}

/** UTF-8 byte length without TextEncoder allocations for ASCII. @param {string} s */
export function byteLength(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c >= 0xd800 && c <= 0xdbff ? (i++, 4) : 3;
  }
  return n;
}

/** An empty public snapshot (lobby state) for n seats: the server's starting point and the fake feed's. @param {number} [n] @param {string} [code] */
export function emptySnapshot(n = SEATS.default, code = 'TABLE1') {
  return {
    code, state: /** @type {const} */ ('lobby'), phase: /** @type {const} */ ('lobby'), step: null, hand: 0, n,
    game: null, buyIn: null, ante: null, picks: PICKS.default, hue: C.VELVET_HUE_DEFAULT,
    host: null, button: null, turn: null, turnEndsAt: null,
    seats: Array.from({ length: n }, () => null),
    votes: { mat: tally0(MATS), background: tally0(BACKGROUNDS), mode: tally0(MODES) },
    locked: null,
    pot: { total: 0, pots: [] }, toCall: 0, minRaise: 0,
    pile: { remaining: 0, total: 0 }, anteWait: [], drawn: null, revealed: [], countdown: null,
    cashOut: { yes: 0, needed: 0 }, settle: null, ev: 0, now: 0,
    anteKnuts: 0, handTimerS: Math.round(C.TIMING.countdownMs / 1000), pending: null, forced: null, nextRound: {}, lastPicks: [], doors: [], between: false,
  };
}
/** @param {readonly string[]} keys */
function tally0(keys) { return Object.fromEntries(keys.map(k => [k, 0])); }

/** Gauntlet poses a cursor can carry. */
export const CURSOR_POSES = Object.freeze(POSES);

const protocol = { VERSION, C2S, S2C, ERR, JOIN_ERRORS, GAME_SETTINGS, ANTE_CHOICES, GAME_EVENTS, validators, validate, parse, encode, byteLength, emptySnapshot, CURSOR_POSES, STAT, STAT_NAME, SNAPSHOT, SNAP_SEAT };
export default protocol;
