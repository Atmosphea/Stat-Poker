// @ts-check
/**
 * The game-adapter registry and the adapter contract (the owner, ports.md). OWNER: lane A3. Stage 1
 * wrote the contract checks, signatures and stand-ins; A3 registers the adapters, fills `sniffAll`
 * and deletes `STAND_IN` so unit/contracts/ports.test.mjs passes. Pure code: no DOM, network or
 * storage; runs in the browser (client/ports-worker.js) and in node --test.
 *
 * The adapter contract:
 *   export default {
 *     id: 'minecraft-java',                 // stable, lowercase [a-z0-9-]
 *     name: 'Minecraft (Java Edition)',
 *     status: 'ready' | 'experimental',
 *     accepts: ['.json'],                   // file extensions offered by the file picker
 *     howToFind: { windows, mac, linux },   // shown in the How-to popup
 *     sniff(bytes, fileName) → 0…1,         // how sure this file is ours
 *     async parse(bytes, fileName) → { playerName?, groups: [{id, label}], stats: [{id, group, label, value, unit}] },
 *   }
 * Rules: values ≥ 0 and higher always wins; ids `<game>.<group>.<key>`, stable; at most 5,000 stats,
 * sorted the same way every time; every failure throws a PortError with a plain message.
 */
import { MAX_STATS } from '../config.js';
import { PortError } from './errors.js';

export { PortError };

/**
 * @typedef {object} Adapter
 * @property {string} id
 * @property {string} name
 * @property {'ready'|'experimental'} status
 * @property {string[]} accepts
 * @property {{windows: string, mac: string, linux: string}} howToFind
 * @property {(bytes: Uint8Array, fileName: string) => number} sniff
 * @property {(bytes: Uint8Array, fileName: string) => Promise<ParseResult>} parse
 */
/** @typedef {{id: string, group: string, label: string, value: number, unit: string}} Stat */
/** @typedef {{playerName?: string, groups: {id: string, label: string}[], stats: Stat[]}} ParseResult */

/** @type {Adapter[]} */
const registry = [];

/** Add an adapter (A3 calls this once per game). @param {Adapter} a */
export function register(a) {
  const errors = checkAdapter(a);
  if (errors.length) throw new TypeError(`adapter ${a?.id}: ${errors.join('; ')}`);
  if (registry.some(r => r.id === a.id)) throw new TypeError(`adapter ${a.id} registered twice`);
  registry.push(a);
  return a;
}

/** Every registered adapter. @returns {readonly Adapter[]} */
export function list() { return [...registry]; }

/** One adapter by id. @param {string} id @returns {Adapter | undefined} */
export function get(id) { return registry.find(a => a.id === id); }

/**
 * Ask every adapter how sure it is that this file is theirs.
 * @param {Uint8Array} bytes @param {string} fileName @returns {{id: string, score: number}[]} best first
 */
export function sniffAll(bytes, fileName) {
  /** @type {{id: string, score: number}[]} */ const out = [];
  for (const a of registry) {
    let score = 0;
    try { score = Number(a.sniff(bytes, fileName)); } catch { score = 0; }
    if (Number.isFinite(score) && score > 0) out.push({ id: a.id, score: Math.min(1, score) });
  }
  return out.sort((x, y) => y.score - x.score || (x.id < y.id ? -1 : 1));
}

/** Does an object meet the adapter contract? @param {any} a @returns {string[]} problems (empty = fine) */
export function checkAdapter(a) {
  const e = [];
  if (!a || typeof a !== 'object') return ['not an object'];
  if (typeof a.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(a.id)) e.push('id must be lowercase letters, digits and dashes');
  if (typeof a.name !== 'string' || !a.name) e.push('name missing');
  if (a.status !== 'ready' && a.status !== 'experimental') e.push('status must be ready or experimental');
  if (!Array.isArray(a.accepts) || !a.accepts.length || !a.accepts.every(/** @param {any} x */ x => typeof x === 'string' && x.startsWith('.'))) e.push('accepts must list file extensions');
  if (!a.howToFind || !['windows', 'mac', 'linux'].every(k => typeof a.howToFind[k] === 'string')) e.push('howToFind needs windows, mac and linux');
  if (typeof a.sniff !== 'function') e.push('sniff missing');
  if (typeof a.parse !== 'function') e.push('parse missing');
  return e;
}

/**
 * Does a parse result follow the rules (values ≥ 0, ids `<game>.<group>.<key>`, groups known,
 * at most 5,000, sorted the same way every time — by id)?
 * @param {string} adapterId @param {any} r @returns {string[]} problems
 */
export function checkResult(adapterId, r) {
  const e = [];
  if (!r || !Array.isArray(r.groups) || !Array.isArray(r.stats)) return ['groups and stats must be lists'];
  if (r.stats.length > MAX_STATS) e.push(`${r.stats.length} stats, at most ${MAX_STATS}`);
  const groups = new Set(r.groups.map(/** @param {any} g */ g => g.id));
  void adapterId; // ids start with a short game tag of the adapter's choosing (ports.md: 'mc.mined.minecraft:stone')
  let prev = '';
  const seen = new Set();
  for (const s of r.stats) {
    if (typeof s.value !== 'number' || !Number.isFinite(s.value) || s.value < 0) { e.push(`${s.id}: value must be a number ≥ 0`); break; }
    if (typeof s.id !== 'string' || s.id.split('.').length < 3 || s.id.split('.').some(/** @param {string} p */ p => !p)) { e.push(`${s.id}: id must be <game>.<group>.<key>`); break; }
    if (!groups.has(s.group)) { e.push(`${s.id}: unknown group ${s.group}`); break; }
    if (seen.has(s.id)) { e.push(`${s.id}: duplicate`); break; }
    if (s.id < prev) { e.push('stats must be sorted by id'); break; }
    seen.add(s.id); prev = s.id;
  }
  return e;
}

const ports = { PortError, register, list, get, sniffAll, checkAdapter, checkResult };
export default ports;

// ── the games (ports.md order: ready first) ─────────────────────────────────────────────────────
import valheim from './valheim/index.js';
import minecraft from './minecraft-java/index.js';
import ror2 from './ror2/index.js';
import stardew from './stardew/index.js';
import celeste from './celeste/index.js';
import terraria from './terraria/index.js';
import hollowKnight from './hollow-knight/index.js';
import balatro from './balatro/index.js';
import enshrouded from './enshrouded/index.js';
[valheim, minecraft, ror2, stardew, terraria, celeste, hollowKnight, balatro, enshrouded].forEach(register);
