// node:crypto (doc/js/SPEC.md §17.2's JS10.4) as Node's documentation states it (crypto.md): createHash (with copy and
// SHAKE's outputLength) and hash, createHmac, randomBytes, randomFill(Sync), randomInt, randomUUID, getRandomValues,
// pbkdf2(Sync), hkdf(Sync), timingSafeEqual, createCipheriv and createDecipheriv for AES (ECB, CBC, CTR, CFB, OFB, GCM;
// auto padding, AAD and the tag), getHashes, getCiphers, constants. The work is Go's crypto (the native, node_crypto.go).
// crypto.subtle and webcrypto are JS10.6's objects; the asymmetric keys, signatures, Diffie-Hellman and scrypt are not
// provided: each is refused by name. Arbace's own, from the documentation.
import cn from "arbace:native/crypto";
import web from "arbace:native/web";
import hn from "arbace:native/bunhash";
import { Buffer } from "node:buffer";
import { StringDecoder } from "node:string_decoder";
import { Transform } from "node:stream";
import { argType, argValue, nodeError, outOfRange, validateFunction } from "arbace:layer/internal/errors";
import { normalizeEncoding } from "arbace:layer/internal/encoding";
import { X509Certificate as X509 } from "arbace:layer/internal/x509";

const g: any = globalThis;

// secretOf holds each secret KeyObject's bytes (JS11.4a), which bytes() takes wherever a key is accepted.
const secretOf = new WeakMap<object, Uint8Array>();

function bytes(data: any, enc?: any, name = "data"): Uint8Array {
  if (typeof data === "string") return Buffer.from(data, enc === "buffer" ? "utf8" : enc ?? "utf8");
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const secret = data !== null && typeof data === "object" ? secretOf.get(data) : undefined;
  if (secret !== undefined) return secret;
  throw argType(name, "of type string or an instance of ArrayBuffer, Buffer, TypedArray, or DataView", data);
}

function out(b: ArrayBuffer | Uint8Array, enc?: any): any {
  const buf = Buffer.from(b instanceof ArrayBuffer ? b : b.buffer, b instanceof ArrayBuffer ? 0 : b.byteOffset, b.byteLength);
  if (enc === undefined || enc === "buffer") return buf;
  if (normalizeEncoding(enc) === undefined) throw nodeError(TypeError, "ERR_UNKNOWN_ENCODING", "Unknown encoding: " + enc);
  return buf.toString(enc);
}

function concat(parts: Uint8Array[]): Uint8Array {
  return Buffer.concat(parts);
}

// digestName is a hash name as Bun's createHash takes it (JS10.13), its canonical name: the SHAKEs' hyphened spellings,
// rmd160 for ripemd160, the RSA- forms of SHA-1 and SHA-2 for their digest; the digests of Bun.CryptoHasher beyond Go's
// (ripemd160, blake2b512, blake2s256: the natives bunhash) and md5-sha1 (MD5's digest then SHA-1's, TLS 1.1's); and
// undefined for the names Bun refuses (BoringSSL's table): the WithRSAEncryption and id-rsassa forms, the RSA- forms of
// MD5, SHA-3 and SHA-512/t, ssl3-md5 and ssl3-sha1.
const bunOnly = new Set(["ripemd160", "blake2b512", "blake2s256", "md5-sha1", "md4"]);
function digestName(alg: string): string | undefined {
  let n = alg.toLowerCase();
  const shake = /^shake-?(128|256)$/.exec(n);
  if (shake) return "shake" + shake[1];
  if (n === "rmd160") n = "ripemd160";
  if (n === "sha128") n = "sha1";
  n = n.replace(/^sha-?512[_/]?(224|256)$/, "sha512-$1");
  if (/withrsa(encryption)?$|^id-rsassa|^ssl3-/.test(n)) return undefined;
  if (n.startsWith("rsa-")) {
    n = n.slice(4);
    if (!/^sha(1|224|256|384|512)$/.test(n)) return undefined;
  }
  if (bunOnly.has(n)) return n;
  return cn.hasHash(n) ? n : undefined;
}
// md4 is RFC 1320's MD4 (JS11.4a): Go's std has none, and Node's createHash and Bun's take it.
function md4(data: Uint8Array): Uint8Array {
  const n = data.length, padded = ((n + 8) >>> 6) + 1 << 6;
  const m = new Uint8Array(padded);
  m.set(data);
  m[n] = 0x80;
  const bits = n * 8;
  const dv = new DataView(m.buffer);
  dv.setUint32(padded - 8, bits >>> 0, true);
  dv.setUint32(padded - 4, Math.floor(bits / 2 ** 32), true);
  let a = 0x67452301, b = 0xefcdab89, c = 0x98badcfe, d = 0x10325476;
  const rotl = (x: number, s: number) => (x << s) | (x >>> (32 - s));
  const x = new Array<number>(16);
  for (let off = 0; off < padded; off += 64) {
    for (let i = 0; i < 16; i++) x[i] = dv.getUint32(off + i * 4, true);
    const [aa, bb, cc, dd] = [a, b, c, d];
    const f = (p: number, q: number, r: number) => (p & q) | (~p & r);
    const g2 = (p: number, q: number, r: number) => (p & q) | (p & r) | (q & r);
    const h = (p: number, q: number, r: number) => p ^ q ^ r;
    for (const i of [0, 4, 8, 12]) {
      a = rotl((a + f(b, c, d) + x[i]) | 0, 3);
      d = rotl((d + f(a, b, c) + x[i + 1]) | 0, 7);
      c = rotl((c + f(d, a, b) + x[i + 2]) | 0, 11);
      b = rotl((b + f(c, d, a) + x[i + 3]) | 0, 19);
    }
    for (const i of [0, 1, 2, 3]) {
      a = rotl((a + g2(b, c, d) + x[i] + 0x5a827999) | 0, 3);
      d = rotl((d + g2(a, b, c) + x[i + 4] + 0x5a827999) | 0, 5);
      c = rotl((c + g2(d, a, b) + x[i + 8] + 0x5a827999) | 0, 9);
      b = rotl((b + g2(c, d, a) + x[i + 12] + 0x5a827999) | 0, 13);
    }
    for (const i of [0, 2, 1, 3]) {
      a = rotl((a + h(b, c, d) + x[i] + 0x6ed9eba1) | 0, 3);
      d = rotl((d + h(a, b, c) + x[i + 8] + 0x6ed9eba1) | 0, 9);
      c = rotl((c + h(d, a, b) + x[i + 4] + 0x6ed9eba1) | 0, 11);
      b = rotl((b + h(c, d, a) + x[i + 12] + 0x6ed9eba1) | 0, 15);
    }
    a = (a + aa) | 0;
    b = (b + bb) | 0;
    c = (c + cc) | 0;
    d = (d + dd) | 0;
  }
  const o = new Uint8Array(16);
  const ov = new DataView(o.buffer);
  [a, b, c, d].forEach((w, i) => ov.setUint32(i * 4, w >>> 0, true));
  return o;
}

function digestOf(name: string, data: Uint8Array, outLen: number): ArrayBuffer | Uint8Array {
  if (name === "md4") return md4(data);
  if (name === "md5-sha1") return concat([new Uint8Array(cn.hash("md5", data, 0)), new Uint8Array(cn.hash("sha1", data, 0))]);
  if (bunOnly.has(name)) return hn.digest(name, data);
  return cn.hash(name, data, outLen);
}

export class Hash extends (Transform as any) {
  #alg: string;
  #parts: Uint8Array[] = [];
  #done = false;
  #outLen: number;
  constructor(alg: string, options?: any) {
    super(options);
    if (typeof alg !== "string") throw argType("algorithm", "of type string", alg);
    const name = digestName(alg);
    if (name === undefined) throw new Error("Digest method not supported");
    this.#alg = name;
    this.#outLen = options?.outputLength ?? 0;
  }
  update(data: any, enc?: any): this {
    if (this.#done) throw nodeError(Error, "ERR_CRYPTO_HASH_FINALIZED", "Digest already called");
    if (typeof data !== "string" && !ArrayBuffer.isView(data)) throw argType("data", "of type string or an instance of Buffer, TypedArray, or DataView", data);
    this.#parts.push(Uint8Array.from(bytes(data, enc)));
    return this;
  }
  digest(enc?: any): any {
    if (this.#done) throw nodeError(Error, "ERR_CRYPTO_HASH_FINALIZED", "Digest already called");
    this.#done = true;
    return out(digestOf(this.#alg, concat(this.#parts), this.#outLen), enc);
  }
  copy(options?: any): Hash {
    if (this.#done) throw nodeError(Error, "ERR_CRYPTO_HASH_FINALIZED", "Digest already called");
    const h = new Hash(this.#alg, { outputLength: options?.outputLength ?? this.#outLen });
    for (const p of this.#parts) h.update(p);
    return h;
  }
}

export function createHash(alg: string, options?: any): Hash {
  return new Hash(alg, options);
}

export function hash(alg: string, data: any, outputEncoding: any = "hex"): any {
  if (typeof alg !== "string") throw argType("algorithm", "of type string", alg);
  if (typeof outputEncoding !== "string") throw argType("outputEncoding", "of type string", outputEncoding);
  if (outputEncoding !== "buffer" && normalizeEncoding(outputEncoding) === undefined) throw argValue("outputEncoding", outputEncoding);
  if (typeof data !== "string" && !ArrayBuffer.isView(data)) throw argType("input", "of type string or an instance of Buffer, TypedArray, or DataView", data);
  return new Hash(alg).update(data).digest(outputEncoding);
}

class HmacClass extends (Transform as any) {
  #alg: string;
  #key: Uint8Array;
  #parts: Uint8Array[] = [];
  #done = false;
  constructor(alg: string, key: any, options?: any) {
    super(options);
    if (typeof alg !== "string") throw argType("hmac", "of type string", alg);
    if (!cn.hasHash(alg) || /^shake/i.test(alg)) throw new Error("Invalid digest: " + alg);
    if (typeof key !== "string" && !(key instanceof ArrayBuffer) && !ArrayBuffer.isView(key) && !(key !== null && typeof key === "object" && secretOf.has(key))) {
      throw argType("key", "of type string or an instance of ArrayBuffer, Buffer, TypedArray, DataView, KeyObject, or CryptoKey", key);
    }
    this.#alg = alg;
    this.#key = Uint8Array.from(bytes(key, options?.encoding, "key"));
  }
  update(data: any, enc?: any): this {
    if (this.#done) throw nodeError(Error, "ERR_CRYPTO_HASH_FINALIZED", "Digest already called");
    this.#parts.push(Uint8Array.from(bytes(data, enc)));
    return this;
  }
  digest(enc?: any): any {
    if (this.#done) return out(new Uint8Array(0), enc);
    this.#done = true;
    return out(cn.hmac(this.#alg, this.#key, concat(this.#parts)), enc);
  }
}

// Hash and Hmac are Transforms (Node's documentation: a stream whose written data is hashed and whose readable side is the
// digest at the end).
for (const C of [Hash, HmacClass] as any[]) {
  C.prototype._transform = function (chunk: any, enc: any, cb: any) {
    this.update(chunk, enc === "buffer" ? undefined : enc);
    cb();
  };
  C.prototype._flush = function (cb: any) {
    this.push(this.digest());
    cb();
  };
}

// Hmac is callable without new, as Node's function constructor is (JS11.4a): the call constructs.
export const Hmac: any = new Proxy(HmacClass, { apply: (C: any, _this: any, args: any[]) => new C(...args) });

export function createHmac(alg: string, key: any, options?: any): HmacClass {
  return new HmacClass(alg, key, options);
}

const MAX_RANDOM = 2 ** 31 - 1;

function later(f: () => void): void {
  g.setImmediate(f);
}

export function randomBytes(size: number, cb?: any): any {
  if (typeof size !== "number") throw argType("size", "of type number", size);
  if (!(size >= 0 && size <= MAX_RANDOM)) throw outOfRange("size", ">= 0 && <= " + MAX_RANDOM, size);
  const b = Buffer.alloc(size);
  cn.randomFill(b);
  if (cb !== undefined) {
    validateFunction(cb, "callback");
    later(() => cb(null, b));
    return;
  }
  return b;
}
export const pseudoRandomBytes = randomBytes;
export const prng = randomBytes;
export const rng = randomBytes;

export function randomFillSync(buf: any, offset = 0, size?: number): any {
  if (!ArrayBuffer.isView(buf) && !(buf instanceof ArrayBuffer)) throw argType("buf", "an instance of ArrayBuffer or ArrayBufferView", buf);
  const v = buf instanceof ArrayBuffer ? new Uint8Array(buf) : new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  const end = size === undefined ? v.length : offset + size;
  if (offset < 0 || offset > v.length) throw outOfRange("offset", ">= 0 && <= " + v.length, offset);
  if (end > v.length) throw outOfRange("size + offset", "<= " + v.length, end);
  cn.randomFill(v.subarray(offset, end));
  return buf;
}

export function randomFill(buf: any, offset?: any, size?: any, cb?: any): void {
  if (typeof offset === "function") {
    cb = offset;
    offset = 0;
  } else if (typeof size === "function") {
    cb = size;
    size = undefined;
  }
  validateFunction(cb, "callback");
  randomFillSync(buf, offset, size);
  later(() => cb(null, buf));
}

export function randomInt(min: number, max?: any, cb?: any): any {
  if (typeof max === "undefined" || typeof max === "function") {
    cb = max;
    max = min;
    min = 0;
  }
  if (!Number.isSafeInteger(min)) throw argType("min", "a safe integer", min);
  if (!Number.isSafeInteger(max)) throw argType("max", "a safe integer", max);
  if (max <= min) {
    throw nodeError(RangeError, "ERR_OUT_OF_RANGE", 'The value of "max" is out of range. It must be greater than the value of "min" (' + min + "). Received " + max);
  }
  const range = max - min;
  if (range > 2 ** 48 - 1) throw outOfRange("max - min", "<= 281474976710655", range);
  const limit = 2 ** 48 - (2 ** 48 % range);
  let x: number;
  const b = Buffer.alloc(6);
  do {
    cn.randomFill(b);
    x = b.readUIntBE(0, 6);
  } while (x >= limit);
  const r = min + (x % range);
  if (cb !== undefined) {
    validateFunction(cb, "callback");
    later(() => cb(null, r));
    return;
  }
  return r;
}

export function randomUUID(_options?: any): string {
  const b = Buffer.alloc(16);
  cn.randomFill(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.toString("hex");
  return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
}

export function getRandomValues(view: any): any {
  if (!ArrayBuffer.isView(view) || view instanceof Float32Array || view instanceof Float64Array || view instanceof DataView) {
    const e: any = new TypeError("The data argument must be an integer-type TypedArray");
    e.code = 17;
    e.name = "TypeMismatchError";
    throw e;
  }
  if (view.byteLength > 65536) {
    const e: any = new Error("The ArrayBufferView's byte length (" + view.byteLength + ") exceeds the number of bytes of entropy available via this API (65536)");
    e.name = "QuotaExceededError";
    e.code = 22;
    throw e;
  }
  cn.randomFill(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  return view;
}

export function pbkdf2Sync(password: any, salt: any, iterations: number, keylen: number, digest: string): any {
  if (typeof digest !== "string") throw argType("digest", "of type string", digest);
  if (!Number.isInteger(iterations) || iterations < 1) throw outOfRange("iterations", ">= 1 && <= 2147483647", iterations);
  if (!Number.isInteger(keylen) || keylen < 0) throw outOfRange("keylen", ">= 0 && <= 2147483647", keylen);
  if (!cn.hasHash(digest)) throw nodeError(TypeError, "ERR_CRYPTO_INVALID_DIGEST", "Invalid digest: " + digest);
  return out(cn.pbkdf2(bytes(password, undefined, "password"), bytes(salt, undefined, "salt"), iterations, keylen, digest));
}

export function pbkdf2(password: any, salt: any, iterations: number, keylen: number, digest: string, cb: any): void {
  validateFunction(cb, "callback");
  const r = pbkdf2Sync(password, salt, iterations, keylen, digest);
  later(() => cb(null, r));
}

export function hkdfSync(digest: string, ikm: any, salt: any, info: any, keylen: number): ArrayBuffer {
  if (!cn.hasHash(digest)) throw nodeError(TypeError, "ERR_CRYPTO_INVALID_DIGEST", "Invalid digest: " + digest);
  // Node validates a keylen of 0 and then fails the derivation: a plain Error, no code (crypto.md: "Must be greater than 0")
  if (keylen === 0) throw new Error("HKDF derivation failed");
  return cn.hkdf(digest, bytes(ikm, undefined, "ikm"), bytes(salt, undefined, "salt"), bytes(info, undefined, "info"), keylen);
}

export function hkdf(digest: string, ikm: any, salt: any, info: any, keylen: number, cb: any): void {
  validateFunction(cb, "callback");
  if (!cn.hasHash(digest)) throw nodeError(TypeError, "ERR_CRYPTO_INVALID_DIGEST", "Invalid digest: " + digest);
  if (keylen === 0) {
    const e = new Error("HKDF derivation failed");
    later(() => cb(e));
    return;
  }
  const r = hkdfSync(digest, ikm, salt, info, keylen);
  later(() => cb(null, r));
}

export function timingSafeEqual(a: any, b: any): boolean {
  if (!ArrayBuffer.isView(a) && !(a instanceof ArrayBuffer)) throw argType("buf1", "an instance of ArrayBuffer, Buffer, TypedArray, or DataView", a);
  if (!ArrayBuffer.isView(b) && !(b instanceof ArrayBuffer)) throw argType("buf2", "an instance of ArrayBuffer, Buffer, TypedArray, or DataView", b);
  if (a.byteLength !== b.byteLength) throw nodeError(RangeError, "ERR_CRYPTO_TIMING_SAFE_EQUAL_LENGTH", "Input buffers must have the same byte length");
  return cn.timingSafeEqual(bytes(a), bytes(b));
}

// The ciphers: aes-BITS-MODE (and id-aesBITS-GCM, aesBITS as cbc).
const cipherList = ["aes-128-cbc", "aes-128-cfb", "aes-128-ctr", "aes-128-ecb", "aes-128-gcm", "aes-128-ofb", "aes-192-cbc", "aes-192-cfb", "aes-192-ctr", "aes-192-ecb", "aes-192-gcm", "aes-192-ofb", "aes-256-cbc", "aes-256-cfb", "aes-256-ctr", "aes-256-ecb", "aes-256-gcm", "aes-256-ofb", "aes128", "aes192", "aes256", "id-aes128-gcm", "id-aes192-gcm", "id-aes256-gcm"];

function parseCipher(name: string): { bits: number; mode: string } {
  if (typeof name !== "string") throw argType("cipher", "of type string", name);
  const s = name.toLowerCase();
  let m = /^aes-(128|192|256)-(cbc|ecb|ctr|cfb|ofb|gcm)$/.exec(s);
  if (m) return { bits: +m[1], mode: m[2] };
  m = /^id-aes(128|192|256)-gcm$/.exec(s);
  if (m) return { bits: +m[1], mode: "gcm" };
  m = /^aes(128|192|256)$/.exec(s);
  if (m) return { bits: +m[1], mode: "cbc" };
  throw nodeError(Error, "ERR_CRYPTO_UNKNOWN_CIPHER", "Unknown cipher");
}

class CipherBase {
  #h: number;
  #mode: string;
  #decrypt: boolean;
  #pad = true;
  #final = false;
  #dec: any = null;
  constructor(name: string, key: any, iv: any, options: any, decrypt: boolean) {
    const { bits, mode } = parseCipher(name);
    const k = bytes(key, undefined, "key");
    if (k.length * 8 !== bits) throw nodeError(RangeError, "ERR_CRYPTO_INVALID_KEYLEN", "Invalid key length");
    if (mode === "ecb") {
      if (iv !== null && iv !== undefined && bytes(iv, undefined, "iv").length !== 0) {
        throw nodeError(TypeError, "ERR_CRYPTO_INVALID_IV", "Invalid initialization vector");
      }
    } else if (iv === null || iv === undefined) throw argType("iv", "of type string or an instance of ArrayBuffer, Buffer, TypedArray, or DataView", iv);
    if (mode === "gcm" && options?.authTagLength !== undefined && options.authTagLength !== 16) {
      throw nodeError(TypeError, "ERR_CRYPTO_INVALID_AUTH_TAG", "Invalid authentication tag length: " + options.authTagLength);
    }
    this.#mode = mode;
    this.#decrypt = decrypt;
    this.#h = cn.cipherNew(mode, k, mode === "ecb" ? null : bytes(iv, undefined, "iv"), decrypt);
  }
  update(data: any, inEnc?: any, outEnc?: any): any {
    if (this.#final) throw nodeError(Error, "ERR_CRYPTO_INVALID_STATE", "Invalid state for operation update");
    if (typeof data === "string") data = Buffer.from(data, inEnc ?? "utf8");
    else if (!ArrayBuffer.isView(data)) throw argType("data", "of type string or an instance of Buffer, TypedArray, or DataView", data);
    const r = Buffer.from(cn.cipherUpdate(this.#h, bytes(data)));
    return this.#text(r, outEnc, false);
  }
  #text(r: any, enc: any, last: boolean): any {
    if (enc === undefined || enc === "buffer") return r;
    if (normalizeEncoding(enc) === "utf8" || normalizeEncoding(enc) === "utf16le") {
      this.#dec ??= new StringDecoder(enc);
      return last ? this.#dec.end(r) : this.#dec.write(r);
    }
    return r.toString(enc);
  }
  final(outEnc?: any): any {
    if (this.#final) throw nodeError(Error, "ERR_CRYPTO_INVALID_STATE", "Unsupported state");
    this.#final = true;
    let r: any;
    try {
      r = Buffer.from(cn.cipherFinal(this.#h, this.#pad));
    } catch (e: any) {
      if (this.#mode === "gcm" && this.#decrypt) throw new Error("Unsupported state or unable to authenticate data");
      throw e;
    }
    return this.#text(r, outEnc, true);
  }
  setAutoPadding(pad = true): this {
    if (this.#final) throw nodeError(Error, "ERR_CRYPTO_INVALID_STATE", "Invalid state for operation setAutoPadding");
    this.#pad = !!pad;
    return this;
  }
  setAAD(buf: any, _options?: any): this {
    cn.cipherSetAAD(this.#h, bytes(buf, undefined, "buffer"));
    return this;
  }
  getAuthTag(): any {
    if (!this.#final) throw nodeError(Error, "ERR_CRYPTO_INVALID_STATE", "Invalid state for operation getAuthTag");
    return Buffer.from(cn.cipherTag(this.#h));
  }
  setAuthTag(tag: any): this {
    if (this.#final) throw nodeError(Error, "ERR_CRYPTO_INVALID_STATE", "Invalid state for operation setAuthTag");
    cn.cipherSetTag(this.#h, bytes(tag, undefined, "buffer"));
    return this;
  }
}

export class Cipheriv extends CipherBase {
  constructor(name: string, key: any, iv: any, options?: any) {
    super(name, key, iv, options, false);
  }
}
export class Decipheriv extends CipherBase {
  constructor(name: string, key: any, iv: any, options?: any) {
    super(name, key, iv, options, true);
  }
}

export function createCipheriv(name: string, key: any, iv: any, options?: any): Cipheriv {
  return new Cipheriv(name, key, iv, options);
}
export function createDecipheriv(name: string, key: any, iv: any, options?: any): Decipheriv {
  return new Decipheriv(name, key, iv, options);
}

export function getHashes(): string[] {
  return ["md5", "sha1", "sha224", "sha256", "sha3-224", "sha3-256", "sha3-384", "sha3-512", "sha384", "sha512", "sha512-224", "sha512-256", "shake128", "shake256"];
}
export function getCiphers(): string[] {
  return cipherList.slice();
}
export function getCurves(): string[] {
  return [];
}
export function getFips(): number {
  return 0;
}
export function setFips(_v: any): void {
  throw nodeError(Error, "ERR_CRYPTO_FIPS_FORCED", "Cannot set FIPS mode in a non-FIPS build.");
}

export const constants = Object.freeze({
  OPENSSL_VERSION_NUMBER: 0, SSL_OP_ALL: 2147485776, SSL_OP_NO_SSLv2: 0, SSL_OP_NO_SSLv3: 33554432,
  SSL_OP_NO_TLSv1: 67108864, RSA_PKCS1_PADDING: 1, RSA_NO_PADDING: 3, RSA_PKCS1_OAEP_PADDING: 4,
  RSA_PKCS1_PSS_PADDING: 6, RSA_PSS_SALTLEN_DIGEST: -1, RSA_PSS_SALTLEN_MAX_SIGN: -2, RSA_PSS_SALTLEN_AUTO: -2,
  POINT_CONVERSION_COMPRESSED: 2, POINT_CONVERSION_UNCOMPRESSED: 4, POINT_CONVERSION_HYBRID: 6,
});

// KeyObject (JS11.4a; crypto.md's "Class: KeyObject"): its secret keys. The constructor takes only the layer's own token, as
// Node's takes only a native handle; KeyObject.from takes a CryptoKey, whose material is the WHATWG layer's own and is not
// reached from here (refused). The asymmetric keys are not provided yet: createPublicKey and createPrivateKey stay refused.
const keyToken = Symbol("KeyObject");
export class KeyObject {
  #type: string;
  constructor(type: any, handle?: any) {
    if (type !== "secret" && type !== "public" && type !== "private") throw argValue("type", type);
    if (handle !== keyToken) throw argType("handle", "of type object", handle);
    this.#type = type;
  }
  static from(key: any): KeyObject {
    if (key === null || typeof key !== "object" || Object.prototype.toString.call(key) !== "[object CryptoKey]") {
      throw argType("key", "an instance of CryptoKey", key);
    }
    throw nodeError(Error, "ERR_METHOD_NOT_IMPLEMENTED", "The KeyObject.from method is not implemented for a CryptoKey (Arbace's Bun layer: not provided)");
  }
  get type(): string {
    return this.#type;
  }
  equals(other: any): boolean {
    if (!(other instanceof KeyObject)) throw argType("otherKeyObject", "an instance of KeyObject", other);
    if (other.type !== this.#type) return false;
    const a = secretOf.get(this), b = secretOf.get(other);
    if (a === undefined || b === undefined || a.length !== b.length) return false;
    return a.length === 0 || cn.timingSafeEqual(a, b);
  }
}
Object.defineProperty(KeyObject.prototype, Symbol.toStringTag, { value: "KeyObject", configurable: true });

export class SecretKeyObject extends KeyObject {
  constructor(handle: any) {
    super("secret", handle);
  }
  get symmetricKeySize(): number {
    return secretOf.get(this)!.length;
  }
  export(options?: any): any {
    if (options !== undefined && (options === null || typeof options !== "object")) throw argType("options", "of type object", options);
    const b = secretOf.get(this)!;
    const format = options?.format;
    if (format === undefined || format === "buffer") return Buffer.from(b);
    if (format === "jwk") return { kty: "oct", k: Buffer.from(b).toString("base64url") };
    throw argValue("options.format", format, "must be one of: undefined, 'buffer', 'jwk'");
  }
}

export function createSecretKey(key: any, encoding?: any): SecretKeyObject {
  let b: Uint8Array;
  if (typeof key === "string") b = Uint8Array.from(Buffer.from(key, encoding === undefined || encoding === "buffer" ? "utf8" : encoding));
  else if (key instanceof ArrayBuffer || ArrayBuffer.isView(key)) b = Uint8Array.from(bytes(key));
  else throw argType("key", "of type string or an instance of ArrayBuffer, Buffer, TypedArray, or DataView", key);
  const k = new SecretKeyObject(keyToken);
  secretOf.set(k, b);
  return k;
}

// PKCS#1's RSA keys and SEC1's EC private keys (RFC 8017 A.1, RFC 5915), read by wrapping them as spki or pkcs8 (RFC 5280,
// RFC 5208) and written (pkcs1) by unwrapping: DER's tag, length and contents.
function derTLV(tag: number, body: Uint8Array): Uint8Array {
  const n = body.length;
  const len: number[] = [];
  if (n < 128) len.push(n);
  else {
    for (let v = n; v > 0; v = Math.floor(v / 256)) len.unshift(v & 0xff);
    len.unshift(0x80 | len.length);
  }
  const out = new Uint8Array(1 + len.length + n);
  out[0] = tag;
  out.set(len, 1);
  out.set(body, 1 + len.length);
  return out;
}
function derAt(b: Uint8Array, i: number): { tag: number; start: number; end: number } {
  const tag = b[i++];
  let len = b[i++];
  if (len & 0x80) {
    let n = len & 0x7f;
    len = 0;
    while (n-- > 0) len = len * 256 + b[i++];
  }
  if (tag === undefined || i + len > b.length) throw nodeError(Error, "ERR_OSSL_UNSUPPORTED", "error:1E08010C:DECODER routines::unsupported");
  return { tag, start: i, end: i + len };
}
const rsaAlgId = Uint8Array.from([0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00]);
const ecOid = Uint8Array.from([0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01]);
function cat(...parts: Uint8Array[]): Uint8Array {
  return concat(parts);
}
function pkcs1ToPkcs8(der: Uint8Array): Uint8Array {
  return derTLV(0x30, cat(Uint8Array.from([0x02, 0x01, 0x00]), rsaAlgId, derTLV(0x04, der)));
}
function pkcs1ToSpki(der: Uint8Array): Uint8Array {
  return derTLV(0x30, cat(rsaAlgId, derTLV(0x03, cat(Uint8Array.from([0]), der))));
}
function sec1ToPkcs8(der: Uint8Array): Uint8Array {
  const seq = derAt(der, 0);
  let i = seq.start, curve: Uint8Array | undefined;
  while (i < seq.end) {
    const e = derAt(der, i);
    if (e.tag === 0xa0) curve = der.subarray(e.start, e.end);
    i = e.end;
  }
  if (curve === undefined) throw nodeError(Error, "ERR_OSSL_UNSUPPORTED", "error:1E08010C:DECODER routines::unsupported");
  return derTLV(0x30, cat(Uint8Array.from([0x02, 0x01, 0x00]), derTLV(0x30, cat(ecOid, curve)), derTLV(0x04, der)));
}
// the inner key of a pkcs8 (its OCTET STRING) or of an spki (its BIT STRING less the unused-bits byte)
function innerKey(der: Uint8Array, priv: boolean): Uint8Array {
  const seq = derAt(der, 0);
  let e = derAt(der, seq.start);
  if (priv) e = derAt(der, e.end);
  e = derAt(der, e.end);
  return der.slice(priv ? e.start : e.start + 1, e.end);
}

// The asymmetric keys (JS11.4a): rsa, ec (P-256, P-384, P-521), ed25519 and x25519 over the WHATWG layer's natives
// ($cryptoKeys: Go's crypto/rsa, ecdsa, ed25519, ecdh and x509). A key is its native handle and its kind; PEM and DER as
// spki and pkcs8, and JWK. pkcs1, sec1, rsa-pss keys, encrypted private keys and PKCS#1 v1.5 encryption are not provided.
const ck: any = web.get("$cryptoKeys");
const handleOf = new WeakMap<object, { h: any; kind: string; curve: string; priv: boolean }>();
const curveNodeNames: Record<string, string> = { "P-256": "prime256v1", "P-384": "secp384r1", "P-521": "secp521r1" };
function curveOf(name: any): string {
  const n = String(name);
  const m: Record<string, string> = { "prime256v1": "P-256", "secp256r1": "P-256", "P-256": "P-256", "secp384r1": "P-384", "P-384": "P-384", "secp521r1": "P-521", "P-521": "P-521" };
  if (m[n] === undefined) throw nodeError(TypeError, "ERR_CRYPTO_INVALID_CURVE", "Invalid EC curve name");
  return m[n];
}
function notProvidedKey(what: string): never {
  throw nodeError(Error, "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM", what + " is not provided by Arbace's Bun layer");
}
function native<T>(f: () => T, decode = false): T {
  try {
    return f();
  } catch (e: any) {
    if (decode) throw nodeError(Error, "ERR_OSSL_UNSUPPORTED", "error:1E08010C:DECODER routines::unsupported");
    const err: any = new Error(e?.message ?? String(e));
    throw err;
  }
}

class AsymmetricKeyObject extends KeyObject {
  get asymmetricKeyType(): string {
    const k = handleOf.get(this)!;
    return k.kind === "RSA" ? "rsa" : k.kind === "ECDSA" ? "ec" : k.kind.toLowerCase();
  }
  get asymmetricKeyDetails(): any {
    const k = handleOf.get(this)!;
    if (k.kind === "RSA") {
      const [, modulus, exp] = ck.keyInfo(k.h);
      let e = 0n;
      for (const b of exp as Uint8Array) e = (e << 8n) | BigInt(b);
      return { modulusLength: modulus, publicExponent: e };
    }
    if (k.kind === "ECDSA") return { namedCurve: curveNodeNames[k.curve] };
    return {};
  }
  export(options?: any): any {
    if (options === undefined || options === null || typeof options !== "object") throw argType("options", "of type object", options);
    const k = handleOf.get(this)!;
    const format = options.format ?? "pem";
    if (format === "jwk") return native(() => ck.exportKey(k.h, "jwk"));
    const type = options.type;
    const want = k.priv ? "pkcs8" : "spki";
    const pkcs1 = type === "pkcs1" && k.kind === "RSA";
    if (type !== want && !pkcs1) {
      if (type === "sec1" || type === "pkcs1") notProvidedKey("The " + type + " encoding of this key");
      throw argValue("options.type", type);
    }
    if (k.priv && (options.cipher !== undefined || options.passphrase !== undefined)) notProvidedKey("An encrypted private key");
    let raw = native(() => ck.exportKey(k.h, want)) as Uint8Array;
    if (pkcs1) raw = innerKey(raw, k.priv);
    const der = Buffer.from(raw);
    if (format === "der") return der;
    if (format !== "pem") throw argValue("options.format", format);
    const label = (pkcs1 ? "RSA " : "") + (k.priv ? "PRIVATE KEY" : "PUBLIC KEY");
    const b64 = der.toString("base64").replace(/.{64}/g, "$&\n").replace(/\n$/, "");
    return "-----BEGIN " + label + "-----\n" + b64 + "\n-----END " + label + "-----\n";
  }
  equals(other: any): boolean {
    if (!(other instanceof KeyObject)) throw argType("otherKeyObject", "an instance of KeyObject", other);
    if (other.type !== this.type || !(other instanceof AsymmetricKeyObject)) return false;
    const t = this.type === "private" ? "pkcs8" : "spki";
    const a = Buffer.from(this.export({ type: t, format: "der" })), b = Buffer.from(other.export({ type: t, format: "der" }));
    return a.equals(b);
  }
}
export class PublicKeyObject extends AsymmetricKeyObject {
  constructor(handle: any) {
    super("public", handle);
  }
}
export class PrivateKeyObject extends AsymmetricKeyObject {
  constructor(handle: any) {
    super("private", handle);
  }
}
function wrapKey(h: any, kind: string, curve: string, priv: boolean): AsymmetricKeyObject {
  const k = priv ? new PrivateKeyObject(keyToken) : new PublicKeyObject(keyToken);
  handleOf.set(k, { h, kind, curve, priv });
  return k;
}

// importAny: a key of unknown kind in the format (spki, pkcs8, jwk), each kind tried in turn.
function importAny(format: string, data: any, wantPrivate: boolean | undefined): AsymmetricKeyObject {
  let tries: [string, string][];
  if (format === "jwk") {
    if (data === null || typeof data !== "object") throw argType("key.key", "of type object", data);
    if (data.kty === "RSA") tries = [["RSA", ""]];
    else if (data.kty === "EC") tries = [["ECDSA", curveOf(data.crv)]];
    else if (data.kty === "OKP" && (data.crv === "Ed25519" || data.crv === "X25519")) tries = [[data.crv, ""]];
    else throw nodeError(TypeError, "ERR_CRYPTO_INVALID_JWK", "Invalid JWK data");
  } else {
    tries = [["RSA", ""], ["ECDSA", "P-256"], ["ECDSA", "P-384"], ["ECDSA", "P-521"], ["Ed25519", ""], ["X25519", ""]];
  }
  for (const [kind, curve] of tries) {
    let r: any;
    try {
      r = ck.importKey(kind, curve, format, data);
    } catch {
      continue;
    }
    const [h, priv] = r;
    if (wantPrivate !== undefined && priv !== wantPrivate) continue;
    return wrapKey(h, kind, curve, priv);
  }
  if (format === "jwk") throw nodeError(TypeError, "ERR_CRYPTO_INVALID_JWK", "Invalid JWK data");
  throw nodeError(Error, "ERR_OSSL_UNSUPPORTED", "error:1E08010C:DECODER routines::unsupported");
}

function pemBlock(text: string): { label: string; der: Uint8Array } {
  const m = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/.exec(text);
  if (!m) throw nodeError(Error, "ERR_OSSL_UNSUPPORTED", "error:1E08010C:DECODER routines::unsupported");
  return { label: m[1], der: Uint8Array.from(Buffer.from(m[2].replace(/[^A-Za-z0-9+/=]/g, ""), "base64")) };
}

// toPublic: the public half of a private key (its JWK less the private members, imported again).
function toPublic(k: AsymmetricKeyObject): AsymmetricKeyObject {
  const s = handleOf.get(k)!;
  if (!s.priv) return k;
  const jwk: any = native(() => ck.exportKey(s.h, "jwk"));
  for (const f of ["d", "p", "q", "dp", "dq", "qi"]) delete jwk[f];
  const [h] = native(() => ck.importKey(s.kind, s.curve, "jwk", jwk));
  return wrapKey(h, s.kind, s.curve, false);
}

function prepareKey(key: any, wantPrivate: boolean): AsymmetricKeyObject {
  if (key instanceof AsymmetricKeyObject) return key;
  if (key instanceof KeyObject) throw argValue("key", key, "is invalid");
  let format = "pem", type: any, data: any = key, encoding: any;
  if (key !== null && typeof key === "object" && !ArrayBuffer.isView(key) && !(key instanceof ArrayBuffer)) {
    if (key.key instanceof AsymmetricKeyObject) return key.key;
    if (Object.prototype.toString.call(key) === "[object CryptoKey]") notProvidedKey("A CryptoKey as a key");
    data = key.key;
    format = key.format ?? "pem";
    type = key.type;
    encoding = key.encoding;
    if (key.passphrase !== undefined) notProvidedKey("An encrypted private key");
  }
  if (format === "jwk") return importAny("jwk", data, data && data.d !== undefined ? true : wantPrivate ? true : undefined);
  if (typeof data !== "string" && !ArrayBuffer.isView(data) && !(data instanceof ArrayBuffer)) {
    throw argType("key", "of type string or an instance of ArrayBuffer, Buffer, TypedArray, DataView, KeyObject, or CryptoKey", data);
  }
  if (format === "der") {
    const der = Uint8Array.from(bytes(data, encoding));
    if (type === "pkcs1") return wantPrivate ? importAny("pkcs8", pkcs1ToPkcs8(der), true) : importAny("spki", pkcs1ToSpki(der), false);
    if (type === "sec1") return importAny("pkcs8", sec1ToPkcs8(der), true);
    if (type !== "spki" && type !== "pkcs8") throw argValue("key.type", type);
    return importAny(type, der, type === "pkcs8");
  }
  if (format !== "pem") throw argValue("key.format", format);
  const text = typeof data === "string" && (encoding === undefined || encoding === "utf8") ? data : Buffer.from(bytes(data, encoding)).toString("latin1");
  const { label, der } = pemBlock(text);
  if (label === "PUBLIC KEY") {
    if (wantPrivate) throw nodeError(Error, "ERR_OSSL_UNSUPPORTED", "error:1E08010C:DECODER routines::unsupported");
    return importAny("spki", der, false);
  }
  if (label === "PRIVATE KEY") return importAny("pkcs8", der, true);
  if (label === "RSA PRIVATE KEY" && !/Proc-Type: 4,ENCRYPTED/.test(text)) return importAny("pkcs8", pkcs1ToPkcs8(der), true);
  if (label === "RSA PUBLIC KEY") {
    if (wantPrivate) throw nodeError(Error, "ERR_OSSL_UNSUPPORTED", "error:1E08010C:DECODER routines::unsupported");
    return importAny("spki", pkcs1ToSpki(der), false);
  }
  if (label === "EC PRIVATE KEY" && !/Proc-Type: 4,ENCRYPTED/.test(text)) return importAny("pkcs8", sec1ToPkcs8(der), true);
  if (label === "CERTIFICATE" && !wantPrivate) {
    // a certificate's subject public key (JS10.15's X509Certificate reads it)
    return importAny("spki", Uint8Array.from(new X509(text).publicKey.export({ type: "spki", format: "der" })), false);
  }
  if (label === "ENCRYPTED PRIVATE KEY" || /ENCRYPTED/.test(text)) notProvidedKey("An encrypted private key");
  notProvidedKey("The " + label + " PEM block");
}

export function createPrivateKey(key: any): PrivateKeyObject {
  if (key instanceof KeyObject) throw argType("key", "of type string or an instance of ArrayBuffer, Buffer, TypedArray, or DataView", key);
  const k = prepareKey(key, true);
  if (k.type !== "private") throw nodeError(Error, "ERR_OSSL_UNSUPPORTED", "error:1E08010C:DECODER routines::unsupported");
  return k as PrivateKeyObject;
}
export function createPublicKey(key: any): PublicKeyObject {
  if (key instanceof KeyObject && key.type !== "private") {
    throw nodeError(TypeError, "ERR_CRYPTO_INVALID_KEY_OBJECT_TYPE", "Invalid key object type " + key.type + ", expected private.");
  }
  return toPublic(prepareKey(key, false)) as PublicKeyObject;
}

function encodeKey(k: AsymmetricKeyObject, enc: any): any {
  return enc === undefined ? k : k.export(enc);
}
export function generateKeyPairSync(type: any, options?: any): any {
  if (typeof type !== "string") throw argType("type", "of type string", type);
  let kind: string, curve = "", bits = 0, exp = new Uint8Array(0);
  if (type === "rsa") {
    kind = "RSA";
    bits = options?.modulusLength;
    if (!Number.isInteger(bits)) throw argType("options.modulusLength", "of type number", bits);
    let e = options?.publicExponent ?? 0x10001;
    const eb: number[] = [];
    while (e > 0) {
      eb.unshift(e & 0xff);
      e = Math.floor(e / 256);
    }
    exp = Uint8Array.from(eb);
  } else if (type === "ec") {
    kind = "ECDSA";
    if (typeof options?.namedCurve !== "string") throw argType("options.namedCurve", "of type string", options?.namedCurve);
    curve = curveOf(options.namedCurve);
  } else if (type === "ed25519") kind = "Ed25519";
  else if (type === "x25519") kind = "X25519";
  else if (type === "rsa-pss" || type === "dsa" || type === "dh" || type === "ed448" || type === "x448") notProvidedKey("The key type " + type);
  else throw argValue("type", type, "must be a supported key type");
  const [pub, priv] = native(() => ck.generate(kind, curve, bits, exp));
  const publicKey = wrapKey(pub, kind, curve, false), privateKey = wrapKey(priv, kind, curve, true);
  return { publicKey: encodeKey(publicKey, options?.publicKeyEncoding), privateKey: encodeKey(privateKey, options?.privateKeyEncoding) };
}
export function generateKeyPair(type: any, options: any, cb?: any): void {
  if (typeof options === "function") {
    cb = options;
    options = undefined;
  }
  validateFunction(cb, "callback");
  let r: any;
  try {
    r = generateKeyPairSync(type, options);
  } catch (e) {
    later(() => cb(e));
    return;
  }
  later(() => cb(null, r.publicKey, r.privateKey));
}
export function generateKeySync(type: any, options: any): SecretKeyObject {
  if (typeof type !== "string") throw argType("type", "of type string", type);
  const length = options?.length;
  if (type === "hmac") {
    if (!Number.isInteger(length)) throw argType("options.length", "of type number", length);
    if (length < 8 || length > 2 ** 31 - 1) throw outOfRange("options.length", ">= 8 && <= 2147483647", length);
  } else if (type === "aes") {
    if (length !== 128 && length !== 192 && length !== 256) throw argValue("options.length", length, "must be one of: 128, 192, 256");
  } else throw argValue("type", type, "must be a supported key type");
  const b = Buffer.alloc(Math.floor(length / 8));
  cn.randomFill(b);
  return createSecretKey(b);
}
export function generateKey(type: any, options: any, cb: any): void {
  validateFunction(cb, "callback");
  const k = generateKeySync(type, options);
  later(() => cb(null, k));
}

// The signatures: RSASSA-PKCS1-v1_5 (or PSS with the padding RSA_PKCS1_PSS_PADDING), ECDSA (dsaEncoding der, the default, or
// ieee-p1363) and Ed25519 (no digest).
const webHash: Record<string, string> = { sha1: "SHA-1", sha256: "SHA-256", sha384: "SHA-384", sha512: "SHA-512" };
const hashLen: Record<string, number> = { "SHA-1": 20, "SHA-256": 32, "SHA-384": 48, "SHA-512": 64 };
function sigHash(alg: any): string {
  const n = digestName(String(alg));
  if (n === undefined) throw new Error("Invalid digest: " + alg);
  const w = webHash[n];
  if (w === undefined) notProvidedKey("The digest " + alg + " in a signature");
  return w;
}
function derInt(b: Uint8Array): number[] {
  let i = 0;
  while (i < b.length - 1 && b[i] === 0) i++;
  const v = Array.from(b.subarray(i));
  if (v[0] & 0x80) v.unshift(0);
  return [0x02, v.length, ...v];
}
function p1363ToDer(sig: Uint8Array): Uint8Array {
  const n = sig.length / 2;
  const body = [...derInt(sig.subarray(0, n)), ...derInt(sig.subarray(n))];
  const len = body.length < 128 ? [body.length] : [0x81, body.length];
  return Uint8Array.from([0x30, ...len, ...body]);
}
function derToP1363(der: Uint8Array, n: number): Uint8Array | undefined {
  let i = 0;
  if (der[i++] !== 0x30) return undefined;
  let len = der[i++];
  if (len === 0x81) len = der[i++];
  if (i + len !== der.length) return undefined;
  const out = new Uint8Array(2 * n);
  for (let part = 0; part < 2; part++) {
    if (der[i++] !== 0x02) return undefined;
    const l = der[i++];
    let v = der.subarray(i, i + l);
    i += l;
    while (v.length > n && v[0] === 0) v = v.subarray(1);
    if (v.length > n) return undefined;
    out.set(v, part * n + n - v.length);
  }
  return i === der.length ? out : undefined;
}
const curveBytes: Record<string, number> = { "P-256": 32, "P-384": 48, "P-521": 66 };
function keyOptions(key: any): any {
  return key !== null && typeof key === "object" && !(key instanceof KeyObject) && !ArrayBuffer.isView(key) && !(key instanceof ArrayBuffer) ? key : {};
}
function signWith(alg: any, data: Uint8Array, key: any): Buffer {
  const o = keyOptions(key);
  const k = prepareKey(key, true);
  const s = handleOf.get(k)!;
  if (!s.priv) throw nodeError(TypeError, "ERR_CRYPTO_INVALID_KEY_OBJECT_TYPE", "Invalid key object type public, expected private.");
  if (s.kind === "Ed25519") return Buffer.from(native(() => ck.sign("Ed25519", s.h, "", 0, data)) as Uint8Array);
  if (s.kind === "X25519") throw nodeError(Error, "ERR_CRYPTO_OPERATION_FAILED", "Operation not supported for this key type");
  const hash = sigHash(alg ?? "sha256");
  if (s.kind === "ECDSA") {
    const sig = native(() => ck.sign("ECDSA", s.h, hash, 0, data)) as Uint8Array;
    return Buffer.from(o.dsaEncoding === "ieee-p1363" ? sig : p1363ToDer(sig));
  }
  if (o.padding === constants.RSA_PKCS1_PSS_PADDING) {
    const [, modulus] = ck.keyInfo(s.h);
    let salt = o.saltLength ?? constants.RSA_PSS_SALTLEN_MAX_SIGN;
    if (salt === constants.RSA_PSS_SALTLEN_DIGEST) salt = hashLen[hash];
    else if (salt === constants.RSA_PSS_SALTLEN_MAX_SIGN) salt = Math.ceil((modulus - 1) / 8) - hashLen[hash] - 2;
    return Buffer.from(native(() => ck.sign("RSA-PSS", s.h, hash, salt, data)) as Uint8Array);
  }
  return Buffer.from(native(() => ck.sign("RSASSA-PKCS1-v1_5", s.h, hash, 0, data)) as Uint8Array);
}
function verifyWith(alg: any, data: Uint8Array, key: any, sig: Uint8Array): boolean {
  const o = keyOptions(key);
  const k = toPublic(prepareKey(key, false));
  const s = handleOf.get(k)!;
  if (s.kind === "Ed25519") return native(() => ck.verify("Ed25519", s.h, "", 0, sig, data));
  if (s.kind === "X25519") throw nodeError(Error, "ERR_CRYPTO_OPERATION_FAILED", "Operation not supported for this key type");
  const hash = sigHash(alg ?? "sha256");
  if (s.kind === "ECDSA") {
    const p = o.dsaEncoding === "ieee-p1363" ? sig : derToP1363(sig, curveBytes[s.curve]);
    if (p === undefined || p.length !== 2 * curveBytes[s.curve]) return false;
    return native(() => ck.verify("ECDSA", s.h, hash, 0, p, data));
  }
  if (o.padding === constants.RSA_PKCS1_PSS_PADDING) {
    let salt = o.saltLength ?? constants.RSA_PSS_SALTLEN_AUTO;
    if (salt === constants.RSA_PSS_SALTLEN_DIGEST) salt = hashLen[hash];
    else if (salt === constants.RSA_PSS_SALTLEN_AUTO) salt = 0;
    return native(() => ck.verify("RSA-PSS", s.h, hash, salt, sig, data));
  }
  return native(() => ck.verify("RSASSA-PKCS1-v1_5", s.h, hash, 0, sig, data));
}

class SignBase extends (Transform as any) {
  #alg: string;
  #parts: Uint8Array[] = [];
  constructor(alg: any, options?: any) {
    super(options);
    if (typeof alg !== "string") throw argType("algorithm", "of type string", alg);
    if (digestName(alg) === undefined) throw new Error("Invalid digest: " + alg);
    this.#alg = alg;
  }
  _transform(chunk: any, enc: any, cb: any) {
    this.update(chunk, enc === "buffer" ? undefined : enc);
    cb();
  }
  update(data: any, enc?: any): this {
    if (typeof data !== "string" && !ArrayBuffer.isView(data)) throw argType("data", "of type string or an instance of Buffer, TypedArray, or DataView", data);
    this.#parts.push(Uint8Array.from(bytes(data, enc)));
    return this;
  }
  protected data(): Uint8Array {
    return concat(this.#parts);
  }
  protected alg(): string {
    return this.#alg;
  }
}
class SignClass extends SignBase {
  sign(key: any, enc?: any): any {
    if (key === undefined || key === null) throw nodeError(Error, "ERR_CRYPTO_SIGN_KEY_REQUIRED", "No key provided to sign");
    return out(signWith(this.alg(), this.data(), key), enc);
  }
}
class VerifyClass extends SignBase {
  verify(key: any, sig: any, enc?: any): boolean {
    return verifyWith(this.alg(), this.data(), key, Uint8Array.from(bytes(sig, enc, "signature")));
  }
}
export const Sign: any = new Proxy(SignClass, { apply: (C: any, _this: any, args: any[]) => new C(...args) });
export const Verify: any = new Proxy(VerifyClass, { apply: (C: any, _this: any, args: any[]) => new C(...args) });
export function createSign(alg: any, options?: any): SignClass {
  return new SignClass(alg, options);
}
export function createVerify(alg: any, options?: any): VerifyClass {
  return new VerifyClass(alg, options);
}
export function sign(alg: any, data: any, key: any, cb?: any): any {
  if (alg !== null && alg !== undefined && typeof alg !== "string") throw argType("algorithm", "of type string", alg);
  const d = Uint8Array.from(bytes(data, undefined, "data"));
  if (cb !== undefined) {
    validateFunction(cb, "callback");
    let r: any;
    try {
      r = signWith(alg, d, key);
    } catch (e) {
      later(() => cb(e));
      return;
    }
    later(() => cb(null, r));
    return;
  }
  return signWith(alg, d, key);
}
export function verify(alg: any, data: any, key: any, signature: any, cb?: any): any {
  if (alg !== null && alg !== undefined && typeof alg !== "string") throw argType("algorithm", "of type string", alg);
  const d = Uint8Array.from(bytes(data, undefined, "data"));
  const sg = Uint8Array.from(bytes(signature, undefined, "signature"));
  if (cb !== undefined) {
    validateFunction(cb, "callback");
    let r: any;
    try {
      r = verifyWith(alg, d, key, sg);
    } catch (e) {
      later(() => cb(e));
      return;
    }
    later(() => cb(null, r));
    return;
  }
  return verifyWith(alg, d, key, sg);
}

// RSA's encryption: OAEP (the default, oaepHash sha1 by default, oaepLabel); PKCS#1 v1.5 and no padding are not provided.
function oaep(enc: boolean, key: any, buffer: any, wantPrivate: boolean): Buffer {
  const o = keyOptions(key);
  let k = prepareKey(key, wantPrivate);
  if (enc && k.type === "private") k = toPublic(k);
  const s = handleOf.get(k)!;
  if (s.kind !== "RSA") throw nodeError(Error, "ERR_CRYPTO_OPERATION_FAILED", "Operation not supported for this key type");
  const padding = o.padding ?? constants.RSA_PKCS1_OAEP_PADDING;
  if (padding !== constants.RSA_PKCS1_OAEP_PADDING) notProvidedKey("RSA's padding " + padding);
  const hash = sigHash(o.oaepHash ?? "sha1");
  const label = o.oaepLabel === undefined ? new Uint8Array(0) : Uint8Array.from(bytes(o.oaepLabel, undefined, "options.oaepLabel"));
  const data = Uint8Array.from(bytes(buffer, o.encoding, "buffer"));
  return Buffer.from(native(() => ck.rsaOaep(enc, s.h, hash, label, data)) as Uint8Array);
}
export function publicEncrypt(key: any, buffer: any): Buffer {
  return oaep(true, key, buffer, false);
}
export function privateDecrypt(key: any, buffer: any): Buffer {
  return oaep(false, key, buffer, true);
}

function refused(name: string, why = "not provided"): () => never {
  return () => {
    throw nodeError(Error, "ERR_METHOD_NOT_IMPLEMENTED", "The crypto." + name + " method is not implemented (Arbace's Bun layer: " + why + ")");
  };
}

const notProvided = [
  "createDiffieHellman",
  "createDiffieHellmanGroup", "getDiffieHellman", "createECDH", "diffieHellman",
  "privateEncrypt", "publicDecrypt", "scrypt", "scryptSync", "generatePrime", "generatePrimeSync", "checkPrime",
  "checkPrimeSync", "createCipher", "createDecipher", "secureHeapUsed", "certificate", "Certificate",
];

const crypto: any = {
  Hash, Hmac, Cipheriv, Decipheriv, createHash, hash, createHmac, randomBytes, pseudoRandomBytes, prng, rng,
  randomFillSync, randomFill, randomInt, randomUUID, getRandomValues, pbkdf2, pbkdf2Sync, hkdf, hkdfSync,
  timingSafeEqual, createCipheriv, createDecipheriv, getHashes, getCiphers, getCurves, getFips, setFips, constants,
  KeyObject, createSecretKey, createPublicKey, createPrivateKey, generateKeyPair, generateKeyPairSync, generateKey,
  generateKeySync, createSign, createVerify, Sign, Verify, sign, verify, publicEncrypt, privateDecrypt,
};
for (const n of notProvided) crypto[n] = refused(n);
// X509Certificate (JS10.15): js/bun/internal/x509.ts over Go's crypto/x509
crypto.X509Certificate = X509;
// webcrypto and subtle are the WHATWG classes' Crypto and SubtleCrypto as the host installed them (JS10.6's Host.Web: the
// objects of the globals crypto and crypto.subtle), refused only on a host without them.
for (const [n, key] of [["subtle", "$subtle"], ["webcrypto", "crypto"]]) {
  const v = web.get(key);
  Object.defineProperty(crypto, n, {
    enumerable: true,
    get: v === undefined ? refused(n, "the Web Crypto API is JS10.6's") : () => v,
  });
}
Object.defineProperty(crypto, "fips", { enumerable: true, get: getFips, set: setFips });

export const {
  createDiffieHellman, createDiffieHellmanGroup, getDiffieHellman,
  createECDH, diffieHellman, privateEncrypt, publicDecrypt, scrypt, scryptSync,
  generatePrime, generatePrimeSync, checkPrime, checkPrimeSync, createCipher, createDecipher, secureHeapUsed,
  Certificate, X509Certificate,
} = crypto;
export default crypto;
