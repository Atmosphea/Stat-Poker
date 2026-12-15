// WP-09 session 2 rules: the ring lights' count (129), the ink's life (122), the arm parting at the elbow (133).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { litCount, RING_LIGHTS } from '../../client/table/ring-lights.js';
import { armSkeleton, ARM_BONES } from '../../client/arm/model.js';
import { layArm } from '../../client/arm/index.js';

test('129: the ring lights count down: all lit at the start, one left at the end, none without a countdown', () => {
  assert.equal(litCount(5000, 5000), RING_LIGHTS.n);
  assert.equal(litCount(1, 5000), 1);
  assert.equal(litCount(2500, 5000), RING_LIGHTS.n / 2);
  assert.equal(litCount(0, 5000), 0);
  assert.equal(litCount(3000, 0), 0);
});

test('122: drawn ink lasts 5 minutes', async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };
  const { INK_LIFE_MS } = await import('../../client/materials/marble-fx.js');
  assert.equal(INK_LIFE_MS, 5 * 60_000);
});

test('133: detached at the elbow, the forearm goes with the hand and the cuff closes the upper arm', () => {
  const root = new THREE.Group(), sk = armSkeleton(root, 1), b = n => sk.bones[ARM_BONES.indexOf(n)];
  const S = { x: -40, y: -90, z: 20 }, E = { x: -30, y: -70, z: 15 }, V = new THREE.Vector3(10, -10, 8), Vup = new THREE.Vector3(0, 0, 1);
  const Ef = new THREE.Vector3(-5, -30, 9);
  layArm(sk.bones, 0, S, E, V, Vup, 0, 1, Ef);
  // the couter travels with the forearm (at its own elbow), the cuff sits at the upper arm's end
  assert.ok(b('elbow').position.distanceTo(Ef) < 1e-6);
  assert.ok(b('cuff').position.distanceTo(new THREE.Vector3(E.x, E.y, E.z)) < 2);
  assert.equal(b('cuff').scale.x, 1);
  // attached (k = 0): the couter is at the arm's elbow again, the cuff collapsed
  layArm(sk.bones, 0, S, E, V, Vup, 0, 0, Ef);
  assert.ok(b('elbow').position.distanceTo(new THREE.Vector3(E.x, E.y, E.z)) < 1e-6);
  assert.equal(b('cuff').scale.x, 0);
});
