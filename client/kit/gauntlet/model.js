// @ts-check
/**
 * WP-08: the plate gauntlet. Every plate is a rigid mesh parented to its bone; the leather
 * under-glove is one skinned mesh bound to the same bones; rivets are instanced per bone; a
 * low-polygon shadow proxy rides the same bones for the light veil and the key light's shadow.
 *
 * `buildGauntlet({ lod, materials })` works without a DOM (unit tests build it in Node).
 * LOD0 (High, Medium): every curved surface finely divided, the back plate subdivided once
 * (Loop, three-subdivide). LOD1 (Low): about half the divisions, no subdivision pass.
 */
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import { LoopSubdivision } from 'three-subdivide/src/LoopSubdivision.js';
import { buildPlate, plateSamples, lathe, zone, heightField, smooth } from './shell.js';
import { createRig, solvePinch } from './rig.js';
import { addPatch } from '../materials/patch.js';
import { findPenetrations } from './collide.js';
import { POSES } from './poses.js';
import { SHELL, FINGERS, FINGER_NAMES, THUMB, ARM, HAND, WRIST_LAMES, WRIST_LAME_ARC_DEG, LAME_STEP, LAME_OVERLAP, LAME_ARC_DEG, CAP, CLEARANCE, DISTAL_STEP } from './dims.js';

const D = Math.PI / 180;
/** Layer the shadow proxy lives on: seen by the key light's shadow camera, never by the view camera. */
export const PROXY_LAYER = 2;

/** Division counts per LOD. */
const LODS = [
  { lameU: 32, lameV: 6, capV: 12, bead: 8, armU: 48, armV: 20, cuffU: 84, cuffV: 10, wristU: 40, wristV: 8, knuckleU: 44, knuckleV: 10, guardU: 24, guardV: 8, skinRing: 20, rivetW: 14, rivetH: 6, subdivide: true, tessEdge: 1.0 },
  { lameU: 16, lameV: 3, capV: 6, bead: 6, armU: 24, armV: 14, cuffU: 48, cuffV: 7, wristU: 20, wristV: 4, knuckleU: 22, knuckleV: 5, guardU: 12, guardV: 4, skinRing: 14, rivetW: 10, rivetH: 4, subdivide: false, tessEdge: 1.1 },
];

/**
 * @typedef {object} Plate
 * @property {string} name
 * @property {string} bone
 * @property {THREE.Mesh} mesh
 * @property {import('./shell.js').PlateSamples} samples
 * @property {(lod: number) => THREE.BufferGeometry} build
 */

/**
 * @param {{ lod?: number, materials?: { steel?: THREE.Material, rivet?: THREE.Material, leather?: THREE.Material, socket?: THREE.Material } }} [o]
 */
export function buildGauntlet(o = {}) {
  const mats = {
    steel: o.materials?.steel ?? new THREE.MeshStandardMaterial({ color: 0xd6d8dc, metalness: 1, roughness: 0.15 }),
    rivet: o.materials?.rivet ?? new THREE.MeshStandardMaterial({ color: 0xa8aaae, metalness: 1, roughness: 0.2 }),
    leather: o.materials?.leather ?? new THREE.MeshStandardMaterial({ color: 0x3b291e, roughness: 0.65 }),
    socket: o.materials?.socket ?? new THREE.MeshBasicMaterial({ color: 0xff8a2a }),
  };
  const small = SHELL.small, mid = SHELL.mid, big = SHELL.big;
  const rig = createRig(small);
  const pinchGap = solvePinch(rig);
  const { bones } = rig;
  let lod = o.lod ?? 0;

  /** @type {Plate[]} */
  const plates = [];
  /** @type {Map<string, { u: number, v: number, plate: Plate }[]>} */
  const rivetSpots = new Map();
  /**
   * @param {string} name @param {string} boneName
   * @param {(L: typeof LODS[0]) => import('./shell.js').PlateSpec} specOf
   * @param {{ x?: number }} [offset] plate-local x offset inside the bone frame
   */
  const plate = (name, boneName, specOf, offset = {}) => {
    /** @type {Map<number, ReturnType<typeof buildPlate>>} */
    const cache = new Map();
    const make = (/** @type {number} */ l) => {
      if (!cache.has(l)) cache.set(l, buildPlate(specOf(LODS[l])));
      return /** @type {ReturnType<typeof buildPlate>} */ (cache.get(l));
    };
    const built = make(lod);
    const mesh = new THREE.Mesh(built.geometry, mats.steel);
    mesh.name = `plate-${name}`;
    mesh.position.x = offset.x ?? 0;
    bones[boneName].add(mesh);
    /** @type {Plate} */
    const p = { name, bone: boneName, mesh, samples: plateSamples(specOf(LODS[1])), build: l => make(l).geometry };
    /** @type {any} */ (p).at = built.at;
    plates.push(p);
    return p;
  };
  const rivet = (/** @type {Plate} */ p, /** @type {number} */ u, /** @type {number} */ v) => {
    const list = rivetSpots.get(p.bone) ?? [];
    list.push({ u, v, plate: p });
    rivetSpots.set(p.bone, list);
  };

  // ── Fingers ────────────────────────────────────────────────────────────────────────────
  const arc = LAME_ARC_DEG * D;
  /** @param {number} x0 @param {number} x1 @param {number} r @param {typeof SHELL.small} sh */
  const lame = (x0, x1, r, sh = small) => (/** @type {typeof LODS[0]} */ L) => ({
    ...lathe({ prof: v => [x0 + (x1 - x0) * v, r * (1 + 0.025 * Math.sin(Math.PI * v))], phi0: -arc, phi1: arc }),
    segU: L.lameU, segV: L.lameV, t: sh.t, rb: sh.rb, beadSides: L.bead, round: 0.16, uvScale: [6, 6],
  });
  /** a tip cap: barrel then dome, from x0; `arcDeg` wider than the lames */
  const capSpec = (/** @type {number} */ x0, /** @type {number} */ r, /** @type {number} */ arcDeg) => (/** @type {typeof LODS[0]} */ L) => ({
    ...lathe({
      prof: v => {
        const vb = CAP.barrel / (CAP.barrel + CAP.dome * 1.2);
        if (v <= vb) return [x0 + CAP.barrel * (v / vb), r];
        const g = ((v - vb) / (1 - vb)) * (Math.PI / 2);
        return [x0 + CAP.barrel + CAP.dome * Math.sin(g), CAP.tipR + (r - CAP.tipR) * Math.cos(g)];
      },
      phi0: -arcDeg * D, phi1: arcDeg * D,
    }),
    segU: L.lameU, segV: L.capV, t: small.t, rb: small.rb, beadSides: L.bead, round: 0.1, uvScale: [6, 6],
  });
  const fingerRadii = /** @type {Record<string, number[]>} */ ({});
  for (const name of FINGER_NAMES) {
    const F = FINGERS[name];
    const R = rig.radii[name];
    fingerRadii[name] = R;
    for (let s = 0; s < 3; s++) {
      const len = F.len[s], bn = `${name}${s + 1}`;
      if (s < 2) {
        plate(`${name}${s + 1}a`, bn, lame(0.06, 0.6 * len, R[s]));
        plate(`${name}${s + 1}b`, bn, lame(0.48 * len, len + LAME_OVERLAP, R[s] + LAME_STEP));
      } else {
        const dl = rig.distal.aEnd ? { ...rig.distal } : rig.distal;
        // distal layout scaled to this finger's length
        const k = len / FINGERS.index.len[2];
        const aEnd = dl.aEnd * k, bStart = dl.bStart * k, bEnd = dl.bEnd * k;
        plate(`${name}3a`, bn, lame(0.06, aEnd, R[2]));
        plate(`${name}3b`, bn, lame(bStart, bEnd, R[2] + DISTAL_STEP));
        const rc = R[2] - small.t / 2 - CLEARANCE - (2 * small.rb - small.t / 2) - 0.02;
        if (name === 'index') {
          // the visor: hinged at its pivot (the cap bone), shown at the pivot's origin
          plate('indexCap', 'indexCap', capSpec(dl.capStart - dl.pivot, rig.capR, 112));
        } else {
          const pivot = bEnd - 0.24;
          plate(`${name}Cap`, bn, capSpec(pivot - 0.06, rc, 112));
        }
      }
    }
  }

  // ── Thumb ──────────────────────────────────────────────────────────────────────────────
  const TR = [THUMB.r];
  for (let s = 1; s < 3; s++) {
    const prevIn = TR[s - 1] + LAME_STEP - small.t / 2;
    TR.push(Math.min(TR[s - 1] * THUMB.taper, Math.sqrt(prevIn * prevIn - LAME_OVERLAP * LAME_OVERLAP) - CLEARANCE - (2 * small.rb - small.t / 2)));
  }
  const tl = THUMB.len;
  plate('thumb1a', 'thumb1', lame(THUMB.lamesFrom, THUMB.lamesFrom + 0.62 * (tl[0] - THUMB.lamesFrom), TR[0]));
  plate('thumb1b', 'thumb1', lame(THUMB.lamesFrom + 0.5 * (tl[0] - THUMB.lamesFrom), tl[0] + LAME_OVERLAP, TR[0] + LAME_STEP));
  plate('thumb2a', 'thumb2', lame(0.06, 0.6 * tl[1], TR[1]));
  plate('thumb2b', 'thumb2', lame(0.48 * tl[1], tl[1] + LAME_OVERLAP, TR[1] + LAME_STEP));
  plate('thumb3a', 'thumb3', lame(0.06, 0.52 * tl[2], TR[2]));
  plate('thumb3b', 'thumb3', lame(0.42 * tl[2], 0.78 * tl[2], TR[2] + DISTAL_STEP));
  plate('thumbCap', 'thumb3', capSpec(0.78 * tl[2] - 0.3, TR[2] - small.t / 2 - CLEARANCE - (2 * small.rb - small.t / 2) - 0.02, 112));
  // guard plate over the thumb's base, outside its lames
  const guardR = TR[0] + LAME_STEP + 0.2;
  const guard = plate('thumbGuard', 'thumb1', L => ({
    ...lathe({ prof: v => [0.15 + (THUMB.lamesFrom + 0.9 - 0.15) * v, guardR * (0.92 + 0.08 * Math.sin(Math.PI * v))], phi0: -70 * D, phi1: 85 * D }),
    segU: L.guardU, segV: L.guardV, t: mid.t, rb: mid.rb, beadSides: L.bead, round: 0.22, uvScale: [8, 8],
  }));
  rivet(guard, 0.5, 0.25); rivet(guard, 0.5, 0.78);

  // ── Back of the hand: extruded profile, 8 bevel segments, one Loop subdivision pass ────
  const H = HAND;
  const hw = (/** @type {number} */ x) => H.plateHalfWidthWrist + (H.plateHalfWidthKnuckles - H.plateHalfWidthWrist) * smooth(H.plateX0, H.plateX1, x);
  const domeZ = (/** @type {number} */ x, /** @type {number} */ y) => {
    const s = (x - H.plateX0) / (H.plateX1 - H.plateX0);
    const base = H.domeZ0 + (H.domeZ1 - H.domeZ0) * s;
    const w = hw(x);
    return base - H.domeCrown * (y / w) ** 2 * (1 + 0.6 * (y / w) ** 2) / 1.6 * 1.6 + H.fluteHeight * Math.exp(-((y / H.fluteWidth) ** 2));
  };
  const outline = (/** @type {number} */ n) => {
    /** @type {THREE.Vector2[]} */ const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      // superellipse in a box that narrows toward the wrist
      const c = Math.cos(a), s = Math.sin(a);
      const ex = 4;
      const xr = Math.sign(c) * Math.abs(c) ** (2 / ex), yr = Math.sign(s) * Math.abs(s) ** (2 / ex);
      const x = (H.plateX0 + H.plateX1) / 2 + xr * (H.plateX1 - H.plateX0) / 2;
      pts.push(new THREE.Vector2(x, yr * hw(x)));
    }
    return pts;
  };
  const backPlate = {
    name: 'backPlate', bone: 'hand',
    mesh: new THREE.Mesh(undefined, mats.steel),
    samples: plateSamples({
      ...heightField({ x0: H.plateX0 + 0.1, x1: H.plateX1 - 0.1, y0: x => -hw(x) * 0.97, y1: x => hw(x) * 0.97, h: domeZ }),
      segU: 24, segV: 24, t: big.t, rb: big.rb, sampleU: 12, sampleV: 12,
    }),
    build: (/** @type {number} */ l) => backPlateGeometry(LODS[l], outline, domeZ, big),
  };
  backPlate.mesh.geometry = backPlate.build(lod);
  backPlate.mesh.name = 'plate-backPlate';
  bones.hand.add(backPlate.mesh);
  plates.push(backPlate);

  // ── WP-02 lane G (item 32): the hand shell: a full-width plate under the back plate that wraps
  // down over both sides of the hand, from the wrist lames to under the knuckle band, so no
  // leather (the owner: "bare hand") shows on the back of the hand from any angle the camera reaches.
  // (second pass: lowered under the back plate, started after the wrist lames, the thumb side
  // trimmed short of the thumb guard, and half the segments, so no plate passes through it in any
  // pose and LOD0 stays under 150k triangles)
  const SH = { top: 0.9, rise: 0.25, x0: H.plateX0 - -0.25, x1: H.knuckleX0 + 0.4, arcLittle: 98 * D, arcThumb: 55 * D, div: 3 };
  const shellTop = (/** @type {number} */ x) => SH.top + SH.rise * smooth(SH.x0, H.plateX1, x);
  plate('backShell', 'hand', L => ({
    ...lathe({ prof: v => { const x = SH.x0 + (SH.x1 - SH.x0) * v; return [x, shellTop(x) * (1 + 0.04 * Math.sin(Math.PI * v))]; }, phi0: -SH.arcLittle, phi1: SH.arcThumb, ey: 3.15, ez: 1 }),
    segU: Math.max(12, Math.round(L.armU / SH.div)), segV: Math.max(5, L.armV >> 2), t: mid.t, rb: mid.rb, beadSides: L.bead, round: 0.12, uvScale: [8, 8], sampleU: 24, sampleV: 10,
  }));

  // ── Knuckle plate: curved band, four raised bosses ─────────────────────────────────────
  const bossAt = FINGER_NAMES.map(n => ({ x: FINGERS[n].at[0] - 0.85, y: FINGERS[n].at[1] }));
  const knuckleH = (/** @type {number} */ x, /** @type {number} */ y) => {
    let z = H.knuckleZ - 0.028 * y * y + 0.12 * Math.sin(Math.PI * (x - H.knuckleX0) / (H.knuckleX1 - H.knuckleX0));
    for (const b of bossAt) z += H.bossHeight * Math.exp(-(((x - b.x) / (H.bossRadius * 0.85)) ** 2 + ((y - b.y) / H.bossRadius) ** 2));
    return z;
  };
  const knuckle = plate('knuckles', 'hand', L => ({
    ...heightField({ x0: H.knuckleX0, x1: H.knuckleX1, y0: () => -4.85, y1: () => 4.95, h: knuckleH }),
    segU: L.knuckleV, segV: L.knuckleU, t: mid.t, rb: mid.rb, beadSides: L.bead, round: 0.25, uvScale: [8, 8], sampleU: 8, sampleV: 22,
  }));
  for (const y of [-0.9, 0.5]) rivet(knuckle, 0.5, y < 0 ? 0.03 : 0.97);
  for (let i = 0; i < 3; i++) rivet(knuckle, 0.35, (0.5 + (bossAt[i].y + bossAt[i + 1].y) / 2 + 4.85) / 9.8 - 0.05);

  // ── Wrist lames (sliding over each other about the wrist pivot) ────────────────────────
  const warc = WRIST_LAME_ARC_DEG * D;
  WRIST_LAMES.forEach((w, i) => {
    const p = plate(`wristLame${i + 1}`, w.bone, L => ({
      ...zone({ a: w.a, b: w.b, c: w.c, th0: w.th0 * D, th1: w.th1 * D, phi0: -warc, phi1: warc }),
      segU: L.wristU, segV: L.wristV, t: mid.t, rb: mid.rb, beadSides: L.bead, round: 0.2, uvScale: [8, 8], sampleU: 14, sampleV: 5,
    }), { x: w.bone === 'forearm' ? ARM.length : 0 });
    rivet(p, 0.06, 0.5); rivet(p, 0.94, 0.5); rivet(p, 0.5, 0.5);
  });

  // ── Cuff: flared bell, rolled edges ────────────────────────────────────────────────────
  const C = ARM.cuff;
  const cuffProf = (/** @type {number} */ v) => {
    const x = C.x0 + (C.x1 - C.x0) * v;
    const flare = Math.max(0, 1 - v) ** 2.2;
    return /** @type {[number, number]} */ ([x, C.r1 + (C.r0 - C.r1) * flare + 0.12 * Math.sin(Math.PI * v)]);
  };
  const cuff = plate('cuff', 'forearm', L => ({
    ...lathe({ prof: cuffProf, phi0: 0, phi1: Math.PI * 2, ey: C.ey, ez: C.ez }),
    segU: L.cuffU, segV: L.cuffV, t: big.t, rb: big.rb, beadSides: L.bead, closedU: true, round: 0, uvScale: [10, 10], sampleU: 64, sampleV: 24,
  }), { x: ARM.length });
  for (let i = 0; i < 8; i++) { rivet(cuff, (i + 0.5) / 8, 0.88); rivet(cuff, (i + 0.5) / 8, 0.12); }

  // ── Vambrace: two lathe-built halves (96 segments round), hinge, strap and buckle ──────
  const V = ARM.vambrace;
  const vProf = (/** @type {number} */ v) => /** @type {[number, number]} */ ([V.x0 + (V.x1 - V.x0) * v, V.r0 + (V.r1 - V.r0) * v]);
  const gap = V.gapDeg * D;
  /** @type {Plate[]} */ const halves = [];
  for (const [i, f0, f1] of /** @type {[number, number, number][]} */ ([[0, -Math.PI / 2 + gap, Math.PI / 2 - gap], [1, Math.PI / 2 + gap, 1.5 * Math.PI - gap]])) {
    const h = plate(`vambrace${i ? 'Under' : 'Top'}`, 'forearm', L => ({
      ...lathe({ prof: vProf, phi0: f0, phi1: f1, ey: V.ey, ez: V.ez }),
      segU: L.armU, segV: L.armV, t: big.t, rb: big.rb, beadSides: L.bead, round: 0.06, uvScale: [12, 12], sampleU: 32, sampleV: 20,
    }), { x: ARM.length });
    halves.push(h);
    for (let k = 0; k < 4; k++) { rivet(h, 0.035, 0.15 + k * 0.23); rivet(h, 0.965, 0.15 + k * 0.23); }
  }
  // WP-05 item 99 (the hand detaches from your arm outside your section): a domed end plate closes
  // the vambrace's back, so the hand that goes on alone shows a clean cuff, never an open tube (inside
  // the arm's last lame while attached)
  plate('vambraceEnd', 'forearm', L => ({
    ...lathe({ prof: v => [V.x0 + 0.42 - 0.5 * (1 - v) * (1 - v), 0.06 + (V.r0 - 0.66) * v], phi0: 0, phi1: Math.PI * 2, ey: V.ey, ez: V.ez }),
    segU: Math.max(16, L.cuffU >> 2), segV: 2, t: mid.t, rb: mid.rb, beadSides: 4, closedU: true, round: 0, uvScale: [8, 8], sampleU: 16, sampleV: 4,
  }), { x: ARM.length });
  // a centre row of five along the top half and the under half
  for (let k = 0; k < 5; k++) { rivet(halves[0], 0.5, 0.08 + k * 0.21); rivet(halves[1], 0.5, 0.08 + k * 0.21); }
  // hinge along the −y seam: a rod with knuckles
  const hinge = new THREE.Group();
  hinge.name = 'vambrace-hinge';
  {
    const rAt = (/** @type {number} */ x) => V.r0 + (V.r1 - V.r0) * ((x - V.x0) / (V.x1 - V.x0));
    for (let k = 0; k < 7; k++) {
      const xa = V.x0 + 1 + k * ((V.x1 - V.x0 - 2) / 7), xb = xa + (V.x1 - V.x0 - 2) / 7 - 0.15;
      const g = new THREE.CylinderGeometry(0.26, 0.26, xb - xa, 20, 1);
      g.rotateZ(Math.PI / 2);
      const m = new THREE.Mesh(g, mats.steel);
      const xm = (xa + xb) / 2;
      m.position.set(ARM.length + xm, -(rAt(xm) * V.ey + 0.12), 0);
      m.name = 'hinge-knuckle';
      hinge.add(m);
    }
  }
  bones.forearm.add(hinge);
  // leather strap round the vambrace, with a steel buckle on top
  const S = ARM.strap;
  const strapR = (/** @type {number} */ x) => V.r0 + (V.r1 - V.r0) * ((x - V.x0) / (V.x1 - V.x0)) + big.t + S.lift;
  const strapPlate = buildPlate({
    ...lathe({ prof: v => [S.x - S.width / 2 + S.width * v, strapR(S.x)], phi0: 0, phi1: Math.PI * 2, ey: V.ey, ez: V.ez }),
    segU: 96, segV: 2, t: 0.14, rb: 0.07, beadSides: 6, closedU: true, round: 0, uvScale: [6, 6],
  });
  const strap = new THREE.Mesh(strapPlate.geometry, mats.leather);
  strap.name = 'strap';
  strap.position.x = ARM.length;
  bones.forearm.add(strap);
  const buckle = new THREE.Group();
  buckle.name = 'buckle';
  {
    const bw = S.width + 0.7, bl = 2.6, bar = 0.22;
    const zTop = strapR(S.x) * V.ez + 0.18;
    for (const [dx, dy, sx, sy] of /** @type {number[][]} */ ([[0, bl / 2, bw, bar], [0, -bl / 2, bw, bar], [bw / 2, 0, bar, bl], [-bw / 2, 0, bar, bl], [0.15, 0, bar * 0.8, bl]])) {
      const g = new THREE.CapsuleGeometry(bar / 2, Math.max(sx, sy) - bar, 4, 12);
      if (sx > sy) g.rotateZ(Math.PI / 2);
      const m = new THREE.Mesh(g, mats.steel);
      m.position.set(ARM.length + S.x + dx, dy, zTop);
      m.name = 'buckle-bar';
      buckle.add(m);
    }
  }
  bones.forearm.add(buckle);
  rivet(halves[0], 0.42, (S.x + 1.6 - V.x0) / (V.x1 - V.x0));
  rivet(halves[0], 0.58, (S.x + 1.6 - V.x0) / (V.x1 - V.x0));

  // ── Ember socket inside the index tip (glows only when the cap is open) ────────────────
  const socket = new THREE.Mesh(new THREE.SphereGeometry(0.3, 24, 16), mats.socket);
  socket.name = 'ember-socket';
  socket.position.set(rig.distal.pivot + 0.25, 0, 0.05);
  socket.visible = false;
  bones.index3.add(socket);

  // ── Rivets: instanced per bone ─────────────────────────────────────────────────────────
  /** @type {THREE.InstancedMesh[]} */
  const rivetMeshes = [];
  const rivetGeo = (/** @type {number} */ l) => {
    const L = LODS[l];
    const g = new THREE.SphereGeometry(0.25, L.rivetW, L.rivetH, 0, Math.PI * 2, 0, Math.PI / 2);
    g.scale(1, 0.55, 1);
    return g;
  };
  /** @type {Map<number, THREE.BufferGeometry>} */
  const rivetGeos = new Map();
  const getRivetGeo = (/** @type {number} */ l) => { if (!rivetGeos.has(l)) rivetGeos.set(l, rivetGeo(l)); return /** @type {THREE.BufferGeometry} */ (rivetGeos.get(l)); };
  let rivetCount = 0;
  {
    const P = new THREE.Vector3(), N = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), m = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1);
    for (const [boneName, list] of rivetSpots) {
      const im = new THREE.InstancedMesh(getRivetGeo(lod), mats.rivet, list.length);
      im.name = `rivets-${boneName}`;
      list.forEach((r, i) => {
        /** @type {any} */ (r.plate).at(r.u, r.v, P, N);
        const thick = r.plate.name.startsWith('vambrace') || r.plate.name === 'cuff' ? big.t : mid.t;
        P.addScaledVector(N, thick / 2 - 0.02);
        P.x += r.plate.mesh.position.x;
        q.setFromUnitVectors(up, N);
        m.compose(P, q, one);
        im.setMatrixAt(i, m);
      });
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      im.frustumCulled = false;
      bones[boneName].add(im);
      rivetMeshes.push(im);
      rivetCount += list.length;
    }
  }

  // ── Leather under-glove: one skinned mesh ──────────────────────────────────────────────
  rig.setPose(restPose());
  rig.root.updateMatrixWorld(true);
  /** @type {Map<number, THREE.SkinnedMesh>} */
  const skins = new Map();
  const boneList = Object.values(bones);
  const skeleton = new THREE.Skeleton(boneList);
  const makeSkin = (/** @type {number} */ l) => {
    if (skins.has(l)) return /** @type {THREE.SkinnedMesh} */ (skins.get(l));
    // A later LOD (quality tier change) is built while the arm is posed and placed: build it
    // from the bones' bind-time matrices (the skeleton's inverses), not their live ones, or the
    // sleeve is skinned twice and stretches into rods across the desk (WP-10 finding).
    const live = skins.size ? boneList.map(b => b.matrixWorld.clone()) : null;
    if (live) skeleton.boneInverses.forEach((inv, i) => boneList[i].matrixWorld.copy(inv).invert());
    let geo;
    try { geo = leatherGeometry(rig, boneList, LODS[l], fingerRadii, TR, small); }
    finally { if (live) live.forEach((m, i) => boneList[i].matrixWorld.copy(m)); }
    patchLeatherThread(mats.leather);
    const sm = new THREE.SkinnedMesh(geo, mats.leather);
    sm.name = 'leather';
    sm.frustumCulled = false;
    rig.root.add(sm);
    sm.bind(skeleton, new THREE.Matrix4());
    sm.visible = l === lod;
    skins.set(l, sm);
    return sm;
  };
  makeSkin(lod);

  // ── Shadow proxy: low-polygon, same bones ──────────────────────────────────────────────
  /** @type {THREE.Mesh[]} */
  const proxies = [];
  const proxyMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const addProxy = (/** @type {string} */ boneName, /** @type {THREE.BufferGeometry} */ g, /** @type {number[]} */ at) => {
    const m = new THREE.Mesh(g, proxyMat);
    m.name = `gauntlet-proxy-${boneName}`;
    m.position.set(at[0], at[1], at[2]);
    m.layers.set(PROXY_LAYER);
    m.castShadow = true;
    bones[boneName].add(m);
    proxies.push(m);
    return m;
  };
  {
    const cyl = (/** @type {number} */ r, /** @type {number} */ len, /** @type {number} */ sides = 10, /** @type {number} */ ey = 1, /** @type {number} */ ez = 1) => {
      const g = new THREE.CylinderGeometry(r, r, len, sides, 1);
      g.rotateZ(-Math.PI / 2);
      g.scale(1, ey, ez);
      return g;
    };
    addProxy('forearm', cyl(3.7, ARM.length - 2, 12, V.ey, V.ez), [ARM.length / 2 + 0.5, 0, 0]);
    const hb = new THREE.BoxGeometry(H.plateX1 + 1.2, 9.2, 3.4, 1, 1, 1);
    addProxy('hand', hb, [(H.plateX1 + 1.2) / 2, 0.1, 0.3]);
    for (const name of FINGER_NAMES) {
      FINGERS[name].len.forEach((len, s) => addProxy(`${name}${s + 1}`, cyl(fingerRadii[name][s] + 0.05, len + 0.3, 8), [len / 2, 0, 0]));
    }
    THUMB.len.forEach((len, s) => addProxy(`thumb${s + 1}`, cyl(TR[s] + 0.08, len, 8), [len / 2, 0, 0]));
  }

  // ── Pinch: keep the gap closed while the thumb's plates clear the index's ─────────────
  const pinchClear = refinePinch(rig, { plates, root: rig.root });

  // ── Layers, shadows ────────────────────────────────────────────────────────────────────
  const steelMeshes = /** @type {THREE.Mesh[]} */ ([]);
  rig.root.traverse(obj => {
    const m = /** @type {THREE.Mesh} */ (obj);
    if (!m.isMesh || proxies.includes(m)) return;
    m.castShadow = false; m.receiveShadow = false;
    if (m.material !== mats.leather) steelMeshes.push(m);
  });

  function setLOD(/** @type {number} */ l) {
    if (l === lod) return;
    lod = l;
    for (const p of plates) p.mesh.geometry = p.build(l);
    for (const im of rivetMeshes) im.geometry = getRivetGeo(l);
    makeSkin(l);
    for (const [k, sm] of skins) sm.visible = k === l;
  }

  function triangles() {
    let n = 0;
    rig.root.traverse(obj => {
      const m = /** @type {THREE.Mesh} */ (obj);
      if (!m.isMesh || !m.visible || proxies.includes(m)) return;
      const g = m.geometry;
      const tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
      n += tris * (/** @type {THREE.InstancedMesh} */ (m).isInstancedMesh ? /** @type {THREE.InstancedMesh} */ (m).count : 1);
    });
    return Math.round(n);
  }

  return {
    rig, root: rig.root, bones, plates, proxies, socket, rivetMeshes, steelMeshes, skeleton,
    get leather() { return makeSkin(lod); },
    get lod() { return lod; },
    setLOD, triangles, rivetCount, pinchGap, pinchClear, materials: mats,
  };
}

/**
 * The pinch pose: thumb pad on the index pad (solvePinch), then nudged until no thumb plate
 * passes through an index plate, keeping the pads together (gap counts 20× a touching point).
 * @param {ReturnType<typeof createRig>} rig @param {{ plates: Plate[], root: THREE.Object3D }} model
 */
function refinePinch(rig, model) {
  const P = POSES.pinch;
  const only = (/** @type {string} */ n) => n.startsWith('thumb') || n.startsWith('index');
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  const cost = () => {
    rig.setPose(P);
    const pen = findPenetrations(model, only).filter(x => (x.a.startsWith('thumb') !== x.b.startsWith('thumb')));
    rig.helpers.thumbPad.getWorldPosition(a); rig.helpers.pinchPoint.getWorldPosition(b);
    return { c: a.distanceTo(b) * 20 + pen.reduce((s, x) => s + x.points + x.depth * 50, 0), pen: pen.length, gap: a.distanceTo(b) };
  };
  let best = cost();
  /** @type {[any, string | number][]} */
  const knobs = [[P.thumb, 'opp'], [P.thumb, 'curl1'], [P.thumb, 'spread1'], [P.thumb, 'curl2'], [P.thumb, 'curl3'], [P.index.curl, 0], [P.index.curl, 1], [P.index.curl, 2]];
  for (let step = 4; step > 0.2 && best.pen; step *= 0.6) {
    for (let it = 0; it < 12 && best.pen; it++) {
      let improved = false;
      for (const [o, k] of knobs) {
        for (const d of [step, -step]) {
          const old = o[k];
          o[k] = old + d;
          const c = cost();
          if (c.c < best.c - 1e-6) { best = c; improved = true; } else o[k] = old;
        }
      }
      if (!improved) break;
    }
  }
  // pinchPoint is where the two pads meet: put it exactly on the thumb pad in this pose
  rig.setPose(P);
  rig.root.updateMatrixWorld(true);
  rig.helpers.thumbPad.getWorldPosition(a);
  rig.bones.index3.worldToLocal(a);
  rig.helpers.pinchPoint.position.copy(a);
  return { gap: +best.gap.toFixed(3), penetrating: best.pen };
}

/** All joints at rest (fingers straight, wrist neutral): the leather's bind pose. */
export function restPose() {
  const f = () => ({ curl: /** @type {[number, number, number]} */ ([0, 0, 0]), spread: 0 });
  return { index: f(), middle: f(), ring: f(), little: f(), thumb: { opp: 0, curl1: 0, spread1: 0, curl2: 0, curl3: 0 }, wrist: { pitch: 0, yaw: 0, roll: 0 }, cap: 0 };
}

/**
 * The back-of-hand plate: the outline extruded with 8 bevel segments, divided finely enough to
 * bend, subdivided once (Loop) on LOD0, bent onto the dome, smooth normals; plus its rolled edge.
 * @param {typeof LODS[0]} L
 * @param {(n: number) => THREE.Vector2[]} outline
 * @param {(x: number, y: number) => number} domeZ
 * @param {{ t: number, rb: number }} sh
 */
function backPlateGeometry(L, outline, domeZ, sh) {
  const pts = outline(L.subdivide ? 96 : 56);
  const shape = new THREE.Shape(pts);
  const bevelT = sh.t * 0.38, depth = sh.t - 2 * bevelT;
  let g = /** @type {THREE.BufferGeometry} */ (new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevelT, bevelSize: 0.05, bevelSegments: 8, curveSegments: 8 }));
  g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-4);
  g = new TessellateModifier(L.tessEdge, 12).modify(g);
  g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-4);
  if (L.subdivide) g = LoopSubdivision.modify(g, 1, { split: false, uvSmooth: false, preserveEdges: false, flatOnly: false });
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    pos.setZ(i, domeZ(x, y) + z - depth / 2);
  }
  g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-4);
  g.computeVertexNormals();
  // uv in cm/10 for the dents
  const uv = new Float32Array(pos.count * 2);
  const P = g.getAttribute('position');
  for (let i = 0; i < P.count; i++) { uv[i * 2] = P.getX(i) / 8; uv[i * 2 + 1] = P.getY(i) / 8; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  // rolled edge: a bead along the outline, sitting on the dome
  const ring = outline(L.subdivide ? 160 : 72).map(p => {
    const c = new THREE.Vector2((p.x - 5.25) * 0.0, 0);
    void c;
    return new THREE.Vector3(p.x, p.y, domeZ(p.x, p.y) + sh.rb - sh.t / 2);
  });
  const curve = new THREE.CatmullRomCurve3(ring, true, 'centripetal');
  const bead = new THREE.TubeGeometry(curve, ring.length, sh.rb, L.bead, true);
  const merged = mergeGeometries([g.index ? g.toNonIndexed() : g, bead.toNonIndexed()]);
  merged.computeBoundingSphere();
  return merged;
}

/** Concatenate non-indexed geometries with position, normal and uv. @param {THREE.BufferGeometry[]} list */
function mergeGeometries(list) {
  let n = 0;
  for (const g of list) n += g.getAttribute('position').count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let o = 0;
  for (const g of list) {
    const P = g.getAttribute('position'), N = g.getAttribute('normal'), U = g.getAttribute('uv');
    pos.set(/** @type {Float32Array} */ (P.array), o * 3);
    nor.set(/** @type {Float32Array} */ (N.array), o * 3);
    if (U) uv.set(/** @type {Float32Array} */ (U.array), o * 2);
    o += P.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}

/**
 * WP-04: the palm's relief (hand frame cm: x from the wrist toward the fingers, y toward the thumb;
 * h = depth on the palm side, + raised). at = centre, s = spread (x, y).
 */
const PALM_RELIEF = {
  thenar: { h: 0.95, at: /** @type {[number, number]} */ ([3.7, 2.5]), s: /** @type {[number, number]} */ ([2.3, 1.7]) },
  hypo: { h: 0.7, at: /** @type {[number, number]} */ ([4.3, -2.9]), s: /** @type {[number, number]} */ ([2.7, 1.35]) },
  base: { h: 0.45, x: 8.75, s: /** @type {[number, number]} */ ([0.85, 0.95]) },
  cup: { h: 0.8, at: /** @type {[number, number]} */ ([5.9, 0.1]), s: /** @type {[number, number]} */ ([2.1, 1.9]) },
  crease: { h: 0.22, x0: 7.35, slope: 0.12, w: 0.24 },
  /** how much darker the hollow and the crease are (0..1) */
  shade: { cup: 0.35, crease: 0.55 },
};
/** WP-04: the finger pads (cm), the joint creases and their shade. */
const FINGER_PAD = { h: 0.18, crease: 0.12, shade: 0.5 };
/** WP-04: waxed linen thread (sRGB) */
const THREAD = 0xcdb68c;
/**
 * WP-04: the leather's thread and crease shade (`vcLeath`: x thread, y shade). Every other mesh that
 * uses the same material (the strap, the arm's sleeve) has no such attribute: the material's default
 * attribute value (0, 0) stands in for it, so they stay plain leather.
 * @param {THREE.Material} m
 */
export function patchLeatherThread(m) {
  if (m.userData?.vcPatches?.some((/** @type {any} */ p) => p.key === 'vcLeath')) return;
  /** @type {any} */ (m).defaultAttributeValues = { .../** @type {any} */ (m).defaultAttributeValues, vcLeath: [0, 0] };
  addPatch(m, {
    key: 'vcLeath',
    uniforms: { uVcThread: { value: new THREE.Color(THREAD) } },
    vertexHead: 'attribute vec2 vcLeath; varying vec2 vVcLeath;',
    vertexBody: 'vVcLeath = vcLeath;',
    fragmentHead: 'uniform vec3 uVcThread; varying vec2 vVcLeath;',
    afterMap: 'diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.5 * vVcLeath.y), uVcThread, vVcLeath.x);',
  });
}

/**
 * Leather under-glove: tubes along the wrist, palm, fingers and thumb, skinned with two bones
 * blended at every joint, so it bends smoothly under the plates.
 * @param {ReturnType<typeof createRig>} rig
 * @param {THREE.Bone[]} boneList
 * @param {typeof LODS[0]} L
 * @param {Record<string, number[]>} fingerRadii
 * @param {number[]} thumbRadii
 * @param {{ t: number }} small
 */
function leatherGeometry(rig, boneList, L, fingerRadii, thumbRadii, small) {
  const B = rig.bones;
  const idxOf = (/** @type {string} */ n) => boneList.indexOf(B[n]);
  /** @type {number[]} */ const pos = [], uv = [], si = [], sw = [], index = [];
  /** WP-04: per vertex (thread 0..1, shade 0..1): the stitches' thread colour and the creases' darkening */
  /** @type {number[]} */ const lt = [];
  const n = L.skinRing;
  const P = new THREE.Vector3(), tmp = new THREE.Vector3();
  /**
   * WP-04 (re-check: "the palm side is a flat brown slab with flat finger strips"): every ring may
   * carry `palm(y)`, extra depth on the palm side (−z, cm; negative = a hollow) as a function of the
   * lateral position, faded in over the palm half of the ring; `seams` (angles, rad) get raised
   * thread stitches every `stitchEvery`-th ring.
   * @param {{ bone: string, x: number, ry: number, rz: number, cz?: number, w: [string, number][], palm?: (y: number) => number }[]} rings
   * @param {boolean} capEnd close the end with a dome point
   * @param {{ ring?: number, seams?: number[], stitchEvery?: number, name?: string }} [o]
   */
  /** WP-04: each tube's triangles (index ranges), for tests @type {{name: string, start: number, end: number}[]} */
  const tubes = [];
  const tube = (rings, capEnd, o = {}) => {
    const base = pos.length / 3, i0 = index.length;
    const nn = o.ring ?? n;
    rings.forEach((r, k) => {
      const m = B[r.bone].matrixWorld;
      for (let i = 0; i <= nn; i++) {
        const a = (i / nn) * Math.PI * 2;
        const y = -Math.sin(a) * r.ry, c = Math.cos(a);
        let z = (r.cz ?? 0) + c * r.rz;
        const pw = c < 0.25 ? smooth(0.25, -0.55, c) : 0;
        if (r.palm && pw > 0) z -= r.palm(y) * pw;
        P.set(r.x, y, z).applyMatrix4(m);
        pos.push(P.x, P.y, P.z);
        uv.push(i / nn * 2, k * 0.15);
        lt.push(0, r.shade && pw > 0 ? Math.min(1, r.shade(y) * pw) : 0);
        const ws = r.w.slice(0, 4);
        while (ws.length < 4) ws.push([r.bone, 0]);
        for (const [bn, w] of ws) { si.push(idxOf(bn)); sw.push(w); }
      }
    });
    for (let k = 0; k < rings.length - 1; k++) {
      for (let i = 0; i < nn; i++) {
        const a = base + k * (nn + 1) + i, b = a + 1, c = a + nn + 1, d = c + 1;
        // WP-04: wound to face OUT (it was inside out: from above you saw the far wall's inside,
        // lit backwards: the re-check's "flat brown slab"; from below, nothing)
        index.push(a, b, c, b, d, c);
      }
    }
    if (capEnd) {
      const last = rings[rings.length - 1];
      tmp.set(last.x + Math.min(last.ry, last.rz) * 0.9, 0, last.cz ?? 0).applyMatrix4(B[last.bone].matrixWorld);
      const apex = pos.length / 3;
      pos.push(tmp.x, tmp.y, tmp.z); uv.push(0.5, rings.length * 0.15); lt.push(0, 0);
      const ws = last.w.slice(0, 4); while (ws.length < 4) ws.push([last.bone, 0]);
      for (const [bn, w] of ws) { si.push(idxOf(bn)); sw.push(w); }
      const lb = base + (rings.length - 1) * (nn + 1);
      for (let i = 0; i < nn; i++) index.push(lb + i, lb + i + 1, apex);
    }
    tubes.push({ name: o.name ?? '', start: i0, end: index.length });
    // the stitches after the whole tube (its rings' vertices must stay contiguous)
    if (o.seams) rings.forEach((r, k) => { if (k % (o.stitchEvery ?? 1) === 0 && k > 0 && k < rings.length - 1) for (const a of o.seams) stitch(r, a, rings[k + 1]); });
  };
  /**
   * WP-04: one thread stitch: a small raised bead lying along the tube at angle `a` of ring `r`
   * (toward the next ring `r2`), skinned as the ring is. Part of the leather's one draw.
   * @param {{ bone: string, x: number, ry: number, rz: number, cz?: number, w: [string, number][], palm?: (y: number) => number }} r
   * @param {number} a @param {{ x: number, bone: string }} r2
   */
  const STITCH = { len: 0.19, wide: 0.1, high: 0.08, lift: 0.015 };
  const stitch = (r, a, r2) => {
    const m = B[r.bone].matrixWorld;
    const c = Math.cos(a), sn = Math.sin(a);
    // surface point and its outward normal (ellipse) in the bone frame
    const y = -sn * r.ry; let z = (r.cz ?? 0) + c * r.rz;
    if (r.palm && c < 0.25) z -= r.palm(y) * smooth(0.25, -0.55, c);
    const ny = -sn / Math.max(0.05, r.ry), nz = c / Math.max(0.05, r.rz), nl = Math.hypot(ny, nz) || 1;
    const N = [0, ny / nl, nz / nl], T = [1, 0, 0], S = [0, -N[2], N[1]]; // along, across (round the tube), out
    const dx = r2.bone === r.bone ? Math.sign(r2.x - r.x || 1) : 1;
    const ctr = [r.x + dx * STITCH.len * 0.5, y + N[1] * STITCH.lift, z + N[2] * STITCH.lift];
    const b0 = pos.length / 3;
    for (let q = 0; q < 6; q++) {
      // a lozenge: two ends on the surface, four raised side points (a little twisted, as thread is)
      const along = q === 0 ? -0.5 : q === 5 ? 0.5 : q < 3 ? -0.18 : 0.18;
      const side = q === 0 || q === 5 ? 0 : (q === 1 || q === 3 ? -1 : 1);
      const up = q === 0 || q === 5 ? 0 : 1;
      const tw = 0.25 * along;
      const px = ctr[0] + T[0] * along * STITCH.len, py = ctr[1] + S[1] * (side * STITCH.wide * 0.5 + tw * STITCH.wide) + N[1] * up * STITCH.high, pz = ctr[2] + S[2] * (side * STITCH.wide * 0.5 + tw * STITCH.wide) + N[2] * up * STITCH.high;
      P.set(px, py, pz).applyMatrix4(m);
      pos.push(P.x, P.y, P.z); uv.push(0.5, 0.5); lt.push(1, 0);
      const ws = r.w.slice(0, 4); while (ws.length < 4) ws.push([r.bone, 0]);
      for (const [bn, w] of ws) { si.push(idxOf(bn)); sw.push(w); }
    }
    // 0 end, 1/2 near pair (−,+), 3/4 far pair (−,+), 5 end
    // four faces, all wound to face out (S × T = N here)
    for (const t of [0, 2, 1, 1, 2, 4, 1, 4, 3, 3, 4, 5]) index.push(b0 + t);
  };
  const blend = (/** @type {string} */ a, /** @type {string} */ b, /** @type {number} */ s) => /** @type {[string, number][]} */ (s <= 0 ? [[a, 1]] : s >= 1 ? [[b, 1]] : [[a, 1 - s], [b, s]]);
  const ramp = (/** @type {number} */ x, /** @type {number} */ c, /** @type {number} */ half) => Math.min(1, Math.max(0, (x - (c - half)) / (2 * half)));

  // wrist: forearm → wrist → hand (in the hand frame, x −3.5 … 3)
  {
    const rings = [];
    for (let x = -3.6; x <= 3.01; x += 0.4) {
      const s1 = ramp(x, -0.9, 0.9), s2 = ramp(x, 0.9, 0.9);
      const w = /** @type {[string, number][]} */ (s1 < 1 ? blend('forearm', 'wrist', s1) : blend('wrist', 'hand', s2));
      const k = smooth(-3.6, 3, x);
      rings.push({ bone: x < 0 ? 'wrist' : 'hand', x, ry: 3.95 - 0.1 * k, rz: 2.3 - 0.35 * k, cz: -0.05, w });
    }
    tube(rings, false);
  }
  // palm (hand bone). WP-04: a real palm, cupped: the hollow in the middle, the thumb's ball
  // (thenar) and the heel on the little-finger side (hypothenar) raised, a pad under each finger's
  // base, the long crease across, and stitched seams down both sides and across the heel.
  {
    const rings = [];
    const g2 = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ cx, /** @type {number} */ cy, /** @type {number} */ sx, /** @type {number} */ sy) => Math.exp(-(((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2));
    const PR = PALM_RELIEF;
    for (let x = 1.8; x <= 9.6 + 1e-6; x += L.subdivide ? 0.25 : 0.4) {
      const k = smooth(1.8, 8.5, x);
      const palm = (/** @type {number} */ y) => {
        let d = PR.thenar.h * g2(x, y, ...PR.thenar.at, ...PR.thenar.s) + PR.hypo.h * g2(x, y, ...PR.hypo.at, ...PR.hypo.s);
        for (const f of FINGER_NAMES) d += PR.base.h * g2(x, y, PR.base.x, FINGERS[f].at[1], ...PR.base.s);
        d -= PR.cup.h * g2(x, y, ...PR.cup.at, ...PR.cup.s);
        // the long crease: a narrow groove running from under the index to the little finger's heel
        d -= PR.crease.h * Math.exp(-(((x - (PR.crease.x0 + PR.crease.slope * y)) / PR.crease.w) ** 2));
        return d;
      };
      // the hollow and the crease sit a little darker (baked: no extra pass)
      const shade = (/** @type {number} */ y) => PR.shade.cup * g2(x, y, ...PR.cup.at, ...PR.cup.s) + PR.shade.crease * Math.exp(-(((x - (PR.crease.x0 + PR.crease.slope * y)) / PR.crease.w) ** 2));
      rings.push({ bone: 'hand', x, ry: HAND.palmHalfWidth - 0.3 + 0.75 * k, rz: HAND.palmHalfHeight - 0.15 * k, cz: 0.05, w: /** @type {[string, number][]} */ ([['hand', 1]]), palm, shade });
    }
    tube(rings, false, { ring: L.subdivide ? 36 : 24, seams: [Math.PI / 2 + 0.12, 1.5 * Math.PI - 0.12], stitchEvery: 1, name: 'palm' });
    // across the heel of the palm: a row of stitches on the palm half
    const heel = rings[1];
    for (let a = Math.PI * 0.62; a <= Math.PI * 1.38; a += 0.13) stitch({ ...heel, x: heel.x + 0.1 }, a, rings[2]);
  }
  // fingers
  for (const name of FINGER_NAMES) {
    const F = FINGERS[name];
    const R = fingerRadii[name];
    const rings = [];
    const total = F.len[0] + F.len[1] + F.len[2] * 0.95;
    for (let s = -0.9; s <= total; s += 0.45) {
      // which segment
      let seg = 0, x = s;
      if (s >= F.len[0]) { seg = 1; x = s - F.len[0]; }
      if (s >= F.len[0] + F.len[1]) { seg = 2; x = s - F.len[0] - F.len[1]; }
      const bone = `${name}${seg + 1}`;
      const r = (R[seg] - small.t / 2 - 0.09) * (seg === 2 ? 1 - 0.25 * smooth(F.len[2] * 0.5, F.len[2], x) : 1);
      /** @type {[string, number][]} */
      let w;
      if (seg === 0) w = blend('hand', bone, ramp(s, 0, 0.45));
      else if (seg === 1) w = x < 0.4 ? blend(`${name}1`, bone, ramp(x, 0, 0.4)) : [[bone, 1]];
      else w = x < 0.4 ? blend(`${name}2`, bone, ramp(x, 0, 0.4)) : [[bone, 1]];
      if (seg === 0 && s > F.len[0] - 0.4) w = blend(bone, `${name}2`, ramp(s, F.len[0], 0.4));
      if (seg === 1 && x > F.len[1] - 0.4) w = blend(bone, `${name}3`, ramp(x, F.len[1], 0.4));
      // WP-04: a soft pad under each segment, a crease at each joint (palm side only)
      const L0 = F.len[seg], u = Math.max(0, Math.min(1, x / L0));
      const pad = FINGER_PAD.h * Math.sin(Math.PI * u) - FINGER_PAD.crease * (Math.exp(-((x / 0.22) ** 2)) + Math.exp(-(((x - L0) / 0.22) ** 2)));
      const cr = Math.exp(-((x / 0.22) ** 2)) + Math.exp(-(((x - L0) / 0.22) ** 2));
      rings.push({ bone, x, ry: r, rz: r, w, palm: (/** @type {number} */ y) => pad * (1 - (y / r) ** 2), shade: () => FINGER_PAD.shade * cr });
    }
    tube(rings, true, { seams: [Math.PI / 2, 1.5 * Math.PI], stitchEvery: 2 });
  }
  // thumb
  {
    const rings = [];
    const T = THUMB;
    const total = T.len[0] + T.len[1] + T.len[2] * 0.9;
    for (let s = 0.4; s <= total; s += 0.45) {
      let seg = 0, x = s;
      if (s >= T.len[0]) { seg = 1; x = s - T.len[0]; }
      if (s >= T.len[0] + T.len[1]) { seg = 2; x = s - T.len[0] - T.len[1]; }
      const bone = `thumb${seg + 1}`;
      const r = (thumbRadii[seg] - small.t / 2 - 0.1) * (seg === 0 ? 0.92 + 0.08 * smooth(0.4, 2, s) : 1) * (seg === 2 ? 1 - 0.25 * smooth(T.len[2] * 0.5, T.len[2], x) : 1);
      /** @type {[string, number][]} */
      let w = [[bone, 1]];
      if (seg === 0) w = blend('hand', bone, ramp(s, 1.2, 0.8));
      if (seg === 0 && s > T.len[0] - 0.4) w = blend(bone, 'thumb2', ramp(s, T.len[0], 0.4));
      if (seg === 1 && x < 0.4) w = blend('thumb1', bone, ramp(x, 0, 0.4));
      if (seg === 1 && x > T.len[1] - 0.4) w = blend(bone, 'thumb3', ramp(x, T.len[1], 0.4));
      if (seg === 2 && x < 0.4) w = blend('thumb2', bone, ramp(x, 0, 0.4));
      const L0 = T.len[seg], u = Math.max(0, Math.min(1, x / L0));
      const cr = Math.exp(-((x / 0.22) ** 2)) + Math.exp(-(((x - L0) / 0.22) ** 2));
      const pad = FINGER_PAD.h * 1.2 * Math.sin(Math.PI * u) - FINGER_PAD.crease * cr;
      rings.push({ bone, x, ry: r, rz: r, w, palm: (/** @type {number} */ y) => pad * (1 - (y / r) ** 2), shade: () => FINGER_PAD.shade * cr });
    }
    tube(rings, true, { seams: [Math.PI / 2, 1.5 * Math.PI], stitchEvery: 2 });
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setAttribute('vcLeath', new THREE.Float32BufferAttribute(lt, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  g.userData.tubes = tubes;
  return g;
}
