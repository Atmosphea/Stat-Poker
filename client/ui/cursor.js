// @ts-check
/**
 * WP-01 item 2 (the owner): on every intro, onboarding, menu and pop-up screen the pointer is a black dot
 * with a short trail and a faint black glow. The native arrow is hidden over those screens by ui.css
 * (the selector list there); the dot is shown only while the pointer is over one of them, so the 3D
 * table keeps the gauntlet's own cursor. Trail dots follow with growing CSS transition times, so no
 * animation frame loop is needed.
 */
import UI from '../config/ui.js';

/** What counts as a menu/pop-up screen (keep in step with the cursor:none list in ui.css). */
export const MENU_SELECTOR = '.sp-paper, .b3-settle, .b3-board, .sp-pop, .sp-pop-layer, .sp-dock, .vc-howto-layer, .sp-card, .sp-nextround, .vc-tour';

/** @param {HTMLElement} host */
export function createCursor(host = document.body) {
  const C = UI.cursor;
  const root = document.createElement('div');
  root.className = 'sp-cursor'; root.setAttribute('aria-hidden', 'true');
  root.style.setProperty('--sp-glow', C.glowPx + 'px'); root.style.setProperty('--sp-glow-a', String(C.glowAlpha));
  /** @type {HTMLElement[]} */ const dots = [];
  for (let i = C.trail; i >= 0; i--) {
    const d = document.createElement('i');
    const size = i === 0 ? C.dotPx : Math.max(3, C.dotPx * (1 - i / (C.trail + 2)));
    d.style.width = d.style.height = size + 'px';
    d.style.marginLeft = d.style.marginTop = -size / 2 + 'px';
    d.style.opacity = String(i === 0 ? 1 : 0.55 * (1 - i / (C.trail + 1)));
    d.style.transition = `transform ${i * C.trailStepMs}ms linear`;
    if (i === 0) d.classList.add('sp-dot');
    dots.push(d);
  }
  root.append(...dots.reverse()); // head first
  // head last in DOM so it paints on top
  root.append(dots[0]);
  host.append(root);
  let over = false;
  /** @param {PointerEvent} e */
  const move = e => {
    const t = /** @type {Element|null} */ (e.target);
    const on = !!t?.closest?.(MENU_SELECTOR);
    if (on !== over) { over = on; root.classList.toggle('sp-on', on); }
    if (!on) return;
    const tf = `translate(${e.clientX}px, ${e.clientY}px)`;
    for (const d of dots) d.style.transform = tf;
  };
  const leave = () => { over = false; root.classList.remove('sp-on'); };
  window.addEventListener('pointermove', move, { passive: true });
  document.addEventListener('pointerleave', leave);
  return { el: root, isOn: () => over, dispose() { window.removeEventListener('pointermove', move); document.removeEventListener('pointerleave', leave); root.remove(); } };
}
