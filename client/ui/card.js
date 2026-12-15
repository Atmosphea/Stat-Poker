// @ts-check
/**
 * Your card (table.md "Your card"; WP-01 round 1 items 3–13): a parchment card at the bottom of the
 * screen. Only the bottom 5 % of the screen raises it (any x, every breakpoint); it stays up while the
 * pointer is on it and drops when the pointer leaves. Header: your picks count, a Hide zeros toggle and
 * "Pick for me". Filter bar: Hide zeros, Highest → lowest, Picked before. Stats are grouped by unit
 * (Level, Hours, Meters, Eaten, Built, Crafted, then plain numbers). A click adds a pick, a double-click
 * removes it; picked stats have a green background; removed ones keep a green outline.
 * It only ever shows your own data (`store.you`, or the sheet you have just filled in).
 */
import { decorateIcon } from './icons.js';
import { h, newId, announce, reducedMotion, centreIn } from './dom.js';
import { formatValue } from './pure.js';
import { arrange, togglePick, pickForMe, removedPicks } from './cardlogic.js';
import { emit, on } from '../kit/bus.js';
import { clock } from '../kit/util/clock.js';
import B1 from '../config/b1.js';
import UI from '../config/ui.js';
import { anchors } from '../../shared/layout.js';
import { fitCard } from './cardlogic.js';

const load = (/** @type {string} */ k) => { try { return new Set(JSON.parse(localStorage.getItem(k) ?? '[]')); } catch { return new Set(); } };
const save = (/** @type {string} */ k, /** @type {Set<string>} */ s) => { try { localStorage.setItem(k, JSON.stringify([...s])); } catch { /* blocked */ } };

/**
 * @param {{host: HTMLElement, store: any, stage?: any, canEdit?: () => boolean, onPicks?: (ids: string[]) => void, blocked?: () => boolean}} ctx
 */
export function createCard(ctx) {
  const C = B1.card, K = UI.card;
  const store = ctx.store;
  const bodyId = newId('card');
  const tab = h('button', { type: 'button', class: 'sp-card-tab', 'aria-expanded': 'false', 'aria-controls': bodyId },
    h('span', { text: 'Your card' }), h('small', { class: 'sp-card-hint' }));
  const hideZerosHead = h('button', { type: 'button', class: 'sp-card-toggle sp-head-zeros', 'aria-pressed': 'false', text: 'Hide zeros' });
  const pickBtn = h('button', { type: 'button', class: 'sp-card-toggle sp-pick-me', text: 'Pick for me' });
  const head = h('div', { class: 'sp-card-head' }, tab, hideZerosHead, pickBtn);
  const fHide = h('button', { type: 'button', class: 'sp-card-filter', 'data-f': 'hideZeros', 'aria-pressed': 'false', text: 'Hide zeros' });
  const fHigh = h('button', { type: 'button', class: 'sp-card-filter', 'data-f': 'highFirst', 'aria-pressed': 'true', text: 'Highest → lowest' });
  const fBefore = h('button', { type: 'button', class: 'sp-card-filter', 'data-f': 'pickedBefore', 'aria-pressed': 'false', text: 'Picked before' });
  const filters = h('div', { class: 'sp-card-filters', role: 'group', 'aria-label': 'Card filters' }, fHide, fHigh, fBefore); // item 6: header toggle; item 7: also in the filter bar (same state)
  const note = h('p', { class: 'sp-card-note sp-soft', 'aria-live': 'polite' });
  const body = h('div', { class: 'sp-card-body', id: bodyId, tabindex: '0', role: 'region', 'aria-label': 'Your stat sheet' });
  const el = h('section', { class: 'sp-card', 'aria-label': 'Your card' }, head, filters, note, body);
  el.style.setProperty('--sp-raise-ms', C.raiseMs + 'ms');
  el.style.setProperty('--sp-drop-ms', C.dropMs + 'ms');
  el.style.setProperty('--sp-peek', Math.round(K.peekShare * 100) + 'vh');
  el.style.setProperty('--sp-card-h', Math.round(K.heightShare * 100) + 'vh');
  el.style.setProperty('--sp-card-w', K.widthPx + 'px');
  ctx.host.append(el);

  const flt = { hideZeros: false, highFirst: true, pickedBefore: false };
  let up = false, pinned = false, built = false, busy = false, fromCode = false;
  /** @type {{adapter: string|null, stats: any[], picks: string[]} | null} */ let local = null;
  /** @type {string[]} */ let picks = [];
  /** @type {Map<string, HTMLElement>} */ const rows = new Map();
  let adapter = '';
  /** @type {Set<string>} */ let before = new Set();

  const data = () => { const y = store.you; return y?.stats?.length ? y : local ?? y; };
  const max = () => store.snap?.picks ?? 5;
  const stats = () => /** @type {any[]} */ (data()?.stats ?? []);
  const editable = () => (ctx.canEdit ? ctx.canEdit() : true);

  /** a different save/adapter: load what this player picked before */
  function syncBefore() {
    const a = data()?.adapter ?? '';
    if (a !== adapter) { adapter = a; before = load(UI.storage.pickedBefore + a); }
    for (const id of picks) before.add(id);
    if (adapter) save(UI.storage.pickedBefore + adapter, before);
  }

  /** WP-01 item 5: where your coin towers are on screen (a box in pixels), or null */
  function coinBox() {
    try {
      const sn = store.snap, you = store.seat;
      if (!ctx.stage?.project || !sn || you == null) return null;
      const A = anchors(sn.n, you, you);
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const t of A.towers) for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) for (const z of [0, 5]) {
        const p = ctx.stage.project(t.x + dx * t.r, t.y + dy * t.r, z);
        x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
      }
      return Number.isFinite(x0) && x1 > x0 ? { x0, y0, x1, y1 } : null;
    } catch { return null; }
  }
  /** size and place the card so it never covers the coins */
  function fit() {
    const f = fitCard({ w: innerWidth, h: innerHeight }, coinBox(), { maxW: K.widthPx, hShare: K.heightShare, minHShare: K.minHeightShare, pad: K.coinPadPx });
    el.style.setProperty('--sp-card-h', f.h + 'px'); el.style.setProperty('--sp-card-w', f.w + 'px');
    el.style.left = f.cx + 'px';
  }
  const setUp = (/** @type {boolean} */ v) => {
    if (v && ctx.blocked?.()) v = false;
    if (v === up) return;
    if (v) fit();
    up = v; el.classList.toggle('sp-up', up); tab.setAttribute('aria-expanded', String(up));
    if (up) { build(); showDrawn(); }
    emit(up ? 'card:up' : 'card:down', {});
  };

  function hint() {
    const d = data();
    const n = d?.stats?.length ?? 0;
    /** @type {HTMLElement} */ (tab.querySelector('.sp-card-hint')).textContent = n ? `${picks.length} of ${max()} picked · ${n} stats` : 'Load a save to fill it in';
  }

  /** the card's contents: rebuilt when the data or a filter changes */
  function build() {
    const d = data();
    syncBefore();
    const keep = store.snap?.drawn?.id ?? '';
    const key = d ? `${d.stats?.length}:${JSON.stringify(flt)}:${[...before].length}:${keep}` : '';
    if (built === /** @type {any} */ (key)) { paint(); return; }
    built = /** @type {any} */ (key);
    body.replaceChildren(); rows.clear();
    if (!d?.stats?.length) { body.append(h('p', { class: 'sp-soft', text: 'Your card fills in when you load your save.' })); return; }
    const groups = arrange(stats(), { ...flt, before, keep });
    if (!groups.length) { body.append(h('p', { class: 'sp-soft', text: flt.pickedBefore ? 'Nothing picked before yet.' : 'No stats to show.' })); return; }
    let gi = 0;
    // a group at a time, so a 5,000-stat card never holds the page
    const next = () => {
      if (gi >= groups.length || built !== /** @type {any} */ (key)) return;
      const { name, stats: list } = groups[gi++];
      const sec = h('div', { class: 'sp-card-section', dataset: { group: name } }, h('div', { class: 'sp-card-group', text: name }));
      const frag = document.createDocumentFragment();
      for (const s of list) frag.append(row(s));
      sec.append(frag); body.append(sec);
      paint();
      clock.after(0, next);
    };
    next();
  }
  /**
   * WP-09 item 136 (the owner): on opening the card it scrolls to the drawn stat (your own number on it), flashes that row
   * green twice, then keeps a green outline on it. The rows come in a group at a time, so it waits for the row (≤ 1.5 s).
   */
  let drawnTry = 0;
  function showDrawn(tries = 0) {
    const id = store.snap?.drawn?.id ?? '';
    if (!id || !up) return;
    const my = ++drawnTry;
    const r = rows.get(id);
    if (!r) { if (tries < 30) clock.after(50, () => { if (my === drawnTry) showDrawn(tries + 1); }); return; }
    centreIn(body, r, !reducedMotion());
    r.classList.remove('sp-drawn-flash'); void r.offsetWidth; r.classList.add('sp-drawn-flash');
    clock.after(1300, () => r.classList.remove('sp-drawn-flash'));
  }
  /** @param {any} s */
  function row(s) {
    const r = h('div', { class: 'sp-card-row', dataset: { id: s.id }, role: 'button', tabindex: '-1', 'aria-pressed': 'false' }, h('span', { text: s.label }), h('span', { class: 'sp-v', text: formatValue(s.value, s.unit) }));
    decorateIcon(r, s.label, store.snap?.game ?? '');
    rows.set(s.id, r);
    return r;
  }
  /** green background on picks, green outline on removed ones, the drawn stat's glow */
  function paint() {
    const gone = removedPicks(before, picks), now = new Set(picks);
    const drawn = store.snap?.drawn?.id ?? '';
    for (const [id, r] of rows) {
      const p = now.has(id);
      r.classList.toggle('sp-picked', p);
      r.classList.toggle('sp-was', !p && gone.has(id));
      r.classList.toggle('sp-drawn', id === drawn);
      r.setAttribute('aria-pressed', String(p));
    }
    hint();
  }

  /** @param {string[]} next @param {boolean} [send] */
  function setPicks(next, send = true) {
    picks = next;
    syncBefore(); paint();
    if (send && next.length === max()) ctx.onPicks?.(next.slice());
  }

  // click adds, double-click removes
  /** @param {Event} e @param {'add'|'remove'} how */
  function onRow(e, how) {
    const r = /** @type {HTMLElement|null} */ ((/** @type {any} */ (e.target))?.closest?.('.sp-card-row'));
    if (!r || busy) return;
    if (!editable()) { note.textContent = 'Picks are locked until the next hand.'; return; }
    const res = togglePick(picks, /** @type {string} */ (r.dataset.id), max(), how);
    if (res.full) { note.textContent = `You already have ${max()} picks. Double-click one to remove it first.`; announce(note.textContent ?? ''); return; }
    if (!res.changed) return;
    note.textContent = res.picks.length < max() ? `${res.picks.length} of ${max()} picked: ${max() - res.picks.length} to go.` : '';
    if (how === 'remove') before.add(/** @type {string} */ (r.dataset.id)); // a removed pick keeps its green outline (item 10)
    setPicks(res.picks);
  }
  body.addEventListener('click', e => onRow(e, 'add'));
  body.addEventListener('dblclick', e => onRow(e, 'remove'));
  body.addEventListener('keydown', e => {
    const r = /** @type {HTMLElement|null} */ ((/** @type {any} */ (e.target))?.closest?.('.sp-card-row'));
    if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onRow(e, r.classList.contains('sp-picked') ? 'remove' : 'add'); }
  });

  // filters
  /** @param {HTMLElement} btn @param {'hideZeros'|'highFirst'|'pickedBefore'} key */
  const bindFilter = (btn, key) => btn.addEventListener('click', () => { flt[key] = !flt[key]; syncFilters(); built = false; if (up) build(); });
  function syncFilters() {
    for (const [btn, key] of /** @type {const} */ ([[fHide, 'hideZeros'], [fHigh, 'highFirst'], [fBefore, 'pickedBefore']])) btn.setAttribute('aria-pressed', String(flt[key]));
    hideZerosHead.setAttribute('aria-pressed', String(flt.hideZeros));
  }
  bindFilter(fHigh, 'highFirst'); bindFilter(fBefore, 'pickedBefore'); bindFilter(hideZerosHead, 'hideZeros'); bindFilter(fHide, 'hideZeros');

  // Pick for me: the card scrolls through rows, then lands on each pick in turn
  pickBtn.addEventListener('click', () => { void pickRandom(); });
  async function pickRandom() {
    if (busy || !data()?.stats?.length) return;
    if (document.body.classList.contains('sp-paper-open')) return; // fix wave 3 item 3: the open pick sheet has its own Pick for me
    if (!editable()) { note.textContent = 'Picks are locked until the next hand.'; return; }
    busy = true; pickBtn.disabled = true;
    setUp(true); pinned = true;
    const ids = pickForMe(stats(), max(), Math.random);
    picks = []; paint();
    const wait = (/** @type {number} */ ms) => new Promise(r => clock.after(reducedMotion() ? 0 : ms, () => r(undefined)));
    // make sure every stat is in view: clear filters that would hide a landing
    if (flt.pickedBefore || flt.hideZeros) { flt.pickedBefore = false; flt.hideZeros = false; syncFilters(); built = false; build(); await wait(120); }
    const all = [...rows.values()];
    for (const id of ids) {
      // flicker past a few rows first, then settle on the pick
      for (let i = 0; i < UI.pickForMe.flickerRows && all.length; i++) {
        const r = all[Math.floor(Math.random() * all.length)];
        r.classList.add('sp-flicker'); centreIn(body, r);
        await wait(UI.pickForMe.scrollMs / UI.pickForMe.flickerRows / 2);
        r.classList.remove('sp-flicker');
      }
      const r = rows.get(id);
      if (r) { centreIn(body, r, !reducedMotion()); await wait(UI.pickForMe.scrollMs / 2); r.classList.add('sp-land'); }
      picks = [...picks, id]; syncBefore(); paint();
      await wait(UI.pickForMe.landMs);
      r?.classList.remove('sp-land');
    }
    busy = false; pickBtn.disabled = false; pinned = false;
    note.textContent = ''; announce(`Picked ${ids.length} stats for you`);
    ctx.onPicks?.(picks.slice());
    emit('b1:picked', { count: picks.length });
  }

  // raise and drop with the pointer: only the bottom 5 % of the screen raises it
  /** @param {PointerEvent} e */
  const onMove = e => {
    if (pinned) return;
    if ((/** @type {HTMLElement|null} */ (e.target))?.closest?.('.sp-dock, .sp-pop-layer')) { if (up && !pinned) setUp(false); return; } // WP-03: the settings dock sits in the bottom strip; hovering it does not raise the card
    if (e.buttons) return; // orchestrator, per requests/b2.md 1: no raise/drop during a coin drag or fold hold
    const inZone = e.clientY >= innerHeight * (1 - K.hoverShare);
    const r = el.getBoundingClientRect();
    const inCard = up && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= innerHeight;
    // WP-03 pass 3: focus inside the card keeps it up only when the keyboard put it there; a leftover focus after a mouse click never raises it from the pointer's own moves
    const focusIn = lastInput === 'key' && el.contains(document.activeElement) && document.activeElement !== document.body && /** @type {HTMLElement} */ (document.activeElement)?.matches?.(':focus-visible');
    setUp(inZone || inCard || !!focusIn);
  };
  /** what the last input was: the keyboard (Tab into the card) or the pointer */
  let lastInput = 'pointer';
  const onKey = () => { lastInput = 'key'; }, onPtr = () => { lastInput = 'pointer'; };
  window.addEventListener('keydown', onKey, true); window.addEventListener('pointerdown', onPtr, true);
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('resize', fit);
  tab.addEventListener('click', () => { pinned = !pinned; setUp(pinned || up); if (!pinned) setUp(false); });
  el.addEventListener('focusin', () => { if (el.matches(':focus-within') && document.activeElement?.matches(':focus-visible')) setUp(true); });
  el.addEventListener('keydown', e => { if (e.key === 'Escape' && up) { pinned = false; setUp(false); tab.focus(); } });
  const offs = [
    on('net:you', () => { local = null; if (store.you?.picks?.length) picks = store.you.picks.slice(); syncBefore(); hint(); built = false; if (up) build(); }),
    on('net:snap', () => { hint(); if (up) paint(); else if (!refit) refit = /** @type {any} */ (setTimeout(() => { refit = 0; if (!up) fit(); }, 400)); if (ctx.blocked?.() && up) setUp(false); }),
    on('game:draw', () => { if (up) paint(); }),
  ];
  if (store.you?.picks?.length) picks = store.you.picks.slice();
  hint();
  // WP-04 C6/C7: ONE place, bottom-left, from the first frame (not only once raised), and never over your coins even as a peek
  let refit = 0;
  fit();

  return {
    el,
    /** the sheet you have just filled in, shown until the server's echo arrives */
    setLocal(/** @type {any} */ d) { local = d; if (d?.picks) picks = d.picks.slice(); syncBefore(); hint(); built = false; if (up) build(); },
    /** WP-01 item 12: picks pre-filled from last hand's (nothing is sent: the server already holds them) */
    prefill(/** @type {string[]} */ ids) { picks = ids.slice(); syncBefore(); paint(); },
    picks: () => picks.slice(),
    setPicks,
    fit, coinBox, rect: () => el.getBoundingClientRect(),
    /** WP-04 C2: only the tour (or a test, with {force}) raises the card from code; the show never does (it used to pop up at every draw in Seek mode and sit over your turn) */
    raise(/** @type {{force?: boolean}} */ o) { if (o?.force || document.body.classList.contains('vc-tour-open')) { fromCode = true; setUp(true); } },
    drop(/** @type {{force?: boolean}} */ o) { if (o?.force || fromCode) { fromCode = false; pinned = false; setUp(false); } },
    isUp: () => up,
    highlightedId: () => store.snap?.drawn?.id ?? '',
    /** tests: the ids of the rows with each class */
    marks: () => ({ picked: [...rows].filter(([, r]) => r.classList.contains('sp-picked')).map(([i]) => i), was: [...rows].filter(([, r]) => r.classList.contains('sp-was')).map(([i]) => i) }),
    destroy() { clearTimeout(refit); window.removeEventListener('keydown', onKey, true); window.removeEventListener('pointerdown', onPtr, true); window.removeEventListener('pointermove', onMove); window.removeEventListener('resize', fit); for (const o of offs) o(); el.remove(); },
  };
}
