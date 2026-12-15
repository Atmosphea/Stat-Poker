// @ts-check
/**
 * Pointers across the table (lane A2; WP-02 item 30: C). Yours go out as `cursor` messages while the pointer moves
 * (at most 30 a second; a heartbeat every 500 ms when it stands still, so remote hands never freeze); the other seats' come in through the store
 * and are played back through a 100 ms interpolation buffer so their gauntlets glide. A seat goes
 * quiet after 2 s without a message. Cursors are never stored by the server.
 *
 *   presence.move({x, y, z?, pose, mode})   call on every pointer move (A4's table input)
 *   presence.sample(now)  → [{seat, x, y, z, pose, mode}]  for each remote seat that is still active
 *   presence.stop()
 * Bus: listens to 'presence:move' (same data as move()); emits 'presence:quiet' {seat}.
 */
import { LIMITS } from '../../shared/config.js';
import { store } from './store.js';
import { emit, on } from '../kit/bus.js';

export const PRESENCE = Object.freeze({
  /** the owner, backend.md: cursor positions are sent only while moving, at up to 15 a second */
  sendGapMs: Math.ceil(1000 / LIMITS.cursorPerSecond),
  /** WP-02 item 30: a seat goes quiet only after 6 s without a cursor; an idle player's client repeats its last cursor (heartbeat) so nobody freezes or vanishes */
  quietMs: 6000,
  /** WP-02 item 30: heartbeat while the pointer stands still */
  heartbeatMs: 500,
  /** the owner, A2 task: a 100 ms interpolation buffer */
  delayMs: 100,
  /** points kept per seat */
  keep: 12,
});

/** @param {{store?: any, now?: () => number}} [o] */
export function createPresence(o = {}) {
  const st = o.store ?? store, clock = o.now ?? (() => performance.now());
  /** @type {Map<number, Array<any>>} */
  const remote = new Map();
  /** @type {Set<number>} */ const quiet = new Set();
  let lastSent = -Infinity, pending = /** @type {any} */ (null), timer = /** @type {any} */ (null), lastMsg = /** @type {any} */ (null), beat = /** @type {any} */ (null);
  let sent = 0;

  const flush = () => {
    timer = null;
    if (!pending) return;
    const m = pending; pending = null; lastSent = clock(); sent++; lastMsg = m;
    st.send('cursor', m);
  };
  const heartbeat = () => { if (lastMsg && clock() - lastSent >= PRESENCE.heartbeatMs - 5 && (st.connected || st.fake) && st.seat !== null) { lastSent = clock(); sent++; st.send('cursor', lastMsg); } };
  beat = setInterval(heartbeat, PRESENCE.heartbeatMs);
  /** @param {number} v @param {number} lo @param {number} hi */
  const cl = (v, lo, hi) => Math.max(lo, Math.min(hi, +v.toFixed(3)));
  /** @param {{x: number, y: number, z?: number, pose: string, mode: string, curl?: number, palm?: boolean, phase?: string, lift?: number, su?: number, sv?: number, zoom?: number}} c */
  function move(c) {
    if (st.seat === null || !st.connected && !st.fake) return;
    pending = {
      x: +c.x.toFixed(2), y: +c.y.toFixed(2), ...(c.z !== undefined ? { z: +c.z.toFixed(2) } : {}), pose: c.pose, mode: c.mode,
      ...(c.curl !== undefined ? { curl: cl(c.curl, 0, 1) } : {}), ...(c.palm !== undefined ? { palm: !!c.palm } : {}),
      ...(c.phase !== undefined ? { phase: c.phase } : {}), ...(c.lift !== undefined ? { lift: cl(c.lift, 0, 1) } : {}),
      ...(c.su !== undefined ? { su: cl(c.su, 0, 1) } : {}), ...(c.sv !== undefined ? { sv: cl(c.sv, 0, 1) } : {}),
      ...(c.zoom !== undefined ? { zoom: cl(c.zoom, -100, 200) } : {}),
      ...(away ? { away: true } : {}),
    };
    const wait = PRESENCE.sendGapMs - (clock() - lastSent);
    if (wait <= 0) flush(); else if (!timer) timer = setTimeout(flush, wait); // trailing edge: the latest position goes out
  }
  // WP-09 item 130: a hidden tab is away: say so at once (and in every heartbeat while hidden), and not away on return
  let away = false;
  /** @param {boolean} on */
  function setAway(on) {
    if (away === on) return;
    away = on;
    if (pending) { if (on) pending.away = true; else delete pending.away; }
    if (lastMsg) {
      lastMsg = on ? { ...lastMsg, away: true } : (({ away: _a, ...rest }) => rest)(lastMsg);
      if ((st.connected || st.fake) && st.seat !== null) { lastSent = clock(); sent++; st.send('cursor', lastMsg); }
    }
  }
  const onVis = () => setAway(typeof document !== 'undefined' && document.visibilityState === 'hidden');
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis);
  const offMove = on('presence:move', (/** @type {any} */ d) => move(d));
  const offCursor = on('net:cursor', (/** @type {{cursors: any[]}} */ d) => {
    const t = clock();
    for (const c of d.cursors) {
      if (c.seat === st.seat) continue;
      const a = remote.get(c.seat) ?? [];
      a.push({ t, x: c.x, y: c.y, z: c.z ?? 0, pose: c.pose, mode: c.mode, curl: c.curl ?? 0, palm: !!c.palm, phase: c.phase ?? 'hand', lift: c.lift ?? 0, su: c.su ?? 0.5, sv: c.sv ?? 0.5, zoom: c.zoom ?? 0, away: !!c.away });
      if (a.length > PRESENCE.keep) a.shift();
      remote.set(c.seat, a); quiet.delete(c.seat);
    }
  });

  /** @param {number} [now] */
  function sample(now = clock()) {
    const out = [], at = now - PRESENCE.delayMs;
    for (const [seat, a] of remote) {
      const last = a[a.length - 1];
      if (now - last.t > PRESENCE.quietMs) { if (!quiet.has(seat)) { quiet.add(seat); emit('presence:quiet', { seat }); } continue; }
      let i = a.length - 1;
      while (i > 0 && a[i - 1].t > at) i--;
      const b = a[i], p = a[i - 1];
      if (!p || at >= b.t) { out.push({ seat, ...b, u: b.su, v: b.sv }); continue; }
      const k = Math.max(0, Math.min(1, (at - p.t) / (b.t - p.t || 1))), L = (/** @type {string} */ f) => p[f] + (b[f] - p[f]) * k;
      out.push({ seat, ...b, x: L('x'), y: L('y'), z: L('z'), curl: L('curl'), lift: L('lift'), su: L('su'), sv: L('sv'), u: L('su'), v: L('sv'), zoom: L('zoom') });
    }
    return out;
  }
  /** WP-02 contract: lanes add their own cursor fields (G: curl, palm, phase, su, sv, zoom; C: lift) @type {Map<string, () => Record<string, any>>} */
  const extras = new Map();
  /** the extras' current values, merged (what lane A4's input loop adds to every `presence:move`) */
  const collectExtras = () => { const o = {}; for (const f of extras.values()) { try { Object.assign(o, f() ?? {}); } catch { /* an extra is never fatal */ } } return o; };
  return {
    move, sample, remote, setAway,
    /** WP-09 item 130: is this seat away now (its last cursor said so)? @param {number} seat */
    away: (/** @type {number} */ seat) => !!remote.get(seat)?.at(-1)?.away,
    /** WP-09 item 130: ms since this seat's last cursor (Infinity: never) @param {number} seat */
    quietFor: (/** @type {number} */ seat, now = clock()) => { const a = remote.get(seat); return a?.length ? now - a[a.length - 1].t : Infinity; },
    /** @param {string} name @param {() => Record<string, any>} fn @returns {() => void} */
    addExtra(name, fn) { extras.set(name, fn); return () => { extras.delete(name); }; },
    collectExtras, get sent() { return sent; },
    stop() { offMove(); offCursor(); clearTimeout(timer); clearInterval(beat); if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis); },
  };
}

/** The page's one presence. */
export const presence = createPresence();
