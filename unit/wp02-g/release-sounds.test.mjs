// Lane G wave 2b task 2: the eight release sounds render, match their animation's length and are
// each distinct (a coarse spectral and envelope fingerprint differs between every pair).
import test from 'node:test';
import assert from 'node:assert/strict';
import g from '../../client/audio/recipes/r2g.js';
import { RELEASES } from '../../shared/config.js';
import G2 from '../../client/config/r2g.js';
import { Rng } from '../../client/kit/util/rng.js';

const SR = 44100;
const ctx = { sampleRate: SR, createBuffer: (_c, n, sr) => { const d = new Float32Array(n); return { length: n, sampleRate: sr, duration: n / sr, getChannelData: () => d }; } };
const render = name => g.recipes[name](new Rng(11), ctx).getChannelData(0);

/** zero-crossing rate and energy, per 50 ms window: brightness and shape over time */
function print(d) {
  const w = Math.round(SR * 0.05), out = [];
  for (let s = 0; s + w <= d.length; s += w) {
    let e = 0, z = 0;
    for (let i = s; i < s + w; i++) { e += d[i] * d[i]; if (i > s && (d[i] > 0) !== (d[i - 1] > 0)) z++; }
    out.push([Math.sqrt(e / w), z / w]);
  }
  return out;
}
const dist = (a, b) => { let s = 0; const n = Math.max(a.length, b.length); for (let i = 0; i < n; i++) { const p = a[i] ?? [0, 0], q = b[i] ?? [0, 0]; s += Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]); } return s / n; };

test('one recipe per release, each named release.<anim>', () => {
  assert.deepEqual(Object.keys(g.recipes).sort(), RELEASES.map(r => `release.${r}`).sort());
  for (const k of Object.keys(g.recipes)) { assert.equal(g.mix[k].event, null); assert.ok(g.mix[k].bus); }
});

for (const r of RELEASES) {
  test(`release.${r} renders finite, loud enough, about its animation's length`, () => {
    const d = render(`release.${r}`);
    let peak = 0; for (const v of d) { assert.ok(Number.isFinite(v)); peak = Math.max(peak, Math.abs(v)); }
    assert.ok(peak > 0.3 && peak <= 1.0001, `peak ${peak}`);
    const ms = d.length / SR * 1000, anim = G2.release.anims.find(a => a.name === r).ms;
    assert.ok(Math.abs(ms - anim) <= 60, `${r}: ${ms.toFixed(0)} ms vs animation ${anim} ms`);
  });
}

test('every pair of release sounds is distinct', () => {
  const P = Object.fromEntries(RELEASES.map(r => [r, print(render(`release.${r}`))]));
  let min = Infinity, pair = '';
  for (let i = 0; i < RELEASES.length; i++) for (let j = i + 1; j < RELEASES.length; j++) {
    const d = dist(P[RELEASES[i]], P[RELEASES[j]]);
    if (d < min) { min = d; pair = `${RELEASES[i]}/${RELEASES[j]}`; }
  }
  assert.ok(min > 0.03, `closest pair ${pair}: ${min.toFixed(3)}`);
});
