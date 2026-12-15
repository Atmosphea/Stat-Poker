// @ts-check
/**
 * Money provenance and the money invariant (the owner, money.md "Player to player"; global-rules.md
 * "Money invariant"). OWNER: lane A1. Pure, serialisable; no DOM.
 *
 * Every holding (a seat's towers, a seat's staged coins, each pot) is a map origin seat → Knuts.
 * Moving X Knuts takes from each origin in proportion (largest remainder; ties by seat order).
 * Every function returns a new state; the argument is never changed.
 */

/** @typedef {{kind: 'towers', seat: number} | {kind: 'staged', seat: number} | {kind: 'pot', pot: number}} Holder */
/** @typedef {{hand: number, from: Holder | null, to: Holder, knuts: number, kind: 'buyIn'|'rebuy'|'ante'|'bet'|'change'|'win'|'return'}} Transfer  from null = new money */
/**
 * @typedef {object} LedgerState
 * @property {Record<string, Record<number, number>>} holdings   holderKey(h) → origin seat → Knuts
 * @property {Record<number, number>} bought                     seat → buy-ins + rebuys, Knuts
 * @property {Transfer[]} log                                    every transfer, for the replay
 */

/** A holder's map key: 'towers:2', 'staged:2', 'pot:0'. @param {Holder} h */
export function holderKey(h) { return h.kind === 'pot' ? `pot:${h.pot}` : `${h.kind}:${h.seat}`; }

/** An empty ledger. @returns {LedgerState} */
export function createLedger() { return { holdings: {}, bought: {}, log: [] }; }

const isKnuts = (/** @type {any} */ n) => Number.isSafeInteger(n) && n >= 0;

/**
 * New money into a seat's towers: the buy-in, or a rebuy (one per bust, between hands).
 * @param {LedgerState} state @param {number} seat @param {number} knuts @param {'buyIn'|'rebuy'} kind @param {number} [hand]
 * @returns {LedgerState}
 */
export function buyIn(state, seat, knuts, kind, hand = 0) {
  if (!isKnuts(knuts) || knuts === 0) throw new RangeError(`a ${kind} must be a positive whole number of Knuts (got ${knuts})`);
  if (kind !== 'buyIn' && kind !== 'rebuy') throw new RangeError(`unknown kind ${kind}`);
  const to = { kind: /** @type {'towers'} */ ('towers'), seat };
  const key = holderKey(to), cur = state.holdings[key] ?? {};
  return {
    holdings: { ...state.holdings, [key]: { ...cur, [seat]: (cur[seat] ?? 0) + knuts } },
    bought: { ...state.bought, [seat]: (state.bought[seat] ?? 0) + knuts },
    log: [...state.log, { hand, from: null, to, knuts, kind }],
  };
}

/**
 * Take `knuts` out of a holding, origin by origin in proportion (largest remainder; ties go to the
 * lower seat). @param {Record<number, number>} map @param {number} knuts
 * @returns {Record<number, number>} what is taken, by origin
 */
export function proportional(map, knuts) {
  const seats = Object.keys(map).map(Number).sort((a, b) => a - b);
  const total = seats.reduce((a, s) => a + map[s], 0);
  if (knuts > total) throw new RangeError(`cannot take ${knuts} from ${total}`);
  /** @type {Record<number, number>} */ const take = {};
  if (total === 0) return take;
  const rem = [];
  let given = 0;
  for (const s of seats) {
    const raw = knuts * map[s], q = Math.floor(raw / total);
    take[s] = q; given += q; rem.push({ s, r: raw - q * total });
  }
  rem.sort((a, b) => b.r - a.r || a.s - b.s);
  for (let i = 0; given < knuts; i++, given++) take[rem[i].s]++;
  return take;
}

/**
 * Move Knuts between holders, origins in proportion. Logged as one Transfer.
 * @param {LedgerState} state @param {Holder} from @param {Holder} to @param {number} knuts
 * @param {{hand: number, kind: Transfer['kind']}} meta @returns {LedgerState}
 */
export function move(state, from, to, knuts, meta) {
  if (!isKnuts(knuts)) throw new RangeError(`cannot move ${knuts} Knuts`);
  const kf = holderKey(from), kt = holderKey(to);
  if (knuts === 0 || kf === kt) return state;
  const src = state.holdings[kf] ?? {};
  const have = Object.values(src).reduce((a, b) => a + b, 0);
  if (knuts > have) throw new RangeError(`${kf} holds ${have} Knuts, cannot move ${knuts}`);
  const take = proportional(src, knuts);
  const nf = { ...src }, nt = { ...(state.holdings[kt] ?? {}) };
  for (const s of Object.keys(take).map(Number)) {
    if (!take[s]) continue;
    nf[s] -= take[s]; if (nf[s] === 0) delete nf[s];
    nt[s] = (nt[s] ?? 0) + take[s];
  }
  return { ...state, holdings: { ...state.holdings, [kf]: nf, [kt]: nt }, log: [...state.log, { hand: meta.hand, from, to, knuts, kind: meta.kind }] };
}

/** Total Knuts in a holder. @param {LedgerState} state @param {Holder} h @returns {number} */
export function holding(state, h) {
  return Object.values(state.holdings[holderKey(h)] ?? {}).reduce((a, b) => a + b, 0);
}

/** A holder's origins (seat → Knuts). @param {LedgerState} state @param {Holder} h @returns {Record<number, number>} */
export function origins(state, h) { return { ...(state.holdings[holderKey(h)] ?? {}) }; }

/**
 * The money invariant, checked after every server event: towers + staged + pots = all buy-ins and
 * rebuys, to the Knut; each holding's origins add up to the holding; each origin's total across the
 * table equals that player's buy-ins and rebuys. `coins` (optional) are the Knuts the game
 * state holds by holder, checked against the ledger's.
 * @param {LedgerState} state
 * @param {{towers?: Record<number, number>, staged?: Record<number, number>, pots?: number[]}} [coins]  Knuts by holder from the game state
 * @returns {{ok: boolean, errors: string[]}}
 */
export function checkInvariant(state, coins) {
  /** @type {string[]} */ const errors = [];
  /** @type {Record<number, number>} */ const byOrigin = {};
  let total = 0;
  for (const [key, map] of Object.entries(state.holdings)) {
    for (const [o, v] of Object.entries(map)) {
      if (!Number.isSafeInteger(v) || v < 0) errors.push(`${key} holds ${v} Knuts of seat ${o}'s money`);
      byOrigin[+o] = (byOrigin[+o] ?? 0) + v; total += v;
    }
  }
  const bought = Object.entries(state.bought).reduce((a, [, v]) => a + v, 0);
  if (total !== bought) errors.push(`holdings total ${total} Knuts but ${bought} were bought in`);
  for (const s of new Set([...Object.keys(byOrigin), ...Object.keys(state.bought)].map(Number))) {
    if ((byOrigin[s] ?? 0) !== (state.bought[s] ?? 0)) errors.push(`seat ${s}'s money totals ${byOrigin[s] ?? 0} Knuts but they bought ${state.bought[s] ?? 0}`);
  }
  /** @type {Record<number, number>} */ const logged = {};
  for (const t of state.log) if (t.from === null && t.to.kind === 'towers') logged[t.to.seat] = (logged[t.to.seat] ?? 0) + t.knuts;
  for (const s of new Set([...Object.keys(logged), ...Object.keys(state.bought)].map(Number))) {
    if ((logged[s] ?? 0) !== (state.bought[s] ?? 0)) errors.push(`seat ${s}'s log shows ${logged[s] ?? 0} bought but the ledger says ${state.bought[s] ?? 0}`);
  }
  if (coins) {
    for (const [s, v] of Object.entries(coins.towers ?? {})) if (holding(state, { kind: 'towers', seat: +s }) !== v) errors.push(`seat ${s}'s towers hold ${v} Knuts of coins but the ledger says ${holding(state, { kind: 'towers', seat: +s })}`);
    for (const [s, v] of Object.entries(coins.staged ?? {})) if (holding(state, { kind: 'staged', seat: +s }) !== v) errors.push(`seat ${s}'s staged coins are ${v} Knuts but the ledger says ${holding(state, { kind: 'staged', seat: +s })}`);
    (coins.pots ?? []).forEach((v, i) => { if (holding(state, { kind: 'pot', pot: i }) !== v) errors.push(`pot ${i} holds ${v} Knuts of coins but the ledger says ${holding(state, { kind: 'pot', pot: i })}`); });
    const known = new Set([...Object.keys(coins.towers ?? {}).map(s => `towers:${s}`), ...Object.keys(coins.staged ?? {}).map(s => `staged:${s}`), ...(coins.pots ?? []).map((_, i) => `pot:${i}`)]);
    for (const key of Object.keys(state.holdings)) {
      if (known.has(key)) continue;
      if (key.startsWith('towers:') && !coins.towers) continue;
      if (key.startsWith('staged:') && !coins.staged) continue;
      if (key.startsWith('pot:') && !coins.pots) continue;
      if (key.startsWith('towers:') && coins.towers) continue; // seats not in this hand keep their own towers
      if (Object.values(state.holdings[key]).some(v => v > 0)) errors.push(`${key} holds money the game state does not show`);
    }
  }
  return { ok: errors.length === 0, errors };
}

const ledger = { holderKey, createLedger, buyIn, move, holding, origins, checkInvariant, proportional };
export default ledger;
