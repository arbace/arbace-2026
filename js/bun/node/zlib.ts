// node:zlib (doc/js/SPEC.md §17.2's JS10.4) as Node's documentation states it (zlib.md): deflate, inflate, deflateRaw,
// inflateRaw, gzip, gunzip and unzip in their synchronous, callback and promisified forms and as Transform streams
// (createGzip...; the stream gathers its input and compresses at flush, whole), crc32, the constants. The bytes are Go's
// compress/flate's (the native, node_zlib.go): any inflater reads them, but they are not zlib's byte for byte. Brotli
// and zstd (JS10.13) in their uncompressed forms (internal/brotli.ts, internal/zstd.ts: any decoder reads what they write;
// a compressed stream refused by name). Arbace's own, from the documentation.
import zn from "arbace:native/zlib";
import { Buffer } from "node:buffer";
import { Transform } from "node:stream";
import { argType, nodeError } from "arbace:layer/internal/errors";
import * as brotli from "arbace:layer/internal/brotli";
import * as zstd from "arbace:layer/internal/zstd";

export const constants = Object.freeze({
  Z_NO_FLUSH: 0, Z_PARTIAL_FLUSH: 1, Z_SYNC_FLUSH: 2, Z_FULL_FLUSH: 3, Z_FINISH: 4, Z_BLOCK: 5, Z_OK: 0,
  Z_STREAM_END: 1, Z_NEED_DICT: 2, Z_ERRNO: -1, Z_STREAM_ERROR: -2, Z_DATA_ERROR: -3, Z_MEM_ERROR: -4, Z_BUF_ERROR: -5,
  Z_VERSION_ERROR: -6, Z_NO_COMPRESSION: 0, Z_BEST_SPEED: 1, Z_BEST_COMPRESSION: 9, Z_DEFAULT_COMPRESSION: -1,
  Z_FILTERED: 1, Z_HUFFMAN_ONLY: 2, Z_RLE: 3, Z_FIXED: 4, Z_DEFAULT_STRATEGY: 0, ZLIB_VERNUM: 4865,
  DEFLATE: 1, INFLATE: 2, GZIP: 3, GUNZIP: 4, DEFLATERAW: 5, INFLATERAW: 6, UNZIP: 7,
  Z_MIN_WINDOWBITS: 8, Z_MAX_WINDOWBITS: 15, Z_DEFAULT_WINDOWBITS: 15, Z_MIN_CHUNK: 64, Z_MAX_CHUNK: Infinity,
  Z_DEFAULT_CHUNK: 16384, Z_MIN_MEMLEVEL: 1, Z_MAX_MEMLEVEL: 9, Z_DEFAULT_MEMLEVEL: 8, Z_MIN_LEVEL: -1, Z_MAX_LEVEL: 9,
  Z_DEFAULT_LEVEL: -1,
  BROTLI_OPERATION_PROCESS: 0, BROTLI_OPERATION_FLUSH: 1, BROTLI_OPERATION_FINISH: 2, BROTLI_OPERATION_EMIT_METADATA: 3,
  BROTLI_PARAM_MODE: 0, BROTLI_MODE_GENERIC: 0, BROTLI_MODE_TEXT: 1, BROTLI_MODE_FONT: 2, BROTLI_DEFAULT_MODE: 0,
  BROTLI_PARAM_QUALITY: 1, BROTLI_MIN_QUALITY: 0, BROTLI_MAX_QUALITY: 11, BROTLI_DEFAULT_QUALITY: 11, BROTLI_PARAM_LGWIN: 2,
  BROTLI_MIN_WINDOW_BITS: 10, BROTLI_MAX_WINDOW_BITS: 24, BROTLI_LARGE_MAX_WINDOW_BITS: 30, BROTLI_DEFAULT_WINDOW: 22,
  BROTLI_PARAM_LGBLOCK: 3, BROTLI_MIN_INPUT_BLOCK_BITS: 16, BROTLI_MAX_INPUT_BLOCK_BITS: 24,
  BROTLI_PARAM_DISABLE_LITERAL_CONTEXT_MODELING: 4, BROTLI_PARAM_SIZE_HINT: 5, BROTLI_PARAM_LARGE_WINDOW: 6,
  BROTLI_PARAM_NPOSTFIX: 7, BROTLI_PARAM_NDIRECT: 8, BROTLI_DECODER_RESULT_ERROR: 0, BROTLI_DECODER_RESULT_SUCCESS: 1,
  BROTLI_DECODER_RESULT_NEEDS_MORE_INPUT: 2, BROTLI_DECODER_RESULT_NEEDS_MORE_OUTPUT: 3,
  BROTLI_DECODER_PARAM_DISABLE_RING_BUFFER_REALLOCATION: 0, BROTLI_DECODER_PARAM_LARGE_WINDOW: 1,
  ZSTD_e_continue: 0, ZSTD_e_flush: 1, ZSTD_e_end: 2, ZSTD_c_compressionLevel: 100, ZSTD_c_windowLog: 101,
  ZSTD_c_hashLog: 102, ZSTD_c_chainLog: 103, ZSTD_c_searchLog: 104, ZSTD_c_minMatch: 105, ZSTD_c_targetLength: 106,
  ZSTD_c_strategy: 107, ZSTD_c_contentSizeFlag: 200, ZSTD_c_checksumFlag: 201, ZSTD_c_dictIDFlag: 202, ZSTD_d_windowLogMax: 100,
  ZSTD_CLEVEL_DEFAULT: 3,
});

function input(buf: any): Uint8Array {
  if (typeof buf === "string") return Buffer.from(buf);
  if (buf instanceof ArrayBuffer) return new Uint8Array(buf);
  if (ArrayBuffer.isView(buf)) return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  throw argType("buffer", "of type string or an instance of Buffer, TypedArray, DataView, or ArrayBuffer", buf);
}

function levelOf(opts: any): number {
  const l = opts?.level;
  if (l === undefined) return -1;
  if (typeof l !== "number" || l < -1 || l > 9 || !Number.isInteger(l)) {
    throw nodeError(RangeError, "ERR_OUT_OF_RANGE", 'The value of "options.level" is out of range. It must be >= -1 and <= 9. Received ' + l);
  }
  return l;
}

type Kind = { name: string; op: (b: Uint8Array, opts: any) => any };
const kinds: Record<string, Kind> = {
  deflate: { name: "Deflate", op: (b, o) => zn.deflate(b, "deflate", levelOf(o)) },
  deflateRaw: { name: "DeflateRaw", op: (b, o) => zn.deflate(b, "raw", levelOf(o)) },
  gzip: { name: "Gzip", op: (b, o) => zn.deflate(b, "gzip", levelOf(o)) },
  inflate: { name: "Inflate", op: (b) => zn.inflate(b, "inflate") },
  inflateRaw: { name: "InflateRaw", op: (b) => zn.inflate(b, "raw") },
  gunzip: { name: "Gunzip", op: (b) => zn.inflate(b, "gunzip") },
  unzip: { name: "Unzip", op: (b) => zn.inflate(b, "unzip") },
  brotliCompress: { name: "BrotliCompress", op: (b) => brotli.encodeStored(b) },
  brotliDecompress: { name: "BrotliDecompress", op: (b) => brotli.decode(b) },
  zstdCompress: { name: "ZstdCompress", op: (b) => zstd.encodeRaw(b) },
  zstdDecompress: { name: "ZstdDecompress", op: (b) => zstd.decode(b) },
};

function run(kind: Kind, buf: any, opts: any): any {
  const out = Buffer.from(kind.op(input(buf), opts));
  if (opts?.info) return { buffer: out, engine: {} };
  return out;
}

const exportsObj: any = { constants, codes: {} };
for (const [k, v] of Object.entries(constants)) if (/^Z_/.test(k) && typeof v === "number" && v <= 2 && v >= -6 && !/LEVEL|COMPRESSION|STRATEGY|FLUSH|WINDOW|CHUNK|MEM|FILTERED|HUFFMAN|RLE|FIXED|SPEED|BLOCK|FINISH/.test(k)) {
  exportsObj.codes[k] = v;
  exportsObj.codes[v] = k;
}

for (const [name, kind] of Object.entries(kinds)) {
  exportsObj[name + "Sync"] = (buf: any, opts?: any) => run(kind, buf, opts);
  exportsObj[name] = (buf: any, opts: any, cb?: any) => {
    if (typeof opts === "function") {
      cb = opts;
      opts = {};
    }
    if (typeof cb !== "function") throw argType("callback", "of type function", cb);
    let r: any, err: any = null;
    try {
      r = run(kind, buf, opts);
    } catch (e) {
      err = e;
    }
    (globalThis as any).setImmediate(() => (err ? cb(err) : cb(null, r)));
  };
  const Cls: any = function (this: any, opts?: any) {
    if (!(this instanceof Cls)) return new Cls(opts);
    const chunks: Uint8Array[] = [];
    (Transform as any).call(this, {
      ...opts,
      transform(chunk: any, _enc: any, cb: any) {
        chunks.push(chunk);
        cb();
      },
      flush(cb: any) {
        let r: any;
        try {
          r = Buffer.from(kind.op(Buffer.concat(chunks), opts));
        } catch (e) {
          return cb(e);
        }
        this.bytesWritten = chunks.reduce((n, c) => n + c.length, 0);
        cb(null, r.length ? r : null);
      },
    });
    this.bytesWritten = 0;
    this._level = opts?.level ?? -1;
  };
  Object.setPrototypeOf(Cls.prototype, Transform.prototype);
  Object.setPrototypeOf(Cls, Transform);
  Object.defineProperty(Cls, "name", { value: kind.name });
  Cls.prototype.params = function (_level: number, _strategy: number, cb?: any) {
    if (cb) (globalThis as any).setImmediate(cb);
  };
  Cls.prototype.flush = function (_kind?: any, cb?: any) {
    if (typeof _kind === "function") cb = _kind;
    if (cb) (globalThis as any).setImmediate(cb);
  };
  Cls.prototype.reset = function () {};
  Cls.prototype.close = function (cb?: any) {
    if (cb) this.once("close", cb);
    this.destroy();
  };
  exportsObj[kind.name] = Cls;
  exportsObj["create" + kind.name] = (opts?: any) => new Cls(opts);
}

export function crc32(data: any, value = 0): number {
  return zn.crc32(input(data), value);
}
exportsObj.crc32 = crc32;

export const {
  deflate, deflateSync, deflateRaw, deflateRawSync, gzip, gzipSync, inflate, inflateSync, inflateRaw, inflateRawSync,
  gunzip, gunzipSync, unzip, unzipSync, Deflate, DeflateRaw, Gzip, Inflate, InflateRaw, Gunzip, Unzip, createDeflate,
  createDeflateRaw, createGzip, createInflate, createInflateRaw, createGunzip, createUnzip, brotliCompress,
  brotliCompressSync, brotliDecompress, brotliDecompressSync, createBrotliCompress, createBrotliDecompress,
  zstdCompress, zstdCompressSync, zstdDecompress, zstdDecompressSync, createZstdCompress, createZstdDecompress,
  BrotliCompress, BrotliDecompress, ZstdCompress, ZstdDecompress, codes,
} = exportsObj;
export default exportsObj;
