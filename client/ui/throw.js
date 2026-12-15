// @ts-check
/**
 * WP-01 item 14 (the owner): you throw your five picks into the centre. An HTML/2D overlay this round: one
 * paper slip per pick leaves the bottom of the screen (your card) and flies to the middle, then fades.
 * Only your own picks, only on your own screen; nothing is sent. Reduced motion shows no flight.
 */
import { h, reducedMotion } from './dom.js';
import UI from '../config/ui.js';

/** @param {{host: HTMLElement}} ctx */
export function createThrow(ctx) {
  /** @type {HTMLElement[]} */ let live = [];
  return {
    /** @param {string[]} labels @returns {Promise<void>} resolves when the last slip has landed and faded */
    throwPicks(labels) {
      const T = UI.throwPicks;
      if (!labels.length || reducedMotion()) return Promise.resolve();
      const w = innerWidth, hh = innerHeight;
      const slips = labels.map((text, i) => {
        const s = h('div', { class: 'sp-throw', 'aria-hidden': 'true', text });
        s.style.opacity = '0';
        ctx.host.append(s); live.push(s);
        const fromX = w * (0.3 + 0.4 * (i + 0.5) / labels.length), fromY = hh - 24;
        const toX = w / 2 + (i - (labels.length - 1) / 2) * 34, toY = hh / 2 + ((i % 2) * 2 - 1) * 14;
        const rot = (i - (labels.length - 1) / 2) * 9;
        const a = s.animate([
          { transform: `translate(${fromX}px, ${fromY}px) translate(-50%, 0) rotate(${rot * 3}deg) scale(1)`, opacity: 1, offset: 0 },
          { transform: `translate(${(fromX + toX) / 2}px, ${Math.min(fromY, toY) - 90}px) translate(-50%, -50%) rotate(${rot * 6}deg) scale(1.1)`, opacity: 1, offset: 0.55 },
          { transform: `translate(${toX}px, ${toY}px) translate(-50%, -50%) rotate(${rot}deg) scale(.8)`, opacity: 1, offset: 0.8 },
          { transform: `translate(${toX}px, ${toY}px) translate(-50%, -50%) rotate(${rot}deg) scale(.7)`, opacity: 0, offset: 1 },
        ], { duration: T.flightMs + T.holdMs, delay: i * T.staggerMs, fill: 'both', easing: 'ease-out' });
        return a.finished.catch(() => {}).then(() => { s.remove(); live = live.filter(x => x !== s); });
      });
      return Promise.all(slips).then(() => {});
    },
    pending: () => live.length,
    dispose() { for (const s of live) s.remove(); live = []; },
  };
}
