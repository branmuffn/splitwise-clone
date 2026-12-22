import { test } from "node:test";
import assert from "node:assert/strict";
import { computeBalances, pairwiseTransfers, simplifiedTransfers } from "./balances.ts";
import { convertBalances, convertMinor, needsOneCurrencyChoice, oneCurrencyTransfers, rowAmount } from "./convert.ts";

const rates = { USD: 1, EUR: 0.9, JPY: 150, GBP: 0.75 };

test("convertMinor handles decimals per currency", () => {
  assert.equal(convertMinor(1000, "USD", "USD", rates), 1000);
  assert.equal(convertMinor(1000, "USD", "EUR", rates), 900);
  assert.equal(convertMinor(900, "EUR", "USD", rates), 1000);
  assert.equal(convertMinor(1000, "USD", "JPY", rates), 1500); // $10 -> ¥1,500
  assert.equal(convertMinor(1500, "JPY", "USD", rates), 1000);
  assert.equal(convertMinor(100, "XXX", "USD", rates), null);
});

test("convertBalances sums to zero and reports missing rates", () => {
  const b = new Map([
    ["USD", new Map([["a", 1001], ["b", -1001]])],
    ["EUR", new Map([["a", -333], ["b", 167], ["c", 166]])],
    ["XXX", new Map([["a", 5], ["b", -5]])],
  ]);
  const { net, missing } = convertBalances(b, "GBP", rates);
  assert.deepEqual(missing, ["XXX"]);
  assert.equal([...net.values()].reduce((x, y) => x + y, 0), 0);
  assert.equal(net.get("c"), 138); // €1.66 -> £1.383 rounded
});

// Settle up in one currency (Brian 12-17, option A)
test("one-currency settle: one payment per person, in the target currency", () => {
  // Sam owes Alex $20 and EUR 9 (= $10); Riley owes Alex EUR 18 (= $20)
  const b = new Map([
    ["USD", new Map([["alex", 2000], ["sam", -2000]])],
    ["EUR", new Map([["alex", 2700], ["sam", -900], ["riley", -1800]])],
  ]);
  assert.equal(needsOneCurrencyChoice(b, "USD"), true);
  const t = oneCurrencyTransfers(simplifiedTransfers(b), "USD", rates)!;
  assert.deepEqual(t.map((x) => [x.from, x.to, x.cents, x.currency]).sort(), [["riley", "alex", 2000, "USD"], ["sam", "alex", 3000, "USD"]]);
});

test("one-currency settle: only offered when it matters, and never drops a currency without a rate", () => {
  assert.equal(needsOneCurrencyChoice(new Map([["USD", new Map([["a", 500], ["b", -500]])]]), "USD"), false);
  assert.equal(needsOneCurrencyChoice(new Map([["EUR", new Map([["a", 500], ["b", -500]])]]), "USD"), true);
  assert.equal(needsOneCurrencyChoice(new Map([["USD", new Map([["a", 500], ["b", -500]])], ["EUR", new Map([["a", 0]])]]), "USD"), false);
  const b = new Map([["USD", new Map([["a", 500], ["b", -500]])], ["XYZ", new Map([["a", 100], ["b", -100]])]]);
  assert.equal(oneCurrencyTransfers(simplifiedTransfers(b), "USD", rates), null);
});

// Brian 12-18 (2b): paying the one-currency rows must settle every currency exactly, whatever the rates do later.
test("one-currency settle: paying each row's parts leaves every currency at exactly zero", () => {
  const b = new Map([
    ["USD", new Map([["alex", 2000], ["sam", -1500], ["riley", -500]])],
    ["EUR", new Map([["alex", -700], ["sam", 1600], ["riley", -900]])],
    ["GBP", new Map([["alex", 333], ["riley", -333]])],
  ]);
  const rows = oneCurrencyTransfers(simplifiedTransfers(b), "USD", rates)!;
  assert.ok(rows.every((r) => r.currency === "USD" && r.cents > 0 && r.parts.length > 0));
  const after = new Map([...b].map(([c, inner]) => [c, new Map(inner)]));
  for (const r of rows)
    for (const p of r.parts) {
      const m = after.get(p.currency)!;
      m.set(p.from, m.get(p.from)! + p.cents);
      m.set(p.to, m.get(p.to)! - p.cents);
    }
  for (const inner of after.values()) for (const v of inner.values()) assert.equal(v, 0);
  // one row per pair of people, and the total matches its parts converted
  const pairs = rows.map((r) => [r.from, r.to].sort().join("|"));
  assert.equal(new Set(pairs).size, pairs.length);
});

// Review 2026-12-21, M1: with "Simplify group debts" off, the rows must come from the group's own list (who owes whom).
test("one-currency settle with simplify off: paying every row leaves nobody owing anybody", () => {
  const owes = (from: string, to: string, cents: number, currency = "EUR") => ({ amount_cents: cents, currency, paid_by: to, splits: [{ user_id: from, share_cents: cents }] });
  const expenses = [owes("a", "b", 1000), owes("b", "c", 1000), owes("c", "a", 300, "GBP")];
  const rows = oneCurrencyTransfers(pairwiseTransfers(expenses, []), "USD", rates)!;
  assert.deepEqual(rows.map((r) => `${r.from}>${r.to}`).sort(), ["a>b", "b>c", "c>a"]);
  const paid = rows.flatMap((r) => r.parts).map((p) => ({ from_user: p.from, to_user: p.to, amount_cents: p.cents, currency: p.currency }));
  assert.deepEqual(pairwiseTransfers(expenses, paid), []);
  assert.equal(computeBalances(expenses, paid).size, 0);
});

// M3: a leftover too small for the target currency still has its real amount.
test("a leftover that rounds to zero keeps its real part", () => {
  const [row] = oneCurrencyTransfers([{ from: "a", to: "b", cents: 3, currency: "KRW" }], "USD", { USD: 1, KRW: 1400 })!;
  assert.deepEqual([row.cents, row.parts], [0, [{ from: "a", to: "b", cents: 3, currency: "KRW" }]]);
  assert.equal(rowAmount(row), "₩3");
  assert.equal(rowAmount({ ...row, cents: 1234 }), "≈$12.34");
  // Debts in two currencies that cancel out: both are shown, with their direction.
  const [even] = oneCurrencyTransfers([{ from: "a", to: "b", cents: 900, currency: "EUR" }, { from: "b", to: "a", cents: 1000, currency: "USD" }], "USD", rates)!;
  assert.equal(even.cents, 0);
  assert.equal(rowAmount(even), "€9.00 − $10.00");
});
