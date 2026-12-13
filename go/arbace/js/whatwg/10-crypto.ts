// The Web Cryptography API (W3C, Level 2 with the secure curves Ed25519 and X25519): Crypto (getRandomValues, randomUUID,
// subtle), SubtleCrypto and CryptoKey over the natives (Go's crypto): digest; HMAC; AES-GCM, AES-CBC, AES-CTR, AES-KW, AES-CFB-8
// (the Bun host's), ChaCha20-Poly1305; ECDSA, ECDH (P-256, P-384, P-521); Ed25519, X25519; RSASSA-PKCS1-v1_5, RSA-PSS, RSA-OAEP;
// PBKDF2, HKDF; the formats raw, raw-secret, spki, pkcs8 and jwk; wrapKey and unwrapKey. Every operation runs synchronously in a
// promise's job; its errors are the standard's DOMExceptions (NotSupportedError, SyntaxError, InvalidAccessError, DataError,
// OperationError).

const algNames = ["SHA-1", "SHA-256", "SHA-384", "SHA-512", "SHA3-256", "SHA3-384", "SHA3-512", "HMAC", "AES-GCM", "AES-CBC", "AES-CTR", "AES-KW", "ECDSA", "ECDH", "Ed25519", "X25519",
  "RSASSA-PKCS1-v1_5", "RSA-PSS", "RSA-OAEP", "PBKDF2", "HKDF", "ChaCha20-Poly1305", ...(host.bun ? ["AES-CFB-8"] : [])];
// SHA-3 (FIPS 202) as the Modern Algorithms draft names it (JS11.4e): its keys' JWKs carry no alg.
const hashNames = ["SHA-1", "SHA-256", "SHA-384", "SHA-512", "SHA3-256", "SHA3-384", "SHA3-512"];
const rsaNames = ["RSASSA-PKCS1-v1_5", "RSA-PSS", "RSA-OAEP"];
// JS11.4t: AES-CFB-8 (the Bun host's alone, as Bun's Web Crypto has it: an AesCbcParams-like iv of 16 bytes, JWK alg A<bits>CFB8)
const aesNames = ["AES-GCM", "AES-CBC", "AES-CTR", "AES-KW", ...(host.bun ? ["AES-CFB-8"] : [])];
// JS11.4t: the ciphers beside AES-KW that encrypt and wrap: ChaCha20-Poly1305 (the Modern Algorithms draft: a 256-bit key
// imported as raw-secret or jwk, alg C20P; a 12-byte iv, additionalData, tagLength 128 only)
const cipherNames = ["AES-GCM", "AES-CBC", "AES-CTR", ...(host.bun ? ["AES-CFB-8"] : []), "ChaCha20-Poly1305"];
const curveNames = ["P-256", "P-384", "P-521"];

// the usages each algorithm's keys may have: [secret, public, private]
const usagesFor: Record<string, [string[], string[], string[]]> = {
  "HMAC": [["sign", "verify"], [], []],
  "AES-GCM": [["encrypt", "decrypt", "wrapKey", "unwrapKey"], [], []],
  "AES-CBC": [["encrypt", "decrypt", "wrapKey", "unwrapKey"], [], []],
  "AES-CTR": [["encrypt", "decrypt", "wrapKey", "unwrapKey"], [], []],
  "AES-KW": [["wrapKey", "unwrapKey"], [], []],
  "AES-CFB-8": [["encrypt", "decrypt", "wrapKey", "unwrapKey"], [], []],
  "ChaCha20-Poly1305": [["encrypt", "decrypt", "wrapKey", "unwrapKey"], [], []],
  "ECDSA": [[], ["verify"], ["sign"]],
  "Ed25519": [[], ["verify"], ["sign"]],
  "RSASSA-PKCS1-v1_5": [[], ["verify"], ["sign"]],
  "RSA-PSS": [[], ["verify"], ["sign"]],
  "RSA-OAEP": [[], ["encrypt", "wrapKey"], ["decrypt", "unwrapKey"]],
  "ECDH": [[], [], ["deriveKey", "deriveBits"]],
  "X25519": [[], [], ["deriveKey", "deriveBits"]],
  "PBKDF2": [["deriveKey", "deriveBits"], [], []],
  "HKDF": [["deriveKey", "deriveBits"], [], []],
};
const allUsages = ["encrypt", "decrypt", "sign", "verify", "deriveKey", "deriveBits", "wrapKey", "unwrapKey"];

function notSupported(what: string): never {
  throw domException("Unrecognized or unsupported algorithm: " + what, "NotSupportedError");
}

function cryptoBytes(v: any, what: string): Uint8Array {
  if (!isBufferSource(v)) throw new $TypeError("Failed to execute '" + what + "' on 'SubtleCrypto': the data is not a BufferSource.");
  return bytesCopy(v);
}

function canonicalName(name: any): string {
  const n = toDOMString(name).toUpperCase();
  const found = algNames.find((a) => a.toUpperCase() === n);
  if (found === undefined) notSupported(toDOMString(name));
  return found;
}

function normalizeHash(h: any): string {
  if (h === undefined) throw new $TypeError("Algorithm: hash: Missing or not an AlgorithmIdentifier");
  const n = canonicalName(isObject(h) ? h.name : h);
  if (!hashNames.includes(n)) notSupported(n + " as a hash");
  return n;
}

// normalize: the algorithm for the operation as a record {name, ...its members converted}
function normalize(alg: any, op: string): any {
  if (typeof alg === "string") alg = { name: alg };
  if (!isObject(alg)) throw new $TypeError("Algorithm: Not an object");
  if (alg.name === undefined) throw new $TypeError("Algorithm: name: Missing or not a string");
  const name = canonicalName(alg.name);
  const r: any = { name };
  const need = (k: string) => {
    if (alg[k] === undefined) throw new $TypeError(name + ": " + k + ": Missing");
    return alg[k];
  };
  const supported: Record<string, string[]> = {
    digest: hashNames,
    sign: ["HMAC", "ECDSA", "Ed25519", "RSASSA-PKCS1-v1_5", "RSA-PSS"],
    verify: ["HMAC", "ECDSA", "Ed25519", "RSASSA-PKCS1-v1_5", "RSA-PSS"],
    encrypt: [...cipherNames, "RSA-OAEP"],
    decrypt: [...cipherNames, "RSA-OAEP"],
    generateKey: ["HMAC", ...aesNames, "ChaCha20-Poly1305", "ECDSA", "ECDH", "Ed25519", "X25519", ...rsaNames],
    importKey: ["HMAC", ...aesNames, "ChaCha20-Poly1305", "ECDSA", "ECDH", "Ed25519", "X25519", ...rsaNames, "PBKDF2", "HKDF"],
    deriveBits: ["ECDH", "X25519", "PBKDF2", "HKDF"],
    "get key length": ["HMAC", ...aesNames, "ChaCha20-Poly1305"],
    wrapKey: ["AES-KW", ...cipherNames, "RSA-OAEP"],
    unwrapKey: ["AES-KW", ...cipherNames, "RSA-OAEP"],
  };
  if (!supported[op].includes(name)) notSupported(name + " for " + op);
  switch (op) {
    case "sign": case "verify":
      if (name === "ECDSA") r.hash = normalizeHash(need("hash"));
      if (name === "RSA-PSS") r.saltLength = toUnsignedLong(need("saltLength"));
      break;
    case "encrypt": case "decrypt": case "wrapKey": case "unwrapKey":
      if (name === "AES-GCM") {
        r.iv = cryptoBytes(need("iv"), op);
        r.additionalData = alg.additionalData === undefined ? new $Uint8Array(0) : cryptoBytes(alg.additionalData, op);
        r.tagLength = alg.tagLength === undefined ? 128 : toUnsignedLong(alg.tagLength);
      } else if (name === "AES-CBC" || name === "AES-CFB-8") {
        r.iv = cryptoBytes(need("iv"), op);
      } else if (name === "ChaCha20-Poly1305") {
        r.iv = cryptoBytes(need("iv"), op);
        r.additionalData = alg.additionalData === undefined ? new $Uint8Array(0) : cryptoBytes(alg.additionalData, op);
        if (alg.tagLength !== undefined) r.tagLength = toUnsignedLong(alg.tagLength);
      } else if (name === "AES-CTR") {
        r.counter = cryptoBytes(need("counter"), op);
        r.length = toUnsignedLong(need("length"));
      } else if (name === "RSA-OAEP") {
        r.label = alg.label === undefined ? new $Uint8Array(0) : cryptoBytes(alg.label, op);
      }
      break;
    case "generateKey":
      if (name === "HMAC") {
        r.hash = normalizeHash(need("hash"));
        if (alg.length !== undefined) r.length = toUnsignedLong(alg.length);
      } else if (aesNames.includes(name)) {
        r.length = toUnsignedLong(need("length"));
      } else if (name === "ECDSA" || name === "ECDH") {
        r.namedCurve = toDOMString(need("namedCurve"));
      } else if (rsaNames.includes(name)) {
        r.modulusLength = toUnsignedLong(need("modulusLength"));
        r.publicExponent = cryptoBytes(need("publicExponent"), op);
        r.hash = normalizeHash(need("hash"));
      }
      break;
    case "importKey":
      if (name === "HMAC") {
        r.hash = normalizeHash(need("hash"));
        if (alg.length !== undefined) r.length = toUnsignedLong(alg.length);
      } else if (name === "ECDSA" || name === "ECDH") {
        r.namedCurve = toDOMString(need("namedCurve"));
      } else if (rsaNames.includes(name)) {
        r.hash = normalizeHash(need("hash"));
      }
      break;
    case "deriveBits":
      if (name === "ECDH" || name === "X25519") {
        const pub = need("public");
        if (!keySlot.has(pub)) throw new $TypeError(name + ": public: Not a CryptoKey");
        r.public = pub;
      } else if (name === "PBKDF2") {
        r.salt = cryptoBytes(need("salt"), op);
        r.iterations = toUnsignedLong(need("iterations"));
        r.hash = normalizeHash(need("hash"));
      } else if (name === "HKDF") {
        r.hash = normalizeHash(need("hash"));
        r.salt = cryptoBytes(need("salt"), op);
        r.info = cryptoBytes(need("info"), op);
      }
      break;
    case "get key length":
      if (name === "HMAC") {
        r.hash = normalizeHash(need("hash"));
        if (alg.length !== undefined) r.length = toUnsignedLong(alg.length);
      } else if (name === "ChaCha20-Poly1305") {
        r.length = 256;
      } else {
        r.length = toUnsignedLong(need("length"));
      }
      break;
  }
  return r;
}

function toUnsignedLong(v: any): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return ((Math.trunc(n) % 4294967296) + 4294967296) % 4294967296;
}

// ---- CryptoKey

const keySlot = new WeakMap<object, any>();
let constructingKey = false;

function keyOf(k: any): any {
  const s = keySlot.get(k);
  if (!s) illegal("CryptoKey");
  return s;
}

class CryptoKey {
  constructor() {
    if (!constructingKey) throw new $TypeError("Illegal constructor");
  }
  get type() { return keyOf(this).type; }
  get extractable() { return keyOf(this).extractable; }
  get algorithm() {
    const s = keyOf(this);
    if (s.algObj === undefined) s.algObj = algorithmObject(s.algorithm);
    return s.algObj;
  }
  get usages() {
    const s = keyOf(this);
    if (s.usagesObj === undefined) s.usagesObj = s.usages.slice();
    return s.usagesObj;
  }
}
idlEnumerable(CryptoKey);
setToStringTag(CryptoKey, "CryptoKey");

function algorithmObject(a: any): any {
  const o: any = { name: a.name };
  if (a.length !== undefined) o.length = a.length;
  if (a.namedCurve !== undefined) o.namedCurve = a.namedCurve;
  if (a.modulusLength !== undefined) {
    o.modulusLength = a.modulusLength;
    o.publicExponent = new $Uint8Array(a.publicExponent);
  }
  if (a.hash !== undefined) o.hash = { name: a.hash };
  return o;
}

function newKey(type: string, extractable: boolean, algorithm: any, usages: string[], material: any): any {
  constructingKey = true;
  let k: any;
  try {
    k = new CryptoKey();
  } finally {
    constructingKey = false;
  }
  // usages in the standard's order, without repeats
  const us = allUsages.filter((u) => usages.includes(u));
  keySlot.set(k, { type, extractable, algorithm, usages: us, material });
  return k;
}

function checkUsages(usages: any): string[] {
  if (!isObject(usages) || typeof usages[$Symbol.iterator] !== "function") throw new $TypeError("Failed to execute on 'SubtleCrypto': keyUsages is not a sequence.");
  const out: string[] = [];
  for (const u of usages) {
    const s = toDOMString(u);
    if (!allUsages.includes(s)) throw new $TypeError("Failed to execute on 'SubtleCrypto': '" + s + "' is not a valid enum value of type KeyUsage.");
    out.push(s);
  }
  return out;
}

function allowed(usages: string[], ok: string[]) {
  for (const u of usages) if (!ok.includes(u)) throw domException("Cannot create a key using the specified key usages.", "SyntaxError");
}

function requireUsage(key: any, usage: string, name: string) {
  const s = keyOf(key);
  if (s.algorithm.name !== name) throw domException("The requested operation is not valid for the provided key", "InvalidAccessError");
  if (!s.usages.includes(usage)) throw domException("key.usages does not permit this operation", "InvalidAccessError");
}

// ---- base64url for JWK

// JS11.4t: the engine's Uint8Array.prototype.toBase64 (ES2026's), base64url without padding, taken as the layer loads; a
// byte at a time in script took seconds for a megabyte's key (Bun's web-crypto.test.ts, "oversized outputs")
const $u8ToBase64 = ($Uint8Array.prototype as any).toBase64;
function b64uEncode(b: Uint8Array): string {
  return $apply($u8ToBase64, b, [{ alphabet: "base64url", omitPadding: true }]);
}

function b64uDecode(s: any): Uint8Array {
  // RFC 7515's base64url without padding; a final group of two or three characters may carry trailing bits that are not zero
  // (Deno's and Bun's WebCrypto take them and drop them), a length of 1 mod 4 is no encoding
  if (typeof s === "string") s = s.replace(/={1,2}$/, ""); // and up to two "=" of padding
  if (typeof s !== "string" || /[^A-Za-z0-9_-]/.test(s) || s.length % 4 === 1) throw domException("Invalid base64url in the JWK", "DataError");
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const out = new $Uint8Array(Math.floor((s.length * 6) / 8));
  let acc = 0, bits = 0, j = 0;
  for (let i = 0; i < s.length; i++) {
    acc = (acc << 6) | abc.indexOf(s[i]);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[j++] = (acc >> bits) & 0xff;
      acc &= (1 << bits) - 1;
    }
  }
  return out;
}

const jwkAlgSuffix: Record<string, string> = { "SHA-1": "1", "SHA-256": "256", "SHA-384": "384", "SHA-512": "512" };

function jwkAlgOf(name: string, a: any): string | undefined {
  if (a.hash !== undefined && jwkAlgSuffix[a.hash] === undefined) return undefined;
  const bits = a.length;
  switch (name) {
    case "HMAC": return "HS" + jwkAlgSuffix[a.hash];
    case "AES-GCM": return "A" + bits + "GCM";
    case "AES-CBC": return "A" + bits + "CBC";
    case "AES-CTR": return "A" + bits + "CTR";
    case "AES-KW": return "A" + bits + "KW";
    case "AES-CFB-8": return "A" + bits + "CFB8";
    case "ChaCha20-Poly1305": return "C20P";
    case "RSASSA-PKCS1-v1_5": return "RS" + jwkAlgSuffix[a.hash];
    case "RSA-PSS": return "PS" + jwkAlgSuffix[a.hash];
    case "RSA-OAEP": return a.hash === "SHA-1" ? "RSA-OAEP" : "RSA-OAEP-" + jwkAlgSuffix[a.hash];
    case "ECDSA": return { "P-256": "ES256", "P-384": "ES384", "P-521": "ES512" }[a.namedCurve as "P-256"];
    case "Ed25519": return "EdDSA";
  }
  return undefined;
}

function checkJwk(jwk: any, kty: string, alg: any, usages: string[], extractable: boolean) {
  if (!isObject(jwk)) throw new $TypeError("Failed to execute 'importKey': the key data is not a JsonWebKey.");
  // the JsonWebKey dictionary's conversion: key_ops is a sequence of KeyUsage, an entry beyond the enumeration a TypeError
  if (Array.isArray(jwk.key_ops)) {
    for (const u of jwk.key_ops) if (typeof u !== "string" || !allUsages.includes(u)) throw new $TypeError("value must be enumeration (string)");
  }
  if (jwk.kty !== kty) throw domException("The JWK's kty is not " + kty, "DataError");
  if (usages.length > 0 && jwk.use !== undefined && jwk.use !== (usages.some((u) => u === "sign" || u === "verify") ? "sig" : "enc")) {
    throw domException("The JWK's use does not allow the usages", "DataError");
  }
  if (jwk.key_ops !== undefined) {
    if (!Array.isArray(jwk.key_ops)) throw domException("The JWK's key_ops is not a sequence", "DataError");
    for (const u of usages) if (!jwk.key_ops.includes(u)) throw domException("The JWK's key_ops does not allow " + u, "DataError");
  }
  if (jwk.ext === false && extractable) throw domException("The JWK is not extractable", "DataError");
  const want = jwkAlgOf(alg.name, alg);
  if (jwk.alg !== undefined && want !== undefined && jwk.alg !== want) throw domException("The JWK's alg is not " + want, "DataError");
}

// ---- the operations

function run(f: () => any): any {
  try {
    return resolvedWith(f());
  } catch (e) {
    return rejectedWith(e);
  }
}

function checkKeyLength(name: string, bits: number) {
  if (name === "HMAC") {
    if (bits === 0) throw domException("The HMAC key length is 0", "DataError");
    return;
  }
  if (bits !== 128 && bits !== 192 && bits !== 256) throw domException("AES key data must be 128 or 256 bits", "DataError");
}

function hmacLength(a: any): number {
  return a.length !== undefined ? a.length : native.hashLength(a.hash);
}

function secretKey(name: string, a: any, bytes: Uint8Array, extractable: boolean, usages: string[]): any {
  const alg: any = { name };
  if (name === "HMAC") {
    alg.hash = a.hash;
    let bits = bytes.length * 8;
    if (a.length !== undefined) {
      if (a.length > bits || a.length <= bits - 8) throw domException("The key length does not match the data", "DataError");
      bits = a.length;
    }
    if (bits === 0) throw domException("The HMAC key length is 0", "DataError");
    alg.length = bits;
  } else if (aesNames.includes(name)) {
    checkKeyLength(name, bytes.length * 8);
    alg.length = bytes.length * 8;
  } else if (name === "ChaCha20-Poly1305" && bytes.length !== 32) {
    throw domException("ChaCha20-Poly1305 key data must be 256 bits", "DataError");
  }
  return newKey("secret", extractable, alg, usages, bytes);
}

function asymmetricAlg(a: any, handle: any): any {
  const alg: any = { name: a.name };
  const [curve, modulus, exp] = native.keyInfo(handle);
  if (a.name === "ECDSA" || a.name === "ECDH") alg.namedCurve = curve;
  if (rsaNames.includes(a.name)) {
    alg.modulusLength = modulus;
    alg.publicExponent = exp;
    alg.hash = a.hash;
  }
  return alg;
}

function nativeKind(name: string): string {
  return rsaNames.includes(name) ? "RSA" : name;
}

function importKeyNow(format: string, keyData: any, a: any, extractable: boolean, usages: string[]): any {
  const name = a.name;
  const [secretUses, pubUses, privUses] = usagesFor[name];
  if (secretUses.length > 0) {
    if (name === "PBKDF2" || name === "HKDF") {
      if (format !== "raw" && format !== "raw-secret") notSupported("the format " + format + " for " + name);
      if (extractable) throw domException(name + " keys are not extractable", "SyntaxError");
      allowed(usages, secretUses);
      return newKey("secret", false, { name }, usages, cryptoBytes(keyData, "importKey"));
    }
    allowed(usages, secretUses);
    if (usages.length === 0) throw domException("Usages cannot be empty when creating a key.", "SyntaxError");
    let bytes: Uint8Array;
    if (format === "raw-secret" || (format === "raw" && name !== "ChaCha20-Poly1305")) bytes = cryptoBytes(keyData, "importKey");
    else if (format === "jwk") {
      checkJwk(keyData, "oct", { ...a, length: keyData && typeof keyData.k === "string" ? b64uDecode(keyData.k).length * 8 : 0 }, usages, extractable);
      bytes = b64uDecode(keyData.k);
    } else notSupported("the format " + format + " for " + name);
    return secretKey(name, a, bytes, extractable, usages);
  }
  let data: any;
  if (format === "jwk") {
    const kty = rsaNames.includes(name) ? "RSA" : name === "ECDSA" || name === "ECDH" ? "EC" : "OKP";
    checkJwk(keyData, kty, a, usages, extractable);
    if (kty === "EC" && keyData.crv !== a.namedCurve) throw domException("The JWK's crv is not " + a.namedCurve, "DataError");
    if (kty === "OKP" && keyData.crv !== name) throw domException("The JWK's crv is not " + name, "DataError");
    data = keyData;
  } else if (format === "raw-secret") {
    notSupported("the format raw-secret for " + name);
  } else if (format === "raw" || format === "spki" || format === "pkcs8") {
    if (format === "raw" && rsaNames.includes(name)) notSupported("the format raw for " + name);
    data = cryptoBytes(keyData, "importKey");
  } else {
    throw new $TypeError("Failed to execute 'importKey' on 'SubtleCrypto': '" + format + "' is not a valid enum value of type KeyFormat.");
  }
  const [handle, isPrivate] = nativeResult(native.importKey(nativeKind(name), a.namedCurve || "", format, data));
  const type = isPrivate ? "private" : "public";
  allowed(usages, isPrivate ? privUses : pubUses);
  if (isPrivate && usages.length === 0) throw domException("Usages cannot be empty when creating a key.", "SyntaxError");
  return newKey(type, extractable, asymmetricAlg(a, handle), usages, handle);
}

function exportKeyNow(format: string, key: any): any {
  const s = keyOf(key);
  if (!s.extractable) throw domException("key is not extractable", "InvalidAccessError");
  const name = s.algorithm.name;
  if (s.type === "secret") {
    if (name === "PBKDF2" || name === "HKDF") notSupported("exporting " + name + " keys");
    if (format === "raw-secret" || (format === "raw" && name !== "ChaCha20-Poly1305")) return new $Uint8Array(s.material).buffer;
    if (format === "jwk") {
      const jwk: any = { kty: "oct", k: b64uEncode(s.material) };
      // JS11.4t: the synthetic allocation limit (05-blob.ts, the Bun host's) bounds the JWK's k as Bun's output buffers
      if (jwk.k.length > allocationLimit()) throw overBufferLimit();
      const alg = jwkAlgOf(name, s.algorithm);
      if (alg !== undefined) jwk.alg = alg;
      jwk.key_ops = s.usages.slice();
      jwk.ext = s.extractable;
      return jwk;
    }
    notSupported("the format " + format + " for " + name);
  }
  const v = nativeResult(native.exportKey(s.material, format));
  if (format === "jwk") {
    const alg = jwkAlgOf(name, s.algorithm);
    if (alg !== undefined && name !== "ECDH") v.alg = alg;
    v.key_ops = s.usages.slice();
    v.ext = s.extractable;
    return v;
  }
  return v.buffer.byteLength === v.length ? v.buffer : v.slice().buffer;
}

function generateKeyNow(a: any, extractable: boolean, usages: string[]): any {
  const name = a.name;
  const [secretUses, pubUses, privUses] = usagesFor[name];
  if (secretUses.length > 0) {
    allowed(usages, secretUses);
    if (usages.length === 0) throw domException("Usages cannot be empty when creating a key.", "SyntaxError");
    let bits: number;
    if (name === "HMAC") bits = hmacLength(a);
    else bits = name === "ChaCha20-Poly1305" ? 256 : a.length;
    checkKeyLength(name, bits);
    if (name !== "HMAC" && bits !== 128 && bits !== 192 && bits !== 256) throw domException("AES key length must be 128, 192 or 256 bits", "OperationError");
    const bytes = native.random(Math.ceil(bits / 8));
    if (bits % 8 !== 0) bytes[bytes.length - 1] &= 0xff << (8 - (bits % 8));
    const alg: any = name === "ChaCha20-Poly1305" ? { name } : { name, length: bits };
    if (name === "HMAC") alg.hash = a.hash;
    return newKey("secret", extractable, alg, usages, bytes);
  }
  allowed(usages, [...pubUses, ...privUses]);
  if (name === "ECDSA" || name === "ECDH") {
    if (!curveNames.includes(a.namedCurve)) notSupported("the curve " + a.namedCurve);
  }
  const [pub, priv] = nativeResult(native.generate(nativeKind(name), a.namedCurve || "", a.modulusLength || 0, a.publicExponent || new $Uint8Array(0)));
  const privUsages = usages.filter((u) => privUses.includes(u));
  if (privUsages.length === 0) throw domException("Usages cannot be empty when creating a key.", "SyntaxError");
  const alg = asymmetricAlg(a, priv);
  return {
    publicKey: newKey("public", true, alg, usages.filter((u) => pubUses.includes(u)), pub),
    privateKey: newKey("private", extractable, { ...alg }, privUsages, priv),
  };
}

// AES-CTR with Web Crypto's counter: only the low `length` bits of the counter block count, and wrap around to zero without a
// carry into the bits above them. The native cipher counts all 128 bits, so the data is cut where the low bits wrap and each
// piece starts from the counter with them zeroed.
function aesCtr(enc: boolean, material: any, counter: Uint8Array, length: number, data: Uint8Array): Uint8Array {
  const cap = 1n << BigInt(length);
  const c = new $Uint8Array(counter);
  const pieces: Uint8Array[] = [];
  let off = 0;
  do {
    let low = 0n;
    for (let i = 0; i < 16; i++) low = (low << 8n) | BigInt(c[i]);
    low &= cap - 1n;
    const room = cap - low; // the blocks the counter can still give before its low bits wrap
    const rest = data.length - off;
    const blocks = BigInt(Math.ceil(rest / 16));
    const take = room >= blocks ? rest : Number(room) * 16;
    pieces.push(nativeResult(native.aes("AES-CTR", enc, material, c, data.subarray(off, off + take), new $Uint8Array(0), length)));
    off += take;
    // zero the low `length` bits
    for (let bit = 0; bit < length; bit += 8) {
      const idx = 15 - bit / 8;
      const keep = length - bit >= 8 ? 0 : 0xff << (length - bit) & 0xff;
      c[idx] &= keep;
    }
  } while (off < data.length);
  if (pieces.length === 1) return pieces[0];
  let total = 0;
  for (const p of pieces) total += p.length;
  const out = new $Uint8Array(total);
  let at = 0;
  for (const p of pieces) { out.set(p, at); at += p.length; }
  return out;
}

function cipherNow(enc: boolean, a: any, key: any, data: Uint8Array, usage: string): ArrayBuffer {
  requireUsage(key, usage, a.name);
  const s = keyOf(key);
  let out: Uint8Array;
  switch (a.name) {
    case "AES-GCM": {
      if (![32, 64, 96, 104, 112, 120, 128].includes(a.tagLength)) throw domException("The tag length is not valid", "OperationError");
      out = nativeResult(native.aes("AES-GCM", enc, s.material, a.iv, data, a.additionalData, a.tagLength / 8));
      break;
    }
    case "AES-CBC":
      if (a.iv.length !== 16) throw domException("The IV must be 16 bytes", "OperationError");
      out = nativeResult(native.aes("AES-CBC", enc, s.material, a.iv, data, new $Uint8Array(0), 0));
      break;
    case "AES-CTR":
      if (a.counter.length !== 16) throw domException("The counter must be 16 bytes", "OperationError");
      if (a.length === 0 || a.length > 128) throw domException("The counter length must be 1 to 128 bits", "OperationError");
      out = aesCtr(enc, s.material, a.counter, a.length, data);
      break;
    case "AES-KW":
      out = nativeResult(native.aes("AES-KW", enc, s.material, new $Uint8Array(0), data, new $Uint8Array(0), 0));
      break;
    case "AES-CFB-8":
      if (a.iv.length !== 16) throw domException("The IV must be 16 bytes", "OperationError");
      out = nativeResult(native.aes("AES-CFB-8", enc, s.material, a.iv, data, new $Uint8Array(0), 0));
      break;
    case "ChaCha20-Poly1305":
      if (a.iv.length !== 12) throw domException("The IV must be 12 bytes", "OperationError");
      if (a.tagLength !== undefined && a.tagLength !== 128) throw domException("The tag length is not valid", "OperationError");
      out = nativeResult(native.aes("ChaCha20-Poly1305", enc, s.material, a.iv, data, a.additionalData, 16));
      break;
    case "RSA-OAEP":
      if (s.type !== (enc ? "public" : "private")) throw domException("The key is not a " + (enc ? "public" : "private") + " key", "InvalidAccessError");
      out = nativeResult(native.rsaOaep(enc, s.material, s.algorithm.hash, a.label, data));
      break;
    default:
      notSupported(a.name);
  }
  if (out.length > allocationLimit()) throw overBufferLimit();
  return out.buffer.byteLength === out.length ? out.buffer : out.slice().buffer;
}

// overBufferLimit (JS11.4t): an output past the synthetic allocation limit (05-blob.ts's allocationLimit, set by
// bun:internal-for-testing; none on the page host) fails the operation as Bun's output buffer limit does (Bun's
// web-crypto.test.ts, "oversized outputs"): a ciphertext or a wrapped key over it, a JWK whose k or whose text is over it
function overBufferLimit(): any {
  return domException("The output is larger than the buffer limit", "OperationError");
}

// checkSaltLength (JS11.4 CR): RSA-PSS's saltLength is an unsigned long, but one beyond an int's range is no salt length a key
// can hold (Bun's: OpenSSL's setter takes an int, whose negative values would select a length); the natives check the rest
// against the key, and take 0 as an empty salt (RFC 8017 §9.1), not "any length"
function checkSaltLength(a: any) {
  if (a.name === "RSA-PSS" && a.saltLength > 0x7fffffff) throw domException("The salt length does not fit the key", "OperationError");
}

function signNow(a: any, key: any, data: Uint8Array): ArrayBuffer {
  requireUsage(key, "sign", a.name);
  const s = keyOf(key);
  if (a.name === "HMAC") return native.hmac(s.algorithm.hash, s.material, data).buffer;
  if (s.type !== "private") throw domException("The key is not a private key", "InvalidAccessError");
  const hash = a.name === "ECDSA" ? a.hash : s.algorithm.hash || "";
  checkSaltLength(a);
  return nativeResult(native.sign(a.name, s.material, hash, a.saltLength || 0, data)).buffer;
}

function verifyNow(a: any, key: any, sig: Uint8Array, data: Uint8Array): boolean {
  requireUsage(key, "verify", a.name);
  const s = keyOf(key);
  if (a.name === "HMAC") {
    const mac = native.hmac(s.algorithm.hash, s.material, data);
    if (mac.length !== sig.length) return false;
    let diff = 0;
    for (let i = 0; i < mac.length; i++) diff |= mac[i] ^ sig[i];
    return diff === 0;
  }
  if (s.type !== "public") throw domException("The key is not a public key", "InvalidAccessError");
  const hash = a.name === "ECDSA" ? a.hash : s.algorithm.hash || "";
  checkSaltLength(a);
  // the deliberate fault pss-salt-zero-any (the driver's --fault, a control's): saltLength 0 verified as "any salt" (the natives'
  // -2), the defect JS11.4 CR fixed
  const salt = a.saltLength === 0 && faults.has("pss-salt-zero-any") ? -2 : a.saltLength || 0;
  return nativeResult(native.verify(a.name, s.material, hash, salt, sig, data));
}

function deriveBitsNow(a: any, key: any, length: number | null, usage: string): Uint8Array {
  requireUsage(key, usage, a.name);
  const s = keyOf(key);
  let bits: Uint8Array;
  switch (a.name) {
    case "ECDH": case "X25519": {
      const p = keyOf(a.public);
      if (p.type !== "public") throw domException("The public member is not a public key", "InvalidAccessError");
      if (p.algorithm.name !== a.name || (a.name === "ECDH" && p.algorithm.namedCurve !== s.algorithm.namedCurve)) {
        throw domException("The public key's algorithm does not match", "InvalidAccessError");
      }
      if (s.type !== "private") throw domException("The base key is not a private key", "InvalidAccessError");
      bits = nativeResult(native.derive(s.material, p.material));
      if (length === null) return bits;
      if (length > bits.length * 8) throw domException("The length is too long for the shared secret", "OperationError");
      break;
    }
    case "PBKDF2":
      if (length === null || length % 8 !== 0) throw domException("PBKDF2's length must be a multiple of 8", "OperationError");
      if (a.iterations === 0) throw domException("PBKDF2's iterations must not be 0", "OperationError");
      if (length === 0) return new $Uint8Array(0);
      return nativeResult(native.pbkdf2(a.hash, s.material, a.salt, a.iterations, length / 8));
    case "HKDF":
      if (length === null || length % 8 !== 0) throw domException("HKDF's length must be a multiple of 8", "OperationError");
      if (length === 0) return new $Uint8Array(0);
      return nativeResult(native.hkdf(a.hash, s.material, a.salt, a.info, length / 8));
    default:
      notSupported(a.name);
  }
  const out = bits.slice(0, Math.ceil(length / 8));
  if (length % 8 !== 0) out[out.length - 1] &= 0xff << (8 - (length % 8));
  return out;
}

function keyLengthOf(a: any): number | null {
  if (a.name === "HMAC") return hmacLength(a);
  if (a.name === "ChaCha20-Poly1305") return 256;
  if (a.length !== 128 && a.length !== 192 && a.length !== 256) throw domException("AES key length must be 128, 192 or 256 bits", "OperationError");
  return a.length;
}

function keyFormat(f: any): string {
  const s = toDOMString(f);
  if (!["raw", "raw-secret", "spki", "pkcs8", "jwk"].includes(s)) throw new $TypeError("Failed to execute on 'SubtleCrypto': '" + s + "' is not a valid enum value of type KeyFormat.");
  return s;
}

function jwkToBytes(jwk: any): Uint8Array {
  const order = (o: any): any => {
    if (Array.isArray(o)) return o.map(order);
    if (isObject(o)) {
      const r: any = {};
      for (const k of Object.keys(o).sort()) r[k] = order(o[k]);
      return r;
    }
    return o;
  };
  return utf8Encode(JSON.stringify(order(jwk)));
}

// ---- SubtleCrypto and Crypto

let constructingCrypto = false;

class SubtleCrypto {
  constructor() {
    if (!constructingCrypto) throw new $TypeError("Illegal constructor");
  }
  digest(algorithm: any, data: any) {
    return run(() => {
      const a = normalize(algorithm, "digest");
      return native.digest(a.name, cryptoBytes(data, "digest")).buffer;
    });
  }
  encrypt(algorithm: any, key: any, data: any) {
    return run(() => cipherNow(true, normalize(algorithm, "encrypt"), key, cryptoBytes(data, "encrypt"), "encrypt"));
  }
  decrypt(algorithm: any, key: any, data: any) {
    return run(() => cipherNow(false, normalize(algorithm, "decrypt"), key, cryptoBytes(data, "decrypt"), "decrypt"));
  }
  sign(algorithm: any, key: any, data: any) {
    return run(() => signNow(normalize(algorithm, "sign"), key, cryptoBytes(data, "sign")));
  }
  verify(algorithm: any, key: any, signature: any, data: any) {
    return run(() => verifyNow(normalize(algorithm, "verify"), key, cryptoBytes(signature, "verify"), cryptoBytes(data, "verify")));
  }
  generateKey(algorithm: any, extractable: any, keyUsages: any) {
    return run(() => generateKeyNow(normalize(algorithm, "generateKey"), !!extractable, checkUsages(keyUsages)));
  }
  importKey(format: any, keyData: any, algorithm: any, extractable: any, keyUsages: any) {
    return run(() => {
      const f = keyFormat(format);
      if (f === "jwk" ? !isObject(keyData) || isBufferSource(keyData) : !isBufferSource(keyData)) {
        throw new $TypeError("Failed to execute 'importKey' on 'SubtleCrypto': the key data does not match the format " + f + ".");
      }
      return importKeyNow(f, keyData, normalize(algorithm, "importKey"), !!extractable, checkUsages(keyUsages));
    });
  }
  exportKey(format: any, key: any) {
    return run(() => exportKeyNow(keyFormat(format), key));
  }
  deriveBits(algorithm: any, baseKey: any, length: any = null) {
    return run(() => deriveBitsNow(normalize(algorithm, "deriveBits"), baseKey, length === null || length === undefined ? null : toUnsignedLong(length), "deriveBits").buffer);
  }
  deriveKey(algorithm: any, baseKey: any, derivedKeyType: any, extractable: any, keyUsages: any) {
    return run(() => {
      const a = normalize(algorithm, "deriveBits");
      const imp = normalize(derivedKeyType, "importKey");
      const len = keyLengthOf(normalize(derivedKeyType, "get key length"));
      const usages = checkUsages(keyUsages);
      const bits = deriveBitsNow(a, baseKey, len, "deriveKey");
      return importKeyNow("raw-secret", bits, imp, !!extractable, usages);
    });
  }
  wrapKey(format: any, key: any, wrappingKey: any, wrapAlgorithm: any) {
    return run(() => {
      const f = keyFormat(format);
      const a = normalize(wrapAlgorithm, "wrapKey");
      if (!keyOf(key).extractable) throw domException("key is not extractable", "InvalidAccessError");
      const exported = exportKeyNow(f, key);
      const bytes = f === "jwk" ? jwkToBytes(exported) : new $Uint8Array(exported);
      if (bytes.length > allocationLimit()) throw overBufferLimit();
      return cipherNow(true, a, wrappingKey, bytes, "wrapKey");
    });
  }
  unwrapKey(format: any, wrappedKey: any, unwrappingKey: any, unwrapAlgorithm: any, unwrappedKeyAlgorithm: any, extractable: any, keyUsages: any) {
    return run(() => {
      const f = keyFormat(format);
      const a = normalize(unwrapAlgorithm, "unwrapKey");
      const imp = normalize(unwrappedKeyAlgorithm, "importKey");
      const usages = checkUsages(keyUsages);
      const bytes = new $Uint8Array(cipherNow(false, a, unwrappingKey, cryptoBytes(wrappedKey, "unwrapKey"), "unwrapKey"));
      let data: any = bytes;
      if (f === "jwk") {
        try {
          data = JSON.parse(utf8Decode(bytes));
        } catch {
          throw domException("The unwrapped key is not a JWK", "DataError");
        }
      }
      return importKeyNow(f, data, imp, !!extractable, usages);
    });
  }
}
idlEnumerable(SubtleCrypto);
setToStringTag(SubtleCrypto, "SubtleCrypto");

const integerArrayTags = ["Int8Array", "Uint8Array", "Uint8ClampedArray", "Int16Array", "Uint16Array", "Int32Array", "Uint32Array", "BigInt64Array", "BigUint64Array"];

class Crypto {
  constructor() {
    if (!constructingCrypto) throw new $TypeError("Illegal constructor");
  }
  get subtle() {
    if (!(this instanceof Crypto)) illegal("Crypto");
    return subtle;
  }
  // [SameObject] and read-only, yet an assignment is ignored, not a TypeError (Bun's)
  set subtle(_v: any) {}
  getRandomValues(array: any) {
    if (!isTypedArray(array) || !integerArrayTags.includes($apply($taTag, array, []))) {
      throw domException("Failed to execute 'getRandomValues' on 'Crypto': The provided ArrayBufferView is not an integer array type.", "TypeMismatchError");
    }
    const n = $apply($taByteLength, array, []);
    // Bun does not enforce the 65536-byte quota (its test/js/node/test/parallel/test-webcrypto-random.js says so; fetch.test.ts and
    // fetch-compress.test.ts fill 600 KiB and 2 MiB buffers in one call)
    if (n > 65536 && !host.bun) throw domException("Failed to execute 'getRandomValues' on 'Crypto': The ArrayBufferView's byte length (" + n + ") exceeds the number of bytes of entropy available via this API (65536).", "QuotaExceededError");
    const b = native.random(n);
    new $Uint8Array($apply($taBuffer, array, []), $apply($taByteOffset, array, []), n).set(b);
    return array;
  }
  randomUUID() {
    return randomUUIDString();
  }
}
idlEnumerable(Crypto);
setToStringTag(Crypto, "Crypto");

constructingCrypto = true;
const subtle = new SubtleCrypto();
const crypto = new Crypto();
constructingCrypto = false;

exported("CryptoKey", CryptoKey);
exported("SubtleCrypto", SubtleCrypto);
exported("Crypto", Crypto);
exported("crypto", crypto);
// node:crypto's webcrypto and subtle (JS10.4 re-exports them): the same objects
exported("$subtle", subtle);
// node:crypto's KeyObjects on the Bun host (JS11.4a): the asymmetric keys' natives, each call's value or its DOMException.
exported("$cryptoKeys", {
  generate: (kind: string, curve: string, bits: number, exp: Uint8Array) => nativeResult(native.generate(kind, curve, bits, exp)),
  importKey: (kind: string, curve: string, format: string, data: any) => nativeResult(native.importKey(kind, curve, format, data)),
  exportKey: (h: any, format: string) => nativeResult(native.exportKey(h, format)),
  keyInfo: (h: any) => native.keyInfo(h),
  sign: (name: string, h: any, hash: string, salt: number, data: Uint8Array) => nativeResult(native.sign(name, h, hash, salt, data)),
  verify: (name: string, h: any, hash: string, salt: number, sig: Uint8Array, data: Uint8Array) => nativeResult(native.verify(name, h, hash, salt, sig, data)),
  rsaOaep: (enc: boolean, h: any, hash: string, label: Uint8Array, data: Uint8Array) => nativeResult(native.rsaOaep(enc, h, hash, label, data)),
  derive: (priv: any, pub: any) => nativeResult(native.derive(priv, pub)),
  // JS11.4e: the derivations and Diffie-Hellman node:crypto asks beyond Web Cryptography (kdf.go)
  blake2b: (data: Uint8Array, len: number, key: Uint8Array) => native.blake2b(data, len, key),
  argon2: (type: number, pw: Uint8Array, salt: Uint8Array, secret: Uint8Array, ad: Uint8Array, p: number, m: number, t: number, len: number) =>
    native.argon2(type, pw, salt, secret, ad, p, m, t, len),
  scrypt: (pw: Uint8Array, salt: Uint8Array, n: number, r: number, p: number, len: number) => nativeResult(native.scrypt(pw, salt, n, r, p, len)),
  ecdhKeys: (curve: string, priv: Uint8Array) => nativeResult(native.ecdhKeys(curve, priv)),
  ecdhSecret: (curve: string, priv: Uint8Array, pub: Uint8Array) => nativeResult(native.ecdhSecret(curve, priv, pub)),
  ecPoint: (curve: string, pt: Uint8Array, form: string) => nativeResult(native.ecPoint(curve, pt, form)),
  modExp: (b: Uint8Array, e: Uint8Array, m: Uint8Array) => native.modExp(b, e, m),
  mlkemKeys: (bits: number, seed: Uint8Array) => nativeResult(native.mlkemKeys(bits, seed)),
  mlkemEncapsulate: (bits: number, ek: Uint8Array) => nativeResult(native.mlkemEncapsulate(bits, ek)),
  mlkemDecapsulate: (bits: number, seed: Uint8Array, ct: Uint8Array) => nativeResult(native.mlkemDecapsulate(bits, seed, ct)),
  // JS11.4o: ML-DSA (FIPS 204) over crypto/mldsa, a key its 32-byte seed and its public key
  mldsaKeys: (level: number, seed: Uint8Array) => nativeResult(native.mldsaKeys(level, seed)),
  mldsaSign: (level: number, seed: Uint8Array, data: Uint8Array, ctx: Uint8Array) => nativeResult(native.mldsaSign(level, seed, data, ctx)),
  mldsaVerify: (level: number, pub: Uint8Array, data: Uint8Array, sig: Uint8Array, ctx: Uint8Array) =>
    nativeResult(native.mldsaVerify(level, pub, data, sig, ctx)),
});
