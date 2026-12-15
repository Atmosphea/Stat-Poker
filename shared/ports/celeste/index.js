// @ts-check
/** Celeste adapter: Saves\0.celeste (XML SaveData). Best times are skipped on purpose: lower is better there. */
import { PortError, guard } from '../errors.js';
import { Builder, checkInput, head } from '../common.js';
import { parseXml, child, kids, find, text } from '../xml.js';

const ID = 'celeste';
const TICKS_PER_HOUR = 1e7 * 3600; // 100 ns ticks
const TOTALS = [['TotalDeaths', 'Total deaths', ''], ['TotalStrawberries', 'Strawberries', ''], ['TotalGoldenStrawberries', 'Golden strawberries', ''], ['TotalJumps', 'Jumps', ''], ['TotalWallJumps', 'Wall jumps', ''], ['TotalDashes', 'Dashes', ''], ['TotalHeartGems', 'Crystal hearts', ''], ['TotalCassettes', 'Cassettes', '']];

export default {
  id: ID,
  name: 'Celeste',
  status: /** @type {const} */ ('ready'),
  accepts: ['.celeste'],
  howToFind: {
    windows: 'Open the Celeste install folder (Steam: right-click Celeste > Manage > Browse local files), then the Saves folder, and pick 0.celeste (or 1.celeste, 2.celeste).',
    mac: 'Open ~/Library/Application Support/Celeste/Saves and pick 0.celeste.',
    linux: 'Open ~/.local/share/Celeste/Saves and pick 0.celeste.',
  },
  /** @param {Uint8Array} bytes @param {string} fileName */
  sniff(bytes, fileName) {
    const h = head(bytes, 4096);
    if (/<SaveData[\s>]/.test(h) && /<TotalDeaths>/.test(head(bytes, 65536))) return 0.95;
    void fileName;
    return 0;
  },
  /** @param {Uint8Array} bytes @param {string} fileName */
  async parse(bytes, fileName) {
    void fileName;
    checkInput(bytes, ID);
    return guard(ID, async () => {
      const root = parseXml(new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, ''), ID);
      if (root.name !== 'SaveData') throw new PortError('This is an XML file, but not a Celeste save. Pick 0.celeste.', { adapter: ID });
      const b = new Builder('celeste', ID);
      const tg = b.group('totals', 'Totals');
      for (const [k, label] of TOTALS) { const t = text(child(root, k)); if (/^\d+$/.test(t)) b.add(tg, k.replace(/^Total/, '').toLowerCase(), label, Number(t)); }
      const time = text(child(root, 'Time'));
      if (/^\d+$/.test(time)) b.add(tg, 'time', 'Time played', Number(time) / TICKS_PER_HOUR, 'hours');
      // per-chapter deaths (and strawberries): sum over the A/B/C sides
      const cg = b.group('chapters', 'Chapters');
      for (const area of kids(child(root, 'Areas'), 'AreaStats')) {
        const id = String(area.attrs.ID ?? '');
        if (!/^\d+$/.test(id)) continue;
        let deaths = 0, berries = 0;
        for (const m of kids(child(area, 'Modes'), 'AreaModeStats')) { deaths += Number(m.attrs.Deaths) || 0; berries += Number(m.attrs.TotalStrawberries) || 0; }
        const key = id.padStart(2, '0');
        b.add(cg, 'deaths-' + key, `Chapter ${id} deaths`, deaths);
        b.add(cg, 'berries-' + key, `Chapter ${id} strawberries`, berries);
      }
      const out = b.build(text(child(root, 'Name')) || undefined);
      if (!out.stats.length) throw new PortError('No Celeste totals were found in this save.', { adapter: ID });
      void find;
      return out;
    });
  },
};
