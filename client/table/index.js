// @ts-check
/**
 * The star mat, the background and every installation's pieces (the owner, table.md "Layout", "Coins,
 * towers and the check button", "Slider box"). OWNER: lane A4 (B2 adds table/turn.js and owns
 * client/coins/). Signatures are frozen after stage 1.
 *
 * Positions come from shared/layout.js; the mat's and background's materials from
 * client/materials/index.js (A5). Everything here is built so 8 seats stay inside the draw-call
 * budget: one mesh for the border, ring and dividers; instanced coins (one mesh per kind for every
 * seat), pedestals, plates, wheels and tokens; one mesh each for the buttons' ridges, gilding and
 * labels; the slider box only at your own seat.
 */
import * as THREE from 'three';
import { layoutFor, matOutline } from '../../shared/layout.js';

/** one layout per (seat count, your seat): `towers.set` asked for a fresh one per seat per snapshot (47–66 ms at 8 seats). Read only. */
const layoutOf = (() => {
  let k = '', L = /** @type {ReturnType<typeof layoutFor> | null} */ (null);
  return (/** @type {number} */ n, /** @type {number} */ you) => { const key = n + '|' + you; if (key !== k || !L) { k = key; L = layoutFor(n, you); } return L; };
})();
import { BOX_BARS } from '../../shared/config.js';
import { mat, background } from '../materials/index.js';
import { emit } from '../kit/bus.js';
import A4 from '../config/a4.js';
import { createAnimator } from '../fx/animator.js';
import { createMetals, createLaneEngraver } from '../fx/metals.js';
import { matGeometry, linesGeometry, carveGeometry, podiumGeometry, podiumShadowGeometry } from './mat-lines.js';
import R2C from '../config/r2c.js';
import { createTowers } from './coins-mesh.js';
import { createPedestals } from './pedestal.js';
import { createButtons } from './buttons.js';
import { createSliderBox } from './slider-box.js';
import { createSpotlight } from '../fx/spotlight.js'; // WP-05 item 104 (lane P): two almond pools from behind you; the old table/spotlight.js is gone
import { createPanelNames } from './panel-names.js';
import { createSeatNames } from './seat-names.js'; // WP-09 item 132
import { createThreshold } from './threshold.js';
import { createRingLights } from './ring-lights.js';
import { createBankCounters } from './bank.js';

/** Lane A4 replaced the stage-1 stand-in: the contract tests are real from here on. */
export const STAND_IN = false;

/** Every handle call, for tests (most recent 500). @type {{fn: string, args: any[]}[]} */
export const calls = [];

/**
 * Build the table.
 * @param {import('../pot/index.js').StageCtx} ctx
 * @param {{n: number, you: number, mat?: import('../materials/index.js').MatName, background?: import('../materials/index.js').BackgroundName, hue?: number}} o
 */
export function createTable(ctx, o) {
  const root = new THREE.Group();
  root.name = 'table';
  ctx.scene.add(root);
  const log = (/** @type {string} */ fn, /** @type {any[]} */ args) => { calls.push({ fn, args }); if (calls.length > 500) calls.shift(); ctx.wake('table:' + fn); };
  const live = !!ctx.renderer;
  const anim = createAnimator(ctx);
  const metals = createMetals(ctx.tex);
  const engraver = createLaneEngraver(ctx.tex);

  let n = o.n, you = o.you, matName = o.mat ?? 'lox', bgName = o.background ?? 'marble', hue = o.hue;
  const T = A4.table;
  const bg = new THREE.Mesh(new THREE.PlaneGeometry(T.bgW, T.bgH), background(bgName));
  bg.name = 'background'; bg.position.z = -0.4; bg.receiveShadow = true;
  const star = new THREE.Mesh(new THREE.BufferGeometry(), mat(matName, { hue }));
  star.name = 'mat'; star.receiveShadow = true;
  const lines = new THREE.Mesh(new THREE.BufferGeometry(), metals.gilt());
  lines.name = 'mat-lines'; lines.receiveShadow = true; lines.castShadow = false;
  // WP-02 items 42, 43: the carved ring and dividers (vertex-alpha dark channels); item 66: the podium and its contact shadow
  const carve = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ name: 'r2c:carve', vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  carve.name = 'mat-carve'; carve.renderOrder = 2;
  const podium = new THREE.Mesh(new THREE.BufferGeometry(), bg.material);
  podium.name = 'podium'; podium.castShadow = true; podium.receiveShadow = true;
  const podiumShadow = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ name: 'r2c:podium-shadow', vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })); // pass 3: the foot shadow sits 0.2 mm over the mat plane; the offset stops it z-fighting into stripes
  podiumShadow.name = 'podium-shadow'; podiumShadow.renderOrder = 1;
  bg.position.z = -R2C.podium.heightCm;
  root.add(bg, podiumShadow, podium, star, carve, lines);

  const towers = createTowers({ metals, root });
  const pedestals = createPedestals({ metals, engraver, root, live, anim });
  const buttons = createButtons({ root, metals, matMaterial: () => star.material, live, wake: ctx.wake });
  // round 3 item 93: every seat's Knuts counter, let into its bank mat
  const bank = createBankCounters({ root, live, wake: ctx.wake, renderer: ctx.renderer });
  const slider = createSliderBox({ root, metals, tex: ctx.tex, camera: ctx.camera, dom: ctx.renderer?.domElement ?? null, anim, wake: ctx.wake, live });
  // WP-01 item 27, WP-05 item 104: the Spotlight over a seat's section (reads __vc.spotlight); lane P's fx/spotlight.js
  const spotlight = live ? createSpotlight(ctx) : null;
  const panelNames = live ? createPanelNames({ ctx, root, live }) : null;
  // WP-09 item 132: every seated player's name engraved in their section
  const seatNames = live ? createSeatNames({ ctx, root, live }) : null;
  // WP-01 addendum item 76 (lane R1-S): your slice of the threshold ring, lit through the payout
  const threshold = live ? createThreshold(ctx, root) : null;
  // WP-09 item 129: the countdown's orange lights on the chalice ring
  const ringLights = live ? createRingLights({ ctx, root }) : null;
  /** @type {{G: number, S: number, K: number}[]} the last coins set per seat */
  const coinsBySeat = [];

  function build() {
    const L = layoutOf(n, you);
    // round 3 item 93: the mat's outline is the star with each seat's bank mat (a half disc on its arm's left edge)
    const outline = matOutline(n, you);
    star.geometry.dispose();
    star.geometry = matGeometry(outline);
    lines.geometry.dispose();
    lines.geometry = linesGeometry({ ...L, star: outline });
    carve.geometry.dispose();
    carve.geometry = carveGeometry(L, { n, you });
    const P = R2C.podium;
    podium.geometry.dispose();
    podium.geometry = podiumGeometry(outline, { h: P.heightCm, margin: P.marginCm, bgW: T.bgW, bgH: T.bgH });
    podiumShadow.geometry.dispose();
    podiumShadow.geometry = podiumShadowGeometry(outline, { margin: P.marginCm, spread: P.shadowCm, opacity: P.shadowOpacity, z: -P.heightCm + 0.06, dx: P.shadowDx, dy: P.shadowDy, wallTop: -0.35 });
    // round 3 items 91, 93: the pedestal (brass counter and all-in token) is gone: the counter is in the bank mat, All in is a mat button
    pedestals.showBody(false);
    pedestals.layout(L.seats.map(s => s.pedestal));
    buttons.layout(L.seats.map(s => ({ check: s.check, fold: s.fold, allIn: s.allIn, axis: s.axis })), you); // fix wave 3 item 4: labels face this page's viewer
    bank.layout(L.seats.map(s => s.bankCounter), L.seats[you]?.axis); // fix wave 3 item 7: the figures face this page's viewer
    towers.trim(n);
    towers.relayout(seat => L.seats[seat]?.towers ?? []);
    // WP-08 item 113: the wooden settings box is back; lane G places it (client/lanes/r2g.js `table.pieces.slider.pin(rect)`)
    slider.group.name = `table:slider:${you}`;
    queueMicrotask(() => { seatNames?.rebuild(); ringLights?.place(); });
  }
  build();

  const api = {
    STAND_IN,
    root,
    anim,
    metals,
    engraver,
    /** The mat mesh (A5's mat shader goes on it). */
    get matMesh() { return star; },
    /** The background plane. */
    get backgroundMesh() { return bg; },
    /** WP-02: the carved ring and dividers, the podium and its shadow */
    get carveMesh() { return carve; },
    get podiumMesh() { return podium; },
    /** The border, spark ring and dividers (one gilt mesh). */
    get linesMesh() { return lines; },
    /** Pieces, for other lanes and tests. */
    pieces: { towers, pedestals, buttons, slider },
    /** WP-01 item 27: the Spotlight (null without a renderer) */
    spotlight, panelNames, seatNames,
    /** WP-01 item 76: your slice of the threshold ring (null without a renderer) */
    threshold,
    /** WP-09 item 129: the countdown lights on the chalice ring (null without a renderer) */
    ringLights,
    /** round 3 item 93: the bank mats' Knuts counters: `set(seat, knuts|null)`, `shown(seat)` */
    bank,
    /** Rebuild for a seat count / your seat. @param {number} nextN @param {number} nextYou */
    setSeats(nextN, nextYou) { n = nextN; you = nextYou; build(); log('setSeats', [n, you]); },
    /** Swap the mat (a vote result). @param {import('../materials/index.js').MatName} name @param {number} [h] */
    setMat(name, h) { matName = name; hue = h ?? hue; star.material = mat(matName, { hue }); buttons.setMat(); log('setMat', [name, h]); },
    /** Swap the background. @param {import('../materials/index.js').BackgroundName} name */
    setBackground(name) { bgName = name; bg.material = background(bgName); podium.material = bg.material; log('setBackground', [name]); },
    /** Coin towers from the snapshot (instanced meshes, towers of up to 20). */
    towers: {
      /** @param {number} seat @param {{G: number, S: number, K: number}} coins */
      set(seat, coins) {
        log('towers.set', [seat, coins]);
        if (seat < 0 || seat >= n) return;
        coinsBySeat[seat] = { G: coins?.G ?? 0, S: coins?.S ?? 0, K: coins?.K ?? 0 };
        const list = towers.set(seat, coinsBySeat[seat], layoutOf(n, you).seats[seat].towers);
        emit('table:towers', { seat, towers: list.map(t => ({ kind: t.kind, count: t.count })) });
      },
      /** World position of a tower's top coin (for B2's selection). @param {number} seat @param {number} tower */
      top(seat, tower) {
        const t = towers.get(seat)[tower];
        if (t) return { x: t.x, y: t.y, z: (A4.coins.thick[t.kind] + 0.036) * t.count };
        const s = layoutOf(n, you).seats[seat]?.towers[tower];
        return s ? { x: s.x, y: s.y, z: 0 } : null;
      },
      /** Every tower of a seat: kind, count, table cm. @param {number} seat */
      list: seat => towers.get(seat).map(t => ({ ...t })),
      /** coins drawn per kind, all seats (tests) */
      counts: () => towers.counts(),
      meshes: towers.meshes,
    },
    /** The pedestal: brass plate (holdings, digit wheels) and the crimson all-in token. */
    pedestal: {
      /** @param {number} seat @param {{knuts?: number, token?: boolean}} s */
      set(seat, s) { log('pedestal.set', [seat, s]); pedestals.set(seat, s); },
      /** @param {number} seat */
      get: seat => pedestals.get(seat),
      /** @param {number} seat */
      tokenAt: seat => pedestals.tokenAt(seat),
      /** @param {number} seat */
      plateAt: seat => pedestals.plateAt(seat),
    },
    /** The slider box at your right hand: four bars, independent, slide right = on. */
    slider: {
      /** @param {'cashOut'|'sitOut'|'sound'|'reflections'} bar @param {boolean} on */
      set(bar, on) { log('slider.set', [bar, on]); if (BOX_BARS.includes(bar)) slider.set(bar, on); },
      /** Cash-out vote fill: yes ÷ needed, engraved "2 / 4". @param {number} yes @param {number} needed */
      votes(yes, needed) { log('slider.votes', [yes, needed]); slider.votes(yes, needed); },
      /** @param {(bar: string, on: boolean) => void} fn @returns {() => void} */
      onToggle(fn) { return slider.onToggle(fn); },
      /** Re-burn a bar's label; null = its own name (requests/b3.md 3: Cash out reads "Force"). @param {string} bar @param {string|null} text */
      label(bar, text) { log('slider.label', [bar, text]); if (BOX_BARS.includes(/** @type {any} */ (bar))) slider.label(bar, text); },
      /** bars' state (tests) */
      state: () => slider.state(),
      /** @param {number} i */
      knobWorld: i => slider.knobWorld(i),
    },
    /** Check and fold buttons' debossed labels ("Check", "Call 1 S 4 K", "Raise to …", "All in"). */
    buttons: {
      /** @param {number} seat @param {string} label */
      checkLabel(seat, label) { log('buttons.checkLabel', [seat, label]); buttons.label(seat, label); },
      /** @param {number} seat */
      text: seat => buttons.text(seat),
      /**
       * Round 3 items 89, 91: which buttons a seat's mat shows now. 'turn' = All in · main · Fold (main reads Check, Call
       * or Raise with the live total); 'ante' = one Ante up button; 'none' = an empty mat. `pulse` = the main button pulses
       * (coins are staged); `dim` = its amount would be refused (fix wave 3 item 1). @param {number} seat @param {'none'|'turn'|'ante'} mode @param {{pulse?: boolean, dim?: boolean}} [o]
       */
      show(seat, mode, o = {}) { buttons.show(seat, mode, o); },
      /** fix wave 3 item 4: hover / press light on one of your own buttons @param {number} seat @param {string|null} which @param {boolean} [press] */
      hover(seat, which, press = false) { buttons.hover(seat, which, press); },
      /** @param {number} seat */
      mode: seat => buttons.mode(seat),
    },
    /** After a WebGL context restore. */
    restore() { log('restore', []); engraver.restore(); pedestals.restore(); buttons.restore(); bank.restore(); slider.restore(); for (const m of Object.values(towers.meshes)) m.instanceMatrix.needsUpdate = true; },
    dispose() {
      anim.dispose();
      spotlight?.dispose(); panelNames?.dispose(); seatNames?.dispose(); threshold?.dispose(); ringLights?.dispose();
      ctx.scene.remove(root);
      star.geometry.dispose(); bg.geometry.dispose(); lines.geometry.dispose(); carve.geometry.dispose(); carve.material.dispose(); podium.geometry.dispose(); podiumShadow.geometry.dispose(); podiumShadow.material.dispose();
      towers.dispose(); pedestals.dispose(); buttons.dispose(); bank.dispose(); slider.dispose(); metals.dispose();
    },
  };
  return api;
}

/** @typedef {ReturnType<typeof createTable>} Table */

const table = { STAND_IN, createTable, calls };
export default table;
