// @ts-check
/**
 * The table stage (herder kit f-foundation.md step 3; lane F, stage 1), built from kit parts:
 *
 *   - one WebGL2 renderer (#scene): AgX tone mapping, soft (PCF + radius) shadows, sRGB out;
 *   - #fx for the spark, #grain at 4%, the gauntlet-only bloom (kit/scene/post.js, BLOOM layer);
 *   - a warm key light from above and behind your seat, a hemisphere fill and a cool rim;
 *   - the governor and quality tiers (kit/scene/governor.js, kit/config/render.js quality);
 *   - render on demand: idle at 5 redraws a second, woken by input, the camera, the gauntlet moving
 *     on screen, bus events, and presence and game events from the store (net:cursor, net:ev);
 *   - plain HTML (your card, prompts, the settle-up screen) in #float, above the 3D;
 *   - WebGL context loss: pause on loss; on restore rebuild the environment and every procedural
 *     texture, re-upload every image texture and shader, and redraw (global-rules.md Robustness).
 *
 * The 3D lanes build on `ctx` (client/pot/index.js StageCtx). Debug and tests: `__vc.stage`.
 */
import * as THREE from 'three';
import './table-stage.css';
import '../kit/fonts.css';
import cfg from '../config/stage.js';
import r2pCfg from '../config/r2p.js';
import { CAMERA, TABLE } from '../../shared/config.js';
import { layoutFor, wedge, signedDistance, anchors } from '../../shared/layout.js';
import render from '../kit/config/render.js';
import { clock } from '../kit/util/clock.js';
import { rng } from '../kit/util/rng.js';
import { vc, markUsable } from '../kit/debug.js';
import { emit, on, events as busEvents } from '../kit/bus.js';
import { getQuality, setQuality, onQualityChange } from '../kit/scene/quality.js';
import { addLights, buildEnvironment, configureShadow, fitShadow } from '../kit/scene/lights.js';
import { createPost } from '../kit/scene/post.js';
import { createOverlays } from '../kit/scene/overlays.js';
import { createInput } from '../kit/scene/input.js';
import { createGovernor } from '../kit/scene/governor.js';
import { createGpuTimer } from '../kit/scene/gpu-timer.js';
import { estimateGpuMemory } from '../kit/scene/gpu-memory.js';
import { onPhase, runFrame, PHASES, phaseMs, profilePhases } from '../kit/scene/frame.js';
import { createTextures } from '../kit/textures/index.js';
import { createGauntletReflections } from '../kit/materials/gauntlet-reflections.js';
import { relinkViews } from '../kit/materials/patch.js';
import { createGauntlet } from '../kit/gauntlet/index.js';
import { createController } from '../kit/gauntlet/controller.js';
import { createSeatCamera } from './seat-camera.js';
import { createZoom } from './zoom.js';
import { createHyperReveal } from './hyper.js';
import { createPot } from '../pot/index.js';
import { createTable } from '../table/index.js';
import * as materials from '../materials/index.js';

const R = render;
const S = R.stage;

/** @typedef {'high'|'medium'|'low'|'flat'} Tier */
/** @param {Tier} t */
const tierSettings = t => R.quality.tiers[t === 'flat' ? 'low' : t];

/** @param {'canvas'|'div'} tag @param {string} id */
function layerEl(tag, id) {
  const el = document.createElement(tag);
  el.id = id;
  el.className = 'vc-layer';
  if (id !== 'float') el.setAttribute('aria-hidden', 'true');
  return el;
}

/**
 * @param {{n?: number, you?: number, parent?: HTMLElement}} [o]
 */
export function createTableStage(o = {}) {
  let n = o.n ?? 4, you = o.you ?? 0;
  const t0 = performance.now();

  // ── Layers ────────────────────────────────────────────────────────────────────────────
  const desk = document.createElement('div');
  desk.id = 'desk';
  desk.classList.add('vc-booting');
  desk.style.setProperty('--vc-boot-ms', S.bootFadeMs + 'ms');
  const els = {
    scene: /** @type {HTMLCanvasElement} */ (layerEl('canvas', 'scene')),
    float: /** @type {HTMLDivElement} */ (layerEl('div', 'float')),
    fx: /** @type {HTMLCanvasElement} */ (layerEl('canvas', 'fx')),
    grain: /** @type {HTMLDivElement} */ (layerEl('div', 'grain')),
  };
  desk.append(els.scene, els.float, els.fx, els.grain);
  (o.parent ?? document.body).append(desk);
  document.body.classList.add('mode-desk');

  let width = Math.max(1, innerWidth), height = Math.max(1, innerHeight);
  let tier = /** @type {Tier} */ (getQuality());
  const devicePR = () => (typeof devicePixelRatio === 'number' && devicePixelRatio > 0 ? devicePixelRatio : 1);

  // ── Renderer ──────────────────────────────────────────────────────────────────────────
  const renderer = new THREE.WebGLRenderer({ canvas: els.scene, antialias: false, alpha: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = R.output.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // r187: soft PCF = PCF + shadow.radius
  renderer.shadowMap.autoUpdate = false;
  renderer.setClearColor(cfg.clearColor, 1);
  renderer.info.autoReset = false;
  const gl = /** @type {WebGL2RenderingContext} */ (renderer.getContext());
  const glName = (() => {
    try { const ext = gl.getExtension('WEBGL_debug_renderer_info'); return String((ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || ''); } catch { return ''; }
  })();
  const software = S.softwareRenderer.test(glName);

  // ── Scene, environment, lights ────────────────────────────────────────────────────────
  const scene = new THREE.Scene();
  scene.name = 'table';
  let env = buildEnvironment(renderer);
  scene.environment = env.texture;
  scene.environmentIntensity = S.envIntensity;
  const L = cfg.lights;
  const lights = addLights(scene, { shadowMap: tierSettings(tier).shadowMap, keyFrom: L.keyFrom, rimFrom: L.rimFrom, shadowExtent: L.shadowExtent, keyIntensity: L.keyIntensity, fillIntensity: L.fillIntensity, rimIntensity: L.rimIntensity });

  // ── Camera, post, overlays, input ─────────────────────────────────────────────────────
  const rig = createSeatCamera({ n, you, aspect: width / height });
  const camera = rig.camera;
  const post = createPost(renderer, scene, camera);
  const overlays = createOverlays({ fx: els.fx, grain: els.grain }, rng.fork(), { grainOpacity: cfg.grainOpacity, noGlow: true });
  const input = createInput({ camera, hoverables: [] });
  const projV = new THREE.Vector3();
  /** Table point (cm) → client px. @param {number} x @param {number} y @param {number} [z] */
  function project(x, y, z = 0) {
    camera.updateMatrixWorld();
    projV.set(x, y, z).project(camera);
    return { x: (projV.x + 1) / 2 * width, y: (1 - projV.y) / 2 * height };
  }

  // ── Procedural textures (the kit's, one seed) ─────────────────────────────────────────
  /** @type {(() => void)[]} */
  const sliceWaiters = [];
  const nextSlice = () => new Promise(resolve => { sliceWaiters.push(() => resolve(undefined)); });
  // pass 3 (GPU memory): the table builds none of the kit's engraved board pieces, so the kit's
  // engraver gets no entries (it then keeps a 4 px atlas, −21 MB); lane P's own engraver (fx/metals.js) carves the table's text
  const tex = createTextures(renderer, { seed: rng.initialSeed, scale: software ? S.softwareTextureScale : 1, nextSlice, engrave: [] });

  // ── Render on demand ──────────────────────────────────────────────────────────────────
  let lastActive = -Infinity, wakeReason = 'start', forcing = false;
  /** WP-04 item 1: the last frame an animation (a keepAwake fn) asked for; it counts as active, without the idle tail */
  let lastAnimating = -Infinity;
  /** each keepAwake fn's answer last frame (one trailing frame draws its end state) @type {WeakMap<Function, boolean>} */
  const awakeWas = new WeakMap();
  const activeAgo = () => clock.frameWall() - Math.max(lastActive, lastAnimating);
  /** Things that keep the stage drawing while they return true. @type {Set<() => boolean>} */
  const awake = new Set();
  /** where each keepAwake fn was registered (so `wakes` names the culprit). @type {WeakMap<Function, string>} */
  const awakeLabel = new WeakMap();
  /** wake reasons counted since the last stats().wakes read with reset (diagnostics). @type {Record<string, number>} */
  let wakes = {};
  /** @param {string} reason */
  // WP-06 item 2: a tail started only by a game event or a table setter (nobody touched anything) draws at half rate;
  // pointer, camera, zoom and named animations keep the full rate (their own frames are asked for each frame anyway)
  let lastHot = -Infinity, lastDrawAt = -Infinity;
  const soft = (/** @type {string} */ r) => r.startsWith('event ') || r.startsWith('table:') || r.startsWith('pot:'); // WP-07: the Pot's setters too
  const wake = reason => { const t = clock.frameWall() || performance.now(); lastActive = t; if (!soft(String(reason))) lastHot = t; wakeReason = reason; wakes[reason] = (wakes[reason] || 0) + 1; };
  /** draw the next frame without starting the idle tail (a short ease that reports itself every frame). @param {string} reason */
  let redrawReq = false, redrawWhy = '';
  const redraw = reason => { redrawReq = true; redrawWhy = reason; const k = 'redraw ' + reason; wakes[k] = (wakes[k] || 0) + 1; };
  /** WP-06 item 2 (diagnostics): what caused each drawn frame, since the last takeDrawnBy() @type {Record<string, number>} */
  let drawnBy = {};
  /** @param {Event} e */
  const wakeDom = e => wake(e.type);
  const wakeEvents = ['pointermove', 'pointerdown', 'pointerup', 'wheel', 'keydown', 'touchstart', 'touchmove', 'change', 'input', 'focusin'];
  for (const e of wakeEvents) addEventListener(e, wakeDom, { capture: true, passive: true });
  // presence and game events always wake it (global-rules.md: remote movement must never stutter)
  // WP-02 fix: presence repeats an idle seat's last cursor every 500 ms (the heartbeat); a cursor
  // that has not changed moves nothing on screen, so only a seat whose cursor changed wakes it
  /** @type {Map<number, string>} */
  const lastCursor = new Map();
  /** @param {any} d */
  const cursorsChanged = d => {
    let changed = false;
    for (const c of d?.cursors ?? []) {
      const k = JSON.stringify(c);
      if (lastCursor.get(c.seat) !== k) { lastCursor.set(c.seat, k); changed = true; }
    }
    return changed;
  };
  const offBus = on('*', (d, entry) => {
    if (S.idleIgnoreEvents.test(entry.type)) return;
    if (entry.type === 'net:cursor' && !cursorsChanged(d)) return;
    wake('event ' + entry.type);
  });

  // WP-02 wave 2b (perf at 8 seats): the layout is pure in (n, you) and read many times a frame
  // (coins, react, the hand, the spotlight, the inkwell): built once per seat change, shared (read only)
  /** @type {{key: string, L: ReturnType<typeof layoutFor> | null}} */
  const layoutCache = { key: '', L: null };
  const layoutNow = () => {
    const k = `${n}:${you}`;
    if (k !== layoutCache.key || !layoutCache.L) { layoutCache.L = layoutFor(n, you); layoutCache.key = k; }
    return layoutCache.L;
  };

  // ── The 3D lanes' context ─────────────────────────────────────────────────────────────
  /** @type {import('../pot/index.js').StageCtx} */
  const ctx = {
    scene, camera, renderer, onPhase, wake, redraw, markShadows,
    keepAwake(fn, label) {
      awake.add(fn);
      awakeLabel.set(fn, label || (new Error().stack?.split('\n')[2]?.trim().replace(/^at\s+/, '').replace(/\?[^:)]*/, '').replace(/^.*\//, '') ?? 'animating'));
      return () => { awake.delete(fn); };
    },
    layout: layoutNow,
    tex, lights, post, tier: () => tier, project,
  };

  // the table and the Pot (stand-ins until A4)
  const table = createTable(ctx, { n, you });
  const pot = createPot(ctx);

  // ── WP-02 lane P: scroll zoom and hyper zoom (items 53–59) ─────────────────────────────
  const hyperReveal = createHyperReveal({ scene, camera, renderer, layout: layoutNow, now: () => clock.now(), wake, cursors: () => /** @type {any} */ (vc).presence?.sample?.(performance.now()) ?? [] });
  const zoom = createZoom({ rig, camera, desk, wake, emit, layout: layoutNow, now: () => clock.now(), onHyper: on => hyperReveal.show(on) });

  // ── Your gauntlet and the spark (the kit's, as in the build) ─────────────────────────
  /** Reflections off by default (decisions.md "Look and speed"; the slider box's Reflections bar). */
  /** @type {ReturnType<typeof createGauntletReflections> | null} */
  let reflections = null;
  /** @type {{meshes: THREE.Object3D[], at: THREE.Object3D, steel: THREE.MeshPhysicalMaterial[]} | null} */
  let reflTarget = null;
  const dressed = {
    /** @param {THREE.Object3D[]} meshes @param {THREE.Object3D} at @param {THREE.MeshPhysicalMaterial[]} steel */
    useGauntlet(meshes, at, steel) { reflTarget = { meshes, at, steel: steel.length ? steel : reflTarget?.steel ?? [] }; for (const m of steel) reflections?.attach(m); },
    update() {
      if (!reflections || !reflTarget) return false;
      const p = new THREE.Vector3(); reflTarget.at.getWorldPosition(p);
      return reflections.update(p, reflTarget.meshes);
    },
  };
  const gauntlet = createGauntlet({ scene, post, tex, lights, dressed, tier, seat: you });
  /** The gauntlet's zone: your wedge minus the spark ring (signed cm, + inside). @param {number} x @param {number} y */
  const gauntletZone = (x, y) => Math.min(signedDistance(wedge(n, you, you), x, y), Math.hypot(x, y) - TABLE.sparkRingR) + cfg.zoneGrowCm;
  const restAt = anchors(n, you, you).handRest;
  const cursor = createController({ gauntlet, camera, input, lights, overlays, onPhase, project, desk, zone: gauntletZone, top: cfg.handTop, rest: restAt });

  // ── Quality tiers ─────────────────────────────────────────────────────────────────────
  let trim = 0;
  const trimNow = () => (trim > 0 ? R.quality.trims[trim - 1] : { cubeEveryNthScale: 1, pixelRatioScale: 1 });
  const scenePR = () => {
    const full = Math.min(devicePR(), tierSettings(tier).pixelRatioMax);
    return full <= 1 ? full : Math.max(1, full * trimNow().pixelRatioScale);
  };
  function resize() {
    width = Math.max(1, innerWidth); height = Math.max(1, innerHeight);
    const pr = scenePR();
    renderer.setPixelRatio(pr);
    renderer.setSize(width, height, false);
    post.setSize(width, height, pr);
    overlays.setSize(width, height, Math.min(pr, 1.5));
    rig.resize(width, height);
    input.setSize(width, height);
    markShadows('resize');
    wake('resize');
  }
  // WP-04 pass 2 (requests/wp04-g.md 1): the shadow map is not auto-updated; whatever moves and casts a
  // shadow asks for one refresh (drawn with the next frame it draws anyway; this does not wake the stage)
  /** @type {Record<string, number>} */ let shadowMarks = {};
  /** @param {string} [reason] */
  function markShadows(reason = 'shadows') {
    renderer.shadowMap.needsUpdate = true;
    shadowMarks[reason] = (shadowMarks[reason] ?? 0) + 1;
  }
  // WP-03 pass 3 (lane P, requests/wp03-g.md 1): the key's shadow camera fitted to this layout's star
  // (border + podium) from the cloth up to arm / chalice height, plus a pad; sane bias
  /** @type {any} */ let shadowFitNow = null;
  function fitKeyShadow() {
    const F = cfg.lights.shadowFit;
    if (!F) return;
    const Lx = layoutFor(n, you), grow = TABLE.borderCm + F.podiumCm;
    /** @type {THREE.Vector3[]} */ const pts = [];
    for (const p of Lx.star) {
      const r = Math.hypot(p.x, p.y) || 1, x = p.x + p.x / r * grow, y = p.y + p.y / r * grow;
      pts.push(new THREE.Vector3(x, y, -2), new THREE.Vector3(x, y, F.heightCm));
    }
    pts.push(new THREE.Vector3(0, 0, 60)); // the chalice's top and the spark above it
    shadowFitNow = fitShadow(lights.key, pts, { padCm: F.padCm, bias: F.bias, normalBias: F.normalBias });
    markShadows('fit');
  }
  /** @param {Tier} next */
  function applyTier(next) {
    tier = next;
    const t = tierSettings(tier), flat = tier === 'flat';
    configureShadow(lights.key, t.shadowMap);
    lights.key.shadow.radius = t.shadowSoft ? S.keyShadowRadius : 1;
    fitKeyShadow();
    post.setTier(t, flat);
    overlays.setGrain(!flat);
    reflections?.setTier(flat ? { cubePx: 0, cubeEveryNthFrame: 0 } : { ...t, cubeEveryNthFrame: t.cubeEveryNthFrame * trimNow().cubeEveryNthScale });
    gauntlet.setTier(tier);
    resize();
    emit('stage:tier', { tier, why: 'apply' });
  }
  /** The Reflections bar (off by default). @param {boolean} onOff */
  function setReflections(onOff) {
    if (onOff && !reflections && env.cube) {
      reflections = createGauntletReflections(renderer, scene, env.cube, tierSettings(tier));
      for (const m of reflTarget?.steel ?? [gauntlet.steel, gauntlet.rivet]) reflections.attach(/** @type {any} */ (m));
    } else if (!onOff && reflections) {
      reflections.dispose(); reflections = null;
      for (const m of [gauntlet.steel, gauntlet.rivet]) { /** @type {any} */ (m).envMap = null; m.needsUpdate = true; }
    }
    wake('reflections');
    return !!reflections;
  }

  // ── Frame loop ────────────────────────────────────────────────────────────────────────
  const qualityLog = /** @type {{t: number, tier: string, why: string}[]} */ ([]);
  const trimLog = /** @type {{t: number, trim: number, why: string}[]} */ ([]);
  const gpuTimer = createGpuTimer(gl);
  /** @type {number|null} */ let gpuMs = null;
  let forcedFrameMs = /** @type {number|null} */ (null);
  let lastWall = /** @type {number|null} */ (null);
  let frames = 0, drawn = 0, idleSkips = 0, hiddenSkips = 0, lastFrameMs = 0, avgFrameMs = 0;
  let benchArmed = false, sceneReady = false, contextLost = false, lostAt = 0, restores = 0, lastRestoreMs = 0;
  let governorSetting = false;
  const governor = createGovernor({
    benchmarkFrames: R.quality.benchmarkFrames, warmupFrames: S.benchmarkWarmupFrames, highMs: S.benchmarkHighMs, mediumMs: S.benchmarkMediumMs,
    dropFrameMs: R.quality.dropFrameMs, dropAfterMs: R.quality.dropAfterMs, dropLateShare: R.quality.dropLateShare,
    budgetMs: R.quality.budgetMs, trimSteps: R.quality.trims.length, trimWindowMs: R.quality.trimWindowMs,
    strainShare: R.quality.strainShare, cpuStrain: R.quality.cpuStrain, gpuStrain: R.quality.gpuStrain, lateShare: R.quality.lateShare,
    climbWindowMs: R.quality.climbBack ? R.quality.climbWindowMs : 0, climbCpu: R.quality.climbCpu, climbGpu: R.quality.climbGpu, climbBackoffMs: R.quality.climbBackoffMs,
    onTrim(next, why) { trim = next; trimLog.push({ t: clock.now(), trim: next, why }); if (trimLog.length > 100) trimLog.shift(); if (why !== 'reset') resize(); },
    onTier(next, why) {
      qualityLog.push({ t: clock.now(), tier: next, why }); if (qualityLog.length > 100) qualityLog.shift();
      governorSetting = true; try { setQuality(/** @type {Tier} */ (next)); } finally { governorSetting = false; }
    },
  });
  onQualityChange(next => {
    if (!governorSetting) { governor.setTier(next); qualityLog.push({ t: clock.now(), tier: next, why: 'override' }); }
    applyTier(/** @type {Tier} */ (next));
  });

  // input → camera → scene → overlays (kit/scene/frame.js phases)
  let lastCamera = -1, next3D = 0, drew3D = false;
  const handPos = new THREE.Vector3(), lastHand = new THREE.Vector3(1e9, 0, 0);
  // WP-04 item 8: a sphere round the hand bone, not Box3.setFromObject (on the skinned arm that ran a
  // bone transform per vertex: 20–50 ms in one frame when its cached box was dropped)
  const frustum = new THREE.Frustum(), projM = new THREE.Matrix4(), gSphere = new THREE.Sphere(new THREE.Vector3(), r2pCfg.idle.handSphereCm);
  const lastHandPx = new THREE.Vector2(1e9, 0), handPxNow = new THREE.Vector2(), handNdc = new THREE.Vector3();
  /** @param {THREE.Vector3} p @param {THREE.Vector2} out */
  const handPx = (p, out) => { handNdc.copy(p).project(camera); return out.set((handNdc.x + 1) / 2 * width, (1 - handNdc.y) / 2 * height); };
  /** px the hand has moved on screen since the last drawn frame */
  const handPxMoved = () => handPx(handPos, handPxNow).distanceTo(lastHandPx);
  onPhase('input', () => { input.update(rig.version); });
  onPhase('physics', dt => { if (rig.update(clock.now())) wake('camera'); if (zoom.update(dt)) wake('zoom'); if (hyperReveal.update(dt)) wake('hyper'); });
  onPhase('scene', () => {
    if (contextLost) { drew3D = false; return; }
    if (!sceneReady) { drew3D = true; renderer.setRenderTarget(null); renderer.clear(); return; }
    const now = clock.frameWall();
    scene.updateMatrixWorld();
    // the gauntlet's own motion (idle bob, finger curl) keeps the stage awake only while on screen
    gauntlet.model.bones.hand.getWorldPosition(handPos);
    // (as in the build, WP-17 item 10a: its idle bob and finger curl are animation too)
    // WP-04 (idle ≈ 5 redraws/s): only motion that shows on screen wakes it: the breathing bob moves the
    // hand well under a pixel between two idle ticks, so the 5/s idle tick draws it (it stays smooth)
    if (gauntlet.root.visible && handPos.distanceToSquared(lastHand) > 1e-6 && handPxMoved() > r2pCfg.idle.handWakePx) {
      projM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projM);
      if (frustum.intersectsSphere(gSphere.set(handPos, r2pCfg.idle.handSphereCm))) { wake('gauntlet'); markShadows('gauntlet'); }
    }
    // WP-04 item 1 (idle ≈ 5 redraws/s): an animation asks for each of its frames itself, so it draws
    // only those (plus one trailing frame with its end state), not the 600 ms tail a pointer move starts
    for (const f of awake) {
      const busy = !!f();
      if (busy) {
        const k = 'animating ' + (awakeLabel.get(f) || '');
        wakes[k] = (wakes[k] || 0) + 1; wakeReason = k; lastAnimating = now; redrawReq = true; redrawWhy = k;
      } else if (awakeWas.get(f)) redrawReq = true;
      awakeWas.set(f, busy);
    }
    if (rig.version !== lastCamera) wake('camera');
    const idle = now - lastActive >= cfg.idleAfterMs;
    const softTail = !idle && now - lastHot >= cfg.idleAfterMs && now - lastDrawAt < (r2pCfg.idle.softTailMs ?? 33);
    drew3D = forcing || (!idle && !softTail) || redrawReq || now >= next3D;
    if (!drew3D) { idleSkips++; return; }
    { const why = forcing ? 'forced' : !idle ? 'active ' + wakeReason : redrawReq ? 'redraw ' + redrawWhy : 'tick'; drawnBy[why] = (drawnBy[why] || 0) + 1; }
    redrawReq = false; lastDrawAt = now;
    next3D = now + cfg.idleRedrawMs; lastCamera = rig.version;
    lastHand.copy(handPos); lastHandPx.copy(handPx(handPos, lastHandPx));
    if (forcing) markShadows('forced');
    dressed.update();
    post.render();
    drawn++;
  });
  let overlayDt = 0;
  onPhase('overlays', dt => {
    overlayDt += dt;
    if (!drew3D && !overlays.animating()) return;
    overlays.updateGrain(overlayDt); overlays.render(); overlayDt = 0;
  });

  const perFrame = { calls: 0, triangles: 0 };
  /** @param {number} dt @param {number} t */
  function frame(dt, t) {
    if (document.hidden) { hiddenSkips++; lastWall = null; return; }
    const wall = clock.frameWall();
    if (lastWall !== null && !contextLost) {
      const measured = forcedFrameMs ?? (wall - lastWall);
      lastFrameMs = measured;
      avgFrameMs = avgFrameMs ? avgFrameMs * 0.95 + measured * 0.05 : measured;
      if (benchArmed || forcedFrameMs !== null) {
        governor.sample(measured, forcedFrameMs !== null ? { cpu: 0, gpu: null, active: true } : { cpu: clock.work().last, gpu: gpuMs, active: activeAgo() < cfg.idleAfterMs });
      }
    }
    lastWall = wall;
    frames++;
    renderer.info.reset();
    if (!contextLost) gpuTimer.begin();
    runFrame(dt, t);
    if (!contextLost) {
      gpuTimer.end();
      if (gpuTimer.supported) gpuMs = gpuTimer.poll() ?? gpuMs;
    }
    perFrame.calls = renderer.info.render.calls; perFrame.triangles = renderer.info.render.triangles;
    sliceWaiters.shift()?.();
  }
  function forceRender() { forcing = true; try { runFrame(0, clock.now()); } finally { forcing = false; } }

  const onVisibility = () => { lastWall = null; governor.resetWindow(); input.resetVelocity(); };
  document.addEventListener('visibilitychange', onVisibility);
  addEventListener('resize', resize);
  /** @param {WheelEvent} e  a pinch must not zoom the page (the table's own zoom is client/scene/zoom.js, WP-02 items 53–59) */
  const onWheel = e => { if (e.ctrlKey) e.preventDefault(); };
  addEventListener('wheel', onWheel, { passive: false });
  // your card raises / drops: the camera eases 8% toward your installation
  const offCard = [
    on('card:up', () => { rig.setCard(true, clock.now()); emit('camera:card', { up: true }); }),
    on('card:down', () => { rig.setCard(false, clock.now()); emit('camera:card', { up: false }); }),
  ];

  applyTier(tier);
  if (tier !== 'high') governor.setTier(tier);
  else if (software) {
    governor.setTier('low');
    qualityLog.push({ t: clock.now(), tier: 'low', why: 'software renderer' });
    governorSetting = true; try { setQuality('low'); } finally { governorSetting = false; }
  }
  const stopFrames = clock.onFrame(frame);

  // ── Start: textures, shader warm-up, first lit frame ──────────────────────────────────
  /** @type {(v?: any) => void} */ let resolveReady = () => {};
  const ready = new Promise(r => { resolveReady = r; });
  function warmPrograms() {
    if (!renderer.extensions.has('KHR_parallel_shader_compile')) return Promise.resolve();
    const prev = renderer.getRenderTarget();
    const rt = new THREE.WebGLRenderTarget(1, 1);
    renderer.setRenderTarget(rt);
    // WP-04 item 8: three compiles only VISIBLE objects; what first shows in the middle of play (the pot's
    // brass signs in the draw show: one link, 20–40 ms in a frame) is shown just for the compile's
    // synchronous walk (compileAsync collects its programs before it returns), then hidden again
    /** @type {THREE.Object3D[]} */ const hidden = [];
    scene.traverse(o => { if (!o.visible && !o.userData.noWarm) { hidden.push(o); o.visible = true; } });
    const swapped = standInGeometry(scene);
    try { return Promise.all([renderer.compileAsync(scene, camera), post.withDark(() => renderer.compileAsync(scene, camera))]).then(() => { touchPrograms(); }); }
    finally { for (const o of hidden) o.visible = false; swapped(); renderer.setRenderTarget(prev); rt.dispose(); }
  }
  // WP-06 item 3 (check 3: JS worst 24 ms at 8 seats): materials made after the start-up warm-up (lane C's turn ring,
  // the showdown's flash, anything built on first use) compiled in the middle of play, 18–65 ms in one frame. Once a
  // second, in the clock's idle slice (only while the frame's own JavaScript is under budget), any mesh whose material
  // has no program yet is compiled in the background (KHR_parallel_shader_compile), at most a few a slice, against a
  // render target as the main pass draws into one (the program's key depends on it).
  const lateWarm = { runs: 0, objects: 0, lastMs: 0 };
  // a program's key includes whether the geometry has positions (three's hasPositionAttribute): a mesh parked with an
  // empty BufferGeometry until first shown (lane C's turn ring) was warmed as the wrong variant and linked at the
  // first turn (65–86 ms). For the warm-up it borrows a one-triangle stand-in.
  const standIn = new THREE.BufferGeometry();
  standIn.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3));
  /** @param {THREE.Object3D} root @returns {() => void} undo */
  /** WP-06 item 3: three checks each program on its first use (getProgramInfoLog), and ANGLE/Metal finishes the link
   * only then: 20–48 ms in the frame that first draws it. Ask every new program now, off the play path. */
  /** @type {WeakSet<object>} */ const touched = new WeakSet();
  function touchPrograms() {
    for (const pr of /** @type {any[]} */ (renderer.info.programs ?? [])) {
      if (touched.has(pr)) continue;
      touched.add(pr);
      try { pr.getUniforms(); } catch { /* a disposed program */ }
    }
  }
  function standInGeometry(root) {
    /** @type {[any, any][]} */ const was = [];
    root.traverse(o => { const m = /** @type {any} */ (o); if ((m.isMesh || m.isLine || m.isPoints) && m.geometry && !m.geometry.attributes?.position) { was.push([m, m.geometry]); m.geometry = standIn; } });
    return () => { for (const [m, g] of was) m.geometry = g; };
  }
  /** @type {WeakSet<THREE.Material>} */ const warmTried = new WeakSet();
  function warmLate() {
    if (!sceneReady || contextLost || !renderer.extensions.has('KHR_parallel_shader_compile')) return;
    /** @type {THREE.Object3D[]} */ const todo = [];
    scene.traverse(o => {
      if (todo.length >= 4 || o.userData.noWarm || !(/** @type {any} */ (o).isMesh || /** @type {any} */ (o).isPoints || /** @type {any} */ (o).isLine)) return;
      const ms = /** @type {any} */ (o).material; if (!ms) return;
      for (const m of Array.isArray(ms) ? ms : [ms]) {
        if (!m || warmTried.has(m)) continue;
        if (renderer.properties.get(m).currentProgram === undefined || !(/** @type {any} */ (o).geometry?.attributes?.position)) { todo.push(o); break; }
        warmTried.add(m); // it has its program: never look at it again
      }
    });
    if (!todo.length) return;
    const t0 = performance.now(), prev = renderer.getRenderTarget();
    const rt = new THREE.WebGLRenderTarget(1, 1);
    renderer.setRenderTarget(rt);
    try {
      for (const o of todo) {
        const ms = /** @type {any} */ (o).material;
        for (const m of Array.isArray(ms) ? ms : [ms]) if (m) warmTried.add(m);
        // compile this object only (its subtree), with the whole scene's lights
        const kids = o.children; o.children = [];
        const undo = standInGeometry(o);
        try { renderer.compileAsync(o, camera, scene).then(() => clock.idle(touchPrograms)); } finally { undo(); o.children = kids; }
        lateWarm.objects++;
      }
    } catch (e) { console.warn('late shader warm-up failed', e); }
    finally { renderer.setRenderTarget(prev); rt.dispose(); }
    lateWarm.runs++; lateWarm.lastMs = +(performance.now() - t0).toFixed(1);
  }
  let warmTimer = 0;
  const warmLoop = () => { warmTimer = /** @type {any} */ (setTimeout(() => { clock.idle(() => { warmLate(); warmLoop(); }); }, 1000)); };
  warmLoop();
  const texturesReady = tex.run({ blocking: false }).catch(e => { console.warn('texture generation failed; the table keeps its plain colours', e); });
  texturesReady.then(() => warmPrograms().catch(e => console.warn('compileAsync failed; shaders compile on first use', e))).finally(() => {
    resize();
    sceneReady = true; benchArmed = true; lastWall = null;
    desk.classList.remove('vc-booting');
    markUsable();
    forceRender();
    const ms = +(performance.now() - t0).toFixed(1);
    emit('stage:ready', { tier, ms });
    resolveReady({ ms });
  });

  // ── WebGL context loss (global-rules.md Robustness: the table must never stay black) ──
  /** @param {Event} e */
  const onLost = e => {
    e.preventDefault(); // allow a restore
    contextLost = true; lostAt = performance.now();
    emit('stage:context-lost', {});
  };
  const onRestored = () => {
    const r0 = performance.now();
    try {
      // the environment and its cubes were render targets: rebuilt
      env = buildEnvironment(renderer);
      scene.environment = env.texture;
      // painter targets get GL textures in the new context and their material views follow them
      tex.painter?.relink?.(); relinkViews(); gpuTimer.reset();
      if (reflections) { reflections.dispose(); reflections = null; setReflections(true); }
      // every image texture and every program is uploaded again
      scene.traverse(obj => {
        const mats = /** @type {any} */ (obj).material;
        for (const m of Array.isArray(mats) ? mats : mats ? [mats] : []) {
          for (const v of Object.values(m)) if (v && /** @type {any} */ (v).isTexture && !(/** @type {any} */ (v).isRenderTargetTexture) && /** @type {any} */ (v).image) /** @type {any} */ (v).needsUpdate = true;
          m.needsUpdate = true;
        }
      });
      markShadows('restore');
      materials.restore(); table.restore(); pot.restore();
    } catch (err) { console.error('context restore: rebuild failed', err); }
    // the procedural textures were render targets: painted again (blocking: one go, now)
    tex.rerun({ blocking: true }).catch(err => console.warn('texture rebuild after restore failed', err)).finally(() => {
      contextLost = false; restores++;
      lastWall = null; governor.resetWindow();
      forceRender();
      lastRestoreMs = +(performance.now() - lostAt).toFixed(1);
      emit('stage:context-restored', { ms: lastRestoreMs, rebuildMs: +(performance.now() - r0).toFixed(1) });
    });
  };
  els.scene.addEventListener('webglcontextlost', onLost, false);
  els.scene.addEventListener('webglcontextrestored', onRestored, false);

  // ── Debug and test API (`__vc.stage`) ─────────────────────────────────────────────────
  /** @type {Set<() => number>} */ const laneMemory = new Set();

  /**
   * WP-03 (lane P): the kit's estimate, made true for the table. The table has one renderer and no
   * veil (the kit desk had a second renderer for its paper veil): no veil buffers and one set of shadow
   * maps, counted from the lights that really hold one (a light's map exists once its shadow first
   * renders: the door light's only after an entry beat). The chalice's maps (a GLTF, outside the kit's
   * painter) are counted too.
   */
  function tableGpuMemory() {
    const t = tierSettings(tier);
    const est = estimateGpuMemory({ laneBytes: [...laneMemory].reduce((a, f) => { try { return a + (f() || 0); } catch { return a; } }, 0), texturesBytes: tex.memory().bytes, tier: { ...t, veilResolution: 0 }, width, height, scenePixelRatio: renderer.getPixelRatio(), veilPaper: null, envCubePx: S.envCubePx, scene });
    let shadowBytes = 0;
    scene.traverse(o => { const l = /** @type {any} */ (o); if (l.isLight && l.castShadow && l.shadow?.map) shadowBytes += l.shadow.mapSize.x * l.shadow.mapSize.y * 8; });
    const MB = 1048576;
    est.parts.shadows = +(shadowBytes / MB).toFixed(2);
    delete est.parts.veil;
    est.mb = +Object.values(est.parts).reduce((a, b) => a + b, 0).toFixed(1);
    return est;
  }
  const api = {
    phases: PHASES,
    ready: () => ready,
    els,
    ctx,
    table, pot, gauntlet, cursor,
    /** WP-02 lane P: the scroll zoom and what hyper zoom reveals */
    zoom, hyperReveal,
    phaseMs: (/** @type {boolean} */ onOff) => { if (onOff !== undefined) profilePhases(onOff); return Object.fromEntries(Object.entries(phaseMs).map(([k, v]) => [k, +v.toFixed(1)])); },
    project,
    camera: {
      read: () => rig.read(),
      /** @param {boolean} up */
      card(up) { emit(up ? 'card:up' : 'card:down', {}); return rig.read(); },
      /** @param {{position: number[], target: number[]} | null} p */
      override(p) { rig.override(p); forceRender(); return rig.read(); },
    },
    layout: layoutNow,
    /** WP-03 pass 3: the key shadow camera's fitted extents (tests) */
    shadowFit: () => shadowFitNow,
    /** A new seat count or seat (the store calls this when the snapshot says so). @param {number} nextN @param {number} nextYou */
    setSeats(nextN, nextYou) {
      if (nextN === n && nextYou === you) return;
      n = nextN; you = nextYou;
      // your own hand takes your new seat number, so a remote seat's colours never land on it (requests/b4.md 3)
      gauntlet.seat = you;
      rig.setSeats(n, you); table.setSeats(n, you); pot.setSeats(n, you);
      fitKeyShadow();
      wake('seats');
    },
    setReflections,
    /** Every frame reports exactly `ms` to the governor (null = real timing). @param {number|null} ms */
    forceFrameMs(ms) { forcedFrameMs = ms === null || ms === undefined ? null : +ms; },
    /** @param {boolean} onOff */
    holdGovernor(onOff) { governor.hold(onOff); },
    /** wake reasons counted since the last call (diagnostics: which lane keeps an idle table awake) */
    takeWakes() { const w = wakes; wakes = {}; return w; },
    /** WP-06 item 2: what caused each drawn frame since the last call (tick, redraw <why>, active <wake>, forced) */
    takeDrawnBy() { const d = drawnBy; drawnBy = {}; return d; },
    /** WP-06 item 3: the background compile of materials made after the start (runs, objects, last slice ms) */
    lateWarm: () => ({ ...lateWarm }),
    /** WP-04 pass 2: ask for one shadow-map refresh (a moving shadow caster); see ctx.markShadows */
    markShadows,
    /** shadow refreshes asked for since the last call, by reason (diagnostics) */
    takeShadowMarks() { const m = shadowMarks; shadowMarks = {}; return m; },
    stats: () => ({
      frames, drawn, idleSkips, hiddenSkips, lastFrameMs, avgFrameMs, tier, wakeReason, idle: activeAgo() >= cfg.idleAfterMs,
      sceneReady, contextLost, restores, lastRestoreMs, software, glRenderer: glName.slice(0, 80),
      governor: { phase: governor.phase, benchmarkMs: governor.benchmarkMs, drops: governor.drops, trim: governor.trim, held: governor.held, gpuMs },
      post: post.state, pixelRatio: renderer.getPixelRatio(), shadowMap: lights.key.shadow.mapSize.x, environment: env.kind,
      perFrame: { ...perFrame }, reflections: !!reflections,
      renderer: { geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures },
      gauntlet: { lod: gauntlet.model.lod, mode: cursor.mode },
    }),
    qualityLog, trimLog,
    /** lanes add their own GPU bytes here: `memoryParts.add(() => bytes)` → `gpuMemory().parts.lanes` */
    memoryParts: { add(/** @type {() => number} */ fn) { laneMemory.add(fn); return () => laneMemory.delete(fn); } },
    gpuMemory: () => tableGpuMemory(),
    textures: { ready: () => texturesReady, get timing() { return tex.timing; }, memory: () => tex.memory() },
    /** Draw one frame now (outside the loop), e.g. before a screenshot. */
    renderNow: () => forceRender(),
    /**
     * Read pixels of the frame just drawn (forces a frame first; the read happens in the same task,
     * so it works without preserveDrawingBuffer). Points in client px; returns [r, g, b] 0–255 each.
     * @param {{x: number, y: number}[]} [pts]
     */
    sample(pts) {
      forceRender();
      const pr = renderer.getPixelRatio();
      const list = pts ?? [{ x: width / 2, y: height * 0.75 }, { x: width / 2, y: height / 2 }, { x: width * 0.25, y: height * 0.6 }, { x: width * 0.75, y: height * 0.6 }];
      const px = new Uint8Array(4);
      return list.map(p => {
        gl.readPixels(Math.round(p.x * pr), Math.round((height - p.y) * pr), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return [px[0], px[1], px[2]];
      });
    },
    /**
     * Tests: lose the WebGL context and restore it `ms` later (WEBGL_lose_context).
     * @param {number} [ms] @returns {Promise<{lostMs: number, restoredMs: number}>}
     */
    loseContext(ms = 300) {
      const ext = gl.getExtension('WEBGL_lose_context');
      if (!ext) return Promise.reject(new Error('WEBGL_lose_context missing'));
      return new Promise((resolve, reject) => {
        const offR = on('stage:context-restored', d => { offR(); resolve({ lostMs: ms, restoredMs: d.ms }); });
        ext.loseContext();
        clock.after(ms, () => { try { ext.restoreContext(); } catch (e) { reject(e); } });
      });
    },
    dispose() {
      stopFrames(); input.dispose(); zoom.dispose(); hyperReveal.dispose(); env.dispose(); tex.dispose(); renderer.dispose(); offBus(); for (const f of offCard) f();
      clearTimeout(warmTimer);
      for (const e of wakeEvents) removeEventListener(e, wakeDom, { capture: true });
      removeEventListener('wheel', onWheel); removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
      desk.remove();
    },
    three: { THREE, scene, camera, renderer, rig, lights, post, overlays, input, governor, tex, gauntlet, cursor, table, pot },
    camerasAt: CAMERA,
  };
  /** @type {any} */ (vc).stage = api;
  return api;
}
