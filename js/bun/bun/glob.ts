// Bun.Glob (doc/js/SPEC.md §17.2's JS10.5), as Bun's documentation states it (docs/runtime/glob.mdx): match(path) and scan /
// scanSync over a directory of the mounts (node:fs's, JS10.4) with cwd, dot, absolute, followSymlinks,
// throwErrorOnBrokenSymlink and onlyFiles. The patterns: ? * ** [ab] [a-z] [!a] [^a] [[:alpha:]] {a,b} (nested) {1..3}
// {01..10} {a..e} {1..9..2}, the extended globs ?(a|b) *(a|b) +(a|b) @(a|b) !(a|b), a leading ! negating, \ escaping.
// A pattern is compiled to a nondeterministic automaton (Thompson's construction) and run over the path's code points as a
// set of states, so that a match takes time polynomial in the pattern and the path whatever their shape; !(...) is matched by
// its own automaton over each candidate span. Arbace's own, from the documentation.
import * as fs from "node:fs";
import * as pathMod from "node:path";

const CHAR = 0, SPLIT = 1, MATCH = 2, NEG = 3;
type State = { t: number; f: ((c: number) => boolean) | null; o: State | null; o2: State | null; id: number; sub?: Machine };
type Machine = { start: State; size: number };
type Out = [State, "o" | "o2"];
type Frag = { start: State; outs: Out[] };

const SLASH = 0x2f;

class Builder {
  n = 0;
  state(t: number, f: ((c: number) => boolean) | null = null): State {
    return { t, f, o: null, o2: null, id: this.n++ };
  }
  patch(outs: Out[], s: State) {
    for (const [st, k] of outs) st[k] = s;
  }
  empty(): Frag {
    const s = this.state(SPLIT);
    return { start: s, outs: [[s, "o"]] };
  }
  char(f: (c: number) => boolean): Frag {
    const s = this.state(CHAR, f);
    return { start: s, outs: [[s, "o"]] };
  }
  seq(frags: Frag[]): Frag {
    if (frags.length === 0) return this.empty();
    for (let i = 0; i + 1 < frags.length; i++) this.patch(frags[i].outs, frags[i + 1].start);
    return { start: frags[0].start, outs: frags[frags.length - 1].outs };
  }
  alt(frags: Frag[]): Frag {
    if (frags.length === 0) return this.empty();
    // a balanced tree of splits: no long chain to walk for a wide group
    const build = (lo: number, hi: number): Frag => {
      if (hi - lo === 1) return frags[lo];
      const mid = (lo + hi) >> 1;
      const a = build(lo, mid), b = build(mid, hi);
      const s = this.state(SPLIT);
      s.o = a.start;
      s.o2 = b.start;
      const outs = a.outs;
      for (const x of b.outs) outs.push(x);
      return { start: s, outs };
    };
    return build(0, frags.length);
  }
  star(f: Frag): Frag {
    const s = this.state(SPLIT);
    s.o = f.start;
    this.patch(f.outs, s);
    return { start: s, outs: [[s, "o2"]] };
  }
  plus(f: Frag): Frag {
    const s = this.state(SPLIT);
    s.o = f.start;
    this.patch(f.outs, s);
    return { start: f.start, outs: [[s, "o2"]] };
  }
  opt(f: Frag): Frag {
    const s = this.state(SPLIT);
    s.o = f.start;
    const outs = f.outs;
    outs.push([s, "o2"]);
    return { start: s, outs };
  }
}

const notSlash = (c: number) => c !== SLASH;
const anyChar = (_: number) => true;
const isSlash = (c: number) => c === SLASH;

const posixClasses: Record<string, (c: number) => boolean> = {
  alpha: c => (c >= 65 && c <= 90) || (c >= 97 && c <= 122),
  digit: c => c >= 48 && c <= 57,
  alnum: c => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57),
  upper: c => c >= 65 && c <= 90,
  lower: c => c >= 97 && c <= 122,
  space: c => c === 32 || (c >= 9 && c <= 13),
  blank: c => c === 32 || c === 9,
  xdigit: c => (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102),
  punct: c => (c >= 33 && c <= 47) || (c >= 58 && c <= 64) || (c >= 91 && c <= 96) || (c >= 123 && c <= 126),
  word: c => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95,
  cntrl: c => c < 32 || c === 127,
  graph: c => c > 32 && c < 127,
  print: c => c >= 32 && c < 127,
};

// a pattern's code points with its brackets' partners: braces' and extended groups' closing indices (a group never closed is
// text) and classes' ends
type Pat = { cs: number[]; close: Int32Array; classEnd: Int32Array };

const isExtPrefix = (c: number) => c === 0x3f || c === 0x2a || c === 0x2b || c === 0x40 || c === 0x21;

function scanPattern(s: string): Pat {
  const cs = Array.from(s, ch => ch.codePointAt(0)!);
  const n = cs.length;
  const close = new Int32Array(n).fill(-1);
  const classEnd = new Int32Array(n).fill(-1);
  const stack: number[] = [];
  for (let i = 0; i < n; i++) {
    const c = cs[i];
    if (c === 0x5c) {
      i++;
      continue;
    }
    if (c === 0x5b) {
      const j = findClassEnd(cs, i);
      if (j > 0) {
        classEnd[i] = j;
        i = j;
        continue;
      }
    }
    if (c === 0x7b || (c === 0x28 && i > 0 && isExtPrefix(cs[i - 1]) && !(i > 1 && cs[i - 2] === 0x5c))) stack.push(i);
    else if (c === 0x7d || c === 0x29) {
      // the innermost open group of the same kind
      for (let k = stack.length - 1; k >= 0; k--) {
        const o = stack[k];
        if ((cs[o] === 0x7b) === (c === 0x7d)) {
          close[o] = i;
          stack.length = k;
          break;
        }
      }
    }
  }
  return { cs, close, classEnd };
}

function findClassEnd(cs: number[], i: number): number {
  let j = i + 1;
  if (cs[j] === 0x21 || cs[j] === 0x5e) j++;
  if (cs[j] === 0x5d) j++;
  for (; j < cs.length; j++) {
    if (cs[j] === 0x5c) {
      j++;
      continue;
    }
    if (cs[j] === 0x5b && cs[j + 1] === 0x3a) {
      const k = cs.indexOf(0x5d, j + 2);
      if (k > 0 && cs[k - 1] === 0x3a) {
        j = k;
        continue;
      }
    }
    if (cs[j] === 0x5d) return j;
  }
  return -1;
}

function classPredicate(cs: number[], i: number, j: number): (c: number) => boolean {
  let k = i + 1;
  let neg = false;
  if (cs[k] === 0x21 || cs[k] === 0x5e) {
    neg = true;
    k++;
  }
  const ranges: number[] = [];
  const named: ((c: number) => boolean)[] = [];
  while (k < j) {
    if (cs[k] === 0x5b && cs[k + 1] === 0x3a) {
      const e = cs.indexOf(0x5d, k + 2);
      if (e > 0 && e <= j && cs[e - 1] === 0x3a) {
        const name = String.fromCodePoint(...cs.slice(k + 2, e - 1));
        if (posixClasses[name]) named.push(posixClasses[name]);
        k = e + 1;
        continue;
      }
    }
    let a = cs[k];
    if (a === 0x5c && k + 1 < j) a = cs[++k];
    k++;
    if (cs[k] === 0x2d && k + 1 < j) {
      let b = cs[k + 1];
      let step = 2;
      if (b === 0x5c && k + 2 < j) {
        b = cs[k + 2];
        step = 3;
      }
      ranges.push(Math.min(a, b), Math.max(a, b));
      k += step;
    } else ranges.push(a, a);
  }
  return (c: number) => {
    let hit = false;
    for (let r = 0; r < ranges.length && !hit; r += 2) hit = c >= ranges[r] && c <= ranges[r + 1];
    for (let r = 0; r < named.length && !hit; r++) hit = named[r](c);
    return hit !== neg;
  };
}

function braceRange(body: string): string[] | null {
  const m = /^(-?\d+|[a-zA-Z])\.\.(-?\d+|[a-zA-Z])(?:\.\.(-?\d+))?$/.exec(body);
  if (!m) return null;
  const step = Math.abs(Number(m[3] ?? 1)) || 1;
  const out: string[] = [];
  if (/^-?\d+$/.test(m[1]) && /^-?\d+$/.test(m[2])) {
    const a = Number(m[1]), b = Number(m[2]);
    const padded = (s: string) => s.replace("-", "").length > 1 && s.replace("-", "")[0] === "0";
    const pad = padded(m[1]) || padded(m[2]) ? Math.max(m[1].length, m[2].length) : 0;
    for (let x = a; a <= b ? x <= b : x >= b; x += a <= b ? step : -step) {
      out.push((x < 0 ? "-" : "") + String(Math.abs(x)).padStart(pad - (x < 0 ? 1 : 0), "0"));
      if (out.length > 100000) break;
    }
    return out;
  }
  if (m[1].length === 1 && m[2].length === 1 && !/\d/.test(m[1] + m[2])) {
    const a = m[1].charCodeAt(0), b = m[2].charCodeAt(0);
    for (let x = a; a <= b ? x <= b : x >= b; x += a <= b ? step : -step) out.push(String.fromCharCode(x));
    return out;
  }
  return null;
}

// splitTop: the spans of p in [i, j) that sep separates at the top level (groups and classes skipped)
function splitTop(p: Pat, i: number, j: number, sep: number): [number, number][] {
  const out: [number, number][] = [];
  let s = i;
  for (let k = i; k < j; k++) {
    const c = p.cs[k];
    if (c === 0x5c) {
      k++;
      continue;
    }
    if (p.classEnd[k] > 0) {
      k = p.classEnd[k];
      continue;
    }
    if (p.close[k] > 0 && p.close[k] < j) {
      k = p.close[k];
      continue;
    }
    if (c === sep) {
      out.push([s, k]);
      s = k + 1;
    }
  }
  out.push([s, j]);
  return out;
}

function literal(b: Builder, d: number): Frag {
  return b.char(x => x === d);
}

// compileSeq: the fragment of p's span [i, j)
function compileSeq(b: Builder, p: Pat, i: number, j: number): Frag {
  const cs = p.cs;
  const frags: Frag[] = [];
  for (let k = i; k < j; k++) {
    const c = cs[k];
    if (c === 0x5c && k + 1 < j) {
      frags.push(literal(b, cs[++k]));
      continue;
    }
    if (isExtPrefix(c) && cs[k + 1] === 0x28 && p.close[k + 1] > 0 && p.close[k + 1] < j) {
      const e = p.close[k + 1];
      const alts = splitTop(p, k + 2, e, 0x7c);
      if (c === 0x21) {
        const sb = new Builder();
        const f = sb.alt(alts.map(([x, y]) => compileSeq(sb, p, x, y)));
        const m = sb.state(MATCH);
        sb.patch(f.outs, m);
        const s = b.state(NEG);
        s.sub = { start: f.start, size: sb.n };
        // its tail: the rest of the segment once its machine has died
        const tail = b.star(b.char(notSlash));
        s.o2 = tail.start;
        frags.push({ start: s, outs: [[s, "o"] as Out].concat(tail.outs) });
      } else {
        const f = b.alt(alts.map(([x, y]) => compileSeq(b, p, x, y)));
        frags.push(c === 0x3f ? b.opt(f) : c === 0x2a ? b.star(f) : c === 0x2b ? b.plus(f) : f);
      }
      k = e;
      continue;
    }
    if (c === 0x2a) {
      let e = k;
      while (e < j && cs[e] === 0x2a) e++;
      const segStart = k === i || cs[k - 1] === SLASH;
      if (e - k >= 2 && segStart && (e === j || cs[e] === SLASH)) {
        if (e === j) {
          // a trailing globstar: anything, slashes too
          frags.push(b.star(b.char(anyChar)));
          k = e - 1;
        } else {
          // a globstar segment with its slash: none or more whole segments, each with its slash
          frags.push(b.star(b.seq([b.star(b.char(notSlash)), b.char(isSlash)])));
          k = e;
        }
        continue;
      }
      // a star that is a whole segment after a slash names one: it is not empty
      const whole = k > 0 && cs[k - 1] === SLASH && (e === cs.length || cs[e] === SLASH);
      frags.push(whole ? b.plus(b.char(notSlash)) : b.star(b.char(notSlash)));
      k = e - 1;
      continue;
    }
    if (c === 0x3f) {
      frags.push(b.char(notSlash));
      continue;
    }
    if (c === 0x5b && p.classEnd[k] > 0) {
      frags.push(b.char(classPredicate(cs, k, p.classEnd[k])));
      k = p.classEnd[k];
      continue;
    }
    if (c === 0x7b && p.close[k] > 0 && p.close[k] < j) {
      const e = p.close[k];
      const range = braceRange(String.fromCodePoint(...cs.slice(k + 1, e)));
      if (range) {
        frags.push(b.alt(range.map(s => b.seq(Array.from(s, ch => literal(b, ch.codePointAt(0)!))))));
      } else {
        const seen = new Set<string>();
        const uniq: [number, number][] = [];
        for (const [x, y] of splitTop(p, k + 1, e, 0x2c)) {
          const key = String.fromCodePoint(...cs.slice(x, y));
          if (!seen.has(key)) {
            seen.add(key);
            uniq.push([x, y]);
          }
        }
        frags.push(b.alt(uniq.map(([x, y]) => compileSeq(b, p, x, y))));
      }
      k = e;
      continue;
    }
    frags.push(literal(b, c));
  }
  return b.seq(frags);
}

type Compiled = { m: Machine; neg: boolean };

function compile(pattern: string): Compiled {
  let neg = false;
  let s = pattern;
  while (s[0] === "!" && s[1] !== "(") {
    neg = !neg;
    s = s.slice(1);
  }
  const p = scanPattern(s);
  const b = new Builder();
  const f = compileSeq(b, p, 0, p.cs.length);
  const m = b.state(MATCH);
  b.patch(f.outs, m);
  return { m: { start: f.start, size: b.n }, neg };
}

// simulate: the machine m run over input from i towards j as a set of states, step(pos, states) told before each code point
// (and at j) and stopping the run when it returns false; true when every state died before j. A !(...) state, reached at
// pos, goes on at each later e of its segment where its own machine does not accept input[pos:e] (its prefixes' answers
// from one run of that machine), and once that machine dies, through its tail (any more of the segment) at once.
function simulate(m: Machine, input: number[], i: number, j: number, step: (pos: number, cur: State[]) => boolean): boolean {
  const mark = new Int32Array(m.size).fill(-1);
  const pending = new Map<number, State[]>();
  const later = (e: number, s: State) => {
    const l = pending.get(e);
    if (l) l.push(s);
    else pending.set(e, [s]);
  };
  const add = (s0: State | null, pos: number, list: State[]) => {
    const stack: (State | null)[] = [s0];
    while (stack.length > 0) {
      const s = stack.pop();
      if (!s || mark[s.id] === pos) continue;
      mark[s.id] = pos;
      if (s.t === SPLIT) {
        stack.push(s.o2, s.o);
      } else if (s.t === NEG) {
        const acc: boolean[] = [];
        let stopped = false;
        const died = simulate(s.sub!, input, pos, j, (p, cur) => {
          acc.push(cur.some(x => x.t === MATCH));
          if (p < j && input[p] === SLASH) {
            stopped = true;
            return false;
          }
          return true;
        });
        for (let k = 0; k < acc.length; k++) {
          if (acc[k]) continue;
          if (k === 0) stack.push(s.o);
          else later(pos + k, s.o!);
        }
        const deadAt = pos + acc.length;
        if (died && !stopped && deadAt <= j && input[deadAt - 1] !== SLASH) later(deadAt, s.o2!);
      } else list.push(s);
    }
  };
  let cur: State[] = [];
  add(m.start, i, cur);
  for (let pos = i; ; pos++) {
    if (!step(pos, cur) || pos === j) return false;
    const c = input[pos];
    const next: State[] = [];
    for (const s of cur) if (s.t === CHAR && s.f!(c)) add(s.o, pos + 1, next);
    const l = pending.get(pos + 1);
    if (l) {
      pending.delete(pos + 1);
      for (const s of l) add(s, pos + 1, next);
    }
    cur = next;
    if (cur.length === 0 && pending.size === 0) return true;
  }
}

// run: whether the machine m accepts input[i:j]; with whole false, whether a state is still alive at j (a prefix's test)
function run(m: Machine, input: number[], i: number, j: number, whole = true): boolean {
  let answer = false;
  simulate(m, input, i, j, (pos, cur) => {
    if (pos === j) answer = whole ? cur.some(s => s.t === MATCH) : cur.length > 0;
    return true;
  });
  return answer;
}

const codePoints = (s: string) => Array.from(s, ch => ch.codePointAt(0)!);

function invalidArg(message: string): any {
  const e: any = new TypeError(message);
  e.code = "ERR_INVALID_ARG_TYPE";
  return e;
}

const globs = new WeakMap<object, { pattern: string; compiled: Compiled | null }>();

function globOf(g: any) {
  const r = globs.get(g);
  if (!r) throw new TypeError("Expected a Glob");
  if (r.compiled === null) r.compiled = compile(r.pattern);
  return r;
}

export class Glob {
  constructor(pattern: any) {
    if (typeof pattern !== "string") throw invalidArg("pattern must be a string");
    globs.set(this, { pattern, compiled: null });
  }
  match(path: any): boolean {
    const r = globOf(this);
    if (typeof path !== "string") throw invalidArg("Glob.matchString: first argument must be a string");
    const input = codePoints(path);
    return run(r.compiled!.m, input, 0, input.length) !== r.compiled!.neg;
  }
  scanSync(opts?: any): IterableIterator<string> {
    const r = globOf(this);
    return scan(r.pattern, checkOptions(opts))[Symbol.iterator]();
  }
  scan(opts?: any): AsyncIterableIterator<string> {
    const r = globOf(this);
    const o = checkOptions(opts);
    let items: string[] = [];
    let err: any = null;
    try {
      items = scan(r.pattern, o);
    } catch (e) {
      err = e;
    }
    let i = 0;
    const it: any = {
      next() {
        if (err) {
          const e = err;
          err = null;
          items = [];
          return Promise.reject(e);
        }
        return Promise.resolve(i < items.length ? { value: items[i++], done: false } : { value: undefined, done: true });
      },
      return() {
        i = Infinity;
        return Promise.resolve({ value: undefined, done: true });
      },
      [Symbol.asyncIterator]() {
        return this;
      },
    };
    return it;
  }
  get [Symbol.toStringTag]() {
    return "Glob";
  }
}

function checkOptions(opts: any): any {
  if (opts === undefined || opts === null) return {};
  if (typeof opts === "string") return { cwd: opts };
  if (typeof opts !== "object") throw invalidArg("GlobScanOptions must be an object");
  if (opts.cwd !== undefined && typeof opts.cwd !== "string") throw invalidArg("GlobScanOptions.cwd must be a string");
  return opts;
}

// scan: the paths under cwd the pattern matches, walked from its literal leading segments, a directory entered only while the
// automaton is alive after it
function scan(pattern: string, o: any): string[] {
  const cwd = pathMod.resolve(o.cwd === undefined ? process.cwd() : o.cwd);
  const dot = !!o.dot;
  const onlyFiles = o.onlyFiles === undefined ? true : !!o.onlyFiles;
  const follow = !!o.followSymlinks;
  const throwBroken = !!o.throwErrorOnBrokenSymlink;
  let p = pattern;
  let neg = false;
  while (p[0] === "!" && p[1] !== "(") {
    neg = !neg;
    p = p.slice(1);
  }
  let root = cwd;
  let prefix = "";
  let abs = !!o.absolute;
  if (p.startsWith("/")) {
    root = "/";
    prefix = "/";
    p = p.replace(/^\/+/, "");
    abs = false;
  }
  while (p.startsWith("./")) p = p.slice(2);
  while (p.startsWith("../")) {
    prefix += "../";
    root = pathMod.dirname(root);
    p = p.slice(3);
  }
  const segs = p.split("/");
  let base = "";
  while (segs.length > 1 && !/[*?[\]{}()!\\]/.test(segs[0])) base += segs.shift() + "/";
  const rest = segs.join("/");
  const c = compile(rest);
  // a name that begins with a period is walked only with dot, or when the pattern names one
  const dotNamed = /(^|\/)\./.test(rest);
  const deep = /\*\*|\{|\(/.test(rest);
  const maxDepth = deep ? Infinity : segs.length;
  const out: string[] = [];
  if (o.cwd !== undefined) {
    try {
      fs.statSync(cwd);
    } catch (e: any) {
      if (e && e.code === "ENOENT") return [];
      throw e;
    }
  }
  const visit = (dir: string, rel: string, depth: number) => {
    let ents: any[];
    try {
      ents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    ents.sort((a: any, b: any) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of ents) {
      const name = e.name;
      if (!dot && !dotNamed && name[0] === ".") continue;
      const r = rel === "" ? name : rel + "/" + name;
      const full = pathMod.join(dir, name);
      let isDir = e.isDirectory();
      let isFile = e.isFile();
      if (e.isSymbolicLink()) {
        try {
          const st = fs.statSync(full);
          isFile = st.isFile();
          isDir = st.isDirectory();
          if (isDir && !follow) {
            isDir = false;
            isFile = !onlyFiles;
          }
        } catch (err) {
          if (throwBroken) throw err;
          isFile = !onlyFiles;
          isDir = false;
        }
      }
      const input = codePoints(r);
      if ((run(c.m, input, 0, input.length) !== neg) && (isFile || (!onlyFiles && isDir))) {
        out.push(abs ? pathMod.join(cwd, base + r) : prefix + base + r);
      }
      if (isDir && depth + 1 < maxDepth) {
        const dirIn = codePoints(r + "/");
        if (neg || run(c.m, dirIn, 0, dirIn.length, false)) visit(full, r, depth + 1);
      }
    }
  };
  visit(pathMod.join(root, base), "", 0);
  return out;
}

export default { Glob };
