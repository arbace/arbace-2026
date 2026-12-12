// node:assert (doc/js/SPEC.md §17.2's JS10.4) as Node's documentation states it (assert.md): assert and ok, equal,
// notEqual, strictEqual, notStrictEqual, deepEqual, notDeepEqual, deepStrictEqual, notDeepStrictEqual,
// partialDeepStrictEqual, throws, doesNotThrow, rejects, doesNotReject, match, doesNotMatch, ifError, fail; AssertionError
// (code ERR_ASSERTION, actual, expected, operator, generatedMessage); assert.strict, whose equal and deepEqual are the
// strict ones. The generated messages take Node's documented heads ("Expected values to be strictly equal:") with the values
// as util.inspect shows them, a line diff ("+ actual - expected") when they span lines; the source text of a failing
// assert.ok's argument is not read (its inspected value stands in). Arbace's own, from the documentation.
import { inspect } from "arbace:layer/internal/inspect";
import { deepEqual as compareDeep } from "arbace:layer/internal/compare";
import { argType, nodeError } from "arbace:layer/internal/errors";

const opts = { depth: 1000, compact: false, sorted: true, customInspect: false, getters: true, breakLength: Infinity };

function show(v: any): string {
  return inspect(v, opts);
}

function lineDiff(a: string[], b: string[]): string[] {
  const n = a.length, m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: string[] = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      out.push("  " + a[i]);
      i++;
      j++;
    } else if (i < n && (j === m || dp[i + 1][j] >= dp[i][j + 1])) {
      out.push("+ " + a[i]);
      i++;
    } else {
      out.push("- " + b[j]);
      j++;
    }
  }
  return out;
}

const heads: any = {
  deepStrictEqual: "Expected values to be strictly deep-equal:",
  strictEqual: "Expected values to be strictly equal:",
  partialDeepStrictEqual: "Expected values to be partially and strictly deep-equal:",
  deepEqual: "Expected values to be loosely deep-equal:",
  notDeepStrictEqual: 'Expected "actual" not to be strictly deep-equal to:',
  notStrictEqual: 'Expected "actual" to be strictly unequal to:',
  notDeepEqual: 'Expected "actual" not to be loosely deep-equal to:',
};

function generated(actual: any, expected: any, operator: string): string {
  const a = show(actual), e = show(expected);
  const head = heads[operator];
  if (operator === "strictEqual" || operator === "deepStrictEqual" || operator === "partialDeepStrictEqual") {
    const prim = (v: any) => typeof v !== "object" || v === null;
    if (!a.includes("\n") && !e.includes("\n") && prim(actual) && prim(expected)) {
      if (operator === "strictEqual" && a === e) return "Values have same structure but are not reference-equal:\n\n" + a + "\n";
      return head + "\n\n" + a + " !== " + e + "\n";
    }
    if (a === e) return "Values have same structure but are not reference-equal:\n\n" + a + "\n";
    return head + "\n+ actual - expected\n\n" + lineDiff(a.split("\n"), e.split("\n")).join("\n") + "\n";
  }
  if (operator === "deepEqual") return head + "\n\n" + a + "\n\nshould loosely deep-equal\n\n" + e;
  if (head) {
    if (a.includes("\n")) return head + "\n\n" + a + "\n";
    return head + " " + a;
  }
  if (operator === "==") return a + " == " + e;
  if (operator === "!=") return a + " != " + e;
  return a + " " + operator + " " + e;
}

export class AssertionError extends Error {
  actual: any;
  expected: any;
  operator: any;
  generatedMessage: boolean;
  code: string;
  constructor(options: any) {
    if (options === null || typeof options !== "object") throw argType("options", "of type object", options);
    const { message, actual, expected, operator } = options;
    const gen = message === undefined || message === null;
    super(gen ? generated(actual, expected, operator) : String(message));
    this.generatedMessage = gen;
    this.code = "ERR_ASSERTION";
    this.actual = actual;
    this.expected = expected;
    this.operator = operator;
    Object.defineProperty(this, "name", { value: "AssertionError", enumerable: false, writable: true, configurable: true });
  }
  toString(): string {
    return this.name + " [" + this.code + "]: " + this.message;
  }
}

function fail_(actual: any, expected: any, message: any, operator: string, _fn: any): never {
  if (message instanceof Error) throw message;
  throw new AssertionError({ actual, expected, message, operator, stackStartFn: _fn });
}

function okImpl(fn: any, argc: number, value: any, message: any): void {
  if (argc === 0) {
    throw new AssertionError({ message: "No value argument passed to `assert.ok()`", actual: undefined, expected: true, operator: "==" });
  }
  if (!value) {
    if (message instanceof Error) throw message;
    const e = new AssertionError({
      actual: value, expected: true, operator: "==",
      message: message ?? "The expression evaluated to a falsy value:\n\n  assert.ok(" + show(value) + ")\n",
    });
    e.generatedMessage = message === undefined;
    throw e;
  }
  void fn;
}

export function ok(...args: any[]): void {
  okImpl(ok, args.length, args[0], args[1]);
}

export function equal(actual: any, expected: any, message?: any): void {
  if (arguments.length < 2) throw argType("actual", "", undefined);
  if (!(actual == expected || (Number.isNaN(actual) && Number.isNaN(expected)))) fail_(actual, expected, message, "==", equal);
}
export function notEqual(actual: any, expected: any, message?: any): void {
  if (actual == expected || (Number.isNaN(actual) && Number.isNaN(expected))) fail_(actual, expected, message, "!=", notEqual);
}
export function strictEqual(actual: any, expected: any, message?: any): void {
  if (!Object.is(actual, expected)) fail_(actual, expected, message, "strictEqual", strictEqual);
}
export function notStrictEqual(actual: any, expected: any, message?: any): void {
  if (Object.is(actual, expected)) fail_(actual, expected, message, "notStrictEqual", notStrictEqual);
}
export function deepEqual(actual: any, expected: any, message?: any): void {
  if (!deepEq(actual, expected, false)) fail_(actual, expected, message, "deepEqual", deepEqual);
}
export function notDeepEqual(actual: any, expected: any, message?: any): void {
  if (deepEq(actual, expected, false)) fail_(actual, expected, message, "notDeepEqual", notDeepEqual);
}
export function deepStrictEqual(actual: any, expected: any, message?: any): void {
  if (!deepEq(actual, expected, true)) fail_(actual, expected, message, "deepStrictEqual", deepStrictEqual);
}
export function notDeepStrictEqual(actual: any, expected: any, message?: any): void {
  if (deepEq(actual, expected, true)) fail_(actual, expected, message, "notDeepStrictEqual", notDeepStrictEqual);
}

function deepEq(a: any, b: any, strict: boolean): boolean {
  return compareDeep(a, b, strict);
}

// partialDeepStrictEqual: every property of expected in actual, strictly deep-equal; arrays and sets as subsets in order
function partial(a: any, e: any): boolean {
  if (e === null || typeof e !== "object") return Object.is(a, e);
  if (a === null || typeof a !== "object") return false;
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(e)) return false;
  if (Array.isArray(e)) {
    let i = 0;
    for (const x of e) {
      while (i < a.length && !partial(a[i], x)) i++;
      if (i >= a.length) return false;
      i++;
    }
    return true;
  }
  if (e instanceof Map) {
    for (const [k, v] of e) if (!a.has(k) || !partial(a.get(k), v)) return false;
    return true;
  }
  if (e instanceof Set) {
    for (const v of e) if (!a.has(v) && ![...a].some((x: any) => partial(x, v))) return false;
    return true;
  }
  if (e instanceof Date || e instanceof RegExp || ArrayBuffer.isView(e)) return compareDeep(a, e, true);
  for (const k of Reflect.ownKeys(e)) {
    if (!Object.prototype.propertyIsEnumerable.call(e, k)) continue;
    if (!(k in a) || !partial(a[k], e[k])) return false;
  }
  return true;
}
export function partialDeepStrictEqual(actual: any, expected: any, message?: any): void {
  if (!partial(actual, expected)) fail_(actual, expected, message, "partialDeepStrictEqual", partialDeepStrictEqual);
}

export function fail(message?: any): never {
  if (arguments.length >= 2) {
    const [a, e, m, op] = arguments as any;
    fail_(a, e, m ?? show(a) + " " + (op ?? "!=") + " " + show(e), op ?? "!=", fail);
  }
  if (message instanceof Error) throw message;
  const e = new AssertionError({ message: message ?? "Failed", operator: "fail" });
  e.generatedMessage = message === undefined;
  throw e;
}

export function match(s: any, re: any, message?: any): void {
  if (!(re instanceof RegExp)) throw argType("regexp", "an instance of RegExp", re);
  if (typeof s !== "string" || !re.test(s)) {
    if (message instanceof Error) throw message;
    const gen = message === undefined;
    const msg = gen
      ? typeof s !== "string"
        ? 'The "string" argument must be of type string. Received type ' + typeof s + " (" + show(s) + ")"
        : "The input did not match the regular expression " + show(re) + ". Input:\n\n" + show(s) + "\n"
      : message;
    const e = new AssertionError({ actual: s, expected: re, message: msg, operator: "match" });
    e.generatedMessage = gen;
    throw e;
  }
}
export function doesNotMatch(s: any, re: any, message?: any): void {
  if (!(re instanceof RegExp)) throw argType("regexp", "an instance of RegExp", re);
  if (typeof s !== "string" || re.test(s)) {
    if (message instanceof Error) throw message;
    const gen = message === undefined;
    const msg = gen
      ? typeof s !== "string"
        ? 'The "string" argument must be of type string. Received type ' + typeof s + " (" + show(s) + ")"
        : "The input was expected to not match the regular expression " + show(re) + ". Input:\n\n" + show(s) + "\n"
      : message;
    const e = new AssertionError({ actual: s, expected: re, message: msg, operator: "doesNotMatch" });
    e.generatedMessage = gen;
    throw e;
  }
}

export function ifError(err: any): void {
  if (err === null || err === undefined) return;
  let m = "ifError got unwanted exception: ";
  m += typeof err === "object" && typeof err.message === "string" ? (err.message.length === 0 && err.constructor ? err.constructor.name : err.message) : show(err);
  const e: any = new AssertionError({ actual: err, expected: null, operator: "ifError", message: m });
  e.generatedMessage = false;
  throw e;
}

const NO_EXCEPTION = Symbol("no exception");

function getActual(fn: any): any {
  if (typeof fn !== "function") throw argType("fn", "of type function", fn);
  try {
    fn();
  } catch (e) {
    return e;
  }
  return NO_EXCEPTION;
}

async function waitActual(p: any): Promise<any> {
  let promise: any;
  if (typeof p === "function") {
    promise = p();
    if (!promise || typeof promise.then !== "function") {
      throw argType("promiseFn", "", promise);
    }
  } else if (p && typeof p.then === "function") promise = p;
  else throw argType("promiseFn", "of type function or an instance of Promise", p);
  try {
    await promise;
  } catch (e) {
    return e;
  }
  return NO_EXCEPTION;
}

function expectedName(error: any): string {
  return typeof error === "function" && error.name ? " (" + error.name + ")" : "";
}

function checkError(actual: any, expected: any, message: any, fn: string): void {
  if (expected === undefined) return;
  if (expected instanceof RegExp) {
    const s = String(actual);
    if (expected.test(s)) return;
    if (message instanceof Error) throw message;
    const e = new AssertionError({
      actual, expected, operator: fn,
      message: message ?? "The input did not match the regular expression " + show(expected) + ". Input:\n\n" + show(s) + "\n",
    });
    e.generatedMessage = message === undefined;
    throw e;
  }
  if (typeof expected === "function") {
    if (expected.prototype !== undefined && actual instanceof expected) return;
    if (Error.isPrototypeOf(expected) || expected === Error) {
      if (message instanceof Error) throw message;
      const e = new AssertionError({
        actual, expected, operator: fn,
        message: message ?? "The error is expected to be an instance of \"" + expected.name + "\". Received \"" + (actual?.constructor?.name ?? typeof actual) + "\"\n\nError message:\n\n" + (actual?.message ?? show(actual)),
      });
      e.generatedMessage = message === undefined;
      throw e;
    }
    const r = expected.call({}, actual);
    if (r !== true) {
      if (message instanceof Error) throw message;
      const e = new AssertionError({
        actual, expected, operator: fn,
        message: message ?? "The " + (expected.name ? '"' + expected.name + '" validation function' : "validation function") + " is expected to return \"true\". Received " + show(r) + "\n\nCaught error:\n\n" + show(actual),
      });
      e.generatedMessage = message === undefined;
      throw e;
    }
    return;
  }
  if (typeof expected === "object" && expected !== null) {
    if (typeof actual !== "object" || actual === null) {
      const e = new AssertionError({ actual, expected, operator: "deepStrictEqual", message });
      throw e;
    }
    const keys = Object.keys(expected);
    if (expected instanceof Error) keys.push("name", "message");
    else if (keys.length === 0) throw nodeError(TypeError, "ERR_INVALID_ARG_VALUE", "The argument 'error' may not be an empty object. Received {}");
    for (const k of keys) {
      const ev = expected[k], av = actual[k];
      if (typeof av === "string" && ev instanceof RegExp && ev.test(av)) continue;
      if (!(k in actual) || !compareDeep(av, ev, true)) {
        if (message instanceof Error) throw message;
        const a: any = {}, x: any = {};
        for (const kk of keys) {
          if (kk in actual) a[kk] = actual[kk];
          x[kk] = expected[kk];
        }
        const e = new AssertionError({ actual: a, expected: x, operator: "deepStrictEqual", message });
        e.actual = actual;
        e.expected = expected;
        e.operator = fn;
        throw e;
      }
    }
    return;
  }
  throw argType("expected", "of type function or an instance of Error, RegExp, or Object", expected);
}

function expectsError(fn: string, actual: any, error: any, message: any): void {
  if (typeof error === "string") {
    if (message !== undefined) throw argType("error", "of type function or an instance of Error, RegExp, or Object", error);
    if (typeof actual === "object" && actual !== null && actual.message === error) {
      throw nodeError(TypeError, "ERR_AMBIGUOUS_ARGUMENT", 'The "error/message" argument is ambiguous. The error message "' + error + '" is identical to the message.');
    }
    message = error;
    error = undefined;
  }
  if (actual === NO_EXCEPTION) {
    let details = "";
    if (error && error.name) details += " (" + error.name + ")";
    details += message ? ": " + message : ".";
    const what = fn === "rejects" ? "rejection" : "exception";
    const e = new AssertionError({ actual: undefined, expected: error, operator: fn, message: "Missing expected " + what + details });
    e.generatedMessage = !message;
    throw e;
  }
  checkError(actual, error, message, fn);
}

function expectsNoError(fn: string, actual: any, error: any, message: any): void {
  if (actual === NO_EXCEPTION) return;
  if (typeof error === "string") {
    message = error;
    error = undefined;
  }
  if (!error || (typeof error === "function" && actual instanceof error) || (error instanceof RegExp && error.test(String(actual)))) {
    const details = message ? ": " + message : ".";
    const what = fn === "doesNotReject" ? "rejection" : "exception";
    const e = new AssertionError({
      actual, expected: error, operator: fn,
      message: "Got unwanted " + what + details + "\nActual message: \"" + (actual && actual.message) + "\"",
    });
    e.generatedMessage = !message;
    throw e;
  }
  throw actual;
}

export function throws(fn: any, error?: any, message?: any): void {
  expectsError("throws", getActual(fn), error, message);
}
export async function rejects(p: any, error?: any, message?: any): Promise<void> {
  expectsError("rejects", await waitActual(p), error, message);
}
export function doesNotThrow(fn: any, error?: any, message?: any): void {
  expectsNoError("doesNotThrow", getActual(fn), error, message);
}
export async function doesNotReject(p: any, error?: any, message?: any): Promise<void> {
  expectsNoError("doesNotReject", await waitActual(p), error, message);
}

export class CallTracker {
  constructor() {
    throw nodeError(Error, "ERR_METHOD_NOT_IMPLEMENTED", "The CallTracker method is not implemented (deprecated in Node, not in Arbace's Bun layer)");
  }
}

function makeAssert(strict: boolean): any {
  const a: any = function assert(...args: any[]) {
    okImpl(a, args.length, args[0], args[1]);
  };
  Object.assign(a, {
    ok, fail, equal: strict ? strictEqual : equal, notEqual: strict ? notStrictEqual : notEqual, strictEqual, notStrictEqual,
    deepEqual: strict ? deepStrictEqual : deepEqual, notDeepEqual: strict ? notDeepStrictEqual : notDeepEqual,
    deepStrictEqual, notDeepStrictEqual, partialDeepStrictEqual, throws, doesNotThrow, rejects, doesNotReject, match,
    doesNotMatch, ifError, AssertionError, CallTracker,
  });
  return a;
}

const assert = makeAssert(false);
export const strict = makeAssert(true);
strict.strict = strict;
assert.strict = strict;
export default assert;
