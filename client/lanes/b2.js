// @ts-check
// Lane B2's entry, imported by client/main.js (global-rules.md "Working in parallel"). Owned by lane B2.
// `start(app)` runs once the table stage exists; `app` = {stage, store, bus, vc, query, config} (client/main.js).
// B2 = the hand's money: coins on the table (client/coins/), the turn pulse (client/table/turn.js).
import { start as startCoins } from '../coins/play.js';

/** @param {any} app */
export function start(app) {
  if (!app.stage) return;
  startCoins(app);
}
