// node:crypto (doc/js/SPEC.md §17.2's JS10.4) as Node's documentation states it (crypto.md): createHash (with copy and
// SHAKE's outputLength) and hash, createHmac, randomBytes, randomFill(Sync), randomInt, randomUUID, getRandomValues,
// pbkdf2(Sync), hkdf(Sync), timingSafeEqual, createCipheriv and createDecipheriv for AES (ECB, CBC, CTR, CFB, OFB, GCM;
// auto padding, AAD and the tag), getHashes, getCiphers, constants. The work is Go's crypto (the native, node_crypto.go).
// crypto.subtle and webcrypto are JS10.6's objects; the asymmetric keys, signatures, Diffie-Hellman and scrypt are not
// provided: each is refused by name. Arbace's own, from the documentation. JS11.4e: scrypt, Argon2, ECDH, Diffie-Hellman,
// PKCS#1 v1.5 and raw RSA, generatePrime and checkPrime (the natives' kdf.go, written from their RFCs).
import cn from "arbace:native/crypto";
import web from "arbace:native/web";
import hn from "arbace:native/bunhash";
import { Buffer } from "node:buffer";
import { StringDecoder } from "node:string_decoder";
import { Transform, Writable } from "node:stream";
import { argType, argValue, nodeError, outOfRange, validateFunction, validateInteger } from "arbace:layer/internal/errors";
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
const bunOnly = new Set(["ripemd160", "blake2b512", "blake2s256", "md5-sha1", "md4", "blake2b256"]);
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
  if (name === "blake2b256") return ck.blake2b(data, 32, new Uint8Array(0));
  if (name === "md5-sha1") return concat([new Uint8Array(cn.hash("md5", data, 0)), new Uint8Array(cn.hash("sha1", data, 0))]);
  if (bunOnly.has(name)) return hn.digest(name, data);
  return cn.hash(name, data, outLen);
}

// hmacOf is RFC 2104's HMAC over a digest Go's std lacks (JS11.4e: ripemd160, BLAKE2, MD4), its block 64 bytes (128 for
// BLAKE2b).
function hmacOf(name: string, key: Uint8Array, data: Uint8Array): Uint8Array {
  const h = (b: Uint8Array) => new Uint8Array(digestOf(name, b, 0) as any);
  const block = name.startsWith("blake2b") ? 128 : 64;
  const k = new Uint8Array(block);
  k.set(key.length > block ? h(key) : key);
  const ipad = k.map((x) => x ^ 0x36), opad = k.map((x) => x ^ 0x5c);
  return h(concat([opad, h(concat([ipad, data]))]));
}

// digestCache: each Hash's digest once taken, which its stream side pushes at the end (JS11.4e)
const digestCache = new WeakMap<object, Buffer>();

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
    const d = digestOf(this.#alg, concat(this.#parts), this.#outLen);
    digestCache.set(this, Buffer.from(out(d) as Buffer));
    return out(d, enc);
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
  #bun: string | undefined;
  #key: Uint8Array;
  #parts: Uint8Array[] = [];
  #done = false;
  constructor(alg: string, key: any, options?: any) {
    super(options);
    if (typeof alg !== "string") throw argType("hmac", "of type string", alg);
    const dn = digestName(alg);
    if ((!cn.hasHash(alg) && !(dn !== undefined && bunOnly.has(dn))) || /^shake/i.test(alg)) throw new Error("Invalid digest: " + alg);
    this.#bun = dn !== undefined && bunOnly.has(dn) && !cn.hasHash(alg) ? dn : undefined;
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
    if (this.#bun !== undefined) return out(hmacOf(this.#bun, this.#key, concat(this.#parts)), enc);
    return out(cn.hmac(this.#alg, this.#key, concat(this.#parts)), enc);
  }
}

// Hash and Hmac are Transforms (Node's documentation: a stream whose written data is hashed and whose readable side is the
// digest at the end).
for (const C of [Hash, HmacClass] as any[]) {
  // a chunk written after digest() is dropped, and the end pushes the digest already taken (JS11.4e)
  C.prototype._transform = function _transform(chunk: any, enc: any, cb: any) {
    try {
      this.update(chunk, enc === "buffer" ? undefined : enc);
    } catch (e: any) {
      if (e?.code !== "ERR_CRYPTO_HASH_FINALIZED") return cb(e);
    }
    cb();
  };
  C.prototype._flush = function _flush(cb: any) {
    const done = digestCache.get(this);
    this.push(done ?? this.digest());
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
  // JS11.4e: a KeyObject as ikm must be a secret one
  if (ikm instanceof KeyObject && ikm.type !== "secret") {
    throw nodeError(TypeError, "ERR_CRYPTO_INVALID_KEY_OBJECT_TYPE", "Invalid key object type " + ikm.type + ", expected secret.");
  }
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

// JS11.4e: a Transform, as Node's ciphers are (written data enciphered, the final block at the end)
class CipherBase extends (Transform as any) {
  #h: number;
  #mode: string;
  #decrypt: boolean;
  #pad = true;
  #final = false;
  #dec: any = null;
  constructor(name: string, key: any, iv: any, options: any, decrypt: boolean) {
    super(options);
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
  _transform(chunk: any, enc: any, cb: any) {
    this.push(this.update(chunk, enc === "buffer" ? undefined : enc));
    cb();
  }
  _flush(cb: any) {
    try {
      this.push(this.final());
    } catch (e) {
      cb(e);
      return;
    }
    cb();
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
  return ["prime256v1", "secp384r1", "secp521r1"];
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
    if (k.kind.startsWith("ML-KEM")) return mlkemExport(k, options);
    const format = options.format ?? "pem";
    if (format === "jwk") {
      if (options.passphrase !== undefined || options.cipher !== undefined) {
        throw nodeError(TypeError, "ERR_CRYPTO_INCOMPATIBLE_KEY_OPTIONS", "The selected key encoding jwk does not support encryption.");
      }
      return native(() => ck.exportKey(k.h, "jwk"));
    }
    const type = options.type;
    const want = k.priv ? "pkcs8" : "spki";
    const pkcs1 = type === "pkcs1" && k.kind === "RSA";
    const sec1 = type === "sec1" && k.kind === "ECDSA" && k.priv;
    if (type !== want && !pkcs1 && !sec1) {
      if (type === "sec1" || type === "pkcs1") notProvidedKey("The " + type + " encoding of this key");
      throw argValue("options.type", type);
    }
    // JS11.4e: a private key encrypted by options.cipher and options.passphrase
    let cipher: string | undefined, pass: Uint8Array | undefined;
    if (k.priv && (options.cipher !== undefined || options.passphrase !== undefined)) {
      if (options.cipher === undefined || typeof options.cipher !== "string") {
        throw nodeError(TypeError, "ERR_INVALID_ARG_VALUE", "The property 'options.cipher' is invalid. Received " + (options.cipher === undefined ? "undefined" : String(options.cipher)));
      }
      cipher = cipherName(options.cipher);
      if (options.passphrase === undefined) throw nodeError(TypeError, "ERR_INVALID_ARG_VALUE", "The property 'options.passphrase' is invalid. Received undefined");
      pass = passphraseOf(options.passphrase, "options.passphrase");
      if (format === "der" && type !== "pkcs8") {
        throw nodeError(TypeError, "ERR_CRYPTO_INCOMPATIBLE_KEY_OPTIONS", "The selected key encoding " + type + " can only be encrypted when using PEM format.");
      }
    }
    let raw = native(() => ck.exportKey(k.h, want)) as Uint8Array;
    if (pkcs1) raw = innerKey(raw, k.priv);
    if (sec1) raw = toSec1(raw);
    if (cipher !== undefined && type === "pkcs8") raw = pkcs8Encrypt(raw, cipher, pass!);
    const der = Buffer.from(raw);
    if (format === "der") return der;
    if (format !== "pem") throw argValue("options.format", format);
    const label = cipher !== undefined && type === "pkcs8" ? "ENCRYPTED PRIVATE KEY" : (pkcs1 ? "RSA " : sec1 ? "EC " : "") + (k.priv ? "PRIVATE KEY" : "PUBLIC KEY");
    if (cipher !== undefined && type !== "pkcs8") return pemEncrypt(label, raw, cipher, pass!);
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

// ML-KEM (FIPS 203; JS11.4e): ml-kem-768 and ml-kem-1024 over the natives' crypto/mlkem. A key is its seed (private) and its
// encapsulation key; SPKI and PKCS#8 as draft-ietf-lamps-kyber-certificates write them (the OIDs 2.16.840.1.101.3.4.4.2
// and .3; the private key the 64-byte seed, [0], or the seed with its expanded key), JWK as kty AKP (pub, priv).
const mlkemOids: Record<string, number> = { "0609608648016503040402": 768, "0609608648016503040403": 1024 };
const mlkemOid = (bits: number) => Uint8Array.from(Buffer.from(bits === 768 ? "0609608648016503040402" : "0609608648016503040403", "hex"));
function mlkemBits(kind: string): number {
  return kind === "ML-KEM-768" ? 768 : 1024;
}
function mlkemWrap(bits: number, seed: Uint8Array | undefined, pub: Uint8Array): AsymmetricKeyObject {
  return wrapKey({ seed, pub }, "ML-KEM-" + bits, "", seed !== undefined);
}
function mlkemFromSeed(bits: number, seed: Uint8Array): AsymmetricKeyObject {
  const [s, pub] = native(() => ck.mlkemKeys(bits, seed));
  return mlkemWrap(bits, s, pub);
}
function mlkemExport(k: { h: any; kind: string; priv: boolean }, options: any): any {
  const bits = mlkemBits(k.kind);
  const format = options.format ?? "pem";
  if (format === "jwk") {
    const jwk: any = { kty: "AKP", alg: k.kind, pub: Buffer.from(k.h.pub).toString("base64url") };
    if (k.priv) jwk.priv = Buffer.from(k.h.seed).toString("base64url");
    return jwk;
  }
  const algId = derTLV(0x30, mlkemOid(bits));
  let der: Uint8Array;
  if (k.priv) {
    if (options.type !== "pkcs8") throw argValue("options.type", options.type);
    der = derTLV(0x30, cat(Uint8Array.from([0x02, 0x01, 0x00]), algId, derTLV(0x04, derTLV(0x80, k.h.seed))));
    if (options.cipher !== undefined || options.passphrase !== undefined) {
      if (typeof options.cipher !== "string") throw nodeError(TypeError, "ERR_INVALID_ARG_VALUE", "The property 'options.cipher' is invalid. Received undefined");
      der = pkcs8Encrypt(der, cipherName(options.cipher), passphraseOf(options.passphrase, "options.passphrase"));
    }
  } else {
    if (options.type !== "spki") throw argValue("options.type", options.type);
    der = derTLV(0x30, cat(algId, derTLV(0x03, cat(Uint8Array.from([0]), k.h.pub))));
  }
  if (format === "der") return Buffer.from(der);
  if (format !== "pem") throw argValue("options.format", format);
  const label = k.priv ? (options.cipher !== undefined ? "ENCRYPTED PRIVATE KEY" : "PRIVATE KEY") : "PUBLIC KEY";
  const b64 = Buffer.from(der).toString("base64").replace(/.{64}/g, "$&\n").replace(/\n$/, "");
  return "-----BEGIN " + label + "-----\n" + b64 + "\n-----END " + label + "-----\n";
}
// mlkemImport: an spki or pkcs8 DER of ML-KEM, else undefined (another algorithm's).
function mlkemImport(format: string, der: Uint8Array): AsymmetricKeyObject | undefined {
  try {
    const seq = derAt(der, 0);
    let e = derAt(der, seq.start);
    if (format === "pkcs8") e = derAt(der, e.end);
    const oid = derAt(der, e.start);
    const bits = mlkemOids[Buffer.from(der.subarray(oid.start - 2, oid.end)).toString("hex")];
    if (bits === undefined) return undefined;
    const body = derAt(der, e.end);
    if (format === "spki") return mlkemWrap(bits, undefined, der.slice(body.start + 1, body.end));
    const inner = der.subarray(body.start, body.end), c = derAt(inner, 0);
    let seed: Uint8Array | undefined;
    if (c.tag === 0x80) seed = inner.slice(c.start, c.end);
    else if (c.tag === 0x30) seed = inner.slice(derAt(inner, c.start).start, derAt(inner, c.start).end);
    if (seed === undefined || seed.length !== 64) notProvidedKey("An ML-KEM private key without its seed");
    return mlkemFromSeed(bits, seed!);
  } catch (e: any) {
    if (e?.code === "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM") throw e;
    return undefined;
  }
}
function mlkemJwk(data: any): AsymmetricKeyObject {
  const bits = data.alg === "ML-KEM-768" ? 768 : data.alg === "ML-KEM-1024" ? 1024 : 0;
  if (bits === 0 || typeof data.pub !== "string") throw nodeError(TypeError, "ERR_CRYPTO_INVALID_JWK", "Invalid JWK data");
  const pub = Uint8Array.from(Buffer.from(data.pub, "base64url"));
  if (typeof data.priv === "string") {
    const k = mlkemFromSeed(bits, Uint8Array.from(Buffer.from(data.priv, "base64url")));
    if (!Buffer.from(handleOf.get(k)!.h.pub).equals(Buffer.from(pub))) throw nodeError(TypeError, "ERR_CRYPTO_INVALID_JWK", "Invalid JWK data");
    return k;
  }
  native(() => ck.mlkemEncapsulate(bits, pub));
  return mlkemWrap(bits, undefined, pub);
}

// importAny: a key of unknown kind in the format (spki, pkcs8, jwk), each kind tried in turn.
function importAny(format: string, data: any, wantPrivate: boolean | undefined): AsymmetricKeyObject {
  // JS11.4e: ML-KEM's keys first
  if (format === "jwk" && data !== null && typeof data === "object" && data.kty === "AKP") return mlkemJwk(data);
  if (format !== "jwk") {
    const m = mlkemImport(format, data);
    if (m !== undefined) return m;
  }
  let tries: [string, string][];
  if (format === "jwk") {
    if (data === null || typeof data !== "object") throw argType("key.key", "of type object", data);
    if (data.kty === "RSA") tries = [["RSA", ""]];
    else if (data.kty === "EC") {
      tries = [["ECDSA", curveOf(data.crv)]];
      // JS11.4e: a private JWK's d must give its public point (x, y)
      if (typeof data.d === "string" && typeof data.x === "string" && typeof data.y === "string") {
        let pub: Uint8Array | undefined;
        try {
          pub = ck.ecdhKeys(curveOf(data.crv), Uint8Array.from(Buffer.from(data.d, "base64url")))[1];
        } catch {}
        const want = concat([Uint8Array.of(4), Uint8Array.from(Buffer.from(data.x, "base64url")), Uint8Array.from(Buffer.from(data.y, "base64url"))]);
        if (pub !== undefined && !Buffer.from(pub).equals(Buffer.from(want))) throw nodeError(TypeError, "ERR_CRYPTO_INVALID_JWK", "Invalid JWK EC key");
      }
    }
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
  if (s.kind.startsWith("ML-KEM")) return mlkemWrap(mlkemBits(s.kind), undefined, s.h.pub);
  const jwk: any = native(() => ck.exportKey(s.h, "jwk"));
  for (const f of ["d", "p", "q", "dp", "dq", "qi"]) delete jwk[f];
  const [h] = native(() => ck.importKey(s.kind, s.curve, "jwk", jwk));
  return wrapKey(h, s.kind, s.curve, false);
}

function prepareKey(key: any, wantPrivate: boolean): AsymmetricKeyObject {
  if (key instanceof AsymmetricKeyObject) return key;
  if (key instanceof KeyObject) throw argValue("key", key, "is invalid");
  let format = "pem", type: any, data: any = key, encoding: any, passphrase: Uint8Array | undefined;
  if (key !== null && typeof key === "object" && !ArrayBuffer.isView(key) && !(key instanceof ArrayBuffer)) {
    if (key.key instanceof AsymmetricKeyObject) return key.key;
    if (Object.prototype.toString.call(key) === "[object CryptoKey]") notProvidedKey("A CryptoKey as a key");
    data = key.key;
    format = key.format ?? "pem";
    type = key.type;
    encoding = key.encoding;
    const pp = key.passphrase;
    if (pp !== undefined) passphrase = passphraseOf(pp);
  }
  if (format === "jwk") return importAny("jwk", data, data && data.d !== undefined ? true : wantPrivate ? true : undefined);
  if (typeof data !== "string" && !ArrayBuffer.isView(data) && !(data instanceof ArrayBuffer)) {
    throw argType("key", "of type string or an instance of ArrayBuffer, Buffer, TypedArray, DataView, KeyObject, or CryptoKey", data);
  }
  if (format === "der") {
    const der = Uint8Array.from(bytes(data, encoding));
    if (type === "pkcs8" && isEncryptedPkcs8(der)) return importDecrypted(() => pkcs8Decrypt(der, passphrase));
    if (type === "pkcs1") return wantPrivate ? importAny("pkcs8", pkcs1ToPkcs8(der), true) : importAny("spki", pkcs1ToSpki(der), false);
    if (type === "sec1") return importAny("pkcs8", sec1ToPkcs8(der), true);
    if (type !== "spki" && type !== "pkcs8") throw argValue("key.type", type);
    return importAny(type, der, type === "pkcs8");
  }
  if (format !== "pem") throw argValue("key.format", format);
  const text = typeof data === "string" && (encoding === undefined || encoding === "utf8") ? data : Buffer.from(bytes(data, encoding)).toString("latin1");
  const legacy = pemDecrypt(text, passphrase);
  if (legacy !== undefined) {
    if (/-----BEGIN RSA PRIVATE KEY-----/.test(text)) return importDecrypted(() => pkcs1ToPkcs8(legacy));
    if (/-----BEGIN EC PRIVATE KEY-----/.test(text)) return importDecrypted(() => sec1ToPkcs8(legacy));
    return importDecrypted(() => legacy);
  }
  const { label, der } = pemBlock(text);
  if (label === "ENCRYPTED PRIVATE KEY") return importDecrypted(() => pkcs8Decrypt(der, passphrase));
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

// Encrypted private keys (JS11.4e): PKCS#8's EncryptedPrivateKeyInfo with PBES2 (RFC 8018 §6.2: PBKDF2 with HMAC-SHA-256,
// AES-CBC), and the traditional PEM encryption of pkcs1 and sec1 keys (RFC 1421's Proc-Type and DEK-Info headers, the key
// from MD5 over the passphrase and the IV's first 8 bytes, OpenSSL's EVP_BytesToKey with one iteration).
const pbeCiphers: Record<string, [number, number[]]> = {
  "aes-128-cbc": [16, [0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x01, 0x02]],
  "aes-192-cbc": [24, [0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x01, 0x16]],
  "aes-256-cbc": [32, [0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x01, 0x2a]],
};
const oidPbes2 = [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x05, 0x0d];
const oidPbkdf2 = [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x05, 0x0c];
const prfOids: Record<string, string> = { "2a864886f70d0207": "sha1", "2a864886f70d0208": "sha224", "2a864886f70d0209": "sha256", "2a864886f70d020a": "sha384", "2a864886f70d020b": "sha512" };
const derOid = (o: number[]) => derTLV(0x06, Uint8Array.from(o));
function derInteger(n: number): Uint8Array {
  const b: number[] = [];
  for (let v = n; v > 0; v = Math.floor(v / 256)) b.unshift(v & 0xff);
  if (b.length === 0 || b[0] & 0x80) b.unshift(0);
  return derTLV(0x02, Uint8Array.from(b));
}
function passphraseOf(p: any, name = "passphrase"): Uint8Array {
  const b = Uint8Array.from(bytes(p, undefined, name));
  if (b.length > 1024) throw nodeError(Error, "ERR_OSSL_PEM_BAD_PASSWORD_READ", "error:1E08010C:DECODER routines::unsupported");
  return b;
}
const badDecrypt = () => nodeError(Error, "ERR_OSSL_BAD_DECRYPT", "error:1C800064:Provider routines::bad decrypt");
function cbc(cipher: string, enc: boolean, key: Uint8Array, iv: Uint8Array, data: Uint8Array): Uint8Array {
  try {
    const c = enc ? createCipheriv(cipher, key, iv) : createDecipheriv(cipher, key, iv);
    return concat([c.update(data), c.final()]);
  } catch {
    throw badDecrypt();
  }
}
function cipherName(cipher: any): string {
  const n = String(cipher).toLowerCase();
  if (pbeCiphers[n] === undefined) throw nodeError(TypeError, "ERR_CRYPTO_UNKNOWN_CIPHER", "Unknown cipher");
  return n;
}
function pkcs8Encrypt(der: Uint8Array, cipher: string, pass: Uint8Array): Uint8Array {
  const [klen, oid] = pbeCiphers[cipher];
  const salt = Uint8Array.from(randomBytes(16)), iv = Uint8Array.from(randomBytes(16)), iter = 2048;
  const key = Uint8Array.from(pbkdf2Sync(pass, salt, iter, klen, "sha256"));
  const kdf = derTLV(0x30, cat(derOid(oidPbkdf2), derTLV(0x30, cat(derTLV(0x04, salt), derInteger(iter), derTLV(0x30, cat(derOid([0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x02, 0x09]), Uint8Array.from([5, 0])))))));
  const scheme = derTLV(0x30, cat(derOid(oid), derTLV(0x04, iv)));
  const alg = derTLV(0x30, cat(derOid(oidPbes2), derTLV(0x30, cat(kdf, scheme))));
  return derTLV(0x30, cat(alg, derTLV(0x04, cbc(cipher, true, key, iv, der))));
}
// isEncryptedPkcs8: an EncryptedPrivateKeyInfo's first member is the AlgorithmIdentifier (a SEQUENCE), a PrivateKeyInfo's
// its version (an INTEGER).
function isEncryptedPkcs8(der: Uint8Array): boolean {
  try {
    const seq = derAt(der, 0);
    return seq.tag === 0x30 && derAt(der, seq.start).tag === 0x30;
  } catch {
    return false;
  }
}
function pkcs8Decrypt(der: Uint8Array, pass: Uint8Array | undefined): Uint8Array {
  if (pass === undefined) throw nodeError(TypeError, "ERR_MISSING_PASSPHRASE", "Passphrase required for encrypted key");
  const hex = (a: number, b: number) => Buffer.from(der.subarray(a, b)).toString("hex");
  const unsupported = () => nodeError(Error, "ERR_OSSL_UNSUPPORTED", "error:1E08010C:DECODER routines::unsupported");
  const top = derAt(der, 0), alg = derAt(der, top.start), data = derAt(der, alg.end);
  const oid = derAt(der, alg.start);
  if (hex(oid.start, oid.end) !== Buffer.from(oidPbes2).toString("hex")) throw unsupported();
  const params = derAt(der, oid.end), kdf = derAt(der, params.start), scheme = derAt(der, kdf.end);
  const kdfOid = derAt(der, kdf.start);
  if (hex(kdfOid.start, kdfOid.end) !== Buffer.from(oidPbkdf2).toString("hex")) throw unsupported();
  const kp = derAt(der, kdfOid.end), salt = derAt(der, kp.start), iterE = derAt(der, salt.end);
  let iter = 0;
  for (let i = iterE.start; i < iterE.end; i++) iter = iter * 256 + der[i];
  let prf = "sha1", i = iterE.end;
  while (i < kp.end) {
    const e = derAt(der, i);
    if (e.tag === 0x30) {
      const po = derAt(der, e.start);
      prf = prfOids[hex(po.start, po.end)] ?? "";
      if (prf === "") throw unsupported();
    }
    i = e.end;
  }
  const so = derAt(der, scheme.start), ivE = derAt(der, so.end);
  const soHex = hex(so.start, so.end);
  const cipher = Object.keys(pbeCiphers).find((c) => Buffer.from(pbeCiphers[c][1]).toString("hex") === soHex);
  if (cipher === undefined) throw unsupported();
  const key = Uint8Array.from(pbkdf2Sync(pass, der.subarray(salt.start, salt.end), iter, pbeCiphers[cipher][0], prf));
  return cbc(cipher, false, key, der.slice(ivE.start, ivE.end), der.subarray(data.start, data.end));
}
function bytesToKey(pass: Uint8Array, salt: Uint8Array, len: number): Uint8Array {
  const parts: Uint8Array[] = [];
  let prev = new Uint8Array(0), n = 0;
  while (n < len) {
    prev = Uint8Array.from(createHash("md5").update(concat([prev, pass, salt])).digest());
    parts.push(prev);
    n += prev.length;
  }
  return concat(parts).slice(0, len);
}
function pemEncrypt(label: string, der: Uint8Array, cipher: string, pass: Uint8Array): string {
  const iv = Uint8Array.from(randomBytes(16));
  const body = cbc(cipher, true, bytesToKey(pass, iv.subarray(0, 8), pbeCiphers[cipher][0]), iv, der);
  const b64 = Buffer.from(body).toString("base64").replace(/.{64}/g, "$&\n").replace(/\n$/, "");
  return "-----BEGIN " + label + "-----\nProc-Type: 4,ENCRYPTED\nDEK-Info: " + cipher.toUpperCase() + "," + Buffer.from(iv).toString("hex").toUpperCase() +
    "\n\n" + b64 + "\n-----END " + label + "-----\n";
}
// pemDecrypt: a traditional PEM block's DER, decrypted when its headers say it is encrypted.
function pemDecrypt(text: string, pass: Uint8Array | undefined): Uint8Array | undefined {
  const m = /-----BEGIN ([A-Z0-9 ]+)-----\r?\n((?:[A-Za-z-]+:[^\n]*\n)+)\r?\n?([\s\S]*?)-----END \1-----/.exec(text);
  if (!m || !/Proc-Type: 4,ENCRYPTED/.test(m[2])) return undefined;
  const dek = /DEK-Info: ([A-Za-z0-9-]+),([0-9A-Fa-f]+)/.exec(m[2]);
  if (pass === undefined) throw nodeError(TypeError, "ERR_MISSING_PASSPHRASE", "Passphrase required for encrypted key");
  const cipher = dek ? dek[1].toLowerCase() : "";
  if (pbeCiphers[cipher] === undefined) throw nodeError(Error, "ERR_OSSL_UNSUPPORTED", "error:1E08010C:DECODER routines::unsupported");
  const iv = Uint8Array.from(Buffer.from(dek![2], "hex"));
  const body = Uint8Array.from(Buffer.from(m[3].replace(/[^A-Za-z0-9+/=]/g, ""), "base64"));
  return cbc(cipher, false, bytesToKey(pass, iv.subarray(0, 8), pbeCiphers[cipher][0]), iv, body);
}
// importDecrypted: a decrypted key imported; one that does not parse was decrypted by a wrong passphrase.
function importDecrypted(der: () => Uint8Array): AsymmetricKeyObject {
  const d = der();
  try {
    return importAny("pkcs8", d, true);
  } catch {
    throw badDecrypt();
  }
}
// toSec1: a PKCS#8 EC key's ECPrivateKey with its curve's OID ([0] parameters, which PKCS#8 keeps in the AlgorithmIdentifier).
function toSec1(pkcs8: Uint8Array): Uint8Array {
  const seq = derAt(pkcs8, 0), ver = derAt(pkcs8, seq.start), alg = derAt(pkcs8, ver.end), inner = derAt(pkcs8, alg.end);
  const curve = derAt(pkcs8, derAt(pkcs8, alg.start).end);
  const ec = pkcs8.subarray(inner.start, inner.end), es = derAt(ec, 0);
  const parts: Uint8Array[] = [];
  let i = es.start, hasCurve = false;
  while (i < es.end) {
    const e = derAt(ec, i);
    if (e.tag === 0xa0) hasCurve = true;
    if (e.tag === 0xa1 && !hasCurve) { parts.push(derTLV(0xa0, pkcs8.slice(curve.start - 2, curve.end))); hasCurve = true; }
    parts.push(ec.slice(i, e.end));
    if (e.tag === 0x04 && i + (e.end - i) === es.end && !hasCurve) { parts.push(derTLV(0xa0, pkcs8.slice(curve.start - 2, curve.end))); hasCurve = true; }
    i = e.end;
  }
  return derTLV(0x30, cat(...parts));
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
  if (type === "ml-kem-768" || type === "ml-kem-1024") {
    const [seed, pub] = native(() => ck.mlkemKeys(type === "ml-kem-768" ? 768 : 1024, new Uint8Array(0)));
    const b = type === "ml-kem-768" ? 768 : 1024;
    return { publicKey: encodeKey(mlkemWrap(b, undefined, pub), options?.publicKeyEncoding), privateKey: encodeKey(mlkemWrap(b, seed, pub), options?.privateKeyEncoding) };
  }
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
// JS11.4e: SHA-224, MD5 and SHA-3 too, and the RSA- and WithRSAEncryption spellings of a signature's digest.
const webHash: Record<string, string> = { sha1: "SHA-1", sha224: "SHA-224", sha256: "SHA-256", sha384: "SHA-384", sha512: "SHA-512", md5: "MD5",
  "sha3-256": "SHA3-256", "sha3-384": "SHA3-384", "sha3-512": "SHA3-512" };
const hashLen: Record<string, number> = { "SHA-1": 20, "SHA-224": 28, "SHA-256": 32, "SHA-384": 48, "SHA-512": 64, "MD5": 16, "SHA3-256": 32, "SHA3-384": 48, "SHA3-512": 64 };
function sigHash(alg: any): string {
  const a = String(alg).toLowerCase(), rw = /^(md5|sha1|sha224|sha256|sha384|sha512)withrsaencryption$/.exec(a);
  const n = rw ? rw[1] : a === "rsa-md5" ? "md5" : digestName(String(alg));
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
  const o = key !== null && typeof key === "object" && !(key instanceof KeyObject) && !ArrayBuffer.isView(key) && !(key instanceof ArrayBuffer) ? key : {};
  // JS11.4e: dsaEncoding is der or ieee-p1363
  const de = o.dsaEncoding;
  if (de !== undefined && de !== "der" && de !== "ieee-p1363") {
    throw nodeError(TypeError, "ERR_INVALID_ARG_VALUE", "The property 'options.dsaEncoding' is invalid. Received " + (typeof de === "string" ? "'" + de + "'" : String(de)));
  }
  return o;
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

// Sign and Verify are Writables, as Node's are (JS11.4e: _write)
class SignBase extends (Writable as any) {
  #alg: string;
  #parts: Uint8Array[] = [];
  constructor(alg: any, options?: any) {
    super(options);
    if (typeof alg !== "string") throw argType("algorithm", "of type string", alg);
    if (digestName(alg) === undefined && !/^((md5|sha1|sha224|sha256|sha384|sha512)withrsaencryption|rsa-md5)$/i.test(alg)) throw new Error("Invalid digest: " + alg);
    this.#alg = alg;
  }
  _write(chunk: any, enc: any, cb: any) {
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
  if (padding === constants.RSA_PKCS1_PADDING || padding === constants.RSA_NO_PADDING) return rsaPadded(enc, !enc, key, buffer, wantPrivate);
  if (padding !== constants.RSA_PKCS1_OAEP_PADDING) notProvidedKey("RSA's padding " + padding);
  let hash: string;
  try {
    hash = sigHash(o.oaepHash ?? "sha1");
  } catch {
    throw nodeError(Error, "ERR_OSSL_EVP_INVALID_DIGEST", "error:0300009B:digital envelope routines::invalid digest");
  }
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

// RSA's PKCS#1 v1.5 padding (RFC 8017 §7.2 and §8.2's encodings, types 2 and 1) and no padding (JS11.4e): raw RSA over the
// key's JWK members by the natives' modular exponentiation.
function rsaRaw(k: AsymmetricKeyObject, usePrivate: boolean, m: Uint8Array): Uint8Array {
  const s = handleOf.get(k)!;
  if (s.kind !== "RSA") throw nodeError(Error, "ERR_CRYPTO_OPERATION_FAILED", "Operation not supported for this key type");
  const jwk: any = native(() => ck.exportKey(s.h, "jwk"));
  const b64 = (x: string) => Uint8Array.from(Buffer.from(x, "base64url"));
  const n = b64(jwk.n);
  const out = ck.modExp(m, b64(usePrivate ? jwk.d : jwk.e), n) as Uint8Array;
  const r = new Uint8Array(n.length);
  r.set(out, n.length - out.length);
  return r;
}
function rsaModLen(k: AsymmetricKeyObject): number {
  const jwk: any = native(() => ck.exportKey(handleOf.get(k)!.h, "jwk"));
  return Buffer.from(jwk.n, "base64url").length;
}
function rsaPadded(enc: boolean, usePrivate: boolean, key: any, buffer: any, wantPrivate: boolean): Buffer {
  const o = keyOptions(key);
  let k = prepareKey(key, wantPrivate);
  if (!usePrivate && k.type === "private") k = toPublic(k);
  if (handleOf.get(k)!.kind !== "RSA") throw nodeError(Error, "ERR_CRYPTO_OPERATION_FAILED", "Operation not supported for this key type");
  const padding = o.padding ?? (usePrivate === enc ? constants.RSA_PKCS1_PADDING : constants.RSA_PKCS1_OAEP_PADDING);
  const data = Uint8Array.from(bytes(buffer, o.encoding, "buffer"));
  const kl = rsaModLen(k);
  const fail = (m: string) => nodeError(Error, "ERR_OSSL_RSA_" + m.toUpperCase().replace(/ /g, "_"), "error:0400006E:RSA routines::" + m);
  if (padding === constants.RSA_NO_PADDING) {
    if (data.length !== kl) throw nodeError(Error, "ERR_OSSL_RSA_DATA_TOO_LARGE_FOR_KEY_SIZE", "error:0200006E:rsa routines::data too large for key size");
    return Buffer.from(rsaRaw(k, usePrivate, data));
  }
  if (padding !== constants.RSA_PKCS1_PADDING) notProvidedKey("RSA's padding " + padding);
  if (enc) {
    if (data.length > kl - 11) throw nodeError(Error, "ERR_OSSL_RSA_DATA_TOO_LARGE_FOR_KEY_SIZE", "error:0200006E:rsa routines::data too large for key size");
    const em = new Uint8Array(kl);
    em[1] = usePrivate ? 1 : 2;
    const ps = em.subarray(2, kl - data.length - 1);
    if (usePrivate) ps.fill(0xff);
    else for (let i = 0; i < ps.length; i++) { let b = 0; while (b === 0) b = randomBytes(1)[0]; ps[i] = b; }
    em.set(data, kl - data.length);
    return Buffer.from(rsaRaw(k, usePrivate, em));
  }
  if (data.length !== kl) throw fail("data len not equal to mod len");
  const em = rsaRaw(k, usePrivate, data);
  const type = usePrivate ? 2 : 1;
  let i = 2;
  if (em[0] !== 0 || em[1] !== type) throw fail(type === 1 ? "invalid padding" : "padding check failed");
  while (i < em.length && em[i] !== 0) {
    if (type === 1 && em[i] !== 0xff) throw fail("bad pad byte count");
    i++;
  }
  if (i === em.length || i < 10) throw fail(type === 1 ? "bad pad byte count" : "padding check failed");
  return Buffer.from(em.subarray(i + 1));
}

// scrypt (RFC 7914, the natives' kdf.go): options N (or cost), r (blockSize), p (parallelization) and maxmem, as Node's.
function scryptArgs(password: any, salt: any, keylen: any, options: any): [Uint8Array, Uint8Array, number, number, number, number] {
  // the buffers are taken as views first and copied once the options are read (a getter may detach them)
  const pwv = bytes(password, undefined, "password"), slv = bytes(salt, undefined, "salt");
  validateInteger(keylen, "keylen", 0, 2147483647);
  const o = options ?? {};
  const pick = (a: string, b: string, d: number) => {
    if (o[a] !== undefined && o[b] !== undefined) throw nodeError(TypeError, "ERR_INCOMPATIBLE_OPTION_PAIR", 'Option "' + a + '" cannot be used in combination with option "' + b + '"');
    const v = o[a] ?? o[b] ?? d;
    validateInteger(v, b, 0, 2147483647);
    return v;
  };
  const N = pick("N", "cost", 16384), r = pick("r", "blockSize", 8), p = pick("p", "parallelization", 1);
  const maxmem = o.maxmem ?? 32 << 20;
  validateInteger(maxmem, "maxmem", 0, Number.MAX_SAFE_INTEGER);
  if (N < 2 || (N & (N - 1)) !== 0 || r < 1 || p < 1 || 128 * N * r > maxmem) {
    throw nodeError(RangeError, "ERR_CRYPTO_INVALID_SCRYPT_PARAMS", "Invalid scrypt params: error:030000E8:digital envelope routines::memory limit exceeded");
  }
  return [Uint8Array.from(pwv), Uint8Array.from(slv), N, r, p, keylen];
}
export function scryptSync(password: any, salt: any, keylen: any, options?: any): Buffer {
  const [pw, sl, N, r, p, len] = scryptArgs(password, salt, keylen, options);
  return Buffer.from(native(() => ck.scrypt(pw, sl, N, r, p, len)) as Uint8Array);
}
export function scrypt(password: any, salt: any, keylen: any, options: any, cb?: any): void {
  if (typeof options === "function") { cb = options; options = undefined; }
  const args = scryptArgs(password, salt, keylen, options);
  validateFunction(cb, "callback");
  // the output is allocated before the job, as Bun does: over Bun's synthetic memory limit (its test flag
  // BUN_FEATURE_FLAG_SYNTHETIC_MEMORY_LIMIT, honoured here alone) the allocation fails and the call throws
  const limit = Number(g.process?.env?.BUN_FEATURE_FLAG_SYNTHETIC_MEMORY_LIMIT);
  if (limit > 0 && args[5] > limit) throw nodeError(RangeError, "ERR_OUT_OF_MEMORY", "Out of memory");
  later(() => {
    let out: Buffer;
    try {
      out = Buffer.from(native(() => ck.scrypt(...args)) as Uint8Array);
    } catch (e) {
      cb(e);
      return;
    }
    cb(null, out);
  });
}

// Argon2 (RFC 9106, the natives' kdf.go): crypto.argon2Sync and argon2 as Node's documentation states them.
function argon2Args(algorithm: any, parameters: any): any[] {
  if (typeof algorithm !== "string") throw argType("algorithm", "of type string", algorithm);
  const type = ["argon2d", "argon2i", "argon2id"].indexOf(algorithm);
  if (type < 0) throw argValue("algorithm", algorithm, "must be one of: 'argon2d', 'argon2i', 'argon2id'");
  if (parameters === null || typeof parameters !== "object") throw argType("parameters", "of type object", parameters);
  const buf = (name: string, optional: boolean) => {
    const v = parameters[name];
    if (v === undefined && optional) return new Uint8Array(0);
    if (typeof v !== "string" && !ArrayBuffer.isView(v) && !(v instanceof ArrayBuffer) && !(typeof SharedArrayBuffer !== "undefined" && v instanceof SharedArrayBuffer)) {
      throw argType("parameters." + name, "of type string or an instance of ArrayBuffer, Buffer, TypedArray, or DataView", v);
    }
    if (typeof v === "string") return Uint8Array.from(Buffer.from(v, "utf8"));
    try {
      return v instanceof ArrayBuffer || (typeof SharedArrayBuffer !== "undefined" && v instanceof SharedArrayBuffer)
        ? Uint8Array.from(new Uint8Array(v)) : Uint8Array.from(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
    } catch {
      return new Uint8Array(0);
    }
  };
  const message = buf("message", false), nonce = buf("nonce", false);
  const num = (name: string) => {
    const v = parameters[name];
    if (typeof v !== "number") throw argType("parameters." + name, "of type number", v);
    return v;
  };
  const parallelism = num("parallelism"), tagLength = num("tagLength"), memory = num("memory"), passes = num("passes");
  const secret = buf("secret", true), associatedData = buf("associatedData", true);
  const U32 = 4294967295;
  if (nonce.length < 8 || nonce.length > U32) throw outOfRange("parameters.nonce.byteLength", ">= 8 && <= " + U32, nonce.length);
  validateInteger(parallelism, "parameters.parallelism", 1, 16777215);
  validateInteger(tagLength, "parameters.tagLength", 4, U32);
  validateInteger(memory, "parameters.memory", 8 * parallelism, U32);
  validateInteger(passes, "parameters.passes", 1, U32);
  return [type, message, nonce, secret, associatedData, parallelism, memory, passes, tagLength];
}
export function argon2Sync(algorithm: any, parameters: any): Buffer {
  const a = argon2Args(algorithm, parameters);
  return Buffer.from(ck.argon2(...a) as Uint8Array);
}
export function argon2(algorithm: any, parameters: any, cb: any): void {
  const a = argon2Args(algorithm, parameters);
  validateFunction(cb, "callback");
  later(() => cb(null, Buffer.from(ck.argon2(...a) as Uint8Array)));
}

// ECDH (JS11.4e): createECDH over crypto/ecdh, its points in SEC 1's formats (uncompressed, compressed, hybrid).
function ecdhIn(key: any, enc: any, name = "key"): Uint8Array {
  return Uint8Array.from(bytes(key, enc, name));
}
function ecdhFormat(format: any): string {
  if (format === undefined || format === null) return "uncompressed";
  if (format !== "uncompressed" && format !== "compressed" && format !== "hybrid") {
    throw nodeError(TypeError, "ERR_CRYPTO_ECDH_INVALID_FORMAT", "Invalid ECDH format: " + format);
  }
  return format;
}
function ecdhErr(e: any): never {
  const m = String(e?.message ?? e);
  if (/Public key is not valid/.test(m)) throw nodeError(Error, "ERR_CRYPTO_ECDH_INVALID_PUBLIC_KEY", "Public key is not valid for specified curve");
  throw nodeError(Error, "ERR_CRYPTO_INVALID_KEYTYPE", m);
}
export class ECDH {
  #curve: string;
  #priv: Uint8Array | undefined;
  #pub: Uint8Array | undefined;
  constructor(curve: any) {
    if (typeof curve !== "string") throw argType("curve", "of type string", curve);
    if (ecdhCurveOf(curve) === undefined) throw nodeError(TypeError, "ERR_CRYPTO_INVALID_CURVE", "Invalid EC curve name");
    this.#curve = ecdhCurveOf(curve)!;
  }
  generateKeys(enc?: any, format?: any): any {
    const [priv, pub] = ck.ecdhKeys(this.#curve, new Uint8Array(0));
    this.#priv = priv;
    this.#pub = pub;
    return this.getPublicKey(enc, format);
  }
  computeSecret(key: any, inEnc?: any, outEnc?: any): any {
    const pub = ecdhIn(key, inEnc);
    if (this.#priv === undefined) throw nodeError(Error, "ERR_CRYPTO_INVALID_STATE", "Invalid state for operation computeSecret");
    let s: Uint8Array;
    try {
      s = ck.ecdhSecret(this.#curve, this.#priv, pub);
    } catch (e) {
      ecdhErr(e);
    }
    return out(s!, outEnc);
  }
  getPublicKey(enc?: any, format?: any): any {
    if (this.#pub === undefined) throw nodeError(Error, "ERR_CRYPTO_ECDH_INVALID_PUBLIC_KEY", "Failed to get ECDH public key");
    const f = ecdhFormat(format);
    return out(f === "uncompressed" ? this.#pub : ck.ecPoint(this.#curve, this.#pub, f), enc);
  }
  getPrivateKey(enc?: any): any {
    if (this.#priv === undefined) throw nodeError(Error, "ERR_CRYPTO_ECDH_INVALID_PUBLIC_KEY", "Failed to get ECDH private key");
    return out(this.#priv, enc);
  }
  setPrivateKey(key: any, enc?: any): this {
    let k = ecdhIn(key, enc);
    const size = ecdhSizes[this.#curve];
    if (k.length < size && k.length > 0) { const p = new Uint8Array(size); p.set(k, size - k.length); k = p; }
    try {
      const [priv, pub] = ck.ecdhKeys(this.#curve, k);
      this.#priv = priv;
      this.#pub = pub;
    } catch {
      throw nodeError(Error, "ERR_CRYPTO_INVALID_KEYTYPE", "Private key is not valid for specified curve.");
    }
    return this;
  }
  setPublicKey(key: any, enc?: any): this {
    try {
      this.#pub = ck.ecPoint(this.#curve, ecdhIn(key, enc), "uncompressed");
    } catch (e) {
      ecdhErr(e);
    }
    return this;
  }
  static convertKey(key: any, curve: any, inEnc?: any, outEnc?: any, format?: any): any {
    if (typeof curve !== "string") throw argType("curve", "of type string", curve);
    const c = ecdhCurveOf(curve);
    if (c === undefined) throw nodeError(TypeError, "ERR_CRYPTO_INVALID_CURVE", "Invalid EC curve name");
    let p: Uint8Array;
    try {
      p = ck.ecPoint(c, ecdhIn(key, inEnc), ecdhFormat(format));
    } catch (e: any) {
      if (e?.code) throw e;
      throw nodeError(Error, "ERR_CRYPTO_ECDH_INVALID_PUBLIC_KEY", "Public key is not valid for specified curve");
    }
    return out(p!, outEnc);
  }
}
const ecdhSizes: Record<string, number> = { "prime256v1": 32, "secp384r1": 48, "secp521r1": 66 };
function ecdhCurveOf(name: string): string | undefined {
  const m: Record<string, string> = { "prime256v1": "prime256v1", "secp256r1": "prime256v1", "P-256": "prime256v1", "secp384r1": "secp384r1", "P-384": "secp384r1", "secp521r1": "secp521r1", "P-521": "secp521r1" };
  return m[name];
}
export function createECDH(curve: any): ECDH {
  return new ECDH(curve);
}
export function privateEncrypt(key: any, buffer: any): Buffer {
  return rsaPadded(true, true, key, buffer, true);
}
export function publicDecrypt(key: any, buffer: any): Buffer {
  return rsaPadded(false, false, key, buffer, false);
}

// Finite-field Diffie-Hellman (JS11.4e): the natives' modular exponentiation over BigInts. The groups are RFC 2409's (modp1,
// modp2) and RFC 3526's (modp5, modp14 to modp18), each made from its formula, 2^n - 2^(n-64) - 1 + 2^64 * (floor(2^(n-130)
// pi) + k), with pi by Machin's formula; generator 2. A prime of a given length is a random probable prime (Miller-Rabin).
const bnOf = (b: Uint8Array): bigint => (b.length === 0 ? 0n : BigInt("0x" + Buffer.from(b).toString("hex")));
function bnBytes(x: bigint, len = 0): Uint8Array {
  let h = x.toString(16);
  if (h.length % 2) h = "0" + h;
  const b = Uint8Array.from(Buffer.from(x === 0n && len === 0 ? "" : h, "hex"));
  if (b.length >= len) return b;
  const out = new Uint8Array(len);
  out.set(b, len - b.length);
  return out;
}
const bnExp = (b: bigint, e: bigint, m: bigint): bigint => bnOf(ck.modExp(bnBytes(b), bnBytes(e), bnBytes(m)));
let piCache: [number, bigint] | undefined;
function piScaled(bits: number): bigint {
  if (piCache !== undefined && piCache[0] >= bits) return piCache[1] >> BigInt(piCache[0] - bits);
  const guard = 64n, s = 1n << (BigInt(bits) + guard);
  const atanInv = (x: bigint) => {
    let sum = 0n, term = s / x, k = 1n, sign = 1n;
    const x2 = x * x;
    while (term !== 0n) {
      sum += sign * (term / k);
      term /= x2;
      k += 2n;
      sign = -sign;
    }
    return sum;
  };
  const pi = (16n * atanInv(5n) - 4n * atanInv(239n)) >> guard;
  piCache = [bits, pi];
  return pi;
}
const modpGroups: Record<string, [number, number]> = {
  modp1: [768, 149686], modp2: [1024, 129093], modp5: [1536, 741804], modp14: [2048, 124476], modp15: [3072, 1690314],
  modp16: [4096, 240904], modp17: [6144, 929484], modp18: [8192, 4743158],
};
function modpPrime(name: string): bigint {
  const [n, k] = modpGroups[name];
  const N = BigInt(n);
  return (1n << N) - (1n << (N - 64n)) - 1n + (1n << 64n) * (piScaled(n - 130) + BigInt(k));
}
const smallPrimes = [3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n, 41n, 43n, 47n, 53n, 59n, 61n, 67n, 71n, 73n, 79n, 83n, 89n, 97n];
function isProbablePrime(n: bigint, rounds = 20): boolean {
  if (n < 2n) return false;
  if (n === 2n) return true;
  if (n % 2n === 0n) return false;
  for (const p of smallPrimes) if (n % p === 0n) return n === p;
  let d = n - 1n, r = 0;
  while (d % 2n === 0n) { d /= 2n; r++; }
  const len = Math.ceil(n.toString(16).length / 2);
  for (let i = 0; i < rounds; i++) {
    const a = 2n + (bnOf(Uint8Array.from(randomBytes(len))) % (n - 3n));
    let x = bnExp(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    let composite = true;
    for (let j = 1; j < r; j++) {
      x = (x * x) % n;
      if (x === n - 1n) { composite = false; break; }
    }
    if (composite) return false;
  }
  return true;
}
function randomPrime(bits: number, safe = false): bigint {
  const len = Math.ceil(bits / 8);
  for (;;) {
    let x = bnOf(Uint8Array.from(randomBytes(len))) & ((1n << BigInt(bits)) - 1n);
    x |= (1n << BigInt(bits - 1)) | 1n;
    if (isProbablePrime(x) && (!safe || isProbablePrime((x - 1n) / 2n))) return x;
  }
}

class DiffieHellmanBase {
  #p: bigint;
  #g: bigint;
  #priv: bigint | undefined;
  #pub: bigint | undefined;
  constructor(p: bigint, g: bigint, verifyError: number) {
    this.#p = p;
    this.#g = g;
    Object.defineProperty(this, "verifyError", { value: verifyError, enumerable: true });
  }
  generateKeys(enc?: any): any {
    if (this.#priv === undefined) {
      const len = Math.ceil(this.#p.toString(16).length / 2);
      this.#priv = 2n + (bnOf(Uint8Array.from(randomBytes(len))) % (this.#p - 3n));
    }
    this.#pub = bnExp(this.#g, this.#priv, this.#p);
    return out(bnBytes(this.#pub), enc);
  }
  computeSecret(key: any, inEnc?: any, outEnc?: any): any {
    const y = bnOf(Uint8Array.from(bytes(key, inEnc, "key")));
    if (this.#priv === undefined) throw nodeError(Error, "ERR_CRYPTO_INVALID_STATE", "Invalid state for operation computeSecret");
    if (y <= 1n || y >= this.#p - 1n) throw nodeError(Error, "ERR_CRYPTO_INVALID_KEYTYPE", "Supplied key is too small");
    const len = Math.ceil(this.#p.toString(16).length / 2);
    return out(bnBytes(bnExp(y, this.#priv, this.#p), len), outEnc);
  }
  getPrime(enc?: any): any {
    return out(bnBytes(this.#p), enc);
  }
  getGenerator(enc?: any): any {
    return out(bnBytes(this.#g), enc);
  }
  getPublicKey(enc?: any): any {
    if (this.#pub === undefined) throw nodeError(Error, "ERR_CRYPTO_INVALID_STATE", "No public key - did you forget to generate one?");
    return out(bnBytes(this.#pub), enc);
  }
  getPrivateKey(enc?: any): any {
    if (this.#priv === undefined) throw nodeError(Error, "ERR_CRYPTO_INVALID_STATE", "No private key - did you forget to generate one?");
    return out(bnBytes(this.#priv), enc);
  }
  protected setKey(which: string, key: any, enc: any): void {
    const v = bnOf(Uint8Array.from(bytes(key, enc, "key")));
    if (which === "priv") this.#priv = v;
    else this.#pub = v;
  }
}
export class DiffieHellman extends DiffieHellmanBase {
  constructor(sizeOrKey: any, keyEncoding?: any, generator?: any, genEncoding?: any) {
    let p: bigint, g = 2n, ve = 0;
    if (typeof sizeOrKey === "number") {
      if (generator === undefined && keyEncoding !== undefined) { generator = keyEncoding; keyEncoding = undefined; }
      if (generator !== undefined && (typeof generator !== "number" || !Number.isInteger(generator) || generator !== (generator | 0))) {
        throw nodeError(TypeError, "ERR_INVALID_ARG_TYPE", "Second argument must be an int32");
      }
      if (!Number.isInteger(sizeOrKey) || sizeOrKey < 16 || sizeOrKey > 10000) throw nodeError(TypeError, "ERR_INVALID_ARG_VALUE", "Invalid DH parameters");
      p = randomPrime(sizeOrKey);
      g = BigInt(generator ?? 2);
    } else {
      if (keyEncoding !== undefined && typeof keyEncoding !== "string" || ArrayBuffer.isView(keyEncoding) || typeof keyEncoding === "number") {
        genEncoding = generator;
        generator = keyEncoding;
        keyEncoding = undefined;
      }
      p = bnOf(Uint8Array.from(bytes(sizeOrKey, keyEncoding, "sizeOrKey")));
      if (generator !== undefined) {
        g = typeof generator === "number" ? BigInt(Math.trunc(generator)) : bnOf(Uint8Array.from(bytes(generator, genEncoding, "generator")));
      }
      if (g < 2n) throw nodeError(Error, "ERR_OSSL_DH_BAD_GENERATOR", "error:05000066:Diffie-Hellman routines::bad generator");
      ve = g === 2n || g === 5n ? 8 : 0;
    }
    super(p, g, ve);
  }
  setPublicKey(key: any, enc?: any): this {
    this.setKey("pub", key, enc);
    return this;
  }
  setPrivateKey(key: any, enc?: any): this {
    this.setKey("priv", key, enc);
    return this;
  }
}
export class DiffieHellmanGroup extends DiffieHellmanBase {
  constructor(name: any) {
    if (typeof name !== "string") throw argType("name", "of type string", name);
    if (modpGroups[name] === undefined) throw nodeError(Error, "ERR_CRYPTO_UNKNOWN_DH_GROUP", "Unknown DH group");
    super(modpPrime(name), 2n, 8);
  }
}
export function createDiffieHellman(sizeOrKey: any, keyEncoding?: any, generator?: any, genEncoding?: any): DiffieHellman {
  return new DiffieHellman(sizeOrKey, keyEncoding, generator, genEncoding);
}
export function getDiffieHellman(name: any): DiffieHellmanGroup {
  return new DiffieHellmanGroup(name);
}
export const createDiffieHellmanGroup = getDiffieHellman;

// crypto.diffieHellman({privateKey, publicKey}): ECDH and X25519 over the keys' natives.
function dhSecret(options: any): Buffer {
  if (options === null || typeof options !== "object") throw argType("options", "of type object", options);
  const { privateKey, publicKey } = options;
  if (!(privateKey instanceof KeyObject)) throw argType("options.privateKey", "an instance of KeyObject", privateKey);
  if (!(publicKey instanceof KeyObject)) throw argType("options.publicKey", "an instance of KeyObject", publicKey);
  if (privateKey.type !== "private") throw nodeError(TypeError, "ERR_CRYPTO_INVALID_KEY_OBJECT_TYPE", "Invalid key object type " + privateKey.type + ", expected private.");
  const a = handleOf.get(privateKey), b = handleOf.get(publicKey.type === "private" ? toPublic(publicKey as any) : publicKey);
  if (!a || !b || a.kind !== b.kind || a.curve !== b.curve || (a.kind !== "ECDSA" && a.kind !== "X25519" && a.kind !== "ECDH")) {
    throw nodeError(Error, "ERR_CRYPTO_INCOMPATIBLE_KEY", "Incompatible key types for Diffie-Hellman: " + privateKey.asymmetricKeyType + " and " + publicKey.asymmetricKeyType);
  }
  return Buffer.from(native(() => ck.derive(a.h, b.h)) as Uint8Array);
}
export function diffieHellman(options: any, cb?: any): any {
  if (cb === undefined) return dhSecret(options);
  validateFunction(cb, "callback");
  let r: any, err: any = null;
  try {
    r = dhSecret(options);
  } catch (e) {
    err = e;
  }
  later(() => (err ? cb(err) : cb(null, r)));
}

// generatePrime and checkPrime (Miller-Rabin over the natives' modular exponentiation).
export function generatePrimeSync(size: any, options?: any): any {
  validateInteger(size, "size", 1, 2147483647);
  const o = options ?? {};
  const p = randomPrime(size, !!o.safe);
  if (o.bigint) return p;
  const b = bnBytes(p);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
}
export function generatePrime(size: any, options: any, cb?: any): void {
  if (typeof options === "function") { cb = options; options = undefined; }
  validateFunction(cb, "callback");
  const p = generatePrimeSync(size, options);
  later(() => cb(null, p));
}
export function checkPrimeSync(candidate: any, options?: any): boolean {
  let n: bigint;
  if (typeof candidate === "bigint") n = candidate;
  else if (ArrayBuffer.isView(candidate) || candidate instanceof ArrayBuffer) n = bnOf(Uint8Array.from(bytes(candidate, undefined, "candidate")));
  else throw argType("candidate", "of type bigint or an instance of ArrayBuffer, Buffer, TypedArray, or DataView", candidate);
  const checks = options?.checks ?? 0;
  return isProbablePrime(n, checks > 0 ? checks : 20);
}
export function checkPrime(candidate: any, options: any, cb?: any): void {
  if (typeof options === "function") { cb = options; options = undefined; }
  const r = checkPrimeSync(candidate, options);
  validateFunction(cb, "callback");
  later(() => cb(null, r));
}

// crypto.encapsulate and decapsulate (ML-KEM's, JS11.4e).
function kemKey(key: any, wantPrivate: boolean): { h: any; kind: string } {
  let k = prepareKey(key, wantPrivate);
  if (!wantPrivate && k.type === "private") k = toPublic(k);
  const s = handleOf.get(k)!;
  if (!s.kind.startsWith("ML-KEM")) throw nodeError(Error, "ERR_CRYPTO_OPERATION_FAILED", "Operation not supported for this key type");
  return s;
}
export function encapsulate(key: any, cb?: any): any {
  const s = kemKey(key, false);
  const [sharedKey, ciphertext] = native(() => ck.mlkemEncapsulate(mlkemBits(s.kind), s.h.pub));
  const r = { sharedKey: Buffer.from(sharedKey), ciphertext: Buffer.from(ciphertext) };
  if (cb === undefined) return r;
  validateFunction(cb, "callback");
  later(() => cb(null, r));
}
export function decapsulate(key: any, ciphertext: any, cb?: any): any {
  const s = kemKey(key, true);
  const ct = Uint8Array.from(bytes(ciphertext, undefined, "ciphertext"));
  const r = Buffer.from(native(() => ck.mlkemDecapsulate(mlkemBits(s.kind), s.h.seed, ct)) as Uint8Array);
  if (cb === undefined) return r;
  validateFunction(cb, "callback");
  later(() => cb(null, r));
}

function refused(name: string, why = "not provided"): () => never {
  return () => {
    throw nodeError(Error, "ERR_METHOD_NOT_IMPLEMENTED", "The crypto." + name + " method is not implemented (Arbace's Bun layer: " + why + ")");
  };
}

const notProvided = [
  "createCipher", "createDecipher", "secureHeapUsed", "certificate", "Certificate",
];

const crypto: any = {
  Hash, Hmac, Cipheriv, Decipheriv, createHash, hash, createHmac, randomBytes, pseudoRandomBytes, prng, rng,
  randomFillSync, randomFill, randomInt, randomUUID, getRandomValues, pbkdf2, pbkdf2Sync, hkdf, hkdfSync,
  timingSafeEqual, createCipheriv, createDecipheriv, getHashes, getCiphers, getCurves, getFips, setFips, constants,
  KeyObject, createSecretKey, createPublicKey, createPrivateKey, generateKeyPair, generateKeyPairSync, generateKey,
  generateKeySync, createSign, createVerify, Sign, Verify, sign, verify, publicEncrypt, privateDecrypt,
  privateEncrypt, publicDecrypt, scrypt, scryptSync, argon2, argon2Sync, ECDH, createECDH,
  DiffieHellman, DiffieHellmanGroup, createDiffieHellman, createDiffieHellmanGroup, getDiffieHellman, diffieHellman,
  generatePrime, generatePrimeSync, checkPrime, checkPrimeSync, encapsulate, decapsulate,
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
  createCipher, createDecipher, secureHeapUsed,
  Certificate, X509Certificate,
} = crypto;
export default crypto;
