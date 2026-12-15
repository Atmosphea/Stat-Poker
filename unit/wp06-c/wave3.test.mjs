// WP-06 (fix wave 3) lane C: the refused raise, the tour and the late joiner holding the ante clock, the buttons'
// viewer-facing labels, the coin edge lines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../../shared/flow.js';
import { ROUND2, ROUND3 } from '../../shared/config.js';
import { validate } from '../../shared/protocol.js';
import { tableAtWaiting } from '../a2/sim.mjs';
import { mainState, labelTurn, INLAY } from '../../client/table/buttons.js';
import { statusLine, holdLine } from '../../client/ui/status-line.js';
import { coinGeometry, LINE } from '../../client/table/coins-mesh.js';

// ── item 1 ───────────────────────────────────────────────────────────────────────────────
test('item 1: under the minimum raise the main button reads what it needs, is dimmed and does not pulse', () => {
  const st = mainState({ mode: 'turn', toCall: 0, minRaise: 29, thrown: 22, stack: 900 });
  assert.equal(st.legal, false);
  assert.equal(st.pulse, false);
  assert.equal(st.label, 'Raise needs 29\nthrow 7 more');
  assert.match(st.line, /smallest raise is 29 Knuts: throw 7 more/);
  const ok = mainState({ mode: 'turn', toCall: 0, minRaise: 29, thrown: 29, stack: 900 });
  assert.equal(ok.legal, true); assert.equal(ok.pulse, true); assert.equal(ok.label, 'Raise\n29 Knuts');
});

test('item 1: facing a bet: short of the call, exactly the call, short of the raise, everything = All in', () => {
  assert.deepEqual(pick(mainState({ mode: 'turn', toCall: 40, minRaise: 29, thrown: 10, stack: 500 })), { legal: false, label: 'Call needs 40\nthrow 30 more' });
  assert.deepEqual(pick(mainState({ mode: 'turn', toCall: 40, minRaise: 29, thrown: 40, stack: 500 })), { legal: true, label: 'Call\n40 Knuts' });
  assert.deepEqual(pick(mainState({ mode: 'turn', toCall: 40, minRaise: 29, thrown: 50, stack: 500 })), { legal: false, label: 'Raise needs 69\nthrow 19 more' });
  assert.deepEqual(pick(mainState({ mode: 'turn', toCall: 40, minRaise: 29, thrown: 500, stack: 500 })), { legal: true, label: 'All in\n500 Knuts' });
  // a raise you cannot fully make is an all in, never a dead button
  assert.equal(mainState({ mode: 'turn', toCall: 40, minRaise: 29, thrown: 60, stack: 60 }).kind, 'allIn');
});

test('item 1: calling without the funds offers All in', () => {
  const st = mainState({ mode: 'turn', toCall: 120, minRaise: 29, thrown: 0, stack: 80 });
  assert.equal(st.kind, 'allIn'); assert.equal(st.legal, true);
  assert.equal(st.label, 'All in\n80 Knuts');
  assert.match(st.line, /press All in/);
});

test('item 1: the ribbon says the same as the button, and a refusal leads the ribbon', () => {
  const snap = { phase: 'bet', state: 'hand', turn: 1, toCall: 0, minRaise: 29, seats: [{ name: 'A' }, { name: 'B' }], anteKnuts: 29 };
  const me = { anted: true, picked: true, inHand: true, towers: { G: 1, S: 10, K: 0 } };
  assert.match(statusLine({ snap, me, seat: 1, host: false, staged: 22, view: 'none' }), /smallest raise is 29 Knuts: throw 7 more/);
  assert.match(statusLine({ snap, me, seat: 1, host: false, staged: 29, view: 'none' }), /Press Raise/);
  assert.equal(statusLine({ snap, me, seat: 1, host: false, staged: 0, view: 'none', refused: 'It is not your turn.' }), 'It is not your turn.');
});

// ── item 2 ───────────────────────────────────────────────────────────────────────────────
test('item 2: a first-timer reads every tour step at human speed (7 × 3 s, and 7 × 10 s) and still plays hand 1', () => {
  for (const perStep of [3_000, 10_000]) {
    const t = tableAtWaiting(3);
    t.send(2, { t: 'tour', on: true });
    t.send(0, { t: 'ante' }); t.send(1, { t: 'ante' });
    for (let i = 0; i < 7; i++) { t.tick(perStep); assert.equal(t.state.state, 'anteUp', `still the ante step after tour step ${i + 1}`); }
    t.send(2, { t: 'tour', on: false });
    assert.ok(t.state.countdown.endsAt - t.now >= ROUND3.resumeMinMs, 'time left to press Ante up');
    t.tick(2_000);
    t.send(2, { t: 'ante' });
    assert.equal(t.state.state, 'countdown');
    t.toBet();
    assert.deepEqual(t.state.hand.dealtIn, [0, 1, 2], 'the first-timer is in hand 1');
  }
});

test('item 2: the held clock is in the snapshot (and validates); the ribbon says who the table waits for', () => {
  const t = tableAtWaiting(3);
  t.send(2, { t: 'tour', on: true });
  const snap = F.publicSnapshot(t.state, t.now);
  assert.equal(snap.countdown.hold, 'tour');
  assert.ok(validate({ v: 1, t: 'snap', snap }, 's2c').ok, JSON.stringify(validate({ v: 1, t: 'snap', snap }, 's2c')));
  const line = holdLine({ ...snap, countdown: { ...snap.countdown, endsAt: Date.now() + 80_000 } }, 0);
  assert.match(line, /waits while .* reads the tour/);
  assert.ok(ROUND2.tourCapMs === 90_000);
});

// ── item 3 ───────────────────────────────────────────────────────────────────────────────
test('item 3: a late joiner on the join paper / picking holds the step (cap 45 s): it does not close the moment the seated have anted', () => {
  const t = tableAtWaiting(3);
  t.state = { ...t.state, seats: [...t.state.seats, null], n: 4 };
  t.toBet();
  for (let g = 0; g < 30 && t.state.state === 'hand'; g++) { t.fire('betOpen'); t.send(t.state.hand.turn, { t: 'action', kind: 'check', coins: { G: 0, S: 0, K: 0 } }); }
  const seat = t.join('Late');
  t.fire('tally');
  assert.equal(t.state.state, 'anteUp');
  for (let i = 0; i < 3; i++) t.send(i, { t: 'ante' });
  assert.equal(t.state.state, 'anteUp', 'the step waits for the joiner');
  assert.equal(t.state.countdown.hold, 'join');
  assert.deepEqual(t.state.countdown.who, [seat]);
  // the joiner joins and picks within the cap; their Ante up still counts for this hand
  t.tick(10_000);
  t.send(seat, { t: 'anteChoice', choice: 'ante', mat: 'velvet', background: 'wood', mode: 'reveal' });
  assert.equal(t.state.state, 'anteUp');
  const stats = Array.from({ length: 6 }, (_, i) => ({ id: `s${i}`, group: 'g', label: `S${i}`, value: i + 1, unit: '' }));
  t.send(seat, { t: 'stats', adapter: 'valheim', stats });
  t.tick(10_000);
  t.send(seat, { t: 'picks', ids: stats.slice(0, t.state.settings.picks).map(x => x.id) });
  assert.equal(t.state.state, 'anteUp', 'picked: the step still waits for their Ante up');
  assert.equal(t.state.countdown.hold, undefined, 'the clock runs again');
  assert.ok(t.state.countdown.endsAt - t.now >= ROUND3.resumeMinMs);
  t.send(seat, { t: 'ante' });
  assert.equal(t.state.state, 'countdown');
  t.toBet();
  assert.ok(t.state.hand.dealtIn.includes(seat), 'the late joiner plays the next hand');
});

test('item 3: a joiner who never joins holds one step only, for at most 45 s', () => {
  const t = tableAtWaiting(3);
  t.state = { ...t.state, seats: [...t.state.seats, null], n: 4 };
  t.join('Idle');
  for (let i = 0; i < 3; i++) t.send(i, { t: 'ante' });
  assert.equal(t.state.state, 'anteUp');
  t.tick(ROUND3.joinHoldMs + 50);
  assert.equal(t.state.state, 'countdown', 'the cap ends the hold');
  t.toBet();
  for (let g = 0; g < 30 && t.state.state === 'hand'; g++) { t.fire('betOpen'); t.send(t.state.hand.turn, { t: 'action', kind: 'check', coins: { G: 0, S: 0, K: 0 } }); }
  t.fire('tally');
  assert.equal(t.state.state, 'anteUp');
  for (let i = 0; i < 3; i++) t.send(i, { t: 'ante' });
  assert.equal(t.state.state, 'countdown', 'the next step is not held again');
});

// ── items 4, 7 ───────────────────────────────────────────────────────────────────────────
test('items 4, 7: labels and counters turn to face the viewer: upright for you, and for the opposite seat too', () => {
  const up = (/** @type {number} */ t) => ({ x: -Math.sin(t), y: Math.cos(t) });
  const you = -Math.PI / 2; // your seat is at the bottom of your own view
  const mine = up(labelTurn({ x: 0, y: -46 }, you));
  assert.ok(mine.y > 0.99, 'your own label reads upright (up points away from you)');
  const far = up(labelTurn({ x: 0, y: 46 }, you));
  assert.ok(far.y > 0.99, `the opposite seat's label also points away from you: ${JSON.stringify(far)}`);
  // the colours: a refused amount is grey, every action its own enamel
  assert.notEqual(INLAY.dim[0], INLAY.raise[0]);
  assert.notEqual(INLAY.fold[0], INLAY.check[0]);
});

// ── item 5 ───────────────────────────────────────────────────────────────────────────────
test('item 5: every coin carries its axis position for the edge lines (no new draw, one float attribute)', () => {
  for (const k of /** @type {const} */ (['G', 'S', 'K'])) {
    const g = coinGeometry(k), a = g.getAttribute('r3cAlong');
    assert.ok(a, `${k} has r3cAlong`);
    let lo = 0, hi = 0;
    for (let i = 0; i < a.count; i++) { lo = Math.min(lo, a.getX(i)); hi = Math.max(hi, a.getX(i)); }
    assert.ok(lo <= -0.99 && hi >= 0.99, `${k} spans the coin: ${lo}..${hi}`);
  }
  assert.ok(LINE.dark < 0.3 && LINE.width > 0.05 && LINE.width < 0.4);
});

function pick(/** @type {any} */ s) { return { legal: s.legal, label: s.label }; }

test('lane P request: the bank counters repaint (and upload the atlas) at most 15 times a second while rolling', async () => {
  const { ROLL_FRAME_MS } = await import('../../client/table/bank.js');
  assert.ok(ROLL_FRAME_MS >= 66);
});

test('fold: letting go after the full hold folds even when no frame ran in between (source check)', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../../client/coins/play.js', import.meta.url), 'utf8');
  assert.match(src, /function foldRelease\(\)[\s\S]{0,200}performance\.now\(\) - S\.foldAt >= foldHold[\s\S]{0,80}foldCommit\(\)/);
  assert.match(src, /pr\.kind === 'fold'\) foldRelease\(\)/);
});
