// @ts-check
// Lane A4's entry, imported by client/main.js (global-rules.md "Working in parallel"). Owned by lane A4.
// `start(app)` runs once the table stage exists; `app` = {stage, store, bus, vc, query, config} (client/main.js).
//
// What it wires (a4-table.md items 8 and 9):
//   __vc.pot            the Pot's handles and effects (+ __vc.pot.fire(name) for screenshots)
//   __vc.game.anchors   every seat's anchors (shared/layout.js), __vc.game.layout is the stage's
//   towers & pedestals  drawn from each snapshot (coins per seat; holdings on the plate; the token
//                       gone once that seat is all in)
//   presence            your fingertip goes out as `presence:move` (canonical frame); the other
//                       seats' cursors drive their gauntlets (table/others.js)
//   ?bots=N&seats=N     with no server and no fake feed: N bot seats wander their wedges (cursor
//                       messages through the store, as a server would send them) and every seat
//                       gets the default buy-in's towers, so the full table can be seen and measured
import * as THREE from 'three';
import { createOthers, toCanonical } from '../table/others.js';
import { createAnimator } from '../fx/animator.js';
import { createReactions } from '../table/react.js';
import { BUY_INS, DEFAULT_BUY_IN, KNUTS } from '../../shared/config.js';
import { toTable } from '../../shared/layout.js';
import { emit } from '../kit/bus.js';
import { presence as netPresence } from '../net/presence.js';
import { encode } from '../../shared/protocol.js';
import { clock } from '../kit/util/clock.js';
import A4 from '../config/a4.js';
import debug from '../debug/a4.js';

/** @param {{G: number, S: number, K: number}} c */
const knutsOf = c => (c?.G ?? 0) * KNUTS.G + (c?.S ?? 0) * KNUTS.S + (c?.K ?? 0) * KNUTS.K;

/** @param {any} app */
export function start(app) {
  const stage = app.stage;
  if (!stage) return;
  const V = /** @type {any} */ (app.vc);
  const q = /** @type {URLSearchParams} */ (app.query);
  const store = app.store;
  const pot = stage.pot, table = stage.table;
  const anim = createAnimator(stage.ctx);

  // ── __vc ────────────────────────────────────────────────────────────────────────────────
  V.pot = Object.assign(pot, { fire: (/** @type {string} */ name, /** @type {any[]} */ ...args) => debug.fire(name, ...args) });
  V.game.anchors = (/** @type {number} */ seat) => stage.layout().seats[seat ?? stage.layout().you] ?? null;
  V.table = table;

  // ── towers and pedestals from the snapshot ──────────────────────────────────────────────
  /** @type {string[]} */ const lastTowers = [];
  const fromSnap = () => {
    const s = store.snap;
    if (!s?.seats) return;
    const L = stage.layout();
    s.seats.forEach((/** @type {any} */ seat, /** @type {number} */ i) => {
      if (!seat || i >= L.n) return;
      const key = JSON.stringify(seat.towers ?? null) + seat.allIn + '|' + (seat.name ?? '');
      if (lastTowers[i] === key) return;
      lastTowers[i] = key;
      if (seat.towers) table.towers.set(i, seat.towers);
      table.pedestal.set(i, { knuts: knutsOf(seat.towers), token: !seat.allIn, name: seat.name ?? '' });
    });
    others.colours(s.seats);
  };
  // presence through __vc (lane A2 sets it in its start, which runs before ours): bus only, no import
  const presence = { sample: (/** @type {number} */ now) => V.presence?.sample(now) ?? [],
    // WP-09 item 130: whether a seat is away, and how long it has been quiet
    away: (/** @type {number} */ seat) => !!V.presence?.away?.(seat), quietFor: (/** @type {number} */ seat) => V.presence?.quietFor?.(seat) ?? 0 };
  const others = createOthers({ ctx: stage.ctx, presence, store, anim });
  store.on('net:snap', () => { lastTowers.length = 0; fromSnap(); });

  // ── physical reactions: hover, press and hand hits (checker stage 3 item 24) ─────────────
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const react = createReactions({ stage, table, pot, others, anim, reduced });
  V.table.react = react;
  V.table.others = others; // WP-09 item 130: tests read the remote hands' away state

  // ── your pointer out to presence (canonical frame; presence throttles to 15 a second) ────
  // Only real input sends: the fingertip is followed for `settleMs` after the last pointer / key
  // event (so the glide's end goes out), then the gauntlet's idle bob is ignored and the seat goes
  // quiet for everyone else (checker stage 3, item 8).
  const tipW = new THREE.Vector3(), lastSent = new THREE.Vector3(1e9, 0, 0);
  let lastMode = '', lastInput = -Infinity, lastExtras = '';
  const touched = () => { lastInput = clock.now(); };
  for (const ev of ['pointermove', 'pointerdown', 'pointerup', 'wheel', 'keydown']) window.addEventListener(ev, touched, { passive: true });
  anim.loop(() => {
    if (store.seat === null || store.seat === undefined) return false;
    if (clock.now() - lastInput > A4.presence.settleMs) return false;
    const c = stage.cursor;
    stage.gauntlet.helpers.pointerTip.getWorldPosition(tipW);
    const mode = c.mode;
    // WP-02 contract: curl, palm, phase, lift, su, sv, zoom come from the lanes that own them (presence.addExtra)
    const extras = netPresence.collectExtras(), extrasKey = JSON.stringify(extras);
    if (tipW.distanceToSquared(lastSent) < A4.presence.minMoveCm ** 2 && mode === lastMode && extrasKey === lastExtras) return false;
    lastSent.copy(tipW); lastMode = mode; lastExtras = extrasKey;
    const L = stage.layout();
    const p = toCanonical(L.n, L.you, tipW.x, tipW.y);
    emit('presence:move', { x: p.x, y: p.y, z: tipW.z, pose: 'hover', mode, ...extras });
    return false;
  });

  // ── ?bots=N sandbox (no server, no fake feed) ───────────────────────────────────────────
  const nBots = parseInt(q.get('bots') ?? '', 10);
  if (nBots > 0 && !q.has('fake') && !q.has('table')) sandbox(Math.min(nBots, stage.layout().n - 1));

  /** @param {number} bots */
  function sandbox(bots) {
    const L = stage.layout();
    const coins = BUY_INS.find(b => b.id === DEFAULT_BUY_IN)?.coins ?? { G: 1, S: 15, K: 58 };
    for (let i = 0; i < L.n; i++) { table.towers.set(i, coins); table.pedestal.set(i, { knuts: knutsOf(coins), token: true }); }
    const seats = Array.from({ length: bots }, (_, k) => (L.you + 1 + k) % L.n);
    emit('a4:bots', { seats });
    const B = A4.bots;
    const tick = () => {
      const t = clock.now(), L2 = stage.layout();
      const cursors = seats.filter(s => s < L2.n).map(s => {
        // wander round the seat's installation (canonical frame: drawn with you = 0)
        const a = -Math.PI / 2 - s * 2 * Math.PI / L2.n;
        const d = 36 + B.wanderCm * Math.sin(t / 900 + s * 1.3);
        const lat = B.wanderCm * 1.2 * Math.sin(t / 650 + s * 2.1);
        const p = toTable(a, d, lat);
        return { seat: s, x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: 4, pose: 'hover', mode: /** @type {'gauntlet'} */ ('gauntlet') };
      });
      store.apply(encode('cursor', { cursors }, 's2c'));
      clock.after(1000 / B.hz, tick);
    };
    tick();
  }

  debug.attach({ stage, pot, table, others, store, sandbox, react });
}
