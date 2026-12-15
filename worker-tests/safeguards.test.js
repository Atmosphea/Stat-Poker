// Lane Z (z-ship.md item 2): the public-site safeguards end to end, over real sockets.
// Names, seat limit, idle close and /about here; message limits, the Gate and /privacy are in lobby.test.js.
import { SELF, runInDurableObject } from 'cloudflare:test';
import { it, expect } from 'vitest';
import { createLobby, Client, sleep, freshIp, lobbyStub } from './helpers.js';

const hostOf = async () => {
  const L = await createLobby();
  const host = await Client.open(L.code, 'Hosta', { token: L.hostToken });
  await host.until(c => c.seat === 0, 3000, 'host welcome');
  return { L, host };
};

it('names: 2–20 letters, numbers and spaces; links and markup are refused', async () => {
  const { L } = await hostOf();
  for (const bad of ['x', 'A'.repeat(21), 'http://evil.test', 'www.evil.com', 'a<b>c', 'bob@mail']) {
    const c = await Client.open(L.code, bad);
    await c.until(x => x.errs.length || x.closed, 3000, `err for ${bad}`);
    expect(c.seat, bad).toBe(null);
  }
  const ok = await Client.open(L.code, 'Ann 2');
  await ok.until(c => c.seat !== null, 3000, 'ok name');
});

it('at most 8 seats: the ninth player is refused', async () => {
  const { L, host } = await hostOf();
  host.send('setup', { game: 'valheim', buyIn: 'g2', ante: 's1', picks: 3, hue: 350, seats: 8 });
  await host.until(c => c.snap?.seats?.length === 8, 3000, 'eight seats');
  for (let i = 1; i < 8; i++) { const c = await Client.open(L.code, `Player ${i}`); await c.until(x => x.seat !== null, 3000, `seat ${i}`); }
  const ninth = await Client.open(L.code, 'Player Nine');
  await ninth.until(c => c.errs.length || c.closed, 3000, 'ninth refused');
  expect(ninth.seat).toBe(null);
  expect(ninth.errs[0]?.code).toBe('lobby-full');
  expect(ninth.frames.find(f => f.t === 'error')?.code).toBe('table-full'); // WP-01 item 1
});

it('a table with nobody in it closes after 2 hours', async () => {
  const { L, host } = await hostOf();
  host.ws.close(); await sleep(150);
  const due = await runInDurableObject(lobbyStub(L.code), inst => inst.game.timers.idle);
  expect(due - Date.now()).toBeGreaterThan(119 * 60_000);
  expect(due - Date.now()).toBeLessThanOrEqual(120 * 60_000 + 1000);
  await runInDurableObject(lobbyStub(L.code), async inst => { inst.game.timers.idle = Date.now() - 1; await inst.alarm(); });
  const c = await Client.open(L.code, 'Late', { ip: freshIp() }); // WP-01 item 1: closed tables say so
  await c.until(x => x.closed, 3000, 'close');
  expect(c.closed.code).toBe(4404);
  expect(['table-ended', 'no-table']).toContain(c.frames.find(f => f.t === 'error')?.code);
});

it('/about says unofficial, that every game belongs to its owner, and where the coin names come from', async () => {
  const t = await (await SELF.fetch('https://x.test/about')).text();
  expect(t).toContain('Unofficial');
  expect(t).toContain('Every game belongs to its owner');
  expect(t).toContain('Harry Potter');
  const p = await (await SELF.fetch('https://x.test/privacy')).text();
  expect(p).toMatch(/7 days/);
});
