// @ts-check
/**
 * Valheim adapter. Wraps the Valheim build's core.js UNCHANGED (vendor/core.js, byte-identical copy).
 * Stats: the Viking records in 5 groups, skill levels, travel, bosses, trees and a count for every
 * collection item (the build's own "achievement credit" count; the Hunter category included, 1,461 items).
 * The save's name, id and fingerprint are never returned except playerName.
 */
import * as coreNs from './vendor/core.js';
import catalog from './vendor/catalog.json' with { type: 'json' };
import { BOSSES, RECORD_GROUPS } from './records-data.js';
import { PortError, guard } from '../errors.js';
import { Builder, checkInput, slug, extIs } from '../common.js';

const ID = 'valheim';
// Dev / node: core.js sets globalThis.ValheimCore. Built site: the bundler wraps it as CommonJS, so the API arrives as the default export.
/** @type {any} */ const core = /** @type {any} */ (globalThis).ValheimCore || /** @type {any} */ (coreNs).default || coreNs;
const stat = (/** @type {any[]} */ stats, /** @type {string} */ n) => Math.max(0, +stats[/** @type {any} */ (catalog).statNames.indexOf(n)] || 0);
const GROUP_IDS = ['combat', 'travel-world', 'building', 'harvest-crafting', 'deaths-oddities'];
const HUNTER = (() => { const h = structuredClone(/** @type {any} */ (catalog).catalog.find((/** @type {any} */ c) => c.type === 'killHard')); h.title = 'The Hunter'; h.type = 'killAny'; return h; })();
const CATEGORIES = [HUNTER, .../** @type {any} */ (catalog).catalog];

export default {
  id: ID,
  name: 'Valheim',
  status: /** @type {const} */ ('ready'),
  accepts: ['.fch'],
  howToFind: {
    windows: 'Press Win+R, paste %USERPROFILE%\\AppData\\LocalLow\\IronGate\\Valheim\\characters_local and pick your character\'s .fch file (not the .fch.old backup).',
    mac: 'In Finder choose Go > Go to Folder and paste ~/Library/Application Support/unity.IronGate.Valheim/characters_local, then pick the .fch file.',
    linux: 'Open ~/.config/unity3d/IronGate/Valheim/characters_local and pick the .fch file (Steam Proton: inside the compatdata folder for app 892970, under AppData/LocalLow/IronGate/Valheim/characters_local).',
  },
  /** @param {Uint8Array} bytes @param {string} fileName */
  sniff(bytes, fileName) {
    if (!bytes || bytes.length < 80) return 0;
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const size = v.getInt32(0, true);
    if (size < 12 || size + 4 + 4 + 64 !== bytes.length || v.getInt32(4 + size, true) !== 64) return extIs(fileName, ['.fch']) ? 0.1 : 0;
    return extIs(fileName, ['.fch']) ? 0.95 : 0.8;
  },
  /** @param {Uint8Array} bytes @param {string} fileName */
  async parse(bytes, fileName) {
    void fileName;
    checkInput(bytes, ID);
    return guard(ID, async () => {
      let save;
      try { save = await core.parseSave(bytes); } catch (e) { throw new PortError(/** @type {Error} */ (e).message || 'This is not a readable Valheim character file.', { cause: e, adapter: ID }); }
      const b = new Builder('vh', ID);
      const lifetime = save.buckets[0].stats;
      // 5 record groups (labels from the build's Highlights page)
      RECORD_GROUPS.forEach(([label, rows], gi) => {
        const g = b.group(GROUP_IDS[gi], label);
        for (const [key, text, unit] of rows) b.add(g, key.toLowerCase(), text[0].toUpperCase() + text.slice(1), stat(lifetime, key) / (unit === 'h' ? 3600 : 1), unit === 'h' ? 'hours' : '');
      });
      // travel (metres)
      const tg = b.group('travel', 'Travel');
      for (const k of ['DistanceTraveled', 'DistanceWalk', 'DistanceRun', 'DistanceSail', 'DistanceAir', 'DistanceSailHelm']) b.add(tg, k.toLowerCase(), k.replace('Distance', 'Distance ').trim(), stat(lifetime, k), 'm');
      // trees by tier
      const trg = b.group('trees', 'Trees');
      for (let t = 0; t <= 5; t++) b.add(trg, 'tier' + t, `Trees felled, tier ${t}`, stat(lifetime, 'TreeTier' + t));
      // bosses
      const bg = b.group('bosses', 'Bosses');
      for (const k of ['BossKills', 'BossLastHits', 'BossKillSolo', 'BossKillMultiplayer']) b.add(bg, k.toLowerCase(), k.replace(/([a-z])([A-Z])/g, '$1 $2'), stat(lifetime, k));
      const kills = save.buckets[0].enemy[0] || {};
      for (const boss of BOSSES) b.add(bg, 'kills-' + slug(boss.name), boss.name + ' defeated', Math.max(0, kills[boss.token] || 0), 'times');
      // skills
      const sg = b.group('skills', 'Skills');
      const names = /** @type {any} */ (catalog).skillNames;
      for (const s of save.discovered.skills || []) b.add(sg, slug(names[s.id] || 'skill-' + s.id), names[s.id] || 'Skill ' + s.id, Math.round(s.level * 100) / 100, 'level');
      // collection: one count per item
      let done = 0;
      for (const cat of CATEGORIES) {
        const cg = b.group('col-' + slug(cat.title), cat.title);
        const used = new Set();
        for (const item of cat.items) {
          const ev = core.evaluate(cat, item, save, 'achievement');
          if (ev.status === 'done') done++;
          let key = slug(item.name); if (used.has(key)) key += '-' + item.order; used.add(key);
          b.add(cg, key, item.name, ev.count, cat.type === 'build' ? 'built' : cat.type === 'craft' ? 'crafted' : cat.type === 'eat' ? 'eaten' : '');
        }
      }
      const cs = b.group('collection', 'Collection');
      b.add(cs, 'done', 'Collection items completed', done);
      return b.build(save.name);
    });
  },
};
