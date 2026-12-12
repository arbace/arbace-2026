// Arbace's own bun:test suite (JS10.2): the hooks' order and onTestFinished.
import { describe, test, expect, beforeAll, beforeEach, afterEach, afterAll, onTestFinished } from "bun:test";

const log: string[] = [];
beforeAll(() => { log.push("beforeAll"); });
beforeEach(() => { log.push("beforeEach"); });
afterEach(() => { log.push("afterEach"); });
afterAll(() => { log.push("afterAll"); });

test("first", () => { log.push("first"); onTestFinished(() => log.push("finished")); });
describe("inner", () => {
  beforeEach(() => { log.push("inner beforeEach"); });
  afterEach(() => { log.push("inner afterEach"); });
  test("second", () => { log.push("second"); });
});
test("order", () => {
  expect(log).toEqual(["beforeAll", "beforeEach", "first", "afterEach", "finished",
    "beforeEach", "inner beforeEach", "second", "inner afterEach", "afterEach", "beforeEach"]);
});
describe("a failing beforeAll", () => {
  beforeAll(() => { throw new Error("setup broke"); });
  test("not run", () => {});
});
describe("afterAll inside a test", () => {
  const out: string[] = [];
  afterEach(() => { out.push("afterEach"); });
  test("registers", () => {
    afterAll(() => { out.push("inner afterAll"); });
    onTestFinished(() => { out.push("onTestFinished"); });
    out.push("test");
  });
  test("ran after the body, before afterEach", () => {
    expect(out).toEqual(["test", "inner afterAll", "afterEach", "onTestFinished"]);
  });
});
test.concurrent("onTestFinished refused in a concurrent test", () => {
  expect(() => onTestFinished(() => {})).toThrow("It cannot be called inside a concurrent test");
});
