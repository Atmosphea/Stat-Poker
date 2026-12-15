// Contract: shared/drawpile.js (lane A1; plan "The draw pile").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../../shared/drawpile.js';
import { pending } from './_pending.mjs';
const P = pending(D, 'A1');
const stats = (vals) => vals.map((v, i) => ({ id: `g.x.s${i}`, group: 'records', label: `S${i}`, unit: 'u', value: v }));

test('picks join the pool once each; draws come from the pool and leave it', P, () => {
  let s = D.createPile();
  s = D.addPicks(s, 0, ['g.x.s0', 'g.x.s1'], stats([1, 2, 3]));
  s = D.addPicks(s, 1, ['g.x.s1', 'g.x.s2'], stats([4, 5, 6]));
  assert.equal(D.remaining(s), 3);
  const seen = new Set();
  for (let i = 0; i < 3; i++) { const r = D.draw(s, () => 0.5); s = r.state; assert.ok(!seen.has(r.id)); seen.add(r.id); }
  assert.equal(D.remaining(s), 0);
});
test('valueFor gives each seat their own value for a drawn stat', P, () => {
  let s = D.createPile();
  s = D.addPicks(s, 0, ['g.x.s0'], stats([10, 20]));
  s = D.addPicks(s, 1, ['g.x.s1'], stats([30, 40]));
  assert.equal(D.valueFor(s, 0, 'g.x.s1'), 20);
  assert.equal(D.valueFor(s, 1, 'g.x.s0'), 30);
});
