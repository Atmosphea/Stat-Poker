// @ts-check
/**
 * Every lane's sound recipes, merged (lane F, stage 1; frozen with client/events/index.js's pattern).
 * Each lane file exports `{recipes, ranges, mix}`:
 *   recipes  { 'door.shut': (rng, ctx, p, B) => AudioBuffer }   built from client/kit/audio/blocks.js
 *   ranges   { 'door.shut': [minMs, maxMs] }                    expected take length
 *   mix      { 'door.shut': { gain, … } }                       its entry in the kit's audio-mix.json shape
 * global-rules.md "Sounds" lists which lane adds which sound.
 */
import a1 from './a1.js';
import a2 from './a2.js';
import a3 from './a3.js';
import a4 from './a4.js';
import a5 from './a5.js';
import b1 from './b1.js';
import b2 from './b2.js';
import b3 from './b3.js';
import b4 from './b4.js';
import z from './z.js';
import r2g from './r2g.js';
import r2c from './r2c.js';
import r2p from './r2p.js';

const lanes = [a1, a2, a3, a4, a5, b1, b2, b3, b4, z, r2g, r2c, r2p].map(l => /** @type {any} */ (l) ?? {});
/** @type {Record<string, any>} */
export const recipes = Object.assign({}, ...lanes.map(l => l.recipes ?? {}));
/** @type {Record<string, number[]>} */
export const ranges = Object.assign({}, ...lanes.map(l => l.ranges ?? {}));
/** @type {Record<string, any>} */
export const mix = Object.assign({}, ...lanes.map(l => l.mix ?? {}));
