// Lane F: shared/protocol.js shapes and limits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { C2S, S2C, validate, parse, encode, emptySnapshot, GAME_EVENTS, ERR, VERSION } from '../../shared/protocol.js';
import { LIMITS, SEATS } from '../../shared/config.js';

test('every message type has a validator in its direction', () => {
  assert.ok(C2S.length >= 14 && S2C.length === 7);
  assert.ok(GAME_EVENTS.includes('showdown') && GAME_EVENTS.includes('settle'));
});
test('encode builds valid messages and refuses bad ones', () => {
  const hello = JSON.parse(encode('hello', { name: 'Ana' }));
  assert.equal(hello.v, VERSION);
  assert.throws(() => encode('hello', { name: 'A' }));
  assert.throws(() => encode('hello', { name: 'Ana', extra: 1 }));
  assert.throws(() => encode('cursor', { x: 0, y: 0, pose: 'hover', mode: 'gauntlet' }), /direction/);
  assert.ok(encode('cursor', { x: 0, y: 0, pose: 'hover', mode: 'gauntlet' }, 'c2s'));
  assert.throws(() => encode('nope', {}));
});
test('parse rejects non-JSON and oversized client frames', () => {
  assert.equal(parse('{', 'c2s').code, ERR.BAD_JSON);
  const big = JSON.stringify({ v: 1, t: 'hello', name: 'x'.repeat(LIMITS.messageBytes) });
  assert.equal(parse(big, 'c2s').code, ERR.TOO_BIG);
});
test('empty snapshots validate for every seat count', () => {
  for (let n = SEATS.min; n <= SEATS.max; n++) {
    const r = validate({ v: VERSION, t: 'snap', snap: emptySnapshot(n, 'ABCD12') }, 's2c');
    assert.ok(r.ok, r.error);
  }
});
test('an action needs a known kind; stats need values ≥ 0', () => {
  assert.equal(validate({ v: 1, t: 'action', kind: 'steal', coins: { G: 0, S: 0, K: 0 } }, 'c2s').ok, false);
  assert.equal(validate({ v: 1, t: 'stats', adapter: 'valheim', stats: [{ id: 'v.r.a', group: 'r', label: 'A', unit: 'u', value: -1 }] }, 'c2s').ok, false);
});
