// node:util (doc/js/SPEC.md §17.2's JS10.4) as Node's documentation states it (util.md): inspect and format
// (internal/inspect), promisify and callbackify, types, isDeepStrictEqual, inherits, deprecate, debuglog, TextEncoder and
// TextDecoder, getSystemErrorName, stripVTControlCharacters, toUSVString, styleText, aborted, parseArgs' common part.
// Arbace's own, from the documentation.
import { inspect, format, formatWithOptions } from "arbace:layer/internal/inspect";
import { deepEqual } from "arbace:layer/internal/compare";
import { argType, validateFunction, validateString, nodeError } from "arbace:layer/internal/errors";
import un from "arbace:native/util";
import bn from "arbace:native/buffer";
import { parseArgs } from "arbace:layer/internal/parse_args";

const kCustomPromisify = Symbol.for("nodejs.util.promisify.custom");

export function promisify(original: any): any {
  validateFunction(original, "original");
  const c = original[kCustomPromisify];
  if (c !== undefined) {
    validateFunction(c, "util.promisify.custom");
    return Object.defineProperty(c, kCustomPromisify, { value: c, enumerable: false, writable: false, configurable: true });
  }
  function fn(this: any, ...args: any[]) {
    return new Promise((resolve, reject) => {
      Reflect.apply(original, this, [...args, (err: any, ...values: any[]) => {
        if (err) return reject(err);
        resolve(values[0]);
      }]);
    });
  }
  Object.setPrototypeOf(fn, Object.getPrototypeOf(original));
  Object.defineProperty(fn, kCustomPromisify, { value: fn, enumerable: false, writable: false, configurable: true });
  return Object.defineProperties(fn, Object.getOwnPropertyDescriptors(original));
}
promisify.custom = kCustomPromisify;

export function callbackify(original: any): any {
  validateFunction(original, "original");
  function fn(this: any, ...args: any[]) {
    const cb = args.pop();
    validateFunction(cb, "last argument");
    Reflect.apply(original, this, args).then(
      (v: any) => Promise.resolve().then(() => cb(null, v)),
      (e: any) => {
        if (!e) {
          const w: any = nodeError(Error, "ERR_FALSY_VALUE_REJECTION", "Promise was rejected with falsy value");
          w.reason = e;
          e = w;
        }
        Promise.resolve().then(() => cb(e));
      },
    );
  }
  Object.defineProperties(fn, Object.getOwnPropertyDescriptors(original));
  return fn;
}

export function inherits(ctor: any, superCtor: any): void {
  if (ctor === undefined || ctor === null) throw argType("ctor", "of type function", ctor);
  if (superCtor === undefined || superCtor === null) throw argType("superCtor", "of type function", superCtor);
  if (superCtor.prototype === undefined) throw argType("superCtor.prototype", "of type object", superCtor.prototype);
  Object.defineProperty(ctor, "super_", { value: superCtor, writable: true, configurable: true });
  Object.setPrototypeOf(ctor.prototype, superCtor.prototype);
}

const warned = new Set<string>();
export function deprecate(fn: any, msg: string, code?: string): any {
  validateFunction(fn, "fn");
  let done = false;
  function deprecated(this: any, ...args: any[]) {
    if (!done && !(code && warned.has(code))) {
      done = true;
      if (code) warned.add(code);
      console.error("[" + (code ? code + "] " : "DeprecationWarning] ") + "DeprecationWarning: " + msg);
    }
    return new.target ? Reflect.construct(fn, args, new.target) : Reflect.apply(fn, this, args);
  }
  Object.setPrototypeOf(deprecated, fn);
  if (fn.prototype) deprecated.prototype = fn.prototype;
  return deprecated;
}

export function debuglog(_section: string, cb?: any): any {
  const f: any = () => {};
  f.enabled = false;
  if (typeof cb === "function") cb(f);
  return f;
}
export const debug = debuglog;

export function isDeepStrictEqual(a: any, b: any): boolean {
  return deepEqual(a, b, true);
}

const tagOf = (v: any) => Object.prototype.toString.call(v).slice(8, -1);
const brand = (C: any, m: string) => (v: any) => {
  if (v === null || typeof v !== "object") return false;
  try {
    C.prototype[m].call(v);
    return true;
  } catch {
    return false;
  }
};
const typedOf = (n: string) => (v: any) => ArrayBuffer.isView(v) && tagOf(v) === n;
const boxed = (C: any) => (v: any) => {
  if (v === null || typeof v !== "object") return false;
  try {
    C.prototype.valueOf.call(v);
    return true;
  } catch {
    return false;
  }
};
const sabLength = Object.getOwnPropertyDescriptor(SharedArrayBuffer.prototype, "byteLength")!.get!;
const abLength = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "byteLength")!.get!;
const taTag = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), Symbol.toStringTag)!.get!;
const getterBrand = (g: any) => (v: any) => {
  if (v === null || typeof v !== "object") return false;
  try {
    g.call(v);
    return true;
  } catch {
    return false;
  }
};

export const types: any = {
  isAnyArrayBuffer: (v: any) => getterBrand(abLength)(v) || getterBrand(sabLength)(v),
  isArrayBuffer: getterBrand(abLength),
  isSharedArrayBuffer: getterBrand(sabLength),
  isArrayBufferView: (v: any) => ArrayBuffer.isView(v),
  isTypedArray: (v: any) => taTag.call(v) !== undefined,
  isUint8Array: typedOf("Uint8Array"), isUint8ClampedArray: typedOf("Uint8ClampedArray"), isUint16Array: typedOf("Uint16Array"),
  isUint32Array: typedOf("Uint32Array"), isInt8Array: typedOf("Int8Array"), isInt16Array: typedOf("Int16Array"),
  isInt32Array: typedOf("Int32Array"), isFloat16Array: typedOf("Float16Array"), isFloat32Array: typedOf("Float32Array"),
  isFloat64Array: typedOf("Float64Array"), isBigInt64Array: typedOf("BigInt64Array"), isBigUint64Array: typedOf("BigUint64Array"),
  isDataView: (v: any) => ArrayBuffer.isView(v) && taTag.call(v) === undefined,
  isDate: brand(Date, "getTime"),
  isRegExp: (v: any) => {
    if (v === null || typeof v !== "object") return false;
    try {
      Object.getOwnPropertyDescriptor(RegExp.prototype, "source")!.get!.call(v);
      return v !== RegExp.prototype;
    } catch {
      return false;
    }
  },
  isMap: brand(Map, "has"), isSet: brand(Set, "has"), isWeakMap: brand(WeakMap, "has"), isWeakSet: brand(WeakSet, "has"),
  isMapIterator: (v: any) => tagOf(v) === "Map Iterator",
  isSetIterator: (v: any) => tagOf(v) === "Set Iterator",
  isPromise: (v: any) => un.promiseState(v) !== undefined,
  isProxy: (v: any) => un.isProxy(v),
  isNativeError: (v: any) => v instanceof Error || tagOf(v) === "Error",
  isAsyncFunction: (v: any) => typeof v === "function" && /^Async(Generator)?Function$/.test(tagOf(v)),
  isGeneratorFunction: (v: any) => typeof v === "function" && /^(Async)?GeneratorFunction$/.test(tagOf(v)),
  isGeneratorObject: (v: any) => un.isGeneratorObject(v),
  isArgumentsObject: (v: any) => un.isArgumentsObject(v),
  isModuleNamespaceObject: (v: any) => un.isModuleNamespaceObject(v),
  isBoxedPrimitive: (v: any) => [Number, String, Boolean, BigInt, Symbol].some((C) => boxed(C)(v)),
  isNumberObject: boxed(Number), isStringObject: boxed(String), isBooleanObject: boxed(Boolean),
  isBigIntObject: boxed(BigInt), isSymbolObject: boxed(Symbol),
  isWeakRef: brand(WeakRef, "deref"),
  isExternal: (_v: any) => false,
  isKeyObject: (_v: any) => false,
  isCryptoKey: (_v: any) => false,
};

// TextEncoder and TextDecoder: the realm's when it has them (the WHATWG classes, JS10.6's), else UTF-8 ones of the layer's.
class LayerTextEncoder {
  get encoding() {
    return "utf-8";
  }
  encode(s = ""): Uint8Array {
    return new Uint8Array(bn.encode(String(s), "utf8"));
  }
  encodeInto(s: string, dest: Uint8Array): any {
    const b = new Uint8Array(bn.encode(String(s), "utf8"));
    let n = Math.min(b.length, dest.length);
    while (n > 0 && n < b.length && (b[n] & 0xc0) === 0x80) n--;
    dest.set(b.subarray(0, n));
    const read = (bn.decode(b.subarray(0, n), "utf8") as string).length;
    return { read, written: n };
  }
}
class LayerTextDecoder {
  #fatal: boolean;
  #bom: boolean;
  constructor(label = "utf-8", opts: any = {}) {
    if (!/^(utf-?8|unicode-1-1-utf-8)$/i.test(String(label).trim())) {
      throw nodeError(RangeError, "ERR_ENCODING_NOT_SUPPORTED", 'The "' + label + '" encoding is not supported');
    }
    this.#fatal = !!opts.fatal;
    this.#bom = !!opts.ignoreBOM;
  }
  get encoding() {
    return "utf-8";
  }
  get fatal() {
    return this.#fatal;
  }
  get ignoreBOM() {
    return this.#bom;
  }
  decode(input?: any): string {
    if (input === undefined) return "";
    const v = ArrayBuffer.isView(input) ? input : new Uint8Array(input);
    if (this.#fatal && !bn.isUtf8(v)) throw nodeError(TypeError, "ERR_ENCODING_INVALID_ENCODED_DATA", "The encoded data was not valid for encoding utf-8");
    let s = bn.decode(v, "utf8") as string;
    if (!this.#bom && s.charCodeAt(0) === 0xfeff) s = s.slice(1);
    return s;
  }
}
export const TextEncoder: any = (globalThis as any).TextEncoder ?? LayerTextEncoder;
export const TextDecoder: any = (globalThis as any).TextDecoder ?? LayerTextDecoder;

const errnoNames: any = {
  "-1": "EPERM", "-2": "ENOENT", "-3": "ESRCH", "-4": "EINTR", "-5": "EIO", "-9": "EBADF", "-11": "EAGAIN", "-12": "ENOMEM",
  "-13": "EACCES", "-17": "EEXIST", "-18": "EXDEV", "-20": "ENOTDIR", "-21": "EISDIR", "-22": "EINVAL", "-24": "EMFILE",
  "-28": "ENOSPC", "-30": "EROFS", "-32": "EPIPE", "-36": "ENAMETOOLONG", "-38": "ENOSYS", "-39": "ENOTEMPTY",
  "-40": "ELOOP", "-98": "EADDRINUSE", "-104": "ECONNRESET", "-110": "ETIMEDOUT", "-111": "ECONNREFUSED",
};
export function getSystemErrorName(n: number): string {
  if (typeof n !== "number") throw argType("err", "of type number", n);
  if (n >= 0 || !Number.isInteger(n)) throw nodeError(RangeError, "ERR_OUT_OF_RANGE", 'The value of "err" is out of range. It must be a negative integer. Received ' + n);
  return errnoNames[String(n)] ?? "Unknown system error " + n;
}
export function getSystemErrorMap(): Map<number, [string, string]> {
  const m = new Map();
  for (const k of Object.keys(errnoNames)) m.set(Number(k), [errnoNames[k], errnoNames[k]]);
  return m;
}

export function stripVTControlCharacters(s: string): string {
  validateString(s, "str");
  return s.replace(/[\u001B\u009B][[\]()#;?]*(?:(?:(?:(?:;[-a-zA-Z\d\/#&.:=?%@~_]+)*|[a-zA-Z\d]+(?:;[-a-zA-Z\d\/#&.:=?%@~_]*)*)?\u0007)|(?:(?:\d{1,4}(?:;\d{0,4})*)?[\dA-PR-TZcf-ntqry=><~]))/g, "");
}

export function toUSVString(s: string): string {
  return String(s).toWellFormed();
}

export function styleText(format: string | string[], text: string): string {
  validateString(text, "text");
  let out = text;
  for (const f of Array.isArray(format) ? format : [format]) {
    const c = (inspect as any).colors[f];
    if (!c) throw nodeError(TypeError, "ERR_INVALID_ARG_VALUE", "The argument 'format' must be one of: " + Object.keys((inspect as any).colors).join(", ") + ". Received " + JSON.stringify(f));
    out = "\x1b[" + c[0] + "m" + out + "\x1b[" + c[1] + "m";
  }
  return out;
}

export function aborted(signal: any, _resource: any): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    signal.addEventListener("abort", () => resolve(), { once: true });
  });
}

export function isArray(v: any): boolean {
  return Array.isArray(v);
}

export { inspect, format, formatWithOptions, parseArgs };

const util: any = {
  inspect, format, formatWithOptions, promisify, callbackify, inherits, deprecate, debuglog, debug, isDeepStrictEqual,
  types, TextEncoder, TextDecoder, getSystemErrorName, getSystemErrorMap, stripVTControlCharacters, toUSVString,
  styleText, aborted, isArray,
  parseArgs,
  isBoolean: (v: any) => typeof v === "boolean", isNull: (v: any) => v === null,
  isNullOrUndefined: (v: any) => v == null, isNumber: (v: any) => typeof v === "number",
  isString: (v: any) => typeof v === "string", isSymbol: (v: any) => typeof v === "symbol",
  isUndefined: (v: any) => v === undefined, isRegExp: types.isRegExp, isObject: (v: any) => v !== null && typeof v === "object",
  isDate: types.isDate, isError: types.isNativeError, isFunction: (v: any) => typeof v === "function",
  isPrimitive: (v: any) => v === null || (typeof v !== "object" && typeof v !== "function"),
};
export default util;
