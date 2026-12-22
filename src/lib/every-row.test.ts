import assert from "node:assert/strict";
import { test } from "node:test";
import { everyRow, PAGE } from "./every-row.ts";
import { liveTables } from "./live-tables.ts";

const table = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `e${i}`, cents: 1 }));
const ask = (all: { id: string; cents: number }[], calls: number[][] = []) => async (from: number, to: number) => {
  calls.push([from, to]);
  return { data: all.slice(from, Math.min(to + 1, from + 1000)), error: null }; // the database never gives more than 1,000
};

test("a short list is one request", async () => {
  const calls: number[][] = [];
  assert.equal((await everyRow(ask(table(3), calls))).length, 3);
  assert.deepEqual(calls, [[0, 999]]);
  assert.deepEqual(await everyRow(ask([])), []);
});

test("more than 1,000 rows all arrive, in order", async () => {
  for (const n of [PAGE - 1, PAGE, PAGE + 1, 2 * PAGE, 2345]) {
    const rows = await everyRow(ask(table(n)));
    assert.equal(rows.length, n);
    assert.equal(rows.at(-1)?.id, `e${n - 1}`);
  }
});

test("a row that moves to the next page meanwhile counts once", async () => {
  const all = table(1500);
  let first = true;
  const rows = await everyRow(async (from: number, to: number) => {
    const data = all.slice(from, to + 1);
    if (first) all.unshift({ id: "new", cents: 1 });
    first = false;
    return { data, error: null };
  });
  assert.equal(rows.length, 1500);
  assert.equal(new Set(rows.map((r) => r.id)).size, 1500);
});

test("a failed request is an error, never a shorter list", async () => {
  await assert.rejects(everyRow(async () => ({ data: null, error: { message: "down" } })), /down/);
  let n = 0;
  await assert.rejects(everyRow(async (from: number) => (n++ ? { data: null, error: { message: "later" } } : { data: table(PAGE).slice(from), error: null })), /later/);
});

test("a group's page hears deletions, which can't be filtered by group", () => {
  const all = liveTables("g1");
  for (const t of ["expenses", "payments", "expense_comments"]) assert.ok(all.some((x) => x.table === t && x.event === "DELETE" && !x.filter), t);
  assert.ok(all.filter((x) => x.event === "*").every((x) => x.filter?.endsWith("eq.g1")));
});
