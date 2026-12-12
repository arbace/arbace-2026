// Bun's small utilities (doc/js/SPEC.md §17.2's JS10.12), as Bun's documentation states them (docs/runtime/utils.mdx):
// Bun.peek (a settled promise's value, else the promise; peek.status), Bun.pathToFileURL and Bun.fileURLToPath (node:url's,
// JS10.4), Bun.stripANSI (ECMA-48's escape sequences removed: CSI, OSC, the other string controls and the two-byte escapes, in
// their 7-bit and C1 spellings). Arbace's own, from the documentation.
import util from "arbace:native/util";
import * as url from "node:url";

export function peek(p: any): any {
  const r = util.promiseState(p);
  if (r === undefined) return p;
  return r[0] === "pending" ? p : r[1];
}

peek.status = function status(p: any): string {
  const r = util.promiseState(p);
  return r === undefined ? "fulfilled" : r[0];
};

export function pathToFileURL(p: any): any {
  if (typeof p !== "string") {
    const e: any = new TypeError('The "path" argument must be of type string');
    e.code = "ERR_INVALID_ARG_TYPE";
    throw e;
  }
  return url.pathToFileURL(p);
}

export function fileURLToPath(u: any): string {
  if (typeof u !== "string" && !(u instanceof URL)) {
    const e: any = new TypeError('The "url" argument must be of type string or an instance of URL');
    e.code = "ERR_INVALID_ARG_TYPE";
    throw e;
  }
  return url.fileURLToPath(u);
}

// stripANSI: ESC [ ... final (CSI, also C1's 0x9B), ESC ] ... BEL|ST (OSC, also 0x9D; ST is ESC \ or 0x9C), ESC P|X|^|_ ...
// ST (DCS, SOS, PM, APC; also 0x90, 0x98, 0x9E, 0x9F), and ESC followed by one character of 0x20-0x7E (with intermediates)
const ansiPattern =
  /(?:\u001b\[|\u009b)[\x30-\x3f]*[\x20-\x2f]*[\x40-\x7e]|(?:\u001b\]|\u009d)[\s\S]*?(?:\u0007|\u001b\\|\u009c)|(?:\u001b[PX^_]|[\u0090\u0098\u009e\u009f])[\s\S]*?(?:\u001b\\|\u009c)|\u001b[\x20-\x2f]*[\x30-\x7e]/g;

export function stripANSI(s: any): string {
  const str = typeof s === "string" ? s : String(s);
  if (str.indexOf("\u001b") < 0 && !/[\u0090-\u009f]/.test(str)) return str;
  return str.replace(ansiPattern, "");
}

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
