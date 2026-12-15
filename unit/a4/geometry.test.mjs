// Lane A4: the spark's spiral path, coin towers, and every installation piece inside its bounds
// with nothing overlapping for n = 2–8 (a4-table.md acceptance 1 and 3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitHelix, seatPath, orbitAt } from '../../client/pot/spiral.js';
import { splitTowers } from '../../client/table/towers.js';
import { layoutFor, anchorShapes, shapesOverlap, shapeSamples, starOutline, signedDistance } from '../../shared/layout.js';
import potMap from '../../assets/pot-map.json' with { type: 'json' };

const M = { door: { radiusCm: potMap.doorBand.radiusCm, zCm: potMap.doorBand.zCm }, spiral: fitHelix(potMap.stem, potMap.spiral), bowl: potMap.bowl, orbitR: 4.2, orbitZ: 1.2, orbitMs: 2600 };

test('the helix has ≥ 24 points inside the stem, bottom to top', () => {
  const h = M.spiral;
  assert.ok(h.length >= 24);
  for (const p of h) assert.ok(Math.hypot(p.x, p.y) < potMap.stem.radiusCm);
  assert.equal(h[0].z, potMap.stem.z0Cm); assert.equal(h[h.length - 1].z, potMap.stem.z1Cm);
});

test('every seat path starts at its own door and ends in the bowl orbit', () => {
  for (let n = 2; n <= 8; n++) for (const a of layoutFor(n, 0).angles) {
    const p = seatPath(a, M);
    const s = p.at(0), e = p.at(1);
    assert.ok(Math.abs(Math.atan2(s.y, s.x) - a) < 1e-9 || Math.abs(Math.abs(Math.atan2(s.y, s.x) - a) - 2 * Math.PI) < 1e-9);
    assert.ok(Math.abs(s.z - potMap.doorBand.zCm) < 1e-9);
    assert.ok(Math.abs(Math.hypot(e.x, e.y) - 4.2) < 1e-6 && e.z > potMap.bowl.centre[2]);
    // monotone in height through the stem
    let lastZ = -1; for (let t = 0.2; t <= 0.8; t += 0.05) { const z = p.at(t).z; assert.ok(z >= lastZ - 1e-9); lastZ = z; }
    const o = orbitAt(a, 0, M); assert.ok(Math.abs(Math.hypot(o.x, o.y) - 4.2) < 1e-6);
  }
});

test('towers: one kind each, ≤ 20, ≤ 6 towers, coins conserved', () => {
  for (const c of [{ G: 0, S: 15, K: 58 }, { G: 7, S: 15, K: 58 }, { G: 0, S: 0, K: 0 }, { G: 40, S: 40, K: 200 }, { G: 1, S: 0, K: 0 }]) {
    const t = splitTowers(c);
    assert.ok(t.length <= 6, JSON.stringify(t));
    for (const k of ['G', 'S', 'K']) assert.equal(t.filter(x => x.kind === k).reduce((a, x) => a + x.count, 0), c[k]);
    if (c.G + c.S + c.K <= 120 && t.length < 6) for (const x of t) assert.ok(x.count <= 20);
  }
  assert.deepEqual(splitTowers({ G: 7, S: 15, K: 58 }).map(x => x.count), [7, 15, 20, 20, 18]);
});

test('n = 2–8: every installation piece inside its wedge (slider off the mat), no overlaps, yours at the bottom', () => {
  for (let n = 2; n <= 8; n++) {
    const L = layoutFor(n, 0);
    assert.ok(Math.abs(L.angles[0] + Math.PI / 2) < 1e-9, 'your seat points down the screen');
    const all = [];
    L.seats.forEach((A, i) => {
      for (const { name, shape } of anchorShapes(A)) {
        all.push({ seat: i, name, shape });
        // round 3 item 93: the towers stand on the bank mat, outside the betting installation
        if (/^tower/.test(name)) { for (const p of shapeSamples(shape)) assert.ok(L.seats[i].bank.contains(p.x, p.y), `n=${n} seat ${i} ${name} leaves its bank`); continue; }
        if (name === 'slider') {
          for (const p of shapeSamples(shape)) assert.ok(signedDistance(L.star, p.x, p.y) < 0, `n=${n} seat ${i} slider on the mat`);
          continue;
        }
        for (const p of shapeSamples(shape)) assert.ok(L.bounds[i].distance(p.x, p.y) >= -1e-6, `n=${n} seat ${i} ${name} leaves its installation`);
        // and clear of the gilded border
        for (const p of shapeSamples(shape)) assert.ok(signedDistance(starOutline(n, 0), p.x, p.y) >= 2.5 - 1e-6, `n=${n} ${name} under the border`);
      }
    });
    // the 3D slider box is not on the table (WP-02 item 24; round 3 item 98)
    for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++)
      if (all[a].name !== 'slider' && all[b].name !== 'slider') assert.ok(!shapesOverlap(all[a].shape, all[b].shape), `n=${n}: seat ${all[a].seat} ${all[a].name} overlaps seat ${all[b].seat} ${all[b].name}`);
  }
});
