// WP-05 item 103: chalice mode's pointer remap (client/pot/bowl-map.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { mapToBowl, nearRim, pullStep, bowlToPot } from '../../client/pot/bowl-map.js';

const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e;

test('gain: one screen of travel moves `gain` radii (slow, small, in proportion)', () => {
  const p = mapToBowl({ x: 0, y: 0 }, 90, 0, { gain: 1, screenPx: 900, soft: 0.98 });
  assert.ok(near(p.x, 0.1)) ; assert.ok(near(p.y, 0));
  // a bigger screen means smaller disc steps for the same pixels
  const q = mapToBowl({ x: 0, y: 0 }, 90, 0, { gain: 1, screenPx: 1800, soft: 0.98 });
  assert.ok(near(q.x, 0.05));
});

test('screen down moves toward you (the near rim is y = -1)', () => {
  const p = mapToBowl({ x: 0, y: 0 }, 0, 100, { screenPx: 1000, gain: 1 });
  assert.ok(p.y < 0 && near(p.y, -0.1));
});

test('deltas integrate: many small steps equal one big step inside the soft zone', () => {
  let p = { x: 0, y: 0 };
  for (let i = 0; i < 50; i++) p = mapToBowl(p, 2, -1, { screenPx: 900 });
  const q = mapToBowl({ x: 0, y: 0 }, 100, -50, { screenPx: 900 });
  assert.ok(near(p.x, q.x, 1e-9) && near(p.y, q.y, 1e-9));
});

test('never leaves the bowl however far the mouse travels', () => {
  let p = { x: 0, y: 0 };
  for (let i = 0; i < 2000; i++) p = mapToBowl(p, 37, 11, { screenPx: 900 });
  assert.ok(Math.hypot(p.x, p.y) <= 1 + 1e-12);
  const big = mapToBowl({ x: 0, y: 0 }, 1e6, -1e6, { screenPx: 900 });
  assert.ok(Math.hypot(big.x, big.y) <= 1 + 1e-12);
});

test('soft wall: outward steps shrink near the rim, and the push comes back as press', () => {
  const o = { screenPx: 900, gain: 1.1, soft: 0.7 };
  const a = mapToBowl({ x: 0.2, y: 0 }, 9, 0, o), b = mapToBowl({ x: 0.9, y: 0 }, 9, 0, o);
  assert.ok(near(a.x - 0.2, 0.011, 1e-9) && a.press === 0);
  assert.ok(b.x - 0.9 < 0.011 * 0.2, `near the rim the step is much smaller: ${b.x - 0.9}`);
  assert.ok(b.press > 0.008);
  // inward is never resisted
  const c = mapToBowl({ x: 0.95, y: 0 }, -9, 0, o);
  assert.ok(near(0.95 - c.x, 0.011, 1e-9) && c.press === 0);
  // sliding along the rim still works
  const d = mapToBowl({ x: 0.95, y: 0 }, 0, -30, o);
  assert.ok(d.y > 0.03);
});

test('nearRim: only at the rim on your side', () => {
  assert.equal(nearRim({ x: 0, y: 0 }), 0);
  assert.equal(nearRim({ x: 0, y: 0.99 }), 0, 'the far rim is not the way out');
  assert.ok(nearRim({ x: 0, y: -1 }) > 0.99);
  assert.ok(nearRim({ x: 0.5, y: -0.86 }) > 0.2 && nearRim({ x: 0.5, y: -0.86 }) < 0.9);
  assert.equal(nearRim({ x: 1, y: 0 }), 0);
});

test('pullStep: a sustained pull past the near rim leaves; a brief one fades', () => {
  const o = { screenPx: 900 };
  let p = { x: 0, y: -0.99 }, pull = 0, steps = 0;
  while (pull < 1 && steps < 400) { const r = mapToBowl(p, 0, 12, o); p = r; pull = pullStep(pull, r.press, nearRim(p), 16); steps++; }
  assert.ok(pull >= 1, 'pulling down at the near rim leaves');
  assert.ok(steps > 12 && steps < 120, `it takes a deliberate pull (${steps} moves of 12 px)`);
  // a short tug then nothing: it decays away
  let q = 0; p = { x: 0, y: -0.99 };
  for (let i = 0; i < 6; i++) { const r = mapToBowl(p, 0, 12, o); p = r; q = pullStep(q, r.press, nearRim(p), 16); }
  const after = pullStep(q, 0, nearRim(p), 3000);
  assert.ok(q < 1 && after < 0.05);
  // a slow but steady push also gets out (no decay while you keep pushing)
  let sp = { x: 0, y: -0.99 }, sl = 0, n = 0;
  while (sl < 1 && n < 2000) { const r = mapToBowl(sp, 0, 2, o); sp = r; sl = pullStep(sl, r.press, nearRim(sp), 33); n++; }
  assert.ok(sl >= 1, 'a slow steady pull leaves too');
  // pushing into the far rim never leaves
  let f = { x: 0, y: 0.99 }, fp = 0;
  for (let i = 0; i < 400; i++) { const r = mapToBowl(f, 0, -12, o); f = r; fp = pullStep(fp, r.press, nearRim(f), 16); }
  assert.equal(fp, 0);
});

test('bowlToPot: the disc in your view frame, inside the liquid', () => {
  const right = { x: 1, y: 0 }, away = { x: 0, y: 1 };
  const p = bowlToPot({ x: 1, y: 0 }, right, away, { r: 10, z: 30 });
  assert.ok(near(p.x, 8.6) && near(p.y, 0) && p.z === 30);
  const q = bowlToPot({ x: 0, y: -1 }, { x: 0, y: -1 }, { x: 1, y: 0 }, { r: 10, z: 30 });
  assert.ok(near(q.x, -8.6) && near(q.y, 0));
});
