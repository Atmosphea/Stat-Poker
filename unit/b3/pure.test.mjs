// Lane B3: pure helpers of the show and the settle-up (b3-show.md items 5, 6, 8, 9).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handsFromLog, transfersOf, replayBeats, caption, settleView, plainText, TABS, FOOTER } from '../../client/ui/settle/pure.js';
import { potOrder, splitCount, gains, createHolds } from '../../client/pot/payout.js';
import { scratchTimes } from '../../client/pot/tally.js';
import { longGone } from '../../client/ui/settle/cashout.js';
import * as Settle from '../../shared/settle.js';
import * as Ledger from '../../shared/ledger.js';

const names = { 0: 'Ana', 1: 'Ben', 2: 'Cy' };

test('pots play last side pot first, the main pot last', () => {
  assert.deepEqual(potOrder([{ amount: 90 }, { amount: 60 }]), [1, 0]);
  assert.deepEqual(potOrder([{ amount: 5 }]), [0]);
});

test('splitCount: largest remainder, adds up exactly', () => {
  assert.deepEqual(splitCount(10, [90, 60]), [6, 4]);
  assert.deepEqual(splitCount(7, [1, 1, 1]), [3, 2, 2]);
  assert.deepEqual(splitCount(0, [3, 4]), [0, 0]);
  assert.deepEqual(splitCount(5, [0, 0]), [0, 5]);
  for (let n = 0; n < 60; n++) assert.equal(splitCount(n, [13, 29, 7]).reduce((a, b) => a + b, 0), n);
});

test('gains are per kind and never negative', () => {
  assert.deepEqual(gains({ G: 1, S: 3, K: 4 }, { G: 2, S: 1, K: 9 }), { G: 1, S: 0, K: 5 });
  assert.deepEqual(gains(null, { G: 1, S: 0, K: 0 }), { G: 1, S: 0, K: 0 });
});

test('holds set aside and give back exactly what they took', () => {
  const coins = { arrive: Array.from({ length: 8 }, () => ({ G: 0, S: 0, K: 1 })) };
  const h = createHolds(coins);
  h.hold(2, { G: 1, S: 2, K: 3 });
  assert.deepEqual(coins.arrive[2], { G: 1, S: 2, K: 4 });
  h.releaseOne(2, 'S'); h.releaseOne(2, 'S'); h.releaseOne(2, 'S'); // the third S comes off the biggest held kind
  assert.deepEqual(h.state()[2], { G: 0, S: 0, K: 3 });
  h.release();
  assert.deepEqual(coins.arrive[2], { G: 0, S: 0, K: 1 }, 'only what the hold added comes back off');
  assert.equal(h.any, false);
});

test('tally sounds: one per mark, at most 12, inside the drawing', () => {
  assert.equal(scratchTimes(5, 1200, 12).length, 5);
  assert.equal(scratchTimes(40, 1200, 12).length, 12);
  assert.ok(scratchTimes(40, 1200, 12).every(t => t > 0 && t < 1200));
  assert.deepEqual(scratchTimes(0, 1200, 12), []);
});

/** a small log: hand 1 Ben loses 246 K to Ana (the worked example's money), hand 2 a void with antes returned */
const log = [
  { e: 'handStart', d: { hand: 1, button: 2, dealtIn: [0, 1, 2] } },
  { e: 'ante', d: { seat: 0, knuts: 10 } }, { e: 'ante', d: { seat: 1, knuts: 10 } }, { e: 'ante', d: { seat: 2, knuts: 10 } },
  { e: 'action', d: { seat: 0, kind: 'raise', paid: 236 } }, { e: 'action', d: { seat: 1, kind: 'call', paid: 236 } }, { e: 'action', d: { seat: 2, kind: 'fold', paid: 0 } },
  { e: 'payout', d: { pots: [{ amount: 502, winners: [0], shares: [502] }] } },
  { e: 'tally', d: { remaining: 3 } },
  { e: 'handStart', d: { hand: 2, button: 0, dealtIn: [0, 1, 2] } },
  { e: 'ante', d: { seat: 0, knuts: 10 } }, { e: 'ante', d: { seat: 1, knuts: 10 } }, { e: 'ante', d: { seat: 2, knuts: 10 } },
  { e: 'action', d: { seat: 1, kind: 'raise', paid: 50 } }, { e: 'change', d: { seat: 1, coins: { G: 0, S: 0, K: 40 } } },
  { e: 'action', d: { seat: 0, kind: 'fold', paid: 0 } }, { e: 'action', d: { seat: 2, kind: 'fold', paid: 0 } },
  { e: 'payout', d: { pots: [{ amount: 30, winners: [1], shares: [30] }] } },
];

test('hands from the log: paid in less change, shares out', () => {
  const h = handsFromLog(log);
  assert.equal(h.length, 2);
  assert.deepEqual(h[0].paid, { 0: 246, 1: 246, 2: 10 });
  assert.deepEqual(h[0].got, { 0: 502 });
  assert.deepEqual(h[1].paid, { 0: 10, 1: 20, 2: 10 });
});

test('transfers: losers to winners, whole Knuts, adding up', () => {
  const t = transfersOf(handsFromLog(log)[0]);
  assert.deepEqual(t, [{ from: 1, to: 0, knuts: 246 }, { from: 2, to: 0, knuts: 10 }]);
  const split = transfersOf({ hand: 3, paid: { 0: 10, 1: 10, 2: 11 }, got: { 0: 15, 1: 16 } });
  assert.equal(split.reduce((a, x) => a + x.knuts, 0), 11);
  assert.ok(split.every(x => x.from === 2));
});

test('replay beats: one per hand, captions say who paid whom', () => {
  const b = replayBeats(log, names, 12);
  assert.equal(b.length, 2);
  assert.equal(b[0].caption, "Hand 1: Ben's 8 S 14 K went to Ana, and 1 more");
  assert.equal(b[1].caption, "Hand 2: Ana's 10 K went to Ben, and 1 more");
});

test('replay beats: long games merge hands into at most 12 beats', () => {
  const long = [];
  for (let k = 1; k <= 30; k++) long.push({ e: 'handStart', d: { hand: k } }, { e: 'ante', d: { seat: 0, knuts: 29 } }, { e: 'ante', d: { seat: 1, knuts: 29 } }, { e: 'payout', d: { pots: [{ amount: 58, winners: [k % 2], shares: [58] }] } });
  const b = replayBeats(long, names, 12);
  assert.ok(b.length <= 12, `${b.length} beats`);
  assert.deepEqual(b[0].hands, [1, 3]);
  assert.equal(b.at(-1).hands[1], 30);
  assert.match(b[0].caption, /^Hands 1–3: /);
  assert.equal(caption([4, 4], [], names), 'Hand 4: nothing changed hands');
  assert.equal(caption([7, 7], [{ from: 0, to: 1, knuts: 3 * 493 }], names), "Hand 7: Ana's 3 G went to Ben");
});

/** A1's worked example (a1-rules.md), through the real settle.js */
function workedExample() {
  const players = [{ seat: 0, name: 'Ana', bought: 493, final: 739 }, { seat: 1, name: 'Ben', bought: 493, final: 247 }, { seat: 2, name: 'Cy', bought: 493, final: 493 }];
  let l = Ledger.createLedger();
  for (const p of players) l = Ledger.buyIn(l, p.seat, 493, 'buyIn');
  l = Ledger.move(l, { kind: 'towers', seat: 1 }, { kind: 'pot', pot: 0 }, 246, { hand: 1, kind: 'bet' });
  l = Ledger.move(l, { kind: 'pot', pot: 0 }, { kind: 'towers', seat: 0 }, 246, { hand: 1, kind: 'win' });
  return JSON.parse(JSON.stringify(Settle.settle({ players, host: 0, ledger: l })));
}

test("settle view: A1's worked example shows exactly", () => {
  const v = settleView(workedExample(), names);
  assert.deepEqual(TABS.map(t => t.label), ['Fewest payments', 'Player to player', 'Through the host']);
  assert.deepEqual(v.tabs.fewest, ['BEN PAYS ANA $12.47']);
  assert.deepEqual(v.tabs.playerToPlayer, ['BEN PAYS ANA $12.47']);
  assert.deepEqual(v.tabs.throughHost, ['ANA PAYS BEN $12.53', 'ANA PAYS CY $25.00']);
  assert.deepEqual(v.results.map(r => `${r.name} ${r.text}`), ['Ana +$12.47', 'Ben −$12.47', 'Cy $0.00']);
  assert.deepEqual(v.results.map(r => r.sign), [1, -1, 0]);
  assert.equal(plainText(v.tabs.throughHost), 'ANA PAYS BEN $12.53\nANA PAYS CY $25.00');
  assert.equal(FOOTER, "Stat Poker doesn't move money. Settle up however your table agrees.");
});

test('settle view: the same settle gives the same lines in the same order, every time', () => {
  const a = settleView(workedExample(), names), b = settleView(JSON.parse(JSON.stringify(workedExample())), { ...names });
  assert.deepEqual(a, b);
});

test('force: seats gone at least 5 minutes', () => {
  const m = new Map([[1, 0], [2, 200_000]]);
  assert.deepEqual(longGone(m, 300_000, 300_000), [1]);
});
