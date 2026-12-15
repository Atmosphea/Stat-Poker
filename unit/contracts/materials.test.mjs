// Contract: client/materials/index.js (lane A5; table.md "Mats" and "Backgrounds").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../../client/materials/index.js';
import { MATS, BACKGROUNDS } from '../../shared/config.js';
import { pending } from './_pending.mjs';
const P = pending(M, 'A5');

test('every mat and background gives a material; the same call gives the same one', () => {
  for (const m of MATS) { const a = M.mat(m, { hue: 350 }); assert.ok(a && a.isMaterial); assert.equal(M.mat(m, { hue: 350 }), a); }
  for (const b of BACKGROUNDS) assert.ok(M.background(b).isMaterial);
});
test('deboss, wash, foldFill and restore exist and do not throw', () => {
  M.deboss(0, 'BOARS KILLED'); M.wash(0, 'win'); M.foldFill(0, 0.5); M.restore();
});
test('real materials: textured, physically based (A5)', P, () => {
  const v = M.mat('velvet', { hue: 350 });
  assert.ok(v.map || v.normalMap, 'velvet has textures');
  assert.ok(M.background('marble').roughnessMap || M.background('marble').map);
});
