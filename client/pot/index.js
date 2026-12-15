// @ts-check
/**
 * The Pot and its effects (the owner, table.md "The Pot"). OWNER: lane A4 (B1 adds pot/ready.js and
 * pot/countdown.js, B3 pot/draw.js, showdown.js, payout.js, tally.js, which choreograph these
 * handles). Signatures are frozen after stage 1.
 *
 * Every handle is callable from `__vc.pot` (lanes/a4.js wires that). Animated handles return a
 * Promise that resolves when the motion ends. Every call wakes the render-on-demand loop through
 * `ctx.wake`; running motions keep it awake (fx/animator.js).
 *
 * Parts (assets/pot-map.json; the placeholder in pot/model.js until the owner's GLB arrives):
 *   doors     one arched door per seat on the door band at that seat's angle (one instanced mesh,
 *             plus an empty `pot:door:<seat>` anchor each); open = swung 80° with its arch lit;
 *             shut 240 ms (bus `pot:door`, B1's clunk)
 *   beams     one mesh: a 10° fan of warm light (#ffb347, gentle flicker) from each door across
 *             the mat to 28 cm; `beams.set(seat, false)` pulls it back into the door in 300 ms
 *   spark     `in(seat)` rides the seat's path (door → stem foot → spiral → bowl) in 0.9 s, then
 *             orbits; `out(seat)` runs it back down and out in 0.9 s (pot/spiral.js)
 *   effects   bowl ribbons, rough numbers, lightning, pour lines, tally marks, signs on chains,
 *             the spin, and the brass crown on the door band (client/fx/)
 */
import * as THREE from 'three';
import { TABLE, TIMING, COLOURS } from '../../shared/config.js';
import { seatAngle, toTable } from '../../shared/layout.js';
import { emit } from '../kit/bus.js';
import { clock } from '../kit/util/clock.js';
import potMap from '../../assets/pot-map.json' with { type: 'json' };
import A4 from '../config/a4.js';
import R2P from '../config/r2p.js';
import { buildPlaceholderPot } from './model.js';
import { createChalice } from './chalice-glb.js';
import { createPensieve } from './pensieve.js';
import { fitHelix, seatPath, orbitAt, smooth } from './spiral.js';
import { createAnimator, easeOutCubic, easeInOut } from '../fx/animator.js';
import { createMetals, createLaneEngraver } from '../fx/metals.js';
import { createRibbons } from '../fx/ribbons.js';
import { createRoughNumbers, createTally, potWords } from '../fx/rough.js';
// (WP-06 item 4: the pot spells its amount with fx/rough.js potWords, not shared format)
import { createLightning, createPour } from '../fx/strikes.js';
import { createSigns } from '../fx/signs.js';

/** Lane A4 replaced the stage-1 stand-in: the contract tests are real from here on. */
export const STAND_IN = false;

/**
 * What table-stage.js hands every 3D lane.
 * @typedef {object} StageCtx
 * @property {THREE.Scene} scene
 * @property {THREE.PerspectiveCamera} camera
 * @property {THREE.WebGLRenderer} renderer
 * @property {(phase: 'input'|'physics'|'scene'|'veil'|'overlays'|'print', fn: (dt: number, t: number) => void) => () => void} onPhase
 * @property {(reason: string) => void} wake            keep rendering (an effect is moving; starts the 1.5 s idle tail)
 * @property {(reason?: string) => void} [markShadows]   WP-04 pass 2: a moving shadow caster asks for one shadow-map refresh
 * @property {(reason: string) => void} redraw          draw the next frame only (a short ease that asks again each frame; no idle tail)
 * @property {(fn: () => boolean, label?: string) => () => void} keepAwake   rendering continues while fn() is true
 * @property {() => ReturnType<typeof import('../../shared/layout.js').layoutFor>} layout   the current table layout
 * @property {any} tex                                  the kit's procedural textures (kit/textures/index.js)
 * @property {{key: THREE.DirectionalLight, fill: THREE.Light, rim: THREE.Light, spark: THREE.PointLight}} lights
 * @property {{refresh(): void}} post                   call after adding bloom-layer meshes
 * @property {() => string} tier                        'high' | 'medium' | 'low' | 'flat'
 * @property {(x: number, y: number, z?: number) => {x: number, y: number}} project   table cm → client px
 */

/** Every handle call, for tests and debugging (most recent 500). @type {{fn: string, args: any[]}[]} */
export const calls = [];
let quietUntil = 0; // WP-06: pot words held back during the showdown

const D2R = Math.PI / 180;

// ── beams: one fan per seat in one mesh ──────────────────────────────────────────────────
const BEAM_VERT = /* glsl */ `
attribute float aSeat;
attribute vec2 aFan;      // x: 0 at the door … 1 at 28 cm; y: -1 … 1 across
varying vec2 vFan;
varying float vSeat;
void main() { vFan = aFan; vSeat = aSeat; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const BEAM_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uLen[8];
uniform float uTime;
uniform float uIntensity;
uniform float uFlicker;
uniform float uHz;
varying vec2 vFan;
varying float vSeat;
float lenOf(float s) {
  int i = int(s + 0.5);
  float v = 0.0;
  for (int k = 0; k < 8; k++) if (k == i) v = uLen[k];
  return v;
}
void main() {
  float len = lenOf(vSeat);
  if (len <= 0.001 || vFan.x > len) discard;
  float across = 1.0 - smoothstep(0.35, 1.0, abs(vFan.y));
  float along = pow(max(1.0 - vFan.x, 0.0), 1.25) * smoothstep(0.0, 0.05, vFan.x + 0.01);
  // the pulled-back beam's end is soft
  float tip = 1.0 - smoothstep(len - 0.12, len, vFan.x);
  float fl = 1.0 - uFlicker * (0.5 + 0.5 * sin(uTime * 6.2831 * uHz + vSeat * 1.7) * sin(uTime * 2.3 + vSeat));
  float a = across * along * tip * fl * uIntensity;
  gl_FragColor = vec4(uColor * a, a);
}`;

// ── the sparks riding the spiral: one Points mesh, a soft dot each ───────────────────────
const SPARK_VERT = /* glsl */ `
attribute float aAlpha;
uniform float uSize;
uniform float uScale;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vAlpha = aAlpha;
  gl_PointSize = aAlpha > 0.0 ? uSize * uScale / max(1.0, -mv.z) : 0.0;
  gl_Position = projectionMatrix * mv;
}`;
const SPARK_FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vAlpha;
void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float r = dot(d, d);
  if (r > 1.0) discard;
  float core = exp(-r * 18.0), halo = exp(-r * 3.5) * 0.55;
  float a = (core + halo) * vAlpha;
  gl_FragColor = vec4(mix(uColor, vec3(1.0), core) * a, a);
}`;

/**
 * Build the Pot.
 * @param {StageCtx} ctx
 */
export function createPot(ctx) {
  const P = A4.pot;
  const anim = createAnimator(ctx);
  const metals = createMetals(ctx.tex);
  const engraver = createLaneEngraver(ctx.tex);
  const root = new THREE.Group();
  root.name = 'pot';
  const model = buildPlaceholderPot(metals, potMap);
  root.add(model.root);
  ctx.scene.add(root);
  // WP-02 items 60, 61, 81 (lane P): the owner's chalice GLB for the seat count; the code-built pot above is the loading fallback
  const chalice = createChalice({ root, wake: ctx.wake, redraw: ctx.redraw, post: ctx.post });
  /** a door's extra glow while it receives a spark (item 62), × on top of its open / shut glow */
  const doorBoost = new Float32Array(8);
  /** @type {any} */ (metals.iron()).side = THREE.DoubleSide;

  const log = (/** @type {string} */ fn, /** @type {any[]} */ args) => { calls.push({ fn, args }); if (calls.length > 500) calls.shift(); ctx.wake('pot:' + fn); };

  let n = 4, you = 0;
  const pathModel = {
    door: { radiusCm: potMap.doorBand.radiusCm, zCm: potMap.doorBand.zCm },
    spiral: fitHelix(potMap.stem, potMap.spiral),
    bowl: potMap.bowl, orbitR: P.orbitR, orbitZ: P.orbitZ, orbitMs: P.orbitMs,
  };

  // ── doors ──────────────────────────────────────────────────────────────────────────────
  const DR = potMap.doorBand.radiusCm, doorZ = 1.25;
  const archShape = (/** @type {number} */ w, /** @type {number} */ h, x0 = 0) => {
    const s = new THREE.Shape(), r = w / 2;
    s.moveTo(x0, 0); s.lineTo(x0 + w, 0); s.lineTo(x0 + w, h - r); s.absarc(x0 + r, h - r, r, 0, Math.PI, false); s.lineTo(x0, 0);
    return s;
  };
  const leafGeo = new THREE.ExtrudeGeometry(archShape(P.doorW, P.doorH), { depth: P.doorT, bevelEnabled: false, curveSegments: 10 });
  const glowGeo = new THREE.ShapeGeometry(archShape(P.doorW * 0.94, P.doorH * 0.96, -P.doorW * 0.47), 10);
  const doorMat = metals.brass('door');
  const glowMat = new THREE.MeshBasicMaterial({ name: 'pot:door-glow', color: 0xffffff, toneMapped: false });
  /** @type {THREE.InstancedMesh} */ let doorMesh = new THREE.InstancedMesh(leafGeo, doorMat, 8);
  /** @type {THREE.InstancedMesh} */ let glowMesh = new THREE.InstancedMesh(glowGeo, glowMat, 8);
  doorMesh.name = 'pot:doors'; glowMesh.name = 'pot:door-glows';
  doorMesh.castShadow = true;
  glowMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(8 * 3), 3);
  root.add(doorMesh, glowMesh);
  /** door openness 0…1 per seat, and the anchors */
  const doorK = new Float32Array(8).fill(1);
  /** a door's swing on its hinge from a touch (pot.react, table/react.js), degrees: a shut door rattles outward only */
  const doorWob = new Float32Array(8);
  /** @type {THREE.Object3D[]} */ let doorAnchors = [];
  const warm = new THREE.Color(COLOURS.doorBeam);
  const m4 = new THREE.Matrix4(), basis = new THREE.Matrix4(), rotY = new THREE.Matrix4(), tc = new THREE.Color();

  /** The pot-frame angle of a seat's door (the pot isn't turned: table angles). @param {number} seat */
  const angleOf = seat => seatAngle(n, seat, you);
  function placeDoor(/** @type {number} */ seat) {
    if (seat >= n) return;
    const a = angleOf(seat), c = Math.cos(a), s = Math.sin(a);
    const R = DR + 0.13;
    // local x along the tangent, y up (table z), z outward; the hinge is the door's left edge
    basis.makeBasis(new THREE.Vector3(-s, c, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(c, s, 0));
    basis.setPosition(c * R + s * P.doorW / 2, s * R - c * P.doorW / 2, doorZ);
    const wob = doorK[seat] < 0.05 ? Math.abs(doorWob[seat]) : doorWob[seat];
    rotY.makeRotationY(-(doorK[seat] * P.doorOpenDeg + wob) * D2R);
    m4.multiplyMatrices(basis, rotY);
    doorMesh.setMatrixAt(seat, m4);
    // the lit arch behind it, on the drum's face
    basis.setPosition(c * (DR + 0.1), s * (DR + 0.1), doorZ + 0.05);
    glowMesh.setMatrixAt(seat, basis);
    tc.copy(warm).multiplyScalar(0.1 + 0.95 * Math.min(1, doorK[seat] * 1.5));
    glowMesh.setColorAt(seat, tc);
    // the GLB's door: no leaf, the arch's own opening glows (shut = lit low from inside, open = full, receiving = more)
    chalice.setGlow(seat, 0.22 + 0.78 * Math.min(1, doorK[seat] * 1.5) + doorBoost[seat]);
    doorMesh.instanceMatrix.needsUpdate = true; glowMesh.instanceMatrix.needsUpdate = true;
    if (glowMesh.instanceColor) glowMesh.instanceColor.needsUpdate = true;
  }

  // ── beams ──────────────────────────────────────────────────────────────────────────────
  const beamLen = new Float32Array(8).fill(1);
  const beamMat = new THREE.ShaderMaterial({
    name: 'pot:beams', vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG,
    uniforms: { uColor: { value: new THREE.Color(COLOURS.doorBeam) }, uLen: { value: Array.from(beamLen) }, uTime: { value: 0 }, uIntensity: { value: P.beamIntensity }, uFlicker: { value: P.beamFlicker }, uHz: { value: P.beamFlickerHz } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  });
  const beamMesh = new THREE.Mesh(new THREE.BufferGeometry(), beamMat);
  beamMesh.name = 'pot:beams'; beamMesh.renderOrder = 5; beamMesh.frustumCulled = false;
  root.add(beamMesh);
  function buildBeams() {
    const half = TABLE.beamWidthDeg / 2 * D2R, r0 = TABLE.potR, r1 = TABLE.beamToR;
    const A = 6, L = 12, pos = [], seatA = [], fan = [], idx = [];
    for (let i = 0; i < n; i++) {
      const a = angleOf(i), v0 = pos.length / 3;
      for (let l = 0; l <= L; l++) for (let k = 0; k <= A; k++) {
        const u = l / L, w = k / A * 2 - 1, r = r0 + (r1 - r0) * u, ang = a + w * half;
        pos.push(Math.cos(ang) * r, Math.sin(ang) * r, P.beamLift + 0.05 * (1 - u));
        seatA.push(i); fan.push(u, w);
      }
      for (let l = 0; l < L; l++) for (let k = 0; k < A; k++) {
        const q = v0 + l * (A + 1) + k;
        idx.push(q, q + A + 1, q + 1, q + 1, q + A + 1, q + A + 2); // facing up (+z)
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aSeat', new THREE.Float32BufferAttribute(seatA, 1));
    g.setAttribute('aFan', new THREE.Float32BufferAttribute(fan, 2));
    g.setIndex(idx);
    beamMesh.geometry.dispose();
    beamMesh.geometry = g;
  }
  const pushBeams = () => { beamMat.uniforms.uLen.value = Array.from(beamLen); };

  // ── sparks on the spiral ────────────────────────────────────────────────────────────────
  const sparkPos = new Float32Array(8 * 3), sparkAlpha = new Float32Array(8);
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3).setUsage(THREE.DynamicDrawUsage));
  sparkGeo.setAttribute('aAlpha', new THREE.BufferAttribute(sparkAlpha, 1).setUsage(THREE.DynamicDrawUsage));
  const sparkMat = new THREE.ShaderMaterial({
    name: 'pot:sparks', vertexShader: SPARK_VERT, fragmentShader: SPARK_FRAG,
    uniforms: { uColor: { value: new THREE.Color(P.sparkColor) }, uSize: { value: 2.2 }, uScale: { value: 400 } },
    transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, toneMapped: false,
  });
  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  sparkPoints.name = 'pot:sparks'; sparkPoints.frustumCulled = false; sparkPoints.renderOrder = 30;
  root.add(sparkPoints);
  /** per seat: 'off' | 'climb' | 'orbit' | 'descend', and t along the path */
  /** WP-02 item 63: a spark held at a point (pot frame cm) instead of orbiting; null = orbit @type {(THREE.Vector3|null)[]} */
  const heldAt = new Array(8).fill(null);
  const sparks = Array.from({ length: 8 }, () => ({ state: /** @type {'off'|'climb'|'orbit'|'descend'} */ ('off'), t: 0, path: /** @type {ReturnType<typeof seatPath>|null} */ (null), orbitT0: 0, orbitEff: 0 }));
  const paths = () => Array.from({ length: n }, (_, i) => seatPath(angleOf(i), pathModel));
  let seatPaths = paths();
  const v3 = new THREE.Vector3();
  /** Where seat's spark is (pot frame → world: the spin turns the stem and bowl). @param {number} i @param {number} t */
  function sparkWorld(i, t) {
    const s = sparks[i];
    // WP-02 item 63: in chalice mode your spark is your pointer on the bowl's wall
    const held = heldAt[i];
    if (held && s.state === 'orbit') return v3.copy(held);
    const p = s.state === 'orbit' ? orbitAt(angleOf(i), s.orbitEff, pathModel) : (seatPaths[i] ?? seatPaths[0]).at(s.t);
    v3.set(p.x, p.y, p.z);
    // once inside the stem the spark turns with the spinning part
    if (s.state === 'orbit' || s.t > 0.2) v3.applyAxisAngle(Z, model.spin.rotation.z);
    return v3;
  }
  const Z = new THREE.Vector3(0, 0, 1);
  // WP-04 item 1 (idle ≈ 5 redraws/s): a spark that has reached the bowl circles it for `orbitSettleAfterMs`,
  // then its circling eases to a stop over `orbitSettleMs` and it hovers there (a still table draws nothing);
  // the loop asks for frames only while some spark actually moved
  const IDLE = R2P.idle;
  anim.loop((dt, t) => {
    let any = false, moved = false;
    for (let i = 0; i < 8; i++) {
      const s = sparks[i];
      if (s.state === 'off' || i >= n) { if (sparkAlpha[i] !== 0) moved = true; sparkAlpha[i] = 0; continue; }
      any = true;
      if (s.state === 'orbit' && !heldAt[i]) {
        const age = t - s.orbitT0, k = Math.max(0, Math.min(1, (age - IDLE.orbitSettleAfterMs) / IDLE.orbitSettleMs));
        s.orbitEff += Math.min(dt, 50) * (1 - k * k * (3 - 2 * k));
      }
      const w = sparkWorld(i, t), j = i * 3;
      if (Math.abs(sparkPos[j] - w.x) + Math.abs(sparkPos[j + 1] - w.y) + Math.abs(sparkPos[j + 2] - w.z) > 1e-4 || sparkAlpha[i] !== 1) moved = true;
      sparkPos.set([w.x, w.y, w.z], j);
      sparkAlpha[i] = 1;
    }
    sparkPoints.visible = any;
    if (moved) { sparkGeo.attributes.position.needsUpdate = true; sparkGeo.attributes.aAlpha.needsUpdate = true; }
    if (ctx.renderer) { const h = ctx.renderer.domElement?.clientHeight || 900; sparkMat.uniforms.uScale.value = h * ctx.camera.projectionMatrix.elements[5] * 0.5 * (ctx.renderer.getPixelRatio?.() ?? 1); }
    beamMat.uniforms.uTime.value = t / 1000;
    // the beams flicker gently: they ask for frames only at the idle rate (no keep-awake)
    return moved;
  }, 'p:sparks');

  // ── the crown (the dealer button) on the door band ──────────────────────────────────────
  const crownGeo = (() => {
    const pts = [];
    for (let k = 0; k <= 10; k++) { const a = k / 10 * Math.PI * 2; void a; }
    const s = new THREE.Shape();
    const w = 2.2, h = 1.3;
    s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h * 0.55);
    for (let k = 4; k >= 0; k--) { const x = -w / 2 + k * w / 4; s.lineTo(x + w / 8, h * 0.6); s.lineTo(x, h); }
    s.lineTo(-w / 2, 0);
    void pts;
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.35, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 1 });
    g.translate(0, 0, -0.17);
    return g;
  })();
  const crown = new THREE.Mesh(crownGeo, metals.brass());
  crown.name = 'pot:crown'; crown.castShadow = false; // wave 2b row 30: too small to show a shadow; one draw less in the shadow pass
  root.add(crown);
  let crownSeat = 0, crownAngle = 0, crownZ = 7.0;
  /** on the GLB the crown sits on the drum's shoulder (lane P) */
  const CHALICE_CROWN_Z = 7.7;
  function placeCrown(/** @type {number} */ a) {
    crownAngle = a;
    const R = DR - 1.1;
    crown.position.set(Math.cos(a) * R, Math.sin(a) * R, crownZ);
    crown.rotation.set(Math.PI / 2, 0, a + Math.PI / 2);
  }

  // ── effects ─────────────────────────────────────────────────────────────────────────────
  const bowlWorld = new THREE.Vector3(...potMap.bowl.centre);
  const timerWorld = () => model.timer.getWorldPosition(new THREE.Vector3());
  const ribbons = createRibbons({ anim, bowl: potMap.bowl });
  model.spin.add(ribbons.mesh);
  const roughN = createRoughNumbers({ anim, camera: ctx.camera, at: timerWorld, redraw: ctx.redraw });
  const tallyFx = createTally({ anim, camera: ctx.camera, at: () => bowlWorld.clone().setZ(potMap.bowl.rimZCm + 2.2) });
  const lightningFx = createLightning({ anim });
  const pourFx = createPour({ anim });
  const signPlate = /** @type {THREE.MeshStandardMaterial} */ (metals.brass('sign'));
  const signsFx = createSigns({ anim, pivots: model.signPivots, plate: signPlate, link: metals.brass(), markShadows: ctx.markShadows });
  model.spin.add(signsFx.group);
  root.add(roughN.group, tallyFx.group, lightningFx.mesh, pourFx.mesh);
  const engraveSign = (/** @type {string} */ text) => engraver.set('pot:sign', text.toUpperCase(), signPlate, { faceWidthCm: A4.signs.w, px: 80 });
  // WP-04 item 8: the plate takes its engraving patch now (a blank sign), so the stage's warm-up compiles
  // the engraved brass program; before, the first sign of the draw show linked it mid-play (20–40 ms)
  engraveSign(' ');

  // WP-02 item 64: the Pensieve under the ribbons (fitted to the placeholder's bowl, then to the GLB's)
  const pensieve = createPensieve({ parent: root, now: () => clock.now(), wake: ctx.wake });
  pensieve.fit(potMap.bowl.centre[2] - potMap.bowl.depthCm * 0.35, potMap.bowl.innerRadiusCm * 0.9, potMap.bowl.depthCm);
  anim.loop(dt => pensieve.update(dt, { camera: ctx.camera, height: ctx.renderer?.domElement?.clientHeight || 900, pr: ctx.renderer?.getPixelRatio?.() ?? 1 }), 'p:pensieve');
  /** the choreography's ribbon energy and a touch's boost on top (pot.react.glow) */
  let ribbonBase = 0, ribbonBoost = 0;

  // spin
  let spinSpeed = 0, spinning = false;
  anim.loop((dt) => {
    if (spinSpeed <= 0 && !spinning) return false;
    model.spin.rotation.z += spinSpeed * P.spinTurnsPerS * Math.PI * 2 * dt / 1000;
    signsFx.setSpin(spinSpeed);
    ctx.markShadows?.('pot:spin'); // the spinning iron / brass and the signs cast shadows
    return true;
  }, 'p:spin');

  /** Rebuild for n seats with `you` at the bottom. */
  function rebuild() {
    for (const a of doorAnchors) root.remove(a);
    doorAnchors = Array.from({ length: n }, (_, i) => {
      const o = new THREE.Object3D();
      o.name = `pot:door:${i}`;
      const a = angleOf(i);
      o.position.set(Math.cos(a) * DR, Math.sin(a) * DR, potMap.doorBand.zCm);
      o.rotation.z = a;
      root.add(o);
      return o;
    });
    doorMesh.count = n; glowMesh.count = n;
    for (let i = 0; i < n; i++) placeDoor(i);
    buildBeams(); pushBeams();
    seatPaths = paths();
    for (let i = n; i < 8; i++) sparks[i].state = 'off';
    placeCrown(angleOf(Math.min(crownSeat, n - 1)));
    void chalice.load(n, you).then(ok => { if (ok) useGlb(); });
  }
  /** The GLB is on screen: the placeholder and its hinged doors go, the effects move to its bowl, the spark's path runs up its centre. */
  let glbFitted = false;
  function useGlb() {
    for (let i = 0; i < n; i++) placeDoor(i);
    if (glbFitted) { seatPaths = paths(); return; }
    glbFitted = true;
    for (const m of model.meshes) m.visible = false;
    doorMesh.visible = false; glowMesh.visible = false;
    const G = chalice.geometry(), B = potMap.bowl;
    const bowlZ = G.bowl.liquidZ; // the liquid fills the dish (above the central well)
    // the Pensieve, the signs and the numbers follow the GLB's bowl
    const dz = bowlZ + 0.4 - B.centre[2], k = G.bowl.liquidR / B.innerRadiusCm;
    ribbons.mesh.position.z += dz; ribbons.mesh.scale.set(k, k, 1);
    // the Pensieve is the bowl's light now (item 64): the old ribbons would draw as thin dark threads over it
    ribbons.mesh.visible = false;
    for (const p of /** @type {any[]} */ (signsFx.list)) {
      const pv = p.pivot ?? p.sign?.parent;
      if (!pv) continue;
      const a = Math.atan2(pv.position.y, pv.position.x);
      pv.position.set(Math.cos(a) * (G.bowl.outerR + 0.7), Math.sin(a) * (G.bowl.outerR + 0.7), G.bowl.rimZ - 2.2);
    }
    model.timer.position.z = G.bowl.rimZ + potMap.timerAboveBowlCm;
    model.lipTip.set(G.bowl.outerR * 0.92, 0, G.bowl.rimZ);
    bowlWorld.set(0, 0, bowlZ);
    pensieve.fit(G.bowl.liquidZ, G.bowl.liquidR, G.bowl.liquidZ - G.bowl.floorZ);
    crownZ = CHALICE_CROWN_Z;
    placeCrown(crownAngle);
    // the spark's way: in through its door, to the centre, up the middle of the stem in a tight spiral, into the bowl
    const door = chalice.doorAt(you);
    pathModel.door = { radiusCm: door ? Math.hypot(door.front.x, door.front.y) : DR, zCm: door ? door.front.z : potMap.doorBand.zCm };
    pathModel.spiral = fitHelix({ z0Cm: pathModel.door.zCm + 1.5, z1Cm: G.stem.z1 + 1, radiusCm: G.stem.r }, { turns: 4, points: 64, radiusCm: G.stem.r * 0.4 });
    pathModel.bowl = { ...B, centre: [0, 0, bowlZ] };
    seatPaths = paths();
    ctx.wake('pot:glb');
  }
  const L0 = ctx.layout?.();
  if (L0) { n = L0.n; you = L0.you; }
  rebuild();

  /** The point a lightning strike lands at when no coins are given: the seat's throw zone. @param {number} seat */
  const throwPoint = seat => toTable(angleOf(seat), (TABLE.throwR0 + TABLE.throwR1) / 2, 0);

  const pot = {
    STAND_IN,
    root,
    model,
    /** WP-02 lane P: the owner's chalice (pot/chalice-glb.js) and the Pensieve in its bowl (pot/pensieve.js) */
    chalice, pensieve,
    /** item 62: a door's extra glow while it receives (0 = none) @param {number} seat @param {number} k */
    boostDoor(seat, k) { if (seat >= 0 && seat < 8) { doorBoost[seat] = Math.max(0, k); placeDoor(seat); } },
    metals,
    engraver,
    anim,
    /** effect pieces, for other lanes' choreography and tests */
    fx: { ribbons, rough: roughN, tally: tallyFx, lightning: lightningFx, pour: pourFx, signs: signsFx },
    /** Rebuild for a seat count / your seat (doors per seat at each seat's angle). @param {number} nextN @param {number} nextYou */
    setSeats(nextN, nextYou) { n = nextN; you = nextYou; rebuild(); log('setSeats', [n, you]); },
    /** Doors: open = not ready (swung 80°, arch lit); shut takes 240 ms with a clunk. */
    doors: {
      /** @param {number} seat @param {boolean} open @returns {Promise<void>} */
      set(seat, open) {
        log('doors.set', [seat, open]);
        if (seat < 0 || seat >= n) return Promise.resolve();
        const from = doorK[seat], to = open ? 1 : 0;
        emit('pot:door', { seat, open: !!open });
        return anim.run(open ? P.doorOpenMs : TIMING.doorShutMs, k => { doorK[seat] = from + (to - from) * (open ? easeOutCubic(k) : k * k); placeDoor(seat); }, 'door' + seat);
      },
      /** @param {number} seat @returns {boolean} */
      isOpen(seat) { return (doorK[seat] ?? 0) > 0.5; },
      /** openness 0…1 per seat (tests) */
      state: () => Array.from(doorK.slice(0, n)),
      /** the door's hinge-side world transform (tests) @param {number} seat */
      angle: seat => angleOf(seat),
    },
    /** Door light beams (#ffb347, gentle flicker), pulled back in 300 ms when the door shuts. */
    beams: {
      /** @param {number} seat @param {boolean} on @returns {Promise<void>} */
      set(seat, on) {
        log('beams.set', [seat, on, COLOURS.doorBeam]);
        if (seat < 0 || seat >= n) return Promise.resolve();
        const from = beamLen[seat], to = on ? 1 : 0;
        return anim.run(TIMING.beamPullMs, k => { beamLen[seat] = from + (to - from) * (on ? easeOutCubic(k) : easeInOut(k)); pushBeams(); }, 'beam' + seat);
      },
      /** length 0…1 per seat (tests) */
      state: () => Array.from(beamLen.slice(0, n)),
      mesh: beamMesh,
    },
    /** The spark's spiral path through the stem: in 0.9 s (then orbit in the bowl), out 0.9 s. */
    spark: {
      /** @param {number} seat @returns {Promise<void>} */
      in(seat) {
        log('spark.in', [seat]);
        if (seat < 0 || seat >= n) return Promise.resolve();
        const s = sparks[seat];
        s.state = 'climb'; s.t = 0;
        emit('pot:spark', { seat, dir: 'in' });
        return anim.run(TIMING.sparkSpiralMs, (k, t) => { s.t = smooth(k); if (k >= 1) { s.state = 'orbit'; s.orbitT0 = t; s.orbitEff = 0; } }, 'spark' + seat);
      },
      /** @param {number} seat @returns {Promise<void>} */
      out(seat) {
        log('spark.out', [seat]);
        if (seat < 0 || seat >= n) return Promise.resolve();
        const s = sparks[seat];
        if (s.state === 'off') return Promise.resolve();
        s.state = 'descend'; s.t = 1;
        emit('pot:spark', { seat, dir: 'out' });
        return anim.run(TIMING.sparkSpiralMs, k => { s.t = 1 - smooth(k); if (k >= 1) s.state = 'off'; }, 'spark' + seat);
      },
      /** WP-02 item 63: hold a seat's orbiting spark at a point (pot frame cm), or let it orbit again (null). @param {number} seat @param {{x: number, y: number, z: number}|null} p */
      hold(seat, p) { if (seat < 0 || seat >= 8) return; heldAt[seat] = p ? (heldAt[seat] ?? new THREE.Vector3()).set(p.x, p.y, p.z) : null; ctx.wake('pot:hold'); },
      /** The path as a function of t 0…1 (table cm), for other lanes' effects. @param {number} seat @param {number} t */
      at(seat, t) { const p = (seatPaths[seat] ?? seatPaths[0]).at(t); return { x: p.x, y: p.y, z: p.z }; },
      /** Where each spark is now: state and table cm (tests). */
      state: () => sparks.slice(0, n).map((s, i) => ({ seat: i, state: s.state, t: +s.t.toFixed(3), at: s.state === 'off' ? null : sparkWorld(i, clock.now()).toArray().map(v => +v.toFixed(2)) })),
    },
    /** The two signs on their chains, engraved with the stat name. */
    signs: {
      /** @param {string} statName @returns {Promise<void>} */
      show(statName) { log('signs.show', [statName]); return signsFx.show(statName, engraveSign); },
      /** @param {number} k swing energy 0–1 */
      swing(k) { log('signs.swing', [k]); signsFx.swing(k); },
      hide() { log('signs.hide', []); return signsFx.hide(); },
      /** The engraving goes from the plates (the void's burn takes it off: wave 2b row 16). */
      blank() { log('signs.blank', []); engraveSign(''); ctx.wake('pot:signs'); },
    },
    /** Bowl ribbons (40–80, violet #7a3cff by default). */
    bowl: {
      /** @param {number} k 0–1: speed and brightness (rises as the countdown falls) */
      setEnergy(k) { log('bowl.setEnergy', [k]); ribbonBase = Math.max(0, Math.min(1, Number(k) || 0)); ribbons.setEnergy(Math.min(1, ribbonBase + ribbonBoost)); pensieve.energy(ribbonBase); },
      /** @param {string} hex */
      setColour(hex) { log('bowl.setColour', [hex ?? COLOURS.bowlDefault]); ribbons.setColour(hex ?? COLOURS.bowlDefault); pensieve.colour(hex ?? COLOURS.bowlDefault); },
      /** the draw: the sparks in the bowl swirl and shoot up out of the top @returns {Promise<void>} */
      burst() { log('bowl.burst', []); return ribbons.burst(); },
    },
    /** Rough glowing numbers over the bowl (the countdown and the pot total). */
    rough: {
      /**
       * A Knut amount (a whole number, or its digits) is shown as coins, "1 G 2 S 4 K" (shared
       * `format`; WP-02 wave 2b row 7): the pot total, its count-up and the payouts. Other text as is.
       * @param {string | number} text
       */
      // WP-06 item 4: a Knut amount is spelled ("4 Sickles", one coin kind a line), never "4 S" (read as a countdown "45")
      show(text) { const t = /^\d+$/.test(String(text).trim()) ? potWords(Number(text)) : String(text); log('rough.show', [text]); if (performance.now() < quietUntil) return; roughN.show(t); },
      /** WP-06: the showdown's strikes and verdict own the space over the bowl; late pot count-ups wait (at most `ms`) */
      quiet(ms = 0) { quietUntil = ms > 0 ? performance.now() + ms : 0; if (ms > 0) roughN.hide(); },
      /** Text exactly as given (the countdown's seconds). @param {string | number} text */
      // WP-04 pass 2 (idle gate): the ante step's / countdown's number changes once a second; it asks for one
      // frame (its fade-in asks for its own), not a full wake with its 600 ms full-rate tail (~36 redraws/s)
      // WP-06 item 2: and now not even that: the stage's idle tick (every 200 ms) draws the new digit
      raw(text) { calls.push({ fn: 'rough.raw', args: [text] }); if (calls.length > 500) calls.shift(); roughN.show(String(text)); },
      hide() { log('rough.hide', []); roughN.hide(); },
      /** WP-06 tests: what the bowl shows now, and whether it is shown */
      get text() { return roughN.text; },
      get shown() { return roughN.shown; },
    },
    /** A raise's strike: orange branching lines from the pot number to that player's thrown coins. */
    lightning: {
      /** @param {number} seat @param {{x: number, y: number}} [to] table cm @returns {Promise<void>} */
      strike(seat, to) {
        log('lightning.strike', [seat, to]);
        const end = to ?? (seat >= 0 && seat < n ? throwPoint(seat) : { x: 0, y: -20 });
        const from = timerWorld(); from.z -= 1.5;
        return lightningFx.strike({ x: from.x, y: from.y, z: from.z }, { x: end.x, y: end.y, z: 0.25 });
      },
    },
    /** Payout: glowing lines spill over the pour lip and run to a seat. */
    pour: {
      /** @param {number} seat @param {(k: number) => void} [onProgress] @returns {Promise<void>} */
      to(seat, onProgress) {
        log('pour.to', [seat]);
        const lip = model.lipTip.clone().applyAxisAngle(Z, model.spin.rotation.z);
        const to = seat >= 0 && seat < n ? toTable(angleOf(seat), A4.pour.toD, -4) : { x: 0, y: -40 };
        return pourFx.to({ x: lip.x, y: lip.y, z: lip.z }, to, TABLE.potR, onProgress);
      },
    },
    /** Tally marks for the pile's remaining count, groups of five, in the bowl. */
    tally: {
      /** @param {number} remaining @returns {Promise<void>} */
      show(remaining) { log('tally.show', [remaining]); return tallyFx.show(remaining, TIMING.tallyMs); },
      hide() { log('tally.hide', []); tallyFx.hide(); },
    },
    /** The Pot spinning at showdown (the signs swing harder). */
    spin: {
      /** @returns {Promise<void>} resolves at full speed */
      start() {
        log('spin.start', []);
        spinning = true;
        const from = spinSpeed;
        signsFx.swing(0.6);
        return anim.run(P.spinUpMs * (1 - from), k => { spinSpeed = from + (1 - from) * easeInOut(k); }, 'spin');
      },
      stop() {
        log('spin.stop', []);
        const from = spinSpeed;
        return anim.run(P.spinDownMs, k => { spinSpeed = from * (1 - easeOutCubic(k)); if (k >= 1) { spinning = false; spinSpeed = 0; } }, 'spin');
      },
      get speed() { return spinSpeed; },
    },
    /** The brass button crown on the door band. */
    crown: {
      /** @param {number} seat @returns {Promise<void>} */
      moveTo(seat) {
        log('crown.moveTo', [seat]);
        if (seat < 0 || seat >= n) return Promise.resolve();
        crownSeat = seat;
        const from = crownAngle;
        let to = angleOf(seat);
        while (to - from > Math.PI) to -= Math.PI * 2;
        while (to - from < -Math.PI) to += Math.PI * 2;
        return anim.run(P.crownMs, k => placeCrown(from + (to - from) * easeInOut(k)), 'crown');
      },
      get seat() { return crownSeat; },
      mesh: crown,
    },
    /**
     * Physical reactions (checker stage 3 item 24; driven by table/react.js from hover, press and
     * hand hits). Offsets only: they never change a door's state or the spin.
     */
    react: {
      /** a door's extra swing on its hinge, degrees @param {number} seat @param {number} deg */
      door(seat, deg) { if (seat < 0 || seat >= n) return; doorWob[seat] = deg; placeDoor(seat); },
      /** the bowl's rock on its stem: lean (x, y) radians, table frame */
      rock(/** @type {number} */ x, /** @type {number} */ y) { model.spin.rotation.x = -y; model.spin.rotation.y = x; ctx.markShadows?.('pot:rock'); },
      /** extra ribbon energy on top of the choreography's (hover / press), 0–1 */
      glow(/** @type {number} */ k) { ribbonBoost = Math.max(0, Math.min(1, k)); ribbons.setEnergy(Math.min(1, ribbonBase + ribbonBoost)); },
      /** a kick to one sign (or both), rad/s @param {number} i @param {number} w */
      sign(i, w) { signsFx.nudge(i, w); },
      /** where the signs hang (world cm, only while shown) */
      signsAt: () => signsFx.out > 0.1 ? signsFx.list.map(p => p.sign.getWorldPosition(new THREE.Vector3())) : [],
      /** tests */
      state: () => ({ doors: Array.from(doorWob.slice(0, n)), rock: Math.hypot(model.spin.rotation.x, model.spin.rotation.y), glow: ribbonBoost }),
    },
    /** World anchors other lanes use (table cm). */
    anchors: {
      timer: () => timerWorld(),
      bowl: () => bowlWorld.clone(),
      lip: () => model.lipTip.clone().applyAxisAngle(Z, model.spin.rotation.z),
      door: (/** @type {number} */ seat) => doorAnchors[seat]?.getWorldPosition(new THREE.Vector3()) ?? null,
    },
    /** After a WebGL context restore. */
    restore() {
      log('restore', []);
      engraver.restore(); chalice.restore();
      for (const i of [doorMesh, glowMesh]) i.instanceMatrix.needsUpdate = true;
      if (glowMesh.instanceColor) glowMesh.instanceColor.needsUpdate = true;
    },
    dispose() {
      anim.dispose();
      ctx.scene.remove(root);
      model.dispose(); leafGeo.dispose(); glowGeo.dispose(); glowMat.dispose(); beamMesh.geometry.dispose(); beamMat.dispose();
      sparkGeo.dispose(); sparkMat.dispose(); crownGeo.dispose();
      ribbons.dispose(); roughN.dispose(); tallyFx.dispose(); lightningFx.dispose(); pourFx.dispose(); signsFx.dispose();
      metals.dispose(); chalice.dispose(); pensieve.dispose();
    },
  };
  return pot;
}

/** @typedef {ReturnType<typeof createPot>} Pot */

const potModule = { STAND_IN, createPot, calls };
export default potModule;
