// @ts-check
/**
 * The save reader's Web Worker (OWNER: lane A3). Reads a dropped save off the main thread:
 *   postMessage({ bytes: Uint8Array, fileName: string, adapter?: string })
 *     → { ok: true, adapter, result } | { ok: false, error: string, adapter? }
 * `adapter` (a game id) is the lobby's game; without it the best sniff wins. Only the adapter's numbers
 * leave this worker; the bytes are never sent anywhere. No DOM, network or storage is touched.
 */
import Ports, { PortError } from '../shared/ports/index.js';

self.onmessage = async (/** @type {MessageEvent} */ e) => {
  const { bytes, fileName, adapter: wanted } = e.data || {};
  try {
    if (!(bytes instanceof Uint8Array)) throw new PortError('The file could not be read.');
    const id = wanted || Ports.sniffAll(bytes, String(fileName || ''))[0]?.id;
    const a = id && Ports.get(id);
    if (!a) throw new PortError(wanted ? `There is no reader for "${wanted}".` : 'This file does not look like a save from any supported game.');
    const result = await a.parse(bytes, String(fileName || ''));
    self.postMessage({ ok: true, adapter: a.id, result });
  } catch (err) {
    self.postMessage({ ok: false, error: err instanceof PortError ? err.message : 'This file could not be read.', adapter: err instanceof PortError ? err.adapter : undefined });
  }
};
