// @ts-check
/** Little-endian byte reader with C#-style 7-bit length-prefixed strings. Pure code. Every overrun throws PortError. */
import { PortError } from './errors.js';

export class ByteReader {
  /** @param {Uint8Array} bytes @param {string} [adapter] */
  constructor(bytes, adapter) {
    this.b = bytes; this.o = 0; this.adapter = adapter;
    this.v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.dec = new TextDecoder('utf-8', { fatal: false });
  }
  get left() { return this.b.length - this.o; }
  /** @param {number} n */
  need(n) { if (!Number.isSafeInteger(n) || n < 0 || this.o + n > this.b.length) throw new PortError('The file is cut short or is not the layout this reader expects.', { adapter: this.adapter }); }
  /** @param {number} n */
  skip(n) { this.need(n); this.o += n; }
  u8() { this.need(1); return this.b[this.o++]; }
  bool() { return this.u8() !== 0; }
  i16() { this.need(2); const n = this.v.getInt16(this.o, true); this.o += 2; return n; }
  u16() { this.need(2); const n = this.v.getUint16(this.o, true); this.o += 2; return n; }
  i32() { this.need(4); const n = this.v.getInt32(this.o, true); this.o += 4; return n; }
  u32() { this.need(4); const n = this.v.getUint32(this.o, true); this.o += 4; return n; }
  i64() { this.need(8); const n = Number(this.v.getBigInt64(this.o, true)); this.o += 8; return n; }
  f32() { this.need(4); const n = this.v.getFloat32(this.o, true); this.o += 4; return n; }
  f64() { this.need(8); const n = this.v.getFloat64(this.o, true); this.o += 8; return n; }
  /** 7-bit encoded int (BinaryReader.Read7BitEncodedInt). */
  int7() {
    let n = 0, m = 1;
    for (let j = 0; j < 5; j++) { const b = this.u8(); n += (b & 127) * m; if (!(b & 128)) return n; m *= 128; }
    throw new PortError('A length in the file is not valid.', { adapter: this.adapter });
  }
  /** C# BinaryReader.ReadString. */
  str() { const n = this.int7(); this.need(n); const s = this.dec.decode(this.b.subarray(this.o, this.o + n)); this.o += n; return s; }
  /** @param {number} n */
  bytes(n) { this.need(n); const s = this.b.subarray(this.o, this.o + n); this.o += n; return s; }
}

/** @param {Uint8Array} b @returns {string} */
export function latin1(b) { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return s; }
/** @param {Uint8Array} b @returns {string} */
export function utf8(b) { return new TextDecoder('utf-8').decode(b); }
