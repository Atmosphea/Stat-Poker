// Contract: shared/ports/index.js (lane A3; ports.md "The adapter contract").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Ports from '../../shared/ports/index.js';
import { pending } from './_pending.mjs';
const P = pending(Ports, 'A3');

test('checkResult accepts a good result and rejects the bad ones', () => {
  const good = { groups: [{ id: 'records', label: 'Records' }], stats: [{ id: 'mc.records.a', group: 'records', label: 'A', value: 1, unit: 'u' }, { id: 'mc.records.b', group: 'records', label: 'B', value: 0, unit: 'u' }] };
  assert.deepEqual(Ports.checkResult('mc', good), []);
  const bad = [
    { stats: [{ ...good.stats[0], value: -1 }] },
    { stats: [{ ...good.stats[0], id: 'mc.a' }] },
    { stats: [good.stats[0], good.stats[0]] },
    { stats: [good.stats[1], good.stats[0]] },
  ];
  for (const b of bad) assert.ok(Ports.checkResult('mc', { groups: good.groups, ...b }).length > 0, JSON.stringify(b));
});
test('checkAdapter and register reject bad adapters', () => {
  assert.ok(Ports.checkAdapter({}).length > 0);
  const a = { id: 'test-game', name: 'Test', status: 'experimental', accepts: ['.sav'], howToFind: { windows: 'w', mac: 'm', linux: 'l' }, sniff: () => 0, parse: async () => ({ groups: [], stats: [] }) };
  assert.deepEqual(Ports.checkAdapter(a), []);
  assert.throws(() => Ports.register({ ...a, id: 'BAD ID' }), TypeError);
});
test('every registered adapter sniffs and reads (A3: the Valheim adapter at least)', P, () => {
  const ids = Ports.list().map(a => a.id);
  assert.ok(ids.includes('valheim'));
  for (const a of Ports.list()) { assert.equal(typeof a.sniff, 'function'); assert.equal(typeof a.parse, 'function'); }
  assert.deepEqual(Ports.sniffAll(new Uint8Array(16), 'nothing.bin'), []);
});
