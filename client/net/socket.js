// @ts-check
/**
 * The WebSocket to the table's server (lane A2). `connect()` opens /ws/<code>, says hello (with
 * the seat token kept in localStorage under the lobby code, so coming back within 10 minutes
 * gets the same seat and a full snapshot), feeds every frame to the store and reconnects with
 * back-off from 0.5 s to 8 s. `createTable()` makes a table and remembers the host token.
 *
 *   createTable({server?})        → {code, hostToken}      (POST /api/lobby)
 *   connect({code, name, server?}) → {close(), status()}   `server` = 'host:port' (default: this page's)
 * Query helpers for the page: ?table=CODE&name=Ana&server=localhost:8788
 */
import { store } from './store.js';
import { emit } from '../kit/bus.js';

/** The server's close code after an `error` frame (worker/lobby.js JOIN_CLOSE): never reconnect. */
export const JOIN_CLOSE = 4404;
export const RECONNECT_MS = Object.freeze({ min: 500, max: 8000 });
const KEY = (/** @type {string} */ code) => `stat-poker:token:${code}`;
/** Codes the server says are gone: don't retry. */
const FINAL = new Set(['no-lobby', 'bad-name', 'lobby-full', 'wrong-state', 'not-host']);

/** @param {string|undefined} server @param {boolean} ws */
function base(server, ws) {
  const secure = typeof location !== 'undefined' && location.protocol === 'https:';
  // ?server= is a development override only: on the live site it would send a seat token elsewhere
  const local = typeof location === 'undefined' || [undefined, 'localhost', '127.0.0.1'].includes(location.hostname);
  const host = (local ? server : undefined) ?? (typeof location !== 'undefined' ? location.host : 'localhost:8787');
  return `${ws ? (secure ? 'wss' : 'ws') : (secure ? 'https' : 'http')}://${host}`;
}
const storage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };

/** @param {{server?: string}} [o] @returns {Promise<{code: string, hostToken: string}>} */
export async function createTable(o = {}) {
  const r = await fetch(`${base(o.server, false)}/api/lobby`, { method: 'POST' });
  if (!r.ok) throw new Error(r.status === 429 ? await r.text() : `Could not make a table (${r.status}).`);
  const j = await r.json();
  storage()?.setItem(KEY(j.code), j.hostToken);
  return j;
}

/**
 * @param {{code: string, name: string, server?: string, WebSocketImpl?: any}} o
 */
export function connect(o) {
  const { code, name } = o;
  const WS = o.WebSocketImpl ?? WebSocket;
  let ws = /** @type {any} */ (null), closed = false, delay = RECONNECT_MS.min, timer = /** @type {any} */ (null), state = 'connecting';
  let sawWelcome = false;

  const open = () => {
    state = 'connecting';
    let welcomed = false; // this socket, not an earlier one
    ws = new WS(`${base(o.server, true)}/ws/${code}`);
    ws.onopen = () => {
      state = 'open';
      store.setTransport({ send: (/** @type {string} */ t) => { if (ws?.readyState === 1) ws.send(t); }, close: () => ws?.close() });
      const token = storage()?.getItem(KEY(code)) ?? store.token ?? undefined;
      store.send('hello', { name, ...(token ? { token } : {}) });
    };
    ws.onmessage = (/** @type {MessageEvent} */ e) => {
      if (typeof e.data !== 'string') return;
      const ok = store.apply(e.data);
      let msg = null; try { msg = JSON.parse(e.data); } catch { /* store rejected it */ }
      if (ok && msg?.t === 'welcome') { sawWelcome = welcomed = true; delay = RECONNECT_MS.min; storage()?.setItem(KEY(code), msg.token); }
      if (msg?.t === 'err' && FINAL.has(msg.code) && !sawWelcome) {
        closed = true; ws.close();
        // WP-01 item 1: an older server (or a refusal without the new frame) still ends "Joining…"
        const map = /** @type {Record<string, string>} */ ({ 'no-lobby': 'no-table', 'lobby-full': 'table-full' });
        if (!store.joinError && map[msg.code]) { store.joinError = { code: map[msg.code], msg: msg.msg }; emit('net:error', { ...store.joinError }); }
      }
      if (msg?.t === 'err' && FINAL.has(msg.code) && sawWelcome && !welcomed) { closed = true; ws.close(); globalThis.location?.reload?.(); }
      if (msg?.t === 'error') { closed = true; state = 'refused'; } // WP-01 item 1: the server closes it (4404)
    };
    ws.onclose = (/** @type {CloseEvent} */ e) => {
      store.connected = false; if (state !== 'refused') state = 'closed';
      emit('net:close', { code: e.code, reason: e.reason || 'closed' });
      if (e.code === JOIN_CLOSE) { closed = true; state = 'refused'; if (sawWelcome && !welcomed) return void globalThis.location?.reload?.(); if (!store.joinError) emit('net:error', { code: e.reason || 'no-table', msg: "That table doesn't exist." }); }
      if (closed || e.code === 1008 || e.code === 4000) return; // done, abusive, or replaced by a newer tab
      timer = setTimeout(open, delay);
      delay = Math.min(RECONNECT_MS.max, delay * 2);
    };
    ws.onerror = () => { /* onclose follows */ };
  };
  open();
  return {
    close() { closed = true; clearTimeout(timer); ws?.close(); store.setTransport(null); },
    status: () => state,
    get delay() { return delay; },
  };
}

/** Wire the page's query to a connection: ?table=CODE&name=Ana[&server=host:port]. @param {URLSearchParams} q */
export function connectFromQuery(q) {
  const code = q.get('table'), name = q.get('name');
  if (!code || !name) return null;
  return connect({ code, name, server: q.get('server') ?? undefined });
}
