// @ts-check
/**
 * The hand engine the lobby plays with (lane A2; flow.md "One hand, in order"). A thin adapter:
 * one object, `engine`, with three parts that mirror lane A1's modules so the swap is one line:
 *
 *   engine.poker   dealtIn, nextSeat, newHand, step, legal, autoAct, isDone, abortHand   (≈ shared/poker.js)
 *   engine.pile    createPile, addPicks, draw, remaining, valueFor                       (≈ shared/drawpile.js)
 *   engine.ledger  createLedger, buyIn, total                                            (≈ shared/ledger.js)
 *   engine.check(game)  → {ok, errors}: the money invariant on a flow state
 *
 * Until A1's modules stop being stand-ins (`STAND_IN`), `scripted` is used: a small, complete,
 * pure version of the same rules (one betting round, side pots, ties split), enough for bots to
 * play every state. `pickEngine()` chooses at load time.
 */
import { toCoins, coinsValue } from '../shared/currency.js';
import { moneyCheck } from '../shared/flow.js';
import * as realPoker from '../shared/poker.js';
import * as realPile from '../shared/drawpile.js';
import * as realLedger from '../shared/ledger.js';
import * as realCurrency from '../shared/currency.js';

/** @typedef {import('../shared/currency.js').Coins} Coins */
const ZERO = () => ({ G: 0, S: 0, K: 0 });
const clone = (/** @type {any} */ x) => structuredClone(x);

// ── scripted pile ──────────────────────────────────────────────────────────────────────────
const pile = {
  createPile: () => ({ pool: [], gone: [], picks: {}, values: {} }),
  /** @param {any} st @param {number} seat @param {string[]} ids @param {Array<{id: string, value: number}>} stats */
  addPicks(st, seat, ids, stats) {
    const values = { ...st.values, [seat]: Object.fromEntries((Array.isArray(stats) ? stats : []).map(s => [s.id, s.value])) };
    const pool = [...st.pool];
    for (const id of ids) if (!pool.includes(id) && !st.gone.includes(id)) pool.push(id);
    return { ...st, pool, picks: { ...st.picks, [seat]: [...ids] }, values };
  },
  /** @param {any} st @param {() => number} random */
  draw(st, random) {
    if (!st.pool.length) return { state: st, id: null };
    const i = Math.min(st.pool.length - 1, Math.floor(random() * st.pool.length));
    const id = st.pool[i];
    return { state: { ...st, pool: st.pool.filter((_, k) => k !== i), gone: [...st.gone, id] }, id };
  },
  remaining: (/** @type {any} */ st) => st.pool.length,
  valueFor: (/** @type {any} */ st, /** @type {number} */ seat, /** @type {string} */ id) => st.values[seat]?.[id] ?? 0,
};

// ── scripted ledger (a sum per origin is A1's; here only the purchases) ─────────────────────
const ledger = {
  createLedger: () => ({ holdings: {}, bought: {}, log: [] }),
  /** @param {any} st @param {number} seat @param {number} knuts @param {string} kind @param {number} [hand] */
  buyIn(st, seat, knuts, kind, hand = 0) {
    return { ...st, bought: { ...st.bought, [seat]: (st.bought[seat] ?? 0) + knuts }, log: [...st.log, { hand, from: null, to: { kind: 'towers', seat }, knuts, kind }] };
  },
};

// ── scripted poker ─────────────────────────────────────────────────────────────────────────
const val = (/** @type {Coins} */ c) => coinsValue(c);
/** @param {any} p @param {number} knuts  move from towers to staged @returns {number} paid */
function pay(p, knuts) {
  const n = Math.max(0, Math.min(knuts, val(p.towers)));
  p.towers = toCoins(val(p.towers) - n);
  p.staged = toCoins(val(p.staged) + n);
  return n;
}
const poker = {
  /** @param {any[]} players @param {number} hand */
  dealtIn: (players, hand) => players.filter(p => !p.sittingOut && val(p.towers) > 0 && (p.joinedHand === undefined || p.joinedHand < hand)).map(p => p.seat).sort((a, b) => a - b),
  nextSeat(/** @type {number[]} */ seats, /** @type {number} */ button) { const s = [...seats].sort((a, b) => a - b); return s.find(x => x > button) ?? s[0]; },
  /** @param {{hand: number, button: number, ante: number, players: any[], ledger: any}} o */
  newHand(o) {
    const dealt = poker.dealtIn(o.players, o.hand);
    /** @type {any} */ const players = {};
    for (const p of o.players) players[p.seat] = { towers: { ...p.towers }, staged: ZERO(), bet: 0, folded: false, allIn: false, acted: false };
    return { hand: o.hand, step: 'ante', button: o.button, dealtIn: dealt, ante: o.ante, players, pots: [], highBet: 0, lastRaise: 0, turn: null, stat: null, values: {}, ledger: o.ledger };
  },
  /** @param {any} h @param {any} input */
  step(h, input) {
    const s = clone(h);
    /** @type {Array<{e: string, d: any}>} */ const events = [];
    const ev = (/** @type {string} */ e, /** @type {any} */ d) => events.push({ e, d });
    const live = () => s.dealtIn.filter((/** @type {number} */ k) => !s.players[k].folded);
    const canAct = () => live().filter((/** @type {number} */ k) => !s.players[k].allIn);
    const nextTurn = (/** @type {number} */ from) => {
      const order = rotate(s.dealtIn, from);
      return order.find((/** @type {number} */ k) => !s.players[k].folded && !s.players[k].allIn && !(s.players[k].acted && s.players[k].bet === s.highBet)) ?? null;
    };
    const setTurn = (/** @type {number|null} */ t) => { s.turn = t; if (t !== null) ev('turn', { seat: t, toCall: s.highBet - s.players[t].bet, minRaise: Math.max(s.lastRaise, s.ante) }); };
    switch (input.type) {
      case 'ante': {
        if (s.step !== 'ante') throw new RangeError('The ante is already in.');
        for (const k of s.dealtIn) { const p = s.players[k]; const paid = pay(p, s.ante); p.bet = paid; if (!val(p.towers)) p.allIn = true; ev('ante', { seat: k, knuts: paid, coins: toCoins(paid) }); }
        s.highBet = Math.max(...s.dealtIn.map((/** @type {number} */ k) => s.players[k].bet));
        s.step = 'draw';
        break;
      }
      case 'draw': {
        if (s.step !== 'draw') throw new RangeError('Not drawing now.');
        const vs = s.dealtIn.map((/** @type {number} */ k) => input.values[k] ?? 0);
        void vs; // WP-08 item 107: no void: equal values tie and split
        s.stat = input.stat; s.values = { ...input.values };
        s.step = 'bet'; s.lastRaise = s.ante;
        ev('draw', { stat: input.stat });
        if (canAct().length <= 1) s.step = 'showdown'; else setTurn(nextTurn(s.button));
        break;
      }
      case 'action': {
        if (s.step !== 'bet' || s.turn !== input.seat) throw new RangeError('It is not your turn.');
        const p = s.players[input.seat], owe = s.highBet - p.bet;
        let paid = 0;
        switch (input.kind) {
          case 'check': if (owe > 0) throw new RangeError('You owe a bet: call or fold.'); break;
          case 'call': if (owe <= 0) throw new RangeError('Nothing to call: check.'); paid = pay(p, owe); break;
          case 'fold': p.folded = true; break;
          case 'allIn': paid = pay(p, val(p.towers)); break;
          case 'raise': {
            const to = input.to;
            if (!Number.isInteger(to) || to < s.highBet + Math.max(s.lastRaise, 1)) throw new RangeError(`Raise to at least ${s.highBet + Math.max(s.lastRaise, 1)}.`);
            if (to - p.bet > val(p.towers)) throw new RangeError('You do not have that much.');
            paid = pay(p, to - p.bet);
            break;
          }
          default: throw new RangeError('Unknown action.');
        }
        p.bet += paid; p.acted = true;
        if (!val(p.towers) && !p.folded) p.allIn = true;
        if (p.bet > s.highBet) { s.lastRaise = p.bet - s.highBet; s.highBet = p.bet; for (const k of s.dealtIn) if (k !== input.seat) s.players[k].acted = false; }
        ev('action', { seat: input.seat, kind: input.kind, ...(input.kind === 'raise' ? { to: p.bet } : {}), paid, coins: toCoins(paid) });
        s.turn = null;
        if (live().length <= 1) { s.step = 'payout'; break; }
        const nt = nextTurn(input.seat);
        if (nt === null) s.step = 'showdown'; else setTurn(nt);
        break;
      }
      case 'showdown': {
        if (s.step !== 'showdown') throw new RangeError('No showdown now.');
        buildPots(s);
        const seats = live();
        const values = seats.map((/** @type {number} */ k) => ({ seat: k, value: s.values[k] ?? 0 }));
        ev('showdown', { seats });
        for (const v of values) ev('reveal', v);
        s.step = 'payout';
        break;
      }
      case 'payout': {
        if (s.step !== 'payout') throw new RangeError('No payout now.');
        if (!s.pots.length) buildPots(s);
        /** @type {any[]} */ const out = [];
        for (const pot of s.pots) {
          const elig = pot.seats.filter((/** @type {number} */ k) => !s.players[k].folded);
          const best = Math.max(...elig.map((/** @type {number} */ k) => s.values[k] ?? 0));
          const winners = rotate(elig.filter((/** @type {number} */ k) => (s.values[k] ?? 0) === best), s.button);
          const base = Math.floor(pot.amount / winners.length), extra = pot.amount - base * winners.length;
          const shares = winners.map((/** @type {number} */ _, /** @type {number} */ i) => base + (i < extra ? 1 : 0));
          winners.forEach((/** @type {number} */ k, /** @type {number} */ i) => { s.players[k].towers = toCoins(val(s.players[k].towers) + shares[i]); });
          out.push({ amount: pot.amount, winners, shares });
        }
        s.pots = [];
        ev('payout', { pots: out });
        s.step = 'done';
        break;
      }
      default: throw new RangeError('Unknown hand input.');
    }
    return { state: s, events };
  },
  /** @param {any} h @param {number} seat */
  legal(h, seat) {
    const p = h.players[seat], owe = Math.max(0, h.highBet - (p?.bet ?? 0));
    const mine = p ? val(p.towers) : 0;
    const act = h.step === 'bet' && h.turn === seat;
    return { toCall: owe, canCheck: act && owe === 0, canCall: act && owe > 0 && mine > 0, minRaiseTo: h.highBet + Math.max(h.lastRaise, 1), maxRaiseTo: (p?.bet ?? 0) + mine, canAllIn: act && mine > 0, canFold: act };
  },
  /** @param {any} h @param {number} seat */
  autoAct(h, seat) { const owe = h.highBet - h.players[seat].bet; return { type: 'action', seat, kind: owe > 0 ? 'fold' : 'check', coins: ZERO() }; },
  isDone: (/** @type {any} */ h) => h.step === 'done',
  /** Nothing to draw (the pile ran dry): every ante goes back. @param {any} h */
  abortHand(h) {
    const s = clone(h);
    for (const k of s.dealtIn) { const p = s.players[k]; p.towers = toCoins(val(p.towers) + val(p.staged)); p.staged = ZERO(); }
    s.step = 'done';
    return { state: s, events: [{ e: 'payout', d: { pots: [] } }] };
  },
};

/** @param {number[]} seats @param {number} from  seats ordered starting left of `from` */
function rotate(seats, from) {
  const s = [...seats].sort((a, b) => a - b);
  return [...s.filter(k => k > from), ...s.filter(k => k <= from)];
}

/** Collect every staged coin into side pots by contribution level. @param {any} s */
function buildPots(s) {
  const put = s.dealtIn.map((/** @type {number} */ k) => ({ k, n: val(s.players[k].staged) })).filter((/** @type {any} */ x) => x.n > 0);
  const levels = [...new Set(put.filter((/** @type {any} */ x) => !s.players[x.k].folded).map((/** @type {any} */ x) => x.n))].sort((a, b) => /** @type {number} */ (a) - /** @type {number} */ (b));
  let prev = 0;
  for (const lv of /** @type {number[]} */ (levels)) {
    let amount = 0; /** @type {number[]} */ const seats = [];
    for (const x of put) { const take = Math.max(0, Math.min(x.n, lv) - prev); amount += take; if (x.n >= lv && !s.players[x.k].folded) seats.push(x.k); }
    if (amount > 0) s.pots.push({ amount, coins: toCoins(amount), seats });
    prev = lv;
  }
  // chips above the top level of live players (folded players put in more than any live one): into the last pot
  const rest = put.reduce((a, x) => a + Math.max(0, x.n - prev), 0);
  if (rest > 0) {
    if (s.pots.length) { const last = s.pots[s.pots.length - 1]; last.amount += rest; last.coins = toCoins(last.amount); } else {
      const seats = s.dealtIn.filter((/** @type {number} */ k) => !s.players[k].folded);
      s.pots.push({ amount: rest, coins: toCoins(rest), seats });
    }
  }
  for (const k of s.dealtIn) s.players[k].staged = ZERO();
}

export const scripted = Object.freeze({ name: 'scripted', poker, pile, ledger, currency: { toCoins, coinsValue } });

/** The engine built from lane A1's real modules, once they are no longer stand-ins. */
export const real = Object.freeze({
  name: 'poker.js',
  poker: { ...realPoker, abortHand: (/** @type {any} */ h) => realPoker.step(h, { type: 'abort' }) },
  pile: realPile,
  ledger: realLedger,
  currency: realCurrency,
});

/** @returns {typeof scripted | typeof real} */
export function pickEngine() {
  return realPoker.STAND_IN || realPile.STAND_IN || realLedger.STAND_IN || realCurrency.STAND_IN ? scripted : real;
}
export const engine = pickEngine();
/** The money invariant on a flow state (the engine's own check, if it has one, runs too). @param {any} game */
export function checkMoney(game) { return moneyCheck(game, engine); }
export default engine;
