// @ts-check
/**
 * Carving the wood (WP-02 items 73–75; lane P). Replaces round 1's wood burning on the Wood background.
 *
 *   73  Click and drag on the wood (never the mat, a control or the slider box) cuts a groove: the
 *       line darkens, its walls show fresh pale wood, and the light catches the cut (the groove's own
 *       slope bends the normals).
 *   74  Hold the cut on one spot (within 1.2 cm) for more than 10 s and the wood starts to part around
 *       it: a jagged split opens, its torn edges pale and fibrous, its depth dark, still wood. It stays.
 *   75  From then on, while you keep holding, the split's tip follows the pointer with inertia (a spring
 *       with a top speed): move slowly and it keeps up, tearing along behind you; move fast and it
 *       falls behind.
 *
 * One canvas over the background plane: r = grooves, g = the split. Strokes and splits are kept in
 * this browser only (localStorage), like the old burns. Pure helper `followStep` (the tip's inertia) is
 * unit tested.
 */
import * as THREE from 'three';
import C from '../config/r2p.js';
import { addPatch } from '../kit/materials/patch.js';

const WC = C.wood;
const KEY = 'stat-poker:wood-carve';

/**
 * The split's tip chasing the pointer: a critically damped spring with a top speed. Pure.
 * @param {{x: number, y: number}} tip @param {{x: number, y: number}} target @param {number} dt seconds
 * @param {number} [k] per second @param {number} [max] cm/s @returns {{x: number, y: number, speed: number}}
 */
export function followStep(tip, target, dt, k = WC.followPerS, max = WC.maxCmPerS) {
  const dx = target.x - tip.x, dy = target.y - tip.y, d = Math.hypot(dx, dy);
  if (d < 1e-6) return { x: tip.x, y: tip.y, speed: 0 };
  let v = d * k;
  if (v > max) v = max;
  const step = Math.min(d, v * dt);
  return { x: tip.x + dx / d * step, y: tip.y + dy / d * step, speed: v };
}

/** a seeded hash for the jagged edges (the same split redraws the same) @param {number} n */
const jag = n => { const x = Math.sin(n * 91.345 + 7.13) * 43758.5453; return x - Math.floor(x); };
/** smooth 1-D noise 0…1 along a split (two octaves of interpolated hash) @param {number} x @param {number} seed */
const along = (x, seed) => {
  const o = (/** @type {number} */ v, /** @type {number} */ s2) => { const i = Math.floor(v), f = v - i, u = f * f * (3 - 2 * f); return jag(i + s2) * (1 - u) + jag(i + 1 + s2) * u; };
  return o(x / 0.9, seed) * 0.65 + o(x / 0.28, seed * 1.7 + 11) * 0.35;
};

/**
 * @param {{materials: THREE.Material[], rect: {x0: number, y0: number, w: number, h: number}, keepAwake: (fn: () => boolean) => void, wake: (r: string) => void, now: () => number, sound?: (name: string) => void}} o
 */
export function createWoodCarve(o) {
  const rect = o.rect;
  const ppc = WC.carvePx / rect.w;
  const canvas = document.createElement('canvas');
  canvas.width = WC.carvePx; canvas.height = Math.round(rect.h * ppc);
  const g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  g.fillStyle = '#000'; g.fillRect(0, 0, canvas.width, canvas.height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace; tex.flipY = false; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  const uniforms = {
    uCarve: { value: tex },
    uCarveRect: { value: new THREE.Vector4(rect.x0, rect.y0 + rect.h, rect.w, rect.h) },
    uCarveTexel: { value: new THREE.Vector2(1 / canvas.width, 1 / canvas.height) },
  };
  for (const m of o.materials) {
    addPatch(m, {
      key: 'woodCarve',
      uniforms,
      vertexHead: 'varying vec2 vcCarveW;',
      vertexBody: 'vcCarveW = (modelMatrix * vec4(position, 1.0)).xy;',
      fragmentHead: `uniform sampler2D uCarve; uniform vec4 uCarveRect; uniform vec2 uCarveTexel; varying vec2 vcCarveW;
float vcCarveH(vec2 u) { vec4 c = texture2D(uCarve, u); return c.r * 0.6 + smoothstep(0.35, 0.8, c.g) * 1.6; }`,
      afterMap: `vec2 vcCu = vec2((vcCarveW.x - uCarveRect.x) / uCarveRect.z, (uCarveRect.y - vcCarveW.y) / uCarveRect.w);
        float vcIn = step(0.0, vcCu.x) * step(vcCu.x, 1.0) * step(0.0, vcCu.y) * step(vcCu.y, 1.0);
        vec4 vcC = texture2D(uCarve, vcCu) * vcIn;
        float vcGroove = vcC.r, vcSplit = vcC.g;
        float vcHx = vcCarveH(vcCu + vec2(uCarveTexel.x, 0.0)) - vcCarveH(vcCu - vec2(uCarveTexel.x, 0.0));
        float vcHy = vcCarveH(vcCu + vec2(0.0, uCarveTexel.y)) - vcCarveH(vcCu - vec2(0.0, uCarveTexel.y));
        float vcWall = clamp(length(vec2(vcHx, vcHy)) * 2.2, 0.0, 1.0) * vcIn;
        // the groove: darker in its bottom, fresh pale wood on its walls
        diffuseColor.rgb *= 1.0 - 0.42 * vcGroove;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.55, 1.42, 1.25) + vec3(0.05, 0.035, 0.02), vcWall * (1.0 - smoothstep(0.3, 0.6, vcSplit)) * 0.7);
        // the split: torn pale fibres at its edges, dark depth inside with fibres running along it
        float vcGap = smoothstep(0.5, 0.78, vcSplit);
        float vcRim = smoothstep(0.12, 0.45, vcSplit) * (1.0 - vcGap);
        float vcFib = 0.6 + 0.4 * sin(vcCarveW.x * 9.0 + sin(vcCarveW.y * 3.1) * 2.0) * sin(vcCarveW.y * 23.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.6, 1.45, 1.2) * vcFib + vec3(0.04, 0.03, 0.015), vcRim * 0.85);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.1 * vcFib + vec3(0.018, 0.01, 0.005), vcGap);`,
      afterRoughness: 'roughnessFactor = clamp(roughnessFactor + 0.25 * vcWall + 0.4 * vcGap, 0.04, 1.0);',
      mapN: 'mapN.xy += vec2(-vcHx, -vcHy) * 1.6;',
    });
  }

  /** @type {{t: 'c'|'s', p: number[]}[]} */ let marks = load();
  function load() { try { const d = JSON.parse(localStorage.getItem(KEY) || 'null'); return d && d.v === 1 && Array.isArray(d.m) ? d.m : []; } catch { return []; } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify({ v: 1, m: marks.slice(-300) })); } catch { /* storage blocked */ } }
  const px = (/** @type {number} */ x, /** @type {number} */ y) => [(x - rect.x0) * ppc, (rect.y0 + rect.h - y) * ppc];
  let dirty = false;
  /** a groove segment @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1 */
  function groove(x0, y0, x1, y1) {
    const [a, b] = px(x0, y0), [c, d] = px(x1, y1);
    g.globalCompositeOperation = 'lighter'; g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = 'rgba(255,0,0,0.35)'; g.lineWidth = WC.carveRadiusCm * 2.4 * ppc;
    g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke();
    g.strokeStyle = 'rgba(255,0,0,0.6)'; g.lineWidth = WC.carveRadiusCm * 1.2 * ppc;
    g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke();
    g.globalCompositeOperation = 'source-over';
    dirty = true;
  }
  /** a split segment: a jagged band (its edges are continuous noise along the split: `s0` = cm from its start) @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1 @param {number} seed @param {number} [wk] @param {number} [s0] */
  function tear(x0, y0, x1, y1, seed, wk = 1, s0 = 0) {
    const L = Math.hypot(x1 - x0, y1 - y0) || 0.01, nx = -(y1 - y0) / L, ny = (x1 - x0) / L;
    const steps = Math.max(2, Math.ceil(L / 0.12));
    const left = [], right = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, d = s0 + L * t;
      const w = WC.partWidthCm * wk * (0.6 + 0.4 * along(d, seed));
      const jl = (along(d, seed * 3 + 1) - 0.5) * WC.jag * 2, jr = (along(d, seed * 5 + 2) - 0.5) * WC.jag * 2;
      left.push(px(x + nx * (w / 2 + jl), y + ny * (w / 2 + jl)));
      right.push(px(x - nx * (w / 2 + jr), y - ny * (w / 2 + jr)));
    }
    g.globalCompositeOperation = 'lighter';
    const outline = () => { g.beginPath(); [...left, ...[...right].reverse()].forEach(([X, Y], i) => (i ? g.lineTo(X, Y) : g.moveTo(X, Y))); g.closePath(); };
    // the torn rim: the outline stroked wide and soft; then the gap filled
    outline(); g.strokeStyle = 'rgba(0,255,0,0.3)'; g.lineJoin = 'miter'; g.lineWidth = WC.partWidthCm * 0.8 * ppc; g.stroke();
    outline(); g.fillStyle = 'rgba(0,255,0,0.8)'; g.fill();
    g.globalCompositeOperation = 'source-over';
    dirty = true;
  }
  /** a split's opening burst round the carving: short jagged tears out from the spot @param {number} x @param {number} y @param {number} seed */
  function burst(x, y, seed) {
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + jag(seed + k) * 0.9, len = 0.9 + jag(seed * 2 + k) * 1.4;
      tear(x, y, x + Math.cos(a) * len, y + Math.sin(a) * len, (seed + k * 13) % 997, 0.55);
    }
  }
  function redraw() {
    g.fillStyle = '#000'; g.fillRect(0, 0, canvas.width, canvas.height);
    for (const m of marks) {
      if (m.t === 'c') for (let i = 2; i < m.p.length; i += 2) groove(m.p[i - 2] / 10, m.p[i - 1] / 10, m.p[i] / 10, m.p[i + 1] / 10);
      else {
        burst(m.p[0] / 10, m.p[1] / 10, m.p[2]);
        let d = 0;
        for (let i = 5; i < m.p.length; i += 2) { const L = Math.hypot(m.p[i] - m.p[i - 2], m.p[i + 1] - m.p[i - 1]) / 10; tear(m.p[i - 2] / 10, m.p[i - 1] / 10, m.p[i] / 10, m.p[i + 1] / 10, m.p[2] % 997, 1, d); d += L; }
      }
    }
    dirty = true;
  }
  if (marks.length) redraw();

  // ── a carve in progress ───────────────────────────────────────────────────────────────
  /** @type {{t: 'c', p: number[]}|null} */ let cur = null;
  /** @type {{t: 's', p: number[]}|null} */ let split = null;
  /** the hold: where the pointer has stayed, since when */
  let hold = { x: 0, y: 0, since: 0 };
  let runLen = 0, tip = { x: 0, y: 0 }, drawn = { x: 0, y: 0 }, target = { x: 0, y: 0 }, tipSpeed = 0, down = false, lastT = o.now(), lastSound = 0;
  let partings = marks.filter(m => m.t === 's').length;
  o.keepAwake(() => down || dirty);

  return {
    canvas,
    /** @param {number} x @param {number} y */
    begin(x, y) {
      down = true; cur = { t: 'c', p: [Math.round(x * 10), Math.round(y * 10)] }; marks.push(cur);
      groove(x, y, x + 0.01, y); hold = { x, y, since: o.now() }; target = { x, y }; split = null;
      o.sound?.('wood.carve'); o.wake('wood:carve');
    },
    /** @param {number} x @param {number} y */
    to(x, y) {
      if (!down) return;
      target = { x, y };
      if (Math.hypot(x - hold.x, y - hold.y) > WC.holdRadiusCm && !split) hold = { x, y, since: o.now() };
      if (split || !cur) return; // after the parting starts, the split follows (update)
      const n = cur.p.length, lx = cur.p[n - 2] / 10, ly = cur.p[n - 1] / 10;
      if (Math.hypot(x - lx, y - ly) < 0.12) return;
      groove(lx, ly, x, y);
      cur.p.push(Math.round(x * 10), Math.round(y * 10));
      if (o.now() - lastSound > 110) { lastSound = o.now(); o.sound?.('wood.carve'); }
    },
    end() { down = false; if (cur && cur.p.length < 2) marks.pop(); cur = null; split = null; save(); },
    /** Per frame: the hold clock (item 74) and the tip's chase (item 75). */
    update() {
      const t = o.now(), dt = Math.min(0.25, (t - lastT) / 1000); lastT = t;
      if (down && !split && t - hold.since >= WC.partAfterMs) {
        const seed = Math.round(t) % 100000;
        split = { t: 's', p: [Math.round(hold.x * 10), Math.round(hold.y * 10), seed, Math.round(hold.x * 10), Math.round(hold.y * 10)] };
        marks.push(split); partings++;
        burst(hold.x, hold.y, seed);
        tip = { x: hold.x, y: hold.y }; drawn = { ...tip }; runLen = 0;
        o.sound?.('wood.split');
      }
      if (down && split) {
        const nxt = followStep(tip, target, dt);
        tipSpeed = nxt.speed;
        tip = { x: nxt.x, y: nxt.y };
        // the tear is drawn in steps of 0.2 cm behind the moving tip
        if (Math.hypot(tip.x - drawn.x, tip.y - drawn.y) > 0.2) {
          const L = Math.hypot(tip.x - drawn.x, tip.y - drawn.y);
          tear(drawn.x, drawn.y, tip.x, tip.y, split.p[2] % 997, 1, runLen); runLen += L;
          split.p.push(Math.round(tip.x * 10), Math.round(tip.y * 10));
          drawn = { x: tip.x, y: tip.y };
          if (t - lastSound > 380) { lastSound = t; o.sound?.('wood.split'); }
        }
      }
      if (dirty) { tex.needsUpdate = true; dirty = false; }
      return down;
    },
    clear() { marks = []; save(); redraw(); },
    /** GPU bytes (pass 3 accounting): the carve canvas texture */
    bytes: () => canvas.width * canvas.height * 4,
    state: () => ({ down, holdMs: down ? Math.round(o.now() - hold.since) : 0, parting: !!split, partings, tip: split ? { x: +tip.x.toFixed(2), y: +tip.y.toFixed(2) } : null, target: { x: +target.x.toFixed(2), y: +target.y.toFixed(2) }, lagCm: split ? +Math.hypot(target.x - tip.x, target.y - tip.y).toFixed(2) : 0, tipSpeed: +tipSpeed.toFixed(2), marks: marks.length }),
    /** Tests: pretend the hold started `ms` ago. @param {number} ms */
    ageHold(ms) { hold.since -= ms; },
    restore() { tex.needsUpdate = true; },
  };
}
