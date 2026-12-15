// Lane A5: timing, procedural tiling, asset processing, the manifest, hidden debosses. node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { washAt, washDuration, debossAt, splitDeboss, washFamily } from '../../client/materials/timeline.js';
import { GENERATORS } from '../../client/materials/procedural.js';
import { seamScore, makeTileable, degrid, SEAM_PASS } from '../../tools/process-assets.mjs';
import A5 from '../../client/config/a5.js';
import * as M from '../../client/materials/index.js';
import { MATS, BACKGROUNDS, TIMING } from '../../shared/config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const W = A5.wash;

test('green wash (check, call): rises 600 ms, holds 1.2 s, fades 800 ms', () => {
  for (const k of ['check', 'call']) assert.equal(washFamily(k), 'green');
  assert.equal(washDuration('check', W), 600 + 1200 + 800);
  assert.ok(washAt('check', 300, W).front > 0.5 && washAt('check', 300, W).front < 1);
  assert.equal(washAt('check', 600, W).front, 1);
  assert.equal(washAt('check', 1500, W).intensity, 1);
  assert.ok(washAt('check', 2200, W).intensity < 1 && washAt('check', 2200, W).intensity > 0);
  assert.equal(washAt('check', 2600, W).done, true);
  assert.ok(washAt('check', 900, W).color.g > 0.9);
});

test('raise / all in: orange 250 ms, bleeds to green over 900 ms, then holds and fades', () => {
  for (const k of ['raise', 'allIn']) assert.equal(washFamily(k), 'orangeGreen');
  const o = washAt('raise', 100, W);
  assert.ok(o.color.r > 0.9 && o.color.g < 0.6 && o.intensity === 1 && o.front === 1);
  const mid = washAt('raise', 250 + 450, W);
  assert.ok(mid.color.r < o.color.r && mid.color.g > o.color.g, 'bleeding toward green');
  const g = washAt('raise', 250 + 900 + 10, W);
  assert.ok(g.color.g > 0.9 && g.color.r < 0.3);
  assert.equal(washDuration('allIn', W), 250 + 900 + 1200 + 800);
});

test('fold: red 300 ms, fades over 1.4 s', () => {
  assert.equal(washFamily('fold'), 'red');
  assert.equal(washAt('fold', 200, W).intensity, 1);
  assert.ok(washAt('fold', 300 + 700, W).intensity < 1);
  assert.equal(washDuration('fold', W), 1700);
  assert.equal(washAt('fold', 1700, W).done, true);
});

test('unknown kinds wash gold and never throw', () => {
  assert.equal(washFamily('win'), 'gold');
  assert.ok(washAt('win', 700, W).intensity > 0);
});

test('deboss: press eases out over 600 ms from the centre; lift 500 ms', () => {
  const T = { pressMs: TIMING.debossPressMs, liftMs: TIMING.debossLiftMs };
  assert.equal(T.pressMs, 600); assert.equal(T.liftMs, 500);
  const s = { mode: 1, pressAt: 0, liftAt: -1, text: '1' };
  assert.equal(debossAt(s, 0, T).press, 0);
  assert.ok(debossAt(s, 150, T).press > 0.5, 'ease out: fast first');
  assert.equal(debossAt(s, 600, T).press, 1);
  assert.equal(debossAt(s, 5000, T).depth, 1);
  const l = { ...s, liftAt: 1000 };
  assert.ok(debossAt(l, 1250, T).depth > 0 && debossAt(l, 1250, T).depth < 1);
  assert.equal(debossAt(l, 1500, T).active, false);
});

test('deboss text: last line is the number', () => {
  assert.deepEqual(splitDeboss('Boars killed\n1,204'), { name: 'Boars killed', number: '1,204' });
  assert.deepEqual(splitDeboss('123456'), { name: '', number: '123456' });
});

/** The wrap's colour step over the strongest step between neighbouring columns/rows inside. */
function outlier(d, N, C) {
  const at = (x, y, c) => d[(y * N + x) * C + c];
  const cs = (a, b) => { let s = 0; for (let y = 0; y < N; y++) for (let c = 0; c < 3; c++) s += Math.abs(at(b, y, c) - at(a, y, c)); return s; };
  const rs = (a, b) => { let s = 0; for (let x = 0; x < N; x++) for (let c = 0; c < 3; c++) s += Math.abs(at(x, b, c) - at(x, a, c)); return s; };
  let mc = 0, mr = 0;
  for (let i = 1; i < N; i++) { mc = Math.max(mc, cs(i - 1, i)); mr = Math.max(mr, rs(i - 1, i)); }
  return Math.max(cs(N - 1, 0) / Math.max(1, mc), rs(N - 1, 0) / Math.max(1, mr));
}

test('procedural maps tile with no seam (every set, every map)', () => {
  const N = 128;
  for (const [name, gen] of Object.entries(GENERATORS)) {
    const m = gen(N, 3);
    for (const k of ['albedo', 'normal', 'rough']) {
      const s = seamScore(m[k], N, N, 4);
      // a woven texture's wrap falls on a thread edge, its strongest kind of step: it passes if
      // the wrap is no stronger than the strongest step inside the picture
      const o = outlier(m[k], N, 4);
      assert.ok(s < SEAM_PASS || o <= 1.0, `${name}.${k} seam ${s.toFixed(2)}, outlier ${o.toFixed(2)}`);
    }
  }
});

test('procedural maps are the same for the same seed', () => {
  const a = GENERATORS.velvet(64, 9), b = GENERATORS.velvet(64, 9), c = GENERATORS.velvet(64, 10);
  assert.deepEqual(a.albedo, b.albedo);
  assert.notDeepEqual(a.albedo, c.albedo);
});

test('offset-and-blend makes a non-tiling picture tile; degrid fills dark grid lines', () => {
  const N = 64, d = Buffer.alloc(N * N * 3);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) for (let c = 0; c < 3; c++) d[(y * N + x) * 3 + c] = Math.round(40 + 150 * x / N + 30 * Math.sin(y / 5) + 10 * Math.sin(x * 1.3 + y * 0.7));
  assert.ok(seamScore(d, N, N, 3) > 2, 'the gradient has a seam');
  assert.ok(seamScore(makeTileable(d, N, N, 3, 0.3), N, N, 3) < SEAM_PASS);
  const g = Buffer.alloc(N * N * 3, 120);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (x === 20 || y === 40) for (let c = 0; c < 3; c++) g[(y * N + x) * 3 + c] = 5;
  const r = degrid(g, N, N);
  assert.ok(r.cols.includes(20) && r.rows.includes(40));
  assert.ok(g[(10 * N + 20) * 3] > 100 && g[(40 * N + 10) * 3] > 100, 'lines filled in');
});

test('every mat and background gives a textured, physically based material', () => {
  for (const m of MATS) { const a = M.mat(m, { hue: 120 }); assert.ok(a.isMaterial && a.map && a.normalMap && a.roughnessMap, m); assert.equal(a.type, 'MeshPhysicalMaterial'); }
  for (const b of BACKGROUNDS) assert.ok(M.background(b).isMaterial);
  assert.ok(M.background('marble').map, 'marble textured (procedural fallback without the browser)');
});

test('velvet takes the host hue', () => {
  const v = M.mat('velvet', { hue: 120 });
  const hsl = {}; v.color.getHSL(hsl);
  assert.ok(Math.abs(hsl.h * 360 - 120) < 3);
  M.mat('velvet', { hue: 300 }); v.color.getHSL(hsl);
  assert.ok(Math.abs(hsl.h * 360 - 300) < 3);
});

test('hidden debosses carry no number: the state and the bus see only "hidden"', async () => {
  const bus = await import('../../client/kit/bus.js');
  const seen = [];
  const off = bus.on('mat:deboss', d => seen.push(d));
  M.deboss(3, 'hidden');
  off();
  assert.deepEqual(seen.at(-1), { seat: 3, kind: 'hidden' });
  const st = M.debug.state().deboss[3];
  assert.equal(st.mode, 2);
  assert.ok(!JSON.stringify(M.calls.filter(c => c.fn === 'deboss')).match(/\d{3}/), 'no numbers in the deboss call log');
});

test('washes and the fold fill drive the shared uniforms', () => {
  M.wash(2, 'fold');
  M.foldFill(2, 0.4);
  M.debug.update();
  const u = M.debug.shared;
  assert.ok(u.uWashCol.value[2].w > 0.9 && u.uWashCol.value[2].x > 0.9, 'red, full');
  assert.equal(u.uFold.value[2].w, 0.4);
  M.foldFill(2, 7);
  assert.equal(u.uFold.value[2].w, 1, 'clamped');
});

test('tools/process-assets.mjs with Assetz missing: no textures, everything procedural', async () => {
  const { spawnSync } = await import('node:child_process');
  // run the tool's main against an empty copy of the folder layout
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'a5-assets-'));
  fs.mkdirSync(path.join(tmp, 'assets/source'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'assets/build'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'tools'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'tools/process-assets.mjs'), path.join(tmp, 'tools/process-assets.mjs'));
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(tmp, 'node_modules'));
  const r = spawnSync(process.execPath, [path.join(tmp, 'tools/process-assets.mjs')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /missing \(procedural fallback\): Lox\.jpeg, BlackMarble\.png/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(tmp, 'assets/build/index.json'), 'utf8')), {});
  fs.rmSync(tmp, { recursive: true, force: true });
});
