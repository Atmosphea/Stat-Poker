// Contract: shared/ledger.js (lane A1; money.md "Provenance" and the invariant).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../../shared/ledger.js';
import { pending } from './_pending.mjs';
const P = pending(L, 'A1');
const T = s => ({ kind: 'towers', seat: s }), ST = s => ({ kind: 'staged', seat: s }), POT = p => ({ kind: 'pot', pot: p });

test('buy-ins create money with its origin; moves keep origins in proportion', P, () => {
  let s = L.createLedger();
  s = L.buyIn(s, 0, 493, 'buyIn'); s = L.buyIn(s, 1, 493, 'buyIn');
  s = L.move(s, T(0), ST(0), 100, { hand: 1, kind: 'bet' });
  s = L.move(s, ST(0), POT(0), 100, { hand: 1, kind: 'bet' });
  s = L.move(s, T(1), POT(0), 100, { hand: 1, kind: 'bet' });
  assert.deepEqual(L.origins(s, POT(0)), { 0: 100, 1: 100 });
  s = L.move(s, POT(0), T(1), 200, { hand: 1, kind: 'win' });
  assert.equal(L.holding(s, T(1)), 593);
  assert.deepEqual(L.origins(s, T(1)), { 0: 100, 1: 493 });
  assert.equal(s.bought[0], 493);
  assert.ok(L.checkInvariant(s).ok);
  assert.equal(s.log.length, 6);
});
test('moving more than a holder has throws; the invariant catches tampering', P, () => {
  let s = L.buyIn(L.createLedger(), 0, 493, 'buyIn');
  assert.throws(() => L.move(s, T(0), POT(0), 494, { hand: 1, kind: 'bet' }));
  s.holdings['towers:0'][0] += 1;
  assert.equal(L.checkInvariant(s).ok, false);
});
test('holderKey is stable', () => {
  assert.equal(L.holderKey(T(2)), 'towers:2'); assert.equal(L.holderKey(POT(0)), 'pot:0');
});
