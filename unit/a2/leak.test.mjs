// 1,000 random states: nothing sent to a seat ever holds another seat's stats or picks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../../shared/flow.js';
import { Table } from './sim.mjs';
import { newBot, decide, observe, rngFrom } from '../../worker/botbrain.js';

/** Unique ids and values per seat, so any appearance elsewhere is a leak. */
const secretStats = seat => Array.from({ length: 30 }, (_, i) => ({ id: `u${seat}.${String(i).padStart(2, '0')}`, group: 'g', label: `L ${seat}-${i}`, value: 10_000_000 + seat * 100_000 + i * 13 + 1, unit: 'x' }));

test('viewFor never leaks another seat\'s stats or picks (1,000 random states)', () => {
  const rng = rngFrom(99);
  let states = 0, shown = 0;
  for (let game = 0; states < 1000 && game < 60; game++) {
    const n = 2 + Math.floor(rng() * 7);
    const t = new Table({ seed: game + 1, n });
    const bots = [];
    for (let i = 0; i < n; i++) { const s = t.join(`P${i}x`); const b = newBot({ seat: s, seed: game + 1, players: n, seats: n, readyMs: [200, 900], flaky: rng() < 0.3 }); b.values = secretStats(s); bots.push(b); }
    const publicIds = new Set(), publicValues = new Set();
    const wire = []; // everything any seat was ever sent that is public: events
    let seen = 0;
    for (let step = 0; step < 3000 && states < 1000; step++) {
      const absorb = () => {
        for (const e of t.events.slice(seen)) {
          for (const b of bots) observe(b, e);
          if (e.e === 'draw' || e.e === 'void') publicIds.add(e.d.stat.id);
          if (e.e === 'reveal') publicValues.add(String(e.d.value));
          wire.push(JSON.stringify(e));
        }
        seen = t.events.length;
      };
      absorb();
      const r = rng();
      if (r < 0.7) { const b = bots[Math.floor(rng() * n)]; const m = decide(F.viewFor(t.state, b.seat, t.now), b, t.now); if (m) { const o = t.send(b.seat, m); if (o.reject) b.acted = -1; } }
      else if (r < 0.8) t.apply({ type: 'leave', seat: Math.floor(rng() * n) });
      else if (r < 0.85) { const sd = Math.floor(rng() * n); if (t.state.seats[sd]) t.apply({ type: 'join', seat: null, name: t.state.seats[sd].name, tokenHash: t.state.seats[sd].tokenHash }); }
      else if (r < 0.9) { const sd = Math.floor(rng() * n); t.send(sd, { t: 'slider', bar: rng() < 0.5 ? 'sitOut' : 'cashOut', on: rng() < 0.5 }); }
      else if (r < 0.93) t.send(Math.floor(rng() * n), { t: 'action', kind: ['check', 'call', 'fold', 'allIn'][Math.floor(rng() * 4)], coins: { G: 0, S: 0, K: 0 } });
      else t.advanceTo(t.now + Math.floor(rng() * 70_000));
      t.tick(Math.floor(rng() * 800));
      if (t.state.state === 'end') break;
      absorb();
      if (step % 3) continue;
      states++;
      for (let seat = 0; seat < n; seat++) {
        if (!t.state.seats[seat]) continue;
        const text = JSON.stringify(F.viewFor(t.state, seat, t.now)) + wire.join('');
        shown++;
        for (let other = 0; other < n; other++) {
          if (other === seat) continue;
          for (const s of secretStats(other)) {
            if (publicIds.has(s.id)) continue;
            assert.ok(!text.includes(`"${s.id}"`), `seat ${seat} was shown ${s.id} (seat ${other}'s)`);
          }
          for (const s of secretStats(other)) if (!publicValues.has(String(s.value))) assert.ok(!text.includes(String(s.value)), `seat ${seat} was shown value ${s.value} of seat ${other}`);
        }
      }
    }
  }
  assert.ok(states >= 1000, `states ${states}`);
  assert.ok(shown > 3000);
});

test('a folded player\'s value never leaves the server; no reveal when one player is left', () => {
  const t = new Table({ seed: 5, n: 3 });
  const bots = [0, 1, 2].map(i => { const s = t.join(`Q${i}x`); const b = newBot({ seat: s, seed: 5, players: 3, seats: 3, readyMs: [0, 1] }); b.values = secretStats(s); return b; });
  let seen = 0, hands = 0, uncontested = 0;
  for (let k = 0; k < 40000; k++) {
    for (const e of t.events.slice(seen)) { for (const b of bots) observe(b, e); }
    seen = t.events.length;
    for (const b of bots) { const m = decide(F.viewFor(t.state, b.seat, t.now), b, t.now); if (m) { const o = t.send(b.seat, m); if (o.reject) b.acted = -1; } }
    t.tick(100);
    if (t.state.state === 'end') break;
  }
  const byHand = [];
  let cur = null;
  for (const e of t.events) {
    if (e.e === 'handStart') { cur = { show: null, reveals: [], folded: [], payout: null }; byHand.push(cur); }
    if (!cur) continue;
    if (e.e === 'action' && e.d.kind === 'fold') cur.folded.push(e.d.seat);
    if (e.e === 'showdown') cur.show = e.d;
    if (e.e === 'reveal') cur.reveals.push(e.d.seat);
    if (e.e === 'payout') cur.payout = e.d;
  }
  assert.ok(byHand.length > 5);
  for (const h of byHand) {
    if (!h.show) { assert.equal(h.reveals.length, 0, 'no reveal without a showdown'); if (h.payout) uncontested++; continue; }
    assert.ok(h.show.seats.length > 1);
    for (const f of h.folded) assert.ok(!h.show.seats.includes(f) && !h.reveals.includes(f), 'folded seat revealed');
    assert.deepEqual([...h.reveals].sort(), [...h.show.seats].sort());
  }
});
