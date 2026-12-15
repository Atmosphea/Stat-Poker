// @ts-check
/**
 * WP-03 lane G (checker I-3: "the arms bury the table"), rebuilt in WP-04 (re-check: "I never saw a
 * remote arm ghosted"): who fades where. One shader patch per material, no extra draw and no extra
 * pass: each fragment works out where it is (world, from the shader's own view matrix, so it is always
 * the camera that draws it), which table point it covers (along the view ray down to the mat, z = 0)
 * and where it is on screen, and lowers its own alpha.
 *
 *   own     your arm and hand fade to a ghost (`fade.ghost`) over your own Check / Call / Fold,
 *           towers, token / counter and inkwell, so you can see what you press; the lit fingertip
 *           stays (within `fade.tipKeep` cm of it)
 *   remote  every other seat's ARM and HAND (the instanced hand plates and each hand's leather too:
 *           WP-03 faded only the arms, so remote hands lay solid on your Fold):
 *             - over any section that is not theirs          → `fade.remote`
 *             - over the chalice, by the table point under it
 *               AND by screen position (a raised hand that
 *               covers the chalice's bowl or stem on screen)  → `fade.remote`
 *             - over YOUR controls (Check / Call / Fold ring,
 *               towers, token, counter, inkwell)             → `fade.mine` (≤ 10 %: always readable)
 *             - near the shoulder (the pauldron sits at the
 *               table's rim): faded out, so no shoulder ball floats off the table (`fade.shoulder`)
 *
 * Shared uniforms (`SHARED`): your controls (filled by client/lanes/r2g.js) and the chalice's screen
 * rectangles (`updateChalice`, NDC). The patches have different keys: three.js shares one compiled
 * program between materials whose patch keys match (patch.js).
 */
import * as THREE from 'three';
import { addPatch } from '../kit/materials/patch.js';
import G2 from '../config/r2g.js';

const F = G2.fade;
const MAXC = 12, SLOTS = 7, INST = 8, CHAL = 3;
const f = (/** @type {number} */ x) => x.toFixed(4);

/**
 * Uniforms every patch shares (one object each: filling them once reaches every material).
 *   uVcCtl / uVcCtlN   your controls (view cm: x, y, radius)
 *   uVcChal            the chalice on screen: up to 3 NDC rectangles (min x, min y, max x, max y)
 *   uVcProj            the drawing camera's projection (by reference, set by `bindCamera`)
 */
export const SHARED = {
  uVcCtl: { value: Array.from({ length: MAXC }, () => new THREE.Vector4(1e6, 1e6, 0, 0)) },
  uVcCtlN: { value: 0 },
  uVcChal: { value: Array.from({ length: CHAL }, () => new THREE.Vector4(2, 2, 2, 2)) },
  uVcProj: { value: new THREE.Matrix4() },
};
/** @param {THREE.Camera} camera */
export function bindCamera(camera) { if (camera) SHARED.uVcProj.value = /** @type {any} */ (camera).projectionMatrix; }

/** The fragment's world point (from the shader's own view matrix), the eye, the table point it covers, its NDC. */
const COVER = `
  vec3 vcV = -vViewPosition;
  vec3 vcW = transpose(mat3(viewMatrix)) * (vcV - viewMatrix[3].xyz);
  vec3 vcE = cameraPosition;
  float vcT = vcE.z / max(1e-3, vcE.z - min(vcW.z, vcE.z - 1e-3));
  vec2 vcG = vcE.xy + (vcW.xy - vcE.xy) * vcT;
  float vcA = 1.0;
  float vcOver = 0.0;
  for (int i = 0; i < ${MAXC}; i++) {
    if (i >= uVcCtlN) break;
    vec4 c = uVcCtl[i];
    vcOver = max(vcOver, 1.0 - smoothstep(${f(F.ctlPad)}, ${f(F.ctlPad + F.soft)}, vcCtlDist(vcG, c)));
  }
`;
/** (each declaration block is guarded: a shader that ends up with two fade patches still compiles,
 * pass 2 / requests/wp04-c.md 4: "'uVcCtl' : redefinition") */
const guard = (/** @type {string} */ name, /** @type {string} */ body) => `\n#ifndef ${name}\n#define ${name}\n${body}\n#endif\n`;
const SHARED_HEAD = guard('VC_FADE_SHARED', `uniform vec4 uVcCtl[${MAXC}]; uniform int uVcCtlN;
// WP-06: how far a table point lies outside a control (cm, < 0 inside). w = 0: a disc; w > 1: a half disc (the bank
// mat) whose flat side passes through the centre, its inside along the angle w − 10
float vcCtlDist(vec2 p, vec4 c) {
  float d = distance(p, c.xy) - c.z;
  if (c.w > 1.0) d = max(d, -dot(p - c.xy, vec2(cos(c.w - 10.0), sin(c.w - 10.0))));
  return d;
}`);

/**
 * Your own arm and hand. Returns the uniforms to drive each frame.
 * @param {THREE.Material[]} mats @param {THREE.Camera} camera
 */
export function patchOwn(mats, camera) {
  bindCamera(camera);
  const uniforms = {
    uVcCtl: SHARED.uVcCtl, uVcCtlN: SHARED.uVcCtlN,
    uVcTip: { value: new THREE.Vector3(1e6, 1e6, 1e6) },
    uVcShO: { value: new THREE.Vector4(0, 0, 0, 0) },
    uVcGhostOn: { value: F.ownGhostOn ?? 0 }, // WP-08 item 111: off (the hand is drawn over everything)
    /** WP-05 pass 2: the whole hand and arm (0 = gone: chalice mode) */
    uVcAll: { value: 1 },
  };
  for (const m of mats) {
    // idempotent: one fade patch per material (a second would declare the same uniforms again)
    if (!m || m.userData?.vcPatches?.some((/** @type {any} */ p) => /^vcFade/.test(p.key))) continue;
    addPatch(m, {
      key: 'vcFadeOwn', uniforms,
      fragmentHead: SHARED_HEAD + guard('VC_FADE_OWN', 'uniform vec3 uVcTip; uniform vec4 uVcShO; uniform float uVcGhostOn; uniform float uVcAll;'),
      fragmentEnd: `{
  ${COVER}
  // leaning in: fade out near the shoulder
  if (uVcShO.w > 0.001) vcA *= mix(1.0, smoothstep(2.0, 20.0, distance(vcW, uVcShO.xyz)), uVcShO.w);
  // WP-06: your own arm uses a wider pad (its bright plates and their bloom stay off the button)
  vcOver = 0.0;
  for (int i = 0; i < ${MAXC}; i++) {
    if (i >= uVcCtlN) break;
    vcOver = max(vcOver, 1.0 - smoothstep(${f(F.ctlPadOwn)}, ${f(F.ctlPadOwn + F.softOwn)}, vcCtlDist(vcG, uVcCtl[i])));
  }
  // the lit fingertip stays
  vcOver *= smoothstep(${f(F.tipKeepOwn * 0.6)}, ${f(F.tipKeepOwn)}, distance(vcW, uVcTip)) * uVcGhostOn;
  vcA *= mix(1.0, ${f(F.ghostOwn)}, vcOver);
  gl_FragColor.a *= vcA * uVcAll;
  // WP-06 (check 3 #100): fully over your control the ghost is gone (it writes no depth either); its soft edge stays
  if (gl_FragColor.a < ${f(F.ghostOwn * 1.25)}) discard;
}`,
    });
    m.transparent = true;
    m.needsUpdate = true;
  }
  return uniforms;
}

// ── WP-06 item 1: your hand's and arm's SHADOW never falls on your own controls ─────────────────────
// The key light's shadow pass draws your arm (and the hand's shadow proxy) with this depth material: a
// fragment whose shadow lands on one of your controls (along the light, down to the mat) is left out, so
// your buttons, bank and counter are never darkened by your own arm. No extra draw: it is the same pass.
const LIGHT = { value: new THREE.Vector3(0, 0, 1) };
/** the key light's direction (toward the light, world) @param {THREE.Vector3} dir */
export function setShadowLight(dir) { LIGHT.value.copy(dir).normalize(); }
/** @type {THREE.MeshDepthMaterial|null} */ let clearDepth = null;
/** A depth material for your own casters: skips fragments whose shadow lands on your controls. */
export function ownShadowDepth() {
  if (clearDepth) return clearDepth;
  const m = new THREE.MeshDepthMaterial();
  m.name = 'g-own-shadow-clear';
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { uVcCtl: SHARED.uVcCtl, uVcCtlN: SHARED.uVcCtlN, uVcLight: LIGHT });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vVcWS;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n  vVcWS = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vVcWS;\nuniform vec3 uVcLight;\n${SHARED_HEAD}`)
      .replace('void main() {', `void main() {
  {
    vec2 g = vVcWS.xy - vVcWS.z * uVcLight.xy / max(0.05, uVcLight.z);
    for (int i = 0; i < ${MAXC}; i++) {
      if (i >= uVcCtlN) break;
      vec4 c = uVcCtl[i];
      if (vcCtlDist(g, c) < ${f(F.shadowPad)}) discard;
    }
  }`);
  };
  m.customProgramCacheKey = () => 'g-own-shadow-clear';
  clearDepth = m;
  return m;
}

/** The remote rule, after COVER: needs vVcSeatA, vVcSh (w < 0: no shoulder), uVcHalf, uVcChal, uVcProj. */
const REMOTE_END = `{
  ${COVER}
  float vcAng = atan(vcG.y, vcG.x);
  float vcD = abs(atan(sin(vcAng - vVcSeatA), cos(vcAng - vVcSeatA)));
  float vcE2 = ${f(F.edgeDeg * Math.PI / 180)};
  float vcForeign = smoothstep(uVcHalf - vcE2, uVcHalf + vcE2, vcD);
  float vcChal = 1.0 - smoothstep(${f(F.chaliceR[0])}, ${f(F.chaliceR[1])}, length(vcG));
  // the chalice on screen (a hand held up in front of the bowl or the stem)
  vec4 vcC = uVcProj * vec4(vcV, 1.0);
  vec2 vcN = vcC.xy / max(1e-4, vcC.w);
  for (int i = 0; i < ${CHAL}; i++) {
    vec4 r = uVcChal[i];
    vec2 vcIn = smoothstep(r.xy - ${f(F.chalSoftNdc)}, r.xy, vcN) * (1.0 - smoothstep(r.zw, r.zw + ${f(F.chalSoftNdc)}, vcN));
    vcChal = max(vcChal, vcIn.x * vcIn.y);
  }
  vcA *= mix(1.0, ${f(F.remote)}, max(vcForeign, vcChal));
  // over your own controls: next to nothing, so the control always reads
  vcA = min(vcA, mix(1.0, ${f(F.mine)}, vcOver));
  // the shoulder: faded out near it (further when leaning in), never a ball off the table
  if (vVcSh.w >= 0.0) vcA *= smoothstep(${f(F.shoulder[0])}, ${f(F.shoulder[1])} + ${f(F.shoulderLean)} * vVcSh.w, distance(vcW, vVcSh.xyz));
  gl_FragColor.a *= vcA;
}`;
const REMOTE_HEAD = SHARED_HEAD + guard('VC_FADE_REMOTE', `uniform float uVcHalf; uniform vec4 uVcChal[${CHAL}]; uniform mat4 uVcProj; varying float vVcSeatA; varying vec4 vVcSh;`);
/** half a section's angle (π / n), shared by every remote patch */
const HALF = { value: Math.PI / 4 };

/**
 * Patch remote materials. kind:
 *   'arm'   the remote arms (one draw for every copy: `vcSlot` → the slot's seat angle and shoulder)
 *   'hand'  a remote hand's materials: drawn instanced (the plates: gl_InstanceID → `uVcInstA[k]`, the
 *           k-th drawn hand's seat angle) or on their own (its leather sleeve: `uVcSeat1`). One patch
 *           for both, since the first hand's materials serve its own sleeve and every hand's plates.
 * A material already patched returns its uniforms.
 * @param {THREE.Material[]} mats @param {THREE.Camera} camera @param {'arm'|'hand'} [kind]
 */
export function patchRemote(mats, camera, kind = 'arm') {
  bindCamera(camera);
  const key = kind === 'arm' ? 'vcFadeRemote' : 'vcFadeRemoteH';
  /** @type {Record<string, THREE.IUniform>} */
  let uniforms = { uVcCtl: SHARED.uVcCtl, uVcCtlN: SHARED.uVcCtlN, uVcChal: SHARED.uVcChal, uVcProj: SHARED.uVcProj, uVcHalf: HALF };
  let vertexHead = '', vertexBody = '';
  if (kind === 'arm') {
    /** per slot: its seat's axis angle (view frame, radians); shoulder (view cm) and lean */
    Object.assign(uniforms, { uVcSeatA: { value: new Array(SLOTS).fill(0) }, uVcSh: { value: Array.from({ length: SLOTS }, () => new THREE.Vector4(0, 0, 0, 0)) } });
    vertexHead = guard('VC_FADE_VARY', 'varying float vVcSeatA; varying vec4 vVcSh;') + guard('VC_FADE_ARM', `attribute float vcSlot; uniform float uVcSeatA[${SLOTS}]; uniform vec4 uVcSh[${SLOTS}];`);
    vertexBody = `{ int s = int(vcSlot + 0.5); vVcSeatA = uVcSeatA[s < ${SLOTS} ? s : 0]; vVcSh = uVcSh[s < ${SLOTS} ? s : 0]; }`;
  } else {
    Object.assign(uniforms, { uVcInstA: INST_A, uVcSeat1: { value: 0 } });
    vertexHead = guard('VC_FADE_VARY', 'varying float vVcSeatA; varying vec4 vVcSh;') + guard('VC_FADE_HAND', `uniform float uVcInstA[${INST}]; uniform float uVcSeat1;`);
    vertexBody = `vVcSh = vec4(0.0, 0.0, 0.0, -1.0);
#ifdef USE_INSTANCING
  vVcSeatA = uVcInstA[gl_InstanceID < ${INST} ? gl_InstanceID : ${INST - 1}];
#else
  vVcSeatA = uVcSeat1;
#endif`;
  }
  for (const m of mats) {
    if (!m || !('isMeshStandardMaterial' in m)) continue;
    const have = m.userData?.vcPatches?.find((/** @type {any} */ p) => p.key === key);
    if (have) { uniforms = have.uniforms; continue; }
    // idempotent: a material that already carries another fade patch (yours, or the other remote kind)
    // keeps that one; a second would declare the same uniforms again
    if (m.userData?.vcPatches?.some((/** @type {any} */ p) => /^vcFade/.test(p.key))) continue;
    addPatch(m, { key, uniforms, vertexHead, vertexBody, fragmentHead: REMOTE_HEAD, fragmentEnd: REMOTE_END });
    m.transparent = true;
    m.needsUpdate = true;
  }
  return /** @type {any} */ (uniforms);
}
// ── WP-08 item 111: every gauntlet and arm is drawn over everything on the table ─────────────────────
// Each fragment writes its depth scaled down (gl_FragDepth = z × depthScale): it always wins the depth test against the
// mat, bank mat, coins, towers and mat buttons (whichever draws first), while the hand's own plates still sort among
// themselves (the order of depths is kept). No extra draw, no extra pass; the shadow pass uses its own depth material.
const ON_TOP_KEY = 'vcOnTop';
/** 1 = on top (tests set 0 to compare) */
export const ON_TOP = { value: 1 };
/**
 * Pull materials forward (idempotent). Returns how many were newly patched.
 * @param {(THREE.Material|null|undefined)[]} mats
 */
export function pullForward(mats) {
  let k = 0;
  for (const m of mats) {
    if (!m || /** @type {any} */ (m).isShaderMaterial || /** @type {any} */ (m).isPointsMaterial || /** @type {any} */ (m).isSpriteMaterial) continue;
    if (m.userData?.vcPatches?.some((/** @type {any} */ p) => p.key === ON_TOP_KEY)) continue;
    const T = G2.onTop, lit = /** @type {any} */ (m).isMeshStandardMaterial || /** @type {any} */ (m).isMeshPhongMaterial || /** @type {any} */ (m).isMeshLambertMaterial || /** @type {any} */ (m).isMeshToonMaterial;
    addPatch(m, { key: ON_TOP_KEY, uniforms: { uVcOnTop: ON_TOP }, fragmentHead: guard('VC_ON_TOP', 'uniform float uVcOnTop;'), fragmentEnd: lit
      ? `gl_FragDepth = mix(gl_FragCoord.z, clamp((vViewPosition.z - ${f(T.nearCm)}) / ${f(T.farCm - T.nearCm)}, 0.0, 1.0) * ${f(T.maxDepth)}, uVcOnTop);`
      : `gl_FragDepth = gl_FragCoord.z * mix(1.0, ${f(T.maxDepth)}, uVcOnTop);` });
    m.needsUpdate = true;
    k++;
  }
  return k;
}
/** Every mesh material under these roots, pulled forward (call again after a rebuild: idempotent). @param {(THREE.Object3D|null|undefined)[]} roots */
export function pullForwardTree(roots) {
  /** @type {THREE.Material[]} */ const mats = [];
  for (const r of roots) r?.traverse((/** @type {any} */ o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (m && !mats.includes(m)) mats.push(m); });
  return pullForward(mats);
}
/** is this material pulled forward? @param {THREE.Material} m */
export const isOnTop = m => !!m?.userData?.vcPatches?.some((/** @type {any} */ p) => p.key === ON_TOP_KEY);

/** the k-th drawn remote hand's seat angle (others.js fills it in draw order) */
export const INST_A = { value: new Array(INST).fill(0) };
/** @param {number} n */
export function setSections(n) { HALF.value = Math.PI / n; }

/** the lean fade (0..1) for a lean in cm */
export const leanFade = (/** @type {number} */ lean) => {
  const [a, b] = G2.arm.leanFade;
  const t = Math.max(0, Math.min(1, (lean - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ── the chalice on screen ──────────────────────────────────────────────────────────────────
const _box = new THREE.Box3(), _v = new THREE.Vector3();
/** world boxes of the bowl, the stem and the foot (cached per chalice object and size) */
let chalBoxes = /** @type {THREE.Box3[]} */ ([]), chalKey = '';
/**
 * Project the chalice's bowl, stem and foot to NDC rectangles (once per frame, cheap: 24 points).
 * @param {THREE.Object3D|null|undefined} chalice the chalice's object (any of the pot's groups)
 * @param {THREE.Camera} camera @param {boolean} [refresh] re-measure the chalice (it only changes when n does)
 */
export function updateChalice(chalice, camera, refresh = true) {
  const R = SHARED.uVcChal.value;
  if (!chalice || !camera) { for (const r of R) r.set(2, 2, 2, 2); chalKey = ''; return null; }
  if (refresh || !chalKey) _box.setFromObject(chalice);
  if (_box.isEmpty()) { for (const r of R) r.set(2, 2, 2, 2); return null; }
  const key = [_box.min.x, _box.min.y, _box.min.z, _box.max.x, _box.max.y, _box.max.z].map(v => v.toFixed(1)).join();
  if (key !== chalKey) {
    chalKey = key;
    const { min, max } = _box, h = max.z - min.z, cx = (min.x + max.x) / 2, cy = (min.y + max.y) / 2, rx = (max.x - min.x) / 2, ry = (max.y - min.y) / 2;
    const [b0, s1] = F.chaliceSplit, sw = F.stemShare;
    chalBoxes = [
      new THREE.Box3(new THREE.Vector3(min.x, min.y, min.z + h * s1), max.clone()),                                                    // the bowl
      new THREE.Box3(new THREE.Vector3(cx - rx * sw, cy - ry * sw, min.z + h * b0), new THREE.Vector3(cx + rx * sw, cy + ry * sw, min.z + h * s1)), // the stem
      new THREE.Box3(min.clone(), new THREE.Vector3(max.x, max.y, min.z + h * b0)),                                                    // the foot
    ];
  }
  camera.updateMatrixWorld();
  chalBoxes.forEach((b, i) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let c = 0; c < 8; c++) {
      _v.set(c & 1 ? b.max.x : b.min.x, c & 2 ? b.max.y : b.min.y, c & 4 ? b.max.z : b.min.z).project(camera);
      x0 = Math.min(x0, _v.x); y0 = Math.min(y0, _v.y); x1 = Math.max(x1, _v.x); y1 = Math.max(y1, _v.y);
    }
    R[i].set(x0, y0, x1, y1);
  });
  return R.map(r => r.toArray().map(v => +v.toFixed(3)));
}

/** CPU twin of the shader's vcCtlDist (cm outside a control, < 0 inside) @param {number} x @param {number} y @param {THREE.Vector4} c */
export function ctlDist(x, y, c) {
  let d = Math.hypot(x - c.x, y - c.y) - c.z;
  if (c.w > 1) d = Math.max(d, -((x - c.x) * Math.cos(c.w - 10) + (y - c.y) * Math.sin(c.w - 10)));
  return d;
}

/**
 * CPU twin of the remote rule (tests, and the report's numbers): the alpha a remote arm or hand has
 * over a table point (no shoulder, no screen chalice unless `ndc` is given).
 * @param {number} x @param {number} y @param {number} seatA @param {number} n @param {{x: number, y: number}} [ndc]
 */
export function remoteAlphaAt(x, y, seatA, n, ndc) {
  const a = Math.atan2(y, x), d = Math.abs(Math.atan2(Math.sin(a - seatA), Math.cos(a - seatA)));
  const half = Math.PI / n, e = F.edgeDeg * Math.PI / 180;
  const sm = (/** @type {number} */ a0, /** @type {number} */ b0, /** @type {number} */ v) => { const t = Math.max(0, Math.min(1, (v - a0) / (b0 - a0))); return t * t * (3 - 2 * t); };
  const foreign = sm(half - e, half + e, d);
  let chal = 1 - sm(F.chaliceR[0], F.chaliceR[1], Math.hypot(x, y));
  if (ndc) for (const r of SHARED.uVcChal.value) {
    const s = F.chalSoftNdc;
    chal = Math.max(chal, sm(r.x - s, r.x, ndc.x) * (1 - sm(r.z, r.z + s, ndc.x)) * sm(r.y - s, r.y, ndc.y) * (1 - sm(r.w, r.w + s, ndc.y)));
  }
  let over = 0;
  for (let i = 0; i < SHARED.uVcCtlN.value; i++) {
    const c = SHARED.uVcCtl.value[i];
    over = Math.max(over, 1 - sm(F.ctlPad, F.ctlPad + F.soft, ctlDist(x, y, c)));
  }
  const A = 1 + (F.remote - 1) * Math.max(foreign, chal);
  return Math.min(A, 1 + (F.mine - 1) * over);
}
