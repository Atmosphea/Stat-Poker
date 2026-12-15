// @ts-check
/**
 * WP-03 I-9 / item 78: the two big rings must explain themselves, even when an arm is over them (this is DOM,
 * above the canvas). On your turn a pill on the left ring says what pressing it does ("Check", "Call 928",
 * "Raise to 1,200", "All in"). Near the fold ring a tooltip says "Hold to fold", and while you hold, a ring fills
 * with the hold (coins/play.js emits `coins:fold-hold {k}`). Nothing here moves money or sends anything.
 */
import { on } from '../kit/bus.js';
import { clock } from '../kit/util/clock.js';
import { vc } from '../kit/debug.js';
import { format } from '../../shared/currency.js';
import { h } from './dom.js';

const NS = 'http://www.w3.org/2000/svg';

/** @param {{host: HTMLElement, stage: any, store: any}} o */
export function createRingHints({ host, stage, store }) {
  const pill = h('div', { class: 'sp-ring-pill', 'aria-hidden': 'true', hidden: true });
  const tip = h('div', { class: 'sp-ring-tip', role: 'tooltip', hidden: true, text: 'Hold to fold' });
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'sp-fold-fill'); svg.setAttribute('aria-hidden', 'true');
  const track = document.createElementNS(NS, 'circle'), arc = document.createElementNS(NS, 'circle');
  track.setAttribute('class', 'sp-ff-track'); arc.setAttribute('class', 'sp-ff-arc');
  svg.append(track, arc); svg.style.display = 'none';
  const hold = h('div', { class: 'sp-hold-tip', role: 'status', hidden: true });
  host.append(pill, tip, svg, hold);

  let k = 0, near = false, mouse = { x: -1e4, y: -1e4 }, n = 0;
  /** @type {{cx: number, cy: number, r: number}|null} */ let foldPx = null;
  /** @type {{cx: number, cy: number, r: number}|null} */ let checkPx = null;

  /** a circle on the mat → centre and mean radius on screen */
  function toPx(/** @type {{x: number, y: number, r: number}} */ c) {
    const p0 = stage.project(c.x, c.y, 0), px = stage.project(c.x + c.r, c.y, 0), py = stage.project(c.x, c.y + c.r, 0);
    return { cx: p0.x, cy: p0.y, r: (Math.hypot(px.x - p0.x, px.y - p0.y) + Math.hypot(py.x - p0.x, py.y - p0.y)) / 2 };
  }
  const myTurn = () => { const s = store.snap; return !!s && s.state === 'hand' && s.step === 'bet' && s.turn === store.seat; };
  const inHand = () => { const m = store.me?.(); return !!m && m.inHand && !m.folded; };

  function place() {
    const L = stage.layout?.(), you = store.seat;
    if (!L || !Number.isInteger(you) || !L.seats?.[you]) { foldPx = checkPx = null; return; }
    foldPx = toPx(L.seats[you].fold); checkPx = toPx(L.seats[you].check);
  }
  function paint() {
    // WP-03 (51): a lifted stack says what letting go will do, BEFORE you release
    const held = /** @type {any} */ (vc).coins?.holding?.();
    hold.hidden = true; // WP-09 item 128 (the owner: no tooltips anywhere): the "Release to …" label no longer follows the pointer
    if (held && false) {
      const bets = !!held.bet && myTurn(); // WP-04 C5: only on your own turn can a drop be a bet
      hold.textContent = bets ? `Release to bet ${format(held.knuts)}` : `Release to drop ${format(held.knuts)} (play only, not a bet)`;
      hold.classList.toggle('sp-bet', bets);
      Object.assign(hold.style, { left: mouse.x + 'px', top: mouse.y - 46 + 'px' });
    }
    const showPill = myTurn() && !!checkPx;
    pill.hidden = !showPill;
    if (showPill && checkPx) {
      const label = stage.table?.buttons?.text?.(store.seat) ?? 'Check';
      pill.textContent = String(label).replace('\n', ' ');
      // fix wave 3 item 4: the pill sat under the button, over the inkwell at 1280: it now sits ABOVE the button (toward
      // the chalice, open mat), its bottom edge clear of the button's ring
      const fs = Math.max(15, Math.min(22, checkPx.r * 0.22));
      Object.assign(pill.style, { left: checkPx.cx + 'px', top: checkPx.cy - checkPx.r - 14 - fs * 0.75 + 'px', fontSize: fs + 'px' });
    }
    const hovering = !!foldPx && near && inHand();
    tip.hidden = true; // WP-09 item 128: no "Hold to fold" tooltip
    if (hovering && foldPx) Object.assign(tip.style, { left: foldPx.cx + 'px', top: foldPx.cy - foldPx.r - 10 + 'px' });
    if (k > 0 && !inHand()) k = 0; // WP-04 C5: a fold that has gone through (or a hand that has ended) leaves no ring behind
    const showFill = !!foldPx && (k > 0);
    svg.style.display = showFill ? 'block' : 'none';
    if (showFill && foldPx) {
      const r = foldPx.r * 0.92, c = 2 * Math.PI * r;
      Object.assign(svg.style, { left: foldPx.cx - foldPx.r - 8 + 'px', top: foldPx.cy - foldPx.r - 8 + 'px', width: foldPx.r * 2 + 16 + 'px', height: foldPx.r * 2 + 16 + 'px' });
      svg.setAttribute('viewBox', `0 0 ${foldPx.r * 2 + 16} ${foldPx.r * 2 + 16}`);
      for (const el of [track, arc]) { el.setAttribute('cx', String(foldPx.r + 8)); el.setAttribute('cy', String(foldPx.r + 8)); el.setAttribute('r', String(r)); }
      arc.setAttribute('stroke-dasharray', String(c)); arc.setAttribute('stroke-dashoffset', String(c * (1 - k)));
      arc.setAttribute('transform', `rotate(-90 ${foldPx.r + 8} ${foldPx.r + 8})`);
    }
  }
  const offFrame = clock.onFrame(() => {
    if (!store.snap) return;
    if (!(myTurn() || k > 0 || near) && pill.hidden && tip.hidden && hold.hidden && !/** @type {any} */ (vc).coins?.holding?.()) return;
    if ((n++ & 1) === 0) place();
    if (foldPx) near = Math.hypot(mouse.x - foldPx.cx, mouse.y - foldPx.cy) < foldPx.r * 1.25;
    paint();
  });
  /** @param {PointerEvent} e */
  const move = e => { mouse = { x: e.clientX, y: e.clientY }; };
  window.addEventListener('pointermove', move, { passive: true });
  const offFold = on('coins:fold-hold', d => { if (d?.seat === store.seat) { k = d.k ?? 0; paint(); } });
  return {
    state: () => ({ pill: pill.hidden ? '' : pill.textContent, tip: !tip.hidden, fill: k, near, hold: hold.hidden ? '' : hold.textContent }),
    dispose() { offFrame(); offFold(); window.removeEventListener('pointermove', move); pill.remove(); tip.remove(); svg.remove(); hold.remove(); },
  };
}
