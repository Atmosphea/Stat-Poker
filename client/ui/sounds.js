// @ts-check
/**
 * Plays lane B1's sounds from the bus: door.shut / door.open when a door moves (A4's `pot:door`),
 * spark.spiral when a spark climbs or falls (`pot:spark`). The countdown's beat is played by
 * client/pot/countdown.js. The recipes are in client/audio/recipes/b1.js.
 */
import { on } from '../kit/bus.js';
import { engine } from '../kit/audio/index.js';

/** @param {{stage: any}} o */
export function wireSounds({ stage }) {
  /** pan by where the seat's door is on screen @param {number} seat */
  const pan = seat => {
    try {
      const d = stage.pot.anchors.door(seat);
      if (!d) return 0;
      return Math.max(-0.6, Math.min(0.6, (stage.project(d.x, d.y, d.z).x / innerWidth - 0.5) * 1.2));
    } catch { return 0; }
  };
  const offs = [
    on('pot:door', d => { engine.play(d.open ? 'door.open' : 'door.shut', { pan: pan(d.seat) }); }),
    on('pot:spark', d => { engine.play(d.dir === 'out' ? 'spark.spiral.down' : 'spark.spiral', { pan: pan(d.seat) }); }),
  ];
  return { dispose() { for (const o of offs) o(); } };
}
