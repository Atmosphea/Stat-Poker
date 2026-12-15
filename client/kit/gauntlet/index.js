// @ts-check
/**
 * WP-08: put the real gauntlet on the desk in place of the WP-04 stand-in.
 *
 *   - materials from file 05: polished gauntlet steel with the hand's cube reflections, leather,
 *     rivets; plates, rivets and the ember socket on the BLOOM layer, leather not;
 *   - the shadow proxy casts the key light's shadow in layer 1 (its own layer, seen only by the
 *     shadow camera) and is mirrored into the veil (layer 3), so the hand's shadow falls on the
 *     paper and the printed text alike;
 *   - LOD0 on High and Medium, LOD1 on Low;
 *   - `place(tip, handQ)` runs the two-bone arm; WP-09's controller drives it every frame.
 *
 * Debug: `__vc.gauntlet` (see the bottom of this file).
 *
 * Stat Poker adaptation (lane F, stage 1): no veil and no desk stand-ins (`parts`, `veil` and
 * `dressed` are optional: the table has none of them); `seat` and `remote` options (other seats'
 * gauntlets use the light version, LOD1, with no reflection cube); `setColours(seat, colours)`,
 * a stand-in until B4 (stage 4) adds per-piece colour uniforms through shell.js `applyColours`.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { vc } from '../debug.js';
import { buildGauntlet, PROXY_LAYER } from './model.js';
import { placeArm, handLocal } from './rig.js';
import { POSES, POSE_NAMES } from './poses.js';
import { findPenetrations } from './collide.js';
import { createGauntletSteel, createLeather, createRivets } from '../materials/index.js';
import { BLOOM_LAYER } from '../scene/placeholders.js';
import * as shellModule from './shell.js';
import { gauntlet as GR } from '../config/render.js';
import { gauntletRig as RIG } from '../config/motion.js';

/** Every gauntlet on the table (yours and the remote ones). @type {Set<any>} */
const instances = new Set();
/** The last colours set per seat (the stand-in's memory). @type {Map<number, Record<string, {h: number, b: number}>>} */
export const colourMemory = new Map();

/**
 * Colour a seat's gauntlet, piece by piece (B4 fills the shader side in shell.js `applyColours`).
 * @param {number} seat @param {Record<string, {h: number, b: number}>} colours  the 14 pieces of shared/config.js GAUNTLET_PIECES
 */
export function setColours(seat, colours) {
  colourMemory.set(seat, colours);
  const apply = shellModule.applyColours;
  for (const g of instances) if ((g.seat ?? 0) === seat && typeof apply === 'function') apply(g.model, colours);
}

/**
 * @param {object} ctx
 * @param {THREE.Scene} ctx.scene
 * @param {any} [ctx.parts]   the Valheim desk's stand-ins (none on the table)
 * @param {{addCaster(o: THREE.Object3D): void, removeCaster(o: THREE.Object3D): void}} [ctx.veil]  (none on the table)
 * @param {{ refresh(): void }} ctx.post
 * @param {import('../textures/index.js').Textures} ctx.tex
 * @param {{ key: THREE.DirectionalLight }} ctx.lights
 * @param {{ useGauntlet(meshes: THREE.Object3D[], at: THREE.Object3D, steel: THREE.MeshPhysicalMaterial[]): void }} [ctx.dressed]  the reflection cube (yours only)
 * @param {'high'|'medium'|'low'|'flat'} ctx.tier
 * @param {number} [ctx.seat]     the table seat this gauntlet belongs to
 * @param {boolean} [ctx.remote]  another seat's gauntlet: LOD1, no reflection cube, no debug API
 */
export function createGauntlet(ctx) {
  const t0 = performance.now();
  const steel = createGauntletSteel(ctx.tex, { envMapIntensity: GR.envMapIntensity });
  const leather = createLeather(ctx.tex);
  const rivet = createRivets();
  rivet.envMapIntensity = GR.envMapIntensity;
  const socket = new THREE.MeshStandardMaterial({ name: 'emberSocket', color: 0x301008, emissive: new THREE.Color(GR.socketColor), emissiveIntensity: 0, roughness: 0.6 });
  const lodFor = (/** @type {string} */ t) => (ctx.remote || t === 'low' || t === 'flat' ? 1 : 0);
  const model = buildGauntlet({ lod: lodFor(ctx.tier), materials: { steel, leather, rivet, socket } });
  const buildMs = performance.now() - t0;

  // ── Out with the stand-in (the Valheim desk only; the table has none) ─────────────────
  const { parts } = ctx;
  if (parts?.gauntlet) {
    for (const m of [...parts.gauntlet.children]) {
      ctx.veil?.removeCaster(m);
      for (const list of [parts.hoverables, parts.casters, parts.bloom]) { const i = list.indexOf(/** @type {any} */ (m)); if (i >= 0) list.splice(i, 1); }
      parts.gauntlet.remove(m);
      /** @type {THREE.Mesh} */ (m).geometry?.dispose();
    }
    parts.root.remove(parts.gauntlet);
  }
  if (ctx.seat !== undefined) model.root.name = ctx.remote ? `gauntlet-remote-${ctx.seat}` : 'gauntlet';
  ctx.scene.add(model.root);

  // ── Draw calls: the plates on one bone share one material, so they are drawn as one mesh
  // (61 → ~25 steel draws, each drawn again by the bloom pass). The model's own plate meshes stay
  // in place, hidden, for the collision check and LOD swaps (WP-08 "< 3 ms").
  /** @type {THREE.Mesh[]} */ let merged = [];
  function mergePlates() {
    for (const m of merged) { m.parent?.remove(m); m.geometry.dispose(); }
    merged = [];
    /** @type {Map<THREE.Object3D, Map<string, THREE.Mesh[]>>} */ const groups = new Map();
    for (const m of model.steelMeshes) {
      if (m.material !== steel || /** @type {any} */ (m).isInstancedMesh || !m.parent) continue;
      const sig = Object.keys(m.geometry.attributes).sort().join(',') + (m.geometry.index ? ':i' : ':n');
      const byParent = groups.get(m.parent) ?? new Map();
      groups.set(m.parent, byParent);
      byParent.set(sig, [...(byParent.get(sig) ?? []), m]);
    }
    for (const [parent, bySig] of groups) for (const list of bySig.values()) {
      if (list.length < 2) continue;
      const geos = list.map(m => { m.updateMatrix(); const g = m.geometry.clone(); g.applyMatrix4(m.matrix); for (const k of Object.keys(g.morphAttributes)) delete g.morphAttributes[k]; return g; });
      const g = mergeGeometries(geos, false);
      for (const x of geos) x.dispose();
      if (!g) continue;
      const mm = new THREE.Mesh(g, steel);
      mm.name = `plates-${parent.name}`;
      mm.layers.enable(BLOOM_LAYER);
      parent.add(mm);
      merged.push(mm);
      for (const m of list) m.visible = false;
    }
  }
  mergePlates();
  const drawn = () => model.steelMeshes.filter(m => m.visible).concat(merged);

  // ── WP-02 pass 3 (draw calls at 8 seats): your own hand's finger plates (15 bones, ~17 meshes,
  // each drawn twice: scene and bloom) and its 17 shadow proxies (one per bone) become one rigid-
  // skinned mesh each, on the leather's skeleton: every vertex weighted 1 to its own bone, so the
  // pixels are the same. The source meshes stay in place, hidden (picking, collision, LOD swaps).
  const FINGER_BONE = /^(g-)?(index|middle|ring|little|thumb)[0-9]$/;
  /** @param {THREE.Mesh[]} list @param {THREE.Material} mat @param {string} name @returns {THREE.SkinnedMesh|null} */
  function skinMerge(list, mat, name) {
    const skel = /** @type {any} */ (model.leather)?.skeleton;
    if (!skel || list.length < 2) return null;
    const bonesL = skel.bones, bind = bonesL.map((/** @type {THREE.Matrix4} */ _b, /** @type {number} */ i) => skel.boneInverses[i].clone().invert());
    const rel = new THREE.Matrix4(), inv = new THREE.Matrix4();
    /** @type {Map<string, THREE.BufferGeometry[]>} */ const bySig = new Map();
    for (const m of list) {
      const bone = m.parent, bi = bonesL.indexOf(bone);
      if (bi < 0) continue;
      bone.updateMatrixWorld(true);
      rel.copy(inv.copy(bone.matrixWorld).invert()).multiply(m.matrixWorld); // the mesh in its bone's space
      const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone());
      for (const k of Object.keys(g.morphAttributes)) delete g.morphAttributes[k];
      g.applyMatrix4(rel.premultiply(bind[bi]));                               // … at the bind pose
      const n = g.attributes.position.count;
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4).map((_, j) => (j % 4 === 0 ? bi : 0)), 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(n * 4).map((_, j) => (j % 4 === 0 ? 1 : 0)), 4));
      const sig = Object.keys(g.attributes).sort().join(',');
      bySig.set(sig, [...(bySig.get(sig) ?? []), g]);
    }
    // one signature expected (all tagged steel, or all proxies); merge the largest group only
    const geos = [...bySig.values()].sort((a, b) => b.length - a.length)[0];
    if (!geos || geos.length < 2) return null;
    const g = mergeGeometries(geos, false);
    for (const x of geos) x.dispose();
    if (!g) return null;
    const sm = new THREE.SkinnedMesh(g, mat);
    sm.name = name;
    sm.frustumCulled = false;
    model.leather.parent.add(sm);
    sm.bind(skel, new THREE.Matrix4());
    /** @type {any} */ (sm).__vcSources = geos.length;
    return sm;
  }
  /** @type {THREE.SkinnedMesh|null} */ let fingerSkin = null, proxySkin = null;
  function skinFingers() {
    if (ctx.remote) return;
    if (fingerSkin) { fingerSkin.parent?.remove(fingerSkin); fingerSkin.geometry.dispose(); fingerSkin = null; }
    shellModule.tagPieces?.(model); // piece ids per vertex first (B4: colours, glow, picking)
    const src = [];
    model.root.traverse((/** @type {any} */ o) => {
      if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && o.visible && o.material === steel && o.parent && FINGER_BONE.test(o.parent.name) && o.geometry.attributes.vcPiece) src.push(o);
    });
    // every source must share one signature, or the merge would drop some: check before hiding
    const sigs = new Set(src.map(m => Object.keys(m.geometry.attributes).sort().join(',') + (m.geometry.index ? ':i' : ':n')));
    if (sigs.size !== 1) return;
    fingerSkin = skinMerge(src, steel, 'gauntlet-fingers');
    if (!fingerSkin) return;
    fingerSkin.layers.enable(BLOOM_LAYER);
    for (const m of src) m.visible = false;
    merged.push(/** @type {any} */ (fingerSkin));
  }
  function skinProxies() {
    if (ctx.remote || proxySkin) return;
    const src = model.proxies.filter((/** @type {THREE.Mesh} */ p) => p.parent);
    proxySkin = skinMerge(src, src[0].material, 'gauntlet-proxy-all');
    if (!proxySkin) return;
    proxySkin.layers.set(PROXY_LAYER);
    proxySkin.castShadow = true;
    for (const p of src) { p.castShadow = false; p.visible = false; }
  }
  skinFingers();
  skinProxies();

  // ── Layers: bloom on steel, shadows through the proxy ──────────────────────────────────
  for (const m of model.steelMeshes) m.layers.enable(BLOOM_LAYER);
  model.socket.layers.enable(BLOOM_LAYER);
  ctx.lights.key.shadow.camera.layers.enable(PROXY_LAYER);
  for (const p of model.proxies) ctx.veil?.addCaster(p);
  ctx.post.refresh();
  if (!ctx.remote) ctx.dressed?.useGauntlet(drawn().concat([/** @type {any} */ (model.leather)]), model.bones.hand, [steel, rivet]);

  /** @param {string} t */
  function setTier(t) {
    if (lodFor(t) === model.lod) return;
    for (const m of model.steelMeshes) if (m.material === steel) m.visible = true;
    model.setLOD(lodFor(t));
    mergePlates();
    fingerSkin = null; skinFingers(); // mergePlates disposed the old one with the rest
    if (!ctx.remote) ctx.dressed?.useGauntlet(drawn().concat([/** @type {any} */ (model.leather)]), model.bones.hand, []);
    ctx.post.refresh();
  }

  const tipQ = new THREE.Quaternion();
  // the owner, WP-17 item 19: a left hand. The whole model is mirrored in x at its root (every mesh,
  // the skinned leather and the shadow proxies flip with it, and three.js turns their faces round
  // for the negative determinant), and the arm is solved in that mirrored space: the tip and the
  // shoulder mirrored, the hand's turn conjugated by the mirror and turned 180° about its own z
  // (fingers stay forward and the back of the hand up; only its side is mirrored).
  const LEFT = RIG.hand === 'left';
  if (LEFT) model.root.scale.x = -1;
  const LS = RIG.left;
  const leftArm = { shoulder: { x: -LS.shoulder.x, y: LS.shoulder.y, z: LS.shoulder.z }, pole: { x: -LS.pole.x, y: LS.pole.y, z: LS.pole.z }, upperArm: LS.upperArm };
  const QZ180 = new THREE.Quaternion(0, 0, 1, 0);
  const mTip = new THREE.Vector3(), mQ = new THREE.Quaternion();
  const api = {
    model,
    rig: model.rig,
    root: model.root,
    helpers: model.rig.helpers,
    steel, leather, rivet, socket,
    buildMs,
    setTier,
    /**
     * Pose the fingers (a pose name, weights, or a full pose) and place the arm so `helper`
     * (pointerTip by default) lands on `tip` with the hand turned to `handQ`.
     * @param {THREE.Vector3} tip @param {THREE.Quaternion} handQ @param {{ helper?: THREE.Object3D, anchor?: {x: number, y: number, z: number} }} [o]
     */
    place(tip, handQ, o) {
      // WP-02 lane G: `o.anchor` (world cm) is the arm's elbow (client/arm): the forearm hangs straight from it
      const A = o?.anchor;
      if (!LEFT) return placeArm(model.rig, tip, handQ, A ? { ...o, shoulder: A, stretch: true } : o);
      if (A) { leftArm.shoulder.x = -A.x; leftArm.shoulder.y = A.y; leftArm.shoulder.z = A.z; }
      else {
        // the shoulder leans after the hand (first person: the viewer's own arm and body move a little)
        const k = LS.followK;
        leftArm.shoulder.x = -((1 - k) * LS.shoulder.x + k * (tip.x + LS.follow.x));
        leftArm.shoulder.y = (1 - k) * LS.shoulder.y + k * (tip.y + LS.follow.y);
        leftArm.shoulder.z = (1 - k) * LS.shoulder.z + k * (tip.z + LS.follow.z);
      }
      mTip.set(-tip.x, tip.y, tip.z);
      mQ.set(handQ.x, -handQ.y, -handQ.z, handQ.w).multiply(QZ180);
      const r = placeArm(model.rig, mTip, mQ, A ? { ...o, ...leftArm, stretch: true } : { ...o, ...leftArm });
      r.elbow.x = -r.elbow.x;
      return r;
    },
    /** WP-17 item 19: which hand. */
    hand: LEFT ? 'left' : 'right',
    /** Index tip cap openness 0…1 drives the socket's glow. @param {number} open */
    setCap(open) {
      const b = model.bones.indexCap;
      b.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -open * RIG.capOpenDeg * Math.PI / 180);
      model.socket.visible = open > 0.02;
      socket.emissiveIntensity = GR.socketGlow * Math.min(1, open * 1.4);
    },
    /** A helper's offset in the hand's frame as the world sees it (WP-17 item 19: mirrored across the hand for the left hand). */
    handLocal: (/** @type {THREE.Object3D} */ h) => { const v = handLocal(model.rig, h); if (LEFT) v.y = -v.y; return v; },
    tipQ,
    seat: ctx.seat ?? null,
    remote: !!ctx.remote,
    /**
     * Per-piece colours (the owner, table.md "Inkwell"): 14 pieces, each {h: hue 0–360, b: brightness
     * 0.35–1.6}. Stand-in until B4 (stage 4): it remembers them and hands them to shell.js
     * `applyColours(model, colours)` once B4 adds it.
     * @param {Record<string, {h: number, b: number}>} colours
     */
    setColours(colours) { setColours(api.seat ?? 0, colours); },
    dispose() {
      model.root.parent?.remove(model.root);
      for (const m of merged) m.geometry.dispose();
      instances.delete(api);
    },
  };
  instances.add(api);
  if (ctx.remote) return api;

  /** @type {any} */ (vc).gauntlet = {
    triangles: () => model.triangles(),
    /** Steel draw calls per pass (merged plates + rivets + socket). */
    steelDraws: () => drawn().length,
    lod: () => model.lod,
    rivets: model.rivetCount,
    buildMs: +buildMs.toFixed(1),
    poses: POSE_NAMES,
    /** Penetrating plate pairs in the current pose (WP-08 acceptance). */
    penetrations: () => findPenetrations(model),
    /** World positions (cm) of the two helpers. */
    helpers() {
      const a = new THREE.Vector3(), b = new THREE.Vector3();
      model.rig.helpers.pointerTip.getWorldPosition(a); model.rig.helpers.pinchPoint.getWorldPosition(b);
      return { pointerTip: a.toArray().map(v => +v.toFixed(3)), pinchPoint: b.toArray().map(v => +v.toFixed(3)) };
    },
    bones: () => Object.keys(model.bones).length,
    pinchGap: model.pinchGap, pinchClear: model.pinchClear,
    /** @param {string} name */
    poseData: name => JSON.parse(JSON.stringify(POSES[name] ?? null)),
    /** WP-17 item 19: which hand, and the elbow, wrist and pointer tip in world cm. */
    hand: api.hand,
    arm() {
      const w = (/** @type {THREE.Object3D} */ o) => o.getWorldPosition(new THREE.Vector3()).toArray().map(v => +v.toFixed(2));
      return { elbow: w(model.bones.forearm), wrist: w(model.bones.wrist), tip: w(model.rig.helpers.pointerTip) };
    },
  };
  return api;
}
