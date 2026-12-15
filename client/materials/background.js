// @ts-check
/**
 * The two backgrounds (the owner, table.md): Black marble (a code recreation: the chipped stone map
 * from procedural.js, with a soft churning of white drifting through it and a slow wave, drawn
 * live here; the owner 2026-11-20) and Wood (the kit's knotted plank desk shader with the kit's wood burning; only the
 * wood burns, never the mat). Lane A5.
 */
import * as THREE from 'three';
import A5 from '../config/a5.js';
import { shared } from './mat.js';
import R2P from '../config/r2p.js';

/**
 * WP-02 lane P: the marble's live inputs (materials/marble-fx.js drives them): the fluid field, the
 * ink canvas and the pointer. Shared by reference with the shader.
 */
export const marbleFx = {
  uMouse: { value: new THREE.Vector3(0, 0, 0) },
  uFluid: { value: /** @type {THREE.Texture|null} */ (null) },
  uFluidRect: { value: new THREE.Vector4(-210, -160, 420, 320) },
  uFluidOn: { value: 0 },
  uInk: { value: /** @type {THREE.Texture|null} */ (null) },
  uInkRect: { value: new THREE.Vector4(-210, 160, 420, 320) },
  uInkOn: { value: 0 },
};

const B = A5.backgrounds;

// WP-02 items 69–72 (lane P): brighter and slower; four layers (two of smoke, two of outlines that
// follow that smoke: the outlines are the smoke's own contour lines); the lower pair almost still,
// the upper pair stronger, turning a little round the pointer and dragged by the fluid (a ping-pong
// displacement field from materials/marble-fx.js, sampled only while it holds something); and the
// drawing (an ink canvas over the plane, etched pale into the stone).
const VEIN_HEAD = /* glsl */ `
uniform vec4 uVein;   // churn scale (per cm), churn strength, churn speed (per ms), wave (cm)
uniform vec3 uVeinColor;
uniform float uTime;
uniform vec4 uLayer[4];      // speed (per ms), strength, kind (0 smoke, 1 outline), mouse reaction
uniform float uBright;
uniform vec3 uMouse;         // x, y (cm), how near / active 0…1
uniform sampler2D uFluid;    // rg: displacement (cm), ba: velocity
uniform vec4 uFluidRect;     // x0, y0, width, height (cm)
uniform float uFluidOn;
uniform sampler2D uInk;      // r: ink, g: fresh glow
uniform vec4 uInkRect;
uniform float uInkOn;
varying vec3 vBgPos;
float bHash(vec2 p) { p = fract(p * vec2(234.34, 435.345)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
float bNoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(bHash(i), bHash(i + vec2(1, 0)), u.x), mix(bHash(i + vec2(0, 1)), bHash(i + vec2(1, 1)), u.x), u.y); }
float bFbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * bNoise(p); p = p * 2.02 + 11.7; a *= 0.5; } return s / 0.9375; }
// one smoke field: two levels of domain warp drifting with time; returns the density and the warp
vec2 bField(vec2 p, float t) {
  vec2 q = vec2(bFbm(p + vec2(0.0, t)), bFbm(p + vec2(5.2, 1.3) - t * 0.7));
  vec2 r = vec2(bFbm(p + 3.5 * q + vec2(1.7, 9.2) + 0.6 * t), bFbm(p + 3.5 * q + vec2(8.3, 2.8) - 0.4 * t));
  return vec2(bFbm(p + 3.5 * r), r.x);
}
float bSmoke(vec2 f) { return smoothstep(0.55, 0.92, f.x); }
// the outline: the smoke's own contour lines (so the outlines follow the smoke), strongest where the smoke is
float bOutline(vec2 f) { return pow(1.0 - abs(sin(f.x * 10.0 + f.y * 2.0)), 34.0) * smoothstep(0.42, 0.75, f.x); }
`;

/**
 * The marble background.
 * @param {import('./maps.js').TexSet} set @param {{width: number, height: number}} plane  the plane's size in cm (its uv spans it)
 */
export function createMarble(set, plane) {
  const M = B.marble;
  const m = new THREE.MeshStandardMaterial({
    name: 'bg:marble',
    map: set.albedo, normalMap: set.normal, roughnessMap: set.rough,
    roughness: M.roughness / 0.18, metalness: 0, // the stone map averages ~0.18
    normalScale: new THREE.Vector2(M.normalScale, M.normalScale),
  });
  const vc = new THREE.Color(M.veinColor);
  const L = R2P.marble;
  const uniforms = {
    uTime: shared.uTime,
    uVein: { value: new THREE.Vector4(M.churnScale, M.churnStrength, L.churnSpeed, M.waveCm) },
    uVeinColor: { value: new THREE.Vector3(vc.r, vc.g, vc.b) },
    uBgTile: { value: new THREE.Vector2(plane.width / M.tileCm, plane.height / M.tileCm) },
    uLayer: { value: L.layers.map((l, i) => new THREE.Vector4(l.speed, l.k, l.kind === 'outline' ? 1 : 0, i >= 2 ? 1 : 0)) },
    uBright: { value: L.brightness },
    ...marbleFx,
  };
  m.userData.a5 = uniforms;
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBgPos;\nuniform vec2 uBgTile;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBgPos = (modelMatrix * vec4(position, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec2 uBgTile;\n${VEIN_HEAD}`)
      .replace('#include <map_fragment>', `
float bT = uTime * uVein.z;
// the slow wave: the stone's own pattern sways a fraction of a centimetre
vec2 bUv = vMapUv * uBgTile + uVein.w / ${M.tileCm.toFixed(1)} * vec2(sin(vBgPos.y * 0.07 + bT * 1.3), cos(vBgPos.x * 0.06 - bT * 1.1));
#ifdef USE_MAP
  diffuseColor *= texture2D(map, bUv);
#endif
diffuseColor.rgb *= uBright;
vec2 bP = vBgPos.xy;
// the fluid's displacement (dragging the turbulence after the pointer) and the pointer's slight turn
vec2 bDisp = vec2(0.0);
if (uFluidOn > 0.5) {
  vec2 fu = (bP - uFluidRect.xy) / uFluidRect.zw;
  if (fu.x > 0.0 && fu.y > 0.0 && fu.x < 1.0 && fu.y < 1.0) bDisp = texture2D(uFluid, fu).rg;
}
vec2 bM = bP - uMouse.xy; float bMr = length(bM);
float bTurn = uMouse.z * 0.35 * exp(-bMr * bMr / 900.0);
vec2 bTw = vec2(bM.x * cos(bTurn) - bM.y * sin(bTurn), bM.x * sin(bTurn) + bM.y * cos(bTurn)) + uMouse.xy;
// lower pair: one slow field (smoke + its outlines); upper pair: a faster one, turned and dragged
vec2 bLo = bField(bP * uVein.x, uTime * uLayer[0].x);
vec2 bHi = bField((bTw - bDisp) * uVein.x * 1.35 + vec2(7.3, 2.1), uTime * uLayer[2].x);
float bV = bSmoke(bLo) * uLayer[0].y + bOutline(bLo) * uLayer[1].y + bSmoke(bHi) * uLayer[2].y + bOutline(bHi) * uLayer[3].y;
bV = clamp(bV * uVein.y * 1.6, 0.0, 1.0);
diffuseColor.rgb = mix(diffuseColor.rgb, uVeinColor, bV);
// the drawing: pale etched lines in the stone, freshly drawn ones glow a little
float bInk = 0.0, bFresh = 0.0;
if (uInkOn > 0.5) {
  vec2 iu = vec2((bP.x - uInkRect.x) / uInkRect.z, (uInkRect.y - bP.y) / uInkRect.w);
  if (iu.x > 0.0 && iu.y > 0.0 && iu.x < 1.0 && iu.y < 1.0) { vec4 ik = texture2D(uInk, iu); bInk = ik.r; bFresh = ik.g; }
}
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.9, 0.95), bInk * 0.85);
`)
      .replace('#include <roughnessmap_fragment>', `
float roughnessFactor = roughness;
#ifdef USE_ROUGHNESSMAP
  roughnessFactor *= texture2D(roughnessMap, bUv).g;
#endif
roughnessFactor = clamp(roughnessFactor + 0.05 * bV + 0.25 * bInk, 0.04, 1.0);
`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += vec3(0.75, 0.85, 1.0) * bFresh * 0.9;
`)
      .replace('#include <normal_fragment_maps>', `
#ifdef USE_NORMALMAP_TANGENTSPACE
  vec3 mapN = texture2D(normalMap, bUv).xyz * 2.0 - 1.0;
  mapN.xy *= normalScale * (1.0 - 0.7 * bInk);
  normal = normalize(tbn * mapN);
#endif
`);
  };
  m.customProgramCacheKey = () => 'a5-marble-r2p';
  return m;
}

/** Point the marble at another set (the procedural fallback). @param {THREE.MeshStandardMaterial} m @param {import('./maps.js').TexSet} set */
export function setMarbleMaps(m, set) {
  m.map = set.albedo; m.normalMap = set.normal; m.roughnessMap = set.rough; m.needsUpdate = true;
}
