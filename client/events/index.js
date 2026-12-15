// @ts-check
/**
 * Every bus event name in Stat Poker (global-rules.md "Bus only"). FROZEN after stage 1: lanes add
 * their own names in client/events/<lane>.js, which this file merges. The kit's bus
 * (client/kit/bus.js) warns in development about any name not listed here.
 *
 * Data shapes are in the comments next to each name.
 */
import { EVENT_NAMES as VALHEIM_EVENTS } from './kit.js';
import { GAME_EVENTS } from '../../shared/protocol.js';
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

/** Stage 1 (lane F): the table stage, the camera, the network store and the fake feed. */
export const F_EVENTS = [
  'stage:ready',            // {tier, ms}  the first lit frame of the table
  'stage:context-lost',     // {}          WebGL context lost: rendering paused
  'stage:context-restored', // {ms}        rebuilt and drawing again
  'stage:tier',             // {tier, why}
  'camera:card',            // {up: boolean}  the 8% ease toward your installation
  'card:up', 'card:down',   // {}          your card raised / dropped (B1 emits; the camera listens)
  'net:open', 'net:close',  // {fake: boolean} / {code, reason}
  'net:welcome',            // {seat, host}
  'net:snap',               // {state, step, hand, ev}  (a summary; the snapshot is in store.snap)
  'net:you',                // {stats: count, picks: count}
  'net:cursor',             // {cursors: [{seat, x, y, z?, pose, mode}]}
  'net:ev',                 // {n, e, d}   every game event, in order
  'net:err',                // {code, msg}
  'net:send',               // {t}         a message we sent
  'fake:step',              // {i, label}  the fake feed's script moved on
  'fake:done',              // {events}    the fake feed's script ended
  'mat:deboss',             // {seat, kind: 'text'|'hidden'|'clear'}
  'mat:wash',               // {seat, kind}
  'mat:fold-fill',          // {seat, k}
];

/** Each game event also goes on the bus as `game:<e>` with the event's data (shared/protocol.js GAME_EVENTS). */
export const GAME_BUS_EVENTS = GAME_EVENTS.map(e => `game:${e}`);

/** Lane lists, by lane. */
export const LANE_EVENTS = Object.freeze({ a1, a2, a3, a4, a5, b1, b2, b3, b4, z, r2g, r2c, r2p });

/** Every name the bus knows. */
export const EVENT_NAMES = Object.freeze([...new Set([...VALHEIM_EVENTS, ...F_EVENTS, ...GAME_BUS_EVENTS, ...Object.values(LANE_EVENTS).flat()])]);

const known = new Set(EVENT_NAMES);
/** @param {string} type */
export const isCanonical = type => known.has(type);
