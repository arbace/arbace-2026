// util.inspect and util.format (doc/js/SPEC.md §17.2's JS10.4) as Node's util documentation states them (util.md:
// util.inspect's options depth, colors, showHidden, breakLength, compact, sorted, maxArrayLength, maxStringLength,
// getters, numericSeparator; util.inspect.custom; util.format's %s %d %i %f %j %o %O %c %%): the walk is Arbace's own.
// A value's text follows Node's documented shapes ("{ a: 1 }", "[ 1, 2 ]", "Map(1) { 'a' => 1 }", "[Function: f]",
// "<ref *1>" and "[Circular *1]"); the layout is the one-line-or-one-entry-a-line rule (breakLength 80, compact 3), without
// Node's column grouping of long arrays.
import un from "arbace:native/util";

export const custom = Symbol.for("nodejs.util.inspect.custom");

export const defaultOptions: any = {
  showHidden: false, depth: 2, colors: false, customInspect: true, showProxy: false, maxArrayLength: 100,
  maxStringLength: 10000, breakLength: 80, compact: 3, sorted: false, getters: false, numericSeparator: false,
};

const styles: any = {
  special: "cyan", number: "yellow", bigint: "yellow", boolean: "yellow", undefined: "grey", null: "bold",
  string: "green", symbol: "green", date: "magenta", regexp: "red", module: "underline",
};
const colorCodes: any = {
  bold: [1, 22], italic: [3, 23], underline: [4, 24], inverse: [7, 27], white: [37, 39], grey: [90, 39], gray: [90, 39],
  black: [30, 39], blue: [34, 39], cyan: [36, 39], green: [32, 39], magenta: [35, 39], red: [31, 39], yellow: [33, 39],
};

function stylize(ctx: any, s: string, kind: string): string {
  if (!ctx.colors) return s;
  const c = colorCodes[styles[kind]];
  return c ? "\x1b[" + c[0] + "m" + s + "\x1b[" + c[1] + "m" : s;
}

const strEscapes: any = { "\n": "\\n", "\t": "\\t", "\r": "\\r", "\b": "\\b", "\f": "\\f", "\v": "\\v", "\\": "\\\\" };

export function quote(s: string): string {
  let q = "'";
  if (s.includes("'")) {
    if (!s.includes('"')) q = '"';
    else if (!s.includes("`") && !s.includes("${")) q = "`";
  }
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const code = s.charCodeAt(i);
    if (c === q) out += "\\" + c;
    else if (strEscapes[c]) out += strEscapes[c];
    else if (code < 32 || code === 127) out += "\\x" + code.toString(16).toUpperCase().padStart(2, "0");
    else if (code >= 0xd800 && code <= 0xdfff) {
      const next = s.charCodeAt(i + 1);
      if (code <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
        out += c + s[i + 1];
        i++;
      } else out += "\\u" + code.toString(16).toUpperCase().padStart(4, "0");
    } else out += c;
  }
  return q + out + q;
}

function isIdent(k: string): boolean {
  return /^[a-zA-Z_][a-zA-Z_0-9]*$/.test(k);
}

function keyText(ctx: any, k: any): string {
  if (typeof k === "symbol") return "[" + stylize(ctx, k.toString(), "symbol") + "]";
  if (isIdent(k)) return k;
  return stylize(ctx, quote(k), "string");
}

function sep(n: number): string {
  const s = String(n);
  const [i, f] = s.split(".");
  const g = (x: string) => x.replace(/\B(?=(\d{3})+(?!\d))/g, "_");
  return f !== undefined ? g(i) + "." + f.replace(/(\d{3})(?=\d)/g, "$1_") : g(i);
}

function prim(ctx: any, v: any): string {
  switch (typeof v) {
    case "string": {
      let s = v;
      let more = "";
      if (s.length > ctx.maxStringLength) {
        more = "... " + (s.length - ctx.maxStringLength) + " more character" + (s.length - ctx.maxStringLength > 1 ? "s" : "");
        s = s.slice(0, ctx.maxStringLength);
      }
      return stylize(ctx, quote(s), "string") + more;
    }
    case "number":
      return stylize(ctx, Object.is(v, -0) ? "-0" : ctx.numericSeparator ? sep(v) : String(v), "number");
    case "bigint":
      return stylize(ctx, (ctx.numericSeparator ? sep(Number(v)) : String(v)) + "n", "bigint");
    case "boolean":
      return stylize(ctx, String(v), "boolean");
    case "undefined":
      return stylize(ctx, "undefined", "undefined");
    case "symbol":
      return stylize(ctx, v.toString(), "symbol");
  }
  return stylize(ctx, "null", "null");
}

function ctorName(o: any): string | null {
  let p = o;
  while (p !== null) {
    const d = Object.getOwnPropertyDescriptor(p, "constructor");
    if (d && typeof d.value === "function" && typeof d.value.name === "string" && d.value.name !== "") return d.value.name;
    p = Object.getPrototypeOf(p);
  }
  return null;
}

function fnBase(f: any): string {
  let src = "";
  try {
    src = Function.prototype.toString.call(f);
  } catch {}
  const name = typeof f.name === "string" ? f.name : "";
  if (src.startsWith("class") && /^class\b/.test(src)) {
    let s = "[class " + (name || "(anonymous)");
    const sup = Object.getPrototypeOf(f);
    if (sup && sup !== Function.prototype && sup.name) s += " extends " + sup.name;
    return s + "]";
  }
  const t = Object.prototype.toString.call(f).slice(8, -1);
  let kind = "Function";
  if (t === "AsyncFunction" || t === "GeneratorFunction" || t === "AsyncGeneratorFunction") kind = t;
  return "[" + kind + (name ? ": " + name : " (anonymous)") + "]";
}

function errText(e: any): string {
  const stack = typeof e.stack === "string" && e.stack ? e.stack : "";
  const name = e.name ?? "Error";
  const msg = e.message ?? "";
  let head = msg ? String(name) + ": " + msg : String(name);
  if (stack && stack.startsWith(head)) return stack;
  if (stack) return stack;
  return "[" + head + "]";
}

function typedName(v: any): string | null {
  const t = Object.prototype.toString.call(v).slice(8, -1);
  return /Array$/.test(t) && ArrayBuffer.isView(v) && t !== "DataView" ? t : null;
}

export function inspect(v: any, opts?: any): string {
  const ctx: any = Object.assign({}, defaultOptions);
  if (typeof opts === "boolean") ctx.showHidden = opts;
  else if (opts) for (const k of Object.keys(opts)) if (opts[k] !== undefined || k === "depth") ctx[k] = opts[k];
  if (arguments.length > 2 && arguments[2] !== undefined) ctx.depth = arguments[2];
  if (arguments.length > 3 && arguments[3] !== undefined) ctx.colors = arguments[3];
  if (ctx.depth === null) ctx.depth = Infinity;
  ctx.seen = [];
  ctx.circular = new Map();
  ctx.indent = "";
  ctx.level = 0;
  return fmt(ctx, v, 0, true);
}
inspect.custom = custom;
inspect.defaultOptions = defaultOptions;
inspect.styles = styles;
inspect.colors = colorCodes;

function fmt(ctx: any, v: any, depth: number, top = false): string {
  if (v === null || (typeof v !== "object" && typeof v !== "function")) return prim(ctx, v);
  if (ctx.customInspect) {
    let f: any;
    try {
      f = v[custom];
    } catch {}
    if (typeof f === "function" && f !== inspect) {
      const opts = Object.assign({}, ctx, { depth: ctx.depth - depth, stylize: (s: string, k: string) => stylize(ctx, s, k) });
      delete opts.seen;
      delete opts.circular;
      const r = f.call(v, ctx.depth - depth, opts, inspect);
      if (r !== v) return typeof r === "string" ? r.split("\n").join("\n" + ctx.indent) : fmt(ctx, r, depth);
    }
  }
  if (ctx.seen.includes(v)) {
    let n = ctx.circular.get(v);
    if (n === undefined) {
      n = ctx.circular.size + 1;
      ctx.circular.set(v, n);
    }
    return stylize(ctx, "[Circular *" + n + "]", "special");
  }
  const s = fmtObject(ctx, v, depth);
  const n = ctx.circular.get(v);
  if (n !== undefined) return "<ref *" + n + "> " + s;
  return s;
}

function entriesOf(ctx: any, o: any, skip: (k: any) => boolean, depth: number, arrayLike: boolean): string[] {
  let keys: any[] = ctx.showHidden ? Reflect.ownKeys(o) : Object.keys(o).concat(Object.getOwnPropertySymbols(o).filter((s) => Object.prototype.propertyIsEnumerable.call(o, s)));
  keys = keys.filter((k) => !skip(k));
  if (ctx.sorted) keys.sort(typeof ctx.sorted === "function" ? ctx.sorted : undefined);
  const out: string[] = [];
  for (const k of keys) out.push(prop(ctx, o, k, depth, arrayLike));
  return out;
}

function prop(ctx: any, o: any, k: any, depth: number, arrayLike = false): string {
  const d = Object.getOwnPropertyDescriptor(o, k) || { value: o[k], enumerable: true };
  let val: string;
  if ("value" in d) {
    ctx.indent += "  ";
    val = fmt(ctx, d.value, depth + 1);
    ctx.indent = ctx.indent.slice(2);
  } else if (d.get) {
    if (ctx.getters) {
      try {
        val = stylize(ctx, d.set ? "[Getter/Setter: " : "[Getter: ", "special") + fmt(ctx, d.get.call(o), depth + 1) + stylize(ctx, "]", "special");
      } catch (e) {
        val = stylize(ctx, "[Getter: <Inspection threw>]", "special");
      }
    } else val = stylize(ctx, d.set ? "[Getter/Setter]" : "[Getter]", "special");
  } else val = stylize(ctx, d.set ? "[Setter]" : "undefined", d.set ? "special" : "undefined");
  const name = d.enumerable === false ? "[" + (typeof k === "symbol" ? k.toString() : k) + "]" : keyText(ctx, k);
  return name + ": " + val;
}

function fmtObject(ctx: any, o: any, depth: number): string {
  const saved = ctx.nest ?? 0;
  ctx.nest = 0;
  try {
    ctx.leaf = false;
    const s = fmtObjectIn(ctx, o, depth);
    ctx.levels = ctx.leaf ? 0 : ctx.nest + 1;
    ctx.leaf = false;
    return s;
  } finally {
    ctx.nest = Math.max(saved, (ctx.levels ?? 0));
    ctx.levels = 0;
  }
}

function fmtObjectIn(ctx: any, o: any, depth: number): string {
  const name = ctorName(o);
  const tag = Object.prototype.toString.call(o).slice(8, -1);
  let prefix = "";
  let braces = ["{", "}"];
  let items: string[] = [];
  let skip = (_k: any) => false;
  let arrayLike = false;
  let base = "";
  const nullProto = Object.getPrototypeOf(o) === null;
  const label = (fallback: string, size?: number) => {
    let n = name ?? fallback;
    if (nullProto) n = "[" + fallback + (size !== undefined ? "(" + size + ")" : "") + ": null prototype]";
    else if (size !== undefined) n += "(" + size + ")";
    const t = o[Symbol.toStringTag];
    if (typeof t === "string" && t !== "" && t !== (name ?? fallback) && !nullProto) n += " [" + t + "]";
    return n + " ";
  };
  if (Array.isArray(o)) {
    braces = ["[", "]"];
    if (name !== "Array" || nullProto) prefix = label("Array", o.length);
    arrayLike = true;
    skip = (k) => typeof k === "string" && (/^(0|[1-9]\d*)$/.test(k) && Number(k) < 4294967295 || k === "length" && !ctx.showHidden);
  } else if (typeof o === "function") {
    base = fnBase(o);
    skip = (k) => k === "prototype" && !ctx.showHidden || k === "length" || k === "name";
    if (typeof o.prototype === "object" && /^\[class/.test(base)) skip = (k) => k === "prototype" || k === "length" || k === "name";
    const ks = Object.keys(o).filter((k) => !skip(k));
    if (ks.length === 0 && Object.getOwnPropertySymbols(o).length === 0) return stylize(ctx, base, "special");
    base = stylize(ctx, base, "special");
  } else if (tag === "RegExp" && o instanceof RegExp) {
    base = stylize(ctx, RegExp.prototype.toString.call(o), "regexp");
    if (Object.keys(o).length === 0) return base;
  } else if (tag === "Date" && o instanceof Date) {
    const t = o.getTime();
    base = stylize(ctx, Number.isNaN(t) ? "Invalid Date" : o.toISOString(), "date");
    if (Object.keys(o).length === 0) return base;
  } else if (o instanceof Error) {
    base = errText(o);
    skip = (k) => k === "stack" || k === "message";
    const ks = Object.keys(o).filter((k) => !skip(k));
    if (ks.length === 0) return base;
  } else if (o instanceof Map || tag === "Map") {
    prefix = label("Map", o.size);
    if (depth > ctx.depth) {
      ctx.leaf = true;
      return stylize(ctx, "[Map]", "special");
    }
    ctx.seen.push(o);
    for (const [k, v] of Map.prototype.entries.call(o)) {
      ctx.indent += "  ";
      items.push(fmt(ctx, k, depth + 1) + " => " + fmt(ctx, v, depth + 1));
      ctx.indent = ctx.indent.slice(2);
    }
    ctx.seen.pop();
  } else if (o instanceof Set || tag === "Set") {
    prefix = label("Set", o.size);
    if (depth > ctx.depth) {
      ctx.leaf = true;
      return stylize(ctx, "[Set]", "special");
    }
    ctx.seen.push(o);
    for (const v of Set.prototype.values.call(o)) {
      ctx.indent += "  ";
      items.push(fmt(ctx, v, depth + 1));
      ctx.indent = ctx.indent.slice(2);
    }
    ctx.seen.pop();
  } else if (typedName(o)) {
    braces = ["[", "]"];
    prefix = (name ?? typedName(o)) + "(" + o.length + ") ";
    arrayLike = true;
    skip = (k) => typeof k === "string" && /^(0|[1-9]\d*)$/.test(k);
  } else if (tag === "ArrayBuffer" || tag === "SharedArrayBuffer") {
    const b = new Uint8Array(o);
    const hex = Array.from(b.slice(0, 50), (x) => x.toString(16).padStart(2, "0")).join(" ") + (b.length > 50 ? " ... " + (b.length - 50) + " more byte" + (b.length - 50 > 1 ? "s" : "") : "");
    prefix = (name ?? tag) + " ";
    items.push("[Uint8Contents]: <" + hex + ">", "byteLength: " + fmt(ctx, o.byteLength, depth + 1));
  } else if (tag === "DataView") {
    prefix = "DataView ";
    items.push("byteLength: " + fmt(ctx, o.byteLength, depth + 1), "byteOffset: " + fmt(ctx, o.byteOffset, depth + 1), "buffer: " + fmt(ctx, o.buffer, depth + 1));
  } else if (tag === "Promise" || o instanceof Promise) {
    prefix = label("Promise");
    const st = un.promiseState(o);
    if (st) {
      if (st[0] === "pending") items.push(stylize(ctx, "<pending>", "special"));
      else {
        ctx.indent += "  ";
        const t = fmt(ctx, st[1], depth + 1);
        ctx.indent = ctx.indent.slice(2);
        items.push(st[0] === "rejected" ? stylize(ctx, "<rejected>", "special") + " " + t : t);
      }
    }
  } else if (tag === "WeakMap" || tag === "WeakSet" || tag === "WeakRef") {
    prefix = label(tag);
    items.push(stylize(ctx, "<items unknown>", "special"));
  } else if (un.isModuleNamespaceObject(o)) {
    prefix = "[Module: null prototype] ";
  } else if (un.isArgumentsObject(o)) {
    braces = ["[", "]"];
    prefix = "[Arguments] ";
    arrayLike = true;
    skip = (k) => typeof k === "string" && /^(0|[1-9]\d*)$/.test(k);
  } else {
    let boxed: any = null;
    for (const [C, n] of [[Number, "Number"], [String, "String"], [Boolean, "Boolean"], [BigInt, "BigInt"], [Symbol, "Symbol"]] as any[]) {
      try {
        const pv = C.prototype.valueOf.call(o);
        boxed = "[" + n + (name && name !== n ? " (" + name + ")" : "") + ": " + prim(Object.assign({}, ctx, { colors: false }), pv) + "]";
        if (n === "String") skip = (k) => typeof k === "string" && (/^\d+$/.test(k) || k === "length");
        break;
      } catch {}
    }
    if (boxed !== null) {
      base = stylize(ctx, boxed, typeof o.valueOf());
      if (Object.keys(o).filter((k) => !skip(k)).length === 0) return base;
    } else if (nullProto) prefix = "[Object: null prototype] ";
    else if (name !== "Object") prefix = label(name === null ? "Object" : name, undefined);
    else {
      const t = o[Symbol.toStringTag];
      if (typeof t === "string" && t !== "") prefix = "Object [" + t + "] ";
    }
    if (tag === "Generator" || tag === "AsyncGenerator") prefix = "Object [" + tag + "] ";
  }
  if (depth > ctx.depth) {
    ctx.leaf = true;
    if (arrayLike && Array.isArray(o)) return stylize(ctx, "[Array]", "special");
    return stylize(ctx, "[" + (base ? "Function" : (nullProto ? "Object: null prototype" : name ?? "Object")) + "]", "special");
  }
  ctx.seen.push(o);
  if (arrayLike) {
    const n = o.length;
    const max = Math.min(n, ctx.maxArrayLength);
    let holes = 0;
    const flush = () => {
      if (holes) items.push(stylize(ctx, "<" + holes + " empty item" + (holes > 1 ? "s" : "") + ">", "undefined"));
      holes = 0;
    };
    for (let i = 0; i < max; i++) {
      if (!Object.prototype.hasOwnProperty.call(o, i)) {
        holes++;
        continue;
      }
      flush();
      ctx.indent += "  ";
      items.push(fmt(ctx, o[i], depth + 1));
      ctx.indent = ctx.indent.slice(2);
    }
    flush();
    if (n > max) items.push("... " + (n - max) + " more item" + (n - max > 1 ? "s" : ""));
  }
  items = items.concat(entriesOf(ctx, o, skip, depth, arrayLike));
  ctx.seen.pop();
  if (base) {
    if (items.length === 0) return base;
    prefix = base + " ";
  }
  if (items.length === 0) {
    if (prefix && braces[0] === "{" && !arrayLike) return prefix + "{}";
    return prefix + braces[0] + braces[1];
  }
  return reduce(ctx, prefix + braces[0], items, braces[1], ctx.nest + 1);
}

function reduce(ctx: any, start: string, items: string[], end: string, levels: number): string {
  const compact = ctx.compact;
  if (compact !== false) {
    const total = items.reduce((n, s) => n + s.length, 0) + 2 * items.length + ctx.indent.length + start.length + 10;
    if (!items.some((s) => s.includes("\n")) && total <= ctx.breakLength && (compact === true || levels <= compact)) {
      return start + " " + items.join(", ") + " " + end;
    }
  }
  const ind = "\n" + ctx.indent + "  ";
  return start + ind + items.join("," + ind) + "\n" + ctx.indent + end;
}


export function formatWithOptions(opts: any, ...args: any[]): string {
  const first = args[0];
  let out = "";
  let i = 1;
  if (typeof first === "string") {
    if (args.length === 1) return first;
    let last = 0;
    for (let j = 0; j < first.length - 1; j++) {
      if (first.charCodeAt(j) !== 37) continue;
      const c = first[j + 1];
      let rep: string | null = null;
      if (c === "%") {
        out += first.slice(last, j) + "%";
        last = j + 2;
        j++;
        continue;
      }
      if (i >= args.length) {
        if ("sdifjoOc".includes(c)) continue;
        continue;
      }
      const a = args[i];
      switch (c) {
        case "s":
          if (typeof a === "number") rep = Object.is(a, -0) ? "-0" : String(a);
          else if (typeof a === "bigint") rep = a + "n";
          else if (typeof a === "symbol") rep = a.toString();
          else if (typeof a !== "object" || a === null) rep = String(a);
          else if (a instanceof Error || (typeof a.toString === "function" && Object.prototype.hasOwnProperty.call(a, "toString"))) rep = String(a);
          else rep = inspect(a, Object.assign({}, opts, { depth: 0, colors: false, compact: 3 }));
          break;
        case "d":
          rep = typeof a === "bigint" ? a + "n" : typeof a === "symbol" ? "NaN" : formatNumber(Number(a));
          break;
        case "i":
          rep = typeof a === "bigint" ? a + "n" : typeof a === "symbol" ? "NaN" : formatNumber(parseInt(a));
          break;
        case "f":
          rep = typeof a === "symbol" ? "NaN" : formatNumber(parseFloat(a));
          break;
        case "j":
          try {
            rep = JSON.stringify(a);
          } catch (e: any) {
            if (/circular/i.test(String(e && e.message))) rep = "[Circular]";
            else throw e;
          }
          break;
        case "o":
          rep = inspect(a, Object.assign({}, opts, { showHidden: true, showProxy: true, depth: 4 }));
          break;
        case "O":
          rep = inspect(a, opts);
          break;
        case "c":
          rep = "";
          break;
        default:
          continue;
      }
      out += first.slice(last, j) + rep;
      last = j + 2;
      j++;
      i++;
    }
    out += first.slice(last);
  } else i = 0;
  for (; i < args.length; i++) {
    const a = args[i];
    if (out !== "" || (i > 0 && typeof first === "string")) out += " ";
    else if (i > 0) out += " ";
    out += typeof a === "string" ? a : inspect(a, opts);
  }
  return out;
}

function formatNumber(n: number): string {
  return Object.is(n, -0) ? "-0" : String(n);
}

export function format(...args: any[]): string {
  return formatWithOptions(undefined, ...args);
}
