// WP-01 Round 1, lane R1-S: join errors over real sockets, and the new host / end-screen messages.
import { SELF } from 'cloudflare:test';
import { it, expect } from 'vitest';
import { createLobby, Client, freshIp } from './helpers.js';

const hostOf = async () => {
  const L = await createLobby();
  const host = await Client.open(L.code, 'Hosta', { token: L.hostToken });
  await host.until(c => c.seat === 0, 3000, 'host welcome');
  return { L, host };
};

it('item 1: a table code that does not exist answers error no-table and closes 4404 (no endless Joining)', async () => {
  for (const code of ['ZZZZZZ', 'abc', 'O0O0O0']) {
    const res = await SELF.fetch(`https://x.test/ws/${code}`, { headers: { Upgrade: 'websocket', 'CF-Connecting-IP': freshIp() } });
    expect(res.status).toBe(101);
    const ws = res.webSocket; const frames = []; let closed = null;
    ws.addEventListener('message', e => frames.push(JSON.parse(e.data)));
    ws.addEventListener('close', e => { closed = e.code; });
    ws.accept();
    const end = Date.now() + 3000;
    while (closed === null && Date.now() < end) await new Promise(r => setTimeout(r, 10));
    expect(closed, code).toBe(4404);
    expect(frames.find(f => f.t === 'error')).toMatchObject({ code: 'no-table' });
  }
});

it('item 1: a full table answers error table-full', async () => {
  const { L, host } = await hostOf();
  host.send('setup', { game: 'valheim', buyIn: 'g2', ante: 's1', picks: 3, hue: 350, seats: 2 });
  await host.until(c => c.snap?.seats?.length === 2, 3000, 'two seats');
  const b = await Client.open(L.code, 'Bee'); await b.until(c => c.seat === 1, 3000, 'bee');
  const c3 = await Client.open(L.code, 'Cee');
  await c3.until(c => c.closed, 3000, 'refused');
  expect(c3.closed.code).toBe(4404);
  expect(c3.frames.find(f => f.t === 'error')?.code).toBe('table-full');
});

it('items 16, 21, 26: the snapshot carries the ante in Knuts; only the host sets it', async () => {
  const { L, host } = await hostOf();
  const b = await Client.open(L.code, 'Bee'); await b.until(c => c.seat === 1, 3000, 'bee');
  host.send('open');
  await b.until(c => c.snap?.state === 'anteUp', 3000, 'anteUp');
  expect(b.snap.anteKnuts).toBe(29);
  b.send('setAnte', { ante: 5 });
  await b.until(c => c.errs.some(e => e.code === 'not-host'), 3000, 'not-host');
  host.send('setAnte', { ante: 87 });
  await b.until(c => c.snap?.anteKnuts === 87, 3000, 'ante 87');
  host.send('gameSettings', { handTimerS: 15, mat: 'jute' });
  await b.until(c => c.snap?.handTimerS === 15, 3000, 'timer 15');
  expect(b.snap.lastPicks).toEqual([]);
  expect(b.snap.nextRound).toEqual({});
});
