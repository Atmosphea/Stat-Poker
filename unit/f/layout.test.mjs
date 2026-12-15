// Lane F: shared/layout.js places every anchor for n = 2–8 with nothing overlapping.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import L, { layoutFor, anchors, anchorShapes, shapesOverlap, shapeSamples, starOutline, inPolygon, signedDistance, seatAngle, toTable, fromTable, installationBounds, seatAt, armHalfWidth } from '../../shared/layout.js';
import { TABLE } from '../../shared/config.js';
import { bankOf, matOutline } from '../../shared/layout.js';

const NS = [2, 3, 4, 5, 6, 7, 8];
const deg = r => r * 180 / Math.PI;

test('your seat is at the bottom; seats go to your left (clockwise from above)', () => {
  for (const n of NS) for (let you = 0; you < n; you++) {
    assert.ok(Math.abs(deg(seatAngle(n, you, you)) + 90) < 1e-9, `n=${n} you=${you}`);
    const left = toTable(seatAngle(n, (you + 1) % n, you), 50, 0);
    assert.ok(left.x < 0, `seat ${you}+1 is on your left for n=${n}`);
    const angles = L.seatAngles(n, you);
    assert.equal(new Set(angles.map(a => a.toFixed(6))).size, n);
  }
});

test('star outline: points at 70 cm, valleys at 44 cm, 2n corners', () => {
  for (const n of NS) {
    const s = starOutline(n);
    assert.equal(s.length, 2 * n);
    s.forEach((p, k) => assert.ok(Math.abs(Math.hypot(p.x, p.y) - (k % 2 ? TABLE.valleyR : TABLE.pointR)) < 1e-9));
  }
});

test('toTable and fromTable are inverse; + lat is the seat player\'s right', () => {
  const a = seatAngle(8, 3, 0);
  const p = toTable(a, 33, -6), q = fromTable(a, p.x, p.y);
  assert.ok(Math.abs(q.d - 33) < 1e-9 && Math.abs(q.lat + 6) < 1e-9);
  const mine = toTable(seatAngle(4, 0, 0), 40, 6);
  assert.ok(mine.x > 0 && mine.y < 0);
});

test('every mat anchor lies on the mat, inside its own wedge, outside the spark ring and clear of the gilded border', () => {
  for (const n of NS) for (let i = 0; i < n; i++) {
    const A = anchors(n, i, 0), star = starOutline(n), wedge = L.wedge(n, i, 0);
    for (const { name, shape } of anchorShapes(A)) {
      if (name === 'slider') continue;
      // round 3 item 93: the towers stand on the bank mat (the half disc on the arm's left edge), not on the betting mat
      if (/^tower/.test(name)) {
        const bank = bankOf(n, i, 0), out = matOutline(n, 0, 64);
        for (const p of shapeSamples(shape)) {
          assert.ok(bank.contains(p.x, p.y), `n=${n} seat ${i} ${name} leaves its bank mat`);
          // clear of the gilded border, except the P-side bottom tower of the narrow 7- and 8-seat arms (1.2 cm in)
          assert.ok(signedDistance(out, p.x, p.y) >= (n >= 7 ? 1.2 : TABLE.borderCm) - 1e-6, `n=${n} seat ${i} ${name} under the border`);
        }
        continue;
      }
      for (const p of shapeSamples(shape)) {
        assert.ok(signedDistance(star, p.x, p.y) >= TABLE.borderCm - 1e-6, `n=${n} seat ${i} ${name} reaches the border at (${p.x.toFixed(1)}, ${p.y.toFixed(1)})`);
        assert.ok(inPolygon(wedge, p.x, p.y) || signedDistance(wedge, p.x, p.y) > -1e-6, `n=${n} seat ${i} ${name} leaves its wedge`);
        assert.ok(Math.hypot(p.x, p.y) >= TABLE.sparkRingR, `n=${n} seat ${i} ${name} inside the spark ring`);
      }
    }
  }
});

test('the slider box sits off the mat, past the gilded border, at your right hand', () => {
  for (const n of NS) for (let i = 0; i < n; i++) {
    const A = anchors(n, i, 0), star = starOutline(n);
    for (const p of shapeSamples(A.slider)) assert.ok(signedDistance(star, p.x, p.y) <= -TABLE.anchors.slider.clearCm + 1e-6, `n=${n} seat ${i} slider on the mat`);
    const local = fromTable(A.axis, A.slider.x, A.slider.y);
    assert.ok(local.lat >= TABLE.anchors.slider.lat - 1e-9, `n=${n}: slider on the right`);
    assert.ok(Math.abs(local.d - TABLE.anchors.slider.d) < 1e-9);
  }
  // 8 seats (the narrowest wedge the anchors were made for): exactly the spec's +18 cm
  // WP-02 item 65: the mat is bigger, so the box sits at least 18 cm out (it moves out until it clears the larger star)
  for (const n of [8]) assert.ok(fromTable(anchors(n, 0).axis, anchors(n, 0).slider.x, anchors(n, 0).slider.y).lat >= 18 - 1e-9, `n=${n}`);
});

test('nothing overlaps: inside one installation, and between all installations, for n = 2–8', () => {
  for (const n of NS) {
    const all = [];
    for (let i = 0; i < n; i++) for (const s of anchorShapes(anchors(n, i, 0))) all.push({ ...s, seat: i });
    for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++) {
      const A = all[a], B = all[b];
      // the 3D slider box has not been on the table since WP-02 item 24 (round 3 item 98: the settings block is DOM, off the mat)
      if (A.name === 'slider' || B.name === 'slider') continue;
      assert.ok(!shapesOverlap(A.shape, B.shape), `n=${n}: seat ${A.seat} ${A.name} overlaps seat ${B.seat} ${B.name}`);
    }
  }
});

test('the anchors keep their table.md distances and offsets in every wedge', () => {
  const A = TABLE.anchors;
  for (const n of NS) {
    const s = anchors(n, 0, 0);
    const chk = (shape, d, lat) => { const q = fromTable(s.axis, shape.x, shape.y); assert.ok(Math.abs(q.d - d) < 1e-9 && Math.abs(q.lat - lat) < 1e-9, `n=${n}`); };
    chk(s.deboss, A.deboss.d, A.deboss.lat); chk(s.check, A.check.d, A.check.lat); chk(s.fold, A.fold.d, A.fold.lat);
    chk(s.inkwell, A.inkwell.d, A.inkwell.lat); chk(s.pedestal, A.pedestal.d, A.pedestal.lat);
    assert.equal(s.towers.length, 6);
    // round 3 item 93: the six towers are on the bank mat, on the arm's left (negative lateral), beside the counter
    for (const t of s.towers) { const q = fromTable(s.axis, t.x, t.y); assert.ok(q.lat < 0 && bankOf(n, 0, 0).contains(t.x, t.y), 'tower in the bank'); }
    assert.ok(bankOf(n, 0, 0).contains(s.bankCounter.x, s.bankCounter.y), 'the counter in the bank');
    assert.equal(s.deboss.w, 18); assert.equal(s.deboss.h, 6); // WP-02 items 15, 78
    assert.ok(s.check.r >= 5 && s.fold.r >= 3.8); assert.equal(s.inkwell.r, 2.2); // WP-02 item 78: Call / Check / Fold big
    assert.equal(s.pedestal.w, 6); assert.equal(s.pedestal.h, 4.5); // WP-02 item 65: the far end of a bigger mat is narrow
    assert.equal(s.slider.w, 10); assert.equal(s.slider.h, 7);
    assert.equal(s.sparkRing.r, 15); assert.equal(s.pot.r, 9);
    assert.ok(Math.abs(Math.hypot(s.beam.to.x, s.beam.to.y) - 28) < 1e-9);
  }
});

test('installation bounds: the throw zone and anchors are inside; the spark ring and other wedges are not', () => {
  for (const n of NS) for (let i = 0; i < n; i++) {
    const b = installationBounds(n, i, 0), A = anchors(n, i, 0);
    const mid = toTable(A.axis, (TABLE.throwR0 + TABLE.throwR1) / 2, 0);
    assert.ok(b.contains(mid.x, mid.y));
    assert.ok(b.contains(A.check.x, A.check.y));
    assert.ok(!b.contains(0, 0));
    const other = toTable(seatAngle(n, (i + 1) % n, 0), 40, 0);
    assert.ok(!b.contains(other.x, other.y));
    assert.equal(seatAt(n, A.check.x, A.check.y, 0), i);
  }
});

test('layoutFor has every part for every n and seat', () => {
  for (const n of NS) for (let you = 0; you < n; you++) {
    const l = layoutFor(n, you);
    assert.equal(l.seats.length, n); assert.equal(l.wedges.length, n); assert.equal(l.bounds.length, n); assert.equal(l.dividers.length, n);
    assert.equal(l.star.length, 2 * n);
    assert.ok(Math.abs(deg(l.seats[you].axis) + 90) < 1e-9);
  }
  assert.throws(() => layoutFor(1)); assert.throws(() => layoutFor(9));
  assert.ok(armHalfWidth(8, 55) > 4 && armHalfWidth(8, 80) === 0);
});
