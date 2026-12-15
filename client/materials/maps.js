// @ts-check
/**
 * Texture sets for the mats and backgrounds (lane A5): the processed Assetz textures in
 * assets/build/ where they exist, the procedural ones (procedural.js) otherwise.
 *
 * Assetz textures are found with Vite's import.meta.glob, so a missing file is simply absent
 * (no 404): with Assetz missing, or with `?noassets`, every set falls back to its procedural maps
 * and `notes` says so (the run logs it once).
 */
import * as THREE from 'three';
import A5 from '../config/a5.js';
import { GENERATORS } from './procedural.js';

/** URLs of the processed textures, by file name ('lox-albedo.webp' …). @type {Record<string, string>} */
let BUILT = {};
try {
  // Vite replaces this call with the matching files; plain Node (unit tests) has no glob
  BUILT = Object.fromEntries(Object.entries(/** @type {Record<string, string>} */ (import.meta.glob('../../assets/build/*.webp', { query: '?url', import: 'default', eager: true }))).map(([k, v]) => [k.split('/').pop() ?? k, v]));
} catch { BUILT = {}; }

const browser = typeof document !== 'undefined';
const noAssets = browser && typeof location !== 'undefined' && new URLSearchParams(location.search).has('noassets');

/** What happened per set ('asset' | 'procedural' | 'procedural (asset failed)'). @type {Record<string, string>} */
export const notes = {};
/** Every texture this module made (for memory and context restore). @type {Map<string, THREE.Texture>} */
export const made = new Map();

/** @typedef {{albedo: THREE.Texture, normal: THREE.Texture, rough: THREE.Texture, source: string, px: number}} TexSet */

/** @param {Uint8Array} data @param {number} N @param {boolean} srgb @param {string} name */
function dataTexture(data, N, srgb, name) {
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.name = name;
  t.needsUpdate = true;
  made.set(name, t);
  return t;
}

/** Procedural set. @param {keyof typeof GENERATORS} id @param {number} seed @returns {TexSet} */
export function proceduralSet(id, seed) {
  const N = browser ? A5.texPx : A5.texPxHeadless;
  const m = GENERATORS[id](N, seed);
  return {
    albedo: dataTexture(m.albedo, N, true, `${id}.albedo`),
    normal: dataTexture(m.normal, N, false, `${id}.normal`),
    rough: dataTexture(m.rough, N, false, `${id}.rough`),
    source: 'procedural', px: N,
  };
}

/** Is a processed Assetz set there? @param {string} id */
export function hasAsset(id) {
  return !noAssets && !!BUILT[`${id}-albedo.webp`] && !!BUILT[`${id}-normal.derived.webp`] && !!BUILT[`${id}-rough.derived.webp`];
}

/**
 * The Assetz set for `id` if present, else the procedural one. Asset textures fill in when their
 * images load; if one fails, `onFallback` gets a procedural set to swap in.
 * @param {'lox'|'marble'} id @param {number} seed @param {(s: TexSet) => void} onFallback
 * @returns {TexSet}
 */
export function assetOrProcedural(id, seed, onFallback) {
  if (!browser || !hasAsset(id)) {
    notes[id] = browser ? 'procedural (Assetz texture missing)' : 'procedural (no browser)';
    return proceduralSet(id, seed);
  }
  notes[id] = 'asset';
  const loader = new THREE.TextureLoader();
  let failed = false;
  const fail = () => { if (failed) return; failed = true; notes[id] = 'procedural (Assetz texture failed to load)'; console.warn(`[materials] ${id}: the Assetz texture failed to load; using the procedural one`); onFallback(proceduralSet(id, seed)); };
  const load = (/** @type {string} */ file, /** @type {boolean} */ srgb, /** @type {string} */ name) => {
    const t = loader.load(BUILT[file], undefined, undefined, fail);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.name = name;
    made.set(name, t);
    return t;
  };
  return {
    albedo: load(`${id}-albedo.webp`, true, `${id}.albedo`),
    normal: load(`${id}-normal.derived.webp`, false, `${id}.normal`),
    rough: load(`${id}-rough.derived.webp`, false, `${id}.rough`),
    source: 'asset', px: id === 'marble' ? 1024 : 512,
  };
}

/**
 * GPU bytes of a texture (RGBA8; ×4/3 with mips). Reads the image actually uploaded.
 * @param {THREE.Texture | null | undefined} t
 */
export function textureBytes(t) {
  if (!t) return 0;
  const img = /** @type {any} */ (t.image ?? t.source?.data);
  const w = img?.width ?? 0, h = img?.height ?? 0;
  const bpp = t.type === THREE.HalfFloatType ? 8 : t.type === THREE.FloatType ? 16 : 4;
  const mips = t.generateMipmaps || (t.minFilter !== THREE.LinearFilter && t.minFilter !== THREE.NearestFilter) ? 4 / 3 : 1;
  return Math.round(w * h * bpp * mips);
}
