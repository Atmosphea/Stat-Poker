// Contract: client/table/index.js (lane A4; the table's handles).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Table from '../../client/table/index.js';
import { pending, headlessCtx } from './_pending.mjs';
const P = pending(Table, 'A4');

test('every handle exists; setSeats rebuilds for n = 2–8', () => {
  const { ctx } = headlessCtx();
  const t = Table.createTable(/** @type {any} */ (ctx), { n: 4, you: 0, mat: 'velvet', background: 'wood', hue: 350 });
  for (const k of ['setSeats', 'setMat', 'setBackground', 'restore', 'dispose']) assert.equal(typeof t[k], 'function', k);
  for (const [g, fns] of Object.entries({ towers: ['set', 'top'], pedestal: ['set'], slider: ['set', 'votes', 'onToggle'], buttons: ['checkLabel'] }))
    for (const f of fns) assert.equal(typeof t[g][f], 'function', `${g}.${f}`);
  for (let n = 2; n <= 8; n++) t.setSeats(n, 0);
  assert.ok(t.matMesh && t.backgroundMesh);
});
test('the real table: towers, pedestal and slider box at the layout anchors (A4)', P, () => {
  const t = Table.createTable(/** @type {any} */ (headlessCtx().ctx), { n: 4, you: 0, mat: 'velvet', background: 'wood', hue: 350 });
  assert.ok(t.root.getObjectByName('table:slider:0'));
});
