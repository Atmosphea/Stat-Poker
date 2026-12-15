// @ts-check
// Lane Z's entry, imported by client/main.js (global-rules.md "Working in parallel"). Owned by lane Z.
// `start(app)` runs once the table stage exists; `app` = {stage, store, bus, vc, query, config} (client/main.js).
//
// Failure states (z-ship.md item 3), on the kit's paper slip like every other prompt:
//   • the socket drops after you were seated → a small "Connection lost, reconnecting" paper (polite live
//     region) until the welcome comes back (client/net/socket.js reconnects on its own);
//   • any uncaught error or unhandled rejection → "Something broke. Reload to rejoin your seat" with a
//     Reload button. Logged to the console only: no analytics, no telemetry, nothing sent anywhere.
import './z.css';
import Z from '../config/z.js';
import debug from '../debug/z.js';

/** @param {string} tag @param {string} cls @param {string} [text] */
function el(tag, cls, text) { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; return e; }

/** @param {any} app */
export function start(app) {
  const { store, bus } = app;
  const host = () => app.stage?.els?.float ?? document.body;

  // ── connection lost, reconnecting ─────────────────────────────────────────────────────
  /** @type {HTMLElement|null} */ let lost = null;
  let lostTimer = /** @type {any} */ (null), seated = false;
  const showLost = (title = 'Connection lost', text = 'Reconnecting… your seat is kept for you.') => {
    if (lost || !seated || store.fake) return;
    lost = el('section', 'sp-paper vc-paper-slip z-paper z-lost');
    lost.setAttribute('role', 'status'); lost.setAttribute('aria-live', 'polite');
    lost.append(el('h2', 'z-title', title), el('p', 'z-text', text));
    host().append(lost);
    bus.emit('z:lost', { on: true });
  };
  const hideLost = () => {
    clearTimeout(lostTimer); lostTimer = null;
    if (!lost) return;
    lost.remove(); lost = null;
    bus.emit('z:lost', { on: false });
  };
  bus.on('net:welcome', () => { seated = true; hideLost(); });
  bus.on('net:close', (/** @type {any} */ d) => {
    if (seated && d?.code === 1008) return showBroke('the server closed a flooding connection'); // no auto-retry: ask for a reload
    if (seated && d?.code === 4000) return showLost('Open in another tab', 'Your seat is now open in another tab or window. Reload this one to take it back.');
    if (!seated || d?.code === 1000) return; // left on purpose
    clearTimeout(lostTimer);
    lostTimer = setTimeout(() => showLost(), Z.lostAfterMs);
  });

  // ── something broke ───────────────────────────────────────────────────────────────────
  /** @type {HTMLElement|null} */ let broke = null;
  const showBroke = (/** @type {unknown} */ why) => {
    console.error('[stat-poker] something broke:', why);
    if (broke) return;
    broke = el('section', 'sp-paper vc-paper-slip z-paper z-broke');
    broke.setAttribute('role', 'alertdialog'); broke.setAttribute('aria-modal', 'false');
    const t = el('h2', 'z-title', 'Something broke'); t.id = 'z-broke-title';
    broke.setAttribute('aria-labelledby', t.id);
    const p = el('p', 'z-text', 'Something broke. Reload to rejoin your seat.');
    const b = /** @type {HTMLButtonElement} */ (el('button', 'sp-btn z-reload', 'Reload'));
    b.type = 'button';
    b.addEventListener('click', () => location.reload());
    broke.append(t, p, b);
    host().append(broke);
    setTimeout(() => { try { b.focus({ preventScroll: true }); } catch { /* gone */ } }, 0);
    bus.emit('z:broke', {});
  };
  /** browser noise that is not ours to report */
  const benign = (/** @type {string} */ m) => /ResizeObserver loop|Script error\.?$/i.test(m);
  addEventListener('error', e => { if (!benign(String(e.message ?? ''))) showBroke(e.error ?? e.message); });
  addEventListener('unhandledrejection', e => { const r = /** @type {any} */ (e).reason; if (!benign(String(r?.message ?? r ?? ''))) showBroke(r); });

  Object.assign(debug, {
    lostShown: () => !!lost,
    brokeShown: () => !!broke,
    /** tests: what an uncaught error does, without throwing one */
    breakNow: (/** @type {string} */ why = 'test') => showBroke(new Error(why)),
  });
}
