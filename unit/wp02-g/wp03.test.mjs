// Lane G, WP-03: the pure parts of the fix wave (I-3 fade rule and fixed lengths, I-8 rule).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import G2 from '../../client/config/r2g.js';
import { remoteAlphaAt, leanFade } from '../../client/arm/fade.js';
import { keepLengths } from '../../client/arm/index.js';

test('I-3: a remote arm is whole over its own section, 15 % over another section and over the chalice', () => {
  for (const n of [2, 4, 6, 8]) {
    const a = 0.3, half = Math.PI / n;
    const at = (ang, r) => remoteAlphaAt(Math.cos(ang) * r, Math.sin(ang) * r, a, n);
    assert.equal(at(a, 40), 1);
    assert.ok(Math.abs(at(a + half * 0.5, 40) - 1) < 1e-9);
    assert.ok(Math.abs(at(a + half + 0.2, 40) - G2.fade.remote) < 1e-9, `n ${n} foreign`);
    assert.ok(Math.abs(at(a, 5) - G2.fade.remote) < 1e-9, `n ${n} chalice`);
  }
});

test('I-3: leaning past the reach fades the shoulder end out', () => {
  assert.equal(leanFade(0), 0); assert.equal(leanFade(G2.arm.leanFade[1] + 1), 1);
  assert.ok(leanFade(10) > 0 && leanFade(10) < 1);
});

test('I-3: the spring may lag, the bones never stretch', () => {
  const S = { x: 0, y: 0, z: 18 }, W = { x: 40, y: 20, z: 9 }, e = { x: 30, y: -20, z: 30 };
  keepLengths(e, S, W, 30, 28);
  assert.ok(Math.abs(Math.hypot(W.x - e.x, W.y - e.y, W.z - e.z) - 28) < 1e-6);
  assert.ok(Math.abs(Math.hypot(e.x - S.x, e.y - S.y, e.z - S.z) - 30) < 0.3);
});

test('I-2: the mouth and approach are config, narrow', () => {
  assert.ok(G2.door.mouthDeg > 0 && G2.door.mouthDeg <= 15);
  assert.ok(G2.door.approachDeg <= 45 && G2.door.minTravelCm > 0);
});
