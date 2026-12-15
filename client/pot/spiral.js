// @ts-check
/**
 * The spark's path through the Pot (the owner, table.md "Spark spiral"; assets.md "Spiral path"). Pure
 * maths, no three.js, so the unit tests run it in Node. Lane A4.
 *
 * Pot frame: cm, origin at the centre of the base, z up. A seat's path starts at its door on the
 * door band (at the seat's angle), runs in to the foot of the stem, climbs the spiral (the pot
 * map's points if the model has them, else a helix fitted inside the stem) and comes out into the
 * bowl, where the spark joins its orbit. `t` runs 0…1 along the whole path.
 */

/** @typedef {{x: number, y: number, z: number}} P3 */

/**
 * A helix fitted inside the stem (assets.md: "If missing: a helix fitted inside the stem").
 * @param {{z0Cm: number, z1Cm: number, radiusCm: number}} stem @param {{turns: number, points: number, radiusCm: number}} sp
 * @returns {P3[]}
 */
export function fitHelix(stem, sp) {
  const r = Math.min(sp.radiusCm, stem.radiusCm * 0.7);
  const out = [];
  for (let k = 0; k < sp.points; k++) {
    const u = k / (sp.points - 1);
    const a = u * sp.turns * Math.PI * 2;
    out.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, z: stem.z0Cm + (stem.z1Cm - stem.z0Cm) * u });
  }
  return out;
}

/**
 * A seat's whole path as a polyline with arc-length parameter.
 * @param {number} angle  the seat's axis angle in the pot frame (radians)
 * @param {{door: {radiusCm: number, zCm: number}, spiral: P3[], bowl: {centre: number[]}, orbitR: number, orbitZ: number}} m
 */
export function seatPath(angle, m) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const door = { x: c * (m.door.radiusCm + 0.6), y: s * (m.door.radiusCm + 0.6), z: m.door.zCm };
  const inner = { x: c * (m.door.radiusCm - 1.6), y: s * (m.door.radiusCm - 1.6), z: m.door.zCm };
  // the helix turns so it starts on this seat's side: rotate its points to the seat's angle
  const a0 = Math.atan2(m.spiral[0].y, m.spiral[0].x);
  const rot = angle - a0;
  const rc = Math.cos(rot), rs = Math.sin(rot);
  const helix = m.spiral.map(p => ({ x: p.x * rc - p.y * rs, y: p.x * rs + p.y * rc, z: p.z }));
  const foot = { x: helix[0].x, y: helix[0].y, z: Math.min(helix[0].z, m.door.zCm + 2) };
  const top = helix[helix.length - 1];
  const [bx, by, bz] = m.bowl.centre;
  // out of the stem's mouth into the orbit, on the seat's own side
  const mouth = { x: bx + top.x * 0.6, y: by + top.y * 0.6, z: bz - 1.4 };
  const orbit = { x: bx + c * m.orbitR, y: by + s * m.orbitR, z: bz + m.orbitZ };
  const pts = [door, inner, foot, ...helix, mouth, orbit];
  const len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + dist(pts[i - 1], pts[i]));
  const total = len[len.length - 1] || 1;
  return {
    points: pts,
    length: total,
    /** Point at t 0…1 (arc length). @param {number} t @returns {P3} */
    at(t) {
      const d = Math.max(0, Math.min(1, t)) * total;
      let i = 1;
      while (i < len.length - 1 && len[i] < d) i++;
      const k = (d - len[i - 1]) / (len[i] - len[i - 1] || 1);
      const a = pts[i - 1], b = pts[i];
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k };
    },
  };
}

/** @param {P3} a @param {P3} b */
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/**
 * The orbit point in the bowl for a seat's spark (it circles at the orbit radius, phase by seat).
 * @param {number} angle seat angle @param {number} tMs time @param {{bowl: {centre: number[]}, orbitR: number, orbitZ: number, orbitMs: number}} m
 */
export function orbitAt(angle, tMs, m) {
  const a = angle + (tMs / m.orbitMs) * Math.PI * 2;
  const [bx, by, bz] = m.bowl.centre;
  return { x: bx + Math.cos(a) * m.orbitR, y: by + Math.sin(a) * m.orbitR, z: bz + m.orbitZ + 0.35 * Math.sin(tMs / 700 + angle * 3) };
}

/** Smooth in-out (the climb starts and ends gently). @param {number} x */
export const smooth = x => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
