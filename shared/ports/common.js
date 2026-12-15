// @ts-check
/** Helpers every adapter shares. Pure code. */
import { MAX_STATS } from '../config.js';
import { PortError } from './errors.js';

export const MAX_BYTES = 64 * 1024 * 1024;

/** @param {Uint8Array} bytes @param {string} adapter */
export function checkInput(bytes, adapter) {
  if (!(bytes instanceof Uint8Array)) throw new PortError('The file could not be read.', { adapter });
  if (bytes.length === 0) throw new PortError('The file is empty.', { adapter });
  if (bytes.length > MAX_BYTES) throw new PortError('The file is too big to be a save (over 64 MB).', { adapter });
}
/** "minecraft:oak_log" → "Oak log". @param {string} id */
export function labelFromId(id) {
  const s = String(id).replace(/^[a-z0-9_.-]+:/i, '').replace(/[_\-.]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  return s ? s[0].toUpperCase() + s.slice(1) : String(id);
}
/** Lowercase, stable id part. @param {string} s */
export function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9:_-]+/g, '-').replace(/^-+|-+$/g, '').replace(/\./g, '-') || 'x'; }

/**
 * Collect stats; drops non-finite and negative values, de-duplicates ids, sorts by id, caps at MAX_STATS
 * (dropping the smallest values first, then re-sorting) and keeps only groups that are used.
 */
export class Builder {
  /** @param {string} tag the id prefix, e.g. 'mc' @param {string} [adapter] */
  constructor(tag, adapter) { this.tag = tag; this.adapter = adapter; /** @type {Map<string,{id:string,label:string}>} */ this.groups = new Map(); /** @type {Map<string,any>} */ this.stats = new Map(); }
  /** @param {string} id @param {string} label */
  group(id, label) { if (!this.groups.has(id)) this.groups.set(id, { id, label }); return id; }
  /** @param {string} group @param {string} key @param {string} label @param {number} value @param {string} [unit] */
  add(group, key, label, value, unit = '') {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return;
    const id = `${this.tag}.${group}.${key}`;
    if (this.stats.has(id)) return;
    this.stats.set(id, { id, group, label, value: Math.round(value * 1e6) / 1e6, unit });
  }
  /** @param {string} [playerName] */
  build(playerName) {
    let stats = [...this.stats.values()];
    if (stats.length > MAX_STATS) stats = stats.sort((a, b) => b.value - a.value || (a.id < b.id ? -1 : 1)).slice(0, MAX_STATS);
    stats.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const used = new Set(stats.map(s => s.group));
    const groups = [...this.groups.values()].filter(g => used.has(g.id)).sort((a, b) => (a.id < b.id ? -1 : 1));
    /** @type {{playerName?: string, groups: any[], stats: any[]}} */ const out = { groups, stats };
    if (playerName) out.playerName = String(playerName).slice(0, 40);
    return out;
  }
}
/** Seeded generator for fixture generators (mulberry32). @param {number} seed */
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** @param {Uint8Array} b @param {number[]} magic @param {number} [at] */
export function startsWith(b, magic, at = 0) { return b.length >= at + magic.length && magic.every((m, i) => b[at + i] === m); }
/** First n bytes as text (for sniffing). @param {Uint8Array} b @param {number} n */
export function head(b, n = 512) { let s = ''; for (let i = 0; i < Math.min(n, b.length); i++) s += String.fromCharCode(b[i]); return s; }
/** @param {string} fileName @param {string[]} exts */
export function extIs(fileName, exts) { const f = String(fileName || '').toLowerCase(); return exts.some(e => f.endsWith(e)); }
