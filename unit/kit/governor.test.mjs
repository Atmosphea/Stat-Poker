// Ported from the Valheim build (VALHEIM_3D/unit), imports rewritten to client/kit. Lane F, stage 1.
// Ported from the Valheim build's unit/scene.test.mjs (governor and velocity; the camera-rig and
// layout tests stayed behind with their files). Lane F, stage 1.
// WP-04 pure scene logic: quality governor, pointer velocity, camera framing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGovernor, AUTO_TIERS } from '../../client/kit/scene/governor.js';
import { createVelocityTracker } from '../../client/kit/scene/velocity.js';
import render from '../../client/kit/config/render.js';

const opts = (log) => ({
  benchmarkFrames: 60, warmupFrames: 10, highMs: 18, mediumMs: 26,
  dropFrameMs: 20, dropAfterMs: 2000, onTier: (t, why) => log.push([t, why]),
});
const feed = (g, ms, n) => { for (let i = 0; i < n; i++) g.sample(ms); };

test('benchmark: 60 frames after warm-up pick the start tier', () => {
  for (const [ms, want] of [[16.7, 'high'], [22, 'medium'], [40, 'low']]) {
    const log = []; const g = createGovernor(opts(log));
    feed(g, 999, 10); // warm-up frames are ignored, however slow
    feed(g, ms, 59);
    assert.equal(log.length, 0, 'not before the 60th frame');
    g.sample(ms);
    assert.deepEqual(log, [[want, 'benchmark']]);
  }
});

test('slow frames for 2 s drop exactly one tier; fast frames never climb back', () => {
  const log = []; const g = createGovernor(opts(log));
  g.setTier('high');
  feed(g, 30, 66); // 1,980 ms: not yet 2 s
  assert.equal(log.length, 0);
  g.sample(30);    // 2,010 ms of frames averaging 30 ms
  assert.deepEqual(log, [['medium', 'drop']]);
  feed(g, 8, 2000); // long run of fast frames
  assert.deepEqual(log, [['medium', 'drop']], 'never climbs back');
  assert.equal(g.tier, 'medium');
  assert.equal(g.drops, 1);
});

test('average at exactly 20 ms does not drop; the window restarts after each check', () => {
  const log = []; const g = createGovernor(opts(log));
  g.setTier('high');
  feed(g, 20, 500);
  assert.equal(log.length, 0);
  // a short spike inside a fast window does not drop
  feed(g, 16, 100); feed(g, 60, 5); feed(g, 16, 30);
  assert.equal(log.length, 0);
});

test('never drops below low; flat is only reached by hand', () => {
  const log = []; const g = createGovernor(opts(log));
  g.setTier('high');
  feed(g, 50, 41); feed(g, 50, 41); feed(g, 50, 41); feed(g, 50, 41);
  assert.deepEqual(log.map(x => x[0]), ['medium', 'low']);
  assert.deepEqual(AUTO_TIERS, ['high', 'medium', 'low']);
});

test('a manual tier cancels a pending benchmark', () => {
  const log = []; const g = createGovernor(opts(log));
  feed(g, 16, 20);
  g.setTier('low');
  feed(g, 16, 200);
  assert.equal(log.length, 0);
  assert.equal(g.tier, 'low');
});

test('velocity: 30 ms moving average in cm/s', () => {
  const v = createVelocityTracker(30);
  // 10 cm/s along x, samples every 8 ms
  for (let t = 0; t <= 80; t += 8) v.add(t, t * 0.01, 0);
  const r = v.read(80);
  assert.ok(Math.abs(r.vx - 10) < 1e-9, `vx ${r.vx}`);
  assert.equal(r.vy, 0);
  // only the last 30 ms count: a sudden change shows up within the window
  for (let t = 88; t <= 160; t += 8) v.add(t, 0.8, (t - 80) * 0.05); // now 50 cm/s along y
  const s = v.read(160);
  assert.ok(Math.abs(s.vy - 50) < 1e-9 && Math.abs(s.vx) < 1e-9, JSON.stringify(s));
  // stopped pointer reads 0
  assert.equal(v.read(400).speed, 0);
  v.reset();
  assert.equal(v.read(400).speed, 0);
});

