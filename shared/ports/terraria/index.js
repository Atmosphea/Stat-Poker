// @ts-check
/**
 * Terraria adapter: Players\*.plr. AES-128-CBC (Rijndael), key and IV both the UTF-16LE bytes of "h3y_gUyZ",
 * PKCS7. Then the player binary as far as the confirmed leading fields (see README.md for what is not read).
 * Only 1.4 saves (release 230 or later).
 */
import { PortError, guard } from '../errors.js';
import { Builder, checkInput, extIs } from '../common.js';
import { ByteReader } from '../bytes.js';
import { cbcDecrypt } from '../aes.js';
import aesjs from 'aes-js';

const ID = 'terraria';
export const KEY = Uint8Array.from([...'h3y_gUyZ'].flatMap(c => [c.charCodeAt(0), 0]));
export const MIN_RELEASE = 230;
const FLAGS = ['unlockedBiomeTorches', 'usingBiomeTorches', 'ateArtisanBread', 'usedAegisCrystal', 'usedAegisFruit', 'usedArcaneCrystal', 'usedGalaxyPearl', 'usedGummyWorm', 'usedAmbrosia', 'unlockedSuperCart', 'enabledSuperCart'];

/** @param {Uint8Array} bytes */
function release(bytes) {
  if (bytes.length < 16) return -1;
  const first = Uint8Array.from(new aesjs.ModeOfOperation.cbc(KEY, KEY).decrypt(bytes.subarray(0, 16)));
  return new DataView(first.buffer).getInt32(0, true);
}

export default {
  id: ID,
  name: 'Terraria',
  status: /** @type {const} */ ('ready'),
  accepts: ['.plr'],
  howToFind: {
    windows: 'Open Documents\\My Games\\Terraria\\Players and pick your character\'s .plr file (not .plr.bak).',
    mac: 'Open ~/Library/Application Support/Terraria/Players and pick the .plr file.',
    linux: 'Open ~/.local/share/Terraria/Players and pick the .plr file.',
  },
  /** @param {Uint8Array} bytes @param {string} fileName */
  sniff(bytes, fileName) {
    if (bytes.length < 32 || bytes.length % 16) return 0;
    const r = release(bytes);
    if (r >= 1 && r < 5000) return extIs(fileName, ['.plr']) ? 0.95 : 0.6;
    return extIs(fileName, ['.plr']) ? 0.2 : 0;
  },
  /** @param {Uint8Array} bytes @param {string} fileName */
  async parse(bytes, fileName) {
    void fileName;
    checkInput(bytes, ID);
    return guard(ID, async () => {
      if (bytes.length % 16) throw new PortError('This file is not an encrypted Terraria character (its size is wrong).', { adapter: ID });
      const rel = release(bytes);
      if (rel < 1 || rel > 5000) throw new PortError('This file did not decrypt as a Terraria character.', { adapter: ID });
      if (rel < MIN_RELEASE) throw new PortError(`This is a save from an older Terraria (release ${rel}). Only 1.4 characters (release ${MIN_RELEASE} or later) can be read; load it once in a current Terraria to upgrade it.`, { adapter: ID });
      const data = cbcDecrypt(bytes, KEY, KEY, ID);
      const r = new ByteReader(data, ID);
      r.i32(); // release
      r.skip(20); // "relogic" + file type, revision, flags
      const name = r.str();
      r.u8(); // difficulty
      const ticks = r.i64(); // play time, 100 ns ticks
      r.skip(6); // hair, hair dye, hide-visual (2 bytes), hide-misc, skin variant
      r.i32(); // current life
      const lifeMax = r.i32();
      r.i32(); // current mana
      const manaMax = r.i32();
      const extraAccessory = r.u8() ? 1 : 0;
      if (lifeMax < 20 || lifeMax > 2000 || manaMax < 0 || manaMax > 2000) throw new PortError('The character data does not have the layout this reader expects.', { adapter: ID });
      const b = new Builder('terraria', ID);
      const g = b.group('player', 'Character');
      b.add(g, 'play-time', 'Play time', ticks / 1e7 / 3600, 'hours');
      b.add(g, 'max-life', 'Maximum life', lifeMax);
      b.add(g, 'max-mana', 'Maximum mana', manaMax);
      b.add(g, 'extra-accessory', 'Extra accessory slot unlocked', extraAccessory);
      let upgrades = extraAccessory;
      const ug = b.group('upgrades', 'Permanent upgrades');
      const bools = [];
      for (let i = 0; i < FLAGS.length; i++) { const v = r.u8(); bools.push(v ? 1 : 0); }
      FLAGS.forEach((f, i) => { upgrades += bools[i]; b.add(ug, f.toLowerCase(), f.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase()), bools[i]); });
      b.add(g, 'upgrades-used', 'Permanent upgrades used', upgrades);
      return b.build(name);
    });
  },
};
