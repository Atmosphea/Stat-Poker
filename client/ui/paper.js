// @ts-check
/**
 * A paper prompt: a parchment panel in #float built from the kit's paper-slip look (kit/tutorial
 * tutorial.css) and burned away with the kit's burn-away (kit/surfaces/burn-away.js).
 */
import { burnAway } from '../kit/surfaces/burn-away.js';
import { h, newId, focusSoon, reducedMotion } from './dom.js';
import { emit } from '../kit/bus.js';

/**
 * A printed, inert copy of the sheet for the burn (the kit's unfold `face`, without the unfold).
 * @param {HTMLElement} src @param {{w: number, h: number}} rect
 */
function face(src, rect) {
  const wrap = h('div', { class: 'vc-unfold-face' });
  const c = /** @type {HTMLElement} */ (src.cloneNode(true));
  for (const el of [c, ...c.querySelectorAll('[id]')]) { if (el.id) { el.setAttribute('data-vc-id', el.id); el.removeAttribute('id'); } }
  for (const a of ['role', 'aria-modal', 'aria-labelledby', 'aria-live', 'hidden']) c.removeAttribute(a);
  for (const el of c.querySelectorAll('[for], [name], [form], [aria-describedby]')) for (const a of ['for', 'name', 'form', 'aria-describedby']) el.removeAttribute(a);
  c.classList.add('vc-face-copy');
  c.style.animation = 'none';
  Object.assign(c.style, { position: 'absolute', left: '0px', top: '0px', width: rect.w + 'px', height: rect.h + 'px', maxHeight: 'none', margin: '0', transform: 'none', boxShadow: 'none', opacity: '1' });
  c.inert = true;
  wrap.append(c);
  return wrap;
}

/**
 * @param {HTMLElement} host   #float
 * @param {{view: string, title: string, cls?: string, labelledBy?: string}} o
 */
export function createPaper(host, o) {
  const titleId = newId('title');
  const layer = h('div', { class: 'sp-layer', dataset: { view: o.view } });
  const sheet = h('section', { class: `sp-paper vc-paper-slip ${o.cls ?? ''}`, role: 'dialog', 'aria-labelledby': titleId, 'aria-modal': 'false', tabindex: '-1' });
  const title = h('h2', { id: titleId, text: o.title });
  sheet.append(title);
  layer.append(sheet);
  host.append(layer);
  emit('b1:view', { view: o.view });
  let gone = false;
  return {
    layer, sheet, title, titleId,
    /** Put focus on the first field (or the sheet). @param {HTMLElement|null} [el] */
    focus(el) { focusSoon(el ?? sheet.querySelector('input, select, button') ?? sheet); },
    /** Take it away at once. */
    close() { if (gone) return; gone = true; layer.remove(); },
    /**
     * Burn the paper away, then remove it (the kit's burn-away). Resolves when it is gone.
     * @param {{x: number, y: number}|null} [from] where the click was
     * @returns {Promise<void>}
     */
    burn(from = null) {
      if (gone) return Promise.resolve();
      gone = true;
      const box = sheet.getBoundingClientRect();
      const f = (/** @type {HTMLElement} */ src, /** @type {{w: number, h: number}} */ rect) => face(src, rect);
      // the kit lays the copy where the sheet was (offsetLeft/Top inside its offset parent)
      layer.style.pointerEvents = 'none';
      const run = burnAway({ host, sheet, face: /** @type {any} */ (f), from, seed: o.view, reduced: reducedMotion(), dim: '#0000' });
      void box;
      layer.style.visibility = 'hidden';
      return run.done.then(() => { layer.remove(); });
    },
  };
}
