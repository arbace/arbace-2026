// node:tls (doc/js/SPEC.md §17's JS10.11): rootCertificates, Mozilla's roots as Go's x509roots bundle carries them
// (frozen, PEM without a trailing newline), the defaults; its sockets, servers and contexts refused until node:net's
// sockets carry them (JS10.13)
import tls from "node:tls";
import { createRequire } from "node:module";
const roots = tls.rootCertificates;
console.log(Array.isArray(roots), Object.isFrozen(roots), roots.length > 100, roots === tls.rootCertificates);
console.log(roots.every(p => p.startsWith("-----BEGIN CERTIFICATE-----\n") && p.endsWith("\n-----END CERTIFICATE-----")));
console.log(new Set(roots).size === roots.length);
console.log(tls.DEFAULT_MIN_VERSION, tls.DEFAULT_MAX_VERSION, tls.DEFAULT_ECDH_CURVE, tls.CLIENT_RENEG_LIMIT, tls.CLIENT_RENEG_WINDOW);
console.log(createRequire(import.meta.url)("tls") === tls);
for (const name of ["connect", "createServer", "createSecureContext", "checkServerIdentity", "getCiphers"]) {
  try { tls[name](); console.log(name, "returned"); } catch (e) { console.log(name, e.code); }
}
