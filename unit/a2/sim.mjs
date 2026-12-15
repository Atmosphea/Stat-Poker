// Lane A2 test harness: a whole table in memory. Flow + an engine + bots, on a simulated clock.
import * as F from '../../shared/flow.js';
import { validate } from '../../shared/protocol.js';
import { scripted, real } from '../../worker/hand.js';
const DEFAULT_ENGINE = process.env.A2_ENGINE === 'real' ? real : scripted;
import { newBot, decide, observe, rngFrom } from '../../worker/botbrain.js';

export class Table {
  constructor({ engine = DEFAULT_ENGINE, seed = 1, now = 1_700_000_000_000, code = 'ABCD12', n = 4 } = {}) {
    this.engine = engine; this.now = now; this.rng = rngFrom(seed);
    this.state = F.createLobby({ code, n, now });
    this.events = []; this.errors = []; this.visited = new Set(['lobby']); this.transitions = new Set();
    this.frames = []; // everything "sent", per seat: {seat, text}
    this.hands = 0;
  }
  ctx() { return { now: this.now, random: this.rng, engine: this.engine }; }
  /** One reduce, with every check a server does after it. */
  apply(input) {
    const before = this.state.state;
    const out = F.reduce(this.state, input, this.ctx());
    if (out.reject) { this.errors.push({ input, reject: out.reject }); return out; }
    const chk = F.moneyCheck(out.state, this.engine);
    if (!chk.ok) throw new Error(`money invariant: ${chk.errors.join('; ')} after ${JSON.stringify(input).slice(0, 200)}`);
    this.state = out.state;
    for (const e of out.events) {
      this.events.push(e);
      const v = validate({ v: 1, t: 'ev', n: e.n, e: e.e, d: e.d, at: this.now }, 's2c');
      if (!v.ok) throw new Error(`bad ev ${e.e}: ${v.error}`);
      if (e.e === 'handStart') this.hands++;
    }
    for (let i = 0; i < this.state.n; i++) if (this.state.seats[i]) {
      const view = F.viewFor(this.state, i, this.now);
      const v = validate({ v: 1, t: 'snap', snap: view.snap }, 's2c');
      if (!v.ok) throw new Error(`bad snapshot for seat ${i}: ${v.error}`);
    }
    if (this.state.state !== before) { this.visited.add(this.state.state); this.transitions.add(`${before}>${this.state.state}`); }
    return out;
  }
  join(name, token) { const o = this.apply({ type: 'join', seat: null, name, conn: name, tokenHash: token ?? `h-${name}` }); return o.seat; }
  send(seat, msg) { return this.apply({ type: 'c2s', seat, msg: { v: 1, ...msg } }); }
  /** Fire every timer due by `to`, in order. */
  advanceTo(to) {
    for (let guard = 0; guard < 1000; guard++) {
      const nxt = F.nextTimer(this.state);
      if (nxt === null || nxt > to) break;
      this.now = Math.max(this.now, nxt);
      for (const name of F.dueTimers(this.state, this.now)) this.apply({ type: 'timer', name });
    }
    this.now = to;
  }
  tick(ms = 100) { this.advanceTo(this.now + ms); }
  /** Round 3: fire the named timer now (jump the clock to it); no-op if it is not set. */
  fire(name) { const at = this.state.timers[name]; if (at !== undefined) this.advanceTo(Math.max(this.now, at)); return at !== undefined; }
  /** Round 3 item 89: every seat in `seats` (default: every picked seat with coins) presses Ante up in the ante step. */
  anteAll(seats) {
    const st = this.state;
    const list = seats ?? st.seats.filter(p => p && !p.abandoned && p.connected && p.picked && !p.anteIn && (p.towers.G + p.towers.S + p.towers.K) > 0).map(p => p.seat);
    for (const i of list) if (this.state.state === 'anteUp' && this.state.between) this.send(i, { t: 'ante' });
    return this;
  }
  /**
   * Round 3: from the ante step to the first turn: ante `seats` (default everyone who can), wait out the step if it
   * did not end early, the pre-draw countdown (ROUND3.preDrawMs) and the draw hold (ROUND3.drawShowMs).
   * Returns with the hand open for betting (or wherever the flow went if it could not get there).
   */
  toBet(seats) {
    if (this.state.state === 'tally') this.fire('tally');
    if (this.state.state === 'anteUp' && this.state.between) this.anteAll(seats);
    if (this.state.state === 'anteUp' && this.state.between) this.fire('anteUp');
    if (this.state.state === 'countdown' && this.state.preDraw) this.fire('countdown');
    if (this.state.state === 'hand') this.fire('betOpen');
    return this;
  }
}

/** Seat `n` bots round a fresh table and play until the end (or `maxMs`). */
export function playGame({ n = 4, seed = 1, engine = DEFAULT_ENGINE, maxMs = 3_000_000, flaky = 1, hooks = {} } = {}) {
  const t = new Table({ engine, seed, n });
  const bots = [];
  for (let i = 0; i < n; i++) {
    const s = t.join(`Bot ${i + 1}`);
    bots.push(newBot({ seat: s, seed, players: n, seats: n, readyMs: [1000, 4000], flaky: i < flaky }));
  }
  let seenEv = 0;
  const end = t.now + maxMs;
  while (t.now < end && t.state.state !== 'end') {
    for (const e of t.events.slice(seenEv)) for (const b of bots) observe(b, e);
    seenEv = t.events.length;
    for (const b of bots) {
      const view = F.viewFor(t.state, b.seat, t.now);
      const m = decide(view, b, t.now);
      if (m) { const o = t.send(b.seat, m); if (o.reject) b.acted = -1; }
    }
    hooks.tick?.(t);
    t.tick(100);
  }
  // let the replay timer finish
  t.advanceTo(t.now + 15_000);
  return { t, bots };
}

/** deep-freeze, so any mutation inside reduce throws (ESM is strict) */
export function deepFreeze(o) { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const k of Object.keys(o)) deepFreeze(o[k]); } return o; }

/** A table of n players brought to the first ante step (round 3: state 'anteUp', between; everyone joined, loaded, picked and bought in). Seats are 0..n-1. */
export function tableAtWaiting(n = 3, { seed = 1, votes } = {}) {
  const t = new Table({ seed, n });
  for (let i = 0; i < n; i++) t.join(`Pl${String.fromCharCode(65 + i)}${i}`);
  t.send(0, { t: 'setup', game: 'valheim', buyIn: 'g2', ante: 's1', picks: 3, hue: 350, seats: n });
  t.send(0, { t: 'open' });
  for (let i = 0; i < n; i++) t.send(i, { t: 'anteUp', ...(votes?.[i] ?? { mat: 'velvet', background: 'wood', mode: 'reveal' }) });
  for (let i = 0; i < n; i++) {
    const stats = Array.from({ length: 12 }, (_, k) => ({ id: `s.${k}`, group: 'g', label: `Stat ${k}`, value: 100 + i * 10 + k, unit: 'u' }));
    t.send(i, { t: 'stats', adapter: 'valheim', stats });
    t.send(i, { t: 'picks', ids: [`s.${i}`, `s.${i + 3}`, `s.${i + 6}`] });
  }
  return t;
}
