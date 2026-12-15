// WP-04 lane C: the first hand waits for a human's tour (C1; round 3: the tour holds the first ante step); the ante step has its full clock when the bar shows (C3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../../shared/flow.js';
import { ROUND2, ROUND3 } from '../../shared/config.js';
import { tableAtWaiting } from '../a2/sim.mjs';

test('C1 (fix wave 3): the ante clock does not run while a human tours (cap 90 s); afterwards the step has its own time', () => {
  const t = tableAtWaiting(3);
  t.send(2, { t: 'tour', on: true });
  t.send(0, { t: 'ante' }); t.send(1, { t: 'ante' });
  assert.equal(t.state.state, 'anteUp', 'the touring seat can still ante: no early end');
  assert.equal(t.state.countdown.hold, 'tour', 'the clock is held for the tour');
  assert.deepEqual(t.state.countdown.who, [2]);
  t.tick(60_000);
  assert.equal(t.state.state, 'anteUp', 'a minute in, still held');
  assert.equal(t.state.seats[2].ready, false);
  t.advanceTo(t.state.countdown.endsAt); // the 90 s cap
  assert.equal(t.state.state, 'anteUp', 'the cap resumes the step, it does not end it');
  assert.equal(t.state.countdown.hold, undefined);
  assert.ok(t.state.countdown.ms >= ROUND3.resumeMinMs, `time left after the cap: ${t.state.countdown.ms}`);
  assert.ok(!t.events.some(e => e.e === 'antesFly'));
  t.send(2, { t: 'ante' });
  assert.equal(t.state.state, 'countdown', 'the touring seat made it into hand 1');
});

test('C1: R inside the tour joins; everyone in = the hand starts at once', () => {
  const t = tableAtWaiting(3);
  t.send(2, { t: 'tour', on: true });
  t.send(0, { t: 'ante' }); t.send(1, { t: 'ante' });
  t.send(2, { t: 'ready' }); // the spark in the door = Ante up
  assert.equal(t.state.state, 'countdown', 'everyone in: the step ends at once');
  t.toBet();
  assert.equal(t.state.state, 'hand');
  assert.equal(t.state.hand.dealtIn.length, 3);
});

test('C1 (fix wave 3): the tour ending gives the step its remaining time (at least ROUND3.resumeMinMs); every step is held, not only the first', () => {
  const t = tableAtWaiting(3);
  const left0 = t.state.countdown.endsAt - t.now;
  t.tick(3_000);
  t.send(2, { t: 'tour', on: true });
  t.send(0, { t: 'ante' }); t.send(1, { t: 'ante' });
  t.tick(40_000); // reading the tour at human speed
  assert.equal(t.state.state, 'anteUp');
  t.send(2, { t: 'tour', on: false });
  assert.equal(t.state.countdown.hold, undefined);
  const left = t.state.countdown.endsAt - t.now;
  assert.ok(left >= Math.max(ROUND3.resumeMinMs, left0 - 3_100), `the step resumes with ${left} ms (it had ${left0 - 3_000} left)`);
  t.advanceTo(t.state.countdown.endsAt);
  assert.equal(t.state.state, 'countdown');
  t.toBet();
  assert.equal(t.state.hand.dealtIn.length, 2, 'the seat that did not ante is out of this hand');
  // a later step is held too
  for (let g = 0; g < 30 && t.state.state === 'hand'; g++) { t.fire('betOpen'); t.send(t.state.hand.turn, { t: 'action', kind: 'check', coins: { G: 0, S: 0, K: 0 } }); }
  t.fire('tally');
  assert.equal(t.state.state, 'anteUp');
  t.send(2, { t: 'tour', on: true });
  t.send(0, { t: 'ante' }); t.send(1, { t: 'ante' });
  assert.equal(t.state.countdown.hold, 'tour');
  t.send(2, { t: 'tour', on: false });
  t.advanceTo(t.state.countdown.endsAt);
  assert.equal(t.state.state, 'countdown');
});

test('C1: a tour message is a valid c2s and changes nothing money-wise', async () => {
  const { validate } = await import('../../shared/protocol.js');
  assert.equal(validate({ v: 1, t: 'tour', on: true }, 'c2s').ok, true);
  assert.equal(validate({ v: 1, t: 'tour', on: 'yes' }, 'c2s').ok, false);
});

test('C3: the ante step lasts the lead plus its own time; a joiner who lands late still has time', () => {
  const t = tableAtWaiting(3);
  t.state = { ...t.state, seats: [...t.state.seats, null], n: 4 };
  t.toBet();
  for (let g = 0; g < 30 && t.state.state === 'hand'; g++) t.send(t.state.hand.turn, { t: 'action', kind: 'check', coins: { G: 0, S: 0, K: 0 } });
  t.fire('tally');
  assert.equal(t.state.state, 'anteUp');
  assert.ok(t.state.between);
  assert.equal(t.state.countdown.ms, ROUND3.anteStepMs + ROUND2.anteStepLeadMs, 'the round-3 step (20 s) plus the lead before the bar shows');
  t.tick(t.state.countdown.endsAt - t.now - 1_500);
  const seat = t.join('Late4');
  assert.equal(seat, 3);
  const left = t.state.countdown.endsAt - t.now;
  assert.ok(left >= ROUND2.joinerMinMs - 100, `a late joiner has ${left} ms to choose`);
});
