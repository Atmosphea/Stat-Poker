// Synthetic Terraria 1.4 player file (layout as read by the adapter; see its README). make(seed, release)
import { rng } from '../../../shared/ports/common.js';
import { cbcEncrypt } from '../../../shared/ports/aes.js';
import { KEY } from '../../../shared/ports/terraria/index.js';
export function make(seed = 1, release = 279) {
  const r = rng(seed), n = (/** @type {number} */ m) => Math.floor(r() * m) + 1;
  const parts = [];
  const i32 = (/** @type {number} */ v) => { const b = new Uint8Array(4); new DataView(b.buffer).setInt32(0, v, true); parts.push(b); };
  const i64 = (/** @type {bigint} */ v) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigInt64(0, v, true); parts.push(b); };
  const u8 = (/** @type {number} */ v) => parts.push(Uint8Array.of(v));
  i32(release);
  parts.push(new TextEncoder().encode('relogic'), Uint8Array.of(3), new Uint8Array(4), new Uint8Array(8));
  const name = new TextEncoder().encode('Tester'); u8(name.length); parts.push(name);
  u8(0); const ticks = BigInt(n(3e5)) * 10000000n; i64(ticks);
  parts.push(new Uint8Array(6));
  const life = 100 + 20 * n(20), mana = 20 + 20 * n(9);
  i32(life); i32(life); i32(mana); i32(mana); u8(1);
  for (let i = 0; i < 11; i++) u8(i % 2);
  for (let i = 0; i < 64; i++) u8(n(255)); // the rest of the character (inventory etc.), not read
  const plain = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { plain.set(p, o); o += p.length; }
  return { bytes: cbcEncrypt(plain, KEY, KEY), fileName: 'Tester.plr', expect: { life, mana, hours: Number(ticks) / 1e7 / 3600 } };
}
