// @ts-check
/**
 * Pure helpers for the end of the game (lane B3, b3-show.md items 8 and 9). No DOM, no three.js:
 * unit/b3/ drives these with plain data.
 *
 *   handsFromLog(log)            each hand's money from the game events: who paid in, who got what
 *   transfersOf(hand)            a hand's money as from → to transfers (losers to winners, pro rata)
 *   replayBeats(log, names, max) the replay: hands grouped into at most `max` beats, each with its
 *                                transfers and one caption line ("Hand 7: Ana's 3 G went to Ben")
 *   settleView(settle, names)    the settle-up screen's three answers as lines, and the results
 *   plainText(lines)             what Copy all puts on the clipboard: exactly those lines
 */
import { formatLine, formatResult } from '../../../shared/settle.js';
import { format, coinsValue } from '../../../shared/currency.js';

/** @typedef {{n?: number, e: string, d: any}} LogEntry */
/** @typedef {{hand: number, paid: Record<number, number>, got: Record<number, number>}} HandMoney */
/** @typedef {{from: number, to: number, knuts: number}} Transfer */

/** @param {any} c */
const knutsOf = c => (c && typeof c === 'object' ? coinsValue({ G: c.G ?? 0, S: c.S ?? 0, K: c.K ?? 0 }) : 0);

/**
 * Each hand's money, from the event log: antes and bets in (less any change handed back), pot
 * shares out. Hands with no payout (an aborted hand: antes went back) are left out.
 * @param {LogEntry[]} log @returns {HandMoney[]}
 */
export function handsFromLog(log) {
  /** @type {HandMoney[]} */ const out = [];
  /** @type {HandMoney|null} */ let cur = null;
  for (const ev of log ?? []) {
    const d = ev.d ?? {};
    switch (ev.e) {
      case 'handStart': cur = { hand: d.hand ?? (out.length + 1), paid: {}, got: {} }; break;
      case 'ante': if (cur) cur.paid[d.seat] = (cur.paid[d.seat] ?? 0) + (d.knuts ?? knutsOf(d.coins)); break;
      case 'action': if (cur && d.paid) cur.paid[d.seat] = (cur.paid[d.seat] ?? 0) + d.paid; break;
      case 'change': if (cur) cur.paid[d.seat] = (cur.paid[d.seat] ?? 0) - knutsOf(d.coins); break;
      case 'payout':
        if (!cur) break;
        for (const p of d.pots ?? []) (p.winners ?? []).forEach((/** @type {number} */ w, /** @type {number} */ i) => { cur.got[w] = (cur.got[w] ?? 0) + (p.shares?.[i] ?? 0); });
        out.push(cur); cur = null;
        break;
      default: break;
    }
  }
  return out;
}

/**
 * A hand's money as transfers: every seat that lost (paid more than it got) sends to every seat
 * that won, in proportion to the winnings; whole Knuts, largest remainder, so it adds up exactly.
 * @param {HandMoney} h @returns {Transfer[]}
 */
export function transfersOf(h) {
  const seats = [...new Set([...Object.keys(h.paid), ...Object.keys(h.got)].map(Number))].sort((a, b) => a - b);
  const net = seats.map(s => ({ seat: s, k: (h.got[s] ?? 0) - (h.paid[s] ?? 0) }));
  const losers = net.filter(x => x.k < 0), winners = net.filter(x => x.k > 0);
  const won = winners.reduce((a, b) => a + b.k, 0);
  /** @type {Transfer[]} */ const out = [];
  if (!won) return out;
  for (const l of losers) {
    const lost = -l.k;
    const raw = winners.map(w => ({ to: w.seat, exact: lost * w.k / won }));
    const base = raw.map(r => Math.floor(r.exact));
    let short = lost - base.reduce((a, b) => a + b, 0);
    raw.map((r, i) => ({ i, r: r.exact - base[i] })).sort((a, b) => b.r - a.r || a.i - b.i).forEach(({ i }) => { if (short > 0) { base[i]++; short--; } });
    raw.forEach((r, i) => { if (base[i] > 0) out.push({ from: l.seat, to: r.to, knuts: base[i] }); });
  }
  return out;
}

/** Sum transfers by (from, to). @param {Transfer[]} list @returns {Transfer[]} */
function mergeTransfers(list) {
  /** @type {Map<string, Transfer>} */ const m = new Map();
  for (const t of list) {
    const k = `${t.from}>${t.to}`;
    const x = m.get(k);
    if (x) x.knuts += t.knuts; else m.set(k, { ...t });
  }
  return [...m.values()].sort((a, b) => b.knuts - a.knuts || a.from - b.from || a.to - b.to);
}

/**
 * The replay's beats: hands grouped into at most `max` beats (long games merge neighbouring hands
 * evenly), each beat's transfers summed per pair, and one caption line.
 * @param {LogEntry[]} log @param {Record<number, string>} names @param {number} [max]
 * @returns {{hands: [number, number], transfers: Transfer[], caption: string}[]}
 */
export function replayBeats(log, names, max = 12) {
  const hands = handsFromLog(log);
  if (!hands.length) return [];
  const per = Math.ceil(hands.length / Math.max(1, max));
  const out = [];
  for (let i = 0; i < hands.length; i += per) {
    const group = hands.slice(i, i + per);
    const transfers = mergeTransfers(group.flatMap(transfersOf));
    const range = /** @type {[number, number]} */ ([group[0].hand, group[group.length - 1].hand]);
    out.push({ hands: range, transfers, caption: caption(range, transfers, names) });
  }
  return out;
}

/**
 * "Hand 7: Ana's 3 G went to Ben" (the biggest transfer), "… and 2 more", "Hands 3–5: …",
 * "Hand 4: nothing changed hands" (a void-only or a returned hand).
 * @param {[number, number]} range @param {Transfer[]} transfers @param {Record<number, string>} names
 */
export function caption(range, transfers, names) {
  const head = range[0] === range[1] ? `Hand ${range[0]}` : `Hands ${range[0]}–${range[1]}`;
  if (!transfers.length) return `${head}: nothing changed hands`;
  const t = transfers[0];
  const nm = (/** @type {number} */ s) => names[s] ?? `Seat ${s + 1}`;
  const more = transfers.length > 1 ? `, and ${transfers.length - 1} more` : '';
  return `${head}: ${nm(t.from)}'s ${format(t.knuts)} went to ${nm(t.to)}${more}`;
}

/** The three answers, in the order the tabs show them. */
export const TABS = /** @type {const} */ ([
  { key: 'fewest', label: 'Fewest payments' },
  { key: 'playerToPlayer', label: 'Player to player' },
  { key: 'throughHost', label: 'Through the host' },
]);

/**
 * The settle-up screen's lines and results, from shared/settle.js's output (the server's).
 * @param {any} settle @param {Record<number, string>} names
 * @returns {{tabs: Record<string, string[]>, results: {seat: number, name: string, cents: number, text: string, sign: 1|0|-1}[], host: number|null}}
 */
export function settleView(settle, names) {
  /** @type {Record<string, string[]>} */ const tabs = {};
  for (const t of TABS) tabs[t.key] = (settle?.[t.key] ?? []).filter((/** @type {any} */ p) => p && p.cents > 0).map((/** @type {any} */ p) => formatLine(p, nameMap(names, p)));
  const results = (settle?.results ?? []).map((/** @type {any} */ r) => ({
    seat: r.seat, name: names[r.seat] ?? `Seat ${r.seat + 1}`, cents: r.cents, text: formatResult(r.cents),
    sign: /** @type {1|0|-1} */ (r.cents > 0 ? 1 : r.cents < 0 ? -1 : 0),
  }));
  return { tabs, results, host: settle?.host ?? null };
}
/** names with a fallback for seats nobody named @param {Record<number, string>} names @param {{from: number, to: number}} p */
function nameMap(names, p) { return { ...names, [p.from]: names[p.from] ?? `Seat ${p.from + 1}`, [p.to]: names[p.to] ?? `Seat ${p.to + 1}` }; }

/** What Copy all copies: exactly the lines shown, one per line. @param {string[]} lines */
export const plainText = lines => lines.join('\n');

/** The footer line (money.md "The settle-up screen"). */
export const FOOTER = "Stat Poker doesn't move money. Settle up however your table agrees.";
