// Bun's byte sinks and stream readers (doc/js/SPEC.md §17.2's JS10.12), as Bun's documentation states them
// (docs/runtime/streams.mdx's Bun.ArrayBufferSink, docs/runtime/utils.mdx's Bun.readableStreamTo* and
// concatArrayBuffers): Bun.concatArrayBuffers(buffers, maxLength, asUint8Array), Bun.ArrayBufferSink (start, write, flush,
// end, close), Bun.readableStreamToArray, ToBytes, ToArrayBuffer, ToText, ToJSON, ToBlob and ToFormData. Arbace's own, from
// the documentation.
import web from "arbace:native/web";

const BlobC = web.get("Blob");
const ResponseC = web.get("Response");
// a Blob's stream not yet read is taken whole at once (JS11.4o: Bun's ByteBlobLoader, the WHATWG layer's seam), so its readers'
// promises are already settled when they return
const blobStreamBytes = web.get("$blobStreamBytes");
const wholeNow = (s: any): Uint8Array | undefined => (typeof blobStreamBytes === "function" ? blobStreamBytes(s) : undefined);

// a direct stream's pull() is called once by these consumers, the stream ending when its promise resolves (the WHATWG layer's
// directWhole): through a plain reader an async pull() that never closes would be called again for ever
const directWhole = web.get("$directWhole");

const encoder = new TextEncoder();

// bytesOf: a chunk's bytes (a string as UTF-8, a view's own range, a buffer whole); undefined for anything else
function bytesOf(v: any): Uint8Array | undefined {
  if (typeof v === "string") return encoder.encode(v);
  if (v instanceof ArrayBuffer || (typeof SharedArrayBuffer !== "undefined" && v instanceof SharedArrayBuffer)) {
    return v.byteLength === 0 ? new Uint8Array(0) : new Uint8Array(v);
  }
  if (ArrayBuffer.isView(v)) return v.byteLength === 0 ? new Uint8Array(0) : new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  return undefined;
}

function join(parts: Uint8Array[], max = Infinity): Uint8Array {
  let n = 0;
  for (const p of parts) n += p.byteLength;
  if (n > max) n = Math.max(0, Math.floor(max));
  const out = new Uint8Array(n);
  let off = 0;
  for (const p of parts) {
    if (off >= n) break;
    const take = Math.min(p.byteLength, n - off);
    out.set(take === p.byteLength ? p : p.subarray(0, take), off);
    off += take;
  }
  return out;
}

export function concatArrayBuffers(buffers: any, maxLength?: any, asUint8Array?: any): any {
  if (buffers === null || typeof buffers !== "object" || typeof buffers[Symbol.iterator] !== "function") {
    throw new TypeError("Expected an array of ArrayBuffer or TypedArray");
  }
  const parts: Uint8Array[] = [];
  for (const b of buffers) {
    const u = typeof b === "string" ? undefined : bytesOf(b);
    if (u === undefined) throw new TypeError("Expected an array of ArrayBuffer or TypedArray");
    parts.push(u);
  }
  const max = maxLength === undefined || maxLength === null ? Infinity : Number(maxLength);
  const out = join(parts, Number.isNaN(max) ? Infinity : max);
  return asUint8Array ? out : out.buffer;
}

// ArrayBufferSink

const closedError = () => {
  const e: any = new TypeError("Sink has already been closed");
  e.code = "ERR_INVALID_STATE";
  return e;
};

export class ArrayBufferSink {
  #parts: Uint8Array[] = [];
  #closed = false;
  #asUint8Array = false;
  #stream = false;
  #written = 0;

  start(options?: any): void {
    if (this.#closed) throw closedError();
    this.#parts = [];
    this.#written = 0;
    if (options !== undefined && options !== null && typeof options === "object") {
      // each option read once, in Bun's order; a getter that closes the sink is seen after it ran
      const hwm = options.highWaterMark;
      if (this.#closed) throw closedError();
      void hwm;
      const asU8 = options.asUint8Array;
      if (this.#closed) throw closedError();
      const stream = options.stream;
      if (this.#closed) throw closedError();
      this.#asUint8Array = !!asU8;
      this.#stream = !!stream;
    }
  }

  write(chunk: any): number {
    if (this.#closed) throw closedError();
    let u = bytesOf(chunk);
    if (u === undefined) {
      if (chunk !== null && typeof chunk === "object") {
        const s = String(chunk);
        if (this.#closed) throw closedError();
        u = encoder.encode(s);
      } else throw new TypeError("write() expects a string, ArrayBufferView, or ArrayBuffer");
    } else if (typeof chunk !== "string") u = u.slice();
    this.#parts.push(u);
    this.#written += u.byteLength;
    return u.byteLength;
  }

  flush(): any {
    if (this.#closed) throw closedError();
    if (!this.#stream) {
      const n = this.#written;
      this.#written = 0;
      return n;
    }
    const out = join(this.#parts);
    this.#parts = [];
    this.#written = 0;
    return this.#asUint8Array ? out : out.buffer;
  }

  end(): any {
    if (this.#closed) throw closedError();
    const out = join(this.#parts);
    this.#parts = [];
    this.#written = 0;
    this.#closed = true;
    return this.#asUint8Array ? out : out.buffer;
  }

  close(): undefined {
    this.#closed = true;
    this.#parts = [];
    return undefined;
  }
}

// readableStreamTo*

function isStream(s: any): boolean {
  return s !== null && typeof s === "object" && typeof s.getReader === "function";
}

function needStream(s: any): void {
  if (!isStream(s)) {
    const e: any = new TypeError('The "stream" argument must be an instance of ReadableStream');
    e.code = "ERR_INVALID_ARG_TYPE";
    throw e;
  }
}

export async function readableStreamToArray(stream: any): Promise<any[]> {
  needStream(stream);
  const reader = stream.getReader();
  if (typeof directWhole === "function") directWhole(stream);
  const out: any[] = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      out.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {}
  }
  return out;
}

async function allBytes(stream: any): Promise<Uint8Array> {
  const chunks = await readableStreamToArray(stream);
  const parts: Uint8Array[] = [];
  for (const c of chunks) {
    const u = bytesOf(c);
    if (u === undefined) throw new TypeError("ReadableStream chunk is not a string, ArrayBuffer, or ArrayBufferView");
    parts.push(u);
  }
  return join(parts);
}

export async function readableStreamToBytes(stream: any): Promise<Uint8Array> {
  needStream(stream);
  const w = wholeNow(stream);
  if (w !== undefined) return w;
  return allBytes(stream);
}

export async function readableStreamToArrayBuffer(stream: any): Promise<ArrayBuffer> {
  needStream(stream);
  const w = wholeNow(stream);
  if (w !== undefined) return w.buffer as ArrayBuffer;
  return (await allBytes(stream)).buffer as ArrayBuffer;
}

// the text of a stream's chunks as Bun gives it: the byte runs decoded by one UTF-8 decoder (its BOM at the start alone),
// each string chunk kept as it is but one leading U+FEFF (JS10.16)
async function allText(stream: any): Promise<string> {
  const chunks = await readableStreamToArray(stream);
  const dec = new TextDecoder();
  let out = "";
  for (const c of chunks) {
    if (typeof c === "string") {
      out += c.charCodeAt(0) === 0xfeff ? c.slice(1) : c;
      continue;
    }
    const u = bytesOf(c);
    if (u === undefined) throw new TypeError("ReadableStream chunk is not a string, ArrayBuffer, or ArrayBufferView");
    out += dec.decode(u, { stream: true });
  }
  return out + dec.decode();
}

export async function readableStreamToText(stream: any): Promise<string> {
  needStream(stream);
  const w = wholeNow(stream);
  if (w !== undefined) return new TextDecoder().decode(w);
  return allText(stream);
}

export async function readableStreamToJSON(stream: any): Promise<any> {
  needStream(stream);
  return JSON.parse(new TextDecoder().decode(await allBytes(stream)));
}

export async function readableStreamToBlob(stream: any): Promise<any> {
  needStream(stream);
  const w = wholeNow(stream);
  if (w !== undefined) return new BlobC([w]);
  return new BlobC([await allBytes(stream)]);
}

export async function readableStreamToFormData(stream: any, boundary?: any): Promise<any> {
  needStream(stream);
  const bytes = await allBytes(stream);
  let type = "application/x-www-form-urlencoded";
  if (boundary !== undefined) {
    const b = ArrayBuffer.isView(boundary) ? new TextDecoder().decode(boundary) : String(boundary);
    type = "multipart/form-data; boundary=" + b;
  }
  return new ResponseC(bytes, { headers: { "content-type": type } }).formData();
}

export default {
  concatArrayBuffers,
  ArrayBufferSink,
  readableStreamToArray,
  readableStreamToBytes,
  readableStreamToArrayBuffer,
  readableStreamToText,
  readableStreamToJSON,
  readableStreamToBlob,
  readableStreamToFormData,
};
