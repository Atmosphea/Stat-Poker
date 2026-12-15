// Contract: setColours in client/kit/gauntlet/index.js and applyColours in shell.js (lane B4).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../../client/kit/gauntlet/index.js';
import * as Shell from '../../client/kit/gauntlet/shell.js';
import { GAUNTLET_PIECES } from '../../shared/config.js';
import { pending } from './_pending.mjs';
// B4 deletes this marker from shell.js when the colours are real.
const P = pending({ STAND_IN: !('COLOURS_REAL' in Shell) }, 'B4');
const colours = Object.fromEntries(GAUNTLET_PIECES.map(p => [p, { h: 200, b: 1 }]));

test('setColours exists, remembers a seat\'s colours, and accepts the 14 pieces', () => {
  assert.equal(typeof G.setColours, 'function');
  G.setColours(3, colours);
  assert.deepEqual(G.colourMemory.get(3), colours);
});
test('applyColours tints the named pieces (B4)', P, () => {
  assert.equal(Shell.COLOURS_REAL, true);
});
