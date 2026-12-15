// @ts-check
/**
 * What hyper zoom reveals (WP-02 items 58, 59; lane P), drawn only while hyper zoom is on (zero
 * draws otherwise):
 *
 *   - the real table edge: a star with the mat's number of points, turned half a point so its
 *     insets meet the mat's points: each player sits in a nook. The table top inside it wears the
 *     background's own material (wood or marble); its edge drops away as a slab; beyond it, the
 *     floor far below. The background plane (which runs past the edge in the normal view) is hidden
 *     meanwhile, so the edge reads.
 *   - every player's spark floating over their section (at their pointer if the table knows it,
 *     else over their hand's resting place), bobbing.
 *
 * Pure helper `tableEdge(n, you)` (the outline) is unit tested.
 */
import * as THREE from 'three';
import { TABLE } from '../../shared/config.js';
import { seatAngle, anchors } from '../../shared/layout.js';
import C from '../config/r2p.js';

const H = C.hyper;

/**
 * The real table's outline: 2n corners, a nook (inset) on every seat's axis and a point between
 * seats. @param {number} n @param {number} you @returns {{x: number, y: number}[]}
 */
export function tableEdge(n, you) {
  const nook = TABLE.pointR + TABLE.borderCm + 6;
  const point = nook * H.edgeScale * 1.25;
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = seatAngle(n, i, you);
    out.push({ x: Math.cos(a) * nook, y: Math.sin(a) * nook });
    const v = a - Math.PI / n;
    out.push({ x: Math.cos(v) * point, y: Math.sin(v) * point });
  }
  return out;
}

const SPARK_VERT = /* glsl */ `
attribute float aSeed;
uniform float uTime; uniform float uScale;
varying float vSeed;
void main() {
  vec3 p = position;
  p.z += 0.8 * sin(uTime * 1.7 + aSeed * 6.0);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  vSeed = aSeed;
  gl_PointSize = 2.6 * uScale / max(1.0, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const SPARK_FRAG = /* glsl */ `
uniform float uTime;
varying float vSeed;
void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0; float r = dot(d, d);
  if (r > 1.0) discard;
  float fl = 0.85 + 0.15 * sin(uTime * 23.0 + vSeed * 40.0);
  float core = exp(-r * 16.0), halo = exp(-r * 3.0) * 0.6;
  float a = (core + halo) * fl;
  gl_FragColor = vec4(mix(vec3(1.0, 0.62, 0.25), vec3(1.0), core) * a, a);
}`;

/**
 * @param {{scene: THREE.Scene, camera: THREE.PerspectiveCamera, renderer: THREE.WebGLRenderer, layout: () => any, now: () => number, cursors?: () => {seat: number, x: number, y: number}[], wake: (r: string) => void}} o
 */
export function createHyperReveal(o) {
  /** @type {THREE.Object3D[]} */ let hands = [];
  const group = new THREE.Group(); group.name = 'r2p:hyper'; group.visible = false;
  o.scene.add(group);
  const edgeMat = new THREE.MeshStandardMaterial({ name: 'r2p:table-edge', color: '#3a2414', roughness: 0.55, metalness: 0.05 });
  const floorMat = new THREE.MeshStandardMaterial({ name: 'r2p:floor', color: '#2a1d14', roughness: 0.9, metalness: 0 });
  const top = new THREE.Mesh(new THREE.BufferGeometry(), edgeMat); top.name = 'r2p:table-top'; top.receiveShadow = true;
  const edge = new THREE.Mesh(new THREE.BufferGeometry(), edgeMat); edge.name = 'r2p:table-edge';
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), floorMat); floor.name = 'r2p:floor';
  group.add(top, edge, floor);
  const sparkGeo = new THREE.BufferGeometry();
  const sparkPos = new Float32Array(8 * 3), seeds = new Float32Array(8).map((_, i) => i * 0.137 + 0.05);
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3).setUsage(THREE.DynamicDrawUsage));
  sparkGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  const sparkMat = new THREE.ShaderMaterial({ name: 'r2p:floating-sparks', vertexShader: SPARK_VERT, fragmentShader: SPARK_FRAG, uniforms: { uTime: { value: 0 }, uScale: { value: 400 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const sparks = new THREE.Points(sparkGeo, sparkMat); sparks.name = 'r2p:floating-sparks'; sparks.frustumCulled = false; sparks.renderOrder = 31;
  group.add(sparks);
  let key = '', bgZ = -0.4;
  /** @type {THREE.Mesh|null} */ let bg = null;

  function build() {
    const L = o.layout();
    bg = /** @type {THREE.Mesh|null} */ (o.scene.getObjectByName('background') ?? null);
    bgZ = bg ? bg.getWorldPosition(new THREE.Vector3()).z : -0.4;
    const k = `${L.n}:${L.you}:${bgZ}`;
    if (k === key) return;
    key = k;
    const pts = tableEdge(L.n, L.you);
    const shape = new THREE.Shape(pts.map(p => new THREE.Vector2(p.x, p.y)));
    // the top: the outline filled; uv as the background plane's (420 × 320 cm, centred) so its material lines up
    const g = new THREE.ShapeGeometry(shape, 1);
    const P = g.attributes.position, uv = g.attributes.uv;
    const bw = /** @type {any} */ (bg?.geometry)?.parameters?.width ?? 420, bh = /** @type {any} */ (bg?.geometry)?.parameters?.height ?? 320;
    for (let i = 0; i < P.count; i++) uv.setXY(i, P.getX(i) / bw + 0.5, P.getY(i) / bh + 0.5);
    top.geometry.dispose(); top.geometry = g; top.position.z = bgZ;
    // the edge: the outline's wall, from the top down
    const wall = new THREE.ExtrudeGeometry(shape, { depth: H.edgeHeightCm, bevelEnabled: true, bevelSize: 0.6, bevelThickness: 0.6, bevelSegments: 2, curveSegments: 1 });
    wall.translate(0, 0, -H.edgeHeightCm);
    edge.geometry.dispose(); edge.geometry = wall; edge.position.z = bgZ - 0.05;
    floor.position.z = bgZ - 70;
    sparks.userData.n = L.n;
  }

  /** @param {number} dt */
  function update(dt) {
    if (!group.visible) return false;
    const L = o.layout(), t = o.now() / 1000;
    const known = new Map((o.cursors?.() ?? []).map(c => [c.seat, c]));
    for (let i = 0; i < 8; i++) {
      if (i >= L.n) { sparkPos.set([0, 0, -1000], i * 3); continue; }
      const c = known.get(i), rest = anchors(L.n, i, L.you).handRest;
      sparkPos.set([c ? c.x : rest.x, c ? c.y : rest.y, 7], i * 3);
    }
    sparkGeo.attributes.position.needsUpdate = true;
    sparkMat.uniforms.uTime.value = t;
    const h = o.renderer.domElement?.clientHeight || 900;
    sparkMat.uniforms.uScale.value = h * o.camera.projectionMatrix.elements[5] * 0.5 * (o.renderer.getPixelRatio?.() ?? 1);
    void dt;
    return true;
  }

  // WP-09 item 131 (the stutter): the first look-along frame built the table edge and compiled its programs (a ~400 ms
  // hitch mid-zoom). Both happen once in idle time a few seconds after start, unseen (compiled, never drawn).
  let warmed = false;
  function warm() {
    if (warmed || !o.renderer || group.visible) return;
    warmed = true;
    try {
      build();
      if (bg) top.material = /** @type {THREE.Material} */ (bg.material);
      group.visible = true;
      const p = o.renderer.compileAsync?.(group, o.camera, o.scene);
      group.visible = false;
      p?.catch?.(() => { /* compiled on first use instead */ });
    } catch { group.visible = false; }
  }
  const warmTimer = setTimeout(() => { const ric = /** @type {any} */ (globalThis).requestIdleCallback; if (ric) ric(warm, { timeout: 4000 }); else warm(); }, 4000);
  return {
    group,
    /** @param {boolean} on */
    show(on) {
      if (on) {
        build();
        // the table top wears the background's material; the plane that runs past the edge hides
        if (bg) { top.material = /** @type {THREE.Material} */ (bg.material); bg.visible = false; }
        group.visible = true;
        // the hands step aside: down here every player is their floating spark
        hands = [];
        o.scene.traverse(x => { if (/^(gauntlet(-remote-\d+)?|arm|arms-remote)$/.test(x.name) && x.visible) hands.push(x); });
        for (const h of hands) h.visible = false;
      } else {
        group.visible = false;
        if (bg) bg.visible = true;
        for (const h of hands) h.visible = true;
        hands = [];
      }
      o.wake('hyper:' + on);
    },
    update,
    state: () => ({ on: group.visible, handsHidden: hands.length, edge: key, corners: tableEdge(o.layout().n, o.layout().you).length }),
    dispose() { clearTimeout(warmTimer); o.scene.remove(group); top.geometry.dispose(); edge.geometry.dispose(); floor.geometry.dispose(); sparkGeo.dispose(); sparkMat.dispose(); edgeMat.dispose(); floorMat.dispose(); },
  };
}
