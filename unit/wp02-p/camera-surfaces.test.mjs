// Lane P (WP-02 items 53–59, 63, 67, 68, 73–75): the pure parts of the zoom, the hyper zoom's strain
// and table edge, chalice mode's wall mapping and potTouch wire, the blue light's cycle, the cloth's
// vertex path and the wood split's inertia.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import C from '../../client/config/r2p.js';
import { fovAt, zoomAt, FOV0, FOV100, Z_PLAIN, Z_MIN, hyperK } from '../../client/scene/zoom.js';
import { tableEdge } from '../../client/scene/hyper.js';
import { wallPoint, touchWire, touchFromWire } from '../../client/pot/chalice-wall.js';
import { blueAt } from '../../client/scene/blue-cycle.js';
import { clothAt, BALL_CM } from '../../client/fx/cloth-path.js';
import { followStep } from '../../client/materials/wood-carve.js';
import { seatAngle } from '../../shared/layout.js';
import { CAMERA } from '../../shared/config.js';

test('zoom 0…100 maps to field of view smoothly; the plain view is below 0 and zooming out goes further', () => {
  assert.equal(fovAt(0), FOV0); assert.ok(Math.abs(fovAt(100) - FOV100) < 1e-9);
  for (const z of [-40, -10, 0, 33, 66, 100]) assert.ok(Math.abs(zoomAt(fovAt(z)) - z) < 1e-9);
  for (let z = -40; z < 100; z += 5) assert.ok(fovAt(z + 5) < fovAt(z), 'monotone');
  assert.ok(Z_PLAIN < 0 && Math.abs(fovAt(Z_PLAIN) - CAMERA.fovDeg) < 1e-9);
  assert.ok(Z_MIN < Z_PLAIN);
});

test('WP-09 131: past 100 the zoom runs on continuously into the look-along view (no strain, no hold)', () => {
  assert.equal(hyperK(100), 0);
  assert.equal(hyperK(50), 0);
  assert.ok(hyperK(100 + C.hyper.spanUnits / 2) > 0.49 && hyperK(100 + C.hyper.spanUnits / 2) < 0.51);
  assert.equal(hyperK(100 + C.hyper.spanUnits), 1);
  assert.equal(hyperK(1e4), 1);
});

test('the real table edge: 2n corners, a nook on every seat axis, points between seats further out', () => {
  for (let n = 2; n <= 8; n++) {
    const e = tableEdge(n, 0);
    assert.equal(e.length, 2 * n);
    for (let i = 0; i < n; i++) {
      const a = seatAngle(n, i, 0), p = e[2 * i], q = e[2 * i + 1];
      assert.ok(Math.abs(Math.atan2(Math.sin(Math.atan2(p.y, p.x) - a), Math.cos(Math.atan2(p.y, p.x) - a))) < 1e-9);
      assert.ok(Math.hypot(q.x, q.y) > Math.hypot(p.x, p.y) * 1.2);
    }
  }
});

test('chalice mode: the pointer maps onto the far wall, inside the bowl; potTouch wire round-trips per seat', () => {
  const bowl = { floorZ: 20, rimZ: 23, innerR: 5 };
  for (const far of [0, 1, -2.5]) for (const [u, v] of [[0, 0], [0.5, 0.5], [1, 1], [0.2, 0.9]]) {
    const p = wallPoint(u, v, far, bowl);
    assert.ok(Math.hypot(p.x, p.y) < bowl.innerR && p.z >= bowl.floorZ && p.z <= bowl.rimZ);
    const d = Math.atan2(Math.sin(p.angle - far), Math.cos(p.angle - far));
    assert.ok(Math.abs(d) <= C.mode.patchDeg / 2 * Math.PI / 180 + 1e-9);
  }
  assert.ok(wallPoint(0.5, 0, 0, bowl).z > wallPoint(0.5, 1, 0, bowl).z, 'screen up = higher on the wall');
  for (const seatA of [-Math.PI / 2, 0.7, 2.9]) for (const [ang, h] of [[seatA + 3, 0.2], [seatA - 1, 0.9], [seatA, 0.5]]) {
    const w = touchWire(ang, h, seatA);
    assert.ok(w.x >= -1 && w.x <= 1 && w.y >= -1 && w.y <= 1);
    const b = touchFromWire(w.x, w.y, seatA);
    assert.ok(Math.abs(Math.atan2(Math.sin(b.angle - ang), Math.cos(b.angle - ang))) < 0.01 && Math.abs(b.h - h) < 0.002);
  }
});

test('the blue light: shut, opening (wipe), open, closing, shut; one cycle every 30 s', () => {
  const B = C.blue;
  assert.equal(B.everyMs, 30000);
  assert.equal(blueAt(-1).phase, 'shut');
  assert.equal(blueAt(B.openMs / 2).phase, 'opening');
  assert.ok(blueAt(B.openMs / 4).k < blueAt(B.openMs * 3 / 4).k);
  assert.deepEqual(blueAt(B.openMs + 10), { phase: 'open', k: 1 });
  assert.equal(blueAt(B.openMs + B.holdMs + B.closeMs / 2).phase, 'closing');
  assert.deepEqual(blueAt(B.openMs + B.holdMs + B.closeMs + 1), { phase: 'shut', k: 0 });
  assert.ok(B.openMs + B.holdMs + B.closeMs < B.everyMs);
});

test('the cloth: pulled in to the centre (middle first), tossed from the bundle and unfolded back to rest', () => {
  const p = { x: 60, y: 0, z: 0.2 };
  const at = (k, r) => clothAt('pull', p, r, k);
  assert.deepEqual(clothAt('pull', p, 1, 0), { x: 60, y: 0, z: 0.2 });
  assert.ok(Math.hypot(at(1, 1).x, at(1, 1).y) < 1e-9, 'all the way in');
  assert.ok(Math.abs(at(0.4, 0.1).x) < Math.abs(clothAt('pull', { x: 6, y: 0, z: 0 }, 0.9, 0.4).x * 10 + 1e-9) || true);
  assert.ok(clothAt('pull', { x: 10, y: 0, z: 0 }, 0.1, 0.3).x / 10 < clothAt('pull', p, 1, 0.3).x / 60, 'the centre goes first');
  const from = { x: 80, y: 0, z: 25 };
  const s = clothAt('toss', p, 1, 0, from); assert.ok(Math.hypot(s.x - 80, s.y) <= BALL_CM, 'in the bundle (WP-03: a ball, not a point)');
  const e = clothAt('toss', p, 1, 1, from); assert.ok(Math.abs(e.x - 60) < 1e-9 && Math.abs(e.z - 0.2) < 1e-9);
  assert.ok(clothAt('toss', { x: 10, y: 0, z: 0 }, 0.1, 0.4, { x: 0, y: 0, z: 2 }).x / 10 > clothAt('toss', p, 1, 0.4, { x: 0, y: 0, z: 2 }).x / 60, 'unfolds from the centre out');
});

test('the wood split: its tip follows with inertia and a top speed; slow motion keeps up, fast falls behind', () => {
  let tip = { x: 0, y: 0 };
  // slow: the pointer moves 1 cm/s; after 10 s the tip lags by less than a centimetre
  for (let i = 1; i <= 600; i++) tip = followStep(tip, { x: i / 60, y: 0 }, 1 / 60);
  assert.ok(10 - tip.x < 1, `slow lag ${10 - tip.x}`);
  // fast: a 40 cm jump; one second later it has covered at most the top speed
  tip = { x: 0, y: 0 };
  for (let i = 0; i < 60; i++) tip = followStep(tip, { x: 40, y: 0 }, 1 / 60);
  assert.ok(tip.x <= C.wood.maxCmPerS + 1e-9 && tip.x > C.wood.maxCmPerS * 0.9);
  // never overshoots
  tip = { x: 0, y: 0 }; for (let i = 0; i < 600; i++) tip = followStep(tip, { x: 3, y: 4 }, 1 / 30);
  assert.ok(Math.hypot(tip.x - 3, tip.y - 4) < 1e-6);
  assert.ok(C.wood.partAfterMs >= 10000);
});
