// @ts-check
/**
 * WP-03 fix wave, lane P (GPU: 8 seats ≤ 250 MB in real play). The pedestals' oiled walnut
 * (fx/metals.js `walnut()`) samples the kit's full walnut sheet, 2048 × 1024 with mips: 25 MB of
 * maps for a few small wooden boxes. As the Paper mat does with the kit paper (materials/index.js
 * shrinkKitPaper), this copies the sheet into smaller targets of its own (kit painter targets, so
 * `tex.memory()` counts them), points every material that views the kit walnut at the copies (same
 * repeat, offset and wrapping), then releases the kit sheet. The board bake has already read the
 * walnut by then; a context restore reruns the kit (the sheet comes back) and this runs again.
 */
import * as THREE from 'three';
import { view } from '../kit/materials/patch.js';

const COPY = /* glsl */ `uniform sampler2D uSrc; void main() { gl_FragColor = texture2D(uSrc, vUv); }`;
const KEYS = /** @type {const} */ (['albedo', 'normal', 'roughness']);
const SLOTS = /** @type {const} */ (['map', 'normalMap', 'roughnessMap']);
/** WP-04 item 3: the copy that is live now, so a material built after the release (the wood background
 * chosen at a later ante-up) reads the copy instead of the released sheet @type {{adopt: (m: any) => number} | null} */
let live = null;
/** Point a material built after the release at the copy (no-op before it, or when nothing views the kit walnut). @param {any} m */
export function adoptWalnut(m) { return live?.adopt(m) ?? 0; }

/**
 * @param {any} tex the kit textures @param {THREE.Object3D | null} scene
 * @param {{scale?: number}} [o]
 */
export function createWalnutCopy(tex, scene, o = {}) {
  const scale = o.scale ?? 0.5;
  /** @type {Record<string, any> | null} */ let rts = null;
  const st = { runs: 0, swapped: 0, released: false, note: '', bytesSaved: 0, adopted: 0 };
  /** the kit walnut's textures → their key @type {Map<any, string>} */
  let kit = new Map();
  /** swap a material's kit-walnut slots for views of the copy (same repeat, offset, wrapping) @param {any} m */
  function swapIn(m) {
    let n = 0;
    if (!m || !rts) return 0;
    for (const slot of SLOTS) {
      const t = m[slot];
      const k = t && (kit.get(t.vcSource) ?? kit.get(t));
      if (!k) continue;
      const v = view(rts[k].texture);
      v.wrapS = t.wrapS; v.wrapT = t.wrapT; v.repeat.copy(t.repeat); v.offset.copy(t.offset); v.rotation = t.rotation; v.center.copy(t.center);
      v.anisotropy = t.anisotropy;
      if (![...kit.keys()].includes(t)) t.dispose();
      m[slot] = v; m.needsUpdate = true; n++;
    }
    return n;
  }

  function run() {
    const P = tex?.painter, w = tex?.out?.walnut;
    if (!P?.target || !P.paint || !w?.albedo || !tex?.timing?.done) { st.note = 'kit not ready'; return st; }
    if (!w.albedo.texture.userData?.vcGL) { st.note = 'kit walnut already released'; return st; }
    st.runs++;
    rts ??= {};
    for (const [k, color] of /** @type {[('albedo'|'normal'|'roughness'), string][]} */ ([['albedo', 'srgb'], ['normal', 'linear'], ['roughness', 'linear']])) {
      const src = w[k];
      if (!rts[k]) {
        rts[k] = P.target(Math.max(4, Math.round(src.width * scale)), Math.max(4, Math.round(src.height * scale)), { color, anisotropy: src.texture.anisotropy });
        rts[k].texture.name = `p.walnut.${k}`;
      }
      P.paint(rts[k], COPY, { uSrc: { value: src.texture } });
    }
    kit = new Map(KEYS.map(k => [w[k].texture, k]));
    /** @type {string[]} */ const others = [];
    st.swapped = 0;
    scene?.traverse(obj => {
      const mats = /** @type {any} */ (obj).material;
      for (const m of Array.isArray(mats) ? mats : mats ? [mats] : []) {
        st.swapped += swapIn(m);
        for (const u of Object.values(m.uniforms ?? {})) if (u && kit.has(/** @type {any} */ (u).value)) others.push(m.name || obj.name || '?');
      }
    });
    if (others.length) { st.note = `kit walnut kept: used by ${[...new Set(others)].join(', ')}`; return st; }
    const before = KEYS.reduce((a, k) => a + bytesOf(w[k]), 0);
    for (const k of KEYS) P.release(w[k]);
    st.released = true;
    live = api;
    st.bytesSaved = before - KEYS.reduce((a, k) => a + bytesOf(rts?.[k]), 0);
    st.note = 'kit walnut released (the pedestals read the copy)';
    return st;
  }
  const api = {
    run, state: () => ({ ...st }),
    /** @param {any} m */
    adopt(m) { if (!st.released) return 0; const n = swapIn(m); st.adopted += n; return n; },
  };
  return api;
}

/** RGBA8 (or half float) with mips, as kit textures count it @param {any} rt */
function bytesOf(rt) {
  if (!rt) return 0;
  const bpp = rt.texture?.type === THREE.HalfFloatType ? 8 : rt.texture?.type === THREE.FloatType ? 16 : 4;
  return rt.width * rt.height * bpp * (rt.texture?.generateMipmaps ? 4 / 3 : 1);
}
