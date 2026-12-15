// @ts-check
/**
 * Into the chalice (WP-02 items 62, 63, 64; lane P).
 *
 * 62  Entry. Lane G flies your spark straight into your door (`spark:phase {phase: 'door'}`). The arch
 *     lights from inside and brightens as it receives; for your own spark the whole scene swells for the
 *     beat (exposure and bloom up, a warm light from inside the door throwing shadows out across your
 *     section); then the spark spirals up the centre of the chalice into the bowl. Other seats' sparks
 *     get the same receiving glow (no lighting swell: that beat is yours).
 * 63  Chalice mode, while your spark is inside: `pot:chalice {seat, on: true}` (lane G fades your
 *     gauntlet's cursor to 50 %). Your pointer is captured: the whole screen maps onto a patch of the
 *     bowl's far inner wall (the side you can see) and your spark is the glowing engraving that moves
 *     on it. Moving stirs the Pensieve; clicking punches light and colour into it. The only way out is
 *     down: pull the spark to the bottom of the wall and keep pulling: it runs down the path and out of
 *     your door, back to where your gauntlet rests (`pot:chalice {on: false}`; lane G catches it).
 *     A one-line cue at the bottom says so, with a glowing chevron that brightens as you near the exit.
 * 64  Every stir and click goes to the server (`potTouch`, ≤ 15 / s) and everyone's comes back
 *     (`game:potTouch`): the Pensieve reacts to all of them, in each seat's colour.
 *
 * WP-03 (fix wave, I-2 with lane G): entering is deliberate. Lane G only sends the spark to the door on a
 * clear move toward it; this module refuses it anyway (and hands the spark back: `pot:chalice {on:false}`)
 * during your own turn, while you hold coins, or while your card is up. When your turn starts while you are
 * inside, the spark is released back to your hand by itself. Esc is a second way out (besides the path).
 * The cue hides while your card is up (I-16).
 *
 * WP-05 item 103 (the owner's flow rewrite): the pointer is remapped, never shown outside the bowl. `mapToBowl`
 * (pot/bowl-map.js) integrates your screen-mouse deltas into a point confined to the bowl's opening, slow
 * (one screen of travel ≈ one bowl radius), with a soft wall at the rim. The spark rides that point on the
 * liquid; the dot that shows it fades out once the spark has spun up, and from then on only the liquid shows
 * your movement (gentle: config r2p.pensieve.gain). The system cursor is hidden. Ways out, all said in the
 * cue: Esc, your turn, and a sustained pull down past the NEAR rim (your side). The entry is one blend: the
 * view leans in toward the bowl while the dot glides from where your pointer was into the bowl.
 *
 * WP-08 item 114 (the owner's play-test: "the real mouse is never captured … only the display of the spark is inside
 * the chalice"): there is no pointer lock at all. The spark goes in the moment it touches your door. While the real
 * pointer stays inside a region round the chalice on screen (config r2p.mode.region), the spark is DRAWN on the liquid
 * at the bowl point that matches the pointer (pot/bowl-map.js regionToBowl); the system cursor is hidden only over
 * the 3D table there. Everything else is the real pointer: move it out of the region (onto your mat, a button, the
 * settings box, a paper) and the spark comes home; a normal cursor shows over every HTML control and every click
 * goes where it lands. Esc, your turn, the ante step and the showdown bring the spark home too.
 *
 * WP-09 items 117, 120, 134 (the owner's round 4 play-test): the spark may go in during the ante step, and going in there IS
 * your Ante up (`ante`), so "both sparks in" starts the hand. Leaving is only a quick downward flick of the pointer over
 * the table (config r2p.mode.flick), Esc, your turn or the showdown: the pointer leaving the region round the chalice,
 * crossing an HTML control or leaving the window never brings the spark home. Outside the region the spark stays in the
 * bowl and the pointer is the normal one (`body[data-chalice="out"]`), so Ante up, the box and the papers take clicks.
 *
 * Ready: your spark going in is your ready (as the door click was in round 1: item 44); leaving is
 * pulling out. pot/ready.js asks this module before it plays your seat's ride (`owns`).
 */
import * as THREE from 'three';
import C from '../config/r2p.js';
import { seatAngle } from '../../shared/layout.js';
import { LIMITS } from '../../shared/config.js';
import { clock } from '../kit/util/clock.js';
import { BLOOM_LAYER } from '../kit/scene/placeholders.js';
import { engine } from '../kit/audio/index.js';
import { wallPoint, touchWire, touchFromWire } from './chalice-wall.js';
import { mapToBowl, nearRim, bowlToPot, regionToBowl, regionR, outside } from './bowl-map.js';

/** @param {string} name @param {any} [o] */
const play = (name, o = {}) => { try { engine.play(name, o); } catch { /* sound is optional */ } };

const E = C.entry, M = C.mode;
/** seat colours for the touches (the Pensieve shows whose stir it was) */
export const SEAT_TOUCH = ['#ffd27a', '#7ad8ff', '#ff8fb0', '#a8ff8a', '#c69bff', '#ffb36b', '#7affe0', '#fff28a'];

export { wallPoint, touchWire, touchFromWire };

/**
 * @param {{stage: any, store: any, bus: {on: Function, emit: Function}}} o
 */
export function createChaliceMode(o) {
  const { stage, store, bus } = o;
  const ctx = stage.ctx, pot = stage.pot;
  const R = ctx.renderer;
  const layout = () => stage.layout();
  const mySeat = () => layout().you;
  const bowl = () => {
    if (pot.chalice.active) return pot.chalice.geometry().bowl;
    const b = /** @type {any} */ (pot).anchors.bowl();
    return { floorZ: b.z - 2.5, rimZ: b.z + 2.4, innerR: 6.6 };
  };

  // ── the door light (item 62): a warm spot from inside your door, shadows on only for the beat ──
  const spot = new THREE.SpotLight('#ffcf8a', 0, E.doorLightRange, 0.62, 0.65, 1.1);
  spot.name = 'r2p:door-light';
  spot.castShadow = true;
  spot.shadow.mapSize.set(512, 512);
  spot.shadow.autoUpdate = false;
  spot.shadow.bias = -0.0008;
  spot.shadow.camera.near = 0.5; spot.shadow.camera.far = E.doorLightRange;
  ctx.scene.add(spot, spot.target);

  // ── the cue (item 63) ───────────────────────────────────────────────────────────────────
  const cue = document.createElement('div');
  cue.className = 'r2p-chalice-cue';
  cue.setAttribute('role', 'status');
  Object.assign(cue.style, { position: 'fixed', left: '50%', top: 'max(56px, 7vh)', maxWidth: '96vw', whiteSpace: 'nowrap', width: 'max-content', transform: 'translateX(-50%)', zIndex: '35', pointerEvents: 'none', textAlign: 'center', font: '600 14px/1.3 "IM Fell English", serif', color: '#f6e4c0', textShadow: '0 1px 2px #000, 0 0 10px #000', opacity: '0', transition: 'opacity 300ms ease' });
  const cueText = document.createElement('div');
  // WP-06 item 1: at the top of the screen (never over a mat button); says every way out
  // WP-09 item 120: the only ways out are a quick flick down and Esc
  cueText.textContent = 'Your spark is in the chalice: move over it to stir, click to light. Flick down quickly (or press Esc) to leave.';
  const chev = document.createElement('div');
  chev.textContent = '⌄';
  Object.assign(chev.style, { font: '700 34px/0.7 serif', color: '#ffc46b', marginTop: '4px', textShadow: '0 0 12px #ff9a2a' });
  cue.append(cueText, chev);
  (stage.els?.float ?? document.body).append(cue);
  // the pointer's ghost while captured (item 63: "at 50 % opacity")
  const ghost = document.createElement('div');
  ghost.className = 'r2p-chalice-ghost';
  Object.assign(ghost.style, { position: 'fixed', left: '0', top: '0', width: '22px', height: '22px', marginLeft: '-11px', marginTop: '-11px', boxSizing: 'border-box', borderRadius: '50%', background: 'radial-gradient(circle, #fffaf0 0 22%, #ffc35a 40%, rgba(255,150,40,0.15) 72%)', border: '2px solid rgba(255,236,190,0.95)', boxShadow: '0 0 0 2px rgba(20,8,0,0.65), 0 0 16px 3px rgba(255,170,60,0.95)', opacity: '0', pointerEvents: 'none', zIndex: '36' });
  (stage.els?.float ?? document.body).append(ghost);

  /** @type {'off'|'entering'|'on'|'leaving'} */
  let mode = 'off';
  /** WP-06 item 1: how many times you went in, and how (only ever 'door': your own move) */
  const entries = { door: 0 };
  /** your seat's ride is ours (ready.js must not play it again) */
  let owned = false;
  let u = 0.5, v = 0.35, lastTouchAt = -1e9, speed = 0, downPush = 0, atBottomSince = -1, leftAt = -1e9, holdTimer = 0;
  const lastPx = { x: -1, y: -1, t: 0 };
  // WP-05 item 103: the bowl point (unit disc, pot/bowl-map.js), the exit pull, your view's axes on the table
  const bp = { x: 0, y: 0 };
  let pull = 0, lastStepAt = 0, onAt = -1e9, entryT0 = -1e9, riding = false;
  const right = { x: 1, y: 0 }, away = { x: 0, y: 1 };
  /** the screen point the dot glides from on entry */
  const fromPx = { x: innerWidth / 2, y: innerHeight * 0.7 };
  /** the view's lean toward the bowl: the zoom it came from (null = not leaning) */
  /** @type {number|null} */ let leanFrom = null;
  // the system cursor never shows while your spark is in (and on its way in)
  if (!document.querySelector('style[data-r2p="chalice-cursor"]')) {
    const st = document.createElement('style'); st.dataset.r2p = 'chalice-cursor';
    // WP-06 item 1: the cue sits at the top of the screen; the rim legend that shares that spot steps aside meanwhile
    // WP-08 item 114: hidden only over the 3D table (the spark is drawn there instead); every HTML control keeps a normal cursor
    st.textContent = 'body[data-chalice="on"] canvas { cursor: none !important; } body[data-chalice] :is(button, input, select, textarea, a, label, [role], .sp-card, .sp-paper, .sp-menu, .sp-dock, .sp-pop) { cursor: auto !important; } body[data-chalice] .r2p-wash-legend { opacity: 0 !important; }';
    document.head.append(st);
  }
  /** @type {{n: number, seats: number[]}} */ const log = { n: 0, seats: [] };
  /** @type {any[]} */ const history = [];
  // WP-03 I-2: what blocks entering (your turn, coins in your hand, the card up)
  let held = 0, cardUp = false, lastRefuse = '';
  const myTurn = () => { const s = store.snap; return !!s && typeof s.turn === 'number' && s.turn === mySeat() && store.seat === mySeat(); };
  /** why entering is refused now ('' = allowed) */
  // WP-06 item 1: you enter only when you have nothing to do: not your turn, no Ante up waiting for you, not the show
  const phase = () => store.snap?.phase ?? '';
  const showing = () => phase() === 'showdown' || phase() === 'payout';
  // WP-09 item 117: the ante step no longer blocks: your spark going in there is your Ante up
  const blocked = () => myTurn() ? 'turn' : showing() ? 'show' : held > 0 ? 'coins' : cardUp ? 'card' : '';
  const cueShown = () => mode === 'on' && !cardUp;
  const showCue = () => { cue.style.opacity = cueShown() ? '1' : '0'; };

  // ── the lighting swell ──────────────────────────────────────────────────────────────────
  const base = { exposure: R.toneMappingExposure, bloom: /** @type {any} */ (ctx.post).bloomPass?.strength ?? 0 };
  let swell = 0, swellT0 = -1;
  /** @param {number} seat */
  function beat(seat) {
    base.exposure = R.toneMappingExposure / (1 + (E.exposureX - 1) * swell);
    base.bloom = (/** @type {any} */ (ctx.post).bloomPass?.strength ?? 0) - E.bloomAdd * swell;
    swellT0 = clock.now();
    const door = pot.chalice.doorAt?.(seat);
    const a = seatAngle(layout().n, seat, mySeat());
    const front = door ? door.front : new THREE.Vector3(Math.cos(a) * 8.4, Math.sin(a) * 8.4, 2.6);
    spot.position.set(front.x - Math.cos(a) * 1.2, front.y - Math.sin(a) * 1.2, front.z + 0.4);
    spot.target.position.set(Math.cos(a) * 45, Math.sin(a) * 45, 0);
    spot.target.updateMatrixWorld();
    for (const m of pot.chalice.meshes()) if (m.name === 'pot:chalice:door-glows') { m.layers.enable(BLOOM_LAYER); }
    ctx.post?.refresh?.();
  }
  const offBeat = ctx.onPhase('scene', () => {
    if (swellT0 < 0) return;
    const t = clock.now() - swellT0;
    // up fast as the arch receives, hold, ease back down
    const k = t < E.receiveMs ? Math.pow(t / E.receiveMs, 1.6) : Math.max(0, 1 - (t - E.receiveMs) / (E.swellMs - E.receiveMs * 0.5));
    swell = Math.max(0, Math.min(1, k));
    R.toneMappingExposure = base.exposure * (1 + (E.exposureX - 1) * swell);
    const bp = /** @type {any} */ (ctx.post).bloomPass;
    if (bp) bp.strength = base.bloom + E.bloomAdd * swell;
    spot.intensity = E.doorLight * swell;
    if (swell > 0) { spot.shadow.needsUpdate = true; (ctx.markShadows ?? (() => { R.shadowMap.needsUpdate = true; }))('r2p:beat'); ctx.wake('r2p:beat'); }
    if (t > E.swellMs + 200) {
      swellT0 = -1; swell = 0; spot.intensity = 0;
      R.toneMappingExposure = base.exposure; if (bp) bp.strength = base.bloom;
      for (const m of pot.chalice.meshes()) if (m.name === 'pot:chalice:door-glows') m.layers.disable(BLOOM_LAYER);
      ctx.post?.refresh?.();
    }
  });

  const wait = (/** @type {number} */ ms) => new Promise(r => clock.after(ms, () => r(undefined)));
  const ease = (/** @type {number} */ k) => k * k * (3 - 2 * k);

  /**
   * The entry for any seat: the arch receives (and for yours, the beat), the spark spirals up.
   * @param {number} seat @returns {Promise<void>}
   */
  async function entry(seat) {
    const mine = seat === mySeat();
    history.push({ at: Math.round(clock.now()), seat, what: 'entry' });
    // your spark is in the chalice from the moment the arch receives it (lane G stops waiting then)
    if (mine) { owned = true; mode = 'entering'; beat(seat); announced = true; startBlend(); bus.emit('pot:chalice', { seat, on: true }); }
    // the arch brightens as it receives (and rings: yours near, others' quieter, panned to their side)
    { const L = layout(), a = seatAngle(L.n, seat, L.you); play('chalice.receive', { gainDb: mine ? 0 : -7, pan: Math.max(-0.8, Math.min(0.8, Math.cos(a) * 0.8)) }); }
    // WP-08 item 114: in at once: the spark is yours inside the chalice from this moment (the glow and the climb play on)
    if (mine) enter();
    const t0 = clock.now();
    const glow = new Promise(resolve => {
      const tick = () => {
        const t = clock.now() - t0;
        const k = Math.min(1, t / E.receiveMs);
        pot.boostDoor(seat, (E.glowPeak - 1) * ease(k));
        ctx.wake('r2p:receive');
        if (k < 1) clock.after(16, tick); else resolve(undefined);
      };
      tick();
    });
    if (mine) riding = true;
    const ride = pot.spark.in(seat);
    await glow;
    // the arch keeps glowing while the spark climbs, then settles to an inner light
    const t1 = clock.now();
    const fade = () => { const k = Math.min(1, (clock.now() - t1) / 900); pot.boostDoor(seat, (E.glowPeak - 1) * (1 - ease(k)) + 0.25 * ease(k)); ctx.wake('r2p:receive'); if (k < 1) clock.after(16, fade); };
    fade();
    void pot.doors.set(seat, false); void pot.beams.set(seat, false);
    await ride;
    if (mine) { riding = false; if (mode === 'on') placeCursor(); }
  }

  /** your view's right and away directions on the table (the remap's axes) */
  function readView() {
    const cam = ctx.camera; if (!cam) return;
    cam.updateMatrixWorld();
    const e = cam.matrixWorld.elements;
    const rl = Math.hypot(e[0], e[1]) || 1; right.x = e[0] / rl; right.y = e[1] / rl;
    const al = Math.hypot(e[8], e[9]) || 1; away.x = -e[8] / al; away.y = -e[9] / al;
  }
  /** the entry's blend: the view leans in toward the bowl, the dot glides from your pointer into it */
  function startBlend() {
    entryT0 = clock.now();
    readView();
    bp.x = 0; bp.y = 0; pull = 0;
    if (lastPx.x >= 0) { fromPx.x = lastPx.x; fromPx.y = lastPx.y; }
    ghost.style.opacity = String(M.cursorOpacity);
    document.body.dataset.chalice = 'entering';
    ctx.wake('chalice:blend');
  }
  /** @param {boolean} on */
  function lean(on) {
    const z = stage.zoom;
    if (!z?.to || !z.state) return;
    if (on) {
      if (leanFrom !== null) return;
      const st = z.state(); leanFrom = st.zt;
      // the table point under the bowl on screen (the zoom aims at the table plane)
      const cam = ctx.camera, b = bowl(), bz = b.liquidZ ?? b.rimZ;
      let at = { x: 0, y: 0 };
      if (cam && cam.position.z > bz + 1) { const t = cam.position.z / (cam.position.z - bz); at = { x: cam.position.x * (1 - t), y: cam.position.y * (1 - t) }; }
      z.to(Math.max(st.zt, st.plain) + M.leanZoom, at);
    } else if (leanFrom !== null) {
      const back = leanFrom; leanFrom = null;
      z.to(back);
    }
  }
  /** the dot: glides in during the entry, sits on the bowl point while the spark spins up, then fades out */
  const offGhost = ctx.onPhase('scene', () => {
    if (mode !== 'entering' && mode !== 'on') return;
    const now = clock.now();
    const p = bowlToPot(bp, right, away, liquid());
    const q = stage.project(p.x, p.y, p.z);
    let x = q.x, y = q.y, a = M.cursorOpacity;
    if (mode === 'entering') {
      const k = ease(Math.min(1, (now - entryT0) / (E.receiveMs + 900)));
      x = fromPx.x + (q.x - fromPx.x) * k; y = fromPx.y + (q.y - fromPx.y) * k;
    } else {
      const t = now - onAt - M.ghostHoldMs;
      a = t <= 0 ? M.cursorOpacity : M.cursorOpacity * Math.max(0, 1 - t / M.ghostFadeMs);
    }
    ghost.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    ghost.style.opacity = a.toFixed(3);
    if (mode === 'entering' || a > 0) ctx.wake('chalice:ghost');
  });

  let announced = false;
  function enter() {
    mode = 'on';
    downPush = 0; atBottomSince = -1; pull = 0; onAt = clock.now(); lastStepAt = onAt;
    showCue();
    ghost.style.opacity = String(M.cursorOpacity);
    document.body.dataset.chalice = 'on';
    if (!announced) bus.emit('pot:chalice', { seat: mySeat(), on: true });
    announced = false;
    readView();
    if (lastPx.x >= 0) { const r = regionToBowl(lastPx.x, lastPx.y, region(), M.region.mapShare); bp.x = r.x; bp.y = r.y; }
    placeCursor();
    history.push({ at: Math.round(clock.now()), what: 'chalice:on' });
  }

  /** Leave down the path and out of your door. @param {'path'|'flick'|'server'|'reset'|'turn'|'esc'|'ante'|'showdown'} why @returns {Promise<void>} */
  async function leave(why = 'path') {
    if (mode !== 'on' && mode !== 'entering') return;
    const seat = mySeat();
    mode = 'leaving';
    cue.style.opacity = '0'; ghost.style.opacity = '0';
    // WP-08 item 114: the pointer is the table's again at once (the spark's run down the path is only a picture)
    delete document.body.dataset.chalice;
    bus.emit('pot:chalice', { seat, on: false });
    riding = false;
    history.push({ at: Math.round(clock.now()), what: 'leave', why });
    pot.spark.hold(seat, null);
    pensieveStir(0);
    void pot.doors.set(seat, true); void pot.beams.set(seat, true);
    pot.boostDoor(seat, 0.6);
    await pot.spark.out(seat);
    pot.boostDoor(seat, 0);
    mode = 'off'; owned = false; leftAt = clock.now();
    // WP-09 item 117: coming out never takes you out of the hand you anted for (the old `unready` here was refused in
    // the ante step and the last seconds before the draw, and showed as a refusal)
  }

  let lastStirSound = -1e9;
  let lastTouchBp = { x: 0, y: 0 };
  function pensieveStir(/** @type {number} */ k) { pot.pensieve?.stir(k); }

  /** the liquid's disc in the pot frame (cm) */
  const liquid = () => { const b = bowl(); return { r: b.liquidR ?? b.innerR * 0.92, z: (b.liquidZ ?? (b.floorZ + 0.7 * (b.rimZ - b.floorZ))) + 0.5 }; };
  /** the bowl point → your spark, on the liquid (WP-05 item 103: the remap, never the screen) */
  function placeCursor() {
    const L = layout();
    if (riding) return { ...bowlToPot(bp, right, away, liquid()), angle: 0, h: 0 };
    const p = bowlToPot(bp, right, away, liquid());
    pot.spark.hold(L.you, p);
    return { ...p, angle: Math.atan2(p.y, p.x), h: Math.min(1, Math.hypot(bp.x, bp.y)) };
  }

  let lastSendAt = -1e9, pendingTimer = 0;
  /** @type {{x: number, y: number, k: number} | null} */ let pendingClick = null;
  /** @param {number} k @param {boolean} send */
  function touchHere(k, send) {
    const L = layout();
    const p = placeCursor();
    // the stir lands on the liquid below the wall point
    pot.pensieve?.touch(p.x, p.y, k, SEAT_TOUCH[L.you % 8]);
    const now = clock.now();
    if (k >= 0.9 || now - lastStirSound > 260) { lastStirSound = now; play('chalice.stir', { gainDb: -9 * (1 - Math.min(1, k)) }); }
    if (send && (store.connected || store.fake) && store.seat !== null) {
      const w = touchWire(p.angle, p.h, seatAngle(L.n, L.you, L.you));
      const msg = { x: w.x, y: w.y, k: +k.toFixed(2) };
      // pass 3: the server drops a seat's touches closer than 1000 / potTouchPerSecond ms (worker/lobby.js);
      // a click right after a stir was lost, so other players never saw clicks. Stirs inside the gap are
      // skipped; a click waits for the gap (the latest one wins) and is never dropped.
      const gap = 1000 / LIMITS.potTouchPerSecond + 4, wait = lastSendAt + gap - now;
      if (wait <= 0) { lastSendAt = now; store.send('potTouch', msg); log.n++; }
      else if (k >= 0.9) {
        pendingClick = msg;
        if (!pendingTimer) pendingTimer = setTimeout(() => { pendingTimer = 0; if (pendingClick && mode === 'on') { lastSendAt = clock.now(); store.send('potTouch', pendingClick); log.n++; } pendingClick = null; }, wait);
      }
    }
  }

  // ── input while captured ──────────────────────────────────────────────────────────────
  // WP-03 pass 2 (requests/wp03-c.md 4, 5): any Element (an <svg> / <path> inside a button is not an
  // HTMLElement), the settings dock, the modal layer and the ante steps, plus every other DOM widget: a
  // pointer that lands on anything but the 3D canvas or a full-screen pass-through layer is the UI's, never
  // the chalice's (so no new panel can be swallowed again)
  const UI_SEL = 'button, input, select, textarea, label, a, [role="dialog"], [role="button"], [role="switch"], [role="slider"], [tabindex], .sp-card, .sp-paper, .sp-settings, .sp-menu, .sp-dock, .sp-pop-layer, .sp-pop, .sp-ante-step, .sp-pick-me-sheet, .sp-layer > *';
  const isUi = (/** @type {EventTarget|null} */ t) => {
    if (!(t instanceof Element)) return false;
    if (t.closest(UI_SEL)) return true;
    if (t instanceof HTMLCanvasElement || t === document.body || t === document.documentElement) return false;
    const r = t.getBoundingClientRect();
    return !(r.width >= innerWidth * 0.95 && r.height >= innerHeight * 0.95); // a full-screen layer passes through
  };
  /** WP-08 item 114: the screen region round the chalice where the pointer drives the spark (px, an ellipse) */
  function region() {
    const b = bowl(), q = stage.project(0, 0, (b.liquidZ ?? b.rimZ) || 0);
    const m = Math.min(innerWidth, innerHeight), R0 = M.region;
    return { cx: q.x, cy: q.y, rx: Math.max(R0.minPx, R0.rx * m), ry: Math.max(R0.minPx * 0.8, R0.ry * m) };
  }
  /** One pointer position while inside (WP-08 item 114: absolute, no capture). @param {number} x @param {number} y px */
  function follow(x, y) {
    const now = clock.now(), dt = Math.max(1, Math.min(500, now - lastStepAt)); lastStepAt = now;
    const R0 = region();
    // WP-09 item 120: outside the region the spark stays where it is in the bowl and the pointer is the normal one
    const out = outside(x, y, R0);
    document.body.dataset.chalice = out ? 'out' : 'on';
    if (out) return;
    const r = regionToBowl(x, y, R0, M.region.mapShare);
    const moved = Math.hypot(r.x - bp.x, r.y - bp.y);
    bp.x = r.x; bp.y = r.y;
    speed = speed * 0.7 + 0.3 * (moved * Math.min(innerWidth, innerHeight) / 2) / dt;
    u = 0.5 + bp.x / 2; v = 0.5 - bp.y / 2;
    // the cue's chevron brightens as you near the region's edge (the way out)
    const edgeK = Math.max(0, Math.min(1, (regionR(x, y, R0) - 0.7) / 0.3));
    chev.style.opacity = String(0.35 + 0.65 * edgeK);
    pensieveStir(Math.min(1, speed * 0.6));
    if (now - lastTouchAt >= M.touchGapMs && speed > 0.15) {
      lastTouchAt = now;
      const k = C.pensieve.moveK * Math.min(1, 0.4 + speed * 0.5);
      const gap = Math.hypot(bp.x - lastTouchBp.x, bp.y - lastTouchBp.y), fill = Math.min(4, Math.floor(gap / 0.12));
      for (let i = 1; i <= fill; i++) {
        const f = i / (fill + 1), q = bowlToPot({ x: lastTouchBp.x + (bp.x - lastTouchBp.x) * f, y: lastTouchBp.y + (bp.y - lastTouchBp.y) * f }, right, away, liquid());
        pot.pensieve?.touch(q.x, q.y, k, SEAT_TOUCH[layout().you % 8]);
      }
      lastTouchBp = { x: bp.x, y: bp.y };
      touchHere(k, true);
    }
    else placeCursor();
    ctx.wake('chalice:move');
  }
  /** Tests (and the old delta path): one remapped step from a screen delta. @param {number} dx @param {number} dy px */
  function step(dx, dy) {
    const r = mapToBowl(bp, dx, dy, { gain: M.gain, soft: M.soft, screenPx: Math.min(innerWidth, innerHeight) });
    bp.x = r.x; bp.y = r.y; placeCursor(); ctx.wake('chalice:move');
  }
  /** WP-09 item 120: the pointer's recent path on the table (screen px), for the flick down */
  /** @type {{x: number, y: number, t: number}[]} */ const flickTrail = [];
  /** a quick move down (config r2p.mode.flick) @param {number} x @param {number} y @returns {boolean} */
  function flicked(x, y) {
    const F = M.flick, now = clock.now();
    flickTrail.push({ x, y, t: now });
    while (flickTrail.length > 2 && now - flickTrail[0].t > F.ms) flickTrail.shift();
    const need = Math.max(F.minPx, F.minShare * innerHeight);
    for (const q of flickTrail) {
      const dy = y - q.y, dx = Math.abs(x - q.x);
      if (now - q.t <= F.ms && dy >= need && dy >= dx * F.ratio) { flickTrail.length = 0; return true; }
    }
    return false;
  }
  /** @param {PointerEvent} e */
  const onMove = e => {
    lastPx.x = e.clientX; lastPx.y = e.clientY; lastPx.t = clock.now();
    if (mode !== 'on') { flickTrail.length = 0; return; }
    // WP-09 item 120: over an HTML control the pointer is the UI's (a normal cursor) and the spark stays in the bowl
    if (isUi(e.target)) { flickTrail.length = 0; document.body.dataset.chalice = 'out'; return; }
    if (flicked(e.clientX, e.clientY)) { history.push({ at: Math.round(clock.now()), what: 'flick' }); void leave('flick'); return; }
    follow(e.clientX, e.clientY);
  };
  /** inside the region and on the 3D table (not a control): the pointer is the spark's @param {PointerEvent | MouseEvent} e */
  const mine = e => mode === 'on' && !isUi(e.target) && !outside(e.clientX, e.clientY, region());
  /** @param {PointerEvent} e */
  const onDown = e => {
    if (e.button !== 0 || !mine(e)) return;
    // a click on the liquid stirs the chalice and goes nowhere else (anything outside the region is the table's / the UI's)
    e.stopPropagation(); e.preventDefault();
    lastTouchAt = clock.now();
    touchHere(C.pensieve.clickK, true);
  };
  /** @param {PointerEvent | MouseEvent} e */
  const swallow = e => { if (mine(e)) e.stopPropagation(); };
  addEventListener('pointermove', onMove, true);
  // WP-09 item 120: the pointer leaving the window never brings the spark home (it only forgets the flick in progress)
  /** @param {PointerEvent} e */
  const onOut = e => { if (mode === 'on' && !e.relatedTarget) { flickTrail.length = 0; document.body.dataset.chalice = 'out'; } };
  document.addEventListener('pointerout', onOut, true);
  addEventListener('pointerdown', onDown, true);
  addEventListener('pointerup', swallow, true);
  addEventListener('click', swallow, true);

  // ── the bus: lane G's spark at your door, everyone's touches ──────────────────────────
  /** the last snapshot's step for the exits: 'ante' (the ante step), 'show' (showdown, payout), 'other' */
  let lastKey = 'other';
  const offs = [
    bus.on('spark:phase', (/** @type {any} */ d) => {
      if (!d || d.seat !== mySeat()) return;
      if (d.phase === 'door' && mode === 'off') {
        // WP-03 I-2: never on your turn, with coins in your hand, or with your card up: the spark goes back
        const why = blocked();
        if (why) {
          lastRefuse = why;
          history.push({ at: Math.round(clock.now()), what: 'refused', why });
          bus.emit('pot:chalice', { seat: d.seat, on: false });
          return;
        }
        entries.door++;
        history.push({ at: Math.round(clock.now()), what: 'door-entry' });
        void entry(d.seat);
        // your spark going in is your ready (item 44: the door is entered by moving the spark)
        const me = store.me?.(), s = store.snap;
        if (me && s && (s.state === 'waiting' || s.state === 'countdown') && me.anted && me.picked && !me.sittingOut && !me.ready) store.send('ready', {});
        // WP-09 item 117: in the ante step (or the 5 s after it) your spark going in is your Ante up
        else if (me && s && ((s.state === 'anteUp' && s.between) || (s.state === 'countdown' && s.preDraw)) && me.picked && !me.anteIn) {
          try { store.send('ante', {}); history.push({ at: Math.round(clock.now()), what: 'spark-ante' }); bus.emit('mat:button', { seat: mySeat(), kind: 'ante', by: 'spark' }); } catch (e) { console.warn('[r2p] ante not sent', e); }
        }
      }
    }),
    bus.on('game:potTouch', (/** @type {any} */ d) => remoteTouch(d)),
    // WP-03 I-2: your turn starts while you are inside → the spark comes back to your hand by itself
    bus.on('game:turn', (/** @type {any} */ d) => { if (d && d.seat === mySeat()) releaseForTurn(); }),
    bus.on('net:snap', () => {
      // WP-06 item 1: you leave by yourself the moment the ante step OPENS or the showdown BEGINS (the change, not the
      // whole step: once you have anted you may go in during the rest of the ante step)
      const s = store.snap, key = s?.state === 'anteUp' && s.between ? 'ante' : (phase() === 'showdown' || phase() === 'payout') ? 'show' : 'other';
      const was = lastKey; lastKey = key;
      if (myTurn()) releaseForTurn();
      else if (mode === 'on' || mode === 'entering') {
        if (key === 'ante' && was !== 'ante') { history.push({ at: Math.round(clock.now()), what: 'ante-release' }); void leave('ante'); }
        else if (key === 'show' && was !== 'show') { history.push({ at: Math.round(clock.now()), what: 'show-release' }); void leave('showdown'); }
      }
    }),
    bus.on('game:showdown', () => { if (mode === 'on' || mode === 'entering') { history.push({ at: Math.round(clock.now()), what: 'show-release' }); void leave('showdown'); } }),
    // coins in your hand (lane B2/C: coins:hold carries the stack you hold, 0 when you let go)
    bus.on('coins:hold', (/** @type {any} */ d) => { if (d?.seat === undefined || d.seat === mySeat()) held = Math.max(0, +(d?.n) || 0); }),
    bus.on('coins:lift', (/** @type {any} */ d) => { if (d?.seat === undefined || d.seat === mySeat()) held = Math.max(held, +(d?.n) || 1); }),
    bus.on('coins:drop', () => { held = 0; }),
    bus.on('card:up', () => { cardUp = true; showCue(); }),
    bus.on('card:down', () => { cardUp = false; showCue(); }),
  ];
  function releaseForTurn() {
    if (mode === 'on' || mode === 'entering') { history.push({ at: Math.round(clock.now()), what: 'turn-release' }); void leave('turn'); }
  }
  /** @param {KeyboardEvent} e */
  const onKey = e => { if (e.key === 'Escape' && (mode === 'on' || mode === 'entering')) { e.preventDefault(); void leave('esc'); } };
  addEventListener('keydown', onKey, true);
  /** @param {any} d */
  function remoteTouch(d) {
    if (!d || typeof d.seat !== 'number' || d.seat === store.seat) return;
    const L = layout();
    if (d.seat >= L.n) return;
    const w = touchFromWire(+d.x || 0, +d.y || 0, seatAngle(L.n, d.seat, L.you));
    const r = liquid().r * 0.86 * Math.max(0, Math.min(1, w.h));
    pot.pensieve?.touch(Math.cos(w.angle) * r, Math.sin(w.angle) * r, Math.max(0.1, +d.k || 0.3), SEAT_TOUCH[d.seat % 8]);
    log.seats.push(d.seat); if (log.seats.length > 50) log.seats.shift();
  }

  return {
    entry, enter, leave,
    /** pot/ready.js: is your seat's ride already ours? */
    owns: () => owned,
    get mode() { return mode; },
    /** Tests: stand in for lane G's spark reaching your door. */
    sparkAtDoor() { bus.emit('spark:phase', { seat: mySeat(), phase: 'door', x: 0, y: 0 }); },
    /** Tests: put the pointer at (u, v) on the screen, optionally clicking. @param {number} nu @param {number} nv @param {boolean} [click] */
    point(nu, nv, click = false) {
      u = nu; v = nv; bp.x = (nu - 0.5) * 2; bp.y = (0.5 - nv) * 2;
      const r = Math.hypot(bp.x, bp.y); if (r > 1) { bp.x /= r; bp.y /= r; }
      if (click) touchHere(C.pensieve.clickK, true); else placeCursor(); ctx.wake('chalice:test');
    },
    /** Tests: feed a raw screen-mouse delta through the remap (as a pointer move would). @param {number} dx @param {number} dy */
    nudge(dx, dy) { if (mode === 'on') step(dx, dy); },
    /** Tests: the bowl point, the pull, and where the dot is drawn on screen */
    bowlPoint: () => ({ x: +bp.x.toFixed(4), y: +bp.y.toFixed(4), pull: +pull.toFixed(3), near: +nearRim(bp, { soft: M.soft }).toFixed(3), ghost: +(+ghost.style.opacity || 0).toFixed(3), lean: leanFrom !== null }),
    /** WP-08 item 114: the screen region round the chalice (px) */
    region,
    isUi,
    state: () => ({ mode, owned, entries: { ...entries }, u: +u.toFixed(3), v: +v.toFixed(3), swell: +swell.toFixed(3), exposure: +R.toneMappingExposure.toFixed(3), spot: +spot.intensity.toFixed(1), sent: log.n, remote: log.seats.slice(-10), cue: cue.style.opacity === '1', blocked: blocked(), lastRefuse, held, cardUp, history: history.slice(-12) }),
    els: { cue, ghost },
    dispose() { clearTimeout(pendingTimer); clearTimeout(holdTimer); offGhost?.(); document.removeEventListener('pointerout', onOut, true); removeEventListener('keydown', onKey, true); for (const f of offs) f?.(); offBeat(); removeEventListener('pointermove', onMove, true); removeEventListener('pointerdown', onDown, true); removeEventListener('pointerup', swallow, true); removeEventListener('click', swallow, true); cue.remove(); ghost.remove(); ctx.scene.remove(spot, spot.target); spot.dispose(); },
  };
}
