// @ts-check
/**
 * Pure helpers for lane B2's coins (no DOM, no three.js): what the check button says and does, how a
 * drag becomes a selection, how a throw gets its speed, where resting coins sit and how they drift
 * home. The unit tests (unit/b2/) run all of it in Node.
 */
import { KNUTS, TABLE, ROUND2, COINS } from '../../shared/config.js';
import { coinsValue, format, pay, toCoins } from '../../shared/currency.js';
import { signedDistance } from '../../shared/layout.js';
import B2 from '../config/b2.js';

/** @typedef {{G: number, S: number, K: number}} Coins */
/** @typedef {'G'|'S'|'K'} Kind */
export const KINDS = /** @type {Kind[]} */ (['G', 'S', 'K']);
/** Coins thicker than this (cm) are stacked by `stackZ`; the same numbers as A4's towers (client/config/a4.js coins.thick). */
export const THICK = { ...ROUND2.coinThick };
/** Coin diameters, cm (shared/config.js COINS). */
export const DIAM = { G: COINS[0].diameterCm, S: COINS[1].diameterCm, K: COINS[2].diameterCm };

/** @param {Coins} a @param {Coins} b */
export const plus = (a, b) => ({ G: a.G + b.G, S: a.S + b.S, K: a.K + b.K });
/** @param {Coins} a @param {Coins} b  (never below zero) */
export const minus = (a, b) => ({ G: Math.max(0, a.G - b.G), S: Math.max(0, a.S - b.S), K: Math.max(0, a.K - b.K) });
export const zero = () => ({ G: 0, S: 0, K: 0 });
/** @param {Coins} c */
export const count = c => c.G + c.S + c.K;
/** @param {{kind: Kind}[]} list @returns {Coins} */
export function countKinds(list) { const c = zero(); for (const x of list) c[x.kind]++; return c; }

/** A coin's id on the wire: its kind and a number (protocol `coins[].id` is 1–32 characters). @param {Kind} kind @param {number} n */
export const coinId = (kind, n) => `${kind}${n}`;
/** @param {string} id @returns {Kind|null} */
export const kindOfId = id => (id[0] === 'G' || id[0] === 'S' || id[0] === 'K' ? /** @type {Kind} */ (id[0]) : null);

/**
 * How many coins a drag of `dragCm` selects from a tower holding `avail` (one per 0.35 cm).
 * @param {number} dragCm @param {number} avail
 */
export function selectCount(dragCm, avail, perCoin = TABLE.selectCmPerCoin) {
  if (!(dragCm > 0)) return 0;
  return Math.max(0, Math.min(avail, Math.floor(dragCm / perCoin + 1e-9)));
}

/**
 * The pinch gap for a selected stack: its height plus 0.4 cm, at most 6 cm.
 * @param {{kind: Kind}[]} coins
 */
export function pinchGap(coins) {
  const h = coins.reduce((a, c) => a + THICK[c.kind], 0);
  return Math.min(B2.gauntlet.gapMaxCm, h + B2.gauntlet.gapExtraCm);
}
/** The wrist's dip in degrees: 0.5° per coin, up to 10°. @param {number} n */
export const wristDip = n => Math.min(B2.gauntlet.dipMaxDeg, n * B2.gauntlet.dipDegPerCoin);

/**
 * The speed of a release from the last `windowMs` of pointer samples (table cm, ms), capped.
 * @param {{t: number, x: number, y: number}[]} samples @param {number} now
 * @returns {{vx: number, vy: number, speed: number}}
 */
export function throwVelocity(samples, now, windowMs = 80, cap = TABLE.throwMaxCmPerS) {
  const s = samples.filter(p => now - p.t <= windowMs);
  if (s.length < 2) return { vx: 0, vy: 0, speed: 0 };
  const a = s[0], b = s[s.length - 1], dt = (b.t - a.t) / 1000;
  if (dt <= 0) return { vx: 0, vy: 0, speed: 0 };
  let vx = (b.x - a.x) / dt, vy = (b.y - a.y) / dt;
  const sp = Math.hypot(vx, vy);
  if (sp > cap) { vx *= cap / sp; vy *= cap / sp; }
  return { vx, vy, speed: Math.min(sp, cap) };
}

/** @param {number} k click distance from the button's centre, 0…1 @returns {'centre'|'blend'|'edge'} */
export function clickBand(k) { return k < TABLE.clickCentre ? 'centre' : k > TABLE.clickEdge ? 'edge' : 'blend'; }

/**
 * The motion for a click at distance `k`: centre slides one by one, the edge flings, between blends.
 * @param {number} k
 * @returns {{band: 'centre'|'blend'|'edge', gapMs: number, ms: number, arcCm: number, spreadCm: number, fling: boolean, speedCmS: number, spreadDeg: number}}
 */
export function clickMotion(k) {
  const C = B2.click, band = clickBand(k);
  if (band === 'centre') return { band, gapMs: C.glideGapMs, ms: C.glideMs, arcCm: C.glideArcCm, spreadCm: C.glideSpreadCm, fling: false, speedCmS: 0, spreadDeg: 0 };
  if (band === 'edge') return { band, gapMs: 0, ms: C.flingMs, arcCm: 0, spreadCm: 0, fling: true, speedCmS: TABLE.flingMinCmPerS + (TABLE.flingMaxCmPerS - TABLE.flingMinCmPerS) * Math.min(1, (k - TABLE.clickEdge) / (1 - TABLE.clickEdge) * 0.6 + 0.4), spreadDeg: TABLE.flingSpreadDeg };
  // between: lerp every number from the glide's to a fast, wide blend (shorter delays, wider spread)
  const u = (k - TABLE.clickCentre) / (TABLE.clickEdge - TABLE.clickCentre);
  const lerp = (/** @type {number} */ a, /** @type {number} */ b) => a + (b - a) * u;
  return { band, gapMs: lerp(C.glideGapMs, C.blendGapMs), ms: lerp(C.glideMs, C.blendMs), arcCm: lerp(C.glideArcCm, C.blendArcCm), spreadCm: lerp(C.glideSpreadCm, C.blendSpreadCm), fling: false, speedCmS: 0, spreadDeg: 0 };
}

/**
 * What the check button reads and does, from the table's numbers (all Knuts).
 *   toCall   what you owe to stay in (snapshot `toCall`)      minRaise  the smallest raise over the high bet
 *   bet      what you have in front of you already (the value of your snapshot `staged`)
 *   thrown   the value of the coins you threw since your last action     stack  the value of your towers
 *   token    the all-in token has been thrown
 * Raise `to` is the total bet after the raise, as the server counts it.
 * @param {{toCall: number, minRaise: number, bet: number, thrown: number, stack: number, token?: boolean}} s
 * @returns {{kind: 'check'|'call'|'raise'|'allIn', to?: number, label: string, short: boolean, needFromTowers: number}}
 */
export function checkPlan(s) {
  const { toCall, minRaise, bet, thrown, stack } = s;
  const highBet = bet + toCall;
  if (s.token) return { kind: 'allIn', label: 'All in', short: false, needFromTowers: Math.max(0, stack - thrown) };
  if (thrown <= 0 || thrown <= toCall) {
    if (toCall <= 0) return { kind: 'check', label: 'Check', short: false, needFromTowers: 0 };
    const pays = Math.min(toCall, stack);
    // a call that costs the whole stack is an all-in as far as the server is concerned (it commits the stack either way)
    return { kind: 'call', label: `Call ${format(toCall)}`, short: false, needFromTowers: Math.max(0, pays - thrown) };
  }
  // thrown more than the call: a raise to (bet + thrown), at least the minimum raise
  const minTo = highBet + Math.max(1, minRaise);
  const maxTo = bet + stack;
  let to = bet + thrown;
  let short = false;
  if (to < minTo) { to = Math.min(minTo, maxTo); short = true; } // below a minimum raise: reads "Raise to" the minimum and adds the difference
  if (to <= highBet) return { kind: 'call', label: `Call ${format(toCall)}`, short: false, needFromTowers: Math.max(0, toCall - thrown) };
  if (to >= maxTo && maxTo > highBet && thrown >= stack) return { kind: 'allIn', label: 'All in', short, needFromTowers: 0 };
  return { kind: 'raise', to, label: `Raise to ${format(to)}`, short, needFromTowers: Math.max(0, to - bet - thrown) };
}

/**
 * Which coins leave the towers to pay `knuts`, the server's own way (shared/currency.js pay), so what
 * flies out is what the server takes. @param {Coins} towers @param {number} knuts
 * @returns {{used: Coins, change: Coins}}
 */
export function previewPay(towers, knuts) {
  if (knuts <= 0) return { used: zero(), change: zero() };
  const v = coinsValue(towers);
  return pay(towers, Math.min(knuts, v));
}

/** The grid resting coins snap to: 1 mm and 1°. @param {number} x @param {number} y @param {number} aRad */
export function quantize(x, y, aRad) {
  const q = B2.rest.stepCm, d = B2.rest.stepDeg;
  const deg = ((aRad * 180 / Math.PI) % 360 + 360) % 360;
  const g = (/** @type {number} */ v) => +(Math.round(v / q) * q).toFixed(1);
  return { x: g(x), y: g(y), a: Math.round(deg / d) * d % 360 };
}
/** @param {number} v 1 mm grid, as the wire carries it */
export const round1 = v => Math.round(v * 10) / 10;

/**
 * One drift step for a coin outside its installation: toward the inside along the signed distance's
 * gradient, at 0.3 cm/s. Returns the new position, or null when it is inside already.
 * @param {{polygon: {x: number, y: number}[], rMin: number, distance(x: number, y: number): number}} bounds
 * @param {number} x @param {number} y @param {number} dtS @param {number} [cmPerS]
 */
export function driftStep(bounds, x, y, dtS, cmPerS = TABLE.driftCmPerS) {
  const d = bounds.distance(x, y);
  if (d >= 0) return null;
  const e = 0.05;
  const gx = bounds.distance(x + e, y) - bounds.distance(x - e, y), gy = bounds.distance(x, y + e) - bounds.distance(x, y - e);
  const gl = Math.hypot(gx, gy);
  if (gl < 1e-9) { const r = Math.hypot(x, y) || 1; return { x: x - x / r * Math.min(-d, cmPerS * dtS), y: y - y / r * Math.min(-d, cmPerS * dtS) }; }
  const step = Math.min(-d + 0.01, cmPerS * dtS);
  return { x: x + gx / gl * step, y: y + gy / gl * step };
}

/**
 * Where each coin sits in height when coins overlap: flat coins stack in a fixed order (the key), so
 * every client works out the same heights from the same x, y. Coins closer than the touching share of
 * their radii rest on the highest one under them.
 * @param {{key: string, kind: Kind, x: number, y: number, seq?: number}[]} list @returns {Map<string, number>} key → z of the coin's centre
 */
export function stackZ(list) {
  // WP-09 item 126: bottom up in the order the coins came to rest (`seq`), then by the coin's number (`0:K10` is later
  // than `0:K9`; the plain string order put the newer coin under the older), then by key
  const num = (/** @type {string} */ k) => { const m = /(\d+)$/.exec(k); return m ? +m[1] : 0; };
  const sorted = [...list].sort((a, b) => ((a.seq ?? 0) - (b.seq ?? 0)) || (num(a.key) - num(b.key)) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  /** @type {{x: number, y: number, r: number, top: number}[]} */
  const placed = [];
  const out = new Map();
  for (const c of sorted) {
    const r = DIAM[c.kind] / 2;
    let base = 0;
    for (const p of placed) if (Math.hypot(c.x - p.x, c.y - p.y) < (r + p.r) * B2.rest.stackOverlap) base = Math.max(base, p.top);
    const z = base + THICK[c.kind] / 2 + 0.018;
    out.set(c.key, z);
    placed.push({ x: c.x, y: c.y, r, top: base + THICK[c.kind] + 0.036 });
  }
  return out;
}

/**
 * Turn what was paid (committed coins) into the coins that must still come from somewhere, given the
 * thrown coins the player already has on the table. @param {Coins} committed @param {Coins} thrown
 * @returns {{keep: Coins, missing: Coins, extra: Coins}} keep = thrown coins that stay (counted per kind), missing = committed coins with no thrown coin behind them, extra = thrown coins the server gave back
 */
export function reconcile(committed, thrown) {
  const keep = zero(), missing = zero(), extra = zero();
  for (const k of KINDS) { keep[k] = Math.min(committed[k], thrown[k]); missing[k] = committed[k] - keep[k]; extra[k] = thrown[k] - keep[k]; }
  return { keep, missing, extra };
}

/** The server's number for a seat's staged coins, in Knuts. @param {Coins|undefined} c */
export const valueOf = c => (c ? c.G * KNUTS.G + c.S * KNUTS.S + c.K * KNUTS.K : 0);
export { toCoins, coinsValue, format, signedDistance };
