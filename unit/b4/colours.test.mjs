// Lane B4: per-piece colours (shell.js) and the inkwell's rules (client/inkwell/rules.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildGauntlet } from '../../client/kit/gauntlet/model.js';
import * as Sh from '../../client/kit/gauntlet/shell.js';
import { defaultColours, cleanColours, dragColour } from '../../client/inkwell/rules.js';
import { GAUNTLET_PIECES, BRIGHTNESS } from '../../shared/config.js';
import { ALL_PIECES, ARM_PIECES } from '../../client/kit/gauntlet/pieces.js';
import { POSES } from '../../client/kit/gauntlet/poses.js';

/** A gauntlet with its plates merged exactly as client/kit/gauntlet/index.js mergePlates does. */
function merged(lod = 1) {
  const steel = new THREE.MeshPhysicalMaterial({ name: 'gauntletSteel', color: 0xd6d8dc, metalness: 1, roughness: 0.15, clearcoat: 1 });
  const leather = new THREE.MeshPhysicalMaterial({ color: 0x3b291e, sheen: 1, sheenColor: 0x886644 });
  const m = buildGauntlet({ lod, materials: { steel, leather, rivet: new THREE.MeshPhysicalMaterial({ color: 0xa8aaae, metalness: 1 }), socket: new THREE.MeshStandardMaterial({ color: 0x301008, emissive: 0xff8a2a }) } });
  const groups = new Map();
  for (const x of m.steelMeshes) {
    if (x.material !== steel || x.isInstancedMesh || !x.parent) continue;
    const sig = Object.keys(x.geometry.attributes).sort().join(',') + (x.geometry.index ? ':i' : ':n');
    const bp = groups.get(x.parent) ?? new Map(); groups.set(x.parent, bp);
    bp.set(sig, [...(bp.get(sig) ?? []), x]);
  }
  for (const [p, bs] of groups) for (const list of bs.values()) {
    if (list.length < 2) continue;
    const g = mergeGeometries(list.map(x => { x.updateMatrix(); const g = x.geometry.clone(); g.applyMatrix4(x.matrix); return g; }), false);
    const mm = new THREE.Mesh(g, steel); mm.name = `plates-${p.name}`; p.add(mm);
    for (const x of list) x.visible = false;
  }
  return { m, steel, leather };
}

// WP-02 lane G (items 84, 86): every finger segment is its own piece now, so a mesh maps to one of
// the 14 or to a segment (its finger's colour when uncoloured); the arm's pieces live on the arm
test('every gauntlet mesh maps to a piece (the 14 or a finger segment); every finger segment is used', () => {
  const { m } = merged();
  const used = new Set();
  m.root.traverse(o => { if (o.isMesh && !o.name.startsWith('gauntlet-proxy') && !o.name.startsWith('plates-')) { const p = Sh.pieceOfMesh(o.name); assert.ok(p && ALL_PIECES.includes(p) && !ARM_PIECES.includes(p), `${o.name} → ${p}`); used.add(p); } });
  for (const p of ['thumb1', 'thumb2', 'index1', 'index2', 'index3', 'middle1', 'middle2', 'middle3', 'ring1', 'ring2', 'ring3', 'little1', 'little2', 'little3']) assert.ok(used.has(p), p);
  for (const p of GAUNTLET_PIECES.filter(p => !['thumb', 'index', 'middle', 'ring', 'little'].includes(p))) assert.ok(used.has(p), p);
});

test('tagPieces: every visible steel vertex (merged plates included) carries its piece', () => {
  const { m, steel } = merged();
  assert.ok(Sh.tagPieces(m) > 0);
  assert.equal(Sh.tagPieces(m), 0, 'idempotent');
  const pieces = new Set();
  m.root.traverse(o => {
    if (!o.isMesh || !o.visible || o.material !== steel) return;
    const a = o.geometry.attributes.vcPiece;
    assert.ok(a, `${o.name} tagged`);
    for (let i = 0; i < a.count; i++) { assert.ok(a.array[i] >= 1, `${o.name} vertex ${i} untagged`); pieces.add(Sh.STEEL_PIECES[a.array[i] - 1]); }
  });
  // the arm's four pieces (pauldron, upperArm, elbow, forearm) are on the arm's own mesh (client/arm)
  // and the whole fingers (thumb, index, …) colour through their segments (pieces.js fallbackOf)
  const FINGERS = ['thumb', 'index', 'middle', 'ring', 'little'];
  assert.deepEqual([...pieces].sort(), Sh.STEEL_PIECES.filter(p => !ARM_PIECES.includes(p) && !FINGERS.includes(p)).sort());
  // a merged hand mesh holds several pieces, in its plates' order
  const hand = m.root.getObjectByName('plates-g-hand');
  const ids = new Set(hand.geometry.attributes.vcPiece.array);
  assert.ok(ids.size >= 2, 'the hand bone holds more than one piece');
});

test('tint: default colours are exactly the base colour (the Valheim build look)', () => {
  const base = new THREE.Color(0.67, 0.68, 0.7), out = new THREE.Color();
  for (const s of [0.6, 1]) assert.deepEqual(Sh.tintColour(base, { h: 0, b: 1 }, s, out).toArray(), base.toArray());
  assert.deepEqual(Sh.tintColour(base, null, 1, out).toArray(), base.toArray());
  const { m } = merged();
  Sh.applyColours(m, defaultColours());
  for (const row of Sh.tintRow(null)) assert.deepEqual(row, [1, 1, 1]);
});

// WP-02 wave 2b (audit row 21): hue 0 is red; only the exact default {0, 1} is plain steel
test('tint: hue 0 is red (no fade near 0); only the exact default is plain steel', () => {
  const base = new THREE.Color(0.67, 0.68, 0.7), out = new THREE.Color();
  Sh.tintColour(base, { h: 0, b: 1.01 }, 0.6, out);
  assert.ok(out.r > out.g * 1.3 && out.r > out.b * 1.3, `h 0 → red ${out.toArray()}`);
  Sh.tintColour(base, { h: 0.01, b: 1 }, 0.6, out);
  assert.ok(out.r > out.g * 1.3, 'h 0.01 at b 1 → red');
  const a = Sh.tintColour(base, { h: 2, b: 1 }, 0.6, new THREE.Color()), b = Sh.tintColour(base, { h: 40, b: 1 }, 0.6, new THREE.Color());
  assert.ok(Math.abs((a.r - a.b) - (b.r - b.b)) < 0.25, 'as strong at 2° as at 40°');
  assert.equal(Sh.isPlain({ h: 0, b: 1 }), true); assert.equal(Sh.isPlain({ h: 0, b: 1.2 }), false); assert.equal(Sh.isPlain(null), true);
});

test('tint: a hue colours the piece, brightness scales it, roughness and clearcoat untouched', () => {
  const { m, steel, leather } = merged();
  const rough = steel.roughness, cc = steel.clearcoat;
  const c = defaultColours();
  c.index = { h: 120, b: 1 }; c.leather = { h: 240, b: 1.4 };
  Sh.applyColours(m, c);
  const row = Sh.tintRow(null);
  const idx = row[Sh.STEEL_PIECES.indexOf('index') + 1];
  assert.ok(idx[1] > idx[0] && idx[1] > idx[2], 'index plates turn green');
  assert.deepEqual(row[Sh.STEEL_PIECES.indexOf('cuff') + 1], [1, 1, 1], 'others untouched');
  assert.ok(leather.color.b > leather.color.r, 'leather turns blue');
  assert.ok(leather.sheenColor.b > leather.sheenColor.r, 'and its sheen');
  assert.equal(steel.roughness, rough); assert.equal(steel.clearcoat, cc);
  const base = new THREE.Color(0.5, 0.5, 0.5), a = new THREE.Color(), b = new THREE.Color();
  Sh.tintColour(base, { h: 200, b: 1 }, 0.6, a); Sh.tintColour(base, { h: 200, b: 1.6 }, 0.6, b);
  assert.ok(Math.abs(b.g / a.g - 1.6) < 1e-9);
  Sh.tintColour(base, { h: 200, b: 99 }, 0.6, b);
  assert.ok(Math.abs(b.g / a.g - BRIGHTNESS.max) < 1e-9, 'brightness clamped');
});

test('remote rows: a remote root gets its seat row, yours the own row', () => {
  const { m } = merged();
  m.root.name = 'gauntlet-remote-5';
  const c = defaultColours(); c.cuff = { h: 60, b: 1 };
  Sh.applyColours(m, c);
  const r5 = Sh.tintRow(5)[Sh.STEEL_PIECES.indexOf('cuff') + 1];
  assert.ok(r5[2] < r5[0], 'seat 5 cuff turns yellow');
});

// WP-02 item 25 (≤ 1° steps): 720 px = a full hue turn (0.5° a pixel), Shift 3600 px (0.1°)
test('drag rule: 720 px = a full hue turn, wrapping, Shift 5× finer; brightness clamped to 0.35–1.6', () => {
  assert.deepEqual(dragColour({ h: 0, b: 1 }, 720, 0), { h: 0, b: 1 });
  assert.equal(dragColour({ h: 0, b: 1 }, 180, 0).h, 90);
  assert.equal(dragColour({ h: 10, b: 1 }, -20, 0).h, 0);
  assert.equal(dragColour({ h: 10, b: 1 }, -40, 0).h, 350);
  assert.equal(dragColour({ h: 0, b: 1 }, 10, 0, true).h, 1);
  assert.equal(dragColour({ h: 0, b: 1 }, 0, -10000).b, BRIGHTNESS.max);
  assert.equal(dragColour({ h: 0, b: 1 }, 0, 10000).b, BRIGHTNESS.min);
  assert.ok(dragColour({ h: 0, b: 1 }, 0, -20).b > 1, 'up = brighter');
});

test('cleanColours: fills missing pieces, wraps hue, clamps brightness, ignores junk', () => {
  const c = cleanColours({ cuff: { h: 400, b: 9 }, thumb: { h: -30, b: 0 }, junk: 1, index: 'x' });
  assert.deepEqual(Object.keys(c).sort(), [...GAUNTLET_PIECES].sort());
  assert.deepEqual(c.cuff, { h: 40, b: BRIGHTNESS.max });
  assert.deepEqual(c.thumb, { h: 330, b: BRIGHTNESS.min });
  assert.deepEqual(c.index, { h: 0, b: 1 });
  assert.deepEqual(cleanColours(null), defaultColours());
});

test('display pose: flat and spread (fingers straight, a fan, thumb out)', () => {
  const P = POSES.display;
  for (const f of ['index', 'middle', 'ring', 'little']) assert.deepEqual(P[f].curl, [0, 0, 0]);
  assert.ok(P.index.spread - P.little.spread >= 18);
  assert.ok(P.thumb.spread1 >= 30);
});
