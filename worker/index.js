// @ts-check
/**
 * The Worker (lane A2; backend.md). Routes:
 *   GET  /api/health            → {ok, version}
 *   POST /api/lobby             → {code, hostToken}   (through the Gate: 10 a hour per visitor)
 *   GET  /ws/<CODE>             → WebSocket upgrade, handed to that table's Lobby (the Gate: 30 joins an hour)
 *   POST /api/dev/bots          → DEV=1 only: seat bots in a table {code, n}
 *   GET  /privacy, /about       → plain pages
 *   /t/<CODE> and the site      → the built site (wrangler.toml [assets])
 *   anything else under /api    → 404
 */
import { VERSION } from '../shared/protocol.js';
import { makeCode, randomToken, sha256hex } from './util.js';
export { Lobby } from './lobby.js';
import { refuseSocket } from './lobby.js';
export { Gate } from './gate.js';

const CODE_RE = /^\/ws\/([ABCDEFGHJKMNPQRSTUVWXYZ2-9]{6})$/;

/** @param {any} env */ const isDev = env => env.DEV === '1' || env.DEV === 1 || env.DEV === true;

/** @param {Request} req @param {any} env */
async function visitorKey(req, env) {
  const ip = req.headers.get('CF-Connecting-IP') ?? req.headers.get('X-Forwarded-For') ?? 'local';
  return sha256hex(ip + '|' + (env.GATE_SALT ?? 'dev-salt-change-me'));
}
/** @param {any} env @param {string} key @param {'create'|'join'} kind @returns {Promise<Response|null>} a 429 to return, or null */
async function gate(env, key, kind) {
  if (isDev(env)) return null; // local bots and tests share one address
  const r = await env.GATE.get(env.GATE.idFromName('site')).fetch('https://gate/check', { method: 'POST', body: JSON.stringify({ key, kind }) });
  if (r.status === 429) { const j = /** @type {any} */ (await r.json()); return new Response(j.message, { status: 429, headers: { 'Retry-After': String(j.retryAfter), 'content-type': 'text/plain; charset=utf-8' } }); }
  return null;
}

const PAGE = (/** @type {string} */ title, /** @type {string} */ body) => new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Stat Poker</title><style>body{font:18px/1.55 Georgia,serif;max-width:40em;margin:3em auto;padding:0 1em;background:#1b1210;color:#eadfc8}h1{font-weight:normal;color:#e6c068}a{color:#e6c068}</style><h1>${title}</h1>${body}<p><a href="/">Back to the table</a></p></html>`, { headers: { 'content-type': 'text/html; charset=utf-8' } });

// /about (z-ship.md item 2): unofficial; every game belongs to its owner; the currency-names note
const ABOUT = `<p>Stat Poker: bet on your own game stats around a star-shaped table. Every table is one room on a server that holds the rules, the money and everyone's hidden numbers.</p>
<p><strong>Unofficial.</strong> Stat Poker is a fan-made game. It is not made, endorsed or supported by the makers of any game whose saves it reads.</p>
<p>Every game belongs to its owner: Valheim (Iron Gate), Terraria (Re-Logic), Stardew Valley (ConcernedApe), Enshrouded (Keen Games), Minecraft (Mojang), Risk of Rain 2 (Hopoo Games / Gearbox), Hollow Knight (Team Cherry), Celeste (Maddy Makes Games / Extremely OK Games) and Balatro (LocalThunk / Playstack). Their names are used only to say which save files Stat Poker can read.</p>
<p>The coin names Galleon, Sickle and Knut come from the Harry Potter books by J.K. Rowling and belong to their owners. The coins here are play money: the app never moves real money, and the settle-up only suggests who might pay whom.</p>`;

export default {
  /** @param {Request} req @param {any} env */
  async fetch(req, env) {
    const url = new URL(req.url), path = url.pathname;
    // one secure address for everyone, so invite links and saved seats always match
    if (url.hostname === 'www.statpoker.com' || (url.hostname === 'statpoker.com' && url.protocol === 'http:')) {
      url.hostname = 'statpoker.com'; url.protocol = 'https:';
      return Response.redirect(url.toString(), 301);
    }
    if (path === '/api/health') return Response.json({ ok: true, version: VERSION });
    if (path === '/privacy') return PAGE('Privacy', `<p>What is sent while you play: your table name, the numbers from your save for the stats you load, your gauntlet colours, and where your pointer is. Nothing else.</p><p>What is never sent: your save file. It is read in your browser and stays there.</p><p>How long it is kept: a table's data is deleted 7 days after the game ends, or 7 days after it was last used. There is no chat and no account.</p>`);
    if (path === '/about') return PAGE('About', ABOUT);
    if (path === '/api/lobby') {
      if (req.method !== 'POST') return new Response('POST only', { status: 405, headers: { Allow: 'POST' } });
      const limited = await gate(env, await visitorKey(req, env), 'create');
      if (limited) return limited;
      const hostToken = randomToken(16), hostTokenHash = await sha256hex(hostToken);
      for (let tries = 0; tries < 8; tries++) {
        const code = makeCode();
        const r = await env.LOBBY.get(env.LOBBY.idFromName(code)).fetch('https://lobby/init', { method: 'POST', body: JSON.stringify({ code, hostTokenHash }) });
        if (r.status === 200) return Response.json({ code, hostToken });
        if (r.status !== 409) return new Response('could not make a table', { status: 500 });
      }
      return new Response('could not make a table', { status: 500 });
    }
    const ws = path.match(CODE_RE);
    if (ws) {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected a WebSocket', { status: 426 });
      const limited = await gate(env, await visitorKey(req, env), 'join');
      if (limited) return limited;
      return env.LOBBY.get(env.LOBBY.idFromName(ws[1])).fetch(req);
    }
    if (path === '/api/dev/bots') {
      if (!isDev(env)) return new Response('not found', { status: 404 });
      if (req.method !== 'POST') return new Response('POST only', { status: 405 });
      const body = /** @type {any} */ (await req.json().catch(() => null));
      const code = String(body?.code ?? '');
      if (!/^[A-Z0-9]{6}$/.test(code)) return Response.json({ error: 'code?' }, { status: 400 });
      return env.LOBBY.get(env.LOBBY.idFromName(code)).fetch('https://lobby/dev/bots', { method: 'POST', body: JSON.stringify(body) });
    }
    // WP-01 item 1: a malformed code is a table that doesn't exist; say so over the socket
    if (path.startsWith('/ws/') && req.headers.get('Upgrade') === 'websocket') return refuseSocket('no-table');
    if (path.startsWith('/api/') || path.startsWith('/ws/')) return new Response('not found', { status: 404 });
    if (env.ASSETS) return env.ASSETS.fetch(req);
    return new Response('not found', { status: 404 });
  },
};
