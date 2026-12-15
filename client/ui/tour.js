// @ts-check
/**
 * The first-time tour (b1-before.md item 11; round 3: the new flow): spotlight steps after your first picks:
 * your bank, your mat, your buttons, Ante up, your card, the settings block, the coins and the chalice. Same rules as the Valheim build's tour
 * (kit/tutorial/tour.js, whose three fixed steps this cannot use): no Done button, a click anywhere
 * moves on and a click on the last step ends it, Esc ends it at any step, → Enter Space advance,
 * ← goes back. Built on the kit's slip placement, modal hold and tour styles. Remembered in
 * localStorage so it runs once per browser.
 */
import { placeSlip, unionBox } from '../kit/tutorial/place.js';
import { hold, modalHost } from '../kit/tutorial/modal.js';
import { tour as cfg } from '../kit/config/render.js';
import { emit } from '../kit/bus.js';
import { h, announce } from './dom.js';
import B1 from '../config/b1.js';
import { clock } from '../kit/util/clock.js';
import { matOf } from '../../shared/layout.js';

// round 3 (lane C): the tour follows the new flow: bank, mat, buttons, ante, card, settings, then the coins and the chalice
const STEPS = [
  { target: 'bank', title: 'Your bank', text: 'Your coins stand on your bank mat, the half circle on the left of your place. The big number is your Knuts; everyone can see it, and it counts live as you bet.' },
  { target: 'mat', title: 'Your mat', text: 'To bet, pick coins up from your bank and throw them onto your mat. Drag a coin back to your bank to take it back. A coin that lands on someone else\'s mat slides back to yours.' },
  { target: 'buttons', title: 'Your buttons', text: 'On your turn three buttons appear on your mat, and everyone sees them: All in, Check (or Call), and Fold (hold it). With coins on your mat the middle one reads Raise and the total: press it to bet them.' },
  { target: 'ante', title: 'Ante up', text: 'Everyone\'s picks went into the chalice: that pile is this round. Before every hand an Ante up button appears on your mat; once everyone has pressed it, the next stat is drawn 5 seconds later.' },
  { target: 'card', title: 'Your card', text: 'Move the pointer to the bottom of the screen to raise your card. It lists your stats, your picks ticked in green, and the stat that has been drawn.' },
  { target: 'sliders', title: 'Settings box', text: 'The wooden box on the black marble holds Sound, Reflections, Spotlight, Sit out and Cash out: push a slider across to switch it on. The game ends early only when every player has slid Cash out.' },
  { target: 'mat', title: 'Coins and the chalice', text: 'Press a stack to lift coins, carry them and let go to drop them. Scroll to zoom. With your spark inside the chalice your pointer stirs it; pull down and out to leave.' },
];

/** WP-04 C1: the tour and the first hand's clock. Tell the server the tour is open / over (the countdown waits for it, at most a minute). */
const tell = (/** @type {any} */ store, /** @type {boolean} */ on) => { try { store.send('tour', { on }); } catch { /* offline or a fake table: nothing to hold */ } };
/** can you move your spark in right now (the same test as pot/ready.js)? */
function canJoin(/** @type {any} */ store) {
  const s = store.snap, me = store.me?.();
  return !!(s && me && s.state === 'anteUp' && s.between && me.anted && me.picked && !me.sittingOut && !me.anteIn && ((me.towers?.G ?? 0) + (me.towers?.S ?? 0) + (me.towers?.K ?? 0)) > 0);
}

const seen = () => { try { return localStorage.getItem(B1.tour.storageKey) === '1'; } catch { return false; } };
const remember = () => { try { localStorage.setItem(B1.tour.storageKey, '1'); } catch { /* blocked */ } };

/**
 * @param {{stage: any, store: any, card: {el: HTMLElement, raise(o?: {force?: boolean}): void, drop(o?: {force?: boolean}): void}|null}} o
 */
export function createTour({ stage, store, card }) {
  /** @type {null | {i: number, layer: HTMLElement, hole: HTMLElement, slip: HTMLElement|null, release: () => void}} */
  let run = null;

  /** the on-screen box of each target, in client px */
  function boxOf(/** @type {string} */ target) {
    const L = stage.layout(), A = L.seats[L.you];
    const pts = [];
    const add = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z = 0) => pts.push(stage.project(x, y, z));
    const rect = (/** @type {any} */ r, /** @type {number} */ z = 0) => {
      const c = Math.cos(r.angle), s = Math.sin(r.angle);
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) add(r.x + (u * r.w / 2) * c - (v * r.h / 2) * s, r.y + (u * r.w / 2) * s + (v * r.h / 2) * c, z);
    };
    const circle = (/** @type {any} */ r) => { for (const [u, v] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) add(r.x + u * r.r, r.y + v * r.r); };
    if (!A) return null;
    if (target === 'bank') { const b = A.bank; if (b) circle({ x: b.centre.x, y: b.centre.y, r: b.radius }); for (const t of A.towers) circle(t); }
    else if (target === 'mat') { const M = matOf(L.n, L.you, L.you); for (const p of M.polygon) if (Math.hypot(p.x, p.y) > M.rMin) add(p.x, p.y); circle(A.check); }
    else if (target === 'buttons') { circle(A.check); circle(A.fold); if (A.allIn) circle(A.allIn); }
    else if (target === 'ante') circle(A.check);
    else if (target === 'sliders') { const r = /** @type {any} */ (window).__vc?.lanes?.r2g?.boxRect?.(); return r && r.right > r.left ? r : null; } // WP-08 item 113: the wooden box (lane G's screen rect)
    else if (target === 'card') { const r = card?.el.getBoundingClientRect(); return r && r.width ? { left: r.left, right: r.right, top: r.top, bottom: Math.min(innerHeight, r.bottom) } : null; }
    if (!pts.length) return null;
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
  }

  function layout() {
    if (!run?.slip) return;
    const { hole, slip } = run;
    const raw = boxOf(STEPS[run.i].target);
    const pad = B1.tour.targetPadPx, view = { w: innerWidth, h: innerHeight };
    const box = raw ? { left: raw.left - pad, top: raw.top - pad, right: raw.right + pad, bottom: Math.min(view.h, raw.bottom + pad) } : null;
    if (box) { Object.assign(hole.style, { left: box.left + 'px', top: box.top + 'px', width: box.right - box.left + 'px', height: box.bottom - box.top + 'px' }); hole.classList.remove('vc-tour-hole--none'); }
    else { Object.assign(hole.style, { left: view.w / 2 + 'px', top: view.h / 2 + 'px', width: '0px', height: '0px' }); hole.classList.add('vc-tour-hole--none'); }
    const size = { w: slip.offsetWidth, h: slip.offsetHeight };
    const opts = { gap: cfg.slipGapPx, margin: cfg.viewportMarginPx, arrowInset: cfg.arrowInsetPx };
    const at = box ? placeSlip(box, size, view, opts) : { x: Math.max(opts.margin, (view.w - size.w) / 2), y: Math.max(opts.margin, (view.h - size.h) / 2), side: /** @type {const} */ ('none'), arrow: 0 };
    slip.style.left = at.x + 'px'; slip.style.top = at.y + 'px'; slip.dataset.side = at.side; slip.style.setProperty('--vc-arrow', at.arrow + 'px');
  }

  function show(/** @type {number} */ i) {
    if (!run) return;
    run.i = i;
    const step = STEPS[i];
    // step 2 is the card: raise it so there is something to see
    if (step.target === 'card') card?.raise({ force: true }); else card?.drop({ force: true });
    run.slip?.remove();
    const id = `spTourStep${i + 1}`;
    const slip = h('div', { class: 'vc-slip vc-paper-slip', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': `${id}Title`, 'aria-describedby': `${id}Count ${id}Text ${id}Hint`, tabindex: '-1', dataset: { step: String(i + 1), target: step.target } },
      h('p', { class: 'vc-slip-count', id: `${id}Count`, text: `${i + 1} of ${STEPS.length}` }), h('h2', { class: 'vc-slip-title', id: `${id}Title`, text: step.title }),
      h('p', { class: 'vc-slip-text', id: `${id}Text`, text: step.text }),
      h('p', { class: 'vc-slip-hint', id: `${id}Hint`, text: i === STEPS.length - 1 ? 'Click anywhere to finish. Esc leaves the tour.' : 'Click anywhere or press → to continue. ← goes back, Esc leaves the tour.' }));
    if (step.target === 'ante') {
      const join = h('button', { type: 'button', class: 'vc-slip-join', text: canJoin(store) ? 'Ante up now (R)' : store.me?.()?.anteIn ? 'You are in' : 'Ante up (R) once the step starts' });
      join.disabled = !canJoin(store);
      join.addEventListener('click', e => { e.stopPropagation(); if (joinNow()) { clock.after(500, () => { if (run && run.i === i) advance(); }); } });
      for (const t of ['pointerdown', 'pointerup', 'mousedown', 'mouseup']) join.addEventListener(t, ev => ev.stopPropagation());
      slip.insertBefore(join, slip.querySelector('.vc-slip-hint'));
    }
    run.layer.append(slip); run.slip = slip;
    // the card rises over 350 ms: place after it has settled
    setTimeout(() => { if (run) layout(); }, step.target === 'card' ? 380 : 0);
    layout();
    slip.focus({ preventScroll: true });
    emit('b1:tour', { step: i + 1, of: STEPS.length });
  }

  /** @param {Event} e */ const swallow = e => { e.stopPropagation(); if (e.cancelable) e.preventDefault(); };
  /** @param {KeyboardEvent} e */
  function onKey(e) {
    if (!run) return;
    const k = e.key;
    if (k === 'Escape' || k === 'Esc') { swallow(e); end('escape'); }
    else if (k === 'ArrowRight' || k === 'Enter' || k === ' ') { swallow(e); if (!e.repeat || k === 'ArrowRight') advance(); }
    else if (k === 'ArrowLeft') { swallow(e); if (run.i > 0) show(run.i - 1); }
    else if (k === 'Tab') swallow(e);
    // WP-04 C1: R works during the tour (the modal used to swallow it, so a first-timer could not join the hand they were reading about)
    else if ((k === 'r' || k === 'R') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) { swallow(e); joinNow(); }
  }
  /** join the hand from inside the tour; returns whether a request went out */
  function joinNow() {
    if (!canJoin(store)) return false;
    try { store.send('ante', {}); } catch { return false; }
    announce('You are in for the next hand.');
    emit('b1:tour-join', { step: run ? run.i + 1 : 0 });
    if (run) { const b = run.slip?.querySelector('.vc-slip-join'); if (b) { b.textContent = 'You are in'; /** @type {HTMLButtonElement} */ (b).disabled = true; } }
    return true;
  }
  function advance() { if (!run) return; if (run.i >= STEPS.length - 1) end('click'); else show(run.i + 1); }

  /** @param {{force?: boolean}} [o] @returns {boolean} started */
  function start(o = {}) {
    if (run || (!o.force && seen())) return false;
    remember();
    const layer = h('div', { class: 'vc-tour vc-modal-root', 'data-vc-tour': '' });
    layer.style.setProperty('--vc-tour-dim', String(1 - cfg.dimTo)); layer.style.setProperty('--vc-tour-soft', cfg.cutoutSoftPx + 'px');
    layer.style.setProperty('--vc-tour-radius', cfg.cutoutRadiusPx + 'px'); layer.style.setProperty('--vc-tour-move', cfg.moveMs + 'ms'); layer.style.setProperty('--vc-slip-w', cfg.slipWidthPx + 'px');
    const hole = h('div', { class: 'vc-tour-hole', 'aria-hidden': 'true' });
    layer.append(hole);
    modalHost().append(layer);
    for (const t of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'dblclick', 'auxclick', 'contextmenu']) layer.addEventListener(t, swallow);
    layer.addEventListener('click', e => { swallow(e); advance(); });
    document.addEventListener('keydown', onKey, true);
    addEventListener('resize', layout);
    run = { i: 0, layer, hole, slip: null, release: hold(layer) };
    tell(store, true);
    document.body.classList.add('vc-tour-open');
    emit('b1:tour', { step: 0, of: STEPS.length, reason: 'start' });
    show(0);
    return true;
  }
  /** @param {'click'|'escape'|'key'} reason */
  function end(reason) {
    if (!run) return;
    const r = run; run = null;
    document.removeEventListener('keydown', onKey, true); removeEventListener('resize', layout);
    r.layer.remove(); r.release(); document.body.classList.remove('vc-tour-open');
    tell(store, false);
    card?.drop({ force: true }); // a tour cut short drops the card too
    emit('b1:tour', { step: r.i + 1, of: STEPS.length, reason });
    /** @type {HTMLElement|null} */ (document.querySelector('[data-proxy="ready"]:not([disabled])') ?? document.body)?.focus?.();
  }
  return { start, end: (/** @type {any} */ r = 'key') => end(r), isRunning: () => !!run, step: () => (run ? run.i + 1 : 0), steps: () => STEPS.map(s => ({ ...s })), seen, unionBox };
}
