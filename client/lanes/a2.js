// @ts-check
// Lane A2's entry, imported by client/main.js. Connects to a table when the address names one
// (?table=CODE&name=Ana[&server=host:port]), starts presence, and gives __vc.bots for DEV servers
// (?bots=N seats N bots in the table, through POST /api/dev/bots).
import { connectFromQuery, createTable } from '../net/socket.js';
import { presence } from '../net/presence.js';
import { store } from '../net/store.js';
import { emit } from '../kit/bus.js';

/** @param {any} app */
export function start(app) {
  const q = /** @type {URLSearchParams} */ (app.query);
  const V = /** @type {any} */ (app.vc);
  const server = q.get('server') ?? undefined;
  const origin = () => `${location.protocol}//${server ?? location.host}`;
  /** @type {number[]} */ let bots = [];
  V.bots = {
    list: () => bots.slice(),
    /** @param {number} n */
    async add(n = 1) {
      const code = store.snap?.code ?? q.get('table');
      const r = await fetch(`${origin()}/api/dev/bots`, { method: 'POST', body: JSON.stringify({ code, n }) });
      if (!r.ok) throw new Error(`bots: ${r.status}`);
      bots = (await r.json()).bots; emit('bots:changed', { bots }); return bots;
    },
    async stop() {
      const code = store.snap?.code ?? q.get('table');
      await fetch(`${origin()}/api/dev/bots`, { method: 'POST', body: JSON.stringify({ code, stop: true }) });
      bots = []; emit('bots:changed', { bots });
    },
  };
  V.presence = presence;
  V.createTable = createTable;
  if (q.has('fake')) return; // the fake feed plays the table
  const conn = connectFromQuery(q);
  if (!conn) return;
  V.conn = conn;
  const n = parseInt(q.get('bots') ?? '', 10);
  if (n > 0) { const off = store.on('net:welcome', () => { off?.(); V.bots.add(n).catch(() => {}); }); }
}
