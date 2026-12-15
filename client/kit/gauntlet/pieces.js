// @ts-check
/**
 * Every colourable piece (WP-02 lane G, items 84 and 86). the owner: "every finger segment is
 * individually colourable", "one colour per piece, plus the new arm".
 *
 *   GAUNTLET_PIECES  the 14 the protocol has always carried (shared/config.js)
 *   SEGMENT_PIECES   the 14 finger segments: thumb 2 (base, tip) + 4 fingers × 3
 *   ARM_PIECES       the arm: pauldron (shoulder), upper arm, elbow (couter), forearm plates
 *
 * A segment with no colour of its own wears its finger's colour; an arm piece with none wears the
 * vambrace's. So the 14 old pieces still colour a whole hand, and a segment overrides its finger.
 */
import { GAUNTLET_PIECES } from '../../../shared/config.js';

export const SEGMENT_PIECES = Object.freeze([
  'thumb1', 'thumb2',
  'index1', 'index2', 'index3',
  'middle1', 'middle2', 'middle3',
  'ring1', 'ring2', 'ring3',
  'little1', 'little2', 'little3',
]);
export const ARM_PIECES = Object.freeze(['pauldron', 'upperArm', 'elbow', 'forearm']);
/** All 32 pieces. */
export const ALL_PIECES = Object.freeze([...GAUNTLET_PIECES, ...SEGMENT_PIECES, ...ARM_PIECES]);

/** The piece a segment or arm piece falls back to when it has no colour of its own. @param {string} p */
export function fallbackOf(p) {
  if (/^thumb[12]$/.test(p)) return 'thumb';
  const m = /^(index|middle|ring|little)[123]$/.exec(p);
  if (m) return m[1];
  if (ARM_PIECES.includes(p)) return 'vambrace';
  return null;
}

/**
 * The colour a piece wears (its own, else its fallback's, else null).
 * @param {Record<string, {h: number, b: number}> | null | undefined} colours @param {string} p
 */
export function colourOf(colours, p) {
  if (!colours) return null;
  if (colours[p]) return colours[p];
  const f = fallbackOf(p);
  return f ? colours[f] ?? null : null;
}

/** Plain names for the inkwell's hint and its keyboard list. */
export const PIECE_LABEL = /** @type {Record<string, string>} */ ({
  vambrace: 'Vambrace', cuff: 'Cuff', wristLames: 'Wrist lames', backPlate: 'Back plate', knucklePlate: 'Knuckle plate',
  thumb: 'Thumb', index: 'Index finger', middle: 'Middle finger', ring: 'Ring finger', little: 'Little finger',
  tipCap: 'Tip cap', rivets: 'Rivets', leather: 'Leather', emberSocket: 'Ember socket',
  thumb1: 'Thumb, base', thumb2: 'Thumb, tip',
  index1: 'Index, first segment', index2: 'Index, middle segment', index3: 'Index, tip segment',
  middle1: 'Middle, first segment', middle2: 'Middle, middle segment', middle3: 'Middle, tip segment',
  ring1: 'Ring, first segment', ring2: 'Ring, middle segment', ring3: 'Ring, tip segment',
  little1: 'Little, first segment', little2: 'Little, middle segment', little3: 'Little, tip segment',
  pauldron: 'Shoulder (pauldron)', upperArm: 'Upper arm', elbow: 'Elbow (couter)', forearm: 'Forearm plates',
});
