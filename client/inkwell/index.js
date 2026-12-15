// @ts-check
/**
 * Colouring your gauntlet at the inkwell (the owner, table.md "Inkwell"; agents/b4-colours.md). Lane B4.
 *
 *   opening   only while it isn't your turn (and your spark isn't in the Pot): click the inkwell
 *             (or its HTML proxy) → `ink:dip` (ink.dip plays); the gauntlet freezes and the spark
 *             comes out (the kit's freeze and handover); the hand flexes out flat across your
 *             installation, fingers spread (poses.js `display`), at 1.6×; the camera eases closer.
 *   colouring hover a piece: it glows; drag on it: left/right = hue (200 px a turn, wrapping),
 *             up/down = brightness (0.35–1.6); a small hue ring follows the spark while dragging.
 *   leaving   click anything that isn't a piece (or Escape): the hand returns and the kit catches
 *             the spark. Your turn starting closes it by itself.
 *   sync      `colours` goes to the server on drag end and at most 4 a second while dragging;
 *             other seats' colours arrive as `game:colours` and update their gauntlets live;
 *             yours are kept in localStorage and sent again on joining.
 *
 * How the hand is taken over without touching the controller (A4's): the kit's zone is "your
 * wedge minus the spark ring" grown by config/stage.js `zoneGrowCm`, read on every evaluation;
 * while the inkwell is open the controller's pointer test reads it as very negative, so the
 * controller does exactly what it does when the pointer leaves your wedge (freeze + handover,
 * then catch when it's given back). See `lent` below. The display
 * pose is blended in by wrapping the gauntlet's `place()` (called by the controller every frame):
 * finger bones slerp toward `display`, the tip and turn toward the display spot, and the model's
 * hand bone scales to 1.6×. requests/b4.md asks A4 for a proper `cursor.lend()` instead.
 *
 * WP-02 lane G: the controller has `cursor.lend(on)` now (the zone hack is gone with the zone);
 * every finger segment and every arm piece is its own pickable piece (items 84, 86: the hover
 * glow and the drag colour that one segment; the arm's plates are picked by their `vcPiece`);
 * double-click any part of your hand flips it palm-up / back (item 36); the hue and brightness move
 * in fine steps (item 25: 0.5° and 0.0025 a pixel, Shift ten times finer for the hue, keys 1° and
 * 0.01), the ring shows both and their numbers; a hint line says all of this while it is open, and
 * names the piece under the spark (the unintuitive check).
 */
import * as THREE from 'three';
import { emit, on } from '../kit/bus.js';
import { clock } from '../kit/util/clock.js';
import { POSES } from '../kit/gauntlet/poses.js';
import { setColours, colourMemory } from '../kit/gauntlet/index.js';
import { applyColours, setPieceGlow, pieceOfMesh, syncInstanceSeats, seatTints } from '../kit/gauntlet/shell.js';
import { gauntletRig as RIG } from '../kit/config/motion.js';
import { GAUNTLET_PIECES, BRIGHTNESS } from '../../shared/config.js';
import { encode } from '../../shared/protocol.js';
import { ALL_PIECES, PIECE_LABEL } from '../kit/gauntlet/pieces.js';
import { STEEL_PIECES, isPlain } from '../kit/gauntlet/shell.js';
import G2 from '../config/r2g.js';
import { createTurnaround } from '../arm/turnaround.js';
import { ARM_PIECES } from '../kit/gauntlet/pieces.js';
import { toTable } from '../../shared/layout.js';
import stageCfg from '../config/stage.js';
import B4 from '../config/b4.js';
import { buildInkwell } from './model.js';
import { createFeather } from './feather.js';
import { defaultColours, cleanColours, dragColour, wireColours } from './rules.js';

const D = Math.PI / 180;
const Z = new THREE.Vector3(0, 0, 1), Y = new THREE.Vector3(0, 1, 0);
const LABEL = PIECE_LABEL;
/** WP-02: the pieces the keyboard list offers (the whole fingers stay for colouring a finger at once). */
const KEY_PIECES = ALL_PIECES;

export { defaultColours, cleanColours, dragColour };

/** @param {{stage: any, store: any, vc: any, debug: any}} app */
export function createInkwell(app) {
  const { stage, store } = app;
  const ctx = stage.ctx;
  const G = stage.gauntlet;
  const cursor = stage.cursor;
  const canvas = /** @type {HTMLCanvasElement} */ (stage.els.scene);
  const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  // wave 2b: lane C's re-laid sections put your side of the table at the window's bottom edge, and
  // the flat hand at B4's 40 cm ran off it (cuff, thumb): lane G's config moves it in
  const C = { ...B4.display, ...(G2.ink.display ?? {}) };

  // ── colours: stored, applied to your hand ─────────────────────────────────────────────
  /** @type {Record<string, {h: number, b: number}>} */
  let colours = defaultColours();
  let stored = false;
  try {
    const raw = localStorage.getItem(B4.storageKey);
    if (raw) { colours = cleanColours(JSON.parse(raw)); stored = true; }
  } catch { /* storage blocked: defaults */ }
  const save = () => { try { localStorage.setItem(B4.storageKey, JSON.stringify(colours)); stored = true; } catch { /* storage blocked */ } };
  const applyMine = () => { applyColours(G.model, colours); if (store.seat !== null && store.seat !== undefined) colourMemory.set(store.seat, colours); ctx.wake('ink'); };
  applyMine();

  // ── sending: on drag end, and at most sendHz while dragging ───────────────────────────
  let lastSend = -1e9, sent = 0, pendingSend = false;
  function send(force = false) {
    if (store.seat === null || store.seat === undefined) return false;
    const t = clock.now();
    if (!force && t - lastSend < 1000 / B4.drag.sendHz) { pendingSend = true; return false; }
    // WP-02: the segments and arm pieces ride along once the schema has them (requests/wp02-g.md);
    // until then the 14 go (your segments stay yours, kept in this browser)
    let pieces = colours;
    try { encode('colours', { pieces }); } catch { pieces = wireColours(colours); }
    try { store.send('colours', { pieces }); } catch (e) { console.warn('[b4] colours not sent', e); return false; }
    lastSend = t; pendingSend = false; sent++;
    // the server echoes `colours` to everyone; mirror it into the snapshot we hold so the
    // remote-hand code reading `snap.seats[i].colours` agrees at once
    const me = store.snap?.seats?.[store.seat];
    if (me) me.colours = colours;
    emit('ink:sent', { n: sent });
    return true;
  }
  // joining: send what this browser remembers (the owner: "remembered in your browser")
  on('net:welcome', () => { applyMine(); if (stored) send(true); });
  if (store.connected && stored) queueMicrotask(() => send(true));

  // ── other seats: live updates and the instanced hands ─────────────────────────────────
  /** @type {Set<number>} */ const seen = new Set();
  /** @param {number} seat @param {any} pieces */
  function applySeat(seat, pieces) {
    if (seat === store.seat) return;
    const c = pieces ? cleanColours(pieces) : null;
    const s = store.snap?.seats?.[seat];
    if (s && c) s.colours = c;
    setColours(seat, /** @type {any} */ (c));
    // your own gauntlet keeps the seat it was built with (stage 1 builds it before the welcome),
    // so a remote seat with that number would recolour it: put yours back
    if (G.seat === seat) applyMine();
    seen.add(seat);
    ctx.wake('colours');
  }
  on('game:colours', (/** @type {any} */ d) => { if (d && typeof d.seat === 'number') applySeat(d.seat, d.pieces); });
  on('net:snap', () => {
    const seats = store.snap?.seats ?? [];
    seats.forEach((/** @type {any} */ s, /** @type {number} */ i) => { if (s && i !== store.seat && (s.colours || !seen.has(i))) applySeat(i, s.colours); });
    // others.js (A4) recolours every hand of a seat from the snapshot, yours included when its
    // build-time seat number is stale: yours again, after it
    if (G.seat !== store.seat) applyMine();
    // your turn: the inkwell closes by itself
    if (state !== 'closed' && state !== 'closing' && myTurn()) close('turn');
    syncProxy();
  });
  // a remote hand that appeared since: give it its colours (and the shared tint program)
  let scanAt = 0;
  function scanRemotes() {
    for (const f of ctx.scene.children) {
      if (!f.name.startsWith('others:seat:')) continue;
      const seat = +f.name.slice(12);
      if (!seen.has(seat) || !f.userData.b4) { f.userData.b4 = true; applySeat(seat, store.snap?.seats?.[seat]?.colours ?? colourMemory.get(seat) ?? null); }
    }
  }
  // which seat each remote instance is, just before every render
  const prevBefore = ctx.scene.onBeforeRender;
  ctx.scene.onBeforeRender = function (...a) { syncInstanceSeats(ctx.scene); return prevBefore.apply(this, /** @type {any} */ (a)); };
  // context restored: the tint texture is uploaded again
  canvas.addEventListener('webglcontextrestored', () => { seatTints.needsUpdate = true; });

  // ── the inkwell on your installation ──────────────────────────────────────────────────
  const ink = buildInkwell();
  ctx.scene.add(ink.root);
  let placedFor = '';
  function placeInk() {
    const L = ctx.layout();
    const key = `${L.n}:${L.you}`;
    if (key === placedFor) return;
    placedFor = key;
    const a = L.seats[L.you]?.inkwell;
    if (!a) return;
    ink.root.position.set(a.x, a.y, 0);
    ink.root.updateMatrixWorld(true);
  }
  placeInk();
  // WP-05 item 101: the inkwell's quill becomes your cursor while it is open (the spark stays in the hand)
  const feather = createFeather({ ink, scene: ctx.scene, camera: ctx.camera });

  // ── pointer ───────────────────────────────────────────────────────────────────────────
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const ptr = { x: -1, y: -1, in: false, moved: false };
  /** @param {number} cx @param {number} cy */
  function aim(cx, cy) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, ctx.camera);
  }
  const overInkwell = (/** @type {number} */ cx, /** @type {number} */ cy) => { aim(cx, cy); return ray.intersectObject(ink.hit, false).length > 0; };
  /** The pickable meshes of your hand: every named part (the hidden rigid plates ride their bones). */
  function pickables() {
    /** @type {THREE.Object3D[]} */ const out = [];
    G.model.root.traverse((/** @type {any} */ o) => { if (o.isMesh && pieceOfMesh(o.name) && !o.name.startsWith('gauntlet-proxy')) out.push(o); });
    // WP-02 item 86: the arm (one skinned mesh; its piece is in each vertex's vcPiece)
    ctx.scene.getObjectByName('arm')?.traverse((/** @type {any} */ o) => { if (o.isMesh && o.name === 'arm-steel') out.push(o); });
    return out;
  }
  /** @param {any} hit */
  function pieceOfHit(hit) {
    const o = hit.object;
    if (o.name === 'arm-steel') { const a = o.geometry.attributes.vcPiece; const id = a && hit.face ? a.getX(hit.face.a) : 0; return id ? STEEL_PIECES[id - 1] ?? null : null; }
    return pieceOfMesh(o.name);
  }
  let pick = /** @type {THREE.Object3D[]} */ ([]);
  /** @param {number} cx @param {number} cy @returns {string|null} */
  function pieceAt(cx, cy) {
    // wave 2b: the arm's turnaround panel (bottom left) first
    if (turnaround?.inside(cx, cy)) return turnaround.pieceAt(cx, cy);
    // WP-04 (re-check: the hover named one piece, another was recoloured): never a cached list. A
    // quality (LOD) change rebuilds the plates; the old ones, cached, stayed where the hand WAS and
    // named pieces the hand had moved away from. A fresh list is ~200 nodes: cheap.
    pick = pickables();
    aim(cx, cy);
    G.model.root.updateMatrixWorld(true);
    // the nearest hit that is a piece: an untagged surface (a strap, the arm's inner faces, vcPiece 0)
    // never blocks the plate behind it (wave 2b: the arm now reaches into the display's view)
    for (const hit of ray.intersectObjects(pick, false)) { const p = pieceOfHit(hit); if (p) return p; }
    return null;
  }

  // ── state ─────────────────────────────────────────────────────────────────────────────
  let state = /** @type {'closed'|'opening'|'open'|'closing'} */ ('closed');
  let e = 0; // 0 = your hand as the controller has it, 1 = fully out flat
  /** @type {string|null} */ let hover = null;
  // wave 2b (Lane G task 1): your arm is off screen in the display pose: a small turnaround of it,
  // shown while the inkwell is open, built the first time it opens
  /** @type {ReturnType<typeof createTurnaround> | null} */ let turnaround = null;
  const syncTurnaround = () => {
    // WP-08 item 112 (the owner: "no picture-in-picture for 'drag a plate'; show it on the actual thing"): never built or
    // shown; the arm's plates are picked on the real arm in the scene (pickables() → 'arm-steel', by vcPiece)
    const want = false;
    if (want && !turnaround) turnaround = createTurnaround({ ctx, steel: G.steel, leather: G.leather, pieceIndex: p => STEEL_PIECES.indexOf(p) + 1, pieceOf: id => STEEL_PIECES[id - 1] ?? null });
    if (turnaround && turnaround.shown !== want) turnaround.show(want);
  };
  /** @type {{piece: string, x0: number, y0: number, start: {h: number, b: number}, fine: boolean} | null} */ let drag = null;
  /** a piece's colour now (its own, else what it wears) @param {string} p */
  const colourNow = p => colours[p] ?? colourWorn(p);
  /** @param {string} p */
  const colourWorn = p => { const f = /^thumb[12]$/.test(p) ? 'thumb' : /^(index|middle|ring|little)[123]$/.test(p) ? p.slice(0, -1) : /^(pauldron|upperArm|elbow|forearm)$/.test(p) ? 'vambrace' : p; return { ...(colours[f] ?? { h: 0, b: BRIGHTNESS.default }) }; };
  // item 36: double-click any part of your hand (inkwell open) flips it palm-up / back
  let lastDown = { t: -1e9, x: 0, y: 0 };
  let hoverInk = false, overInk = false, swayK = 0;
  /** @type {any} */ let camBase = null;
  // Lending the pointer to the spark (the kit's freeze + handover, then its catch): the
  // controller decides gauntlet vs spark from the zone's value at the pointer, which is the first
  // zone evaluation of each frame while the pointer is in the window (controller.js: the mode test
  // runs before any clamp). While lent, that one evaluation reads a very negative grow; every other
  // evaluation (the clamps of the frozen point and the tip) reads the real one, so the hand stays
  // where it was. Stand-in for an API on the controller (requests/b4.md #1).
  // WP-02: the controller lends the pointer to the spark itself now (cursor.lend)
  let lent = false;
  const setLent = (/** @type {boolean} */ on) => { lent = on; cursor.lend?.(on); };
  const myTurn = () => { const s = store.snap; return !!s && s.turn !== null && s.turn !== undefined && s.turn === store.seat && s.state === 'hand'; };
  // WP-03 I-8: what keeps the inkwell shut. Your turn; a hand you are playing (dealt in, not folded,
  // not spectating: colour between hands); your spark in the chalice. Folded or spectating you may
  // colour during a hand; being ready (anted, spark in) between hands no longer blocks it, and an
  // open inkwell stays open through the ante step (only your turn closes it).
  const sparkBusy = () => document.body.dataset.sparkControl === 'caught' || document.body.dataset.chalice === 'on' || ['door', 'inside'].includes(/** @type {any} */ (cursor).phase);
  const inLiveHand = () => { const s = store.snap, me = store.me?.(); return !!s && s.state === 'hand' && !!me && !!me.inHand && !me.folded && !me.spectator; };
  /** @returns {null | 'turn' | 'hand' | 'spark'} */
  const blockedWhy = () => (myTurn() ? 'turn' : inLiveHand() ? 'hand' : sparkBusy() ? 'spark' : null);
  const canOpen = () => !blockedWhy();
  /** the hint while the inkwell can't open (WP-03 I-8) */
  const BLOCKED_HINT = { turn: 'Your turn: colour your gauntlet between hands', hand: 'Colour your gauntlet between hands', spark: 'Bring your spark out of the chalice to colour your gauntlet' };

  function open(why = 'click') {
    if (state === 'open' || state === 'opening') return false;
    if (!canOpen()) return false;
    placeInk();
    if (state === 'closed') camBase = stage.camera.read();
    state = 'opening';
    // WP-05 item 101 (the owner: "clicking the rainbow inkwell raises the feather, which becomes your
    // cursor instead of the spark"): the quill flies out to the pointer; the spark stays in the hand
    // (was: the controller lent the pointer to the spark)
    cursor.quill?.(true);
    feather.raise();
    emit('ink:quill', { on: true });
    pick = pickables();
    emit('ink:dip', { why });
    ctx.wake('ink');
    syncProxy();
    return true;
  }
  /** @param {'click'|'turn'|'key'|'seat'} why */
  function close(why) {
    if (state === 'closed' || state === 'closing') return false;
    endDrag(true);
    setHover(null);
    state = 'closing';
    // WP-05 item 101: the feather flies home into the ink; the spark (still in the hand) is the pointer again
    if (lent) setLent(false);
    cursor.quill?.(false);
    feather.lower();
    emit('ink:quill', { on: false });
    ring.hidden = true;
    emit('ink:close', { why });
    ctx.wake('ink');
    syncProxy();
    return true;
  }
  // ── WP-02: the hint line (the unintuitive check: palm flip and per-segment colours) ──────
  const hint = document.createElement('div');
  hint.className = 'g-ink-hint';
  hint.setAttribute('role', 'status');
  Object.assign(hint.style, {
    position: 'fixed', left: '50%', top: '14px', transform: 'translateX(-50%)', zIndex: '45', pointerEvents: 'none',
    padding: '6px 14px', borderRadius: '14px', background: 'rgba(18,12,7,.78)', color: '#f3e6c8', boxShadow: '0 2px 10px rgba(0,0,0,.45)',
    font: '16px/1.3 "IM Fell English", Georgia, serif', whiteSpace: 'nowrap', maxWidth: '96vw', overflow: 'hidden', textOverflow: 'ellipsis',
    transition: 'opacity 160ms linear', opacity: '0',
  });
  document.body.append(hint);
  let hintNote = '', hintNoteAt = -1e9, blockedAt = -1e9;
  const inkScreen = () => { const v = new THREE.Vector3(); ink.hit.getWorldPosition(v); v.z += 1.6; return stage.project(v.x, v.y, v.z); };
  /** @param {string} [note] a short note shown for a moment in place of the piece name */
  function showHint(note) {
    if (note) { hintNote = note; hintNoteAt = performance.now(); }
    const isOpen = state === 'open' || state === 'opening';
    if (!isOpen) {
      // WP-03 I-8: over the inkwell while it can't open: say why, and when it can
      const why = (overInk || performance.now() - blockedAt < 2200) && state === 'closed' ? blockedWhy() : null;
      hint.style.opacity = (hoverInk || why) && state === 'closed' ? '1' : '0';
      if (why) hint.textContent = BLOCKED_HINT[why];
      else if (hoverInk) hint.textContent = 'Click the inkwell: its feather becomes your pointer to colour your gauntlet, piece by piece';
      // WP-03 pass 2 (first-timer): the note sits just above the inkwell, where you are looking
      if (hint.style.opacity === '1') { const p = inkScreen(); Object.assign(hint.style, { left: `${Math.round(p.x)}px`, top: `${Math.round(p.y - 70)}px`, transform: 'translate(-50%, -100%)', textAlign: 'center' }); }
      return;
    }
    // open: back to the top of the screen, as two lines (what to do now; then the smaller tips)
    Object.assign(hint.style, { left: '50%', top: '14px', transform: 'translateX(-50%)', textAlign: 'center' });
    const lead = performance.now() - hintNoteAt < 2200 ? hintNote : hover ? `${LABEL[hover] ?? hover}: drag ← → for the colour, ↑ ↓ for brightness` : 'Point at a plate on your arm or hand and drag to colour it';
    hint.replaceChildren(document.createTextNode(lead), document.createElement('br'), Object.assign(document.createElement('small'), { textContent: 'The feather is your pointer  ·  Shift: fine  ·  Delete: plain steel  ·  double-click your hand: palm up  ·  done: click the inkwell, click away or Esc', style: 'font-size: 12px; opacity: .8' }));
    hint.style.opacity = '1';
  }
  /** @param {string|null} p */
  function setHover(p) {
    if (p === hover) return;
    hover = p;
    queueMicrotask(showHint);
    setPieceGlow(G.model, p, p ? 1 : 0);
    emit('ink:hover', { piece: p });
    ctx.wake('ink');
  }
  /** @param {string} piece @param {{h: number, b: number}} c @param {boolean} final @param {boolean} [reset] back to plain steel */
  function setPiece(piece, c, final, reset = false) {
    if (!ALL_PIECES.includes(piece)) return;
    c = cleanColours({ [piece]: c })[piece]; // the same rounding as storage and the wire
    // row 21: hue 0 is red; a pick that lands exactly on plain steel's {0, 1} stays red
    if (!reset && isPlain(c)) c = { h: 0.01, b: c.b };
    colours = { ...colours, [piece]: { h: c.h, b: c.b } };
    showHint();
    applyMine();
    if (hover) setPieceGlow(G.model, hover, 1);
    emit('ink:colour', { piece, h: c.h, b: c.b, final });
    if (final) { save(); send(true); } else send(false);
  }
  /** @param {boolean} [cancel] */
  function endDrag(cancel = false) {
    if (!drag) return;
    const d = drag;
    drag = null;
    ring.hidden = true;
    if (!cancel || pendingSend) setPiece(d.piece, colours[d.piece] ?? colourNow(d.piece), true);
  }

  // ── the hue ring following the spark (HTML: a conic ring at the pointer) ───────────────
  const ring = document.createElement('div');
  ring.className = 'b4-hue-ring';
  ring.setAttribute('aria-hidden', 'true');
  const R = B4.drag.ringPx, W = B4.drag.ringWidthPx;
  Object.assign(ring.style, {
    position: 'fixed', left: '0', top: '0', width: `${2 * R}px`, height: `${2 * R}px`, marginLeft: `${-R}px`, marginTop: `${-R}px`,
    borderRadius: '50%', pointerEvents: 'none', zIndex: '40',
    background: 'conic-gradient(from 90deg, hsl(0 90% 60%), hsl(60 90% 60%), hsl(120 90% 60%), hsl(180 90% 60%), hsl(240 90% 60%), hsl(300 90% 60%), hsl(360 90% 60%))',
    WebkitMask: `radial-gradient(circle, transparent ${R - W - 0.5}px, #000 ${R - W}px)`, mask: `radial-gradient(circle, transparent ${R - W - 0.5}px, #000 ${R - W}px)`,
    opacity: '0.9', filter: 'drop-shadow(0 0 3px rgba(0,0,0,.6))',
  });
  const tick = document.createElement('div');
  Object.assign(tick.style, { position: 'absolute', left: `${R - 2}px`, top: '0', width: '4px', height: `${W + 4}px`, marginTop: '-2px', background: '#fff', borderRadius: '2px', transformOrigin: `2px ${R + 2}px`, boxShadow: '0 0 3px #000' });
  ring.append(tick);
  // WP-02 item 25: the brightness as an arc inside the hue ring, and both numbers under it
  const arc = document.createElement('div');
  Object.assign(arc.style, { position: 'absolute', left: `${W + 3}px`, top: `${W + 3}px`, width: `${2 * (R - W - 3)}px`, height: `${2 * (R - W - 3)}px`, borderRadius: '50%' });
  const nums = document.createElement('div');
  Object.assign(nums.style, { position: 'absolute', left: '50%', top: `${2 * R + 4}px`, transform: 'translateX(-50%)', whiteSpace: 'nowrap', font: '600 12px/1.2 "IM Fell English", Georgia, serif', color: '#f6ead0', textShadow: '0 1px 2px #000, 0 0 4px #000' });
  ring.append(arc, nums);
  ring.hidden = true;
  document.body.append(ring);
  /** @param {number} x @param {number} y @param {{h: number, b: number}} c */
  function showRing(x, y, c) {
    ring.hidden = false;
    ring.style.transform = `translate(${x}px, ${y}px)`;
    // the ring's 0° is at three o'clock (from 90deg); the tick points at the current hue, its brightness as opacity
    tick.style.transform = `rotate(${c.h + 90}deg)`;
    const kb = (c.b - BRIGHTNESS.min) / (BRIGHTNESS.max - BRIGHTNESS.min);
    arc.style.background = `conic-gradient(from 180deg, hsl(${c.h} 80% ${20 + 60 * kb}%) 0 ${kb * 360}deg, rgba(0,0,0,.35) ${kb * 360}deg)`;
    nums.textContent = isPlain(c) ? 'plain steel · drag to colour' : `hue ${c.h.toFixed(1)}° · brightness ${c.b.toFixed(3)}`;
    ring.style.opacity = '0.95';
  }

  // ── input (capture: while open, nothing else on the table gets these clicks) ───────────
  const isCanvasEvent = (/** @type {Event} */ ev) => ev.target === canvas || canvas.parentElement?.contains(/** @type {Node} */ (ev.target));
  addEventListener('pointermove', ev => {
    ptr.x = ev.clientX; ptr.y = ev.clientY; ptr.in = true; ptr.moved = true;
    if (drag) {
      // Shift: ten times finer from where the pointer is now (no jump when it's pressed mid-drag)
      if (ev.shiftKey !== drag.fine) { drag.start = { ...colours[drag.piece] ?? colourNow(drag.piece) }; drag.x0 = ev.clientX; drag.y0 = ev.clientY; drag.fine = ev.shiftKey; }
      const c = dragColour(drag.start, ev.clientX - drag.x0, ev.clientY - drag.y0, drag.fine);
      setPiece(drag.piece, c, false);
      showRing(ev.clientX, ev.clientY, c);
    }
  }, true);
  addEventListener('pointerdown', ev => {
    if (ev.button !== 0) return;
    if (state === 'closed') {
      if (!isCanvasEvent(ev) || !overInkwell(ev.clientX, ev.clientY)) return;
      if (open('click')) { ev.stopImmediatePropagation(); ev.preventDefault(); }
      // WP-03 I-8: a click on it while it can't open says why (never silent)
      else if (blockedWhy()) { blockedAt = performance.now(); showHint(); setTimeout(showHint, 2300); emit('ink:blocked', { why: blockedWhy() }); }
      return;
    }
    if (state !== 'open' && state !== 'opening') return;
    if (!isCanvasEvent(ev)) return; // HTML (the proxy, the card) works as usual
    ev.stopImmediatePropagation();
    const p = pieceAt(ev.clientX, ev.clientY);
    if (!p) { if (turnaround?.inside(ev.clientX, ev.clientY)) return; close('click'); return; }
    const tNow = performance.now();
    if (tNow - lastDown.t < G2.palm.dblMs && Math.hypot(ev.clientX - lastDown.x, ev.clientY - lastDown.y) < G2.palm.dblPx * 2) {
      lastDown = { t: -1e9, x: 0, y: 0 };
      drag = null; ring.hidden = true;
      const on = cursor.setPalm?.();
      emit('ink:palm', { on });
      showHint(on ? 'Palm up. Double-click again to turn it back.' : 'Palm down again.');
      return;
    }
    lastDown = { t: tNow, x: ev.clientX, y: ev.clientY };
    setHover(p);
    drag = { piece: p, x0: ev.clientX, y0: ev.clientY, start: { ...colourNow(p) }, fine: ev.shiftKey };
    showRing(ev.clientX, ev.clientY, colourNow(p));
    try { canvas.setPointerCapture?.(ev.pointerId); } catch { /* fine */ }
  }, true);
  addEventListener('pointerup', ev => {
    if (state === 'closed' || state === 'closing') return;
    if (isCanvasEvent(ev)) ev.stopImmediatePropagation();
    endDrag();
  }, true);
  addEventListener('click', ev => { if (state !== 'closed' && isCanvasEvent(ev)) ev.stopImmediatePropagation(); }, true);
  addEventListener('keydown', ev => {
    if (ev.key === 'Escape' && state !== 'closed' && state !== 'closing') close('key');
    // row 21: Delete / Backspace on the piece under the spark: back to plain steel
    if ((ev.key === 'Delete' || ev.key === 'Backspace') && state === 'open' && hover && !(ev.target instanceof HTMLButtonElement)) { ev.preventDefault(); setPiece(hover, { h: 0, b: BRIGHTNESS.default }, true, true); }
  });

  // ── the display pose: wrap the gauntlet's place() (the controller calls it every frame) ─
  const PQd = G.rig.quats(POSES.display);
  const poseBones = Object.keys(PQd).filter(b => /^(index|middle|ring|little|thumb)/.test(b));
  const origPlace = G.place;
  const focus = new THREE.Vector3(), dTip = new THREE.Vector3(), tipW = new THREE.Vector3(), local = new THREE.Vector3();
  const dQ = new THREE.Quaternion(), qW = new THREE.Quaternion(), qa = new THREE.Quaternion();
  function displaySpot() {
    const L = ctx.layout();
    const a = L.seats[L.you].axis;
    const p = toTable(a, C.d, C.lat);
    dTip.set(p.x, p.y, C.z);
    const f = toTable(a, C.d + C.focusD, C.lat + C.focusLat);
    focus.set(f.x, f.y, 0);
    // fingers toward the Pot, the back of the hand up, nearly level
    dQ.setFromAxisAngle(Z, a + Math.PI).multiply(qa.setFromAxisAngle(Y, (RIG.pitchDeg * 0.25) * D));
    // WP-02 item 36: the palm flip shows on the displayed hand too
    const pk = cursor.wrist?.().palmK ?? 0;
    if (pk > 0) dQ.multiply(qa.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI * pk * pk * (3 - 2 * pk)));
  }
  const ease = (/** @type {number} */ x) => x * x * (3 - 2 * x);
  const actual = new THREE.Vector3();
  G.place = function (/** @type {THREE.Vector3} */ tip, /** @type {THREE.Quaternion} */ handQ, /** @type {any} */ o) {
    const hand = G.rig.bones.hand;
    if (e <= 0) {
      if (hand.scale.x !== 1) hand.scale.setScalar(1);
      return origPlace.call(G, tip, handQ, o);
    }
    const k = ease(e);
    displaySpot();
    const bones = G.rig.bones;
    for (const b of poseBones) bones[b].quaternion.slerp(PQd[b], k);
    // the owner: the hand at 1.6× (the hand bone carries the back plate, knuckles and fingers; the
    // forearm stays the arm's size)
    hand.scale.setScalar(1 + (C.scale - 1) * k);
    tipW.copy(tip).lerp(dTip, k);
    qW.copy(handQ).slerp(dQ, k);
    // the arm solver measures the fingertip without the hand's scale: solve, see where the tip
    // landed, and solve again shifted by the miss
    origPlace.call(G, tipW, qW, o);
    (o?.helper ?? G.helpers.pointerTip).getWorldPosition(actual);
    local.copy(tipW).multiplyScalar(2).sub(actual);
    return origPlace.call(G, local, qW, o);
  };

  // ── per frame ─────────────────────────────────────────────────────────────────────────
  const camPos = new THREE.Vector3(), camTgt = new THREE.Vector3(), bPos = new THREE.Vector3(), bTgt = new THREE.Vector3();
  let wasOpen = false;
  // the seat camera's override renders a frame at once, so it is set after this frame, and only on a change
  let camKey = '', camQueued = /** @type {any} */ (null);
  /** @param {number[]|null} position @param {number[]|null} target */
  function camWant(position, target) {
    const key = position ? position.join() + target?.join() : 'none';
    if (key === camKey) return;
    camKey = key;
    const first = camQueued === null;
    camQueued = position ? { position, target } : 'none';
    if (first) queueMicrotask(() => { const q = camQueued; camQueued = null; stage.camera.override(q === 'none' ? null : q); });
  }
  ctx.onPhase('physics', (/** @type {number} */ dt, /** @type {number} */ t) => {
    syncTurnaround();
    turnaround?.spin(!drag && !turnaround.inside(ptr.x, ptr.y));
    placeInk();
    if (t - scanAt > 400) { scanAt = t; scanRemotes(); }
    // the opening and closing blend
    const ms = reduced() ? 120 : state === 'closing' ? C.closeMs : C.openMs;
    if ((state === 'opening' || state === 'open') && myTurn()) close('turn');
    if (state === 'opening') { e = Math.min(1, e + dt / ms); if (e >= 1) { state = 'open'; emit('ink:open', {}); syncProxy(); } }
    else if (state === 'closing') { e = Math.max(0, e - dt / ms); if (e <= 0) { state = 'closed'; syncProxy(); } }
    // the camera eases closer (and back)
    if (e > 0 && camBase) {
      displaySpot();
      const k = ease(e) * C.cameraEase;
      bPos.fromArray(camBase.position); bTgt.fromArray(camBase.target);
      // the target slides toward the hand and the camera dollies in along its own line of sight
      camTgt.copy(bTgt).lerp(focus, k);
      camPos.copy(bPos).sub(bTgt).multiplyScalar(1 - k).add(camTgt);
      camWant(camPos.toArray().map(v => +v.toFixed(3)), camTgt.toArray().map(v => +v.toFixed(3)));
      wasOpen = true;
    } else if (wasOpen) { camWant(null, null); wasOpen = false; camBase = null; }
    // hover: the quill sways over the inkwell; a piece glows under the spark while open
    if (ptr.moved && ptr.in) {
      ptr.moved = false;
      if (state === 'closed') { overInk = overInkwell(ptr.x, ptr.y); hoverInk = canOpen() && overInk; }
      else if (state === 'open' && !drag) setHover(pieceAt(ptr.x, ptr.y));
      document.body.classList.toggle('b4-ink-hover', hoverInk && state === 'closed');
      showHint();
    }
    const target = (hoverInk && state === 'closed') || state === 'opening' ? 1 : 0;
    swayK += (target - swayK) * Math.min(1, dt / 160);
    if (swayK < 0.002 && target === 0) swayK = 0;
    // WP-05 item 101: the feather as your cursor (no sway while it is out of the ink)
    const fMoved = feather.step(dt, t, ptr.x, ptr.y, ptr.in);
    const moved = feather.state === 'home' ? ink.sway(reduced() ? 0 : swayK, t) : fMoved;
    if (moved || e > 0 || state !== 'closed') ctx.wake('ink');
  });
  ctx.keepAwake?.(() => state !== 'closed' || swayK > 0 || !!drag || feather.state !== 'home', 'inkwell');

  // ── the HTML proxy (global-rules.md "Accessibility") ──────────────────────────────────
  const hidden = { position: 'fixed', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', clipPath: 'inset(50%)', whiteSpace: 'nowrap', left: '0', bottom: '0' };
  const proxy = document.createElement('div');
  proxy.className = 'b4-ink-proxy';
  Object.assign(proxy.style, hidden);
  proxy.addEventListener('focusin', () => { Object.assign(proxy.style, { position: 'fixed', width: 'auto', height: 'auto', clip: 'auto', clipPath: 'none', left: '12px', bottom: '12px', zIndex: '50', background: 'rgba(20,14,8,.92)', color: '#f3e6c8', padding: '8px', borderRadius: '6px', font: '14px "IM Fell English", serif', overflow: 'visible', whiteSpace: 'normal', maxWidth: '420px' }); });
  proxy.addEventListener('focusout', ev => { if (!proxy.contains(/** @type {Node} */ (ev.relatedTarget))) Object.assign(proxy.style, hidden); });
  const openBtn = document.createElement('button');
  openBtn.type = 'button';
  openBtn.id = 'b4-inkwell';
  openBtn.textContent = 'Colour your gauntlet (inkwell)';
  openBtn.addEventListener('click', () => { if (state === 'closed' || state === 'closing') open('key'); else close('key'); });
  const list = document.createElement('div');
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', 'Gauntlet pieces: left and right arrows change the hue, up and down the brightness');
  /** @type {Record<string, HTMLButtonElement>} */ const pieceBtn = {};
  for (const p of KEY_PIECES) {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.piece = p;
    b.addEventListener('focus', () => { if (state === 'open' || state === 'opening') setHover(p); });
    b.addEventListener('keydown', ev => {
      const c = colourNow(p);
      // WP-02 item 25: 1° and 0.01 a press, Shift ten times that
      const step = ev.shiftKey ? 10 : 1, KH = G2.ink.keyHueDeg, KB = G2.ink.keyBright;
      let n = null;
      if (ev.key === 'ArrowLeft') n = { h: (c.h + 360 - KH * step) % 360, b: c.b };
      if (ev.key === 'ArrowRight') n = { h: (c.h + KH * step) % 360, b: c.b };
      if (ev.key === 'ArrowUp') n = { h: c.h, b: Math.min(BRIGHTNESS.max, +(c.b + KB * step).toFixed(3)) };
      if (ev.key === 'ArrowDown') n = { h: c.h, b: Math.max(BRIGHTNESS.min, +(c.b - KB * step).toFixed(3)) };
      // row 21: Delete / Backspace puts the piece back to plain steel (hue 0 itself is red)
      if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); setPiece(p, { h: 0, b: BRIGHTNESS.default }, true, true); labelPiece(p); return; }
      if (!n) return;
      ev.preventDefault();
      setPiece(p, n, true);
      labelPiece(p);
    });
    pieceBtn[p] = b;
    list.append(b);
  }
  const live = document.createElement('div');
  live.setAttribute('aria-live', 'polite');
  live.className = 'b4-ink-live';
  proxy.append(openBtn, list, live);
  document.body.append(proxy);
  /** @param {string} p */
  function labelPiece(p) { const c = colourNow(p); pieceBtn[p].textContent = isPlain(c) ? `${LABEL[p]}: plain steel` : `${LABEL[p]}: hue ${c.h.toFixed(1)}°, brightness ${c.b.toFixed(2)}`; }
  function syncProxy() {
    const isOpen = state === 'open' || state === 'opening';
    openBtn.textContent = isOpen ? 'Done colouring (back to your gauntlet)' : 'Colour your gauntlet (inkwell)';
    openBtn.disabled = !isOpen && !canOpen();
    openBtn.setAttribute('aria-expanded', String(isOpen));
    list.hidden = !isOpen;
    for (const p of KEY_PIECES) labelPiece(p);
    showHint();
  }
  let lastLive = '';
  on('ink:open', () => { if (lastLive !== 'open') live.textContent = lastLive = 'Your gauntlet is out flat. Choose a piece to colour.'; });
  on('ink:close', () => { live.textContent = lastLive = 'Your gauntlet is back.'; });
  syncProxy();

  return {
    get state() { return state; },
    get e() { return +e.toFixed(3); },
    get hover() { return hover; },
    get colours() { return colours; },
    get sent() { return sent; },
    get turnaround() { return turnaround; },
    /** WP-05 item 101: the feather cursor ('home' | 'rising' | 'cursor' | 'lowering') and its nib */
    get feather() { return { state: feather.state, nib: feather.nib(), onTop: feather.onTop }; },
    get hint() { return hint.style.opacity === '1' ? hint.textContent : ''; },
    /** WP-03 I-8: why it can't open now (null = it can) */
    blockedWhy: () => blockedWhy(),
    open, close, pieceAt,
    /**
     * WP-04 (re-check: the hover named one piece, another was recoloured): over a grid of screen
     * points on your hand, the piece the pick names vs the piece DRAWN there (its `vcPiece`, which
     * is what the tint and the glow use); and, for the merged finger mesh, each vertex's piece vs
     * the bone it rides. @param {number} [step] px
     */
    audit(step = 5) {
      G.model.root.updateMatrixWorld(true);
      /** @type {THREE.Object3D[]} */ const drawn = [];
      G.model.root.traverse((/** @type {any} */ o) => { if (o.isMesh && o.visible && o.material === G.steel && o.geometry?.attributes?.vcPiece && !o.isInstancedMesh) drawn.push(o); });
      ctx.scene.getObjectByName('arm')?.traverse((/** @type {any} */ o) => { if (o.isMesh && o.name === 'arm-steel') drawn.push(o); });
      // the strap and the rivets are drawn too (leather; instanced): count them as what they are
      G.model.root.traverse((/** @type {any} */ o) => { if (o.isMesh && o.visible && (o.name === 'strap' || o.isInstancedMesh && /^rivets-/.test(o.name))) drawn.push(o); });
      // skinned meshes: bounds at the pose now, or the ray skips them
      for (const o of drawn) if (/** @type {any} */ (o).isSkinnedMesh) { /** @type {any} */ (o).computeBoundingSphere(); /** @type {any} */ (o).computeBoundingBox(); }
      const box = new THREE.Box3().setFromObject(G.model.root), r = canvas.getBoundingClientRect();
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let c = 0; c < 8; c++) { const q = stage.project(c & 1 ? box.max.x : box.min.x, c & 2 ? box.max.y : box.min.y, c & 4 ? box.max.z : box.min.z); x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
      x0 = Math.max(r.left, x0); y0 = Math.max(r.top, y0); x1 = Math.min(r.right, x1); y1 = Math.min(r.bottom, y1);
      /** @type {Record<string, {n: number, ok: number, as: Record<string, number>}>} */ const by = {};
      let n = 0, ok = 0;
      for (let y = y0; y <= y1; y += step) for (let x = x0; x <= x1; x += step) {
        if (turnaround?.inside(x, y)) continue;
        const named = pieceAt(x, y);
        aim(x, y);
        let shown = /** @type {string|null} */ (null);
        for (const hit of ray.intersectObjects(drawn, false)) {
          const o = /** @type {any} */ (hit.object);
          if (o.name === 'strap') { shown = 'leather'; break; }
          if (o.isInstancedMesh) { shown = 'rivets'; break; }
          const a = o.geometry.attributes.vcPiece; const id = a && hit.face ? a.getX(hit.face.a) : 0; if (id) { shown = STEEL_PIECES[id - 1] ?? null; break; }
        }
        if (!named && !shown) continue;
        n++;
        const k = named ?? '(none)';
        const e = (by[k] ??= { n: 0, ok: 0, as: {} });
        e.n++;
        if (named === shown) { ok++; e.ok++; } else e.as[shown ?? '(none)'] = (e.as[shown ?? '(none)'] ?? 0) + 1;
      }
      // the merged finger mesh: piece by vertex vs its bone
      /** @type {Record<string, Record<string, number>>} */ const bones = {};
      const fs = /** @type {any} */ (G.model.root.getObjectByName('gauntlet-fingers') ?? ctx.scene.getObjectByName('gauntlet-fingers'));
      if (fs) {
        const vp = fs.geometry.attributes.vcPiece, si = fs.geometry.attributes.skinIndex;
        for (let i = 0; i < vp.count; i++) { const pc = STEEL_PIECES[vp.getX(i) - 1] ?? '(none)', bn = fs.skeleton.bones[si.getX(i)]?.name ?? '?'; (bones[pc] ??= {})[bn] = (bones[pc][bn] ?? 0) + 1; }
      }
      return { n, ok, by, bones };
    },
    /** Set one piece as a drag would end (tests / debug). @param {string} piece @param {number} h @param {number} b */
    set(piece, h, b) { setPiece(piece, { h, b }, true); return colours[piece]; },
    /** Screen point of the inkwell (tests). */
    inkwellScreen() { const v = new THREE.Vector3(); ink.hit.getWorldPosition(v); v.z += 1.6; return stage.project(v.x, v.y, v.z); },
    /** Screen point over a piece of your hand (tests): its first mesh's bounding-sphere centre. @param {string} piece */
    pieceScreen(piece) {
      if (ARM_PIECES.includes(piece)) return turnaround?.pieceScreen(piece) ?? null;
      G.model.root.updateMatrixWorld(true);
      const r = canvas.getBoundingClientRect();
      const v = new THREE.Vector3();
      const armId = STEEL_PIECES.indexOf(piece) + 1;
      for (const o of pickables().filter(x => x.name === 'arm-steel' || pieceOfMesh(x.name) === piece)) {
        const m = /** @type {any} */ (o), pos = m.geometry.attributes.position;
        const vp = m.name === 'arm-steel' ? m.geometry.attributes.vcPiece : null;
        if (m.name === 'arm-steel' && !vp) continue;
        const n = pos.count, step = Math.max(1, Math.floor(n / (vp ? 2000 : 80)));
        for (let i = 0; i < n; i += step) {
          if (vp) { if (vp.getX(i) !== armId) continue; m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld); const s = stage.project(v.x, v.y, v.z); if (s.x < r.left + 4 || s.y < r.top + 4 || s.x > r.right - 4 || s.y > r.bottom - 4) continue; if (pieceAt(s.x, s.y) === piece) return s; continue; }
          v.fromBufferAttribute(pos, i);
          if (m.isInstancedMesh) { const im = new THREE.Matrix4(); m.getMatrixAt(0, im); v.applyMatrix4(im); }
          v.applyMatrix4(m.matrixWorld);
          const s = stage.project(v.x, v.y, v.z);
          if (s.x < r.left + 4 || s.y < r.top + 4 || s.x > r.right - 4 || s.y > r.bottom - 4) continue;
          if (pieceAt(s.x, s.y) === piece) return s;
        }
      }
      return null;
    },
    ink,
  };
}
