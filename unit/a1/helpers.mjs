// Shared helpers for lane A1's tests: build a hand from Knut stacks, drive it, check the invariant.
import assert from 'node:assert/strict';
import * as K from '../../shared/poker.js';
import * as L from '../../shared/ledger.js';
import { toCoins, coinsValue } from '../../shared/currency.js';

export const STAT = { id: 'g.x.a', label: 'A', group: 'records', unit: 'u' };
export const ZERO = { G: 0, S: 0, K: 0 };

/** mulberry32: a small seeded generator (tests pass seeds; the server passes crypto). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** @param {{stacks: Record<number, number>, ante?: number, button?: number, hand?: number, extra?: object[]}} o */
export function setup({ stacks, ante = 10, button = 0, hand = 1, extra = [] }) {
  let ledger = L.createLedger();
  const players = [];
  for (const [seat, k] of Object.entries(stacks)) {
    ledger = L.buyIn(ledger, +seat, k, 'buyIn');
    players.push({ seat: +seat, towers: toCoins(k) });
  }
  players.push(...extra);
  return K.newHand({ hand, button, ante, players, ledger });
}

export function check(s, where = '') {
  const r = K.checkState(s);
  assert.ok(r.ok, `invariant broken ${where}: ${r.errors.join('; ')}`);
}

/** Apply one input, check the invariant, return {state, events}. */
export function go(s, input) {
  const r = K.step(s, input);
  check(r.state, `after ${JSON.stringify(input)}`);
  return r;
}

/**
 * Play a hand: ante, draw `values`, the listed actions ([seat, kind, to?, coins?]), showdown, payout.
 * Returns {s, events, final: seat → Knuts in towers}.
 */
export function play(s, { values, actions = [], stat = STAT, stopBefore = null }) {
  const events = [];
  const feed = input => { const r = go(s, input); s = r.state; events.push(...r.events); };
  feed({ type: 'ante' });
  feed({ type: 'draw', stat, values });
  for (const [seat, kind, to, coins] of actions) feed({ type: 'action', seat, kind, ...(to !== undefined && to !== null ? { to } : {}), coins: coins ?? ZERO });
  if (stopBefore === 'showdown') return { s, events };
  assert.equal(s.step, 'showdown', `betting should be over, step is ${s.step}, turn ${s.turn}`);
  feed({ type: 'showdown' });
  feed({ type: 'payout' });
  assert.ok(K.isDone(s));
  return { s, events, final: finals(s) };
}

export const finals = s => Object.fromEntries(s.dealtIn.map(x => [x, coinsValue(s.players[x].towers)]));
export const total = o => Object.values(o).reduce((a, b) => a + b, 0);
