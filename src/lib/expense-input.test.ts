import assert from "node:assert/strict";
import { test } from "node:test";
import { editDefaults, readExpense, sameMoney, type ExpenseDefaults, type StoredExpense } from "./expense-input.ts";

const [A, B, C] = ["00000000-0000-4000-8000-00000000000a", "00000000-0000-4000-8000-00000000000b", "00000000-0000-4000-8000-00000000000c"];
const now = new Date("2026-12-21T12:00:00Z");
const form = (o: Record<string, string>) => (k: string) => o[k] ?? "";
const base = { description: "Dinner", amount: "90", currency: "USD", paid_by: A, category: "food", expense_date: "2026-12-20", split_type: "equal", repeat_interval: "none", [`include_${A}`]: "on", [`include_${B}`]: "on" };
const read = (o: Record<string, string>, members = [A, B]) => readExpense(form({ ...base, ...o }), Object.keys({ ...base, ...o }), members, now);
const errorOf = (o: Record<string, string>, members?: string[]) => { const r = read(o, members); return r.ok ? "" : r.error; };

test("a normal expense is read as before", () => {
  const r = read({});
  assert.ok(r.ok);
  assert.equal(r.expense.amount, 9000);
  assert.deepEqual(r.expense.shares, [{ user_id: A, share_cents: 4500 }, { user_id: B, share_cents: 4500 }]);
});

// M8: the phone runs the same check before keeping an expense offline.
test("percentages that don't add up and amounts with too many digits are refused", () => {
  assert.match(errorOf({ split_type: "percent", [`value_${A}`]: "50", [`value_${B}`]: "40" }), /90%/);
  assert.match(errorOf({ amount: "12.345" }), /valid amount/);
});

// L3
test("only real dates from 2000 to next year", () => {
  for (const d of ["0026-12-21", "1999-12-31", "2028-01-01", "2026-02-30", "2026-13-01", "", "yesterday"]) assert.match(errorOf({ expense_date: d }), /date/i, d);
  for (const d of ["2000-01-01", "2024-02-29", "2027-12-31"]) assert.equal(errorOf({ expense_date: d }), "", d);
});

test("someone in the form who isn't a member any more stops the save instead of being dropped from the split", () => {
  assert.match(errorOf({ [`include_${C}`]: "on" }), /members changed/i);
  assert.match(errorOf({ split_type: "percent", [`value_${A}`]: "50", [`value_${B}`]: "50", [`value_${C}`]: "0.00" }), /members changed/i);
  assert.equal(errorOf({ [`value_${C}`]: "" }), "");
  // Boxes of a split type that isn't used don't count (the form only sends the ones on screen, but be safe).
  assert.match(errorOf({ paid_by: C }), /payer/i);
});

// H2: what the Edit form starts from, and "nothing about the money was touched".
const stored = (o: Partial<StoredExpense> = {}): StoredExpense => ({
  description: "Dinner", amount_cents: 9000, currency: "USD", paid_by: A, category: "food", notes: null, expense_date: "2026-12-20", split_type: "equal",
  split_details: null, repeat_interval: "none", receipt_path: null, updated_at: "2026-12-20T10:00:00.123456+00:00",
  splits: [A, B, C].map((user_id) => ({ user_id, share_cents: 3000 })), ...o,
});
// The fields a browser sends from an untouched form with these members.
const sent = (d: ExpenseDefaults, members: string[]) => {
  const o: Record<string, string> = { description: d.description, amount: d.amount, currency: d.currency, paid_by: d.paidBy, category: d.category, notes: d.notes, expense_date: d.date, split_type: d.splitType, repeat_interval: d.repeat };
  if (d.splitType === "equal") for (const id of members) if (d.included.includes(id)) o[`include_${id}`] = "on";
  if (d.splitType === "itemized") {
    o.item_count = String(d.items.length); o.tax = d.tax; o.tip = d.tip; o.amount = "";
    d.items.forEach((it, i) => { o[`item_${i}_name`] = it.name; o[`item_${i}_price`] = it.price; for (const id of it.who) o[`item_${i}_who_${id}`] = "on"; });
  }
  if (["exact", "percent", "shares"].includes(d.splitType)) for (const id of members) o[`value_${id}`] = d.values[id] ?? "";
  return o;
};

test("an untouched Edit form counts as 'money not changed' for every split type, also when someone in it left", () => {
  const items = [{ name: "Pizza", price_cents: 6000, user_ids: [A, B, C] }, { name: "Wine", price_cents: 3000, user_ids: [C] }];
  for (const e of [
    stored(),
    stored({ split_type: "exact" }),
    stored({ split_type: "percent", split_details: { values: { [A]: "33.33", [B]: "33.33", [C]: "33.34" } } }),
    stored({ split_type: "shares", split_details: { values: { [A]: "1", [B]: "1", [C]: "1" } } }),
    stored({ split_type: "itemized", split_details: { items, tax_cents: 100, tip_cents: 0 }, amount_cents: 9100,
      splits: [{ user_id: A, share_cents: 2022 }, { user_id: B, share_cents: 2022 }, { user_id: C, share_cents: 5056 }] }),
  ]) {
    for (const members of [[A, B, C], [A, B]]) {
      const d = editDefaults(e, members);
      const o = sent(d, members);
      assert.equal(sameMoney(form(o), d, members), true, `${e.split_type} ${members.length}`);
      assert.equal(sameMoney(form({ ...o, description: "Dinner out", notes: "x", category: "general", expense_date: "2026-12-19" }), d, members), true, "a title change keeps the money");
      assert.equal(sameMoney(form({ ...o, paid_by: B }), d, members), false, "payer");
      assert.equal(sameMoney(form({ ...o, currency: "EUR" }), d, members), false, "currency");
      if (e.split_type !== "itemized") assert.equal(sameMoney(form({ ...o, amount: "80.00" }), d, members), false, "amount");
      if (e.split_type === "equal") assert.equal(sameMoney(form({ ...o, [`include_${B}`]: "" }), d, members), false, "who");
      if (e.split_type === "percent") assert.equal(sameMoney(form({ ...o, [`value_${B}`]: "30" }), d, members), false, "value");
      if (e.split_type === "itemized") {
        assert.equal(sameMoney(form({ ...o, item_0_price: "50.00" }), d, members), false, "item price");
        assert.equal(sameMoney(form({ ...o, [`item_0_who_${B}`]: "" }), d, members), false, "item who");
        assert.equal(sameMoney(form({ ...o, tip: "5" }), d, members), false, "tip");
      }
    }
  }
});

test("when everyone is still here, an untouched form gives back exactly the stored shares and payer", () => {
  for (const e of [stored(), stored({ split_type: "exact" }), stored({ split_type: "percent", split_details: { values: { [A]: "33.34", [B]: "33.33", [C]: "33.33" } }, splits: [{ user_id: A, share_cents: 3001 }, { user_id: B, share_cents: 3000 }, { user_id: C, share_cents: 2999 }], amount_cents: 9000 })]) {
    const o = sent(editDefaults(e, [A, B, C]), [A, B, C]);
    const r = readExpense(form(o), Object.keys(o), [A, B, C], now);
    assert.ok(r.ok);
    assert.equal(r.expense.paidBy, e.paid_by);
    if (e.split_type !== "percent") assert.deepEqual(r.expense.shares, e.splits);
  }
});

// M4 for expenses from before the database fix: "That's me" merged two shares, but the expense still says "Equally" (or %,
// shares, items). Edit must open with the real amounts, or saving a new title changes who owes what.
test("shares that don't match the split type open as By amount, so saving changes nothing", () => {
  const two = [{ user_id: A, share_cents: 6000 }, { user_id: B, share_cents: 3000 }];
  for (const e of [
    stored({ splits: two }),
    stored({ splits: two, split_type: "shares", split_details: { values: { [A]: "1", [B]: "1" } } }),
    stored({ splits: two, split_type: "percent", split_details: { values: { [A]: "33.33", [B]: "33.33" } } }),
    stored({ splits: two, split_type: "itemized", split_details: { items: [{ name: "Pizza", price_cents: 9000, user_ids: [A, A, B] }], tax_cents: 0, tip_cents: 0 } }),
  ]) {
    const d = editDefaults(e, [A, B]);
    assert.equal(d.splitType, "exact", e.split_type);
    const o = sent(d, [A, B]);
    const r = readExpense(form(o), Object.keys(o), [A, B], now);
    assert.ok(r.ok);
    assert.deepEqual(r.expense.shares, two);
  }
});
test("a leftover cent on another person is not a reason to change the split type", () => {
  const e = stored({ amount_cents: 1000, splits: [{ user_id: A, share_cents: 333 }, { user_id: B, share_cents: 334 }, { user_id: C, share_cents: 333 }] });
  assert.equal(editDefaults(e, [A, B, C]).splitType, "equal");
});
