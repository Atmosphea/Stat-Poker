// @ts-check
// Lane R2C (WP-01 round 2) entry, imported by client/main.js. `start(app)` runs once the table stage exists.
import debug from '../debug/r2c.js';
/** @param {any} app */
export function start(app) { if (!app.stage) return; Object.assign(debug, { started: true }); }
