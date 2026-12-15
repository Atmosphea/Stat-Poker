// Lane R1-U: the card's pure logic (WP-01 items 1, 3–13, 20).
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupOf, arrange, togglePick, pickForMe, removedPicks, prefill, joinMessage, whoIsIn, anteWords } from '../../client/ui/cardlogic.js';
import UI from '../../client/config/ui.js';

const S = (id, label, value, unit = '') => ({ id, group: 'g', label, value, unit });

test('item 8: Level, Hours and Meters by unit; Eaten, Built, Crafted by words; the rest are plain numbers', () => {
  assert.equal(groupOf({ unit: 'level', label: 'Swords' }), 'Level');
  assert.equal(groupOf({ unit: 'hours', label: 'Played' }), 'Hours');
  assert.equal(groupOf({ unit: 'km', label: 'Distance walked' }), 'Meters');
  assert.equal(groupOf({ unit: 'm', label: 'Height' }), 'Meters');
  assert.equal(groupOf({ unit: 'items', label: 'Items eaten' }), 'Eaten');
  assert.equal(groupOf({ unit: 'pieces', label: 'Pieces built' }), 'Built');
  assert.equal(groupOf({ unit: 'items', label: 'Items crafted' }), 'Crafted');
  assert.equal(groupOf({ unit: 'kills', label: 'Boars killed' }), 'Numbers');
});

test('items 6–8: hide zeros, highest first, groups in order, empty groups dropped', () => {
  const stats = [S('a', 'Boars', 3, 'kills'), S('b', 'Deaths', 0, 'deaths'), S('c', 'Trees', 90, 'trees'), S('d', 'Swords', 54, 'level'), S('e', 'Pieces built', 7, 'pieces')];
  const all = arrange(stats, { highFirst: true });
  assert.deepEqual(all.map(g => g.name), ['Level', 'Built', 'Numbers']);
  assert.deepEqual(all[2].stats.map(s => s.id), ['c', 'a', 'b']);
  const nz = arrange(stats, { highFirst: true, hideZeros: true });
  assert.deepEqual(nz[2].stats.map(s => s.id), ['c', 'a']);
  assert.deepEqual(UI.groupOrder, ['Level', 'Hours', 'Meters', 'Eaten', 'Built', 'Crafted', 'Numbers']);
});

test('item 7, 10: Picked before finds stats you picked in the past', () => {
  const stats = [S('a', 'A', 1), S('b', 'B', 2), S('c', 'C', 3)];
  const g = arrange(stats, { pickedBefore: true, before: new Set(['b']) });
  assert.deepEqual(g.flatMap(x => x.stats.map(s => s.id)), ['b']);
  assert.deepEqual([...removedPicks(new Set(['a', 'b']), ['a'])], ['b']);
});

test('item 9: click adds, double-click removes, the limit stops an add', () => {
  let r = togglePick([], 'a', 2, 'add'); assert.deepEqual(r.picks, ['a']);
  r = togglePick(r.picks, 'a', 2, 'add'); assert.equal(r.changed, false);
  r = togglePick(r.picks, 'b', 2, 'add'); assert.deepEqual(r.picks, ['a', 'b']);
  r = togglePick(r.picks, 'c', 2, 'add'); assert.equal(r.full, true); assert.deepEqual(r.picks, ['a', 'b']);
  r = togglePick(r.picks, 'a', 2, 'remove'); assert.deepEqual(r.picks, ['b']);
  assert.equal(togglePick(['b'], 'z', 2, 'remove').changed, false);
});

test('item 13: Pick for me gives n distinct non-zero stats', () => {
  const stats = Array.from({ length: 30 }, (_, i) => S('s' + i, 'S' + i, i % 3 ? i : 0));
  let k = 7; const rnd = () => (k = (k * 16807) % 2147483647) / 2147483647;
  const ids = pickForMe(stats, 5, rnd);
  assert.equal(new Set(ids).size, 5);
  for (const id of ids) assert.ok(stats.find(s => s.id === id).value > 0);
  assert.equal(pickForMe(stats.slice(0, 3), 5, rnd).length, 3);
});

test('item 12: last picks are kept only when every one is still on your sheet and the count fits', () => {
  const stats = [S('a', 'A', 1), S('b', 'B', 2), S('c', 'C', 3)];
  assert.deepEqual(prefill(['a', 'b'], stats, 2), ['a', 'b']);
  assert.deepEqual(prefill(['a', 'zz'], stats, 2), []);
  assert.deepEqual(prefill([], stats, 2), []);
});

test('item 1: join failures have plain words', () => {
  assert.equal(joinMessage('no-table'), "That table doesn't exist.");
  assert.equal(joinMessage('table-full'), 'That table is full.');
  assert.equal(joinMessage('table-ended'), 'That table has ended.');
  assert.equal(joinMessage('nope', 'Server said no'), 'Server said no');
  assert.ok(joinMessage('nope'));
});

test('item 20: the host sees who is in', () => {
  const w = whoIsIn({ 1: true, 2: false }, { 0: 'Ana', 1: 'Ben', 2: 'Cy' }, 0);
  assert.deepEqual(w, [{ seat: 1, name: 'Ben', on: true }, { seat: 2, name: 'Cy', on: false }]);
});

test('item 21: ante in words', () => {
  assert.equal(anteWords(29), '1 Sickle');
  assert.equal(anteWords(493), '1 Galleon');
  assert.equal(anteWords(5), '5 Knuts');
  assert.equal(anteWords(1), '1 Knut');
});

test('item 3/4 + 80 (WP-03): the hover zone is the bottom 10 % of the screen; the peek strip is inside it', () => {
  assert.equal(UI.card.hoverShare, 0.10);
  assert.ok(UI.card.peekShare <= UI.card.hoverShare);
});
