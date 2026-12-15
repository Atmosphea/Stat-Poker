// @ts-check
/**
 * The How-to modal: where to find this game's save on your system. Built on the kit's modal
 * (kit/tutorial/modal.js: inert page, focus held, Tab trapped) and paper-slip look; the platform
 * tab is picked by kit/tutorial/platform.js.
 */
import { hold, trapTab, modalHost, focusables } from '../kit/tutorial/modal.js';
import { browserPlatform } from '../kit/tutorial/platform.js';
import { h, newId } from './dom.js';
import { emit } from '../kit/bus.js';

const PLATFORMS = /** @type {const} */ ([['windows', 'Windows'], ['mac', 'macOS'], ['linux', 'Linux']]);

/**
 * @param {{id: string, name: string, howToFind: Record<string, string>}} adapter
 * @param {HTMLElement|null} [opener] focus returns here
 */
export function openHowTo(adapter, opener = null) {
  const titleId = newId('howto');
  const start = browserPlatform();
  const layer = h('div', { class: 'vc-howto-layer vc-modal-root vc-keep-alive' });
  const box = h('div', { class: 'vc-howto vc-paper-slip sp-howto', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, tabindex: '-1' });
  const tabs = h('div', { class: 'vc-tabs', role: 'tablist', 'aria-label': 'Your system' });
  const panels = h('div');
  /** @type {HTMLElement[]} */ const tabEls = [];
  /** @type {HTMLElement[]} */ const panelEls = [];
  const select = (/** @type {number} */ i, focus = false) => {
    tabEls.forEach((t, k) => { t.setAttribute('aria-selected', String(k === i)); t.tabIndex = k === i ? 0 : -1; panelEls[k].hidden = k !== i; });
    if (focus) tabEls[i].focus();
  };
  PLATFORMS.forEach(([id, label], i) => {
    const pid = newId('panel'), tid = newId('tab');
    const text = adapter.howToFind?.[id] ?? 'Look in the game\'s save folder.';
    const copy = h('button', { type: 'button', class: 'vc-copy', text: 'Copy' });
    copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(text); copy.textContent = 'Copied'; } catch { copy.textContent = 'Select and copy it'; } });
    const panel = h('div', { class: 'vc-tabpanel', role: 'tabpanel', id: pid, 'aria-labelledby': tid }, h('div', { class: 'vc-path-row' }, h('div', { class: 'vc-path' }, h('code', { text }), copy)));
    const tab = h('button', { type: 'button', class: 'vc-tab', role: 'tab', id: tid, 'aria-controls': pid, text: label });
    tab.addEventListener('click', () => select(i));
    tab.addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (d) { e.preventDefault(); e.stopPropagation(); select((i + d + 3) % 3, true); }
    });
    tabs.append(tab); panels.append(panel); tabEls.push(tab); panelEls.push(panel);
  });
  const close = h('button', { type: 'button', class: 'vc-howto-close', 'aria-label': 'Close', text: '×' });
  box.append(h('h2', { id: titleId, text: `Find your ${adapter.name} save` }), tabs, panels,
    h('p', { class: 'vc-howto-steam', text: 'The file is read in your browser. It is never uploaded; only the numbers you pick to play with leave it.' }),
    h('div', { class: 'vc-howto-foot' }, h('span'), close));
  layer.append(box);
  modalHost().append(layer);
  const release = hold(layer);
  select(PLATFORMS.findIndex(p => p[0] === start));
  const end = () => {
    layer.remove(); release(); document.removeEventListener('keydown', onKey, true);
    (opener ?? document.body).focus?.();
    emit('b1:view', { view: 'howto-closed' });
  };
  /** @param {KeyboardEvent} e */
  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(); return; }
    trapTab(e, box, box);
  }
  document.addEventListener('keydown', onKey, true);
  layer.addEventListener('click', e => { if (e.target === layer) end(); });
  close.addEventListener('click', end);
  const first = focusables(box).find(el => el.getAttribute('aria-selected') === 'true') ?? close;
  first.focus();
  emit('b1:view', { view: 'howto' });
  return { close: end, el: box };
}
