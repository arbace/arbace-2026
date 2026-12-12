// Zstandard's frame format (RFC 8878, JS10.13) in its uncompressed form, as internal/brotli.ts is brotli's: the encoder writes
// one frame per call, single-segment with its content size, the input as raw blocks of at most 128 KiB (§3.1.1.2: a 3-byte
// header, Last_Block, Block_Type 0, Block_Size), no checksum, a frame any zstd decoder reads, whatever the level asked (an
// approximation: not the reference encoder's bytes); the decoder reads concatenated frames, skippable frames, raw and RLE
// blocks, and refuses a compressed block by name (its literals, sequences and FSE tables are not provided). Arbace's own,
// from the RFC.
import { nodeError } from "arbace:layer/internal/errors";

const maxBlock = 128 * 1024;

export function encodeRaw(src: Uint8Array): Uint8Array {
  const n = src.length;
  const head: number[] = [0x28, 0xb5, 0x2f, 0xfd];
  let fcs: number[];
  let flag: number;
  if (n < 256) {
    flag = 0;
    fcs = [n];
  } else if (n < 65536 + 256) {
    flag = 1;
    fcs = [(n - 256) & 255, (n - 256) >>> 8];
  } else {
    flag = 2;
    fcs = [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24];
  }
  head.push((flag << 6) | 0x20, ...fcs);
  const blocks = Math.max(1, Math.ceil(n / maxBlock));
  const out = new Uint8Array(head.length + blocks * 3 + n);
  out.set(head, 0);
  let o = head.length;
  for (let b = 0; b < blocks; b++) {
    const off = b * maxBlock;
    const len = Math.min(maxBlock, n - off);
    const h = (len << 3) | (b === blocks - 1 ? 1 : 0);
    out[o++] = h & 255;
    out[o++] = (h >>> 8) & 255;
    out[o++] = (h >>> 16) & 255;
    out.set(src.subarray(off, off + len), o);
    o += len;
  }
  return out;
}

function truncated(): any {
  const e = nodeError(Error, "ZSTD_error_srcSize_wrong", "Src size is incorrect");
  (e as any).errno = -72;
  return e;
}

export function decode(src: Uint8Array): Uint8Array {
  const chunks: Uint8Array[] = [];
  let total = 0, pos = 0;
  const need = (k: number) => {
    if (pos + k > src.length) throw truncated();
  };
  do {
    need(4);
    const magic = (src[pos] | (src[pos + 1] << 8) | (src[pos + 2] << 16) | (src[pos + 3] << 24)) >>> 0;
    pos += 4;
    if ((magic & 0xfffffff0) === 0x184d2a50) {
      need(4);
      const size = (src[pos] | (src[pos + 1] << 8) | (src[pos + 2] << 16) | (src[pos + 3] << 24)) >>> 0;
      pos += 4;
      need(size);
      pos += size;
      continue;
    }
    if (magic !== 0xfd2fb528) {
      const e = nodeError(Error, "ZSTD_error_prefix_unknown", "Unknown frame descriptor");
      (e as any).errno = -10;
      throw e;
    }
    need(1);
    const d = src[pos++];
    const fcsFlag = d >>> 6, single = (d >>> 5) & 1, checksum = (d >>> 2) & 1, dictFlag = d & 3;
    if ((d >>> 3) & 1) {
      const e = nodeError(Error, "ZSTD_error_frameParameter_unsupported", "Unsupported frame parameter");
      (e as any).errno = -14;
      throw e;
    }
    const skip = (single ? 0 : 1) + [0, 1, 2, 4][dictFlag] + [single ? 1 : 0, 2, 4, 8][fcsFlag];
    need(skip);
    pos += skip;
    for (;;) {
      need(3);
      const h = src[pos] | (src[pos + 1] << 8) | (src[pos + 2] << 16);
      pos += 3;
      const last = h & 1, type = (h >>> 1) & 3, size = h >>> 3;
      if (type === 0) {
        need(size);
        chunks.push(src.subarray(pos, pos + size));
        pos += size;
        total += size;
      } else if (type === 1) {
        need(1);
        chunks.push(new Uint8Array(size).fill(src[pos]));
        pos += 1;
        total += size;
      } else if (type === 2) {
        throw nodeError(Error, "ERR_METHOD_NOT_IMPLEMENTED",
          "A compressed zstd block is not provided (Arbace's Bun layer reads zstd's raw and RLE blocks alone: RFC 8878's literals, sequences and FSE tables are not provided)");
      } else {
        const e = nodeError(Error, "ZSTD_error_corruption_detected", "Data corruption detected");
        (e as any).errno = -20;
        throw e;
      }
      if (last) break;
    }
    if (checksum) {
      need(4);
      pos += 4;
    }
  } while (pos < src.length);
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

// The streams of the node:zlib handles (js/bun/node/zlib.ts): the encoder writes one frame of raw blocks (a window
// descriptor, no content size) as it is fed, ending it at ZSTD_e_end; the decoder reads frames as the input comes, whole
// frames at a time, and stops at the first bytes that begin no frame after one (left unconsumed).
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
  started = false;
  finished = false;
  // write(op, input): op 0 ZSTD_e_continue, 1 ZSTD_e_flush, 2 ZSTD_e_end
  write(op: number, input: Uint8Array | null): void {
    if (this.finished) return;
    if (input && input.length) {
      this.held.push(input.slice());
      this.heldLen += input.length;
    }
    if (op === 0 && this.heldLen < maxBlock) return;
    this.emit(op === 2, op !== 0);
  }
  private emit(last: boolean, all: boolean): void {
    if (!this.started) {
      const magic = [0x28, 0xb5, 0x2f, 0xfd];
      const n = this.heldLen;
      // the whole input given with the end of the frame: a single segment that states its content size, as zstd writes it
      if (last && n < 0x10000 + 256) {
        this.out.add(Uint8Array.from(n < 256 ? [...magic, 0x20, n] : [...magic, 0x60, (n - 256) & 255, (n - 256) >>> 8]));
      } else {
        this.out.add(Uint8Array.from([...magic, 0x00, 0x38]));
      }
      this.started = true;
    }
    const src = new Uint8Array(this.heldLen);
    let o = 0;
    for (const c of this.held) {
      src.set(c, o);
      o += c.length;
    }
    let off = 0;
    while (src.length - off >= maxBlock || (all && off < src.length)) {
      const len = Math.min(maxBlock, src.length - off);
      const isLast = last && off + len === src.length;
      const h = (len << 3) | (isLast ? 1 : 0);
      this.out.add(Uint8Array.from([h & 255, (h >>> 8) & 255, (h >>> 16) & 255]));
      this.out.add(src.slice(off, off + len));
      off += len;
      if (isLast) this.finished = true;
    }
    if (last && !this.finished) {
      this.out.add(Uint8Array.from([1, 0, 0]));
      this.finished = true;
    }
    const rest = src.slice(off);
    this.held = rest.length ? [rest] : [];
    this.heldLen = rest.length;
  }
}

export class DecoderStream {
  out = new Queue();
  // ended: a whole frame has been read and nothing partial follows (the stream may end here)
  get ended(): boolean {
    return this.frames > 0 && this.buf.length === 0;
  }
  buf = new Uint8Array(0);
  done = false;
  frames = 0;
  // push(input): the number of bytes left unconsumed (all of it once a frame has ended and bytes follow that begin none)
  push(input: Uint8Array): number {
    if (this.done) return input.length;
    if (input.length) {
      const nb = new Uint8Array(this.buf.length + input.length);
      nb.set(this.buf, 0);
      nb.set(input, this.buf.length);
      this.buf = nb;
    }
    const src = this.buf;
    let pos = 0;
    const NEED = {};
    const need = (k: number) => {
      if (pos + k > src.length) throw NEED;
    };
    const u32 = (p: number) => (src[p] | (src[p + 1] << 8) | (src[p + 2] << 16) | (src[p + 3] << 24)) >>> 0;
    let cp = 0;
    try {
      for (;;) {
        if (pos >= src.length) break;
        if (src.length - pos < 4) {
          throw NEED;
        }
        const magic = u32(pos);
        if ((magic & 0xfffffff0) >>> 0 === 0x184d2a50) {
          need(8);
          const size = u32(pos + 4);
          need(8 + size);
          pos += 8 + size;
          cp = pos;
          continue;
        }
        if (magic !== 0xfd2fb528) {
          if (this.frames) {
            this.done = true;
            break;
          }
          const e = nodeError(Error, "ZSTD_error_prefix_unknown", "Unknown frame descriptor");
          (e as any).errno = -10;
          throw e;
        }
        pos += 4;
        need(1);
        const d = src[pos++];
        const fcsFlag = d >>> 6, single = (d >>> 5) & 1, checksum = (d >>> 2) & 1, dictFlag = d & 3;
        if ((d >>> 3) & 1) {
          const e = nodeError(Error, "ZSTD_error_frameParameter_unsupported", "Unsupported frame parameter");
          (e as any).errno = -14;
          throw e;
        }
        const skip = (single ? 0 : 1) + [0, 1, 2, 4][dictFlag] + [single ? 1 : 0, 2, 4, 8][fcsFlag];
        need(skip);
        pos += skip;
        const parts: Uint8Array[] = [];
        for (;;) {
          need(3);
          const h = src[pos] | (src[pos + 1] << 8) | (src[pos + 2] << 16);
          pos += 3;
          const last = h & 1, type = (h >>> 1) & 3, size = h >>> 3;
          if (type === 0) {
            need(size);
            parts.push(src.slice(pos, pos + size));
            pos += size;
          } else if (type === 1) {
            need(1);
            parts.push(new Uint8Array(size).fill(src[pos]));
            pos += 1;
          } else if (type === 2) {
            throw nodeError(Error, "ERR_METHOD_NOT_IMPLEMENTED",
              "A compressed zstd block is not provided (Arbace's Bun layer reads zstd's raw and RLE blocks alone: RFC 8878's literals, sequences and FSE tables are not provided)");
          } else {
            const e = nodeError(Error, "ZSTD_error_corruption_detected", "Data corruption detected");
            (e as any).errno = -20;
            throw e;
          }
          if (last) break;
        }
        if (checksum) {
          need(4);
          pos += 4;
        }
        for (const p of parts) this.out.add(p);
        this.frames++;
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
