// Bun's utilities of doc/js/SPEC.md §17.2's JS10.5, as Bun's documentation states them (docs/runtime/utils.mdx, semver.mdx,
// toml.mdx): Bun.randomUUIDv7 (RFC 9562's version 7, its counter monotonic), Bun.gzipSync, gunzipSync, deflateSync (raw
// DEFLATE) and inflateSync (node:zlib's natives, JS10.4: Go's compress/flate), Bun.semver (satisfies and order, node-semver's
// ranges), Bun.TOML.parse (the host's TOML 1.0.0 reader, JS10.1's), Bun.escapeHTML and Bun.stringWidth (string-width's
// rules: ANSI escapes ignored, wide and fullwidth characters and emoji two columns, marks and format characters none).
// Arbace's own, from the documentation.
import { Buffer } from "node:buffer";
import zn from "arbace:native/zlib";
import io from "arbace:native/bunio";
import web from "arbace:native/web";
import { parse as tomlParse, stringify as tomlStringify } from "arbace:layer/bun/toml";

const $blob = web.get("$blob");
const blobRecord = (v: any) => $blob.record(v);

// randomUUIDv7

const maxMs = 2 ** 48 - 1;

function random12(): number {
  const b = new Uint8Array(2);
  crypto.getRandomValues(b);
  return ((b[0] << 8) | b[1]) & 0x7ff;
}

// the counters' states: Date.now()'s (RFC 9562 §6.2's clamp: an earlier or the same millisecond counts on from the last) and
// a given timestamp's (the same timestamp again counts on; another starts afresh)
type Clock = { base: number; ms: number; c: number };
const nowClock: Clock = { base: -1, ms: -1, c: 0 };
const givenClock: Clock = { base: -1, ms: -1, c: 0 };

// next: the millisecond and counter of the next UUID at the time t on clock k: a fresh counter (its top bit clear, room to
// grow), else the last one plus one; a counter past 12 bits moves to the next millisecond, never past 2^48-1
function next(k: Clock, t: number, given: boolean): [number, number] {
  if (given ? t !== k.base : t > k.ms) {
    k.base = t;
    k.ms = t;
    k.c = random12();
  } else if (++k.c > 0xfff) {
    if (k.ms < maxMs) k.ms++;
    k.c = random12();
  }
  return [k.ms, k.c];
}

export function randomUUIDv7(encoding?: any, timestamp?: any): any {
  if (typeof encoding === "number" || encoding instanceof Date) {
    timestamp = encoding;
    encoding = undefined;
  }
  let t0: number;
  if (timestamp === undefined) t0 = Date.now();
  else {
    t0 = timestamp instanceof Date ? timestamp.getTime() : Number(timestamp);
    if (!(t0 >= 0 && t0 <= maxMs)) throw new RangeError("timestamp must be between 0 and 281474976710655 (2^48 - 1)");
    t0 = Math.trunc(t0);
  }
  const [ms, c] = next(timestamp === undefined ? nowClock : givenClock, t0, timestamp !== undefined);
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  let t = ms;
  for (let i = 5; i >= 0; i--) {
    b[i] = t % 256;
    t = Math.floor(t / 256);
  }
  b[6] = 0x70 | ((c >> 8) & 0x0f);
  b[7] = c & 0xff;
  b[8] = (b[8] & 0x3f) | 0x80;
  const enc = encoding === undefined ? "hex" : String(encoding);
  if (enc === "buffer") return Buffer.from(b);
  if (enc === "base64" || enc === "base64url") return Buffer.from(b).toString(enc);
  if (enc !== "hex") throw new TypeError("Invalid encoding: " + enc);
  const h = Buffer.from(b).toString("hex");
  return h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20);
}

// compression

function inputBytes(v: any): Uint8Array {
  if (typeof v === "string") return Buffer.from(v);
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  throw new TypeError("Expected a string, an ArrayBuffer or an ArrayBufferView");
}

function levelOf(o: any): number {
  const l = o?.level;
  if (l === undefined) return -1;
  if (typeof l !== "number" || !Number.isInteger(l) || l < -1 || l > 9) throw new RangeError("level must be between -1 and 9");
  return l;
}

// formatOf: the format windowBits names (9..15 zlib, -9..-15 raw, 25..31 gzip), else the function's own
function formatOf(o: any, dflt: string): string {
  const w = o?.windowBits;
  if (w === undefined) return dflt;
  if (w >= 9 && w <= 15) return "deflate";
  if (w <= -9 && w >= -15) return "raw";
  if (w >= 25 && w <= 31) return "gzip";
  throw new RangeError("windowBits must be in 9..15, -9..-15 or 25..31");
}

const unformat: Record<string, string> = { deflate: "inflate", raw: "raw", gzip: "gunzip" };

export function gzipSync(data: any, options?: any): Uint8Array {
  return new Uint8Array(zn.deflate(inputBytes(data), formatOf(options, "gzip"), levelOf(options)));
}
export function deflateSync(data: any, options?: any): Uint8Array {
  return new Uint8Array(zn.deflate(inputBytes(data), formatOf(options, "raw"), levelOf(options)));
}
export function gunzipSync(data: any, options?: any): Uint8Array {
  return new Uint8Array(zn.inflate(inputBytes(data), unformat[formatOf(options, "gzip")]));
}
export function inflateSync(data: any, options?: any): Uint8Array {
  return new Uint8Array(zn.inflate(inputBytes(data), unformat[formatOf(options, "raw")]));
}

// semver

type Ver = { v: number[]; pre: (string | number)[] };

function parseVersion(s: string): Ver | null {
  s = s.trim().replace(/^[=v]+/, "").trim();
  const m = /^(\d+)(?:\.(\d+)(?:\.(\d+))?)?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(s);
  if (!m) return null;
  const nums = [m[1], m[2] ?? "0", m[3] ?? "0"].map(Number);
  if (nums.some(n => n > Number.MAX_SAFE_INTEGER)) return null;
  const pre = m[4] ? m[4].split(".").map(x => (/^\d+$/.test(x) ? Number(x) : x)) : [];
  return { v: nums, pre };
}

function cmpPre(a: (string | number)[], b: (string | number)[]): number {
  if (a.length === 0 && b.length === 0) return 0;
  if (a.length === 0) return 1;
  if (b.length === 0) return -1;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (i >= a.length) return -1;
    if (i >= b.length) return 1;
    const x = a[i], y = b[i];
    if (x === y) continue;
    if (typeof x === "number" && typeof y === "number") return x < y ? -1 : 1;
    if (typeof x === "number") return -1;
    if (typeof y === "number") return 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

function cmp(a: Ver, b: Ver): number {
  for (let i = 0; i < 3; i++) if (a.v[i] !== b.v[i]) return a.v[i] < b.v[i] ? -1 : 1;
  return cmpPre(a.pre, b.pre);
}

type Comp = { op: string; ver: Ver };

const isX = (s: string | undefined) => s === undefined || s === "" || s === "x" || s === "X" || s === "*";

// partial: a partial version's parts (null where x or missing) and its prerelease
function partial(s: string): { p: (number | null)[]; pre: (string | number)[] } | null {
  s = s.trim().replace(/^[=v]+/, "");
  const m = /^(\d+|[xX*])?(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(s);
  if (!m) return null;
  const p: (number | null)[] = [m[1], m[2], m[3]].map(x => (isX(x) ? null : Number(x)));
  for (let i = 1; i < 3; i++) if (p[i - 1] === null) p[i] = null;
  return { p, pre: m[4] ? m[4].split(".").map(x => (/^\d+$/.test(x) ? Number(x) : x)) : [] };
}

const V = (a: number, b: number, c: number, pre: (string | number)[] = []): Ver => ({ v: [a, b, c], pre });
const ZPRE: (string | number)[] = [0];

function comparators(op: string, s: string): Comp[] | null {
  const pp = partial(s);
  if (!pp) return null;
  const [M, m, p] = pp.p;
  const pre = pp.pre;
  if (M === null) return op === "<" || op === ">" ? [{ op: "<", ver: V(0, 0, 0, ZPRE) }] : [];
  switch (op) {
    case "^":
      if (m === null) return [{ op: ">=", ver: V(M, 0, 0) }, { op: "<", ver: V(M + 1, 0, 0, ZPRE) }];
      if (p === null) return M > 0 ? [{ op: ">=", ver: V(M, m, 0) }, { op: "<", ver: V(M + 1, 0, 0, ZPRE) }] : [{ op: ">=", ver: V(0, m, 0) }, { op: "<", ver: V(0, m + 1, 0, ZPRE) }];
      if (M > 0) return [{ op: ">=", ver: V(M, m, p, pre) }, { op: "<", ver: V(M + 1, 0, 0, ZPRE) }];
      if (m > 0) return [{ op: ">=", ver: V(0, m, p, pre) }, { op: "<", ver: V(0, m + 1, 0, ZPRE) }];
      return [{ op: ">=", ver: V(0, 0, p, pre) }, { op: "<", ver: V(0, 0, p + 1, ZPRE) }];
    case "~":
      if (m === null) return [{ op: ">=", ver: V(M, 0, 0) }, { op: "<", ver: V(M + 1, 0, 0, ZPRE) }];
      return [{ op: ">=", ver: V(M, m, p ?? 0, pre) }, { op: "<", ver: V(M, m + 1, 0, ZPRE) }];
    case "":
    case "=":
      if (m === null) return [{ op: ">=", ver: V(M, 0, 0) }, { op: "<", ver: V(M + 1, 0, 0, ZPRE) }];
      if (p === null) return [{ op: ">=", ver: V(M, m, 0) }, { op: "<", ver: V(M, m + 1, 0, ZPRE) }];
      return [{ op: "=", ver: V(M, m, p, pre) }];
    case ">":
      if (m === null) return [{ op: ">=", ver: V(M + 1, 0, 0) }];
      if (p === null) return [{ op: ">=", ver: V(M, m + 1, 0) }];
      return [{ op: ">", ver: V(M, m, p, pre) }];
    case ">=":
      return [{ op: ">=", ver: V(M, m ?? 0, p ?? 0, pre) }];
    case "<":
      return [{ op: "<", ver: V(M, m ?? 0, p ?? 0, m === null || p === null ? ZPRE : pre) }];
    case "<=":
      if (m === null) return [{ op: "<", ver: V(M + 1, 0, 0, ZPRE) }];
      if (p === null) return [{ op: "<", ver: V(M, m + 1, 0, ZPRE) }];
      return [{ op: "<=", ver: V(M, m, p, pre) }];
  }
  return null;
}

function hyphenHigh(s: string): Comp[] {
  const pp = partial(s);
  if (!pp || pp.p[0] === null) return [];
  const [M, m, p] = pp.p as number[];
  if (m === null) return [{ op: "<", ver: V(M + 1, 0, 0, ZPRE) }];
  if (p === null) return [{ op: "<", ver: V(M, m + 1, 0, ZPRE) }];
  return [{ op: "<=", ver: V(M, m, p, pp.pre) }];
}

function parseSet(set: string): Comp[] {
  set = set.trim();
  const hy = /^(\S+)\s+-\s+(\S+)$/.exec(set);
  if (hy) return [...(comparators(">=", hy[1]) ?? []), ...hyphenHigh(hy[2])];
  const toks = set.replace(/(<=|>=|[<>=~^])\s+/g, "$1").split(/\s+/).filter(t => t !== "");
  const out: Comp[] = [];
  for (const t of toks) {
    const m = /^(<=|>=|[<>=~^]|~>)?(.*)$/.exec(t)!;
    const op = m[1] === "~>" ? "~" : m[1] ?? "";
    const c = comparators(op, m[2]);
    if (c) out.push(...c);
  }
  return out;
}

function test(c: Comp, v: Ver): boolean {
  const r = cmp(v, c.ver);
  switch (c.op) {
    case "=": return r === 0;
    case ">": return r > 0;
    case ">=": return r >= 0;
    case "<": return r < 0;
    case "<=": return r <= 0;
  }
  return false;
}

function satisfies(version: any, range: any): boolean {
  const vs = String(version), rs = String(range);
  if (/[^\x00-\x7f]/.test(vs) || /[^\x00-\x7f]/.test(rs)) return false;
  const v = parseVersion(vs);
  if (!v) return false;
  for (const set of rs.split("||")) {
    const comps = parseSet(set);
    if (!comps.every(c => test(c, v))) continue;
    if (v.pre.length > 0 && !comps.some(c => c.ver.pre.length > 0 && c.ver.pre !== ZPRE && c.ver.v[0] === v.v[0] && c.ver.v[1] === v.v[1] && c.ver.v[2] === v.v[2])) continue;
    return true;
  }
  return false;
}

function order(a: any, b: any): number {
  const x = parseVersion(String(a)), y = parseVersion(String(b));
  if (!x || !y) {
    if (!x && !y) return 0;
    return x ? 1 : -1;
  }
  return cmp(x, y);
}

export const semver = { satisfies, order };

// TOML

export const TOML = {
  parse(text: any): any {
    if (text === undefined || text === null) throw new TypeError("Expected a string to parse");
    let s: string;
    if (typeof text === "string") s = text;
    else if (text instanceof ArrayBuffer || (typeof SharedArrayBuffer !== "undefined" && text instanceof SharedArrayBuffer) || ArrayBuffer.isView(text) || (typeof text === "object" && blobRecord(text))) {
      const b = text instanceof ArrayBuffer || (typeof SharedArrayBuffer !== "undefined" && text instanceof SharedArrayBuffer) ? new Uint8Array(text) : ArrayBuffer.isView(text) ? new Uint8Array(text.buffer, text.byteOffset, text.byteLength) : $blob.bytes(text);
      try {
        s = new TextDecoder("utf-8", { fatal: true }).decode(b.slice());
      } catch {
        throw new SyntaxError("TOML Parse error: Invalid UTF-8 byte sequence");
      }
    } else s = String(text);
    if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
    return tomlParse(s.toWellFormed ? s.toWellFormed() : s);
  },
  stringify: tomlStringify,
};

// escapeHTML

export function escapeHTML(v: any): string {
  if (typeof v === "symbol") throw new TypeError("Cannot convert a symbol to a string");
  const s = String(v);
  if (!/[&<>"']/.test(s)) return s;
  return s.replace(/[&<>"']/g, c => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#x27;"));
}

// stringWidth

// wide: the East Asian Wide and Fullwidth ranges (Unicode's EastAsianWidth.txt, in summary) and the emoji presentation blocks
const wideRanges: number[] = [
  0x1100, 0x115f, 0x231a, 0x231b, 0x2329, 0x232a, 0x23e9, 0x23ec, 0x23f0, 0x23f0, 0x23f3, 0x23f3, 0x25fd, 0x25fe,
  0x2614, 0x2615, 0x2648, 0x2653, 0x267f, 0x267f, 0x2693, 0x2693, 0x26a1, 0x26a1, 0x26aa, 0x26ab, 0x26bd, 0x26be,
  0x26c4, 0x26c5, 0x26ce, 0x26ce, 0x26d4, 0x26d4, 0x26ea, 0x26ea, 0x26f2, 0x26f3, 0x26f5, 0x26f5, 0x26fa, 0x26fa,
  0x26fd, 0x26fd, 0x2705, 0x2705, 0x270a, 0x270b, 0x2728, 0x2728, 0x274c, 0x274c, 0x274e, 0x274e, 0x2753, 0x2755,
  0x2757, 0x2757, 0x2795, 0x2797, 0x27b0, 0x27b0, 0x27bf, 0x27bf, 0x2b1b, 0x2b1c, 0x2b50, 0x2b50, 0x2b55, 0x2b55,
  0x2e80, 0x303e, 0x3041, 0x33ff, 0x3400, 0x4dbf, 0x4e00, 0x9fff, 0xa000, 0xa4cf, 0xa960, 0xa97f, 0xac00, 0xd7a3,
  0xf900, 0xfaff, 0xfe10, 0xfe19, 0xfe30, 0xfe6f, 0xff00, 0xff60, 0xffe0, 0xffe6, 0x16fe0, 0x16fe4, 0x16ff0, 0x16ff1,
  0x17000, 0x18cd5, 0x18d00, 0x18d08, 0x1aff0, 0x1b2fb, 0x1f004, 0x1f004, 0x1f0cf, 0x1f0cf, 0x1f18e, 0x1f18e,
  0x1f191, 0x1f19a, 0x1f200, 0x1f202, 0x1f210, 0x1f23b, 0x1f240, 0x1f248, 0x1f250, 0x1f251, 0x1f260, 0x1f265,
  0x1f300, 0x1f320, 0x1f32d, 0x1f335, 0x1f337, 0x1f37c, 0x1f37e, 0x1f393, 0x1f3a0, 0x1f3ca, 0x1f3cf, 0x1f3d3,
  0x1f3e0, 0x1f3f0, 0x1f3f4, 0x1f3f4, 0x1f3f8, 0x1f43e, 0x1f440, 0x1f440, 0x1f442, 0x1f4fc, 0x1f4ff, 0x1f53d,
  0x1f54b, 0x1f54e, 0x1f550, 0x1f567, 0x1f57a, 0x1f57a, 0x1f595, 0x1f596, 0x1f5a4, 0x1f5a4, 0x1f5fb, 0x1f64f,
  0x1f680, 0x1f6c5, 0x1f6cc, 0x1f6cc, 0x1f6d0, 0x1f6d2, 0x1f6d5, 0x1f6d7, 0x1f6dc, 0x1f6df, 0x1f6eb, 0x1f6ec,
  0x1f6f4, 0x1f6fc, 0x1f7e0, 0x1f7eb, 0x1f7f0, 0x1f7f0, 0x1f90c, 0x1f93a, 0x1f93c, 0x1f945, 0x1f947, 0x1f9ff,
  0x1fa70, 0x1fa7c, 0x1fa80, 0x1fa89, 0x1fa8f, 0x1fac6, 0x1face, 0x1fadc, 0x1fadf, 0x1fae9, 0x1faf0, 0x1faf8,
  0x20000, 0x2fffd, 0x30000, 0x3fffd,
];

function isWide(cp: number): boolean {
  let lo = 0, hi = wideRanges.length / 2 - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cp < wideRanges[2 * mid]) hi = mid - 1;
    else if (cp > wideRanges[2 * mid + 1]) lo = mid + 1;
    else return true;
  }
  return false;
}

// ambiguous: the East Asian Ambiguous characters most text holds (Latin-1's, Greek and Cyrillic letters, box drawing)
function isAmbiguous(cp: number): boolean {
  return (cp >= 0xa1 && cp <= 0xff && [0xa1, 0xa4, 0xa7, 0xa8, 0xaa, 0xad, 0xae, 0xb0, 0xb1, 0xb2, 0xb3, 0xb4, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xbc, 0xbd, 0xbe, 0xbf, 0xc6, 0xd0, 0xd7, 0xd8, 0xde, 0xdf, 0xe0, 0xe1, 0xe6, 0xe8, 0xe9, 0xea, 0xec, 0xed, 0xf0, 0xf2, 0xf3, 0xf7, 0xf8, 0xf9, 0xfa, 0xfc, 0xfe].includes(cp)) ||
    (cp >= 0x391 && cp <= 0x3c9) || (cp >= 0x401 && cp <= 0x451) || (cp >= 0x2500 && cp <= 0x257f) || (cp >= 0x2460 && cp <= 0x24e9) || (cp >= 0xe000 && cp <= 0xf8ff);
}

const zeroWidth = /^[\p{Mn}\p{Me}\p{Cf}​‌‍︀-️]$/u;
const pictographic = /^\p{Extended_Pictographic}$/u;
const ansiRe = /[\u001b\u009b](?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[@-Z\\-_])/g;

export function stringWidth(input: any, options?: any): number {
  let s = typeof input === "string" ? input : String(input ?? "");
  const countAnsi = !!options?.countAnsiEscapeCodes;
  const ambiguousNarrow = options?.ambiguousIsNarrow !== false;
  if (!countAnsi) s = s.replace(ansiRe, "");
  let w = 0;
  let afterZWJ = false;
  let ri = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (cp === 0x200d) {
      afterZWJ = true;
      continue;
    }
    if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) {
      if (countAnsi && cp === 0x1b) w++;
      afterZWJ = false;
      continue;
    }
    if (zeroWidth.test(ch)) continue;
    if (cp >= 0x1f3fb && cp <= 0x1f3ff) continue;
    if (cp >= 0x1f1e6 && cp <= 0x1f1ff) {
      ri++;
      if (ri % 2 === 1) w += 2;
      continue;
    }
    ri = 0;
    if (afterZWJ && pictographic.test(ch)) {
      afterZWJ = false;
      continue;
    }
    afterZWJ = false;
    if (isWide(cp)) w += 2;
    else if (!ambiguousNarrow && isAmbiguous(cp)) w += 2;
    else w += 1;
  }
  return w;
}

export default { randomUUIDv7, gzipSync, gunzipSync, deflateSync, inflateSync, semver, TOML, escapeHTML, stringWidth };
