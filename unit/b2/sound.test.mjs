// Lane B2's four sounds render (no NaN, in their time range) and their mix entries name real buses and events.
import test from 'node:test';
import assert from 'node:assert/strict';
import b2 from '../../client/audio/recipes/b2.js';
import { Rng } from '../../client/kit/util/rng.js';
import events from '../../client/events/b2.js';

const ctx = { sampleRate: 22050, createBuffer: (ch, len, sr) => { const d = new Float32Array(len); return { duration: len / sr, length: len, getChannelData: () => d }; } };
for (const name of ['coin.select', 'coin.glide', 'coin.fling', 'lightning']) {
  test(`${name} renders`, () => {
    const buf = b2.recipes[name](new Rng(5), ctx, { ...b2.mix[name] }, {});
    const ms = buf.duration * 1000, [lo, hi] = b2.ranges[name];
    assert.ok(ms >= lo * 0.7 && ms <= hi * 1.3, `${name}: ${ms.toFixed(0)} ms outside ${lo}–${hi}`);
    const d = buf.getChannelData(0);
    let peak = 0; for (const v of d) { assert.ok(Number.isFinite(v)); peak = Math.max(peak, Math.abs(v)); }
    assert.ok(peak > 0.5, 'normalised to a real signal');
    assert.ok(events.includes(b2.mix[name].event), `${name}'s event is listed in events/b2.js`);
    assert.ok(['mech', 'coin', 'gauntlet', 'magic', 'paper', 'ui', 'ambience'].includes(b2.mix[name].bus));
  });
}
