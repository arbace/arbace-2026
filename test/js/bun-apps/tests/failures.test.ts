// Arbace's own bun:test suite (JS10.2): tests that fail, each with the reason the report must give.
import { describe, test, expect } from "bun:test";

describe("failures", () => {
  test("toBe", () => { expect(1 + 1).toBe(3); });
  test("toEqual's diff", () => { expect({ a: 1, b: [1, 2] }).toEqual({ a: 1, b: [1, 3] }); });
  test("toStrictEqual's undefined property", () => { expect({ a: undefined }).toStrictEqual({}); });
  test("not.toContain", () => { expect([1, 2]).not.toContain(2); });
  test("toHaveLength", () => { expect([1]).toHaveLength(2); });
  test("toMatch", () => { expect("abc").toMatch(/z/); });
  test("an Error thrown", () => { throw new Error("plain error"); });
  test("a TypeError thrown", () => { null!.x; });
  test("a value thrown", () => { throw "a string"; });
  test("assertions counted", () => { expect.assertions(2); expect(1).toBe(1); });
  test("hasAssertions", () => { expect.hasAssertions(); });
  test("resolves on a rejection", async () => { await expect(Promise.reject(new Error("r"))).resolves.toBe(1); });
  test("a missing snapshot", () => { expect(1).toMatchSnapshot(); });
  test("an inline snapshot that differs", () => { expect(2).toMatchInlineSnapshot(`1`); });
  test.failing("a failing test that passes", () => { expect(1).toBe(1); });
});
