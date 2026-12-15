// @ts-check
/** Balatro adapter (experimental): profile.jkr = raw-deflated Lua table text ("return {…}"). */
import { PortError, guard } from '../errors.js';
import { Builder, checkInput, labelFromId, slug, extIs, head } from '../common.js';
import { parseLua } from './lua.js';

const ID = 'balatro';
const MAX_OUT = 64 * 1024 * 1024;
/** @param {Uint8Array} bytes @param {'deflate-raw'|'deflate'} format */
async function inflate(bytes, format) {
  const ds = new DecompressionStream(format);
  const w = ds.writable.getWriter();
  w.write(/** @type {any} */ (bytes)).catch(() => {}); w.close().catch(() => {});
  const reader = ds.readable.getReader();
  const parts = []; let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length; if (total > MAX_OUT) { reader.cancel().catch(() => {}); throw new PortError('The profile is far too big.', { adapter: ID }); }
    parts.push(value);
  }
  const out = new Uint8Array(total); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
/** @param {string} k */
const pretty = k => labelFromId(k.replace(/^(c|j|v|b|p|e)_/, '').replace(/^(Joker|Voucher)$/, '$1'));

export default {
  id: ID,
  name: 'Balatro',
  status: /** @type {const} */ ('experimental'),
  accepts: ['.jkr'],
  howToFind: {
    windows: 'Press Win+R, paste %APPDATA%\\Balatro, open the numbered folder for your save slot (1, 2 or 3) and pick profile.jkr.',
    mac: 'In Finder choose Go > Go to Folder, paste ~/Library/Application Support/Balatro and pick profile.jkr from your slot\'s folder.',
    linux: 'Steam on Linux runs Balatro through Proton: open ~/.local/share/Steam/steamapps/compatdata/2379780/pfx/drive_c/users/steamuser/AppData/Roaming/Balatro and pick profile.jkr.',
  },
  /** @param {Uint8Array} bytes @param {string} fileName */
  sniff(bytes, fileName) {
    if (/^\s*return\s*\{/.test(head(bytes, 64))) return 0.9;
    return extIs(fileName, ['.jkr']) ? 0.7 : 0;
  },
  /** @param {Uint8Array} bytes @param {string} fileName */
  async parse(bytes, fileName) {
    void fileName;
    checkInput(bytes, ID);
    return guard(ID, async () => {
      let text;
      if (/^\s*return\s*\{/.test(head(bytes, 64))) text = new TextDecoder().decode(bytes);
      else {
        let raw;
        try { raw = await inflate(bytes, 'deflate-raw'); } catch (e) { if (e instanceof PortError) throw e; raw = null; }
        if (!raw) { try { raw = await inflate(bytes, 'deflate'); } catch { throw new PortError('This file could not be decompressed, so it is not a Balatro profile.', { adapter: ID }); } }
        text = new TextDecoder().decode(raw);
      }
      const lua = parseLua(text, ID);
      if (!lua || typeof lua !== 'object') throw new PortError('The profile does not hold a table of data.', { adapter: ID });
      const b = new Builder('balatro', ID);
      const career = lua.career_stats;
      if (career && typeof career === 'object') {
        const g = b.group('career', 'Career');
        for (const [k, v] of Object.entries(career)) if (typeof v === 'number') b.add(g, slug(k.replace(/^c_/, '')), labelFromId(k.replace(/^c_/, '')), v);
      }
      /** @type {[string, string, string][]} */
      const usage = [['joker_usage', 'jokers', 'Jokers used'], ['consumeable_usage', 'consumables', 'Consumables used'], ['hand_usage', 'hands', 'Hands played'], ['voucher_usage', 'vouchers', 'Vouchers used'], ['deck_usage', 'decks', 'Decks played']];
      for (const [field, gid, glabel] of usage) {
        const t = lua[field];
        if (!t || typeof t !== 'object') continue;
        const g = b.group(gid, glabel);
        for (const [k, v] of Object.entries(t)) {
          const n = typeof v === 'number' ? v : v && typeof v === 'object' && typeof /** @type {any} */ (v).count === 'number' ? /** @type {any} */ (v).count : null;
          if (n !== null) b.add(g, slug(k), pretty(k), n);
        }
      }
      const out = b.build();
      if (!out.stats.length) throw new PortError('No career stats or usage counts were found in this profile.', { adapter: ID });
      return out;
    });
  },
};
