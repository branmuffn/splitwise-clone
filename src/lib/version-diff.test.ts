import assert from "node:assert/strict";
import { test } from "node:test";
import { queuedDefaults, readExpense, type ExpenseDefaults, type StoredExpense } from "./expense-input.ts";
import { versionDiff } from "./version-diff.ts";

const A = "11111111-1111-4111-8111-111111111111", D = "22222222-2222-4222-8222-222222222222";
const names: Record<string, string> = { [A]: "Alex", [D]: "Dana" };
const now = new Date("2026-12-20T12:00:00Z");
const entries = (over: Record<string, string> = {}): [string, string][] => Object.entries({
  description: "Groceries", amount: "84.00", currency: "USD", paid_by: A, category: "groceries", notes: "", expense_date: "2026-12-17",
  repeat_interval: "none", split_type: "equal", [`include_${A}`]: "on", [`include_${D}`]: "on", ...over,
});
const mine = (over: Record<string, string> = {}) => {
  const f = new Map(entries(over)), r = readExpense((k) => f.get(k) ?? "", f.keys(), [A, D], now);
  assert.ok(r.ok, JSON.stringify(r));
  return r.expense;
};
const stored = (over: Partial<StoredExpense> = {}) => ({
  description: "Groceries", amount_cents: 8400, currency: "USD", paid_by: A, category: "groceries", notes: null, expense_date: "2026-12-17", split_type: "equal",
  split_details: null, repeat_interval: "none", receipt_path: null, updated_at: "2026-12-20T09:40:00Z", splits: [{ user_id: A, share_cents: 4200 }, { user_id: D, share_cents: 4200 }], ...over,
}) as StoredExpense;
const diff = (m: Record<string, string>, t: Partial<StoredExpense>) => versionDiff(stored(t), mine(m), A, (id) => names[id]);

test("two versions: only what differs is named, on both sides", () => {
  assert.deepEqual(diff({}, {}), { mine: [], theirs: [] });
  assert.deepEqual(diff({}, { paid_by: D }), { mine: ["paid by Alex (you)"], theirs: ["paid by Dana"] });
  assert.deepEqual(diff({}, { amount_cents: 9000, splits: [{ user_id: A, share_cents: 4500 }, { user_id: D, share_cents: 4500 }] }), { mine: [], theirs: [] }); // the amount is shown already
  assert.deepEqual(diff({}, { splits: [{ user_id: A, share_cents: 8400 }] }), { mine: ["split between you, Dana"], theirs: ["split between you"] });
  assert.deepEqual(diff({ split_type: "exact", [`value_${A}`]: "50", [`value_${D}`]: "34" }, {}), { mine: ["split by amount"], theirs: ["split equally"] });
  assert.deepEqual(diff({ split_type: "exact", [`value_${A}`]: "50", [`value_${D}`]: "34" }, { split_type: "exact" }), { mine: ["your share $50.00"], theirs: ["your share $42.00"] });
  assert.deepEqual(diff({ expense_date: "2026-12-16", notes: "milk" }, {}), { mine: ["Dec 16, 2026", "note “milk”"], theirs: ["Dec 17, 2026", "no note"] });
  assert.deepEqual(diff({}, { paid_by: "gone" }).theirs, ["paid by someone who left"]);
});

test("Edit on an unsent expense fills the form in with what was typed", () => {
  const from = { description: "", amount: "", currency: "EUR", paidBy: D, category: "general", notes: "", date: "2026-12-20", splitType: "equal", included: [A, D], values: {}, items: [], tax: "", tip: "", repeat: "none", hasReceipt: false } as ExpenseDefaults;
  const d = queuedDefaults(entries({ split_type: "percent", [`value_${A}`]: "70", [`value_${D}`]: "30" }), from, [A, D]);
  assert.deepEqual([d.description, d.amount, d.currency, d.paidBy, d.splitType, d.values, d.date], ["Groceries", "84.00", "USD", A, "percent", { [A]: "70", [D]: "30" }, "2026-12-17"]);
  assert.deepEqual(queuedDefaults(entries({ paid_by: "gone", [`include_${D}`]: "" }), from, [A, D]).included, [A]);
  assert.equal(queuedDefaults(entries({ paid_by: "gone" }), from, [A, D]).paidBy, D); // the payer left: the person picks again
  const items = queuedDefaults(entries({ split_type: "itemized", item_count: "1", item_0_name: "Milk", item_0_price: "4", [`item_0_who_${D}`]: "on", tax: "1" }), from, [A, D]);
  assert.deepEqual([items.items, items.tax], [[{ name: "Milk", price: "4", who: [D] }], "1"]);
});
