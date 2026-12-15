// WP-08 lane P (round 4): the rules behind items 105, 109, 110, 114 and the pile count.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { potFigure, pileLine } from '../../client/fx/chalice-hud.js';
import { flightCoins, landingShares } from '../../client/fx/coin-flight.js';
import { regionToBowl, regionR, outside } from '../../client/pot/bowl-map.js';
import { highest } from '../../client/pot/showdown.js';
import { statName } from '../../client/pot/draw.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('109: the pot is one figure (Knuts total) with a coin-words line, never "1 G 4 S 12 K"', () => {
  const f = potFigure(493 + 4 * 29 + 12);
  assert.equal(f.big, '621');
  assert.equal(f.unit, 'Knuts in the pot');
  assert.equal(f.words, '1 Galleon · 4 Sickles · 12 Knuts');
  assert.doesNotMatch(`${f.big} ${f.unit} ${f.words}`, /\d [GSK](\s|$)/);
  assert.equal(potFigure(1234).big, '1,234');
  assert.equal(potFigure(1).unit, 'Knut in the pot');
  assert.equal(potFigure(58).words, ''); // one coin kind (2 Sickles): the figure says it all, no second line
  assert.equal(potFigure(29).words, '');
});

test('pile count: "n of total left"', () => {
  assert.equal(pileLine(7, 10), '7 of 10 stats left in the chalice');
  assert.equal(pileLine(1, null), '1 stat left in the chalice');
  assert.equal(pileLine(null, 10), '');
});

test('110: a pot always flies a visible stream of coins, capped, and the landings add up to the pot exactly', () => {
  for (const k of [1, 6, 58, 621, 4000, 100000]) {
    const c = flightCoins(k, 42);
    assert.ok(c.length >= Math.min(14, k), `${k}: ${c.length} coins`);
    assert.ok(c.length <= 42);
    const s = landingShares(k, c.length);
    assert.equal(s.reduce((a, b) => a + b, 0), k);
  }
  assert.ok(flightCoins(4000, 42).includes('G'), 'a big pot shows gold');
  assert.deepEqual(flightCoins(0, 42), []);
});

test('114: the region maps the real pointer onto the bowl; outside the region is out', () => {
  const R = { cx: 700, cy: 300, rx: 200, ry: 150 };
  assert.deepEqual(regionToBowl(700, 300, R, 0.8), { x: 0, y: -0 });
  const up = regionToBowl(700, 300 - 150 * 0.8, R, 0.8);
  assert.ok(Math.abs(up.y - 1) < 1e-9 && Math.abs(up.x) < 1e-9, 'screen up = away = +y, at the map edge');
  const far = regionToBowl(700 + 190, 300, R, 0.8);
  assert.ok(Math.abs(Math.hypot(far.x, far.y) - 1) < 1e-9, 'past the mapped share the spark rides the rim');
  assert.equal(outside(700 + 199, 300, R), false);
  assert.equal(outside(700 + 201, 300, R), true);
  assert.ok(regionR(700, 450, R) === 1);
});

test('114: the client never asks for pointer lock', () => {
  const hits = [];
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== 'dist' && e.name !== 'node_modules') walk(p); } else if (/\.(js|mjs|html)$/.test(e.name) && fs.readFileSync(p, 'utf8').includes('requestPointerLock')) hits.push(path.relative(ROOT, p)); } };
  walk(path.join(ROOT, 'client'));
  assert.deepEqual(hits, []);
});

test('105: the winner is the highest revealed number; ties split; the stat name is always there', () => {
  assert.deepEqual(highest([{ seat: 0, value: 3 }, { seat: 1, value: 9 }]), { value: 9, seats: [1] });
  assert.deepEqual(highest([{ seat: 0, value: 9 }, { seat: 2, value: 9 }, { seat: 1, value: 0 }]).seats, [0, 2]);
  assert.equal(statName({ id: 'x', name: 'Deaths', label: 'old' }), 'Deaths');
  assert.equal(statName({ id: 'x', label: 'Boars' }), 'Boars');
});
