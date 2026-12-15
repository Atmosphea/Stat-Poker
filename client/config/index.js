// @ts-check
/**
 * Every client tunable (global-rules.md "Config for numbers"). FROZEN after stage 1: lanes put their
 * numbers in client/config/<lane>.js, merged here as `config.lanes.<lane>`; shared numbers are in
 * shared/config.js (re-exported as `config.shared`).
 */
import shared from '../../shared/config.js';
import stage from './stage.js';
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

export const lanes = Object.freeze({ a1, a2, a3, a4, a5, b1, b2, b3, b4, z, r2g, r2c, r2p });
export { shared, stage };
const config = { shared, stage, lanes };
export default config;
