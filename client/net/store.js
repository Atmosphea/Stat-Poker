// @ts-check
/**
 * The client's view of the game (herder kit f-foundation.md step 11). OWNER: lane A2 from stage 2
 * (they feed it from client/net/socket.js); stage 1 wrote the interface and the fake feed's path.
 * The interface below is frozen after stage 1; the body may change.
 *
 *   store.snap        the last public snapshot (shared/protocol.js SNAPSHOT), or null
 *   store.you         your own stats and picks {adapter, stats, picks} (never anyone else's)
 *   store.seat        your seat, store.host, store.token
 *   store.cursors     Map seat → the last cursor of each other seat
 *   store.log         every game event received, in order: {n, e, d, at}
 *   store.frames      every frame received or sent (ring buffer): {t, dir: 'in'|'out', text}
 *   store.apply(x)    feed one server → client message (text or object); validates it first
 *   store.send(t, b)  send one client → server message (validated) through the transport
 *   store.setTransport({send(text), close()})  socket.js or the fake feed
 *   store.on(name, fn)                         the bus, for convenience
 *
 * Bus events: net:welcome {seat, host}, net:snap {state, step, hand, ev}, net:you {stats, picks},
 * net:cursor {cursors}, net:ev {n, e, d}, game:<e> (data d), net:err {code, msg}, net:send {t},
 * net:error {code: 'no-table'|'table-full'|'table-ended', msg} (WP-01 item 1: the join failed; no retry).
 * Out-of-order or repeated `ev` numbers are dropped (the server numbers them from 1).
 */
import { validate, encode } from '../../shared/protocol.js';
import { emit, on } from '../kit/bus.js';

const MAX_FRAMES = 4000;

export function createStore() {
  /** @type {{send(text: string): void, close?(): void} | null} */
  let transport = null;
  const store = {
    /** @type {any} */ snap: null,
    /** @type {{adapter: string|null, stats: any[], picks: string[]}} */ you: { adapter: null, stats: [], picks: [] },
    /** @type {number|null} */ seat: null,
    host: false,
    /** @type {string|null} */ token: null,
    connected: false,
    fake: false,
    /** @type {Map<number, any>} */ cursors: new Map(),
    /** @type {{n: number, e: string, d: any, at: number}[]} */ log: [],
    /** @type {{t: number, dir: 'in'|'out', text: string}[]} */ frames: [],
    /** frames that failed validation (a bug on the sender's side) */
    /** @type {{text: string, error: string}[]} */ rejected: [],
    /** log every event to the console as it arrives (the fake feed turns it on) */
    verbose: false,
    /** the last join failure (`error` frame), or null (WP-01 item 1) */
    /** @type {{code: string, msg: string}|null} */ joinError: null,

    /**
     * Feed one server → client message.
     * @param {string | object} msg @returns {boolean} accepted
     */
    apply(msg) {
      const text = typeof msg === 'string' ? msg : JSON.stringify(msg);
      record('in', text);
      let obj;
      try { obj = typeof msg === 'string' ? JSON.parse(msg) : msg; } catch { store.rejected.push({ text, error: 'not JSON' }); return false; }
      const r = validate(obj, 's2c');
      if (!r.ok) { store.rejected.push({ text: text.slice(0, 400), error: r.error }); console.error(`[net] rejected ${obj?.t}: ${r.error}`); return false; }
      switch (obj.t) {
        case 'welcome':
          store.seat = obj.seat; store.token = obj.token; store.host = obj.host; store.snap = obj.snap; store.connected = true;
          emit('net:welcome', { seat: obj.seat, host: obj.host });
          emit('net:snap', summary(obj.snap));
          break;
        case 'snap':
          store.snap = obj.snap;
          if (store.seat !== null) store.host = obj.snap.host === store.seat;
          emit('net:snap', summary(obj.snap));
          break;
        case 'you':
          store.you = { adapter: obj.adapter, stats: obj.stats, picks: obj.picks };
          emit('net:you', { stats: obj.stats.length, picks: obj.picks.length });
          break;
        case 'cursor':
          for (const c of obj.cursors) if (c.seat !== store.seat) store.cursors.set(c.seat, c);
          emit('net:cursor', { cursors: obj.cursors });
          break;
        case 'ev': {
          if (obj.n === 0) { // WP-02: a transient event (potTouch, coinDrop): relayed, never numbered, never logged
            emit('net:ev', { n: 0, e: obj.e, d: obj.d });
            emit('game:' + obj.e, obj.d);
            break;
          }
          const last = store.log.length ? store.log[store.log.length - 1].n : 0;
          if (obj.n <= last) return false;
          const entry = { n: obj.n, e: obj.e, d: obj.d, at: obj.at };
          store.log.push(entry);
          if (store.verbose) console.info(`[net] ev ${obj.n} ${obj.e} ${JSON.stringify(obj.d)}`);
          emit('net:ev', { n: obj.n, e: obj.e, d: obj.d });
          emit('game:' + obj.e, obj.d);
          break;
        }
        case 'err':
          emit('net:err', { code: obj.code, msg: obj.msg });
          break;
        case 'error': // WP-01 item 1: a join that can't happen (no-table | table-full | table-ended)
          store.joinError = { code: obj.code, msg: obj.msg };
          emit('net:error', { code: obj.code, msg: obj.msg });
          break;
      }
      return true;
    },

    /**
     * Send a client → server message (throws on a message that doesn't validate: a bug here).
     * @param {string} t @param {object} [body]
     */
    send(t, body = {}) {
      const text = encode(t, body, 'c2s');
      record('out', text);
      emit('net:send', { t });
      transport?.send(text);
    },

    /** @param {{send(text: string): void, close?(): void} | null} tr @param {{fake?: boolean}} [o] */
    setTransport(tr, o = {}) {
      transport = tr; store.fake = !!o.fake;
      emit('net:open', { fake: store.fake });
    },
    close() { transport?.close?.(); transport = null; store.connected = false; emit('net:close', { code: 1000, reason: 'closed' }); },
    on,
    /** Your own seat in the snapshot. */
    me() { return store.seat === null ? null : store.snap?.seats?.[store.seat] ?? null; },
    /** Forget everything (tests). */
    reset() {
      store.snap = null; store.you = { adapter: null, stats: [], picks: [] }; store.seat = null; store.host = false; store.token = null;
      store.connected = false; store.joinError = null; store.cursors.clear(); store.log.length = 0; store.frames.length = 0; store.rejected.length = 0;
    },
  };
  /** @param {'in'|'out'} dir @param {string} text */
  function record(dir, text) {
    store.frames.push({ t: Date.now(), dir, text });
    if (store.frames.length > MAX_FRAMES) store.frames.splice(0, store.frames.length - MAX_FRAMES);
  }
  return store;
}

/** @param {any} s */
const summary = s => ({ state: s.state, step: s.step, hand: s.hand, ev: s.ev });

/** The page's one store. */
export const store = createStore();
/** @typedef {ReturnType<typeof createStore>} Store */
