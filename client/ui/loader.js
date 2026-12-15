// @ts-check
/**
 * Reads a save in lane A3's Web Worker (client/ports-worker.js) so the table never stutters.
 * Only the adapter's numbers come back; the bytes stay in this browser.
 *
 *   readSave(file, adapterId) → {ok: true, adapter, result} | {ok: false, error}
 *
 * Errors are said in plain words: an empty file, a file that is not this game's save (and, when
 * another game's reader recognises it, which game), a corrupt one.
 */
import Ports from '../../shared/ports/index.js';

/** @type {Worker|null} */
let worker = null;
function getWorker() {
  if (!worker) worker = new Worker(new URL('../ports-worker.js', import.meta.url), { type: 'module' });
  return worker;
}

/**
 * @param {Uint8Array} bytes @param {string} fileName @param {string|undefined} adapter
 * @returns {Promise<{ok: true, adapter: string, result: any} | {ok: false, error: string, adapter?: string}>}
 */
function ask(bytes, fileName, adapter) {
  return new Promise(resolve => {
    const w = getWorker();
    const done = (/** @type {MessageEvent} */ e) => { w.removeEventListener('message', done); w.removeEventListener('error', fail); resolve(e.data); };
    const fail = () => { w.removeEventListener('message', done); w.removeEventListener('error', fail); worker = null; resolve({ ok: false, error: 'This file could not be read.' }); };
    w.addEventListener('message', done);
    w.addEventListener('error', fail);
    // a copy: the same bytes may be asked again to find out which game a wrong file belongs to
    const copy = bytes.slice();
    w.postMessage({ bytes: copy, fileName, ...(adapter ? { adapter } : {}) }, [copy.buffer]);
  });
}

/** @param {string} id */
const nameOf = id => Ports.get(id)?.name ?? id;

/**
 * @param {File} file @param {string} adapterId the lobby's game
 */
export async function readSave(file, adapterId) {
  if (!file || file.size === 0) return { ok: /** @type {const} */ (false), error: 'That file is empty. Pick the save file itself.' };
  let bytes;
  try { bytes = new Uint8Array(await file.arrayBuffer()); } catch { return { ok: /** @type {const} */ (false), error: 'That file could not be opened. Try again.' }; }
  const a = await ask(bytes, file.name, adapterId);
  if (a.ok) {
    const n = a.result?.stats?.length ?? 0;
    if (!n) return { ok: /** @type {const} */ (false), error: `No stats could be read from that ${nameOf(adapterId)} save. Is it an empty new character?` };
    return a;
  }
  // not this game's save: does another game's reader know it?
  const other = await ask(bytes, file.name, undefined);
  if (other.ok && other.adapter !== adapterId) {
    return { ok: /** @type {const} */ (false), error: `That looks like a ${nameOf(other.adapter)} save, but this table plays ${nameOf(adapterId)}. Pick a ${nameOf(adapterId)} save.` };
  }
  return { ok: /** @type {const} */ (false), error: a.error || 'This file could not be read.' };
}
