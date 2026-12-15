// Lane B3: pot.spin, pour and tally.scratch render finite, non-silent takes of the expected length.
import test from 'node:test';
import assert from 'node:assert/strict';
import b1 from '../../client/audio/recipes/b3.js';
import { Rng } from '../../client/kit/util/rng.js';

const SR = 44100;
const ctx = { sampleRate: SR, createBuffer: (_c, n, sr) => { const d = new Float32Array(n); return { length: n, sampleRate: sr, duration: n / sr, getChannelData: () => d }; } };
const rngLike = seed => { const r = new Rng(seed); return Object.assign(r, { jitter: (c, s) => c * (1 + (r.next() * 2 - 1) * s), range: (a, b) => a + r.next() * (b - a), sign: () => (r.next() < 0.5 ? -1 : 1) }); };

for (const name of Object.keys(b1.recipes)) {
  test(`${name} renders`, () => {
    const buf = b1.recipes[name](rngLike(7), ctx, b1.mix[name], {});
    const d = buf.getChannelData(0);
    let peak = 0; for (const v of d) { assert.ok(Number.isFinite(v)); peak = Math.max(peak, Math.abs(v)); }
    assert.ok(peak > 0.3 && peak <= 1.0001, `peak ${peak}`);
    const ms = buf.duration * 1000, [lo, hi] = b1.ranges[name];
    assert.ok(ms >= lo - 60 && ms <= hi + 120, `${name} ${ms.toFixed(0)} ms not in ${lo}–${hi}`);
    assert.ok(b1.mix[name].bus);
  });
}
