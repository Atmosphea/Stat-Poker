import * as THREE from 'three';
import { layoutFor } from '../../shared/layout.js';
// Contract tests are pending while the module still exports STAND_IN = true (lane F, stage 1;
// FROZEN after stage 1). The owning lane deletes STAND_IN; from then on every test here is real.
// Never edit a contract test to make it pass: request a change in requests/<lane>.md.
/** @param {{STAND_IN?: boolean}} mod @param {string} lane */
export const pending = (mod, lane) => (mod.STAND_IN ? { todo: `stand-in until lane ${lane}` } : {});

/** A StageCtx without a renderer, for the 3D lanes' contract tests. */
export function headlessCtx() {
  let wakes = 0;
  const ctx = { scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), renderer: null, onPhase: () => () => {}, wake: () => { wakes++; },
    keepAwake: () => () => {}, layout: () => layoutFor(4, 0), tex: { get: () => null }, lights: {}, post: {}, tier: () => 'high', project: () => ({ x: 0, y: 0 }) };
  return { ctx, wakes: () => wakes };
}
