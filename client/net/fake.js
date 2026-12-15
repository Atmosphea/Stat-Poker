// @ts-check
/**
 * The fake game feed (herder kit f-foundation.md step 11; lane F, stage 1, kept by F's successors):
 * client/net/store.js fed by a script that plays a 4-seat game through every state, draw, bet,
 * showdown and payout, with exactly the events and snapshot shapes the server sends (every frame
 * is built with shared/protocol.js `encode`, so it validates). `?fake=1` turns it on, so client lanes
 * can build before the server exists. `?fakeSpeed=N` plays N× faster; `?fakeLoop=1` starts again
 * at the end.
 *
 * You are seat 0 (Ana, the host). The money is real coin arithmetic: towers + staged + pot always
 * equals every buy-in, to the Knut (unit/f/fake.test.mjs checks it after every frame). Hidden stays
 * hidden: other seats' values only appear in a showdown's reveal, and folded values never.
 *
 * Script (hand 1): check, raise, call with change, fold, call, showdown with three values, payout.
 * Hand 2: a void and a re-draw, an all-in everyone folds to (no reveal). Then everyone cashes out:
 * the end and the settle-up.
 */
import { encode, emptySnapshot } from '../../shared/protocol.js';
import { BUY_INS, ANTES, KNUTS, CENTS_PER_GALLEON, GAUNTLET_PIECES } from '../../shared/config.js';

const NAMES = ['Ana', 'Ben', 'Cy', 'Dee'];
/** The synthetic stat list every fake player has (Valheim-like). */
export const FAKE_STATS = [
  ['valheim.records.boars', 'records', 'Boars killed', 'kills'], ['valheim.records.deaths', 'records', 'Deaths', 'deaths'],
  ['valheim.records.trees', 'records', 'Trees chopped', 'trees'], ['valheim.records.builds', 'records', 'Pieces built', 'pieces'],
  ['valheim.records.crafts', 'records', 'Items crafted', 'items'], ['valheim.travel.walked', 'travel', 'Distance walked', 'km'],
  ['valheim.travel.sailed', 'travel', 'Distance sailed', 'km'], ['valheim.skills.swords', 'skills', 'Swords', 'level'],
  ['valheim.skills.run', 'skills', 'Run', 'level'], ['valheim.bosses.eikthyr', 'bosses', 'Eikthyr kills', 'kills'],
  ['valheim.records.jumps', 'records', 'Jumps', 'jumps'], ['valheim.records.mined', 'records', 'Ore mined', 'pieces'],
].map(([id, group, label, unit]) => ({ id, group, label, unit }));
/** Values per seat (seat 0's are yours). Hand 1 draws `trees` (Cy wins); hand 2 voids `jumps` (all 40), then draws `boars`. */
const VALUES = [
  [312, 41, 1880, 2405, 977, 210.5, 88, 54, 61, 3, 40, 1204],
  [455, 77, 1650, 1999, 1203, 188.25, 140, 61, 58, 5, 40, 930],
  [120, 12, 2210, 3120, 640, 301.75, 12, 33, 70, 1, 40, 2001],
  [601, 90, 990, 1402, 815, 99, 260, 72, 44, 7, 40, 777],
];
const PICKS = [
  ['valheim.records.trees', 'valheim.records.jumps', 'valheim.records.boars', 'valheim.skills.run', 'valheim.travel.walked'],
  ['valheim.records.boars', 'valheim.records.deaths', 'valheim.skills.swords', 'valheim.records.crafts', 'valheim.travel.sailed'],
  ['valheim.records.trees', 'valheim.records.mined', 'valheim.skills.run', 'valheim.records.builds', 'valheim.travel.walked'],
  ['valheim.bosses.eikthyr', 'valheim.records.jumps', 'valheim.travel.sailed', 'valheim.records.deaths', 'valheim.skills.swords'],
];

/** @typedef {{G: number, S: number, K: number}} Coins */
const zero = () => ({ G: 0, S: 0, K: 0 });
/** @param {Coins} c */
const value = c => c.G * KNUTS.G + c.S * KNUTS.S + c.K * KNUTS.K;
/** @param {Coins} a @param {Coins} b @param {number} [k] */
const add = (a, b, k = 1) => { a.G += k * b.G; a.S += k * b.S; a.K += k * b.K; return a; };
const defaultColours = (/** @type {number} */ hue) => Object.fromEntries(GAUNTLET_PIECES.map((p, i) => [p, { h: (hue + i * 7) % 360, b: 1 }]));

/**
 * Build the whole script: a list of steps, each {delay ms before it, label, frames: JSON texts}.
 * Pure and deterministic; the browser plays it, the unit test reads it.
 * @param {{start?: number}} [o]  start = the fake server clock's epoch ms
 */
export function buildScript(o = {}) {
  const n = 4, you = 0;
  const buyIn = BUY_INS.find(b => b.id === 'g2'), ante = /** @type {any} */ (ANTES.find(a => a.id === 's1'));
  let now = o.start ?? 1_763_600_000_000;
  let evN = 0;
  const snap = /** @type {any} */ (emptySnapshot(n, 'FAKE42'));
  /** pot coins by kind (the snapshot carries its value) */
  let potCoins = zero();
  /** @type {{delay: number, label: string, frames: string[]}[]} */
  const steps = [];
  /** @type {string[]} */ let frames = [];
  const sendSnap = () => { snap.now = now; snap.pot.total = value(potCoins); frames.push(encode('snap', { snap: structuredClone(snap) })); };
  /** @param {string} e @param {object} d */
  const ev = (e, d) => { evN++; snap.ev = evN; frames.push(encode('ev', { n: evN, e, d, at: now })); };
  /** @param {number} delay @param {string} label @param {() => void} fn */
  const step = (delay, label, fn) => { now += delay; frames = []; fn(); sendSnap(); steps.push({ delay, label, frames }); };
  const seatObj = (/** @type {number} */ i) => ({
    seat: i, name: NAMES[i], connected: true, host: i === 0, anted: false, picked: false, ready: false, sittingOut: false, cashOut: false,
    inHand: false, folded: false, allIn: false, towers: zero(), staged: zero(), bought: 0, colours: defaultColours(30 + i * 80),
  });
  const S = (/** @type {number} */ i) => snap.seats[i];
  const cursor = (/** @type {number} */ i, /** @type {number} */ t) => {
    const a = -Math.PI / 2 - i * Math.PI / 2;
    const d = 38 + 6 * Math.sin(t / 700 + i);
    return { seat: i, x: +(Math.cos(a) * d + 5 * Math.sin(t / 400 + i)).toFixed(2), y: +(Math.sin(a) * d).toFixed(2), z: 4, pose: 'hover', mode: /** @type {'gauntlet'} */ ('gauntlet') };
  };
  const cursors = (/** @type {number} */ t) => frames.push(encode('cursor', { cursors: [1, 2, 3].map(i => cursor(i, t)) }, 's2c'));

  // ── lobby ─────────────────────────────────────────────────────────────────────────────
  now += 0; frames = [];
  snap.seats[0] = seatObj(0); snap.host = 0;
  snap.now = now;
  frames.push(encode('welcome', { seat: you, token: 'fake-token-0123456789abcdef', host: true, snap: structuredClone(snap) }));
  ev('joined', { seat: 0, name: NAMES[0] }); ev('hosted', { seat: 0 });
  sendSnap();
  steps.push({ delay: 0, label: 'welcome', frames });

  step(400, 'setup', () => {
    Object.assign(snap, { game: 'valheim', buyIn: buyIn.id, ante: ante.id, picks: 5, hue: 350 });
    ev('setup', { game: 'valheim', buyIn: buyIn.id, ante: ante.id, picks: 5, hue: 350, seats: n });
  });
  for (const i of [1, 2, 3]) step(300, `join ${NAMES[i]}`, () => { snap.seats[i] = seatObj(i); ev('joined', { seat: i, name: NAMES[i] }); });

  // ── anteUp ────────────────────────────────────────────────────────────────────────────
  step(400, 'open', () => { snap.state = 'anteUp'; ev('opened', {}); });
  const votes = [['velvet', 'wood', 'reveal'], ['lox', 'wood', 'reveal'], ['velvet', 'marble', 'seek'], ['velvet', 'wood', 'reveal']];
  for (const i of [0, 1, 2, 3]) step(350, `ante up ${NAMES[i]}`, () => {
    const s = S(i); s.anted = true; s.towers = { ...buyIn.coins }; s.bought = buyIn.knuts;
    const [m, b, md] = votes[i]; snap.votes.mat[m]++; snap.votes.background[b]++; snap.votes.mode[md]++;
    ev('antedUp', { seat: i, coins: { ...buyIn.coins } });
    ev('votes', { mat: leader(snap.votes.mat), background: leader(snap.votes.background), mode: leader(snap.votes.mode) });
    if (i === 3) snap.state = 'sheet';
  });

  // ── sheet: your stats (private), everyone's picks (secret) ────────────────────────────
  step(300, 'your stats', () => {
    frames.push(encode('you', { adapter: 'valheim', stats: FAKE_STATS.map((s, k) => ({ ...s, value: VALUES[you][k] })), picks: [] }));
    ev('statsLoaded', { seat: 0, count: FAKE_STATS.length });
  });
  for (const i of [1, 2, 3]) step(200, `stats ${NAMES[i]}`, () => ev('statsLoaded', { seat: i, count: FAKE_STATS.length }));
  const pile = new Set(PICKS.flat());
  for (const i of [0, 1, 2, 3]) step(300, `picks ${NAMES[i]}`, () => {
    S(i).picked = true;
    if (i === you) frames.push(encode('you', { adapter: 'valheim', stats: FAKE_STATS.map((s, k) => ({ ...s, value: VALUES[you][k] })), picks: PICKS[you] }));
    ev('picked', { seat: i });
    if (i === 3) { snap.state = 'waiting'; snap.pile.remaining = pile.size; }
  });

  // ── hands ─────────────────────────────────────────────────────────────────────────────
  /** @param {number} hand @param {number} button */
  const readyUp = (hand, button) => {
    step(500, 'presence', () => cursors(now));
    step(300, `ready ${NAMES[1]}`, () => {
      S(1).ready = true; ev('ready', { seat: 1 });
      snap.state = 'countdown'; snap.countdown = { endsAt: now + 10_000, ms: 10_000 }; ev('countdown', { endsAt: now + 10_000, ms: 10_000 });
    });
    step(300, 'presence', () => cursors(now));
    if (hand === 1) {
      // everyone pulling out returns to waiting (flow.md)
      step(400, `unready ${NAMES[1]}`, () => { S(1).ready = false; ev('unready', { seat: 1 }); snap.state = 'waiting'; snap.countdown = null; ev('countdownCancel', {}); });
      step(400, `ready ${NAMES[1]} again`, () => { S(1).ready = true; ev('ready', { seat: 1 }); snap.state = 'countdown'; snap.countdown = { endsAt: now + 10_000, ms: 10_000 }; ev('countdown', { endsAt: now + 10_000, ms: 10_000 }); });
    }
    for (const i of [2, 3, 0]) step(400, `ready ${NAMES[i]}`, () => { S(i).ready = true; ev('ready', { seat: i }); snap.countdown = { endsAt: snap.countdown.endsAt, ms: Math.max(0, snap.countdown.endsAt - now) }; });
    step(300, `hand ${hand}`, () => {
      if (hand === 1) {
        snap.locked = { mat: leader(snap.votes.mat), background: leader(snap.votes.background), mode: leader(snap.votes.mode) };
        ev('votesLocked', { ...snap.locked });
      }
      snap.state = 'hand'; snap.step = 'ante'; snap.hand = hand; snap.countdown = null; snap.button = button;
      snap.revealed = []; snap.drawn = null;
      for (const s of snap.seats) { s.ready = false; s.inHand = true; s.folded = false; s.allIn = false; }
      ev('handStart', { hand, button, dealtIn: [0, 1, 2, 3] });
    });
    step(500, 'antes', () => {
      for (const i of [0, 1, 2, 3]) {
        const c = { G: 0, S: 1, K: 0 }; add(S(i).towers, c, -1); add(potCoins, c);
        ev('ante', { seat: i, knuts: ante.knuts, coins: c });
      }
      snap.pot.pots = [{ amount: value(potCoins), seats: [0, 1, 2, 3] }];
      snap.step = 'draw';
    });
  };
  /** @param {string} id */
  const statName = id => { const s = /** @type {any} */ (FAKE_STATS.find(x => x.id === id)); return { id: s.id, name: s.label, label: s.label, group: s.group, unit: s.unit }; };
  /** @param {number} seat @param {Coins} coins */
  const stage = (seat, coins) => { add(S(seat).towers, coins, -1); add(S(seat).staged, coins); };
  /**
   * The server makes change from an unlimited bank: the staged coins become `keep` (worth what is
   * owed) and `back` flies back to the towers; value never changes.
   * @param {number} seat @param {Coins} keep @param {Coins} back
   */
  const change = (seat, keep, back) => {
    if (value(S(seat).staged) !== value(keep) + value(back)) throw new Error('fake: change does not balance');
    S(seat).staged = { ...keep }; add(S(seat).towers, back); ev('change', { seat, coins: back });
  };
  const sweep = () => { for (const s of snap.seats) { add(potCoins, s.staged); s.staged = zero(); } };
  const valueOf = (/** @type {number} */ seat, /** @type {string} */ id) => VALUES[seat][FAKE_STATS.findIndex(s => s.id === id)];

  // hand 1: the button starts on the last player to join (Dee, seat 3); betting starts at seat 0
  readyUp(1, 3);
  step(600, 'draw', () => {
    pile.delete('valheim.records.trees'); snap.pile.remaining = pile.size;
    snap.drawn = statName('valheim.records.trees');
    ev('draw', { stat: snap.drawn, remaining: pile.size });
    snap.step = 'bet'; snap.turn = 0; snap.toCall = 0; snap.minRaise = ante.knuts;
    ev('turn', { seat: 0, toCall: 0, minRaise: ante.knuts });
  });
  step(700, 'Ana checks', () => {
    ev('action', { seat: 0, kind: 'check', paid: 0, coins: zero() });
    snap.turn = 1; ev('turn', { seat: 1, toCall: 0, minRaise: ante.knuts });
  });
  step(700, 'Ben raises to 3 S', () => {
    const c = { G: 0, S: 3, K: 0 }; stage(1, c);
    ev('action', { seat: 1, kind: 'raise', to: 87, paid: 87, coins: c });
    snap.toCall = 87; snap.minRaise = 87 + 58;
    snap.turn = 2; ev('turn', { seat: 2, toCall: 87, minRaise: 145 });
  });
  step(700, 'Cy calls with a Galleon', () => {
    const c = { G: 1, S: 0, K: 0 }; stage(2, c);
    ev('action', { seat: 2, kind: 'call', paid: 87, coins: c });
    change(2, { G: 0, S: 3, K: 0 }, { G: 0, S: 14, K: 0 }); // 493 = 87 staged + 406 back (14 S)
    snap.turn = 3; ev('turn', { seat: 3, toCall: 87, minRaise: 145 });
  });
  step(700, 'Dee folds', () => {
    S(3).folded = true; S(3).inHand = false;
    ev('action', { seat: 3, kind: 'fold', paid: 0, coins: zero() });
    snap.turn = 0; ev('turn', { seat: 0, toCall: 87, minRaise: 145 });
  });
  step(700, 'Ana calls', () => {
    const c = { G: 0, S: 3, K: 0 }; stage(0, c);
    ev('action', { seat: 0, kind: 'call', paid: 87, coins: c });
    sweep(); snap.turn = null; snap.toCall = 0;
    snap.pot.pots = [{ amount: value(potCoins), seats: [0, 1, 2] }];
    snap.step = 'showdown';
  });
  step(800, 'showdown', () => {
    const id = 'valheim.records.trees';
    const values = [0, 1, 2].map(seat => ({ seat, value: valueOf(seat, id) }));
    ev('showdown', { seats: [0, 1, 2], values });
    for (const v of values) { snap.revealed.push(v); ev('reveal', v); }
    snap.step = 'payout';
  });
  step(900, 'payout', () => {
    const amount = value(potCoins);
    ev('payout', { pots: [{ amount, winners: [2], shares: [amount] }] });
    add(S(2).towers, potCoins); potCoins = zero(); snap.pot = { total: 0, pots: [] };
  });
  step(600, 'tally', () => {
    snap.state = 'tally'; snap.step = null;
    ev('tally', { remaining: pile.size });
  });
  step(1600, 'button', () => {
    snap.button = 0; ev('button', { seat: 0 });
    snap.state = 'waiting'; snap.drawn = null; snap.revealed = [];
    for (const s of snap.seats) { s.inHand = false; s.folded = false; }
  });

  // hand 2: an all-in everyone folds to (no reveal)
  readyUp(2, 0);
  // WP-08 item 107: there is no void any more; every draw plays
  step(700, 'draw', () => {
    pile.delete('valheim.records.boars'); snap.pile.remaining = pile.size;
    snap.drawn = statName('valheim.records.boars');
    ev('draw', { stat: snap.drawn, remaining: pile.size });
    snap.step = 'bet'; snap.turn = 1; snap.toCall = 0; snap.minRaise = ante.knuts;
    ev('turn', { seat: 1, toCall: 0, minRaise: ante.knuts });
  });
  step(700, 'Ben goes all in', () => {
    const c = { ...S(1).towers }; const k = value(c); stage(1, c);
    S(1).allIn = true;
    ev('action', { seat: 1, kind: 'allIn', to: k, paid: k, coins: c });
    snap.toCall = k; snap.minRaise = k;
    snap.turn = 2; ev('turn', { seat: 2, toCall: k, minRaise: k });
  });
  for (const i of [2, 3, 0]) step(600, `${NAMES[i]} folds`, () => {
    S(i).folded = true; S(i).inHand = false;
    ev('action', { seat: i, kind: 'fold', paid: 0, coins: zero() });
    const next = i === 0 ? null : i === 3 ? 0 : 3;
    snap.turn = next;
    if (next !== null) ev('turn', { seat: next, toCall: snap.toCall, minRaise: snap.minRaise });
  });
  step(700, 'uncontested payout', () => {
    sweep(); snap.toCall = 0;
    const amount = value(potCoins);
    snap.step = 'payout';
    ev('payout', { pots: [{ amount, winners: [1], shares: [amount] }] }); // one player left: nothing revealed
    add(S(1).towers, potCoins); potCoins = zero(); snap.pot = { total: 0, pots: [] };
    S(1).allIn = false;
  });
  step(600, 'tally', () => { snap.state = 'tally'; snap.step = null; ev('tally', { remaining: pile.size }); });
  step(1600, 'button', () => {
    snap.button = 1; ev('button', { seat: 1 }); snap.state = 'waiting'; snap.drawn = null;
    for (const s of snap.seats) { s.inHand = false; s.folded = false; }
  });

  // ── end: everyone turns Cash out on ───────────────────────────────────────────────────
  snap.cashOut = { yes: 0, needed: 4 };
  for (const i of [0, 1, 2, 3]) step(400, `cash out ${NAMES[i]}`, () => {
    S(i).cashOut = true; snap.cashOut.yes++;
    ev('cashOutVote', { seat: i, on: true, yes: snap.cashOut.yes, needed: 4 });
  });
  step(500, 'end', () => { snap.state = 'end'; ev('end', { why: 'cashOut' }); });
  step(10_000, 'settle', () => {
    snap.settle = fakeSettle(snap.seats.map((/** @type {any} */ s) => ({ seat: s.seat, name: s.name, bought: s.bought, final: value(s.towers) + value(s.staged) })), 0);
    ev('settle', { settle: snap.settle });
  });
  return steps;
}

/** The leading vote (ties: the first listed; the real server's host breaks ties). @param {Record<string, number>} t */
function leader(t) { return Object.entries(t).sort((a, b) => b[1] - a[1])[0][0]; }

/**
 * A small settle-up for the fake's last frame (the real one is shared/settle.js, lane A1):
 * results in cents by largest remainder, then largest debtor against largest creditor.
 * @param {{seat: number, name: string, bought: number, final: number}[]} players @param {number} host
 */
export function fakeSettle(players, host) {
  const exact = players.map(p => ({ seat: p.seat, knuts: p.final - p.bought, num: (p.final - p.bought) * CENTS_PER_GALLEON }));
  const res = exact.map(e => ({ seat: e.seat, knuts: e.knuts, cents: Math.floor(e.num / KNUTS.G), rem: e.num - Math.floor(e.num / KNUTS.G) * KNUTS.G }));
  let short = -res.reduce((a, r) => a + r.cents, 0);
  for (const r of [...res].sort((a, b) => b.rem - a.rem || a.seat - b.seat)) { if (short <= 0) break; r.cents++; short--; }
  const results = res.map(({ seat, knuts, cents }) => ({ seat, knuts, cents }));
  const bal = results.map(r => ({ seat: r.seat, c: r.cents }));
  /** @type {{from: number, to: number, cents: number}[]} */
  const fewest = [];
  for (let guard = 0; guard < 16; guard++) {
    bal.sort((a, b) => a.c - b.c);
    const d = bal[0], c = bal[bal.length - 1];
    if (d.c >= 0 || c.c <= 0) break;
    const x = Math.min(-d.c, c.c);
    fewest.push({ from: d.seat, to: c.seat, cents: x }); d.c += x; c.c -= x;
  }
  const throughHost = players.filter(p => p.seat !== host).map(p => ({ from: host, to: p.seat, cents: Math.round(p.final * CENTS_PER_GALLEON / KNUTS.G) }));
  return { results, fewest, playerToPlayer: fewest, throughHost, host, names: Object.fromEntries(players.map(p => [p.seat, p.name])) };
}

/**
 * Play the script into a store.
 * @param {import('./store.js').Store} store
 * @param {{speed?: number, loop?: boolean, schedule?: (ms: number, fn: () => void) => void, log?: boolean, onStep?: (i: number, label: string) => void}} [o]
 * @returns {{done: Promise<number>, stop(): void, steps: number}}
 */
export function startFake(store, o = {}) {
  const speed = Math.max(0.05, o.speed ?? 1);
  const schedule = o.schedule ?? ((ms, fn) => { setTimeout(fn, ms); });
  let stopped = false;
  store.verbose = o.log ?? true;
  // WP-01 R1-U: the fake stands in for the server's new answers until R1-S's worker is used: setAnte,
  // nextRound, gameSettings and your picks come back in the next snapshot (an overlay on every snapshot).
  /** @type {Record<string, any>} */ const overlay = {};
  const overlayApply = () => {
    if (!store.snap || !Object.keys(overlay).length) return;
    const sn = structuredClone(store.snap);
    for (const [k, v] of Object.entries(overlay)) sn[k] = typeof v === 'object' && v && !Array.isArray(v) ? { ...(sn[k] ?? {}), ...v } : v;
    store.apply(encode('snap', { snap: sn }));
  };
  const answer = (/** @type {string} */ text) => {
    let m; try { m = JSON.parse(text); } catch { return; }
    if (m.t === 'setAnte') { overlay.anteKnuts = m.ante; overlayApply(); }
    else if (m.t === 'nextRound') { overlay.nextRound = { [store.seat ?? 0]: !!m.ready }; overlayApply(); }
    else if (m.t === 'gameSettings') { overlay.pending = { ...m }; delete overlay.pending.t; delete overlay.pending.v; overlayApply(); }
    else if (m.t === 'anteChoice') { /* not in the snapshot yet (requests/wp01-u.md 1): nothing to echo */ }
    else if (m.t === 'picks') { overlay.lastPicks = m.ids; overlayApply(); }
  };
  store.setTransport({ send(text) { answer(text); }, close() { stopped = true; } }, { fake: true });
  /** @type {(n: number) => void} */ let finish = () => {};
  const done = new Promise(r => { finish = r; });
  let steps = buildScript({ start: Date.now() });
  let i = 0;
  const run = () => {
    if (stopped) return;
    if (i >= steps.length) {
      if (o.loop) { store.reset(); steps = buildScript({ start: Date.now() }); i = 0; schedule(1000 / speed, run); return; }
      finish(store.log.length); return;
    }
    const s = steps[i];
    for (const f of s.frames) store.apply(f);
    overlayApply();
    o.onStep?.(i, s.label);
    i++;
    if (i < steps.length) schedule(steps[i].delay / speed, run); else schedule(0, run);
  };
  schedule(0, run);
  return { done, stop() { stopped = true; }, steps: steps.length };
}
