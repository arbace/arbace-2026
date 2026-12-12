// Bun's small utilities (doc/js/SPEC.md §17.2's JS10.12), as Bun's documentation states them (docs/runtime/utils.mdx):
// Bun.peek (a settled promise's value, else the promise; peek.status), Bun.pathToFileURL and Bun.fileURLToPath (node:url's,
// JS10.4), Bun.stripANSI (ECMA-48's escape sequences removed: CSI, OSC, the other string controls and the two-byte escapes, in
// their 7-bit and C1 spellings). Arbace's own, from the documentation.
import util from "arbace:native/util";
import * as url from "node:url";
import { stripANSI } from "arbace:layer/bun/ansi";

export function peek(p: any): any {
  const r = util.promiseState(p);
  if (r === undefined) return p;
  return r[0] === "pending" ? p : r[1];
}

peek.status = function status(p: any): string {
  const r = util.promiseState(p);
  return r === undefined ? "fulfilled" : r[0];
};

// pathToFileURL: the argument converted to a string first (BunObject.cpp's functionPathToFileURL: toWTFString, then
// resolved), so an object with a toString (harness's tempDir) or a number names a path; a Symbol throws as String() does
export function pathToFileURL(p: any): any {
  const u = url.pathToFileURL(`${p}`);
  // Bun's own escaping goes beyond the URL standard's path set: [ ] ^ | ~ are escaped too
  const q = u.pathname.replace(/[\[\]^|~]/g, (c: string) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
  if (q !== u.pathname) u.pathname = q;
  return u;
}

export function fileURLToPath(u: any): string {
  if (typeof u !== "string" && !(u instanceof URL)) {
    const e: any = new TypeError('The "url" argument must be of type string or an instance of URL');
    e.code = "ERR_INVALID_ARG_TYPE";
    throw e;
  }
  return url.fileURLToPath(u);
}

// stripANSI: the escapes ECMA-48 defines removed (CSI, OSC, the control strings, the two-byte and nF escapes, 7-bit and C1),
// by the recognizer sliceAnsi and stringWidth share (JS10.14, ansi.ts)
export { stripANSI };

// Bun's shell, $: parked (the survey's §10.2, doc/js/SPEC.md §17.3), refused by name when called
export function $(..._args: any[]): never {
  const e: any = new Error("Arbace's Bun layer does not provide Bun's shell, $ (parked: survey §10.2)");
  e.code = "ERR_BUILTIN_NOT_PROVIDED";
  throw e;
}

// the configuration calls return $ itself, as Bun's do (test/preload.ts calls $.env at load); running a command refuses
for (const k of ["cwd", "env", "nothrow", "throws"]) ($ as any)[k] = () => $;
for (const k of ["braces", "escape", "Shell"]) ($ as any)[k] = $;

export default { peek, pathToFileURL, fileURLToPath, stripANSI, $ };
