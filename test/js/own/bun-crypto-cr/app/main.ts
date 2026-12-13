// Web Cryptography and node:crypto beside Bun's web-crypto.test.ts (JS11.4 CR). RSA-PSS's salt lengths: 0 is an empty salt
// (RFC 8017 §9.1; W3C Web Cryptography's RsaPssParams), so its signature is deterministic and a signature made with another salt
// does not verify under it; a length beyond an int or beyond the key is refused, not allocated.
import nodeCrypto from "node:crypto";

const subtle = crypto.subtle;
const data = new TextEncoder().encode("hello");
const outcome = (p: Promise<any>) =>
  p.then(
    (v) => (typeof v === "boolean" ? String(v) : "signed"),
    (e) => "rejected " + e.name,
  );

const { privateKey, publicKey } = await subtle.generateKey(
  { name: "RSA-PSS", modulusLength: 1024, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
  true,
  ["sign", "verify"],
);
const pss = (saltLength: number) => ({ name: "RSA-PSS", saltLength });
const sig0 = await subtle.sign(pss(0), privateKey, data);
const sig0b = await subtle.sign(pss(0), privateKey, data);
const sig32 = await subtle.sign(pss(32), privateKey, data);
const same = (a: ArrayBuffer, b: ArrayBuffer) => Buffer.from(a).equals(Buffer.from(b));
console.log("pss salt 0 deterministic", same(sig0, sig0b), "salt 32 random", !same(sig32, await subtle.sign(pss(32), privateKey, data)));
console.log("pss verify salt 0 sig 0", await subtle.verify(pss(0), publicKey, sig0, data));
console.log("pss verify salt 0 sig 32", await subtle.verify(pss(0), publicKey, sig32, data));
console.log("pss verify salt 32 sig 0", await subtle.verify(pss(32), publicKey, sig0, data));
console.log("pss verify salt 32 sig 32", await subtle.verify(pss(32), publicKey, sig32, data));
console.log("pss verify salt 0 other data", await subtle.verify(pss(0), publicKey, sig0, new TextEncoder().encode("hellp")));
const flipped = new Uint8Array(sig0).slice();
flipped[flipped.length - 1] ^= 1;
console.log("pss verify salt 0 flipped", await subtle.verify(pss(0), publicKey, flipped, data));
for (const n of [2 ** 32 - 1, 2 ** 32 - 2, 2 ** 31, 2 ** 31 - 1, 95, 94]) console.log("pss sign salt", n, await outcome(subtle.sign(pss(n), privateKey, data)));
for (const n of [2 ** 32 - 1, 2 ** 31, 95, 20]) console.log("pss verify salt", n, await outcome(subtle.verify(pss(n), publicKey, sig32, data)));

// node:crypto over the same keys: saltLength 0 is an empty salt there too, RSA_PSS_SALTLEN_AUTO any salt
const priv = nodeCrypto.createPrivateKey({ key: Buffer.from(await subtle.exportKey("pkcs8", privateKey)), format: "der", type: "pkcs8" });
const pub = nodeCrypto.createPublicKey({ key: Buffer.from(await subtle.exportKey("spki", publicKey)), format: "der", type: "spki" });
const opts = (key: any, saltLength?: number) => ({ key, padding: nodeCrypto.constants.RSA_PKCS1_PSS_PADDING, saltLength });
const nsig0 = nodeCrypto.sign("sha256", data, opts(priv, 0));
console.log("node salt 0 equals web's", Buffer.from(sig0).equals(nsig0));
console.log("node verify salt 0 sig 0", nodeCrypto.verify("sha256", data, opts(pub, 0), nsig0));
console.log("node verify salt 0 sig 32", nodeCrypto.verify("sha256", data, opts(pub, 0), Buffer.from(sig32)));
console.log("node verify auto sig 0", nodeCrypto.verify("sha256", data, opts(pub, nodeCrypto.constants.RSA_PSS_SALTLEN_AUTO), nsig0));
console.log("node verify auto sig 32", nodeCrypto.verify("sha256", data, opts(pub, nodeCrypto.constants.RSA_PSS_SALTLEN_AUTO), Buffer.from(sig32)));
console.log("node verify default sig 32", nodeCrypto.verify("sha256", data, opts(pub), Buffer.from(sig32)));
console.log("node verify digest sig 32", nodeCrypto.verify("sha256", data, opts(pub, nodeCrypto.constants.RSA_PSS_SALTLEN_DIGEST), Buffer.from(sig32)));
