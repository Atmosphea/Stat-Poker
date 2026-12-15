// @ts-check
/**
 * Stat Poker's entry point (lane F, stage 1). FROZEN after stage 1: lanes run from their own
 * client/lanes/<lane>.js, which this file imports and starts.
 *
 * Order matters: the debug API (`window.__vc`), the clock and the seeded random generator exist
 * before anything emits. Then the store, the sounds, the page the address asks for, the fake feed
 * (`?fake=1`) and every lane's `start(app)`.
 *
 * Pages:  (default) the table   ?perf  the frame-rate overlay (with any page)
 *         ?soundboard  the sound mix page   ?materials  the material review   ?gauntlet  the gauntlet review
 * Query:  ?fake=1 (&fakeSpeed=N, &fakeLoop=1)   ?seats=N   ?seat=N   ?seed=N   ?mode=flat|desk
 */
import { vc } from './kit/debug.js';
import * as bus from './kit/bus.js';
import { clock } from './kit/util/clock.js';
import { runMode, loadEnv, hasWebGL2 } from './kit/mode.js';
import config from './config/index.js';
import { store } from './net/store.js';
import { startFake } from './net/fake.js';
import { SEATS } from '../shared/config.js';
import './kit/audio/index.js';
import * as a1 from './lanes/a1.js';
import * as a2 from './lanes/a2.js';
import * as a3 from './lanes/a3.js';
import * as a4 from './lanes/a4.js';
import * as a5 from './lanes/a5.js';
import * as b1 from './lanes/b1.js';
import * as b2 from './lanes/b2.js';
import * as b3 from './lanes/b3.js';
import * as b4 from './lanes/b4.js';
import * as z from './lanes/z.js';
import * as r2g from './lanes/r2g.js';
import * as r2c from './lanes/r2c.js';
import * as r2p from './lanes/r2p.js';
import dA1 from './debug/a1.js';
import dA2 from './debug/a2.js';
import dA3 from './debug/a3.js';
import dA4 from './debug/a4.js';
import dA5 from './debug/a5.js';
import dB1 from './debug/b1.js';
import dB2 from './debug/b2.js';
import dB3 from './debug/b3.js';
import dB4 from './debug/b4.js';
import dZ from './debug/z.js';
import dR2g from './debug/r2g.js';
import dR2c from './debug/r2c.js';
import dR2p from './debug/r2p.js';

const query = new URLSearchParams(location.search);
const LANES = { a1, a2, a3, a4, a5, b1, b2, b3, b4, z, r2g, r2c, r2p };
const V = /** @type {any} */ (vc);
V.lanes = { a1: dA1, a2: dA2, a3: dA3, a4: dA4, a5: dA5, b1: dB1, b2: dB2, b3: dB3, b4: dB4, z: dZ, r2g: dR2g, r2c: dR2c, r2p: dR2p };
V.net = store;
V.game = {
  get snap() { return store.snap; },
  get you() { return store.you; },
  get seat() { return store.seat; },
  get log() { return store.log; },
  layout: () => V.stage?.layout?.() ?? null,
};
V.bus = bus;
V.config = config;

const int = (/** @type {string} */ k, /** @type {number} */ d) => { const v = parseInt(query.get(k) ?? '', 10); return Number.isFinite(v) ? v : d; };
const seats = Math.min(SEATS.max, Math.max(SEATS.min, int('seats', SEATS.default)));
const seat = Math.min(seats - 1, Math.max(0, int('seat', 0)));

/** What every lane's start(app) receives. */
const app = { stage: /** @type {any} */ (null), store, bus, vc, query, config, clock };
V.app = app;

if (query.has('perf')) import('./kit/scene/perf.js');

async function boot() {
  if (query.has('soundboard')) { await import('./kit/audio/soundboard.js'); return; }
  if (query.has('materials')) { await import(query.get('materials') === 'kit' ? './kit/scene/materials-review.js' : './materials/review.js'); return; }
  if (query.has('gauntlet')) { await import('./kit/gauntlet/review.js'); return; }
  if (runMode === 'desk') {
    try {
      const { createTableStage } = await import('./scene/table-stage.js');
      app.stage = createTableStage({ n: seats, you: seat });
      // the table follows the snapshot: seat count and your seat
      bus.on('net:snap', () => { const s = store.snap; if (s && store.seat !== null) app.stage.setSeats(s.n, store.seat); });
    } catch (e) {
      console.error('The table could not start.', e);
      noTable('The table could not start on this computer (WebGL2 is needed).');
    }
  } else if ((loadEnv.finePointer || loadEnv.query === 'desk') && !hasWebGL2()) {
    // a computer whose browser has no WebGL2 (lane Z): say so, rather than "join from a computer"
    noTable('The table needs WebGL2, which this browser has turned off or does not support. Try an up-to-date Chrome, Edge, Firefox or Safari, or turn on hardware acceleration in your browser settings.');
  } else {
    noTable('Stat Poker is played at a table on a computer with a mouse or trackpad. Join from a computer.');
  }
  if (query.get('fake') === '1') {
    V.fake = startFake(store, {
      speed: parseFloat(query.get('fakeSpeed') ?? '1') || 1,
      loop: query.get('fakeLoop') === '1',
      schedule: (ms, fn) => { clock.after(ms, fn); },
      onStep: (i, label) => bus.emit('fake:step', { i, label }),
    });
    V.fake.done.then((/** @type {number} */ n) => { bus.emit('fake:done', { events: n }); console.info(`[fake] game over: ${n} events`); });
  }
  for (const [name, lane] of Object.entries(LANES)) {
    try { lane.start(app); } catch (e) { console.error(`lane ${name} failed to start`, e); }
  }
}

/** @param {string} text */
function noTable(text) {
  const el = document.createElement('div');
  el.className = 'sp-no-table';
  el.textContent = text;
  document.body.append(el);
}

boot();
