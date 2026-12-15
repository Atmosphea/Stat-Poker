// @ts-check
/**
 * The draw pile (the owner, flow.md; decisions.md "the pile is everyone's picks combined, duplicates
 * once"). OWNER: lane A1. Pure, serialisable state (the server saves it in SQLite); no DOM. The
 * remaining count is public; the pile's contents and everyone's values are not.
 */

/**
 * @typedef {object} PileState
 * @property {string[]} pool                      stat ids still in the pile (no duplicates)
 * @property {string[]} gone                      drawn ids, played or voided: never drawn again
 * @property {Record<number, string[]>} picks     each seat's picks
 * @property {Record<number, Record<string, number>>} values   each seat's stat values by id (server only)
 */

/** An empty pile. @returns {PileState} */
export function createPile() {
  return { pool: [], gone: [], picks: {}, values: {} };
}

/**
 * Add one player's picks (at onboarding, or a late joiner between hands) and their stat values.
 * Ids already in the pile (or already gone) are not added twice. `stats` may hold more stats than
 * the picks: every other player's pick is also valued for this seat.
 * @param {PileState} state @param {number} seat @param {string[]} ids
 * @param {Array<{id: string, value: number}> | Record<string, number>} stats
 * @returns {PileState} a new state
 */
export function addPicks(state, seat, ids, stats) {
  const list = Array.isArray(stats) ? stats : Object.entries(stats).map(([id, value]) => ({ id, value }));
  const values = { ...(state.values[seat] ?? {}) };
  for (const { id, value } of list) values[id] = value;
  const pool = [...state.pool], inPool = new Set(pool), gone = new Set(state.gone);
  const mine = [...(state.picks[seat] ?? [])];
  for (const id of ids) {
    if (!mine.includes(id)) mine.push(id);
    if (!inPool.has(id) && !gone.has(id)) { pool.push(id); inPool.add(id); }
  }
  return { pool, gone: [...state.gone], picks: { ...state.picks, [seat]: mine }, values: { ...state.values, [seat]: values } };
}

/**
 * Draw the next stat at random (removed for good, whether played or voided).
 * @param {PileState} state @param {() => number} random  0 ≤ r < 1 (the server passes crypto, tests a seed)
 * @returns {{state: PileState, id: string | null}}  null when the pile is empty
 */
export function draw(state, random) {
  if (!state.pool.length) return { state, id: null };
  const i = Math.min(state.pool.length - 1, Math.max(0, Math.floor(random() * state.pool.length)));
  const id = state.pool[i];
  return { state: { ...state, pool: state.pool.filter((_, j) => j !== i), gone: [...state.gone, id] }, id };
}

/** The public count. @param {PileState} state @returns {number} */
export function remaining(state) { return state.pool.length; }

/**
 * A player's value for a stat; 0 if they don't have it.
 * @param {PileState} state @param {number} seat @param {string} statId @returns {number}
 */
export function valueFor(state, seat, statId) {
  return state.values[seat]?.[statId] ?? 0;
}

const drawpile = { createPile, addPicks, draw, remaining, valueFor };
export default drawpile;
