// @ts-check
/** Hollow Knight adapter (experimental): userN.dat = .NET BinaryFormatter header + base64(AES-256-ECB(JSON)). */
import { PortError, guard } from '../errors.js';
import { Builder, checkInput, labelFromId, slug, startsWith } from '../common.js';
import { ByteReader, utf8 } from '../bytes.js';
import { ecbDecrypt } from '../aes.js';

const ID = 'hollow-knight';
export const HEADER = [0, 1, 0, 0, 0, 255, 255, 255, 255, 1, 0, 0, 0, 0, 0, 0, 0, 6, 1, 0, 0, 0];
export const KEY = new TextEncoder().encode('UKu52ePUBwetZ9wNX88o54dnfKRu0T1l');
/** @param {string} k */
const pretty = k => labelFromId(k.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase());

export default {
  id: ID,
  name: 'Hollow Knight',
  status: /** @type {const} */ ('experimental'),
  accepts: ['.dat'],
  howToFind: {
    windows: 'Press Win+R, paste %USERPROFILE%\\AppData\\LocalLow\\Team Cherry\\Hollow Knight and pick user1.dat (user2.dat, user3.dat and user4.dat are the other slots).',
    mac: 'In Finder choose Go > Go to Folder, paste ~/Library/Application Support/unity.Team Cherry.Hollow Knight and pick user1.dat.',
    linux: 'Open ~/.config/unity3d/Team Cherry/Hollow Knight and pick user1.dat.',
  },
  /** @param {Uint8Array} bytes @param {string} fileName */
  sniff(bytes, fileName) {
    void fileName;
    return startsWith(bytes, HEADER) ? 0.95 : 0;
  },
  /** @param {Uint8Array} bytes @param {string} fileName */
  async parse(bytes, fileName) {
    void fileName;
    checkInput(bytes, ID);
    return guard(ID, async () => {
      if (!startsWith(bytes, HEADER)) throw new PortError('This is not a Hollow Knight save file (userN.dat).', { adapter: ID });
      const r = new ByteReader(bytes.subarray(HEADER.length, bytes.length - 1), ID);
      const n = r.int7();
      const b64 = new TextDecoder('latin1').decode(r.bytes(n)).replace(/\s+/g, '');
      if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4) throw new PortError('The save text is damaged.', { adapter: ID });
      const enc = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      const plain = ecbDecrypt(enc, KEY, ID);
      let json;
      try { json = JSON.parse(utf8(plain)); } catch (e) { throw new PortError('The save decrypted but is not readable JSON.', { cause: e, adapter: ID }); }
      const pd = json && typeof json === 'object' ? json.playerData : null;
      if (!pd || typeof pd !== 'object') throw new PortError('The save has no playerData section.', { adapter: ID });
      const bld = new Builder('hk', ID);
      const g = bld.group('player', 'Player data');
      for (const [k, v] of Object.entries(pd)) {
        if (typeof v !== 'number') continue;
        if (k === 'playTime') bld.add(g, 'playtime', 'Play time', v / 3600, 'hours');
        else bld.add(g, slug(k), pretty(k), v);
      }
      const out = bld.build();
      if (!out.stats.length) throw new PortError('The save has no numeric stats.', { adapter: ID });
      return out;
    });
  },
};
