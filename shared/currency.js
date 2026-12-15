// @ts-check
/**
 * Coins and Knuts (the owner, money.md). OWNER: lane A1. Pure code, no DOM.
 *
 * Money is always whole Knuts on the server; dollars only on the settle-up screen.
 */
import { KNUTS, BUY_INS, CENTS_PER_GALLEON } from './config.js';

/** @typedef {{G: number, S: number, K: number}} Coins  counts by kind */

/** Knut value of each coin kind (from shared/config.js). */
export { KNUTS };

/** @param {number} n @param {string} what */
function whole(n, what) {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`${what} must be a whole number of Knuts, 0 or more (got ${n})`);
}

/**
 * Value of a set of coins.
 * @param {Coins} coins @returns {number} Knuts
 */
export function coinsValue(coins) {
  return coins.G * KNUTS.G + coins.S * KNUTS.S + coins.K * KNUTS.K;
}

/**
 * The fewest coins worth `knuts`, largest first.
 * @param {number} knuts  a whole number ≥ 0 @returns {Coins}
 */
export function toCoins(knuts) {
  whole(knuts, 'toCoins');
  const G = Math.floor(knuts / KNUTS.G), r = knuts - G * KNUTS.G, S = Math.floor(r / KNUTS.S);
  return { G, S, K: r - S * KNUTS.S };
}

/**
 * The coins dealt for a buy-in (the buy-in chart): one Galleon always comes as 15 S and 58 K.
 * @param {number} galleons  1, 2, 4 or 8 @returns {Coins}
 */
export function buyInCoins(galleons) {
  const row = BUY_INS.find(b => b.galleons === galleons);
  if (!row) throw new RangeError(`no buy-in of ${galleons} Galleons`);
  return { ...row.coins };
}

/**
 * "1 G 2 S 4 K" (zero kinds left out; "0 K" for nothing).
 * @param {number} knuts @returns {string}
 */
export function format(knuts) {
  const c = toCoins(knuts);
  const parts = [c.G && `${c.G} G`, c.S && `${c.S} S`, c.K && `${c.K} K`].filter(Boolean);
  return parts.length ? parts.join(' ') : '0 K';
}

/**
 * Exact cents as a fraction (Knuts × 2500 ÷ 493), kept unrounded until settle.js rounds.
 * Negative Knuts (a loss) are fine here.
 * @param {number} knuts @returns {{num: number, den: number}}  cents = num / den
 */
export function toCents(knuts) {
  if (!Number.isSafeInteger(knuts)) throw new RangeError(`toCents needs a whole number of Knuts (got ${knuts})`);
  return { num: knuts * CENTS_PER_GALLEON, den: KNUTS.G };
}

/**
 * Pay `knuts` out of `coins`: the coins handed over and the change given back, from an unlimited
 * bank, so value(used) − value(change) === knuts exactly. Chooses the subset of `coins` that
 * overpays least (exact when possible), then the fewest coins. Never uses more of a kind than
 * `coins` holds; throws a RangeError when value(coins) < knuts.
 * @param {Coins} coins @param {number} knuts @returns {{used: Coins, change: Coins}}
 */
export function pay(coins, knuts) {
  whole(knuts, 'pay');
  if (coinsValue(coins) < knuts) throw new RangeError(`cannot pay ${knuts} Knuts from ${coinsValue(coins)}`);
  let best = null, bestOver = Infinity, bestCount = Infinity;
  const gMax = Math.min(coins.G, Math.ceil(knuts / KNUTS.G));
  for (let g = 0; g <= gMax; g++) {
    const sMax = Math.min(coins.S, Math.ceil(Math.max(0, knuts - g * KNUTS.G) / KNUTS.S));
    for (let s = 0; s <= sMax; s++) {
      const rest = knuts - g * KNUTS.G - s * KNUTS.S;
      const k = rest > 0 ? rest : 0;
      if (k > coins.K) continue;
      const over = g * KNUTS.G + s * KNUTS.S + k - knuts, count = g + s + k;
      if (over < bestOver || (over === bestOver && count < bestCount)) { best = { G: g, S: s, K: k }; bestOver = over; bestCount = count; }
    }
  }
  if (!best) throw new RangeError(`cannot pay ${knuts} Knuts from these coins`); // unreachable: value(coins) ≥ knuts
  return { used: best, change: toCoins(bestOver) };
}

const currency = { KNUTS, coinsValue, toCoins, buyInCoins, format, toCents, pay };
export default currency;
