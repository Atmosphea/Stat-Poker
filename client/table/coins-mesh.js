// @ts-check
/**
 * Coin meshes and the towers drawn from the snapshot (the owner, table.md "Coins, towers and the check
 * button"; a4-table.md item 5). Lane A4. B2 (client/coins/) reuses `coinGeometry` for thrown coins.
 *
 * Each coin type is one geometry under 300 triangles and one InstancedMesh for every seat's towers:
 *   Galleon  2.8 cm, fine reeding: 36 edge facets with alternating normals (read as reeds)
 *   Sickle   2.3 cm, 8 notches cut into the outline
 *   Knut     1.8 cm, a knotwork band: the edge's middle band zig-zags in and out
 * Faces have a raised rim (the kit's gold material polishes it). Geometry axis: y (as the kit's gold
 * expects); `COIN_FLAT` turns it to lie flat on the table (axis z).
 */
import * as THREE from 'three';
import { COINS, TOWER_MAX_COINS, TOWERS_MAX, SEATS } from '../../shared/config.js';
import A4 from '../config/a4.js';
import { splitTowers } from './towers.js';

/** @typedef {'G'|'S'|'K'} Kind */

/**
 * One coin's geometry, centred, lying flat (axis z), with uv = face position (0…1 across).
 * @param {Kind} kind
 */
export function coinGeometry(kind) {
  const C = COINS.find(c => c.id === kind) ?? COINS[0];
  const r = C.diameterCm / 2, h = A4.coins.thick[kind] / 2;
  const seg = kind === 'G' ? 36 : kind === 'S' ? 32 : 24;
  const rimIn = r * 0.86, rimUp = 0.018;
  /** outline radius at segment j (the Sickle's notches) */
  const outline = (/** @type {number} */ j) => (kind === 'S' && j % 4 === 0 ? r * 0.9 : r);
  /** @type {number[]} */ const pos = [], nrm = [], uv = [];
  const push = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, /** @type {number} */ nx, /** @type {number} */ ny, /** @type {number} */ nz) => {
    pos.push(x, y, z); nrm.push(nx, ny, nz); uv.push(x / (2 * r) + 0.5, y / (2 * r) + 0.5);
  };
  const ang = (/** @type {number} */ j) => (j / seg) * Math.PI * 2;
  // faces: centre fan (field) + rim ring (raised), top and bottom
  for (const s of [1, -1]) {
    for (let j = 0; j < seg; j++) {
      const a0 = ang(j), a1 = ang(j + 1);
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const o0 = outline(j), o1 = outline(j + 1);
      const tri = (/** @type {number[][]} */ v, /** @type {number[]} */ n) => { const vv = s > 0 ? v : [v[0], v[2], v[1]]; for (const p of vv) push(p[0], p[1], p[2], n[0], n[1], n[2]); };
      tri([[0, 0, s * h], [c0 * rimIn, s0 * rimIn, s * h], [c1 * rimIn, s1 * rimIn, s * h]], [0, 0, s]);
      const zr = s * (h + rimUp);
      tri([[c0 * rimIn, s0 * rimIn, s * h], [c0 * o0, s0 * o0, zr], [c1 * o1, s1 * o1, zr]], [0, 0, s]);
      tri([[c0 * rimIn, s0 * rimIn, s * h], [c1 * o1, s1 * o1, zr], [c1 * rimIn, s1 * rimIn, s * h]], [0, 0, s]);
    }
  }
  // the edge
  const H = h + rimUp;
  const bands = kind === 'K' ? [[-H, -H / 3, 0], [-H / 3, H / 3, 1], [H / 3, H, 0]] : [[-H, H, 0]];
  for (let j = 0; j < seg; j++) {
    const a0 = ang(j), a1 = ang(j + 1), am = (a0 + a1) / 2;
    for (const [z0, z1, knot] of bands) {
      let r0 = outline(j), r1 = outline(j + 1);
      let tilt = 0;
      if (knot) { const d = j % 2 ? 0.06 : -0.06; r0 += d; r1 -= d; tilt = j % 2 ? 0.55 : -0.55; }
      // Galleon reeding: each facet's normal leans alternately left and right
      const reed = kind === 'G' ? (j % 2 ? 0.45 : -0.45) : 0;
      const na = am + reed + (knot ? tilt * 0.4 : 0);
      const nz = knot ? (j % 2 ? 0.35 : -0.35) : 0;
      const nx = Math.cos(na), ny = Math.sin(na);
      const q = [[Math.cos(a0) * r0, Math.sin(a0) * r0, z0], [Math.cos(a1) * r1, Math.sin(a1) * r1, z0], [Math.cos(a1) * r1, Math.sin(a1) * r1, z1], [Math.cos(a0) * r0, Math.sin(a0) * r0, z1]];
      for (const k of [0, 1, 2, 0, 2, 3]) push(q[k][0], q[k][1], q[k][2], nx, ny, nz);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  // round 3 item 94: the edge is darker than the faces, so a stack reads coin by coin (a vertex colour: no extra cost)
  const col = new Float32Array(pos.length);
  for (let i = 0; i < pos.length / 3; i++) { const edge = Math.abs(nrm[i * 3 + 2]) < 0.8; const v = edge ? EDGE_SHADE : 1; col[i * 3] = v; col[i * 3 + 1] = v; col[i * 3 + 2] = v; }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  // fix wave 3 item 5: where each vertex sits along the coin's axis, -1 bottom … +1 top (the edge's shader draws a dark
  // line at both ends, so every coin in a stack is outlined and the stack can be counted: no extra draw)
  const along = new Float32Array(pos.length / 3);
  for (let i = 0; i < along.length; i++) along[i] = Math.max(-1, Math.min(1, pos[i * 3 + 2] / H));
  g.setAttribute('r3cAlong', new THREE.Float32BufferAttribute(along, 1));
  // the kit's gold finds its polished rim from the object-space radius in xz (axis y, as
  // CylinderGeometry builds it): turn the coin to stand on y; instances lay it flat again (COIN_FLAT)
  g.rotateX(-Math.PI / 2);
  g.computeBoundingSphere();
  g.name = 'coin-' + kind;
  return g;
}

/** Round 3 item 94: how dark a coin's edge is against its faces (vertex colour). */
export const EDGE_SHADE = 0.4;
/** fix wave 3 item 5: the line at each end of a coin's edge: its width (fraction of the half-thickness) and how dark (× colour) */
export const LINE = Object.freeze({ width: 0.2, dark: 0.08, calm: 0.75 });

/**
 * Round 3 item 94: the coins' look. Vertex colours on (the dark edges), and a fake specular: a fixed highlight from a
 * light up and to the left of the viewer, added in the fragment shader (a few ALU ops, no extra light or pass), so
 * coins glint wherever they are. Idempotent; chains any earlier `onBeforeCompile`.
 * @param {THREE.Material} m @returns {THREE.Material}
 */
export function coinLook(m) {
  const mm = /** @type {any} */ (m);
  if (!mm || mm.userData?.r3cCoin) return m;
  mm.userData = { ...(mm.userData ?? {}), r3cCoin: true };
  mm.vertexColors = true;
  const prev = mm.onBeforeCompile, prevKey = mm.customProgramCacheKey;
  mm.onBeforeCompile = (/** @type {any} */ sh, /** @type {any} */ r) => {
    if (typeof prev === 'function') prev.call(mm, sh, r);
    if (!sh.fragmentShader.includes('#include <dithering_fragment>') || sh.fragmentShader.includes('r3cSpec')) return;
    // fix wave 3 item 5: the coin's axis position reaches the fragment (one float varying)
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float r3cAlong;\nvarying float r3cT;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nr3cT = r3cAlong;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float r3cT;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', `
      {
        // fix wave 3 item 5: a dark line at the top and bottom of every coin's edge (bands at the coin's thickness),
        // at least a pixel wide at any distance, so the coins in a stack can be counted
        float r3cEdge = 0.0;
        #ifdef USE_COLOR
          r3cEdge = step( vColor.r, 0.7 );
        #endif
        float r3cD = 1.0 - abs( r3cT );
        float r3cW = max( fwidth( r3cT ), 1e-4 );
        float r3cLine = 1.0 - smoothstep( ${LINE.width.toFixed(3)}, ${LINE.width.toFixed(3)} + r3cW * 1.5, r3cD - r3cW * 0.6 );
        // the metal's fine speckle drowns a thin line on a 5 px rim: calm the rim toward its own flat-lit colour
        // (the base colour under one soft light), then draw the line on that
        vec3 r3cFlat = diffuseColor.rgb * ( 0.55 + 0.75 * max( dot( normal, normalize( vec3( -0.3, 0.5, 0.8 ) ) ), 0.0 ) );
        gl_FragColor.rgb = mix( gl_FragColor.rgb, r3cFlat, ${LINE.calm.toFixed(3)} * r3cEdge );
        gl_FragColor.rgb *= mix( 1.0, ${LINE.dark.toFixed(3)}, r3cLine * r3cEdge );
      }
      {
        vec3 r3cV = normalize( vViewPosition );
        vec3 r3cL = normalize( vec3( -0.42, 0.62, 0.66 ) );
        float r3cSpec = pow( max( dot( normal, normalize( r3cL + r3cV ) ), 0.0 ), 42.0 );
        float r3cRim = pow( 1.0 - max( dot( normal, r3cV ), 0.0 ), 3.0 );
        float r3cK = 1.0;
        #ifdef USE_COLOR
          r3cK = vColor.r;
        #endif
        // the rim's knot/reed facets would sparkle under the glint: keep the glint for the faces (item 5: countable rims)
        gl_FragColor.rgb += ( r3cSpec * 0.55 * ( 1.0 - 0.8 * step( r3cK, 0.7 ) ) + r3cRim * 0.06 ) * r3cK * vec3( 1.0, 0.94, 0.8 );
      }
      #include <dithering_fragment>`);
  };
  mm.customProgramCacheKey = () => (typeof prevKey === 'function' ? prevKey.call(mm) : '') + '|r3c-coin4';
  mm.needsUpdate = true;
  return m;
}

/** The rotation that lays a coin geometry flat on the table (its axis y → table z). */
export const COIN_FLAT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);

/** Triangles in a geometry. @param {THREE.BufferGeometry} g */
export const triangles = g => (g.index ? g.index.count : g.getAttribute('position').count) / 3;

/**
 * Every seat's towers, three instanced meshes (one per kind).
 * @param {{metals: import('../fx/metals.js').Metals, root: THREE.Object3D}} host
 */
export function createTowers(host) {
  const cap = SEATS.max * TOWERS_MAX * TOWER_MAX_COINS;
  /** @type {Record<Kind, THREE.InstancedMesh>} */
  const meshes = /** @type {any} */ ({});
  for (const c of COINS) {
    const k = /** @type {Kind} */ (c.id);
    const g = coinGeometry(k);
    const m = new THREE.InstancedMesh(g, coinLook(host.metals.coin(k, c.diameterCm / 2)), cap);
    m.name = 'coins:' + k;
    m.count = 0; m.visible = false;
    m.castShadow = true; m.receiveShadow = true;
    m.frustumCulled = false;
    host.root.add(m);
    meshes[k] = m;
  }
  /** per seat: [{kind, count, x, y}] */
  /** @type {Map<number, {kind: Kind, count: number, x: number, y: number}[]>} */
  const bySeat = new Map();
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), Z = new THREE.Vector3(0, 0, 1);
  /** a wobbling tower's lean (table/react.js): key `seat:tower` → [x, y] radians (lean direction × angle) @type {Map<string, [number, number]>} */
  const tilts = new Map();
  const tq = new THREE.Quaternion(), axis = new THREE.Vector3(), base = new THREE.Vector3();
  /** a small stable jitter per coin @param {number} a @param {number} b */
  const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

  function rebuild() {
    /** @type {Record<Kind, number>} */ const n = { G: 0, S: 0, K: 0 };
    for (const [seat, list] of bySeat) {
      list.forEach((t, ti) => {
        const mesh = meshes[t.kind], th = A4.coins.thick[t.kind] + 0.036;
        const lean = tilts.get(seat + ':' + ti), ang = lean ? Math.hypot(lean[0], lean[1]) : 0;
        if (ang > 1e-5 && lean) { axis.set(-lean[1] / ang, lean[0] / ang, 0); tq.setFromAxisAngle(axis, ang); base.set(t.x, t.y, 0); }
        for (let c = 0; c < t.count && n[t.kind] < cap; c++) {
          const jx = (hash(seat * 31 + ti, c) - 0.5) * 2 * A4.coins.jitterCm, jy = (hash(c, seat * 17 + ti) - 0.5) * 2 * A4.coins.jitterCm;
          p.set(t.x + jx, t.y + jy, th / 2 + c * th);
          q.setFromAxisAngle(Z, (hash(seat + c, ti) - 0.5) * 2 * A4.coins.jitterDeg * Math.PI / 180).multiply(COIN_FLAT);
          // a wobble leans the whole tower about its foot, each coin a little further than the one under it
          if (ang > 1e-5) { p.sub(base).applyQuaternion(tq).add(base); q.premultiply(tq); }
          mesh.setMatrixAt(n[t.kind]++, m4.compose(p, q, one));
        }
      });
    }
    for (const k of /** @type {Kind[]} */ (['G', 'S', 'K'])) { meshes[k].count = n[k]; meshes[k].visible = n[k] > 0; meshes[k].instanceMatrix.needsUpdate = true; meshes[k].computeBoundingSphere?.(); }
  }

  return {
    meshes,
    /**
     * @param {number} seat @param {{G: number, S: number, K: number}} coins @param {{x: number, y: number}[]} slots
     * @returns {{kind: Kind, count: number, x: number, y: number}[]}
     */
    set(seat, coins, slots) {
      const list = splitTowers(coins, { towers: slots.length }).map((t, i) => ({ ...t, x: slots[Math.min(i, slots.length - 1)].x, y: slots[Math.min(i, slots.length - 1)].y }));
      bySeat.set(seat, list);
      rebuild();
      return list;
    },
    /** @param {number} seat */
    get: seat => bySeat.get(seat) ?? [],
    /** Forget seats ≥ n (a smaller table). @param {number} n */
    trim(n) { for (const s of [...bySeat.keys()]) if (s >= n) bySeat.delete(s); rebuild(); },
    /** Move every seat's towers to new slots (a new seat count). @param {(seat: number) => {x: number, y: number}[]} slotsOf */
    relayout(slotsOf) {
      for (const [seat, list] of bySeat) { const s = slotsOf(seat); list.forEach((t, i) => { const sl = s[Math.min(i, s.length - 1)]; if (sl) { t.x = sl.x; t.y = sl.y; } }); }
      rebuild();
    },
    /**
     * Lean towers (their wobble, table/react.js): [[seat, tower, x, y], …] radians; 0, 0 stands it up.
     * @param {[number, number, number, number][]} list
     */
    tilt(list) {
      for (const [seat, ti, x, y] of list) { const k = seat + ':' + ti; if (Math.abs(x) + Math.abs(y) < 1e-5) tilts.delete(k); else tilts.set(k, [x, y]); }
      rebuild();
    },
    /** the current lean of a tower, radians (tests) @param {number} seat @param {number} tower */
    leanOf: (seat, tower) => { const v = tilts.get(seat + ':' + tower); return v ? Math.hypot(v[0], v[1]) : 0; },
    /** Total coins drawn per kind (tests). */
    counts: () => ({ G: meshes.G.count, S: meshes.S.count, K: meshes.K.count }),
    dispose() { for (const m of Object.values(meshes)) { m.geometry.dispose(); m.dispose(); } },
  };
}
