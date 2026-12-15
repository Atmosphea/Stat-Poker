// Lane G, WP-05 (the owner's flow rewrite, Addendum 2 items 99–103): the pure parts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import G2 from '../../client/config/r2g.js';
import { fixedElbow, screenDeg } from '../../client/arm/solve.js';
import { reachFor, regionDepth, nearestInRegion, attachedNow, bankOf, bankDepth, sliceDepth } from '../../client/arm/attach.js';
import { reachOf, createArmState, layArm } from '../../client/arm/index.js';
import { armParts, ARM_BONES, NB, armSkeleton } from '../../client/arm/model.js';
import * as LAYOUT from '../../shared/layout.js';
import { TABLE, RING } from '../../shared/config.js';
import { createFeather, FEATHER } from '../../client/inkwell/feather.js';
import { pieceOfMesh } from '../../client/kit/gauntlet/shell.js';

const A = G2.arm, S = A.fixedShoulder;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));

test('99: one shoulder point, off the bottom of the table, the same at every seat count', () => {
  assert.ok(S.y < -TABLE.pointR - 20, `shoulder y ${S.y} is past your point (${-TABLE.pointR}) and off screen`);
  const st = createArmState();
  for (const n of [2, 4, 8]) {
    st.setN(n);
    for (const W of [{ x: 0, y: -40, z: 8 }, { x: -25, y: -60, z: 6 }, { x: 10, y: -20, z: 9 }]) {
      st.spring(16, 0.5, W);
      assert.deepEqual({ x: st.S.x, y: st.S.y, z: st.S.z }, { x: S.x, y: S.y, z: S.z });
    }
  }
});

test('99: from the fixed shoulder the arm reaches every wrist point of your section and bank mat, 2–8 seats', () => {
  for (let n = 2; n <= 8; n++) {
    const L = reachOf(n), star = LAYOUT.starOutline(n, 0), a = LAYOUT.seatAngle(n, 0, 0);
    let worst = -Infinity;
    for (let r = RING.inner; r <= TABLE.pointR; r += 3) for (let k = -10; k <= 10; k++) {
      const b = a + (k / 10) * Math.PI / n, x = Math.cos(b) * r, y = Math.sin(b) * r;
      if (LAYOUT.signedDistance(star, x, y) < -2) continue;
      const z = r < G2.reach.liftFromR ? G2.reach.overPotZ : 6;
      worst = Math.max(worst, Math.hypot(x - S.x, y - S.y, z - S.z) - A.reach.handBack - (L.upper + L.fore));
    }
    assert.ok(worst <= 0, `n ${n}: ${worst.toFixed(2)} cm out of reach`);
    // and the solve lands the wrist with both lengths exact
    const W = { x: 0, y: -30, z: 8 }, e = fixedElbow(S, W, 0.5, { ...A, upperLen: L.upper, foreLen: L.fore });
    assert.equal(e.short, 0);
    assert.ok(Math.abs(dist(e, S) - L.upper) < 0.02 && Math.abs(dist(e, W) - L.fore) < 0.02);
    assert.ok(e.z >= A.elbowMinZ - 0.5, `elbow above the mat (${e.z})`);
  }
});

test('100: the arm is much thicker and bigger than WP-04 (radii ≥ 1.4×, pauldron and couter scaled)', () => {
  assert.ok(A.rUpper[0] >= 3.55 * 1.4 && A.rFore[0] >= 2.95 * 1.4, `${A.rUpper} ${A.rFore}`);
  assert.ok(A.bulk >= 1.4);
  const big = armParts({ lod: 1 }).steel.find(p => p.bone === 'pauldron').geo;
  big.computeBoundingBox();
  const w = big.boundingBox.max.y - big.boundingBox.min.y;
  assert.ok(w > 6.2 * 2 * 1.4, `pauldron ${w.toFixed(1)} cm wide`);
  // still slides into the gauntlet's cuff: the forearm's end radius under the cuff's (4.05 × 1.12)
  assert.ok(A.rFore[1] * 1.08 < 4.05 * 1.12 + 0.2);
});

test('99: the section test: slice by angle plus the bank mat; hysteresis both ways', () => {
  for (const n of [2, 4, 8]) {
    const a = LAYOUT.seatAngle(n, 0, 0);
    assert.ok(regionDepth(n, 0, 0, Math.cos(a) * 40, Math.sin(a) * 40) > 5);
    const out = a + Math.PI / n + 0.4;
    assert.ok(regionDepth(n, 0, 0, Math.cos(out) * 40, Math.sin(out) * 40) < -5);
    // the bank mat (lane C's bankOf) is yours, though it lies past your divider
    const b = bankOf(n, 0, 0), m = (b.a0 + b.a1) / 2;
    const px = b.centre.x + Math.cos(m) * b.radius * 0.6, py = b.centre.y + Math.sin(m) * b.radius * 0.6;
    assert.ok(bankDepth(b, px, py) > 0);
    assert.ok(regionDepth(n, 0, 0, px, py) > 0, `n ${n}: the bank counts as your section`);
  }
  assert.equal(attachedNow(true, -1, 1.2), true); assert.equal(attachedNow(true, -1.3, 1.2), false);
  assert.equal(attachedNow(false, 1, 1.2), false); assert.equal(attachedNow(false, 1.3, 1.2), true);
});

test('99: detached, the arm waits on your section\'s edge nearest the hand (never outside it)', () => {
  for (const n of [3, 4, 6]) {
    for (const [x, y] of [[40, 10], [-40, 30], [0, 50], [60, -10]]) {
      const p = nearestInRegion(n, 0, 0, x, y);
      assert.ok(regionDepth(n, 0, 0, p.x, p.y) > -1e-6, `n ${n} (${x}, ${y}) → inside`);
      if (regionDepth(n, 0, 0, x, y) < 0) assert.ok(Math.abs(regionDepth(n, 0, 0, p.x, p.y)) < 0.05, 'on the edge');
    }
    assert.ok(Math.abs(sliceDepth(LAYOUT.seatAngle(n, 0, 0), n, 0, -30) - 30 * Math.sin(Math.PI / n)) < 1e-6);
  }
});

test('99: the clean cuff: its own bone, collapsed while attached, shown when detached', () => {
  assert.ok(ARM_BONES.includes('cuff'));
  const cuff = armParts({ lod: 1 }).steel.find(p => p.bone === 'cuff');
  assert.ok(cuff && cuff.piece === 'forearm', 'the cuff is coloured with the forearm');
  const root = new THREE.Group(), sk = armSkeleton(root, 1), bi = ARM_BONES.indexOf('cuff');
  const V = new THREE.Vector3(10, -40, 8), Vup = new THREE.Vector3(0, 0, 1);
  layArm(sk.bones, 0, S, { x: -30, y: -70, z: 15 }, V, Vup, 0, 0);
  assert.equal(sk.bones[bi].scale.x, 0);
  layArm(sk.bones, 0, S, { x: -30, y: -70, z: 15 }, V, Vup, 0, 1);
  assert.equal(sk.bones[bi].scale.x, 1);
  assert.equal(NB, ARM_BONES.length);
  // the hand's vambrace end plate is a vambrace piece (coloured and picked with it)
  assert.equal(pieceOfMesh('plate-vambraceEnd'), 'vambrace');
});

test('101: the feather rises out of the ink to the pointer, is the cursor, and flies home', () => {
  globalThis.innerWidth = 1440; globalThis.innerHeight = 900;
  const scene = new THREE.Scene(), root = new THREE.Group(), lean = new THREE.Group(), quill = new THREE.Group();
  root.position.set(6, -58, 0); lean.rotation.set(-0.3, 0.17, 0); quill.position.set(0, 0, 1);
  lean.add(quill); root.add(lean); scene.add(root); scene.updateMatrixWorld(true);
  const cam = new THREE.PerspectiveCamera(30, 1440 / 900, 1, 2000); cam.position.set(0, -180, 220); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(true);
  const f = createFeather({ ink: { quill, root }, scene, camera: cam });
  assert.equal(f.state, 'home');
  f.step(16, 0, 720, 450, true);
  assert.equal(f.raise(), true); assert.equal(quill.parent, scene);
  let t = 0;
  for (; t < FEATHER.riseMs + 50; t += 16) f.step(16, t, 720, 450, true);
  assert.equal(f.state, 'cursor');
  for (let i = 0; i < 40; i++, t += 16) f.step(16, t, 900, 300, true);
  const n = f.nib(); assert.ok(n);
  // the nib is under the pointer (the ray at nibZ)
  const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(900 / 1440 * 2 - 1, -(300 / 900) * 2 + 1), cam);
  const tt = (FEATHER.nibZ - ray.ray.origin.z) / ray.ray.direction.z, P = ray.ray.origin.clone().addScaledVector(ray.ray.direction, tt);
  assert.ok(Math.hypot(P.x - n.x, P.y - n.y) < 0.5, `nib ${JSON.stringify(n)} vs ${P.x.toFixed(2)}, ${P.y.toFixed(2)}`);
  assert.ok(Math.abs(quill.scale.x - FEATHER.scale) < 1e-6);
  assert.equal(f.lower(), true);
  for (let i = 0; i < 40; i++, t += 16) f.step(16, t, 900, 300, true);
  assert.equal(f.state, 'home'); assert.equal(quill.parent, lean);
  assert.deepEqual(quill.position.toArray(), [0, 0, 1]); assert.equal(quill.scale.x, 1);
});
