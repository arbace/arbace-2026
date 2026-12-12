// node:zlib (doc/js/SPEC.md §17.2's JS10.4) as Node's documentation states it (zlib.md): deflate, inflate, deflateRaw,
// inflateRaw, gzip, gunzip and unzip in their synchronous, callback and promisified forms and as Transform streams
// (createGzip...; the stream gathers its input and compresses at flush, whole), crc32, the constants. The bytes are Go's
// compress/flate's (the native, node_zlib.go): any inflater reads them, but they are not zlib's byte for byte. Brotli and
// zstd are refused by name. Arbace's own, from the documentation.
import zn from "arbace:native/zlib";
import { Buffer } from "node:buffer";
import { Transform } from "node:stream";
import { argType, nodeError } from "arbace:layer/internal/errors";

export const constants = Object.freeze({
  Z_NO_FLUSH: 0, Z_PARTIAL_FLUSH: 1, Z_SYNC_FLUSH: 2, Z_FULL_FLUSH: 3, Z_FINISH: 4, Z_BLOCK: 5, Z_OK: 0,
  Z_STREAM_END: 1, Z_NEED_DICT: 2, Z_ERRNO: -1, Z_STREAM_ERROR: -2, Z_DATA_ERROR: -3, Z_MEM_ERROR: -4, Z_BUF_ERROR: -5,
  Z_VERSION_ERROR: -6, Z_NO_COMPRESSION: 0, Z_BEST_SPEED: 1, Z_BEST_COMPRESSION: 9, Z_DEFAULT_COMPRESSION: -1,
  Z_FILTERED: 1, Z_HUFFMAN_ONLY: 2, Z_RLE: 3, Z_FIXED: 4, Z_DEFAULT_STRATEGY: 0, ZLIB_VERNUM: 4865,
  DEFLATE: 1, INFLATE: 2, GZIP: 3, GUNZIP: 4, DEFLATERAW: 5, INFLATERAW: 6, UNZIP: 7,
  Z_MIN_WINDOWBITS: 8, Z_MAX_WINDOWBITS: 15, Z_DEFAULT_WINDOWBITS: 15, Z_MIN_CHUNK: 64, Z_MAX_CHUNK: Infinity,
  Z_DEFAULT_CHUNK: 16384, Z_MIN_MEMLEVEL: 1, Z_MAX_MEMLEVEL: 9, Z_DEFAULT_MEMLEVEL: 8, Z_MIN_LEVEL: -1, Z_MAX_LEVEL: 9,
  Z_DEFAULT_LEVEL: -1,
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

function refused(name: string): () => never {
  return () => {
    throw nodeError(Error, "ERR_METHOD_NOT_IMPLEMENTED", "The zlib." + name + " method is not implemented (Arbace's Bun layer: brotli and zstd are not provided)");
  };
}
for (const n of ["brotliCompress", "brotliDecompress", "zstdCompress", "zstdDecompress"]) {
  exportsObj[n] = refused(n);
  exportsObj[n + "Sync"] = refused(n + "Sync");
}
for (const n of ["BrotliCompress", "BrotliDecompress", "ZstdCompress", "ZstdDecompress"]) {
  exportsObj[n] = refused(n);
  exportsObj["create" + n] = refused("create" + n);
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
  zstdCompress, zstdCompressSync, zstdDecompress, zstdDecompressSync, codes,
} = exportsObj;
export default exportsObj;
