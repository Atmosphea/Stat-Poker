// WP-02 pass 3 (lane C, items 82-83): an ante step between EVERY hand; late joiners buy in there; n grows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../../shared/flow.js';
import { ROUND2, ROUND3, SEATS, BUY_INS } from '../../shared/config.js';
import { validate } from '../../shared/protocol.js';
import { Table, tableAtWaiting } from '../a2/sim.mjs';

const NONE = { G: 0, S: 0, K: 0 };
/** play the current hand out with folds and checks; returns once the table leaves 'hand' */
function playOut(t) {
  for (let g = 0; g < 60 && t.state.state === 'hand'; g++) {
    const sn = F.publicSnapshot(t.state, t.now);
    t.send(sn.turn, { t: 'action', kind: sn.toCall > 0 ? 'fold' : 'check', coins: NONE });
  }
  assert.equal(t.state.state, 'tally');
}
/** to the end of the tally (its own timer: show + magnet + tally marks): the ante step is on */
const toStep = t => { const at = t.state.timers.tally; t.advanceTo(at - 1); assert.equal(t.state.state, 'tally'); t.advanceTo(at); assert.equal(t.state.state, 'anteUp'); assert.equal(F.publicSnapshot(t.state, t.now).between, true); };
const stats = i => Array.from({ length: 12 }, (_, k) => ({ id: `s.${k}`, group: 'g', label: `Stat ${k}`, value: 200 + i * 10 + k, unit: 'u' }));

test('config: the ante step has a default length', () => {
  assert.ok(ROUND2.anteStepMs >= 5000 && ROUND2.anteStepMs <= 12000);
});

test('between every hand there is an ante step; no ante = not in (round 3: the step waits until two are in); the hand starts when it ends', () => {
  // replaces "no choice = same as last hand": in round 3 (item 89) whoever has not pressed Ante up sits the hand out
  const t = tableAtWaiting(4);
  t.toBet();
  assert.equal(t.state.handNo, 1);
  playOut(t); toStep(t);
  const c = t.state.countdown;
  assert.ok(c && c.ms > 0, 'the existing countdown runs');
  assert.equal(c.ms, ROUND3.anteStepMs + ROUND2.anteStepLeadMs, 'after a hand the step has the lead added');
  // nobody antes: the timer re-arms the step (fewer than two in), no hand
  t.advanceTo(c.endsAt + 5);
  assert.equal(t.state.state, 'anteUp');
  assert.equal(t.state.handNo, 1);
  assert.ok(t.state.countdown.endsAt > t.now, 'still counting');
  for (let i = 0; i < 4; i++) t.send(i, { t: 'ante' });
  t.toBet();
  assert.equal(t.state.state, 'hand', 'the same four play hand 2');
  assert.equal(t.state.handNo, 2);
  assert.deepEqual(t.state.hand.dealtIn, [0, 1, 2, 3]);
});

test('round 3: not anteing sits one hand out, the next step asks again; everyone anteing ends the step at once', () => {
  // replaces the Spectate / Fold choices of the step (removed in round 3, item 89)
  const t = tableAtWaiting(4);
  t.toBet();
  playOut(t); toStep(t);
  t.send(0, { t: 'anteChoice', choice: 'ante' });
  t.send(3, { t: 'ante' });
  assert.equal(t.state.state, 'anteUp', 'seats 1 and 2 have not pressed yet');
  t.advanceTo(t.state.countdown.endsAt + 5);
  t.toBet();
  assert.equal(t.state.handNo, 2);
  assert.deepEqual(t.state.hand.dealtIn, [0, 3]);
  playOut(t); toStep(t);
  const from = t.now;
  for (let i = 0; i < 4; i++) t.send(i, { t: 'ante' });
  assert.equal(t.state.state, 'countdown', 'all four in: the step ends at once');
  assert.equal(t.now, from);
  t.toBet();
  assert.deepEqual(t.state.hand.dealtIn, [0, 1, 2, 3], 'sitting out lasted one hand');
});

test('4 players, a 5th joins at hand 2 and plays hand 3: buy-in in the ledger, n grows, the door comes, money exact', () => {
  const t = tableAtWaiting(4); // a table of exactly four
  assert.equal(t.state.n, 4);
  t.toBet();
  playOut(t); toStep(t); t.toBet();
  assert.equal(t.state.handNo, 2);
  const row = BUY_INS.find(b => b.id === t.state.settings.buyIn);
  const before = F.publicSnapshot(t.state, t.now);
  assert.deepEqual(before.doors, [0, 1, 2, 3]);
  // the 5th joins during hand 2: the table grows to 5; they watch
  const seat = t.join('Late5');
  assert.equal(seat, 4);
  let snap = F.publicSnapshot(t.state, t.now);
  assert.equal(snap.n, 5);
  assert.equal(snap.seats[4].spectator, true);
  assert.deepEqual(snap.doors, [0, 1, 2, 3], 'no door yet');
  assert.equal(t.send(4, { t: 'anteChoice', choice: 'ante' }).reject.code, 'wrong-state', 'not mid-hand');
  playOut(t); toStep(t);
  assert.equal(F.publicSnapshot(t.state, t.now).doors.length, 4, 'doors change when the next hand is dealt');
  // the ante step: the late joiner fills in the join paper, loads and picks; the table buy-in lands with the picks (round 3 item 88)
  assert.equal(t.send(4, { t: 'anteChoice', choice: 'ante' }).reject, undefined);
  assert.equal(t.state.seats[4].anted, true);
  assert.equal(t.state.seats[4].bought, 0, 'no buy-in at the join paper');
  t.send(4, { t: 'stats', adapter: 'valheim', stats: Array.from({ length: 12 }, (_, k) => ({ id: `s.${k}`, group: 'g', label: `Stat ${k}`, value: 7770 + k, unit: 'u' })) });
  t.send(4, { t: 'picks', ids: ['s.0', 's.4', 's.8'] });
  assert.equal(t.state.seats[4].bought, row.knuts);
  assert.equal(t.state.ledger.bought[4], row.knuts, 'recorded in the ledger like any buy-in');
  assert.equal(t.state.state, 'anteUp', 'still the step');
  for (let i = 0; i < 5; i++) t.send(i, { t: 'ante' });
  assert.deepEqual(t.events.filter(e => e.e === 'antesFly').at(-1).d.seats, [0, 1, 2, 3, 4]);
  t.toBet();
  assert.equal(t.state.state, 'hand');
  assert.equal(t.state.handNo, 3);
  assert.deepEqual(t.state.hand.dealtIn, [0, 1, 2, 3, 4]);
  snap = F.publicSnapshot(t.state, t.now);
  assert.deepEqual(snap.doors, [0, 1, 2, 3, 4], 'snap.doors gains the new door from hand 3');
  assert.equal(snap.n, 5);
  // hidden values: nobody else's stats or picks are in anyone's view
  for (const k of [0, 1, 2, 3, 4]) {
    const v = F.viewFor(t.state, k, t.now);
    for (const p of v.snap.seats) assert.ok(!('stats' in p) && !('picks' in p), 'no stats or picks on a seat in the public snapshot');
    if (k !== 4) assert.ok(!JSON.stringify(v).includes('777'), `seat ${k} never sees the late joiner's values`);
    assert.deepEqual(v.snap.lastPicks, t.state.seats[k].picks);
  }
  // the money invariant holds after every step of the new hand and to the end
  assert.equal(F.moneyCheck(t.state, t.engine).ok, true);
  playOut(t);
  assert.equal(F.moneyCheck(t.state, t.engine).ok, true);
  const total = t.state.seats.reduce((a, p) => a + p.bought, 0);
  assert.equal(total, row.knuts * 5, 'five buy-ins in all');
});

test('a new joiner who does not choose spectates; they can still ante up at the next step', () => {
  const t = tableAtWaiting(4);
  t.toBet();
  t.join('Late5');
  playOut(t); toStep(t);
  for (let i = 0; i < 4; i++) t.send(i, { t: 'ante' });
  // fix wave 3 item 3: the joiner (join paper up) counts as undecided, at most ROUND3.joinHoldMs; then the step goes on without them
  assert.equal(t.state.state, 'anteUp', 'held for the joiner');
  assert.equal(t.state.countdown.hold, 'join');
  t.tick(ROUND3.joinHoldMs + 10);
  assert.equal(t.state.state, 'countdown', 'the cap ends the hold; everyone else is in, so the antes fly');
  t.toBet();
  assert.equal(t.state.handNo, 2);
  assert.deepEqual(t.state.hand.dealtIn, [0, 1, 2, 3]);
  assert.equal(F.publicSnapshot(t.state, t.now).seats[4].spectator, true);
  assert.equal(t.state.seats[4].anted, false);
  assert.equal(t.state.ledger.bought[4] ?? 0, 0, 'no buy-in until they pick');
  playOut(t); toStep(t);
  assert.equal(t.send(4, { t: 'anteChoice', choice: 'ante' }).reject, undefined);
});

test('the table stops growing at the maximum; a full table refuses', () => {
  const n = SEATS.max;
  const t = tableAtWaiting(n);
  assert.equal(t.join('Nine'), null);
});

test('the snapshot with `between` still validates', () => {
  const t = tableAtWaiting(3);
  assert.ok(validate({ v: 1, t: 'snap', snap: F.publicSnapshot(t.state, t.now) }, 's2c').ok, 'the first step too');
  t.toBet();
  playOut(t); toStep(t);
  assert.ok(validate({ v: 1, t: 'snap', snap: F.publicSnapshot(t.state, t.now) }, 's2c').ok);
});

test('cashing out during the ante step ends the game', () => {
  const t = tableAtWaiting(3);
  t.toBet();
  playOut(t); toStep(t);
  t.send(0, { t: 'ante' }); // an ante pressed in the step moves no money yet
  for (let i = 0; i < 3; i++) t.send(i, { t: 'slider', bar: 'cashOut', on: true });
  assert.equal(t.state.state, 'end');
});
