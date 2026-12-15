// @ts-check
/**
 * The mats and backgrounds review page (lane A5; a5-materials.md item 7). Every mat and background
 * side by side at real scale, lit like the table, with a moving test light; each mat tile shows
 * seat 0's installation of a 4-seat table (deboss panel, fold ring, wash).
 *
 *   /materials/review.html            the page (a stand-in entry until main.js's ?materials can
 *                                     load it: requests/a5.md)
 *   ?view=top                         straight down, orthographic, 1 cm = 1 px-ish: for seam checks
 *   ?light=fixed                      the test light holds still (default: it circles)
 *   ?noassets                         as if Assetz were missing (procedural fallbacks)
 *   ?hue=N                            the velvet's hue
 *
 * Test hooks on `__vc.a5review`: ready, tiles (name → screen rect), setLight(angle), render(),
 * pixels(rect) (RGBA of a screen rect, drawn this task), memory(), deboss/wash pass-throughs.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import '../kit/fonts.css';
import { vc } from '../kit/debug.js';
import { clock } from '../kit/util/clock.js';
import { rng } from '../kit/util/rng.js';
import { createTextures } from '../kit/textures/index.js';
import { layoutFor } from '../../shared/layout.js';
import { MATS, BACKGROUNDS, VELVET_HUE_DEFAULT } from '../../shared/config.js';
import materials, { mat, background, attach, memory, debug } from './index.js';
import { createDebossMaps } from '../deboss/index.js';
import { createDeskPlank } from '../kit/materials/desk.js';
import { washMasks } from '../kit/ink/masks.js';
import { textureBytes } from './maps.js';

const q = new URLSearchParams(location.search);
const TOP = q.get('view') === 'top';
const MOVE = q.get('light') !== 'fixed';
const HUE = Number(q.get('hue') ?? VELVET_HUE_DEFAULT);

/** One tile's region in table cm (seat 0's installation of a 4-seat table, at the bottom). */
const REGION = { cx: 0, cy: -38, w: 60, h: 60 };
const GAP = 4;

export async function start() {
  document.body.style.margin = '0';
  document.body.style.background = '#0d0b09';
  const canvas = document.createElement('canvas');
  canvas.id = 'a5Review';
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;display:block';
  document.body.append(canvas);
  const labels = document.createElement('div');
  labels.style.cssText = 'position:fixed;inset:0;pointer-events:none;font:14px Georgia,serif;color:#e8dcc0;text-shadow:0 1px 2px #000';
  document.body.append(labels);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.setPixelRatio(1);
  const W = innerWidth, H = innerHeight;
  renderer.setSize(W, H, false);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0d0b09');
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.35;
  const hemi = new THREE.HemisphereLight('#fff4e0', '#201810', 0.35);
  const key = new THREE.DirectionalLight('#ffe2b8', 1.6);
  key.position.set(-60, -80, 140);
  const test = new THREE.PointLight('#fff1d6', 9000, 0, 2);
  test.name = 'testLight';
  scene.add(hemi, key, test);

  // layout: 3 columns × 2 rows of 60 cm tiles
  const names = [...MATS.map(m => `mat:${m}`), ...BACKGROUNDS.map(b => `bg:${b}`)];
  const cols = 3, rows = 2;
  const totalW = cols * REGION.w + (cols - 1) * GAP, totalH = rows * REGION.h + (rows - 1) * GAP;
  const aspect = W / H;
  const camera = TOP
    ? new THREE.OrthographicCamera(-totalW / 2 * 1.02, totalW / 2 * 1.02, totalH / 2 * 1.02, -totalH / 2 * 1.02, 1, 1000)
    : new THREE.PerspectiveCamera(30, aspect, 1, 2000);
  if (TOP) {
    const o = /** @type {THREE.OrthographicCamera} */ (camera);
    const half = Math.max(totalW / 2, totalH / 2 * aspect) * 1.02;
    o.left = -half; o.right = half; o.top = half / aspect; o.bottom = -half / aspect; o.updateProjectionMatrix();
    camera.position.set(0, 0, 400);
  } else {
    camera.position.set(0, -215, 205);
  }
  camera.up.set(0, 0, 1);
  camera.lookAt(0, -4, 0);
  camera.updateMatrixWorld();

  // the kit textures (paper, walnut) as on the table
  const tex = createTextures(renderer, { seed: rng.initialSeed });
  /** @type {Set<() => void>} */
  const phase = new Set();
  /** @type {Set<() => boolean>} */
  const awake = new Set();
  const stage = {
    ctx: {
      renderer, camera, tex, wake: () => {},
      keepAwake: (/** @type {() => boolean} */ fn) => { awake.add(fn); return () => awake.delete(fn); },
      onPhase: (/** @type {string} */ _p, /** @type {() => void} */ fn) => { phase.add(fn); return () => phase.delete(fn); },
    },
    layout: () => layoutFor(4, 0),
  };

  /** @type {Record<string, THREE.Mesh>} */
  const tiles = {};
  names.forEach((name, k) => {
    const c = k % cols, r = Math.floor(k / cols);
    const ox = -totalW / 2 + REGION.w / 2 + c * (REGION.w + GAP), oy = totalH / 2 - REGION.h / 2 - r * (REGION.h + GAP);
    const g = new THREE.PlaneGeometry(REGION.w, REGION.h, 1, 1);
    g.translate(REGION.cx, REGION.cy, 0);
    const isBg = name.startsWith('bg:');
    // uv as the table's: mats over the star's 140 cm square, backgrounds over the 420 × 320 plane
    const pos = g.getAttribute('position'), uv = g.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) {
      if (isBg) uv.setXY(i, pos.getX(i) / 420 + 0.5, pos.getY(i) / 320 + 0.5);
      else uv.setXY(i, pos.getX(i) / 140 + 0.5, pos.getY(i) / 140 + 0.5);
    }
    const m = isBg ? background(/** @type {any} */ (name.slice(3))) : mat(/** @type {any} */ (name.slice(4)), { hue: HUE });
    const mesh = new THREE.Mesh(g, m);
    mesh.name = name;
    mesh.position.set(ox - REGION.cx, oy - REGION.cy, 0);
    scene.add(mesh);
    tiles[name] = mesh;
    const el = document.createElement('div');
    el.textContent = name.replace('mat:', '').replace('bg:', 'background: ');
    el.dataset.tile = name;
    el.style.cssText = 'position:absolute';
    labels.append(el);
  });

  attach(stage, {
    createDebossMaps, createDeskPlank,
    washMask: () => new Promise(resolve => {
      try { const urls = washMasks(rng); new THREE.TextureLoader().load(urls.in, t => { t.colorSpace = THREE.NoColorSpace; t.wrapT = THREE.RepeatWrapping; resolve(t); }, undefined, () => resolve(null)); } catch { resolve(null); }
    }),
  });
  await tex.run({ blocking: false }).catch(e => console.warn('kit textures failed', e));

  let lightAngle = 0;
  const placeLight = () => { test.position.set(Math.cos(lightAngle) * 90, Math.sin(lightAngle) * 60, 45); };
  placeLight();

  /** Screen rect of a tile (client px). @param {string} name */
  const rectOf = name => {
    const mesh = tiles[name];
    const b = new THREE.Box3().setFromObject(mesh);
    const pts = [[b.min.x, b.min.y], [b.max.x, b.min.y], [b.min.x, b.max.y], [b.max.x, b.max.y]].map(([x, y]) => new THREE.Vector3(x, y, 0).project(camera));
    const xs = pts.map(p => (p.x + 1) / 2 * W), ys = pts.map(p => (1 - p.y) / 2 * H);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  };
  const placeLabels = () => {
    for (const el of /** @type {NodeListOf<HTMLElement>} */ (labels.querySelectorAll('[data-tile]'))) {
      const r = rectOf(/** @type {string} */ (el.dataset.tile));
      el.style.left = `${r.x + 6}px`; el.style.top = `${Math.max(0, r.y - 20)}px`;
    }
  };
  placeLabels();

  const render = () => { for (const fn of phase) fn(); renderer.render(scene, camera); };
  let frozen = false;
  clock.onFrame(dt => {
    if (MOVE && !frozen) { lightAngle += dt * 0.0006; placeLight(); }
    render();
  });

  const gl = renderer.getContext();
  const api = {
    ready: true,
    tiles: Object.fromEntries(names.map(n => [n, rectOf(n)])),
    /** @param {number} a radians; also stops the light circling */
    setLight(a) { frozen = true; lightAngle = a; placeLight(); render(); },
    render,
    /** Put the test light at a point (world cm) and hold it there. @param {number} x @param {number} y @param {number} z */
    setLightAt(x, y, z) { frozen = true; test.position.set(x, y, z); render(); },
    /** A tile's centre in world cm. @param {string} name */
    centre(name) { const b = new THREE.Box3().setFromObject(tiles[name]); const c = b.getCenter(new THREE.Vector3()); return { x: c.x, y: c.y }; },
    /** Screen px of a table point (cm) on a tile. @param {string} name @param {number} x @param {number} y */
    project(name, x, y) {
      const v = new THREE.Vector3(x, y, 0).add(tiles[name].position).project(camera);
      return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H };
    },
    /** RGBA bytes of a screen rect, read in the same task as a fresh frame. @param {{x: number, y: number, w: number, h: number}} r */
    pixels(r) {
      render();
      const x = Math.round(r.x), y = Math.round(H - r.y - r.h), w = Math.round(r.w), h = Math.round(r.h);
      const out = new Uint8Array(w * h * 4);
      gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, out);
      return { w, h, data: Array.from(out) };
    },
    /** Bytes of every mat's and background's textures (as uploaded), for the memory budget. */
    memoryAll() {
      const out = /** @type {Record<string, number>} */ ({});
      for (const n of names) {
        const m = /** @type {any} */ (tiles[n].material);
        out[n] = textureBytes(m.map) + textureBytes(m.normalMap) + textureBytes(m.roughnessMap);
      }
      return out;
    },
    memory,
    materials,
    debug,
    texturesTiming: () => tex.timing,
    info: () => ({ textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries, calls: renderer.info.render.calls }),
  };
  /** @type {any} */ (vc).a5review = api;
  return api;
}

start().catch(e => { console.error('materials review failed', e); /** @type {any} */ (vc).a5review = { ready: false, error: String(e) }; });
