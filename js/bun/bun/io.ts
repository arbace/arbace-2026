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
// the synthetic allocation limit (JS11.4p; the WHATWG layer's seam, bun:internal-for-testing's hook): text, json and bytes refuse a
// file past it as at the real limits, arrayBuffer does not
const allocationLimit = web.get("$syntheticAllocationLimit");
function checkLimit(bytes: Uint8Array, what: string): Uint8Array {
  if (bytes.length > allocationLimit(undefined)) {
    if (what === "bytes") throw new RangeError("Out of memory");
    const e: any = new Error(what === "json" ? "Cannot parse a JSON string longer than 2147483647 characters" : "Cannot create a string longer than 2147483647 characters");
    e.code = "ERR_STRING_TOO_LONG";
    throw e;
  }
  return bytes;
}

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

// An error the work throws is rejected after an await with its stack taken again there (Bun rejects after its native work, so
// the error's stack holds the awaiting async functions: "at async level2"); the work itself runs at the call.
function rejectAsync(e: any): Promise<never> {
  return (async () => {
    await undefined;
    if (e !== null && typeof e === "object" && typeof (Error as any).captureStackTrace === "function") (Error as any).captureStackTrace(e);
    throw e;
  })();
}

function settle<T>(f: () => T): Promise<T> {
  try {
    return Promise.resolve(f());
  } catch (e) {
    return rejectAsync(e);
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
    // the name a structured clone keeps (JS11.4s): a path's, as Bun's File store serializes it
    get bunName() {
      return rec.kind === "fd" ? undefined : rec.path;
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
  return settle(() => utf8(checkLimit(readWhole(r), "text")));
});
method("json", function (this: any) {
  const r = recOf(this);
  if (r.kind === "fd" && r.fd === 0) return (globalThis as any).Bun.stdin.json();
  return settle(() => {
    let s = utf8(checkLimit(readWhole(r), "json"));
    if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
    // an empty file (or a BOM alone) is no JSON, in Bun's words (bun-file.test.ts)
    if (s === "") throw new SyntaxError("Unexpected end of JSON input");
    return JSON.parse(s);
  });
});
method("bytes", function (this: any) {
  const r = recOf(this);
  if (r.kind === "fd" && r.fd === 0) return (globalThis as any).Bun.stdin.bytes();
  return settle(() => checkLimit(readWhole(r), "bytes"));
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
  const out = new ReadableStreamC({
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
  // the stream is this file's: a body over it keeps the file's type (fetch's bodies, the server's Content-Type)
  $blob.fromStream(out, this);
  return out;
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
  // JS11.4o: options.type, a string, becomes the file's type lowercased (one with a character outside printable ASCII ignored)
  const t = opts !== null && typeof opts === "object" ? opts.type : undefined;
  if (t !== undefined) {
    if (typeof t !== "string") {
      const e: any = new TypeError("Expected options.type to be a string for 'write'.");
      e.code = "ERR_INVALID_ARG_TYPE";
      return Promise.reject(e);
    }
    const n = blobType(t);
    if (n !== undefined) recOf(this).type = n;
  }
  return write(this, data, opts);
});
// blobType: a Blob's type as the File API normalizes it (lowercased), undefined for one with a character outside 0x20-0x7E
function blobType(t: string): string | undefined {
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if (c < 0x20 || c > 0x7e) return undefined;
  }
  return t.toLowerCase();
}
method("slice", function (this: any, begin?: any, end?: any, type?: any) {
  const r = recOf(this);
  if (typeof begin === "string") {
    type = begin;
    begin = undefined;
  } else if (typeof end === "string") {
    type = end;
    end = undefined;
  }
  // JS11.4o: a bound that is not a number is no bound (a symbol, an object, null), as Bun's slice takes it
  if (typeof begin !== "number") begin = undefined;
  if (typeof end !== "number") end = undefined;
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
  return makeFile({ ...r, start: r.start + s, end: e === Infinity ? Infinity : r.start + Math.max(s, e), type: typeof type === "string" ? (blobType(type) ?? "") : r.type });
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

// JS11.4 K2: fetch's body over a BunFile reads the file when the body is read (arbace.bunfile.read): its bytes, an error for what
// it cannot read (a directory, a descriptor not open), null for a standard stream (which the body reads as it does)
Object.defineProperty(BunFileProto, Symbol.for("arbace.bunfile.read"), {
  value: function (this: any) {
    const r = recs.get(this);
    if (!r || (r.kind === "fd" && r.fd >= 0 && r.fd <= 2)) return null;
    return readWhole(r);
  },
  configurable: true,
});

// JS11.4 QB1: Bun.serve's answer from a path's file (the serve glue's bunFileServe): the file open for reading, {size, offset, length
// (the slice held to it), mtime in milliseconds, whole (no slice), read(at, n), close()}; null for what cannot be opened and for a
// directory, false for any other that is no regular file (a FIFO, a device), undefined for a descriptor's file
Object.defineProperty(BunFileProto, Symbol.for("arbace.bunfile.serve"), {
  value: function (this: any) {
    const r = recs.get(this);
    if (!r || r.kind !== "path") return undefined;
    let fd = -1, st: any;
    try {
      st = fs.statSync(r.path);
      if (st.isDirectory()) return null;
      if (!st.isFile()) return false;
      fd = fs.openSync(r.path, "r");
      st = fs.fstatSync(fd);
    } catch {
      if (fd >= 0) fs.closeSync(fd);
      return null;
    }
    const size = st.size;
    const offset = Math.min(r.start, size);
    const length = Math.max(0, Math.min(r.end, size) - offset);
    let open = true;
    return {
      size, offset, length, mtime: st.mtimeMs, whole: r.start === 0 && (r.end === Infinity || r.end === size),
      read(at: number, n: number): Uint8Array {
        const b = new Uint8Array(n);
        let got = 0;
        while (got < n) {
          const k = fs.readSync(fd, b, got, n - got, at + got);
          if (k === 0) return b.subarray(0, got);
          got += k;
        }
        return b;
      },
      close() {
        if (open) fs.closeSync(fd);
        open = false;
      },
    };
  },
  configurable: true,
});

// JS11.4h: Bun.serve's directory routes (docs/runtime/http/routing.mdx, routes: { "/static/*": { dir } }), the serve glue's two
// hooks on the BunFile of the route's directory. dirCheck: the directory must exist (its stat's error, ENOENT, else ENOTDIR).
Object.defineProperty(BunFileProto, Symbol.for("arbace.bunfile.dirCheck"), {
  value: function (this: any) {
    const r = recOf(this);
    if (!fs.statSync(r.path).isDirectory()) throw fileError("ENOTDIR", "open", r.path);
  },
  configurable: true,
});
// dirServe: a GET's or a HEAD's answer from the directory. PATH is the request-target's path as it came (not decoded),
// PREFIX the route's path less its "*" ("/static/"), QUERY the target's query (or ""), OWNS(decoded path) whether the router
// would give that path to this route. A segment that is empty, "." or "..", that encodes "/", "\" or NUL, or that decodes to one
// of those, is a 404: the path served is the one routed. A directory without its trailing slash is a 301 to the slash form (the
// query kept), with one its index.html; a regular file with a trailing slash is a 404, as is a target outside the directory
// once its links are resolved. The answer carries Last-Modified, a weak ETag (W/"SIZE-MTIME" in hex) and Accept-Ranges: bytes;
// If-None-Match (weak comparison) and else If-Modified-Since give a 304 (RFC 9110 §13.1.2, §13.1.3); a single Range "bytes=A-B",
// "A-" or "-N" a 206 or a 416 (§14), If-Range taking the date alone, since a weak tag never matches it (§13.1.5).
Object.defineProperty(BunFileProto, Symbol.for("arbace.bunfile.dirServe"), {
  value: function (this: any, rawPath: string, prefix: string, query: string, method: string, headers: any, owns: (p: string) => boolean) {
    const root = recOf(this).path;
    const answer = (status: number, h?: Record<string, string>, body?: any) => new ResponseC(body === undefined ? null : body, { status, headers: h });
    const notFound = () => answer(404);
    if (method !== "GET" && method !== "HEAD") return answer(405, { allow: "GET, HEAD" });
    const q = query === "" ? "" : "?" + query;
    if (rawPath + "/" === prefix) return answer(301, { location: prefix + q });
    if (!rawPath.startsWith(prefix)) return notFound();
    const rest = rawPath.slice(prefix.length);
    const trailing = rest === "" || rest.endsWith("/");
    const raw = rest === "" ? [] : (trailing ? rest.slice(0, -1) : rest).split("/");
    const segs: string[] = [];
    for (const s of raw) {
      if (s === "" || s === "." || s === ".." || /%(2f|5c|00)/i.test(s)) return notFound();
      let d: string;
      try {
        d = decodeURIComponent(s);
      } catch {
        return notFound();
      }
      if (d === "" || d === "." || d === ".." || /[\/\\\0]/.test(d)) return notFound();
      segs.push(d);
    }
    if (segs.length > 0 && !owns(prefix + segs.join("/") + (trailing ? "/" : ""))) return notFound();
    let full = pathMod.join(root, ...segs);
    let st: any;
    try {
      st = fs.statSync(full);
      const top = fs.realpathSync(root);
      const real = fs.realpathSync(full);
      if (real !== top && !real.startsWith(top.endsWith("/") ? top : top + "/")) return notFound();
      if (st.isDirectory()) {
        if (!trailing) return answer(301, { location: rawPath + "/" + q });
        full = pathMod.join(full, "index.html");
        st = fs.statSync(full);
      } else if (trailing) return notFound();
      if (!st.isFile()) return notFound();
    } catch {
      return notFound();
    }
    const size = st.size;
    const mtime = Math.floor(st.mtimeMs / 1000) * 1000;
    const lastModified = new Date(mtime).toUTCString();
    const etag = 'W/"' + size.toString(16) + "-" + Math.floor(st.mtimeMs).toString(16) + '"';
    const h: Record<string, string> = { "content-type": typeOfPath(full), "last-modified": lastModified, etag, "accept-ranges": "bytes" };
    const inm = headers.get("if-none-match");
    const opaque = (t: string) => t.trim().replace(/^W\//, "");
    if (inm !== null) {
      if (inm.trim() === "*" || inm.split(",").some((t: string) => opaque(t) === opaque(etag))) return answer(304, { "last-modified": lastModified, etag });
    } else {
      const ims = Date.parse(headers.get("if-modified-since") ?? "");
      if (!Number.isNaN(ims) && mtime <= ims) return answer(304, { "last-modified": lastModified, etag });
    }
    let bytes: Uint8Array;
    try {
      bytes = fs.readFileSync(full);
    } catch {
      return notFound();
    }
    const range = headers.get("range");
    const ifRange = headers.get("if-range");
    const rangeOK = ifRange === null || (!/^\s*(W\/)?"/.test(ifRange) && Date.parse(ifRange) === mtime);
    const m = range === null || !rangeOK ? null : /^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$/.exec(range);
    if (m && (m[1] !== "" || m[2] !== "")) {
      let start: number, end: number;
      if (m[1] === "") {
        const n = Number(m[2]);
        start = Math.max(0, size - n);
        end = size - 1;
        if (n === 0) start = size;
      } else {
        start = Number(m[1]);
        end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
        if (m[2] !== "" && Number(m[2]) < start) return answer(200, h, bytes);
      }
      if (start >= size) return answer(416, { "content-range": "bytes */" + size });
      return answer(206, { ...h, "content-range": "bytes " + start + "-" + end + "/" + size }, bytes.slice(start, end + 1));
    }
    return answer(200, h, bytes);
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
  // JS11.4o: a Blob of bytes as the destination is refused first, before the data is looked at, as Bun's is
  if (dest !== null && typeof dest === "object" && !recs.get(dest) && $blob.record(dest)) throw readOnlyBlob();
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
    else rec = { kind: "path", path: toPath(dest), fd: -1, start: 0, end: Infinity, type: "", file: true };
  } catch (e) {
    return Promise.reject(e);
  }
  const createPath = !(options && options.createPath === false);
  const put = (b: Uint8Array) => {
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
  };
  // JS11.4o: bytes at hand (a string, a buffer, a Blob, a file) are written at once, so a read right after the call sees them,
  // as Bun's are; the rest (a body, a stream) when they have arrived
  let now: Uint8Array | undefined;
  try {
    now = bytesAtHand(data);
    if (now !== undefined) return Promise.resolve(put(now));
  } catch (e) {
    return rejectAsync(e);
  }
  return bytesOfInput(data).then(put);
}
function bytesAtHand(data: any): Uint8Array | undefined {
  if (typeof data === "string" || data instanceof ArrayBuffer || ArrayBuffer.isView(data)) return syncBytes(data);
  if (data !== null && typeof data === "object" && (recs.get(data) || $blob.record(data) || Array.isArray(data))) return syncBytes(data);
  return undefined;
}
function syncBytes(data: any): Uint8Array {
  if (typeof data === "string") return Buffer.from(data);
  if (data instanceof ArrayBuffer) return new Uint8Array(data.slice(0));
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
  const r = recs.get(data);
  if (r) return readWhole(r);
  if ($blob.record(data)) return $blob.bytes(data).slice();
  return $blob.bytes(new BlobC(data)).slice();
}
function readOnlyBlob(): any {
  return new TypeError("Cannot write to a Blob backed by bytes, which are always read-only");
}

export const stdout = makeFile({ kind: "fd", path: "", fd: 1, start: 0, end: Infinity, type: "application/octet-stream", file: true });
export const stderr = makeFile({ kind: "fd", path: "", fd: 2, start: 0, end: Infinity, type: "application/octet-stream", file: true });

// isBunFile: v is a BunFile (the hashers refuse one: "File blob cannot be used here")
export function isBunFile(v: any): boolean {
  return v !== null && typeof v === "object" && recs.has(v);
}

export default { file, write, stdout, stderr, isBunFile };
