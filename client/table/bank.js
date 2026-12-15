// @ts-check
/**
 * Round 3 item 93 (lane C): the Knuts counter of every seat's bank mat. A big, fancy number let into the mat:
 * a dark sunk roundel with a gilt rim and the seat's Knuts in tall gilt figures, upright for its own player and
 * seen by everyone. It counts live (the coins you throw onto your mat leave it at once) and rolls to each new
 * value with a short count and a flash.
 *
 * One mesh for every seat (a quad per seat over one canvas atlas, 4 × 2 slots of 256 px): one draw call.
 * The bank mat itself is part of the mat's outline (shared/layout.js matOutline), drawn with the mat.
 */
import * as THREE from 'three';
import { SEATS } from '../../shared/config.js';
import { clock } from '../kit/util/clock.js';
import { labelTurn } from './buttons.js';

const SLOT = 256, COLS = 4, ROWS = 2;

/**
 * The figures shown on the way from `from` to `to` over `ms`: eased, whole Knuts, ending exactly on `to`.
 * @param {number} from @param {number} to @param {number} k 0..1 @returns {number}
 */
export function rollValue(from, to, k) {
  const e = 1 - (1 - Math.max(0, Math.min(1, k))) ** 3;
  return Math.round(from + (to - from) * e);
}

/** Thousands with a thin space: 1 972 → "1 972". @param {number} v */
export const figures = v => String(Math.max(0, Math.round(v))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/**
 * @param {{root: THREE.Object3D, live: boolean, wake: (why: string) => void, renderer?: any}} host
 */
/** ms between repaints while a counter rolls (one 256 px slot upload each, WP-07) */
export const ROLL_FRAME_MS = 66;

export function createBankCounters(host) {
  const canvas = host.live && typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (canvas) { canvas.width = SLOT * COLS; canvas.height = SLOT * ROWS; }
  const tex = canvas ? new THREE.CanvasTexture(canvas) : null;
  // WP-07 (JS worst frame at 8 seats): a whole-atlas upload took 3–8 ms. Each seat is painted on its own 256 px
  // canvas and only that slot is copied into the uploaded atlas (copyTextureToTexture); the atlas canvas is kept
  // in step so a full upload (first use, a lost context) shows the same
  const slot = canvas ? document.createElement('canvas') : null;
  if (slot) { slot.width = SLOT; slot.height = SLOT; }
  const slotTex = slot ? new THREE.CanvasTexture(slot) : null;
  const dstAt = new THREE.Vector2();
  /** copy one slot into the GPU atlas; false when the atlas is not on the GPU yet (then a full upload does it) @param {number} x0 @param {number} y0 */
  function pushSlot(x0, y0) {
    const r = host.renderer;
    if (!r || !tex || !slotTex || typeof r.copyTextureToTexture !== 'function') return false;
    const pr = r.properties.get(tex);
    if (!pr.__webglTexture || pr.__version !== tex.version) return false;
    try { r.copyTextureToTexture(slotTex, tex, null, dstAt.set(x0, SLOT * ROWS - y0 - SLOT)); return true; } catch (e) { console.error(e); return false; }
  }
  if (tex) { tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.generateMipmaps = true; }
  const mat = new THREE.MeshBasicMaterial({ name: 'r3c:bank-counter', transparent: true, depthWrite: false, toneMapped: false, ...(tex ? { map: tex } : { opacity: 0 }), polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
  mesh.name = 'bank:counters'; mesh.renderOrder = 3; mesh.frustumCulled = false;
  mesh.visible = !!tex;
  host.root.add(mesh);

  /** per seat: shown value, target, roll start, flash */
  const st = Array.from({ length: SEATS.max }, () => ({ shown: -1, from: 0, to: 0, t0: 0, ms: 0, on: false, flash: 0 }));
  /** @type {Set<number>} */ const rolling = new Set();

  /** @param {number} seat @param {boolean} [full] upload the whole atlas (restore) */
  function paint(seat, full = false) {
    if (!canvas || !slot) return;
    const atlas = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
    const c = /** @type {CanvasRenderingContext2D} */ (slot.getContext('2d'));
    const s = st[seat], x0 = (seat % COLS) * SLOT, y0 = Math.floor(seat / COLS) * SLOT, cx = SLOT / 2, cy = SLOT / 2, R = SLOT / 2 - 4;
    c.clearRect(0, 0, SLOT, SLOT);
    const done = () => {
      atlas.clearRect(x0, y0, SLOT, SLOT); atlas.drawImage(slot, x0, y0);
      if (tex && (full || !pushSlot(x0, y0))) tex.needsUpdate = true;
    };
    if (!s.on) { done(); return; }
    // the sunk roundel: dark well, inner shadow, gilt rim with a fine inner line
    const well = c.createRadialGradient(cx, cy - R * 0.25, R * 0.1, cx, cy, R);
    well.addColorStop(0, 'rgba(46,24,14,0.96)'); well.addColorStop(0.8, 'rgba(22,10,6,0.97)'); well.addColorStop(1, 'rgba(8,3,2,0.98)');
    c.fillStyle = well; c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.fill();
    const rim = c.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
    rim.addColorStop(0, '#f7dc8a'); rim.addColorStop(0.45, '#a8742a'); rim.addColorStop(0.7, '#f0cc6e'); rim.addColorStop(1, '#6e4a18');
    c.lineWidth = 9; c.strokeStyle = rim; c.beginPath(); c.arc(cx, cy, R - 5, 0, Math.PI * 2); c.stroke();
    c.lineWidth = 2; c.strokeStyle = 'rgba(240,200,110,0.7)'; c.beginPath(); c.arc(cx, cy, R - 16, 0, Math.PI * 2); c.stroke();
    // the legend
    c.fillStyle = 'rgba(232,196,120,0.92)'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = '600 30px "IM Fell English SC", "IM Fell English", Georgia, serif';
    c.fillText('KNUTS', cx, cy + R * 0.56);
    // the figures: as tall as the well allows for their length
    const text = figures(s.shown);
    let px = 118;
    const font = (/** @type {number} */ n) => `700 ${n}px "IM Fell English", "Grenze Gotisch", Georgia, serif`;
    c.font = font(px);
    while (c.measureText(text).width > R * 1.62 && px > 40) { px -= 4; c.font = font(px); }
    const g = c.createLinearGradient(0, cy - px * 0.6, 0, cy + px * 0.4);
    const f = s.flash;
    g.addColorStop(0, f > 0 ? `rgb(255,${248 - 20 * f},${200 + 40 * f})` : '#fff2c4'); g.addColorStop(0.5, '#f0c25a'); g.addColorStop(1, '#a86a1e');
    c.shadowColor = f > 0 ? `rgba(255,220,140,${0.9 * f})` : 'rgba(0,0,0,0.85)'; c.shadowBlur = f > 0 ? 18 * f : 6; c.shadowOffsetY = f > 0 ? 0 : 3;
    c.fillStyle = g; c.fillText(text, cx, cy - R * 0.06);
    c.shadowColor = 'transparent'; c.shadowBlur = 0; c.shadowOffsetY = 0;
    c.lineWidth = 1.5; c.strokeStyle = 'rgba(60,30,8,0.8)'; c.strokeText(text, cx, cy - R * 0.06);
    done();
  }

  let ticking = false;
  function tick() {
    const now = clock.now();
    for (const seat of [...rolling]) {
      const s = st[seat], k = s.ms > 0 ? (now - s.t0) / s.ms : 1;
      const v = rollValue(s.from, s.to, k);
      s.flash = k >= 1 ? Math.max(0, 1 - (now - s.t0 - s.ms) / 450) : 0;
      if (v !== s.shown || s.flash > 0 || k >= 1) { s.shown = v; paint(seat); }
      if (k >= 1 && s.flash <= 0) { rolling.delete(seat); paint(seat); }
    }
    host.wake('r3c:bank');
    // lane P's request (requests/wp06-p.md): the 1024 × 512 atlas uploads whole on every repaint; while numbers roll,
    // repaint at most every ROLL_FRAME_MS (15 fps; the final value is always painted when the roll ends)
    if (rolling.size) clock.after(ROLL_FRAME_MS, tick); else ticking = false;
  }

  /**
   * @param {{x: number, y: number, r: number, right: {x: number, y: number}, up: {x: number, y: number}}[]} counters one per seat
   * @param {number} [viewerAxis] fix wave 3 item 7: every counter turns to face this page's viewer (the opposite seat read
   *   them upside down); local only, each page lays them out for its own player
   */
  function layout(counters, viewerAxis) {
    const pos = [], uv = [], idx = [];
    counters.forEach((p0, seat) => {
      let p = p0;
      if (viewerAxis !== undefined) { const t = labelTurn(p0, viewerAxis); p = { ...p0, up: { x: -Math.sin(t), y: Math.cos(t) }, right: { x: Math.cos(t), y: Math.sin(t) } }; }
      const r = p.r, b = pos.length / 3;
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      for (const [a, d] of corners) pos.push(p.x + (p.right.x * a + p.up.x * d) * r, p.y + (p.right.y * a + p.up.y * d) * r, 0.05);
      const u0 = (seat % COLS) / COLS, u1 = u0 + 1 / COLS, v1 = 1 - Math.floor(seat / COLS) / ROWS, v0 = v1 - 1 / ROWS;
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    mesh.geometry.dispose(); mesh.geometry = g;
    host.wake('r3c:bank');
  }

  return {
    mesh,
    layout,
    /**
     * Set a seat's Knuts (live). `null` hides it (an empty chair). Rolls from the shown value.
     * @param {number} seat @param {number|null} knuts @param {{instant?: boolean}} [o]
     */
    set(seat, knuts, o = {}) {
      const s = st[seat]; if (!s) return;
      if (knuts === null) { if (s.on) { s.on = false; rolling.delete(seat); paint(seat); } return; }
      const v = Math.max(0, Math.round(knuts));
      if (!s.on) { s.on = true; s.shown = v; s.to = v; paint(seat); return; }
      if (v === s.to && (rolling.has(seat) || v === s.shown)) return;
      if (o.instant) { s.shown = v; s.to = v; rolling.delete(seat); paint(seat); return; }
      s.from = s.shown; s.to = v; s.t0 = clock.now(); s.ms = Math.min(900, 250 + Math.abs(v - s.from) * 4);
      rolling.add(seat);
      if (!ticking) { ticking = true; clock.after(0, tick); }
    },
    /** fix wave 3 item 7: a paper (the pick sheet, the save loader…) is open: the 3D figures stay behind it @param {boolean} on */
    paper(on) { const v = !!tex && !on; if (mesh.visible !== v) { mesh.visible = v; host.wake('r3c:bank'); } },
    /** what a seat's counter shows now (tests) @param {number} seat */
    shown: seat => (st[seat]?.on ? { value: st[seat].shown, target: st[seat].to, rolling: rolling.has(seat) } : null),
    restore() { for (let i = 0; i < SEATS.max; i++) paint(i, true); },
    dispose() { mesh.geometry.dispose(); mat.dispose(); tex?.dispose(); slotTex?.dispose(); },
  };
}
