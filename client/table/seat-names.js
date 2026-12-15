// @ts-check
/**
 * WP-09 item 132 (the owner’s round 4 play-test: "your name is displayed on the table for everyone to see"). Every seated
 * player's name is engraved in gilt into the felt of their own section, just in front of their deboss panel (between
 * the panel and the main mat button), and turned to read upright from this page's view, so every viewer reads every
 * name. One small textured quad per seated player, rebuilt only when a name, the seat count or your seat changes.
 */
import * as THREE from 'three';
import { on } from '../kit/bus.js';
import { store } from '../net/store.js';
import { SEATS } from '../../shared/config.js';

/** where the name sits along the seat's axis (cm from the centre) and its size (cm) */
export const SEAT_NAME = Object.freeze({ d: 38.3, w: 30, h: 4.4 });
/** the label's width at n seats (the star's arms are narrower with more seats); height keeps the aspect @param {number} n */
export const nameWidth = n => (n <= 4 ? SEAT_NAME.w : n <= 6 ? SEAT_NAME.w * 0.86 : SEAT_NAME.w * 0.74);

/** The text drawn on the label (trimmed, at most 18 characters). @param {string} name */
export const nameText = name => { const t = String(name ?? '').trim(); return t.length > 18 ? t.slice(0, 17) + '…' : t; };

/** @param {{ctx: any, root: THREE.Object3D, live: boolean}} o */
export function createSeatNames({ ctx, root, live }) {
  let geo = new THREE.PlaneGeometry(SEAT_NAME.w, SEAT_NAME.h), geoN = 0;
  /** @type {(THREE.Mesh|null)[]} */ const meshes = Array.from({ length: SEATS.max }, () => null);
  let key = '';

  function tex(/** @type {string} */ text, /** @type {boolean} */ mine) {
    const c = document.createElement('canvas'); c.width = 1090; c.height = 160;
    const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    g.textAlign = 'center'; g.textBaseline = 'middle';
    let px = 132; const f = (/** @type {number} */ p) => `700 ${p}px "Grenze Gotisch", "IM Fell English", Georgia, serif`;
    g.font = f(px); while (g.measureText(text).width > 1040 && px > 30) { px -= 4; g.font = f(px); }
    // engraved: a dark cut, a lit lower lip, gilt in the groove
    g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillText(text, 545, 76);
    g.fillStyle = 'rgba(255,236,190,0.35)'; g.fillText(text, 546, 85);
    g.fillStyle = mine ? '#f6dc94' : '#ecca80'; g.fillText(text, 545, 80);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  }
  function drop(/** @type {number} */ seat) {
    const m = meshes[seat]; if (!m) return;
    root.remove(m); /** @type {any} */ (m.material).map?.dispose(); /** @type {any} */ (m.material).dispose(); meshes[seat] = null;
  }
  function build() {
    const s = store.snap, L = ctx.layout?.();
    if (!live || !s || !L) return;
    const names = (s.seats ?? []).map((/** @type {any} */ p) => (p ? nameText(p.name) : ''));
    const k = `${L.n}|${L.you}|${names.join('\u0001')}`;
    if (k === key) return;
    key = k;
    for (let i = 0; i < SEATS.max; i++) drop(i);
    if (geoN !== L.n) { geo.dispose(); const w = nameWidth(L.n); geo = new THREE.PlaneGeometry(w, w * SEAT_NAME.h / SEAT_NAME.w); geoN = L.n; }
    for (let i = 0; i < Math.min(L.n, names.length); i++) {
      const text = names[i], A = L.seats[i];
      if (!text || !A) continue;
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex(text, i === L.you), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: true }));
      m.name = 'seat-name:' + i; m.frustumCulled = false; m.renderOrder = 1;
      const c = Math.cos(A.axis), sn = Math.sin(A.axis);
      // flat on the felt; no rotation about z: it reads upright from this page's view (your seat is at the bottom)
      m.position.set(c * SEAT_NAME.d, sn * SEAT_NAME.d, 0.035);
      root.add(m); meshes[i] = m;
    }
    ctx.wake?.('seat-names');
  }
  const offs = [on('net:snap', () => build()), on('net:welcome', () => build())];
  build();
  return {
    /** the seats that show a name, and their text (tests) */
    shown: () => meshes.map((m, i) => (m ? i : -1)).filter(i => i >= 0),
    rebuild() { key = ''; build(); },
    dispose() { for (const o of offs) o(); for (let i = 0; i < SEATS.max; i++) drop(i); geo.dispose(); },
  };
}
