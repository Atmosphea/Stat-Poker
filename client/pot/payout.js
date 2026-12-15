// @ts-check
/**
 * The payout (lane B3, b3-show.md items 5 and 10; the owner, flow.md "One hand" step 6, table.md "Pour").
 *
 * Pots in order, the last side pot first and the main pot last. Each pot's amount shows as a rough
 * number over the bowl, then A4's pour runs to its winner, or forks to every winner of a split
 * (`pour`); the coins on the table slide to the winners in 1.1 s and stack onto their towers with
 * clinks; their brass plates roll up. An uncontested pot has no reveal and no spin: the pour only.
 *
 * The coins are lane B2's (client/coins/, through `__vc.coins`): this file moves B2's loose coins with
 * B2's own `field.move`, the way B2's fallback `slideTo` does, but split per pot and per winner.
 *
 * Towers: the server's snapshot already holds the winnings when the payout plays. The director
 * "holds" each winner's gain back from their towers (B2's `arrive` set-aside, which the tower view
 * subtracts) and releases a coin each time one lands, then everything at the end, so the towers grow
 * as the coins arrive and finish exactly at the server's numbers.
 */
import { format, coinsValue } from '../../shared/currency.js';

/** @typedef {{G: number, S: number, K: number}} Coins */
/** @typedef {{amount: number, winners: number[], shares: number[]}} Pot */

const KINDS = /** @type {const} */ (['G', 'S', 'K']);

/** Play order: the last side pot first, the main pot (index 0) last. @param {Pot[]} pots @returns {number[]} */
export const potOrder = pots => pots.map((_, i) => i).reverse();

/**
 * Split `total` items in proportion to `weights` (largest remainder, ties to the earlier index).
 * @param {number} total @param {number[]} weights @returns {number[]}
 */
export function splitCount(total, weights) {
  const sum = weights.reduce((a, b) => a + Math.max(0, b), 0);
  if (total <= 0 || !weights.length) return weights.map(() => 0);
  if (sum <= 0) { const out = weights.map(() => 0); out[out.length - 1] = total; return out; }
  const exact = weights.map(w => total * Math.max(0, w) / sum);
  const base = exact.map(Math.floor);
  let short = total - base.reduce((a, b) => a + b, 0);
  exact.map((x, i) => ({ i, r: x - base[i] })).sort((a, b) => b.r - a.r || a.i - b.i).forEach(({ i }) => { if (short > 0) { base[i]++; short--; } });
  return base;
}

/** What a seat gained by kind between two tower sets (never negative). @param {Coins|null|undefined} pre @param {Coins|null|undefined} post @returns {Coins} */
export function gains(pre, post) {
  const out = { G: 0, S: 0, K: 0 };
  for (const k of KINDS) out[k] = Math.max(0, (post?.[k] ?? 0) - (pre?.[k] ?? 0));
  return out;
}

/**
 * Holds: per seat, the coins set aside from the tower view until they "land".
 * @param {any} coins B2's API (arrive[seat] is the set-aside the tower view subtracts)
 */
export function createHolds(coins) {
  /** @type {Map<number, Coins>} */ const held = new Map();
  const arrive = () => coins?.arrive ?? null;
  return {
    /** @param {number} seat @param {Coins} c */
    hold(seat, c) {
      const a = arrive(); if (!a?.[seat]) return;
      const h = held.get(seat) ?? { G: 0, S: 0, K: 0 };
      for (const k of KINDS) { h[k] += c[k]; a[seat][k] += c[k]; }
      held.set(seat, h);
    },
    /** one coin landed on this seat: give one coin back to its towers (that kind if held, else the biggest held kind) @param {number} seat @param {'G'|'S'|'K'} kind */
    releaseOne(seat, kind) {
      const a = arrive(), h = held.get(seat); if (!a?.[seat] || !h) return;
      const k = h[kind] > 0 ? kind : KINDS.find(x => h[x] > 0);
      if (!k) return;
      h[k]--; a[seat][k] = Math.max(0, a[seat][k] - 1);
    },
    /** @param {number} [seat] release one seat, or everyone */
    release(seat) {
      const a = arrive();
      for (const [s, h] of held) {
        if (seat !== undefined && s !== seat) continue;
        if (a?.[s]) for (const k of KINDS) a[s][k] = Math.max(0, a[s][k] - h[k]);
        held.delete(s);
      }
    },
    /** what is still held (tests) */
    state: () => Object.fromEntries([...held].map(([s, h]) => [s, { ...h }])),
    get any() { return held.size > 0; },
  };
}

/**
 * Play the payout.
 * @param {import('./draw.js').Show} S
 * @param {{pots: Pot[], contested: boolean, holds: ReturnType<typeof createHolds>}} d
 */
export async function playPayout(S, d) {
  const C = S.cfg.payout, pot = S.pot, r4 = S.stage?.r4 ?? null;
  // `?b3coins=0` (tests only): leave the coins to B2's own fallback, to tell B2's bookkeeping from ours
  const coins = typeof location !== 'undefined' && new URLSearchParams(location.search).get('b3coins') === '0' ? null : S.coins();
  if (coins?.S) { clearTimeout(coins.S.clearTimer); coins.S.clearTimer = null; } // B2's fade fallback: we collect them
  const order = potOrder(d.pots);
  // coins flying home on their own (change, with their own landing) finish by themselves; the rest are the pot's
  /** @type {any[]} */ const loose = (coins?.field?.entries?.() ?? []).filter((/** @type {any} */ e) => !e.mover?.onDone);
  const counts = splitCount(loose.length, d.pots.map(p => p.amount));
  const nameOf = (/** @type {number} */ s) => S.store.snap?.seats?.[s]?.name ?? `Seat ${s + 1}`;
  const slideMs = S.reduced ? C.reducedSlideMs : C.slideMs;
  const total = d.pots.reduce((a, p) => a + (p.amount > 0 ? p.amount : 0), 0);
  // WP-08 item 110: the bank figures of the winners hold back and count up as the coins land; the chalice's pot
  // figure counts down as they leave
  r4?.bank?.start(d.pots);
  let potLeft = Math.max(total, r4?.hud?.potKnuts ?? 0);
  pot.rough.quiet?.(0);
  r4?.hud?.pot(potLeft);
  // the plaque and the numbers step back while the coins fly (they sit right over the bowl the coins pour from)
  r4?.hud?.fly(true);
  r4?.seats?.rest();
  let pos = 0;
  for (let j = 0; j < order.length; j++) {
    const i = order[j], p = d.pots[i];
    if (!p || !p.winners?.length) continue;
    const last = j === order.length - 1;
    // wave 2b row 17: a side pot's winners are gilded too (the showdown gilds them all; this catches any it missed)
    if (d.contested && p.winners.some(w => !S.gild.seats.includes(w))) S.gild.set([...S.gild.seats, ...p.winners]);
    S.emit('show:pot', { i, amount: p.amount, winners: p.winners });
    S.say(`${p.winners.map(nameOf).join(' and ')} ${p.winners.length > 1 ? 'split' : 'takes'} ${i === 0 ? 'the pot' : 'a side pot'}: ${format(p.amount)}.`);
    S.sound('pour', { gainDb: -6 });
    /** @type {Promise<any>[]} */ const pours = [];
    // WP-08 item 110: the pot's coins fly out of the chalice in an arc to each winner's bank (split by shares)
    const flight = r4?.flight?.fly([{ amount: p.amount, winners: p.winners, shares: p.shares }], (seat, knuts) => {
      potLeft = Math.max(0, potLeft - knuts);
      r4?.hud?.pot(potLeft, { kick: true });
      r4?.bank?.land(seat, knuts);
      S.emit('coins:land', { seat, kind: 'G', contact: 0.6, pan: 0 });
    });
    if (flight) pours.push(flight);
    // and any loose coins still on the table are magnetised to the winner too (lane C's `coins.magnet`)
    const mine = last ? loose.slice(pos) : loose.slice(pos, pos + counts[i]);
    pos += mine.length;
    const per = splitCount(mine.length, p.winners.map((_, k) => p.shares?.[k] ?? 1));
    let q = 0;
    p.winners.forEach((w, k) => {
      const group = mine.slice(q, q + per[k]); q += per[k];
      if (typeof coins?.magnet === 'function') { pours.push(Promise.resolve(coins.magnet({ seat: w, entries: group, ms: slideMs, onLand: (/** @type {any} */ e) => d.holds.releaseOne(w, e.kind) })).catch(() => {})); return; }
      const top = coins?.towerTop?.(w, 'K') ?? { x: 0, y: 0 };
      group.sort((a, b) => Math.hypot(a.x - top.x, a.y - top.y) - Math.hypot(b.x - top.x, b.y - top.y))
        .forEach((e, i) => slide(S, coins, d.holds, e, w, slideMs, i, group.length));
    });
    const flightMs = r4?.flight?.state?.().ms ?? 0;
    const stagger = Math.min(C.staggerMaxMs, mine.length * C.staggerMs);
    await Promise.all([S.wait(Math.max(slideMs + stagger + 40, flightMs)), ...pours.map(x => Promise.race([x, S.wait(Math.max(slideMs, flightMs) + 300)]))]);
    for (const w of p.winners) d.holds.release(w);
    coins?.refresh?.();
    if (!last) await S.wait(C.gapMs);
  }
  // anything left (a coin added after we counted, or a skip): straight onto its winner
  d.holds.release();
  r4?.bank?.end();
  r4?.hud?.fly(false);
  r4?.hud?.calc('');
  r4?.hud?.pot(0);
  pot.rough.quiet?.(0); pot.rough.hide();
  coins?.refresh?.();
  // the numbers stay, smaller, until the next draw
  r4?.seats?.rest();
  S.emit('show:payout', { pots: d.pots.map(p => ({ amount: p.amount, winners: p.winners })) });
}

/**
 * One coin to a winner's towers.
 * @param {import('./draw.js').Show} S @param {any} coins @param {ReturnType<typeof createHolds>} holds @param {any} e @param {number} seat @param {number} ms @param {number} i
 */
function slide(S, coins, holds, e, seat, ms, i, count = 1) {
  if (!e || !coins?.field) return;
  // a paid coin still waiting for its glide off the tower: start it now, so B2 lets go of it (its `leave`)
  const m = e.mover;
  if (m && !m.started) { m.started = true; e.hidden = false; try { m.onStart?.(); } catch (err) { console.error(err); } }
  const top = coins.towerTop?.(seat, e.kind) ?? { x: 0, y: 0, z: 0.2 };
  const C = S.cfg.payout;
  // the magnet: the nearest go first; a coin skims low (it is pulled, not thrown) and is drawn in with a rising pull
  const lag = count > 1 ? (i / (count - 1)) * C.staggerMaxMs : 0;
  coins.field.move(e, {
    to: { x: top.x, y: top.y, z: top.z }, ms: ms * (0.75 + 0.25 * Math.random()), delay: lag, arc: 0.5, spin: 0.6, ease: 'inOut',
    onDone: () => {
      coins.field.remove(e.key);
      holds.releaseOne(seat, e.kind);
      refreshSoon(coins);
      S.emit('coins:land', { seat, kind: e.kind, contact: 1, pan: 0 });
    },
  });
}

/** the towers redraw at most every 60 ms while coins land (a refresh redraws every seat) */
let refreshAt = 0, refreshTimer = /** @type {any} */ (null);
/** @param {any} coins */
function refreshSoon(coins) {
  const t = Date.now();
  if (t - refreshAt >= 60) { refreshAt = t; coins.refresh?.(); return; }
  if (!refreshTimer) refreshTimer = setTimeout(() => { refreshTimer = null; refreshAt = Date.now(); coins.refresh?.(); }, 60);
}

/** Knuts in a coin set. @param {Coins|null|undefined} c */
export const valueOf = c => (c ? coinsValue(c) : 0);
