// @ts-check
/**
 * The wooden settings box on its black marble plinth (WP-08 item 113, lane G; was lane A4's slider box, hidden in WP-02
 * item 24 and replaced by a DOM block in round 3; the owner, night play-test: "settings go back onto the old wooden box on
 * the black marble").
 *
 * A walnut block standing on a black marble plinth, off your mat, with five bars that toggle independently, sliding
 * right for on: Sound, Reflections, Spotlight, Sit out, Cash out (a vote: a gilded fill = yes ÷ needed and an engraved
 * "2 / 4"). The build's mechanism drives them (kit/board/mechanism.js `coupled: false`), so its bar:* events play the
 * kit's clinks (kit/audio/wiring.js). Labels are engraved and gilded (legible at 1280 × 720), "on" is engraved at each
 * groove's right end. For the host a small brass plate "Game settings" opens the host's dialogue (`onPlate`).
 *
 * Pointer: press a bar and drag it, or click anywhere on its row (label, groove, bar) and it slides by itself. Works
 * with the real cursor at any time (also while the spark is in the chalice): the handlers run on `window` in the
 * capture phase and raycast the box themselves. Each bar has an HTML proxy (role="switch") for the keyboard.
 * The box reacts to hits: `hit(x, y, speed)` (a hand sweeping through it) rattles the bars and jolts the box.
 *
 * Box frame: X = your right (the bars' travel), Y = away from you, Z = up. Only your own seat has one.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import G2 from '../config/r2g.js';
import R2C from '../config/r2c.js';
import { createMechanism } from '../kit/board/mechanism.js';
import { turnedKnobGeometry } from '../kit/board/bars.js';
import { board as KB } from '../kit/board/layout.js';
import { createBrushedSteel, createOiledWood } from '../kit/materials/index.js';
import { addPatch } from '../kit/materials/patch.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { board as KR } from '../kit/config/render.js';
import { emit } from '../kit/bus.js';
import { clock } from '../kit/util/clock.js';
import { rng } from '../kit/util/rng.js';
import { seatAngle, toTable, signedDistance, matOutline } from '../../shared/layout.js';

const B = G2.box;

/** Rounded rectangle path (kit/board/woodblock.js). @param {THREE.Shape|THREE.Path} p @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1 @param {number} r */
function roundRect(p, x0, y0, x1, y1, r) {
  p.moveTo(x0 + r, y0);
  p.lineTo(x1 - r, y0); p.quadraticCurveTo(x1, y0, x1, y0 + r);
  p.lineTo(x1, y1 - r); p.quadraticCurveTo(x1, y1, x1 - r, y1);
  p.lineTo(x0 + r, y1); p.quadraticCurveTo(x0, y1, x0, y1 - r);
  p.lineTo(x0, y0 + r); p.quadraticCurveTo(x0, y0, x0 + r, y0);
  return p;
}
/** the five bars, far → near */
export const BOX_BARS = /** @type {readonly string[]} */ (B.bars);
const LABELS = /** @type {Record<string, string>} */ (B.labels);

/** A black marble texture (veins on near-black), drawn once. @returns {THREE.CanvasTexture|null} */
function marbleTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  g.fillStyle = '#0b0b0d'; g.fillRect(0, 0, 512, 512);
  const r = rng.fork();
  for (let k = 0; k < 14; k++) {
    let x = r.next() * 512, y = r.next() * 512, a = r.next() * Math.PI * 2;
    g.strokeStyle = `rgba(${200 + (r.next() * 40 | 0)}, ${195 + (r.next() * 40 | 0)}, ${190 + (r.next() * 30 | 0)}, ${0.08 + r.next() * 0.22})`;
    g.lineWidth = 0.6 + r.next() * (k < 3 ? 2.6 : 1.2);
    g.beginPath(); g.moveTo(x, y);
    for (let s = 0; s < 40; s++) { a += (r.next() - 0.5) * 0.7; x += Math.cos(a) * 14; y += Math.sin(a) * 14; g.lineTo(x, y); }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

/**
 * @param {{root: THREE.Object3D, metals: import('../fx/metals.js').Metals, tex: any, camera: THREE.Camera, dom: HTMLElement | null, anim: import('../fx/animator.js').Animator, wake: (r: string) => void, live: boolean}} host
 */
export function createSliderBox(host) {
  const k = B.k, W = B.w, H = B.h, T = B.t;
  const travel = KB.travel * k;
  const barL = B.barL, barH = KB.bar.height * k, barT = KB.bar.thickness * k;
  const grooveH = KB.groove.height * k, grooveD = B.grooveD;
  const gx0 = -W / 2 + B.labelW + 0.4, gx1 = W / 2 - 1.0 - KB.tab.w * 0.8 - 0.3; // room for the brass tab at its right end           // groove from the label column to the right edge
  const restX = gx0 + 0.15;                                           // a bar's left end at rest
  const rowsY = B.rowsY, N = BOX_BARS.length;
  const group = new THREE.Group();
  group.name = 'table:slider:0';
  group.visible = false; // until it is placed (never a frame on the chalice at the table's centre)
  host.root.add(group);
  /** the jolt (box wobble) sits between the group (placed) and the pieces */
  const body = new THREE.Group(); body.name = 'slider:body';
  group.add(body);

  // ── the black marble plinth (its foot on the background, its top a little over the mat plane) ─────
  const P = B.plinth, podH = R2C.podium?.heightCm ?? 6;
  const plinthH = podH + P.top;
  const plinthGeo = new RoundedBoxGeometry(W + P.margin * 2, H + P.margin * 2, plinthH, 3, 0.5);
  plinthGeo.translate(0, 0, -podH + plinthH / 2);
  const marbleTex = host.live ? marbleTexture() : null;
  const marbleMat = new THREE.MeshPhysicalMaterial({ name: 'slider:marble', color: '#ffffff', roughness: 0.18, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08, ...(marbleTex ? { map: marbleTex } : { color: '#0d0d10' }) });
  const plinth = new THREE.Mesh(plinthGeo, marbleMat);
  plinth.name = 'slider:plinth'; plinth.castShadow = true; plinth.receiveShadow = true;
  group.add(plinth);
  body.position.z = P.top;

  // ── the block: the original Valheim Checker woodblock (kit/board/woodblock.js), made for five rows ─────────────
  // the owner 2026-11-24: "exactly the wooden box from the original Valheim Checker": the same slab (a rounded rectangle
  // extruded with the kit's bevel and corner radius), the same oiled walnut (grain along the board's height), the same
  // routed grooves (cut out of the top face and drawn as darker cavities), brass tabs at each groove's right end and
  // a brass plaque (here the host's "Game settings").
  const bev = KB.bevel, cr = KB.cornerRadius;
  const shape = roundRect(new THREE.Shape(), -W / 2 + bev, -H / 2 + bev, W / 2 - bev, H / 2 - bev, Math.max(0.05, cr - bev));
  const slabGeo = new THREE.ExtrudeGeometry(shape, { depth: T - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: KB.bevelSegments, curveSegments: 8 });
  slabGeo.translate(0, 0, bev);
  {
    const pos = slabGeo.getAttribute('position'), uv = slabGeo.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + W / 2) / W, (pos.getY(i) + H / 2) / H);
    uv.needsUpdate = true;
  }
  const wood = (/** @type {[number, number]} */ rep, /** @type {string} */ name) => {
    const m = host.live ? createOiledWood(host.tex, { raw: true, repeat: rep }) : new THREE.MeshStandardMaterial({ color: '#3a2416', roughness: 0.5 });
    m.name = name; return m;
  };
  const top = wood([W / 24, H / 48], 'slider:block-top'), sides = wood([1 / 24, 1 / 48], 'slider:block-sides');
  const gRect = rowsY.map(y => new THREE.Vector4(gx0, y - grooveH / 2, gx1, y + grooveH / 2));
  while (gRect.length < 8) gRect.push(new THREE.Vector4(1e4, 1e4, 1e4, 1e4));
  addPatch(top, {
    key: 'boxCutouts',
    uniforms: { uCut: { value: gRect }, uTopZ: { value: T } },
    vertexHead: 'varying vec3 vcBoxPos;', vertexBody: 'vcBoxPos = position;',
    fragmentHead: 'uniform vec4 uCut[8]; uniform float uTopZ; varying vec3 vcBoxPos;',
    afterMap: `if (vcBoxPos.z > uTopZ - 0.002) { for (int i = 0; i < 8; i++) { vec4 r = uCut[i]; if (vcBoxPos.x > r.x && vcBoxPos.x < r.z && vcBoxPos.y > r.y && vcBoxPos.y < r.w) discard; } }`,
  });
  const slab = new THREE.Mesh(slabGeo, [top, sides]);
  slab.name = 'slider:block'; slab.castShadow = true; slab.receiveShadow = true;
  // the routed grooves: the inside of a box per row (floor and walls), the kit's darker groove shade
  const grooveGeo = mergeGeometries(rowsY.map(y => new THREE.BoxGeometry(gx1 - gx0, grooveH, grooveD).translate((gx0 + gx1) / 2, y, T - grooveD / 2)));
  const grooveMat = wood([1, 0.5], 'slider:groove');
  if (/** @type {any} */ (grooveMat).color) /** @type {any} */ (grooveMat).color.setScalar(KR.grooveShade ?? 0.42);
  grooveMat.side = THREE.BackSide;
  const grooves = new THREE.Mesh(grooveGeo, grooveMat);
  grooves.name = 'slider:grooves'; grooves.receiveShadow = true;
  // brass tabs at each groove's right end (the kit's tab, at this box's scale)
  const tabW = KB.tab.w * 0.8, tabH = Math.min(KB.tab.h * k, grooveH * 0.9);
  const tabGeo = new RoundedBoxGeometry(tabW, tabH, KB.tab.thickness * 1.5, 2, 0.03);
  const tabMat = host.metals.brass('box-tab');
  const tabs = new THREE.InstancedMesh(tabGeo, tabMat, N);
  tabs.name = 'slider:tabs'; tabs.receiveShadow = true;
  rowsY.forEach((y, i) => tabs.setMatrixAt(i, new THREE.Matrix4().makeTranslation(gx1 + 0.25 + tabW / 2, y, T + KB.tab.thickness * 0.75)));
  body.add(slab, grooves, tabs);

  // engraved, gilded labels (and the vote count, the "on" marks, the host plate's words) on one canvas decal
  const pxc = B.pxPerCm;
  const canvas = host.live && typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (canvas) { canvas.width = Math.round(W * pxc); canvas.height = Math.round(H * pxc); }
  const labelTex = canvas ? new THREE.CanvasTexture(canvas) : null;
  if (labelTex) { labelTex.colorSpace = THREE.SRGBColorSpace; labelTex.anisotropy = 8; }
  const labelMat = new THREE.MeshStandardMaterial({ name: 'slider:engrave', color: '#f2d27a', emissive: '#5a3c10', emissiveIntensity: 0.55, metalness: 0.6, roughness: 0.35, transparent: true, depthWrite: false, ...(labelTex ? { alphaMap: labelTex } : { opacity: 0 }) });
  const labelPlane = new THREE.Mesh(new THREE.PlaneGeometry(W, H), labelMat);
  labelPlane.name = 'slider:labels'; labelPlane.renderOrder = 3;
  labelPlane.position.set(0, 0, T + 0.012);
  body.add(labelPlane);
  // the host's plate (brass, under its engraved words)
  const plateGeo = new THREE.ExtrudeGeometry(roundRect(new THREE.Shape(), -B.plate.w / 2, -B.plate.h / 2, B.plate.w / 2, B.plate.h / 2, KB.plaque.radius * 0.6), { depth: KB.plaque.thickness, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2, curveSegments: 6 });
  plateGeo.translate(0, 0, -0.18); // its face just under the engraved words (T + 0.24)
  const plate = new THREE.Mesh(plateGeo, host.metals.brass('box-plate'));
  plate.name = 'slider:plate'; plate.position.set(0, B.plate.y, T + 0.1); plate.visible = false;
  body.add(plate);
  const plateWordsMat = new THREE.MeshStandardMaterial({ name: 'slider:plate-words', color: '#2a1606', roughness: 0.8, transparent: true, depthWrite: false, ...(labelTex ? { alphaMap: labelTex } : { opacity: 0 }) });
  // the plate's words share the canvas: a second decal over the plate only (its UVs crop the plate's rectangle)
  const pwGeo = new THREE.PlaneGeometry(B.plate.w, B.plate.h);
  { const uv = pwGeo.attributes.uv; for (let i = 0; i < uv.count; i++) { const u = uv.getX(i), v = uv.getY(i); uv.setXY(i, (W / 2 + (u - 0.5) * B.plate.w) / W, (H / 2 + B.plate.y + (v - 0.5) * B.plate.h) / H); } }
  const plateWords = new THREE.Mesh(pwGeo, plateWordsMat);
  plateWords.name = 'slider:plate-words'; plateWords.renderOrder = 4; plateWords.position.set(0, B.plate.y, T + 0.24); plateWords.visible = false;
  body.add(plateWords);

  let votes = { yes: 0, needed: 0 };
  let hostPlate = false;
  /** per-bar label overrides @type {Record<string, string>} */
  const override = {};
  const labelOf = (/** @type {string} */ bar) => override[bar] ?? LABELS[bar] ?? bar;
  const cy = (/** @type {number} */ yCm) => (H / 2 - yCm) * pxc;   // box Y (cm) → canvas y (px)
  const cx = (/** @type {number} */ xCm) => (W / 2 + xCm) * pxc;
  function paintLabels() {
    if (!canvas) return;
    const c = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.fillStyle = '#fff'; c.textBaseline = 'middle'; c.textAlign = 'left';
    const big = Math.round(B.letterCm * pxc), small = Math.round(B.letterCm * pxc * 0.7);
    BOX_BARS.forEach((bar, i) => {
      const y = cy(rowsY[i]);
      c.font = `${big}px "IM Fell English", Georgia, serif`;
      let text = labelOf(bar);
      // fit the column
      while (c.measureText(text).width > (B.labelW - 1.1) * pxc && parseInt(c.font) > 20) c.font = `${parseInt(c.font) - 2}px "IM Fell English", Georgia, serif`;
      const yy = bar === 'cashOut' && votes.needed > 0 ? y - small * 0.45 : y;
      c.fillText(text, cx(-W / 2 + 0.8), yy);
      if (bar === 'cashOut' && votes.needed > 0) {
        c.font = `${small}px "IM Fell English", Georgia, serif`;
        c.fillText(`${votes.yes} of ${votes.needed} slid`, cx(-W / 2 + 0.85), y + big * 0.48);
      }
      // "on" at the groove's right end, above it
      c.font = `${small}px "IM Fell English SC", Georgia, serif`;
      c.textAlign = 'right'; c.globalAlpha = 0.8; c.fillText('on', cx(gx1 - 0.1), cy(rowsY[i] + grooveH / 2 + 0.45)); c.globalAlpha = 1; c.textAlign = 'left';
    });
    if (hostPlate) {
      c.font = `${Math.round(small * 1.25)}px "IM Fell English SC", Georgia, serif`;
      c.textAlign = 'center'; c.fillText('Game settings', cx(0), cy(B.plate.y)); c.textAlign = 'left';
    }
    if (labelTex) labelTex.needsUpdate = true;
  }
  // the label column's words must not show on the plate decal and vice versa: the plate's words are painted only
  // inside the plate's rectangle and nothing else is there
  paintLabels();
  if (typeof document !== 'undefined' && /** @type {any} */ (document).fonts?.ready) /** @type {any} */ (document).fonts.ready.then(() => { paintLabels(); host.wake('slider'); });

  // ── bars and knobs (the build's, scaled) ─────────────────────────────────────────────────
  const barGeo = new RoundedBoxGeometry(barL, barH, barT, 3, 0.05);
  const steel = host.live ? createBrushedSteel(host.tex, { half: new THREE.Vector3(barL / 2, barH / 2, barT / 2), bevel: 0.05 }) : new THREE.MeshStandardMaterial({ name: 'slider:steel', color: '#9aa0a8', metalness: 1, roughness: 0.35 });
  const K = { ...KB.knob };
  for (const key of /** @type {(keyof typeof K)[]} */ (['length', 'height', 'drawnHeight', 'thickness', 'chamfer', 'cap', 'stem', 'rise'])) /** @type {any} */ (K)[key] = /** @type {number} */ (K[key]) * k;
  const knobGeo = turnedKnobGeometry(K);
  const knobMat = host.metals.brass('knob');
  // the cash-out vote: a gilded fill inset along that bar's top
  const fillGeo = new THREE.BoxGeometry(1, barH * 0.36, 0.02);
  fillGeo.translate(0.5, 0, 0);
  const fill = new THREE.Mesh(fillGeo, host.metals.gilt());
  fill.name = 'slider:vote-fill';
  const barZ = T - grooveD + barT / 2 + 0.25;
  const bodies = new THREE.InstancedMesh(barGeo, steel, N); bodies.name = 'slider:bars'; bodies.castShadow = true;
  const knobs = new THREE.InstancedMesh(knobGeo, knobMat, N); knobs.name = 'slider:knobs'; knobs.castShadow = true;
  bodies.frustumCulled = knobs.frustumCulled = false;
  body.add(bodies, knobs, fill);
  fill.scale.x = 0.0001; fill.visible = false;
  const CASH = BOX_BARS.indexOf('cashOut');
  const bm = new THREE.Matrix4();
  /** bar i's left end, box frame @type {{x: number, y: number, z: number}[]} */
  const bars = BOX_BARS.map((_, i) => ({ x: restX, y: rowsY[i], z: barZ }));
  function placeBars() {
    bars.forEach((b, i) => {
      bodies.setMatrixAt(i, bm.makeTranslation(b.x + barL / 2, b.y, b.z));
      knobs.setMatrixAt(i, bm.makeTranslation(b.x + barL - K.length / 2, b.y, b.z + barT / 2));
    });
    if (CASH >= 0) fill.position.set(bars[CASH].x + 0.15, bars[CASH].y, bars[CASH].z + barT / 2 + 0.012);
    bodies.instanceMatrix.needsUpdate = true; knobs.instanceMatrix.needsUpdate = true;
  }
  placeBars();

  // ── the mechanism (independent) ──────────────────────────────────────────────────────────
  /** @type {Set<(bar: string, on: boolean) => void>} */
  const listeners = new Set();
  const fork = rng.fork();
  const mech = createMechanism(/** @type {any} */ ({
    categories: [...BOX_BARS], coupled: false, on: [], travel,
    now: () => clock.now(), random: () => fork.next(),
    emit: (/** @type {string} */ type, /** @type {any} */ data) => { emit(type, { ...data, bar: data.category, box: 'slider' }); host.wake(type); },
    select: (/** @type {string} */ bar, /** @type {boolean} */ on) => {
      emit('slider:toggle', { bar, on });
      proxySync();
      for (const f of listeners) { try { f(bar, on); } catch (e) { console.error(e); } }
    },
  }));
  // the jolt: a damped spring on the body's tilt (x, y) and lift
  const J = B.jolt, jw = 2 * Math.PI * J.hz;
  const jolt = { ax: 0, vx: 0, ay: 0, vy: 0, z: 0, vz: 0 };
  const jolting = () => Math.abs(jolt.ax) + Math.abs(jolt.vx) + Math.abs(jolt.ay) + Math.abs(jolt.vy) + Math.abs(jolt.z) + Math.abs(jolt.vz) > 1e-4;
  const moving = () => mech.bars.some(b => !(b.state === 'resting' || b.state === 'latched') || Math.abs(b.rattle.value) > 1e-4 || Math.abs(b.nudge.value) > 1e-4 || Math.abs(b.lift.value) > 1e-4);
  let wasBusy = true;
  host.anim.loop(dt => {
    mech.step(Math.min(dt, 50));
    // the jolt's spring (semi-implicit Euler, s)
    const h = Math.min(dt, 50) / 1000;
    for (const [p, v] of /** @type {const} */ ([['ax', 'vx'], ['ay', 'vy'], ['z', 'vz']])) {
      jolt[v] += (-jw * jw * jolt[p] - 2 * J.zeta * jw * jolt[v]) * h;
      jolt[p] += jolt[v] * h;
    }
    body.rotation.set(jolt.ax, jolt.ay, 0);
    body.position.z = P.top + Math.max(0, jolt.z);
    const busy = moving() || jolting();
    if (!busy && !host.anim.running('slider-fill') && !wasBusy) return false;
    wasBusy = busy;
    mech.bars.forEach((b, i) => {
      bars[i].x = restX + b.pos.value + b.nudge.value;
      bars[i].y = rowsY[i] + b.rattle.value;
      bars[i].z = barZ + b.lift.value * k;
    });
    placeBars();
    return busy;
  });
  /** knock the box: `s` 0..1 strength, (lx, ly) box-local point of the hit */
  let knocks = 0;
  function knock(/** @type {number} */ s, lx = 0, ly = 0) {
    s = Math.max(0, Math.min(1, s));
    if (s < 0.02) return;
    const rad = J.deg * Math.PI / 180 * s * 12; // an angular velocity kick (rad/s) that peaks near `deg`
    jolt.vx += rad * Math.sign(ly || 1) * -1; jolt.vy += rad * Math.sign(lx || 1); jolt.vz += J.liftCm * s * 25;
    mech.impact(b => s * Math.max(0.2, 1 - Math.abs((rowsY[mech.bars.indexOf(b)] ?? 0) - ly) / H));
    knocks++;
    host.wake('slider');
  }

  // ── pointer: press a bar and drag it, or click its row; the host's plate ───────────────
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(), hitP = new THREE.Vector3(), inv = new THREE.Matrix4();
  /** pointer → box-local point on the slab's top (null: no hit) @param {{clientX: number, clientY: number}} e */
  function localAt(e) {
    const el = host.dom; if (!el) return null;
    const r = el.getBoundingClientRect();
    ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
    ray.setFromCamera(ndc, host.camera);
    body.updateMatrixWorld(true);
    plane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 0, 1).transformDirection(body.matrixWorld), new THREE.Vector3(0, 0, T).applyMatrix4(body.matrixWorld));
    if (!ray.ray.intersectPlane(plane, hitP)) return null;
    return hitP.clone().applyMatrix4(inv.copy(body.matrixWorld).invert());
  }
  /** what a box-local point is over: a row (its bar), the plate, the box, or nothing */
  function whatAt(/** @type {THREE.Vector3|null} */ p) {
    if (!p || Math.abs(p.x) > W / 2 + 0.3 || Math.abs(p.y) > H / 2 + 0.3) return null;
    if (hostPlate && Math.abs(p.x) <= B.plate.w / 2 + 0.2 && Math.abs(p.y - B.plate.y) <= B.plate.h / 2 + 0.2) return { kind: 'plate', i: -1 };
    for (let i = 0; i < N; i++) if (Math.abs(p.y - rowsY[i]) <= B.pitch / 2) {
      const onBar = p.x >= bars[i].x - 0.3 && p.x <= bars[i].x + barL + 0.3;
      return { kind: onBar ? 'bar' : 'row', i };
    }
    return { kind: 'box', i: -1 };
  }
  /** a DOM control under the pointer keeps its click (menus, papers, the card) @param {Event} e */
  const domControl = e => {
    const t = /** @type {any} */ (e.target);
    if (!t || t === host.dom || !t.closest) return false;
    return !!t.closest('button, input, select, textarea, a, label, [role="dialog"], [role="alertdialog"], .sp-pop-layer, .sp-card, .sp-paper');
  };
  /** @type {{i: number, kind: string, x0: number, y0: number, t0: number, dragged: boolean} | null} */
  let press = null;
  let hoverI = -1, overBox = false;
  const sweep = { x: 0, y: 0, t: 0, knockAt: -1e9 };
  /** @type {Set<() => void>} */ const plateFns = new Set();
  const setOver = (/** @type {boolean} */ on) => {
    if (on === overBox || typeof document === 'undefined') return;
    overBox = on;
    if (on) document.documentElement.dataset.overBox = '1'; else delete document.documentElement.dataset.overBox;
  };
  /** @param {PointerEvent} e */
  const down = e => {
    if (e.button !== 0 || !group.visible || domControl(e)) return;
    const w = whatAt(localAt(e));
    if (!w) return;
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.();
    press = { i: w.i, kind: w.kind, x0: e.clientX, y0: e.clientY, t0: performance.now(), dragged: false };
    if (w.kind === 'bar') { const p = localAt(e); if (p && mech.press(w.i, p.x)) press.dragged = false; }
    if (w.kind === 'box') knock(0.25);
    host.wake('slider');
  };
  /** @param {PointerEvent} e */
  const move = e => {
    if (press) {
      if (press.kind === 'bar') { const p = localAt(e); if (p) mech.move(press.i, p.x); }
      if (Math.hypot(e.clientX - press.x0, e.clientY - press.y0) > 5) press.dragged = true;
      e.stopPropagation();
      host.wake('slider');
      return;
    }
    if (!group.visible) { setOver(false); return; }
    const w = domControl(e) ? null : whatAt(localAt(e));
    setOver(!!w);
    // a fast sweep through the box knocks it (whatever you swing at it: the hand, the spark, the pointer)
    const tNow = performance.now(), dtS = (tNow - sweep.t) / 1000;
    if (w && dtS > 0 && dtS < 0.1) {
      const v = Math.hypot(e.clientX - sweep.x, e.clientY - sweep.y) / dtS;
      if (v > B.sweepPx && tNow - sweep.knockAt > 250) { sweep.knockAt = tNow; const p = localAt(e); knock(Math.min(1, v / (B.sweepPx * 3)), p?.x ?? 0, p?.y ?? 0); }
    }
    sweep.x = e.clientX; sweep.y = e.clientY; sweep.t = tNow;
    const hi = w && (w.kind === 'bar' || w.kind === 'row') ? w.i : -1;
    if (hi !== hoverI) { if (hoverI >= 0) mech.hover(hoverI, false); if (hi >= 0) mech.hover(hi, true); hoverI = hi; host.wake('slider'); }
  };
  /** @param {PointerEvent} e */
  const up = e => {
    if (!press) return;
    const p = press; press = null;
    e.stopPropagation();
    if (p.kind === 'bar') {
      const r = mech.release(p.i);
      // a click (no drag) slides it by itself
      if (r === 'click') mech.activate(p.i);
    } else if (p.kind === 'row' && !p.dragged) mech.activate(p.i);
    else if (p.kind === 'plate' && !p.dragged) { knock(0.15, 0, B.plate.y); for (const f of plateFns) { try { f(); } catch (err) { console.error(err); } } }
    host.wake('slider');
  };
  const cancel = () => { if (press?.kind === 'bar') mech.cancel(press.i); press = null; };
  /** a click on the box never reaches the table under it */
  const swallow = (/** @type {MouseEvent} */ e) => { if (!group.visible || domControl(e)) return; if (whatAt(localAt(e))) e.stopPropagation(); };
  if (typeof addEventListener === 'function' && host.dom) {
    addEventListener('pointerdown', down, true);
    addEventListener('pointermove', move, true);
    addEventListener('pointerup', up, true);
    addEventListener('pointercancel', cancel, true);
    addEventListener('click', swallow, true);
    addEventListener('dblclick', swallow, true);
  }
  // the real cursor shows as a pointer over the box (the gauntlet's own cursor rules hide it elsewhere)
  if (host.live && typeof document !== 'undefined' && !document.getElementById('g8-box-cursor')) {
    const st = document.createElement('style'); st.id = 'g8-box-cursor';
    st.textContent = 'html[data-over-box] body canvas, html[data-over-box] body { cursor: pointer !important; }';
    document.head.append(st);
  }

  // ── HTML proxies (global-rules.md Accessibility) ─────────────────────────────────────────
  /** @type {HTMLButtonElement[]} */
  const proxies = [];
  let proxyBox = /** @type {HTMLDivElement | null} */ (null);
  /** @type {HTMLButtonElement | null} */ let plateProxy = null;
  if (host.live && typeof document !== 'undefined') {
    proxyBox = document.createElement('div');
    proxyBox.className = 'sp-slider-proxies';
    proxyBox.setAttribute('role', 'group');
    proxyBox.setAttribute('aria-label', 'Settings box');
    Object.assign(proxyBox.style, { position: 'fixed', left: '0', top: '0', width: '1px', height: '1px', overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' });
    BOX_BARS.forEach((bar, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'switch');
      b.dataset.bar = bar;
      b.textContent = labelOf(bar);
      b.addEventListener('click', () => { mech.activate(i); host.wake('slider'); });
      proxies.push(b);
      proxyBox?.append(b);
    });
    plateProxy = document.createElement('button');
    plateProxy.type = 'button'; plateProxy.dataset.bar = 'gameSettings'; plateProxy.textContent = 'Game settings'; plateProxy.hidden = true;
    plateProxy.addEventListener('click', () => { for (const f of plateFns) f(); });
    proxyBox.append(plateProxy);
    document.body.append(proxyBox);
  }
  function proxySync() {
    proxies.forEach((p, i) => {
      const bar = BOX_BARS[i];
      p.setAttribute('aria-checked', String(mech.isOn(bar)));
      p.textContent = labelOf(bar);
      if (bar === 'cashOut') p.setAttribute('aria-label', `${labelOf(bar)}${votes.needed ? `, ${votes.yes} of ${votes.needed} votes` : ''}`);
    });
    if (plateProxy) plateProxy.hidden = !hostPlate;
  }
  proxySync();

  /** @type {{x: number, y: number, rot: number, scale?: number} | null} where lane G put it (client/lanes/r2g.js) */
  let pinned = null;
  const put = (/** @type {{x: number, y: number, rot: number, scale?: number}} */ r) => { group.visible = true; group.position.set(r.x, r.y, 0); group.rotation.set(0, 0, r.rot); group.scale.setScalar(r.scale ?? 1); group.updateMatrixWorld(true); host.wake('slider'); };

  // ── placement: on your right, off the mat, on screen (WP-08 item 113: "never covers the mat, bank or buttons") ──
  const PL = B.place, _pv = new THREE.Vector3();
  /** @type {any} */ let lastL = null, lastYou = 0, placeInfo = /** @type {any} */ (null);
  /** world → px (null without a canvas) */
  const toPx = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) => {
    const el = host.dom; if (!el) return null;
    _pv.set(x, y, z).project(host.camera);
    return { x: (_pv.x + 1) / 2 * el.clientWidth, y: (1 - _pv.y) / 2 * el.clientHeight, ok: _pv.z < 1 };
  };
  const rectPts = (/** @type {{x: number, y: number}} */ c, /** @type {number} */ rot, /** @type {number} */ hw, /** @type {number} */ hh, steps = 4) => {
    const out = [], cr = Math.cos(rot), sr = Math.sin(rot);
    for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps; j++) {
      if (i > 0 && i < steps && j > 0 && j < steps) continue; // the edges only
      const lx = (i / steps * 2 - 1) * hw, ly = (j / steps * 2 - 1) * hh;
      out.push({ x: c.x + lx * cr - ly * sr, y: c.y + lx * sr + ly * cr });
    }
    return out;
  };
  /**
   * Find the box's spot: centres on your right (lateral > 0) along your axis, the whole plinth outside the star by
   * `clearCm` (no star point inside it either), every corner on screen (`screenPx` margin, above the card bar), nearest
   * the preferred spot. Falls back to the preferred spot if nothing fits.
   * @param {any} L the stage's layout (n, you, star) @param {number} you
   */
  function layout(L, you) {
    lastL = L; lastYou = you;
    // the mat's whole outline: the star with every seat's bank mat (round 3 item 93); the star alone as a fallback
    let outline = L?.star;
    try { outline = matOutline(L.n, you); } catch { /* the star */ }
    if (!outline || !host.camera) { if (L?.seats?.[you]?.slider) put({ x: L.seats[you].slider.x, y: L.seats[you].slider.y, rot: L.seats[you].slider.angle - Math.PI / 2 }); return null; }
    const a = seatAngle(L.n, you, you), rot = a + Math.PI / 2;   // the box's +Y points from you toward the chalice
    const el = host.dom, SW = el?.clientWidth || 1440, SH = el?.clientHeight || 900;
    /** @type {any} */ (host.camera).updateMatrixWorld?.();
    let best = /** @type {any} */ (null), bestScore = Infinity, tried = 0;
    // the mat's outline on screen, densified (every ≤ 2 cm), once
    /** @type {{x: number, y: number}[]} */ const outPx = [];
    for (let i = 0; i < outline.length; i++) {
      const p0 = outline[i], p1 = outline[(i + 1) % outline.length], m = Math.max(1, Math.ceil(Math.hypot(p1.x - p0.x, p1.y - p0.y) / 2));
      for (let j = 0; j < m; j++) { const q = toPx(p0.x + (p1.x - p0.x) * j / m, p0.y + (p1.y - p0.y) * j / m, 0); if (q) outPx.push(q); }
    }
    // the biggest scale that fits wins (legible at every window size), then the spot nearest the preferred one
    for (const sc of PL.scales) {
    if (best) break;
    const hw = (W / 2 + P.margin) * sc, hh = (H / 2 + P.margin) * sc;
    for (let d = PL.dRange[0]; d <= PL.dRange[1]; d += PL.stepCm) for (let lat = PL.latRange[0]; lat <= PL.latRange[1]; lat += PL.stepCm) {
      tried++;
      const c = toTable(a, d, lat);
      const pts = rectPts(c, rot, hw, hh);
      if (pts.some(p => signedDistance(outline, p.x, p.y) > -PL.clearCm)) continue;
      // no point of the star inside the plinth (+ clear)
      const cr = Math.cos(-rot), sr = Math.sin(-rot);
      if (outline.some((/** @type {{x: number, y: number}} */ q) => { const dx = q.x - c.x, dy = q.y - c.y, lx = dx * cr - dy * sr, ly = dx * sr + dy * cr; return Math.abs(lx) < hw + PL.clearCm && Math.abs(ly) < hh + PL.clearCm; })) continue;
      // on screen: the plinth's foot and the box's top
      let on = true;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of rectPts(c, rot, hw, hh, 1)) for (const z of [-(R2C.podium?.heightCm ?? 6), (P.top + T) * sc]) {
        const s = toPx(p.x, p.y, z);
        if (!s || !s.ok || s.x < PL.screenPx || s.x > SW - PL.screenPx || s.y < PL.screenPx || s.y > SH - PL.bottomPx) { on = false; break; }
        x0 = Math.min(x0, s.x); y0 = Math.min(y0, s.y); x1 = Math.max(x1, s.x); y1 = Math.max(y1, s.y);
      }
      if (!on) continue;
      // on screen too, the raised box never covers the mat behind it (its outline, banks included)
      if (outPx.some(s => s.x > x0 - PL.matPx && s.x < x1 + PL.matPx && s.y > y0 - PL.matPx && s.y < y1 + PL.matPx)) continue;
      const score = Math.hypot(d - PL.pref.d, lat - PL.pref.lat);
      if (score < bestScore) { bestScore = score; best = { x: c.x, y: c.y, rot, d, lat, scale: sc }; }
    }
    }
    const fallback = !best;
    if (!best) { const c = toTable(a, PL.pref.d, PL.pref.lat), sc = PL.scales[PL.scales.length - 1]; best = { x: c.x, y: c.y, rot, d: PL.pref.d, lat: PL.pref.lat, scale: sc }; }
    pinned = { x: best.x, y: best.y, rot: best.rot, scale: best.scale };
    put(pinned);
    placeInfo = { ...best, fallback, tried, screen: [SW, SH] };
    return placeInfo;
  }
  let resizeT = 0;
  const onResize = () => { clearTimeout(resizeT); resizeT = /** @type {any} */ (setTimeout(() => { if (lastL) layout(lastL, lastYou); }, 120)); };
  if (typeof addEventListener === 'function' && host.live) addEventListener('resize', onResize);

  return {
    group, mech, bars, bodies, knobs,
    /** WP-08: lane C's table build calls this: the box finds its own spot (see `layout` above) */
    layout,
    /** place again with the last layout (the camera moved, the window changed) */
    relayout: () => (lastL ? layout(lastL, lastYou) : null),
    placed: () => placeInfo,
    /** The old anchor call. WP-08: once lane G pinned a spot, null keeps it there (round 3's table/index.js hid it).
     * @param {{x: number, y: number, angle: number} | null} rect */
    place(rect) {
      if (!rect) { if (pinned) put(pinned); else group.visible = false; return; }
      put({ x: rect.x, y: rect.y, rot: rect.angle - Math.PI / 2 });
    },
    /** WP-08: put the box here (view cm; rot = the box's Z rotation) or hide it (null) @param {{x: number, y: number, rot: number} | null} r */
    pin(r) { pinned = r; if (r) put(r); else { group.visible = false; setOver(false); host.wake('slider'); } },
    get pinned() { return pinned; },
    /** @param {string} bar @param {boolean} on */
    set(bar, on) { if (!BOX_BARS.includes(bar)) return; const was = mech.isOn(bar); mech.sync(bar, !!on); proxySync(); if (was !== !!on) host.wake('slider'); },
    isOn: (/** @type {string} */ bar) => mech.isOn(bar),
    /** @param {number} yes @param {number} needed */
    votes(yes, needed) {
      const nv = { yes: Math.max(0, yes | 0), needed: Math.max(0, needed | 0) };
      const changed = nv.yes !== votes.yes || nv.needed !== votes.needed;
      votes = nv;
      const f = votes.needed ? Math.min(1, votes.yes / votes.needed) : 0;
      const goal = Math.max(0.0001, f * (barL - 0.6));
      if (!group.visible || Math.abs(goal - fill.scale.x) < 1e-4) { fill.scale.x = goal; fill.visible = goal > 0.001; }
      else host.anim.run(300, kk => { fill.scale.x = Math.max(0.0001, fill.scale.x + (goal - fill.scale.x) * kk); fill.visible = fill.scale.x > 0.001; }, 'slider-fill');
      if (changed) { paintLabels(); host.wake('slider'); }
      proxySync();
    },
    /** Re-engrave one bar's label (null = its own name). @param {string} bar @param {string|null} text */
    label(bar, text) {
      if (text) override[bar] = String(text).slice(0, 16); else delete override[bar];
      paintLabels(); proxySync(); host.wake('slider');
    },
    /** WP-08: the host's "Game settings" plate shown or not @param {boolean} on */
    hostPlate(on) { if (hostPlate === !!on) return; hostPlate = !!on; plate.visible = plateWords.visible = hostPlate; paintLabels(); proxySync(); host.wake('slider'); },
    /** @param {() => void} fn */
    onPlate(fn) { plateFns.add(fn); return () => { plateFns.delete(fn); }; },
    /** @param {(bar: string, on: boolean) => void} fn */
    onToggle(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    /** A hand at view point (x, y) moving at `speed` cm/s: knocks the box if it is over it. Returns the strength (0: none). */
    hit(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ speed) {
      if (!group.visible || speed < B.hitSpeed) return 0;
      group.updateMatrixWorld(true);
      const l = new THREE.Vector3(x, y, 0).applyMatrix4(inv.copy(group.matrixWorld).invert());
      const m = P.margin + 1;
      if (Math.abs(l.x) > W / 2 + m || Math.abs(l.y) > H / 2 + m) return 0;
      const s = Math.min(1, (speed - B.hitSpeed) / (B.hitMax - B.hitSpeed) + 0.15);
      knock(s, l.x, l.y);
      return s;
    },
    knock,
    /** the box's corners (plinth included) in view cm, for placement and tests */
    footprint() {
      group.updateMatrixWorld(true);
      const hw = W / 2 + P.margin, hh = H / 2 + P.margin;
      return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([a, b]) => new THREE.Vector3(a, b, P.top + T).applyMatrix4(group.matrixWorld));
    },
    /** the size the placement needs (cm, plinth included) */
    size: { w: W + P.margin * 2, h: H + P.margin * 2, top: P.top + T },
    /** box-local → world, e.g. a row's centre (tests drive the pointer at it) @param {number} lx @param {number} ly */
    world(lx, ly) { body.updateMatrixWorld(true); return new THREE.Vector3(lx, ly, T).applyMatrix4(body.matrixWorld); },
    /** row i's click point (the label), and the knob of bar i (world) */
    rowWorld: (/** @type {number} */ i) => { body.updateMatrixWorld(true); return new THREE.Vector3(-W / 2 + B.labelW / 2, rowsY[i], T).applyMatrix4(body.matrixWorld); },
    plateWorld: () => { body.updateMatrixWorld(true); return new THREE.Vector3(0, B.plate.y, T).applyMatrix4(body.matrixWorld); },
    knobWorld: (/** @type {number} */ i) => { body.updateMatrixWorld(true); return new THREE.Vector3(bars[i].x + barL - K.length / 2, bars[i].y, bars[i].z + barT / 2 + K.rise * 0.6).applyMatrix4(body.matrixWorld); },
    /** is the pointer over the box now (the real cursor shows a pointer) */
    over: () => overBox,
    jolt: () => ({ ...jolt, knocks }),
    state: () => mech.state(),
    proxies,
    restore() { if (labelTex) labelTex.needsUpdate = true; if (marbleTex) marbleTex.needsUpdate = true; },
    dispose() {
      if (typeof removeEventListener === 'function') { removeEventListener('resize', onResize); removeEventListener('pointerdown', down, true); removeEventListener('pointermove', move, true); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', cancel, true); removeEventListener('click', swallow, true); removeEventListener('dblclick', swallow, true); }
      setOver(false);
      proxyBox?.remove();
      for (const g of [slabGeo, grooveGeo, barGeo, knobGeo, fillGeo, plinthGeo, plateGeo, pwGeo]) g.dispose();
      grooveMat.dispose(); top.dispose(); sides.dispose(); tabGeo.dispose(); labelMat.dispose(); plateWordsMat.dispose(); labelTex?.dispose(); marbleTex?.dispose(); marbleMat.dispose(); steel.dispose();
      host.root.remove(group);
    },
  };
}
