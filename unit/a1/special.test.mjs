// Lane A1: the named special scenarios from a1-rules.md item 8, each with its own assertions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../../shared/poker.js';
import * as L from '../../shared/ledger.js';
import { toCoins, coinsValue, buyInCoins } from '../../shared/currency.js';
import { setup, play, go, check, STAT, ZERO, finals, total } from './helpers.mjs';

const act = (s, seat, kind, to, coins) => go(s, { type: 'action', seat, kind, ...(to !== undefined ? { to } : {}), coins: coins ?? ZERO });
const begin = (o, values = null) => {
  let s = setup(o);
  ({ state: s } = go(s, { type: 'ante' }));
  if (values) ({ state: s } = go(s, { type: 'draw', stat: STAT, values }));
  return s;
};

test('3-way all-in builds two side pots naming who can win each', () => {
  let s = begin({ stacks: { 0: 30, 1: 60, 2: 100 }, button: 2 }, { 0: 9, 1: 5, 2: 1 });
  for (const [seat, kind] of [[0, 'allIn'], [1, 'allIn'], [2, 'call']]) ({ state: s } = act(s, seat, kind));
  assert.equal(s.step, 'showdown');
  let ev;
  ({ state: s, events: ev } = go(s, { type: 'showdown' }));
  assert.equal(s.pots.length, 2);
  assert.deepEqual(s.pots.map(p => p.amount), [90, 60]);
  assert.deepEqual(s.pots[0].seats, [0, 1, 2]);
  assert.deepEqual(s.pots[1].seats, [1, 2]);
  assert.deepEqual(ev.filter(e => e.e === 'reveal').map(e => e.d.seat), [0, 1, 2]);
  const r = go(s, { type: 'payout' });
  const p = r.events.find(e => e.e === 'payout').d.pots;
  assert.deepEqual(p.map(x => x.winners), [[0], [1]]);
  assert.deepEqual(p.map(x => x.shares), [[90], [60]]);
});

test('an odd Knut in a three-way split goes one at a time from the first tied player left of the button', () => {
  // 4 players ante 10 → pot 40 over three tied winners → 14 / 13 / 13
  const r = play(setup({ stacks: { 0: 100, 1: 100, 2: 100, 3: 100 }, button: 3 }), { values: { 0: 6, 1: 6, 2: 6, 3: 2 }, actions: [[0, 'check'], [1, 'check'], [2, 'check'], [3, 'check']] });
  assert.deepEqual(r.final, { 0: 104, 1: 103, 2: 103, 3: 90 });
  const shares = r.events.find(e => e.e === 'payout').d.pots[0].shares;
  assert.deepEqual(shares, [14, 13, 13]);
});

test('a short all-in does not reopen betting to players who already acted', () => {
  let s = begin({ stacks: { 0: 100, 1: 100, 2: 35 }, button: 2 }, { 0: 9, 1: 1, 2: 5 });
  ({ state: s } = act(s, 0, 'raise', 30)); // full raise, size 20
  ({ state: s } = act(s, 1, 'call'));
  ({ state: s } = act(s, 2, 'allIn')); // 35 total: only 5 over, short of a full raise (20)
  assert.equal(s.highBet, 35);
  assert.equal(s.lastRaise, 20, 'the short all-in leaves the raise size alone');
  assert.equal(s.turn, 0, 'seat 0 still owes 5');
  const l = K.legal(s, 0);
  assert.equal(l.canRaise, false); assert.equal(l.canAllIn, false); assert.equal(l.toCall, 5);
  assert.throws(() => K.step(s, { type: 'action', seat: 0, kind: 'raise', to: 100, coins: ZERO }), RangeError);
  assert.throws(() => K.step(s, { type: 'action', seat: 0, kind: 'allIn', coins: ZERO }), RangeError);
  ({ state: s } = act(s, 0, 'call'));
  assert.equal(s.turn, 1);
  assert.equal(K.legal(s, 1).canRaise, false);
  ({ state: s } = act(s, 1, 'call'));
  assert.equal(s.step, 'showdown');
});

test('a full all-in raise reopens betting to everyone', () => {
  let s = begin({ stacks: { 0: 100, 1: 100, 2: 60 }, button: 2 }, { 0: 9, 1: 1, 2: 5 });
  ({ state: s } = act(s, 0, 'raise', 30));
  ({ state: s } = act(s, 1, 'call'));
  ({ state: s } = act(s, 2, 'allIn')); // 60 total: a 30 raise, more than the last raise of 20
  assert.equal(s.lastRaise, 30);
  assert.equal(s.turn, 0);
  assert.ok(K.legal(s, 0).canRaise);
  assert.equal(K.legal(s, 0).minRaiseTo, 90);
  ({ state: s } = act(s, 0, 'raise', 90));
  assert.equal(s.turn, 1);
});

test('minimum raise = the last raise, never under the ante', () => {
  let s = begin({ stacks: { 0: 300, 1: 300, 2: 300 }, button: 2 }, { 0: 9, 1: 1, 2: 5 });
  assert.equal(K.legal(s, 0).minRaiseTo, 20);
  assert.throws(() => K.step(s, { type: 'action', seat: 0, kind: 'raise', to: 15, coins: ZERO }), RangeError);
  ({ state: s } = act(s, 0, 'raise', 60)); // raise of 50
  assert.equal(K.legal(s, 1).minRaiseTo, 110);
  assert.throws(() => K.step(s, { type: 'action', seat: 1, kind: 'raise', to: 109, coins: ZERO }), RangeError);
  ({ state: s } = act(s, 1, 'raise', 110));
  assert.equal(s.lastRaise, 50);
});

test('everyone folding to one player pays them with no reveal', () => {
  const r = play(setup({ stacks: { 0: 100, 1: 100, 2: 100 }, button: 2 }), { values: { 0: 9, 1: 5, 2: 1 }, actions: [[0, 'fold'], [1, 'fold']] });
  assert.deepEqual(r.final, { 0: 90, 1: 90, 2: 120 });
  assert.ok(!r.events.some(e => e.e === 'reveal' || e.e === 'showdown'));
});

test('folded numbers are never revealed; only the players still in', () => {
  const r = play(setup({ stacks: { 0: 100, 1: 100, 2: 100 }, button: 2 }), { values: { 0: 9, 1: 5, 2: 1 }, actions: [[0, 'raise', 30], [1, 'call'], [2, 'fold']] });
  assert.deepEqual(r.events.filter(e => e.e === 'reveal').map(e => e.d.seat), [0, 1]);
});

test('WP-08: a tied draw (everyone holds the same number) plays and the pot splits', () => {
  let s = begin({ stacks: { 0: 100, 1: 100 }, button: 1 });
  s = go(s, { type: 'draw', stat: STAT, values: { 0: 3, 1: 3 } }).state;
  assert.equal(s.step, 'bet');
  s = act(s, 0, 'check').state; s = act(s, 1, 'check').state;
  s = go(s, { type: 'showdown' }).state; s = go(s, { type: 'payout' }).state;
  assert.deepEqual(finals(s), { 0: 100, 1: 100 });
});

test('an aborted hand (before any draw) hands the antes back', () => {
  let s = begin({ stacks: { 0: 100, 1: 50 }, button: 1 });
  s = go(s, { type: 'abort' }).state;
  assert.ok(K.isDone(s)); assert.deepEqual(finals(s), { 0: 100, 1: 50 });
  assert.throws(() => K.step(s, { type: 'abort' }), RangeError);
});

test('a rebuy: a busted player buys in again between hands at the fixed buy-in and plays', () => {
  let s = setup({ stacks: { 0: 20, 1: 100 }, button: 1 });
  s = play(s, { values: { 0: 1, 1: 9 }, actions: [[0, 'allIn'], [1, 'call']] }).s;
  assert.equal(coinsValue(s.players[0].towers), 0);
  let ledger = L.buyIn(s.ledger, 0, 493, 'rebuy', 2);
  assert.equal(ledger.bought[0], 20 + 493);
  assert.ok(K.checkInvariant(ledger).ok);
  assert.equal(ledger.log.at(-1).kind, 'rebuy'); assert.equal(ledger.log.at(-1).from, null);
  const players = [{ seat: 0, towers: toCoins(493) }, { seat: 1, towers: s.players[1].towers }];
  assert.deepEqual(K.dealtIn([{ seat: 0, towers: ZERO }, players[1]], 2), [1], 'broke before the rebuy');
  const h2 = K.newHand({ hand: 2, button: 0, ante: 10, players, ledger });
  const r = play(h2, { values: { 0: 9, 1: 1 }, actions: [[1, 'check'], [0, 'check']] });
  assert.equal(total(r.final), 493 + 100 + 20);
  assert.ok(K.checkInvariant(r.s.ledger).ok);
});

test('a disconnected player: autoAct checks when nothing is owed and folds when it is', () => {
  let s = begin({ stacks: { 0: 100, 1: 100, 2: 100 }, button: 2 }, { 0: 9, 1: 5, 2: 1 });
  assert.equal(K.autoAct(s, 0).kind, 'check');
  ({ state: s } = go(s, K.autoAct(s, 0)));
  ({ state: s } = act(s, 1, 'raise', 30));
  assert.equal(s.turn, 2);
  const a = K.autoAct(s, 2); assert.equal(a.kind, 'fold');
  ({ state: s } = go(s, a));
  assert.equal(s.turn, 0); // seat 0 checked before but now owes
  assert.equal(K.autoAct(s, 0).kind, 'fold');
});

test('dealt in: seated, not sitting out, holding coins, joined before the hand', () => {
  const t = toCoins(100);
  const ps = [{ seat: 0, towers: t }, { seat: 1, towers: t, sittingOut: true }, { seat: 2, towers: ZERO }, { seat: 3, towers: t, joinedHand: 4 }, { seat: 4, towers: t, joinedHand: 3 }, { seat: 5, towers: t, connected: false }];
  assert.deepEqual(K.dealtIn(ps, 3), [0, 4, 5]);
  assert.deepEqual(K.dealtIn(ps, 4), [0, 3, 4, 5]);
});

test('the button moves to the next seated player each hand and starts on the last to join', () => {
  assert.equal(K.nextSeat([0, 3, 5], 5), 0); assert.equal(K.nextSeat([0, 3, 5], 0), 3); assert.equal(K.nextSeat([0, 3, 5], 4), 5);
  assert.equal(K.nextSeat([2, 7], 7), 2);
});

test('a hand needs two players dealt in and a ledger that matches the coins', () => {
  assert.throws(() => setup({ stacks: { 0: 100 } }), RangeError);
  const ledger = L.buyIn(L.buyIn(L.createLedger(), 0, 100, 'buyIn'), 1, 100, 'buyIn');
  assert.throws(() => K.newHand({ hand: 1, button: 0, ante: 10, players: [{ seat: 0, towers: toCoins(100) }, { seat: 1, towers: toCoins(99) }], ledger }), RangeError);
});

test('illegal inputs throw RangeError with a plain message', () => {
  const s0 = setup({ stacks: { 0: 100, 1: 100 }, button: 1 });
  assert.throws(() => K.step(s0, { type: 'draw', stat: STAT, values: { 0: 1, 1: 2 } }), /not allowed now/);
  let s = begin({ stacks: { 0: 100, 1: 100 }, button: 1 }, { 0: 1, 1: 2 });
  assert.throws(() => K.step(s, { type: 'action', seat: 1, kind: 'check', coins: ZERO }), /not seat 1's turn/);
  assert.throws(() => K.step(s, { type: 'showdown' }), RangeError);
  assert.throws(() => K.step(s, { type: 'action', seat: 0, kind: 'call', coins: ZERO }), /nothing to call/);
  assert.throws(() => K.step(s, { type: 'action', seat: 0, kind: 'raise', to: 10, coins: ZERO }), RangeError);
  assert.throws(() => K.step(s, { type: 'action', seat: 0, kind: 'raise', to: 500, coins: ZERO }), /only have/);
  ({ state: s } = act(s, 0, 'raise', 30));
  assert.throws(() => K.step(s, { type: 'action', seat: 1, kind: 'check', coins: ZERO }), /cannot check/);
  assert.throws(() => K.step(s, { type: 'bogus' }), RangeError);
});

test('state is never changed in place: stepping returns a new state', () => {
  const s = begin({ stacks: { 0: 100, 1: 100 }, button: 1 }, { 0: 1, 1: 2 });
  const before = JSON.stringify(s);
  K.step(s, { type: 'action', seat: 0, kind: 'raise', to: 40, coins: ZERO });
  assert.equal(JSON.stringify(s), before);
});

test('coins are tracked by kind: paying a Galleon for 87 returns change to the towers', () => {
  let s = setup({ stacks: { 0: 493, 1: 493 }, ante: 87, button: 1 }); // 493 K as a single Galleon each (toCoins)
  assert.deepEqual(s.players[0].towers, { G: 1, S: 0, K: 0 });
  ({ state: s } = go(s, { type: 'ante' }));
  assert.equal(coinsValue(s.players[0].staged), 87);
  assert.equal(coinsValue(s.players[0].towers), 406);
  assert.ok(Object.values(s.players[0].towers).every(n => n >= 0));
});

test('thrown coins are used first: a raise paid with the coins thrown, change back to the towers', () => {
  let s = begin({ stacks: { 0: 986, 1: 986 }, button: 1 }, { 0: 1, 1: 2 });
  const hint = { G: 1, S: 0, K: 0 };
  assert.ok(s.players[0].towers.G >= 1);
  const before = coinsValue(s.players[0].towers);
  ({ state: s } = act(s, 0, 'raise', 100, hint));
  assert.equal(coinsValue(s.players[0].staged), 100);
  assert.equal(coinsValue(s.players[0].towers), before - 90);
});

test('legal() reports what a seat may do, and nothing off turn', () => {
  const s = begin({ stacks: { 0: 100, 1: 100, 2: 100 }, button: 2 }, { 0: 9, 1: 5, 2: 1 });
  const l = K.legal(s, 0);
  assert.deepEqual([l.canCheck, l.canCall, l.canFold, l.canAllIn, l.toCall, l.minRaiseTo, l.maxRaiseTo], [true, false, true, true, 0, 20, 100]);
  const off = K.legal(s, 1);
  assert.deepEqual([off.canCheck, off.canCall, off.canFold, off.canAllIn, off.canRaise], [false, false, false, false, false]);
});

test('hand state is plain JSON: it survives a round trip and carries on', () => {
  let s = begin({ stacks: { 0: 100, 1: 100 }, button: 1 }, { 0: 1, 1: 2 });
  s = JSON.parse(JSON.stringify(s));
  ({ state: s } = act(s, 0, 'check')); ({ state: s } = act(s, 1, 'check'));
  assert.equal(s.step, 'showdown');
});

test('no betting at all when only one player can still act and has nothing to call', () => {
  let s = begin({ stacks: { 0: 6, 1: 100 }, button: 1 }, { 0: 9, 1: 2 });
  assert.equal(s.step, 'showdown'); assert.equal(s.turn, null);
});

test('every event names a protocol game event', async () => {
  const { GAME_EVENTS } = await import('../../shared/protocol.js');
  const r = play(setup({ stacks: { 0: 30, 1: 60, 2: 100 }, button: 2 }), { values: { 0: 9, 1: 5, 2: 1 }, actions: [[0, 'allIn'], [1, 'allIn'], [2, 'call']] });
  for (const e of r.events) assert.ok(GAME_EVENTS.includes(e.e), e.e);
});

test('the log records every transfer with its hand and kind', () => {
  const r = play(setup({ stacks: { 0: 100, 1: 100 }, button: 1 }), { values: { 0: 9, 1: 1 }, actions: [[0, 'raise', 30], [1, 'call']] });
  const kinds = new Set(r.s.ledger.log.map(t => t.kind));
  for (const k of ['buyIn', 'ante', 'bet', 'win']) assert.ok(kinds.has(k), k);
  assert.ok(r.s.ledger.log.every(t => t.hand === 0 || t.hand === 1));
});
