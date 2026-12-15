// Synthetic Enshrouded-like container: a small header then zstd frames. The frames are hand-made
// "raw block" zstd frames (valid zstd, stored uncompressed), so no compressor library is needed. make(seed)
import { rng } from '../../../shared/ports/common.js';
/** @param {Uint8Array} data */
function rawFrame(data) {
  const size = data.length;
  const hdr = [0x28, 0xb5, 0x2f, 0xfd, 0x20, size & 255]; // descriptor: single segment, 1-byte content size
  const bh = (size << 3) | 1; // last block, raw
  return Uint8Array.from([...hdr, bh & 255, (bh >> 8) & 255, (bh >> 16) & 255, ...data]);
}
export function make(seed = 1) {
  const r = rng(seed);
  const payload = Uint8Array.from({ length: 200 }, () => Math.floor(r() * 256));
  const bytes = Uint8Array.from([0x4b, 0x53, 0x44, 0, 1, 0, 0, 0, ...rawFrame(payload), ...rawFrame(payload.subarray(0, 50))]);
  return { bytes, fileName: 'character1.ksd', payload };
}
