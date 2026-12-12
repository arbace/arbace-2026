// Arbace's own bun:test suite (JS11.4): consecutive test.concurrent tests run at once (docs/test/index.mdx), their rows in the
// order declared.
import { describe, test, expect } from "bun:test";

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

describe("two concurrent tests that wait a second each", () => {
  let start = 0;
  const ends: string[] = [];
  test("start", () => { start = Date.now(); });
  test.concurrent("the slower, first", async () => { await wait(1000); ends.push("first"); });
  test.concurrent("the faster, second", async () => { await wait(900); ends.push("second"); });
  test("take about a second together, not two", () => {
    const took = Date.now() - start;
    expect(ends).toEqual(["second", "first"]);
    expect(took).toBeLessThan(1700);
  });
});

describe("a concurrent test that fails", () => {
  test.concurrent("fails after a wait", async () => { await wait(10); throw new Error("late"); });
  test.concurrent("passes beside it", async () => { await wait(20); });
});
