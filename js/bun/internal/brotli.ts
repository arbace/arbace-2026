// Brotli's stream format (RFC 7932, JS10.13) in its uncompressed form: the encoder writes the input as uncompressed
// meta-blocks (§9.2: ISLAST 0, MNIBBLES, MLEN - 1, ISUNCOMPRESSED 1, the bytes) after a 16-bit window (§9.1) and ends with an
// empty last meta-block, a stream any brotli decoder reads, whatever the quality asked (an approximation: not Google's
// encoder's bytes); the decoder reads such streams and metadata blocks, and refuses a compressed meta-block by name (its
// prefix codes, context modeling and the static dictionary of Appendix A are not provided). Arbace's own, from the RFC.
import { nodeError } from "arbace:layer/internal/errors";

class Bits {
  out: number[] = [];
  acc = 0;
  n = 0;
  put(v: number, w: number): void {
    for (let i = 0; i < w; i++) {
      this.acc |= ((v >>> i) & 1) << this.n;
      if (++this.n === 8) {
        this.out.push(this.acc);
        this.acc = 0;
        this.n = 0;
      }
    }
  }
  align(): void {
    if (this.n) this.put(0, 8 - this.n);
  }
}

const block = 1 << 16;

export function encodeStored(src: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [];
  const w = new Bits();
  w.put(0, 1); // WBITS 16
  for (let off = 0; off < src.length; off += block) {
    const len = Math.min(block, src.length - off);
    w.put(0, 1); // ISLAST
    w.put(0, 2); // MNIBBLES 4
    w.put(len - 1, 16);
    w.put(1, 1); // ISUNCOMPRESSED
    w.align();
    parts.push(Uint8Array.from(w.out));
    w.out = [];
    parts.push(src.subarray(off, off + len));
  }
  w.put(1, 1); // ISLAST
  w.put(1, 1); // ISLASTEMPTY
  w.align();
  parts.push(Uint8Array.from(w.out));
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function truncated(): any {
  const e = nodeError(Error, "Z_BUF_ERROR", "unexpected end of file");
  (e as any).errno = -5;
  return e;
}

function corrupt2(why: string): any {
  const e = nodeError(Error, "ERR__ERROR_FORMAT_PADDING_2", "Decompression failed: " + why);
  (e as any).errno = -15;
  return e;
}

function corrupt(why: string): any {
  const e = nodeError(Error, "ERR__ERROR_FORMAT_PADDING_1", "Decompression failed: " + why);
  (e as any).errno = -14;
  return e;
}

export function decode(src: Uint8Array): Uint8Array {
  let pos = 0, bit = 0;
  const get = (w: number): number => {
    let v = 0;
    for (let i = 0; i < w; i++) {
      if (pos >= src.length) throw truncated();
      v |= ((src[pos] >>> bit) & 1) << i;
      if (++bit === 8) {
        bit = 0;
        pos++;
      }
    }
    return v >>> 0;
  };
  const align = () => {
    if (bit) {
      if (src[pos] >>> bit) throw corrupt("non-zero padding");
      bit = 0;
      pos++;
    }
  };
  const align2 = () => {
    if (bit) {
      if (src[pos] >>> bit) throw corrupt2("non-zero padding");
      bit = 0;
      pos++;
    }
  };
  if (get(1)) {
    const n = get(3);
    if (n === 0 && get(3) === 1) throw corrupt("a large window is not allowed");
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const last = get(1);
    if (last && get(1)) {
      align2();
      break; // ISLASTEMPTY
    }
    const mn = get(2);
    if (mn === 3) {
      if (get(1)) throw corrupt("reserved bit set");
      const skipBytes = get(2);
      let skip = 0;
      for (let i = 0; i < skipBytes; i++) skip |= get(8) << (8 * i);
      if (skipBytes) skip += 1;
      align();
      pos += skip;
      if (pos > src.length) throw truncated();
      if (last) break;
      continue;
    }
    const nibbles = mn + 4;
    const mlen = get(nibbles * 4) + 1;
    if (!last && get(1)) {
      align();
      if (pos + mlen > src.length) throw truncated();
      chunks.push(src.subarray(pos, pos + mlen));
      total += mlen;
      pos += mlen;
      continue;
    }
    throw nodeError(Error, "ERR_METHOD_NOT_IMPLEMENTED",
      "A compressed brotli meta-block is not provided (Arbace's Bun layer reads brotli's uncompressed meta-blocks alone: RFC 7932's prefix codes and static dictionary are not provided)");
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

// The streams of the node:zlib handles (js/bun/node/zlib.ts): the encoder writes stored meta-blocks as it is fed and the
// stream's end at BROTLI_OPERATION_FINISH; the decoder reads them as the input comes, whole meta-blocks at a time, and
// stops at the last one (the bytes after it are left unconsumed). Each holds its output in a queue that take() drains.
class Queue {
  q: Uint8Array[] = [];
  pos = 0;
  add(b: Uint8Array): void {
    if (b.length) this.q.push(b);
  }
  size(): number {
    let n = -this.pos;
    for (const c of this.q) n += c.length;
    return n;
  }
  take(out: Uint8Array, off: number, len: number): number {
    let n = 0;
    while (n < len && this.q.length) {
      const c = this.q[0];
      const k = Math.min(len - n, c.length - this.pos);
      out.set(c.subarray(this.pos, this.pos + k), off + n);
      n += k;
      this.pos += k;
      if (this.pos === c.length) {
        this.q.shift();
        this.pos = 0;
      }
    }
    return n;
  }
}

export class EncoderStream {
  out = new Queue();
  held: Uint8Array[] = [];
  heldLen = 0;
  first = true;
  finished = false;
  // write(op, input): op 0 PROCESS, 1 FLUSH, 2 FINISH, 3 EMIT_METADATA
  write(op: number, input: Uint8Array | null): void {
    if (this.finished) return;
    if (input && input.length) {
      this.held.push(input.slice());
      this.heldLen += input.length;
    }
    if (op === 3) return;
    if (op === 0 && this.heldLen < block) return;
    this.emit(op !== 0);
    if (op === 2) this.end();
  }
  private emit(all: boolean): void {
    if (!this.heldLen) return;
    const src = new Uint8Array(this.heldLen);
    let o = 0;
    for (const c of this.held) {
      src.set(c, o);
      o += c.length;
    }
    let off = 0;
    while (src.length - off >= block || (all && off < src.length)) {
      const len = Math.min(block, src.length - off);
      const w = new Bits();
      if (this.first) {
        w.put(0, 1); // WBITS 16
        this.first = false;
      }
      w.put(0, 1);
      w.put(0, 2);
      w.put(len - 1, 16);
      w.put(1, 1); // ISUNCOMPRESSED (stream)
      w.align();
      this.out.add(Uint8Array.from(w.out));
      this.out.add(src.slice(off, off + len));
      off += len;
    }
    const rest = src.slice(off);
    this.held = rest.length ? [rest] : [];
    this.heldLen = rest.length;
  }
  private end(): void {
    const w = new Bits();
    if (this.first) {
      w.put(0, 1);
      this.first = false;
    }
    w.put(1, 1);
    w.put(1, 1);
    w.align();
    this.out.add(Uint8Array.from(w.out));
    this.finished = true;
  }
}

export class DecoderStream {
  out = new Queue();
  buf = new Uint8Array(0);
  started = false;
  done = false;
  // push(input): the number of bytes of input left unconsumed (the whole of it once the stream has ended)
  push(input: Uint8Array): number {
    if (this.done) return input.length;
    if (input.length) {
      const nb = new Uint8Array(this.buf.length + input.length);
      nb.set(this.buf, 0);
      nb.set(input, this.buf.length);
      this.buf = nb;
    }
    const src = this.buf;
    let pos = 0, bit = 0;
    const NEED = {};
    const get = (w: number): number => {
      let v = 0;
      for (let i = 0; i < w; i++) {
        if (pos >= src.length) throw NEED;
        v |= ((src[pos] >>> bit) & 1) << i;
        if (++bit === 8) {
          bit = 0;
          pos++;
        }
      }
      return v >>> 0;
    };
    const align = (pad2: boolean) => {
      if (bit) {
        if (src[pos] >>> bit) throw pad2 ? corrupt2("non-zero padding") : corrupt("non-zero padding");
        bit = 0;
        pos++;
      }
    };
    let cp = 0; // checkpoint: the end of the last whole meta-block (every one ends on a byte)
    try {
      if (!this.started) {
        if (get(1)) {
          const n = get(3);
          if (n === 0 && get(3) === 1) throw corrupt("a large window is not allowed");
        }
      }
      for (;;) {
        const last = get(1);
        if (last && get(1)) {
          align(true);
          this.done = true;
          this.started = true;
          cp = pos;
          break;
        }
        const mn = get(2);
        if (mn === 3) {
          if (get(1)) throw corrupt("reserved bit set");
          const skipBytes = get(2);
          let skip = 0;
          for (let i = 0; i < skipBytes; i++) skip |= get(8) << (8 * i);
          if (skipBytes) skip += 1;
          align(false);
          if (pos + skip > src.length) throw NEED;
          pos += skip;
          if (last) {
            this.done = true;
            this.started = true;
            cp = pos;
            break;
          }
        } else {
          const mlen = get((mn + 4) * 4) + 1;
          if (!last && get(1)) {
            align(false);
            if (pos + mlen > src.length) throw NEED;
            this.out.add(src.slice(pos, pos + mlen));
            pos += mlen;
          } else {
            throw nodeError(Error, "ERR_METHOD_NOT_IMPLEMENTED",
              "A compressed brotli meta-block is not provided (Arbace's Bun layer reads brotli's uncompressed meta-blocks alone: RFC 7932's prefix codes and static dictionary are not provided)");
          }
        }
        this.started = true;
        cp = pos;
      }
    } catch (e) {
      if (e !== NEED) throw e;
    }
    if (this.done) {
      const unused = src.length - cp;
      this.buf = new Uint8Array(0);
      return unused;
    }
    this.buf = src.slice(cp);
    return 0;
  }
}
