import assert from "node:assert/strict";
import { test } from "node:test";

const T = Date.parse("2026-12-23T09:00:00Z"), MIN = 60000;
const load = (n: number) => import(`./fresh.ts?${n}`) as Promise<typeof import("./fresh.ts")>; // each test its own copy

test("a page loaded more than 30 seconds ago is old, a newer one isn't", async () => {
  const f = await load(1);
  f.cameJustNow(T, T + 900);
  assert.equal(f.isOld(T, T + 20000), false);
  assert.equal(f.isOld(T, T + 40000), true);
});
test("a device clock that is wrong doesn't make every page old, or none", async () => {
  for (const [n, off] of [[2, 5 * MIN], [3, -5 * MIN]]) {
    const f = await load(n);
    f.cameJustNow(T, T + off + 500);
    assert.equal(f.isOld(T + 10000, T + off + 11000), false, `clock ${off}`);
    assert.equal(f.isOld(T + 10000, T + off + 50000), true, `clock ${off}`);
  }
});
test("a first page that took long to start doesn't hide old pages for good", async () => {
  const f = await load(4);
  f.cameJustNow(T, T + 25000);
  f.cameJustNow(T + 60000, T + 60400);
  assert.equal(f.isOld(T + 70000, T + 101000), true);
});
test("nothing measured yet (the first page was the kept copy): the clocks count as equal", async () => {
  const f = await load(5);
  assert.equal(f.isOld(T, T + 31000), true);
  assert.equal(f.isOld(T, T + 5000), false);
});
