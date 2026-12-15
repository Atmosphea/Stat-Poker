// @ts-check
/**
 * The blue light on the right (WP-02 item 67; lane P). the owner: "every 30 s it appears with a wipe,
 * then closes, with a distant door opening and closing sound."
 *
 * The cool rim light (kit/scene/lights.js `rim`, the blue specular you see on the metal on the
 * right) is now a door somewhere off to the right of the table: shut most of the time; every 30 s it
 * opens. The opening is a wipe: a shaft of cool light falls across the right of the table as a
 * door-shaped wedge whose edge sweeps from shut to open (an additive quad over the table, drawn only
 * while the door is open: one draw, zero otherwise), while the rim light rises and turns with it, so
 * the blue highlights slide across the chalice, coins and gauntlets. It holds, then the wedge wipes
 * shut. The door's creak and thud play far off on the right (`door.far.open` / `door.far.close`).
 *
 * Pure helper `blueAt(t)` (phase and openness for a time in the cycle) is unit tested.
 */
import * as THREE from 'three';
import C from '../config/r2p.js';
import { clock } from '../kit/util/clock.js';
import { engine } from '../kit/audio/index.js';
import { blueAt } from './blue-cycle.js';

const B = C.blue;

export { blueAt };

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = /* glsl */ `
uniform float uK; uniform vec3 uColor; uniform float uTime;
varying vec2 vUv;
void main() {
  // the shaft: from the door (u = 1, the right) spreading across the table (u = 0); the wipe is
  // the leading edge sweeping down from the door's top (v) as it opens
  // WP-03 pass 2 (the "thin dark diagonal line"): with MSAA a pixel just outside the wedge's far edge
  // reads vUv.x a hair below 0, so pow(1.0 - along, 0.8) took a negative base: NaN, drawn black, a dotted
  // dark line along that edge for the 4.6 s the door is open. Everything is clamped to the wedge now.
  vec2 uv = clamp(vUv, 0.0, 1.0);
  float along = 1.0 - uv.x;
  float edge = uK;
  float wipe = smoothstep(edge, edge - 0.08, uv.y);
  float fall = pow(max(1.0 - along, 0.0), 0.8) * smoothstep(0.0, 0.12, along);
  float soft = smoothstep(0.0, 0.12, uv.y) * smoothstep(1.0, 0.85, uv.y);
  float dust = 0.85 + 0.15 * sin(uv.y * 40.0 + uTime * 0.7) * sin(uv.x * 23.0 - uTime * 0.4);
  float a = clamp(wipe * fall * soft * dust * 0.55 * min(1.0, uK * 1.5), 0.0, 1.0);
  gl_FragColor = vec4(uColor * a, a);
}`;

/** @param {{stage: any, bus: {emit: Function}}} o */
export function startBlueLight(o) {
  const ctx = o.stage.ctx;
  const rim = ctx.lights?.rim;
  const baseColor = rim ? rim.color.clone() : new THREE.Color('#9fb6ff');
  const baseIntensity = rim ? rim.intensity : 0.6;
  const basePos = rim ? rim.position.clone() : new THREE.Vector3(60, 90, 40);
  const blue = new THREE.Color(B.colour);
  // the shaft over the right of the table (it lies on the mat and the wood, angled toward you)
  const mat = new THREE.ShaderMaterial({ name: 'r2p:blue-shaft', vertexShader: VERT, fragmentShader: FRAG, uniforms: { uK: { value: 0 }, uColor: { value: blue.clone() }, uTime: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const shaft = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  shaft.name = 'r2p:blue-shaft'; shaft.renderOrder = 4; shaft.visible = false; shaft.frustumCulled = false;
  // a wedge from off the right edge toward the table's centre: 150 cm long, 60 → 110 cm wide
  {
    const g = new THREE.BufferGeometry();
    const P = [130, 30, 0.3, 130, -30, 0.3, -20, 55, 0.3, -20, -55, 0.3];
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([1, 1, 1, 0, 0, 1, 0, 0], 2));
    g.setIndex([0, 2, 1, 1, 2, 3]);
    shaft.geometry.dispose(); shaft.geometry = g;
  }
  shaft.rotation.z = -0.12;
  ctx.scene.add(shaft);

  let t0 = clock.now() + B.firstMs - B.everyMs, played = '', cycles = 0;
  /** @type {{at: number, phase: string}[]} */ const log = [];
  let forced = /** @type {number|null} */ (null);
  const pan = 0.75;

  const off = ctx.onPhase('physics', () => {
    const now = clock.now();
    if (now - t0 >= B.everyMs) { t0 = now; cycles++; }
    const s = blueAt(forced ?? (now - t0));
    if (s.phase !== played) {
      if (s.phase === 'opening') { try { engine.play('door.far.open', { pan }); } catch { /* sound optional */ } }
      if (s.phase === 'closing') { try { engine.play('door.far.close', { pan }); } catch { /* sound optional */ } }
      played = s.phase;
      log.push({ at: Math.round(now), phase: s.phase }); if (log.length > 40) log.shift();
      o.bus.emit('scene:blue', { phase: s.phase });
    }
    mat.uniforms.uK.value = s.k;
    mat.uniforms.uTime.value = now / 1000;
    shaft.visible = s.k > 0.002;
    if (rim) {
      // shut: a faint cool trace; open: the door's blue, swinging round from behind as it opens
      rim.color.copy(baseColor).lerp(blue, s.k);
      rim.intensity = baseIntensity * 0.15 + B.intensity * s.k;
      const az = Math.atan2(basePos.y, basePos.x) - 0.9 * (1 - s.k);
      const rr = Math.hypot(basePos.x, basePos.y);
      rim.position.set(Math.cos(az) * rr, Math.sin(az) * rr, basePos.z);
    }
    // WP-02 fix: only the wipe (opening, closing: the shaft and the rim light move) needs every
    // frame, and it asks for each one (redraw: no idle tail). The 2.6 s hold changes nothing but the
    // shaft's slow dust shimmer, which the idle redraws (5 a second) carry.
    // WP-04 (idle ≈ 5 redraws/s): the wipe is drawn at ~30 fps (`wipeFrameMs`), its last frame always
    if (s.k !== lastK && (now - lastDraw >= B.wipeFrameMs || s.k <= 0.002 || s.k >= 0.998)) { lastK = s.k; lastDraw = now; (ctx.redraw ?? ctx.wake)('blue-light'); }
  });
  let lastK = 0, lastDraw = -Infinity;

  return {
    shaft,
    /** Tests: open now. */
    openNow() { t0 = clock.now(); played = ''; ctx.wake('blue-light'); },
    /** Tests: hold the cycle at `t` ms (null = run). @param {number|null} t */
    hold(t) { forced = t; ctx.wake('blue-light'); },
    state: () => { const s = blueAt(forced ?? (clock.now() - t0)); return { ...s, k: +s.k.toFixed(3), sinceOpenMs: Math.round(clock.now() - t0), everyMs: B.everyMs, cycles, rim: rim ? +rim.intensity.toFixed(3) : null, log: log.slice(-8) }; },
    dispose() { off(); ctx.scene.remove(shaft); shaft.geometry.dispose(); mat.dispose(); if (rim) { rim.color.copy(baseColor); rim.intensity = baseIntensity; rim.position.copy(basePos); } },
  };
}
