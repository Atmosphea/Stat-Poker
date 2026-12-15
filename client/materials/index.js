// @ts-check
/**
 * Mats, backgrounds, deboss, washes and the fold ring's fill (the owner, table.md "Mats and backgrounds",
 * "Deboss", "Washes"). OWNER: lane A5. Signatures are frozen after stage 1.
 *
 * Seats are table seat indices (shared/layout.js). Calls are cheap and may come every frame.
 *
 *   mat(name)          one MeshPhysicalMaterial per mat (mat.js), created on first use and kept;
 *                      switching mats frees the other mats' textures from the GPU
 *   background(name)   marble (background.js) or the kit's plank desk (wood, with wood burning)
 *   deboss / wash / foldFill   state here; the mat shader draws it (shared uniforms in mat.js)
 *   attach(stage)      called by lane A5's start(): hands over the renderer (deboss height maps),
 *                      the kit textures (paper, walnut), the seat layout and the frame hook
 *
 * Without a renderer (unit tests, before attach) everything works on state alone and the maps
 * are small procedural ones; deboss text waits and is drawn once a renderer is attached.
 *
 * Bus events (client/events/index.js): `mat:deboss` {seat, kind: 'text'|'hidden'|'clear'},
 * `mat:wash` {seat, kind}, `mat:fold-fill` {seat, k}.
 */
import * as THREE from 'three';
import { MATS, BACKGROUNDS, TIMING, VELVET_HUE_DEFAULT } from '../../shared/config.js';
import { layoutFor } from '../../shared/layout.js';
import { emit, on } from '../kit/bus.js';
import { clock } from '../kit/util/clock.js';
import A5 from '../config/a5.js';
import R1S from '../config/r1s.js';
import { createMatMaterial, setMaps, shared, MAX_SEATS } from './mat.js';
import { createMarble, setMarbleMaps } from './background.js';
import { proceduralSet, assetOrProcedural, notes, textureBytes, made } from './maps.js';
import { washAt, debossAt, washDuration } from './timeline.js';
import { createNameCarve, nameBox } from './name-carve.js';
import R2P from '../config/r2p.js';
import { adoptWalnut } from './walnut-copy.js';
import { NAME_LAYER, NAME_MARK } from '../deboss/index.js';

/** Lane A5 replaced the stage-1 stand-in: the contract tests are real from here on. */
export const STAND_IN = false;

/** @typedef {'velvet'|'lox'|'jute'|'paper'} MatName */
/** @typedef {'marble'|'wood'} BackgroundName */
/** @typedef {'check'|'call'|'raise'|'allIn'|'fold'} WashKind */

/** Every call received (tests and debugging read it; most recent 500). @type {{fn: string, args: any[]}[]} */
export const calls = [];
const log = (/** @type {string} */ fn, /** @type {any[]} */ args) => { calls.push({ fn, args }); if (calls.length > 500) calls.shift(); };

const SEED = 0x5747;
const BG_PLANE = { width: 420, height: 320 };

/** @type {Map<string, THREE.Material>} */
const cache = new Map();
/** @type {Map<string, import('./maps.js').TexSet>} the base maps per mat/background */
const sets = new Map();
/** the mat and background most recently handed out */
let currentMat = /** @type {MatName|null} */ (null), currentBg = /** @type {BackgroundName|null} */ (null);

/** @type {{renderer: THREE.WebGLRenderer|null, tex: any, deboss: ReturnType<typeof import('../deboss/index.js').createDebossMaps>|null, wake: (r: string) => void, keepAwake: ((fn: () => boolean) => () => void)|null, layout: (() => any)|null, burn: any, frozenTime: number|null}} */
const host = { renderer: null, tex: null, deboss: null, wake: () => {}, keepAwake: null, layout: null, burn: null, frozenTime: null };

const now = () => (host.frozenTime ?? clock.now());

// ── per-seat state ─────────────────────────────────────────────────────────────────────
/** @type {import('./timeline.js').DebossState[]} */
const debossState = Array.from({ length: MAX_SEATS }, () => ({ mode: 0, pressAt: 0, liftAt: -1, text: '' }));
/** WP-01 item 15 (lane R1-S): the drawn stat's name, carved big around the chalice (deboss layer 8). */
const nameState = { mode: 0, pressAt: 0, liftAt: -1, text: '' };
/** WP-03 (lane P, I-12): the name has its own height map, laid out for one section's slice (materials/name-carve.js) */
const nameCarve = createNameCarve({ font: px => A5.panel.nameFont.replace('{px}', px.toFixed(1)) });
shared.uNameTex.value = nameCarve.tex;
let nameDrawnFor = '';
/** (re)draw the carved name for the current seat count */
function drawName() {
  const n = Math.max(2, Math.round(shared.uStar.value.x) || 4);
  const key = `${nameState.text}|${n}`;
  if (!nameState.text || key === nameDrawnFor) return;
  nameDrawnFor = key;
  const C = { r0: R1S.carve.r0, r1: R1S.carve.r1, arcFrac: R2P.carve.arcFrac, maxHeightCm: R2P.carve.maxHeightCm };
  const box = nameBox(n, C);
  const uv = nameCarve.draw(nameState.text, box);
  shared.uNameBox.value.set(box.W, box.H, uv.u, uv.v);
}
/** @type {({kind: string, at: number} | null)[]} */
const washState = new Array(MAX_SEATS).fill(null);
const foldK = new Array(MAX_SEATS).fill(0);
let layoutKey = '';

/** Free another mat's or background's textures (they re-upload if it comes back). @param {string} keep @param {string} prefix */
function freeOthers(keep, prefix) {
  for (const [k, s] of sets) if (k.startsWith(prefix) && k !== keep && s.source !== 'kit') { s.albedo.dispose(); s.normal.dispose(); s.rough.dispose(); }
}

/** Base maps for a mat. @param {MatName} name @param {(s: import('./maps.js').TexSet) => void} swap */
function matSet(name, swap) {
  // the owner (2026-11-20): code recreations, not photos: the Assetz pictures are reference only
  // (`photoTextures` in config/a5.js turns the processed photos back on, for comparison)
  if (name === 'lox') { if (A5.photoTextures) return assetOrProcedural('lox', SEED + 2, swap); notes.lox = 'procedural (code recreation of the pelt)'; return proceduralSet('lox', SEED + 2); }
  if (name === 'jute') { notes.jute = 'procedural (no Assetz jute texture)'; return proceduralSet('jute', SEED + 3); }
  if (name === 'paper') { notes.paper = 'procedural paper until the kit paper is drawn'; return proceduralSet('paper', SEED + 4); }
  notes.velvet = 'procedural';
  return proceduralSet('velvet', SEED + 1);
}

/** The kit paper: one non-tiling 96 × 54 cm sheet, read mirrored (inside its worn edges). @param {THREE.MeshPhysicalMaterial} m */
function useKitPaper(m) {
  const p = paperCopy.rts ?? host.tex?.out?.paper;
  if (!p) return;
  const set = { albedo: p.albedo.texture, normal: p.normal.texture, rough: p.roughness.texture, source: 'kit', px: p.albedo.width };
  sets.set('mat:paper', set);
  // the sheet's inner 84 % (past the deckle and the burnt edges), 96 × 54 cm
  setMaps(m, set, { tileX: 96 * 0.84, tileY: 54 * 0.84, mirror: 0.08 });
  notes.paper = paperCopy.rts ? `kit paper, ${p.albedo.width} × ${p.albedo.height} copy (mirrored, inside its edges)` : 'kit paper (mirrored, inside its edges)';
}

// ── the Paper mat's own copy of the kit sheet (checker stage 3, item 22: GPU memory) ──────

const COPY = /* glsl */ `uniform sampler2D uSrc; void main() { gl_FragColor = texture2D(uSrc, vUv); }`;
/** @type {{rts: {albedo: THREE.WebGLRenderTarget, normal: THREE.WebGLRenderTarget, roughness: THREE.WebGLRenderTarget} | null, released: boolean, note: string}} */
const paperCopy = { rts: null, released: false, note: '' };

/**
 * Copy the kit paper (albedo, normal, roughness) into smaller targets of this lane's own (kit
 * painter targets, so `tex.memory()` counts them), point the Paper mat at them, then release the
 * full-size kit sheet if nothing else in the scene draws it. Runs once the kit textures are drawn
 * and again after a context restore (the kit's rerun paints the released sheet back).
 * @param {THREE.Object3D | null} scene
 */
function shrinkKitPaper(scene) {
  const C = A5.paperCopy, tex = host.tex, P = tex?.painter, p = tex?.out?.paper;
  if (!C?.enabled || !P?.target || !P.paint || !p?.albedo) return;
  /** @type {any} */
  const rts = paperCopy.rts ?? {};
  for (const [k, color] of /** @type {[('albedo'|'normal'|'roughness'), string][]} */ ([['albedo', 'srgb'], ['normal', 'linear'], ['roughness', 'linear']])) {
    const src = p[k];
    if (!rts[k]) {
      const w = Math.max(4, Math.round(src.width * C.scale)), h = Math.max(4, Math.round(src.height * C.scale));
      rts[k] = P.target(w, h, { color, repeat: false, anisotropy: src.texture.anisotropy });
      rts[k].texture.name = `a5.paper.${k}`;
    }
    P.paint(rts[k], COPY, { uSrc: { value: src.texture } });
  }
  paperCopy.rts = rts;
  const m = cache.get('mat:paper');
  if (m) useKitPaper(/** @type {THREE.MeshPhysicalMaterial} */ (m));
  if (!C.releaseKit) return;
  // release only if no other material in the scene samples the kit sheet
  const kit = new Set([p.albedo.texture, p.normal.texture, p.roughness.texture]);
  /** @type {string[]} */
  const users = [];
  scene?.traverse(o => {
    const mats = /** @type {any} */ (o).material;
    for (const mm of Array.isArray(mats) ? mats : mats ? [mats] : []) {
      for (const v of Object.values(mm)) if (v && kit.has(v)) users.push(mm.name || o.name || '?');
      for (const u of Object.values(mm.uniforms ?? {})) if (u && kit.has(/** @type {any} */ (u).value)) users.push(mm.name || o.name || '?');
    }
  });
  if (users.length) { paperCopy.note = `kit paper kept: used by ${[...new Set(users)].join(', ')}`; return; }
  for (const k of /** @type {const} */ (['albedo', 'normal', 'roughness'])) P.release(p[k]);
  paperCopy.released = true;
  paperCopy.note = 'kit paper sheet released (the Paper mat reads its own copy)';
}

/** Resolve once the kit textures are drawn. @param {any} stage */
function kitTexturesDrawn(stage) {
  const viaStage = stage.textures?.ready?.();
  if (viaStage) return Promise.resolve(viaStage);
  return new Promise(resolve => { const poll = () => (host.tex?.timing?.done ? resolve(undefined) : clock.after(100, poll)); poll(); });
}

/**
 * The star mat's material for one mat kind (one shader, base maps swapped). The same object is
 * returned for the same name, so switching mats is a material swap on the mat mesh.
 * @param {MatName} name @param {{hue?: number}} [o]  hue: the host's velvet hue, degrees
 * @returns {THREE.Material}
 */
export function mat(name, o = {}) {
  if (!MATS.includes(name)) throw new RangeError(`unknown mat ${name}`);
  log('mat', [name, o]);
  const key = `mat:${name}`;
  let m = /** @type {THREE.MeshPhysicalMaterial | undefined} */ (cache.get(key));
  if (!m) {
    const L = /** @type {any} */ (A5.mats)[name], D = /** @type {any} */ (A5.deboss)[name];
    /** @type {THREE.MeshPhysicalMaterial} */
    let made2;
    const set = matSet(name, s => { sets.set(key, s); setMaps(made2, s); host.wake('mat:fallback'); });
    sets.set(key, set);
    made2 = createMatMaterial(name, set, L, D);
    m = made2;
    cache.set(key, m);
    if (name === 'paper' && host.tex) useKitPaper(m);
  }
  if (name === 'velvet') {
    const hue = typeof o.hue === 'number' ? o.hue : (m.userData.hue ?? VELVET_HUE_DEFAULT);
    m.userData.hue = hue;
    const L = A5.mats.velvet;
    m.color.setHSL(((hue % 360) + 360) % 360 / 360, L.sat, L.light, THREE.SRGBColorSpace);
    m.sheenColor.setHSL(((hue % 360) + 360) % 360 / 360, Math.min(1, L.sat + 0.1), Math.min(1, L.light * 3.2), THREE.SRGBColorSpace);
  }
  if (currentMat !== name) { currentMat = name; freeOthers(key, 'mat:'); }
  return m;
}

/** The wood background: the kit desk plank shader (filled in at attach; a plain stand-in before). */
function woodMaterial() {
  const m = new THREE.MeshStandardMaterial({ name: 'bg:wood', color: '#3b2414', roughness: 0.6, metalness: 0 });
  m.userData.a5Pending = true;
  return m;
}

/**
 * The background plane's material.
 * @param {BackgroundName} name @returns {THREE.Material}
 */
export function background(name) {
  if (!BACKGROUNDS.includes(name)) throw new RangeError(`unknown background ${name}`);
  log('background', [name]);
  const key = `bg:${name}`;
  let m = cache.get(key);
  if (!m) {
    if (name === 'marble') {
      /** @type {THREE.MeshStandardMaterial} */
      let mm;
      const set = A5.photoTextures
        ? assetOrProcedural('marble', SEED + 5, s => { sets.set(key, s); setMarbleMaps(mm, s); host.wake('bg:fallback'); })
        : (notes.marble = 'procedural (code recreation: chipped stone, churning white)', proceduralSet('marble', SEED + 5));
      sets.set(key, set);
      mm = createMarble(set, BG_PLANE);
      m = mm;
    } else {
      m = woodMaterial();
      if (host.tex) upgradeWood(/** @type {THREE.MeshStandardMaterial} */ (m));
    }
    cache.set(key, m);
  }
  if (currentBg !== name) { currentBg = name; freeOthers(key, 'bg:'); }
  return m;
}

/** WP-08 item 105: seats whose showdown number stays engraved until the next draw (a clear or a swirl is ignored) */
const pinnedDeboss = new Set();
/** Keep this seat's pressed number until `unpinDeboss()` (the next draw). @param {number} seat */
export function pinDeboss(seat) { if (seat >= 0 && seat < MAX_SEATS) pinnedDeboss.add(seat); }
/** The next draw: every pinned number may go again. */
export function unpinDeboss() { pinnedDeboss.clear(); }
/**
 * Press text into a seat's deboss panel (600 ms press, from the centre out); `'hidden'` presses the
 * same fixed-size panel filled with swirling noise (other players' numbers); `null` lifts it (500 ms).
 * @param {number} seat @param {string | 'hidden' | null} text  e.g. 'Boars killed\n1,204'
 */
export function deboss(seat, text) {
  log('deboss', [seat, text === null || text === 'hidden' ? text : '(text)']);
  if (!(seat >= 0 && seat < MAX_SEATS)) return;
  if (pinnedDeboss.has(seat) && (text === null || text === undefined || text === 'hidden')) return;
  const s = debossState[seat], t = now();
  if (text === null || text === undefined) {
    if (s.mode !== 0 && s.liftAt < 0) s.liftAt = t;
    emit('mat:deboss', { seat, kind: 'clear' });
  } else {
    const hidden = text === 'hidden';
    s.mode = hidden ? 2 : 1;
    s.pressAt = t; s.liftAt = -1;
    s.text = hidden ? '' : String(text);
    // hidden panels never put anything on the GPU: the shader draws the swirl
    if (!hidden) host.deboss?.draw(seat, s.text);
    emit('mat:deboss', { seat, kind: hidden ? 'hidden' : 'text' });
  }
  host.wake('mat:deboss');
}

/**
 * WP-01 item 15 (lane R1-S): carve the drawn stat's name big into every section of the mat, around
 * the chalice (every mat: one shader). `null` lifts it. Only ever the stat's public name.
 * @param {string|null} text
 */
export function carveName(text) {
  const t = now();
  if (text === null || text === undefined || text === '') {
    if (nameState.mode !== 0 && nameState.liftAt < 0) nameState.liftAt = t;
    emit('mat:carve', { kind: 'clear' });
  } else {
    nameState.mode = 1; nameState.pressAt = t; nameState.liftAt = -1; nameState.text = String(text);
    nameDrawnFor = ''; drawName();
    emit('mat:carve', { kind: 'text', text: nameState.text });
  }
  host.wake('mat:carve');
}
/** The carve's state (tests): {on, text, press, depth}. */
export function carveState() {
  const a = debossAt(nameState, now(), { pressMs: R1S.carve.pressMs, liftMs: R1S.carve.liftMs });
  return { on: nameState.mode !== 0, text: nameState.text, press: a.press, depth: a.depth, layout: nameCarve.state() };
}

/**
 * Wash a seat's installation (green for check/call, orange bleeding to green for raise/all in, red
 * for fold), as everyone sees it.
 * @param {number} seat @param {WashKind} kind
 */
export function wash(seat, kind) {
  log('wash', [seat, kind]);
  if (!(seat >= 0 && seat < MAX_SEATS)) return;
  washState[seat] = { kind: String(kind), at: now() };
  emit('mat:wash', { seat, kind });
  host.wake('mat:wash');
}

/**
 * The fold ring's ink fill while the press is held (0 = empty, 1 = full: the fold happens).
 * @param {number} seat @param {number} k 0–1
 */
export function foldFill(seat, k) {
  const v = Math.max(0, Math.min(1, Number(k) || 0));
  log('foldFill', [seat, v]);
  if (!(seat >= 0 && seat < MAX_SEATS)) return;
  if (foldK[seat] !== v) { foldK[seat] = v; emit('mat:fold-fill', { seat, k: v }); host.wake('mat:fold-fill'); }
  shared.uFold.value[seat].w = v;
}

/**
 * Rebuild GPU-side textures after a WebGL context restore (table-stage.js calls it).
 * Data textures re-upload by themselves once marked; the deboss layers are drawn again.
 */
export function restore() {
  log('restore', []);
  for (const t of made.values()) if (/** @type {any} */ (t).isDataTexture || t.image) t.needsUpdate = true;
  host.deboss?.restore();
  host.wake('mat:restore');
}

// ── the frame update (uniforms) ────────────────────────────────────────────────────────

/** Seat geometry into the shared uniforms (when the seat count or your seat changes). */
let layoutAt = -1e9;
function syncLayout() {
  // the layout is worked out at most every 250 ms (a seat change is rare; layoutFor is not free)
  const t = clock.now();
  if (t - layoutAt < 250 && layoutKey) return;
  layoutAt = t;
  const L = host.layout ? host.layout() : layoutFor(4, 0);
  const key = `${L.n ?? L.seats.length}:${L.you ?? 0}`;
  if (key === layoutKey) return;
  layoutKey = key;
  const n = L.seats.length;
  shared.uStar.value.x = n;
  // WP-04 item 5: which section is yours (its wash rim is drawn narrower and calmer: it is nearest the camera)
  shared.uWashRim.value.z = L.you ?? 0;
  for (let i = 0; i < MAX_SEATS; i++) {
    const s = L.seats[i];
    if (!s) { shared.uDebRect.value[i].set(0, 0, 0, 0); continue; }
    shared.uSeatAxis.value[i] = s.axis;
    shared.uDebRect.value[i].set(s.deboss.x, s.deboss.y, s.axis, shared.uDebRect.value[i].w);
    shared.uFold.value[i].set(s.fold.x, s.fold.y, s.fold.r, foldK[i]);
    shared.uCheck.value[i].set(s.check.x, s.check.y, s.check.r);
  }
}

/** @returns {boolean} whether anything is still moving (the stage keeps drawing) */
function update() {
  syncLayout();
  const t = now();
  shared.uTime.value = t;
  let moving = false;
  const T = { pressMs: TIMING.debossPressMs, liftMs: TIMING.debossLiftMs };
  for (let i = 0; i < MAX_SEATS; i++) {
    const s = debossState[i];
    const a = debossAt(s, t, T);
    if (!a.active && s.mode !== 0) { s.mode = 0; s.text = ''; }
    shared.uDebRect.value[i].w = s.mode;
    shared.uDebAnim.value[i].set(a.press, a.depth, (i * 0.37) % 1, 0);
    if (a.moving) moving = true;
    const w = washState[i];
    if (w) {
      const e = washAt(w.kind, t - w.at, A5.wash);
      if (e.done) { washState[i] = null; shared.uWashCol.value[i].set(0, 0, 0, 0); }
      else { shared.uWashCol.value[i].set(e.color.r, e.color.g, e.color.b, e.intensity); shared.uWashFront.value[i] = e.front; moving = true; }
    }
  }
  {
    const a = debossAt(nameState, t, { pressMs: R1S.carve.pressMs, liftMs: R1S.carve.liftMs });
    if (!a.active && nameState.mode !== 0) { nameState.mode = 0; nameState.text = ''; }
    shared.uNameAnim.value.set(a.press, a.depth, R1S.carve.r0, R1S.carve.r1);
    shared.uNameLook.value.set(R1S.carve.arcFrac, R2P.carve.depth, A5.panel.pressSoft, R2P.carve.rim);
    if (nameState.mode !== 0) drawName();
    if (a.moving) moving = true;
  }
  shared.uDebOn.value = host.deboss ? 1 : 0;
  if (host.deboss?.pending()) { moving = true; host.deboss.pump(); }
  host.burn?.update();
  return moving;
}

/**
 * Lane A5's start(): hand the real stage over. Swaps in the GPU-backed pieces (deboss maps, the
 * kit paper and desk, wood burning, the wash mask) and hooks the frame.
 * @param {any} stage  app.stage (client/scene/table-stage.js)
 * @param {{createDebossMaps: typeof import('../deboss/index.js').createDebossMaps, washMask?: () => Promise<THREE.Texture|null>, createWoodBurn?: any, woodBurnTo?: any}} deps
 */
export function attach(stage, deps) {
  const ctx = stage.ctx;
  host.renderer = ctx.renderer;
  host.tex = ctx.tex;
  host.wake = ctx.wake;
  host.keepAwake = ctx.keepAwake;
  host.layout = () => { const L = stage.layout(); return { ...L, n: L.seats.length }; };
  host.deboss = deps.createDebossMaps(ctx.renderer);
  { const V = /** @type {any} */ (globalThis).__vc; if (V) V.carve = carveState; } // WP-01 item 15: tests read the carve here
  shared.uDebTex.value = host.deboss.texture;
  // WP-04 item 8: the bake's three programs (seed, flood, shape) compiled now, at load, by a blank press
  // into the spare name layer (the name has its own map now), not on the first number of the draw show
  if (nameState.mode !== 1) void host.deboss.draw(NAME_LAYER, ' ');
  // the kit paper and desk now that the kit textures exist
  const paper = cache.get('mat:paper');
  if (paper) useKitPaper(/** @type {THREE.MeshPhysicalMaterial} */ (paper));
  const wood = cache.get('bg:wood');
  if (wood) upgradeWood(/** @type {THREE.MeshStandardMaterial} */ (wood), deps);
  else woodDeps = deps;
  // the Paper mat's own smaller copy of the kit sheet, and the sheet released (checker stage 3, item 22)
  const scene = ctx.scene ?? null;
  const shrink = () => { try { if (host.tex?.timing?.done) shrinkKitPaper(scene); } catch (e) { console.warn('[materials] paper copy failed; the kit sheet stays', e); } host.wake('mat:paper-copy'); };
  kitTexturesDrawn(stage).then(shrink);
  on('stage:context-restored', shrink);
  deps.washMask?.().then(t => { if (t) { shared.uWashMask.value = t; shared.uWashHasMask.value = 1; made.set('wash.mask', t); } }).catch(() => {});
  let moving = false;
  ctx.onPhase('scene', () => { moving = update(); });
  ctx.keepAwake(() => moving, 'materials');
  // redraw text pressed before the renderer existed
  for (let i = 0; i < MAX_SEATS; i++) if (debossState[i].mode === 1) host.deboss.draw(i, debossState[i].text);
  if (nameState.mode === 1) host.deboss.draw(NAME_LAYER, NAME_MARK + nameState.text);
  const n = Object.entries(notes).filter(([, v]) => v.startsWith('procedural (Assetz')).map(([k]) => k);
  if (n.length) console.info(`[materials] Assetz textures missing for ${n.join(', ')}: procedural fallbacks loaded`);
}
/** @type {any} */
let woodDeps = null;

/** Turn the wood stand-in into the kit desk (same material object). @param {THREE.MeshStandardMaterial} m @param {any} [deps] */
function upgradeWood(m, deps = woodDeps) {
  if (!m.userData.a5Pending || !host.tex || !deps?.createDeskPlank) { woodDeps = deps ?? woodDeps; return; }
  const W = A5.backgrounds.wood;
  const real = deps.createDeskPlank(host.tex, { lengthCm: W.plankLengthCm, widthCm: W.plankWidthCm, gnarled: true });
  const gnarl = real.onBeforeCompile, gKey = real.customProgramCacheKey();
  m.copy(real);
  m.name = 'bg:wood';
  m.userData.a5Pending = false;
  // WP-04 item 3: built after lane P released the kit walnut sheet (GPU budget)? read its half-size copy
  // (still ~3× finer than a screen pixel on the background), never the deleted sheet
  adoptWalnut(m);
  sets.set('bg:wood', { albedo: m.map, normal: m.normalMap, rough: m.roughnessMap, source: 'kit', px: 0 });
  // wood burning (kit): its patch first, then the plank shader (which replaces whole chunks)
  if (deps.createWoodBurn) {
    try {
      host.burn = deps.createWoodBurn(m);
    } catch (e) { console.warn('[materials] wood burning could not start', e); }
  }
  const burnFn = m.onBeforeCompile, burnKey = m.customProgramCacheKey();
  m.onBeforeCompile = (shader, r) => { if (host.burn) burnFn.call(m, shader, r); gnarl.call(real, shader, r); };
  m.customProgramCacheKey = () => `${gKey}+${host.burn ? burnKey : ''}`;
  m.needsUpdate = true;
  host.wake('bg:wood');
}

// ── measurement and test hooks (lane A5's debug file exposes these) ───────────────────

/** GPU bytes of the current mat's and background's textures (the images actually uploaded). */
export function memory() {
  const sum = (/** @type {string} */ k) => { const s = sets.get(k); return s ? textureBytes(s.albedo) + textureBytes(s.normal) + textureBytes(s.rough) : 0; };
  const matB = currentMat ? sum(`mat:${currentMat}`) : 0, bgB = currentBg ? sum(`bg:${currentBg}`) : 0;
  const mask = textureBytes(shared.uWashMask.value);
  return { mat: currentMat, background: currentBg, matBytes: matB, backgroundBytes: bgB, debossBytes: host.deboss?.bytes() ?? 0, washMaskBytes: mask, MB: +((matB + bgB) / 1048576).toFixed(2) };
}

/**
 * GPU bytes A5 adds outside the kit's painter (requests/a5.md 5, lane Z): mat and background sets not
 * backed by the kit (those are in `tex.memory()` already), the deboss layers and the wash mask.
 */
export function laneBytes() {
  const sum = (/** @type {string} */ k) => { const s = sets.get(k); return s && s.source !== 'kit' ? textureBytes(s.albedo) + textureBytes(s.normal) + textureBytes(s.rough) : 0; };
  const m = memory();
  return (currentMat ? sum(`mat:${currentMat}`) : 0) + (currentBg ? sum(`bg:${currentBg}`) : 0) + m.debossBytes + m.washMaskBytes + nameCarve.bytes();
}

/** Inner state for tests. */
export const debug = {
  notes,
  /** the kit sheet's and the copy's targets (tests compare them) */
  paperTargets: () => ({ kit: host.tex?.out?.paper ?? null, copy: paperCopy.rts, painter: host.tex?.painter ?? null }),
  paperCopy: () => ({ released: paperCopy.released, note: paperCopy.note, px: paperCopy.rts ? [paperCopy.rts.albedo.width, paperCopy.rts.albedo.height] : null }),
  sets: () => Object.fromEntries([...sets].map(([k, s]) => [k, { source: s.source, px: s.px }])),
  state: () => ({ deboss: debossState.map(s => ({ mode: s.mode, pressAt: s.pressAt, liftAt: s.liftAt })), wash: washState.slice(), fold: foldK.slice() }),
  /** Freeze the materials' clock at `t` ms (null = live), for pixel comparisons. @param {number|null} t */
  freeze(t) { host.frozenTime = t; update(); host.wake('mat:freeze'); },
  update,
  deboss: () => host.deboss,
  washDuration: (/** @type {string} */ k) => washDuration(k, A5.wash),
  shared,
  memory,
};

const materials = { STAND_IN, mat, background, deboss, wash, foldFill, restore, calls, attach, memory, debug };
export default materials;
