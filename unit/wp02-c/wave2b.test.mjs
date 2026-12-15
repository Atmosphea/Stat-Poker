// WP-02 wave 2b (lane C): row 8 (the server waits for showdown and payout), row 14 defaults, icons lookup.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROUND2, ROUND3, TIMING } from '../../shared/config.js';
import * as Flow from '../../shared/flow.js';
import { Table, tableAtWaiting } from '../a2/sim.mjs';

test('row 8: after a hand the table stays in tally for the showdown and payout the client plays, then the tally', () => {
  const t = tableAtWaiting(3);
  t.toBet();
  let guard = 0;
  while (t.state.state === 'hand' && guard++ < 200) { const h = t.state.hand; if (h?.step === 'bet') t.send(h.turn, { t: 'action', kind: 'fold', coins: { G: 0, S: 0, K: 0 } }); else t.tick(500); }
  assert.equal(t.state.state, 'tally');
  const from = t.now, ending = t.state.endingMs;
  // round 3 item 96 (replaces ROUND2.endingBaseMs/endingPerPotMs): an uncontested pot has no show, then the magnet per pot
  const pots = t.events.filter(e => e.e === 'payout').at(-1).d.pots.length;
  assert.equal(t.state.revealed.length, 0);
  assert.equal(t.state.showMs, 600);
  assert.equal(ending, 600 + pots * ROUND3.magnetMs, `endingMs ${ending}`);
  assert.equal(Flow.publicSnapshot(t.state, t.now).phase, 'showdown');
  assert.equal(t.state.timers.phase, from + t.state.showMs, 'a fresh snapshot when the showdown turns into the payout');
  assert.equal(t.send(0, { t: 'ready' }).reject.code, 'wrong-state', 'a ready in the tally changes nothing');
  t.advanceTo(from + ending - 50);
  assert.equal(Flow.publicSnapshot(t.state, t.now).phase, 'payout');
  assert.equal(t.state.state, 'tally', 'still playing the ending: ready-ups do not fast-forward it');
  t.advanceTo(from + ending + TIMING.tallyMs - 50);
  assert.equal(t.state.state, 'tally');
  t.advanceTo(from + ending + TIMING.tallyMs + 100);
  assert.notEqual(t.state.state, 'tally');
  assert.equal(t.state.state, 'anteUp');
  void ROUND2;
});
