import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { addToQueue, isMine, readQueue, removeFromQueue, updateQueued, type NewItem } from "./offline-queue.ts";

const store = new Map<string, string>();
let full = false;
Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { if (full) throw new Error("QuotaExceededError"); store.set(k, v); } },
  window: { dispatchEvent: () => true },
});
const item = (o: Partial<NewItem> = {}): NewItem => ({ id: "n1", userId: "u1", groupId: "g", expenseId: null, base: null, entries: [["description", "Taxi"]], summary: { description: "Taxi", amount: "30", currency: "USD" }, ...o });
beforeEach(() => { store.clear(); full = false; });

test("H5: the same new expense tapped twice waits once; another one is its own", () => {
  assert.equal(addToQueue(item()), true);
  addToQueue(item({ summary: { description: "Taxi home", amount: "31", currency: "USD" } }));
  assert.deepEqual(readQueue().map((x) => x.summary.description), ["Taxi home"]);
  addToQueue(item({ id: "n2" }));
  assert.equal(readQueue().length, 2);
});
test("a second offline edit of the same expense replaces the first, still based on the version first opened", () => {
  addToQueue(item({ id: "a", expenseId: "e", base: "v1" }));
  addToQueue(item({ id: "b", expenseId: "e", base: "v2" }));
  assert.deepEqual(readQueue().map((x) => [x.id, x.base]), [["b", "v1"]]);
});
test("H6: another person's waiting edit of the same expense is never replaced", () => {
  addToQueue(item({ id: "a", expenseId: "e", base: "v1" }));
  addToQueue(item({ id: "b", expenseId: "e", base: "v1", userId: "u2" }));
  assert.deepEqual(readQueue().map((x) => x.id), ["a", "b"]);
  assert.deepEqual(readQueue().filter((x) => isMine(x, "u2")).map((x) => x.id), ["b"]);
  // Kept by the version before user ids were stored, or before the page knows who is signed in: shown, and the server checks.
  assert.equal(isMine({ userId: undefined }, "u2"), true);
  assert.equal(isMine({ userId: "u1" }, undefined), true);
});
test("M8: a full phone is reported, and what was already waiting stays", () => {
  addToQueue(item());
  full = true;
  assert.equal(addToQueue(item({ id: "n2" })), false);
  assert.deepEqual(readQueue().map((x) => x.id), ["n1"]);
});
test("a sent item is removed by its own id only", () => {
  addToQueue(item()); addToQueue(item({ id: "n2" }));
  updateQueued("n2", { error: "x" });
  removeFromQueue("n1");
  assert.deepEqual(readQueue().map((x) => [x.id, x.error]), [["n2", "x"]]);
});
