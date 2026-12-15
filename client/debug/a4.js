// @ts-check
// Lane A4's debug hooks, put on window.__vc.lanes.a4 by client/main.js. Owned by lane A4.
//
//   __vc.lanes.a4.fire(name)    fire one Pot effect with sensible arguments (screenshots, tests):
//                               'doors' | 'beams' | 'spark' | 'ribbons' | 'rough' | 'lightning' |
//                               'pour' | 'tally' | 'signs' | 'spin' | 'crown'
//   __vc.lanes.a4.state()       doors, beams, sparks, signs, towers, slider, other hands
//   __vc.lanes.a4.drawCalls()   draw calls in the last frame and per pass (perf checks)

/** @type {any} */
let A = null;

const debug = {
  /** @param {any} a {stage, pot, table, others, store, sandbox} */
  attach(a) { A = a; },
  /** WP-04 pass 2 (lane P, idle gate): lane G's remote-hands loop, for its `wakeWhy()` tally */
  others: () => A?.others ?? null,
  /** @param {string} name @param {any[]} args */
  fire(name, ...args) {
    if (!A) return null;
    const { pot } = A;
    const seat = args[0] ?? 0;
    switch (name) {
      case 'doors': return pot.doors.set(seat, args[1] ?? !pot.doors.isOpen(seat));
      case 'beams': return pot.beams.set(seat, args[1] ?? !(pot.beams.state()[seat] > 0.5));
      case 'spark': return pot.spark.in(seat);
      case 'ribbons': pot.bowl.setEnergy(args[0] ?? 1); return Promise.resolve();
      case 'burst': return pot.bowl.burst();
      case 'rough': pot.rough.show(args[0] ?? 7); return Promise.resolve();
      case 'lightning': return pot.lightning.strike(seat, args[1]);
      case 'pour': return pot.pour.to(seat);
      case 'tally': return pot.tally.show(args[0] ?? 17);
      case 'signs': return pot.signs.show(args[0] ?? 'Boars killed');
      case 'spin': return pot.spin.start();
      case 'crown': return pot.crown.moveTo(seat);
      default: throw new Error(`unknown effect ${name}`);
    }
  },
  state() {
    if (!A) return null;
    const { pot, table, others } = A;
    return {
      doors: pot.doors.state(), beams: pot.beams.state(), sparks: pot.spark.state(), signs: pot.fx.signs.angles(),
      towers: table.towers.counts(), slider: table.slider.state(), others: others.state(), crown: pot.crown.seat,
    };
  },
  /** Draw calls in the last frame (the stage counts every pass: shadow, bloom, main). */
  drawCalls() { return A?.stage?.stats().perFrame ?? null; },
  /** @param {number} n */
  sandbox(n) { A?.sandbox(n); },
};
export default debug;
