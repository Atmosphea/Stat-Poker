// @ts-check
/**
 * Lobby: one Durable Object per table (lane A2; backend.md "Server shape"). Holds shared/flow.js's
 * state, saves it to SQLite after every change, and talks to the players' sockets with the
 * WebSocket Hibernation API (a seat lives in each socket's attachment, so the object can be evicted
 * between messages and loses nothing). One alarm serves every named deadline in `timers`.
 *
 *   SQLite: meta (k, v)  seats (seat, json)  stats (seat, adapter, json)  picks (seat, json)
 *           events (n, e, d, at)  ledger (k, v: 'ledger' | 'hand' | 'pile')  timers (name, at)
 *
 * Everything a seat receives is built from `viewFor`; cursors are relayed and never stored.
 */
import { DurableObject } from 'cloudflare:workers';
import { encode, validate, byteLength, ERR } from '../shared/protocol.js';
import { LIMITS, SEATS } from '../shared/config.js';
import * as F from '../shared/flow.js';
import { engine } from './hand.js';
import { newBot, decide, observe, wander } from './botbrain.js';
import { randomToken, sha256hex } from './util.js';

/** The upload of a save may be bigger than other messages (it is a whole stat list, up to 5,000). */
const STATS_BYTES = 2 * 1024 * 1024;
const CURSOR_GAP_MS = 1000 / LIMITS.cursorPerSecond;
const BOT_TICK_MS = 250;
const EVENT_KEEP = 2000;

/** @returns {number} 0 ≤ r < 1 from crypto */
const secureRandom = () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;

/** WP-01 item 1: what each join failure says. */
export const JOIN_MSG = Object.freeze({
  'no-table': "That table doesn't exist. Check the code, or ask the host for a new link.",
  'table-full': 'That table is full.',
  'table-ended': 'That table has ended.',
});
/** The socket closes with this code after an `error` frame: don't reconnect. */
export const JOIN_CLOSE = 4404;

/** Say why a join failed, then close. @param {WebSocket} ws @param {'no-table'|'table-full'|'table-ended'} code */
export function refuse(ws, code) {
  const legacy = { 'no-table': ERR.NO_LOBBY, 'table-full': ERR.LOBBY_FULL, 'table-ended': ERR.WRONG_STATE }[code];
  try { ws.send(encode('error', { code, msg: JOIN_MSG[code] }, 's2c')); } catch { /* closed */ }
  try { ws.send(encode('err', { code: legacy, msg: JOIN_MSG[code] }, 's2c')); } catch { /* closed */ } // older screens
  try { ws.close(JOIN_CLOSE, code); } catch { /* closed */ }
}
/** An accepted socket that only says why, for a table that isn't there. @param {'no-table'|'table-full'|'table-ended'} code */
export function refuseSocket(code) {
  const pair = new WebSocketPair();
  pair[1].accept();
  refuse(pair[1], code);
  return new Response(null, { status: 101, webSocket: pair[0] });
}


/** A paused table is kept this long for looking into, then deleted like any other. */
const PAUSED_KEEP_MS = 7 * 24 * 60 * 60_000;
export class Lobby extends DurableObject {
  /** @param {any} ctx @param {any} env */
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    for (const q of [
      'CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS seats (seat INTEGER PRIMARY KEY, json TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS stats (seat INTEGER PRIMARY KEY, adapter TEXT, json TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS picks (seat INTEGER PRIMARY KEY, json TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS events (n INTEGER PRIMARY KEY, e TEXT NOT NULL, d TEXT NOT NULL, at INTEGER NOT NULL)',
      'CREATE TABLE IF NOT EXISTS ledger (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS timers (name TEXT PRIMARY KEY, at INTEGER NOT NULL)',
    ]) this.sql.exec(q);
    /** @type {F.FlowState | null} */ this.game = null;
    this.loaded = false;
    /** @type {string | null} */ this.paused = null;
    /** @type {Map<WebSocket, {sec: number, count: number, abuse: number}>} */ this.rate = new Map();
    /** @type {Map<number, number>} */ this.lastCursor = new Map();
    /** @type {Map<number, number>} */ this.lastTouch = new Map();
    /** @type {Map<number, number>} */ this.lastLift = new Map();
    /** @type {Map<number, any>} DEV bots */ this.bots = new Map();
    this.coreJson = '';
    this.wiped = false;
  }

  // ── loading and saving ───────────────────────────────────────────────────────────────────
  /** @param {string} k @returns {string | null} */
  getMeta(k) { const r = [...this.sql.exec('SELECT v FROM meta WHERE k = ?', k)][0]; return r ? /** @type {string} */ (r.v) : null; }
  /** @param {string} k @param {string} v */
  setMeta(k, v) { this.sql.exec('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, v); }

  /** Read the game back from SQLite (first use after the object was evicted). @returns {F.FlowState | null} */
  load() {
    if (this.wiped) return null;
    if (this.loaded) return this.game;
    this.loaded = true;
    const core = this.getMeta('core');
    this.paused = this.getMeta('paused');
    if (!core) return (this.game = null);
    this.coreJson = core;
    const g = /** @type {any} */ (JSON.parse(core));
    g.seats = Array.from({ length: g.n }, () => null);
    for (const r of this.sql.exec('SELECT seat, json FROM seats')) g.seats[/** @type {number} */ (r.seat)] = JSON.parse(/** @type {string} */ (r.json));
    for (const r of this.sql.exec('SELECT seat, adapter, json FROM stats')) { const p = g.seats[/** @type {number} */ (r.seat)]; if (p) { p.adapter = r.adapter; p.stats = JSON.parse(/** @type {string} */ (r.json)); } }
    for (const r of this.sql.exec('SELECT seat, json FROM picks')) { const p = g.seats[/** @type {number} */ (r.seat)]; if (p) p.picks = JSON.parse(/** @type {string} */ (r.json)); }
    const led = Object.fromEntries([...this.sql.exec('SELECT k, v FROM ledger')].map(r => [r.k, JSON.parse(/** @type {string} */ (r.v))]));
    g.ledger = led.ledger ?? { holdings: {}, bought: {}, log: [] };
    g.hand = led.hand ?? null;
    g.pile = led.pile ?? { pool: [], gone: [], picks: {}, values: {} };
    g.pile.values = {}; // derived: every picked seat's values come from its stats
    for (const p of g.seats) if (p && p.picked) g.pile.values[p.seat] = Object.fromEntries(p.stats.map((/** @type {any} */ s) => [s.id, s.value]));
    g.timers = Object.fromEntries([...this.sql.exec('SELECT name, at FROM timers')].map(r => [r.name, r.at]));
    return (this.game = g);
  }

  /** @param {F.FlowState | null} prev @param {F.FlowState} next */
  save(prev, next) {
    this.ctx.storage.transactionSync(() => {
      const { seats, hand, ledger, pile, timers, ...core } = /** @type {any} */ (next);
      const cj = JSON.stringify(core);
      if (cj !== this.coreJson) { this.setMeta('core', cj); this.coreJson = cj; }
      for (let i = 0; i < SEATS.max; i++) {
        const a = prev?.seats[i] ?? null, b = next.seats[i] ?? null;
        if (a === b) continue;
        if (!b) { for (const t of ['seats', 'stats', 'picks']) this.sql.exec(`DELETE FROM ${t} WHERE seat = ?`, i); continue; }
        const { stats, picks, ...rest } = b;
        this.sql.exec('INSERT INTO seats (seat, json) VALUES (?, ?) ON CONFLICT(seat) DO UPDATE SET json = excluded.json', i, JSON.stringify(rest));
        if (a?.stats !== stats) this.sql.exec('INSERT INTO stats (seat, adapter, json) VALUES (?, ?, ?) ON CONFLICT(seat) DO UPDATE SET adapter = excluded.adapter, json = excluded.json', i, b.adapter, JSON.stringify(stats));
        if (a?.picks !== picks) this.sql.exec('INSERT INTO picks (seat, json) VALUES (?, ?) ON CONFLICT(seat) DO UPDATE SET json = excluded.json', i, JSON.stringify(picks));
      }
      const put = (/** @type {string} */ k, /** @type {any} */ v) => { if (v === null || v === undefined) this.sql.exec('DELETE FROM ledger WHERE k = ?', k); else this.sql.exec('INSERT INTO ledger (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, JSON.stringify(v)); };
      if (prev?.ledger !== ledger) put('ledger', ledger);
      if (prev?.hand !== hand) put('hand', hand);
      if (prev?.pile !== pile) { const { values, ...lite } = pile; void values; put('pile', lite); }
      for (const name of Object.keys(timers)) if (prev?.timers[name] !== timers[name]) this.sql.exec('INSERT INTO timers (name, at) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET at = excluded.at', name, timers[name]);
      if (prev) for (const name of Object.keys(prev.timers)) if (!(name in timers)) this.sql.exec('DELETE FROM timers WHERE name = ?', name);
    });
  }

  /** @param {Array<{n: number, e: string, d: any}>} events @param {number} at */
  saveEvents(events, at) {
    if (!events.length) return;
    this.ctx.storage.transactionSync(() => {
      for (const e of events) this.sql.exec('INSERT OR REPLACE INTO events (n, e, d, at) VALUES (?, ?, ?, ?)', e.n, e.e, JSON.stringify(e.d), at);
      const last = events[events.length - 1].n;
      this.sql.exec('DELETE FROM events WHERE n < ?', last - EVENT_KEEP);
    });
  }

  /** The game, or null for a table that was never made. */
  ensure() { return this.load(); }

  // ── entry points ─────────────────────────────────────────────────────────────────────────
  /** @param {Request} req */
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/init' && req.method === 'POST') {
      if (this.ensure()) return new Response('exists', { status: 409 });
      const { code, hostTokenHash } = /** @type {any} */ (await req.json());
      const g = F.createLobby({ code, now: Date.now() });
      this.setMeta('hostTokenHash', hostTokenHash);
      this.save(null, g); this.game = g; this.loaded = true;
      await this.arm();
      return new Response('ok');
    }
    if (url.pathname === '/dev/bots' && req.method === 'POST') return this.devBots(req);
    if (url.pathname === '/dev/state' && req.method === 'GET' && /** @type {any} */ (this.env).DEV === '1') {
      const g = this.ensure(); return Response.json({ paused: this.paused, state: g?.state, timers: g?.timers, hand: g?.handNo, evN: g?.evN });
    }
    await this.reconcile();
    const g = this.ensure();
    const upgrade = req.headers.get('Upgrade') === 'websocket';
    // WP-01 item 1: a browser can't read an upgrade's HTTP status, so a join that can't happen is a
    // socket that says why (`error`) and closes with 4404, instead of a 404 the client retries forever.
    if (!g) return upgrade ? refuseSocket('no-table') : new Response('no such table', { status: 404 });
    if (!upgrade) return new Response('expected a WebSocket', { status: 426 });
    if (g.closed || g.deleted) return refuseSocket('table-ended');
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ seat: null });
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  /** @param {WebSocket} ws @param {string | ArrayBuffer} data */
  async webSocketMessage(ws, data) {
    await this.reconcile();
    const g = this.ensure();
    if (!g) return ws.close(1011, 'no such table');
    if (typeof data !== 'string') return this.sendErr(ws, ERR.BAD_JSON, 'Text messages only.');
    // 60 a second per connection (excess dropped; 10 s of abuse closes the socket)
    const sec = Math.floor(Date.now() / 1000);
    let r = this.rate.get(ws);
    if (!r) this.rate.set(ws, (r = { sec, count: 0, abuse: 0 }));
    if (r.sec !== sec) { r.abuse = r.count > LIMITS.messagesPerSecond && sec === r.sec + 1 ? r.abuse + 1 : 0; r.sec = sec; r.count = 0; }
    r.count++;
    if (r.count > LIMITS.messagesPerSecond) { if (r.abuse + 1 >= 10) { ws.close(1008, 'too many messages'); } return; }

    const bytes = byteLength(data);
    const isStats = bytes > LIMITS.messageBytes && /^\{\s*"v"\s*:\s*1\s*,\s*"t"\s*:\s*"stats"/.test(data.slice(0, 40));
    if (bytes > (isStats ? STATS_BYTES : LIMITS.messageBytes)) return this.sendErr(ws, ERR.TOO_BIG, `Messages are at most ${LIMITS.messageBytes / 1024} KB.`);
    let msg;
    try { msg = JSON.parse(data); } catch { return this.sendErr(ws, ERR.BAD_JSON, 'That was not JSON.'); }
    const v = validate(msg, 'c2s');
    if (!v.ok) return this.sendErr(ws, v.code, v.error.slice(0, 190));

    const att = /** @type {{seat: number|null}} */ (ws.deserializeAttachment() ?? { seat: null });
    if (msg.t === 'hello') return this.hello(ws, att, msg);
    if (att.seat === null) return this.sendErr(ws, ERR.BAD_TOKEN, 'Say hello first.');
    if (msg.t === 'cursor') return this.cursor(att.seat, msg);
    if (msg.t === 'lift') return this.lift(att.seat, msg);
    if (msg.t === 'potTouch') return this.potTouch(att.seat, msg);
    if (this.paused) return this.sendErr(ws, ERR.SERVER, `The table is paused: ${this.paused}`);
    const out = this.dispatch({ type: 'c2s', seat: att.seat, msg });
    if (out.reject) this.sendErr(ws, out.reject.code, out.reject.msg);
    await this.arm();
  }

  /** @param {WebSocket} ws */
  async webSocketClose(ws) { this.rate.delete(ws); await this.dropped(ws); try { ws.close(); } catch { /* already closed */ } }
  /** @param {WebSocket} ws */
  async webSocketError(ws) { this.rate.delete(ws); await this.dropped(ws); }

  /** @param {WebSocket} ws */
  async dropped(ws) {
    const g = this.ensure();
    const att = /** @type {{seat: number|null}|null} */ (ws.deserializeAttachment());
    if (!g || !att || att.seat === null) return;
    const seat = att.seat;
    const others = this.ctx.getWebSockets().filter(o => o !== ws && /** @type {any} */ (o.deserializeAttachment())?.seat === seat && o.readyState === 1);
    if (others.length) return; // the seat has a newer connection
    this.dispatch({ type: 'leave', seat });
    this.lastCursor.delete(seat);
    await this.arm();
  }

  // ── hello: a seat, or the old seat back ──────────────────────────────────────────────────
  /** @param {WebSocket} ws @param {{seat: number|null}} att @param {any} msg */
  async hello(ws, att, msg) {
    const g = /** @type {F.FlowState} */ (this.ensure());
    if (att.seat !== null) return this.sendErr(ws, ERR.WRONG_STATE, 'You are already seated.');
    if (this.paused) return this.sendErr(ws, ERR.SERVER, `The table is paused: ${this.paused}`);
    let token = msg.token ?? null, tokenHash = token ? await sha256hex(token) : null;
    const known = tokenHash ? g.seats.some(p => p && !p.abandoned && p.tokenHash === tokenHash) : false;
    const isHostToken = !!tokenHash && tokenHash === this.getMeta('hostTokenHash') && g.host === null;
    if (!known && !isHostToken) {
      if (g.host === null) return this.sendErr(ws, ERR.NOT_HOST, 'The host has not arrived yet.');
      token = randomToken(16); tokenHash = await sha256hex(token);
    }
    if (!known && g.state === 'end') return refuse(ws, 'table-ended');
    if (!known && !g.seats.some(p => !p) && !(g.state !== 'lobby' && g.n < SEATS.max)) return refuse(ws, 'table-full'); // pass 3: a late joiner adds a seat (the reducer grows n)
    const out = this.dispatch({ type: 'join', seat: null, name: msg.name, tokenHash, conn: 'ws' });
    if (out.reject) {
      if (out.reject.code === ERR.NO_LOBBY) return refuse(ws, 'table-ended');
      if (out.reject.code === ERR.LOBBY_FULL) return refuse(ws, 'table-full');
      return this.sendErr(ws, out.reject.code, out.reject.msg);
    }
    const seat = /** @type {number} */ (out.seat);
    for (const o of this.ctx.getWebSockets()) if (o !== ws && /** @type {any} */ (o.deserializeAttachment())?.seat === seat) { o.serializeAttachment({ seat: null }); try { o.close(4000, 'replaced by a newer connection'); } catch { /* gone */ } }
    ws.serializeAttachment({ seat });
    const now = Date.now(), view = F.viewFor(/** @type {F.FlowState} */ (this.game), seat, now);
    this.send(ws, 'welcome', { seat, token, host: view.snap.host === seat, snap: view.snap });
    this.send(ws, 'you', view.you);
    await this.arm();
  }

  // ── presence ─────────────────────────────────────────────────────────────────────────────
  /** @param {number} seat @param {any} msg  relayed to the other seats at once, never stored; at most 15 a second per seat */
  cursor(seat, msg) {
    const now = Date.now(), last = this.lastCursor.get(seat) ?? 0;
    if (now - last < CURSOR_GAP_MS - 1) return;
    this.lastCursor.set(seat, now);
    const { v, t, ...c } = msg; void v; void t;
    this.fan(seat, 'cursor', { cursors: [{ seat, ...c }] });
  }
  /** WP-02 item 64: a touch on the chalice, relayed to everyone (also the sender: their own glow reads the same path); ≤ potTouchPerSecond per seat. @param {number} seat @param {any} msg */
  potTouch(seat, msg) {
    const now = Date.now(), last = this.lastTouch.get(seat) ?? 0;
    if (now - last < 1000 / LIMITS.potTouchPerSecond - 1) return;
    this.lastTouch.set(seat, now);
    this.transient('potTouch', { seat, x: msg.x, y: msg.y, k: msg.k });
  }
  /** WP-02 items 29, 49–51: coins lifted / dropped, display only, never money. `on` true = lifted (the holder's cursor.lift carries it), false = dropped with its momentum. @param {number} seat @param {any} msg */
  lift(seat, msg) {
    const now = Date.now(), last = this.lastLift.get(seat) ?? 0;
    if (msg.on && now - last < 1000 / LIMITS.liftPerSecond - 1) return; // a drop or a put-back always goes out
    this.lastLift.set(seat, now);
    this.transient('coinDrop', { seat, tower: msg.tower, n: msg.n, on: !!msg.on, bet: !!msg.bet, vx: msg.vx ?? 0, vy: msg.vy ?? 0, x: msg.x ?? 0, y: msg.y ?? 0, owner: msg.owner ?? seat });
  }
  /** A transient `ev` (n = 0): to every seated socket, never stored. @param {string} e @param {object} d */
  transient(e, d) {
    let text;
    try { text = encode('ev', { n: 0, e, d, at: Date.now() }, 's2c'); } catch (err) { return this.blocker(`bad ${e} frame: ${/** @type {Error} */ (err).message}`); }
    for (const o of this.ctx.getWebSockets()) {
      const s = /** @type {any} */ (o.deserializeAttachment())?.seat;
      if (s === null || s === undefined) continue;
      try { o.send(text); } catch { /* closing */ }
    }
  }
  /** Send to every seated socket except `except`'s seat. @param {number|null} except @param {string} t @param {object} body */
  fan(except, t, body) {
    let text;
    try { text = encode(t, body, 's2c'); } catch (e) { return this.blocker(`bad ${t} frame: ${/** @type {Error} */ (e).message}`); }
    for (const o of this.ctx.getWebSockets()) {
      const s = /** @type {any} */ (o.deserializeAttachment())?.seat;
      if (s === null || s === undefined || s === except) continue;
      try { o.send(text); } catch { /* closing */ }
    }
  }

  // ── the one place state changes ──────────────────────────────────────────────────────────
  /** @param {F.FlowInput} input @returns {F.FlowOutput} */
  dispatch(input) {
    const prev = /** @type {F.FlowState} */ (this.ensure());
    const now = Date.now();
    /** @type {F.FlowOutput} */ let out;
    try { out = F.reduce(prev, input, { now, random: secureRandom, engine }); } catch (e) {
      this.blocker(`reducer threw: ${/** @type {Error} */ (e).message}`);
      return /** @type {any} */ ({ state: prev, events: [], private: [], timers: [], reject: { code: ERR.SERVER, msg: 'The table hit a problem and is paused.' } });
    }
    if (out.reject) return out;
    const bad = this.checkInvariant(out.state);
    if (bad.length) {
      this.blocker(`money invariant: ${bad.join('; ')}`);
      return /** @type {any} */ ({ state: prev, events: [], private: [], timers: [], reject: { code: ERR.SERVER, msg: 'The table is paused: the money did not add up.' } });
    }
    this.save(prev, out.state);
    this.saveEvents(out.events, now);
    this.game = out.state;
    this.broadcast(out, now);
    for (const b of this.bots.values()) for (const e of out.events) observe(b, e);
    if (out.state.deleted) this.wipe();
    return out;
  }

  /** @param {F.FlowState} s @returns {string[]} */
  checkInvariant(s) {
    const errors = [...F.moneyCheck(s, engine).errors];
    if (s.hand && engine.poker.checkState) { const r = engine.poker.checkState(s.hand); if (!r.ok) errors.push(...r.errors); }
    return errors;
  }

  /** The failure is logged as a blocker, the new state is never saved, and the table pauses. @param {string} why */
  blocker(why) {
    this.paused = why.slice(0, 160);
    this.setMeta('paused', this.paused);
    this.setMeta('pausedAt', String(Date.now()));
    console.error(`[BLOCKER] table ${this.game?.code}: ${why}`);
    this.sql.exec('INSERT OR REPLACE INTO events (n, e, d, at) VALUES ((SELECT COALESCE(MAX(n), 0) + 1 FROM events), ?, ?, ?)', 'blocker', JSON.stringify({ why }), Date.now());
    for (const o of this.ctx.getWebSockets()) this.sendErr(o, ERR.SERVER, `The table is paused: ${this.paused}`);
  }

  /** Events first, then each seat's snapshot (built by viewFor). @param {F.FlowOutput} out @param {number} now */
  broadcast(out, now) {
    const g = /** @type {F.FlowState} */ (this.game);
    /** @type {Array<[WebSocket, string[]]>} */ const mail = [];
    try {
      const evFrames = out.events.map(e => encode('ev', { n: e.n, e: e.e, d: e.d, at: now }, 's2c'));
      for (const o of this.ctx.getWebSockets()) {
      const seat = /** @type {any} */ (o.deserializeAttachment())?.seat;
      if (seat === null || seat === undefined) continue;
      const mine = out.private.filter(p => p.seat === seat).map(p => encode(p.t, p.body, 's2c'));
      mail.push([o, [...evFrames, ...mine, encode('snap', { snap: F.viewFor(g, seat, now).snap }, 's2c')]]);
      }
    } catch (e) { return this.blocker(`broadcast: ${/** @type {Error} */ (e).message}`); }
    for (const [o, frames] of mail) { try { for (const f of frames) o.send(f); } catch { /* that socket is gone */ } }
  }

  /** @param {WebSocket} ws @param {string} t @param {object} body */
  send(ws, t, body) {
    let text;
    try { text = encode(t, body, 's2c'); } catch (e) { return this.blocker(`send ${t}: ${/** @type {Error} */ (e).message}`); }
    try { ws.send(text); } catch { /* closed */ }
  }
  /** @param {WebSocket} ws @param {string} code @param {string} msg */
  sendErr(ws, code, msg) { try { ws.send(encode('err', { code, msg: msg.slice(0, 200) }, 's2c')); } catch { /* closed */ } }

  // ── alarms: every named deadline, and (DEV) the bots ─────────────────────────────────────
  async arm() {
    if (this.paused) return this.ctx.storage.setAlarm(this.pausedUntil());
    const g = this.game;
    const times = [];
    if (g) { const n = F.nextTimer(g); if (n !== null) times.push(n); }
    if (this.bots.size) times.push(Date.now() + BOT_TICK_MS);
    if (!times.length) { await this.ctx.storage.deleteAlarm(); return; }
    const next = Math.min(...times), now = Date.now();
    await this.ctx.storage.setAlarm(next > now ? next : now + 1000);
  }

  pausedUntil() { return (Number(this.getMeta('pausedAt')) || Date.now()) + PAUSED_KEEP_MS; }

  async alarm() {
    await this.reconcile();
    const g = this.ensure();
    if (!g) return;
    if (this.paused && Date.now() >= this.pausedUntil()) return this.wipe();
    if (!this.paused) {
      for (let guard = 0; guard < 200 && this.game; guard++) {
        const due = F.dueTimers(this.game, Date.now());
        if (!due.length) break;
        const out = this.dispatch({ type: 'timer', name: due[0] });
        if (out.reject) { if (!this.paused) this.dropTimer(due[0]); break; }
      }
      if (this.bots.size) this.tickBots();
    }
    if (this.game?.deleted) return;
    await this.arm();
  }

  /** A timer the rules refused would come due again for ever. @param {string} name */
  dropTimer(name) {
    this.sql.exec('DELETE FROM timers WHERE name = ?', name);
    const { [name]: gone, ...timers } = /** @type {any} */ (this.game).timers; void gone;
    this.game = { .../** @type {any} */ (this.game), timers };
  }

  /** After a restart or deploy a socket can vanish without saying so: seats with no socket have left. */
  async reconcile() {
    if (this.reconciled) return;
    this.reconciled = true;
    const g = this.ensure();
    if (!g || this.paused) return;
    const live = new Set(this.ctx.getWebSockets().filter(o => o.readyState === 1).map(o => /** @type {any} */ (o.deserializeAttachment())?.seat));
    const lost = g.seats.filter(p => p && p.connected && !live.has(p.seat) && !this.bots.has(p.seat));
    for (const p of lost) this.dispatch({ type: 'leave', seat: /** @type {any} */ (p).seat });
    if (lost.length) await this.arm();
  }

  /** 7 days after the game: everything goes. */
  wipe() {
    for (const o of this.ctx.getWebSockets()) { try { o.close(1000, 'this table was deleted'); } catch { /* gone */ } }
    this.bots.clear();
    this.ctx.waitUntil((async () => { await this.ctx.storage.deleteAlarm(); this.wiped = true; this.game = null; await this.ctx.storage.deleteAll(); })());
  }

  // ── DEV bots: seats played from inside the object ────────────────────────────────────────
  /** @param {Request} req */
  async devBots(req) {
    if (/** @type {any} */ (this.env).DEV !== '1') return new Response('not found', { status: 404 });
    const g = this.ensure();
    if (!g) return new Response('no such table', { status: 404 });
    const body = /** @type {any} */ (await req.json().catch(() => ({})));
    if (body.stop) { this.bots.clear(); await this.arm(); return Response.json({ bots: [] }); }
    const n = Math.max(0, Math.min(SEATS.max, Number(body.n ?? 1)));
    const added = [];
    for (let i = 0; i < n; i++) {
      const name = `Bot ${this.bots.size + 1}`;
      const out = this.dispatch({ type: 'join', seat: null, name, tokenHash: `bot:${g.code}:${name}`, conn: 'bot' });
      if (out.reject || out.seat === null || out.seat === undefined) break;
      const mode = ['seek', 'reveal'].includes(body.mode) ? body.mode : null;
      this.bots.set(out.seat, newBot({ seat: out.seat, seed: Date.now() & 0xffff, players: SEATS.min, seats: this.game?.n ?? 4, readyMs: [1000, 4000], mode, followCashOut: body.followCashOut !== false }));
      added.push(out.seat);
    }
    await this.arm();
    return Response.json({ bots: [...this.bots.keys()], added });
  }

  tickBots() {
    const now = Date.now();
    for (const [seat, mem] of this.bots) {
      const g = /** @type {F.FlowState} */ (this.game);
      if (!g.seats[seat] || g.state === 'end') continue;
      const m = decide(F.viewFor(g, seat, now), mem, now);
      if (m) { const o = this.dispatch({ type: 'c2s', seat, msg: { v: 1, ...m } }); if (o.reject) mem.acted = -1; }
      if (this.ctx.getWebSockets().length && Math.floor(now / 100) % 4 === seat % 4) this.cursor(seat, wander(mem, now));
    }
  }
}
