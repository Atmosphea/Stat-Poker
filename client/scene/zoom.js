// @ts-check
/**
 * Scroll-wheel zoom and hyper zoom (WP-02 items 53–59; lane P).
 *
 *   53–55  The wheel (or a trackpad's two-finger scroll or pinch) zooms toward the point under the
 *          pointer. The camera stays at your eye and tilts toward it, narrowing its field of view.
 *          The scale runs 0–100: 0 = your whole section, 100 = a single coin; the plain table view
 *          is about −22, and you can zoom out to −44 (the whole table and the room round it).
 *   56–59  At 100, more scrolling meets heavy inertia: the view strains (a rim fills round the
 *          pointer and the image presses in a little). Three seconds of unbroken scrolling (gaps
 *          under 260 ms; a trackpad's stream counts) breaks through: the camera leaves your eye and
 *          drops 45° toward the table, looking along it at the point; the real table edge and every
 *          player's floating spark show (`onHyper`); moving the pointer left / right orbits up to
 *          45° each way round the point. Scrolling out returns, normally.
 *
 * WP-09 item 131 (the owner): no "keep scrolling to break through" indicator and no 3 s strain any more. The zoom is one
 * smooth, continuous scale. Past 100 the same scrolling carries on into the look-along view (`hyperK`, 0…1 over
 * `hyper.spanUnits`) from wherever you zoomed to, and scrolling out comes back the same way. The stutter came from the
 * strain rim (a CSS conic gradient and mask restyled on every frame) and from vectors allocated each frame: both gone.
 *
 * Bus: emits `camera:zoom {z, hyper, target: {x, y}}` (throttled to 10 a second, and on every hyper
 * change). Pure helpers (`fovAt`, `zoomAt`, `hyperK`) are unit tested.
 */
import * as THREE from 'three';
import C from '../config/r2p.js';
import { CAMERA } from '../../shared/config.js';

const Z = C.zoom, H = C.hyper;
const D2R = Math.PI / 180;
/** field of view at zoom 0 (your section) and 100 (a coin), degrees */
export const FOV0 = 18, FOV100 = 1.6;
/** Field of view for a zoom level (log scale: every 10 units the view narrows by the same factor). @param {number} z */
export const fovAt = z => FOV0 * Math.pow(FOV100 / FOV0, z / 100);
/** Zoom level for a field of view. @param {number} fov */
export const zoomAt = fov => 100 * Math.log(fov / FOV0) / Math.log(FOV100 / FOV0);
/** the plain view (the framing's 30°) on this scale, and the far end (50°) */
export const Z_PLAIN = zoomAt(CAMERA.fovDeg), Z_MIN = zoomAt(50);

/** WP-09 item 131: how far into the look-along view a zoom target past 100 is (0 … 1). Pure. @param {number} zt */
export const hyperK = zt => Math.max(0, Math.min(1, (zt - Z.max) / (H.spanUnits ?? 40)));

/**
 * @param {{rig: any, camera: THREE.PerspectiveCamera, desk: HTMLElement, wake: (r: string) => void, emit: (t: string, d: any) => void,
 *   layout: () => any, now: () => number, onHyper?: (on: boolean, at: THREE.Vector3) => void}} o
 */
export function createZoom(o) {
  const { rig, camera } = o;
  let z = Z_PLAIN, zt = Z_PLAIN;
  /** the aim on the table (cm); null = the framing's own */
  const aim = new THREE.Vector3(), plainAim = new THREE.Vector3();
  let aimSet = false;
  /** the point under the pointer when the wheel last turned (stays under it while the zoom eases) */
  const anchor = new THREE.Vector3();
  let anchorSet = false;
  let hyper = 0, hyperT = 0, hyperOn = false;
  const hyperAt = new THREE.Vector3();
  let orbit = 0, orbitT = 0, hyperDist = H.dist;
  let mouseX = 0.5, mouseY = 0.5;
  let lastEmit = 0, emitted = '';
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), hit = new THREE.Vector3();

  /** The table point under a client point (z 0 plane). @param {number} cx @param {number} cy */
  function under(cx, cy) {
    ndc.set(cx / innerWidth * 2 - 1, -(cy / innerHeight) * 2 + 1);
    camera.updateMatrixWorld();
    ray.setFromCamera(ndc, camera);
    return ray.ray.intersectPlane(plane, hit) ? hit.clone() : null;
  }
  /** The plain framing's aim on the table. */
  function plain() {
    const e = rig.eye();
    // the framing's target is on the table already (z 0)
    plainAim.copy(e.target);
    return plainAim;
  }

  /** @param {WheelEvent} e */
  function wheel(e) {
    const t = o.now();
    // a line-mode wheel (Firefox) reports lines; a pinch arrives as ctrl + wheel with small deltas
    const px = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? innerHeight : 1) * (e.ctrlKey ? 4 : 1);
    if (!px) return;
    mouseX = e.clientX / innerWidth; mouseY = e.clientY / innerHeight;
    // one continuous scale: past 100 the same scrolling goes on into the look-along view (and back out)
    const top = Z.max + (H.spanUnits ?? 40);
    if (hyperOn && zt >= top - 0.01 && px < 0) { hyperDist = Math.max(H.dist * 0.55, hyperDist + px * 0.02); return; }
    if (px > 0 && hyperDist < H.dist) { hyperDist = Math.min(H.dist, hyperDist + px * 0.02); if (hyperDist < H.dist) { o.wake('zoom'); return; } }
    zt = Math.max(Z_MIN, Math.min(top, zt - px / Z.pxPerUnit));
    if (zt > Z.max && !hyperOn) enterHyper();
    else if (zt <= Z.max && hyperOn) exitHyper();
    if (hyperOn) { o.wake('zoom'); return; }
    const p = under(e.clientX, e.clientY);
    if (p) { anchor.copy(p); anchorSet = true; }
    if (!aimSet) { aim.copy(plain()); aimSet = true; }
    o.wake('zoom');
  }

  function enterHyper() {
    hyperOn = true;
    hyperAt.copy(aimSet ? aim : plain());
    hyperDist = H.dist;
    o.onHyper?.(true, hyperAt);
    emitNow();
  }
  function exitHyper() {
    if (!hyperOn) return;
    hyperOn = false;
    o.onHyper?.(false, hyperAt);
    emitNow();
  }
  function emitNow() {
    lastEmit = o.now();
    const d = { z: +Math.max(0, z).toFixed(1), raw: +z.toFixed(1), hyper: hyperOn, target: { x: +aim.x.toFixed(1), y: +aim.y.toFixed(1) } };
    emitted = JSON.stringify(d);
    o.emit('camera:zoom', d);
  }

  /** @param {PointerEvent} e */
  const onMove = e => { mouseX = e.clientX / innerWidth; mouseY = e.clientY / innerHeight; if (hyperOn) o.wake('zoom:orbit'); };
  /** @param {WheelEvent} e */
  const onWheel = e => {
    const el = /** @type {HTMLElement|null} */ (e.target instanceof HTMLElement ? e.target : null);
    // UI that scrolls (your card, menus, papers, dialogs) keeps its wheel
    if (el && el.closest('.sp-card, .sp-paper, [role="dialog"], .vc-howto-layer, .vc-tour, select, textarea, input, .sp-scroll, .sp-settings, .sp-menu')) return;
    if (document.body.classList.contains('vc-modal-open')) return;
    e.preventDefault();
    wheel(e);
  };
  addEventListener('wheel', onWheel, { passive: false, capture: true });
  addEventListener('pointermove', onMove, { passive: true, capture: true });

  const v = { fov: CAMERA.fovDeg, target: new THREE.Vector3(), position: /** @type {THREE.Vector3|null} */ (null) };
  const camPos = new THREE.Vector3(), camTgt = new THREE.Vector3(), _from = new THREE.Vector3(), _hp = new THREE.Vector3(), _ht = new THREE.Vector3();
  let viewSet = false;

  /** Advance (the stage's camera phase). @param {number} dt ms @returns {boolean} moving */
  function update(dt) {
    const k = 1 - Math.exp(-Z.followPerS * dt / 1000);
    const zPrev = z;
    z += (zt - z) * k;
    if (Math.abs(zt - z) < 0.01) z = zt;
    // the point under the pointer stays under it while the field narrows (zoom toward the pointer)
    if (aimSet) {
      const ratio = Math.tan(fovAt(Math.min(Z.max, z)) * D2R / 2) / Math.tan(fovAt(Math.min(Z.max, zPrev)) * D2R / 2);
      if (z > Z_PLAIN && anchorSet) aim.sub(anchor).multiplyScalar(ratio).add(anchor);
      // back at (or past) the plain view the aim returns to the framing's own
      const back = Math.max(0, Math.min(1, (Z_PLAIN + 6 - z) / 6));
      if (back > 0) aim.lerp(plain(), back * k * 1.5 + (z <= Z_PLAIN ? k : 0));
      if (z <= Z_PLAIN + 0.01 && zt <= Z_PLAIN && aim.distanceTo(plain()) < 0.05) { aimSet = false; anchorSet = false; }
    }
    // hyper: ease in / out, orbit with the pointer's left / right
    // WP-09 131: the look-along amount follows the zoom itself (one continuous transition, same easing)
    hyperT = hyperK(zt);
    hyper = hyperK(z);
    if (Math.abs(hyperT - hyper) < 1e-3) hyper = hyperT;
    orbitT = hyperOn ? (mouseX - 0.5) * 2 * H.orbitDeg * D2R : 0;
    orbit += (orbitT - orbit) * (1 - Math.exp(-dt / 220));

    const zooming = aimSet || z !== Z_PLAIN || hyper > 0;
    if (!zooming) {
      if (viewSet) { rig.setView(null); viewSet = false; }
      return false;
    }
    const e = rig.eye();
    const tgt = aimSet ? aim : plain();
    let fov = Math.min(55, fovAt(Math.min(Z.max, z)));
    camTgt.copy(tgt);
    camPos.copy(e.position);
    if (hyper > 0) {
      // 45° lower than your eye's pitch, looking along the table at the point, orbiting round it
      const from = _from.subVectors(e.position, hyperAt);
      const az = Math.atan2(from.y, from.x) + orbit;
      const pitch = Math.max(4, CAMERA.pitchDeg - H.pitchDropDeg) * D2R;
      const hp = _hp.set(hyperAt.x + Math.cos(az) * Math.cos(pitch) * hyperDist, hyperAt.y + Math.sin(az) * Math.cos(pitch) * hyperDist, Math.max(H.minHeight, Math.sin(pitch) * hyperDist));
      const s = hyper * hyper * (3 - 2 * hyper);
      camPos.lerp(hp, s);
      camTgt.lerp(_ht.copy(hyperAt).setZ(2.2), s);
      fov = fov + (Math.max(CAMERA.fovDeg, H.fovDeg ?? 0) - fov) * s;
    }
    v.fov = fov; v.target = camTgt; v.position = hyper > 0 ? camPos : null;
    rig.setView(v); viewSet = true;
    if (o.now() - lastEmit > 100) { const d = JSON.stringify({ z: +Math.max(0, z).toFixed(1), raw: +z.toFixed(1), hyper: hyperOn, target: { x: +aim.x.toFixed(1), y: +aim.y.toFixed(1) } }); if (d !== emitted) emitNow(); }
    return z !== zt || Math.abs(hyperT - hyper) > 0 || Math.abs(orbitT - orbit) > 1e-4 || hyperOn;
  }

  return {
    update,
    /** Tests and debug: jump or ease to a zoom level toward a table point. @param {number} level @param {{x: number, y: number}} [at] @param {boolean} [instant] */
    to(level, at, instant = false) {
      zt = Math.max(Z_MIN, Math.min(Z.max + (H.spanUnits ?? 40), level));
      if (zt > Z.max && !hyperOn) enterHyper(); else if (zt <= Z.max && hyperOn) exitHyper();
      if (at) { anchor.set(at.x, at.y, 0); anchorSet = true; if (!aimSet) { aim.copy(plain()); aimSet = true; } }
      if (instant) { if (at) aim.set(at.x, at.y, 0); z = zt; }
      o.wake('zoom');
    },
    /** Tests: feed a wheel event. @param {{deltaY: number, clientX?: number, clientY?: number, ctrlKey?: boolean}} e */
    wheel: e => wheel(/** @type {any} */ ({ deltaMode: 0, clientX: innerWidth / 2, clientY: innerHeight / 2, ctrlKey: false, ...e })),
    enterHyper() { zt = Math.max(zt, Z.max + (H.spanUnits ?? 40)); enterHyper(); o.wake('zoom'); },
    exitHyper() { zt = Math.min(zt, Z.max); exitHyper(); o.wake('zoom'); },
    /** Tests: the orbit's pointer (0 left … 1 right). @param {number} x */
    pointerX(x) { mouseX = x; },
    state: () => ({ z: +z.toFixed(2), zt: +zt.toFixed(2), plain: +Z_PLAIN.toFixed(2), min: +Z_MIN.toFixed(2), fov: +camera.fov.toFixed(3), aim: aimSet ? aim.toArray().map(x => +x.toFixed(2)) : null, strain: 0, hyper: hyperOn, hyperK: +hyper.toFixed(3), orbitDeg: +(orbit / D2R).toFixed(2) }),
    get hyper() { return hyperOn; },
    rim: null,
    dispose() { removeEventListener('wheel', onWheel, { capture: true }); removeEventListener('pointermove', onMove, { capture: true }); rig.setView(null); },
  };
}
