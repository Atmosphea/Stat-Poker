// @ts-check
/**
 * The showdown (lane B3, b3-show.md items 4 and 10; the owner, flow.md "One hand" step 5, table.md "The
 * Pot", "Deboss"). About 2.4 s: the Pot spins 1.2 s (`pot.spin`), the signs swing harder, the
 * remaining players' numbers deboss for everyone (A5's press from the centre out: the swirl gives
 * way to digits inside the press), and the winning deboss gains a gilded edge.
 *
 * Only seats the server revealed are pressed with digits: a folded seat's value never reaches the
 * client (shared/flow.js viewFor), so it can never be pressed here. An uncontested pot has no
 * showdown at all (the director goes straight to the pour).
 *
 * `createGild(ctx)` is the gilded edge: one mesh (one draw call) of thin gold frames round the
 * winning panels, rebuilt only when the set of gilded seats changes.
 */
import * as THREE from 'three';
import { rectCorners } from '../../shared/layout.js';
import { debossText } from './draw.js';
import { formatValue } from '../ui/pure.js';
import { pinDeboss } from '../materials/index.js';
import { createShowdownBolt } from '../fx/showdown-bolt.js';
import R2P from '../config/r2p.js';

/** WP-05 item 96: the strikes' order: round the table from the seat after the button. Pure. @param {number[]} seats @param {number|null|undefined} button */
export function strikeOrder(seats, button) {
  const list = [...new Set(seats)].sort((a, b) => a - b);
  if (!Number.isInteger(button)) return list;
  const after = list.filter(s => s > /** @type {number} */ (button));
  return [...after, ...list.filter(s => s <= /** @type {number} */ (button))];
}

/** WP-05 item 96: the highest revealed value and who holds it (ties: all of them). Pure. @param {{seat: number, value: number}[]} reveals */
export function highest(reveals) {
  if (!reveals?.length) return { value: null, seats: /** @type {number[]} */ ([]) };
  const top = Math.max(...reveals.map(r => r.value));
  return { value: top, seats: reveals.filter(r => r.value === top).map(r => r.seat) };
}

/**
 * The showdown (WP-08 item 105, the owner's play-test: "the stat's name appears on the chalice, sparks out to every seat,
 * takes a second to calculate, then spits out who has the highest and reveals it. Every player's number for that
 * stat is revealed on their own table section and engraved on their mat so everyone can read it."):
 *
 *   1. sparks    the chalice sparks out to every in-hand seat at once (a bolt each, `show:spark {seat}`)
 *   2. calc      "Calculating…" on the chalice for ~1 s while it churns (`show:calc`)
 *   3. values    each seat's number pops up big on its own section (an HTML tag that faces every viewer) and is
 *                engraved into its mat, where it stays until the next draw (`show:value {seat, value}`)
 *   4. winner    the winner's tag turns gold and says WINNER, its panel is gilded, a last bolt; the chalice says
 *                "Highest <stat>: <n> · <name> wins" (`show:winner {seats, value}`, and the older `show:reveal`)
 *   5. magnet    `show:magnet {seat, seats}`: the payout (pot/payout.js) flies the pot's coins to the winner
 *
 * Only server reveals carry digits (a folded seat's value never reaches this client). Unopposed (everyone else
 * folded) there is nothing to read: the chalice says so and the coins fly.
 *
 * @param {import('./draw.js').Show} S
 * @param {{stat: {label?: string, name?: string} | null, seats: number[], reveals: {seat: number, value: number}[], winners: number[], gilded?: number[], button?: number|null, contested?: boolean}} d
 */
export async function playShowdown(S, d) {
  const R4 = R2P.round4, pot = S.pot, label = String(d.stat?.name ?? d.stat?.label ?? '');
  const r4 = S.stage?.r4 ?? null, hud = r4?.hud ?? null, tags = r4?.seats ?? null;
  const reveals = d.reveals ?? [];
  const contested = reveals.length > 1 || (d.contested ?? d.seats.length > 1);
  S.emit('show:showdown', { seats: d.seats, contested });
  const press = (/** @type {{seat: number, value: number}} */ r) => { S.deboss(r.seat, debossText(label, r.value), 'reveal'); pinDeboss(r.seat); };
  const names = (/** @type {number[]} */ list) => list.map(s => S.store.snap?.seats?.[s]?.name ?? `Seat ${s + 1}`).join(' and ');
  const top = highest(reveals);
  const winners = d.winners?.length ? d.winners : top.seats;
  const verdictLine = reveals.length && top.value !== null
    ? `Highest ${label || 'number'}: ${formatValue(top.value)}\n${names(winners)} ${winners.length > 1 ? 'split it' : 'wins'}`
    : `${names(winners)} ${winners.length > 1 ? 'split it' : 'takes it'}: unopposed`;
  // WP-09 items 129 / 137 (the owner): the only figure over the chalice is the winning number (the verdict's words are still
  // said aloud and shown on the winners' own tags); no "Reading every seat" / "Calculating" lines over it
  const winFigure = reveals.length && top.value !== null ? formatValue(top.value) : '';
  const struck = reveals.length ? reveals.map(r => r.seat) : (d.seats.length ? d.seats : winners);
  const order = strikeOrder(struck, d.button ?? S.store.snap?.button ?? null);
  const panel = (/** @type {number} */ seat) => { const r = S.stage.layout?.()?.seats?.[seat]?.deboss; return r ? { x: r.x, y: r.y } : undefined; };
  const bolts = boltFor(S);
  /** a bolt from the chalice's rim (the side facing the seat) to the seat's panel */
  const strike = (/** @type {number} */ seat) => {
    const to = panel(seat);
    if (!bolts || !to) return pot.lightning.strike(seat, to);
    const b = pot.anchors.bowl(), a = Math.atan2(to.y - b.y, to.x - b.x);
    return bolts.strike({ x: b.x + Math.cos(a) * 5, y: b.y + Math.sin(a) * 5, z: b.z + 2.5 }, { x: to.x, y: to.y, z: 0.4 });
  };
  tags?.stat(label);
  hud?.settle();

  if (S.reduced) {
    for (const r of reveals) { press(r); tags?.show(r.seat, r.value); S.emit('show:value', { seat: r.seat, value: r.value }); }
    tags?.win(winners);
    S.gild.set(d.gilded ?? winners);
    hud?.calc(winFigure, { verdict: true });
    S.say(`Showdown. ${verdictLine.replace('\n', '. ')}.`);
    S.emit('show:winner', { seats: winners, value: top.value });
    S.emit('show:reveal', { seat: winners[0] ?? null, seats: winners, value: top.value });
    await S.wait(600);
    S.emit('show:magnet', { seat: winners[0] ?? null, seats: winners });
    return;
  }

  // 1. the chalice sparks out to every seat still in
  pot.rough?.quiet?.(20_000) ?? pot.rough?.hide?.();
  pot.bowl.setEnergy(0.8);
  S.sound('pot.spin', {});
  const spun = pot.spin.start();
  hud?.calc('');
  for (const seat of order) {
    if (S.skipping()) break;
    S.emit('show:spark', { seat });
    S.emit('show:lightning', { seat });
    S.sound('lightning', { gainDb: 0 });
    void strike(seat);
    await S.wait(R4.sparkGapMs);
  }
  // 2. a short "calculating" beat: the chalice churns
  S.emit('show:calc', {});
  hud?.calc('');
  pot.bowl.setEnergy(1);
  pot.signs.swing(S.cfg.showdown.swing);
  pot.pensieve?.stir?.(1);
  await Promise.race([spun, S.wait(R4.calcMs)]);
  await S.wait(Math.max(0, R4.calcMs - 400));
  pot.pensieve?.stir?.(0);
  // 3. every seat's number, on its own section, big, and engraved into its mat
  for (const seat of order) {
    if (S.skipping()) break;
    const r = reveals.find(x => x.seat === seat);
    if (!r) continue;
    press(r);
    tags?.show(seat, r.value);
    S.emit('show:value', { seat, value: r.value });
    S.sound('deboss.press', { gainDb: 0 });
    S.say(`${names([seat])}: ${formatValue(r.value)}.`);
    await S.wait(R4.valueGapMs);
  }
  if (S.skipping()) for (const r of reveals) { press(r); tags?.show(r.seat, r.value); }
  // 4. the winner, unmistakable
  await S.wait(R4.winnerAfterMs);
  tags?.win(winners);
  hud?.calc(winFigure, { verdict: true });
  S.emit('show:winner', { seats: winners, value: top.value });
  S.emit('show:reveal', { seat: winners[0] ?? null, seats: winners, value: top.value });
  S.say(`${verdictLine.replace('\n', '. ')}.`);
  S.sound('show.verdict', {});
  kick(S, R2P.showdown.kickMs);
  for (const w of winners) void strike(w);
  S.gild.set(d.gilded ?? winners);
  void pot.spin.stop();
  pot.bowl.setEnergy(0.25);
  // 5. the magnet: the payout flies the coins while the numbers stay up
  await S.wait(R4.magnetAfterMs);
  S.emit('show:magnet', { seat: winners[0] ?? null, seats: winners });
}

/**
 * WP-06 item 3: make the showdown's bolt layer at the start (hidden), so its shaders are compiled in the background
 * long before the first showdown (it used to link 18 ms of shader in the middle of the first strike).
 * @param {any} stage
 */
export function prepareShowdown(stage) {
  return boltFor(/** @type {any} */ ({ stage, pot: stage?.pot }));
}
/** the showdown's bolts, made on first use (or by prepareShowdown at the start) */
/** @type {ReturnType<typeof createShowdownBolt> | null} */ let boltLayer = null;
/** @param {import('./draw.js').Show} S */
function boltFor(S) {
  if (boltLayer || !S.stage?.ctx?.scene || !S.pot?.anim) return boltLayer;
  try {
    boltLayer = createShowdownBolt({ scene: S.stage.ctx.scene, anim: S.pot.anim, wake: r => S.stage.ctx.wake?.(r) });
    const g = /** @type {any} */ (globalThis); if (g.__vc) g.__vc.showdownBolt = boltLayer;
  } catch (e) { console.warn('[showdown] no bolt', e); }
  return boltLayer;
}

/** the scene's kick at the slam: exposure and bloom up and back (one animator run) @param {import('./draw.js').Show} S @param {number} ms */
function kick(S, ms) {
  const ctx = S.stage?.ctx, R = ctx?.renderer; if (!R || !S.pot?.anim) return;
  const bp = /** @type {any} */ (ctx.post)?.bloomPass;
  const e0 = R.toneMappingExposure, b0 = bp?.strength ?? 0;
  void S.pot.anim.run(ms, (/** @type {number} */ k) => {
    const s = k < 0.15 ? k / 0.15 : Math.pow(1 - (k - 0.15) / 0.85, 2);
    R.toneMappingExposure = e0 * (1 + 0.7 * s);
    if (bp) bp.strength = b0 + 0.9 * s;
    if (k >= 1) { R.toneMappingExposure = e0; if (bp) bp.strength = b0; }
  }, 'show:kick');
}

/**
 * The gilded edge round winning deboss panels.
 * @param {{ctx: any, layout: () => any, anim: any, cfg: any}} o
 */
export function createGild(o) {
  const C = o.cfg.showdown;
  const mat = new THREE.MeshBasicMaterial({ name: 'b3:gild', color: C.gildColour, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
  mesh.name = 'b3:gild'; mesh.renderOrder = 6; mesh.visible = false; mesh.frustumCulled = false;
  o.ctx.scene.add(mesh);
  /** @type {number[]} */ let seats = [];
  let key = '';

  /** frames for these seats: an outer and an inner rectangle each, joined as a quad strip */
  function build() {
    const L = o.layout();
    const pos = [], idx = [];
    for (const s of seats) {
      const r = L?.seats?.[s]?.deboss;
      if (!r) continue;
      const outer = rectCorners({ ...r, w: r.w + 2 * (C.gildPadCm + C.gildWidthCm), h: r.h + 2 * (C.gildPadCm + C.gildWidthCm) });
      const inner = rectCorners({ ...r, w: r.w + 2 * C.gildPadCm, h: r.h + 2 * C.gildPadCm });
      const v0 = pos.length / 3;
      for (let i = 0; i < 4; i++) { pos.push(outer[i].x, outer[i].y, 0.06, inner[i].x, inner[i].y, 0.06); }
      for (let i = 0; i < 4; i++) {
        const a = v0 + i * 2, b = v0 + ((i + 1) % 4) * 2;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    mesh.geometry.dispose();
    mesh.geometry = g;
  }
  const api = {
    mesh,
    /** Gild these seats' panels (fades in); [] fades them out. @param {number[]} list */
    set(list) {
      const next = [...new Set(list ?? [])].sort((a, b) => a - b);
      const k = next.join(',');
      if (k === key) return;
      if (!next.length) { api.clear(); return; }
      key = k; seats = next; build();
      mesh.visible = true;
      void o.anim.run(C.gildMs, (/** @type {number} */ t) => { mat.opacity = 0.92 * t; }, 'b3:gild');
    },
    clear() {
      if (!seats.length) return Promise.resolve();
      key = ''; seats = [];
      return o.anim.run(C.gildMs, (/** @type {number} */ t) => { mat.opacity = 0.92 * (1 - t); if (t >= 1) mesh.visible = false; }, 'b3:gild');
    },
    /** rebuild after a seat change */
    relayout() { if (seats.length) build(); },
    get seats() { return [...seats]; },
    dispose() { o.ctx.scene.remove(mesh); mesh.geometry.dispose(); mat.dispose(); },
  };
  return api;
}
