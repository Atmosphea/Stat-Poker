#!/usr/bin/env node
// @ts-check
/**
 * Asset processing (lane A5, assets.md "Intake"): assets/source → assets/build with sharp.
 *
 *   node tools/process-assets.mjs            process every texture the game uses, write build/report.json
 *   node tools/process-assets.mjs --check    only measure the seams of what is already in build/
 *   node tools/process-assets.mjs --chalice  only the owner's chalice GLBs (WP-02 lane P, items 60, 61, 81)
 *
 * The chalice (chalice_glb/chalice_<n>p.glb, n = 2…8, read-only source, ~2.8 MB each): the seven
 * files carry the same three 1K PNG maps (base colour, normal, ORM), so each is rewritten to a
 * geometry-only GLB in assets/build/chalice/ (~0.6 MB) and the maps are written once as WebP. The
 * client loads only the file for the table's seat count plus the shared maps (client/pot/chalice-glb.js).
 *
 * Per texture: crop (where the picture holds more than the material), remove baked grid lines,
 * make it tile (offset and blend), resize to a power of two (at most 2,048 px), write WebP at
 * quality 85. Where only a colour picture exists, a normal map (Sobel on luminance) and a
 * roughness map (from local contrast) are derived and named `*-normal.derived.webp` /
 * `*-rough.derived.webp`. Each texture gets a 2 × 2 tiling preview in build/check/ and a seam score:
 * the colour step across the wrap edge compared with the steps between neighbouring pixels
 * in the picture's own 95th percentile (under 1.25 passes: the seam is no stronger than the
 * picture's ordinary edges).
 *
 * Numbers live in TEXTURES below (lane A5, from assets.md). Source files are never written.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'assets/source');
const OUT = path.join(ROOT, 'assets/build');
const CHECK = path.join(OUT, 'check');

/** assets.md: power of two, at most 2,048 px, WebP 85 */
const MAX_PX = 2048;
const QUALITY = 85;
/** seam score under this passes (lane A5) */
export const SEAM_PASS = 1.25;

/**
 * @typedef {{ id: string, file: string, crop?: {left: number, top: number, width: number, height: number},
 *   size: number, degrid?: boolean, blend: number, normalStrength: number, roughBase: number, roughGain: number }} Spec
 */
/** @type {Spec[]} */
export const TEXTURES = [
  // Lox pelt: the 171 × 156 crop of the mockup's mat; the right-hand 40 px are a dark shadow, so the
  // clean 128 × 128 at the top left is used and grown to 512 (more would only be blur; the shader
  // adds hair-scale detail on top)
  { id: 'lox', file: 'Lox.jpeg', crop: { left: 0, top: 0, width: 128, height: 128 }, size: 512, blend: 0.3, normalStrength: 2.2, roughBase: 0.62, roughGain: 1.6 },
  // Black marble: 339 × 336 with a baked tile grid (dark lines); the lines are filled in, then it is
  // made to tile and grown to 1,024 (the background budget is 24 MB; this set is ~11 MB)
  { id: 'marble', file: 'BlackMarble.png', crop: { left: 1, top: 1, width: 336, height: 334 }, size: 1024, degrid: true, blend: 0.28, normalStrength: 1.4, roughBase: 0.22, roughGain: 1.2 },
];

/** @param {number} v */
const clamp255 = v => (v < 0 ? 0 : v > 255 ? 255 : v);

/**
 * Fill in baked dark grid lines: any row or column whose mean luminance is well under its
 * neighbourhood's median is replaced by interpolating the nearest clean rows/columns.
 * @param {Buffer} d RGB @param {number} W @param {number} H @returns {{rows: number[], cols: number[]}}
 */
export function degrid(d, W, H) {
  const lum = (/** @type {number} */ i) => 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
  const colM = new Float64Array(W), rowM = new Float64Array(H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const l = lum((y * W + x) * 3); colM[x] += l / H; rowM[y] += l / W; }
  /** @param {Float64Array} m */
  const mark = m => {
    const out = [];
    for (let i = 0; i < m.length; i++) {
      const win = []; for (let k = -10; k <= 10; k++) if (k && i + k >= 0 && i + k < m.length) win.push(m[i + k]);
      win.sort((a, b) => a - b);
      if (m[i] < 0.72 * win[win.length >> 1]) out.push(i);
    }
    // widen by one each side (the lines are anti-aliased)
    const s = new Set(); for (const i of out) for (let k = -1; k <= 1; k++) if (i + k >= 0 && i + k < m.length) s.add(i + k);
    return [...s].sort((a, b) => a - b);
  };
  const rows = mark(rowM), cols = mark(colM);
  const rs = new Set(rows), cs = new Set(cols);
  // columns first, then rows (crossings use the already-filled columns)
  for (const x of cols) {
    let a = x - 1; while (a >= 0 && cs.has(a)) a--;
    let b = x + 1; while (b < W && cs.has(b)) b++;
    for (let y = 0; y < H; y++) for (let c = 0; c < 3; c++) {
      const va = a >= 0 ? d[(y * W + a) * 3 + c] : d[(y * W + b) * 3 + c];
      const vb = b < W ? d[(y * W + b) * 3 + c] : va;
      const t = a >= 0 && b < W ? (x - a) / (b - a) : 0;
      d[(y * W + x) * 3 + c] = va + (vb - va) * t;
    }
  }
  for (const y of rows) {
    let a = y - 1; while (a >= 0 && rs.has(a)) a--;
    let b = y + 1; while (b < H && rs.has(b)) b++;
    for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) {
      const va = a >= 0 ? d[(a * W + x) * 3 + c] : d[(b * W + x) * 3 + c];
      const vb = b < H ? d[(b * W + x) * 3 + c] : va;
      const t = a >= 0 && b < H ? (y - a) / (b - a) : 0;
      d[(y * W + x) * 3 + c] = va + (vb - va) * t;
    }
  }
  return { rows, cols };
}

/**
 * Offset and blend: the picture rolled by half its size shows at the edges (so the wrap joins
 * pixels that were neighbours), the original in the middle, with a smooth mask between.
 * @param {Buffer} d @param {number} W @param {number} H @param {number} C channels @param {number} band 0–0.5 of the size
 */
export function makeTileable(d, W, H, C, band) {
  const sm = (/** @type {number} */ t) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };
  // two separable passes (x, then y): a single 2D mask leaves the rolled copy's own seam showing
  // near the other pair of edges
  const mid = Buffer.alloc(d.length), out = Buffer.alloc(d.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const m = sm(Math.min(x, W - 1 - x) / (W * band)), sx = (x + (W >> 1)) % W;
    for (let c = 0; c < C; c++) mid[(y * W + x) * C + c] = d[(y * W + sx) * C + c] * (1 - m) + d[(y * W + x) * C + c] * m;
  }
  for (let y = 0; y < H; y++) {
    const m = sm(Math.min(y, H - 1 - y) / (H * band)), sy = (y + (H >> 1)) % H;
    for (let x = 0; x < W; x++) for (let c = 0; c < C; c++) out[(y * W + x) * C + c] = mid[(sy * W + x) * C + c] * (1 - m) + mid[(y * W + x) * C + c] * m;
  }
  return out;
}

/**
 * Seam score of a tiling RGB(A) picture: the colour step across the wrap edges (and the middle
 * lines, where offset-and-blend hides the original edges), divided by the 95th percentile of the
 * steps between every other pair of neighbouring columns and rows. Under 1 means the seam is no
 * stronger than the picture's own ordinary edges, so it can't be picked out when tiled.
 * @param {Buffer|Uint8Array} d @param {number} W @param {number} H @param {number} C
 */
export function seamScore(d, W, H, C) {
  const at = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ c) => d[(y * W + x) * C + c];
  const colStep = (/** @type {number} */ x0, /** @type {number} */ x1) => { let s = 0; for (let y = 0; y < H; y++) for (let c = 0; c < 3; c++) s += Math.abs(at(x1, y, c) - at(x0, y, c)); return s / (H * 3); };
  const rowStep = (/** @type {number} */ y0, /** @type {number} */ y1) => { let s = 0; for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) s += Math.abs(at(x, y1, c) - at(x, y0, c)); return s / (W * 3); };
  const p95 = (/** @type {number[]} */ a) => { a.sort((u, v) => u - v); return Math.max(1e-6, a[Math.floor(a.length * 0.95)]); };
  const cols = [], rows = [];
  for (let x = 1; x < W; x++) if (x !== W >> 1) cols.push(colStep(x - 1, x));
  for (let y = 1; y < H; y++) if (y !== H >> 1) rows.push(rowStep(y - 1, y));
  const pc = p95(cols), pr = p95(rows);
  // each direction against its own steps (a blocky source has stronger steps one way)
  return Math.max(colStep(W - 1, 0) / pc, colStep((W >> 1) - 1, W >> 1) / pc, rowStep(H - 1, 0) / pr, rowStep((H >> 1) - 1, H >> 1) / pr);
}

/**
 * Normal map from luminance (Sobel, wrapping so it tiles) and roughness from local contrast.
 * @param {Buffer} d RGB @param {number} W @param {number} H @param {Spec} s
 */
export function deriveMaps(d, W, H, s) {
  const L = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) L[i] = (0.3 * d[i * 3] + 0.59 * d[i * 3 + 1] + 0.11 * d[i * 3 + 2]) / 255;
  const at = (/** @type {number} */ x, /** @type {number} */ y) => L[((y + H) % H) * W + ((x + W) % W)];
  const normal = Buffer.alloc(W * H * 3), rough = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const gx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
    const gy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
    // image rows run down; the map's +y is up (OpenGL convention)
    let nx = -gx * s.normalStrength, ny = gy * s.normalStrength, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * W + x) * 3;
    normal[i] = clamp255((nx * 0.5 + 0.5) * 255); normal[i + 1] = clamp255((ny * 0.5 + 0.5) * 255); normal[i + 2] = clamp255((nz * 0.5 + 0.5) * 255);
    // local contrast (3 × 3 standard deviation): busy areas are rougher
    let m = 0, m2 = 0;
    for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) { const v = at(x + j, y + k); m += v; m2 += v * v; }
    m /= 9; const sd = Math.sqrt(Math.max(0, m2 / 9 - m * m));
    const r = Math.min(1, s.roughBase + sd * s.roughGain);
    // three reads roughness from G (and metalness from B): fill all three
    rough[i] = rough[i + 1] = rough[i + 2] = clamp255(r * 255);
  }
  return { normal, rough };
}

/** @param {number} v */
const pow2 = v => Math.min(MAX_PX, 2 ** Math.round(Math.log2(v)));

/** @param {Buffer} d @param {number} W @param {number} H @param {string} file */
async function preview2x2(d, W, H, file) {
  const tile = await sharp(d, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
  await sharp({ create: { width: W * 2, height: H * 2, channels: 3, background: '#000' } })
    .composite([{ input: tile, left: 0, top: 0 }, { input: tile, left: W, top: 0 }, { input: tile, left: 0, top: H }, { input: tile, left: W, top: H }])
    .resize(Math.min(1024, W * 2)).webp({ quality: 80 }).toFile(file);
}

/** @param {Spec} s */
async function processOne(s) {
  const src = path.join(SRC, s.file);
  let img = sharp(src).removeAlpha().toColourspace('srgb');
  if (s.crop) img = img.extract(s.crop);
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  const W0 = info.width, H0 = info.height;
  const buf = Buffer.from(data);
  const grid = s.degrid ? degrid(buf, W0, H0) : { rows: [], cols: [] };
  const before = seamScore(buf, W0, H0, 3);
  const N = pow2(s.size);
  // grow first (lanczos), then blend at the final size so the blend band is smooth
  const big = await sharp(buf, { raw: { width: W0, height: H0, channels: 3 } }).resize(N, N, { kernel: 'lanczos3', fit: 'fill' }).raw().toBuffer();
  const tiled = makeTileable(big, N, N, 3, s.blend);
  const after = seamScore(tiled, N, N, 3);
  const { normal, rough } = deriveMaps(tiled, N, N, s);
  const raw = (/** @type {Buffer} */ b) => sharp(b, { raw: { width: N, height: N, channels: 3 } });
  const files = {
    albedo: `${s.id}-albedo.webp`,
    normal: `${s.id}-normal.derived.webp`,
    rough: `${s.id}-rough.derived.webp`,
  };
  // WebP's lossy blocks don't wrap, so the encoder can open a seam the raw picture didn't have:
  // quality 85 first (assets.md), then 95, then near-lossless, keeping the first that tiles
  let encoded = 0, used = '';
  for (const [label, opts] of /** @type {[string, any][]} */ ([['q85', { quality: QUALITY, smartSubsample: true }], ['q95', { quality: 95, smartSubsample: true }], ['near-lossless', { nearLossless: true, quality: 80 }]])) {
    // (encoded to a buffer and decoded from it: sharp caches decodes by file path)
    const webp = await raw(tiled).webp(opts).toBuffer();
    fs.writeFileSync(path.join(OUT, files.albedo), webp);
    const back = await sharp(webp).removeAlpha().raw().toBuffer();
    encoded = seamScore(back, N, N, 3); used = label;
    if (encoded < SEAM_PASS) break;
  }
  await raw(normal).webp({ quality: QUALITY, smartSubsample: true }).toFile(path.join(OUT, files.normal));
  await raw(rough).webp({ quality: QUALITY, smartSubsample: true }).toFile(path.join(OUT, files.rough));
  await preview2x2(tiled, N, N, path.join(CHECK, `${s.id}-2x2.webp`));
  return { id: s.id, albedoEncoding: used, source: s.file, sourcePx: [W0, H0], px: N, gridLines: grid, seamBefore: +before.toFixed(2), seamAfter: +after.toFixed(2), seamEncoded: +encoded.toFixed(2), pass: encoded < SEAM_PASS, files };
}

// ── the owner's chalice (WP-02 lane P) ─────────────────────────────────────────────────────────
const CHALICE_SRC = path.join(ROOT, 'chalice_glb');
const CHALICE_OUT = path.join(OUT, 'chalice');
/** the maps by the GLB's image names → our files (normal and ORM are data: kept near-lossless) */
// WP-03 (GPU budget ≤ 250 MB at 8 seats): normal and ORM at 512 px (the chalice is ~200 px tall on screen at
// the default view; 1024² × 3 maps was 16.8 MB of GPU memory with mips, now 8.4 MB)
const CHALICE_MAPS = { Chalice_BaseColor_1K: { file: 'basecolor.webp', q: 88 }, Chalice_Normal_1K: { file: 'normal.webp', q: 95, px: 512 }, Chalice_ORM_1K: { file: 'orm.webp', q: 92, px: 512 } };

/** Read a GLB: its JSON and its binary chunk. @param {Buffer} b */
export function readGlb(b) {
  if (b.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB');
  const jsonLen = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + jsonLen).toString('utf8'));
  const binLen = b.readUInt32LE(20 + jsonLen);
  const bin = b.subarray(28 + jsonLen, 28 + jsonLen + binLen);
  return { json, bin };
}
/** Write a GLB. @param {any} json @param {Buffer} bin */
export function writeGlb(json, bin) {
  const pad = (/** @type {Buffer} */ x, /** @type {number} */ fill) => { const r = (4 - (x.length % 4)) % 4; return r ? Buffer.concat([x, Buffer.alloc(r, fill)]) : x; };
  const j = pad(Buffer.from(JSON.stringify(json), 'utf8'), 0x20), bb = pad(bin, 0);
  const head = Buffer.alloc(12); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + j.length + 8 + bb.length, 8);
  const c = (/** @type {Buffer} */ x, /** @type {number} */ type) => { const h = Buffer.alloc(8); h.writeUInt32LE(x.length, 0); h.writeUInt32LE(type, 4); return Buffer.concat([h, x]); };
  return Buffer.concat([head, c(j, 0x4e4f534a), c(bb, 0x004e4942)]);
}
/**
 * Drop a GLB's images (they are shared and written once as WebP): image buffer views go, the rest
 * are packed again; the material keeps the image names in `extras.maps` so the client can bind ours.
 * @param {Buffer} b @returns {{glb: Buffer, images: {name: string, mime: string, data: Buffer}[]}}
 */
export function stripGlbImages(b) {
  const { json, bin } = readGlb(b);
  const images = (json.images ?? []).map((/** @type {any} */ im) => { const v = json.bufferViews[im.bufferView]; return { name: im.name, mime: im.mimeType, data: Buffer.from(bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength)) }; });
  const drop = new Set((json.images ?? []).map((/** @type {any} */ im) => im.bufferView));
  /** @type {Buffer[]} */ const parts = []; /** @type {Map<number, number>} */ const remap = new Map(); let off = 0;
  const views = [];
  json.bufferViews.forEach((/** @type {any} */ v, /** @type {number} */ i) => {
    if (drop.has(i)) return;
    const data = bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    const r = (4 - (off % 4)) % 4; if (r) { parts.push(Buffer.alloc(r)); off += r; }
    remap.set(i, views.length); views.push({ ...v, byteOffset: off }); parts.push(Buffer.from(data)); off += data.length;
  });
  for (const a of json.accessors ?? []) if (a.bufferView !== undefined) a.bufferView = remap.get(a.bufferView);
  const texName = (/** @type {any} */ t) => (t ? json.images[json.textures[t.index].source].name : null);
  for (const m of json.materials ?? []) {
    const pbr = m.pbrMetallicRoughness ?? {};
    m.extras = { ...(m.extras ?? {}), maps: { baseColor: texName(pbr.baseColorTexture), normal: texName(m.normalTexture), orm: texName(pbr.metallicRoughnessTexture), occlusion: texName(m.occlusionTexture) } };
    delete pbr.baseColorTexture; delete pbr.metallicRoughnessTexture; delete m.normalTexture; delete m.occlusionTexture;
  }
  delete json.images; delete json.textures; delete json.samplers;
  json.bufferViews = views; json.buffers = [{ byteLength: off }];
  json.asset = { ...(json.asset ?? {}), generator: `${json.asset?.generator ?? ''} · stat-poker process-assets (images split out)` };
  return { glb: writeGlb(json, Buffer.concat(parts)), images };
}

export async function processChalice() {
  if (!fs.existsSync(CHALICE_SRC)) { console.log('chalice: no chalice_glb/ (the code-built pot stays)'); return null; }
  fs.mkdirSync(CHALICE_OUT, { recursive: true });
  /** @type {Record<string, any>} */ const files = {}; const seen = new Map(); let srcBytes = 0;
  for (let n = 2; n <= 8; n++) {
    const src = path.join(CHALICE_SRC, `chalice_${n}p.glb`);
    if (!fs.existsSync(src)) continue;
    const b = fs.readFileSync(src); srcBytes += b.length;
    const { glb, images } = stripGlbImages(b);
    const out = `chalice_${n}p.glb`;
    fs.writeFileSync(path.join(CHALICE_OUT, out), glb);
    files[n] = { file: out, bytes: glb.length, sourceBytes: b.length };
    for (const im of images) if (!seen.has(im.name)) seen.set(im.name, im.data);
  }
  /** @type {Record<string, any>} */ const maps = {};
  for (const [name, data] of seen) {
    const spec = /** @type {any} */ (CHALICE_MAPS)[name] ?? { file: name.toLowerCase() + '.webp', q: 90 };
    const meta = await sharp(data).metadata();
    const img = spec.px && meta.width && meta.width > spec.px ? sharp(data).resize(spec.px, spec.px, { kernel: 'lanczos3' }) : sharp(data);
    await img.webp({ quality: spec.q, smartSubsample: true }).toFile(path.join(CHALICE_OUT, spec.file));
    const px = spec.px && meta.width && meta.width > spec.px ? [spec.px, spec.px] : [meta.width, meta.height];
    maps[name] = { file: spec.file, px, sourcePx: [meta.width, meta.height], bytes: fs.statSync(path.join(CHALICE_OUT, spec.file)).size };
  }
  const index = { about: 'the owner's chalice per seat count (geometry only) and its shared maps. Written by tools/process-assets.mjs --chalice; do not edit.', files, maps, sourceBytes: srcBytes };
  fs.writeFileSync(path.join(CHALICE_OUT, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  for (const [n, f] of Object.entries(files)) console.log(`chalice ${n}p: ${(f.sourceBytes / 1e6).toFixed(2)} MB → ${(f.bytes / 1e6).toFixed(2)} MB`);
  for (const [k, m] of Object.entries(maps)) console.log(`chalice map ${k}: ${m.px.join('×')} → ${m.file} ${(m.bytes / 1e3).toFixed(0)} kB`);
  return index;
}

async function main() {
  if (process.argv.includes('--chalice')) { await processChalice(); return; }
  fs.mkdirSync(CHECK, { recursive: true });
  const present = TEXTURES.filter(s => fs.existsSync(path.join(SRC, s.file)));
  const missing = TEXTURES.filter(s => !present.includes(s)).map(s => s.file);
  const results = [];
  for (const s of present) results.push(await processOne(s));
  const report = { at: new Date().toISOString(), maxPx: MAX_PX, quality: QUALITY, seamPass: SEAM_PASS, results, missing };
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  // what the client loads: present textures only (missing ones fall back to the procedural maps)
  const index = Object.fromEntries(results.map(r => [r.id, r.files]));
  fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  for (const r of results) console.log(`${r.id}: ${r.sourcePx.join('×')} → ${r.px}² · grid rows ${r.gridLines.rows.length} cols ${r.gridLines.cols.length} · seam ${r.seamBefore} → ${r.seamAfter} (encoded ${r.seamEncoded}, ${r.albedoEncoding}) ${r.pass ? 'PASS' : 'FAIL'}`);
  if (missing.length) console.log(`missing (procedural fallback): ${missing.join(', ')}`);
  if (results.some(r => !r.pass)) process.exitCode = 1;
  await processChalice();
}

if (process.argv[1] && fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url))) main().catch(e => { console.error(e); process.exit(1); });
