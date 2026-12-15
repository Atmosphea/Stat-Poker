// @ts-check
// Lane R2P (WP-02 rounds 2 + 3, lane P: the Pot, the camera, the surfaces). Imported by client/main.js;
// `start(app)` runs once the table stage exists.
//
//   chalice mode, the entry beat and everyone's touches (pot/chalice-mode.js, items 62–64)
//   snap.doors → the chalice's arches (items 81, 82)
//   the blue light on the right (scene/blue-light.js, item 67)
//   the table material's change (fx/cloth-swap.js, item 68)
//   the marble's four layers, its fluid and drawing; the wood's carving and parting (materials/surface-*.js, items 69–75)
//   the lane's sounds live in audio/recipes/r2p.js (merged by audio/recipes/index.js)
import debug from '../debug/r2p.js';
import { startBoot } from '../ui/boot.js';
import { createChaliceMode, SEAT_TOUCH } from '../pot/chalice-mode.js';
import { startBlueLight } from '../scene/blue-light.js';
import { startSurfaces } from '../materials/surfaces.js';
import { memory as materialsMemory, carveName, carveState, wash } from '../materials/index.js';
import { startClothSwap } from '../fx/cloth-swap.js';
import { startWashLegend } from '../fx/wash-legend.js';
import { startDoorHint } from '../fx/door-hint.js';
import { chaliceMapBytes } from '../pot/chalice-glb.js';
import { createWalnutCopy } from '../materials/walnut-copy.js';
import { clock } from '../kit/util/clock.js';
import { animatorDiag } from '../fx/animator.js';
import { createSpotlight } from '../fx/spotlight.js';
import { prepareShowdown } from '../pot/showdown.js';
import { createChaliceHud } from '../fx/chalice-hud.js';
import { createSeatValues } from '../fx/seat-values.js';
import { createCoinFlight } from '../fx/coin-flight.js';
import R2P from '../config/r2p.js';

/** @param {any} app */
export function start(app) {
  try { startBoot(app); } catch (e) { console.warn('[r2p] boot screen', e); /** @type {any} */ (globalThis).__spBoot?.done?.(); }
  if (!app.stage) return;
  const stage = app.stage, store = app.store, bus = app.bus;
  const chaliceMode = createChaliceMode({ stage, store, bus });
  // WP-05 item 104: the spotlight from behind you, two almond sources, two overlapping cones on your slice
  // (fx/spotlight.js). Stand-in until lane C imports it in client/table/index.js (requests/wp05-p.md): the old
  // light is disposed and this one takes its place (same API, same light count: no recompiles).
  if (stage.table && stage.table.spotlight && !stage.table.spotlight.state?.().kind) {
    try { stage.table.spotlight.dispose(); stage.table.spotlight = createSpotlight(stage.ctx, { store: () => store.snap }); }
    catch (e) { console.warn('[r2p] spotlight swap failed', e); }
  }
  stage.chaliceMode = chaliceMode;
  // WP-06 item 3: the showdown's bolt and flash exist (hidden) from the start: compiled off the play path
  try { prepareShowdown(stage); } catch (e) { console.warn('[r2p] showdown prepare failed', e); }
  // items 81, 82: the arches follow snap.doors (it changes only at ante-up); the GLB follows the seat count
  const doors = () => { const s = store.snap; stage.pot.chalice.setDoors(Array.isArray(s?.doors) && s.doors.length ? s.doors : null); };
  bus.on('net:snap', doors);
  const blue = startBlueLight({ stage, bus });
  const surfaces = startSurfaces({ stage, bus });
  try { /** @type {any} */ (stage).surfaces ??= surfaces; } catch { /* a frozen stage: tests only */ }
  const swap = startClothSwap({ stage, bus });
  // (WP-03 pass 2: the host-cloth stand-in is gone: lane C's snapshot.forced + client/ui/votes.js show it)
  // WP-03 (I-10): a one-line legend for the coloured rims, the first few times
  const washLegend = startWashLegend({ bus, parent: stage.els?.float });
  // WP-03 pass 2 (first-timer): which door is yours, and what a click on the chalice means
  const doorHint = startDoorHint({ stage, store, bus, parent: stage.els?.float });
  // pass 3: count the surface lane P draws on in gpuMemory().parts.lanes (only the shown background's is on the GPU)
  stage.memoryParts?.add(() => {
    const name = materialsMemory().background;
    return name === 'wood' ? surfaces.wood?.bytes?.() ?? 0 : name === 'marble' ? surfaces.marble.bytes() : Math.max(surfaces.marble.bytes(), surfaces.wood?.bytes?.() ?? 0);
  });
  // WP-03: the chalice's maps are on the GPU too (a GLTF, outside the kit's painter)
  stage.memoryParts?.add(chaliceMapBytes);
  // WP-03 (GPU ≤ 250 MB): the pedestals' walnut reads a half-size copy; the kit's 25 MB sheet is released
  const walnut = createWalnutCopy(stage.tex ?? stage.ctx?.tex, stage.ctx?.scene ?? null);
  const shrinkWalnut = () => {
    const t = stage.tex ?? stage.ctx?.tex;
    if (!t?.timing?.done) { clock.after(200, shrinkWalnut); return; }
    // the table's pedestals build their walnut once the kit is drawn; give them a frame or two
    clock.after(300, () => { try { walnut.run(); } catch (e) { console.warn('[r2p] walnut copy failed; the kit sheet stays', e); } stage.ctx?.wake?.('p:walnut'); });
  };
  shrinkWalnut();
  bus.on('stage:context-restored', shrinkWalnut);
  // ── WP-08 (round 4): the chalice's plaque, the showdown's numbers, the coins' flight, the bank's count-up ──
  const r4 = startRound4({ stage, store, bus });
  Object.assign(debug, {
    started: true,
    r4,
    walnut,
    chalice: () => stage.pot.chalice.state(),
    mode: chaliceMode,
    pensieve: () => stage.pot.pensieve.state(),
    zoom: stage.zoom,
    hyper: stage.hyperReveal,
    blue, surfaces, swap, washLegend, doorHint,
    /** WP-03 tests: carve a name / read the carve; wash a seat */
    carve: carveName, carveState, wash,
    /** WP-04: which animator run / loop kept the table drawing */
    animators: animatorDiag,
    spotlight: () => stage.table?.spotlight?.state?.() ?? null,
  });
}

/**
 * WP-08 lane P: items 105 (the stat on the chalice, every seat's number), 109 (one clean pot figure), 110 (the coins fly
 * to the winner, the bank counts up) and the pile's count. The director's cinematics (pot/draw.js, showdown.js,
 * payout.js) reach these through `stage.r4`.
 * @param {{stage: any, store: any, bus: any}} o
 */
function startRound4(o) {
  const { stage, store, bus } = o;
  const parent = stage.els?.float ?? document.body;
  const hud = createChaliceHud({ stage, parent });
  const seats = createSeatValues({ stage, store, parent });
  const flight = createCoinFlight({ stage, cfg: R2P.round4 });
  // item 109: a Knut amount for the bowl (the pot's count-up, lane C's count-punch) is the plaque's one figure now;
  // the rough glowing numbers over the bowl keep only the countdown's seconds and other words
  const rough = stage.pot?.rough;
  if (rough && !rough.__r4) {
    const show = rough.show.bind(rough);
    rough.show = (/** @type {string|number} */ text) => {
      const t = String(text).trim();
      if (/^\d+$/.test(t)) { const k = Number(t); const was = hud.potKnuts; hud.pot(k, { kick: k > was }); return; }
      show(text);
    };
    rough.__r4 = true;
  }
  // item 110: the winners' bank figures hold back from the payout event until the coins land (the snapshot carrying the
  // winnings arrives during the showdown); each landing adds its share, the end shows the server's number
  const bankApi = stage.table?.bank;
  /** @type {(number|null)[]} */ const raw = [];
  /** @type {Map<number, {pre: number, landed: number}>} */ const held = new Map();
  let holdTimer = /** @type {any} */ (0);
  const shownOf = (/** @type {number} */ seat) => {
    const v = raw[seat], h = held.get(seat);
    if (v === null || v === undefined || !h) return v ?? null;
    return v > h.pre ? Math.min(v, h.pre + h.landed) : v;
  };
  if (bankApi?.set && !bankApi.__r4) {
    const set = bankApi.set.bind(bankApi);
    bankApi.__set = set;
    bankApi.set = (/** @type {number} */ seat, /** @type {number|null} */ v) => { raw[seat] = v; set(seat, shownOf(seat)); };
    bankApi.__r4 = true;
  }
  const reshow = (/** @type {number} */ seat) => bankApi?.__set?.(seat, shownOf(seat));
  const bank = {
    /** the payout event: hold the winners' figures where they are now @param {{winners: number[]}[]} pots */
    arm(pots) {
      for (const p of pots ?? []) for (const w of p.winners ?? []) if (!held.has(w) && Number.isFinite(raw[w])) held.set(w, { pre: /** @type {number} */ (raw[w]), landed: 0 });
      clearTimeout(holdTimer); holdTimer = setTimeout(() => bank.end(), 25_000); // never stuck
    },
    /** playPayout starts (arm already ran at the event) @param {{winners: number[]}[]} pots */
    start(pots) { bank.arm(pots); },
    /** @param {number} seat @param {number} knuts */
    land(seat, knuts) { const h = held.get(seat); if (!h) return; h.landed += knuts; reshow(seat); },
    end() { clearTimeout(holdTimer); const list = [...held.keys()]; held.clear(); for (const s of list) reshow(s); },
    state: () => ({ held: Object.fromEntries([...held].map(([s, h]) => [s, { ...h, shown: shownOf(s), raw: raw[s] }])) }),
  };
  bus.on('game:payout', (/** @type {any} */ d) => bank.arm(d?.pots ?? []));
  // the pile's count, quietly under the pot figure: "7 of 10 stats left in the chalice"
  const pile = () => {
    const s = store.snap, p = s?.pile;
    const live = s && s.phase && s.phase !== 'lobby' && s.phase !== 'sheet' && s.phase !== 'end' && Number.isFinite(p?.remaining) && (p.total ?? p.remaining) > 0;
    if (live) hud.pile(p.remaining, p.total ?? null); else hud.pile(null, null);
    if (s?.phase === 'end' || s?.phase === 'lobby' || s?.phase === 'sheet') { hud.clearStat(); hud.pot(0); seats.clear(); hud.calc(''); }
  };
  bus.on('net:snap', pile);
  bus.on('game:draw', (/** @type {any} */ d) => { if (Number.isFinite(d?.remaining)) hud.pile(d.remaining, d.total ?? store.snap?.pile?.total ?? null); });
  // lane C's request: the picks lock and fly into the chalice (game:pileIn); each seat's slips landing ripple the liquid
  bus.on('game:pileIn', (/** @type {any} */ d) => { const t = store.snap?.pile?.total ?? d?.total; if (Number.isFinite(t)) hud.pile(store.snap?.pile?.remaining ?? t, t); });
  bus.on('picks:landed', (/** @type {any} */ d) => {
    const n = stage.layout?.()?.n ?? 2, seat = Number(d?.seat) || 0, a = (seat / Math.max(1, n)) * Math.PI * 2;
    try { stage.pot?.pensieve?.touch?.(Math.cos(a) * 2, Math.sin(a) * 2, 0.7, SEAT_TOUCH[seat % 8]); stage.ctx?.wake?.('r4:slips'); } catch { /* the Pensieve is optional */ }
  });
  // the next hand: the drawn stat's line dims to "Last stat" (the numbers stay until the next draw), the verdict goes
  bus.on('game:handStart', () => { hud.dim(); hud.calc(''); });
  bus.on('game:end', () => { hud.calc(''); });
  stage.r4 = { hud, seats, flight, bank };
  const g = /** @type {any} */ (globalThis); if (g.__vc) g.__vc.r4 = stage.r4;
  return {
    hud: () => hud.state(), seats: () => seats.state(), flight: () => flight.state(), bank: () => bank.state(),
    api: stage.r4,
  };
}
