// @ts-check
// Small helpers shared by the Worker and the Lobby (lane A2).
import { LIMITS } from '../shared/config.js';

export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** A lobby code: 6 characters of the alphabet, from crypto.getRandomValues (rejection sampling, no bias). */
export function makeCode() {
  let out = '';
  const buf = new Uint8Array(16);
  while (out.length < LIMITS.codeLength) {
    crypto.getRandomValues(buf);
    for (const b of buf) { if (b < 248 && out.length < LIMITS.codeLength) out += CODE_ALPHABET[b % CODE_ALPHABET.length]; } // 248 = 8 × 31
  }
  return out;
}
/** @param {number} bytes @returns {string} base64url of random bytes */
export function randomToken(bytes = 16) {
  const b = new Uint8Array(bytes); crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
/** @param {string} s */
export async function sha256hex(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, '0')).join('');
}
