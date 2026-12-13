// Arbace's own bun:test suite (JS11.4 last-T): an assertion on a promise the test did not await (toThrow of a function that
// returns one) is judged inside its own test, before its afterEach hooks, as Bun's toThrow waits for the promise
// (waitForPromise); a late failure is the test's, not the next one's.
import { test, expect, afterEach } from "bun:test";

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
let ended = 0;
afterEach(() => { ended++; });

test("an async function that rejects late satisfies toThrow", () => {
  expect(async () => { await wait(20); throw new Error("late"); }).toThrow("late");
});

test("an async function that does not throw fails its own test", () => {
  expect(async () => { await wait(20); }).toThrow("never thrown");
});

test("the next test is not blamed", async () => {
  await wait(60);
  expect(ended).toBe(2);
});
