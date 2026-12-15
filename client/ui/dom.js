// @ts-check
/** Tiny DOM helpers for lane B1's prompts. */

/**
 * @param {string} tag
 * @param {Record<string, any>|null} [attrs]  class, text, on<Event>, dataset, aria-*, any attribute; `true` = bare attribute
 * @param {...(Node|string|null|undefined|false)} kids
 * @returns {any}
 */
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'value') /** @type {any} */ (el).value = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const kid of kids) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
  return el;
}

let uid = 0;
/** A unique id for aria wiring. @param {string} p */
export const newId = p => `sp-${p}-${++uid}`;

/** Say something to screen readers (the page's live region, index.html #sp-live). @param {string} text */
export function announce(text) {
  const live = document.getElementById('sp-live');
  if (!live) return;
  live.textContent = '';
  // a change of text is what gets read; clear first so a repeat is read too
  setTimeout(() => { live.textContent = text; }, 30);
}

/** @param {HTMLElement} el focus without scrolling the page */
export const focusSoon = el => setTimeout(() => { try { el.focus({ preventScroll: true }); } catch { /* gone */ } }, 0);

/** @returns {boolean} the visitor asked for less motion */
export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * WP-03 I-15: centre `el` inside its own scroll box WITHOUT scrolling any ancestor (scrollIntoView moved the whole
 * page, even with overflow:hidden, leaving a black band under the scene).
 * @param {HTMLElement} box @param {HTMLElement} el @param {boolean} [smooth]
 */
export function centreIn(box, el, smooth = false) {
  const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
  const top = box.scrollTop + (r.top - b.top) - (box.clientHeight - r.height) / 2;
  box.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' });
}
