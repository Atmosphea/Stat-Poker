// @ts-check
/**
 * The Pot's model (the owner, table.md "The Pot"; assets.md "Pot GLB checklist"). Lane A4.
 *
 * Until the owner's GLB arrives (questions/a4.md 1) this builds a placeholder chalice tower shaped after
 * `Chalice.png`, with the same named parts the pot map (assets/pot-map.json) lists: a drum base with
 * brass bands (the door band round it), a stem with an open lattice and a brass spiral inside, a
 * flared bowl with a pour lip, and two rings for the signs. The stem and bowl sit in `pot:spin`,
 * the part that turns at showdown. Pot frame: cm, z up, origin at the centre of the base.
 *
 * With a GLB (`map.glb` set), `loadGlb()` swaps the placeholder's parts for the model's nodes by
 * the map's names (Y up turned to Z up, scaled to `heightCm`); any part the map leaves null keeps
 * the placeholder's, as the checklist's "If missing" column says.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** @typedef {typeof import('../../assets/pot-map.json')} PotMap */

/** Lathe from (r, z) pairs, z up. @param {number[][]} rz @param {number} [seg] */
function lathe(rz, seg = 48) {
  const g = new THREE.LatheGeometry(rz.map(([r, z]) => new THREE.Vector2(r, z)), seg);
  g.rotateX(Math.PI / 2); // lathe is about y: make it about z
  return g;
}
/** A band (short open cylinder ring with thickness) @param {number} r @param {number} z0 @param {number} z1 @param {number} t */
function band(r, z0, z1, t = 0.18) {
  return lathe([[r, z0], [r + t, z0 + 0.05], [r + t, z1 - 0.05], [r, z1]], 56);
}

/**
 * @param {{iron: () => THREE.Material, brass: (k?: string) => THREE.Material}} metals
 * @param {PotMap} map
 */
export function buildPlaceholderPot(metals, map) {
  const N = map.nodes;
  const iron = metals.iron(), brass = metals.brass();
  const root = new THREE.Group();
  root.name = 'pot:model';
  const D = map.doorBand, S = map.stem, B = map.bowl;
  const R = D.radiusCm;

  // Draw calls (a4-table.md: ≤ 180 with 8 seats): every part is merged by group and material,
  // so the Pot is four meshes (base iron, base brass, spinning iron, spinning brass); each named
  // part from the map stays as an empty anchor at its place, for other lanes and the GLB swap.
  /** @param {THREE.BufferGeometry[]} list */
  const merge = list => {
    const flat = list.map(g => { const x = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(x.attributes)) if (!['position', 'normal', 'uv'].includes(k)) x.deleteAttribute(k); return x; });
    const m = mergeGeometries(flat, false);
    for (const g of [...list, ...flat]) g.dispose();
    return m;
  };
  /** @param {string} name @param {number[]} [at] */
  const anchor = (name, at = [0, 0, 0]) => { const o = new THREE.Object3D(); o.name = name; o.position.set(at[0], at[1], at[2]); return o; };

  // ── base: a drum with a domed shoulder rising to the stem ─────────────────────────────
  const baseIron = lathe([[0, 0], [R + 0.25, 0], [R + 0.3, 0.5], [R, 0.7], [R, 6.6], [R + 0.15, 6.8], [R - 0.4, 7.1], [6.2, 7.3], [3.6, 7.7], [2.9, 8.2], [0, 8.2]]);
  const baseBrass = merge([band(R, 0.75, 1.15), band(R, 5.85, 6.3), band(R + 0.12, 0.05, 0.4, 0.12), lathe([[2.95, 8.0], [3.2, 8.05], [3.2, 8.75], [2.6, 8.8]], 40)]);
  const base = new THREE.Group(); base.name = N.base;
  const baseMesh = new THREE.Mesh(baseIron, iron); baseMesh.name = 'pot:base-iron';
  const brassBand = new THREE.Mesh(baseBrass, brass); brassBand.name = 'pot:base-brass';
  const doorBand = anchor(N.doorBand, [0, 0, D.zCm]);
  base.add(baseMesh, brassBand, doorBand);
  root.add(base);

  // ── the spinning part: stem (collars, lattice, spiral) and bowl ───────────────────────
  const spin = new THREE.Group(); spin.name = N.spin;
  root.add(spin);
  const z0 = S.z0Cm, z1 = S.z1Cm, sr = S.radiusCm;
  /** @type {THREE.BufferGeometry[]} */ const ironParts = [], brassParts = [];
  ironParts.push(
    // the solid lower neck and the upper neck (the lattice runs between)
    lathe([[2.7, 8.6], [2.5, 9.2], [sr, 9.6], [sr, 10.2], [sr + 0.3, 10.5], [0.9, 10.5]], 36),
    lathe([[0.9, 16.6], [sr + 0.3, 16.6], [sr, 16.9], [sr, 17.6], [2.6, 18.2], [2.4, 18.8], [0, 18.8]], 36),
    lathe([[sr + 0.25, 13.1], [sr + 0.45, 13.3], [sr + 0.45, 13.7], [sr + 0.25, 13.9]], 36),
  );
  // the lattice: two sets of eight helical struts crossing (you see the spiral through it)
  for (let s = 0; s < 16; s++) {
    const dir = s < 8 ? 1 : -1, a0 = (s % 8) / 8 * Math.PI * 2;
    const pts = [];
    for (let k = 0; k <= 12; k++) { const t = k / 12, a = a0 + dir * t * Math.PI * 0.75; pts.push(new THREE.Vector3(Math.cos(a) * (sr + 0.1), Math.sin(a) * (sr + 0.1), 10.5 + t * 6.1)); }
    ironParts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.13, 4, false));
  }
  brassParts.push(band(sr + 0.05, 10.0, 10.5, 0.2), band(sr + 0.05, 16.6, 17.1, 0.2), band(sr + 0.45, 13.3, 13.7, 0.1));
  // the spiral inside the stem (the spark's way up)
  const spiralPts = [];
  const turns = map.spiral.turns, rs = Math.min(map.spiral.radiusCm, sr * 0.7);
  for (let k = 0; k <= 96; k++) { const t = k / 96, a = t * turns * Math.PI * 2; spiralPts.push(new THREE.Vector3(Math.cos(a) * rs, Math.sin(a) * rs, z0 + (z1 - z0) * t)); }
  brassParts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(spiralPts), 160, 0.16, 5, false));

  // ── bowl: flared, a brass band under the rim, a pour lip at +x ─────────────────────────
  const rimZ = B.rimZCm, rr = B.radiusCm, ri = B.innerRadiusCm, floorZ = rimZ - B.depthCm;
  ironParts.push(lathe([
    [0, 18.6], [2.5, 18.8], [4.2, 19.8], [6.3, 21.4], [7.7, 23.3], [rr + 0.2, 25.2], [rr + 0.3, rimZ - 0.2], [rr, rimZ], [ri + 0.3, rimZ + 0.05],
    [ri, rimZ - 0.4], [ri - 0.6, floorZ + 2.2], [ri - 2.2, floorZ + 0.6], [3, floorZ], [0, floorZ],
  ], 64));
  brassParts.push(band(7.85, 23.5, 23.95, 0.16), band(rr + 0.25, rimZ - 0.75, rimZ - 0.45, 0.12));
  // the pour lip: an open trough at angle 0, tipped a little up and out
  const lipShape = new THREE.Shape();
  lipShape.moveTo(-1.6, 0); lipShape.quadraticCurveTo(0, -1.0, 1.6, 0); lipShape.lineTo(1.25, 0.1); lipShape.quadraticCurveTo(0, -0.7, -1.25, 0.1); lipShape.closePath();
  const lipGeo = new THREE.ExtrudeGeometry(lipShape, { depth: 2.6, bevelEnabled: false, curveSegments: 10 });
  // shape: x across the spout, y down; extruded along z → turn so it runs along +x with its trough up
  lipGeo.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));
  lipGeo.applyMatrix4(new THREE.Matrix4().makeRotationY(-0.18));
  lipGeo.translate(rr - 0.8, 0, rimZ - 0.15);
  ironParts.push(lipGeo);
  // rings for the signs, on the bowl's sides (±90° from the lip)
  /** @type {{x: number, y: number, z: number, angle: number}[]} */
  const signPivots = [];
  for (const a of [Math.PI / 2, -Math.PI / 2]) {
    const ring = new THREE.TorusGeometry(0.42, 0.09, 6, 14);
    const pr = rr + 0.55, pz = 24.6;
    ring.applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI / 2).premultiply(new THREE.Matrix4().makeRotationZ(a)).setPosition(Math.cos(a) * pr, Math.sin(a) * pr, pz));
    brassParts.push(ring);
    signPivots.push({ x: Math.cos(a) * (pr + 0.25), y: Math.sin(a) * (pr + 0.25), z: pz - 0.35, angle: a });
  }
  const spinIron = new THREE.Mesh(merge(ironParts), iron); spinIron.name = 'pot:spin-iron';
  const spinBrass = new THREE.Mesh(merge(brassParts), brass); spinBrass.name = 'pot:spin-brass';
  const stem = anchor(N.stem, [0, 0, (z0 + z1) / 2]), lattice = anchor(N.lattice, [0, 0, 13.5]), spiral = anchor(N.spiral, [0, 0, z0]);
  const bowl = anchor(N.bowl, B.centre), pourLip = anchor(N.pourLip, [rr + 0.6, 0, rimZ]);
  spin.add(spinIron, spinBrass, stem, lattice, spiral, bowl, pourLip);

  const timer = new THREE.Object3D(); timer.name = N.timer;
  timer.position.set(B.centre[0], B.centre[1], B.centre[2] + map.timerAboveBowlCm);
  root.add(timer);

  for (const o of [baseMesh, brassBand, spinIron, spinBrass]) { o.castShadow = true; o.receiveShadow = true; }
  return {
    root, base, doorBand, spin, stem, lattice, spiral, bowl, pourLip, timer, signPivots,
    meshes: [baseMesh, brassBand, spinIron, spinBrass],
    /** the pour lip's tip, pot frame */
    lipTip: new THREE.Vector3(rr + 1.9, 0, rimZ + 0.1),
    dispose() {
      root.traverse(o => { const m = /** @type {THREE.Mesh} */ (o); if (m.isMesh) m.geometry.dispose(); });
    },
  };
}

/**
 * Load the owner's GLB and take its parts by the map's node names (Y up → Z up, scaled to heightCm).
 * Resolves null when the map has no GLB or the load fails (the placeholder stays).
 * @param {PotMap} map @param {string} url
 */
export async function loadGlb(map, url) {
  if (!map.glb || typeof document === 'undefined') return null;
  try {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().loadAsync(url);
    const scene = gltf.scene;
    if ((map.upAxis ?? 'y') === 'y') scene.rotation.x = Math.PI / 2;
    scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(scene);
    const h = box.max.z - box.min.z || 1;
    scene.scale.multiplyScalar((map.heightCm / h) * (map.scale ?? 1));
    /** @param {string|null|undefined} name */
    const find = name => (name ? scene.getObjectByName(name) ?? null : null);
    return { scene, find };
  } catch (e) {
    console.warn('The Pot GLB did not load; keeping the placeholder', e);
    return null;
  }
}
