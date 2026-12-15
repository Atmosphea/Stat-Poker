// WP-08 (round 4, the owner’s night play-test) lane C: the round = the pile, every draw has numbers, the 5 s countdown,
// the stuck ante step (item 115), the draw / winner events, the ribbon's wait line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../../shared/flow.js';
import { ROUND4 } from '../../shared/config.js';
import { validate } from '../../shared/protocol.js';
import { Table } from '../a2/sim.mjs';
import { real, scripted } from '../../worker/hand.js';
import { statusLine, waitLine } from '../../client/ui/status-line.js';

/** two (or n) people with the SAME save (the owner testing in two browsers), five picks each, at the first ante step */
function sameSave(n = 2, engine = real) {
  const t = new Table({ engine, n });
  for (let i = 0; i < n; i++) t.join(`Player${i}`);
  t.send(0, { t: 'setup', game: 'valheim', buyIn: 'g2', ante: 's1', picks: 5, hue: 350, seats: n });
  t.send(0, { t: 'open' });
  for (let i = 0; i < n; i++) t.send(i, { t: 'anteUp', mat: 'velvet', background: 'wood', mode: 'reveal' });
  const stats = Array.from({ length: 30 }, (_, k) => ({ id: `s.${k}`, group: 'g', label: `Stat ${k}`, value: k % 4 === 0 ? 0 : k * 3, unit: 'u' }));
  for (let i = 0; i < n; i++) { t.send(i, { t: 'stats', adapter: 'valheim', stats }); t.send(i, { t: 'picks', ids: [0, 1, 2, 3, 4].map(k => `s.${k + i * 5}`) }); }
  return t;
}
/** play one hand to its end: everyone antes, everyone checks / calls */
function playHand(t) {
  t.toBet();
  for (let g = 0; g < 20 && t.state.state === 'hand' && t.state.hand?.step === 'bet'; g++) t.send(t.state.hand.turn, { t: 'act', kind: 'call' });
  t.fire('tally');
}

for (const [name, engine] of [['real', real], ['scripted', scripted]]) {
  test(`items 106–107 (${name} engine): the same save on both seats plays all 10 picks as 10 hands, stat to stat, no void, no menu`, () => {
    const t = sameSave(2, engine);
    assert.equal(t.state.state, 'anteUp'); assert.equal(t.state.between, true);
    assert.deepEqual(F.publicSnapshot(t.state, t.now).pile, { remaining: 10, total: 10 });
    const lock = t.events.filter(e => e.e === 'pileIn');
    assert.equal(lock.length, 1); assert.deepEqual(lock[0].d, { seats: [{ seat: 0, n: 5 }, { seat: 1, n: 5 }], total: 10 });
    const states = new Set();
    for (let h = 0; h < 10; h++) {
      playHand(t);
      states.add(t.state.state);
      if (h < 9) assert.equal(t.state.state, 'anteUp', `back to the ante step after hand ${h + 1}`);
    }
    assert.equal(t.state.state, 'end');
    assert.equal(t.hands, 10);
    assert.equal(t.events.filter(e => e.e === 'void').length, 0);
    assert.equal(t.events.filter(e => e.e === 'draw').length, 10);
    assert.ok(!states.has('sheet') && !states.has('waiting'), 'no pick sheet or waiting room between hands');
    for (const e of t.events.filter(x => x.e === 'draw')) { assert.equal(typeof e.d.stat.name, 'string'); assert.ok(e.d.stat.name.length > 0); assert.equal(e.d.total, 10); }
    // ties (same save) split: every winner event names both seats
    const ws = t.events.filter(e => e.e === 'winner');
    assert.equal(ws.length, 10);
    for (const w of ws) assert.deepEqual(w.d.winners, [0, 1]);
    assert.equal(F.moneyCheck(t.state, engine).ok, true);
  });
}

test('item 105 contract: showdown = reveal per in-hand seat, then winner {winners, value}', () => {
  const t = new Table({ engine: real, n: 2 });
  t.join('Ann'); t.join('Bob');
  t.send(0, { t: 'setup', game: 'valheim', buyIn: 'g2', ante: 's1', picks: 5, hue: 350, seats: 2 });
  t.send(0, { t: 'open' });
  for (const i of [0, 1]) t.send(i, { t: 'anteUp', mat: 'velvet', background: 'wood', mode: 'reveal' });
  for (const i of [0, 1]) {
    t.send(i, { t: 'stats', adapter: 'valheim', stats: Array.from({ length: 10 }, (_, k) => ({ id: `s.${k}`, group: 'g', label: `Stat ${k}`, value: 10 + k + i * 100, unit: 'u' })) });
    t.send(i, { t: 'picks', ids: [0, 1, 2, 3, 4].map(k => `s.${k + i * 5}`) });
  }
  const from = t.events.length;
  playHand(t);
  const evs = t.events.slice(from).map(e => e.e).filter(e => ['draw', 'showdown', 'reveal', 'winner', 'payout'].includes(e));
  assert.deepEqual(evs, ['draw', 'showdown', 'reveal', 'reveal', 'winner', 'payout']);
  const win = t.events.slice(from).find(e => e.e === 'winner');
  assert.deepEqual(win.d.winners, [1]); assert.ok(win.d.value >= 110);
  for (const e of t.events.slice(from)) assert.ok(validate({ v: 1, t: 'ev', n: e.n, e: e.e, d: e.d, at: t.now }, 's2c').ok, e.e);
});

test('item 107: a stat only one seat picked: the others count 0 from their save, and it still plays', () => {
  const t = new Table({ engine: real, n: 2 });
  t.join('Ann'); t.join('Bob');
  t.send(0, { t: 'setup', game: 'valheim', buyIn: 'g2', ante: 's1', picks: 5, hue: 350, seats: 2 });
  t.send(0, { t: 'open' });
  for (const i of [0, 1]) t.send(i, { t: 'anteUp', mat: 'velvet', background: 'wood', mode: 'reveal' });
  // Ann has stats a.*, Bob has b.*: no overlap at all
  for (const [i, p] of [[0, 'a'], [1, 'b']]) {
    t.send(i, { t: 'stats', adapter: 'valheim', stats: Array.from({ length: 6 }, (_, k) => ({ id: `${p}.${k}`, group: 'g', label: `${p} ${k}`, value: 5 + k, unit: 'u' })) });
    t.send(i, { t: 'picks', ids: [0, 1, 2, 3, 4].map(k => `${p}.${k}`) });
  }
  for (let h = 0; h < 10; h++) playHand(t);
  assert.equal(t.state.state, 'end');
  assert.equal(t.events.filter(e => e.e === 'void').length, 0);
  assert.equal(t.events.filter(e => e.e === 'winner').length, 10);
});

test('item 108: once everyone is in, exactly 5 s to the draw', () => {
  const t = sameSave(3);
  t.send(0, { t: 'ante' }); t.send(1, { t: 'ante' });
  assert.equal(t.state.state, 'anteUp', 'one still to press');
  t.send(2, { t: 'ante' });
  assert.equal(t.state.state, 'countdown'); assert.equal(t.state.preDraw, true);
  assert.equal(ROUND4.allInCountdownMs, 5000);
  assert.equal(t.state.countdown.ms, 5000); assert.equal(t.state.countdown.endsAt - t.now, 5000);
  t.tick(4999); assert.equal(t.state.state, 'countdown');
  t.tick(1); assert.equal(t.state.state, 'hand');
});

test('item 115: Ante up pressed in the 5 s before the draw joins this hand (never "Ante up comes before each hand")', () => {
  const t = sameSave(3);
  t.send(0, { t: 'ante' }); t.send(1, { t: 'ante' });
  t.fire('anteUp'); // the step's time runs out with seat 2 still on the button
  assert.equal(t.state.state, 'countdown');
  const out = t.send(2, { t: 'ante' });
  assert.equal(out.reject, undefined);
  assert.ok(out.events.some(e => e.e === 'antesFly' && e.d.seats.includes(2)));
  t.fire('countdown');
  assert.equal(t.state.state, 'hand');
  assert.deepEqual(t.state.hand.dealtIn, [0, 1, 2]);
  assert.ok(!t.errors.some(e => /before each hand/.test(e.reject.msg)));
});

test('item 115: the ante step always says what it waits for (snap.anteWait), and the ribbon names them', () => {
  const t = sameSave(3);
  t.send(0, { t: 'ante' });
  const snap = F.publicSnapshot(t.state, t.now);
  assert.deepEqual(snap.anteWait, [{ seat: 1, why: 'ante' }, { seat: 2, why: 'ante' }]);
  assert.ok(validate({ v: 1, t: 'snap', snap }, 's2c').ok);
  const me = snap.seats[0];
  const line = statusLine({ snap, me, seat: 0, host: true, staged: 0, view: 'none' });
  assert.match(line, /You are in\. Waiting for Player1 and Player2 to press Ante up\./);
  // only one in when the time runs out: the step goes on and still names who it waits for
  t.fire('anteUp');
  assert.equal(t.state.state, 'anteUp');
  const s2 = F.publicSnapshot(t.state, t.now);
  assert.match(statusLine({ snap: s2, me: s2.seats[0], seat: 0, host: true, staged: 0, view: 'none' }), /Waiting for Player1 and Player2 to press Ante up\. A hand needs two players in\./);
  assert.equal(waitLine({ anteWait: [{ seat: 1, why: 'rebuy' }], seats: s2.seats }, 0), 'Waiting for Player1 to rebuy.');
  // in the countdown, someone not in is told to press now
  t.send(1, { t: 'ante' });
  assert.equal(t.state.state, 'anteUp'); // seat 2 still has time
  t.fire('anteUp');
  const s3 = F.publicSnapshot(t.state, t.now);
  assert.equal(s3.phase, 'countdown');
  assert.match(statusLine({ snap: s3, me: s3.seats[2], seat: 2, host: false, staged: 0, view: 'none' }), /press Ante up on your mat now to play this hand/);
});

test('item 106: cash out by everyone ends the round early; the settle-up is followed by picking again', () => {
  const t = sameSave(2);
  playHand(t);
  t.send(0, { t: 'cashOut', on: true }); t.send(1, { t: 'cashOut', on: true });
  assert.equal(t.state.state, 'end');
  t.fire('replay');
  assert.ok(t.state.settle);
  t.send(t.state.host, { t: 'newGame' });
  assert.equal(t.state.state, 'sheet');
  for (const i of [0, 1]) t.send(i, { t: 'picks', ids: [0, 1, 2, 3, 4].map(k => `s.${k + 10 + i * 5}`) });
  assert.equal(t.state.state, 'anteUp'); assert.equal(t.state.between, true);
  assert.equal(F.publicSnapshot(t.state, t.now).pile.total, 10);
});

test('item 107: a DEV bot gets a steady stand-in value for a person\'s stat (a real contest), people only their own', () => {
  const t = new Table({ engine: real, n: 2 });
  t.join('Ann'); t.join('Bot 1', 'bot:ABCD12:Bot 1');
  t.send(0, { t: 'setup', game: 'valheim', buyIn: 'g2', ante: 's1', picks: 5, hue: 350, seats: 2 });
  t.send(0, { t: 'open' });
  for (const i of [0, 1]) t.send(i, { t: 'anteUp', mat: 'velvet', background: 'wood', mode: 'reveal' });
  t.send(0, { t: 'stats', adapter: 'valheim', stats: Array.from({ length: 5 }, (_, k) => ({ id: `a.${k}`, group: 'g', label: `a ${k}`, value: 100 + k, unit: 'u' })) });
  t.send(0, { t: 'picks', ids: [0, 1, 2, 3, 4].map(k => `a.${k}`) });
  t.send(1, { t: 'stats', adapter: 'valheim', stats: Array.from({ length: 5 }, (_, k) => ({ id: `bot.stat.${k}`, group: 'g', label: `b ${k}`, value: 50 + k, unit: 'u' })) });
  t.send(1, { t: 'picks', ids: [0, 1, 2, 3, 4].map(k => `bot.stat.${k}`) });
  const botWins = [];
  for (let h = 0; h < 10; h++) {
    const from = t.events.length;
    playHand(t);
    const d = t.events.slice(from).find(e => e.e === 'draw')?.d;
    const w = t.events.slice(from).find(e => e.e === 'winner')?.d;
    if (d.stat.id.startsWith('a.')) botWins.push(w.winners.includes(1));
    else assert.deepEqual(w.winners, [1], 'Ann holds 0 of a bot stat (people get no stand-in)');
  }
  assert.equal(botWins.length, 5);
});
