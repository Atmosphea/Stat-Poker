// @ts-check
/**
 * Settings, round 4 (WP-08 item 113, lane C). The DOM settings block is gone: no slider block, no settings wheel,
 * no Game settings button and no Spotlight button. the owner: "Settings go back onto the old wooden box on the black
 * marble". Lane G builds that box (client/table/slider-box.js, pedestal.js); this file is what its switches drive:
 *
 *   bus `slider:set {bar, on, value?}`   bar ∈ sound | reflections | spotlight | sitOut | cashOut  (from the box)
 *   bus `settings:box {action: 'host'}`  the box's engraved plate: the host's game settings dialogue opens
 *
 * The 3D box's own `onToggle` (stage.table.slider) still goes through wireSliders (slider.js), so either path works.
 * Spotlight sets `__vc.spotlight = {on, seat}` and sends `spotlight {on}` as before. The host's dialogue is the same.
 */
import { MATS, BACKGROUNDS } from '../../shared/config.js';
import { GAME_SETTINGS } from '../../shared/protocol.js';
import { vc } from '../kit/debug.js';
import { emit, on } from '../kit/bus.js';
import { h, newId, announce } from './dom.js';
import { anteWords } from './cardlogic.js';

/** the box's switches, top to bottom: [bar, engraved label, what it does] (lane G engraves these) */
export const ROWS = /** @type {const} */ ([
  ['sound', 'Sound', 'Music and effects'],
  ['reflections', 'Reflections', 'Shine on the table and coins'],
  ['spotlight', 'Spotlight', 'A light on your own place'],
  ['sitOut', 'Sit out', 'Skip hands until you slide it back'],
  ['cashOut', 'Cash out', 'The game ends when everyone has slid it'],
]);
const LABELS = /** @type {Record<string, string>} */ ({ velvet: 'Velvet', lox: 'Lox pelt', jute: 'Red jute', paper: 'Paper', marble: 'Black marble', wood: 'Wood' });

/** @param {{host: HTMLElement, store: any, sliders: any, outline?: () => ({x: number, y: number}[]|null)}} ctx */
export function createSettings(ctx) {
  const store = ctx.store;

  // item 27: the Spotlight light switch (now on the wooden box)
  let spotOn = false;
  const setSpot = (/** @type {boolean} */ v) => {
    spotOn = v;
    /** @type {any} */ (vc).spotlight = { on: v, seat: store.seat ?? 0 };
    try { if (store.connected) store.send('spotlight', { on: v }); } catch { /* the local light still works */ }
    emit('b1:slider', { bar: 'spotlight', on: v });
    announce(v ? 'Spotlight on' : 'Spotlight off');
  };
  // lane G's box handles its own Spotlight bar (requests/wp08-g.md 3): __vc.spotlight is never reset from here

  /** one switch on the box moved @param {{bar: string, on?: boolean, value?: number}} d */
  function fromBox(d) {
    if (!d || typeof d.bar !== 'string') return;
    if (d.bar === 'spotlight') return setSpot(!!d.on);
    if (d.bar === 'sound' && typeof d.value === 'number') { const s = /** @type {any} */ (vc).sound; s?.volume?.(d.value); s?.mute?.(d.value <= 0); return; }
    if (d.bar === 'cashOut' && d.on) announce('Cash out is on. The game ends when everyone has slid it.');
    ctx.sliders?.apply?.(d.bar, !!d.on);
  }

  // item 26: the host's Game settings pop-up
  /** @type {HTMLElement|null} */ let pop = null;
  function openPop() {
    if (pop || !store.host) return;
    const snap = store.snap ?? {};
    const anteIn = h('input', { type: 'number', id: newId('ante'), min: String(GAME_SETTINGS.anteMin), max: String(GAME_SETTINGS.anteMax), step: '1', value: String(snap.anteKnuts ?? 29) });
    const anteTxt = h('small', { class: 'sp-soft' });
    const timer = h('input', { type: 'range', id: newId('timer'), min: String(GAME_SETTINGS.handTimerMin), max: String(GAME_SETTINGS.handTimerMax), step: '1', value: String(snap.handTimerS ?? 10) });
    const timerTxt = h('small', { class: 'sp-soft' });
    const mat = h('select', { id: newId('mat') }, ...MATS.map(m => h('option', { value: m, text: LABELS[m] ?? m })));
    const bg = h('select', { id: newId('bg') }, ...BACKGROUNDS.map(m => h('option', { value: m, text: LABELS[m] ?? m })));
    mat.value = snap.pending?.mat ?? snap.locked?.mat ?? MATS[0]; bg.value = snap.pending?.background ?? snap.locked?.background ?? BACKGROUNDS[0];
    const sync = () => { anteTxt.textContent = ` = ${anteWords(+anteIn.value || 0)}`; timerTxt.textContent = ` ${timer.value} s to ante up before each hand (at least 10 s). Turns have no timer.`; };
    anteIn.addEventListener('input', sync); timer.addEventListener('input', sync); sync();
    const save = h('button', { type: 'button', class: 'primary', text: 'Apply at the end of the hand' });
    const cancel = h('button', { type: 'button', text: 'Cancel' });
    const note = h('p', { class: 'sp-soft', text: 'Changes take effect when the current hand ends.' });
    const box = h('div', { class: 'sp-pop', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Game settings' },
      h('h2', { text: 'Game settings' }),
      h('label', {}, 'Ante (Knuts) ', anteIn, anteTxt),
      h('label', {}, 'Time to ante up ', timer, timerTxt),
      h('label', {}, 'Table material ', mat), h('label', {}, 'Background ', bg), note,
      h('div', { class: 'sp-row' }, cancel, save));
    pop = h('div', { class: 'sp-pop-layer sp-pop-top' }, box); // WP-08: on the page itself (fixed), above the show's figures
    const close = () => { pop?.remove(); pop = null; document.removeEventListener('keydown', onKey); emit('settings:host', { open: false }); };
    closePop = close;
    /** @param {KeyboardEvent} e */
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    pop.addEventListener('pointerdown', e => { if (e.target === pop) close(); });
    cancel.addEventListener('click', close);
    save.addEventListener('click', () => {
      const body = { ante: Math.max(GAME_SETTINGS.anteMin, Math.min(GAME_SETTINGS.anteMax, Math.round(+anteIn.value || 0))), handTimerS: +timer.value, mat: mat.value, background: bg.value };
      try { store.send('gameSettings', body); announce('Game settings sent. They apply at the end of the hand.'); } catch { announce('Could not send the settings.'); }
      close();
    });
    document.body.append(pop);
    emit('settings:host', { open: true });
    anteIn.focus();
  }
  /** @type {() => void} */ let closePop = () => {};

  const offs = [
    on('slider:set', fromBox),
    // lane G's engraved plate: `settings:box {open: 'game', handled: false}` (requests/wp08-g.md 2)
    on('settings:box', (/** @type {any} */ d) => { if (!d || d.open === 'game' || d.action === 'host' || d.action === 'gameSettings') { if (d && typeof d === 'object') d.handled = true; openPop(); } }),
  ];
  const unwatch = () => {};

  function update() {
    if (!store.host && pop) { pop.remove(); pop = null; }
  }
  update();
  return {
    el: null, update, openPop, setSpot, fromBox,
    /** the block is gone: nothing to place (kept so older callers do not throw) */
    place: () => ({ side: 'box', scale: 1, compact: false, overlaps: false, width: 0, height: 0 }),
    toggle() {}, openPop2: openPop,
    isBig: () => false, isSpot: () => spotOn, popOpen: () => !!pop,
    dispose() { for (const o of offs) o(); unwatch?.(); pop?.remove(); },
  };
}
