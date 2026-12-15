// @ts-check
/**
 * Lane R1-U's pure card logic (no DOM): grouping by unit, filters, sorting, picks, error words.
 * node --test checks it (unit/wp01-u/).
 */
import UI from '../config/ui.js';

/** @typedef {{id: string, group: string, label: string, value: number, unit?: string}} Stat */

/**
 * Which unit group a stat belongs to (the owner, WP-01 item 8): Level, Hours and Meters by unit; Eaten, Built
 * and Crafted by the stat's words; everything else is one plain-number group.
 * @param {{id?: string, label?: string, unit?: string}} s
 */
export function groupOf(s) {
  const unit = String(s.unit ?? '').trim().toLowerCase();
  const text = `${s.label ?? ''} ${s.id ?? ''}`.toLowerCase();
  if (/^(lvl|level|levels)$/.test(unit)) return 'Level';
  if (/^(h|hr|hrs|hour|hours)$/.test(unit)) return 'Hours';
  if (/^(m|meter|meters|metre|metres|km|kilometers|kilometres)$/.test(unit)) return 'Meters';
  if (/\b(eaten|ate|eat)\b/.test(text)) return 'Eaten';
  if (/\b(built|builds?|building)\b/.test(text)) return 'Built';
  if (/\b(crafted|crafts?|crafting)\b/.test(text)) return 'Crafted';
  return 'Numbers';
}

/**
 * @param {Stat[]} stats
 * @param {{hideZeros?: boolean, highFirst?: boolean, pickedBefore?: boolean, before?: Set<string>, keep?: string}} f  keep: a stat shown whatever the filters (WP-09 136: the drawn one)
 * @returns {{name: string, stats: Stat[]}[]} non-empty groups in the configured order
 */
export function arrange(stats, f) {
  /** @type {Map<string, Stat[]>} */ const g = new Map(UI.groupOrder.map(n => [n, []]));
  for (const s of stats) {
    if (f.keep && s.id === f.keep) { g.get(groupOf(s))?.push(s); continue; }
    if (f.hideZeros && !s.value) continue;
    if (f.pickedBefore && !f.before?.has(s.id)) continue;
    g.get(groupOf(s))?.push(s);
  }
  const out = [];
  for (const [name, list] of g) {
    if (!list.length) continue;
    if (f.highFirst) list.sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
    out.push({ name, stats: list });
  }
  return out;
}

/**
 * A click adds a pick, never removes it; a double-click removes it. At the limit a click adds nothing.
 * @param {string[]} picks @param {string} id @param {number} max @param {'add'|'remove'} how
 * @returns {{picks: string[], changed: boolean, full: boolean}}
 */
export function togglePick(picks, id, max, how) {
  const has = picks.includes(id);
  if (how === 'remove') return has ? { picks: picks.filter(x => x !== id), changed: true, full: false } : { picks, changed: false, full: false };
  if (has) return { picks, changed: false, full: false };
  if (picks.length >= max) return { picks, changed: false, full: true };
  return { picks: [...picks, id], changed: true, full: false };
}

/**
 * "Pick for me": `n` stats at random from the non-zero ones (any if there are too few).
 * @param {Stat[]} stats @param {number} n @param {() => number} rnd
 */
export function pickForMe(stats, n, rnd) {
  const pool = stats.filter(s => s.value);
  const from = pool.length >= n ? pool : stats;
  const a = from.map(s => s.id);
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, n);
}

/** Stats picked before but not picked now: they keep a green outline (the owner, item 10). @param {Set<string>} before @param {string[]} picks */
export function removedPicks(before, picks) {
  const now = new Set(picks);
  return new Set([...before].filter(id => !now.has(id)));
}

/** The picks to start a hand with: last hand's, kept only where the stat is still on your sheet. @param {string[]} last @param {Stat[]} stats @param {number} n */
export function prefill(last, stats, n) {
  const ids = new Set(stats.map(s => s.id));
  const keep = (last ?? []).filter(id => ids.has(id));
  return keep.length === n ? keep : [];
}

/** Plain words for a join failure (the owner, item 1). @param {string} code @param {string} [fallback] */
export function joinMessage(code, fallback = '') {
  switch (code) {
    case 'no-table': return "That table doesn't exist.";
    case 'table-ended': return 'That table has ended.';
    case 'table-full': return 'That table is full.';
    case 'no-lobby': return "That table doesn't exist.";
    case 'lobby-full': return 'That table is full.';
    default: return fallback || 'Could not join that table.';
  }
}

/** The host sees who is in for the next round. @param {Record<string, boolean>|undefined} flags @param {Record<number, string>} names @param {number} host */
export function whoIsIn(flags, names, host) {
  const out = [];
  for (const [seat, name] of Object.entries(names)) {
    if (+seat === host) continue;
    out.push({ seat: +seat, name, on: !!flags?.[seat] });
  }
  return out;
}

/** An ante the host can set, as words: Knuts, then Sickles and Galleons (29 Knuts = 1 Sickle, 17 Sickles = 1 Galleon). @param {number} knuts */
export function anteWords(knuts) {
  const g = Math.floor(knuts / 493), s = Math.floor((knuts - g * 493) / 29), k = knuts - g * 493 - s * 29;
  const parts = [];
  if (g) parts.push(`${g} Galleon${g > 1 ? 's' : ''}`);
  if (s) parts.push(`${s} Sickle${s > 1 ? 's' : ''}`);
  if (k || !parts.length) parts.push(`${k} Knut${k === 1 ? '' : 's'}`);
  return parts.join(' ');
}

/**
 * WP-01 item 5: size and place the raised card so it never covers your coins.
 * Under the coins if there is room, else beside them (the wider free side).
 * @param {{w: number, h: number}} view @param {{x0: number, y0: number, x1: number, y1: number}|null} coins
 * @param {{maxW: number, hShare: number, minHShare: number, pad: number}} o
 * @returns {{w: number, h: number, cx: number}} height and width in px, centre x in px
 */
export function fitCard(view, coins, o) {
  const w0 = Math.min(o.maxW, view.w - 24), h0 = Math.round(view.h * o.hShare);
  const cx0 = 12 + w0 / 2; // WP-03 I-20: ONE card position, bottom-left, in every phase
  if (!coins) return { w: w0, h: h0, cx: cx0 };
  const left = cx0 - w0 / 2, right = cx0 + w0 / 2;
  if (right <= coins.x0 - o.pad || left >= coins.x1 + o.pad) return { w: w0, h: h0, cx: cx0 }; // no overlap sideways
  const under = view.h - coins.y1 - o.pad;
  if (under >= view.h * o.minHShare) return { w: w0, h: Math.min(h0, Math.floor(under)), cx: cx0 };
  const freeL = coins.x0 - o.pad - 12, freeR = view.w - coins.x1 - o.pad - 12;
  if (freeL >= freeR) { const w = Math.max(240, Math.min(w0, freeL)); return { w, h: h0, cx: 12 + w / 2 }; }
  const w = Math.max(240, Math.min(w0, freeR)); return { w, h: h0, cx: view.w - 12 - w / 2 };
}
