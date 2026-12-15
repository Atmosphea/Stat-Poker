// @ts-check
/**
 * The mat buttons (the owner, table.md: the check button is concentric rings, embossed and gilded, label debossed; fold
 * is a plain debossed ring). Lane A4, reworked by lane C for round 3 (spec/wp-01-feedback.md Addendum 2):
 *
 *   item 91  Check / Call / Raise, Fold and All in are buttons on a seat's mat that appear ONLY on that seat's turn,
 *            and everyone sees them (every seat's mat is drawn for every viewer). All in sits beside the others.
 *   item 89  in the ante step every seat that may ante (not the host, who has a dialogue) shows one "Ante up" button,
 *            the same kind of button, with the ante's value; pressing it makes it go; the mat stays empty until the hand.
 *   item 95  as soon as coins are staged, the main button reads "Raise" with the live total and pulses slowly.
 *
 *   fix wave 3 item 4 (the owner: "buttons on the mat everyone can see"): every button is a big lit enamel inlay in a gilt
 *            ring, its colour saying what it does (green Check / Call, amber Raise and Ante up, red Fold, violet All in),
 *            with a cream label outlined in dark ink, turned to face whoever is looking (each page lays the labels out
 *            for its own viewer, so the opposite seat reads them upright too). Your own buttons light up under the
 *            pointer (hover) and sink when pressed. An amount the server would refuse dims the main button (item 1).
 *
 * Five meshes for all seats: the rings' emboss (raised ridges in the mat's own material), the gilding over them, the
 * lit inlays (vertex colours: state changes rewrite colours only), the labels (one canvas atlas: a slot per seat for
 * the main button, shared "Fold" and "All in" slots) and the pulse halo (only while a seat's main button pulses).
 * Geometry is rebuilt only when a seat's mode changes.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SEATS } from '../../shared/config.js';
import A4 from '../config/a4.js';
import R1S from '../config/r1s.js';
import { clock } from '../kit/util/clock.js';

/** A ring ridge (annulus with a rounded profile) at (x, y). @param {number} x @param {number} y @param {number} r @param {number} w @param {number} h */
function ridge(x, y, r, w, h) {
  const prof = [[r - w / 2, 0.005], [r - w / 4, h * 0.8], [r, h], [r + w / 4, h * 0.8], [r + w / 2, 0.005]].map(([a, b]) => new THREE.Vector2(a, b));
  const g = new THREE.LatheGeometry(prof, 64);
  g.rotateX(Math.PI / 2);
  g.translate(x, y, 0);
  g.deleteAttribute('uv');
  const pos = g.getAttribute('position'), uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) { uv[i * 2] = pos.getX(i) / 140 + 0.5; uv[i * 2 + 1] = pos.getY(i) / 140 + 0.5; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** @typedef {'none'|'turn'|'ante'} Mode */
/** @typedef {{check: {x: number, y: number, r: number}, fold: {x: number, y: number, r: number}, allIn?: {x: number, y: number, r: number}, axis: number}} SeatButtons */

/**
 * Round 3: what a seat's main button says. Pure (tests). `thrown` = Knuts staged on the mat.
 * @param {{mode: Mode, toCall?: number, thrown?: number, ante?: number, label?: string}} o @returns {string}
 */
export function mainLabel(o) {
  if (o.mode === 'ante') return `Ante up\n${o.ante ?? 0} Knuts`;
  if (o.label) return o.label;
  if ((o.thrown ?? 0) > 0) return `Raise\n${o.thrown} Knuts`;
  if ((o.toCall ?? 0) > 0) return `Call\n${o.toCall} Knuts`;
  return 'Check';
}

/**
 * Fix wave 3 item 1: what a seat's main button does with what is on its mat, and whether the server would take it.
 * Pure (tests, the ribbon, play.js's press). `stack` = Knuts in the seat's towers (the staged coins are still in them),
 * `toCall` / `minRaise` = the snapshot's for the seat on turn. An illegal amount reads what it needs and is dimmed;
 * calling more than you have offers All in.
 * @param {{mode: Mode, toCall?: number, minRaise?: number, thrown?: number, stack?: number, ante?: number}} o
 * @returns {{label: string, legal: boolean, pulse: boolean, kind: 'ante'|'check'|'call'|'raise'|'allIn'|'none', need: number, more: number, line: string}}
 */
export function mainState(o) {
  const toCall = Math.max(0, o.toCall ?? 0), thrown = Math.max(0, o.thrown ?? 0), stack = Math.max(0, o.stack ?? Infinity);
  const minRaise = Math.max(1, o.minRaise ?? 1);
  if (o.mode === 'ante') return { label: `Ante up\n${o.ante ?? 0} Knuts`, legal: true, pulse: false, kind: 'ante', need: 0, more: 0, line: '' };
  if (o.mode !== 'turn') return { label: 'Check', legal: false, pulse: false, kind: 'none', need: 0, more: 0, line: '' };
  if (thrown <= 0) {
    if (toCall <= 0) return { label: 'Check', legal: true, pulse: false, kind: 'check', need: 0, more: 0, line: '' };
    if (toCall >= stack) return { label: `All in\n${stack} Knuts`, legal: true, pulse: false, kind: 'allIn', need: toCall, more: 0, line: `Calling takes ${toCall} Knuts and you have ${stack}: press All in to put in everything, or hold Fold.` };
    return { label: `Call\n${toCall} Knuts`, legal: true, pulse: false, kind: 'call', need: toCall, more: 0, line: '' };
  }
  if (thrown >= stack) return { label: `All in\n${stack} Knuts`, legal: true, pulse: true, kind: 'allIn', need: 0, more: 0, line: '' };
  if (thrown < toCall) {
    const more = toCall - thrown;
    return { label: `Call needs ${toCall}\nthrow ${more} more`, legal: false, pulse: false, kind: 'call', need: toCall, more, line: `Calling takes ${toCall} Knuts: throw ${more} more onto your mat, or drag them all back and press Call.` };
  }
  if (thrown === toCall) return { label: `Call\n${toCall} Knuts`, legal: true, pulse: true, kind: 'call', need: toCall, more: 0, line: '' };
  const need = Math.min(stack, toCall + minRaise);
  if (thrown < need) {
    const more = need - thrown;
    return { label: `Raise needs ${need}\nthrow ${more} more`, legal: false, pulse: false, kind: 'raise', need, more, line: `The smallest raise is ${need} Knuts: throw ${more} more, or take some back${toCall > 0 ? ` to ${toCall} to call` : ' to check'}.` };
  }
  return { label: `Raise\n${thrown} Knuts`, legal: true, pulse: true, kind: 'raise', need, more: 0, line: '' };
}

/** fix wave 3 item 4: the inlays' enamel, centre → rim (sRGB) per what the button does */
export const INLAY = Object.freeze({
  check: ['#3fc06e', '#0d5a2c'], call: ['#3fc06e', '#0d5a2c'], raise: ['#ffc24a', '#9a5a0c'], ante: ['#ffc24a', '#9a5a0c'],
  allIn: ['#b77cf0', '#3e1468'], fold: ['#ef5a4a', '#6a1010'], dim: ['#6a6560', '#2c2a28'],
});
/** hover brightens, press darkens (multipliers on the enamel); press also sinks the inlay (cm) */
const HOVER = 1.3, PRESS = 0.72, SINK = 0.08;

/**
 * Which way a label's "up" points so the viewer reads it upright on screen. Pure (tests). @param {{x: number, y: number}} at @param {number} viewerAxis @returns {number} the plane's z rotation
 */
export function labelTurn(at, viewerAxis) {
  // upright on the viewer's screen: "up" is straight away from the viewer's seat (the camera looks along that axis),
  // the same for every label, so the far seat's words read as plainly as your own
  void at;
  const ux = -Math.cos(viewerAxis), uy = -Math.sin(viewerAxis);
  return Math.atan2(-ux, uy);
}

/**
 * @param {{root: THREE.Object3D, metals: import('../fx/metals.js').Metals, matMaterial: () => THREE.Material, live: boolean, wake?: (why: string) => void}} host
 */
export function createButtons(host) {
  const T = { ...A4.table, ringGildOpacity: R1S.buttons.gildOpacity, ringRaise: R1S.buttons.raise };
  const B = R1S.buttons;
  const wake = host.wake ?? (() => {});
  const emboss = new THREE.Mesh(new THREE.BufferGeometry(), host.matMaterial());
  emboss.name = 'buttons:emboss'; emboss.receiveShadow = true;
  const gild = new THREE.MeshPhysicalMaterial({ name: 'buttons:gilt', color: '#f0c060', metalness: 0.6, roughness: 0.3, emissive: '#6a4410', emissiveIntensity: 1, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide });
  const gilt = new THREE.Mesh(new THREE.BufferGeometry(), gild);
  gilt.name = 'buttons:gilt'; gilt.renderOrder = 3;
  // the lit inlays: emissive enamel, not lit by the room (it must read across the table in any light)
  const inlayMat = new THREE.MeshBasicMaterial({ name: 'buttons:inlay', vertexColors: true, toneMapped: false, transparent: true, opacity: 0.97, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const inlay = new THREE.Mesh(new THREE.BufferGeometry(), inlayMat);
  inlay.name = 'buttons:inlay'; inlay.renderOrder = 3;
  const SW = 512, SH = 200;
  const SLOTS = SEATS.max + 2, FOLD_SLOT = SEATS.max, ALLIN_SLOT = SEATS.max + 1;
  const canvas = host.live && typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (canvas) { canvas.width = SW; canvas.height = SH * SLOTS; }
  const labelTex = canvas ? new THREE.CanvasTexture(canvas) : null;
  if (labelTex) { labelTex.colorSpace = THREE.SRGBColorSpace; labelTex.anisotropy = 8; }
  // cream words outlined in dark ink (painted into the atlas): legible on every enamel and from the far side
  const labelMat = new THREE.MeshBasicMaterial({ name: 'buttons:labels', color: '#ffffff', transparent: true, opacity: 1, toneMapped: false, depthWrite: false, ...(labelTex ? { map: labelTex } : {}) });
  const labels = new THREE.Mesh(new THREE.BufferGeometry(), labelMat);
  labels.name = 'buttons:labels'; labels.renderOrder = 4;
  labels.visible = !!labelTex;
  // item 95: the halo under a pulsing main button (one ring per pulsing seat, merged)
  const haloMat = new THREE.MeshBasicMaterial({ name: 'buttons:pulse', color: '#ffcf6a', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const halo = new THREE.Mesh(new THREE.BufferGeometry(), haloMat);
  halo.name = 'buttons:pulse'; halo.renderOrder = 5; halo.visible = false;
  host.root.add(emboss, gilt, inlay, labels, halo);

  /** @type {string[]} */ const text = Array(SEATS.max).fill('Check');
  /** @type {Mode[]} */ const modes = Array(SEATS.max).fill('none');
  /** @type {boolean[]} */ const pulse = Array(SEATS.max).fill(false);
  /** @type {boolean[]} item 1: the main button's amount would be refused */ const dim = Array(SEATS.max).fill(false);
  /** @type {string[]} the main button's enamel */ const tone = Array(SEATS.max).fill('check');
  /** @type {SeatButtons[]} */ let seats = [];
  let viewerAxis = Math.PI / 2;
  /** hover / press on one seat's button (only your own: the pointer is yours) */
  let hot = { seat: -1, which: '', press: false };
  /** inlay vertex ranges: key "seat:which" → {start, count, colours} */
  /** @type {Map<string, {start: number, count: number, kind: string, radial: Float32Array}>} */
  let ranges = new Map();

  const font = (/** @type {number} */ n, /** @type {number} */ wgt = 700) => `${wgt} ${n}px "IM Fell English SC", "IM Fell English", Georgia, serif`;
  function paint(/** @type {number} */ slot) {
    if (!canvas) return;
    const c = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
    const y = slot * SH;
    const word = slot === FOLD_SLOT ? 'Fold\nhold' : slot === ALLIN_SLOT ? 'All in' : text[slot];
    const faint = slot < SEATS.max && dim[slot];
    const [l1, l2] = word.split('\n');
    c.clearRect(0, y, SW, SH);
    c.save();
    c.beginPath(); c.rect(0, y, SW, SH); c.clip();
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    const draw = (/** @type {string} */ t, /** @type {number} */ px, /** @type {number} */ wgt, /** @type {number} */ cy, /** @type {number} */ maxW) => {
      c.font = font(px, wgt);
      while (c.measureText(t).width > maxW && px > 20) { px -= 3; c.font = font(px, wgt); }
      c.lineWidth = Math.max(6, px * 0.2); c.strokeStyle = faint ? 'rgba(20,14,10,0.75)' : 'rgba(18,8,2,0.95)'; c.strokeText(t, SW / 2, cy);
      c.fillStyle = faint ? 'rgba(236,226,206,0.78)' : '#fff8e2'; c.fillText(t, SW / 2, cy);
    };
    draw(l1, Math.round(SH * (l2 ? 0.5 : 0.7)), 700, y + (l2 ? SH * 0.34 : SH / 2) + 4, SW - 40);
    if (l2) draw(l2, Math.round(SH * 0.34), 700, y + SH * 0.76, SW - 70);
    c.restore();
    if (labelTex) labelTex.needsUpdate = true;
  }

  /** @param {string} kind @param {number} t 0 centre … 1 rim @param {number} k brightness */
  function enamel(kind, t, k) {
    const [a, b] = INLAY[/** @type {keyof typeof INLAY} */ (kind)] ?? INLAY.check;
    const ca = new THREE.Color(a), cb = new THREE.Color(b);
    const c = ca.lerp(cb, Math.min(1, t * t * 1.15));
    return [Math.min(1, c.r * k), Math.min(1, c.g * k), Math.min(1, c.b * k)];
  }
  /** rewrite one inlay's colours (state change only) @param {string} key */
  function colour(key) {
    const r = ranges.get(key); if (!r) return;
    const [seatS, which] = key.split(':'), seat = +seatS;
    const kind = which === 'main' ? (dim[seat] ? 'dim' : tone[seat]) : which;
    const isHot = hot.seat === seat && hot.which === which && !(which === 'main' && dim[seat]);
    const k = isHot ? (hot.press ? PRESS : HOVER) : 1;
    const col = /** @type {THREE.BufferAttribute} */ (inlay.geometry.getAttribute('color'));
    const pos = /** @type {THREE.BufferAttribute} */ (inlay.geometry.getAttribute('position'));
    if (!col || !pos) return;
    for (let v = 0; v < r.count; v++) {
      const [cr, cg, cb] = enamel(kind, r.radial[v], k);
      col.setXYZ(r.start + v, cr, cg, cb);
      pos.setZ(r.start + v, T.ringRaise + 0.02 - (isHot && hot.press ? SINK : 0) + (isHot && !hot.press ? 0.04 : 0));
    }
    col.needsUpdate = true; pos.needsUpdate = true;
  }

  /** rebuild the visible buttons' geometry (only seats whose mode is not 'none') */
  function rebuild() {
    /** @type {THREE.BufferGeometry[]} */ const rings = [], plates = [], halos = [], discs = [];
    /** @type {Map<string, {start: number, count: number, kind: string, radial: Float32Array}>} */ const nextRanges = new Map();
    let vtx = 0;
    seats.forEach((A, i) => {
      const mode = modes[i];
      if (mode === 'none' || !A) return;
      const c = A.check;
      /** @param {{x: number, y: number, r: number}} at @param {string} which @param {string} kind */
      const button = (at, which, kind) => {
        // the gilt ring: a broad raised bezel and a fine inner bead
        rings.push(ridge(at.x, at.y, at.r - 0.3, 0.6, T.ringRaise * 1.4));
        rings.push(ridge(at.x, at.y, at.r * 0.86, 0.16, T.ringRaise * 0.7));
        const g = new THREE.CircleGeometry(at.r - 0.55, 48);
        g.translate(at.x, at.y, T.ringRaise + 0.02);
        g.deleteAttribute('normal'); g.deleteAttribute('uv');
        const n = g.getAttribute('position').count, radial = new Float32Array(n), col = new Float32Array(n * 3);
        for (let v = 0; v < n; v++) radial[v] = Math.hypot(g.getAttribute('position').getX(v) - at.x, g.getAttribute('position').getY(v) - at.y) / (at.r - 0.55);
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        discs.push(g);
        nextRanges.set(`${i}:${which}`, { start: vtx, count: n, kind, radial });
        vtx += n;
      };
      /** @param {{x: number, y: number, r: number}} at @param {number} slot @param {number} wk */
      const plate = (at, slot, wk) => {
        const w = at.r * wk, h = w * SH / SW;
        const g = new THREE.PlaneGeometry(w, h);
        const uv = g.getAttribute('uv');
        for (let v = 0; v < uv.count; v++) uv.setY(v, 1 - (slot + 1 - uv.getY(v)) / SLOTS);
        g.rotateZ(labelTurn(at, viewerAxis));
        g.translate(at.x, at.y, T.ringRaise + 0.09);
        plates.push(g);
      };
      button(c, 'main', mode === 'ante' ? 'ante' : tone[i]);
      plate(c, i, 1.78);
      if (mode === 'turn') {
        if (A.fold) { button(A.fold, 'fold', 'fold'); plate(A.fold, FOLD_SLOT, 1.7); }
        if (A.allIn) { button(A.allIn, 'allIn', 'allIn'); plate(A.allIn, ALLIN_SLOT, 1.7); }
      }
      if (pulse[i] && !dim[i]) { const g = new THREE.RingGeometry(c.r * 0.98, c.r * 1.32, 64); g.translate(c.x, c.y, 0.06); halos.push(g); }
    });
    emboss.geometry.dispose(); gilt.geometry.dispose(); labels.geometry.dispose(); halo.geometry.dispose(); inlay.geometry.dispose();
    const all = rings.length ? mergeGeometries(rings) : new THREE.BufferGeometry();
    emboss.geometry = all;
    gilt.geometry = all.clone();
    if (rings.length) gilt.geometry.translate(0, 0, 0.004);
    inlay.geometry = discs.length ? mergeGeometries(discs) : new THREE.BufferGeometry();
    labels.geometry = plates.length ? mergeGeometries(plates) : new THREE.BufferGeometry();
    halo.geometry = halos.length ? mergeGeometries(halos) : new THREE.BufferGeometry();
    emboss.visible = gilt.visible = rings.length > 0;
    inlay.visible = discs.length > 0;
    labels.visible = !!labelTex && plates.length > 0;
    halo.visible = halos.length > 0;
    for (const g of [...rings, ...plates, ...halos, ...discs]) g.dispose();
    ranges = nextRanges;
    for (const key of ranges.keys()) colour(key);
    if (halos.length) startPulse();
    wake('buttons');
  }

  // item 95: a slow, subtle pulse (about 2.6 s a breath) while any main button pulses
  let pulsing = false;
  function startPulse() {
    if (pulsing) return;
    pulsing = true;
    const step = () => {
      if (!pulse.some((p, i) => p && !dim[i])) { pulsing = false; haloMat.opacity = 0; wake('buttons:pulse'); return; }
      const t = clock.now() / 2600;
      haloMat.opacity = 0.16 + 0.22 * (0.5 - 0.5 * Math.cos(t * Math.PI * 2));
      wake('buttons:pulse');
      clock.after(50, step);
    };
    step();
  }

  /** @param {SeatButtons[]} next @param {number} [viewer] the seat whose page this is (labels face it) */
  function layout(next, viewer) {
    seats = next;
    if (viewer !== undefined && seats[viewer]) viewerAxis = seats[viewer].axis;
    rebuild();
    for (let i = 0; i < SEATS.max; i++) paint(i);
    paint(FOLD_SLOT); paint(ALLIN_SLOT);
  }
  /** the enamel a main label asks for @param {string} label */
  const toneOf = label => (/^Ante/.test(label) ? 'ante' : /^Raise/.test(label) ? 'raise' : /^All in/.test(label) ? 'allIn' : 'check');

  return {
    meshes: { emboss, gilt, inlay, labels, halo },
    layout,
    /** @param {number} seat @param {string} label  the main button's words ("Check", "Call\n29 Knuts", "Raise\n87 Knuts", "Ante up\n29 Knuts") */
    label(seat, label) {
      if (seat < 0 || seat >= SEATS.max) return;
      const t = String(label); if (text[seat] === t) return;
      text[seat] = t; paint(seat);
      const tn = toneOf(t); if (tn !== tone[seat]) { tone[seat] = tn; colour(`${seat}:main`); }
      wake('buttons');
    },
    /** @param {number} seat */
    text: seat => text[seat],
    /** @param {number} seat @param {Mode} mode @param {{pulse?: boolean, dim?: boolean}} [o] */
    show(seat, mode, o = {}) {
      if (seat < 0 || seat >= SEATS.max) return;
      const p = mode !== 'none' && !!o.pulse, d = mode === 'turn' && !!o.dim;
      if (modes[seat] === mode && pulse[seat] === p && dim[seat] === d) return;
      modes[seat] = mode; pulse[seat] = p;
      if (dim[seat] !== d) { dim[seat] = d; paint(seat); }
      rebuild();
    },
    /** fix wave 3 item 4: the pointer is over one of your buttons (null = none); `press` while the button is held @param {number} seat @param {string|null} which @param {boolean} [press] */
    hover(seat, which, press = false) {
      const next = { seat: which ? seat : -1, which: which ?? '', press: !!which && press };
      if (next.seat === hot.seat && next.which === hot.which && next.press === hot.press) return;
      const prev = hot; hot = next;
      if (prev.seat >= 0) colour(`${prev.seat}:${prev.which}`);
      if (hot.seat >= 0) colour(`${hot.seat}:${hot.which}`);
      wake('buttons:hover');
    },
    /** @param {number} seat */
    mode: seat => ({ mode: modes[seat], pulse: pulse[seat], text: text[seat], dim: dim[seat], tone: tone[seat], hot: hot.seat === seat ? { which: hot.which, press: hot.press } : null }),
    /** the mat changed: the emboss follows it */
    setMat() { emboss.material = host.matMaterial(); },
    restore() { if (labelTex) labelTex.needsUpdate = true; },
    dispose() { emboss.geometry.dispose(); gilt.geometry.dispose(); inlay.geometry.dispose(); labels.geometry.dispose(); halo.geometry.dispose(); gild.dispose(); inlayMat.dispose(); labelMat.dispose(); haloMat.dispose(); labelTex?.dispose(); },
  };
}
