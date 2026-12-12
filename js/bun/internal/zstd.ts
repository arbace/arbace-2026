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
