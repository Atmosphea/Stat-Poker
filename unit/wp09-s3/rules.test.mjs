// WP-09 session 3 rules: the card keeps the drawn stat whatever the filters (136); the boot screen's stages (116).
import test from 'node:test';
import assert from 'node:assert/strict';
import { arrange } from '../../client/ui/cardlogic.js';
import { BOOT } from '../../client/ui/boot.js';

test('136: the drawn stat stays on the card even when "Hide zeros" would hide it (your own number, 0)', () => {
  const stats = [{ id: 'a', label: 'A', value: 0, group: 'building' }, { id: 'b', label: 'B', value: 5, group: 'building' }];
  const ids = g => g.flatMap(x => x.stats.map(s => s.id));
  assert.deepEqual(ids(arrange(stats, { hideZeros: true })), ['b']);
  assert.ok(ids(arrange(stats, { hideZeros: true, keep: 'a' })).includes('a'));
});

test('116: the boot screen moves forward through the real stages, in order, and is capped', () => {
  assert.ok(BOOT.filesTo <= BOOT.texFrom && BOOT.texFrom < BOOT.texTo && BOOT.texTo < BOOT.readyAt && BOOT.readyAt < 1);
  assert.ok(BOOT.capMs >= 10_000 && BOOT.capMs <= 30_000);
});
