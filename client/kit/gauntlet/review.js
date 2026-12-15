// @ts-check
/**
 * ?gauntlet — the gauntlet review page (WP-08).
 *
 * The real gauntlet on a sheet of paper on the desk, under the scene's own lights, studio
 * environment and hand reflections, slowly turning. Buttons pick the distance (close: the hand
 * fills the window, for the "no facets at 2×" check; medium; desk: the desk camera's distance),
 * every pose, LOD0 / LOD1 and a wireframe overlay. `?gauntlet=pinch` opens on one pose.
 *
 * Test hooks on `__vc.gauntletReview`: ready, setView(i), setPose(name), setWire(on), setLOD(l),
 * turning(on), triangles(), penetrations().
 *
 * WP-02 lane G (items 45–47, 87): `?gauntlet=release` is the release review: the camera close on
 * the index fingertip, the eight release animations one after another (every 2.2 s), each with its
 * spark leaving on its own matched spin; a button per animation; `__vc.gauntletReview.release(k)`.
 */
import * as THREE from 'three';
import '../fonts.css';
import { vc } from '../debug.js';
import { rng } from '../util/rng.js';
import { clock } from '../util/clock.js';
import render from '../config/render.js';
import { gauntlet as GR } from '../config/render.js';
import { addLights, buildEnvironment } from '../scene/lights.js';
import { createTextures } from '../textures/index.js';
import { createGauntletSteel, createGauntletReflections, createLeather, createRivets, createLitPaper, createDeskPlank } from '../materials/index.js';
import { buildGauntlet } from './model.js';
import { placeArm } from './rig.js';
import { POSES, POSE_NAMES } from './poses.js';
import { findPenetrations } from './collide.js';
import { createRelease, spinPath, RELEASE_NAMES } from './release.js';
import G2 from '../../config/r2g.js';

const R = render;
const S = R.stage;
/** Camera distances (cm from the hand): close, medium, the desk camera's. */
const VIEWS = [{ name: 'Close', dist: 48 }, { name: 'Medium', dist: 70 }, { name: 'Desk', dist: 150 }];

async function start() {
  document.body.classList.add('vc-gauntlet-review');
  const params = new URLSearchParams(location.search);
  const root = document.createElement('div');
  root.id = 'gauntletReview';
  root.innerHTML = '<canvas id="gauntletCanvas" aria-label="Gauntlet"></canvas><h1 class="vc-gr-title">Gauntlet</h1><div class="vc-gr-bar"></div>';
  document.body.append(root);
  const style = document.createElement('style');
  style.textContent = `
    body.vc-gauntlet-review { overflow: hidden; }
    body.vc-gauntlet-review > :not(#gauntletReview):not(script):not(dialog):not(#toast) { display: none !important; }
    #gauntletReview { position: fixed; inset: 0; background: #120c08; z-index: 50; }
    #gauntletCanvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
    .vc-gr-title { position: absolute; left: 16px; top: 10px; margin: 0; font: 400 22px/1.2 "IM Fell English SC", serif; color: #f3e3c3; text-shadow: 0 1px 3px #000; }
    .vc-gr-bar { position: absolute; left: 16px; right: 16px; bottom: 12px; display: flex; flex-wrap: wrap; gap: 6px; }
    .vc-gr-bar button { font: 400 14px/1 "IM Fell English", serif; padding: 6px 10px; border-radius: 4px; border: 1px solid #6b5137; background: #2a1d13; color: #f3e3c3; cursor: pointer; }
    .vc-gr-bar button[aria-pressed="true"] { background: #f3e3c3; color: #2a1d13; }
    .vc-gr-bar .vc-gr-gap { flex: 0 0 12px; }
  `;
  document.head.append(style);

  const canvas = /** @type {HTMLCanvasElement} */ (root.querySelector('canvas'));
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = R.output.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setClearColor(S.clearColor, 1);

  const scene = new THREE.Scene();
  const env = buildEnvironment(renderer);
  scene.environment = env.texture;
  scene.environmentIntensity = S.envIntensity;
  const lights = addLights(scene, { shadowMap: 2048 });
  lights.key.shadow.radius = S.keyShadowRadius;

  const tex = createTextures(renderer, { seed: rng.initialSeed });
  /** @type {any} */ (vc).gauntletReview = { ready: false, timing: tex.timing };
  await tex.run();

  // desk, and a sheet of paper under the hand (so the steel reflects warm paper and wood)
  const desk = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), createDeskPlank(tex, { lengthCm: 400, widthCm: 400 }));
  desk.position.z = -0.05;
  desk.receiveShadow = true;
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), createLitPaper(tex));
  paper.receiveShadow = true;
  scene.add(desk, paper);

  const steel = createGauntletSteel(tex, { envMapIntensity: GR.envMapIntensity });
  const leather = createLeather(tex);
  const rivet = createRivets();
  rivet.envMapIntensity = GR.envMapIntensity;
  const socket = new THREE.MeshStandardMaterial({ name: 'emberSocket', color: 0x301008, emissive: new THREE.Color(GR.socketColor), emissiveIntensity: GR.socketGlow, roughness: 0.6 });
  const model = buildGauntlet({ lod: 0, materials: { steel, leather, rivet, socket } });
  const turn = new THREE.Group();
  turn.add(model.root);
  scene.add(turn);
  for (const m of [...model.steelMeshes, /** @type {any} */ (model.leather)]) { if (m) { m.castShadow = true; m.receiveShadow = true; } }
  const reflections = createGauntletReflections(renderer, scene, env.cube, { cubePx: R.materials.gauntletReflections.cubePx, cubeEveryNthFrame: 1 });
  for (const m of [steel, rivet]) reflections.attach(m);

  // place the hand: index tip 6 cm over the paper's centre, pointing along +x, arm from upper left
  const tip = new THREE.Vector3(6, 0, 6);
  const handQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 18 * Math.PI / 180, -0.35, 'ZYX'));
  const releaseMode = params.get('gauntlet') === 'release';
  let poseName = releaseMode ? 'release' : POSES[params.get('gauntlet') ?? ''] ? /** @type {string} */ (params.get('gauntlet')) : 'hover';
  function pose(name) {
    poseName = name;
    model.rig.setPose(POSES[name]);
    const capB = model.bones.indexCap;
    capB.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -POSES[name].cap * 70 * Math.PI / 180);
    model.socket.visible = POSES[name].cap > 0;
    model.root.position.set(0, 0, 0);
    model.root.updateMatrixWorld(true);
    placeArm(model.rig, tip, handQ);
    // the turntable turns about the hand's middle (halfway from the wrist to the fingertip)
    const c = new THREE.Vector3(), d = new THREE.Vector3();
    model.bones.hand.getWorldPosition(c);
    model.rig.helpers.pointerTip.getWorldPosition(d);
    c.lerp(d, 0.5);
    model.root.position.set(-c.x, -c.y, 0);
    model.root.updateMatrixWorld(true);
    sync();
  }

  // ── camera ──────────────────────────────────────────────────────────────────────────────
  const camera = new THREE.PerspectiveCamera(R.camera.fovDeg, 1, 2, 2000);
  camera.up.set(0, 0, 1);
  let view = 0, wire = false, spinning = true;
  function layout() {
    const w = innerWidth, h = innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const pitch = R.camera.pitchDeg * Math.PI / 180, d = VIEWS[view].dist;
    camera.position.set(0, -Math.cos(pitch) * d, Math.sin(pitch) * d + 4);
    camera.lookAt(0, 0, 4);
    if (releaseMode) {
      // close on the index fingertip, a little from the side
      const f = new THREE.Vector3();
      model.rig.helpers.pointerTip.getWorldPosition(f);
      camera.position.set(f.x - 4, f.y - 17, f.z + 15);
      camera.lookAt(f.x - 2.5, f.y, f.z);
    }
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', layout);

  // ── wireframe overlay ───────────────────────────────────────────────────────────────────
  const wireMat = new THREE.MeshBasicMaterial({ color: 0x00ff88, wireframe: true, transparent: true, opacity: 0.35, depthTest: true });
  /** @type {THREE.Mesh[]} */ let wires = [];
  function setWire(on) {
    wire = !!on;
    for (const w of wires) w.parent?.remove(w);
    wires = [];
    if (wire) {
      /** @type {THREE.Mesh[]} */ const meshes = [];
      model.root.traverse(o => { if (/** @type {THREE.Mesh} */ (o).isMesh) meshes.push(/** @type {THREE.Mesh} */ (o)); });
      meshes.forEach(m => {
        if (/** @type {any} */ (m).isSkinnedMesh || m.layers.mask === 4 || !m.visible) return;
        const w = /** @type {any} */ (m).isInstancedMesh ? new THREE.InstancedMesh(m.geometry, wireMat, /** @type {any} */ (m).count) : new THREE.Mesh(m.geometry, wireMat);
        if (/** @type {any} */ (m).isInstancedMesh) /** @type {any} */ (w).instanceMatrix = /** @type {any} */ (m).instanceMatrix;
        w.raycast = () => {};
        m.add(w);
        wires.push(w);
      });
    }
    sync();
  }

  // ── buttons ─────────────────────────────────────────────────────────────────────────────
  const bar = /** @type {HTMLElement} */ (root.querySelector('.vc-gr-bar'));
  const buttons = /** @type {{ el: HTMLButtonElement, on: () => boolean }[]} */ ([]);
  const button = (label, onClick, on) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.textContent = label;
    el.addEventListener('click', () => { onClick(); sync(); });
    bar.append(el);
    buttons.push({ el, on });
  };
  const gap = () => { const s = document.createElement('span'); s.className = 'vc-gr-gap'; bar.append(s); };
  VIEWS.forEach((v, i) => button(v.name, () => { view = i; layout(); }, () => view === i));
  gap();
  for (const n of POSE_NAMES) button(n, () => pose(n), () => poseName === n);
  gap();
  button('LOD0', () => { model.setLOD(0); setWire(wire); }, () => model.lod === 0);
  button('LOD1', () => { model.setLOD(1); setWire(wire); }, () => model.lod === 1);
  gap();
  button('Wireframe', () => setWire(!wire), () => wire);
  button('Turn', () => { spinning = !spinning; }, () => spinning);
  // ── WP-02: the release review ───────────────────────────────────────────────────────────
  const rel = createRelease({ model, steel, socket });
  let relK = 0, relAt = -1e9, relAuto = releaseMode;
  const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffd28a });
  const sparkMesh = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 12), sparkMat);
  const sparkHalo = new THREE.Mesh(new THREE.SphereGeometry(0.7, 16, 12), new THREE.MeshBasicMaterial({ color: 0xff9a3a, transparent: true, opacity: 0.35, depthWrite: false }));
  sparkMesh.add(sparkHalo);
  const sparkLight = new THREE.PointLight(0xffb060, 0, 12, 2);
  sparkMesh.add(sparkLight);
  sparkMesh.visible = false;
  scene.add(sparkMesh);
  const label = document.createElement('div');
  Object.assign(label.style, { position: 'absolute', right: '16px', top: '12px', font: '400 20px/1.2 "IM Fell English SC", serif', color: '#f3e3c3', textShadow: '0 1px 3px #000' });
  root.append(label);
  /** @param {number} k */
  function playRelease(k) { relK = ((k % 8) + 8) % 8; relAt = clock.now(); rel.play(relK, relAt); label.textContent = `${relK + 1} / 8 · ${RELEASE_NAMES[relK]}`; sync(); }
  if (releaseMode) {
    gap();
    RELEASE_NAMES.forEach((n, k) => button(`${k + 1} ${n}`, () => { relAuto = false; playRelease(k); }, () => relK === k && rel.playing));
    button('Cycle', () => { relAuto = !relAuto; }, () => relAuto);
    spinning = false;
  }
  const sockW = new THREE.Vector3(), dirW = new THREE.Vector3(), p0 = new THREE.Vector3();
  /** each frame of the release review: pose, the animation, the spark on its spin */
  function releaseFrame() {
    const t = clock.now();
    if (relAuto && t - relAt > G2.release.reviewEveryMs) playRelease(relAt < 0 ? 0 : relK + 1);
    model.rig.setPose(POSES.release);
    const r = rel.apply(t);
    model.bones.indexCap.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.min(1.6, 1 + r.cap) * 70 * Math.PI / 180);
    model.socket.visible = true;
    model.root.updateMatrixWorld(true);
    // the spark: out of the socket (the stump for the fall-away) along the finger, on this release's spin
    const at = t - relAt, A = G2.release.anims[relK];
    const f = Math.max(0, Math.min(1, (at - G2.release.sparkAtMs) / 700));
    sparkMesh.visible = at >= G2.release.sparkAtMs && at < A.ms + 300;
    if (relK === 3) model.bones.index2.localToWorld(sockW.set(2.6, 0, 0)); else model.socket.getWorldPosition(sockW);
    dirW.set(1, 0, 0).transformDirection(model.bones.index3.matrixWorld);
    const q = spinPath(A.style, f, A.turns, 0);
    // along the finger, with the spin's sideways offset (in the plane of the finger and up)
    p0.copy(sockW).addScaledVector(dirW, 9 * q.g + 2.2 * A.radius * q.ox).add(new THREE.Vector3(0, 0, 2.2 * A.radius * q.oy));
    sparkMesh.position.copy(p0);
    sparkLight.intensity = sparkMesh.visible ? 40 : 0;
  }
  function sync() { for (const b of buttons) b.el.setAttribute('aria-pressed', String(b.on())); }

  pose(poseName);
  layout();
  const at = new THREE.Vector3();
  let frame = 0;
  void frame;
  if (releaseMode) { layout(); playRelease(0); }
  clock.onFrame(dt => {
    if (releaseMode) releaseFrame();
    if (spinning) turn.rotation.z += dt * 0.00025;
    turn.updateMatrixWorld(true);
    if (frame++ % 3 === 0) { model.bones.hand.getWorldPosition(at); reflections.update(at, [...model.steelMeshes, /** @type {any} */ (model.leather)]); }
    renderer.render(scene, camera);
  });

  Object.assign(/** @type {any} */ (vc).gauntletReview, {
    ready: true,
    views: VIEWS.map(v => v.name),
    setView(i) { view = i; layout(); sync(); renderer.render(scene, camera); },
    setPose(n) { pose(n); renderer.render(scene, camera); },
    setWire(on) { setWire(on); renderer.render(scene, camera); },
    setLOD(l) { model.setLOD(l); setWire(wire); renderer.render(scene, camera); },
    turning(on) { spinning = !!on; if (!on) turn.rotation.z = 0; sync(); renderer.render(scene, camera); },
    triangles: () => model.triangles(),
    penetrations: () => findPenetrations(model),
    rivets: model.rivetCount,
    /** WP-02: turn the turntable to an angle (degrees) and hold it @param {number} deg */
    spin(deg) { spinning = false; turn.rotation.z = deg * Math.PI / 180; turn.updateMatrixWorld(true); sync(); renderer.render(scene, camera); },
    /** WP-02: play release k (0–7) now and stop cycling @param {number} k */
    release(k) { relAuto = false; playRelease(k); return { k: relK, name: RELEASE_NAMES[relK] }; },
    /** WP-02: the release now: which, ms in, playing */
    releaseState: () => ({ k: relK, name: RELEASE_NAMES[relK], at: Math.round(clock.now() - relAt), playing: rel.playing, auto: relAuto }),
  });
  console.info('[gauntlet] review ready');
}

start().catch(e => { console.error(e); });
