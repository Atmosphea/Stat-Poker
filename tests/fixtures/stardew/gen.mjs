// Synthetic Stardew Valley save. make(seed, version) version '1.6' (Values dictionary) or '1.5' (direct elements)
import { rng } from '../../../shared/ports/common.js';
const NAMES = ['stepsTaken', 'fishCaught', 'monstersKilled', 'itemsCrafted', 'itemsCooked', 'itemsForaged', 'slimesKilled', 'treesChopped', 'questsCompleted', 'seedsSown', 'stoneGathered', 'daysPlayed', 'timesFished', 'notesFound', 'geodesCracked', 'giftsGiven', 'copperFound', 'ironFound', 'goldFound', 'beveragesMade', 'cheeseMade', 'rabbitWoolProduced'];
export function make(seed = 1, version = '1.6') {
  const r = rng(seed), n = (/** @type {number} */ m) => Math.floor(r() * m) + 1;
  /** @type {Record<string, number>} */ const f = {}; for (const k of NAMES) f[k] = n(20000);
  const stats = version === '1.6'
    ? `<stats><Values>${NAMES.map(k => `<item><key><string>${k}</string></key><value><unsignedInt>${f[k]}</unsignedInt></value></item>`).join('')}</Values><stepsTaken>${f.stepsTaken}</stepsTaken></stats>`
    : `<stats>${NAMES.map(k => `<${k}>${f[k]}</${k}>`).join('')}</stats>`;
  const xml = `<?xml version="1.0" encoding="utf-8"?>\n<SaveGame xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema"><player><name>Tester</name><millisecondsPlayed>${n(9e8)}</millisecondsPlayed><totalMoneyEarned>${n(5e6)}</totalMoneyEarned><farmingLevel>7</farmingLevel><miningLevel>5</miningLevel><foragingLevel>6</foragingLevel><fishingLevel>8</fishingLevel><combatLevel>4</combatLevel>${stats}<fishCaught><item><key><string>(O)128</string></key><value><ArrayOfInt><int>3</int></ArrayOfInt></value></item></fishCaught></player></SaveGame>`;
  return { bytes: new TextEncoder().encode(xml), fileName: 'Farm_123', fields: f };
}
