// @ts-check
/**
 * WP-02 wave 2b row 12: Valheim item icons on the stat sheet and the card. The icons are the Valheim
 * build's own atlas (shared/ports/valheim/vendor/icons: one 96 px cell per token). A stat whose label is
 * an item's name (the collection rows) gets that item's icon in front of its label; other stats get none.
 * Loaded lazily and only when the table plays Valheim, so no other game pays for the 1.4 MB atlas.
 */
import { iconFor, itemIndex } from '../../shared/ports/valheim/vendor/icons/lookup.js';

/** @type {Promise<{byName: Map<string, {x: number, y: number}>, cols: number, rows: number, url: string}>|null} */
let loading = null;
/** @type {{byName: Map<string, {x: number, y: number}>, cols: number, rows: number, url: string}|null} */
let ready = null;

export function loadIcons() {
  loading ??= Promise.all([
    import('../../shared/ports/valheim/vendor/catalog.json'),
    import('../../shared/ports/valheim/vendor/icons/icon-map.json'),
    import('../../shared/ports/valheim/vendor/icons/atlas.webp?url'),
  ]).then(([cat, map, atlas]) => {
    const catalog = /** @type {any} */ (cat).default ?? cat, m = /** @type {any} */ (map).default ?? map;
    const idx = itemIndex(catalog);
    const byName = new Map();
    for (const c of catalog.catalog) for (const i of c.items) {
      const e = iconFor(idx.get(i.id), m.icons);
      if ('cell' in e && i.name) byName.set(String(i.name).toLowerCase(), { x: (e.cell % m.cols) / (m.cols - 1) * 100, y: Math.floor(e.cell / m.cols) / (m.rows - 1) * 100 });
    }
    ready = { byName, cols: m.cols, rows: m.rows, url: /** @type {any} */ (atlas).default ?? atlas };
    return ready;
  });
  return loading;
}

/**
 * Put an item icon at the front of `row` when `label` names a Valheim item (now, or as soon as the atlas has loaded).
 * @param {HTMLElement} row @param {string} label @param {string} game
 */
export function decorateIcon(row, label, game) {
  if (game !== 'valheim' || !label) return;
  const put = (/** @type {NonNullable<typeof ready>} */ R) => {
    const c = R.byName.get(label.toLowerCase());
    if (!c || row.querySelector('.sp-ico')) return;
    const el = document.createElement('span');
    el.className = 'sp-ico'; el.setAttribute('aria-hidden', 'true');
    el.style.backgroundImage = `url("${R.url}")`;
    el.style.backgroundSize = `${R.cols * 100}% ${R.rows * 100}%`;
    el.style.backgroundPosition = `${c.x}% ${c.y}%`;
    const host = /** @type {HTMLElement} */ (row.firstElementChild ?? row);
    host.style.display = 'inline-flex'; host.style.alignItems = 'center';
    host.prepend(el);
  };
  if (ready) put(ready); else void loadIcons().then(put).catch(e => { console.warn('[icons]', e); });
}
