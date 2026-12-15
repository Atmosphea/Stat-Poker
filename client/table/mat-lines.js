// @ts-check
/**
 * The star mat's geometry (the owner, table.md "Layout": a 2.5 cm gilded border round the outline,
 * thin brass divider lines from the spark ring to each valley, the spark ring's gold line). Lane A4.
 *
 *   matGeometry   the flat star with the Pot's hole, uv 0…1 across the star's square (A5's mat
 *                 shader reads uv; table cm stay in `position`)
 *   linesGeometry the border (a raised bevelled strip, mitred at points and valleys), the spark
 *                 ring and the dividers, merged into one geometry: one draw call in gilt
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TABLE } from '../../shared/config.js';
import A4 from '../config/a4.js';

/** @typedef {{x: number, y: number}} Pt */

/**
 * The polygon offset inward by d (mitred). The star outline is clockwise; inward is to the right
 * of each edge's direction for a clockwise polygon (seen from +z).
 * @param {Pt[]} poly @param {number} d
 */
export function offsetPolygon(poly, d) {
  const n = poly.length;
  // signed area tells the winding; inward normal follows from it
  let area = 0;
  for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n]; area += a.x * b.y - b.x * a.y; }
  const s = area < 0 ? 1 : -1; // clockwise (area < 0): inward = right normal
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = poly[(i - 1 + n) % n], c = poly[i], q = poly[(i + 1) % n];
    const e0 = norm({ x: c.x - p.x, y: c.y - p.y }), e1 = norm({ x: q.x - c.x, y: q.y - c.y });
    const n0 = { x: s * e0.y, y: -s * e0.x }, n1 = { x: s * e1.y, y: -s * e1.x };
    const m = norm({ x: n0.x + n1.x, y: n0.y + n1.y });
    const cos = m.x * n1.x + m.y * n1.y;
    const L = d / Math.max(0.2, cos);
    out.push({ x: c.x + m.x * L, y: c.y + m.y * L });
  }
  return out;
}
/** @param {Pt} v */
const norm = v => { const l = Math.hypot(v.x, v.y) || 1; return { x: v.x / l, y: v.y / l }; };

/**
 * The star mat: flat, the Pot's hole cut out, uv over the star's square.
 * @param {Pt[]} star
 */
export function matGeometry(star) {
  const shape = new THREE.Shape(star.map(p => new THREE.Vector2(p.x, p.y)));
  shape.holes.push(new THREE.Path().absarc(0, 0, TABLE.potR - 0.5, 0, Math.PI * 2, true));
  const g = new THREE.ShapeGeometry(shape, 32);
  const pos = g.getAttribute('position'), uv = g.getAttribute('uv');
  const S = TABLE.pointR * 2;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / S + 0.5, pos.getY(i) / S + 0.5);
  uv.needsUpdate = true;
  return g;
}

/**
 * A raised strip along a closed or open polyline, with a profile across it.
 * @param {Pt[][]} rings  the outline offset to each profile step (same length each)
 * @param {number[]} zs   height at each profile step
 * @param {boolean} closed
 */
function profileStrip(rings, zs, closed) {
  const n = rings[0].length, pos = [], idx = [];
  for (let k = 0; k < rings.length; k++) for (const p of rings[k]) pos.push(p.x, p.y, zs[k]);
  const segs = closed ? n : n - 1;
  for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < segs; i++) {
    const a = k * n + i, b = k * n + (i + 1) % n, c = (k + 1) * n + i, d = (k + 1) * n + (i + 1) % n;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const sharp = g.toNonIndexed();
  sharp.computeVertexNormals();
  // up-facing everywhere (the strips are seen from above): flip any face that points down
  const nr = sharp.getAttribute('normal');
  for (let i = 0; i < nr.count; i++) if (nr.getZ(i) < 0) nr.setXYZ(i, -nr.getX(i), -nr.getY(i), -nr.getZ(i));
  const uv = new Float32Array(nr.count * 2);
  const P = sharp.getAttribute('position');
  for (let i = 0; i < P.count; i++) { uv[i * 2] = P.getX(i) / 20; uv[i * 2 + 1] = P.getY(i) / 20; }
  sharp.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.dispose();
  return sharp;
}

/**
 * The border, the spark ring and the dividers, merged.
 * @param {{star: Pt[], dividers: {from: Pt, to: Pt}[]}} L  shared/layout.js layoutFor()
 */
export function linesGeometry(L) {
  const T = A4.table, w = TABLE.borderCm, up = T.borderRaise;
  const offs = [0, 0.25, 0.55, w - 0.55, w - 0.25, w];
  const zs = [0.02, up * 0.7, up, up, up * 0.7, 0.02];
  const border = profileStrip(offs.map(d => offsetPolygon(L.star, d)), zs, true);
  // the spark ring
  const ringPts = (/** @type {number} */ r) => Array.from({ length: 96 }, (_, k) => ({ x: Math.cos(k / 96 * Math.PI * 2) * r, y: Math.sin(k / 96 * Math.PI * 2) * r }));
  const rw = T.ringW / 2, lr = T.lineRaise;
  const ring = profileStrip([TABLE.sparkRingR + rw, TABLE.sparkRingR + rw * 0.4, TABLE.sparkRingR - rw * 0.4, TABLE.sparkRingR - rw].map(ringPts), [0.02, lr, lr, 0.02], true);
  // dividers: ring → valley (they stop at the border's inner edge)
  const dw = T.dividerW / 2;
  const divs = L.dividers.map(d => {
    const dx = d.to.x - d.from.x, dy = d.to.y - d.from.y, l = Math.hypot(dx, dy) || 1;
    const ux = dx / l, uy = dy / l, nx = -uy, ny = ux;
    const a = { x: d.from.x + ux * rw, y: d.from.y + uy * rw }, b = { x: d.to.x - ux * w * 0.9, y: d.to.y - uy * w * 0.9 };
    const line = (/** @type {number} */ o) => [{ x: a.x + nx * o, y: a.y + ny * o }, { x: b.x + nx * o, y: b.y + ny * o }];
    return profileStrip([dw, dw * 0.4, -dw * 0.4, -dw].map(line), [0.02, lr, lr, 0.02], false);
  });
  const g = mergeGeometries([border, ring, ...divs]);
  for (const x of [border, ring, ...divs]) x.dispose();
  g.name = 'mat-lines';
  return g;
}

// ── WP-02 lane C: the carved ring and dividers (items 42, 43), the podium and its contact shadow (item 66) ──
import { RING } from '../../shared/config.js';
import R2C from '../config/r2c.js';

/**
 * One dark channel: a strip along a polyline with soft edges (vertex alpha), an outer and an inner lip of
 * light so it reads as cut into the cloth. `strength` 0–1 scales how deep it looks.
 * @param {Pt[]} pts @param {number} halfW @param {number} strength @param {boolean} closed
 * @returns {{pos: number[], col: number[], idx: number[]}}
 */
function channel(pts, halfW, strength, closed) {
  // profile across: [offset (× halfW), r, g, b, a]
  const prof = [
    [-1.0, 0.0, 0.0, 0.0, 0.0],
    [-0.8, 0.95, 0.85, 0.7, 0.22 * strength], // the lit lip on one side
    [-0.55, 0.03, 0.01, 0.01, 0.9 * strength], // dark wall
    [0.0, 0.0, 0.0, 0.0, 0.97 * strength], // the floor
    [0.55, 0.03, 0.01, 0.01, 0.9 * strength],
    [0.8, 0.95, 0.85, 0.7, 0.14 * strength],
    [1.0, 0.0, 0.0, 0.0, 0.0],
  ];
  const n = pts.length, pos = [], col = [], idx = [];
  const nrm = pts.map((p, i) => {
    const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    const dx = (closed || i < n - 1 ? b.x : p.x) - (closed || i > 0 ? a.x : p.x), dy = (closed || i < n - 1 ? b.y : p.y) - (closed || i > 0 ? a.y : p.y), l = Math.hypot(dx, dy) || 1;
    return { x: -dy / l, y: dx / l };
  });
  for (const pr of prof) for (let i = 0; i < n; i++) { pos.push(pts[i].x + nrm[i].x * pr[0] * halfW, pts[i].y + nrm[i].y * pr[0] * halfW, 0.035); col.push(pr[1], pr[2], pr[3], pr[4]); }
  const segs = closed ? n : n - 1;
  for (let k = 0; k < prof.length - 1; k++) for (let i = 0; i < segs; i++) {
    const a = k * n + i, b = k * n + (i + 1) % n, c = (k + 1) * n + i, d = (k + 1) * n + (i + 1) % n;
    idx.push(a, b, c, b, d, c);
  }
  return { pos, col, idx };
}

/**
 * The carve: the ring round the chalice (a full groove, deeper over YOUR section's slice) and the star's divider lines
 * running on to the chalice, cutting the ring into one section per seat. One geometry, one draw call.
 * @param {{n?: number, you?: number, dividers: {from: Pt, to: Pt}[], seats?: {axis: number}[]}} L
 * @param {{n: number, you: number}} o
 */
export function carveGeometry(L, o) {
  const C = R2C.ring, N = o.n, you = o.you;
  const parts = [];
  const axis = L.seats?.[you]?.axis ?? -Math.PI / 2, half = Math.PI / N;
  const R = RING.inner, hw = RING.widthCm * 2.2;
  // the ring in 2 arcs: your section's slice (stronger) and the rest
  const arc = (/** @type {number} */ a0, /** @type {number} */ a1, /** @type {number} */ k) => {
    const steps = Math.max(8, Math.ceil(Math.abs(a1 - a0) / (Math.PI * 2) * 128));
    return channel(Array.from({ length: steps + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / steps; return { x: Math.cos(a) * R, y: Math.sin(a) * R }; }), hw, k, false);
  };
  parts.push(arc(axis + half, axis - half + Math.PI * 2, C.mainStrength));
  parts.push(arc(axis - half, axis + half, C.ownStrength));
  // the dividers, from the chalice's foot to the valley; the two bounding your slice are stronger
  const angDiff = (/** @type {number} */ x, /** @type {number} */ y) => Math.abs(Math.atan2(Math.sin(x - y), Math.cos(x - y)));
  for (const d of L.dividers) {
    const dx = d.to.x - d.from.x, dy = d.to.y - d.from.y, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l;
    const b = { x: d.to.x - ux * TABLE.borderCm * 0.9, y: d.to.y - uy * TABLE.borderCm * 0.9 };
    const va = Math.atan2(d.to.y, d.to.x);
    const own = Math.min(angDiff(va, axis + half), angDiff(va, axis - half)) < 0.02;
    const pts = Array.from({ length: 12 }, (_, k) => ({ x: d.from.x + (b.x - d.from.x) * k / 11, y: d.from.y + (b.y - d.from.y) * k / 11 }));
    parts.push(channel(pts, T_DIV, own ? C.ownStrength : C.mainStrength * 0.8, false));
  }
  const pos = [], col = [], idx = [];
  for (const p of parts) { const o2 = pos.length / 3; pos.push(...p.pos); col.push(...p.col); for (const i of p.idx) idx.push(i + o2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: pos.length / 3 }, () => [0, 0, 1]).flat(), 3));
  g.setIndex(idx);
  g.name = 'mat-carve';
  return g;
}
const T_DIV = 0.8;

/**
 * The podium: the star's outline pushed out, a raised wall of the table's own material from the table down to
 * the mat, a flat lip between the mat's edge and the wall. uv spans the background plane so the same shader paints it.
 * @param {Pt[]} star @param {{h: number, margin: number, bgW: number, bgH: number}} o
 */
export function podiumGeometry(star, o) {
  const outer = offsetPolygon(star, -o.margin);
  const n = outer.length, pos = [], idx = [], uv = [];
  const top = -0.015, bottom = -o.h;
  const add = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) => { pos.push(x, y, z); uv.push(x / o.bgW + 0.5, y / o.bgH + 0.5); return pos.length / 3 - 1; };
  // the lip, from the star's edge to the wall's top; the wall; a small bevel between them
  const inn = star.map(p => add(p.x, p.y, top));
  const lipOut = outer.map(p => add(p.x, p.y, top));
  const bev = offsetPolygon(star, -o.margin - 0.35).map(p => add(p.x, p.y, top - 0.35));
  const foot = offsetPolygon(star, -o.margin - 0.35).map(p => add(p.x, p.y, bottom));
  const ring = (/** @type {number[]} */ a, /** @type {number[]} */ b) => { for (let i = 0; i < n; i++) { const j = (i + 1) % n; idx.push(a[i], b[i], a[j], a[j], b[i], b[j]); } };
  ring(inn, lipOut); ring(lipOut, bev); ring(bev, foot);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const flat = g.toNonIndexed(); g.dispose();
  flat.computeVertexNormals();
  // faces point outward / up: flip any that face the wrong way (the outline is clockwise)
  const nr = flat.getAttribute('normal'), P = flat.getAttribute('position');
  for (let i = 0; i < nr.count; i += 3) {
    const cx = (P.getX(i) + P.getX(i + 1) + P.getX(i + 2)) / 3, cy = (P.getY(i) + P.getY(i + 1) + P.getY(i + 2)) / 3;
    const out = nr.getX(i) * cx + nr.getY(i) * cy; // radial component
    const wall = Math.abs(nr.getZ(i)) < 0.5;
    if ((wall && out < 0) || (!wall && nr.getZ(i) < 0)) for (let k = 0; k < 3; k++) nr.setXYZ(i + k, -nr.getX(i + k), -nr.getY(i + k), -nr.getZ(i + k));
  }
  flat.name = 'podium';
  return flat;
}

/**
 * The contact shadow on the table round the podium's foot: black fading to nothing over `spread` cm.
 * @param {Pt[]} star @param {{margin: number, spread: number, opacity: number, z: number, dx?: number, dy?: number, wallTop?: number}} o  dx, dy: the light is up-left, so the shadow lies down-right (cm)
 */
export function podiumShadowGeometry(star, o) {
  const rings = [0, 0.4, 0.8].map(t => offsetPolygon(star, -o.margin - 0.35 - o.spread * t));
  rings.push(offsetPolygon(star, -o.margin - 0.35 - o.spread * 1.15));
  const alpha = [o.opacity, o.opacity * 0.7, o.opacity * 0.34, 0];
  const n = star.length, pos = [], col = [], idx = [];
  rings.forEach((r, k) => { for (const p of r) { pos.push(p.x + (o.dx ?? 0), p.y + (o.dy ?? 0), o.z); col.push(0, 0, 0, alpha[k]); } });
  for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < n; i++) { const j = (i + 1) % n; idx.push(k * n + i, (k + 1) * n + i, k * n + j, k * n + j, (k + 1) * n + i, (k + 1) * n + j); }
  // WP-03 pass 2: the wall gets a dark skin of its own (the table material stretches into streaks down a wall seen at a slant),
  // lightest at the top lip, darkest at the foot; same mesh, no extra draw
  if (o.wallTop !== undefined) {
    const wr = offsetPolygon(star, -o.margin - 0.4), base = pos.length / 3;
    wr.forEach(p => { pos.push(p.x, p.y, o.wallTop); col.push(0, 0, 0, o.opacity * 0.55); });
    wr.forEach(p => { pos.push(p.x, p.y, o.z); col.push(0, 0, 0, o.opacity * 0.95); });
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; idx.push(base + i, base + n + i, base + j, base + j, base + n + i, base + n + j); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  g.name = 'podium-shadow';
  return g;
}
