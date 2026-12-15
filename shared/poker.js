// @ts-check
/**
 * One hand of Stat Poker as a pure reducer (the owner, flow.md "One hand, in order" and "Rules engine
 * facts"; decisions.md Defaults): ante → draw → bet → showdown → payout. OWNER: lane A1. A2's
 * worker/hand.js is a thin adapter over this file. Pure, serialisable; no DOM; no randomness (the
 * draw's random source belongs to drawpile.js).
 *
 * Seat order: "left" is the next seat number round the table (shared/layout.js). Betting starts
 * left of the button. Events returned use the `ev` names in shared/protocol.js GAME_EVENTS.
 *
 * Steps: 'ante' --ante--> 'draw' --draw--> 'bet' --actions--> 'showdown' --showdown--> 'payout'
 * --payout--> 'done'. A void draw stays in 'draw'. `{type: 'abort'}` (an addition, for a void with an
 * empty pile) hands every committed coin back and finishes the hand.
 *
 * Coins: each dealt-in player has `towers` (their stacks), `staged` (coins they have committed this
 * hand, in front of them), and every pot holds coins by kind. Paying uses the coins the player threw
 * (the action's `coins`) first, then tower coins chosen by currency.pay; change comes back to the
 * towers from an unlimited bank, so every holder's Knut value always matches the ledger.
 */
import { checkInvariant as ledgerCheck, move, holding } from './ledger.js';
import { coinsValue, pay, toCoins } from './currency.js';

export { checkInvariant } from './ledger.js';

/** @typedef {import('./currency.js').Coins} Coins */
/**
 * @typedef {object} PlayerIn   a seat as the hand starts
 * @property {number} seat
 * @property {Coins} towers
 * @property {boolean} [sittingOut]
 * @property {boolean} [connected]
 * @property {number} [joinedHand]   the hand number they joined before (late joiners wait)
 */
/**
 * @typedef {object} HandState
 * @property {number} hand
 * @property {'ante'|'draw'|'bet'|'showdown'|'payout'|'done'} step
 * @property {number} button
 * @property {number[]} dealtIn
 * @property {number} ante                 Knuts
 * @property {Record<number, {towers: Coins, staged: Coins, bet: number, folded: boolean, allIn: boolean, acted: boolean, closed: boolean}>} players
 *   bet = Knuts committed this hand (ante included); closed = a short all-in did not reopen raising to them
 * @property {Array<{amount: number, coins: Coins, seats: number[]}>} pots
 * @property {number} highBet
 * @property {number} lastRaise
 * @property {number | null} turn
 * @property {{id: string, label: string, group: string, unit: string} | null} stat
 * @property {Record<number, number>} values   dealt-in players' values for the drawn stat (server only)
 * @property {import('./ledger.js').LedgerState} ledger
 */
/** @typedef {{e: string, d: object}} HandEvent  one `ev` for the protocol */
/**
 * @typedef {{type: 'ante'}
 *   | {type: 'draw', stat: {id: string, label: string, group: string, unit: string}, values: Record<number, number>}
 *   | {type: 'action', seat: number, kind: 'check'|'call'|'raise'|'allIn'|'fold', to?: number, coins: Coins}
 *   | {type: 'showdown'} | {type: 'payout'} | {type: 'abort'}} HandInput
 */

const ZERO = () => ({ G: 0, S: 0, K: 0 });
/** @param {Coins} a @param {Coins} b */
const plus = (a, b) => ({ G: a.G + b.G, S: a.S + b.S, K: a.K + b.K });
/** @param {Coins} a @param {Coins} b */
const minus = (a, b) => ({ G: a.G - b.G, S: a.S - b.S, K: a.K - b.K });
/** @param {Coins} a @param {Coins} b */
const within = (a, b) => a.G <= b.G && a.S <= b.S && a.K <= b.K;
/** @param {Coins} a */
const clone = a => ({ G: a.G, S: a.S, K: a.K });
const T = (/** @type {number} */ seat) => ({ kind: /** @type {'towers'} */ ('towers'), seat });
const ST = (/** @type {number} */ seat) => ({ kind: /** @type {'staged'} */ ('staged'), seat });
const POT = (/** @type {number} */ pot) => ({ kind: /** @type {'pot'} */ ('pot'), pot });

/**
 * Take `knuts` out of `from` (a stack of coins) for someone else. Exact coins go across as they are;
 * otherwise the bank swaps: `from` hands over `used` and gets `change`, and the receiver gets the
 * fewest coins worth exactly `knuts`. Value balances to the Knut either way.
 * @param {Coins} from @param {number} knuts @returns {{from: Coins, got: Coins}}
 */
function take(from, knuts) {
  const { used, change } = pay(from, knuts);
  if (coinsValue(change) === 0) return { from: minus(from, used), got: used };
  return { from: plus(minus(from, used), change), got: toCoins(knuts) };
}

/**
 * Who is dealt in: seated, not sitting out, holding coins, joined before this hand.
 * @param {PlayerIn[]} players @param {number} hand @returns {number[]} seats, table order
 */
export function dealtIn(players, hand) {
  return players
    .filter(p => !p.sittingOut && coinsValue(p.towers) > 0 && (p.joinedHand === undefined || p.joinedHand <= hand))
    .map(p => p.seat).sort((a, b) => a - b);
}

/**
 * The next seated player left of `button` among `seats` (the button moves one seat left per hand).
 * @param {number[]} seats @param {number} button @returns {number}
 */
export function nextSeat(seats, button) {
  const sorted = [...seats].sort((a, b) => a - b);
  return sorted.find(s => s > button) ?? sorted[0];
}

/**
 * Start a hand (step 'ante'). The ledger's towers for each dealt-in seat must match their coins.
 * @param {{hand: number, button: number, ante: number, players: PlayerIn[], ledger: import('./ledger.js').LedgerState}} o
 * @returns {HandState}
 */
export function newHand(o) {
  if (!Number.isSafeInteger(o.ante) || o.ante <= 0) throw new RangeError('the ante must be a positive whole number of Knuts');
  const seats = dealtIn(o.players, o.hand);
  if (seats.length < 2) throw new RangeError('a hand needs at least two players who are dealt in');
  /** @type {HandState['players']} */ const players = {};
  for (const seat of seats) {
    const p = o.players.find(q => q.seat === seat);
    const held = holding(o.ledger, T(seat));
    if (held !== coinsValue(p.towers)) throw new RangeError(`seat ${seat}'s towers hold ${coinsValue(p.towers)} Knuts but the ledger says ${held}`);
    players[seat] = { towers: clone(p.towers), staged: ZERO(), bet: 0, folded: false, allIn: false, acted: false, closed: false };
  }
  return { hand: o.hand, step: 'ante', button: o.button, dealtIn: seats, ante: o.ante, players, pots: [], highBet: 0, lastRaise: o.ante, turn: null, stat: null, values: {}, ledger: o.ledger };
}

/** @param {HandState} s @returns {HandState} */
function copy(s) {
  /** @type {HandState['players']} */ const players = {};
  for (const k of Object.keys(s.players)) { const p = s.players[+k]; players[+k] = { ...p, towers: clone(p.towers), staged: clone(p.staged) }; }
  return { ...s, dealtIn: [...s.dealtIn], players, pots: s.pots.map(p => ({ amount: p.amount, coins: clone(p.coins), seats: [...p.seats] })), values: { ...s.values } };
}

/** Knuts a seat still has in its towers. @param {HandState} s @param {number} seat */
const chips = (s, seat) => coinsValue(s.players[seat].towers);

/**
 * Commit `knuts` more from a seat's towers into its staged coins (using thrown `hint` coins first).
 * Mutates the (already copied) state and returns the coins committed.
 * @param {HandState} s @param {number} seat @param {number} knuts @param {Coins} [hint] @param {'ante'|'bet'} kind
 */
function commit(s, seat, knuts, hint, kind) {
  const p = s.players[seat];
  if (knuts > coinsValue(p.towers)) throw new RangeError(`seat ${seat} has only ${coinsValue(p.towers)} Knuts`);
  let towers = p.towers;
  let got = ZERO();
  const h = hint && within(hint, towers) ? hint : ZERO();
  const pooled = coinsValue(h);
  if (pooled >= knuts && knuts > 0) {
    const r = take(h, knuts); // thrown coins first; whatever isn't used goes back to the towers
    towers = plus(minus(towers, h), r.from); got = r.got;
  } else if (knuts > 0) {
    const rest = minus(towers, h);
    const r = take(rest, knuts - pooled);
    towers = r.from; got = plus(h, r.got);
  }
  p.towers = towers; p.staged = plus(p.staged, got); p.bet += knuts;
  if (knuts) s.ledger = move(s.ledger, T(seat), ST(seat), knuts, { hand: s.hand, kind });
  if (coinsValue(p.towers) === 0) p.allIn = true;
  return got;
}

/** Seats still in the hand. @param {HandState} s */
const live = s => s.dealtIn.filter(x => !s.players[x].folded);
/** Seats that can still act. @param {HandState} s */
const active = s => s.dealtIn.filter(x => !s.players[x].folded && !s.players[x].allIn);
/** @param {HandState} s @param {number} x */
const needsAction = (s, x) => { const p = s.players[x]; return !p.acted || p.bet < s.highBet; };

/** The seat that must act next after `from`, or null when the round is over. @param {HandState} s @param {number} from */
function nextTurn(s, from) {
  if (live(s).length <= 1) return null;
  const act = active(s);
  if (!act.some(x => needsAction(s, x))) return null;
  if (act.length === 1 && s.players[act[0]].bet >= s.highBet) return null; // nobody left to bet against
  const order = [...s.dealtIn].sort((a, b) => a - b);
  const start = order.findIndex(x => x > from);
  for (let i = 0; i < order.length; i++) {
    const x = order[((start < 0 ? 0 : start) + i) % order.length];
    const p = s.players[x];
    if (!p.folded && !p.allIn && needsAction(s, x)) return x;
  }
  return null;
}

/** @param {HandState} s @param {number} seat */
function turnEvent(s, seat) {
  const l = legal(s, seat);
  return { e: 'turn', d: { seat, toCall: l.toCall, minRaise: l.minRaiseTo } };
}

/** Set the turn after something happened; moves to 'showdown' when betting is over. @param {HandState} s @param {number} from @param {HandEvent[]} events */
function advance(s, from, events) {
  const t = nextTurn(s, from);
  s.turn = t;
  if (t === null) { s.step = 'showdown'; return; }
  events.push(turnEvent(s, t));
}

/**
 * Apply one input. Illegal inputs throw a RangeError with a plain message (the server answers `err`).
 * WP-08: a drawn stat always plays, even when every value is the same (the pot is split).
 * @param {HandState} state @param {HandInput} input @returns {{state: HandState, events: HandEvent[]}}
 */
export function step(state, input) {
  const s = copy(state);
  /** @type {HandEvent[]} */ const events = [];
  const need = (/** @type {HandState['step']} */ st) => { if (s.step !== st) throw new RangeError(`not allowed now: the hand is at '${s.step}', not '${st}'`); };

  switch (input.type) {
    case 'ante': {
      need('ante');
      for (const seat of s.dealtIn) {
        const owe = Math.min(s.ante, chips(s, seat));
        const coins = commit(s, seat, owe, undefined, 'ante');
        events.push({ e: 'ante', d: { seat, knuts: owe, coins } });
      }
      s.highBet = Math.max(...s.dealtIn.map(x => s.players[x].bet));
      s.step = 'draw';
      return { state: s, events };
    }
    case 'draw': {
      need('draw');
      const vals = s.dealtIn.map(x => input.values[x] ?? 0);
      if (vals.some(v => typeof v !== 'number' || !Number.isFinite(v))) throw new RangeError('every value must be a number');
      // WP-08 item 107: a drawn stat always plays (missing values are 0); equal values tie and split the pot
      s.stat = { ...input.stat };
      s.values = {};
      s.dealtIn.forEach((x, i) => { s.values[x] = vals[i]; });
      s.step = 'bet';
      s.lastRaise = s.ante;
      events.push({ e: 'draw', d: { stat: { id: input.stat.id, name: /** @type {any} */ (input.stat).name ?? input.stat.label, label: input.stat.label, group: input.stat.group, unit: input.stat.unit } } });
      advance(s, s.button, events);
      return { state: s, events };
    }
    case 'action': {
      need('bet');
      return act(s, input, events);
    }
    case 'showdown': {
      need('showdown');
      return showdown(s, events);
    }
    case 'payout': {
      need('payout');
      return payout(s, events);
    }
    case 'abort': {
      if (s.step === 'done' || s.step === 'payout' || s.step === 'showdown' || s.step === 'bet') throw new RangeError('a hand can only be aborted before a stat is drawn');
      for (const seat of s.dealtIn) giveBack(s, seat, s.players[seat].bet, events);
      s.step = 'done'; s.turn = null;
      return { state: s, events };
    }
    default: throw new RangeError(`unknown input ${/** @type {any} */ (input).type}`);
  }
}

/** Hand `knuts` of a seat's staged coins back to its towers (uncalled bets, an aborted hand). @param {HandState} s @param {number} seat @param {number} knuts @param {HandEvent[]} events */
function giveBack(s, seat, knuts, events) {
  if (knuts <= 0) return;
  const p = s.players[seat];
  const r = take(p.staged, knuts);
  p.staged = r.from; p.towers = plus(p.towers, r.got); p.bet -= knuts;
  s.ledger = move(s.ledger, ST(seat), T(seat), knuts, { hand: s.hand, kind: 'return' });
  if (coinsValue(p.towers) > 0) p.allIn = false;
  events.push({ e: 'change', d: { seat, coins: r.got } });
}

/** @param {HandState} s @param {Extract<HandInput, {type: 'action'}>} input @param {HandEvent[]} events */
function act(s, input, events) {
  const seat = input.seat;
  if (s.turn !== seat) throw new RangeError(`it is not seat ${seat}'s turn`);
  const p = s.players[seat], l = legal(s, seat);
  const stack = chips(s, seat);
  const hint = input.coins ?? ZERO();
  let paid = 0, to;
  /** @type {Coins} */ let coins = ZERO();
  switch (input.kind) {
    case 'check':
      if (!l.canCheck) throw new RangeError('you cannot check: there is a bet to call');
      break;
    case 'fold':
      p.folded = true;
      break;
    case 'call': {
      if (!l.canCall) throw new RangeError('there is nothing to call');
      paid = Math.min(l.toCall, stack);
      coins = commit(s, seat, paid, hint, 'bet'); to = p.bet;
      break;
    }
    case 'allIn':
    case 'raise': {
      let total;
      if (input.kind === 'allIn') {
        if (!l.canAllIn) throw new RangeError('you cannot go all in now');
        total = p.bet + stack;
      } else {
        total = input.to;
        if (!Number.isSafeInteger(total)) throw new RangeError('raise to a whole number of Knuts');
        if (total <= s.highBet) throw new RangeError(`a raise must be above the high bet of ${s.highBet}`);
        if (total > p.bet + stack) throw new RangeError(`you only have ${p.bet + stack} Knuts to bet with`);
        if (p.closed) throw new RangeError('betting was not reopened to you: call or fold');
        if (total < s.highBet + s.lastRaise && total < p.bet + stack) throw new RangeError(`the smallest raise is to ${s.highBet + s.lastRaise}`);
      }
      paid = total - p.bet;
      coins = commit(s, seat, paid, hint, 'bet'); to = p.bet;
      if (total > s.highBet) {
        const size = total - s.highBet;
        if (size >= s.lastRaise) { // a full raise reopens betting to everyone
          s.lastRaise = Math.max(size, s.ante);
          for (const x of s.dealtIn) if (x !== seat) { s.players[x].acted = false; s.players[x].closed = false; }
        } else { // a short all-in: those who already acted may only call or fold
          for (const x of s.dealtIn) if (x !== seat && s.players[x].acted) s.players[x].closed = true;
        }
        s.highBet = total;
      }
      break;
    }
    default: throw new RangeError(`unknown action ${input.kind}`);
  }
  p.acted = true; p.closed = false;
  events.push({ e: 'action', d: { seat, kind: input.kind, ...(to !== undefined ? { to } : {}), paid, coins } });
  advance(s, seat, events);
  return { state: s, events };
}

/**
 * What a seat may do now. Nothing is allowed off turn.
 * @param {HandState} state @param {number} seat
 * @returns {{toCall: number, canCheck: boolean, canCall: boolean, minRaiseTo: number, maxRaiseTo: number, canAllIn: boolean, canFold: boolean, canRaise: boolean}}
 */
export function legal(state, seat) {
  const p = state.players[seat];
  const none = { toCall: 0, canCheck: false, canCall: false, minRaiseTo: 0, maxRaiseTo: 0, canAllIn: false, canFold: false, canRaise: false };
  if (!p) return none;
  const stack = coinsValue(p.towers), toCall = Math.max(0, state.highBet - p.bet), max = p.bet + stack;
  if (state.step !== 'bet' || state.turn !== seat) return { ...none, toCall, maxRaiseTo: max, minRaiseTo: Math.min(max, state.highBet + state.lastRaise) };
  const minTo = state.highBet + state.lastRaise;
  const canRaise = !p.closed && max >= minTo && stack > 0;
  return {
    toCall, canCheck: toCall === 0, canCall: toCall > 0 && stack > 0, minRaiseTo: Math.min(minTo, max), maxRaiseTo: max,
    canAllIn: stack > 0 && (!p.closed || max <= state.highBet), canFold: true, canRaise,
  };
}

/**
 * The disconnect auto-act (after 60 s offline on your turn): check, or fold if the seat owes.
 * @param {HandState} state @param {number} seat @returns {HandInput}
 */
export function autoAct(state, seat) {
  const owes = state.highBet - (state.players[seat]?.bet ?? 0) > 0;
  return { type: 'action', seat, kind: owes ? 'fold' : 'check', coins: ZERO() };
}

/** Is the hand over (payout done)? @param {HandState} state */
export function isDone(state) { return state.step === 'done'; }

/**
 * Pots from the all-in levels. Returns [{amount, seats (can win), pay: {seat: knuts}}], after the
 * uncalled part of the top bet has been handed back.
 * @param {HandState} s @param {HandEvent[]} events
 */
function buildPots(s, events) {
  const seats = s.dealtIn;
  const bets = seats.map(x => s.players[x].bet).sort((a, b) => b - a);
  if (bets[0] > bets[1]) {
    const top = seats.find(x => s.players[x].bet === bets[0]);
    giveBack(s, top, bets[0] - bets[1], events);
  }
  const eligible = live(s);
  const levels = [...new Set(eligible.map(x => s.players[x].bet).filter(b => b > 0))].sort((a, b) => a - b);
  /** @type {Array<{seats: number[], pay: Record<number, number>}>} */ const slices = [];
  const top = levels.length ? levels[levels.length - 1] : 0;
  let lo = 0;
  for (const hi of levels) {
    /** @type {Record<number, number>} */ const pays = {};
    for (const x of seats) {
      const b = s.players[x].bet;
      const c = hi === top && s.players[x].folded ? Math.max(0, b - lo) : Math.max(0, Math.min(b, hi) - lo);
      if (c > 0) pays[x] = c;
    }
    slices.push({ seats: eligible.filter(x => s.players[x].bet >= hi), pay: pays });
    lo = hi;
  }
  // a folded player may have bet more than any live player: that stays in the top pot
  const merged = [];
  for (const sl of slices) {
    const prev = merged[merged.length - 1];
    if (prev && prev.seats.join() === sl.seats.join()) { for (const [k, v] of Object.entries(sl.pay)) prev.pay[+k] = (prev.pay[+k] ?? 0) + v; } else merged.push({ seats: sl.seats, pay: { ...sl.pay } });
  }
  return merged;
}

/** @param {HandState} s @param {HandEvent[]} events */
function showdown(s, events) {
  const merged = buildPots(s, events);
  s.pots = [];
  merged.forEach((m, i) => {
    let coins = ZERO(), amount = 0;
    for (const [k, v] of Object.entries(m.pay)) {
      const x = +k, p = s.players[x];
      const r = take(p.staged, v);
      p.staged = r.from; coins = plus(coins, r.got); amount += v;
      s.ledger = move(s.ledger, ST(x), POT(i), v, { hand: s.hand, kind: 'bet' });
    }
    s.pots.push({ amount, coins, seats: m.seats });
  });
  for (const x of s.dealtIn) {
    const p = s.players[x];
    if (coinsValue(p.staged) !== 0 || holding(s.ledger, ST(x)) !== 0) throw new RangeError(`seat ${x} has coins left in front of them after the pots were made`);
  }
  const contenders = live(s);
  if (contenders.length > 1) {
    events.push({ e: 'showdown', d: { seats: contenders } });
    for (const x of orderLeftOfButton(s, contenders)) events.push({ e: 'reveal', d: { seat: x, value: s.values[x] } });
  }
  s.step = 'payout'; s.turn = null;
  return { state: s, events };
}

/** Seats in order starting left of the button. @param {HandState} s @param {number[]} seats */
function orderLeftOfButton(s, seats) {
  const sorted = [...seats].sort((a, b) => a - b);
  const i = sorted.findIndex(x => x > s.button);
  return i < 0 ? sorted : [...sorted.slice(i), ...sorted.slice(0, i)];
}

/** @param {HandState} s @param {HandEvent[]} events */
function payout(s, events) {
  const out = [];
  s.pots.forEach((pot, i) => {
    const best = Math.max(...pot.seats.map(x => s.values[x]));
    const winners = orderLeftOfButton(s, pot.seats.filter(x => s.values[x] === best));
    const each = Math.floor(pot.amount / winners.length), odd = pot.amount - each * winners.length;
    const shares = winners.map((_, j) => each + (j < odd ? 1 : 0));
    let coins = pot.coins;
    winners.forEach((w, j) => {
      const r = take(coins, shares[j]);
      coins = r.from;
      s.players[w].towers = plus(s.players[w].towers, r.got);
      s.ledger = move(s.ledger, POT(i), T(w), shares[j], { hand: s.hand, kind: 'win' });
    });
    pot.coins = coins; pot.amount = 0;
    out.push({ amount: shares.reduce((a, b) => a + b, 0), winners, shares });
  });
  events.push({ e: 'payout', d: { pots: out } });
  s.pots = []; s.step = 'done';
  for (const x of s.dealtIn) { const p = s.players[x]; p.bet = 0; p.allIn = coinsValue(p.towers) === 0; }
  return { state: s, events };
}

/**
 * The money invariant for a hand, with coin counts checked against the ledger: every dealt-in
 * seat's towers and staged coins, and every pot, match the ledger to the Knut.
 * @param {HandState} state @returns {{ok: boolean, errors: string[]}}
 */
export function checkState(state) {
  /** @type {Record<number, number>} */ const towers = {}, staged = {};
  for (const x of state.dealtIn) { towers[x] = coinsValue(state.players[x].towers); staged[x] = coinsValue(state.players[x].staged); }
  const r = ledgerCheck(state.ledger, { towers, staged, pots: state.pots.map(p => coinsValue(p.coins)) });
  for (const x of state.dealtIn) {
    const p = state.players[x];
    for (const c of [p.towers, p.staged]) if (c.G < 0 || c.S < 0 || c.K < 0) r.errors.push(`seat ${x} has a negative coin count`);
  }
  state.pots.forEach((p, i) => { if (p.amount !== coinsValue(p.coins)) r.errors.push(`pot ${i} says ${p.amount} Knuts but holds ${coinsValue(p.coins)}`); });
  return { ok: r.errors.length === 0, errors: r.errors };
}

const poker = { dealtIn, nextSeat, newHand, step, legal, autoAct, isDone, checkState };
export default poker;
