// @ts-check
/**
 * The draw, your number and the void (lane B3, b3-show.md items 1–3 and 10; the owner, flow.md "One
 * hand" steps 2–3, table.md "The Pot", "Deboss", "Your card"). Choreographs A4's Pot handles and
 * A5's deboss; the director in client/lanes/b3.js calls these in order, one at a time.
 *
 * Draw, about 3.2 s: the bowl's sparks swirl faster (0.6 s) and shoot up out of the top (0.4 s);
 * the signs swing out on their chains with the stat name (0.8 s); the stat name presses into every
 * installation's deboss panel; then the numbers. Reveal: your own value, from your own stats, is
 * debossed on your screen only; every other panel shows the swirl. Seek: everyone, you included,
 * sees the swirl, and your card rises by itself for 2.5 s with the drawn stat underlined.
 *
 * Hidden stays hidden: no other seat's value exists on this client before its showdown reveal, so
 * the only text that can ever be pressed here for another seat is the stat name.
 */
import { createStatReveal } from './reveal.js';
import R2P from '../config/r2p.js';
import { formatValue } from '../ui/pure.js';
import { carveName, unpinDeboss } from '../materials/index.js';

/**
 * What the director hands every cinematic (client/lanes/b3.js builds it).
 * @typedef {object} Show
 * @property {any} pot                 A4's Pot (client/pot/index.js)
 * @property {any} stage
 * @property {any} store
 * @property {any} cfg                 client/config/b3.js
 * @property {boolean} reduced         prefers-reduced-motion
 * @property {(ms: number) => Promise<void>} wait      resolves early when the director skips ahead
 * @property {() => boolean} skipping
 * @property {(seat: number, text: string | 'hidden' | null, kind: string) => void} deboss   logged
 * @property {() => number} me         your seat
 * @property {() => number[]} seats    occupied seats (the snapshot's), in seat order
 * @property {() => number[]} dealt    the hand's dealt-in seats
 * @property {() => 'reveal'|'seek'} mode
 * @property {() => any} card          B1's card (raise/drop) or null
 * @property {(name: string, o?: any) => void} sound
 * @property {(text: string) => void} say             the live region
 * @property {(name: string, d: any) => void} emit
 * @property {any} gild                showdown.js's gilded edges
 * @property {() => any} coins         B2's coin API (__vc.coins) or null
 */

/** The deboss text for a stat and a number: A5 splits name and number on the line break. @param {string} label @param {number} value */
export const debossText = (label, value) => `${label}\n${formatValue(value)}`;

/** Your own value for a stat, from your own stats only (store.you). @param {any} store @param {string} id @returns {number|null} */
export function ownValue(store, id) {
  const s = (store.you?.stats ?? []).find((/** @type {any} */ x) => x.id === id);
  return s ? s.value : null;
}

/** The unfold reveal, made on first use (it needs the page). @type {ReturnType<typeof createStatReveal> | null} */
let reveal = null;
/** @param {Show} S */
function statReveal(S) {
  if (reveal || typeof document === 'undefined' || !S.stage?.project || !S.pot?.anchors?.bowl) return reveal;
  try {
    reveal = createStatReveal({ project: (x, y, z) => S.stage.project(x, y, z), bowl: () => S.pot.anchors.bowl() });
    /** @type {any} */ (globalThis).__vc && ((/** @type {any} */ (globalThis).__vc.statReveal = reveal));
  } catch (e) { console.warn('[draw] no unfold reveal', e); }
  return reveal;
}

/**
 * The draw.
 * @param {Show} S @param {{stat: {id: string, label?: string, name?: string, unit?: string}, remaining?: number, total?: number}} d
 */
export async function playDraw(S, d) {
  const C = S.cfg.draw, pot = S.pot, label = statName(d.stat);
  const R4 = R2P.round4, r4 = S.stage?.r4 ?? null;
  const mode = S.mode(), me = S.me(), dealt = S.dealt();
  // WP-08 item 105: the last showdown's numbers stay engraved and shown until this moment; now they go
  unpinDeboss();
  r4?.seats?.clear();
  for (const seat of S.seats()) S.deboss(seat, null, 'lift');
  S.emit('show:draw', { stat: { id: d.stat?.id, label }, mode, reduced: S.reduced });
  S.emit('show:stat', { id: d.stat?.id ?? null, name: label, unit: d.stat?.unit ?? '' });
  if (Number.isFinite(d.remaining)) r4?.hud?.pile(d.remaining, Number.isFinite(d.total) ? d.total : (S.store.snap?.pile?.total ?? null));
  const mine = dealt.includes(me) ? ownValue(S.store, d.stat.id) : null;
  const numbers = () => {
    for (const seat of S.seats()) {
      if (seat === me && mode === 'reveal' && mine !== null) S.deboss(seat, debossText(label, mine), 'own');
      else if (dealt.includes(seat)) S.deboss(seat, 'hidden', 'hidden');
    }
    S.say(mode === 'reveal' && mine !== null ? `Drawn: ${label}. Your number is ${formatValue(mine)}.` : `Drawn: ${label}. Find your number on your card.`);
  };

  if (S.reduced) {
    r4?.hud?.beat(label, R4.statHoldMs);
    void pot.signs.show(label);
    carveName(label); // WP-01 item 15: the name carves big around the chalice (it stays for the hand)
    numbers();
    if (mode === 'seek') seekCard(S, d.stat.id, C.cardMs);
    await S.wait(C.reducedMs);
    return;
  }
  // the bowl's sparks swirl faster, then shoot up out of the top
  pot.bowl.setEnergy(1);
  await S.wait(C.swirlMs);
  void pot.bowl.burst();
  // WP-08 item 105 (the owner: "the stat's name appears on the chalice"): the NAME comes up big on the chalice with the
  // burst and holds there (≥ 2.5 s) where it can be read; then it settles to a smaller line that stays for the
  // whole hand. No slip that burns away: the signs on their chains carry the name too, and it carves round the bowl.
  r4?.hud?.beat(label, R4.statHoldMs);
  S.sound('deboss.press', { gainDb: 3, pitch: 0.8 });
  await S.wait(C.shootMs);
  pot.bowl.setEnergy(0.25);
  void pot.signs.show(label);
  S.emit('show:carve', { label });
  carveName(label);
  for (const seat of S.seats()) S.deboss(seat, label, 'name');
  await S.wait(Math.max(R4.statHoldMs - C.shootMs, C.signsMs));
  // then the numbers (your own, or the swirl over the others')
  numbers();
  if (mode === 'seek') seekCard(S, d.stat.id, C.cardMs);
  await S.wait(Math.min(C.numberMs, 600));
}

/** The drawn stat's public name (lane C's contract: `name`; older events: `label`). @param {any} stat */
export const statName = stat => String(stat?.name ?? stat?.label ?? '');

/**
 * Seek mode: the drawn stat's row on your card is underlined and glowing for `ms`, scrolled into view.
 * WP-04 pass 2 (requests/wp04-c.md 2): the card no longer rises by itself (lane C's card raises only for
 * the tour); the row is painted in the card from the snapshot whether it is up or not.
 * @param {Show} S @param {string} id @param {number} ms
 */
export function seekCard(S, id, ms) {
  const card = S.card();
  if (!card) return;
  const el = /** @type {HTMLElement|null} */ (card.el ?? null);
  // the card builds a group at a time: look for the row for a few frames
  let tries = 0;
  const find = () => {
    const row = el?.querySelector?.(`.sp-card-row[data-id="${CSS.escape(id)}"]:not(.sp-picked)`) ?? el?.querySelector?.(`.sp-card-row[data-id="${CSS.escape(id)}"]`);
    if (row) {
      row.classList.add('sp-drawn', 'b3-seek-glow');
      try { row.scrollIntoView({ block: 'center', behavior: S.reduced ? 'auto' : 'smooth' }); } catch { /* jsdom */ }
      return;
    }
    if (++tries < 40) setTimeout(find, 50);
  };
  find();
  setTimeout(() => {
    for (const r of el?.querySelectorAll?.('.b3-seek-glow') ?? []) r.classList.remove('b3-seek-glow');
  }, ms);
}

/**
 * The void: the engraving burns off the signs and the stat deboss lifts, 0.9 s; the director then
 * plays the next draw.
 * @param {Show} S @param {{stat?: any}} d
 */
export async function playVoid(S, d) {
  const V = S.cfg.void, pot = S.pot;
  // WP-08: the server never sends `void` any more (every draw has numbers); this stays only for an old event
  S.say(`Everyone has the same number. ${d?.stat?.label ? `${d.stat.label} is` : 'That stat is'} void; drawing again.`);
  for (const seat of S.seats()) S.deboss(seat, null, 'lift');
  carveName(null);
  if (S.reduced) { void pot.signs.hide(); await S.wait(Math.min(V.ms, S.cfg.draw.reducedMs)); return; }
  // wave 2b row 16: the engraving burns off the signs with the kit burn (kit/surfaces/burn-away.js),
  // then the signs swing back in
  const burnMs = V.ms * 0.6;
  const R = statReveal(S), rects = signRects(S);
  const burnt = R && rects.length ? R.burn((d?.stat?.label ?? '').toUpperCase(), rects) : null;
  // the plates under the burning copies are bare: what burns away is the engraving
  if (burnt) pot.signs.blank?.();
  if (!burnt) await S.wait(burnMs);
  else await Promise.race([S.wait(burnMs), burnt]);
  await Promise.race([pot.signs.hide(), S.wait(V.ms - burnMs)]);
}

/** Every sign plate's rect on screen (client px), from its world box. @param {Show} S */
function signRects(S) {
  /** @type {{x: number, y: number, w: number, h: number}[]} */ const out = [];
  try {
    for (const s of S.pot.fx?.signs?.list ?? []) {
      const m = s.sign; if (!m?.geometry) continue;
      m.updateWorldMatrix(true, false);
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      const b = m.geometry.boundingBox; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < 8; i++) {
        const v = { x: i & 1 ? b.max.x : b.min.x, y: i & 2 ? b.max.y : b.min.y, z: i & 4 ? b.max.z : b.min.z };
        const e = m.matrixWorld.elements, wx = e[0] * v.x + e[4] * v.y + e[8] * v.z + e[12], wy = e[1] * v.x + e[5] * v.y + e[9] * v.z + e[13], wz = e[2] * v.x + e[6] * v.y + e[10] * v.z + e[14];
        const p = S.stage.project(wx, wy, wz); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
      }
      if (x1 > 0 && y1 > 0 && x0 < innerWidth && y0 < innerHeight && x1 - x0 > 8) out.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    }
  } catch (e) { console.warn('[draw] sign rects', e); }
  return out;
}
