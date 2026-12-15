// WP-09 session 1 (round 5, Addendum 4): the rules behind items 117, 118, 126, 132 and the away flag (130).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROUND4 } from '../../shared/config.js';
import { validate } from '../../shared/protocol.js';
import { Table } from '../a2/sim.mjs';
import { real } from '../../worker/hand.js';
import { stackZ } from '../../client/coins/logic.js';
import { nameText } from '../../client/table/seat-names.js';

/** a table set up for `seats` with `people` seated, opened, everyone picked: at the first ante step */
function table(people, seats = 4) {
  const t = new Table({ engine: real, n: seats });
  for (let i = 0; i < people; i++) t.join(`P${i}`);
  t.send(0, { t: 'setup', game: 'valheim', buyIn: 'g2', ante: 's1', picks: 5, hue: 350, seats });
  t.send(0, { t: 'open' });
  for (let i = 0; i < people; i++) t.send(i, { t: 'anteUp', mat: 'velvet', background: 'wood', mode: 'reveal' });
  const stats = Array.from({ length: 30 }, (_, k) => ({ id: `s.${k}`, group: 'g', label: `Stat ${k}`, value: k * 3 + 1, unit: 'u' }));
  for (let i = 0; i < people; i++) { t.send(i, { t: 'stats', adapter: 'valheim', stats }); t.send(i, { t: 'picks', ids: [0, 1, 2, 3, 4].map(k => `s.${k + i * 5}`) }); }
  return t;
}

test('118: two people at a four-seat table: it opens laid for two; a late joiner grows it to three', () => {
  const t = table(2, 4);
  assert.equal(t.state.n, 2);
  assert.equal(t.state.seats.length, 2);
  t.join('Late');
  assert.equal(t.state.n, 3);
  assert.equal(t.state.seats[2].name, 'Late');
});

test('118: a full table keeps its seats', () => {
  const t = table(3, 3);
  assert.equal(t.state.n, 3);
});

test('117: both sparks into the chalice in the ante step (the client sends `ready`, then `ante`) start the hand 5 s later', () => {
  const t = table(2, 4);
  assert.equal(t.state.state, 'anteUp'); assert.equal(t.state.between, true);
  t.send(0, { t: 'ante' }); // the spark in: Ante up
  assert.equal(t.state.seats[0].anteIn, true);
  // the spark coming home in the step is no refusal and does not take you out
  const r = t.send(0, { t: 'unready' });
  assert.equal(r.reject, undefined);
  assert.equal(t.state.seats[0].anteIn, true);
  t.send(1, { t: 'ready' }); // the other spark through the door (the server's ready in the step = Ante up)
  assert.equal(t.state.state, 'countdown'); assert.equal(t.state.preDraw, true);
  assert.equal(t.state.countdown.ms, ROUND4.allInCountdownMs);
  assert.equal(t.send(1, { t: 'unready' }).reject, undefined);
  t.tick(ROUND4.allInCountdownMs + 5);
  assert.equal(t.state.state, 'hand');
  assert.deepEqual(t.state.hand.dealtIn, [0, 1]);
});

test('126: a stack is built bottom up in the order the coins came to rest (and K10 is later than K9)', () => {
  const list = [{ key: '0:K10', kind: 'K', x: 0, y: 0 }, { key: '0:K9', kind: 'K', x: 0, y: 0 }];
  const a = stackZ(list);
  assert.ok(a.get('0:K10') > a.get('0:K9'), 'the higher number rests on top');
  const b = stackZ([{ key: '0:K10', kind: 'K', x: 0, y: 0, seq: 2 }, { key: '0:K9', kind: 'K', x: 0, y: 0, seq: 5 }]);
  assert.ok(b.get('0:K9') > b.get('0:K10'), 'the coin that landed last is on top');
  const z = stackZ([{ key: '0:S1', kind: 'S', x: 0, y: 0, seq: 1 }, { key: '0:G2', kind: 'G', x: 0.2, y: 0, seq: 2 }, { key: '0:K3', kind: 'K', x: 0, y: 0.1, seq: 3 }]);
  assert.ok(z.get('0:G2') > z.get('0:S1') && z.get('0:K3') > z.get('0:G2'), 'mixed kinds dropped on a stack go on its top');
});

test('132: the name on the table', () => {
  assert.equal(nameText('  Ada '), 'Ada');
  assert.equal(nameText('A very long player name indeed'), 'A very long playe…');
  assert.equal(nameText(''), '');
});

test('130: a cursor may say its player is away', () => {
  assert.equal(validate({ v: 1, t: 'cursor', x: 1, y: 2, pose: 'hover', mode: 'gauntlet', away: true }, 'c2s').ok, true);
  assert.equal(validate({ v: 1, t: 'cursor', cursors: [{ seat: 1, x: 1, y: 2, pose: 'hover', mode: 'gauntlet', away: true }] }, 's2c').ok, true);
});
