// WP-02 lane C: the shared contract (cursor fields, release, spot, doors, lift, potTouch, RING, sectionOf, doorPos).
import test from 'node:test';
import assert from 'node:assert/strict';
import { validate, encode, emptySnapshot, SNAPSHOT } from '../../shared/protocol.js';
import { RING, RELEASES, LIMITS, TABLE, GAUNTLET_PIECES, GAUNTLET_SUBPIECES } from '../../shared/config.js';
const C = { GAUNTLET_PIECES, GAUNTLET_SUBPIECES };
import { sectionOf, sectionIndex, doorPos, layoutFor, seatAngle } from '../../shared/layout.js';
import * as F from '../../shared/flow.js';
import { engine } from '../../worker/hand.js';

test('RING: inner is the carved circle, aim ~1.6 × inner', () => {
  assert.equal(RING.inner, TABLE.sparkRingR);
  assert.ok(Math.abs(RING.aim / RING.inner - 1.6) < 0.05);
});
test('cursor c2s and s2c carry curl, palm, phase, lift, u, v, zoom', () => {
  const c = { v: 1, t: 'cursor', x: 1, y: 2, pose: 'point', mode: 'gauntlet', curl: 0.5, palm: true, phase: 'door', lift: 0.5, su: 0.2, sv: 0.9, zoom: 120 };
  assert.ok(validate(c, 'c2s').ok, JSON.stringify(validate(c, 'c2s')));
  const s = { v: 1, t: 'cursor', cursors: [{ seat: 2, x: 1, y: 2, pose: 'point', mode: 'gauntlet', curl: 0.5, palm: true, phase: 'door', lift: 0.5, su: 0.2, zoom: 120 }] };
  assert.ok(validate(s, 's2c').ok);
  assert.ok(!validate({ ...c, phase: 'nope' }, 'c2s').ok);
  assert.ok(!validate({ ...c, curl: 2 }, 'c2s').ok);
});
test('lift and potTouch validate; transient ev has n 0', () => {
  assert.ok(validate({ v: 1, t: 'lift', tower: 'G', n: 3, on: false, vx: 10, vy: -5 }, 'c2s').ok);
  assert.ok(!validate({ v: 1, t: 'lift', tower: 'X', n: 3, on: false }, 'c2s').ok);
  assert.ok(validate({ v: 1, t: 'potTouch', x: 0.2, y: -0.3, k: 0.8 }, 'c2s').ok);
  assert.ok(validate({ v: 1, t: 'ev', n: 0, e: 'potTouch', d: { seat: 1, x: 0, y: 0, k: 1 }, at: 1 }, 's2c').ok);
  assert.ok(validate({ v: 1, t: 'ev', n: 0, e: 'coinDrop', d: {}, at: 1 }, 's2c').ok);
});
test('cursor cap is at least 20 Hz', () => assert.ok(LIMITS.cursorPerSecond >= 20));
test('snapshot has doors; seats may carry release and spot', () => {
  const s = emptySnapshot(4);
  assert.deepEqual(s.doors, []);
  assert.equal(SNAPSHOT(s, 'snap'), null);
  s.seats[0] = { seat: 0, name: 'Ann', connected: true, host: true, anted: true, picked: true, ready: false, sittingOut: false, cashOut: false, inHand: false, folded: false, allIn: false, towers: { G: 1, S: 1, K: 1 }, staged: { G: 0, S: 0, K: 0 }, bought: 100, colours: null, release: 7, spot: 0.5 };
  assert.equal(SNAPSHOT(s, 'snap'), null);
  s.seats[0].release = 8;
  assert.notEqual(SNAPSHOT(s, 'snap'), null);
});
test('sectionOf / doorPos: seat i owns its slice; its door is on the ring on its axis', () => {
  for (let n = 2; n <= 8; n++) for (let i = 0; i < n; i++) {
    const d = doorPos(n, i);
    assert.ok(Math.abs(Math.hypot(d.x, d.y) - RING.inner) < 1e-9);
    assert.ok(sectionOf(n, i, d.x * 2, d.y * 2));
    const a = seatAngle(n, i);
    assert.equal(sectionIndex(n, Math.cos(a) * 30, Math.sin(a) * 30), i);
    for (let j = 0; j < n; j++) if (j !== i) assert.ok(!sectionOf(n, j, d.x, d.y));
  }
});
test('dividers run from the chalice to the valleys, cutting the ring into one section per seat', () => {
  const L = layoutFor(5);
  for (const d of L.dividers) assert.ok(Math.hypot(d.from.x, d.from.y) < RING.inner);
});
test('flow: each seat draws a release 0–7 at join and keeps it; doors set at ante-up; spot from money', () => {
  let s = F.createLobby({ code: 'ABCDEF', n: 4, now: 0 });
  let k = 0;
  const rnd = () => [0.99, 0.0, 0.5, 0.13][k++ % 4];
  for (const name of ['Ann', 'Bob', 'Cy', 'Di']) s = F.reduce(s, { type: 'join', seat: null, name, tokenHash: name }, { now: 1, random: rnd, engine }).state;
  const rel = s.seats.map(p => p.release);
  assert.deepEqual(rel, [7, 0, 4, 1]);
  assert.ok(rel.every(r => r >= 0 && r < RELEASES.length));
  const snap = F.publicSnapshot(s, 2);
  assert.deepEqual(snap.seats.map(p => p.release), rel);
  assert.deepEqual(snap.seats.map(p => p.spot), [0, 0, 0, 0]);
  // money → spot: richer = brighter
  s = { ...s, seats: s.seats.map((p, i) => ({ ...p, anted: true, spotOn: true, towers: { G: i === 0 ? 7 : 1, S: 1, K: 5 } })) };
  const sp = F.publicSnapshot(s, 3).seats.map(p => p.spot);
  assert.ok(sp[0] > sp[1] && sp[0] <= 1 && sp[1] > 0, JSON.stringify(sp));
  // item 85: the light switch is the player's: off means 0
  s = { ...s, seats: s.seats.map((p, i) => ({ ...p, spotOn: i !== 1 })) };
  assert.equal(F.publicSnapshot(s, 3).seats[1].spot, 0);
});

test('colours accepts the 18 optional finer pieces (lane G) and still rejects unknown keys', () => {
  const base = Object.fromEntries(C.GAUNTLET_PIECES.map(k => [k, { h: 10, b: 1 }]));
  const ok = { ...base, thumb1: { h: 20, b: 1.2 }, forearm: { h: 300, b: 0.5 } };
  assert.ok(validate({ v: 1, t: 'colours', pieces: ok }, 'c2s').ok);
  assert.ok(validate({ v: 1, t: 'colours', pieces: base }, 'c2s').ok);
  assert.ok(!validate({ v: 1, t: 'colours', pieces: { ...base, tentacle: { h: 1, b: 1 } } }, 'c2s').ok);
  assert.ok(!validate({ v: 1, t: 'colours', pieces: { ...ok, elbow: { h: 999, b: 1 } } }, 'c2s').ok);
  assert.equal(C.GAUNTLET_SUBPIECES.length, 18);
});
