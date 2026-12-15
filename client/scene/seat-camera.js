// @ts-check
/**
 * The seat camera (the owner, table.md "Camera"): behind your seat, field of view 30°, pitched 55° down,
 * framing the whole mat with your installation nearest. It eases 8% toward your installation while
 * your card is up. Lane F, stage 1 (not frozen; A4/B1 may read `read()`).
 *
 * WP-02 lane P (items 53–59): the scroll zoom (client/scene/zoom.js) hands this rig a view each
 * frame (`setView({fov, target, position?})`): the camera stays at your eye and tilts toward what you
 * zoom on, narrowing its field of view; hyper zoom also moves it (`position`). null = the plain view.
 *
 * Your seat is always at the bottom of the screen (shared/layout.js draws the table turned so your
 * axis points to −y), so the camera sits on the −y side looking up the table, z up.
 *
 * `version` goes up whenever the camera moves (render-on-demand wakes on it, like the build's rig).
 */
import * as THREE from 'three';
import { CAMERA, TABLE, TIMING } from '../../shared/config.js';
import { layoutFor, rectCorners, toTable } from '../../shared/layout.js';
import { ease } from '../kit/util/ease.js';

/** Framing extras (WP-02 item 65): the podium's margin (cm, lane C's r2c podium) and the card strip at the bottom (NDC, ≈ its 5 vh peek). */
const FRAME = { podiumCm: 1.6, cardNdc: 0.11, towerCm: 9, pedestalCm: 3.6 };
/** WP-03 pass 2 (item 65): your section's tip at least this far under the bottom edge (px), your lowest control this far above the card's peek (px) */
export const FRAME2 = { tipPx: 26, ctlPx: 0, pedestalPadCm: 0.6, topMargin: 0.025, farSlackPx: 14,
  /** WP-04 item 7: the status ribbon (ui.css .sp-ribbon: top 12 px, ~31 px tall, up to ~620 px wide, centred):
   * frame points within `bannerHalfPx` of the screen's middle stay `bannerPx` below the top */
  bannerPx: 48, bannerHalfPx: 330 };

const D = Math.PI / 180;

/**
 * Points the frame must hold (WP-02 items 65, 66; lane P): the podium's outline (the star pushed out
 * by the gilded border and the podium's margin) except your own section's outer tip, the chalice's
 * top, and ALL your own controls at their full height (pass 3, requests/wp02-c.md 4: the owner wants only
 * the tip out of view, never your controls): the deboss panel, the Check/Fold rings, the six towers
 * at their tallest (20 coins), the inkwell and the pedestal with its All-in token and counter.
 * @param {number} n @param {number} you @returns {THREE.Vector3[]}
 */
export function framePoints(n, you) {
  const L = layoutFor(n, you);
  const grow = TABLE.borderCm + FRAME.podiumCm;
  const mine = L.angles?.[you] ?? -Math.PI / 2;
  let far = -1, farR = -1;
  L.star.forEach((p, i) => {
    const a = Math.atan2(p.y, p.x), d = Math.abs(Math.atan2(Math.sin(a - mine), Math.cos(a - mine))), r = Math.hypot(p.x, p.y);
    if (d < 0.05 && r > farR) { far = i; farR = r; }
  });
  const pts = [];
  L.star.forEach((p, i) => {
    if (i === far) return;
    const r = Math.hypot(p.x, p.y) || 1;
    pts.push(new THREE.Vector3(p.x + p.x / r * grow, p.y + p.y / r * grow, 0));
  });
  pts.push(new THREE.Vector3(0, 0, 34)); // the chalice's top
  for (const v of ownControls(L.seats[you])) pts.push(v);
  return pts;
}

/**
 * Your own controls as points (table cm, z up), each widened by a little so nothing touches the edge.
 * @param {any} S the seat's anchors (layout.js `anchors`) @returns {THREE.Vector3[]}
 */
export function ownControls(S) {
  /** @type {THREE.Vector3[]} */ const out = [];
  if (!S) return out;
  const rect = (/** @type {any} */ r, /** @type {number} */ z, /** @type {number} */ pad) => { for (const c of rectCorners({ ...r, w: r.w + 2 * pad, h: r.h + 2 * pad })) for (const zz of [0, z]) out.push(new THREE.Vector3(c.x, c.y, zz)); };
  const circ = (/** @type {any} */ c, /** @type {number} */ z) => { for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; for (const zz of [0, z]) out.push(new THREE.Vector3(c.x + Math.cos(a) * c.r, c.y + Math.sin(a) * c.r, zz)); } };
  rect(S.deboss, 0.5, 0.5);
  circ(S.check, 0.5); circ(S.fold, 0.5);
  for (const t of S.towers ?? []) circ({ ...t, r: t.r + 0.4 }, FRAME.towerCm);
  if (S.inkwell) circ(S.inkwell, 3);
  rect(S.pedestal, FRAME.pedestalCm, FRAME2.pedestalPadCm); // WP-03 pass 2: 1.2 → 0.6 cm (the card margin below it stays)
  return out;
}

/**
 * Solve the framing: the camera looks along the fixed pitch; find the target point on the seat
 * axis and the distance so every frame point fits inside the view with `margin` (NDC units) to
 * spare, centred vertically. Pure (no renderer), so it is unit tested.
 * @param {number} aspect width ÷ height @param {THREE.Vector3[]} pts
 * @param {{fovDeg?: number, pitchDeg?: number, margin?: number, marginBottom?: number}} [o]
 * @returns {{target: THREE.Vector3, distance: number, position: THREE.Vector3}}
 */
export function solveFraming(aspect, pts, o = {}) {
  const fov = o.fovDeg ?? CAMERA.fovDeg, pitch = (o.pitchDeg ?? CAMERA.pitchDeg) * D, margin = o.margin ?? 0.04;
  const bottom = o.marginBottom ?? margin + FRAME.cardNdc;
  const cam = new THREE.PerspectiveCamera(fov, aspect, 1, 5000);
  cam.up.set(0, 0, 1);
  // looking up the table (+y) and down: dir = (0, cos p, −sin p)
  const dir = new THREE.Vector3(0, Math.cos(pitch), -Math.sin(pitch));
  const target = new THREE.Vector3(0, 0, 0);
  const v = new THREE.Vector3();
  const place = (/** @type {number} */ dist) => {
    cam.position.copy(target).addScaledVector(dir, -dist);
    cam.lookAt(target);
    cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  };
  const extent = (/** @type {number} */ dist) => {
    place(dist);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of pts) {
      v.copy(p).project(cam);
      x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
    }
    return { x0, x1, y0, y1 };
  };
  let dist = 300;
  for (let iter = 0; iter < 6; iter++) {
    // distance: binary search the smallest that fits
    let lo = 40, hi = 3000;
    for (let k = 0; k < 40; k++) {
      const mid = (lo + hi) / 2, e = extent(mid);
      const fits = e.x0 >= -1 + margin && e.x1 <= 1 - margin && e.y0 >= -1 + bottom && e.y1 <= 1 - margin;
      if (fits) hi = mid; else lo = mid;
    }
    dist = hi;
    // centre vertically by sliding the target along your axis (never sideways: your installation
    // stays at the bottom centre, even when the slider boxes make the table lopsided)
    const e = extent(dist);
    // centred in the room left above the card strip
    const cy = (e.y0 + e.y1) / 2 - (bottom - margin) / 2;
    if (Math.abs(cy) < 1e-4) break;
    // NDC → table cm near the target: one NDC unit ≈ dist × tan(fov/2) / sin(pitch) along y
    const halfH = dist * Math.tan(fov * D / 2);
    target.y += cy * halfH / Math.sin(pitch);
  }
  place(dist);
  return { target: target.clone(), distance: dist, position: cam.position.clone() };
}

/**
 * WP-03 pass 2 (item 65, requests/wp03-c.md 2): the framing with your own section's bottom tip as a
 * hard constraint. The plain solve left the tip 6–24 px under the bottom edge (it was only excluded,
 * never pushed out). Here, for each camera distance, the target slides along your axis between two
 * bounds: far enough that the tip (and its gilded border) is at least `FRAME2.tipPx` below the bottom
 * edge and the top of the table keeps its margin, near enough that your lowest control stays
 * `FRAME2.ctlPx` above the card's peek. The nearest distance where both hold (and the sides fit) wins:
 * the biggest table. Pure (no renderer).
 * @param {number} aspect @param {number} n @param {number} you
 * @param {{heightPx?: number, fovDeg?: number, pitchDeg?: number}} [o]
 * @returns {{target: THREE.Vector3, distance: number, position: THREE.Vector3, tipPx: number, ctlPx: number, topPx: number, pass: number}}
 */
export function frameSeat(aspect, n, you, o = {}) {
  const H = o.heightPx ?? 900, fov = o.fovDeg ?? CAMERA.fovDeg, pitch = (o.pitchDeg ?? CAMERA.pitchDeg) * D;
  const toNdc = (/** @type {number} */ px) => px * 2 / H;
  const L = layoutFor(n, you), mine = L.angles?.[you] ?? -Math.PI / 2, ax = Math.cos(mine), ay = Math.sin(mine);
  let tip = L.star[0], best = -Infinity;
  for (const p of L.star) { const d = p.x * ax + p.y * ay; if (d > best) { best = d; tip = p; } }
  const tr = Math.hypot(tip.x, tip.y) || 1;
  // the star's own tip and the outside of its gilded border: both must be out of view
  const tips = [new THREE.Vector3(tip.x, tip.y, 0), new THREE.Vector3(tip.x + tip.x / tr * TABLE.borderCm, tip.y + tip.y / tr * TABLE.borderCm, 0)];
  const ctl = ownControls(L.seats[you]);
  const rest = framePoints(n, you);
  const W = H * aspect, bannerX = FRAME2.bannerHalfPx * 2 / W;
  let banner = toNdc(FRAME2.bannerPx);
  /** the highest point's room under the top: under the ribbon it needs the ribbon's height */
  const topOk = (/** @type {THREE.Vector3[]} */ pts) => { for (const p of pts) { v.copy(p).project(cam); if (v.y > 1 - (Math.abs(v.x) < bannerX ? Math.max(margin, banner) : margin)) return false; } return true; };
  let margin = FRAME2.topMargin; const tipNdc = toNdc(FRAME2.tipPx), ctlBottom = toNdc(Math.max(28, 0.05 * H) + 4) + toNdc(FRAME2.ctlPx); // the card's peek (max(28 px, 5 vh), ui.css) + 4 px
  const cam = new THREE.PerspectiveCamera(fov, aspect, 1, 5000);
  cam.up.set(0, 0, 1);
  const dir = new THREE.Vector3(0, Math.cos(pitch), -Math.sin(pitch));
  const target = new THREE.Vector3(), v = new THREE.Vector3();
  const place = (/** @type {number} */ dist, /** @type {number} */ ty) => {
    target.set(0, ty, 0);
    cam.position.copy(target).addScaledVector(dir, -dist); cam.lookAt(target);
    cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  };
  const ys = (/** @type {THREE.Vector3[]} */ pts, /** @type {'min'|'max'} */ k) => { let r = k === 'min' ? Infinity : -Infinity; for (const p of pts) { v.copy(p).project(cam); r = k === 'min' ? Math.min(r, v.y) : Math.max(r, v.y); } return r; };
  const xs = (/** @type {THREE.Vector3[]} */ pts) => { let r = 0; for (const p of pts) { v.copy(p).project(cam); r = Math.max(r, Math.abs(v.x)); } return r; };
  // the target y where f(ty) crosses (f grows with ty: moving the target up the table moves everything down the screen)
  const solveTy = (/** @type {number} */ dist, /** @type {(ty: number) => boolean} */ ok, /** @type {boolean} */ lowest) => {
    let lo = -400, hi = 400;
    for (let k = 0; k < 36; k++) { const mid = (lo + hi) / 2; if (ok(mid) === lowest) hi = mid; else lo = mid; }
    return lowest ? hi : lo;
  };
  /** @param {number} dist */
  const tryDist = dist => {
    // lowest ty: the tip out (its highest point under the edge by tipNdc) and the top inside its margin
    const tyTip = solveTy(dist, ty => { place(dist, ty); return ys(tips, 'max') <= -1 - tipNdc; }, true);
    const tyTop = solveTy(dist, ty => { place(dist, ty); return topOk(rest); }, true);
    // highest ty: your lowest control above the card's peek, and every other frame point still on screen
    const tyCtl = solveTy(dist, ty => { place(dist, ty); return ys(ctl, 'min') >= -1 + ctlBottom && ys(rest, 'min') >= -1 + 0.005; }, false);
    const lo = Math.max(tyTip, tyTop);
    if (lo > tyCtl) return null;
    const ty = lo + (tyCtl - lo) * 0.4;
    place(dist, ty);
    if (xs(rest) > 1 - margin) return null;
    return ty;
  };
  // the nearest distance that works (the biggest table); scan, then refine inside the step. On a
  // short window the far podium's margin gives first (down to the gilded border's edge), never the
  // tip or your controls.
  let found = -1, tyFound = 0, pass = 0;
  for (const m of [FRAME2.topMargin, 0, toNdc(-FRAME2.farSlackPx)]) {
    margin = m;
    // a short window gives the ribbon's room up last (the old framing)
    if (m < 0) banner = m;
    for (let d = 120; d <= 900; d += 4) { const ty = tryDist(d); if (ty !== null) { found = d; tyFound = ty; break; } }
    if (found >= 0) break;
    pass++;
  }
  if (found < 0) {
    // nothing satisfies both (a very tall window): the plain framing
    const f = solveFraming(aspect, rest, { fovDeg: fov, pitchDeg: o.pitchDeg });
    return { ...f, tipPx: NaN, ctlPx: NaN, topPx: NaN, pass };
  }
  let lo = found - 4, hi = found;
  for (let k = 0; k < 12; k++) { const mid = (lo + hi) / 2, ty = tryDist(mid); if (ty !== null) { hi = mid; tyFound = ty; } else lo = mid; }
  place(hi, tyFound);
  const px = (/** @type {number} */ ndc) => (1 - ndc) / 2 * H;
  const out = { target: target.clone(), distance: hi, position: cam.position.clone(), tipPx: px(ys(tips.slice(0, 1), 'max')) - H, ctlPx: H - px(ys(ctl, 'min')), topPx: px(ys(rest, 'max')), pass };
  return out;
}

/**
 * @param {{n: number, you: number, aspect: number}} o
 */
export function createSeatCamera(o) {
  const camera = new THREE.PerspectiveCamera(CAMERA.fovDeg, o.aspect, 5, 2500);
  camera.name = 'seat-camera';
  camera.up.set(0, 0, 1);
  let n = o.n, you = o.you, aspect = o.aspect, heightPx = 900;
  /** solves are memoised (≈ 35 ms each; the lobby re-solves as seats fill) */
  const memo = new Map();
  const solve = () => {
    const key = `${aspect.toFixed(4)}|${n}|${you}|${heightPx}`;
    let f = memo.get(key);
    if (!f) { f = frameSeat(aspect, n, you, { heightPx }); if (memo.size > 64) memo.clear(); memo.set(key, f); }
    return f;
  };
  let base = solve();
  /** the card's ease: 0 = framing the table, 1 = 8% toward your installation */
  let k = 0, from = 0, to = 0, t0 = 0, dur = 1;
  let version = 0;
  /** test/debug override: a fixed position and target */
  /** @type {{position: THREE.Vector3, target: THREE.Vector3} | null} */
  let override = null;
  const pos = new THREE.Vector3(), tgt = new THREE.Vector3(), lastTgt = new THREE.Vector3(1e9, 0, 0);
  /** WP-02 lane P: the zoom's view on top of the framing (null = none) */
  /** @type {{fov: number, target?: THREE.Vector3|null, position?: THREE.Vector3|null} | null} */
  let view = null;
  const eye = new THREE.Vector3(), look = new THREE.Vector3();

  /** Your installation's centre on the table (between the deboss panel and the pedestal). */
  const installation = () => {
    const a = layoutFor(n, you).seats[you].axis;
    const p = toTable(a, (TABLE.anchors.deboss.d + TABLE.anchors.pedestal.d) / 2, 0);
    return new THREE.Vector3(p.x, p.y, 0);
  };

  function apply() {
    if (override) { pos.copy(override.position); tgt.copy(override.target); }
    else {
      const s = CAMERA.cardEase * k;
      // 8% of the way toward your installation: the target slides toward it and the camera dollies in
      tgt.copy(base.target).lerp(installation(), s);
      const dir = new THREE.Vector3().subVectors(base.target, base.position).normalize();
      pos.copy(tgt).addScaledVector(dir, -base.distance * (1 - s));
    }
    eye.copy(pos); look.copy(tgt);
    if (view && !override) {
      if (view.position) pos.copy(view.position);
      if (view.target) tgt.copy(view.target);
    }
    const fov = view && !override ? view.fov : CAMERA.fovDeg;
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); version++; }
    if (!camera.position.equals(pos) || !lastTgt.equals(tgt)) version++;
    lastTgt.copy(tgt);
    camera.position.copy(pos);
    camera.lookAt(tgt);
    camera.updateMatrixWorld();
  }
  apply();

  return {
    camera,
    get version() { return version; },
    /** @param {number} w @param {number} h */
    resize(w, h) {
      aspect = Math.max(0.1, w / Math.max(1, h));
      heightPx = Math.max(1, h);
      camera.aspect = aspect; camera.updateProjectionMatrix();
      base = solve();
      version++; apply();
    },
    /** A new seat count or seat. @param {number} nextN @param {number} nextYou */
    setSeats(nextN, nextYou) { n = nextN; you = nextYou; base = solve(); version++; apply(); },
    /**
     * Your card is up (ease 8% toward your installation over the card's 350 ms) or down (300 ms).
     * @param {boolean} up @param {number} now  clock ms
     */
    setCard(up, now) {
      from = k; to = up ? 1 : 0; t0 = now; dur = up ? TIMING.cardRaiseMs : TIMING.cardDropMs;
    },
    /** Advance the ease. @param {number} now clock ms @returns {boolean} moving */
    update(now) {
      if (k === to) return false;
      const u = Math.min(1, (now - t0) / dur);
      k = from + (to - from) * ease.inOutCubic(u);
      if (u >= 1) k = to;
      apply();
      return true;
    },
    /** WP-02 lane P: the zoom's view (null = the plain framing). @param {{fov: number, target?: THREE.Vector3|null, position?: THREE.Vector3|null} | null} v */
    setView(v) { view = v; apply(); },
    /** Your eye (the framing's camera position, card ease included) and where it looks. */
    eye: () => ({ position: eye.clone(), target: look.clone() }),
    /** Tests: pin the camera. @param {{position: number[], target: number[]} | null} o2 */
    override(o2) { override = o2 ? { position: new THREE.Vector3(...o2.position), target: new THREE.Vector3(...o2.target) } : null; version++; apply(); },
    read() {
      return {
        fovDeg: camera.fov, pitchDeg: +(Math.asin(-new THREE.Vector3().subVectors(tgt, camera.position).normalize().z) / D).toFixed(3),
        position: camera.position.toArray().map(x => +x.toFixed(2)), target: tgt.toArray().map(x => +x.toFixed(2)),
        distance: +camera.position.distanceTo(tgt).toFixed(2), card: +k.toFixed(3), frame: { tipPx: +base.tipPx.toFixed(1), ctlPx: +base.ctlPx.toFixed(1), topPx: +base.topPx.toFixed(1), pass: base.pass }, n, you, aspect: +aspect.toFixed(3), zoomed: !!view,
      };
    },
  };
}
