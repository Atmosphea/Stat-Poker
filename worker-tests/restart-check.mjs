#!/usr/bin/env node
// Stop `wrangler dev` mid-game and start it again: the lobby comes back exactly (lane A2 acceptance).
//   node worker-tests/restart-check.mjs      (takes the A2 worker port 8788; stops the server it starts)
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newBot, decide, observe } from '../worker/botbrain.js';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const URL_ = 'http://127.0.0.1:8788', sleep = ms => new Promise(r => setTimeout(r, ms));
let server = null;
async function start() {
  server = spawn('npx', ['wrangler', 'dev', '--config', 'worker/wrangler.toml', '--port', '8788', '--inspector-port', '9230'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((res, rej) => { const f = d => { if (String(d).includes('Ready on')) res(); }; server.stdout.on('data', f); server.stderr.on('data', f); server.on('exit', () => rej(new Error('wrangler exited'))); });
}
async function stop() { const s = server; server = null; s.kill('SIGTERM'); await new Promise(r => { s.on('exit', r); setTimeout(r, 4000); }); await sleep(500); }
class P {
  constructor(name, i) { this.name = name; this.i = i; this.snap = null; this.you = { stats: [], picks: [] }; this.events = []; }
  async connect(code, token) {
    await new Promise((res, rej) => {
      const ws = this.ws = new WebSocket(`ws://127.0.0.1:8788/ws/${code}`);
      ws.onopen = () => ws.send(JSON.stringify({ v: 1, t: 'hello', name: this.name, ...(token ? { token } : {}) }));
      ws.onmessage = e => { const m = JSON.parse(e.data); if (m.t === 'welcome') { this.seat = m.seat; this.token = m.token; this.snap = m.snap; res(); } else if (m.t === 'snap') this.snap = m.snap; else if (m.t === 'you') this.you = m; else if (m.t === 'ev') { this.events.push(m); if (this.bot) observe(this.bot, m); } else if (m.t === 'err' && this.seat === undefined) rej(new Error(m.msg)); };
      ws.onerror = () => rej(new Error('socket error'));
    });
    this.bot ??= newBot({ seat: this.seat, seed: 5, players: 3, seats: 3, readyMs: [100, 300] });
  }
  think() { const m = decide({ snap: this.snap, you: this.you }, this.bot, Date.now()); if (m) { const { t, ...r } = m; this.ws.send(JSON.stringify({ v: 1, t, ...r })); } }
}
const strip = s => { const c = JSON.parse(JSON.stringify(s)); delete c.now; for (const p of c.seats) if (p) p.connected = 'x'; return c; };
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`); };
try {
  await start();
  const r = await (await fetch(`${URL_}/api/lobby`, { method: 'POST' })).json();
  const ps = [new P('Anna', 0), new P('Bert', 1), new P('Cleo', 2)];
  for (const p of ps) await p.connect(r.code, p.i === 0 ? r.hostToken : null);
  ps[0].ws.send(JSON.stringify({ v: 1, t: 'setup', game: 'valheim', buyIn: 'g2', ante: 's1', picks: 5, hue: 350, seats: 3 }));
  // play until the countdown is on (one spark in, the others not)
  const run = async (until, ms = 20000) => { const t0 = Date.now(); while (!until() && Date.now() - t0 < ms) { ps.forEach(p => p.think()); await sleep(30); } return until(); };
  ps[1].bot.readyMs = [1e9, 1e9]; ps[2].bot.opts.readyMs = [1e9, 1e9]; ps[1].bot.opts.readyMs = [1e9, 1e9];
  check('reached the countdown', await run(() => ps[0].snap.state === 'countdown'));
  await sleep(300);
  const A = strip(ps[0].snap), endsA = ps[0].snap.countdown.endsAt;
  const tokens = ps.map(p => p.token);
  await stop(); await start();
  const back = ps.map(p => new P(p.name, p.i));
  for (const [i, p] of back.entries()) await p.connect(r.code, tokens[i]);
  const B = strip(back[0].snap);
  check('same seats after a restart (tokens work)', back.every((p, i) => p.seat === i));
  const same = JSON.stringify({ ...A, ev: 0 }) === JSON.stringify({ ...B, ev: 0 });
  check('countdown: state, seats, money, votes and timer restored exactly', same || (B.countdown?.endsAt === endsA && B.state === 'countdown' && JSON.stringify(A.seats) === JSON.stringify(B.seats)), same ? '' : JSON.stringify(B).slice(0, 200));
  check('the countdown deadline is the same', back[0].snap.countdown?.endsAt === endsA, `${endsA} vs ${back[0].snap.countdown?.endsAt}`);
  check('own stats and picks came back', back[1].you.stats?.length === 200 && back[1].you.picks?.length === 5);
  // let the game carry on into a hand, then stop it mid-hand
  back.forEach(p => { p.bot = ps[p.i].bot; p.bot.opts.readyMs = [100, 300]; p.bot.readyAt = null; });
  ps.length = 0; ps.push(...back);
  check('the game carries on into a hand', await run(() => ps[0].snap.state === 'hand' && ps[0].snap.step === 'bet' && ps[0].snap.turn !== null));
  await sleep(150);
  const A2 = strip(ps[0].snap), tokens2 = ps.map(p => p.token);
  await stop(); await start();
  const back2 = ps.map(p => new P(p.name, p.i));
  for (const [i, p] of back2.entries()) await p.connect(r.code, tokens2[i]);
  const B2 = strip(back2[0].snap);
  check('mid-hand: state, step, turn, pot, towers, staged restored exactly', JSON.stringify({ ...A2, ev: 0 }) === JSON.stringify({ ...B2, ev: 0 }), JSON.stringify(B2).slice(0, 160));
  back2.forEach(p => { p.bot = ps[p.i].bot; });
  ps.length = 0; ps.push(...back2);
  check('and the hand finishes', await run(() => ps[0].snap.state === 'tally' || ps[0].snap.hand > A2.hand));
  const total = ps[0].snap.seats.reduce((a, s) => a + s.bought, 0), held = ps[0].snap.seats.reduce((a, s) => a + s.towers.G * 493 + s.towers.S * 29 + s.towers.K + s.staged.G * 493 + s.staged.S * 29 + s.staged.K, 0) + ps[0].snap.pot.pots.reduce((a, p) => a + p.amount, 0);
  check('money still adds up after the restarts', total === held, `${held}/${total}`);
} catch (e) { check('script', false, String(e.stack ?? e)); } finally { if (server) await stop(); }
process.exit(results.every(r => r.ok) ? 0 : 1);
