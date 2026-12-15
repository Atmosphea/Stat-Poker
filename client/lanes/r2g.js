// @ts-check
// Lane R2G (WP-02 lane G: gauntlet, arm, spark, inkwell) entry, imported by client/main.js.
// `start(app)` runs once the table stage exists; `app` = {stage, store, bus, vc, query, config}.
//
// What it wires:
//   the controller   cursor.configure({table, arm, rel}): the hand goes anywhere, the four spark
//                    phases (hand / out / door / inside), wrist, curl, palm, pointing (controller.js)
//   your arm         client/arm createArm: fixed shoulder (leans in past its reach), soft elbow,
//                    real arm lengths, overlapping plates; client/arm/fade.js ghosts it over your controls
//   releases         kit/gauntlet/release.js: this seat's animation from `snap.seats[i].release`
//   glint            item 85: each gauntlet glints only under a lit spotlight (`snap.seats[j].spot`
//                    of the section it is over): one value per tint-texture row, no extra pass
//   cursor extras    curl, palm, phase, su, sv ride every `cursor` message (contract), through lane C's
//                    presence.addExtra('g', …); lane A4's loop sends them when they change
//   bots             ?gbots=N: N remote seats that wander, curl, flip their palms and send their
//                    sparks out and into their doors (for the remote hands and arms)
// Debug: __vc.lanes.r2g.
import * as THREE from 'three';
import debug from '../debug/r2g.js';
import G2 from '../config/r2g.js';
import { createArm } from '../arm/index.js';
import { bankOf, bankDepth, regionDepth, nearestInRegion, edgeExit } from '../arm/attach.js';
import { patchOwn, leanFade, remoteAlphaAt, ownShadowDepth, setShadowLight, pullForwardTree, ON_TOP } from '../arm/fade.js';
import { createRelease, spinPath } from '../kit/gauntlet/release.js';
import { wristFromUV } from '../kit/gauntlet/wristmap.js';
import { STEEL_PIECES, setGlint, glintOf, glintUniforms } from '../kit/gauntlet/shell.js';
import { signedDistance, sectionIndex, doorPos, toTable, anchors, armHalfWidth, seatAngle } from '../../shared/layout.js';
import { RELEASES, SPARK_PHASES, GAUNTLET_SUBPIECES, TABLE, RING } from '../../shared/config.js';
import { encode } from '../../shared/protocol.js';
import { emit, on } from '../kit/bus.js';
import { clock } from '../kit/util/clock.js';
import { presence } from '../net/presence.js';
import { timed, laneCost, partCost, resetParts } from '../arm/cost.js';
import { toCanonical } from '../table/others.js';
import { engine } from '../kit/audio/index.js';


/** @param {any} app */
export function start(app) {
  const stage = app.stage;
  if (!stage) return;
  const store = app.store, ctx = stage.ctx, G = stage.gauntlet, cursor = stage.cursor;
  const q = /** @type {URLSearchParams} */ (app.query);

  // ── the table the controller needs ──────────────────────────────────────────────────────
  const table = {
    /** signed cm inside the star's outline (+ inside) */
    dist: (/** @type {number} */ x, /** @type {number} */ y) => signedDistance(stage.layout().star, x, y),
    /** which seat's section a point is in (view frame) */
    section: (/** @type {number} */ x, /** @type {number} */ y) => { const L = stage.layout(); return sectionIndex(L.n, x, y, L.you); },
    you: () => stage.layout().you,
    door: () => { const L = stage.layout(); return doorPos(L.n, L.you, L.you); },
    /** this seat's release animation (lane C: snap.seats[i].release, 0–7) */
    release: () => releaseOf(stage.layout().you),
    /** WP-05 item 99: how deep a point is inside your section, bank mat included (+ inside, cm) */
    region: (/** @type {number} */ x, /** @type {number} */ y) => { const L = stage.layout(); return regionDepth(L.n, L.you, L.you, x, y, myBank()); },
    /** WP-05 item 99: the nearest point of your section (where your arm waits while the hand is away) */
    near: (/** @type {number} */ x, /** @type {number} */ y) => { const L = stage.layout(); return nearestInRegion(L.n, L.you, L.you, x, y, myBank()); },
    /** WP-06 item 2: where the line from a (your shoulder) to b (the hand) leaves your section (view cm) */
    exit: (/** @type {number} */ ax, /** @type {number} */ ay, /** @type {number} */ bx, /** @type {number} */ by) => { const L = stage.layout(); return edgeExit(L.n, L.you, L.you, ax, ay, bx, by, myBank(), RING.inner + G2.arm.detach.ringClearCm); },
    /** WP-05 item 102: how deep a point is on your bank mat (+ on it) */
    bank: (/** @type {number} */ x, /** @type {number} */ y) => bankDepth(myBank(), x, y),
  };
  /** your bank mat (lane C's bankOf, or the stand-in), cached per layout */
  let bankKey = '', bankNow = /** @type {any} */ (null);
  const myBank = () => { const L = stage.layout(), k = `${L.n}:${L.you}`; if (k !== bankKey || !bankNow) { bankKey = k; bankNow = bankOf(L.n, L.you, L.you); arm.setN(L.n); } return bankNow; };
  /** @param {number} seat */
  function releaseOf(seat) {
    const r = store.snap?.seats?.[seat]?.release;
    // a test's forced value (sandbox only: the local snapshot is rebuilt) wins; never set by the app
    const f = debug.force?.release?.[seat];
    const v = Number.isInteger(f) ? f : Number.isInteger(r) ? r : 0;
    return ((v % RELEASES.length) + RELEASES.length) % RELEASES.length;
  }

  /**
   * WP-06 item 1: where your hand rests (pointer away): outside the button row and the bank (check 3 #100).
   * @param {any} L @param {any} A
   */
  function restPoint(L, A) {
    // just off your arm of the star on its RIGHT edge, near your point: below the button row, far from the bank (on
    // your left), the inkwell and the counter, so neither the resting hand nor the glow of its ember lies on them
    void A;
    const a = seatAngle(L.n, L.you, L.you), d = TABLE.pointR - G2.rest.inCm;
    const p = toTable(a, d, armHalfWidth(L.n, d) + G2.rest.outCm);
    return { x: p.x, y: p.y };
  }

  // ── your arm and the release animations ───────────────────────────────────────────────
  const arm = createArm({ scene: ctx.scene, steel: G.steel, leather: G.leather, pieceIndex: p => STEEL_PIECES.indexOf(p) + 1, lod: ctx.tier() === 'low' ? 1 : 0 });
  const rel = createRelease(G);
  arm.setN(stage.layout().n);
  // ── WP-03 (checker I-3): your arm and hand fade to a ghost over your own Check / Call / Fold,
  // towers and token (the lit fingertip stays); leaning past the arm's reach fades the shoulder ──
  const fadeOwn = patchOwn([G.steel, G.leather, /** @type {any} */ (G).rivet], ctx.camera);
  // (ghosted, they draw after the table's labels and rings, or they hide them: config fade.renderOrder)
  for (const o of [G.root, arm.root]) o?.traverse((/** @type {any} */ m) => { if (m.isMesh) m.renderOrder = G2.fade.renderOrder; });
  // WP-08 item 111: your hand and arm are drawn over everything on the table (bank, coins, Ante up, mat buttons)
  pullForwardTree([G.root, arm.root]);
  // WP-06 item 1 (check 3 #100): your arm's and hand's shadow never falls on your own controls either
  const shadowDepth = ownShadowDepth();
  const castersOwn = () => {
    const list = /** @type {any[]} */ ([]);
    arm.root.traverse((/** @type {any} */ m) => { if (m.isMesh && m.castShadow) list.push(m); });
    G.root.traverse((/** @type {any} */ m) => { if (m.isMesh && m.castShadow) list.push(m); });
    ctx.scene.traverse((/** @type {any} */ m) => { if (m.isMesh && m.castShadow && /^gauntlet-proxy/.test(m.name) && !list.includes(m)) list.push(m); });
    for (const m of list) m.customDepthMaterial = shadowDepth;
    return list.length;
  };
  let castersN = castersOwn(), castersAt = 0;
  let ctlKey = '';
  const L0 = () => stage.layout();
  const tipF = new THREE.Vector3();
  ctx.onPhase('physics', timed(() => {
    // (which of your mat buttons are up: 'turn' = All in · main · Fold, 'ante' = the main button only, 'none' = an empty mat)
    const bm = /** @type {any} */ (stage).table?.buttons?.mode?.(L0().you)?.mode ?? 'turn';
    const L = stage.layout(), A = anchors(L.n, L.you, L.you), key = `${L.n}:${L.you}:${A.check.r}:${A.check.x.toFixed(2)}:${A.bank?.radius}:${bm}`;
    if (key !== ctlKey) {
      ctlKey = key;
      // WP-06 item 1: every control of yours: the mat buttons (Check / Call / Raise / Ante up share the main
      // button's place; All in; Fold), the bank mat (its whole disc), the counter, the towers, the inkwell
      // (the bank is its real half disc: w = 10 + the angle into it; see fade.js vcCtlDist)
      const B = A.bank, bankC = B ? { x: B.centre.x, y: B.centre.y, r: B.radius, w: 10 + (B.a0 + B.a1) / 2 } : null;
      // (a button spot counts only while its button is up: over an empty mat the arm stays whole)
      const btn = bm === 'none' ? [] : bm === 'ante' ? [A.check] : [A.check, A.fold, A.allIn];
      const list = [...btn, bankC, A.bankCounter, A.inkwell, ...(A.towers ?? [])].filter(Boolean);
      list.slice(0, 12).forEach((/** @type {any} */ c, i) => fadeOwn.uVcCtl.value[i].set(c.x, c.y, c.r, c.w ?? 0));
      fadeOwn.uVcCtlN.value = Math.min(12, list.length);
      // the hand's rest: below your button row, right of centre (away from the bank on your left), on your mat
      cursor.setRest?.(restPoint(L, A));
      castersN = castersOwn();
    }
    // (the gauntlet's merged meshes are rebuilt on a tier change: re-attach the depth material now and then)
    if (++castersAt % 120 === 0) { castersOwn(); pullForwardTree([G.root, arm.root]); }
    setShadowLight(ctx.lights.key.position);
    G.helpers.pointerTip.getWorldPosition(tipF);
    fadeOwn.uVcTip.value.copy(tipF);
    const S = arm.shoulder;
    fadeOwn.uVcShO.value.set(S.x, S.y, S.z, leanFade(S.lean ?? 0));
    // WP-05 pass 2 (item 103): chalice mode: hand and arm fade out (then hide: no draws, no shadow)
    // WP-09 item 134: with `keepVisible` the hand stays drawn while it rests outside the threshold ring
    const vk = G2.chalice?.keepVisible ? 0 : (cursor.veilK ?? 0), e = vk * vk * (3 - 2 * vk);
    fadeOwn.uVcAll.value = 1 - e;
    // (WP-06 tests: `testHideOwn` hides both for a shown / hidden pixel comparison)
    const show = vk < 0.999 && !debug.testHideOwn;
    const showHand = show && !debug.testHideHand;
    if (G.root.visible !== showHand || (arm.root && arm.root.visible !== show)) { G.root.visible = showHand; if (arm.root) arm.root.visible = show; ctx.markShadows?.('g:veil'); }
    if (vk > 0 && vk < 1) ctx.wake?.('g:veil');
  }, 'fade'));
  // ── WP-02 wave 2b (audit rows 4, 5): the hand's targets and its real pose ────────────────
  // Targets: every seat's towers, Check / Fold, inkwell and the all-in pedestal (you can reach
  // other players' controls). Pose: display (inkwell open) > carry (lifted coins or the token in
  // hand) > pinch (pressing on a tower) > tap (pressing on a button) > point (near a target).
  /** @type {{key: string, list: {kind: 'tower'|'button', seat: number, x: number, y: number, r: number}[]}} */
  let tg = { key: '', list: [] };
  const targets = () => {
    const L = stage.layout(), key = `${L.n}:${L.you}`;
    if (tg.key === key) return tg.list;
    /** @type {{kind: 'tower'|'button', seat: number, x: number, y: number, r: number}[]} */ const list = [];
    for (let i = 0; i < L.n; i++) {
      const A = anchors(L.n, i, L.you);
      for (const t of A.towers) list.push({ kind: 'tower', seat: i, x: t.x, y: t.y, r: t.r });
      for (const c of [A.check, A.fold, A.inkwell]) list.push({ kind: 'button', seat: i, x: c.x, y: c.y, r: c.r });
      list.push({ kind: 'button', seat: i, x: A.pedestal.x, y: A.pedestal.y, r: Math.max(A.pedestal.w, A.pedestal.h) / 2 });
    }
    tg = { key, list };
    return list;
  };
  let inkOn = false, carrying = false, tokenHeld = false;
  // wave 2b task 2: each release has its own sound (client/audio/recipes/r2g.js)
  on('release:play', (/** @type {any} */ d) => {
    if (!RELEASES.includes(d?.anim)) return;
    try { engine.play(`release.${d.anim}`, { pan: 0 }); } catch { /* sound is never fatal */ }
  });
  on('ink:dip', () => { inkOn = true; }); on('ink:open', () => { inkOn = true; }); on('ink:close', () => { inkOn = false; });
  on('coins:lift', (/** @type {any} */ d) => { if (d?.seat === undefined || d.seat === stage.layout().you) carrying = true; });
  for (const ev of ['coins:drop', 'coins:take-back', 'coins:throw']) on(ev, () => { carrying = false; });
  on('coins:token', (/** @type {any} */ d) => { tokenHeld = d?.state === 'held'; });
  /** the nearest target to the pointer: {t, d} (d = cm outside its edge, < 0 inside) */
  const nearest = () => {
    const g = cursor.ground();
    if (!g) return null;
    let best = null, bd = Infinity;
    for (const t of targets()) { const d = Math.hypot(g.x - t.x, g.y - t.y) - t.r; if (d < bd) { bd = d; best = t; } }
    return best ? { t: best, d: bd } : null;
  };
  /** the pose the table asks for (null: the controller's own) */
  const poseHint = () => {
    if (inkOn) return 'display';
    if (carrying || tokenHeld) return 'carry';
    const n = nearest();
    if (!n) return null;
    if (cursor.mouseDown && n.d < G2.pose.pressCm) return n.t.kind === 'tower' ? 'pinch' : 'tap';
    if (n.d < G2.pose.pointCm) return 'point';
    return null;
  };
  const wirePose = () => (inkOn ? 'display' : cursor.extras().pose);
  // ── WP-03 I-2 (with lane P): the spark never goes in on your turn, with coins in your hand or with
  // your card up; when your turn starts while it is in, it comes back to your hand by itself ──
  let cardUp = false;
  on('card:up', () => { cardUp = true; }); on('card:down', () => { cardUp = false; });
  on('coins:hold', (/** @type {any} */ d) => { if (d?.seat === undefined || d.seat === stage.layout().you) carrying = (+(d?.n) || 0) > 0; });
  const myTurn = () => { const s = store.snap; return !!s && s.state === 'hand' && s.step === 'bet' && s.turn === store.seat && store.seat !== null && store.seat !== undefined; };
  // (tests on the sandbox table: force a reason, or 'none' to ignore the sandbox's own turns)
  /** @type {any} */ (table).blocked = () => { const f = debug.force?.blocked ?? null; if (f === 'none') return null; return f || (myTurn() ? 'turn' : carrying || tokenHeld ? 'coins' : cardUp ? 'card' : null); };
  const recallOnTurn = () => { if (myTurn() || debug.force?.blocked === 'turn') cursor.recall('turn'); };
  on('net:snap', recallOnTurn); on('game:turn', recallOnTurn);
  /** the reasons the spark was brought back from the door (debug: turn, pot, …) */
  const backs = /** @type {string[]} */ ([]);
  on('spark:phase', (/** @type {any} */ d) => { if (d?.why && d.seat === table.you()) { backs.push(d.why); if (backs.length > 20) backs.shift(); } });
  // ── WP-03 pass 2 (first-timer): a refused entry is never silent ─────────────────────────
  // A short note by your door says why the spark stayed in your hand, and what to do instead.
  const REFUSED = {
    approach: 'Start outside the ring, then move straight in to your door', push: 'Push on in past the ring to send your spark',
    mouth: 'Straight in: aim at your door, the gap facing you',
    direction: 'Move toward your door to go in',
    still: 'Move toward your door to go in',
    turn: 'Your turn: act first, then go in',
    coins: 'Put your coins down first',
    card: 'Lower your card first',
  };
  const refusedEl = document.createElement('div');
  refusedEl.className = 'g-refused';
  refusedEl.setAttribute('role', 'status');
  Object.assign(refusedEl.style, {
    position: 'fixed', zIndex: '44', pointerEvents: 'none', transform: 'translate(-50%, -100%)',
    padding: '5px 12px', borderRadius: '12px', background: 'rgba(18,12,7,.82)', color: '#f3e6c8',
    font: '15px/1.25 "IM Fell English", Georgia, serif', whiteSpace: 'nowrap', boxShadow: '0 2px 10px rgba(0,0,0,.45)',
    transition: 'opacity 220ms linear', opacity: '0',
  });
  document.body.append(refusedEl);
  let refusedAt = -1e9, refusedTimer = 0;
  on('spark:refused', (/** @type {any} */ d) => {
    if (!d || d.seat !== table.you()) return;
    // WP-05 pass 2 (lane P): no door notes while chalice mode is entering or on (you are already in)
    if (document.body.dataset.chalice || cursor.veiled) return;
    const why = /** @type {keyof typeof REFUSED} */ (d.why);
    const now = performance.now();
    // the same note at most every 1.2 s (a hand wobbling on the ring)
    if (now - refusedAt < 1200 && refusedEl.dataset.why === why) return;
    refusedAt = now;
    const dp = table.door(), sp = stage.project(dp.x * 1.6, dp.y * 1.6, 6);
    refusedEl.textContent = REFUSED[why] ?? 'Not now';
    refusedEl.dataset.why = why;
    Object.assign(refusedEl.style, { left: `${Math.round(sp.x)}px`, top: `${Math.round(sp.y - 18)}px`, opacity: '1' });
    clearTimeout(refusedTimer);
    refusedTimer = setTimeout(() => { refusedEl.style.opacity = '0'; }, 2200);
  });
  // a note already showing goes as soon as chalice mode starts
  on('pot:chalice', (/** @type {any} */ d) => { if (d?.on) { clearTimeout(refusedTimer); refusedEl.style.opacity = '0'; } });
  cursor.configure({ table, arm, rel, pose: poseHint });
  // (the arm's pieces read your hand's row of the tint texture: they wear your colours already)

  // ── item 85: the glint under a lit spotlight ───────────────────────────────────────────
  const tipW = new THREE.Vector3();
  let glintOn = false;
  /** spotlight brightness over a view-frame point (0 = none) @param {number} x @param {number} y */
  // pass 3: the section and the on-table test change only when a hand moves (or the layout does):
  // cached per caller key, recomputed after 0.3 cm (signedDistance over the star was ~1 ms a frame
  // at 8 seats); the spot value itself is read fresh
  /** @type {Map<string|number, {x: number, y: number, L: any, j: number}>} */ const spotMemo = new Map();
  const spotAt = (x, y, key = 'own') => {
    const L = stage.layout();
    let m = spotMemo.get(key);
    if (!m || m.L !== L || Math.abs(m.x - x) > 0.3 || Math.abs(m.y - y) > 0.3) {
      const on = signedDistance(L.star, x, y) >= -4;
      m = { x, y, L, j: on ? sectionIndex(L.n, x, y, L.you) : -1 };
      spotMemo.set(key, m);
    }
    const j = m.j;
    if (j < 0) return 0;
    const s = store.snap?.seats?.[j];
    return typeof s?.spot === 'number' ? s.spot : (debug.force?.spot?.[j] ?? 0); // lane C: snap.seats[i].spot, 0..1
  };
  ctx.onPhase('physics', timed((/** @type {number} */ _dt, /** @type {number} */ t) => {
    glintUniforms.uVcTime.value = t / 1000;
    G.helpers.pointerTip.getWorldPosition(tipW);
    let any = false;
    const mine = spotAt(tipW.x, tipW.y);
    setGlint(null, mine); any ||= mine > G2.glint.min;
    for (const f of ctx.scene.children) {
      if (!f.name.startsWith('others:seat:')) continue;
      const seat = +f.name.slice(12), g = f.children.find(c => c.name.startsWith('gauntlet-remote-'));
      if (!g?.visible) { setGlint(seat, 0); continue; }
      const tip = /** @type {any} */ (g).userData.tipWorld;
      const k = tip ? spotAt(tip.x, tip.y, seat) : 0;
      setGlint(seat, k); any ||= k > G2.glint.min;
    }
    glintOn = any;
  }, 'r2g'));
  ctx.keepAwake(() => glintOn, 'r2g:glint');

  // ── cursor extras (contract): curl, palm, phase, su, sv through lane C's presence ────────
  presence.addExtra('g', () => ({ ...cursor.extras(), pose: wirePose() }));
  let lastKey = '';
  ctx.onPhase('physics', () => {
    const e = cursor.extras();
    const key = `${e.palm}:${e.phase}:${Math.round(e.curl * 10)}:${wirePose()}`;
    if (key === lastKey) return;
    lastKey = key;
    emit('gauntlet:pose', { seat: stage.layout().you, wrist: cursor.wrist(), palm: e.palm, curl: e.curl, pose: wirePose() });
    // audit rows 4–5: lane A4 sends only within 450 ms of real input, so a pose or phase that changes
    // while the pointer stands still (a press becoming a pinch, the spark going in) goes out here
    const pk = `${wirePose()}:${e.phase}:${e.palm}`;
    if (pk !== lastWire && store.seat !== null && store.seat !== undefined) {
      lastWire = pk;
      const L = stage.layout();
      G.helpers.pointerTip.getWorldPosition(tipV);
      const c = toCanonical(L.n, L.you, tipV.x, tipV.y);
      emit('presence:move', { x: c.x, y: c.y, z: tipV.z, pose: 'hover', mode: cursor.mode, ...presence.collectExtras() });
    }
  });
  let lastWire = '';
  const tipV = new THREE.Vector3();

  // ── ?gbots=N: remote seats that do everything a player's hand does ────────────────────
  const nBots = parseInt(q.get('gbots') ?? '', 10);
  /** @type {number[]} */ let botSeats = [];
  const BOT_POSES = ['hover', 'point', 'pinch', 'carry', 'tap', 'display'];
  if (nBots > 0) startBots(nBots);
  /** @param {number} n */
  function startBots(n) {
    const L = stage.layout();
    botSeats = Array.from({ length: Math.min(n, L.n - 1) }, (_, k) => (L.you + 1 + k) % L.n);
    const tick = () => {
      const t = clock.now(), L2 = stage.layout();
      const cursors = botSeats.filter(s => s < L2.n).map((s, i) => {
        const a = -Math.PI / 2 - s * 2 * Math.PI / L2.n; // canonical frame: seat s's axis
        const cyc = (t / 1000 + i * 2.7) % 12;
        // 0–6 s wander their section and over to the next; 6–8 s into the door; 8–10 s off the edge; 10–12 back
        let d = 34 + 12 * Math.sin(t / 900 + i), lat = 14 * Math.sin(t / 650 + i * 2.1);
        /** @type {string} */ let phase = 'hand';
        if (cyc > 6 && cyc < 8) { d = 9; lat = 0; phase = cyc > 6.5 ? 'inside' : 'door'; }
        else if (cyc > 8 && cyc < 10) { d = 62; lat = 55; phase = 'out'; }
        const p = toTable(a, d, lat);
        const u = 0.5 + 0.45 * Math.sin(t / 1300 + i), v = 0.5 + 0.35 * Math.sin(t / 1700 + i * 1.7);
        return {
          seat: s, x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: 4, pose: phase === 'hand' ? BOT_POSES[Math.floor(t / 1200 + i) % BOT_POSES.length] : 'hover', mode: phase === 'hand' ? 'gauntlet' : 'spark',
          curl: Math.sin(t / 400 + i) > 0.6 ? 0.5 : 0, palm: Math.floor(t / 5000 + i) % 2 === 1, phase,
          su: +Math.max(0, Math.min(1, u)).toFixed(3), sv: +Math.max(0, Math.min(1, v)).toFixed(3),
        };
      });
      try { store.apply(encode('cursor', { cursors }, 's2c')); } catch (e) { console.warn('[r2g] bot cursor', e); }
      if (botSeats.length) clock.after(1000 / G2.bots.hz, tick);
    };
    tick();
  }

  // ── WP-08 item 113: the wooden settings box on its black marble (client/table/slider-box.js) ─────────
  // Each switch goes out as `slider:set {bar, on}` (lane C turns it into cashOut / slider / spotlight and the local
  // settings); the host's engraved plate emits `settings:box {action: 'host'}` (lane C opens the game settings).
  const box = /** @type {any} */ (stage).table?.pieces?.slider ?? null;
  if (box) {
    box.onToggle((/** @type {string} */ bar, /** @type {boolean} */ on) => emit('slider:set', bar === 'sound' ? { bar, on, value: on ? 1 : 0 } : { bar, on }));
    box.onPlate(() => { const d = { action: 'host', handled: false }; emit('settings:box', d); });
    const hostNow = () => { box.hostPlate(!!store.host && !!store.snap); };
    box.layout(stage.layout(), stage.layout().you);
    on('net:snap', hostNow); hostNow();
    // the spotlight's switch follows `__vc.spotlight` (lane C keeps it) when it changes elsewhere
    let spotSeen = false;
    // a hand sweeping through the box knocks it; the camera moving (zoom, a new seat) places it again
    const tipNow = new THREE.Vector3(), tipWas = new THREE.Vector3(); let tipT = 0, camKey = '', camWait = '', boxFrames = 0;
    ctx.onPhase('physics', () => {
      const t = performance.now();
      G.helpers.pointerTip.getWorldPosition(tipNow);
      const dt = (t - tipT) / 1000;
      if (tipT && dt > 0 && dt < 0.2 && G.root.visible) box.hit(tipNow.x, tipNow.y, tipNow.distanceTo(tipWas) / dt);
      tipWas.copy(tipNow); tipT = t;
      if (++boxFrames % 30 === 0) {
        const c = ctx.camera, L = stage.layout(), k = `${L.n}:${L.you}:${c.position.x.toFixed(1)}:${c.position.y.toFixed(1)}:${c.position.z.toFixed(1)}:${/** @type {any} */ (c).fov}:${/** @type {any} */ (c).aspect?.toFixed(3)}`;
        // WP-09 item 131 (the zoom's stutter: this search costs ~400 ms and ran every 30 frames while the camera moved):
        // the box is placed again only once the camera has come to rest (the same view on two checks in a row)
        // …and only at the plain view: zoomed in (or looking along the table) it keeps the place it had
        const zs = stage.zoom?.state?.(), plainView = !zs || (Math.abs(zs.z - zs.plain) < 0.5 && !zs.hyper && !zs.hyperK);
        if (plainView && k !== camKey) { if (k === camWait) { camKey = k; camWait = ''; box.layout(L, L.you); } else camWait = k; }
        const sp = !!(/** @type {any} */ (app.vc ?? {}).spotlight?.on);
        if (sp !== spotSeen) { spotSeen = sp; if (box.isOn('spotlight') !== sp) box.set('spotlight', sp); }
      }
    });
  }

  Object.assign(debug, {
    started: true, arm, rel, table, releaseOf,
    /** WP-08 item 113: the wooden box (client/table/slider-box.js) and its screen rect (px) */
    box,
    boxRect: () => {
      if (!box?.group?.visible) return null;
      const ps = box.footprint().map((/** @type {THREE.Vector3} */ v) => stage.project(v.x, v.y, v.z));
      const xs = ps.map((/** @type {any} */ p) => p.x), ys = ps.map((/** @type {any} */ p) => p.y);
      return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
    },
    /** WP-06 tests: shared/layout.js anchors (view frame) @param {number} n @param {number} i @param {number} you */
    anchors: (n, i, you) => anchors(n, i, you),
    /** WP-06 tests: pause / resume the one clock (0 pauses: a still frame for pixel comparisons) @param {number} x */
    timeScale: (x) => clock.setScale(x),
    /** WP-06 item 2: the carved ring's radius (cm) */
    ringInner: () => RING.inner,
    /** WP-06 item 1: the hand's rest point now (view cm) */
    rest: () => cursor.restAt,
    /** tests on a sandbox table only (no server, no snapshot): what a server would say. Never set
     * by the app; with a server the snapshot's values win. */
    force: { release: /** @type {Record<number, number>} */ ({}), spot: /** @type {Record<number, number>} */ ({}), blocked: /** @type {string|null} */ (null) },
    /** WP-03 I-2 tests (sandbox): pretend it is your turn / you hold coins / your card is up @param {string|null} why */
    setBlocked: (why) => { debug.force.blocked = why; return true; },
    blocked: () => /** @type {any} */ (table).blocked(),
    lastEntry: () => cursor.lastEntry,
    /** WP-05 tests: a remote cursor as the server would relay it (canonical frame) @param {any} c */
    injectCursor: (c) => { store.apply(encode('cursor', { cursors: [c] }, 's2c')); return true; },
    /** WP-05 item 99 (tests): how deep (x, y) (view cm) lies in seat's section incl. its bank mat (+ inside) @param {number} seat @param {number} x @param {number} y */
    regionOf: (seat, x, y) => { const L = stage.layout(); return regionDepth(L.n, seat, L.you, x, y); },
    /** WP-05 item 102: your bank mat (lane C's bankOf or the stand-in), view frame */
    bank: () => { const b = myBank(); return { centre: { ...b.centre }, radius: b.radius, a0: b.a0, a1: b.a1, real: !!b.real }; },
    /** WP-03 pass 2: the refusal note now ('' when hidden) */
    /** the reasons the spark came back from the door, oldest first */
    backs: () => backs.slice(),
    refusedNote: () => (refusedEl.style.opacity === '1' ? refusedEl.textContent : ''),
    /** WP-03 I-3: your arm and hand's fade uniforms (tests flip uVcGhostOn) */
    fadeOwn,
    /** WP-08 item 111: hands and arms over everything (`onTop.value = 0` puts them back in the scene's depth, tests) */
    onTop: ON_TOP,
    /** items 34, 80: the wrist map (tests) @param {number} u @param {number} v */
    wristFromUV: (u, v) => wristFromUV(u, v),
    /** the steel pieces in tint-row order (tests) */
    steelPieces: STEEL_PIECES,
    /** WP-03 I-3: the remote fade's CPU twin @param {number} x @param {number} y @param {number} seatA @param {number} n */
    remoteAlphaAt: (x, y, seatA, n, ndc) => remoteAlphaAt(x, y, seatA, n, ndc),
    /** WP-04 tests: your Check / Fold rings and the token on screen (px centre, px radius) */
    anchorsMine: () => {
      const L = stage.layout(), A = anchors(L.n, L.you, L.you);
      /** @param {{x: number, y: number, r: number}} c */
      const at = c => { const p = stage.project(c.x, c.y, 0), e = stage.project(c.x + c.r, c.y, 0); return { x: Math.round(p.x), y: Math.round(p.y), r: Math.max(8, Math.round(Math.hypot(e.x - p.x, e.y - p.y))) }; };
      return { fold: at(A.fold), check: at(A.check), token: at({ x: A.pedestal.x, y: A.pedestal.y, r: Math.max(A.pedestal.w, A.pedestal.h) / 2 }) };
    },
    /** WP-04 tests: your Fold ring's centre (view cm) */
    foldAt: () => { const L = stage.layout(), A = anchors(L.n, L.you, L.you); return { x: A.fold.x, y: A.fold.y, r: A.fold.r }; },
    /** WP-04 tests: the 18 sub-pieces (14 finger segments + 4 arm pieces) */
    subpieces: () => [...GAUNTLET_SUBPIECES],
    /**
     * WP-04 tests (item 3): your hand's leather: the share of palm-side triangles whose winding faces
     * OUT (away from the hand's middle, at the bind pose), the stitch count and the palm's relief.
     */
    leatherFacing: () => {
      const L = /** @type {any} */ (G.model.leather), g = L.geometry, P = g.attributes.position, I = g.index, T = g.attributes.vcLeath;
      const c = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), n = new THREE.Vector3(), m = new THREE.Vector3();
      g.computeBoundingBox(); g.boundingBox.getCenter(c);
      // the hand bone's axis at the bind pose: points along it; "out" = away from the nearest axis point
      const hand = L.skeleton.bones.find((/** @type {any} */ x) => /hand$/.test(x.name)), inv = L.skeleton.boneInverses[L.skeleton.bones.indexOf(hand)];
      let out = 0, tot = 0;
      const palm = g.userData.tubes?.find((/** @type {any} */ x) => x.name === 'palm') ?? { start: 0, end: I.count };
      for (let t = palm.start; t < palm.end; t += 3) {
        const i0 = I.getX(t), i1 = I.getX(t + 1), i2 = I.getX(t + 2);
        if (T && T.getX(i0) > 0.5) continue; // a stitch
        a.fromBufferAttribute(P, i0); b.fromBufferAttribute(P, i1); d.fromBufferAttribute(P, i2);
        m.copy(a).add(b).add(d).divideScalar(3).applyMatrix4(inv);
        if (m.x < 2 || m.x > 9.4 || m.z > -0.3) continue; // the palm side of the palm (hand frame)
        n.subVectors(b, a).cross(d.sub(a)).transformDirection(inv);
        tot++; if (n.z < 0) out++;
      }
      let stitches = 0; if (T) for (let i = 0; i < T.count; i++) if (T.getX(i) > 0.5) stitches++;
      return { outward: +(out / Math.max(1, tot)).toFixed(3), palmTris: tot, stitches: Math.round(stitches / 6), lod: /** @type {any} */ (G).lod ?? G.model?.lod ?? null };
    },
    /** WP-04 tests (item 5): the leather joint inside your arm's couter (vertices on the elbow bone) */
    elbowFilled: () => {
      const m = /** @type {any} */ (ctx.scene.getObjectByName('arm-leather'));
      if (!m) return { jointVerts: 0 };
      const si = m.geometry.attributes.skinIndex, bi = m.skeleton.bones.findIndex((/** @type {any} */ x) => /elbow$/.test(x.name));
      let k = 0; for (let i = 0; i < si.count; i++) if (si.getX(i) === bi) k++;
      return { jointVerts: k, bone: m.skeleton.bones[bi]?.name ?? null };
    },
    /** WP-04 tests: hide / show every remote hand and arm (the pixels they change on your controls) @param {boolean} on */
    remotesVisible: (on) => {
      const o = /** @type {any} */ (app.vc)?.others ?? /** @type {any} */ (globalThis).__vc?.others;
      ctx.scene.traverse((/** @type {any} */ m) => { if (/^others:|^arms-remote$/.test(m.name)) m.visible = on; });
      for (const h of o?.hands?.values?.() ?? []) if (h.g.model.leather) h.g.model.leather.visible = on;
      /** @type {any} */ (ctx).wake?.('test');
      return true;
    },
    /** WP-03 item 47: each animation's spin path, sampled (a signature per animation) */
    spinSig: () => G2.release.anims.map(a => [0.2, 0.4, 0.6, 0.8].map(f => { const q = spinPath(a.style, f, a.turns, 0); return `${q.ox.toFixed(2)},${q.oy.toFixed(2)}`; }).join('|')),
    /** @param {number} seat @param {number} v */
    setSpot: (seat, v) => { const s = store.snap?.seats?.[seat]; if (s) s.spot = v; else debug.force.spot[seat] = v; return true; },
    /** @param {number} seat @param {number} k */
    setRelease: (seat, k) => { debug.force.release[seat] = k; return true; },
    glint: (/** @type {number|null} */ seat) => glintOf(seat),
    state: () => ({ ...cursor.state(), wrist: cursor.wrist(), extras: cursor.extras(), arm: arm.read() }),
    extras: () => ({ ...cursor.extras(), pose: wirePose() }),
    targets: () => targets(), nearest: () => nearest(), poseHint: () => poseHint(),
    palm: (/** @type {boolean} */ on) => cursor.setPalm(on),
    lend: (/** @type {boolean} */ on) => cursor.lend(on),
    chalice: (/** @type {boolean} */ on) => cursor.chalice(on),
    bots: (/** @type {number} */ n) => startBots(n),
    stopBots: () => { botSeats = []; },
    /** play a release on your hand now (review / screenshots) @param {number} k */
    play: (k) => rel.play(k, clock.now()),
    phases: SPARK_PHASES,
    /** the clock's JS work per frame (ms: last, avg, worst over its ring) */
    work: () => clock.work(),
    /** lane G's own JS per frame (controller, remote hands and arms, glint) */
    cost: () => laneCost(),
    parts: () => partCost(), resetParts: () => resetParts(),
  });
  void on;
}
