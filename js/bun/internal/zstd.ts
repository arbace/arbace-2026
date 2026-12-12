// Zstandard's frame format (RFC 8878, JS10.13) in its uncompressed form, as internal/brotli.ts is brotli's: the encoder writes
// one frame per call, single-segment with its content size, the input as raw blocks of at most 128 KiB (§3.1.1.2: a 3-byte
// header, Last_Block, Block_Type 0, Block_Size), no checksum, a frame any zstd decoder reads, whatever the level asked (an
// approximation: not the reference encoder's bytes); the decoder is whole: concatenated and skippable frames, raw, RLE and
// compressed blocks (Huffman literals in one or four streams, FSE tables, the sequences' three codes, repeat offsets and the
// tables and trees kept from block to block), RFC 8878 §3 and §4. Arbace's own, from the RFC.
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


function fail(code: string, message: string, errno: number): any {
  const e = nodeError(Error, code, message);
  (e as any).errno = errno;
  return e;
}
const truncated = () => fail("ZSTD_error_srcSize_wrong", "Src size is incorrect", -72);
const corrupt = () => fail("ZSTD_error_corruption_detected", "Data corruption detected", -20);

// bitsAt(s, lo, n): the n bits of s from bit lo (bit i is byte i >> 3's bit i & 7) as a little-endian integer, the bits
// before the start (lo < 0) zero; n at most 32
function bitsAt(s: Uint8Array, lo: number, n: number): number {
  if (lo >= 0 && n <= 24) {
    const i = lo >> 3;
    return (((s[i] | (s[i + 1] << 8) | (s[i + 2] << 16) | (s[i + 3] << 24)) >>> (lo & 7)) & ((1 << n) - 1)) >>> 0;
  }
  let v = 0, got = 0, p = lo;
  while (got < n) {
    if (p < 0) {
      const t = Math.min(n - got, -p);
      got += t;
      p += t;
      continue;
    }
    const off = p & 7, t = Math.min(8 - off, n - got);
    v += ((s[p >> 3] >> off) & ((1 << t) - 1)) * 2 ** got;
    got += t;
    p += t;
  }
  return v;
}

// a backward bit stream (§4.1): the last byte's highest set bit is the end mark, the fields are read from the end
class Back {
  s: Uint8Array;
  pos: number;
  constructor(src: Uint8Array, start: number, end: number) {
    if (end <= start) throw corrupt();
    this.s = src.subarray(start, end);
    const last = this.s[this.s.length - 1];
    if (last === 0) throw corrupt();
    this.pos = (this.s.length - 1) * 8 + (31 - Math.clz32(last));
  }
  read(n: number): number {
    if (n === 0) return 0;
    this.pos -= n;
    return bitsAt(this.s, this.pos, n);
  }
  peek(n: number): number {
    return bitsAt(this.s, this.pos - n, n);
  }
}

// an FSE decoding table (§4.1.1)
type Fse = { al: number; sym: Uint8Array; nb: Uint8Array; next: Uint16Array };

function buildFse(norm: number[], al: number): Fse {
  const size = 1 << al;
  const sym = new Uint8Array(size), nb = new Uint8Array(size), next = new Uint16Array(size);
  const symNext = new Uint32Array(norm.length);
  let high = size - 1;
  for (let s = 0; s < norm.length; s++) {
    if (norm[s] === -1) {
      sym[high--] = s;
      symNext[s] = 1;
    } else symNext[s] = norm[s];
  }
  const step = (size >> 1) + (size >> 3) + 3, mask = size - 1;
  let pos = 0;
  for (let s = 0; s < norm.length; s++) {
    for (let i = 0; i < norm[s]; i++) {
      sym[pos] = s;
      do pos = (pos + step) & mask; while (pos > high);
    }
  }
  if (pos !== 0) throw corrupt();
  for (let u = 0; u < size; u++) {
    const s = sym[u];
    const ns = symNext[s]++;
    const bits = al - (31 - Math.clz32(ns));
    nb[u] = bits;
    next[u] = (ns << bits) - size;
  }
  return { al, sym, nb, next };
}

// readFse(src, pos, end, maxAl, maxSym): the table described at src[pos..end) and the byte after its description
function readFse(src: Uint8Array, pos: number, end: number, maxAl: number, maxSym: number): [Fse, number] {
  let bit = pos * 8;
  const limit = end * 8;
  const rd = (n: number): number => {
    if (bit + n > limit) throw corrupt();
    const v = bitsAt(src, bit, n);
    bit += n;
    return v;
  };
  const al = rd(4) + 5;
  if (al > maxAl) throw corrupt();
  let remaining = (1 << al) + 1, threshold = 1 << al, nbBits = al + 1, sym = 0, prev0 = false;
  const norm: number[] = [];
  while (remaining > 1 && sym <= maxSym) {
    if (prev0) {
      let n0 = sym;
      for (;;) {
        const r = rd(2);
        n0 += r;
        if (r !== 3) break;
      }
      if (n0 > maxSym + 1) throw corrupt();
      while (sym < n0) norm[sym++] = 0;
    }
    const max = 2 * threshold - 1 - remaining;
    let count: number;
    if (bit + nbBits - 1 > limit) throw corrupt();
    const low = bitsAt(src, bit, nbBits - 1);
    if (low < max) {
      count = low;
      bit += nbBits - 1;
    } else {
      count = rd(nbBits);
      if (count >= threshold) count -= max;
    }
    count--;
    remaining -= count < 0 ? -count : count;
    if (remaining < 1) throw corrupt();
    norm[sym++] = count;
    prev0 = count === 0;
    while (remaining < threshold) {
      nbBits--;
      threshold >>= 1;
    }
  }
  if (remaining !== 1 || sym > maxSym + 1) throw corrupt();
  return [buildFse(norm, al), Math.ceil((bit - pos * 8) / 8) + pos];
}

// the predefined distributions (§3.1.1.3.2.2)
const llNorm = [4, 3, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 2, 1, 1, 1, 1, 1, -1, -1, -1, -1];
const mlNorm = [1, 4, 3, 2, 2, 2, 2, 2, 2, ...new Array(37).fill(1), -1, -1, -1, -1, -1, -1, -1];
const ofNorm = [1, 1, 1, 1, 1, 1, 2, 2, 2, ...new Array(15).fill(1), -1, -1, -1, -1, -1];
let predefined: [Fse, Fse, Fse] | undefined;

const llBits = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 3, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
const llBase = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 32, 40, 48, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768, 65536];
const mlBits = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 3, 3, 4, 4, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
const mlBase = [...Array.from({ length: 32 }, (_, i) => i + 3), 35, 37, 39, 41, 43, 47, 51, 59, 67, 83, 99, 131, 259, 515, 1027, 2051, 4099, 8195, 16387, 32771, 65539];

// a Huffman table (§4.2.1): the symbol and the bit count each maxBits-bit prefix decodes to
type Huf = { maxBits: number; sym: Uint8Array; nb: Uint8Array };

function readHuf(src: Uint8Array, pos: number, end: number): [Huf, number] {
  if (pos >= end) throw corrupt();
  const hb = src[pos++];
  const w: number[] = [];
  if (hb >= 128) {
    const n = hb - 127, bytes = (n + 1) >> 1;
    if (pos + bytes > end) throw corrupt();
    for (let i = 0; i < n; i++) w.push((i & 1) === 0 ? src[pos + (i >> 1)] >> 4 : src[pos + (i >> 1)] & 15);
    pos += bytes;
  } else {
    if (hb === 0 || pos + hb > end) throw corrupt();
    const [t, after] = readFse(src, pos, pos + hb, 6, 255);
    const b = new Back(src, after, pos + hb);
    let s1 = b.read(t.al), s2 = b.read(t.al);
    for (;;) {
      w.push(t.sym[s1]);
      s1 = t.next[s1] + b.read(t.nb[s1]);
      if (b.pos < 0) {
        w.push(t.sym[s2]);
        break;
      }
      w.push(t.sym[s2]);
      s2 = t.next[s2] + b.read(t.nb[s2]);
      if (b.pos < 0) {
        w.push(t.sym[s1]);
        break;
      }
      if (w.length > 256) throw corrupt();
    }
    pos += hb;
  }
  if (w.length > 255) throw corrupt();
  let sum = 0;
  for (const x of w) {
    if (x > 12) throw corrupt();
    if (x) sum += 2 ** (x - 1);
  }
  if (sum === 0) throw corrupt();
  const maxBits = 32 - Math.clz32(sum);
  if (maxBits > 11) throw corrupt();
  const rest = (1 << maxBits) - sum;
  if (rest <= 0 || (rest & (rest - 1)) !== 0) throw corrupt();
  w.push(32 - Math.clz32(rest));
  const sym = new Uint8Array(1 << maxBits), nb = new Uint8Array(1 << maxBits);
  let at = 0;
  for (let weight = 1; weight <= maxBits; weight++) {
    for (let s = 0; s < w.length; s++) {
      if (w[s] !== weight) continue;
      const len = 1 << (weight - 1);
      sym.fill(s, at, at + len);
      nb.fill(maxBits + 1 - weight, at, at + len);
      at += len;
    }
  }
  return [{ maxBits, sym, nb }, pos];
}

function hufStream(h: Huf, src: Uint8Array, start: number, end: number, out: Uint8Array, o: number, count: number): void {
  const b = new Back(src, start, end);
  for (let i = 0; i < count; i++) {
    const code = b.peek(h.maxBits);
    out[o + i] = h.sym[code];
    b.pos -= h.nb[code];
  }
  if (b.pos !== 0) throw corrupt();
}

// per-frame state kept from block to block
type State = { huf?: Huf; ll?: Fse; of?: Fse; ml?: Fse; reps: number[] };

// the literals section at src[pos..end): its bytes and the byte after the section
function literals(src: Uint8Array, pos: number, end: number, st: State): [Uint8Array, number] {
  if (pos >= end) throw corrupt();
  const b0 = src[pos];
  const type = b0 & 3, sf = (b0 >> 2) & 3;
  if (type < 2) {
    let size: number;
    if (sf === 0 || sf === 2) {
      size = b0 >> 3;
      pos += 1;
    } else if (sf === 1) {
      if (pos + 2 > end) throw corrupt();
      size = (b0 >> 4) + (src[pos + 1] << 4);
      pos += 2;
    } else {
      if (pos + 3 > end) throw corrupt();
      size = (b0 >> 4) + (src[pos + 1] << 4) + (src[pos + 2] << 12);
      pos += 3;
    }
    if (type === 0) {
      if (pos + size > end) throw corrupt();
      return [src.subarray(pos, pos + size), pos + size];
    }
    if (pos >= end) throw corrupt();
    return [new Uint8Array(size).fill(src[pos]), pos + 1];
  }
  let regen: number, comp: number, streams: number, hl: number;
  if (sf <= 1) {
    if (pos + 3 > end) throw corrupt();
    const h = src[pos] | (src[pos + 1] << 8) | (src[pos + 2] << 16);
    regen = (h >> 4) & 0x3ff;
    comp = (h >> 14) & 0x3ff;
    streams = sf === 0 ? 1 : 4;
    hl = 3;
  } else if (sf === 2) {
    if (pos + 4 > end) throw corrupt();
    const h = (src[pos] | (src[pos + 1] << 8) | (src[pos + 2] << 16) | (src[pos + 3] << 24)) >>> 0;
    regen = (h >>> 4) & 0x3fff;
    comp = (h >>> 18) & 0x3fff;
    streams = 4;
    hl = 4;
  } else {
    if (pos + 5 > end) throw corrupt();
    const lo = (src[pos] | (src[pos + 1] << 8) | (src[pos + 2] << 16) | (src[pos + 3] << 24)) >>> 0;
    const hi = src[pos + 4];
    regen = (lo >>> 4) & 0x3ffff;
    comp = ((lo >>> 22) | (hi << 10)) & 0x3ffff;
    streams = 4;
    hl = 5;
  }
  pos += hl;
  if (pos + comp > end) throw corrupt();
  const stop = pos + comp;
  let p = pos;
  if (type === 2) {
    const [h, after] = readHuf(src, p, stop);
    st.huf = h;
    p = after;
  } else if (!st.huf) throw corrupt();
  const h = st.huf!;
  const out = new Uint8Array(regen);
  if (streams === 1) {
    hufStream(h, src, p, stop, out, 0, regen);
  } else {
    if (p + 6 > stop) throw corrupt();
    const s1 = src[p] | (src[p + 1] << 8), s2 = src[p + 2] | (src[p + 3] << 8), s3 = src[p + 4] | (src[p + 5] << 8);
    p += 6;
    const s4 = stop - p - s1 - s2 - s3;
    if (s4 < 1) throw corrupt();
    const seg = (regen + 3) >> 2;
    if (regen - 3 * seg < 0) throw corrupt();
    hufStream(h, src, p, p + s1, out, 0, seg);
    hufStream(h, src, p + s1, p + s1 + s2, out, seg, seg);
    hufStream(h, src, p + s1 + s2, p + s1 + s2 + s3, out, 2 * seg, seg);
    hufStream(h, src, p + s1 + s2 + s3, stop, out, 3 * seg, regen - 3 * seg);
  }
  return [out, stop];
}

// the output of a frame, a growing buffer
class Out {
  a: Uint8Array;
  n = 0;
  constructor(cap: number) {
    this.a = new Uint8Array(Math.max(cap, 1024));
  }
  room(k: number): void {
    if (this.n + k <= this.a.length) return;
    let cap = this.a.length * 2;
    while (cap < this.n + k) cap *= 2;
    const b = new Uint8Array(cap);
    b.set(this.a.subarray(0, this.n), 0);
    this.a = b;
  }
}

const maxBlockOut = 128 * 1024;

// one compressed block at src[pos..end): its sequences executed over the literals into out; base is the frame's first byte
function block(src: Uint8Array, pos: number, end: number, st: State, out: Out, base: number): void {
  const [lits, p0] = literals(src, pos, end, st);
  pos = p0;
  const blockStart = out.n;
  if (pos >= end) throw corrupt();
  let count = src[pos++];
  if (count === 0) {
    if (pos !== end) throw corrupt();
  } else if (count >= 128) {
    if (count === 255) {
      if (pos + 2 > end) throw corrupt();
      count = src[pos] + (src[pos + 1] << 8) + 0x7f00;
      pos += 2;
    } else {
      if (pos >= end) throw corrupt();
      count = ((count - 128) << 8) + src[pos++];
    }
  }
  let litPos = 0;
  if (count > 0) {
    if (pos >= end) throw corrupt();
    const modes = src[pos++];
    if (modes & 3) throw corrupt();
    if (!predefined) predefined = [buildFse(llNorm, 6), buildFse(ofNorm, 5), buildFse(mlNorm, 6)];
    const kinds: [string, number, number, number][] = [["ll", 35, 9, 0], ["of", 31, 8, 1], ["ml", 52, 9, 2]];
    const mode = [modes >> 6, (modes >> 4) & 3, (modes >> 2) & 3];
    for (let k = 0; k < 3; k++) {
      const [name, maxSym, maxAl, idx] = kinds[k];
      let t: Fse | undefined;
      if (mode[k] === 0) t = predefined[idx];
      else if (mode[k] === 1) {
        if (pos >= end) throw corrupt();
        const s = src[pos++];
        if (s > maxSym) throw corrupt();
        t = { al: 0, sym: new Uint8Array([s]), nb: new Uint8Array(1), next: new Uint16Array(1) };
      } else if (mode[k] === 2) {
        const [tt, after] = readFse(src, pos, end, maxAl, maxSym);
        t = tt;
        pos = after;
      } else t = (st as any)[name];
      if (!t) throw corrupt();
      (st as any)[name] = t;
    }
    const ll = st.ll!, of = st.of!, ml = st.ml!;
    const b = new Back(src, pos, end);
    let sLL = b.read(ll.al), sOF = b.read(of.al), sML = b.read(ml.al);
    const reps = st.reps;
    for (let i = 0; i < count; i++) {
      const ofCode = of.sym[sOF], mlCode = ml.sym[sML], llCode = ll.sym[sLL];
      if (ofCode > 31 || mlCode > 52 || llCode > 35) throw corrupt();
      const ofv = 2 ** ofCode + b.read(ofCode);
      const mlen = mlBase[mlCode] + b.read(mlBits[mlCode]);
      const llen = llBase[llCode] + b.read(llBits[llCode]);
      let offset: number;
      if (ofv > 3) {
        offset = ofv - 3;
        reps[2] = reps[1];
        reps[1] = reps[0];
        reps[0] = offset;
      } else {
        let idx = ofv;
        if (llen === 0) idx++;
        if (idx === 1) offset = reps[0];
        else {
          if (idx === 2) offset = reps[1];
          else if (idx === 3) offset = reps[2];
          else offset = reps[0] - 1;
          if (offset === 0) throw corrupt();
          if (idx === 2) {
            reps[1] = reps[0];
            reps[0] = offset;
          } else {
            reps[2] = reps[1];
            reps[1] = reps[0];
            reps[0] = offset;
          }
        }
      }
      if (litPos + llen > lits.length) throw corrupt();
      out.room(llen + mlen);
      out.a.set(lits.subarray(litPos, litPos + llen), out.n);
      out.n += llen;
      litPos += llen;
      if (offset > out.n - base) throw corrupt();
      const a = out.a;
      let from = out.n - offset, to = out.n;
      for (let j = 0; j < mlen; j++) a[to++] = a[from++];
      out.n = to;
      if (out.n - blockStart > maxBlockOut) throw corrupt();
      if (i < count - 1) {
        sLL = ll.next[sLL] + b.read(ll.nb[sLL]);
        sML = ml.next[sML] + b.read(ml.nb[sML]);
        sOF = of.next[sOF] + b.read(of.nb[sOF]);
      }
    }
    if (b.pos !== 0) throw corrupt();
  }
  const rest = lits.length - litPos;
  out.room(rest);
  out.a.set(lits.subarray(litPos), out.n);
  out.n += rest;
  if (out.n - blockStart > maxBlockOut) throw corrupt();
}

// decode(src): the frames of src concatenated; a failure in a frame whose header carries no content size (the streaming
// path of Bun's decoder) is named ZstdDecompressionError when asked (named)
export function decode(src: Uint8Array, named = false): Uint8Array {
  const out = new Out(Math.min(src.length * 4, 1 << 24));
  let pos = 0;
  const need = (k: number) => {
    if (pos + k > src.length) throw truncated();
  };
  const u32 = (at: number) => (src[at] | (src[at + 1] << 8) | (src[at + 2] << 16) | (src[at + 3] << 24)) >>> 0;
  do {
    need(4);
    const magic = u32(pos);
    pos += 4;
    if ((magic & 0xfffffff0) === 0x184d2a50) {
      need(4);
      const size = u32(pos);
      pos += 4;
      need(size);
      pos += size;
      continue;
    }
    if (magic !== 0xfd2fb528) throw fail("ZSTD_error_prefix_unknown", "Unknown frame descriptor", -10);
    need(1);
    const d = src[pos++];
    const fcsFlag = d >>> 6, single = (d >>> 5) & 1, checksum = (d >>> 2) & 1, dictFlag = d & 3;
    if ((d >>> 3) & 1) throw fail("ZSTD_error_frameParameter_unsupported", "Unsupported frame parameter", -14);
    const skip = (single ? 0 : 1) + [0, 1, 2, 4][dictFlag] + [single ? 1 : 0, 2, 4, 8][fcsFlag];
    need(skip);
    const dictBytes = [0, 1, 2, 4][dictFlag];
    let dictId = 0;
    for (let i = 0; i < dictBytes; i++) dictId += src[pos + (single ? 0 : 1) + i] * 2 ** (8 * i);
    if (dictId !== 0) throw fail("ZSTD_error_dictionary_wrong", "Dictionary mismatch", -32);
    const fcsAt = pos + (single ? 0 : 1) + dictBytes;
    let content = -1;
    const fcsLen = [single ? 1 : 0, 2, 4, 8][fcsFlag];
    if (fcsLen > 0) {
      content = 0;
      for (let i = 0; i < fcsLen; i++) content += src[fcsAt + i] * 2 ** (8 * i);
      if (fcsLen === 2) content += 256;
    }
    pos += skip;
    const base = out.n;
    const st: State = { reps: [1, 4, 8] };
    try {
      for (;;) {
        need(3);
        const h = src[pos] | (src[pos + 1] << 8) | (src[pos + 2] << 16);
        pos += 3;
        const last = h & 1, type = (h >>> 1) & 3, size = h >>> 3;
        if (type === 0) {
          need(size);
          out.room(size);
          out.a.set(src.subarray(pos, pos + size), out.n);
          out.n += size;
          pos += size;
        } else if (type === 1) {
          need(1);
          out.room(size);
          out.a.fill(src[pos], out.n, out.n + size);
          out.n += size;
          pos += 1;
        } else if (type === 2) {
          if (size > maxBlockOut) throw corrupt();
          need(size);
          block(src, pos, pos + size, st, out, base);
          pos += size;
        } else throw corrupt();
        if (last) break;
      }
      if (content >= 0 && out.n - base !== content) throw corrupt();
    } catch (e) {
      if (named && content < 0 && e !== undefined) {
        const n: any = new Error("ZstdDecompressionError: " + (e as any).message);
        n.code = (e as any).code;
        n.errno = (e as any).errno;
        throw n;
      }
      throw e;
    }
    if (checksum) {
      need(4);
      pos += 4;
    }
  } while (pos < src.length);
  return out.a.slice(0, out.n);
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
