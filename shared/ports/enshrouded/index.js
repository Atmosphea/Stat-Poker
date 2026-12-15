// @ts-check
/**
 * Enshrouded adapter (experimental): characterN.ksd, a container of zstd blocks. The container is read
 * (zstd frames located by their magic, inflated with fzstd, sizes checked). No stat layout inside the
 * inflated blocks is confirmed from public notes or a real file, so no stats are claimed: see README.md.
 */
import { decompress } from 'fzstd';
import { PortError, guard } from '../errors.js';
import { checkInput, extIs } from '../common.js';

const ID = 'enshrouded';
const MAGIC = [0x28, 0xb5, 0x2f, 0xfd];
const MAX_OUT = 128 * 1024 * 1024;

/** Offsets of every zstd frame magic. @param {Uint8Array} b */
export function frameOffsets(b) {
  const out = [];
  for (let i = 0; i + 4 <= b.length; i++) if (b[i] === MAGIC[0] && b[i + 1] === MAGIC[1] && b[i + 2] === MAGIC[2] && b[i + 3] === MAGIC[3]) out.push(i);
  return out;
}
/** Inflate each located frame. @param {Uint8Array} b @returns {Uint8Array[]} */
export function readBlocks(b) {
  const offs = frameOffsets(b);
  if (!offs.length) throw new PortError('This file has no compressed blocks, so it is not an Enshrouded character.', { adapter: ID });
  const blocks = []; let total = 0;
  for (let k = 0; k < offs.length; k++) {
    const end = k + 1 < offs.length ? offs[k + 1] : b.length;
    let out;
    try { out = decompress(b.subarray(offs[k], end)); } catch { continue; } // a magic that only looks like one
    total += out.length; if (total > MAX_OUT) throw new PortError('The save inflates to far too much data.', { adapter: ID });
    blocks.push(out);
  }
  if (!blocks.length) throw new PortError('The compressed blocks in this file are damaged.', { adapter: ID });
  return blocks;
}

export default {
  id: ID,
  name: 'Enshrouded',
  status: /** @type {const} */ ('experimental'),
  accepts: ['.ksd'],
  howToFind: {
    windows: 'Open Documents\\Enshrouded (or %USERPROFILE%\\Saved Games\\Enshrouded) and pick characterN.ksd (not the .ksd.sav backups).',
    mac: 'Enshrouded has no native Mac version; with a Windows layer, look in the Documents\\Enshrouded folder of its drive.',
    linux: 'Under Proton: ~/.local/share/Steam/steamapps/compatdata/1203620/pfx/drive_c/users/steamuser/Saved Games/Enshrouded; pick characterN.ksd.',
  },
  /** @param {Uint8Array} bytes @param {string} fileName */
  sniff(bytes, fileName) {
    if (!extIs(fileName, ['.ksd'])) return 0;
    return bytes.length > 16 && frameOffsets(bytes.subarray(0, Math.min(bytes.length, 4096))).length ? 0.8 : 0.1;
  },
  /** @param {Uint8Array} bytes @param {string} fileName */
  async parse(bytes, fileName) {
    void fileName;
    checkInput(bytes, ID);
    return guard(ID, async () => {
      const blocks = readBlocks(bytes);
      void blocks;
      throw new PortError('This Enshrouded character file opens, but this version of the reader cannot yet find your level, XP or items in it. Pick another game for this table.', { adapter: ID });
    });
  },
};
