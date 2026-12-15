// @ts-check
/**
 * The ante step, round 3 item 89 (lane C; the owner, spec/wp-01-feedback.md Addendum 2). Before every hand each player antes
 * with the "Ante up" button on their own mat (client/table/buttons.js, mode 'ante'); only the host gets this small
 * dialogue instead, showing the ante's value, with a way to change it (Game settings, applied from the next hand).
 * Pressing Ante up here sends the same `ante` as the mat button. Once the host is in it says who is still to ante.
 * Not a paper: the table keeps playing under it.
 */
import { ROUND2, BUY_INS } from '../../shared/config.js';
import { h, announce } from './dom.js';
import { anteWords } from './cardlogic.js';
import { clock } from '../kit/util/clock.js';
import { holdLine } from './status-line.js';

/** the dialogue's lines, pure (tests) @param {{ante: number, in: boolean, waiting: number, secs: number|null}} o */
export function anteDialogue(o) {
  const t = o.secs === null ? '' : ` · ${o.secs}s`;
  return {
    title: `Next hand: the ante is ${o.ante} Knuts (${anteWords(o.ante)})`,
    button: o.in ? 'You are in' : `Ante up ${o.ante} Knuts${t}`,
    line: o.in
      ? (o.waiting > 0 ? `Waiting for ${o.waiting} player${o.waiting === 1 ? '' : 's'} to press Ante up on their mat${t}.` : 'Everyone is in. The hand starts now.')
      : 'Press Ante up here or on your mat; everyone else has the same button on their mat. Whoever has not anted when the time is up sits this hand out.',
  };
}

/**
 * A late joiner (not yet bought in) gets the compact join bar instead: one Join button (the buy-in lands with the picks).
 * @param {{host: HTMLElement, store: any, openSettings?: () => void, joiner?: boolean}} ctx
 */
export function mountAnteStep(ctx) {
  const { store } = ctx;
  if (ctx.joiner) return mountJoinBar(ctx);
  const el = h('section', { class: 'sp-ante-step sp-ante-host', 'aria-label': 'Ante for the next hand', 'data-view': 'anteStep', role: 'dialog' });
  const title = h('p', { class: 'sp-ante-step-title' });
  const go = h('button', { type: 'button', class: 'sp-choice-big', 'data-choice': 'ante' });
  const change = h('button', { type: 'button', class: 'sp-choice-small', text: 'Change the ante' });
  const line = h('p', { class: 'sp-ante-default', role: 'status' });
  el.append(title, h('div', { class: 'sp-choices' }, go, change), line);
  ctx.host.append(el);
  go.addEventListener('click', () => {
    if (store.me?.()?.anteIn) return;
    try { store.send('ante', {}); announce('You are in for the next hand.'); } catch { /* shown when the snapshot comes */ }
  });
  change.addEventListener('click', () => ctx.openSettings?.());

  /** WP-04 C3: the server adds a lead before the step is shown; what you see is the time you have, never more than the step's own length */
  const secsLeft = () => {
    const c = store.snap?.countdown;
    if (!c || c.hold) return null; // fix wave 3 items 2–3: a held clock shows no seconds (the line says why)
    const own = c.ms > ROUND2.anteStepLeadMs + 1000 ? c.ms - ROUND2.anteStepLeadMs : c.ms;
    return Math.max(0, Math.min(Math.ceil((c.endsAt - Date.now()) / 1000), Math.ceil(own / 1000)));
  };
  function refresh() {
    const s = store.snap, me = store.me();
    if (!s || !me) return;
    const waiting = s.seats.filter((/** @type {any} */ p) => p && p.picked && !p.anteIn && !p.sittingOut && p.connected !== false).length;
    const d = anteDialogue({ ante: s.anteKnuts ?? 0, in: !!me.anteIn, waiting, secs: secsLeft() });
    const held = holdLine(s, store.seat);
    title.textContent = d.title; go.textContent = d.button; line.textContent = held ? `${held} ${me.anteIn ? '' : 'Press Ante up here or on your mat.'}`.trim() : d.line;
    go.disabled = !!me.anteIn; go.setAttribute('aria-pressed', String(!!me.anteIn));
  }
  let dead = false;
  const tick = () => { if (dead) return; refresh(); clock.after(250, tick); };
  tick();
  return { update: refresh, destroy() { dead = true; el.hidden = true; el.parentNode?.removeChild(el); } };
}

/** @param {{host: HTMLElement, store: any}} ctx */
function mountJoinBar(ctx) {
  const { store } = ctx;
  const el = h('section', { class: 'sp-ante-step', 'aria-label': 'Join the next hand', 'data-view': 'anteStep' });
  const title = h('p', { class: 'sp-ante-step-title' });
  const go = h('button', { type: 'button', class: 'sp-choice-big', 'data-choice': 'join', text: 'Join the next hand' });
  const line = h('p', { class: 'sp-ante-default', role: 'status', text: `Then load your save and pick your ${store.snap?.picks ?? 5} stats: your buy-in lands with your picks, and you ante with the button on your mat.` });
  el.append(title, h('div', { class: 'sp-choices' }, go), line);
  ctx.host.append(el);
  go.addEventListener('click', () => { try { store.send('anteChoice', { choice: 'ante', mat: 'velvet', background: 'wood', mode: 'reveal' }); } catch { /* the snapshot shows it */ } });
  const refresh = () => {
    const b = BUY_INS.find(x => x.id === store.snap?.buyIn) ?? BUY_INS[1];
    title.textContent = `A game is on. Join it: the buy-in is ${b.galleons} Galleon${b.galleons > 1 ? 's' : ''} ($${b.dollars}).`;
  };
  refresh();
  return { update: refresh, destroy() { el.remove(); } };
}
