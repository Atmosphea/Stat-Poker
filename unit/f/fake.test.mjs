// Lane F: the fake feed plays a 4-seat game through every state with valid frames, the money
// invariant after every frame, and nothing hidden leaking.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildScript, startFake, FAKE_STATS } from '../../client/net/fake.js';
import { createStore } from '../../client/net/store.js';
import { validate, GAME_EVENTS } from '../../shared/protocol.js';
import { STATES, HAND_STEPS, KNUTS } from '../../shared/config.js';

const value = c => c.G * KNUTS.G + c.S * KNUTS.S + c.K * KNUTS.K;
const steps = buildScript({ start: 1_000_000 });
const frames = steps.flatMap(s => s.frames).map(t => JSON.parse(t));

test('every frame validates as a server → client message', () => {
  for (const f of frames) { const r = validate(f, 's2c'); assert.ok(r.ok, `${f.t}: ${r.error}`); }
  assert.ok(frames.length > 100);
});

test('it passes through every state and every hand step, in flow.md order', () => {
  const states = [], stepsSeen = new Set();
  for (const f of frames) {
    const s = f.snap; if (!s) continue;
    if (states[states.length - 1] !== s.state) states.push(s.state);
    if (s.step) stepsSeen.add(s.step);
  }
  for (const st of STATES) assert.ok(states.includes(st), `state ${st} missing`);
  for (const st of HAND_STEPS) assert.ok(stepsSeen.has(st), `step ${st} missing`);
  assert.deepEqual(states.slice(0, 4), ['lobby', 'anteUp', 'sheet', 'waiting']);
  assert.equal(states[states.length - 1], 'end');
  // waiting ⇄ countdown, including everyone pulling out
  assert.ok(states.join(' ').includes('waiting countdown waiting countdown hand'));
});

test('events are numbered 1, 2, 3 … and cover the cinematics', () => {
  const evs = frames.filter(f => f.t === 'ev');
  evs.forEach((e, i) => assert.equal(e.n, i + 1));
  const kinds = new Set(evs.map(e => e.e));
  for (const k of ['joined', 'setup', 'opened', 'antedUp', 'picked', 'ready', 'unready', 'countdown', 'countdownCancel', 'votesLocked', 'handStart', 'ante', 'draw', 'turn', 'action', 'change', 'showdown', 'reveal', 'payout', 'tally', 'button', 'cashOutVote', 'end', 'settle'])
    assert.ok(kinds.has(k), `event ${k} missing`);
  for (const k of kinds) assert.ok(GAME_EVENTS.includes(k));
  const actions = new Set(evs.filter(e => e.e === 'action').map(e => e.d.kind));
  for (const a of ['check', 'call', 'raise', 'allIn', 'fold']) assert.ok(actions.has(a), `action ${a} missing`);
});

test('money invariant after every snapshot: towers + staged + pots = every buy-in, to the Knut', () => {
  for (const f of frames) {
    const s = f.snap; if (!s) continue;
    let held = s.pot.total, bought = 0;
    for (const p of s.seats) { if (!p) continue; held += value(p.towers) + value(p.staged); bought += p.bought; for (const k of ['G', 'S', 'K']) { assert.ok(p.towers[k] >= 0 && p.staged[k] >= 0, `negative coins seat ${p.seat}`); } }
    assert.equal(held, bought, `ev ${s.ev}`);
  }
});

test('hidden stays hidden: only your own stats, other values only at a contested showdown, folded never', () => {
  const others = frames.filter(f => f.t === 'you');
  for (const y of others) for (const s of y.stats) assert.ok(FAKE_STATS.some(f => f.id === s.id));
  // values in snapshots come only through `revealed`
  const reveals = frames.filter(f => f.t === 'ev' && f.e === 'reveal').map(f => f.d.seat);
  assert.deepEqual([...new Set(reveals)].sort(), [0, 1, 2]); // Dee folded in hand 1; hand 2 was uncontested
  for (const f of frames) if (f.snap) for (const p of f.snap.seats) if (p) assert.ok(!('stats' in p) && !('picks' in p));
});

test('startFake drives a store to the end, logging every event in order', async () => {
  const store = createStore();
  const run = startFake(store, { speed: 1, schedule: (ms, fn) => queueMicrotask(fn), log: false });
  const n = await run.done;
  assert.equal(n, frames.filter(f => f.t === 'ev').length);
  assert.equal(store.snap.state, 'end');
  assert.equal(store.seat, 0);
  assert.equal(store.rejected.length, 0);
  assert.ok(store.snap.settle.results.reduce((a, r) => a + r.cents, 0) === 0);
  assert.ok(store.cursors.size === 3);
});
