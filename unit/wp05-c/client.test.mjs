// Round 3 (WP-05) lane C: the pure client pieces (mat button words, the counter's roll, the ribbon lines, the host's
// ante dialogue) and the bank mat's geometry (shared/layout.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mainLabel } from '../../client/table/buttons.js';
import { rollValue, figures } from '../../client/table/bank.js';
import { statusLine } from '../../client/ui/status-line.js';
import { anteDialogue } from '../../client/ui/anteStep.js';
import { bankOf, bankSlots, matOf, matOutline, sectionIndex, layoutFor, starOutline, inPolygon } from '../../shared/layout.js';
import { COINS, ROUND2, ROUND3, RING } from '../../shared/config.js';

test('item 91/95: the main mat button reads Check, Call with the amount, Raise with the live total, or Ante up', () => {
  assert.equal(mainLabel({ mode: 'turn', toCall: 0, thrown: 0 }), 'Check');
  assert.equal(mainLabel({ mode: 'turn', toCall: 29, thrown: 0 }), 'Call\n29 Knuts');
  assert.equal(mainLabel({ mode: 'turn', toCall: 29, thrown: 87 }), 'Raise\n87 Knuts', 'a coin on the mat turns Call into Raise');
  assert.equal(mainLabel({ mode: 'ante', ante: 29 }), 'Ante up\n29 Knuts');
});

test('item 93: the counter rolls from the shown value to the new one and lands exactly; figures group thousands', () => {
  assert.equal(rollValue(986, 493, 0), 986);
  assert.equal(rollValue(986, 493, 1), 493);
  const mid = rollValue(986, 493, 0.5);
  assert.ok(mid < 986 && mid > 493);
  assert.equal(figures(1972), '1\u2009972');
  assert.equal(figures(29), '29');
});

test('item 94: coins are 1.5 × bigger (diameter and thickness)', () => {
  const d = Object.fromEntries(COINS.map(c => [c.id ?? c.kind ?? c.name, c.diameterCm]));
  const ds = COINS.map(c => c.diameterCm);
  assert.deepEqual(ds, [7.95, 6.6, 5.1], JSON.stringify(d));
  assert.deepEqual({ ...ROUND2.coinThick }, { G: 0.6, S: 0.52, K: 0.46 });
});

test('item 93: the bank mat is a half disc on the left of each arm, holds six towers and the counter, for n = 2–8', () => {
  for (let n = 2; n <= 8; n++) for (let seat = 0; seat < n; seat++) {
    const b = bankOf(n, seat, 0), S = bankSlots(n, seat, 0), L = layoutFor(n, 0);
    assert.ok(b.radius >= 23.5, `n=${n} generous: r ${b.radius}`);
    assert.equal(S.towers.length, 6);
    for (const t of S.towers) assert.ok(b.contains(t.x, t.y), `n=${n} tower in its bank`);
    assert.ok(b.contains(S.counter.x, S.counter.y));
    // on the player's left: the bank's centre has a negative lateral in the seat frame
    const a = L.angles[seat], lat = -Math.sin(a) * b.centre.x + Math.cos(a) * b.centre.y;
    assert.ok(lat < 0, `n=${n} seat ${seat} bank on the left`);
    // the bank counts as your own section (lane G's hand stays attached there)
    assert.equal(sectionIndex(n, b.centre.x, b.centre.y, 0), seat);
    // the betting mat stays outside the inner circle and outside the bank
    const M = matOf(n, seat, 0);
    assert.ok(!M.contains(b.centre.x, b.centre.y));
    assert.ok(M.rMin > RING.inner);
  }
});

test('item 93: the mat outline is the star plus every bank, and contains every bank centre', () => {
  for (let n = 2; n <= 8; n++) {
    const out = matOutline(n, 0), star = starOutline(n, 0);
    assert.ok(out.length > star.length);
    for (let s = 0; s < n; s++) { const c = bankOf(n, s, 0).centre; assert.ok(inPolygon(out, c.x, c.y)); }
  }
});

test('ribbon: every phase says what to do next; no turn timer (item 92)', () => {
  const seat = 0, base = { seats: [{ name: 'A' }, { name: 'B' }], anteKnuts: 29, between: true, countdown: null, toCall: 0 };
  const me = { anted: true, picked: true, towers: { G: 2, S: 0, K: 0 }, inHand: true };
  const L = (snap, m = me, o = {}) => statusLine({ snap: { ...base, ...snap }, me: m, seat, host: false, staged: 0, view: 'none', ...o });
  assert.match(L({ phase: 'anteUp' }), /Ante up button on your mat/);
  assert.match(L({ phase: 'anteUp' }, me, { host: true }), /Press the Ante up button on your mat/);
  assert.match(L({ phase: 'anteUp' }, { ...me, anteIn: true }), /You are in/);
  assert.match(L({ phase: 'anteUp' }, { ...me, picked: false }), /pick your 5 stats/);
  assert.match(L({ phase: 'anteUp', picks: 3 }, { ...me, picked: false }), /pick your 3 stats/);
  assert.match(L({ phase: 'sheet' }, { ...me, anted: false }), /Nothing is paid yet: the ante \(29 Knuts\) goes in before each hand/);
  assert.match(L({ phase: 'sheet' }, { ...me, picked: false }), /coins appear when you have picked/);
  assert.match(L({ phase: 'countdown' }, { ...me, anteIn: true }), /Everyone is in. The stat is drawn/); // WP-08 item 108
  assert.match(L({ phase: 'draw' }), /drawn/);
  assert.match(L({ phase: 'bet', turn: 0 }), /Your turn: press Check, throw coins/);
  assert.match(L({ phase: 'bet', turn: 0, toCall: 58 }), /Call \(58 Knuts\)/);
  assert.match(L({ phase: 'anteUp' }), /\(29 Knuts\)/);
  assert.match(L({ phase: 'bet', turn: 0 }, me, { staged: 87 }), /on your mat\. Press Raise/);
  assert.match(L({ phase: 'bet', turn: 1 }), /B is betting/);
  assert.match(L({ phase: 'payout' }), /flies to the winner/);
  assert.match(L({ phase: 'bet', turn: 1 }, { anted: false }), /A hand is being played\. You can join at the next ante step/);
  for (const ph of ['anteUp', 'countdown', 'draw', 'bet', 'showdown', 'payout']) assert.doesNotMatch(L({ phase: ph, turn: 0, turnEndsAt: Date.now() + 9000 }), /then you (fold|check)/);
});

test('item 89: the host dialogue shows the ante value and, once in, who is still to ante', () => {
  const a = anteDialogue({ ante: 29, in: false, waiting: 2, secs: 12 });
  assert.match(a.title, /29 Knuts \(1 Sickle\)/);
  assert.match(a.button, /Ante up 29 Knuts · 12s/);
  const b = anteDialogue({ ante: 29, in: true, waiting: 2, secs: 12 });
  assert.match(b.line, /Waiting for 2 players/);
  assert.ok(ROUND3.anteStepMs >= 10_000);
});
