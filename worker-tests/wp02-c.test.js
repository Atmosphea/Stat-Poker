// WP-02 lane C: the shared contract over real sockets.
import { it, expect } from 'vitest';
import { createLobby, Client, sleep } from './helpers.js';

const room = async () => {
  const L = await createLobby();
  const host = await Client.open(L.code, 'Hosta', { token: L.hostToken });
  await host.until(c => c.seat === 0, 3000, 'host welcome');
  const b = await Client.open(L.code, 'Bee'); await b.until(c => c.seat === 1, 3000, 'bee');
  return { L, host, b };
};

it('cursors carry the new fields to the other seat at 20+ Hz', async () => {
  const { host, b } = await room();
  const t0 = Date.now();
  for (let i = 0; i < 12; i++) { host.send('cursor', { x: i, y: 1, pose: 'point', mode: 'gauntlet', curl: 0.5, palm: true, phase: 'door', lift: 1, su: 0.3, sv: 0.4, zoom: 50 }); await sleep(40); }
  await sleep(100);
  const got = b.cursors.filter(c => c.seat === 0);
  const dt = (Date.now() - t0) / 1000;
  expect(got.length / dt).toBeGreaterThanOrEqual(15);
  expect(got.at(-1)).toMatchObject({ curl: 0.5, palm: true, phase: 'door', lift: 1, su: 0.3, sv: 0.4, zoom: 50 });
});

it('every seat gets a release 0–7 and a spot in the snapshot; doors is a list', async () => {
  const { host, b } = await room();
  for (const c of [host, b]) {
    for (const s of c.snap.seats.filter(Boolean)) { expect(s.release).toBeGreaterThanOrEqual(0); expect(s.release).toBeLessThanOrEqual(7); expect(typeof s.spot).toBe('number'); }
    expect(Array.isArray(c.snap.doors)).toBe(true);
  }
  expect(host.snap.seats[1].release).toBe(b.snap.seats[1].release);
});

it('potTouch is relayed to everyone as a transient ev (n 0), rate-limited to 15/s', async () => {
  const { host, b } = await room();
  for (let i = 0; i < 40; i++) host.send('potTouch', { x: 0.1, y: 0.2, k: 0.9 });
  await sleep(300);
  const got = b.events.filter(e => e.e === 'potTouch');
  expect(got.length).toBeGreaterThanOrEqual(1);
  expect(got.length).toBeLessThanOrEqual(6);
  expect(got[0].n).toBe(0);
  expect(got[0].d).toMatchObject({ seat: 0, x: 0.1, y: 0.2, k: 0.9 });
  expect(host.events.some(e => e.e === 'potTouch')).toBe(true);
});

it('lift drop is relayed as ev coinDrop; the lift itself rides the cursor', async () => {
  const { host, b } = await room();
  host.send('lift', { tower: 'S', n: 4, on: false, vx: 30, vy: -10, x: 5, y: -40 });
  await b.until(c => c.events.some(e => e.e === 'coinDrop'), 2000, 'coinDrop');
  expect(b.events.find(e => e.e === 'coinDrop').d).toMatchObject({ seat: 0, tower: 'S', n: 4, vx: 30, vy: -10 });
});

// ── pass 3 (items 82–83): an ante step between every hand; a 5th player joins a table of four mid-game ──
import { runInDurableObject } from 'cloudflare:test';
import { expedite, lobbyStub } from './helpers.js';
import * as F from '../shared/flow.js';
import { engine } from '../worker/hand.js';

it('4 players, a 5th joins at hand 2, antes up at the next ante step and plays hand 3: n grows, a door appears, money exact, settle includes them', async () => {
  const L = await createLobby();
  const clients = [await Client.open(L.code, 'Hosta', { token: L.hostToken })];
  await clients[0].until(c => c.seat === 0);
  for (const nme of ['Bena', 'Cyra', 'Dara']) { const c = await Client.open(L.code, nme); await c.until(x => x.seat !== null); clients.push(c); }
  clients.forEach(c => c.makeBot({ seed: 5, players: 4, seats: 4, readyMs: [10, 60] }));
  const loop = async until => { const t0 = Date.now(); while (!until() && Date.now() - t0 < 40000) { clients.forEach(c => c.think()); await expedite(L.code); await sleep(20); } expect(until()).toBe(true); };
  const steps = new Set();
  await loop(() => { for (const f of clients[0].frames) if (f.snap?.between) steps.add(f.snap.hand); return clients[0].snap.hand >= 2; });
  expect(steps.size).toBeGreaterThanOrEqual(1); // the ante step came between hands 1 and 2
  expect(clients[0].snap.n).toBe(4);
  const late = await Client.open(L.code, 'Late5'); await late.until(c => c.seat === 4, 3000, 'late joiner seated');
  late.makeBot({ seed: 9, players: 4, seats: 4, readyMs: [10, 60] });
  clients.push(late);
  await clients[0].until(c => c.snap.n === 5, 3000, 'table grew to 5');
  await loop(() => clients[0].snap.doors.includes(4) && clients[0].snap.state === 'hand');
  expect(clients[0].snap.n).toBe(5);
  expect(clients[0].snap.hand).toBeGreaterThanOrEqual(3);
  const chk = await runInDurableObject(lobbyStub(L.code), inst => ({ money: F.moneyCheck(inst.game, engine), bought: inst.game.ledger.bought, mine: inst.game.seats[4].bought, rebuys0: inst.game.seats[0].rebuys ?? 0 }));
  expect(chk.money.ok).toBe(true);
  // the same table buy-in as everyone (WP-09: seat 0 may have rebought along the way; compare one buy-in)
  expect(chk.mine).toBe(chk.bought[0] / (chk.rebuys0 + 1));
  // nobody's stats ride in anyone's snapshot
  for (const c of clients) for (const f of c.frames) if (f.snap) for (const p of f.snap.seats) if (p) { expect(p.stats).toBeUndefined(); expect(p.picks).toBeUndefined(); }
  await loop(() => clients[0].snap.state === 'end');
  await loop(() => !!clients[0].snap.settle);
  expect(clients[0].snap.settle.results.reduce((a, r) => a + r.cents, 0)).toBe(0);
  expect(clients[0].snap.settle.results.length).toBe(5);
}, 90000);
