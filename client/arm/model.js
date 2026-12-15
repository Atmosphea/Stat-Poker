// @ts-check
/**
 * The arm's armour (WP-02 lane G, items 33 and 86; rebuilt in WP-03 for the checker's I-3: "it reads
 * as a giant corrugated hose"). Real plate armour, about half the old thickness:
 *
 *   pauldron   a shaped spaulder: a domed cap over the shoulder with a raised medial ridge and a
 *              rolled edge, and three lames stepping down the upper arm under it (no ball)
 *   upper arm  overlapping lames, each a plate with thickness, open underneath (the arming sleeve
 *              shows there), flared at its lower edge like a shingle over the next, a rolled edge,
 *              a medial ridge and a rivet each side; the middle ones swell like a biceps
 *   couter     a domed cup on the elbow's point with a fan (wing) each side and a rivet in each wing
 *   forearm    the same lames, smaller; each turns by its share of the wrist's roll, and the ridge
 *              plus an off-centre rivet on each makes the twist plain
 *
 * Draw calls: every steel part rides its own bone of ONE skinned mesh (rigid weights), so an arm is
 * one steel draw and one leather draw (the arming sleeve). `copies` arms share one mesh (remote arms:
 * still two draws for all), each vertex tagged with its copy (`vcSlot`) for the fade shader.
 *
 * Bone-local frames: x runs along the segment (shoulder → elbow, elbow → wrist), z is the plate's
 * top (the ridge). Pure three.js, no DOM (unit-tested in Node).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import A from '../config/r2g.js';
import { ARM_PIECES } from '../kit/gauntlet/pieces.js';

const AR = A.arm;
/** Bone names of one arm, in skin-index order. */
export const ARM_BONES = Object.freeze([
  'pauldron',
  ...Array.from({ length: AR.upperPlates }, (_, k) => `upper${k}`),
  'upperCore', 'elbow',
  ...Array.from({ length: AR.forePlates }, (_, k) => `fore${k}`),
  'foreCore',
  // WP-05 item 99: the clean cuff that closes the arm's end while the hand is detached
  'cuff',
]);
export const NB = ARM_BONES.length;
/** Plate lengths along the segment (cm). */
// WP-05 item 100: longer lames for the bigger arm
export const UPPER_PLATE = 7.4 * (AR.plateScale ?? 1), FORE_PLATE = 4.6 * (AR.plateScale ?? 1);
/** WP-05 item 100: the pauldron, couter and elbow joint scale */
const BULK = AR.bulk ?? 1;
/** the cross-section: a little wider than deep */
const ELLIPSE = { y: 1.08, z: 0.9 };
const T = 0.16; // plate thickness

/**
 * A plate with thickness from a parametric outer surface. `f(u, v)` gives the outer point; the
 * inner skin is `t` in along the surface normal; the four borders are closed with side strips.
 * Each skin is its own indexed grid (smooth normals); the strips have their own vertices (sharp edges).
 * The outer skin faces away from the x axis (lames) or up (cups and fans): checked and flipped here.
 * @param {(u: number, v: number) => THREE.Vector3} f @param {number} nu @param {number} nv @param {number} t
 */
function shell(f, nu, nv, t) {
  const P = [], N = [];
  const e = 1e-3;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv;
    const du = f(Math.min(1, u + e), v).sub(f(Math.max(0, u - e), v));
    const dv = f(u, Math.min(1, v + e)).sub(f(u, Math.max(0, v - e)));
    P.push(f(u, v)); N.push(new THREE.Vector3().crossVectors(du, dv).normalize());
  }
  // outward = away from the x axis for most points: flip the parametric normal if it points in
  const mid = Math.floor(P.length / 2), pm = P[mid];
  const sgn = N[mid].dot(new THREE.Vector3(0, pm.y, pm.z)) < 0 ? -1 : 1;
  const W = nu + 1, n = P.length;
  /** @type {number[]} */ const pos = [], idx = [];
  for (const p of P) pos.push(p.x, p.y, p.z);
  for (let k = 0; k < n; k++) { const p = P[k], q = N[k]; pos.push(p.x - q.x * sgn * t, p.y - q.y * sgn * t, p.z - q.z * sgn * t); }
  const tri = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ c, /** @type {boolean} */ flip) => { if (flip) idx.push(a, c, b); else idx.push(a, b, c); };
  const out = sgn > 0;
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * W + i, b = a + 1, c = a + W + 1, d = a + W;
    tri(a, b, c, !out); tri(a, c, d, !out);          // outer skin
    tri(n + a, n + c, n + b, !out); tri(n + a, n + d, n + c, !out); // inner skin
  }
  // the border strips (own vertices: sharp rims)
  const border = [];
  for (let i = 0; i <= nu; i++) border.push(i);                    // v = 0
  for (let j = 1; j <= nv; j++) border.push(j * W + nu);           // u = 1
  for (let i = nu - 1; i >= 0; i--) border.push(nv * W + i);       // v = 1
  for (let j = nv - 1; j >= 1; j--) border.push(j * W);            // u = 0
  border.push(0);
  for (let k = 0; k < border.length - 1; k++) {
    const a = border[k], b = border[k + 1], base = pos.length / 3;
    for (const v of [a, b, n + b, n + a]) pos.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
    tri(base, base + 1, base + 2, out); tri(base, base + 2, base + 3, out);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Merge plates: position and normal only, non-indexed (so every part fits). @param {THREE.BufferGeometry[]} parts */
function merge(parts) {
  const list = parts.map(g => {
    const h = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(h.attributes)) if (k !== 'position' && k !== 'normal') h.deleteAttribute(k);
    return h;
  });
  return /** @type {THREE.BufferGeometry} */ (mergeGeometries(list, false));
}

/** a rivet head: a low dome. @param {number} r */
function rivetGeo(r = 0.24) {
  const g = new THREE.SphereGeometry(r, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2);
  g.scale(1, 1, 0.55);
  return g.toNonIndexed();
}
/** Put a rivet on a surface point with the given outward normal. @param {THREE.Vector3} p @param {THREE.Vector3} n @param {number} [r] */
function rivetAt(p, n, r) {
  const g = rivetGeo(r);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n.clone().normalize()));
  g.translate(p.x, p.y, p.z);
  return g;
}

/**
 * One lame round the x axis, from x = 0 to len: open underneath (±arc from the top), its radius
 * growing a little toward the trailing edge (a shingle over the next lame), a rolled edge at both
 * ends, a raised medial ridge on top, a muscle swell in the middle.
 * @param {{len: number, r0: number, r1: number, swell?: number, arcDeg?: number, flare?: number, ridge?: number, cusp?: number, seg: number, rivets?: number[]}} o
 * rivets: angles (deg from the top) for a rivet each, at mid-length
 */
function lame(o) {
  const arc = (o.arcDeg ?? 140) * Math.PI / 180;
  const flare = o.flare ?? 0.32, ridge = o.ridge ?? 0.3, sw = o.swell ?? 0;
  const rad = (/** @type {number} */ u, /** @type {number} */ phi) =>
    o.r0 + (o.r1 - o.r0) * u + flare * u * u + sw * Math.sin(Math.PI * u)
    + ridge * Math.exp(-((phi / 0.2) ** 2)) * (0.7 + 0.3 * Math.sin(Math.PI * u))
    // rolled edges: a bead at both ends of the plate
    + 0.11 * (Math.exp(-((u / 0.06) ** 2)) + 1.6 * Math.exp(-(((1 - u) / 0.07) ** 2)));
  const cusp = o.cusp ?? 1.1;
  const f = (/** @type {number} */ u, /** @type {number} */ v) => {
    const phi = (v * 2 - 1) * arc, r = rad(u, phi);
    // the trailing edge comes to a point at the ridge (a cusped lame, as on gothic arm harness): the
    // overlapping plates read as plates, not rings
    const c = cusp * u * Math.max(0, 1 - Math.abs(phi) / (arc * 0.85)) ** 1.6;
    return new THREE.Vector3(u * o.len + c, -Math.sin(phi) * r * ELLIPSE.y, Math.cos(phi) * r * ELLIPSE.z);
  };
  const parts = [shell(f, Math.max(6, Math.round(o.seg / 3)), o.seg, T)];
  for (const deg of o.rivets ?? []) {
    const phi = deg * Math.PI / 180, u = 0.45, p = f(u, (phi / arc + 1) / 2);
    parts.push(rivetAt(p, new THREE.Vector3(0, p.y, p.z)));
  }
  return merge(parts);
}

/** The couter: a domed cup facing +z (out at the elbow's point) with a fan each side. @param {number} seg */
function couter(seg) {
  const parts = [];
  // the cup: an ellipsoid cap with a rolled rim
  const cup = (/** @type {number} */ u, /** @type {number} */ v) => {
    const th = u * Math.PI * 0.5, ph = v * Math.PI * 2;
    const rim = 0.12 * Math.exp(-(((1 - u) / 0.08) ** 2));
    const r = 1 + rim / 2.6;
    return new THREE.Vector3(Math.sin(th) * Math.cos(ph) * 3.0 * r, Math.sin(th) * Math.sin(ph) * 2.7 * r, Math.cos(th) * 2.2 + 0.3);
  };
  parts.push(shell((u, v) => cup(Math.max(0.04, u), v), Math.round(seg / 3), seg, T));
  // a small boss on top
  const boss = new THREE.SphereGeometry(0.55, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2);
  boss.scale(1, 1, 0.6); boss.translate(0, 0, 2.45);
  parts.push(boss.toNonIndexed());
  // the fans: a heart-ish plate each side, swept back, with a rivet
  for (const s of [1, -1]) {
    const fan = (/** @type {number} */ u, /** @type {number} */ v) => {
      const a = (v * 2 - 1) * 1.25, rr = 0.6 + u * 2.8 * (0.85 + 0.15 * Math.cos(2 * a));
      const x = Math.sin(a) * rr, y = s * (2.4 + Math.cos(a) * rr * 0.9);
      return new THREE.Vector3(x, y, 1.0 - 0.25 * u * u + 0.18 * Math.cos(a) * u);
    };
    parts.push(shell(fan, 6, 14, T));
    parts.push(rivetAt(new THREE.Vector3(0, s * 3.4, 1.0), new THREE.Vector3(0, s * 0.3, 1)));
  }
  return merge(parts);
}

/** The pauldron (spaulder): a broad, low plate over the top of the shoulder (not a ball): a ridge
 * along the arm, sides that droop over the arm, a rolled rim and rivets; three lames, each wider than
 * the arm, step down the upper arm (+x) under it. @param {number} seg */
function pauldron(seg) {
  const parts = [];
  const a = 6.4, b = 6.2;
  const cap = (/** @type {number} */ u, /** @type {number} */ v) => {
    const rho = 0.03 + 0.97 * u, th = v * Math.PI * 2;
    const x = a * rho * Math.cos(th), y = b * rho * Math.sin(th);
    const side = Math.abs(Math.sin(th)) ** 1.4;
    const ridge = 0.42 * Math.exp(-((y / 0.75) ** 2)) * (1 - rho * rho * 0.5);
    const rim = 0.2 * Math.exp(-(((1 - u) / 0.06) ** 2));
    const z = 3.4 + 2.2 * (1 - rho * rho) - 3.6 * rho * rho * side + ridge + rim;
    return new THREE.Vector3(x + 1.2, y, z);
  };
  // (the cap faces up: shell() checks the facing against the axis, which works for this dome too)
  parts.push(shell(cap, Math.round(seg * 0.4), seg * 2, T));
  // rivets round the rim
  for (let k = 0; k < 6; k++) { const th = (k + 0.5) / 6, p = cap(0.86, th); parts.push(rivetAt(p, new THREE.Vector3(0, p.y * 0.3, 1), 0.3)); }
  // three lames below it, each wider than the arm, overlapping like shingles
  for (let i = 0; i < 3; i++) {
    const g = lame({ len: 2.4, r0: 4.6 - i * 0.3, r1: 4.35 - i * 0.3, arcDeg: 118 - i * 5, flare: 0.28, ridge: 0.36, cusp: 0.7, seg, rivets: i === 1 ? [-78, 78] : [] });
    g.translate(5.4 + i * 1.75, 0, -0.2 - i * 0.12);
    parts.push(g);
  }
  return merge(parts);
}

/** The arming sleeve under the plates: a unit tube along x (scaled to the segment's length). @param {number} r0 @param {number} r1 @param {number} seg */
function sleeve(r0, r1, seg) {
  const g = new THREE.CylinderGeometry(r1, r0, 1, seg, 6, true);
  g.rotateZ(-Math.PI / 2); g.translate(0.5, 0, 0);
  g.scale(1, ELLIPSE.y, ELLIPSE.z);
  return g;
}

/**
 * WP-05 item 99: the arm's end when the hand has gone on alone: a short flared cuff with a rolled lip
 * and a domed end plate closing it (no open tube, no stretched sleeve). Bone frame: x along the
 * forearm, the plate's lip at x = 0, the bell back to x = −3.2. @param {number} r the forearm's end radius @param {number} seg
 */
function cuffEnd(r, seg) {
  const R = r + 0.45;
  /** @type {[number, number][]} (radius, x) from the back of the bell to the centre of the end plate */
  const prof = [[R * 0.97, -3.2], [R * 1.0, -2.2], [R * 1.05, -0.9], [R * 1.13, -0.15], [R * 1.16, 0.12], [R * 1.08, 0.3], [R * 0.93, 0.18], [R * 0.7, 0.42], [R * 0.4, 0.62], [0.001, 0.7]];
  const g = new THREE.LatheGeometry(prof.map(([rr, x]) => new THREE.Vector2(rr, x)), seg * 2);
  g.rotateZ(-Math.PI / 2); // lathe axis y → x
  g.scale(1, ELLIPSE.y, ELLIPSE.z);
  const parts = [g.toNonIndexed()];
  for (let k = 0; k < 6; k++) { const a = (k + 0.5) / 6 * Math.PI * 2, p = new THREE.Vector3(-1.6, Math.sin(a) * R * 1.03 * ELLIPSE.y, Math.cos(a) * R * 1.03 * ELLIPSE.z); parts.push(rivetAt(p, new THREE.Vector3(0, p.y, p.z), 0.3)); }
  return merge(parts);
}

/**
 * One arm's parts, each in its bone's frame. @param {{lod?: number}} [o]
 * @returns {{steel: {bone: string, piece: string, geo: THREE.BufferGeometry}[], leather: {bone: string, geo: THREE.BufferGeometry}[]}}
 */
export function armParts(o = {}) {
  const seg = o.lod ? 14 : 24;
  /** @type {{bone: string, piece: string, geo: THREE.BufferGeometry}[]} */ const steel = [];
  const U = AR.upperPlates, F = AR.forePlates;
  const paul = pauldron(seg); paul.scale(BULK, BULK, BULK);
  steel.push({ bone: 'pauldron', piece: 'pauldron', geo: paul });
  for (let k = 0; k < U; k++) {
    const v0 = k / U, v1 = (k + 1) / U;
    const r = (/** @type {number} */ v) => AR.rUpper[0] + (AR.rUpper[1] - AR.rUpper[0]) * v;
    // the biceps: the middle plates swell most
    const sw = 0.3 * Math.sin(Math.PI * (k + 0.5) / U);
    steel.push({ bone: `upper${k}`, piece: 'upperArm', geo: lame({ len: UPPER_PLATE, r0: r(v0), r1: r(v1) - 0.05, swell: sw, arcDeg: 138, seg, rivets: [-118, 118] }) });
  }
  const cout = couter(seg); cout.scale(BULK, BULK, BULK);
  steel.push({ bone: 'elbow', piece: 'elbow', geo: cout });
  for (let k = 0; k < F; k++) {
    const v0 = k / F, v1 = (k + 1) / F;
    const r = (/** @type {number} */ v) => AR.rFore[0] + (AR.rFore[1] - AR.rFore[0]) * v;
    const sw = 0.16 * Math.sin(Math.PI * Math.min(1, (k + 0.5) / (F * 0.6)));
    // an off-centre rivet on each forearm lame (with the ridge it shows the twist)
    steel.push({ bone: `fore${k}`, piece: 'forearm', geo: lame({ len: FORE_PLATE, r0: r(v0), r1: r(v1) - 0.04, swell: sw, arcDeg: 132, flare: 0.24, seg, rivets: [-112, 112, 38] }) });
  }
  // WP-04 (re-check p2-16: "a thin bright line crosses your arm"): the couter is a hollow cup, and
  // nothing filled it: seen edge-on, its bright inner skin showed as a pale sliver across the arm.
  // A leather joint now fills the cup (the arming sleeve's elbow), just inside its inner skin.
  const joint = new THREE.SphereGeometry(1, seg, Math.max(6, seg >> 1));
  joint.scale(2.75 * BULK, 2.45 * BULK, 2.05 * BULK); joint.translate(0, 0, 0.12 * BULK);
  // WP-05 item 99: the arm's clean cuff (its own bone, collapsed while the hand is attached)
  steel.push({ bone: 'cuff', piece: 'forearm', geo: cuffEnd(AR.rFore[1], seg) });
  const leather = [
    { bone: 'upperCore', geo: sleeve(AR.rUpper[0] - 0.35, AR.rUpper[1] - 0.4, seg) },
    { bone: 'foreCore', geo: sleeve(AR.rFore[0] - 0.35, AR.rFore[1] - 0.4, seg) },
    { bone: 'elbow', geo: joint },
  ];
  return { steel, leather };
}

/**
 * Merge parts into one skinned geometry for `copies` arms (copy c's bones start at c × NB).
 * @param {{bone: string, piece?: string, geo: THREE.BufferGeometry}[]} parts @param {number} copies
 * @param {{pieceIndex?: (p: string) => number, colours?: boolean, slots?: boolean}} [o]
 */
export function skinnedGeometry(parts, copies, o = {}) {
  /** @type {THREE.BufferGeometry[]} */ const list = [];
  for (let c = 0; c < copies; c++) for (const p of parts) {
    const g = (p.geo.index ? p.geo.toNonIndexed() : p.geo.clone());
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const n = g.attributes.position.count, b = c * NB + ARM_BONES.indexOf(p.bone);
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { si[i * 4] = b; sw[i * 4] = 1; }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    if (o.pieceIndex) {
      const id = o.pieceIndex(p.piece ?? '');
      g.setAttribute('vcPiece', new THREE.BufferAttribute(new Uint8Array(n).fill(id), 1, false));
    }
    if (o.colours) g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    if (o.slots ?? o.colours) g.setAttribute('vcSlot', new THREE.BufferAttribute(new Uint8Array(n).fill(c), 1, false));
    list.push(g);
  }
  const m = /** @type {THREE.BufferGeometry} */ (mergeGeometries(list, false));
  for (const g of list) g.dispose();
  if (o.colours) {
    // which vertex range is which copy and piece (for recolouring)
    /** @type {{copy: number, piece: string, start: number, count: number}[]} */ const ranges = [];
    let at = 0;
    for (let c = 0; c < copies; c++) for (const p of parts) {
      const n = (p.geo.index ? p.geo.index.count : p.geo.attributes.position.count);
      ranges.push({ copy: c, piece: p.piece ?? '', start: at, count: n }); at += n;
    }
    m.userData.ranges = ranges;
  }
  m.computeBoundingSphere();
  return m;
}

/**
 * A skeleton of `copies` arms under `root`: every bone a direct child of root, at identity when
 * bound (so the geometry, written in bone space, is the bind pose).
 * @param {THREE.Object3D} root @param {number} copies
 */
export function armSkeleton(root, copies) {
  /** @type {THREE.Bone[]} */ const bones = [];
  for (let c = 0; c < copies; c++) for (const n of ARM_BONES) { const b = new THREE.Bone(); b.name = `arm${copies > 1 ? c : ''}-${n}`; root.add(b); bones.push(b); }
  root.updateMatrixWorld(true);
  return new THREE.Skeleton(bones);
}

export { ARM_PIECES };
