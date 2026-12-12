// Bun.file, Bun.write and the standard streams Bun.stdout and Bun.stderr (doc/js/SPEC.md §17.2's JS10.5; Bun.stdin is JS10.9's), as Bun's
// documentation states them (docs/runtime/file-io.mdx): a BunFile is a Blob (JS10.6's, through its seam $blob) whose bytes are
// the file's when they are asked, with text, json, bytes, arrayBuffer, stream, exists, size, type, name, lastModified, slice,
// stat, writer (a FileSink) and delete; Bun.write takes a path, a URL, a file descriptor or a BunFile, and a string, a buffer,
// a Blob, a BunFile, a Response or a Request, makes the destination's directories, and resolves to the bytes written. The file
// system is node:fs's over the mounts (JS10.4): a path outside them is refused, a write to a read-only mount is EROFS.
// Arbace's own, from the documentation.
import * as fs from "node:fs";
import * as pathMod from "node:path";
import { Buffer } from "node:buffer";
import web from "arbace:native/web";
import io from "arbace:native/bunio";

const $blob = web.get("$blob");
const BlobC = web.get("Blob");
const ResponseC = web.get("Response");
const RequestC = web.get("Request");
const ReadableStreamC = web.get("ReadableStream");

// the types by extension (a text type with its charset, as Bun gives them)
const mimeTypes: Record<string, string> = {
  txt: "text/plain;charset=utf-8", text: "text/plain;charset=utf-8", html: "text/html;charset=utf-8",
  htm: "text/html;charset=utf-8", css: "text/css;charset=utf-8", csv: "text/csv;charset=utf-8",
  md: "text/markdown;charset=utf-8", markdown: "text/markdown;charset=utf-8", xml: "text/xml;charset=utf-8",
  js: "text/javascript;charset=utf-8", mjs: "text/javascript;charset=utf-8", cjs: "text/javascript;charset=utf-8",
  jsx: "text/javascript;charset=utf-8", ts: "text/javascript;charset=utf-8", mts: "text/javascript;charset=utf-8",
  cts: "text/javascript;charset=utf-8", tsx: "text/javascript;charset=utf-8",
  json: "application/json;charset=utf-8", map: "application/json;charset=utf-8", toml: "application/toml",
  yaml: "text/yaml;charset=utf-8", yml: "text/yaml;charset=utf-8", wasm: "application/wasm", pdf: "application/pdf",
  zip: "application/zip", gz: "application/gzip", tar: "application/x-tar", png: "image/png", jpg: "image/jpeg",
  jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", ico: "image/vnd.microsoft.icon",
  avif: "image/avif", bmp: "image/bmp", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", mp4: "video/mp4",
  webm: "video/webm", woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf", sh: "application/x-sh",
};

function typeOfPath(p: string): string {
  const base = p.slice(p.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  if (dot <= 0 && !(dot === 0 && base.length > 1)) return "application/octet-stream";
  return mimeTypes[base.slice(dot + 1).toLowerCase()] ?? "application/octet-stream";
}

function fileError(code: string, syscall: string, path: string): any {
  const messages: Record<string, string> = {
    ENOENT: "no such file or directory", EISDIR: "illegal operation on a directory", EACCES: "permission denied",
    EROFS: "read-only file system", ENOTDIR: "not a directory",
  };
  const e: any = new Error(code + ": " + (messages[code] ?? code) + ", " + syscall + " '" + path + "'");
  e.code = code;
  e.errno = -({ ENOENT: 2, EISDIR: 21, EACCES: 13, EROFS: 30, ENOTDIR: 20 } as any)[code] || -1;
  e.syscall = syscall;
  e.path = path;
  return e;
}

// toPath is a path given as a string, a file: URL or the bytes of a path (copied), resolved against the working directory
function toPath(p: any): string {
  if (typeof p === "string") {
    if (p.includes("\0")) {
      const e: any = new TypeError(
        "The argument 'path' must be a string, Uint8Array, or URL without null bytes. Received " + JSON.stringify(p),
      );
      e.code = "ERR_INVALID_ARG_VALUE";
      throw e;
    }
    return pathMod.resolve(p);
  }
  if (p instanceof URL || (p !== null && typeof p === "object" && typeof p.href === "string" && p.protocol === "file:")) {
    return decodeURIComponent(new URL(p.href).pathname);
  }
  if (ArrayBuffer.isView(p) || p instanceof ArrayBuffer) return pathMod.resolve(Buffer.from(p as any).toString());
  if (p !== null && typeof p === "object" && typeof (p as any).toString === "function") return pathMod.resolve(String(p));
  throw new TypeError("Expected path to be a string or URL");
}

type Rec = { kind: "path" | "fd"; path: string; fd: number; start: number; end: number; type: string; file: true; lastModified?: number };

// readWhole: the bytes of r's file (the standard input's are read through Bun.stdin, asynchronously: none here)
function readWhole(r: Rec): Uint8Array {
  let b: Uint8Array;
  if (r.kind === "fd") {
    if (r.fd === 0) b = new Uint8Array(0);
    else if (r.fd === 1 || r.fd === 2) b = new Uint8Array(0);
    else b = fs.readFileSync(r.fd);
  } else {
    let st: any;
    try {
      st = fs.statSync(r.path);
    } catch (e) {
      throw e;
    }
    if (st.isDirectory()) throw fileError("EISDIR", "read", r.path);
    b = fs.readFileSync(r.path);
  }
  const n = b.length;
  const s = Math.min(r.start, n);
  const e = r.end === Infinity ? n : Math.min(r.end, n);
  return new Uint8Array(b.buffer, b.byteOffset + s, Math.max(0, e - s)).slice();
}

function sizeOf(r: Rec): number {
  if (r.kind === "fd") return r.fd === 0 ? (globalThis as any).Bun.stdin.size : 0;
  let n = 0;
  try {
    const st = fs.statSync(r.path);
    if (st.isDirectory()) return 0;
    n = st.size;
  } catch {
    return 0;
  }
  const s = Math.min(r.start, n);
  const e = r.end === Infinity ? n : Math.min(r.end, n);
  return Math.max(0, e - s);
}

const recs = new WeakMap<object, Rec>();

function recOf(o: any): Rec {
  const r = recs.get(o);
  if (!r) throw new TypeError("Expected a BunFile");
  return r;
}

function settle<T>(f: () => T): Promise<T> {
  try {
    return Promise.resolve(f());
  } catch (e) {
    return Promise.reject(e);
  }
}

function utf8(b: Uint8Array): string {
  return new TextDecoder().decode(b);
}

class FileSink {
  #rec: Rec;
  #fd = -1;
  #parts: Uint8Array[] = [];
  #pending = 0;
  #hwm: number;
  #closed = false;
  constructor(rec: Rec, opts: any) {
    this.#rec = rec;
    this.#hwm = opts && typeof opts.highWaterMark === "number" ? opts.highWaterMark : 64 * 1024;
  }
  #open() {
    if (this.#fd >= 0 || this.#rec.kind === "fd") return;
    fs.mkdirSync(pathMod.dirname(this.#rec.path), { recursive: true });
    this.#fd = fs.openSync(this.#rec.path, "w");
  }
  write(chunk: any): number {
    if (this.#closed) throw new Error("FileSink is closed");
    const b = typeof chunk === "string" ? Buffer.from(chunk) : chunk instanceof ArrayBuffer ? new Uint8Array(chunk.slice(0)) : ArrayBuffer.isView(chunk) ? new Uint8Array(chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + chunk.byteLength)) : null;
    if (b === null) throw new TypeError("write() expects a string, ArrayBufferView, or ArrayBuffer");
    this.#open();
    this.#parts.push(b);
    this.#pending += b.length;
    if (this.#pending >= this.#hwm) this.flush();
    return b.length;
  }
  flush(): number {
    const n = this.#pending;
    if (n === 0) return 0;
    const all = Buffer.concat(this.#parts);
    this.#parts = [];
    this.#pending = 0;
    if (this.#rec.kind === "fd") {
      if (this.#rec.fd === 1 || this.#rec.fd === 2) io.write(this.#rec.fd, all);
      else fs.writeSync(this.#rec.fd, all);
    } else {
      this.#open();
      fs.writeSync(this.#fd, all);
    }
    return n;
  }
  end(error?: any): number {
    if (this.#closed) return 0;
    if (this.#fd < 0 && this.#rec.kind === "path") this.#open();
    const n = this.flush();
    this.#closed = true;
    if (this.#fd >= 0) fs.closeSync(this.#fd);
    this.#fd = -1;
    return n;
  }
  start(opts?: any): void {
    if (opts && typeof opts.highWaterMark === "number") this.#hwm = opts.highWaterMark;
  }
  ref(): void {}
  unref(): void {}
  get [Symbol.toStringTag]() {
    return "FileSink";
  }
}

const BunFileProto: any = Object.create(BlobC.prototype);

function method(name: string, fn: Function) {
  Object.defineProperty(fn, "name", { value: name });
  Object.defineProperty(BunFileProto, name, { value: fn, writable: true, enumerable: false, configurable: true });
}

function getter(name: string, fn: Function) {
  Object.defineProperty(BunFileProto, name, { get: fn as any, enumerable: false, configurable: true });
}

function makeFile(rec: Rec): any {
  const o = Object.create(BunFileProto);
  recs.set(o, rec);
  $blob.define(o, {
    get bytes() {
      try {
        return readWhole(rec);
      } catch {
        return new Uint8Array(0);
      }
    },
    get type() {
      return rec.type;
    },
    file: true,
  });
  return o;
}

getter("size", function (this: any) {
  return sizeOf(recOf(this));
});
getter("type", function (this: any) {
  return recOf(this).type;
});
getter("name", function (this: any) {
  const r = recOf(this);
  return r.kind === "fd" ? r.fd : r.path;
});
getter("lastModified", function (this: any) {
  const r = recOf(this);
  if (r.kind === "fd") return 0;
  try {
    return Math.trunc(fs.statSync(r.path).mtimeMs);
  } catch {
    return 0;
  }
});
method("text", function (this: any) {
  const r = recOf(this);
  if (r.kind === "fd" && r.fd === 0) return (globalThis as any).Bun.stdin.text();
  return settle(() => utf8(readWhole(r)));
});
method("json", function (this: any) {
  const r = recOf(this);
  if (r.kind === "fd" && r.fd === 0) return (globalThis as any).Bun.stdin.json();
  return settle(() => {
    let s = utf8(readWhole(r));
    if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
    return JSON.parse(s);
  });
});
method("bytes", function (this: any) {
  const r = recOf(this);
  if (r.kind === "fd" && r.fd === 0) return (globalThis as any).Bun.stdin.bytes();
  return settle(() => readWhole(r));
});
method("arrayBuffer", function (this: any) {
  const r = recOf(this);
  if (r.kind === "fd" && r.fd === 0) return (globalThis as any).Bun.stdin.arrayBuffer();
  return settle(() => readWhole(r).buffer);
});
method("stream", function (this: any) {
  const r = recOf(this);
  if (r.kind === "fd" && r.fd === 0) return (globalThis as any).Bun.stdin.stream();
  let bytes: Uint8Array | null = null;
  let off = 0;
  return new ReadableStreamC({
    type: "bytes",
    pull(c: any) {
      if (bytes === null) bytes = readWhole(r);
      if (off >= bytes.length) {
        c.close();
        return;
      }
      const n = Math.min(65536, bytes.length - off);
      c.enqueue(bytes.slice(off, off + n));
      off += n;
    },
  });
});
method("exists", function (this: any) {
  const r = recOf(this);
  return settle(() => {
    if (r.kind === "fd") return true;
    try {
      return !fs.statSync(r.path).isDirectory();
    } catch {
      return false;
    }
  });
});
method("stat", function (this: any) {
  const r = recOf(this);
  return settle(() => (r.kind === "fd" ? fs.fstatSync(r.fd) : fs.statSync(r.path)));
});
method("delete", function (this: any) {
  const r = recOf(this);
  return settle(() => {
    if (r.kind === "fd") throw new TypeError("Cannot delete a file descriptor");
    fs.unlinkSync(r.path);
    return undefined;
  });
});
method("unlink", BunFileProto.delete);
method("writer", function (this: any, opts?: any) {
  return new FileSink(recOf(this), opts);
});
method("write", function (this: any, data: any, opts?: any) {
  return write(this, data, opts);
});
method("slice", function (this: any, begin?: any, end?: any, type?: any) {
  const r = recOf(this);
  if (typeof begin === "string") {
    type = begin;
    begin = undefined;
  } else if (typeof end === "string") {
    type = end;
    end = undefined;
  }
  const len = r.end === Infinity ? Infinity : r.end - r.start;
  const rel = (v: any, d: number) => {
    if (v === undefined) return d;
    let x = Math.trunc(Number(v)) || 0;
    if (x < 0) {
      if (len === Infinity) {
        const n = sizeOf({ ...r, start: 0, end: Infinity });
        x = Math.max(n - r.start + x, 0);
      } else x = Math.max(len + x, 0);
    }
    return Math.min(x, len);
  };
  const s = rel(begin, 0);
  const e = rel(end, len);
  return makeFile({ ...r, start: r.start + s, end: e === Infinity ? Infinity : r.start + Math.max(s, e), type: typeof type === "string" ? type : r.type });
});
Object.defineProperty(BunFileProto, Symbol.toStringTag, { value: "Blob", configurable: true });
// JS10.15: fetch's check of a BunFile body (the serve glue's bunFileCheck): the ENOENT a missing file's open gives, else null,
// so that fetch rejects before the request and the network, as Bun's does
Object.defineProperty(BunFileProto, Symbol.for("arbace.bunfile.check"), {
  value: function (this: any) {
    const r = recs.get(this);
    if (!r || r.kind !== "path") return null;
    try {
      fs.statSync(r.path);
      return null;
    } catch (e: any) {
      return e && e.code === "ENOENT" ? fileError("ENOENT", "open", r.path) : null;
    }
  },
  configurable: true,
});

export function file(path: any, options?: any): any {
  if (arguments.length === 0) throw new TypeError("Expected file path string or file descriptor");
  if (path !== null && typeof path === "object" && recs.has(path)) path = recs.get(path)!.kind === "fd" ? recs.get(path)!.fd : recs.get(path)!.path;
  let rec: Rec;
  if (typeof path === "number") {
    rec = { kind: "fd", path: "", fd: path, start: 0, end: Infinity, type: "application/octet-stream", file: true };
  } else {
    const p = toPath(path);
    rec = { kind: "path", path: p, fd: -1, start: 0, end: Infinity, type: typeOfPath(p), file: true };
  }
  if (options && options.type !== undefined) rec.type = String(options.type);
  return makeFile(rec);
}

async function bytesOfInput(data: any): Promise<Uint8Array> {
  if (typeof data === "string") return Buffer.from(data);
  if (data instanceof ArrayBuffer || (typeof SharedArrayBuffer !== "undefined" && data instanceof SharedArrayBuffer)) return new Uint8Array(data.slice(0));
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
  if (data !== null && typeof data === "object") {
    const r = recs.get(data);
    if (r) return readWhole(r);
    if ($blob.record(data)) return $blob.bytes(data).slice();
    if (data instanceof ResponseC || data instanceof RequestC) return new Uint8Array(await data.arrayBuffer());
    // a ReadableStream (JS11.4d): its bytes as a body'"'"'s, its error (a Bun.file stream'"'"'s ENOENT) the write'"'"'s
    if (data instanceof ReadableStreamC) return new Uint8Array(await new ResponseC(data).arrayBuffer());
    if (Array.isArray(data)) return $blob.bytes(new BlobC(data)).slice();
  }
  if (data === undefined || data === null) throw new TypeError("Bun.write(pathOrFdOrBlob, blob) expects a Blob-y thing to write");
  return Buffer.from(String(data));
}

export function write(dest: any, data: any, options?: any): Promise<number> {
  // the arguments' count is checked before any promise (Blob.rs's write_file: the destination, then the data, each a
  // TypeError thrown, ERR_INVALID_ARG_TYPE)
  if (arguments.length < 2) {
    const e: any = new TypeError(arguments.length === 0
      ? 'The "destination" argument must be of type path, file descriptor, or Blob. Received undefined'
      : "Bun.write(pathOrFdOrBlob, blob) expects a Blob-y thing to write");
    e.code = "ERR_INVALID_ARG_TYPE";
    throw e;
  }
  let rec: Rec;
  try {
    const r = dest !== null && typeof dest === "object" ? recs.get(dest) : undefined;
    if (r) rec = r;
    else if (typeof dest === "number") rec = { kind: "fd", path: "", fd: dest, start: 0, end: Infinity, type: "", file: true };
    else if (dest !== null && typeof dest === "object" && $blob.record(dest)) throw new TypeError("Cannot write to a Blob");
    else rec = { kind: "path", path: toPath(dest), fd: -1, start: 0, end: Infinity, type: "", file: true };
  } catch (e) {
    return Promise.reject(e);
  }
  const createPath = !(options && options.createPath === false);
  return bytesOfInput(data).then(b => {
    if (rec.kind === "fd") {
      if (rec.fd === 1 || rec.fd === 2) io.write(rec.fd, b);
      else fs.writeSync(rec.fd, b);
      return b.length;
    }
    if (createPath) {
      const dir = pathMod.dirname(rec.path);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    } else if (!fs.existsSync(pathMod.dirname(rec.path))) {
      throw fileError("ENOENT", "open", rec.path);
    }
    fs.writeFileSync(rec.path, b, options && options.mode !== undefined ? { mode: options.mode } : undefined);
    return b.length;
  });
}

export const stdout = makeFile({ kind: "fd", path: "", fd: 1, start: 0, end: Infinity, type: "application/octet-stream", file: true });
export const stderr = makeFile({ kind: "fd", path: "", fd: 2, start: 0, end: Infinity, type: "application/octet-stream", file: true });

// isBunFile: v is a BunFile (the hashers refuse one: "File blob cannot be used here")
export function isBunFile(v: any): boolean {
  return v !== null && typeof v === "object" && recs.has(v);
}

export default { file, write, stdout, stderr, isBunFile };
