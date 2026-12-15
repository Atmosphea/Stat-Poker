// Lane G, WP-06 (fix wave 3): the pure parts. The live and pixel proofs are in tests/wp06-g/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import G2 from '../../client/config/r2g.js';
import { edgeExit, bankOf, sliceDepth, bankDepth } from '../../client/arm/attach.js';
import { ctlDist } from '../../client/arm/fade.js';
import * as LAYOUT from '../../shared/layout.js';
import { RING } from '../../shared/config.js';
import { FEATHER } from '../../client/inkwell/feather.js';

const S = G2.arm.fixedShoulder, rMin = RING.inner + G2.arm.detach.ringClearCm;
const inRegion = (n, x, y, bank) => (sliceDepth(LAYOUT.seatAngle(n, 0, 0), n, x, y) >= -1e-6 && Math.hypot(x, y) >= rMin - 1e-6) || bankDepth(bank, x, y) >= -1e-6;

test('item 2: the arm ends where the line from your shoulder leaves your section, every direction, never in the ring', () => {
  for (const n of [2, 3, 4, 5, 6, 7, 8]) {
    const bank = bankOf(n, 0, 0);
    for (let s = 1; s < n; s++) {
      const a = LAYOUT.seatAngle(n, s, 0);
      for (const d of [5, 20, 35, 50, 70]) {
        const B = { x: Math.cos(a) * d, y: Math.sin(a) * d };
        const E = edgeExit(n, 0, 0, S.x, S.y, B.x, B.y, bank, rMin);
        assert.ok(E.out, `n ${n} seat ${s} d ${d}: the hand is outside your section`);
        assert.ok(inRegion(n, E.x, E.y, bank), `n ${n} seat ${s} d ${d}: the end (${E.x.toFixed(1)}, ${E.y.toFixed(1)}) is in your section`);
        assert.ok(Math.hypot(E.x, E.y) >= rMin - 0.05, `n ${n} seat ${s} d ${d}: the end is outside the carved ring (r ${Math.hypot(E.x, E.y).toFixed(2)})`);
        // on the edge: a step further along the line is outside
        const L = Math.hypot(B.x - S.x, B.y - S.y), ux = (B.x - S.x) / L, uy = (B.y - S.y) / L;
        assert.ok(!inRegion(n, E.x + ux * 0.2, E.y + uy * 0.2, bank), `n ${n} seat ${s} d ${d}: the end is on your section's edge`);
        // the whole arm line from the shoulder to the end stays in your section (no bone through the chalice)
        for (let t = 0.02; t < 1; t += 0.02) assert.ok(inRegion(n, S.x + (E.x - S.x) * t, S.y + (E.y - S.y) * t, bank) || Math.hypot(S.x + (E.x - S.x) * t, S.y + (E.y - S.y) * t) > 60, `n ${n} seat ${s} d ${d} t ${t.toFixed(2)}`);
      }
    }
  }
});

test('item 2: a hand still inside your section keeps its arm (the exit is the hand itself)', () => {
  const n = 4, bank = bankOf(n, 0, 0), a = LAYOUT.seatAngle(n, 0, 0);
  const B = { x: Math.cos(a) * 40, y: Math.sin(a) * 40 };
  const E = edgeExit(n, 0, 0, S.x, S.y, B.x, B.y, bank, rMin);
  assert.equal(E.out, false);
  assert.ok(Math.hypot(E.x - B.x, E.y - B.y) < 1e-9);
});

test('item 1: the control distance: discs, and the bank mat as its real half disc', () => {
  const disc = new THREE.Vector4(10, 0, 5, 0);
  assert.ok(Math.abs(ctlDist(10, 0, disc) + 5) < 1e-9);
  assert.ok(Math.abs(ctlDist(18, 0, disc) - 3) < 1e-9);
  // a half disc whose inside lies along +y (angle π/2): (0, 3) inside, (0, −3) outside by 3 (the flat side)
  const half = new THREE.Vector4(0, 0, 5, 10 + Math.PI / 2);
  assert.ok(ctlDist(0, 3, half) < 0);
  assert.ok(Math.abs(ctlDist(0, -3, half) - 3) < 1e-6);
  // the real bank mat: its centre's far side (inside) is in, the other half of the disc is out
  for (const n of [2, 4, 8]) {
    const b = bankOf(n, 0, 0), m = (b.a0 + b.a1) / 2, c = new THREE.Vector4(b.centre.x, b.centre.y, b.radius, 10 + m);
    assert.ok(ctlDist(b.centre.x + Math.cos(m) * b.radius * 0.5, b.centre.y + Math.sin(m) * b.radius * 0.5, c) < 0, `n ${n}: the bank's middle is in`);
    assert.ok(ctlDist(b.centre.x - Math.cos(m) * b.radius * 0.5, b.centre.y - Math.sin(m) * b.radius * 0.5, c) > 0, `n ${n}: the other half of its disc is out`);
  }
});

test('item 1: your arm fades to ≤ 10 % over your controls (per layer, and through three layers)', () => {
  const g = G2.fade.ghostOwn;
  assert.ok(g <= 0.1);
  assert.ok(1 - (1 - g) ** 3 <= 0.1);
  assert.ok(G2.fade.tipKeepOwn <= 1.5, 'only the fingertip stays');
});

test('item 3: the glide cap is under the 4 cm a frame the checker allows', () => {
  assert.ok(G2.chalice.glideMaxCm < 3);
});

test('item 4: the feather draws after the arms', () => {
  assert.ok(FEATHER.topOrder > G2.fade.renderOrder);
});
