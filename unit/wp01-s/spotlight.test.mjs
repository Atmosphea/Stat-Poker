// WP-01 item 27 (lane R1-S): the Spotlight is brighter with more money. Since WP-05 item 104 the light itself is lane P's
// client/fx/spotlight.js (two almond pools from behind you, tested in unit/wp05-p/show-spot.test.mjs); the old
// client/table/spotlight.js was deleted (requests/wp05-p.md), so only the money rule is kept here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moneyShare, levelFor } from '../../client/fx/spotlight.js';

const seats = [{ towers: { G: 2, S: 0, K: 0 }, staged: { G: 0, S: 0, K: 0 } }, { towers: { G: 1, S: 0, K: 0 }, staged: { G: 0, S: 0, K: 0 } }, null];

test('money share: your money over the richest seat; more money, a brighter light', () => {
  assert.equal(moneyShare(seats, 0), 1);
  assert.equal(moneyShare(seats, 1), 0.5);
  assert.equal(moneyShare([], 0), 1);
  assert.ok(levelFor(1) > levelFor(0.5) && levelFor(0.5) > levelFor(0));
});
