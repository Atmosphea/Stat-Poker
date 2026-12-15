// @ts-check
/**
 * Materials for the table's and the Pot's pieces (lane A4), built from the kit's (kit/materials)
 * where the procedural textures exist, with plain stand-ins otherwise (the contract tests' headless
 * StageCtx has no textures). The mat and background come from client/materials/ (lane A5), never here.
 *
 * Also the lane's engraver: a kit engraver (kit/textures/engrave.js) of its own, so stat names on the
 * signs, the plate legends and the slider box's labels never disturb the stage's atlas. Entries are
 * registered by id; every change re-engraves the small atlas and refreshes the materials using it.
 */
import * as THREE from 'three';
import { createBrass, createGold, createOiledWood, applyEngraving, refreshEngraving } from '../kit/materials/index.js';
import { createEngraver, fontsReady } from '../kit/textures/engrave.js';

/** WP-02 pass 3: coin map filtering (requests/wp02-p.md 3) */
export const COIN_ANISOTROPY = 8;
import { view } from '../kit/materials/patch.js';

/** @param {any} tex */
const hasTex = tex => !!tex?.out?.hammered;

/**
 * @param {any} tex the kit's textures (or the headless stand-in)
 */
export function createMetals(tex) {
  const live = hasTex(tex);
  /** @type {Map<string, THREE.Material>} */
  const cache = new Map();
  /** @template {THREE.Material} M @param {string} k @param {() => M} make @returns {M} */
  const once = (k, make) => { let m = cache.get(k); if (!m) { m = make(); m.name = m.name || k; cache.set(k, m); } return /** @type {M} */ (m); };

  const api = {
    live,
    /** Dark hammered iron (the Pot's body, the slider box's fittings). */
    iron: () => once('iron', () => new THREE.MeshPhysicalMaterial({
      name: 'a4-iron', color: new THREE.Color(0.075, 0.074, 0.078), metalness: 0.88, roughness: 0.42,
      ...(live ? { normalMap: view(tex.out.hammered.normal.texture, { repeat: [3, 3] }), normalScale: new THREE.Vector2(0.55, 0.55), roughnessMap: view(tex.out.hammered.data.texture, { repeat: [3, 3] }) } : {}),
      clearcoat: 0.15, clearcoatRoughness: 0.5,
    })),
    /** Brass bands, plates, the crown (the kit's brass, with its pour patch). */
    brass: (/** @type {string} */ k = 'brass') => once(k, () => (live ? createBrass(tex) : new THREE.MeshStandardMaterial({ name: 'a4-brass', color: '#c9a35c', metalness: 1, roughness: 0.32 }))),
    /** Gilding (the mat's border and lines): the kit's gold without a coin rim. */
    gilt: () => once('gilt', () => (live ? createGold(tex, { radius: 1e5 }) : new THREE.MeshStandardMaterial({ name: 'a4-gilt', color: '#d8a548', metalness: 1, roughness: 0.3 }))),
    /**
     * Coin metals: gold (Galleon), silver (Sickle), bronze (Knut). The kit's gold with its rim
     * polish, recoloured for silver and bronze.
     * @param {'G'|'S'|'K'} kind @param {number} radius
     */
    coin(kind, radius) {
      return once('coin:' + kind, () => {
        const col = kind === 'G' ? null : kind === 'S' ? new THREE.Color(0.8, 0.8, 0.82) : new THREE.Color(0.62, 0.32, 0.17);
        if (!live) return new THREE.MeshStandardMaterial({ name: 'coin-' + kind, color: col ?? new THREE.Color('#e3b04a'), metalness: 1, roughness: 0.3 });
        const m = createGold(tex, { radius });
        m.name = 'coin-' + kind;
        // WP-02 pass 3 (zoom 100 and hyper zoom look at one coin at a grazing angle): 8× anisotropic
        // filtering on the coin's own map views, so the hammered face stays sharp instead of smearing
        for (const t of [m.normalMap, m.roughnessMap]) if (t) { t.anisotropy = COIN_ANISOTROPY; t.needsUpdate = true; }
        if (col) m.color.copy(col);
        if (kind === 'K') m.roughness = 1.25;
        return m;
      });
    },
    /** Oiled walnut (the pedestal, the slider box). @param {boolean} [raw] */
    walnut: (raw = true) => once('walnut:' + raw, () => (live ? createOiledWood(tex, { raw, repeat: [0.25, 0.25] }) : new THREE.MeshStandardMaterial({ name: 'a4-walnut', color: '#3a2416', roughness: 0.5 }))),
    /** The crimson all-in token (lacquer). @param {string} colour */
    lacquer: (/** @type {string} */ colour) => once('lacquer:' + colour, () => new THREE.MeshPhysicalMaterial({ name: 'a4-token', color: colour, roughness: 0.35, metalness: 0.05, clearcoat: 0.8, clearcoatRoughness: 0.2, sheen: 0.4, sheenColor: new THREE.Color('#ff6a7a') })),
    /** @param {(m: THREE.Material) => void} fn */
    each(fn) { for (const m of cache.values()) fn(m); },
    dispose() { for (const m of cache.values()) m.dispose(); cache.clear(); },
  };
  return api;
}

/** @typedef {ReturnType<typeof createMetals>} Metals */

/**
 * The lane's own small engraving atlas (kit engraver). Headless (no document / painter): a no-op.
 * @param {any} tex
 */
/** one lane engraver per texture kit, shared by the table and the Pot (requests/a5.md 4, lane Z: −5.33 MB) */
const laneEngravers = new WeakMap();
export function createLaneEngraver(tex) {
  if (tex && typeof tex === 'object') {
    let e = laneEngravers.get(tex);
    if (!e) { e = makeLaneEngraver(tex); laneEngravers.set(tex, e); }
    return e;
  }
  return makeLaneEngraver(tex);
}
/** @param {any} tex */
function makeLaneEngraver(tex) {
  const ok = typeof document !== 'undefined' && !!tex?.painter;
  /** @type {any} */
  let engraver = null;
  try { if (ok) { engraver = createEngraver(tex.painter, { size: 1024 }); if (engraver?.texture) engraver.texture.name = 'a4.engraving'; } } catch (e) { console.warn('A4 engraver unavailable; plain metal instead', e); }
  /** @type {Map<string, import('../kit/textures/engrave.js').EngraveEntry>} */
  const entries = new Map();
  /** @type {Set<{m: THREE.MeshStandardMaterial, id: string}>} */
  const users = new Set();
  let queued = false, fonts = false;
  const flush = () => {
    queued = false;
    if (!engraver || !entries.size) return;
    try {
      engraver.engrave([...entries.values()]);
      for (const u of users) refreshEngraving(u.m, engraver, { slotId: u.id });
    } catch (e) { console.warn('A4 engraving failed', e); }
  };
  const schedule = () => {
    if (queued) return;
    queued = true;
    // fonts first (bundled, quick); then one engrave for every change made meanwhile
    (fonts ? Promise.resolve() : fontsReady().then(() => { fonts = true; })).then(flush, flush);
  };
  return {
    get live() { return !!engraver; },
    engraver,
    /** text per slot id (tests read it) */
    list: () => Object.fromEntries([...entries].map(([k, e]) => [k, e.text])),
    /**
     * Engrave `text` into slot `id` and keep material `m` showing it.
     * @param {string} id @param {string} text @param {THREE.MeshStandardMaterial | null} m
     * @param {{faceWidthCm: number, axis?: [number, number, number], faceRect?: [number, number, number, number], font?: 'body'|'smallCaps'|'title', px?: number}} o
     */
    set(id, text, m, o) {
      const prev = entries.get(id);
      entries.set(id, { id, text: text || ' ', font: o.font ?? 'smallCaps', px: o.px ?? 88 });
      if (engraver && m && m.normalMap && !m.userData.vcEngraving) {
        try {
          applyEngraving(m, engraver, id, { deferred: true, faceWidthCm: o.faceWidthCm, axis: o.axis ?? [0, 0, 0], faceRect: o.faceRect, boldTexels: 1.5, specCut: 0.4 });
          users.add({ m, id });
        } catch (e) { console.warn('A4 applyEngraving failed', e); }
      }
      if (!prev || prev.text !== text) schedule();
    },
    /** After a context restore the atlas is a fresh target: draw it again. */
    restore() { if (engraver) schedule(); },
  };
}
