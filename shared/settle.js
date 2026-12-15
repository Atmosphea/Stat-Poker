// @ts-check
/**
 * Settle-up maths (the owner, money.md "Settle-up maths"). OWNER: lane A1. Pure; no DOM. The app never
 * moves money: these are the lines printed on the settle-up screen.
 *
 * Dollars = Knuts × 2500 ÷ 493 cents. Results are rounded by largest remainder (ties to the lower
 * seat) so they total exactly $0.00; all three answers then pay each player exactly their result.
 */
import { CENTS_PER_GALLEON, KNUTS } from './config.js';

/** @typedef {{seat: number, name: string, bought: number, final: number}} PlayerTotal  Knuts */
/** @typedef {{seat: number, knuts: number, cents: number}} Result  final − bought; cents by largest remainder (they total exactly 0) */
/** @typedef {{from: number, to: number, cents: number}} Payment */
/**
 * @typedef {object} Settlement
 * @property {Result[]} results
 * @property {Payment[]} fewest        at most n − 1 payments (largest debtor against largest creditor)
 * @property {Payment[]} playerToPlayer from the ledger's provenance, each pair netted to one payment
 * @property {Payment[]} throughHost   the host pays each player their final holdings
 * @property {number} host
 */

const DEN = KNUTS.G;

/**
 * Round Knut amounts to whole cents so they sum to `targetSum` exactly (largest remainder).
 * @param {number[]} knuts @param {number} targetSum @returns {number[]}
 */
function roundCents(knuts, targetSum) {
  const base = knuts.map(k => { const num = k * CENTS_PER_GALLEON, q = Math.floor(num / DEN); return { q, r: num - q * DEN }; });
  let diff = targetSum - base.reduce((a, b) => a + b.q, 0);
  const order = base.map((b, i) => ({ i, r: b.r })).sort((a, b) => b.r - a.r || a.i - b.i);
  const out = base.map(b => b.q);
  if (diff < 0 || diff > out.length) throw new RangeError('cannot round these results to the cent');
  for (let j = 0; diff > 0; j++, diff--) out[order[j].i]++;
  return out;
}

/**
 * Each player's result in Knuts and in cents (Knuts × 2500 ÷ 493, largest remainder so the total is 0).
 * @param {PlayerTotal[]} players @returns {Result[]}
 */
export function results(players) {
  const knuts = players.map(p => p.final - p.bought);
  if (knuts.some(k => !Number.isSafeInteger(k))) throw new RangeError('bought and final must be whole Knuts');
  if (knuts.reduce((a, b) => a + b, 0) !== 0) throw new RangeError('results do not total zero: the table lost or gained Knuts');
  const cents = roundCents(knuts, 0);
  return players.map((p, i) => ({ seat: p.seat, knuts: knuts[i], cents: cents[i] }));
}

/**
 * Fewest payments: repeatedly the largest debtor pays the largest creditor (ties to the lower seat).
 * @param {Result[]} res @returns {Payment[]}
 */
export function fewestPayments(res) {
  const bal = res.map(r => ({ seat: r.seat, c: r.cents })).sort((a, b) => a.seat - b.seat);
  /** @type {Payment[]} */ const out = [];
  for (;;) {
    let d = null, c = null;
    for (const b of bal) {
      if (b.c < 0 && (!d || b.c < d.c)) d = b;
      if (b.c > 0 && (!c || b.c > c.c)) c = b;
    }
    if (!d || !c) break;
    const x = Math.min(-d.c, c.c);
    out.push({ from: d.seat, to: c.seat, cents: x });
    d.c += x; c.c -= x;
  }
  return out;
}

/**
 * Player to player, from the ledger: the money of seat j that seat i holds at the end is owed by j
 * to i. Each pair is netted to one payment. Pair amounts are rounded to cents, then nudged by a cent
 * or so (along existing payments first) so every player's net equals their result exactly.
 * @param {import('./ledger.js').LedgerState} ledger @param {PlayerTotal[]} players @returns {Payment[]}
 */
export function playerToPlayer(ledger, players) {
  const res = results(players), target = new Map(res.map(r => [r.seat, r.cents]));
  const seats = players.map(p => p.seat).sort((a, b) => a - b);
  const key = (/** @type {number} */ a, /** @type {number} */ b) => (a < b ? `${a},${b}` : `${b},${a}`);
  // Net each pair in Knuts first (positive: the lower seat receives from the higher), then round once per pair.
  /** @type {Map<string, number>} */ const knutNet = new Map();
  for (const i of seats) {
    for (const [o, v] of Object.entries(ledger.holdings[`towers:${i}`] ?? {})) {
      const j = +o;
      if (j === i || !v) continue;
      const k = key(i, j);
      knutNet.set(k, (knutNet.get(k) ?? 0) + (i < j ? v : -v));
    }
  }
  /** @type {Map<string, number>} */ const net = new Map(); // "lo,hi" → cents lo receives from hi (negative: lo pays hi)
  for (const [k, kn] of knutNet) net.set(k, Math.round(kn * CENTS_PER_GALLEON / DEN));
  /** @type {Map<number, number>} */ const got = new Map(seats.map(s => [s, 0]));
  const recompute = () => {
    got.forEach((_, s) => got.set(s, 0));
    for (const [k, c] of net) { const [lo, hi] = k.split(',').map(Number); got.set(lo, (got.get(lo) ?? 0) + c); got.set(hi, (got.get(hi) ?? 0) - c); }
  };
  recompute();
  for (let guard = 0; guard < 100000; guard++) {
    const need = seats.filter(s => (target.get(s) ?? 0) - (got.get(s) ?? 0) > 0), over = seats.filter(s => (target.get(s) ?? 0) - (got.get(s) ?? 0) < 0);
    if (!need.length || !over.length) break;
    let pick = null;
    for (const p of need) for (const q of over) if (net.has(key(p, q))) { pick ??= [p, q]; }
    pick ??= [need[0], over[0]];
    const [p, q] = pick, k = key(p, q);
    net.set(k, (net.get(k) ?? 0) + (p < q ? 1 : -1)); // q pays p one more cent
    recompute();
  }
  /** @type {Payment[]} */ const out = [];
  for (const [k, c] of [...net].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))) {
    const [lo, hi] = k.split(',').map(Number);
    if (c > 0) out.push({ from: hi, to: lo, cents: c }); else if (c < 0) out.push({ from: lo, to: hi, cents: -c });
  }
  return out;
}

/**
 * Through the host: everyone paid the host their buy-ins and rebuys, so the host pays each player
 * their final holdings (their result plus what they paid in). Lines of $0.00 are left out.
 * @param {PlayerTotal[]} players @param {number} host @returns {Payment[]}
 */
export function throughHost(players, host) {
  const res = results(players);
  /** @type {Payment[]} */ const out = [];
  [...players].sort((a, b) => a.seat - b.seat).forEach(p => {
    if (p.seat === host) return;
    const paidIn = Math.round(p.bought * CENTS_PER_GALLEON / DEN);
    const cents = res.find(r => r.seat === p.seat).cents + paidIn;
    if (cents > 0) out.push({ from: host, to: p.seat, cents });
  });
  return out;
}

/**
 * All three answers.
 * @param {{players: PlayerTotal[], host: number, ledger: import('./ledger.js').LedgerState}} o @returns {Settlement}
 */
export function settle(o) {
  return { results: results(o.players), fewest: fewestPayments(results(o.players)), playerToPlayer: playerToPlayer(o.ledger, o.players), throughHost: throughHost(o.players, o.host), host: o.host };
}

/**
 * One screen line: "ANA PAYS BEN $12.40".
 * @param {Payment} p @param {Record<number, string>} names @returns {string}
 */
export function formatLine(p, names) {
  const d = (p.cents / 100).toFixed(2);
  return `${String(names[p.from]).toUpperCase()} PAYS ${String(names[p.to]).toUpperCase()} $${d}`;
}

/** "+$12.47", "−$12.47", "$0.00". @param {number} cents */
export function formatResult(cents) {
  if (cents === 0) return '$0.00';
  return `${cents > 0 ? '+' : '−'}$${(Math.abs(cents) / 100).toFixed(2)}`;
}

const settleApi = { results, fewestPayments, playerToPlayer, throughHost, settle, formatLine, formatResult };
export default settleApi;
