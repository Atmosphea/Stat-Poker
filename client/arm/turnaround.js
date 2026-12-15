// @ts-check
/**
 * The arm's turnaround (WP-02 wave 2b, Lane G task 1): while the inkwell is open the display
 * camera is close on your hand and your arm is off screen, so a small panel at the top left (clear
 * of the hand, which fills the bottom of the screen)
 * shows your whole arm (pauldron, upper arm, elbow, forearm) slowly turning, in your colours. Its
 * plates are hovered and dragged like the hand's: `pieceAt(x, y)` and `pieceScreen(piece)` work in
 * page px.
 *
 * Drawn with the table's own renderer after the scene (the frame's `veil` phase), scissored to the
 * panel: no second WebGL context; two draw calls, and only while it is shown.
 */
import * as THREE from 'three';
import { createArm } from './index.js';

/**
 * @param {{ctx: any, steel: THREE.Material, leather: THREE.Material, pieceIndex: (p: string) => number, pieceOf: (id: number) => string | null}} o
 */
export function createTurnaround(o) {
  const { ctx } = o;
  const scene = new THREE.Scene();
  scene.environment = ctx.scene.environment ?? null;
  scene.add(new THREE.HemisphereLight(0xfff1dc, 0x3a2414, 1.6));
  const key = new THREE.DirectionalLight(0xffe2b8, 3.2);
  key.position.set(-40, -80, 120);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xb8c8ff, 1.4);
  rim.position.set(80, 60, 40);
  scene.add(rim);
  const pivot = new THREE.Group();
  scene.add(pivot);
  const arm = createArm({ scene: pivot, steel: o.steel, leather: o.leather, pieceIndex: o.pieceIndex, lod: 0 });
  arm.steel.castShadow = arm.steel.receiveShadow = false;
  // a fixed, relaxed pose: the forearm reaching right and a little up, the elbow bent
  const V = new THREE.Vector3(-8, -50, 12), Vup = new THREE.Vector3(0, 0, 1), U = 0.16;
  arm.state.reset?.();
  arm.step(16, U, V, Vup);
  for (let i = 0; i < 30; i++) arm.step(50, U, V, Vup);
  // framed on the shoulder, the elbow and the wrist (a skinned mesh's own bounds are its bind pose)
  const S = arm.read().shoulder, E = arm.elbow;
  const pts = [new THREE.Vector3(S.x, S.y, S.z), new THREE.Vector3(E.x, E.y, E.z), V.clone()];
  const centre = pts.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / 3);
  const reach = Math.max(pts[0].distanceTo(pts[2]), pts[0].distanceTo(pts[1]) * 2) + 22; // + the pauldron
  arm.root.position.copy(centre).multiplyScalar(-1);
  const camera = new THREE.PerspectiveCamera(26, 1, 1, 1000);
  camera.up.set(0, 0, 1);
  // from the side of the arm's line, a little above
  const along = pts[2].clone().sub(pts[0]).setZ(0).normalize(), side = new THREE.Vector3(along.y, -along.x, 0);
  const dist = reach / (2 * Math.tan((26 / 2) * Math.PI / 180)) * 0.64;
  camera.position.copy(side).multiplyScalar(dist).setZ(dist * 0.42);
  camera.lookAt(0, 0, 0);

  /** the panel, page px */
  const rect = { x: 16, y: 0, w: 300, h: 220 };
  const frame = document.createElement('div');
  frame.className = 'g-arm-turnaround';
  frame.setAttribute('aria-hidden', 'true');
  Object.assign(frame.style, {
    position: 'fixed', left: `${rect.x}px`, width: `${rect.w}px`, height: `${rect.h}px`, zIndex: '44', pointerEvents: 'none',
    border: '1px solid rgba(243,230,200,.55)', borderRadius: '12px', boxShadow: '0 0 0 1px rgba(0,0,0,.5), 0 6px 18px rgba(0,0,0,.45)',
    background: 'radial-gradient(ellipse at 50% 60%, rgba(40,26,16,.0), rgba(14,9,6,.25))', display: 'none',
  });
  const label = document.createElement('div');
  Object.assign(label.style, { position: 'absolute', left: '10px', top: '6px', font: '13px/1.2 "IM Fell English", Georgia, serif', color: '#f3e6c8', textShadow: '0 1px 2px #000' });
  label.textContent = 'Your arm: drag a plate';
  frame.append(label);
  document.body.append(frame);

  let shown = false, turn = 0, spinning = true;
  const layout = () => { rect.y = 56; frame.style.top = `${rect.y}px`; camera.aspect = rect.w / rect.h; camera.updateProjectionMatrix(); };
  layout();
  addEventListener('resize', layout);

  const size2 = new THREE.Vector2(), vp = new THREE.Vector4(), sc = new THREE.Vector4();
  ctx.onPhase('veil', () => {
    if (!shown) return;
    const r = ctx.renderer;
    // the panel in the canvas's own px (the canvas may be smaller than the page)
    const cr = r.domElement.getBoundingClientRect();
    r.getSize(size2);
    const kx = size2.x / Math.max(1, cr.width), ky = size2.y / Math.max(1, cr.height);
    const x = (rect.x - cr.left) * kx, w = rect.w * kx, h = rect.h * ky, y = size2.y - (rect.y - cr.top) * ky - h;
    r.getViewport(vp); r.getScissor(sc);
    const st = r.getScissorTest(), ac = r.autoClear, target = r.getRenderTarget();
    r.setRenderTarget(null);
    r.autoClear = false;
    r.setViewport(x, y, w, h); r.setScissor(x, y, w, h); r.setScissorTest(true);
    r.setClearColor(0x120c08, 0.82); r.clear(true, true, false);
    pivot.rotation.z = turn;
    pivot.updateMatrixWorld(true);
    r.render(scene, camera);
    r.setScissorTest(st); r.setViewport(vp); r.setScissor(sc); r.autoClear = ac; r.setRenderTarget(target);
  });
  ctx.onPhase('physics', (/** @type {number} */ dt) => { if (shown && spinning) turn += dt * 0.00035; });
  ctx.keepAwake?.(() => shown, 'turnaround');

  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), v = new THREE.Vector3();
  const inside = (/** @type {number} */ x, /** @type {number} */ y) => shown && x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
  return {
    get shown() { return shown; },
    rect,
    /** @param {boolean} on */
    show(on) { shown = !!on; frame.style.display = shown ? 'block' : 'none'; if (shown) ctx.wake?.('turnaround'); },
    /** hold the turn while a plate is dragged or pointed at (it would slide out from under the pointer) @param {boolean} on */
    spin(on) { spinning = !!on; },
    /** tests: hold or set the turn (radians) @param {number} a */
    setTurn(a) { turn = a; },
    inside,
    /** the arm piece under a page point, or null @param {number} x @param {number} y */
    pieceAt(x, y) {
      if (!inside(x, y)) return null;
      ndc.set(((x - rect.x) / rect.w) * 2 - 1, -((y - rect.y) / rect.h) * 2 + 1);
      pivot.rotation.z = turn; pivot.updateMatrixWorld(true);
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObject(arm.steel, false)[0];
      if (!hit || !hit.face) return null;
      const a = /** @type {THREE.BufferAttribute} */ (arm.steel.geometry.attributes.vcPiece);
      return a ? o.pieceOf(a.getX(hit.face.a)) : null;
    },
    /** a page point on this piece (tests), or null @param {string} piece */
    pieceScreen(piece) {
      if (!shown) return null;
      pivot.rotation.z = turn; pivot.updateMatrixWorld(true);
      const id = o.pieceIndex(piece), a = /** @type {THREE.BufferAttribute} */ (arm.steel.geometry.attributes.vcPiece), n = a.count;
      for (let i = 0; i < n; i += 7) {
        if (a.getX(i) !== id) continue;
        arm.steel.getVertexPosition(i, v); v.applyMatrix4(arm.steel.matrixWorld).project(camera);
        const p = { x: rect.x + (v.x + 1) / 2 * rect.w, y: rect.y + (1 - v.y) / 2 * rect.h };
        if (p.x < rect.x + 4 || p.x > rect.x + rect.w - 4 || p.y < rect.y + 20 || p.y > rect.y + rect.h - 4) continue;
        if (this.pieceAt(p.x, p.y) === piece) return p;
      }
      return null;
    },
    dispose() { frame.remove(); removeEventListener('resize', layout); arm.dispose(); },
  };
}
