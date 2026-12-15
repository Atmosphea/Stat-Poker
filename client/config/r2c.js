// @ts-check
/** Lane R2C tunables. Every number says who asked for it. */
import A4 from './a4.js';
import { ROUND2 } from '../../shared/config.js';

// WP-02 item 48 (coins a lot bigger): A4's tower code reads `coins.thick` from its own config; until A4's file
// is edited (requests/wp02-c.md 1) lane C writes the new thicknesses over it here, before any table is built.
// (request 3 applied: client/config/a4.js now carries the same numbers; the override is gone)
// the pedestal scales with its anchor (item 65 bigger mat, narrower far end): see table/pedestal.js

// round 3 item 94 (coins 1.5 × bigger again): A4's towers read `coins.thick` from its own config; lane C writes the
// shared thicknesses over it here, before any table is built (requests/wp05-c.md asks A4's file to carry them)
Object.assign(A4.coins.thick, ROUND2.coinThick);

const C = {
  /** item 29/49–51: how the lifted stack follows the hand */
  lift: {
    /** the held stack's spring toward the pointer: natural frequency Hz, damping ratio (the owner: "soft, then lands like a chip") */
    hz: 7, zeta: 0.55,
    /** a drag down a tower must travel this far (cm) per coin; shared TABLE.selectCmPerCoin is 0.35, bigger coins ask a bit more */
    cmPerCoin: 0.6,
    /** coins fly apart a little when they hit: radians of jitter per m/s */
    scatter: 0.04,
  },
  /** item 52: the counting numbers */
  count: {
    /** scale kick on every tick and the longer punch when the number lands */
    tickKick: 1.14, landKick: 1.55,
    /** the tick sound's gap in ms at the start and at the end of a count (it speeds up) */
    tickSlowMs: 120, tickFastMs: 38,
    /** the colour flash when the number lands */
    flash: '#ffe9a8',
  },
  /** items 42, 43: the carved ring */
  ring: { cutDepth: 0.2, mainStrength: 0.8, ownStrength: 1 },
  /** item 66: the podium under the mat */
  /** WP-03 item 66: clearly raised (was 2.2 cm) with a deep, wide contact shadow */
  podium: { heightCm: 6, marginCm: 2.2, shadowCm: 18, shadowOpacity: 0.92, shadowDx: 3, shadowDy: -4 },
};
export default C;
