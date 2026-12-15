// @ts-check
/**
 * Your slice of the threshold ring (WP-01 addendum item 76, lane R1-S; the owner: "the circle around the
 * chalice is the physical threshold; your part of it is a slice the size of your star section. Keep
 * it visible through the payout").
 *
 * A thin gold arc over the spark ring, spanning exactly your star section. Always faintly lit; through
 * the showdown, the payout, the tally and the end-of-game hold it glows at full strength, so the ring
 * and your slice stay on screen while the money moves. One mesh, one draw call.
 */
import * as THREE from 'three';
import { TABLE } from '../../shared/config.js';
import R1S from '../config/r1s.js';

/** States in which the slice glows fully. @param {any} snap */
export const showing = snap => !!snap && ((snap.state === 'hand' && (snap.step === 'showdown' || snap.step === 'payout')) || snap.state === 'tally');

/**
 * @param {import('../pot/index.js').StageCtx} ctx @param {THREE.Object3D} root
 * @param {{store?: () => any}} [o]
 */
export function createThreshold(ctx, root, o = {}) {
  const C = R1S.threshold;
  const mat = new THREE.MeshBasicMaterial({ name: 'r1s:threshold', color: C.colour, transparent: true, opacity: C.restOpacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
  mesh.name = 'r1s:threshold'; mesh.renderOrder = 5; mesh.position.z = 0.06;
  root.add(mesh);
  let snapFn = o.store ?? null;
  if (!snapFn) import('../net/store.js').then(m => { snapFn = () => m.store.snap; }).catch(() => { /* tests */ });
  let key = '', level = C.restOpacity, last = performance.now(), lastPayout = -1e9;

  /** @param {number} n @param {number} you */
  function place(n, you) {
    const L = ctx.layout();
    const axis = L.seats[you]?.axis ?? -Math.PI / 2;
    const half = Math.PI / n;
    mesh.geometry.dispose();
    mesh.geometry = new THREE.RingGeometry(TABLE.sparkRingR - C.halfWidthCm, TABLE.sparkRingR + C.halfWidthCm, 48, 1, axis - half, half * 2);
  }
  const frame = () => {
    const L = ctx.layout(), n = L.seats.length, you = L.you ?? 0;
    const k = `${n}:${you}`;
    if (k !== key) { key = k; place(n, you); }
    const t = performance.now(), dt = Math.min(100, t - last); last = t;
    const s = snapFn?.();
    if (showing(s)) lastPayout = t;
    // the end screen's hold after the last hand (and a moment after any tally) keeps it lit
    const goal = t - lastPayout < 1500 ? C.showOpacity : C.restOpacity;
    level += Math.sign(goal - level) * Math.min(Math.abs(goal - level), dt / C.fadeMs);
    mat.opacity = level;
    if (Math.abs(goal - level) > 0.001) ctx.wake('threshold');
  };
  const offFrame = ctx.onPhase?.('scene', frame);
  return {
    mesh,
    tick: frame,
    state: () => ({ opacity: +mat.opacity.toFixed(3), visible: mesh.visible, arcDeg: +(THREE.MathUtils.radToDeg(/** @type {any} */ (mesh.geometry).parameters?.thetaLength ?? 0)).toFixed(1) }),
    dispose() { offFrame?.(); root.remove(mesh); mesh.geometry.dispose(); mat.dispose(); },
  };
}
