// @ts-check
/**
 * the owner’s chalice (WP-02 items 60, 61, 81; lane P). One GLB per seat count, `chalice_<n>p.glb`
 * (assets/build/chalice/, geometry only; the three 1K maps are shared WebP files), nodes
 * `Chalice_Base_<n>P` and one arch per seat `Chalice_<n>P_Arch_<i>` (all arches share one mesh).
 *
 *   - only the file for the table's seat count is loaded; a new seat count loads the next file and
 *     swaps it in when it is ready (the old one stays on screen meanwhile: no blink); the code-built
 *     pot (pot/model.js) is only the loading fallback
 *   - the GLB is Y up in metres: turned Z up and scaled to `heightCm`; then turned about z so its arches
 *     land on the seats' axes. Arch i ↔ seat by angle (`matchArches`, checked against doorPos): the
 *     GLB numbers its arches counter-clockwise from the bottom, the table numbers seats clockwise, so
 *     arch k serves seat (n − k) mod n. The mapping is kept in `state().map`.
 *   - three draws: the base, the arches (one instanced mesh), the door glows (one instanced quad)
 *   - no hinged door: each door's glow is a quad masked by the arch's own opening, rasterised from
 *     the arch mesh (`archMask`): the recess behind the frame, so the light has the opening's exact shape
 *   - `setDoors(seats)` (snap.doors): an arch with no seat this hand is dimmed and its glow is off
 *
 * Pure helpers (`archMask`, `matchArches`, `glbAngle`) are unit tested in Node.
 */
import * as THREE from 'three';
import { seatAngle } from '../../shared/layout.js';
import C from '../config/r2p.js';

const CH = C.chalice;
const TAU = Math.PI * 2;

/** The table angle (radians, +x counter-clockwise, z up) of a GLB point (Y up: table = (x, −z, y)). @param {number} x @param {number} z */
export const glbAngle = (x, z) => Math.atan2(-z, x);

/**
 * Rasterise the arch mesh seen face-on (it faces +x in its own frame: tangent = z, up = y) into a
 * depth map, and keep the cells whose front-most surface is deep in the recess: the opening.
 * @param {ArrayLike<number>} pos  xyz @param {ArrayLike<number>} index @param {number} W @param {number} H
 * @param {number} [cut] 0 = the back wall … 1 = the frame's face
 * @returns {{mask: Uint8Array, W: number, H: number, box: {z0: number, z1: number, y0: number, y1: number, xBack: number, xFront: number}, open: {z0: number, z1: number, y0: number, y1: number}, cells: number}}
 */
export function archMask(pos, index, W, H, cut = CH.openingDepth) {
  let z0 = Infinity, z1 = -Infinity, y0 = Infinity, y1 = -Infinity, x0 = Infinity, x1 = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    x0 = Math.min(x0, pos[i]); x1 = Math.max(x1, pos[i]);
    y0 = Math.min(y0, pos[i + 1]); y1 = Math.max(y1, pos[i + 1]);
    z0 = Math.min(z0, pos[i + 2]); z1 = Math.max(z1, pos[i + 2]);
  }
  const depth = new Float32Array(W * H).fill(-Infinity);
  const gx = (/** @type {number} */ z) => (z - z0) / (z1 - z0) * (W - 1), gy = (/** @type {number} */ y) => (y - y0) / (y1 - y0) * (H - 1);
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
    const P = [[gx(pos[a + 2]), gy(pos[a + 1]), pos[a]], [gx(pos[b + 2]), gy(pos[b + 1]), pos[b]], [gx(pos[c + 2]), gy(pos[c + 1]), pos[c]]];
    const area = (P[1][0] - P[0][0]) * (P[2][1] - P[0][1]) - (P[1][1] - P[0][1]) * (P[2][0] - P[0][0]);
    if (Math.abs(area) < 1e-9) continue;
    const mnx = Math.max(0, Math.floor(Math.min(P[0][0], P[1][0], P[2][0]))), mxx = Math.min(W - 1, Math.ceil(Math.max(P[0][0], P[1][0], P[2][0])));
    const mny = Math.max(0, Math.floor(Math.min(P[0][1], P[1][1], P[2][1]))), mxy = Math.min(H - 1, Math.ceil(Math.max(P[0][1], P[1][1], P[2][1])));
    for (let y = mny; y <= mxy; y++) for (let x = mnx; x <= mxx; x++) {
      // barycentric
      const w0 = ((P[1][0] - x) * (P[2][1] - y) - (P[1][1] - y) * (P[2][0] - x)) / area;
      const w1 = ((P[2][0] - x) * (P[0][1] - y) - (P[2][1] - y) * (P[0][0] - x)) / area;
      const w2 = 1 - w0 - w1;
      if (w0 < -0.02 || w1 < -0.02 || w2 < -0.02) continue;
      const d = w0 * P[0][2] + w1 * P[1][2] + w2 * P[2][2];
      const k = y * W + x;
      if (d > depth[k]) depth[k] = d;
    }
  }
  const lim = x0 + (x1 - x0) * cut;
  const deep = new Uint8Array(W * H);
  for (let k = 0; k < W * H; k++) deep[k] = depth[k] > -Infinity && depth[k] < lim ? 1 : 0;
  // keep only the largest connected region (the opening; stray recessed specks on the frame go)
  const label = new Int32Array(W * H).fill(-1);
  let bestL = -1, bestN = 0, nl = 0;
  for (let k0 = 0; k0 < W * H; k0++) {
    if (!deep[k0] || label[k0] >= 0) continue;
    const stack = [k0]; label[k0] = nl; let cnt = 0;
    while (stack.length) {
      const k = /** @type {number} */ (stack.pop()); cnt++;
      const x = k % W, y = (k - x) / W;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const q = Y * W + X;
        if (deep[q] && label[q] < 0) { label[q] = nl; stack.push(q); }
      }
    }
    if (cnt > bestN) { bestN = cnt; bestL = nl; }
    nl++;
  }
  const mask = new Uint8Array(W * H);
  let oz0 = W, oz1 = -1, oy0 = H, oy1 = -1, cells = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (label[y * W + x] === bestL && bestL >= 0) { mask[y * W + x] = 255; cells++; oz0 = Math.min(oz0, x); oz1 = Math.max(oz1, x); oy0 = Math.min(oy0, y); oy1 = Math.max(oy1, y); }
  }
  const zAt = (/** @type {number} */ g) => z0 + g / (W - 1) * (z1 - z0), yAt = (/** @type {number} */ g) => y0 + g / (H - 1) * (y1 - y0);
  return { mask, W, H, cells, box: { z0, z1, y0, y1, xBack: x0, xFront: x1 }, open: cells ? { z0: zAt(oz0), z1: zAt(oz1), y0: yAt(oy0), y1: yAt(oy1) } : { z0: 0, z1: 0, y0: 0, y1: 0 } };
}

/**
 * Match the GLB's arches to the seats: turn the model so arch 0 lands on a seat, then pair every
 * seat with the arch nearest its angle. Pure. @param {number[]} archAngles  table angles in the GLB
 * @param {number} n @param {number} you @param {number} [tolDeg]
 * @returns {{rot: number, map: number[], maxErrDeg: number, ok: boolean}}  map[seat] = arch index
 */
export function matchArches(archAngles, n, you, tolDeg = CH.matchTolDeg) {
  const wrap = (/** @type {number} */ a) => Math.atan2(Math.sin(a), Math.cos(a));
  // the turn that puts arch 0 on whichever seat makes every arch land closest to a seat
  let best = { rot: 0, map: /** @type {number[]} */ ([]), maxErrDeg: Infinity, ok: false };
  for (let s0 = 0; s0 < n; s0++) {
    const rot = wrap(seatAngle(n, s0, you) - archAngles[0]);
    const map = [], used = new Set();
    let worst = 0;
    for (let i = 0; i < n; i++) {
      const t = seatAngle(n, i, you);
      let bk = -1, bd = Infinity;
      for (let k = 0; k < archAngles.length; k++) { if (used.has(k)) continue; const d = Math.abs(wrap(archAngles[k] + rot - t)); if (d < bd) { bd = d; bk = k; } }
      used.add(bk); map.push(bk); worst = Math.max(worst, bd);
    }
    const errDeg = worst * 180 / Math.PI;
    if (errDeg < best.maxErrDeg) best = { rot, map, maxErrDeg: +errDeg.toFixed(4), ok: errDeg <= tolDeg };
    if (best.ok && s0 === 0) break;
  }
  return best;
}

/** The URL of a built file (Vite turns these into hashed asset URLs). @param {number} n */
const glbUrl = n => new URL(`../../assets/build/chalice/chalice_${n}p.glb`, import.meta.url).href;
const mapUrl = (/** @type {string} */ f) => new URL(`../../assets/build/chalice/${f}`, import.meta.url).href;

/** the shared maps, loaded once for every seat count */
/** @type {Promise<{map: THREE.Texture, normal: THREE.Texture, orm: THREE.Texture}> | null} */
let mapsP = null;
function loadMaps() {
  if (mapsP) return mapsP;
  const L = new THREE.TextureLoader();
  const one = (/** @type {string} */ f, /** @type {boolean} */ srgb) => L.loadAsync(mapUrl(f)).then(t => { t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 4; t.needsUpdate = true; return t; });
  mapsP = Promise.all([one('basecolor.webp', true), one('normal.webp', false), one('orm.webp', false)]).then(([map, normal, orm]) => ({ map, normal, orm }));
  mapsP.catch(() => { mapsP = null; });
  mapsP.then(m => { loadedMaps = m; }).catch(() => {});
  return mapsP;
}
/** @type {{map: THREE.Texture, normal: THREE.Texture, orm: THREE.Texture} | null} */
let loadedMaps = null;
/** WP-03: GPU bytes of the chalice's shared maps (RGBA8 with mips), for gpuMemory().parts.lanes */
export function chaliceMapBytes() {
  if (!loadedMaps) return 0;
  let b = 0;
  for (const t of [loadedMaps.map, loadedMaps.normal, loadedMaps.orm]) { const im = /** @type {any} */ (t.image); if (im?.width) b += im.width * im.height * 4 * 4 / 3; }
  return Math.round(b);
}

/**
 * @param {{root: THREE.Object3D, wake: (r: string) => void, redraw?: (r: string) => void, post?: {refresh(): void}}} host
 */
export function createChalice(host) {
  const group = new THREE.Group(); group.name = 'pot:chalice'; group.visible = false;
  host.root.add(group);
  const scale = CH.heightCm / CH.sourceHeight;
  const up = new THREE.Group(); up.name = 'pot:chalice:yup'; up.rotation.x = Math.PI / 2; up.scale.setScalar(scale);
  group.add(up);
  const material = new THREE.MeshStandardMaterial({ name: 'pot:chalice', color: 0xffffff, metalness: 1, roughness: 1 });
  const archMaterial = material.clone(); archMaterial.name = 'pot:chalice:arch';
  const glowMaterial = new THREE.MeshBasicMaterial({ name: 'pot:chalice:door-glow', color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide });
  /** @type {{n: number, base: THREE.Mesh, arches: THREE.InstancedMesh, glows: THREE.InstancedMesh, archAngles: number[], archMatrices: THREE.Matrix4[], mask: ReturnType<typeof archMask>, tex: THREE.DataTexture} | null} */
  let cur = null;
  /** @type {Map<number, Promise<any>>} */ const loading = new Map();
  let want = 0, you = 0, n = 0, rot = 0;
  /** @type {number[]} */ let map = [];
  let maxErrDeg = 0, matched = true, loadedMs = 0, failed = /** @type {string|null} */ (null);
  const glowK = new Float32Array(8);
  /** @type {Set<number>|null} */ let doors = null;
  const warm = new THREE.Color('#ffb347'), tc = new THREE.Color();
  const DIM = new THREE.Color().setScalar(CH.noDoorDim);

  /** @param {number} nSeats */
  function fetchOne(nSeats) {
    if (loading.has(nSeats)) return loading.get(nSeats);
    const t0 = performance.now();
    const p = Promise.all([import('three/addons/loaders/GLTFLoader.js').then(m => new m.GLTFLoader().loadAsync(glbUrl(nSeats))), loadMaps()]).then(([gltf, maps]) => {
      material.map = maps.map; material.normalMap = maps.normal; material.roughnessMap = maps.orm; material.metalnessMap = maps.orm; material.aoMap = maps.orm; material.needsUpdate = true;
      archMaterial.copy(material); archMaterial.name = 'pot:chalice:arch'; archMaterial.needsUpdate = true;
      const sc = gltf.scene; sc.updateMatrixWorld(true);
      /** @type {THREE.Mesh|null} */ let base = null; /** @type {{k: number, m: THREE.Mesh}[]} */ const arches = [];
      sc.traverse(o => {
        const m = /** @type {THREE.Mesh} */ (o);
        if (!m.isMesh) return;
        const a = /^Chalice_\dP_Arch_(\d+)$/.exec(m.name);
        if (a) arches.push({ k: +a[1], m }); else if (/^Chalice_Base_\dP$/.test(m.name)) base = m;
      });
      if (!base || arches.length !== nSeats) throw new Error(`chalice_${nSeats}p.glb: expected a base and ${nSeats} arches, found ${base ? 1 : 0} and ${arches.length}`);
      arches.sort((a, b) => a.k - b.k);
      const archGeo = arches[0].m.geometry;
      const pos = archGeo.attributes.position.array, idx = /** @type {ArrayLike<number>} */ (archGeo.index?.array ?? []);
      const mask = archMask(pos, idx, CH.maskPx[0], CH.maskPx[1]);
      // the arches (one instanced mesh; each arch's world matrix in the GLB frame)
      const archMatrices = arches.map(a => a.m.matrixWorld.clone());
      const archInst = new THREE.InstancedMesh(archGeo, archMaterial, nSeats);
      archInst.name = 'pot:chalice:arches';
      archInst.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(nSeats * 3).fill(1), 3);
      archMatrices.forEach((m, i) => archInst.setMatrixAt(i, m));
      archInst.castShadow = true; archInst.receiveShadow = true;
      // the arch angles on the table (before our turn)
      const c = new THREE.Vector3();
      archGeo.computeBoundingBox(); archGeo.boundingBox?.getCenter(c);
      const archAngles = archMatrices.map(m => { const p = c.clone().applyMatrix4(m); return glbAngle(p.x, p.z); });
      // the door glow: a quad over the opening, just in front of the back wall, masked to its shape
      const o = mask.open, pad = 0.0015;
      const quad = new THREE.PlaneGeometry(o.z1 - o.z0 + pad * 2, o.y1 - o.y0 + pad * 2);
      // the plane faces +z: turn it to face +x (the arch's outside), place it in the recess
      quad.rotateY(Math.PI / 2);
      quad.translate(mask.box.xBack + (mask.box.xFront - mask.box.xBack) * 0.18, (o.y0 + o.y1) / 2, (o.z0 + o.z1) / 2);
      // uv over the mask's own grid (the quad spans the opening's cells)
      const uv = quad.attributes.uv;
      const u0 = (o.z0 - pad - mask.box.z0) / (mask.box.z1 - mask.box.z0), u1 = (o.z1 + pad - mask.box.z0) / (mask.box.z1 - mask.box.z0);
      const v0 = (o.y0 - pad - mask.box.y0) / (mask.box.y1 - mask.box.y0), v1 = (o.y1 + pad - mask.box.y0) / (mask.box.y1 - mask.box.y0);
      const P = quad.attributes.position;
      for (let i = 0; i < uv.count; i++) {
        const z = P.getZ(i), y = P.getY(i);
        // after rotateY(π/2) the plane's x became −z: map by the vertex's own z / y
        const fu = (z - (o.z0 - pad)) / (o.z1 - o.z0 + 2 * pad), fv = (y - (o.y0 - pad)) / (o.y1 - o.y0 + 2 * pad);
        uv.setXY(i, u0 + (u1 - u0) * fu, v0 + (v1 - v0) * fv);
      }
      const rgba = new Uint8Array(mask.W * mask.H * 4);
      // a soft inner glow: brightest low in the opening (light from inside), the edge kept sharp
      for (let y = 0; y < mask.H; y++) for (let x = 0; x < mask.W; x++) {
        const k = y * mask.W + x, m = mask.mask[k] / 255;
        const lift = 0.75 + 0.25 * (1 - y / mask.H);
        const v = Math.round(255 * m * lift);
        rgba.set([v, v, v, Math.round(255 * m)], k * 4);
      }
      const tex = new THREE.DataTexture(rgba, mask.W, mask.H, THREE.RGBAFormat);
      tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
      const glowMat = glowMaterial.clone(); glowMat.map = tex; glowMat.needsUpdate = true;
      const glows = new THREE.InstancedMesh(quad, glowMat, nSeats);
      glows.name = 'pot:chalice:door-glows'; glows.renderOrder = 6; glows.frustumCulled = false;
      glows.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(nSeats * 3), 3);
      archMatrices.forEach((m, i) => glows.setMatrixAt(i, m));
      const baseMesh = /** @type {THREE.Mesh} */ (/** @type {any} */ (base));
      const b = new THREE.Mesh(baseMesh.geometry, material);
      b.name = 'pot:chalice:base'; b.applyMatrix4(baseMesh.matrixWorld); b.castShadow = true; b.receiveShadow = true;
      loadedMs = Math.round(performance.now() - t0);
      return { n: nSeats, base: b, arches: archInst, glows, archAngles, archMatrices, mask, tex };
    });
    loading.set(nSeats, p);
    p.catch(e => { loading.delete(nSeats); failed = String(e?.message ?? e); console.warn('[r2p] the chalice GLB did not load; the code-built pot stays', e); });
    return p;
  }

  function placeTurn() {
    if (!cur) return;
    const m = matchArches(cur.archAngles, cur.n, you);
    rot = m.rot; map = m.map; maxErrDeg = m.maxErrDeg; matched = m.ok;
    if (!m.ok) console.warn(`[r2p] chalice arches miss the seats by ${m.maxErrDeg}°; matched by nearest angle`);
    group.rotation.z = rot;
    paint();
  }

  /** the arches' tint and the glows (per seat → its arch) */
  function paint() {
    if (!cur) return;
    for (let s = 0; s < cur.n; s++) {
      const k = map[s] ?? s;
      const hasDoor = !doors || doors.has(s);
      cur.arches.setColorAt(k, hasDoor ? tc.setRGB(1, 1, 1) : DIM);
      cur.glows.setColorAt(k, tc.copy(warm).multiplyScalar(hasDoor ? glowK[s] : 0));
    }
    if (cur.arches.instanceColor) cur.arches.instanceColor.needsUpdate = true;
    if (cur.glows.instanceColor) cur.glows.instanceColor.needsUpdate = true;
    // WP-04 item 1: a repaint of the arches' tint needs one frame, not the idle tail
    (host.redraw ?? host.wake)('chalice');
  }

  const api = {
    group,
    /** True once a GLB is on screen. */
    get active() { return !!cur && group.visible; },
    /** The GLB → table scale (cm per GLB unit). */
    scale,
    /**
     * Show the chalice for n seats with `you` at the bottom (loads `chalice_<n>p.glb` if needed;
     * resolves when it is on screen, or false if it failed and the fallback stays).
     * @param {number} nSeats @param {number} youSeat @returns {Promise<boolean>}
     */
    async load(nSeats, youSeat) {
      want = nSeats; you = youSeat; n = nSeats;
      if (cur && cur.n === nSeats) { placeTurn(); return true; }
      try {
        const next = await fetchOne(nSeats);
        if (want !== nSeats) return false; // a newer seat count was asked for meanwhile
        if (cur) { up.remove(cur.base, cur.arches, cur.glows); cur.arches.dispose(); cur.glows.dispose(); }
        cur = next;
        up.add(cur.base, cur.arches, cur.glows);
        group.visible = true;
        placeTurn();
        host.post?.refresh();
        host.wake('chalice:load');
        return true;
      } catch { return false; }
    },
    /** Seats with a door this hand (snap.doors; null = every seat). @param {number[]|null} list */
    setDoors(list) { doors = list ? new Set(list) : null; paint(); },
    /** A seat's door glow (0 = dark, 1 = open, > 1 = receiving). @param {number} seat @param {number} k */
    setGlow(seat, k) { if (seat >= 0 && seat < 8 && glowK[seat] !== k) { glowK[seat] = k; paint(); } },
    /** The arch serving a seat. @param {number} seat */
    archOf: seat => map[seat] ?? seat,
    /** A seat's door in table cm: the opening's centre (on the frame's face) and its outward angle. @param {number} seat */
    doorAt(seat) {
      if (!cur) return null;
      const k = map[seat] ?? seat, o = cur.mask.open, bx = cur.mask.box;
      const p = new THREE.Vector3(bx.xFront, (o.y0 + o.y1) / 2, (o.z0 + o.z1) / 2).applyMatrix4(cur.archMatrices[k]);
      group.updateMatrixWorld(true);
      p.applyMatrix4(up.matrixWorld);
      const back = new THREE.Vector3(bx.xBack, (o.y0 + o.y1) / 2, (o.z0 + o.z1) / 2).applyMatrix4(cur.archMatrices[k]).applyMatrix4(up.matrixWorld);
      return { front: p, back, angle: Math.atan2(p.y, p.x), heightCm: (o.y1 - o.y0) * scale, widthCm: (o.z1 - o.z0) * scale };
    },
    /** For effects: the bowl and stem in table cm. */
    geometry() {
      const s = scale;
      return {
        bowl: { floorZ: CH.bowl.floorY * s, rimZ: CH.bowl.rimY * s, innerR: CH.bowl.innerR * s, outerR: CH.bowl.outerR * s, liquidZ: CH.bowl.liquidY * s, liquidR: CH.bowl.liquidR * s },
        stem: { z0: CH.stem.y0 * s, z1: CH.stem.y1 * s, r: CH.stem.r * s },
        heightCm: CH.heightCm,
      };
    },
    /** tests and the report */
    state: () => ({ active: api.active, n: cur?.n ?? 0, want, you, map: map.slice(), rotDeg: +(rot * 180 / Math.PI).toFixed(2), maxErrDeg, matched, loadedMs, failed, doors: doors ? [...doors] : null, glow: Array.from(glowK.slice(0, n)), lit: Array.from({ length: n }, (_, i) => (!doors || doors.has(i) ? +glowK[i].toFixed(3) : 0)), openingCells: cur?.mask.cells ?? 0, url: cur ? glbUrl(cur.n) : null }),
    meshes: () => (cur ? [cur.base, cur.arches, cur.glows] : []),
    restore() { if (cur) { cur.tex.needsUpdate = true; paint(); } },
    dispose() { if (cur) { cur.arches.dispose(); cur.glows.dispose(); cur.tex.dispose(); } host.root.remove(group); material.dispose(); archMaterial.dispose(); glowMaterial.dispose(); },
  };
  return api;
}
void TAU;
