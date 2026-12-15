// Lane P (WP-02 items 60, 61, 81): the chalice GLB per seat count, arch ↔ seat by angle, the door
// glow in the arch's own shape, and the asset pipeline that split the GLBs' images out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readGlb, stripGlbImages, writeGlb } from '../../tools/process-assets.mjs';
import { matchArches, archMask, glbAngle } from '../../client/pot/chalice-glb.js';
import { seatAngle } from '../../shared/layout.js';

const glb = n => readGlb(fs.readFileSync(`assets/build/chalice/chalice_${n}p.glb`));
const archAngles = json => json.nodes.filter(n => /_Arch_\d+$/.test(n.name))
  .sort((a, b) => +a.name.split('_').pop() - +b.name.split('_').pop())
  .map(n => { const q = n.rotation ?? [0, 0, 0, 1]; const t = 2 * Math.atan2(q[1], q[3]); return glbAngle(Math.cos(t), -Math.sin(t)); });
const acc = (json, bin, i) => { const a = json.accessors[i], v = json.bufferViews[a.bufferView]; const k = { VEC3: 3, SCALAR: 1 }[a.type]; const C = a.componentType === 5123 ? Uint16Array : a.componentType === 5125 ? Uint32Array : Float32Array; const off = bin.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0); return new C(bin.buffer.slice(off, off + a.count * k * C.BYTES_PER_ELEMENT)); };

test('a built chalice exists for every seat count 2–8, with one base and n arches, images split out', () => {
  for (let n = 2; n <= 8; n++) {
    const { json } = glb(n);
    assert.equal(json.nodes.filter(x => x.name === `Chalice_Base_${n}P`).length, 1);
    assert.equal(json.nodes.filter(x => new RegExp(`^Chalice_${n}P_Arch_\\d+$`).test(x.name)).length, n);
    assert.ok(!json.images, 'images are shared WebP files, not inside the GLB');
    assert.ok(fs.statSync(`assets/build/chalice/chalice_${n}p.glb`).size < 1.2e6);
  }
  for (const f of ['basecolor.webp', 'normal.webp', 'orm.webp']) assert.ok(fs.statSync(`assets/build/chalice/${f}`).size > 10000);
});

test('every arch lands on a seat axis (≤ 2°) for n = 2–8 and any "you"; arch k serves seat (n − k) mod n', () => {
  for (let n = 2; n <= 8; n++) {
    const angles = archAngles(glb(n).json);
    for (let you = 0; you < n; you++) {
      const m = matchArches(angles, n, you);
      assert.ok(m.ok, `n=${n} you=${you} err ${m.maxErrDeg}`);
      assert.equal(new Set(m.map).size, n);
      for (let i = 0; i < n; i++) {
        const d = Math.atan2(Math.sin(angles[m.map[i]] + m.rot - seatAngle(n, i, you)), Math.cos(angles[m.map[i]] + m.rot - seatAngle(n, i, you)));
        assert.ok(Math.abs(d) < 2 * Math.PI / 180);
      }
    }
    assert.deepEqual(matchArches(angles, n, 0).map, Array.from({ length: n }, (_, i) => (n - i) % n));
  }
});

test('the door glow mask is the arch opening: a closed shape inside the frame, open at the bottom, arched at the top', () => {
  const { json, bin } = glb(4);
  const mesh = json.meshes[json.nodes.find(x => /_Arch_0$/.test(x.name)).mesh].primitives[0];
  const m = archMask(acc(json, bin, mesh.attributes.POSITION), acc(json, bin, mesh.indices), 64, 96);
  assert.ok(m.cells > 600, `cells ${m.cells}`);
  // inside the frame: narrower and lower than the arch's box
  assert.ok(m.open.z1 - m.open.z0 < (m.box.z1 - m.box.z0) * 0.9);
  assert.ok(m.open.y1 < m.box.y1);
  // arched: the opening's top rows are narrower than its middle
  const row = y => { let c = 0; for (let x = 0; x < 64; x++) c += m.mask[y * 64 + x] ? 1 : 0; return c; };
  let top = -1, bottom = 96; for (let y = 0; y < 96; y++) if (row(y)) { top = y; bottom = Math.min(bottom, y); }
  assert.ok(row(top - 1) < row(Math.round((top + bottom) / 2)), 'narrower near its top');
});

test('stripGlbImages keeps every accessor readable and records the image names on the material', () => {
  // a tiny GLB: one float accessor and one image
  const json = { asset: { version: '2.0' }, buffers: [{ byteLength: 0 }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 5 }, { buffer: 0, byteOffset: 8, byteLength: 12 }],
    accessors: [{ bufferView: 1, componentType: 5126, count: 1, type: 'VEC3' }], images: [{ name: 'BaseColor', mimeType: 'image/png', bufferView: 0 }],
    textures: [{ source: 0 }], materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }] };
  const bin = Buffer.alloc(20); bin.write('IMAGE', 0); bin.writeFloatLE(1.5, 8); bin.writeFloatLE(2.5, 12); bin.writeFloatLE(3.5, 16);
  json.buffers[0].byteLength = 20;
  const out = stripGlbImages(writeGlb(json, bin));
  assert.equal(out.images.length, 1); assert.equal(out.images[0].data.toString(), 'IMAGE');
  const r = readGlb(out.glb);
  assert.equal(r.json.accessors[0].bufferView, 0);
  assert.equal(r.bin.readFloatLE(r.json.bufferViews[0].byteOffset + 4), 2.5);
  assert.equal(r.json.materials[0].extras.maps.baseColor, 'BaseColor');
});
