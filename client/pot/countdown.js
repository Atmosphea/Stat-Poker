// @ts-check
/**
 * The countdown (b1-before.md item 10; flow.md state 5): the first spark in starts 10 s, drawn in the
 * Pot as rough glowing numbers; A4's bowl ribbons speed up and brighten as it falls (`bowl.setEnergy`);
 * each second beats (`countdown.beat`, louder toward 1). A hand start (all in, or 0 s) or everyone
 * pulling out clears it.
 *
 * WP-09 items 128 / 129 (the owner): no numbers and no sound. Every countdown shows as the orange lights on the chalice ring
 * (client/table/ring-lights.js), going out one by one; the default countdown beat is gone.
 */
import { on } from '../kit/bus.js';
import { secondsLeft, energyAt } from '../ui/pure.js';
import { litCount } from '../table/ring-lights.js';
import B1 from '../config/b1.js';

/** States whose snapshot can carry a countdown (WP-01 item 18). */
export const COUNTING = Object.freeze(['countdown', 'anteUp', 'sheet']);

/** @param {{stage: any, store: any}} o */
export function createCountdown({ stage, store }) {
  const pot = stage.pot, ctx = stage.ctx;
  const C = B1.countdown;
  let active = false, endsAt = 0, totalMs = 0, shownSec = -1, lastEnergy = -1, offset = 0, stopWake = /** @type {null|(() => void)} */ (null);
  let beats = 0;

  /** server clock − this clock, from each snapshot */
  const syncClock = () => { const s = store.snap; if (s?.now) offset = s.now - Date.now(); };
  const serverNow = () => Date.now() + offset;

  function start(/** @type {{endsAt: number, ms: number}} */ c) {
    if (active && endsAt === c.endsAt) return;
    active = true; endsAt = c.endsAt; totalMs = c.ms; shownSec = -1; lastEnergy = -1;
    // WP-04 item 1 (idle ≈ 5 redraws/s): no keep-awake of its own: the number changes once a second (it
    // redraws then), the rough number boils at 6 fps, and the ribbons ask for frames while energised
    stopWake?.(); stopWake = null;
    tick();
  }
  function stop() {
    if (!active) return;
    active = false; shownSec = -1;
    stopWake?.(); stopWake = null;
    lights()?.set(0); pot.bowl.setEnergy(0);
  }
  const lights = () => stage.table?.ringLights ?? null;
  function tick() {
    if (!active) return;
    // WP-06 (requests/wp06-c.md): a HELD ante step (a first-timer's tour, a late joiner picking) has no running clock:
    // its endsAt is only the cap, so the bowl shows no seconds and beats nothing until the server sends a fresh countdown
    if (store.snap?.countdown?.hold) {
      if (shownSec !== -2) { shownSec = -2; lights()?.set(0); }
      if (lastEnergy !== 0) { lastEnergy = 0; pot.bowl.setEnergy(0); }
      return;
    }
    const now = serverNow(), left = endsAt - now;
    const sec = secondsLeft(endsAt, now);
    if (sec !== shownSec) {
      shownSec = sec;
      if (sec > 0) beats++;
      // WP-06 item 2: no frame of its own: the stage's idle tick (≤ 200 ms) draws the change
    }
    lights()?.set(litCount(left, totalMs));
    // the bowl's ribbons speed up only for the countdown to a hand (b1 item 10); the ante step's and the
    // sheet's clocks are step timers: the number counts, the bowl stays calm (WP-04 item 1)
    const e = store.snap?.state === 'countdown' ? energyAt(left, totalMs, C.energyFrom, C.energyTo) : 0;
    if (Math.abs(e - lastEnergy) > 0.01) { lastEnergy = e; pot.bowl.setEnergy(e); }
  }
  const offFrame = ctx.onPhase('scene', tick);

  const offs = [
    on('net:snap', () => {
      syncClock();
      const s = store.snap;
      // WP-01 item 18 (lane R1-S): the ante-up and the stat sheet count down too, and never stall
      if (s && COUNTING.includes(s.state) && s.countdown) start(s.countdown);
      else if (!s || !COUNTING.includes(s.state) || !s.countdown) stop();
    }),
    on('game:countdown', d => { syncClock(); start({ endsAt: d.endsAt, ms: d.ms }); }),
    on('game:countdownCancel', stop),
    on('game:handStart', stop),
  ];
  return {
    state: () => ({ active, held: !!store.snap?.countdown?.hold, endsAt, totalMs, shownSec, secondsLeft: active ? secondsLeft(endsAt, serverNow()) : null, energy: lastEnergy, beats }),
    dispose() { offFrame?.(); for (const o of offs) o(); stop(); },
  };
}
