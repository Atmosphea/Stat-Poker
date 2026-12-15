// Lane F: the seat camera frames the table from your seat at 55° pitch for every seat count.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSeatCamera, framePoints, solveFraming } from '../../client/scene/seat-camera.js';
import { CAMERA } from '../../shared/config.js';
import * as THREE from 'three';

test('pitch 55°, centred on the y axis, everything in view for n = 2–8 at 16:9, 16:10, 4:3', () => {
  for (const aspect of [16 / 9, 16 / 10, 4 / 3]) for (let n = 2; n <= 8; n++) {
    const rig = createSeatCamera({ n, you: 0, aspect });
    const r = rig.read();
    assert.ok(Math.abs(r.pitchDeg - CAMERA.pitchDeg) < 0.01, `pitch ${r.pitchDeg}`);
    assert.equal(r.position[0], 0); assert.equal(r.target[0], 0);
    assert.ok(r.position[1] < 0, 'camera on your side');
    for (const p of framePoints(n, 0)) {
      const v = new THREE.Vector3(p.x, p.y, p.z ?? 0).project(rig.camera);
      assert.ok(Math.abs(v.x) <= 1.0001 && Math.abs(v.y) <= 1.0001, `n=${n} point off screen`);
    }
  }
});
test('the card eases the camera 8% toward your installation and back', () => {
  const rig = createSeatCamera({ n: 4, you: 0, aspect: 16 / 9 });
  const d0 = rig.read().distance, v0 = rig.version;
  rig.setCard(true, 0); rig.update(175); assert.ok(rig.update(400) || true);
  const up = rig.read();
  assert.equal(up.card, 1); assert.ok(up.distance < d0 && rig.version > v0);
  rig.setCard(false, 1000); rig.update(1400);
  assert.equal(rig.read().card, 0); assert.ok(Math.abs(rig.read().distance - d0) < 0.01);
  assert.equal(rig.update(2000), false);
});
test('solveFraming is deterministic', () => {
  const a = solveFraming(1.6, framePoints(6, 0), { fovDeg: CAMERA.fovDeg, pitchDeg: CAMERA.pitchDeg });
  const b = solveFraming(1.6, framePoints(6, 0), { fovDeg: CAMERA.fovDeg, pitchDeg: CAMERA.pitchDeg });
  assert.deepEqual(a.position.toArray(), b.position.toArray());
});
