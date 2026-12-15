// @ts-check
/**
 * The way in: landing (/), the name prompt (/t/<code>) and the lobby (setup for the host, a waiting
 * room for everyone else). b1-before.md items 1–3.
 */
import Ports from '../../shared/ports/index.js';
import { BUY_INS, ANTES, SEATS, PICKS, DEFAULT_BUY_IN, DEFAULT_ANTE, VELVET_HUE_DEFAULT, NAME } from '../../shared/config.js';
import { connect, createTable } from '../net/socket.js';
import { emit, on } from '../kit/bus.js';
import { h, newId, announce } from './dom.js';
import { createPaper } from './paper.js';
import B1 from '../config/b1.js';
import UI from '../config/ui.js';
import { joinMessage } from './cardlogic.js';

/** @typedef {{host: HTMLElement, store: any, stage: any, server: string|undefined, conn: any, mode: 'landing'|'create'|'join', code: string|null, setConn: (c: any) => void, setMode: (m: 'landing'|'create'|'join', code?: string|null) => void, remember: {name: string}}} Ctx */

const NAME_RE = new RegExp(NAME.pattern, 'u');
const nameError = (/** @type {string} */ n) => (NAME_RE.test(n.trim()) ? '' : `Your name is ${NAME.min}–${NAME.max} letters, numbers and spaces.`);
const storage = () => { try { return localStorage; } catch { return null; } };
export const savedName = () => storage()?.getItem(B1.storage.name) ?? '';
const saveName = (/** @type {string} */ n) => { try { storage()?.setItem(B1.storage.name, n); } catch { /* blocked */ } };

/** The address a friend opens: this page's origin, /t/<code>, and the dev server param if there is one. @param {string} code @param {string|undefined} server */
export function linkFor(code, server) {
  return `${location.origin}/t/${code}${server ? `?server=${encodeURIComponent(server)}` : ''}`;
}

/** @param {string} text @returns {Promise<boolean>} */
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back */ }
  const ta = h('textarea', { class: 'vc-copy-buffer', 'aria-hidden': 'true', tabindex: '-1' });
  ta.value = text; document.body.append(ta); ta.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

/** @param {string} group @param {string} value @param {string} label @param {boolean} checked @param {string} [sub] */
const chip = (group, value, label, checked, sub = '') => {
  const input = h('input', { type: 'radio', name: group, value, checked: checked || undefined });
  input.checked = checked;
  return h('label', { class: 'sp-chip' }, input, h('span', {}, label, sub ? h('small', { text: sub }) : null));
};

// ── landing ────────────────────────────────────────────────────────────────────────────────
/** @param {Ctx} ctx */
export function mountLanding(ctx) {
  const p = createPaper(ctx.host, { view: 'landing', title: 'Stat Poker', cls: '' });
  const joinForm = h('form', { class: 'sp-row', hidden: true, novalidate: true });
  const codeIn = h('input', { type: 'text', id: newId('code'), maxlength: '12', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-label': 'Table code', placeholder: 'Table code' });
  const err = h('p', { class: 'sp-error', role: 'alert' });
  const create = h('button', { type: 'button', class: 'primary', text: 'Create a table' });
  const join = h('button', { type: 'button', text: 'Join with a code' });
  joinForm.append(codeIn, h('button', { type: 'submit', class: 'primary', text: 'Go' }));
  p.sheet.querySelector('h2')?.replaceWith(h('h1', { id: p.titleId, text: 'Stat Poker' }));
  p.sheet.append(
    h('p', { text: 'Bet on your own game stats around a star-shaped table. Everyone loads a save from the same game, picks the stats they think they will win at, and the draw decides what the hand is played on.' }),
    h('p', { class: 'sp-soft', text: 'Your save never leaves your browser.' }),
    h('div', { class: 'sp-row' }, create, join), joinForm, err);
  create.addEventListener('click', () => ctx.setMode('create'));
  join.addEventListener('click', () => { joinForm.hidden = false; join.setAttribute('aria-expanded', 'true'); codeIn.focus(); });
  joinForm.addEventListener('submit', e => {
    e.preventDefault();
    const code = codeIn.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 4) { err.textContent = 'A table code is 6 letters and numbers.'; return; }
    ctx.setMode('join', code);
  });
  p.focus(create);
  return { destroy: () => p.close(), update() {} };
}

// ── the name prompt ───────────────────────────────────────────────────────────────────────
/** @param {Ctx} ctx */
export function mountJoin(ctx) {
  const code = /** @type {string} */ (ctx.code);
  const p = createPaper(ctx.host, { view: 'join', title: `Join table ${code}` });
  const nameIn = h('input', { type: 'text', id: newId('name'), maxlength: String(NAME.max), autocomplete: 'nickname', spellcheck: 'false', value: savedName() });
  const err = h('p', { class: 'sp-error', role: 'alert' });
  const go = h('button', { type: 'submit', class: 'primary', text: 'Take a seat' });
  const back = h('button', { type: 'button', text: 'Back' });
  const form = h('form', { novalidate: true },
    h('label', { class: 'sp-field', for: nameIn.id }, h('span', { class: 'sp-label', text: 'Your name' }), nameIn),
    err, h('div', { class: 'sp-row sp-end' }, back, go));
  p.sheet.append(form);
  let busy = false;
  /** @type {any} */ let joinTimer = 0;
  /** WP-01 item 1: a join that fails says so in plain words; "Joining…" never runs for ever */
  const fail = (/** @type {string} */ msg) => {
    clearTimeout(joinTimer);
    if (!busy) return;
    busy = false; go.disabled = false; go.textContent = 'Take a seat';
    err.textContent = msg; announce(msg);
    ctx.conn?.close(); ctx.setConn(null);
    nameIn.focus();
  };
  const offs = [
    on('net:err', d => fail(joinMessage(d.code, d.msg))),
    on('net:error', d => fail(joinMessage(d.code, d.msg))),
    on('net:close', () => { if (!ctx.store.connected) fail('Could not reach that table. Check the code and try again.'); }),
  ];
  const off = () => { clearTimeout(joinTimer); for (const o of offs) o(); };
  form.addEventListener('submit', e => {
    e.preventDefault();
    const name = nameIn.value.trim().replace(/\s+/g, ' ');
    const bad = nameError(name);
    if (bad) { err.textContent = bad; nameIn.focus(); return; }
    err.textContent = ''; busy = true; go.disabled = true; go.textContent = 'Joining…';
    clearTimeout(joinTimer); joinTimer = setTimeout(() => fail('That table did not answer. Check the code and try again.'), UI.joinTimeoutMs);
    saveName(name);
    ctx.setConn(connect({ code, name, server: ctx.server }));
    announce('Joining the table');
  });
  back.addEventListener('click', () => { ctx.conn?.close(); ctx.setConn(null); history.replaceState(null, '', '/'); ctx.setMode('landing'); });
  p.focus(nameIn);
  return { destroy() { off(); p.close(); }, update() {} };
}

// ── the lobby ─────────────────────────────────────────────────────────────────────────────
/** Setup (host) before and after the table exists, and the waiting room for everyone else. @param {Ctx} ctx */
export function mountLobby(ctx) {
  const store = ctx.store;
  const host = ctx.mode === 'create' || store.host;
  // WP-02 wave 2b row 18: Enshrouded reads no stats yet (shared/ports/enshrouded/README.md), so it is not offered until it does
  const NO_STATS_YET = new Set(['enshrouded']);
  const adapters = Ports.list().filter(a => !NO_STATS_YET.has(a.id));
  const p = createPaper(ctx.host, { view: 'lobby', title: host ? 'Set up the table' : 'The table is filling', cls: 'sp-wide' });
  const s = store.snap?.settings ?? null;
  const snap = store.snap;
  const state = {
    game: snap?.game ?? adapters.find(a => a.id === 'valheim')?.id ?? adapters[0]?.id ?? 'valheim',
    buyIn: snap?.buyIn ?? DEFAULT_BUY_IN, ante: snap?.ante ?? DEFAULT_ANTE, picks: snap?.picks ?? PICKS.default,
    hue: snap?.hue ?? VELVET_HUE_DEFAULT, seats: snap?.n ?? SEATS.default,
  };
  void s;
  const err = h('p', { class: 'sp-error', role: 'alert' });
  const codeRow = h('div', { class: 'sp-code', hidden: true });
  const seatsEl = h('ul', { class: 'sp-seats', 'aria-label': 'Players at the table' });
  const status = h('p', { class: 'sp-soft', 'aria-live': 'polite' });

  // name
  const nameIn = h('input', { type: 'text', id: newId('name'), maxlength: String(NAME.max), autocomplete: 'nickname', spellcheck: 'false', value: savedName() });
  const nameField = h('label', { class: 'sp-field', for: nameIn.id }, h('span', { class: 'sp-label', text: 'Your name' }), nameIn);

  const sendSetup = () => { if (store.connected) store.send('setup', { game: state.game, buyIn: state.buyIn, ante: state.ante, picks: state.picks, hue: state.hue, seats: Math.max(state.seats, taken()) }); };
  const taken = () => (store.snap?.seats ?? []).reduce((/** @type {number} */ a, /** @type {any} */ x, /** @type {number} */ i) => (x ? i + 1 : a), 0);
  /** @type {any} */ let hueTimer = 0;

  // game
  const gameSel = h('select', { id: newId('game') });
  for (const a of adapters) gameSel.append(h('option', { value: a.id, text: a.status === 'experimental' ? `${a.name} (experimental)` : a.name, selected: a.id === state.game || undefined }));
  gameSel.value = state.game;
  const gameNote = h('p', { class: 'sp-soft' });
  const noteFor = () => { const a = adapters.find(x => x.id === state.game); gameNote.textContent = a?.status === 'experimental' ? 'Experimental: this reader may not understand every save of that game.' : ''; };
  noteFor();
  gameSel.addEventListener('change', () => { state.game = gameSel.value; noteFor(); sendSetup(); });
  const gameField = h('label', { class: 'sp-field', for: gameSel.id }, h('span', { class: 'sp-label', text: 'Game' }), gameSel, gameNote);

  // charts
  const buyChips = h('div', { class: 'sp-chips', role: 'radiogroup', 'aria-label': 'Buy-in' }, ...BUY_INS.map(b => chip('buyin', b.id, `${b.galleons} Galleon${b.galleons > 1 ? 's' : ''}`, b.id === state.buyIn, `$${b.dollars}`)));
  buyChips.addEventListener('change', (/** @type {any} */ e) => { state.buyIn = e.target.value; sendSetup(); });
  const anteChips = h('div', { class: 'sp-chips', role: 'radiogroup', 'aria-label': 'Ante' }, ...ANTES.map(a => chip('ante', a.id, a.label, a.id === state.ante)));
  anteChips.addEventListener('change', (/** @type {any} */ e) => { state.ante = e.target.value; sendSetup(); });
  const picksIn = h('select', { id: newId('picks') });
  for (let n = PICKS.min; n <= PICKS.max; n++) picksIn.append(h('option', { value: String(n), text: String(n) }));
  picksIn.value = String(state.picks);
  picksIn.addEventListener('change', () => { state.picks = +picksIn.value; sendSetup(); });
  const seatsIn = h('select', { id: newId('seats') });
  for (let n = SEATS.min; n <= SEATS.max; n++) seatsIn.append(h('option', { value: String(n), text: String(n) }));
  seatsIn.value = String(state.seats);
  seatsIn.addEventListener('change', () => { state.seats = Math.max(+seatsIn.value, taken()); seatsIn.value = String(state.seats); sendSetup(); });
  // the velvet hue, previewed live on the mat
  const hueIn = h('input', { type: 'range', class: 'sp-hue', id: newId('hue'), min: '0', max: '360', step: String(UI.hueStep), value: String(state.hue), 'aria-label': 'Velvet hue' });
  const preview = () => { try { ctx.stage?.table?.setMat?.('velvet', state.hue); ctx.stage?.ctx?.wake?.('hue'); } catch { /* no table */ } };
  hueIn.addEventListener('input', () => { state.hue = Math.round(+hueIn.value / UI.hueStep) * UI.hueStep; preview(); clearTimeout(hueTimer); hueTimer = setTimeout(sendSetup, B1.lobby.hueDebounceMs); });

  const openBtn = h('button', { type: 'button', class: 'primary', text: 'Open the table', disabled: true });
  const copyBtn = h('button', { type: 'button', text: 'Copy link' });
  const codeB = h('b');
  codeRow.append(h('span', { text: 'Table code' }), codeB, copyBtn);
  copyBtn.addEventListener('click', async () => {
    const ok = await copyText(linkFor(codeB.textContent ?? '', ctx.server));
    copyBtn.textContent = ok ? 'Link copied' : 'Select the address bar to copy';
    emit('b1:copy', { ok }); announce(ok ? 'Link copied' : 'Could not copy the link');
    setTimeout(() => { copyBtn.textContent = 'Copy link'; }, 2200);
  });

  const settings = h('div', {},
    gameField,
    h('div', { class: 'sp-fieldset', role: 'group', 'aria-label': 'Money' }, h('span', { class: 'sp-label', text: 'Buy-in' }), buyChips),
    h('div', { class: 'sp-fieldset', role: 'group' }, h('span', { class: 'sp-label', text: 'Ante' }), anteChips),
    h('div', { class: 'sp-row' },
      h('label', { class: 'sp-field', for: picksIn.id }, h('span', { class: 'sp-label', text: 'Picks per player' }), picksIn),
      h('label', { class: 'sp-field', for: seatsIn.id }, h('span', { class: 'sp-label', text: 'Seats' }), seatsIn)),
    h('label', { class: 'sp-field', for: hueIn.id }, h('span', { class: 'sp-label', text: 'Velvet hue (shown on the table)' }), hueIn));

  /** the guest's read-only summary */
  const summary = h('p', { class: 'sp-soft' });

  if (host) p.sheet.append(nameField, settings); else p.sheet.append(summary);
  p.sheet.append(codeRow, h('p', { class: 'sp-label sp-soft', text: 'At the table' }), seatsEl, status, err, h('div', { class: 'sp-row sp-end' }, host ? openBtn : null));

  // the host's first press: make the table, sit down, send the setup
  let creating = false;
  const startBtn = h('button', { type: 'button', class: 'primary', text: 'Create the table' });
  if (host && ctx.mode === 'create' && !store.snap) {
    openBtn.replaceWith(startBtn);
    startBtn.addEventListener('click', async () => {
      const name = nameIn.value.trim().replace(/\s+/g, ' ');
      const bad = nameError(name);
      if (bad) { err.textContent = bad; nameIn.focus(); return; }
      if (creating) return;
      creating = true; startBtn.disabled = true; err.textContent = ''; saveName(name);
      try {
        const { code } = await createTable({ server: ctx.server });
        history.replaceState(null, '', `/t/${code}${ctx.server ? `?server=${encodeURIComponent(ctx.server)}` : ''}`);
        ctx.code = code;
        const off = on('net:welcome', () => { off(); sendSetup(); });
        ctx.setConn(connect({ code, name, server: ctx.server }));
        announce(`Table ${code} created`);
      } catch (e) {
        creating = false; startBtn.disabled = false;
        err.textContent = /** @type {Error} */ (e).message || 'Could not make a table. Try again.';
      }
    });
  }
  const offErr = on('net:err', d => { err.textContent = d.msg ?? ''; if (creating && !store.connected) { creating = false; startBtn.disabled = false; } });
  openBtn.addEventListener('click', () => { err.textContent = ''; store.send('open', {}); });

  /** refresh from the snapshot */
  function update() {
    const sn = store.snap;
    if (!sn) return;
    if (host) { nameIn.disabled = true; nameIn.value = sn.seats?.[store.seat]?.name ?? nameIn.value; }
    codeRow.hidden = false; codeB.textContent = sn.code;
    startBtn.replaceWith(openBtn);
    seatsEl.replaceChildren(...Array.from({ length: sn.n }, (_, i) => {
      const x = sn.seats[i];
      return h('li', { class: x ? '' : 'sp-empty', text: x ? `${x.name}${x.host ? ' (host)' : ''}${i === store.seat ? ' (you)' : ''}` : 'Empty seat' });
    }));
    const seated = sn.seats.filter(Boolean).length;
    if (host) {
      openBtn.disabled = seated < 2 || !store.connected;
      status.textContent = seated < 2 ? 'Send the link to your friends. You can open the table once two of you are seated.' : `${seated} seated. Settings are fixed once the table opens.`;
      if (document.activeElement !== seatsIn) seatsIn.value = String(sn.n);
    } else {
      const g = Ports.get(sn.game ?? '')?.name ?? sn.game ?? 'a game';
      const b = BUY_INS.find(x => x.id === sn.buyIn), a = ANTES.find(x => x.id === sn.ante);
      summary.textContent = `The host is setting up ${g}${b ? `, ${b.galleons} Galleon${b.galleons > 1 ? 's' : ''} buy-in` : ''}${a ? `, ${a.label} ante` : ''}, ${sn.picks} picks each. Waiting for the host to open the table.`;
      status.textContent = '';
    }
  }
  update();
  p.focus(host && !store.connected ? nameIn : null);
  return { destroy() { offErr(); clearTimeout(hueTimer); p.close(); }, update };
}
