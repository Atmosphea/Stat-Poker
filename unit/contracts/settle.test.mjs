// Contract: shared/settle.js (lane A1; a1-rules.md's worked example, exact).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../../shared/settle.js';
import * as L from '../../shared/ledger.js';
import { pending } from './_pending.mjs';
const P = pending(S, 'A1');
const players = [{ seat: 0, name: 'Ana', bought: 493, final: 739 }, { seat: 1, name: 'Ben', bought: 493, final: 247 }, { seat: 2, name: 'Cy', bought: 493, final: 493 }];
const names = { 0: 'Ana', 1: 'Ben', 2: 'Cy' };
const lines = ps => ps.map(p => S.formatLine(p, names));

test('formatting', () => {
  assert.equal(S.formatLine({ from: 0, to: 1, cents: 1240 }, names), 'ANA PAYS BEN $12.40');
  assert.equal(S.formatResult(1247), '+$12.47'); assert.equal(S.formatResult(-1247), '−$12.47'); assert.equal(S.formatResult(0), '$0.00');
});
test('worked example: results', P, () => {
  assert.deepEqual(S.results(players).map(r => r.cents), [1247, -1247, 0]);
});
test('worked example: fewest payments', P, () => {
  assert.deepEqual(lines(S.fewestPayments(S.results(players))), ['BEN PAYS ANA $12.47']);
});
test('worked example: player to player (Ben\'s 246 K went to Ana)', P, () => {
  let l = L.createLedger();
  for (const p of players) l = L.buyIn(l, p.seat, 493, 'buyIn');
  l = L.move(l, { kind: 'towers', seat: 1 }, { kind: 'pot', pot: 0 }, 246, { hand: 1, kind: 'bet' });
  l = L.move(l, { kind: 'pot', pot: 0 }, { kind: 'towers', seat: 0 }, 246, { hand: 1, kind: 'win' });
  assert.deepEqual(lines(S.playerToPlayer(l, players)), ['BEN PAYS ANA $12.47']);
});
test('worked example: through the host', P, () => {
  assert.deepEqual(lines(S.throughHost(players, 0)), ['ANA PAYS BEN $12.53', 'ANA PAYS CY $25.00']);
});
test('results always total exactly zero cents', P, () => {
  const ps = [{ seat: 0, name: 'a', bought: 493, final: 1 }, { seat: 1, name: 'b', bought: 493, final: 700 }, { seat: 2, name: 'c', bought: 493, final: 778 }];
  assert.equal(S.results(ps).reduce((a, r) => a + r.cents, 0), 0);
  assert.ok(S.fewestPayments(S.results(ps)).length <= 2);
});
