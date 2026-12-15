// @ts-check
/**
 * Switching the table material, animated (WP-02 item 68; lane P). the owner: "the old cloth is pulled into
 * the centre under the chalice, and the new one is tossed in from the dealer and unfolds into its
 * points around the chalice."
 *
 * Wraps `stage.table.setMat` (lane C's table; its own code is untouched). When the mat changes, two
 * stand-in cloths take over from the mat mesh for about 2.5 s, both sharing the mat's geometry layout
 * and the real materials (so the first frame matches exactly: no blink):
 *
 *   pull    the old cloth's vertices slide in to the chalice's foot, the centre first and the points
 *           last (cloth dragged from the middle), rippling up as they bunch, then it is gone under it
 *   toss    the new cloth starts as a bundle by the dealer (the seat with the crown), flies in a low
 *           arc to the centre and unfolds outward from the chalice: each vertex leaves the bundle as
 *           the unfold front reaches it, overshoots a little in height (a cloth flutter) and settles
 *
 * Then the real mat mesh shows again with the new material. A hue-only change on velvet stays instant.
 * Sounds: `cloth.pull`, `cloth.toss`. Pure helper `clothAt` (one vertex's place at time k) is unit tested.
 */
import * as THREE from 'three';
import C from '../config/r2p.js';
import { clock } from '../kit/util/clock.js';
import { engine } from '../kit/audio/index.js';
import { seatAngle } from '../../shared/layout.js';
import { clothAt, smooth } from './cloth-path.js';

const W = C.swap;
export { clothAt };

/** @param {{stage: any, bus: {emit: Function}}} o */
export function startClothSwap(o) {
  const stage = o.stage, table = stage.table, ctx = stage.ctx;
  if (!table?.setMat) return { state: () => ({ wrapped: false }) };
  const real = table.setMat.bind(table);
  let shown = /** @type {string|null} */ (null), busy = false, runs = 0;
  /** @type {{phase: string, k: number}} */ let now = { phase: 'idle', k: 0 };
  /** @type {THREE.Mesh[]} */ let temps = [];

  /** a stand-in cloth sharing the mat's current geometry @param {THREE.Material} m */
  function standIn(m) {
    const star = /** @type {THREE.Mesh} */ (table.matMesh);
    const g = star.geometry.clone();
    const mesh = new THREE.Mesh(g, m);
    mesh.name = 'r2p:cloth'; mesh.receiveShadow = true; mesh.castShadow = false; mesh.frustumCulled = false;
    mesh.position.copy(star.position); mesh.rotation.copy(star.rotation); mesh.scale.copy(star.scale);
    star.parent?.add(mesh);
    temps.push(mesh);
    const rest = Float32Array.from(/** @type {Float32Array} */ (g.attributes.position.array));
    let reach = 1;
    for (let i = 0; i < rest.length; i += 3) reach = Math.max(reach, Math.hypot(rest[i], rest[i + 1]));
    return { mesh, rest, reach };
  }
  /** @param {{mesh: THREE.Mesh, rest: Float32Array, reach: number}} c @param {'pull'|'toss'} kind @param {number} k @param {{x: number, y: number, z: number}} [from] */
  function pose(c, kind, k, from) {
    const a = /** @type {THREE.BufferAttribute} */ (c.mesh.geometry.attributes.position), arr = /** @type {Float32Array} */ (a.array), R = c.rest;
    const pt = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < R.length; i += 3) {
      pt.x = R[i]; pt.y = R[i + 1]; pt.z = R[i + 2];
      const q = clothAt(kind, pt, Math.hypot(pt.x, pt.y) / c.reach, k, from);
      arr[i] = q.x; arr[i + 1] = q.y; arr[i + 2] = q.z;
    }
    a.needsUpdate = true;
    c.mesh.geometry.computeVertexNormals();
  }
  const run = (/** @type {number} */ ms, /** @type {(k: number) => void} */ f) => new Promise(resolve => {
    const t0 = clock.now();
    const tick = () => { const k = Math.min(1, (clock.now() - t0) / ms); f(k); ctx.wake('cloth'); if (k < 1) clock.after(16, tick); else resolve(undefined); };
    tick();
  });

  /** @param {string} name @param {number} [hue] */
  async function swap(name, hue) {
    const star = /** @type {THREE.Mesh} */ (table.matMesh);
    const oldMat = star.material;
    real(name, hue);
    const newMat = star.material;
    if (oldMat === newMat || busy || !ctx.renderer) return;
    busy = true; runs++;
    o.bus.emit('table:cloth', { phase: 'start', mat: name });
    const old = standIn(/** @type {THREE.Material} */ (oldMat));
    const neu = standIn(/** @type {THREE.Material} */ (newMat));
    star.visible = false;
    // the dealer: the seat with the crown, just off the table's edge, a little up
    const L = stage.layout(), dealer = stage.pot?.crown?.seat ?? 0;
    const a = seatAngle(L.n, Math.min(dealer, L.n - 1), L.you);
    const from = { x: Math.cos(a) * 80, y: Math.sin(a) * 80, z: 25 };
    neu.mesh.visible = false;
    try { engine.play('cloth.pull', {}); } catch { /* optional */ }
    // the old cloth slides in; the new one is thrown in as it goes
    const pulling = run(W.pullMs, k => { now = { phase: 'pull', k }; pose(old, 'pull', k); if (k >= 1) old.mesh.visible = false; });
    await run(W.pullMs * 0.45, () => {});
    try { engine.play('cloth.toss', { pan: Math.max(-0.8, Math.min(0.8, Math.cos(a) * 0.8)) }); } catch { /* optional */ }
    neu.mesh.visible = true;
    // the bundle's flight: the whole cloth bunched at the bundle point, arcing to the centre
    await run(W.tossMs, k => {
      now = { phase: 'toss', k };
      const e = smooth(k);
      const b = { x: from.x * (1 - e), y: from.y * (1 - e), z: from.z * (1 - e) + Math.sin(e * Math.PI) * 18 + 2 * e };
      pose(neu, 'toss', 0, b);
    });
    await pulling;
    // it unfolds into its points round the chalice
    await run(W.unfoldMs, k => { now = { phase: 'unfold', k }; pose(neu, 'toss', k, { x: 0, y: 0, z: 2 }); });
    star.visible = true;
    for (const t of temps) { t.parent?.remove(t); t.geometry.dispose(); }
    temps = [];
    now = { phase: 'idle', k: 0 };
    busy = false;
    o.bus.emit('table:cloth', { phase: 'end', mat: name });
  }

  // every change goes through swap: it animates only when the mat's material really changes (a
  // velvet hue change keeps the material; the first mat on the table has nothing to pull away)
  // WP-04 item 6: a change that arrives while the show plays (the draw, the showdown, the payout…) or while
  // another swap runs waits until the show is idle, so everyone sees the pull, the toss and the unfold
  // (at most `W.deferMaxMs`; a hue-only change on the same velvet stays instant)
  /** @type {{name: string, hue: number | undefined, at: number} | null} */ let queued = null;
  let deferred = 0;
  const showBusy = () => !!stage.show?.busy?.();
  const same = (/** @type {string} */ name) => /** @type {any} */ (table.matMesh)?.material?.name?.includes?.(name);
  function flush() {
    if (!queued) return;
    if ((busy || showBusy()) && clock.now() - queued.at < W.deferMaxMs) { clock.after(200, flush); return; }
    const q = queued; queued = null;
    if (busy) { real(q.name, q.hue); return; }
    void swap(q.name, q.hue);
  }
  table.setMat = (/** @type {string} */ name, /** @type {number} */ hue) => {
    shown = name;
    if (!table.matMesh?.visible) { queued = null; return real(name, hue); }
    if (same(name) && !queued) return real(name, hue); // velvet's hue: no cloth change
    if (busy || showBusy()) {
      if (!queued) { deferred++; clock.after(200, flush); }
      queued = { name, hue, at: queued?.at ?? clock.now() };
      return;
    }
    void swap(name, hue);
  };
  o.bus.on?.('show:idle', () => { if (queued) clock.after(120, flush); });

  return {
    swap,
    state: () => ({ wrapped: true, busy, runs, ...now, k: +now.k.toFixed(3), shown, queued: queued?.name ?? null, deferred, showBusy: showBusy() }),
  };
}
