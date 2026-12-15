// @ts-check
/**
 * Coins → towers (the owner, table.md "Towers: Galleons, Sickles and Knuts stand in towers of up to 20";
 * shared/config.js TOWER_MAX_COINS, TOWERS_MAX). Pure, so the unit tests run it. Lane A4.
 *
 * Each tower holds one kind. Kinds are laid out largest first (G, S, K), filling the layout's tower
 * slots near row first. If the coins need more than six towers, the extra coins stand on the last
 * tower of their kind (taller than 20) rather than spilling off the installation.
 */
import { TOWER_MAX_COINS, TOWERS_MAX } from '../../shared/config.js';

/** @typedef {'G'|'S'|'K'} Kind */

/**
 * @param {{G: number, S: number, K: number}} coins
 * @param {{max?: number, towers?: number}} [o]
 * @returns {{kind: Kind, count: number}[]}  one entry per tower, in slot order
 */
export function splitTowers(coins, o = {}) {
  const max = o.max ?? TOWER_MAX_COINS, slots = o.towers ?? TOWERS_MAX;
  /** @type {Kind[]} */
  const kinds = ['G', 'S', 'K'];
  const need = kinds.map(k => ({ k, n: Math.max(0, Math.floor(coins?.[k] ?? 0)) })).filter(x => x.n > 0);
  // towers each kind wants, then trim the largest wants until they fit (every kind keeps ≥ 1)
  const want = need.map(x => Math.ceil(x.n / max));
  while (want.reduce((a, b) => a + b, 0) > slots) {
    let i = 0;
    for (let j = 1; j < want.length; j++) if (want[j] > want[i]) i = j;
    if (want[i] <= 1) break;
    want[i]--;
  }
  /** @type {{kind: Kind, count: number}[]} */
  const out = [];
  need.forEach((x, i) => {
    const t = Math.max(1, want[i]);
    let left = x.n;
    for (let k = 0; k < t; k++) {
      const c = k === t - 1 ? left : Math.min(max, left);
      out.push({ kind: x.k, count: c });
      left -= c;
    }
  });
  return out.slice(0, Math.max(slots, out.length));
}
