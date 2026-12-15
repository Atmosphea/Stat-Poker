// @ts-check
/** A small Lua-table parser for Balatro's `return {…}` files: strings, numbers, booleans, nil, nested tables, ["k"]= and [1]= and k= keys. */
import { PortError } from '../errors.js';

const MAX_DEPTH = 64;
/** @param {string} src @param {string} [adapter] @returns {any} */
export function parseLua(src, adapter) {
  let i = 0;
  const bad = (/** @type {string} */ m) => new PortError('The profile text is not valid: ' + m, { adapter });
  const ws = () => { for (;;) { while (i < src.length && src.charCodeAt(i) <= 32) i++; if (src.startsWith('--', i)) { const e = src.indexOf('\n', i); i = e < 0 ? src.length : e + 1; } else return; } };
  const str = () => {
    const q = src[i++]; let out = '';
    for (;;) {
      if (i >= src.length) throw bad('unterminated string');
      const c = src[i++];
      if (c === q) return out;
      if (c === '\\') {
        const d = src[i++];
        if (d === 'n') out += '\n'; else if (d === 't') out += '\t'; else if (d === 'r') out += '\r';
        else if (/\d/.test(d)) { let n = d; while (n.length < 3 && /\d/.test(src[i])) n += src[i++]; out += String.fromCharCode(Number(n) & 255); }
        else out += d;
      } else out += c;
    }
  };
  /** @param {number} depth @returns {any} */
  const value = depth => {
    ws();
    const c = src[i];
    if (c === undefined) throw bad('unexpected end');
    if (c === '{') return table(depth + 1);
    if (c === '"' || c === "'") return str();
    const m = /^(?:-?(?:0[xX][0-9a-fA-F]+|\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|-?inf|-?nan|-?math\.huge|true|false|nil)/.exec(src.slice(i, i + 40));
    if (!m) throw bad('unexpected character at ' + i);
    i += m[0].length;
    const t = m[0];
    if (t === 'true') return true; if (t === 'false') return false; if (t === 'nil') return null;
    if (/nan/.test(t)) return NaN;
    if (/inf|huge/.test(t)) return t[0] === '-' ? -Infinity : Infinity;
    return Number(t);
  };
  /** @param {number} depth */
  const table = depth => {
    if (depth > MAX_DEPTH) throw bad('nested too deep');
    i++; // {
    /** @type {Record<string, any>} */ const out = Object.create(null);
    let pos = 1;
    for (;;) {
      ws();
      if (src[i] === '}') { i++; return out; }
      if (i >= src.length) throw bad('unterminated table');
      let key;
      if (src[i] === '[') {
        i++; ws(); key = String(value(depth)); ws();
        if (src[i] !== ']') throw bad('expected ]'); i++; ws();
        if (src[i] !== '=') throw bad('expected ='); i++;
        out[key] = value(depth);
      } else {
        const m = /^([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)/.exec(src.slice(i, i + 80));
        if (m) { i += m[0].length; out[m[1]] = value(depth); } else out[String(pos++)] = value(depth);
      }
      ws();
      if (src[i] === ',' || src[i] === ';') i++;
      else if (src[i] !== '}') throw bad('expected , or }');
    }
  };
  ws();
  if (src.startsWith('return', i)) i += 6;
  const v = value(0);
  return v;
}
