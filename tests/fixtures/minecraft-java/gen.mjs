// Synthetic Minecraft (Java) stats file. make(seed) → { bytes, fileName }
import { rng } from '../../../shared/ports/common.js';
const BLOCKS = ['stone', 'dirt', 'oak_log', 'cobblestone', 'iron_ore', 'coal_ore', 'sand', 'gravel', 'diamond_ore', 'grass_block', 'netherrack', 'deepslate'];
const ITEMS = ['iron_pickaxe', 'stick', 'torch', 'oak_planks', 'furnace', 'bread', 'bucket', 'diamond_sword'];
const MOBS = ['zombie', 'skeleton', 'creeper', 'spider', 'cow', 'pig', 'enderman'];
export function make(seed = 1) {
  const r = rng(seed), n = (/** @type {number} */ m) => Math.floor(r() * m) + 1;
  const o = (/** @type {string[]} */ ids, /** @type {number} */ m) => Object.fromEntries(ids.map(i => ['minecraft:' + i, n(m)]));
  const stats = {
    'minecraft:custom': { 'minecraft:play_time': n(7e6), 'minecraft:walk_one_cm': n(5e6), 'minecraft:sprint_one_cm': n(3e6), 'minecraft:swim_one_cm': n(1e5), 'minecraft:jump': n(9e3), 'minecraft:deaths': n(40), 'minecraft:mob_kills': n(900), 'minecraft:damage_dealt': n(5e4), 'minecraft:time_since_death': n(7e6) },
    'minecraft:mined': o(BLOCKS, 2000), 'minecraft:crafted': o(ITEMS, 300), 'minecraft:used': o([...ITEMS, ...BLOCKS.slice(0, 4)], 900),
    'minecraft:broken': o(ITEMS.slice(0, 3), 20), 'minecraft:picked_up': o(BLOCKS, 2000), 'minecraft:dropped': o(BLOCKS.slice(0, 5), 100),
    'minecraft:killed': o(MOBS, 200), 'minecraft:killed_by': o(MOBS.slice(0, 3), 9),
  };
  return { bytes: new TextEncoder().encode(JSON.stringify({ stats, DataVersion: 3955 })), fileName: 'uuid.json', stats };
}
