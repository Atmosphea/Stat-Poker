// @ts-check
/**
 * WP-08 geometry kernel: one armour plate = a thin curved shell plus a rolled edge.
 *
 * A plate is described by its mid-surface `pos(u, v)` (u, v in 0…1, plate-local cm). The kernel
 * builds:
 *   - the outer and inner skins (thickness `t`), with analytic smooth normals, so no facet
 *     shows however close the camera gets;
 *   - the **rolled edge**: a round bead of radius `rb` swept along the whole outline. Its inner
 *     side is flush with the inner skin, so it stands proud of the outer skin by 2·rb − t, the
 *     detail that makes real armour catch light;
 *   - collision samples (mid-surface points, normals and the solid's extent along the normal)
 *     for the "no plate passes through another" check (src/gauntlet/collide.js).
 *
 * Corners of the (u, v) domain are pulled in a little (`round`), so outlines have soft corners
 * and the bead turns smoothly instead of kinking.
 *
 * Helpers build the three shapes the gauntlet needs: lathe shells (vambrace, cuff, finger lames,
 * tip caps: any profile around the local x axis, over any arc), ellipsoid zones (wrist lames,
 * which slide over each other about the wrist pivot) and height fields (knuckle plate, guard).
 */
import * as THREE from 'three';
import { addPatch } from '../materials/patch.js';
import { GAUNTLET_PIECES, BRIGHTNESS } from '../../../shared/config.js';
import B4 from '../../config/b4.js';
import G2 from '../../config/r2g.js';
import { SEGMENT_PIECES, ARM_PIECES, colourOf } from './pieces.js';

const TAU = Math.PI * 2;

/**
 * @typedef {object} PlateSamples
 * @property {Float32Array} p        mid-surface points (xyz × n), plate-local
 * @property {Float32Array} n        unit normals (outward)
 * @property {Uint8Array} edge       1 where the sample lies on the outline (the bead's reach)
 * @property {number} lo             solid extent along the normal: from lo …
 * @property {number} hi             … to hi (interior samples)
 * @property {number} hiEdge         … to hiEdge at the outline (the bead)
 * @property {number} spacing        largest distance between neighbouring samples
 * @property {number} reach          how far past an edge sample the solid reaches (the bead)
 */

/**
 * @typedef {object} PlateSpec
 * @property {(u: number, v: number, out: THREE.Vector3) => THREE.Vector3} pos  mid-surface
 * @property {(p: THREE.Vector3, out: THREE.Vector3) => THREE.Vector3} [ref]  roughly outward at p (orients the normals)
 * @property {number} segU
 * @property {number} segV
 * @property {number} t           shell thickness (cm)
 * @property {number} rb          rolled-edge bead radius (cm); 0 = no bead
 * @property {number} [beadSides] tube sides of the bead
 * @property {boolean} [closedU]  u wraps around (full rings): only the v = 0 and v = 1 edges get a bead
 * @property {number} [round]     corner rounding 0…0.3
 * @property {[number, number]} [uvScale]  cm per texture unit (dents, scratches)
 * @property {number} [sampleU]   collision samples across u
 * @property {number} [sampleV]   collision samples across v
 */

const _p = new THREE.Vector3(), _q = new THREE.Vector3(), _du = new THREE.Vector3(), _dv = new THREE.Vector3();
const _n = new THREE.Vector3(), _r = new THREE.Vector3();

/** Pull the domain's corners in (soft outline corners). */
function mapUV(/** @type {number} */ u, /** @type {number} */ v, /** @type {number} */ k, /** @type {boolean} */ closedU) {
  if (!k) return [u, v];
  const x = 2 * u - 1, y = 2 * v - 1;
  const ax = Math.abs(x) ** 6, ay = Math.abs(y) ** 6;
  const xs = closedU ? x : x * (1 - k * ay);
  const ys = closedU ? y : y * (1 - k * ax);
  return [(xs + 1) / 2, (ys + 1) / 2];
}

/**
 * A sampler with analytic-quality normals (central differences on the analytic surface).
 * @param {PlateSpec} o
 */
export function surfaceOf(o) {
  const h = 1e-4;
  const k = o.round ?? 0.12;
  let sign = 1;
  /** @param {number} u @param {number} v @param {THREE.Vector3} p @param {THREE.Vector3} n */
  function at(u, v, p, n) {
    const [mu, mv] = mapUV(u, v, k, !!o.closedU);
    o.pos(mu, mv, p);
    o.pos(mu + h, mv, _du); o.pos(mu - h, mv, _q); _du.sub(_q);
    o.pos(mu, mv + h, _dv); o.pos(mu, mv - h, _q); _dv.sub(_q);
    n.crossVectors(_du, _dv);
    if (n.lengthSq() < 1e-20) {
      // degenerate (a pole): nudge inward
      o.pos(mu + 2 * h * (mu < 0.5 ? 1 : -1), mv + 2 * h * (mv < 0.5 ? 1 : -1), _q);
      return at(Math.min(1, Math.max(0, u + (u < 0.5 ? 0.002 : -0.002))), Math.min(1, Math.max(0, v + (v < 0.5 ? 0.002 : -0.002))), p, n);
    }
    n.normalize().multiplyScalar(sign);
    return p;
  }
  // orient: compare with the reference direction at the centre
  at(0.5, 0.5, _p, _n);
  const ref = o.ref ? o.ref(_p, _r) : _r.set(0, 0, 1);
  if (_n.dot(ref) < 0) sign = -1;
  return { at, mapUV: (/** @type {number} */ u, /** @type {number} */ v) => mapUV(u, v, k, !!o.closedU) };
}

/**
 * Build one plate.
 * @param {PlateSpec} o
 * @returns {{ geometry: THREE.BufferGeometry, samples: PlateSamples, at: (u: number, v: number, p: THREE.Vector3, n: THREE.Vector3) => THREE.Vector3 }}
 */
export function buildPlate(o) {
  const S = surfaceOf(o);
  const segU = Math.max(1, Math.round(o.segU)), segV = Math.max(1, Math.round(o.segV));
  const t = o.t, rb = o.rb;
  const sides = o.beadSides ?? 10;
  /** @type {number[]} */ const pos = [];
  /** @type {number[]} */ const nor = [];
  /** @type {number[]} */ const uvs = [];
  /** @type {number[]} */ const idx = [];
  const [cmU, cmV] = o.uvScale ?? [10, 10];
  // approximate physical lengths for texture coordinates
  const p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), n0 = new THREE.Vector3();
  let lenU = 0, lenV = 0;
  for (let i = 0; i < 16; i++) {
    S.at(i / 16, 0.5, p0, n0); S.at((i + 1) / 16, 0.5, p1, n0); lenU += p0.distanceTo(p1);
    S.at(0.5, i / 16, p0, n0); S.at(0.5, (i + 1) / 16, p1, n0); lenV += p0.distanceTo(p1);
  }

  // ── skins ──────────────────────────────────────────────────────────────────────────────
  const gridP = new THREE.Vector3(), gridN = new THREE.Vector3();
  for (const side of [1, -1]) {
    const base = pos.length / 3;
    for (let j = 0; j <= segV; j++) {
      for (let i = 0; i <= segU; i++) {
        const u = i / segU, v = j / segV;
        S.at(u, v, gridP, gridN);
        pos.push(gridP.x + gridN.x * side * t / 2, gridP.y + gridN.y * side * t / 2, gridP.z + gridN.z * side * t / 2);
        nor.push(gridN.x * side, gridN.y * side, gridN.z * side);
        uvs.push(u * lenU / cmU, v * lenV / cmV);
      }
    }
    for (let j = 0; j < segV; j++) {
      for (let i = 0; i < segU; i++) {
        const a = base + j * (segU + 1) + i, b = a + 1, c = a + segU + 1, d = c + 1;
        // the outer skin's normal is +(du × dv)·sign; winding follows it
        if (side > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
      }
    }
  }
  // the normals were oriented to `sign`; the winding above assumes du × dv points outward.
  // If the sampler flipped (sign −1), flip every triangle.
  {
    S.at(0.5, 0.5, p0, n0);
    const pa = new THREE.Vector3(), pb = new THREE.Vector3(), pc = new THREE.Vector3(), nn = new THREE.Vector3();
    S.at(0.5, 0.5, pa, nn); S.at(0.5 + 1e-3, 0.5, pb, nn); S.at(0.5, 0.5 + 1e-3, pc, nn);
    const face = pb.sub(pa).cross(pc.sub(pa));
    if (face.dot(n0) < 0) for (let i = 0; i < idx.length; i += 3) { const tmp = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = tmp; }
  }

  // ── rolled edge ────────────────────────────────────────────────────────────────────────
  if (rb > 0) {
    /** @type {[number, number][][]} */
    const loops = [];
    if (o.closedU) {
      for (const v of [0, 1]) {
        const L = [];
        for (let i = 0; i < segU; i++) L.push(/** @type {[number, number]} */ ([i / segU, v]));
        loops.push(L);
      }
    } else {
      const L = [];
      const nu = segU, nv = segV;
      for (let i = 0; i < nu; i++) L.push(/** @type {[number, number]} */ ([i / nu, 0]));
      for (let j = 0; j < nv; j++) L.push(/** @type {[number, number]} */ ([1, j / nv]));
      for (let i = nu; i > 0; i--) L.push(/** @type {[number, number]} */ ([i / nu, 1]));
      for (let j = nv; j > 0; j--) L.push(/** @type {[number, number]} */ ([0, j / nv]));
      loops.push(L);
    }
    const cP = new THREE.Vector3(), cN = new THREE.Vector3(), T = new THREE.Vector3(), B = new THREE.Vector3();
    const pPrev = new THREE.Vector3(), pNext = new THREE.Vector3(), tmpN = new THREE.Vector3(), mid = new THREE.Vector3();
    S.at(0.5, 0.5, mid, tmpN);
    for (const L of loops) {
      const n = L.length;
      const base = pos.length / 3;
      let along = 0;
      const last = new THREE.Vector3();
      for (let k = 0; k <= n; k++) {
        const [u, v] = L[k % n];
        const [up, vp] = L[(k - 1 + n) % n];
        const [un, vn] = L[(k + 1) % n];
        S.at(u, v, cP, cN);
        S.at(up, vp, pPrev, tmpN); S.at(un, vn, pNext, tmpN);
        T.subVectors(pNext, pPrev).normalize();
        B.crossVectors(T, cN).normalize();
        // B points away from the plate (outward in the surface)
        const inward = o.closedU ? (v < 0.5 ? 1 : -1) : 0;
        if (o.closedU) {
          S.at(u, v < 0.5 ? 0.1 : 0.9, pPrev, tmpN);
          if (B.dot(pPrev.sub(cP)) > 0) B.negate();
        } else if (B.dot(_q.subVectors(cP, mid)) < 0) B.negate();
        void inward;
        if (k > 0) along += cP.distanceTo(last);
        last.copy(cP);
        const off = rb - t / 2;
        for (let s = 0; s <= sides; s++) {
          const a = (s / sides) * TAU;
          const ca = Math.cos(a), sa = Math.sin(a);
          const nx = cN.x * ca + B.x * sa, ny = cN.y * ca + B.y * sa, nz = cN.z * ca + B.z * sa;
          pos.push(cP.x + cN.x * off + nx * rb, cP.y + cN.y * off + ny * rb, cP.z + cN.z * off + nz * rb);
          nor.push(nx, ny, nz);
          uvs.push(along / cmU, s / sides * 0.05);
        }
      }
      for (let k = 0; k < n; k++) {
        for (let s = 0; s < sides; s++) {
          const a = base + k * (sides + 1) + s, b = a + 1, c = a + sides + 1, d = c + 1;
          // tube winding: normal (cN cos + B sin) outward; T × ... choose by test below
          idx.push(a, c, b, b, c, d);
        }
      }
      // fix the tube winding if it faces inward (check the first quad)
      const ia = base, ib = base + 1, ic = base + sides + 1;
      const A = new THREE.Vector3(pos[ia * 3], pos[ia * 3 + 1], pos[ia * 3 + 2]);
      const Bv = new THREE.Vector3(pos[ib * 3], pos[ib * 3 + 1], pos[ib * 3 + 2]);
      const C = new THREE.Vector3(pos[ic * 3], pos[ic * 3 + 1], pos[ic * 3 + 2]);
      const f = C.sub(A).cross(Bv.sub(A));
      const nA = new THREE.Vector3(nor[ia * 3], nor[ia * 3 + 1], nor[ia * 3 + 2]);
      if (f.dot(nA) < 0) {
        const start = idx.length - n * sides * 6;
        for (let i = start; i < idx.length; i += 3) { const tmp = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = tmp; }
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(idx);
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();

  return { geometry, samples: samplesOf(S, o), at: S.at };
}

/**
 * Collision samples on the mid-surface.
 * @param {ReturnType<typeof surfaceOf>} S @param {PlateSpec} o
 * @returns {PlateSamples}
 */
function samplesOf(S, o) {
  const nu = o.sampleU ?? Math.max(6, Math.round(o.segU / 3));
  const nv = o.sampleV ?? Math.max(4, Math.round(o.segV / 2));
  const p = new Float32Array((nu + 1) * (nv + 1) * 3), n = new Float32Array(p.length);
  const edge = new Uint8Array((nu + 1) * (nv + 1));
  const P = new THREE.Vector3(), N = new THREE.Vector3();
  let k = 0, spacing = 0;
  const prevRow = [];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      S.at(i / nu, j / nv, P, N);
      p.set([P.x, P.y, P.z], k * 3); n.set([N.x, N.y, N.z], k * 3);
      edge[k] = (j === 0 || j === nv || (!o.closedU && (i === 0 || i === nu))) ? 1 : 0;
      if (i > 0) spacing = Math.max(spacing, Math.hypot(P.x - p[(k - 1) * 3], P.y - p[(k - 1) * 3 + 1], P.z - p[(k - 1) * 3 + 2]));
      if (j > 0) spacing = Math.max(spacing, Math.hypot(P.x - prevRow[i * 3], P.y - prevRow[i * 3 + 1], P.z - prevRow[i * 3 + 2]));
      k++;
    }
    for (let i = 0; i <= nu; i++) { prevRow[i * 3] = p[(j * (nu + 1) + i) * 3]; prevRow[i * 3 + 1] = p[(j * (nu + 1) + i) * 3 + 1]; prevRow[i * 3 + 2] = p[(j * (nu + 1) + i) * 3 + 2]; }
  }
  return { p, n, edge, lo: -o.t / 2, hi: o.t / 2, hiEdge: Math.max(o.t / 2, 2 * o.rb - o.t / 2), spacing, reach: o.rb };
}

// ── Shape helpers ────────────────────────────────────────────────────────────────────────

/**
 * Lathe shell around the local x axis: profile (x, r) over v, angle φ over u. φ = 0 is +z (the
 * back of the hand / top), positive φ turns toward −y. Elliptic sections via ey, ez.
 * @param {{ prof: (v: number) => [number, number], phi0: number, phi1: number, ey?: number, ez?: number, cy?: number, cz?: number }} s
 */
export function lathe(s) {
  const ey = s.ey ?? 1, ez = s.ez ?? 1, cy = s.cy ?? 0, cz = s.cz ?? 0;
  return {
    pos(/** @type {number} */ u, /** @type {number} */ v, /** @type {THREE.Vector3} */ out) {
      const [x, r] = s.prof(v);
      const f = s.phi0 + (s.phi1 - s.phi0) * u;
      return out.set(x, cy - r * ey * Math.sin(f), cz + r * ez * Math.cos(f));
    },
    ref(/** @type {THREE.Vector3} */ p, /** @type {THREE.Vector3} */ out) { return out.set(0, p.y - cy, p.z - cz); },
  };
}

/**
 * Ellipsoid zone about the origin (wrist lames): latitude θ over v (from +z toward +x), longitude
 * φ over u (around x, 0 = top).
 * @param {{ a: number, b: number, c: number, th0: number, th1: number, phi0: number, phi1: number }} s
 */
export function zone(s) {
  return {
    pos(/** @type {number} */ u, /** @type {number} */ v, /** @type {THREE.Vector3} */ out) {
      const th = s.th0 + (s.th1 - s.th0) * v, f = s.phi0 + (s.phi1 - s.phi0) * u;
      return out.set(s.a * Math.sin(th), -s.b * Math.cos(th) * Math.sin(f), s.c * Math.cos(th) * Math.cos(f));
    },
    ref(/** @type {THREE.Vector3} */ p, /** @type {THREE.Vector3} */ out) { return out.copy(p); },
  };
}

/**
 * Height field over a quad in x/y (u along x, v along y), with z = h(x, y).
 * @param {{ x0: number, x1: number, y0: (x: number) => number, y1: (x: number) => number, h: (x: number, y: number) => number }} s
 */
export function heightField(s) {
  return {
    pos(/** @type {number} */ u, /** @type {number} */ v, /** @type {THREE.Vector3} */ out) {
      const x = s.x0 + (s.x1 - s.x0) * u;
      const y = s.y0(x) + (s.y1(x) - s.y0(x)) * v;
      return out.set(x, y, s.h(x, y));
    },
    ref(/** @type {THREE.Vector3} */ _p, /** @type {THREE.Vector3} */ out) { return out.set(0, 0, 1); },
  };
}

/** Collision samples for a surface without building its mesh (the extruded back plate). @param {PlateSpec} o */
export function plateSamples(o) { return samplesOf(surfaceOf(o), o); }

/** Smoothstep. */
export const smooth = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ── Stat Poker: per-piece colours (lane B4, stage 4) ─────────────────────────────────────
/*
 * the owner, table.md "Inkwell": 14 pieces, each {h: hue 0–360, b: brightness 0.35–1.6}. Colour tints
 * the base colour (and the sheen, on leather) only; roughness, anisotropy and clearcoat are never
 * touched, so the steel still reads as polished steel.
 *
 *   tint      linear RGB: mix(base, luma(base) × hue, s) × b, where hue is the pure hue scaled to
 *             luma 1 and s ramps from 0 at h = 0 (the untinted, Valheim-build look) to the
 *             material's strength over config b4.tint.neutralDeg. {h: 0, b: 1} is exactly the
 *             base colour, so default colours match the Valheim build pixel for pixel.
 *   steel     every steel mesh carries a `vcPiece` vertex attribute (1 + its index in STEEL_PIECES;
 *             0 = untagged = untinted). The table merges the plates on each bone into one mesh
 *             (index.js mergePlates), so pieces can't be separate materials without more draw
 *             calls; instead the steel material reads its tint from a small float texture,
 *             one row per seat (texel = piece), so every gauntlet shares one program.
 *   remote    other seats' plates are drawn instanced (client/table/others.js, one InstancedMesh
 *             per plate for every remote hand). The same texture serves them: `uVcInstSeat[k]`
 *             says which seat instance k is, set just before each render (`syncInstanceSeats`).
 *   others    leather (+ its sheen), rivets and the ember socket (its glow) are one piece each, on
 *             their own material: tinted on the CPU.
 *   glow      `setPieceGlow(model, piece, k)`: the inkwell's hover glow (emissive), per piece.
 */

/** B4 deletes the contract test's pending marker: the colours are real. */
export const COLOURS_REAL = true;

/** Pieces drawn with the steel material, in `vcPiece` order (1-based in the attribute). The
 * buckle and the vambrace hinge are fittings, coloured with the rivets. */
export const STEEL_PIECES = Object.freeze(['vambrace', 'cuff', 'wristLames', 'backPlate', 'knucklePlate', 'thumb', 'index', 'middle', 'ring', 'little', 'tipCap', 'rivets',
  // WP-02 lane G (items 84, 86): every finger segment and every arm piece has its own column
  ...SEGMENT_PIECES, ...ARM_PIECES]);
/**
 * Texture columns: 0 = untinted, then STEEL_PIECES. Rows: seats 0–7, then row 8 = this client's own hand.
 * Column 0's alpha is that row's spotlight glint (WP-02 item 85: 0 = none; a uniform's worth of cost).
 */
const COLS = STEEL_PIECES.length + 1, ROWS = 9, OWN_ROW = 8;

/**
 * The piece a gauntlet mesh belongs to, from its name (model.js names). The index finger's tip
 * cap (the hinged one over the ember socket) is the "tip cap"; the other fingers' caps belong to
 * their finger.
 * @param {string} name @returns {string | null}
 */
export function pieceOfMesh(name) {
  const n = name.replace(/^plate-/, '');
  if (n === 'indexCap') return 'tipCap';
  // WP-02 lane G (item 84): finger plates belong to their segment (thumb: base = bone 1 and its guard, tip = bones 2–3)
  if (/^thumb(1|Guard)/.test(n)) return 'thumb1';
  if (/^thumb/.test(n)) return 'thumb2';
  for (const f of ['index', 'middle', 'ring', 'little']) if (n.startsWith(f)) { const m = /^[a-z]+([123])/.exec(n); return m ? f + m[1] : f + '3'; }
  if (/^arm-(pauldron|upperArm|elbow|forearm)/.test(n)) return n.slice(4).replace(/[^A-Za-z].*$/, '');
  if (n === 'backPlate' || n === 'backShell') return 'backPlate';
  if (n === 'knuckles') return 'knucklePlate';
  if (/^wristLame/.test(n)) return 'wristLames';
  if (n === 'cuff') return 'cuff';
  if (/^vambrace(Top|Under|End)$/.test(n)) return 'vambrace';
  if (/^(hinge-knuckle|buckle-bar|rivets-)/.test(n)) return 'rivets';
  if (n === 'leather' || n === 'strap') return 'leather';
  if (n === 'ember-socket') return 'emberSocket';
  return null;
}

const _hue = new THREE.Color();
/** Rec. 709 luma of a linear colour. @param {THREE.Color} c */
const luma = c => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

/**
 * Is this the plain-steel colour (no tint)? WP-02 wave 2b (audit row 21, "hue 0 is red"): only the
 * exact default {h: 0, b: 1} (or no colour) means "no colour"; every other value is a real tint,
 * hue 0 being red at full strength. The inkwell never stores a chosen colour exactly on it (it
 * nudges such a pick to h 0.01). Stand-in until the wire can say "untinted" itself (requests/wp02-g.md).
 * @param {{h: number, b: number} | null | undefined} c
 */
export const isPlain = c => !c || (+c.h === 0 && +c.b === BRIGHTNESS.default);

/**
 * Tint a linear base colour. Pure (unit-tested): {h: 0, b: 1} returns the base exactly.
 * @param {THREE.Color} base @param {{h: number, b: number} | null | undefined} c @param {number} strength 0…1
 * @param {THREE.Color} out @returns {THREE.Color}
 */
export function tintColour(base, c, strength, out) {
  if (isPlain(c)) return out.copy(base);
  const h = ((((+(/** @type {any} */ (c).h) || 0) % 360) + 360) % 360);
  const b = Math.min(BRIGHTNESS.max, Math.max(BRIGHTNESS.min, Number.isFinite(+c.b) ? +c.b : 1));
  // (wave 1 faded the colour in over b4.tint.neutralDeg either side of hue 0; row 21: no more)
  const s = strength;
  _hue.setHSL(h / 360, 1, 0.5, THREE.SRGBColorSpace); // stored linear (three's working space)
  // the hue at the base's luma, but never past full reflectance in any channel (pure blue's luma is tiny)
  const y = Math.min(luma(base) / Math.max(1e-4, luma(_hue)), 1 / Math.max(1e-4, _hue.r, _hue.g, _hue.b));
  out.setRGB(base.r + (y * _hue.r - base.r) * s, base.g + (y * _hue.g - base.g) * s, base.b + (y * _hue.b - base.b) * s);
  return out.multiplyScalar(b);
}

/** The per-seat tint texture (13 × 9 texels, RGBA float: 1.9 KB) shared by every steel material. */
const seatData = new Float32Array(COLS * ROWS * 4).fill(1);
// WP-02 item 85: no glint anywhere until a spotlight is on (column 0's alpha per row)
for (let r = 0; r < ROWS; r++) seatData[r * COLS * 4 + 3] = 0;
export const seatTints = new THREE.DataTexture(seatData, COLS, ROWS, THREE.RGBAFormat, THREE.FloatType);
seatTints.name = 'b4:seatTints';
seatTints.needsUpdate = true;
/** instance k of a remote InstancedMesh → its seat (others.js draws visible remote hands in order) */
const instSeat = { value: new Array(8).fill(OWN_ROW) };
/** WP-02 item 85: the glint's shared uniforms (time for the shimmer; the light comes from straight above). */
export const glintUniforms = { uVcTime: { value: 0 }, uVcGlintDir: { value: new THREE.Vector3(0.15, -0.35, 1).normalize() }, uVcGlintK: { value: G2.glint.strength }, uVcGlintPow: { value: G2.glint.power } };
const ONE = new THREE.Color(1, 1, 1), _t = new THREE.Color();

const PATCH_KEY = 'vcPieceTint';
/** @param {THREE.Material} m @param {number} row */
function patchSteel(m, row) {
  const list = /** @type {any[]} */ (m.userData.vcPatches ?? []);
  const have = list.find(p => p.key === PATCH_KEY);
  if (have) { have.uniforms.uVcRow.value = row; return have.uniforms; }
  const uniforms = {
    uVcTints: { value: seatTints }, uVcRow: { value: row }, uVcInstSeat: instSeat,
    uVcGlowPiece: { value: -1 }, uVcGlow: { value: new THREE.Color(0, 0, 0) },
    ...glintUniforms,
  };
  addPatch(m, {
    key: PATCH_KEY, uniforms,
    vertexHead: 'attribute float vcPiece; varying float vVcPiece; varying float vVcRow; uniform float uVcRow; uniform float uVcInstSeat[8];',
    // instanced (remote hands): the row is that instance's seat, and others.js's own instance tint gives way to it
    vertexBody: `vVcPiece = vcPiece;
#ifdef USE_INSTANCING
  vVcRow = uVcInstSeat[gl_InstanceID < 8 ? gl_InstanceID : 7];
  #ifdef USE_INSTANCING_COLOR
  vColor *= 0.0; vColor += 1.0; // vec3 or vec4, whichever three declares
  #endif
#else
  vVcRow = uVcRow;
#endif`,
    fragmentHead: 'uniform sampler2D uVcTints; uniform float uVcGlowPiece; uniform vec3 uVcGlow; varying float vVcPiece; varying float vVcRow; uniform float uVcTime; uniform vec3 uVcGlintDir; uniform float uVcGlintK; uniform float uVcGlintPow;',
    afterMap: 'diffuseColor.rgb *= texelFetch(uVcTints, ivec2(int(vVcPiece + 0.5), int(vVcRow + 0.5)), 0).rgb;',
    // WP-02 item 85: a sharp, shimmering specular glint, only where this row's spotlight is on (alpha of column 0)
    afterEmissive: `totalEmissiveRadiance += uVcGlow * (1.0 - step(0.5, abs(vVcPiece - uVcGlowPiece)));
  float vcGl = texelFetch(uVcTints, ivec2(0, int(vVcRow + 0.5)), 0).a;
  if (vcGl > 0.001) {
    vec3 vcV = normalize(vViewPosition);
    vec3 vcL = normalize((viewMatrix * vec4(uVcGlintDir, 0.0)).xyz);
    float vcS = pow(max(dot(normal, normalize(vcL + vcV)), 0.0), uVcGlintPow);
    float vcF = 0.55 + 0.45 * sin(uVcTime * ${(2 * Math.PI * G2.glint.flickerHz).toFixed(4)} + dot(vViewPosition, vec3(0.37, 0.53, 0.29)));
    totalEmissiveRadiance += vec3(1.0, 0.95, 0.84) * vcGl * vcS * vcF * uVcGlintK;
  }`,
  });
  return uniforms;
}

/** @param {any} model */
const steelOf = model => model?.plates?.[0]?.mesh?.material ?? null;
/** @param {THREE.BufferGeometry} g */
const sigOf = g => Object.keys(g.attributes).filter(k => k !== 'vcPiece').sort().join(',') + (g.index ? ':i' : ':n');

/** @param {THREE.BufferGeometry} g @param {(i: number) => number} pieceAt */
function setPieceAttr(g, pieceAt) {
  // one byte a vertex (GPU budget): read as a float in the shader
  const n = g.attributes.position.count, a = new Uint8Array(n);
  for (let i = 0; i < n; i++) a[i] = pieceAt(i);
  g.setAttribute('vcPiece', new THREE.BufferAttribute(a, 1, false));
}
const steelIndex = (/** @type {string|null} */ p) => (p ? STEEL_PIECES.indexOf(p) + 1 : 0);

/**
 * Give every steel mesh of a model its `vcPiece` attribute, merged plates included (index.js
 * merges a bone's steel plates, in steelMeshes order, into `plates-<bone>`). Idempotent; returns
 * the number of geometries tagged.
 * @param {any} model
 */
export function tagPieces(model) {
  const steel = steelOf(model);
  if (!steel) return 0;
  let tagged = 0;
  /** @type {any[]} */ const all = [];
  model.root.traverse((/** @type {any} */ o) => { if (o.isMesh && o.material === steel && o.geometry) all.push(o); });
  // merged plates first; the plates they were merged from are never drawn, so they stay untagged
  /** @type {Set<any>} */ const sources = new Set();
  for (const m of all) {
    if (!m.name.startsWith('plates-')) continue;
    const g = m.geometry;
    const list = model.steelMeshes.filter((/** @type {any} */ x) => x.parent === m.parent && x.material === steel && !x.isInstancedMesh && x !== m && sigOf(x.geometry) === sigOf(g));
    for (const x of list) sources.add(x);
    if (g.attributes.vcPiece) continue;
    const counts = list.map((/** @type {any} */ x) => x.geometry.attributes.position.count);
    if (counts.reduce((p, c) => p + c, 0) === g.attributes.position.count) {
      const ends = []; let acc = 0;
      for (const c of counts) ends.push(acc += c);
      const ids = list.map((/** @type {any} */ x) => steelIndex(pieceOfMesh(x.name)));
      let k = 0;
      setPieceAttr(g, i => { while (i >= ends[k]) k++; return ids[k]; });
    } else {
      const id = steelIndex(pieceOfMesh(list[0]?.name ?? ''));
      setPieceAttr(g, () => id);
    }
    tagged++;
  }
  for (const m of all) {
    if (m.name.startsWith('plates-') || sources.has(m) || m.geometry.attributes.vcPiece) continue;
    const id = steelIndex(pieceOfMesh(m.name));
    setPieceAttr(m.geometry, () => id);
    tagged++;
  }
  // the table swaps LODs by rebuilding plates and merging again: tag the new geometry right after
  if (!model.__vcLodWrapped && typeof model.setLOD === 'function') {
    const setLOD = model.setLOD;
    model.setLOD = (/** @type {number} */ l) => { const r = setLOD(l); queueMicrotask(() => tagPieces(model)); return r; };
    model.__vcLodWrapped = true;
  }
  return tagged;
}

/** The seat a model belongs to (remote roots are named gauntlet-remote-<seat>), or null for yours. @param {any} model */
function remoteSeat(model) {
  const m = /^gauntlet-remote-(\d+)$/.exec(model?.root?.name ?? '');
  return m ? +m[1] : null;
}

/** @param {THREE.Material & {color?: THREE.Color}} m */
function baseOf(m, /** @type {string} */ key = 'color') {
  const ud = m.userData;
  const k = 'vcBase_' + key;
  if (!ud[k]) ud[k] = /** @type {any} */ (m)[key].clone();
  return /** @type {THREE.Color} */ (ud[k]);
}

/**
 * Colour one gauntlet, piece by piece. Called by index.js `setColours(seat, colours)` for every
 * gauntlet of that seat.
 * @param {any} model  buildGauntlet()'s result
 * @param {Record<string, {h: number, b: number}> | null} colours  the 14 pieces of shared/config.js GAUNTLET_PIECES
 */
export function applyColours(model, colours) {
  const steel = steelOf(model);
  if (!steel) return;
  const T = B4.tint;
  tagPieces(model);
  const seat = remoteSeat(model);
  const row = seat === null ? OWN_ROW : seat;
  patchSteel(steel, row);
  // steel pieces: tint factors relative to the steel's own base colour
  const base = baseOf(steel);
  for (let i = 0; i < STEEL_PIECES.length; i++) {
    const c = colourOf(colours, STEEL_PIECES[i]);
    tintColour(base, c, T.steel, _t);
    const o = (row * COLS + i + 1) * 4;
    seatData[o] = _t.r / Math.max(1e-4, base.r); seatData[o + 1] = _t.g / Math.max(1e-4, base.g); seatData[o + 2] = _t.b / Math.max(1e-4, base.b);
  }
  seatTints.needsUpdate = true;
  // one-material pieces, on the CPU
  const leather = model.leather?.material;
  if (leather) {
    tintColour(baseOf(leather), colours?.leather, T.leather, leather.color);
    if (leather.sheenColor) tintColour(baseOf(leather, 'sheenColor'), colours?.leather, T.leather, leather.sheenColor);
  }
  const rivet = model.rivetMeshes?.[0]?.material;
  if (rivet) tintColour(baseOf(rivet), colours?.rivets, T.rivets, rivet.color);
  const socket = model.socket?.material;
  if (socket) {
    tintColour(baseOf(socket), colours?.emberSocket, T.socket, socket.color);
    if (socket.emissive) tintColour(baseOf(socket, 'emissive'), colours?.emberSocket, T.socket, socket.emissive);
  }
  model.__vcColours = colours;
}

/**
 * The inkwell's hover glow on one piece (null = none). @param {any} model @param {string|null} piece @param {number} k 0…1
 */
export function setPieceGlow(model, piece, k) {
  const steel = steelOf(model);
  if (!steel) return;
  const T = B4.tint;
  const u = patchSteel(steel, remoteSeat(model) ?? OWN_ROW);
  const id = piece ? STEEL_PIECES.indexOf(piece) : -1;
  u.uVcGlowPiece.value = id >= 0 && k > 0 ? id + 1 : -1;
  u.uVcGlow.value.setRGB(T.glow[0], T.glow[1], T.glow[2]).multiplyScalar(T.glowStrength * k);
  /** @type {[any, string][]} */
  const single = [[model.leather?.material, 'leather'], [model.rivetMeshes?.[0]?.material, 'rivets']];
  for (const [m, p] of single) {
    if (!m?.emissive) continue;
    if (!m.userData.vcBase_emissive) m.userData.vcBase_emissive = m.emissive.clone();
    m.emissive.copy(m.userData.vcBase_emissive);
    if (p === piece && k > 0) m.emissive.add(_t.setRGB(T.glow[0], T.glow[1], T.glow[2]).multiplyScalar(T.glowStrength * k));
  }
  const socket = model.socket?.material;
  if (socket?.color) {
    tintColour(baseOf(socket), model.__vcColours?.emberSocket, T.socket, socket.color);
    if (piece === 'emberSocket' && k > 0) socket.color.add(_t.setRGB(T.glow[0], T.glow[1], T.glow[2]).multiplyScalar(T.glowStrength * k * 4));
  }
}

/**
 * Before each render: which seat each remote instance is. others.js draws, for every plate, one
 * instance per visible remote hand in the order the hands were made (their frames
 * `others:seat:<n>` in the scene, in insertion order). Cheap: one pass over the scene's children.
 * @param {THREE.Object3D} scene
 */
export function syncInstanceSeats(scene) {
  let k = 0;
  for (const f of scene.children) {
    if (!f.name.startsWith('others:seat:')) continue;
    const g = f.children.find(c => c.name.startsWith('gauntlet-remote-'));
    if (!g || !g.visible) continue;
    if (k < 8) instSeat.value[k] = +f.name.slice(12);
    k++;
  }
  return k;
}

/**
 * WP-02 item 85: a row's glint (0 = off). Writes only on a change (the texture uploads then).
 * @param {number|null} seat  null = your own hand @param {number} k 0…1
 */
export function setGlint(seat, k) {
  const row = seat === null ? OWN_ROW : seat;
  const o = row * COLS * 4 + 3, v = k > G2.glint.min ? Math.min(1, k) : 0;
  if (Math.abs(seatData[o] - v) < 0.01 && (v === 0) === (seatData[o] === 0)) return false;
  seatData[o] = v;
  seatTints.needsUpdate = true;
  return true;
}
/** A row's glint (tests). @param {number|null} seat */
export const glintOf = seat => seatData[(seat === null ? OWN_ROW : seat) * COLS * 4 + 3];
/** A copy of one seat's tint row (tests and debug). @param {number|null} seat */
export function tintRow(seat) {
  const row = seat === null ? OWN_ROW : seat;
  return Array.from({ length: COLS }, (_, i) => Array.from(seatData.subarray((row * COLS + i) * 4, (row * COLS + i) * 4 + 3), v => +v.toFixed(4)));
}
void ONE;
/** The 14 pieces (shared/config.js), for callers that only import the shell. */
export const PIECES = GAUNTLET_PIECES;

/**
 * Tests: take the tint patch off a model's steel (true) or put it back (false), to show that at
 * default colours the patched steel renders exactly as the unpatched kit material does.
 * @param {any} model @param {boolean} off
 */
export function bypassTint(model, off) {
  const steel = steelOf(model);
  if (!steel) return false;
  const list = /** @type {any[]} */ (steel.userData.vcPatches ?? []);
  const ud = steel.userData;
  if (off) {
    const i = list.findIndex(p => p.key === PATCH_KEY);
    if (i < 0) return false;
    ud.vcBypassed = list.splice(i, 1)[0];
  } else if (ud.vcBypassed) { list.push(ud.vcBypassed); ud.vcBypassed = null; } else return false;
  const key = list.map(p => p.key).join('+');
  steel.customProgramCacheKey = () => key;
  steel.needsUpdate = true;
  return true;
}
