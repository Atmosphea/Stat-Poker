import { test } from 'node:test';
import assert from 'node:assert/strict';
import { playGame } from './sim.mjs';
import { scripted, real } from '../../worker/hand.js';

for (const [label, engine] of [['scripted', scripted], ['poker.js', real]]) test(`bots play a whole game through every state (${label} engine)`, () => {
  const { t } = playGame({ n: 4, seed: 3, flaky: 4, engine });
  // round 3 (items 88–90): sheet → the ante step (anteUp, between) before every hand → the short pre-draw countdown → hand;
  // 'waiting' (sparks in the door) is no longer on the path, and a hand never starts straight from the step
  for (const s of ['lobby', 'anteUp', 'sheet', 'countdown', 'hand', 'tally', 'end']) assert.ok(t.visited.has(s), `visited ${s}`);
  for (const tr of ['lobby>anteUp', 'anteUp>sheet', 'sheet>anteUp', 'anteUp>countdown', 'countdown>hand', 'hand>tally', 'tally>anteUp', 'tally>end']) assert.ok(t.transitions.has(tr), `transition ${tr}  (have ${[...t.transitions]})`);
  assert.ok(!t.visited.has('waiting'), 'no waiting state in round 3');
  assert.ok(!t.transitions.has('anteUp>hand'), 'the antes fly and the pre-draw countdown runs before every hand');
  assert.equal(t.events.filter(e => e.e === 'antesFly').length, t.hands, 'one ante step per hand');
  assert.equal(t.state.state, 'end');
  assert.ok(t.state.settle, 'settle-up present');
  assert.equal(t.state.settle.results.reduce((a, r) => a + r.cents, 0), 0);
  assert.ok(t.hands > 3, `hands ${t.hands}`);
});
