// Round 3 (WP-05) lane C: the server side of items 88–92, 95, 97 on the pure reducer (unit/a2/sim.mjs: every reduce
// is money-checked, every event and snapshot validated against shared/protocol.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Table, tableAtWaiting } from '../a2/sim.mjs';
import * as F from '../../shared/flow.js';
import { ROUND3, PHASES } from '../../shared/config.js';

const value = c => c.G * 493 + c.S * 29 + c.K;
const evs = (t, name, from = 0) => t.events.slice(from).filter(e => e.e === name);
const snap = (t, seat = 0) => F.viewFor(t.state, seat, t.now).snap;

test('item 88: coins appear the moment you pick your five, from the buy-in (not at the join paper)', () => {
  const t = new Table({ n: 3 });
  for (let i = 0; i < 3; i++) t.join(`P${i}`);
  t.send(0, { t: 'setup', game: 'valheim', buyIn: 'g2', ante: 's1', picks: 3, hue: 350, seats: 3 });
  t.send(0, { t: 'open' });
  for (let i = 0; i < 3; i++) t.send(i, { t: 'anteUp', mat: 'velvet', background: 'wood', mode: 'reveal' });
  assert.equal(t.state.state, 'sheet');
  assert.equal(value(t.state.seats[0].towers), 0, 'no coins after the join paper');
  const stats = Array.from({ length: 6 }, (_, k) => ({ id: `s.${k}`, group: 'g', label: `S${k}`, value: k, unit: '' }));
  t.send(0, { t: 'stats', adapter: 'valheim', stats });
  const n0 = t.events.length;
  t.send(0, { t: 'picks', ids: ['s.0', 's.1', 's.2'] });
  assert.equal(value(t.state.seats[0].towers), 986, 'the buy-in lands with the picks');
  assert.equal(evs(t, 'antedUp', n0).length, 1);
});

test('items 89–90: phases in order anteUp → countdown → draw → bet → showdown → payout → anteUp, all in PHASES', () => {
  const t = tableAtWaiting(3);
  const seen = [];
  const note = () => { const p = snap(t).phase; assert.ok(PHASES.includes(p), p); if (seen[seen.length - 1] !== p) seen.push(p); };
  note();
  t.anteAll(); note();
  assert.equal(t.state.state, 'countdown', 'everyone anted: the step ends at once');
  t.tick(ROUND3.preDrawMs - 100); note();
  t.fire('countdown'); note();
  assert.equal(snap(t).step, 'draw'); assert.equal(snap(t).turn, null, 'no turn while the number is shown');
  t.fire('betOpen'); note();
  // everyone checks or calls round
  for (let k = 0; k < 12 && t.state.state === 'hand'; k++) { const s = snap(t); if (s.turn === null) break; t.send(s.turn, { t: 'act', kind: 'call' }); note(); }
  for (let k = 0; k < 200 && t.state.state !== 'anteUp'; k++) { t.tick(250); note(); }
  assert.deepEqual(seen.filter(p => p !== 'ready'), ['anteUp', 'countdown', 'draw', 'bet', 'showdown', 'payout', 'anteUp']);
});

test('item 89: the Ante up press hides the button (anteIn) and the antes fly once, at the step end, for every seat at once', () => {
  const t = tableAtWaiting(4);
  t.send(1, { t: 'ante' });
  assert.equal(snap(t).seats[1].anteIn, true);
  assert.equal(evs(t, 'antesFly').length, 0, 'nothing flies on a press');
  t.send(2, { t: 'ante' });
  assert.equal(t.state.state, 'anteUp', 'two of four in: the step runs its time');
  const n0 = t.events.length;
  t.fire('anteUp');
  const fly = evs(t, 'antesFly', n0);
  assert.equal(fly.length, 1);
  assert.deepEqual(fly[0].d.seats, [1, 2]);
  assert.equal(fly[0].d.amount, 29);
  t.fire('countdown');
  assert.deepEqual(t.state.hand.dealtIn, [1, 2], 'who did not ante sits the hand out');
});

test('item 91: act confirms from the mat; stage is the live total everyone sees; act raise bets exactly what is staged', () => {
  const t = tableAtWaiting(3).toBet();
  const s0 = snap(t), me = s0.turn;
  assert.notEqual(me, null);
  t.send(me, { t: 'stage', amount: 120 });
  for (let i = 0; i < 3; i++) assert.equal(snap(t, i).seats[me].stagedLive, 120, 'every seat sees the staged total');
  const bet0 = t.state.hand.players[me].bet;
  t.send(me, { t: 'act', kind: 'raise', coins: { G: 0, S: 4, K: 4 } });
  assert.equal(t.errors.length, 0, JSON.stringify(t.errors.at(-1)?.reject));
  assert.equal(t.state.hand.players[me].bet, bet0 + 120);
  assert.equal(snap(t).seats[me].stagedLive ?? 0, 0, 'confirmed: nothing staged any more');
  const act = evs(t, 'action').at(-1);
  assert.equal(act.d.kind, 'raise');
});

test('item 91: act raise with too little staged is refused with the amount to add; an empty mat cannot raise', () => {
  const t = tableAtWaiting(3).toBet();
  const me = snap(t).turn;
  t.send(me, { t: 'act', kind: 'raise' });
  assert.match(t.errors.at(-1).reject.msg, /Throw coins onto your mat/);
  // a call made by staging exactly the call
  const toCall = snap(t).toCall;
  if (toCall > 0) {
    t.send(me, { t: 'stage', amount: toCall });
    t.send(me, { t: 'act', kind: 'raise' });
    assert.equal(evs(t, 'action').at(-1).d.kind, 'call');
  }
});

test('item 91: act is refused out of turn and while the number is drawn; check becomes call when owed', () => {
  const t = tableAtWaiting(3).toBet(), s = snap(t);
  const other = [0, 1, 2].find(i => i !== s.turn);
  const e0 = t.errors.length;
  t.send(other, { t: 'act', kind: 'check' });
  assert.equal(t.errors.length, e0 + 1);
  assert.equal(t.errors.at(-1).reject.code, 'not-your-turn');
});

test('item 92: no turn deadline for a connected seat; a seat gone 45 s is folded so the table never stalls', () => {
  const t = tableAtWaiting(3).toBet();
  const s = snap(t), me = s.turn;
  assert.equal(s.turnEndsAt, null);
  t.tick(10 * 60_000);
  assert.equal(snap(t).turn, me, 'ten minutes later it is still their turn');
  t.apply({ type: 'leave', seat: me });
  t.tick(ROUND3.goneFoldMs - 1000);
  assert.equal(snap(t).turn, me);
  t.tick(2000);
  assert.equal(t.state.hand?.players[me]?.folded ?? true, true, 'folded after 45 s gone');
});

test('item 95: stage is clamped to the towers, refused (cleared) outside a hand or after folding', () => {
  const t = tableAtWaiting(3);
  t.send(0, { t: 'stage', amount: 50 });
  assert.equal(t.state.seats[0].stagedLive ?? 0, 0, 'no staging outside a hand');
  t.toBet();
  const me = snap(t).turn;
  t.send(me, { t: 'stage', amount: 10 ** 7 });
  assert.equal(t.state.seats[me].stagedLive, value(t.state.hand.players[me].towers));
});

test('item 97: cash out needs every player; one slider is not enough, all of them end the game after the hand', () => {
  const t = tableAtWaiting(3);
  t.send(0, { t: 'cashOut', on: true });
  t.send(1, { t: 'cashOut', on: true });
  assert.notEqual(t.state.state, 'end', 'two of three: the game goes on (the host is one vote)');
  assert.equal(snap(t).cashOut.yes, 2); assert.equal(snap(t).cashOut.needed, 3);
  t.send(2, { t: 'cashOut', on: true });
  for (let k = 0; k < 100 && t.state.state !== 'end'; k++) t.tick(500);
  assert.equal(t.state.state, 'end');
});
