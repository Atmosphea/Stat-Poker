// @ts-check
/**
 * Gate: sliding-window rate limits for a public site (lane A2; backend.md). One instance for the
 * whole site; every hit is a row (key, kind, time) in its SQLite, pruned after an hour. The key is
 * the SHA-256 of the visitor's IP plus the `GATE_SALT` secret, so the Gate never stores an address.
 *   POST /check {key, kind: 'create'|'join'}  → {ok: true} or 429 {ok: false, retryAfter, message}
 */
import { DurableObject } from 'cloudflare:workers';
import { LIMITS } from '../shared/config.js';
import { randomToken, sha256hex } from './util.js';

const HOUR = 60 * 60_000;
const MAX = /** @type {Record<string, number>} */ ({ create: LIMITS.lobbyCreatesPerHour, join: LIMITS.joinsPerHour });
const PLAIN = /** @type {Record<string, string>} */ ({
  create: 'Too many tables made from this connection this hour. Try again later.',
  join: 'Too many joins from this connection this hour. Try again later.',
});

export class Gate extends DurableObject {
  /** @param {any} ctx @param {any} env */
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS hits (k TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL)');
    this.sql.exec('CREATE INDEX IF NOT EXISTS hits_k ON hits (k, kind, at)');
    // a secret salt made once per site, so no one has to set one by hand
    this.sql.exec('CREATE TABLE IF NOT EXISTS salt (v TEXT NOT NULL)');
    let row = [...this.sql.exec('SELECT v FROM salt')][0];
    if (!row) { row = { v: randomToken(32) }; this.sql.exec('INSERT INTO salt (v) VALUES (?)', row.v); }
    this.salt = /** @type {string} */ (row.v);
  }
  /** @param {Request} req */
  async fetch(req) {
    const body = /** @type {{key: string, kind: string}} */ (await req.json());
    const { kind } = body;
    const limit = MAX[kind];
    if (!body.key || !limit) return Response.json({ ok: false, message: 'bad request' }, { status: 400 });
    const key = await sha256hex(body.key + '|' + this.salt);
    const now = Date.now();
    this.sql.exec('DELETE FROM hits WHERE at < ?', now - HOUR);
    const rows = [...this.sql.exec('SELECT at FROM hits WHERE k = ? AND kind = ? ORDER BY at', key, kind)];
    if (rows.length >= limit) {
      const retryAfter = Math.max(1, Math.ceil((/** @type {number} */ (rows[rows.length - limit].at) + HOUR - now) / 1000));
      return Response.json({ ok: false, retryAfter, message: PLAIN[kind] }, { status: 429, headers: { 'Retry-After': String(retryAfter) } });
    }
    this.sql.exec('INSERT INTO hits (k, kind, at) VALUES (?, ?, ?)', key, kind, now);
    return Response.json({ ok: true });
  }
}
