// @ts-check
/**
 * Procedural, tiling texture sets for the mats and the marble fallback (lane A5). Drawn on the CPU
 * from one seed so they work everywhere (the browser, Node unit tests, after a context restore) and
 * are byte-identical for a seed. Each set: albedo (sRGB RGBA), normal (tangent space, +y up),
 * roughness (in G, as three reads it). All periods divide the size, so every map tiles exactly.
 *
 *   velvet   neutral grey pile (the host's hue is the material colour): fine fibre noise, crushed
 *            patches, soft creases
 *   jute     a plain weave of thick, hairy threads (no Assetz texture: questions/a5.md)
 *   lox      a code recreation of the fur pelt (tapered hair strokes on a flow field)
 *   paper    cream fibres and two faint creases (until the kit's GPU paper is ready)
 *   marble   a code recreation of black marble (warped veins, cracks, gold threads)
 * the owner (2026-11-20): "code recreations, not real photos": the Assetz pictures are reference only.
 */

/** Mulberry32: a small seeded generator. @param {number} seed */
export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A tiling value-noise field: `period` lattice cells across the texture, smooth interpolation.
 * @param {() => number} rnd @param {number} period
 * @returns {(u: number, v: number) => number} u, v in 0–1 (wrapping); returns 0–1
 */
export function valueNoise(rnd, period) {
  const P = Math.max(1, Math.round(period));
  const g = new Float32Array(P * P);
  for (let i = 0; i < g.length; i++) g[i] = rnd();
  return (u, v) => {
    const x = (((u % 1) + 1) % 1) * P, y = (((v % 1) + 1) % 1) * P;
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const x0 = ix % P, y0 = iy % P, x1 = (ix + 1) % P, y1 = (iy + 1) % P;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = g[y0 * P + x0], b = g[y0 * P + x1], c = g[y1 * P + x0], d = g[y1 * P + x1];
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}

/**
 * Fractal sum of tiling value noise (each octave's period doubles, so it still tiles).
 * @param {() => number} rnd @param {number} period @param {number} octaves @param {number} [gain]
 */
export function fbm(rnd, period, octaves, gain = 0.5) {
  const layers = Array.from({ length: octaves }, (_, k) => valueNoise(rnd, period * 2 ** k));
  let norm = 0; for (let k = 0; k < octaves; k++) norm += gain ** k;
  return (/** @type {number} */ u, /** @type {number} */ v) => { let s = 0; for (let k = 0; k < octaves; k++) s += layers[k](u, v) * gain ** k; return s / norm; };
}

/** @param {number} v */
const c255 = v => (v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255));
/** @param {number} v */
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Pack a height field (and albedo/roughness callbacks) into the three RGBA maps.
 * @param {number} N @param {Float32Array} H heights 0–1 @param {number} strength normal strength
 * @param {(i: number, h: number) => [number, number, number]} albedo @param {(i: number, h: number) => number} rough
 */
function pack(N, H, strength, albedo, rough) {
  const A = new Uint8Array(N * N * 4), Nm = new Uint8Array(N * N * 4), R = new Uint8Array(N * N * 4);
  const at = (/** @type {number} */ x, /** @type {number} */ y) => H[((y + N) % N) * N + ((x + N) % N)];
  const k = strength * N / 256;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, j = i * 4, h = H[i];
    const dx = (at(x + 1, y) - at(x - 1, y)) * k, dy = (at(x, y + 1) - at(x, y - 1)) * k;
    // texture rows: y grows with v (DataTexture rows are bottom-up with flipY false), so +y is up
    let nx = -dx, ny = -dy, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    Nm[j] = c255(nx * 0.5 + 0.5); Nm[j + 1] = c255(ny * 0.5 + 0.5); Nm[j + 2] = c255(nz * 0.5 + 0.5); Nm[j + 3] = 255;
    const [r, g, b] = albedo(i, h);
    A[j] = c255(r); A[j + 1] = c255(g); A[j + 2] = c255(b); A[j + 3] = 255;
    const ro = c255(rough(i, h));
    R[j] = ro; R[j + 1] = ro; R[j + 2] = 0; R[j + 3] = 255;
  }
  return { size: N, albedo: A, normal: Nm, rough: R };
}

/** @typedef {{size: number, albedo: Uint8Array, normal: Uint8Array, rough: Uint8Array}} MapSet */

/** Velvet pile: neutral, the host's hue is the colour. @param {number} N @param {number} seed @returns {MapSet} */
export function velvet(N, seed) {
  const rnd = mulberry(seed ^ 0x5e1e7);
  const fibre = valueNoise(rnd, Math.min(N / 2, 384)), fibre2 = valueNoise(rnd, Math.min(N / 2, 192));
  const crush = fbm(rnd, 6, 4), crease = fbm(rnd, 3, 4), warp = fbm(rnd, 4, 3);
  const H = new Float32Array(N * N), L = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N, v = (y + 0.5) / N, i = y * N + x;
    const f = fibre(u, v) * 0.6 + fibre2(u, v) * 0.4;
    const c = crush(u, v);
    // creases: thin ridges where a warped noise crosses 0.5
    const w = warp(u, v);
    const cr = Math.exp(-Math.pow((crease(u + w * 0.15, v - w * 0.1) - 0.5) * 18, 2));
    H[i] = 0.6 * f + 0.2 * c - 0.2 * cr;
    // crushed pile is darker; fibres flicker
    L[i] = 0.8 + 0.05 * (c - 0.5) * 2 + 0.12 * (f - 0.5) - 0.08 * cr;
  }
  return pack(N, H, 2.2, i => { const l = clamp01(L[i]); return [l, l, l]; }, (i, h) => 0.88 + 0.1 * (1 - h));
}

/** Plain-weave jute. @param {number} N @param {number} seed @returns {MapSet} */
export function jute(N, seed) {
  const rnd = mulberry(seed ^ 0x1a7e);
  const threads = Math.max(8, Math.round(N / 16)); // threads per repeat each way
  const hair = valueNoise(rnd, Math.min(N / 2, 256)), slub = fbm(rnd, 8, 3), tone = fbm(rnd, 4, 3);
  const jitter = Float32Array.from({ length: threads * 2 }, () => rnd());
  const H = new Float32Array(N * N), L = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, u = (x + 0.5) / N, v = (y + 0.5) / N;
    const gx = u * threads, gy = v * threads, ix = Math.floor(gx), iy = Math.floor(gy);
    const fx = gx - ix, fy = gy - iy;
    const warpUp = (ix + iy) % 2 === 0;
    // round thread profiles; the one on top bulges at the middle of its float
    const warpH = Math.sqrt(Math.max(0, 1 - Math.pow((fx - 0.5) * 2.1, 2))) * (0.7 + 0.3 * Math.sin(Math.PI * fy) * (warpUp ? 1 : -0.6));
    const weftH = Math.sqrt(Math.max(0, 1 - Math.pow((fy - 0.5) * 2.1, 2))) * (0.7 + 0.3 * Math.sin(Math.PI * fx) * (warpUp ? -0.6 : 1));
    const top = warpUp ? warpH : weftH, under = warpUp ? weftH : warpH;
    const h = Math.max(top, under * 0.75);
    const onWarp = top === warpH ? warpUp : !warpUp;
    // fibres along the thread: noise stretched along its direction
    const fib = onWarp ? hair(u + jitter[ix], v * 4) : hair(u * 4, v + jitter[threads + iy]);
    const s = slub(u, v);
    H[i] = h * (0.8 + 0.2 * s) + 0.12 * fib;
    L[i] = (0.45 + 0.5 * h) * (0.85 + 0.25 * (fib - 0.5)) * (0.9 + 0.2 * tone(u, v)) * (h < 0.05 ? 0.4 : 1);
  }
  return pack(N, H, 6, i => { const l = clamp01(L[i]); return [l, l * 0.92, l * 0.82]; }, (i, h) => 0.94 - 0.06 * h);
}

/**
 * Lox pelt, a code recreation of the mockup's fur mat (Lox.jpeg and Mockup.JPG are reference
 * only): thousands of tapered hair strokes laid along a slowly curling flow field, in clumps that
 * each lean their own way. Dark rust roots, warm copper shafts, pale gold tips; the hair's height
 * makes the normal map, so the light rakes across the lay of the fur.
 * @param {number} N @param {number} seed @returns {MapSet}
 */
export function lox(N, seed) {
  const rnd = mulberry(seed ^ 0x10c5);
  const flow = fbm(rnd, 3, 3), clumpN = fbm(rnd, 6, 2), tone = fbm(rnd, 2, 3), fine = valueNoise(rnd, Math.min(N / 2, 128));
  const H = new Float32Array(N * N), T = new Float32Array(N * N);
  // base: a dense undercoat so no skin shows through
  for (let i = 0; i < N * N; i++) { const x = i % N, y = (i / N) | 0; H[i] = 0.18 + 0.12 * fine((x + 0.5) / N * 4, (y + 0.5) / N * 4); T[i] = 0.1; }
  const strokes = Math.round(N * N * 0.16);
  const scale = N / 512;
  for (let k = 0; k < strokes; k++) {
    let x = rnd() * N, y = rnd() * N;
    const u = x / N, v = y / N;
    // the lay: mostly along +x, curling with the flow field, each clump leaning its own way
    let ang = (flow(u, v) - 0.5) * 2.4 + (clumpN(u, v) - 0.5) * 1.4;
    const len = (10 + rnd() * 16) * scale, w = 0.55 + rnd() * 0.5;
    const lift = 0.55 + 0.45 * rnd();
    const steps = Math.max(2, Math.round(len));
    for (let s2 = 0; s2 < steps; s2++) {
      const t = s2 / steps;
      const h = lift * (0.35 + 0.65 * t) * (1 - Math.pow(t, 6)); // rises from the root, tapers at the tip
      const ix = ((Math.round(x) % N) + N) % N, iy = ((Math.round(y) % N) + N) % N;
      const i = iy * N + ix;
      if (h > H[i]) { H[i] = h; T[i] = t; }
      if (w > 0.8) { const j = iy * N + (ix + 1) % N; if (h * 0.85 > H[j]) { H[j] = h * 0.85; T[j] = t; } }
      ang += (rnd() - 0.5) * 0.06;
      x += Math.cos(ang); y += Math.sin(ang) * 0.6;
    }
  }
  const L = new Float32Array(N * N);
  return pack(N, H, 5, i => {
    const x = i % N, y = (i / N) | 0, t = T[i], h = H[i];
    const g = tone((x + 0.5) / N, (y + 0.5) / N);
    // root rust → copper shaft → pale gold tip, shaded by height (the deep gaps are dark)
    const root = [0.19, 0.075, 0.035], shaft = [0.52, 0.24, 0.11], tip = [0.86, 0.6, 0.34];
    const a = t < 0.6 ? t / 0.6 : 1, b = t < 0.6 ? 0 : (t - 0.6) / 0.4;
    const c = [0, 1, 2].map(k => (root[k] + (shaft[k] - root[k]) * a) * (1 - b) + tip[k] * b);
    const shade = 0.35 + 0.85 * h;
    // broad tonal swaths, as a real pelt has where the hair lies differently
    const var_ = 0.7 + 0.6 * g;
    void L;
    return [c[0] * shade * var_, c[1] * shade * var_, c[2] * shade * var_];
  }, (i, h) => 0.82 - 0.22 * T[i] * h);
}

/** Cream paper with fibres and two creases (until the kit's GPU paper is ready). @param {number} N @param {number} seed @returns {MapSet} */
export function paper(N, seed) {
  const rnd = mulberry(seed ^ 0xa9e7);
  const fib = valueNoise(rnd, Math.min(N / 2, 256)), cloud = fbm(rnd, 4, 4);
  const H = new Float32Array(N * N), L = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, u = (x + 0.5) / N, v = (y + 0.5) / N;
    const f = fib(u * 2, v * 0.5), c = cloud(u, v);
    const crease = Math.exp(-Math.pow((u - 0.37) * 120, 2)) + Math.exp(-Math.pow((v - 0.62) * 120, 2));
    H[i] = 0.3 * f + 0.5 * c - 0.4 * crease;
    L[i] = 0.86 + 0.06 * (c - 0.5) + 0.04 * (f - 0.5) - 0.05 * crease;
  }
  return pack(N, H, 1.5, i => { const l = clamp01(L[i]); return [l, l * 0.93, l * 0.78]; }, () => 0.85);
}

/**
 * Tiling Worley edges: distance to the nearest cell border (F2 − F1) over a P × P grid, wrapping.
 * @param {() => number} rnd @param {number} P
 */
function worleyEdge(rnd, P) {
  const px = Float32Array.from({ length: P * P }, () => rnd()), py = Float32Array.from({ length: P * P }, () => rnd());
  return (/** @type {number} */ u, /** @type {number} */ v) => {
    const x = (((u % 1) + 1) % 1) * P, y = (((v % 1) + 1) % 1) * P, ix = Math.floor(x), iy = Math.floor(y);
    let f1 = 9, f2 = 9;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx, cy = iy + dy, k = (((cy % P) + P) % P) * P + (((cx % P) + P) % P);
      const d = Math.hypot(cx + px[k] - x, cy + py[k] - y);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
    }
    return f2 - f1;
  };
}

/**
 * Black marble, a code recreation (BlackMarble.png, Mockup.JPG and Mockup2.png are reference
 * only; the owner 2026-11-20: "stone with slight chips, a soft churning of white in the black, the
 * texture waving slowly"). This map is the stone: a polished green-black ground with fine grain,
 * cloudy depth, a few faint ghost veins, and slight chips (small shallow pits with crisp,
 * slightly paler rims, rough inside). The churning white and its slow wave are drawn live by the
 * background shader (background.js), so they can move.
 * @param {number} N @param {number} seed @returns {MapSet}
 */
export function marble(N, seed) {
  const rnd = mulberry(seed ^ 0x3a7b1e);
  const warp1 = fbm(rnd, 2, 5), warp2 = fbm(rnd, 2, 5), cloud = fbm(rnd, 3, 5), grain = valueNoise(rnd, Math.min(N / 2, 192)), grain2 = fbm(rnd, 32, 2);
  const crack = worleyEdge(rnd, 9), mask = fbm(rnd, 4, 3);
  const H = new Float32Array(N * N), V = new Float32Array(N * N), C = new Float32Array(N * N), P = new Float32Array(N * N), R = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, u = (x + 0.5) / N, v = (y + 0.5) / N;
    const wx = warp1(u, v) - 0.5, wy = warp2(u, v) - 0.5;
    // ghost veins: faint, soft, under the polish
    const t1 = Math.sin((u * 2 + v + wx * 2.6) * Math.PI * 2 + wy * 5);
    const ce = crack(u + wx * 0.15, v + wy * 0.15);
    const ghost = 0.35 * Math.pow(1 - Math.abs(t1), 22) + 0.25 * Math.exp(-ce * ce * 1800) * Math.max(0, mask(u, v) * 2 - 1);
    V[i] = clamp01(ghost); C[i] = cloud(u, v);
    H[i] = 0.5 + 0.06 * (grain(u * 2, v * 2) - 0.5) + 0.04 * (grain2(u, v) - 0.5);
  }
  // slight chips: shallow pits with a crisp edge, wrapped so the map still tiles
  const chips = Math.round(N * N / 2600);
  for (let k = 0; k < chips; k++) {
    const cx = rnd() * N, cy = rnd() * N, r = (0.8 + Math.pow(rnd(), 3) * 4.5) * N / 512, depth = 0.25 + 0.35 * rnd();
    const sx = 0.6 + rnd() * 0.8, rot = rnd() * Math.PI, ph1 = rnd() * 6.28, ph2 = rnd() * 6.28, ph3 = rnd() * 6.28;
    const ext = Math.ceil(r * 1.6) + 1;
    for (let dy = -ext; dy <= ext; dy++) for (let dx = -ext; dx <= ext; dx++) {
      const qx = (dx * Math.cos(rot) + dy * Math.sin(rot)) / sx, qy = -dx * Math.sin(rot) + dy * Math.cos(rot);
      const th = Math.atan2(qy, qx);
      const ragged = 1 + 0.16 * Math.sin(2 * th + ph1) + 0.1 * Math.sin(3 * th + ph2) + 0.05 * Math.sin(7 * th + ph3);
      const d = Math.hypot(qx, qy) / (r * ragged);
      if (d > 1.35) continue;
      const ix = ((Math.floor(cx) + dx) % N + N) % N, iy = ((Math.floor(cy) + dy) % N + N) % N, i = iy * N + ix;
      if (d < 1) { H[i] -= depth * (1 - d * d) ; P[i] = Math.max(P[i], 1 - d * 0.3); R[i] = Math.max(R[i], 1); }
      else { P[i] = Math.max(P[i], 0.35 * (1.35 - d) / 0.35); }
    }
  }
  return pack(N, H, 1.6, i => {
    const c = C[i], k = V[i], p = P[i];
    const base = [0.02 + 0.026 * c, 0.026 + 0.03 * c, 0.024 + 0.026 * c];
    const vc = [0.5, 0.5, 0.47];
    // chip faces are broken stone: paler and matte
    return [0, 1, 2].map(j => base[j] + (vc[j] - base[j]) * k * 0.5 + 0.035 * p);
  }, i => 0.1 + 0.06 * (1 - C[i]) + 0.55 * R[i]);
}

/** Every generator by name. */
export const GENERATORS = { velvet, jute, lox, paper, marble };
