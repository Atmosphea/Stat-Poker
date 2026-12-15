// Contract: shared/currency.js (lane A1; money.md "Coins").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../../shared/currency.js';
import { KNUTS, BUY_INS } from '../../shared/config.js';
import { pending } from './_pending.mjs';
const P = pending(C, 'A1');

test('coin values: 1 G = 17 S = 493 K, 1 S = 29 K', P, () => {
  assert.deepEqual(C.KNUTS, KNUTS);
  assert.equal(C.coinsValue({ G: 1, S: 0, K: 0 }), 493);
  assert.equal(C.coinsValue({ G: 0, S: 17, K: 0 }), 493);
  assert.equal(C.coinsValue({ G: 2, S: 3, K: 4 }), 2 * 493 + 3 * 29 + 4);
});
test('toCoins uses the fewest coins and round-trips', P, () => {
  for (const k of [0, 1, 28, 29, 30, 492, 493, 494, 1000, 4 * 493 + 17]) assert.equal(C.coinsValue(C.toCoins(k)), k);
  assert.deepEqual(C.toCoins(493 + 29 + 1), { G: 1, S: 1, K: 1 });
});
test('a buy-in always keeps one Galleon as 15 Sickles and 58 Knuts', P, () => {
  for (const b of BUY_INS) {
    const c = C.buyInCoins(b.galleons);
    assert.equal(C.coinsValue(c), b.galleons * 493);
    assert.deepEqual(c, b.coins);
  }
});
test('format and cents', P, () => {
  assert.equal(typeof C.format(523), 'string');
  const c = C.toCents(493); assert.equal(c.num / c.den, 2500);
});
test('pay: exact coins first, otherwise overpay and get change; value is conserved', P, () => {
  const r = C.pay({ G: 1, S: 0, K: 0 }, 87);
  assert.equal(C.coinsValue(r.used), 493);
  assert.equal(C.coinsValue(r.used) - C.coinsValue(r.change), 87);
  const e = C.pay({ G: 0, S: 3, K: 0 }, 87);
  assert.deepEqual(e.used, { G: 0, S: 3, K: 0 }); assert.equal(C.coinsValue(e.change), 0);
  assert.throws(() => C.pay({ G: 0, S: 1, K: 0 }, 87), RangeError);
});
