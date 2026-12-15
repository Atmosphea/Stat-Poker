// Lane Z: "New game, same table" (requests/b3.md 2): host-only `newGame` at the end.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../../shared/flow.js';
import { GAUNTLET_PIECES } from '../../shared/config.js';
import { validate } from '../../shared/protocol.js';
import { playGame, tableAtWaiting } from '../a2/sim.mjs';

test('newGame validates, and is refused before the end and from a guest', () => {
  assert.equal(validate({ v: 1, t: 'newGame' }, 'c2s').ok, true);
  assert.equal(validate({ v: 1, t: 'newGame', x: 1 }, 'c2s').ok, false);
  const t = tableAtWaiting(3);
  assert.equal(t.send(0, { t: 'newGame' }).reject?.code, 'wrong-state');
});

test('after a whole game the host starts a new one: same seats, names and colours, fresh money and pile', () => {
  const { t } = playGame({ n: 4, seed: 5 });
  assert.equal(t.state.state, 'end');
  t.send(1, { t: 'colours', pieces: Object.fromEntries(GAUNTLET_PIECES.map((k, i) => [k, { h: i * 20, b: 1.2 }])) });
  assert.ok(t.state.seats[1].colours);
  const before = t.state.seats.map(p => p && { name: p.name, tokenHash: p.tokenHash, colours: p.colours });
  const host = t.state.host;
  const guest = [0, 1, 2, 3].find(i => i !== host);
  assert.equal(t.send(guest, { t: 'newGame' }).reject?.code, 'not-host');
  const out = t.send(host, { t: 'newGame' });
  assert.equal(out.reject, undefined);
  assert.deepEqual(out.events.map(e => e.e), ['newGame', 'opened', 'votesLocked']);
  const s = t.state;
  // WP-08 item 106: after the settle-up the new round starts with picking (votes and loaded saves kept)
  assert.equal(s.state, 'sheet'); assert.equal(s.handNo, 0); assert.equal(s.settle, null); assert.ok(s.locked);
  assert.equal(s.host, host);
  s.seats.forEach((p, i) => {
    assert.deepEqual(p && { name: p.name, tokenHash: p.tokenHash, colours: p.colours }, before[i]);
    if (p) { assert.equal(p.anted, true); assert.equal(p.picked, false); assert.equal(p.bought, 0); assert.deepEqual(p.towers, { G: 0, S: 0, K: 0 }); assert.ok(p.stats.length > 0); }
  });
  assert.ok(F.moneyCheck(s, t.engine).ok);
  assert.ok(!('replay' in s.timers));
  // and the new round can be played: everyone picks again, then the ante step
  for (let i = 0; i < 4; i++) assert.equal(t.send(i, { t: 'picks', ids: t.state.seats[i].stats.slice(0, t.state.settings.picks).map(x => x.id) }).reject, undefined);
  assert.equal(t.state.state, 'anteUp'); assert.equal(t.state.between, true);
});
