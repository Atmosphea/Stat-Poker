// @ts-check
/**
 * Lightning and pour lines (the owner, table.md "Lightning", "Pour"; a4-table.md item 4). Lane A4.
 *
 *   lightning: a branching orange line from the pot number to a point on the mat (a raiser's
 *     thrown coins), 220 ms, additive, outside the bloom. Midpoint displacement for the main bolt,
 *     a few shorter forks off it; it flashes in and fades.
 *   pour: glowing lines spill over the pour lip and run along a curve across the mat to a seat in
 *     0.9 s: each line is a curve lip → down the bowl's side → along the mat → the seat's towers,
 *     shown as a running segment (head and tail) that the coins can follow.
 */
import * as THREE from 'three';
import { createGlowLines } from './glow-lines.js';
import A4 from '../config/a4.js';
import { rng } from '../kit/util/rng.js';

/** @typedef {{x: number, y: number, z: number}} P3 */

/**
 * A branching bolt from a to b (cm).
 * @param {P3} a @param {P3} b @param {() => number} rand 0…1 @param {{jitter: number, depth: number, branches: number}} o
 * @returns {{pts: P3[], alpha: number}[]}
 */
export function bolt(a, b, rand, o) {
  /** @param {P3} p @param {P3} q @param {number} depth @param {number} amp @returns {P3[]} */
  const split = (p, q, depth, amp) => {
    if (depth <= 0) return [p, q];
    const m = { x: (p.x + q.x) / 2 + (rand() - 0.5) * amp, y: (p.y + q.y) / 2 + (rand() - 0.5) * amp, z: (p.z + q.z) / 2 + (rand() - 0.5) * amp * 0.6 };
    const l = split(p, m, depth - 1, amp / 2), r = split(m, q, depth - 1, amp / 2);
    return [...l, ...r.slice(1)];
  };
  const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const main = split(a, b, o.depth, len * o.jitter);
  const out = [{ pts: main, alpha: 1 }];
  for (let k = 0; k < o.branches; k++) {
    const i = Math.floor((0.2 + rand() * 0.55) * (main.length - 1));
    const p = main[i], q = main[Math.min(main.length - 1, i + 4)];
    const dir = { x: q.x - p.x, y: q.y - p.y, z: q.z - p.z };
    const s = 0.35 + rand() * 0.4;
    const end = { x: p.x + dir.x * 3 * s + (rand() - 0.5) * len * 0.18, y: p.y + dir.y * 3 * s + (rand() - 0.5) * len * 0.18, z: Math.max(0.2, p.z + dir.z * 3 * s - rand() * 2) };
    out.push({ pts: split(p, end, o.depth - 2, len * o.jitter * 0.5), alpha: 0.55 });
  }
  return out;
}

/**
 * @param {{anim: import('./animator.js').Animator}} host
 */
export function createLightning(host) {
  const L = A4.lightning;
  const lines = createGlowLines({ name: 'pot:lightning', capacity: 600, colour: L.colour, widthCm: L.widthCm, core: 0.5 });
  const rand = rng.fork();
  let strikes = 0;
  return {
    mesh: lines.mesh, lines,
    get strikes() { return strikes; },
    /** @param {P3} from @param {P3} to @returns {Promise<void>} */
    strike(from, to) {
      strikes++;
      lines.set(bolt(from, to, () => rand.next(), L));
      lines.mesh.visible = true;
      return host.anim.run(L.ms, k => {
        // flash in fast, flicker, fade
        const f = k < 0.12 ? k / 0.12 : (1 - k) * (0.75 + 0.25 * Math.sin(k * 60));
        lines.uniforms.uOpacity.value = Math.max(0, f) * 1.4;
        if (k > 0.45 && k < 0.5) lines.set(bolt(from, to, () => rand.next(), L)); // a re-strike flicker
        if (k >= 1) lines.mesh.visible = false;
      }, 'lightning');
    },
    dispose() { lines.dispose(); },
  };
}

/**
 * The curve a pour line runs along: over the lip, down the bowl, along the mat to the seat.
 * @param {P3} lip @param {{x: number, y: number}} to (table cm) @param {number} k line index 0…1 (spread) @param {number} potR
 * @returns {P3[]}
 */
export function pourCurve(lip, to, k, potR) {
  const out = Math.hypot(lip.x, lip.y) || 1;
  const ox = lip.x / out, oy = lip.y / out;
  const spread = (k - 0.5) * 2.2;
  const px = -oy, py = ox; // across the spout
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(lip.x - ox * 0.6, lip.y - oy * 0.6, lip.z - 0.3),
    new THREE.Vector3(lip.x + ox * 0.8 + px * spread * 0.2, lip.y + oy * 0.8 + py * spread * 0.2, lip.z + 0.4),
    new THREE.Vector3(lip.x + ox * 2.2 + px * spread * 0.5, lip.y + oy * 2.2 + py * spread * 0.5, lip.z * 0.45),
    new THREE.Vector3(ox * (potR + 3.5) + px * spread, oy * (potR + 3.5) + py * spread, 0.35),
    new THREE.Vector3((ox * (potR + 3.5) + to.x) / 2 + px * spread * 1.4, (oy * (potR + 3.5) + to.y) / 2 + py * spread * 1.4, 0.3),
    new THREE.Vector3(to.x + px * spread * 0.8, to.y + py * spread * 0.8, 0.3),
  ], false, 'centripetal');
  return curve.getPoints(70).map(v => ({ x: v.x, y: v.y, z: v.z }));
}

/**
 * @param {{anim: import('./animator.js').Animator}} host
 */
export function createPour(host) {
  const P = A4.pour;
  const lines = createGlowLines({ name: 'pot:pour', capacity: 600, colour: P.colour, widthCm: P.widthCm, core: 0.45 });
  let pours = 0;
  return {
    mesh: lines.mesh, lines,
    get pours() { return pours; },
    /**
     * @param {P3} lip pour lip (table cm, world) @param {{x: number, y: number}} to @param {number} potR
     * @param {(k: number) => void} [onProgress] the coins can follow the head
     */
    to(lip, to, potR, onProgress) {
      pours++;
      lines.set(Array.from({ length: P.lines }, (_, i) => ({ pts: pourCurve(lip, to, P.lines > 1 ? i / (P.lines - 1) : 0.5, potR), alpha: i === Math.floor(P.lines / 2) ? 1 : 0.7 })));
      lines.mesh.visible = true;
      lines.uniforms.uOpacity.value = 1;
      return host.anim.run(P.ms, k => {
        const h = k * (1 + P.tail);
        lines.uniforms.uHead.value = Math.min(1.0001, h);
        lines.uniforms.uTail.value = h - P.tail - (k > 0.9 ? (k - 0.9) * 4 : 0);
        onProgress?.(Math.min(1, h));
        if (k >= 1) { lines.mesh.visible = false; lines.uniforms.uHead.value = 2; lines.uniforms.uTail.value = -1; }
      }, 'pour');
    },
    dispose() { lines.dispose(); },
  };
}
