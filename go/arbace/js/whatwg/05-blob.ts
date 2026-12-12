// The File API's Blob and File (their bytes held whole), and the blob URL store URL.createObjectURL uses.

const blobSlot = new WeakMap<object, any>();

function blobOf(o: any): any {
  const b = blobSlot.get(o);
  if (!b) illegal("Blob");
  return b;
}

function isBlob(v: any): boolean {
  return isObject(v) && blobSlot.has(v);
}

function blobBytes(v: any): Uint8Array {
  return blobOf(v).bytes;
}

function normalizeBlobType(t: any): string {
  const s = toDOMString(t);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c > 0x7e) return "";
  }
  return s.toLowerCase();
}

function blobPartsBytes(parts: any, endings: string): Uint8Array {
  if (parts === undefined) return new $Uint8Array(0);
  if (!isObject(parts) || typeof parts[$Symbol.iterator] !== "function") {
    throw new $TypeError("Failed to construct 'Blob': The provided value cannot be converted to a sequence.");
  }
  const out: Uint8Array[] = [];
  for (const p of parts) {
    if (isBufferSource(p)) out.push(bytesCopy(p));
    else if (isBlob(p)) out.push(blobBytes(p));
    else {
      let s = toUSVString(p);
      if (endings === "native") s = s.replace(/\r\n|\r|\n/g, "\n");
      out.push(utf8Encode(s));
    }
  }
  return concatBytes(out);
}

function newBlob(bytes: Uint8Array, type: string): any {
  const b = Object.create(Blob.prototype);
  blobSlot.set(b, { bytes, type });
  return b;
}

function cloneBlob(v: any): any {
  const b = blobOf(v);
  const out = Object.create(Object.getPrototypeOf(v));
  blobSlot.set(out, { bytes: b.bytes, type: b.type, name: b.name, lastModified: b.lastModified });
  return out;
}

class Blob {
  constructor(blobParts: any = undefined, options: any = undefined) {
    if (options !== undefined && options !== null && !isObject(options)) throw new $TypeError("Failed to construct 'Blob': The provided value is not of type 'BlobPropertyBag'.");
    const o = options || {};
    const endings = o.endings === undefined ? "transparent" : toDOMString(o.endings);
    if (endings !== "transparent" && endings !== "native") throw new $TypeError("Failed to construct 'Blob': The provided value '" + endings + "' is not a valid enum value of type EndingType.");
    blobSlot.set(this, { bytes: blobPartsBytes(blobParts, endings), type: o.type === undefined ? "" : normalizeBlobType(o.type) });
  }
  get size() {
    return blobOf(this).bytes.length;
  }
  get type() {
    return blobOf(this).type;
  }
  slice(start: any = undefined, end: any = undefined, contentType: any = undefined) {
    const b = blobOf(this);
    const n = b.bytes.length;
    const rel = (v: any, d: number) => {
      if (v === undefined) return d;
      let x = Math.trunc(Number(v)) || 0;
      if (x < 0) x = Math.max(n + x, 0);
      return Math.min(x, n);
    };
    const s = rel(start, 0), e = rel(end, n);
    return newBlob(b.bytes.slice(s, Math.max(s, e)), contentType === undefined ? "" : normalizeBlobType(contentType));
  }
  stream() {
    return blobStream(blobOf(this).bytes);
  }
  text() {
    const b = blobSlot.get(this);
    if (!b) return rejectedWith(new $TypeError("Illegal invocation: not a Blob"));
    return resolvedWith(utf8Decode(b.bytes));
  }
  arrayBuffer() {
    const b = blobSlot.get(this);
    if (!b) return rejectedWith(new $TypeError("Illegal invocation: not a Blob"));
    return resolvedWith(b.bytes.slice().buffer);
  }
  bytes() {
    const b = blobSlot.get(this);
    if (!b) return rejectedWith(new $TypeError("Illegal invocation: not a Blob"));
    return resolvedWith(b.bytes.slice());
  }
}
idlEnumerable(Blob);
setToStringTag(Blob, "Blob");

// blobStream: a byte stream of the bytes, a chunk of at most 64 KiB a pull
function blobStream(bytes: Uint8Array): any {
  let off = 0;
  let s: any;
  s = createReadableByteStream(() => undefined, () => {
    const c = s.controller;
    if (off >= bytes.length) {
      readableByteStreamControllerClose(c);
      if (c.pendingPullIntos.length > 0) readableByteStreamControllerRespond(c, 0);
      return resolvedWith(undefined);
    }
    const n = Math.min(65536, bytes.length - off);
    readableByteStreamControllerEnqueue(c, bytes.slice(off, off + n));
    off += n;
    return resolvedWith(undefined);
  }, () => resolvedWith(undefined));
  return s.obj;
}

class File extends Blob {
  constructor(fileBits: any, fileName: any, options: any = undefined) {
    if (arguments.length < 2) throw new $TypeError("Failed to construct 'File': 2 arguments required, but only " + arguments.length + " present.");
    super(fileBits, options);
    const b = blobSlot.get(this);
    b.name = toUSVString(fileName);
    const lm = isObject(options) && options.lastModified !== undefined ? Number(options.lastModified) : Date.now();
    b.lastModified = Number.isFinite(lm) ? Math.trunc(lm) : 0;
  }
  get name() {
    const b = blobOf(this);
    if (b.name === undefined) illegal("File");
    return b.name;
  }
  get lastModified() {
    const b = blobOf(this);
    if (b.name === undefined) illegal("File");
    return b.lastModified;
  }
  get webkitRelativePath() {
    blobOf(this);
    return "";
  }
}
idlEnumerable(File);
setToStringTag(File, "File");

function newFile(bytes: Uint8Array, name: string, type: string, lastModified: number): any {
  const f = Object.create(File.prototype);
  blobSlot.set(f, { bytes, type, name, lastModified });
  return f;
}

// the blob URL store (URL.createObjectURL, revokeObjectURL; fetch of a blob: URL)
const blobURLStore = new Map<string, any>();

exported("Blob", Blob);
exported("File", File);
// The Blob seam a host binds (exports.$blob, JS10.5's Bun.file): define(O, RECORD) makes O a Blob whose record is RECORD
// ({bytes, type}, read through its properties each time: a file's bytes when they are asked), bytes(B) a Blob's bytes,
// record(B) its record (undefined for any other value).
exported("$blob", {
  define(o: any, rec: any) { blobSlot.set(o, rec); },
  bytes(b: any) { return blobBytes(b); },
  record(b: any) { return isObject(b) ? blobSlot.get(b) : undefined; },
});
