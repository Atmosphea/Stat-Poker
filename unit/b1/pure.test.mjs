// Lane B1: the pure helpers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { leaders, previewLeaders, acceptFor, towerChunks, coinsAfter, secondsLeft, energyAt, beatGainDb, readyDiff, searchStats, codeFromPath, formatValue } from '../../client/ui/pure.js';

const tally = (mat = {}, background = {}, mode = {}) => ({ mat, background, mode });

test('leaders: most votes wins, a tie goes to the host if tied, else chart order', () => {
  assert.deepEqual(leaders(tally({ lox: 2, velvet: 1 }, { marble: 3 }, { reveal: 1 })), { mat: 'lox', background: 'marble', mode: 'reveal' });
  assert.equal(leaders(tally({ lox: 1, jute: 1 })).mat, 'lox'); // chart order: velvet, lox, jute, paper
  assert.equal(leaders(tally({ lox: 1, jute: 1 }), { mat: 'jute' }).mat, 'jute');
  assert.equal(leaders(tally({ lox: 1, jute: 1 }), { mat: 'paper' }).mat, 'lox'); // host's vote is not in the tie
  assert.deepEqual(leaders(tally()), { mat: 'velvet', background: 'marble', mode: 'seek' });
});

test('previewLeaders: your choice counts and breaks a tie', () => {
  const p = previewLeaders(tally({ lox: 1 }, { marble: 1 }), { mat: 'jute', background: 'wood', mode: 'reveal' });
  assert.equal(p.mat, 'jute'); assert.equal(p.background, 'wood'); assert.equal(p.mode, 'reveal');
  assert.equal(previewLeaders(tally({ lox: 2 }), { mat: 'jute', background: 'wood', mode: 'seek' }).mat, 'lox');
});

test('acceptFor: extensions, but all files for Stardew or when none can match', () => {
  assert.equal(acceptFor({ id: 'valheim', accepts: ['.fch'] }), '.fch');
  assert.equal(acceptFor({ id: 'terraria', accepts: ['.plr', '.bak'] }), '.plr,.bak');
  assert.equal(acceptFor({ id: 'stardew', accepts: ['.xml'] }), '');
  assert.equal(acceptFor({ id: 'x', accepts: ['sav', ''] }), '');
  assert.equal(acceptFor(null), '');
});

test('towerChunks: 20 to a tower, galleons first; coinsAfter adds them one by one', () => {
  const c = { G: 1, S: 15, K: 58 };
  const t = towerChunks(c);
  assert.deepEqual(t.map(x => x.kind + x.count), ['G1', 'S15', 'K20', 'K20', 'K18']);
  assert.deepEqual(coinsAfter(t, 0), { G: 0, S: 0, K: 0 });
  assert.deepEqual(coinsAfter(t, 3), { G: 1, S: 15, K: 20 });
  assert.deepEqual(coinsAfter(t, 99), c);
  assert.deepEqual(towerChunks({ G: 0, S: 0, K: 0 }), []);
});

test('countdown helpers', () => {
  assert.equal(secondsLeft(10_000, 0), 10); assert.equal(secondsLeft(10_000, 9_001), 1); assert.equal(secondsLeft(10_000, 10_000), 0); assert.equal(secondsLeft(10_000, 12_000), 0);
  assert.ok(energyAt(10_000, 10_000) < energyAt(5_000, 10_000)); assert.equal(energyAt(0, 10_000, 0.2, 1), 1);
  assert.ok(beatGainDb(1, 10) > beatGainDb(5, 10)); assert.ok(beatGainDb(5, 10) > beatGainDb(10, 10)); assert.equal(beatGainDb(1, 10, -9, 0), 0);
});

test('readyDiff: only seats whose ready flag differs from what is shown', () => {
  assert.deepEqual(readyDiff([false, true], [{ ready: true }, { ready: true }, null]), [{ seat: 0, on: true }]);
  assert.deepEqual(readyDiff([true], [{ ready: false }]), [{ seat: 0, on: false }]);
  assert.deepEqual(readyDiff([], []), []);
});

test('searchStats, codeFromPath, formatValue', () => {
  const s = [{ label: 'Boars killed', group: 'combat' }, { label: 'Trees chopped', group: 'harvest' }];
  assert.equal(searchStats(s, 'boar').length, 1); assert.equal(searchStats(s, 'KILLED combat').length, 1); assert.equal(searchStats(s, '').length, 2); assert.equal(searchStats(s, 'zzz').length, 0);
  assert.equal(codeFromPath('/t/abc123'), 'ABC123'); assert.equal(codeFromPath('/'), null); assert.equal(codeFromPath('/t/a'), null); assert.equal(codeFromPath('/t/ABC123/x'), null);
  assert.equal(formatValue(1234567, 'km'), '1,234,567 km'); assert.equal(formatValue(3.14159), '3.14');
});
