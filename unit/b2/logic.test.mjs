// Lane B2: the pure money logic (client/coins/logic.js) and the physics world (client/coins/physics.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { selectCount, pinchGap, wristDip, throwVelocity, clickBand, clickMotion, checkPlan, quantize, driftStep, stackZ, reconcile, coinId, kindOfId, previewPay, countKinds } from '../../client/coins/logic.js';
import { createPhysics } from '../../client/coins/physics.js';
import { installationBounds } from '../../shared/layout.js';
import { TABLE, ROUND2 } from '../../shared/config.js';
const THICK = { G: ROUND2.coinThick.G };
import { coinsValue } from '../../shared/currency.js';

test('selecting: one coin per 0.35 cm of drag, never more than the tower holds', () => {
  assert.equal(selectCount(0, 20), 0);
  assert.equal(selectCount(0.34, 20), 0);
  assert.equal(selectCount(0.35, 20), 1);
  assert.equal(selectCount(3.5, 20), 10);
  assert.equal(selectCount(99, 7), 7);
  assert.equal(selectCount(-4, 7), 0);
});

test('the gauntlet follows the stack: gap = height + 0.4 cm (≤ 6), wrist 0.5° a coin (≤ 10°)', () => {
  const ten = Array.from({ length: 10 }, () => ({ kind: /** @type {const} */ ('G') }));
  // round 3 item 94: coins are 1.5× (a Galleon 0.6 cm thick), so ten of them already reach the 6 cm cap
  const five = ten.slice(0, 5);
  assert.ok(Math.abs(pinchGap(five) - (5 * THICK.G + 0.4)) < 1e-9);
  assert.equal(pinchGap(ten), Math.min(6, 10 * THICK.G + 0.4));
  assert.equal(pinchGap(Array.from({ length: 40 }, () => ({ kind: /** @type {const} */ ('G') }))), 6);
  assert.equal(wristDip(4), 2);
  assert.equal(wristDip(60), 10);
});

test('a throw takes the last 80 ms of the pointer and is capped at 140 cm/s', () => {
  const s = [{ t: 0, x: 0, y: 0 }, { t: 60, x: 0, y: 1 }, { t: 90, x: 0, y: 2 }, { t: 100, x: 0, y: 3 }];
  const v = throwVelocity(s, 100); // samples from t ≥ 20: 60 → 100 ms, 2 cm in 40 ms = 50 cm/s
  assert.ok(Math.abs(v.vy - 50) < 1e-6 && v.vx === 0);
  const fast = throwVelocity([{ t: 20, x: 0, y: 0 }, { t: 100, x: 30, y: 0 }], 100);
  assert.equal(Math.round(fast.speed), 140);
  assert.equal(throwVelocity([{ t: 0, x: 0, y: 0 }], 100).speed, 0);
  assert.equal(throwVelocity([{ t: 0, x: 0, y: 0 }, { t: 10, x: 5, y: 0 }], 300).speed, 0, 'an old gesture is not a throw');
});

test('click bands: centre under 0.2, edge over 0.85, blend between; the motions follow the table', () => {
  assert.equal(clickBand(0), 'centre'); assert.equal(clickBand(0.19), 'centre'); assert.equal(clickBand(0.5), 'blend'); assert.equal(clickBand(0.86), 'edge'); assert.equal(clickBand(1), 'edge');
  const c = clickMotion(0), e = clickMotion(1), b = clickMotion(0.5);
  assert.equal(c.gapMs, 80); assert.equal(c.ms, 1100); assert.equal(c.arcCm, 2); assert.equal(c.fling, false);
  assert.equal(e.fling, true); assert.ok(e.speedCmS >= 70 && e.speedCmS <= 140); assert.equal(e.spreadDeg, 25);
  assert.ok(b.gapMs < c.gapMs && b.ms < c.ms && b.spreadCm > c.spreadCm, 'blend: shorter delays, faster, wider');
});

test('the check button: Check, Call, Raise to, All in', () => {
  const base = { toCall: 0, minRaise: 29, bet: 29, thrown: 0, stack: 1000 };
  assert.deepEqual(checkPlan(base), { kind: 'check', label: 'Check', short: false, needFromTowers: 0 });
  assert.equal(checkPlan({ ...base, toCall: 33 }).label, 'Call 1 S 4 K');
  assert.equal(checkPlan({ ...base, toCall: 33 }).kind, 'call');
  // thrown coins exactly the call: still a call
  assert.equal(checkPlan({ ...base, toCall: 33, thrown: 33 }).kind, 'call');
  // thrown more than the call and a full raise: Raise to bet + thrown
  const r = checkPlan({ ...base, toCall: 29, minRaise: 29, thrown: 100 });
  assert.equal(r.kind, 'raise'); assert.equal(r.to, 129); assert.equal(r.label, 'Raise to 4 S 13 K'); assert.equal(r.short, false);
  // between the call and a minimum raise: reads Raise to the minimum and adds the difference from the towers
  const s = checkPlan({ ...base, toCall: 29, minRaise: 29, thrown: 35 });
  assert.equal(s.kind, 'raise'); assert.equal(s.to, 87); assert.equal(s.short, true); assert.equal(s.needFromTowers, 87 - 29 - 35);
  // the token wins over everything
  assert.equal(checkPlan({ ...base, toCall: 29, thrown: 10, token: true }).label, 'All in');
  assert.equal(checkPlan({ ...base, toCall: 29, thrown: 10, token: true }).kind, 'allIn');
});

test('the 1 mm / 1° grid, drifting home at 0.3 cm/s, and stacking that every client works out alike', () => {
  const q = quantize(1.23456, -5.6789, 1.2);
  assert.deepEqual([q.x, q.y, q.a], [1.2, -5.7, 69]);
  const b = installationBounds(4, 0, 0);
  assert.equal(driftStep(b, 0, -30, 1), null, 'inside: no drift');
  const out = { x: 50, y: -60 };
  assert.ok(b.distance(out.x, out.y) < 0);
  let p = { ...out }, t = 0;
  for (; t < 2000 && driftStep(b, p.x, p.y, 0.1); t++) { const n = driftStep(b, p.x, p.y, 0.1); p = n; }
  assert.ok(b.distance(p.x, p.y) >= -0.02, 'back inside');
  const d1 = driftStep(b, out.x, out.y, 1); assert.ok(Math.hypot(d1.x - out.x, d1.y - out.y) <= TABLE.driftCmPerS + 1e-9, 'at most 0.3 cm in a second');
  const list = [{ key: '0:S2', kind: 'S', x: 0, y: 0 }, { key: '0:S1', kind: 'S', x: 0.3, y: 0 }, { key: '0:G1', kind: 'G', x: 9, y: 9 }];
  const a = stackZ(list), z = stackZ([...list].reverse());
  for (const e of list) assert.equal(a.get(e.key), z.get(e.key), 'order of arrival does not matter');
  assert.ok(a.get('0:S2') > a.get('0:S1'), 'the later key rests on the earlier');
});

test('reconciling the server\'s coins with the thrown ones, and the ids on the wire', () => {
  const r = reconcile({ G: 0, S: 2, K: 3 }, { G: 1, S: 2, K: 0 });
  assert.deepEqual(r.keep, { G: 0, S: 2, K: 0 }); assert.deepEqual(r.missing, { G: 0, S: 0, K: 3 }); assert.deepEqual(r.extra, { G: 1, S: 0, K: 0 });
  assert.equal(coinId('S', 12), 'S12'); assert.equal(kindOfId('K7'), 'K'); assert.equal(kindOfId('x1'), null);
  assert.deepEqual(countKinds([{ kind: 'G' }, { kind: 'K' }, { kind: 'K' }]), { G: 1, S: 0, K: 2 });
  const p = previewPay({ G: 1, S: 15, K: 58 }, 120);
  assert.ok(coinsValue(p.used) - coinsValue(p.change) === 120);
});

test('physics: at most 60 bodies, coins come to rest flat on the table inside the frame budget', () => {
  const w = createPhysics();
  let added = 0;
  for (let i = 0; i < 70; i++) if (w.add({ id: 'G' + i, kind: /** @type {const} */ (['G', 'S', 'K'][i % 3]), x: (i % 10) * 3.2, y: Math.floor(i / 10) * 3.2, z: 2.6 + (i % 4) * 0.25, vx: 60 + i, vy: -30, spin: 10, tilt: [0.1, 0.05] })) added++;
  assert.equal(added, 60);
  assert.equal(w.add({ id: 'extra', kind: 'G', x: 0, y: 0 }), false);
  let slept = 0, frames = 0;
  const t0 = performance.now();
  for (let f = 0; f < 400 && w.count; f++) { frames++; for (const id of w.step(16.7)) { const r = w.read(id); assert.ok(r.z < 1.5 && r.z > -0.5, `coin ${id} at z ${r.z}`); slept++; w.remove(id); } }
  const ms = (performance.now() - t0) / frames;
  assert.equal(slept, 60); assert.equal(w.count, 0);
  assert.ok(ms < 6, `average ${ms.toFixed(2)} ms a frame with 60 coins`);
});
