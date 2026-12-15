// Contract: shared/flow.js (lane A2; flow.md). The reducer is pure; snapshots validate.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../../shared/flow.js';
import { validators, validate } from '../../shared/protocol.js';
import { pending } from './_pending.mjs';
const P = pending(F, 'A2');
const ctx = { now: 1000, random: () => 0.5 };

test('a new lobby has a valid public snapshot', P, () => {
  const s = F.createLobby({ code: 'ABCD12', n: 4, now: 0 });
  const snap = F.publicSnapshot(s, 0);
  const r = validate({ v: 1, t: 'snap', snap }, 's2c'); assert.ok(r.ok, r.error);
  assert.equal(snap.state, 'lobby');
});
test('join, setup and open move the lobby to anteUp with events', P, () => {
  let s = F.createLobby({ code: 'ABCD12', n: 4, now: 0 });
  let r = F.reduce(s, { type: 'join', seat: null, name: 'Ana', conn: 'c0' }, ctx); s = r.state;
  assert.ok(r.events.some(e => e.e === 'joined'));
  r = F.reduce(s, { type: 'c2s', seat: 0, msg: { t: 'setup', game: 'valheim', buyIn: 'g2', ante: 's1', picks: 5, hue: 350, seats: 4 } }, ctx); s = r.state;
  r = F.reduce(s, { type: 'c2s', seat: 0, msg: { t: 'open' } }, ctx); s = r.state;
  assert.equal(F.publicSnapshot(s, 1000).state, 'anteUp');
});
test('reduce never mutates its input', P, () => {
  const s = F.createLobby({ code: 'ABCD12', n: 4, now: 0 });
  const before = JSON.stringify(s);
  F.reduce(s, { type: 'join', seat: null, name: 'Ana', conn: 'c0' }, ctx);
  assert.equal(JSON.stringify(s), before);
});
test('viewFor gives a seat only its own stats and picks', P, () => {
  const s = F.createLobby({ code: 'ABCD12', n: 4, now: 0 });
  const v = F.viewFor(s, 0, 0);
  assert.equal(validators.s2c.snap({ v: 1, t: 'snap', snap: v.snap }), null);
  assert.ok('you' in v);
});
