// @ts-check
// Lane B1's entry, imported by client/main.js (global-rules.md "Working in parallel"). Owned by lane B1.
// `start(app)` runs once the table stage exists; `app` = {stage, store, bus, vc, query, config} (client/main.js).
//
// What it does (b1-before.md): landing, lobby, joining, ante-up, loading a save, the stat sheet, your
// card, the waiting room's sound and reflection bars, ready-up, the countdown and the first-time tour.
// With no table (a phone, or no WebGL2) it only dresses the "join from a computer" page.
import { startUi } from '../ui/index.js';
import debug from '../debug/b1.js';
import { codeFromPath } from '../ui/pure.js';
import { readSave } from '../ui/loader.js';

/** @param {any} app */
export function start(app) {
  if (!app.stage) { noTablePage(); return; }
  const ui = startUi(app);
  Object.assign(debug, {
    ui,
    view: () => ui.view(), pending: () => ui.pending(), ribbon: () => ui.ribbon(),
    tour: { start: (/** @type {any} */ o) => ui.tour().start(o ?? { force: true }), end: () => ui.tour().end('key'), isRunning: () => ui.tour().isRunning(), step: () => ui.tour().step(), steps: () => ui.tour().steps() },
    ready: { toggle: () => ui.ready.toggle(), shown: () => ui.ready.shown(), control: () => ui.ready.control(), busy: () => ui.ready.busy(), hitAt: (/** @type {number} */ x, /** @type {number} */ y) => ui.ready.hitAt(x, y) },
    countdown: { state: () => ui.countdown.state() },
    card: () => ui.card(),
    ringHints: () => ui.ringHints.state(),
    votes: { shown: () => ui.votes.shown(), current: () => ui.votes.current(), dropping: () => ui.votes.dropping() },
    /** the gate: read a save through the real loader (Web Worker + adapters) of the BUILT site */
    readSave: (/** @type {Uint8Array} */ bytes, /** @type {string} */ name, /** @type {string} */ game) => readSave(new File([bytes], name), game),
    /** tests: hand the sheet a save without a file dialog */
    setPending: (/** @type {any} */ p) => ui.setPending(p),
  });
}

/** The "join from a computer" page: a paper panel in place of main.js's bare line. */
function noTablePage() {
  const el = document.querySelector('.sp-no-table');
  if (!el) return;
  const code = codeFromPath(location.pathname);
  const text = el.textContent ?? '';
  el.textContent = '';
  const paper = document.createElement('section');
  paper.className = 'sp-paper vc-paper-slip';
  const gl = /WebGL2/.test(text);
  paper.setAttribute('role', 'region'); paper.setAttribute('aria-label', gl ? 'This browser cannot show the table' : 'Join from a computer');
  const h1 = document.createElement('h1'); h1.textContent = 'Stat Poker';
  const p = document.createElement('p'); p.textContent = text;
  paper.append(h1, p);
  if (code) { const c = document.createElement('p'); c.className = 'sp-soft'; c.textContent = gl ? `Table ${code}: open this address in a browser with WebGL2 to take your seat.` : `Table ${code}: open this address on a computer to take your seat.`; paper.append(c); }
  el.append(paper);
}
