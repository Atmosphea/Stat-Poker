// @ts-check
/** Minecraft (Java) adapter: the per-world stats/<uuid>.json file. */
import { PortError, guard } from '../errors.js';
import { Builder, checkInput, labelFromId, slug, head, extIs } from '../common.js';

const ID = 'minecraft-java';
/** category → [group id, group label, label suffix] */
const CATS = {
  'minecraft:custom': ['custom', 'General', ''],
  'minecraft:mined': ['mined', 'Mined', ' mined'],
  'minecraft:crafted': ['crafted', 'Crafted', ' crafted'],
  'minecraft:used': ['used', 'Used', ' used'],
  'minecraft:broken': ['broken', 'Broken', ' broken'],
  'minecraft:picked_up': ['picked_up', 'Picked up', ' picked up'],
  'minecraft:dropped': ['dropped', 'Dropped', ' dropped'],
  'minecraft:killed': ['killed', 'Killed', ' killed'],
  'minecraft:killed_by': ['killed_by', 'Killed by', ''],
};
const TICK_KEYS = new Set(['play_time', 'play_one_minute', 'total_world_time', 'time_since_death', 'time_since_rest', 'sneak_time']);

export default {
  id: ID,
  name: 'Minecraft (Java Edition)',
  status: /** @type {const} */ ('ready'),
  accepts: ['.json'],
  howToFind: {
    windows: 'Press Win+R, paste %APPDATA%\\.minecraft\\saves, open your world\'s folder, then the stats folder, and pick the .json file named with your player id.',
    mac: 'In Finder choose Go > Go to Folder, paste ~/Library/Application Support/minecraft/saves, open your world, then stats, and pick the .json file.',
    linux: 'Open ~/.minecraft/saves/<your world>/stats and pick the .json file.',
  },
  /** @param {Uint8Array} bytes @param {string} fileName */
  sniff(bytes, fileName) {
    const h = head(bytes, 4096).replace(/^\xef\xbb\xbf/, '').trimStart();
    if (!h.startsWith('{')) return 0;
    const hit = /"stats"\s*:\s*\{/.test(h) || /"minecraft:(custom|mined|crafted|used|killed)"/.test(h);
    if (!hit) return 0;
    return /"DataVersion"/.test(h) || /"minecraft:/.test(h) ? (extIs(fileName, ['.json']) ? 0.95 : 0.85) : 0.5;
  },
  /** @param {Uint8Array} bytes @param {string} fileName */
  async parse(bytes, fileName) {
    void fileName;
    checkInput(bytes, ID);
    return guard(ID, async () => {
      let json;
      try { json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '')); } catch (e) { throw new PortError('This file is not valid JSON, so it is not a Minecraft stats file.', { cause: e, adapter: ID }); }
      const stats = json && typeof json === 'object' ? json.stats : null;
      if (!stats || typeof stats !== 'object' || Array.isArray(stats)) throw new PortError('This JSON file has no "stats" section. Pick the file from your world\'s stats folder.', { adapter: ID });
      const b = new Builder('mc', ID);
      let any = false;
      for (const [cat, [gid, glabel, suffix]] of Object.entries(CATS)) {
        const table = stats[cat];
        if (!table || typeof table !== 'object') continue;
        b.group(gid, glabel);
        for (const [key, raw] of Object.entries(table)) {
          const v = Number(raw);
          if (!Number.isFinite(v) || v < 0) continue;
          const short = key.replace(/^minecraft:/, '');
          let value = v, unit = '', label = labelFromId(key) + suffix;
          if (cat === 'minecraft:custom') {
            if (/_one_cm$/.test(short)) { value = v / 100; unit = 'm'; label = labelFromId(short.replace(/_one_cm$/, '')) + ' distance'; }
            else if (TICK_KEYS.has(short)) { value = v / 72000; unit = 'hours'; }
          } else if (cat === 'minecraft:killed_by') label = 'Killed by ' + labelFromId(key);
          b.add(gid, slug(key), label, value, unit);
          any = true;
        }
      }
      if (!any) throw new PortError('This stats file has no counted stats yet. Play a little and try again.', { adapter: ID });
      return b.build();
    });
  },
};
