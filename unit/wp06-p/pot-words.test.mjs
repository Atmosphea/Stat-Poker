// WP-06 lane P items 4 and 5: the pot over the bowl is spelled, never "4 S" (it read as a countdown "45"); the
// spotlight is never faint.
import test from 'node:test';
import assert from 'node:assert/strict';
import { potWords, roughText, GLYPHS, LINE } from '../../client/fx/rough.js';
import { levelFor, lightShape, SHAPE } from '../../client/fx/spotlight.js';

test('the pot in words: one coin kind a line, singular and plural, nothing that reads as two digits', () => {
  assert.equal(potWords(116), '4 Sickles');
  assert.equal(potWords(29), '1 Sickle');
  assert.equal(potWords(1), '1 Knut');
  assert.equal(potWords(0), '0 Knuts');
  assert.equal(potWords(493 + 29 + 4), '1 Galleon\n1 Sickle\n4 Knuts');
  assert.equal(potWords(4605), '9 Galleons\n5 Sickles\n23 Knuts');
  for (const k of [1, 29, 116, 145, 4605, 99999]) {
    const w = potWords(k);
    assert.ok(!/\d [GSK](\s|$)/.test(w), `no bare coin letter after a number: ${w}`);
    for (const line of w.split('\n')) assert.match(line, /^\d+ [A-Z][a-z]+$/);
  }
});

test('every letter of the coin words has a hand-drawn glyph, and words draw as strokes', () => {
  for (const c of 'Galleons Sickles Knuts Galleon Sickle Knut 0123456789') if (c !== ' ') assert.ok(GLYPHS[c], `glyph for ${c}`);
  const one = roughText('4 Sickles', 5, 1, 1.6);
  assert.ok(one.length > 20);
  // the "4" and the word are apart (a clear gap), and three lines stack downwards
  const xs = one.flat().map(p => p.x);
  assert.ok(Math.max(...xs) - Math.min(...xs) > 5 * 4, 'a word is wide, not two digits');
  const three = roughText('1 Galleon\n1 Sickle\n4 Knuts', 5, 1, 1.6), ys = three.flat().map(p => p.y);
  assert.ok(Math.max(...ys) - Math.min(...ys) > 5 * (1 + 1.5 * LINE), 'three lines tall');
});

test('the spotlight: never faint (the poorest seat still at 70 %), two pools that overlap but read as two', () => {
  assert.ok(levelFor(0) >= 0.7);
  assert.equal(levelFor(1), 1);
  const L = lightShape(-Math.PI / 2);
  const gap = Math.hypot(L.pool[0].x - L.pool[1].x, L.pool[0].y - L.pool[1].y);
  assert.ok(gap < 2 * SHAPE.poolAcross, 'they overlap (the Venn)');
  assert.ok(gap > 0.75 * SHAPE.poolAcross * 2 * 0.8, 'far enough apart to read as two circles, not one blob');
});
