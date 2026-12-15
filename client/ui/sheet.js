// @ts-check
/**
 * Loading a save and picking from it (b1-before.md items 5 and 6).
 *
 *   mountLoad   a paper prompt naming the game: a drop zone, a file picker limited to the adapter's
 *               extensions (all files for Stardew) and a How-to button. The save is read in A3's Web
 *               Worker; errors are said in plain words and you try again.
 *   mountSheet  the full-size stat sheet with the big prompt and the counter, groups as collapsible
 *               sections, a search box, rows you mark green with an ink tick. Done is enabled at
 *               exactly N and slides the sheet down into your card, sending `stats`, then `picks`.
 */
import { decorateIcon } from './icons.js';
import Ports from '../../shared/ports/index.js';
import { h, newId, announce, reducedMotion, centreIn } from './dom.js';
import { createPaper } from './paper.js';
import { openHowTo } from './howto.js';
import { readSave } from './loader.js';
import { acceptFor, searchStats, formatValue } from './pure.js';
import { pickForMe } from './cardlogic.js';
import UIcfg from '../config/ui.js';
import { emit } from '../kit/bus.js';
import { clock } from '../kit/util/clock.js';
import B1 from '../config/b1.js';

/**
 * @typedef {{adapter: string, playerName?: string, groups: {id: string, label: string}[], stats: {id: string, group: string, label: string, value: number, unit: string}[]}} Pending
 */

/**
 * WP-03 I-6: the sheet countdown is visible. While other players have picked and the table is waiting for you,
 * a line says how long is left before the hand starts without you. Returns a stop function.
 * @param {any} store @param {HTMLElement} el
 */
function showSheetTimer(store, el) {
  let dead = false;
  const tick = () => {
    if (dead) return;
    const c = store.snap?.countdown, st = store.snap?.state, N = store.snap?.picks ?? 5;
    const mine = (c?.who ?? []).includes(store.seat);
    // fix wave 3 item 3: a late joiner picking while a hand is on is told they join the next one; while the ante step
    // waits for them, how long it waits
    if (['hand', 'countdown', 'tally'].includes(st)) el.textContent = `A hand is being played. You'll join the next hand: pick your ${N}, then press Ante up on your mat.`;
    else if (st === 'anteUp' && c?.hold === 'join' && mine) {
      const n = Math.max(0, Math.ceil((c.endsAt - Date.now()) / 1000));
      el.textContent = `The table is waiting for you: pick your ${N} and you can ante up for the next hand (${n}s).`;
    } else if (st === 'sheet' && c) {
      const n = Math.max(0, Math.ceil((c.endsAt - Date.now()) / 1000));
      el.textContent = n > 0 ? `The others have picked. The hand starts without whoever is not ready in ${n} second${n === 1 ? '' : 's'}.` : 'Time is up: the hand starts without anyone who has not picked.';
    } else el.textContent = '';
    clock.after(400, tick);
  };
  tick();
  return () => { dead = true; };
}

/**
 * @param {{host: HTMLElement, store: any, onLoaded: (p: Pending) => void}} ctx
 */
export function mountLoad(ctx) {
  const gameId = ctx.store.snap.game;
  const adapter = Ports.get(gameId);
  const name = adapter?.name ?? gameId;
  const p = createPaper(ctx.host, { view: 'load', title: `Load your ${name} save` });
  const accept = acceptFor(adapter);
  const input = h('input', { type: 'file', id: newId('file'), class: 'sp-visually-hidden', accept: accept || undefined, 'aria-label': `${name} save file` });
  const choose = h('button', { type: 'button', class: 'primary', text: 'Choose a file' });
  const how = h('button', { type: 'button', text: 'How to find it' });
  const status = h('p', { class: 'sp-working', 'aria-live': 'polite' });
  const err = h('p', { class: 'sp-error', role: 'alert' });
  const timer = h('p', { class: 'sp-sheet-timer', role: 'timer' });
  const stopTimer = showSheetTimer(ctx.store, timer);
  const drop = h('div', { class: 'sp-drop' }, h('div', {}, h('p', { text: 'Drop your save file here' }), h('div', { class: 'sp-row', style: 'justify-content:center' }, choose, how)));
  p.sheet.append(
    h('p', { text: `Everyone at this table plays ${name}. Load your own save and pick the stats you think you will win at.` }),
    h('p', { class: 'sp-soft', text: 'The file is read in your browser and never uploaded. The stat numbers read from it are sent to the table.' }),
    ...(ctx.store.snap.hand > 0 ? [h('p', { class: 'sp-late-join', text: 'Load your save to join the next hand. You are not counted in until you have picked your stats.' })] : []),
    timer, drop, input, status, err);
  if (adapter?.status === 'experimental') p.sheet.append(h('p', { class: 'sp-soft', text: 'This reader is experimental and may not understand every save.' }));
  let busy = false;
  /** @param {File|undefined} file */
  async function take(file) {
    if (busy || !file) return;
    busy = true; err.textContent = ''; status.textContent = 'Reading your save…'; choose.disabled = true;
    const r = await readSave(file, gameId);
    busy = false; choose.disabled = false; status.textContent = '';
    input.value = '';
    emit('b1:load', r.ok ? { ok: true, count: r.result.stats.length } : { ok: false, error: r.error });
    if (!r.ok) { err.textContent = r.error; announce(r.error); choose.focus(); return; }
    ctx.onLoaded({ adapter: gameId, playerName: r.result.playerName, groups: r.result.groups ?? [], stats: r.result.stats });
  }
  choose.addEventListener('click', () => input.click());
  input.addEventListener('change', () => take(input.files?.[0]));
  how.addEventListener('click', () => { if (adapter) openHowTo(adapter, how); });
  for (const t of ['dragenter', 'dragover']) drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('sp-over'); });
  for (const t of ['dragleave', 'dragend']) drop.addEventListener(t, () => drop.classList.remove('sp-over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('sp-over'); void take(/** @type {DragEvent} */ (e).dataTransfer?.files?.[0]); });
  // a file dropped anywhere on the page is not opened by the browser
  const stray = (/** @type {Event} */ e) => { if (!p.layer.contains(/** @type {Node} */ (e.target))) e.preventDefault(); };
  window.addEventListener('dragover', stray); window.addEventListener('drop', stray);
  p.focus(choose);
  return { destroy() { stopTimer(); window.removeEventListener('dragover', stray); window.removeEventListener('drop', stray); p.close(); }, update() {}, take };
}

/**
 * @param {{host: HTMLElement, store: any, pending: Pending, onDone: (picks: string[]) => void}} ctx
 */
export function mountSheet(ctx) {
  const N = ctx.store.snap.picks;
  const { stats, groups } = ctx.pending;
  const p = createPaper(ctx.host, { view: 'sheet', title: `Pick the ${N} things you think you'll win at. They go in the draw pile.`, cls: 'sp-sheet' });
  const picked = new Set(/** @type {string[]} */ ([]));
  const counter = h('span', { class: 'sp-counter', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const search = h('input', { type: 'search', id: newId('search'), placeholder: 'Search your stats', 'aria-label': 'Search your stats', autocomplete: 'off', spellcheck: 'false' });
  const done = h('button', { type: 'button', class: 'primary', text: 'Done', disabled: true });
  const msg = h('p', { class: 'sp-error', role: 'alert' });
  const body = h('div', { class: 'sp-sheet-body', tabindex: '0', role: 'region', 'aria-label': 'Your stats' });
  const head = h('div', { class: 'sp-sheet-head' });
  p.title.after(head);
  // WP-02 wave 2b row 25: the save's player name is shown to its owner, here and nowhere else (it is never sent)
  if (ctx.pending.playerName) p.title.after(h('p', { class: 'sp-soft sp-save-owner', text: `Save of ${ctx.pending.playerName} (only you see this).` }));
  p.title.style.marginBottom = '4px';
  // WP-03 I-13 / item 13: "Pick for me" is on the sheet itself (the card's button sits under this paper)
  const pickMe = h('button', { type: 'button', class: 'sp-pick-me-sheet', text: 'Pick for me' });
  const timer = h('p', { class: 'sp-sheet-timer', role: 'timer' });
  const stopTimer = showSheetTimer(ctx.store, timer);
  head.append(h('div', { class: 'sp-row' }, h('div', { style: 'flex:1;min-width:200px' }, search), pickMe, counter, done), timer, msg);
  p.sheet.append(body);

  /** @type {Map<string, HTMLElement>} */ const buttons = new Map();        // rows of the grouped view (kept alive)
  /** @type {Map<string, HTMLElement>} */ const searchButtons = new Map();   // rows of the current search
  /** @type {HTMLElement|null} */ let groupsEl = null;                       // built once; swapped in and out, never rebuilt
  const byGroup = new Map(groups.map(g => [g.id, /** @type {typeof stats} */ ([])]));
  for (const s of stats) { if (!byGroup.has(s.group)) byGroup.set(s.group, []); /** @type {any} */ (byGroup.get(s.group)).push(s); }

  function updateCounter() {
    counter.textContent = `${picked.size} of ${N}`;
    counter.classList.toggle('sp-full', picked.size === N);
    done.disabled = picked.size !== N;
  }
  /** @param {typeof stats[number]} s */
  function rowFor(s, into) {
    const b = h('button', { type: 'button', class: 'sp-row-stat', 'aria-pressed': String(picked.has(s.id)), dataset: { id: s.id } },
      h('span', { text: s.label }), h('span', { class: 'sp-v', text: formatValue(s.value, s.unit) }));
    decorateIcon(b, s.label, ctx.store.snap?.game ?? '');
    b.addEventListener('click', () => toggle(s.id));
    (into ?? buttons).set(s.id, b);
    return h('li', {}, b);
  }
  /** @param {string} id */
  function toggle(id) {
    if (picked.has(id)) picked.delete(id);
    else {
      if (picked.size >= N) { msg.textContent = `You have picked ${N}. Unmark one to choose another.`; announce(msg.textContent); return; }
      picked.add(id);
    }
    msg.textContent = '';
    for (const m of [buttons, searchButtons]) m.get(id)?.setAttribute('aria-pressed', String(picked.has(id)));
    updateCounter();
  }

  /**
   * Draw rows in slices so a 5,000-stat save never holds the page for more than one slice.
   * @param {HTMLElement} ul @param {typeof stats} rows @param {number} cap
   */
  function fill(ul, rows, cap, into) {
    let at = 0;
    const slice = () => {
      const end = Math.min(rows.length, at + B1.sheet.chunkRows, cap);
      const frag = document.createDocumentFragment();
      for (; at < end; at++) frag.append(rowFor(rows[at], into));
      ul.append(frag);
      if (at < Math.min(rows.length, cap)) clock.after(0, slice);
      else if (rows.length > cap) {
        const more = h('button', { type: 'button', class: 'sp-more', text: `Show ${Math.min(cap, rows.length - at)} more of ${rows.length - at}` });
        more.addEventListener('click', () => { more.remove(); fill(ul, rows.slice(at), cap, into); });
        ul.append(h('li', { style: 'grid-column:1/-1' }, more));
      }
    };
    slice();
  }

  function renderGroups() {
    searchButtons.clear();
    if (groupsEl) { body.replaceChildren(groupsEl); return; }   // swapping a built subtree in is cheap; rebuilding 5,000 rows is not
    groupsEl = h('div', {});
    body.replaceChildren(groupsEl);
    for (const [gid, rows] of byGroup) {
      if (!rows.length) continue;
      const label = groups.find(g => g.id === gid)?.label ?? gid;
      const det = h('details', { class: 'sp-group', dataset: { group: gid } }, h('summary', {}, label, h('small', { text: `${rows.length} stats` })));
      const ul = h('ul', { class: 'sp-rows' });
      let filled = false;
      det.append(ul);
      det.addEventListener('toggle', () => { if (det.open && !filled) { filled = true; fill(ul, rows, rows.length, buttons); } });
      groupsEl.append(det);
    }
    if (byGroup.size === 1) { const only = /** @type {HTMLDetailsElement} */ (groupsEl.querySelector('details')); if (only) only.open = true; }
    // marks made while searching show when their group opens (rows are built from `picked`)
  }
  function renderSearch(q) {
    searchButtons.clear();
    const hits = searchStats(stats, q);
    const ul = h('ul', { class: 'sp-rows', 'aria-label': 'Search results' });
    body.replaceChildren(h('p', { class: 'sp-soft', text: hits.length ? `${hits.length} match${hits.length === 1 ? '' : 'es'}` : 'No stat matches that.', 'aria-live': 'polite' }), ul);
    fill(ul, hits, B1.sheet.searchMaxRows, searchButtons);
  }
  /** @type {any} */ let t = 0;
  search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { const q = search.value.trim(); if (q) renderSearch(q); else renderGroups(); }, 120); });
  renderGroups(); updateCounter();

  // Pick for me: the sheet flickers through rows, then lands on each pick in turn with a green tick
  let rolling = false;
  pickMe.addEventListener('click', async () => {
    if (rolling || sliding) return; // fix wave 3 item 3: clicks while it rolls are ignored (a double-click restarted it at 0)
    rolling = true; pickMe.disabled = true; done.disabled = true; msg.textContent = '';
    pickMe.setAttribute('aria-busy', 'true'); pickMe.textContent = 'Picking…';
    search.value = ''; renderGroups();
    for (const id of [...picked]) toggle(id);
    const ids = pickForMe(stats, N, Math.random);
    const wait = (/** @type {number} */ ms) => new Promise(r => clock.after(reducedMotion() ? 0 : ms, () => r(undefined)));
    const rowOf = async (/** @type {string} */ id) => {
      const s = stats.find(x => x.id === id);
      const det = /** @type {HTMLDetailsElement|null} */ (groupsEl?.querySelector(`details[data-group="${CSS.escape(s?.group ?? '')}"]`) ?? null);
      if (det && !det.open) det.open = true;
      for (let i = 0; i < 40; i++) { const b = buttons.get(id); if (b) return b; await wait(30); }
      return null;
    };
    for (const id of ids) {
      const b = await rowOf(id);
      if (b) {
        centreIn(body, b);
        b.classList.add('sp-flicker'); await wait(UIcfg.pickForMe.scrollMs / 2); b.classList.remove('sp-flicker');
        b.classList.add('sp-land');
      }
      toggle(id);
      await wait(UIcfg.pickForMe.landMs);
      b?.classList.remove('sp-land');
    }
    pickMe.removeAttribute('aria-busy'); pickMe.textContent = 'Pick for me';
    // the second click of a double-click lands after the roll on a slow machine: give the button a moment before it takes clicks
    clock.after(600, () => { rolling = false; pickMe.disabled = false; });
    updateCounter();
    announce(`Picked ${ids.length} stats for you. Press Done to throw them in.`);
    done.focus();
  });

  let sliding = false;
  done.addEventListener('click', () => {
    if (done.disabled || sliding) return;
    sliding = true; done.disabled = true;
    const ids = [...picked];
    try {
      ctx.onDone(ids);
    } catch (e) {
      sliding = false; done.disabled = false; msg.textContent = 'Your picks could not be sent. Try again.'; console.error(e); return;
    }
    emit('b1:picked', { count: ids.length });
    announce('Your picks are in');
    p.sheet.classList.add('sp-sliding');
    if (reducedMotion()) p.sheet.style.transition = 'opacity 120ms linear';
    clock.after(reducedMotion() ? 130 : B1.sheet.slideMs, () => p.close());
  });
  p.focus(search);
  return { destroy() { stopTimer(); if (!sliding) p.close(); }, update() {}, picked: () => [...picked], toggle };
}
