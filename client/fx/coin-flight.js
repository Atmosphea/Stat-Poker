// @ts-check
/**
 * WP-08 (round 4) item 110, lane P: the pot's coins visibly travel to the winner.
 *
 * the owner: "'The pot is pulled to the winner' but no coins are seen moving." At the payout the pot pours out of the
 * chalice as real coins (the towers' own coin geometry and metal, three instanced meshes, one per kind, shown only
 * while they fly): each coin leaves the bowl's rim, flies a high arc with a tumble and lands on the winner's bank,
 * one after another over ~2 s. Each landing calls `onLand(seat, knuts)` so the bank's number counts up as the coins
 * arrive (lane P's r2p.js holds the bank figure back meanwhile) and the chalice's pot figure counts down.
 * A split pot flies to every winner at once, in proportion to their shares.
 *
 * Draw calls: 0 when idle (meshes hidden), at most 4 while flying (three coin kinds and one glow).
 */
import * as THREE from 'three';
import { COINS, KNUTS } from '../../shared/config.js';
import { COIN_FLAT, coinGeometry } from '../table/coins-mesh.js';
import { createAnimator } from './animator.js';

/** @typedef {'G'|'S'|'K'} Kind */

/**
 * How many coins of each kind stand for `knuts` (the fewest coins, then capped at `max`, biggest kinds kept, at least
 * one coin for any amount). Pure. @param {number} knuts @param {number} max @returns {Kind[]}
 */
export function flightCoins(knuts, max) {
  const k = Math.max(0, Math.floor(Number(knuts) || 0));
  if (!k) return [];
  const G = Math.floor(k / KNUTS.G), r = k - G * KNUTS.G, S = Math.floor(r / KNUTS.S), K = r - S * KNUTS.S;
  /** @type {Kind[]} */ const out = [];
  // a few of each kind present, so you see gold, silver and bronze; never more than `max`
  const want = { G: Math.min(G, Math.ceil(max * 0.4)), S: Math.min(S, Math.ceil(max * 0.35)), K: Math.min(K, Math.ceil(max * 0.35)) };
  // a small pot still flies a stream you can see (at least `min` coins: its value spread over more small coins)
  const min = Math.min(max, 14);
  let total = want.G + want.S + want.K;
  if (total < min) { const add = Math.min(min - total, Math.max(0, k - total)); want.K += add; total += add; }
  for (const kind of /** @type {Kind[]} */ (['G', 'S', 'K'])) for (let i = 0; i < want[kind] && out.length < max; i++) out.push(kind);
  return out.length ? out : ['K'];
}

/** Split `knuts` over `n` landings as whole numbers that add up exactly. Pure. @param {number} knuts @param {number} n */
export function landingShares(knuts, n) {
  if (n <= 0) return [];
  const base = Math.floor(knuts / n), extra = knuts - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0));
}

/**
 * @param {{stage: any, cfg: {flightMs: number, flightSpreadMs: number, maxCoins: number, arcCm: number}}} o
 */
export function createCoinFlight(o) {
  const stage = o.stage, ctx = stage.ctx, C = o.cfg;
  const anim = createAnimator(ctx);
  const root = new THREE.Group(); root.name = 'r4:coin-flight';
  ctx.scene.add(root);
  /** @type {Record<Kind, THREE.InstancedMesh>} */ const meshes = /** @type {any} */ ({});
  const towerMeshes = stage.table?.pieces?.towers?.meshes ?? stage.table?.towers?.meshes ?? null;
  for (const c of COINS) {
    const k = /** @type {Kind} */ (c.id);
    const src = towerMeshes?.[k];
    const geo = src?.geometry ?? (() => { try { return coinGeometry(k); } catch { return new THREE.CylinderGeometry(c.diameterCm / 2, c.diameterCm / 2, 0.5, 24); } })();
    const mat = src?.material ?? new THREE.MeshStandardMaterial({ color: k === 'G' ? '#e7b53c' : k === 'S' ? '#d6dbe2' : '#b8733a', metalness: 0.9, roughness: 0.3 });
    const m = new THREE.InstancedMesh(geo, mat, C.maxCoins * 4);
    // (scaled up to 1.75 × in the air: the matrices carry it)
    m.name = 'r4:flight:' + k; m.count = 0; m.visible = false; m.frustumCulled = false; m.castShadow = false; m.renderOrder = 4;
    root.add(m); meshes[k] = m;
  }
  /** @type {{kind: Kind, from: THREE.Vector3, to: THREE.Vector3, delay: number, ms: number, spin: THREE.Vector3, landed: boolean, seat: number, knuts: number}[]} */
  let coins = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  // a warm glow on every flying coin (one points draw), so the stream reads even small and far away
  const glowGeo = new THREE.BufferGeometry();
  const glowPos = new Float32Array(C.maxCoins * 4 * 3);
  glowGeo.setAttribute('position', new THREE.BufferAttribute(glowPos, 3));
  const glowMat = new THREE.PointsMaterial({ color: '#ffd27a', size: 22, sizeAttenuation: false, transparent: true, opacity: 0.55, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, toneMapped: false,
    map: (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); if (g) { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,220,140,.6)'); r.addColorStop(1, 'rgba(255,180,60,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); } const t = new THREE.CanvasTexture(c); return t; })() });
  const glow = new THREE.Points(glowGeo, glowMat);
  glow.name = 'r4:flight:glow'; glow.frustumCulled = false; glow.visible = false; glow.renderOrder = 5;
  root.add(glow);
  const sc = new THREE.Vector3();
  let flying = 0, lastFlight = { coins: 0, seats: /** @type {number[]} */ ([]), ms: 0 };

  /** where a seat's bank is (its coin towers), table cm */
  function bankPoint(/** @type {number} */ seat, /** @type {Kind} */ kind) {
    const top = /** @type {any} */ (globalThis).__vc?.coins?.towerTop?.(seat, kind);
    if (top && Number.isFinite(top.x)) return new THREE.Vector3(top.x, top.y, (top.z ?? 0.5) + 0.3);
    const s = stage.layout?.()?.seats?.[seat];
    const b = s?.bankCounter ?? s?.bank ?? s?.deboss ?? { x: 0, y: 0 };
    return new THREE.Vector3(b.x, b.y, 0.8);
  }

  /**
   * Fly the pot out of the chalice to its winners.
   * @param {{winners: number[], shares: number[], amount: number}[]} pots
   * @param {(seat: number, knuts: number) => void} onLand
   * @returns {Promise<void>}
   */
  function fly(pots, onLand) {
    const b = stage.pot?.anchors?.bowl?.() ?? { x: 0, y: 0, z: 10 };
    const g = stage.pot?.chalice?.active ? stage.pot.chalice.geometry?.()?.bowl : null;
    const rimZ = g?.rimZ ?? b.z + 2.4, rimR = (g?.innerR ?? 6.6) * 0.8;
    coins = [];
    /** @type {Set<number>} */ const seats = new Set();
    for (const pt of pots) {
      const ws = pt.winners ?? []; if (!ws.length || !(pt.amount > 0)) continue;
      const wsum = ws.reduce((a, _w, i) => a + Math.max(0, pt.shares?.[i] ?? 1), 0) || ws.length;
      ws.forEach((w, i) => {
        const part = Math.round(pt.amount * Math.max(0, pt.shares?.[i] ?? 1) / wsum);
        if (part <= 0) return;
        seats.add(w);
        const kinds = flightCoins(part, Math.max(4, Math.floor(C.maxCoins / ws.length)));
        const shares = landingShares(part, kinds.length);
        kinds.forEach((kind, j) => {
          const a = Math.random() * Math.PI * 2, r = rimR * Math.sqrt(Math.random());
          const to = bankPoint(w, kind);
          to.x += (Math.random() - 0.5) * 3; to.y += (Math.random() - 0.5) * 3;
          coins.push({
            kind, seat: w, knuts: shares[j], landed: false,
            from: new THREE.Vector3(b.x + Math.cos(a) * r, b.y + Math.sin(a) * r, rimZ + 0.5),
            to, delay: kinds.length > 1 ? (j / (kinds.length - 1)) * C.flightSpreadMs : 0,
            ms: C.flightMs * (0.85 + Math.random() * 0.3),
            spin: new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 6),
          });
        });
      });
    }
    if (!coins.length) return Promise.resolve();
    const total = Math.max(...coins.map(c => c.delay + c.ms)) + 60;
    lastFlight = { coins: coins.length, seats: [...seats], ms: Math.round(total) };
    flying++;
    for (const m of Object.values(meshes)) m.visible = true;
    glow.visible = true;
    const list = coins;
    return anim.run(total, (/** @type {number} */ k) => {
      const t = k * total;
      /** @type {Record<Kind, number>} */ const n = { G: 0, S: 0, K: 0 };
      let gi = 0;
      for (const c of list) {
        const u = (t - c.delay) / c.ms;
        if (u >= 1 && !c.landed) { c.landed = true; try { onLand(c.seat, c.knuts); } catch (err) { console.error(err); } }
        if (u <= 0 || u >= 1) continue;
        // a high arc: rises out of the bowl, falls onto the bank; eased so it leaves fast and lands with a drop
        const s = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
        p.lerpVectors(c.from, c.to, s);
        const d = Math.hypot(c.to.x - c.from.x, c.to.y - c.from.y);
        p.z += Math.sin(Math.PI * u) * (C.arcCm + d * 0.12);
        e.set(c.spin.x * u, c.spin.y * u, c.spin.z * u);
        q.setFromEuler(e).multiply(COIN_FLAT);
        // bigger in the air (it rises toward you), its own size as it lands
        sc.setScalar(1 + 0.75 * Math.sin(Math.PI * Math.min(1, u * 1.1)));
        m4.compose(p, q, sc);
        glowPos[gi * 3] = p.x; glowPos[gi * 3 + 1] = p.y; glowPos[gi * 3 + 2] = p.z; gi++;
        const mesh = meshes[c.kind];
        mesh.setMatrixAt(n[c.kind]++, m4);
      }
      for (const kind of /** @type {Kind[]} */ (['G', 'S', 'K'])) { meshes[kind].count = n[kind]; meshes[kind].instanceMatrix.needsUpdate = true; }
      glowGeo.setDrawRange(0, gi); glowGeo.attributes.position.needsUpdate = true;
      if (k >= 1) {
        for (const c of list) if (!c.landed) { c.landed = true; try { onLand(c.seat, c.knuts); } catch (err) { console.error(err); } }
        if (--flying <= 0) { flying = 0; glow.visible = false; for (const m of Object.values(meshes)) { m.count = 0; m.visible = false; } }
      }
    }, 'r4:coin-flight');
  }

  return {
    fly,
    get flying() { return flying > 0; },
    state: () => ({ flying: flying > 0, ...lastFlight, drawn: Object.fromEntries(Object.entries(meshes).map(([k, m]) => [k, m.visible ? m.count : 0])) }),
    dispose() { ctx.scene.remove(root); for (const m of Object.values(meshes)) m.dispose(); },
  };
}
