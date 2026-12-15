// @ts-check
/**
 * What a bot does next (lane A2). Pure: `decide(view, mem, now)` looks at what one seat sees (the
 * `viewFor` output: public snapshot plus its own stats) and returns the next client → server body
 * (`{t, …}`) or null. Used by tools/bots.mjs (real sockets), by the Lobby's DEV-only in-object bots
 * (`POST /api/dev/bots`) and by the tests, so all three play the same way.
 *
 * mem (per bot, mutable): {seat, rng, opts, readyAt, sentStats, bet, ...}; make one with `newBot`.
 */
import { KNUTS } from '../shared/config.js';

/** A small seeded generator (mulberry32). @param {number} seed */
export function rngFrom(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** The synthetic save every bot carries until A3's fixture generators exist: 200 stats. @param {() => number} rng */
export function syntheticStats(rng) {
  return Array.from({ length: 200 }, (_, i) => ({
    id: `bot.stat.${String(i).padStart(3, '0')}`, group: `group${i % 7}`, label: `Bot stat ${i}`,
    value: Math.floor(rng() * 5000), unit: ['kills', 'km', 'pieces', 'level'][i % 4],
  }));
}

/**
 * @param {{seat: number, seed?: number, players?: number, seats?: number, readyMs?: [number, number], flaky?: boolean, mode?: string|null, followCashOut?: boolean}} o
 *   mode = always vote this mode (tests that need one mode); followCashOut = vote Cash out once a person has (lane Z)
 *   players = how many seats the host bot waits for before opening the table
 */
export function newBot(o) {
  const rng = rngFrom((o.seed ?? 1) * 7919 + o.seat * 104729 + 17);
  return {
    seat: o.seat, rng, opts: { players: o.players ?? 2, seats: o.seats ?? 4, readyMs: o.readyMs ?? [1000, 4000], flaky: !!o.flaky, mode: o.mode ?? null, followCashOut: !!o.followCashOut },
    readyAt: /** @type {number|null} */ (null), values: syntheticStats(rng), sentStats: false, sentPicks: false, sentAnte: false, sentSetup: false,
    pulled: false, bet: 0, hand: -1, acted: -1, lastSent: 0,
  };
}

/** Feed a bot the public events (it only needs the draw, to learn what it has already put in). @param {any} mem @param {{e: string, d: any}} ev */
export function observe(mem, ev) {
  if (ev.e === 'handStart') mem.bet = 0;
  if (ev.e === 'ante' && ev.d.seat === mem.seat) mem.bet = ev.d.knuts;
  if (ev.e === 'action' && ev.d.seat === mem.seat) mem.bet = ev.d.to ?? mem.bet + ev.d.paid;
}

/** @param {{G: number, S: number, K: number}} c */
const val = c => c.G * KNUTS.G + c.S * KNUTS.S + c.K * KNUTS.K;

/** The fewest coins from `have` worth at least `knuts` (least overpay first). @param {{G: number, S: number, K: number}} have @param {number} knuts */
export function coinsFor(have, knuts) {
  let best = null;
  for (let g = 0; g <= Math.min(have.G, Math.ceil(knuts / KNUTS.G)); g++) {
    for (let s = 0; s <= Math.min(have.S, Math.ceil(knuts / KNUTS.S)); s++) {
      const rest = Math.max(0, knuts - g * KNUTS.G - s * KNUTS.S);
      if (rest > have.K) continue;
      const total = g * KNUTS.G + s * KNUTS.S + rest;
      const cand = { G: g, S: s, K: rest };
      if (!best || total < val(best) || (total === val(best) && g + s + rest < best.G + best.S + best.K)) best = cand;
    }
  }
  return best ?? { ...have };
}

/**
 * @param {{snap: any, you: {adapter: string|null, stats: any[], picks: string[]}}} view
 * @param {any} mem @param {number} now
 * @returns {{t: string, [k: string]: any} | null}
 */
export function decide(view, mem, now) {
  const { snap, you } = view, me = snap.seats[mem.seat];
  if (!me) return null;
  const rng = mem.rng, st = snap.state;
  const isHost = snap.host === mem.seat;
  switch (st) {
    case 'lobby': {
      if (!isHost) return null;
      if (!mem.sentSetup && snap.game === null) { mem.sentSetup = true; return { t: 'setup', game: 'valheim', buyIn: 'g2', ante: 's1', picks: 5, hue: 350, seats: mem.opts.seats }; }
      if (snap.seats.filter(Boolean).length >= mem.opts.players && now - (mem.openAt ?? -1e9) > 700) { mem.openAt = now; return { t: 'open' }; }
      return null;
    }
    case 'anteUp': case 'sheet': case 'waiting': case 'countdown': case 'tally': case 'hand': break;
    default: return null;
  }
  if (!me.anted && st !== 'hand' && st !== 'tally') {
    const pick = (/** @type {readonly string[]} */ a) => a[Math.floor(rng() * a.length)];
    if (now - (mem.anteAt ?? -1e9) < 700) return null; mem.anteAt = now;
    const mat = pick(['velvet', 'lox', 'jute', 'paper']), background = pick(['marble', 'wood']), mode = pick(['seek', 'reveal']);
    return { t: 'anteUp', mat, background, mode: mem.opts.mode ?? mode };
  }
  // a person voted to cash out: the bots agree (lane Z: lets a test game end by cash out)
  if (mem.opts.followCashOut && me.anted && !me.cashOut && snap.seats.some((/** @type {any} */ p) => p && p.seat !== mem.seat && p.cashOut && !/^Bot \d+$/.test(p.name))) {
    if (now - (mem.cashAt ?? -1e9) < 700) return null; mem.cashAt = now;
    return { t: 'slider', bar: 'cashOut', on: true };
  }
  if (me.anted && !mem.sentStats && !(st === 'anteUp' && !snap.between)) { mem.sentStats = true; return { t: 'stats', adapter: snap.game, stats: mem.values }; }
  if (me.anted && mem.sentStats && !me.picked && !mem.sentPicks && you.stats.length) {
    mem.sentPicks = true;
    const ids = you.stats.map(s => s.id), out = [];
    while (out.length < snap.picks) out.push(ids.splice(Math.floor(rng() * ids.length), 1)[0]);
    return { t: 'picks', ids: out };
  }
  // round 3 item 89: the ante step before every hand: press Ante up after a short, human-ish wait
  if (st === 'anteUp' && snap.between) {
    const broke = val(me.towers) + val(me.staged) === 0;
    if (me.picked && broke && !me.sittingOut) { if (now - (mem.rebuyAt ?? -1e9) < 700) return null; mem.rebuyAt = now; return { t: 'rebuy' }; }
    if (!me.picked || me.anteIn || me.sittingOut) { mem.anteStepAt = null; return null; }
    if (mem.anteStepAt == null) { const [a, b] = mem.opts.readyMs; mem.anteStepAt = now + a + rng() * (b - a); }
    if (now >= mem.anteStepAt) { mem.anteStepAt = now + 700; return { t: 'ante' }; }
    return null;
  }
  if (st === 'waiting' || st === 'countdown') {
    if (snap.phase === 'countdown' && st === 'countdown' && snap.between === false && !me.ready) return null; // round 3: the pre-draw countdown takes no one new
    if (me.ready) mem.readyAt = null;
    const broke = val(me.towers) + val(me.staged) === 0;
    if (me.anted && me.picked && broke && !me.sittingOut) { if (now - (mem.rebuyAt ?? -1e9) < 700) return null; mem.rebuyAt = now; return { t: 'rebuy' }; }
    if (me.anted && me.picked && !me.ready && !broke) {
      if (mem.readyAt === null) { const [a, b] = mem.opts.readyMs; mem.readyAt = now + a + rng() * (b - a); }
      if (now >= mem.readyAt) { mem.readyAt = now + 700; return { t: 'ready' }; } // a repeat ready is harmless; wait for the snapshot
      return null;
    }
    if (me.ready && st === 'countdown' && mem.opts.flaky && !mem.pulled) { mem.pulled = true; return { t: 'unready' }; } // pull the spark back out, once
    if (me.ready && st === 'waiting') return null;
  }
  if (st === 'hand') {
    if (snap.turn === mem.seat && mem.acted !== snap.ev) {
      mem.acted = snap.ev;
      const have = me.towers, mine = val(have), owe = snap.toCall, roll = rng();
      const none = { G: 0, S: 0, K: 0 };
      if (owe === 0) {
        if (roll < 0.25 && mine > snap.minRaise) { const extra = Math.min(mine, snap.minRaise * (1 + Math.floor(rng() * 3))); return { t: 'action', kind: 'raise', to: mem.bet + extra, coins: coinsFor(have, extra) }; }
        return { t: 'action', kind: 'check', coins: none };
      }
      if (mine <= owe) return { t: 'action', kind: 'allIn', coins: { ...have } };
      if (roll < 0.2) return { t: 'action', kind: 'fold', coins: none };
      if (roll < 0.28) return { t: 'action', kind: 'allIn', coins: { ...have } };
      if (roll < 0.4 && mine > owe + snap.minRaise) { const extra = owe + snap.minRaise; return { t: 'action', kind: 'raise', to: mem.bet + extra, coins: coinsFor(have, extra) }; }
      return { t: 'action', kind: 'call', coins: coinsFor(have, owe) };
    }
  }
  return null;
}

/** A wandering cursor (table cm) for a bot's presence. @param {any} mem @param {number} now */
export function wander(mem, now) {
  const a = (mem.seat * 0.9) + now / 1500, r = 30 + 10 * Math.sin(now / 900 + mem.seat);
  return { t: 'cursor', x: +(Math.cos(a) * r).toFixed(2), y: +(Math.sin(a) * r).toFixed(2), z: 3, pose: 'hover', mode: 'gauntlet' };
}
