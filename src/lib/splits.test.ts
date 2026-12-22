import { test } from "node:test";
import assert from "node:assert/strict";
import { allocate, computeItemized, computeSplit } from "./splits.ts";

const ids = ["a", "b", "c"];
const none = {};
const shares = (r: ReturnType<typeof computeSplit>) => (r.ok ? Object.fromEntries(r.shares.map((s) => [s.user_id, s.share_cents])) : r.error);

test("allocate sums exactly and is deterministic", () => {
  assert.deepEqual(allocate(1000, [1, 1, 1]), [334, 333, 333]);
  assert.deepEqual(allocate(100, [1, 0, 1]), [50, 0, 50]);
  assert.deepEqual(allocate(1, [1, 1]), [1, 0]);
  for (let i = 0; i < 500; i++) {
    const amount = 1 + Math.floor(Math.random() * 1_000_000);
    const w = Array.from({ length: 1 + Math.floor(Math.random() * 8) }, () => Math.floor(Math.random() * 5000));
    if (!w.some(Boolean)) continue;
    const r = allocate(amount, w);
    assert.equal(r.reduce((x, y) => x + y, 0), amount);
    r.forEach((v, k) => w[k] === 0 && assert.equal(v, 0));
  }
});

test("equal split among a subset", () => {
  assert.deepEqual(shares(computeSplit("equal", 1000, "USD", ids, new Set(["a", "c"]), none)), { a: 500, c: 500 });
  assert.deepEqual(shares(computeSplit("equal", 1000, "USD", ids, new Set(ids), none)), { a: 334, b: 333, c: 333 });
  assert.equal(shares(computeSplit("equal", 1000, "USD", ids, new Set(), none)), "Choose at least one person.");
});

test("exact amounts must add up", () => {
  assert.deepEqual(shares(computeSplit("exact", 5000, "USD", ids, new Set(), { a: "20", b: "30", c: "" })), { a: 2000, b: 3000 });
  assert.equal(shares(computeSplit("exact", 5000, "USD", ids, new Set(), { a: "20", b: "20" })), "$10.00 left to assign.");
  assert.equal(shares(computeSplit("exact", 5000, "USD", ids, new Set(), { a: "40", b: "20" })), "$10.00 over the total.");
  assert.equal(shares(computeSplit("exact", 5000, "USD", ids, new Set(), { a: "abc" })), "“abc” isn't a valid amount.");
  assert.deepEqual(shares(computeSplit("exact", 3000, "JPY", ids, new Set(), { a: "1000", b: "2000" })), { a: 1000, b: 2000 });
});

test("percentages must total 100", () => {
  assert.deepEqual(shares(computeSplit("percent", 10000, "USD", ids, new Set(), { a: "50", b: "25", c: "25" })), { a: 5000, b: 2500, c: 2500 });
  assert.deepEqual(shares(computeSplit("percent", 100, "USD", ids, new Set(), { a: "33.33", b: "33.33", c: "33.34" })), { a: 33, b: 33, c: 34 });
  assert.equal(shares(computeSplit("percent", 100, "USD", ids, new Set(), { a: "50", b: "40" })), "Percentages add up to 90%, not 100%.");
});

test("shares are proportional", () => {
  assert.deepEqual(shares(computeSplit("shares", 9000, "USD", ids, new Set(), { a: "2", b: "1", c: "0" })), { a: 6000, b: 3000 });
  assert.deepEqual(shares(computeSplit("shares", 1000, "USD", ids, new Set(), { a: "1.5", b: "1", c: "1" })), { a: 428, b: 286, c: 286 });
  assert.equal(shares(computeSplit("shares", 1000, "USD", ids, new Set(), { a: "0" })), "Give at least one person a share.");
});

test("needs a positive amount", () => {
  assert.equal(shares(computeSplit("equal", 0, "USD", ids, new Set(ids), none)), "Enter the total amount first.");
});

test("itemized: items split among who had them, tax+tip proportional", () => {
  const r = computeItemized(
    {
      items: [
        { name: "Burger", price_cents: 1500, user_ids: ["a"] },
        { name: "Salad", price_cents: 1000, user_ids: ["b"] },
        { name: "Fries", price_cents: 600, user_ids: ["a", "b", "c"] },
      ],
      tax_cents: 310,
      tip_cents: 620,
    },
    ids,
  );
  assert.ok(r.ok);
  if (!r.ok) return;
  // subtotals a 1700, b 1200, c 200 (=3100); extras 930 -> a 510, b 360, c 60
  assert.deepEqual(Object.fromEntries(r.shares.map((s) => [s.user_id, s.share_cents])), { a: 2210, b: 1560, c: 260 });
  assert.equal(r.total, 1500 + 1000 + 600 + 310 + 620);
});

test("itemized validation", () => {
  const bad = (items: { name: string; price_cents: number; user_ids: string[] }[]) =>
    computeItemized({ items, tax_cents: 0, tip_cents: 0 }, ids);
  assert.deepEqual(bad([]), { ok: false, error: "Add at least one item." });
  assert.deepEqual(bad([{ name: "Wine", price_cents: 0, user_ids: ["a"] }]), { ok: false, error: "Enter a price for “Wine”." });
  assert.deepEqual(bad([{ name: "Wine", price_cents: 100, user_ids: [] }]), { ok: false, error: "Choose who had “Wine”." });
  assert.deepEqual(bad([{ name: "", price_cents: 0, user_ids: [] }]), { ok: false, error: "Add at least one item." }); // blank rows ignored
});

test("fillRemainder: the last person gets what's left (Brian 12-20)", async () => {
  const { fillRemainder } = await import("./splits.ts");
  // two people: typing one fills the other
  assert.deepEqual(fillRemainder("percent", { a: "60" }, ["a", "b"], "a", { a: 1 }), { a: "60", b: "40" });
  assert.deepEqual(fillRemainder("percent", { a: "60", b: "40" }, ["a", "b"], "b", { a: 1, b: 2 }), { a: "60", b: "40" });
  assert.deepEqual(fillRemainder("percent", { a: "60", b: "25" }, ["a", "b"], "b", { a: 1, b: 2 }), { a: "75", b: "25" });
  assert.deepEqual(fillRemainder("percent", { a: "33.3" }, ["a", "b"], "a", { a: 1 }), { a: "33.3", b: "66.7" });
  assert.deepEqual(fillRemainder("percent", { a: "12.25" }, ["a", "b"], "a", { a: 1 }), { a: "12.25", b: "87.75" });
  // three: the last untouched person in the list fills; then the one typed longest ago
  assert.deepEqual(fillRemainder("percent", { a: "50" }, ids, "a", { a: 1 }), { a: "50", c: "50" });
  assert.deepEqual(fillRemainder("percent", { a: "50", c: "50", b: "30" }, ids, "b", { a: 1, b: 2 }), { a: "50", b: "30", c: "20" });
  assert.deepEqual(fillRemainder("percent", { a: "60", b: "30", c: "20" }, ids, "a", { a: 3, b: 2 }), { a: "60", b: "30", c: "10" });
  assert.deepEqual(fillRemainder("percent", { a: "60", b: "30", c: "5" }, ids, "c", { a: 3, b: 2, c: 4 }), { a: "60", b: "35", c: "5" });
  // nothing changes: over 100, a half-typed number, a cleared box, other split types
  assert.deepEqual(fillRemainder("percent", { a: "120" }, ["a", "b"], "a", { a: 1 }), { a: "120" });
  assert.deepEqual(fillRemainder("percent", { a: "x" }, ["a", "b"], "a", { a: 1 }), { a: "x" });
  assert.deepEqual(fillRemainder("percent", { a: "", b: "40" }, ["a", "b"], "a", { a: 1 }), { a: "", b: "40" });
  assert.deepEqual(fillRemainder("shares", { a: "2" }, ["a", "b"], "a", { a: 1 }), { a: "2" });
  // exact amounts: the rest of the total
  assert.deepEqual(fillRemainder("exact", { a: "12.50" }, ["a", "b"], "a", { a: 1 }, 3000, "USD"), { a: "12.50", b: "17.50" });
  assert.deepEqual(fillRemainder("exact", { a: "1000" }, ["a", "b"], "a", { a: 1 }, 2500, "JPY"), { a: "1000", b: "1500" });
  assert.deepEqual(fillRemainder("exact", { a: "12.50" }, ["a", "b"], "a", { a: 1 }, 0, "USD"), { a: "12.50" });
});

// Review 2026-12-21, H10 sweep: the same number keyboards type "33,3" in By % and By shares.
test("percentages and shares take a decimal comma too", () => {
  const r = computeSplit("percent", 10000, "EUR", ["a", "b"], new Set(), { a: "33,3", b: "66,7" });
  assert.deepEqual(r, { ok: true, shares: [{ user_id: "a", share_cents: 3330 }, { user_id: "b", share_cents: 6670 }] });
  const s = computeSplit("shares", 2500, "EUR", ["a", "b"], new Set(), { a: "1,5", b: "1" });
  assert.deepEqual(s, { ok: true, shares: [{ user_id: "a", share_cents: 1500 }, { user_id: "b", share_cents: 1000 }] });
  assert.equal(computeSplit("percent", 10000, "EUR", ["a", "b"], new Set(), { a: "1,000", b: "99" }).ok, false);
  assert.deepEqual(computeSplit("exact", 2000, "EUR", ["a", "b"], new Set(), { a: "12,50", b: "7,50" }).ok, true);
});
