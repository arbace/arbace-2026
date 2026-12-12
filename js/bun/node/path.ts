// node:path (doc/js/SPEC.md §17.2's JS10.4): Node's path module as its documentation states it (path.md): the POSIX
// functions (the module itself, path.posix) and the Windows ones (path.win32), each written here from the documented
// behaviour; the working directory resolve starts from is the Bun host's. Arbace's own; no engine's or runtime's code.
import { validateString } from "arbace:layer/internal/errors";
import fsn from "arbace:native/fs";

// resolve's arguments are refused in Bun's words, not validateString's ("property", "got TYPE"; test/js/node/path/resolve.test.js, JS10.14)
function bunArgType(name, kind, v) {
  const e = new TypeError(`The "${name}" property must be of type ${kind}, got ${typeof v}`);
  e.code = "ERR_INVALID_ARG_TYPE";
  return e;
}
// pstr: a path argument; a String object is taken as its string (its [Symbol.toPrimitive] run once, in the order the
// arguments are read), as Bun takes them (test/js/node/path/path.test.js); anything else not a string refused
// (JS10.13 converted them by valueOf in a wrapper of each function; the merge with JS10.14 keeps this one conversion)
function pstr(v, name) {
  if (typeof v === "string") return v;
  if (v instanceof String) return `${v}`;
  validateString(v, name);
}
function pathsArg(p, i) {
  if (typeof p === "string") return p;
  if (p instanceof String) return `${p}`;
  throw bunArgType(`paths[${i}]`, "string", p);
}
// format's object likewise (test/js/node/path/parse-format.test.js)
function validatePathObject(o) {
  if (o === null || typeof o !== "object" || Array.isArray(o)) throw bunArgType("pathObject", "object", o);
}

type Path = any;

// normalizeParts is the segments with "." dropped and ".." folding its predecessor (kept when nothing precedes it and the
// path is relative).
function normalizeParts(parts: string[], absolute: boolean): string[] {
  const out: string[] = [];
  for (const p of parts) {
    if (p === "" || p === ".") continue;
    if (p === "..") {
      if (out.length > 0 && out[out.length - 1] !== "..") out.pop();
      else if (!absolute) out.push("..");
      continue;
    }
    out.push(p);
  }
  return out;
}

// extOf is the extension of a final segment: from its last dot, none when the dot leads it, the segment being "..".
function extOf(name: string): string {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return "";
  if (/^\.+$/.test(name.slice(0, dot)) && name === "..") return "";
  return name.slice(dot);
}

// baseOf: name less suffix; a name that is the suffix whole is kept when a directory precedes it, else "" (Bun's answers in
// test/js/node/path/basename.test.js: ("a", "a") is "", ("aaa/bbb", "bbb") is "bbb"; JS10.14)
function baseOf(name: string, suffix?: string, inDir?: boolean): string {
  if (inDir && name === suffix) return name;
  if (suffix !== undefined && suffix !== "" && name.endsWith(suffix)) return name.slice(0, name.length - suffix.length);
  return name;
}

const posix: Path = {
  sep: "/",
  delimiter: ":",
  normalize(p: string): string {
    p = pstr(p, "path");
    if (p === "") return ".";
    const abs = p.charCodeAt(0) === 47;
    const trailing = p.charCodeAt(p.length - 1) === 47;
    let s = normalizeParts(p.split("/"), abs).join("/");
    if (s === "" && !abs) s = ".";
    if (s !== "" && trailing) s += "/";
    return abs ? "/" + s : s;
  },
  join(...args: string[]): string {
    const xs: string[] = [];
    for (let a of args) {
      a = pstr(a, "path");
      if (a !== "") xs.push(a);
    }
    if (xs.length === 0) return ".";
    return posix.normalize(xs.join("/"));
  },
  resolve(...args: string[]): string {
    let resolved = "";
    let abs = false;
    for (let i = args.length - 1; i >= -1 && !abs; i--) {
      let p = i >= 0 ? args[i] : fsn.cwd();
      if (i >= 0) p = pathsArg(p, i);
      else p = pstr(p, "path");
      if (p === "") continue;
      resolved = p + "/" + resolved;
      abs = p.charCodeAt(0) === 47;
    }
    const s = normalizeParts(resolved.split("/"), abs).join("/");
    if (abs) return "/" + s;
    return s.length > 0 ? s : ".";
  },
  isAbsolute(p: string): boolean {
    p = pstr(p, "path");
    return p.length > 0 && p.charCodeAt(0) === 47;
  },
  relative(from: string, to: string): string {
    from = pstr(from, "from");
    to = pstr(to, "to");
    if (from === to) return "";
    const f = posix.resolve(from), t = posix.resolve(to);
    if (f === t) return "";
    const fs = f === "/" ? [] : f.slice(1).split("/");
    const ts = t === "/" ? [] : t.slice(1).split("/");
    let i = 0;
    while (i < fs.length && i < ts.length && fs[i] === ts[i]) i++;
    const up = fs.slice(i).map(() => "..");
    return up.concat(ts.slice(i)).join("/");
  },
  toNamespacedPath(p: string): string {
    return p;
  },
  dirname(p: string): string {
    p = pstr(p, "path");
    if (p.length === 0) return ".";
    const root = p.charCodeAt(0) === 47;
    let end = -1;
    let seenName = false;
    for (let i = p.length - 1; i >= 1; i--) {
      if (p.charCodeAt(i) === 47) {
        if (seenName) { end = i; break; }
      } else seenName = true;
    }
    if (end === -1) return root ? "/" : ".";
    if (root && end === 1) return "//";
    return p.slice(0, end);
  },
  basename(p: string, suffix?: string): string {
    p = pstr(p, "path");
    if (suffix !== undefined) suffix = pstr(suffix, "suffix");
    let end = p.length;
    while (end > 0 && p.charCodeAt(end - 1) === 47) end--;
    if (end === 0) return "";
    const slash = p.lastIndexOf("/", end - 1);
    return baseOf(p.slice(slash + 1, end), suffix, slash >= 0);
  },
  extname(p: string): string {
    p = pstr(p, "path");
    let end = p.length;
    while (end > 0 && p.charCodeAt(end - 1) === 47) end--;
    return extOf(p.slice(p.lastIndexOf("/", end - 1) + 1, end));
  },
  format(o: any): string {
    validatePathObject(o);
    return formatWith("/", o);
  },
  parse(p: string): any {
    p = pstr(p, "path");
    const r = { root: "", dir: "", base: "", ext: "", name: "" };
    if (p.length === 0) return r;
    const abs = p.charCodeAt(0) === 47;
    if (abs) r.root = "/";
    let end = p.length;
    while (end > 1 && p.charCodeAt(end - 1) === 47) end--;
    const slash = p.lastIndexOf("/", end - 1);
    const base = p.slice(slash + 1, end);
    if (abs && end === 1) {
      r.dir = "/";
      return r;
    }
    r.base = base;
    r.ext = extOf(base);
    r.name = r.ext ? base.slice(0, base.length - r.ext.length) : base;
    if (slash > 0) r.dir = p.slice(0, slash);
    else if (abs) r.dir = "/";
    return r;
  },
  matchesGlob(p: string, pattern: string): boolean {
    p = pstr(p, "path");
    pattern = pstr(pattern, "pattern");
    return globRegExp(pattern).test(p);
  },
};

function formatWith(sep: string, o: any): string {
  const dir = o.dir || o.root;
  let ext = o.ext || "";
  if (ext && ext[0] !== ".") ext = "." + ext;
  const base = o.base || (o.name || "") + ext;
  if (!dir) return base;
  return dir === o.root ? dir + base : dir + sep + base;
}

// globRegExp is a glob's expression: *, ** (any segments), ?, [...] and {a,b}.
function globRegExp(g: string): RegExp {
  let s = "";
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === "*") {
      if (g[i + 1] === "*") {
        i++;
        if (g[i + 1] === "/") { i++; s += "(?:.*/)?"; } else s += ".*";
      } else s += "[^/]*";
    } else if (c === "?") s += "[^/]";
    else if (c === "[") {
      const j = g.indexOf("]", i + 1);
      if (j < 0) s += "\\[";
      else { s += "[" + g.slice(i + 1, j).replace(/^!/, "^").replace(/\\/g, "\\\\") + "]"; i = j; }
    } else if (c === "{") {
      const j = g.indexOf("}", i + 1);
      if (j < 0) s += "\\{";
      else { s += "(?:" + g.slice(i + 1, j).split(",").map((x) => globRegExp(x).source.slice(1, -1)).join("|") + ")"; i = j; }
    } else s += c.replace(/[.+^$()|\\]/g, "\\$&");
  }
  return new RegExp("^" + s + "$");
}

// The Windows functions: a path is its device root (a drive "C:", a UNC root "\\server\share", or none), whether that root
// is absolute (a separator follows it), and the rest; both separators read, "\" written.
function isSep(c: number): boolean {
  return c === 47 || c === 92;
}

function winRoot(p: string): { device: string; abs: boolean; rest: string } {
  const n = p.length;
  if (n === 0) return { device: "", abs: false, rest: "" };
  const c0 = p.charCodeAt(0);
  if (isSep(c0)) {
    if (n > 1 && isSep(p.charCodeAt(1))) {
      // a UNC root: \\server\share
      let j = 2;
      while (j < n && !isSep(p.charCodeAt(j))) j++;
      if (j < n && j !== 2) {
        let k = j;
        while (k < n && isSep(p.charCodeAt(k))) k++;
        if (k < n) {
          let e = k;
          while (e < n && !isSep(p.charCodeAt(e))) e++;
          if (e === n) return { device: "\\\\" + p.slice(2, j) + "\\" + p.slice(k), abs: true, rest: "" };
          if (e !== k) return { device: "\\\\" + p.slice(2, j) + "\\" + p.slice(k, e), abs: true, rest: p.slice(e) };
        }
      }
    }
    return { device: "", abs: true, rest: p };
  }
  if (n >= 2 && p.charCodeAt(1) === 58 && /[a-zA-Z]/.test(p[0])) {
    const abs = n > 2 && isSep(p.charCodeAt(2));
    return { device: p.slice(0, 2), abs, rest: p.slice(2) };
  }
  return { device: "", abs: false, rest: p };
}

function winNormalizeRest(rest: string, abs: boolean): string {
  return normalizeParts(rest.split(/[\\/]+/), abs).join("\\");
}

const win32: Path = {
  sep: "\\",
  delimiter: ";",
  normalize(p: string): string {
    p = pstr(p, "path");
    if (p === "") return ".";
    const r = winRoot(p);
    let tail = winNormalizeRest(r.rest, r.abs);
    if (tail === "" && !r.abs) tail = ".";
    if (tail !== "" && isSep(p.charCodeAt(p.length - 1))) tail += "\\";
    if (r.device.startsWith("\\\\")) return r.device + "\\" + tail;
    return r.device + (r.abs ? "\\" : "") + (tail === "." && r.device ? "." : tail);
  },
  join(...args: string[]): string {
    const xs: string[] = [];
    for (let a of args) {
      a = pstr(a, "path");
      if (a !== "") xs.push(a);
    }
    if (xs.length === 0) return ".";
    let joined = xs.join("\\");
    // a first argument that looks like a UNC root keeps its two leading separators only when it starts with them
    const first = xs[0];
    if (!(first.length > 1 && isSep(first.charCodeAt(0)) && isSep(first.charCodeAt(1)))) {
      joined = joined.replace(/^[\\/]{2,}/, "\\");
    }
    return win32.normalize(joined);
  },
  resolve(...args: string[]): string {
    let device = "", tail = "", abs = false;
    for (let i = args.length - 1; i >= -1; i--) {
      let p: string;
      if (i >= 0) {
        p = args[i];
        p = pathsArg(p, i);
        if (p === "") continue;
      } else if (!device) p = fsn.cwd();
      else p = device + "\\";
      const r = winRoot(p);
      if (r.device) {
        if (device && r.device.toLowerCase() !== device.toLowerCase()) continue;
        if (!device) device = r.device;
      }
      if (!abs) {
        tail = r.rest + "\\" + tail;
        abs = r.abs;
      }
      if (abs && device) break;
    }
    const t = winNormalizeRest(tail, abs);
    if (device.startsWith("\\\\")) return device + "\\" + t;
    return device + (abs ? "\\" : "") + t || ".";
  },
  isAbsolute(p: string): boolean {
    p = pstr(p, "path");
    return winRoot(p).abs;
  },
  relative(from: string, to: string): string {
    from = pstr(from, "from");
    to = pstr(to, "to");
    if (from === to) return "";
    const f = win32.resolve(from), t = win32.resolve(to);
    if (f === t || f.toLowerCase() === t.toLowerCase()) return "";
    const fr = winRoot(f), tr = winRoot(t);
    if (fr.device.toLowerCase() !== tr.device.toLowerCase()) return t;
    const fs = fr.rest.split("\\").filter((x) => x !== "");
    const ts = tr.rest.split("\\").filter((x) => x !== "");
    let i = 0;
    while (i < fs.length && i < ts.length && fs[i].toLowerCase() === ts[i].toLowerCase()) i++;
    return fs.slice(i).map(() => "..").concat(ts.slice(i)).join("\\");
  },
  toNamespacedPath(p: string): string {
    if (typeof p !== "string" || p.length === 0) return p;
    const r = win32.resolve(p);
    if (r.length <= 2) return p;
    if (r.startsWith("\\\\")) {
      if (r[2] !== "?" && r[2] !== ".") return "\\\\?\\UNC\\" + r.slice(2);
      // a path already namespaced (\\?\ or \\.\) is its resolved form, as Bun gives it (JS10.14)
      return r;
    } else if (/^[a-zA-Z]:\\/.test(r)) return "\\\\?\\" + r;
    return p;
  },
  dirname(p: string): string {
    p = pstr(p, "path");
    if (p.length === 0) return ".";
    const r = winRoot(p);
    const prefix = p.slice(0, p.length - r.rest.length);
    if (r.rest === "" ) return prefix;
    let end = r.rest.length;
    while (end > 0 && isSep(r.rest.charCodeAt(end - 1))) end--;
    if (end === 0) return p.slice(0, prefix.length + 1);
    let i = end - 1;
    while (i >= 0 && !isSep(r.rest.charCodeAt(i))) i--;
    if (i < 0) return prefix || (r.abs ? p.slice(0, 1) : ".");
    // one separator taken off, those before it kept (as posix.dirname; parse and format agree; JS10.14)
    if (i === 0) return prefix + r.rest.slice(0, 1);
    return prefix + r.rest.slice(0, i);
  },
  basename(p: string, suffix?: string): string {
    p = pstr(p, "path");
    if (suffix !== undefined) suffix = pstr(suffix, "suffix");
    const r = winRoot(p);
    const rest = r.rest;
    let end = rest.length;
    while (end > 0 && isSep(rest.charCodeAt(end - 1))) end--;
    let i = end - 1;
    while (i >= 0 && !isSep(rest.charCodeAt(i))) i--;
    return baseOf(rest.slice(i + 1, end), suffix, i >= 0 || rest.length < p.length);
  },
  extname(p: string): string {
    p = pstr(p, "path");
    const b = win32.basename(p);
    return extOf(b);
  },
  format(o: any): string {
    validatePathObject(o);
    return formatWith("\\", o);
  },
  parse(p: string): any {
    p = pstr(p, "path");
    const out = { root: "", dir: "", base: "", ext: "", name: "" };
    if (p.length === 0) return out;
    const r = winRoot(p);
    const prefixLen = p.length - r.rest.length;
    out.root = p.slice(0, prefixLen) + (r.abs && r.rest.length > 0 && isSep(r.rest.charCodeAt(0)) ? r.rest[0] : "");
    if (r.device.startsWith("\\\\")) out.root = p.slice(0, prefixLen) + (r.rest ? r.rest[0] : "");
    const base = win32.basename(p);
    if (base === "" || p.length === out.root.length) {
      out.dir = out.root;
      return out;
    }
    out.base = base;
    out.ext = extOf(base);
    out.name = out.ext ? base.slice(0, base.length - out.ext.length) : base;
    // dir: the text before the base less one separator, the separators before it kept (as format gives the path back; JS10.14)
    let end = p.length;
    while (end > out.root.length && isSep(p.charCodeAt(end - 1))) end--;
    const start = end - base.length;
    out.dir = start > 0 && start !== out.root.length ? p.slice(0, start - 1) : out.root;
    return out;
  },
  matchesGlob(p: string, pattern: string): boolean {
    return globRegExp(pattern.replace(/\\/g, "/")).test(p.replace(/\\/g, "/"));
  },
};

posix.posix = win32.posix = posix;
posix.win32 = win32.win32 = win32;
// _makeLong: toNamespacedPath's old name, kept by Node (JS10.14)
posix._makeLong = posix.toNamespacedPath;
win32._makeLong = win32.toNamespacedPath;

export default posix;
export const { sep, delimiter, normalize, join, resolve, isAbsolute, relative, toNamespacedPath, dirname, basename, extname, format, parse, matchesGlob, _makeLong } = posix;
export { posix, win32 };
