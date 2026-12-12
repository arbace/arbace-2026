// The Encoding standard's TextEncoder, TextDecoder (UTF-8, UTF-16LE, UTF-16BE and windows-1252 with their labels),
// TextEncoderStream and TextDecoderStream; HTML's atob and btoa (forgiving-base64); the Compression standard's
// CompressionStream and DecompressionStream (deflate, deflate-raw, gzip: natives.go's zNew and zPush over Go's compress).

const encodingLabels: Record<string, string> = {};
for (const [name, labels] of [
  ["utf-8", "unicode-1-1-utf-8 unicode11utf8 unicode20utf8 utf-8 utf8 x-unicode20utf8"],
  ["utf-16le", "csunicode iso-10646-ucs-2 ucs-2 unicode unicodefeff utf-16 utf-16le"],
  ["utf-16be", "unicodefffe utf-16be"],
  ["windows-1252", "ansi_x3.4-1968 ascii cp1252 cp819 csisolatin1 ibm819 iso-8859-1 iso-ir-100 iso8859-1 iso88591 iso_8859-1 iso_8859-1:1987 l1 latin1 us-ascii windows-1252 x-cp1252"],
] as [string, string][]) {
  for (const l of labels.split(" ")) encodingLabels[l] = name;
}

const cp1252High = [0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152, 0x8d,
  0x17d, 0x8f, 0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0x9d, 0x17e, 0x178];

function encodingOf(label: any): string | undefined {
  // the Encoding standard strips ASCII whitespace alone (TAB, LF, FF, CR, SPACE), not String.prototype.trim's set
  return encodingLabels[toDOMString(label).replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, "").toLowerCase()];
}

// WebIDL's dictionary conversion of TextDecoder's options: undefined and null are {}, an object (a function, an array) as
// it is, a primitive refused in Node's words and code (ERR_INVALID_ARG_TYPE), as Bun refuses it
function decoderOptions(o: any): any {
  if (o === undefined || o === null) return {};
  if (typeof o === "object" || typeof o === "function") return o;
  let shown: string;
  if (typeof o === "string") shown = "'" + (o.length > 28 ? o.slice(0, 25) + "..." : o) + "'";
  else if (typeof o === "bigint") shown = String(o) + "n";
  else shown = String(o);
  const e: any = new $TypeError("The \"options\" argument must be of type object. Received type " + typeof o + " (" + shown + ")");
  e.code = "ERR_INVALID_ARG_TYPE";
  throw e;
}

class TextEncoder {
  constructor() {
    encoderBrand.add(this);
  }
  get encoding() {
    if (!encoderBrand.has(this)) illegal("TextEncoder");
    return "utf-8";
  }
  encode(input: any = "") {
    if (!encoderBrand.has(this)) illegal("TextEncoder");
    return utf8Encode(toUSVString(input));
  }
  encodeInto(source: any, destination: any) {
    if (!encoderBrand.has(this)) illegal("TextEncoder");
    if (!(destination instanceof $Uint8Array)) throw new $TypeError("Failed to execute 'encodeInto' on 'TextEncoder': parameter 2 is not of type 'Uint8Array'.");
    const s = toUSVString(source);
    let read = 0, written = 0;
    const n = destination.length;
    for (let i = 0; i < s.length; i++) {
      const c = s.codePointAt(i) as number;
      const len = c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
      if (written + len > n) break;
      const b = utf8Encode($String.fromCodePoint(c));
      destination.set(b, written);
      written += len;
      if (c >= 0x10000) {
        i++;
        read += 2;
      } else {
        read++;
      }
    }
    return { read, written };
  }
}
const encoderBrand = new WeakSet<object>();
idlEnumerable(TextEncoder);
setToStringTag(TextEncoder, "TextEncoder");

// a decoder's state: the encoding's own (UTF-8's Utf8State, UTF-16's leftover byte and lead surrogate)
class Utf16State {
  leadByte = -1;
  leadSurrogate = -1;
  be: boolean;
  fatal: boolean;
  constructor(be: boolean, fatal: boolean) {
    this.be = be;
    this.fatal = fatal;
  }
  error(): number {
    if (this.fatal) {
      const e: any = new $TypeError("The encoded data was not valid for encoding utf-16" + (this.be ? "be" : "le"));
      e.code = "ERR_ENCODING_INVALID_ENCODED_DATA";
      throw e;
    }
    return 0xfffd;
  }
  decode(b: Uint8Array, flush: boolean): string {
    const out: number[] = [];
    let s = "";
    for (let i = 0; i < b.length; i++) {
      if (this.leadByte < 0) {
        this.leadByte = b[i];
        continue;
      }
      const unit = this.be ? (this.leadByte << 8) | b[i] : (b[i] << 8) | this.leadByte;
      this.leadByte = -1;
      if (this.leadSurrogate >= 0) {
        const lead = this.leadSurrogate;
        this.leadSurrogate = -1;
        if (unit >= 0xdc00 && unit <= 0xdfff) {
          out.push(lead, unit);
          continue;
        }
        out.push(this.error());
      }
      if (unit >= 0xd800 && unit <= 0xdbff) {
        this.leadSurrogate = unit;
        continue;
      }
      if (unit >= 0xdc00 && unit <= 0xdfff) {
        out.push(this.error());
        continue;
      }
      out.push(unit);
      if (out.length > 4096) {
        s += $String.fromCharCode.apply(null, out);
        out.length = 0;
      }
    }
    if (flush && (this.leadByte >= 0 || this.leadSurrogate >= 0)) {
      this.leadByte = this.leadSurrogate = -1;
      out.push(this.error());
    }
    return s + $String.fromCharCode.apply(null, out);
  }
}

class SingleByteState {
  decode(b: Uint8Array): string {
    let s = "";
    for (let i = 0; i < b.length; i += 4096) {
      const part = Array.from(b.subarray(i, i + 4096), (x) => (x >= 0x80 && x <= 0x9f ? cp1252High[x - 0x80] : x));
      s += $String.fromCharCode.apply(null, part);
    }
    return s;
  }
}

const decoderSlot = new WeakMap<object, any>();

function decoderOf(o: any): any {
  const d = decoderSlot.get(o);
  if (!d) illegal("TextDecoder");
  return d;
}

function newDecoderState(d: any): any {
  if (d.encoding === "utf-8") return new Utf8State(d.fatal);
  if (d.encoding === "windows-1252") return new SingleByteState();
  return new Utf16State(d.encoding === "utf-16be", d.fatal);
}

function decoderDecode(d: any, bytes: Uint8Array, stream: boolean): string {
  if (!d.doNotFlush) {
    d.state = newDecoderState(d);
    d.bomSeen = false;
  }
  d.doNotFlush = stream;
  let s = d.state.decode(bytes, !stream);
  if (!d.ignoreBOM && !d.bomSeen && d.encoding !== "windows-1252") {
    if (s.length > 0) {
      d.bomSeen = true;
      if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
    }
  }
  return s;
}

class TextDecoder {
  constructor(label: any = "utf-8", options: any = undefined) {
    const o = decoderOptions(options);
    const enc = encodingOf(label);
    if (enc === undefined) throw new $RangeError("The \"" + toDOMString(label) + "\" encoding is not supported");
    decoderSlot.set(this, { encoding: enc, fatal: !!o.fatal, ignoreBOM: !!o.ignoreBOM, doNotFlush: false, bomSeen: false, state: undefined });
  }
  get encoding() { return decoderOf(this).encoding; }
  get fatal() { return decoderOf(this).fatal; }
  get ignoreBOM() { return decoderOf(this).ignoreBOM; }
  decode(input: any = undefined, options: any = undefined) {
    const d = decoderOf(this);
    const opts = decoderOptions(options);
    let bytes: Uint8Array;
    if (input === undefined) bytes = new $Uint8Array(0);
    else if (isBufferSource(input)) bytes = bytesView(input);
    else throw new $TypeError("Failed to execute 'decode' on 'TextDecoder': parameter 1 is not of type 'ArrayBuffer' or 'ArrayBufferView'.");
    const stream = !!opts.stream;
    try {
      return decoderDecode(d, bytes, stream);
    } catch (e) {
      d.doNotFlush = false;
      throw e;
    }
  }
}
idlEnumerable(TextDecoder);
setToStringTag(TextDecoder, "TextDecoder");

// HTML's forgiving-base64
const b64chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function btoa(data: any) {
  if (arguments.length === 0) throw new $TypeError("Failed to execute 'btoa': 1 argument required, but only 0 present.");
  const s = toDOMString(data);
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) > 255) throw domException("Failed to execute 'btoa': The string to be encoded contains characters outside of the Latin1 range.", "InvalidCharacterError");
  }
  let out = "";
  for (let i = 0; i < s.length; i += 3) {
    const a = s.charCodeAt(i), b = s.charCodeAt(i + 1), c = s.charCodeAt(i + 2);
    out += b64chars[a >> 2] + b64chars[((a & 3) << 4) | (i + 1 < s.length ? b >> 4 : 0)];
    out += i + 1 < s.length ? b64chars[((b & 15) << 2) | (i + 2 < s.length ? c >> 6 : 0)] : "=";
    out += i + 2 < s.length ? b64chars[c & 63] : "=";
  }
  return out;
}

function atob(data: any) {
  if (arguments.length === 0) throw new $TypeError("Failed to execute 'atob': 1 argument required, but only 0 present.");
  let s = toDOMString(data).replace(/[\t\n\f\r ]/g, "");
  if (s.length % 4 === 0) s = s.replace(/==?$/, "");
  if (s.length % 4 === 1 || /[^A-Za-z0-9+/]/.test(s)) {
    throw domException("Failed to execute 'atob': The string to be decoded is not correctly encoded.", "InvalidCharacterError");
  }
  let out = "", buf = 0, bits = 0;
  for (let i = 0; i < s.length; i++) {
    buf = (buf << 6) | b64chars.indexOf(s[i]);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += $String.fromCharCode((buf >> bits) & 255);
    }
  }
  return out;
}

// the streams' classes: a TransformStream inside, its readable and writable exposed
const encodeStreamSlot = new WeakMap<object, any>();

function genericTransformAccessors(C: any, name: string) {
  $defineProperty(C.prototype, "readable", {
    get(this: any) {
      const s = encodeStreamSlot.get(this);
      if (!s) illegal(name);
      return s.ts.readable.obj;
    },
    enumerable: true, configurable: true,
  });
  $defineProperty(C.prototype, "writable", {
    get(this: any) {
      const s = encodeStreamSlot.get(this);
      if (!s) illegal(name);
      return s.ts.writable.obj;
    },
    enumerable: true, configurable: true,
  });
}

class TextEncoderStream {
  constructor() {
    let pending: number | null = null;
    const ts = createTransformStream((chunk: any) => {
      try {
        let s = toDOMString(chunk);
        if (pending !== null) {
          s = $String.fromCharCode(pending) + s;
          pending = null;
        }
        const last = s.charCodeAt(s.length - 1);
        if (last >= 0xd800 && last <= 0xdbff) {
          pending = last;
          s = s.slice(0, -1);
        }
        if (s.length > 0) transformStreamDefaultControllerEnqueue(ts.controller, utf8Encode(s));
        return resolvedWith(undefined);
      } catch (e) {
        return rejectedWith(e);
      }
    }, () => {
      if (pending !== null) transformStreamDefaultControllerEnqueue(ts.controller, new $Uint8Array([0xef, 0xbf, 0xbd]));
      return resolvedWith(undefined);
    });
    encodeStreamSlot.set(this, { ts });
  }
  get encoding() {
    if (!encodeStreamSlot.has(this)) illegal("TextEncoderStream");
    return "utf-8";
  }
}
genericTransformAccessors(TextEncoderStream, "TextEncoderStream");
idlEnumerable(TextEncoderStream);
setToStringTag(TextEncoderStream, "TextEncoderStream");

class TextDecoderStream {
  constructor(label: any = "utf-8", options: any = undefined) {
    const o = decoderOptions(options);
    const enc = encodingOf(label);
    if (enc === undefined) throw new $RangeError("The \"" + toDOMString(label) + "\" encoding is not supported");
    const d = { encoding: enc, fatal: !!o.fatal, ignoreBOM: !!o.ignoreBOM, doNotFlush: false, bomSeen: false, state: undefined };
    const ts = createTransformStream((chunk: any) => {
      try {
        if (!isBufferSource(chunk)) throw new $TypeError("The chunk is not an ArrayBuffer or an ArrayBufferView");
        const s = decoderDecode(d, bytesView(chunk), true);
        if (s.length > 0) transformStreamDefaultControllerEnqueue(ts.controller, s);
        return resolvedWith(undefined);
      } catch (e) {
        return rejectedWith(e);
      }
    }, () => {
      try {
        const s = decoderDecode(d, new $Uint8Array(0), false);
        if (s.length > 0) transformStreamDefaultControllerEnqueue(ts.controller, s);
        return resolvedWith(undefined);
      } catch (e) {
        return rejectedWith(e);
      }
    });
    encodeStreamSlot.set(this, { ts, d });
  }
  get encoding() {
    const s = encodeStreamSlot.get(this);
    if (!s || !s.d) illegal("TextDecoderStream");
    return s.d.encoding;
  }
  get fatal() {
    const s = encodeStreamSlot.get(this);
    if (!s || !s.d) illegal("TextDecoderStream");
    return s.d.fatal;
  }
  get ignoreBOM() {
    const s = encodeStreamSlot.get(this);
    if (!s || !s.d) illegal("TextDecoderStream");
    return s.d.ignoreBOM;
  }
}
genericTransformAccessors(TextDecoderStream, "TextDecoderStream");
idlEnumerable(TextDecoderStream);
setToStringTag(TextDecoderStream, "TextDecoderStream");

// the natives' {value} or {error: [name, message]}, the error thrown as its DOMException (a TypeError for TypeError)
function nativeResult(r: any): any {
  if (r.error) {
    const [name, msg] = r.error;
    if (name === "TypeError") throw new $TypeError(msg);
    throw domException(msg, name);
  }
  return r.value;
}

function compressionStream(self: any, format: any, compress: boolean, name: string) {
  const f = toDOMString(format);
  const h = nativeResult(native.zNew(f, compress));
  let done = false;
  const ts = createTransformStream((chunk: any) => {
    try {
      if (!isBufferSource(chunk)) throw new $TypeError("The provided value is not of type '(ArrayBuffer or ArrayBufferView)'");
      if (done) throw new $TypeError("Junk found after end of compressed data.");
      const out = nativeResult(native.zPush(h, bytesCopy(chunk), false));
      if (out.length > 0) transformStreamDefaultControllerEnqueue(ts.controller, out);
      return resolvedWith(undefined);
    } catch (e) {
      done = true;
      return rejectedWith(e);
    }
  }, () => {
    try {
      const out = nativeResult(native.zPush(h, new $Uint8Array(0), true));
      if (out.length > 0) transformStreamDefaultControllerEnqueue(ts.controller, out);
      return resolvedWith(undefined);
    } catch (e) {
      return rejectedWith(e);
    }
  });
  encodeStreamSlot.set(self, { ts });
}

class CompressionStream {
  constructor(format: any) {
    if (arguments.length === 0) throw new $TypeError("Failed to construct 'CompressionStream': 1 argument required, but only 0 present.");
    compressionStream(this, format, true, "CompressionStream");
  }
}
genericTransformAccessors(CompressionStream, "CompressionStream");
idlEnumerable(CompressionStream);
setToStringTag(CompressionStream, "CompressionStream");

class DecompressionStream {
  constructor(format: any) {
    if (arguments.length === 0) throw new $TypeError("Failed to construct 'DecompressionStream': 1 argument required, but only 0 present.");
    compressionStream(this, format, false, "DecompressionStream");
  }
}
genericTransformAccessors(DecompressionStream, "DecompressionStream");
idlEnumerable(DecompressionStream);
setToStringTag(DecompressionStream, "DecompressionStream");

exported("TextEncoder", TextEncoder);
exported("TextDecoder", TextDecoder);
exported("TextEncoderStream", TextEncoderStream);
exported("TextDecoderStream", TextDecoderStream);
exported("CompressionStream", CompressionStream);
exported("DecompressionStream", DecompressionStream);
exported("atob", atob);
exported("btoa", btoa);
