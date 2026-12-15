// Lane G, WP-08 (round 4): item 113 (the wooden settings box) and item 111 (hands and arms drawn over everything).
// node --test unit/wp08-g/
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createSliderBox, BOX_BARS } from '../../client/table/slider-box.js';
import { pullForward, isOnTop, patchOwn, patchRemote } from '../../client/arm/fade.js';
import G2 from '../../client/config/r2g.js';
import { layoutFor, matOutline, signedDistance, anchors } from '../../shared/layout.js';

const mat = () => new THREE.MeshStandardMaterial();
const metals = { walnut: mat, brass: mat, gilt: mat };
/** an animator that runs its loops by hand */
function anim() {
  /** @type {((dt: number) => any)[]} */ const loops = [];
  return { loop: (/** @type {any} */ f) => { loops.push(f); }, run: (/** @type {number} */ _ms, /** @type {any} */ f) => f(1), running: () => false, tick: (/** @type {number} */ ms) => { for (let t = 0; t < ms; t += 16) for (const f of loops) f(16); } };
}
/** a camera over the table, looking down a little from your side (like the seat camera) */
function camera(w = 1280, h = 720) {
  const c = new THREE.PerspectiveCamera(38, w / h, 5, 2500);
  c.up.set(0, 0, 1); c.position.set(0, -190, 230); c.lookAt(0, -5, 0); c.updateMatrixWorld(); c.updateProjectionMatrix();
  return c;
}
function box(o = {}) {
  const a = anim(), root = new THREE.Group();
  const dom = /** @type {any} */ ({ clientWidth: o.w ?? 1280, clientHeight: o.h ?? 720, getBoundingClientRect: () => ({ left: 0, top: 0, width: o.w ?? 1280, height: o.h ?? 720 }) });
  const b = createSliderBox(/** @type {any} */ ({ root, metals, tex: null, camera: camera(o.w, o.h), dom, anim: a, wake: () => {}, live: false }));
  return { b, a, root };
}

test('item 113: five bars, in order, each a switch that toggles and tells its listeners', async () => {
  const { b, a } = box();
  const settle = async () => { for (let k = 0; k < 6; k++) { await new Promise(r => setTimeout(r, 120)); a.tick(120); } };
  assert.deepEqual([...BOX_BARS], ['sound', 'reflections', 'spotlight', 'sitOut', 'cashOut']);
  /** @type {[string, boolean][]} */ const seen = [];
  b.onToggle((bar, on) => seen.push([bar, on]));
  for (let i = 0; i < BOX_BARS.length; i++) { b.mech.activate(i); await settle(); }
  assert.deepEqual(seen.map(s => s[0]), [...BOX_BARS]);
  assert.ok(seen.every(s => s[1] === true));
  for (const bar of BOX_BARS) assert.equal(b.isOn(bar), true, bar);
  b.mech.activate(BOX_BARS.indexOf('cashOut')); await settle();
  assert.equal(b.isOn('cashOut'), false);
  assert.deepEqual(seen.at(-1), ['cashOut', false]);
  // the server's word moves a bar without telling the listeners again
  const n = seen.length;
  b.set('sitOut', false); await settle();
  assert.equal(b.isOn('sitOut'), false);
  assert.equal(seen.length, n);
});

test('item 113: the host plate exists only for the host and calls its handler', () => {
  const { b } = box();
  let opened = 0;
  b.onPlate(() => opened++);
  b.hostPlate(true);
  assert.equal(b.group.getObjectByName('slider:plate')?.visible, true);
  b.hostPlate(false);
  assert.equal(b.group.getObjectByName('slider:plate')?.visible, false);
  assert.equal(opened, 0);
});

for (const n of [2, 3, 4, 6, 8]) for (const [w, h] of [[1280, 720], [1440, 900]]) {
  test(`item 113: ${n} seats at ${w}×${h}: the box stands off the mat (banks included), on screen`, () => {
    const { b } = box({ w, h });
    const L = layoutFor(n, 0);
    const info = b.layout({ ...L, n, you: 0 }, 0);
    assert.ok(info, 'placed');
    const out = matOutline(n, 0);
    for (const v of b.footprint()) assert.ok(signedDistance(out, v.x, v.y) < 0, `corner (${v.x.toFixed(1)}, ${v.y.toFixed(1)}) is off the mat`);
    // your own controls are on the mat, so nowhere near it
    const A = anchors(n, 0, 0);
    const c = b.group.position;
    for (const k of ['check', 'fold']) assert.ok(Math.hypot(A[k].x - c.x, A[k].y - c.y) > A[k].r + 5, k);
    if (!info.fallback) assert.ok(info.scale >= 1, 'legible scale');
  });
}

test('item 113: a hand sweeping through the box knocks it; a slow one does not', () => {
  const { b, a } = box();
  b.layout({ ...layoutFor(4, 0), n: 4, you: 0 }, 0);
  const p = b.group.position;
  assert.equal(b.hit(p.x, p.y, 10), 0, 'slow');
  assert.equal(b.hit(p.x + 500, p.y, 900), 0, 'far away');
  assert.ok(b.hit(p.x, p.y, 300) > 0, 'fast through it');
  a.tick(50);
  const j = b.jolt();
  assert.ok(Math.abs(j.ax) + Math.abs(j.ay) + Math.abs(j.z) > 0, 'it moved');
  a.tick(3000);
  const k = b.jolt();
  assert.ok(Math.abs(k.ax) + Math.abs(k.ay) < 1e-3, 'and settled');
});

test('item 111: hands and arms are pulled in front of everything, once per material, after their fades', () => {
  const own = [new THREE.MeshPhysicalMaterial(), new THREE.MeshPhysicalMaterial()];
  const remote = [new THREE.MeshStandardMaterial()];
  patchOwn(own, camera());
  patchRemote(remote, camera(), 'hand');
  assert.equal(pullForward([...own, ...remote]), 3);
  assert.equal(pullForward([...own, ...remote]), 0, 'idempotent');
  for (const m of [...own, ...remote]) assert.ok(isOnTop(m));
  // a shader, points or sprite material is left alone
  assert.equal(pullForward([new THREE.ShaderMaterial(), new THREE.PointsMaterial(), new THREE.SpriteMaterial()]), 0);
  // the fragment writes depth (compile the patch the way three does)
  const sh = { vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <dithering_fragment>', uniforms: {} };
  /** @type {any} */ (own[0]).onBeforeCompile(sh, null);
  assert.match(sh.fragmentShader, /gl_FragDepth = mix\(gl_FragCoord\.z, clamp\(\(vViewPosition\.z/);
  // the on-top depth range ends well before the nearest table point (window depth ≈ 0.92 at 60 cm)
  assert.ok(G2.onTop.maxDepth <= 0.6);
});

test('item 111: no fade or cut-out over your controls any more; others only lightly translucent', () => {
  assert.equal(G2.fade.ownGhostOn, 0);
  const u = patchOwn([new THREE.MeshPhysicalMaterial()], camera());
  assert.equal(u.uVcGhostOn.value, 0);
  assert.ok(G2.fade.mine >= 0.7, 'a remote hand over your controls stays clearly visible');
  assert.ok(G2.fade.remote >= 0.7, 'a remote hand over other sections stays clearly visible');
});
