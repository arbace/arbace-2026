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
