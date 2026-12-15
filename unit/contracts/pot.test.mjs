// Contract: client/pot/index.js (lane A4; the Pot's handles). Uses a headless ctx.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Pot from '../../client/pot/index.js';
import { pending, headlessCtx } from './_pending.mjs';
const P = pending(Pot, 'A4');

test('every handle exists and returns a promise or nothing; calls wake the stage', async () => {
  const h = headlessCtx();
  const pot = Pot.createPot(/** @type {any} */ (h.ctx));
  for (const k of ['setSeats', 'restore', 'dispose']) assert.equal(typeof pot[k], 'function', k);
  for (const [group, fns] of Object.entries({ doors: ['set', 'isOpen'], beams: ['set'], spark: ['in', 'out', 'at'], signs: ['show', 'swing', 'hide'], bowl: ['setEnergy', 'setColour', 'burst'], rough: ['show', 'hide'], lightning: ['strike'], pour: ['to'], tally: ['show', 'hide'], spin: ['start', 'stop'], crown: ['moveTo'] }))
    for (const f of fns) assert.equal(typeof pot[group][f], 'function', `${group}.${f}`);
  await pot.doors.set(0, true);
  assert.ok(h.wakes() > 0);
  assert.ok(h.ctx.scene.children.length > 0);
});
test('the real Pot builds the stem, bowl, doors and signs (A4)', P, () => {
  const pot = Pot.createPot(/** @type {any} */ (headlessCtx().ctx));
  assert.ok(pot.root.getObjectByName('pot:bowl') && pot.root.getObjectByName('pot:door:0'));
});
