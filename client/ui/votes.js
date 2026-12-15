// @ts-check
/**
 * Wires the table to the game's snapshot: the leading vote picks the mat and background (checker
 * stage 3: they never followed the votes), the star's seat count grows a point per player in the
 * lobby, and a seat's coins drop onto its installation as towers, 40 ms apart, with the kit's coin
 * hop and landing sounds (b1-before.md items 2–4).
 */
import { emit, on } from '../kit/bus.js';
import { clock } from '../kit/util/clock.js';
import { leaders } from './pure.js';
import { towerChunks, coinsAfter } from './pure.js';
import B1 from '../config/b1.js';

/**
 * @param {{stage: any, store: any}} o
 */
export function wireTable({ stage, store }) {
  const table = stage.table;
  /** what the table shows now */
  const shown = { mat: /** @type {string|null} */ (null), background: /** @type {string|null} */ (null), hue: /** @type {number|null} */ (null) };
  /** the host's vote, for ties (the server's `votes` event carries the result itself) */
  let lastVotesEvent = /** @type {any} */ (null);
  /** an ante-up prompt's own preview, while it is up */
  let preview = /** @type {{mat: string, background: string, mode: string}|null} */ (null);

  /** @param {string} mat @param {string} background @param {number} hue */
  function apply(mat, background, hue) {
    let changed = false; // WP-07: every snapshot re-applies the votes; only a real change wakes the table
    if (mat !== shown.mat || (mat === 'velvet' && hue !== shown.hue)) { table.setMat(mat, hue); shown.mat = mat; shown.hue = hue; changed = true; }
    if (background !== shown.background) { table.setBackground(background); shown.background = background; changed = true; }
    if (changed) stage.ctx?.wake?.('votes');
  }

  /** the leading votes right now (what the table shows) */
  function current() {
    const s = store.snap;
    if (!s) return null;
    if (preview) return preview;
    if (s.locked) return s.locked;
    const f = s.forced; // the host's Game settings win over the votes (WP-03 pass 2)
    const host = s.host !== null ? s.seats?.[s.host]?.vote ?? null : null;
    const fromTally = leaders(s.votes, host);
    if (f?.mat || f?.background) return { mat: f.mat ?? fromTally.mat, background: f.background ?? fromTally.background, mode: fromTally.mode };
    if (lastVotesEvent && s.votes && Object.values(s.votes.mat ?? {}).some(n => /** @type {number} */ (n) > 0)) {
      // the server already broke any tie; keep its answer when it agrees with the tallies
      const ok = (/** @type {'mat'|'background'|'mode'} */ k) => (s.votes[k]?.[lastVotesEvent[k]] ?? 0) === Math.max(...Object.values(s.votes[k] ?? { x: 0 }).map(Number));
      return { mat: ok('mat') ? lastVotesEvent.mat : fromTally.mat, background: ok('background') ? lastVotesEvent.background : fromTally.background, mode: ok('mode') ? lastVotesEvent.mode : fromTally.mode };
    }
    return fromTally;
  }

  function follow() {
    const s = store.snap;
    if (!s) return;
    const l = current();
    if (l) apply(l.mat, l.background, s.hue);
    else apply('lox', 'marble', s.hue) /* WP-02 2b row 14: the default table is the mockup, pelt on black marble */;
  }

  const offs = [
    on('net:snap', follow),
    on('game:votes', d => { lastVotesEvent = d; follow(); }),
    on('game:setup', follow),
  ];

  // ── the star grows a point per player in the lobby ────────────────────────────────────
  // main.js asks the stage for snap.n seats on every snapshot; in the lobby the table shows only the
  // seats taken so far (at least two), so the star grows as friends sit down.
  const realSetSeats = stage.setSeats.bind(stage);
  stage.setSeats = (/** @type {number} */ n, /** @type {number} */ you) => {
    const s = store.snap;
    if (s?.state === 'lobby') {
      const taken = s.seats.reduce((/** @type {number} */ a, /** @type {any} */ x, /** @type {number} */ i) => (x ? i + 1 : a), 0);
      const vis = Math.max(2, taken, you + 1);
      return realSetSeats(Math.min(n, Math.max(vis, 2)), you);
    }
    return realSetSeats(n, you);
  };

  // ── towers drop one after another ─────────────────────────────────────────────────────
  /** seats whose towers are mid-drop: their partial coins (the snapshot handler re-applies them) */
  /** @type {Map<number, {coins: any}>} */
  const dropping = new Map();
  /** a gate a seat's drop waits behind (your ante-up paper burning first) @type {Map<number, Promise<any>>} */
  const gates = new Map();

  /** @param {number} seat @param {{G: number, S: number, K: number}} coins */
  async function dropTowers(seat, coins) {
    const chunks = towerChunks(coins, B1.anteUp.towerCoinsMax);
    // fix wave 3 item 8: the coin layer draws the towers; the drop only tells it what has not landed yet
    const C = /** @type {any} */ (globalThis).__vc?.coins;
    const full = coinsAfter(chunks, chunks.length);
    const left = (/** @type {any} */ part) => ({ G: full.G - part.G, S: full.S - part.S, K: full.K - part.K });
    const show = (/** @type {any} */ part) => { if (C?.incoming) C.incoming(seat, left(part)); else table.towers.set(seat, part); };
    if (chunks.length) { dropping.set(seat, { coins: coinsAfter(chunks, 0) }); show(coinsAfter(chunks, 0)); }
    const gate = gates.get(seat);
    // a gate that never settles (the paper unmounted mid-burn) must not keep the coins away: at most gateMaxMs
    if (gate) { await Promise.race([gate, new Promise(r => setTimeout(r, 4000))]); gates.delete(seat); }
    if (!chunks.length) return;
    // wave 2b row 9: read where the final towers stand, empty the seat, then each tower hops in from above, 40 ms apart
    const spots = (C?.incoming ? towersFor(seat, full) : (table.towers.set(seat, full), table.towers.list?.(seat) ?? [])).slice();
    dropping.set(seat, { coins: coinsAfter(chunks, 0) });
    show(coinsAfter(chunks, 0));
    emit('b1:drop', { seat, towers: chunks.length });
    const hopMs = B1.anteUp.hopMs ?? 170;
    /** @type {Promise<void>[]} */ const landings = [];
    for (let k = 1; k <= chunks.length; k++) {
      const part = coinsAfter(chunks, k), at = spots[k - 1];
      emit('coin:hop', { seat });
      landings.push(new Promise(res => {
        const land = () => { dropping.set(seat, { coins: part }); show(part); emit('coin:land', { seat, contact: 0.6 + 0.4 * (k / chunks.length) }); stage.ctx?.wake?.('drop'); res(); };
        const hop = C?.hopIn;
        if (hop && at) hop(`hop:${seat}:${k}`, { kind: chunks[k - 1].kind, count: chunks[k - 1].count, x: at.x, y: at.y }, hopMs, land); else land();
      }));
      stage.ctx?.wake?.('drop');
      if (k < chunks.length) await new Promise(r => clock.after(B1.anteUp.towerGapMs, () => r(undefined)));
    }
    await Promise.all(landings);
    dropping.delete(seat);
    if (C?.incoming) C.incoming(seat, null);
  }
  /** where a seat's towers stand for these coins (the table's own split), without drawing them @param {number} seat @param {any} coins */
  function towersFor(seat, coins) {
    const before = table.towers.list?.(seat) ?? [];
    const was = before.reduce((/** @type {any} */ a, /** @type {any} */ t) => { a[t.kind] = (a[t.kind] ?? 0) + t.count; return a; }, { G: 0, S: 0, K: 0 });
    table.towers.set(seat, coins);
    const list = (table.towers.list?.(seat) ?? []).slice();
    table.towers.set(seat, was);
    return list;
  }
  // the snapshot handler of lane A4 puts every seat's full towers back; keep a drop in progress shown
  offs.push(on('net:snap', () => { if (/** @type {any} */ (globalThis).__vc?.coins?.incoming) return; for (const [seat, d] of dropping) table.towers.set(seat, d.coins); }));
  offs.push(on('game:antedUp', d => { void dropTowers(d.seat, d.coins); }));

  return {
    /** seats still dropping, with what has landed (tests) */
    pending: () => [...dropping].map(([seat, d]) => ({ seat, coins: d.coins, gated: gates.has(seat) })),
    /** the ante-up prompt's live preview (null = none) @param {{mat: string, background: string, mode: string}|null} l */
    preview(l) { preview = l; follow(); },
    /** hold a seat's drop until `p` settles @param {number} seat @param {Promise<any>} p */
    gate(seat, p) { gates.set(seat, p); },
    dropTowers, follow, current,
    shown: () => ({ ...shown }),
    dropping: () => [...dropping.keys()],
    dispose() { for (const o of offs) o(); stage.setSeats = realSetSeats; },
  };
}
