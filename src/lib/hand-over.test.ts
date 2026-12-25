import assert from "node:assert/strict";
import { test } from "node:test";
import { firstName, moving } from "./hand-over.ts";

test("hand over: what moves, in words", () => {
  assert.equal(moving({ expenses: 7, payments: 1 }), "7 expenses and 1 payment move to this person.");
  assert.equal(moving({ expenses: 1, payments: 0 }), "1 expense moves to this person.");
  assert.equal(moving({ expenses: 0, payments: 2 }), "2 payments move to this person.");
});
test("hand over: first name", () => {
  assert.equal(firstName("Jordan Blake"), "Jordan");
  assert.equal(firstName("王小明"), "王小明");
});
