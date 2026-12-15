// @ts-check
// Lane A5's entry, imported by client/main.js (global-rules.md "Working in parallel"). Owned by lane A5.
// `start(app)` runs once the table stage exists; `app` = {stage, store, bus, vc, query, config} (client/main.js).
//
// Hands the real stage to client/materials/ (deboss height maps on the renderer, the kit paper and
// desk, the kit wash mask, wood carving on the Wood background only: WP-02 items 73–75 replaced
// round 1's wood burning, lane P) and plays `deboss.press`.
import * as THREE from 'three';
import { attach, laneBytes } from '../materials/index.js';
import { createDebossMaps } from '../deboss/index.js';
import { createDeskPlank } from '../kit/materials/desk.js';
import { createWoodCarve } from '../materials/wood-carve.js';
import { surfaceHost } from '../materials/surfaces.js';
import R2P from '../config/r2p.js';
import { TABLE } from '../../shared/config.js';
import { washMasks } from '../kit/ink/masks.js';
import { rng } from '../kit/util/rng.js';
import { clock } from '../kit/util/clock.js';
import { emit, on } from '../kit/bus.js';
import { engine } from '../kit/audio/index.js';
import { signedDistance, rectCorners, inPolygon } from '../../shared/layout.js';

/** @param {any} app */
export function start(app) {
  const stage = app.stage;
  if (!stage?.ctx?.renderer) return; // review pages and no-WebGL: nothing to attach
  const ctx = stage.ctx;
  stage.memoryParts?.add(laneBytes); // gpuMemory().parts.lanes (requests/a5.md 5)
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const bgPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0.4); // the background's height (lane C's podium lowers it: read live below)
  const hit = new THREE.Vector3();

  /** Client point → the background (null on the mat, the slider box, or off the wood). @param {number} cx @param {number} cy @param {number} z */
  const toPlane = (cx, cy, z) => {
    if (z > 0.5) return null; // the kit's woodblock top: there is none here
    const r = ctx.renderer.domElement.getBoundingClientRect();
    ndc.set((cx - r.left) / r.width * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, ctx.camera);
    const bgMesh = ctx.scene.getObjectByName('background');
    bgPlane.constant = bgMesh ? -bgMesh.getWorldPosition(hit).z : 0.4;
    if (!ray.ray.intersectPlane(bgPlane, hit)) return null;
    const L = stage.layout();
    // on the mat, its border or lane C's podium (signedDistance is + inside: round 1 had this test the wrong way round, WP-02 lane P)
    if (signedDistance(L.star, hit.x, hit.y) > -(TABLE.borderCm + 3)) return null;
    for (const s of L.seats) if (inPolygon(rectCorners(s.slider), hit.x, hit.y)) return null;
    return { x: hit.x, y: hit.y };
  };

  surfaceHost.toPlane = toPlane;
  attach(stage, {
    createDebossMaps,
    createDeskPlank,
    /** @param {THREE.Material} m */
    createWoodBurn: m => {
      const carve = createWoodCarve({
        materials: [m], rect: R2P.surfaceRect,
        keepAwake: fn => { ctx.keepAwake(fn, 'a5:wood'); }, wake: ctx.wake, now: () => clock.now(),
        sound: name => { try { engine.play(name, {}); } catch { /* sound is optional */ } },
      });
      surfaceHost.wood = carve; surfaceHost.toPlane = toPlane;
      return carve;
    },
    washMask: () => new Promise(resolve => {
      try {
        const urls = washMasks(rng);
        new THREE.TextureLoader().load(urls.in, t => {
          // WP-03 (lane P, GPU budget): the washes are now a rim tint (only the front's edge reads), so the
          // mask goes up at half size: 2.8 MB → 0.7 MB
          const im = /** @type {any} */ (t.image);
          if (im?.width > 256 && typeof document !== 'undefined') {
            const c = document.createElement('canvas'); c.width = Math.round(im.width / 2); c.height = Math.round(im.height / 2);
            c.getContext('2d')?.drawImage(im, 0, 0, c.width, c.height);
            t.dispose(); t = new THREE.CanvasTexture(c);
          }
          t.colorSpace = THREE.NoColorSpace; t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; resolve(t);
        }, undefined, () => resolve(null));
      } catch { resolve(null); }
    }),
  });

  // deboss.press: a soft cloth thump as a panel presses in (global-rules.md "Sounds")
  // (static import: main.js already loads kit/audio, so a dynamic one split nothing; checker stage 3 item 25)
  {
    on('mat:deboss', (/** @type {any} */ d) => {
      if (d.kind === 'clear') return;
      const L = stage.layout(), s = L.seats[d.seat];
      const p = s ? stage.project?.(s.deboss.x, s.deboss.y, 0) : null;
      const pan = p && typeof p.x === 'number' ? Math.max(-0.6, Math.min(0.6, (p.x / innerWidth - 0.5) * 1.2)) : 0;
      try { engine.play('deboss.press', { pan }); } catch { /* sound is optional */ }
    });
  }
}
