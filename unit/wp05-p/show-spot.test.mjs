// WP-05 items 96 (showdown order, the highest number) and 104 (the spotlight's shape)
import test from 'node:test';
import assert from 'node:assert/strict';
import { strikeOrder, highest } from '../../client/pot/showdown.js';
import { lightShape, SHAPE, moneyShare, levelFor } from '../../client/fx/spotlight.js';
import { TABLE, RING } from '../../shared/config.js';

test('strikes go round the table from the seat after the button', () => {
  assert.deepEqual(strikeOrder([0, 2, 3, 5], 2), [3, 5, 0, 2]);
  assert.deepEqual(strikeOrder([4, 1, 1], null), [1, 4]);
  assert.deepEqual(strikeOrder([0, 1], 7), [0, 1]);
});

test('the verdict is the highest revealed value; ties are all of them', () => {
  assert.deepEqual(highest([{ seat: 0, value: 12 }, { seat: 3, value: 40 }, { seat: 5, value: 7 }]), { value: 40, seats: [3] });
  assert.deepEqual(highest([{ seat: 1, value: 9 }, { seat: 2, value: 9 }]), { value: 9, seats: [1, 2] });
  assert.deepEqual(highest([]), { value: null, seats: [] });
});

test('spotlight: two sources behind the seat, high up, side by side (like eyes)', () => {
  for (const axis of [-Math.PI / 2, 0, 1.1, 2.9]) {
    const L = lightShape(axis);
    assert.equal(L.src.length, 2);
    for (const s of L.src) {
      const d = s.x * Math.cos(axis) + s.y * Math.sin(axis);
      assert.ok(d > TABLE.pointR, 'behind the seat: further out than the star point');
      assert.ok(s.z > 60, 'up in the air');
    }
    const apart = Math.hypot(L.src[0].x - L.src[1].x, L.src[0].y - L.src[1].y);
    assert.ok(Math.abs(apart - 2 * SHAPE.srcLat) < 1e-9);
  }
});

test('spotlight: two pools on the mat slice that overlap (a Venn), no single centre disc', () => {
  const axis = -Math.PI / 2, L = lightShape(axis);
  assert.equal(L.pool.length, 2);
  const gap = Math.hypot(L.pool[0].x - L.pool[1].x, L.pool[0].y - L.pool[1].y);
  assert.ok(gap > 0, 'two distinct centres');
  assert.ok(gap < 2 * SHAPE.poolAcross, 'they overlap across the axis');
  for (const c of L.pool) {
    const d = Math.hypot(c.x, c.y);
    assert.ok(d - SHAPE.poolAlong * 0.5 > RING.inner, 'on the mat slice, outside the carved ring');
    assert.ok(d < TABLE.pointR, 'inside the star point');
  }
});

test('brighter with more money', () => {
  const seats = [{ towers: { G: 1, S: 0, K: 0 } }, { towers: { G: 0, S: 1, K: 0 } }];
  assert.equal(moneyShare(seats, 0), 1);
  assert.ok(moneyShare(seats, 1) < 1);
  assert.ok(levelFor(moneyShare(seats, 0)) > levelFor(moneyShare(seats, 1)));
});
