// Synthetic Risk of Rain 2 profile (element names unconfirmed: see the adapter README). make(seed, shape)
import { rng } from '../../../shared/ports/common.js';
const BODIES = ['BeetleBody', 'LemurianBody', 'WispBody', 'ImpBody', 'GolemBody'];
const SURVIVORS = ['CommandoBody', 'HuntressBody', 'ToolbotBody'];
/** @param {number} seed @param {'attr'|'pair'|'element'} shape */
export function make(seed = 1, shape = 'attr') {
  const r = rng(seed), n = (/** @type {number} */ m) => Math.floor(r() * m) + 1;
  /** @type {Record<string, number>} */ const f = { totalGamesPlayed: n(80), totalKills: n(5e4), totalDamageDealt: n(1e7), totalDamageTaken: n(1e6), totalDeaths: n(60), totalItemsCollected: n(900), totalStagesCompleted: n(400), totalGoldCollected: n(1e6), highestDamageDealt: n(9e5), totalDistanceTraveled: n(1e6), totalTimeAlive: n(2e5), highestLevel: n(60) };
  for (const b of BODIES) { f['killsAgainst.' + b] = n(900); f['damageDealtTo.' + b] = n(1e5); }
  for (const s of SURVIVORS) { f['totalTimeAlive.' + s] = n(1e5); f['timesPicked.' + s] = n(40); }
  const rows = Object.entries(f);
  const body = rows.map(([k, v]) => shape === 'attr' ? `<stat name="${k}">${v}</stat>` : shape === 'pair' ? `<stat><name>${k}</name><value>${v}</value></stat>` : `<${k.replace(/\./g, '_')}>${v}</${k.replace(/\./g, '_')}>`).join('');
  const xml = `<?xml version="1.0" encoding="utf-8"?><UserProfile xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><name>Tester</name><coins>5</coins><stats><fields>${body}</fields></stats></UserProfile>`;
  return { bytes: new TextEncoder().encode(xml), fileName: 'profile.xml', fields: f };
}
