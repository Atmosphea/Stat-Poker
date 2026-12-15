// @ts-check
/**
 * A small pure-JS XML reader (no DOM, so it runs in node --test and in a worker).
 * Returns {name, attrs, children, text}. Handles declarations, comments, CDATA, entities, self-closing tags.
 * Depth and node counts are capped so hostile input fails cleanly.
 */
import { PortError } from './errors.js';

/** @typedef {{name: string, attrs: Record<string,string>, children: XmlNode[], text: string}} XmlNode */
const MAX_DEPTH = 200, MAX_NODES = 2_000_000;
/** @param {string} s */
function unescapeXml(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);/g, (m, e) => {
    if (e === 'lt') return '<'; if (e === 'gt') return '>'; if (e === 'amp') return '&'; if (e === 'quot') return '"'; if (e === 'apos') return "'";
    const c = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(c) && c >= 0 && c <= 0x10ffff ? String.fromCodePoint(c) : m;
  });
}
/** @param {string} src @param {string} [adapter] @returns {XmlNode} */
export function parseXml(src, adapter) {
  const bad = (/** @type {string} */ m) => new PortError('The XML in this file is not valid: ' + m, { adapter });
  let i = 0, nodes = 0;
  const n = src.length;
  /** @type {XmlNode} */ const root = { name: '#root', attrs: {}, children: [], text: '' };
  /** @type {XmlNode[]} */ const stack = [root];
  while (i < n) {
    const lt = src.indexOf('<', i);
    if (lt < 0) { stack[stack.length - 1].text += unescapeXml(src.slice(i)); break; }
    if (lt > i) stack[stack.length - 1].text += unescapeXml(src.slice(i, lt));
    if (src.startsWith('<!--', lt)) { const e = src.indexOf('-->', lt + 4); if (e < 0) throw bad('unterminated comment'); i = e + 3; continue; }
    if (src.startsWith('<![CDATA[', lt)) { const e = src.indexOf(']]>', lt); if (e < 0) throw bad('unterminated CDATA'); stack[stack.length - 1].text += src.slice(lt + 9, e); i = e + 3; continue; }
    if (src.startsWith('<?', lt)) { const e = src.indexOf('?>', lt); if (e < 0) throw bad('unterminated declaration'); i = e + 2; continue; }
    if (src.startsWith('<!', lt)) { const e = src.indexOf('>', lt); if (e < 0) throw bad('unterminated declaration'); i = e + 1; continue; }
    if (src[lt + 1] === '/') {
      const e = src.indexOf('>', lt); if (e < 0) throw bad('unterminated tag');
      const name = src.slice(lt + 2, e).trim();
      const top = stack.pop();
      if (!top || stack.length === 0 || top.name !== name) throw bad('mismatched </' + name + '>');
      i = e + 1; continue;
    }
    // open tag: find the closing '>' not inside quotes
    let j = lt + 1, q = '';
    for (; j < n; j++) { const c = src[j]; if (q) { if (c === q) q = ''; } else if (c === '"' || c === "'") q = c; else if (c === '>') break; }
    if (j >= n) throw bad('unterminated tag');
    let body = src.slice(lt + 1, j); const selfClose = body.endsWith('/'); if (selfClose) body = body.slice(0, -1);
    const m = /^([^\s/>]+)([\s\S]*)$/.exec(body); if (!m) throw bad('empty tag');
    /** @type {Record<string,string>} */ const attrs = {};
    const re = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g; let am;
    while ((am = re.exec(m[2]))) attrs[am[1]] = unescapeXml(am[3] ?? am[4] ?? '');
    /** @type {XmlNode} */ const node = { name: m[1], attrs, children: [], text: '' };
    if (++nodes > MAX_NODES) throw bad('too many elements');
    stack[stack.length - 1].children.push(node);
    if (!selfClose) { if (stack.length > MAX_DEPTH) throw bad('nested too deep'); stack.push(node); }
    i = j + 1;
  }
  if (stack.length !== 1) throw bad('unclosed <' + stack[stack.length - 1].name + '>');
  const el = root.children[0]; if (!el) throw bad('no root element');
  return el;
}
/** First direct child by name. @param {XmlNode|undefined} n @param {string} name */
export function child(n, name) { return n?.children.find(c => c.name === name); }
/** All direct children by name. @param {XmlNode|undefined} n @param {string} name */
export function kids(n, name) { return n ? n.children.filter(c => c.name === name) : []; }
/** First descendant by name (depth-first). @param {XmlNode|undefined} n @param {string} name @returns {XmlNode|undefined} */
export function find(n, name) { if (!n) return undefined; for (const c of n.children) { if (c.name === name) return c; const r = find(c, name); if (r) return r; } return undefined; }
/** Trimmed text. @param {XmlNode|undefined} n */
export function text(n) { return n ? n.text.trim() : ''; }
/** XML text for tests. @param {string} s */
export function esc(s) { return s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] || c); }
