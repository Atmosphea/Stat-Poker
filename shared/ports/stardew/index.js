// @ts-check
/** Stardew Valley adapter: Saves\<Farm_id>\<Farm_id> (XML). Reads the 1.6 key-value stats dictionary and the older direct elements. */
import { PortError, guard } from '../errors.js';
import { Builder, checkInput, labelFromId, slug, head } from '../common.js';
import { parseXml, child, kids, text } from '../xml.js';

const ID = 'stardew';
const NUM = /^\d+(\.\d+)?$/;
const SKILLS = [['farmingLevel', 'Farming'], ['miningLevel', 'Mining'], ['foragingLevel', 'Foraging'], ['fishingLevel', 'Fishing'], ['combatLevel', 'Combat'], ['luckLevel', 'Luck']];
/** @param {string} k */
const pretty = k => labelFromId(k.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase());

export default {
  id: ID,
  name: 'Stardew Valley',
  status: /** @type {const} */ ('ready'),
  accepts: ['.xml'], // the real file has no extension: the picker must also allow any file (requests/a3.md)
  howToFind: {
    windows: 'Press Win+R, paste %APPDATA%\\StardewValley\\Saves, open your farm\'s folder and pick the file named exactly like the folder (no extension, not SaveGameInfo).',
    mac: 'In Finder choose Go > Go to Folder, paste ~/.config/StardewValley/Saves, open your farm\'s folder and pick the file named like the folder.',
    linux: 'Open ~/.config/StardewValley/Saves/<Farm_id> and pick the file named like the folder (not SaveGameInfo).',
  },
  /** @param {Uint8Array} bytes @param {string} fileName */
  sniff(bytes, fileName) {
    const h = head(bytes, 4096);
    if (!/<SaveGame[\s>]/.test(h)) return 0;
    return /SaveGameInfo$/.test(fileName) ? 0.2 : 0.95;
  },
  /** @param {Uint8Array} bytes @param {string} fileName */
  async parse(bytes, fileName) {
    void fileName;
    checkInput(bytes, ID);
    return guard(ID, async () => {
      const root = parseXml(new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, ''), ID);
      if (root.name !== 'SaveGame') throw new PortError('This is an XML file, but not a Stardew Valley save. Pick the file named like your farm folder.', { adapter: ID });
      const player = child(root, 'player');
      if (!player) throw new PortError('This save has no player section.', { adapter: ID });
      const b = new Builder('sdv', ID);
      const sg = b.group('stats', 'Stats');
      const stats = child(player, 'stats');
      // 1.6: <stats><Values><item><key><string>k</string></key><value><unsignedInt>n</unsignedInt></value></item>…
      const values = child(stats, 'Values');
      for (const it of kids(values, 'item')) {
        const k = text(child(child(it, 'key'), 'string')) || text(child(it, 'key'));
        const vEl = child(it, 'value'); const v = vEl && vEl.children.length ? text(vEl.children[0]) : text(vEl);
        if (k && NUM.test(v)) b.add(sg, slug(k), pretty(k), Number(v));
      }
      // older saves (and 1.6's own legacy mirrors): direct numeric elements
      for (const c of stats?.children ?? []) if (!c.children.length && NUM.test(text(c))) b.add(sg, slug(c.name), pretty(c.name), Number(text(c)));
      // player totals
      const pg = b.group('player', 'Farmer');
      const ms = text(child(player, 'millisecondsPlayed'));
      if (NUM.test(ms)) b.add(pg, 'hours-played', 'Hours played', Number(ms) / 3600000, 'hours');
      for (const k of ['totalMoneyEarned', 'money', 'maxHealth', 'maxStamina', 'houseUpgradeLevel', 'deepestMineLevel']) { const t = text(child(player, k)); if (NUM.test(t)) b.add(pg, slug(k), pretty(k), Number(t)); }
      const sk = b.group('skills', 'Skills');
      for (const [k, label] of SKILLS) { const t = text(child(player, k)); if (NUM.test(t)) b.add(sk, slug(k), label + ' level', Number(t), 'level'); }
      // collections (counts of distinct entries)
      const cg = b.group('collections', 'Collections');
      for (const [k, label] of [['fishCaught', 'Fish species caught'], ['recipesCooked', 'Recipes cooked'], ['craftingRecipes', 'Crafting recipes known'], ['cookingRecipes', 'Cooking recipes known'], ['achievements', 'Achievements earned'], ['mineralsFound', 'Minerals found'], ['archaeologyFound', 'Artifacts found']]) {
        const el = child(player, k); if (!el) continue;
        const n = kids(el, 'item').length; if (n || el.children.length === 0) b.add(cg, slug(k), label, n);
      }
      const out = b.build(text(child(player, 'name')) || undefined);
      if (!out.stats.length) throw new PortError('No stats were found in this save.', { adapter: ID });
      return out;
    });
  },
};
