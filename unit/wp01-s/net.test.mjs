// WP-01 item 1 (lane R1-S): the client net layer surfaces a failed join as `net:error` and stops retrying.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect, JOIN_CLOSE } from '../../client/net/socket.js';
import { store } from '../../client/net/store.js';
import { on } from '../../client/kit/bus.js';

class FakeWS {
  static made = [];
  constructor(url) { this.url = url; this.readyState = 0; FakeWS.made.push(this); setTimeout(() => { this.readyState = 1; this.onopen?.(); }, 1); }
  send(t) { const m = JSON.parse(t); if (m.t === 'hello') setTimeout(() => this.refuse(), 1); }
  refuse() {
    this.onmessage?.({ data: JSON.stringify({ v: 1, t: 'error', code: 'no-table', msg: "That table doesn't exist." }) });
    this.readyState = 3; this.onclose?.({ code: JOIN_CLOSE, reason: 'no-table' });
  }
  close() { this.readyState = 3; }
}

test('a no-table join emits net:error once and never reconnects', async () => {
  store.reset();
  const seen = [];
  const off = on('net:error', d => seen.push(d));
  const c = connect({ code: 'ZZZZZZ', name: 'Ana', server: 'localhost:1', WebSocketImpl: FakeWS });
  await new Promise(r => setTimeout(r, 1500));
  off?.();
  assert.equal(seen.length, 1);
  assert.equal(seen[0].code, 'no-table');
  assert.equal(store.joinError.code, 'no-table');
  assert.equal(FakeWS.made.length, 1, 'no retry');
  assert.equal(c.status(), 'refused');
  c.close();
});
