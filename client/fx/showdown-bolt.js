// @ts-check
/**
 * The showdown's lightning (WP-05 item 96; lane P). the owner: "the chalice strikes lightning to each player,
 * reading their value". The raise strike (A4's 220 ms orange hairline) is far too slight for that, so the
 * showdown has its own bolt: thick, white-hot core in a violet-gold glow, from the chalice's rim to the seat's
 * panel, re-striking three times over ~700 ms, with an impact flash on the mat (a soft disc of light where it
 * lands). One glow-line mesh (one draw) for every live bolt plus one flash mesh; both hidden when idle.
 */
import * as THREE from 'three';
import { createGlowLines } from './glow-lines.js';
import { bolt } from './strikes.js';
import { rng } from '../kit/util/rng.js';

export const BOLT = Object.freeze({ ms: 720, restrikes: 3, widthCm: 0.75, colour: '#d8c4ff', branches: 5, jitter: 0.2, depth: 7, flashR: 7 });

/** @typedef {{x: number, y: number, z: number}} P3 */

/**
 * @param {{scene: THREE.Scene, anim: {run: (ms: number, f: (k: number) => void, label?: string) => Promise<void>}, wake?: (r: string) => void}} o
 */
export function createShowdownBolt(o) {
  const lines = createGlowLines({ name: 'r2p:showdown-bolt', capacity: 1400, colour: BOLT.colour, widthCm: BOLT.widthCm, core: 0.42 });
  o.scene.add(lines.mesh);
  const flashMat = new THREE.ShaderMaterial({
    name: 'r2p:showdown-flash', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    uniforms: { uA: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform float uA; varying vec2 vUv; void main(){ float d = length(vUv - .5) * 2.; float a = smoothstep(1., 0., d); gl_FragColor = vec4(vec3(1., .86, .62) * a * a * uA, 1.); }',
  });
  /** @type {THREE.Mesh[]} */ const flashes = [];
  const flashGeo = new THREE.PlaneGeometry(BOLT.flashR * 2, BOLT.flashR * 2);
  // WP-06 item 3: a hidden keeper holds the flash's program (the stage's background warm-up compiles it), so the first
  // strike of a showdown, and every one after (each flash's clone is disposed), never links a shader mid-play
  const keeper = new THREE.Mesh(flashGeo, flashMat); keeper.name = 'r2p:showdown-flash-keeper'; keeper.visible = false; keeper.frustumCulled = false;
  o.scene.add(keeper);
  const rand = rng.fork();
  /** @type {Set<{from: P3, to: P3, strokes: any[], k: number}>} */ const live = new Set();
  let strikes = 0;
  const rebuild = () => {
    const all = [];
    for (const b of live) for (const s of b.strokes) all.push(s);
    lines.set(all);
    lines.mesh.visible = all.length > 0;
  };
  const flash = () => {
    const m = new THREE.Mesh(flashGeo, flashMat.clone()); m.name = 'r2p:showdown-flash'; m.renderOrder = 19; m.frustumCulled = false;
    o.scene.add(m); flashes.push(m); return m;
  };
  return {
    mesh: lines.mesh,
    get strikes() { return strikes; },
    /** @param {P3} from @param {P3} to @returns {Promise<void>} */
    strike(from, to) {
      strikes++;
      const b = { from, to, strokes: bolt(from, to, () => rand.next(), BOLT), k: 0 };
      live.add(b); rebuild();
      const f = flash(); f.position.set(to.x, to.y, 0.12);
      const fm = /** @type {THREE.ShaderMaterial} */ (f.material);
      let step = 0;
      return o.anim.run(BOLT.ms, k => {
        // a hard flash, then flickering re-strikes, each a fresh path
        const n = Math.floor(k * BOLT.restrikes);
        if (n !== step && k < 0.92) { step = n; b.strokes = bolt(from, to, () => rand.next(), BOLT); rebuild(); }
        const local = (k * BOLT.restrikes) % 1;
        const fl = Math.max(0, 1 - local * 1.6) * (1 - k * 0.55);
        lines.uniforms.uOpacity.value = 0.6 + 1.6 * fl;
        fm.uniforms.uA.value = 1.4 * fl;
        o.wake?.('r2p:bolt');
        if (k >= 1) {
          live.delete(b); rebuild();
          o.scene.remove(f); fm.dispose(); flashes.splice(flashes.indexOf(f), 1);
        }
      // WP-08: each strike its own key (the round 4 showdown strikes every seat at once; a shared key cancelled the
      // earlier run without its last frame, and that bolt stayed on the table for good)
      }, `r2p:bolt:${strikes}`);
    },
    state: () => ({ strikes, live: live.size, segments: lines.segments }),
    dispose() { o.scene.remove(keeper); o.scene.remove(lines.mesh); lines.dispose(); for (const f of flashes) { o.scene.remove(f); /** @type {any} */ (f.material).dispose(); } flashGeo.dispose(); flashMat.dispose(); },
  };
}
