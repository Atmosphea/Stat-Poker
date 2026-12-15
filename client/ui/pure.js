// @ts-check
/**
 * Lane B1's pure helpers (no DOM, no three.js), so node --test can check them (unit/b1/).
 */
import { MATS, BACKGROUNDS, MODES } from '../../shared/config.js';

/**
 * The leading option of each vote: most votes wins; a tie goes to the host's vote when it is among
 * the tied options, else the chart's order (the server's rule, shared/flow.js `leaders`).
 * @param {{mat: Record<string, number>, background: Record<string, number>, mode: Record<string, number>}} votes
 * @param {{mat?: string, background?: string, mode?: string}|null} [host]  the host's own votes
 * @returns {{mat: string, background: string, mode: string}}
 */
export function leaders(votes, host = null) {
  /** @type {any} */ const out = {};
  for (const [key, opts] of /** @type {const} */ ([['mat', MATS], ['background', BACKGROUNDS], ['mode', MODES]])) {
    const t = votes?.[key] ?? {};
    const top = Math.max(0, ...opts.map(o => t[o] ?? 0));
    const tied = opts.filter(o => (t[o] ?? 0) === top);
    const h = host?.[key];
    out[key] = tied.length > 1 && h && tied.includes(h) ? h : tied[0];
  }
  return out;
}

/**
 * The preview while your own ante-up prompt is up: the tallies plus your current choice, which
 * breaks a tie (it is the vote you are about to cast).
 * @param {any} votes @param {{mat: string, background: string, mode: string}} mine
 */
export function previewLeaders(votes, mine) {
  const plus = { mat: { ...votes?.mat }, background: { ...votes?.background }, mode: { ...votes?.mode } };
  for (const k of /** @type {const} */ (['mat', 'background', 'mode'])) plus[k][mine[k]] = (plus[k][mine[k]] ?? 0) + 1;
  return leaders(plus, mine);
}

/**
 * The file picker's `accept` attribute: the adapter's extensions, or nothing (every file) when they
 * cannot match the real save. Stardew's save has no extension at all (requests/a3.md).
 * @param {{id: string, accepts: string[]}|null|undefined} adapter @returns {string}
 */
export function acceptFor(adapter) {
  if (!adapter || adapter.id === 'stardew') return '';
  const ok = (adapter.accepts ?? []).filter(e => typeof e === 'string' && /^\.[A-Za-z0-9]+$/.test(e));
  return ok.length ? ok.join(',') : '';
}

/**
 * Towers a coin set stands in: up to 20 coins to a tower, galleons then sickles then knuts.
 * @param {{G: number, S: number, K: number}} coins @param {number} [max]
 * @returns {{kind: 'G'|'S'|'K', count: number}[]}
 */
export function towerChunks(coins, max = 20) {
  /** @type {{kind: 'G'|'S'|'K', count: number}[]} */ const out = [];
  for (const kind of /** @type {const} */ (['G', 'S', 'K'])) {
    let left = coins?.[kind] ?? 0;
    while (left > 0) { const c = Math.min(max, left); out.push({ kind, count: c }); left -= c; }
  }
  return out;
}

/**
 * The coin set standing after the first `k` towers of `towerChunks`.
 * @param {{kind: 'G'|'S'|'K', count: number}[]} chunks @param {number} k
 */
export function coinsAfter(chunks, k) {
  const c = { G: 0, S: 0, K: 0 };
  for (let i = 0; i < Math.min(k, chunks.length); i++) c[chunks[i].kind] += chunks[i].count;
  return c;
}

/**
 * Whole seconds left on the countdown, as shown (10 … 1), and 0 at the end.
 * @param {number} endsAt server ms @param {number} serverNow server ms
 */
export function secondsLeft(endsAt, serverNow) { return Math.max(0, Math.ceil((endsAt - serverNow) / 1000)); }

/**
 * Bowl energy as the countdown falls: rises from `from` to `to`.
 * @param {number} remainingMs @param {number} totalMs @param {number} [from] @param {number} [to]
 */
export function energyAt(remainingMs, totalMs, from = 0.15, to = 1) {
  const k = totalMs > 0 ? 1 - Math.max(0, Math.min(1, remainingMs / totalMs)) : 1;
  return from + (to - from) * k;
}

/** A beat's gain in dB: louder toward 1 (seconds 10 … 1). @param {number} seconds @param {number} total @param {number} from @param {number} to */
export function beatGainDb(seconds, total, from = -9, to = 0) {
  const k = total > 1 ? 1 - (Math.max(1, Math.min(total, seconds)) - 1) / (total - 1) : 1;
  return from + (to - from) * k;
}

/**
 * Which seats' ready state needs an animation: the snapshot says one thing, the table shows another.
 * @param {(boolean|undefined)[]} shown @param {({ready?: boolean, anted?: boolean}|null)[]} seats
 * @returns {{seat: number, on: boolean}[]}
 */
export function readyDiff(shown, seats) {
  /** @type {{seat: number, on: boolean}[]} */ const out = [];
  seats.forEach((s, i) => { const on = !!s?.ready; if (on !== !!shown[i]) out.push({ seat: i, on }); });
  return out;
}

/** How many stats a name search shows, in slices. @template T @param {T[]} rows @param {number} from @param {number} size */
export function slice(rows, from, size) { return rows.slice(from, from + size); }

/**
 * Filter a stat list by a search text (label or group, every word must match, case blind).
 * @param {{label: string, group: string}[]} stats @param {string} q
 */
export function searchStats(stats, q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return stats;
  return stats.filter(s => { const t = (s.label + ' ' + s.group).toLowerCase(); return words.every(w => t.includes(w)); });
}

/** A stat's value as the sheet shows it. @param {number} v @param {string} [unit] */
export function formatValue(v, unit = '') {
  const n = Number.isInteger(v) ? v.toLocaleString('en-US') : v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return unit ? `${n} ${unit}` : n;
}

/** The lobby code out of an address path: /t/ABC123 → 'ABC123'. @param {string} pathname */
export function codeFromPath(pathname) {
  const m = /^\/t\/([A-Za-z0-9]{4,12})\/?$/.exec(pathname);
  return m ? m[1].toUpperCase() : null;
}

/**
 * WP-03 I-17: the ONE rule for "you did not choose", in one wording everywhere (the ante-up paper and the
 * step between hands). The server's rule (shared/flow.js endAnteStep): no choice = as you were last hand.
 * @param {{wasIn: boolean, n: number|null}} o  wasIn: you played the last hand; n: seconds left, or null
 */
export function defaultLine({ wasIn, n }) {
  const when = n === null ? 'when the countdown ends' : `in ${n} second${n === 1 ? '' : 's'}`;
  return wasIn
    ? `If you do not choose ${when}, you stay in for the next hand.`
    : `If you do not choose ${when}, you sit this hand out and can ante up when it ends.`;
}
