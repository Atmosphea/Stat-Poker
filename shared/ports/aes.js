// @ts-check
/** Thin wrapper over aes-js (WebCrypto can't do ECB or unpadded CBC). Pure code. */
import aesjs from 'aes-js';
import { PortError } from './errors.js';

/** @param {Uint8Array} d @param {string} [adapter] @returns {Uint8Array} */
export function unpad(d, adapter) {
  if (!d.length) throw new PortError('Decrypted data is empty.', { adapter });
  const n = d[d.length - 1];
  if (n < 1 || n > 16 || n > d.length) throw new PortError('Decryption failed (bad padding): not a save from this game, or damaged.', { adapter });
  for (let i = d.length - n; i < d.length; i++) if (d[i] !== n) throw new PortError('Decryption failed (bad padding): not a save from this game, or damaged.', { adapter });
  return d.subarray(0, d.length - n);
}
/** @param {Uint8Array} data @param {Uint8Array} key @param {Uint8Array} iv @param {string} [adapter] */
export function cbcDecrypt(data, key, iv, adapter) {
  if (data.length === 0 || data.length % 16) throw new PortError('The encrypted data is not a whole number of blocks.', { adapter });
  const c = new aesjs.ModeOfOperation.cbc(key, iv);
  return unpad(Uint8Array.from(c.decrypt(data)), adapter);
}
/** @param {Uint8Array} data @param {Uint8Array} key @param {string} [adapter] */
export function ecbDecrypt(data, key, adapter) {
  if (data.length === 0 || data.length % 16) throw new PortError('The encrypted data is not a whole number of blocks.', { adapter });
  const c = new aesjs.ModeOfOperation.ecb(key);
  return unpad(Uint8Array.from(c.decrypt(data)), adapter);
}
/** Encrypt (used by the fixture generators). @param {Uint8Array} data @param {Uint8Array} key @param {Uint8Array} iv */
export function cbcEncrypt(data, key, iv) {
  const pad = 16 - (data.length % 16); const p = new Uint8Array(data.length + pad); p.set(data); p.fill(pad, data.length);
  return Uint8Array.from(new aesjs.ModeOfOperation.cbc(key, iv).encrypt(p));
}
/** @param {Uint8Array} data @param {Uint8Array} key */
export function ecbEncrypt(data, key) {
  const pad = 16 - (data.length % 16); const p = new Uint8Array(data.length + pad); p.set(data); p.fill(pad, data.length);
  return Uint8Array.from(new aesjs.ModeOfOperation.ecb(key).encrypt(p));
}
