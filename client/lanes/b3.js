// @ts-check
// Lane B3's entry, imported by client/main.js (global-rules.md "Working in parallel"). Owned by lane B3.
// `start(app)` runs once the table stage exists; `app` = {stage, store, bus, vc, query, config} (client/main.js).
//
// B3 = the Pot's show and the settle-up (b3-show.md). The server sends a hand's ending as one burst
// (showdown, reveals, payout, tally, button in a few milliseconds), so this file is a director: it
// turns game events into cinematics played one after another (client/pot/draw.js, showdown.js,
// payout.js, tally.js), and skips ahead if the next hand starts while one is still playing. At the
// end: the whiteboard replay and the settle-up screen (client/ui/settle/), and the host's Force hold
// on the Cash out bar.
//
// Hidden stays hidden: this file only ever presses another seat's digits from a `reveal` event (the
// server sends those at showdown, for players still in); your own number comes from store.you.
import { deboss } from '../materials/index.js';
import { engine } from '../kit/audio/index.js';
import { clock } from '../kit/util/clock.js';
import { createAnimator } from '../fx/animator.js';
import { announce } from '../ui/dom.js';
import B3 from '../config/b3.js';
import debug from '../debug/b3.js';
import { playDraw, playVoid } from '../pot/draw.js';
import { playShowdown, createGild } from '../pot/showdown.js';
import { playPayout, createHolds, gains } from '../pot/payout.js';
import { playTally } from '../pot/tally.js';
import { createSettleUi } from '../ui/settle/index.js';
import { createForce } from '../ui/settle/cashout.js';

/** @param {any} app */
export function start(app) {
  const stage = app.stage;
  if (!stage?.pot) return;
  const store = app.store, bus = app.bus, V = /** @type {any} */ (app.vc);
  const pot = stage.pot;
  const q = /** @type {URLSearchParams} */ (app.query);
  const reduced = q.get('reducedMotion') === '1' || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const anim = createAnimator(stage.ctx);
  const gild = createGild({ ctx: stage.ctx, layout: () => stage.layout(), anim, cfg: B3 });
  bus.on('net:snap', () => gild.relayout());

  // ── the queue ─────────────────────────────────────────────────────────────────────────
  let gen = 0, runningGen = 0, pending = 0, phase = 'idle';
  /** @type {Set<{g: number, done: () => void}>} */ const waits = new Set();
  /** @type {{name: string, at: number, gen: number}[]} */ const history = [];
  const wait = (/** @type {number} */ ms) => {
    const g = runningGen;
    // a step of an older hand plays on, hurried, while the next hand starts
    if (g !== gen) ms *= B3.hurry;
    if (ms <= 0) return Promise.resolve();
    return new Promise(resolve => {
      const w = { g, done: () => { waits.delete(w); resolve(undefined); } };
      waits.add(w);
      clock.after(ms, w.done);
    });
  };
  let tail = Promise.resolve();
  // WP-04 item 6: whether the show is playing (the host's cloth change waits for it: fx/cloth-swap.js)
  if (stage) stage.show = { busy: () => pending > 0, phase: () => phase };
  /** @param {string} name @param {() => Promise<void> | void} fn */
  function enqueue(name, fn) {
    const g = gen;
    if (!pending) bus.emit('show:busy', { phase: name });
    pending++;
    tail = tail.then(async () => {
      runningGen = g; phase = name;
      history.push({ name, at: Math.round(performance.now()), gen: g });
      if (history.length > 200) history.shift();
      try { await fn(); } catch (e) { console.error(`[b3] ${name} failed`, e); }
    }).finally(() => {
      pending--;
      if (!pending) { const was = phase; phase = 'idle'; bus.emit('show:idle', { phase: was }); }
    });
  }
  /** the next hand started: whatever is still playing (and queued) of the last one hurries */
  function skipAhead() {
    gen++;
    for (const w of [...waits]) if (w.g < gen) w.done();
  }

  // ── what every cinematic gets ─────────────────────────────────────────────────────────
  const snap = () => store.snap;
  /** @type {string|null} */ let lockedMode = null;
  bus.on('game:votesLocked', (/** @type {any} */ d) => { lockedMode = d?.mode ?? null; });
  /** @type {{seat: number, kind: string, text?: string, at: number, hand: number}[]} */ const debossLog = [];
  /** @type {import('../pot/draw.js').Show} */
  const S = {
    pot, stage, store, cfg: B3, reduced, gild,
    wait,
    skipping: () => runningGen !== gen,
    deboss(seat, text, kind) {
      if (!(seat >= 0 && seat < (snap()?.n ?? 8))) return;
      // only your own number and the server's reveals carry digits; the log keeps text for those alone
      debossLog.push({ seat, kind, text: kind === 'own' || kind === 'reveal' || kind === 'name' ? String(text) : undefined, at: Math.round(performance.now()), hand: H.hand });
      if (debossLog.length > 400) debossLog.shift();
      deboss(seat, text);
    },
    me: () => store.seat ?? stage.layout().you,
    seats: () => (snap()?.seats ?? []).map((/** @type {any} */ s, /** @type {number} */ i) => (s && s.anted ? i : -1)).filter((/** @type {number} */ i) => i >= 0),
    dealt: () => H.dealt.length ? H.dealt : (snap()?.seats ?? []).map((/** @type {any} */ s, /** @type {number} */ i) => (s?.inHand ? i : -1)).filter((/** @type {number} */ i) => i >= 0),
    // the votes lock in the same burst as the first hand's draw, before the snapshot that carries them: the event says it first
    mode: () => ((lockedMode ?? snap()?.locked?.mode) === 'seek' ? 'seek' : 'reveal'),
    card: () => V.lanes?.b1?.card?.() ?? null,
    sound: (name, o = {}) => { try { engine.play(name, o); } catch { /* sound is never fatal */ } },
    say: text => announce(text),
    emit: (name, d) => bus.emit(name, d),
    coins: () => V.coins ?? null,
  };

  // ── one hand's facts, gathered from the burst ─────────────────────────────────────────
  const fresh = () => ({ hand: 0, dealt: /** @type {number[]} */ ([]), stat: /** @type {any} */ (null), showdown: /** @type {number[]|null} */ (null), reveals: /** @type {{seat: number, value: number}[]} */ ([]), pre: /** @type {any[]} */ ([]), payoutN: 0, holdPending: false, payoutDone: false, button: /** @type {number|null} */ (null) });
  let H = fresh();
  let holds = createHolds(S.coins());
  const lastEvN = () => (store.log.length ? store.log[store.log.length - 1].n : 0);

  bus.on('game:handStart', (/** @type {any} */ d) => {
    if (pending) skipAhead();
    holds.release();
    H = fresh();
    H.hand = d.hand ?? 0; H.dealt = [...(d.dealtIn ?? [])];
    holds = createHolds(S.coins());
    // a skipped ending leaves nothing behind
    enqueue('reset', () => {
      for (const seat of S.seats()) deboss(seat, null);
      void gild.clear(); pot.tally.hide(); pot.rough.hide();
      if (pot.spin.speed > 0) void pot.spin.stop();
    });
  });
  bus.on('game:draw', (/** @type {any} */ d) => { H.stat = d.stat; H.reveals = []; H.showdown = null; enqueue('draw', () => playDraw(S, d)); });
  bus.on('game:void', (/** @type {any} */ d) => { enqueue('void', () => playVoid(S, d)); });
  bus.on('game:showdown', (/** @type {any} */ d) => { H.showdown = [...(d.seats ?? [])]; });
  bus.on('game:reveal', (/** @type {any} */ d) => { H.reveals.push({ seat: d.seat, value: d.value }); });
  bus.on('game:payout', (/** @type {any} */ d) => {
    const pots = (d.pots ?? []).map((/** @type {any} */ p) => ({ amount: p.amount, winners: [...p.winners], shares: [...(p.shares ?? [])] }));
    // the towers before the winnings (the snapshot after this event holds them)
    H.pre = (snap()?.seats ?? []).map((/** @type {any} */ s) => (s?.towers ? { ...s.towers } : null));
    H.payoutN = lastEvN(); H.holdPending = true; H.payoutDone = false;
    const h = H, contested = !!h.showdown && h.showdown.length > 1;
    const winners = pots[0]?.winners ?? [];
    // wave 2b row 17: every pot's winners are gilded, the side pots' too (the main pot's alone are named)
    const gilded = [...new Set(pots.flatMap((/** @type {any} */ p) => p.winners))];
    // WP-05 item 96 (lane P): every hand's ending is the chalice's: lightning to each seat still in, the churn,
    // the highest number revealed over the chalice, then the coins magnetised to the winner. Uncontested, the one
    // seat left is struck and wins unopposed (its number stays hidden).
    { const sd = { stat: h.stat, seats: contested ? (h.showdown ?? []) : winners, reveals: contested ? [...h.reveals] : [], winners, gilded, button: snap()?.button ?? null, contested }; enqueue('showdown', () => playShowdown(S, sd)); }
    enqueue('payout', async () => { await playPayout(S, { pots, contested, holds }); h.payoutDone = true; h.holdPending = false; });
  });
  bus.on('game:button', (/** @type {any} */ d) => { H.button = d.seat; });
  bus.on('game:tally', (/** @type {any} */ d) => {
    const h = H;
    enqueue('tally', () => playTally(S, { remaining: d.remaining ?? 0, button: () => h.button ?? snap()?.button ?? null }));
  });
  bus.on('net:snap', () => {
    // hold the winnings back from the towers until the coins land (client/pot/payout.js)
    const s = snap();
    if (!H.holdPending || H.payoutDone || !s || (s.ev ?? 0) < H.payoutN) return;
    H.holdPending = false;
    const won = new Set();
    for (const e of store.log) if (e.n === H.payoutN && e.e === 'payout') for (const p of e.d.pots ?? []) for (const w of p.winners ?? []) won.add(w);
    for (const w of won) holds.hold(w, gains(H.pre[w], s.seats?.[w]?.towers));
    S.coins()?.refresh?.();
  });

  // ── the end: the replay, then the settle-up ───────────────────────────────────────────
  const settleUi = createSettleUi({ stage, store, cfg: B3, emit: S.emit, say: S.say, sound: S.sound, reduced, host: stage.els?.float ?? document.body });
  // the server shows the settle-up 10 s after the end: hurry the last hand's ending so the replay gets its time
  bus.on('game:end', () => { skipAhead(); enqueue('replay', () => settleUi.replay()); });
  bus.on('game:settle', (/** @type {any} */ d) => { settleUi.settle(d.settle); });
  const late = () => { const s = snap(); if (s?.state === 'end' && s.settle && !settleUi.state().screen) settleUi.settle(s.settle, { now: true }); };
  bus.on('net:welcome', late);
  bus.on('game:newGame', () => { skipAhead(); settleUi.close(); });
  late();

  // ── the host's Force hold on the Cash out bar ─────────────────────────────────────────
  const force = createForce({ stage, store, cfg: B3, emit: S.emit, host: stage.els?.float ?? document.body });

  Object.assign(debug, {
    S, gild, settleUi, force,
    phase: () => phase,
    busy: () => pending > 0,
    history: () => history.slice(),
    debossLog: () => debossLog.slice(),
    holds: () => holds.state(),
    hand: () => ({ ...H, pre: undefined }),
    skipAhead,
  });
}
