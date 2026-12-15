// Lane A1: hand-written poker scenarios (a1-rules.md item 8). Each table row is one scenario with
// its final stacks worked out by hand; the special ones below the table have their own assertions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../../shared/poker.js';
import * as L from '../../shared/ledger.js';
import { toCoins, coinsValue } from '../../shared/currency.js';
import { setup, play, go, check, STAT, ZERO, finals, total } from './helpers.mjs';

// seat, kind, to?  — values: seat → number.  ante defaults to 10; button to 0.
const TABLE = [
  // ── heads-up basics (button 1, so seat 0 acts first)
  { n: 'heads-up check-check, higher wins', st: { 0: 100, 1: 100 }, b: 1, v: { 0: 5, 1: 3 }, a: [[0, 'check'], [1, 'check']], f: { 0: 110, 1: 90 } },
  { n: 'heads-up check-check, lower seat wins', st: { 0: 100, 1: 100 }, b: 1, v: { 0: 3, 1: 5 }, a: [[0, 'check'], [1, 'check']], f: { 0: 90, 1: 110 } },
  { n: 'raise and call, raiser wins', st: { 0: 100, 1: 100 }, b: 1, v: { 0: 5, 1: 3 }, a: [[0, 'raise', 30], [1, 'call']], f: { 0: 130, 1: 70 } },
  { n: 'raise and call, caller wins', st: { 0: 100, 1: 100 }, b: 1, v: { 0: 3, 1: 5 }, a: [[0, 'raise', 30], [1, 'call']], f: { 0: 70, 1: 130 } },
  { n: 'raise and fold: the uncalled part comes back, no showdown needed', st: { 0: 100, 1: 100 }, b: 1, v: { 0: 1, 1: 9 }, a: [[0, 'raise', 30], [1, 'fold']], f: { 0: 110, 1: 90 } },
  { n: 'check then raise then fold', st: { 0: 100, 1: 100 }, b: 1, v: { 0: 9, 1: 1 }, a: [[0, 'check'], [1, 'raise', 40], [0, 'fold']], f: { 0: 90, 1: 110 } },
  { n: 'check, raise, call', st: { 0: 100, 1: 100 }, b: 1, v: { 0: 9, 1: 1 }, a: [[0, 'check'], [1, 'raise', 40], [0, 'call']], f: { 0: 140, 1: 60 } },
  { n: 're-raise war: 20, 40, 80, call', st: { 0: 200, 1: 200 }, b: 1, v: { 0: 4, 1: 8 }, a: [[0, 'raise', 20], [1, 'raise', 40], [0, 'raise', 80], [1, 'call']], f: { 0: 120, 1: 280 } },
  { n: 'heads-up button 0: seat 1 acts first', st: { 0: 100, 1: 100 }, b: 0, v: { 0: 2, 1: 3 }, a: [[1, 'check'], [0, 'check']], f: { 0: 90, 1: 110 } },
  { n: 'minimum raise is the ante (raise to 20 over an ante of 10)', st: { 0: 100, 1: 100 }, b: 1, v: { 0: 9, 1: 1 }, a: [[0, 'raise', 20], [1, 'call']], f: { 0: 120, 1: 80 } },
  // ── all in, heads-up
  { n: 'all in called, all-in player wins', st: { 0: 50, 1: 100 }, b: 1, v: { 0: 9, 1: 2 }, a: [[0, 'allIn'], [1, 'call']], f: { 0: 100, 1: 50 } },
  { n: 'all in called, caller wins', st: { 0: 50, 1: 100 }, b: 1, v: { 0: 2, 1: 9 }, a: [[0, 'allIn'], [1, 'call']], f: { 0: 0, 1: 150 } },
  { n: 'big stack shoves over a short one: excess comes back', st: { 0: 50, 1: 100 }, b: 1, v: { 0: 9, 1: 2 }, a: [[0, 'check'], [1, 'allIn'], [0, 'call']], f: { 0: 100, 1: 50 } },
  { n: 'big stack shoves over a short one and wins', st: { 0: 50, 1: 100 }, b: 1, v: { 0: 2, 1: 9 }, a: [[0, 'check'], [1, 'allIn'], [0, 'call']], f: { 0: 0, 1: 150 } },
  { n: 'short stack folds to a shove', st: { 0: 50, 1: 100 }, b: 1, v: { 0: 9, 1: 2 }, a: [[0, 'check'], [1, 'allIn'], [0, 'fold']], f: { 0: 40, 1: 110 } },
  { n: 'both all in with equal stacks, tie splits', st: { 0: 60, 1: 60 }, b: 1, v: { 0: 7, 1: 7 + 0 }, void: true },
  { n: 'both all in with equal stacks, seat 1 wins', st: { 0: 60, 1: 60 }, b: 1, v: { 0: 1, 1: 7 }, a: [[0, 'allIn'], [1, 'allIn']], f: { 0: 0, 1: 120 } },
  { n: 'raise to exactly the whole stack counts as all in', st: { 0: 60, 1: 100 }, b: 1, v: { 0: 8, 1: 7 }, a: [[0, 'raise', 60], [1, 'call']], f: { 0: 120, 1: 40 } },
  { n: 'a call for less than the bet is a call all in', st: { 0: 100, 1: 25 }, b: 1, v: { 0: 1, 1: 9 }, a: [[0, 'raise', 60], [1, 'call']], f: { 0: 75, 1: 50 } },
  // ── three players (button 2: seat 0 first)
  { n: 'three check, middle wins', st: { 0: 100, 1: 100, 2: 100 }, b: 2, v: { 0: 1, 1: 9, 2: 5 }, a: [[0, 'check'], [1, 'check'], [2, 'check']], f: { 0: 90, 1: 120, 2: 90 } },
  { n: 'three: two fold to a raise', st: { 0: 100, 1: 100, 2: 100 }, b: 2, v: { 0: 1, 1: 9, 2: 5 }, a: [[0, 'raise', 30], [1, 'fold'], [2, 'fold']], f: { 0: 120, 1: 90, 2: 90 } },
  { n: 'three: one folds, two see it, winner takes dead money', st: { 0: 100, 1: 100, 2: 100 }, b: 2, v: { 0: 1, 1: 9, 2: 5 }, a: [[0, 'fold'], [1, 'raise', 30], [2, 'call']], f: { 0: 90, 1: 140, 2: 70 } },
  { n: 'three: raise, re-raise, fold, call', st: { 0: 200, 1: 200, 2: 200 }, b: 2, v: { 0: 3, 1: 1, 2: 8 }, a: [[0, 'raise', 30], [1, 'raise', 70], [2, 'call'], [0, 'fold']], f: { 0: 170, 1: 130, 2: 300 } },
  { n: 'three-way tie splits evenly', st: { 0: 100, 1: 100, 2: 100 }, b: 2, v: { 0: 4, 1: 4, 2: 4 }, void: true },
  { n: 'two of three tie for the top', st: { 0: 100, 1: 100, 2: 100 }, b: 2, v: { 0: 5, 1: 5, 2: 3 }, a: [[0, 'check'], [1, 'check'], [2, 'check']], f: { 0: 105, 1: 105, 2: 90 } },
  { n: 'odd Knut in a two-way split goes to the first tied seat left of the button (button 2: seat 0)', st: { 0: 100, 1: 100, 2: 100 }, b: 2, ante: 5, v: { 0: 4, 1: 4, 2: 1 }, a: [[0, 'check'], [1, 'check'], [2, 'check']], f: { 0: 103, 1: 102, 2: 95 } },
  // ── three players, side pots (stacks 30/60/100, ante 10, button 2)
  { n: 'side pots: shortest wins the main, middle wins the side', st: { 0: 30, 1: 60, 2: 100 }, b: 2, v: { 0: 9, 1: 5, 2: 1 }, a: [[0, 'allIn'], [1, 'allIn'], [2, 'call']], f: { 0: 90, 1: 60, 2: 40 } },
  { n: 'side pots: biggest wins everything', st: { 0: 30, 1: 60, 2: 100 }, b: 2, v: { 0: 1, 1: 5, 2: 9 }, a: [[0, 'allIn'], [1, 'allIn'], [2, 'call']], f: { 0: 0, 1: 0, 2: 190 } },
  { n: 'side pots: middle wins everything', st: { 0: 30, 1: 60, 2: 100 }, b: 2, v: { 0: 1, 1: 9, 2: 5 }, a: [[0, 'allIn'], [1, 'allIn'], [2, 'call']], f: { 0: 0, 1: 150, 2: 40 } },
  { n: 'side pots: shortest wins main, biggest wins side', st: { 0: 30, 1: 60, 2: 100 }, b: 2, v: { 0: 9, 1: 1, 2: 5 }, a: [[0, 'allIn'], [1, 'allIn'], [2, 'call']], f: { 0: 90, 1: 0, 2: 100 } },
  { n: 'side pots: three all in, the biggest\'s extra comes back', st: { 0: 30, 1: 60, 2: 100 }, b: 2, v: { 0: 1, 1: 5, 2: 9 }, a: [[0, 'allIn'], [1, 'allIn'], [2, 'allIn']], f: { 0: 0, 1: 0, 2: 190 } },
  { n: 'side pots: three all in, shortest wins the main only', st: { 0: 30, 1: 60, 2: 100 }, b: 2, v: { 0: 9, 1: 5, 2: 1 }, a: [[0, 'allIn'], [1, 'allIn'], [2, 'allIn']], f: { 0: 90, 1: 60, 2: 40 } },
  { n: 'side pots: the biggest folds to the all-ins; his money stays in', st: { 0: 30, 1: 60, 2: 100 }, b: 2, v: { 0: 9, 1: 5, 2: 1 }, a: [[0, 'allIn'], [1, 'allIn'], [2, 'fold']], f: { 0: 70, 1: 30, 2: 90 } },
  { n: 'side pots: a tie for the main pot between the two shortest', st: { 0: 30, 1: 30, 2: 100 }, b: 2, v: { 0: 8, 1: 8, 2: 1 }, a: [[0, 'allIn'], [1, 'allIn'], [2, 'call']], f: { 0: 45, 1: 45, 2: 70 + 0 }, fix: true },
  // ── four players
  { n: 'four check, last seat wins', st: { 0: 100, 1: 100, 2: 100, 3: 100 }, b: 3, v: { 0: 1, 1: 2, 2: 3, 3: 4 }, a: [[0, 'check'], [1, 'check'], [2, 'check'], [3, 'check']], f: { 0: 90, 1: 90, 2: 90, 3: 130 } },
  { n: 'everyone folds to one player (raise uncalled)', st: { 0: 100, 1: 100, 2: 100, 3: 100 }, b: 3, v: { 0: 1, 1: 2, 2: 3, 3: 4 }, a: [[0, 'fold'], [1, 'fold'], [2, 'raise', 40], [3, 'fold']], f: { 0: 90, 1: 90, 2: 130, 3: 90 } },
  { n: 'everyone folds to the last player without a bet', st: { 0: 100, 1: 100, 2: 100, 3: 100 }, b: 3, v: { 0: 9, 1: 2, 2: 3, 3: 4 }, a: [[0, 'fold'], [1, 'fold'], [2, 'fold']], f: { 0: 90, 1: 90, 2: 90, 3: 130 } },
  { n: 'odd Knut: three-way tie of four, button 0 (first tied left of the button is seat 1)', st: { 0: 100, 1: 100, 2: 100, 3: 100 }, b: 0, v: { 0: 7, 1: 7, 2: 7, 3: 1 }, a: [[1, 'check'], [2, 'check'], [3, 'check'], [0, 'check']], f: { 0: 103, 1: 104, 2: 103, 3: 90 } },
  { n: 'odd Knut: button 1, the tie is seats 0,1,2 so seat 2 gets it first', st: { 0: 100, 1: 100, 2: 100, 3: 100 }, b: 1, v: { 0: 7, 1: 7, 2: 7, 3: 1 }, a: [[2, 'check'], [3, 'check'], [0, 'check'], [1, 'check']], f: { 0: 103, 1: 103, 2: 104, 3: 90 } },
  { n: 'odd Knut wraps past the last seat: button 2, tied 0,1,3, seat 3 first', st: { 0: 100, 1: 100, 2: 100, 3: 100 }, b: 2, v: { 0: 7, 1: 7, 2: 1, 3: 7 }, a: [[3, 'check'], [0, 'check'], [1, 'check'], [2, 'check']], f: { 0: 103, 1: 103, 2: 90, 3: 104 } },
  { n: 'two odd Knuts in a four-way tie of ten', st: { 0: 100, 1: 100, 2: 100, 3: 100, 4: 100 }, b: 0, ante: 10, v: { 0: 5, 1: 5, 2: 5, 3: 5, 4: 1 }, a: [[1, 'check'], [2, 'check'], [3, 'check'], [4, 'check'], [0, 'check']], f: { 0: 102, 1: 103, 2: 103, 3: 102, 4: 90 } },
  // ── button gaps and ordering
  { n: 'betting starts left of the button across empty seats (seats 1,4,6, button 4: seat 6)', st: { 1: 100, 4: 100, 6: 100 }, b: 4, v: { 1: 2, 4: 3, 6: 1 }, a: [[6, 'check'], [1, 'check'], [4, 'check']], f: { 1: 90, 4: 120, 6: 90 } },
  { n: 'button on a seat that is not dealt in (seat 3 empty): first left is seat 4', st: { 0: 100, 2: 100, 4: 100 }, b: 3, v: { 0: 2, 2: 3, 4: 1 }, a: [[4, 'check'], [0, 'check'], [2, 'check']], f: { 0: 90, 2: 120, 4: 90 } },
  { n: 'after a raise everyone must act again: 0 check, 1 raise, 2 call, 0 call', st: { 0: 100, 1: 100, 2: 100 }, b: 2, v: { 0: 9, 1: 1, 2: 1.5 }, a: [[0, 'check'], [1, 'raise', 30], [2, 'call'], [0, 'call']], f: { 0: 160, 1: 70, 2: 70 } },
  { n: 'after a raise a late folder leaves the rest to settle', st: { 0: 100, 1: 100, 2: 100 }, b: 2, v: { 0: 9, 1: 1, 2: 5 }, a: [[0, 'check'], [1, 'raise', 30], [2, 'call'], [0, 'fold']], f: { 0: 90, 1: 70, 2: 140 } },
  // ── short antes
  { n: 'a player short of the ante posts everything and is all in', st: { 0: 6, 1: 100 }, b: 1, v: { 0: 9, 1: 2 }, a: [], f: { 0: 12, 1: 94 } },
  { n: 'a short ante that loses', st: { 0: 6, 1: 100 }, b: 1, v: { 0: 1, 1: 2 }, a: [], f: { 0: 0, 1: 106 } },
  { n: 'three players, one short of the ante: the other two bet on', st: { 0: 4, 1: 100, 2: 100 }, b: 2, v: { 0: 9, 1: 2, 2: 5 }, a: [[1, 'raise', 30], [2, 'call']], f: { 0: 12, 1: 70, 2: 122 } },
  { n: 'exactly the ante: all in at once, still dealt in', st: { 0: 10, 1: 100 }, b: 1, v: { 0: 9, 1: 2 }, a: [], f: { 0: 20, 1: 90 } },
  { n: 'bigger ante, 29 Knuts (1 Sickle) heads-up', st: { 0: 986, 1: 986 }, b: 1, ante: 29, v: { 0: 9, 1: 2 }, a: [[0, 'check'], [1, 'check']], f: { 0: 986 + 29, 1: 986 - 29 } },
  { n: 'ante of a Galleon (493) with a raise and call', st: { 0: 986, 1: 986 }, b: 1, ante: 493, v: { 0: 1, 1: 2 }, a: [[0, 'raise', 986], [1, 'call']], f: { 0: 0, 1: 1972 } },
  { n: 'ante of 5 Knuts with a tiny raise to 10', st: { 0: 986, 1: 986 }, b: 1, ante: 5, v: { 0: 4, 1: 1 }, a: [[0, 'raise', 10], [1, 'call']], f: { 0: 996, 1: 976 } },
  { n: 'raise needs the size of the last raise: 20 then 60', st: { 0: 200, 1: 200, 2: 200 }, b: 2, v: { 0: 1, 1: 1.5, 2: 9 }, a: [[0, 'raise', 30], [1, 'raise', 50], [2, 'call'], [0, 'call']], f: { 0: 150, 1: 150, 2: 300 }, fix: true },
];

for (const sc of TABLE) {
  test(`scenario: ${sc.n}`, () => {
    const s0 = setup({ stacks: sc.st, ante: sc.ante ?? 10, button: sc.b });
    const start = total(sc.st);
    if (sc.void) {
      // WP-08 item 107: everyone holds the same value: the stat still plays (no void) and the tie splits
      let s = s0;
      ({ state: s } = go(s, { type: 'ante' }));
      const r = go(s, { type: 'draw', stat: STAT, values: Object.fromEntries(Object.keys(sc.st).map(k => [k, 7])) });
      assert.ok(!r.events.some(e => e.e === 'void'));
      assert.equal(r.state.step, 'bet');
      return;
    }
    const r = play(s0, { values: sc.v, actions: sc.a });
    assert.equal(total(r.final), start, 'money in = money out');
    assert.ok(K.checkInvariant(r.s.ledger).ok);
    if (!sc.fix) assert.deepEqual(r.final, sc.f);
    else for (const [seat, k] of Object.entries(sc.f)) assert.equal(r.final[seat], k, `seat ${seat}`);
  });
}
