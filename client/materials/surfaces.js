// @ts-check
/**
 * The background surfaces' hands (WP-02 items 69–75; lane P): one pointer router for the marble and
 * the wood. A press on the background (never the mat, the slider box, a control or the HTML) that
 * moves past 6 px:
 *
 *   marble  draws a pale etched line (item 72) and pulls the upper smoke after the pointer like a
 *           fluid (item 71, materials/marble-fx.js); just hovering turns the upper layers a little
 *           round the pointer
 *   wood    carves; held 10 s on one spot it parts, and the parting then follows with inertia
 *           (items 73–75, materials/wood-carve.js, created by lanes/a5.js when the wood is first used)
 *
 * In chalice mode (pot/chalice-mode.js) the pointer is captured and nothing here runs.
 */
import C from '../config/r2p.js';
import { createMarbleFx } from './marble-fx.js';
import { marbleFx } from './background.js';
import { clock } from '../kit/util/clock.js';

/** filled by lanes/a5.js: the wood carver and the client → background-plane mapping */
export const surfaceHost = {
  /** @type {ReturnType<typeof import('./wood-carve.js').createWoodCarve> | null} */ wood: null,
  /** @type {((cx: number, cy: number, z: number) => {x: number, y: number} | null) | null} */ toPlane: null,
};

const CONTROL = 'button, a, input, select, textarea, label, summary, details, dialog, [role="button"], [role="slider"], [role="tab"], [tabindex], .sp-card, .sp-paper, .sp-settings, .sp-menu';

/** @param {{stage: any, bus: {emit: Function}}} o */
export function startSurfaces(o) {
  const stage = o.stage, ctx = stage.ctx;
  const marble = createMarbleFx({ renderer: ctx.renderer, rect: C.surfaceRect, wake: ctx.wake, keepAwake: fn => { ctx.keepAwake(fn, 'marble-fx'); } });
  const bgName = () => /** @type {any} */ (ctx.scene.getObjectByName('background'))?.material?.name ?? '';
  let press = /** @type {{x: number, y: number, cx: number, cy: number, t: number, id: number}|null} */ (null);
  let drawing = /** @type {'marble'|'wood'|null} */ (null);
  let last = { x: 0, y: 0, t: 0 }, hoverK = 0, hoverT = 0, hoverOn = false, hov = { x: 0, y: 0, t: -1e9 };
  const HOVER_EASE_MS = 450;
  const blocked = (/** @type {Event} */ e) => {
    const t = e.target instanceof Element ? e.target : null;
    return !!t?.closest(CONTROL) || document.body.classList.contains('vc-modal-open') || document.body.dataset.chalice === 'on';
  };
  const at = (/** @type {PointerEvent} */ e) => surfaceHost.toPlane?.(e.clientX, e.clientY, 0) ?? null;
  const inRect = (/** @type {{x: number, y: number}} */ p) => p.x > C.surfaceRect.x0 && p.y > C.surfaceRect.y0 && p.x < C.surfaceRect.x0 + C.surfaceRect.w && p.y < C.surfaceRect.y0 + C.surfaceRect.h;

  /** @param {PointerEvent} e */
  const onDown = e => {
    if (e.button !== 0 || !e.isPrimary || e.pointerType === 'touch' || blocked(e)) return;
    const p = at(e);
    if (!p || !inRect(p)) return;
    press = { x: p.x, y: p.y, cx: e.clientX, cy: e.clientY, t: clock.now(), id: e.pointerId };
    last = { x: p.x, y: p.y, t: clock.now() };
  };
  /** @param {PointerEvent} e */
  const onMove = e => {
    const p = at(e);
    const kind = bgName() === 'bg:marble' ? 'marble' : bgName() === 'bg:wood' ? 'wood' : null;
    // WP-09 item 121 (the owner): moving the pointer over the marble now gives the swirl a drag used to give (the fluid is
    // pulled after it); click-and-drag acts on the layer underneath (it draws ink only). The old hover twist is gone.
    hoverOn = false;
    if (!press && kind === 'marble' && p && inRect(p) && !blocked(e)) {
      const now = clock.now(), dt = Math.max(1, now - hov.t) / 1000;
      if (now - hov.t < 250) marble.pull(p.x, p.y, (p.x - hov.x) / dt, (p.y - hov.y) / dt);
      hov = { x: p.x, y: p.y, t: now };
    }
    if (!press || e.pointerId !== press.id) return;
    if (!drawing) {
      if (Math.hypot(e.clientX - press.cx, e.clientY - press.cy) < C.dragPx) return;
      drawing = kind;
      if (drawing === 'marble') marble.begin(press.x, press.y);
      else if (drawing === 'wood') surfaceHost.wood?.begin(press.x, press.y);
      if (drawing) o.bus.emit('surface:draw', { on: true, kind: drawing });
    }
    if (!p) return;
    const now = clock.now(), dt = Math.max(1, now - last.t) / 1000;
    if (drawing === 'marble') {
      marble.to(p.x, p.y); // WP-09 item 121: a drag draws only (the swirl is the hover's now)
      void dt;
    } else if (drawing === 'wood') surfaceHost.wood?.to(p.x, p.y);
    last = { x: p.x, y: p.y, t: now };
  };
  const onUp = (/** @type {PointerEvent} */ e) => {
    if (!press || e.pointerId !== press.id) return;
    if (drawing === 'marble') marble.end();
    else if (drawing === 'wood') surfaceHost.wood?.end();
    if (drawing) o.bus.emit('surface:draw', { on: false, kind: drawing });
    press = null; drawing = null;
  };
  addEventListener('pointerdown', onDown);
  addEventListener('pointermove', onMove);
  addEventListener('pointerup', onUp);
  addEventListener('pointercancel', onUp);

  const off = ctx.onPhase('scene', (/** @type {number} */ dt) => {
    // the hover's strength eases in and out: a smoothstep over HOVER_EASE_MS, so it lands exactly on
    // 0 or 1 and is done (WP-02 fix: the old exponential ease crawled the last 2 % for ~2.8 s at full
    // frame rate and woke the stage on every frame of it). It asks for its own frames with redraw(),
    // which draws them without restarting the stage's 1.5 s idle tail.
    const want = hoverOn ? 1 : 0;
    if (hoverT !== want) {
      hoverT = want > hoverT ? Math.min(1, hoverT + dt / HOVER_EASE_MS) : Math.max(0, hoverT - dt / HOVER_EASE_MS);
      hoverK = hoverT * hoverT * (3 - 2 * hoverT);
      marbleFx.uMouse.value.z = hoverK; ctx.redraw('marble:hover');
    }
    if (bgName() === 'bg:marble') marble.update();
    // the wood carver's frame runs from materials/index.js (host.burn.update)
  });

  return {
    marble,
    get wood() { return surfaceHost.wood; },
    /** Debug: what a client point maps to. @param {number} cx @param {number} cy */
    probe(cx, cy) { const el = document.elementFromPoint(cx, cy); return { plane: surfaceHost.toPlane?.(cx, cy, 0) ?? null, hasMap: !!surfaceHost.toPlane, el: el ? el.tagName + '.' + el.className : null, blocked: !!el?.closest(CONTROL) }; },
    state: () => ({ background: bgName(), drawing, hover: +hoverK.toFixed(3), marble: marble.state(), wood: surfaceHost.wood?.state() ?? null }),
    dispose() { off(); removeEventListener('pointerdown', onDown); removeEventListener('pointermove', onMove); removeEventListener('pointerup', onUp); removeEventListener('pointercancel', onUp); marble.dispose(); },
  };
}
