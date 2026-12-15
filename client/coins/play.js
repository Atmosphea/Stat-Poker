// @ts-check
/**
 * Lane B2: the hand's money on the table (a-b2-money.md). Selecting, holding and throwing coins, the
 * check and fold buttons and the all-in token, the paid coins' motions, change, the other players'
 * coins, washes, lightning, whose turn it is, rebuy, keyboard play. Built on A4's meshes (towers,
 * pedestals, buttons, reactions) and the kit's gauntlet; the rules stay on the server.
 *
 * Everything funnels through three small ideas:
 *   • the TOWER VIEW: what a tower shows = the snapshot's towers + coins about to leave − coins on their
 *     way back − coins selected or thrown (they stand on the table, the server still counts them as yours);
 *   • the FIELD (coins/field.js): every loose coin, at rest or in flight; resting coins snap to 1 mm / 1°
 *     and are the same on every client (deterministic spots for paid coins, sent positions for thrown ones);
 *   • the SETTLE: when the server says `action` / `ante` / `change`, coins are reconciled against what was
 *     thrown and the rest glides, blends or flies out of the towers.
 */
import * as THREE from 'three';
import { TABLE, TIMING, KNUTS, BUY_INS, ROUND2, ROUND3 } from '../../shared/config.js';
import { toTable, fromTable, matOf } from '../../shared/layout.js';
import { toView, toCanonical } from '../table/others.js';
import { wash, foldFill } from '../materials/index.js';
import { createField } from './field.js';
import { createUi } from './ui.js';
import { createTurn } from '../table/turn.js';
import { createPaper } from '../ui/paper.js';
import { h as el } from '../ui/dom.js';
import { engine } from '../kit/audio/index.js';
import { clock } from '../kit/util/clock.js';
import B2 from '../config/b2.js';
import R2C from '../config/r2c.js';
import { presence } from '../net/presence.js';
import { createCountPunch } from '../table/count-punch.js';
import { mainLabel, mainState } from '../table/buttons.js';
import {
  KINDS, THICK, DIAM, zero, plus, minus, count, countKinds, coinId, kindOfId, selectCount, pinchGap, wristDip,
  throwVelocity, clickMotion, checkPlan, previewPay, reconcile, valueOf, coinsValue, format, round1,
} from './logic.js';

/** @typedef {'G'|'S'|'K'} Kind */
const D2R = Math.PI / 180;
const NAMES = /** @type {Record<Kind, [string, string]>} */ ({ G: ['Galleon', 'Galleons'], S: ['Sickle', 'Sickles'], K: ['Knut', 'Knuts'] });
const hash = (/** @type {number} */ a, /** @type {number} */ b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

/** @param {any} app */
export function start(app) {
  const stage = app.stage;
  if (!stage) return;
  const store = app.store, bus = app.bus, V = /** @type {any} */ (app.vc);
  const ctx = stage.ctx, table = stage.table, pot = stage.pot;
  const three = stage.three;
  const camera = three.camera, dom = three.renderer?.domElement ?? null;
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const layout = () => stage.layout();
  const me = () => layout().you;
  const nSeats = () => layout().n;
  const react = () => V.table?.react;

  // ── parts ───────────────────────────────────────────────────────────────────────────────
  const field = createField({ ctx, table, root: table.root, layout, wake: ctx.wake, live: !!ctx.renderer });
  const turn = createTurn({ ctx, root: table.root, layout, reduced });
  const ui = createUi(stage.els.float);
  const punch = createCountPunch({ ctx, pot, bus });
  bus.on('show:tally', (/** @type {any} */ d) => punch.tally(d.remaining ?? 0, 1600 * 0.75));
  const emit = bus.emit;

  // ── state ───────────────────────────────────────────────────────────────────────────────
  const S = {
    /** input switched on by tests / the sandbox even when the snapshot says it is not your turn to bet */
    force: false,
    /** current selection on a tower: {tower, kind, avail, n, press, maxDown, from: table-cm tower pos, top: tower top z[]} */
    sel: /** @type {any} */ (null),
    /** a staged coin being carried back: the entry removed from the field while held */
    carry: /** @type {any} */ (null),
    /** the all-in token: 'pedestal' | 'held' | 'thrown' */
    token: /** @type {'pedestal'|'held'|'thrown'} */ ('pedestal'),
    tokenAt: /** @type {{x: number, y: number} | null} */ (null),
    counter: 0,
    hand: 0,
    paid: /** @type {number[]} */ (Array(8).fill(0)),
    samples: /** @type {{t: number, x: number, y: number}[]} */ ([]),
    press: /** @type {any} */ (null),
    foldAt: /** @type {number | null} */ (null),
    foldSeat: -1,
    lastClickK: 0,
    sendTimer: /** @type {any} */ (null),
    lastSent: '',
    rebuy: /** @type {any} */ (null),
    clearTimer: /** @type {any} */ (null),
    queued: /** @type {{n: number, fn: () => void}[]} */ ([]),
    gap: 0, dip: 0, holdW: 0, gapWant: 0, dipWant: 0,
    lastTurnSeat: /** @type {number | null} */ (null),
    shown: /** @type {string[]} */ ([]),
    pot: 0,
    focusTower: 0, keyCount: 0,
    keyHold: /** @type {any} */ (null),
    /** WP-02 items 49–51: coins lifted off a tower, following the hand until the next click */
    hold: /** @type {any} */ (null),
    /** WP-02 item 29: coins lifted on ANOTHER seat's tower (up and down only) */
    reach: /** @type {any} */ (null),
    playTimers: /** @type {Map<number, any>} */ (new Map()),
  };
  /** WP-02: what other seats hold or have lifted, per seat: {kind, n, owner, since} (display only) @type {Map<number, any>} */
  const remoteHold = new Map();
  /** coins about to leave / on their way back / selected, per seat (the tower view's inputs) */
  const leave = Array.from({ length: 8 }, zero), arrive = Array.from({ length: 8 }, zero);
  /** fix wave 3 item 8: a seat's buy-in coins that have not hopped onto its bank yet (ui/votes.js drops them tower by tower) */
  const incoming = Array.from({ length: 8 }, zero);
  const selCoins = zero();

  // ── geometry helpers ────────────────────────────────────────────────────────────────────
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), hit = new THREE.Vector3(), tipW = new THREE.Vector3();
  /** a client point → the table plane (z = 0), table cm @param {number} cx @param {number} cy @param {number} [z] */
  function planePoint(cx, cy, z = 0) {
    if (!dom || !camera) return null;
    const rc = dom.getBoundingClientRect();
    ndc.set((cx - rc.left) / rc.width * 2 - 1, -((cy - rc.top) / rc.height) * 2 + 1);
    camera.updateMatrixWorld();
    ray.setFromCamera(ndc, camera);
    plane.constant = -z;
    return ray.ray.intersectPlane(plane, hit) ? { x: hit.x, y: hit.y } : null;
  }
  const tip = () => { const h = stage.gauntlet?.helpers?.pointerTip; if (!h) return null; h.getWorldPosition(tipW); return tipW; };
  const toCanon = (/** @type {number} */ x, /** @type {number} */ y) => toCanonical(nSeats(), me(), x, y);
  const fromCanon = (/** @type {number} */ x, /** @type {number} */ y) => toView(nSeats(), me(), x, y);
  const seatSnap = (/** @type {number} */ i) => store.snap?.seats?.[i] ?? null;
  const nameOf = (/** @type {number} */ i) => seatSnap(i)?.name ?? `Seat ${i + 1}`;
  const centreOf = (/** @type {{x: number, y: number}} */ c) => ({ x: c.x, y: c.y });
  const coinsText = (/** @type {Coins} */ c) => KINDS.filter(k => c[k] > 0).map(k => `${c[k]} ${NAMES[k][c[k] === 1 ? 0 : 1]}`).join(', ') || 'no coins';
  /** @typedef {{G: number, S: number, K: number}} Coins */

  const canBet = () => {
    if (S.force) return true;
    const s = store.snap, m = seatSnap(me());
    return !!s && s.state === 'hand' && s.step === 'bet' && !!m && m.inHand && !m.folded && !m.allIn;
  };
  /**
   * Round 3 item 95: coins thrown onto your mat are staged whenever you are still in the hand (your turn or not, the
   * draw included); the main button confirms them on your turn. Outside a hand a throw is play (it glides home).
   */
  const canStage = () => {
    if (S.force) return true;
    const s = store.snap, m = seatSnap(me());
    return !!s && s.state === 'hand' && (s.step === 'bet' || s.step === 'draw') && !!m && m.inHand && !m.folded && !m.allIn;
  };
  const myTurn = () => (S.force && !store.snap) || (store.snap?.state === 'hand' && store.snap.step === 'bet' && store.snap.turn === me());

  // ── the tower view ──────────────────────────────────────────────────────────────────────
  /** @param {number} seat @returns {Coins} what is set aside from the snapshot's towers */
  function aside(seat) {
    const t = countKinds(field.ofSeat(seat).filter(e => e.thrown || e.play || e.ante));
    const sel = seat === me() ? selCoins : zero();
    // WP-02: coins another seat has lifted off this seat's tower are not on it for the moment
    const lifted = zero();
    for (const h of remoteHold.values()) if (h.owner === seat && h.n > 0) lifted[/** @type {Kind} */ (h.kind)] += h.n;
    if (S.reach && S.reach.seat === seat && S.reach.n > 0) lifted[/** @type {Kind} */ (S.reach.kind)] += S.reach.n;
    return plus(plus(plus(plus(sel, t), arrive[seat]), lifted), incoming[seat]);
  }
  /** the coins a seat's towers should show now @param {number} seat @returns {Coins | null} */
  function shownFor(seat) {
    const sn = seatSnap(seat);
    if (!sn?.towers) return null;
    const r = minus(plus(sn.towers, leave[seat]), aside(seat));
    return r;
  }
  const lastShown = /** @type {string[]} */ ([]);
  /** @param {number} seat @param {boolean} [force] */
  function refreshSeat(seat, force = false) {
    const c = shownFor(seat);
    if (!c || seat >= nSeats()) return;
    const key = `${c.G},${c.S},${c.K},${S.token}`;
    const sn = seatSnap(seat);
    const tokenOn = seat === me() ? (S.token === 'pedestal' && !sn?.allIn) : !sn?.allIn;
    const k2 = key + tokenOn;
    if (!force && lastShown[seat] === k2) return;
    const before = lastShown[seat];
    lastShown[seat] = k2;
    table.towers.set(seat, c);
    table.pedestal.set(seat, { knuts: valueOf(sn?.towers), token: tokenOn });
    void before;
  }
  const refreshAll = (force = false) => { for (let i = 0; i < nSeats(); i++) refreshSeat(i, force); };

  /** the top of seat's tower of this kind (table cm, z up): the last tower of the kind @param {number} seat @param {Kind} kind */
  function towerTop(seat, kind) {
    const list = table.towers.list(seat);
    let t = null;
    for (const x of list) if (x.kind === kind) t = x;
    if (!t) t = list[0] ?? null;
    if (!t) { const s = layout().seats[seat]?.towers?.[0]; return s ? { x: s.x, y: s.y, z: 0.2 } : { x: 0, y: 0, z: 0.2 }; }
    return { x: t.x, y: t.y, z: (THICK[kind] + 0.036) * t.count };
  }

  // ── sound ───────────────────────────────────────────────────────────────────────────────
  const screenPan = (/** @type {number} */ x, /** @type {number} */ y) => { const p = ctx.project(x, y, 0); const v = (p.x / Math.max(1, innerWidth) - 0.5) * 1.4; return Number.isFinite(v) ? Math.max(-0.6, Math.min(0.6, v)) : 0; };
  let landGate = 0;
  const play = (/** @type {string} */ name, /** @type {any} */ o = {}) => { try { engine.play(name, o); } catch { /* sound is never fatal */ } };
  bus.on('coins:select', (/** @type {any} */ d) => play('coin.select', { pan: d.pan ?? 0, semis: Math.min(B2.sound.selectSemisMax, (d.n ?? 1) * B2.sound.selectSemisPerCoin) }));
  bus.on('coins:glide', (/** @type {any} */ d) => play('coin.glide', { pan: d.pan ?? 0 }));
  bus.on('coins:fling', (/** @type {any} */ d) => play('coin.fling', { pan: Number.isFinite(d.pan) ? d.pan : 0 }));
  bus.on('lightning', () => play('lightning', {}));
  bus.on('coins:land', (/** @type {any} */ d) => {
    const t = performance.now();
    if (t - landGate < 1000 / B2.sound.landPerSecond) return;
    landGate = t;
    bus.emit('coin:land', { contact: d.contact ?? 1, pan: Number.isFinite(d.pan) ? d.pan : 0 });
  });

  // ── resting coins: landing sounds and sending your positions ───────────────────────────
  field.onRest(e => {
    emit('coins:land', { seat: e.seat, kind: e.kind, contact: e.phys ? 1 : 0.7, pan: screenPan(e.x, e.y) });
    if (e.play) playRested(e);
    else if (e.seat === me()) { if (e.thrown && homeRule(e)) return; scheduleSend(); }
    stageSync();
  });
  /**
   * Round 3 item 95: where a staged coin of yours may rest. In your bank mat it restacks (back on your towers); outside
   * your own mat (another seat's mat, the inner circle, off the cloth) it slides back onto your mat, outside the inner
   * circle. Returns true when it acted. @param {any} e
   */
  function homeRule(e) {
    const L = layout(), A = L.seats[me()]; if (!A) return false;
    if (A.bank?.contains?.(e.x, e.y)) {
      field.remove(e.key);
      emit('coins:take-back', { seat: me(), n: 1 }); emit('coin:hop', { pan: screenPan(e.x, e.y) });
      refreshSeat(me()); updateCheckLabel(); scheduleSend();
      return true;
    }
    const M = matOf(L.n, me(), L.you);
    if (M.contains(e.x, e.y)) return false;
    const to = matHome(M, A, e);
    field.move(e, { to, ms: reduced ? 1 : Math.min(900, 260 + Math.hypot(to.x - e.x, to.y - e.y) * 9), arc: 0.4, spin: 0.8, ease: 'inOut' });
    emit('coins:slide-home', { seat: me(), from: { x: round1(e.x), y: round1(e.y) }, to: { x: round1(to.x), y: round1(to.y) } });
    return true;
  }
  /** the nearest good spot on your mat for a coin outside it: along the line to your mat's middle, well inside @param {any} M @param {any} A @param {any} e */
  function matHome(M, A, e) {
    const c = A.check, k = 0.8, T = { x: c.x * k, y: c.y * k };
    const T2 = M.contains(T.x, T.y) ? T : { x: c.x * 0.9, y: c.y * 0.9 };
    const r = DIAM[/** @type {Kind} */ (e.kind)] / 2 + 0.6;
    for (let i = 1; i <= 60; i++) {
      const f = i / 60, x = e.x + (T2.x - e.x) * f, y = e.y + (T2.y - e.y) * f;
      if (M.contains(x, y) && M.contains(x + r, y) && M.contains(x - r, y) && M.contains(x, y + r) && M.contains(x, y - r)) {
        const g = Math.min(1, f + 0.08);
        return { x: e.x + (T2.x - e.x) * g, y: e.y + (T2.y - e.y) * g };
      }
    }
    return T2;
  }
  // ── round 3 item 95: the staged total, live while coins move (`stage {amount}`; `coins:staged`) ──────────────
  let stagedSent = -1, stagedShown = -1, stageTimer = /** @type {any} */ (null), stageAt = 0;
  function stageSync() {
    const amount = canStage() ? thrownValue() : 0;
    if (amount !== stagedShown) { stagedShown = amount; emit('coins:staged', { amount }); syncButtons(); }
    if (amount === stagedSent || !store.connected || store.seat === null) return;
    const gap = 1000 / ROUND3.stagePerSecond, wait = Math.max(0, stageAt + gap - performance.now());
    if (stageTimer) return;
    stageTimer = setTimeout(() => { stageTimer = null; flushStage(); }, wait);
  }
  function flushStage() {
    clearTimeout(stageTimer); stageTimer = null;
    const amount = canStage() ? thrownValue() : 0;
    if (amount === stagedSent || !store.connected || store.seat === null) return;
    stagedSent = amount; stageAt = performance.now();
    try { store.send('stage', { amount }); } catch (err) { console.warn('[r3c] stage not sent', err); }
  }
  // ── round 3 items 89, 91, 95: every seat's mat buttons, from the snapshot (everyone sees them) ─────────────────
  function syncButtons() {
    const s = store.snap; if (!s) return;
    for (let i = 0; i < nSeats(); i++) {
      const sn = seatSnap(i), mine = i === me();
      let mode = /** @type {'none'|'turn'|'ante'} */ ('none'), label = 'Check', pulse = false, dim = false;
      if (s.phase === 'bet' && s.turn === i && sn && !sn.folded && !sn.allIn) {
        mode = 'turn';
        const thrown = mine ? thrownValue() : (sn.stagedLive ?? 0);
        // fix wave 3 item 1: the button says what the amount needs and dims while the server would refuse it
        const st = mainState({ mode, toCall: s.toCall ?? 0, minRaise: s.minRaise ?? 1, thrown, stack: valueOf(sn.towers) });
        label = st.label; pulse = st.pulse; dim = !st.legal;
      } else if ((s.phase === 'anteUp' || (s.phase === 'countdown' && s.state === 'countdown' && !sn?.ready)) && sn && sn.connected !== false && sn.picked && !sn.anteIn && !sn.sittingOut && valueOf(sn.towers) > 0) { // WP-08 item 115: also in the 5 s before the draw (the server lets you in)
        mode = 'ante'; label = mainLabel({ mode, ante: s.anteKnuts ?? 0 });
        pulse = true; // WP-09 item 119: no tooltip; the Ante up button breathes gently until it is pressed
      }
      table.buttons.checkLabel(i, label);
      table.buttons.show(i, mode, { pulse, dim });
      // the bank's counter: what is on the towers, less what this seat has staged on its mat (live)
      const staged = mine ? (canStage() ? thrownValue() : 0) : (sn?.stagedLive ?? 0);
      const anteOut = valueOf(countKinds(field.ofSeat(i).filter(e => e.ante)));
      table.bank?.set(i, sn && sn.towers ? Math.max(0, valueOf(sn.towers) - (s.state === 'hand' ? staged : 0) - anteOut) : null);
    }
    for (let i = nSeats(); i < 8; i++) { table.buttons.show(i, 'none'); table.bank?.set(i, null); }
  }
  bus.on('game:stage', () => syncButtons());
  bus.on('game:antedUp', () => syncButtons());
  function scheduleSend() {
    clearTimeout(S.sendTimer);
    S.sendTimer = setTimeout(sendCoins, B2.rest.sendDebounceMs);
  }
  /** the list of your loose coins at rest, in the wire's frame (1 mm, 1°) */
  function myCoinList() {
    return field.ofSeat(me()).filter(e => !e.mover && !e.phys && !e.hidden && !e.play && !e.ante).slice(0, 200).map(e => {
      const c = toCanon(e.x, e.y);
      const a = ((e.rot * 180 / Math.PI + (me() * 360 / nSeats())) % 360 + 360) % 360; // canonical angle: the view is turned by you × 360° ÷ n
      return { id: e.id, x: round1(c.x), y: round1(c.y), a: Math.round(a) % 360 };
    });
  }
  function sendCoins() {
    if (!store.connected || store.seat === null) return;
    if (field.ofSeat(me()).some(e => e.phys || e.mover)) { scheduleSend(); return; }
    const coins = myCoinList();
    const key = JSON.stringify(coins);
    if (key === S.lastSent) return;
    S.lastSent = key;
    try { store.send('coins', { coins }); emit('coins:rest', { seat: me(), n: coins.length }); } catch (e) { console.warn('[b2] coins not sent', e); }
  }
  /** another seat's resting coins @param {number} seat @param {{id: string, x: number, y: number, a: number}[]} list */
  function applyCoins(seat, list) {
    if (seat === me() || seat < 0 || seat >= nSeats()) return;
    const ids = new Set();
    for (const it of list) {
      const kind = kindOfId(it.id);
      if (!kind) continue;
      ids.add(it.id);
      const key = `${seat}:${it.id}`;
      const v = fromCanon(it.x, it.y);
      const rot = (it.a - (me() * 360 / nSeats())) * D2R; // back out of the canonical frame into this view
      const have = field.get(key);
      if (have) {
        if (have.mover || have.phys) continue;
        if (Math.hypot(have.x - v.x, have.y - v.y) > 0.12) { have.thrown = have.thrown ?? false; field.move(have, { to: v, ms: 220, rot, ease: 'out' }); }
        else { have.x = v.x; have.y = v.y; have.rot = rot; field.touch(have); }
        continue;
      }
      const paid = /p\d/.test(it.id);
      const e = field.add({ key, seat, id: it.id, kind, x: v.x, y: v.y, z: B2.rest.dropFromCm, rot, thrown: !paid, tint: !paid });
      field.move(e, { to: v, ms: reduced ? 1 : B2.rest.dropMs, rot, ease: 'out' });
    }
    // thrown coins the sender no longer has on the table: gone (paid coins are the settle's business)
    for (const e of field.ofSeat(seat)) if (e.thrown && !ids.has(e.id) && !e.mover && !e.phys) field.remove(e.key);
    refreshSeat(seat);
  }

  // ── selecting, holding and throwing (table.md "Coins, towers and the check button") ───────
  const towerList = () => table.towers.list(me());
  /** the table-plane point under a pointer event @param {PointerEvent | MouseEvent} e */
  const pointerAt = e => planePoint(e.clientX, e.clientY);

  /**
   * The tower under a pointer: the one whose standing column (foot to top coin) the pointer's ray passes
   * closest to, within its reach. The plane point alone would miss a tall tower by the height's shadow.
   * @param {number} cx @param {number} cy @returns {any}
   */
  function towerAt(cx, cy) {
    if (!dom || !camera) return null;
    const rc = dom.getBoundingClientRect();
    ndc.set((cx - rc.left) / rc.width * 2 - 1, -((cy - rc.top) / rc.height) * 2 + 1);
    camera.updateMatrixWorld(); ray.setFromCamera(ndc, camera);
    let best = null, bd = 1e9;
    towerList().forEach((/** @type {any} */ t, /** @type {number} */ i) => {
      if (t.count <= 0) return;
      const h = (THICK[/** @type {Kind} */ (t.kind)] + 0.036) * t.count, reach = DIAM[/** @type {Kind} */ (t.kind)] / 2 + 0.5; // WP-02 48: the coins are bigger, so is the grab
      for (let k = 0; k <= 4; k++) {
        const d = Math.sqrt(ray.ray.distanceSqToPoint(tipV.set(t.x, t.y, h * k / 4)));
        if (d < reach && d < bd) { bd = d; best = { ...t, index: i }; }
      }
    });
    return best;
  }
  const tipV = new THREE.Vector3();
  /**
   * WP-09 item 124: the coin of yours lying on the table under the pointer, found along the pointer's ray (a tall stack's
   * top is far from the plane point under it), among `list`. @param {number} cx @param {number} cy @param {any[]} list
   */
  function coinAt(cx, cy, list) {
    if (!dom || !camera || !list.length) return null;
    const rc = dom.getBoundingClientRect();
    ndc.set((cx - rc.left) / rc.width * 2 - 1, -((cy - rc.top) / rc.height) * 2 + 1);
    camera.updateMatrixWorld(); ray.setFromCamera(ndc, camera);
    let best = null, bd = 1e9;
    for (const c of list) {
      const z = field.heightOf(c.key) ?? THICK[/** @type {Kind} */ (c.kind)] / 2;
      const d = Math.sqrt(ray.ray.distanceSqToPoint(tipV.set(c.x, c.y, z)));
      if (d < DIAM[/** @type {Kind} */ (c.kind)] / 2 + 0.6 && d < bd) { bd = d; best = c; }
    }
    return best;
  }
  const downDir = () => { const a = layout().angles[me()]; return { x: Math.cos(a), y: Math.sin(a) }; };

  function startSelect(/** @type {any} */ t, /** @type {{x: number, y: number}} */ p) {
    S.sel = { tower: t.index, kind: t.kind, avail: t.count, n: 0, maxDown: 0, press: { x: p.x, y: p.y }, at: { x: t.x, y: t.y }, hasFocus: true };
  }
  function updateSelect(/** @type {{x: number, y: number}} */ p) {
    const s = S.sel; if (!s) return;
    const dd = downDir();
    const down = (p.x - s.press.x) * dd.x + (p.y - s.press.y) * dd.y;
    s.maxDown = Math.max(s.maxDown, down);
    const n = selectCount(s.maxDown, s.avail);
    if (n !== s.n) {
      const up = n > s.n;
      for (let i = s.n; up ? i < n : i > n; up ? i++ : i--) emit('coins:select', { seat: me(), kind: s.kind, n: up ? i + 1 : i, pan: screenPan(s.at.x, s.at.y) });
      s.n = n;
      selCoins.G = selCoins.S = selCoins.K = 0; selCoins[/** @type {Kind} */ (s.kind)] = n;
      refreshSeat(me());
    }
    drawSelection();
  }
  /** the clear coins: still on the tower while you press, carried once the hand moves off it */
  function drawSelection() {
    const s = S.sel;
    if (!s || s.n <= 0) { field.setGhost([]); S.holdW = 0; return; }
    const t0 = tip(), kind = /** @type {Kind} */ (s.kind), th = THICK[kind] + 0.036;
    const list = [];
    const pointer = S.samples[S.samples.length - 1];
    const hx = t0 ? t0.x : pointer?.x ?? s.at.x, hy = t0 ? t0.y : pointer?.y ?? s.at.y;
    const holdZ = Math.max(1.0, (t0 ? t0.z : 3.2) - B2.select.holdLiftCm * 0.5);
    const d = Math.hypot(hx - s.at.x, hy - s.at.y), c = Math.min(1, Math.max(0, (d - 1.2) / 3)), k = c * c * (3 - 2 * c);
    for (let i = 0; i < s.n; i++) {
      const j = s.avail - 1 - i;
      const tx = s.at.x, ty = s.at.y, tz = th * j + th / 2;
      list.push({ kind, x: tx + (hx - tx) * k, y: ty + (hy - ty) * k, z: tz + (holdZ + (s.n - 1 - i) * th - tz) * k });
    }
    field.setGhost(list);
    const coinsSel = Array.from({ length: s.n }, () => ({ kind }));
    S.gapWant = pinchGap(coinsSel); S.dipWant = wristDip(s.n); S.holdW = 1;
    emit('coins:hold', { seat: me(), n: s.n, gapCm: +S.gapWant.toFixed(2), dipDeg: +S.dipWant.toFixed(1) });
  }
  function clearSelection() {
    S.sel = null; selCoins.G = selCoins.S = selCoins.K = 0;
    field.setGhost([]); S.holdW = 0; S.gapWant = 0; S.dipWant = 0;
    refreshSeat(me());
  }
  /** release: throw with the pointer's momentum, or put the coins back @param {{x: number, y: number} | null} p */
  function releaseSelect(p) {
    const s = S.sel; if (!s) return;
    const now = performance.now();
    const v = throwVelocity(S.samples, now, TIMING.throwWindowMs, TABLE.throwMaxCmPerS);
    const t0 = tip();
    const near = p ? Math.hypot(p.x - s.at.x, p.y - s.at.y) < 2.8 : true;
    if (s.n <= 0 || (near && v.speed < B2.throw.setDownBelowCmS)) { clearSelection(); return; }
    const kind = /** @type {Kind} */ (s.kind), th = THICK[kind] + 0.05;
    const hx = t0 ? t0.x : (p?.x ?? s.at.x), hy = t0 ? t0.y : (p?.y ?? s.at.y);
    const z0 = Math.min(4.2, Math.max(1.5, (t0 ? t0.z : 3) - 0.8));
    const perp = v.speed > 1 ? { x: -v.vy / v.speed, y: v.vx / v.speed } : { x: 1, y: 0 };
    const sp = v.speed < B2.throw.setDownBelowCmS ? 0 : 1;
    /** @type {any[]} */ const made = [];
    for (let i = 0; i < s.n; i++) {
      const id = coinId(kind, ++S.counter);
      const side = ((i % 3) - 1) * B2.throw.fanCm * 0.5;
      const e = field.add({ key: `${me()}:${id}`, seat: me(), id, kind, x: hx + perp.x * side, y: hy + perp.y * side, z: z0 + i * th, rot: hash(S.counter, 3) * 6.28, thrown: true, tint: true });
      made.push(e);
    }
    selCoins.G = selCoins.S = selCoins.K = 0;
    S.sel = null; field.setGhost([]); S.holdW = 0; S.gapWant = 0; S.dipWant = 0;
    made.forEach((e, i) => {
      const r = hash(e.rot, i + 5);
      field.launch(e, { vx: v.vx * sp * (0.96 + r * 0.08), vy: v.vy * sp * (0.96 + r * 0.08), vz: 8 + r * 10, spin: (r - 0.5) * 2 * B2.throw.spinRadS, tilt: [(hash(i, 9) - 0.5) * 2 * B2.throw.tiltDeg * D2R, (hash(i, 11) - 0.5) * 2 * B2.throw.tiltDeg * D2R] });
    });
    refreshSeat(me());
    emit('coins:throw', { seat: me(), n: made.length, speed: +v.speed.toFixed(1) });
    updateCheckLabel();
    react()?.hit?.({ x: hx, y: hy, z: 1 }, { x: v.vx * 0.3, y: v.vy * 0.3, z: 0 });
  }

  // ── WP-02 items 49–51: lift coins, carry them, drop them with the hand's momentum ─────────────
  const liftValue = () => (S.hold ? Math.min(1, S.hold.n / 10) : 0);
  presence.addExtra('r2c', () => ({ lift: liftValue() }));
  /** send a lift / drop to everyone (display only; the server rate-limits it) @param {any} body */
  function sendLift(body) {
    if (!store.connected || store.seat === null) return;
    try { store.send('lift', body); } catch (e) { console.warn('[r2c] lift not sent', e); }
  }
  /** play coins (out of turn) are never a bet */
  const betNow = () => canStage();

  /** release after a drag down a tower: the coins lift and follow the hand (WP-02 50, 51) @param {{x: number, y: number} | null} p */
  function enterHold(p) {
    const s = S.sel; if (!s) return;
    const n = Math.max(1, s.n || 1); // a plain click lifts one
    const t0 = tip();
    S.hold = { kind: s.kind, n: Math.min(n, s.avail), avail: s.avail, from: { x: s.at.x, y: s.at.y }, x: t0 ? t0.x : s.at.x, y: t0 ? t0.y : s.at.y, vx: 0, vy: 0, since: performance.now() };
    if (s.n <= 0) { selCoins.G = selCoins.S = selCoins.K = 0; selCoins[/** @type {Kind} */ (s.kind)] = S.hold.n; emit('coins:select', { seat: me(), kind: s.kind, n: 1, pan: screenPan(s.at.x, s.at.y) }); }
    S.sel = null;
    sendLift({ tower: s.kind, n: S.hold.n, on: true, owner: me() });
    emit('coins:lift', { seat: me(), tower: s.kind, n: S.hold.n });
    emit('coin:hop', { pan: screenPan(s.at.x, s.at.y) });
    refreshSeat(me());
    void p;
    ui.say(`${S.hold.n} ${NAMES[/** @type {Kind} */ (S.hold.kind)][S.hold.n === 1 ? 0 : 1]} lifted. Click to drop them, or click the tower to put them back.`);
  }
  /** the held stack follows the fingertip on a soft spring, every frame @param {number} dtMs */
  function holdFrame(dtMs) {
    const h = S.hold; if (!h) return;
    const pt = S.samples[S.samples.length - 1], t0 = gauntletMode() || !pt ? tip() : { x: pt.x, y: pt.y, z: 3 }, dt = Math.min(0.05, dtMs / 1000);
    const w = 2 * Math.PI * R2C.lift.hz, k = w * w, c = 2 * R2C.lift.zeta * w;
    const tx = t0 ? t0.x : h.x, ty = t0 ? t0.y : h.y;
    h.vx += (-k * (h.x - tx) - c * h.vx) * dt; h.vy += (-k * (h.y - ty) - c * h.vy) * dt;
    h.x += h.vx * dt; h.y += h.vy * dt;
    const th = THICK[/** @type {Kind} */ (h.kind)] + 0.036, z0 = Math.max(ROUND2.liftHeightCm * 0.5, (t0 ? t0.z : ROUND2.liftHeightCm) - 0.8);
    const list = [];
    for (let i = 0; i < h.n; i++) {
      const sway = i * 0.0045; // a loose stack leans back from the motion
      list.push({ kind: h.kind, x: h.x - h.vx * sway, y: h.y - h.vy * sway, z: z0 + i * th, rot: (hash(i, 3) - 0.5) * 0.5 });
    }
    field.setGhost(list);
    S.gapWant = pinchGap(Array.from({ length: h.n }, () => ({ kind: /** @type {Kind} */ (h.kind) }))); S.dipWant = wristDip(h.n); S.holdW = 1;
    ctx.wake('r2c:hold');
  }
  function clearHold() {
    S.hold = null; selCoins.G = selCoins.S = selCoins.K = 0;
    field.setGhost([]); S.holdW = 0; S.gapWant = 0; S.dipWant = 0;
    refreshSeat(me());
  }
  /** put the lifted coins back on their tower */
  function putBackHold() {
    const h = S.hold; if (!h) return;
    emit('coins:take-back', { seat: me(), n: h.n });
    emit('coin:hop', { pan: screenPan(h.from.x, h.from.y) });
    emit('coins:land', { seat: me(), kind: h.kind, contact: 0.8 });
    sendLift({ tower: h.kind, n: 0, on: false, owner: me(), x: 0, y: 0 });
    clearHold();
  }
  /**
   * Drop the lifted coins where the hand is, carrying its momentum. No momentum: they fall as a 3D stack.
   * In your betting turn they are thrown coins (staged, counted by Check); out of turn they are play (WP-02 49).
   * @param {{x: number, y: number} | null} p
   */
  function dropHold(p) {
    const h = S.hold; if (!h) return;
    const v = throwVelocity(S.samples, performance.now(), TIMING.throwWindowMs, TABLE.throwMaxCmPerS);
    const t0 = gauntletMode() ? tip() : (p ? { x: p.x, y: p.y, z: 3 } : null);
    const hx = t0 ? t0.x : (p?.x ?? h.x), hy = t0 ? t0.y : (p?.y ?? h.y);
    // back on a tower of its own kind (or any of yours when it is slow): put back
    const onTower = towerList().some((/** @type {any} */ t) => Math.hypot(t.x - hx, t.y - hy) < DIAM[/** @type {Kind} */ (t.kind)] / 2 + 0.8);
    if (onTower && v.speed < ROUND2.dropStackBelowCmPerS * 2) { putBackHold(); return; }
    const bet = betNow();
    const z0 = Math.min(5.5, Math.max(1.6, (t0 ? t0.z : 3) - 0.6));
    const made = dropCoins(me(), h.kind, h.n, hx, hy, z0, v, bet ? 'bet' : 'play');
    selCoins.G = selCoins.S = selCoins.K = 0;
    const c = toCanon(hx, hy), cv = toCanon(v.vx, v.vy);
    sendLift({ tower: h.kind, n: h.n, on: false, owner: me(), vx: Math.round(cv.x), vy: Math.round(cv.y), x: round1(c.x), y: round1(c.y), bet });
    S.hold = null; field.setGhost([]); S.holdW = 0; S.gapWant = 0; S.dipWant = 0;
    refreshSeat(me());
    emit('coins:throw', { seat: me(), n: made.length, speed: +v.speed.toFixed(1) });
    clatter(h.n, v.speed, screenPan(hx, hy));
    updateCheckLabel();
    react()?.hit?.({ x: hx, y: hy, z: 1 }, { x: v.vx * 0.3, y: v.vy * 0.3, z: 0 });
  }
  /**
   * Coins leave a hand: fall onto the table and clatter. `mode` 'bet' = thrown (staged), 'play' = play only.
   * @param {number} seat @param {Kind} kind @param {number} n @param {number} hx @param {number} hy @param {number} z0
   * @param {{vx: number, vy: number, speed: number}} v @param {'bet'|'play'} mode
   */
  function dropCoins(seat, kind, n, hx, hy, z0, v, mode) {
    const th = THICK[kind] + 0.05, stack = v.speed < ROUND2.dropStackBelowCmPerS;
    emit('coins:drop', { n, kind, mode: stack ? 'stack' : 'momentum', bet: mode === 'bet' });
    const perp = v.speed > 1 ? { x: -v.vy / v.speed, y: v.vx / v.speed } : { x: 1, y: 0 };
    /** @type {any[]} */ const made = [];
    for (let i = 0; i < n; i++) {
      const id = coinId(kind, ++S.counter);
      const side = stack ? (hash(S.counter, 17) - 0.5) * 0.14 : ((i % 3) - 1) * B2.throw.fanCm * 0.5;
      const e = field.add({ key: `${seat}:${id}`, seat, id, kind, x: hx + perp.x * side, y: hy + perp.y * side, z: z0 + i * th, rot: hash(S.counter, 3) * 6.28, thrown: mode === 'bet', play: mode === 'play', tint: mode === 'bet' });
      made.push(e);
    }
    made.forEach((e, i) => {
      const r = hash(e.rot, i + 5);
      field.launch(e, stack
        ? { vx: 0, vy: 0, vz: 0, spin: 0, tilt: [(hash(i, 9) - 0.5) * 0.04, (hash(i, 11) - 0.5) * 0.04] }
        : { vx: v.vx * (0.96 + r * 0.08), vy: v.vy * (0.96 + r * 0.08), vz: 6 + r * 9, spin: (r - 0.5) * 2 * B2.throw.spinRadS, tilt: [(hash(i, 9) - 0.5) * 2 * B2.throw.tiltDeg * D2R, (hash(i, 11) - 0.5) * 2 * B2.throw.tiltDeg * D2R] });
    });
    return made;
  }
  /** layered clacks: one per coin and more of them the faster the drop (WP-02 49 "layered clacks by count and speed") @param {number} n @param {number} speed @param {number} pan */
  function clatter(n, speed, pan) {
    const hits = Math.min(14, 2 + Math.round(n * 1.4 + speed / 22));
    for (let i = 0; i < hits; i++) {
      const at = i === 0 ? 0 : 60 + Math.pow(i / hits, 1.35) * (500 + Math.min(500, speed * 4));
      setTimeout(() => bus.emit('coin:land', { contact: i === 0 ? 1 : 1 + (i % 3 === 0 ? 1 : 0), pan: pan + (hash(i, n) - 0.5) * 0.2 }), at);
    }
  }
  /** play coins settle, then glide home to their tower (never a bet) @param {any} e */
  function playRested(e) {
    clearTimeout(S.playTimers.get(e.seat));
    S.playTimers.set(e.seat, setTimeout(() => {
      S.playTimers.delete(e.seat);
      // WP-09 item 126: not while you still hold coins or some are in the air (you may be bringing them to this stack)
      if (e.seat === me() && (S.hold || field.ofSeat(e.seat).some(c => c.phys))) { playRested(e); return; }
      const list = field.ofSeat(e.seat).filter(c => c.play && !c.mover && !c.phys);
      /** @type {{kind: Kind, from: {x: number, y: number, z: number}, rot?: number}[]} */ const back = list.map(c => ({ kind: c.kind, rot: c.rot, from: { x: c.x, y: c.y, z: Math.max(0, (field.heightOf(c.key) ?? THICK[c.kind] / 2) - THICK[c.kind] / 2) } }));
      for (const c of list) field.remove(c.key);
      arcToTowers(e.seat, back); // fix wave 3 item 8: count them as arriving BEFORE the towers are redrawn (the tower jumped up, then down, then up)
      refreshSeat(e.seat, true);
    }, reduced ? 200 : 1500));
  }

  // ── WP-02 item 29: other players' towers: clink, select and lift within the stack, up and down only ───
  function otherTowerAt(/** @type {number} */ cx, /** @type {number} */ cy) {
    if (!dom || !camera) return null;
    const rc = dom.getBoundingClientRect();
    ndc.set((cx - rc.left) / rc.width * 2 - 1, -((cy - rc.top) / rc.height) * 2 + 1);
    camera.updateMatrixWorld(); ray.setFromCamera(ndc, camera);
    let best = null, bd = 1e9;
    for (let seat = 0; seat < nSeats(); seat++) {
      if (seat === me()) continue;
      table.towers.list(seat).forEach((/** @type {any} */ t, /** @type {number} */ i) => {
        if (t.count <= 0) return;
        const h = (THICK[/** @type {Kind} */ (t.kind)] + 0.036) * t.count, reach = DIAM[/** @type {Kind} */ (t.kind)] / 2 + 0.5;
        for (let k = 0; k <= 4; k++) {
          const d = Math.sqrt(ray.ray.distanceSqToPoint(tipV.set(t.x, t.y, h * k / 4)));
          if (d < reach && d < bd) { bd = d; best = { ...t, index: i, seat }; }
        }
      });
    }
    return best;
  }
  function startReach(/** @type {any} */ t, /** @type {{x: number, y: number}} */ p) {
    S.reach = { seat: t.seat, tower: t.index, kind: t.kind, avail: t.count, n: 0, press: { x: p.x, y: p.y }, at: { x: t.x, y: t.y }, maxMove: 0, sent: -1 };
    emit('coin:hop', { pan: screenPan(t.x, t.y) });
    emit('coins:reach', { seat: t.seat, kind: t.kind, n: 0 });
    react()?.touch?.(`tower:${t.seat}:${t.index}`, 'press', 0.4);
  }
  function updateReach(/** @type {{x: number, y: number}} */ p) {
    const r = S.reach; if (!r) return;
    r.maxMove = Math.max(r.maxMove, Math.hypot(p.x - r.press.x, p.y - r.press.y));
    const n = Math.min(r.avail, Math.max(r.maxMove > 0.5 ? 1 : 0, selectCount(r.maxMove, r.avail, R2C.lift.cmPerCoin)));
    if (n !== r.n) {
      for (let i = r.n; i < n; i++) emit('coins:select', { seat: me(), kind: r.kind, n: i + 1, pan: screenPan(r.at.x, r.at.y) });
      r.n = n; refreshSeat(r.seat);
      sendLift({ tower: r.kind, n, on: true, owner: r.seat });
    }
    drawReach();
  }
  function drawReach() {
    const r = S.reach; if (!r) return;
    const th = THICK[/** @type {Kind} */ (r.kind)] + 0.036, up = 0.8 + Math.min(r.n, 8) * 0.35;
    const list = [];
    for (let i = 0; i < r.n; i++) list.push({ kind: r.kind, x: r.at.x, y: r.at.y, z: th * (r.avail - 1 - i) + th / 2 + up }); // straight up: never sideways
    field.setExtraGhost('reach:local', list);
  }
  function endReach() {
    const r = S.reach; if (!r) return;
    S.reach = null; field.setExtraGhost('reach:local', []);
    if (r.n > 0) { emit('coins:land', { seat: r.seat, kind: r.kind, contact: 0.9 }); emit('coin:land', { contact: 1, pan: screenPan(r.at.x, r.at.y) }); }
    sendLift({ tower: r.kind, n: 0, on: false, owner: r.seat });
    refreshSeat(r.seat);
  }
  /** what other seats do with coins: lifted stacks follow their hands, drops clatter (display only, never money) */
  bus.on('game:coinDrop', (/** @type {any} */ d) => {
    if (d.seat === me() || d.seat < 0 || d.seat >= nSeats()) return;
    const owner = d.owner ?? d.seat;
    if (d.on) {
      const prev = remoteHold.get(d.seat), same = prev && prev.owner === owner && prev.kind === d.tower;
      const tw = table.towers.list(owner).find((/** @type {any} */ q) => q.kind === d.tower);
      remoteHold.set(d.seat, { kind: d.tower, n: d.n, owner, since: performance.now(), at: same ? prev.at : tw ? { x: tw.x, y: tw.y } : null, total: same ? prev.total : (tw?.count ?? d.n) });
      refreshSeat(owner); return;
    }
    const had = remoteHold.get(d.seat);
    remoteHold.delete(d.seat); field.setExtraGhost('remote:' + d.seat, []);
    refreshSeat(owner);
    if (d.n > 0 && owner === d.seat && !d.bet) {
      const pnt = fromCanon(d.x ?? 0, d.y ?? 0), vel = fromCanon(d.vx ?? 0, d.vy ?? 0), speed = Math.hypot(vel.x, vel.y);
      dropCoins(d.seat, d.tower, d.n, pnt.x, pnt.y, 3, { vx: vel.x, vy: vel.y, speed }, 'play');
      clatter(d.n, speed, screenPan(pnt.x, pnt.y));
    }
    void had;
  });
  /** remote lifted coins ride their owners' hands (or rise straight up off a tower you are not holding) */
  function remoteFrame() {
    if (!remoteHold.size) return;
    const pts = presence.sample(performance.now());
    for (const [seat, h] of remoteHold) {
      if (performance.now() - h.since > 30_000) { remoteHold.delete(seat); field.setExtraGhost('remote:' + seat, []); refreshSeat(h.owner); continue; }
      const th = THICK[/** @type {Kind} */ (h.kind)] + 0.036, list = [];
      if (h.owner === seat) {
        const c = pts.find(q => q.seat === seat); if (!c) continue;
        const v = fromCanon(c.x, c.y);
        for (let i = 0; i < h.n; i++) list.push({ kind: h.kind, x: v.x, y: v.y, z: Math.max(1.6, (c.z || 3) - 0.6) + i * th });
      } else {
        if (!h.at) continue;
        const up = 0.8 + Math.min(h.n, 8) * 0.35; // straight up off the stack, never sideways
        for (let i = 0; i < h.n; i++) list.push({ kind: h.kind, x: h.at.x, y: h.at.y, z: th * (h.total - 1 - i) + th / 2 + up });
      }
      field.setExtraGhost('remote:' + seat, list);
    }
  }

  /**
   * WP-09 item 124: pick coins back up off the table. The stack under the pointer (same kind, same spot) leaves the field
   * and is held as a lifted stack (S.hold), so it follows the hand and is thrown with the release's momentum (dropHold),
   * or set back on a tower (putBackHold). The tower view stays right: the coins move from the field's count to `selCoins`.
   * @param {any} e the coin pressed
   */
  function pickUp(e) {
    const r = DIAM[/** @type {Kind} */ (e.kind)] / 2;
    const stack = field.ofSeat(me()).filter(c => c.kind === e.kind && !c.mover && !c.phys && !c.hidden && ((c.thrown && canStage()) || c.play) && Math.hypot(c.x - e.x, c.y - e.y) < r * 0.9);
    const n = Math.min(stack.length, 20);
    const take = stack.sort((a, b) => (field.heightOf(b.key) ?? 0) - (field.heightOf(a.key) ?? 0)).slice(0, n);
    for (const c of take) field.remove(c.key);
    selCoins.G = selCoins.S = selCoins.K = 0; selCoins[/** @type {Kind} */ (e.kind)] = n;
    const t0 = tip();
    S.hold = { kind: e.kind, n, avail: n, from: { x: e.x, y: e.y }, x: t0 ? t0.x : e.x, y: t0 ? t0.y : e.y, vx: 0, vy: 0, since: performance.now(), picked: true };
    sendLift({ tower: e.kind, n, on: true, owner: me() });
    emit('coins:lift', { seat: me(), tower: e.kind, n, from: 'table' });
    emit('coin:hop', { pan: screenPan(e.x, e.y) });
    refreshSeat(me()); updateCheckLabel(); scheduleSend();
    ui.say(`${n} ${NAMES[/** @type {Kind} */ (e.kind)][n === 1 ? 0 : 1]} picked up. Drag and let go to throw them, or drop them on a tower.`);
  }
  // staged coins carried back onto a tower
  function startCarry(/** @type {any} */ e, /** @type {{x: number, y: number}} */ p) {
    field.remove(e.key); // out of the field while held; counted as selected so the tower view stays right
    selCoins[/** @type {Kind} */ (e.kind)] += 1;
    S.carry = { kind: e.kind, id: e.id, from: { x: e.x, y: e.y }, rot: e.rot };
    drawCarry(p);
  }
  function drawCarry(/** @type {{x: number, y: number}} */ p) {
    const c = S.carry; if (!c) return;
    const t0 = tip();
    field.setGhost([{ kind: c.kind, x: t0 ? t0.x : p.x, y: t0 ? t0.y : p.y, z: Math.max(1, (t0 ? t0.z : 3) - 0.8), rot: c.rot }]);
    S.gapWant = pinchGap([{ kind: c.kind }]); S.dipWant = wristDip(1); S.holdW = 1;
    refreshSeat(me());
  }
  function releaseCarry(/** @type {{x: number, y: number} | null} */ p) {
    const c = S.carry; if (!c) return;
    S.carry = null; selCoins[/** @type {Kind} */ (c.kind)] = Math.max(0, selCoins[/** @type {Kind} */ (c.kind)] - 1);
    field.setGhost([]); S.holdW = 0; S.gapWant = 0; S.dipWant = 0;
    const onTower = p ? towerList().some((/** @type {any} */ t) => Math.hypot(t.x - p.x, t.y - p.y) < B2.select.pickReachCm && (t.kind === c.kind)) || !!layout().seats[me()]?.bank?.contains?.(p.x, p.y) : false;
    if (onTower) {
      emit('coins:take-back', { seat: me(), n: 1 });
      emit('coin:hop', { pan: screenPan(p?.x ?? 0, p?.y ?? 0) });
      react()?.touch?.(`tower:${me()}:${towerList().findIndex((/** @type {any} */ t) => t.kind === c.kind)}`, 'press', 0.35);
      emit('coins:land', { seat: me(), kind: c.kind, contact: 0.8 });
    } else {
      // dropped elsewhere: it stays on the table, still staged
      const t0 = tip();
      const e = field.add({ key: `${me()}:${c.id}`, seat: me(), id: c.id, kind: c.kind, x: t0 ? t0.x : p?.x ?? c.from.x, y: t0 ? t0.y : p?.y ?? c.from.y, z: 2.2, rot: c.rot, thrown: true, tint: true });
      field.launch(e, { vx: 0, vy: 0, vz: 0, spin: 0 });
    }
    refreshSeat(me()); updateCheckLabel(); scheduleSend();
  }

  // ── the all-in token ────────────────────────────────────────────────────────────────────
  const tokenMat = table.metals.lacquer('#b01030');
  const tokenGeo = new THREE.CylinderGeometry(1.5, 1.5, 0.35, 28); tokenGeo.rotateX(Math.PI / 2);
  const tokenMesh = new THREE.Mesh(tokenGeo, tokenMat);
  tokenMesh.name = 'b2:token'; tokenMesh.visible = false; tokenMesh.castShadow = true;
  table.root.add(tokenMesh);
  /** @type {{x: number, y: number, z: number, rot: number}} */
  const tok = { x: 0, y: 0, z: 0, rot: 0 };
  function placeToken(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, /** @type {number} */ rot = 0) { tok.x = x; tok.y = y; tok.z = z; tok.rot = rot; tokenMesh.position.set(x, y, z + 0.18); tokenMesh.rotation.set(0, 0, rot); tokenMesh.visible = true; ctx.wake('b2:token'); }
  function tokenPickup() {
    S.token = 'held'; tokenMesh.visible = true; refreshSeat(me(), true);
    emit('coins:token', { seat: me(), state: 'held' });
    S.gapWant = 1.2; S.dipWant = 1; S.holdW = 1;
  }
  function tokenDrop(/** @type {{x: number, y: number} | null} */ p) {
    S.holdW = 0; S.gapWant = 0; S.dipWant = 0;
    const ped = table.pedestal.tokenAt(me());
    const onPed = p && ped ? Math.hypot(p.x - ped.x, p.y - ped.y) < B2.token.pickCm : false;
    if (onPed || !p) { S.token = 'pedestal'; tokenMesh.visible = false; refreshSeat(me(), true); emit('coins:token', { seat: me(), state: 'back' }); updateCheckLabel(); return; }
    const v = throwVelocity(S.samples, performance.now(), TIMING.throwWindowMs, TABLE.throwMaxCmPerS);
    const t0 = tip();
    const from = { x: t0 ? t0.x : p.x, y: t0 ? t0.y : p.y };
    // lands where the throw carries it (a short skid), kept inside your throw zone
    const L = layout(), b = L.bounds[me()];
    let to = { x: from.x + v.vx * 0.12, y: from.y + v.vy * 0.12 };
    for (let k = 0; k < 20 && b && b.distance(to.x, to.y) < 0.8; k++) to = { x: to.x * 0.96 + from.x * 0.04 - 0.0, y: to.y * 0.96 };
    if (b && b.distance(to.x, to.y) < 0.5) to = from;
    S.token = 'thrown'; S.tokenAt = to;
    tokenMesh.position.z = (t0 ? t0.z : 3);
    const t = { x0: from.x, y0: from.y, z0: Math.max(1.5, (t0 ? t0.z : 3) - 0.6), x1: to.x, y1: to.y, t0: performance.now(), ms: 420 };
    const off = ctx.onPhase('physics', () => {
      const k = Math.min(1, (performance.now() - t.t0) / t.ms), f = 1 - (1 - k) ** 3;
      placeToken(t.x0 + (t.x1 - t.x0) * f, t.y0 + (t.y1 - t.y0) * f, t.z0 * (1 - k) + Math.sin(Math.PI * k) * 2.2, k * 9);
      if (k >= 1) { off(); emit('coins:land', { seat: me(), kind: 'G', contact: 1 }); emit('coins:token', { seat: me(), state: 'thrown' }); refreshSeat(me(), true); updateCheckLabel(); }
    });
    emit('coins:throw', { seat: me(), n: 1, speed: +v.speed.toFixed(1) });
  }

  // ── the check button: label, click ──────────────────────────────────────────────────────
  const thrownValue = () => valueOf(countKinds(field.ofSeat(me()).filter(e => e.thrown)));
  const thrownCoins = () => countKinds(field.ofSeat(me()).filter(e => e.thrown));
  function planNow() {
    const s = store.snap, m = seatSnap(me());
    return checkPlan({
      toCall: myTurn() ? (s?.toCall ?? 0) : (s?.toCall ?? 0), minRaise: s?.minRaise ?? 1,
      bet: valueOf(m?.staged), thrown: thrownValue(), stack: valueOf(m?.towers), token: S.token === 'thrown',
    });
  }
  function updateCheckLabel() {
    const p = planNow();
    emit('coins:plan', { seat: me(), kind: p.kind, label: p.label, thrown: thrownValue() });
    syncButtons(); stageSync();
    syncProxies();
  }
  /**
   * Round 3 item 91: a mat button pressed. The main button raises by what is on your mat (the server turns it into a
   * call or an all in when that is what it amounts to), or calls / checks with an empty mat; All in and Fold are their
   * own buttons. The staged total goes first so the server confirms exactly what you see.
   * @param {number} k 0 = centre, 1 = edge  @param {'main'|'allIn'|'fold'} [which]
   */
  function act(k, which = 'main') {
    if (!myTurn() || !canBet()) { emit('coins:denied', {}); return false; }
    const thrown = thrownValue();
    // fix wave 3 item 1: an amount the server would refuse is never sent silently: the button already reads what it
    // needs; the press says it in the ribbon too (coins:refused) and the button shakes its light
    const st = mainState({ mode: 'turn', toCall: store.snap?.toCall ?? 0, minRaise: store.snap?.minRaise ?? 1, thrown, stack: valueOf(seatSnap(me())?.towers) });
    if (which === 'main' && !st.legal) { emit('coins:refused', { seat: me(), msg: st.line, need: st.need, more: st.more }); refusedFlash(); return false; }
    const kind = which === 'allIn' ? 'allIn' : which === 'fold' ? 'fold' : which === 'main' && st.kind === 'allIn' ? 'allIn' : thrown > 0 ? 'raise' : ((store.snap?.toCall ?? 0) > 0 ? 'call' : 'check');
    S.lastClickK = k;
    try { flushStage(); store.send('act', kind === 'fold' || kind === 'check' ? { kind } : { kind, coins: thrownCoins() }); } catch (e) { console.warn('[r3c] act not sent', e); return false; }
    emit('mat:button', { seat: me(), kind });
    return true;
  }
  /** fix wave 3 item 1: a refused press blinks the main button's light (press, release, press) so the eye goes to its words */
  function refusedFlash() {
    const t0 = performance.now();
    const step = () => {
      const k = Math.floor((performance.now() - t0) / 110);
      if (k >= 5) { buttonHover(lastHoverP); return; }
      table.buttons.hover?.(me(), k % 2 === 0 ? 'main' : null, true);
      ctx.wake('buttons:refused');
      setTimeout(step, 110);
    };
    step();
  }
  // ── fix wave 3 item 4: your own buttons light under the pointer and sink while pressed ────────────────────────
  /** @type {{x: number, y: number}|null} */ let lastHoverP = null;
  function buttonHover(/** @type {{x: number, y: number}|null} */ p, press = false) {
    lastHoverP = p;
    const mode = myMode();
    let which = null;
    if (p && mode === 'ante' && inCircle(checkCircle(), p, 0.3)) which = 'main';
    else if (p && mode === 'turn') {
      if (inCircle(checkCircle(), p, 0.2)) which = 'main';
      else if (inCircle(foldCircle(), p, 0.4)) which = 'fold';
      else if (allInCircle() && inCircle(allInCircle(), p, 0.3)) which = 'allIn';
    }
    table.buttons.hover?.(me(), which, press && !!which);
  }
  /** round 3 item 89: the Ante up button on your mat */
  function anteUp() {
    try { store.send('ante', {}); } catch (e) { console.warn('[r3c] ante not sent', e); return false; }
    emit('mat:button', { seat: me(), kind: 'ante' });
    return true;
  }
  const myMode = () => table.buttons.mode?.(me())?.mode ?? 'none';
  const allInCircle = () => layout().seats[me()].allIn;
  const checkCircle = () => layout().seats[me()].check;
  const foldCircle = () => layout().seats[me()].fold;
  const checkK = (/** @type {{x: number, y: number}} */ p) => { const c = checkCircle(); return Math.min(1, Math.hypot(p.x - c.x, p.y - c.y) / c.r); };
  const inCircle = (/** @type {any} */ c, /** @type {{x: number, y: number}} */ p, /** @type {number} */ slack = 0) => Math.hypot(p.x - c.x, p.y - c.y) <= c.r + slack;

  // ── fold: hold 0.6 s ────────────────────────────────────────────────────────────────────
  let foldHold = B2.fold.holdMs;
  /** the hold is complete: fold (once), and clear the ring a moment later */
  function foldCommit() {
    S.foldAt = null;
    if (myTurn() && canBet()) { try { flushStage(); store.send('act', { kind: 'fold' }); emit('mat:button', { seat: me(), kind: 'fold' }); } catch (e) { console.warn(e); } }
    setTimeout(() => { foldFill(me(), 0); emit('coins:fold-hold', { seat: me(), k: 0 }); }, 250); // WP-04 C5: the ring on screen clears too (it stayed red for the rest of the game)
  }
  /** fix wave 3: let go after the full hold counts even if no frame ran since (a busy machine): fold, not cancel */
  function foldRelease() {
    if (S.foldAt !== null && performance.now() - S.foldAt >= foldHold) { foldFill(me(), 1); foldCommit(); return; }
    foldCancel();
  }
  function foldStart(/** @type {number} */ holdMs = B2.fold.holdMs) {
    if (S.foldAt !== null) return;
    foldHold = holdMs;
    S.foldAt = performance.now(); S.foldSeat = me();
    const off = ctx.onPhase('physics', () => {
      if (S.foldAt === null) { off(); return; }
      const k = Math.min(1, (performance.now() - S.foldAt) / holdMs);
      foldFill(me(), k); emit('coins:fold-hold', { seat: me(), k: +k.toFixed(2) });
      ctx.wake('b2:fold');
      if (k >= 1) { off(); foldCommit(); }
    });
  }
  function foldCancel() { if (S.foldAt === null) return; S.foldAt = null; foldFill(me(), 0); emit('coins:fold-hold', { seat: me(), k: 0 }); }

  // ── pointer events ──────────────────────────────────────────────────────────────────────
  const interactive = (/** @type {EventTarget | null} */ t) => !!(t instanceof Element) && !!t.closest('button, input, select, textarea, a, .sp-paper, .sp-card, [role=dialog], #sp-card');
  const gauntletMode = () => (stage.cursor?.mode ?? 'gauntlet') === 'gauntlet';

  function onDown(/** @type {PointerEvent} */ e) {
    if (e.button !== 0 || interactive(e.target)) return;
    const p = pointerAt(e); if (!p) return;
    // WP-09 item 123: with coins in the hand the pointer's recent path is the throw's momentum: keep it (it used to be
    // wiped here, just before the drop read it, so every drop fell as a dead stack)
    if (!S.hold) { S.samples.length = 0; } S.samples.push({ t: performance.now(), x: p.x, y: p.y });
    // WP-02 29, 51: reaching into a neighbour's stack and dropping lifted coins work wherever the pointer is (the spark zone too, until the gauntlet goes anywhere: lane G item 28)
    if (!S.hold && !gauntletMode()) { const o0 = otherTowerAt(e.clientX, e.clientY); if (o0) { S.press = { kind: 'reach' }; startReach(o0, p); } return; }
    // WP-02 51: coins are lifted: this click drops them (with the hand's momentum), or puts them back
    // WP-09 item 123: the coins leave on the RELEASE, with the pointer's speed and direction then (press, swing, let go)
    if (S.hold) { S.press = { kind: 'drop', p }; return; }
    const turnOk = canBet() || S.force;
    const L = layout();
    // 1. round 3: the Ante up button (the ante step), before anything else on the mat
    if (myMode() === 'ante' && inCircle(checkCircle(), p, 0.3)) { S.press = { kind: 'ante', p }; buttonHover(p, true); return; }
    // 2. a tower of yours (a standing column: tested along the pointer's ray before anything flat behind it): any time (WP-02 49)
    const t = towerAt(e.clientX, e.clientY);
    if (t) { S.press = { kind: 'select' }; startSelect(t, p); void L; return; }
    // 2b. somebody else's tower: clink, select and lift within the stack, up and down only (WP-02 29)
    const o = otherTowerAt(e.clientX, e.clientY);
    if (o) { S.press = { kind: 'reach' }; startReach(o, p); return; }
    // 4. WP-09 item 124: coins of yours lying on the table (thrown on your turn, or play coins any time) are picked up
    // again: the stack under the pointer comes back into the hand; drag and let go to throw it, or set it on a tower
    const mine = field.ofSeat(me()).filter(c => !c.mover && !c.phys && !c.hidden && ((c.thrown && canStage()) || c.play));
    const best = coinAt(e.clientX, e.clientY, mine);
    if (best) { S.press = { kind: 'pick', p }; pickUp(best); return; }
    if (!turnOk || myMode() !== 'turn') return; // the buttons are on your mat only on your turn (round 3 item 91)
    // 5. fold ring (hold), All in, the main button
    if (inCircle(foldCircle(), p, 0.4)) { S.press = { kind: 'fold' }; buttonHover(p, true); if (myTurn()) foldStart(); return; }
    const ai = allInCircle();
    if (ai && inCircle(ai, p, 0.3)) { S.press = { kind: 'allIn', p }; buttonHover(p, true); return; }
    if (inCircle(checkCircle(), p, 0.2)) { S.press = { kind: 'check', p }; buttonHover(p, true); return; }
  }
  /** round 3 item 102 (bank side): `bank:hover {on}` while the pointer is over your own bank mat (lane G keeps the spark in the gauntlet there) */
  let overBank = false;
  function bankHover(/** @type {{x: number, y: number}|null} */ p) {
    const b = layout().seats[me()]?.bank;
    const on = !!(p && b?.contains?.(p.x, p.y));
    if (on === overBank) return;
    overBank = on; emit('bank:hover', { on });
  }
  function onMove(/** @type {PointerEvent} */ e) {
    const p = pointerAt(e); bankHover(p);
    if (!S.hold) buttonHover(p, !!S.press && ['check', 'allIn', 'ante', 'fold'].includes(S.press.kind));
    if (!p) return;
    const now = performance.now();
    S.samples.push({ t: now, x: p.x, y: p.y });
    while (S.samples.length > 2 && now - S.samples[0].t > 220) S.samples.shift();
    if (!S.press) return;
    if (S.press.kind === 'select') updateSelect(p);
    else if (S.press.kind === 'reach') updateReach(p);
    else if (S.press.kind === 'carry') drawCarry(p);
    else if (S.press.kind === 'fold' && !inCircle(foldCircle(), p, 1.2)) foldCancel();
    else if (S.press.kind === 'token' && S.token === 'held') { const t0 = tip(); placeToken(t0 ? t0.x : p.x, t0 ? t0.y : p.y, (t0 ? t0.z : 3) - 0.6); }
  }
  function onUp(/** @type {PointerEvent} */ e) {
    const pr = S.press; S.press = null;
    if (!pr) return;
    const p = pointerAt(e);
    buttonHover(p, false);
    S.samples.push({ t: performance.now(), x: p?.x ?? 0, y: p?.y ?? 0 });
    if (pr.kind === 'select') enterHold(p);
    else if (pr.kind === 'reach') endReach();
    else if (pr.kind === 'drop') dropHold(p);
    // WP-09 item 124: a drag off the table throws the picked-up coins on release; a plain click keeps them in the hand
    else if (pr.kind === 'pick') { if (p && Math.hypot(p.x - pr.p.x, p.y - pr.p.y) > 1.2) dropHold(p); }
    else if (pr.kind === 'carry') releaseCarry(p);
    else if (pr.kind === 'fold') foldRelease();
    else if (pr.kind === 'token') tokenDrop(p);
    else if (pr.kind === 'check' && p && inCircle(checkCircle(), p, 0.3) && Math.hypot(p.x - pr.p.x, p.y - pr.p.y) < 1.4) act(checkK(p));
    else if (pr.kind === 'allIn' && p && inCircle(allInCircle(), p, 0.5) && Math.hypot(p.x - pr.p.x, p.y - pr.p.y) < 1.4) act(0, 'allIn');
    else if (pr.kind === 'ante' && p && inCircle(checkCircle(), p, 0.5) && Math.hypot(p.x - pr.p.x, p.y - pr.p.y) < 1.4) anteUp();
  }
  function onCancel() { S.press = null; foldCancel(); if (S.reach) endReach(); if (S.hold) putBackHold(); if (S.sel) clearSelection(); if (S.carry) releaseCarry(null); if (S.token === 'held') tokenDrop(null); }
  addEventListener('pointerdown', onDown, { capture: true });
  addEventListener('pointermove', onMove, { capture: true, passive: true });
  addEventListener('pointerup', onUp, { capture: true });
  addEventListener('pointercancel', onCancel, { capture: true });
  addEventListener('blur', onCancel);

  // ── the gauntlet follows the stack: pinch gap and wrist dip ──────────────────────────────
  const rig = stage.gauntlet?.rig;
  const POSES = /** @type {any} */ (V.lanes?.b4?.poses ?? null);
  void POSES;
  /** @type {null | {pinch: Record<string, THREE.Quaternion>, open: Record<string, THREE.Quaternion>, names: string[]}} */
  let poseQ = null;
  async function loadPoses() {
    try {
      const m = await import('../kit/gauntlet/poses.js');
      const pinch = m.POSES.pinch;
      /** @type {any} */
      const open = { ...pinch, index: { curl: [0, 0, 0], spread: 3 }, thumb: { opp: 6, curl1: 0, spread1: 36, curl2: 0, curl3: 0 } };
      const P = rig.quats(pinch), O = rig.quats(open);
      const names = Object.keys(P).filter(n => n.startsWith('thumb') || n.startsWith('index'));
      poseQ = { pinch: P, open: O, names };
    } catch (e) { console.warn('[b2] gauntlet poses unavailable; the hand will not open for the stack', e); }
  }
  if (rig?.quats) loadPoses();
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
  ctx.onPhase('physics', (/** @type {number} */ dtMs) => {
    // after the controller (same phase, registered later): ease toward the wanted gap and dip
    const dt = Math.min(0.05, dtMs / 1000), a = 1 - Math.exp(-B2.gauntlet.follow * dt);
    S.gap += (S.gapWant - S.gap) * a; S.dip += (S.dipWant - S.dip) * a;
    const w = S.holdW > 0 ? 1 : Math.max(0, Math.min(1, S.gap / 0.4));
    if (poseQ && (S.holdW > 0 || S.gap > 0.02)) {
      const u = Math.max(0, Math.min(1, S.gap / B2.gauntlet.gapMaxCm));
      const bones = rig.bones;
      for (const n of poseQ.names) {
        qb.copy(poseQ.pinch[n]).slerp(poseQ.open[n], u);
        bones[n].quaternion.slerp(qb, w);
      }
      bones.wrist?.quaternion.multiply(qa.setFromAxisAngle(Y, -S.dip * D2R));
      ctx.wake('b2:hand');
    }
  });

  // ── the settle: what the server did with the coins ──────────────────────────────────────
  /** deterministic resting spot number `i` of a seat's paid coins, table cm (this client's frame) @param {number} seat @param {number} i */
  function paidSpot(seat, i) {
    const C = B2.click, a = layout().angles[seat];
    const r = Math.min(C.settleMaxR, C.settlePerRingCm * Math.sqrt(i + 0.6)), th = i * 2.399963;
    return toTable(a, C.settleD + Math.cos(th) * r * 0.7, C.settleLat + Math.sin(th) * r);
  }
  /** leave a tower for the table: schedules the glide / blend / fling @param {number} seat @param {Coins} missing @param {number} k */
  function payFromTowers(seat, missing, k) {
    const motion = clickMotion(k);
    /** @type {{kind: Kind}[]} */ const queue = [];
    for (const kind of KINDS) for (let i = 0; i < missing[kind]; i++) queue.push({ kind });
    if (!queue.length) return;
    // coins leave in order, largest first; each leaves the top of its tower
    for (const kind of KINDS) leave[seat][kind] += missing[kind];
    refreshSeat(seat, true);
    const n = queue.length;
    queue.forEach((q, i) => {
      const idx = S.paid[seat]++;
      const id = `${q.kind}${S.hand}p${idx}`;
      const spot = paidSpot(seat, idx);
      const rot = hash(seat * 9 + idx, S.hand) * Math.PI * 2;
      const top = towerTop(seat, q.kind);
      const e = field.add({ key: `${seat}:${id}`, seat, id, kind: q.kind, x: top.x, y: top.y, z: top.z, rot, hidden: !motion.fling });
      const launched = (/** @type {boolean} */ skipped) => { leave[seat][q.kind] = Math.max(0, leave[seat][q.kind] - 1); refreshSeat(seat); if (!skipped) emit('coin:hop', { pan: screenPan(top.x, top.y) }); };
      if (motion.fling && seat === me()) {
        e.hidden = false; launched();
        const to = { x: 0, y: 0 }, dx = to.x - top.x, dy = to.y - top.y, l = Math.hypot(dx, dy) || 1;
        const ang = (hash(idx + 3, seat) - 0.5) * 2 * TABLE.flingSpreadDeg * D2R;
        const sp = motion.speedCmS * (0.8 + hash(idx, 7) * 0.4);
        const ux = (dx / l) * Math.cos(ang) - (dy / l) * Math.sin(ang), uy = (dx / l) * Math.sin(ang) + (dy / l) * Math.cos(ang);
        e.z = top.z + 0.3;
        field.launch(e, { vx: ux * sp, vy: uy * sp, vz: 14 + hash(idx, 2) * 10, spin: (hash(idx, 5) - 0.5) * 2 * B2.click.flingSpinRadS, tilt: [(hash(idx, 8) - 0.5) * 0.3, (hash(idx, 12) - 0.5) * 0.3] });
        return;
      }
      field.move(e, { to: spot, ms: reduced ? 200 : motion.ms, delay: reduced ? 0 : i * motion.gapMs, arc: motion.arcCm, spin: (hash(idx, 4) - 0.5) * 3, rot, hideUntil: true, ease: 'inOut', onStart: launched });
    });
    emit(motion.fling && seat === me() ? 'coins:fling' : 'coins:glide', { seat, n, band: motion.band, pan: screenPan(table.towers.list(seat)[0]?.x ?? 0, table.towers.list(seat)[0]?.y ?? 0) });
  }
  /** coins return to the towers (change, or thrown coins the server did not need) @param {number} seat @param {{kind: Kind, from: {x: number, y: number, z: number}, rot?: number}[]} list @param {boolean} [removeEntries] */
  function arcToTowers(seat, list, delayBase = 0) {
    list.forEach((c, i) => {
      arrive[seat][c.kind] += 1;
      const key = `${seat}:chg${S.hand}_${++S.counter}`;
      // WP-09 item 125: a coin going home stays visible where it lay until its turn to fly (it used to vanish and pop
      // back one by one); `c.from.z` is the height it was drawn at
      const e = field.add({ key, seat, id: key.split(':')[1], kind: c.kind, x: c.from.x, y: c.from.y, z: c.from.z, rot: c.rot ?? hash(S.counter, 1) * 6.28, hidden: false });
      const top = towerTop(seat, c.kind);
      field.move(e, { to: { x: top.x, y: top.y, z: top.z }, ms: reduced ? 150 : B2.change.ms, delay: delayBase + i * B2.change.gapMs, arc: B2.change.arcCm, spin: 4, hideUntil: false, ease: 'inOut', onDone: () => {
        field.remove(key); arrive[seat][c.kind] = Math.max(0, arrive[seat][c.kind] - 1); refreshSeat(seat);
        emit('coins:land', { seat, kind: c.kind, contact: 1 }); react()?.touch?.(`tower:${seat}:0`, 'press', 0.2);
      } });
      // `rest` (called by field.move when it ends) would set the entry flat; we removed it above in onDone first
    });
    if (list.length) emit('coins:change', { seat, n: list.length });
  }
  const potTop = () => { try { const a = pot.anchors.lip(); return { x: a.x * 0.4, y: a.y * 0.4, z: Math.max(4, a.z) }; } catch { return { x: 0, y: 0, z: 6 }; } };

  /** @param {number} seat @param {{kind?: string, coins?: Coins, to?: number, paid?: number}} d @param {number} k */
  function settleAction(seat, d, k) {
    const committed = d.coins ?? zero();
    // thrown coins first (lowest id first, so every client keeps the same ones)
    const mine = field.ofSeat(seat).filter(e => e.thrown || (d.kind === undefined && e.ante)).sort((a, b) => (Number(a.id.slice(1)) || 0) - (Number(b.id.slice(1)) || 0));
    const have = countKinds(mine);
    const r = reconcile(committed, have);
    const keepLeft = { ...r.keep };
    /** @type {{kind: Kind, from: {x: number, y: number, z: number}}[]} */ const back = [];
    for (const e of mine) {
      if (keepLeft[e.kind] > 0) { keepLeft[e.kind]--; e.thrown = false; e.ante = false; e.tint = false; field.touch(e); }
      else { back.push({ kind: e.kind, rot: e.rot, from: { x: e.x, y: e.y, z: Math.max(0, (field.heightOf(e.key) ?? THICK[e.kind] / 2) - THICK[e.kind] / 2) } }); field.remove(e.key); }
    }
    // the coins that were thrown but not needed fly home; the server already counts them on the towers
    arcToTowers(seat, back);
    refreshSeat(seat, true);
    if (count(r.missing) > 0) payFromTowers(seat, r.missing, seat === me() ? k : 0);
    if (seat === me()) {
      if (S.token === 'thrown' && (d.kind === 'allIn')) { S.token = 'pedestal'; tokenMesh.visible = false; S.tokenAt = null; }
      else if (S.token === 'thrown') { S.token = 'pedestal'; tokenMesh.visible = false; }
      scheduleSend();
    }
    refreshSeat(seat, true);
  }

  // ── game events ─────────────────────────────────────────────────────────────────────────
  /** run when the snapshot that follows the event has arrived (so towers are the new ones) @param {number} n @param {() => void} fn */
  function afterSnap(n, fn) {
    if ((store.snap?.ev ?? 0) >= n) { fn(); return; }
    S.queued.push({ n, fn });
  }
  bus.on('net:snap', () => {
    const s = store.snap; if (!s) return;
    for (const q of [...S.queued]) if ((s.ev ?? 0) >= q.n) { S.queued.splice(S.queued.indexOf(q), 1); try { q.fn(); } catch (e) { console.error(e); } }
    refreshAll(true); updateCheckLabel(); rebuyCheck(); syncProxies(); // forced: A4's own snapshot handler has just reset the towers to the raw numbers
    if (s.state === 'hand' && s.step === 'bet') turn.set(s.turn);
    else turn.set(null);
    if (s.state !== 'hand' && s.state !== 'tally' && field.entries().length && !S.clearTimer) { /* coins linger until payout clears them */ }
  });
  const lastEvN = () => store.log.length ? store.log[store.log.length - 1].n : 0;

  const on = (/** @type {string} */ name, /** @type {(d: any, n: number) => void} */ fn) => bus.on('game:' + name, (/** @type {any} */ d) => fn(d, lastEvN()));
  on('handStart', d => {
    clearTimeout(S.clearTimer); S.clearTimer = null;
    S.hand = d.hand ?? S.hand + 1; S.paid.fill(0);
    for (const e of field.entries()) if (!e.ante) field.remove(e.key); // round 3: the antes already out on the mats stay (the ante events pay them in)
    leave.forEach(c => { c.G = c.S = c.K = 0; }); arrive.forEach(c => { c.G = c.S = c.K = 0; });
    S.token = 'pedestal'; tokenMesh.visible = false; S.tokenAt = null; S.lastSent = '';
    S.pot = 0; refreshAll(true); updateCheckLabel();
  });
  /**
   * Round 3 item 89: the ante step is over: every seat that anted sends its ante a little way toward the centre, all at
   * once (the coins the server will take: the same change-making). They stay there through the countdown and are paid
   * in by the hand's ante events.
   */
  on('antesFly', d => {
    const s = store.snap, L = layout(); if (!s) return;
    const amount = d.amount ?? s.anteKnuts ?? 0;
    for (const seat of d.seats ?? []) {
      const sn = seatSnap(seat); if (!sn?.towers || seat >= nSeats()) continue;
      for (const e of field.ofSeat(seat)) if (e.ante) field.remove(e.key);
      const used = previewPay(sn.towers, Math.min(amount, valueOf(sn.towers))).used;
      let j = 0;
      for (const kind of KINDS) for (let c = 0; c < used[kind]; c++, j++) {
        const id = `a${kind}${S.hand + 1}_${j}`, from = towerTop(seat, kind);
        const e = field.add({ key: `${seat}:${id}`, seat, id, kind, x: from.x, y: from.y, z: from.z, rot: hash(seat * 31 + j, 4) * 6.28, ante: true, hidden: true });
        const dest = toTable(L.angles[seat], ROUND3.anteLandD ?? 31 + (hash(seat, j) - 0.5) * 2.2, (hash(j, seat + 7) - 0.5) * 5);
        field.move(e, { to: dest, ms: reduced ? 1 : 620, delay: reduced ? 0 : j * 35, arc: 3.2, spin: 3, hideUntil: true, ease: 'inOut' });
      }
      refreshSeat(seat, true);
    }
    emit('antes:fly', { seats: d.seats ?? [], amount });
    syncButtons();
  });
  // no hand after all (fewer than two anted): the antes go home
  bus.on('net:snap', () => {
    const s = store.snap; if (!s || s.state === 'hand' || s.state === 'countdown') return;
    const back = field.entries().filter(e => e.ante);
    if (!back.length) return;
    for (const e of back) field.remove(e.key);
    refreshAll(true);
  });
  on('ante', (d, n) => { afterSnap(n, () => { settleAction(d.seat, { coins: d.coins }, 0); addPot(d.knuts ?? valueOf(d.coins)); }); });
  on('turn', (d, n) => {
    turn.set(d.seat); emit('coins:turn', { seat: d.seat });
    updateCheckLabel();
    afterSnap(n, updateCheckLabel); // WP-03 I-9: the snapshot carries toCall; the event beats it, so label again when it lands
    if (d.seat === me()) ui.say(`Your turn: ${d.toCall > 0 ? `call ${format(d.toCall)} or more` : 'check, or raise'}`);
    else ui.say(`${nameOf(d.seat)}'s turn`);
  });
  on('action', (d, n) => {
    // washes for everyone, now; coins once the snapshot is in
    wash(d.seat, d.kind);
    const thrown = field.ofSeat(d.seat).filter(e => e.thrown);
    if (d.kind === 'raise' || d.kind === 'allIn') {
      let to;
      if (thrown.length) { to = { x: thrown.reduce((a, e) => a + e.x, 0) / thrown.length, y: thrown.reduce((a, e) => a + e.y, 0) / thrown.length }; }
      pot.lightning?.strike?.(d.seat, to).catch?.(() => {});
      emit('lightning', { seat: d.seat });
    }
    // "You check" / "Ana checks" (lane Z: the live region said "You checks")
    const you = d.seat === me();
    const verb = (you
      ? { check: 'check', call: `call ${format(d.paid ?? 0)}`, raise: `raise to ${format(d.to ?? 0)}`, allIn: `go all in for ${format(d.paid ?? 0)}`, fold: 'fold' }
      : { check: 'checks', call: `calls ${format(d.paid ?? 0)}`, raise: `raises to ${format(d.to ?? 0)}`, allIn: `goes all in for ${format(d.paid ?? 0)}`, fold: 'folds' })[/** @type {'check'} */ (d.kind)] ?? d.kind;
    ui.say(`${you ? 'You' : nameOf(d.seat)} ${verb}`);
    const k = d.seat === me() ? S.lastClickK : 0;
    afterSnap(n, () => { settleAction(d.seat, d, k); addPot(d.paid ?? 0); if (d.seat === me()) updateCheckLabel(); });
    if (d.seat === me()) turn.set(null);
  });
  on('change', (d, n) => {
    afterSnap(n, () => {
      /** @type {{kind: Kind, from: {x: number, y: number, z: number}}[]} */ const list = [];
      for (const kind of KINDS) for (let i = 0; i < (d.coins?.[kind] ?? 0); i++) list.push({ kind, from: potTop() });
      refreshSeat(d.seat, true);
      arcToTowers(d.seat, list);
    });
  });
  on('coinsRest', d => { if (d.seat !== me()) applyCoins(d.seat, d.coins ?? []); });
  on('payout', () => {
    pot.rough?.hide?.();
    // round 3 item 96: the show is longer now (a strike and reveal per seat, then the magnet), so B2's fixed fallback
    // fade (clearAfterMs after this event) fired before the payout and left the magnet an empty table. Leftovers
    // nobody collected now go only when the next ante step begins (below), after the payout has had its turn.
    clearTimeout(S.clearTimer); S.clearTimer = null;
  });
  bus.on('net:snap', () => {
    const s = store.snap;
    if (!s || !(s.phase === 'anteUp' || s.phase === 'end' || s.phase === 'lobby')) return;
    if (field.entries().some(e => !e.ante && !e.mover && !e.play)) fadeAll();
  });
  on('tally', () => { /* B3's tally owns the bowl now; leftovers go with the fade */ });
  on('end', () => { fadeAll(); });
  on('rebuy', () => { rebuyCheck(); });
  /** @param {number} knuts */
  function addPot(knuts) { const from = S.pot; S.pot += knuts; try { punch.up(from, S.pot); } catch { /* the Pot may be a stand-in */ } }

  /** loose coins nobody collected go quietly */
  function fadeAll() {
    const list = field.entries().filter(e => !e.mover && !e.ante && !e.play); // never an ante on its way, a coin gliding home, or one already fading
    if (!list.length) return;
    list.forEach((e, i) => field.move(e, { to: { x: e.x, y: e.y, z: -1.2 }, ms: reduced ? 100 : B2.payout.fadeMs, delay: i * 6, ease: 'inOut', onDone: () => field.remove(e.key) }));
  }
  /** a winner's towers take every loose coin (B3's payout can call it; mine is the fallback) @param {number} seat @param {number} [ms] */
  function slideTo(seat, ms = B2.payout.slideMs) {
    clearTimeout(S.clearTimer); S.clearTimer = null;
    const list = field.entries();
    list.forEach((e, i) => {
      const top = towerTop(seat, e.kind);
      arrive[seat][e.kind] += 1;
      field.move(e, { to: { x: top.x, y: top.y, z: top.z }, ms, delay: Math.min(900, i * 18), arc: 1.8, spin: 2, ease: 'inOut', onDone: () => { field.remove(e.key); arrive[seat][e.kind] = Math.max(0, arrive[seat][e.kind] - 1); refreshSeat(seat); react()?.touch?.(`tower:${seat}:0`, 'press', 0.15); } });
    });
    return list.length;
  }

  /**
   * Round 3 item 96 (lane C): the magnetised payout. Every given coin is pulled to the winner's bank: the nearest
   * first, skimming low, each drawn in with a rising pull (ease in), a little sideways swerve so the stream curves.
   * P's payout (client/pot/payout.js) calls it per winner on `show:magnet`. Resolves when the last coin lands.
   * @param {{seat: number, entries: any[], ms?: number, onLand?: (e: any) => void}} o
   */
  function magnet(o) {
    const seat = o.seat, ms = reduced ? 160 : (o.ms ?? 1100);
    const list = (o.entries ?? []).filter(e => e && field.get(e.key) === e);
    if (!list.length) return Promise.resolve(0);
    const home = towerTop(seat, 'K');
    list.sort((a, b) => Math.hypot(a.x - home.x, a.y - home.y) - Math.hypot(b.x - home.x, b.y - home.y));
    const span = Math.min(900, list.length * 22);
    return new Promise(resolve => {
      let left = list.length;
      list.forEach((e, i) => {
        const m = e.mover;
        if (m && !m.started) { m.started = true; e.hidden = false; try { m.onStart?.(); } catch (err) { console.error(err); } }
        const top = towerTop(seat, e.kind);
        arrive[seat][e.kind] += 1;
        const d = Math.hypot(top.x - e.x, top.y - e.y);
        field.move(e, {
          to: { x: top.x, y: top.y, z: top.z }, ms: ms * (0.7 + Math.min(0.5, d / 160)), delay: list.length > 1 ? (i / (list.length - 1)) * span : 0,
          arc: 0.35, spin: 1.2, ease: 'in',
          onDone: () => {
            field.remove(e.key); arrive[seat][e.kind] = Math.max(0, arrive[seat][e.kind] - 1);
            try { o.onLand?.(e); } catch (err) { console.error(err); }
            refreshSeat(seat); emit('coins:land', { seat, kind: e.kind, contact: 1, pan: 0 }); emit('coins:magnet', { seat, from: e.seat, kind: e.kind });
            if (--left === 0) resolve(list.length);
          },
        });
      });
    });
  }

  // ── rebuy ───────────────────────────────────────────────────────────────────────────────
  function rebuyCheck() {
    const s = store.snap, m = seatSnap(me());
    const out = !!s && !!m && m.anted && m.bought > 0 && valueOf(m.towers) + valueOf(m.staged) === 0 && (s.state === 'waiting' || s.state === 'countdown' || (s.state === 'anteUp' && s.between)) && !m.sittingOut;
    if (out && !S.rebuy) {
      const row = BUY_INS.find(b => b.id === s.buyIn) ?? BUY_INS[0];
      const label = `Rebuy ${format(row.knuts)}`;
      try {
        const paper = createPaper(stage.els.float, { view: 'rebuy', title: 'Out of coins' });
        const p = el('p', { text: `You have no coins left. Buy back in for ${format(row.knuts)}, or sit out.` });
        const go = el('button', { class: 'sp-btn', type: 'button', text: label, onclick: () => { store.send('rebuy'); } });
        const sit = el('button', { class: 'sp-btn', type: 'button', text: 'Sit out', onclick: () => { try { store.send('slider', { bar: 'sitOut', on: true }); } catch (e) { console.warn(e); } } });
        paper.sheet.append(p, el('div', { class: 'sp-row' }, go, sit));
        paper.focus(go);
        S.rebuy = { paper, close: (/** @type {boolean} */ burn) => (burn ? paper.burn() : paper.close()) };
      } catch (e) {
        console.warn('[b2] ui/paper.js unavailable; using the plain rebuy paper', e);
        const p = ui.rebuyPaper({ title: 'Out of coins', text: `Buy back in for ${format(row.knuts)}, or sit out.`, rebuy: label, onRebuy: () => store.send('rebuy'), onSitOut: () => store.send('slider', { bar: 'sitOut', on: true }), reduced });
        S.rebuy = { close: (/** @type {boolean} */ burn) => p.close(burn) };
      }
      emit('coins:rebuy', { seat: me(), state: 'prompt' });
      ui.say('You are out of coins. Rebuy, or sit out.');
    } else if (!out && S.rebuy) {
      S.rebuy.close(true); S.rebuy = null;
      emit('coins:rebuy', { seat: me(), state: 'done' });
    }
  }

  // ── keyboard and proxies ────────────────────────────────────────────────────────────────
  function syncProxies() {
    const L = layout(), m = seatSnap(me());
    if (!L.seats[me()]) return;
    const A = L.seats[me()];
    const pr = (/** @type {{x: number, y: number}} */ c, z = 0.3) => { const q = ctx.project(c.x, c.y, z); return { x: q.x, y: q.y }; };
    const list = towerList();
    const want = new Set(list.map((_, i) => `tower:${i}`));
    for (const id of ui.proxyIds()) if (id.startsWith('tower:') && !want.has(id)) ui.dropProxy(id);
    list.forEach((/** @type {any} */ t, /** @type {number} */ i) => {
      const id = `tower:${i}`;
      ui.proxy(id, 'tower').onkeydown = (/** @type {KeyboardEvent} */ e) => towerKey(e, i);
      ui.proxy(id, 'tower').onfocus = () => { S.focusTower = i; S.keyCount = 0; };
      const sel = S.keyCount && S.focusTower === i ? `, ${S.keyCount} selected` : '';
      ui.setProxy(id, `${NAMES[/** @type {Kind} */ (t.kind)][1]} tower, ${t.count} ${t.count === 1 ? 'coin' : 'coins'}${sel}. Up and Down choose how many, Enter stages them.`, pr({ x: t.x, y: t.y }, (THICK[/** @type {Kind} */ (t.kind)] + 0.036) * t.count / 2));
    });
    const chk = ui.proxy('check', 'check'), fld = ui.proxy('fold', 'fold'), all = ui.proxy('allIn', 'allIn');
    chk.onclick = () => { act(B2.keyboard.clickK); };
    all.onclick = () => { act(0, 'allIn'); };
    fld.onkeydown = e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); keyFoldStart(); } };
    fld.onkeyup = e => { if (e.key === ' ' || e.key === 'Enter') keyFoldStop(); };
    fld.onblur = keyFoldStop;
    const p = planNow();
    ui.setProxy('check', `${p.label}${myTurn() ? '' : ' (not your turn)'}`, pr(A.check, 0.4));
    ui.setProxy('fold', 'Fold: hold Space for a moment', pr(A.fold, 0.3));
    const turnNow = myTurn() && myMode() === 'turn';
    ui.setProxy('allIn', `All in${turnNow ? '' : ' (not your turn)'}`, A.allIn ? pr(A.allIn, 0.3) : null);
    ui.order([...list.map((_, i) => `tower:${i}`), 'check', 'fold', 'allIn']);
    void m;
  }
  /** @param {KeyboardEvent} e @param {number} i */
  function towerKey(e, i) {
    const t = towerList()[i]; if (!t) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { S.keyCount = Math.min(t.count, (S.focusTower === i ? S.keyCount : 0) + 1); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { S.keyCount = Math.max(0, (S.focusTower === i ? S.keyCount : 0) - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); stageByKey(i); return; }
    else return;
    e.preventDefault(); S.focusTower = i;
    emit('coins:select', { seat: me(), kind: t.kind, n: S.keyCount, pan: 0 });
    selCoins.G = selCoins.S = selCoins.K = 0; selCoins[/** @type {Kind} */ (t.kind)] = S.keyCount; refreshSeat(me());
    const base = t, th = THICK[/** @type {Kind} */ (t.kind)] + 0.036;
    field.setGhost(Array.from({ length: S.keyCount }, (_, j) => ({ kind: /** @type {Kind} */ (t.kind), x: base.x, y: base.y, z: th * (t.count - 1 - j) + th / 2 })));
    ui.say(`${S.keyCount} ${NAMES[/** @type {Kind} */ (t.kind)][S.keyCount === 1 ? 0 : 1]} selected`);
    syncProxies();
  }
  /** Enter on a tower: the chosen coins glide to the table, staged (a centre glide) @param {number} i */
  function stageByKey(i) {
    const t = towerList()[i]; if (!t || S.keyCount <= 0 || !canStage()) return;
    const kind = /** @type {Kind} */ (t.kind), n = Math.min(S.keyCount, t.count);
    S.keyCount = 0; selCoins.G = selCoins.S = selCoins.K = 0; field.setGhost([]);
    const th = THICK[kind] + 0.036, motion = clickMotion(0);
    for (let j = 0; j < n; j++) {
      const id = coinId(kind, ++S.counter);
      const top = { x: t.x, y: t.y, z: th * (t.count - 1 - j) };
      const spot = paidSpot(me(), 40 + j + (S.counter % 7) * 0); // staged coins gather to the side of the paid ones
      const dest = toTable(layout().angles[me()], 30 + (j % 3) * 0.6, -4 + ((j / 3) | 0) * 0.3 + (hash(S.counter, j) - 0.5) * 3);
      void spot;
      const e = field.add({ key: `${me()}:${id}`, seat: me(), id, kind, x: top.x, y: top.y, z: top.z, rot: hash(S.counter, j) * 6.28, thrown: true, tint: true, hidden: true });
      refreshSeat(me());
      field.move(e, { to: dest, ms: reduced ? 150 : motion.ms * 0.7, delay: reduced ? 0 : j * motion.gapMs, arc: motion.arcCm, spin: 2, hideUntil: true, ease: 'inOut' });
    }
    refreshSeat(me(), true); updateCheckLabel(); emit('coins:glide', { seat: me(), n, band: 'centre', pan: 0 });
    ui.say(`${n} ${NAMES[kind][n === 1 ? 0 : 1]} staged. ${planNow().label}`);
  }
  function allInByKey() {
    if (!canBet()) return;
    if (S.token === 'thrown') { S.token = 'pedestal'; tokenMesh.visible = false; refreshSeat(me(), true); ui.say('Token taken back'); updateCheckLabel(); return; }
    const ped = table.pedestal.tokenAt(me()); if (!ped) return;
    S.token = 'thrown'; const to = toTable(layout().angles[me()], 24, -3); S.tokenAt = to;
    placeToken(to.x, to.y, 0, 0.4); refreshSeat(me(), true);
    emit('coins:token', { seat: me(), state: 'thrown' }); updateCheckLabel();
    ui.say(`All in token thrown. ${planNow().label}: press Check to commit`);
  }
  function keyFoldStart() {
    if (S.keyHold) return;
    ui.say('Hold to fold');
    S.keyHold = true; foldStart(B2.keyboard.foldHoldMs);
  }
  function keyFoldStop() { if (!S.keyHold) return; S.keyHold = null; foldRelease(); }

  // ── per frame ───────────────────────────────────────────────────────────────────────────
  /** thrown coins hitting the table's pieces (checker stage 3 item 24): the same handlers A4's hands use (table/react.js `hit`) @type {Map<string, Set<string>>} */
  const inside = new Map();
  function coinHits() {
    const R = react();
    if (!R?.targets || !field.physics.count) { inside.clear(); return; }
    const tg = R.targets();
    for (const key of field.physics.ids()) {
      const r = field.physics.read(key);
      if (!r || r.speed < B2.hits.minCmS) continue;
      let set = inside.get(key);
      if (!set) { set = new Set(); inside.set(key, set); }
      let fresh = false;
      /** @type {Set<string>} */ const now = new Set();
      for (const t of tg) {
        const dx = r.x - t.c[0], dy = r.y - t.c[1];
        if (dx * dx + dy * dy > t.r * t.r) continue;
        now.add(t.key);
        if (!set.has(t.key)) fresh = true;
      }
      if (fresh) R.hit({ x: r.x, y: r.y, z: Math.max(0.1, r.z) }, { x: r.vx, y: r.vy, z: r.vz });
      inside.set(key, now);
    }
    for (const key of [...inside.keys()]) if (!field.physics.has(key)) inside.delete(key);
  }
  ctx.onPhase('physics', (/** @type {number} */ dtMs) => {
    if (field.update(dtMs)) ctx.wake('b2:coins');
    coinHits();
    if (S.hold) holdFrame(dtMs);
    remoteFrame();
    if (S.sel) drawSelection(); // the hand moves even when the pointer does not
    else if (S.carry) { const pt = S.samples[S.samples.length - 1]; if (pt) drawCarry(pt); }
    if (S.token === 'held') { const t0 = tip(); if (t0) placeToken(t0.x, t0.y, t0.z - 0.6); }
  });
  addEventListener('resize', () => { syncProxies(); });
  bus.on('stage:context-restored', () => field.restore());
  bus.on('camera:card', () => setTimeout(syncProxies, 400));
  setInterval(() => { if (document.activeElement?.classList?.contains('b2-proxy') || ui.proxyIds().length === 0) syncProxies(); }, 500);

  // seats / you changed: re-lay out everything that depends on it
  bus.on('net:snap', () => {
    const key = `${nSeats()}:${me()}`;
    if (key !== S.shown[0]) { S.shown[0] = key; field.relayout(); turn.relayout(); refreshAll(true); syncProxies(); }
  });

  // ── debug and test API ──────────────────────────────────────────────────────────────────
  /** WP-02 wave 2b row 9: a tower's coins hop in from above (ghost coins fall and the real tower is set at the landing) @param {string} key @param {{kind: Kind, count: number, x: number, y: number, base?: number}} t @param {number} ms @param {() => void} landed */
  function hopIn(key, t, ms, landed) {
    const th = THICK[t.kind] + 0.036, t0 = performance.now(), fromZ = 9;
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / ms), z = fromZ * (1 - k * k);
      field.setExtraGhost(key, Array.from({ length: t.count }, (_, i) => ({ kind: t.kind, x: t.x, y: t.y, z: th * i + th / 2 + z })));
      if (k < 1) setTimeout(step, 16); else { field.setExtraGhost(key, []); landed(); }
    };
    step();
  }
  const api = {
    field, turn, ui, S, leave, arrive,
    /** switch coin input on without a betting turn (tests, the ?bots sandbox) @param {boolean} [on] */
    enable(on = true) { S.force = on; return S.force; },
    plan: planNow,
    /** WP-03: what is lifted in the hand right now, and whether releasing it would bet (ui/ring-hints.js announces it) */
    holding: () => (S.hold ? { kind: S.hold.kind, n: S.hold.n, knuts: S.hold.n * KNUTS[/** @type {Kind} */ (S.hold.kind)], bet: betNow() } : null),
    act,
    settle: settleAction,
    slideTo, fadeAll, magnet,
    applyCoins, sendCoins, myCoinList,
    refresh: () => refreshAll(true),
    towerTop, paidSpot,
    foldStart, foldCancel,
    stageByKey, allInByKey,
    /** a scripted throw for tests: pick `n` coins off tower `tower`, throw with velocity (cm/s) from where the pointer is */
    scriptedThrow(/** @type {number} */ tower, /** @type {number} */ n, /** @type {number} */ vx, /** @type {number} */ vy) {
      const t = towerList()[tower]; if (!t) return 0;
      S.sel = { tower, kind: t.kind, avail: t.count, n: Math.min(n, t.count), maxDown: 9, press: { x: t.x, y: t.y }, at: { x: t.x, y: t.y } };
      selCoins.G = selCoins.S = selCoins.K = 0; selCoins[/** @type {Kind} */ (t.kind)] = S.sel.n;
      const now = performance.now();
      S.samples = [{ t: now - 70, x: t.x, y: t.y }, { t: now, x: t.x + vx * 0.07, y: t.y + vy * 0.07 }];
      releaseSelect({ x: t.x + vx * 0.07 + 5, y: t.y + vy * 0.07 + 5 });
      return S.counter;
    },
    /** the clock's JS time per frame (last 240 ticks), for the perf check */
    work: () => clock.work(),
    physMs: () => ({ ...field.physics.ms }),
    draws: () => stage.stats?.().perFrame ?? null,
    overBank: () => overBank, staged: () => thrownValue(),
    stats: () => ({ ...field.stats(), hand: S.hand, token: S.token, thrown: thrownCoins(), pot: S.pot, rebuy: !!S.rebuy, proxies: ui.proxyIds() }),
  };
  api.hopIn = hopIn;
  /**
   * Fix wave 3 item 8 (the flaky tower count): the buy-in's hop-in used to write tower counts straight into the table,
   * outside this layer's books, so a snapshot or a lift during the drop left a tower a few coins off until the next
   * redraw. The drop now tells this layer what has not landed yet, and the towers are always drawn from one place.
   * @param {number} seat @param {{G: number, S: number, K: number}|null} coins still to land (null = the drop is over)
   */
  api.incoming = (seat, coins) => {
    if (seat < 0 || seat >= 8) return;
    incoming[seat] = coins ? { G: Math.max(0, coins.G | 0), S: Math.max(0, coins.S | 0), K: Math.max(0, coins.K | 0) } : zero();
    refreshSeat(seat, true);
  };
  api.incomingOf = (/** @type {number} */ seat) => ({ ...incoming[seat] });
  api.punch = punch;
  V.coins = api;
  V.lanes.b2 = Object.assign(V.lanes.b2 ?? {}, api);
  updateCheckLabel(); refreshAll(true);
  return api;
}
