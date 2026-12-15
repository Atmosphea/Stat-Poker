import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../../shared/flow.js';
import { TIMING, ROUND1, ROUND3, ROUND4 } from '../../shared/config.js';
import { Table, tableAtWaiting, deepFreeze } from './sim.mjs';

const kinds = t => t.events.map(e => e.e);
const MIN = 60_000;

test('reduce never mutates its input (frozen state through a whole setup and hand)', () => {
  const t = tableAtWaiting(3);
  const orig = t.apply.bind(t);
  t.apply = input => { deepFreeze(t.state); return orig(input); };
  // round 3: the ante step, the pre-draw countdown and the draw hold all go through the frozen state too
  t.toBet(); assert.equal(t.state.state, 'hand');
  assert.notEqual(F.publicSnapshot(t.state, t.now).turn, null);
  t.send(t.state.hand.turn, { t: 'action', kind: 'check', coins: { G: 0, S: 0, K: 0 } });
});

test('the flow of one table: lobby → anteUp → sheet → the ante step, with the right events', () => {
  const t = new Table({ n: 3 });
  t.join('Ana'); t.join('Ben'); t.join('Cyd');
  assert.equal(t.state.host, 0);
  assert.equal(t.send(1, { t: 'setup', game: 'valheim', buyIn: 'g2', ante: 's1', picks: 3, hue: 1, seats: 3 }).reject.code, 'not-host');
  t.send(0, { t: 'setup', game: 'valheim', buyIn: 'g4', ante: 's3', picks: 3, hue: 200, seats: 3 });
  assert.equal(t.send(0, { t: 'anteUp', mat: 'lox', background: 'wood', mode: 'seek' }).reject.code, 'wrong-state');
  t.send(0, { t: 'open' }); assert.equal(t.state.state, 'anteUp');
  t.send(0, { t: 'anteUp', mat: 'lox', background: 'wood', mode: 'seek' });
  t.send(1, { t: 'anteUp', mat: 'velvet', background: 'marble', mode: 'reveal' });
  assert.equal(t.state.state, 'anteUp');
  t.send(2, { t: 'anteUp', mat: 'paper', background: 'marble', mode: 'reveal' });
  assert.equal(t.state.state, 'sheet');
  // round 3 item 88: the join paper records votes only; no coins yet
  assert.deepEqual(t.state.seats[0].towers, { G: 0, S: 0, K: 0 });
  assert.equal(t.state.seats[0].bought, 0);
  assert.ok(!kinds(t).includes('antedUp'));
  assert.equal(t.send(0, { t: 'stats', adapter: 'other', stats: [{ id: 'a', group: 'g', label: 'A', value: 1, unit: '' }] }).reject.code, 'wrong-game');
  const stats = Array.from({ length: 6 }, (_, k) => ({ id: `s.${k}`, group: 'g', label: `S${k}`, value: k, unit: '' }));
  for (let i = 0; i < 3; i++) t.send(i, { t: 'stats', adapter: 'valheim', stats });
  assert.equal(t.send(0, { t: 'picks', ids: ['s.0', 's.1'] }).reject.code, 'bad-picks');
  assert.equal(t.send(0, { t: 'picks', ids: ['s.0', 's.1', 'nope'] }).reject.code, 'bad-picks');
  for (let i = 0; i < 3; i++) {
    t.send(i, { t: 'picks', ids: ['s.0', 's.1', `s.${i + 2}`] });
    // the buy-in lands with the picks: ev antedUp right after picked, towers set
    const e = kinds(t);
    assert.equal(e.at(-1) === 'antedUp' || e.includes('antedUp'), true);
    assert.equal(e.lastIndexOf('antedUp') > e.lastIndexOf('picked'), true);
    assert.equal(t.state.seats[i].bought, 1972);
  }
  assert.equal(t.state.state, 'anteUp');
  assert.equal(t.state.between, true, 'the ante step before the first hand');
  assert.equal(F.publicSnapshot(t.state, t.now).phase, 'anteUp');
  assert.equal(t.state.pile.pool.length, 5, 'duplicates once');
  assert.equal(t.state.seats[0].towers.G, 3); // g4: 3 G + 15 S + 58 K
  assert.deepEqual(t.state.seats[2].towers, { G: 3, S: 15, K: 58 });
  assert.equal(kinds(t).filter(k => k === 'antedUp').length, 3);
});

test('votes lock when the first hand starts: majority, the host breaks ties', () => {
  const v = (mat, background, mode) => ({ mat, background, mode });
  const t = tableAtWaiting(4, { votes: [v('lox', 'wood', 'seek'), v('velvet', 'marble', 'reveal'), v('lox', 'marble', 'reveal'), v('velvet', 'wood', 'seek')] });
  // mat: lox 2, velvet 2 (host: lox); background: 2-2 (host: wood); mode: 2-2 (host: seek)
  assert.deepEqual(F.publicSnapshot(t.state, 0).votes.mat, { velvet: 2, lox: 2, jute: 0, paper: 0 });
  assert.equal(t.state.locked, null, 'not locked in the ante step');
  t.toBet();
  assert.equal(t.state.state, 'hand');
  assert.deepEqual(t.state.locked, { mat: 'lox', background: 'wood', mode: 'seek' });
  assert.ok(kinds(t).includes('votesLocked'));
  assert.ok(kinds(t).indexOf('votesLocked') < kinds(t).indexOf('handStart'));
});

test('a majority beats the host', () => {
  const v = (mat) => ({ mat, background: 'wood', mode: 'reveal' });
  const t = tableAtWaiting(3, { votes: [v('paper'), v('jute'), v('jute')] });
  t.toBet();
  assert.equal(t.state.locked.mat, 'jute');
});

test('round 3: the ante step lasts ROUND3.anteStepMs; under two in at its end it keeps waiting; at its end the antes fly and only those in are dealt', () => {
  // replaces "the first spark starts 10 s in waiting" (removed in round 3, item 89)
  const t = tableAtWaiting(4);
  assert.equal(t.state.state, 'anteUp'); assert.equal(t.state.between, true);
  assert.equal(t.state.countdown.ms, ROUND3.anteStepMs);
  assert.equal(t.send(2, { t: 'unready' }).reject, undefined, 'WP-09 item 117: a spark coming home in the step is a quiet no-op');
  assert.ok(!t.state.seats[2].anteIn);
  t.send(2, { t: 'ante' });
  assert.equal(t.state.seats[2].anteIn, true); assert.equal(t.state.seats[2].ready, true);
  t.tick(ROUND3.anteStepMs + 10); // one in at the end: the step re-arms
  assert.equal(t.state.state, 'anteUp');
  assert.equal(t.state.countdown.ms, ROUND3.anteStepMs);
  assert.ok(!kinds(t).includes('antesFly'));
  t.send(1, { t: 'ante' }); t.tick(4000); t.send(3, { t: 'ante' });
  assert.equal(t.state.state, 'anteUp', 'seat 0 has not anted: the step runs its time');
  const endsAt = t.state.countdown.endsAt;
  t.advanceTo(endsAt - 10); assert.equal(t.state.state, 'anteUp');
  t.advanceTo(endsAt);
  const fly = t.events.find(e => e.e === 'antesFly');
  assert.deepEqual(fly.d.seats, [1, 2, 3]);
  assert.equal(t.state.state, 'countdown'); assert.equal(t.state.preDraw, true);
  assert.equal(t.state.countdown.ms, ROUND4.allInCountdownMs); // WP-08 item 108
  assert.equal(t.send(0, { t: 'ready' }).reject.code, 'wrong-state', 'too late for this hand');
  assert.equal(t.send(1, { t: 'unready' }).reject, undefined, 'WP-09 item 117: the spark coming home before the draw is a quiet no-op');
  assert.equal(t.state.seats[1].ready, true, 'and still in this hand');
  t.tick(ROUND4.allInCountdownMs);
  assert.equal(t.state.state, 'hand');
  assert.deepEqual(t.state.hand.dealtIn, [1, 2, 3]);
});

test('a lone ante at the end of the step keeps it waiting; sit out deals you out (and is not waited for)', () => {
  const t = tableAtWaiting(3);
  t.send(2, { t: 'slider', bar: 'sitOut', on: true });
  t.send(0, { t: 'ante' }); t.tick(ROUND3.anteStepMs + 100);
  assert.equal(t.state.state, 'anteUp');
  t.send(1, { t: 'ante' });
  assert.equal(t.state.state, 'countdown', 'all eligible in: the step ends now');
  assert.deepEqual(t.events.find(e => e.e === 'antesFly').d.seats, [0, 1]);
  t.toBet();
  assert.deepEqual(t.state.hand.dealtIn, [0, 1]);
});

test('the button starts on the last player to join and moves left; antes go in, one draw, payout', () => {
  const t = tableAtWaiting(3);
  t.anteAll(); t.fire('countdown');
  assert.equal(t.state.state, 'hand');
  assert.equal(t.state.button, 2);
  // round 3 item 90: the draw is shown before betting: no turn yet, betting refused
  const snap = F.publicSnapshot(t.state, t.now);
  assert.equal(snap.turn, null); assert.equal(snap.step, 'draw'); assert.equal(snap.phase, 'draw'); assert.equal(snap.turnEndsAt, null);
  assert.ok(!kinds(t).includes('turn'), 'the first turn is withheld during the draw');
  t.tick(ROUND3.drawShowMs - 10);
  assert.ok(!kinds(t).includes('turn'));
  t.tick(10);
  const e = kinds(t);
  assert.ok(e.indexOf('antesFly') < e.indexOf('handStart'));
  assert.ok(e.indexOf('handStart') < e.indexOf('ante') && e.indexOf('ante') < e.indexOf('draw') && e.indexOf('draw') < e.indexOf('turn'));
  assert.equal(F.publicSnapshot(t.state, t.now).phase, 'bet');
  // everyone folds to the last: no reveal
  while (t.state.state === 'hand') {
    const turn = t.state.hand.turn;
    t.send(turn, { t: 'action', kind: t.state.hand.highBet > t.state.hand.players[turn].bet ? 'fold' : 'check', coins: { G: 0, S: 0, K: 0 } });
    if (t.state.hand?.highBet === 0 && t.state.hand.step === 'bet' && t.state.hand.players[turn].acted && t.state.hand.dealtIn.every(k => t.state.hand.players[k].acted)) break;
  }
});

test('an uncontested pot reveals nothing', () => {
  const t = tableAtWaiting(3);
  t.toBet();
  const first = t.state.hand.turn;
  t.send(first, { t: 'action', kind: 'raise', to: 60, coins: { G: 0, S: 2, K: 2 } });
  t.send(t.state.hand.turn, { t: 'action', kind: 'fold', coins: { G: 0, S: 0, K: 0 } });
  t.send(t.state.hand.turn, { t: 'action', kind: 'fold', coins: { G: 0, S: 0, K: 0 } });
  assert.equal(t.state.state, 'tally');
  assert.ok(!kinds(t).includes('showdown') && !kinds(t).includes('reveal'));
  const pay = t.events.find(e => e.e === 'payout');
  assert.equal(pay.d.pots[0].winners[0], first);
});

test('illegal actions are refused cleanly and change nothing', () => {
  const t = tableAtWaiting(3);
  t.anteAll(); t.fire('countdown');
  // round 3 item 90: during the draw hold even the seat on turn is refused
  const held = t.state;
  assert.equal(t.send(held.hand.turn, { t: 'action', kind: 'check', coins: { G: 0, S: 0, K: 0 } }).reject.code, 'wrong-state');
  assert.equal(t.send(held.hand.turn, { t: 'act', kind: 'check' }).reject.code, 'wrong-state');
  assert.equal(t.state, held);
  t.fire('betOpen');
  const turn = t.state.hand.turn, other = (turn + 1) % 3;
  const before = t.state;
  assert.equal(t.send(other, { t: 'action', kind: 'check', coins: { G: 0, S: 0, K: 0 } }).reject.code, 'not-your-turn');
  assert.equal(t.send(turn, { t: 'action', kind: 'call', coins: { G: 0, S: 0, K: 0 } }).reject.code, 'bad-action');
  assert.equal(t.send(turn, { t: 'action', kind: 'raise', to: 1, coins: { G: 0, S: 0, K: 0 } }).reject.code, 'bad-action');
  assert.equal(t.state, before);
});

test('round 3 item 92: no turn timer; a connected player on turn is never auto-acted; a seat gone 45 s on its turn is folded', () => {
  // replaces WP-03 I-5 (the hand-timer turn alarm), removed in round 3
  const t = tableAtWaiting(3);
  t.toBet();
  const turn = t.state.hand.turn;
  assert.equal(F.publicSnapshot(t.state, t.now).turnEndsAt, null);
  assert.ok(!Object.keys(t.state.timers).some(k => k.startsWith('auto:')), 'no timer for a connected seat');
  t.advanceTo(t.now + 10 * MIN);
  assert.equal(t.state.hand.turn, turn, 'still their turn after 10 minutes');
  assert.ok(!t.events.some(e => e.e === 'action'));
  t.apply({ type: 'leave', seat: turn });
  const goneAt = t.now;
  assert.equal(t.state.timers[`auto:${turn}`], goneAt + ROUND3.goneFoldMs);
  t.advanceTo(goneAt + ROUND3.goneFoldMs - 1000); assert.equal(t.state.hand.turn, turn);
  t.advanceTo(goneAt + ROUND3.goneFoldMs + 10); assert.notEqual(t.state.hand?.turn, turn, 'auto-acted');
  const a = t.events.filter(e => e.e === 'action').at(-1);
  assert.equal(a.d.seat, turn); assert.equal(a.d.kind, 'fold');
});

test('cash out: everyone yes ends the game after the hand; gone 2 minutes counts as yes; the host can force after 5', () => {
  // between hands is now the ante step (round 3), not 'waiting'
  let t = tableAtWaiting(3);
  t.send(0, { t: 'slider', bar: 'cashOut', on: true }); t.send(1, { t: 'cashOut', on: true }); // the round-3 c2s is the same switch
  assert.equal(t.state.state, 'anteUp');
  t.send(2, { t: 'slider', bar: 'cashOut', on: true });
  assert.equal(t.state.state, 'end');
  t.advanceTo(t.now + 11_000);
  assert.ok(t.state.settle);
  assert.equal(t.state.settle.results.every(r => r.knuts === 0), true);

  t = tableAtWaiting(3);
  t.send(0, { t: 'slider', bar: 'cashOut', on: true }); t.send(1, { t: 'slider', bar: 'cashOut', on: true });
  t.apply({ type: 'leave', seat: 2 });
  t.advanceTo(t.now + 2 * MIN - 1000); assert.equal(t.state.state, 'anteUp');
  t.advanceTo(t.now + 2000); assert.equal(t.state.state, 'end', 'gone > 2 min counts yes');

  t = tableAtWaiting(3);
  t.send(0, { t: 'slider', bar: 'cashOut', on: true });
  t.apply({ type: 'leave', seat: 2 });
  t.advanceTo(t.now + 3 * MIN);
  assert.equal(t.state.state, 'anteUp');
  t.send(0, { t: 'slider', bar: 'cashOut', on: false }); t.send(0, { t: 'slider', bar: 'cashOut', on: true });
  assert.equal(t.state.state, 'anteUp', 'seat 1 still says no and 5 minutes have not passed');
  t.advanceTo(t.now + 3 * MIN);
  t.send(0, { t: 'slider', bar: 'cashOut', on: false }); t.send(0, { t: 'slider', bar: 'cashOut', on: true });
  assert.equal(t.state.state, 'end', 'host forces it after 5 minutes');
});

test('cash out during a hand waits for the payout', () => {
  const t = tableAtWaiting(2);
  t.toBet();
  t.send(0, { t: 'slider', bar: 'cashOut', on: true }); t.send(1, { t: 'slider', bar: 'cashOut', on: true });
  assert.equal(t.state.state, 'hand');
  while (t.state.state === 'hand') { const turn = t.state.hand.turn; t.send(turn, { t: 'action', kind: 'allIn', coins: { G: 0, S: 0, K: 0 } }); }
  assert.equal(t.state.state, 'tally');
  // round 3 item 96: the tally waits for the client's show (lightning per seat, reveal) and the magnet per pot
  const pots = t.events.filter(e => e.e === 'payout').at(-1).d.pots.length;
  const shown = t.state.revealed.length;
  const ending = (shown ? ROUND3.showdownBaseMs + shown * ROUND3.showdownPerSeatMs + ROUND3.revealMs : 600) + pots * ROUND3.magnetMs;
  assert.equal(t.state.endingMs, ending);
  const from = t.state.tallyFrom;
  t.advanceTo(from + ending + TIMING.tallyMs + ROUND1.finalHoldMs - 10);
  assert.equal(t.state.state, 'tally', 'not before the payout has played');
  t.advanceTo(from + ending + TIMING.tallyMs + ROUND1.finalHoldMs + 10);
  assert.equal(t.state.state, 'end');
});

test('rejoin: the same seat within 10 minutes; after 10 the seat is freed (or held as a ghost if money is in)', () => {
  const t = tableAtWaiting(3);
  t.apply({ type: 'leave', seat: 1 });
  t.advanceTo(t.now + 9 * MIN);
  const o = t.apply({ type: 'join', seat: null, name: 'PlB1', tokenHash: 'h-PlB1' });
  assert.equal(o.seat, 1); assert.equal(o.rejoined, true);
  assert.equal(t.state.seats[1].connected, true);
  assert.ok(!('free:1' in t.state.timers));
  t.apply({ type: 'leave', seat: 1 });
  t.advanceTo(t.now + 10 * MIN + 1000);
  assert.equal(t.state.seats[1].abandoned, true);
  const again = t.apply({ type: 'join', seat: null, name: 'PlB1', tokenHash: 'h-PlB1' });
  assert.ok(again.reject, 'the old token no longer gets the seat');
  // an empty seat (never anted) is freed outright
  const l = new Table({ n: 4 }); l.join('Ana'); l.join('Ben');
  l.apply({ type: 'leave', seat: 1 }); l.advanceTo(l.now + 10 * MIN + 1);
  assert.equal(l.state.seats[1], null);
  assert.equal(l.join('Cyd'), 1);
});

test('the host moves when the host\'s seat is released', () => {
  const l = new Table({ n: 4 }); l.join('Ana'); l.join('Ben');
  l.apply({ type: 'leave', seat: 0 }); l.advanceTo(l.now + 10 * MIN + 1);
  assert.equal(l.state.host, 1);
});

test('late joiners and rebuys happen between hands, at the fixed buy-in, and the pile grows', () => {
  const u = new Table({ n: 4 });
  for (const nme of ['Ana', 'Ben', 'Cyd']) u.join(nme);
  u.send(0, { t: 'setup', game: 'valheim', buyIn: 'g1', ante: 's1', picks: 3, hue: 1, seats: 4 }); u.send(0, { t: 'open' });
  for (let i = 0; i < 3; i++) u.send(i, { t: 'anteUp', mat: 'velvet', background: 'wood', mode: 'seek' });
  const mk = i => Array.from({ length: 8 }, (_, k) => ({ id: `s.${k}`, group: 'g', label: `S${k}`, value: i + k, unit: '' }));
  for (let i = 0; i < 3; i++) { u.send(i, { t: 'stats', adapter: 'valheim', stats: mk(i) }); u.send(i, { t: 'picks', ids: ['s.0', 's.1', 's.2'] }); }
  assert.equal(u.state.state, 'anteUp'); assert.equal(u.state.between, true);
  const d = u.join('Dee'); assert.equal(d, 3);
  u.send(3, { t: 'anteUp', mat: 'paper', background: 'wood', mode: 'seek' });
  assert.equal(u.state.seats[3].bought, 0, 'round 3 item 88: no buy-in at the join paper');
  assert.equal(u.send(3, { t: 'rebuy' }).reject.code, 'wrong-state', 'no rebuy before the first buy-in');
  u.send(3, { t: 'stats', adapter: 'valheim', stats: mk(3) }); u.send(3, { t: 'picks', ids: ['s.5', 's.6', 's.7'] });
  assert.equal(u.state.seats[3].bought, 493, 'the fixed buy-in lands with the picks');
  assert.deepEqual(u.state.seats[3].towers, { G: 0, S: 15, K: 58 });
  assert.equal(u.state.pile.pool.length, 6);
  u.toBet();
  assert.equal(u.state.state, 'hand');
  assert.deepEqual(u.state.hand.dealtIn, [0, 1, 2, 3]);
  assert.equal(u.send(3, { t: 'rebuy' }).reject.code, 'wrong-state', 'not mid-hand');
  // play: one player all-in and loses, then rebuys once
  let guard = 0;
  while (u.state.state === 'hand' && guard++ < 50) u.send(u.state.hand.turn, { t: 'action', kind: 'allIn', coins: { G: 0, S: 0, K: 0 } });
  u.fire('tally');
  assert.equal(u.state.state, 'anteUp'); assert.equal(u.state.between, true);
  const broke = u.state.seats.filter(p => p && p.towers.G + p.towers.S + p.towers.K === 0);
  assert.ok(broke.length >= 1, 'someone busted');
  const b = broke[0];
  assert.equal(u.send(b.seat, { t: 'ready' }).reject.code, 'no-rebuy');
  assert.equal(u.send(b.seat, { t: 'ante' }).reject.code, 'no-rebuy');
  u.send(b.seat, { t: 'rebuy' });
  assert.equal(u.state.seats[b.seat].bought, 986);
  assert.equal(u.send(b.seat, { t: 'rebuy' }).reject.code, 'no-rebuy', 'once per bust');
  assert.ok(kinds(u).includes('rebuy'));
});

test('idle: 2 hours with nobody in closes the table; 7 days after the end it is deleted', () => {
  const t = tableAtWaiting(2);
  t.apply({ type: 'leave', seat: 0 }); t.apply({ type: 'leave', seat: 1 });
  t.advanceTo(t.now + 119 * MIN); assert.equal(t.state.closed, false);
  t.advanceTo(t.now + 2 * MIN); assert.equal(t.state.closed, true);
  assert.equal(t.state.state, 'end');
  assert.ok(t.state.settle);
  assert.equal(t.apply({ type: 'join', seat: null, name: 'Late', tokenHash: 'x' }).reject.code, 'no-lobby');
  t.advanceTo(t.now + 7 * 24 * 60 * MIN);
  assert.equal(t.state.deleted, true);
});

test('a name can be taken once; a full table says so', () => {
  const t = new Table({ n: 2 });
  t.join('Ana');
  assert.equal(t.apply({ type: 'join', seat: null, name: 'ana', tokenHash: 'z' }).reject.code, 'bad-name');
  t.join('Ben');
  assert.equal(t.apply({ type: 'join', seat: null, name: 'Cyd', tokenHash: 'y' }).reject.code, 'lobby-full');
});

test('the pile runs out: the game ends with a settle-up that adds to zero', () => {
  const t = tableAtWaiting(2);
  t.state.pile.pool.length; // 6 stats; a game of at most 6 hands (voids burn some)
  for (let guard = 0; guard < 1000 && t.state.state !== 'end'; guard++) {
    for (let i = 0; i < 2; i++) if (t.state.state === 'anteUp' && t.state.between) { const s = t.state.seats[i]; if (s.towers.G + s.towers.S + s.towers.K === 0) t.send(i, { t: 'rebuy' }); if (!t.state.seats[i].anteIn) t.send(i, { t: 'ante' }); }
    const turn = F.publicSnapshot(t.state, t.now).turn;
    if (turn !== null) t.send(turn, { t: 'action', kind: 'check', coins: { G: 0, S: 0, K: 0 } });
    t.tick(1000);
  }
  assert.equal(t.state.state, 'end');
  assert.ok(kinds(t).includes('end'));
  assert.equal(t.events.find(e => e.e === 'end').d.why, 'pile');
  t.advanceTo(t.now + 11_000);
  assert.equal(t.state.settle.results.reduce((a, r) => a + r.cents, 0), 0);
});

