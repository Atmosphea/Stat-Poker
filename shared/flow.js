// @ts-check
/**
 * The game's eight states as a pure reducer (the owner, flow.md). OWNER: lane A2.
 *
 *   lobby → anteUp → sheet → waiting ⇄ countdown → hand → tally → (waiting | end)
 *
 *   createLobby({code, n?, now})                       → the starting state
 *   reduce(state, input, ctx)                          → {state, events, private, timers, reject?, seat?}
 *   publicSnapshot(state, now) / viewFor(state, seat, now)
 *   dueTimers(state, now) / nextTimer(state)           → which named deadlines have passed
 *   moneyCheck(state, engine?)                         → the money invariant on a state
 *
 * Pure and serialisable (the Lobby Durable Object saves it); no DOM, no clock (time comes in
 * `ctx.now`), no randomness (it comes in `ctx.random`), and `reduce` never mutates its input
 * (copy-on-write: unchanged seats keep their object identity, so the server writes only what moved).
 * The hand itself (draw pile, ledger, betting) is played by `ctx.engine`: worker/hand.js, an adapter
 * over lane A1's modules. Messages in are already validated by shared/protocol.js; `reduce` still
 * checks who may send what, when.
 *
 * Inputs (`type`, with `kind` accepted as an alias):
 *   {type: 'join', name, tokenHash?, conn?}   a socket arrives (a known tokenHash takes its seat back)
 *   {type: 'leave', seat}                     a socket closed
 *   {type: 'c2s', seat, msg}                  one client message
 *   {type: 'timer', name}                     a named deadline passed
 * Timers: countdown, tally, replay, idle, delete, auto:<seat>, gone:<seat>, free:<seat>.
 *
 * Everything sent to a seat goes through `viewFor`: other seats' stats and picks are never in it,
 * and a folded player's value never leaves the server (showdown reveals only players still in,
 * and only when more than one remains).
 */
import { emptySnapshot, ERR } from './protocol.js';
import { BUY_INS, ANTES, DEFAULT_BUY_IN, DEFAULT_ANTE, SEATS, PICKS, MATS, BACKGROUNDS, MODES, TIMING, ROUND1, RELEASES, ROUND2, ROUND3, ROUND4, KNUTS, VELVET_HUE_DEFAULT } from './config.js';
import * as settleMod from './settle.js';

/** Stage 1's marker; A2's real flow is in, so contract tests are live. */
export const STAND_IN = false;

const ZERO = () => ({ G: 0, S: 0, K: 0 });
const value = (/** @type {{G: number, S: number, K: number}} */ c) => c.G * KNUTS.G + c.S * KNUTS.S + c.K * KNUTS.K;
/** How long a gone seat counts as "yes" to cash out (the owner, A2 task: 2 minutes), and when the host may force it. */
export const GONE_YES_MS = 2 * 60_000;
export const FORCE_MS = 5 * 60_000;

/**
 * @typedef {object} FlowState
 * @property {string} code
 * @property {import('./config.js').STATES[number]} state
 * @property {number} n                 seats (2–8)
 * @property {{game: string|null, buyIn: string|null, ante: string|null, picks: number, hue: number, anteKnuts?: number, handTimerS?: number}} settings
 * @property {{ante?: number, handTimerS?: number, mat?: string, background?: string}|null} [pending]   host settings for the end of the hand (WP-01 26)
 * @property {number} [tallyFrom]   when the last hand ended (WP-01 17)
 * @property {boolean} [between]   pass 3: state 'anteUp' is the ante step between two hands
 * @property {number[]} [stepDone]   seats that have chosen in this ante step
 * @property {boolean} [autoReady]   whoever is in goes in when the step is over (after any stat sheet)
 * @property {{mat?: string, background?: string}|null} [forced]   the host's mat/background, over the votes (WP-01 26)
 * @property {Array<any|null>} seats     see `newSeat`
 * @property {number|null} host
 * @property {number} joinSeq
 * @property {number} handNo
 * @property {number|null} button
 * @property {any|null} hand             the engine's HandState while a hand is on
 * @property {number} turnAt             ms the current turn began
 * @property {Array<{seat: number, value: number}>} revealed
 * @property {any|null} drawn            {id, group, label, unit} of the stat on the table
 * @property {any} pile
 * @property {any} ledger
 * @property {{mat: string, background: string, mode: string}|null} locked
 * @property {{endsAt: number, ms: number}|null} countdown
 * @property {any|null} settle
 * @property {boolean} cashOutPending
 * @property {number} evN
 * @property {Record<string, number>} timers   name → due (ms)
 * @property {boolean} closed
 * @property {boolean} deleted
 * @property {number} createdAt
 */
/**
 * @typedef {{type?: string, kind?: string, seat?: number|null, name?: string, tokenHash?: string, conn?: string, msg?: any}} FlowInput
 * @typedef {{now: number, random: () => number, engine?: any}} FlowCtx
 * @typedef {object} FlowOutput
 * @property {FlowState} state
 * @property {Array<{n: number, e: string, d: any}>} events
 * @property {Array<{seat: number, t: string, body: object}>} private
 * @property {Array<{name: string, at?: number, cancel?: boolean}>} timers
 * @property {{code: string, msg: string}} [reject]  nothing changed; answer the sender with this `err`
 * @property {number|null} [seat]                    the seat a `join` landed in
 * @property {boolean} [rejoined]
 */

/**
 * A new lobby (state `lobby`, no seats taken).
 * @param {{code: string, n?: number, now: number}} o @returns {FlowState}
 */
export function createLobby(o) {
  const n = Math.min(SEATS.max, Math.max(SEATS.min, o.n ?? SEATS.default));
  return {
    code: o.code, state: 'lobby', n,
    settings: { game: null, buyIn: null, ante: null, picks: PICKS.default, hue: VELVET_HUE_DEFAULT },
    seats: Array.from({ length: n }, () => null), host: null, joinSeq: 0,
    handNo: 0, button: null, hand: null, turnAt: 0, revealed: [], drawn: null,
    pile: { pool: [], gone: [], picks: {}, values: {} }, ledger: { holdings: {}, bought: {}, log: [] },
    locked: null, countdown: null, settle: null, cashOutPending: false, evN: 0, pending: null, forced: null, doors: [],
    timers: { idle: o.now + TIMING.idleCloseMs, delete: o.now + TIMING.deleteAfterMs },
    closed: false, deleted: false, createdAt: o.now,
  };
}

/** @param {string} name @param {string|null} tokenHash @param {number} joinSeq @param {number} seat @param {number} hand */
function newSeat(seat, name, tokenHash, joinSeq, hand, release = 0, joinAt = 0) {
  return {
    release, joinAt, joinWaited: false,
    seat, name, tokenHash, connected: true, goneAt: /** @type {number|null} */ (null), abandoned: false, joinSeq, joinedHand: hand,
    anted: false, picked: false, ready: false, sittingOut: false, cashOut: false, vote: /** @type {any} */ (null), nextRound: false, choice: /** @type {string|null} */ (null),
    adapter: /** @type {string|null} */ (null), stats: /** @type {any[]} */ ([]), picks: /** @type {string[]} */ ([]),
    towers: ZERO(), staged: ZERO(), bought: 0, rebuys: 0, colours: /** @type {any} */ (null),
  };
}

// ── the working copy ───────────────────────────────────────────────────────────────────────
/** @param {FlowState} state @param {FlowCtx} ctx */
function begin(state, ctx) {
  const s = { ...state, seats: state.seats.slice(), timers: { ...state.timers } };
  /** @type {any} */
  const w = {
    s, ctx, now: ctx.now, events: [], private: [], timers: [], reject: null, seat: null, rejoined: false,
    ev(/** @type {string} */ e, /** @type {any} */ d) { s.evN++; w.events.push({ n: s.evN, e, d }); },
    put(/** @type {number} */ i, /** @type {any} */ patch) { s.seats[i] = { ...s.seats[i], ...patch }; },
    timer(/** @type {string} */ name, /** @type {number} */ at) { s.timers[name] = at; w.timers.push({ name, at }); },
    cancel(/** @type {string} */ name) { if (name in s.timers) { delete s.timers[name]; w.timers.push({ name, cancel: true }); } },
    priv(/** @type {number} */ seat, /** @type {string} */ t, /** @type {object} */ body) { w.private.push({ seat, t, body }); },
    fail(/** @type {string} */ code, /** @type {string} */ msg) { if (!w.reject) w.reject = { code, msg }; },
    get engine() { if (!ctx.engine) throw new Error('flow.reduce needs ctx.engine to play a hand'); return ctx.engine; },
  };
  return w;
}
/** @param {any} w @param {FlowState} before */
function finish(w, before) {
  if (w.reject) return { state: before, events: [], private: [], timers: [], reject: w.reject, seat: null, rejoined: false };
  return { state: /** @type {FlowState} */ (w.s), events: w.events, private: w.private, timers: w.timers, seat: w.seat, rejoined: w.rejoined };
}

/** @param {FlowState} s */ const occupied = s => s.seats.filter(Boolean);
/** @param {FlowState} s */ const live = s => occupied(s).filter(p => !p.abandoned);
/** @param {FlowState} s @param {number} seat */ const isHost = (s, seat) => s.host === seat;

/**
 * One step.
 * @param {FlowState} state @param {FlowInput} input @param {FlowCtx} ctx @returns {FlowOutput}
 */
export function reduce(state, input, ctx) {
  const w = begin(state, ctx);
  const type = input.type ?? input.kind;
  try {
    if (state.deleted) w.fail(ERR.NO_LOBBY, 'This table has been deleted.');
    else if (type === 'join') onJoin(w, input);
    else if (type === 'leave') onLeave(w, /** @type {number} */ (input.seat));
    else if (type === 'c2s') onMessage(w, /** @type {number} */ (input.seat), input.msg);
    else if (type === 'timer') onTimer(w, /** @type {string} */ (input.name));
    else w.fail(ERR.BAD_TYPE, 'unknown input');
  } catch (e) {
    if (e instanceof RangeError) w.fail(ERR.BAD_ACTION, e.message); else throw e;
  }
  if (!w.reject) syncAutoAct(w);
  return finish(w, state);
}

// ── join, leave ────────────────────────────────────────────────────────────────────────────
/** Nobody can act as host: none yet, or their seat was freed or left behind. @param {any} s */
function hostless(s) { return s.host === null || !s.seats[s.host] || !!s.seats[s.host].abandoned; }

/** @param {any} w @param {FlowInput} input */
function onJoin(w, input) {
  const s = w.s;
  if (s.closed) return w.fail(ERR.NO_LOBBY, 'This table has closed.');
  const name = String(input.name ?? '');
  const known = input.tokenHash ? s.seats.findIndex((/** @type {any} */ p) => p && !p.abandoned && p.tokenHash === input.tokenHash) : -1;
  if (known >= 0) {
    w.put(known, { connected: true, goneAt: null });
    for (const t of ['gone', 'free', 'auto']) w.cancel(`${t}:${known}`);
    w.cancel('idle');
    if (hostless(s)) { s.host = known; w.ev('hosted', { seat: known }); }
    w.seat = known; w.rejoined = true;
    w.ev('reconnected', { seat: known });
    if (s.state === 'end') return;
    return;
  }
  if (s.state === 'end') return w.fail(ERR.WRONG_STATE, 'The game has ended.');
  if (s.seats.some((/** @type {any} */ p) => p && !p.abandoned && p.name.toLowerCase() === name.toLowerCase())) return w.fail(ERR.BAD_NAME, 'That name is taken at this table.');
  let free = s.seats.findIndex((/** @type {any} */ p) => !p);
  // pass 3: a late joiner at a full table adds a seat (n grows, up to the maximum); the table re-lays for n+1
  if (free < 0 && s.state !== 'lobby' && s.n < SEATS.max) { s.n++; s.seats = [...s.seats, null]; free = s.n - 1; }
  if (free < 0) return w.fail(ERR.LOBBY_FULL, 'The table is full.');
  s.joinSeq++;
  const orphaned = hostless(s); // read before the seat is filled: it may be the old host's
  s.seats[free] = newSeat(free, name, input.tokenHash ?? null, s.joinSeq, s.handNo, Math.min(RELEASES.length - 1, Math.floor((w.ctx.random ? w.ctx.random() : Math.random()) * RELEASES.length)), w.now);
  w.cancel('idle');
  w.seat = free;
  w.ev('joined', { seat: free, name });
  // fix wave 3 item 3: someone who lands inside the ante step is undecided until they have joined and picked (capped)
  reviewAnteHold(w);
  // WP-04 C3: someone who lands inside the ante step still has time to choose
  if (s.state === 'anteUp' && s.between && s.countdown && !s.countdown.hold && s.countdown.endsAt - w.now < ROUND2.joinerMinMs) {
    s.countdown = { endsAt: w.now + ROUND2.joinerMinMs, ms: ROUND2.joinerMinMs };
    w.timer('anteUp', s.countdown.endsAt);
    w.ev('countdown', { endsAt: s.countdown.endsAt, ms: ROUND2.joinerMinMs, phase: 'anteUp' });
  }
  if (orphaned) { s.host = free; w.ev('hosted', { seat: free }); }
}

/** @param {any} w @param {number} seat */
function onLeave(w, seat) {
  const s = w.s, p = s.seats[seat];
  if (!p || !p.connected) return;
  w.put(seat, { connected: false, goneAt: w.now });
  w.ev('left', { seat });
  w.timer(`gone:${seat}`, w.now + GONE_YES_MS);
  w.timer(`free:${seat}`, w.now + TIMING.seatHoldMs);
  if (!s.seats.some((/** @type {any} */ q) => q && q.connected)) w.timer('idle', w.now + TIMING.idleCloseMs);
  if (s.state === 'countdown' || s.state === 'waiting' || (s.state === 'anteUp' && s.between)) maybeEndByCashOut(w);
  reviewAnteHold(w);
}

// ── client messages ────────────────────────────────────────────────────────────────────────
/** @param {any} w @param {number} seat @param {any} msg */
function onMessage(w, seat, msg) {
  const s = w.s, me = s.seats[seat];
  if (!me) return w.fail(ERR.BAD_TOKEN, 'You have no seat here.');
  if (s.closed) return w.fail(ERR.NO_LOBBY, 'This table has closed.');
  const st = s.state;
  const host = () => { if (!isHost(s, seat)) { w.fail(ERR.NOT_HOST, 'Only the host can do that.'); return false; } return true; };
  switch (msg.t) {
    case 'hello': return w.fail(ERR.WRONG_STATE, 'You are already seated.');
    case 'cursor': return; // presence is the Lobby's, never the reducer's
    case 'tour': { // WP-04 C1: your first-time tour is open / over; the countdown waits for it (never more than ROUND2.tourCapMs)
      const was = (me.tourUntil ?? 0) > w.now;
      if (!!msg.on === was) return;
      w.put(seat, { tourUntil: msg.on ? w.now + ROUND2.tourCapMs : 0 });
      if (st === 'countdown') rearmCountdown(w);
      reviewAnteHold(w); // fix wave 3 item 2: the ante clock stops while a human's tour is open
      return;
    }
    case 'setup': {
      if (!host()) return;
      if (st !== 'lobby') return w.fail(ERR.WRONG_STATE, 'The game is already set up.');
      const taken = s.seats.reduce((a, p, i) => (p ? i + 1 : a), 0);
      if (msg.seats < taken) return w.fail(ERR.BAD_SHAPE, 'Fewer seats than players already seated.');
      s.settings = { ...s.settings, game: msg.game, buyIn: msg.buyIn, ante: msg.ante, picks: msg.picks, hue: msg.hue, anteKnuts: chartKnuts(msg.ante) };
      if (msg.seats !== s.n) { s.n = msg.seats; s.seats = Array.from({ length: s.n }, (_, i) => s.seats[i] ?? null); }
      return w.ev('setup', { game: msg.game, buyIn: msg.buyIn, ante: msg.ante, picks: msg.picks, hue: msg.hue, seats: s.n });
    }
    case 'open': {
      if (!host()) return;
      if (st !== 'lobby') return w.fail(ERR.WRONG_STATE, 'The table is already open.');
      const t = s.settings;
      s.settings = { ...t, game: t.game ?? 'valheim', buyIn: t.buyIn ?? DEFAULT_BUY_IN, ante: t.ante ?? DEFAULT_ANTE };
      if (!t.anteKnuts) s.settings.anteKnuts = chartKnuts(s.settings.ante);
      // WP-09 item 118 (the owner: "only two people joined but the table looked like four"): the table is laid for the people
      // actually seated when it opens; a late joiner grows it again (onJoin)
      const used = s.seats.reduce((a, p, i) => (p ? i + 1 : a), 0);
      const fit = Math.max(SEATS.min, used);
      if (fit < s.n) { s.n = fit; s.seats = s.seats.slice(0, fit); }
      s.state = 'anteUp';
      w.ev('opened', {});
      return;
    }
    case 'anteUp': return onAnteUp(w, seat, msg);
    case 'stats': return onStats(w, seat, msg);
    case 'picks': return onPicks(w, seat, msg);
    case 'ready': {
      if (st === 'anteUp' && s.between) { // in the ante step, a spark in the door = Ante up
        if (me.anted && me.picked && value(me.towers) <= 0) return w.fail(ERR.NO_REBUY, 'You have no coins: rebuy first.');
        return onAnteChoice(w, seat, { choice: 'ante' });
      }
      if (st === 'countdown' && s.preDraw) { // round 3: the last seconds before the draw; only those who anted are in
        if (me.anteIn) return;
        return w.fail(ERR.WRONG_STATE, 'Too late for this hand: ante up before the next one.');
      }
      if (st !== 'waiting' && st !== 'countdown') return w.fail(ERR.WRONG_STATE, 'Not now.');
      if (!me.anted || !me.picked) return w.fail(ERR.WRONG_STATE, 'Ante up and pick your stats first.');
      if (value(me.towers) <= 0) return w.fail(ERR.NO_REBUY, 'You have no coins: rebuy first.');
      if (me.ready) return;
      w.put(seat, { ready: true });
      w.ev('ready', { seat });
      if (st === 'waiting') {
        s.state = 'countdown';
        rearmCountdown(w);
      } else if (s.countdown && s.countdown.ms > handTimerMs(s) && !tourHoldUntil(s, w.now)) rearmCountdown(w); // the tour that held the clock is over (this seat joined): the normal timer
      if (everyoneReady(s)) startHand(w, readySeats(s));
      return;
    }
    case 'unready': {
      // WP-09 item 117: the spark coming home in the ante step or the last seconds before the draw never takes you out
      // (and is no refusal on the ribbon either)
      if ((st === 'anteUp' && s.between) || (st === 'countdown' && s.preDraw)) return;
      if (st !== 'countdown' && st !== 'waiting') return w.fail(ERR.WRONG_STATE, 'Not now.');
      if (!me.ready) return;
      w.put(seat, { ready: false });
      w.ev('unready', { seat });
      cancelCountdownIfEmpty(w);
      return;
    }
    case 'colours': {
      w.put(seat, { colours: msg.pieces });
      return w.ev('colours', { seat, pieces: msg.pieces });
    }
    case 'slider': {
      if (msg.bar === 'sitOut') {
        w.put(seat, { sittingOut: msg.on, ...(msg.on ? { ready: false } : {}) });
        w.ev('sitOut', { seat, on: msg.on });
        if (msg.on && st === 'countdown') { cancelCountdownIfEmpty(w); if (w.s.state === 'countdown' && everyoneReady(w.s)) startHand(w, readySeats(w.s)); }
        return;
      }
      if (msg.bar === 'cashOut') {
        w.put(seat, { cashOut: msg.on });
        const t = cashOutTally(s, w.now);
        w.ev('cashOutVote', { seat, on: msg.on, yes: t.yes, needed: t.needed });
        if (msg.on && isHost(s, seat) && forceable(s, w.now)) s.cashOutPending = true;
        return maybeEndByCashOut(w);
      }
      return; // sound / reflections: the client's own business
    }
    case 'spotlight': { // WP-02 85: the light switch; the brightness comes from money (spotOf)
      if (!!me.spotOn === !!msg.on) return;
      w.put(seat, { spotOn: !!msg.on });
      return;
    }
    case 'action': {
      if (st !== 'hand' || !s.hand || s.hand.step !== 'bet') return w.fail(ERR.WRONG_STATE, 'No betting now.');
      if (drawHeld(s, w.now)) return w.fail(ERR.WRONG_STATE, 'The number is still being drawn: betting starts in a moment.');
      if (s.hand.turn !== seat) return w.fail(ERR.NOT_YOUR_TURN, 'It is not your turn.');
      playInput(w, { type: 'action', seat, kind: msg.kind, to: msg.to, coins: msg.coins });
      if (w.reject) return;
      if (w.s.seats[seat].stagedLive) w.put(seat, { stagedLive: 0 });
      return advance(w);
    }
    case 'act': return onAct(w, seat, msg.kind, msg.coins); // round 3 item 91: a mat button
    case 'stage': { // round 3 item 95: the live total on your mat; display only, the money moves on act
      if (st !== 'hand' || !s.hand || !s.hand.dealtIn.includes(seat) || s.hand.players[seat]?.folded) {
        if (me.stagedLive) w.put(seat, { stagedLive: 0 });
        return;
      }
      const amount = Math.max(0, Math.min(msg.amount, value(me.towers)));
      if ((me.stagedLive ?? 0) === amount) return;
      w.put(seat, { stagedLive: amount });
      return w.ev('stage', { seat, amount });
    }
    case 'ante': { // round 3 item 89: the Ante up button on your mat (the host's dialogue sends the same)
      // WP-08 item 115: the step just ended (everyone else was in) and the 5 s countdown runs: you still make this hand
      if (st === 'countdown' && s.preDraw) return lateAnte(w, seat);
      if (!(st === 'anteUp' && s.between)) return w.fail(ERR.WRONG_STATE, st === 'hand' || st === 'tally' ? 'This hand is already being played: the Ante up button comes back as soon as it is over.' : 'Ante up comes before each hand.');
      if (!me.picked || value(me.towers) <= 0) return w.fail(me.picked ? ERR.NO_REBUY : ERR.WRONG_STATE, me.picked ? 'You have no coins: rebuy first.' : 'Pick your five stats first.');
      return onAnteChoice(w, seat, { choice: 'ante' });
    }
    case 'cashOut': return onMessage(w, seat, { t: 'slider', bar: 'cashOut', on: msg.on }); // round 3 item 97
    case 'coins': return w.ev('coinsRest', { seat, coins: msg.coins });
    case 'newGame': {
      // "New game, same table" (b3-show.md item 9; requests/b3.md 2, lane Z): same seats, names, tokens
      // and gauntlet colours; a fresh ledger, pile and votes; everyone antes up (buys in) again.
      if (!host()) return;
      if (st !== 'end') return w.fail(ERR.WRONG_STATE, 'The game has not ended.');
      s.seats = s.seats.map((/** @type {any} */ p) => (p && !p.abandoned
        ? { ...newSeat(p.seat, p.name, p.tokenHash, p.joinSeq, 0, p.release ?? 0), connected: p.connected, goneAt: p.goneAt, colours: p.colours, anted: !!p.anted, vote: p.vote, adapter: p.adapter, stats: p.stats }
        : null));
      // WP-08 item 106: after the settle-up a new round starts with picking (the votes and loaded saves are kept)
      s.state = 'sheet'; s.between = false; s.stepDone = []; s.autoReady = false; s.handNo = 0; s.button = null; s.hand = null; s.turnAt = 0; s.revealed = []; s.drawn = null;
      s.pile = { pool: [], gone: [], picks: {}, values: {} }; s.ledger = { holdings: {}, bought: {}, log: [] };
      s.locked = null; s.countdown = null; s.settle = null; s.cashOutPending = false; s.pending = null;
      for (const name of Object.keys(s.timers)) if (name !== 'idle' && !name.startsWith('free:')) w.cancel(name);
      w.timer('delete', w.now + TIMING.deleteAfterMs);
      w.ev('newGame', { seats: s.seats.flatMap((/** @type {any} */ p, /** @type {number} */ i) => (p ? [i] : [])) });
      w.ev('opened', {});
      s.locked = leaders(s); w.ev('votesLocked', s.locked);
      s.doors = occupied(s).filter(p => p.anted).map(p => p.seat);
      for (const p of occupied(s)) if (p.stats?.length) w.priv(p.seat, 'you', { adapter: p.adapter, stats: p.stats, picks: [] });
      return;
    }
    case 'rebuy': {
      if (st !== 'waiting' && st !== 'countdown' && !(st === 'anteUp' && s.between)) return w.fail(ERR.WRONG_STATE, 'Rebuy between hands.');
      if (!me.anted || !me.bought) return w.fail(ERR.WRONG_STATE, 'Pick your stats first.');
      if (value(me.towers) + value(me.staged) > 0) return w.fail(ERR.NO_REBUY, 'You still have coins.');
      const row = BUY_INS.find(b => b.id === s.settings.buyIn) ?? BUY_INS[0];
      bookBuyIn(w, seat, row.knuts, 'rebuy');
      w.put(seat, { towers: { ...row.coins }, bought: me.bought + row.knuts, rebuys: me.rebuys + 1 });
      return w.ev('rebuy', { seat, knuts: row.knuts });
    }
    case 'setAnte': {
      if (!host()) return;
      if (st === 'end') return w.fail(ERR.WRONG_STATE, 'The game has ended.');
      return hostSettings(w, { ante: msg.ante });
    }
    case 'gameSettings': {
      if (!host()) return;
      const g = /** @type {any} */ ({});
      for (const k of ['ante', 'handTimerS', 'mat', 'background']) if (msg[k] !== undefined) g[k] = msg[k];
      if (!Object.keys(g).length) return;
      return hostSettings(w, g);
    }
    case 'anteChoice': return onAnteChoice(w, seat, msg);
    case 'nextRound': {
      if (st !== 'end') return w.fail(ERR.WRONG_STATE, 'Next round is on the end screen.');
      if (me.nextRound === msg.ready) return;
      w.put(seat, { nextRound: msg.ready });
      return w.ev('nextRound', { seat, ready: msg.ready });
    }
    default: return w.fail(ERR.BAD_TYPE, 'Unknown message.');
  }
}

// ── WP-01 items 82–83: at every ante-up, Ante up, Spectate or Fold ──────────────────────────
/** @param {any} w @param {number} seat @param {any} msg */
function onAnteChoice(w, seat, msg) {
  const s = w.s, me = s.seats[seat], st = s.state;
  if (st === 'lobby' || st === 'end') return w.fail(ERR.WRONG_STATE, 'Not now.');
  if (st === 'hand') return w.fail(ERR.WRONG_STATE, 'Choose between hands.');
  const c = msg.choice;
  if (st === 'anteUp' && s.between) s.stepDone = [...new Set([...(s.stepDone ?? []), seat])];
  if (c === 'ante') {
    if (!me.anted) { // the buy-in phase (or a mid-game joiner): buy in with your votes
      onAnteUp(w, seat, { mat: msg.mat ?? 'velvet', background: msg.background ?? 'wood', mode: msg.mode ?? 'reveal' });
      if (w.reject) return;
    }
    w.put(seat, { choice: 'ante', ...(w.s.seats[seat].sittingOut && !w.s.seats[seat].abandoned ? { sittingOut: false } : {}) });
    w.ev('anteChoice', { seat, choice: c });
    w.ev('sitOut', { seat, on: false });
    // between hands, Ante up is the spark in (ready) once your picks are in
    const p = w.s.seats[seat];
    if ((w.s.state === 'waiting' || w.s.state === 'countdown') && p.picked && value(p.towers) > 0 && !p.ready) onMessage(w, seat, { t: 'ready' });
    if (w.s.state === 'anteUp' && w.s.between) {
      if (p.anted && p.picked && value(p.towers) > 0) {
        if (!p.anteIn) w.put(seat, { anteIn: true }); // round 3 item 89: the button goes; the mat stays empty until the hand starts
        if (!p.ready) { w.put(seat, { ready: true }); w.ev('ready', { seat }); } // the spark goes in at once
      }
      reviewAnteHold(w);
      anteUpProgress(w);
    }
    return;
  }
  // spectate (until you choose again) or fold (out for the next hand only): never dealt in
  w.put(seat, { choice: c, sittingOut: true, ready: false, anteIn: false });
  w.ev('anteChoice', { seat, choice: c });
  w.ev('sitOut', { seat, on: true });
  reviewAnteHold(w);
  if (w.s.state === 'anteUp') anteUpProgress(w);
  if (w.s.state === 'sheet') sheetProgress(w);
  if (w.s.state === 'countdown') { cancelCountdownIfEmpty(w); if (w.s.state === 'countdown' && everyoneReady(w.s)) startHand(w, readySeats(w.s)); }
}

/**
 * WP-08 item 115: an Ante up pressed in the 5 s before the draw (the step had just ended because everyone else was in,
 * or its time ran out while this player's button was still up) puts the player into this hand instead of being refused.
 * @param {any} w @param {number} seat
 */
function lateAnte(w, seat) {
  const s = w.s, me = s.seats[seat];
  if (me.anteIn || me.ready) return;
  if (!me.picked) return w.fail(ERR.WRONG_STATE, 'Pick your five stats first.');
  if (value(me.towers) <= 0) return w.fail(ERR.NO_REBUY, 'You have no coins: rebuy first.');
  w.put(seat, { anteIn: true, ready: true, choice: 'ante', ...(me.sittingOut && !me.abandoned ? { sittingOut: false } : {}) });
  w.ev('ready', { seat });
  s.doors = [...new Set([...(s.doors ?? []), seat])].sort((a, b) => a - b);
  w.ev('antesFly', { seats: [seat], amount: anteKnutsOf(s) });
}

// ── round 3 item 91: the mat buttons ─────────────────────────────────────────────────────
/**
 * Raise bets what you threw onto your mat (`stagedLive`) on top of what you have in this hand; Call / Check / Fold /
 * All in are the plain actions. The coins come out of your towers (the engine picks them; display coins go home).
 * @param {any} w @param {number} seat @param {string} kind
 */
function onAct(w, seat, kind, coins) {
  const s = w.s, me = s.seats[seat];
  if (s.state !== 'hand' || !s.hand || s.hand.step !== 'bet') return w.fail(ERR.WRONG_STATE, 'No betting now.');
  if (drawHeld(s, w.now)) return w.fail(ERR.WRONG_STATE, 'The number is still being drawn: betting starts in a moment.');
  if (s.hand.turn !== seat) return w.fail(ERR.NOT_YOUR_TURN, 'It is not your turn.');
  const hp = s.hand.players[seat], lg = w.engine.poker.legal(s.hand, seat);
  const stack = value(hp.towers), live = Math.min(me.stagedLive ?? 0, stack);
  // the coins thrown on the mat are paid first (a hint: never more than the towers hold, the engine checks)
  const hint = coins && ['G', 'S', 'K'].every(k => Number.isInteger(coins[k]) && coins[k] >= 0 && coins[k] <= (hp.towers[k] ?? 0)) ? { G: coins.G, S: coins.S, K: coins.K } : ZERO();
  /** @type {any} */ let input = { type: 'action', seat, kind, coins: kind === 'fold' || kind === 'check' ? ZERO() : hint };
  if (kind === 'raise') {
    if (live <= 0) return w.fail(ERR.BAD_ACTION, 'Throw coins onto your mat to raise.');
    if (live >= stack) input = { ...input, kind: 'allIn' };
    else if (live === lg.toCall && lg.canCall) input = { ...input, kind: 'call' };
    else if (live < lg.toCall) return w.fail(ERR.BAD_ACTION, `That is ${live} Knuts: ${lg.toCall} are needed to call.`);
    else {
      const to = hp.bet + live;
      if (lg.canRaise === false) return w.fail(ERR.BAD_ACTION, 'You cannot raise now: call or fold.');
      if (to < lg.minRaiseTo) return w.fail(ERR.BAD_ACTION, `The smallest raise is ${lg.minRaiseTo - hp.bet} Knuts: throw ${lg.minRaiseTo - hp.bet - live} more, or take some back to call.`);
      input = { ...input, to };
    }
  } else if (kind === 'call' && !lg.canCall) input = { ...input, kind: lg.canCheck ? 'check' : 'call' };
  playInput(w, input);
  if (w.reject) return;
  if (w.s.seats[seat].stagedLive) w.put(seat, { stagedLive: 0 });
  w.ev('stage', { seat, amount: 0 });
  advance(w);
}

// ── host settings (WP-01 items 21, 26) ─────────────────────────────────────────────────────
/** @param {string|null} id */
const chartKnuts = id => ANTES.find(a => a.id === id)?.knuts ?? ANTES.find(a => a.id === DEFAULT_ANTE)?.knuts ?? 29;
/** The ante in Knuts (older saved states have only the chart id). @param {FlowState} s */
export const anteKnutsOf = s => s.settings.anteKnuts || chartKnuts(s.settings.ante);
/** @param {FlowState} s */
const handTimerMs = s => (s.settings.handTimerS ?? Math.round(TIMING.countdownMs / 1000)) * 1000;
/** WP-04 C1: the latest end of an open tour among the seats still to join (0 = nobody is touring). @param {FlowState} s @param {number} now */
const tourHoldUntil = (s, now) => Math.max(0, ...eligibleNotReady(s).map(p => /** @type {any} */ (p).tourUntil ?? 0).filter(t => t > now));
/** @param {FlowState} s */
const eligibleNotReady = s => live(s).filter(p => p.anted && p.picked && !p.sittingOut && value(p.towers) > 0 && !p.ready);
/**
 * (Re)start the hand countdown: the host's hand timer, but while a human still to join has their tour open
 * it runs to the end of that tour (cap ROUND2.tourCapMs) and the full timer starts when the tour ends.
 * @param {any} w
 */
function rearmCountdown(w) {
  const s = w.s;
  if (s.state !== 'countdown' || s.preDraw) return;
  const hold = tourHoldUntil(s, w.now);
  const ms = hold > 0 ? Math.min(60_000, Math.max(1000, hold - w.now)) : handTimerMs(s);
  s.countdown = { endsAt: w.now + ms, ms };
  w.timer('countdown', s.countdown.endsAt);
  w.ev('countdown', { endsAt: s.countdown.endsAt, ms });
}

/**
 * Outside a hand the settings apply at once; during one they wait for its end (finishHand).
 * @param {any} w @param {{ante?: number, handTimerS?: number, mat?: string, background?: string}} g
 */
function hostSettings(w, g) {
  const s = w.s;
  if (s.state === 'hand') {
    s.pending = { ...(s.pending ?? {}), ...g };
    return w.ev('settings', settingsEv(s));
  }
  applySettings(w, g);
}
/** @param {FlowState} s */
const settingsEv = s => ({ anteKnuts: anteKnutsOf(s), ante: s.settings.ante, handTimerS: handTimerMs(s) / 1000, pending: s.pending ?? null });

/** @param {any} w @param {{ante?: number, handTimerS?: number, mat?: string, background?: string}} g */
function applySettings(w, g) {
  const s = w.s;
  const t = { ...s.settings };
  if (g.ante !== undefined) { t.anteKnuts = g.ante; t.ante = ANTES.find(a => a.knuts === g.ante)?.id ?? null; }
  if (g.handTimerS !== undefined) t.handTimerS = g.handTimerS;
  s.settings = t;
  if (g.mat !== undefined || g.background !== undefined) {
    const f = { ...(s.forced ?? {}) };
    if (g.mat !== undefined) f.mat = g.mat;
    if (g.background !== undefined) f.background = g.background;
    s.forced = f;
    if (s.locked) { s.locked = { ...s.locked, ...f }; w.ev('votesLocked', s.locked); } else w.ev('votes', leaders(s));
  }
  s.pending = null;
  w.ev('settings', settingsEv(s));
}

/** @param {any} w @param {number} seat @param {any} msg */
function onAnteUp(w, seat, msg) {
  const s = w.s, me = s.seats[seat], st = s.state;
  if (st === 'lobby') return w.fail(ERR.WRONG_STATE, 'The host has not opened the table.');
  if (st === 'hand' || st === 'end') return w.fail(ERR.WRONG_STATE, 'Wait for the hand to end.');
  if (me.anted) return w.fail(ERR.WRONG_STATE, 'You have already anted up.');
  // round 3 item 88: joining records your votes; the buy-in (your coins) lands when your five picks do (buyInAtPicks)
  w.put(seat, { anted: true, vote: { mat: msg.mat, background: msg.background, mode: msg.mode } });
  w.ev('votes', leaders(s));
  reviewAnteHold(w);
  if (st === 'anteUp') anteUpProgress(w);
}

// ── WP-01 18: the ante-up and the stat sheet never wait forever ────────────────────────────
/** Everyone in → on at once; otherwise the first ante starts a countdown (see onTimer 'anteUp'). @param {any} w */
function anteUpProgress(w) {
  const s = w.s;
  if (s.state !== 'anteUp') return;
  if (s.between) { // round 3 item 89: the step ends early once everyone who can ante has pressed Ante up (or chosen out), and two are in
    const can = live(s).filter(p => p.connected && p.picked && value(p.towers) > 0 && !(p.sittingOut && !p.anteIn));
    const ins = can.filter(p => p.anteIn);
    // fix wave 3 item 3: a joiner still on the join paper or picking counts as undecided (capped): no early end
    if (ins.length >= 2 && can.every(p => p.anteIn) && !joinHolders(s, w.now).length) endAnteStep(w);
    return;
  }
  const anted = live(s).filter(p => p.anted);
  const decided = live(s).filter(p => p.anted || p.choice === 'spectate' || p.choice === 'fold');
  if (anted.length >= (live(s).length > 1 ? 2 : 1) && decided.length === live(s).length) return toSheet(w);
  if (anted.length && !('anteUp' in s.timers)) startPhaseCountdown(w, 'anteUp', ROUND1.anteUpMs);
}
/**
 * Round 3 item 89 (the owner, Addendum 2): before EVERY hand, the first one too, an ante step. Everyone who has picked
 * and has coins gets an "Ante up" button on their mat (the host a dialogue showing the ante). Pressing it = in for the
 * next hand. Whoever has not pressed when the step ends sits that hand out. A seat sitting out (the slider) is not asked.
 * @param {any} w @param {boolean} [afterHand] the result of the last hand is still on the table: the client holds the bar a moment
 */
function beginAnteStep(w, afterHand = false) {
  const s = w.s;
  s.state = 'anteUp'; s.between = true; s.stepDone = []; s.preDraw = false;
  for (const p of occupied(s)) if (p.anteIn || p.ready) w.put(p.seat, { anteIn: false, ready: false });
  const base = s.settings.handTimerS !== undefined ? Math.max(handTimerMs(s), 10_000) : ROUND3.anteStepMs;
  s.stepAt = w.now;
  armAnteStep(w, base + (afterHand ? ROUND2.anteStepLeadMs : 0));
}

// ── fix wave 3 items 2–3: the ante step's clock holds while a human's tour is open, and for a late joiner ───────
/** @param {any} p */ const isBot = p => typeof p.tokenHash === 'string' && p.tokenHash.startsWith('bot:');
/** humans with their tour open who have not anted in this step (each tour is capped at ROUND2.tourCapMs) @param {FlowState} s @param {number} now */
const tourHolders = (s, now) => live(s).filter(p => p.connected && !p.anteIn && !isBot(p) && (/** @type {any} */ (p).tourUntil ?? 0) > now);
/** when a joiner stops holding: one step per joiner, ROUND3.joinHoldMs from their arrival or the step's start @param {FlowState} s @param {any} p */
const joinUntil = (s, p) => (p.joinWaited ? 0 : Math.max(p.joinAt ?? 0, /** @type {any} */ (s).stepAt ?? 0) + ROUND3.joinHoldMs);
/**
 * Late joiners still joining: seated humans whose join paper is up (not anted) or who are loading a save / picking
 * (not picked). They count as undecided: the step neither ends early nor times out on them, at most ROUND3.joinHoldMs.
 * @param {FlowState} s @param {number} now
 */
const joinHolders = (s, now) => live(s).filter(p => p.connected && !isBot(p) && !p.sittingOut && (!p.anted || !p.picked) && joinUntil(s, p) > now);
/** what holds the ante step's clock now, and until when @param {FlowState} s @param {number} now */
function anteHold(s, now) {
  const t = tourHolders(s, now), j = joinHolders(s, now);
  const tu = Math.max(0, ...t.map(p => /** @type {any} */ (p).tourUntil ?? 0)), ju = Math.max(0, ...j.map(p => joinUntil(s, p)));
  const until = Math.max(tu, ju);
  return { until, kind: /** @type {'tour'|'join'} */ (tu >= ju ? 'tour' : 'join'), who: [...t, ...j].map(p => p.seat).filter((x, i, a) => a.indexOf(x) === i).sort((a, b) => a - b) };
}
/** start the step's clock for `ms`, or hold it (the step's own time resumes when the hold ends) @param {any} w @param {number} ms */
function armAnteStep(w, ms) {
  const s = w.s, h = anteHold(s, w.now);
  if (h.until > w.now) return holdAnteStep(w, h, ms);
  startPhaseCountdown(w, 'anteUp', ms);
}
/** @param {any} w @param {{until: number, kind: 'tour'|'join', who: number[]}} h @param {number} resumeMs */
function holdAnteStep(w, h, resumeMs) {
  const s = w.s;
  s.countdown = { endsAt: h.until, ms: h.until - w.now, hold: h.kind, who: h.who, resumeMs: Math.round(resumeMs) };
  w.timer('anteUp', h.until);
  w.ev('countdown', { endsAt: h.until, ms: h.until - w.now, phase: 'anteUp', hold: h.kind, who: h.who });
}
/** something changed (a tour opened or closed, a joiner joined, picked or left): hold, re-hold or resume the step's clock @param {any} w */
function reviewAnteHold(w) {
  const s = w.s;
  if (!(s.state === 'anteUp' && s.between) || !s.countdown || !('anteUp' in s.timers)) return;
  const h = anteHold(s, w.now), c = s.countdown;
  if (c.hold) {
    if (h.until > w.now) { if (h.until !== c.endsAt || h.kind !== c.hold || String(h.who) !== String(c.who)) holdAnteStep(w, h, c.resumeMs ?? ROUND3.anteStepMs); return; }
    startPhaseCountdown(w, 'anteUp', Math.max(c.resumeMs ?? ROUND3.anteStepMs, ROUND3.resumeMinMs));
    return anteUpProgress(w);
  }
  if (h.until > w.now) holdAnteStep(w, h, Math.max(0, c.endsAt - w.now));
}
/** The step's time is up, or everyone is in: the antes fly at once, a short countdown, then the draw. @param {any} w */
function endAnteStep(w) {
  const s = w.s;
  const ins = live(s).filter(p => p.anteIn && p.picked && value(p.towers) > 0);
  if (ins.length < 2) { // nobody to play against yet: the step keeps going (the button stays)
    armAnteStep(w, ROUND3.anteStepMs);
    return;
  }
  stopPhaseCountdown(w, 'anteUp');
  s.between = false; s.stepDone = [];
  // fix wave 3 item 3: a joiner holds one step only; one who is still joining now waits for the next step without holding it
  for (const p of live(s)) if ((!p.anted || !p.picked) && !p.joinWaited) w.put(p.seat, { joinWaited: true });
  for (const p of live(s)) {
    if (p.anteIn) { if (p.sittingOut && !p.abandoned) w.put(p.seat, { sittingOut: false }); if (!p.ready) w.put(p.seat, { ready: true }); }
    else if (p.ready) w.put(p.seat, { ready: false });
  }
  const seats = ins.map(p => p.seat).sort((a, b) => a - b);
  s.doors = seats;
  w.ev('antesFly', { seats, amount: anteKnutsOf(s) });
  s.state = 'countdown'; s.preDraw = true;
  // WP-08 item 108: once everybody is in, exactly ROUND4.allInCountdownMs (5 s) to the draw
  s.countdown = { endsAt: w.now + ROUND4.allInCountdownMs, ms: ROUND4.allInCountdownMs };
  w.timer('countdown', s.countdown.endsAt);
  w.ev('countdown', { endsAt: s.countdown.endsAt, ms: ROUND4.allInCountdownMs, phase: 'countdown' });
}
/** @param {any} w */
function toSheet(w) {
  const s = w.s;
  stopPhaseCountdown(w, 'anteUp');
  s.state = 'sheet';
  s.doors = occupied(s).filter(p => p.anted && p.choice !== 'spectate' && p.choice !== 'fold').map(p => p.seat); // WP-02 81–82: the doors are set here, at ante-up
  sheetProgress(w);
}
/** Everyone who anted has picked → waiting; two have → the others get a countdown. @param {any} w */
function sheetProgress(w) {
  const s = w.s;
  if (s.state !== 'sheet') return;
  const anted = live(s).filter(p => p.anted), picked = anted.filter(p => p.picked);
  if (anted.length && picked.length === anted.length) return toAnteStep(w);
  if (picked.length >= 2 && !('sheet' in s.timers)) startPhaseCountdown(w, 'sheet', ROUND1.sheetMs);
}
/** Round 3: picking is done: the ante step before the first hand. @param {any} w */
function toAnteStep(w) {
  stopPhaseCountdown(w, 'sheet');
  // WP-08 item 106: the picks lock: every seat's picks go into the chalice (the client flies them in); this pile is the round
  const seats = live(w.s).filter(p => p.picked).map(p => ({ seat: p.seat, n: p.picks.length }));
  w.ev('pileIn', { seats, total: pileTotal(w.s) });
  beginAnteStep(w);
}
/** @param {any} w @param {string} name @param {number} ms */
function startPhaseCountdown(w, name, ms) {
  const s = w.s;
  s.countdown = { endsAt: w.now + ms, ms };
  w.timer(name, s.countdown.endsAt);
  w.ev('countdown', { endsAt: s.countdown.endsAt, ms, phase: name });
}
/** @param {any} w @param {string} name */
function stopPhaseCountdown(w, name) {
  if (!(name in w.s.timers)) return;
  w.cancel(name);
  w.s.countdown = null;
  w.ev('countdownCancel', { phase: name });
}

/** @param {any} w @param {number} seat @param {any} msg */
function onStats(w, seat, msg) {
  const s = w.s, me = s.seats[seat], st = s.state;
  if (!me.anted) return w.fail(ERR.WRONG_STATE, 'Ante up first.');
  if (st === 'lobby' || (st === 'anteUp' && !s.between) || st === 'end') return w.fail(ERR.WRONG_STATE, 'Not yet.');
  if (msg.adapter !== s.settings.game) return w.fail(ERR.WRONG_GAME, `This table plays ${s.settings.game}.`);
  if (me.picked) return w.fail(ERR.WRONG_STATE, 'Your picks are already in.');
  w.put(seat, { adapter: msg.adapter, stats: msg.stats });
  w.priv(seat, 'you', { adapter: msg.adapter, stats: msg.stats, picks: [] });
  w.ev('statsLoaded', { seat, count: msg.stats.length });
}

/** @param {any} w @param {number} seat @param {any} msg */
function onPicks(w, seat, msg) {
  const s = w.s, me = s.seats[seat], st = s.state;
  if (!me.anted || !me.stats.length) return w.fail(ERR.WRONG_STATE, 'Load your stats first.');
  if (st === 'lobby' || (st === 'anteUp' && !s.between) || st === 'end') return w.fail(ERR.WRONG_STATE, 'Not yet.');
  if (msg.ids.length !== s.settings.picks) return w.fail(ERR.BAD_PICKS, `Pick exactly ${s.settings.picks}.`);
  const have = new Set(me.stats.map((/** @type {any} */ x) => x.id));
  if (!msg.ids.every((/** @type {string} */ id) => have.has(id))) return w.fail(ERR.BAD_PICKS, 'You picked a stat you do not have.');
  if (me.picked) {
    // WP-01 12: picks carry over from hand to hand; sending new ones replaces them (the pile follows)
    if (me.picks.length === msg.ids.length && me.picks.every((/** @type {string} */ id, /** @type {number} */ i) => id === msg.ids[i])) return;
    s.pile = replacePicks(s.pile, seat, msg.ids, me.stats);
  } else s.pile = w.engine.pile.addPicks(s.pile, seat, msg.ids, me.stats);
  w.put(seat, { picked: true, picks: [...msg.ids] });
  w.priv(seat, 'you', { adapter: me.adapter, stats: me.stats, picks: [...msg.ids] });
  w.ev('picked', { seat });
  if (st !== 'sheet' && st !== 'anteUp' || (st === 'anteUp' && s.between)) w.ev('pileIn', { seats: [{ seat, n: msg.ids.length }], total: pileTotal(w.s) }); // a late joiner's picks join the round's pile
  buyInAtPicks(w, seat);
  if (st === 'sheet') sheetProgress(w);
  reviewAnteHold(w); // fix wave 3 item 3: a joiner's picks are in: the step's clock runs again (they still press Ante up)
}

/**
 * Books a buy-in (or rebuy) in the ledger that is live now. While a hand is on, that is the hand's own ledger
 * (`s.hand.ledger`, written back to `s.ledger` when the hand ends); booking only `s.ledger` then was lost and failed the
 * money check, so a late joiner who picked mid-hand paused the table (WP-05 pass 2). Both are kept in step.
 * @param {any} w @param {number} seat @param {number} knuts @param {'buyIn'|'rebuy'} why
 */
function bookBuyIn(w, seat, knuts, why) {
  const s = w.s;
  // a new hand object, never an edit in place: the server saves only what changed identity
  if (s.hand?.ledger) { s.hand = { ...s.hand, ledger: w.engine.ledger.buyIn(s.hand.ledger, seat, knuts, why, s.handNo) }; s.ledger = s.hand.ledger; }
  else s.ledger = w.engine.ledger.buyIn(s.ledger, seat, knuts, why, s.handNo);
}

/** Round 3 item 88: your coins appear on the table as soon as your five are in, from the host's buy-in. @param {any} w @param {number} seat */
function buyInAtPicks(w, seat) {
  const s = w.s, me = s.seats[seat];
  if (me.bought > 0) return;
  const row = BUY_INS.find(b => b.id === s.settings.buyIn) ?? BUY_INS[0];
  bookBuyIn(w, seat, row.knuts, 'buyIn');
  w.put(seat, { towers: { ...row.coins }, bought: row.knuts });
  w.ev('antedUp', { seat, coins: { ...row.coins } });
}

/**
 * A seat's picks change: ids only this seat had go back out of the pile (unless already drawn), new
 * ones go in. Works on the plain pile shape both engines share. @param {any} pile @param {number} seat
 * @param {string[]} ids @param {Array<{id: string, value: number}>} stats
 */
export function replacePicks(pile, seat, ids, stats) {
  const old = pile.picks[seat] ?? [];
  const others = new Set(Object.entries(pile.picks).filter(([k]) => +k !== seat).flatMap(([, v]) => /** @type {string[]} */ (v)));
  const gone = new Set(pile.gone);
  const drop = new Set(old.filter((/** @type {string} */ id) => !ids.includes(id) && !others.has(id)));
  const pool = pile.pool.filter((/** @type {string} */ id) => !drop.has(id));
  for (const id of ids) if (!pool.includes(id) && !gone.has(id)) pool.push(id);
  const values = { ...(pile.values[seat] ?? {}) };
  for (const x of stats) values[x.id] = x.value;
  return { ...pile, pool, picks: { ...pile.picks, [seat]: [...ids] }, values: { ...pile.values, [seat]: values } };
}

// ── votes, ready, countdown ────────────────────────────────────────────────────────────────
/** @param {FlowState} s @param {readonly string[]} opts @param {'mat'|'background'|'mode'} key */
function tally(s, opts, key) {
  return Object.fromEntries(opts.map(o => [o, occupied(s).filter(p => p.vote?.[key] === o).length]));
}
/** The leading option of each vote, ties broken by the host's vote, then the chart order. @param {FlowState} s */
function leaders(s) {
  /** @type {any} */ const out = {};
  for (const [key, opts] of /** @type {const} */ ([['mat', MATS], ['background', BACKGROUNDS], ['mode', MODES]])) {
    const t = tally(s, opts, key), top = Math.max(...Object.values(t));
    const tied = opts.filter(o => t[o] === top);
    const hostVote = s.host !== null ? s.seats[s.host]?.vote?.[key] : null;
    out[key] = tied.length > 1 && hostVote && tied.includes(hostVote) ? hostVote : tied[0];
  }
  if (s.forced?.mat) out.mat = s.forced.mat; // the host's game settings win over the votes (WP-01 26)
  if (s.forced?.background) out.background = s.forced.background;
  return out;
}
/** @param {FlowState} s */
const eligible = s => live(s).filter(p => p.anted && p.picked && !p.sittingOut && value(p.towers) > 0);
/** @param {FlowState} s */
const readySeats = s => eligible(s).filter(p => p.ready).map(p => p.seat);
/** @param {FlowState} s */
const everyoneReady = s => { const e = eligible(s); return e.length >= 2 && e.every(p => p.ready); };

/** @param {any} w */
function cancelCountdownIfEmpty(w) {
  const s = w.s;
  if (s.state === 'countdown' && s.preDraw) { if (readySeats(s).length < 2) beginAnteStep(w); return; }
  if (s.state === 'countdown' && !eligible(s).some(p => p.ready)) {
    s.state = 'waiting'; s.countdown = null; w.cancel('countdown'); w.ev('countdownCancel', {});
  }
}

// ── cash out ───────────────────────────────────────────────────────────────────────────────
/** @param {FlowState} s @param {number} now */
export function cashOutTally(s, now) {
  const all = occupied(s);
  const yes = all.filter(p => p.cashOut || p.abandoned || (!p.connected && p.goneAt !== null && now - p.goneAt >= GONE_YES_MS)).length;
  return { yes, needed: all.length };
}
/** After 5 minutes, the host can force it. @param {FlowState} s @param {number} now */
const forceable = (s, now) => occupied(s).some(p => !p.connected && p.goneAt !== null && now - p.goneAt >= FORCE_MS);

/** @param {any} w */
function maybeEndByCashOut(w) {
  const s = w.s;
  if (!['waiting', 'countdown', 'tally'].includes(s.state) && !(s.state === 'hand') && !(s.state === 'anteUp' && s.between)) return;
  const t = cashOutTally(s, w.now);
  const all = t.needed > 0 && t.yes === t.needed;
  if (!all && !s.cashOutPending) return;
  if (s.state === 'hand') { s.cashOutPending = true; return; } // after the payout
  if (s.state === 'tally') { // the tally timer ends it, after the payout has played on the table (WP-01 item 17)
    s.cashOutPending = true;
    const at = (s.tallyFrom ?? w.now) + (s.endingMs ?? 0) + TIMING.tallyMs + ROUND1.finalHoldMs;
    if ((s.timers.tally ?? 0) < at) w.timer('tally', at);
    return;
  }
  endGame(w, 'cashOut');
}

// ── the hand ───────────────────────────────────────────────────────────────────────────────
/** @param {any} w @param {number[]} dealtSeats */
function startHand(w, dealtSeats) {
  const s = w.s, eng = w.engine;
  w.cancel('countdown');
  s.countdown = null;
  if (eng.pile.remaining(s.pile) === 0) return endGame(w, 'pile');
  if (!s.locked) {
    s.locked = leaders(s);
    w.ev('votesLocked', s.locked);
  }
  const players = occupied(s).filter(p => p.anted).map(p => ({
    seat: p.seat, towers: p.towers, sittingOut: p.sittingOut || p.abandoned || !dealtSeats.includes(p.seat), connected: p.connected, joinedHand: p.joinedHand,
  }));
  const hand = s.handNo + 1;
  const dealt = eng.poker.dealtIn(players, hand);
  if (dealt.length < 2) { // not enough to play: sparks pulled out, the ante step again
    for (const p of occupied(s)) if (p.ready) w.put(p.seat, { ready: false });
    w.ev('countdownCancel', {});
    return beginAnteStep(w);
  }
  s.preDraw = false;
  const seatsLeft = occupied(s).filter(p => p.anted && !p.abandoned).map(p => p.seat);
  const button = s.button === null
    ? occupied(s).filter(p => dealt.includes(p.seat)).sort((a, b) => b.joinSeq - a.joinSeq)[0].seat
    : eng.poker.nextSeat(seatsLeft, s.button);
  const ante = anteKnutsOf(s);
  s.handNo = hand; s.button = button; s.revealed = []; s.drawn = null;
  s.hand = eng.poker.newHand({ hand, button, ante, players, ledger: s.ledger });
  s.state = 'hand';
  s.doors = [...s.hand.dealtIn].sort((a, b) => a - b); // WP-02 81–82: the door layout changes only at ante-up
  // round 3 item 90: the draw comes before betting: the stat is revealed and carved, and nobody may bet for ROUND3.drawShowMs
  s.betAt = w.now + ROUND3.drawShowMs;
  w.timer('betOpen', s.betAt);
  w.ev('handStart', { hand, button, dealtIn: s.hand.dealtIn });
  advance(w);
}
/** Round 3 item 90: true while the drawn stat is being shown (betting has not opened). @param {FlowState} s @param {number} now */
const drawHeld = (s, now) => s.state === 'hand' && /** @type {any} */ (s).betAt > now;

/** @param {any} w @param {any} input  one engine step; events forwarded, seats synced */
function playInput(w, input) {
  const s = w.s, before = s.hand;
  const r = w.engine.poker.step(before, input);
  s.hand = r.state;
  let turned = false;
  const held = drawHeld(s, w.now);
  for (const e of r.events) {
    if (e.e === 'turn' && held) continue; // round 3: the first turn is announced when betting opens
    if (e.e === 'turn') turned = true;
    if (e.e === 'draw') w.ev('draw', { stat: s.drawn ?? e.d.stat, remaining: w.engine.pile.remaining(s.pile), total: pileTotal(s) });
    else if (e.e === 'void') { s.drawn = null; w.ev('void', e.d); }
    else if (e.e === 'reveal') { s.revealed = [...s.revealed, { seat: e.d.seat, value: e.d.value }]; w.ev('reveal', e.d); }
    else w.ev(e.e, e.d);
  }
  for (const k of Object.keys(s.hand.players)) {
    const hp = s.hand.players[k], p = s.seats[+k];
    if (p && (p.towers !== hp.towers || p.staged !== hp.staged)) w.put(+k, { towers: hp.towers, staged: hp.staged });
  }
  if (s.hand.turn !== before.turn) {
    s.turnAt = w.now;
    if (s.hand.turn !== null && !turned && !held) {
      const lg = w.engine.poker.legal(s.hand, s.hand.turn);
      w.ev('turn', { seat: s.hand.turn, toCall: lg.toCall, minRaise: Math.max(1, lg.minRaiseTo - s.hand.highBet) });
    }
  }
}

/** Run every automatic step: ante, draw (with voids), showdown, payout, the end of the hand. @param {any} w */
function advance(w) {
  const s = w.s, eng = w.engine;
  for (let guard = 0; guard < 200; guard++) {
    const h = s.hand;
    if (!h) return;
    switch (h.step) {
      case 'ante': playInput(w, { type: 'ante' }); break;
      case 'draw': {
        const d = eng.pile.draw(s.pile, w.ctx.random);
        if (d.id === null) { // nothing left to draw: antes go back
          const r = eng.poker.abortHand(h); s.hand = r.state; for (const e of r.events) w.ev(e.e, e.d);
          for (const k of Object.keys(s.hand.players)) w.put(+k, { towers: s.hand.players[k].towers, staged: s.hand.players[k].staged });
          break;
        }
        s.pile = d.state;
        const meta = statMeta(s, d.id);
        // WP-08 item 107: every in-hand seat's value for the drawn stat, from everything it sent with its save (missing = 0)
        const values = Object.fromEntries(h.dealtIn.map((/** @type {number} */ k) => [k, drawValue(s, eng, k, d.id)]));
        s.drawn = meta;
        playInput(w, { type: 'draw', stat: meta, values });
        break;
      }
      case 'bet': return;
      case 'showdown': playInput(w, { type: 'showdown' }); announceWinner(w); break;
      case 'payout': if (!s.wonAt || s.wonAt !== s.handNo) announceWinner(w); playInput(w, { type: 'payout' }); break;
      case 'done': return finishHand(w);
      default: throw new Error(`unknown hand step ${h.step}`);
    }
  }
  throw new Error('hand did not settle');
}

/**
 * WP-08 contract: after the reveals, who has the highest number (`winner {winners, value}`). Only seats still in count;
 * equal values share. A hand won because everyone else folded names the winner with `value: null` (folded values stay hidden).
 * @param {any} w
 */
function announceWinner(w) {
  const s = w.s, h = s.hand;
  if (!h || s.wonAt === s.handNo) return;
  s.wonAt = s.handNo;
  const inn = h.dealtIn.filter((/** @type {number} */ k) => !h.players[k]?.folded);
  if (inn.length <= 1) return w.ev('winner', { winners: inn, value: null, byFold: true });
  const best = Math.max(...inn.map((/** @type {number} */ k) => h.values?.[k] ?? 0));
  w.ev('winner', { winners: inn.filter((/** @type {number} */ k) => (h.values?.[k] ?? 0) === best).sort((a, b) => a - b), value: best });
}
/** how many stats went into this round's pile (drawn + still in) @param {FlowState} s */
export const pileTotal = s => (s.pile.pool?.length ?? 0) + (s.pile.gone?.length ?? 0);
/**
 * WP-08 item 107: a seat's value for the drawn stat. A DEV bot (token `bot:`) carries made-up stats with its own ids, so on
 * a person's stat it would always hold 0: it gets a steady stand-in near the people's values instead (same seat + stat =
 * same number), so a test game against bots is a real contest. People's values are only ever what their save said.
 * @param {FlowState} s @param {any} eng @param {number} seat @param {string} id
 */
function drawValue(s, eng, seat, id) {
  const v = eng.pile.valueFor(s.pile, seat, id);
  const p = s.seats[seat];
  if (v || !p || !isBot(p) || s.pile.values?.[seat]?.[id] !== undefined) return v;
  const people = Object.entries(s.pile.values ?? {}).filter(([k]) => s.seats[+k] && !isBot(s.seats[+k])).map(([, vals]) => /** @type {any} */ (vals)[id] ?? 0);
  const top = Math.max(0, ...people);
  if (top <= 0) return 0;
  let hsh = 2166136261; for (const ch of `${seat}|${id}`) { hsh ^= ch.charCodeAt(0); hsh = Math.imul(hsh, 16777619); }
  const r = ((hsh >>> 0) % 1000) / 1000; // 0..1
  return Math.max(0, Math.round(top * (0.55 + r * 0.9)));
}

/** @param {FlowState} s @param {string} id */
function statMeta(s, id) {
  for (const p of occupied(s)) { const x = p.stats.find((/** @type {any} */ y) => y.id === id); if (x) return { id: x.id, name: x.label || x.id, group: x.group, label: x.label, unit: x.unit }; }
  return { id, name: id, group: 'stat', label: id, unit: '' };
}

/** @param {any} w */
function finishHand(w) {
  const s = w.s;
  s.ledger = s.hand.ledger ?? s.ledger;
  const nPots = Math.max(1, s.hand?.pots?.length ?? 1);
  // round 3 item 96: the client's show: what is left of the draw, lightning to each seat still in, the churn, the reveal, then the coins fly to the winner
  const drawLeft = Math.max(0, (/** @type {any} */ (s).betAt ?? 0) - w.now);
  const shown = s.revealed.length;
  s.showMs = drawLeft + (shown ? ROUND3.showdownBaseMs + shown * ROUND3.showdownPerSeatMs + ROUND3.revealMs : 600);
  s.endingMs = s.showMs + nPots * ROUND3.magnetMs;
  s.betAt = 0;
  for (const p of occupied(s)) if (p.stagedLive || p.anteIn) w.put(p.seat, { stagedLive: 0, anteIn: false });
  s.hand = null; s.state = 'tally'; s.turnAt = 0;
  for (const p of occupied(s)) if (p.ready) w.put(p.seat, { ready: false });
  // WP-01 83: Ante up and Fold last one hand; Spectate stays until changed
  for (const p of occupied(s)) {
    if (p.choice === 'fold') w.put(p.seat, { choice: null, sittingOut: !!p.abandoned });
    else if (p.choice === 'ante') w.put(p.seat, { choice: null });
  }
  if (s.pending) applySettings(w, s.pending);
  w.ev('tally', { remaining: w.engine.pile.remaining(s.pile) });
  const seatsLeft = occupied(s).filter(p => p.anted && !p.abandoned).map(p => p.seat);
  if (s.button !== null && seatsLeft.length) w.ev('button', { seat: w.engine.poker.nextSeat(seatsLeft, s.button) });
  // WP-01 item 17: if this was the last hand, let the payout play out on the table before the end screen
  const t = cashOutTally(s, w.now);
  const last = w.engine.pile.remaining(s.pile) === 0 || s.cashOutPending || (t.needed > 0 && t.yes === t.needed);
  s.tallyFrom = w.now;
  w.timer('phase', w.now + s.showMs); // a fresh snapshot when the showdown turns into the payout
  w.timer('tally', w.now + s.endingMs + TIMING.tallyMs + (last ? ROUND1.finalHoldMs : 0));
}

/** WP-03 I-5 is gone in round 3 (item 92): a turn has no deadline. Kept for older callers: the host's hand timer. @param {FlowState} s */
export const turnLimitMs = s => Math.max(handTimerMs(s), ROUND2.turnMinMs);

/**
 * Round 3 item 92: no turn timer. Only a seat whose socket has been gone ROUND3.goneFoldMs is folded, on its turn,
 * so a dropped player cannot stall the table.
 * @param {any} w
 */
function syncAutoAct(w) {
  const s = w.s;
  const want = s.state === 'hand' && s.hand?.step === 'bet' && s.hand.turn !== null && !drawHeld(s, w.now) ? s.hand.turn : null;
  const p = want === null ? null : s.seats[want];
  const gone = p && !p.connected;
  for (const name of Object.keys(s.timers)) if (name.startsWith('auto:') && !(gone && name === `auto:${want}`)) w.cancel(name);
  if (gone) {
    const at = Math.max(s.turnAt || w.now, (p.goneAt ?? w.now) + ROUND3.goneFoldMs);
    if (s.timers[`auto:${want}`] !== at) w.timer(`auto:${want}`, at);
  }
}

// ── the end ────────────────────────────────────────────────────────────────────────────────
/** @param {any} w @param {'pile'|'cashOut'|'idle'} why */
function endGame(w, why) {
  const s = w.s;
  s.state = 'end'; s.hand = null; s.countdown = null; s.cashOutPending = false; s.between = false; s.stepDone = []; s.autoReady = false;
  for (const name of Object.keys(s.timers)) if (name !== 'idle') w.cancel(name);
  w.ev('end', { why });
  w.timer('replay', w.now + (why === 'idle' ? 0 : TIMING.replayMs));
  w.timer('delete', w.now + TIMING.deleteAfterMs);
}

/**
 * The settle-up (shared/settle.js, lane A1) once it is real; until then a plain version of the same
 * result so the end screen has something true to show.
 * @param {FlowState} s @param {any} [engine]
 */
export function computeSettle(s, engine) {
  void engine;
  const players = occupied(s).filter(p => p.bought > 0).map(p => ({ seat: p.seat, name: p.name, bought: p.bought, final: value(p.towers) + value(p.staged) }));
  const host = s.host ?? (players[0]?.seat ?? 0);
  if (!settleMod.STAND_IN) {
    try { return JSON.parse(JSON.stringify(settleMod.settle({ players, host, ledger: s.ledger }))); } catch { /* fall through to the plain version */ }
  }
  const res = players.map(p => ({ seat: p.seat, knuts: p.final - p.bought, exact: (p.final - p.bought) * 2500 / KNUTS.G }));
  const cents = res.map(r => Math.floor(r.exact));
  let short = -cents.reduce((a, b) => a + b, 0);
  [...res.keys()].sort((a, b) => (res[b].exact - Math.floor(res[b].exact)) - (res[a].exact - Math.floor(res[a].exact)) || a - b).forEach(i => { if (short > 0) { cents[i]++; short--; } });
  const results = res.map((r, i) => ({ seat: r.seat, knuts: r.knuts, cents: cents[i] }));
  const pay = [];
  const debt = results.filter(r => r.cents < 0).map(r => ({ ...r, cents: -r.cents })).sort((a, b) => b.cents - a.cents);
  const cred = results.filter(r => r.cents > 0).map(r => ({ ...r })).sort((a, b) => b.cents - a.cents);
  while (debt.length && cred.length) {
    const n = Math.min(debt[0].cents, cred[0].cents);
    pay.push({ from: debt[0].seat, to: cred[0].seat, cents: n });
    debt[0].cents -= n; cred[0].cents -= n;
    if (!debt[0].cents) debt.shift();
    if (!cred[0].cents) cred.shift();
  }
  return { results, fewest: pay, playerToPlayer: pay, throughHost: [], host, standIn: true };
}

// ── timers ─────────────────────────────────────────────────────────────────────────────────
/** @param {FlowState} state @param {number} now  names due at `now`, earliest first */
export function dueTimers(state, now) {
  return Object.entries(state.timers).filter(([, at]) => at <= now).sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1)).map(([name]) => name);
}
/** @param {FlowState} state @returns {number|null} the earliest deadline */
export function nextTimer(state) {
  const at = Object.values(state.timers);
  return at.length ? Math.min(...at) : null;
}

/** @param {any} w @param {string} name */
function onTimer(w, name) {
  const s = w.s;
  if (!(name in s.timers)) return; // already cancelled
  w.cancel(name);
  const [kind, arg] = name.split(':');
  switch (kind) {
    case 'countdown': {
      if (s.state !== 'countdown') return;
      if (s.preDraw) return startHand(w, readySeats(s)); // round 3: the antes have flown; the draw
      const ready = readySeats(s);
      if (tourHoldUntil(s, w.now) > 0) return rearmCountdown(w); // a human's tour is still open (capped): wait for it
      if (ready.length >= 2) return startHand(w, ready);
      return rearmCountdown(w); // not enough yet: keep counting
    }
    case 'anteUp': {
      if (s.state !== 'anteUp') return;
      if (s.between) {
        // fix wave 3 items 2–3: a hold (a human's tour, a joiner) has ended or reached its cap: the step's own time resumes
        const c = s.countdown, h = anteHold(s, w.now);
        if (h.until > w.now) return holdAnteStep(w, h, c?.hold ? (c.resumeMs ?? ROUND3.anteStepMs) : ROUND3.resumeMinMs);
        if (c?.hold) { startPhaseCountdown(w, 'anteUp', Math.max(c.resumeMs ?? ROUND3.anteStepMs, ROUND3.resumeMinMs)); return anteUpProgress(w); }
        return endAnteStep(w);
      }
      if (live(s).filter(p => p.anted).length >= 2) { s.countdown = null; w.ev('countdownCancel', { phase: 'anteUp' }); s.state = 'sheet'; return sheetProgress(w); }
      return startPhaseCountdown(w, 'anteUp', ROUND1.anteUpMs); // keep going until two are in
    }
    case 'sheet': {
      if (s.state !== 'sheet') return;
      if (live(s).filter(p => p.anted && p.picked).length >= 2) { s.countdown = null; w.ev('countdownCancel', { phase: 'sheet' }); return toAnteStep(w); }
      return startPhaseCountdown(w, 'sheet', ROUND1.sheetMs);
    }
    case 'tally': {
      if (s.state !== 'tally') return;
      const eng = w.ctx.engine;
      const t = cashOutTally(s, w.now);
      if (s.cashOutPending || (t.needed > 0 && t.yes === t.needed)) return endGame(w, 'cashOut');
      if (eng && eng.pile.remaining(s.pile) === 0) return endGame(w, 'pile');
      return beginAnteStep(w, true);
    }
    case 'replay': {
      if (s.state !== 'end' || s.settle) return;
      s.settle = computeSettle(s);
      return w.ev('settle', { settle: s.settle });
    }
    case 'idle': {
      if (s.seats.some((/** @type {any} */ p) => p && p.connected)) return;
      if (s.state !== 'end') endGame(w, 'idle');
      s.closed = true;
      return;
    }
    case 'delete': { s.deleted = true; return; }
    case 'auto': {
      const seat = +arg;
      if (s.state !== 'hand' || !s.hand || s.hand.step !== 'bet' || s.hand.turn !== seat || s.seats[seat]?.connected) return;
      playInput(w, { type: 'action', seat, kind: 'fold', coins: ZERO() }); // round 3 item 92: gone 45 s on your turn
      return advance(w);
    }
    case 'betOpen': { // round 3 item 90: the drawn stat has been shown; the first turn
      if (s.state !== 'hand' || !s.hand) return;
      /** @type {any} */ (s).betAt = 0;
      s.turnAt = w.now;
      if (s.hand.step === 'bet' && s.hand.turn !== null) {
        const lg = w.engine.poker.legal(s.hand, s.hand.turn);
        w.ev('turn', { seat: s.hand.turn, toCall: lg.toCall, minRaise: Math.max(1, lg.minRaiseTo - s.hand.highBet) });
      }
      return;
    }
    case 'gone': { return maybeEndByCashOut(w); }
    case 'free': return release(w, +arg);
    default: return;
  }
}

/** The seat's 10 minutes are up. An empty seat is freed; one with money in the game becomes a ghost (see questions/a2.md). @param {any} w @param {number} seat */
function release(w, seat) {
  const s = w.s, p = s.seats[seat];
  if (!p || p.connected) return;
  if (p.anted && p.bought > 0) w.put(seat, { abandoned: true, tokenHash: null, sittingOut: true, ready: false, cashOut: true });
  else s.seats[seat] = null;
  w.ev('left', { seat, freed: true });
  if (s.host === seat) {
    const next = s.seats.find((/** @type {any} */ q) => q && q.connected && !q.abandoned);
    s.host = next ? next.seat : s.host;
    if (next) w.ev('hosted', { seat: next.seat });
  }
  if (s.state === 'anteUp') anteUpProgress(w);
  if (s.state === 'sheet') sheetProgress(w);
  if (s.state === 'countdown') { cancelCountdownIfEmpty(w); if (w.s.state === 'countdown' && everyoneReady(w.s)) startHand(w, readySeats(w.s)); }
  if (['waiting', 'countdown', 'tally'].includes(w.s.state)) maybeEndByCashOut(w);
}

// ── what each seat sees ────────────────────────────────────────────────────────────────────
/**
 * The public snapshot (shared/protocol.js SNAPSHOT): the same for everyone. Built field by field:
 * a seat's stats, picks and the hand's values are never read here.
 * @param {FlowState} s @param {number} now @returns {ReturnType<typeof emptySnapshot>}
 */
export function publicSnapshot(s, now) {
  const base = emptySnapshot(s.n, s.code);
  const h = s.hand;
  const seats = s.seats.map((/** @type {any} */ p, /** @type {number} */ i) => p && {
    seat: i, name: p.name, connected: p.connected, host: s.host === i,
    anted: p.anted, picked: p.picked, ready: p.ready, sittingOut: p.sittingOut || p.abandoned, cashOut: p.cashOut,
    inHand: !!h && h.dealtIn.includes(i), folded: !!h && !!h.players[i]?.folded && h.dealtIn.includes(i), allIn: !!h && !!h.players[i]?.allIn && h.dealtIn.includes(i),
    towers: { ...p.towers }, staged: { ...p.staged }, bought: p.bought, colours: p.colours,
    choice: p.choice ?? null,
    release: p.release ?? 0,
    spot: spotOf(s, p),
    stagedLive: p.stagedLive ?? 0,
    anteIn: !!p.anteIn,
    spectator: !p.anted || p.sittingOut || p.abandoned || (!!h && !h.dealtIn.includes(i)),
  });
  const staged = s.seats.reduce((a, p) => a + (p ? value(p.staged) : 0), 0);
  const pots = (h?.pots ?? []).map((/** @type {any} */ x) => ({ amount: x.amount, seats: x.seats }));
  const held = drawHeld(s, now);
  const turn = h && h.step === 'bet' && !held ? h.turn : null;
  const lg = turn !== null && s.hand ? safeLegal(s) : null;
  const opts = /** @type {const} */ ([['mat', MATS], ['background', BACKGROUNDS], ['mode', MODES]]);
  const co = cashOutTally(s, now);
  return {
    ...base,
    state: s.state, phase: phaseOf(s, now), step: h ? (held && h.step === 'bet' ? 'draw' : h.step) : null, hand: s.handNo, n: s.n,
    game: s.settings.game, buyIn: /** @type {any} */ (s.settings.buyIn), ante: /** @type {any} */ (s.settings.ante), picks: s.settings.picks, hue: s.settings.hue,
    host: s.host, button: s.button, turn, turnEndsAt: null, // round 3 item 92: no turn timer
    seats,
    votes: /** @type {any} */ (Object.fromEntries(opts.map(([k, o]) => [k, tally(s, o, k)]))),
    locked: /** @type {any} */ (s.locked),
    pot: { total: staged + pots.reduce((a, x) => a + x.amount, 0), pots },
    toCall: lg ? lg.toCall : 0, minRaise: lg ? Math.max(1, lg.minRaiseTo - (h?.highBet ?? 0)) : 0,
    pile: { remaining: s.pile.pool.length, total: pileTotal(s) },
    anteWait: s.state === 'anteUp' && s.between ? anteWaitOf(s, now) : [],
    drawn: s.drawn, revealed: s.revealed.map(r => ({ seat: r.seat, value: r.value })),
    countdown: ['countdown', 'anteUp', 'sheet'].includes(s.state) ? (s.countdown ?? null) : null,
    cashOut: { yes: co.yes, needed: co.needed },
    settle: s.settle, ev: s.evN, now,
    anteKnuts: s.state === 'lobby' && !s.settings.anteKnuts ? 0 : anteKnutsOf(s),
    handTimerS: handTimerMs(s) / 1000,
    pending: s.pending ? { ...s.pending } : null,
    forced: s.forced && (s.forced.mat || s.forced.background) ? { ...s.forced } : null,
    nextRound: s.state === 'end' ? Object.fromEntries(live(s).filter(p => p.seat !== s.host).map(p => [String(p.seat), !!p.nextRound])) : {},
    lastPicks: [],
    doors: s.doors ? [...s.doors] : [],
    between: s.state === 'anteUp' && !!s.between,
  };
}
/**
 * Round 3: where the table is, in the owner's order (shared/config.js PHASES).
 * @param {FlowState} s @param {number} now @returns {import('./config.js').PHASES[number]}
 */
export function phaseOf(s, now) {
  switch (s.state) {
    case 'lobby': return 'lobby';
    case 'end': return 'end';
    case 'anteUp': return s.between ? 'anteUp' : 'sheet';
    case 'sheet': return 'sheet';
    case 'waiting': return 'ready';
    case 'countdown': return 'countdown';
    case 'hand': {
      const st = s.hand?.step;
      if (st === 'ante' || st === 'draw' || drawHeld(s, now)) return 'draw';
      if (st === 'bet') return 'bet';
      if (st === 'showdown') return 'showdown';
      return 'payout';
    }
    case 'tally': return now < (s.tallyFrom ?? 0) + (/** @type {any} */ (s).showMs ?? 0) ? 'showdown' : 'payout';
    default: return 'lobby';
  }
}
/** WP-02 item 85: this seat's spotlight 0..1 from its money; 0 while its light switch is off (towers + staged), against the table's average stack. @param {FlowState} s @param {any} p */
function spotOf(s, p) {
  const seated = s.seats.filter((/** @type {any} */ q) => q && q.anted && !q.abandoned);
  const mine = value(p.towers) + value(p.staged);
  if (!p.spotOn || !p.anted || !seated.length || mine <= 0) return 0;
  const avg = seated.reduce((/** @type {number} */ a, /** @type {any} */ q) => a + value(q.towers) + value(q.staged), 0) / seated.length;
  if (avg <= 0) return 0;
  const k = Math.min(1, mine / avg / ROUND2.spotFullAtMultiple);
  return k < ROUND2.spotMin ? 0 : Math.round(k * 1000) / 1000;
}
/**
 * WP-08 item 115: what the ante step is waiting for, seat by seat, so the ribbon can always say it.
 * @param {FlowState} s @param {number} now @returns {Array<{seat: number, why: 'ante'|'rebuy'|'pick'|'join'|'tour'}>}
 */
export function anteWaitOf(s, now) {
  /** @type {Array<{seat: number, why: 'ante'|'rebuy'|'pick'|'join'|'tour'}>} */ const out = [];
  for (const p of live(s)) {
    if (!p.connected || p.anteIn || p.sittingOut) continue;
    if (!p.anted) { if (joinUntil(s, p) > now && !isBot(p)) out.push({ seat: p.seat, why: 'join' }); continue; }
    if (!p.picked) { if (joinUntil(s, p) > now && !isBot(p)) out.push({ seat: p.seat, why: 'pick' }); continue; }
    if (value(p.towers) <= 0) { out.push({ seat: p.seat, why: 'rebuy' }); continue; }
    out.push({ seat: p.seat, why: (/** @type {any} */ (p).tourUntil ?? 0) > now && !isBot(p) ? 'tour' : 'ante' });
  }
  return out;
}
/** @param {FlowState} s */
function safeLegal(s) {
  const h = s.hand;
  const owe = Math.max(0, h.highBet - (h.players[h.turn]?.bet ?? 0));
  return { toCall: owe, minRaiseTo: h.highBet + Math.max(h.lastRaise ?? 0, 1) };
}

/**
 * Everything one seat may see: the public snapshot plus their own stats and picks.
 * @param {FlowState} s @param {number} seat @param {number} now
 * @returns {{snap: ReturnType<typeof emptySnapshot>, you: {adapter: string | null, stats: any[], picks: string[]}}}
 */
export function viewFor(s, seat, now) {
  const me = s.seats[seat];
  const snap = publicSnapshot(s, now);
  if (me) snap.lastPicks = [...me.picks]; // your own picks only (WP-01 12)
  return { snap, you: me ? { adapter: me.adapter, stats: me.stats, picks: me.picks } : { adapter: null, stats: [], picks: [] } };
}

// ── the money invariant ────────────────────────────────────────────────────────────────────
/**
 * towers + staged + pots = every buy-in and rebuy, to the Knut (global-rules.md). The engine's own
 * check (A1's `checkInvariant` on the ledger) runs too when it has one.
 * @param {FlowState} s @param {any} [engine] @returns {{ok: boolean, errors: string[]}}
 */
export function moneyCheck(s, engine) {
  const errors = [];
  let held = 0, bought = 0;
  /** @type {Record<number, number>} */ const towers = {}, staged = {};
  for (const p of s.seats) {
    if (!p) continue;
    for (const k of /** @type {const} */ (['G', 'S', 'K'])) if (!(p.towers[k] >= 0 && p.staged[k] >= 0)) errors.push(`seat ${p.seat}: negative coins`);
    towers[p.seat] = value(p.towers); staged[p.seat] = value(p.staged);
    held += towers[p.seat] + staged[p.seat]; bought += p.bought;
  }
  const pots = (s.hand?.pots ?? []).map((/** @type {any} */ x) => x.amount);
  held += pots.reduce((a, b) => a + b, 0);
  if (held !== bought) errors.push(`money: ${held} Knuts held, ${bought} bought in`);
  const lb = s.hand?.ledger?.bought ?? s.ledger.bought;
  const lsum = Object.values(lb ?? {}).reduce((/** @type {number} */ a, /** @type {any} */ b) => a + b, 0);
  if (lsum !== bought) errors.push(`ledger: ${lsum} Knuts bought in, seats say ${bought}`);
  if (engine && engine.name !== 'scripted' && engine.ledger?.checkInvariant) {
    const r = engine.ledger.checkInvariant(s.hand?.ledger ?? s.ledger, { towers, staged, pots });
    if (!r.ok) errors.push(...r.errors);
  }
  return { ok: errors.length === 0, errors };
}

const flow = { STAND_IN, createLobby, reduce, publicSnapshot, viewFor, dueTimers, nextTimer, moneyCheck, cashOutTally, computeSettle };
export default flow;
