// @ts-check
/**
 * The inkwell (the owner, table.md "Inkwell"): a small glass inkwell with an iridescent rainbow quill,
 * on your installation's inkwell anchor (shared/layout.js, radius 2). Lane B4.
 *
 * Three draw calls and no textures (GPU budget): the glass (a lathe, clear physical glass without
 * transmission, so no extra pass), the ink, neck ring and collar (one lathe, vertex colours), and the
 * quill (shaft and vane in one mesh, vertex-coloured rainbow under three.js iridescence). The quill
 * leans out of the neck; `sway(k, t)` swings it about the neck (hover).
 *
 *   const ink = buildInkwell()   → { root, quill, hit, sway(k, tMs), dispose() }
 *   root at the anchor's centre, z = 0 on the mat; `hit` is an invisible cylinder for picking.
 */
import * as THREE from 'three';
import B4 from '../config/b4.js';

const D = Math.PI / 180;

/** @param {{r?: number, h?: number, quillLen?: number}} [o] */
export function buildInkwell(o = {}) {
  const I = B4.inkwell;
  const r = o.r ?? I.r, h = o.h ?? I.h, len = o.quillLen ?? I.quillLen;
  const root = new THREE.Group();
  root.name = 'b4:inkwell';

  // ── glass: a squat bottle, flat base, rounded shoulder, short neck ──
  const prof = [
    [0.01, 0], [r * 0.92, 0], [r, 0.12], [r, h * 0.55], [r * 0.9, h * 0.78], [r * 0.6, h * 0.9],
    [r * 0.42, h * 0.93], [r * 0.42, h], [r * 0.5, h + 0.02], [r * 0.5, h + 0.14], [r * 0.36, h + 0.14],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const glassGeo = new THREE.LatheGeometry(prof, 40);
  glassGeo.rotateX(Math.PI / 2); // lathe axis y → table z
  const glass = new THREE.Mesh(glassGeo, new THREE.MeshPhysicalMaterial({
    name: 'b4:glass', color: 0xdfe9f2, metalness: 0, roughness: 0.05, transparent: true, opacity: 0.32,
    ior: 1.5, clearcoat: 1, clearcoatRoughness: 0.03, specularIntensity: 1, depthWrite: false, side: THREE.DoubleSide,
  }));
  glass.name = 'b4:inkwell-glass';
  glass.renderOrder = 4;

  // ── ink (dark, glossy), a brass collar at the neck ──
  const inkProf = [[0.01, 0.1], [r * 0.9, 0.1], [r * 0.94, 0.2], [r * 0.94, h * 0.42], [0.01, h * 0.42]].map(([x, y]) => new THREE.Vector2(x, y));
  const collarProf = [[r * 0.44, h * 0.9], [r * 0.56, h * 0.9], [r * 0.58, h * 0.98], [r * 0.44, h * 0.98]].map(([x, y]) => new THREE.Vector2(x, y));
  const inkGeo = new THREE.LatheGeometry(inkProf, 32), collarGeo = new THREE.LatheGeometry(collarProf, 32);
  const paint = (/** @type {THREE.BufferGeometry} */ g, /** @type {number} */ hex) => {
    const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  };
  const bodyGeo = mergeTwo(paint(inkGeo, 0x0a0614), paint(collarGeo, 0xb08a3c));
  bodyGeo.rotateX(Math.PI / 2);
  const body = new THREE.Mesh(bodyGeo, new THREE.MeshPhysicalMaterial({ name: 'b4:ink', vertexColors: true, roughness: 0.25, metalness: 0.4, clearcoat: 0.8 }));
  body.name = 'b4:inkwell-ink';

  // ── quill: a shaft and a curved vane, rainbow along its length ──
  const quill = new THREE.Group();
  quill.name = 'b4:quill';
  quill.position.set(0, 0, h * 0.4); // pivot inside the neck, in the ink
  const qGeo = quillGeometry(len);
  const quillMesh = new THREE.Mesh(qGeo, new THREE.MeshPhysicalMaterial({
    name: 'b4:quill', vertexColors: true, roughness: 0.32, metalness: 0.1, side: THREE.DoubleSide,
    iridescence: 1, iridescenceIOR: 1.35, iridescenceThicknessRange: [180, 620], sheen: 0.6, sheenColor: new THREE.Color(0xffffff), sheenRoughness: 0.4,
  }));
  quillMesh.name = 'b4:quill-mesh';
  quill.add(quillMesh);
  const lean = new THREE.Group();
  lean.rotation.set(-18 * D, 10 * D, 0); // leaning out toward the far side
  lean.add(quill);
  root.add(glass, body, lean);

  // ── picking: a plain cylinder round the bottle and the quill's lower half ──
  const hitGeo = new THREE.CylinderGeometry(r * 1.25, r * 1.25, h + len * 0.6, 12);
  hitGeo.rotateX(Math.PI / 2); hitGeo.translate(0, 0, (h + len * 0.6) / 2);
  const hit = new THREE.Mesh(hitGeo, new THREE.MeshBasicMaterial({ visible: false }));
  hit.name = 'b4:inkwell-hit';
  root.add(hit);

  for (const m of [glass, body, quillMesh]) { m.castShadow = true; m.receiveShadow = true; }
  glass.castShadow = false;

  let swayK = 0;
  return {
    root, quill, hit,
    get swayK() { return swayK; },
    /** Swing the quill: k 0…1 (hover), t ms. Returns whether it moved. @param {number} k @param {number} t */
    sway(k, t) {
      swayK = k;
      const a = k * I.swayDeg * D;
      const w = 2 * Math.PI * I.swayHz * t / 1000;
      const x = a * Math.sin(w), y = a * 0.6 * Math.sin(w * 0.73 + 1.1);
      const moved = Math.abs(quill.rotation.x - x) + Math.abs(quill.rotation.y - y) > 1e-5;
      quill.rotation.set(x, y, 0);
      return moved;
    },
    dispose() {
      root.parent?.remove(root);
      for (const m of [glass, body, quillMesh, hit]) { m.geometry.dispose(); /** @type {THREE.Material} */ (m.material).dispose(); }
    },
  };
}

/** Two indexed geometries with the same attributes into one. @param {THREE.BufferGeometry} a @param {THREE.BufferGeometry} b */
function mergeTwo(a, b) {
  const out = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'uv', 'color']) {
    const A = a.attributes[k], B = b.attributes[k];
    const arr = new Float32Array(A.array.length + B.array.length);
    arr.set(A.array); arr.set(B.array, A.array.length);
    out.setAttribute(k, new THREE.BufferAttribute(arr, A.itemSize));
  }
  const ia = a.index ? Array.from(a.index.array) : [...Array(a.attributes.position.count).keys()];
  const ib = b.index ? Array.from(b.index.array) : [...Array(b.attributes.position.count).keys()];
  const n = a.attributes.position.count;
  out.setIndex(ia.concat(ib.map(i => i + n)));
  a.dispose(); b.dispose();
  return out;
}

/**
 * The quill along +z: a thin shaft (calamus) and a vane either side of the rachis that widens,
 * then tapers to a curled tip. Vertex colours run the rainbow along the vane.
 * @param {number} len cm
 */
export function quillGeometry(len) {
  const seg = 28, pos = [], col = [], idx = [];
  const c = new THREE.Color();
  const bare = 0.28; // the lower part is bare shaft
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, z = t * len;
    const curl = 0.5 * t * t; // the tip curls back a little (x)
    const vane = t < bare ? 0.06 : 0.06 + 0.75 * Math.sin(Math.PI * Math.min(1, (t - bare) / (1 - bare))) ** 0.8;
    const wl = vane * 1.0, wr = vane * 0.62; // asymmetric, like a real flight feather
    const tw = 0.25 * t; // a slight twist
    const cx = curl, cy = 0;
    const pts = [[-wl, -0.06], [0, 0.03], [wr, -0.04]];
    for (const [w, d] of pts) {
      pos.push(cx + w * Math.cos(tw) - d * Math.sin(tw), cy + w * Math.sin(tw) + d * Math.cos(tw), z);
    }
    if (t < bare) c.setRGB(0.92, 0.88, 0.78); else c.setHSL(((t - bare) / (1 - bare)) * 0.83, 0.85, 0.58);
    for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b);
  }
  for (let i = 0; i < seg; i++) {
    const a = i * 3, b = a + 3;
    idx.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}
