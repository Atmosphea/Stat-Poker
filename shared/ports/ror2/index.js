// @ts-check
/**
 * Risk of Rain 2 adapter: Steam\userdata\<id>\632360\remote\UserProfiles\*.xml.
 * UNCONFIRMED element names (no real profile was available): the reader accepts every common shape of the
 * stat sheet - <stat name="x">N</stat>, <stat><name>x</name><value>N</value></stat> and <x>N</x> under <stats>.
 * See README.md.
 */
import { PortError, guard } from '../errors.js';
import { Builder, checkInput, labelFromId, slug, head } from '../common.js';
import { parseXml, find, child, text } from '../xml.js';

const ID = 'ror2';
const NUM = /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/;
/** "killsAgainst.BeetleBody" → ['killsAgainst', 'BeetleBody'] @param {string} name */
function split(name) { const i = name.indexOf('.'); return i < 0 ? ['totals', name] : [name.slice(0, i), name.slice(i + 1)]; }
/** @param {string} s */
function pretty(s) { return labelFromId(s.replace(/Body$|Master$/, '').replace(/([a-z])([A-Z])/g, '$1 $2')); }

export default {
  id: ID,
  name: 'Risk of Rain 2',
  status: /** @type {const} */ ('ready'),
  accepts: ['.xml'],
  howToFind: {
    windows: 'Open Steam\\userdata\\<your id>\\632360\\remote\\UserProfiles (usually C:\\Program Files (x86)\\Steam\\userdata) and pick your profile\'s .xml file.',
    mac: 'Open ~/Library/Application Support/Steam/userdata/<your id>/632360/remote/UserProfiles and pick the .xml file.',
    linux: 'Open ~/.local/share/Steam/userdata/<your id>/632360/remote/UserProfiles and pick the .xml file.',
  },
  /** @param {Uint8Array} bytes @param {string} fileName */
  sniff(bytes, fileName) {
    const h = head(bytes, 2048);
    if (/<UserProfile[\s>]/.test(h)) return 0.95;
    void fileName;
    return 0;
  },
  /** @param {Uint8Array} bytes @param {string} fileName */
  async parse(bytes, fileName) {
    void fileName;
    checkInput(bytes, ID);
    return guard(ID, async () => {
      const root = parseXml(new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, ''), ID);
      if (root.name !== 'UserProfile') throw new PortError('This is an XML file, but not a Risk of Rain 2 profile.', { adapter: ID });
      const statsEl = find(root, 'stats');
      if (!statsEl) throw new PortError('This profile has no stats section yet. Finish a run and try again.', { adapter: ID });
      const b = new Builder('ror2', ID);
      /** @param {string} name @param {string} t */
      const put = (name, t) => {
        if (!NUM.test(t)) return;
        const [g, k] = split(name);
        b.group(slug(g), pretty(g));
        let v = Number(t), unit = '';
        if (/^totalTimeAlive|^timeAlive|Time$/i.test(g) || /^totalTimeAlive/.test(name)) { v = v / 3600; unit = 'hours'; }
        b.add(slug(g), slug(k), g === 'totals' ? pretty(k) : `${pretty(g)}: ${pretty(k)}`, v, unit);
      };
      /** @param {import('../xml.js').XmlNode} n */
      const walk = n => {
        for (const c of n.children) {
          const nameAttr = c.attrs.name ?? c.attrs.Name;
          const nameEl = child(c, 'name'), valEl = child(c, 'value');
          if (nameAttr && !c.children.length) put(nameAttr, text(c));
          else if (nameAttr && c.children.length === 1 && !c.children[0].children.length) put(nameAttr, text(c.children[0]));
          else if (nameEl && valEl) put(text(nameEl), text(valEl));
          else if (!c.children.length && c.text.trim() && !nameAttr) put(c.name, text(c));
          else walk(c);
        }
      };
      walk(statsEl);
      const stats = b.build();
      if (!stats.stats.length) throw new PortError('No numeric stats were found in this profile.', { adapter: ID });
      return b.build(text(child(root, 'name')) || undefined);
    });
  },
};
