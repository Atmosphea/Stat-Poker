// @ts-check
/**
 * WP-02 wave 2b row 6: another player's hidden number is a swirl, and the swirl fills the whole panel,
 * so the stat's name could only show for a moment. The name now stays carved in the felt just above
 * each hidden panel (on the Pot side) for as long as the panel is hidden. The material (client/materials,
 * not this lane's) is untouched; this is a small label per seat, drawn only while its panel swirls.
 */
import * as THREE from 'three';
import { on } from '../kit/bus.js';
import { seatBasis } from './pedestal.js';
import { SEATS } from '../../shared/config.js';

/** @param {{ctx: any, root: THREE.Object3D, live: boolean}} o */
export function createPanelNames({ ctx, root, live }) {
  const N = SEATS.max;
  const geo = new THREE.PlaneGeometry(14, 2.2);
  /** @type {(THREE.Mesh|null)[]} */ const meshes = Array.from({ length: N }, () => null);
  let label = '';
  const B = new THREE.Matrix4(), T = new THREE.Matrix4();

  function tex(/** @type {string} */ text) {
    const c = document.createElement('canvas'); c.width = 896; c.height = 140;
    const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    g.textAlign = 'center'; g.textBaseline = 'middle';
    let px = 96; const f = (/** @type {number} */ p) => `700 ${p}px "Grenze Gotisch", "IM Fell English", Georgia, serif`;
    g.font = f(px); while (g.measureText(text).width > 850 && px > 28) { px -= 4; g.font = f(px); }
    g.fillStyle = 'rgba(255,225,180,0.3)'; g.fillText(text, 449, 74);
    g.strokeStyle = 'rgba(12,4,0,0.95)'; g.lineWidth = 3; g.fillStyle = 'rgba(12,4,0,0.95)'; g.strokeText(text, 448, 70); g.fillText(text, 448, 70);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  }
  function drop(/** @type {number} */ seat) {
    const m = meshes[seat]; if (!m) return;
    root.remove(m); /** @type {any} */ (m.material).map?.dispose(); /** @type {any} */ (m.material).dispose(); meshes[seat] = null; ctx.wake('panel-names');
  }
  function show(/** @type {number} */ seat) {
    if (!live || !label) return;
    const L = ctx.layout(), d = L?.seats?.[seat]?.deboss; if (!d) return;
    drop(seat);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex(label), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    m.name = 'panel-name:' + seat; m.frustumCulled = false; m.renderOrder = 1;
    seatBasis(d, B); T.makeTranslation(0, d.h / 2 + 1.5, 0.03); m.matrixAutoUpdate = false; m.matrix.multiplyMatrices(B, T);
    root.add(m); m.updateMatrixWorld(true); meshes[seat] = m; ctx.wake('panel-names');
  }
  const offs = [
    on('show:draw', (/** @type {any} */ d) => { label = d?.stat?.label ?? ''; }),
    on('mat:deboss', (/** @type {any} */ d) => { if (d.kind === 'hidden') show(d.seat); else drop(d.seat); }),
    on('show:idle', () => { for (let i = 0; i < N; i++) drop(i); label = ''; }),
  ];
  return {
    names: () => meshes.map((m, i) => (m ? i : -1)).filter(i => i >= 0),
    dispose() { for (const o of offs) o(); for (let i = 0; i < N; i++) drop(i); geo.dispose(); },
  };
}
