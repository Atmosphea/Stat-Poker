// @ts-check
/** Copy this folder to shared/ports/<game-id>/, fill in the contract, add a fixture generator in tests/fixtures/<game-id>/ and tests, then add one line to shared/ports/index.js. */
import { PortError, guard } from '../errors.js';
import { Builder, checkInput } from '../common.js';

const ID = 'template-game';
export default {
  id: ID,
  name: 'Template Game',
  status: /** @type {const} */ ('experimental'),
  accepts: ['.sav'],
  howToFind: { windows: 'Where to find it on Windows.', mac: 'Where to find it on macOS.', linux: 'Where to find it on Linux.' },
  /** @param {Uint8Array} bytes @param {string} fileName */
  sniff(bytes, fileName) { void bytes; void fileName; return 0; },
  /** @param {Uint8Array} bytes @param {string} fileName */
  async parse(bytes, fileName) {
    void fileName;
    checkInput(bytes, ID);
    return guard(ID, async () => {
      const b = new Builder('tg', ID);
      const g = b.group('totals', 'Totals');
      b.add(g, 'example', 'Example', 1);
      if (!b.stats.size) throw new PortError('Nothing to read in this file.', { adapter: ID });
      return b.build();
    });
  },
};
