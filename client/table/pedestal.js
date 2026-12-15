// @ts-check
/**
 * The pedestal at each seat (the owner, table.md "Pedestal and brass plate (all-in token on top)",
 * 8 × 6 cm at d 55; a4-table.md item 5). Lane A4.
 *
 * Every seat's pedestal is drawn by four instanced meshes (walnut body, brass plate, digit wheels,
 * crimson token): the plate is tilted toward its player and shows their holdings in Knuts on five
 * digit wheels (the kit's counter wheels, woodblock.js); the legend is engraved with the kit's
 * engraving; the token stands on the back half until its owner goes all in.
 *
 * Seat frame (the `basis` below): X = the player's right, Y = toward the Pot, Z = up.
 */
import * as THREE from 'three';
import { SEATS } from '../../shared/config.js';
import A4 from '../config/a4.js';
import { clock } from '../kit/util/clock.js';
import { digitWheelTexture, swapUv, wheelAngle, WHEEL_FACES } from '../kit/board/woodblock.js';

/** Five digit-wheel faces for a value: leading blanks (face 11), digits 0–9. @param {number} v @param {number} wheels */
export function wheelFaces(v, wheels) {
  const s = String(Math.max(0, Math.min(10 ** wheels - 1, Math.floor(v || 0))));
  return Array.from({ length: wheels }, (_, k) => { const i = k - (wheels - s.length); return i < 0 ? WHEEL_FACES - 1 : Number(s[i]); });
}

/** Seat frame at a rect anchor: X right, Y toward the Pot, Z up. @param {{x: number, y: number, angle: number}} r @param {THREE.Matrix4} out */
export function seatBasis(r, out) {
  const c = Math.cos(r.angle), s = Math.sin(r.angle);
  out.makeBasis(new THREE.Vector3(-s, c, 0), new THREE.Vector3(-c, -s, 0), new THREE.Vector3(0, 0, 1));
  out.setPosition(r.x, r.y, 0);
  return out;
}

/**
 * @param {{metals: import('../fx/metals.js').Metals, engraver: ReturnType<typeof import('../fx/metals.js').createLaneEngraver>, root: THREE.Object3D, live: boolean}} host
 */
export function createPedestals(host) {
  /** WP-02 item 65: the pedestal scales with its anchor (the bigger mat leaves the narrow far end a smaller footprint) */
  const sc = new THREE.Vector3();
  const basisOf = (/** @type {{x: number, y: number, w: number, angle: number}} */ r, /** @type {THREE.Matrix4} */ out) => { seatBasis(/** @type {any} */ (r), out); const k = r.w / A4.pedestal.w; return out.scale(sc.set(k, k, k)); };
  const P = A4.pedestal, N = SEATS.max;
  const W = P.w, D = P.d; // table.md
  const shape = new THREE.Shape();
  const r = P.corner, x0 = -W / 2, y0 = -D / 2, x1 = W / 2, y1 = D / 2;
  shape.moveTo(x0 + r, y0); shape.lineTo(x1 - r, y0); shape.quadraticCurveTo(x1, y0, x1, y0 + r); shape.lineTo(x1, y1 - r); shape.quadraticCurveTo(x1, y1, x1 - r, y1);
  shape.lineTo(x0 + r, y1); shape.quadraticCurveTo(x0, y1, x0, y1 - r); shape.lineTo(x0, y0 + r); shape.quadraticCurveTo(x0, y0, x0 + r, y0);
  const bodyGeo = new THREE.ExtrudeGeometry(shape, { depth: P.height - 0.2, bevelEnabled: true, bevelThickness: 0.2, bevelSize: 0.2, bevelSegments: 2, curveSegments: 6 });
  bodyGeo.translate(0, 0, 0.2 * 0 + 0.0);
  const plateGeo = new THREE.BoxGeometry(P.plateW, P.plateH, P.plateT);
  const wheelGeo = swapUv(new THREE.CylinderGeometry(P.wheelR, P.wheelR, P.wheelW, 24, 1, false));
  wheelGeo.rotateZ(-Math.PI / 2);
  const tokenGeo = new THREE.CylinderGeometry(P.tokenR, P.tokenR, P.tokenT, 32, 1);
  tokenGeo.rotateX(Math.PI / 2);

  const plateMat = /** @type {THREE.MeshStandardMaterial} */ (host.metals.brass('plate'));
  host.engraver.set('table:plate', 'KNUTS', plateMat, { faceWidthCm: P.plateW, faceRect: [0.06, 0.62, 0.94, 0.98], px: 56 });
  const wheelMat = new THREE.MeshStandardMaterial({ name: 'digitWheel', metalness: 0.35, roughness: 0.42, color: 0xffffff, ...(host.live ? { map: digitWheelTexture() } : {}) });

  const mk = (/** @type {THREE.BufferGeometry} */ g, /** @type {THREE.Material} */ m, /** @type {number} */ count, /** @type {string} */ name) => {
    const im = new THREE.InstancedMesh(g, m, count);
    im.name = name; im.count = 0; im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
    host.root.add(im);
    return im;
  };
  const body = mk(bodyGeo, host.metals.walnut(), N, 'pedestal:bodies');
  const plate = mk(plateGeo, plateMat, N, 'pedestal:plates');
  const wheels = mk(wheelGeo, wheelMat, N * P.wheels, 'pedestal:wheels');
  // small parts on top: no shadow pass of their own (draw calls)
  plate.castShadow = false; wheels.castShadow = false;
  const token = mk(tokenGeo, host.metals.lacquer(P.tokenColour), N, 'pedestal:tokens');
  // WP-02: the debossed labels, "All in" beside the token and "Knuts" under the counter: one canvas, one instanced decal
  const labelTex = (() => {
    if (typeof document === 'undefined' || !host.live) return null;
    // WP-02 2b: tone-on-tone letters pressed into the cloth like the Deboss.png reference (a soft dark wall top-left, a lit lip bottom-right, no hard outline)
    const c = document.createElement('canvas'); c.width = 832; c.height = 1040;
    const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    g.textAlign = 'center'; g.textBaseline = 'middle';
    /** @param {string} t @param {number} x @param {number} y @param {number} px */
    const deboss = (t, x, y, px) => {
      g.font = `700 ${px}px "Grenze Gotisch", "IM Fell English", Georgia, serif`; g.letterSpacing = `${Math.round(px * 0.08)}px`;
      g.fillStyle = 'rgba(255,236,205,0.42)'; g.fillText(t, x + 2.5, y + 3.5);   // the lit lower lip
      g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillText(t, x - 2, y - 2.5);            // the shaded upper wall
      g.fillStyle = 'rgba(22,6,4,0.78)'; g.fillText(t, x, y);                      // the pressed floor, a shade darker than the cloth
    };
    deboss('ALL IN', 416, 130, 150); deboss('KNUTS', 416, 850, 150);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  })();
  const labelGeo = new THREE.PlaneGeometry(10.4, 13);
  const labelMat = new THREE.MeshBasicMaterial({ map: labelTex, transparent: !!labelTex, opacity: labelTex ? 1 : 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  // WP-02 wave 2b row 2: each seat's name is carved into the felt behind its pedestal, facing its owner, readable by everyone
  const nameGeo = new THREE.PlaneGeometry(15, 4);
  /** @type {(THREE.Mesh|null)[]} */ const nameMesh = Array.from({ length: N }, () => null);
  /** @type {string[]} */ const names = Array.from({ length: N }, () => '');
  function nameTex(/** @type {string} */ text) {
    const c = document.createElement('canvas'); c.width = 640; c.height = 171;
    const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    g.textAlign = 'center'; g.textBaseline = 'middle';
    let px = 120; g.font = `700 ${px}px "Grenze Gotisch", "IM Fell English", Georgia, serif`;
    while (g.measureText(text).width > 600 && px > 22) { px -= 4; g.font = `700 ${px}px "Grenze Gotisch", "IM Fell English", Georgia, serif`; }
    g.fillStyle = 'rgba(255,225,180,0.3)'; g.fillText(text, 321, 90);
    g.strokeStyle = 'rgba(12,4,0,0.95)'; g.lineWidth = 3; g.fillStyle = 'rgba(12,4,0,0.95)'; g.strokeText(text, 320, 86); g.fillText(text, 320, 86);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  }
  function setName(/** @type {number} */ seat, /** @type {string} */ text) {
    if (!host.live || typeof document === 'undefined' || names[seat] === text) return;
    names[seat] = text;
    const old = nameMesh[seat];
    if (old) { host.root.remove(old); /** @type {any} */ (old.material).map?.dispose(); /** @type {any} */ (old.material).dispose(); nameMesh[seat] = null; }
    if (!text) return;
    const m = new THREE.Mesh(nameGeo, new THREE.MeshBasicMaterial({ map: nameTex(text), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    m.name = 'pedestal:name:' + seat; m.frustumCulled = false; m.renderOrder = 1;
    host.root.add(m); nameMesh[seat] = m; placeName(seat);
  }
  function placeName(/** @type {number} */ seat) {
    const m = nameMesh[seat], r0 = rects[seat]; if (!m || !r0) return;
    basisOf(r0, B);
    L.compose(p.set(0, D / 2 + 8.2, 0.03), q.identity(), one); M.multiplyMatrices(B, L);
    m.matrixAutoUpdate = false; m.matrix.copy(M); m.matrixWorldNeedsUpdate = true; m.updateMatrixWorld(true);
  }
  const labels = mk(labelGeo, labelMat, N, 'pedestal:labels');
  labels.castShadow = false; labels.receiveShadow = false; labels.visible = !!labelTex;

  /** per seat: holdings and token */
  const state = Array.from({ length: N }, () => ({ knuts: 0, token: true }));
  /** reactions (table/react.js): the token's rock [x, y] (lean direction × angle, rad) and each wheel's turn offset (rad) */
  const rock = Array.from({ length: N }, () => [0, 0]);
  const wheelOff = new Float32Array(N * P.wheels);
  const rq = new THREE.Quaternion(), rAxis = new THREE.Vector3(), pivot = new THREE.Vector3();
  /** @type {{x: number, y: number, w: number, h: number, angle: number}[]} */
  let rects = [];
  const B = new THREE.Matrix4(), L = new THREE.Matrix4(), M = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), zero = new THREE.Vector3(1e-4, 1e-4, 1e-4);
  const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -24 * Math.PI / 180);
  const X = new THREE.Vector3(1, 0, 0);

  // WP-02: the digits roll to their new face (a mechanical counter), the units wheel fastest, the left ones a beat later
  const cur = new Float32Array(N * P.wheels).fill(WHEEL_FACES - 1);
  /** @type {boolean[]} */ const seen = [];
  const rolling = new Set(/** @type {number[]} */ ([]));
  const ROLL = { facesPerS: 26, lagMs: 40 };
  /** @type {Map<number, number>} when each seat's roll began */ const rollT0 = new Map();
  function target(/** @type {number} */ seat) { return wheelFaces(state[seat].knuts, P.wheels); }
  function snapSeat(/** @type {number} */ seat) { const f = target(seat); for (let k = 0; k < P.wheels; k++) cur[seat * P.wheels + k] = f[k]; rolling.delete(seat); }
  const stepRoll = (/** @type {number} */ dtMs, /** @type {number} */ t) => {
    for (const seat of [...rolling]) {
      const f = target(seat), t0 = rollT0.get(seat) ?? t; let moving = false;
      for (let k = 0; k < P.wheels; k++) {
        const j = seat * P.wheels + k;
        const d = f[k] - cur[j];
        if (Math.abs(d) < 0.02) { cur[j] = f[k]; continue; }
        if (t - t0 < (P.wheels - 1 - k) * ROLL.lagMs) { moving = true; continue; } // the left wheels start a beat later
        cur[j] += Math.sign(d) * Math.min(Math.abs(d), ROLL.facesPerS * (dtMs / 1000) * (0.6 + 0.4 * (k + 1) / P.wheels)); moving = true;
      }
      place(seat);
      if (!moving) rolling.delete(seat);
    }
    for (const m of [wheels]) m.instanceMatrix.needsUpdate = true;
    return rolling.size > 0;
  };
  const offRoll = host.anim?.loop((dt, t) => (rolling.size ? stepRoll(dt * 1000, t) : false));

  function place(/** @type {number} */ i) {
    const rect = rects[i];
    if (!rect) return;
    basisOf(rect, B);
    body.setMatrixAt(i, B);
    // the plate on the near half, tilted up toward the player
    p.set(0, -D / 4 + 0.1, P.height + 0.35); q.copy(tilt);
    plate.setMatrixAt(i, M.multiplyMatrices(B, L.compose(p, q, one)));
    // the wheels in a row along the plate (they sit in its lower half, under the legend)
    const faces = Array.from({ length: P.wheels }, (_, k) => cur[i * P.wheels + k]);
    const gap = 0.12, span = P.wheels * P.wheelW + (P.wheels - 1) * gap;
    for (let k = 0; k < P.wheels; k++) {
      const wx = -span / 2 + P.wheelW / 2 + k * (P.wheelW + gap);
      // in the plate's frame: a little toward the player, standing proud of its face
      p.set(wx, -0.35, P.plateT / 2 + P.wheelR * 0.35).applyQuaternion(tilt).add(new THREE.Vector3(0, -D / 4 + 0.1, P.height + 0.35));
      q.copy(tilt).multiply(new THREE.Quaternion().setFromAxisAngle(X, wheelAngle(faces[k]) + wheelOff[i * P.wheels + k]));
      wheels.setMatrixAt(i * P.wheels + k, M.multiplyMatrices(B, L.compose(p, q, one)));
    }
    // the debossed labels lie flat on the pedestal's top; the card covers the whole 8 × 6 top: "All in" in its back-left quarter, "Knuts" along the front lip
    p.set(0, 0, 0.03); q.identity();
    labels.setMatrixAt(i, M.multiplyMatrices(B, L.compose(p, q, one)));
    // the token on the back half
    p.set(0, D / 4, P.height + P.tokenT / 2 + 0.02); q.identity();
    // a rocking token tips about the point of its rim on the lean side (it rolls on its edge)
    const [rx, ry] = rock[i], ra = Math.hypot(rx, ry);
    if (ra > 1e-5) {
      rAxis.set(-ry / ra, rx / ra, 0); rq.setFromAxisAngle(rAxis, ra);
      pivot.set(rx / ra * P.tokenR, D / 4 + ry / ra * P.tokenR, P.height + 0.02);
      p.sub(pivot).applyQuaternion(rq).add(pivot); q.copy(rq);
    }
    token.setMatrixAt(i, M.multiplyMatrices(B, L.compose(p, q, state[i].token ? one : zero)));
  }
  /** round 3 items 91, 93 (lane C): the pedestal's body, brass counter and token are no longer drawn; the seat names it places stay */
  let bodyShown = true;
  function placeAll() {
    for (let i = 0; i < N; i++) placeName(i);
    const n = bodyShown ? rects.length : 0;
    body.count = plate.count = token.count = labels.count = n; wheels.count = n * P.wheels;
    for (let i = 0; i < n; i++) place(i);
    for (const m of [body, plate, wheels, token, labels]) m.instanceMatrix.needsUpdate = true;
  }

  return {
    meshes: { body, plate, wheels, token, labels },
    /** @param {{x: number, y: number, w: number, h: number, angle: number}[]} next */
    layout(next) { rects = next; placeAll(); },
    /** round 3: draw the pedestal itself (true) or only the seat names it places (false) @param {boolean} on */
    showBody(on) { bodyShown = on; placeAll(); },
    /** @param {number} seat @param {{knuts?: number, token?: boolean, name?: string}} s */
    set(seat, s) {
      if (seat < 0 || seat >= N) return;
      if (typeof s.knuts === 'number') {
        const was = state[seat].knuts; state[seat].knuts = s.knuts;
        // WP-07: with the body hidden (round 3) nobody sees the wheels, so they snap: a roll kept the table drawing at 60 fps in the ante step
        if (!seen[seat] || !host.anim || !host.live || !bodyShown) snapSeat(seat);
        else if (was !== s.knuts) { rollT0.set(seat, clock.now()); rolling.add(seat); }
        seen[seat] = true;
      }
      if (typeof s.token === 'boolean') state[seat].token = s.token;
      if (typeof s.name === 'string') setName(seat, s.name);
      if (bodyShown) place(seat);
      for (const m of [body, plate, wheels, token]) m.instanceMatrix.needsUpdate = true;
    },
    /** @param {number} seat */
    get: seat => ({ ...state[seat], faces: wheelFaces(state[seat].knuts, P.wheels), shown: Array.from(cur.slice(seat * P.wheels, (seat + 1) * P.wheels)), rolling: rolling.has(seat) }),
    /**
     * Reactions (table/react.js), in the seat's frame: the token's rock (lean x right, y toward the
     * Pot, radians) and the digit wheels' turn offsets (radians, one per wheel).
     * @param {number} seat @param {{rock?: [number, number], wheels?: ArrayLike<number>}} r
     */
    react(seat, r) {
      if (seat < 0 || seat >= N) return;
      if (r.rock) { rock[seat][0] = r.rock[0]; rock[seat][1] = r.rock[1]; }
      if (r.wheels) for (let k = 0; k < P.wheels; k++) wheelOff[seat * P.wheels + k] = r.wheels[k] ?? 0;
      place(seat);
      for (const m of [plate, wheels, token]) m.instanceMatrix.needsUpdate = true;
    },
    /** tests: the token's rock angle and the wheels' offsets @param {number} seat */
    reaction: seat => ({ rock: Math.hypot(rock[seat][0], rock[seat][1]), wheels: Array.from(wheelOff.slice(seat * P.wheels, (seat + 1) * P.wheels)) }),
    /** where the plate sits (table cm), for hover tests @param {number} seat */
    plateAt(seat) { const r0 = rects[seat]; if (!r0) return null; basisOf(r0, B); return new THREE.Vector3(0, -D / 4 + 0.1, P.height + 0.35).applyMatrix4(B); },
    /** where the token sits (table cm), for B2's pick-up @param {number} seat */
    tokenAt(seat) { const r0 = rects[seat]; if (!r0) return null; basisOf(r0, B); return new THREE.Vector3(0, D / 4, P.height + P.tokenT).applyMatrix4(B); },
    restore() { if (labelTex) labelTex.needsUpdate = true; if (wheelMat.map) wheelMat.map.needsUpdate = true; },
    dispose() { for (let i = 0; i < N; i++) { const m = nameMesh[i]; if (m) { host.root.remove(m); /** @type {any} */ (m.material).map?.dispose(); /** @type {any} */ (m.material).dispose(); } } nameGeo.dispose(); offRoll?.(); for (const g of [bodyGeo, plateGeo, wheelGeo, tokenGeo, labelGeo]) g.dispose(); labelTex?.dispose(); labelMat.dispose(); wheelMat.map?.dispose(); wheelMat.dispose(); },
  };
}
