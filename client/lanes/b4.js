// @ts-check
// Lane B4's entry, imported by client/main.js (global-rules.md "Working in parallel"). Owned by lane B4.
// `start(app)` runs once the table stage exists; `app` = {stage, store, bus, vc, query, config} (client/main.js).
//
// The inkwell and per-piece gauntlet colours (agents/b4-colours.md): client/inkwell/ builds the
// inkwell and runs opening, colouring, leaving and sync; client/kit/gauntlet/shell.js tints the
// gauntlet's pieces. Debug: __vc.lanes.b4 (client/debug/b4.js).
import { createInkwell } from '../inkwell/index.js';
import { tintRow, bypassTint } from '../kit/gauntlet/shell.js';
import { clock } from '../kit/util/clock.js';
import debug from '../debug/b4.js';

/** @param {any} app */
export function start(app) {
  if (!app.stage) return;
  // ?b4=off: the table without the inkwell or the colour patch (the kit's own gauntlet, for comparisons)
  if (app.query?.get?.('b4') === 'off') { Object.assign(debug, { off: true }); return; }
  const ink = createInkwell(app);
  Object.assign(debug, {
    ink,
    state: () => ({ state: ink.state, e: ink.e, hover: ink.hover, sent: ink.sent, colours: ink.colours }),
    open: () => ink.open('key'),
    close: () => ink.close('key'),
    set: (/** @type {string} */ p, /** @type {number} */ h, /** @type {number} */ b) => ink.set(p, h, b),
    inkwellScreen: () => ink.inkwellScreen(),
    pieceScreen: (/** @type {string} */ p) => ink.pieceScreen(p),
    pieceAt: (/** @type {number} */ x, /** @type {number} */ y) => ink.pieceAt(x, y),
    /** WP-04 item 4: hover name vs drawn piece over your hand @param {number} [step] */
    audit: (/** @type {number} */ step) => ink.audit(step),
    /** the tint texture row for a seat (null = your own hand) */
    tintRow: (/** @type {number|null} */ seat) => tintRow(seat ?? null),
    /** tests: pause time (0) or run it (1) */
    timeScale: (/** @type {number} */ k) => clock.setScale(k),
    /** tests: take the tint patch off your hand's steel (true) or put it back */
    bypass: (/** @type {boolean} */ off) => bypassTint(app.stage.gauntlet.model, off),
  });
}
