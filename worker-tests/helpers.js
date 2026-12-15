// Test helpers (lane A2): socket clients that play with the same bot brain as tools/bots.mjs.
import { SELF, env, runInDurableObject } from 'cloudflare:test';
import { newBot, decide, observe } from '../worker/botbrain.js';

export const sleep = ms => new Promise(r => setTimeout(r, ms));
let ipN = 0;
export const freshIp = () => `10.1.${Math.floor(++ipN / 250)}.${ipN % 250}`;

export async function createLobby(ip = freshIp()) {
  const r = await SELF.fetch('https://x.test/api/lobby', { method: 'POST', headers: { 'CF-Connecting-IP': ip } });
  return r.status === 200 ? { ...(await r.json()), ip, status: 200 } : { status: r.status, text: await r.text(), res: r };
}

export class Client {
  constructor(ws, name) {
    this.ws = ws; this.name = name; this.frames = []; this.events = []; this.errs = []; this.closed = null;
    this.snap = null; this.you = { adapter: null, stats: [], picks: [] }; this.seat = null; this.token = null; this.cursors = [];
    ws.addEventListener('message', e => this.onMessage(e.data));
    ws.addEventListener('close', e => { this.closed = { code: e.code, reason: e.reason }; });
  }
  static async open(code, name, { token, ip = freshIp(), hello = true } = {}) {
    const res = await SELF.fetch(`https://x.test/ws/${code}`, { headers: { Upgrade: 'websocket', 'CF-Connecting-IP': ip } });
    if (res.status !== 101) return { status: res.status, text: await res.text() };
    const ws = res.webSocket; ws.accept();
    const c = new Client(ws, name);
    if (hello) c.send('hello', { name, ...(token ? { token } : {}) });
    return c;
  }
  onMessage(text) {
    const m = JSON.parse(text); this.frames.push(m);
    if (m.t === 'welcome') { this.seat = m.seat; this.token = m.token; this.snap = m.snap; this.host = m.host; }
    else if (m.t === 'snap') this.snap = m.snap;
    else if (m.t === 'you') this.you = { adapter: m.adapter, stats: m.stats, picks: m.picks };
    else if (m.t === 'ev') { this.events.push(m); if (this.bot) observe(this.bot, { e: m.e, d: m.d }); }
    else if (m.t === 'err') this.errs.push(m);
    else if (m.t === 'cursor') this.cursors.push(...m.cursors);
  }
  send(t, body = {}) { this.ws.send(JSON.stringify({ v: 1, t, ...body })); }
  async until(pred, ms = 5000, what = 'condition') {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (pred(this)) return true; await sleep(10); }
    throw new Error(`timed out waiting for ${what} (state ${this.snap?.state}, seat ${this.seat}, errs ${JSON.stringify(this.errs.slice(-2))})`);
  }
  makeBot(o) { this.bot = newBot({ seat: this.seat, ...o }); return this.bot; }
  think() {
    if (!this.bot || !this.snap) return;
    const m = decide({ snap: this.snap, you: this.you }, this.bot, Date.now());
    if (m) { const { t, ...rest } = m; this.send(t, rest); }
  }
}

export function lobbyStub(code) { return env.LOBBY.get(env.LOBBY.idFromName(code)); }
/** Make the countdown / tally / replay (and the between-hands ante step, and round 3's draw hold `betOpen`) timers due now, so a whole game runs in seconds. */
export async function expedite(code) {
  await runInDurableObject(lobbyStub(code), async inst => {
    const g = inst.game; if (!g) return;
    let hit = false;
    for (const n of Object.keys(g.timers)) if (['countdown', 'tally', 'replay', 'betOpen'].includes(n) || (n === 'anteUp' && g.between)) { g.timers[n] = Date.now() - 1; hit = true; }
    if (hit) await inst.alarm();
  });
}
