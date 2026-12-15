// @ts-check
/**
 * The arm's pose (WP-02 lane G, items 33 and 86; WP-03 I-3). Pure: no three.js, no DOM (unit-tested).
 *
 * Seat frame: the seat at the bottom (its axis −y), cm, z up. The shoulder lives at the bottom left
 * of your view (the owner: "the shoulder is fixed"). WP-03 (checker I-3): the arm has a real arm's
 * lengths and never telescopes: upper arm `upperLen`, elbow → wrist `foreLen`, so shoulder →
 * fingertip is at most about the reach from your seat to the chalice (and never more than half the
 * table). The elbow is a true two-bone solve: it sits on the circle the two lengths allow, and the
 * pointer's sweep picks WHERE on that circle, so the forearm's angle on screen follows the pointer
 * (the owner: 180°, parallel to the screen's bottom, swinging to about 110° at the far-left 10 %).
 * Moving the hand outward straightens the elbow (the arm extends). When the hand goes further than
 * the arm reaches (another section, over the chalice) the shoulder leans in after it instead of the
 * arm stretching: `lean` cm, which the shader fades out near the shoulder. The elbow then follows
 * its target on an underdamped spring: a soft hinge that lags a little and overshoots.
 *
 * The screen angle θ is measured clockwise from "pointing left": 180° points right along the bottom
 * of the screen, 110° points up and a little right.
 */

const D = Math.PI / 180;
const smooth = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * The forearm's screen angle for a pointer at u (0 = left edge, 1 = right edge).
 * @param {number} u @param {{sweepFromDeg: number, sweepToDeg: number, sweepU0: number, sweepU1: number}} A
 */
export function sweepDeg(u, A) {
  const k = smooth(A.sweepU0, A.sweepU1, u); // 0 at the far left, 1 from sweepU1 rightward
  return A.sweepToDeg + (A.sweepFromDeg - A.sweepToDeg) * k;
}

/**
 * Screen angle → a unit direction on the table (seat frame), undoing the camera's foreshortening
 * (screen up ≈ table +y × sin(pitch)).
 * @param {number} deg @param {number} pitchDeg
 */
export function tableDir(deg, pitchDeg) {
  const a = (180 - deg) * D;
  const x = Math.cos(a), y = Math.sin(a) / Math.max(0.2, Math.sin(pitchDeg * D));
  const l = Math.hypot(x, y) || 1;
  return { x: x / l, y: y / l };
}

/**
 * The longest the arm gets, shoulder → fingertip (cm): both segments straight plus the hand.
 * @param {{upperLen: number, foreLen: number, handLen?: number}} A
 */
export const armReach = A => A.upperLen + A.foreLen + (A.handLen ?? 18);

/**
 * The shoulder's home for a pointer at u: at the bottom left of your view, swaying a little along
 * the bottom with the sweep (a body shifts with its arm): `xLeft`, `yLeft` at the far left (u ≤
 * sweepU0: left and back, as a body turns to reach across), x, y from sweepU1 rightward. This is what lets the forearm reach 110° on the far left with real lengths.
 * @param {{x: number, y: number, z: number, xLeft?: number, yLeft?: number, xRight?: number, yRight?: number}} S0 @param {number} u
 * @param {{sweepU0: number, sweepU1: number, sweepU2?: number}} A
 */
export function shoulderHome(S0, u, A) {
  const k = smooth(A.sweepU0, A.sweepU1, u);
  const xl = S0.xLeft ?? S0.x, yl = S0.yLeft ?? S0.y;
  // WP-03 pass 2: and on to the right past sweepU1 (the body turns toward a far-right reach)
  const kr = smooth(A.sweepU1, A.sweepU2 ?? 1, u);
  const xr = S0.xRight ?? S0.x, yr = S0.yRight ?? S0.y;
  return { x: xl + (S0.x - xl) * k + (xr - S0.x) * kr, y: yl + (S0.y - yl) * k + (yr - S0.y) * kr, z: S0.z };
}

/**
 * Where the shoulder is for a wrist W: at home, or leaning in along home → W when W is out of reach.
 * @param {{x: number, y: number, z: number}} S0 @param {{x: number, y: number, z: number}} W
 * @param {{upperLen: number, foreLen: number}} A
 */
export function shoulderFor(S0, W, A) {
  const L = A.upperLen + A.foreLen - 0.4;
  const dx = W.x - S0.x, dy = W.y - S0.y, dz = W.z - S0.z, d = Math.hypot(dx, dy, dz);
  if (d <= L) return { x: S0.x, y: S0.y, z: S0.z, lean: 0 };
  const k = (d - L) / d;
  return { x: S0.x + dx * k, y: S0.y + dy * k, z: S0.z + dz * k, lean: d - L };
}

/**
 * The elbow target for a wrist W (seat frame) and pointer u. WP-03 pass 2 (the sweep at every seat
 * count): the forearm lies exactly along the sweep's direction (the owner: ~180° with the hand far right,
 * ~110° far left), its fixed length back from the wrist; the upper arm, its fixed length, runs from
 * that elbow toward the shoulder's home, and the shoulder sits where it ends (a body follows its
 * arm). `lean` is how far the shoulder is from its home beyond `A.leanSlack` (the shader fades the
 * shoulder end out by it). The bones never change length.
 * @param {{x: number, y: number, z: number, xLeft?: number, yLeft?: number}} S0 the shoulder's home
 * @param {{x: number, y: number, z: number}} W  the wrist
 * @param {number} u
 * @param {{upperLen: number, foreLen: number, elbowMinZ: number, sweepFromDeg: number, sweepToDeg: number, sweepU0: number, sweepU1: number, pitchDeg: number, leanSlack?: number, elbowRise?: number}} A
 * @param {number} [_prevPhi] (unused since pass 2; kept for the callers)
 * @returns {{x: number, y: number, z: number, S: {x: number, y: number, z: number, lean: number}, phi: number, fore: number, upper: number, deg: number, hit: boolean}}
 */
export function elbowTarget(S0, W, u, A, _prevPhi) {
  const deg = sweepDeg(u, A);
  const H = shoulderHome(S0, u, A);
  const Lu = A.upperLen, Lf = A.foreLen, slack = A.leanSlack ?? 8, k = A.offDegPerCm ?? 2.5;
  // the elbow: a little above the wrist (a forearm resting toward the table), never below elbowMinZ
  const ez = Math.max(A.elbowMinZ, W.z + (A.elbowRise ?? 1.5));
  const dz = Math.min(Lf - 0.01, Math.abs(ez - W.z));
  const h = Math.sqrt(Lf * Lf - dz * dz);
  /** the pose for a forearm screen angle a: elbow, shoulder, and how far the shoulder left home */
  const pose = (/** @type {number} */ a) => {
    const d = tableDir(a, A.pitchDeg);
    const e = { x: W.x - d.x * h, y: W.y - d.y * h, z: ez };
    let hx = H.x - e.x, hy = H.y - e.y, hz = H.z - e.z;
    const hl = Math.hypot(hx, hy, hz) || 1;
    const S = { x: e.x + hx / hl * Lu, y: e.y + hy / hl * Lu, z: e.z + hz / hl * Lu, lean: 0 };
    return { e, S, off: Math.hypot(S.x - H.x, S.y - H.y, S.z - H.z) };
  };
  // the sweep's angle when the shoulder can stay (near) home; otherwise the forearm turns just
  // enough to keep it there (a far reach: the angle gives way before the body does)
  // (only movement beyond what the reach forces anyway counts: a hand out of reach leans the body
  // in whatever the angle, and that alone must not turn the forearm off the sweep)
  // the usual case: the exact angle keeps the shoulder near home; no search
  const P0 = pose(deg);
  if (P0.off <= slack) return { x: P0.e.x, y: P0.e.y, z: P0.e.z, S: P0.S, phi: deg, fore: Lf, upper: Lu, deg, hit: true };
  // one coarse pass (every 10°): the shoulder's offset per angle, then the cost, then refine
  const offs = [];
  let minOff = Infinity;
  for (let i = 0; i < 36; i++) { const o = pose(deg - 180 + i * 10).off; offs.push(o); if (o < minOff) minOff = o; }
  const free = Math.max(slack, minOff + slack);
  const cost = (/** @type {number} */ a) => Math.abs(a - deg) + k * Math.max(0, pose(a).off - free);
  let best = deg, bc = k * Math.max(0, offs[18] - free);
  for (let i = 0; i < 36; i++) { const c = Math.abs(i * 10 - 180) + k * Math.max(0, offs[i] - free); if (c < bc) { bc = c; best = deg - 180 + i * 10; } }
  if (bc > 0) for (let st = 5; st > 0.1; st /= 2) for (const a of [best - st, best + st]) { const c = cost(a); if (c < bc) { bc = c; best = a; } }
  const P = pose(best);
  P.S.lean = Math.max(0, P.off - slack);
  return { x: P.e.x, y: P.e.y, z: P.e.z, S: P.S, phi: best, fore: Lf, upper: Lu, deg, hit: P.off <= slack };
}

/**
 * The forearm's angle on screen (deg, the sweep's convention) for an elbow and a wrist (seat frame).
 * @param {{x: number, y: number}} E @param {{x: number, y: number}} W @param {number} pitchDeg
 */
export function screenDeg(E, W, pitchDeg) {
  const x = W.x - E.x, y = (W.y - E.y) * Math.sin(pitchDeg * D);
  return 180 - Math.atan2(y, x) / D;
}

/**
 * The soft hinge: a 3D underdamped spring. Mutates `s`.
 * @param {{x: number, y: number, z: number, vx: number, vy: number, vz: number}} s
 * @param {{x: number, y: number, z: number}} target @param {number} dtMs
 * @param {{stiffness: number, damping: number}} K
 */
export function stepElbow(s, target, dtMs, K) {
  let left = Math.min(100, Math.max(0, dtMs)) / 1000;
  while (left > 1e-6) {
    const h = Math.min(left, 1 / 120);
    for (const [p, v] of /** @type {const} */ ([['x', 'vx'], ['y', 'vy'], ['z', 'vz']])) {
      const a = K.stiffness * (target[p] - s[p]) - K.damping * s[v];
      s[v] += a * h;
      s[p] += s[v] * h;
    }
    left -= h;
  }
  return s;
}

/**
 * Where each plate sits along a segment of `n` overlapping plates, each `plateLen` long, over a
 * segment `len` long: evenly spread from 0 to len − plateLen (they overlap like shingles).
 * @param {number} n @param {number} len @param {number} plateLen @returns {number[]}
 */
export function platesAlong(n, len, plateLen) {
  const span = Math.max(0, len - plateLen);
  return Array.from({ length: n }, (_, k) => (n === 1 ? 0 : (k / (n - 1)) * span));
}

/**
 * Pronation spread along the forearm: plate k of n turns by this share of the wrist's roll.
 * @param {number} k @param {number} n @param {number} share
 */
export const twistShareAt = (k, n, share) => share * (k + 1) / (n + 1);

/**
 * WP-05 (item 99): the elbow for a shoulder FIXED at S (seat frame) and a wrist W: a true two-bone
 * solve. The elbow lies on the circle the two fixed lengths allow; WHERE on it (the swivel θ) is
 * chosen so the forearm's screen angle follows the pointer's sweep (item 33: ~180° far right, ~110°
 * far left) while the elbow stays above the mat (`elbowMinZ`), not too high (`elbowMaxZ`), out to
 * the arm's own side (`sideX`: −1 = left of the shoulder → wrist line, a left arm), and near the last
 * θ (no flips). Out of reach: the arm points straight at W and ends short (`short` cm).
 * @param {{x: number, y: number, z: number}} S @param {{x: number, y: number, z: number}} W
 * @param {number} u the pointer's screen x
 * @param {{upperLen: number, foreLen: number, elbowMinZ: number, elbowMaxZ?: number, sideX?: number, maxStepRad?: number, lowPerCm?: number, contDeg?: number, sweepFromDeg: number, sweepToDeg: number, sweepU0: number, sweepU1: number, pitchDeg: number}} A
 * @param {number} [prevTheta]
 * @returns {{x: number, y: number, z: number, theta: number, short: number, deg: number}}
 */
export function fixedElbow(S, W, u, A, prevTheta) {
  const Lu = A.upperLen, Lf = A.foreLen;
  let dx = W.x - S.x, dy = W.y - S.y, dz = W.z - S.z;
  const d0 = Math.hypot(dx, dy, dz) || 1e-6;
  dx /= d0; dy /= d0; dz /= d0;
  const d = Math.min(Math.max(d0, Math.abs(Lu - Lf) + 0.01), Lu + Lf - 0.01);
  const short = Math.max(0, d0 - (Lu + Lf));
  const a = (Lu * Lu - Lf * Lf + d * d) / (2 * d), h = Math.sqrt(Math.max(0, Lu * Lu - a * a));
  const C = { x: S.x + dx * a, y: S.y + dy * a, z: S.z + dz * a };
  // e1: "up" (world z) off the line; e2 = dir × e1 (sideways)
  let ux = -dz * dx, uy = -dz * dy, uz = 1 - dz * dz;
  const ul = Math.hypot(ux, uy, uz) || 1;
  ux /= ul; uy /= ul; uz /= ul;
  const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
  const want = sweepDeg(u, A), side = A.sideX ?? -1, zMax = A.elbowMaxZ ?? 30;
  // the wrist the forearm runs to when the arm is short (the elbow then lies on the straight line)
  const Wr = short > 0 ? { x: S.x + dx * (Lu + Lf), y: S.y + dy * (Lu + Lf) } : W;
  const at = (/** @type {number} */ th) => ({ x: C.x + h * (Math.cos(th) * ux + Math.sin(th) * vx), y: C.y + h * (Math.cos(th) * uy + Math.sin(th) * vy), z: C.z + h * (Math.cos(th) * uz + Math.sin(th) * vz) });
  const cost = (/** @type {number} */ th) => {
    const E = at(th);
    let c = Math.abs(angleWrapDeg(screenDeg(E, Wr, A.pitchDeg) - want)) / 60;
    c += Math.max(0, A.elbowMinZ - E.z) / 3 + Math.max(0, E.z - zMax) / 8;
    // out to the arm's own side of the shoulder → wrist line (a left arm's elbow goes left)
    const lat = (E.x - S.x) * -dy - (E.y - S.y) * -dx; // + = left of the line seen from above
    const sideK = side < 0 ? lat : -lat;
    c += Math.max(0, -sideK) / 6;
    // WP-05 pass 2: a seated arm keeps its elbow low (a mild pull down), and never flips branch: the
    // swivel's change costs enough that the elbow glides instead of jumping to another solution
    c += Math.max(0, E.z - A.elbowMinZ) / (A.lowPerCm ?? 1e9);
    if (prevTheta !== undefined) c += Math.abs(angleWrapDeg((th - prevTheta) / D)) / (A.contDeg ?? 240);
    // a rate limit (per call): further than maxStepRad from the last swivel is ruled out
    if (prevTheta !== undefined && A.maxStepRad && Math.abs(angleWrapDeg((th - prevTheta) / D)) * D > A.maxStepRad + 1e-9) c += 1e3;
    return c;
  };
  let best = prevTheta ?? 0, bc = cost(best);
  for (let i = 0; i < 36; i++) { const th = (i / 36) * 2 * Math.PI, c = cost(th); if (c < bc) { bc = c; best = th; } }
  if (A.maxStepRad && prevTheta !== undefined) for (const f of [-1, -0.5, 0.5, 1]) { const th = prevTheta + f * A.maxStepRad, c = cost(th); if (c < bc) { bc = c; best = th; } }
  for (let st = 0.09; st > 0.002; st /= 2) for (const th of [best - st, best + st]) { const c = cost(th); if (c < bc) { bc = c; best = th; } }
  best = Math.atan2(Math.sin(best), Math.cos(best));
  const E = at(best);
  return { x: E.x, y: E.y, z: E.z, theta: best, short, deg: want };
}
const angleWrapDeg = (/** @type {number} */ a) => ((a % 360) + 540) % 360 - 180;
