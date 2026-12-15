// 500 corrupt inputs per adapter: random bytes, truncations, bit flips. Each must end in a PortError (flips may still be
// a valid file: then the result must pass checkResult) within 2 s; never another error, never a hang.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Ports, { PortError } from '../../shared/ports/index.js';
import { rng } from '../../shared/ports/common.js';
import { FIXTURES } from './fixtures.mjs';

const N = 500, LIMIT_MS = 2000;
for (const a of Ports.list()) {
  test(`${a.id}: ${N} corrupt inputs fail cleanly in under 2 s each`, { timeout: 120000 }, async () => {
    const f = await FIXTURES[a.id]();
    const r = rng(0xa3 + a.id.length);
    let slowest = 0, parsed = 0, failed = 0;
    for (let i = 0; i < N; i++) {
      const kind = i % 5; // 0,1: random bytes · 2,3: truncation · 4: bit flips
      let bytes, mustFail = true;
      if (kind < 2) bytes = Uint8Array.from({ length: Math.floor(r() * (kind ? 4096 : 64)) }, () => Math.floor(r() * 256));
      else if (kind < 4) bytes = f.bytes.subarray(0, Math.floor(r() * (f.bytes.length - 1)));
      else { bytes = Uint8Array.from(f.bytes); for (let k = 0, n = 1 + Math.floor(r() * 8); k < n; k++) bytes[Math.floor(r() * bytes.length)] ^= 1 << Math.floor(r() * 8); mustFail = false; }
      const t0 = performance.now();
      try {
        Ports.sniffAll(bytes, f.fileName);
        const res = await a.parse(bytes, f.fileName);
        parsed++;
        assert.equal(mustFail, false, `${a.id} accepted corrupt input #${i} (kind ${kind}, ${bytes.length} bytes)`);
        assert.deepEqual(Ports.checkResult(a.id, res), [], `#${i}`);
      } catch (e) {
        if (e instanceof assert.AssertionError) throw e;
        assert.ok(e instanceof PortError, `${a.id} #${i} (kind ${kind}): ${e?.name}: ${e?.message}`);
        assert.ok(e.message.length > 5);
        failed++;
      }
      slowest = Math.max(slowest, performance.now() - t0);
    }
    assert.ok(slowest < LIMIT_MS, `slowest ${slowest.toFixed(0)} ms`);
    assert.ok(failed >= N * 0.8, `${failed} failed, ${parsed} parsed`);
  });
}
