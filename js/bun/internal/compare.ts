// Deep equality as Node's assert documents it (assert.md, "Comparison details"): strict mode (deepStrictEqual,
// util.isDeepStrictEqual: Object.is for primitives, prototypes and type tags compared, own enumerable string and symbol
// keys, Map and Set entries unordered, boxed primitives, dates, regular expressions, errors' name and message) and the
// legacy loose mode (deepEqual: == for primitives, NaN equal to NaN, prototypes ignored, enumerable string keys only).
// Arbace's own, from the documentation.

const tag = (v: any) => Object.prototype.toString.call(v);
const isPrim = (v: any) => v === null || (typeof v !== "object" && typeof v !== "function");

function isBoxed(v: any): boolean {
  for (const C of [Number, String, Boolean, BigInt, Symbol]) {
    try {
      (C.prototype as any).valueOf.call(v);
      return true;
    } catch {}
  }
  return false;
}

function brand(v: any, C: any, m: string): boolean {
  try {
    C.prototype[m].call(v);
    return true;
  } catch {
    return false;
  }
}

function keysOf(o: any, strict: boolean): any[] {
  const ks: any[] = Object.keys(o);
  if (strict) for (const s of Object.getOwnPropertySymbols(o)) if (Object.prototype.propertyIsEnumerable.call(o, s)) ks.push(s);
  return ks;
}

export function deepEqual(a: any, b: any, strict: boolean): boolean {
  return eq(a, b, strict, new Map());
}

function eq(a: any, b: any, strict: boolean, memo: Map<any, any>): boolean {
  if (a === b) return a !== 0 || !strict || Object.is(a, b);
  if (strict) {
    if (isPrim(a) || isPrim(b)) return Object.is(a, b);
    if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  } else {
    if (isPrim(a) || isPrim(b)) {
      if (a !== null && typeof a === "object") return false;
      if (b !== null && typeof b === "object") return false;
      // eslint-disable-next-line eqeqeq
      return a == b || (Number.isNaN(a) && Number.isNaN(b));
    }
  }
  if (tag(a) !== tag(b)) return false;
  const seen = memo.get(a);
  if (seen && seen.has(b)) return true;
  if (!seen) memo.set(a, new Set([b]));
  else seen.add(b);
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
  } else if (Array.isArray(b)) return false;
  if (a instanceof Date || brand(a, Date, "getTime")) {
    if (!brand(b, Date, "getTime") || Date.prototype.getTime.call(a) !== Date.prototype.getTime.call(b)) return false;
  } else if (brand(a, RegExp, "exec") && a instanceof RegExp) {
    if (!(b instanceof RegExp) || a.source !== b.source || a.flags !== b.flags || a.lastIndex !== b.lastIndex) return false;
  } else if (a instanceof Error || b instanceof Error) {
    if (!(a instanceof Error) || !(b instanceof Error) || a.message !== b.message || a.name !== b.name) return false;
    if (("cause" in a || "cause" in b) && !eq(a.cause, b.cause, strict, memo)) return false;
    if (("errors" in a || "errors" in b) && !eq(a.errors, b.errors, strict, memo)) return false;
  } else if (ArrayBuffer.isView(a)) {
    if (!ArrayBuffer.isView(b)) return false;
    if (tag(a) !== tag(b) || (a as any).byteLength !== (b as any).byteLength) return false;
    const fl = /Float/.test(tag(a));
    if (!strict && fl) {
      for (let i = 0; i < (a as any).length; i++) if (a[i] != b[i]) return false;
    } else {
      const x = new Uint8Array(a.buffer, a.byteOffset, a.byteLength), y = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    }
    const ka = keysOf(a, strict).filter((k) => typeof k !== "string" || !/^\d+$/.test(k));
    const kb = keysOf(b, strict).filter((k) => typeof k !== "string" || !/^\d+$/.test(k));
    return sameKeys(a, b, ka, kb, strict, memo);
  } else if (a instanceof ArrayBuffer || tag(a) === "[object ArrayBuffer]" || tag(a) === "[object SharedArrayBuffer]") {
    const x = new Uint8Array(a), y = new Uint8Array(b);
    if (x.length !== y.length) return false;
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  } else if (isBoxed(a)) {
    if (!isBoxed(b) || !Object.is(a.valueOf(), b.valueOf())) return false;
  } else if (tag(a) === "[object WeakMap]" || tag(a) === "[object WeakSet]") {
    return false;
  }
  if (a instanceof Map || brand(a, Map, "has")) {
    if (!brand(b, Map, "has") || a.size !== b.size) return false;
    if (!mapEq(a, b, strict, memo)) return false;
  } else if (a instanceof Set || brand(a, Set, "has")) {
    if (!brand(b, Set, "has") || a.size !== b.size) return false;
    if (!setEq(a, b, strict, memo)) return false;
  }
  const ka = keysOf(a, strict), kb = keysOf(b, strict);
  return sameKeys(a, b, ka, kb, strict, memo);
}

function sameKeys(a: any, b: any, ka: any[], kb: any[], strict: boolean, memo: Map<any, any>): boolean {
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    if (!Object.prototype.propertyIsEnumerable.call(b, k)) return false;
  }
  for (const k of ka) if (!eq(a[k], b[k], strict, memo)) return false;
  return true;
}

function setEq(a: Set<any>, b: Set<any>, strict: boolean, memo: Map<any, any>): boolean {
  let rest: any[] | null = null;
  for (const v of a) {
    if (!b.has(v)) {
      if (isPrim(v) && strict) return false;
      (rest ??= []).push(v);
    }
  }
  if (rest === null) return true;
  const others: any[] = [];
  for (const v of b) if (!a.has(v)) others.push(v);
  for (const v of rest) {
    const i = others.findIndex((w) => eq(v, w, strict, memo));
    if (i < 0) return false;
    others.splice(i, 1);
  }
  return others.length === 0;
}

function mapEq(a: Map<any, any>, b: Map<any, any>, strict: boolean, memo: Map<any, any>): boolean {
  let rest: any[] | null = null;
  for (const [k, v] of a) {
    if (b.has(k)) {
      if (!eq(v, b.get(k), strict, memo)) return false;
    } else {
      if (isPrim(k) && strict) return false;
      (rest ??= []).push([k, v]);
    }
  }
  if (rest === null) return true;
  const others: any[] = [];
  for (const [k, v] of b) if (!a.has(k)) others.push([k, v]);
  for (const [k, v] of rest) {
    const i = others.findIndex(([k2, v2]) => eq(k, k2, strict, memo) && eq(v, v2, strict, memo));
    if (i < 0) return false;
    others.splice(i, 1);
  }
  return others.length === 0;
}
