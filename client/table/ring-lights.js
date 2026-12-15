// @ts-check
/**
 * WP-09 item 129 (the owner: "all countdowns become small orange lights on the chalice ring, looking like part of the
 * model, not numbers"). A ring of small bronze studs set into the table just outside the threshold ring. They are
 * always there, as part of the table. During a countdown (the ante step, the 5 s before the draw, the sheet) they light
 * orange and go out one by one as time runs down, clockwise from the far side. With no countdown they are all dark.
 * Two instanced draws: the studs and their glow.
 */
import * as THREE from 'three';
import { TABLE } from '../../shared/config.js';

export const RING_LIGHTS = Object.freeze({ n: 12, outCm: 1.7, studR: 0.55, studH: 0.22, glowR: 1.05, colour: '#ff7a1a' });

/** How many of `n` lights are lit with `leftMs` of `totalMs` left (0 when no countdown). Pure.
 * @param {number} leftMs @param {number} totalMs @param {number} [n] */
export function litCount(leftMs, totalMs, n = RING_LIGHTS.n) {
  if (!(totalMs > 0) || !(leftMs > 0)) return 0;
  return Math.max(1, Math.min(n, Math.ceil(n * Math.min(1, leftMs / totalMs))));
}

/** @param {{ctx: any, root: THREE.Object3D}} o */
export function createRingLights({ ctx, root }) {
  const C = RING_LIGHTS, R = TABLE.sparkRingR + C.outCm;
  const studGeo = new THREE.CylinderGeometry(C.studR, C.studR * 1.15, C.studH, 18).rotateX(Math.PI / 2).translate(0, 0, C.studH / 2);
  const studMat = new THREE.MeshStandardMaterial({ name: 'ring-lights:stud', color: '#5a3a1c', metalness: 0.85, roughness: 0.38, emissive: new THREE.Color(C.colour), emissiveIntensity: 0 });
  const studs = new THREE.InstancedMesh(studGeo, studMat, C.n);
  studs.name = 'ring-lights:studs'; studs.receiveShadow = true;
  studs.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(C.n * 3).fill(1), 3);
  const glowGeo = new THREE.CircleGeometry(C.glowR, 20);
  const glowMat = new THREE.MeshBasicMaterial({ name: 'ring-lights:glow', color: C.colour, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const glows = new THREE.InstancedMesh(glowGeo, glowMat, C.n);
  glows.name = 'ring-lights:glow'; glows.renderOrder = 6; glows.count = 0; glows.frustumCulled = studs.frustumCulled = false;
  root.add(studs, glows);
  const m = new THREE.Matrix4(), dark = new THREE.Color('#ffffff'), hot = new THREE.Color('#ffd2a0');
  let start = -Math.PI / 2 + Math.PI, lit = -1;
  /** angle of light i: clockwise from the far side of the table (as you see it) */
  const angle = (/** @type {number} */ i) => start - (i / C.n) * Math.PI * 2;
  function place() {
    const L = ctx.layout?.();
    const ax = L?.seats?.[L.you]?.axis ?? -Math.PI / 2;
    start = ax + Math.PI;
    for (let i = 0; i < C.n; i++) {
      const a = angle(i);
      studs.setMatrixAt(i, m.makeTranslation(Math.cos(a) * R, Math.sin(a) * R, 0));
      glows.setMatrixAt(i, m.makeTranslation(Math.cos(a) * R, Math.sin(a) * R, C.studH + 0.02));
    }
    studs.instanceMatrix.needsUpdate = glows.instanceMatrix.needsUpdate = true;
  }
  place();
  /** show `k` lit lights (0: all dark) @param {number} k */
  function set(k) {
    k = Math.max(0, Math.min(C.n, k | 0));
    if (k === lit) return;
    lit = k;
    glows.count = k;
    studMat.emissiveIntensity = 0; // per-instance glow comes from the colour below (the emissive stays off)
    for (let i = 0; i < C.n; i++) studs.setColorAt(i, i < k ? hot : dark);
    if (studs.instanceColor) studs.instanceColor.needsUpdate = true;
    ctx.wake?.('ring-lights');
  }
  set(0);
  return {
    set, place, litCount,
    get lit() { return lit; },
    dispose() { root.remove(studs, glows); studGeo.dispose(); studMat.dispose(); glowGeo.dispose(); glowMat.dispose(); studs.dispose(); glows.dispose(); },
  };
}
