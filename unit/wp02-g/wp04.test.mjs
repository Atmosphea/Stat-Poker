// Lane G, WP-04 pass 2: the fade patch is idempotent (requests/wp04-c.md 4: "'uVcCtl' : redefinition").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { patchOwn, patchRemote } from '../../client/arm/fade.js';

/** run a material's onBeforeCompile on a stand-in standard shader and return the two sources */
function compile(m) {
  const shader = {
    uniforms: {},
    vertexShader: '#include <common>\nvoid main() {\n#include <begin_vertex>\n}',
    fragmentShader: '#include <common>\nvoid main() {\n#include <map_fragment>\n#include <dithering_fragment>\n}',
  };
  m.onBeforeCompile(shader);
  return shader;
}
/** how many times `name` is declared (uniform / varying / attribute), counting each #ifndef guard once */
function declared(src, name) {
  // drop the bodies of guards already defined above them, as the preprocessor would
  const seen = new Set(); let out = '', skip = 0;
  const lines = src.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], g = l.match(/^#ifndef (\w+)/);
    if (g) { if (skip || seen.has(g[1])) skip++; else seen.add(g[1]); continue; }
    if (/^#endif/.test(l)) { if (skip) skip--; continue; }
    if (!skip && !/^#define/.test(l)) out += l + '\n';
  }
  return (out.match(new RegExp(`(uniform|varying|attribute)\\s+\\w+\\s+${name}\\b`, 'g')) ?? []).length;
}

test('one fade patch per material: own, then remote arm, then remote hand on the same material', () => {
  const m = new THREE.MeshStandardMaterial(), cam = new THREE.PerspectiveCamera();
  patchOwn([m], cam);
  patchRemote([m], cam, 'arm');
  patchRemote([m], cam, 'hand');
  patchOwn([m], cam);
  const keys = m.userData.vcPatches.map(p => p.key).filter(k => /^vcFade/.test(k));
  assert.deepEqual(keys, ['vcFadeOwn']);
  const s = compile(m);
  assert.equal(declared(s.fragmentShader, 'uVcCtl'), 1);
});

test('guards: even two fade patches on one material declare each uniform once', () => {
  // force the worst case past the API's own check: the arm and hand heads on one material
  const m = new THREE.MeshStandardMaterial(), cam = new THREE.PerspectiveCamera();
  patchRemote([m], cam, 'arm');
  const arm = m.userData.vcPatches.find(p => p.key === 'vcFadeRemote');
  const m2 = new THREE.MeshStandardMaterial();
  patchRemote([m2], cam, 'hand');
  const hand = m2.userData.vcPatches.find(p => p.key === 'vcFadeRemoteH');
  m.userData.vcPatches.push(hand);
  const s = compile(m);
  for (const n of ['uVcCtl', 'uVcCtlN', 'uVcHalf', 'uVcChal', 'uVcProj', 'vVcSeatA', 'vVcSh']) assert.equal(declared(s.fragmentShader, n), 1, n);
  for (const n of ['vVcSeatA', 'vVcSh', 'uVcSeat1', 'uVcInstA', 'uVcSeatA']) assert.equal(declared(s.vertexShader, n), 1, n);
  assert.ok(arm);
});
