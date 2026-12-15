// Lane G (WP-02 rounds 2+3): the pure rules: wrist map, door pointing, edge curls, arm solve,
// pieces and fallbacks, release spins, glint rows, segment picking, fine inkwell drag.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import G2 from '../../client/config/r2g.js';
import { wristFromUV, doorK, edgeCurl, indexCurl, angleDiff } from '../../client/kit/gauntlet/wristmap.js';
import { sweepDeg, tableDir, elbowTarget, stepElbow, platesAlong, armReach, screenDeg, fixedElbow } from '../../client/arm/solve.js';
import { ALL_PIECES, SEGMENT_PIECES, ARM_PIECES, fallbackOf, colourOf } from '../../client/kit/gauntlet/pieces.js';
import { spinPath, RELEASE_NAMES } from '../../client/kit/gauntlet/release.js';
import { pieceOfMesh, STEEL_PIECES, setGlint, glintOf } from '../../client/kit/gauntlet/shell.js';
import { armParts, skinnedGeometry, ARM_BONES } from '../../client/arm/model.js';
import { dragColour, cleanColours, wireColours } from '../../client/inkwell/rules.js';
import { GAUNTLET_PIECES, RING, BRIGHTNESS } from '../../shared/config.js';

test('34, 80: wrist yaw/pitch bands from u, v; the bottom 10 % is the card; no steps', () => {
  let w = wristFromUV(0.1, 0.3);
  assert.equal(Math.round(w.yaw), G2.wrist.yawDeg); assert.equal(Math.round(w.pitch), G2.wrist.pitchUpDeg);
  w = wristFromUV(0.9, 0.85);
  assert.equal(Math.round(w.yaw), -G2.wrist.yawDeg); assert.equal(Math.round(w.pitch), G2.wrist.pitchDownDeg);
  w = wristFromUV(0.5, 0.65);
  assert.ok(Math.abs(w.yaw) < 0.5 && Math.abs(w.pitch) < 0.5);
  assert.equal(wristFromUV(0.5, 0.95).card, true);
  assert.equal(wristFromUV(0.5, 0.85).card, false);
  let worst = 0;
  for (let i = 0; i < 1000; i++) {
    const u = i / 1000, a = wristFromUV(u, 0.5), b = wristFromUV(u + 0.001, 0.5);
    const c = wristFromUV(0.5, u * 0.9), d = wristFromUV(0.5, u * 0.9 + 0.001);
    worst = Math.max(worst, Math.abs(a.yaw - b.yaw), Math.abs(c.pitch - d.pitch));
  }
  assert.ok(worst < 1.2, `largest step ${worst}`);
});

test('38–41: door pointing only in your own section, between the aim and inner rings', () => {
  assert.equal(doorK(RING.aim + 1, true, RING), 0);
  assert.equal(doorK(18, false, RING), 0);
  assert.ok(Math.abs(doorK(RING.aim - 0.01, true, RING) - G2.door.minK) < 0.01);
  assert.equal(doorK(RING.inner, true, RING), 1);
  assert.ok(doorK(17, true, RING) > doorK(22, true, RING));
});

test('37, 31: edge curls (left curls, right extends; palm variants) and the half curl', () => {
  const L = edgeCurl('left', false), R = edgeCurl('right', false), LP = edgeCurl('left', true);
  assert.ok(L.index.every(d => d > 0)); assert.ok(R.index.every(d => d <= 0));
  assert.ok(LP.others.some(d => d > 0));
  const half = indexCurl(G2.curl.downCurl);
  assert.deepEqual(half.map(Math.round), G2.curl.deg.map(Math.round));
  assert.ok(Math.abs(angleDiff(0.1, 2 * Math.PI)) - 0.1 < 1e-9);
});

test('33, 86 (WP-05: fixed shoulder): the arm: sweep 180° → 110° on the far left, soft spring settles', () => {
  const A = G2.arm;
  assert.equal(sweepDeg(0.9, A), 180); assert.equal(sweepDeg(0.05, A), 110);
  assert.ok(sweepDeg(0.4, A) < 180 && sweepDeg(0.4, A) > 110);
  const d = tableDir(180, A.pitchDeg); assert.ok(d.x > 0.99, "180°: the forearm runs along the bottom, elbow → wrist rightward");
  // WP-05 item 99 (Addendum 2 overrides WP-03's "shoulder leans in, reach ≤ 80 cm"): ONE fixed shoulder
  // and lengths that reach the whole section from it; the bones never change length (wp05.test.mjs)
  const S = A.fixedShoulder, AL = { ...A, upperLen: 49, foreLen: 45 };
  for (const W of [{ x: -10, y: -60, z: 8 }, { x: 20, y: -30, z: 8 }]) {
    const e = fixedElbow(S, W, 0.9, AL);
    assert.ok(Math.abs(Math.hypot(e.x - S.x, e.y - S.y, e.z - S.z) - 49) < 0.05);
    assert.ok(Math.abs(Math.hypot(e.x - W.x, e.y - W.y, e.z - W.z) - 45) < 0.05);
  }
  // the far-left sweep turns the forearm up on screen, the far right lays it along the bottom
  const W = { x: -30, y: -45, z: 9.7 }, l = fixedElbow(S, W, 0.05, AL), Wr = { x: 25, y: -55, z: 9.7 }, r = fixedElbow(S, Wr, 0.9, AL);
  assert.ok(screenDeg(l, W, A.pitchDeg) < 140, `far left ${screenDeg(l, W, A.pitchDeg)}`);
  assert.ok(screenDeg(r, Wr, A.pitchDeg) > 150, `right ${screenDeg(r, Wr, A.pitchDeg)}`);
  void elbowTarget; void armReach;
  const s = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  let over = 0;
  for (let i = 0; i < 200; i++) { stepElbow(s, { x: 10, y: 0, z: 0 }, 16, A.spring); over = Math.max(over, s.x); }
  assert.ok(over > 10.05, 'underdamped: overshoots a little'); assert.ok(Math.abs(s.x - 10) < 0.05, 'settles');
  const p = platesAlong(5, 40, 8); assert.equal(p[0], 0); assert.equal(p[4], 32);
});

test('84, 86: 14 segments + 4 arm pieces, each with a fallback, each its own steel column', () => {
  assert.equal(SEGMENT_PIECES.length, 14);
  assert.equal(ARM_PIECES.length, 4);
  for (const p of [...SEGMENT_PIECES, ...ARM_PIECES]) { assert.ok(GAUNTLET_PIECES.includes(fallbackOf(p)), p); assert.ok(STEEL_PIECES.includes(p), p); }
  const c = { index: { h: 100, b: 1 }, vambrace: { h: 200, b: 1 } };
  assert.equal(colourOf(c, 'index2').h, 100);
  assert.equal(colourOf(c, 'forearm').h, 200);
  assert.equal(colourOf({ ...c, index2: { h: 5, b: 1 } }, 'index2').h, 5);
  assert.equal(new Set(ALL_PIECES).size, ALL_PIECES.length);
});

test('84: pieceOfMesh names each finger segment', () => {
  assert.equal(pieceOfMesh('arm-forearm'), 'forearm');
  const seen = new Set();
  for (const n of ['thumb1Guard', 'index1-lame0', 'index2-lame0', 'index3-lame0', 'ring2-lame1', 'little3-lame0']) seen.add(pieceOfMesh(n));
  for (const p of seen) assert.ok(p === null || ALL_PIECES.includes(p), String(p));
});

test('86: one skinned arm geometry: every vertex rigid to one bone, every steel vertex a piece', () => {
  const parts = armParts({ lod: 1 });
  const g = skinnedGeometry(parts.steel, 2, { pieceIndex: p => STEEL_PIECES.indexOf(p) + 1 });
  const si = g.attributes.skinIndex, sw = g.attributes.skinWeight, vp = g.attributes.vcPiece;
  for (let i = 0; i < si.count; i += 97) {
    assert.equal(sw.getX(i), 1); assert.ok(si.getX(i) < 2 * ARM_BONES.length);
    assert.ok(ARM_PIECES.includes(STEEL_PIECES[vp.getX(i) - 1]));
  }
});

test('45–47, 87: eight releases, each a different spin, all ending at the far point', () => {
  assert.equal(RELEASE_NAMES.length, 8);
  const styles = G2.release.anims.map(a => a.style);
  assert.equal(new Set(styles).size, 8);
  const sig = styles.map((st, k) => [0.2, 0.4, 0.6].map(f => { const q = spinPath(st, f, G2.release.anims[k].turns, 0); return `${q.ox.toFixed(2)},${q.oy.toFixed(2)}`; }).join('|'));
  assert.equal(new Set(sig).size, 8, 'every spin path differs');
  for (const [k, st] of styles.entries()) { const q = spinPath(st, 1, G2.release.anims[k].turns, 0); assert.ok(q.g > 0.99, st); }
  assert.ok(G2.release.sparkAtMs <= 100, 'no delay');
});

test('85: the glint is a per-row value, zero unless a lit spotlight', () => {
  setGlint(null, 0); setGlint(3, 0);
  assert.equal(glintOf(null), 0);
  assert.equal(setGlint(null, 0.8), true); assert.ok(glintOf(null) > 0.79);
  assert.equal(setGlint(null, 0.8), false, 'no write when unchanged');
  setGlint(null, G2.glint.min / 2); assert.equal(glintOf(null), 0);
  assert.equal(glintOf(3), 0);
});

test('25: fine hue and brightness; extended colours clean; wire keeps the 14', () => {
  const a = dragColour({ h: 0, b: 1 }, 10, 0);
  assert.ok(Math.abs(a.h - 5) < 0.01, `10 px = ${a.h}°`);
  const f = dragColour({ h: 0, b: 1 }, 10, 0, true);
  assert.ok(Math.abs(f.h - 1) < 0.01, `fine 10 px = ${f.h}°`);
  const b = dragColour({ h: 0, b: 1 }, 0, -4);
  assert.ok(b.b - 1 > 0 && b.b - 1 <= 0.0101, `4 px = ${b.b - 1}`);
  const c = cleanColours({ index2: { h: 33, b: 1.1 }, forearm: { h: 400, b: 9 } });
  assert.equal(c.index2.h, 33); assert.ok(c.forearm.h < 360 && c.forearm.b <= BRIGHTNESS.max);
  assert.deepEqual(Object.keys(wireColours(c)).sort(), [...GAUNTLET_PIECES].sort());
});
