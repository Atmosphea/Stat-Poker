// @ts-check
/**
 * WP-05 lane G, item 101 (the owner: "clicking the rainbow inkwell raises the feather, which becomes your
 * cursor instead of the spark"). The inkwell's own quill (no new draw: the same mesh) lifts out of
 * the ink, grows to a size you can aim with, and flies to the pointer; from then on its nib sits on
 * the table under the pointer, held like a pen (leaning back toward you, swaying with the motion).
 * The spark stays in the gauntlet the whole time. Closing the inkwell (a click away from your hand,
 * a click on the inkwell, Esc, or your turn) flies it home into the ink and the spark is your pointer
 * again.
 *
 *   const f = createFeather({ink, scene, camera})
 *   f.raise() / f.lower()          start the flights
 *   f.step(dt, clientX, clientY, inside)  every frame while it is out; returns whether it moved
 *   f.state                        'home' | 'rising' | 'cursor' | 'lowering'
 *   f.nib()                        where the nib is (view cm), null at home
 */
import * as THREE from 'three';

const D = Math.PI / 180;
export const FEATHER = Object.freeze({
  /** the feather as a cursor is this much bigger than in the inkwell (9 cm → 22 cm) */
  scale: 3.0,
  /** the nib rides this high over the mat (cm) */
  nibZ: 0.6,
  /** the lift out of the ink, then the flight to the pointer (ms) */
  riseMs: 460, lowerMs: 420,
  /** the arc's height over the straight line (cm) */
  arcCm: 9,
  /** the follow: time constant (ms); the sway with the pointer's speed (deg per cm/s, at most) */
  followMs: 45, swayDegPerCmS: 0.35, swayMaxDeg: 18,
  /** held like a pen: the shaft leans back toward you and a little to the right (view frame) */
  hold: { x: 0.36, y: -0.62, z: 0.7 },
  /** WP-06 item 4 (check 3 #101: "the feather draws behind other players' arms"): out of the ink it is YOUR cursor, so it
   * draws last and on top of everything (after the arms' renderOrder 25 and the chalice's surfaces) */
  topOrder: 1000,
});

/**
 * @param {{ink: {quill: THREE.Object3D, root: THREE.Object3D}, scene: THREE.Object3D, camera: THREE.Camera}} o
 */
export function createFeather(o) {
  const q = o.ink.quill;
  const home = { parent: /** @type {THREE.Object3D|null} */ (null), pos: new THREE.Vector3(), quat: new THREE.Quaternion(), scale: new THREE.Vector3(1, 1, 1) };
  let state = /** @type {'home'|'rising'|'cursor'|'lowering'} */ ('home');
  let t0 = 0, tNow = 0;
  const from = new THREE.Vector3(), fromQ = new THREE.Quaternion(), fromS = new THREE.Vector3();
  const nib = new THREE.Vector3(), aim = new THREE.Vector3(), vel = new THREE.Vector3(), prevAim = new THREE.Vector3();
  const qq = new THREE.Quaternion(), sway = new THREE.Quaternion(), tmpQ = new THREE.Quaternion();
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), tmp = new THREE.Vector3();
  let seen = false;
  const eu = new THREE.Euler(), zA = new THREE.Vector3(), xA = new THREE.Vector3(), yA = new THREE.Vector3(), vd = new THREE.Vector3(), M = new THREE.Matrix4();
  const HOLD = new THREE.Vector3(FEATHER.hold.x, FEATHER.hold.y, FEATHER.hold.z).normalize();
  /** the shaft along HOLD turned by `sw`, the vane's face toward the camera @param {THREE.Quaternion} sw @param {THREE.Vector3} at @param {THREE.Quaternion} out */
  function faceQ(sw, at, out) {
    zA.copy(HOLD).applyQuaternion(sw).normalize();
    vd.copy(/** @type {any} */ (o.camera).position).sub(at).normalize();
    xA.crossVectors(vd, zA);
    if (xA.lengthSq() < 1e-6) xA.set(1, 0, 0);
    xA.normalize();
    yA.crossVectors(zA, xA);
    return out.setFromRotationMatrix(M.makeBasis(xA, yA, zA));
  }
  /** the pointer on the plane z (view cm) @param {number} cx @param {number} cy @param {number} z @param {THREE.Vector3} out */
  function onPlane(cx, cy, z, out) {
    ndc.set((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, /** @type {any} */ (o.camera));
    const d = ray.ray.direction, p = ray.ray.origin, t = (z - p.z) / (d.z || -1e-6);
    return out.copy(p).addScaledVector(d, t);
  }
  const ease = (/** @type {number} */ x) => x * x * (3 - 2 * x);
  /** detach the quill from the inkwell, keeping where it is in the world */
  /** WP-06 item 4: while it is out, the quill draws on top (its own copy of the material: no depth test, last) @param {boolean} on */
  function onTop(on) {
    q.traverse((/** @type {any} */ m) => {
      if (!m.isMesh) return;
      if (on) {
        if (!m.userData.gHomeMat) {
          m.userData.gHomeMat = m.material; m.userData.gHomeOrder = m.renderOrder;
          const t = m.material.clone();
          t.name = `${m.material.name}:on-top`; t.transparent = true; t.depthTest = false; t.depthWrite = false;
          m.userData.gTopMat = t;
        }
        m.material = m.userData.gTopMat; m.renderOrder = FEATHER.topOrder;
      } else if (m.userData.gHomeMat) { m.material = m.userData.gHomeMat; m.renderOrder = m.userData.gHomeOrder ?? 0; }
    });
  }
  function free() {
    onTop(true);
    if (q.parent === o.scene) return;
    home.parent = q.parent; home.pos.copy(q.position); home.quat.copy(q.quaternion); home.scale.copy(q.scale);
    o.scene.attach(q);
  }
  return {
    get state() { return state; },
    /** WP-06 item 4: the quill draws on top now */
    get onTop() { let on = false; q.traverse((/** @type {any} */ m) => { if (m.isMesh && m.renderOrder === FEATHER.topOrder && m.material?.depthTest === false) on = true; }); return on; },
    /** where the nib is (view cm) while it is out */
    nib: () => (state === 'home' ? null : { x: +nib.x.toFixed(2), y: +nib.y.toFixed(2), z: +nib.z.toFixed(2) }),
    raise() {
      if (state === 'cursor' || state === 'rising') return false;
      free();
      from.copy(q.position); fromQ.copy(q.quaternion); fromS.copy(q.scale);
      state = 'rising'; t0 = tNow; seen = false;
      return true;
    },
    lower() {
      if (state === 'home' || state === 'lowering') return false;
      from.copy(q.position); fromQ.copy(q.quaternion); fromS.copy(q.scale);
      state = 'lowering'; t0 = tNow;
      return true;
    },
    /**
     * @param {number} dt @param {number} t now (ms) @param {number} cx @param {number} cy @param {boolean} inside the pointer is in the window
     */
    step(dt, t, cx, cy, inside) {
      tNow = t;
      if (state === 'home') return false;
      // the aim point: the pointer on the mat (the nib's height)
      if (inside || !seen) { onPlane(cx, cy, FEATHER.nibZ, aim); seen = true; }
      if (state === 'lowering') {
        const k = Math.min(1, (t - t0) / FEATHER.lowerMs), e = ease(k);
        // back to its place in the ink (the inkwell's world transform of its home pose)
        const P = /** @type {THREE.Object3D} */ (home.parent);
        P.updateWorldMatrix(true, false);
        tmp.copy(home.pos).applyMatrix4(P.matrixWorld);
        P.getWorldQuaternion(tmpQ).multiply(home.quat);
        q.position.copy(from).lerp(tmp, e); q.position.z += Math.sin(Math.PI * e) * FEATHER.arcCm * 0.6;
        q.quaternion.copy(fromQ).slerp(tmpQ, e);
        q.scale.copy(fromS).lerp(home.scale, e);
        if (k >= 1) {
          P.attach(q);
          q.position.copy(home.pos); q.quaternion.copy(home.quat); q.scale.copy(home.scale);
          state = 'home';
          onTop(false);
        }
        nib.copy(q.position);
        return true;
      }
      // the sway: lean with the motion (a pen dragged across paper trails a little)
      vel.subVectors(aim, prevAim).multiplyScalar(1000 / Math.max(1, dt));
      prevAim.copy(aim);
      const sx = Math.max(-FEATHER.swayMaxDeg, Math.min(FEATHER.swayMaxDeg, -vel.x * FEATHER.swayDegPerCmS));
      const sy = Math.max(-FEATHER.swayMaxDeg, Math.min(FEATHER.swayMaxDeg, vel.y * FEATHER.swayDegPerCmS));
      sway.setFromEuler(eu.set(sy * D, sx * D, 0));
      // held like a pen, its vane turned to face you (seen flat, not edge-on)
      faceQ(sway, nib.lengthSq() ? nib : aim, qq);
      if (state === 'rising') {
        const k = Math.min(1, (t - t0) / FEATHER.riseMs), e = ease(k);
        // up out of the ink first, then along an arc to the pointer
        tmp.copy(from).lerp(aim, e);
        tmp.z += Math.sin(Math.PI * Math.min(1, e * 1.2)) * FEATHER.arcCm + (1 - e) * 2.5 * Math.min(1, k * 4);
        q.position.copy(tmp);
        q.quaternion.copy(fromQ).slerp(qq, e);
        q.scale.copy(fromS).lerp(tmp.set(FEATHER.scale, FEATHER.scale, FEATHER.scale), e);
        if (k >= 1) state = 'cursor';
      } else {
        const k = 1 - Math.exp(-dt / FEATHER.followMs);
        q.position.lerp(aim, k);
        q.quaternion.slerp(qq, Math.min(1, k * 1.5));
        q.scale.setScalar(FEATHER.scale);
      }
      nib.copy(q.position);
      return true;
    },
  };
}
