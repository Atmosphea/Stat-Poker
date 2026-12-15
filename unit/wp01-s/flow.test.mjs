// WP-01 Round 1, lane R1-S: the server side of the owner’s play-test feedback (items 12, 16, 18, 20, 21, 26).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../../shared/flow.js';
import { validate, encode } from '../../shared/protocol.js';
import { ROUND1, ANTES, ROUND2, ROUND3 } from '../../shared/config.js';
import { Table, tableAtWaiting } from '../a2/sim.mjs';

const kinds = t => t.events.map(e => e.e);
/** different values per seat, so no draw is a void */
const statsFor = i => Array.from({ length: 12 }, (_, k) => ({ id: `s.${k}`, group: 'g', label: `Stat ${k}`, value: 100 + i * 10 + k, unit: 'u' }));
const opened = (n = 3) => {
  const t = new Table({ n });
  for (let i = 0; i < n; i++) t.join(`Pl${String.fromCharCode(65 + i)}${i}`);
  t.send(0, { t: 'setup', game: 'valheim', buyIn: 'g2', ante: 's1', picks: 3, hue: 350, seats: n });
  t.send(0, { t: 'open' });
  return t;
};
const vote = { t: 'anteUp', mat: 'velvet', background: 'wood', mode: 'reveal' };

test('contract: the new messages validate, and bad ones are refused', () => {
  assert.ok(validate({ v: 1, t: 'setAnte', ante: 29 }, 'c2s').ok);
  assert.equal(validate({ v: 1, t: 'setAnte', ante: 0 }, 'c2s').ok, false);
  assert.equal(validate({ v: 1, t: 'setAnte', ante: 1.5 }, 'c2s').ok, false);
  assert.ok(validate({ v: 1, t: 'nextRound', ready: true }, 'c2s').ok);
  assert.ok(validate({ v: 1, t: 'gameSettings', ante: 87, handTimerS: 20, mat: 'jute', background: 'marble' }, 'c2s').ok);
  assert.ok(validate({ v: 1, t: 'gameSettings' }, 'c2s').ok);
  assert.equal(validate({ v: 1, t: 'gameSettings', mat: 'silk' }, 'c2s').ok, false);
  assert.equal(validate({ v: 1, t: 'gameSettings', hue: 3 }, 'c2s').ok, false);
  for (const code of ['no-table', 'table-full', 'table-ended']) assert.ok(validate({ v: 1, t: 'error', code, msg: 'x' }, 's2c').ok);
  assert.equal(validate({ v: 1, t: 'error', code: 'nope', msg: 'x' }, 's2c').ok, false);
  assert.doesNotThrow(() => encode('error', { code: 'no-table', msg: 'That table does not exist.' }));
});

test('item 16: the ante in Knuts is in the snapshot from the moment the table opens (hand 1 included)', () => {
  const t = opened(3);
  assert.equal(F.publicSnapshot(t.state, t.now).anteKnuts, 29);
  const w = tableAtWaiting(3);
  assert.equal(F.publicSnapshot(w.state, w.now).anteKnuts, 29, 'in the first ante step too');
  w.toBet();
  const s = F.publicSnapshot(w.state, w.now);
  assert.equal(s.hand, 1); assert.equal(s.anteKnuts, 29);
  const antes = w.events.filter(e => e.e === 'ante');
  assert.ok(antes.length >= 2 && antes.every(e => e.d.knuts === 29), 'hand 1 antes 29 Knuts each');
});

test('item 21: setAnte is the host\'s alone, applies at once outside a hand, and the next hand uses it', () => {
  const t = opened(3);
  assert.equal(t.send(1, { t: 'setAnte', ante: 87 }).reject.code, 'not-host');
  t.send(0, { t: 'setAnte', ante: 40 });
  let s = F.publicSnapshot(t.state, t.now);
  assert.equal(s.anteKnuts, 40); assert.equal(s.ante, null, 'a custom amount has no chart id');
  t.send(0, { t: 'setAnte', ante: 87 });
  s = F.publicSnapshot(t.state, t.now);
  assert.equal(s.anteKnuts, 87); assert.equal(s.ante, 's3');
  assert.ok(kinds(t).includes('settings'));
});

test('item 26: gameSettings during a hand waits for its end; mat/background override the votes; the hand timer sets the ante step', () => {
  const t = tableAtWaiting(3);
  t.toBet();
  assert.equal(t.state.state, 'hand');
  assert.equal(t.send(2, { t: 'gameSettings', ante: 5 }).reject.code, 'not-host');
  t.send(0, { t: 'gameSettings', ante: 5, handTimerS: 20, mat: 'jute', background: 'marble' });
  let s = F.publicSnapshot(t.state, t.now);
  assert.equal(s.anteKnuts, 29, 'not yet');
  assert.deepEqual(s.pending, { ante: 5, handTimerS: 20, mat: 'jute', background: 'marble' });
  assert.equal(s.locked.mat, 'velvet');
  // play the hand out
  for (let g = 0; g < 20 && t.state.state === 'hand'; g++) t.send(t.state.hand.turn, { t: 'action', kind: 'check', coins: { G: 0, S: 0, K: 0 } });
  assert.equal(t.state.state, 'tally');
  s = F.publicSnapshot(t.state, t.now);
  assert.equal(s.anteKnuts, 5); assert.equal(s.ante, 'k5'); assert.equal(s.handTimerS, 20); assert.equal(s.pending, null);
  assert.deepEqual([s.locked.mat, s.locked.background], ['jute', 'marble']);
  t.fire('tally'); assert.equal(t.state.state, 'anteUp', 'the ante step between hands');
  assert.equal(t.state.countdown.ms, 20_000 + ROUND2.anteStepLeadMs, "round 3: the step lasts the host's hand timer (min 10 s), plus the lead before the bar shows (WP-04 C3)");
  t.toBet();
  assert.ok(t.events.filter(e => e.e === 'ante' && e.d.knuts === 5).length >= 2, 'hand 2 antes 5 Knuts');
  assert.equal(t.events.filter(e => e.e === 'antesFly').at(-1).d.amount, 5, 'the flying antes show the new amount');
});

test('item 26: before the first hand the host\'s mat beats the votes', () => {
  const t = tableAtWaiting(3, { votes: [0, 1, 2].map(() => ({ mat: 'lox', background: 'wood', mode: 'reveal' })) });
  t.send(0, { t: 'gameSettings', mat: 'paper' });
  t.toBet();
  assert.equal(t.state.locked.mat, 'paper');
});

test('item 12: picks carry over; a seat can change them between hands; lastPicks is only ever your own', () => {
  const t = tableAtWaiting(3);
  t.toBet();
  for (let g = 0; g < 20 && t.state.state === 'hand'; g++) t.send(t.state.hand.turn, { t: 'action', kind: 'check', coins: { G: 0, S: 0, K: 0 } });
  t.fire('tally'); assert.equal(t.state.state, 'anteUp', 'the ante step between hands (pass 3)');
  // nobody re-picks: ante (the spark) again straight away
  for (let i = 0; i < 3; i++) assert.equal(t.send(i, { t: 'ready' }).reject, undefined);
  t.fire('countdown');
  assert.equal(t.state.handNo, 2);
  const v0 = F.viewFor(t.state, 0, t.now).snap, v1 = F.viewFor(t.state, 1, t.now).snap;
  assert.deepEqual(v0.lastPicks, ['s.0', 's.3', 's.6']);
  assert.deepEqual(v1.lastPicks, ['s.1', 's.4', 's.7']);
  assert.deepEqual(F.publicSnapshot(t.state, t.now).lastPicks, []);
  // edit during a hand: accepted, the pile follows
  const before = t.state.pile.pool.slice();
  t.send(0, { t: 'picks', ids: ['s.0', 's.3', 's.11'] });
  assert.deepEqual(t.state.seats[0].picks, ['s.0', 's.3', 's.11']);
  assert.ok(t.state.pile.pool.includes('s.11') || t.state.pile.gone.includes('s.11'));
  if (before.includes('s.6')) assert.equal(t.state.pile.pool.includes('s.6'), false, 'a stat only seat 0 had leaves the pile');
  assert.equal(t.send(0, { t: 'picks', ids: ['s.0', 's.3'] }).reject.code, 'bad-picks');
});

test('replacePicks keeps a stat another seat also picked, and never re-adds a drawn one', () => {
  const pile = { pool: ['a', 'b', 'c'], gone: ['d'], picks: { 0: ['a', 'b', 'd'], 1: ['b', 'c'] }, values: {} };
  const p = F.replacePicks(pile, 0, ['c', 'd', 'e'], [{ id: 'e', value: 3 }]);
  assert.deepEqual(p.pool.sort(), ['b', 'c', 'e']);
  assert.deepEqual(p.picks[0], ['c', 'd', 'e']);
  assert.equal(p.values[0].e, 3);
});

test('item 18: the ante-up never waits forever: whoever has not anted when it ends spectates', () => {
  const t = opened(3);
  t.send(0, vote); t.send(1, vote);
  assert.equal(t.state.state, 'anteUp');
  const snap = F.publicSnapshot(t.state, t.now);
  assert.ok(snap.countdown && snap.countdown.ms === ROUND1.anteUpMs, 'the countdown shows in the snapshot');
  t.tick(ROUND1.anteUpMs + 10);
  assert.equal(t.state.state, 'sheet', 'moved on without seat 2');
  for (const i of [0, 1]) { t.send(i, { t: 'stats', adapter: 'valheim', stats: statsFor(i) }); t.send(i, { t: 'picks', ids: ['s.0', 's.1', `s.${i + 2}`] }); }
  assert.equal(t.state.state, 'anteUp'); assert.equal(t.state.between, true, 'round 3: the ante step before the first hand');
  assert.equal(t.state.seats[2].bought, 0, 'seat 2 never bought in');
  t.toBet();
  assert.equal(t.state.state, 'hand');
  assert.deepEqual(t.state.hand.dealtIn, [0, 1], 'seat 2 spectates');
  assert.equal(F.publicSnapshot(t.state, t.now).seats[2].spectator, true);
  // the spectator can still join in between hands and is dealt in later
  assert.equal(t.send(2, vote).reject.code, 'wrong-state', 'not mid-hand');
  for (let g = 0; g < 20 && t.state.state === 'hand'; g++) t.send(t.state.hand.turn, { t: 'action', kind: 'check', coins: { G: 0, S: 0, K: 0 } });
  t.fire('tally');
  assert.equal(t.send(2, vote).reject, undefined);
  assert.equal(t.state.seats[2].anted, true);
});

test('item 18: a lone ante keeps counting', () => {
  const t = opened(3);
  t.send(0, vote);
  t.tick(ROUND1.anteUpMs * 3);
  assert.equal(t.state.state, 'anteUp');
  assert.ok(t.state.countdown && t.state.countdown.endsAt > t.now, 'still counting');
  t.send(1, vote);
  t.tick(ROUND1.anteUpMs + 10);
  assert.equal(t.state.state, 'sheet');
});

test('item 18: the stat sheet moves on once two have picked and the countdown ends', () => {
  const t = opened(3);
  for (let i = 0; i < 3; i++) t.send(i, vote);
  assert.equal(t.state.state, 'sheet');
  for (const i of [0, 2]) { t.send(i, { t: 'stats', adapter: 'valheim', stats: statsFor(i) }); t.send(i, { t: 'picks', ids: ['s.0', 's.1', 's.5'] }); }
  assert.equal(t.state.state, 'sheet');
  assert.equal(F.publicSnapshot(t.state, t.now).countdown.ms, ROUND1.sheetMs);
  t.tick(ROUND1.sheetMs + 10);
  assert.equal(t.state.state, 'anteUp'); assert.equal(t.state.between, true, 'round 3: on to the ante step');
  // the late picker joins in later: the picks (and with them the buy-in) still land in the step
  t.send(1, { t: 'stats', adapter: 'valheim', stats: statsFor(1) });
  assert.equal(t.send(1, { t: 'picks', ids: ['s.0', 's.1', 's.6'] }).reject, undefined);
  assert.equal(t.state.seats[1].bought, 986);
  t.toBet();
  assert.deepEqual(t.state.hand.dealtIn, [0, 1, 2]);
});

test('item 20: nextRound is shown to the host on the end screen, and controls nothing', () => {
  const t = tableAtWaiting(3);
  assert.equal(t.send(1, { t: 'nextRound', ready: true }).reject.code, 'wrong-state');
  for (let i = 0; i < 3; i++) t.send(i, { t: 'slider', bar: 'cashOut', on: true });
  assert.equal(t.state.state, 'end');
  assert.deepEqual(F.publicSnapshot(t.state, t.now).nextRound, { 1: false, 2: false });
  t.send(1, { t: 'nextRound', ready: true });
  assert.deepEqual(F.publicSnapshot(t.state, t.now).nextRound, { 1: true, 2: false });
  assert.equal(t.state.state, 'end');
  t.send(1, { t: 'nextRound', ready: false });
  assert.deepEqual(F.publicSnapshot(t.state, t.now).nextRound, { 1: false, 2: false });
  t.send(0, { t: 'newGame' });
  assert.deepEqual(F.publicSnapshot(t.state, t.now).nextRound, {});
});

test('the ante chart still matches (sanity)', () => { assert.equal(ANTES.find(a => a.id === 's1').knuts, 29); });

test('item 17: after the last hand the table stays up through the payout before the end screen', () => {
  const t = tableAtWaiting(3);
  for (let i = 0; i < 3; i++) t.send(i, { t: 'slider', bar: 'cashOut', on: true });
  // cash out was voted in the ante step (between hands): that ends at once (no payout to watch)
  assert.equal(t.state.state, 'end');
  const u = tableAtWaiting(3);
  u.toBet();
  for (let i = 0; i < 3; i++) u.send(i, { t: 'slider', bar: 'cashOut', on: true }); // during the hand: waits for the payout
  for (let g = 0; g < 20 && u.state.state === 'hand'; g++) u.send(u.state.hand.turn, { t: 'action', kind: 'check', coins: { G: 0, S: 0, K: 0 } });
  assert.equal(u.state.state, 'tally');
  const due = u.state.timers.tally - u.now;
  assert.ok(due >= ROUND1.finalHoldMs, `the last tally holds ${due} ms`);
  u.tick(due - 100); assert.equal(u.state.state, 'tally');
  u.tick(200); assert.equal(u.state.state, 'end');
});

const checkOut = t => { for (let g = 0; g < 20 && t.state.state === 'hand'; g++) t.send(t.state.hand.turn, { t: 'action', kind: 'check', coins: { G: 0, S: 0, K: 0 } }); };

test('item 83 (round 3, item 89): before every hand each player presses Ante up; whoever does not sits that hand out, and only that hand', () => {
  // the Spectate / Fold buttons of the step are gone in round 3: not anteing is sitting the hand out
  const t = tableAtWaiting(4);
  assert.equal(t.send(0, { t: 'anteChoice', choice: 'ante' }).reject, undefined);
  assert.equal(t.state.seats[0].ready, true, 'Ante up puts your spark in');
  assert.equal(t.state.seats[0].anteIn, true);
  assert.equal(t.send(3, { t: 'ante' }).reject, undefined);
  assert.equal(t.state.state, 'anteUp', 'seats 1 and 2 have not pressed: the step runs its time');
  t.fire('anteUp');
  assert.deepEqual(t.events.filter(e => e.e === 'antesFly').at(-1).d.seats, [0, 3]);
  t.fire('countdown');
  assert.equal(t.state.state, 'hand');
  assert.deepEqual(t.state.hand.dealtIn, [0, 3]);
  assert.equal(t.send(1, { t: 'anteChoice', choice: 'ante' }).reject.code, 'wrong-state', 'not mid-hand');
  assert.equal(t.send(1, { t: 'ante' }).reject.code, 'wrong-state', 'not mid-hand');
  let snap = F.publicSnapshot(t.state, t.now);
  assert.deepEqual(snap.seats.map(p => p.spectator), [false, true, true, false]);
  assert.deepEqual(snap.seats.map(p => p.anteIn), [true, false, false, true]);
  t.fire('betOpen'); checkOut(t);
  snap = F.publicSnapshot(t.state, t.now);
  assert.deepEqual(snap.seats.map(p => p.anteIn), [false, false, false, false], 'anteIn lasts one hand');
  assert.deepEqual(snap.seats.map(p => p.sittingOut), [false, false, false, false], 'sitting one hand out does not stick');
  t.fire('tally');
  assert.equal(t.state.state, 'anteUp', 'the ante step between hands');
  t.send(1, { t: 'ante' }); t.send(2, { t: 'ante' }); t.send(3, { t: 'ante' });
  assert.equal(t.state.state, 'anteUp', 'seat 0 has not pressed yet');
  t.send(0, { t: 'ante' });
  assert.equal(t.state.state, 'countdown', 'everyone in: the step ends at once');
  t.fire('countdown');
  assert.deepEqual(t.state.hand.dealtIn, [0, 1, 2, 3]);
});

test('item 83: in the buy-in phase, Spectate and Fold count as decided; Ante up buys in with the votes', () => {
  const t = opened(3);
  t.send(0, { t: 'anteChoice', choice: 'ante', mat: 'jute', background: 'marble', mode: 'seek' });
  assert.equal(t.state.seats[0].anted, true);
  assert.equal(t.state.seats[0].vote.mat, 'jute');
  t.send(1, { t: 'anteChoice', choice: 'ante' });
  assert.equal(t.state.state, 'anteUp');
  t.send(2, { t: 'anteChoice', choice: 'spectate' });
  assert.equal(t.state.state, 'sheet', 'everyone decided: no waiting for the countdown');
  assert.equal(F.publicSnapshot(t.state, t.now).seats[2].spectator, true);
});

test('item 82: a player who joins mid-game spectates until the next ante-up', () => {
  const t = tableAtWaiting(3);
  t.state = { ...t.state, seats: [...t.state.seats, null], n: 4 };
  t.toBet();
  assert.equal(t.state.state, 'hand');
  const seat = t.join('Late4');
  assert.equal(seat, 3);
  let snap = F.publicSnapshot(t.state, t.now);
  assert.equal(snap.seats[3].spectator, true);
  assert.equal(t.send(3, { t: 'anteChoice', choice: 'ante' }).reject.code, 'wrong-state');
  checkOut(t); t.fire('tally');
  assert.equal(t.state.state, 'anteUp', 'the ante step comes between every hand');
  // round 3 item 88: the join paper (votes), then stats and picks, and the buy-in lands with the picks, all inside the step
  assert.equal(t.send(3, { t: 'ante' }).reject.code, 'wrong-state', 'pick your five first');
  assert.equal(t.send(3, { t: 'anteChoice', choice: 'ante' }).reject, undefined, 'the join paper at the very next ante step');
  assert.equal(t.state.seats[3].anted, true); assert.equal(t.state.seats[3].bought, 0);
  t.send(3, { t: 'stats', adapter: 'valheim', stats: statsFor(3) });
  t.send(3, { t: 'picks', ids: ['s.0', 's.1', 's.9'] });
  assert.equal(t.state.seats[3].bought, 986, 'towers when the picks land');
  for (let i = 0; i < 3; i++) t.send(i, { t: 'ante' });
  assert.equal(t.state.state, 'anteUp', 'the joiner has picked and can ante: the step waits for them');
  t.send(3, { t: 'ante' });
  assert.equal(t.state.state, 'countdown', 'everyone in');
  t.toBet();
  assert.deepEqual(t.state.hand.dealtIn, [0, 1, 2, 3]);
  snap = F.publicSnapshot(t.state, t.now);
  assert.equal(snap.seats[3].spectator, false);
});

test('item 17: a cash out completed during the tally still waits for the payout', () => {
  const t = tableAtWaiting(3);
  t.toBet();
  checkOut(t);
  assert.equal(t.state.state, 'tally');
  const ended = t.now;
  t.tick(500);
  for (let i = 0; i < 3; i++) t.send(i, { t: 'slider', bar: 'cashOut', on: true });
  assert.equal(t.state.state, 'tally');
  t.advanceTo(ended + t.state.endingMs + 1600 + ROUND1.finalHoldMs - 100);
  assert.equal(t.state.state, 'tally');
  t.tick(200);
  assert.equal(t.state.state, 'end');
});
