// WP-03 lane C: the pure and server-side parts (turn timer, snapshot field, one wording for "no choice").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../../shared/flow.js';
import { ROUND3 } from '../../shared/config.js';
import { validators } from '../../shared/protocol.js';
import { defaultLine } from '../../client/ui/pure.js';
import UI from '../../client/config/ui.js';
import { fitCard } from '../../client/ui/cardlogic.js';
import { tableAtWaiting } from '../a2/sim.mjs';

test('round 3 item 92 (replaces WP-03 I-5): no turn timer: turnEndsAt is null, a connected player on turn is never auto-acted', () => {
  const t = tableAtWaiting(3);
  t.toBet();
  const turn = t.state.hand.turn;
  const snap = F.publicSnapshot(t.state, t.now);
  assert.equal(snap.turn, turn);
  assert.equal(snap.turnEndsAt, null, 'no deadline is shown');
  assert.equal(validators.s2c.snap({ snap }), null, 'the snapshot with turnEndsAt null is valid');
  assert.ok(!Object.keys(t.state.timers).some(k => k.startsWith('auto:')), 'no auto timer for a connected seat');
  t.advanceTo(t.now + 30 * 60_000);
  assert.equal(t.state.hand.turn, turn, 'still the same turn half an hour later');
  assert.ok(!t.events.some(e => e.e === 'action'), 'the server never played it');
  assert.equal(F.publicSnapshot(t.state, t.now).turnEndsAt, null);
});

test('round 3 item 92: money stays whole when gone seats are folded on their turns', () => {
  const t = tableAtWaiting(3);
  t.toBet();
  const hand = t.state.handNo;
  const first = t.state.hand.turn;
  t.apply({ type: 'leave', seat: first });
  t.advanceTo(t.now + ROUND3.goneFoldMs + 10);
  assert.ok(t.events.some(e => e.e === 'action' && e.d.seat === first && e.d.kind === 'fold'), 'folded after 45 s gone');
  if (t.state.hand) { const next = t.state.hand.turn; t.apply({ type: 'leave', seat: next }); t.advanceTo(t.now + ROUND3.goneFoldMs + 10); }
  assert.notEqual(t.state.state === 'hand' && t.state.handNo === hand, true, 'the hand ended with one player left');
  assert.deepEqual(F.moneyCheck(t.state).errors, []);
});

test('I-17: one wording for "you did not choose"', () => {
  assert.match(defaultLine({ wasIn: true, n: 7 }), /stay in/);
  assert.match(defaultLine({ wasIn: false, n: 7 }), /sit this hand out/);
  assert.match(defaultLine({ wasIn: false, n: null }), /when the countdown ends/);
  assert.match(defaultLine({ wasIn: true, n: 1 }), /1 second,/);
});

test('item 80: the card opens in the bottom 10 %, always at the left', () => {
  assert.equal(UI.card.hoverShare, 0.10);
  const f = fitCard({ w: 1440, h: 900 }, null, { maxW: 640, hShare: 0.4, minHShare: 0.22, pad: 10 });
  assert.equal(f.cx, 12 + f.w / 2, 'bottom-left with no coins to avoid');
});

test('pass 2: the host\'s Game settings mat/background are in the snapshot as `forced` (lane P request 1)', () => {
  const t = tableAtWaiting(3);
  assert.equal(F.publicSnapshot(t.state, t.now).forced, null);
  t.send(t.state.host, { t: 'gameSettings', mat: 'jute', background: 'marble' });
  const snap = F.publicSnapshot(t.state, t.now);
  assert.deepEqual(snap.forced, { mat: 'jute', background: 'marble' });
  assert.equal(validators.s2c.snap({ snap }), null);
});
