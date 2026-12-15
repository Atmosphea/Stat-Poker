// @ts-check
/**
 * Whose turn it is (task item 11; flow.md "Betting": no turn timer). Lane B2.
 *
 * The acting player's gilded border pulses warm, a 1.2 s cycle: a warm additive strip laid over
 * the border along that seat's two arm edges, its opacity breathing between `turn.minOpacity` and
 * `turn.maxOpacity`. One mesh and one material for the whole table (one draw call, only while a
 * seat is acting). Reduced motion: a steady glow, no pulse.
 *
 *   const turn = createTurn({ctx, root, layout, anim})
 *   turn.set(seat | null)     start / stop the pulse (seat index in table order)
 *   turn.relayout()           the seat count or your seat changed
 *   turn.state()              {seat, opacity, cycles}
 */
import * as THREE from 'three';
import { offsetPolygon } from './mat-lines.js';
import { clock } from '../kit/util/clock.js';
import B2 from '../config/b2.js';

/**
 * @param {{ctx: any, root: THREE.Object3D, layout: () => any, reduced?: boolean}} host
 */
export function createTurn(host) {
  const T = B2.turn;
  const mat = new THREE.MeshBasicMaterial({ name: 'b2-turn', color: T.colour, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
  mesh.name = 'b2:turn'; mesh.visible = false; mesh.renderOrder = 5; mesh.frustumCulled = false;
  host.root.add(mesh);
  /** @type {number | null} */ let seat = null;
  let opacity = 0, started = 0, off = /** @type {null | (() => void)} */ (null);
  let cycles = 0;
  let held = false;

  /** the border strip along seat `i`'s two arm edges @param {number} i */
  function geometryFor(i) {
    const L = host.layout(), star = L.star, n = star.length;
    const inner = offsetPolygon(star, T.widthCm);
    const idx = [(2 * i - 1 + n) % n, 2 * i, (2 * i + 1) % n];
    /** @type {number[]} */ const pos = [];
    /** @type {number[]} */ const ind = [];
    const z = T.liftCm;
    idx.forEach(j => { pos.push(star[j].x, star[j].y, z, inner[j].x, inner[j].y, z); });
    for (let k = 0; k < idx.length - 1; k++) { const a = k * 2; ind.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(ind);
    return g;
  }
  function rebuild() {
    mesh.geometry.dispose();
    mesh.geometry = seat === null || seat >= host.layout().n ? new THREE.BufferGeometry() : geometryFor(seat);
  }
  function frame() {
    if (seat === null) return false;
    const t = clock.now() - started;
    // breathe for `breatheCycles` cycles, then hold lit at 85 %: a still outline needs no frames
    if (t > T.cycleMs * (T.breatheCycles ?? 2)) {
      if (held) return false;
      held = true; cycles = Math.floor(t / T.cycleMs);
      opacity = T.maxOpacity * 0.85; mat.opacity = opacity;
      return true; // one last frame to paint the held value
    }
    held = false;
    const ph = (t % T.cycleMs) / T.cycleMs;
    cycles = Math.floor(t / T.cycleMs);
    const k = host.reduced ? 1 : 0.5 - 0.5 * Math.cos(ph * Math.PI * 2);
    opacity = T.minOpacity + (T.maxOpacity - T.minOpacity) * k;
    mat.opacity = opacity;
    return true;
  }
  return {
    mesh,
    /** @param {number | null} next */
    set(next) {
      if (next === seat) return;
      seat = next;
      if (seat === null) { mesh.visible = false; mat.opacity = 0; opacity = 0; off?.(); off = null; host.ctx.wake?.('b2:turn'); return; }
      started = clock.now(); held = false; rebuild(); mesh.visible = true;
      off ??= host.ctx.keepAwake?.(() => frame(), 'turn') ?? null;
      frame();
      host.ctx.wake?.('b2:turn');
    },
    relayout() { if (seat !== null) rebuild(); },
    state: () => ({ seat, opacity, cycles, visible: mesh.visible }),
    dispose() { off?.(); host.root.remove(mesh); mesh.geometry.dispose(); mat.dispose(); },
  };
}
