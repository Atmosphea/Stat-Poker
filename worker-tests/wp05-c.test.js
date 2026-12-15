// WP-05 lane C pass 2: a person who presses Ante up is always dealt in (requests/wp05-g.md 2, requests/wp05-p.md).
// The people here are plain scripted clients doing what the page does: join, load a save (fixture), pick, then press the
// Ante up mat button (c2s `ante`) at every ante step, and Check/Call on their turn. Bots use the bot brain.
// The ante step's own timer is never expedited: a hand only starts early because everyone who can ante is in.
import { it, expect } from 'vitest';
import { runInDurableObject } from 'cloudflare:test';
import { createLobby, Client, sleep, lobbyStub } from './helpers.js';
import { syntheticStats, rngFrom } from '../worker/botbrain.js';
import * as F from '../shared/flow.js';
import { engine } from '../worker/hand.js';

/** what a person at the page does, one step per call */
function person(c, i) {
  const s = c.snap; if (!s || c.seat === null) return;
  const me = s.seats[c.seat]; if (!me) return;
  c.mem ??= { stats: false, picks: false, anteAt: -1, actAt: -1 };
  if (s.state === 'lobby' && c.host && !c.mem.setup) { c.mem.setup = true; c.send('setup', { game: 'valheim', buyIn: 'g2', ante: 's1', picks: 3, hue: 350, seats: c.seats }); return; }
  if (s.state === 'lobby' && c.host && s.n === c.seats && s.seats.filter(Boolean).length === c.expect && !c.mem.open) { c.mem.open = true; c.send('open'); return; }
  if (!me.anted && s.state === 'anteUp' && c.mem.joinAt !== s.hand) { c.mem.joinAt = s.hand; c.send('anteUp', { mat: 'velvet', background: 'wood', mode: 'reveal' }); return; }
  if (c.pickInHand && me.anted && !c.mem.stats && s.state !== 'hand') return; // loads slowly: the save lands mid-hand
  if (me.anted && !c.mem.stats && (s.state === 'sheet' || s.state === 'anteUp' || s.state === 'hand' || s.state === 'countdown')) { c.mem.stats = true; c.send('stats', { adapter: 'valheim', stats: syntheticStats(rngFrom(77 + i)) }); return; }
  if (c.you.stats.length && !me.picked && !c.mem.picks) { c.mem.picks = true; c.send('picks', { ids: c.you.stats.slice(0, s.picks).map(x => x.id) }); return; }
  // the Ante up mat button: once per step
  if (s.state === 'anteUp' && s.between && me.picked && !me.anteIn && c.mem.anteAt !== s.hand) { c.mem.anteAt = s.hand; c.send('ante'); return; }
  if (s.state === 'hand' && s.phase === 'bet' && s.turn === c.seat) {
    const key = `${s.hand}:${c.events.length}`;
    if (c.mem.actAt !== key) { c.mem.actAt = key; c.send('act', { kind: (s.toCall ?? 0) > 0 ? 'call' : 'check' }); }
  }
}

/** a table of `humans` people (the first hosts) and `bots` brain bots; plays until `hands` hands have been dealt */
async function table({ humans, bots, hands = 3, late = false, pickInHand = false }) {
  const L = await createLobby();
  const seats = humans + bots + (late ? 1 : 0);
  const people = [], botsC = [];
  const host = await Client.open(L.code, 'Person 1', { token: L.hostToken }); await host.until(c => c.seat === 0, 3000, 'host');
  host.seats = seats; host.expect = humans + bots; people.push(host);
  for (let i = 1; i < humans; i++) { const c = await Client.open(L.code, `Person ${i + 1}`); await c.until(x => x.seat !== null, 3000, 'person'); people.push(c); }
  for (let i = 0; i < bots; i++) { const c = await Client.open(L.code, `Bot ${i + 1}`); await c.until(x => x.seat !== null, 3000, 'bot'); c.makeBot({ seed: 11 + i, players: humans + bots, seats, readyMs: [10, 60] }); botsC.push(c); }
  // fast-forward only the waits that are not the ante step (the draw hold, the tally, the replay, the pre-draw count)
  const speed = async () => runInDurableObject(lobbyStub(L.code), async inst => {
    const g = inst.game; if (!g) return; let hit = false;
    for (const n of Object.keys(g.timers)) if (['countdown', 'tally', 'replay', 'betOpen', 'sheet'].includes(n)) { g.timers[n] = Date.now() - 1; hit = true; }
    if (hit) await inst.alarm();
  });
  const dealt = new Map(); // hand → doors
  const all = () => [...people, ...botsC];
  let lateC = null;
  const t0 = Date.now();
  while (Date.now() - t0 < 60_000) {
    people.forEach(person); botsC.forEach(c => c.think());
    await sleep(25);
    await speed();
    const s = host.snap;
    if (s?.state === 'hand' && s.hand && !dealt.has(s.hand)) dealt.set(s.hand, [...s.doors]);
    if (late && !lateC && s?.hand >= 1 && s.state === 'hand') { lateC = await Client.open(L.code, 'Late'); lateC.pickInHand = pickInHand; await lateC.until(c => c.seat !== null, 3000, 'late seat'); people.push(lateC); }
    if (dealt.size >= hands && (!late || [...dealt.values()].some(d => d.includes(lateC?.seat ?? -1)))) break;
    if (s?.state === 'end') break;
  }
  const chk = await runInDurableObject(lobbyStub(L.code), inst => F.moneyCheck(inst.game, engine));
  return { people, botsC, dealt, lateC, money: chk, state: host.snap.state, all };
}

const expectPeopleIn = (r, n) => {
  expect(r.dealt.size).toBeGreaterThanOrEqual(n);
  for (const [hand, doors] of r.dealt) for (const p of r.people) if (p !== r.lateC) expect(doors, `hand ${hand}: ${p.name} (seat ${p.seat}) pressed Ante up`).toContain(p.seat);
  expect(r.money.ok).toBe(true);
};

it('2 people + 0 bots: both press Ante up, both are dealt in, three hands in a row', async () => {
  const r = await table({ humans: 2, bots: 0 });
  expectPeopleIn(r, 3);
}, 70_000);

it('2 people + 1 bot: the step ends when all three are in; both people dealt in every hand', async () => {
  const r = await table({ humans: 2, bots: 1 });
  expectPeopleIn(r, 3);
}, 70_000);

it('1 person + 3 bots: the person is dealt in every hand (inHand true at the draw)', async () => {
  const r = await table({ humans: 1, bots: 3 });
  expectPeopleIn(r, 3);
}, 70_000);

it('a late joiner: joins during a hand, joins at the next ante step, picks, presses Ante up, is dealt into the next hand', async () => {
  const r = await table({ humans: 2, bots: 1, hands: 2, late: true });
  const withLate = [...r.dealt].filter(([, d]) => d.includes(r.lateC.seat));
  expect(withLate.length).toBeGreaterThanOrEqual(1);
  expectPeopleIn(r, 2);
}, 70_000);

it('the old harness way still works: `ready` in the ante step is Ante up', async () => {
  const L = await createLobby();
  const a = await Client.open(L.code, 'Anna', { token: L.hostToken }); await a.until(c => c.seat === 0);
  const b = await Client.open(L.code, 'Bert'); await b.until(c => c.seat === 1);
  a.send('setup', { game: 'valheim', buyIn: 'g2', ante: 's1', picks: 3, hue: 350, seats: 2 });
  await a.until(c => c.snap.n === 2);
  a.send('open'); await a.until(c => c.snap.state === 'anteUp');
  for (const c of [a, b]) c.send('anteUp', { mat: 'velvet', background: 'wood', mode: 'reveal' });
  await a.until(c => c.snap.state === 'sheet', 3000, 'sheet');
  for (const [i, c] of [a, b].entries()) { c.send('stats', { adapter: 'valheim', stats: syntheticStats(rngFrom(5 + i)) }); await c.until(x => x.you.stats.length > 0); c.send('picks', { ids: c.you.stats.slice(0, 3).map(x => x.id) }); }
  await a.until(c => c.snap.state === 'anteUp' && c.snap.between, 3000, 'the ante step');
  for (const c of [a, b]) c.send('ready');
  await a.until(c => c.snap.state === 'countdown' || c.snap.state === 'hand', 3000, 'the step ends at once');
  expect(a.snap.doors.sort()).toEqual([0, 1]);
}, 20_000);

it('a late joiner who loads slowly: joins at the ante step, picks during the hand, is dealt in at the step after (1+3, the browser spec)', async () => {
  const r = await table({ humans: 1, bots: 3, hands: 3, late: true, pickInHand: true });
  const me = r.lateC.snap.seats[r.lateC.seat];
  const withLate = [...r.dealt].filter(([, d]) => d.includes(r.lateC.seat));
  expect(withLate.length, `dealt ${JSON.stringify([...r.dealt])}; late ${JSON.stringify({ errs: r.lateC.errs.slice(-3), mem: r.lateC.mem, stats: r.lateC.you.stats.length, anted: me.anted, picked: me.picked, anteIn: me.anteIn, sittingOut: me.sittingOut, towers: me.towers, state: r.state })}`).toBeGreaterThan(0);
  expect(r.money.ok).toBe(true);
}, 90_000);
