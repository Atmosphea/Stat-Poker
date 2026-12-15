// Lane A4: the slider box's independent mode (`coupled: false`): bars toggle on their own, slide
// right = on, and latching one never moves another (a4-table.md item 6 and acceptance).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMechanism } from '../../client/kit/board/mechanism.js';

const BARS = ['cashOut', 'sitOut', 'sound', 'reflections'];
function rig(on = []) {
  let now = 0;
  const log = [], selected = [];
  const m = createMechanism({ categories: BARS, coupled: false, on, travel: 4.2, now: () => now, random: () => 0.5,
    emit: (type, data) => log.push({ t: now, type, data }), select: (c, v) => selected.push([c, v]) });
  const run = (ms, step = 1000 / 60) => { for (let t = 0; t < ms; t += step) { now += step; m.step(step); } };
  return { m, log, selected, run };
}
function drag(r, i, from, to, ms = 300) {
  const x0 = 10;
  r.m.press(i, x0);
  for (let k = 1; k <= 20; k++) { r.run(ms / 20); r.m.move(i, x0 + (to - from) * 4.2 * k / 20); }
  return r.m.release(i);
}

test('two bars latch on independently; the first never moves', () => {
  const r = rig();
  assert.equal(drag(r, 1, 0, 1), 'latch');
  r.run(800);
  const x1 = r.m.bars[1].pos.value;
  assert.ok(r.m.isOn('sitOut'));
  // latch another while watching the first frame by frame
  r.m.press(2, 10);
  let moved = 0;
  for (let k = 1; k <= 20; k++) { r.run(15); r.m.move(2, 10 + 4.2 * k / 20); moved = Math.max(moved, Math.abs(r.m.bars[1].pos.value - x1)); }
  assert.equal(r.m.release(2), 'latch');
  for (let k = 0; k < 60; k++) { r.run(16); moved = Math.max(moved, Math.abs(r.m.bars[1].pos.value - x1)); }
  assert.ok(moved < 1e-9, `bar 1 moved ${moved} cm`);
  assert.deepEqual(r.m.on().sort(), ['sitOut', 'sound']);
  assert.deepEqual(r.selected, [['sitOut', true], ['sound', true]]);
  assert.ok(!r.log.some(e => e.type === 'bar:return'), 'no handover');
});

test('a latched bar dragged left past the threshold switches off; short drags relatch', () => {
  const r = rig(['sound']);
  assert.ok(r.m.isOn('sound'));
  assert.equal(drag(r, 2, 1, 0.8), 'none');
  r.run(800);
  assert.ok(r.m.isOn('sound'));
  assert.ok(Math.abs(r.m.bars[2].pos.value - 4.2) < 0.01);
  assert.equal(drag(r, 2, 1, 0), 'springback');
  r.run(1200);
  assert.ok(!r.m.isOn('sound'));
  assert.ok(Math.abs(r.m.bars[2].pos.value) < 0.06);
  assert.deepEqual(r.selected, [['sound', false]]);
  assert.ok(r.log.some(e => e.type === 'bar:unlatch'));
});

test('keyboard activate toggles: slides on by itself, then springs off', () => {
  const r = rig();
  assert.equal(r.m.activate(3), 'slide');
  r.run(900);
  assert.ok(r.m.isOn('reflections'));
  assert.ok(r.log.some(e => e.type === 'bar:latch'));
  assert.equal(r.m.activate(3), 'select');
  r.run(1200);
  assert.ok(!r.m.isOn('reflections'));
  for (const b of [0, 1, 2]) assert.equal(r.m.bars[b].pos.value, 0);
});

test('sync from the server animates without selecting', () => {
  const r = rig();
  r.m.sync('cashOut', true); r.run(900);
  assert.ok(r.m.isOn('cashOut'));
  r.m.sync('cashOut', false); r.run(1200);
  assert.ok(!r.m.isOn('cashOut'));
  assert.deepEqual(r.selected, []);
});

test('coupled mode is unchanged by default', () => {
  const m = createMechanism({ categories: BARS, latched: 'sound', travel: 7, now: () => 0, emit: () => {}, select: () => {} });
  assert.equal(m.coupled, true);
  assert.equal(m.latched, 'sound');
});
