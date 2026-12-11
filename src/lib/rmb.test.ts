// RMB (Brian, 2026-12-11: "add RMB ... make sure it's fully integrated"). The app stores it under its ISO code CNY,
// shows "RMB" wherever people see a code (pickers, headers, CSV), and accepts the ways people type yuan amounts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CURRENCIES, currencyLabel, decimalsHint, shownCode, formatMoney, isCurrency, minorDigits, parseAmount, toDecimalString } from "./money.ts";
import { convertBalances, convertMinor } from "./convert.ts";
import { computeBalances, simplifiedTransfers, type ExpenseInput } from "./balances.ts";
import { allocate, computeSplit } from "./splits.ts";

test("CNY is a supported currency, stored as CNY (not RMB)", () => {
  assert.ok(isCurrency("CNY"));
  assert.equal(isCurrency("RMB"), false); // the database keeps the ISO code (exchange rates use it)
  assert.equal(CURRENCIES.filter((c) => c.code === "CNY").length, 1);
});

test("people see RMB, never CNY", () => {
  assert.equal(shownCode("CNY"), "RMB");
  assert.equal(shownCode("USD"), "USD");
  assert.equal(shownCode("XYZ"), "XYZ");
  assert.equal(currencyLabel("CNY"), "RMB · Chinese Yuan");
  assert.equal(currencyLabel("CNY", "short"), "RMB");
  assert.equal(currencyLabel("USD"), "USD · US Dollar"); // others unchanged
  assert.equal(currencyLabel("USD", "short"), "USD");
  assert.equal(currencyLabel("XYZ"), "XYZ");
});

test("yuan have 2 decimals (jiao and fen) and show as CN¥, distinct from Japanese ¥", () => {
  assert.equal(minorDigits("CNY"), 2);
  assert.equal(formatMoney(123450, "CNY"), "CN¥1,234.50");
  assert.equal(formatMoney(0, "CNY"), "CN¥0.00");
  assert.equal(formatMoney(1500, "JPY"), "¥1,500");
  assert.equal(toDecimalString(8880, "CNY"), "88.80");
  assert.equal(decimalsHint("CNY"), "");
});

test("yuan amounts typed the usual ways", () => {
  const ok: [string, number][] = [["88", 8800], ["88.8", 8880], ["88元", 8800], ["88 元", 8800], ["88块", 8800], ["88.80 RMB", 8880],
    ["RMB 88.80", 8880], ["rmb88", 8800], ["88 cny", 8800], ["CNY 1,234.50", 123450], ["¥12.5", 1250], ["CN¥1,234.50", 123450], ["12.5¥", 1250]];
  for (const [input, want] of ok) assert.equal(parseAmount(input, "CNY"), want, input);
  for (const bad of ["", "0元", "元", "12元5", "12.555", "12.5abc", "-5元", "RMB"]) assert.equal(parseAmount(bad, "CNY"), null, bad);
});

test("trailing marks work for the other currencies too (same rule everywhere)", () => {
  assert.equal(parseAmount("1500円", "JPY"), 1500);
  assert.equal(parseAmount("100 EUR", "EUR"), 10000);
  assert.equal(parseAmount("100€", "EUR"), 10000);
  assert.equal(parseAmount("12.50 usd", "USD"), 1250);
  assert.equal(parseAmount("12.5abc", "USD"), null);
  assert.equal(decimalsHint("JPY"), " (no decimals for JPY)");
  assert.equal(decimalsHint("KRW"), " (no decimals for KRW)");
});

test("splitting a yuan bill", () => {
  const ids = ["a", "b", "c"];
  const shares = (r: ReturnType<typeof computeSplit>) => (r.ok ? Object.fromEntries(r.shares.map((x) => [x.user_id, x.share_cents])) : r.error);
  assert.deepEqual(shares(computeSplit("equal", 10000, "CNY", ids, new Set(ids), {})), { a: 3334, b: 3333, c: 3333 });
  assert.deepEqual(shares(computeSplit("exact", 30000, "CNY", ids, new Set(), { a: "100", b: "88.80元", c: "111.20" })), { a: 10000, b: 8880, c: 11120 });
});

test("yuan balances stay separate from dollars, then convert at today's rate", () => {
  const equal = (amount: number, currency: string, paid_by: string, who: string[]): ExpenseInput => ({
    amount_cents: amount, currency, paid_by,
    splits: allocate(amount, who.map(() => 1)).map((share_cents, i) => ({ user_id: who[i], share_cents })),
  });
  const b = computeBalances([equal(30000, "CNY", "a", ["a", "b", "c"]), equal(3000, "USD", "b", ["a", "b"])], []);
  assert.deepEqual(Object.fromEntries(b.get("CNY")!), { a: 20000, b: -10000, c: -10000 });
  assert.deepEqual(simplifiedTransfers(b).filter((t) => t.currency === "CNY").map((t) => [t.from, t.to, t.cents]).sort(), [["b", "a", 10000], ["c", "a", 10000]]);
  const rates = { USD: 1, CNY: 7.25, EUR: 0.9 };
  assert.equal(convertMinor(72500, "CNY", "USD", rates), 10000); // ¥725 -> $100
  assert.equal(convertMinor(10000, "USD", "CNY", rates), 72500);
  const { net, missing } = convertBalances(b, "USD", rates);
  assert.equal(missing.length, 0);
  assert.ok(Math.abs(net.get("a")! - (Math.round(20000 / 7.25) - 1500)) <= 1, String(net.get("a"))); // owed ¥200 ≈ $27.59, owes $15 for b's dinner
  assert.equal([...net.values()].reduce((x, y) => x + y, 0), 0); // still balances to zero after rounding
});
