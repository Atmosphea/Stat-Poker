// Synthetic Hollow Knight user1.dat. make(seed)
import { rng } from '../../../shared/ports/common.js';
import { ecbEncrypt } from '../../../shared/ports/aes.js';
import { HEADER, KEY } from '../../../shared/ports/hollow-knight/index.js';
export function make(seed = 1) {
  const r = rng(seed), n = (/** @type {number} */ m) => Math.floor(r() * m) + 1;
  const pd = { playTime: n(3e5) + 0.5, geo: n(9e4), maxHealth: 9, MPCharge: 99, nailDamage: 21, completionPercentage: n(112), deathCount: n(500), grubsCollected: n(46), charmSlots: 9, nailSmithUpgrades: 4, trinket1: n(20), trinket2: n(20), trinket3: n(9), trinket4: n(3), journalEntriesCompleted: n(150), killedHusk: n(60), killsHusk: n(60), killsCrawler: n(60), killsGnat: n(60), killsAspid: n(60), killsMantis: n(60), killsKnight: n(60), bossDoorStateTier1: false, hasDash: true, version: '1.5.78.11833', scenesVisited: ['a'] };
  const plain = new TextEncoder().encode(JSON.stringify({ playerData: pd, sceneData: {} }));
  const b64 = btoa(String.fromCharCode(...ecbEncrypt(plain, KEY)));
  let len = b64.length; const lenBytes = []; do { let b = len & 127; len >>>= 7; if (len) b |= 128; lenBytes.push(b); } while (len);
  const bytes = Uint8Array.from([...HEADER, ...lenBytes, ...new TextEncoder().encode(b64), 11]);
  return { bytes, fileName: 'user1.dat', pd };
}
