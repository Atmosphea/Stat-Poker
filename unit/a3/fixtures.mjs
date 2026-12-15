// Every adapter's synthetic fixture, by id. { bytes, fileName } (async-safe).
import { make as mc } from '../../tests/fixtures/minecraft-java/gen.mjs';
import { make as ror2 } from '../../tests/fixtures/ror2/gen.mjs';
import { make as sdv } from '../../tests/fixtures/stardew/gen.mjs';
import { make as celeste } from '../../tests/fixtures/celeste/gen.mjs';
import { make as terraria } from '../../tests/fixtures/terraria/gen.mjs';
import { make as hk } from '../../tests/fixtures/hollow-knight/gen.mjs';
import { make as balatro } from '../../tests/fixtures/balatro/gen.mjs';
import { make as ens } from '../../tests/fixtures/enshrouded/gen.mjs';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

// the private save is found by its extension, so no file here carries the character's name (lane Z)
const PRIVATE_DIR = fileURLToPath(new URL('../../fixtures/private/valheim/', import.meta.url));
const privateFch = (() => { try { return fs.readdirSync(PRIVATE_DIR).find(f => /\.fch$/i.test(f)); } catch { return undefined; } })();
export const PRIVATE_FCH = privateFch ? PRIVATE_DIR + privateFch : PRIVATE_DIR + 'missing.fch';
export const PRIVATE_EXPECTED = fileURLToPath(new URL('../../fixtures/private/valheim/expected.json', import.meta.url));
export const hasPrivateValheim = fs.existsSync(PRIVATE_FCH) && fs.existsSync(PRIVATE_EXPECTED);
/** The synthetic Valheim save is made by tests/fixtures/valheim/gen.mjs. */
import { make as vh } from '../../tests/fixtures/valheim/gen.mjs';
export const FIXTURES = {
  valheim: async () => vh(),
  'minecraft-java': async () => mc(),
  ror2: async () => ror2(),
  stardew: async () => sdv(),
  celeste: async () => celeste(),
  terraria: async () => terraria(),
  'hollow-knight': async () => hk(),
  balatro: async () => balatro(),
  enshrouded: async () => ens(),
};
