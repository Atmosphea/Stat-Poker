// Synthetic Valheim .fch (profile 46, player data 33) in the layout core.js reads, with a real SHA-512.
// Counts come from the build's own catalog tokens so every collection item can be done or missing. make(seed)
import { createHash } from 'node:crypto';
import catalog from '../../../shared/ports/valheim/vendor/catalog.json' with { type: 'json' };
import { rng } from '../../../shared/ports/common.js';

class W {
  constructor() { /** @type {Uint8Array[]} */ this.p = []; }
  i(/** @type {number} */ v) { const b = new Uint8Array(4); new DataView(b.buffer).setInt32(0, v, true); this.p.push(b); return this; }
  f(/** @type {number} */ v) { const b = new Uint8Array(4); new DataView(b.buffer).setFloat32(0, v, true); this.p.push(b); return this; }
  u16(/** @type {number} */ v) { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, v, true); this.p.push(b); return this; }
  byte(/** @type {number} */ v) { this.p.push(Uint8Array.of(v)); return this; }
  zero(/** @type {number} */ n) { this.p.push(new Uint8Array(n)); return this; }
  str(/** @type {string} */ s) { const e = new TextEncoder().encode(s); const l = []; let n = e.length; do { let b = n & 127; n >>>= 7; if (n) b |= 128; l.push(b); } while (n); this.p.push(Uint8Array.from(l), e); return this; }
  dict(/** @type {Record<string, number>} */ d) { const k = Object.keys(d).sort(); this.i(k.length); for (const x of k) this.str(x).f(d[x]); return this; }
  list(/** @type {string[]} */ l) { this.i(l.length); for (const s of l) this.str(s); return this; }
  raw(/** @type {Uint8Array} */ b) { this.p.push(b); return this; }
  done() { const out = new Uint8Array(this.p.reduce((a, x) => a + x.length, 0)); let o = 0; for (const x of this.p) { out.set(x, o); o += x.length; } return out; }
}

export function make(seed = 1) {
  const r = rng(seed), n = (/** @type {number} */ m) => Math.floor(r() * m) + 1;
  const names = /** @type {string[]} */ (/** @type {any} */ (catalog).statNames);
  const bucket = (/** @type {number} */ b) => {
    const w = new W();
    for (let s = 0; s < 205; s++) w.f(r() < 0.8 ? Math.floor(r() * 3000 / (b + 1)) : 0);
    w.dict({}).dict({}).dict({});
    const rec = { enemy: /** @type {Record<string, number>} */ ({}), pickup: /** @type {Record<string, number>} */ ({}), craft: /** @type {Record<string, number>} */ ({}), fish: /** @type {Record<string, number>} */ ({}), eat: /** @type {Record<string, number>} */ ({}), build: /** @type {Record<string, number>} */ ({}) };
    for (const c of /** @type {any[]} */ (/** @type {any} */ (catalog).catalog)) for (const it of c.items) {
      if (r() < 0.4) continue;
      const t = it.tokens[0]; if (!t) continue;
      const key = c.type === 'killHard' ? 'enemy' : c.type;
      if (key in rec) /** @type {any} */ (rec)[key][t] = n(30);
    }
    w.i(5); w.dict(rec.enemy); for (let k = 0; k < 4; k++) w.dict({});
    w.dict(rec.pickup).dict(rec.craft).dict(rec.fish).dict(rec.eat).dict(rec.build);
    return w.done();
  };
  const pd = new W();
  pd.i(33); for (let k = 0; k < 4; k++) pd.f(0); pd.str('Tester'); pd.f(0); pd.i(109).u16(0);
  pd.list(['Hammer', 'Club']); pd.i(0); pd.list(['Wood', 'Stone']); pd.list([]); pd.list([]); pd.list(['TrophyEikthyr']); pd.list(['Meadows', 'BlackForest']);
  pd.i(0); pd.str('a').str('b'); pd.zero(24); pd.i(0); pd.i(0);
  pd.i(2); const sk = [1, 2, 3, 5, 6, 7, 8, 102, 104, 105]; pd.i(sk.length); for (const id of sk) pd.i(id).f(n(90)).f(r() * 50); pd.i(0);
  pd.f(0).f(0).f(0); pd.i(0);
  const pdb = pd.done();
  const body = new W();
  body.i(46).i(205).i(10);
  for (let b = 0; b < 10; b++) body.raw(bucket(b));
  body.byte(0).i(0);
  body.str('Tester').raw(new Uint8Array(8)).str('x').byte(0).zero(8).byte(1).i(pdb.length).raw(pdb);
  const bb = body.done();
  const w = new W();
  w.i(bb.length).raw(bb).i(64).raw(new Uint8Array(createHash('sha512').update(bb).digest()));
  void names;
  return { bytes: w.done(), fileName: 'characters_tester.fch' };
}
