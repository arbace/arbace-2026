// node:string_decoder (doc/js/SPEC.md §17.2's JS10.4) as Node's documentation states it (string_decoder.md): a decoder
// that keeps an incomplete multi-byte character (UTF-8, UTF-16LE) or base64 group between writes, end() flushing what is
// left (an incomplete UTF-8 character as U+FFFD). Arbace's own, from the documentation.
import bn from "arbace:native/buffer";
import { normalizeEncoding } from "arbace:layer/internal/encoding";
import { argType, nodeError } from "arbace:layer/internal/errors";

export class StringDecoder {
  encoding: string;
  #pend: Uint8Array = new Uint8Array(0);
  constructor(encoding?: any) {
    const e = normalizeEncoding(encoding);
    if (e === undefined) throw nodeError(TypeError, "ERR_UNKNOWN_ENCODING", "Unknown encoding: " + encoding);
    this.encoding = e;
  }
  get lastNeed(): number {
    return this.#need(this.#pend);
  }
  get lastTotal(): number {
    return this.#pend.length + this.#need(this.#pend);
  }
  #need(b: Uint8Array): number {
    if (b.length === 0) return 0;
    switch (this.encoding) {
      case "utf8": {
        const c = b[0];
        const total = c >= 0xf0 ? 4 : c >= 0xe0 ? 3 : c >= 0xc0 ? 2 : 1;
        return Math.max(total - b.length, 0);
      }
      case "utf16le":
        return b.length % 2 === 1 ? 1 : 2;
      case "base64":
      case "base64url":
        return 3 - b.length;
    }
    return 0;
  }
  // split is the bytes decodable now and the tail kept for the next write
  #split(b: Uint8Array): [Uint8Array, Uint8Array] {
    const n = b.length;
    switch (this.encoding) {
      case "utf8": {
        // a lead byte in the last three whose sequence runs past the end is kept
        for (let i = Math.max(n - 3, 0); i < n; i++) {
          const c = b[i];
          if (c < 0x80 || c < 0xc0) continue;
          const total = c >= 0xf0 ? 4 : c >= 0xe0 ? 3 : 2;
          let ok = true;
          for (let j = i + 1; j < n; j++) if ((b[j] & 0xc0) !== 0x80) ok = false;
          if (ok && i + total > n && c <= 0xf4) return [b.subarray(0, i), b.subarray(i)];
        }
        return [b, b.subarray(n)];
      }
      case "utf16le": {
        let k = n - (n % 2);
        if (k >= 2) {
          const hi = b[k - 1];
          if (hi >= 0xd8 && hi <= 0xdb) k -= 2;
        }
        return [b.subarray(0, k), b.subarray(k)];
      }
      case "base64":
      case "base64url": {
        const k = n - (n % 3);
        return [b.subarray(0, k), b.subarray(k)];
      }
    }
    return [b, b.subarray(n)];
  }
  write(buf: any): string {
    if (typeof buf === "string") return buf;
    if (!ArrayBuffer.isView(buf)) throw argType("buf", "an instance of Buffer, TypedArray, or DataView", buf);
    const v = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    const all = new Uint8Array(this.#pend.length + v.length);
    all.set(this.#pend);
    all.set(v, this.#pend.length);
    const [now, rest] = this.#split(all);
    this.#pend = rest.slice();
    return now.length ? (bn.decode(now, this.encoding) as string) : "";
  }
  end(buf?: any): string {
    let s = buf === undefined ? "" : this.write(buf);
    if (this.#pend.length) {
      if (this.encoding === "utf8") s += "�";
      else s += bn.decode(this.#pend, this.encoding);
      this.#pend = new Uint8Array(0);
    }
    return s;
  }
  text(buf: any, offset: number): string {
    this.#pend = new Uint8Array(0);
    return this.write(buf.subarray(offset));
  }
}

export default { StringDecoder };
