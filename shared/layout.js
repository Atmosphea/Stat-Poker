// @ts-check
/**
 * The table's geometry for 2–8 seats (the owner, table.md "Layout"). Pure functions, no DOM; used by
 * the server (seat order), the client (where everything goes) and the tests. FROZEN after stage 1.
 *
 * Coordinates: the table plane, cm, origin at the Pot's centre, x to the right of the screen, y up
 * the screen (away from you), z up out of the table. Angles in radians in code.
 *
 * Seats: index 0 … n−1 in table order. Seat indices increase to each player's LEFT (clockwise seen
 * from above), so "the button moves one seat left" is seat + 1. Every client draws the table turned
 * so its own seat (`you`) is at the bottom of the screen: its axis points straight down (−y).
 *
 * A seat's "axis" is the ray from the centre through its star point. Along it, `d` is the distance
 * from the centre and `lat` the lateral offset, + to that seat's player's right (as they face the
 * Pot). The anchors in shared/config.js TABLE.anchors are in (d, lat).
 */
import { TABLE, SEATS, RING, ROUND3 } from './config.js';

const TAU = Math.PI * 2;

/** @typedef {{x: number, y: number}} Pt */
/** @typedef {{kind: 'circle', x: number, y: number, r: number}} Circle */
/** @typedef {{kind: 'rect', x: number, y: number, w: number, h: number, angle: number}} Rect  w across the seat axis, h along it; angle = the rect's +h direction (radians) */
/** @typedef {Circle | Rect} Shape */

/** @param {number} n */
export function checkSeats(n) {
  if (!Number.isInteger(n) || n < SEATS.min || n > SEATS.max) throw new RangeError(`seats must be ${SEATS.min}–${SEATS.max}, got ${n}`);
  return n;
}

/**
 * The angle of seat `i`'s axis (radians, from +x, counter-clockwise), drawn for the player in seat
 * `you`: `you` is at −90° (bottom); each seat further left is 360°/n further clockwise.
 * @param {number} n @param {number} i @param {number} [you]
 */
/**
 * WP-05 pass 2 (lane C, JS at 8 seats): the pure shapes below are asked for every frame by several lanes (anchors,
 * layoutFor, the star, the wedges, the mats); they are now computed once per (n, seat, you) and handed out frozen, so a
 * caller can never change the shared copy. Keyed caches, cleared if they ever grow past a few hundred entries.
 * @template T @param {Map<string, T>} cache @param {string} key @param {() => T} make @returns {T}
 */
function memo(cache, key, make) {
  let v = cache.get(key);
  if (v === undefined) { v = deepFreeze(make()); if (cache.size > 400) cache.clear(); cache.set(key, v); }
  return v;
}
/** @template T @param {T} o @returns {T} */
function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
  return o;
}
const anchorsCache = new Map(), layoutCache = new Map(), matCache = new Map(), banksCache = new Map();

export function seatAngle(n, i, you = 0) {
  checkSeats(n);
  const a = -Math.PI / 2 - ((((i - you) % n) + n) % n) * TAU / n;
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Every seat's axis angle, seat order. @param {number} n @param {number} [you] */
export function seatAngles(n, you = 0) {
  return Array.from({ length: checkSeats(n) }, (_, i) => seatAngle(n, i, you));
}

/** Unit vector of an axis angle. @param {number} a @returns {Pt} */
const unit = a => ({ x: Math.cos(a), y: Math.sin(a) });

/**
 * (d, lat) along an axis → table point. Facing the Pot from the seat, "right" is the axis turned
 * 90° counter-clockwise… seen from above that is (−sin a, cos a).
 * @param {number} a axis angle @param {number} d @param {number} lat @returns {Pt}
 */
export function toTable(a, d, lat) {
  const c = Math.cos(a), s = Math.sin(a);
  return { x: c * d - s * lat, y: s * d + c * lat };
}

/** Table point → (d, lat) along an axis. @param {number} a @param {number} x @param {number} y */
export function fromTable(a, x, y) {
  const c = Math.cos(a), s = Math.sin(a);
  return { d: c * x + s * y, lat: -s * x + c * y };
}

/**
 * The star outline: 2n corners, starting at seat 0's point and alternating point, valley… in
 * clockwise order (the seat order). Points at TABLE.pointR, valleys halfway between at TABLE.valleyR.
 * @param {number} n @param {number} [you] @param {{pointR?: number, valleyR?: number}} [o] (grown or shrunk outlines, e.g. the border)
 * @returns {Pt[]}
 */
export function starOutline(n, you = 0, o = {}) {
  const pr = o.pointR ?? TABLE.pointR, vr = o.valleyR ?? TABLE.valleyR;
  const out = [];
  for (let i = 0; i < checkSeats(n); i++) {
    const a = seatAngle(n, i, you);
    out.push(toTable(a, pr, 0));
    const v = a - Math.PI / n; // halfway to the next seat (clockwise)
    out.push({ x: Math.cos(v) * vr, y: Math.sin(v) * vr });
  }
  return out;
}

/** The valley between seat i and seat i+1 (its left neighbour). @param {number} n @param {number} i @param {number} [you] */
export function valley(n, i, you = 0) {
  const v = seatAngle(n, i, you) - Math.PI / n;
  return { x: Math.cos(v) * TABLE.valleyR, y: Math.sin(v) * TABLE.valleyR, angle: v };
}

/**
 * Seat i's wedge: centre, the valley on its right, its point, the valley on its left (a convex or
 * concave quadrilateral; the brass divider lines run from the spark ring to each valley).
 * @param {number} n @param {number} i @param {number} [you] @returns {Pt[]}
 */
export function wedge(n, i, you = 0) {
  const a = seatAngle(n, i, you);
  const right = a + Math.PI / n, left = a - Math.PI / n;
  return [
    { x: 0, y: 0 },
    { x: Math.cos(right) * TABLE.valleyR, y: Math.sin(right) * TABLE.valleyR },
    toTable(a, TABLE.pointR, 0),
    { x: Math.cos(left) * TABLE.valleyR, y: Math.sin(left) * TABLE.valleyR },
  ];
}

/** Every seat's wedge. @param {number} n @param {number} [you] */
export function wedges(n, you = 0) { return Array.from({ length: checkSeats(n) }, (_, i) => wedge(n, i, you)); }

/** Even-odd point-in-polygon. @param {Pt[]} poly @param {number} x @param {number} y */
export function inPolygon(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Distance from a point to a polygon's edges (unsigned). @param {Pt[]} poly @param {number} x @param {number} y */
export function edgeDistance(poly, x, y) {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j], b = poly[i];
    const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / L2));
    best = Math.min(best, Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy)));
  }
  return best;
}

/** Signed distance into a polygon (cm, + inside). @param {Pt[]} poly @param {number} x @param {number} y */
export function signedDistance(poly, x, y) {
  const d = edgeDistance(poly, x, y);
  return inPolygon(poly, x, y) ? d : -d;
}

/**
 * Half-width of the star's arm at distance d along any seat's axis (where the outline crosses the
 * line at d, measured sideways). Beyond the valley's radius-projection it's the edge point→valley.
 * @param {number} n @param {number} d
 */
export function armHalfWidth(n, d) {
  checkSeats(n);
  const h = Math.PI / n;
  // in the axis frame: point P = (pointR, 0); valley V = (valleyR cos h, valleyR sin h)
  const px = TABLE.pointR, vx = TABLE.valleyR * Math.cos(h), vy = TABLE.valleyR * Math.sin(h);
  if (d >= px) return 0;
  if (d >= vx) return vy * (px - d) / (px - vx);
  // inside the valley's reach the arm meets the neighbour's; report the wedge boundary
  return Math.tan(h) * Math.max(0, d);
}

/**
 * Seat i's installation bounds: the wedge minus the spark ring's disc (TABLE.throwR0 inwards).
 * Coins outside drift back in (TABLE.driftCmPerS). `contains(x, y)` and `distance(x, y)` (signed,
 * + inside) test table points.
 * @param {number} n @param {number} i @param {number} [you]
 */
export function installationBounds(n, i, you = 0) {
  const poly = wedge(n, i, you);
  const rMin = TABLE.throwR0;
  const a = seatAngle(n, i, you);
  return {
    seat: i,
    polygon: poly,
    rMin,
    /** @param {number} x @param {number} y */
    distance(x, y) { return Math.min(signedDistance(poly, x, y), Math.hypot(x, y) - rMin); },
    /** @param {number} x @param {number} y */
    contains(x, y) { return this.distance(x, y) >= 0; },
    /** bounding box of the installation's anchors and wedge (table cm) */
    box: polyBox(poly),
    axis: a,
  };
}

/** @param {Pt[]} poly */
function polyBox(poly) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of poly) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  return { x0, y0, x1, y1 };
}

/**
 * Every anchor of seat i's installation, as shapes on the table (the owner, table.md's anchor table).
 * Rects carry `angle` = their along-axis direction (towards the seat's point), except the slider
 * box, which is turned to face the seat's player.
 * @param {number} n @param {number} i @param {number} [you]
 */
export function anchors(n, i, you = 0) { return memo(anchorsCache, `${n}|${i}|${you}`, () => anchorsRaw(n, i, you)); }
/** @param {number} n @param {number} i @param {number} [you] */
function anchorsRaw(n, i, you = 0) {
  const a = seatAngle(n, i, you);
  const A = TABLE.anchors;
  const at = (/** @type {number} */ d, /** @type {number} */ lat) => toTable(a, d, lat);
  /** @param {{d: number, lat: number, r: number}} s @returns {Circle} */
  const circle = s => ({ kind: 'circle', ...at(s.d, s.lat), r: s.r });
  /** @param {{d: number, lat: number, w: number, h: number}} s @param {number} [angle] @returns {Rect} */
  const rect = (s, angle = a) => ({ kind: 'rect', ...at(s.d, s.lat), w: s.w, h: s.h, angle });

  // round 3 item 93: the towers stand in the bank mat, with its big Knuts counter
  const bs = bankSlots(n, i, you);
  const towers = bs.towers;

  // the slider box: off the mat at your right hand, turned to face you (its front looks back toward
  // the seat's eye point on the axis); pushed out where the star's arm is wide
  const S = A.slider;
  const star = starOutline(n, you);
  const eye = at(S.d + 90, 0);
  /** @param {number} lat @returns {Rect} */
  const sliderRect = lat => {
    const p = at(S.d, lat);
    return { kind: 'rect', ...p, w: S.w, h: S.h, angle: Math.atan2(p.y - eye.y, p.x - eye.x) };
  };
  let sLat = S.lat;
  for (let k = 0; k < 200 && rectCorners(sliderRect(sLat)).some(c => signedDistance(star, c.x, c.y) > -S.clearCm); k++) sLat += 0.25;
  const slider = sliderRect(sLat);

  return {
    seat: i,
    axis: a,
    pot: /** @type {Circle} */ ({ kind: 'circle', x: 0, y: 0, r: TABLE.potR }),
    sparkRing: /** @type {Circle} */ ({ kind: 'circle', x: 0, y: 0, r: TABLE.sparkRingR }),
    door: { ...at(TABLE.potR, 0), angle: a },
    beam: { from: at(TABLE.potR, 0), to: at(TABLE.beamToR, 0), widthRad: TABLE.beamWidthDeg * Math.PI / 180, angle: a },
    throwZone: { r0: TABLE.throwR0, r1: TABLE.throwR1, angle: a, halfAngle: Math.PI / n },
    deboss: rect(A.deboss),
    check: circle(A.check),
    fold: circle(A.fold),
    /** round 3 item 91: the All in button beside Check / Call / Raise and Fold */
    allIn: circle(A.allIn),
    towers,
    /** round 3 item 93: the bank mat and its counter */
    bank: bankOf(n, i, you),
    bankCounter: bs.counter,
    inkwell: circle(A.inkwell),
    pedestal: rect(A.pedestal),
    slider: /** @type {Rect & {offMat: true}} */ ({ ...slider, offMat: true }),
    /** where your gauntlet rests: the bottom left of your installation (the build's left hand) */
    handRest: at(A.towers.d + 3, -14),
  };
}

/** The names of the anchors that are shapes on the mat (the overlap test walks these). */
export const MAT_ANCHORS = /** @type {const} */ (['deboss', 'check', 'fold', 'allIn', 'inkwell', 'pedestal']);

/** Every shape of an installation, flattened, with names. @param {ReturnType<typeof anchors>} A */
export function anchorShapes(A) {
  /** @type {{name: string, shape: Shape}[]} */
  const out = MAT_ANCHORS.map(name => ({ name, shape: /** @type {Shape} */ (A[name]) }));
  A.towers.forEach((t, k) => out.push({ name: `tower${k}`, shape: t }));
  out.push({ name: 'slider', shape: A.slider });
  return out;
}

/** Corners of a rect. @param {Rect} r @returns {Pt[]} */
export function rectCorners(r) {
  const c = Math.cos(r.angle), s = Math.sin(r.angle);
  // +h along `angle`, +w to its right… (−s, c) is the left normal; the sign doesn't matter for corners
  const hx = c * r.h / 2, hy = s * r.h / 2, wx = -s * r.w / 2, wy = c * r.w / 2;
  return [
    { x: r.x - hx - wx, y: r.y - hy - wy }, { x: r.x + hx - wx, y: r.y + hy - wy },
    { x: r.x + hx + wx, y: r.y + hy + wy }, { x: r.x - hx + wx, y: r.y - hy + wy },
  ];
}

/** Do two shapes overlap (touching counts as not overlapping)? Circles and rects (SAT). @param {Shape} A @param {Shape} B */
export function shapesOverlap(A, B) {
  if (A.kind === 'circle' && B.kind === 'circle') return Math.hypot(A.x - B.x, A.y - B.y) < A.r + B.r - 1e-9;
  if (A.kind === 'rect' && B.kind === 'rect') return polysOverlap(rectCorners(A), rectCorners(B));
  const c = /** @type {Circle} */ (A.kind === 'circle' ? A : B), r = /** @type {Rect} */ (A.kind === 'rect' ? A : B);
  const poly = rectCorners(r);
  if (inPolygon(poly, c.x, c.y)) return true;
  return edgeDistance(poly, c.x, c.y) < c.r - 1e-9;
}

/** Convex polygons overlap (separating axis). @param {Pt[]} P @param {Pt[]} Q */
function polysOverlap(P, Q) {
  for (const poly of [P, Q]) for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const nx = b.y - a.y, ny = a.x - b.x;
    let pMin = Infinity, pMax = -Infinity, qMin = Infinity, qMax = -Infinity;
    for (const p of P) { const v = p.x * nx + p.y * ny; pMin = Math.min(pMin, v); pMax = Math.max(pMax, v); }
    for (const q of Q) { const v = q.x * nx + q.y * ny; qMin = Math.min(qMin, v); qMax = Math.max(qMax, v); }
    if (pMax <= qMin + 1e-9 || qMax <= pMin + 1e-9) return false;
  }
  return true;
}

/** Points sampled round a shape's edge (for inside/outside tests). @param {Shape} s @param {number} [k] */
export function shapeSamples(s, k = 24) {
  if (s.kind === 'circle') return Array.from({ length: k }, (_, j) => ({ x: s.x + s.r * Math.cos(j / k * TAU), y: s.y + s.r * Math.sin(j / k * TAU) }));
  const c = rectCorners(s), out = [];
  for (let e = 0; e < 4; e++) for (let j = 0; j < k / 4; j++) {
    const a = c[e], b = c[(e + 1) % 4], t = j / (k / 4);
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return out;
}

/**
 * The whole table for one client: seat angles, star, wedges, bounds and anchors for every seat,
 * drawn with `you` at the bottom.
 * @param {number} n @param {number} [you]
 */
export function layoutFor(n, you = 0) { return memo(layoutCache, `${n}|${you}`, () => layoutForRaw(n, you)); }
/** @param {number} n @param {number} [you] */
function layoutForRaw(n, you = 0) {
  checkSeats(n);
  return {
    n, you,
    angles: seatAngles(n, you),
    star: starOutline(n, you),
    border: { outer: starOutline(n, you), widthCm: TABLE.borderCm },
    dividers: Array.from({ length: n }, (_, i) => { const v = valley(n, i, you); return { from: { x: Math.cos(v.angle) * (TABLE.potR + 0.6), y: Math.sin(v.angle) * (TABLE.potR + 0.6) }, to: { x: v.x, y: v.y } }; }),
    wedges: wedges(n, you),
    bounds: Array.from({ length: n }, (_, i) => installationBounds(n, i, you)),
    seats: Array.from({ length: n }, (_, i) => anchors(n, i, you)),
    /** the area the camera must frame (the star's points plus the slider boxes) */
    extent: TABLE.pointR,
  };
}

/** Which seat's wedge holds a table point (−1 inside the spark ring or off the star). @param {number} n @param {number} x @param {number} y @param {number} [you] */
export function seatAt(n, x, y, you = 0) {
  if (Math.hypot(x, y) < TABLE.sparkRingR) return -1;
  for (let i = 0; i < n; i++) if (inPolygon(wedge(n, i, you), x, y)) return i;
  return -1;
}

/**
 * Which seat's star section holds a table point, by angle alone (so it works inside the ring too;
 * WP-02 items 38–44). Canonical frame: seat 0 at the bottom (`you` = 0) unless `you` is given.
 * @param {number} n @param {number} x @param {number} y @param {number} [you] @returns {number}
 */
export function sectionIndex(n, x, y, you = 0) {
  checkSeats(n);
  let banks = banksCache.get(n * 64 + you);
  if (!banks) { banks = Array.from({ length: n }, (_, i) => bankOf(n, i, you)); banksCache.set(n * 64 + you, banks); }
  for (let i = 0; i < n; i++) if (banks[i].contains(x, y)) return i; // round 3: the bank mat belongs to its seat's section
  const a = Math.atan2(y, x);
  let best = 0, bd = Infinity;
  for (let i = 0; i < n; i++) {
    let d = Math.abs(a - seatAngle(n, i, you)); d = Math.min(d, TAU - d);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

/**
 * True when (x, y) lies in `seat`'s star section: the slice between the divider lines on either side
 * of its point, running from the chalice out. WP-02 contract: both ring thresholds are only ever tested
 * with the viewer's own section. Canonical frame unless `you` is given.
 * @param {number} n @param {number} seat @param {number} x @param {number} y @param {number} [you]
 */
export function sectionOf(n, seat, x, y, you = 0) { return sectionIndex(n, x, y, you) === seat; }

/**
 * Where `seat`'s door is: on the ring, on the seat's axis (the arch the chalice GLB carries for it).
 * `angle` is the axis angle. Canonical frame unless `you` is given.
 * @param {number} n @param {number} seat @param {number} [you] @returns {{x: number, y: number, angle: number}}
 */
export function doorPos(n, seat, you = 0) {
  const a = seatAngle(n, seat, you);
  return { x: Math.cos(a) * RING.inner, y: Math.sin(a) * RING.inner, angle: a };
}

/** @type {Map<string, any>} */
const bankCache = new Map();
/**
 * Round 3 item 93: `seat`'s bank mat, a semicircle on the left edge of its arm (as that player sees it: the edge
 * from its point to the valley on its left), bulging outward into the gap between the arms. Its coins live here.
 *   centre {x, y}, radius (cm), a0..a1 the arc's angles (radians, a0 < a1, the outward half), normal {x, y} (outward
 *   unit vector), edge {from: point, to: valley}, near / far (the straight side's ends), overhang (cm the straight side
 *   runs past the point, 0 for 2–5 seats), contains(x, y) (the half disc plus a 1 cm lip inside the edge).
 * Canonical frame unless `you` is given.
 * @param {number} n @param {number} seat @param {number} [you]
 */
export function bankOf(n, seat, you = 0) {
  const key = `${n}|${seat}|${you}`;
  const hit = bankCache.get(key);
  if (hit) return hit;
  checkSeats(n);
  const B = ROUND3.bank;
  const a = seatAngle(n, seat, you);
  const P = toTable(a, TABLE.pointR, 0);
  const va = a - Math.PI / n;
  const V = { x: Math.cos(va) * TABLE.valleyR, y: Math.sin(va) * TABLE.valleyR };
  const ex = P.x - V.x, ey = P.y - V.y, L = Math.hypot(ex, ey), ux = ex / L, uy = ey / L;
  // outward normal: away from the arm's middle line
  const mid = toTable(a, (TABLE.pointR + TABLE.valleyR) / 2, 0);
  let nx = -uy, ny = ux;
  const probe = { x: V.x + ex * B.t, y: V.y + ey * B.t };
  if ((probe.x - mid.x) * nx + (probe.y - mid.y) * ny < 0) { nx = -nx; ny = -ny; }
  // the next arm on the left: its right edge runs from its point to the same valley; stay clear of it
  const N = toTable(a - 2 * Math.PI / n, TABLE.pointR, 0);
  const fx = N.x - V.x, fy = N.y - V.y, F2 = fx * fx + fy * fy || 1;
  const clear = (/** @type {{x: number, y: number}} */ c) => {
    const ft = Math.max(0, Math.min(1, ((c.x - V.x) * fx + (c.y - V.y) * fy) / F2));
    return Math.hypot(c.x - (V.x + fx * ft), c.y - (V.y + fy * ft)) - B.clearCm;
  };
  // the centre sits `t` along the edge, but never so near the valley that the half disc runs past it; where the arm
  // is short (6–8 seats) the far end of its straight side runs on past your point (the arm's edge carries on to meet it)
  let radius = B.r, along = L * B.t;
  for (let k = 0; k < 4; k++) {
    along = Math.max(L * B.t, radius + 0.2);
    radius = Math.max(6, Math.min(B.r, clear({ x: V.x + ux * along, y: V.y + uy * along })));
  }
  const centre = { x: V.x + ux * along, y: V.y + uy * along };
  const overhang = Math.max(0, along + radius - L);
  const na = Math.atan2(ny, nx);
  const out = Object.freeze({
    seat, centre: Object.freeze(centre), radius, a0: na - Math.PI / 2, a1: na + Math.PI / 2,
    normal: Object.freeze({ x: nx, y: ny }), edge: Object.freeze({ from: Object.freeze(P), to: Object.freeze(V) }),
    /** the straight side's two ends: `near` (toward the valley) and `far` (toward the point, or past it by `overhang` cm) */
    near: Object.freeze({ x: centre.x - ux * radius, y: centre.y - uy * radius }), far: Object.freeze({ x: centre.x + ux * radius, y: centre.y + uy * radius }), overhang,
    /** @param {number} x @param {number} y */
    contains(x, y) {
      const dx = x - centre.x, dy = y - centre.y;
      return dx * dx + dy * dy <= radius * radius && dx * nx + dy * ny >= -1;
    },
  });
  if (bankCache.size > 400) bankCache.clear();
  bankCache.set(key, out);
  return out;
}

/**
 * Round 3 item 93: the mat's whole outline: the star with every seat's bank mat (a half disc on the left edge of its arm)
 * let into it. Clockwise like `starOutline`; `arcSteps` points per half circle.
 * @param {number} n @param {number} [you] @param {number} [arcSteps]
 * @returns {Pt[]}
 */
export function matOutline(n, you = 0, arcSteps = 28) {
  const star = starOutline(n, you), out = [];
  for (let i = 0; i < n; i++) {
    const P = star[2 * i], V = star[2 * i + 1], b = bankOf(n, i, you);
    out.push(P);
    const ux = (P.x - V.x) / Math.hypot(P.x - V.x, P.y - V.y), uy = (P.y - V.y) / Math.hypot(P.x - V.x, P.y - V.y);
    // from the point along the edge (past it when the bank overhangs), round the half circle, on to the valley
    for (let k = 0; k <= arcSteps; k++) {
      const f = k / arcSteps * Math.PI;
      out.push({ x: b.centre.x + b.radius * (Math.cos(f) * ux + Math.sin(f) * b.normal.x), y: b.centre.y + b.radius * (Math.cos(f) * uy + Math.sin(f) * b.normal.y) });
    }
    out.push(V);
  }
  return out;
}

/**
 * Round 3 item 93: where things stand in `seat`'s bank: six tower circles (radius a Galleon) and the counter plaque
 * ({kind: 'circle', x, y, r, right, up}: the digits read along `right` with `up` up, upright for that seat's player).
 * @param {number} n @param {number} seat @param {number} [you]
 */
export function bankSlots(n, seat, you = 0) {
  const b = bankOf(n, seat, you), Bs = ROUND3.bankSlots, k = Math.min(1, b.radius / Bs.ref);
  const e = { x: (b.edge.from.x - b.edge.to.x), y: (b.edge.from.y - b.edge.to.y) }, eL = Math.hypot(e.x, e.y) || 1;
  const ux = e.x / eL, uy = e.y / eL, nx = b.normal.x, ny = b.normal.y;
  const at = (/** @type {number} */ u, /** @type {number} */ h) => ({ x: b.centre.x + ux * u * k + nx * h * k, y: b.centre.y + uy * u * k + ny * h * k });
  /** @type {Circle[]} */
  const towers = Bs.towers.map(([u, h]) => ({ kind: /** @type {'circle'} */ ('circle'), ...at(u, h), r: Bs.towerR }));
  const c = Bs.counter, cp = at(c.u, c.h);
  // the digits stand upright for the seat's own player: "right" is that player's right, "up" is away from them
  const a = seatAngle(n, seat, you);
  return { towers, counter: { kind: /** @type {'circle'} */ ('circle'), x: cp.x, y: cp.y, r: c.r * k, right: { x: -Math.sin(a), y: Math.cos(a) }, up: { x: -Math.cos(a), y: -Math.sin(a) } } };
}

/**
 * Round 3 item 95: `seat`'s mat, the betting area: its arm of the star outside the carved ring (the bank mat is not part of
 * it). A coin of yours that lands here is staged (ready to bet). `contains(x, y)`; `polygon` the arm's wedge; `rMin` the
 * ring it stays outside. Canonical frame unless `you` is given.
 * @param {number} n @param {number} seat @param {number} [you]
 */
export function matOf(n, seat, you = 0) { return memo(matCache, `${n}|${seat}|${you}`, () => matOfRaw(n, seat, you)); }
/** @param {number} n @param {number} seat @param {number} [you] */
function matOfRaw(n, seat, you = 0) {
  const poly = wedge(n, seat, you), rMin = RING.inner + 1, star = starOutline(n, you);
  return {
    seat, polygon: poly, rMin,
    /** @param {number} x @param {number} y */
    contains(x, y) { return Math.hypot(x, y) >= rMin && inPolygon(poly, x, y) && inPolygon(star, x, y) && !bankOf(n, seat, you).contains(x, y); },
  };
}

const layout = { bankOf, bankSlots, matOutline, matOf, sectionIndex, sectionOf, doorPos, checkSeats, seatAngle, seatAngles, toTable, fromTable, starOutline, valley, wedge, wedges, inPolygon, edgeDistance, signedDistance, armHalfWidth, installationBounds, anchors, anchorShapes, MAT_ANCHORS, rectCorners, shapesOverlap, shapeSamples, layoutFor, seatAt };
export default layout;
