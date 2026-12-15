// The turn pulse (client/table/turn.js): one warm strip along the acting seat's border, a 1.2 s cycle, gone when nobody acts.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTurn } from '../../client/table/turn.js';
import { layoutFor } from '../../shared/layout.js';
import B2 from '../../client/config/b2.js';

test('the turn border: set, pulse, clear', () => {
  const root = new THREE.Group();
  const awake = new Set();
  const ctx = { wake() {}, keepAwake: fn => { awake.add(fn); return () => awake.delete(fn); } };
  const turn = createTurn({ ctx, root, layout: () => layoutFor(5, 0) });
  assert.equal(turn.state().visible, false);
  turn.set(2);
  assert.equal(turn.state().seat, 2); assert.equal(turn.state().visible, true);
  assert.ok(turn.mesh.geometry.getAttribute('position').count === 6, 'two edges: a 3-corner strip');
  assert.equal(awake.size, 1, 'keeps the stage drawing while it pulses');
  const T = B2.turn;
  assert.ok(turn.state().opacity >= T.minOpacity - 1e-9 && turn.state().opacity <= T.maxOpacity + 1e-9);
  assert.equal(T.cycleMs, 1200);
  turn.set(null);
  assert.equal(turn.state().visible, false); assert.equal(awake.size, 0);
});
