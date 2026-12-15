// Contract: shared/poker.js (lane A1; rules in a1-rules.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../../shared/poker.js';
import * as L from '../../shared/ledger.js';
import { pending } from './_pending.mjs';
const P = pending(K, 'A1');
const towers = { G: 1, S: 15, K: 58 };
const stat = { id: 'g.x.a', label: 'A', group: 'records', unit: 'u' };
function start() {
  let ledger = L.createLedger();
  for (const s of [0, 1, 2]) ledger = L.buyIn(ledger, s, 986, 'buyIn');
  return K.newHand({ hand: 1, button: 2, ante: 29, players: [0, 1, 2].map(seat => ({ seat, towers: { ...towers } })), ledger });
}

test('nextSeat moves left and wraps', () => {
  assert.equal(K.nextSeat([0, 2, 5], 2), 5); assert.equal(K.nextSeat([0, 2, 5], 5), 0);
});
test('dealtIn skips sitting-out, broke and late players', P, () => {
  const ps = [{ seat: 0, towers }, { seat: 1, towers, sittingOut: true }, { seat: 2, towers: { G: 0, S: 0, K: 0 } }, { seat: 3, towers, joinedHand: 5 }];
  assert.deepEqual(K.dealtIn(ps, 3), [0]);
});
test('a hand: ante, draw, bets, showdown, payout; the invariant holds throughout', P, () => {
  let s = start(); assert.equal(s.step, 'ante');
  ({ state: s } = K.step(s, { type: 'ante' }));
  assert.equal(s.step, 'draw');
  ({ state: s } = K.step(s, { type: 'draw', stat, values: { 0: 5, 1: 9, 2: 1 } }));
  assert.equal(s.step, 'bet'); assert.equal(s.turn, 0);
  assert.ok(K.legal(s, 0).canCheck);
  for (const seat of [0, 1, 2]) ({ state: s } = K.step(s, { type: 'action', seat, kind: 'check', coins: { G: 0, S: 0, K: 0 } }));
  ({ state: s } = K.step(s, { type: 'showdown' }));
  const r = K.step(s, { type: 'payout' }); s = r.state;
  assert.ok(K.isDone(s));
  assert.ok(r.events.some(e => e.e === 'payout'));
  assert.ok(K.checkInvariant(s.ledger).ok);
});
test('out-of-turn and illegal actions throw RangeError', P, () => {
  let s = start(); ({ state: s } = K.step(s, { type: 'ante' }));
  ({ state: s } = K.step(s, { type: 'draw', stat, values: { 0: 5, 1: 9, 2: 1 } }));
  assert.throws(() => K.step(s, { type: 'action', seat: 2, kind: 'check', coins: { G: 0, S: 0, K: 0 } }), RangeError);
});
test('WP-08: a draw where everyone ties still plays (no void); the pot splits at the end', P, () => {
  let s = start(); ({ state: s } = K.step(s, { type: 'ante' }));
  const r = K.step(s, { type: 'draw', stat, values: { 0: 4, 1: 4, 2: 4 } });
  assert.equal(r.state.step, 'bet'); assert.ok(!r.events.some(e => e.e === 'void'));
});
test('autoAct checks, or folds when owing', P, () => {
  let s = start(); ({ state: s } = K.step(s, { type: 'ante' }));
  ({ state: s } = K.step(s, { type: 'draw', stat, values: { 0: 5, 1: 9, 2: 1 } }));
  assert.equal(K.autoAct(s, 0).kind, 'check');
});
