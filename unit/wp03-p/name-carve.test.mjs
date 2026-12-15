// WP-03 fix wave, lane P (checker 15 / 77 / I-12): the drawn name's carve layout, pure parts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameBox, balance, layoutName, NAME_PX } from '../../client/materials/name-carve.js';
import C from '../../client/config/r2p.js';
import R1S from '../../client/config/r1s.js';

// a stand-in for canvas measureText: Grenze Gotisch measured ≤ 0.36 em per character in Chromium (the
// browser run fitted "the last hit" at 145 px in 677 px); 0.40 here, a little wider, to keep a margin
const measure = (/** @type {string} */ s, /** @type {number} */ px) => s.length * px * 0.40;
const CFG = { r0: R1S.carve.r0, r1: R1S.carve.r1, arcFrac: C.carve.arcFrac, maxHeightCm: C.carve.maxHeightCm };
const LONG = 'Kills where you landed the last hit';

/** the layout for n seats, in the map's pixels, and the capital height on the cloth (cm) */
function laid(text, n) {
  const box = nameBox(n, CFG);
  const [CW, CH] = NAME_PX, A = box.W / box.H;
  const wpx = A >= CW / CH ? CW : Math.round(CH * A), hpx = A >= CW / CH ? Math.round(CW / A) : CH;
  const L = layoutName(text, wpx, hpx, measure);
  return { ...L, box, letterCm: L.px * 0.68 * (box.H / hpx), wpx, hpx };
}

test('the box: the slice gets narrower with more seats, the height is capped', () => {
  const b2 = nameBox(2, CFG), b4 = nameBox(4, CFG), b8 = nameBox(8, CFG);
  assert.ok(b2.W > b4.W && b4.W > b8.W);
  for (const b of [b2, b4, b8]) assert.ok(b.H <= C.carve.maxHeightCm + 1e-9 && b.H <= CFG.r1 - CFG.r0);
});

test('balance: k lines at word breaks with the longest line as short as possible, words kept in order', () => {
  const w = LONG.split(' ');
  const two = balance(w, 2, s => s.length);
  assert.equal(two.length, 2);
  assert.equal(two.join(' '), LONG);
  assert.ok(Math.abs(two[0].length - two[1].length) <= 6);
  const three = balance(w, 3, s => s.length);
  assert.equal(three.length, 3);
  assert.equal(three.join(' '), LONG);
  assert.deepEqual(balance(['Deaths'], 2, s => s.length), ['Deaths']);
});

test('a long name wraps and stays big at every seat count (≥ minLetterCm), never squashed', () => {
  for (let n = 2; n <= 8; n++) {
    const L = laid(LONG, n);
    assert.ok(L.lines.length >= 2 || n <= 2, `n=${n} lines ${L.lines.length}`);
    assert.equal(L.lines.join(' '), LONG);
    assert.ok(L.letterCm >= C.carve.minLetterCm, `n=${n}: ${L.letterCm.toFixed(2)} cm`);
    // every line fits the width at that size
    for (const l of L.lines) assert.ok(measure(l, L.px) <= L.wpx * 0.94 + 1e-6);
  }
});

test('round 1 for comparison: one line shrunk to 94 % of 512 px came out well under the new size (< 1 / 1.6)', () => {
  const L = laid(LONG, 4);
  // round 1: 512 × 160 px over a 31.7 × 9.9 cm box, one line
  const box = nameBox(4, CFG), oldH = Math.min(CFG.r1 - CFG.r0, box.W / 3.2);
  const oldPx = Math.min(160 * 0.78, (512 * 0.94) / (LONG.length * 0.40));
  const oldCm = oldPx * 0.68 * (oldH / 160);
  assert.ok(L.letterCm > 1.6 * oldCm, `new ${L.letterCm.toFixed(2)} vs old ${oldCm.toFixed(2)} cm`);
});

test('a short name stays on one line', () => {
  for (const n of [2, 4, 8]) assert.deepEqual(laid('Deaths', n).lines, ['Deaths']);
});

// WP-03 (checker 68, seen in this wave's frames): the tossed cloth was a single point in flight
import { clothAt, BALL_CM } from '../../client/fx/cloth-path.js';
test('cloth swap: the tossed bundle is a ball of cloth with real size, and still unfolds back to rest', () => {
  const from = { x: 80, y: 0, z: 20 };
  const pts = [];
  for (let i = 0; i < 64; i++) { const a = i / 64 * Math.PI * 2, r = (i % 8 + 1) / 8; pts.push(clothAt('toss', { x: Math.cos(a) * 60 * r, y: Math.sin(a) * 60 * r, z: 0.2 }, r, 0, from)); }
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y), zs = pts.map(p => p.z);
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  assert.ok(span > BALL_CM * 0.6 && span < BALL_CM * 1.6, `bundle ${span.toFixed(1)} cm across`);
  assert.ok(Math.max(...zs) - Math.min(...zs) > 2, 'it has height (crumpled)');
  const e = clothAt('toss', { x: 30, y: 10, z: 0.2 }, 0.5, 1, from);
  assert.ok(Math.abs(e.x - 30) < 1e-9 && Math.abs(e.y - 10) < 1e-9 && Math.abs(e.z - 0.2) < 1e-9);
});
