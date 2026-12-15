// @ts-check
/**
 * The tally (lane B3, b3-show.md items 6 and 10; the owner, flow.md `tally`). The draw pile's remaining
 * count in tally marks for 1.6 s with `tally.scratch` per mark (at most 12 sounds); the button crown
 * slides to the next door (700 ms); the debosses lift (500 ms) and the washes clear (A5's washes fade
 * on their own clock; the gilded edges and the signs go with the lift).
 */
import { carveName } from '../materials/index.js';

/** When each scratch sound plays, ms from the start: one per mark, at most `max`, spread over the drawing. @param {number} marks @param {number} drawMs @param {number} max @returns {number[]} */
export function scratchTimes(marks, drawMs, max) {
  const n = Math.max(0, Math.min(max, Math.floor(marks)));
  if (!n) return [];
  return Array.from({ length: n }, (_, i) => Math.round((i + 0.5) * drawMs / n));
}

/**
 * @param {import('./draw.js').Show} S
 * @param {{remaining: number, button: () => number | null}} d   button: read when the crown moves (its event follows the tally's)
 */
export async function playTally(S, d) {
  const C = S.cfg.tally, pot = S.pot;
  const remaining = Math.max(0, d.remaining | 0);
  S.emit('show:tally', { remaining, button: d.button() });
  S.say(remaining ? `${remaining} stat${remaining === 1 ? '' : 's'} left in the draw pile.` : 'The draw pile is empty.');
  // marks: A4 draws them over 75 % of the time; a scratch per mark, at most 12
  const shown = pot.tally.show(remaining);
  if (!S.reduced) for (const t of scratchTimes(remaining, C.ms * 0.75, C.maxSounds)) setTimeout(() => { if (!S.skipping()) S.sound('tally.scratch', { semis: (Math.random() - 0.5) * 2 }); }, t);
  await Promise.race([shown, S.wait(C.ms)]);
  await S.wait(S.reduced ? 200 : Math.max(0, C.ms * 0.25));
  // the button crown slides to the next door
  const b = d.button();
  if (b !== null && b !== undefined) await Promise.race([pot.crown.moveTo(b), S.wait(C.crownMs)]);
  // debosses lift, the gild and the signs go, the marks fade
  for (const seat of S.seats()) S.deboss(seat, null, 'lift');
  carveName(null); // WP-01 item 15: the big carved name lifts with the panels
  void S.gild.clear();
  void pot.signs.hide();
  pot.tally.hide();
  pot.bowl.setEnergy(0.15);
  await S.wait(C.liftMs);
}
